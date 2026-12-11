import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import type { Block, ShareRecord, ShareRecordRange, TocNode } from '../types';
import { statsFor, type ShareBundle } from './bundle';
import { buildBundle, chapterRange, orderRange, type ShareRange } from './buildBundle';
import { fromBase64Url, sealBundle } from './crypto';

// Updating a share: a new body under the same link.
//
// ---------------------------------------------------------------------------
// Same id, same key, same span
//
// The link carries the id and the key, so an update keeps both: the bundle is
// rebuilt with the record as `previous` (same id and createdAt, the next
// revision) and sealed with the record's own key. sealBundle draws a fresh IV
// on every call, so a second body under one key is sound (crypto.ts).
//
// What is rebuilt is the span the record stored (docs/plans/share-updates.md,
// D2 and the owner's answer to Q3): exactly the paragraphs the owner previewed
// and published, or nothing. The record keeps the span's first and last block
// ids and how it was chosen, and the span is cut again the way the publish cut
// it: a single chapter from its heading (chapterRange, the TOC subtree), a run
// of chapters as the order span between the stored ends (orderRange). The cut
// is accepted only if its first id, its last id and its paragraph count all
// equal what was published; otherwise the update is refused with directions,
// since a contents re-read or a repair can move paragraphs without anyone
// noticing. Changing the range is the share sheet's job.
//
// Nothing here writes: the caller downloads the file and then stores the
// record `rebuild` returns, as a first publish does.
// ---------------------------------------------------------------------------

/** Why a record cannot be updated from Settings, with what to do instead. */
export type UpdateBlocker =
  | { reason: 'no-range' }
  | { reason: 'book-gone' }
  | { reason: 'blocks-gone' }
  | { reason: 'contents-changed' }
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
    const found = await ends(storage, record);
    return 'blocker' in found ? found.blocker : null;
  } catch (cause) {
    return { reason: 'check-failed', message: messageWithoutKey(cause, record) };
  }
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
    // between the two stored ends is exactly what was published.
    cut = orderRange(blocks, first.order, last.order);
  }

  // Both ends in place is not enough: between them a sub-heading can have
  // moved in or out of the chapter (its parentId changed) or paragraphs been
  // added or dropped, when the contents were read again (FOUND_ISSUES 230 and
  // 233 are how). The record's count is the published file's own (statsFor,
  // rewritten after every update), and a book's paragraphs change only when
  // the book is re-read or repaired, never through cards or marks, so a
  // different count is real drift and nothing else.
  if (cut.blocks.length !== record.blocks) {
    return { ok: false, blocker: { reason: 'contents-changed' } };
  }
  return { ok: true, range: { ...cut, label }, label };
}

export interface Rebuilt {
  bundle: ShareBundle;
  /** The file to download as `<id>.bin`: the same name as before. */
  bytes: Uint8Array;
  /** The record to store once the download has been started. */
  record: ShareRecord;
}

/**
 * The record after an update: the same id, key, createdAt and range; the
 * next revision and its time; the counts, size, title and label of the new
 * file.
 */
export function recordAfter(record: ShareRecord, bundle: ShareBundle, bytes: Uint8Array, label: string): ShareRecord {
  const stats = statsFor(bundle);
  return {
    ...record,
    title: bundle.title,
    bookTitle: bundle.sourceBook.title,
    rangeLabel: label,
    bytes: bytes.length,
    blocks: stats.blocks,
    cards: stats.cards,
    marks: stats.marks,
    updatedAt: bundle.updatedAt,
    revision: bundle.revision,
  };
}

/** Rebuild the record's span, sealed under its own id and key. */
export async function rebuild(
  storage: StorageAdapter,
  record: ShareRecord,
): Promise<{ ok: true; rebuilt: Rebuilt } | { ok: false; blocker: UpdateBlocker }> {
  const found = await rangeForRecord(storage, record);
  if (!found.ok) return found;

  const bundle = await buildBundle(storage, {
    bookId: record.bookId,
    range: found.range,
    previous: { id: record.id, createdAt: record.createdAt, revision: record.revision ?? 1 },
  });
  const bytes = await sealBundle(bundle, fromBase64Url(record.key));
  return { ok: true, rebuilt: { bundle, bytes, record: recordAfter(record, bundle, bytes, found.label) } };
}
