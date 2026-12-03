import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import type { HadithJsonEntry, TranslatedSegment } from '../types';
import { delay } from '../lib/delay';
import { composeEnglish, findLocalHadith, HADITH_JSON_COLLECTIONS, hadithResourceFor } from './hadithJson';
import { containsShortQuote, foldEntry, shortQuotePhrase } from './hadithShortQuote';
import { loadHadithIndexes, searchHadithText } from './hadithTextIndex';

// The whole ḥadīth's Arabic behind "Show the full ḥadīth" (FOUND_ISSUES 128;
// the owner's answer 1c of 2026-12-03, DECISIONS "Fix batch 3", 128).
//
// A part of a ḥadīth keeps the whole ḥadīth's verified English on the segment
// (`wholeHadith`), and until now only that English was shown under the
// toggle. The owner asked for the Arabic as well, read from the imported
// collection when the toggle opens, never stored on the card (it would about
// double what each part adds to a card, chain included, and a shared chapter
// would carry it too), and silently left out when the collection is not
// imported.
//
// The card does not keep which entry the English came from (FOUND_ISSUES
// 160), so the entry is found again, by the routes that found it, and taken
// only when its English, as the card composes it (`composeEnglish`), is
// exactly the English the card stored: an entry with other English is never
// shown under this one. Every route that sets `wholeHadith` from the
// imported collection stores `composeEnglish` of its entry, and the excerpts
// (`hadithExcerpt`) rely on the same equality. It does not tell apart two
// entries of one collection with the same English (a repetition with
// another chain); the search's first is shown, under a heading that names
// no number.
//
// The routes: first
//   1. the segment's reference, where it is `collection:number` (Riyāḍ and
//      the Forty, whose numbers are citable, and parts made on device):
//      `findLocalHadith`, as the Vowels control reads it;
// then, by the part's length, one of
//   2. the text search, for a part of six words or more;
//   3. a short quotation (three to five words, the short-quotation routes'
//      parts): the collection the part's note names, read whole, as the card
//      path's short-quotation search reads it, for the entry that holds the
//      words. The text search refuses under six words (review of this
//      change: those parts were otherwise never given the Arabic). Nothing
//      is memoised: each open of such a part reads the collection again
//      (Bukhārī's in 16 reads of 500 rows), as making the card did.

/** Rows per `getQulEntries` in the whole-collection read, as the short-quotation search reads them. */
const READ_BATCH = 500;

/**
 * The imported entry's Arabic for a part's `wholeHadith`, or null: the
 * English is not the imported collection's, the collection is not imported,
 * or no entry found has exactly that English. Reads what is on this device
 * (a collection imported before text indexes existed has its index built
 * the first time, as every text search does).
 */
export async function wholeHadithArabic(
  storage: StorageAdapter,
  segment: Pick<TranslatedSegment, 'arabic' | 'wholeHadith' | 'reference' | 'partOf'>,
): Promise<string | null> {
  const whole = segment.wholeHadith;
  if (!whole || whole.source !== 'hadith-json' || whole.english.trim() === '') return null;
  if (segment.arabic.trim() === '') return null;
  const wanted = whole.english.trim();
  const matches = (entry: Pick<HadithJsonEntry, 'narrator' | 'text' | 'arabic'> | undefined) =>
    entry !== undefined && entry.arabic.trim() !== '' && composeEnglish(entry).trim() === wanted;

  // 1. The reference, where it names an entry.
  const reference = segment.reference?.trim() ?? '';
  if (/^[a-z0-9]+:\d+$/.test(reference)) {
    const local = await findLocalHadith(storage, reference, segment.arabic);
    if (local && matches(local.entry)) return local.entry.arabic;
  }

  const imported = (await storage.listQulResources()).filter(
    (resource) => resource.kind === 'hadith-json' && resource.collection,
  );
  if (imported.length === 0) return null;

  // 3. A short quotation: the text search below refuses it.
  const phrase = shortQuotePhrase(segment.arabic);
  if (!('refused' in phrase)) {
    const named = HADITH_JSON_COLLECTIONS.filter((collection) => segment.partOf?.includes(collection.displayName))
      .sort((a, b) => b.displayName.length - a.displayName.length)[0];
    // The newest import of the collection, as every reader of an import takes
    // it (sunnah-dump plan step 2): a tab killed during a replacement can
    // leave the old one beside it.
    const resource = named ? hadithResourceFor(imported, named.slug) : undefined;
    if (!resource) return null;
    for (let from = 1; from <= resource.entryCount; from += READ_BATCH) {
      if (from > 1) await delay(0);
      const keys: string[] = [];
      for (let n = from; n < from + READ_BATCH && n <= resource.entryCount; n++) keys.push(`${resource.collection}:${n}`);
      for (const row of await storage.getQulEntries(resource.id, keys)) {
        if (row.value.t !== 'hadith-json') continue;
        if (matches(row.value) && containsShortQuote(foldEntry(row.value.arabic), phrase.words)) return row.value.arabic;
      }
    }
    return null;
  }

  // 2. The text search.
  const loaded = await loadHadithIndexes(storage, imported.map((resource) => resource.collection as string));
  if (loaded.length === 0) return null;
  const result = await searchHadithText(storage, loaded, segment.arabic, { mode: 'segment' });
  for (const candidate of result.candidates) {
    const entry = result.entries.get(`${candidate.collection}:${candidate.number}`);
    if (matches(entry)) return entry!.arabic;
  }
  return null;
}
