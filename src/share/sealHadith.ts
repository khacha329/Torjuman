import type { Block, Book, Entity, HadithJsonEntry } from '../types';
import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import { entityText } from '../quran/entityService';
import { hadithQueryFor, hadithScopeFor } from '../quran/hadithScope';
import { identifyHadith, type EnrichDeps } from '../retrieval/enrich';
import { loadHadithIndexes } from '../retrieval/hadithTextIndex';
import { localHadith, type LocalHadithAnswer } from '../retrieval/HadithSource';
import { sealedWords, type FoundHadith, type SealedHadith, type SealedMatch, type SealedQuotation } from '../retrieval/sealedHadith';

// Asking the owner's own collections about every quotation in a book, for the
// file of a shared matn and sharḥ (retrieval/sealedHadith.ts says why).

/** What the books put round a quotation. The marks of an āyah, ﴿﴾, are not among them. */
const QUOTED = [/«([^«»]+)»/g, /"([^"]+)"/g, /“([^“”]+)”/g, /\(\(([^()]+)\)\)/g, /\(([^()]+)\)/g];

/** Every stretch of a book that may be a ḥadīth: what the app marked as one, and what stands in quotation marks. */
export function quotationsIn(blocks: Block[], entities: Entity[]): string[] {
  return [
    ...entities.filter((entity) => entity.type === 'hadith').map((entity) => entityText(entity, blocks)),
    ...blocks.flatMap((block) => QUOTED.flatMap((mark) => [...block.text.matchAll(mark)].map((found) => found[1]))),
  ];
}

/** A number no collection has: the citation then says only which collection to search first. */
const NO_NUMBER = 999_999;

export async function sealHadith(storage: StorageAdapter, book: Book, blocks: Block[], entities: Entity[]): Promise<SealedHadith> {
  const deps: EnrichDeps = {
    // No service is asked, and nothing cached from one is sealed: only the
    // imported collections answer.
    storage: Object.assign(Object.create(storage) as StorageAdapter, { getHadith: async () => undefined }),
    http: { get: () => Promise.reject(new Error('No service is asked for a shared ḥadīth.')) } as unknown as EnrichDeps['http'],
    quran: {} as EnrichDeps['quran'],
    sunnahApiKey: '',
    hadithScope: hadithScopeFor(book),
  };
  const collections = [
    ...new Set((await storage.listQulResources()).flatMap((row) => (row.kind === 'hadith-json' && row.collection ? [row.collection] : []))),
  ];
  // A search leaves out a collection whose index does not load, and without it
  // an uncertain ḥadīth can look certain.
  const failed: string[] = [];
  await loadHadithIndexes(storage, collections, undefined, (collection) => void failed.push(collection));
  if (failed.length > 0) {
    throw new Error(`The imported ḥadīth could not all be read (${failed.join(', ')}). Import them again in Settings, then try again.`);
  }

  const sealed: SealedHadith = { entries: [], quotations: [], unsure: [], marks: {} };
  const kept = new Set<string>();
  const keep = (collection: string, entry: HadithJsonEntry) => {
    const place = `${collection}:${entry.number}`;
    if (!kept.has(place)) sealed.entries.push({ collection, entry });
    kept.add(place);
  };
  const matchOf = (found: FoundHadith | null): SealedMatch | null => {
    if (!found) return null;
    keep(found.collection, found.entry);
    return { collection: found.collection, number: found.entry.number, part: found.part };
  };

  const asked = new Set<string>();
  for (const arabic of collections.length > 0 ? quotationsIn(blocks, entities) : []) {
    const words = sealedWords(arabic);
    if (words === '' || asked.has(words)) continue;
    asked.add(words);
    const match = matchOf(await identifyHadith(arabic, undefined, deps));
    if (!match) {
      if (words.split(' ').length >= 3) sealed.unsure.push(words);
      continue;
    }
    const cited: NonNullable<SealedQuotation['cited']> = {};
    for (const collection of collections) {
      const when = matchOf(await identifyHadith(arabic, `${collection}:${NO_NUMBER}`, deps));
      if (when?.collection !== match.collection || when.number !== match.number || when.part !== match.part) cited[collection] = when;
    }
    sealed.quotations.push({ words, match, ...(Object.keys(cited).length > 0 ? { cited } : {}) });
  }

  for (const entity of entities) {
    if (entity.type !== 'hadith') continue;
    const answer = await localHadith(storage, hadithQueryFor(entity, book, entityText(entity, blocks)));
    // With candidates to choose from, it was not identified with confidence.
    const uncertain = answer.text?.status === 'matched' && answer.text.choices !== undefined;
    const { local, text }: LocalHadithAnswer = uncertain ? { local: null } : answer;
    if (local) keep(local.collection, local.entry);
    sealed.marks[entity.id] = {
      ...(local ? { match: { collection: local.collection, number: local.entry.number } } : {}),
      ...(text ? { text } : {}),
    };
  }
  return sealed;
}
