import type { HttpClient } from '../platform/http/HttpClient';
import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import type { Book } from '../types';
import type { ParsedTocNode } from '../shamela/parseBook';
import { parseBookPage } from '../shamela/parseBook';
import { bookUrl } from '../shamela/urls';
import { getForImport } from './importer';
import { expandContents, type ContentsProgress } from './expandContents';
import { downloadTurathBook } from './turathImport';
import { turathToc } from './turathBook';
import { isContentsRefusal, mapContents } from './contentsMapping';

// "Re-read contents" (reference-works plan, Design 5; step 3): a book's
// contents fetched again on their own and written over the stored ones,
// for a book stored with too few — a biography crawled when the importer
// opened only one level of Shamela's contents (Siyar: 106 lines of 6,162;
// why Shamela's page then listed only one level is not settled, the plan's
// R4b), or one fast-imported from a turath file whose headings could not be
// found (none at all).
//
// Only the `tocNodes` rows change. Pages, blocks and everything anchored to
// them — cards, marks, translations — are not touched, and a block keeps
// the section it had: ids are mapped (contentsMapping.ts), and the re-read
// refuses, writing nothing, if a section some block points to would go.
// The caller rebuilds a biographical work's name index afterwards
// (`rebuildBiographyIndex`): `ingest` does not import `biography`.

export type ContentsSource = 'shamela' | 'turath';

export type RereadOutcome =
  | {
      kind: 'replaced';
      source: ContentsSource;
      /** Entries before and after. */
      before: number;
      after: number;
      /** New entries that kept an old id, were given a new one, and old ones dropped. */
      kept: number;
      added: number;
      dropped: number;
    }
  /** Nothing was written, and why, in words for the screen. */
  | { kind: 'refused'; reason: string };

export interface RereadOptions {
  /** Shamela's branches: n of m read so far. turath's file is one request and reports nothing. */
  onProgress?: (progress: ContentsProgress) => void;
  signal?: AbortSignal;
  /**
   * Whether a crawl is writing this book's pages now. Its blocks are given
   * section ids from the contents it read when it started, which the
   * re-read could drop, so it waits for the crawl; asked again just before
   * writing, as the fetch can take minutes.
   */
  isCrawling?: () => boolean;
}

/** The source a book's own text came from: where "Re-read contents" reads by default (the owner's Q4). */
export function ownSource(book: Pick<Book, 'source'>): ContentsSource {
  return book.source ?? 'shamela';
}

const CRAWLING =
  'This book is being imported now. Re-read its contents once the import has finished or is paused.';

function cancelled(): DOMException {
  return new DOMException('Re-reading the contents was cancelled.', 'AbortError');
}

async function fromShamela(
  http: HttpClient,
  book: Book,
  options: RereadOptions,
): Promise<ParsedTocNode[] | { refused: string }> {
  const landing = await getForImport(http, bookUrl(book.shamelaId), { signal: options.signal });
  if (!landing.ok) return { refused: `Shamela answered HTTP ${landing.status} for this book. Nothing was changed.` };
  const parsed = parseBookPage(landing.body, book.shamelaId);
  if (!parsed) {
    return { refused: 'Shamela’s page for this book could not be read. Nothing was changed.' };
  }
  const expanded = await expandContents((url, request) => getForImport(http, url, request), book.shamelaId, parsed, {
    onProgress: options.onProgress,
    signal: options.signal,
  });
  // Contents with branches missing would drop every entry under them; the
  // stored ones are better than that.
  if (expanded.failed > 0) {
    return {
      refused:
        `${expanded.failed.toLocaleString()} ${expanded.failed === 1 ? 'branch' : 'branches'} of the contents ` +
        'could not be read after three tries. Nothing was changed; try again on a steadier connection.',
    };
  }
  return expanded.toc;
}

async function fromTurath(
  http: HttpClient,
  book: Book,
  options: RereadOptions,
): Promise<ParsedTocNode[] | { refused: string }> {
  const download = await downloadTurathBook(http, book.shamelaId, options.signal, 'reread');
  if ('paused' in download) throw cancelled();
  if ('problem' in download) return { refused: `${download.problem}. Nothing was changed.` };
  const { file } = download;
  if (file.headingsProblem) {
    return { refused: 'turath.io’s file for this book has no list of headings to read. Nothing was changed.' };
  }
  // turath's page n is Shamela's page n for the books measured (Usd: the
  // same 8,148 lines on the same pages), but only if the two have the same
  // pages. A book from the other source with a different count would have
  // its contents point at the wrong pages.
  if (ownSource(book) !== 'turath' && file.pages.length !== book.totalPages) {
    return {
      refused:
        `turath.io’s copy has ${file.pages.length.toLocaleString()} pages and this book ` +
        `${book.totalPages.toLocaleString()}, so its contents would point at the wrong pages. Nothing was changed.`,
    };
  }
  return turathToc(file);
}

/**
 * Fetch the book's contents from `source` and write them over the stored
 * ones, ids mapped. Rejects with an AbortError on Cancel (nothing written)
 * and with a network error as the import's own requests do; every other
 * reason not to write is a `refused` outcome.
 */
export async function rereadContents(
  http: HttpClient,
  storage: StorageAdapter,
  book: Book,
  source: ContentsSource,
  options: RereadOptions = {},
): Promise<RereadOutcome> {
  if (options.isCrawling?.()) return { kind: 'refused', reason: CRAWLING };

  const fetched = source === 'turath' ? await fromTurath(http, book, options) : await fromShamela(http, book, options);
  if (options.signal?.aborted) throw cancelled();
  if ('refused' in fetched) return { kind: 'refused', reason: fetched.refused };
  if (fetched.length === 0) {
    return { kind: 'refused', reason: 'The source lists no contents for this book. Nothing was changed.' };
  }

  const previous = await storage.listTocNodes(book.id);
  const referenced = await storage.listBlockTocNodeIds(book.id);
  const mapping = mapContents(book.id, previous, fetched, referenced);
  if (isContentsRefusal(mapping)) {
    const count = mapping.stranded.length;
    const sample = mapping.stranded
      .slice(0, 3)
      .map((node) => `«${node.title}»`)
      .join(', ');
    return {
      kind: 'refused',
      reason:
        `${count.toLocaleString()} ${count === 1 ? 'section your paragraphs point to is' : 'sections your paragraphs point to are'} ` +
        `not in the new contents (${sample}${count > 3 ? ', …' : ''}), so they would lose their section. Nothing was changed.`,
    };
  }

  // Removed while its contents were read (Remove on another row of the
  // screen, a whole-tablet restore): its rows would be written for a book
  // that is not there, and wait under the next import of it.
  if (!(await storage.getBook(book.id))) {
    return { kind: 'refused', reason: 'This book was removed while its contents were read. Nothing was written.' };
  }
  // Last, with no await between it and the swap's transaction: a crawl that
  // has not started by now reads the new contents.
  if (options.isCrawling?.()) return { kind: 'refused', reason: CRAWLING };
  if (options.signal?.aborted) throw cancelled();
  await storage.replaceTocNodes(book.id, mapping.nodes);
  return {
    kind: 'replaced',
    source,
    before: previous.length,
    after: mapping.nodes.length,
    kept: mapping.kept,
    added: mapping.added,
    dropped: mapping.dropped,
  };
}
