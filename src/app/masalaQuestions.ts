import { useEffect, useRef } from 'react';
import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import { askQuestion, proseOf, type Prose } from '../masala/question';
import { entitiesAreCurrent } from '../quran/entityService';
import { secrets } from '../services/secrets';
import { QUICK_TRANSLATION_PROVIDER } from '../translation/models';
import { TranslationError } from '../translation/TranslationProvider';
import type { Block, Entity, MasalaCard, MasalaQuestion } from '../types';
import { useApp } from './AppContext';
import { useRoute } from './router';
import { useKeyChanges } from './useKeyChanges';
import { isOnlineNow, useOnline } from './useOnline';

// Asking Gemini to word the questions of the saved masāʾil
// (docs/plans/masala-cards.md, "Where the question comes from").
//
// A card is saved, and can be asked, with the book's heading for its question.
// While the app is open, online and has a Gemini key, the cards that still have
// it are asked for one after another, wherever in the app the owner is: just
// after a card is saved, and on opening the app for those saved offline. Never
// in a shared chapter, whose cards would be none of the visitor's.
//
// Nothing is shown while it runs or when it fails: the card works without.

type Listener = (id: string, question: MasalaQuestion) => void;
const listeners = new Set<Listener>();
let wake: (() => void) | null = null;

/** A card was saved: ask for its question now, if there is a network and a key. */
export function wantQuestions(): void {
  wake?.();
}

/** Told of each question stored in place of another, for a screen that has the card. */
export function onQuestion(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const geminiKey = () => secrets.getProviderKey(QUICK_TRANSLATION_PROVIDER);

async function store(storage: StorageAdapter, card: MasalaCard, question: MasalaQuestion, editedAt?: number): Promise<boolean> {
  const stored = await storage.replaceMasalaQuestion(card.id, card.question, question, editedAt);
  if (stored) for (const listener of listeners) listener(card.id, question);
  return stored;
}

/** Reads what may be sent of cards, each book once. */
function reader(storage: StorageAdapter): (card: MasalaCard) => Promise<Prose> {
  let last: { shamelaId: number; blocks: Block[]; entities: Entity[] } | null = null;
  return async (card) => {
    if (last?.shamelaId !== card.shamelaId) {
      const book = (await storage.listBooks()).find(({ shamelaId }) => shamelaId === card.shamelaId);
      if (!book) return { missing: 'the book is not in the library' };
      const blocks = await storage.listBlocks(book.id);
      const entities = await storage.listEntities(book.id);
      // The row right after the marks and before anything slow, so that marks half written are not taken for all of them.
      const row = await storage.getBook(book.id);
      // Opened half-way through its import, a book has marks for the pages it had then, and none on those that came later.
      if (row?.importStatus !== 'complete') return { missing: 'its import has not finished' };
      if (!(await entitiesAreCurrent(storage, row, entities))) return { missing: 'its verses and ḥadīth have still to be found, which opening the book does' };
      last = { shamelaId: card.shamelaId, blocks, entities };
    }
    return proseOf(card, last.blocks, last.entities);
  };
}

/** Failures that are about this one card. After any other the next card would fail too. */
const ABOUT_THE_CARD: ReadonlySet<TranslationError['kind']> = new Set(['refusal', 'stopped', 'parse', 'truncated']);

async function askForAll(storage: StorageAdapter, stopped: () => boolean): Promise<void> {
  const read = reader(storage);
  const waits = ({ question, setAside }: MasalaCard) => question.from === 'heading' && !question.refused && !setAside;
  const cards = (await storage.listMasalaCards()).filter(waits).sort((a, b) => a.shamelaId - b.shamelaId || a.createdAt - b.createdAt);
  for (const card of cards) {
    if (stopped()) return;
    const prose = await read(card);
    if ('missing' in prose) continue;
    const apiKey = geminiKey();
    if (!apiKey || !isOnlineNow()) return;
    const refused: MasalaQuestion = { text: card.question.text, from: 'heading', refused: true };
    try {
      const asked = await askQuestion({ apiKey, card, prose: prose.text });
      await store(storage, card, asked.problem === null ? { text: asked.text, from: 'model', model: asked.model } : refused);
    } catch (cause) {
      if (!(cause instanceof TranslationError) || !ABOUT_THE_CARD.has(cause.kind)) throw cause;
      await store(storage, card, refused);
    }
  }
}

/** Mounted once, beside the routes. Draws nothing. */
export function MasalaQuestions() {
  const { storage } = useApp();
  const online = useOnline();
  const keys = useKeyChanges();
  const route = useRoute().name;
  const allowed = online && route !== 'share' && route !== 'receive';
  // One run at a time, whatever wakes it; a card saved during one is asked for in the next.
  const run = useRef<{ again: boolean } | null>(null);

  useEffect(() => {
    if (!allowed) return;
    let live = true;
    const start = async () => {
      if (!live || document.visibilityState !== 'visible' || !geminiKey()) return;
      if (run.current) {
        run.current.again = true;
        return;
      }
      run.current = { again: false };
      try {
        await askForAll(storage, () => !live);
      } catch (cause) {
        // The key, the network or Gemini itself. Tried again when next woken.
        console.warn('No question from Gemini', cause);
      }
      const { again } = run.current;
      run.current = null;
      // Woken from outside meanwhile, by a new key it may be: once more, never by itself.
      if (again) wake?.();
    };
    const go = () => void start();
    wake = go;
    go();
    document.addEventListener('visibilitychange', go);
    return () => {
      live = false;
      if (wake === go) wake = null;
      document.removeEventListener('visibilitychange', go);
    };
  }, [storage, allowed, keys]);

  return null;
}

/** Whether a question can be asked for at all: there is a Gemini key. */
export function useCanAsk(): boolean {
  useKeyChanges();
  return geminiKey() !== '';
}

/**
 * "Another question": asked for by the owner, so it takes the place of whatever
 * the card asks now, and counts as an edit. Throws, with the reason in words,
 * when there is none; the question the card has then stays.
 */
export async function anotherQuestion(storage: StorageAdapter, id: string): Promise<MasalaQuestion> {
  const card = (await storage.listMasalaCards()).find((stored) => stored.id === id);
  if (!card) throw new Error('the card has been deleted');
  const prose = await reader(storage)(card);
  if ('missing' in prose) throw new Error(prose.missing);
  // Gemini's own only: what the owner worded is not sent.
  const before = card.question.from === 'model' ? card.question.text : undefined;
  const asked = await askQuestion({ apiKey: geminiKey(), card, prose: prose.text, before });
  if (asked.problem !== null) throw new Error(`Gemini’s could not be used: ${asked.problem}`);
  const question: MasalaQuestion = { text: asked.text, from: 'model', model: asked.model };
  if (!(await store(storage, card, question, Date.now()))) throw new Error('the card changed meanwhile');
  return question;
}

/** The owner's own wording. */
export async function editQuestion(storage: StorageAdapter, id: string, text: string): Promise<MasalaQuestion> {
  const card = (await storage.listMasalaCards()).find((stored) => stored.id === id);
  const question: MasalaQuestion = { text, from: 'owner' };
  if (!card || !(await store(storage, card, question, Date.now()))) throw new Error('the card has been deleted');
  return question;
}
