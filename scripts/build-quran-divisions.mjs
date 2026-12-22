// Builds the rubʿ al-ḥizb table: node scripts/build-quran-divisions.mjs
//
// Run once; the output, src/quran/divisions.ts, is committed and shipped. It
// holds only āyah numbers (where each of the 240 quarters of a ḥizb begins),
// no text. Shared chapters use it to offer a tafsīr by rubʿ, ḥizb or sūrah
// (docs/plans/share-updates.md, D8), and the reader must know the boundaries
// offline, so they are bundled rather than looked up.
//
// Source: the Tanzil project's Qurʾān metadata, version 1.0, at the URL its
// documentation page (https://tanzil.net/docs/quran_metadata) links as the
// download, `quran-data.js`. There is no versioned or mirrored URL for it;
// this is the canonical one. The owner chose it (the plan's Q9) and read and
// accepted the terms in its header on 2026-12-12: copyright Tanzil.info, under
// Creative Commons Attribution 3.0, so the attribution travels with the data,
// in the generated file's header and in docs/RESOURCES.md §3. The header is
// pinned below: if Tanzil ever changes it, this fails, because what the owner
// accepted is that header and not whatever replaces it.
//
// Never executed. `quran-data.js` is JavaScript from an outside host, and the
// only way to be sure it does nothing but declare arrays is not to run it: no
// eval, no import, no vm, no `new Function`. The text is read instead. The
// table is found by its name as the file spells it, `QuranData.HizbQaurter`
// (Tanzil's spelling, "Qaurter", not a typo here), and its body must consist
// of nothing but `[surah, ayah]` pairs, the one empty `[]` that makes the
// array 1-based, and the one column comment; anything else stops the build
// with its position. The same parser reads `QuranData.Juz`, used only to
// confirm that a juzʾ is eight rubʿ in Tanzil's own data.
//
// Cross-check: the quran.com API v4, which gives every verse its
// `rub_el_hizb_number` (an actual response was read for this, not guessed:
// GET /api/v4/verses/by_chapter/{chapter} returns id, verse_key, hizb_number,
// rub_el_hizb_number, juz_number among its default fields). One request per
// sūrah and page, following `pagination.next_page` should the API page a long
// sūrah (the count is printed, not assumed), with a pause between them. Each rubʿ's first āyah is the
// first verse carrying its number, and the 240 must agree entry for entry
// with Tanzil's, or this prints every difference and fails. quran.com is
// fetched at build time only; nothing of it is shipped.
//
// Rulings: where the two disagree and the owner has settled it from the
// printed muṣḥaf, RULINGS below names the rubʿ, both sources' values as they
// stood, the value chosen, the date and the reason. A ruling applies only to
// exactly that disagreement: if either source later changes its value, or the
// two come to agree, the ruling no longer matches and the build fails until
// the owner looks again. Every disagreement without a ruling still fails.
//
// The other checks, before anything is written:
//   - exactly 240 entries, strictly increasing in muṣḥaf order;
//   - each a real āyah by the bundled muṣḥaf's `counts`
//     (public/quran/uthmani.json, built by scripts/build-quran-asset.mjs);
//   - the first is 1:1;
//   - quran.com's numbers rise by 0 or 1 from one verse to the next and cover
//     all 6,236 āyāt, and its hizb_number and juz_number are the rubʿ's
//     divided by 4 and 8 (rounded up);
//   - Tanzil's 30 juzʾ starts are every 8th rubʿ start.
//
// Requests carry a generic User-Agent and nothing else: no name, no address,
// no project.

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TANZIL_SOURCE = 'https://tanzil.net/res/text/metadata/quran-data.js';
const TANZIL_DOCS = 'https://tanzil.net/docs/quran_metadata';
const QURAN_COM = 'https://api.quran.com/api/v4/verses/by_chapter';
const USER_AGENT = 'Mozilla/5.0 (compatible; build-script)';
/** Between quran.com requests: 114 of them take about half a minute. */
const PAUSE_MS = 250;

/**
 * The header of quran-data.js as the owner read and accepted it on
 * 2026-12-12: its first three non-empty lines, trimmed, which carry the
 * title, the copyright and the licence. Only these are compared; a line added
 * below them would not be caught. A change here is a change of terms, and
 * needs the owner, not an edit to this list.
 */
const ACCEPTED_HEADER = [
  '// Quran Metadata (ver 1.0)',
  '// Copyright (C) 2008-2009 Tanzil.info',
  '// License: Creative Commons Attribution 3.0',
];
const ATTRIBUTION =
  'Quran Metadata (ver 1.0), Copyright (C) 2008-2009 Tanzil.info, licensed under Creative Commons Attribution 3.0 (https://creativecommons.org/licenses/by/3.0/)';

/**
 * Which muṣḥaf, in the source's own words. Tanzil's documentation names the
 * Medina Mushaf for its page numbers and names none for the juzʾ and ḥizb
 * partitions, so neither does this.
 */
const MUSHAF_NOTE = [
  'Which muṣḥaf: Tanzil does not say for the ḥizb quarters. Its documentation',
  `(${TANZIL_DOCS}) names the Medina Mushaf only`,
  'for its page numbers.',
];

/**
 * The owner's rulings on disagreements between Tanzil and quran.com, by rubʿ
 * number (from 1). Each states both values as they stood when ruled; see the
 * header for why a ruling that no longer matches fails rather than applies.
 */
const RULINGS = new Map([
  [
    106,
    {
      tanzil: '15:50',
      quranCom: '15:49',
      // `chosen` need not be either source's value; whatever it is, the
      // invariants run again on the table after rulings, before it is written.
      chosen: [15, 49],
      decided: '2026-12-12',
      reason:
        "the owner's printed Madani muṣḥaf puts the rubʿ sign of ḥizb 27's second quarter " +
        'at al-Ḥijr 15:49 (نبئ عبادي), page 264, as quran.com does',
    },
  ],
]);

const here = dirname(fileURLToPath(import.meta.url));
const MUSHAF = join(here, '..', 'public', 'quran', 'uthmani.json');
const TARGET = join(here, '..', 'src', 'quran', 'divisions.ts');

function fail(message) {
  console.error(`\nFAIL — ${message}`);
  process.exit(1);
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function get(url) {
  const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!response.ok) fail(`${url}: HTTP ${response.status}`);
  return response;
}

// ---- the bundled muṣḥaf's counts ------------------------------------------------

const { counts } = JSON.parse(readFileSync(MUSHAF, 'utf8'));
if (!Array.isArray(counts) || counts.length !== 114 || !counts.every((n) => Number.isInteger(n) && n > 0)) {
  fail(`${MUSHAF}: no usable "counts" (expected 114 positive integers)`);
}
const TOTAL = counts.reduce((sum, n) => sum + n, 0);
if (TOTAL !== 6236) fail(`${MUSHAF}: counts add up to ${TOTAL}, not 6236`);

/** Position of an āyah in muṣḥaf order, from 0; -1 if there is no such āyah. */
const FIRST_OF_SURAH = counts.map((_, i) => counts.slice(0, i).reduce((sum, n) => sum + n, 0));
function flatIndex(surah, ayah) {
  if (!Number.isInteger(surah) || surah < 1 || surah > 114) return -1;
  if (!Number.isInteger(ayah) || ayah < 1 || ayah > counts[surah - 1]) return -1;
  return FIRST_OF_SURAH[surah - 1] + ayah - 1;
}

// ---- Tanzil ---------------------------------------------------------------------

const tanzilResponse = await get(TANZIL_SOURCE);
const lastModified = tanzilResponse.headers.get('last-modified') ?? 'not given';
const tanzilText = await tanzilResponse.text();
const tanzilSha256 = createHash('sha256').update(tanzilText, 'utf8').digest('hex');
const fetchedOn = new Date().toISOString().slice(0, 10);

{
  const header = tanzilText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .slice(0, ACCEPTED_HEADER.length);
  if (JSON.stringify(header) !== JSON.stringify(ACCEPTED_HEADER)) {
    fail(
      `the header of ${TANZIL_SOURCE} is not the one the owner accepted:\n` +
        `  expected ${JSON.stringify(ACCEPTED_HEADER)}\n  found    ${JSON.stringify(header)}`,
    );
  }
}

/**
 * Reads `QuranData.<name> = [ … ];` out of the file's text, without running
 * it. Returns the `[surah, ayah]` pairs after the leading `[]`, the trailing
 * end marker included (Tanzil closes each partition with the first āyah after
 * the Qurʾān, `[115, 1]`).
 */
function readTable(text, name) {
  const opening = `QuranData.${name} = [`;
  const at = text.indexOf(opening);
  if (at < 0) fail(`"${opening}" is not in ${TANZIL_SOURCE}`);
  if (text.indexOf(opening, at + 1) >= 0) fail(`"${opening}" appears more than once`);
  const bodyStart = at + opening.length;
  const close = text.indexOf('\n];', bodyStart);
  if (close < 0) fail(`${name}: no closing "];" on a line of its own`);
  // The one comment the tables carry is their column legend. Anything else
  // that is not a pair is refused, a comment included.
  const body = text.slice(bodyStart, close).replace(/^[ \t]*\/\/ \[sura, aya\][ \t]*$/m, '');

  const space = /[ \t\r\n]*/y;
  const empty = /\[[ \t]*\]/y;
  const pair = /\[[ \t]*([0-9]{1,3})[ \t]*,[ \t]*([0-9]{1,3})[ \t]*\]/y;
  const comma = /,/y;
  const skip = (pattern, from) => {
    pattern.lastIndex = from;
    return pattern.exec(body) ? pattern.lastIndex : -1;
  };

  const entries = [];
  let sawEmpty = false;
  let i = skip(space, 0);
  while (i < body.length) {
    let next = skip(empty, i);
    if (next >= 0) {
      if (sawEmpty || entries.length > 0) fail(`${name}: an empty [] that is not the first entry, at ${i}`);
      sawEmpty = true;
    } else {
      pair.lastIndex = i;
      const match = pair.exec(body);
      if (!match) fail(`${name}: unexpected text at ${i}: ${JSON.stringify(body.slice(i, i + 40))}`);
      entries.push([Number(match[1]), Number(match[2])]);
      next = pair.lastIndex;
    }
    i = skip(space, next);
    if (i < body.length) {
      const afterComma = skip(comma, i);
      if (afterComma < 0) fail(`${name}: expected "," at ${i}: ${JSON.stringify(body.slice(i, i + 40))}`);
      i = skip(space, afterComma);
    }
  }
  if (!sawEmpty) fail(`${name}: no leading [] (the tables are 1-based)`);
  const end = entries.pop();
  if (!end || end[0] !== 115 || end[1] !== 1) fail(`${name}: does not end with the [115, 1] end marker`);
  return entries;
}

const rubStarts = readTable(tanzilText, 'HizbQaurter');
const juzStarts = readTable(tanzilText, 'Juz');

// ---- the invariants -------------------------------------------------------------

const key = ([surah, ayah]) => `${surah}:${ayah}`;

/**
 * The invariants, run on Tanzil's table as read and again on the table that is
 * written (after any ruling), so a ruling cannot break the order or a juzʾ.
 */
function checkTable(starts, label) {
  if (starts.length !== 240) fail(`${label} gives ${starts.length} rubʿ starts, not 240`);
  starts.forEach((start, n) => {
    if (flatIndex(...start) < 0) fail(`${label}: rubʿ ${n + 1} starts at ${key(start)}, which is not an āyah of the muṣḥaf`);
    if (n > 0 && flatIndex(...start) <= flatIndex(...starts[n - 1])) {
      fail(`${label}: rubʿ ${n + 1} (${key(start)}) does not come after rubʿ ${n} (${key(starts[n - 1])})`);
    }
  });
  if (key(starts[0]) !== '1:1') fail(`${label}: the first rubʿ starts at ${key(starts[0])}, not 1:1`);

  if (juzStarts.length !== 30) fail(`Tanzil gives ${juzStarts.length} juzʾ starts, not 30`);
  juzStarts.forEach((start, n) => {
    if (key(start) !== key(starts[n * 8])) {
      fail(`${label}: juzʾ ${n + 1} starts at ${key(start)} but rubʿ ${n * 8 + 1} at ${key(starts[n * 8])}`);
    }
  });
}
checkTable(rubStarts, 'Tanzil');

console.log(`Tanzil: 240 rubʿ starts, increasing, every one an āyah; 30 juzʾ, each 8 rubʿ`);

// ---- the cross-check: quran.com -------------------------------------------------

const crossStarts = [];
let requests = 0;
let previousRub = 0;
let verses = 0;
for (let surah = 1; surah <= 114; surah++) {
  let ayah = 0;
  for (let page = 1; page !== null; ) {
    if (surah > 1 || page > 1) await sleep(PAUSE_MS);
    const url = `${QURAN_COM}/${surah}?per_page=300&page=${page}`;
    const payload = await (await get(url)).json();
    requests++;
    if (!Array.isArray(payload.verses)) fail(`${url}: no "verses" array`);
    for (const verse of payload.verses) {
      ayah++;
      if (verse.verse_key !== `${surah}:${ayah}`) fail(`${url}: expected ${surah}:${ayah}, got ${verse.verse_key}`);
      const rub = verse.rub_el_hizb_number;
      if (!Number.isInteger(rub) || (rub !== previousRub && rub !== previousRub + 1)) {
        fail(`quran.com: ${verse.verse_key} has rubʿ ${JSON.stringify(rub)} after rubʿ ${previousRub}`);
      }
      if (verse.hizb_number !== Math.ceil(rub / 4) || verse.juz_number !== Math.ceil(rub / 8)) {
        fail(
          `quran.com: ${verse.verse_key} has rubʿ ${rub} but ḥizb ${verse.hizb_number} and juzʾ ${verse.juz_number}`,
        );
      }
      if (rub === previousRub + 1) crossStarts.push([surah, ayah]);
      previousRub = rub;
      verses++;
    }
    const next = payload.pagination?.next_page ?? null;
    page = next === null ? null : Number(next);
  }
  if (ayah !== counts[surah - 1]) fail(`quran.com: sūrah ${surah} has ${ayah} āyāt, the muṣḥaf ${counts[surah - 1]}`);
}
if (verses !== TOTAL || previousRub !== 240) {
  fail(`quran.com: ${verses} āyāt ending in rubʿ ${previousRub}, expected ${TOTAL} ending in rubʿ 240`);
}

const differences = [];
const applied = [];
const finalStarts = rubStarts.map((start) => [...start]);
for (let n = 0; n < Math.max(rubStarts.length, crossStarts.length); n++) {
  const ours = rubStarts[n] ? key(rubStarts[n]) : 'none';
  const theirs = crossStarts[n] ? key(crossStarts[n]) : 'none';
  const ruling = RULINGS.get(n + 1);
  if (ours === theirs) {
    if (ruling) differences.push(`  rubʿ ${n + 1}: the sources now agree (${ours}); the ruling of ${ruling.decided} is stale`);
    continue;
  }
  if (ruling && ruling.tanzil === ours && ruling.quranCom === theirs) {
    finalStarts[n] = [...ruling.chosen];
    applied.push(`rubʿ ${n + 1}: Tanzil ${ours}, quran.com ${theirs}; ${key(ruling.chosen)} by the owner's ruling of ${ruling.decided}`);
    continue;
  }
  differences.push(
    `  rubʿ ${n + 1}: Tanzil ${ours}, quran.com ${theirs}` +
      (ruling ? ` (the ruling of ${ruling.decided} was for Tanzil ${ruling.tanzil}, quran.com ${ruling.quranCom})` : ''),
  );
}
for (const n of RULINGS.keys()) {
  if (n < 1 || n > 240) differences.push(`  a ruling names rubʿ ${n}, which does not exist`);
}
if (differences.length > 0) {
  fail(`Tanzil and quran.com disagree on rubʿ starts with no matching ruling:\n${differences.join('\n')}`);
}
checkTable(finalStarts, 'the table after rulings');
const agreeing = 240 - applied.length;
console.log(`quran.com API v4: ${verses} āyāt in ${requests} requests; ${agreeing} of 240 rubʿ starts agree with Tanzil`);
for (const line of applied) console.log(`  ${line}`);

// ---- the generated file ---------------------------------------------------------

const lines = [
  '// GENERATED by scripts/build-quran-divisions.mjs. Do not edit by hand; run',
  '// `node scripts/build-quran-divisions.mjs` to rebuild it.',
  '//',
  `// Source: ${TANZIL_SOURCE}`,
  `// (QuranData.HizbQaurter), fetched ${fetchedOn}; Last-Modified ${lastModified};`,
  `// sha256 ${tanzilSha256}.`,
  '//',
  '// Attribution, as the source\'s header asks:',
  `//   ${ATTRIBUTION.slice(0, ATTRIBUTION.indexOf(', licensed'))},`,
  `//   ${ATTRIBUTION.slice(ATTRIBUTION.indexOf('licensed'))}.`,
  '//',
  `// Cross-checked when built against the quran.com API v4 (${QURAN_COM}/{chapter},`,
  `// each verse's rub_el_hizb_number): ${agreeing} of 240 starts agree.`,
  ...[...RULINGS].flatMap(([n, ruling]) => [
    `// Rubʿ ${n}: Tanzil ${ruling.tanzil}, quran.com ${ruling.quranCom}; ${key(ruling.chosen)} here,`,
    `//   by the owner's ruling of ${ruling.decided}: ${ruling.reason}.`,
  ]),
  '//',
  ...MUSHAF_NOTE.map((line) => `// ${line}`),
  '',
  '/**',
  ' * The first āyah of each of the 240 rubʿ al-ḥizb, in muṣḥaf order, as',
  ' * `[surah, ayah]`. A rubʿ runs to the āyah before the next start, and the',
  ' * last to the end of the muṣḥaf (114:6). A ḥizb is every 4th rubʿ (ḥizb n',
  ' * starts at rubʿ 4n − 3) and a juzʾ every 8th (juzʾ n starts at rubʿ 8n − 7),',
  ' * so these give 60 aḥzāb and 30 ajzāʾ.',
  ' */',
  'export const rubStarts: ReadonlyArray<readonly [surah: number, ayah: number]> = [',
  ...finalStarts.map(([surah, ayah]) => `  [${surah}, ${ayah}],`),
  '];',
  '',
];

writeFileSync(TARGET, lines.join('\n'), 'utf8');
console.log(`Wrote ${finalStarts.length} rubʿ starts -> src/quran/divisions.ts`);
