// The library sources, the quotes a Sources card holds, the passages an older
// Explain card quoted, and research profiles.
// Re-exported by index.ts: outside types/, import them from `types`.
//
// Sources answers from books, not from the web: the user's own imported books
// first, then the outside library sources a research profile names
// (retrieval/library/). Everything a card cites is a SourceRef, and every
// field of one comes from a source's own response — a book's record, a page's
// citation — never from a model. See README "Sources and Explain".

import type { TranslatedSegment } from './entities';
import type { TranslationErrorKind, TranslationUsage } from './translation';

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
 * One quote on a Sources card: the sentence or sentences around a search
 * phrase's words on a page a source returned, sliced by the app and checked
 * word for word against that page (retrieval/library/sourceQuotes.ts). No
 * model chooses it, writes it or references it.
 */
export interface SourceQuote {
  /**
   * Its number on the card, from 1, fixed when the card is made: what an
   * explanation's [n] cites.
   */
  number: number;
  ref: SourceRef;
  /** Verbatim from the fetched page. */
  arabic: string;
  /** A footnote is the editor's or a commentator's, never the book's author's. */
  speaker: 'author' | 'editor';
  /** The search phrase whose words the quote holds. */
  term: string;
  /** Its English, made only when asked for ("Translate"). */
  translation?: QuoteTranslation;
}

/**
 * A quote's English, on demand (translation/sources.ts `translateQuote`).
 *
 * `segmentSelection` cuts the quote first (offline/passageCut.ts), so a verse
 * carries the bundled muṣḥaf's English, a ḥadīth the imported collection's
 * verified English when the text search recognises it whole, else its Arabic
 * with the ḥadīth it is from named in English, or "unidentified ḥadīth". Only
 * the prose between them reaches the model (Gemini Flash-Lite).
 */
export interface QuoteTranslation {
  status: 'loading' | 'complete' | 'error';
  segments: TranslatedSegment[];
  /** The model the prose went to; '' when the quote had no prose, so nothing was asked. */
  model: string;
  usage?: TranslationUsage;
  /** Null: Gemini's free tier is counted in requests, and models.ts has no price for it. */
  costUsd?: number | null;
  /** A reply that could not be used whole, kept (FOUND_ISSUES 54). */
  rawResponse?: string;
  error?: string;
  errorKind?: TranslationErrorKind;
}

/** A source's own count of the pages a search phrase matched (turath.io gives one). */
export interface SourceTotal {
  sourceId: LibrarySourceId;
  term: string;
  count: number;
}

/**
 * Claude's reading of a Sources card's quotes, made only when the user asks
 * (translation/explain.ts). Labelled on the card as Claude's and unverified:
 * it is the one generated text a Sources card holds. It cites the card's
 * quotes as [n] and cannot add any: a [n] that names no quote on the card is
 * removed and counted in `removedCitations`.
 */
export interface SourcesExplanation {
  id: string;
  createdAt: number;
  status: 'loading' | 'complete' | 'error';
  /** The explanation, its [n] markers limited to the card's quotes. */
  text: string;
  providerId: 'anthropic';
  model: string;
  /** The [n] markers removed because no quote on the card had that number. */
  removedCitations?: number;
  usage?: TranslationUsage;
  costUsd?: number | null;
  /** The reply as it came, kept when it failed or could not be read (FOUND_ISSUES 54). */
  rawResponse?: string;
  error?: string;
  errorKind?: TranslationErrorKind;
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
