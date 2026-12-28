import { useEffect, useState, useSyncExternalStore } from 'react';
import { navigate, type Route } from '../../app/router';

// The paragraph a note of the sharḥ was opened from, so that Back returns to
// it with its translation open (docs/plans/matn-sharh.md, PR 6).
//
// Kept in the history entry's own state, not in a variable or the address.
// The reader is mounted afresh on Back, and an entry's state comes back with
// that entry and no other: the same book opened from the Library opens at its
// saved place. It also outlives the tab being put to sleep. In the address it
// would send every later reload to the paragraph.

const KEY = 'matnReturn';
/** On the same entry: how that paragraph's list stood, for a sharḥ that quotes its matn. */
const LIST = 'matnReturnList';
/** On the sharḥ's entry: the sharḥ's book, opened from a note, so the entry before it is the matn. */
const VISIT = 'matnVisit';
/** On a book's entry: the book, opened from a card in Review, so the entry before it is Review. */
const REVIEW = 'reviewVisit';

function stored(key: string): string | undefined {
  const state: unknown = window.history.state;
  if (typeof state !== 'object' || state === null) return undefined;
  const value: unknown = (state as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : undefined;
}

/** What put a paragraph's list in its order, and what was open in it. */
export interface ReturnList {
  /** The word tapped, whose passage came first. */
  word?: number;
  /** The passage whose phrases were open. */
  passage?: string;
}

function storedList(): ReturnList {
  const list = (window.history.state as Record<string, unknown> | null)?.[LIST];
  return typeof list === 'object' && list !== null ? list : {};
}

/** From paragraph `from` of the matn to `note`, a place in its sharḥ, with the way back kept on both entries. */
export function openNote(from: string, sharhId: string, note: Route, list: ReturnList = {}): void {
  window.history.replaceState({ ...window.history.state, [KEY]: from, [LIST]: list }, '');
  navigate(note);
  // The new entry is already the current one: a change of the hash is made at once.
  window.history.replaceState({ [VISIT]: sharhId }, '');
}

/** From a card in Review to its paragraph in the book. What Review showed is kept on its own entry (ReviewScreen.tsx). */
export function openFromReview(bookId: string, blockId: string): void {
  navigate({ name: 'reader', bookId, blockId });
  window.history.replaceState({ [REVIEW]: bookId }, '');
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

/**
 * Whether this book was opened from a note of its matn: then the reader shows
 * "Back to matn", which is the browser's own Back, so the two cannot differ.
 */
export function useOpenedFromMatn(bookId: string): boolean {
  return useSyncExternalStore(subscribe, () => stored(VISIT) === bookId);
}

/** The same, for a book opened from a card in Review: "Back to review". */
export function useOpenedFromReview(bookId: string): boolean {
  return useSyncExternalStore(subscribe, () => stored(REVIEW) === bookId);
}

let leaving = false;

/** The browser's Back, once: a second tap before the matn, or Review, is there would go back past it. */
export function goBack(): void {
  if (leaving) return;
  leaving = true;
  window.addEventListener('hashchange', () => { leaving = false; }, { once: true });
  window.history.back();
}

/**
 * The paragraph this open of the book returns to, if any, and the block to
 * open at: that paragraph, until a link names another block. Used once, so a
 * reload opens the saved place as ever.
 */
export function useReturnPlace(startBlockId: string | undefined): { blockId: string | undefined; list: ReturnList; openAt: string | undefined } {
  const [first] = useState(() => ({ blockId: stored(KEY), list: storedList(), startBlockId }));
  useEffect(() => {
    if (stored(KEY) === undefined) return;
    window.history.replaceState({ ...window.history.state, [KEY]: undefined, [LIST]: undefined }, '');
  }, []);
  return {
    blockId: first.blockId,
    list: first.list,
    openAt: startBlockId === first.startBlockId ? (first.blockId ?? startBlockId) : startBlockId,
  };
}
