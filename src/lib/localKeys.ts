// localStorage names that more than one layer needs.
//
// The reading mode is kept per book under this prefix by the reader
// (ui/reader/readingMode.ts), and the whole-tablet restore
// (library/deviceTransfer.ts) must know it to replace this tablet's entries
// with the sender's (FOUND_ISSUES 156). The library cannot import the UI, so
// the name lives here, below both.

/** `shamela-reader.reading-mode.<bookId>` holds a book's Reading mode; its absence is Study. */
export const READING_MODE_PREFIX = 'shamela-reader.reading-mode.';
