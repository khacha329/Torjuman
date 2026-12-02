import { isProxyUnavailable, type HttpClient } from '../../platform/http/HttpClient';
import type { SourceRef } from '../../types';
import { parseArabicNumber } from '../../lib/arabic';
import {
  LibrarySourceError,
  shamelaPageUrl,
  type LibrarySource,
  type OpenedPage,
  type PageLocation,
  type SearchHit,
  type SearchQuery,
  type SearchResult,
} from './LibrarySource';

// Shamela's hosted MCP server (https://mcp.shamela.ws, server 8.1.0 when the
// source spike measured it on 2026-11-30) as a LibrarySource.
//
// It is an MCP server: JSON-RPC 2.0 in a POST body, four tools (shamela_find,
// shamela_find_scoped, shamela_open, shamela_open_many). It refuses any
// request carrying an Origin header, so a browser cannot call it directly; the
// app reaches it through the Worker's /shamela-mcp route (proxy/worker.js),
// which builds its outbound headers from scratch. Every response the spike
// recorded was application/json; the server may answer a POST with an SSE
// stream instead, and `parseRpcBody` reads that too, though no real SSE reply
// has been seen (spike, "Session / transport").
//
// What is deliberately not used:
//
// - The `instructions` its initialize returns (4 KB of Arabic answer-writing
//   guidance for an LLM client) and the `notice` on every search. A Sources
//   card quotes only page text, under the app's own rules: quote only opened
//   pages, a footnote is the editor's; Explain gives Claude only those quotes. DECISIONS, "Explain via library
//   sources".
// - Search previews and `evidence.sources` as quotable text. Shamela's own
//   terms call previews "not citable" until the page is opened, and the order
//   is that every page quoted is opened first. Searches here return
//   locations; `openPages` returns text.
// - Any quote check: v8.1.0 has none, and its scoped search returns ranked
//   pages even for an invented sentence (spike, "Quote check"), so a
//   non-empty result proves nothing.

const ENDPOINT = 'https://mcp.shamela.ws/';
/** The protocol revision the spike negotiated and the server answered with. */
const PROTOCOL_VERSION = '2025-06-18';
/** shamela_find_scoped's own ceiling on `limit`. */
const SCOPED_LIMIT_MAX = 20;
/** shamela_open_many's ceiling on pages per call. */
const OPEN_MANY_MAX = 8;
/**
 * Per page, the most the server gives (it cuts a longer page and returns a
 * cursor). 16,000 characters held every page the spike opened whole.
 */
const OPEN_MAX_CHARS = 16_000;
const OPEN_MAX_TOTAL_CHARS = 64_000;

// ---------------------------------------------------------------------------
// Parsing. Pure, and exported so `npm run verify` runs them over the spike's
// recorded responses (fixtures/sources/shamela-mcp/).
// ---------------------------------------------------------------------------

/** A JSON-RPC response as the server sends it. */
interface RpcResponse {
  jsonrpc?: string;
  id?: number | string | null;
  result?: unknown;
  error?: { code?: number; message?: string };
}

/**
 * The JSON-RPC message in a response body: plain JSON, or the last `data:`
 * line of an SSE stream that holds a response (MCP's streamable HTTP lets a
 * server answer either way). Null when the body holds neither.
 */
export function parseRpcBody(body: string): RpcResponse | null {
  const trimmed = body.trim();
  if (trimmed === '') return null;
  if (trimmed.startsWith('{')) {
    try {
      return JSON.parse(trimmed) as RpcResponse;
    } catch {
      return null;
    }
  }
  // SSE: events separated by blank lines, the payload on `data:` lines.
  let last: RpcResponse | null = null;
  for (const event of trimmed.split(/\r?\n\r?\n/)) {
    const data = event
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).replace(/^ /, ''))
      .join('\n');
    if (data === '') continue;
    try {
      const message = JSON.parse(data) as RpcResponse;
      if ('result' in message || 'error' in message) last = message;
    } catch {
      // A keep-alive or a partial event; the response is in another one.
    }
  }
  return last;
}

/**
 * A tool call's payload: `structuredContent` when the server sends it (every
 * recorded call did), otherwise the JSON in the first text content block.
 * Throws `refused` on a tool error, `malformed` on anything unreadable.
 */
export function toolPayload(message: RpcResponse | null): Record<string, unknown> {
  if (!message) throw new LibrarySourceError('shamela-mcp', 'malformed', 'Shamela sent an empty or unreadable reply.');
  if (message.error) {
    const text = message.error.message ?? `error ${message.error.code ?? ''}`.trim();
    throw new LibrarySourceError('shamela-mcp', rateLimitWording(text) ? 'rate-limited' : 'refused', `Shamela: ${text}`);
  }
  const result = message.result as
    | { isError?: boolean; structuredContent?: unknown; content?: { type?: string; text?: string }[] }
    | undefined;
  if (!result || typeof result !== 'object') {
    throw new LibrarySourceError('shamela-mcp', 'malformed', 'Shamela sent a reply with no result.');
  }
  const text = result.content?.find((block) => block.type === 'text')?.text ?? '';
  if (result.isError) {
    throw new LibrarySourceError('shamela-mcp', rateLimitWording(text) ? 'rate-limited' : 'refused', `Shamela: ${text || 'the tool reported an error'}`);
  }
  if (result.structuredContent && typeof result.structuredContent === 'object') {
    return result.structuredContent as Record<string, unknown>;
  }
  try {
    const parsed = JSON.parse(text) as unknown;
    if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>;
  } catch {
    // Fall through.
  }
  throw new LibrarySourceError('shamela-mcp', 'malformed', 'Shamela sent a tool result that is not JSON.');
}

/**
 * A limit, as a server words one in an error. Shamela publishes no limits and
 * none was met in 28 requests (spike), so this is a guess at the wording;
 * HTTP 429 is the sure sign and is read in `post` below.
 */
function rateLimitWording(text: string): boolean {
  return /rate.?limit|too many requests|quota|throttl/i.test(text);
}

/** What a citation's markdown says: the title, the printed ج/ص, and the page's address. */
export interface ParsedCitation {
  title: string;
  volume: number | null;
  printPage: number | null;
  bookId: number | null;
  pageId: number | null;
}

/**
 * Read `citation.markdown`: «[شرح رياض الصالحين لابن عثيمين (١/ ٣٥)](https://shamela.ws/book/9260/30)».
 *
 * The two printed forms the spike's 286 citations hold are «(١/ ٣٥)», volume
 * and page, and «(ص ٩٠)», a one-volume book's page. Anything else in the
 * brackets — «بترقيم الشاملة آليا», Shamela's automatic numbering, which is not
 * the printed page — gives no printed page, rather than a number the print
 * does not carry.
 */
export function parseShamelaCitation(markdown: string): ParsedCitation | null {
  const match = /^\[(.*)\]\((https?:\/\/[^)\s]+)\)\s*$/s.exec(markdown.trim());
  if (!match) return null;
  const [, label, url] = match;
  const address = /\/book\/(\d+)(?:\/(\d+))?/.exec(url);
  const bookId = address ? Number(address[1]) : null;
  const pageId = address?.[2] ? Number(address[2]) : null;

  let title = label.trim();
  let volume: number | null = null;
  let printPage: number | null = null;
  const bracket = /\s*\(([^()]*)\)\s*$/.exec(title);
  if (bracket) {
    const inside = bracket[1].trim();
    const volumeAndPage = /^([\d٠-٩]+)\s*\/\s*([\d٠-٩]+)$/.exec(inside);
    const pageOnly = /^ص\s*([\d٠-٩]+)$/.exec(inside);
    if (volumeAndPage) {
      volume = parseArabicNumber(volumeAndPage[1]);
      printPage = parseArabicNumber(volumeAndPage[2]);
      title = title.slice(0, bracket.index).trim();
    } else if (pageOnly) {
      printPage = parseArabicNumber(pageOnly[1]);
      title = title.slice(0, bracket.index).trim();
    }
  }
  return { title, volume, printPage, bookId, pageId };
}

/** A reference built from a result's or a source's own fields. */
function refFrom(
  entry: Record<string, unknown>,
  fallback: { title?: string; author?: string },
  field: 'body' | 'footnotes' = 'body',
): SourceRef | null {
  const bookId = Number(entry.book_id);
  const pageId = Number(entry.page_id);
  if (!Number.isInteger(bookId) || bookId <= 0 || !Number.isInteger(pageId) || pageId <= 0) return null;
  const markdown = (entry.citation as { markdown?: unknown } | undefined)?.markdown;
  const citation = typeof markdown === 'string' ? parseShamelaCitation(markdown) : null;
  return {
    sourceId: 'shamela-mcp',
    bookId,
    pageId,
    bookTitle: typeof entry.title === 'string' ? entry.title : citation?.title ?? fallback.title ?? '',
    author: typeof entry.author === 'string' ? entry.author : fallback.author ?? '',
    volume: citation?.volume ?? null,
    printPage: citation?.printPage ?? null,
    url: shamelaPageUrl(bookId, pageId),
    field,
  };
}

/**
 * The pages a shamela_find or shamela_find_scoped answer ranks, in its order:
 * find's `layers[].results` (main, then secondary), find_scoped's `results`.
 * Previews are kept as snippets for ranking only. `emptyNote` is the server's
 * own word when nothing matched.
 */
export function parseSearch(payload: Record<string, unknown>): SearchResult {
  const lists: unknown[] = [];
  if (Array.isArray(payload.layers)) {
    for (const layer of payload.layers as { results?: unknown }[]) {
      if (Array.isArray(layer?.results)) lists.push(...layer.results);
    }
  }
  if (Array.isArray(payload.results)) lists.push(...payload.results);

  const hits: SearchHit[] = [];
  for (const entry of lists) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    const ref = refFrom(record, {});
    if (!ref) continue;
    hits.push({ ref, snippet: typeof record.preview === 'string' ? record.preview : '' });
  }
  const guidance = typeof payload.guidance === 'string' ? payload.guidance : undefined;
  return { hits, ...(hits.length === 0 && guidance ? { emptyNote: guidance } : {}) };
}

/**
 * The pages a shamela_open or shamela_open_many answer holds, with body and
 * footnotes paired by page: open_many returns one source per requested entry,
 * each tagged `field: "footnotes"` when it is the notes (a body entry carries
 * no field, or "body"). A page's footnotes are '' when the server returned the
 * footnotes entry empty, and null when none was asked for.
 */
export function parseOpened(
  payload: Record<string, unknown>,
  known: Map<number, { title: string; author: string }> = new Map(),
): OpenedPage[] {
  const sources: Record<string, unknown>[] = Array.isArray(payload.sources)
    ? (payload.sources as Record<string, unknown>[])
    : 'page_id' in payload
      ? [payload]
      : [];

  const pages = new Map<string, OpenedPage>();
  const order: string[] = [];
  for (const source of sources) {
    const field = source.field === 'footnotes' ? 'footnotes' : 'body';
    const ref = refFrom(source, known.get(Number(source.book_id)) ?? {}, 'body');
    if (!ref) continue;
    const key = `${ref.bookId}/${ref.pageId}`;
    const text = typeof source.text === 'string' ? source.text : '';
    let page = pages.get(key);
    if (!page) {
      page = { ref, body: '', footnotes: null };
      pages.set(key, page);
      order.push(key);
    }
    if (field === 'footnotes') page.footnotes = text;
    else page.body = text;
  }
  return order.map((key) => pages.get(key)!);
}

// ---------------------------------------------------------------------------
// The source.
// ---------------------------------------------------------------------------

export class ShamelaMcpSource implements LibrarySource {
  readonly id = 'shamela-mcp' as const;
  readonly label = 'Shamela';
  /** Ranked books in two layers with pages opened as evidence: built for several angles of a concept. */
  readonly suitedTo = 'descriptive' as const;

  private readonly http: HttpClient;
  private session: Promise<void> | null = null;
  private sessionId: string | null = null;
  private nextId = 1;
  /** Title and author per book, from searches, for a page opened later whose source omits them. */
  private readonly books = new Map<number, { title: string; author: string }>();

  constructor(http: HttpClient) {
    this.http = http;
  }

  async search(query: SearchQuery): Promise<SearchResult> {
    const terms = query.terms.map((term) => term.trim()).filter(Boolean);
    if (terms.length === 0) return { hits: [] };

    // A known book or author: the strict, scoped search, all terms in one
    // call (`queries`). Otherwise the library-wide search, its categories a
    // priority. The owner's order (2026-12-01): find_scoped with book_ids
    // whenever the book or author is known.
    const scoped = (query.bookIds?.length ?? 0) > 0 || (query.authorNames?.length ?? 0) > 0;
    const payload = scoped
      ? await this.callTool('shamela_find_scoped', {
          ...(terms.length === 1 ? { query: terms[0] } : { queries: terms }),
          ...(query.bookIds?.length ? { book_ids: query.bookIds.slice(0, 20) } : {}),
          ...(query.authorNames?.length ? { author_names: query.authorNames.slice(0, 5) } : {}),
          field: 'body',
          limit: Math.min(query.limit, SCOPED_LIMIT_MAX),
          difficulty: 'easy',
        })
      : await this.callTool('shamela_find', {
          keywords: terms,
          ...(query.categoryIds?.length ? { category_ids: query.categoryIds.slice(0, 20) } : {}),
          difficulty: 'easy',
        });

    const result = parseSearch(payload);
    for (const hit of result.hits) {
      this.books.set(hit.ref.bookId, { title: hit.ref.bookTitle, author: hit.ref.author });
    }
    return { ...result, hits: result.hits.slice(0, query.limit) };
  }

  /**
   * Body and footnotes of each page, in calls of up to eight entries: a page
   * is two entries, so four pages a call.
   */
  async openPages(pages: PageLocation[]): Promise<OpenedPage[]> {
    const entries = pages.flatMap((page) => [
      { book_id: page.bookId, page_id: page.pageId, field: 'body', max_chars: OPEN_MAX_CHARS },
      { book_id: page.bookId, page_id: page.pageId, field: 'footnotes', max_chars: OPEN_MAX_CHARS },
    ]);
    const opened: OpenedPage[] = [];
    for (let at = 0; at < entries.length; at += OPEN_MANY_MAX) {
      const payload = await this.callTool('shamela_open_many', {
        pages: entries.slice(at, at + OPEN_MANY_MAX),
        context: 0,
        max_total_chars: OPEN_MAX_TOTAL_CHARS,
      });
      opened.push(...parseOpened(payload, this.books));
    }
    // A page the search named carries its title and author; one opened from a
    // printed citation may come back with the citation's title only.
    return opened.map((page) => {
      const book = this.books.get(page.ref.bookId);
      return book && !page.ref.author ? { ...page, ref: { ...page.ref, author: book.author } } : page;
    });
  }

  private async callTool(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    await this.ensureSession();
    const message = await this.post({ jsonrpc: '2.0', id: this.nextId++, method: 'tools/call', params: { name, arguments: args } });
    return toolPayload(message);
  }

  /**
   * The MCP handshake, once per source instance (one search): initialize,
   * then the initialized notification. The server is stateless today (no
   * session id was ever issued), but a client that skips the handshake would
   * depend on that.
   */
  private ensureSession(): Promise<void> {
    if (!this.session) {
      this.session = (async () => {
        const reply = await this.post({
          jsonrpc: '2.0',
          id: this.nextId++,
          method: 'initialize',
          params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 'hashiya', version: '1' } },
        });
        if (!reply || reply.error) {
          throw new LibrarySourceError('shamela-mcp', 'refused', `Shamela refused the connection: ${reply?.error?.message ?? 'no reply'}`);
        }
        await this.post({ jsonrpc: '2.0', method: 'notifications/initialized' }, true);
      })();
      // A failed handshake is not cached: the next search tries again.
      this.session.catch(() => {
        this.session = null;
      });
    }
    return this.session;
  }

  private async post(message: Record<string, unknown>, notification = false): Promise<RpcResponse | null> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': PROTOCOL_VERSION,
      ...(this.sessionId ? { 'Mcp-Session-Id': this.sessionId } : {}),
    };

    let response;
    try {
      response = await this.http.post(ENDPOINT, JSON.stringify(message), { headers });
    } catch (error) {
      // A build made without the Worker (platform/http's ProxyUnavailableError,
      // told by its name: its own message names the host only, and until
      // FOUND_ISSUES 147 was about importing books), or the network.
      if (isProxyUnavailable(error)) {
        throw new LibrarySourceError(
          'shamela-mcp',
          'unreachable',
          'this build has no proxy, and Shamela can only be reached through one (proxy/worker.js, its /shamela-mcp route)',
        );
      }
      const reason = error instanceof Error ? error.message : String(error);
      throw new LibrarySourceError('shamela-mcp', 'unreachable', `Shamela could not be reached: ${reason}`);
    }

    const sessionId = response.headers['mcp-session-id'];
    if (sessionId) this.sessionId = sessionId;

    if (response.status === 429) {
      const retryAfter = Number(response.headers['retry-after']);
      throw new LibrarySourceError(
        'shamela-mcp',
        'rate-limited',
        'Shamela is limiting requests (HTTP 429).',
        Number.isFinite(retryAfter) && retryAfter >= 0 ? retryAfter : null,
      );
    }
    if (response.status === 403) {
      throw new LibrarySourceError('shamela-mcp', 'refused', 'Shamela refused the request (HTTP 403).');
    }
    if (!response.ok) {
      throw new LibrarySourceError('shamela-mcp', 'unreachable', `Shamela answered HTTP ${response.status}.`);
    }
    // A notification's answer is 202 with no body.
    if (notification) return null;
    return parseRpcBody(response.body);
  }
}
