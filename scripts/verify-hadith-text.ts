// Check H: the pure ḥadīth text matcher (src/retrieval/hadithText.ts).
//
//   npm run verify:hadith-text
//
// Runs anywhere: no fixtures, no network, no browser. Built by Vite's SSR
// build like `verify:requests` and run in Node.
//
// The corpora are synthetic on purpose. The repository is public and no book
// or dataset text may be committed beyond what already is, so every "ḥadīth"
// here is a run of made-up Arabic-letter words from a seeded generator. The
// only real Arabic is the honorific formulae, which are what one case is about.
// The matcher sees letters, not meaning, so made-up words exercise exactly the
// same code a real matn does; what they cannot show is the thresholds' fit to
// real data, which is step 5's report on the owner's PC.
//
// Since lane B3 it also holds the on-device cut (`segmentSelection`), the one
// place the ḥadīth invariant is enforced, so that it is checked without
// fixtures and without downloading a model: the cut is pure, and the model
// only ever receives what the cut calls prose.

import {
  buildHadithIndex,
  candidateNumbers,
  findHadithByText,
  foldForMatch,
  INDEX_VERSION,
  alignedShare,
  FAMILY_ALIGNED_SHARE,
  isnadEnd,
  MAX_POSTINGS,
  numberHintFor,
  sameFamily,
  type HadithTextIndex,
  type IndexableEntry,
  type TextMatchOptions,
  type TextMatchResult,
  withoutVerseReferences,
} from '../src/retrieval/hadithText';
import {
  decodeIndex,
  encodeIndex,
  forgetLoadedIndexes,
  hadithIndexStatus,
  INDEX_PARTS,
  loadHadithIndexes,
  searchHadithText,
} from '../src/retrieval/hadithTextIndex';
import {
  agreement,
  agrees,
  buildHadithNumbers,
  citedWindowFor,
  findLocalHadith,
  hadithNumberingOf,
  hadithNumbersKey,
  nearCited,
  numberBreaksTies,
  POSITION_NUMBERING,
  sharhCollectionFor,
} from '../src/retrieval/hadithJson';
import {
  chooseShortQuote,
  containsShortQuote,
  findShortQuote,
  foldEntry,
  shareOfMatnByCount,
  shortQuoteIsPart,
  shortQuotePhrase,
  textMatchIsPart,
} from '../src/retrieval/hadithShortQuote';
import { hadithScopeFor } from '../src/ui/reader/hadithScope';
import { hadithInPassage } from '../src/ui/reader/translationSteps';
import { confirmationKeysToClear, confirmedChoice, hadithPassageKey, withConfirmationChange, withHadithConfirmations } from '../src/retrieval/hadithChoices';
import { choiceEntry } from '../src/retrieval/excerptUnits';
import { letterFold } from '../src/lib/arabic';
import { entityText } from '../src/quran/entityService';
import type { StorageAdapter } from '../src/platform/storage/StorageAdapter';
import type { HttpClient } from '../src/platform/http/HttpClient';
import { findShortByReference, lookupByText, lookupHadith } from '../src/retrieval/HadithSource';
import { matchBookAgainstCollection } from '../src/retrieval/hadithJsonReport';
import {
  enrichSegments,
  HADITH_BY_TEXT,
  HADITH_KEY_WOULD_HELP,
  HADITH_NEEDS_KEY,
  HADITH_QUOTED_IN_PART,
  hadithImportedMissNote,
  HADITH_UNCERTAIN_NAME,
  hadithContextNote,
  hadithNameForPart,
  hadithOfferedNote,
  hadithPartNote,
  hadithUncertainPartNote,
  hadithShortAmbiguousNote,
  hadithShortQuoteNote,
  WHOLE_HADITH_FOUND_IN,
  wholeHadithLabel,
} from '../src/retrieval/enrich';
import type { QuranLookupOptions } from '../src/retrieval/quran';
import {
  HADITH_NO_OFFLINE_SOURCE,
  segmentSelection,
  type SegmentedSelection,
  type VerifiedHadith,
} from '../src/translation/offline/segmentSelection';
import { splitSentences } from '../src/translation/offline/sentences';
import { QuranEnglish, QuranIndex } from '../src/quran/quranIndex';
import {
  inlineCandidates,
  inlineHadithEntities,
  inlineHadithScope,
  inlineHadithWindows,
  inlineReference,
  matchInlineWindows,
  ungatedWindows,
  entryApparatus,
  type InlineHadithEntity,
} from '../src/quran/inlineHadith';
import { stripApparatus } from '../src/retrieval/sharh';
import type {
  Block,
  Book,
  BlockType,
  Entity,
  HadithChoice,
  HadithIndexPart,
  HadithJsonEntry,
  HadithRecord,
  QulEntry,
  QulResource,
  TranslatedSegment,
} from '../src/types';

let passed = 0;
const failures: string[] = [];

function expect(name: string, condition: boolean, detail?: unknown): void {
  if (condition) {
    passed++;
  } else {
    failures.push(detail === undefined ? name : `${name}\n      ${JSON.stringify(detail)}`);
  }
}

// ------------------------------------------------------------- the corpus

/** mulberry32: a small seeded generator, so every run builds the same words. */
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

// Letters only, none of the ones `normalize` folds, so a word folds to itself.
const LETTERS = 'بتثجحخدذرزسشصضطظعغفقكلمنهوي';
const random = generator(20261122);

function word(): string {
  const length = 3 + Math.floor(random() * 4);
  let out = '';
  for (let i = 0; i < length; i++) out += LETTERS[Math.floor(random() * LETTERS.length)];
  return out;
}

function words(count: number): string[] {
  return Array.from({ length: count }, word);
}

const text = (parts: readonly string[]) => parts.join(' ');

// A filler collection, so a query always has unrelated ḥadīth beside it.
function filler(from: number, count: number): IndexableEntry[] {
  return Array.from({ length: count }, (_, i) => ({
    number: from + i,
    arabic: text(words(20 + Math.floor(random() * 30))),
  }));
}

const matnA = words(30);
const matnB = words(26);
const shared = words(14);
const familyOne = [...words(12), ...shared, ...words(12)];
const familyTwo = [...words(12), ...shared, ...words(12)];
const honorificMatn = [...words(8), 'صلى', 'الله', 'عليه', 'وسلم', ...words(10)];
const repeated = words(24);
const chains = [words(7), words(7), words(7)];
const formula = ['قال', 'رسول', 'الله', 'صلى', 'الله', 'عليه', 'وسلم'];
const common = words(4);

const alpha: IndexableEntry[] = [
  ...filler(1, 9),
  { number: 10, arabic: text([...chains[0], ...repeated]) },
  { number: 11, arabic: text(matnA) },
  { number: 12, arabic: text(honorificMatn) },
  ...filler(13, 7),
  { number: 20, arabic: text([...chains[1], ...repeated]) },
  ...filler(21, 9),
  { number: 30, arabic: text([...chains[2], ...repeated]) },
  ...filler(31, 69),
  { number: 100, arabic: text(familyOne) },
  ...filler(101, 99),
  { number: 200, arabic: text(familyTwo) },
  { number: 201, arabic: text([...formula, ...words(12)]) },
  { number: 202, arabic: text([...formula, ...words(12)]) },
  { number: 203, arabic: text([...formula, ...words(12)]) },
  // Under four words: indexed as nothing, matched by nothing.
  { number: 204, arabic: text(words(3)) },
  { number: 205, arabic: text(words(1)) },
  { number: 206, arabic: '' },
];
// Past the posting cap: one phrase in more than MAX_POSTINGS ḥadīth.
for (let i = 0; i <= MAX_POSTINGS; i++) {
  alpha.push({ number: 300 + i, arabic: text([...words(6), ...common, ...words(6)]) });
}

const beta: IndexableEntry[] = [
  ...filler(1, 40),
  // matnB is in both collections: one family, two collections.
  { number: 41, arabic: text(matnB) },
  ...filler(42, 20),
];
const gamma: IndexableEntry[] = [
  ...filler(1, 4),
  { number: 5, arabic: text(matnB) },
  ...filler(6, 10),
];

const arabicByCollection = new Map<string, Map<number, string>>([
  ['alpha', new Map(alpha.map((e) => [e.number, e.arabic]))],
  ['beta', new Map(beta.map((e) => [e.number, e.arabic]))],
  ['gamma', new Map(gamma.map((e) => [e.number, e.arabic]))],
]);
const arabicOf = (collection: string, number: number) =>
  arabicByCollection.get(collection)?.get(number);

let chunks = 0;
const indexAlpha = await buildHadithIndex('alpha', alpha, {
  onChunk: () => {
    chunks++;
  },
});
const indexBeta = await buildHadithIndex('beta', beta);
const indexGamma = await buildHadithIndex('gamma', gamma);

function find(
  indexes: HadithTextIndex[],
  query: string,
  options: Partial<TextMatchOptions> = {},
): TextMatchResult {
  // The two-phase contract: the numbers `candidateNumbers` names are the only
  // Arabic the matcher may ask for.
  const allowed = candidateNumbers(indexes, query, options.mode ?? 'segment');
  return findHadithByText(indexes, query, {
    mode: 'segment',
    ...options,
    arabicOf: (collection, number) => {
      if (!allowed.get(collection)?.includes(number)) {
        failures.push(`arabicOf asked for ${collection}:${number}, not named by candidateNumbers`);
      }
      return arabicOf(collection, number);
    },
  });
}

const foldedIsnadEnd = (input: string) => isnadEnd(foldForMatch(input).words);

const chosenId = (result: TextMatchResult) =>
  result.chosen ? `${result.chosen.collection}:${result.chosen.number}` : null;

// ------------------------------------------------------------------ the index

expect('index carries INDEX_VERSION', indexAlpha.version === INDEX_VERSION);
expect('index records its entry count', indexAlpha.entries === alpha.length);
expect('index keys are sorted', indexAlpha.keys.every((key, i, all) => i === 0 || all[i - 1] <= key));
expect('keys and values are the same length', indexAlpha.keys.length === indexAlpha.values.length);
{
  const again = await buildHadithIndex('alpha', alpha);
  expect(
    'the build is deterministic',
    again.keys.every((key, i) => key === indexAlpha.keys[i]) &&
      again.values.every((value, i) => value === indexAlpha.values[i]),
  );
}
// Under BUILD_CHUNK, so never called here; the case with a corpus past it is at the end of the file.
expect('onChunk: not called under BUILD_CHUNK ḥadīth', chunks === 0 && alpha.length < 500, chunks);
{
  const numbers = new Set([...indexAlpha.values].map((value) => value >>> 16));
  expect('entries under four words leave no posting', ![204, 205, 206].some((n) => numbers.has(n)));
}
{
  // The phrase in MAX_POSTINGS + 1 ḥadīth is gone; the ḥadīth themselves stay
  // findable by their other windows.
  // The phrase sits at word 6 of each; its window there must have no posting,
  // while the window before it (unique words) keeps one.
  const values = new Set(indexAlpha.values);
  const capped = Array.from({ length: MAX_POSTINGS + 1 }, (_, i) => (((300 + i) << 16) | 6) >>> 0);
  expect('a window in more than MAX_POSTINGS ḥadīth is dropped', capped.every((v) => !values.has(v)));
  expect('a window in one ḥadīth is kept', values.has(((300 << 16) | 0) >>> 0));
  const result = find([indexAlpha], text([...alpha.find((e) => e.number === 310)!.arabic.split(' ')]));
  expect('a ḥadīth holding the capped phrase is still found by its other words', chosenId(result) === 'alpha:310', result);
}

// ------------------------------------------------------------------ the fold

{
  const input = 'قال ﷺ: «إنما» صلى الله عليه وسلم يا رضي الله عنهما ثم';
  const folded = foldForMatch(input);
  const all = letterFold(input).split(' ');
  expect(
    'fold: the word map leads back to the folded words',
    folded.words.every((w, k) => all[folded.source[k]] === w),
    folded,
  );
  expect(
    'fold: honorifics and the ligature are gone',
    folded.words.join(' ') === 'قال انما يا ثم',
    folded.words,
  );
}

// ------------------------------------------------------------ approved cases

{
  const result = find([indexAlpha], text(matnA));
  expect('bare matn: found', chosenId(result) === 'alpha:11', result);
  expect('bare matn: whole query covered', result.chosen?.coverage === 1, result.chosen);
  expect('bare matn: whole ḥadīth covered', result.chosen?.coverageOfEntry === 1, result.chosen);
}
{
  const result = find([indexAlpha], `${text(formula)}: ${text(matnA)}`);
  expect('lead-in formula before the matn: found', chosenId(result) === 'alpha:11', result);
}
{
  const prose = `${text(words(25))} ${text(matnA)} ${text(words(25))}`;
  const result = find([indexAlpha], prose, { mode: 'scan' });
  expect('woven into prose (scan mode): found', chosenId(result) === 'alpha:11', result);
  const segment = find([indexAlpha], prose, { mode: 'segment' });
  expect('woven into prose (segment mode): coverage too low', segment.chosen === null, segment.chosen);
}
{
  const withLigature = text([...honorificMatn.slice(0, 8), 'ﷺ', ...honorificMatn.slice(12)]);
  const result = find([indexAlpha], withLigature);
  expect('ﷺ against the spelled-out formula: found', chosenId(result) === 'alpha:12', result);
  expect('ﷺ against the spelled-out formula: fully covered', result.chosen?.coverage === 1, result.chosen);
}
{
  const gapped = [...matnA.slice(0, 13), ...matnA.slice(16)];
  const result = find([indexAlpha], text(gapped));
  expect('three words missing mid-matn: found', chosenId(result) === 'alpha:11', result);
}
{
  const prefix = matnA.slice(0, 18);
  const result = find([indexAlpha], text(prefix));
  expect('a quoted opening: found', chosenId(result) === 'alpha:11', result);
  expect(
    'a quoted opening: partial of the ḥadīth',
    (result.chosen?.coverageOfEntry ?? 1) < 0.7 && (result.chosen?.coverageOfMatn ?? 1) < 0.7,
    result.chosen,
  );
  expect('the whole matn: its matn fully covered', find([indexAlpha], text(matnA)).chosen?.coverageOfMatn === 1);
}
{
  // 21 words then 9: the chain keeps order, so only the longer part counts.
  const reordered = [...matnA.slice(9), ...matnA.slice(0, 9)];
  const result = find([indexAlpha], text(reordered));
  expect('reordered: found on the ordered part', chosenId(result) === 'alpha:11', result);
  expect(
    'reordered: coverage is the ordered part only',
    Math.abs((result.chosen?.coverage ?? 0) - 21 / 30) < 1e-9,
    result.chosen,
  );
  const halves = [...matnA.slice(15), ...matnA.slice(0, 15)];
  expect('reordered halves: neither half covers enough', find([indexAlpha], text(halves)).chosen === null);
}
{
  const result = find([indexAlpha], text(formula));
  expect('formula only: no match', result.chosen === null && !result.ambiguous, result);
}
{
  const result = find([indexAlpha, indexBeta, indexGamma], text(matnB));
  expect('one family in two collections: none in alpha, so beta (listed first)', chosenId(result) === 'beta:41', result);
  expect(
    'one family in two collections: gamma is in `also`',
    result.also.length === 1 && result.also[0].collection === 'gamma' && result.also[0].number === 5,
    result.also,
  );
  expect('one family in two collections: not ambiguous', !result.ambiguous);
  const reversed = find([indexGamma, indexBeta], text(matnB));
  expect('one family: the caller’s order is the priority', chosenId(reversed) === 'gamma:5', reversed);
}
{
  const result = find([indexAlpha], text(shared));
  expect('two families sharing a wording: ambiguous', result.ambiguous && result.chosen === null, result);
  expect(
    'two families sharing a wording: both named',
    result.contenders.map((c) => c.number).sort((a, b) => a - b).join() === '100,200',
    result.contenders,
  );
}
{
  const result = find([indexAlpha], text(matnA.slice(0, 5)));
  expect('under the minimum run: no match', result.chosen === null && result.candidates.length === 0, result);
}
{
  // A hand-built index whose keys are the query's own windows, pointing at a
  // ḥadīth with other words: every hash "hits" and the word check refuses all.
  const query = words(12);
  const target = 11;
  const forged = await buildHadithIndex('alpha', [{ number: target, arabic: text(query) }]);
  const result = findHadithByText([forged], text(query), {
    mode: 'segment',
    arabicOf: (collection, number) => arabicOf(collection, number),
  });
  expect('forced hash collision: refused by the word check', result.chosen === null, result.chosen);
}

// ------------------------------------------------------------------ new cases

{
  // One matn under three numbers, each with its own isnād.
  const withChain = find([indexAlpha], text([...chains[1], ...repeated]));
  expect('repetitions: the printed isnād picks its own', chosenId(withChain) === 'alpha:20', withChain);
  expect('repetitions: two others counted', withChain.repetitions === 2, withChain.repetitions);
  expect(
    'repetitions: the family lists all three, the chosen first',
    withChain.family[0] === withChain.chosen &&
      withChain.family.map((m) => m.number).sort((a, b) => a - b).join() === '10,20,30',
    withChain.family.map((m) => m.number),
  );

  const bare = find([indexAlpha], text(repeated));
  expect('repetitions, no isnād, no hint: the lowest number', chosenId(bare) === 'alpha:10', bare);
  const near30 = find([indexAlpha], text(repeated), { hints: [{ collection: 'alpha', number: 29, inDatasetNumbering: true }] });
  expect('repetitions, no isnād: the member nearest the hint', chosenId(near30) === 'alpha:30', near30);
  const far = find([indexAlpha], text(repeated), { hints: [{ collection: 'alpha', number: 330, inDatasetNumbering: true }] });
  expect('a hint 300 away still orders the family', chosenId(far) === 'alpha:30', far);
  const otherCollection = find([indexAlpha], text(repeated), { hints: [{ collection: 'beta', number: 29, inDatasetNumbering: true }] });
  expect('a hint for another collection orders nothing here', chosenId(otherCollection) === 'alpha:10', otherCollection);
}
{
  const unrelated = text(words(20));
  const result = find([indexAlpha], unrelated, { hints: [{ collection: 'alpha', number: 11, inDatasetNumbering: true }] });
  expect('a hint never makes a no-match a match', result.chosen === null && result.candidates.length === 0, result);
}
{
  const near100 = find([indexAlpha], text(shared), { hints: [{ collection: 'alpha', number: 105, inDatasetNumbering: true }] });
  expect('ambiguous, one family within ±10 of the hint and agreeing: chosen', chosenId(near100) === 'alpha:100', near100);
  const between = find([indexAlpha], text(shared), { hints: [{ collection: 'alpha', number: 150, inDatasetNumbering: true }] });
  expect('ambiguous, the hint near neither: still ambiguous', between.ambiguous && between.chosen === null, between);
  // The owner's answer (2026-11-22): a number not in the dataset's numbering
  // (a printed Bukhārī or Muslim number) never settles two ḥadīth.
  const printed = find([indexAlpha], text(shared), { hints: [{ collection: 'alpha', number: 105, inDatasetNumbering: false }] });
  expect('ambiguous, a hint outside the dataset numbering settles nothing', printed.ambiguous && printed.chosen === null, printed);
  const orders = find([indexAlpha], text(repeated), { hints: [{ collection: 'alpha', number: 29, inDatasetNumbering: false }] });
  expect('a hint outside the dataset numbering still orders one ḥadīth’s copies', chosenId(orders) === 'alpha:30', orders);
}
{
  const result = find([indexBeta, indexGamma], text(matnA));
  expect('a scope without the right collection: no match, not a wrong one', result.chosen === null && !result.ambiguous, result);
}
{
  const tiny = alpha.find((e) => e.number === 204)!.arabic;
  const result = find([indexAlpha], tiny);
  expect('a ḥadīth under four words is matched by nothing', result.chosen === null, result);
}
{
  // Apparatus the dataset cannot contain, enough to sink the coverage: the
  // stripped retry finds it.
  const takhrij = `${text(matnA.slice(0, 12))} رواه ${text(words(14))}`;
  const result = find([indexAlpha], takhrij);
  expect('a takhrīj tail: found on the stripped retry', chosenId(result) === 'alpha:11' && result.stripped, result);
}
{
  // FOUND_ISSUES 126: a sharḥ prints «(سورة: رقم)» after a verse quoted
  // inside the ḥadīth. Each reference here falls between every third word,
  // so no four words of the matn stand together as printed; the pass with
  // the references left out finds it. No word() call: the fixtures after
  // this block keep their random words.
  const quoted: string[] = [];
  matnA.slice(0, 18).forEach((w, i) => {
    quoted.push(w);
    if (i % 3 === 2) quoted.push('(البقرة: ٢٥٥)');
  });
  const result = find([indexAlpha], text(quoted));
  expect('126: a quotation broken by printed verse references is found with them left out', chosenId(result) === 'alpha:11' && !result.stripped, result);
  const left = [
    withoutVerseReferences('قوله (إِنِّي سَقِيمٌ) (الصافات: ٨٩) وقوله'),
    withoutVerseReferences('(آل عمران:7) و(البخاري: ٣٣٥٨)'),
  ];
  expect(
    '126: only a parenthesis of a name, a colon and up to three digits is left out',
    JSON.stringify(left) === JSON.stringify(['قوله (إِنِّي سَقِيمٌ)   وقوله', '  و(البخاري: ٣٣٥٨)']),
    left,
  );
}

{
  // Two ḥadīth under one chain of narrators. The transmission words are real
  // (they are what `isnadEnd` reads); the names and both matns are made up.
  const chain = ['حدثنا', ...words(3), 'قال', 'حدثنا', ...words(2), 'عن', ...words(2), 'عن', ...words(2), 'قال'];
  const matnX = words(20);
  const matnY = words(20);
  const delta: IndexableEntry[] = [
    ...filler(1, 10),
    { number: 11, arabic: text([...chain, ...matnX]) },
    { number: 12, arabic: text([...chain, ...matnY]) },
    ...filler(13, 10),
  ];
  const indexDelta = await buildHadithIndex('delta', delta);
  arabicByCollection.set('delta', new Map(delta.map((e) => [e.number, e.arabic])));

  expect('isnadEnd: the matn starts after the closer past the last link', foldedIsnadEnd(text([...chain, ...matnX])) === chain.length);
  expect('isnadEnd: a matn opening without a chain has none', foldedIsnadEnd(text(['نهى', 'رسول', 'الله', 'عن', ...words(8)])) === 0);

  const chainOnly = find([indexDelta], text(chain));
  expect('the isnād alone proves no ḥadīth', chainOnly.chosen === null && chainOnly.candidates.length === 0, chainOnly);
  const chainAndOpening = find([indexDelta], text([...chain, ...matnY.slice(0, 8)]));
  expect('isnād plus the opening of the matn: that ḥadīth', chosenId(chainAndOpening) === 'delta:12', chainAndOpening);
  const matnOnly = find([indexDelta], text(matnY));
  expect('the matn without the collection’s isnād: its matn is wholly covered', matnOnly.chosen?.coverageOfMatn === 1 && (matnOnly.chosen?.coverageOfEntry ?? 1) < 1, matnOnly.chosen);
  const chainAndLittle = find([indexDelta], text([...chain, ...matnY.slice(0, 4)]));
  expect('isnād plus under MIN_MATN_WORDS of matn: refused', chainAndLittle.chosen === null && chainAndLittle.candidates.length === 0, chainAndLittle);
}

{
  // One ḥadīth in two collections, each under its own chain of narrators and
  // worded a little differently: Riyāḍ 53 and Muslim's copy of it on the
  // owner's data (FOUND_ISSUES 110), where a quotation both hold came back as
  // "matches more than one ḥadīth". Each entry is about half chain, so half of
  // the ten shingles `agreement` samples across an entry fall in a chain the
  // other entry does not have, and the two never reached MIN_AGREEMENT as
  // wholes. The chain words are real (`isnadEnd` reads them); the names and
  // the matn are made up.
  const chainOne = ['وعن', ...words(4), 'عن', ...words(5), 'عن', ...words(4), 'ان', 'رسول', 'الله'];
  const chainTwo = ['حدثنا', ...words(4), 'حدثنا', ...words(5), 'عن', ...words(5), 'عن', ...words(4), 'قال', 'قال', 'رسول', 'الله'];
  const core = words(24);
  const reworded = [...core.slice(0, 16), ...words(4), ...core.slice(20)];
  const epsilon: IndexableEntry[] = [...filler(1, 4), { number: 5, arabic: text([...chainOne, ...core]) }, ...filler(6, 4)];
  const zeta: IndexableEntry[] = [...filler(1, 8), { number: 9, arabic: text([...chainTwo, ...reworded]) }, ...filler(10, 4)];
  const indexEpsilon = await buildHadithIndex('epsilon', epsilon);
  const indexZeta = await buildHadithIndex('zeta', zeta);
  arabicByCollection.set('epsilon', new Map(epsilon.map((e) => [e.number, e.arabic])));
  arabicByCollection.set('zeta', new Map(zeta.map((e) => [e.number, e.arabic])));

  expect('isnadEnd reads both chains to their end',
    foldedIsnadEnd(epsilon[4].arabic) === chainOne.length && foldedIsnadEnd(zeta[8].arabic) === chainTwo.length);
  expect('one matn under two chains is one family', sameFamily(epsilon[4].arabic, zeta[8].arabic));
  expect('two matns under those chains are not',
    !sameFamily(text([...chainOne, ...words(24)]), text([...chainTwo, ...words(24)])));
  // Too little matn past the chain to compare. Twelve words, one short of
  // the floor, are the same twelve here and still not called one ḥadīth: at
  // that length a shared closing sentence would be enough (the review).
  expect('nor two entries with almost no matn past their chains',
    !sameFamily(text([...chainOne, ...core.slice(0, 5)]), text([...chainTwo, ...core.slice(0, 5)])));
  expect('nor two entries with twelve words past their chains, even the same twelve',
    !sameFamily(text([...chainOne, ...core.slice(0, 12)]), text([...chainTwo, ...core.slice(0, 12)])));
  expect('thirteen words past the chain are enough to compare',
    sameFamily(text([...chainOne, ...core.slice(0, 13)]), text([...chainTwo, ...core.slice(0, 13)])));
  // A long report whose last sentence a different, short one shares: the
  // short one's matn is nearly all in the long one, the long one's is not in it.
  {
    const closing = words(9);
    const long = text([...chainOne, ...words(30), ...closing]);
    const short = text([...chainTwo, ...words(3), ...closing]);
    expect('a different report sharing only a closing sentence stays apart', !sameFamily(long, short));
  }

  const quoted = find([indexEpsilon, indexZeta], text(core.slice(4, 12)));
  expect('a quotation both copies hold is that ḥadīth, not an ambiguity',
    chosenId(quoted) === 'epsilon:5' && !quoted.ambiguous && quoted.also.map((c) => c.collection).join() === 'zeta', quoted);
}

{
  // One ḥadīth printed twice with a word changed every few words: Riyāḍ 599
  // and 608 on the owner's data (FOUND_ISSUES 123), where the sharḥ's whole
  // matn block came back as "matches more than one ḥadīth". Six of the
  // thirty-two words differ, so only the eleven-word run in the middle keeps
  // any four-word window (8 of 29) and neither of the first two tests can
  // agree; twenty-six of the thirty-two are shared in order. Before 123
  // these were two families, and a quotation of that run was ambiguous.
  const chain = ['وعن', ...words(4), 'عن', ...words(5), 'ان', 'رسول', 'الله'];
  const core = words(32);
  // The second printing, and every other report below, under another chain:
  // a shared chain would agree as whole texts and prove nothing here.
  const chainTwo = ['حدثنا', ...words(4), 'عن', ...words(5), 'عن', ...words(4), 'قال', 'قال', 'رسول', 'الله'];
  const change = (positions: readonly number[]) => core.map((word, i) => (positions.includes(i) ? words(1)[0] : word));
  const second = change([3, 7, 19, 23, 27, 31]);
  const first = text([...chain, ...core]);
  const reworded = text([...chainTwo, ...second]);
  expect('the two printings do not agree by their four-word windows, either way',
    !agrees(agreement(text(core), text(second))) && !agrees(agreement(text(second), text(core))),
    [agreement(text(core), text(second)), agreement(text(second), text(core))]);
  expect('alignedShare: twenty-six of thirty-two words in order', alignedShare(core, second) === 26 / 32, alignedShare(core, second));
  expect('alignedShare is the same either way round', alignedShare(second, core) === 26 / 32);
  expect('one matn with six words of thirty-two changed is one family', sameFamily(first, reworded));
  // Under the line: nine changed words leave 23/32 = 0.72.
  const further = change([0, 3, 7, 11, 15, 19, 23, 27, 31]);
  expect('nine changed words of thirty-two are under FAMILY_ALIGNED_SHARE and stay apart',
    alignedShare(core, further) === 23 / 32 && 23 / 32 < FAMILY_ALIGNED_SHARE && !sameFamily(first, text([...chainTwo, ...further])));
  // The share is of the LONGER matn. A shorter report whose every word is in
  // the long one, in order, is under half of it: two ḥadīth.
  const inside = [...core.slice(0, 5), ...core.slice(9, 13), ...core.slice(17, 22)];
  expect('a shorter report whose words all lie in a longer one, with gaps, stays apart',
    alignedShare(core, inside) === 14 / 32 && !sameFamily(first, text([...chainTwo, ...inside])));
  expect('two different matns of one length share nothing', alignedShare(words(32), words(32)) === 0);
  expect('alignedShare of nothing is 0', alignedShare([], []) === 0);

  const eta: IndexableEntry[] = [...filler(1, 3), { number: 4, arabic: first }, ...filler(5, 4), { number: 9, arabic: reworded }, ...filler(10, 3)];
  const indexEta = await buildHadithIndex('eta', eta);
  arabicByCollection.set('eta', new Map(eta.map((e) => [e.number, e.arabic])));
  // The eleven words both printings hold alike: each covers the quotation
  // whole, so nothing but the family test can tell one ḥadīth from two.
  const run = find([indexEta], text(core.slice(8, 19)));
  expect('a quotation both printings hold is that ḥadīth with one repetition, not an ambiguity',
    chosenId(run) === 'eta:4' && !run.ambiguous && run.repetitions === 1, run);
  // A second ḥadīth that shares the run and little else is still a rival.
  const other = text([...chainTwo, ...words(10), ...core.slice(8, 19), ...words(11)]);
  const theta: IndexableEntry[] = [...filler(1, 3), { number: 4, arabic: first }, ...filler(5, 4), { number: 9, arabic: other }, ...filler(10, 3)];
  const indexTheta = await buildHadithIndex('theta', theta);
  arabicByCollection.set('theta', new Map(theta.map((e) => [e.number, e.arabic])));
  const rival = find([indexTheta], text(core.slice(8, 19)));
  expect('a different ḥadīth of the same length holding the same run stays a second family: ambiguous',
    rival.ambiguous && rival.chosen === null && alignedShare(core, [...words(10), ...core.slice(8, 19), ...words(11)]) === 11 / 32, rival);
}

{
  // FOUND_ISSUES 125: a choice the search cannot stand behind says so. The
  // shape of six of the ten wrong choices measured on the owner's Riyāḍ
  // sharḥ (Riyāḍ 128 given for 1026): the right entry's chain is read to the
  // end of «قال قال رسول الله», so of the quotation only five words are its
  // matn and it is refused (MIN_MATN_WORDS); the rival opens with an ordinal
  // and «عنه», has no chain to `isnadEnd`, and counts the formula as matn.
  const formulaHead = ['قال', 'رسول', 'الله'];
  const opening = words(5);
  const right = text(['وعن', ...words(3), 'عن', ...words(4), 'قال', 'قال', 'رسول', 'الله', ...opening, ...words(16)]);
  const rivalEntry = text(['الثاني', 'عشر', 'عنه', 'قال', 'قال', 'رسول', 'الله', ...opening.slice(0, 4), ...words(18)]);
  // Eleven words of a third entry that nothing else holds, and a sentence two others share.
  const unique = words(11);
  const sentence = words(9);
  const tail = words(2);
  const holder = text([...words(6), ...sentence, ...tail, ...words(10)]);
  const sharer = text([...words(14), ...sentence, ...words(12)]);
  // A report with no chain, its quotation the formula and then seven or eight words.
  const eight = words(8);
  const bare = text([...words(4), ...formulaHead, ...eight, ...words(9)]);
  const iota: IndexableEntry[] = [
    ...filler(1, 4),
    { number: 5, arabic: right },
    ...filler(6, 6),
    { number: 12, arabic: rivalEntry },
    { number: 13, arabic: text([...words(5), ...unique, ...words(7)]) },
    { number: 14, arabic: holder },
    { number: 15, arabic: sharer },
    { number: 16, arabic: bare },
    ...filler(17, 4),
  ];
  const indexIota = await buildHadithIndex('iota', iota);
  arabicByCollection.set('iota', new Map(iota.map((e) => [e.number, e.arabic])));

  const formulaQuote = find([indexIota], text([...formulaHead, ...opening]));
  expect('125: a quotation that opens with the formula is still given the rival, as before (what is chosen does not change)',
    chosenId(formulaQuote) === 'iota:12' && formulaQuote.chosen?.proofWords === 4, formulaQuote.chosen);
  expect('125: …and the choice is not confident: four of its matched words are not the formula',
    formulaQuote.confident === false, formulaQuote.confident);
  expect('125: …and the entry refused only for too few words past its chain is offered beside it',
    (formulaQuote.alternatives ?? []).map((c) => `${c.collection}:${c.number}`).join() === 'iota:5', formulaQuote.alternatives);

  const plain = find([indexIota], text(unique));
  expect('125: eleven words one entry alone holds, none of them the formula: confident, nothing else offered',
    chosenId(plain) === 'iota:13' && plain.confident === true && (plain.alternatives ?? []).length === 0 && plain.chosen?.proofWords === 11, plain);

  const near = find([indexIota], text([...sentence, ...tail]));
  expect('125: a rival of another family within two words is not an ambiguity (the choice stands)…',
    chosenId(near) === 'iota:14' && !near.ambiguous, near);
  expect('125: …but the choice is not confident, and the rival is offered',
    near.confident === false && (near.alternatives ?? []).map((c) => `${c.collection}:${c.number}`).join() === 'iota:15', near);

  const seven = find([indexIota], text([...formulaHead, ...eight.slice(0, 7)]));
  const full = find([indexIota], text([...formulaHead, ...eight]));
  expect('125: seven words past the formula are under CONFIDENT_PROOF_WORDS; eight are enough',
    chosenId(seven) === 'iota:16' && seven.chosen?.proofWords === 7 && seven.confident === false &&
      chosenId(full) === 'iota:16' && full.chosen?.proofWords === 8 && full.confident === true,
    [seven.chosen, seven.confident, full.chosen, full.confident]);

  const nothing = find([indexIota], text(words(10)));
  expect('125: nothing chosen is never confident', nothing.chosen === null && nothing.confident === false && (nothing.alternatives ?? []).length === 0);
}

{
  // The cap across the scope: a phrase in 13 ḥadīth of each of two collections
  // is under MAX_POSTINGS in each and over it in both together.
  const phrase = words(8);
  const sharing = (from: number): IndexableEntry[] =>
    Array.from({ length: 13 }, (_, i) => ({
      number: from + i,
      arabic: text([...words(6), ...phrase, ...words(6)]),
    }));
  const indexEps = await buildHadithIndex('eps', [...filler(1, 20), ...sharing(21)]);
  const indexZeta = await buildHadithIndex('zeta', [...filler(1, 20), ...sharing(21)]);
  const named = (indexes: HadithTextIndex[]) =>
    [...candidateNumbers(indexes, text(phrase), 'segment').values()].reduce((n, list) => n + list.length, 0);
  expect('scope cap: the phrase names candidates in one collection', named([indexEps]) === 13, named([indexEps]));
  expect('scope cap: and in the other alone', named([indexZeta]) === 13, named([indexZeta]));
  expect('scope cap: over MAX_POSTINGS across both, it names none', named([indexEps, indexZeta]) === 0, named([indexEps, indexZeta]));
}
{
  // `onChunk` across a corpus past BUILD_CHUNK twice.
  const calls: number[] = [];
  await buildHadithIndex('big', filler(1, 1200), {
    onChunk: (done) => {
      calls.push(done);
    },
  });
  expect('onChunk: called after each 500 ḥadīth, with the count done', calls.join() === '500,1000', calls);
}

// ------------------------------------------------------- stored (step 3)

{
  // encode → JSON → decode: the whole-tablet transfer writes rows as NDJSON.
  const parts = encodeIndex(indexAlpha, 123);
  expect('encode: sixteen parts', parts.length === INDEX_PARTS);
  expect('encode: part 0 carries the counts and build time', parts[0].positions === indexAlpha.keys.length && parts[0].builtMs === 123 && parts[0].entries === alpha.length);
  const throughJson = JSON.parse(JSON.stringify(parts)) as HadithIndexPart[];
  const decoded = decodeIndex('alpha', throughJson);
  expect(
    'decode: the same arrays after a JSON round trip',
    decoded !== null &&
      decoded.keys.length === indexAlpha.keys.length &&
      decoded.keys.every((key, i) => key === indexAlpha.keys[i]) &&
      decoded.values.every((value, i) => value === indexAlpha.values[i]),
  );
  expect(
    'decode: the same answers from the decoded index',
    decoded !== null && chosenId(find([decoded], text(matnA))) === 'alpha:11',
  );
  expect('decode: a part of another version is refused', decodeIndex('alpha', throughJson.map((p, i) => (i === 3 ? { ...p, v: INDEX_VERSION + 1 } : p))) === null);
  expect('decode: a missing part is refused', decodeIndex('alpha', throughJson.map((p, i) => (i === 5 ? undefined : p))) === null);
  expect('decode: another collection’s parts are refused', decodeIndex('beta', throughJson) === null);
  expect('decode: a part holding another part’s keys is refused', decodeIndex('alpha', throughJson.map((p, i) => (i === 1 ? { ...throughJson[2], part: 1 } : p))) === null);
}
{
  // The loader over an in-memory store: only the QUL methods it uses. The cast
  // is the check's, not the app's: the adapter interface has ninety methods and
  // a missing one would throw loudly here, which is what a check wants.
  const resources = new Map<string, QulResource>();
  const rows = new Map<string, QulEntry>();
  const cachedHadiths = new Map<string, HadithRecord>();
  let reads = 0;
  const storage = {
    async listQulResources() {
      return [...resources.values()];
    },
    async putQulResource(resource: QulResource) {
      resources.set(resource.id, resource);
    },
    async deleteQulResource(id: string) {
      for (const key of [...rows.keys()]) if (rows.get(key)!.resourceId === id) rows.delete(key);
      resources.delete(id);
    },
    async putQulEntries(entries: QulEntry[]) {
      for (const entry of entries) rows.set(entry.id, entry);
    },
    async getQulEntry(resourceId: string, key: string) {
      return rows.get(`${resourceId}|${key}`);
    },
    // lookupHadith reads the cache first; empty unless a case puts a record in.
    async getHadith(reference: string) {
      return cachedHadiths.get(reference);
    },
    async getQulEntries(resourceId: string, keys: string[]) {
      reads++;
      return keys.map((key) => rows.get(`${resourceId}|${key}`)).filter((row): row is QulEntry => row !== undefined);
    },
  } as unknown as StorageAdapter;

  // A collection imported before the index existed: ḥadīth rows, no parts.
  const resource: QulResource = {
    id: 'qul-old', kind: 'hadith-json', name: 'alpha', fileName: 'alpha.json', byteSize: 0,
    entryCount: alpha.length, format: 'json', importedAt: 1, collection: 'alpha',
  };
  await storage.putQulResource(resource);
  // Numbers 1..n so the loader's read-back by number finds every row.
  const numbered = alpha.map((entry, i) => ({ ...entry, number: i + 1 }));
  await storage.putQulEntries(
    numbered.map((entry) => ({
      id: `qul-old|alpha:${entry.number}`,
      resourceId: 'qul-old',
      key: `alpha:${entry.number}`,
      value: { t: 'hadith-json', number: entry.number, idInBook: entry.number, chapterId: 0, chapterEnglish: '', narrator: '', text: 'english', arabic: entry.arabic },
    })),
  );
  expect('status: an old import has no index', (await hadithIndexStatus(storage, resource)).built === false);

  forgetLoadedIndexes();
  const stages = new Set<string>();
  const [first] = await loadHadithIndexes(storage, ['alpha', 'missing'], (p) => stages.add(p.stage));
  expect('self-heal: the old import is read back and indexed', first?.index.keys.length === (await buildHadithIndex('alpha', numbered)).keys.length);
  expect('self-heal: progress reports reading', stages.has('reading'));
  const status = await hadithIndexStatus(storage, resource);
  expect('self-heal: the parts are written', status.built === true && status.positions === first.index.keys.length, status);

  const readsBefore = reads;
  const [again] = await loadHadithIndexes(storage, ['alpha']);
  expect('memo: a second load reads nothing', again.index === first.index && reads === readsBefore);

  forgetLoadedIndexes();
  const [fromParts] = await loadHadithIndexes(storage, ['alpha']);
  expect('a cold load decodes the stored parts in one read', reads === readsBefore + 1 && fromParts.index.keys.length === first.index.keys.length);

  const matnNumber = numbered[alpha.findIndex((e) => e.number === 11)].number;
  const found = await searchHadithText(storage, [fromParts], text(matnA), { mode: 'segment' });
  expect('search over storage: found, with its row', found.chosen?.number === matnNumber && found.entries.get(`alpha:${matnNumber}`)?.text === 'english', found.chosen);

  // T1: the sheet's lookup, offline (no dorar, no sunnah.com), with a scope.
  {
    const http = { get: async () => { throw new Error('no network in check H'); } } as unknown as HttpClient;
    const options = { online: false, preferred: 'hadith-json' as const, sunnahApiKey: '' };
    const matched = await lookupHadith(http, storage, { reference: 'book-x#11', arabicText: text(matnA), scope: { collection: 'alpha', numberHint: 11 } }, options);
    expect('T1: a book-scoped matn is found by its text in the scope', matched.text?.status === 'matched' && matched.record?.english === 'english', matched.text);
    expect('T1: and shows no dataset number or link (alpha is no registered collection, so not citable)', matched.record?.number === '' && matched.record?.sourceUrl === null, matched.record);
    const missing = await lookupHadith(http, storage, { reference: 'book-x#1', arabicText: text(words(20)), scope: { collection: 'alpha' } }, options);
    expect('T1: an unknown text is no match, with no English', missing.text?.status === 'no-match' && !missing.record?.english, missing.text);
    const absent = await lookupHadith(http, storage, { reference: 'book-x#1', arabicText: text(matnA), scope: { collection: 'zeta-not-imported' } }, options);
    expect('T1: a scope that is not imported says so', absent.text?.status === 'not-imported', absent.text);
    const unscoped = await lookupHadith(http, storage, { reference: 'book-x#11', arabicText: text(matnA) }, options);
    expect('T1: without a scope nothing is searched by text', unscoped.text === undefined && !unscoped.record?.english, unscoped);

    // T2: lookupByText called the way runOffline calls it — the hint read from
    // the reference with the same pattern, the matn block's whole text — gives
    // the English the sheet's lookupHadith gives. (The hook's ordering and its
    // cache map are read-only here; check P cannot reach a finished on-device
    // card, since it has no model.)
    {
      const reference = 'book-x#11';
      const printed = /[#:](\d+)$/.exec(reference)?.[1];
      const offline = await lookupByText(storage, { collection: 'alpha', numberHint: printed !== undefined ? Number(printed) : undefined }, text(matnA));
      expect('T2: the on-device lookup finds what the sheet finds, the same row', offline.local?.english === matched.record?.english && offline.local?.number === 11 && matched.text?.status === 'matched', offline);
      const offlineMiss = await lookupByText(storage, { collection: 'alpha' }, text(words(20)));
      expect('T2: an unknown text gives no English on device', offlineMiss.local === null && offlineMiss.text.status === 'no-match');
      const offlineAbsent = await lookupByText(storage, { collection: 'zeta-not-imported' }, text(matnA));
      expect('T2: a collection not imported gives no English on device', offlineAbsent.local === null && offlineAbsent.text.status === 'not-imported');
    }

    // A cached sunnah.com English wins over the text match (withLocalEnglish),
    // so nothing may say the text identified it (review of 78a5be2). Its
    // Arabic agrees with the book's: since FOUND_ISSUES 116 a sunnah.com
    // record is shown only then (the refused case follows). `fetchedAt` is
    // today's, so the monthly refresh does not send for it.
    cachedHadiths.set('book-x#11', {
      reference: 'book-x#11', collection: 'alpha', number: '11', arabic: text(matnA), english: 'cached sunnah.com English',
      grade: null, sourceUrl: null, fetchedAt: Date.now(), sourceId: 'sunnah', gradings: [],
    });
    const cachedWins = await lookupHadith(http, storage, { reference: 'book-x#11', arabicText: text(matnA), scope: { collection: 'alpha', numberHint: 11 } }, options);
    expect(
      'T1: a cached English that wins leaves no "identified by its text"',
      cachedWins.record?.english === 'cached sunnah.com English' && cachedWins.text === undefined,
      cachedWins,
    );
    // 116: a cached record whose Arabic is another ḥadīth's is refused, and
    // the text match's English takes its place, as with no record at all.
    cachedHadiths.set('book-x#11', {
      reference: 'book-x#11', collection: 'alpha', number: '11', arabic: text(words(20)), english: 'cached sunnah.com English',
      grade: null, sourceUrl: null, fetchedAt: Date.now(), sourceId: 'sunnah', gradings: [],
    });
    const cachedRefused = await lookupHadith(http, storage, { reference: 'book-x#11', arabicText: text(matnA), scope: { collection: 'alpha', numberHint: 11 } }, options);
    expect(
      'T1 (116): a cached sunnah.com English that does not agree is refused; the text match is shown, and the sheet is told why',
      cachedRefused.record?.english === matched.record?.english &&
        cachedRefused.record?.sourceId === 'hadith-json' &&
        cachedRefused.text?.status === 'matched' &&
        cachedRefused.sunnahNote === "sunnah.com's alpha:11 was fetched by its cited number, but its Arabic does not agree with the text here, so its English is not shown.",
      cachedRefused,
    );
    cachedHadiths.clear();
  }

  // Rows lost from an old import: the rebuild refuses rather than storing a
  // partial index as complete, and the failure is not remembered.
  {
    const lost = { ...resource, id: 'qul-lost', collection: 'beta', entryCount: 3 };
    await storage.putQulResource(lost);
    await storage.putQulEntries(
      [1, 2].map((n) => ({
        id: `qul-lost|beta:${n}`, resourceId: 'qul-lost', key: `beta:${n}`,
        value: { t: 'hadith-json', number: n, idInBook: n, chapterId: 0, chapterEnglish: '', narrator: '', text: '', arabic: text(words(10)) },
      })),
    );
    const errors: string[] = [];
    const partly = await loadHadithIndexes(storage, ['beta', 'alpha'], undefined, (collection) => errors.push(collection));
    expect('self-heal: a collection missing rows is refused, not indexed', errors.join() === 'beta', errors);
    expect('self-heal: the others still load', partly.length === 1 && partly[0].index.collection === 'alpha');
    expect('self-heal: and nothing is written for it', !rows.has('qul-lost|idx:beta:0'));
    await storage.putQulEntries([{
      id: 'qul-lost|beta:3', resourceId: 'qul-lost', key: 'beta:3',
      value: { t: 'hadith-json', number: 3, idInBook: 3, chapterId: 0, chapterEnglish: '', narrator: '', text: '', arabic: text(words(10)) },
    }]);
    const [healed] = await loadHadithIndexes(storage, ['beta']);
    expect('self-heal: the failure was not memoised; complete rows index', healed?.index.collection === 'beta');
    await storage.deleteQulResource('qul-lost');
  }

  // Removed while its rebuild runs: the parts are not written after the purge.
  {
    const doomed = { ...resource, id: 'qul-doomed', collection: 'gamma', entryCount: 2 };
    await storage.putQulResource(doomed);
    await storage.putQulEntries(
      [1, 2].map((n) => ({
        id: `qul-doomed|gamma:${n}`, resourceId: 'qul-doomed', key: `gamma:${n}`,
        value: { t: 'hadith-json', number: n, idInBook: n, chapterId: 0, chapterEnglish: '', narrator: '', text: '', arabic: text(words(10)) },
      })),
    );
    let removed = false;
    await loadHadithIndexes(storage, ['gamma'], (progress) => {
      // The read-back is done and the build is next: remove it now.
      if (progress.stage === 'reading' && !removed) {
        removed = true;
        void storage.deleteQulResource('qul-doomed');
      }
    });
    expect('self-heal: no parts written for a collection removed meanwhile', ![...rows.keys()].some((key) => key.startsWith('qul-doomed|')));
  }

  // A re-import replaces the resource: the memo must not serve the old arrays.
  await storage.putQulResource({ ...resource, importedAt: 2 });
  const [afterReimport] = await loadHadithIndexes(storage, ['alpha']);
  expect('memo: a re-import is not served the old index', afterReimport.index !== fromParts.index);

  await storage.deleteQulResource('qul-old');
  expect('delete: the index parts go with the collection', ![...rows.keys()].some((key) => key.includes('idx:')));
  expect('delete: nothing is loaded afterwards', (await loadHadithIndexes(storage, ['alpha'])).length === 0);
}

// --------------------------------------------- the sharḥ's collection (4a)

{
  // Titles only, from public/catalog.json (already committed metadata), and
  // made-up titles built from the same fragments. No book text.
  const commentary = 'شروح الحديث';
  const sharh = (title: string, category = commentary) => sharhCollectionFor({ title, category });
  expect('4a: Fatḥ al-Bārī in «شروح الحديث» is a sharḥ of Bukhārī', sharh('فتح الباري بشرح البخاري') === 'bukhari');
  expect('4a: the same title outside the category is no one’s', sharh('فتح الباري بشرح البخاري', 'كتب السنة') === null);
  expect('4a: al-Minhāj is a sharḥ of Muslim', sharh('المنهاج شرح صحيح مسلم بن الحجاج') === 'muslim');
  expect('4a: a sharḥ of Riyāḍ is left to the citable path', sharh('شرح رياض الصالحين') === null);
  expect('4a: the Forty likewise', sharh('شرح الأربعين النووية') === null);
  expect('4a: a title naming two collections is no one’s', sharh('زوائد سنن ابن ماجه على صحيح البخاري') === null);
  expect('4a: «مسلم» alone is not Muslim', sharh('شرح حديث المسلم أخو المسلم') === null);
  expect('4a: Abū Dāwūd, with ى or ي', sharh('عون المعبود شرح سنن أبى داود') === 'abudawud' && sharh('شرح سنن أبي داود') === 'abudawud');
  expect('4a: at-Tirmidhī', sharh('تحفة الأحوذي بشرح جامع الترمذي') === 'tirmidhi');
  expect('4a: an-Nasāʾī by name or as al-Mujtabā', sharh('حاشية السندي على سنن النسائي') === 'nasai' && sharh('شرح المجتبى') === 'nasai');
  expect('4a: Ibn Mājah, with ه or ة', sharh('شرح سنن ابن ماجه') === 'ibnmajah' && sharh('شرح سنن ابن ماجة') === 'ibnmajah');
  expect('4a: Mālik and Aḥmad are not recognised yet (Q16)', sharh('شرح الموطأ') === null && sharh('شرح مسند أحمد') === null);

  const book = (title: string, category = commentary, hadithCollection: string | null = null) => ({ title, category, hadithCollection });
  expect('4a: scope prefers the collection stored at import', hadithScopeFor(book('فتح الباري بشرح البخاري', commentary, 'riyadussalihin')) === 'riyadussalihin');
  expect('4a: then the title (Riyāḍ)', hadithScopeFor(book('شرح رياض الصالحين')) === 'riyadussalihin');
  expect('4a: then the sharḥ rule', hadithScopeFor(book('فتح الباري بشرح البخاري')) === 'bukhari');
  expect('4a: any other book has no scope', hadithScopeFor(book('كتاب المثال في الطهارة', 'الفقه')) === null);
}

// ------------------------------------------- short quotations: the pure rule

{
  // docs/plans/hadith-short-quote.md, step 1. Made-up words again; the only
  // real Arabic is the chain words `isnadEnd` keys on and the honorific.
  const longWord = () => {
    let out = '';
    for (let i = 0; i < 5; i++) out += LETTERS[Math.floor(random() * LETTERS.length)];
    return out;
  };
  const quote = [longWord(), longWord(), longWord()];
  const chain = ['حدثنا', longWord(), 'عن', longWord(), 'قال', 'رسول', 'الله'];
  const row = (number: number, arabic: string[]): HadithJsonEntry => ({
    t: 'hadith-json',
    number,
    idInBook: number,
    chapterId: 1,
    chapterEnglish: '',
    narrator: '',
    text: `english ${number}`,
    arabic: text(arabic),
  });
  const withQuote = (number: number, matn = words(20)) => row(number, [...chain, ...matn.slice(0, 10), ...quote, ...matn.slice(10)]);
  const scan = (entries: readonly HadithJsonEntry[], phrase: readonly string[]) =>
    entries.filter((entry) => containsShortQuote(foldEntry(entry.arabic), phrase));
  const bukhari = citedWindowFor('bukhari');
  const phrase = shortQuotePhrase(text(quote));
  const phraseWords = 'words' in phrase ? phrase.words : [];
  expect('S1: a three-word quotation of fifteen letters is a phrase', phraseWords.length === 3, phrase);

  const others = Array.from({ length: 30 }, (_, i) => row(2000 + i, [...chain, ...words(25)]));
  const lone = [withQuote(1000), ...others];
  const choose = (entries: readonly HadithJsonEntry[], cited: number, window = bukhari) =>
    chooseShortQuote(scan(entries, phraseWords), cited, window);

  const far = choose(lone, 1240);
  expect('S1: one entry 240 behind the cited number is matched', far.status === 'matched' && far.entry.number === 1000 && far.distance === -240, far);
  expect('S1: 400 behind is not near', choose(lone, 1400).status === 'none-near');
  expect('S1: 20 ahead is not near', choose(lone, 980).status === 'none-near');
  expect('S1: exactly 300 behind is near', choose(lone, 1300).status === 'matched');
  expect('S1: 301 behind is not', choose(lone, 1301).status === 'none-near');
  expect('S1: exactly 10 ahead is near', choose(lone, 990).status === 'matched');
  expect('S1: 11 ahead is not', choose(lone, 989).status === 'none-near');
  expect('S1: ±10 elsewhere: 240 behind is not near', choose(lone, 1240, citedWindowFor('muslim')).status === 'none-near');
  expect('S1: Bukhārī’s window is 300 behind and 10 ahead', bukhari.behind === 300 && bukhari.ahead === 10);
  expect('S1: a collection with no window of its own keeps ±10 (Muslim, asked with no cited number)', citedWindowFor('muslim').behind === 10 && citedWindowFor('muslim').ahead === 10);

  const twoHadith = [withQuote(1000), withQuote(1100), ...others];
  const ambiguous = choose(twoHadith, 1240);
  expect('S1: the phrase in two unrelated ḥadīth is ambiguous', ambiguous.status === 'ambiguous' && ambiguous.families === 2, ambiguous);
  const farOnly = choose([withQuote(1000), withQuote(5000), ...others], 1240);
  expect('S1: ambiguous even when only one of the two is near', farOnly.status === 'ambiguous', farOnly);

  const matn = words(20);
  const copies = [withQuote(1000, matn), withQuote(1100, matn), ...others];
  const nearer = choose(copies, 1240);
  expect(
    'S1: two copies of one matn are one family; the nearer is chosen',
    nearer.status === 'matched' && nearer.entry.number === 1100 && nearer.family.join() === '1000,1100',
    nearer,
  );

  const formula = Array.from({ length: MAX_POSTINGS + 1 }, (_, i) => withQuote(3000 + i));
  const tooMany = choose(formula, 3010);
  expect('S1: in more than MAX_POSTINGS entries the phrase is a formula', tooMany.status === 'common' && tooMany.entries === MAX_POSTINGS + 1, tooMany);

  const inChain = row(1000, ['حدثنا', ...quote, 'عن', longWord(), 'قال', 'رسول', 'الله', ...words(20)]);
  expect('S1: a phrase only in the isnād does not count', !containsShortQuote(foldEntry(inChain.arabic), phraseWords));
  const fused = row(1000, [...chain, ...words(5), `و${quote[0]}`, quote[1], quote[2], ...words(5)]);
  expect('S1: «و» fused to the first word on the entry’s side counts', containsShortQuote(foldEntry(fused.arabic), phraseWords));
  const fusedFa = row(1000, [...chain, ...words(5), `ف${quote[0]}`, quote[1], quote[2], ...words(5)]);
  expect('S1: «ف» likewise', containsShortQuote(foldEntry(fusedFa.arabic), phraseWords));
  const fusedMiddle = row(1000, [...chain, ...words(5), quote[0], `و${quote[1]}`, quote[2], ...words(5)]);
  expect('S1: on a middle word it does not', !containsShortQuote(foldEntry(fusedMiddle.arabic), phraseWords));
  const partWord = row(1000, [...chain, ...words(5), `${quote[0]}${quote[1]}`, quote[2], ...words(5)]);
  expect('S1: words must be whole', !containsShortQuote(foldEntry(partWord.arabic), phraseWords));

  const refused = (input: string) => {
    const result = shortQuotePhrase(input);
    return 'refused' in result ? result.refused : 'phrase';
  };
  expect('S1: two words are too short', refused(text(quote.slice(0, 2))) === 'too-short');
  expect('S1: three words under twelve letters are too short', refused('بتث جحخ دذر') === 'too-short');
  expect('S1: the honorific alone is empty', refused('صلى الله عليه وسلم') === 'empty');
  expect('S1: six words belong to the text search', refused(text(words(6))) === 'too-long');
  // A long matn the takhrīj stripper cuts back to the three quoted words: only
  // the raw-word guard (FOUND_ISSUES 74) refuses it.
  expect(
    'S1: a long text stripped down to three words is not a short quotation',
    refused(`${text(quote)} رواه ${text(words(10))}`) === 'too-long' && refused(`${text(quote)} رواه`) === 'phrase',
  );
  expect('S1: a printed number before the quotation is not counted as a word', refused(`١٢ - ${text(quote)}`) === 'phrase');
  expect('S1: no hits at all is none-near', chooseShortQuote([], 1000, bukhari).status === 'none-near');

  // ------------------------------------------- step 2: the read over storage
  // A fake store holding one synthetic collection under the slug «bukhari», so
  // the registry's window applies. Counts rows read and calls made.
  const COUNT = 1200;
  const store = new Map<string, QulEntry>();
  let calls = 0;
  let rowsServed = 0;
  let failReads = false;
  let failFullRead = false;
  let failIndex = false;
  const resource: QulResource = {
    id: 'qul-short', kind: 'hadith-json', name: 'bukhari', fileName: 'bukhari.json', byteSize: 0,
    entryCount: COUNT, format: 'json', importedAt: 1, collection: 'bukhari',
  };
  // A Mālik import with no rows, switched on for one S4 case only.
  let includeMalik = false;
  const malikResource: QulResource = { ...resource, id: 'qul-malik', name: 'malik', fileName: 'malik.json', entryCount: 0, collection: 'malik' };
  const shortStorage = {
    async listQulResources() {
      return includeMalik ? [resource, malikResource] : [resource];
    },
    async getQulEntries(resourceId: string, keys: string[]) {
      calls++;
      if (failReads) throw new Error('read failed');
      if (failFullRead && keys.length === 500) throw new Error('full read failed');
      if (failIndex && keys.some((key) => key.startsWith('idx:'))) throw new Error('index unreadable');
      const out = keys.map((key) => store.get(`${resourceId}|${key}`)).filter((r): r is QulEntry => r !== undefined);
      rowsServed += out.length;
      return out;
    },
    // The text search self-heals the synthetic collection's index on first use.
    async putQulEntries(entries: QulEntry[]) {
      if (failIndex) throw new Error('index unwritable');
      for (const entry of entries) store.set(entry.id, entry);
    },
    async getQulEntry(resourceId: string, key: string) {
      return store.get(`${resourceId}|${key}`);
    },
    // The reference path reads the sunnah.com cache first; always empty here.
    async getHadith() {
      return undefined;
    },
  } as unknown as StorageAdapter;
  const joinNotesForCheck = (...parts: string[]) => parts.join(' ');
  const put = (entry: HadithJsonEntry) =>
    store.set(`qul-short|bukhari:${entry.number}`, { id: `qul-short|bukhari:${entry.number}`, resourceId: 'qul-short', key: `bukhari:${entry.number}`, value: entry });
  for (let n = 1; n <= COUNT; n++) put(row(n, [...chain, ...words(20)]));
  // Two unrelated ḥadīth sharing a long run, for a long quotation the text
  // search finds ambiguous (step 4's review of 15bcf20).
  const sharedRun = words(14);
  put(row(600, [...chain, ...words(12), ...sharedRun, ...words(12)]));
  put(row(700, [...chain, ...words(12), ...sharedRun, ...words(12)]));
  const reset = () => {
    calls = 0;
    rowsServed = 0;
  };
  const search = (cited: number, quotation = text(quote)) => findShortQuote(shortStorage, 'bukhari', cited, quotation);

  const repeated = words(20);
  put(withQuote(200, repeated));
  reset();
  const notNear = await search(1000);
  expect('S2: no candidate in the window: only the window is read', notNear.result.status === 'none-near' && calls === 1 && rowsServed === 311 && notNear.rowsRead === 311, { notNear, calls, rowsServed });

  put(withQuote(900, repeated));
  reset();
  const found = await search(1000);
  expect(
    'S2: a candidate in the window: the family is found over the whole collection',
    found.result.status === 'matched' && found.result.entry.number === 900 && found.result.family.join() === '200,900' && found.result.distance === -100,
    found.result,
  );
  expect('S2: rows read are the window plus every row, once', rowsServed === 311 + COUNT && found.rowsRead === rowsServed && calls === 1 + Math.ceil(COUNT / 500), { calls, rowsServed });

  put(withQuote(100));
  const twoFamilies = await search(1000);
  expect('S2: an unrelated ḥadīth far outside the window with the phrase makes it ambiguous', twoFamilies.result.status === 'ambiguous', twoFamilies.result);
  put(row(100, [...chain, ...words(20)]));

  reset();
  const short = await search(1000, text(quote.slice(0, 2)));
  expect('S2: a refused phrase reads nothing', short.result.status === 'too-short' && calls === 0);
  const absent = await findShortQuote(shortStorage, 'muslim', 1000, text(quote));
  expect('S2: a collection not imported reads nothing', absent.result.status === 'not-imported' && calls === 0);
  const pastEnd = await search(COUNT + 400);
  expect('S2: a cited number far past the file reads nothing and is not near', pastEnd.result.status === 'none-near' && calls === 0);

  const lost = store.get('qul-short|bukhari:50')!;
  store.delete('qul-short|bukhari:50');
  let refusedShort = false;
  try {
    await search(1000);
  } catch {
    refusedShort = true;
  }
  store.set('qul-short|bukhari:50', lost);
  expect('S2: a collection with a lost row is not judged (a lost row may hide a second family)', refusedShort);

  failReads = true;
  let threw = false;
  try {
    await search(1000);
  } catch {
    threw = true;
  }
  failReads = false;
  expect('S2: a read that throws reaches the caller', threw);

  // --------------------------------------------------- step 3: the card path
  // enrichSegments over the same store, no sunnah.com key: the text search
  // finds nothing for three words, so the short quotation decides.
  const deps = {
    http: { get: async () => { throw new Error('no network in check H'); } } as unknown as HttpClient,
    storage: shortStorage,
    quran: {} as QuranLookupOptions,
    sunnahApiKey: '',
    hadithScope: null,
  };
  const card = async (reference: string) =>
    (await enrichSegments([{ type: 'hadith', arabic: text(quote), english: '', reference }], deps))[0];

  // FOUND_ISSUES 115 (the owner's instruction, 2026-11-28): three words of a
  // ḥadīth are a part of it, and a part is identified and named but carries
  // no English. Until then each of these three cards carried the whole
  // ḥadīth's English, the first two under «Quoted in part; this is the whole
  // ḥadīth.» and the third under no note at all.
  const BUKHARI_PART = 'a ḥadīth of Ṣaḥīḥ al-Bukhārī';
  const bukhariPartNote = `Part of ${BUKHARI_PART}. The English of the whole ḥadīth is not shown under part of it.`;
  expect('115: the part note for a collection whose numbers are not citable names it without a number', hadithPartNote(hadithNameForPart('bukhari', 900)) === bukhariPartNote, hadithPartNote(hadithNameForPart('bukhari', 900)));
  const farCard = await card('bukhari:1000');
  expect(
    'S3: a short quotation 100 behind the citation: identified under the collection’s name, the quoted words, no English',
    farCard.english === '' && farCard.source === undefined && farCard.arabic === text(quote) && farCard.reference === 'Ṣaḥīḥ al-Bukhārī' && farCard.partOf === BUKHARI_PART,
    farCard,
  );
  expect(
    'S3: …with the short-quotation note, the model’s citation and the part note',
    farCard.note === joinNotesForCheck(hadithShortQuoteNote('Ṣaḥīḥ al-Bukhārī'), 'The model cited bukhari:1000.', bukhariPartNote),
    farCard.note,
  );
  const closeCard = await card('bukhari:905');
  expect(
    'S3: within ten of a family member the model’s citation stands, over the part note alone and no English',
    closeCard.reference === 'bukhari:905' && closeCard.note === bukhariPartNote && closeCard.english === '' && closeCard.partOf === BUKHARI_PART,
    closeCard,
  );

  // FOUND_ISSUES 128 (the owner's request, 2026-11-28): the whole ḥadīth's
  // verified English is kept beside the part, for the card's "Show the full
  // ḥadīth" toggle. It is the matched entry's English and the dataset's, and
  // the segment's own English stays empty. Entry 900 is the family member
  // the short search chose (S2).
  const wholeOf = (segment: { wholeHadith?: { english: string; source: string } }) =>
    segment.wholeHadith ? `${segment.wholeHadith.source}: ${segment.wholeHadith.english}` : 'none';
  expect(
    '128: a short quotation keeps the whole ḥadīth’s English beside it, attributed to the dataset; its own English stays empty',
    wholeOf(farCard) === 'hadith-json: english 900' && wholeOf(closeCard) === 'hadith-json: english 900' && farCard.english === '' && closeCard.english === '',
    [farCard.wholeHadith, closeCard.wholeHadith],
  );
  expect(
    '128: the heading over it names the ḥadīth as the part note does, with no number where the collection’s are not citable',
    wholeHadithLabel(hadithNameForPart('bukhari', 900)) === 'The whole of a ḥadīth of Ṣaḥīḥ al-Bukhārī' &&
      wholeHadithLabel(hadithNameForPart('riyadussalihin', 60)) === 'The whole of Riyāḍ aṣ-Ṣāliḥīn 60' &&
      !/\d/.test(wholeHadithLabel(hadithNameForPart('bukhari', 900))),
    [wholeHadithLabel(hadithNameForPart('bukhari', 900)), wholeHadithLabel(hadithNameForPart('riyadussalihin', 60))],
  );
  // The hazard of FOUND_ISSUES 125 (the search can name the wrong ḥadīth) is
  // why the sentence under the heading is worded as it is; pinned so a later
  // rewording cannot quietly call it a translation of the quoted words.
  expect(
    '128: the sentence under it says the words were found in that ḥadīth, and that it is not a translation of them',
    WHOLE_HADITH_FOUND_IN === 'This is the ḥadīth the quoted words were found in, in its published English. It is not a translation of the quoted words alone.',
    WHOLE_HADITH_FOUND_IN,
  );
  // The family's two entries with no English: the short search still matches
  // 900, and there is nothing verified to show, so nothing is stored and the
  // segment is not called a part of anything (the reference path then finds
  // nothing at 1000 either).
  const english200 = store.get('qul-short|bukhari:200')!;
  const english900 = store.get('qul-short|bukhari:900')!;
  put({ ...(english200.value as HadithJsonEntry), text: '' });
  put({ ...(english900.value as HadithJsonEntry), text: '' });
  expect('128: (the setup: the short search still matches the entry that has no English)', (await search(1000)).result.status === 'matched');
  const muteShort = await card('bukhari:1000');
  expect(
    '128: a short quotation of a ḥadīth with no English: nothing stored, no part, no English',
    muteShort.wholeHadith === undefined && muteShort.partOf === undefined && muteShort.english === '' && muteShort.source === undefined,
    muteShort,
  );
  store.set('qul-short|bukhari:200', english200);
  store.set('qul-short|bukhari:900', english900);

  // The owner's answer of 2026-11-23 (review of 13604c5): an ambiguity in the
  // whole collection does not end the card. Here the phrase is in two
  // families (200/900 and 1000), but the cited 1000 has it and none of its
  // ten neighbours do, so the old exact-number rule still finds 1000, under
  // the model's reference and with no short-quotation note. Since 115 that
  // identifies the ḥadīth the three words are part of, and shows no English.
  put(withQuote(1000));
  expect('S3: (the setup: the short search alone is ambiguous here)', (await search(1000)).result.status === 'ambiguous');
  const exactHolds = await card('bukhari:1000');
  expect(
    'S3: ambiguous in the collection, but the old exact-number rule holds: named as the ḥadīth they are part of, no English',
    exactHolds.english === '' && exactHolds.source === undefined && exactHolds.reference === 'bukhari:1000' && exactHolds.note === bukhariPartNote && exactHolds.partOf === BUKHARI_PART,
    exactHolds,
  );
  expect(
    '128: three words confirmed at the cited number keep that entry’s English beside them; their own stays empty',
    wholeOf(exactHolds) === 'hadith-json: english 1000' && exactHolds.english === '',
    exactHolds.wholeHadith,
  );
  // The same entry with no English: the exact-number rule has nothing
  // verified to give (`findLocalHadith` answers null), so no part and nothing
  // stored.
  const english1000 = store.get('qul-short|bukhari:1000')!;
  put({ ...(english1000.value as HadithJsonEntry), text: '' });
  const muteExact = await card('bukhari:1000');
  expect(
    '128: three words at the number of a ḥadīth with no English: nothing stored, no part, no English',
    muteExact.wholeHadith === undefined && muteExact.partOf === undefined && muteExact.english === '',
    muteExact,
  );
  store.set('qul-short|bukhari:1000', english1000);
  put(row(1000, [...chain, ...words(20)]));

  const BUKHARI = 'Ṣaḥīḥ al-Bukhārī';
  const at100 = withQuote(100);
  put(at100);
  // FOUND_ISSUES 135: Bukhārī's numbers do not line up with its file, so the
  // cited number breaks the tie: 900 lies where 1000 lands (300 behind to 10
  // ahead), 100 does not. Until 135 this card was the ambiguity note below.
  const tiedCard = await card('bukhari:1000');
  expect(
    '135: in two ḥadīth, one where the cited number lands: offered to pick from, that one first, nothing opened',
    tiedCard.english === '' && tiedCard.wholeHadith === undefined && tiedCard.partOf === HADITH_UNCERTAIN_NAME &&
      tiedCard.hadithChoices?.map((choice) => choice.position).join() === '900,100',
    tiedCard,
  );
  // The second ḥadīth moved where 1000 lands too: the tie stands. The row at
  // 950 is put back afterwards, so no later case sees a change.
  const was950 = store.get('qul-short|bukhari:950')!;
  put(row(100, [...chain, ...words(20)]));
  put({ ...at100, number: 950 });
  const ambiguousCard = await card('bukhari:1000');
  expect(
    'S4: in two ḥadīth, both where the cited number lands, and not at it: no English, the ambiguity note and the key sentence (since 137, then the two offered to confirm, nearest the cited number first)',
    ambiguousCard.english === '' && ambiguousCard.wholeHadith === undefined &&
      ambiguousCard.note === joinNotesForCheck(hadithShortAmbiguousNote(BUKHARI), HADITH_KEY_WOULD_HELP, hadithOfferedNote(2)) &&
      ambiguousCard.hadithChoices?.map((choice) => choice.position).join() === '950,900',
    ambiguousCard,
  );
  const alsoMuslim = await card('bukhari:1000; muslim:5');
  expect(
    'S4: a collection not imported also cited: the same note (the reference path ran and found nothing)',
    alsoMuslim.english === '' && alsoMuslim.note === ambiguousCard.note,
    alsoMuslim,
  );
  store.set('qul-short|bukhari:950', was950);

  // Only the short search's full read fails: the old number path reads the
  // same store, and a store that fails every read was never survivable.
  failFullRead = true;
  const failedCard = await card('bukhari:1000');
  failFullRead = false;
  expect('S3: a failed full read counts as not searched: the old key note, not a thrown card', failedCard.english === '' && failedCard.note === HADITH_NEEDS_KEY, failedCard);

  // ---------------------------------------------- step 4: the truthful notes
  const noneNear = await card('bukhari:3000');
  expect(
    'S4: nothing near the cited number: says so, with the key sentence',
    noneNear.english === '' && noneNear.source === undefined &&
      noneNear.note === joinNotesForCheck(hadithImportedMissNote({ status: 'none-near', name: BUKHARI, number: '3000', entryCount: COUNT, numberCompared: false }), HADITH_KEY_WOULD_HELP),
    noneNear,
  );
  expect('S4: …and that note names the number and the file', (noneNear.note ?? '').startsWith(`No ḥadīth of the imported ${BUKHARI} near number 3000 contains these words`), noneNear.note);
  const tooShort = (await enrichSegments([{ type: 'hadith', arabic: text(quote.slice(0, 2)), english: '', reference: 'bukhari:900' }], deps))[0];
  expect('S4: two words: too short to identify, in the imported collection', (tooShort.note ?? '').startsWith(`The quotation is too short to identify by its text in the imported ${BUKHARI}.`), tooShort);
  const long = text(words(20));
  const different = (await enrichSegments([{ type: 'hadith', arabic: long, english: '', reference: 'bukhari:500' }], deps))[0];
  expect(
    'S4: a long quotation that matched nothing: the ḥadīth at the cited number and its neighbours are different ones',
    (different.note ?? '').startsWith(`No ḥadīth in the imported ${BUKHARI} matched this text, and the ḥadīth at and around number 500 (up to 10 either side) are different ones.`) && (different.note ?? '').endsWith(HADITH_KEY_WOULD_HELP),
    different,
  );
  const pastTheEnd = (await enrichSegments([{ type: 'hadith', arabic: long, english: '', reference: 'bukhari:5000' }], deps))[0];
  expect('S4: …and past the file’s end: the file has no ḥadīth of that number', (pastTheEnd.note ?? '').startsWith(`No ḥadīth in the imported ${BUKHARI} matched this text, and the file has no ḥadīth numbered 5000.`), pastTheEnd);
  // The review of 15bcf20: the "matched nothing" note only where the text
  // search really searched the collection and found no candidate, and "the
  // ḥadīth at N … are different ones" only where the number path compared
  // text.
  forgetLoadedIndexes();
  failIndex = true;
  const unloaded = (await enrichSegments([{ type: 'hadith', arabic: long, english: '', reference: 'bukhari:500' }], deps))[0];
  failIndex = false;
  forgetLoadedIndexes();
  expect('S4: the index would not load: no claim that nothing matched, the old note', unloaded.note === HADITH_NEEDS_KEY, unloaded);
  const sharedQuote = text(sharedRun);
  const ambiguousBeside = (await enrichSegments([{ type: 'hadith', arabic: sharedQuote, english: '', reference: 'bukhari:500; muslim:5' }], deps))[0];
  expect(
    'S4: the text search ambiguous beside a citation it did not search: no claim that nothing matched',
    ambiguousBeside.english === '' && ambiguousBeside.note === HADITH_NEEDS_KEY,
    ambiguousBeside,
  );
  const cutShort = (await enrichSegments([{ type: 'hadith', arabic: `${text(quote)} رواه ${text(words(10))}`, english: '', reference: 'bukhari:500' }], deps))[0];
  expect(
    'S4: a long text the stripper cuts to three words: nothing said about the ḥadīth at the number',
    cutShort.note === joinNotesForCheck(`No ḥadīth in the imported ${BUKHARI} matched this text. A model-generated translation is deliberately not substituted.`, HADITH_KEY_WOULD_HELP),
    cutShort,
  );
  expect(
    'S4: too common is its own note',
    hadithImportedMissNote({ status: 'common', name: BUKHARI, number: '1', entryCount: COUNT, numberCompared: false }).startsWith(`These words are too common in the imported ${BUKHARI}`),
  );

  // With a key set, sunnah.com was asked (and failed here): no key sentence.
  const withKey = {
    ...deps,
    sunnahApiKey: 'fake-key-for-check-h',
    http: { get: async () => ({ ok: false, status: 500, body: '' }) } as unknown as HttpClient,
  };
  const keyed = (await enrichSegments([{ type: 'hadith', arabic: text(quote), english: '', reference: 'bukhari:3000' }], withKey))[0];
  expect('S4: a key set: the reason, and no key sentence', keyed.note === hadithImportedMissNote({ status: 'none-near', name: BUKHARI, number: '3000', entryCount: COUNT, numberCompared: false }), keyed);

  // Mālik is never asked of sunnah.com: an imported Mālik miss gets no key sentence.
  includeMalik = true;
  const malik = (await enrichSegments([{ type: 'hadith', arabic: text(quote), english: '', reference: 'malik:900' }], deps))[0];
  includeMalik = false;
  expect(
    'S4: Mālik cited and imported: the reason, and no key sentence',
    (malik.note ?? '').startsWith('No ḥadīth of the imported') && !(malik.note ?? '').includes(HADITH_KEY_WOULD_HELP),
    malik,
  );
  const nothingImported = (await enrichSegments([{ type: 'hadith', arabic: text(quote), english: '', reference: 'abudawud:5' }], deps))[0];
  expect('S4: the cited collection not imported: the old key note, unchanged', nothingImported.note === HADITH_NEEDS_KEY, nothingImported);

  // ------------------------------------------ step 5: taps and on device
  // The sheet (lookupByText, lookupHadith) and the on-device translator
  // (findShortByReference, then lookupByText) over the same store: the same
  // ḥadīth as the card for the same quotation and number.
  const scoped = await lookupByText(shortStorage, { collection: 'bukhari', numberHint: 1000 }, text(quote));
  // The sheet shows the ḥadīth looked up, whole, and says the matn is a part
  // of it; the card (since 115) names the same ḥadīth and shows no English.
  expect(
    'S5: a tap in a sharḥ with the book’s number: the ḥadīth the card names, marked a short quotation, quoted in part',
    scoped.local?.english === 'english 900' && scoped.local?.number === 900 && scoped.text.status === 'matched' && scoped.text.short === true && scoped.text.partial && scoped.text.repetitions === 1,
    scoped,
  );
  const unnumbered = await lookupByText(shortStorage, { collection: 'bukhari' }, text(quote));
  expect('S5: with no number the short search cannot run: no match', unnumbered.local === null && unnumbered.text.status === 'no-match', unnumbered.text);
  const twoWords = await lookupByText(shortStorage, { collection: 'bukhari', numberHint: 1000 }, text(quote.slice(0, 2)));
  expect('S5: two words: too short', twoWords.text.status === 'too-short', twoWords.text);
  const twoWordsUnnumbered = await lookupByText(shortStorage, { collection: 'bukhari' }, text(quote.slice(0, 2)));
  expect('S5: …too short with no number as well', twoWordsUnnumbered.text.status === 'too-short', twoWordsUnnumbered.text);
  const farNumber = await lookupByText(shortStorage, { collection: 'bukhari', numberHint: 3000 }, text(quote));
  expect('S5: nothing near the book’s number: none-near', farNumber.text.status === 'none-near', farNumber.text);

  const byReference = await findShortByReference(shortStorage, 'bukhari:1000', text(quote));
  expect(
    'S5: on device, by the collection reference: the same ḥadīth, and the entity’s words are a part of it',
    byReference?.local.english === 'english 900' && byReference?.local.number === 900 && byReference?.text.status === 'matched' && byReference.text.partial,
    byReference,
  );
  expect('S5: a book-scoped reference is not a collection reference', (await findShortByReference(shortStorage, 'book-x#1000', text(quote))) === null);
  const tapped = await lookupHadith(
    deps.http,
    shortStorage,
    { reference: 'bukhari:1000', arabicText: text(quote) },
    { online: false, preferred: 'hadith-json', sunnahApiKey: '' },
  );
  expect(
    'S5: a tap on a collection reference: that ḥadīth’s English, "identified by a short quotation"',
    tapped.record?.english === 'english 900' && tapped.record?.sourceId === 'hadith-json' && tapped.text?.status === 'matched' && tapped.text.short === true,
    { record: tapped.record, text: tapped.text },
  );
  failFullRead = true;
  const tapFailed = await findShortByReference(shortStorage, 'bukhari:1000', text(quote));
  failFullRead = false;
  expect('S5: a failed read on device is no match, not a thrown translation', tapFailed === null);

  // The review of 677c4df: the tap keeps "old rules first" (findLocalHadith
  // at the exact number wins over an ambiguous short search), and a phrase in
  // more than MAX_POSTINGS ḥadīth reads `common` on the sheet, not "no match".
  put(withQuote(1000));
  const tapExact = await lookupHadith(
    deps.http,
    shortStorage,
    { reference: 'bukhari:1000', arabicText: text(quote) },
    { online: false, preferred: 'hadith-json', sunnahApiKey: '' },
  );
  expect(
    'S5: a tap where the short search is ambiguous but the exact number holds: that ḥadīth, not marked short',
    tapExact.record?.english === 'english 1000' && tapExact.text === undefined,
    { record: tapExact.record, text: tapExact.text },
  );
  put(row(1000, [...chain, ...words(20)]));
  for (let n = 1100; n < 1100 + MAX_POSTINGS; n++) put(withQuote(n));
  const tooCommon = await lookupByText(shortStorage, { collection: 'bukhari', numberHint: 1000 }, text(quote));
  expect('S5: in more than MAX_POSTINGS ḥadīth: common, not “no match”', tooCommon.text.status === 'common', tooCommon.text);
  for (let n = 1100; n < 1100 + MAX_POSTINGS; n++) put(row(n, [...chain, ...words(20)]));

  // On device (useTranslator): the matn given to the lookups is now the
  // entity's own words (entityText), as on a tap, not its whole block. The
  // block holds the three quoted words inside a longer paragraph (review of
  // 677c4df; the owner's answer, 2026-11-23).
  const paragraph = [...words(8), ...quote, ...words(8)];
  const quoteStart = text(paragraph.slice(0, 8)).length + 1;
  const block = { id: 'b1', order: 1, text: text(paragraph) } as unknown as Block;
  const quoteEntity = {
    id: 'e1', type: 'hadith', reference: 'bukhari:1000',
    startBlockId: 'b1', startOffset: quoteStart, endBlockId: 'b1', endOffset: quoteStart + text(quote).length,
  } as unknown as Entity;
  expect('S5: entityText gives the quoted words', entityText(quoteEntity, [block]) === text(quote), entityText(quoteEntity, [block]));
  const fromEntity = await findShortByReference(shortStorage, 'bukhari:1000', entityText(quoteEntity, [block]));
  const fromBlock = await findShortByReference(shortStorage, 'bukhari:1000', block.text);
  expect(
    'S5: on device the entity’s words find the ḥadīth the card names; the whole block would not',
    fromEntity?.local.english === 'english 900' && fromBlock === null,
    { fromEntity, fromBlock },
  );

  // FOUND_ISSUES 115: "three to five words are a part" is measured, not
  // assumed, now that a part shows no English. A ḥadīth whose whole matn is
  // four words, quoted whole, is the whole ḥadīth: its English is shown, on
  // the card and on device, and the sheet does not call it quoted in part.
  const wholeShort = [longWord(), longWord(), longWord(), longWord()];
  put(row(950, [...chain, ...wholeShort]));
  const wholeShortCard = (await enrichSegments([{ type: 'hadith', arabic: text(wholeShort), english: '', reference: 'bukhari:950' }], deps))[0];
  expect(
    '115: a short quotation that is the ḥadīth’s whole matn: its English, the model’s citation, no part note',
    wholeShortCard.english === 'english 950' && wholeShortCard.source === 'hadith-json' && wholeShortCard.reference === 'bukhari:950' && wholeShortCard.note === undefined && wholeShortCard.partOf === undefined,
    wholeShortCard,
  );
  const wholeShortOnDevice = await findShortByReference(shortStorage, 'bukhari:950', text(wholeShort));
  expect(
    '115: …and on device and on the sheet it is not a part',
    wholeShortOnDevice?.local.english === 'english 950' && wholeShortOnDevice.text.status === 'matched' && wholeShortOnDevice.text.partial === false,
    wholeShortOnDevice,
  );
  expect(
    '115: shortQuoteIsPart: three words of a matn of twenty-three are a part; four of four are not; three of four are',
    shortQuoteIsPart(withQuote(1).arabic, text(quote)) && !shortQuoteIsPart(text([...chain, ...wholeShort]), text(wholeShort)) && shortQuoteIsPart(text([...chain, ...wholeShort]), text(wholeShort.slice(0, 3))),
  );
  put(row(950, [...chain, ...words(20)]));
}

// ------------------------- part of a ḥadīth on the card path (FOUND_ISSUES 115)
//
// The owner's cards, 2026-11-28: eight quoted words of a ḥadīth over the 32
// words of the whole ḥadīth's English, and six over 361, under «Quoted in
// part; this is the whole ḥadīth.» The rule since: a segment that holds only
// part of a verified ḥadīth keeps the book's words, carries no English and no
// source, keeps the reference, and names the ḥadīth it is part of. The whole
// ḥadīth is unchanged. Synthetic collections under the slugs of Riyāḍ
// (numbers citable) and Bukhārī (not), so both wordings of the note are
// reached; the words are made up as everywhere here.
{
  forgetLoadedIndexes();
  const chain = ['عن', word(), 'قال', 'رسول', 'الله'];
  const matn = words(32);
  const other = words(30);
  // Two whole ḥadīth the text search's `coverageOfMatn` alone would call
  // parts: one the dataset prints with a takhrīj after it, one the dataset
  // words differently in three places.
  const tailed = words(12);
  const takhrijTail = ['رواه', ...words(3)];
  const variant = words(20);
  const variantInBook = variant.map((w, i) => (i === 4 || i === 10 || i === 16 ? word() : w));
  const rows = new Map<string, QulEntry>();
  const resources: QulResource[] = (['riyadussalihin', 'bukhari'] as const).map((collection) => ({
    id: `qul-part-${collection}`, kind: 'hadith-json', name: collection, fileName: `${collection}.json`, byteSize: 0,
    entryCount: 80, format: 'json', importedAt: 1, collection,
  }));
  for (const resource of resources) {
    for (let n = 1; n <= 80; n++) {
      const arabic =
        n === 60 ? [...chain, ...matn]
        : n === 61 ? [...chain, ...other]
        : n === 62 ? [...chain, ...tailed, ...takhrijTail]
        : n === 63 ? [...chain, ...variant]
        : [...chain, ...words(24)];
      rows.set(`${resource.id}|${resource.collection}:${n}`, {
        id: `${resource.id}|${resource.collection}:${n}`, resourceId: resource.id, key: `${resource.collection}:${n}`,
        value: { t: 'hadith-json', number: n, idInBook: n, chapterId: 1, chapterEnglish: '', narrator: '', text: `english ${resource.collection} ${n}`, arabic: text(arabic) },
      });
    }
  }
  // FOUND_ISSUES 128: Riyāḍ's entry 64 has no English. Its words are the
  // ones the loop above gave it (no new random words, so every other case
  // here keeps the text it had); only its English is emptied.
  const muteRow = rows.get('qul-part-riyadussalihin|riyadussalihin:64')!;
  const muteEntry = muteRow.value as HadithJsonEntry;
  rows.set(muteRow.id, { ...muteRow, value: { ...muteEntry, text: '' } });
  const muteWords = muteEntry.arabic.split(' ').slice(chain.length);
  const storage = {
    async listQulResources() {
      return resources;
    },
    async getQulEntries(resourceId: string, keys: string[]) {
      return keys.map((key) => rows.get(`${resourceId}|${key}`)).filter((r): r is QulEntry => r !== undefined);
    },
    async putQulEntries(entries: QulEntry[]) {
      for (const entry of entries) rows.set(entry.id, entry);
    },
    async getQulEntry(resourceId: string, key: string) {
      return rows.get(`${resourceId}|${key}`);
    },
    async getHadith() {
      return undefined;
    },
  } as unknown as StorageAdapter;
  const deps = {
    http: { get: async () => { throw new Error('no network in check H'); } } as unknown as HttpClient,
    storage,
    quran: {} as QuranLookupOptions,
    sunnahApiKey: '',
    hadithScope: 'riyadussalihin' as string | null,
  };
  const card = async (arabic: string, reference?: string, extra: { note?: string; scope?: string | null } = {}) =>
    (await enrichSegments(
      [{ type: 'hadith', arabic, english: '', reference, note: extra.note }],
      extra.scope === undefined ? deps : { ...deps, hadithScope: extra.scope },
    ))[0];

  const RIYAD_PART_NOTE = 'Part of Riyāḍ aṣ-Ṣāliḥīn 60. The English of the whole ḥadīth is not shown under part of it.';
  expect('115: the part note names a citable ḥadīth by its number', hadithPartNote(hadithNameForPart('riyadussalihin', 60)) === RIYAD_PART_NOTE, hadithPartNote(hadithNameForPart('riyadussalihin', 60)));

  // Eight words from the middle of a 32-word matn: a quarter of it.
  const eight = text(matn.slice(10, 18));
  const part = await card(eight, 'Riyāḍ aṣ-Ṣāliḥīn 60');
  expect(
    '115: eight quoted words of a 32-word ḥadīth: the quoted words and NO English (it carried the whole ḥadīth’s)',
    part.arabic === eight && part.english === '' && part.source === undefined,
    part,
  );
  expect(
    '115: …with its citable reference, and the note naming the ḥadīth it is part of',
    part.reference === 'riyadussalihin:60' && part.partOf === 'Riyāḍ aṣ-Ṣāliḥīn 60' && part.note === RIYAD_PART_NOTE,
    part,
  );
  expect('115: …and no card is told «this is the whole ḥadīth»', !(part.note ?? '').includes(HADITH_QUOTED_IN_PART), part.note);
  // FOUND_ISSUES 128: the whole ḥadīth's English is kept beside the part for
  // the card's toggle, and is not the part's English.
  expect(
    '128: a part found by its text keeps the whole ḥadīth’s English beside it, attributed to the dataset; its own English stays empty',
    part.wholeHadith?.english === 'english riyadussalihin 60' && part.wholeHadith?.source === 'hadith-json' && part.english === '' && part.source === undefined,
    part.wholeHadith,
  );
  const partWithNote = await card(eight, 'Riyāḍ aṣ-Ṣāliḥīn 60', { note: 'The model’s own note.' });
  expect('115: the model’s note stays before the part note', partWithNote.note === `The model’s own note. ${RIYAD_PART_NOTE}` && partWithNote.english === '', partWithNote.note);
  const partUncited = await card(eight);
  expect(
    '115: the same words with no citation: found by text all the same, the same card',
    partUncited.english === '' && partUncited.reference === 'riyadussalihin:60' && partUncited.note === RIYAD_PART_NOTE,
    partUncited,
  );

  // The whole ḥadīth is unchanged: its verified English.
  const whole = await card(text(matn), 'Riyāḍ aṣ-Ṣāliḥīn 60');
  expect(
    '115: the whole matn: the ḥadīth’s English, as before, and no part note',
    whole.english === 'english riyadussalihin 60' && whole.source === 'hadith-json' && whole.reference === 'riyadussalihin:60' && whole.note === undefined && whole.partOf === undefined,
    whole,
  );
  expect('128: …and a whole ḥadīth carries nothing for a toggle: its English is already shown', whole.wholeHadith === undefined, whole.wholeHadith);
  // An entry with no English (the dataset has some: `composeEnglish` empty).
  // Eight of its words are found by text all the same, but there is no
  // verified English to keep, so nothing is stored and it is not a part.
  const mute = await card(text(muteWords.slice(8, 16)), 'Riyāḍ aṣ-Ṣāliḥīn 64');
  expect(
    '128: eight words of a ḥadīth with no English: nothing stored, no part, no English',
    mute.wholeHadith === undefined && mute.partOf === undefined && mute.english === '' && mute.source === undefined,
    mute,
  );
  const wholeWithChain = await card(text([...chain, ...matn]), 'Riyāḍ aṣ-Ṣāliḥīn 60');
  expect('115: …and with its chain of narrators', wholeWithChain.english === 'english riyadussalihin 60' && wholeWithChain.partOf === undefined, wholeWithChain);

  // The existing threshold decides (QUOTED_IN_PART_BELOW, 0.9 of the matn):
  // 29 of 32 words is the whole ḥadīth, 28 is a part.
  const nearlyAll = await card(text(matn.slice(0, 29)), 'Riyāḍ aṣ-Ṣāliḥīn 60');
  expect('115: 29 of 32 words of the matn (0.91) is the whole ḥadīth: its English', nearlyAll.english === 'english riyadussalihin 60' && nearlyAll.partOf === undefined, nearlyAll);
  const justUnder = await card(text(matn.slice(0, 28)), 'Riyāḍ aṣ-Ṣāliḥīn 60');
  expect('115: 28 of 32 (0.88) is a part: no English, the part note', justUnder.english === '' && justUnder.note === RIYAD_PART_NOTE, justUnder);

  // The threshold on what matched is not enough on its own (the review of
  // 115's first version, and the measurement in hadithShortQuote.ts: on the
  // owner's Riyāḍ sharḥ 316 matns whole by their count of words fell under it).
  // A whole ḥadīth keeps
  // its English where the dataset's entry carries a takhrīj after the matn,
  // or words it differently here and there: by its count of words it is the
  // whole matn (`textMatchIsPart` asks both).
  const loadedRiyad = await loadHadithIndexes(storage, ['riyadussalihin']);
  const coverageOf = async (query: string) =>
    (await searchHadithText(storage, loadedRiyad, query, { mode: 'segment' })).chosen?.coverageOfMatn ?? -1;
  const tailedCoverage = await coverageOf(text(tailed));
  expect('115: (the setup: a whole matn before the entry’s takhrīj covers under 0.9 of what follows the isnād)', tailedCoverage > 0 && tailedCoverage < 0.9, tailedCoverage);
  const wholeBeforeTakhrij = await card(text(tailed), 'Riyāḍ aṣ-Ṣāliḥīn 62');
  expect(
    '115: a whole ḥadīth whose dataset entry ends in a takhrīj keeps its English',
    wholeBeforeTakhrij.english === 'english riyadussalihin 62' && wholeBeforeTakhrij.source === 'hadith-json' && wholeBeforeTakhrij.partOf === undefined && wholeBeforeTakhrij.note === undefined,
    wholeBeforeTakhrij,
  );
  const variantCoverage = await coverageOf(text(variantInBook));
  expect('115: (the setup: a whole matn differing in three words covers under 0.9 of it)', variantCoverage > 0 && variantCoverage < 0.9, variantCoverage);
  const wholeVariant = await card(text(variantInBook), 'Riyāḍ aṣ-Ṣāliḥīn 63');
  expect(
    '115: a whole ḥadīth the dataset words differently in three places keeps its English',
    wholeVariant.english === 'english riyadussalihin 63' && wholeVariant.partOf === undefined && wholeVariant.note === undefined,
    wholeVariant,
  );
  const entry62 = text([...chain, ...tailed, ...takhrijTail]);
  expect(
    '115: shareOfMatnByCount leaves the entry’s takhrīj out: twelve of twelve is 1, six of twelve a half',
    shareOfMatnByCount(entry62, text(tailed)) === 1 && shareOfMatnByCount(entry62, text(tailed.slice(0, 6))) === 0.5,
    [shareOfMatnByCount(entry62, text(tailed)), shareOfMatnByCount(entry62, text(tailed.slice(0, 6)))],
  );
  expect(
    '115: textMatchIsPart needs both: low coverage with a full count is whole; low coverage with a low count is a part; high coverage is whole',
    !textMatchIsPart(0.5, entry62, text(tailed)) && textMatchIsPart(0.5, entry62, text(tailed.slice(0, 6))) && !textMatchIsPart(0.95, entry62, text(tailed.slice(0, 6))),
  );
  // …and half of that same entry's matn is still a part, takhrīj or not.
  const halfBeforeTakhrij = await card(text(tailed.slice(0, 6)), 'Riyāḍ aṣ-Ṣāliḥīn 62');
  expect(
    '115: six of that ḥadīth’s twelve words are a part: no English (since 125 six words are too few to stand behind, so it is offered, first, among the candidates)',
    halfBeforeTakhrij.english === '' && halfBeforeTakhrij.partOf === HADITH_UNCERTAIN_NAME &&
      halfBeforeTakhrij.hadithChoices?.[0]?.name === 'Riyāḍ aṣ-Ṣāliḥīn 62' && halfBeforeTakhrij.wholeHadith === undefined,
    halfBeforeTakhrij,
  );

  // A collection whose numbers are not citable: named without a number.
  const BUKHARI_PART_NOTE = 'Part of a ḥadīth of Ṣaḥīḥ al-Bukhārī. The English of the whole ḥadīth is not shown under part of it.';
  const nearCitation = await card(eight, 'Ṣaḥīḥ al-Bukhārī 62', { scope: 'bukhari' });
  expect(
    '115: in Bukhārī, cited within ten: the model’s citation stands, no English, the collection named without a number',
    nearCitation.english === '' && nearCitation.source === undefined && nearCitation.reference === 'Ṣaḥīḥ al-Bukhārī 62' && nearCitation.note === BUKHARI_PART_NOTE && nearCitation.partOf === 'a ḥadīth of Ṣaḥīḥ al-Bukhārī',
    nearCitation,
  );
  expect(
    '128: …and keeps that ḥadīth’s English beside it (the dataset’s position, 60, is in neither the name nor the heading)',
    nearCitation.wholeHadith?.english === 'english bukhari 60' && nearCitation.wholeHadith?.source === 'hadith-json' &&
      wholeHadithLabel(nearCitation.partOf ?? '') === 'The whole of a ḥadīth of Ṣaḥīḥ al-Bukhārī',
    nearCitation.wholeHadith,
  );
  const farCitation = await card(eight, 'Ṣaḥīḥ al-Bukhārī 9999', { scope: 'bukhari' });
  expect(
    '115: …cited far off: the collection’s name, the by-text note, the model’s citation, then the part note',
    farCitation.english === '' && farCitation.reference === 'Ṣaḥīḥ al-Bukhārī' &&
      farCitation.note === `${HADITH_BY_TEXT} The model cited Ṣaḥīḥ al-Bukhārī 9999. ${BUKHARI_PART_NOTE}`,
    farCitation,
  );
  const wholeBukhari = await card(text(matn), 'Ṣaḥīḥ al-Bukhārī 62', { scope: 'bukhari' });
  expect('115: …and the whole matn there keeps its English', wholeBukhari.english === 'english bukhari 60' && wholeBukhari.source === 'hadith-json' && wholeBukhari.note === undefined, wholeBukhari);

  // Two parts of one ḥadīth in one card (the owner's card had six words and
  // eleven of the same ḥadīth, each over all 361 words of its English), with
  // a whole ḥadīth and prose between them.
  const several = await enrichSegments(
    [
      { type: 'hadith', arabic: text(matn.slice(0, 6)), english: '', reference: 'Riyāḍ aṣ-Ṣāliḥīn 60' },
      { type: 'prose', arabic: text(words(5)), english: 'Commentary.' },
      { type: 'hadith', arabic: text(other), english: '', reference: 'Riyāḍ aṣ-Ṣāliḥīn 61' },
      { type: 'hadith', arabic: text(matn.slice(12, 23)), english: '', reference: 'Riyāḍ aṣ-Ṣāliḥīn 60' },
    ],
    deps,
  );
  expect(
    '115: two parts of one ḥadīth in one card: neither carries English; the whole ḥadīth and the prose between them keep theirs',
    // The six words alone are not confident since 125; since 136 the eleven
    // beside them, found as Riyāḍ 60, hold them, so the card names them so.
    several[0].english === '' && several[0].note === `${hadithContextNote('card', 'Riyāḍ aṣ-Ṣāliḥīn 60')} ${RIYAD_PART_NOTE}` &&
      several[1].english === 'Commentary.' &&
      several[2].english === 'english riyadussalihin 61' && several[2].partOf === undefined &&
      several[3].english === '' && several[3].note === RIYAD_PART_NOTE,
    several.map((segment) => [segment.english, segment.note]),
  );
  forgetLoadedIndexes();
}

// --------------- a part the search cannot stand behind (FOUND_ISSUES 125)
//
// The owner's order, 2026-11-29: "show the full ḥadīth only when the match is
// confident; otherwise show the candidates' numbers and let me pick, rather
// than opening one that may be wrong." The shape is the one six of the ten
// wrong choices on his Riyāḍ sharḥ had: the right entry's chain is read to
// the end of «قال قال رسول الله» and refused; the rival opens with an ordinal
// and «عنه» and counts the formula as matn.
{
  forgetLoadedIndexes();
  const opening = words(5);
  const rightChain = ['وعن', word(), word(), 'عن', word(), word(), word(), 'قال', 'قال', 'رسول', 'الله'];
  const ordinalHead = ['الثاني', 'عشر', 'عنه', 'قال', 'قال', 'رسول', 'الله'];
  const rightMatn = [...opening, ...words(24)];
  const rivalMatn = [...opening.slice(0, 4), ...words(24)];
  // Two Riyāḍ entries holding one sentence; the first holds three more words of the quotation.
  const sentence = words(10);
  const more = words(3);
  const chain = ['عن', word(), 'قال', 'رسول', 'الله'];
  const arabicOfEntry = (collection: string, n: number): string[] =>
    n === 20 ? [...rightChain, ...rightMatn]
    : n === 30 ? [...ordinalHead, ...rivalMatn]
    : collection === 'riyadussalihin' && n === 40 ? [...chain, ...words(8), ...sentence, ...more, ...words(12)]
    : collection === 'riyadussalihin' && n === 50 ? [...chain, ...words(10), ...sentence, ...words(14)]
    : [...chain, ...words(24)];
  const rows = new Map<string, QulEntry>();
  const resources: QulResource[] = (['riyadussalihin', 'bukhari'] as const).map((collection) => ({
    id: `qul-125-${collection}`, kind: 'hadith-json', name: collection, fileName: `${collection}.json`, byteSize: 0,
    entryCount: 60, format: 'json', importedAt: 1, collection,
  }));
  for (const resource of resources) {
    for (let n = 1; n <= 60; n++) {
      rows.set(`${resource.id}|${resource.collection}:${n}`, {
        id: `${resource.id}|${resource.collection}:${n}`, resourceId: resource.id, key: `${resource.collection}:${n}`,
        value: { t: 'hadith-json', number: n, idInBook: n, chapterId: 1, chapterEnglish: '', narrator: '', text: `english ${resource.collection} ${n}`, arabic: text(arabicOfEntry(resource.collection!, n)) },
      });
    }
  }
  const storage = {
    async listQulResources() {
      return resources;
    },
    async getQulEntries(resourceId: string, keys: string[]) {
      return keys.map((key) => rows.get(`${resourceId}|${key}`)).filter((r): r is QulEntry => r !== undefined);
    },
    async putQulEntries(entries: QulEntry[]) {
      for (const entry of entries) rows.set(entry.id, entry);
    },
    async getQulEntry(resourceId: string, key: string) {
      return rows.get(`${resourceId}|${key}`);
    },
    async getHadith() {
      return undefined;
    },
  } as unknown as StorageAdapter;
  const deps = {
    http: { get: async () => { throw new Error('no network in check H'); } } as unknown as HttpClient,
    storage,
    quran: {} as QuranLookupOptions,
    sunnahApiKey: '',
    hadithScope: 'riyadussalihin' as string | null,
  };
  const card = async (segment: Partial<TranslatedSegment> & { arabic: string }, scope: string = 'riyadussalihin') =>
    (await enrichSegments([{ type: 'hadith', english: '', ...segment }], { ...deps, hadithScope: scope }))[0];
  const formulaQuote = text(['قال', 'رسول', 'الله', ...opening]);

  const riyad = await card({ arabic: formulaQuote });
  expect(
    '125: a part chosen on the formula offers the candidates, the chosen first: no English, no whole ḥadīth, the uncertain name and note',
    riyad.english === '' && riyad.source === undefined && riyad.wholeHadith === undefined && riyad.partOf === HADITH_UNCERTAIN_NAME &&
      (riyad.hadithChoices ?? []).map((choice) => choice.name).join(' | ') === 'Riyāḍ aṣ-Ṣāliḥīn 30 | Riyāḍ aṣ-Ṣāliḥīn 20' &&
      riyad.note === hadithUncertainPartNote(['Riyāḍ aṣ-Ṣāliḥīn 30', 'Riyāḍ aṣ-Ṣāliḥīn 20']),
    riyad,
  );
  expect(
    '125: …each with its own dataset English; a citable number is in the name and no file position is given',
    riyad.hadithChoices?.[0]?.english === 'english riyadussalihin 30' && riyad.hadithChoices?.[1]?.english === 'english riyadussalihin 20' &&
      riyad.hadithChoices.every((choice) => choice.position === undefined && choice.source === 'hadith-json'),
    riyad.hadithChoices,
  );
  // The words after where the quotation's match ends in each entry: what
  // tells two reports with one opening apart, in the dataset's own Arabic.
  expect(
    '125: …and six of each entry’s own words, from where the match ends',
    riyad.hadithChoices?.[0]?.words === `… ${rivalMatn.slice(4, 10).join(' ')} …` &&
      riyad.hadithChoices?.[1]?.words === `… ${rightMatn.slice(5, 11).join(' ')} …`,
    riyad.hadithChoices?.map((choice) => choice.words),
  );
  expect('125: …the reference is the model’s as it came (none here): the uncertain number is not printed as a citation', riyad.reference === undefined, riyad.reference);
  expect('125: the uncertain note says the search could not identify it, word for word',
    hadithUncertainPartNote(['Riyāḍ aṣ-Ṣāliḥīn 30', 'a ḥadīth of Ṣaḥīḥ al-Bukhārī', 'a ḥadīth of Ṣaḥīḥ al-Bukhārī']) ===
      'Part of a ḥadīth the search could not identify with confidence; the closest are Riyāḍ aṣ-Ṣāliḥīn 30; a ḥadīth of Ṣaḥīḥ al-Bukhārī. The English of a whole ḥadīth is not shown under part of it.' &&
      hadithUncertainPartNote(['Riyāḍ aṣ-Ṣāliḥīn 30']).includes('; the closest is Riyāḍ aṣ-Ṣāliḥīn 30. '));

  const bukhari = await card({ arabic: formulaQuote }, 'bukhari');
  expect(
    '125: in a collection whose numbers are not citable, the name has none and the file position is kept apart',
    (bukhari.hadithChoices ?? []).map((choice) => `${choice.name}@${choice.position}`).join(' | ') === 'a ḥadīth of Ṣaḥīḥ al-Bukhārī@30 | a ḥadīth of Ṣaḥīḥ al-Bukhārī@20' &&
      bukhari.note === hadithUncertainPartNote(['a ḥadīth of Ṣaḥīḥ al-Bukhārī']),
    bukhari,
  );

  const quote = text([...sentence, ...more]);
  const confident = await card({ arabic: quote });
  expect(
    '125: thirteen words one ḥadīth holds best by three, none of them the formula: confident, the whole ḥadīth behind the toggle as before',
    confident.partOf === 'Riyāḍ aṣ-Ṣāliḥīn 40' && confident.wholeHadith?.english === 'english riyadussalihin 40' && confident.hadithChoices === undefined,
    confident,
  );
  const citedOther = await card({ arabic: quote, reference: 'Riyāḍ aṣ-Ṣāliḥīn 50' });
  expect(
    '125: …but cited as another Riyāḍ number whose entry the words confirm, it is not confident: the chosen, then the cited one',
    citedOther.wholeHadith === undefined && citedOther.reference === 'Riyāḍ aṣ-Ṣāliḥīn 50' &&
      (citedOther.hadithChoices ?? []).map((choice) => choice.name).join(' | ') === 'Riyāḍ aṣ-Ṣāliḥīn 40 | Riyāḍ aṣ-Ṣāliḥīn 50',
    citedOther,
  );
  // The review of 4151902: the cited entry is often offered already (the
  // right entry as a near miss, the shape of six of the ten wrong choices).
  // Cited, it is not offered twice.
  const citedRight = await card({ arabic: formulaQuote, reference: 'Riyāḍ aṣ-Ṣāliḥīn 20' });
  expect(
    '125: …cited as the entry already offered beside the chosen, it is offered once, the candidates as without the citation',
    (citedRight.hadithChoices ?? []).map((choice) => choice.name).join(' | ') === 'Riyāḍ aṣ-Ṣāliḥīn 30 | Riyāḍ aṣ-Ṣāliḥīn 20' &&
      citedRight.wholeHadith === undefined,
    citedRight.hadithChoices,
  );
  const citedSame = await card({ arabic: quote, reference: 'Riyāḍ aṣ-Ṣāliḥīn 41' });
  expect('125: …cited near the chosen, where its words confirm the chosen itself, it stays confident',
    citedSame.wholeHadith?.english === 'english riyadussalihin 40' && citedSame.hadithChoices === undefined, citedSame);

  // A retranslation starts over: a pick and stale candidates never survive enrichment.
  const stale = { hadithChoices: [{ name: 'x', words: 'x', english: 'stale', source: 'hadith-json' as const }], hadithPicked: 0 };
  const again = await card({ arabic: formulaQuote, ...stale });
  const againConfident = await card({ arabic: quote, ...stale });
  expect(
    '125: enrichment sets the candidates outright and drops a pick, on an uncertain part and on a confident one',
    again.hadithPicked === undefined && again.hadithChoices?.[0]?.name === 'Riyāḍ aṣ-Ṣāliḥīn 30' &&
      againConfident.hadithPicked === undefined && againConfident.hadithChoices === undefined,
    [again.hadithPicked, again.hadithChoices, againConfident.hadithPicked, againConfident.hadithChoices],
  );

  // The sheet's search and the on-device translator ask `lookupByText`.
  const looked = await lookupByText(storage, { collection: 'riyadussalihin' }, formulaQuote);
  const lookedConfident = await lookupByText(storage, { collection: 'riyadussalihin' }, quote);
  expect(
    '125: lookupByText carries the candidates for a part it cannot stand behind, and none for one it can',
    looked.text.status === 'matched' && looked.text.choices?.map((choice) => choice.name).join(' | ') === 'Riyāḍ aṣ-Ṣāliḥīn 30 | Riyāḍ aṣ-Ṣāliḥīn 20' &&
      lookedConfident.text.status === 'matched' && lookedConfident.text.choices === undefined,
    [looked.text, lookedConfident.text],
  );
  forgetLoadedIndexes();
}

// ------------------------------------------- the on-device cut (lane B3)
//
// `segmentSelection` decides what the on-device model may see: only the spans
// it returns as `prose`. Every case below asserts that first. Blocks and
// entities are built here as the parser and the detector build them; the
// Qurʾān index and its English are two made-up āyāt, so nothing from the
// bundled muṣḥaf is needed either.
{
  const seg = {
    quran: new QuranIndex({ edition: 'synthetic', counts: [2], ayat: [text(words(5)), text(words(5))] }),
    english: new QuranEnglish({ translation: 'synthetic', ayat: ['Synthetic āyah one.', 'Synthetic āyah two.'] }),
  };
  const blockOf = (
    id: string,
    order: number,
    type: BlockType,
    body: string,
    extra: Partial<Block> = {},
  ): Block => ({
    id,
    bookId: 'seg',
    pageId: 'seg:p1',
    order,
    type,
    text: body,
    normalized: body,
    contentHash: '',
    hadithNumber: null,
    tocNodeId: null,
    spans: [],
    anchor: null,
    ...extra,
  });
  /** As the detector marks a matn block: the whole block, numbered or not. */
  const matnEntity = (block: Block, reference: string, extra: Partial<Entity> = {}): Entity => ({
    id: `ent-${block.id}`,
    bookId: 'seg',
    startBlockId: block.id,
    startOffset: 0,
    endBlockId: block.id,
    endOffset: block.text.length,
    type: 'hadith',
    reference,
    matchQuality: reference ? 'exact' : 'unresolved',
    detectedAt: 0,
    ...extra,
  });
  const cut = (
    blocks: Block[],
    entities: Entity[],
    from: [string, number],
    to: [string, number],
    hadithLookup: (reference: string) => VerifiedHadith | null = () => null,
  ): SegmentedSelection =>
    segmentSelection({
      blocks,
      entities,
      startBlockId: from[0],
      startOffset: from[1],
      endBlockId: to[0],
      endOffset: to[1],
      ...seg,
      hadithLookup,
    });
  /** Whether any whole word of `body` is in the text handed to the model. */
  const reachesModel = (segmented: SegmentedSelection, body: string): boolean => {
    const offered = new Set(segmented.prose.flatMap((span) => span.text.split(/\s+/)));
    return body.split(' ').some((part) => offered.has(part));
  };
  const types = (segmented: SegmentedSelection) => segmented.segments.map((segment) => segment.type);

  // FOUND_ISSUES 71. The reader's entities start as [] and load afterwards
  // (or never: a failed load, a shared chapter without them). The cut must
  // not depend on them: a matn block is ḥadīth by its type.
  {
    const before = text(words(8));
    const matn = text(words(14));
    const after = text(words(8));
    const blocks = [
      blockOf('s1', 1, 'sharh', before),
      blockOf('m1', 2, 'hadith_matn', matn, { hadithNumber: '12' }),
      blockOf('s2', 3, 'sharh', after),
    ];
    const looked: string[] = [];
    const lookup = (reference: string) => {
      looked.push(reference);
      return null;
    };

    const unloaded = cut(blocks, [], ['s1', 0], ['s2', after.length], lookup);
    expect('71: no entities yet: THE MATN NEVER REACHES THE MODEL', !reachesModel(unloaded, matn), unloaded.prose);
    expect('71: …prose, ḥadīth, prose', JSON.stringify(types(unloaded)) === '["prose","hadith","prose"]', types(unloaded));
    expect('71: …the ḥadīth in the book’s Arabic', unloaded.segments[1]?.arabic === matn, unloaded.segments[1]);
    expect('71: …with the no-offline-source note and no English', unloaded.segments[1]?.note === HADITH_NO_OFFLINE_SOURCE && unloaded.segments[1]?.english === '', unloaded.segments[1]);
    expect('71: …and nothing is looked up: there is no reference to look up', looked.length === 0, looked);
    expect('71: …the commentary on both sides is still offered', reachesModel(unloaded, before) && reachesModel(unloaded, after), unloaded.prose);

    const midway = cut(blocks, [], ['m1', matn.indexOf(' ') + 1], ['m1', matn.length]);
    expect('71: no entities, a selection inside the matn: all ḥadīth, nothing offered', JSON.stringify(types(midway)) === '["hadith"]' && midway.prose.length === 0, midway);

    // Once they load, the detector's entity covers the block and the cut is
    // the same, now with the reference looked up.
    const loaded = cut(blocks, [matnEntity(blocks[1], 'seg#12')], ['s1', 0], ['s2', after.length], lookup);
    expect('71: entities loaded: the same cut', JSON.stringify(types(loaded)) === JSON.stringify(types(unloaded)) && !reachesModel(loaded, matn), loaded);
    expect('71: …and its reference is looked up', looked.join() === 'seg#12', looked);

    // An entity that covers only part of its matn block (stored before a
    // re-parse moved the text): the rest of the block is ḥadīth too.
    const shortEntity = matnEntity(blocks[1], 'seg#12', { endOffset: matn.indexOf(' ') });
    const partial = cut(blocks, [shortEntity], ['s1', 0], ['s2', after.length]);
    expect('71: an entity short of its matn block: no word of the matn is offered', !reachesModel(partial, matn), partial.prose);
    expect(
      '71: …and the block’s text is all in ḥadīth segments, once',
      partial.segments.filter((segment) => segment.type === 'hadith').map((segment) => segment.arabic).join('') === matn,
      partial.segments,
    );

    // FOUND_ISSUES 91: a piece of a matn block that holds no letter (the
    // closing «.» after an entity that stops before it, or a space) is not
    // a ḥadīth segment of its own; until 91 it was one, with the
    // no-offline-source note under a mark.
    const closed = `${matn}.`;
    const closedBlocks = [blockOf('s1', 1, 'sharh', before), blockOf('m1', 2, 'hadith_matn', closed, { hadithNumber: '12' })];
    const beforeStop = matnEntity(closedBlocks[1], 'seg#12', { endOffset: matn.length });
    const stop = cut(closedBlocks, [beforeStop], ['s1', 0], ['m1', closed.length]);
    expect('91: a matn piece of punctuation alone is not a segment', stop.segments.every((segment) => letterFold(segment.arabic) !== ''), stop.segments);
    expect('91: …the ḥadīth is still there, once', stop.segments.filter((segment) => segment.type === 'hadith').length === 1, stop.segments);
    const spaced = `${matn} `;
    const spacedBlocks = [blockOf('s1', 1, 'sharh', before), blockOf('m1', 2, 'hadith_matn', spaced, { hadithNumber: '12' })];
    const space = cut(spacedBlocks, [matnEntity(spacedBlocks[1], 'seg#12', { endOffset: matn.length })], ['s1', 0], ['m1', spaced.length]);
    expect('91: …nor is a piece of whitespace alone', space.segments.every((segment) => letterFold(segment.arabic) !== ''), space.segments);

    // A verse entity inside the matn and no ḥadīth entity (stored entities
    // from before a re-detection): the verse is not cover, so the ḥadīth piece
    // encloses it and it is read in the ḥadīth's Arabic, as under the
    // detector's whole-block entity (FOUND_ISSUES 61).
    const verseAt = matn.indexOf(' ') + 1;
    const verseEnd = matn.indexOf(' ', matn.indexOf(' ', verseAt) + 1);
    const verse: Entity = {
      ...matnEntity(blocks[1], '1:1'),
      id: 'ent-verse-in-matn',
      type: 'quran',
      startOffset: verseAt,
      endOffset: verseEnd,
      textUthmani: matn.slice(verseAt, verseEnd),
    };
    const verseOnly = cut(blocks, [verse], ['s1', 0], ['s2', after.length]);
    expect('71: a verse entity in a matn with no ḥadīth entity: prose, ḥadīth, prose', JSON.stringify(types(verseOnly)) === '["prose","hadith","prose"]', types(verseOnly));
    expect('71: …the verse inside the ḥadīth’s Arabic, the matn whole, none of it offered', verseOnly.segments[1]?.arabic === matn && !reachesModel(verseOnly, matn), verseOnly);

    // Two matn blocks in one selection, with nothing between them: two
    // ḥadīth, not one, and nothing offered.
    const second = text(words(9));
    const twoMatns = [blocks[0], blocks[1], blockOf('m2', 3, 'hadith_matn', second, { hadithNumber: '13' })];
    const both = cut(twoMatns, [], ['s1', 0], ['m2', second.length]);
    expect('71: two matn blocks, no entities: prose, ḥadīth, ḥadīth', JSON.stringify(types(both)) === '["prose","hadith","hadith"]', types(both));
    expect('71: …neither matn offered', !reachesModel(both, matn) && !reachesModel(both, second), both.prose);

    // Two ḥadīth entities that overlap, with a gap before the first and after
    // the second: the gaps are ḥadīth too, the overlap shown once.
    const cuts = [0, 3, 6, 9].map((n) => matn.split(' ').slice(0, n).join(' ').length + (n ? 1 : 0));
    const overlapping = [
      matnEntity(blocks[1], 'seg#12', { id: 'ent-a', startOffset: cuts[1], endOffset: cuts[3] - 1 }),
      matnEntity(blocks[1], 'seg#12', { id: 'ent-b', startOffset: cuts[2], endOffset: matn.length - 4 }),
    ];
    const overlapped = cut(blocks, overlapping, ['m1', 0], ['m1', matn.length]);
    expect('71: overlapping ḥadīth entities with gaps: nothing offered', overlapped.prose.length === 0, overlapped);
    expect(
      '71: …and the matn is shown once, end to end',
      overlapped.segments.map((segment) => segment.arabic).join('') === matn,
      overlapped.segments.map((segment) => segment.arabic),
    );
  }

  // FOUND_ISSUES 69. A verse across a block edge has a share in each block;
  // it is one segment, not one per share.
  {
    const first = text(words(6));
    const verseA = text(words(3));
    const verseB = text(words(3));
    const last = text(words(6));
    const mushaf = text(words(6));
    const a = blockOf('v1', 1, 'sharh', `${first} ${verseA}`, { pageId: 'seg:p1' });
    const b = blockOf('v2', 2, 'sharh', `${verseB} ${last}`, { pageId: 'seg:p2' });
    const verse = (extra: Partial<Entity> = {}): Entity => ({
      id: 'ent-verse-across',
      bookId: 'seg',
      startBlockId: 'v1',
      startOffset: first.length + 1,
      endBlockId: 'v2',
      endOffset: verseB.length,
      type: 'quran',
      reference: '1:1',
      matchQuality: 'exact',
      detectedAt: 0,
      ...extra,
    });
    const verses = (segmented: SegmentedSelection) => segmented.segments.filter((segment) => segment.type === 'quran');

    const across = cut([a, b], [verse({ textUthmani: mushaf })], ['v1', 0], ['v2', b.text.length]);
    expect('69: a verse across a page break: prose, verse, prose', JSON.stringify(types(across)) === '["prose","quran","prose"]', types(across));
    expect(
      '69: …its muṣḥaf text and bundled English once',
      verses(across).length === 1 && verses(across)[0].arabic === mushaf && verses(across)[0].english === 'Synthetic āyah one.',
      verses(across),
    );
    expect('69: …and neither share is offered', !reachesModel(across, verseA) && !reachesModel(across, verseB), across.prose);

    const fromSecond = cut([a, b], [verse({ textUthmani: mushaf })], ['v2', 0], ['v2', b.text.length]);
    // Since FOUND_ISSUES 132 a selection that holds only part of the verse
    // shows the selected words and no English, the verse behind its toggle;
    // until then the whole muṣḥaf text and English stood here.
    expect(
      '69/132: a selection holding only the second share: the verse once, as a part (its words, no English)',
      verses(fromSecond).length === 1 && verses(fromSecond)[0].arabic === verseB && verses(fromSecond)[0].english === '' &&
        verses(fromSecond)[0].partOf === '1:1' && verses(fromSecond)[0].wholeVerse?.english === 'Synthetic āyah one.',
      fromSecond.segments,
    );

    // With no muṣḥaf text the segment shows the book's words, and the second
    // share carries them on: by a space across a page break, by a newline
    // between two paragraphs of one page.
    const bare = cut([a, b], [verse()], ['v1', 0], ['v2', b.text.length]);
    expect(
      '69: a verse with no muṣḥaf text across a page break: one segment, its two shares joined by a space',
      verses(bare).length === 1 && verses(bare)[0].arabic === `${verseA} ${verseB}`,
      verses(bare),
    );
    const onePage = cut([a, { ...b, pageId: 'seg:p1' }], [verse()], ['v1', 0], ['v2', b.text.length]);
    expect(
      '69: …and across two paragraphs of one page, by a newline',
      verses(onePage).length === 1 && verses(onePage)[0].arabic === `${verseA}\n${verseB}`,
      verses(onePage),
    );

    // The guard (review of 8e22e5b): a verse with no muṣḥaf text over three
    // blocks whose middle one is a matn. The middle share is read inside the
    // ḥadīth, so the verse's segment is no longer the last when the third
    // share comes; that share becomes a segment of its own rather than vanish.
    const middle = text(words(5));
    const third = text(words(3));
    const threeBlocks = [
      a,
      blockOf('v2m', 2, 'hadith_matn', middle, { pageId: 'seg:p2' }),
      blockOf('v3', 3, 'sharh', `${third} ${last}`, { pageId: 'seg:p3' }),
    ];
    const longVerse = verse({ endBlockId: 'v3', endOffset: third.length });
    const overThree = cut(threeBlocks, [longVerse, matnEntity(threeBlocks[1], '')], ['v1', 0], ['v3', threeBlocks[2].text.length]);
    expect('69: a verse over three blocks, a matn between: prose, verse, ḥadīth, verse, prose', JSON.stringify(types(overThree)) === '["prose","quran","hadith","quran","prose"]', types(overThree));
    expect('69: …the third share’s words are in the card, and not offered', verses(overThree)[1]?.arabic === third && !reachesModel(overThree, third), overThree.segments);
  }

  // FOUND_ISSUES 70. Prose that runs from one block into the next is one
  // span, and the two blocks' edge words stay two words.
  {
    const partA = text(words(7));
    const partB = text(words(7));
    const pageBreak = [
      blockOf('p1', 1, 'sharh', partA, { pageId: 'seg:p1' }),
      blockOf('p2', 2, 'sharh', partB, { pageId: 'seg:p2' }),
    ];
    const lastOfA = partA.split(' ').at(-1)!;
    const firstOfB = partB.split(' ')[0];
    const across = cut(pageBreak, [], ['p1', 0], ['p2', partB.length]);
    expect('70: two blocks of prose: one span', across.prose.length === 1 && across.segments.length === 1, across);
    expect(
      '70: …across a page break, joined by a space: the edge words stay apart',
      across.prose[0]?.text === `${partA} ${partB}` && reachesModel(across, lastOfA) && reachesModel(across, firstOfB),
      across.prose,
    );
    expect('70: …and a sentence Shamela broke at the page stays one sentence', splitSentences(across.prose[0]?.text ?? '').length === 1, splitSentences(across.prose[0]?.text ?? ''));

    const onePage = cut([pageBreak[0], { ...pageBreak[1], pageId: 'seg:p1' }], [], ['p1', 0], ['p2', partB.length]);
    expect('70: two paragraphs of one page: joined by a newline', onePage.prose[0]?.text === `${partA}\n${partB}`, onePage.prose);
    expect('70: …so the model gets them as two sentences', splitSentences(onePage.prose[0]?.text ?? '').length === 2, splitSentences(onePage.prose[0]?.text ?? ''));

    // Prose on both sides of a matn is not joined across it.
    const withMatn = cut(
      [pageBreak[0], blockOf('pm', 2, 'hadith_matn', text(words(9))), { ...pageBreak[1], order: 3 }],
      [],
      ['p1', 0],
      ['p2', partB.length],
    );
    expect('70: prose before and after a matn: two spans, not one', withMatn.prose.length === 2 && JSON.stringify(types(withMatn)) === '["prose","hadith","prose"]', withMatn);
  }

  // FOUND_ISSUES 73 and 115. A verified translation is of the whole ḥadīth:
  // shown only when the selection holds the whole of it. A part keeps the
  // selected words and, since 115 (the owner's instruction, 2026-11-28),
  // shows no English: its note names the ḥadīth it is part of, as the card
  // path's does. Between 73 and 115 a part carried the whole English under
  // «Quoted in part; this is the whole ḥadīth.» (the owner's answer of
  // 2026-11-26, now replaced).
  {
    const before = text(words(6));
    const matn = text(words(12));
    const after = text(words(6));
    const blocks = [
      blockOf('h1', 1, 'sharh', before),
      blockOf('h2', 2, 'hadith_matn', matn, { hadithNumber: '7' }),
      blockOf('h3', 3, 'sharh', after),
    ];
    const entity = matnEntity(blocks[1], 'seg#7');
    const verifiedArabic = text(words(12));
    const SUNNAH_NAME = hadithNameForPart('riyadussalihin', '7', true);
    const DATASET_NAME = hadithNameForPart('bukhari', 7);
    const sunnahPartNote = 'Part of Riyāḍ aṣ-Ṣāliḥīn 7. The English of the whole ḥadīth is not shown under part of it.';
    const datasetPartNote = 'Part of a ḥadīth of Ṣaḥīḥ al-Bukhārī. The English of the whole ḥadīth is not shown under part of it.';
    expect('115: on device the part note is the card path’s, by the same two functions', hadithPartNote(SUNNAH_NAME) === sunnahPartNote && hadithPartNote(DATASET_NAME) === datasetPartNote, [hadithPartNote(SUNNAH_NAME), hadithPartNote(DATASET_NAME)]);
    const sunnah = (): VerifiedHadith => ({ arabic: verifiedArabic, english: 'Synthetic verified English 7.', name: SUNNAH_NAME });
    const dataset = (): VerifiedHadith => ({ arabic: '', english: 'Synthetic dataset English 7.', source: 'hadith-json', name: DATASET_NAME });
    const hadithOf = (segmented: SegmentedSelection) => segmented.segments.find((segment) => segment.type === 'hadith');
    const midway = matn.indexOf(' ', matn.indexOf(' ') + 1) + 1;

    const wholeMatn = hadithOf(cut(blocks, [entity], ['h2', 0], ['h2', matn.length], sunnah));
    expect(
      '73: the whole ḥadīth selected: the verified Arabic and English, no note',
      wholeMatn?.arabic === verifiedArabic && wholeMatn?.english === 'Synthetic verified English 7.' && wholeMatn?.note === undefined,
      wholeMatn,
    );
    const wholeAndMore = hadithOf(cut(blocks, [entity], ['h1', 2], ['h3', 3], sunnah));
    expect('73: …and with commentary on both sides, still whole', wholeAndMore?.arabic === verifiedArabic && wholeAndMore?.note === undefined, wholeAndMore);

    // FOUND_ISSUES 94: a stored entity that stops short of its matn block
    // (from before a re-parse moved the text), with its ḥadīth cached. The
    // block selected whole holds the entity whole: the whole verified ḥadīth,
    // and the block's tail was shown again after it as a ḥadīth segment of
    // its own, so its words read twice. The block is one ḥadīth: one segment.
    const firstSpace = matn.indexOf(' ');
    const shortEntity = matnEntity(blocks[1], 'seg#7', { endOffset: firstSpace });
    const shortWhole = cut(blocks, [shortEntity], ['h1', 0], ['h3', after.length], sunnah);
    const shortHadith = shortWhole.segments.filter((segment) => segment.type === 'hadith');
    expect('94: an entity short of its block, the block selected whole: one ḥadīth segment, the tail not shown again',
      shortHadith.length === 1 && shortHadith[0].arabic === verifiedArabic, shortWhole.segments);
    const shortDataset = cut(blocks, [shortEntity], ['h1', 0], ['h3', after.length], dataset).segments.filter((segment) => segment.type === 'hadith');
    expect('94: …and with the dataset’s English (no Arabic), the block’s words once, under it',
      shortDataset.length === 1 && shortDataset[0].arabic === matn && shortDataset[0].english === 'Synthetic dataset English 7.', shortDataset);
    // FOUND_ISSUES 95: a verse that starts where that short entity starts and
    // runs past its end sorted first, and the ḥadīth piece inside it was
    // skipped: its segment, English and note were missing from the card.
    const verseOverShort: Entity = {
      ...matnEntity(blocks[1], '1:1'),
      id: 'ent-verse-over-short',
      type: 'quran',
      startOffset: 0,
      endOffset: matn.indexOf(' ', firstSpace + 1),
    };
    const overShort = cut(blocks, [shortEntity, verseOverShort], ['h2', 0], ['h2', matn.length], sunnah);
    expect('95: a verse from the short entity’s start past its end: the ḥadīth is still on the card, whole',
      overShort.segments.some((segment) => segment.type === 'hadith' && segment.arabic === verifiedArabic), overShort.segments);
    expect('95: …and none of the matn is offered', !reachesModel(overShort, matn), overShort.prose);

    const fromMidway = cut(blocks, [entity], ['h2', midway], ['h3', after.length], sunnah);
    const tailPart = hadithOf(fromMidway);
    expect(
      '115: part of it selected: the selected words and NO English (it carried the whole ḥadīth’s)',
      tailPart?.arabic === matn.slice(midway) && tailPart?.english === '' && tailPart?.source === undefined,
      tailPart,
    );
    expect(
      '115: …with its reference, and the note naming the ḥadīth it is part of',
      tailPart?.reference === 'seg#7' && tailPart?.partOf === SUNNAH_NAME && tailPart?.note === sunnahPartNote,
      tailPart,
    );
    expect('115: …and no on-device card is told «this is the whole ḥadīth»', !(tailPart?.note ?? '').includes(HADITH_QUOTED_IN_PART), tailPart?.note);
    expect('73: …and still not offered', !reachesModel(fromMidway, matn), fromMidway.prose);
    const headPart = hadithOf(cut(blocks, [entity], ['h1', 0], ['h2', midway - 1], sunnah));
    expect('115: a selection ending inside it: its opening words, no English, the part note', headPart?.arabic === matn.slice(0, midway - 1) && headPart?.english === '' && headPart?.note === sunnahPartNote, headPart);

    // The imported dataset gives English only; the Arabic was the book's
    // words already. A part of it shows no English either.
    const datasetPart = hadithOf(cut(blocks, [entity], ['h2', midway], ['h2', matn.length], dataset));
    expect(
      '115: hadith-json, part of it: the selected words, no English, the collection named without a number',
      datasetPart?.arabic === matn.slice(midway) && datasetPart?.english === '' && datasetPart?.source === undefined && datasetPart?.note === datasetPartNote && datasetPart?.partOf === DATASET_NAME,
      datasetPart,
    );
    const datasetWhole = hadithOf(cut(blocks, [entity], ['h2', 0], ['h2', matn.length], dataset));
    expect(
      '73: hadith-json, all of it: the book’s matn, its English, no note',
      datasetWhole?.arabic === matn && datasetWhole?.english === 'Synthetic dataset English 7.' && datasetWhole?.source === 'hadith-json' && datasetWhole?.note === undefined && datasetWhole?.partOf === undefined,
      datasetWhole,
    );

    // The entity is itself only part of the ḥadīth found for it (a few quoted
    // words in a sharḥ, found as a short quotation or by text under the
    // threshold): selecting all of it does not make it the ḥadīth. Before
    // 115 this showed the whole English under no note at all.
    const quotedPart = (): VerifiedHadith => ({ ...dataset(), entityIsPart: true });
    const wholeEntityOfPart = cut(blocks, [entity], ['h2', 0], ['h2', matn.length], quotedPart);
    expect(
      '115: an entity that is itself a part, selected whole: the book’s words, no English, the part note',
      hadithOf(wholeEntityOfPart)?.arabic === matn && hadithOf(wholeEntityOfPart)?.english === '' && hadithOf(wholeEntityOfPart)?.note === datasetPartNote,
      hadithOf(wholeEntityOfPart),
    );
    const sunnahOfPart = hadithOf(cut(blocks, [entity], ['h2', 0], ['h2', matn.length], () => ({ ...sunnah(), entityIsPart: true })));
    expect('115: …and never the whole verified Arabic above the few words', sunnahOfPart?.arabic === matn && sunnahOfPart?.english === '' && sunnahOfPart?.note === sunnahPartNote, sunnahOfPart);
    expect('115: …and a part is still never offered to the model', !reachesModel(wholeEntityOfPart, matn) && wholeEntityOfPart.prose.length === 0, wholeEntityOfPart.prose);

    // FOUND_ISSUES 128: on device the whole ḥadīth's verified English is
    // already in hand at the cut (it is what the whole ḥadīth would show),
    // so the part keeps it for the card's toggle, with whose English it is.
    // Nothing is looked up for it and none of it is prose.
    expect(
      '128: on device, part of a sunnah.com record keeps its English beside it, attributed to sunnah.com; its own stays empty',
      tailPart?.wholeHadith?.english === 'Synthetic verified English 7.' && tailPart?.wholeHadith?.source === 'sunnah.com' && tailPart?.english === '',
      tailPart?.wholeHadith,
    );
    expect(
      '128: …part of an imported ḥadīth keeps the dataset’s, and so does an entity that is itself a part',
      datasetPart?.wholeHadith?.english === 'Synthetic dataset English 7.' && datasetPart?.wholeHadith?.source === 'hadith-json' &&
        hadithOf(wholeEntityOfPart)?.wholeHadith?.english === 'Synthetic dataset English 7.' && hadithOf(wholeEntityOfPart)?.english === '',
      [datasetPart?.wholeHadith, hadithOf(wholeEntityOfPart)?.wholeHadith],
    );
    expect(
      '128: …the whole ḥadīth carries nothing for a toggle, and the kept English is never offered to the model',
      wholeMatn?.wholeHadith === undefined && datasetWhole?.wholeHadith === undefined &&
        !reachesModel(fromMidway, 'Synthetic verified English 7.') && fromMidway.prose.every((span) => !span.text.includes('Synthetic')),
      [wholeMatn?.wholeHadith, datasetWhole?.wholeHadith, fromMidway.prose],
    );
    const muteVerified = hadithOf(cut(blocks, [entity], ['h2', midway], ['h2', matn.length], () => ({ ...dataset(), english: '' })));
    expect(
      '128: …and where the ḥadīth found has no English, nothing is stored: the part note alone',
      muteVerified?.wholeHadith === undefined && !('wholeHadith' in (muteVerified ?? {})) && muteVerified?.partOf === DATASET_NAME && muteVerified?.english === '',
      muteVerified,
    );

    // FOUND_ISSUES 125: a text match the search could not stand behind
    // reaches the cut with its candidates; a part then offers them and keeps
    // no whole ḥadīth behind a toggle. The whole entity still shows its English.
    const candidates = [
      { name: 'a ḥadīth of Ṣaḥīḥ al-Bukhārī', position: 7, words: 'كلمات أولى', english: 'Synthetic dataset English 7.', source: 'hadith-json' as const },
      { name: 'a ḥadīth of Ṣaḥīḥ al-Bukhārī', position: 9, words: 'كلمات ثانية', english: 'Synthetic dataset English 9.', source: 'hadith-json' as const },
    ];
    const uncertain = (): VerifiedHadith => ({ ...dataset(), choices: candidates });
    const uncertainPart = hadithOf(cut(blocks, [entity], ['h2', midway], ['h2', matn.length], uncertain));
    expect(
      '125: on device, part of a ḥadīth not identified with confidence: the candidates, no whole ḥadīth, no English, the uncertain note',
      uncertainPart?.hadithChoices === candidates && uncertainPart?.wholeHadith === undefined && uncertainPart?.english === '' &&
        uncertainPart?.partOf === HADITH_UNCERTAIN_NAME && uncertainPart?.note === hadithUncertainPartNote(['a ḥadīth of Ṣaḥīḥ al-Bukhārī']),
      uncertainPart,
    );
    const uncertainWhole = hadithOf(cut(blocks, [entity], ['h2', 0], ['h2', matn.length], uncertain));
    expect('125: …the whole entity selected is shown as before, with no candidates',
      uncertainWhole?.english === 'Synthetic dataset English 7.' && uncertainWhole?.hadithChoices === undefined, uncertainWhole);
    expect('125: …and no candidate’s English is offered to the model',
      !reachesModel(cut(blocks, [entity], ['h2', midway], ['h2', matn.length], uncertain), 'Synthetic dataset English 9.'));

    // No verified English: the note is still the no-offline-source one.
    const unverifiedPart = hadithOf(cut(blocks, [entity], ['h2', midway], ['h2', matn.length]));
    expect('73: no verified English, part of it: the no-offline-source note', unverifiedPart?.note === HADITH_NO_OFFLINE_SOURCE && unverifiedPart?.english === '', unverifiedPart);

    // What is not the ḥadīth's words does not count (review of d3f99d9): a
    // matn printed with its entry number and a closing full stop, selected
    // from its first word to its last, as a touch selection often is.
    const printedMatn = `١٢ - ${matn}.`;
    const numbered = [blocks[0], { ...blocks[1], text: printedMatn, normalized: printedMatn }, blocks[2]];
    const numberedEntity = matnEntity(numbered[1], 'seg#7');
    const wordsOnly = hadithOf(cut(numbered, [numberedEntity], ['h2', printedMatn.indexOf(matn)], ['h2', printedMatn.length - 1], sunnah));
    expect(
      '73: selected from its first word to its last, without the number and the full stop: whole',
      wordsOnly?.arabic === verifiedArabic && wordsOnly?.note === undefined,
      wordsOnly,
    );
    const lastWordShort = hadithOf(cut(numbered, [numberedEntity], ['h2', printedMatn.indexOf(matn)], ['h2', printedMatn.lastIndexOf(' ')], sunnah));
    expect('73: …but without its last word: part of it', lastWordShort?.note === sunnahPartNote && lastWordShort?.english === '', lastWordShort);

    // A span with no letter keeps its own bounds (review of bcc4da6): a
    // selection of its last mark alone is never the whole verified text.
    // Until FOUND_ISSUES 91 it was a segment of that one mark with the part
    // note, which 91 is about; now there is no ḥadīth segment at all, and
    // still nothing of the verified ḥadīth.
    const letterless = '١٢ - .';
    const bare = [blocks[0], { ...blocks[1], text: letterless, normalized: letterless }, blocks[2]];
    const markCut = cut(bare, [matnEntity(bare[1], 'seg#7')], ['h2', letterless.length - 1], ['h2', letterless.length], sunnah);
    expect('73: a span with no letter, its last mark selected: not the whole verified text (since 91, no segment)',
      hadithOf(markCut) === undefined && markCut.segments.every((segment) => !segment.english && segment.arabic !== verifiedArabic), markCut.segments);
  }
}

// ------------------------------------------- the apparatus stripper (lane B3)
//
// `stripApparatus` (retrieval/sharh.ts) feeds every matcher above. Its
// formulae are the only real Arabic here besides the honorifics; the narrators
// and the matn are made-up words, as everywhere in this check.
{
  const matn = text(words(10));
  const tail = text(words(3));
  const strip = (input: string) => stripApparatus(input);

  // FOUND_ISSUES 74: the cut falls at a word's edge.
  expect('74: «رواه» cuts the takhrīj tail', strip(`${matn} رواه ${tail}`) === matn, strip(`${matn} رواه ${tail}`));
  for (const formula of ['ورواه', 'فرواه', 'وأخرجه', 'فأخرجه', 'ومتفق عليه']) {
    expect(
      `74: «${formula}» goes with its conjunction: no «${formula[0]}» is left on the matn`,
      strip(`${matn} ${formula} ${tail}`) === matn,
      strip(`${matn} ${formula} ${tail}`),
    );
  }
  const insideWord = `${matn} ك${'رواه'} ${tail}`;
  expect('74: a formula inside a longer word does not cut', strip(insideWord) === insideWord, strip(insideWord));

  const chain = `عن ${text(words(3))} رضي الله عنه`;
  expect('74: «أنه قال» still closes the isnād', strip(`${chain} أنه قال ${matn}`) === matn, strip(`${chain} أنه قال ${matn}`));
  expect(
    '74: «قالوا» is not «قال»: the isnād ends at the colon after it, leaving no «وا»',
    strip(`${chain} أن قالوا: ${matn}`) === matn,
    strip(`${chain} أن قالوا: ${matn}`),
  );

  // FOUND_ISSUES 75: vowelled text. Each made-up word takes a fatḥa on every
  // letter; the formulae carry their usual ḥarakāt.
  const vowel = (bare: string) => [...bare].map((char) => (char === ' ' ? char : `${char}َ`)).join('');
  const vMatn = vowel(matn);
  const vTail = vowel(tail);
  expect('75: an unvowelled matn is left alone', strip(matn) === matn && strip(vMatn) === vMatn, [strip(matn), strip(vMatn)]);
  for (const formula of ['رَوَاهُ', 'وَرَوَاهُ', 'أَخْرَجَهُ', 'فَأَخْرَجَهُ', 'مُتَّفَقٌ عَلَيْهِ', 'وَفِي رِوَايَةٍ']) {
    expect(`75: a vowelled «${formula}» cuts the takhrīj tail`, strip(`${vMatn} ${formula} ${vTail}`) === vMatn, strip(`${vMatn} ${formula} ${vTail}`));
  }
  const vChain = `عَنْ ${vowel(text(words(3)))} رَضِيَ اللَّهُ عَنْهُمَا قَالَ:`;
  expect('75: a vowelled isnād closes at «قَالَ:»', strip(`${vChain} ${vMatn}`) === vMatn, strip(`${vChain} ${vMatn}`));
  expect(
    '75: …and at «أَنَّهُ قَالَ»',
    strip(`عَنْ ${vowel(text(words(3)))} رَضِيَ اللَّهُ عَنْهُ أَنَّهُ قَالَ ${vMatn}`) === vMatn,
    strip(`عَنْ ${vowel(text(words(3)))} رَضِيَ اللَّهُ عَنْهُ أَنَّهُ قَالَ ${vMatn}`),
  );

  // The isnād's window counts letters, not code points: a chain under 160
  // letters but, vowelled, over 160 code points still closes.
  const longChain = vowel(text(words(20)));
  // «عن » and the chain's letters and spaces, as the window counts them.
  const longBare = 3 + longChain.replace(/َ/g, '').length;
  expect(
    '75: a long vowelled chain (over 160 code points, under 160 letters) is still stripped',
    longChain.length > 160 && longBare < 160 && strip(`عَنْ ${longChain} رَضِيَ اللَّهُ عَنْهُ قَالَ: ${vMatn}`) === vMatn,
    { codePoints: longChain.length, letters: longBare },
  );

  // Only marks are tolerated, no letter variant (review of 6e195fd): a
  // variant-folded «أن رسول الله» matched the «ان» at the end of «كان» and cut
  // the matn after the next «قال:». A narrative opening is not an isnād, bare
  // or vowelled.
  const name = text(words(2));
  const narrative = `${name} كان رسول الله ${text(words(4))} قال: ${text(words(3))}`;
  expect('75: «كان رسول الله … قال:» opens no isnād', strip(narrative) === narrative, strip(narrative));
  const vNarrative = `${vowel(name)} كَانَ رَسُولُ اللَّهِ ${vowel(text(words(4)))} قَالَ: ${vowel(text(words(3)))}`;
  expect('75: …nor vowelled', strip(vNarrative) === vNarrative, strip(vNarrative));
  const bareAlif = `عن ${name} ان رسول الله قال: ${matn}`;
  expect('75: a bare «ان رسول الله» is left as before 75 (no variant folding)', strip(bareAlif) === bareAlif, strip(bareAlif));

  // FOUND_ISSUES 96: «رضى» and «النبى» with alif maqṣūra, as 33 matn blocks
  // of the owner's 9260 print «رضى الله عنه», open an isnād as «رضي» and
  // «النبي» do. The hamza is not folded: no matn block of his books prints a
  // bare «ان رسول الله» or «انه قال», and the check above keeps it so.
  expect('96: «رضى الله عنه قال:» closes the isnād', strip(`عن ${name} رضى الله عنه قال: ${matn}`) === matn, strip(`عن ${name} رضى الله عنه قال: ${matn}`));
  expect('96: …and «عن النبى … قال:»', strip(`عن ${name} عن النبى ${name} قال: ${matn}`) === matn, strip(`عن ${name} عن النبى ${name} قال: ${matn}`));

  // A letter is one character and its marks, read one way only. A window
  // that let `.` take a mark too had more ways to divide a vowelled run the
  // longer it ran, and on 400 vowelled letters with no closer it ran past a
  // minute in Node (measured while writing 75); this one is linear.
  const noCloser = [...text(words(80))].map((char) => (char === ' ' ? char : `${char}َّ`)).join('');
  const startedAt = performance.now();
  const untouched = strip(`عَنْ ${noCloser}`);
  const elapsed = performance.now() - startedAt;
  expect('75: a long vowelled text with no closer is searched quickly, and left whole', elapsed < 250 && untouched === `عَنْ ${noCloser}`, { elapsed });
}

// ------------- cited numbers that do not line up with the file (FOUND_ISSUES 135)
//
// The owner's order of 2026-11-30, item 1: for each collection, check how the
// file numbers its ḥadīth against how books cite them, and where they do not
// line up, search the whole collection by text and treat the cited number only
// as a tiebreaker. His case: «أخبرني عن الإسلام» cited as Ṣaḥīḥ Muslim 8,
// Ḥadīth Jibrīl, which is the file's 92 (its introduction comes first), so ten
// either side of 8 never reached it. Synthetic entries under the real slugs,
// so the measured relations are what is tested; the words are made up, from a
// generator of this section's own, so no other section's words change.
{
  forgetLoadedIndexes();
  const own = generator(20261130);
  const w = () => {
    let out = '';
    for (let i = 0, n = 4 + Math.floor(own() * 3); i < n; i++) out += LETTERS[Math.floor(own() * LETTERS.length)];
    return out;
  };
  const ws = (count: number) => Array.from({ length: count }, w);
  const chain = ['حدثنا', w(), 'عن', w(), 'قال', 'رسول', 'الله'];
  const quote = ws(3);
  const tie = ws(3);
  const sentence = ws(10);
  const sizes: Record<string, number> = { muslim: 460, tirmidhi: 420, riyadussalihin: 200, bukhari: 760 };
  // Where the words are put, by collection and number: `quote` in one entry,
  // `tie` in two different ones, `sentence` (ten words) in two different ones.
  const put: Record<string, Record<number, string[]>> = {
    muslim: { 92: quote, 95: tie, 400: tie },
    tirmidhi: { 370: quote },
    riyadussalihin: { 60: tie, 65: tie },
    bukhari: { 500: sentence, 740: sentence },
  };
  const rows = new Map<string, QulEntry>();
  const resources: QulResource[] = Object.keys(sizes).map((collection) => ({
    id: `qul-135-${collection}`, kind: 'hadith-json', name: collection, fileName: `${collection}.json`, byteSize: 0,
    entryCount: sizes[collection], format: 'json', importedAt: 1, collection,
  }));
  for (const resource of resources) {
    const collection = resource.collection!;
    for (let n = 1; n <= sizes[collection]; n++) {
      const matn = ws(24);
      if (put[collection][n]) matn.splice(8, 0, ...put[collection][n]);
      rows.set(`${resource.id}|${collection}:${n}`, {
        id: `${resource.id}|${collection}:${n}`, resourceId: resource.id, key: `${collection}:${n}`,
        value: { t: 'hadith-json', number: n, idInBook: n, chapterId: 1, chapterEnglish: '', narrator: '', text: `english ${collection} ${n}`, arabic: text([...chain, ...matn]) },
      });
    }
  }
  const storage = {
    async listQulResources() { return resources; },
    async getQulEntries(resourceId: string, keys: string[]) {
      return keys.map((key) => rows.get(`${resourceId}|${key}`)).filter((r): r is QulEntry => r !== undefined);
    },
    async putQulEntries(entries: QulEntry[]) { for (const entry of entries) rows.set(entry.id, entry); },
    async getQulEntry(resourceId: string, key: string) { return rows.get(`${resourceId}|${key}`); },
    async getHadith() { return undefined; },
  } as unknown as StorageAdapter;
  const deps = {
    http: { get: async () => { throw new Error('no network in check H'); } } as unknown as HttpClient,
    storage,
    quran: {} as QuranLookupOptions,
    sunnahApiKey: '',
    hadithScope: null as string | null,
  };
  const card = async (arabic: string, reference: string) =>
    (await enrichSegments([{ type: 'hadith', arabic, english: '', reference }], deps))[0];

  // Which collections' numbers line up, as measured, and where a number may break a tie.
  expect(
    '135: the numbers of Riyāḍ, the Forty, Abū Dāwūd, an-Nasāʾī and Ibn Mājah line up with their files; Bukhārī’s, Muslim’s and Tirmidhī’s do not, and break ties; Mālik’s and Aḥmad’s were never measured and do not',
    ['riyadussalihin', 'nawawi40', 'abudawud', 'nasai', 'ibnmajah'].every((slug) => !numberBreaksTies(slug)) &&
      ['bukhari', 'muslim', 'tirmidhi'].every((slug) => numberBreaksTies(slug)) && !numberBreaksTies('malik') && !numberBreaksTies('ahmad'),
  );
  const muslim8 = citedWindowFor('muslim', 8);
  expect('135: Muslim 8 is looked for around the file’s 92, 75 either side', 8 - muslim8.behind === 17 && 8 + muslim8.ahead === 167, muslim8);
  const muslim2680 = citedWindowFor('muslim', 2680);
  expect('135: Muslim 2680 around the file’s 6,700s (a citation the owner’s cards confirm at 6,740)', 2680 - muslim2680.behind < 6740 && 2680 + muslim2680.ahead > 6740 && muslim2680.ahead + muslim2680.behind === 150, muslim2680);
  expect('135: Tirmidhī’s window is 10 behind and 100 ahead (127)', citedWindowFor('tirmidhi').behind === 10 && citedWindowFor('tirmidhi').ahead === 100);

  // The owner's case: a short quotation cited by Muslim's printed number.
  const jibril = await card(text(quote), 'Ṣaḥīḥ Muslim 8');
  expect(
    '135: three words cited as Muslim 8 and in the file’s 92 only: found, a part of that ḥadīth, its English behind the toggle (it was "No ḥadīth … near number 8")',
    jibril.english === '' && jibril.partOf === 'a ḥadīth of Ṣaḥīḥ Muslim' && jibril.wholeHadith?.english === 'english muslim 92' && jibril.hadithChoices === undefined,
    jibril,
  );
  const tirmidhi = await card(text(quote), 'Jāmiʿ at-Tirmidhī 300');
  expect(
    '135: cited as Tirmidhī 300 and in the file’s 370 only (seventy ahead, as 127 measured): found',
    tirmidhi.partOf === 'a ḥadīth of Jāmiʿ at-Tirmidhī' && tirmidhi.wholeHadith?.english === 'english tirmidhi 370',
    tirmidhi,
  );

  // The tiebreaker: the words in two ḥadīth, one of them where the number lands.
  const muslimRows = [...rows.values()].filter((row) => row.resourceId === 'qul-135-muslim' && row.value.t === 'hadith-json').map((row) => row.value as HadithJsonEntry);
  const tieHits = muslimRows.filter((entry) => containsShortQuote(foldEntry(entry.arabic), tie));
  const broken = chooseShortQuote(tieHits, 8, muslim8, true);
  expect(
    '135: two families, one in the window: the cited number breaks the tie, and says so',
    broken.status === 'matched' && broken.entry.number === 95 && broken.tiebroken === true && broken.rivals?.[0]?.number === 400,
    broken,
  );
  expect('135: …without the tiebreak, as before, ambiguous', chooseShortQuote(tieHits, 8, muslim8).status === 'ambiguous');
  expect('135: …and with it, two families both outside the window stay ambiguous', chooseShortQuote(tieHits, 250, citedWindowFor('muslim', 250), true).status === 'ambiguous');
  // FOUND_ISSUES 137: two families are offered when nothing else answers; three are not.
  const twoOffered = chooseShortQuote(tieHits, 8, { behind: 0, ahead: 100 });
  expect('137: two families, one in the window: both offered, that one first', twoOffered.status === 'ambiguous' && twoOffered.offered?.map((entry) => entry.number).join() === '95,400', twoOffered);
  const third: HadithJsonEntry = { ...tieHits[0], number: 120, arabic: text([...chain, ...ws(10), ...tie, ...ws(14)]) };
  const threeFamilies = chooseShortQuote([...tieHits, third], 8, { behind: 0, ahead: 100 });
  expect('137: three families: ambiguous, and nothing offered', threeFamilies.status === 'ambiguous' && threeFamilies.families === 3 && threeFamilies.offered === undefined, threeFamilies);
  expect('137: two families, neither in the window: nothing offered', chooseShortQuote(tieHits, 250, citedWindowFor('muslim', 250)).status === 'ambiguous' && (chooseShortQuote(tieHits, 250, citedWindowFor('muslim', 250)) as { offered?: unknown }).offered === undefined);
  const tiedCard = await card(text(tie), 'Ṣaḥīḥ Muslim 8');
  expect(
    '135: on the card, a tie the number broke is offered to pick from, the chosen first, and nothing opened (it was "These few words occur in more than one ḥadīth")',
    tiedCard.english === '' && tiedCard.wholeHadith === undefined && tiedCard.partOf === HADITH_UNCERTAIN_NAME &&
      tiedCard.hadithChoices?.map((choice) => choice.position).join() === '95,400',
    tiedCard,
  );
  const tieSearch = await findShortQuote(storage, 'muslim', 8, text(tie));
  expect('135: the sheet’s and the device’s search is not given the tiebreak: still ambiguous there', tieSearch.result.status === 'ambiguous', tieSearch.result);
  const riyadTie = await card(text(tie), 'Riyāḍ aṣ-Ṣāliḥīn 60');
  expect(
    '135: in Riyāḍ, whose numbers line up, the number still never chooses between two (Q3 stands; since 137 both are offered to confirm, the nearer first, nothing opened)',
    riyadTie.wholeHadith === undefined && riyadTie.english === '' && (riyadTie.note ?? '').includes(hadithShortAmbiguousNote('Riyāḍ aṣ-Ṣāliḥīn')) &&
      riyadTie.hadithChoices?.map((choice) => choice.name).join() === 'Riyāḍ aṣ-Ṣāliḥīn 60,Riyāḍ aṣ-Ṣāliḥīn 65',
    riyadTie,
  );

  // The text search: ten words two different ḥadīth of Bukhārī share.
  const sharedCard = await card(text(sentence), 'Ṣaḥīḥ al-Bukhārī 700');
  expect(
    '135: ten words two Bukhārī ḥadīth share, cited 700: the one where 700 lands (500; the file runs behind) is offered first, the other beside it',
    sharedCard.english === '' && sharedCard.partOf === HADITH_UNCERTAIN_NAME && sharedCard.wholeHadith === undefined &&
      sharedCard.hadithChoices?.map((choice) => choice.position).join() === '500,740',
    sharedCard,
  );
  const farCard = await card(text(sentence), 'Ṣaḥīḥ al-Bukhārī 300');
  expect(
    '135: …cited 300, where neither lands: still "matches more than one ḥadīth" (since 137 the two offered to confirm, the number breaking nothing)',
    (farCard.note ?? '').includes('matches more than one ḥadīth') && farCard.wholeHadith === undefined &&
      farCard.hadithChoices?.length === 2 && (farCard.note ?? '').endsWith(hadithOfferedNote(2)),
    farCard,
  );
  forgetLoadedIndexes();
}

// --------------- cited numbers through sunnah.com's numbering (plan step 3)
//
// docs/plans/sunnah-dump-import.md, Design 3: an import converted from
// sunnah.com's dump is numbered as books cite it, and a cited number resolves
// through the import's `num:` row to the file's positions. A synthetic
// «Ṣaḥīḥ Muslim» laid out as the converter writes Muslim: twenty
// «Introduction n» rows first, then 1, 2 … with «8 a», «8 b», «8 c» for 8 and
// one row «100, 101», so no cited number is its position. The app refuses
// such a Muslim until step 5; the paths are tested here all the same, so the
// refusal can be lifted on proof. Words from this section's own generator.
{
  forgetLoadedIndexes();
  const own = generator(20261202);
  const w = () => {
    let out = '';
    for (let i = 0, n = 4 + Math.floor(own() * 3); i < n; i++) out += LETTERS[Math.floor(own() * LETTERS.length)];
    return out;
  };
  const ws = (count: number) => Array.from({ length: count }, w);
  const chain = ['حدثنا', w(), 'عن', w(), 'قال', 'رسول', 'الله'];
  const size = 300;
  const numbers: (string | undefined)[] = [];
  for (let k = 1; k <= 20; k++) numbers.push(`Introduction ${k}`);
  for (let n = 1; numbers.length < size - 1; n++) {
    if (n === 8) numbers.push('8 a', '8 b', '8 c');
    else if (n === 100) numbers.push('100, 101');
    else if (n === 200) numbers.push('200', '200'); // a number sunnah.com repeats (Tirmidhī 55)
    else if (n !== 101) numbers.push(String(n));
  }
  numbers.push(undefined); // one row with no number (Nasāʾī has two, Q11)
  const positionOf = (sunnahNumber: string) => numbers.indexOf(sunnahNumber) + 1;
  const sentence = ws(10);
  const longMatn = ws(14);
  const quote = ws(3);
  const pairedQuote = ws(3);
  const bothQuote = ws(3);
  const oneQuote = ws(3);
  const firstOf200 = positionOf('200');
  const put = new Map<number, string[]>([
    [firstOf200, bothQuote],
    [firstOf200 + 1, [...bothQuote, ...oneQuote]],
    [positionOf('8 b'), sentence],
    [250, sentence],
    [positionOf('18'), longMatn],
    [positionOf('100, 101'), [...[...longMatn].reverse(), ...pairedQuote]],
    [positionOf('50'), quote],
  ]);
  const farNumber = ws(14);
  put.set(positionOf('19'), farNumber);

  const resource: QulResource = {
    id: 'qul-s3-muslim', kind: 'hadith-json', name: 'Ṣaḥīḥ Muslim — sunnah.com', fileName: 'muslim.json', byteSize: 0,
    entryCount: size, format: 'json', importedAt: 1, collection: 'muslim', numbering: 'sunnah',
  };
  const entries: HadithJsonEntry[] = numbers.map((sunnahNumber, i) => {
    const number = i + 1;
    const matn = ws(24);
    const words = put.get(number);
    if (words) matn.splice(8, 0, ...words);
    return {
      t: 'hadith-json', number, idInBook: number, chapterId: 1, chapterEnglish: '', narrator: '',
      text: `english muslim ${number}`, arabic: text([...chain, ...matn]), urn: 5000 + number,
      ...(sunnahNumber ? { sunnahNumber } : {}),
      ...(sunnahNumber === '8 b' ? { grade: 'Sahih' } : {}),
    };
  });
  const rowsFor = (of: QulResource, withNumbers: boolean) => {
    const rows = new Map<string, QulEntry>();
    for (const value of entries) {
      rows.set(`${of.id}|muslim:${value.number}`, { id: `${of.id}|muslim:${value.number}`, resourceId: of.id, key: `muslim:${value.number}`, value });
    }
    if (withNumbers) {
      const key = hadithNumbersKey('muslim');
      rows.set(`${of.id}|${key}`, { id: `${of.id}|${key}`, resourceId: of.id, key, value: buildHadithNumbers('muslim', entries).numbers });
    }
    return rows;
  };
  const storageOf = (resources: QulResource[], rows: Map<string, QulEntry>) =>
    ({
      async listQulResources() { return resources; },
      async getQulEntries(resourceId: string, keys: string[]) {
        return keys.map((key) => rows.get(`${resourceId}|${key}`)).filter((r): r is QulEntry => r !== undefined);
      },
      async putQulEntries(list: QulEntry[]) { for (const entry of list) rows.set(entry.id, entry); },
      async getQulEntry(resourceId: string, key: string) { return rows.get(`${resourceId}|${key}`); },
      async getHadith() { return undefined; },
    }) as unknown as StorageAdapter;
  const storage = storageOf([resource], rowsFor(resource, true));
  const deps = {
    http: { get: async () => { throw new Error('no network in check H'); } } as unknown as HttpClient,
    storage,
    quran: {} as QuranLookupOptions,
    sunnahApiKey: '',
    hadithScope: null as string | null,
  };
  const card = async (arabic: string, reference: string) =>
    (await enrichSegments([{ type: 'hadith', arabic, english: '', reference }], deps))[0];

  const numbering = await hadithNumberingOf(storage, resource);
  expect('sunnah step 3: the layout puts no cited number at its position (8 a is the file’s 28)', positionOf('8 a') === 28 && positionOf('100, 101') === 122, [positionOf('8 a'), positionOf('100, 101')]);
  expect(
    'sunnah step 3: the num: row resolves a lettered number to its chains, a paired row from either number, and leaves «Introduction n» unresolved',
    numbering.kind === 'sunnah' && numbering.positionsOf(8).join() === '28,29,30' && numbering.positionsOf(100).join() === '122' &&
      numbering.positionsOf(101).join() === '122' && numbering.positionsOf(9).join() === '31' && numbering.positionsOf(3).join() === '23' &&
      numbering.positionsOf(5000).length === 0,
    [numbering.positionsOf(8), numbering.positionsOf(101), numbering.positionsOf(3)],
  );
  const landing8 = numbering.landing(8);
  expect(
    'sunnah step 3: the neighbour window is counted in sunnah.com’s numbers: 8 lands at 28, and 1 … 18 are the file’s 21 … 40',
    landing8?.at === 28 && landing8.from === 21 && landing8.to === positionOf('18'),
    landing8,
  );
  expect('sunnah step 3: a number with no neighbour in the import lands nowhere', numbering.landing(5000) === null);
  expect(
    'sunnah step 3: within the window means within ten of the cited number in its numbering, not in positions',
    nearCited(numbering, 8, positionOf('18')) && !nearCited(numbering, 8, positionOf('19')) && nearCited(POSITION_NUMBERING, 8, 18) && !nearCited(POSITION_NUMBERING, 8, 28),
  );

  // The number path (`findLocalHadith`): the card's, the sheet's and the device's.
  const lettered = await findLocalHadith(storage, 'muslim:8', text(sentence));
  expect(
    'sunnah step 3: Muslim 8 with words of «8 b»: found at the cited number itself (offset 0), the file’s 29',
    lettered?.entry.number === positionOf('8 b') && lettered.offset === 0 && lettered.citable,
    lettered && { number: lettered.entry.number, offset: lettered.offset },
  );
  const paired = await findLocalHadith(storage, 'muslim:101', text([...longMatn].reverse()));
  expect('sunnah step 3: Muslim 101 finds the row «100, 101»', paired?.entry.number === 122 && paired.offset === 0, paired?.entry.number);
  const neighbour = await findLocalHadith(storage, 'muslim:8', text(longMatn));
  expect(
    'sunnah step 3: words of Muslim 18 cited as 8: found ten numbers on (offset 10), though nineteen positions on',
    neighbour?.entry.number === positionOf('18') && neighbour.offset === 10,
    neighbour && { number: neighbour.entry.number, offset: neighbour.offset },
  );
  const pairedShort = await findLocalHadith(storage, 'muslim:101', text(pairedQuote));
  expect(
    'sunnah step 3: three words of the row «100, 101», cited as 101: confirmed at the cited number, the row not refused as its own neighbour (100)',
    pairedShort?.entry.number === positionOf('100, 101') && pairedShort.shortQuote === true && pairedShort.offset === 0,
    pairedShort && { number: pairedShort.entry.number, offset: pairedShort.offset },
  );
  expect(
    'sunnah step 3: three words both rows of a repeated number (200, twice) hold: two ḥadīth, so neither is confirmed',
    (await findLocalHadith(storage, 'muslim:200', text(bothQuote))) === null,
  );
  const oneOf200 = await findLocalHadith(storage, 'muslim:200', text(oneQuote));
  expect('sunnah step 3: …and three words only the second holds: that one', oneOf200?.entry.number === firstOf200 + 1 && oneOf200.shortQuote === true, oneOf200?.entry.number);
  expect('sunnah step 3: words of Muslim 19 cited as 8: eleven numbers on, not found', (await findLocalHadith(storage, 'muslim:8', text(farNumber))) === null);
  expect('sunnah step 3: a number the import does not have finds nothing', (await findLocalHadith(storage, 'muslim:5000', text(sentence))) === null);

  // The short quotation: its window drawn where the cited number lands.
  const short = await findShortQuote(storage, 'muslim', 50, text(quote));
  expect(
    'sunnah step 3: three words cited as Muslim 50: found at the file’s 72, distance 0, in a window of Muslim 40 … 60',
    short.result.status === 'matched' && short.result.entry.number === positionOf('50') && short.result.distance === 0 &&
      positionOf('50') - short.window.behind === positionOf('40') && positionOf('50') + short.window.ahead === positionOf('60'),
    [short.result, short.window],
  );
  expect('sunnah step 3: …and cited as Muslim 61, eleven numbers off: none near', (await findShortQuote(storage, 'muslim', 61, text(quote))).result.status === 'none-near');
  const shortCard = await card(text(quote), 'Ṣaḥīḥ Muslim 50');
  expect(
    'sunnah step 3: on the card, that short quotation is a part of the file’s 72, confirmed (nothing offered)',
    shortCard.english === '' && shortCard.wholeHadith?.english === `english muslim ${positionOf('50')}` && shortCard.hadithChoices === undefined,
    shortCard,
  );

  // The text search: ten words two ḥadīth share, one of them where the number lands.
  const hint = numberHintFor('muslim', 8, numbering);
  expect('sunnah step 3: the text search’s hint for Muslim 8 is in the dataset’s numbering, landing at 28', hint?.inDatasetNumbering === true && hint.landing?.at === 28 && hint.window === undefined, hint);
  expect('sunnah step 3: no hint for a number the import does not have', numberHintFor('muslim', 5000, numbering) === undefined);
  // A part whose words a second ḥadīth also holds is not stood behind
  // (FOUND_ISSUES 125), so it is offered; what the number changes is which
  // is chosen: proved by it, as Riyāḍ's are (`inDatasetNumbering`, not 135's
  // tiebreak, which `numberBreaksTies` withholds from this import), «8 b»
  // comes first. (The names print positions until step 4 names an entry by
  // its number.)
  const tied = await card(text(sentence), 'Ṣaḥīḥ Muslim 8');
  expect(
    'sunnah step 3: ten words in «8 b» and in the file’s 250, cited Muslim 8: «8 b» is chosen by its number and offered first, not "more than one ḥadīth"',
    tied.hadithChoices?.[0]?.english === `english muslim ${positionOf('8 b')}` && tied.hadithChoices[1]?.english === 'english muslim 250' &&
      !(tied.note ?? '').includes('more than one ḥadīth'),
    tied,
  );

  // FOUND_ISSUES 135's path is unchanged for a position import.
  expect(
    'sunnah step 3: Muslim breaks ties by its measured window as a hadith-json import, never as a sunnah.com one',
    numberBreaksTies('muslim') && numberBreaksTies('muslim', POSITION_NUMBERING) && !numberBreaksTies('muslim', numbering),
  );
  const positionHint = numberHintFor('muslim', 8, POSITION_NUMBERING, { tiebreak: true });
  expect(
    'sunnah step 3: …and its hint there is 135’s, unchanged: not in the dataset’s numbering, the window around the file’s 92',
    positionHint?.inDatasetNumbering === false && positionHint.landing === undefined && positionHint.window?.from === 17 && positionHint.window.to === 167,
    positionHint,
  );

  // The `num:` row is derived data: missing, it is rebuilt; with rows lost too, nothing resolves and nothing throws.
  const rebuiltResource = { ...resource, id: 'qul-s3-muslim-norow' };
  const rebuiltStorage = storageOf([rebuiltResource], rowsFor(rebuiltResource, false));
  const rebuilt = await hadithNumberingOf(rebuiltStorage, rebuiltResource);
  expect('sunnah step 3: a missing num: row is rebuilt from the entries, the same answers', rebuilt.positionsOf(8).join() === '28,29,30' && rebuilt.positionsOf(101).join() === '122');
  const olderResource = { ...resource, id: 'qul-s3-muslim-v0' };
  const olderRows = rowsFor(olderResource, true);
  const olderKey = `${olderResource.id}|${hadithNumbersKey('muslim')}`;
  olderRows.set(olderKey, { ...olderRows.get(olderKey)!, value: { t: 'hadith-numbers', v: 0, collection: 'muslim', map: { '8': [1] } } });
  const older = await hadithNumberingOf(storageOf([olderResource], olderRows), olderResource);
  expect('sunnah step 3: a num: row of another version is not read but rebuilt', older.positionsOf(8).join() === '28,29,30', older.positionsOf(8));
  const lostResource = { ...resource, id: 'qul-s3-muslim-lost' };
  const lostRows = rowsFor(lostResource, false);
  lostRows.delete(`${lostResource.id}|muslim:150`);
  const lostStorage = storageOf([lostResource], lostRows);
  let lostFound: unknown = 'threw';
  try {
    lostFound = await findLocalHadith(lostStorage, 'muslim:8', text(sentence));
  } catch {
    // recorded by the check below
  }
  expect('sunnah step 3: no num: row and a row lost: the number finds nothing, and nothing throws', lostFound === null, lostFound);
  lostRows.set(`${lostResource.id}|muslim:150`, rowsFor(lostResource, false).get(`${lostResource.id}|muslim:150`)!);
  expect(
    'sunnah step 3: …and that is not remembered: with the row back, the next lookup finds it',
    (await findLocalHadith(lostStorage, 'muslim:8', text(sentence)))?.entry.number === positionOf('8 b'),
  );

  // Plan step 4: an entry of the dump is named and linked as sunnah.com cites
  // it, its English attributed to the dump, and its grade given beside.
  const lettered4 = await findLocalHadith(storage, 'muslim:8', text(sentence));
  expect('sunnah step 4: Muslim 8 found as «8 b» is cited «8b», at muslim:8b', lettered4?.citation?.number === '8b' && lettered4.citation.url === 'https://sunnah.com/muslim:8b', lettered4?.citation);
  const paired4 = await findLocalHadith(storage, 'muslim:101', text([...longMatn].reverse()));
  expect('sunnah step 4: the row «100, 101» is cited «100, 101», at muslim:100, as sunnah.com names and links it', paired4?.citation?.number === '100, 101' && paired4.citation.url === 'https://sunnah.com/muslim:100', paired4?.citation);
  const sheetOptions = { online: false, preferred: 'hadith-json' as const, sunnahApiKey: '' };
  const sheet = await lookupHadith(deps.http, storage, { reference: 'muslim:8', arabicText: text(sentence) }, sheetOptions);
  expect(
    // The record keeps the book's own number, as for Riyāḍ (a parsed reference wins); the sheet shows neither it nor the link today.
    'sunnah step 4: the sheet’s record links muslim:8b, attributes it to the dump and carries sunnah.com’s grade apart from dorar’s',
    sheet.record?.number === '8' && sheet.record.sourceUrl === 'https://sunnah.com/muslim:8b' && sheet.record.fromDump === true &&
      sheet.record.sunnahGrade === 'Sahih' && sheet.record.grade === null && sheet.record.english === `english muslim ${positionOf('8 b')}`,
    sheet.record,
  );
  const sheetShort = await lookupHadith(deps.http, storage, { reference: 'muslim:50', arabicText: text(quote) }, sheetOptions);
  expect('sunnah step 4: …and an entry with no grade has none', sheetShort.record?.sourceUrl === 'https://sunnah.com/muslim:50' && sheetShort.record.fromDump === true && sheetShort.record.sunnahGrade === undefined, sheetShort.record);
  const shortCard4 = await card(text(quote), 'Ṣaḥīḥ Muslim 50');
  expect(
    'sunnah step 4: on the card, the short quotation’s part names Ṣaḥīḥ Muslim 50 (the file’s 72), and the whole behind the toggle is the dump’s',
    shortCard4.partOf === 'Ṣaḥīḥ Muslim 50' && shortCard4.wholeHadith?.fromDump === true,
    shortCard4,
  );
  const tied4 = await card(text(sentence), 'Ṣaḥīḥ Muslim 8');
  const second = numbers[249];
  expect(
    'sunnah step 4: the offered candidates are named by their numbers (8b; the file’s 250 by its own), keep their positions in `at`, and are the dump’s',
    tied4.hadithChoices?.map((choice) => `${choice.name}@${choice.at}`).join() === `Ṣaḥīḥ Muslim 8b@${positionOf('8 b')},Ṣaḥīḥ Muslim ${second}@250` &&
      tied4.hadithChoices.every((choice) => choice.fromDump === true && choice.position === undefined),
    tied4.hadithChoices,
  );
  expect(
    'sunnah step 4: the excerpt finds a candidate’s entry by `at`, not by the number in its name',
    JSON.stringify(choiceEntry(tied4.hadithChoices![0])) === JSON.stringify({ collection: 'muslim', number: positionOf('8 b') }),
    choiceEntry(tied4.hadithChoices![0]),
  );
  const whole4 = await card(text(longMatn), 'Ṣaḥīḥ Muslim 18');
  expect(
    'sunnah step 4: fourteen words of Muslim 18 (the file’s 40), cited so: a part named Ṣaḥīḥ Muslim 18, referenced muslim:18, the whole the dump’s',
    whole4.partOf === 'Ṣaḥīḥ Muslim 18' && whole4.reference === 'muslim:18' && whole4.wholeHadith?.english === `english muslim ${positionOf('18')}` && whole4.wholeHadith.fromDump === true,
    whole4,
  );
  const graded4 = await card(entries[positionOf('8 b') - 1].arabic, 'Ṣaḥīḥ Muslim 8');
  expect(
    'sunnah step 4: the whole of «8 b», cited Muslim 8: its English, referenced muslim:8b, with sunnah.com’s grade in the note',
    graded4.english === `english muslim ${positionOf('8 b')}` && graded4.reference === 'muslim:8b' && (graded4.note ?? '').includes('Grade (sunnah.com): Sahih.'),
    graded4,
  );

  // Plan step 5: the Settings report resolves the book's printed numbers
  // through the import's numbering (hadithJsonReport.ts).
  const reportBlock = (id: string, hadithNumber: string, words: string) =>
    ({ id, bookId: 'book-s5', type: 'hadith_matn', text: words, hadithNumber } as unknown as Block);
  const reportStorage = {
    ...storage,
    async listBlocks() {
      return [
        reportBlock('r1', '8', entries[positionOf('8 b') - 1].arabic),
        reportBlock('r2', '9', text(longMatn)),
        reportBlock('r3', '30', text(farNumber)),
      ];
    },
  } as unknown as StorageAdapter;
  const report = await matchBookAgainstCollection(reportStorage, { id: 'book-s5', title: 'A sharḥ of Muslim' } as never, resource);
  expect(
    'sunnah step 5: the report reads Muslim 8 at «8 b» (by number), 9 as Muslim 18 nine numbers on (a neighbour), and Muslim 19 cited 30 as drifted by −11 in sunnah.com’s numbers',
    report.byNumber === 1 && report.byNeighbour === 1 && report.unmatched.length === 1 &&
      report.unmatched[0].reason === 'drifted' && report.unmatched[0].bestElsewhere?.number === 19 && report.unmatched[0].bestElsewhere.offset === -11,
    report,
  );
  forgetLoadedIndexes();
}

// ------------------- a quotation identified from its card or passage (FOUND_ISSUES 136)
//
// The owner's order of 2026-11-30, item 2: "Short quotes: use the card's
// context. If a neighbouring segment of the same card or block resolved to a
// ḥadīth whose text contains this quote, use it." His card: three words of
// Ḥadīth Jibrīl unidentified beside eleven of it found as Riyāḍ 60. Made-up
// words from this section's own generator; Riyāḍ's slug, so names carry the
// number.
{
  forgetLoadedIndexes();
  const own = generator(20261131);
  const w = () => {
    let out = '';
    for (let i = 0, n = 4 + Math.floor(own() * 3); i < n; i++) out += LETTERS[Math.floor(own() * LETTERS.length)];
    return out;
  };
  const ws = (count: number) => Array.from({ length: count }, w);
  const chain = ['حدثنا', w(), 'عن', w(), 'قال', 'رسول', 'الله'];
  const matn = ws(32);
  // The narrative formula, at the end of the matn: in the ḥadīth, and proof of nothing.
  const formula = ['فقال', 'سمعت', 'رسول', 'الله'];
  const rows = new Map<string, QulEntry>();
  const resource: QulResource = {
    id: 'qul-136', kind: 'hadith-json', name: 'riyadussalihin', fileName: 'riyad.json', byteSize: 0,
    entryCount: 80, format: 'json', importedAt: 1, collection: 'riyadussalihin',
  };
  for (let n = 1; n <= 80; n++) {
    rows.set(`qul-136|riyadussalihin:${n}`, {
      id: `qul-136|riyadussalihin:${n}`, resourceId: 'qul-136', key: `riyadussalihin:${n}`,
      value: { t: 'hadith-json', number: n, idInBook: n, chapterId: 1, chapterEnglish: '', narrator: '', text: `english riyadussalihin ${n}`, arabic: text([...chain, ...(n === 60 ? [...matn, ...formula] : ws(24))]) },
    });
  }
  const storage = {
    async listQulResources() { return [resource]; },
    async getQulEntries(resourceId: string, keys: string[]) {
      return keys.map((key) => rows.get(`${resourceId}|${key}`)).filter((r): r is QulEntry => r !== undefined);
    },
    async putQulEntries(entries: QulEntry[]) { for (const entry of entries) rows.set(entry.id, entry); },
    async getQulEntry(resourceId: string, key: string) { return rows.get(`${resourceId}|${key}`); },
    async getHadith() { return undefined; },
  } as unknown as StorageAdapter;
  const deps = {
    http: { get: async () => { throw new Error('no network in check H'); } } as unknown as HttpClient,
    storage,
    quran: {} as QuranLookupOptions,
    sunnahApiKey: '',
    hadithScope: 'riyadussalihin' as string | null,
  };
  const seg = (words: readonly string[], reference?: string): TranslatedSegment => ({ type: 'hadith', arabic: `((${text(words)}))`, english: '', reference });
  const three = matn.slice(4, 7);
  const eleven = matn.slice(12, 23);
  const RIYAD_60 = 'Riyāḍ aṣ-Ṣāliḥīn 60';

  const [alone] = await enrichSegments([seg(three)], deps);
  expect('136: (the setup: three words citing nothing are not identified alone)', alone.partOf === undefined && alone.english === '', alone);
  const [short, long] = await enrichSegments([seg(three), seg(eleven, 'Riyāḍ aṣ-Ṣāliḥīn 60')], deps);
  expect('136: (the setup: the eleven words are Riyāḍ 60, with the toggle)', long.partOf === RIYAD_60 && long.wholeHadith !== undefined, long);
  expect(
    '136: three words beside them, in the same card and in that ḥadīth: part of Riyāḍ 60, its English behind the toggle, the card named as the reason',
    short.partOf === RIYAD_60 && short.english === '' && short.reference === 'riyadussalihin:60' &&
      short.wholeHadith?.english === 'english riyadussalihin 60' &&
      (short.note ?? '').startsWith(hadithContextNote('card', RIYAD_60)) && (short.note ?? '').endsWith(hadithPartNote(RIYAD_60)),
    short,
  );
  const [after] = await enrichSegments([seg(eleven, 'Riyāḍ aṣ-Ṣāliḥīn 60'), seg(three)], deps).then((out) => [out[1]]);
  expect('136: …in either order', after.partOf === RIYAD_60, after);

  const swapped = [three[1], three[0], three[2]];
  const [notInOrder] = await enrichSegments([seg(swapped), seg(eleven, 'Riyāḍ aṣ-Ṣāliḥīn 60')], deps);
  expect('136: the same words out of order are not in that ḥadīth: not identified', notInOrder.partOf === undefined && notInOrder.wholeHadith === undefined, notInOrder);
  const [two] = await enrichSegments([seg(matn.slice(4, 6)), seg(eleven, 'Riyāḍ aṣ-Ṣāliḥīn 60')], deps);
  expect('136: two words are too few, whatever the context', two.partOf === undefined, two);
  const elsewhere = ws(3);
  const [stranger] = await enrichSegments([seg(elsewhere), seg(eleven, 'Riyāḍ aṣ-Ṣāliḥīn 60')], deps);
  expect('136: words the neighbour’s ḥadīth does not hold: not identified', stranger.partOf === undefined, stranger);

  // The passage: the numbered ḥadīth the selection comments on.
  const known = [{ reference: 'riyadussalihin:60', arabic: text([...chain, ...matn]) }];
  const [fromPassage] = await enrichSegments([seg(three)], { ...deps, knownHadith: known });
  expect(
    '136: three words in the ḥadīth the passage comments on, confirmed at its printed number: part of it, the passage named',
    fromPassage.partOf === RIYAD_60 && fromPassage.wholeHadith?.english === 'english riyadussalihin 60' &&
      (fromPassage.note ?? '').startsWith(hadithContextNote('passage', RIYAD_60)),
    fromPassage,
  );
  const [offByOne] = await enrichSegments([seg(three)], { ...deps, knownHadith: [{ reference: 'riyadussalihin:61', arabic: text([...chain, ...matn]) }] });
  expect('136: …printed one off, as the owner’s sharḥ prints 322 of them: found by the matn all the same', offByOne.partOf === RIYAD_60, offByOne);
  const [unconfirmed] = await enrichSegments([seg(three)], { ...deps, knownHadith: [{ reference: 'riyadussalihin:60', arabic: text(ws(30)) }] });
  const [formulaOnly] = await enrichSegments([seg(formula)], { ...deps, knownHadith: known });
  expect('136: the narrative formula alone, though the ḥadīth holds it, identifies nothing', formulaOnly.partOf === undefined && formulaOnly.wholeHadith === undefined, formulaOnly);
  expect('136: a printed number whose matn does not agree gives no context', unconfirmed.partOf === undefined, unconfirmed);

  // An uncertain part is settled by its context too: six words, too few to
  // stand behind (125), beside the eleven.
  const six = matn.slice(24, 30);
  const [sixAlone] = await enrichSegments([seg(six)], deps);
  expect('136: (the setup: six words alone are offered among candidates)', sixAlone.partOf === HADITH_UNCERTAIN_NAME, sixAlone);
  const [sixBeside] = await enrichSegments([seg(six), seg(eleven, 'Riyāḍ aṣ-Ṣāliḥīn 60')], deps);
  expect('136: …beside the eleven in the same card: part of Riyāḍ 60, with the toggle, no candidates', sixBeside.partOf === RIYAD_60 && sixBeside.hadithChoices === undefined && sixBeside.wholeHadith !== undefined, sixBeside);
  // …but a neighbour offered among candidates is no context.
  const [threeBesideSix] = await enrichSegments([seg(three), seg(matn.slice(24, 30))], deps);
  expect('136: a neighbour that is itself only offered among candidates identifies nothing', threeBesideSix.partOf === undefined, threeBesideSix);

  // The passage's numbered ḥadīth, as the reader hands them over.
  const block = (id: string, type: BlockType, hadithNumber: string | null, words: string): Block =>
    ({ id, type, text: words, hadithNumber } as unknown as Block);
  const blocks = [
    block('b1', 'hadith_matn', '59', 'x'), block('b2', 'hadith_matn', '60', 'matn sixty'), block('b3', 'chapter_title', null, '[الشرح]'),
    block('b4', 'sharh', null, 'one'), block('b5', 'sharh', null, 'two'), block('b6', 'hadith_matn', '61', 'matn sixty-one'),
  ];
  const passage = hadithInPassage(blocks, { startBlockId: 'b4', endBlockId: 'b5' }, 'riyadussalihin');
  expect('136: commentary after «[الشرح]» comments on the matn before the heading', passage.map((k) => k.reference).join() === 'riyadussalihin:60' && passage[0].arabic === 'matn sixty', passage);
  expect('136: a selection reaching the next matn holds it too', hadithInPassage(blocks, { startBlockId: 'b5', endBlockId: 'b6' }, 'riyadussalihin').map((k) => k.reference).join() === 'riyadussalihin:60,riyadussalihin:61');
  expect('136: none in a book whose numbers do not line up with its file (a sharḥ of Bukhārī)', hadithInPassage(blocks, { startBlockId: 'b4', endBlockId: 'b5' }, 'bukhari').length === 0);
  expect('136: none without a collection', hadithInPassage(blocks, { startBlockId: 'b4', endBlockId: 'b5' }, null).length === 0);
  expect(
    'sunnah step 5: a sharḥ of Bukhārī imported from sunnah.com’s dump (numbered as books cite it) does look up the passage’s ḥadīth',
    hadithInPassage(blocks, { startBlockId: 'b4', endBlockId: 'b5' }, 'bukhari', 'sunnah').map((k) => k.reference).join() === 'bukhari:60',
  );
  forgetLoadedIndexes();
}

// The review of 9ef2b04: a quotation named from its context in a collection
// whose numbers are not citable keeps the model's citation only as the other
// paths keep one, and the commonest words prove nothing.
{
  forgetLoadedIndexes();
  const own = generator(20261132);
  const w = () => {
    let out = '';
    for (let i = 0, n = 4 + Math.floor(own() * 3); i < n; i++) out += LETTERS[Math.floor(own() * LETTERS.length)];
    return out;
  };
  const ws = (count: number) => Array.from({ length: count }, w);
  const chain = ['حدثنا', w(), 'عن', w(), 'قال', 'رسول', 'الله'];
  const matn = ws(32);
  const common = ['قال', 'الله', 'تعالى'];
  // Two different ḥadīth that open alike in words that are mostly the formula (123's «لا تغضب»).
  const opening = ['جاء', 'رجل', 'إلى', 'رسول', 'الله', 'فقال'];
  const rows = new Map<string, QulEntry>();
  const resource: QulResource = {
    id: 'qul-136b', kind: 'hadith-json', name: 'bukhari', fileName: 'bukhari.json', byteSize: 0,
    entryCount: 80, format: 'json', importedAt: 1, collection: 'bukhari',
  };
  for (let n = 1; n <= 80; n++) {
    rows.set(`qul-136b|bukhari:${n}`, {
      id: `qul-136b|bukhari:${n}`, resourceId: 'qul-136b', key: `bukhari:${n}`,
      value: { t: 'hadith-json', number: n, idInBook: n, chapterId: 1, chapterEnglish: '', narrator: '', text: `english bukhari ${n}`, arabic: text([...chain, ...(n === 60 ? [...matn, ...common] : n === 30 || n === 40 ? [...opening, ...ws(20)] : ws(24))]) },
    });
  }
  const storage = {
    async listQulResources() { return [resource]; },
    async getQulEntries(resourceId: string, keys: string[]) {
      return keys.map((key) => rows.get(`${resourceId}|${key}`)).filter((r): r is QulEntry => r !== undefined);
    },
    async putQulEntries(entries: QulEntry[]) { for (const entry of entries) rows.set(entry.id, entry); },
    async getQulEntry(resourceId: string, key: string) { return rows.get(`${resourceId}|${key}`); },
    async getHadith() { return undefined; },
  } as unknown as StorageAdapter;
  const deps = {
    http: { get: async () => { throw new Error('no network in check H'); } } as unknown as HttpClient,
    storage,
    quran: {} as QuranLookupOptions,
    sunnahApiKey: '',
    hadithScope: 'bukhari' as string | null,
  };
  const seg = (words: readonly string[], reference?: string): TranslatedSegment => ({ type: 'hadith', arabic: `((${text(words)}))`, english: '', reference });
  const eleven = seg(matn.slice(12, 23), 'Ṣaḥīḥ al-Bukhārī 62');
  const BUKHARI_PART = 'a ḥadīth of Ṣaḥīḥ al-Bukhārī';
  const [wrongCitation] = await enrichSegments([seg(matn.slice(4, 7), 'Ṣaḥīḥ Muslim 2310'), eleven], deps);
  expect(
    '136: found from the card in Bukhārī, cited as another collection: the collection’s name, not the citation, and "The model cited …"',
    wrongCitation.partOf === BUKHARI_PART && wrongCitation.reference === 'Ṣaḥīḥ al-Bukhārī' &&
      (wrongCitation.note ?? '').includes('The model cited Ṣaḥīḥ Muslim 2310.'),
    wrongCitation,
  );
  const [noCitation] = await enrichSegments([seg(matn.slice(4, 7)), eleven], deps);
  expect('136: …and citing nothing: the collection’s name, no "The model cited"', noCitation.reference === 'Ṣaḥīḥ al-Bukhārī' && !(noCitation.note ?? '').includes('The model cited'), noCitation);
  const [commonWords] = await enrichSegments([seg(common), eleven], deps);
  expect('136: «قال الله تعالى», though in that ḥadīth, identifies nothing', commonWords.partOf === undefined, commonWords);
  // FOUND_ISSUES 137: an ambiguity whose contenders matched on little but the formula offers nothing.
  const [formulaTie] = await enrichSegments([seg([...opening, w()])], deps);
  expect(
    '137: two ḥadīth matched on «جاء رجل إلى رسول الله فقال» are not offered: the ambiguity note alone',
    formulaTie.hadithChoices === undefined && formulaTie.partOf === undefined && (formulaTie.note ?? '').includes('matches more than one ḥadīth'),
    formulaTie,
  );
  forgetLoadedIndexes();
}

// ------------------- the owner's confirmation, kept per passage (FOUND_ISSUES 137)
//
// The owner's order of 2026-11-30, item 4: "store my confirmation per
// passage". Keyed by book, block and the quoted words folded, so a
// retranslation, which cuts and brackets the words its own way, finds it, and
// so does any other card over the same words of the same block. Made-up words.
{
  const own = generator(20261133);
  const w = () => {
    let out = '';
    for (let i = 0, n = 4 + Math.floor(own() * 3); i < n; i++) out += LETTERS[Math.floor(own() * LETTERS.length)];
    return out;
  };
  const ws = (count: number) => Array.from({ length: count }, w);
  const quote = ws(4);
  const before = ws(6);
  const blocks = [
    { id: 'p1:1', text: text(ws(12)) },
    { id: 'p1:2', text: `${text(before)} قال: ((${text(quote)})) ${text(ws(5))}` },
    { id: 'p1:3', text: `${text(ws(3))} ${text(quote)} ${text(ws(3))}` },
  ];
  const one = hadithPassageKey('shamela-1', blocks, `((${text(quote)}))`);
  const two = hadithPassageKey('shamela-1', blocks, `«${text(quote)}» .`);
  expect('137: the same words bracketed two ways are one passage, in the first block that holds them', one !== null && one.key === two?.key && one.blockId === 'p1:2' && one.quote === text(quote), [one, two]);
  expect('137: …and the key names the book, the block and the words', one?.key === `shamela-1|p1:2|${text(quote)}`, one);
  expect('137: the same words in another book are another passage', hadithPassageKey('shamela-2', blocks, text(quote))?.key !== one?.key);
  expect('137: the same words read in a later block only are another passage', hadithPassageKey('shamela-1', blocks.slice(2), text(quote))?.key === `shamela-1|p1:3|${text(quote)}`);
  expect('137: words no one block holds (across two) have no passage', hadithPassageKey('shamela-1', blocks, text([...quote.slice(2), ...ws(2)])) === null);

  const choice = (name: string, position?: number): HadithChoice => ({ name, ...(position !== undefined ? { position } : {}), words: '…', english: `english ${name}`, source: 'hadith-json' });
  const offered = [choice('a ḥadīth of Ṣaḥīḥ al-Bukhārī', 500), choice('a ḥadīth of Ṣaḥīḥ al-Bukhārī', 740)];
  expect('137: a confirmation names a choice by its name and position', confirmedChoice(offered, { name: 'a ḥadīth of Ṣaḥīḥ al-Bukhārī', position: 740 }) === 1 && confirmedChoice(offered, { name: 'a ḥadīth of Ṣaḥīḥ al-Bukhārī' }) === -1);
  const segment = (arabic: string, extra: Partial<TranslatedSegment> = {}): TranslatedSegment => ({ type: 'hadith', arabic, english: '', partOf: HADITH_UNCERTAIN_NAME, hadithChoices: offered, ...extra });
  const confirmations = new Map([[one!.key, { name: 'a ḥadīth of Ṣaḥīḥ al-Bukhārī', position: 740 }]]);
  const shown = withHadithConfirmations([segment(`«${text(quote)}»`), { type: 'prose', arabic: 'x', english: 'y' }], 'shamela-1', blocks, confirmations);
  expect('137: a retranslated card over the same words shows the confirmed choice picked', shown[0].hadithPicked === 1 && shown[0].english === '' && shown[1].hadithPicked === undefined, shown);
  const ownPick = withHadithConfirmations([segment(text(quote), { hadithPicked: 0 })], 'shamela-1', blocks, confirmations);
  expect('137: a pick made on the card itself wins', ownPick[0].hadithPicked === 0);
  const otherChoices = withHadithConfirmations([segment(text(quote), { hadithChoices: [offered[0]] })], 'shamela-1', blocks, confirmations);
  expect('137: a card whose candidates do not include the confirmed one shows nothing picked', otherChoices[0].hadithPicked === undefined);
  const elsewhere = withHadithConfirmations([segment(text(quote))], 'shamela-1', blocks.slice(2), confirmations);
  expect('137: the same words in another block are not confirmed by this one', elsewhere[0].hadithPicked === undefined);
  const untouched = [segment(text(quote))];
  expect('137: with no confirmations the segments are returned as they are', withHadithConfirmations(untouched, 'shamela-1', blocks, new Map()) === untouched);
}

// -------------- turath.io's honorific signs (FOUND_ISSUES 186)
//
// A book imported from turath.io prints ﵁ for «رضي الله عنه», ﷺ for the ṣalāh,
// ﵇ for «عليه السلام», ﷿ for «عز وجل», and so on (HONORIFIC_LIGATURES); a
// crawled book and the dataset spell the words. Placed last so the seeded
// words of every case above are the words they were before it.
{
  const name = text(words(2));
  const matn = text(words(10));
  const strip = (input: string) => stripApparatus(input);
  expect('186: «عن … ﵁ قال:» closes the isnād', strip(`عن ${name} ﵁ قال: ${matn}`) === matn, strip(`عن ${name} ﵁ قال: ${matn}`));
  expect('186: «عن … ﵄ أنه قال» closes it too', strip(`عن ${name} ﵄ أنه قال ${matn}`) === matn, strip(`عن ${name} ﵄ أنه قال ${matn}`));
  for (const sign of ['﵂', '﵃', '﵅']) {
    expect(`186: ${sign} closes it like ﵁`, strip(`عن ${name} ${sign} قال: ${matn}`) === matn, strip(`عن ${name} ${sign} قال: ${matn}`));
  }
  expect(
    '186: «﵁ أن رسول الله ﷺ قال:» closes at «قال:»',
    strip(`عن ${name} ﵁ أن رسول الله ﷺ قال: ${matn}`) === matn,
    strip(`عن ${name} ﵁ أن رسول الله ﷺ قال: ${matn}`),
  );
  expect('186: a sign with no «قال» after it opens no cut', strip(`${name} ﵁ ${matn}`) === `${name} ﵁ ${matn}`, strip(`${name} ﵁ ${matn}`));

  // The fold: every sign's spelled form is gone, so the turath and the
  // spelled printing are one stream of words, and the map still leads back.
  const parts = [words(4), words(4), words(4), words(4), words(4)];
  const spelled = `${text(parts[0])} عليه السلام ${text(parts[1])} عز وجل ${text(parts[2])} تبارك وتعالى ${text(parts[3])} رحمه الله ${text(parts[4])}`;
  const turath = `${text(parts[0])} ﵇ ${text(parts[1])} ﷿ ${text(parts[2])} ﵎ ${text(parts[3])} ﵀ ${text(parts[4])}`;
  const spelledFold = foldForMatch(spelled);
  const turathFold = foldForMatch(turath);
  expect(
    '186: a turath printing and a spelled one fold to the same words',
    spelledFold.words.join(' ') === turathFold.words.join(' ') && spelledFold.words.join(' ') === text(parts.flat()),
    [spelledFold.words, turathFold.words],
  );
  const all = letterFold(spelled).split(' ');
  expect('186: the word map still leads back to the folded words', spelledFold.words.every((w, k) => all[spelledFold.source[k]] === w), spelledFold);

  // The text search: a spelled dataset entry, found from its turath printing.
  const entryWords = [...words(6), 'عليه', 'السلام', ...words(6), 'عز', 'وجل', ...words(8)];
  const delta: IndexableEntry[] = [...filler(1, 20), { number: 21, arabic: text(entryWords) }, ...filler(22, 20)];
  arabicByCollection.set('delta', new Map(delta.map((e) => [e.number, e.arabic])));
  const indexDelta = await buildHadithIndex('delta', delta);
  const query = text(entryWords).replace('عليه السلام', '﵇').replace('عز وجل', '﷿');
  const result = find([indexDelta], query);
  const words186 = (r: TextMatchResult) => r.chosen?.matchedWords ?? 0;
  const spelledResult = find([indexDelta], text(entryWords));
  expect(
    '186: a turath printing finds the spelled entry, every word matched as the spelled printing is',
    chosenId(result) === 'delta:21' && result.confident && words186(result) === words186(spelledResult),
    { result, spelled: words186(spelledResult) },
  );

  // agreement, the test that confirms a numbered matn: the turath copy of a
  // page agrees with its entry exactly as the crawled copy does.
  const matnWords = words(16);
  const dataset = `عن ${name} رضي الله عنه قال: قال رسول الله صلى الله عليه وسلم: ${text(matnWords.slice(0, 8))} عليه السلام ${text(matnWords.slice(8))}`;
  const crawled = `12 - وعن ${name} رضي الله عنه قال: قال رسول الله صلى الله عليه وسلم: ${text(matnWords.slice(0, 8))} عليه السلام ${text(matnWords.slice(8))} رواه البخاري`;
  const fromTurath = `12 - وعن ${name} ﵁ قال: قال رسول الله ﷺ: ${text(matnWords.slice(0, 8))} ﵇ ${text(matnWords.slice(8))} رواه البخاري`;
  const crawledAgreement = agreement(crawled, dataset);
  const turathAgreement = agreement(fromTurath, dataset);
  expect(
    '186: a turath matn agrees with its entry as the crawled copy does, every shingle a hit',
    agrees(turathAgreement) && turathAgreement.hits === turathAgreement.tried &&
      turathAgreement.hits === crawledAgreement.hits && turathAgreement.tried === crawledAgreement.tried,
    { turathAgreement, crawledAgreement },
  );

  // The owner's confirmations are keyed by the quotation's folded words
  // (137). A quotation holding a phrase the widened list now deletes had
  // another key before; a confirmation saved under it must keep applying.
  const qudsi = [...words(3), 'إن', 'الله', 'تبارك', 'وتعالى', 'قال', ...words(4)];
  const confirmBlocks = [{ id: 'q:1', text: `${text(words(4))} ((${text(qudsi)})) ${text(words(3))}` }];
  const place = hadithPassageKey('shamela-9', confirmBlocks, `«${text(qudsi)}»`);
  const earlierQuote = letterFold(text(qudsi));
  expect(
    '186: a quotation whose key the wider fold changed carries its earlier key',
    place !== null && place.earlierKey === `shamela-9|q:1|${earlierQuote}` && place.key !== place.earlierKey && !place.quote.includes('تبارك'),
    place,
  );
  const plain = hadithPassageKey('shamela-9', [{ id: 'q:2', text: text(qudsi.slice(0, 3)) }], text(qudsi.slice(0, 3)));
  expect('186: …and one the fold did not change has none', plain !== null && plain.earlierKey === undefined, plain);
  const offered186: HadithChoice[] = [
    { name: 'a ḥadīth of Ṣaḥīḥ Muslim', position: 10, words: '…', english: 'one', source: 'hadith-json' },
    { name: 'a ḥadīth of Ṣaḥīḥ Muslim', position: 20, words: '…', english: 'two', source: 'hadith-json' },
  ];
  const card186: TranslatedSegment[] = [{ type: 'hadith', arabic: `«${text(qudsi)}»`, english: '', partOf: HADITH_UNCERTAIN_NAME, hadithChoices: offered186 }];
  const savedBefore = new Map([[`shamela-9|q:1|${earlierQuote}`, { name: 'a ḥadīth of Ṣaḥīḥ Muslim', position: 20 }]]);
  expect('186: a confirmation saved under the earlier key still applies', withHadithConfirmations(card186, 'shamela-9', confirmBlocks, savedBefore)[0].hadithPicked === 1);
  const savedNow = new Map([[place!.key, { name: 'a ḥadīth of Ṣaḥīḥ Muslim', position: 10 }], ...savedBefore]);
  expect('186: …and one saved under the new key wins over it', withHadithConfirmations(card186, 'shamela-9', confirmBlocks, savedNow)[0].hadithPicked === 0);
  // What the reader does when the owner takes a pick back or picks again
  // (useTranslator): an earlier-key confirmation goes either way, so it can
  // neither come back after a take-back nor outlive a new pick.
  const savedRows = new Map([[`shamela-9|q:1|${earlierQuote}`, { key: `shamela-9|q:1|${earlierQuote}`, name: 'a ḥadīth of Ṣaḥīḥ Muslim', position: 20 }]]);
  const takenBack = withConfirmationChange(savedRows, place!);
  expect(
    '186: an earlier-key confirmation taken back stays taken back',
    takenBack.size === 0 && withHadithConfirmations(card186, 'shamela-9', confirmBlocks, takenBack)[0].hadithPicked === undefined &&
      confirmationKeysToClear(place!, false).join() === [place!.key, place!.earlierKey].join(),
    [...takenBack.keys()],
  );
  const repicked = withConfirmationChange(savedRows, place!, { key: place!.key, name: 'a ḥadīth of Ṣaḥīḥ Muslim', position: 10 });
  expect(
    '186: …and a new pick moves it to the new key',
    [...repicked.keys()].join() === place!.key && withHadithConfirmations(card186, 'shamela-9', confirmBlocks, repicked)[0].hadithPicked === 0 &&
      confirmationKeysToClear(place!, true).join() === place!.earlierKey,
    [...repicked.keys()],
  );
  expect('186: a passage with no earlier key clears only its own key, and only when taken back', confirmationKeysToClear(plain!, false).join() === plain!.key && confirmationKeysToClear(plain!, true).length === 0);
}

// ------------- ḥadīth quoted mid-text (tester-bundle plan, step 3a)
//
// The pure detector, quran/inlineHadith.ts: a ḥadīth the commentary quotes in
// its own prose, found by its words after a cue. Synthetic words, as above;
// the only real Arabic is the cues and the honorifics, which are what these
// cases are about. Placed after 186's section so every seeded word above is
// what it was.
{
  const companion = text(words(2));
  const matn = words(14);
  const sharedSentence = words(14);
  const zeta: IndexableEntry[] = [
    ...filler(1, 20),
    // As the dataset prints it: chain, Companion, the ṣalāh spelled, the matn.
    { number: 21, arabic: `عن ${companion} رضي الله عنه قال قال رسول الله صلى الله عليه وسلم ${text(matn)}` },
    ...filler(22, 20),
    // Two different ḥadīth that share one sentence: a quotation of that sentence alone is either.
    { number: 42, arabic: text([...words(12), ...sharedSentence, ...words(12)]) },
    ...filler(43, 20),
    { number: 63, arabic: text([...words(12), ...sharedSentence, ...words(12)]) },
    ...filler(64, 10),
  ];
  arabicByCollection.set('zeta', new Map(zeta.map((e) => [e.number, e.arabic])));
  const indexZeta = await buildHadithIndex('zeta', zeta);

  const blockOf = (id: string, order: number, body: string, type: BlockType = 'sharh'): Block => ({
    id,
    bookId: 'inline',
    pageId: 'inline:p1',
    order,
    type,
    text: body,
    normalized: body,
    contentHash: '',
    hadithNumber: type === 'hadith_matn' ? '7' : null,
    tocNodeId: null,
    spans: [],
    anchor: null,
  });
  // The app's two phases, with the contract `find` keeps above: the matcher
  // may ask only for the Arabic `inlineCandidates` named.
  const detect = (blocks: Block[], entities: Entity[] = []): InlineHadithEntity[] => {
    const windows = inlineHadithWindows(blocks, entities);
    const allowed = inlineCandidates([indexZeta], windows);
    const detections = matchInlineWindows(blocks, windows, [indexZeta], (collection, number) => {
      if (!allowed.get(collection)?.includes(number)) failures.push(`inline: arabicOf asked for ${collection}:${number}, not named by inlineCandidates`);
      return arabicOf(collection, number);
    });
    return inlineHadithEntities('inline', blocks, detections, (collection, number) => ({ reference: `${collection}:${number}`, label: `Ḥadīth ${number}` }), 0);
  };
  const covered = (blocks: Block[], entity: Entity) => {
    const start = blocks.find((block) => block.id === entity.startBlockId)!;
    const end = blocks.find((block) => block.id === entity.endBlockId)!;
    return start === end
      ? start.text.slice(entity.startOffset, entity.endOffset)
      : `${start.text.slice(entity.startOffset)}|${end.text.slice(0, entity.endOffset)}`;
  };
  const brief = (entities: Entity[]) => entities.map((e) => ({ reference: e.reference, quality: e.matchQuality, start: e.startOffset, end: e.endOffset }));
  const before = text(words(6));
  const after = text(words(6));
  // A fatḥa on every word's first letter: the book is vowelled, the fold is not.
  const vowelled = matn.map((w) => `${w[0]}َ${w.slice(1)}`).join(' ');

  // A cue and a quotation: found, with the dataset's reference, and the
  // entity's offsets on the book's own letters, harakāt and «» included.
  {
    const blocks = [blockOf('i:1', 1, `${before} قال رسول الله ﷺ: «${vowelled}» ${after}`)];
    const found = detect(blocks);
    expect(
      'inline: «قال رسول الله ﷺ: «…»» finds the ḥadīth, exact, by text',
      found.length === 1 && found[0].type === 'hadith' && found[0].reference === 'zeta:21' && found[0].matchQuality === 'exact' && found[0].matchedBy === 'text',
      brief(found),
    );
    expect('inline: its span is the quotation, delimiters and harakāt included', found.length === 1 && covered(blocks, found[0]) === `«${vowelled}»`, found[0] && covered(blocks, found[0]));
  }
  {
    // Shamela's printing: the ṣalāh spelled, the quotation in ((…)).
    const blocks = [blockOf('i:2', 1, `${before} فقال رسول الله صلى الله عليه وسلم: ((${text(matn)})) ${after}`)];
    const found = detect(blocks);
    expect(
      'inline: the spelled ṣalāh and ((…)): found, the doubled brackets in the span',
      found.length === 1 && found[0].reference === 'zeta:21' && covered(blocks, found[0]) === `((${text(matn)}))`,
      { found: brief(found), text: found[0] && covered(blocks, found[0]) },
    );
  }

  // A quotation with no cue: not found by the gated run, though scan mode
  // alone finds it. The gate is what refuses it.
  {
    const blocks = [blockOf('i:3', 1, `${before} وهذا «${text(matn)}» ${after}`)];
    expect('inline: a quotation with no cue is not found', detect(blocks).length === 0, brief(detect(blocks)));
    const ungated = matchInlineWindows(blocks, ungatedWindows(blocks, []), [indexZeta], arabicOf, { gate: false });
    expect(
      '…though scan mode without the gate finds it',
      ungated.length === 1 && ungated[0].outcome === 'identified' && ungated[0].chain?.number === 21,
      ungated.map((d) => d.outcome),
    );
  }

  // The gate: the matched words must start within CUE_GAP_WORDS of the cue's
  // end. A sentence of commentary between them, and the cue is not this
  // ḥadīth's.
  {
    const near = detect([blockOf('i:23', 1, `${before} قال رسول الله ${text(words(5))} ${text(matn)} ${after}`)]);
    expect('inline: the gate: a match five words after the cue is kept', near.length === 1 && near[0].reference === 'zeta:21', brief(near));
    const far = detect([blockOf('i:24', 1, `${before} قال رسول الله ${text(words(16))} ${text(matn)} ${after}`)]);
    expect('inline: the gate: one sixteen words after it is not', far.length === 0, brief(far));
  }

  // «قوله تعالى» and turath's «قوله ﷿» are verse cues, not ḥadīth cues;
  // «قوله ﷺ» is one. The same quotation each time, which the index holds.
  {
    const verseCue = detect([blockOf('i:4', 1, `${before} قوله تعالى: «${text(matn)}» ${after}`)]);
    expect('inline: «قوله تعالى» is not a cue', verseCue.length === 0, brief(verseCue));
    const turathVerseCue = detect([blockOf('i:5', 1, `${before} قوله ﷿: «${text(matn)}» ${after}`)]);
    expect('inline: turath\'s «قوله ﷿» is not a cue (the cue fold keeps the divine honorific)', turathVerseCue.length === 0, brief(turathVerseCue));
    const spelledVerseCue = detect([blockOf('i:6', 1, `${before} في قوله عز وجل: «${text(matn)}» ${after}`)]);
    expect('inline: «في قوله عز وجل» is not a cue', spelledVerseCue.length === 0, brief(spelledVerseCue));
    const hisWord = detect([blockOf('i:7', 1, `${before} قوله ﷺ: «${text(matn)}» ${after}`)]);
    expect('inline: «قوله ﷺ» is a cue', hisWord.length === 1 && hisWord[0].reference === 'zeta:21', brief(hisWord));
  }

  // «قوله صلى الله عليه وعلى آله وسلم»: a ṣalāh the table does not hold, so
  // the cue fold keeps it, and its «الله» must not make «قوله» a verse cue.
  {
    const found = detect([blockOf('i:8', 1, `${before} قوله صلى الله عليه وعلى آله وسلم: «${text(matn)}» ${after}`)]);
    expect('inline: «قوله صلى الله عليه وعلى آله وسلم» is still a cue', found.length === 1 && found[0].reference === 'zeta:21', brief(found));
  }

  // A ḥadīth inside a matn block is never scanned: the block is already one
  // entity (detectEntities), and an inline one must not start inside it. Nor
  // does a cue at the end of the block before it reach into it.
  {
    const matnBlock = [blockOf('i:9', 1, `قال رسول الله ﷺ: «${text(matn)}»`, 'hadith_matn')];
    expect('inline: a matn block opens no window', inlineHadithWindows(matnBlock, []).length === 0);
    expect('inline: …and gives no inline entity', detect(matnBlock).length === 0, brief(detect(matnBlock)));
    const leadIn = [blockOf('i:10', 1, `${before} قال رسول الله ﷺ:`), blockOf('i:11', 2, `«${text(matn)}»`, 'hadith_matn')];
    expect('inline: a cue before a matn block does not reach into it', detect(leadIn).length === 0, brief(detect(leadIn)));
  }

  // The slack: a Companion's name between «عن» and «أنه قال». «عليه السلام»
  // (and turath's ﵇) beside the name is deleted by the cue fold, so it costs
  // none of the CUE_SLACK_WORDS; four other words are too many.
  {
    const spelled = detect([blockOf('i:12', 1, `${before} عن ${companion} عليه السلام أنه قال: «${text(matn)}» ${after}`)]);
    expect('inline: the slack across «عليه السلام»: «عن <name> عليه السلام أنه قال» is a cue', spelled.length === 1 && spelled[0].reference === 'zeta:21', brief(spelled));
    const sign = detect([blockOf('i:13', 1, `${before} عن ${companion} ﵇ أنه قال: «${text(matn)}» ${after}`)]);
    expect('inline: …and across turath\'s ﵇', sign.length === 1 && sign[0].reference === 'zeta:21', brief(sign));
    const windows = inlineHadithWindows([blockOf('i:13', 1, `${before} عن ${companion} ﵇ أنه قال: «${text(matn)}» ${after}`)], []);
    expect('inline: …the cue being «عن … أنه قال»', windows.length === 1 && windows[0].cue?.phrase === 'عن … أنه قال', windows.map((w) => w.cue?.phrase));
    const tooLong = detect([blockOf('i:14', 1, `${before} عن ${companion} ${text(words(2))} أنه قال: «${text(matn)}» ${after}`)]);
    expect('inline: four words between «عن» and «أنه قال» are past the slack: no cue', tooLong.length === 0, brief(tooLong));
  }

  // A cue whose quotation matches nothing: an unresolved entity, not marked,
  // when the quotation is delimited and long enough (Q19).
  {
    const unknown = text(words(8));
    const blocks = [blockOf('i:15', 1, `${before} قال رسول الله ﷺ: «${unknown}» ${after}`)];
    const found = detect(blocks);
    expect(
      'inline: an unidentified delimited quotation is an unresolved entity over the quotation',
      found.length === 1 && found[0].matchQuality === 'unresolved' && found[0].reference === '' && found[0].matchedBy === 'text' && covered(blocks, found[0]) === `«${unknown}»`,
      { found: brief(found), text: found[0] && covered(blocks, found[0]) },
    );
    const short = detect([blockOf('i:16', 1, `${before} قال رسول الله ﷺ: «${text(words(3))}» ${after}`)]);
    expect('inline: …but not one under MIN_UNIDENTIFIED_WORDS', short.length === 0, brief(short));
    const sentence = text(words(6));
    const colonBlocks = [blockOf('i:17', 1, `${before} قال رسول الله ﷺ: ${sentence}. ${after}`)];
    const colon = detect(colonBlocks);
    expect(
      'inline: after a colon, the unidentified quotation runs to the sentence\'s end',
      colon.length === 1 && colon[0].matchQuality === 'unresolved' && covered(colonBlocks, colon[0]) === sentence,
      { found: brief(colon), text: colon[0] && covered(colonBlocks, colon[0]) },
    );
    const prose = detect([blockOf('i:18', 1, `${before} قال رسول الله ${text(words(8))} ${after}`)]);
    expect('inline: a cue with no quotation after it gives nothing', prose.length === 0, brief(prose));
  }

  // Two ḥadīth the quoted words fit equally: marked, unnamed, `partial` (Q20).
  {
    const found = detect([blockOf('i:19', 1, `${before} وفي الحديث: «${text(sharedSentence)}» ${after}`)]);
    expect('inline: an ambiguous match is partial, with no reference', found.length === 1 && found[0].matchQuality === 'partial' && found[0].reference === '', brief(found));
  }

  // A quotation cut by a page break: one entity across the two blocks.
  {
    const blocks = [
      blockOf('i:20', 1, `${before} قال رسول الله ﷺ: «${text(matn.slice(0, 7))}`),
      blockOf('i:21', 2, `${text(matn.slice(7))}» ${after}`),
    ];
    const found = detect(blocks);
    expect(
      'inline: a quotation across a page break is one entity over both blocks',
      found.length === 1 && found[0].startBlockId === 'i:20' && found[0].endBlockId === 'i:21' && found[0].reference === 'zeta:21' &&
        covered(blocks, found[0]) === `«${text(matn.slice(0, 7))}|${text(matn.slice(7))}»`,
      { found: brief(found), text: found[0] && covered(blocks, found[0]) },
    );
  }

  // Words of a verse found in the same blocks are left out of every window.
  {
    const body = `${before} قال رسول الله ﷺ: «${text(matn)}» ${after}`;
    const blocks = [blockOf('i:22', 1, body)];
    const from = body.indexOf('«');
    const verse: Entity = {
      id: 'v', bookId: 'inline', startBlockId: 'i:22', startOffset: from, endBlockId: 'i:22', endOffset: body.indexOf('»') + 1,
      type: 'quran', reference: '1:1', matchQuality: 'exact', detectedAt: 0,
    };
    const found = detect(blocks, [verse]);
    expect('inline: words inside a verse entity are neither matched as a ḥadīth nor an unidentified one', found.length === 0, brief(found));
    // A verse quoted after a colon, the cue not saying «تعالى», then the
    // commentary's own words: not an unidentified ḥadīth.
    const verseWords = text(words(5));
    const colonBody = `${before} في قوله: ${verseWords}، ${text(words(6))}. ${after}`;
    const colonVerse: Entity = { ...verse, startBlockId: 'i:25', endBlockId: 'i:25', startOffset: colonBody.indexOf(verseWords), endOffset: colonBody.indexOf(verseWords) + verseWords.length };
    const afterVerse = detect([blockOf('i:25', 1, colonBody)], [colonVerse]);
    expect('inline: a quotation that opens with a verse is not an unidentified ḥadīth', afterVerse.length === 0, brief(afterVerse));
  }

  // The reference and label (Design 3.3): a sunnah.com import by the cited
  // number's lead, a position-numbered one by the position, never printed as
  // a citation where the collection's numbers are not citable.
  {
    const sunnah = inlineReference('muslim', { number: 9, sunnahNumber: '8 a' }, 'sunnah');
    expect('inline: a sunnah.com import: «8 a» is muslim:8, named «Ṣaḥīḥ Muslim 8a»', sunnah?.reference === 'muslim:8' && sunnah.label === 'Ṣaḥīḥ Muslim 8a', sunnah);
    expect('inline: …an «Introduction» row has no reference', inlineReference('muslim', { number: 1, sunnahNumber: 'Introduction 9' }, 'sunnah') === null);
    const position = inlineReference('bukhari', { number: 300 }, 'position');
    expect('inline: a position-numbered import: the position, not printed', position?.reference === 'bukhari:300' && position.label === 'a ḥadīth of Ṣaḥīḥ al-Bukhārī', position);
    const riyad = inlineReference('riyadussalihin', { number: 12 }, 'position');
    expect('inline: …printed where the numbers are citable (Riyāḍ)', riyad?.reference === 'riyadussalihin:12' && riyad.label === 'Riyāḍ aṣ-Ṣāliḥīn 12', riyad);
    const scope = inlineHadithScope('riyadussalihin', new Set(['nasai', 'muslim', 'riyadussalihin', 'bukhari']));
    expect('inline: the scope: the book\'s own collection, Bukhārī, Muslim, the rest', scope.join() === 'riyadussalihin,bukhari,muslim,nasai', scope);
  }
}

// Step 3b: an entry's own apparatus. The Riyāḍ and Forty datasets keep
// an-Nawawī's takhrīj, gradings and glosses inside each entry, and a sharḥ
// quotes them after «قوله»; a chain that starts in them matched the editor's
// words, not the ḥadīth. Synthetic words around the real formulae, placed
// last so every seeded word above is what it was.
{
  const folded = (arabic: string) => foldForMatch(arabic).words;
  const at = (arabic: string, word: string) => folded(arabic).indexOf(word);
  const matn = text(words(12));
  const gloss = text(words(8));
  const second = text(words(12));

  const glossed = `عن ${text(words(2))} قال قال رسول الله صلى الله عليه وسلم ${matn} رواه مسلم قوله ${gloss}`;
  const stretches = entryApparatus('riyadussalihin', folded(glossed));
  expect(
    "apparatus: «رواه مسلم» and the gloss after it, to the entry's end",
    stretches.length === 1 && stretches[0][0] === at(glossed, 'رواه') && stretches[0][1] === folded(glossed).length,
    stretches,
  );
  const two = `عن ${text(words(2))} قال ${matn} رواه مسلم وعن ${text(words(2))} قال ${second}`;
  const resumed = entryApparatus('nawawi40', folded(two));
  expect('apparatus: a second narration («وعن …») is the ḥadīth again', resumed.length === 1 && resumed[0][1] === at(two, 'وعن'), resumed);
  const variant = `${matn} رواه الترمذي وقال حديث حسن صحيح وفي رواية ${second}`;
  const variantStretches = entryApparatus('nawawi40', folded(variant));
  expect('apparatus: …and so is a variant («وفي رواية …»)', variantStretches.length === 1 && variantStretches[0][1] === at(variant, 'وفي'), variantStretches);
  const graded = `${matn} حديث حسن صحيح رويناه في كتاب الحجة`;
  const gradedStretches = entryApparatus('nawawi40', folded(graded));
  expect('apparatus: a grading opens it («حديث حسن صحيح، رويناه …»)', gradedStretches.length === 1 && gradedStretches[0][0] === at(graded, 'حديث'), gradedStretches);
  const isnad = `حدثنا ${text(words(2))} ذكر حديثا رواه عن النبي صلى الله عليه وسلم ${matn}`;
  expect("apparatus: only an-Nawawī's two datasets have one (a Muslim isnād says «رواه»)", entryApparatus('muslim', folded(isnad)).length === 0);

  // End to end: the sharḥ quotes the gloss after «قوله», and the matn after
  // «قال رسول الله ﷺ».
  const riyad: IndexableEntry[] = [...filler(1, 20), { number: 21, arabic: glossed }, ...filler(22, 20)];
  arabicByCollection.set('riyadussalihin', new Map(riyad.map((e) => [e.number, e.arabic])));
  const index = await buildHadithIndex('riyadussalihin', riyad);
  const blockOf = (id: string, body: string): Block => ({
    id,
    bookId: 'apparatus',
    pageId: 'apparatus:p1',
    order: 1,
    type: 'sharh',
    text: body,
    normalized: body,
    contentHash: '',
    hadithNumber: null,
    tocNodeId: null,
    spans: [],
    anchor: null,
  });
  const marks = (body: string) => {
    const blocks = [blockOf('a:1', body)];
    const windows = inlineHadithWindows(blocks, []);
    return inlineHadithEntities(
      'apparatus',
      blocks,
      matchInlineWindows(blocks, windows, [index], arabicOf),
      (collection, number) => ({ reference: `${collection}:${number}`, label: `Ḥadīth ${number}` }),
      0,
    ).filter((e) => e.matchQuality !== 'unresolved');
  };
  const onGloss = marks(`${text(words(6))} قوله: ${gloss} ${text(words(6))}`);
  expect('apparatus: the gloss quoted after «قوله» is not a ḥadīth mark', onGloss.length === 0, onGloss.map((e) => e.reference));
  const onMatn = marks(`${text(words(6))} قال رسول الله ﷺ: «${matn}» ${text(words(6))}`);
  expect('apparatus: the matn quoted after «قال رسول الله ﷺ» still is', onMatn.length === 1 && onMatn[0].reference === 'riyadussalihin:21', onMatn.map((e) => e.reference));

  // segmentSelection cuts an inline ḥadīth like every other: marked or
  // unidentified, its words never reach the on-device model.
  const body = `${text(words(6))} قال رسول الله ﷺ: «${matn}» ${text(words(6))}`;
  const block = blockOf('a:2', body);
  const from = body.indexOf('«');
  const to = body.indexOf('»') + 1;
  const syntheticQuran = new QuranIndex({ edition: 'synthetic', counts: [1], ayat: [text(words(5))] });
  const syntheticEnglish = new QuranEnglish({ translation: 'synthetic', ayat: ['Synthetic āyah.'] });
  for (const quality of ['exact', 'unresolved'] as const) {
    const entity: Entity = {
      id: `inline-${quality}`,
      bookId: 'apparatus',
      startBlockId: block.id,
      startOffset: from,
      endBlockId: block.id,
      endOffset: to,
      type: 'hadith',
      reference: quality === 'exact' ? 'riyadussalihin:21' : '',
      matchQuality: quality,
      detectedAt: 0,
      matchedBy: 'text',
    };
    const segmented = segmentSelection({
      blocks: [block],
      entities: [entity],
      startBlockId: block.id,
      startOffset: 0,
      endBlockId: block.id,
      endOffset: body.length,
      quran: syntheticQuran,
      english: syntheticEnglish,
      hadithLookup: () => null,
    });
    const offered = segmented.prose.map((span) => span.text).join(' ');
    expect(
      `apparatus: segmentSelection cuts an inline ḥadīth (${quality}) out of the model's prose`,
      segmented.segments.some((segment) => segment.type === 'hadith') && !matn.split(' ').some((word) => offered.includes(word)),
      segmented.segments.map((segment) => segment.type),
    );
  }
}

// Step 3c's wiring (review of b51d483): `regenerateEntities` and
// `ensureEntities` over an in-memory store with one synthetic collection
// imported. Re-detect marks a ḥadīth quoted mid-text and stamps the book; the
// next open keeps what is stored; a second import of the collection, beside
// the first, re-detects once and not on every open after; removing every
// collection drops the stamp. Then R6: the sheet's lookup for a mark found
// mid-text sends nothing and writes nothing to `hadiths`. Placed last so every
// seeded word above is what it was.
{
  const { regenerateEntities, ensureEntities } = await import('../src/quran/entityService');
  // detectEntities needs the muṣḥaf; served off disk as the app fetches it.
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string) => {
    if (String(url).endsWith('quran/uthmani.json')) {
      const { readFileSync } = await import('node:fs');
      return new Response(readFileSync('public/quran/uthmani.json'));
    }
    throw new Error(`no network in check H (${String(url)})`);
  }) as typeof globalThis.fetch;
  try {
    const quoted = text(words(14));
    const body = `${text(words(6))} قال رسول الله ﷺ: «${quoted}» ${text(words(6))}`;
    const block: Block = {
      id: 'wiring:1', bookId: 'wiring', pageId: 'wiring:p1', order: 1, type: 'sharh',
      text: body, normalized: body, contentHash: '', hadithNumber: null, tocNodeId: null, spans: [], anchor: null,
    };
    const resources = new Map<string, QulResource>();
    const rows = new Map<string, QulEntry>();
    const books = new Map<string, Book>();
    let stored: Entity[] = [];
    let detections = 0;
    let cacheReads = 0;
    let cacheWrites = 0;
    const storage = {
      async countBlocks(bookId: string) { return bookId === 'wiring' ? 1 : 0; },
      async listBlocks(bookId: string) { return bookId === 'wiring' ? [block] : []; },
      async listBiographyEntries() { return []; },
      async listEntities() { return stored; },
      async clearEntities() { stored = []; },
      async putEntities(entities: Entity[]) { detections++; stored = entities; },
      async getBook(id: string) { return books.get(id); },
      async putBook(book: Book) { books.set(book.id, book); },
      async listQulResources() { return [...resources.values()]; },
      async putQulEntries(entries: QulEntry[]) { for (const entry of entries) rows.set(entry.id, entry); },
      async getQulEntries(resourceId: string, keys: string[]) {
        return keys.map((key) => rows.get(`${resourceId}|${key}`)).filter((row): row is QulEntry => row !== undefined);
      },
      async getHadith() { cacheReads++; return undefined; },
      async putHadith() { cacheWrites++; },
    } as unknown as StorageAdapter;
    const importCollection = (id: string, importedAt: number) => {
      const entries = [...filler(1, 20), { number: 21, arabic: quoted }, ...filler(22, 20)];
      resources.set(id, {
        id, kind: 'hadith-json', name: 'Riyāḍ', fileName: 'riyad_assalihin.json', byteSize: 0,
        entryCount: entries.length, format: 'json', importedAt, collection: 'riyadussalihin',
      });
      for (const entry of entries) {
        rows.set(`${id}|riyadussalihin:${entry.number}`, {
          id: `${id}|riyadussalihin:${entry.number}`, resourceId: id, key: `riyadussalihin:${entry.number}`,
          value: { t: 'hadith-json', number: entry.number, idInBook: entry.number, chapterId: 0, chapterEnglish: '', narrator: '', text: 'english', arabic: entry.arabic },
        });
      }
    };
    const book = { id: 'wiring', shamelaId: 0, title: 'كتاب تجريبي', category: '' } as unknown as Book;
    books.set(book.id, book);
    forgetLoadedIndexes();
    importCollection('qul-riyad', 5);

    const built = await regenerateEntities(storage, books.get('wiring')!);
    const inline = stored.filter((entity) => entity.matchedBy === 'text' && entity.matchQuality !== 'unresolved');
    expect('wiring: Re-detect marks the ḥadīth quoted mid-text', inline.length === 1 && inline[0].reference === 'riyadussalihin:21', stored.map((e) => [e.reference, e.matchQuality, e.matchedBy]));
    expect('wiring: …counts it for Settings, and stamps the book with the collection searched', built.inlineHadith === 1 && books.get('wiring')!.hadithIndexStamp === 'qul-riyad@5', [built.inlineHadith, books.get('wiring')!.hadithIndexStamp]);

    await ensureEntities(storage, books.get('wiring')!);
    expect('wiring: the next open keeps what is stored', detections === 1, detections);

    // A second import beside the first (the old row not yet removed): one
    // re-detect against the newest, then current again.
    importCollection('qul-riyad-2', 9);
    await ensureEntities(storage, books.get('wiring')!);
    await ensureEntities(storage, books.get('wiring')!);
    expect('wiring: a newer import re-detects once, stamped with the newest, and not on every open after',
      detections === 2 && books.get('wiring')!.hadithIndexStamp === 'qul-riyad-2@9', [detections, books.get('wiring')!.hadithIndexStamp]);

    // R6: the sheet for that mark asks no service and writes no cache row,
    // online, with a key, with sunnah.com preferred.
    let requests = 0;
    const http = {
      async get() { requests++; return { ok: false, status: 404, body: '' }; },
      async post() { requests++; return { ok: false, status: 500, body: '' }; },
    } as unknown as HttpClient;
    const sheet = await lookupHadith(http, storage, { reference: 'riyadussalihin:21', arabicText: quoted, matchedBy: 'text' },
      { online: true, preferred: 'sunnah', sunnahApiKey: 'fake-key' });
    expect('R6: a ḥadīth found mid-text: no request, no cache read or write, no sunnah.com note',
      requests === 0 && cacheReads === 0 && cacheWrites === 0 && sheet.sunnahNote === undefined, [requests, cacheReads, cacheWrites, sheet.sunnahNote]);
    expect('R6: …and its English comes from the import', sheet.record?.english === 'english', sheet.record);

    // The cap note: with today's sunnah.com requests used up, a sheet with no
    // English says sunnah.com was not asked, unless it never would have been.
    // An unknown quotation under a number of a collection not imported, so
    // neither sheet finds an English; both references parse, so only the
    // mark's `matchedBy` keeps the first from the note (an empty reference
    // would be "not asked" anyway, and the clause would pass without the
    // fix). The second, an ordinary sheet, shows the cap really is reached.
    const { SUNNAH_COUNT_ENTRY, SUNNAH_PER_DAY, utcDay } = await import('../src/retrieval/sunnahLimits');
    const { SUNNAH_CAP_NOTE } = await import('../src/retrieval/sunnah');
    const counters = new Map<string, string>([[SUNNAH_COUNT_ENTRY, JSON.stringify({ day: utcDay(Date.now()), count: SUNNAH_PER_DAY })]]);
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => counters.get(key) ?? null,
        setItem: (key: string, value: string) => void counters.set(key, value),
      },
    });
    try {
      const unknown = text(words(12));
      const options = { online: true, preferred: 'sunnah' as const, sunnahApiKey: 'fake-key' };
      const atCap = await lookupHadith(http, storage, { reference: 'bukhari:5', arabicText: unknown, matchedBy: 'text' }, options);
      const numbered = await lookupHadith(http, storage, { reference: 'bukhari:5', arabicText: unknown }, options);
      expect('R6: at the sunnah.com cap, no cap note for a mark found mid-text; an ordinary sheet gets one',
        atCap.sunnahNote === undefined && numbered.sunnahNote === SUNNAH_CAP_NOTE, [atCap.sunnahNote, numbered.sunnahNote]);
    } finally {
      if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
      else delete (globalThis as { localStorage?: unknown }).localStorage;
    }

    resources.clear();
    await ensureEntities(storage, books.get('wiring')!);
    expect('wiring: with every collection removed, re-detected once, the mark and the stamp gone',
      detections === 3 && !stored.some((e) => e.matchedBy) && !('hadithIndexStamp' in books.get('wiring')!), [detections, books.get('wiring')!.hadithIndexStamp]);
  } finally {
    globalThis.fetch = realFetch;
    forgetLoadedIndexes();
  }
}

// ------------------------------------------------------------------- summary

console.log(`check H: ${passed}/${passed + failures.length}`);
if (failures.length) {
  for (const failure of failures) console.log(`  FAIL ${failure}`);
  process.exit(1);
}
