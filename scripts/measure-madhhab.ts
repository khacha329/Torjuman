// How well the madhhab colour rules (src/madhhab/) do on the pages of
// al-Fiqh ʿalā al-Madhāhib al-Arbaʿa labelled by hand before any rule was
// written (docs/plans/madhhab-colours.md). Measurement, not a check: it prints
// numbers and fails nothing.
//
//   npm run measure:madhhab                    the open half
//   npm run measure:madhhab -- <folder>        the same, the labels being in <folder>
//   npm run measure:madhhab -- [folder] --locked-once
//                                              THE one measurement, on the locked half
//
// Owner's PC only: the book file and the labels are in local-data/, which is
// gitignored; from a worktree, name the main checkout's
// local-data/madhhab-colours as the folder. The disagreements are printed with
// the start of their text, for the owner to judge: they go to the terminal and
// to local-data/results/, never into the repository.
//
// In the open run the locked pages are taken out of the book before a rule
// sees it, so nothing about them can be learnt here by accident. The locked
// run needs its flag, checks the frozen labels against SHA256SUMS and the keys
// against the book first, and then takes its one turn before it prints a
// score: a run that breaks off after that is spent, and the owner decides.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Block, Book } from '../src/types';

const { decodeTurathBook, turathPage } = await import('../src/ingest/turathBook');
const { TocIndex } = await import('../src/ingest/importer');
const { madhhabStrips } = await import('../src/madhhab/strips');
const { madhhabNames } = await import('../src/madhhab/names');

const args = process.argv.slice(2);
const locked = args.includes('--locked-once');
const folder = resolve(args.find((arg) => !arg.startsWith('--')) ?? join('local-data', 'madhhab-colours'));
const half = locked ? 'locked' : 'open';
const results = join(folder, '..', 'results', 'madhhab-colours');

interface Label {
  id: string;
  vol: number;
  page: number;
  block: number;
  stratum: string;
  label: string[] | 'none' | 'mixed';
  reason?: string;
}
interface Name {
  vol: number;
  page: number;
  block: number;
  start: number;
  end: number;
  word: string;
  school: string | null;
  shown: boolean;
}

const read = (path: string) => readFileSync(join(folder, path), 'utf8');
const lockedPages = new Set(read('open/locked-page-numbers.txt').trim().split(/\s+/));
const record = join(results, 'locked.json');
if (locked) {
  if (existsSync(record)) throw new Error(`The locked half was already measured: ${record}`);
  let checked = 0;
  for (const line of read('SHA256SUMS').trim().split(/\r?\n/)) {
    const [sum, path] = line.split(/\s+\*?/);
    if (!/^locked\//.test(path)) continue;
    const found = createHash('sha256').update(readFileSync(join(folder, path))).digest('hex');
    if (found !== sum) throw new Error(`${path} is not the frozen file.`);
    checked++;
  }
  if (checked !== 3) throw new Error(`SHA256SUMS names ${checked} locked files, not 3.`);
}

const file = decodeTurathBook(JSON.parse(readFileSync(join(folder, '..', 'turath', '9849.json'), 'utf8')));
if (!file) throw new Error('The book file did not decode.');
const book = { id: 'shamela-9849', structureProfile: 'generic' } as Book;
const toc = new TocIndex([]);
const blocks = new Map<string, Block>();
const pages: { pageIndex: number; at: string; blocks: Block[] }[] = [];
file.pages.forEach((source, offset) => {
  const at = `${source.vol}/${source.page}`;
  // A page left out is a gap to the rules, which stop at it.
  if (!locked && lockedPages.has(at)) return;
  const converted = turathPage(book, offset + 1, source, toc).blocks;
  for (const block of converted) blocks.set(block.id, block);
  pages.push({ pageIndex: offset + 1, at, blocks: converted });
});

if (!locked && file.pages.length - pages.length !== lockedPages.size) throw new Error('Not every locked page was left out.');

const labels = JSON.parse(read(`${half}/labels.json`)) as Label[];
const names = JSON.parse(read(`${half}/names.json`)) as Name[];
const place = (entry: { vol: number; page: number; block: number }) => `${entry.vol}/${entry.page} ¶${entry.block + 1}`;

// The three paragraphs two of the rules came from (the plan, "What came from
// locked pages"). All three must be there. Whether each holds the words its rule
// is about is only reported: the plan does not promise it, and the page is not
// to be read before the run. Every paragraph's outcome is written down, so the
// score without them can be made again from the record, with no second run.
const FROM_LOCKED = new Set(['1/5 ¶4', '5/148 ¶2', '5/148 ¶3']);
if (locked) {
  for (const entry of labels.filter((label) => FROM_LOCKED.has(place(label)))) {
    const text = blocks.get(entry.id)!.text;
    console.log(`${place(entry)}: ${(entry.vol === 1 ? /؟\s?؟/ : /قالوا/).test(text) ? 'has' : 'does NOT have'} the words its rule is about`);
  }
  if (labels.filter((label) => FROM_LOCKED.has(place(label))).length !== 3) throw new Error('The three paragraphs were not found.');
}

// Every label and name must meet its paragraph before anything is scored, or a
// row would drop out of the count without a word.
const labelled = new Set(labels.map(place));
for (const entry of labels) if (!blocks.has(entry.id)) throw new Error(`${place(entry)} is not in the book.`);
for (const name of names) if (!labelled.has(place(name))) throw new Error(`${place(name)} has a name and no label.`);
const strips = madhhabStrips(pages);
mkdirSync(results, { recursive: true });
if (locked) writeFileSync(record, '"started: no result was written"', { flag: 'wx' });
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((school) => b.includes(school));
const percent = (part: number, whole: number) => (whole === 0 ? '–' : `${((100 * part) / whole).toFixed(1)}%`);
const say = (label: Label['label'] | undefined) => (Array.isArray(label) ? label.join('+') : (label ?? 'none'));

interface Score {
  withSchool: number;
  right: number;
  missing: number;
  coloured: number;
  wrong: number;
}
function score(entries: Label[]): Score {
  const total: Score = { withSchool: 0, right: 0, missing: 0, coloured: 0, wrong: 0 };
  for (const entry of entries) {
    const strip = strips.get(entry.id);
    const right = strip !== undefined && Array.isArray(entry.label) && same(strip, entry.label);
    if (Array.isArray(entry.label)) total.withSchool++;
    if (right) total.right++;
    if (strip) total.coloured++;
    if (strip && !right) total.wrong++;
    if (!strip && Array.isArray(entry.label)) total.missing++;
  }
  return total;
}
const row = (title: string, entries: Label[]) => {
  const s = score(entries);
  console.log(
    `${title.padEnd(26)} with a school ${String(s.withSchool).padStart(3)}: right ${String(s.right).padStart(3)} (${percent(s.right, s.withSchool)}), no strip ${s.missing}` +
      ` | coloured ${String(s.coloured).padStart(3)}: wrong ${s.wrong} (${percent(s.wrong, s.coloured)}) | no school ${entries.length - s.withSchool}`,
  );
  return s;
};
const VOLUMES = [1, 2, 3, 4, 5];
const table = (title: string, entries: Label[]) => {
  console.log(`\n${title}`);
  return {
    all: row('all', entries),
    volumes: VOLUMES.map((vol) => row(`volume ${vol}`, entries.filter((entry) => entry.vol === vol))),
    strata: ['random', 'difficult'].map((stratum) => row(stratum, entries.filter((entry) => entry.stratum === stratum))),
  };
};

console.log(`=== ${half} half: ${labels.length} paragraphs, ${names.length} names ===`);
const scores: Record<string, unknown> = { strips: table('Strips', labels) };
if (locked) scores.stripsWithout = table('Strips, without the three paragraphs from locked pages', labels.filter((label) => !FROM_LOCKED.has(place(label))));

const wrongStrips = labels
  .filter((entry) => !same(strips.get(entry.id) ?? [], Array.isArray(entry.label) ? entry.label : []))
  .map((entry) => ({ at: place(entry), id: entry.id, label: say(entry.label), strip: say(strips.get(entry.id)), why: entry.reason ?? '', text: blocks.get(entry.id)!.text }));
const outcomes = labels.map((entry) => ({ at: place(entry), stratum: entry.stratum, label: say(entry.label), strip: say(strips.get(entry.id)) }));
console.log(`\nParagraphs that differ from their label: ${wrongStrips.length}`);
for (const entry of wrongStrips) console.log(`  ${entry.at}  label ${entry.label}, strip ${entry.strip}  | ${entry.why}\n      ${entry.text.slice(0, 110)}`);

// Names are scored on every paragraph of the half, as if there were no strips.
const key = (entry: { start: number; end: number }) => `${entry.start}-${entry.end}`;
const wrongNames: string[] = [];
const count = { all: 0, found: 0, wrongColour: 0, missed: 0, other: 0, seen: 0, seenFound: 0 };
const nameRows = new Map<number, { all: number; found: number }>(VOLUMES.map((vol) => [vol, { all: 0, found: 0 }]));
for (const entry of labels) {
  const block = blocks.get(entry.id)!;
  const wanted = new Map(names.filter((name) => place(name) === place(entry)).map((name) => [key(name), name]));
  const found = new Map(madhhabNames(block.text, block.spans).map((name) => [key(name), name]));
  for (const [at, name] of wanted) {
    const hit = found.get(at);
    const right = hit?.school === name.school;
    count.all++;
    nameRows.get(entry.vol)!.all++;
    if (!strips.has(entry.id)) count.seen++;
    if (right) {
      count.found++;
      nameRows.get(entry.vol)!.found++;
      if (!strips.has(entry.id)) count.seenFound++;
    } else {
      if (hit) count.wrongColour++;
      else count.missed++;
      wrongNames.push(`${place(entry)} ${name.word}: ${name.school}, ${hit ? `coloured ${hit.school}` : 'not found'}`);
    }
  }
  for (const [at, hit] of found) {
    if (wanted.has(at)) continue;
    count.other++;
    wrongNames.push(`${place(entry)} «${block.text.slice(hit.start, hit.end)}» coloured ${hit.school}, not in the key`);
  }
}
console.log(`\nNames: found ${count.found} of ${count.all} (${percent(count.found, count.all)}), missed ${count.missed}, wrong colour ${count.wrongColour}, other words coloured ${count.other}`);
for (const [vol, { all, found }] of nameRows) console.log(`  volume ${vol}: ${found} of ${all}`);
console.log(`  in paragraphs the rules leave without a strip: ${count.seenFound} of ${count.seen}`);
console.log(wrongNames.length ? `  ${wrongNames.join('\n  ')}` : '  none wrong');

// Over the whole book there is no key; these say how far the colours reach.
const spellings = new Map<string, number>();
let shared = 0;
for (const { blocks: list } of pages) {
  for (const block of list) {
    if ((strips.get(block.id)?.length ?? 0) > 1) shared++;
    for (const name of madhhabNames(block.text, block.spans)) {
      const written = `${block.text.slice(name.start, name.end)} ${name.school}`;
      spellings.set(written, (spellings.get(written) ?? 0) + 1);
    }
  }
}
console.log(`\nThe book${locked ? '' : ', its locked pages left out'}: ${blocks.size} paragraphs, ${strips.size} with a strip, ${shared} of them shared`);
const spelled = [...spellings].sort((a, b) => b[1] - a[1]);
console.log(`Every spelling the names rule colours: ${spelled.map(([written, times]) => `${written} ${times}`).join('; ')}`);

writeFileSync(join(results, `${half}.json`), JSON.stringify({ scores, outcomes, wrongStrips, names: { ...count, wrong: wrongNames }, spellings: spelled }, null, 1));
