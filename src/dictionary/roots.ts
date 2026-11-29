import { normalize } from '../lib/arabic';

// Turning an inflected surface form into candidate roots.
//
// This is a deterministic morphological problem and is solved deterministically:
// no model, no network. A lookup is a hash-map hit, so generating a dozen
// candidates costs nothing and is far safer than committing to one guess. Every
// candidate is looked up and every hit is returned, ranked — the user reads
// Arabic and can judge which entry applies better than any heuristic.

/**
 * Proclitics, longest first.
 *
 * A candidate is generated at *each* strip depth, not only the deepest: وبكتابه
 * needs both بكتابه and كتابه tried, because stripping too eagerly can eat a
 * real radical.
 */
const PROCLITICS = [
  'وبال', 'فبال', 'كال', 'بال', 'وال', 'فال', 'لل', 'ال',
  'وب', 'فب', 'ول', 'فل', 'وس', 'فس',
  'ب', 'ك', 'ل', 'و', 'ف', 'س', 'ا', 'ي', 'ت', 'ن',
];

/** Pronoun suffixes, longest first. */
const ENCLITICS = [
  'كموها', 'هما', 'كما', 'هنا', 'هم', 'هن', 'كم', 'كن', 'نا', 'ها', 'ني',
  'ه', 'ك', 'ي', 'وا',
];

/** Inflectional endings, applied after the pronouns. */
const ENDINGS = ['ونا', 'ينا', 'ون', 'ين', 'ات', 'ان', 'تم', 'تن', 'وا', 'ة', 'ت', 'ا', 'ن', 'ي', 'و'];

/** Letters that can be augments rather than radicals. */
const AUGMENTS = new Set(['س', 'ا', 'ل', 'ت', 'م', 'و', 'ن', 'ي', 'ه', 'ء']);

/**
 * Fold every hamza carrier to bare ء.
 *
 * The index prints roots with ء — "(ء ب ب)", not أ or إ — so a candidate
 * carrying أ would never match. Also folds ة to ه, matching the dictionary's
 * own orthography.
 */
export function foldRoot(input: string): string {
  return input
    .replace(/[أإآئؤٱا]/g, 'ء')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, '');
}

/** Root key as the TOC prints it: "(ء ب ب)" -> "ءبب". */
export function rootKeyFrom(printed: string): string {
  return foldRoot(normalize(printed));
}

function stripOnce(word: string, affixes: string[], from: 'start' | 'end'): string[] {
  const results: string[] = [];
  for (const affix of affixes) {
    if (from === 'start') {
      if (word.length - affix.length >= 3 && word.startsWith(affix)) {
        results.push(word.slice(affix.length));
      }
    } else if (word.length - affix.length >= 3 && word.endsWith(affix)) {
      results.push(word.slice(0, -affix.length));
    }
  }
  return results;
}

/**
 * Every plausible trilateral reduction of a longer stem.
 *
 * Rather than committing to one removal, all combinations that drop augment
 * letters down to three are generated. Lookup is cheap; a wrong commitment is
 * not recoverable.
 */
function trilateralReductions(stem: string): string[] {
  if (stem.length <= 3) return [];
  const out = new Set<string>();

  const recurse = (current: string) => {
    if (current.length === 3) {
      out.add(current);
      return;
    }
    if (current.length < 3) return;
    for (let i = 0; i < current.length; i++) {
      if (!AUGMENTS.has(current[i])) continue;
      recurse(current.slice(0, i) + current.slice(i + 1));
    }
  };

  recurse(stem);
  return [...out];
}

/**
 * Weak radicals, where naive stripping fails.
 *
 * A hollow verb writes its middle radical as alef — قال has root قول, باع has
 * بيع — and a defective verb writes its final radical the same way: دعا has
 * root دعو. After folding, that alef has become ء, so any trilateral candidate
 * carrying ء in second or third position gets both the و and the ي variant.
 */
function weakVariants(candidate: string): string[] {
  if (candidate.length !== 3) return [];
  const out: string[] = [];

  for (const position of [1, 2]) {
    if (candidate[position] !== 'ء') continue;
    for (const radical of ['و', 'ي']) {
      out.push(candidate.slice(0, position) + radical + candidate.slice(position + 1));
    }
  }

  return out;
}

/**
 * The endings a noun of the نيّة shape is written with, as `normalize` leaves
 * them: ة has become ه, ات is its plural, and ت is the same ة opened before a
 * pronoun (نيته، نياتهم reach here as نيت and نيات).
 */
const FEMININE_ENDINGS = ['ات', 'ه', 'ت'];

/**
 * A root wāw that the word writes as a yāʾ, or not at all (FOUND_ISSUES 109).
 *
 * `weakVariants` recovers a weak radical only where the word wrote it as an
 * alef. Two common shapes do not:
 *
 * - نِيّة is from ن و ي. The wāw met the yāʾ and was assimilated into it, and
 *   the doubling that is left is a mark `normalize` removes, so the word is
 *   written ن ي and its ending. A stem that is one letter, a yāʾ and a
 *   feminine or plural ending gets C-و-ي, and C-ي-ي for the roots that really
 *   are doubled (حيّة is under ح ي ي).
 * - سيّد is from س و د and ميّت from م و ت by the same assimilation, into the
 *   yāʾ of their pattern, which is the one written. قيل، ريح، عيد and قيمة are
 *   from ق و ل، ر و ح، ع و د and ق و م: a wāw after a kasra is written yāʾ.
 *   For both, a three-letter stem with yāʾ in the middle gets the hollow wāw
 *   form.
 *
 * The ending is matched here, on the stems `stripOnce` produced, rather than
 * by letting `stripOnce` go below three letters: its floor is what keeps
 * every other rule from working on a two-letter remainder, and it is why
 * «نيات» never became «ني». Only this shape has a use for the two letters.
 * A bare «طيّ» or «حيّ» has no ending to show it is a noun and is not covered:
 * the two-letter words ending in yāʾ are mostly particles. In the owner's
 * main book في، لي، هي، بي، كي، أي and ني are 16,323 of their 16,560
 * occurrences. The ending «ه» does not show a noun either: `normalize` has
 * made ة and the pronoun one letter, so a particle with its pronoun («فيه»)
 * gets candidates as نية does.
 *
 * Measured on that book's 53,846 distinct words against al-Miṣbāḥ's roots:
 * 0.089 candidates added per word, and no word that had a hit in the root
 * index opens on a different entry. 269 words that had none now open on a
 * root from this rule; 125 of them showed entries from the full-text search
 * before, which a hit in the index replaces.
 */
function assimilatedVariants(stem: string): string[] {
  const out: string[] = [];

  for (const ending of FEMININE_ENDINGS) {
    if (stem.length === 2 + ending.length && stem[1] === 'ي' && stem.endsWith(ending)) {
      out.push(`${stem[0]}وي`, `${stem[0]}يي`);
    }
  }
  if (stem.length === 3 && stem[1] === 'ي') out.push(`${stem[0]}و${stem[2]}`);

  return out;
}

export interface RootCandidate {
  root: string;
  /** Lower is a better guess. Hits are returned in this order. */
  rank: number;
  /**
   * True for a root that only the assimilated-wāw rule offers. The lookup
   * reads it to keep such a hit when it cuts a long list (`Dictionary.lookup`).
   */
  assimilated: boolean;
}

/**
 * Ranked candidate roots for a surface form.
 *
 * Ranking is by how much had to be assumed: the bare skeleton first, then
 * affix-stripped forms, then trilateral reductions, then weak-radical guesses,
 * and last a root wāw the word writes as a yāʾ or not at all.
 */
export function rootCandidates(surface: string): RootCandidate[] {
  // Affixes are stripped on the ordinary orthography, and hamza is folded only
  // at the end. Folding first would turn الصلاة into ءلصلءه, and the definite
  // article — now ءل — would no longer match the proclitic list at all.
  const skeleton = normalize(surface).replace(/\s+/g, '');
  if (skeleton.length === 0) return [];

  const ranked = new Map<string, number>();
  const consider = (value: string, rank: number) => {
    const folded = foldRoot(value);
    if (folded.length < 3 || folded.length > 6) return;
    const existing = ranked.get(folded);
    if (existing === undefined || rank < existing) ranked.set(folded, rank);
  };

  consider(skeleton, 0);

  // Affix stripping, generating a candidate at every depth.
  const stems = new Set<string>([skeleton]);
  for (const proclitic of stripOnce(skeleton, PROCLITICS, 'start')) {
    stems.add(proclitic);
    for (const deeper of stripOnce(proclitic, PROCLITICS, 'start')) stems.add(deeper);
  }

  const trimmed = new Set<string>();
  for (const stem of stems) {
    trimmed.add(stem);
    for (const enclitic of stripOnce(stem, ENCLITICS, 'end')) {
      trimmed.add(enclitic);
      for (const ending of stripOnce(enclitic, ENDINGS, 'end')) trimmed.add(ending);
    }
    for (const ending of stripOnce(stem, ENDINGS, 'end')) trimmed.add(ending);
  }

  for (const stem of trimmed) consider(stem, stem === skeleton ? 0 : 1);

  // Trilateral reductions of anything still longer than three letters.
  for (const stem of trimmed) {
    for (const reduced of trilateralReductions(stem)) consider(reduced, 2);
  }

  // Weak radicals are written as a bare alef in the surface form, which folds
  // to ء — so the variants have to be generated from the *folded* candidates.

  // Weak radicals, on everything trilateral found so far.
  for (const [candidate, rank] of [...ranked]) {
    for (const variant of weakVariants(candidate)) consider(variant, rank + 3);
  }

  // An assimilated wāw, below everything above. The rank is taken from the
  // candidates themselves, not written as a number, so that these stay last
  // whatever the rules above come to rank: a candidate that was already there
  // keeps its rank and its place (`consider`), and a new one can only add a
  // hit after the hits a word had.
  let last = 0;
  for (const rank of ranked.values()) last = Math.max(last, rank);
  for (const stem of trimmed) {
    for (const variant of assimilatedVariants(stem)) consider(variant, last + 1);
  }

  return [...ranked]
    .map(([root, rank]) => ({ root, rank, assimilated: rank > last }))
    .sort((a, b) => a.rank - b.rank || a.root.length - b.root.length);
}

/** True when a selection is a single word, which is all this feature handles. */
export function isSingleWord(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.length > 0 && trimmed.length <= 40 && !/\s/.test(trimmed);
}
