import { MADHHAB_NAMES_PREFIX } from '../lib/localKeys';
import type { Book } from '../types';

// Whether a book's school names are coloured: which books are offered it, and
// the switch (docs/plans/madhhab-colours.md, "The switch").
//
// Off until the owner turns it on in the book's Library menu, and remembered
// per book on this device in localStorage, as the reading mode is
// (ui/reader/readingMode.ts) and for the same reasons: it is how this tablet
// shows a book, not work on the book. Only `on` is written; off is the entry's
// absence.

/** Books whose names were measured against labels made by hand. */
const TESTED_BOOKS: ReadonlySet<number> = new Set([9849]);

export type NamesOffer = 'offered' | 'not-tested' | 'not-from-turath';

/**
 * Whether the switch is offered for a book. The rule was measured on turath's
 * text of it, and Shamela's differs (`Book.source`), so a copy crawled from
 * Shamela is not offered it.
 */
export function madhhabNamesOffer(book: Pick<Book, 'shamelaId' | 'source'>): NamesOffer {
  if (!TESTED_BOOKS.has(book.shamelaId)) return 'not-tested';
  return book.source === 'turath' ? 'offered' : 'not-from-turath';
}

/** The part of `Storage` the switch needs, so its check can hand in a fake. */
type SwitchStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Whether the switch is on. Reading `localStorage` itself can throw where site data is blocked: off then. */
export function readMadhhabNames(bookId: string, store?: SwitchStore): boolean {
  try {
    return (store ?? window.localStorage).getItem(MADHHAB_NAMES_PREFIX + bookId) === 'on';
  } catch {
    return false;
  }
}

export function writeMadhhabNames(bookId: string, on: boolean, store?: SwitchStore): void {
  try {
    const target = store ?? window.localStorage;
    if (on) target.setItem(MADHHAB_NAMES_PREFIX + bookId, 'on');
    else target.removeItem(MADHHAB_NAMES_PREFIX + bookId);
  } catch {
    // Not remembered; nothing else depends on it.
  }
}
