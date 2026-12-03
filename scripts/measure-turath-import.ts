// What a book imported from turath.io loses, or gains, against the same book
// crawled from shamela.ws. Measurement, not a check: it prints numbers for
// local-data/results/turath-import.md and fails nothing.
//
//   npm run measure:turath-import
//
// Owner's PC only. It reads turath's recorded book file for 9260
// (fixtures/sources/turath/file-books-v3-9260.json) and the owner's own export
// of the crawled 9260 (local-data/9260 - شرح رياض الصالحين.hashiya (1).gz), both
// gitignored, and runs the app's own converter (ingest/turathBook.ts) and
// entity detection (quran/detectEntities.ts) over both.
//
// With hadith-json/riyad_assalihin.json present (gitignored too) it also
// runs the app's own matn report over each copy: how many numbered matn
// blocks the dataset confirms (FOUND_ISSUES 186: the turath copy prints ﵁ and
// ﷺ where the crawled one spells the words).

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { Block, BlockType, Entity } from '../src/types';

const { decodeTurathBook, turathPage, turathToc } = await import('../src/ingest/turathBook');
const { TocIndex } = await import('../src/ingest/importer');
const { normalize, expandHonorifics } = await import('../src/lib/arabic');
const { buildQuranIndex } = await import('../src/quran/quranIndex');
const { detectEntities } = await import('../src/quran/detectEntities');
const { readHadithJson } = await import('../src/retrieval/hadithJson');
const { matchBookAgainstCollection } = await import('../src/retrieval/hadithJsonReport');

const root = process.cwd();
const BOOK_ID = 'shamela-9260';

// ---- the crawled copy --------------------------------------------------------
const exportName = readdirSync(join(root, 'local-data')).find((name) => name.startsWith('9260 ') && name.endsWith('.gz'));
if (!exportName) throw new Error('No export of 9260 in local-data/.');
const lines = gunzipSync(readFileSync(join(root, 'local-data', exportName))).toString('utf8').split('\n').filter(Boolean);
const header = JSON.parse(lines[0]);
const crawled: Block[] = [];
const crawledPages = new Map<number, { v: number | null; s: number | null }>();
for (const line of lines.slice(1)) {
  const row = JSON.parse(line);
  if (row.kind === 'page') crawledPages.set(row.p, { v: row.v, s: row.s });
  if (row.kind === 'block') {
    crawled.push({
      id: row.id, bookId: BOOK_ID, pageId: row.g, order: row.o, type: row.t, text: row.x,
      normalized: normalize(row.x), contentHash: '', hadithNumber: row.h, tocNodeId: row.n, spans: row.z, anchor: row.a,
    });
  }
}

// ---- the turath copy, through the app's converter -----------------------------
const started = performance.now();
const raw = JSON.parse(readFileSync(join(root, 'fixtures', 'sources', 'turath', 'file-books-v3-9260.json'), 'utf8'));
const file = decodeTurathBook(raw);
if (!file) throw new Error('The recorded file did not decode.');
const tocNodes = turathToc(file).map((node) => ({
  id: `${BOOK_ID}:toc${node.order}`, bookId: BOOK_ID, parentId: null, title: node.title, pageIndex: node.pageIndex, order: node.order, depth: node.depth,
}));
const tocIndex = new TocIndex(tocNodes);
const book = { id: BOOK_ID, structureProfile: header.book.structureProfile };
const turath: Block[] = [];
const turathPages = new Map<number, { v: number | null; s: number | null }>();
file.pages.forEach((page, index) => {
  const converted = turathPage(book, index + 1, page, tocIndex);
  turathPages.set(index + 1, { v: converted.page.volume, s: converted.page.printPage });
  turath.push(...converted.blocks);
});
const convertMs = performance.now() - started;

// ---- comparisons --------------------------------------------------------------
const byPage = (blocks: Block[]) => {
  const map = new Map<number, Block[]>();
  for (const block of blocks) {
    const page = Number(/:p(\d+)$/.exec(block.pageId)![1]);
    if (!map.has(page)) map.set(page, []);
    map.get(page)!.push(block);
  }
  return map;
};
const crawledByPage = byPage(crawled);
const turathByPage = byPage(turath);
const pageCount = Math.max(crawledPages.size, turathPages.size);

let sameCount = 0;
let moreInTurath = 0;
let fewerInTurath = 0;
let sameText = 0;
let sameTextBody = 0;
let samePrint = 0;
const countDiffs: [number, number, number][] = [];
const textDiffs: number[] = [];
const fold = (text: string) => normalize(expandHonorifics(text)).replace(/[^\p{L}\p{N}]+/gu, '');
for (let p = 1; p <= pageCount; p++) {
  const a = (crawledByPage.get(p) ?? []);
  const b = (turathByPage.get(p) ?? []);
  const bBody = b.filter((block) => block.type !== 'footnote');
  if (a.length === bBody.length) sameCount++;
  else {
    if (bBody.length > a.length) moreInTurath++;
    else fewerInTurath++;
    countDiffs.push([p, a.length, bBody.length]);
  }
  const foldedA = fold(a.map((block) => block.text).join(' '));
  if (foldedA === fold(b.map((block) => block.text).join(' '))) sameText++;
  if (foldedA === fold(bBody.map((block) => block.text).join(' '))) sameTextBody++;
  else textDiffs.push(p);
  const pa = crawledPages.get(p);
  const pb = turathPages.get(p);
  if (pa && pb && pa.v === pb.v && pa.s === pb.s) samePrint++;
}

const typeCounts = (blocks: Block[]) => {
  const counts: Partial<Record<BlockType, number>> = {};
  for (const block of blocks) counts[block.type] = (counts[block.type] ?? 0) + 1;
  return counts;
};
const spanCounts = (blocks: Block[]) => {
  const counts: Record<string, number> = {};
  for (const block of blocks) for (const span of block.spans) counts[span.kind] = (counts[span.kind] ?? 0) + 1;
  return counts;
};

// Block types, paragraph by paragraph, where a page has the same number in both.
const typeAgreement = new Map<string, number>();
const typeExamples = new Map<string, unknown[]>();
let pairedBlocks = 0;
let pairedSameType = 0;
const hadithNumbersA = new Set<string>();
const hadithNumbersB = new Set<string>();
for (const block of crawled) if (block.hadithNumber) hadithNumbersA.add(block.hadithNumber);
for (const block of turath) if (block.hadithNumber) hadithNumbersB.add(block.hadithNumber);
for (let p = 1; p <= pageCount; p++) {
  const a = crawledByPage.get(p) ?? [];
  const b = (turathByPage.get(p) ?? []).filter((block) => block.type !== 'footnote');
  if (a.length !== b.length) continue;
  a.forEach((block, i) => {
    pairedBlocks++;
    if (block.type === b[i].type) pairedSameType++;
    else {
      const key = `${block.type} → ${b[i].type}`;
      typeAgreement.set(key, (typeAgreement.get(key) ?? 0) + 1);
      if ((typeExamples.get(key)?.length ?? 0) < 4) {
        typeExamples.set(key, [...(typeExamples.get(key) ?? []), { page: p, crawled: block.text.slice(0, 90), turath: b[i].text.slice(0, 90), crawledSpans: block.spans.map((x) => x.kind).join(','), turathSpans: b[i].spans.map((x) => x.kind).join(',') }]);
      }
    }
  });
}

// Entities: the same detection the app runs at the end of an import.
const quran = buildQuranIndex(JSON.parse(readFileSync(join(root, 'public', 'quran', 'uthmani.json'), 'utf8')));
const detect = (blocks: Block[]) => detectEntities(BOOK_ID, blocks, { quran, hadithCollection: 'riyadussalihin' });
const tally = (entities: Entity[]) => {
  const counts: Record<string, number> = {};
  for (const entity of entities) counts[entity.type] = (counts[entity.type] ?? 0) + 1;
  return counts;
};
const entitiesA = detect(crawled);
const entitiesB = detect(turath);
const refs = (entities: Entity[], type: string) => new Set(entities.filter((e) => e.type === type).map((e) => e.reference));
const versesA = refs(entitiesA, 'quran');
const versesB = refs(entitiesB, 'quran');
const hadithA = refs(entitiesA, 'hadith');
const hadithB = refs(entitiesB, 'hadith');
const only = (a: Set<string>, b: Set<string>) => [...a].filter((x) => !b.has(x));

const ligatures = turath.reduce((n, block) => n + (block.text.match(/[﵀-﵏ﷺ-﷿]/g)?.length ?? 0), 0);
const crawledParens = crawled.reduce((n, block) => n + (block.text.match(/\(\(/g)?.length ?? 0), 0);
const turathGuillemets = turath.reduce((n, block) => n + (block.text.match(/«/g)?.length ?? 0), 0);

const out = {
  convertMs: Math.round(convertMs),
  pages: { crawled: crawledPages.size, turath: turathPages.size, sameVolumeAndPrintedPage: samePrint },
  toc: { crawled: header.toc.length, turath: tocNodes.length },
  blocks: { crawled: crawled.length, turath: turath.length, turathFootnotes: turath.filter((b) => b.type === 'footnote').length },
  blocksPerPage: { sameCount, moreInTurath, fewerInTurath, examples: countDiffs.slice(0, 12) },
  text: { pagesIdenticalAfterFolding: sameText, bodyOnly: sameTextBody, differingPages: textDiffs.slice(0, 20), differingCount: textDiffs.length },
  types: { crawled: typeCounts(crawled), turath: typeCounts(turath) },
  typeAgreementOnPairedBlocks: { paired: pairedBlocks, sameType: pairedSameType, changes: Object.fromEntries([...typeAgreement].sort((a, b) => b[1] - a[1])) },
  typeChangeExamples: Object.fromEntries(typeExamples),
  spans: { crawled: spanCounts(crawled), turath: spanCounts(turath) },
  hadithNumbers: { crawled: hadithNumbersA.size, turath: hadithNumbersB.size, onlyCrawled: only(hadithNumbersA, hadithNumbersB).slice(0, 20), onlyTurath: only(hadithNumbersB, hadithNumbersA).slice(0, 20) },
  entities: {
    crawled: tally(entitiesA),
    turath: tally(entitiesB),
    distinctVerses: { crawled: versesA.size, turath: versesB.size, onlyCrawled: only(versesA, versesB).length, onlyTurath: only(versesB, versesA).length },
    distinctHadith: { crawled: hadithA.size, turath: hadithB.size, onlyCrawled: only(hadithA, hadithB).length, onlyTurath: only(hadithB, hadithA).length },
  },
  typography: { turathLigatures: ligatures, crawledDoubleParens: crawledParens, turathGuillemets },
  anchors: { crawled: crawled.filter((b) => b.anchor).length, turath: turath.filter((b) => b.anchor).length },
  matnConfirmations: await confirmations(),
};

/**
 * The app's own on-device report (`matchBookAgainstCollection`), the one
 * Settings shows, run over each copy against Riyāḍ's hadith-json file:
 * numbered matn blocks confirmed by their number or a neighbour's, and the
 * numbers only one copy confirms. Null without the dataset.
 */
async function confirmations() {
  const path = join(root, 'hadith-json', 'riyad_assalihin.json');
  if (!existsSync(path)) return null;
  const reading = readHadithJson(JSON.parse(readFileSync(path, 'utf8')), 'riyad_assalihin.json');
  const slug = 'riyadussalihin';
  const values = reading.entries.map((entry) => entry.value);
  const rows = new Map(values.map((value) => [`${slug}:${value.number}`, { id: `r|${slug}:${value.number}`, resourceId: 'r', key: `${slug}:${value.number}`, value }]));
  const resource = { id: 'r', collection: slug, entryCount: values.length } as never;
  const run = async (blocks: Block[]) => {
    const storage = {
      async getQulEntries(_id: string, keys: string[]) {
        return keys.flatMap((key) => rows.get(key) ?? []);
      },
      async listBlocks() {
        return blocks;
      },
    };
    return matchBookAgainstCollection(storage as never, { id: BOOK_ID, title: '9260' } as never, resource);
  };
  const a = await run(crawled);
  const b = await run(turath);
  const missed = (report: typeof a) => new Set(report.unmatched.map((miss) => String(miss.number)));
  const ma = missed(a);
  const mb = missed(b);
  const summary = (report: typeof a) => ({ numbered: report.numbered, byNumber: report.byNumber, byNeighbour: report.byNeighbour, unmatched: report.unmatched.length });
  return {
    crawled: summary(a),
    turath: summary(b),
    missedOnlyByTurath: only(mb, ma).slice(0, 20),
    missedOnlyByTurathCount: only(mb, ma).length,
    missedOnlyByCrawledCount: only(ma, mb).length,
  };
}

console.log(JSON.stringify(out, null, 2));

// A few pages side by side, for the report.
const show = Number(process.env.SHOW_PAGE ?? 0);
if (show) {
  console.log('\n--- crawled', show);
  for (const block of crawledByPage.get(show) ?? []) console.log(`[${block.type}${block.hadithNumber ? ' #' + block.hadithNumber : ''}] ${block.text.slice(0, 140)}`);
  console.log('\n--- turath', show);
  for (const block of turathByPage.get(show) ?? []) console.log(`[${block.type}${block.hadithNumber ? ' #' + block.hadithNumber : ''}] ${block.text.slice(0, 140)}`);
}
