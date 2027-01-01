// Yunus Blum's glossary of technical terms, imported from a private file
// (scripts/build-terms-file.ts, docs/plans/terms.md).
// Re-exported by index.ts: outside types/, import them from `types`.

export interface TermQuote {
  arabic: string;
  english: string;
  source: string;
  url: string;
  /** The words were found in the book it cites when the file was made. */
  checked: boolean;
}

/** The Arabic spellings that lead to a term, a word or a phrase each. */
export interface TermSpellings {
  /** Nearly always the term: these open its card. */
  clear: string[];
  /** Everyday words too: the card stays folded under the dictionary. */
  everyday: string[];
  /** In a paragraph with one of these words, a clear spelling counts as everyday. */
  unless?: string[];
}

export interface TermCard {
  key: string;
  arabic: string;
  translit: string;
  /** What the word means outside the science. */
  literal: string;
  /** What it means as a term, every sense the author gives. */
  meaning: string;
  field: string;
  definition: TermQuote;
  more: TermQuote[];
  /** Keys of other cards in the same file. */
  related: string[];
  opposite: string[];
  spellings: TermSpellings;
}

/** The glossary as stored: one row, since a selection is looked for among all spellings. */
export interface TermsRecord {
  t: 'terms';
  cards: TermCard[];
}
