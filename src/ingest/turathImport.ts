import type { HttpClient } from '../platform/http/HttpClient';
import type { Block, Book, Page } from '../types';
import type { ParsedTocNode } from '../shamela/parseBook';
import { recordRetrieval } from '../services/retrievalLog';
import { TocIndex } from './importer';
import { decodeTurathBook, turathBookFileUrl, turathPage, turathToc, turathVolumeStarts, type TurathBookFile } from './turathBook';

// The network and policy half of the fast import from turath.io; the
// conversion itself is turathBook.ts, and the Crawler runs the import
// (crawler.ts `startTurath`), so it shares the one-at-a-time rule, the
// progress and the wake lock with the Shamela crawl.

/** One request for the whole file can take a while on a tablet's connection: 6.8 MB for 9260. */
const DOWNLOAD_TIMEOUT_MS = 3 * 60 * 1000;

/**
 * Why a book cannot be imported from turath.io, or null when it can. Only a
 * book not yet in the library can: a book's cards, marks and cached
 * translations are anchored to the exact text it was imported with, and
 * turath's text differs from Shamela's in small ways (honorific signs for
 * the words, «» for ((…)), tanwīn order), so swapping the source under them
 * would strand them. A book deleted from the library takes its work with it
 * (StorageAdapter.deleteBook), so it is new again.
 */
export function turathRefusal(existing: Pick<Book, 'title' | 'source'> | undefined): string | null {
  if (!existing) return null;
  return existing.source === 'turath'
    ? 'This book is already in your library, imported from turath.io. Continue it from the Library instead.'
    : 'This book is already in your library, imported from Shamela. Your cards, marks and translations are anchored ' +
        'to that text, and turath.io’s copy differs from it in small ways (honorific signs, quotation marks), so it ' +
        'can only be continued or imported again from Shamela.';
}

/**
 * Whether turath.io has a file for the book: true, false (a 404), or null
 * when it could not be asked (offline, refused) — the import screen then
 * offers the Shamela crawl alone.
 */
export async function turathHasBook(http: HttpClient, shamelaId: number): Promise<boolean | null> {
  try {
    const response = await http.head(turathBookFileUrl(shamelaId), { signal: AbortSignal.timeout(15_000) });
    if (response.ok) return true;
    if (response.status === 404 || response.status === 403) return false;
    return null;
  } catch {
    return null;
  }
}

export type TurathDownload = { file: TurathBookFile } | { problem: string };

/** The book's file, decoded; or why not, in words for the import screen. */
export async function downloadTurathBook(
  http: HttpClient,
  shamelaId: number,
  /** A pause: the download is given up at once rather than waited out. */
  pause?: AbortSignal,
  /** What the file is for, so the log line below says what happened: an import goes on with no contents, a contents re-read writes nothing. */
  purpose: 'import' | 'reread' = 'import',
): Promise<TurathDownload | { paused: true }> {
  let response;
  try {
    const timeout = AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS);
    response = await http.get(turathBookFileUrl(shamelaId), {
      signal: pause ? AbortSignal.any([timeout, pause]) : timeout,
    });
  } catch (error) {
    if (pause?.aborted) return { paused: true };
    return { problem: `turath.io could not be reached (${error instanceof Error ? error.message : String(error)})` };
  }
  if (response.status === 404 || response.status === 403) return { problem: 'turath.io has no file for this book' };
  if (!response.ok) return { problem: `turath.io answered HTTP ${response.status}` };
  let raw: unknown;
  try {
    raw = JSON.parse(response.body);
  } catch {
    return { problem: 'turath.io sent a file that is not JSON' };
  }
  const file = decodeTurathBook(raw);
  if (!file) return { problem: 'turath.io’s file could not be read' };
  if (file.id !== shamelaId) return { problem: `turath.io’s file is for book ${file.id}, not ${shamelaId}` };
  // A book may have no headings, so the file is still taken; but say so where
  // a tester can read it. FOUND_ISSUES 220 went unnoticed for months because
  // a file whose headings could no longer be found imported without a word.
  if (file.headingsProblem) {
    recordRetrieval({
      kind: 'import',
      // A fault more often than not: a book with no headings at all is rare,
      // and a file whose layout changed again looks exactly like one.
      outcome: 'lookup-failed',
      query: `turath.io book ${shamelaId}`,
      summary:
        (purpose === 'reread' ? 'Contents not re-read: ' : 'Imported with no contents: ') +
        (file.headingsProblem === 'none'
          ? 'turath.io’s file has its pages but no list of headings.'
          : 'turath.io’s file has more than one list shaped like headings, and none was guessed.') +
        ' If the book has a contents list on shamela.ws, turath’s file layout has changed again.',
      detail: [
        ['pages', String(file.pages.length)],
        ['file', turathBookFileUrl(shamelaId)],
      ],
    });
  }
  return { file };
}

export interface ConvertedBook {
  toc: ParsedTocNode[];
  totalPages: number;
  volumeStarts: number[];
  pages: { page: Page; blocks: Block[] }[];
}

/**
 * Every page converted, before anything is written: a file that fails half
 * way leaves no rows, so the Shamela crawl can take over cleanly. Yields to
 * the browser every hundred pages so the screen keeps painting (3,784 pages
 * took 0.8 s on the owner's PC; a tablet is slower).
 */
export async function convertTurathBook(
  book: Pick<Book, 'id' | 'structureProfile'>,
  file: TurathBookFile,
  onProgress: (done: number, total: number) => void = () => undefined,
): Promise<ConvertedBook> {
  const toc = turathToc(file);
  const volumeStarts = turathVolumeStarts(file);
  const tocIndex = new TocIndex(
    toc.map((node) => ({
      id: `${book.id}:toc${node.order}`,
      bookId: book.id,
      parentId: null,
      title: node.title,
      pageIndex: node.pageIndex,
      order: node.order,
      depth: node.depth,
    })),
  );
  const pages: ConvertedBook['pages'] = [];
  for (const [index, source] of file.pages.entries()) {
    pages.push(turathPage({ id: book.id, structureProfile: book.structureProfile }, index + 1, source, tocIndex));
    if ((index + 1) % 100 === 0) {
      onProgress(index + 1, file.pages.length);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  return { toc, totalPages: file.pages.length, volumeStarts, pages };
}
