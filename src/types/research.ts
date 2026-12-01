// Explain's library sources, the passages it quotes, and research profiles.
// Re-exported by index.ts: outside types/, import them from `types`.
//
// Explain answers from books, not from the web: the user's own imported books
// first, then the outside library sources a research profile names
// (retrieval/library/). Everything a card cites is a SourceRef, and every
// field of one comes from a source's own response — a book's record, a page's
// citation — never from a model. See README "Explain".

import type { TranslatedSegment } from './entities';

/**
 * A library Explain can search and open pages in.
 *
 * `own-books` is the user's imported books, read from IndexedDB. `turath` is
 * turath.io's search API (api.turath.io, through the Worker), used without its
 * maker's say-so by the owner's decision and dropped if turath objects
 * (DECISIONS, "Explain with turath"). `shamela-mcp` is Shamela's hosted MCP
 * server (mcp.shamela.ws, through the Worker). Explain itself only walks the
 * profile's list.
 */
export type LibrarySourceId = 'own-books' | 'turath' | 'shamela-mcp';

/**
 * Where a quoted passage stands, as the sources give it.
 *
 * Shamela, the books the app imports and turath all number books and pages the
 * same way (measured by the source spike: all 3,784 page ids of 9260 agree),
 * so `bookId` and `pageId` are Shamela's on every source and no mapping table
 * is kept. An own book's id is `shamela-<bookId>` and its page is the block's
 * `:p<pageId>`.
 */
export interface SourceRef {
  /** The source that opened the page the passage was sliced from. */
  sourceId: LibrarySourceId;
  /** Shamela's book id (9260). */
  bookId: number;
  /** Shamela's page id: the shamela.ws/book/<bookId>/<pageId> segment. */
  pageId: number;
  bookTitle: string;
  /** The book's author as the source names it. A footnote's speaker is not this author. */
  author: string;
  /** Printed volume and page (ج/ص), when the source states them. */
  volume: number | null;
  printPage: number | null;
  /** shamela.ws/book/<bookId>/<pageId>. */
  url: string;
  /** The page's main text, or its footnotes (the editor's or a commentator's). */
  field: 'body' | 'footnotes';
  /** The imported book's id when the page is in the user's library, so the reader can open it. */
  localBookId?: string;
}

/**
 * A passage an Explain card quotes.
 *
 * `arabic` is sliced by the app from the page text a source returned, between
 * the sentence numbers the model chose; nothing a model writes is ever shown
 * as a quotation (retrieval/library/quoteCheck.ts).
 */
export interface ExplainPassage {
  /**
   * The number the explanation's [n] marker gives it: its place in the
   * model's list, kept when an earlier pick was dropped by the quote check, so
   * a marker never points at another passage. A dropped pick's number is
   * missing from the card, which says so.
   */
  number: number;
  ref: SourceRef;
  /** Verbatim from the fetched page. */
  arabic: string;
  /**
   * Who is speaking. A footnote is the editor's or a commentator's, never the
   * book's author's, and is labelled so on the card.
   */
  speaker: 'author' | 'editor';
  /**
   * The English: `segmentSelection` cut the passage first, so a verse carries
   * the bundled muṣḥaf's English, a ḥadīth its verified English or the
   * "unavailable" note, and only prose the model's. Empty when the passage was
   * not translated (the card says why in `translationNote`).
   */
  segments: TranslatedSegment[];
  translationNote?: string;
  /**
   * A source's own check of the quotation, shown as a second signal. Never the
   * authority: the app's own word-for-word check against the fetched page is,
   * and a passage that fails it is not on the card at all. Shamela's MCP server
   * offers no quote check (v8.1.0); turath's (`TurathSource.checkQuote`) costs
   * a request a passage and adds nothing to a passage already sliced from the
   * page turath sent, so Explain does not call it and nothing sets this today.
   */
  sourceCheck?: { sourceId: LibrarySourceId; verdict: 'found' | 'not-found' | 'unknown' };
}

/**
 * A "book vol/page" the selection itself cites, with the page it resolves to
 * when the app could resolve it. The user's own imported books resolve one from
 * their page records, turath.io from its printed-page index; Shamela's MCP
 * server cannot.
 */
export interface PrintedCitation {
  /** The citation as the selection writes it. */
  text: string;
  bookTitle: string;
  volume: number | null;
  printPage: number;
  /** The page it resolves to, or null with `note` saying why not. */
  ref: SourceRef | null;
  note?: string;
}

/**
 * A research profile: which sources Explain consults and in what order, what
 * to look for, and what shape the answer takes. Edited in Settings →
 * Translation → Research profiles; four are seeded
 * (retrieval/library/researchProfiles.ts).
 */
export interface ResearchProfile {
  id: string;
  name: string;
  /**
   * In the order they are consulted. Your own books are always searched. Of
   * the online sources, the first is asked and each later one only takes over
   * when the one before it fails, is rate-limited, or finds nothing for a
   * phrase the selection quotes (retrieval/library/research.ts).
   */
  sources: LibrarySourceId[];
  /**
   * Marked for descriptive or conceptual questions: the online source suited
   * to them (Shamela's ranked, multi-phrase search) is asked first, ahead of
   * the precise one (turath). Absent on profiles saved before the flag
   * existed, which reads as false.
   */
  descriptive?: boolean;
  /**
   * Shamela category ids (14 = الفقه الحنفي). On Shamela, a priority for a
   * library-wide search; on the user's own books, a strict filter by the
   * book's category. Empty: no category.
   */
  categoryIds: number[];
  /**
   * Search the selected book's author first: own books by the same author, then
   * Shamela scoped to that author's name.
   */
  sameAuthor: boolean;
  /** Search imported dictionaries too (they are left out otherwise). */
  includeDictionaries: boolean;
  /** What to look for, in the owner's words; given to the model with the selection. */
  focus: string;
  /** The answer's shape, in the owner's words; given to the model as the output instruction. */
  output: string;
}
