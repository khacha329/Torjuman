import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import { readBook } from '../retrieval/matnLinking';
import { textIdentity } from '../retrieval/matnMatches';
import type { MatnSharhLink, ShareReader } from '../types';
import { PAIR_VERSION, type PairBundle, type SharedBook } from './pairBundle';
import { generateShareId } from './shareLink';

// Assembling a matn and its sharḥ for one link, out of the owner's library.
// Apart from pairBundle.ts, which a student's app needs and this it does not.

export interface BuildPairOptions {
  link: MatnSharhLink;
  /** The key, profile and glossary a student's taps use; null to publish the books alone. */
  reader: ShareReader | null;
  /** The share this updates: it keeps that id and first date. */
  previous?: { id: string; createdAt: number; revision: number };
}

/**
 * Reads both books out of storage. The caller brings the link up to date first
 * (`refreshLink`): matches made from other texts are refused here, since a
 * student's app could neither tell nor put it right.
 */
export async function buildPair(storage: StorageAdapter, { link, reader, previous }: BuildPairOptions): Promise<PairBundle> {
  if (link.result.kind !== 'matched') throw new Error('These two books are not matched.');

  const books = await storage.listBooks();
  const read = async (shamelaId: number, matchedFrom: string): Promise<SharedBook> => {
    const book = books.find((other) => other.shamelaId === shamelaId);
    if (!book) throw new Error('Both books must be in the library.');
    if (book.importStatus !== 'complete') throw new Error('Both books must be fully imported.');
    if (textIdentity(await readBook(storage, book)) !== matchedFrom) {
      throw new Error('A book has changed since the two were matched. Open the matn’s Sharh page, then try again.');
    }
    const [blocks, pageMeta, tocNodes, entities] = await Promise.all([
      storage.listBlocks(book.id),
      storage.listPageMeta(book.id),
      storage.listTocNodes(book.id),
      storage.listEntities(book.id),
    ]);
    const { id: bookId, title, author, publisher } = book;
    return { sourceBook: { bookId, shamelaId, title, author, publisher }, blocks, pageMeta, tocNodes, entities };
  };
  const [matn, sharh] = await Promise.all([
    read(link.matnShamelaId, link.matchedFrom.matn),
    read(link.sharhShamelaId, link.matchedFrom.sharh),
  ]);

  const now = Date.now();
  return {
    version: PAIR_VERSION,
    id: previous?.id ?? generateShareId(),
    title: matn.sourceBook.title,
    createdAt: previous?.createdAt ?? now,
    ...(previous ? { updatedAt: now } : {}),
    revision: (previous?.revision ?? 0) + 1,
    matn,
    sharh,
    link,
    // A student's taps ask Gemini and nothing else, whatever the owner's profile allows.
    ...(reader ? { reader: { ...reader, profile: { ...reader.profile, allowExternalLookup: false } } } : {}),
  };
}
