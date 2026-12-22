import { letterFold } from '../lib/arabic';
import type { SkippedPassage, TranslatedSegment } from '../types';

// Did the model actually translate the whole passage?
//
// ---------------------------------------------------------------------------
// The failure this exists to catch
//
// Truncation — the model running out of output budget — is already handled:
// both providers see `stop_reason: max_tokens`, retry once with a larger
// budget (Gemini double, Claude its model's ceiling), and then raise a
// `truncated` error the reader can see. That path is loud and it works.
//
// The quiet failure is different and was unhandled. On a long selection the
// model can return a perfectly well-formed answer that simply stops early —
// eight segments for a passage that needed twenty, `stop_reason: end_turn`, no
// error anywhere. `coerceSegments` accepts whatever comes back, nothing
// compares it to the source, and the card renders a translation that looks
// complete and silently omits half the passage.
//
// For a tool used to prepare lessons that is the worst possible shape of bug:
// no symptom, and the missing half is invisible precisely because it is
// missing. So the returned Arabic is measured against the Arabic that was sent.
//
// ---------------------------------------------------------------------------
// Three measures, because they fail differently
//
//   ratio       how much of the passage came back at all. Catches a model that
//               summarised, skipped, or dropped segments in the middle.
//   reachedEnd  whether the passage's final words are present. Catches the
//               commonest case — output that stopped early — which a ratio
//               alone can miss when the model padded what it did return.
//   skipped     the longest stretch of the passage that is nowhere in the
//               answer. Catches a paragraph left out of the middle of a long
//               passage, which the ratio lets through because a share of a
//               long passage is a lot of words (FOUND_ISSUES 246: 45 words
//               gone, and 88% had come back).
//
// All are computed on letters alone: the segments echo the Arabic back and an
// editor's punctuation is not a difference in coverage. (A Gemini segment no
// longer echoes it: the app fills it in from the pieces the segment names,
// translation/sourceUnits.ts, so there a piece the reply skipped is what
// shows as missing.)
// ---------------------------------------------------------------------------

export interface Coverage {
  sourceWords: number;
  translatedWords: number;
  /** Fraction of the source's words present in the returned Arabic. */
  ratio: number;
  /** Whether the passage's closing words came back. */
  reachedEnd: boolean;
  /** The longest stretch that did not come back, when it is long enough to report. */
  skipped?: SkippedPassage;
}

/**
 * Words from the end of the source that must appear for `reachedEnd`.
 *
 * Four, matching the shingle length used elsewhere: long enough not to occur by
 * chance in an unrelated sentence, short enough that a single reworded closing
 * word does not read as a truncation.
 */
const TAIL_WORDS = 4;

/**
 * Below this share of the passage, a translation is reported as incomplete.
 *
 * Not 1.0. The model legitimately merges and splits segments, and the echoed
 * Arabic is not required to be a character-for-character copy of the source —
 * so a small shortfall is normal. A fifth of the passage missing is not.
 */
export const MIN_COVERAGE = 0.8;

/**
 * Words in a row that must be missing before they are reported as skipped.
 *
 * Measured on 404 Haiku 5.5 cards (2026-12-22): at 15 the one that had lost a
 * paragraph is reported (45 words) and no other is. The next longest, 13, had
 * its English whole and only the Arabic beside it cut short.
 */
export const MIN_SKIPPED_WORDS = 15;

/**
 * Matched words that may stand inside one hole without ending it.
 *
 * When the answer also differs somewhere after the hole (one word the model
 * corrected is enough), the alignment is free to place the next paragraph's
 * first «قال» or «من» on the same word inside the skipped one, and would cut
 * the hole there.
 */
const STRAY_WORDS = 2;

/** How many of the skipped stretch's first words are kept, to find it by. */
const OPENING_WORDS = 6;

/**
 * The largest comparison made, in source words times returned words. About
 * 6,000 words each way, far beyond a selection: past it the stretch is not
 * looked for, and the other two measures stand alone.
 */
const MAX_CELLS = 40_000_000;

/**
 * The longest run of the source's words that is not in the answer.
 *
 * The two texts are aligned word by word (their longest common subsequence),
 * so that a word counts as come back only in its place. Looking each phrase up
 * anywhere in the answer would not do: a formula like «صلى الله عليه وسلم»
 * stands in every paragraph, and would cut the hole a skipped one leaves into
 * pieces too short to notice.
 */
function longestSkipped(sourceText: string, returned: string[]): SkippedPassage | undefined {
  // The words as printed, each folded on its own, so that what is shown to the
  // reader is the book's spelling. Punctuation standing alone folds to nothing.
  const printed: string[] = [];
  const source: string[] = [];
  for (const word of sourceText.split(/\s+/)) {
    for (const folded of letterFold(word).split(' ')) {
      if (!folded) continue;
      printed.push(word);
      source.push(folded);
    }
  }

  // A whole answer is nearly all common beginning and common end.
  let start = 0;
  while (start < source.length && start < returned.length && source[start] === returned[start]) start += 1;
  let end = 0;
  while (
    end < source.length - start &&
    end < returned.length - start &&
    source[source.length - 1 - end] === returned[returned.length - 1 - end]
  ) end += 1;

  const rows = source.length - start - end;
  const columns = returned.length - start - end;
  if (rows < MIN_SKIPPED_WORDS || rows * columns > MAX_CELLS) return undefined;

  // steps[i, j]: 1 the two words are the same, 2 the source's word is left
  // out, 3 the answer's word is extra. Filled from the end, read from the start.
  const width = columns + 1;
  const steps = new Uint8Array((rows + 1) * width);
  let below = new Uint32Array(width);
  let here = new Uint32Array(width);
  for (let i = rows - 1; i >= 0; i -= 1) {
    here[columns] = 0;
    steps[i * width + columns] = 2;
    for (let j = columns - 1; j >= 0; j -= 1) {
      if (source[start + i] === returned[start + j]) {
        here[j] = below[j + 1] + 1;
        steps[i * width + j] = 1;
      } else if (below[j] >= here[j + 1]) {
        here[j] = below[j];
        steps[i * width + j] = 2;
      } else {
        here[j] = here[j + 1];
        steps[i * width + j] = 3;
      }
    }
    [below, here] = [here, below];
  }

  // The holes: stretches of the source, each with the answer's words that stand
  // over against it (changed words, and the stray ones above).
  interface Hole { from: number; to: number; answerFrom: number; answerTo: number }
  const holes: Hole[] = [];
  let i = 0;
  let j = 0;
  let matched = 0;
  const lose = (words: number, extra: number) => {
    const last = holes[holes.length - 1];
    if (last && matched <= STRAY_WORDS) {
      last.to = i + words;
      last.answerTo = j + extra;
    } else {
      holes.push({ from: i, to: i + words, answerFrom: j, answerTo: j + extra });
    }
    matched = 0;
    i += words;
    j += extra;
  };
  while (i < rows || j < columns) {
    const step = i < rows ? steps[i * width + j] : 3;
    if (step === 1) {
      matched += 1;
      i += 1;
      j += 1;
    } else if (step === 2) {
      lose(1, 0);
    } else {
      lose(0, 1);
    }
  }
  // What is gone is what the answer has fewer words for: a word written
  // another way has its counterpart, and is not missing.
  const lost = (hole: Hole) => hole.to - hole.from - (hole.answerTo - hole.answerFrom);

  // A stretch whose words stand elsewhere in the answer is not lost: it was
  // moved, or the digitised book prints it twice and the card gives it once,
  // which is common with verses. Half its phrases must be there, so that the
  // formulas in a paragraph do not vouch for the rest of it.
  const answer = ` ${returned.join(' ')} `;
  const standsElsewhere = (hole: Hole) => {
    const phrases = hole.to - hole.from - 2;
    let found = 0;
    for (let k = 0; k < phrases; k += 1) {
      const at = start + hole.from + k;
      if (answer.includes(` ${source.slice(at, at + 3).join(' ')} `)) found += 1;
    }
    return found * 2 >= phrases;
  };

  let longest: Hole | undefined;
  for (const hole of holes) {
    if (lost(hole) < MIN_SKIPPED_WORDS || (longest && lost(hole) <= lost(longest)) || standsElsewhere(hole)) continue;
    longest = hole;
  }
  if (!longest) return undefined;
  const at = start + longest.from;
  return { words: lost(longest), opening: printed.slice(at, at + OPENING_WORDS).join(' ') };
}

export function coverageOf(
  sourceText: string,
  segments: Pick<TranslatedSegment, 'arabic'>[],
): Coverage {
  const source = letterFold(sourceText).split(' ').filter(Boolean);
  const returned = letterFold(segments.map((segment) => segment.arabic).join(' '));
  const returnedWords = returned.split(' ').filter(Boolean);

  if (source.length === 0) {
    return { sourceWords: 0, translatedWords: returnedWords.length, ratio: 1, reachedEnd: true };
  }

  // Counted as a multiset so a word repeated in the source has to come back as
  // often as it was sent, rather than one occurrence vouching for all of them.
  const budget = new Map<string, number>();
  for (const word of returnedWords) budget.set(word, (budget.get(word) ?? 0) + 1);

  let found = 0;
  for (const word of source) {
    const left = budget.get(word) ?? 0;
    if (left > 0) {
      budget.set(word, left - 1);
      found += 1;
    }
  }

  const tail = source.slice(-Math.min(TAIL_WORDS, source.length)).join(' ');
  const skipped = longestSkipped(sourceText, returnedWords);

  return {
    sourceWords: source.length,
    translatedWords: returnedWords.length,
    ratio: found / source.length,
    reachedEnd: returned.includes(tail),
    ...(skipped ? { skipped } : {}),
  };
}

/** Whether this coverage should be reported to the reader as incomplete. */
export function isIncomplete(coverage: Coverage): boolean {
  return coverage.ratio < MIN_COVERAGE || !coverage.reachedEnd || coverage.skipped !== undefined;
}
