import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import type { HadithJsonEntry, QulEntry } from '../types';
import { expandHonorifics, letterFold } from '../lib/arabic';
import { delay } from '../lib/delay';
import {
  BOOK_NUMBER,
  SHORT_QUOTE_MAX_RAW_WORDS,
  SHORT_QUOTE_WORDS,
  citedWindowFor,
  hadithNumberingOf,
  hadithResourceFor,
  numberBreaksTies,
} from './hadithJson';
import { MAX_POSTINGS, MIN_RUN_WORDS, QUOTED_IN_PART_BELOW, foldForMatch, isnadEnd, sameFamily } from './hadithText';
import { stripApparatus, stripTakhrij } from './sharh';

// ---------------------------------------------------------------------------
// A ḥadīth found from a short quotation (docs/plans/hadith-short-quote.md).
//
// A sharḥ often quotes three words of a ḥadīth, «إنما الأعمال بالخواتيم», and
// names it in a footnote, «رواه البخاري … ٦٦٠٧». The text search cannot take
// it (six words at least, past the chain), and the number path looks only ten
// either side of the cited number, while Bukhārī's file has that ḥadīth 241
// below it. So a third way, for three to five words.
//
// Measured on the real files before it was built: a short phrase found in one
// ḥadīth of a collection is the wrong ḥadīth about as often as the right one
// (plan, M2), so uniqueness alone proves nothing. The cited number carries the
// other half of the proof: the phrase must lie in exactly one family of the
// WHOLE collection (not only near the number: five times more wrong answers,
// M3), and that family must have a member in the window around the cited
// number. Measured with the rule as shipped (`npm run measure:short-quote`,
// 2026-11-23): a three-word phrase from another collection's matn, under a
// uniformly random Bukhārī citation, matched a wrong ḥadīth in 4 of 2,000
// samples (4 of 1,008 the rule accepted; 7 of 2,000 at four words, 4 of 2,000
// at five). Measured again on 2026-11-27, after `sameFamily` also began to
// compare matns past their chains (FOUND_ISSUES 110): 3 wrong of 1,008
// accepted at three words, 6 of 1,813 at four, 3 of 1,864 at five. The
// measurement calls a match wrong by the same `sameFamily`, so a wider family
// lowers the count on its own; what it shows is that the rule accepts the
// same phrases as before and no more wrong ones among them. Measured a third
// time on 2026-11-28, after `sameFamily` gained its test of matns aligned word
// for word (FOUND_ISSUES 123): the same three counts. Either way it is
// a measurement under a random citation, not a bound: a
// real wrong citation points near the true ḥadīth, and similar wording
// clusters in one kitāb, so it may do worse.
// ---------------------------------------------------------------------------

/**
 * Fewest letters a short quotation must have. The design-time measurement
 * (plan, M3) had it removing most 3-word errors; the run of the shipped rule
 * did not re-test that.
 */
export const SHORT_QUOTE_MIN_LETTERS = 12;

/** Most folded words: six and more belong to the text search (`MIN_RUN_WORDS`). */
export const SHORT_QUOTE_MAX_WORDS = MIN_RUN_WORDS - 1;

export type ShortQuotePhrase =
  | { words: string[]; letters: number }
  | { refused: 'too-short' | 'too-long' | 'empty' };

/**
 * The book's quotation as a phrase to search for, or why it is not one.
 *
 * Prepared as `shortQuoteHolds` prepares it (the printed number and the
 * apparatus stripped, the honorific signs of a book from turath.io written
 * out, so a sign counts as the words it stands for against the raw-word cap,
 * as the spelled words of a crawled book do: FOUND_ISSUES 186), then folded
 * with `foldForMatch`, so honorifics are gone: «صلى الله عليه وسلم» alone folds to nothing and is refused as empty,
 * which also keeps it off the 125 Mālik rows that have no Arabic at all.
 */
export function shortQuotePhrase(text: string): ShortQuotePhrase {
  const unnumbered = expandHonorifics(text.replace(BOOK_NUMBER, ''));
  const raw = letterFold(unnumbered).split(' ').filter(Boolean);
  if (raw.length > SHORT_QUOTE_MAX_RAW_WORDS) return { refused: 'too-long' };
  const { words } = foldForMatch(stripApparatus(unnumbered));
  if (words.length === 0) return { refused: 'empty' };
  if (words.length > SHORT_QUOTE_MAX_WORDS) return { refused: 'too-long' };
  const letters = words.reduce((sum, word) => sum + word.length, 0);
  if (words.length < SHORT_QUOTE_WORDS || letters < SHORT_QUOTE_MIN_LETTERS) return { refused: 'too-short' };
  return { words, letters };
}

/** A dataset entry folded once, for scanning many phrases or many entries. */
export interface FoldedEntry {
  words: string[];
  /** The first word past the isnād (`isnadEnd`). */
  matnStart: number;
}

export function foldEntry(arabic: string): FoldedEntry {
  const { words } = foldForMatch(arabic);
  return { words, matnStart: isnadEnd(words) };
}

/**
 * The share of a dataset entry's matn that a quotation's words can be, by
 * count alone: the quotation's words (prepared as `shortQuotePhrase` prepares
 * them) over the entry's matn.
 *
 * The entry's matn ends where its takhrīj begins (`stripTakhrij`: «رواه
 * مسلم», «متفق عليه», «وفي رواية …» and what follows is not matn, and the
 * dataset's entries carry one). Where it starts is measured two ways, and the
 * smaller result that is not zero is used: past the isnād as the matcher
 * reads a dataset's chain (`isnadEnd`), and past it as the book's side is
 * stripped (`stripApparatus`). The smaller, because the cost of the two
 * errors differs since FOUND_ISSUES 115: a share judged too low takes a whole
 * ḥadīth's English away, a share judged too high leaves a part with the whole
 * English it had before, now with no note saying so. A quotation with as many
 * words as that measure, or more, is the whole matn: 1; so is any quotation
 * where both measures are zero.
 *
 * A count, with a count's errors (FOUND_ISSUES 116 lists them). It reads too
 * high, a part counted as whole, when the entry's measure is cut short
 * (`isnadEnd` errs long; the takhrīj pattern cuts at the first formula
 * anywhere in the entry, a mid-text «وفي رواية» or «فأخرجه» included) or
 * when the quotation's count is swollen by words that are not the ḥadīth's
 * (commentary inside a model's segment, a chain `stripApparatus` does not
 * strip). It reads too low, a whole ḥadīth counted as a part, when the
 * stripper empties or shortens the quotation (one that opens «أخرجه …»).
 */
export function shareOfMatnByCount(entryArabic: string, quotation: string): number {
  const quoted = foldForMatch(stripApparatus(quotation.replace(BOOK_NUMBER, ''))).words.length;
  const beforeTakhrij = foldForMatch(stripTakhrij(entryArabic)).words;
  const measures = [
    beforeTakhrij.length - isnadEnd(beforeTakhrij),
    foldForMatch(stripApparatus(entryArabic)).words.length,
  ].filter((words) => words > 0);
  return measures.length === 0 ? 1 : Math.min(1, quoted / Math.min(...measures));
}

/**
 * Whether a quotation confirmed as a short quotation of this entry is only
 * part of its matn: under QUOTED_IN_PART_BELOW of it by count
 * (`shareOfMatnByCount`), the threshold the text search uses.
 *
 * Until FOUND_ISSUES 115 every short quotation was called a part without
 * measuring («three to five words of a ḥadīth are always a part of it»), which
 * cost nothing while a part still showed the whole ḥadīth's English. Now a
 * part shows none, and a matn can be that short («لا ضرر ولا ضرار» is four
 * words), so the claim is measured.
 */
export function shortQuoteIsPart(entryArabic: string, quotation: string): boolean {
  return shareOfMatnByCount(entryArabic, quotation) < QUOTED_IN_PART_BELOW;
}

/**
 * Whether a quotation the text search matched to this entry is only part of
 * its matn: the match covers under QUOTED_IN_PART_BELOW of the matn
 * (`coverageOfMatn`) AND the quotation has under that share of the matn's
 * words (`shareOfMatnByCount`). One test for the card, the on-device cut and
 * the sheet, so they cannot disagree about a text match.
 *
 * Both, because `coverageOfMatn` alone was built to word a note, and since
 * FOUND_ISSUES 115 a part shows no English. It counts only the words the
 * four-word windows matched, over everything past the isnād, so a whole
 * ḥadīth falls under 0.9 wherever the dataset's entry ends in a takhrīj or
 * the two printings differ by a word here and there. Measured on the owner's
 * Riyāḍ sharḥ (2026-11-28, each of its 1,654 numbered matn blocks searched
 * in the imported Riyāḍ): of 1,563 blocks matched, 458 had `coverageOfMatn`
 * under 0.9, and 316 of those had at least nine tenths of the words of the
 * dataset's matn: whole by count, and they would have lost their English.
 * With both tests 142 are parts, blocks with fewer words than that (a long
 * ḥadīth printed over several blocks, or printed shorter than the dataset
 * has it). Both groups were counted, not read one by one. A fragment is far
 * under both: the owner's that the text search found were 6 to 11 quoted
 * words.
 */
export function textMatchIsPart(coverageOfMatn: number, entryArabic: string, quotation: string): boolean {
  return coverageOfMatn < QUOTED_IN_PART_BELOW && shareOfMatnByCount(entryArabic, quotation) < QUOTED_IN_PART_BELOW;
}

/** The conjunctions the dataset fuses to a quotation's first word. */
const PROCLITICS = ['و', 'ف'];

/**
 * Whether the entry's matn holds the phrase as consecutive whole words.
 *
 * The first word may carry one «و» or «ف» on the entry's side: the owner's
 * quotation «إنما الأعمال بالخواتيم» is «وإنما الأعمال بالخواتيم» in the file,
 * and without this it is found nowhere (plan, Current state 4). Only the first
 * word, and only that addition; nothing else is fuzzy. A phrase that starts
 * inside the isnād does not count (M3: half the three-word errors were chain
 * words).
 */
export function containsShortQuote(entry: FoldedEntry, phrase: readonly string[]): boolean {
  const [first, ...rest] = phrase;
  if (first === undefined) return false;
  const last = entry.words.length - phrase.length;
  for (let i = entry.matnStart; i <= last; i++) {
    const word = entry.words[i];
    if (word !== first && !PROCLITICS.some((p) => word === p + first)) continue;
    if (rest.every((next, k) => entry.words[i + 1 + k] === next)) return true;
  }
  return false;
}

export type ShortQuoteChoice =
  | {
      status: 'matched';
      entry: HadithJsonEntry;
      /** Every number in the matched family, ascending. */
      family: number[];
      /**
       * entry.number minus where the cited number lands: the cited number
       * itself for a hadith-json import, its first position through the
       * `num:` row for a sunnah.com one (`ShortQuoteSearch.window`).
       */
      distance: number;
      /**
       * The phrase is in more than one family, and the cited number chose
       * this one as the only family with a member in the window
       * (FOUND_ISSUES 135, `numberBreaksTies`). `rivals` holds the member of
       * each other family nearest the cited number. A tie broken by a number
       * is not a proof: the card offers the two to pick from.
       */
      tiebroken?: true;
      rivals?: HadithJsonEntry[];
    }
  | {
      status: 'ambiguous';
      families: number;
      /**
       * Where there are exactly two families and at least one has a member
       * in the window: the member of each nearest the cited number, one in
       * the window first (FOUND_ISSUES 137), for a card to offer when
       * nothing else answers.
       */
      offered?: HadithJsonEntry[];
    }
  | { status: 'common'; entries: number }
  | { status: 'none-near' };

/**
 * Accept or refuse, given every entry of the collection that holds the phrase.
 *
 * Over MAX_POSTINGS entries is a formula, for the reason the text index caps
 * its postings. («قال رسول الله», 490 in Bukhārī, is the obvious one, though
 * at eleven letters shortQuotePhrase already refuses it before this.) Two
 * families anywhere in the collection are ambiguous, even if only one is near the number: the
 * number never chooses between two (owner's answer Q3). One family with no
 * member in the window is refused. Of the members in the window, the one
 * nearest the cited number is chosen, then the lowest number, as the text
 * search orders repetitions.
 *
 * With `tiebreak` (FOUND_ISSUES 135: a collection whose numbers do not line up
 * with the file's, `numberBreaksTies`), two families are no longer ambiguous
 * when exactly one of them has a member in the window: that one is chosen,
 * marked `tiebroken`, with the others' nearest members as `rivals`. The
 * owner's order of 2026-11-30: where the numbers do not line up, "treat the
 * cited number only as a tiebreaker".
 */
export function chooseShortQuote(
  hits: readonly HadithJsonEntry[],
  /** Where the cited number lands in the file: the number itself but in a sunnah.com import (`findShortQuote`). */
  cited: number,
  window: { behind: number; ahead: number },
  tiebreak = false,
): ShortQuoteChoice {
  if (hits.length === 0) return { status: 'none-near' };
  if (hits.length > MAX_POSTINGS) return { status: 'common', entries: hits.length };

  const parent = hits.map((_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  for (let a = 0; a < hits.length; a++) {
    for (let b = a + 1; b < hits.length; b++) {
      if (root(a) !== root(b) && sameFamily(hits[a].arabic, hits[b].arabic)) parent[root(b)] = root(a);
    }
  }
  const families = new Set(hits.map((_, i) => root(i))).size;
  const inWindow = (entry: HadithJsonEntry) => entry.number >= cited - window.behind && entry.number <= cited + window.ahead;
  const byDistance = (a: HadithJsonEntry, b: HadithJsonEntry) =>
    Math.abs(a.number - cited) - Math.abs(b.number - cited) || a.number - b.number;
  if (families > 1) {
    const placed = new Set(hits.map((entry, i) => (inWindow(entry) ? root(i) : -1)).filter((r) => r !== -1));
    const nearestOf = (r: number) => hits.filter((_, i) => root(i) === r).sort(byDistance)[0];
    // Offered only between two families, as the text search's offer is
    // (review of c2eb9fc): in three or more the phrase is one many ḥadīth
    // share, and the two nearest would most often both be others.
    const offered =
      placed.size === 0 || families !== 2
        ? undefined
        : [...new Set(hits.map((_, i) => root(i)))]
            .map((r) => ({ entry: nearestOf(r), placed: placed.has(r) }))
            .sort((a, b) => Number(b.placed) - Number(a.placed) || byDistance(a.entry, b.entry))
            .map(({ entry }) => entry);
    const ambiguous: ShortQuoteChoice = { status: 'ambiguous', families, ...(offered ? { offered } : {}) };
    if (!tiebreak || placed.size !== 1) return ambiguous;
    const [chosenRoot] = placed;
    const members = hits.filter((_, i) => root(i) === chosenRoot);
    const near = members.filter(inWindow).sort(byDistance);
    const rivals = [...new Set(hits.map((_, i) => root(i)))]
      .filter((r) => r !== chosenRoot)
      .map((r) => hits.filter((_, i) => root(i) === r).sort(byDistance)[0])
      .sort(byDistance);
    return {
      status: 'matched',
      entry: near[0],
      family: members.map((entry) => entry.number).sort((a, b) => a - b),
      distance: near[0].number - cited,
      tiebroken: true,
      rivals,
    };
  }

  const near = hits.filter(inWindow).sort(byDistance);
  if (near.length === 0) return { status: 'none-near' };
  return {
    status: 'matched',
    entry: near[0],
    family: hits.map((entry) => entry.number).sort((a, b) => a - b),
    distance: near[0].number - cited,
  };
}

// -------------------------------------------------------------------- read

export type ShortQuoteResult =
  | ShortQuoteChoice
  | { status: 'too-short' | 'too-long' | 'empty' }
  | { status: 'not-imported' };

export interface ShortQuoteSearch {
  result: ShortQuoteResult;
  /** Ḥadīth rows read from storage, for the retrieval log. */
  rowsRead: number;
  /** Wall time of the search, for the retrieval log: the tablet's cost (plan, M). */
  ms: number;
  /**
   * How many ḥadīth the imported file holds; 0 when it is not imported. The
   * card's note tells "a different ḥadīth at N" from "no ḥadīth numbered N"
   * by it (Design 7).
   */
  entryCount: number;
  /**
   * The window the search used, around where the cited number lands
   * (`ShortQuoteChoice.distance` is counted from there): `citedWindowFor`
   * for a hadith-json import; for a sunnah.com one, the positions of the
   * numbers within ±NEIGHBOUR_WINDOW of the cited one (plan step 3). On an
   * answer that read no window (not imported, a refused phrase, a number
   * with no neighbour in the import) it is `citedWindowFor`'s, and nothing
   * reads it.
   */
  window: { behind: number; ahead: number };
}

/** Rows per `getQulEntries` in the full read, as the index self-heal reads them. */
const READ_BATCH = 500;

/**
 * Search an imported collection for the book's short quotation near a cited
 * number.
 *
 * The window around the cited number is read first, in one call (311 rows
 * for Bukhārī, 21 elsewhere). When no row there holds the phrase, the answer
 * is `none-near` and nothing more is read: most misses end here. Only when
 * the window holds a candidate is the whole collection read, in batches of
 * READ_BATCH with a yield between them so a card's spinner keeps turning,
 * because acceptance needs every entry that holds the phrase (Design 3). No
 * memo of the folded collection is kept (owner's answer Q8) until the
 * tablet's `ms` shows one is needed. A read that throws reaches the caller,
 * which logs it and counts that reference as not searched.
 *
 * The resource is looked up before the phrase is judged, so even a refused
 * phrase reports whether the collection is imported and how long it is.
 */
export async function findShortQuote(
  storage: StorageAdapter,
  collection: string,
  cited: number,
  text: string,
  /** Let the cited number break a tie (`chooseShortQuote`); the card path only. */
  options: { tiebreak?: boolean } = {},
): Promise<ShortQuoteSearch> {
  const started = performance.now();
  const resources = await storage.listQulResources();
  const resource = hadithResourceFor(resources, collection);
  let window = citedWindowFor(collection, cited);
  const done = (result: ShortQuoteResult, rowsRead: number): ShortQuoteSearch => ({
    result,
    rowsRead,
    ms: Math.round(performance.now() - started),
    entryCount: resource?.entryCount ?? 0,
    window,
  });
  if (!resource) return done({ status: 'not-imported' }, 0);

  const phrase = shortQuotePhrase(text);
  if ('refused' in phrase) return done({ status: phrase.refused }, 0);

  const holds = (row: QulEntry) =>
    row.value.t === 'hadith-json' && containsShortQuote(foldEntry(row.value.arabic), phrase.words);

  // Where the cited number lands in the file (plan step 3). A sunnah.com
  // import's window is the positions of the numbers within ±NEIGHBOUR_WINDOW
  // of it, through the `num:` row; a number it has no neighbour of finds
  // nothing near.
  const numbering = await hadithNumberingOf(storage, resource);
  let at = cited;
  if (numbering.kind === 'sunnah') {
    const landing = numbering.landing(cited);
    if (!landing) return done({ status: 'none-near' }, 0);
    at = landing.at;
    window = { behind: landing.at - landing.from, ahead: landing.to - landing.at };
  }
  const near: string[] = [];
  for (let n = Math.max(1, at - window.behind); n <= Math.min(resource.entryCount, at + window.ahead); n++) {
    near.push(`${collection}:${n}`);
  }
  const windowRows = near.length > 0 ? await storage.getQulEntries(resource.id, near) : [];
  let rowsRead = windowRows.length;
  if (!windowRows.some(holds)) return done({ status: 'none-near' }, rowsRead);

  const hits: HadithJsonEntry[] = [];
  for (let from = 1; from <= resource.entryCount; from += READ_BATCH) {
    if (from > 1) await delay(0);
    const keys: string[] = [];
    for (let n = from; n < from + READ_BATCH && n <= resource.entryCount; n++) keys.push(`${collection}:${n}`);
    const rows = await storage.getQulEntries(resource.id, keys);
    rowsRead += rows.length;
    for (const row of rows) {
      if (row.value.t === 'hadith-json' && holds(row)) hits.push(row.value);
    }
  }
  // The importer numbers a collection 1…entryCount, so a shortfall means
  // rows were lost, and a lost row may have held a second family: judging
  // what is left could turn an ambiguous answer into a match (review of
  // 14be66d). Fail as the index's read-back does (`readEntries`); the caller
  // logs it and shows no match.
  const fullRows = rowsRead - windowRows.length;
  if (fullRows !== resource.entryCount) {
    throw new Error(
      `${collection}: ${fullRows} of ${resource.entryCount} ḥadīth rows found; the short quotation was not searched. Re-import the file.`,
    );
  }
  return done(chooseShortQuote(hits, at, window, options.tiebreak === true && numberBreaksTies(collection, numbering)), rowsRead);
}
