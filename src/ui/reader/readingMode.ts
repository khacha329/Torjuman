import { useCallback, useState } from 'react';

// Study or Lecture: the two ways to read a book (docs/plans/lecture-mode.md).
//
// Study is the reader as it always was: select a passage, translate it into a
// card, mark it. Lecture is for following a lesson live: a tap on a paragraph
// shows its quick translation under it, and selection and marking are off so a
// tap can mean only that.
//
// Remembered per book, on this device, in localStorage under
// `shamela-reader.reading-mode.<bookId>` (D3). Per book because a book read in
// class and a book studied at home are read differently, and one switch for
// the whole library would have to be flipped at every change of book. In
// localStorage, not in the database, because it is how this tablet reads, not
// work on the book: it travels in a whole-tablet transfer (every
// `shamela-reader.` entry does) and not in the work backup. Only Lecture is
// written; Study is the entry's absence, so a book never switched leaves
// nothing behind.
//
// A shared chapter is always read in Study (`useReadingMode`'s `readOnly`): a
// visitor has no key, and Lecture mode's only purpose is to translate.

export type ReadingMode = 'study' | 'lecture';

export const READING_MODE_PREFIX = 'shamela-reader.reading-mode.';

/** The part of `Storage` the mode needs, so check V can hand in a fake. */
export interface ModeStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** The book's mode: Lecture only for exactly `lecture`, anything else Study. */
export function readReadingMode(store: ModeStore, bookId: string): ReadingMode {
  try {
    return store.getItem(READING_MODE_PREFIX + bookId) === 'lecture' ? 'lecture' : 'study';
  } catch {
    // Storage refused (a private window, a full quota): read as Study, the
    // reader as it always was.
    return 'study';
  }
}

export function writeReadingMode(store: ModeStore, bookId: string, mode: ReadingMode): void {
  try {
    if (mode === 'lecture') store.setItem(READING_MODE_PREFIX + bookId, 'lecture');
    else store.removeItem(READING_MODE_PREFIX + bookId);
  } catch {
    // Not remembered; the switch still holds for this visit.
  }
}

/**
 * The book's reading mode and its setter. In a shared chapter it is Study
 * and cannot be changed, whatever this device remembers for the book.
 */
export function useReadingMode(
  bookId: string,
  readOnly: boolean,
): [ReadingMode, (mode: ReadingMode) => void] {
  // Both mount sites key the reader by book (App.tsx, ShareScreen.tsx), so the
  // book does not change under a mounted hook; the mode is read once.
  const [mode, setState] = useState<ReadingMode>(() => readReadingMode(localStore(), bookId));

  const setMode = useCallback(
    (next: ReadingMode) => {
      if (readOnly) return;
      writeReadingMode(localStore(), bookId, next);
      setState(next);
    },
    [bookId, readOnly],
  );

  return [readOnly ? 'study' : mode, setMode];
}

/**
 * `window.localStorage`, or a store that remembers nothing where reading the
 * property itself throws (site data blocked): the reader then opens in
 * Study rather than not opening.
 */
function localStore(): ModeStore {
  try {
    return window.localStorage;
  } catch {
    return { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
  }
}
