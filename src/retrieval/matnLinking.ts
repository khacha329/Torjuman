import type { PageMeta, StorageAdapter } from '../platform/storage/StorageAdapter';
import type { Block, Book, MatnSharhAnswer, MatnSharhChoice, MatnSharhLink, MatnSharhResult } from '../types';
import { makeChoice, quotesItsMatn } from './matnChoices';
import type { Matches } from './matnMatches';
import { MATCHER_VERSION, type MatnSharhBook } from './matnSharh';

// Linking a matn to its sharḥ, and keeping the link's matches true to the two
// books (docs/plans/matn-sharh.md, PR 5).
//
// Nothing watches for a book that changed. Whoever is about to show matches
// calls `refreshLink` first, which reads both books and rebuilds only when a
// text or the matcher is another one than the matches were made from.

/** A book as the matcher reads it. */
export async function readBook(storage: StorageAdapter, { id }: Book): Promise<MatnSharhBook> {
  const [blocks, pages] = await Promise.all([storage.listBlocks(id), storage.listPageMeta(id)]);
  return asMatcherReads(id, blocks, pages);
}

/** The same, of rows already read. */
export function asMatcherReads(bookId: string, blocks: readonly Block[], pages: readonly PageMeta[]): MatnSharhBook {
  return {
    // Only what the matcher reads: the rest would be copied to the worker for nothing.
    blocks: blocks.map(({ id, pageId, type, text }: Block) => ({ id, pageId, type, text })),
    pages: pages.map(({ pageIndex, volume, printPage }) => ({ id: `${bookId}:p${pageIndex}`, volume, printPage })),
  };
}

/** `rebuildMatches` in a worker, which `signal` ends. */
function matchInWorker(matn: MatnSharhBook, sharh: MatnSharhBook, before: Matches | null, signal: AbortSignal): Promise<Matches | null> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const worker = new Worker(new URL('./matnMatches.worker.ts', import.meta.url), { type: 'module' });
    const stop = () => {
      worker.terminate();
      reject(signal.reason);
    };
    const settle = (then: () => void) => {
      signal.removeEventListener('abort', stop);
      worker.terminate();
      then();
    };
    signal.addEventListener('abort', stop, { once: true });
    worker.onmessage = (event: MessageEvent<Matches | null>) => settle(() => resolve(event.data));
    worker.onerror = (event) => settle(() => reject(new Error(event.message || 'the matcher could not be started')));
    worker.postMessage([matn, sharh, before]);
  });
}

const findLink = async (storage: StorageAdapter, matnShamelaId: number, sharhShamelaId: number) =>
  (await storage.listMatnSharhLinks(matnShamelaId)).find((link) => link.sharhShamelaId === sharhShamelaId);

/**
 * Whether a row is still as it was read before the matcher ran. A restore in
 * another window may change it meanwhile, and written over, the choices it
 * brought would be lost. Not told by `updatedAt` alone: a restore that adds
 * choices to the tablet's own, later row leaves that as it was.
 */
const unchanged = (before: MatnSharhLink | undefined, now: MatnSharhLink | undefined) => {
  const told = (row: MatnSharhLink | undefined) => row && [row.active, row.updatedAt, row.matchedFrom, row.choices, row.approval];
  return JSON.stringify(told(before)) === JSON.stringify(told(now));
};

async function matchStored(storage: StorageAdapter, matn: Book, sharh: Book, before: Matches | null, signal: AbortSignal) {
  const [matnBook, sharhBook] = await Promise.all([readBook(storage, matn), readBook(storage, sharh)]);
  return matchInWorker(matnBook, sharhBook, before, signal);
}

/**
 * Links `matn` to `sharh` in place of any sharḥ it had. A pair linked before
 * gets its choices back. When the two cannot be matched nothing is written, so
 * a working link is not lost to a sharḥ that does not work, and the reason is
 * returned.
 */
export async function linkSharh(
  storage: StorageAdapter,
  matn: Book,
  sharh: Book,
  signal: AbortSignal,
): Promise<MatnSharhLink | Exclude<MatnSharhResult, { kind: 'matched' }>> {
  const earlier = await findLink(storage, matn.shamelaId, sharh.shamelaId);
  const matches = (await matchStored(storage, matn, sharh, earlier ?? null, signal)) ?? earlier!;
  if (matches.result.kind !== 'matched') return matches.result;
  const stillThere = unchanged(earlier, await findLink(storage, matn.shamelaId, sharh.shamelaId));
  signal.throwIfAborted();
  if (!stillThere) return linkSharh(storage, matn, sharh, signal);
  const now = Date.now();
  const link: MatnSharhLink = {
    matnShamelaId: matn.shamelaId,
    sharhShamelaId: sharh.shamelaId,
    active: true,
    result: matches.result,
    choices: matches.choices,
    matchedFrom: matches.matchedFrom,
    // Said of these two books before they were unlinked, it is still the owner's word.
    ...(earlier?.approval && { approval: earlier.approval }),
    linkedAt: now,
    updatedAt: now,
  };
  await storage.putMatnSharhLink(link);
  return link;
}

/** The link with matches that are true of both books today, rebuilt and stored if they were not. */
export async function refreshLink(
  storage: StorageAdapter,
  link: MatnSharhLink,
  matn: Book,
  sharh: Book,
  signal: AbortSignal,
): Promise<MatnSharhLink> {
  const matches = await matchStored(storage, matn, sharh, link, signal);
  signal.throwIfAborted();
  if (!matches) return link;
  // A row changed meanwhile is left as it is, and rebuilt when it is next shown.
  const now = await findLink(storage, link.matnShamelaId, link.sharhShamelaId);
  signal.throwIfAborted();
  if (!now || !unchanged(link, now)) return now ?? link;
  const rebuilt: MatnSharhLink = { ...link, ...matches, updatedAt: Date.now() };
  await storage.putMatnSharhLink(rebuilt);
  return rebuilt;
}

/**
 * Stores the owner's answer for one note, in place of any earlier one, and
 * returns the row as it now is. `link` is the row the question was asked from:
 * matched again since, from other texts, its places may be other words, and the
 * answer is refused.
 */
export async function answerNote(
  storage: StorageAdapter,
  link: MatnSharhLink,
  books: { matn: MatnSharhBook; sharh: MatnSharhBook },
  noteBlockId: string,
  answer: MatnSharhAnswer,
): Promise<MatnSharhLink> {
  return putChoice(storage, link, makeChoice(noteBlockId, answer, { ...books, result: link.result }, Date.now()));
}

/**
 * Puts back the choice an answer replaced, whole: one that had lapsed must
 * still be able to stand again when its words come back. As a new choice in
 * its time, or a backup made in between would bring the undone answer in.
 */
export async function restoreChoice(storage: StorageAdapter, link: MatnSharhLink, choice: MatnSharhChoice): Promise<MatnSharhLink> {
  return putChoice(storage, link, { ...choice, chosenAt: Date.now() });
}

async function putChoice(storage: StorageAdapter, link: MatnSharhLink, choice: MatnSharhChoice | null): Promise<MatnSharhLink> {
  const now = await findLink(storage, link.matnShamelaId, link.sharhShamelaId);
  if (!now || !choice || JSON.stringify(now.matchedFrom) !== JSON.stringify(link.matchedFrom)) {
    throw new Error('the matches have changed. Open the book again.');
  }
  const choices = [...now.choices.filter((other) => other.noteBlockId !== choice.noteBlockId), choice];
  const answered: MatnSharhLink = { ...now, choices, updatedAt: choice.chosenAt };
  await storage.putMatnSharhLink(answered);
  return answered;
}

/**
 * Stores the owner's word on all the matches of a sharḥ that quotes its matn
 * (docs/plans/sharh-layouts.md, Q3), `open` taking it back, and returns the row
 * as it now is. It is said of the matches in `link`, which the owner was shown:
 * of any others it is refused, and so it is of a row no rebuild has seen since
 * a restore.
 */
export async function judgeSharh(
  storage: StorageAdapter,
  link: MatnSharhLink,
  verdict: NonNullable<MatnSharhLink['approval']>['verdict'],
): Promise<MatnSharhLink> {
  const now = await findLink(storage, link.matnShamelaId, link.sharhShamelaId);
  const { matchedFrom } = link;
  if (
    !now || !quotesItsMatn(now.result) || matchedFrom.matcher !== MATCHER_VERSION ||
    JSON.stringify(now.matchedFrom) !== JSON.stringify(matchedFrom)
  ) {
    throw new Error('the matches have changed. Open this page again.');
  }
  const decidedAt = Date.now();
  const judged: MatnSharhLink = { ...now, approval: { verdict, of: matchedFrom, decidedAt }, updatedAt: decidedAt };
  await storage.putMatnSharhLink(judged);
  return judged;
}

/**
 * Turns the link off. The row stays, and the owner's choices in it: linking the
 * two again brings them back. The row as it is now, not as the page holds it:
 * another window may have stored an answer since.
 */
export async function unlinkSharh(storage: StorageAdapter, link: MatnSharhLink): Promise<void> {
  const now = await findLink(storage, link.matnShamelaId, link.sharhShamelaId);
  if (now) await storage.putMatnSharhLink({ ...now, active: false, updatedAt: Date.now() });
}
