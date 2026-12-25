// localStorage names that more than one layer needs.
//
// The reading mode is kept per book under its prefix by the reader
// (ui/reader/readingMode.ts), what a tap shows there under another
// (ui/reader/tapShows.ts), and the madhhab names' switch under its own
// (madhhab/shownNames.ts). The whole-tablet restore
// (library/deviceTransfer.ts) must know them all to replace this tablet's entries
// with the sender's (FOUND_ISSUES 156). The library cannot import the UI, so
// the names live here, below all of them.

/** `shamela-reader.reading-mode.<bookId>` holds a book's Reading mode; its absence is Study. */
export const READING_MODE_PREFIX = 'shamela-reader.reading-mode.';

/** `shamela-reader.madhhab-names.<bookId>` is `on` for a book whose school names are coloured; its absence is off. */
export const MADHHAB_NAMES_PREFIX = 'shamela-reader.madhhab-names.';

/** `shamela-reader.tap-shows.<bookId>` is `translation` or `sharh` where a tap in Reading mode shows only that; its absence is both. */
export const TAP_SHOWS_PREFIX = 'shamela-reader.tap-shows.';

/** Settings kept per book as an entry or its absence, which a restore must clear before it writes the sender's. */
export const PER_BOOK_PREFIXES = [READING_MODE_PREFIX, TAP_SHOWS_PREFIX, MADHHAB_NAMES_PREFIX] as const;
