import { stagedId, type StorageAdapter } from '../platform/storage/StorageAdapter';
import type { Block, Book, Page, TocNode } from '../types';
import { blockSearchText } from '../lib/arabic';
import { sha256 } from '../lib/hash';
import { canGunzip, canGzip, gunzipStream, gzipStream } from '../lib/gzip';
import { regenerateEntities } from '../quran/entityService';
import { buildRootIndex } from '../dictionary/dictionaryService';

// Moving a crawled book between the user's own devices as a file.
//
// This exists because re-crawling on the target device is not an option: the
// Vite proxy that works around Shamela's missing CORS headers is a development
// server feature and does not exist in a production build.
//
// Book content only. The user's own work — cards, marks, glossary — travels
// separately as a work backup, and can be restored onto a device where the
// books were imported independently, because block IDs are deterministic.

export const TRANSFER_VERSION = 1;
export const TRANSFER_EXTENSION = '.hashiya.gz';

/**
 * What goes in the file.
 *
 * Four fields account for most of a naive dump's bulk, and three are derived
 * data that costs nothing to rebuild on arrival:
 *
 *   Page.rawHtml        by far the largest contributor; not needed unless
 *                       re-parsing, so it is dropped outright
 *   Block.normalized    roughly doubles the text volume; recomputed by the
 *                       same normalization function, deterministically
 *   Block.contentHash   derived from text; recomputed
 *   Entity records      derived; detection re-runs on arrival, offline
 *
 * Keys are short because they repeat once per block across tens of thousands
 * of lines.
 */
interface HeaderLine {
  kind: 'header';
  version: number;
  book: Book;
  toc: TocNode[];
  counts: { pages: number; blocks: number };
}

interface PageLine {
  kind: 'page';
  /** pageIndex */ p: number;
  /** volume */ v: number | null;
  /** printPage */ s: number | null;
}

interface BlockLine {
  kind: 'block';
  id: string;
  /** pageId */ g: string;
  /** order */ o: number;
  /** type */ t: Block['type'];
  /** text */ x: string;
  /** hadithNumber */ h: string | null;
  /** tocNodeId */ n: string | null;
  /** spans */ z: Block['spans'];
  /** anchor */ a: string | null;
}

/**
 * The book was imported — its new copy is in place and the old one gone — but
 * rebuilding what is derived from it (verses and ḥadīth, or a dictionary's
 * root index) stopped. Its own class so the screen does not call it a failed
 * import: nothing is rolled back. A reading book's entities are rebuilt when it
 * is opened (`ensureEntities`); a dictionary's root index from Settings →
 * Reference works.
 */
export class BookIndexingError extends Error {
  constructor(cause: unknown) {
    super(
      `The book was imported, but indexing it stopped: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
    this.name = 'BookIndexingError';
  }
}

export interface TransferProgress {
  phase: 'reading' | 'writing' | 'inserting' | 'indexing' | 'done';
  done: number;
  total: number;
  message: string;
}

type OnProgress = (progress: TransferProgress) => void;

/**
 * NDJSON, not one JSON document.
 *
 * A whole-file JSON.parse forces tens of thousands of blocks into memory at
 * once, which on a phone is an out-of-memory risk. One record per line can be
 * streamed in and inserted in batches.
 *
 * JSON.stringify emits raw UTF-8 and does not escape non-ASCII, which matters
 * here: Arabic escaped as \uXXXX costs six bytes per character instead of two,
 * tripling a file that is almost entirely Arabic.
 */
function toLine(value: unknown): string {
  return `${JSON.stringify(value)}\n`;
}

export async function exportBook(
  storage: StorageAdapter,
  book: Book,
  onProgress: OnProgress = () => {},
): Promise<Blob> {
  onProgress({ phase: 'reading', done: 0, total: 1, message: 'Reading the book…' });

  const [toc, pageMeta, blocks] = await Promise.all([
    storage.listTocNodes(book.id),
    storage.listPageMeta(book.id),
    storage.listBlocks(book.id),
  ]);

  const header: HeaderLine = {
    kind: 'header',
    version: TRANSFER_VERSION,
    book,
    toc,
    counts: { pages: pageMeta.length, blocks: blocks.length },
  };

  const chunks: string[] = [toLine(header)];

  for (const meta of pageMeta) {
    chunks.push(
      toLine({ kind: 'page', p: meta.pageIndex, v: meta.volume, s: meta.printPage } satisfies PageLine),
    );
  }

  for (const [index, block] of blocks.entries()) {
    chunks.push(
      toLine({
        kind: 'block',
        id: block.id,
        g: block.pageId,
        o: block.order,
        t: block.type,
        x: block.text,
        h: block.hadithNumber,
        n: block.tocNodeId,
        z: block.spans,
        a: block.anchor,
      } satisfies BlockLine),
    );
    if (index % 2000 === 0) {
      onProgress({
        phase: 'writing',
        done: index,
        total: blocks.length,
        message: `Serializing block ${index.toLocaleString()} of ${blocks.length.toLocaleString()}…`,
      });
      // Yield so the progress indicator actually paints.
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  const bytes = new TextEncoder().encode(chunks.join(''));

  onProgress({ phase: 'writing', done: blocks.length, total: blocks.length, message: 'Compressing…' });

  if (!canGzip()) {
    // Uncompressed fallback rather than failing the export outright.
    return new Blob([bytes], { type: 'application/x-ndjson' });
  }

  const compressed = gzipStream(new Blob([bytes as BufferSource]).stream());

  return new Response(compressed).blob();
}

/** Filename that identifies the book later without opening it. */
export function exportFilename(book: Book): string {
  const safeTitle = book.title.replace(/[\\/:*?"<>|]/g, '').slice(0, 48).trim();
  return `${book.shamelaId} - ${safeTitle}${TRANSFER_EXTENSION}`;
}

export interface ImportOutcome {
  book: Book;
  pages: number;
  blocks: number;
}

/**
 * Read a transfer file back in.
 *
 * `onConflict` is asked before an existing book of the same Shamela ID is
 * touched. Partial overlap between two versions of a book is worse than either,
 * so there is no merge: replace, or stop.
 */
export async function importBookFile(
  storage: StorageAdapter,
  file: File,
  options: {
    onProgress?: OnProgress;
    onConflict?: (existing: Book) => Promise<boolean>;
  } = {},
): Promise<ImportOutcome> {
  const onProgress = options.onProgress ?? (() => {});

  // Decided by the gzip magic bytes, not the name, as the whole-tablet
  // transfer does (deviceTransfer.ts `readLines`). Where the browser cannot
  // gzip, `exportBook` returns the NDJSON uncompressed, and the screen still
  // saves it under `exportFilename`'s `.hashiya.gz`; deciding by the name, that
  // file failed to import anywhere ("incorrect header check", FOUND_ISSUES 78).
  // Sharing apps rename files too; the content does not lie.
  const magic = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  const looksCompressed = magic[0] === 0x1f && magic[1] === 0x8b;
  let stream: ReadableStream = file.stream();
  if (looksCompressed) {
    if (!canGunzip()) {
      throw new Error('This browser cannot read compressed transfer files.');
    }
    stream = gunzipStream(stream);
  }

  const reader = (stream as ReadableStream<Uint8Array>).getReader();
  const decoder = new TextDecoder();

  let header: HeaderLine | null = null;
  let buffer = '';
  let bookId = '';
  // The incoming copy is written under staged ids (`stagedId`) and becomes
  // the book only once the whole file is in and its counts check out
  // (FOUND_ISSUES 24). Until then the book already on the device — its text
  // and the cards, marks and position anchored to it — is not touched, so a
  // file cut short, a newer format or a quota error leaves it as it was.
  let staging = '';
  let adopted = false;

  const pageBatch: Page[] = [];
  const blockBatch: Block[] = [];
  let pageCount = 0;
  let blockCount = 0;

  const flushPages = async () => {
    for (const page of pageBatch) await storage.putPage(page);
    pageBatch.length = 0;
  };
  const flushBlocks = async () => {
    if (blockBatch.length === 0) return;
    await storage.putBlocks(blockBatch);
    blockBatch.length = 0;
  };

  try {
    onProgress({ phase: 'reading', done: 0, total: 1, message: 'Reading the file…' });

    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        if (line.trim() === '') continue;
        const record = JSON.parse(line) as HeaderLine | PageLine | BlockLine;

        if (record.kind === 'header') {
          header = record;
          if (header.version > TRANSFER_VERSION) {
            throw new Error(
              `This file was written by a newer version of the app (format ${header.version}).`,
            );
          }

          const existing = await storage.getBook(header.book.id);
          if (existing) {
            const replace = options.onConflict ? await options.onConflict(existing) : false;
            if (!replace) throw new Error('CANCELLED');
            // Not deleted here, as it once was: that took the user's cards
            // and marks with it, and a failure after it left no copy at all.
            // `adoptStagedBook` replaces the text once the new copy is whole.
          }

          bookId = header.book.id;
          staging = stagedId(bookId);
          // An import that never finished (the tab closed, the tablet slept)
          // leaves its staged rows behind; they go before this one starts, as
          // they do at boot and with Library → Remove (FOUND_ISSUES 77).
          await storage.deleteBook(staging);
          await storage.putTocNodes(
            header.toc.map((node) => ({ ...node, id: stagedId(node.id), bookId: staging })),
          );
          continue;
        }

        if (!header) throw new Error('The file does not start with a header line.');

        if (record.kind === 'page') {
          pageBatch.push({
            id: stagedId(`${bookId}:p${record.p}`),
            bookId: staging,
            pageIndex: record.p,
            volume: record.v,
            printPage: record.s,
            // Deliberately absent from the file: it is the largest thing in the
            // database and is only needed to re-parse, which a transferred book
            // never does.
            rawHtml: '',
            fetchedAt: Date.now(),
          });
          pageCount++;
          if (pageBatch.length >= 500) await flushPages();
          continue;
        }

        // Recomputed on arrival rather than carried: deterministic, and between
        // them they roughly double the file size.
        blockBatch.push({
          id: stagedId(record.id),
          bookId: staging,
          pageId: stagedId(record.g),
          order: record.o,
          type: record.t,
          text: record.x,
          // blockSearchText, not normalize: a turath book's index has its
          // honorific ligatures written out (lib/arabic.ts); for a Shamela
          // book the two are the same.
          normalized: blockSearchText(record.x),
          contentHash: sha256(record.x),
          hadithNumber: record.h,
          tocNodeId: record.n,
          spans: record.z ?? [],
          anchor: record.a,
        });
        blockCount++;

        if (blockBatch.length >= 500) {
          await flushBlocks();
          onProgress({
            phase: 'inserting',
            done: blockCount,
            total: header.counts.blocks,
            message: `Storing block ${blockCount.toLocaleString()} of ${header.counts.blocks.toLocaleString()}…`,
          });
        }
      }
    }

    await flushPages();
    await flushBlocks();

    if (!header) throw new Error('The file contained no header.');

    // A truncated transfer is otherwise indistinguishable from a short book.
    if (blockCount !== header.counts.blocks || pageCount !== header.counts.pages) {
      throw new Error(
        `The file is incomplete: expected ${header.counts.blocks.toLocaleString()} blocks and ` +
          `${header.counts.pages.toLocaleString()} pages, found ${blockCount.toLocaleString()} and ` +
          `${pageCount.toLocaleString()}. The transfer was probably cut short.`,
      );
    }

    const book: Book = {
      ...header.book,
      fetchedPages: pageCount,
      importStatus: 'complete',
    };
    await storage.adoptStagedBook(
      book,
      {
        bookId,
        status: 'complete',
        nextPage: book.totalPages,
        failedPages: [],
        updatedAt: Date.now(),
      },
      // What was read, checked against what is stored as it is adopted.
      { toc: header.toc.length, pages: pageCount, blocks: blockCount },
    );
    adopted = true;

    onProgress({
      phase: 'indexing',
      done: blockCount,
      total: blockCount,
      message: 'Detecting verses and hadith…',
    });

    // Derived data, rebuilt locally against the bundled muṣḥaf — no network.
    // The book is in place by now and its old copy gone, so a failure here
    // says so rather than reading as a failed import.
    try {
      if (book.role === 'dictionary') await buildRootIndex(storage, book);
      else await regenerateEntities(storage, book);
    } catch (error) {
      throw new BookIndexingError(error);
    }

    onProgress({ phase: 'done', done: blockCount, total: blockCount, message: 'Done.' });

    return { book, pages: pageCount, blocks: blockCount };
  } catch (error) {
    // A half-imported book looks valid and reads as though pages were missing,
    // which is worse than no book at all. Only the staged rows go: the book
    // already on the device, if there is one, was never touched.
    if (staging && !adopted) await storage.deleteBook(staging);
    throw error;
  } finally {
    reader.releaseLock();
  }
}
