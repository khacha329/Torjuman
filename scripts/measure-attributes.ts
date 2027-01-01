// How often an attribute that a paragraph's verses prove is also what the
// paragraph speaks of, on a whole book (docs/plans/attributes.md, "Pass marks").
// It decided against a line of attributes under a paragraph in Reading mode, so
// the rule is kept here and not in the app. Measurement, not a check: it prints
// numbers and fails nothing.
//
//   npm run measure:attributes -- <shamela id> [cases] [seed]
//
// Needs the private file (`npm run attributes`) and the book's turath file in
// local-data/attributes/books/, both gitignored. The cases, with the text of
// the book, go to local-data/results/attributes/ and never into the repository:
// `<id>-cases.json` without what the line says, to be labelled first, and
// `<id>-answers.json` with it. What is printed is numbers.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Entity, QulEntry, QulResource } from '../src/types';
import type { StorageAdapter } from '../src/platform/storage/StorageAdapter';
import { loadTurath } from './referenceWorks';

const { buildQuranIndex } = await import('../src/quran/quranIndex');
const { detectEntities } = await import('../src/quran/detectEntities');
const { entityText, markableByBlock } = await import('../src/quran/entityService');
const { attributesFor, commitAttributes, inspectAttributes } = await import('../src/qul/attributes');
const { surahNumber } = await import('../src/shamela/quranRefs');

const DATA = join(process.cwd(), 'local-data', 'attributes');
const OUT = join(process.cwd(), 'local-data', 'results', 'attributes');
const id = Number(process.argv[2]);
const wanted = Number(process.argv[3] ?? 60);
const seed = Number(process.argv[4] ?? 1);

const quran = buildQuranIndex(JSON.parse(readFileSync('public/quran/uthmani.json', 'utf8')));
const rows = new Map<string, QulEntry>();
const resources: QulResource[] = [];
const storage = {
  async putQulEntries(entries: QulEntry[]) { for (const entry of entries) rows.set(entry.id, entry); },
  async putQulResource(resource: QulResource) { resources.push(resource); },
  async listQulResources() { return resources; },
  async getQulEntries(resource: string, keys: string[]) { return keys.flatMap((key) => rows.get(`${resource}|${key}`) ?? []); },
} as unknown as StorageAdapter;
const text = readFileSync(join(DATA, 'attributes.json'), 'utf8');
await commitAttributes(storage, inspectAttributes(text, 'attributes.json', text.length, quran));

/**
 * The attributes the verses of a paragraph prove, in the order it comes to
 * them, each with the first verse that proves it. A verse whose wording is in
 * more than one place of the muṣḥaf ('partial') is passed over.
 */
async function attributesOfVerses(verses: { entity: Entity; quoted: string }[]) {
  const found = new Map<string, { key: string; name: string; verse: Entity }>();
  for (const { entity, quoted } of verses) {
    if (entity.matchQuality !== 'exact') continue;
    for (const { card } of await attributesFor(storage, resources, entity.reference, quoted, quran)) {
      if (!found.has(card.key)) found.set(card.key, { key: card.key, name: card.name, verse: entity });
    }
  }
  return [...found.values()];
}

const { book, blocks, pages } = loadTurath(id, String(id), '', 'attributes/books');
const verses = detectEntities(book.id, blocks, { quran, hadithCollection: null }).filter((entity) => entity.type === 'quran');
const order = new Map(blocks.map((block, index) => [block.id, index]));
const between = (start: string, end: string) => blocks.slice(order.get(start)!, order.get(end)! + 1);

// ---------------------------------------------------- the printed reference

// «[البقرة: ٢٥٥]» right after the verse, in the same paragraph.
const western = (digits: string) => Number(digits.replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660)));
const PRINTED = /^[\s﴾}»)"”.،]*(?:\(\d+\)\s*)?[[(]\s*(?:سورة\s+)?([^\]):٠-٩\d]+?)\s*[:،]?\s*(?:الآية:?\s*)?([٠-٩\d]+)(?:\s*[-–،و]\s*([٠-٩\d]+))?\s*[\])]/;
const printed = { compared: 0, agree: 0, unread: 0 };
const disagree: { verse: string; printed: string; quoted: string; after: string }[] = [];

const shown: { blockId: string; attributes: { key: string; name: string; verse: string }[] }[] = [];
const byBlock = markableByBlock(verses, blocks);
let slowest = 0;
for (const block of blocks) {
  const ranges = byBlock.get(block.id) ?? [];
  if (ranges.length === 0) continue;
  const quoted = ranges.map(({ entity }) => ({ entity, quoted: entityText(entity, between(entity.startBlockId, entity.endBlockId)) }));
  const started = performance.now();
  const found = await attributesOfVerses(quoted);
  slowest = Math.max(slowest, performance.now() - started);
  if (found.length === 0) continue;
  shown.push({ blockId: block.id, attributes: found.map(({ key, name, verse }) => ({ key, name, verse: verse.reference })) });
  for (const entity of new Set(found.map(({ verse }) => verse))) {
    if (entity.endBlockId !== block.id) continue;
    const after = block.text.slice(entity.endOffset, entity.endOffset + 60);
    const match = PRINTED.exec(after);
    if (!match) continue;
    const surah = surahNumber(match[1]);
    if (!surah) {
      printed.unread++;
      continue;
    }
    printed.compared++;
    const [from, to] = [western(match[2]), western(match[3] ?? match[2])];
    const [first, last = first] = entity.reference.split('-').map((part) => part.split(':').map(Number));
    if (first[0] === surah && first[1] <= Math.max(from, to) && last[1] >= from) printed.agree++;
    else disagree.push({ verse: entity.reference, printed: match[0].trim(), quoted: quoted.find((entry) => entry.entity === entity)!.quoted, after });
  }
}

// ------------------------------------------------------- the random cases

// mulberry32, so a seed gives the same cases again.
let state = seed;
const random = () => {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
// A case is one attribute under one paragraph; no paragraph twice, so that one long passage does not decide the figure.
const pool = shown.flatMap(({ blockId, attributes }) => attributes.map((attribute) => ({ blockId, ...attribute })));
for (let i = pool.length - 1; i > 0; i--) {
  const j = Math.floor(random() * (i + 1));
  [pool[i], pool[j]] = [pool[j], pool[i]];
}
const seen = new Set<string>();
const cases = pool.filter(({ blockId }) => !seen.has(blockId) && seen.add(blockId)).slice(0, wanted);
const texts = cases.map(({ blockId, verse }, number) => {
  const at = order.get(blockId)!;
  const page = [...pages.values()].find((entry) => entry.id === blocks[at].pageId);
  return {
    number: number + 1, blockId, volume: page?.volume ?? null, page: page?.printPage ?? null, verse,
    before: blocks.slice(Math.max(0, at - 2), at).map((block) => block.text), paragraph: blocks[at].text, next: blocks[at + 1]?.text ?? '',
  };
});
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, `${id}-cases.json`), JSON.stringify(texts, null, 1));
writeFileSync(join(OUT, `${id}-answers.json`), JSON.stringify(cases.map(({ blockId, key, name }, number) => ({ number: number + 1, blockId, key, name })), null, 1));
writeFileSync(join(OUT, `${id}-disagree.json`), JSON.stringify(disagree, null, 1));

const counts = [1, 2, 3].map((n) => shown.filter(({ attributes }) => (n === 3 ? attributes.length >= 3 : attributes.length === n)).length);
console.log(`${id}: ${blocks.length} paragraphs, ${verses.length} quoted verses, ${verses.filter((entity) => entity.matchQuality === 'partial').length} of them ambiguous`);
console.log(`a line under ${shown.length} paragraphs: one attribute ${counts[0]}, two ${counts[1]}, three or more ${counts[2]}; slowest paragraph ${slowest.toFixed(1)} ms`);
console.log(`printed references: ${printed.agree} of ${printed.compared} agree, ${printed.unread} not readable as a sūrah`);
console.log(`${cases.length} cases written (seed ${seed})`);
