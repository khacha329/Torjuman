import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import { refreshLink } from '../retrieval/matnLinking';
import { summarise } from '../retrieval/matnMatches';
import type { ShareReader, ShareRecord } from '../types';
import { buildPair } from './buildPair';
import { fromBase64Url, generateShareKey, sealPair, toBase64Url } from './crypto';

// Sealing a matn and its sharḥ for the owner's students, new or updated
// (docs/plans/share-matn-sharh.md, PR 5). Through the proxy only: Withdraw then
// deletes the one published copy, while git would keep every version.
//
// One link per pair. Published again, the same link is updated: a second link
// to the same two books would leave the first one out of date with no sign of it.

export type PairIds = NonNullable<ShareRecord['pair']>;

export interface SealedPair {
  /** The file, for the proxy. */
  bytes: Uint8Array;
  /** To store once the proxy has the file. It says that a Gemini key is inside, never which. */
  record: ShareRecord;
  /** Notes a student sees marked "Place not certain". */
  unsure: number;
}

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
  if (!linked) throw new Error('These two books are no longer linked. Link them again on the matn’s Sharh page.');

  const link = await refreshLink(storage, linked, matn, sharh, signal);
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
