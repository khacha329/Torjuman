import { useCallback, useState } from 'react';
import { TAP_SHOWS_PREFIX } from '../../lib/localKeys';
import { localStore, type ModeStore } from './readingMode';

// What a tap on a paragraph shows in Reading mode, in a matn with a linked
// sharḥ (docs/plans/matn-sharh.md, "What a tap shows"; the owner, 2026-12-25):
// its translation, its sharḥ's notes, or both. Offered nowhere else: with no
// sharḥ there is nothing to choose between.
//
// Sharh alone sends nothing to a model. Not the translation, nor the
// paragraphs ahead, nor machine vowelling: the matches are on the tablet.
//
// Remembered per book in localStorage, as the reading mode is and for the same
// reasons (readingMode.ts). Only a choice other than Both is written; Both is
// the entry's absence, and what a tap did before there was a choice.

export type TapShows = 'both' | 'translation' | 'sharh';

/** The book's choice: Both for anything but the two written. */
export function readTapShows(store: ModeStore, bookId: string): TapShows {
  try {
    const saved = store.getItem(TAP_SHOWS_PREFIX + bookId);
    return saved === 'translation' || saved === 'sharh' ? saved : 'both';
  } catch {
    return 'both';
  }
}

export function writeTapShows(store: ModeStore, bookId: string, shows: TapShows): void {
  try {
    if (shows === 'both') store.removeItem(TAP_SHOWS_PREFIX + bookId);
    else store.setItem(TAP_SHOWS_PREFIX + bookId, shows);
  } catch {
    // Not remembered; the choice still holds for this visit.
  }
}

export function useTapShows(bookId: string): [TapShows, (shows: TapShows) => void] {
  // The reader is keyed by book, so the choice is read once (useReadingMode).
  const [shows, setState] = useState<TapShows>(() => readTapShows(localStore(), bookId));
  const setShows = useCallback(
    (next: TapShows) => {
      writeTapShows(localStore(), bookId, next);
      setState(next);
    },
    [bookId],
  );
  return [shows, setShows];
}
