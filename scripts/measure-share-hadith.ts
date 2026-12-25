// What a student of a shared matn and sharḥ is shown for the ḥadīth it quotes,
// beside what the owner is shown (docs/plans/share-matn-sharh.md, PR 6), on the
// two real pairs. PR 6's rule: never a different ḥadīth.
//
//   npm run measure:share-hadith -- <folder of the hadith-json files>
//
// Owner's PC only: the books are in local-data/matn-sharh/books, which is
// gitignored. Prints counts and entry numbers, no text of the books. Exits 1
// when a student would see another ḥadīth than the owner.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { loadTurath } from './referenceWorks';
import type { HadithTextIndex } from '../src/retrieval/hadithText';
import type { Book, Entity, HadithJsonEntry, QulEntry, QulResource } from '../src/types';
import type { StorageAdapter } from '../src/platform/storage/StorageAdapter';
const { readHadithJson } = await import('../src/retrieval/hadithJson');
const { writeHadithIndex } = await import('../src/retrieval/hadithTextIndex');
const { detectEntities, hadithCollectionFor } = await import('../src/quran/detectEntities');
const { buildQuranIndex } = await import('../src/quran/quranIndex');
const { detectInlineHadith, inlineHadithScope, inlineReference } = await import('../src/quran/inlineHadith');
const { buildHadithIndex, sameFamily } = await import('../src/retrieval/hadithText');
const { identifyHadith } = await import('../src/retrieval/enrich');
const { quotationsIn, sealHadith } = await import('../src/share/sealHadith');
const { parseHadithReferences } = await import('../src/retrieval/sunnah');
const { sealedHadithLookup, sealedWords } = await import('../src/retrieval/sealedHadith');

const folder = process.argv[2] ?? 'hadith-json';
const rows = new Map<string, QulEntry>();
const resources: QulResource[] = [];
const storage = {
  listQulResources: async () => resources,
  putQulEntries: async (list: QulEntry[]) => void list.forEach((row) => rows.set(row.id, row)),
  getQulEntry: async (id: string, key: string) => rows.get(`${id}|${key}`),
  getQulEntries: async (id: string, keys: string[]) => keys.flatMap((key) => rows.get(`${id}|${key}`) ?? []),
  getHadith: async () => undefined,
  putHadith: async () => undefined,
} as unknown as StorageAdapter;
const values = new Map<string, Map<number, HadithJsonEntry>>();
const indexes: HadithTextIndex[] = [];
let different = 0;
for (const name of readdirSync(folder).filter((name) => name.endsWith('.json'))) {
  let reading;
  try { reading = readHadithJson(JSON.parse(readFileSync(join(folder, name), 'utf8')), name); } catch (error) { console.log(name, 'not read:', (error as Error).message.slice(0, 80)); continue; }
  const slug = reading.collection.slug;
  await storage.putQulEntries(reading.entries.map((entry) => ({ id: `${slug}|${entry.key}`, resourceId: slug, key: entry.key, value: entry.value })) as QulEntry[]);
  const list = reading.entries.map((entry) => entry.value);
  await writeHadithIndex(storage, slug, slug, list);
  resources.push({ id: slug, kind: 'hadith-json', name: slug, fileName: name, byteSize: 0, entryCount: list.length, format: 'json', importedAt: 1, collection: slug } as QulResource);
  values.set(slug, new Map(list.map((value) => [value.number, value])));
  indexes.push(await buildHadithIndex(slug, list));
}
console.log('collections:', resources.map((r) => `${r.collection} ${r.entryCount}`).join(', '));
const quran = buildQuranIndex(JSON.parse(readFileSync('public/quran/uthmani.json', 'utf8')));
const titles = new Map<number, any>(existsSync('public/catalog.json') ? JSON.parse(readFileSync('public/catalog.json', 'utf8')).entries.map((e: any) => [e.shamelaId, e]) : []);

const FORMULA = 'قال رسول الله صلى الله عليه وسلم: ';
for (const id of [11126, 11257, 30850, 9923]) {
  const loaded = loadTurath(id, titles.get(id)?.title ?? String(id), titles.get(id)?.category ?? '', 'matn-sharh/books');
  const { blocks } = loaded;
  const book = loaded.book as Book;
  const detected = detectEntities(book.id, blocks, { quran, hadithCollection: hadithCollectionFor(book.title) });
  const scope = inlineHadithScope(null, new Set(values.keys()));
  const ordered = scope.map((slug) => indexes.find((i) => i.collection === slug)!);
  const inline = detectInlineHadith(book.id, blocks, detected, ordered, (c, n) => values.get(c)?.get(n)?.arabic, (c, n) => inlineReference(c, values.get(c)!.get(n)!, 'position'));
  const entities: Entity[] = [...detected, ...inline];
  const started = performance.now();
  const sealed = await sealHadith(storage, book, blocks, entities);
  const ms = performance.now() - started;
  const lookup = sealedHadithLookup(sealed);
  const quotes = [...new Set(quotationsIn(blocks, entities))].filter((q) => sealedWords(q).split(' ').length >= 3);
  console.log(`\n${id}: ${blocks.length} blocks, ${inline.length} marks (${inline.filter((e) => e.reference).length} named), ${quotes.length} quotations, ${sealed.quotations.length} sealed (${sealed.quotations.filter((one) => one.match.part).length} parts, ${sealed.quotations.filter((one) => one.cited).length} with an answer of their own under a citation), ${Math.round(ms)} ms, ${Math.round(gzipSync(JSON.stringify(sealed)).length / 1024)} KB gz`);
  const deps = { storage, http: {} as never, quran: {} as never, sunnahApiKey: '', hadithScope: null };
  const counts: Record<string, Record<string, number>> = {};
  const words = (q: string) => q.trim().split(/\s+/);
  /** The quotation as the book has it, with words either side. */
  const around = (quote: string, before: number, after: number) => {
    const block = blocks.find((one) => one.text.includes(quote));
    if (!block) return quote;
    const at = block.text.indexOf(quote);
    const lead = words(block.text.slice(0, at)).filter(Boolean);
    const rest = words(block.text.slice(at + quote.length)).filter(Boolean);
    return [...(before ? lead.slice(-before) : []), quote, ...rest.slice(0, after)].join(' ');
  };
  const variants: Record<string, (q: string) => [string, string?]> = {
    same: (q) => [q],
    formula: (q) => [FORMULA + q],
    marks: (q) => [`«${q}».`],
    'first half': (q) => [words(q).slice(0, Math.ceil(words(q).length / 2)).join(' ')],
    'last half': (q) => [words(q).slice(Math.ceil(words(q).length / 2)).join(' ')],
    'minus one': (q) => [words(q).slice(1).join(' ')],
    'cites bukhari 1': (q) => [q, 'Bukhari 1'],
    'cites muslim 2000': (q) => [q, 'Muslim 2000'],
    'cites tirmidhi 2616': (q) => [q, 'Tirmidhi 2616'],
    'cites abudawud 100': (q) => [q, 'Abu Dawud 100'],
    'cites two': (q) => [q, 'Bukhari 1; Muslim 1907'],
    '4 words before': (q) => [around(q, 4, 0)],
    '10 words before': (q) => [around(q, 10, 0)],
    '3 words after': (q) => [around(q, 0, 3)],
    'minus last two': (q) => [words(q).slice(0, -2).join(' ')],
    'before, citing muslim': (q) => [around(q, 5, 0), 'Muslim 2000'],
    'cites ahmad 5': (q) => [q, 'Ahmad 5'],
  };
  for (const [name, vary] of Object.entries(variants)) {
    const tally: Record<string, number> = (counts[name] = {});
    for (const quote of quotes) {
      const [text, reference] = vary(quote);
      const owner = await identifyHadith(text, reference, deps);
      const student = lookup(text, [...new Set((reference ? parseHadithReferences(reference) : []).map((ref) => ref.collection))]);
      const same: string | null | undefined | false = owner && student && ((owner.collection === student.collection && owner.entry.number === student.entry.number) ? 'same' : sameFamily(owner.entry.arabic, student.entry.arabic) ? 'same family' : 'DIFFERENT');
      const key = same || (owner ? 'owner only' : student ? 'STUDENT ONLY' : 'neither');
      tally[key] = (tally[key] ?? 0) + 1;
      if (key === 'same' && owner!.part !== student!.part) tally['part/whole differs'] = (tally['part/whole differs'] ?? 0) + 1;
      if (key === 'DIFFERENT') different++;
      if (key === 'DIFFERENT' || key === 'STUDENT ONLY') console.log('   ', name, key, owner && `${owner.collection} ${owner.entry.number}`, `${student!.collection} ${student!.entry.number}`, `${words(text).length} words`);
    }
    console.log(`  ${name}: ${JSON.stringify(tally)}`);
  }
}

if (different > 0) {
  console.error(`\n${different} times a student would see another ḥadīth than the owner.`);
  process.exit(1);
}
