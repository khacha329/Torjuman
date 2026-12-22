import { isProxyUnavailable, type HttpClient, type HttpRequestOptions, type HttpResponse } from '../platform/http/HttpClient';
import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import type { Block, Book, Page, TocNode } from '../types';
import { parseBookPage, type ParsedTocNode } from '../shamela/parseBook';
import { parseBlocks, parsePage, type ParsedPage } from '../shamela/parsePage';
import { detectBlockType } from '../shamela/structure';
import { bookIdFor, bookUrl, pageUrl } from '../shamela/urls';
import { normalize } from '../lib/arabic';
import { sha256 } from '../lib/hash';
import { hadithCollectionFor } from '../quran/detectEntities';
import { MISBAH_SHAMELA_ID } from '../dictionary/dictionaryService';
import { expandContents, type ContentsProgress } from './expandContents';

/** What the confirmation screen shows before any crawling starts. */
export interface BookPreview {
  shamelaId: number;
  bookId: string;
  title: string;
  author: string;
  publisher: string;
  edition: string;
  volumeCount: number;
  category: string;
  structureProfile: 'generic' | 'hadith-commentary';
  totalPages: number;
  volumeStarts: number[];
  toc: ParsedTocNode[];
  /** Collapsed contents branches that could not be read after their retries; their lines are missing. 0 when every branch was read. */
  contentsUnread?: number;
  role: Book['role'];
}

/**
 * Guess whether a book is a reference work rather than something to read
 * through. The user confirms or overrides it on the import screen.
 */
export function guessRole(
  shamelaId: number,
  category: string,
  title: string,
): 'reading' | 'dictionary' {
  if (shamelaId === MISBAH_SHAMELA_ID) return 'dictionary';
  const haystack = normalize(`${category} ${title}`);
  return ['معاجم', 'اللغه', 'غريب', 'قاموس', 'لسان العرب'].some((hint) =>
    haystack.includes(normalize(hint)),
  )
    ? 'dictionary'
    : 'reading';
}

/**
 * The import's own wording for a build made without the proxy: shamela.ws
 * cannot be read here, and a book is imported on a desktop and moved across.
 * The advice belongs to the import alone; the HTTP client's message names
 * only the host and why, since every other caller (a ḥadīth grading, a
 * library source) had been told about importing books too (FOUND_ISSUES 147).
 * Any other error is returned as it was.
 */
export function withImportAdvice(error: unknown): unknown {
  if (!isProxyUnavailable(error)) return error;
  return new Error(
    'Shamela cannot be reached from this build: shamela.ws sends no CORS headers, so a ' +
      'browser needs a proxy in front of it, and this build was made without one. Either ' +
      'deploy proxy/worker.js and set the PROXY_URL repository variable, or import on a ' +
      'desktop with "npm run dev" and move the book across with Library transfer.',
  );
}

/** A GET to shamela.ws for the import, a build without the proxy refused in the import's words. */
export async function getForImport(http: HttpClient, url: string, options?: HttpRequestOptions): Promise<HttpResponse> {
  try {
    return await http.get(url, options);
  } catch (error) {
    throw withImportAdvice(error);
  }
}

/**
 * Step 2–3 of the add-book flow: fetch the landing page for metadata and the
 * TOC, plus page 1 for the page count.
 *
 * The page count is not stated anywhere on the landing page — it has to be read
 * off the pager at the foot of a content page, which links to the last page.
 */
export async function fetchBookPreview(
  http: HttpClient,
  shamelaId: number,
  /** Reading a large book's collapsed contents takes minutes (al-Iṣāba ≈1,376 requests): its progress, and Cancel. */
  options: { onContentsProgress?: (progress: ContentsProgress) => void; signal?: AbortSignal } = {},
): Promise<BookPreview> {
  // Every request carries the signal, not only the contents': the catalog's
  // Stop now is on screen from the first request to the last (and a book whose
  // contents are all inline makes no other), and on Add book leaving the
  // screen aborts from the first request, its Cancel once contents are read.
  const landing = await getForImport(http, bookUrl(shamelaId), { signal: options.signal });
  if (!landing.ok) {
    throw new Error(
      landing.status === 404
        ? `No Shamela book with ID ${shamelaId}.`
        : `Shamela returned ${landing.status} for book ${shamelaId}.`,
    );
  }

  const parsed = parseBookPage(landing.body, shamelaId);
  if (!parsed) {
    throw new Error(
      `Could not read book ${shamelaId}. The page loaded but did not look like a Shamela book page.`,
    );
  }

  // Book 9260 ships its whole TOC inline. Other books leave branches
  // collapsed behind the site's own "[+]" AJAX endpoint, at any depth; every
  // level is opened (expandContents) so the confirmation screen shows the
  // real structure and a biography's name index has its people.
  const expanded = await expandContents((url, request) => getForImport(http, url, request), shamelaId, parsed, {
    onProgress: options.onContentsProgress,
    signal: options.signal,
  });
  const toc = expanded.toc;
  toc.sort((a, b) => a.pageIndex - b.pageIndex || a.order - b.order);

  const firstPage = await getForImport(http, pageUrl(shamelaId, 1), { signal: options.signal });
  // Cancelled after the last answer arrived: still cancelled.
  if (options.signal?.aborted) throw new DOMException('Looking up the book was cancelled.', 'AbortError');
  const page = firstPage.ok ? parsePage(firstPage.body, shamelaId) : null;

  return {
    shamelaId,
    bookId: bookIdFor(shamelaId),
    title: parsed.title,
    author: parsed.author,
    publisher: parsed.publisher,
    edition: parsed.edition,
    volumeCount: parsed.volumeCount,
    category: parsed.category,
    structureProfile: parsed.structureProfile,
    totalPages: page?.totalPages ?? 0,
    volumeStarts: page?.volumeStarts ?? [],
    toc,
    contentsUnread: expanded.failed,
    role: guessRole(shamelaId, parsed.category, parsed.title),
  };
}

/** Step 4→5: persist the skeleton so the crawl can start (and resume later). */
export async function createBookFromPreview(
  storage: StorageAdapter,
  preview: BookPreview,
  /** Where the text will come from (`Book.source`); turath.io only for a book not yet in the library. */
  source: 'shamela' | 'turath' = 'shamela',
): Promise<Book> {
  const existing = await storage.getBook(preview.bookId);
  // A book already imported from turath.io keeps everything as it is: its
  // contents, page total and volume starts are turath's, and a Shamela
  // preview written over them (Add book's crawl button, a catalog batch)
  // would mix the two and leave its blocks pointing at the wrong contents
  // entries (review of faster import step 2). The crawl that follows
  // continues it from turath (Crawler.crawl).
  if (existing?.source === 'turath' && source !== 'turath') return existing;

  const book: Book = {
    id: preview.bookId,
    shamelaId: preview.shamelaId,
    title: preview.title,
    author: preview.author,
    publisher: preview.publisher,
    edition: preview.edition,
    volumeCount: preview.volumeCount,
    category: preview.category,
    // A profile the user has already overridden in book settings wins.
    structureProfile: existing?.structureProfile ?? preview.structureProfile,
    importedAt: existing?.importedAt ?? Date.now(),
    importStatus: 'in-progress',
    totalPages: preview.totalPages,
    fetchedPages: await storage.countPages(preview.bookId),
    volumeStarts: preview.volumeStarts,
    hadithCollection:
      existing?.hadithCollection ?? hadithCollectionFor(preview.title),
    role: existing?.role ?? preview.role,
    // A book keeps the source it was first imported from: its cards and
    // marks are anchored to that text.
    source: existing?.source ?? source,
  };
  await storage.putBook(book);

  const keyToId = new Map<string, string>();
  for (const node of preview.toc) {
    keyToId.set(node.key, `${book.id}:toc${node.order}`);
  }

  const nodes: TocNode[] = preview.toc.map((node) => ({
    id: keyToId.get(node.key)!,
    bookId: book.id,
    parentId: node.parentKey ? (keyToId.get(node.parentKey) ?? null) : null,
    title: node.title,
    pageIndex: node.pageIndex,
    order: node.order,
    depth: node.depth,
  }));
  await storage.putTocNodes(nodes);

  const state = await storage.getCrawlState(book.id);
  if (!state) {
    await storage.putCrawlState({
      bookId: book.id,
      status: 'idle',
      nextPage: 1,
      failedPages: [],
      updatedAt: Date.now(),
    });
  }

  return book;
}

/**
 * Stage 2 of a crawl: one downloaded Shamela page, parsed into its page row
 * and its blocks, touching neither the network nor storage. Null when the
 * markup holds no text container (a page that must be fetched again).
 *
 * Kept apart from the download (crawler.ts) so that what fetches a page can
 * change — a native background service on Android is planned, which will
 * download while the app is closed and hand the raw HTML over — without
 * touching how a page becomes blocks.
 */
export function parseDownloadedPage(
  book: Book,
  html: string,
  tocIndex: TocIndex,
): { page: Page; blocks: Block[] } | null {
  const parsed = parsePage(html, book.shamelaId);
  if (!parsed) return null;
  return pageAndBlocks(book, parsed, tocIndex);
}

function pageAndBlocks(
  book: Book,
  parsed: ParsedPage,
  tocIndex: TocIndex,
): { page: Page; blocks: Block[] } {
  const page: Page = {
    id: `${book.id}:p${parsed.pageIndex}`,
    bookId: book.id,
    pageIndex: parsed.pageIndex,
    volume: parsed.volume ?? volumeFor(book, parsed.pageIndex),
    printPage: parsed.printPage,
    rawHtml: parsed.contentHtml,
    fetchedAt: Date.now(),
  };
  return { page, blocks: buildBlocks(book, page, parsed.blocks, tocIndex, parsed) };
}

/** Turn one fetched page into blocks and persist both. */
export async function storePage(
  storage: StorageAdapter,
  book: Book,
  parsed: ParsedPage,
  tocIndex: TocIndex,
): Promise<void> {
  const { page, blocks } = pageAndBlocks(book, parsed, tocIndex);
  await storage.putPage(page);
  await storage.deleteBlocksForPage(page.id);
  await storage.putBlocks(blocks);
}

/** Re-run the parser over already-stored HTML, without touching the network. */
export async function reparsePage(
  storage: StorageAdapter,
  book: Book,
  pageIndex: number,
  tocIndex: TocIndex,
): Promise<number> {
  // A turath book's stored page is turath's text, not Shamela's markup; its
  // converter (turathBook.ts) is what reads it.
  if (book.source === 'turath') throw new Error('reparsePage reads Shamela markup; this book was imported from turath.io.');
  const page = await storage.getPage(book.id, pageIndex);
  if (!page) return 0;

  const parsedBlocks = parseBlocks(page.rawHtml);
  const blocks = buildBlocks(book, page, parsedBlocks, tocIndex, null);
  await storage.deleteBlocksForPage(page.id);
  await storage.putBlocks(blocks);
  return blocks.length;
}

/**
 * Build the blocks for a page.
 *
 * Block IDs are *derived*, not allocated: `bookId:p{page}:{index}`. Same book,
 * same page, same position, same ID — on any device, on any import, in any
 * order. That is what makes a user's cards and marks portable independently of
 * the book content, and it is why the earlier counter-plus-matching scheme is
 * gone: a monotonic counter is not reproducible, so a second import of the same
 * book minted different IDs and stranded every anchor pointing at the old ones.
 *
 * The trade-off is that if a re-parse changes how many blocks a page yields,
 * the index of everything after the change shifts. `contentHash` exists to make
 * that visible rather than silent.
 */
function buildBlocks(
  book: Book,
  page: Page,
  parsedBlocks: ParsedPage['blocks'],
  tocIndex: TocIndex,
  parsed: ParsedPage | null,
): Block[] {
  if (parsedBlocks.length === 0) return [];

  const tocNodeId = tocIndex.resolve(parsed?.activeTocPageIndex ?? page.pageIndex);

  return parsedBlocks.map((parsedBlock, offset) => {
    const detection = detectBlockType({
      text: parsedBlock.text,
      spans: parsedBlock.spans,
      wholeBlockIsHeading: parsedBlock.wholeBlockIsHeading,
      profile: book.structureProfile,
    });

    return {
      id: blockIdFor(book.id, page.pageIndex, offset),
      bookId: book.id,
      pageId: page.id,
      // Ordering is derived from position in the book, so it stays correct even
      // when pages arrive out of order after a resume.
      order: page.pageIndex * 1000 + offset,
      type: detection.type,
      text: parsedBlock.text,
      normalized: normalize(parsedBlock.text),
      contentHash: sha256(parsedBlock.text),
      hadithNumber: detection.hadithNumber,
      tocNodeId,
      spans: parsedBlock.spans,
      anchor: parsedBlock.anchor,
    };
  });
}

/** The one place a block ID is formed. Deterministic by construction. */
export function blockIdFor(bookId: string, pageIndex: number, indexWithinPage: number): string {
  return `${bookId}:p${pageIndex}:${indexWithinPage}`;
}

function volumeFor(book: Book, pageIndex: number): number | null {
  if (book.volumeStarts.length === 0) return null;
  let volume = 1;
  for (const [index, start] of book.volumeStarts.entries()) {
    if (pageIndex >= start) volume = index + 1;
  }
  return volume;
}

/** Maps a page index to the TOC node whose section contains it. */
export class TocIndex {
  private readonly sorted: { pageIndex: number; id: string }[];

  constructor(nodes: TocNode[]) {
    this.sorted = nodes
      .map((node) => ({ pageIndex: node.pageIndex, id: node.id }))
      .sort((a, b) => a.pageIndex - b.pageIndex);
  }

  resolve(pageIndex: number): string | null {
    let found: string | null = null;
    for (const entry of this.sorted) {
      if (entry.pageIndex > pageIndex) break;
      found = entry.id;
    }
    return found;
  }
}
