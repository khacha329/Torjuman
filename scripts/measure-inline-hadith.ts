// Ḥadīth quoted mid-text, measured on the tester books (docs/plans/tester-bundle.md,
// Design 3.6; step 3a). Measurement, not a check: it fails nothing, and the
// owner reads its list and labels it before step 3b tunes anything.
//
//   npm run measure:inline-hadith [-- --dump <folder>] [--books 239,9260] [--no-ungated]
//
// Owner's PC only. Everything it reads is gitignored, and everything it
// writes goes to local-data/results/, which is gitignored too (it refuses to
// write otherwise): the report quotes the books' text, which must never reach
// this public repository.
//
// Reads:
//   - turath's book file of each tester book that gets entities, as the app
//     downloads it: fixtures/sources/turath/file-books-v3-<id>.json for 239,
//     11257, 11252, 12836, 21812 and 9260. A missing one is listed with the
//     address to save it from, and skipped. 12145 is not measured: a
//     dictionary gets a root index, never entities (ingest/crawler.ts).
//   - the ḥadīth collections: with `--dump <folder>`, every file the sunnah
//     dump converter wrote there (scripts/sunnah-dump-convert.mjs); without
//     it, the hadith-json files in hadith-json/. Read through the app's own
//     reader (`readHadithJson`), so a file Settings would refuse is refused.
//   - public/catalog.json for each book's title and category, as the catalog
//     import gives them to the book row: the category decides the structure
//     profile (`hadith-commentary` only for «شروح الحديث», as parseBook does),
//     and the title the book's own collection (Riyāḍ, the Forty).
//   - the owner's labels, local-data/inline-hadith-labels.json, when present
//     (the format is below).
//
// Runs, per book, what the app will run (step 3c): the turath converter
// (`convertTurathBook`), verse and matn detection (`detectEntities`), then
// quran/inlineHadith.ts over the collections in the book's search order; and
// the same windows without the cue gate (scan mode alone), so the owner sees
// what the gate costs and what it saves (Q18).
//
// Writes:
//   - local-data/results/inline-hadith.md: every detection (page, cue, the
//     matched words with ten words either side, the ḥadīth chosen, confident
//     or not), every unidentified cue, the ungated detections, the sampled
//     pages' text for listing recall, counts, timings, and the half of the
//     Riyāḍ guard step 3a can check (no inline entity in a matn block);
//   - local-data/results/inline-hadith-labels.template.json: every detection's
//     key with its label so far, and the sampled pages with what is listed so
//     far. Fill it in and save it as local-data/inline-hadith-labels.json.
//
// Prints a summary of counts only, no book text, for the plan's table.
//
// The labels file:
//   {
//     "detections": { "<key>": "✓" | "✗", … },
//     "listed": { "<book id>": { "<page>": ["<first words of a quotation>", …], … }, … }
//   }
// A detection's key is "<book id>:<block id>@<start offset>", printed beside
// it in the report. Precision (Q23) is ✓ over the labelled marks — identified
// and uncertain detections, the ones the reader would see — per book. Recall
// is, on the sampled pages (all of 239 and 11252, ten seeded pages of the
// others), the listed quotations a mark covers, over those listed: a listed
// quotation is found when a mark on that page covers the place its first
// words stand. A label whose detection is gone (after tuning, say) is counted
// as stale and never as either.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Block, Entity, HadithJsonEntry } from '../src/types';
import { decodeTurathBook, turathBookFileUrl } from '../src/ingest/turathBook';
import { convertTurathBook } from '../src/ingest/turathImport';
import { HADITH_COMMENTARY_CATEGORY } from '../src/shamela/parseBook';
import { findInDisplayText, letterFold, normalize } from '../src/lib/arabic';
import { buildQuranIndex } from '../src/quran/quranIndex';
import { detectEntities, hadithCollectionFor } from '../src/quran/detectEntities';
import {
  CUE_GAP_WORDS,
  CUE_SLACK_WORDS,
  CUE_WINDOW_WORDS,
  inlineCandidates,
  inlineHadithEntities,
  inlineHadithScope,
  inlineHadithWindows,
  inlineReference,
  matchInlineWindows,
  MIN_UNIDENTIFIED_WORDS,
  ungatedWindows,
  type InlineDetection,
  type InlineHadithEntity,
  type InlineWindow,
} from '../src/quran/inlineHadith';
import { buildHadithIndex, type HadithTextIndex } from '../src/retrieval/hadithText';
import { HADITH_JSON_COLLECTIONS, readHadithJson, sharhCollectionFor } from '../src/retrieval/hadithJson';

const root = process.cwd();
const argv = process.argv.slice(2);
const option = (name: string) => {
  const at = argv.indexOf(name);
  return at === -1 ? undefined : argv[at + 1];
};
const dumpDir = option('--dump');
const onlyBooks = option('--books')?.split(',').map(Number);
const ungated = !argv.includes('--no-ungated');

/** The tester books that get entities (Design 3.6), with how many pages recall samples: 0 for all. */
const BOOKS: readonly { id: number; sample: number }[] = [
  { id: 239, sample: 0 },
  { id: 11257, sample: 10 },
  { id: 11252, sample: 0 },
  { id: 12836, sample: 10 },
  { id: 21812, sample: 10 },
  { id: 9260, sample: 10 },
];

/**
 * Said beside every ungated number. The ungated run reads each block as one
 * window and keeps the matcher's one chosen chain, so it finds at most one
 * ḥadīth per block: its count, and the marks it makes that the gated run
 * does not, are lower bounds.
 */
/** Missed quotations counted by reason, for the report and the printed summary (counts only, no book text). */
function missedSummary(missed: readonly { why: string }[]): string {
  const counts = new Map<string, number>();
  for (const miss of missed) counts.set(miss.why, (counts.get(miss.why) ?? 0) + 1);
  return [...counts].map(([why, count]) => `${count} ${why}`).join(', ');
}

const UNGATED_NOTE =
  'The ungated run (scan mode alone) reads each block as one window and finds at most one ḥadīth per block, so its counts are lower bounds. Gated and ungated marks are matched by overlapping spans.';

/** Words of context either side of a detection in the report. */
const CONTEXT_WORDS = 10;

/** Words of a named dataset entry printed under a mark, for labelling: enough to pass most isnāds and reach the matn. */
const ENTRY_WORDS = 60;

const RESULTS = join(root, 'local-data', 'results');
const REPORT = join(RESULTS, 'inline-hadith.md');
const TEMPLATE = join(RESULTS, 'inline-hadith-labels.template.json');
const LABELS = join(root, 'local-data', 'inline-hadith-labels.json');

// ---- refuse to write book text anywhere git would see it -----------------------
for (const path of ['local-data/results/inline-hadith.md', 'local-data/inline-hadith-labels.json']) {
  try {
    execFileSync('git', ['check-ignore', '-q', path], { cwd: root });
  } catch {
    console.error(`${path} is not ignored by git; refusing to write book text there.`);
    process.exit(2);
  }
}

// ---- the collections --------------------------------------------------------------
interface Collection {
  slug: string;
  numbering: 'sunnah' | 'position';
  entries: Map<number, HadithJsonEntry>;
  index: HadithTextIndex;
  buildMs: number;
}

const collections = new Map<string, Collection>();
const collectionFiles: { name: string; path: string }[] = dumpDir
  ? readdirSync(dumpDir)
      .filter((name) => name.endsWith('.json') && name !== 'books.json')
      .map((name) => ({ name, path: join(dumpDir, name) }))
  : HADITH_JSON_COLLECTIONS.map((collection) => ({ name: collection.fileName, path: join(root, 'hadith-json', collection.fileName) })).filter(
      (file) => existsSync(file.path),
    );
if (collectionFiles.length === 0) {
  console.error(dumpDir ? `No collection files in ${dumpDir}.` : 'No hadith-json files in hadith-json/ and no --dump folder given.');
  process.exit(2);
}
for (const file of collectionFiles) {
  const reading = readHadithJson(JSON.parse(readFileSync(file.path, 'utf8')), file.name);
  const values = reading.entries.map((entry) => entry.value);
  const started = performance.now();
  const index = await buildHadithIndex(reading.collection.slug, values);
  collections.set(reading.collection.slug, {
    slug: reading.collection.slug,
    numbering: reading.sunnah ? 'sunnah' : 'position',
    entries: new Map(values.map((value) => [value.number, value])),
    index,
    buildMs: performance.now() - started,
  });
}

// ---- the catalog and the muṣḥaf ------------------------------------------------------
interface CatalogEntry {
  shamelaId: number;
  title: string;
  category: string;
}
const catalog: CatalogEntry[] = JSON.parse(readFileSync(join(root, 'public', 'catalog.json'), 'utf8')).entries;
const quran = buildQuranIndex(JSON.parse(readFileSync(join(root, 'public', 'quran', 'uthmani.json'), 'utf8')));

const labels: { detections: Record<string, string>; listed: Record<string, Record<string, (string | { block: string; words: string })[]>> } =
  existsSync(LABELS) ? JSON.parse(readFileSync(LABELS, 'utf8')) : { detections: {}, listed: {} };
labels.detections ??= {};
labels.listed ??= {};

/** mulberry32, seeded per book, so the sampled pages are the same on every run. */
function generator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function samplePages(id: number, total: number, count: number): number[] {
  if (count === 0 || count >= total) return Array.from({ length: total }, (_, i) => i + 1);
  const random = generator(20261204 + id);
  const pages = new Set<number>();
  while (pages.size < count) pages.add(1 + Math.floor(random() * total));
  return [...pages].sort((a, b) => a - b);
}

// ---- the report ------------------------------------------------------------------------
const lines: string[] = [
  '# Ḥadīth quoted mid-text, measured',
  '',
  `Measured ${new Date().toISOString()}. Book text: local only, never committed.`,
  '',
  `Constants: CUE_WINDOW_WORDS ${CUE_WINDOW_WORDS}, CUE_GAP_WORDS ${CUE_GAP_WORDS}, CUE_SLACK_WORDS ${CUE_SLACK_WORDS}, MIN_UNIDENTIFIED_WORDS ${MIN_UNIDENTIFIED_WORDS}.`,
  '',
  `Collections (${dumpDir ? `--dump ${dumpDir}` : 'hadith-json/'}): ${[...collections.values()].map((c) => `${c.slug} (${c.entries.size}, ${c.numbering}, index ${Math.round(c.buildMs)} ms)`).join(', ')}.`,
  '',
];
const say = (line = '') => lines.push(line);

const pageOf = (block: Block) => Number(/:p(\d+)$/.exec(block.pageId)?.[1] ?? 0);
const keyOf = (bookId: number, entity: Entity) => `${bookId}:${entity.startBlockId}@${entity.startOffset}`;

function excerpt(blocks: readonly Block[], byId: Map<string, number>, entity: Entity): string {
  const start = byId.get(entity.startBlockId)!;
  const end = byId.get(entity.endBlockId)!;
  const head = blocks[start].text.slice(0, entity.startOffset).split(/\s+/).filter(Boolean).slice(-CONTEXT_WORDS).join(' ');
  const body =
    start === end
      ? blocks[start].text.slice(entity.startOffset, entity.endOffset)
      : `${blocks[start].text.slice(entity.startOffset)} ⏎ ${blocks[end].text.slice(0, entity.endOffset)}`;
  const tail = blocks[end].text.slice(entity.endOffset).split(/\s+/).filter(Boolean).slice(0, CONTEXT_WORDS).join(' ');
  return `${head} ⟦${body}⟧ ${tail}`;
}

function cueText(blocks: readonly Block[], window: InlineWindow): string {
  const cue = window.cue;
  if (!cue) return '(no cue)';
  if (cue.start.blockIndex === cue.end.blockIndex) return blocks[cue.start.blockIndex].text.slice(cue.start.offset, cue.end.offset);
  return `${blocks[cue.start.blockIndex].text.slice(cue.start.offset)} ⏎ ${blocks[cue.end.blockIndex].text.slice(0, cue.end.offset)}`;
}

interface Summary {
  id: number;
  pages: number;
  detected: number;
  identified: number;
  uncertain: number;
  unidentified: number;
  ungated: number | null;
  ungatedOnly: number | null;
  /** Gated marks no ungated mark overlaps: what the cue windows find that one scan per block does not. */
  gatedOnly: number | null;
  labelled: number;
  correct: number;
  stale: number;
  sampled: number;
  listed: number;
  found: number;
  windows: number;
  candidateReads: number;
  msPer100: number;
  unnumberedMatn: number;
  /** Missed listed quotations, counted by reason. */
  missed: string;
  guard: string;
}
const summaries: Summary[] = [];
const template: typeof labels = { detections: {}, listed: {} };
const missing: string[] = [];

for (const { id, sample } of BOOKS) {
  if (onlyBooks && !onlyBooks.includes(id)) continue;
  const path = join(root, 'fixtures', 'sources', 'turath', `file-books-v3-${id}.json`);
  if (!existsSync(path)) {
    missing.push(`${id}: save ${turathBookFileUrl(id)} as fixtures/sources/turath/file-books-v3-${id}.json`);
    continue;
  }
  const entry = catalog.find((item) => item.shamelaId === id);
  if (!entry) throw new Error(`${id} is not in public/catalog.json.`);
  const file = decodeTurathBook(JSON.parse(readFileSync(path, 'utf8')));
  if (!file) throw new Error(`${path} did not decode as a turath book file.`);

  // ---- the book, as the turath import builds it
  const bookId = `shamela-${id}`;
  const structureProfile = entry.category === HADITH_COMMENTARY_CATEGORY ? 'hadith-commentary' : 'generic';
  const converted = await convertTurathBook({ id: bookId, structureProfile }, file);
  const blocks = converted.pages.flatMap((page) => page.blocks);
  const byId = new Map(blocks.map((block, index) => [block.id, index]));
  const ownCollection = hadithCollectionFor(entry.title) ?? sharhCollectionFor(entry);
  const entities = detectEntities(bookId, blocks, { quran, hadithCollection: hadithCollectionFor(entry.title) });

  // ---- the inline pass, timed as the app would run it: windows, the
  // candidates' Arabic (a Map here, IndexedDB there), matching, entities.
  const scope = inlineHadithScope(ownCollection, new Set(collections.keys()));
  const indexes = scope.map((slug) => collections.get(slug)!.index);
  const arabicOf = (collection: string, number: number) => collections.get(collection)?.entries.get(number)?.arabic;
  const describe = (collection: string, number: number) => {
    const found = collections.get(collection);
    const value = found?.entries.get(number);
    return found && value ? inlineReference(collection, value, found.numbering) : null;
  };
  const started = performance.now();
  const windows = inlineHadithWindows(blocks, entities);
  const wanted = inlineCandidates(indexes, windows);
  const detections = matchInlineWindows(blocks, windows, indexes, arabicOf);
  const inline = inlineHadithEntities(bookId, blocks, detections, describe);
  const inlineMs = performance.now() - started;
  const candidateReads = [...wanted.values()].reduce((sum, list) => sum + list.length, 0);

  // ---- without the gate
  let ungatedEntities: InlineHadithEntity[] | null = null;
  let ungatedMs = 0;
  if (ungated) {
    const startedUngated = performance.now();
    const plain = ungatedWindows(blocks, entities);
    ungatedEntities = inlineHadithEntities(bookId, blocks, matchInlineWindows(blocks, plain, indexes, arabicOf, { gate: false }), describe);
    ungatedMs = performance.now() - startedUngated;
  }

  // ---- the Riyāḍ guard (Design 3.6), as far as step 3a can check it. The
  // inline pass is not merged into detection until step 3c, so the matn
  // entities are detectEntities' own and cannot have changed; what is tested
  // here is the other half, that no inline entity starts or ends inside a
  // matn block. The comparison of matn entities before and after a real
  // merge arrives with 3c's wiring (and in V).
  const matnEntities = entities.filter((e) => e.type === 'hadith').length;
  const intoMatn = inline.filter(
    (e) => blocks[byId.get(e.startBlockId)!].type === 'hadith_matn' || blocks[byId.get(e.endBlockId)!].type === 'hadith_matn',
  ).length;
  const guard =
    intoMatn === 0
      ? `no inline entity starts or ends in a matn block; matn entities ${matnEntities} (detectEntities' own: nothing is merged before step 3c, whose wiring brings the before-and-after comparison)`
      : `BROKEN: ${intoMatn} inline entities start or end in a matn block; matn entities ${matnEntities}`;
  const unnumberedMatn = blocks.filter((block) => block.type === 'hadith_matn' && !block.hadithNumber).length;

  // ---- labels and recall
  const marks = inline.filter((e) => e.matchQuality !== 'unresolved');
  const unresolved = inline.filter((e) => e.matchQuality === 'unresolved');
  const keys = new Set(inline.map((e) => keyOf(id, e)));
  let labelled = 0;
  let correct = 0;
  for (const mark of marks) {
    const label = labels.detections[keyOf(id, mark)];
    if (label === '✓' || label === '✗') {
      labelled++;
      if (label === '✓') correct++;
    }
  }
  const stale = Object.keys(labels.detections).filter((key) => key.startsWith(`${id}:`) && !keys.has(key)).length;
  for (const e of inline) template.detections[keyOf(id, e)] = labels.detections[keyOf(id, e)] ?? '';

  const pages = samplePages(id, converted.totalPages, sample);
  const listedForBook = labels.listed[String(id)] ?? {};
  template.listed[String(id)] = Object.fromEntries(pages.map((page) => [String(page), listedForBook[String(page)] ?? []]));
  let listed = 0;
  let found = 0;
  const missed: { page: number; words: string; why: string }[] = [];
  for (const page of pages) {
    const onPage = blocks.filter((block) => pageOf(block) === page);
    for (const item of listedForBook[String(page)] ?? []) {
      listed++;
      const words = typeof item === 'string' ? item : item.words;
      const where = (typeof item === 'string' ? onPage : onPage.filter((block) => block.id === item.block))
        // The words as copied from the block first: the folded search cannot
        // cross a ﷺ or a comma between two words (letterFold drops them, and
        // its pattern wants only whitespace there), which is most quotations.
        .map((block) => {
          const at = block.text.indexOf(words);
          const hit: [number, number] | null =
            at !== -1 ? [at, at + words.length] : findInDisplayText(block.text, normalize(letterFold(words)));
          return { block, hit };
        })
        .find((place) => place.hit);
      // Found when a mark overlaps the listed words anywhere, not only where
      // they begin: a chain usually starts a few words into a quotation (past
      // «أنه قال», or where the dataset's wording first agrees), and the
      // reader sees a mark on the quotation either way. So list the
      // quotation's words, up to its first 25, not a phrase from its middle.
      const covers = (entity: Entity) => {
        if (!where) return false;
        const start = byId.get(entity.startBlockId)!;
        const end = byId.get(entity.endBlockId)!;
        const at = byId.get(where.block.id)!;
        const [from, to] = where.hit!;
        const beginsBefore = start < at || (start === at && entity.startOffset < to);
        const endsAfter = at < end || (at === end && from < entity.endOffset);
        return beginsBefore && endsAfter;
      };
      if (where && marks.some(covers)) {
        found++;
      } else {
        // Why a listed quotation was missed, for the report: the words were
        // not found on the page (a listing slip), a cue saw it but nothing
        // matched (an unidentified cue covers it), scan mode alone would have
        // marked it (the gate cost it), or nothing came near it.
        const why = !where
          ? 'not found on the page'
          : unresolved.some(covers)
            ? 'an unidentified cue covers it'
            : ungatedEntities?.some((e) => e.matchQuality !== 'unresolved' && covers(e))
              ? 'only the ungated run marks it'
              : 'nothing marks it';
        missed.push({ page, words: words.split(/\s+/).slice(0, 8).join(' '), why });
      }
    }
  }

  // Gated and ungated marks are compared by overlap, not by where they
  // start: the ungated window holds the cue's words and the gated one starts
  // after them, and a dataset entry usually prints the same «قال رسول الله ﷺ»
  // before its matn, so the ungated chain often starts on the cue's «قال»
  // and the same ḥadīth would count twice (review of 9cd3605).
  const spanOf = (e: Entity) => ({ from: [byId.get(e.startBlockId)!, e.startOffset], to: [byId.get(e.endBlockId)!, e.endOffset] }) as const;
  const lessThan = (a: readonly [number, number], b: readonly [number, number]) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
  const overlap = (a: Entity, b: Entity) => {
    const x = spanOf(a);
    const y = spanOf(b);
    return lessThan(x.from, y.to) && lessThan(y.from, x.to);
  };
  const ungatedMarks = (ungatedEntities ?? []).filter((e) => e.matchQuality !== 'unresolved');
  const ungatedOnlyMarks = ungatedMarks.filter((e) => !marks.some((mark) => overlap(e, mark)));
  const gatedOnly = ungatedEntities ? marks.filter((mark) => !ungatedMarks.some((e) => overlap(e, mark))).length : null;
  const summary: Summary = {
    id,
    pages: converted.totalPages,
    detected: marks.length,
    identified: marks.filter((e) => e.matchQuality === 'exact').length,
    uncertain: marks.filter((e) => e.matchQuality === 'partial').length,
    unidentified: unresolved.length,
    ungated: ungatedEntities ? ungatedMarks.length : null,
    ungatedOnly: ungatedEntities ? ungatedOnlyMarks.length : null,
    gatedOnly,
    labelled,
    correct,
    stale,
    sampled: pages.length,
    listed,
    found,
    windows: windows.length,
    candidateReads,
    msPer100: (inlineMs / converted.totalPages) * 100,
    missed: missedSummary(missed),
    unnumberedMatn,
    guard,
  };
  summaries.push(summary);

  // ---- the book's section of the report
  const byEntity = new Map<string, InlineDetection>();
  for (const detection of detections) {
    if (!detection.start) continue;
    byEntity.set(`${blocks[detection.start.blockIndex].id}@${detection.start.offset}`, detection);
  }
  say(`## ${id} — ${entry.title}`);
  say();
  say(`${converted.totalPages} pages, ${blocks.length} blocks, profile ${structureProfile}, own collection ${ownCollection ?? 'none'}, search order ${scope.join(', ')}.`);
  say(`Windows ${windows.length}; candidates read ${candidateReads}; inline pass ${Math.round(inlineMs)} ms (${summary.msPer100.toFixed(0)} ms per 100 pages)${ungated ? `; ungated run ${Math.round(ungatedMs)} ms` : ''}.`);
  say(`Marks ${marks.length} (${summary.identified} identified, ${summary.uncertain} uncertain); unidentified cues ${unresolved.length}; ungated marks ${summary.ungated ?? '—'} (${summary.ungatedOnly ?? '—'} overlap no gated mark; ${summary.gatedOnly ?? '—'} gated marks overlap no ungated one).`);
  say(UNGATED_NOTE);
  say(`Riyāḍ guard: ${guard}. Unnumbered matn blocks (Q22): ${unnumberedMatn}.`);
  say();
  say('### Marks');
  say();
  for (const mark of marks) {
    const detection = byEntity.get(`${mark.startBlockId}@${mark.startOffset}`);
    const result = detection?.result;
    const chosen = detection?.chain ? `${detection.chain.collection}:${detection.chain.number}` : '—';
    const about = result?.ambiguous
      ? `ambiguous: ${result.contenders.map((c) => `${c.collection}:${c.number}`).join(', ')}`
      : `${chosen}${mark.label ? ` (${mark.label})` : ''}, ${result?.confident ? 'confident' : 'not confident'}, ${detection?.chain?.matchedWords ?? 0} words`;
    say(`- \`${keyOf(id, mark)}\` [${labels.detections[keyOf(id, mark)] || ' '}] p${pageOf(blocks[byId.get(mark.startBlockId)!])} · ${mark.matchQuality} · ${about}`);
    say(`  - cue (${detection?.window.cue?.phrase ?? '—'}): ${detection ? cueText(blocks, detection.window) : '—'}`);
    say(`  - ${excerpt(blocks, byId, mark)}`);
    // The dataset's words for what the mark chose, so a label can say whether
    // the right ḥadīth was named and not only whether a ḥadīth was quoted
    // (step 3b's labels were read against these lines).
    const named = result?.ambiguous ? result.contenders : detection?.chain ? [detection.chain] : [];
    for (const contender of named) {
      const arabic = arabicOf(contender.collection, contender.number);
      if (arabic) say(`  - entry ${contender.collection}:${contender.number}: ${arabic.split(/\s+/).slice(0, ENTRY_WORDS).join(' ')}`);
    }
  }
  say();
  say('### Unidentified cues (unresolved, not marked)');
  say();
  for (const e of unresolved) {
    const detection = byEntity.get(`${e.startBlockId}@${e.startOffset}`);
    say(`- \`${keyOf(id, e)}\` p${pageOf(blocks[byId.get(e.startBlockId)!])} · cue (${detection?.window.cue?.phrase ?? '—'}): ${detection ? cueText(blocks, detection.window) : '—'}`);
    say(`  - ${excerpt(blocks, byId, e)}`);
  }
  if (ungatedEntities) {
    say();
    say('### Without the gate: marks that overlap no gated mark');
    say();
    say(UNGATED_NOTE);
    say();
    for (const e of ungatedOnlyMarks) {
      say(`- p${pageOf(blocks[byId.get(e.startBlockId)!])} · ${e.matchQuality} · ${e.reference || '—'} ${e.label ?? ''}`);
      say(`  - ${excerpt(blocks, byId, e)}`);
    }
  }
  say();
  say(`### Sampled pages for recall (${pages.length}${sample === 0 ? ', all' : ''})`);
  say();
  say(`Listed ${listed}, found ${found}. List each page's ḥadīth quotations under "listed" → "${id}" → page in the labels file.`);
  if (missed.length > 0) {
    say();
    say(`Missed (${missedSummary(missed)}):`);
    for (const miss of missed) say(`- p${miss.page} · ${miss.why}: ${miss.words}…`);
  }
  say();
  for (const page of pages) {
    say(`#### ${id} page ${page}`);
    say();
    for (const block of blocks.filter((b) => pageOf(b) === page)) say(`- \`${block.id}\` [${block.type}] ${block.text}`);
    say();
  }
}

// ---- out ---------------------------------------------------------------------------------
const table = [
  '| Book | Detected | Precision | Sampled pages | Recall | Unidentified cues | Ungated detections | ms / 100 pages (PC) |',
  '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ...summaries.map(
    (s) =>
      `| ${s.id} | ${s.detected} (${s.identified} identified, ${s.uncertain} uncertain) | ${s.labelled ? `${(s.correct / s.labelled).toFixed(2)} (${s.correct}/${s.labelled} labelled)` : 'not labelled'} | ${s.sampled} | ${s.listed ? `${(s.found / s.listed).toFixed(2)} (${s.found}/${s.listed})` : 'none listed'} | ${s.unidentified} | ${s.ungated ?? '—'} (${s.ungatedOnly ?? '—'} overlap no gated mark) | ${s.msPer100.toFixed(0)} |`,
  ),
];
const nineTwoSixty = summaries.find((s) => s.id === 9260);
const tail = [
  '',
  UNGATED_NOTE,
  `Riyāḍ guard (9260): ${nineTwoSixty ? nineTwoSixty.guard : 'not measured (no turath file)'}.`,
  ...summaries.map((s) => `${s.id}: ${s.gatedOnly ?? '—'} gated marks overlap no ungated mark.`),
  ...summaries.map((s) => `${s.id}: windows ${s.windows}, candidate reads ${s.candidateReads}, unnumbered matn blocks ${s.unnumberedMatn}${s.stale ? `, ${s.stale} stale labels` : ''}${s.missed ? `; recall missed: ${s.missed}` : ''}.`),
  ...(missing.length ? ['', 'Not measured, no turath file:', ...missing.map((line) => `- ${line}`)] : []),
];
lines.splice(8, 0, '## Summary', '', ...table, ...tail, '');

mkdirSync(RESULTS, { recursive: true });
writeFileSync(REPORT, lines.join('\n'));
writeFileSync(TEMPLATE, `${JSON.stringify(template, null, 2)}\n`);

for (const line of [...table, ...tail]) console.log(line);
console.log('');
console.log(`Report: ${REPORT}`);
console.log(`Labels template: ${TEMPLATE} (fill in, save as ${LABELS})`);
