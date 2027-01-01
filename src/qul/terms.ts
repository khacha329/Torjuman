import { DISPLAY_MARK_CLASS, normalize } from '../lib/arabic';
import type { TermCard } from '../types';

// Which technical term a selected word is (docs/plans/terms.md).
//
// By a hand-made list of Arabic spellings, with no model and no network. The
// spellings are of two levels, because a test on four books showed that words
// with an everyday meaning («ثابت», «الخاص») are the term too seldom for the
// card to open first. Nothing here marks a text or offers a term by itself:
// naming a paragraph's terms was tested as well, and failed.

export type TermLevel = 'clear' | 'everyday';

export interface TermHit {
  key: string;
  level: TermLevel;
  /** Offsets into the text given, whole words, prefix and vowels included. */
  start: number;
  end: number;
}

interface Spelling {
  key: string;
  words: string[];
}

/** Spellings by their first word, the longest first. */
type SpellingIndex = Map<string, Spelling[]>;

export interface TermIndex {
  clear: SpellingIndex;
  everyday: SpellingIndex;
  unless: Map<string, Set<string>>;
}

function indexOf(cards: readonly TermCard[], level: TermLevel): SpellingIndex {
  const index: SpellingIndex = new Map();
  for (const { key, spellings } of cards) {
    for (const spelling of spellings[level]) {
      const words = normalize(spelling).split(' ');
      index.set(words[0], [...(index.get(words[0]) ?? []), { key, words }]);
    }
  }
  for (const list of index.values()) list.sort((a, b) => b.words.length - a.words.length);
  return index;
}

export function buildTermIndex(cards: readonly TermCard[]): TermIndex {
  return {
    clear: indexOf(cards, 'clear'),
    everyday: indexOf(cards, 'everyday'),
    unless: new Map(cards.flatMap(({ key, spellings }) => (spellings.unless ? [[key, new Set(spellings.unless.map(normalize))] as const] : []))),
  };
}

interface Word {
  text: string;
  start: number;
  end: number;
}

const WORD = new RegExp(`[ء-يٱ${DISPLAY_MARK_CLASS}]+`, 'g');

const wordsOf = (text: string): Word[] =>
  [...text.matchAll(WORD)]
    .map((match) => ({ text: normalize(match[0]), start: match.index, end: match.index + match[0].length }))
    .filter((word) => word.text !== '');

/**
 * The word as written, then without what is joined to its front: و or ف, then
 * ب, ك or ل, with «لل» read as «ال». A prefix comes off only when four letters
 * are left, or «فعله» would be read as «علة».
 */
function withoutPrefixes(word: string): string[] {
  const forms = [word];
  const rests = /^[وف]/.test(word) ? [word, word.slice(1)] : [word];
  for (const rest of rests) {
    if (rest.length >= 4) forms.push(rest);
    if (/^[بكل]/.test(rest) && rest.length >= 5) forms.push(rest.slice(1));
    if (rest.startsWith('لل') && rest.length >= 5) forms.push(`ال${rest.slice(2)}`);
  }
  return forms;
}

/** The longest spelling at each word, left to right, none overlapping. */
function find(words: Word[], index: SpellingIndex, level: TermLevel): TermHit[] {
  const hits: TermHit[] = [];
  for (let at = 0; at < words.length; ) {
    let best: Spelling | null = null;
    for (const first of withoutPrefixes(words[at].text)) {
      for (const spelling of index.get(first) ?? []) {
        if (best && best.words.length >= spelling.words.length) break;
        if (spelling.words.every((word, offset) => offset === 0 || words[at + offset]?.text === word)) best = spelling;
      }
    }
    if (best) hits.push({ key: best.key, level, start: words[at].start, end: words[at + best.words.length - 1].end });
    at += best?.words.length ?? 1;
  }
  return hits;
}

/** Every term in a paragraph's display text, in its order. */
export function termsIn(text: string, index: TermIndex): TermHit[] {
  const words = wordsOf(text);
  const clear = find(words, index.clear, 'clear').map((hit): TermHit => {
    const unless = index.unless.get(hit.key);
    return unless && words.some((word) => withoutPrefixes(word.text).some((form) => unless.has(form))) ? { ...hit, level: 'everyday' } : hit;
  });
  const everyday = find(words, index.everyday, 'everyday').filter(
    (hit) => !clear.some((other) => hit.start < other.end && hit.end > other.start),
  );
  return [...clear, ...everyday].sort((a, b) => a.start - b.start);
}

/** A longer selection is a passage, not a term to look up. */
const MOST_WORDS = 5;

/**
 * The terms a selection in a paragraph asks about, the clear ones first. One
 * word of a phrase is enough («الوضعية» in «القوانين الوضعية»), so the
 * paragraph is read and not the selected words alone.
 */
export function termsOfSelection(text: string, start: number, end: number, index: TermIndex): TermHit[] {
  const selected = wordsOf(text).filter((word) => word.start < end && word.end > start);
  if (selected.length === 0 || selected.length > MOST_WORDS) return [];
  const hits = termsIn(text, index).filter((hit) => hit.start < end && hit.end > start);
  const seen = new Set<string>();
  return [...hits.filter((hit) => hit.level === 'clear'), ...hits.filter((hit) => hit.level === 'everyday')].filter(
    (hit) => !seen.has(hit.key) && seen.add(hit.key),
  );
}
