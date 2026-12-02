import type { HttpClient } from '../../platform/http/HttpClient';
import type { SourceRef } from '../../types';
import { expandHonorifics } from '../../lib/arabic';
import {
  LibrarySourceError,
  shamelaPageUrl,
  type LibrarySource,
  type OpenedPage,
  type PageLocation,
  type SearchHit,
  type SearchQuery,
  type SearchResult,
  type TermCount,
} from './LibrarySource';
import { pageKey } from './merge';
import { quoteWords, wordsWithin } from './quoteCheck';

// turath.io's search API (api.turath.io, `ver=3`) as a LibrarySource: the
// precise outside source a Sources search asks, asked after the user's own books and before
// Shamela's MCP server.
//
// Used without its maker's say-so. Its CORS answers only https://app.turath.io
// and it publishes no terms (source spike, 2026-11-30, local-data/results/
// sources.md); the owner decided to use it through the Worker's /turath-api
// route anyway, and to stop if turath objects or blocks it (DECISIONS,
// "Explain with turath"). So this source is deliberately gentle:
//
// - at most two requests a second, across every search in the tab
//   (`pace`), and only when a search the user confirmed asks: nothing is prefetched and
//   nothing runs in the background;
// - each page opened and each book's record and printed-page index kept in
//   memory for the rest of the session, so none is asked for twice (no
//   store, no database change). Searches are not kept: a search retried
//   after a limit asks its terms again;
// - a 429 or 5xx is thrown with its Retry-After, and research.ts retries it
//   once and then hands over to Shamela with a note on the card.
//
// What the spike measured and this relies on: the same book and page ids as
// Shamela on all 3,784 pages of 9260, so every reference links to shamela.ws;
// a page's footnotes inline after a line of underscores; honorific ligatures
// (﵀ ﵁ ﷺ …) where Shamela writes the words, expanded here before anything
// is shown or folded; a `count` with every search, 0 when nothing matches.

const API = 'https://api.turath.io';
/** The API revision the spike measured and every request names. */
const VERSION = '3';
/** Two requests a second at most: the owner's order. */
const MIN_GAP_MS = 500;
/** turath returns twenty hits a page of results; a Sources search never asks for a second page. */
const HITS_PER_REQUEST = 20;

// ---------------------------------------------------------------------------
// Parsing. Pure, and exported so `npm run verify` runs them over the spike's
// recorded responses (fixtures/sources/turath/).
// ---------------------------------------------------------------------------

/** What turath's `meta` (a JSON string inside the JSON) says about a page. */
export interface TurathPageMeta {
  pageId: number;
  /** Printed volume, when it is a number ("1"); null for "" or a name such as «مقدمة». */
  volume: number | null;
  /** Printed page, when it is a number. */
  printPage: number | null;
  bookName: string;
  authorName: string;
  headings: string[];
}

export function parsePageMeta(meta: unknown): TurathPageMeta | null {
  let record: Record<string, unknown> | null = null;
  if (typeof meta === 'string') {
    try {
      record = JSON.parse(meta) as Record<string, unknown>;
    } catch {
      return null;
    }
  } else if (meta && typeof meta === 'object') {
    record = meta as Record<string, unknown>;
  }
  if (!record) return null;
  const pageId = Number(record.page_id);
  if (!Number.isInteger(pageId) || pageId <= 0) return null;
  return {
    pageId,
    volume: wholeNumber(record.vol),
    printPage: wholeNumber(record.page),
    bookName: typeof record.book_name === 'string' ? expandHonorifics(record.book_name) : '',
    authorName: typeof record.author_name === 'string' ? expandHonorifics(record.author_name) : '',
    headings: Array.isArray(record.headings) ? record.headings.filter((h): h is string => typeof h === 'string') : [],
  };
}

function wholeNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isInteger(value) && value > 0 ? value : null;
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const number = Number(value.trim());
    return number > 0 ? number : null;
  }
  return null;
}

const ENTITIES: Record<string, string> = { '&quot;': '"', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&#39;': "'", '&nbsp;': ' ' };

/**
 * turath's page or snippet markup as plain text: its tags (a title's
 * `<span data-type="title">`, a hit's `<em>`) dropped and their text kept,
 * the five entities it was seen to use decoded, and the honorific ligatures
 * written out. Nothing else changes: «», ﴾﴿ and its tanwīn order stay as
 * turath typesets them, and the letter folds absorb them.
 */
export function turathPlainText(markup: string): string {
  return expandHonorifics(markup.replace(/<[^>]*>/g, '').replace(/&(?:quot|amp|lt|gt|#39|nbsp);/g, (entity) => ENTITIES[entity]));
}

/**
 * The line turath puts between a page's text and its footnotes: underscores
 * alone on a line («_________» in every recording that has notes).
 */
const FOOTNOTE_RULE = /\n[ \t]*_{5,}[ \t]*\n/;

/**
 * A page's text split at the footnote line. Footnotes are '' when the page
 * has no line: turath carries the notes in the page text, so a page without
 * the line has none.
 */
export function splitFootnotes(text: string): { body: string; footnotes: string } {
  const rule = FOOTNOTE_RULE.exec(text);
  if (!rule) return { body: text.trim(), footnotes: '' };
  return { body: text.slice(0, rule.index).trim(), footnotes: text.slice(rule.index + rule[0].length).trim() };
}

function refOf(bookId: number, meta: TurathPageMeta): SourceRef {
  return {
    sourceId: 'turath',
    bookId,
    pageId: meta.pageId,
    bookTitle: meta.bookName,
    author: meta.authorName,
    volume: meta.volume,
    printPage: meta.printPage,
    url: shamelaPageUrl(bookId, meta.pageId),
    field: 'body',
  };
}

/** A `/page` answer: `{ meta, text }`. Null when it holds no page. */
export function parsePage(bookId: number, payload: unknown): OpenedPage | null {
  if (!payload || typeof payload !== 'object') return null;
  const record = payload as { meta?: unknown; text?: unknown };
  const meta = parsePageMeta(record.meta);
  if (!meta || typeof record.text !== 'string') return null;
  const { body, footnotes } = splitFootnotes(turathPlainText(record.text));
  return { ref: refOf(bookId, meta), body, footnotes };
}

/** A `/search` answer: `{ count, data: [{ book_id, meta, snip, text }] }`. */
export function parseSearch(payload: unknown, term?: string): { count: number; hits: SearchHit[] } {
  if (!payload || typeof payload !== 'object') {
    throw new LibrarySourceError('turath', 'malformed', 'turath sent a search reply that is not an object.');
  }
  const record = payload as { count?: unknown; data?: unknown };
  if (!Array.isArray(record.data)) {
    throw new LibrarySourceError('turath', 'malformed', 'turath sent a search reply with no results list.');
  }
  const hits: SearchHit[] = [];
  for (const entry of record.data as Record<string, unknown>[]) {
    const bookId = Number(entry?.book_id);
    const meta = parsePageMeta(entry?.meta);
    if (!Number.isInteger(bookId) || bookId <= 0 || !meta) continue;
    hits.push({
      ref: refOf(bookId, meta),
      snippet: typeof entry.snip === 'string' ? turathPlainText(entry.snip) : '',
      ...(term !== undefined ? { term } : {}),
    });
  }
  const count = Number(record.count);
  return { count: Number.isFinite(count) ? count : hits.length, hits };
}

/** What a Sources search needs from a book's record: its author's id and its printed-page index. */
export interface TurathBookIndex {
  authorId: number | null;
  volumes: string[];
  /** "vol,page" → page id. */
  printedToPage: Record<string, number>;
}

/** A `/book?include=indexes` answer, or `/book` alone (no index: an empty map). */
export function parseBook(payload: unknown): TurathBookIndex | null {
  if (!payload || typeof payload !== 'object') return null;
  const record = payload as { meta?: { author_id?: unknown }; indexes?: { volumes?: unknown; print_pg_to_pg?: unknown } };
  if (!record.meta || typeof record.meta !== 'object') return null;
  const authorId = Number(record.meta.author_id);
  const volumes = Array.isArray(record.indexes?.volumes) ? record.indexes.volumes.map(String) : [];
  const printedToPage: Record<string, number> = {};
  const map = record.indexes?.print_pg_to_pg;
  if (map && typeof map === 'object') {
    for (const [key, value] of Object.entries(map as Record<string, unknown>)) {
      if (typeof value === 'number' && Number.isInteger(value)) printedToPage[key] = value;
    }
  }
  return { authorId: Number.isInteger(authorId) && authorId > 0 ? authorId : null, volumes, printedToPage };
}

/**
 * The page id a printed volume and page land on. With no volume, a one-volume
 * book's only volume; a book of several volumes then resolves to nothing,
 * rather than to a guess (the own-books rule).
 */
export function printedPageId(index: TurathBookIndex, volume: number | null, printPage: number): number | null {
  if (volume !== null) return index.printedToPage[`${volume},${printPage}`] ?? null;
  if (index.volumes.length !== 1) return null;
  return index.printedToPage[`${index.volumes[0]},${printPage}`] ?? null;
}

// ---------------------------------------------------------------------------
// The pace and the session's memory, shared by every TurathSource in the tab
// (useSources makes one per search).
// ---------------------------------------------------------------------------

let lastRequestAt = Number.NEGATIVE_INFINITY;
let queue: Promise<void> = Promise.resolve();

/**
 * Wait for the next free slot: requests leave at least MIN_GAP_MS apart, one
 * after another, however many searches ask at once.
 */
function pace(now: () => number, sleep: (ms: number) => Promise<void>): Promise<void> {
  const turn = queue.then(async () => {
    const wait = lastRequestAt + MIN_GAP_MS - now();
    if (wait > 0) await sleep(wait);
    lastRequestAt = now();
  });
  queue = turn.catch(() => undefined);
  return turn;
}

/** Pages opened and books read this session, by key; dropped with the tab. */
const pageMemory = new Map<string, OpenedPage>();
const bookMemory = new Map<string, Promise<TurathBookIndex | null>>();

/** For the checks: forget the session, as a reload would. */
export function forgetTurathSession(): void {
  pageMemory.clear();
  bookMemory.clear();
  lastRequestAt = Number.NEGATIVE_INFINITY;
  queue = Promise.resolve();
}

// ---------------------------------------------------------------------------
// The source.
// ---------------------------------------------------------------------------

export interface TurathClock {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

const realClock: TurathClock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

export class TurathSource implements LibrarySource {
  readonly id = 'turath' as const;
  readonly label = 'turath.io';
  /** AND-of-words with stemming, and a count: built for a phrase as written. */
  readonly suitedTo = 'exact' as const;

  private readonly http: HttpClient;
  private readonly clock: TurathClock;

  constructor(http: HttpClient, clock: TurathClock = realClock) {
    this.http = http;
    this.clock = clock;
  }

  /**
   * One request per term (turath's `q` takes one), each with the query's
   * filters, until `limit` hits are in hand; the rest of the terms are still
   * searched, one hit each at most, so research.ts can tell which terms
   * turath had nothing for. Every hit carries the term that found it.
   */
  async search(query: SearchQuery): Promise<SearchResult> {
    const terms = query.terms.map((term) => term.trim()).filter(Boolean);
    if (terms.length === 0) return { hits: [] };

    const filters = new URLSearchParams();
    if (query.bookIds?.length) filters.set('book', query.bookIds.join(','));
    if (query.authorNames?.length) {
      // turath filters by author id, which only its record of a book by that
      // author gives. With no such book, there is no author scope to search.
      const authorId = query.authorOfBookId ? (await this.book(query.authorOfBookId, false))?.authorId ?? null : null;
      if (authorId === null) return { hits: [] };
      filters.set('author', String(authorId));
    }
    if (query.categoryIds?.length) filters.set('cat', query.categoryIds.join(','));

    const hits: SearchHit[] = [];
    const counts: TermCount[] = [];
    for (const term of terms) {
      const params = new URLSearchParams({ q: term, ver: VERSION });
      for (const [key, value] of filters) params.set(key, value);
      const result = parseSearch(await this.getJson(`/search?${params}`), term);
      // The count and every page of the first results, before the cut below:
      // research.ts decides from these whether turath found a quoted phrase
      // beyond the selection, which one kept hit could not show.
      counts.push({ term, count: result.count, pages: result.hits.map((hit) => pageKey(hit.ref)) });
      const room = Math.max(1, query.limit - hits.length);
      hits.push(...result.hits.slice(0, Math.min(room, HITS_PER_REQUEST)));
    }
    const empty = counts.filter((entry) => entry.count === 0).map((entry) => `«${entry.term}»`);
    return {
      hits,
      counts,
      ...(hits.length === 0 ? { emptyNote: `turath.io counted no page for ${empty.join(', ')}.` } : {}),
    };
  }

  /** Each page by its own request, or from this session's memory. */
  async openPages(pages: PageLocation[]): Promise<OpenedPage[]> {
    const opened: OpenedPage[] = [];
    for (const page of pages) {
      const found = await this.page(page.bookId, page.pageId);
      if (found) opened.push(found);
    }
    return opened;
  }

  async resolvePrintedPage(bookId: number, volume: number | null, printPage: number): Promise<SourceRef | null> {
    const index = await this.book(bookId, true);
    if (!index) return null;
    const pageId = printedPageId(index, volume, printPage);
    if (pageId === null) return null;
    // Opened now, so the reference carries the page's own title, author and
    // ج/ص; research.ts then opens it again from memory, at no request.
    return (await this.page(bookId, pageId))?.ref ?? null;
  }

  /**
   * turath's count for the quotation in the page's book: 0 is 'not-found'. A
   * hit is confirmed here, word for word after folding, against the page
   * itself (body and footnotes); a quotation turath counts somewhere in the
   * book but not on this page is 'unknown'. Sources does not call it: every
   * passage is already sliced from the page and checked
   * (types/research.ts, `sourceCheck`).
   */
  async checkQuote(page: PageLocation, quote: string): Promise<'found' | 'not-found' | 'unknown'> {
    const params = new URLSearchParams({ q: quote, ver: VERSION, book: String(page.bookId) });
    const { count } = parseSearch(await this.getJson(`/search?${params}`));
    if (count === 0) return 'not-found';
    const opened = await this.page(page.bookId, page.pageId);
    if (!opened) return 'unknown';
    const words = quoteWords(quote);
    return wordsWithin(words, quoteWords(`${opened.body}\n${opened.footnotes ?? ''}`)) ? 'found' : 'unknown';
  }

  private async page(bookId: number, pageId: number): Promise<OpenedPage | null> {
    const key = `${bookId}/${pageId}`;
    const kept = pageMemory.get(key);
    if (kept) return kept;
    const params = new URLSearchParams({ book_id: String(bookId), pg: String(pageId), ver: VERSION });
    const page = parsePage(bookId, await this.getJson(`/page?${params}`, true));
    if (page) pageMemory.set(key, page);
    return page;
  }

  /**
   * A book's record, with its printed-page index when `withIndex`; the
   * record alone (a few hundred bytes) serves an author scope. Kept for the
   * session; a failed read is not kept, so the next search asks again.
   */
  private book(bookId: number, withIndex: boolean): Promise<TurathBookIndex | null> {
    const key = `${bookId}${withIndex ? '+indexes' : ''}`;
    const indexed = bookMemory.get(`${bookId}+indexes`);
    if (!withIndex && indexed) return indexed;
    let kept = bookMemory.get(key);
    if (!kept) {
      const params = new URLSearchParams({ id: String(bookId), ...(withIndex ? { include: 'indexes' } : {}), ver: VERSION });
      kept = this.getJson(`/book?${params}`, true).then(parseBook);
      bookMemory.set(key, kept);
      kept.catch(() => bookMemory.delete(key));
    }
    return kept;
  }

  /**
   * One paced GET, its answer read as JSON. `missingIsNull`: a 404 (a book or
   * page turath does not have) is null, not a failure.
   */
  private async getJson(path: string, missingIsNull = false): Promise<unknown> {
    await pace(this.clock.now, this.clock.sleep);
    let response;
    try {
      response = await this.http.get(`${API}${path}`, { headers: { Accept: 'application/json' } });
    } catch (error) {
      if (error instanceof Error && error.name === 'ProxyUnavailableError') {
        throw new LibrarySourceError(
          'turath',
          'unreachable',
          'this build has no proxy, and turath.io can only be reached through one (proxy/worker.js, its /turath-api route)',
        );
      }
      const reason = error instanceof Error ? error.message : String(error);
      throw new LibrarySourceError('turath', 'unreachable', `turath.io could not be reached: ${reason}`);
    }

    // An answer the Worker wrote itself, not turath: a Worker deployed before
    // the /turath-api route (404 "No route for …"), this site's origin not in
    // its ALLOWED_ORIGINS (403), or turath out of its reach (502). Named as
    // such, and never kept as "turath does not have this book".
    const fromProxy = proxyError(response.body);
    if (fromProxy !== null && (response.status === 404 || response.status === 403 || response.status === 502)) {
      throw new LibrarySourceError(
        'turath',
        response.status === 403 ? 'refused' : 'unreachable',
        response.status === 404 ? 'the deployed proxy has no /turath-api route yet (redeploy proxy/worker.js)' : `the proxy: ${fromProxy}`,
      );
    }

    const retryAfter = retryAfterSeconds(response.headers?.['retry-after']);
    if (response.status === 429) {
      throw new LibrarySourceError('turath', 'rate-limited', 'turath.io is limiting requests (HTTP 429).', retryAfter);
    }
    if (response.status >= 500) {
      throw new LibrarySourceError('turath', 'temporary', `HTTP ${response.status} from turath.io`, retryAfter);
    }
    if (response.status === 401 || response.status === 403) {
      // Possibly turath refusing this app's proxy: the owner's rule is then to
      // stop using it (DECISIONS, "Explain with turath"), which is his call to
      // make from the card's note, not the app's to work around.
      throw new LibrarySourceError('turath', 'refused', `turath.io refused the request (HTTP ${response.status}).`);
    }
    if (response.status === 404 && missingIsNull) return null;
    if (!response.ok) {
      throw new LibrarySourceError('turath', 'unreachable', `turath.io answered HTTP ${response.status}.`);
    }
    try {
      return JSON.parse(response.body) as unknown;
    } catch {
      throw new LibrarySourceError('turath', 'malformed', 'turath.io sent a reply that is not JSON.');
    }
  }
}

/**
 * The message of an error the Worker wrote itself (proxy/worker.js `fail`:
 * `{ "error": "…" }`, naming its routes, its ALLOWED_ORIGINS or the host it
 * could not reach), or null for anything else.
 */
function proxyError(body: string): string | null {
  if (!body.trimStart().startsWith('{')) return null;
  try {
    const error = (JSON.parse(body) as { error?: unknown }).error;
    return typeof error === 'string' && /^(No route for|Origin .* ALLOWED_ORIGINS|Could not reach)/s.test(error) ? error : null;
  } catch {
    return null;
  }
}

/** Retry-After in seconds; its HTTP-date form is read as a date from now. Null when absent or unreadable. */
function retryAfterSeconds(value: string | undefined): number | null {
  if (value === undefined || value.trim() === '') return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, Math.ceil((date - Date.now()) / 1000)) : null;
}
