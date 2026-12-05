// Loading the owner's reference works for measurement, outside the browser.
//
// Shared by measure-reference-works.ts. It reads a book from one of two places
// and gives back the same shape either way, so the crawled copy and the turath
// copy of one work can be measured side by side:
//
//   - the owner's per-book export (local-data/<id> - <title>.hashiya.gz), the
//     JSON-lines file the Library's "Export book" writes (library/transfer.ts);
//   - turath.io's book file (local-data/turath/<id>.json), run through the
//     app's own converter (ingest/turathBook.ts), which is what the fast import
//     stores.
//
// Both are gitignored, so this runs on the owner's PC only. Nothing here is
// used by the app. Before anything is read, `assertDataIgnored` (the
// reproduction harness's own check, scripts/repro-lib.mjs) refuses to go on
// unless git ignores local-data/ and tracks nothing in it: the results this
// writes there hold the measured names and page numbers, and the folder must
// never reach the public repository (CLAUDE.md, Never).

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { Block, Book, Page, TocNode } from '../src/types';
import type { SearchHit } from '../src/platform/storage/StorageAdapter';
import { assertDataIgnored } from './repro-lib.mjs';

const { blockSearchText, letterFold } = await import('../src/lib/arabic');
const { decodeTurathBook, turathPage, turathToc, turathVolumeStarts } = await import('../src/ingest/turathBook');
const { TocIndex } = await import('../src/ingest/importer');

export interface LoadedBook {
  book: Book;
  toc: TocNode[];
  pages: Map<number, Page>;
  blocks: Block[];
  byPage: Map<string, Block[]>;
  source: 'crawl' | 'turath';
}

const root = process.cwd();
const localData = join(root, 'local-data');
assertDataIgnored(localData);

function bookRecord(id: number, title: string, category: string, extra: Partial<Book>): Book {
  return {
    id: `shamela-${id}`,
    shamelaId: id,
    title,
    author: '',
    publisher: '',
    edition: '',
    volumeCount: 0,
    category,
    structureProfile: 'generic',
    importedAt: 0,
    importStatus: 'complete',
    totalPages: 0,
    fetchedPages: 0,
    volumeStarts: [],
    hadithCollection: null,
    role: 'reference',
    ...extra,
  } as Book;
}

function index(loaded: Omit<LoadedBook, 'byPage'>): LoadedBook {
  const byPage = new Map<string, Block[]>();
  for (const block of loaded.blocks) {
    const list = byPage.get(block.pageId);
    if (list) list.push(block);
    else byPage.set(block.pageId, [block]);
  }
  for (const list of byPage.values()) list.sort((a, b) => a.order - b.order);
  loaded.blocks.sort((a, b) => a.order - b.order);
  return { ...loaded, byPage };
}

export function hasExport(id: number): boolean {
  return readdirSync(localData).some((name) => name.startsWith(`${id} `) && name.endsWith('.gz'));
}

export function hasTurath(id: number): boolean {
  return existsSync(join(localData, 'turath', `${id}.json`));
}

/** The owner's export of a crawled (or however imported) book. */
export function loadExport(id: number): LoadedBook {
  const name = readdirSync(localData).find((entry) => entry.startsWith(`${id} `) && entry.endsWith('.gz'));
  if (!name) throw new Error(`No export of ${id} in local-data/.`);
  const lines = gunzipSync(readFileSync(join(localData, name))).toString('utf8').split('\n').filter(Boolean);
  const header = JSON.parse(lines[0]);
  const book: Book = { ...header.book };
  const pages = new Map<number, Page>();
  const blocks: Block[] = [];
  for (const line of lines.slice(1)) {
    const row = JSON.parse(line);
    if (row.kind === 'page') {
      pages.set(row.p, {
        id: `${book.id}:p${row.p}`, bookId: book.id, pageIndex: row.p, volume: row.v, printPage: row.s, rawHtml: '', fetchedAt: 0,
      } as Page);
    } else if (row.kind === 'block') {
      blocks.push({
        id: row.id, bookId: book.id, pageId: row.g, order: row.o, type: row.t, text: row.x,
        normalized: blockSearchText(row.x), contentHash: '', hadithNumber: row.h, tocNodeId: row.n, spans: row.z, anchor: row.a,
      } as Block);
    }
  }
  return index({ book, toc: header.toc as TocNode[], pages, blocks, source: 'crawl' });
}

/**
 * turath.io's files built by 2026-08-28 (al-Iṣāba's `date_built`; the recorded 9260 file,
 * built 2026-02-03, has the old list) carry one more key in
 * their key list, inserted after `version`, so every key from `author_id` on
 * is one code point higher: `indexes` is U+0659, not U+0658, and its
 * `headings` U+065B, not U+065A. `decodeTurathBook` reads the old list and
 * finds no headings in a new file (the audit, cause C). For measurement
 * only, a new-layout file is shifted back one before it is decoded; the
 * recorded 9260 file, in the old layout, passes through untouched.
 */
function shiftedKeys(raw: Record<string, unknown>): Record<string, unknown> {
  const isNew = '\u0659' in raw && !('\u0658' in raw);
  if (!isNew) return raw;
  const down = (record: Record<string, unknown>, from: number) =>
    Object.fromEntries(
      Object.entries(record).map(([key, value]) => {
        const code = key.length === 1 ? key.charCodeAt(0) : 0;
        return [code >= from && code <= 0x0660 ? String.fromCharCode(code - 1) : key, value];
      }),
    );
  const top = down(raw, 0x0655);
  top['\u064b'] = down(raw['\u064b'] as Record<string, unknown>, 0x0655);
  top['\u0658'] = down(raw['\u0659'] as Record<string, unknown>, 0x0655);
  return top;
}

/**
 * How many contents lines the app's own decoding finds in turath's file for
 * a book, with no shift: what the fast import stores today (FOUND_ISSUES 220).
 */
export function turathHeadingsAsTheAppReads(id: number): number {
  const raw = JSON.parse(readFileSync(join(localData, 'turath', `${id}.json`), 'utf8'));
  return decodeTurathBook(raw)?.headings.length ?? -1;
}

/** turath.io's file for a book, converted exactly as the fast import converts it. */
export function loadTurath(id: number, title: string, category: string): LoadedBook {
  const raw = JSON.parse(readFileSync(join(localData, 'turath', `${id}.json`), 'utf8'));
  const file = decodeTurathBook(shiftedKeys(raw));
  if (!file) throw new Error(`turath file for ${id} did not decode.`);
  const book = bookRecord(id, title, category, {
    source: 'turath',
    volumeStarts: turathVolumeStarts(file),
    totalPages: file.pages.length,
    fetchedPages: file.pages.length,
  } as Partial<Book>);
  const toc: TocNode[] = turathToc(file).map((node) => ({
    id: `${book.id}:toc${node.order}`, bookId: book.id, parentId: null, title: node.title,
    pageIndex: node.pageIndex, order: node.order, depth: node.depth,
  }));
  const tocIndex = new TocIndex(toc);
  const pages = new Map<number, Page>();
  const blocks: Block[] = [];
  file.pages.forEach((source, offset) => {
    const converted = turathPage(book, offset + 1, source, tocIndex);
    pages.set(offset + 1, converted.page);
    blocks.push(...converted.blocks);
  });
  return index({ book, toc, pages, blocks, source: 'turath' });
}

/**
 * The handful of StorageAdapter methods biography/service.ts and
 * retrieval/sharh.ts call, over books held in memory. `searchBlocksLoose`
 * reproduces idbLibrary.ts's scan exactly: book order, `letterFold` of the
 * stored `normalized`, stop at `limit`.
 */
export function memoryStorage(books: LoadedBook[]) {
  const byId = new Map(books.map((loaded) => [loaded.book.id, loaded]));
  const pageBlocks = new Map<string, Block[]>();
  for (const loaded of books) for (const [pageId, list] of loaded.byPage) pageBlocks.set(pageId, list);
  const folded = new Map<string, { block: Block; folded: string }[]>();
  const foldedFor = (bookId: string) => {
    let list = folded.get(bookId);
    if (!list) {
      list = byId.get(bookId)!.blocks.map((block) => ({ block, folded: letterFold(block.normalized) }));
      folded.set(bookId, list);
    }
    return list;
  };
  return {
    async getPage(bookId: string, pageIndex: number) {
      return byId.get(bookId)?.pages.get(pageIndex);
    },
    async listBlocksForPage(pageId: string) {
      return pageBlocks.get(pageId) ?? [];
    },
    async searchBlocksLoose(bookId: string, foldedQuery: string, limit: number): Promise<SearchHit[]> {
      if (!foldedQuery) return [];
      const hits: SearchHit[] = [];
      for (const entry of foldedFor(bookId)) {
        const at = entry.folded.indexOf(foldedQuery);
        if (at === -1) continue;
        hits.push({ block: entry.block, matchStart: at, matchLength: foldedQuery.length });
        if (hits.length >= limit) break;
      }
      return hits;
    },
    /** Every block matching, no limit: for measuring what the limit costs. */
    countLoose(bookId: string, foldedQuery: string): number {
      let count = 0;
      for (const entry of foldedFor(bookId)) if (entry.folded.includes(foldedQuery)) count++;
      return count;
    },
    foldedFor,
  };
}
