import { useCallback, useState } from 'react';
import { READING_MODE_PREFIX } from '../../lib/localKeys';

// Study or Reading mode: the two ways to read a book
// (docs/plans/lecture-mode.md; called Lecture mode until the owner renamed it
// on 2026-12-02, docs/plans/reading-vowels.md D1).
//
// Study is the reader as it always was: select a passage, translate it into a
// card, mark it. Reading mode is for following a lesson live: a tap on a
// paragraph shows its quick translation under it, and selection and marking
// are off so a tap can mean only that.
//
// Remembered per book, on this device, in localStorage under
// `shamela-reader.reading-mode.<bookId>` (D3). Per book because a book read in
// class and a book studied at home are read differently, and one switch for
// the whole library would have to be flipped at every change of book. In
// localStorage, not in the database, because it is how this tablet reads, not
// work on the book: it travels in a whole-tablet transfer (every
// `shamela-reader.` entry does, and the restore removes this tablet's own
// reading-mode entries first, so a book the sender read in Study is in Study
// here too: FOUND_ISSUES 156) and not in the work backup. Only Reading mode
// is written; Study is the entry's absence, so a book never switched leaves
// nothing behind.
//
// The entry is written `reading`. Before the rename it was written `lecture`,
// and a book saved that way must open as it was left, so both are read as
// Reading mode (`SAVED_AS_READING`). The old value is not rewritten when it is
// read: the next switch writes the new one, and an entry nobody touches keeps
// working as it is.
//
// A shared view has one mode, whatever this device remembers for the book
// (`useReadingMode`'s `fixed`). A shared chapter is read in Study: a visitor
// has no key, and Reading mode's only purpose is to translate. A shared matn
// and sharḥ is read in Reading mode: its key is in the file, and a student has
// no cards or marks to make (docs/plans/share-matn-sharh.md).

export type ReadingMode = 'study' | 'reading';

// Declared in lib/localKeys.ts, which the whole-tablet restore reads too.
export { READING_MODE_PREFIX };

/** The part of `Storage` the mode needs, so check V can hand in a fake. */
export interface ModeStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** What an entry may hold for Reading mode: today's value, and the one written before the rename. */
const SAVED_AS_READING: ReadonlySet<string> = new Set(['reading', 'lecture']);

/** The book's mode: Reading mode only for exactly `reading` or `lecture`, anything else Study. */
export function readReadingMode(store: ModeStore, bookId: string): ReadingMode {
  try {
    const saved = store.getItem(READING_MODE_PREFIX + bookId);
    return saved !== null && SAVED_AS_READING.has(saved) ? 'reading' : 'study';
  } catch {
    // Storage refused (a private window, a full quota): read as Study, the
    // reader as it always was.
    return 'study';
  }
}

export function writeReadingMode(store: ModeStore, bookId: string, mode: ReadingMode): void {
  try {
    if (mode === 'reading') store.setItem(READING_MODE_PREFIX + bookId, 'reading');
    else store.removeItem(READING_MODE_PREFIX + bookId);
  } catch {
    // Not remembered; the switch still holds for this visit.
  }
}

/**
 * The book's reading mode and its setter. Where it is `fixed`, in a shared
 * view, it cannot be changed and nothing is written.
 */
export function useReadingMode(
  bookId: string,
  fixed: ReadingMode | null,
): [ReadingMode, (mode: ReadingMode) => void] {
  // Both mount sites key the reader by book (App.tsx, ShareScreen.tsx), so the
  // book does not change under a mounted hook; the mode is read once.
  const [mode, setState] = useState<ReadingMode>(() => readReadingMode(localStore(), bookId));

  const setMode = useCallback(
    (next: ReadingMode) => {
      if (fixed) return;
      writeReadingMode(localStore(), bookId, next);
      setState(next);
    },
    [bookId, fixed],
  );

  return [fixed ?? mode, setMode];
}

/**
 * `window.localStorage`, or a store that remembers nothing where reading the
 * property itself throws (site data blocked): the reader then opens in
 * Study rather than not opening.
 */
export function localStore(): ModeStore {
  try {
    return window.localStorage;
  } catch {
    return { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
  }
}
