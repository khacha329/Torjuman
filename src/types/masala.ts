// A masʾala the owner saved from a book, to be asked about it later.
// Re-exported by index.ts: outside types/, import them from `types`.

/** How an answer went, as the owner judged it against the book's words. */
export type MasalaGrade = 'forgot' | 'partly' | 'knew';

export interface MasalaAnswer {
  /** When it was given. */
  at: number;
  grade: MasalaGrade;
  /**
   * The second asking of a forgotten card, at the end of the same review. It is
   * kept, and moves no date.
   */
  again?: true;
}

/** The question a card asks, and who worded it. The answer is never worded: it is the book's text. */
export type MasalaQuestion =
  /**
   * The chapter's heading and the ruling's first words, copied from the book.
   * `refused`: Gemini was asked, and what came back may not be used. It is not
   * asked again by itself, or every opening of the app would ask once more.
   */
  | { text: string; from: 'heading'; refused?: true }
  | { text: string; from: 'model'; model: string }
  /** The owner's own edit. */
  | { text: string; from: 'owner' };

export interface MasalaParagraph {
  blockId: string;
  /** The paragraph as it stood in the book when it was saved. */
  text: string;
  role: 'ruling' | 'evidence';
}

/**
 * One saved masʾala. In a store of its own (`masalaCards`, version 17) and not
 * per book, for `BookPlacement`'s reason: a book replaced or deleted must not
 * take the owner's cards with it. That is why it copies the book's title and
 * the paragraphs' text too, and can be asked with the book gone.
 *
 * The date it is next asked is not in the row. It is read from `createdAt` and
 * `answers` (`dueDay`, masala/review.ts), so that two tablets' histories can be
 * joined and the date worked out again.
 */
export interface MasalaCard {
  id: string;
  question: MasalaQuestion;
  shamelaId: number;
  bookTitle: string;
  /** The heading the first paragraph stands under. Null when the book gives none. */
  chapter: string | null;
  /** The printed place (ج/ص) of the first paragraph, when the book states it. */
  volume: number | null;
  printPage: number | null;
  paragraphs: MasalaParagraph[];
  /** Every answer ever given, oldest first. */
  answers: MasalaAnswer[];
  /** Kept, and not asked. */
  setAside: boolean;
  createdAt: number;
  /**
   * When the owner last changed anything but `answers`. An answer leaves it
   * alone, and so does a question the app fetched by itself: of two copies a
   * restore keeps the one edited later, and neither may make an older copy the
   * later edit.
   */
  updatedAt: number;
}
