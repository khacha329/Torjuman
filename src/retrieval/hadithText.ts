import { HONORIFIC_LIGATURES, letterFold } from '../lib/arabic';
import { stripApparatus } from './sharh';
import {
  agreement,
  agrees,
  citedWindowFor,
  NEIGHBOUR_WINDOW,
  numberBreaksTies,
  numbersCitable,
  type HadithNumbering,
} from './hadithJson';

// Finding a ḥadīth by its words, in the imported hadith-json collections.
//
// ---------------------------------------------------------------------------
// Why text, and not the number
//
// Step 1 of docs/plans/hadith-text-matching.md measured the numbering: only
// Riyāḍ's and the Forty's dataset positions are the numbers a book prints.
// Bukhārī's drift 286 behind by the end, Muslim's match neither the standard
// nor sunnah.com's, and the other six were never checked. A number — printed
// in a sharḥ or recalled by the model — reaches the right ḥadīth only when it
// lands within ±10 of the dataset's position (`chooseCandidate`). Text does not
// care how the edition counted.
//
// ---------------------------------------------------------------------------
// The shape
//
// One index per collection: every folded four-word window of every ḥadīth,
// hashed to 32 bits (FNV-1a, plain JS: trap 9 — no crypto.subtle on plain-HTTP
// LAN dev), stored as two sorted typed arrays. Measured on the owner's PC for
// all ten files: 2.27 M windows and 15.2 MB of arrays, Bukhārī's alone 3.05
// MB; this code builds all ten in 2.5–3.1 s (the plan's 1.9 s was a
// radix-sort prototype; the comparator sort here is simpler, and the tablet's
// number is step 3's Settings line). Rejected: a Map<string, number[]> (tens
// of MB of objects on a tablet) and an anchor index like the Qurʾān's (a
// ḥadīth has no fixed anchor words).
//
// A hash hit is only a hint. Every hit is checked word by word against the
// candidate's own Arabic before it counts, so a hash collision costs a lookup
// and never a match. The Arabic is not in the index — it is in IndexedDB — so
// the caller first asks `candidateNumbers` which ḥadīth to read, and then
// passes their Arabic to `findHadithByText` through `arabicOf`. Both are pure.
//
// ---------------------------------------------------------------------------
// Repetitions and families
//
// Bukhārī repeats one matn under many numbers, each with its own isnād, and a
// matn often appears in Bukhārī, Muslim and the Sunan alike. Those are the
// same ḥadīth, not an ambiguity: candidates whose own Arabic agrees (the same
// `agreement` the number path uses), as wholes or as matns once each one's
// chain is left out (`sameFamily`; the second since FOUND_ISSUES 110), or
// whose matns are three quarters of each other word for word in order (since
// FOUND_ISSUES 123), are one
// *family*. Two families that cover
// the same words of the query equally well are a real ambiguity, and nothing
// is chosen — showing the English of the wrong ḥadīth under a matn is far
// worse than showing none.
//
// Within a family the choice is, in order: the member whose chain covers most
// of the query (a printed isnād is what tells Bukhārī's repetitions apart, so
// the index keeps the isnād), then the caller's collection order, then the
// member nearest the printed or cited number, then the lowest number.
//
// A number never accepts a candidate. Its one other use is the proof the
// shipped path already relies on: when two families are ambiguous and exactly
// one holds a member within ±NEIGHBOUR_WINDOW of the cited number that also
// passes `agreement`, that family is chosen. That is number plus text, not
// number alone — and only where the number is in the dataset's numbering
// (`NumberHint.inDatasetNumbering`: Riyāḍ and the Forty); for the six main
// books two such families stay ambiguous (owner, 2026-11-22).
// ---------------------------------------------------------------------------

/**
 * The index format. Bump it when the fold, the hash, the window or the value
 * layout changes: a stored index of another version is rebuilt, never read.
 *
 * 2 (FOUND_ISSUES 186): `HONORIFICS` grew from six phrases to every one in
 * `HONORIFIC_LIGATURES`. Counted over the owner's hadith-json files before the
 * change, every collection holds some of the twelve added phrases (an-Nasāʾī
 * 454 of 5,768 entries, «عز وجل» in 379; Bukhārī 191 of 7,277; the Forty 2 of
 * 42), so the dataset side's windows changed and an index of version 1 would
 * answer for words its entries no longer have.
 */
export const INDEX_VERSION = 2;

/** Words per window. The same four as `matnShingles`, so the two agree on what "a run" is. */
export const SHINGLE_WORDS = 4;

/**
 * A window found in more distinct ḥadīth than this is dropped from the index.
 *
 * Formulae — «قال رسول الله يقول», «حدثنا عبد الله بن» — occur in thousands of
 * ḥadīth and prove nothing, while costing a scan of every posting on every
 * query. Twenty-five is above Bukhārī's commonest repetition of one matn, so
 * a repeated matn keeps its windows.
 */
export const MAX_POSTINGS = 25;

/**
 * Fewest matched matn words, the narrative formula left out
 * (`TextCandidate.proofWords`), for a choice to be confident: the card then
 * offers "Show the full ḥadīth"; under it, the candidates to pick from
 * (FOUND_ISSUES 125, `TextMatchResult.confident`).
 *
 * Eight, not MIN_MATN_WORDS: measured on the owner's Riyāḍ sharḥ (2026-11-29,
 * the 3,466 choices of 123's 4,668 searches), nine of the ten choices read as
 * a different ḥadīth have seven or fewer such words (the tenth has a rival
 * within CONFIDENT_MARGIN_WORDS), and at six two of them (each a sentence two
 * ḥadīth share, six and seven words) stayed above the line. The cost, on
 * the owner's 96 card segments that held a toggle: 29 offer the candidates
 * instead. A choice with fewer is still made and still named: this decides
 * what the card offers, never what the search accepts.
 */
export const CONFIDENT_PROOF_WORDS = 8;

/**
 * A candidate of another family that the search accepted, matching within
 * this many words of the chosen one, makes the choice not confident (125).
 * Wider than AMBIGUITY_MARGIN, which refuses to choose at all: one measured
 * wrong choice (Riyāḍ 1881 for 1891, a sentence both hold) won by two words,
 * eleven to nine, because the right entry's file text fuses «ما لا».
 */
export const CONFIDENT_MARGIN_WORDS = 2;

/** Words a chain may skip between two matched windows, on either side. */
export const MAX_GAP = 6;

/** Fewest matched query words a chain needs. Under this a match is a formula, not a ḥadīth. */
export const MIN_RUN_WORDS = 6;

/** Fewest distinct windows a chain needs: one window can coincide, three in order do not. */
export const MIN_SHINGLE_HITS = 3;

/**
 * Fewest words past the entry's isnād the chain must cover.
 *
 * A chain of narrators says which route a report came by, not which report it
 * is: «حدثنا عبيد الله بن معاذ العنبري حدثنا ابي حدثنا شعبه» heads dozens of
 * different matns. Measured on the owner's PC (2026-11-22), 1,000 random
 * twelve-word excerpts searched across all ten collections: with neither this
 * rule nor the scope cap in `postingsFor`, 5 were matched to a different
 * ḥadīth; with the scope cap alone, 7 (fewer rivals were left to make the
 * match ambiguous). Every one inspected — three of the five, all seven —
 * matched on the isnād alone. A Muslim sharḥ prints chain-only blocks («ح
 * وحدثنا …») as a matter of course, so this is not only a sampling artefact. The isnād still counts
 * toward coverage — it is what tells Bukhārī's repetitions apart — but it can
 * no longer be the whole proof.
 */
export const MIN_MATN_WORDS = 6;

/** Segment mode: the fraction of the query the chain must cover. */
export const MIN_COVERAGE = 0.6;

/** Scan mode: matched words over the span the chain runs across, in the query. */
export const MIN_DENSITY = 0.7;

/**
 * Two families whose coverage of the query is within this of each other, over
 * the same words, are ambiguous. A tenth: a partial quotation that one ḥadīth
 * continues for two more words is not a reason to prefer it.
 */
export const AMBIGUITY_MARGIN = 0.1;

/**
 * Most candidates read and compared per query, by hash hits. Bounds the
 * IndexedDB reads a query costs. Candidates are kept by hash hits, and the
 * ḥadīth a query quotes normally has the most, so it should not be the one cut
 * off; that is an expectation from the hit counts, not a guarantee.
 */
export const MAX_CANDIDATES = 40;

/**
 * Below this share of the matched ḥadīth's matn (past its isnād), the passage
 * quotes it in part. Not 1: the dataset and the book differ by a word here
 * and there (a «قال», a conjunction) in a quotation that is whole. One
 * constant for the card, the on-device cut and the sheet, so they cannot
 * drift.
 *
 * Since FOUND_ISSUES 115 it decides more than a note: a part shows NO English
 * on a card and on device (the sheet still shows the whole ḥadīth and says
 * «quoted in part»). `coverageOfMatn` under it is therefore not enough on its
 * own; the tests that apply it are `textMatchIsPart` and `shortQuoteIsPart`
 * in hadithShortQuote.ts, where the measurement behind them is.
 */
export const QUOTED_IN_PART_BELOW = 0.9;

/** Ḥadīth folded between two `onChunk` calls while an index is built. */
export const BUILD_CHUNK = 500;

/** Positions past this cannot be packed into 16 bits; Muslim's longest ḥadīth is 1,823 words. */
const MAX_POSITION = 0xffff;

// ---------------------------------------------------------------------- fold

/**
 * Honorifics, deleted from the folded word stream on both sides.
 *
 * One book prints ﷺ, the next «صلى الله عليه وسلم», the dataset sometimes
 * neither. `letterFold` already drops the ligature (it is not a letter), so
 * deleting the spelled-out forms makes all three the same stream of words.
 * Written as they come out of `letterFold` (ى → ي, ة → ه).
 *
 * Every phrase turath.io writes as one sign (`HONORIFIC_LIGATURES`), not only
 * the six this list once named (the spelled forms of ﷺ ﵊ ﵄ ﵃ ﵂ ﵁). With
 * only those, a turath book lost «عز وجل», «عليه السلام», «تبارك وتعالى» and
 * the rest with their sign while the dataset kept the words, so every window
 * a quotation shared across one of them missed (FOUND_ISSUES 186). Derived,
 * so a ligature added to the table is deleted here too. Order does not
 * matter: phrases are compared word for word, and no phrase is the opening
 * words of another («عنه» is not «عنهما»).
 */
const HONORIFICS: readonly (readonly string[])[] = HONORIFIC_LIGATURES.map(([, words]) => letterFold(words).split(' '));

/**
 * The six phrases `HONORIFICS` named before FOUND_ISSUES 186. Kept for one
 * reader only: the owner's ḥadīth confirmations are keyed by the quotation's
 * folded words (`hadithPassageKey`), so a confirmation saved before the list
 * grew is found under the words this list leaves (retrieval/hadithChoices.ts).
 */
const HONORIFICS_BEFORE_186: readonly (readonly string[])[] = [
  ['صلي', 'الله', 'عليه', 'وسلم'],
  ['عليه', 'الصلاه', 'والسلام'],
  ['رضي', 'الله', 'عنهما'],
  ['رضي', 'الله', 'عنهم'],
  ['رضي', 'الله', 'عنها'],
  ['رضي', 'الله', 'عنه'],
];

export interface FoldedText {
  /** The kept words. */
  words: string[];
  /** For each kept word, its index among the words of `letterFold(text)`. */
  source: number[];
}

/** `letterFold`, split into words, honorifics removed, with a map back to the folded words. */
export function foldForMatch(text: string): FoldedText {
  return foldWithout(text, HONORIFICS);
}

/** `foldForMatch` as it was before FOUND_ISSUES 186, for the confirmations saved then. */
export function foldForMatchBefore186(text: string): FoldedText {
  return foldWithout(text, HONORIFICS_BEFORE_186);
}

function foldWithout(text: string, honorifics: readonly (readonly string[])[]): FoldedText {
  const all = letterFold(text).split(' ').filter(Boolean);
  const words: string[] = [];
  const source: number[] = [];
  let i = 0;
  outer: while (i < all.length) {
    for (const honorific of honorifics) {
      if (honorific.every((word, k) => all[i + k] === word)) {
        i += honorific.length;
        continue outer;
      }
    }
    words.push(all[i]);
    source.push(i);
    i++;
  }
  return { words, source };
}

/**
 * Words that carry a chain, as `letterFold` leaves them: the transmission
 * verbs, «عن» and «أن», the «قال»/«قالا» between links, and the conjunction
 * forms printed between parallel chains.
 */
const TRANSMISSION = new Set([
  'حدثنا', 'حدثني', 'حدثناه', 'حدثه', 'حدثهم', 'وحدثنا', 'وحدثني', 'اخبرنا', 'اخبرني',
  'اخبرناه', 'واخبرنا', 'واخبرني', 'انبانا', 'انباني', 'وانبانا', 'سمعت', 'سمع', 'عن', 'وعن',
  'ان', 'انه', 'ح', 'قال', 'قالا', 'قالوا', 'قالت',
]);

/** Words that open a chain: a matn that begins «نهى رسول الله عن …» has no isnād. */
const CHAIN_OPENERS = new Set([
  'حدثنا', 'حدثني', 'وحدثنا', 'وحدثني', 'اخبرنا', 'اخبرني', 'واخبرنا', 'انبانا', 'عن', 'وعن',
]);

/** Said of the Prophet right after a chain: the matn starts after this. */
const PROPHET = [['رسول', 'الله'], ['النبي']] as const;

/** Said after the Prophet's name before his words; skipped when they follow it. */
const SPEECH = new Set(['قال', 'يقول', 'قالت']);

/**
 * The narrative formula: the speech verbs and the Prophet's name that open a
 * report («قال رسول الله», «سمعت رسول الله يقول», «فقال يا رسول الله»),
 * wherever they stand. Matched, they say that someone spoke, not which ḥadīth
 * this is (FOUND_ISSUES 125). Not «أن», «عن»: a matn uses them as words
 * («واعلموا أن الجنة تحت ظلال السيوف»), and counting them out took three of
 * the owner's card segments under the line for no reason (measured).
 *
 * Why it is needed: `isnadEnd` reads the formula as chain in one entry and as
 * matn in another. An entry that opens «وعنه», «وعنها» or with an ordinal
 * («الثاني عشر: عنه») has no chain to it at all, and a second report inside an
 * entry («وبهذا الإسناد عن النبي قال») lies past its chain. So the rival's
 * «قال رسول الله من توضأ فأحسن الوضوء» is seven matn words while the right
 * entry's «من توضأ فأحسن الوضوء خرجت» is five and refused: six of the ten wrong
 * choices measured in 125 are this. Reading those openers as chain was
 * measured too and rejected: thirteen right choices then found nothing,
 * while of the ten wrong ones one found nothing and one went to another entry.
 */
const NARRATIVE_FORMULA = new Set([
  'قال', 'قالت', 'قالا', 'قالوا', 'فقال', 'فقالت', 'فقالوا', 'وقال', 'يقول', 'سمعت', 'سمع',
  'يا', 'يارسول', 'رسول', 'النبي',
]);

/** Whether the word at `i` is the narrative formula: one of the above, or the «الله» of «رسول الله». */
export function isNarrativeFormula(words: readonly string[], i: number): boolean {
  return NARRATIVE_FORMULA.has(words[i]) || (words[i] === 'الله' && (words[i - 1] === 'رسول' || words[i - 1] === 'يارسول'));
}

/**
 * Most words between two links of one chain: a narrator's name with its nasab
 * and a parallel narrator («عبيد الله بن محمد بن يزيد بن خنيس واحمد بن يوسف
 * الازدي قالا» is twelve).
 */
const LINK_SPAN = 12;

/** Most words after the last link at which the Prophet's mention still ends the chain. */
const PROPHET_AFTER_LINK = 2;

/**
 * Where an entry's isnād ends, in its folded words; 0 when it has none.
 *
 * A heuristic, used only to refuse a match made on the chain alone
 * (MIN_MATN_WORDS). An entry that opens with a chain word has an isnād: a run
 * of links (TRANSMISSION) no more than LINK_SPAN words apart. It ends at the
 * Prophet's mention right after a link — «قال رسول الله», «عن النبي», «أن رسول
 * الله» — with any «قال»/«يقول» after it, or else after the last link of the
 * run. A first version allowed seven words between links, and parallel
 * narrators broke it on real files: Muslim and al-Nasāʾī chains were read as
 * matn (measured, 2026-11-22). It errs long — «أن», «قال» and «عن» recur inside
 * a matn, so a report with no mention of the Prophet after its chain can have
 * much of its matn counted as isnād — and that refuses matches: with this
 * rule, 131 of 707 own-collection excerpts holding matn found nothing (mostly
 * too few matn words past the chain). Erring short would let a chain stand as
 * proof, which shows the wrong English; refusing shows none.
 */
export function isnadEnd(words: readonly string[]): number {
  if (!words.slice(0, 2).some((word) => CHAIN_OPENERS.has(word))) return 0;

  let last = words.findIndex((word) => CHAIN_OPENERS.has(word));
  for (let i = last + 1; i < words.length && i - last <= LINK_SPAN; i++) {
    if (i - last <= PROPHET_AFTER_LINK + 1) {
      const name = PROPHET.find((parts) => parts.every((word, k) => words[i + k] === word));
      if (name) {
        let end = i + name.length;
        while (end < words.length && SPEECH.has(words[end])) end++;
        return end;
      }
    }
    if (TRANSMISSION.has(words[i])) last = i;
  }
  return last + 1;
}

/** 32-bit FNV-1a over the UTF-16 code units. */
function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function windowKey(words: readonly string[], at: number): number {
  return fnv1a(words.slice(at, at + SHINGLE_WORDS).join(' '));
}

// --------------------------------------------------------------------- index

/**
 * One collection's windows. Plain data, so it can be written to IndexedDB and
 * read back (step 3) or built by hand in a check.
 *
 * `keys` is sorted; `values[i]` belongs to `keys[i]` and packs the ḥadīth's
 * number in the high 16 bits and the window's word position in the low 16.
 * Every collection is under 65,536 ḥadīth.
 */
export interface HadithTextIndex {
  collection: string;
  version: number;
  keys: Uint32Array;
  values: Uint32Array;
  /** Entries given to the build, including any skipped for a number outside 1–65,535. */
  entries: number;
}

export interface IndexableEntry {
  number: number;
  arabic: string;
}

/**
 * Build one collection's index.
 *
 * `onChunk` is awaited after every BUILD_CHUNK ḥadīth, so an import screen can
 * yield to the event loop and keep painting while Bukhārī folds; without it the
 * build runs straight through.
 */
export async function buildHadithIndex(
  collection: string,
  entries: readonly IndexableEntry[],
  options: { onChunk?: (done: number) => Promise<void> | void } = {},
): Promise<HadithTextIndex> {
  const keys: number[] = [];
  const values: number[] = [];

  for (let n = 0; n < entries.length; n++) {
    const entry = entries[n];
    if (entry.number > 0 && entry.number <= 0xffff) {
      const { words } = foldForMatch(entry.arabic);
      const last = Math.min(words.length - SHINGLE_WORDS, MAX_POSITION);
      for (let at = 0; at <= last; at++) {
        keys.push(windowKey(words, at));
        values.push(((entry.number << 16) | at) >>> 0);
      }
    }
    if (options.onChunk && (n + 1) % BUILD_CHUNK === 0) await options.onChunk(n + 1);
  }

  const order = new Uint32Array(keys.length);
  for (let i = 0; i < order.length; i++) order[i] = i;
  order.sort((a, b) => keys[a] - keys[b] || values[a] - values[b]);

  // Drop every window over the posting cap. Within one key the values are
  // sorted, so the ḥadīth numbers (the high bits) come grouped.
  const keptKeys: number[] = [];
  const keptValues: number[] = [];
  for (let start = 0; start < order.length; ) {
    const key = keys[order[start]];
    let end = start;
    let distinct = 0;
    let lastNumber = -1;
    while (end < order.length && keys[order[end]] === key) {
      const number = values[order[end]] >>> 16;
      if (number !== lastNumber) {
        distinct++;
        lastNumber = number;
      }
      end++;
    }
    if (distinct <= MAX_POSTINGS) {
      for (let i = start; i < end; i++) {
        keptKeys.push(key);
        keptValues.push(values[order[i]]);
      }
    }
    start = end;
  }

  return {
    collection,
    version: INDEX_VERSION,
    keys: Uint32Array.from(keptKeys),
    values: Uint32Array.from(keptValues),
    entries: entries.length,
  };
}

function lowerBound(keys: Uint32Array, key: number): number {
  let lo = 0;
  let hi = keys.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (keys[mid] < key) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// --------------------------------------------------------------------- query

export type MatchMode = 'segment' | 'scan';

/** A number the book prints or the model cites, for one collection. */
export interface NumberHint {
  collection: string;
  number: number;
  /**
   * Whether the number is in the dataset's own numbering — true only for a
   * collection whose numbers are citable (Riyāḍ, the Forty), or an import
   * numbered as sunnah.com cites it (`landing`, plan step 3). Only such a hint
   * may settle two ḥadīth the text cannot tell apart: Bukhārī's printed
   * numbers drift up to 286 from the dataset's and Muslim's are unrelated, so
   * "within ±NEIGHBOUR_WINDOW" would compare numbers that do not line up. Any
   * hint still orders the copies of one ḥadīth. The owner's answer,
   * 2026-11-22 (review of 78a5be2).
   */
  inDatasetNumbering: boolean;
  /**
   * Where the cited number lands in the file, for a collection whose numbers
   * do not line up with it but whose relation was measured (FOUND_ISSUES 135,
   * `numberBreaksTies` and `citedWindowFor` in hadithJson.ts): the file's
   * positions from `from` to `to`. When the words fit more than one ḥadīth
   * equally and exactly one of them has a member there, that one is chosen,
   * `tiebroken` and never `confident`. Absent, the hint orders copies and,
   * with `inDatasetNumbering`, may prove a family as before.
   */
  window?: { from: number; to: number };
  /**
   * Where the cited number lands in the file, for an import numbered as
   * books cite it (a sunnah.com dump, plan step 3, `numberHintFor`): `at`
   * orders the copies in place of `number`, and the positions `from` … `to`
   * are the ones within ±NEIGHBOUR_WINDOW of the cited number in that
   * numbering. Absent, `number` is taken as the file's position.
   */
  landing?: { at: number; from: number; to: number };
}

/**
 * The hint for a number cited in `collection`, as its import numbers it.
 * A sunnah.com import resolves the number through its `num:` row and may
 * prove a family by it like Riyāḍ's (`inDatasetNumbering`). A number none of
 * whose ±NEIGHBOUR_WINDOW is in the import gives no hint; one that is absent
 * itself but has neighbours lands in the middle of their stretch. A
 * hadith-json import keeps the registry's answer,
 * and with `tiebreak` FOUND_ISSUES 135's window where the collection has one.
 */
export function numberHintFor(
  collection: string,
  cited: number,
  numbering: HadithNumbering,
  options: { tiebreak?: boolean } = {},
): NumberHint | undefined {
  if (numbering.kind === 'sunnah') {
    const landing = numbering.landing(cited);
    return landing ? { collection, number: cited, inDatasetNumbering: true, landing } : undefined;
  }
  const window = options.tiebreak && numberBreaksTies(collection, numbering) ? citedWindowFor(collection, cited) : undefined;
  return {
    collection,
    number: cited,
    inDatasetNumbering: numbersCitable(collection),
    ...(window ? { window: { from: cited - window.behind, to: cited + window.ahead } } : {}),
  };
}

export interface TextMatchOptions {
  /**
   * 'segment': the text is meant to be one ḥadīth (a matn block, a `hadith`
   * segment); the chain must cover MIN_COVERAGE of it. 'scan': the text is
   * prose that may quote one (step 6); the chain must be dense, not long.
   */
  mode: MatchMode;
  /**
   * Orders members of a family the text already accepted, per collection; and
   * the one number-plus-text exception (header). Never accepts a candidate.
   */
  hints?: readonly NumberHint[];
}

export interface TextCandidate {
  collection: string;
  number: number;
  /** Query words the chain covers. */
  matchedWords: number;
  /** Distinct windows in the chain. */
  shingles: number;
  /** matchedWords over the query's words. */
  coverage: number;
  /** Entry words the chain covers, over the entry's words: under 1 is a partial quotation. */
  coverageOfEntry: number;
  /**
   * The same past the entry's isnād (`isnadEnd`). One of the two measures
   * "quoted in part" is judged by (`textMatchIsPart`, hadithShortQuote.ts):
   * a sharḥ quotes the matn without the collection's chain, so
   * `coverageOfEntry` is under 1 for nearly every Bukhārī quotation.
   */
  coverageOfMatn: number;
  /**
   * Entry words the chain covers past the isnād that are not the narrative
   * formula («قال», «رسول الله», «يا», …): the words that say which ḥadīth
   * this is. Decides `TextMatchResult.confident`, never acceptance
   * (FOUND_ISSUES 125).
   */
  proofWords: number;
  /** The chain's span in the query's folded words, end exclusive. */
  queryStart: number;
  queryEnd: number;
  entryStart: number;
  entryEnd: number;
}

export interface TextMatchResult {
  /** The ḥadīth, or null: nothing matched, or the match is ambiguous. */
  chosen: TextCandidate | null;
  /** The chosen family's members in other collections, in collection order. */
  also: TextCandidate[];
  /** Other members of the chosen family in the chosen collection. */
  repetitions: number;
  /** Every member of the chosen family, `chosen` first: repetitions and other collections alike. */
  family: TextCandidate[];
  ambiguous: boolean;
  /** When ambiguous: the best member of each contending family. */
  contenders: TextCandidate[];
  /** Every accepted candidate, best first. */
  candidates: TextCandidate[];
  /**
   * True when the match was made on the query with `stripApparatus` applied
   * (segment mode only, after the full text matched nothing). A match made
   * with only the printed verse references left out (`queryPasses`,
   * FOUND_ISSUES 126) is false; one made with both is true.
   */
  stripped: boolean;
  /**
   * Whether the choice is one to stand behind (FOUND_ISSUES 125): the chosen
   * matched at least CONFIDENT_PROOF_WORDS words of its matn that are not the
   * narrative formula, and no candidate of another family the search
   * accepted came within CONFIDENT_MARGIN_WORDS of it. False whenever nothing
   * was chosen. A card offers the whole ḥadīth's English behind "Show the
   * full ḥadīth" only for a confident choice; otherwise it offers
   * `alternatives` with the chosen to pick from (retrieval/enrich.ts).
   *
   * Measured on the owner's Riyāḍ sharḥ (2026-11-29): all ten choices read as
   * a different ḥadīth are not confident; so are 1,105 of the 3,456 read or
   * counted right, 691 of them the measurement's seven-word excerpts, which
   * can never reach eight, and 62 of the 1,581 whole matn blocks (16 of
   * their 154 parts and 46 whole matches, whose English is shown as before). A choice
   * that is not confident is still the search's
   * answer, made as before: no rule that changes the answer was found that
   * does not loosen a floor (FOUND_ISSUES 125 lists those measured).
   */
  confident: boolean;
  /**
   * When a ḥadīth was chosen: the other ḥadīth the quoted words may be, best
   * first, one per family, for the card to offer beside the chosen when the
   * choice is not confident. Each matched within CONFIDENT_MARGIN_WORDS of
   * the chosen: a candidate of another family the search accepted, or one it
   * refused for having too few words past its chain (MIN_MATN_WORDS), its
   * other measures (MIN_RUN_WORDS, MIN_SHINGLE_HITS, MIN_COVERAGE,
   * MIN_DENSITY) not asked: the right entry
   * of block 581 covers under MIN_COVERAGE of the quotation and would not be
   * offered if they were.
   * That second kind is where the right ḥadīth was in six of the ten wrong
   * choices measured: the formula counted as its chain and as the rival's
   * matn. Offering one is not accepting it: the card names it only as a
   * candidate the reader may pick.
   */
  alternatives: TextCandidate[];
  /**
   * The words fit more than one ḥadīth equally and a cited number's `window`
   * chose this one (FOUND_ISSUES 135). Never confident: the card offers the
   * chosen and the others to pick from.
   */
  tiebroken: boolean;
}

interface Posting {
  collection: string;
  /** Position of the collection in the caller's list: the priority. */
  rank: number;
  number: number;
  /** Distinct query windows that hashed to this ḥadīth. */
  windows: Set<number>;
}

function queryWindows(words: readonly string[]): number[] {
  const out: number[] = [];
  for (let at = 0; at + SHINGLE_WORDS <= words.length; at++) out.push(windowKey(words, at));
  return out;
}

function postingsFor(
  indexes: readonly HadithTextIndex[],
  words: readonly string[],
): Posting[] {
  const windows = queryWindows(words);

  // The posting cap again, over the whole scope. Each index caps its own
  // windows, but an isnād is shared across collections: «عن الزهري عن ابي سلمه
  // عن ابي هريره» can sit under the cap in each of ten files and still be in
  // a hundred ḥadīth between them. A window that common across what is
  // searched proves nothing here. Measured on the owner's PC (2026-11-22), with
  // MIN_MATN_WORDS in place, 1,000 random twelve-word excerpts across all ten:
  // 8 matched to a different ḥadīth with this cap and 17 without it, at the
  // cost of 15 more finding nothing (134 against 119). Searching one
  // collection, it changes nothing.
  const ranges = windows.map((key) =>
    indexes.map((index) => {
      const start = lowerBound(index.keys, key);
      let end = start;
      while (end < index.keys.length && index.keys[end] === key) end++;
      return [start, end] as const;
    }),
  );
  const common = windows.map((_, q) => {
    let distinct = 0;
    ranges[q].forEach(([start, end], k) => {
      let last = -1;
      for (let i = start; i < end; i++) {
        const number = indexes[k].values[i] >>> 16;
        if (number !== last) {
          distinct++;
          last = number;
        }
      }
    });
    return distinct > MAX_POSTINGS;
  });

  const byHadith = new Map<string, Posting>();
  indexes.forEach((index, rank) => {
    windows.forEach((_, q) => {
      if (common[q]) return;
      const [start, end] = ranges[q][rank];
      for (let i = start; i < end; i++) {
        const number = index.values[i] >>> 16;
        const id = `${index.collection}:${number}`;
        let posting = byHadith.get(id);
        if (!posting) {
          posting = { collection: index.collection, rank, number, windows: new Set() };
          byHadith.set(id, posting);
        }
        posting.windows.add(q);
      }
    });
  });
  return [...byHadith.values()]
    .filter((posting) => posting.windows.size >= MIN_SHINGLE_HITS)
    .sort(
      (a, b) =>
        b.windows.size - a.windows.size || a.rank - b.rank || a.number - b.number,
    )
    .slice(0, MAX_CANDIDATES);
}

/**
 * A verse reference the commentator printed after a verse quoted inside the
 * ḥadīth: a parenthesis holding a name, a colon and a number of up to three
 * digits, «(الصافات: ٨٩)». The words are the book's, not the ḥadīth's.
 */
const VERSE_REFERENCE = /\(\s*[ء-يـً-ْٰٱ ]+\s*:\s*[0-9٠-٩]{1,3}\s*\)/g;

/** `text` with every printed verse reference (`VERSE_REFERENCE`) left out. */
export function withoutVerseReferences(text: string): string {
  return text.replace(VERSE_REFERENCE, ' ');
}

/**
 * The query as segment mode tries it: as given, then with the apparatus
 * stripped, then each of those with the printed verse references left out
 * (FOUND_ISSUES 126). Each reference is a name and a number among the
 * ḥadīth's words, and the name breaks the four windows it falls in: one of
 * the owner's segments, a ḥadīth quoting two verses each followed by its
 * «(سورة: رقم)», was found nowhere for that alone. The last passes are tried
 * only when the ones before found no candidate (`findHadithByText` stops at
 * the first that does), so a quotation that is found as it is now is found
 * the same way. Measured before it was applied (2026-11-28, a copy of `src`):
 * that segment found, and no other of the 75 card segments or the 4,668
 * searches of book 9260 changed.
 */
function queryPasses(text: string, mode: MatchMode): { text: string; stripped: boolean }[] {
  if (mode === 'scan') return [{ text, stripped: false }];
  const passes = [{ text, stripped: false }];
  const stripped = stripApparatus(text);
  if (stripped && stripped !== text) passes.push({ text: stripped, stripped: true });
  for (const pass of [...passes]) {
    const without = withoutVerseReferences(pass.text);
    if (without !== pass.text) passes.push({ text: without, stripped: pass.stripped });
  }
  return passes;
}

/**
 * The ḥadīth whose Arabic `findHadithByText` will need, by collection, so the
 * caller can read them (one `getQulEntries` per collection) before calling it.
 */
export function candidateNumbers(
  indexes: readonly HadithTextIndex[],
  text: string,
  mode: MatchMode,
): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const pass of queryPasses(text, mode)) {
    for (const posting of postingsFor(indexes, foldForMatch(pass.text).words)) {
      const list = out.get(posting.collection) ?? [];
      if (!list.includes(posting.number)) list.push(posting.number);
      out.set(posting.collection, list);
    }
  }
  return out;
}

/**
 * The longest ordered chain of verified windows between the query and one
 * entry, gaps of at most MAX_GAP words on either side.
 */
interface Chain {
  matchedWords: number;
  /** Entry words the chain covers. */
  entryMatched: number;
  /** Of those, the ones at or past `matnFrom`: the entry's matn. */
  matnMatched: number;
  /** Of those, the ones not the narrative formula (`isNarrativeFormula`). */
  proofMatched: number;
  shingles: number;
  queryStart: number;
  queryEnd: number;
  entryStart: number;
  entryEnd: number;
}

function chainFor(
  query: readonly string[],
  entry: readonly string[],
  matnFrom: number,
): Chain | null {
  // Every window position in the entry, by its four words: the word-by-word
  // proof the hash only hinted at.
  const positions = new Map<string, number[]>();
  for (let e = 0; e + SHINGLE_WORDS <= entry.length; e++) {
    const window = entry.slice(e, e + SHINGLE_WORDS).join(' ');
    const list = positions.get(window);
    if (list) list.push(e);
    else positions.set(window, [e]);
  }

  const pairs: { q: number; e: number }[] = [];
  for (let q = 0; q + SHINGLE_WORDS <= query.length; q++) {
    for (const e of positions.get(query.slice(q, q + SHINGLE_WORDS).join(' ')) ?? []) {
      pairs.push({ q, e });
    }
  }
  if (pairs.length === 0) return null;

  // Sorted by query position, so a predecessor is only ever a few pairs back:
  // the walk stops once the query gap alone is too wide.
  const reach = SHINGLE_WORDS + MAX_GAP;
  const matchedQ = new Array<number>(pairs.length);
  const matchedE = new Array<number>(pairs.length);
  const count = new Array<number>(pairs.length);
  const first = new Array<number>(pairs.length);
  const previous = new Array<number>(pairs.length);
  let best = 0;
  for (let b = 0; b < pairs.length; b++) {
    matchedQ[b] = SHINGLE_WORDS;
    matchedE[b] = SHINGLE_WORDS;
    count[b] = 1;
    first[b] = b;
    previous[b] = -1;
    for (let a = b - 1; a >= 0 && pairs[b].q - pairs[a].q <= reach; a--) {
      const dq = pairs[b].q - pairs[a].q;
      const de = pairs[b].e - pairs[a].e;
      if (dq <= 0 || de <= 0 || de > reach) continue;
      const total = matchedQ[a] + Math.min(SHINGLE_WORDS, dq);
      if (total > matchedQ[b]) {
        matchedQ[b] = total;
        matchedE[b] = matchedE[a] + Math.min(SHINGLE_WORDS, de);
        count[b] = count[a] + 1;
        first[b] = first[a];
        previous[b] = a;
      }
    }
    if (matchedQ[b] > matchedQ[best]) best = b;
  }

  // The entry words the best chain covers past its isnād, walked back link by link.
  const covered = new Set<number>();
  for (let p = best; p !== -1; p = previous[p]) {
    for (let k = 0; k < SHINGLE_WORDS; k++) {
      if (pairs[p].e + k >= matnFrom) covered.add(pairs[p].e + k);
    }
  }

  let proofMatched = 0;
  for (const at of covered) if (!isNarrativeFormula(entry, at)) proofMatched++;

  return {
    matchedWords: matchedQ[best],
    entryMatched: matchedE[best],
    matnMatched: covered.size,
    proofMatched,
    shingles: count[best],
    queryStart: pairs[first[best]].q,
    queryEnd: pairs[best].q + SHINGLE_WORDS,
    entryStart: pairs[first[best]].e,
    entryEnd: pairs[best].e + SHINGLE_WORDS,
  };
}

function accepted(candidate: TextCandidate, mode: MatchMode): boolean {
  if (candidate.matchedWords < MIN_RUN_WORDS || candidate.shingles < MIN_SHINGLE_HITS) return false;
  if (mode === 'segment') return candidate.coverage >= MIN_COVERAGE;
  return candidate.matchedWords / (candidate.queryEnd - candidate.queryStart) >= MIN_DENSITY;
}

/**
 * Fewest words past the chain for two entries to be compared as matns:
 * thirteen, the shortest text `agreement` draws its full sample of ten
 * four-word windows from. Below that MIN_AGREEMENT is met by two or three
 * windows, five to seven words in a row, and `isnadEnd` errs long, so a long
 * report can be left with only its closing sentence as "matn": a closing
 * sentence two different reports share would have made them one ḥadīth (the
 * review of the first version of this rule, which used MIN_MATN_WORDS).
 */
const FAMILY_MATN_WORDS = SHINGLE_WORDS + 9;

/** An entry's words past its chain of narrators, or '' where too few are left to compare. */
function matnPastChain(arabic: string): string {
  const words = foldForMatch(arabic).words;
  const matn = words.slice(isnadEnd(words));
  return matn.length >= FAMILY_MATN_WORDS ? matn.join(' ') : '';
}

/**
 * Whether two entries are the same ḥadīth: their Arabic agrees as wholes, or
 * their matns do once each one's chain of narrators is left out, or (since
 * FOUND_ISSUES 123) those matns are nearly all of each other in order
 * (`FAMILY_ALIGNED_SHARE`, below).
 *
 * The second test is what the header promises («each with its own isnād … the
 * same ḥadīth, not an ambiguity») and the first alone did not deliver.
 * `agreement` samples ten shingles evenly across the first text. Where both
 * entries carry a chain, the shingles that fall in it are another man's
 * teachers and can never be found in the other entry, so two copies of one
 * matn fell short of MIN_AGREEMENT for the length of their chains, not for any
 * difference in what was said. Measured on the owner's data (FOUND_ISSUES 110):
 * Riyāḍ 53 against Muslim's copy agreed on 5 of 10 as wholes and 8 of 10 as
 * matns, Riyāḍ 189 against Bukhārī's 4 and then 6, and a quotation both hold
 * was refused as "matches more than one ḥadīth". The one measured pair of
 * different ḥadīth sharing a phrase stays apart either way (Riyāḍ 316 and
 * 370: 3 of 10, then 2 of 9); that is a pair, not a bound.
 *
 * The matn is taken with `foldForMatch`, which also drops the honorifics the
 * whole-text test keeps, so part of the gain is theirs. Under
 * FAMILY_MATN_WORDS past the chain only the whole-text test stands. This test
 * only ever joins families the first kept apart, in the text search and in
 * the short-quotation search alike (`hadithShortQuote.ts` calls it too), and
 * a join there turns "ambiguous, none shown" into one ḥadīth shown.
 * Re-measured with it on the real files, 2026-11-27: see hadithShortQuote.ts.
 */
export function sameFamily(a: string, b: string): boolean {
  if (agrees(agreement(a, b)) || agrees(agreement(b, a))) return true;
  const matnA = matnPastChain(a);
  const matnB = matnPastChain(b);
  if (matnA === '' || matnB === '') return false;
  if (agrees(agreement(matnA, matnB)) || agrees(agreement(matnB, matnA))) return true;
  return alignedShare(matnA.split(' '), matnB.split(' ')) >= FAMILY_ALIGNED_SHARE;
}

/**
 * Least share of the LONGER of two matns that the two must hold in common, in
 * order, to be one ḥadīth where their four-word windows do not agree
 * (FOUND_ISSUES 123).
 *
 * Why a third test. `agreement` asks for runs of four words, and one changed
 * word spoils the four windows that hold it. The same ḥadīth printed twice in
 * Riyāḍ, or under two numbers of Bukhārī, differs by a word every few words
 * («فقال» for «قال», «فاتني» for «فأتني بها», an added «تعالى»): Riyāḍ 599 and
 * 608 share 16 of 20 words in order and 5 of 10 sampled windows, and a whole
 * matn block of the owner's Riyāḍ sharḥ was refused as "matches more than one
 * ḥadīth" (three of its 1,654 numbered blocks were refused so; in two of the
 * three the contenders are one ḥadīth, and both are of this kind).
 *
 * Over the longer matn, not the shorter: a short ḥadīth whose words all sit
 * inside a long one (a closing sentence two reports share, a formula) is a
 * small share of the long one and stays apart. Three quarters is not derived;
 * it was set above everything measured as different and is not the lowest
 * value that would have passed. Measured on the ten files (2026-11-28): of
 * the pairs read by eye, the closest two DIFFERENT ḥadīth with thirteen words
 * of matn each share 0.50 of the longer (Riyāḍ 543 and 997: two reports that
 * open «لا حسد إلا في اثنتين» and go on to name different things). Thirty pairs at or above 0.70 that the first two tests keep apart,
 * drawn at random from 13,519 pairs sharing three rare windows, were read:
 * all thirty are one ḥadīth (a sample, not a bound). At 0.70 one more of the
 * owner's cards would resolve (Riyāḍ 587 and Bukhārī 52, 0.71); it is left
 * unresolved rather than set the line by the case.
 *
 * "One ḥadīth" here is what it is for the first two tests: the same text,
 * whoever narrates it. Two companions' reports of the same sentence are one
 * family when three quarters of the longer one's words are in the other in
 * order, so they may differ in up to a quarter of its words, changed, added
 * or missing (Riyāḍ 599 and 608 above differ in four of twenty); the member
 * shown is the one the matcher prefers (below), the others are counted as
 * repetitions or listed as «also in».
 *
 * What it can join that the window tests could not: it needs no run of four
 * words in common, so at the thirteen-word floor ten words in order are
 * enough wherever the other three fall; and families are unions, so a third
 * entry within the line of two others joins them. Neither was seen to join
 * two ḥadīth in the measurements above; neither is excluded by them.
 */
export const FAMILY_ALIGNED_SHARE = 0.75;

/**
 * The longest run of words two texts share in order, gaps allowed (their
 * longest common subsequence), over the length of the longer text.
 *
 * Quadratic in the two lengths, so it is asked last and only of matns close
 * enough in length to reach `FAMILY_ALIGNED_SHARE` at all: the shorter over
 * the longer bounds the answer, and is returned as it stands when it is
 * already under the line. Muslim's longest ḥadīth is 1,823 words; two that
 * long are some three million steps, once.
 */
export function alignedShare(a: readonly string[], b: readonly string[]): number {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (long.length === 0) return 0;
  if (short.length / long.length < FAMILY_ALIGNED_SHARE) return short.length / long.length;
  const row = new Array<number>(long.length + 1).fill(0);
  for (let i = 1; i <= short.length; i++) {
    let diagonal = 0;
    for (let j = 1; j <= long.length; j++) {
      const kept = row[j];
      row[j] = short[i - 1] === long[j - 1] ? diagonal + 1 : Math.max(row[j], row[j - 1]);
      diagonal = kept;
    }
  }
  return row[long.length] / long.length;
}

/** Query spans that share at least half of the shorter one. */
function overlaps(a: TextCandidate, b: TextCandidate): boolean {
  const shared = Math.min(a.queryEnd, b.queryEnd) - Math.max(a.queryStart, b.queryStart);
  const shorter = Math.min(a.queryEnd - a.queryStart, b.queryEnd - b.queryStart);
  return shared * 2 >= shorter;
}

/** A fresh empty result each time, so no caller can change another's arrays. */
function noMatch(): TextMatchResult {
  return {
    chosen: null,
    also: [],
    repetitions: 0,
    family: [],
    ambiguous: false,
    contenders: [],
    candidates: [],
    stripped: false,
    confident: false,
    alternatives: [],
    tiebroken: false,
  };
}

/**
 * Identify the ḥadīth `text` is, within `indexes` (the scope, in priority
 * order). `arabicOf` returns a candidate's Arabic, read beforehand by the
 * caller for the numbers `candidateNumbers` named; a candidate it cannot
 * return is skipped.
 */
export function findHadithByText(
  indexes: readonly HadithTextIndex[],
  text: string,
  options: TextMatchOptions & { arabicOf: (collection: string, number: number) => string | undefined },
): TextMatchResult {
  const passes = queryPasses(text, options.mode);
  for (const pass of passes) {
    const result = matchPass(indexes, pass.text, options);
    if (result.candidates.length > 0) return { ...result, stripped: pass.stripped };
  }
  return noMatch();
}

function matchPass(
  indexes: readonly HadithTextIndex[],
  text: string,
  options: TextMatchOptions & { arabicOf: (collection: string, number: number) => string | undefined },
): TextMatchResult {
  const query = foldForMatch(text).words;
  if (query.length < MIN_RUN_WORDS) return noMatch();

  const rank = new Map(indexes.map((index, i) => [index.collection, i]));
  const arabic = new Map<TextCandidate, string>();
  const candidates: TextCandidate[] = [];
  // Refused for too few words past the chain (and not asked the other
  // tests): never chosen, but offered
  // beside a choice that is not confident (`alternatives`, FOUND_ISSUES 125).
  const nearMisses: TextCandidate[] = [];

  for (const posting of postingsFor(indexes, query)) {
    const source = options.arabicOf(posting.collection, posting.number);
    if (source === undefined) continue;
    const entry = foldForMatch(source).words;
    const matnFrom = isnadEnd(entry);
    const chain = chainFor(query, entry, matnFrom);
    if (!chain) continue;
    const candidate: TextCandidate = {
      collection: posting.collection,
      number: posting.number,
      matchedWords: chain.matchedWords,
      shingles: chain.shingles,
      queryStart: chain.queryStart,
      queryEnd: chain.queryEnd,
      entryStart: chain.entryStart,
      entryEnd: chain.entryEnd,
      coverage: chain.matchedWords / query.length,
      coverageOfEntry: entry.length ? Math.min(1, chain.entryMatched / entry.length) : 0,
      coverageOfMatn: Math.min(1, chain.matnMatched / Math.max(1, entry.length - matnFrom)),
      proofWords: chain.proofMatched,
    };
    if (chain.matnMatched < MIN_MATN_WORDS) {
      nearMisses.push(candidate);
      arabic.set(candidate, source);
      continue;
    }
    if (!accepted(candidate, options.mode)) continue;
    candidates.push(candidate);
    arabic.set(candidate, source);
  }
  if (candidates.length === 0) return noMatch();

  const hintFor = (candidate: TextCandidate) =>
    options.hints?.find((hint) => hint.collection === candidate.collection);
  const hintDistance = (candidate: TextCandidate) => {
    const hint = hintFor(candidate);
    return hint ? Math.abs(candidate.number - (hint.landing?.at ?? hint.number)) : Number.POSITIVE_INFINITY;
  };
  const byPreference = (a: TextCandidate, b: TextCandidate) =>
    b.matchedWords - a.matchedWords ||
    (rank.get(a.collection) ?? 0) - (rank.get(b.collection) ?? 0) ||
    hintDistance(a) - hintDistance(b) ||
    a.number - b.number;
  candidates.sort(byPreference);

  // Families: union of every pair whose Arabic agrees.
  const parent = candidates.map((_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      if (root(i) === root(j)) continue;
      if (sameFamily(arabic.get(candidates[i])!, arabic.get(candidates[j])!)) parent[root(j)] = root(i);
    }
  }
  const families = new Map<number, TextCandidate[]>();
  candidates.forEach((candidate, i) => {
    const members = families.get(root(i)) ?? [];
    members.push(candidate);
    families.set(root(i), members);
  });
  // Each family's members are already in preference order; families by their best.
  const ordered = [...families.values()].sort((a, b) => byPreference(a[0], b[0]));

  const top = ordered[0];
  const contending = ordered.filter(
    (family) =>
      family === top ||
      (family[0].coverage >= top[0].coverage - AMBIGUITY_MARGIN && overlaps(family[0], top[0])),
  );

  let chosenFamily: TextCandidate[] | null = top;
  let tiebroken = false;
  if (contending.length > 1) {
    // The one exception (header): number plus text, as `chooseCandidate` proves
    // it — and only for a number in the dataset's own numbering.
    const proved = contending.filter((family) =>
      family.some((member) => {
        const hint = hintFor(member);
        return (
          hint !== undefined &&
          hint.inDatasetNumbering &&
          (hint.landing
            ? member.number >= hint.landing.from && member.number <= hint.landing.to
            : Math.abs(member.number - hint.number) <= NEIGHBOUR_WINDOW) &&
          agrees(agreement(text, arabic.get(member)!))
        );
      }),
    );
    chosenFamily = proved.length === 1 ? proved[0] : null;
    if (!chosenFamily) {
      // FOUND_ISSUES 135: a number cited in a collection whose numbers do not
      // line up with the file's breaks the tie when exactly one contending
      // ḥadīth has a member where that number lands in the file. A tie
      // broken so is offered with the others, not stood behind.
      const placed = contending.filter((family) =>
        family.some((member) =>
          (options.hints ?? []).some(
            (hint) =>
              hint.collection === member.collection &&
              hint.window !== undefined &&
              member.number >= hint.window.from &&
              member.number <= hint.window.to,
          ),
        ),
      );
      if (placed.length === 1) {
        chosenFamily = placed[0];
        tiebroken = true;
      }
    }
  }

  if (!chosenFamily) {
    return {
      ...noMatch(),
      ambiguous: true,
      contenders: contending.map((family) => family[0]),
      candidates,
    };
  }

  const chosen = chosenFamily[0];
  const also: TextCandidate[] = [];
  for (const member of chosenFamily.slice(1)) {
    if (member.collection !== chosen.collection && !also.some((c) => c.collection === member.collection)) {
      also.push(member);
    }
  }
  also.sort((a, b) => (rank.get(a.collection) ?? 0) - (rank.get(b.collection) ?? 0));

  // FOUND_ISSUES 125: how far to trust the choice, and what else to offer.
  const close = (candidate: TextCandidate) => candidate.matchedWords >= chosen.matchedWords - CONFIDENT_MARGIN_WORDS;
  // The families a broken tie was broken between are rivals whatever their
  // margin: the number chose among them, not the words.
  // A broken tie's rivals come first, so the one it was broken against is
  // the second ḥadīth a card offers (review of 2029a30).
  const rivals = ordered
    .filter((family) => family !== chosenFamily && (close(family[0]) || (tiebroken && contending.includes(family))))
    .sort((a, b) => (tiebroken ? Number(contending.includes(b)) - Number(contending.includes(a)) : 0))
    .map((family) => family[0]);
  const alternatives = [...rivals];
  const offered = [chosen, ...rivals];
  for (const miss of [...nearMisses].sort(byPreference)) {
    if (!close(miss)) continue;
    if (offered.some((other) => sameFamily(arabic.get(other)!, arabic.get(miss)!))) continue;
    alternatives.push(miss);
    offered.push(miss);
  }
  return {
    chosen,
    also,
    repetitions: chosenFamily.filter(
      (member) => member !== chosen && member.collection === chosen.collection,
    ).length,
    family: chosenFamily,
    ambiguous: false,
    contenders: [],
    candidates,
    stripped: false,
    confident: !tiebroken && chosen.proofWords >= CONFIDENT_PROOF_WORDS && rivals.length === 0,
    alternatives,
    tiebroken,
  };
}
