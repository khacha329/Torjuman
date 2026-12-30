import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import { ensureEntities } from '../quran/entityService';
import { asMatcherReads } from '../retrieval/matnLinking';
import { quotesItsMatn } from '../retrieval/matnChoices';
import { textIdentity } from '../retrieval/matnMatches';
import { MATCHER_VERSION } from '../retrieval/matnSharh';
import type { MatnSharhLink, ShareReader } from '../types';
import { PAIR_VERSION, type PairBundle, type SharedBook } from './pairBundle';
import { sealHadith } from './sealHadith';
import { generateShareId } from './shareLink';

// Assembling a matn and its sharḥ for one link, out of the owner's library.
// Apart from pairBundle.ts, which a student's app needs and this it does not.

const OUT_OF_DATE = 'A book has changed since the two were matched. Open the matn’s Sharh page, then try again.';

export interface BuildPairOptions {
  link: MatnSharhLink;
  /** The key, profile and glossary a student's taps use; null to publish the books alone. */
  reader: ShareReader | null;
  /** The share this updates: it keeps that id and first date. */
  previous?: { id: string; createdAt: number; revision: number };
}

/**
 * Reads both books out of storage. The caller brings the link up to date first
 * (`refreshLink`): matches made from other texts, or by another matcher, are
 * refused here, since a student's app could neither tell nor put it right.
 */
export async function buildPair(storage: StorageAdapter, { link, reader, previous }: BuildPairOptions): Promise<PairBundle> {
  if (link.result.kind !== 'matched') throw new Error('These two books are not matched.');
  // A student's app of an older version would show its passages as numbered notes.
  if (quotesItsMatn(link.result)) throw new Error('A sharh that quotes its matn cannot be shared with students yet.');

  // 0 too: a restore's row, whose choices no rebuild has judged yet.
  if (link.matchedFrom.matcher !== MATCHER_VERSION) throw new Error(OUT_OF_DATE);

  const books = await storage.listBooks();
  const read = async (shamelaId: number, matchedFrom: string): Promise<SharedBook> => {
    const book = books.find((other) => other.shamelaId === shamelaId);
    if (!book) throw new Error('Both books must be in the library.');
    if (book.importStatus !== 'complete') throw new Error('Both books must be fully imported.');
    // Detected first where they are missing or out of date, as opening the book
    // does. A shared view never detects, and it is by these that an āyah is
    // known and kept from the translation.
    const entities = await ensureEntities(storage, book);
    const [blocks, pageMeta, tocNodes] = await Promise.all([
      storage.listBlocks(book.id),
      storage.listPageMeta(book.id),
      storage.listTocNodes(book.id),
    ]);
    // Of the very rows that are sealed, not of a second read.
    if (textIdentity(asMatcherReads(book.id, blocks, pageMeta)) !== matchedFrom) throw new Error(OUT_OF_DATE);
    const { id: bookId, title, author, publisher } = book;
    const hadith = await sealHadith(storage, book, blocks, entities);
    return { sourceBook: { bookId, shamelaId, title, author, publisher }, blocks, pageMeta, tocNodes, entities, hadith };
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
    // No web search by a student's taps, whatever the owner's profile allows.
    ...(reader ? { reader: { ...reader, profile: { ...reader.profile, allowExternalLookup: false } } } : {}),
  };
}
