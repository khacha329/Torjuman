import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import type { TranslatedSegment } from '../types';
import { composeEnglish } from './hadithJson';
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
// 160), so the entry is found again from the part's Arabic by the same text
// search, and it is taken only when its English, as the card composes it
// (`composeEnglish`), is exactly the English the card stored. That equality
// is the proof that this is the ḥadīth whose English the toggle shows: the
// search here has no tiers or hints, so where one ḥadīth is in several
// collections it may rank another copy first (the review of 160), and a
// copy whose English differs is never shown under this English.

/**
 * The imported entry's Arabic for a part's `wholeHadith`, or null: the
 * English is not the imported collection's, no imported entry the search
 * finds for the part's words has exactly that English, or the collection is
 * not imported. Reads only what is on this device.
 */
export async function wholeHadithArabic(
  storage: StorageAdapter,
  segment: Pick<TranslatedSegment, 'arabic' | 'wholeHadith'>,
): Promise<string | null> {
  const whole = segment.wholeHadith;
  if (!whole || whole.source !== 'hadith-json' || whole.english.trim() === '') return null;
  if (segment.arabic.trim() === '') return null;
  const collections = (await storage.listQulResources())
    .filter((resource) => resource.kind === 'hadith-json' && resource.collection)
    .map((resource) => resource.collection as string);
  if (collections.length === 0) return null;
  const loaded = await loadHadithIndexes(storage, collections);
  if (loaded.length === 0) return null;
  const result = await searchHadithText(storage, loaded, segment.arabic, { mode: 'segment' });
  const wanted = whole.english.trim();
  for (const candidate of result.candidates) {
    const entry = result.entries.get(`${candidate.collection}:${candidate.number}`);
    if (!entry || entry.arabic.trim() === '') continue;
    if (composeEnglish(entry).trim() === wanted) return entry.arabic;
  }
  return null;
}
