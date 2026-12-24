import type { Block } from '../types';
import { matnFold } from './sharh';

// Lining up the matn a sharḥ prints with the matn itself, and placing the
// sharḥ's explanations by it (docs/plans/matn-sharh.md).
//
// The second half of the matcher. The first half reads one page layout and
// says which words of the sharḥ are matn and where each explanation starts
// (`SharhReading`; matnSharh.ts reads numbered notes under a dividing line).
// Nothing here knows what a page looks like: no divider, no number, no marker.
//
// The two books hold the same text in the same order, so all the printed matn
// is aligned against the whole matn, word by word: once, with gaps that cost
// little to extend, because a sharḥ leaves out whole passages and its headings
// are not the matn's.
//
// An explanation is `confident` only when the words around its place were
// aligned, or when it opens by quoting the matn at its place in the order, and
// the reading had no doubt of its own. Everything else is `unsure`: a wrong
// place shown as certain costs the reader more than a question does.
//
// The numbers below (gap costs, evidence) were set on one pair of books and
// then met the owner's marks on a second, unseen pair without a change.
// Changing one means measuring both pairs again: `npm run measure:matn-sharh`.

export type SourceBlock = Pick<Block, 'id' | 'pageId' | 'type' | 'text'>;

/** A word of the matn as the sharḥ prints it, folded by `matnFold`. */
export interface PrintedWord {
  word: string;
  block: SourceBlock;
  /** 1, or less where the words may be a quotation and not the matn. */
  weight: number;
}

/** Where an explanation starts, and which printed matn it is about. */
export interface Explanation {
  /** The sharḥ's block it opens with. */
  block: SourceBlock;
  /** How many printed words come before the end of the words it explains. Null when the page does not say. */
  at: number | null;
  /** Its own first words, without what the layout puts before them. */
  opening: string;
  /** The layout itself leaves a doubt: never `confident`. */
  doubtful: boolean;
  /**
   * It looks like something else (a reference, a page's own footnote), and is
   * an explanation only if its place turns out to be matn. Otherwise dropped.
   */
  onlyIfPlaced: boolean;
}

/** What a layout's reader finds in a sharḥ, both lists in printed order. */
export interface SharhReading {
  printed: PrintedWord[];
  explanations: Explanation[];
}

/** A word of the matn: its paragraph, and its place in `matnFold(text)`. */
export interface MatnPlace {
  blockId: string;
  word: number;
}

export interface MatchedNote {
  /** The sharḥ's block the note opens with. */
  blockId: string;
  certainty: 'confident' | 'unsure';
  /**
   * What placed it: the printed `matn` it stands to; the `words` it opens
   * with; or nothing but the notes either side of it (`between`).
   */
  by: 'matn' | 'words' | 'between';
  /** The last matn word it explains. Null when only `range` is known. */
  place: MatnPlace | null;
  /** For a `between` note: the words its neighbours leave it, ends included. */
  range: { from: MatnPlace; to: MatnPlace } | null;
}

export interface MatchedParagraph {
  /** The matn's block. */
  blockId: string;
  /**
   * `noted`: a confident note. `unsure`: only unsure ones. `printed`: the
   * sharḥ prints it with no note. `absent`: the sharḥ does not print it.
   */
  status: 'noted' | 'unsure' | 'printed' | 'absent';
}

export type MatnSharhResult =
  | { kind: 'matched'; notes: MatchedNote[]; paragraphs: MatchedParagraph[] }
  /** The match would need more than `MAX_CELLS`. */
  | { kind: 'too-long'; cells: number }
  /** No matn with explanations was found in the sharḥ, or the matn has no words. */
  | { kind: 'unsupported-layout' };

/**
 * The alignment keeps one byte for each pair of words, so this is also most of
 * the memory it can take: 100 MB. The largest measured pair is 28 million.
 */
export const MAX_CELLS = 100_000_000;

export const wordsOf = (text: string) => matnFold(text).split(' ').filter(Boolean);

// ---------------------------------------------------------------------------
// The alignment
// ---------------------------------------------------------------------------

/** A folded word, with the و or ف that may be joined to it taken off. */
interface Word {
  text: string;
  bare: string;
}
const wordFor = (text: string): Word => ({ text, bare: text.replace(/^[وف]/, '') });

/** 2 the same word, 1.5 but for a joined و or ف, 1 but for one letter, -1.5 another word. */
function likeness(a: Word, b: Word): number {
  if (a.text === b.text) return 2;
  if (a.bare === b.bare && a.bare.length > 1) return 1.5;
  const [x, y] = [a.text, b.text];
  const shorter = Math.min(x.length, y.length);
  const longer = Math.max(x.length, y.length);
  if (shorter < 4 || longer - shorter > 1) return -1.5;
  let head = 0;
  while (head < shorter && x[head] === y[head]) head++;
  let tail = 0;
  while (tail < shorter - head && x[x.length - 1 - tail] === y[y.length - 1 - tail]) tail++;
  return longer - head - tail <= 1 ? 1 : -1.5;
}

const GAP_OPEN = 2.2;
/** Between two printed paragraphs a gap is ordinary: the sharḥ skipped something. */
const GAP_OPEN_AT_PARAGRAPH = 0.5;
const GAP_EXTEND = 0.03;

// What the trace keeps for each pair of words: the step that reached it, and
// whether a gap that is open there was open already.
const PAIR = 1;
const SKIP_PRINTED = 2;
const SKIP_MATN = 3;
const PRINTED_GAP_CONTINUES = 4;
const MATN_GAP_CONTINUES = 8;

/**
 * One alignment of the whole of both, free to start anywhere in either, with
 * affine gaps (Gotoh): for each printed word, the matn
 * word it is, or null. Only one row of scores is kept; the trace is what takes
 * the memory.
 */
function align(printed: readonly PrintedWord[], matn: string[]): (number | null)[] {
  const width = matn.length + 1;
  // A matn has far fewer different words than words, so a row compares its
  // printed word with each different one once.
  const vocabulary = new Map<string, number>();
  const matnWord = Int32Array.from(matn, (word) => {
    const known = vocabulary.get(word);
    if (known !== undefined) return known;
    vocabulary.set(word, vocabulary.size);
    return vocabulary.size - 1;
  });
  const different = [...vocabulary.keys()].map(wordFor);
  const rowLikeness = new Float32Array(different.length);

  const best = new Float32Array(width);
  const printedGap = new Float32Array(width).fill(-1e9);
  const trace = new Uint8Array((printed.length + 1) * width);
  for (let i = 1; i <= printed.length; i++) {
    const { word, weight, block } = printed[i - 1];
    const open = i < 2 || block !== printed[i - 2].block ? GAP_OPEN_AT_PARAGRAPH : GAP_OPEN;
    const current = wordFor(word);
    for (let w = 0; w < different.length; w++) {
      const like = likeness(current, different[w]);
      rowLikeness[w] = like > 0 ? like * weight : like;
    }
    let diagonal = best[0];
    let matnGap = -1e9;
    for (let j = 1; j < width; j++) {
      const above = best[j];
      const printedContinues = printedGap[j] - GAP_EXTEND >= above - open;
      const skipPrinted = Math.max(printedGap[j] - GAP_EXTEND, above - open);
      printedGap[j] = skipPrinted;
      const matnContinues = matnGap - GAP_EXTEND >= best[j - 1] - GAP_OPEN;
      matnGap = Math.max(matnGap - GAP_EXTEND, best[j - 1] - GAP_OPEN);
      let score = diagonal + rowLikeness[matnWord[j - 1]];
      let step = PAIR;
      if (skipPrinted > score) {
        score = skipPrinted;
        step = SKIP_PRINTED;
      }
      if (matnGap > score) {
        score = matnGap;
        step = SKIP_MATN;
      }
      diagonal = above;
      best[j] = score;
      trace[i * width + j] =
        step | (printedContinues ? PRINTED_GAP_CONTINUES : 0) | (matnContinues ? MATN_GAP_CONTINUES : 0);
    }
  }

  const aligned: (number | null)[] = printed.map(() => null);
  let i = printed.length;
  let j = matn.length;
  let gap = 0;
  while (i > 0 && j > 0) {
    const cell = trace[i * width + j];
    const step = gap || cell & 3;
    if (step === PAIR) {
      // Two unlike words can still be the cheapest step; they are not a match.
      if (likeness(wordFor(printed[i - 1].word), wordFor(matn[j - 1])) > 0) aligned[i - 1] = j - 1;
      i--;
      j--;
      gap = 0;
    } else if (step === SKIP_PRINTED) {
      gap = cell & PRINTED_GAP_CONTINUES ? SKIP_PRINTED : 0;
      i--;
    } else {
      gap = cell & MATN_GAP_CONTINUES ? SKIP_MATN : 0;
      j--;
    }
  }
  return aligned;
}

// ---------------------------------------------------------------------------
// Placing the explanations
// ---------------------------------------------------------------------------

/** Under this a place in the printed matn says nothing; from `SURE_EVIDENCE` it can be certain. */
const SOME_EVIDENCE = 1.5;
const SURE_EVIDENCE = 2.5;

/** The last matn word before a place in the printed matn. Evidence: 1 for each aligned word of the 5 before it, ½ of the 4 after. */
function placeAt(at: number, aligned: (number | null)[]): { matn: number; evidence: number } | null {
  let matn: number | null = null;
  let evidence = 0;
  for (let i = at - 1; i >= Math.max(0, at - 5); i--) {
    if (aligned[i] === null) continue;
    evidence += 1;
    matn ??= aligned[i];
  }
  for (let i = at; i < Math.min(aligned.length, at + 4); i++) {
    if (aligned[i] !== null) evidence += 0.5;
  }
  return matn !== null && evidence >= SOME_EVIDENCE ? { matn, evidence } : null;
}

/** The longest run of an explanation's first words between two places of the matn. */
function findOpeningWords(text: string, matn: Word[], from: number, to: number) {
  const opening = wordsOf(text).slice(0, 14).map(wordFor);
  let found = { length: 0, end: 0, start: 0 };
  for (let at = from; at <= to; at++) {
    for (let start = 0; start < opening.length; start++) {
      let length = 0;
      while (start + length < opening.length && at + length <= to && likeness(opening[start + length], matn[at + length]) > 0) {
        length++;
      }
      if (length > found.length) found = { length, end: at + length - 1, start };
    }
  }
  return found.length >= 2 && found.start <= 3 ? found : null;
}

/**
 * Finds, for every explanation, the matn words it is about, and for every
 * paragraph of the matn, whether it has one. `matnBlocks` come in book order.
 * It runs to the end in one go, and its time grows with the cells: see the
 * size limit above.
 */
export function placeExplanations(matnBlocks: readonly SourceBlock[], { printed, explanations }: SharhReading): MatnSharhResult {
  const paragraphs = matnBlocks.filter((block) => block.type !== 'footnote');
  const matn: string[] = [];
  const places: MatnPlace[] = [];
  for (const { id, text } of paragraphs) {
    wordsOf(text).forEach((word, index) => {
      matn.push(word);
      places.push({ blockId: id, word: index });
    });
  }
  if (!matn.length || !printed.length || !explanations.length) return { kind: 'unsupported-layout' };
  const cells = matn.length * printed.length;
  if (cells > MAX_CELLS) return { kind: 'too-long', cells };

  const aligned = align(printed, matn);
  const words = matn.map(wordFor);
  const kept = explanations
    .map((explanation) => ({ ...explanation, own: explanation.at === null ? null : placeAt(explanation.at, aligned) }))
    .filter(({ own, onlyIfPlaced }) => own !== null || !onlyIfPlaced);

  const confident = new Set<string>();
  const unsure = new Set<string>();
  // The last matn word an explanation was placed at, so far.
  let from = 0;
  const notes = kept.map(({ block, opening, doubtful, own }, i): MatchedNote => {
    const placedAs = (by: 'matn' | 'words', word: number, sure: boolean): MatchedNote => {
      from = word;
      (sure ? confident : unsure).add(places[word].blockId);
      return { blockId: block.id, certainty: sure ? 'confident' : 'unsure', by, place: places[word], range: null };
    };
    if (own) return placedAs('matn', own.matn, own.evidence >= SURE_EVIDENCE && !doubtful);
    // It stands between the explanations either side of it.
    const to = kept.slice(i + 1).find((later) => later.own !== null)?.own?.matn ?? matn.length - 1;
    const quoted = findOpeningWords(opening, words, from, to);
    if (quoted) return placedAs('words', quoted.end, quoted.start === 0 && !doubtful);
    for (let word = from + 1; word <= to; word++) unsure.add(places[word].blockId);
    return { blockId: block.id, certainty: 'unsure', by: 'between', place: null, range: { from: places[from], to: places[to] } };
  });

  const found = new Set(aligned);
  let start = 0;
  const statuses = paragraphs.map(({ id }): MatchedParagraph => {
    let end = start;
    let printedHere = 0;
    for (; end < places.length && places[end].blockId === id; end++) if (found.has(end)) printedHere++;
    const length = end - start;
    start = end;
    if (confident.has(id)) return { blockId: id, status: 'noted' };
    if (unsure.has(id)) return { blockId: id, status: 'unsure' };
    return { blockId: id, status: length > 0 && printedHere / length >= 0.5 ? 'printed' : 'absent' };
  });
  return { kind: 'matched', notes, paragraphs: statuses };
}
