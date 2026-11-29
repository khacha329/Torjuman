import type { HadithChoice, HadithJsonEntry } from '../types';
import { letterFold } from '../lib/arabic';
import { composeEnglish, hadithJsonCollection } from './hadithJson';
import { foldForMatch, type TextCandidate, type TextMatchResult } from './hadithText';

// ---------------------------------------------------------------------------
// The ḥadīth a part may be from, when the search cannot stand behind its
// choice (FOUND_ISSUES 125).
//
// The text search sometimes names a part after a different ḥadīth: measured
// on the owner's Riyāḍ sharḥ, ten of 3,466 choices, among them a whole matn
// block (printed 581, given Jāmiʿ at-Tirmidhī's ḥadīth on the meat of
// sacrifices for the one on visiting graves). Since FOUND_ISSUES 128 that
// other ḥadīth's whole English sat one tap away behind "Show the full ḥadīth".
// No rule was found that makes those choices right without loosening a floor,
// so the choice stays the search's; what changes is what the card offers.
// Where the search is not confident (`TextMatchResult.confident`), the part
// offers the chosen and the other ḥadīth the words may be, and the reader
// picks one to read its published English. The owner's order, 2026-11-29:
// "show the full ḥadīth only when the match is confident; otherwise show the
// candidates' numbers and let me pick, rather than opening one that may be
// wrong."
//
// Everything here is the dataset's: each candidate's name, its Arabic words
// and its English. Nothing comes from a model.
// ---------------------------------------------------------------------------

/** Most candidates a part offers: the chosen and three others. */
export const HADITH_CHOICES_MAX = 4;

/** Words of each candidate's Arabic shown on its button, to tell them apart. */
export const HADITH_CHOICE_WORDS = 6;

/**
 * The ḥadīth a part belongs to, as its note names it: «Riyāḍ aṣ-Ṣāliḥīn 60»
 * where the number may be cited, otherwise «a ḥadīth of Ṣaḥīḥ al-Bukhārī»,
 * as the other notes leave a dataset's own position out. `citable` defaults
 * to the collection's own answer (Riyāḍ and the Forty); a caller holding
 * sunnah.com's number for the ḥadīth passes true.
 *
 * Here since FOUND_ISSUES 125 (it was in enrich.ts, which still exports it),
 * so that the sheet's search and the on-device translator name a candidate
 * as the card path does without importing the card path.
 */
export function hadithNameForPart(
  slug: string,
  number: number | string | undefined,
  citable: boolean = hadithJsonCollection(slug)?.citableNumbers ?? false,
): string {
  const name = hadithJsonCollection(slug)?.displayName ?? slug;
  return citable && number !== undefined && number !== '' ? `${name} ${number}` : `a ḥadīth of ${name}`;
}

/**
 * The `partOf` of a part whose ḥadīth is not known with confidence. Not the
 * chosen's name: that would claim, in every label that names the part (the
 * model-wording label, FOUND_ISSUES 133), what the search could not show.
 */
export const HADITH_UNCERTAIN_NAME = 'a ḥadīth not identified with confidence';

/**
 * The note under such a part. It is stored text, so it is all an older build
 * shows (it knows no candidates): it says the identification is uncertain and
 * names the candidates as the part note names a ḥadīth, without promising a
 * button.
 */
export function hadithUncertainPartNote(names: readonly string[]): string {
  const unique = [...new Set(names)];
  const closest = unique.length === 1 ? `the closest is ${unique[0]}` : `the closest are ${unique.join('; ')}`;
  return `Part of a ḥadīth the search could not identify with confidence; ${closest}. The English of a whole ḥadīth is not shown under part of it.`;
}

/** Above the candidates on the card. */
export const HADITH_CHOICES_PROMPT =
  'The search could not tell which ḥadīth these words are from. Pick one to read its published English.';

/**
 * Under a picked candidate's heading. It says the reader chose it, not the
 * search, and what the English is and is not, as WHOLE_HADITH_FOUND_IN does
 * for a confident part.
 */
export const HADITH_PICKED_SENTENCE =
  'Picked by hand from the candidates the search found; the search did not identify it. This is that ḥadīth’s published English, not a translation of the quoted words alone.';

/**
 * Whose choice a picked candidate is, for its heading: the reader's own on
 * their card; the owner's on a shared chapter, where the pick came with the
 * card; and on a shared chapter a candidate the visitor opened is neither.
 */
export function hadithPickedLabel(whose: 'reader' | 'owner' | 'visitor'): string {
  return whose === 'reader' ? 'your choice' : whose === 'owner' ? 'the owner’s choice' : 'opened by you, not the owner’s choice';
}

/**
 * A few words of an entry's own Arabic, as the dataset prints it, starting
 * where the quotation's match ends there (`from`, an index into
 * `foldForMatch`'s words): where two candidates share an opening, what
 * follows it is what tells them apart. Near the end of the entry, the words
 * ending there instead.
 */
export function choiceWords(arabic: string, from: number, count: number = HADITH_CHOICE_WORDS): string {
  const tokens = arabic.split(/\s+/).filter(Boolean);
  // Each folded word's token: `letterFold` works letter by letter, so folding
  // the tokens one by one gives the same words in the same order.
  const tokenOf: number[] = [];
  tokens.forEach((token, t) => {
    for (const piece of letterFold(token).split(' ')) if (piece) tokenOf.push(t);
  });
  const { source } = foldForMatch(arabic);
  const at = (index: number) => {
    const folded = source[Math.min(Math.max(index, 0), source.length - 1)];
    return folded === undefined ? 0 : (tokenOf[folded] ?? 0);
  };
  let start = source.length === 0 ? 0 : at(from);
  if (from >= source.length || tokens.length - start < 3) start = Math.max(0, at(Math.min(from, source.length) - 1) + 1 - count);
  const slice = tokens.slice(start, start + count);
  return `${start > 0 ? '… ' : ''}${slice.join(' ')}${start + count < tokens.length ? ' …' : ''}`;
}

/** One candidate as the card stores it, or null when it has no English to show. */
export function hadithChoiceFor(
  collection: string,
  entry: HadithJsonEntry,
  matchEnd: number,
): HadithChoice | null {
  const english = composeEnglish(entry);
  if (english.trim() === '') return null;
  const citable = hadithJsonCollection(collection)?.citableNumbers ?? false;
  return {
    name: hadithNameForPart(collection, entry.number),
    ...(citable ? {} : { position: entry.number }),
    words: choiceWords(entry.arabic, matchEnd),
    english,
    source: 'hadith-json',
  };
}

/**
 * The candidates of a text match that is not confident: the chosen first,
 * then `alternatives` in the search's order, each with English, at most
 * HADITH_CHOICES_MAX. `entries` is what `searchHadithText` read.
 */
export function hadithChoicesFor(
  result: Pick<TextMatchResult, 'chosen' | 'alternatives'>,
  entries: ReadonlyMap<string, HadithJsonEntry>,
): HadithChoice[] {
  const out: HadithChoice[] = [];
  const candidates: TextCandidate[] = result.chosen ? [result.chosen, ...result.alternatives] : [];
  for (const candidate of candidates) {
    if (out.length >= HADITH_CHOICES_MAX) break;
    const entry = entries.get(`${candidate.collection}:${candidate.number}`);
    if (!entry) continue;
    const choice = hadithChoiceFor(candidate.collection, entry, candidate.entryEnd);
    if (choice) out.push(choice);
  }
  return out;
}
