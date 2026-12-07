import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import type { BiographyEntry, Block, Book, TocNode } from '../types';
import { foldName } from '../retrieval/narrator';
import {
  buildBiographyIndex,
  looksLikeEntryHeading,
  type BiographyIndexResult,
} from './buildIndex';
import { lookupBiography, type BiographyLookup } from './lookup';
import { isTaqrib } from './taqrib';
import { recordRetrieval } from '../services/retrievalLog';

// Wiring the biographical index to storage.
//
// The index is derived from a book's own table of contents, so it is cheap to
// rebuild and is never migrated: any change to the derivation is picked up by
// rebuilding, exactly as entity detection is.

/** Books whose contents can be name-indexed. */
export function isBiographicalWork(book: Book): boolean {
  return book.role === 'reference' && book.category.includes('التراجم');
}

/**
 * Build and store a book's name index, replacing whatever was there.
 *
 * Returns the result including a refusal, which the caller shows to the user.
 * A refusal is a normal outcome and not an error: it means this work's contents
 * are section headings rather than people, and saying so is the whole point.
 */
export async function rebuildBiographyIndex(
  storage: StorageAdapter,
  book: Book,
): Promise<BiographyIndexResult> {
  const nodes = await storage.listTocNodes(book.id);
  const result = buildBiographyIndex(book.id, nodes, book.volumeStarts ?? []);

  await storage.clearBiographyEntries(book.id);
  if (result.entries.length > 0) {
    for (let index = 0; index < result.entries.length; index += 1000) {
      await storage.putBiographyEntries(result.entries.slice(index, index + 1000));
    }
  }
  return result;
}

/**
 * One biographical work's name index as the owner is shown it: how many
 * entries it has, or why it has none.
 *
 * A refusal is remembered by absence (`ensureBiographyIndexes`): nothing
 * records that Siyar's contents were refused, only that it has no entries.
 * Its reason used to be computed and dropped, so a refused work looked
 * exactly like one that simply did not have the person (FOUND_ISSUES 226). So the reason is recomputed here, from the contents, the
 * way the build computes it — a regex over 13,854 lines at most — and nothing
 * is stored (the plan's Design 4).
 */
export interface BiographyIndexStatus {
  bookId: string;
  title: string;
  /** Entries stored for this work. */
  entries: number;
  /**
   * Taqrīb: refused here by design (249 letter headings for ~8,800
   * narrators) and read instead from its body as narrator profiles
   * (`narratorService.ts`), so it is searched after all, and neither a refusal
   * nor "another edition" is the right thing to say about it.
   */
  readAsProfiles?: true;
  /**
   * Why the index was refused, worded as `buildBiographyIndex` words it. Set
   * only for a work with no entries whose contents are refused; a work with
   * no entries whose contents would build has simply not been indexed yet
   * (it is, the next time a book opens in the reader).
   */
  refusedBecause?: string;
}

/** The status of one work, from its stored entry count and, when that is 0, its contents. */
export function biographyIndexStatus(
  book: Book,
  entryCount: number,
  nodes: TocNode[],
): BiographyIndexStatus {
  const status: BiographyIndexStatus = { bookId: book.id, title: book.title, entries: entryCount };
  if (entryCount > 0) return status;
  if (isTaqrib(book.title)) return { ...status, readAsProfiles: true };
  const refusedBecause = buildBiographyIndex(book.id, nodes, book.volumeStarts ?? []).refusedBecause;
  return refusedBecause === undefined ? status : { ...status, refusedBecause };
}

/** Every imported biographical work's status, for Settings → Reference works. */
export async function listBiographyIndexStatuses(
  storage: StorageAdapter,
): Promise<BiographyIndexStatus[]> {
  const works = (await storage.listBooks()).filter(isBiographicalWork);
  const statuses: BiographyIndexStatus[] = [];
  for (const book of works) {
    const count = (await storage.listBiographyEntries(book.id)).length;
    // The contents are read only for a work with no entries: an indexed one
    // needs no reason, and Usd's 8,148 lines are not read to say "7,713".
    // Nor are Taqrīb's: its status needs none of them.
    const nodes = count > 0 || isTaqrib(book.title) ? [] : await storage.listTocNodes(book.id);
    statuses.push(biographyIndexStatus(book, count, nodes));
  }
  return statuses;
}

/**
 * A name lookup, and the imported biographical works it could not search
 * because they have no name index — refused, or not built yet. The sheet
 * names them, so "no entry" is not read as "not in these works" when one of
 * the works was never searched at all.
 */
export interface NameLookup extends BiographyLookup {
  unindexed: { bookId: string; title: string }[];
}

/**
 * Look a selected name up across every imported biographical work.
 *
 * Reads the whole index — three works at most, a few tens of thousands of rows
 * — and filters in memory. An IndexedDB index on aliases would need a
 * multiEntry key and would still not answer containment queries, which is what
 * matching a short form against a full nasab requires.
 */
export async function lookupName(
  storage: StorageAdapter,
  selection: string,
): Promise<NameLookup> {
  const [entries, books] = await Promise.all([
    storage.listBiographyEntries(),
    storage.listBooks(),
  ]);
  const result = lookupBiography(selection, entries, books);

  // "No entry for this name" has two completely different causes that read the
  // same on the panel: no biographical work is indexed at all, or three are and
  // none of them has him. The index size separates them.
  const works = books.filter(isBiographicalWork);
  // From what was read already: no extra read for the sheet's line.
  const indexed = new Set(entries.map((entry) => entry.bookId));
  // Taqrīb is not one of them: it has no name index by design, and it is
  // searched, as narrator profiles, in the same sheet.
  const unindexed = works
    .filter((book) => !indexed.has(book.id) && !isTaqrib(book.title))
    .map((book) => ({ bookId: book.id, title: book.title }));
  recordRetrieval({
    kind: 'biography',
    outcome:
      result.total > 0 ? 'hit' : entries.length === 0 ? 'data-absent' : 'no-match',
    query: selection,
    summary:
      entries.length === 0
        ? works.length === 0
          ? 'No biographical work is imported, so there was nothing to search.'
          : `${works.length} biographical work(s) imported but the name index is ` +
            `empty — the index was refused or has not been built.`
        : `${result.total} candidate(s) across ${result.groups.length} work(s), ` +
          `from an index of ${entries.length} entries.`,
    detail: [
      ['index size', `${entries.length} entries`],
      [
        'candidates',
        result.groups
          .flatMap((group) =>
            group.hits.map(
              (hit) =>
                `${hit.entry.name} [${hit.entry.bookId}` +
                `${hit.entry.entryNumber ? ` #${hit.entry.entryNumber}` : ''}] ` +
                `${hit.exact ? 'exact' : hit.matchedAs}`,
            ),
          )
          .slice(0, 12)
          .join(' | ') || 'none',
      ],
    ],
  });

  return { ...result, unindexed };
}

/** Whether any biographical work is imported and indexed at all. */
export async function hasBiographies(storage: StorageAdapter): Promise<boolean> {
  const entries = await storage.listBiographyEntries();
  return entries.length > 0;
}

/**
 * Index any biographical work that has been imported but not yet indexed.
 *
 * Lazy, exactly as entity detection is: a work imported before this feature
 * existed, or restored from a backup, gets its index on the next reader open
 * rather than needing a migration. Returns whether anything is now indexed, so
 * the caller can decide whether to offer the action at all.
 *
 * A refusal is remembered by absence — a work whose contents are not names has
 * no entries, so this retries it each time. That is cheap (it reads a TOC and
 * runs a regex) and means fixing the underlying problem, by importing a better
 * edition, takes effect without anything to reset.
 */
export async function ensureBiographyIndexes(
  storage: StorageAdapter,
): Promise<{ indexed: boolean; results: Map<string, BiographyIndexResult> }> {
  const books = await storage.listBooks();
  const works = books.filter(isBiographicalWork);
  const results = new Map<string, BiographyIndexResult>();

  for (const book of works) {
    const existing = await storage.listBiographyEntries(book.id);
    if (existing.length > 0) continue;
    results.set(book.id, await rebuildBiographyIndex(storage, book));
  }

  return { indexed: await hasBiographies(storage), results };
}

/** What the sheet needs to render one entry. */
export interface EntryReading {
  blocks: Block[];
  /** Printed ج/ص, read from the page rather than guessed from the index. */
  volume: number | null;
  printPage: number | null;
  /** False when the entry's own heading could not be found in the body. */
  anchored: boolean;
  /** True when the entry runs past the pages that were read. */
  truncated: boolean;
  /** Pages the entry spans that have not been crawled yet. */
  missingPages: number[];
}

/**
 * How far past its own page an entry is allowed to run.
 *
 * A bound, not an estimate. Most entries are a page or two, but the major
 * Companions are far longer — ʿUmar b. al-Khaṭṭāb runs 31 pages across eleven
 * subsections. The cap only stops one lookup pulling half a volume out of
 * IndexedDB if the index is ever wrong about where the next entry starts.
 */
const MAX_ENTRY_PAGES = 40;

/**
 * The blocks making up one entry, read at open time rather than at index time.
 *
 * ---------------------------------------------------------------------------
 * A page is neither the start nor the end of an entry
 *
 * This is the thing the first version got wrong. The contents give a page, and
 * the obvious implementation shows that page — but Usd al-Ghāba prints 2.5
 * entries to a page. The page ʿUmar b. al-Khaṭṭāb starts on opens with the tail
 * of one biography, continues with the whole of ʿUmar b. al-Ḥakam as-Sulamī,
 * and only reaches ʿUmar himself in the second-to-last block, whose text then
 * runs onto the following page. Showing the page showed the wrong man.
 *
 * So the body is anchored on the work's own heading. Usd al-Ghāba prints
 * «[٣٨٣٠ - عمر بن الخطاب]» as a heading block, and the number is the same one
 * the contents line carries — which makes it an exact, non-fuzzy anchor. The
 * entry then runs to the next heading, across page boundaries, bounded by where
 * the index says the following entry begins.
 *
 * Falling back to the whole page when no heading matches is deliberate: some
 * text is better than none, and `anchored: false` lets the sheet say so rather
 * than pretending.
 * ---------------------------------------------------------------------------
 */
export async function entryBlocks(
  storage: StorageAdapter,
  entry: BiographyEntry,
): Promise<EntryReading> {
  const last = Math.min(
    Math.max(entry.endPageIndex, entry.pageIndex),
    entry.pageIndex + MAX_ENTRY_PAGES,
  );
  const truncated = entry.endPageIndex > last;

  const blocks: Block[] = [];
  const missingPages: number[] = [];
  let volume: number | null = null;
  let printPage: number | null = null;

  for (let index = entry.pageIndex; index <= last; index++) {
    const page = await storage.getPage(entry.bookId, index);
    if (!page) {
      missingPages.push(index);
      continue;
    }
    if (index === entry.pageIndex) {
      volume = page.volume;
      printPage = page.printPage;
    }
    blocks.push(...(await storage.listBlocksForPage(page.id)));
  }

  // Every field the amendment asks for about an entry read: which book it came
  // from, which pages were touched, and where the heading was found inside
  // them. The bookId is here because "the wrong text appeared" and "text from
  // another book appeared" are different bugs with different fixes, and the
  // panel cannot tell you which one you are looking at.
  const note = (
    outcome: 'hit' | 'no-match' | 'data-absent' | 'lookup-failed',
    summary: string,
    extra: [string, string][] = [],
  ) =>
    recordRetrieval({
      kind: 'biography',
      outcome,
      query: entry.name,
      summary,
      detail: [
        ['bookId', entry.bookId],
        ['entry number', entry.entryNumber ?? 'unnumbered'],
        ['pages', `${entry.pageIndex}..${entry.endPageIndex} (read to ${last})`],
        ['blocks on those pages', String(blocks.length)],
        ['pages not fetched', missingPages.length ? missingPages.join(', ') : 'none'],
        ...extra,
      ],
    });

  if (blocks.length === 0) {
    note('data-absent', 'None of this entry\'s pages have been fetched yet.');
    return { blocks, volume, printPage, anchored: false, truncated, missingPages };
  }

  const start = blocks.findIndex((block) => isHeadingFor(block, entry));
  if (start === -1) {
    // No heading matched. Show the page rather than nothing, and say so.
    note(
      'lookup-failed',
      'The entry\'s own heading was not found on its pages, so the whole page is ' +
        'shown and may include a neighbouring life.',
      [['first block', blocks[0].text]],
    );
    return { blocks, volume, printPage, anchored: false, truncated, missingPages };
  }

  // Runs to the next NUMBERED heading — the following entry.
  //
  // Not the next heading of any kind: a long biography is subdivided by its own
  // unnumbered headings («إسلامه», «هجرته», «فضائله»), and stopping at the first
  // of those cut ʿUmar's life off after its opening paragraph. Those headings
  // are part of the entry and belong in the text, where they give the reader
  // the work's own structure.
  let end = blocks.length;
  for (let index = start + 1; index < blocks.length; index++) {
    const block = blocks[index];
    if (block.type === 'chapter_title' && looksLikeEntryHeading(block.text)) {
      end = index;
      break;
    }
  }

  const body = blocks.slice(start, end);
  note('hit', `Anchored on the entry's own heading; ${body.length} block(s).`, [
    ['heading', blocks[start].text],
    ['stopped at', end === blocks.length ? 'end of the pages read' : blocks[end].text],
  ]);

  return {
    blocks: body,
    volume,
    printPage,
    anchored: true,
    truncated: truncated && end === blocks.length,
    missingPages,
  };
}

/**
 * Whether this block is the heading that opens the given entry.
 *
 * By number where the work prints one, because a number is exact and a name is
 * not: «عمر بن الخطاب» also occurs inside «أم عبد الله بن عمر بن الخطاب», and
 * matching on the name alone would open his daughter's entry for him. Falls
 * back to the folded name for works that do not number their entries.
 */
function isHeadingFor(block: Block, entry: BiographyEntry): boolean {
  if (block.type !== 'chapter_title') return false;

  if (entry.entryNumber) {
    // Bounded by non-digits so «٣٨٣» does not match inside «٣٨٣٠».
    const pattern = new RegExp(`(?:^|[^0-9\u0660-\u0669])${entry.entryNumber}(?:[^0-9\u0660-\u0669]|$)`);
    return pattern.test(block.text);
  }

  return foldName(block.text).includes(entry.nameNormalized);
}
