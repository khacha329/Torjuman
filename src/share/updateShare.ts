import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import type { Block, ShareRecord, ShareRecordRange, TocNode } from '../types';
import { statsFor, type ShareBundle } from './bundle';
import { buildBundle, chapterRange, orderRange, type ShareRange } from './buildBundle';
import { fromBase64Url, generateShareKey, sealBundle, toBase64Url } from './crypto';

// Sealing a share, new or updated: a new body under a new link, or under the
// same one.
//
// ---------------------------------------------------------------------------
// Same id, same key, same span
//
// The link carries the id and the key, so an update keeps both: the bundle is
// rebuilt with the record as `previous` (same id and createdAt, the next
// revision) and sealed with the record's own key. sealBundle draws a fresh IV
// on every call, so a second body under one key is sound (crypto.ts).
//
// What Settings rebuilds is the span the record stored
// (docs/plans/share-updates.md, D2 and the owner's answer to Q3): the
// paragraphs the owner previewed and published, as far as both ends and the
// paragraph count can check, or nothing. The record keeps the span's first and last block
// ids and how it was chosen, and the span is cut again the way the publish cut
// it: a single chapter from its heading (chapterRange, the TOC subtree), a run
// of chapters as the order span between the stored ends (orderRange). The cut
// is accepted only if its first id, its last id and its paragraph count all
// equal what was published; otherwise the update is refused with directions,
// since a contents re-read or a repair can move paragraphs without anyone
// noticing. Changing the range is the share sheet's job: its "Publish as"
// seals a newly picked range under an existing record's id and key
// (`sealPick`), and the record takes the new range and counts.
//
// Nothing here writes: the caller downloads the file and then stores the
// record `sealPick` or `rebuild` returns, as a first publish does.
// ---------------------------------------------------------------------------

/** Why a record cannot be updated from Settings, with what to do instead. */
export type UpdateBlocker =
  | { reason: 'no-range' }
  | { reason: 'book-gone' }
  | { reason: 'blocks-gone' }
  | { reason: 'contents-changed' }
  | { reason: 'pair'; message: string }
  | { reason: 'check-failed'; message: string };

/** The sentence Settings shows for each blocker. */
export function blockerText(blocker: UpdateBlocker): string {
  switch (blocker.reason) {
    case 'no-range':
      return (
        'This chapter was published before updates existed, so its paragraphs were not recorded. ' +
        'Open the book, choose the range in Share, and pick this link under “Publish as”.'
      );
    case 'book-gone':
      return (
        'The book this was published from is no longer in this library. Import it again to update ' +
        'the chapter; the link keeps working meanwhile.'
      );
    case 'blocks-gone':
      return (
        'The first or last paragraph published is no longer in the book, so the span cannot be ' +
        'rebuilt as it was. Open the book, choose the range in Share, and pick this link under “Publish as”.'
      );
    case 'contents-changed':
      return (
        'The book’s contents have changed since this was published, so the same range no longer ' +
        'covers exactly the paragraphs published. Open the book, choose the range in Share, and pick ' +
        'this link under “Publish as”.'
      );
    case 'pair':
      return blocker.message;
    case 'check-failed':
      return `Could not check this share: ${blocker.message}`;
  }
}

export type RangeForRecord =
  | { ok: true; range: ShareRange; label: string }
  | { ok: false; blocker: UpdateBlocker };

/**
 * The record's label, from its own range rather than from anything on screen:
 * the start chapter's title, and the end's after a dash, as the share sheet
 * labels a first publish. The record's stored label when a TOC id is no
 * longer found (a contents re-read can renumber them: FOUND_ISSUES 230).
 *
 * A pick by āyāt (`ayah`) or by paragraphs (`blocks`) keeps the label it was
 * published with. Its paragraphs are the stored span, not what the units would
 * give now (re-detection can move a boundary by a paragraph, D2), so naming
 * them again from the units could describe paragraphs the file does not hold.
 */
function labelFor(by: ShareRecordRange['by'], tocNodes: TocNode[], fallback: string): string {
  if (by.kind !== 'toc') return fallback;
  const title = (id: string) => tocNodes.find((node) => node.id === id)?.title;
  const start = title(by.startTocId);
  if (start === undefined) return fallback;
  if (by.endTocId === null) return start;
  const end = title(by.endTocId);
  return end === undefined ? fallback : `${start} — ${end}`;
}

/**
 * The span's two ends, or why the record cannot be updated. Reads the book's
 * row and the two end blocks; not the book's blocks, nor its contents.
 */
async function ends(
  storage: StorageAdapter,
  record: ShareRecord,
): Promise<{ blocker: UpdateBlocker } | { range: ShareRecordRange; first: Block; last: Block }> {
  if (!record.range) return { blocker: { reason: 'no-range' } };
  const book = await storage.getBook(record.bookId);
  if (!book) return { blocker: { reason: 'book-gone' } };
  const [first, last] = await Promise.all([
    storage.getBlock(record.range.firstBlockId),
    storage.getBlock(record.range.lastBlockId),
  ]);
  if (!first || !last || first.bookId !== book.id || last.bookId !== book.id) {
    return { blocker: { reason: 'blocks-gone' } };
  }
  return { range: record.range, first, last };
}

/**
 * Why Update is not offered for a record, or null when it is. Cheap enough
 * to ask for every row of Published chapters: a book row and two blocks.
 * Whether the range, cut again, still gives the published paragraphs needs
 * the whole book, so that is found when the panel rebuilds
 * ('contents-changed'), not here.
 *
 * Never rejects: a row that cannot be checked says so, and the rest of the
 * list still renders. The message is a storage error's, with the record's
 * key cut out should it ever appear in one (it is the share's only secret).
 */
export async function updateBlocker(storage: StorageAdapter, record: ShareRecord): Promise<UpdateBlocker | null> {
  try {
    if (record.pair) return await pairBlocker(storage, record.pair);
    const found = await ends(storage, record);
    return 'blocker' in found ? found.blocker : null;
  } catch (cause) {
    return { reason: 'check-failed', message: messageWithoutKey(cause, record) };
  }
}

/** A matn and its sharḥ are updated as they are now, so both must be here and linked; publishPair.ts checks the rest. */
async function pairBlocker(storage: StorageAdapter, pair: NonNullable<ShareRecord['pair']>): Promise<UpdateBlocker | null> {
  const [books, links] = await Promise.all([storage.listBooks(), storage.listMatnSharhLinks(pair.matnShamelaId)]);
  const here = (id: number) => books.some((book) => book.shamelaId === id && book.importStatus === 'complete');
  const message = !here(pair.matnShamelaId) || !here(pair.sharhShamelaId)
    ? 'Both books must be in this library, fully imported, to update this link. It keeps working meanwhile.'
    : !links.some((link) => link.active && link.sharhShamelaId === pair.sharhShamelaId)
      ? 'These two books are no longer linked. Link them again on the matn’s Sharh page to update this link. It keeps working meanwhile.'
      : null;
  return message === null ? null : { reason: 'pair', message };
}

/**
 * An error's message for the screen, with the record's key cut out. No path
 * here is known to put the key in a message; this is so that none ever can.
 */
export function messageWithoutKey(cause: unknown, record: ShareRecord): string {
  const message = cause instanceof Error ? cause.message : String(cause);
  return record.key ? message.split(record.key).join('…') : message;
}

/** The stored span's blocks, in reading order, or why there are none. */
export async function rangeForRecord(storage: StorageAdapter, record: ShareRecord): Promise<RangeForRecord> {
  const found = await ends(storage, record);
  if ('blocker' in found) return { ok: false, blocker: found.blocker };
  const { range: stored, first, last } = found;

  const [blocks, tocNodes] = await Promise.all([storage.listBlocks(record.bookId), storage.listTocNodes(record.bookId)]);
  const label = labelFor(stored.by, tocNodes, record.rangeLabel);

  // A single chapter was published through chapterRange, its TOC subtree,
  // which is not always a run of block order: a subtree's pages can sit out of
  // order (FOUND_ISSUES 234 is a relative). Rebuilding it by order between its
  // two ends could take in paragraphs that were never published, so it is
  // rebuilt the way it was built, and refused if the subtree no longer starts
  // and ends where the published file did (Q3: exactly the span published).
  let cut: ShareRange;
  if (stored.by.kind === 'toc' && stored.by.endTocId === null) {
    const { startTocId } = stored.by;
    if (!tocNodes.some((node) => node.id === startTocId)) {
      return { ok: false, blocker: { reason: 'contents-changed' } };
    }
    cut = chapterRange(blocks, tocNodes, startTocId);
    const firstId = cut.blocks[0]?.id;
    const lastId = cut.blocks[cut.blocks.length - 1]?.id;
    if (firstId !== first.id || lastId !== last.id) {
      return { ok: false, blocker: { reason: 'contents-changed' } };
    }
  } else {
    // A run of chapters was published through orderRange, between the first
    // chapter's first block and the last chapter's last, so the order span
    // between the two stored ends is exactly what was published. So was a
    // pick by āyāt or by paragraphs: the share sheet cuts both from the
    // identified book's blocks in reading order (buildBundle.ts, rangeOfSpan,
    // and the sheet's paragraph mode), a run of order with nothing left out.
    cut = orderRange(blocks, first.order, last.order);
  }

  // Both ends in place is not enough. Paragraphs are added or dropped between
  // them when a page is fetched again or re-parsed, or a crawl fills a page
  // that was empty; and a contents re-read can move a sub-heading in or out of
  // the chapter (its parentId, FOUND_ISSUES 230), though it writes no blocks
  // (233). The record's count is the published file's own (statsFor, rewritten
  // after every update), and cards and marks never change a book's
  // paragraphs, so a different count is drift in the book and nothing else.
  if (cut.blocks.length !== record.blocks) {
    return { ok: false, blocker: { reason: 'contents-changed' } };
  }
  return { ok: true, range: { ...cut, label }, label };
}

/** A sealed file, and the record to store once its download has started. */
export interface SealedShare {
  bundle: ShareBundle;
  /** The key the file is sealed with: the record's own on an update. */
  key: Uint8Array;
  /** The file to download as `<id>.bin`: on an update, the same name as before. */
  bytes: Uint8Array;
  record: ShareRecord;
}

/** A range picked in the share sheet, as it was when the preview was built. */
export interface PickedRange {
  range: ShareRange;
  /** The row's label: the chapter's title, or the first and last joined by a dash. */
  label: string;
  by: ShareRecordRange['by'];
}

/**
 * The record a sealed file is stored under: everything from the file itself
 * (id, createdAt, revision, updatedAt, title, counts, size, its first and
 * last paragraph), the key it was sealed with, and how its range was chosen.
 * One function for a first publish and for both kinds of update, so a
 * "Publish as" record cannot keep the old span or count that the next
 * Settings Update would check against (the count check in rangeForRecord).
 */
export function recordFor(
  bundle: ShareBundle,
  bytes: Uint8Array,
  keyText: string,
  label: string,
  by: ShareRecordRange['by'],
): ShareRecord {
  const stats = statsFor(bundle);
  return {
    id: bundle.id,
    key: keyText,
    title: bundle.title,
    bookId: bundle.sourceBook.bookId,
    bookTitle: bundle.sourceBook.title,
    rangeLabel: label,
    createdAt: bundle.createdAt,
    bytes: bytes.length,
    blocks: stats.blocks,
    cards: stats.cards,
    marks: stats.marks,
    // The span as sealed, by block id, so an update rebuilds exactly what
    // was previewed and published (docs/plans/share-updates.md, D2).
    range: {
      firstBlockId: bundle.blocks[0].id,
      lastBlockId: bundle.blocks[bundle.blocks.length - 1].id,
      by,
    },
    revision: bundle.revision ?? 1,
    // Absent on a first publish, as before updates existed.
    ...(bundle.updatedAt !== undefined ? { updatedAt: bundle.updatedAt } : {}),
  };
}

/**
 * Build and seal a picked range: under a new id and a fresh key, or, given a
 * record, under that record's id and key as its next revision. The same file
 * the preview measures is the one downloaded, so this runs again whenever the
 * choice under "Publish as" changes.
 */
export async function sealPick(
  storage: StorageAdapter,
  bookId: string,
  pick: PickedRange,
  target: ShareRecord | null,
): Promise<SealedShare> {
  const bundle = await buildBundle(storage, {
    bookId,
    range: pick.range,
    ...(target
      ? { previous: { id: target.id, createdAt: target.createdAt, revision: target.revision ?? 1 } }
      : {}),
  });
  const key = target ? fromBase64Url(target.key) : generateShareKey();
  const bytes = await sealBundle(bundle, key);
  const keyText = target ? target.key : toBase64Url(key);
  return { bundle, key, bytes, record: recordFor(bundle, bytes, keyText, pick.label, pick.by) };
}

/**
 * The record "Publish as" offers first for a pick (docs/plans/share-updates.md,
 * D3): one of this book's records whose stored range is the pick exactly;
 * else, for a record from before ranges were stored, one whose label is the
 * pick's (only a preselection the owner sees and can change, Q4); else none,
 * a new link.
 *
 * "Exactly" includes how the range was chosen (`by`), not only its two ends:
 * the same paragraphs reached through other chapters are another pick, and
 * an update keeps the `by` it is published with. After a contents re-read
 * renumbers TOC ids (FOUND_ISSUES 230), an identical span no longer matches
 * its record's stored `by`, so this falls back to "A new link" and the owner
 * picks the record by hand, which is the safe direction to be wrong in.
 *
 * Records come as listShareRecords gives them, newest first publication
 * first (createdAt; an update does not move a record, Q15), so of two
 * matches the one first published more recently wins.
 */
export function preselect(records: ShareRecord[], bookId: string, pick: PickedRange): ShareRecord | null {
  const first = pick.range.blocks[0]?.id;
  const last = pick.range.blocks[pick.range.blocks.length - 1]?.id;
  const sameBy = (by: ShareRecordRange['by']) => JSON.stringify(by) === JSON.stringify(pick.by);
  const ofBook = records.filter((record) => record.bookId === bookId);
  return (
    ofBook.find(
      (record) =>
        record.range !== undefined &&
        record.range.firstBlockId === first &&
        record.range.lastBlockId === last &&
        sameBy(record.range.by),
    ) ??
    ofBook.find((record) => record.range === undefined && record.rangeLabel === pick.label) ??
    null
  );
}

/**
 * How many paragraphs the record's published file has that the pick leaves
 * out: what anyone holding the link loses with this update. Null when that
 * cannot be counted: a record from before ranges were stored, or one whose
 * span can no longer be cut as it was published (the same checks as
 * Settings' Update).
 */
export async function droppedBy(storage: StorageAdapter, record: ShareRecord, pick: PickedRange): Promise<number | null> {
  const found = await rangeForRecord(storage, record);
  if (!found.ok) return null;
  const kept = new Set(pick.range.blocks.map((block) => block.id));
  return found.range.blocks.filter((block) => !kept.has(block.id)).length;
}

/** Rebuild the record's span, sealed under its own id and key. */
export async function rebuild(
  storage: StorageAdapter,
  record: ShareRecord,
): Promise<{ ok: true; rebuilt: SealedShare } | { ok: false; blocker: UpdateBlocker }> {
  const found = await rangeForRecord(storage, record);
  if (!found.ok) return found;
  // rangeForRecord found it, so the record has a range; checked again only
  // for the type.
  if (!record.range) return { ok: false, blocker: { reason: 'no-range' } };
  const rebuilt = await sealPick(storage, record.bookId, { range: found.range, label: found.label, by: record.range.by }, record);
  return { ok: true, rebuilt };
}
