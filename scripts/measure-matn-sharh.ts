// How well the matn–sharḥ matcher (src/retrieval/matnSharh.ts) does on the two
// pairs of books whose notes were counted by hand (docs/plans/matn-sharh.md).
// Measurement, not a check: it prints numbers and fails nothing.
//
//   npm run measure:matn-sharh            both pairs
//   npm run measure:matn-sharh -- 1       one pair, with its peak memory
//
// Owner's PC only: turath's book files and the hand counts are in
// local-data/matn-sharh/, which is gitignored. What is printed holds block ids
// and numbers, no text of the books. The same, note by note, is written to
// local-data/results/matn-sharh/.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadTurath, type LoadedBook } from './referenceWorks';

const { matchMatnSharh } = await import('../src/retrieval/matnSharh');
const { matnFold } = await import('../src/retrieval/sharh');

const DATA = join(process.cwd(), 'local-data', 'matn-sharh');
const OUT = join(process.cwd(), 'local-data', 'results', 'matn-sharh');
const PAIRS = [
  { pair: 1, matn: 11126, sharh: 11257, counted: 'gold.json' },
  // The unseen pair was run in a folder of its own, under pair 1's file names.
  { pair: 2, matn: 30850, sharh: 9923, counted: 'pair2/run/local-data/matn-sharh/gold.json' },
];

/** One hand-counted note: its block and the matn words it explains, counted over the whole matn. */
interface Counted {
  note: string;
  matn: string;
  from: number;
  to: number;
}

const only = process.argv[2] ? Number(process.argv[2]) : null;
const megabytes = (bytes: number) => `${Math.round(bytes / 1024 / 1024)} MB`;
const book = (id: number) => loadTurath(id, String(id), '', 'matn-sharh/books');
const input = (loaded: LoadedBook) => ({ blocks: loaded.blocks, pages: [...loaded.pages.values()] });
/** The hand count names a block «page:row», as its id ends. */
const short = (id: string) => id.split(':p')[1];

mkdirSync(OUT, { recursive: true });
for (const { pair, matn, sharh, counted } of PAIRS.filter((entry) => only === null || entry.pair === only)) {
  const [matnBook, sharhBook] = [input(book(matn)), input(book(sharh))];
  globalThis.gc?.();
  const before = process.memoryUsage.rss();
  const times: number[] = [];
  const run = () => {
    const started = performance.now();
    const result = matchMatnSharh(matnBook, sharhBook);
    times.push(performance.now() - started);
    if (result.kind !== 'matched') throw new Error(`pair ${pair}: ${result.kind}`);
    return result;
  };
  const result = run();
  const peak = process.resourceUsage().maxRSS * 1024;
  for (let i = 0; i < 4; i++) run();
  const [first, ...later] = times;
  console.log(`\n=== Pair ${pair}: matn ${matn}, sharḥ ${sharh} ===`);
  console.log(`time: first ${Math.round(first)} ms, then ${later.map(Math.round).join(', ')} ms`);
  if (only !== null) console.log(`memory: ${megabytes(before)} before the first match, ${megabytes(peak)} at its peak, +${megabytes(peak - before)}`);

  // Where each paragraph starts, in words of the whole matn: what the hand count counts in.
  const starts = new Map<string, number>();
  let words = 0;
  for (const block of matnBook.blocks) {
    if (block.type === 'footnote') continue;
    starts.set(block.id, words);
    words += matnFold(block.text).split(' ').filter(Boolean).length;
  }
  const gold = JSON.parse(readFileSync(join(DATA, counted), 'utf8')) as Counted[];
  const byNote = new Map(result.notes.map((note) => [short(note.blockId), note]));
  const at = (place: { blockId: string; word: number }) => starts.get(place.blockId)! + place.word;
  const count = { confidentRight: 0, confidentWrong: 0, unsureRight: 0, unsureWrong: 0, unsureRange: 0, missed: 0 };
  let paragraphKnown = 0;
  const odd: string[] = [];
  for (const expected of gold) {
    const note = byNote.get(expected.note);
    if (!note) {
      count.missed++;
      odd.push(`missed ${expected.note}`);
      continue;
    }
    const ends = note.place ? [note.place] : [note.range!.from, note.range!.to];
    if (ends.every((place) => short(place.blockId) === expected.matn)) paragraphKnown++;
    const place = note.place && at(note.place);
    // One word before the counted words, or two after, still points at them.
    const right = place !== null && place >= expected.from - 1 && place <= expected.to + 2;
    const cell = place === null ? 'unsureRange' : `${note.certainty}${right ? 'Right' : 'Wrong'}` as const;
    count[cell]++;
    if (cell !== 'confidentRight') odd.push(`${cell} ${expected.note} by ${note.by}`);
  }
  const share = (part: number) => `${part} (${((100 * part) / gold.length).toFixed(1)}%)`;
  const confident = count.confidentRight + count.confidentWrong;
  const known = new Set(gold.map((entry) => entry.note));
  const extra = result.notes.filter((note) => !known.has(short(note.blockId)));
  console.log(`counted ${gold.length}, found ${result.notes.length}, not in the count ${extra.length}, never detected ${count.missed}`);
  console.log(`confident ${share(confident)}: right ${share(count.confidentRight)}, wrong ${count.confidentWrong}`);
  console.log(`not sure: right ${count.unsureRight}, wrong ${count.unsureWrong}, only a range ${count.unsureRange}`);
  console.log(`right paragraph known ${share(paragraphKnown)}`);
  const status = (name: string) => `${name} ${result.paragraphs.filter((paragraph) => paragraph.status === name).length}`;
  console.log(`matn paragraphs ${result.paragraphs.length}: ${['noted', 'unsure', 'printed', 'absent'].map(status).join(', ')}`);
  console.log(`  ${odd.join('\n  ')}`);
  writeFileSync(join(OUT, `pair${pair}.json`), JSON.stringify(result, null, 1));
}
