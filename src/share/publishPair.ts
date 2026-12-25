import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import { refreshLink } from '../retrieval/matnLinking';
import { summarise } from '../retrieval/matnMatches';
import type { ShareReader, ShareRecord } from '../types';
import { buildPair } from './buildPair';
import { fromBase64Url, generateShareKey, sealPair, toBase64Url } from './crypto';
import { deleteShare, ProxyShareError, publishThroughProxy, putShare, type ProxyShareOptions } from './proxyShares';

// Sealing a matn and its sharḥ for the owner's students, new or updated
// (docs/plans/share-matn-sharh.md, PR 5). Through the proxy only: Withdraw then
// deletes the one published copy, while git would keep every version.
//
// One link per pair. Published again, the same link is updated: a second link
// to the same two books would leave the first one out of date with no sign of it.
//
// So, unlike a chapter's, a first publish is recorded before it is sent. The
// proxy can store a file whose answer is then lost, or the page can be closed
// meanwhile; with no record there would be a file online with a Gemini key in
// it, whose link nobody has and nobody can withdraw. The record is taken back
// only when the proxy says that it stored nothing. And one thing is sent at a
// time: a slow upload must not land on top of a newer one, or after a Withdraw.

export type PairIds = NonNullable<ShareRecord['pair']>;

export interface SealedPair {
  /** The file, for the proxy. */
  bytes: Uint8Array;
  /** What this device keeps of it. It says that a Gemini key is inside, never which. */
  record: ShareRecord;
  /** The record it was sealed to replace, or null for a new link. */
  before: ShareRecord | null;
  /** Notes a student sees marked "Place not certain". */
  unsure: number;
}

const UNLINKED = 'These two books are no longer linked. Link them again on the matn’s Sharh page.';

/** The record of the link this device published for the pair, or null. */
export async function recordOfPair(storage: StorageAdapter, pair: PairIds): Promise<ShareRecord | null> {
  const records = await storage.listShareRecords();
  return (
    records.find(
      (record) => record.pair?.matnShamelaId === pair.matnShamelaId && record.pair.sharhShamelaId === pair.sharhShamelaId,
    ) ?? null
  );
}

/** Both books as they are now, their matches brought up to date first. Every refusal is a sentence to show. */
export async function sealBooks(
  storage: StorageAdapter,
  pair: PairIds,
  reader: ShareReader,
  target: ShareRecord | null,
  signal: AbortSignal,
): Promise<SealedPair> {
  const [books, links] = await Promise.all([storage.listBooks(), storage.listMatnSharhLinks(pair.matnShamelaId)]);
  const matn = books.find((book) => book.shamelaId === pair.matnShamelaId);
  const sharh = books.find((book) => book.shamelaId === pair.sharhShamelaId);
  if (!matn || !sharh) throw new Error('Both books must be in the library.');
  if (matn.importStatus !== 'complete' || sharh.importStatus !== 'complete') throw new Error('Both books must be fully imported.');
  const linked = links.find((row) => row.active && row.sharhShamelaId === pair.sharhShamelaId);
  if (!linked) throw new Error(UNLINKED);

  const link = await refreshLink(storage, linked, matn, sharh, signal);
  if (!link.active) throw new Error(UNLINKED);
  const bundle = await buildPair(storage, {
    link,
    reader,
    ...(target ? { previous: { id: target.id, createdAt: target.createdAt, revision: target.revision ?? 1 } } : {}),
  });
  signal.throwIfAborted();
  const key = target ? fromBase64Url(target.key) : generateShareKey();
  const bytes = await sealPair(bundle, key);
  return {
    bytes,
    before: target,
    unsure: summarise(link, bundle.matn.blocks)?.unsure ?? 0,
    record: {
      id: bundle.id,
      key: target ? target.key : toBase64Url(key),
      title: bundle.title,
      bookId: matn.id,
      bookTitle: sharh.title,
      rangeLabel: '',
      createdAt: bundle.createdAt,
      bytes: bytes.length,
      blocks: bundle.matn.blocks.length + bundle.sharh.blocks.length,
      cards: 0,
      marks: 0,
      revision: bundle.revision,
      ...(bundle.updatedAt !== undefined ? { updatedAt: bundle.updatedAt } : {}),
      pair: { matnShamelaId: pair.matnShamelaId, sharhShamelaId: pair.sharhShamelaId },
      readerKey: true,
    },
  };
}

/** The link was published, updated or withdrawn since the file was sealed: it must be sealed again. */
export class PairChangedError extends Error {
  constructor() {
    super('This link changed meanwhile. The file was prepared again: publish it once more.');
    this.name = 'PairChangedError';
  }
}

let sending: Promise<unknown> = Promise.resolve();

/** Runs `job` once everything asked for before it is over, however it ended. */
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const mine = sending.then(job, job);
  sending = mine.catch(() => undefined);
  return mine;
}

/** Puts the sealed file on the proxy and returns its record as stored. */
export function publishPair(storage: StorageAdapter, sealed: SealedPair, options: ProxyShareOptions): Promise<ShareRecord> {
  return inTurn(async () => {
    const { record, before } = sealed;
    const now = await recordOfPair(storage, record.pair!);
    if (now?.id !== before?.id || now?.revision !== before?.revision) throw new PairChangedError();
    if (before) return publishThroughProxy(storage, sealed, true, options);

    const stored: ShareRecord = { ...record, host: 'proxy' };
    await storage.putShareRecord(stored);
    try {
      await putShare(record.id, sealed.bytes, options);
    } catch (cause) {
      // Not 'refused': it can be the answer to a second try, after a first that was stored.
      if (cause instanceof ProxyShareError && ['no-proxy', 'no-token', 'too-large', 'refused-token', 'not-set-up'].includes(cause.kind)) {
        await storage.deleteShareRecord(record.id);
        throw cause;
      }
      throw new Error(
        `${cause instanceof ProxyShareError ? cause.message : 'The proxy did not answer.'} The books may be online all the same, so their link is kept in Settings → Published chapters: publish again to use it, or withdraw it there.`,
      );
    }
    return stored;
  });
}

/** Deletes the published file, then this device's record of it. A failure keeps the record. */
export function withdrawPair(storage: StorageAdapter, record: ShareRecord, options: ProxyShareOptions): Promise<void> {
  return inTurn(async () => {
    await deleteShare(record.id, options);
    await storage.deleteShareRecord(record.id);
  });
}
