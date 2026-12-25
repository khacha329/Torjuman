import type { HadithJsonEntry } from '../types';
import { composeEnglish } from './hadithJson';
import { localEnglish, type LocalHadithAnswer, type TextLookup } from './HadithSource';
import { foldForMatch, isNarrativeFormula, sameFamily } from './hadithText';

// The ḥadīth quoted in a shared matn and sharḥ, answered before the link was
// made (docs/plans/share-matn-sharh.md, PR 6).
//
// A ḥadīth is named by comparing it with whole collections. A student has
// none, and against a selection of them a wrong ḥadīth would look certain, for
// want of its rivals. So the owner's tablet asks its own collections about
// every quotation in the two books, and the file carries what it answered. The
// student's app compares words with words and searches nothing.

/** An entry of a collection, by its place in the owner's import. */
export interface SealedMatch {
  collection: string;
  number: number;
  /** The quotation is only part of that ḥadīth: its English is not the quotation's. */
  part: boolean;
}

export interface SealedQuotation {
  /** `sealedWords` of the quotation. */
  words: string;
  match: SealedMatch;
  /**
   * What the same words are found to be when the translation cites a
   * collection, which is then searched first: by collection, and only where it
   * is not `match`. Null where nothing is then identified.
   */
  cited?: Record<string, SealedMatch | null>;
}

/** One book's. */
export interface SealedHadith {
  /** Each matched entry once, whole: its English, and the Arabic an excerpt is checked against. */
  entries: { collection: string; entry: HadithJsonEntry }[];
  quotations: SealedQuotation[];
  /** `sealedWords` of the quotations that were looked for and not identified: never guessed from a longer or shorter one. */
  unsure: string[];
  /** What the sheet of each ḥadīth marked in the book says, by the mark's id. */
  marks: Record<string, SealedMark>;
}

export interface SealedMark {
  match?: Pick<SealedMatch, 'collection' | 'number'>;
  text?: TextLookup;
}

export interface FoundHadith {
  collection: string;
  entry: HadithJsonEntry;
  part: boolean;
}

/** `cited`: the collections the translation names for the quotation. */
export type SealedHadithLookup = (arabic: string, cited: readonly string[]) => FoundHadith | null;

/**
 * A quotation as the answers are kept under: its words as the matcher reads
 * them, without «قال رسول الله» and the like at either end, which a model may
 * or may not take into the quotation.
 */
export function sealedWords(arabic: string): string {
  const { words } = foldForMatch(arabic);
  let from = 0;
  let to = words.length;
  while (from < to && isNarrativeFormula(words, from)) from++;
  while (to > from && isNarrativeFormula(words, to - 1)) to--;
  return words.slice(from, to).join(' ');
}

const count = (words: string) => words.split(' ').length;

export function sealedEntries({ entries }: SealedHadith): (match: Pick<SealedMatch, 'collection' | 'number'>) => HadithJsonEntry | undefined {
  const byPlace = new Map(entries.map(({ collection, entry }) => [`${collection}:${entry.number}`, entry]));
  return ({ collection, number }) => byPlace.get(`${collection}:${number}`);
}

export function sealedHadithLookup(sealed: SealedHadith): SealedHadithLookup {
  const entryOf = sealedEntries(sealed);
  const unsure = new Set(sealed.unsure);
  const byWords = new Map(sealed.quotations.map((quotation) => [quotation.words, quotation]));

  const matchOf = ({ match, cited: when = {} }: SealedQuotation, cited: readonly string[]): FoundHadith | null => {
    const matches = cited.length === 0 ? [match] : cited.map((collection) => (collection in when ? when[collection] : match));
    const found = matches.map((one) => {
      const entry = one && entryOf(one);
      return one && entry ? { collection: one.collection, entry, part: one.part } : null;
    });
    const [first, ...others] = found;
    // Two collections cited, and their answers two ḥadīth: neither is certain.
    const agreed = first && others.every((other) => other && (other.entry === first.entry || sameFamily(first.entry.arabic, other.entry.arabic)));
    return agreed ? first : null;
  };

  return (arabic, cited) => {
    const words = sealedWords(arabic);
    const exact = byWords.get(words);
    if (exact) return matchOf(exact, cited);
    if (unsure.has(words)) return null;
    // The words may as well be cut from one that nothing is known of.
    if (sealed.unsure.some((other) => fits(other, words))) return null;
    return near(sealed.quotations, words, (quotation) => {
      const found = matchOf(quotation, cited);
      const uncited = matchOf(quotation, []);
      // A citation that makes the words another ḥadīth, on words that are not
      // quite the ones asked about, is one guess on another.
      return found && uncited && sameFamily(found.entry.arabic, uncited.entry.arabic) ? found : null;
    });
  };
}

/** Fewest words two quotations must share for one to be taken for the other's. */
const NEAR_WORDS = 5;

function fits(a: string, b: string): boolean {
  const [longer, shorter] = count(a) > count(b) ? [a, b] : [b, a];
  return count(shorter) >= NEAR_WORDS && count(shorter) * 4 > count(longer) * 3 && ` ${longer} `.includes(` ${shorter} `);
}

/**
 * A quotation cut a little longer or shorter than the book's marks cut it: a
 * narrator before it, or its first word left out. More than three quarters of
 * the longer must be the shorter, and every quotation that fits must be of one
 * ḥadīth. Measured on the two real pairs (`npm run measure:share-hadith`):
 * at a half, a longer stretch that also held the words of the narration before
 * it was given the wrong one of the two.
 */
function near(
  quotations: readonly SealedQuotation[],
  words: string,
  matchOf: (quotation: SealedQuotation) => FoundHadith | null,
): FoundHadith | null {
  const length = count(words);
  const found = quotations.filter((quotation) => fits(quotation.words, words)).map((quotation) => {
    const match = matchOf(quotation);
    // Fewer words than a part, or than the whole, are a part.
    return match && { ...match, part: match.part || count(quotation.words) > length };
  });
  const [first, ...others] = found;
  return first && others.every((other) => other && sameFamily(first.entry.arabic, other.entry.arabic)) ? first : null;
}

/** What the ḥadīth sheet says of a mark (`localHadith`'s answer), from the link. */
export function sealedAnswer(sealed: SealedHadith | undefined, markId: string): LocalHadithAnswer {
  const mark = sealed?.marks[markId];
  const entry = sealed && mark?.match && sealedEntries(sealed)(mark.match);
  return { local: entry ? localEnglish(mark!.match!.collection, entry, composeEnglish(entry)) : null, text: mark?.text };
}
