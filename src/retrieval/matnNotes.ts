import type { Block, MatchedNote, MatnPlace, MatnSharhLink } from '../types';
import { wordsOf } from './matnAlign';
import { noteStanding, quotesItsMatn } from './matnChoices';
import { headingIds } from './matnMatches';
import { afterQuotation, saysNothing } from './matnQuotes';
import { holdsNumber, isDivider, isDots, pagesInPrintedOrder, type MatnSharhBook } from './matnSharh';

// What the reader shows of a sharḥ under a paragraph of its matn
// (docs/plans/matn-sharh.md, PR 6): which notes are about it, the words each
// one explains, and a glance at the note. Pure, as the matcher is.
//
// A sharḥ that quotes its matn (docs/plans/sharh-layouts.md) has passages: one
// stands under every paragraph it covers, with the phrases explained inside it.

/** A note under a paragraph. */
export interface ParagraphNote {
  /** The sharḥ's block it opens with. */
  blockId: string;
  /** The matcher could not tell, and the owner has not said. */
  unsure: boolean;
  /** The owner chose this place. */
  chosen: boolean;
  /** The matn words it explains, as the matn prints them; null when only a range is known. */
  words: string | null;
  /** For a passage: its first and last words in this paragraph, which it may have begun before or end after. */
  span?: { from: number; to: number };
  /** The phrases of this paragraph explained inside the passage, in the matn's order. */
  phrases?: Phrase[];
}

export interface Phrase {
  blockId: string;
  words: string;
}

export type ParagraphNotes =
  | { kind: 'notes'; notes: ParagraphNote[] }
  /** Printed in the sharḥ with no note of its own; `blockId` opens the next note, if any comes after it. */
  | { kind: 'next'; blockId: string | null }
  /**
   * The same of a sharḥ that quotes its matn, whether it prints the paragraph
   * or not. A passage printed without quotation marks is missed, so that
   * nothing was found does not say that there is nothing.
   */
  | { kind: 'missed'; blockId: string | null }
  | { kind: 'absent' };

/** The most matn words a preview quotes: the last ones, which the note's marker follows; of a passage, the first. */
const QUOTED = 12;

/**
 * Words `from` to `to` of `matnFold(text)`, as `text` prints them. The fold
 * never joins two printed words, so counting each one's own gives the place.
 */
export function printedWords(text: string, from: number, to: number): string {
  let count = 0;
  const kept: string[] = [];
  for (const token of text.split(/\s+/)) {
    const first = count;
    count += wordsOf(token).length;
    if (count > from && first <= to && count > first) kept.push(token);
  }
  return kept.join(' ');
}

/** All the matn words a passage explains, as printed, over the paragraphs it covers. */
export function passageWords({ from, place }: Pick<MatchedNote, 'from' | 'place'>, matn: readonly Pick<Block, 'id' | 'type' | 'text'>[]): string {
  if (!from || !place) return '';
  const row = (id: string) => matn.findIndex((block) => block.id === id);
  return matn
    .slice(row(from.blockId), row(place.blockId) + 1)
    .filter(({ type }) => type !== 'footnote' && type !== 'chapter_title')
    .map(({ id, text }) => printedWords(text, id === from.blockId ? from.word : 0, id === place.blockId ? place.word : Infinity))
    .join(' ');
}

/** For each paragraph of the matn, by block id. A chapter heading has no entry: it shows nothing of the sharḥ. */
export function notesByParagraph(
  { result, choices }: Pick<MatnSharhLink, 'result' | 'choices'>,
  matn: readonly Block[],
): Map<string, ParagraphNotes> {
  const shown = new Map<string, ParagraphNotes>();
  if (result.kind !== 'matched') return shown;
  const quoting = quotesItsMatn(result);

  const order = new Map(matn.map((block, index) => [block.id, index]));
  const placed: { note: MatchedNote; place: MatnPlace }[] = [];
  type Entry = { note: MatchedNote; place: MatnPlace | null; unsure: boolean; chosen: boolean; span?: { from: number; to: number } };
  const under = new Map<string, Entry[]>();
  const add = (blockId: string, entry: Entry) =>
    under.set(blockId, [...(under.get(blockId) ?? []), entry]);

  const phrases = new Map<string, MatchedNote[]>();
  for (const note of result.notes) {
    if (note.within) {
      // Shown with its passage, and as certain as that is.
      phrases.set(note.within, [...(phrases.get(note.within) ?? []), note]);
      continue;
    }
    const standing = noteStanding(note, choices);
    // "None of these": it is about no paragraph.
    if (typeof standing === 'object' && standing.kind === 'none') continue;
    const unsure = standing === 'unsure';
    const chosen = typeof standing === 'object';
    const place = chosen ? standing.place : note.place;
    const start = chosen ? standing.from : note.from;
    if (place && start) {
      placed.push({ note, place });
      const last = order.get(place.blockId) ?? -1;
      for (let i = order.get(start.blockId) ?? 0; i <= last; i++) {
        const { id, text } = matn[i]!;
        const span = { from: id === start.blockId ? start.word : 0, to: id === place.blockId ? place.word : wordsOf(text).length - 1 };
        if (span.from <= span.to) add(id, { note, place, unsure, chosen, span });
      }
    } else if (place) {
      placed.push({ note, place });
      add(place.blockId, { note, place, unsure, chosen });
    } else if (note.range) {
      // It may be about any of them, so each one says so.
      const { from, to } = note.range;
      for (let i = order.get(from.blockId) ?? 0; i <= (order.get(to.blockId) ?? -1); i++) {
        const { id, text } = matn[i]!;
        // The range starts after the word the note before it was placed at.
        if (id === from.blockId && id !== to.blockId && from.word >= wordsOf(text).length - 1) continue;
        add(id, { note, place: null, unsure, chosen });
      }
    }
  }

  const at = ({ place }: { place: MatnPlace }) => order.get(place.blockId) ?? -1;
  placed.sort((a, b) => at(a) - at(b) || a.place.word - b.place.word);
  const status = new Map(result.paragraphs.map((paragraph) => [paragraph.blockId, paragraph.status]));
  const headings = headingIds(matn);

  matn.forEach(({ id, text }, index) => {
    if (headings.has(id) || !status.has(id) || wordsOf(text).length === 0) return;
    const entries = under.get(id);
    if (entries) {
      const ends = entries.flatMap(({ place }) => (place ? [place.word] : []));
      // The owner may have put a passage before or after its neighbours.
      if (quoting) entries.sort((a, b) => (a.span?.from ?? 0) - (b.span?.from ?? 0));
      const notes = entries.map(({ note, place, unsure, chosen, span }): ParagraphNote => {
        if (!place) return { blockId: note.blockId, unsure, chosen, words: null };
        if (span) {
          return {
            blockId: note.blockId, unsure, chosen, words: firstWords(text, span), span,
            // One left outside by the owner's own place for the passage is about other words.
            phrases: (phrases.get(note.blockId) ?? [])
              .flatMap((phrase) => {
                if (!phrase.place || !phrase.from || phrase.from.blockId !== id) return [];
                const to = phrase.place.blockId === id ? phrase.place.word : wordsOf(text).length - 1;
                const inside = phrase.from.word >= span.from && to <= span.to;
                return inside ? [{ blockId: phrase.blockId, from: phrase.from.word, to }] : [];
              })
              .sort((a, b) => a.from - b.from)
              .map(({ blockId, ...words }) => ({ blockId, words: firstWords(text, words) })),
          };
        }
        const before = Math.max(-1, ...ends.filter((word) => word < place.word));
        const from = Math.max(before + 1, place.word - QUOTED + 1);
        return { blockId: note.blockId, unsure, chosen, words: (from > before + 1 ? '… ' : '') + printedWords(text, from, place.word) };
      });
      shown.set(id, { kind: 'notes', notes });
    } else if (status.get(id) === 'absent' && !quoting) {
      shown.set(id, { kind: 'absent' });
    } else {
      const next = placed.find((entry) => at(entry) > index)?.note.blockId ?? null;
      shown.set(id, { kind: quoting ? 'missed' : 'next', blockId: next });
    }
  });
  return shown;
}

const firstWords = (text: string, { from, to }: { from: number; to: number }) =>
  printedWords(text, from, Math.min(to, from + QUOTED - 1)) + (to - from >= QUOTED ? ' …' : '');

/** The passage that explains the word tapped, put first (the owner's Q2); the rest stay in the matn's order. */
export function tappedFirst(notes: readonly ParagraphNote[], word: number): ParagraphNote[] {
  const tapped = notes.filter(({ span }) => span && span.from <= word && word <= span.to);
  return [...tapped, ...notes.filter((note) => !tapped.includes(note))];
}

export interface NotePreview {
  /** The note's first words, as printed. */
  text: string;
  /** How many printed pages it runs over. */
  pages: number;
}

/** Enough for two lines on the widest screen; the rest is in the sharḥ. */
const PREVIEW_LENGTH = 320;

/**
 * Previews of the sharḥ's notes, by the block each opens with. A note runs to
 * the next one, over as many pages as it takes. Skipped, here and in the
 * length: the matn printed again at the top of each page it runs onto,
 * dividing and dotted lines, headings, and a line that says the same again.
 *
 * A passage runs to the next passage, over the phrases inside it. Its preview
 * starts after the quotation, unless `quotation` keeps that.
 */
export function notePreviews(
  sharh: MatnSharhBook,
  notes: readonly Pick<MatchedNote, 'blockId' | 'within'>[],
  { most = PREVIEW_LENGTH, quotation = false }: { most?: number; quotation?: boolean } = {},
): (noteBlockId: string) => NotePreview | null {
  const pages = pagesInPrintedOrder(sharh);
  const opens = new Set(notes.map(({ blockId }) => blockId));
  const phrases = new Set(notes.flatMap(({ blockId, within }) => (within ? [blockId] : [])));
  const quoting = notes.some(({ within }) => within !== undefined);
  const rows = quoting ? pages.flatMap((page) => page.blocks) : [];
  const rowOf = new Map(rows.map((block, row) => [block.id, row]));
  const pageOf = new Map(pages.flatMap((page, index) => page.blocks.map((block) => [block.id, index] as const)));

  /** A passage or a phrase. Nothing is printed again at the top of its pages, so nothing there is skipped. */
  const readQuoting = (noteBlockId: string): NotePreview | null => {
    const first = rowOf.get(noteBlockId);
    if (first === undefined) return null;
    const ends = (id: string) => opens.has(id) && (phrases.has(noteBlockId) || !phrases.has(id));
    const after = quotation ? { row: first, text: rows[first]!.text } : afterQuotation(rows, first);
    const lines: string[] = [];
    const sheets = new Set<string>();
    let length = 0;
    for (let row = first; row < rows.length; row++) {
      const { id, type } = rows[row]!;
      if (row > first && ends(id)) break;
      const text = row === after.row ? after.text : rows[row]!.text;
      if (row < after.row || type === 'chapter_title' || isDivider(text) || isDots(text) || saysNothing(text)) continue;
      sheets.add(pages[pageOf.get(id)!]!.sheet);
      if (length < most) lines.push(text.length > most ? `${text.slice(0, most)}…` : text);
      length += text.length;
    }
    return { text: lines.join(' '), pages: Math.max(1, sheets.size) };
  };

  const read = (noteBlockId: string): NotePreview | null => {
    if (quoting) return readQuoting(noteBlockId);
    const first = pageOf.get(noteBlockId);
    if (first === undefined) return null;
    const lines: string[] = [];
    const seen = new Set<string>();
    const sheets = new Set<string>();
    let length = 0;
    for (let index = first; index < pages.length; index++) {
      const { blocks, sheet } = pages[index]!;
      const start = index === first ? blocks.findIndex((block) => block.id === noteBlockId) : 0;
      const divider = blocks.findIndex((block) => isDivider(block.text));
      const hasNote = blocks.some((block) => opens.has(block.id));
      for (let row = start; row < blocks.length; row++) {
        const { id, type, text } = blocks[row]!;
        if (opens.has(id) && id !== noteBlockId) return { text: lines.join(' '), pages: Math.max(1, sheets.size) };
        if (index > first && (row < divider || (divider < 0 && hasNote && holdsNumber(text)))) continue;
        if (type === 'chapter_title' || isDivider(text) || isDots(text)) continue;
        const words = wordsOf(text).join(' ');
        if (seen.has(words)) continue;
        seen.add(words);
        sheets.add(sheet);
        if (length < most) lines.push(text.length > most ? `${text.slice(0, most)}…` : text);
        length += text.length;
      }
    }
    return { text: lines.join(' '), pages: Math.max(1, sheets.size) };
  };
  // Kept: the last note runs to the end of the book, and a row draws often.
  const kept = new Map<string, NotePreview | null>();
  return (noteBlockId) => {
    if (!kept.has(noteBlockId)) kept.set(noteBlockId, read(noteBlockId));
    return kept.get(noteBlockId) ?? null;
  };
}
