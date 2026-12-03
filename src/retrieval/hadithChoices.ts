import type { HadithChoice, HadithConfirmation, HadithJsonEntry, TranslatedSegment } from '../types';
import { letterFold } from '../lib/arabic';
import {
  BOOK_NUMBER,
  composeEnglish,
  fromSunnahDump,
  HADITH_JSON_COLLECTIONS,
  hadithCitation,
  hadithJsonCollection,
  numbersCitable,
  type HadithJsonCollection,
} from './hadithJson';
import { stripApparatus } from './sharh';
import { foldForMatch, foldForMatchBefore186, type TextCandidate, type TextMatchResult } from './hadithText';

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
 * to the collection's own answer with no import (`numbersCitable`: Riyāḍ and
 * the Forty); a caller holding the entry passes `entryCitable`'s, and one
 * holding sunnah.com's number for the ḥadīth passes true.
 *
 * Here since FOUND_ISSUES 125 (it was in enrich.ts, which still exports it),
 * so that the sheet's search and the on-device translator name a candidate
 * as the card path does without importing the card path.
 */
export function hadithNameForPart(
  slug: string,
  number: number | string | undefined,
  citable: boolean = numbersCitable(slug),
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

/**
 * How a candidate, and a confirmation of it, names an entry: the name as the
 * entry is cited (`hadithCitation`, plan step 4), its shown `position` where
 * its number is not citable, its hidden position `at` where the name carries
 * another number («Ṣaḥīḥ Muslim 8a»), and its sunnah.com `urn` (plan step 5).
 * One helper, so a card's choice and a carried confirmation cannot differ.
 */
export function choiceIdentity(
  collection: string,
  entry: HadithJsonEntry,
): Pick<HadithChoice, 'name' | 'position' | 'at' | 'urn'> {
  const citation = hadithCitation(collection, entry);
  return {
    name: hadithNameForPart(collection, citation?.number, citation !== null),
    ...(citation ? (citation.number !== String(entry.number) ? { at: entry.number } : {}) : { position: entry.number }),
    ...(fromSunnahDump(entry) ? { urn: entry.urn } : {}),
  };
}

/** One candidate as the card stores it, or null when it has no English to show. */
export function hadithChoiceFor(
  collection: string,
  entry: HadithJsonEntry,
  matchEnd: number,
): HadithChoice | null {
  const english = composeEnglish(entry);
  if (english.trim() === '') return null;
  return {
    ...choiceIdentity(collection, entry),
    ...(fromSunnahDump(entry) ? { fromDump: true as const } : {}),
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

// ---------------------------------------------------------------------------
// The owner's confirmation, kept per passage (FOUND_ISSUES 137).
//
// The owner's order of 2026-11-30, item 4: "When nothing is certain, offer the
// best one or two candidates for me to confirm with a tap; store my
// confirmation per passage." 125 kept a pick on its card only, lost when the
// card was retranslated. A confirmation is keyed by the book, the block that
// holds the quoted words, and those words folded (`HadithConfirmation.key`),
// not by the card or the segment's offsets: the model writes the quotation
// with its own brackets and spelling, and cuts its segments differently each
// time, so offsets would differ between two cards over the same words, while
// the folded words in the same block do not. A quotation of the same words
// in another block is another passage and is not confirmed by this one.
// ---------------------------------------------------------------------------

/**
 * Where a quotation is, as a confirmation is keyed; null when no one block
 * holds all its words.
 *
 * `earlierKey` is the key the same quotation had before FOUND_ISSUES 186
 * widened the honorifics `foldForMatch` deletes, when it differs: «عز وجل»,
 * «عليه السلام», «تبارك وتعالى» and the rest were words of the key then and
 * are not now. A confirmation saved before is looked up by it, so it keeps
 * applying (`withHadithConfirmations`); a new one is saved under `key`.
 */
export function hadithPassageKey(
  bookId: string,
  blocks: readonly { id: string; text: string }[],
  quotation: string,
): { key: string; blockId: string; quote: string; earlierKey?: string } | null {
  const place = passageWith(foldForMatch, bookId, blocks, quotation);
  if (!place) return null;
  const earlier = passageWith(foldForMatchBefore186, bookId, blocks, quotation);
  return earlier && earlier.key !== place.key ? { ...place, earlierKey: earlier.key } : place;
}

function passageWith(
  fold: (text: string) => { words: string[] },
  bookId: string,
  blocks: readonly { id: string; text: string }[],
  quotation: string,
): { key: string; blockId: string; quote: string } | null {
  const words = fold(stripApparatus(quotation.replace(BOOK_NUMBER, ''))).words;
  if (words.length === 0) return null;
  const quote = words.join(' ');
  for (const block of blocks) {
    if (` ${fold(block.text).words.join(' ')} `.includes(` ${quote} `)) {
      return { key: `${bookId}|${block.id}|${quote}`, blockId: block.id, quote };
    }
  }
  return null;
}

/**
 * The keys a passage's confirmation is to be removed from when the owner
 * confirms a choice for it (`confirming`) or takes the confirmation back: the
 * earlier key always, so a confirmation saved before FOUND_ISSUES 186 cannot
 * come back through `earlierKey` once it is taken back or replaced, and the
 * current key only when taken back (a confirmation is then written there).
 */
export function confirmationKeysToClear(
  place: { key: string; earlierKey?: string },
  confirming: boolean,
): string[] {
  return [...(confirming ? [] : [place.key]), ...(place.earlierKey ? [place.earlierKey] : [])];
}

/** `confirmations` once the owner confirms `row` for the passage at `place`, or takes it back (`row` absent). */
export function withConfirmationChange<C extends { key: string }>(
  confirmations: ReadonlyMap<string, C>,
  place: { key: string; earlierKey?: string },
  row?: C,
): Map<string, C> {
  const next = new Map(confirmations);
  for (const key of confirmationKeysToClear(place, row !== undefined)) next.delete(key);
  if (row) next.set(row.key, row);
  return next;
}

/** The registry collection a choice's or a confirmation's name names («X …» or «a ḥadīth of X»). */
export function namedCollection(name: string): HadithJsonCollection | undefined {
  return HADITH_JSON_COLLECTIONS.find(
    (collection) => name === `a ḥadīth of ${collection.displayName}` || name.startsWith(`${collection.displayName} `),
  );
}

/**
 * Whether a confirmation names this choice (plan step 5):
 * - either carries a sunnah.com `urn`: both must, and the same one. The urn
 *   alone tells apart two rows sunnah.com gives one number (Tirmidhī has 55
 *   such numbers), and a name means different ḥadīth on the two sides of a
 *   re-import: hadith-json has Riyāḍ 123 and 132 in each other's place
 *   (measured, scripts/measure-sunnah-carry.ts), so «Riyāḍ aṣ-Ṣāliḥīn 132» on
 *   a card made before is the dump's 123. The storage review proposed
 *   matching Riyāḍ and the Forty by name across that line; the measurement
 *   refuted it. A card made before a re-import keeps its own pick, and shows
 *   the confirmation again once retranslated;
 * - neither: the same name and position, as before.
 */
export function confirmationNames(
  choice: Pick<HadithChoice, 'name' | 'position' | 'urn'>,
  row: Pick<HadithConfirmation, 'name' | 'position' | 'urn'>,
): boolean {
  if (choice.urn !== undefined || row.urn !== undefined) return choice.urn === row.urn;
  return choice.name === row.name && choice.position === row.position;
}

/** The index in `choices` a confirmation names (`confirmationNames`), or -1. */
export function confirmedChoice(
  choices: readonly HadithChoice[],
  row: Pick<HadithConfirmation, 'name' | 'position' | 'urn'>,
): number {
  return choices.findIndex((choice) => confirmationNames(choice, row));
}

/**
 * A card's segments with the owner's confirmations shown as its picks: each
 * ḥadīth segment offering candidates, not picked on this card, whose passage
 * has a confirmation naming one of them. Nothing is written: the card is
 * shown so, and stored as it was. A pick made on the card itself wins.
 */
export function withHadithConfirmations<T extends TranslatedSegment>(
  segments: readonly T[],
  bookId: string,
  blocks: readonly { id: string; text: string }[],
  confirmations: ReadonlyMap<string, Pick<HadithConfirmation, 'name' | 'position' | 'urn'>>,
): T[] {
  if (confirmations.size === 0) return segments as T[];
  let changed = false;
  const out = segments.map((segment) => {
    if (segment.type !== 'hadith' || !segment.hadithChoices?.length || segment.hadithPicked !== undefined) return segment;
    const place = hadithPassageKey(bookId, blocks, segment.arabic);
    const row = place ? confirmations.get(place.key) ?? (place.earlierKey ? confirmations.get(place.earlierKey) : undefined) : undefined;
    const index = row ? confirmedChoice(segment.hadithChoices, row) : -1;
    if (index < 0) return segment;
    changed = true;
    return { ...segment, hadithPicked: index };
  });
  return changed ? out : (segments as T[]);
}
