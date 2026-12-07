import type { IDBPDatabase } from 'idb';
import type { Block, Book, CrawlState, DictionaryEntry, Entity, Page, TocNode } from '../../types';
import { letterFold } from '../../lib/arabic';
import { STAGING_PREFIX, stagedId, type PageMeta, type SearchHit } from './StorageAdapter';
import { BOOK_STORES, type BookStore, type SameUnion, type Schema } from './idbSchema';
import { PURGE_BATCH, purgeIndex } from './idbPurge';
import { deleteNarratorShard } from './idbReference';

// Book content: books and their removal, the table of contents, pages,
// blocks and search, entities, dictionary entries and crawl state. Moved
// verbatim from IdbStorageAdapter.ts in restructure Phase 4 step 4h
// (docs/refactor/plans/phase4-storage.md), each method made a function whose
// first parameter fetches the database handle — a fetcher rather than the
// handle for the reason given in idbTransfer.ts (the empty `putBlocks`,
// `putEntities` and `putDictionaryEntries`, and the searches with an empty
// query, resolve even before `init`). The functions that read or invalidate
// the in-memory search index take it as a second parameter; the map itself,
// and why it exists, stay with the class.

/** Minimal per-block record kept in memory for search. */
export interface SearchEntry {
  id: string;
  normalized: string;
  /**
   * Letters and single spaces only.
   *
   * Reader search wants `normalized`, which keeps punctuation, because a
   * reader types punctuation. Matching one book's passage against another's
   * wants this: the two editors punctuate differently, and a colon or a
   * doubled bracket in one and not the other defeats an otherwise exact run.
   * Computed once, when the index loads.
   */
  folded: string;
}

export async function putBook(handle: () => IDBPDatabase<Schema>, book: Book): Promise<void> {
  await handle().put('books', book);
}

export async function getBook(
  handle: () => IDBPDatabase<Schema>,
  id: string,
): Promise<Book | undefined> {
  return handle().get('books', id);
}

export async function listBooks(handle: () => IDBPDatabase<Schema>): Promise<Book[]> {
  const books = await handle().getAll('books');
  return books.sort((a, b) => b.importedAt - a.importedAt);
}

export async function deleteBook(
  handle: () => IDBPDatabase<Schema>,
  searchIndex: Map<string, SearchEntry[]>,
  id: string,
): Promise<void> {
  const db = handle();
  for (const store of BOOK_STORES) {
    await purgeIndex(handle(), store, 'byBook', id);
  }
  // Narrator profiles are filed by SHARD, not by book, so they are not in
  // the loop above. A Taqrīb import's profiles belong to this book and must
  // go with it; an installed Itqan shard belongs to no book and must not.
  await deleteNarratorShard(handle, `taqrib:${id}`);
  // And a staged copy of it that an import left unfinished — the tab closed
  // or the tablet slept before it was adopted (FOUND_ISSUES 77). Only the
  // text is ever staged. Not for a staged id itself, which is how an import
  // clears its own leftovers before it starts.
  if (!id.startsWith(STAGING_PREFIX)) {
    for (const store of BOOK_TEXT_STORES) {
      await purgeIndex(handle(), store, 'byBook', stagedId(id));
    }
  }

  // Share records stay, though each names its book (FOUND_ISSUES 19, the
  // owner's word, 2026-11-26). A published chapter is its own encrypted copy,
  // so its link keeps working for everyone it was given to after the book is
  // gone; and apart from the link itself, the record is the only place its key
  // is kept. Removing it would leave that link out there with no way to find
  // it again, send it again or back it up. Settings → Published chapters keeps
  // listing it.

  // The book row goes last. An interrupted removal then still lists the book,
  // so pressing Remove again finishes the job; deleting the row first would
  // strand every other store's rows with nothing left to reach them by.
  await db.delete('books', id);
  await db.delete('crawlStates', id);
  await db.delete('positions', id);
  searchIndex.delete(id);
}

/**
 * A book's per-book stores, by what a replacement does with each
 * (FOUND_ISSUES 24, `adoptStagedBook`). Its text is replaced row for row by
 * the staged copy; what is derived from the text goes with the old copy and is
 * rebuilt from the new; the user's work stays, since it anchors to block ids
 * that are the same in both. The assertion below fails `tsc` if a per-book
 * store is added without saying which it is.
 */
const BOOK_TEXT_STORES = ['tocNodes', 'pages', 'blocks'] as const;
const BOOK_DERIVED_STORES = ['entities', 'dictionaryEntries', 'biographyEntries'] as const;
const BOOK_WORK_STORES = [
  'marks',
  'cards',
  'explanationCards',
  'sharhCards',
  'hadithConfirmations',
  'quickTranslations',
] as const;

true satisfies SameUnion<
  BookStore,
  | (typeof BOOK_TEXT_STORES)[number]
  | (typeof BOOK_DERIVED_STORES)[number]
  | (typeof BOOK_WORK_STORES)[number]
>;

/**
 * Remove every staged row, whatever book it was staging (FOUND_ISSUES 77).
 *
 * An import that never finished — the tab closed, the tablet slept — leaves
 * its copy under staged ids, which no screen lists and no book row reaches;
 * until this, only the next import of the same book removed them. The app
 * calls this at boot, before anything can import (app/AppContext.tsx), and
 * `deleteBook` clears one book's. The owner's choice, both (DECISIONS, fix
 * batch 2). A second tab importing at that very moment loses its staged rows,
 * and its import then fails where it is adopted (`adoptStagedBook` checks the
 * rows it moves against the counts the import read), keeping its book as it
 * was. Returns how many rows went.
 */
export async function deleteStagedImports(handle: () => IDBPDatabase<Schema>): Promise<number> {
  // Every staged book id, and nothing else: '\uffff' sorts after any
  // character a book id holds.
  const staged = IDBKeyRange.bound(STAGING_PREFIX, `${STAGING_PREFIX}\uffff`);
  let removed = 0;
  for (const store of BOOK_TEXT_STORES) {
    removed += await purgeIndex(handle(), store, 'byBook', staged);
  }
  return removed;
}

/** Staged rows moved per round trip: values, not keys, so fewer than a purge's. */
const ADOPT_BATCH = 1000;

/**
 * The staged import becomes the book, in one transaction (see the interface).
 *
 * One transaction because the alternative is a window with neither copy whole:
 * the old one partly deleted, the new one partly moved. A transaction that
 * fails — quota, the tab killed — commits nothing, so the book on the device
 * stays exactly as it was. Only IndexedDB requests are awaited inside it,
 * which is what keeps it open; the batches are queued as `purgeIndex` queues
 * them, so a large book is a few hundred round trips rather than one per row.
 *
 * `positions` and the work stores are not in the transaction at all, which is
 * the guarantee that a replacement cannot touch them.
 */
export async function adoptStagedBook(
  handle: () => IDBPDatabase<Schema>,
  searchIndex: Map<string, SearchEntry[]>,
  book: Book,
  crawlState: CrawlState,
  expected?: { toc: number; pages: number; blocks: number },
): Promise<void> {
  // Untyped for the reason purgeIndex gives: idb's generics cannot tie an
  // index to its store across a union of store names.
  const db = handle() as unknown as IDBPDatabase;
  const staging = stagedId(book.id);
  const tx = db.transaction(
    [...BOOK_TEXT_STORES, ...BOOK_DERIVED_STORES, 'narratorProfiles', 'books', 'crawlStates'],
    'readwrite',
  );

  const purge = async (store: string, index: string, key: string) => {
    for (;;) {
      const keys = await tx.objectStore(store).index(index).getAllKeys(key, PURGE_BATCH);
      await Promise.all(keys.map((primary) => tx.objectStore(store).delete(primary)));
      if (keys.length < PURGE_BATCH) return;
    }
  };

  try {
    for (const store of [...BOOK_TEXT_STORES, ...BOOK_DERIVED_STORES]) {
      await purge(store, 'byBook', book.id);
    }
    // As deleteBook does: a Taqrīb's profiles are built from its text.
    await purge('narratorProfiles', 'byShard', `taqrib:${book.id}`);

    const moved: Record<string, number> = {};
    for (const store of BOOK_TEXT_STORES) {
      moved[store] = 0;
      for (;;) {
        const rows = (await tx.objectStore(store).index('byBook').getAll(staging, ADOPT_BATCH)) as {
          id: string;
        }[];
        moved[store] += rows.length;
        await Promise.all(
          rows.flatMap((row) => [
            tx.objectStore(store).delete(row.id),
            tx.objectStore(store).put(unstaged(row)),
          ]),
        );
        if (rows.length < ADOPT_BATCH) break;
      }
    }
    // The import's own count check counts the lines it read from the file,
    // not the rows in the store. Staged rows removed while it ran — by
    // another tab's boot sweep or its import of the same book, or by
    // Library → Remove of the book mid-import (FOUND_ISSUES 77) — would
    // otherwise be adopted as a whole book marked complete, with text
    // missing. Checked here, inside the transaction, so a mismatch commits
    // nothing: the old copy stays as it was.
    // The table of contents too: it is staged first, at the header, and a
    // small book's pages and blocks only at the end, so for most of such an
    // import the toc is all there is to lose.
    if (
      expected &&
      (moved.tocNodes !== expected.toc ||
        moved.pages !== expected.pages ||
        moved.blocks !== expected.blocks)
    ) {
      throw new Error(
        `The imported copy changed while it was being stored: ${moved.blocks.toLocaleString()} of ` +
          `${expected.blocks.toLocaleString()} paragraphs, ${moved.pages.toLocaleString()} of ` +
          `${expected.pages.toLocaleString()} pages and ${moved.tocNodes.toLocaleString()} of ` +
          `${expected.toc.toLocaleString()} contents entries were there. Nothing was changed; ` +
          'import the file again.',
      );
    }

    await Promise.all([tx.objectStore('books').put(book), tx.objectStore('crawlStates').put(crawlState)]);
    await tx.done;
  } catch (error) {
    // A failed request has usually aborted the transaction already; abort it
    // in case it has not, and wait for it to end so nothing is left pending.
    try {
      tx.abort();
    } catch {
      // Already finished or aborted.
    }
    await tx.done.catch(() => {});
    throw error;
  }
  searchIndex.delete(book.id);
}

/** The real row a staged one stands for: the prefix off its keys. */
function unstaged<T extends object>(row: T): T {
  const out = { ...row } as Record<string, unknown>;
  for (const field of ['id', 'bookId', 'pageId']) {
    const value = out[field];
    if (typeof value === 'string' && value.startsWith(STAGING_PREFIX)) {
      out[field] = value.slice(STAGING_PREFIX.length);
    }
  }
  return out as T;
}

export async function putTocNodes(
  handle: () => IDBPDatabase<Schema>,
  nodes: TocNode[],
): Promise<void> {
  const tx = handle().transaction('tocNodes', 'readwrite');
  await Promise.all(nodes.map((node) => tx.store.put(node)));
  await tx.done;
}

export async function listTocNodes(
  handle: () => IDBPDatabase<Schema>,
  bookId: string,
): Promise<TocNode[]> {
  const nodes = await handle().getAllFromIndex('tocNodes', 'byBook', bookId);
  return nodes.sort((a, b) => a.order - b.order);
}

/**
 * A book's contents swapped for new ones: its rows found through the `byBook`
 * index and deleted, and the new rows written, in one transaction, so a
 * failure leaves the old contents whole. `putTocNodes` cannot do this: it is
 * an upsert, and a re-read that drops or renumbers an entry would leave the
 * old row beside the new ones (reference-works plan, Design 5).
 *
 * Every node must belong to the book: one that does not would survive the
 * next replace of its own book, so it is refused before anything is touched.
 */
export async function replaceTocNodes(
  handle: () => IDBPDatabase<Schema>,
  bookId: string,
  nodes: TocNode[],
): Promise<void> {
  const stray = nodes.find((node) => node.bookId !== bookId);
  if (stray) {
    throw new Error(`Contents entry ${stray.id} belongs to ${stray.bookId}, not ${bookId}; nothing was changed.`);
  }
  const tx = handle().transaction('tocNodes', 'readwrite');
  // Every request made, each with its rejection handled as it is made: a
  // put can throw synchronously (a row the store cannot key or clone), and
  // the requests already queued then reject when the transaction aborts,
  // with nothing awaiting them yet (check D recorded four such uncaught
  // rejections before this).
  const requests: Promise<unknown>[] = [];
  const queue = (request: Promise<unknown>) => {
    request.catch(() => {});
    requests.push(request);
  };
  try {
    // Keys only: the rows themselves are not needed to delete them. The
    // deletes are queued before the puts, and a transaction runs its
    // requests in the order they were made, so a kept id is deleted and
    // then written again, never the other way round.
    const keys = await tx.store.index('byBook').getAllKeys(bookId);
    for (const key of keys) queue(tx.store.delete(key));
    for (const node of nodes) queue(tx.store.put(node));
    await Promise.all(requests);
    await tx.done;
  } catch (error) {
    // As in adoptStagedBook: abort in case the failed request has not
    // already, and wait for the end so nothing is left pending.
    try {
      tx.abort();
    } catch {
      // Already finished or aborted.
    }
    await tx.done.catch(() => {});
    throw error;
  }
}

/**
 * The contents entries some block of the book names in its `tocNodeId`,
 * each once. A contents re-read must keep every one of them (Design 5).
 *
 * A cursor rather than `listBlocks`, which would hold the whole book's text
 * at once (al-Iṣāba's, on the tablet) to keep a few thousand ids; each block
 * passes through and only its id string is kept, as `listPageMeta` does with
 * pages.
 */
export async function listBlockTocNodeIds(
  handle: () => IDBPDatabase<Schema>,
  bookId: string,
): Promise<string[]> {
  const ids = new Set<string>();
  const tx = handle().transaction('blocks', 'readonly');
  let cursor = await tx.store.index('byBook').openCursor(bookId);
  while (cursor) {
    if (cursor.value.tocNodeId !== null) ids.add(cursor.value.tocNodeId);
    cursor = await cursor.continue();
  }
  await tx.done;
  return [...ids].sort();
}

export async function putPage(handle: () => IDBPDatabase<Schema>, page: Page): Promise<void> {
  await handle().put('pages', page);
}

export async function putPages(handle: () => IDBPDatabase<Schema>, pages: Page[]): Promise<void> {
  if (pages.length === 0) return;
  const tx = handle().transaction('pages', 'readwrite');
  await Promise.all(pages.map((page) => tx.store.put(page)));
  await tx.done;
}

export async function getPage(
  handle: () => IDBPDatabase<Schema>,
  bookId: string,
  pageIndex: number,
): Promise<Page | undefined> {
  return handle().get('pages', `${bookId}:p${pageIndex}`);
}

/**
 * Reads only the compound index keys, never the records themselves — the
 * stored HTML for a whole book is tens of megabytes and must not be pulled
 * into memory just to work out which pages are missing.
 */
export async function listFetchedPageIndices(
  handle: () => IDBPDatabase<Schema>,
  bookId: string,
): Promise<number[]> {
  const tx = handle().transaction('pages', 'readonly');
  const indices: number[] = [];
  let cursor = await tx.store
    .index('byBookPage')
    .openKeyCursor(IDBKeyRange.bound([bookId, -Infinity], [bookId, Infinity]));
  while (cursor) {
    indices.push(cursor.key[1]);
    cursor = await cursor.continue();
  }
  await tx.done;
  return indices.sort((a, b) => a - b);
}

/**
 * Cursors the page records and keeps only the three numbers the reader needs.
 * The stored HTML passes through but is never retained, so the ج/ص margin
 * costs a few hundred kilobytes of live memory instead of the whole book.
 */
export async function listPageMeta(
  handle: () => IDBPDatabase<Schema>,
  bookId: string,
): Promise<PageMeta[]> {
  const meta: PageMeta[] = [];
  const tx = handle().transaction('pages', 'readonly');
  let cursor = await tx.store
    .index('byBookPage')
    .openCursor(IDBKeyRange.bound([bookId, -Infinity], [bookId, Infinity]));
  while (cursor) {
    meta.push({
      pageIndex: cursor.value.pageIndex,
      volume: cursor.value.volume,
      printPage: cursor.value.printPage,
    });
    cursor = await cursor.continue();
  }
  await tx.done;
  return meta;
}

export async function countPages(
  handle: () => IDBPDatabase<Schema>,
  bookId: string,
): Promise<number> {
  return handle().countFromIndex('pages', 'byBook', bookId);
}

export async function putBlocks(
  handle: () => IDBPDatabase<Schema>,
  searchIndex: Map<string, SearchEntry[]>,
  blocks: Block[],
): Promise<void> {
  if (blocks.length === 0) return;
  const tx = handle().transaction('blocks', 'readwrite');
  await Promise.all(blocks.map((block) => tx.store.put(block)));
  await tx.done;
  searchIndex.delete(blocks[0].bookId);
}

export async function deleteBlocksForPage(
  handle: () => IDBPDatabase<Schema>,
  searchIndex: Map<string, SearchEntry[]>,
  pageId: string,
): Promise<void> {
  const tx = handle().transaction('blocks', 'readwrite');
  let cursor = await tx.store.index('byPage').openCursor(pageId);
  let bookId: string | null = null;
  while (cursor) {
    bookId = cursor.value.bookId;
    await cursor.delete();
    cursor = await cursor.continue();
  }
  await tx.done;
  if (bookId) searchIndex.delete(bookId);
}

export async function listBlocksForPage(
  handle: () => IDBPDatabase<Schema>,
  pageId: string,
): Promise<Block[]> {
  const blocks = await handle().getAllFromIndex('blocks', 'byPage', pageId);
  return blocks.sort((a, b) => a.order - b.order);
}

export async function listBlocks(
  handle: () => IDBPDatabase<Schema>,
  bookId: string,
): Promise<Block[]> {
  const blocks = await handle().getAllFromIndex('blocks', 'byBook', bookId);
  return blocks.sort((a, b) => a.order - b.order);
}

export async function getBlock(
  handle: () => IDBPDatabase<Schema>,
  id: string,
): Promise<Block | undefined> {
  return handle().get('blocks', id);
}

export async function countBlocks(
  handle: () => IDBPDatabase<Schema>,
  bookId: string,
): Promise<number> {
  return handle().countFromIndex('blocks', 'byBook', bookId);
}

async function loadSearchIndex(
  handle: () => IDBPDatabase<Schema>,
  searchIndex: Map<string, SearchEntry[]>,
  bookId: string,
): Promise<SearchEntry[]> {
  const cached = searchIndex.get(bookId);
  if (cached) return cached;

  const entries: SearchEntry[] = [];
  const tx = handle().transaction('blocks', 'readonly');
  let cursor = await tx.store.index('byBookOrder').openCursor(
    IDBKeyRange.bound([bookId, -Infinity], [bookId, Infinity]),
  );
  while (cursor) {
    entries.push({
      id: cursor.value.id,
      normalized: cursor.value.normalized,
      folded: letterFold(cursor.value.normalized),
    });
    cursor = await cursor.continue();
  }
  await tx.done;

  searchIndex.set(bookId, entries);
  return entries;
}

/**
 * Search on letters alone, for matching a passage across two books.
 *
 * Same scan as `searchBlocks`, against the folded field. Separate rather
 * than a flag because the two have different meanings: one answers "where
 * did the reader's words occur", the other "is this the same passage".
 */
export async function searchBlocksLoose(
  handle: () => IDBPDatabase<Schema>,
  searchIndex: Map<string, SearchEntry[]>,
  bookId: string,
  foldedQuery: string,
  limit: number,
): Promise<SearchHit[]> {
  if (!foldedQuery) return [];
  const entries = await loadSearchIndex(handle, searchIndex, bookId);

  const hits: SearchHit[] = [];
  for (const entry of entries) {
    const at = entry.folded.indexOf(foldedQuery);
    if (at === -1) continue;
    const block = await getBlock(handle, entry.id);
    if (!block) continue;
    hits.push({ block, matchStart: at, matchLength: foldedQuery.length });
    if (hits.length >= limit) break;
  }
  return hits;
}

export async function searchBlocks(
  handle: () => IDBPDatabase<Schema>,
  searchIndex: Map<string, SearchEntry[]>,
  bookId: string,
  normalizedQuery: string,
  limit: number,
): Promise<SearchHit[]> {
  if (!normalizedQuery) return [];
  const entries = await loadSearchIndex(handle, searchIndex, bookId);

  const hits: SearchHit[] = [];
  for (const entry of entries) {
    const at = entry.normalized.indexOf(normalizedQuery);
    if (at === -1) continue;
    const block = await getBlock(handle, entry.id);
    if (!block) continue;
    hits.push({ block, matchStart: at, matchLength: normalizedQuery.length });
    if (hits.length >= limit) break;
  }
  return hits;
}

export async function putEntities(
  handle: () => IDBPDatabase<Schema>,
  entities: Entity[],
): Promise<void> {
  if (entities.length === 0) return;
  for (let i = 0; i < entities.length; i += 500) {
    const tx = handle().transaction('entities', 'readwrite');
    await Promise.all(entities.slice(i, i + 500).map((entity) => tx.store.put(entity)));
    await tx.done;
  }
}

export async function listEntities(
  handle: () => IDBPDatabase<Schema>,
  bookId: string,
): Promise<Entity[]> {
  return handle().getAllFromIndex('entities', 'byBook', bookId);
}

export async function clearEntities(
  handle: () => IDBPDatabase<Schema>,
  bookId: string,
): Promise<void> {
  await purgeIndex(handle(), 'entities', 'byBook', bookId);
}

export async function putDictionaryEntries(
  handle: () => IDBPDatabase<Schema>,
  entries: DictionaryEntry[],
): Promise<void> {
  if (entries.length === 0) return;
  for (let i = 0; i < entries.length; i += 500) {
    const tx = handle().transaction('dictionaryEntries', 'readwrite');
    await Promise.all(entries.slice(i, i + 500).map((entry) => tx.store.put(entry)));
    await tx.done;
  }
}

export async function listDictionaryEntries(
  handle: () => IDBPDatabase<Schema>,
  bookId: string,
): Promise<DictionaryEntry[]> {
  return handle().getAllFromIndex('dictionaryEntries', 'byBook', bookId);
}

export async function clearDictionaryEntries(
  handle: () => IDBPDatabase<Schema>,
  bookId: string,
): Promise<void> {
  await purgeIndex(handle(), 'dictionaryEntries', 'byBook', bookId);
}

export async function putCrawlState(
  handle: () => IDBPDatabase<Schema>,
  state: CrawlState,
): Promise<void> {
  await handle().put('crawlStates', state);
}

export async function getCrawlState(
  handle: () => IDBPDatabase<Schema>,
  bookId: string,
): Promise<CrawlState | undefined> {
  return handle().get('crawlStates', bookId);
}
