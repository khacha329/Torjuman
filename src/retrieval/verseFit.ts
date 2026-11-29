import { mushafWords, vocalisation, type MushafWord } from '../lib/arabic';

// Which words of the passage a verse segment stands on, and whether they are
// the verse its reference names (FOUND_ISSUES 119).
//
// Until 119 a verse segment was given the next reference of a list of the
// verses detected in the passage, in order, whatever words it held; one verse
// the model skipped, joined or quoted twice moved every later reference onto
// the wrong passage. On the comparison's 181 Gemini cards 65 verse segments in
// 37 cards showed the verified text of a verse other than the one printed at
// their place. Now a segment's words are found in the selection's text
// (`placeSegments`), the detected verses whose span they overlap are its
// candidates, then the model's own reference, and each candidate's text is
// checked against the words (`verseFit`) before its English is shown. Words
// that are no candidate's verse keep their Arabic, get no English, and say
// why.
//
// Both providers: Claude writes each segment's Arabic itself and Gemini's is
// rebuilt from the numbered pieces it names, so the words are found by their
// folded letters, not by offsets a provider gave. Measured: Gemini's segments
// are found exactly in 1,866 of 1,867; the owner's Claude cards' echoed prose
// in 1,421 of 1,448 exactly and 15 more by the anchor words.

/** A segment's place in the selection's text, offsets end exclusive. */
export interface SegmentPlace {
  start: number;
  end: number;
}

/** Words at each end that place a segment whose middle does not match exactly. */
const ANCHOR_WORDS = 3;

/**
 * Where each segment's words are in the selection's text, or null where they
 * cannot be found.
 *
 * A segment is looked for as a run of the text's folded words from where the
 * previous segment ended (segments come in the passage's order), then from
 * the start (a model that went back), then by its first and last three words
 * when its middle differs (a word the model re-spelled), accepted only when
 * the span is within 70 % of the segment's length and 130 % plus two words, so two far-apart
 * quotations of the same opening do not make one huge place.
 */
export function placeSegments(
  sourceText: string,
  segments: readonly { arabic: string }[],
): (SegmentPlace | null)[] {
  const source = mushafWords(sourceText);
  const runAt = (needle: readonly string[], from: number): number => {
    if (needle.length === 0) return -1;
    outer: for (let at = Math.max(0, from); at + needle.length <= source.length; at++) {
      for (let i = 0; i < needle.length; i++) if (source[at + i].folded !== needle[i]) continue outer;
      return at;
    }
    return -1;
  };
  const find = (needle: readonly string[], from: number) => {
    const here = runAt(needle, from);
    return here >= 0 ? here : runAt(needle, 0);
  };

  let cursor = 0;
  return segments.map((segment) => {
    const words = mushafWords(segment.arabic).map((word) => word.folded);
    if (words.length === 0) return null;
    let first = find(words, cursor);
    let last = first >= 0 ? first + words.length - 1 : -1;
    if (first < 0) {
      const n = Math.min(ANCHOR_WORDS, words.length);
      const head = find(words.slice(0, n), cursor);
      const tail = head >= 0 ? runAt(words.slice(words.length - n), head) : -1;
      const length = tail + n - head;
      if (head < 0 || tail < 0 || length < words.length * 0.7 || length > words.length * 1.3 + 2) return null;
      first = head;
      last = tail + n - 1;
    }
    cursor = last + 1;
    return widen(sourceText, segment.arabic, source[first].start, source[last].end);
  });
}

/**
 * A segment's place from its first word to its last, widened to the
 * characters around them that are its own (FOUND_ISSUES 122: a verse segment
 * shows the book's words it stands on, so its brackets, its citation's
 * numbers and its full stop must not fall off).
 *
 * Where the segment's own Arabic is the text there (Gemini's always is: it is
 * rebuilt from the passage's pieces), that is the place. Otherwise (Claude
 * echoes its Arabic and may re-spell a word) the place takes in what touches
 * its first and last word with no space between («(», «):»), and after it
 * every following run with no letter in it («٢٠٠)», «.»).
 */
function widen(text: string, arabic: string, start: number, end: number): SegmentPlace {
  const own = arabic.trim();
  for (let at = text.lastIndexOf(own, start); at >= 0 && at > start - own.length; at = text.lastIndexOf(own, at - 1)) {
    if (at <= start && at + own.length >= end) return { start: at, end: at + own.length };
    if (at === 0) break;
  }
  const space = (c: string | undefined) => c === undefined || /\s/.test(c);
  let from = start;
  while (from > 0 && !space(text[from - 1])) from--;
  let to = end;
  for (;;) {
    while (to < text.length && !space(text[to])) to++;
    let next = to;
    while (next < text.length && space(text[next])) next++;
    let stop = next;
    while (stop < text.length && !space(text[stop])) stop++;
    if (stop === next || mushafWords(text.slice(next, stop)).length > 0) break;
    to = stop;
  }
  return { start: from, end: to };
}

// ---------------------------------------------------------------------------
// The fit of a quotation to a verse.
//
// The rule and its numbers are the owner's to change (DECISIONS, "Answered
// for the reproduction harness, 2026-11-29", taken on his behalf). They were
// chosen on the comparison's 181 cards (local-data/results/verse-fixes.md):
//
//   The words of the quotation and of the verse are aligned (the longest
//   common subsequence of their folded words) and cut into clusters wherever
//   two aligned words are more than CLUSTER_GAP apart in the quotation; the
//   cluster with the most aligned words is kept. A lead-in («كما قال الله تعالى») and a citation («(البقرة: من
//   الآية٢٥٥)») fall outside the cluster, so they do not count against a short
//   quotation; a verse that is not the one quoted shares only common words
//   scattered through the passage, which fall into small clusters.
//
//   It fits when
//     - the cluster holds at least MIN_ALIGNED words at a density of at least
//       MIN_DENSITY: three words in order are the shortest run of a verse
//       that the measurements never found by chance, and a density under
//       six in ten is commentary with a few of the verse's words in it;
//     - or it is two words, adjacent in the segment and in the verse, in a
//       segment with at most PAIR_OTHERS other words: «خذ العفو» under
//       «فقوله تعالى»; two words prove nothing in a longer passage («إن
//       الله»), but are the quotation when they are nearly all the segment
//       says. Two words adjacent only in the segment are a paraphrase: «فإذا
//       نجاهم أشركوا» takes «فإذا» and «نجاهم» from far apart in 29:65;
//     - or it is the whole of a verse of one or two words;
//   and, when the cluster is under half of the segment's words, the cluster
//   is marked as a quotation (`markedAsQuotation`): a few words of a verse
//   woven into a sentence of commentary are an allusion, not a quotation (on
//   the 181 cards, «ولأفسدوا في الأرض بعد إصلاحها» in 25 words of commentary).
//
// On the 181 cards, with ranges fetched verse by verse (FOUND_ISSUES 120),
// this gives the right verse to 60 of the 65 segments the in-order list had
// wrong and leaves 5 with no English (no verse is quoted under them); of the
// 148 that were right, 147 keep verified English (two now show 3:190 where an
// ambiguous 2:164 yielded, four now show the two verses under their words)
// and one, a paraphrase of 29:65, loses it.
// ---------------------------------------------------------------------------

/** Aligned words further apart than this in the quotation start a new cluster. */
export const CLUSTER_GAP = 3;
/** The fewest aligned words that fit on their own. */
export const MIN_ALIGNED = 3;
/** The least share of the cluster's span that must be aligned words. */
export const MIN_DENSITY = 0.6;
/** The most other words beside a two-word quotation. */
export const PAIR_OTHERS = 4;
/**
 * Of several verses checked together (a range, or the verses detected under
 * one segment), a verse is shown only when at least this many of its words
 * (all of them, for a shorter verse) are in the cluster: FOUND_ISSUES 120.
 * Fewer is a range that reaches the next āyah by a letter or two of a
 * citation, or a model's range wider than the quotation; on the comparison's
 * 181 cards, 26 such verses in 23 segments.
 */
export const MIN_VERSE_WORDS = 2;
/** Vocalisation from which a span reads as a quotation (lib/arabic.ts `vocalisation`). */
export const QUOTATION_VOCALISATION = 0.5;

/** How a quotation fits the verses it is checked against, in their order. */
export interface VerseFit {
  fits: boolean;
  /** Aligned words in the kept cluster. */
  aligned: number;
  /** Aligned words of each verse inside the cluster. */
  perVerse: number[];
  /** Whether the quotation quotes each verse: MIN_VERSE_WORDS of its words in the cluster. */
  quotes: boolean[];
  /**
   * For each verse, the index (into `words`) of its first aligned word in the
   * cluster, or -1: where the quotation passes from one verse to the next.
   */
  firstWordOf: number[];
  /** The quotation's words, and the cluster's first and last word among them. */
  words: MushafWord[];
  first: number;
  last: number;
}

const OPENERS = '(﴿«{[';
const CLOSERS = ')﴾»}]';

/**
 * Whether `text.slice(start, end)` is marked as a quotation: an opening
 * bracket just before or at its start and a closing one at or just after its
 * end (the three characters either side), or vocalised as this kind of
 * edition prints a verse and not its commentary.
 */
export function markedAsQuotation(text: string, start: number, end: number): boolean {
  const head = text.slice(Math.max(0, start - 3), start + 2);
  const tail = text.slice(Math.max(start, end - 2), end + 3);
  if ([...head].some((c) => OPENERS.includes(c)) && [...tail].some((c) => CLOSERS.includes(c))) return true;
  return vocalisation(text.slice(start, end)) >= QUOTATION_VOCALISATION;
}

/** Pairs [quotation word, verse word] of the longest common subsequence. */
function alignment(a: readonly string[], b: readonly string[]): [number, number][] {
  const n = a.length;
  const m = b.length;
  const table: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const pairs: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      pairs.push([i, j]);
      i++;
      j++;
    } else if (table[i + 1][j] >= table[i][j + 1]) i++;
    else j++;
  }
  return pairs;
}

/**
 * How `quoted` (the passage's words under a segment) fits `verses` (the Arabic
 * of each verse a reference names, in order), by the rule above.
 */
export function verseFit(quoted: string, verses: readonly string[]): VerseFit {
  const words = mushafWords(quoted);
  const verseWords = verses.map((verse) => mushafWords(verse).map((word) => word.folded));
  const owner: number[] = [];
  verseWords.forEach((list, index) => list.forEach(() => owner.push(index)));
  const pairs = alignment(
    words.map((word) => word.folded),
    verseWords.flat(),
  );

  let best: [number, number][] = [];
  let current: [number, number][] = [];
  for (const pair of pairs) {
    if (current.length > 0 && pair[0] - current[current.length - 1][0] > CLUSTER_GAP + 1) {
      if (current.length > best.length) best = current;
      current = [];
    }
    current.push(pair);
  }
  if (current.length > best.length) best = current;

  const perVerse = verses.map(() => 0);
  const firstWordOf = verses.map(() => -1);
  for (const [word, verseWord] of best) {
    const verse = owner[verseWord];
    perVerse[verse]++;
    if (firstWordOf[verse] < 0) firstWordOf[verse] = word;
  }
  const aligned = best.length;
  const first = aligned > 0 ? best[0][0] : -1;
  const last = aligned > 0 ? best[aligned - 1][0] : -1;
  const quotes = perVerse.map((count, index) => count > 0 && count >= Math.min(MIN_VERSE_WORDS, verseWords[index].length));
  const result = { aligned, perVerse, quotes, firstWordOf, words, first, last };
  if (aligned === 0) return { ...result, fits: false };

  const span = last - first + 1;
  const total = verseWords.reduce((sum, list) => sum + list.length, 0);
  const enough =
    (aligned >= MIN_ALIGNED && aligned / span >= MIN_DENSITY) ||
    (aligned === 2 && span === 2 && best[1][1] === best[0][1] + 1 && words.length - 2 <= PAIR_OTHERS) ||
    (total <= 2 && aligned === total && span === aligned);
  const marked =
    aligned * 2 >= words.length || markedAsQuotation(quoted, words[first].start, words[last].end);
  return { ...result, fits: enough && marked };
}
