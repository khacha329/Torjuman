import type { LibrarySourceId, SourceRef } from '../../types';

// The one shape every library Explain consults has to fit.
//
// Explain walks a research profile's list of source ids, looks each up in the
// table it is handed, and talks only to this interface: it searches, opens the
// pages it might quote from, and resolves a printed page where a source can.
// Nothing in translation/explain.ts or retrieval/library/research.ts names a
// source. So a new source (turath.io, once its maker answers: DECISIONS,
// "Explain via library sources") is a class here, its id in
// `LibrarySourceId`, a label in researchProfiles.ts and on the card
// (ExplanationCardView's SOURCE_NAMES), and an entry in the table
// ui/reader/useExplanations.ts builds; Explain itself does not change.
//
// Shape taken from the source spike's sketch (local-data/results/sources.md,
// "Sketch: LibrarySource"), with two changes: pages are opened in batches,
// since Shamela opens up to eight in one request and every request counts
// against a limit it does not publish; and a search takes several terms at
// once, since Shamela's library-wide search does too.

/** What Explain asks a source to find. */
export interface SearchQuery {
  /** Arabic search terms, as the model wrote them. */
  terms: string[];
  /** Strict: only these books (Shamela ids). */
  bookIds?: number[];
  /** Strict: only books by these authors, by name as a book record gives it. */
  authorNames?: string[];
  /**
   * Shamela category ids. Shamela treats them as a priority on a
   * library-wide search; own books as a strict filter.
   */
  categoryIds?: number[];
  /** Search dictionaries too (own books leaves them out otherwise). */
  includeDictionaries?: boolean;
  /** At most this many hits. */
  limit: number;
}

/** A page a search found. Its snippet is never quoted: Explain quotes only opened pages. */
export interface SearchHit {
  ref: SourceRef;
  /** For ranking and the model's orientation only. */
  snippet: string;
}

export interface SearchResult {
  hits: SearchHit[];
  /**
   * What the source said when it found nothing, verbatim, when it said
   * anything (Shamela: "No matches in the selected scope; this does not
   * establish corpus absence"). A source that always returns ranked pages
   * cannot say a phrase is absent; the app's own check on the opened page
   * decides what is quoted.
   */
  emptyNote?: string;
}

/** A page as a source returned it. Never altered after this. */
export interface OpenedPage {
  /** The page's reference; `field` is 'body'. */
  ref: SourceRef;
  body: string;
  /**
   * The page's footnotes, the editor's or a commentator's. Null when the
   * source cannot say (the user's imported books: the crawl keeps no
   * footnotes); '' when the source says the page has none.
   */
  footnotes: string | null;
}

export interface PageLocation {
  bookId: number;
  pageId: number;
}

export interface LibrarySource {
  readonly id: LibrarySourceId;
  /** As the card names it: "your books", "Shamela". */
  readonly label: string;
  search(query: SearchQuery): Promise<SearchResult>;
  /** Pages in the order asked; a page the source does not have is left out. */
  openPages(pages: PageLocation[]): Promise<OpenedPage[]>;
  /**
   * The page a printed volume and page land on, or null when this source has
   * the book but not that page. Absent on a source that cannot resolve a
   * printed page at all (Shamela's MCP server has no tool for it in v8.1.0).
   */
  resolvePrintedPage?(bookId: number, volume: number | null, printPage: number): Promise<SourceRef | null>;
  /**
   * A source's own check of a quotation on a page: a second signal for the
   * card, never the authority. Absent where the source offers none (Shamela's
   * MCP server: none in v8.1.0; the spike found its scoped search returns
   * ranked pages even for an invented sentence).
   */
  checkQuote?(page: PageLocation, quote: string): Promise<'found' | 'not-found' | 'unknown'>;
}

/**
 * Why a source failed. `rate-limited` is retried once and then handed over to
 * the next source (retrieval/library/research.ts); the others are handed over
 * at once. A limit is never worked around: no second retry, no other route.
 */
export type LibrarySourceErrorKind = 'rate-limited' | 'unreachable' | 'refused' | 'malformed';

export class LibrarySourceError extends Error {
  readonly kind: LibrarySourceErrorKind;
  readonly sourceId: LibrarySourceId;
  /** From a Retry-After header, when the source sent one. */
  readonly retryAfterSeconds: number | null;

  constructor(
    sourceId: LibrarySourceId,
    kind: LibrarySourceErrorKind,
    message: string,
    retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = 'LibrarySourceError';
    this.sourceId = sourceId;
    this.kind = kind;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** shamela.ws's address for a page: what every reference on a card links to. */
export function shamelaPageUrl(bookId: number, pageId: number): string {
  return `https://shamela.ws/book/${bookId}/${pageId}`;
}
