import type { HttpClient } from '../platform/http/HttpClient';
import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import type { HadithChoice, HadithJsonEntry, HadithRecord, PlacedVerse, QuranVerse, TranslatedSegment } from '../types';
import type { FoundHadith, SealedHadithLookup } from './sealedHadith';
import { renderTakhrij } from '../lib/takhrij';
import { fetchVerse, verseKeysOf, type QuranLookupOptions } from './quran';
import { recordRetrieval } from '../services/retrievalLog';
import {
  fetchHadith,
  parseHadithReferences,
  SUNNAH_CAP_NOTE,
  SUNNAH_COM_SKIPPED,
  sunnahRecordAgrees,
  sunnahRefusedNote,
  type HadithReference,
} from './sunnah';
import { sunnahLimiter } from './sunnahLimits';
import {
  agreement,
  BOOK_NUMBER,
  composeEnglish,
  fromSunnahDump,
  hadithCitation,
  sunnahGradeLine,
  findLocalHadith,
  HADITH_JSON_COLLECTIONS,
  hadithJsonCollection,
  hadithNumberingFor,
  hadithResourceFor,
  nearCited,
  NEIGHBOUR_WINDOW,
  numbersCitable,
  POSITION_NUMBERING,
  SHORT_QUOTE_WORDS,
  type HadithNumbering,
  type LocalHadith,
} from './hadithJson';
import { loadHadithIndexes, searchHadithText } from './hadithTextIndex';
import {
  foldForMatch,
  isNarrativeFormula,
  isnadEnd,
  MIN_MATN_WORDS,
  numberHintFor,
  sameFamily,
  type NumberHint,
  type TextCandidate,
} from './hadithText';
import {
  HADITH_CHOICES_MAX,
  HADITH_UNCERTAIN_NAME,
  hadithChoiceFor,
  hadithChoicesFor,
  hadithNameForPart,
  hadithUncertainPartNote,
} from './hadithChoices';
import {
  containsShortQuote,
  findShortQuote,
  foldEntry,
  SHORT_QUOTE_MIN_LETTERS,
  shortQuoteIsPart,
  textMatchIsPart,
  type ShortQuoteSearch,
} from './hadithShortQuote';
import { stripApparatus } from './sharh';
import { hadithQuotationOverrun, quotationOverrunNote } from './quotationOverrun';
import { isVersePart, markedAsQuotation, placeSegments, verseFit, type SegmentPlace } from './verseFit';
import { mushafWords } from '../lib/arabic';
import { markModelWording, type WovenVerse } from './modelWording';

// Replaces the model's placeholder for scripture with the authoritative text.
//
// The profile forbids the model from translating a verse or a matn itself; it
// only identifies them and supplies a reference. This is the step that turns
// that reference into real text. When retrieval fails the Arabic is kept and
// the segment is explicitly marked as unavailable — never filled in by the
// model.
//
// A verified English is of a whole ḥadīth. A segment that holds only part of
// one (a quotation the text search found, under QUOTED_IN_PART_BELOW of the
// matn both by what matched and by its count of words: `textMatchIsPart`; or
// a short quotation of three to five words: `shortQuoteIsPart`) keeps the
// book's words, carries NO English, and says which ḥadīth it is part of
// (`hadithPartNote`, `partOf`). The owner's instruction of 2026-11-28
// (DECISIONS, "Answered for the reproduction harness, 2026-11-28"; FOUND_ISSUES
// 115): «a ḥadīth or verse with no verified English shows the Arabic with a
// note, never model text», and the whole ḥadīth's English is not what a
// fragment says. Until then such a segment carried the whole ḥadīth's English
// under «Quoted in part; this is the whole ḥadīth.» (Q5 of
// docs/plans/hadith-text-matching.md): on one of the owner's cards, the same
// 361 words of English under six quoted words and again under eleven. The
// on-device cut (translation/offline/segmentSelection.ts) follows the same
// rule.
//
// The whole ḥadīth's verified English is still one tap away: the part keeps
// it in `wholeHadith`, and the card shows it only behind "Show the full
// ḥadīth", under a heading that names the ḥadīth and says it is the one the
// words were found in (FOUND_ISSUES 128, the owner's request of 2026-11-28).
// The invariant above holds there too: that field is only ever the imported
// dataset's English (or, on device, a cached sunnah.com record's).

export interface EnrichDeps {
  http: HttpClient;
  storage: StorageAdapter;
  quran: QuranLookupOptions;
  sunnahApiKey: string;
  /**
   * The selection's own text, where each verse segment's words are found
   * (retrieval/verseFit.ts `placeSegments`). Absent (a caller with no
   * passage), a verse segment's own Arabic is all there is to check.
   */
  sourceText?: string;
  /**
   * The verses detected in the selection, placed by offset in `sourceText`
   * (quran/entityService.ts `versesInSelection`). A verse segment's
   * candidates are the ones under its words, then the model's own reference
   * (FOUND_ISSUES 119). Until 119 this was a list of reference strings,
   * handed one to each verse segment in order.
   */
  knownVerses?: PlacedVerse[];
  /**
   * The hadith-json collection the book's ḥadīth belong to (`hadithScopeFor`):
   * searched first by text. A filter, never a proof. The same for Claude and
   * Gemini: nothing here knows which provider produced the segments.
   */
  hadithScope?: string | null;
  /**
   * The numbered ḥadīth the passage holds or comments on, in a book whose
   * own numbers line up with its collection's file (a sharḥ of Riyāḍ: the
   * matn blocks in the selection, and the last one before it): each its
   * reference («riyadussalihin:60») and the book's matn, so the number is
   * confirmed by the words before it is used (FOUND_ISSUES 136). A short
   * quotation that nothing else identified is looked for in these.
   */
  knownHadith?: readonly KnownHadith[];
  /**
   * In a shared matn and sharḥ: the ḥadīth the owner's app identified in the
   * two books, by their words (retrieval/sealedHadith.ts). Then nothing is
   * searched and no service is asked, whatever this device has imported: a
   * quotation that is not among them is shown with no English.
   */
  sealedHadith?: SealedHadithLookup;
}

/** A ḥadīth the passage holds or comments on (`EnrichDeps.knownHadith`). */
export interface KnownHadith {
  reference: string;
  arabic: string;
}

export const QURAN_UNAVAILABLE =
  'Translation unavailable — the verse could not be retrieved, so no English rendering is shown. A model-generated translation is deliberately not substituted.';

/**
 * The note under a verse segment whose words are not the text of any verse it
 * was given (FOUND_ISSUES 119): the detected verse at its place and the
 * model's reference were fetched and none fits the words
 * (retrieval/verseFit.ts). The card keeps its amber "Translation
 * unavailable" above this; the note says it is not a failed lookup.
 */
export function quranMismatchNote(references: readonly string[]): string {
  return `These words do not match the text of ${references.join(' or ')}, the reference given for them, so no English is shown. A model-generated translation is deliberately not substituted.`;
}

export const HADITH_UNAVAILABLE =
  'No verified English translation was retrieved from sunnah.com, so none is shown. A model-generated translation is deliberately not substituted.';

export const HADITH_NEEDS_KEY =
  'No verified English translation was retrieved: sunnah.com requires an API key, which is not set in Settings. A model-generated translation is deliberately not substituted.';

/** In a shared matn and sharḥ, a quotation the link has no answer for. */
export const HADITH_NOT_SEALED =
  'This link has no published English for this ḥadīth, so none is shown. A machine translation is deliberately not substituted.';

export const HADITH_IMPORT_ONLY =
  'No verified English translation was found: for this collection the English comes only from the imported file (Settings), and no imported ḥadīth matched this text. A model-generated translation is deliberately not substituted.';

export const HADITH_BY_TEXT =
  'Identified by its text; this dataset’s numbering is not the standard one, so no number is given.';

/**
 * The sheet's sentence (ui/reader/HadithSheet.tsx) where the tapped matn is
 * only part of the ḥadīth shown: a tap looks a ḥadīth up, and the sheet shows
 * the whole of it. Until FOUND_ISSUES 115 it was also the card's note under
 * part of a ḥadīth, above the whole ḥadīth's English. No card is given it
 * now; cards made before then keep it until they are retranslated.
 */
export const HADITH_QUOTED_IN_PART = 'Quoted in part; this is the whole ḥadīth.';

// Since FOUND_ISSUES 125 in hadithChoices.ts, beside the candidates a part
// offers when its ḥadīth is uncertain; exported here as before.
export { HADITH_UNCERTAIN_NAME, hadithNameForPart, hadithUncertainPartNote } from './hadithChoices';

/**
 * The note under a segment that holds only part of a verified ḥadīth, where
 * its English would stand. `hadith` is `hadithNameForPart`'s name for it.
 */
export function hadithPartNote(hadith: string): string {
  return `Part of ${hadith}. The English of the whole ḥadīth is not shown under part of it.`;
}

/**
 * The heading over the whole ḥadīth's English behind a part's "Show the full
 * ḥadīth" toggle (FOUND_ISSUES 128): «The whole of Riyāḍ aṣ-Ṣāliḥīn 60», «The
 * whole of a ḥadīth of Ṣaḥīḥ al-Bukhārī». `hadith` is `hadithNameForPart`'s
 * name, the one the part note uses, so the two always name the same ḥadīth
 * and a dataset's own position is never printed as a number here either.
 */
export function wholeHadithLabel(hadith: string): string {
  return `The whole of ${hadith}`;
}

/**
 * The sentence under that heading. It says what the English is and what it is
 * not, because the search that named the ḥadīth can name the wrong one
 * (FOUND_ISSUES 125: a quotation that opens with a narrative formula is
 * sometimes given a different ḥadīth), and that ḥadīth's English is then one
 * tap away. So it is worded as the ḥadīth the words were FOUND in, never as a
 * translation of the quoted words. Since 125's fix the toggle is offered only
 * for a choice the search can stand behind (`TextMatchResult.confident`;
 * all ten wrong choices measured fail it), and otherwise the candidates are
 * offered instead; the wording stays, because confident is not certain.
 */
export const WHOLE_HADITH_FOUND_IN =
  'This is the ḥadīth the quoted words were found in, in its published English. It is not a translation of the quoted words alone.';

/**
 * The note under a segment that holds only part of a verse (FOUND_ISSUES
 * 132), in 115's words for part of a ḥadīth: «Part of 9:40. The English of
 * the whole verse is not shown under part of it.»
 */
export function versePartNote(reference: string): string {
  return `Part of ${reference}. The English of the whole verse is not shown under part of it.`;
}

/** The heading over the whole verse behind "Show the full verse": «The whole of Qurʾān 9:40». */
export function wholeVerseLabel(reference: string): string {
  return `The whole of Qurʾān ${reference}`;
}

/**
 * The sentence under that heading, worded as 128's for a ḥadīth: what is
 * shown is the verse the quoted words are part of, not a rendering of them.
 */
export const WHOLE_VERSE_PART_OF =
  'This is the whole verse the quoted words are part of, in its published English. It is not a translation of the quoted words alone.';

/**
 * A verse segment that holds only part of the verse it quotes (FOUND_ISSUES
 * 132, the owner's order of 2026-11-29): the book's words, no English and no
 * source (nothing shown came from one), the verse's reference, and 115's
 * kind of note. The verse's verified text and English are kept beside it in
 * `wholeVerse`, shown only behind "Show the full verse", as 128 keeps a
 * ḥadīth's. Only the fetched verse (quran.com's, or the bundled muṣḥaf's on
 * device) is ever put there, never a model's text.
 */
function partOfVerse(
  segment: TranslatedSegment,
  arabic: string,
  reference: string,
  verse: QuranVerse,
  note: string | undefined,
): TranslatedSegment {
  return {
    ...segment,
    arabic,
    english: '',
    source: undefined,
    reference,
    partOf: reference,
    wholeVerse: { arabic: verse.arabic, english: verse.english, translationName: verse.translationName },
    note: joinNotes(note, versePartNote(reference)),
  };
}

/**
 * Most ḥadīth offered where a cited number broke a tie (FOUND_ISSUES 135):
 * the one it chose and the one it was chosen over (for a short quotation the
 * other family's member nearest the cited number; for the text search the
 * best of the families that contended). The owner's order of 2026-11-30,
 * item 4: "offer the best one or two candidates for me to confirm".
 */
const HADITH_TIE_CHOICES = 2;

/** The retrieval log's «shown» line for a ḥadīth found by its text or a short quotation. */
const PART_SHOWN = 'the quoted words with no English: part of the ḥadīth';
const CHOICES_SHOWN = 'the quoted words with no English, and the candidates to pick from: not identified with confidence';
const WHOLE_SHOWN = 'the ḥadīth’s English';

/**
 * A segment that holds part of a verified ḥadīth: the book's words, no
 * English and no source (nothing shown came from one), the reference the
 * whole ḥadīth would have had, and the part note after any others.
 *
 * `wholeEnglish` is the imported English of the whole ḥadīth
 * (`composeEnglish` of the matched entry), kept beside the part as
 * `wholeHadith` for the card's toggle and shown nowhere until it is opened
 * (FOUND_ISSUES 128). It is set here outright, to that or to nothing, so no
 * value a segment arrived with survives: only the dataset's English can be
 * behind the toggle, never a model's (`parseSegments` builds a segment field
 * by field and knows no such field, so a model cannot supply one either).
 */
function partOfHadith(
  segment: TranslatedSegment,
  reference: string | undefined,
  notes: readonly (string | undefined)[],
  hadith: string,
  wholeEnglish: string,
): TranslatedSegment {
  return {
    ...segment,
    english: '',
    source: undefined,
    reference,
    partOf: hadith,
    wholeHadith: wholeEnglish.trim() === '' ? undefined : { english: wholeEnglish, source: 'hadith-json' },
    // Chosen after enrichment, on this very object (FOUND_ISSUES 138): none
    // a segment arrived with survives.
    hadithExcerpt: undefined,
    hadithChoices: undefined,
    hadithPicked: undefined,
    note: joinNotes(...notes, hadithPartNote(hadith)),
  };
}

/**
 * A part whose ḥadīth the search could not identify with confidence
 * (FOUND_ISSUES 125): the book's words, no English, and in place of the whole
 * ḥadīth behind "Show the full ḥadīth", the candidates to pick from. The
 * reference is the model's as it came, if any: the matched number is the
 * uncertain thing, so it is not printed as the segment's citation, and no
 * "Identified by its text" is said. Set outright, like `partOfHadith`, so a
 * retranslated card starts with nothing picked.
 */
function uncertainPartOfHadith(
  segment: TranslatedSegment,
  notes: readonly (string | undefined)[],
  choices: HadithChoice[],
): TranslatedSegment {
  return {
    ...segment,
    english: '',
    source: undefined,
    reference: segment.reference,
    partOf: HADITH_UNCERTAIN_NAME,
    wholeHadith: undefined,
    hadithExcerpt: undefined,
    hadithChoices: choices,
    hadithPicked: undefined,
    note: joinNotes(...notes, hadithUncertainPartNote(choices.map((choice) => choice.name))),
  };
}

/**
 * The sentence after an ambiguity's note where candidates are offered
 * (FOUND_ISSUES 137).
 */
export function hadithOfferedNote(count: number): string {
  return count === 1
    ? 'The closest is offered below to confirm; it is not shown until you choose it.'
    : `The ${count} closest are offered below to confirm; none is shown until you choose one.`;
}

/**
 * A segment the search could not tell between ḥadīth, offering the closest to
 * confirm (FOUND_ISSUES 137, the owner's order of 2026-11-30, item 4: "When
 * nothing is certain, offer the best one or two candidates for me to confirm
 * with a tap"). Shaped as 125's uncertain part, so the card draws the same
 * picker and an older build shows the note: no English, no source, the
 * model's reference, the ambiguity's own note and the offer.
 */
function ambiguousOffer(
  segment: TranslatedSegment,
  notes: readonly (string | undefined)[],
  choices: HadithChoice[],
): TranslatedSegment {
  return {
    ...segment,
    english: '',
    source: undefined,
    reference: segment.reference,
    partOf: HADITH_UNCERTAIN_NAME,
    wholeHadith: undefined,
    hadithChoices: choices,
    hadithPicked: undefined,
    note: joinNotes(...notes, hadithOfferedNote(choices.length)),
  };
}

/**
 * The first citable citation (`numbersCitable`: Riyāḍ, the Forty, or a
 * sunnah.com import) whose own entry, confirmed by
 * the quoted words at the cited number (`findLocalHadith`: ±NEIGHBOUR_WINDOW,
 * agreement), is a different ḥadīth from the text search's choice; null when
 * every such citation agrees or none confirms. One of the three tests of
 * confidence (FOUND_ISSUES 125): a book's own number that its words confirm,
 * naming another ḥadīth, is the clearest sign the search chose wrong. It
 * never changes the choice; it only offers the cited one beside it.
 */
async function citedElsewhere(
  deps: EnrichDeps,
  references: readonly HadithReference[],
  arabic: string,
  family: readonly TextCandidate[],
  chosenArabic: string,
): Promise<LocalHadith | null> {
  for (const ref of references) {
    let local: LocalHadith | null = null;
    try {
      // A citation whose number names an entry of the import: Riyāḍ's and
      // the Forty's, or any collection imported from sunnah.com's dump,
      // through its `num:` row (plan step 3).
      if (!numbersCitable(ref.collection, hadithResourceFor(await deps.storage.listQulResources(), ref.collection))) continue;
      local = await findLocalHadith(deps.storage, `${ref.collection}:${ref.number}`, arabic);
    } catch {
      // A read that fails proves nothing either way: the other two tests judge the choice.
      continue;
    }
    if (!local) continue;
    const found = local;
    if (family.some((member) => member.collection === found.collection && member.number === found.entry.number)) continue;
    if (sameFamily(found.entry.arabic, chosenArabic)) continue;
    return found;
  }
  return null;
}

/**
 * A short quotation's match (retrieval/hadithShortQuote.ts), in place of
 * HADITH_BY_TEXT so the card does not say "identified" twice. `name` is the
 * collection's display name.
 */
export function hadithShortQuoteNote(name: string): string {
  return `Identified by a short quotation: these words occur in only one ḥadīth of ${name}, near the cited number. This dataset’s numbering is not the standard one, so no number is given.`;
}

const NOT_SUBSTITUTED = 'A model-generated translation is deliberately not substituted.';

/** A short quotation found in more than one ḥadīth of the cited collection. */
export function hadithShortAmbiguousNote(name: string): string {
  return `These few words occur in more than one ḥadīth of the imported ${name}, so none is shown. ${NOT_SUBSTITUTED}`;
}

/**
 * Appended where a sunnah.com key would make a request it does not make now:
 * no key is set and a cited collection is one sunnah.com is asked for (Q6).
 */
export const HADITH_KEY_WOULD_HELP =
  'With a sunnah.com key (Settings), the cited number would also be looked up there.';

/** Why a cited, imported collection gave no English (Design 7). */
export interface ImportedMiss {
  status: 'ambiguous' | 'common' | 'too-short' | 'empty' | 'too-long' | 'none-near';
  /** The collection's display name. */
  name: string;
  /** The cited number as the model gave it. */
  number: string;
  /** How many ḥadīth the imported file holds. */
  entryCount: number;
  /** For a long quotation: whether the number path had any text to compare. */
  numberCompared: boolean;
}

/**
 * The note for a card whose cited collection is imported and still gave no
 * English, saying which test failed, instead of blaming a missing key alone
 * (the owner's Bukhārī 6607 card: docs/plans/hadith-short-quote.md, Goal).
 * A quotation the short search refuses as too long (six words or more, or
 * a raw text over twelve words that the stripper may cut shorter) is given a
 * note only where the text search really searched that collection and found
 * no candidate (`noCandidateIn`), and it says what the number path's
 * ±NEIGHBOUR_WINDOW check found only when that check had text to compare
 * (`numberCompared`).
 */
export function hadithImportedMissNote(miss: ImportedMiss): string {
  const { name, number } = miss;
  switch (miss.status) {
    case 'ambiguous':
      return hadithShortAmbiguousNote(name);
    case 'common':
      return `These words are too common in the imported ${name} to identify one ḥadīth. ${NOT_SUBSTITUTED}`;
    case 'too-short':
    case 'empty':
      return `The quotation is too short to identify by its text in the imported ${name}. ${NOT_SUBSTITUTED}`;
    case 'none-near':
      return `No ḥadīth of the imported ${name} near number ${number} contains these words; the file’s numbering may differ from the book’s. ${NOT_SUBSTITUTED}`;
    case 'too-long':
      if (Number(number) > miss.entryCount) {
        return `No ḥadīth in the imported ${name} matched this text, and the file has no ḥadīth numbered ${number}. ${NOT_SUBSTITUTED}`;
      }
      return miss.numberCompared
        ? `No ḥadīth in the imported ${name} matched this text, and the ḥadīth at and around number ${number} (up to ${NEIGHBOUR_WINDOW} either side) are different ones. ${NOT_SUBSTITUTED}`
        : `No ḥadīth in the imported ${name} matched this text. ${NOT_SUBSTITUTED}`;
  }
}

/**
 * The ambiguity note, naming the candidates (numbers only where citable). Two
 * candidates in one non-citable collection have the same name, so the names
 * are de-duplicated: «more than one ḥadīth in Ṣaḥīḥ al-Bukhārī».
 */
export function hadithAmbiguousNote(candidates: readonly string[]): string {
  const names = [...new Set(candidates)];
  const where = names.length === 1 ? `in ${names[0]}` : `(${names.join('; ')})`;
  return `This text matches more than one ḥadīth ${where}, so none is shown. A model-generated translation is deliberately not substituted.`;
}

/**
 * The note on a segment of the model's prose that quotes a verse it did not
 * mark (FOUND_ISSUES 121), where the verse's verified English follows it.
 */
export function quranInProseNote(references: readonly string[]): string {
  return `This passage quotes Qurʾān ${references.join(', ')}; its verified English follows. The English here is the model's, which renders the verse as part of the sentence.`;
}

/** The same, where the verse's English could not be retrieved. */
export function quranInProseUnavailableNote(references: readonly string[]): string {
  return `This passage quotes Qurʾān ${references.join(', ')}; its verified English could not be retrieved. The English here is the model's, which renders the verse as part of the sentence.`;
}

/** The note on a verse shown after the prose that quotes it. */
export const QURAN_QUOTED_ABOVE = 'Quoted in the passage above, whose English is the model’s; this is the verse’s verified English.';

/**
 * At most this many words of a prose segment beside a marked verse, and the
 * segment is that verse quoted, not commentary around it (a lead-in «قال
 * تعالى:» and a citation «(البقرة: ٢٥٥)»): it becomes a verse segment.
 */
export const VERSE_ALONE_OTHERS = 4;

export async function enrichSegments(
  segments: TranslatedSegment[],
  deps: EnrichDeps,
): Promise<TranslatedSegment[]> {
  const enriched: TranslatedSegment[] = [];
  const known = deps.knownVerses ?? [];
  /** The prose segments a marked verse is woven into (121), by index in `enriched`. */
  const woven = new Map<number, { text: string; verses: WovenVerse[] }>();
  /** Each ḥadīth segment as the model returned it, and where its result is in `enriched`. */
  const hadithAt: { input: TranslatedSegment; at: number }[] = [];

  // Each segment's place in the selection: a verse segment is given the
  // detected verse under its own words (FOUND_ISSUES 119), and a detected
  // verse no verse segment stands on is found in the prose that holds it
  // (121). Until 119 a verse segment was given the next of a list of
  // detected references, in order, which put 65 verses of the comparison's
  // 181 cards on the wrong words.
  const places =
    deps.sourceText !== undefined && (known.length > 0 || segments.some((segment) => segment.type === 'quran'))
      ? placeSegments(deps.sourceText, segments)
      : segments.map(() => null);
  const overlap = (verse: PlacedVerse, place: SegmentPlace | null) =>
    place ? Math.max(0, Math.min(verse.end, place.end) - Math.max(verse.start, place.start)) : 0;
  const standsOn = (verse: PlacedVerse) =>
    segments.some((segment, index) => segment.type === 'quran' && overlap(verse, places[index]) > 0);

  for (const [index, segment] of segments.entries()) {
    if (segment.type === 'quran') {
      enriched.push(...(await enrichQuran(segment, places[index], deps)));
    } else if (segment.type === 'hadith') {
      hadithAt.push({ input: segment, at: enriched.length });
      enriched.push(await enrichHadith(segment, deps));
    } else {
      // A takhrīj formula is overwritten with the table's rendering even though
      // the model already produced one. That is the point of the table: the
      // same thirty phrases come out identically on this path and on the
      // offline one, in the wording the user will read aloud.
      const prose = applyTakhrijTable({ ...segment, source: 'model' });
      const place = places[index];
      // FOUND_ISSUES 121: a verse the app detected, marked in the book as a
      // quotation (bracketed or vocalised), that the model left in this prose
      // and no verse segment stands on. Unmarked detections stay as they
      // are: on the comparison's cards they are 4- and 5-word phrases woven
      // into the commentary, and many are not quotations at all («كلمة الله
      // هي العليا» is a ḥadīth's words).
      const held =
        segment.type === 'prose' && place && deps.sourceText !== undefined
          ? known.filter(
              (verse) =>
                !standsOn(verse) &&
                overlap(verse, place) > 0 &&
                // The segment that holds most of the verse is the one it is shown with.
                places.every((other) => overlap(verse, other) <= overlap(verse, place)) &&
                markedAsQuotation(deps.sourceText!, verse.start, verse.end),
            )
          : [];
      if (held.length === 0 || !place) {
        enriched.push(prose);
        continue;
      }
      const sourceText = deps.sourceText!;
      const inside = (from: number, to: number) =>
        mushafWords(sourceText.slice(place.start, place.end)).filter(
          (word) => word.start + place.start < to && word.end + place.start > from,
        ).length;
      const total = inside(place.start, place.end);
      const quoted = held.reduce((sum, verse) => sum + inside(verse.start, verse.end), 0);
      if (total - quoted <= VERSE_ALONE_OTHERS) {
        // The segment is the quotation: a verse segment, through the same
        // path as one the model marked, so the model's English goes.
        enriched.push(
          ...(await enrichQuran(
            { ...segment, type: 'quran', english: '', reference: undefined },
            place,
            deps,
          )),
        );
        continue;
      }
      // Woven into commentary: the model's English cannot be cut at the
      // verse's words, so it stays, and the verse's verified English follows
      // the segment, with notes on both saying which is which.
      // The notes name what is shown, verse by verse (review of 571b69f): a
      // range detected one āyah too long (FOUND_ISSUES 130) shows only the
      // verses its words quote, and a detection whose text does not fit the
      // words is named nowhere, since nothing shows it was quoted.
      const verses: TranslatedSegment[] = [];
      const unretrieved: string[] = [];
      // Each verse's place in the prose, for the marking of the model's
      // wording of it (FOUND_ISSUES 133), and what follows it on the card.
      const wovenHere: WovenVerse[] = [];
      for (const verse of held) {
        const shown = await enrichQuran(
          { type: 'quran', arabic: sourceText.slice(verse.start, verse.end), english: '', reference: verse.reference },
          { start: verse.start, end: verse.end },
          { ...deps, knownVerses: [verse] },
          'mushaf',
        );
        const verified = shown.filter((entry) => entry.source === 'quran.com');
        if (verified.length === 0 && shown.some((entry) => entry.note?.includes(QURAN_UNAVAILABLE))) {
          unretrieved.push(verse.reference);
        }
        verses.push(...verified.map((entry) => ({ ...entry, note: joinNotes(QURAN_QUOTED_ABOVE, entry.note) })));
        // A detection whose text does not fit the words is named nowhere,
        // as above (review of 571b69f): nothing shows it was quoted, so no
        // label names it either (review of 133). One that could not be
        // fetched is named, with no verified translation.
        if (verified.length > 0 || unretrieved.includes(verse.reference)) {
          wovenHere.push({
            start: verse.start - place.start,
            end: verse.end - place.start,
            name: verified.length > 0 ? verified.map((entry) => entry.reference ?? '').join(', ') : verse.reference,
            where: verified.length > 0 ? 'below' : 'none',
          });
        }
      }
      const followed = verses.map((entry) => entry.reference ?? '');
      woven.set(enriched.length, { text: sourceText.slice(place.start, place.end), verses: wovenHere });
      enriched.push({
        ...prose,
        note: joinNotes(
          prose.note,
          followed.length > 0 ? quranInProseNote(followed) : undefined,
          unretrieved.length > 0 ? quranInProseUnavailableNote(unretrieved) : undefined,
        ),
      });
      enriched.push(...verses);
    }
  }

  // A quotation nothing identified, or identified without confidence, in the
  // ḥadīth its card or its passage is about (FOUND_ISSUES 136).
  // Not in a shared matn and sharḥ: what the link has no answer for, it may
  // know to be uncertain, or to be another ḥadīth with the same words.
  if (!deps.sealedHadith) await identifyFromContext(enriched, hadithAt, deps);

  // The model's own English for scripture left in its prose, marked as the
  // model's (FOUND_ISSUES 133): the verses woven above, and the ḥadīth the
  // commentary quotes between the book's quotation marks.
  // `markModelWording` returns each ḥadīth segment as the very object
  // enrichment made: the excerpt step finds its entry by that identity
  // (`verifiedEntryOf`, FOUND_ISSUES 138), so a copy here would silently
  // drop every excerpt.
  return markModelWording(enriched, woven);
}

// ------------------------------------------------- the card's context (136)
//
// The owner's order of 2026-11-30, item 2: "Short quotes: use the card's
// context. If a neighbouring segment of the same card or block resolved to a
// ḥadīth whose text contains this quote, use it." His card: «أخبرني عن
// الإسلام», three words of Ḥadīth Jibrīl, unidentified, beside eleven words of
// the same ḥadīth found as Riyāḍ aṣ-Ṣāliḥīn 60. And on his Riyāḍ sharḥ most
// unidentified quotations cite nothing at all: they are the commentary
// quoting the ḥadīth it explains, a few words at a time.
//
// The proof is the words: the quotation, folded as a short quotation is, must
// lie in that ḥadīth's matn as consecutive whole words (`containsShortQuote`),
// three words and twelve letters at least (`shortQuotePhrase`'s floor). The
// context only names where to look, as a cited number does for a short
// quotation; it carries the other half of the proof (a unique short phrase
// alone is wrong half the time, plan M2). Only a ḥadīth identified with
// confidence counts as a neighbour: one a part was offered among candidates
// for is not.

/** The ḥadīth each segment was identified as, set where the card path stands behind a match. */
const identifiedAs = new WeakMap<TranslatedSegment, { collection: string; entry: HadithJsonEntry }>();

/**
 * Mark a segment as identified as `entry`. An entry of a file converted from
 * sunnah.com's dump also gives the segment its attribution (`fromDump`, on
 * the English it shows and on the whole ḥadīth behind a part's toggle) and
 * sunnah.com's grade in the note (plan step 4). Every card path that shows
 * imported English passes through here.
 */
function identified(segment: TranslatedSegment, collection: string, entry: HadithJsonEntry): TranslatedSegment {
  let out = segment;
  if (fromSunnahDump(entry)) {
    out = {
      ...segment,
      ...(segment.source === 'hadith-json' ? { fromDump: true as const } : {}),
      ...(segment.wholeHadith?.source === 'hadith-json' ? { wholeHadith: { ...segment.wholeHadith, fromDump: true as const } } : {}),
      note: joinNotes(segment.note, entry.grade ? `${sunnahGradeLine(entry.grade)}.` : undefined),
    };
  }
  identifiedAs.set(out, { collection, entry });
  return out;
}

/**
 * The imported entry a segment of `enrichSegments`' answer was identified as,
 * while that answer is in hand: for a ḥadīth identified with confidence,
 * whole or part. The verified excerpt is cut from a confident part's
 * (FOUND_ISSUES 138, translation/hadithExcerpt.ts). Not stored: the part
 * keeps only the English (128 left the Arabic out of the card), and the
 * excerpt is chosen right after enrichment, on these very objects. Undefined
 * otherwise, and for a copy of a segment.
 */
export function verifiedEntryOf(segment: TranslatedSegment): { collection: string; entry: HadithJsonEntry } | undefined {
  return identifiedAs.get(segment);
}

/** The note on a quotation identified from its card or its passage. */
export function hadithContextNote(from: 'card' | 'passage', name: string): string {
  return from === 'card'
    ? `Identified from the card: these words are in ${name}, which another segment of this card was found to be.`
    : `Identified from the passage: these words are in ${name}, the ḥadīth this passage comments on.`;
}

/** Fewest words of a quotation, past the narrative formula, that its context may identify. */
const CONTEXT_PROOF_WORDS = 2;

/** Words in nearly every ḥadīth that are not the narrative formula, and prove nothing either. */
const CONTEXT_COMMON = new Set(['الله', 'تعالى', 'عز', 'وجل', 'عن', 'أن', 'أنه', 'عليه', 'في', 'من', 'ما', 'لا'].map((word) => foldForMatch(word).words.join(' ')));

/** A quotation's words, folded as a short quotation is, that are neither the narrative formula nor `CONTEXT_COMMON`. */
function tellingWords(quotation: string): number {
  const words = foldForMatch(stripApparatus(quotation.replace(BOOK_NUMBER, ''))).words;
  return words.filter((word, i) => !isNarrativeFormula(words, i) && !CONTEXT_COMMON.has(word)).length;
}

/** Whether a quotation's words lie in an entry's matn, as consecutive whole words. */
function contextHolds(entryArabic: string, quotation: string): boolean {
  const unnumbered = quotation.replace(BOOK_NUMBER, '');
  const words = foldForMatch(stripApparatus(unnumbered)).words;
  const letters = words.reduce((sum, word) => sum + word.length, 0);
  if (words.length < SHORT_QUOTE_WORDS || letters < SHORT_QUOTE_MIN_LETTERS) return false;
  // Two words at least that are not «قال», «رسول الله», «سمعت» and the like
  // (`isNarrativeFormula`): the formula is in every ḥadīth of a passage, so
  // it proves none of them.
  // Nor «الله», «تعالى» and the like, which the formula count keeps (review
  // of 9ef2b04: «قال الله تعالى» would otherwise pass).
  const telling = words.filter((word, i) => !isNarrativeFormula(words, i) && !CONTEXT_COMMON.has(word));
  if (telling.length < CONTEXT_PROOF_WORDS) return false;
  return containsShortQuote(foldEntry(entryArabic), words);
}

async function identifyFromContext(
  enriched: TranslatedSegment[],
  hadithAt: readonly { input: TranslatedSegment; at: number }[],
  deps: EnrichDeps,
): Promise<void> {
  const open = (segment: TranslatedSegment) =>
    segment.english === '' && !identifiedAs.has(segment) && (segment.partOf === undefined || segment.partOf === HADITH_UNCERTAIN_NAME);
  if (!hadithAt.some(({ at }) => open(enriched[at]))) return;

  // The passage's own ḥadīth, each confirmed by the book's matn at its number.
  const passage: { collection: string; entry: HadithJsonEntry }[] = [];
  for (const known of deps.knownHadith ?? []) {
    try {
      const local = await findLocalHadith(deps.storage, known.reference, known.arabic);
      if (local && !local.shortQuote) passage.push({ collection: local.collection, entry: local.entry });
    } catch {
      // A read that fails gives no context; the segment stays as it was.
    }
  }

  for (const [index, { input, at }] of hadithAt.entries()) {
    if (!open(enriched[at])) continue;
    const neighbours = hadithAt
      .map((other, j) => ({ found: identifiedAs.get(enriched[other.at]), distance: Math.abs(j - index) }))
      .filter((item): item is { found: { collection: string; entry: HadithJsonEntry }; distance: number } => item.found !== undefined && item.distance > 0)
      .sort((a, b) => a.distance - b.distance)
      .map((item) => ({ ...item.found, from: 'card' as const }));
    // A ḥadīth in a collection the segment cites comes first, then the
    // passage's own, then the card's nearest: the same ḥadīth is often in
    // two collections (Riyāḍ 60 is Muslim's Ḥadīth Jibrīl), and the name the
    // model's citation and the book point to is the one to give.
    const cited = new Set((input.reference ? parseHadithReferences(input.reference) : []).map((ref) => ref.collection));
    const places = [...passage.map((item) => ({ ...item, from: 'passage' as const })), ...neighbours]
      .map((candidate, order) => ({ candidate, order }))
      .sort((a, b) => Number(cited.has(b.candidate.collection)) - Number(cited.has(a.candidate.collection)) || a.order - b.order)
      .map(({ candidate }) => candidate);
    const place = places.find((candidate) => contextHolds(candidate.entry.arabic, input.arabic));
    if (!place) continue;
    const english = composeEnglish(place.entry);
    if (english === '') continue;

    const collection = hadithJsonCollection(place.collection);
    const citation = hadithCitation(place.collection, place.entry);
    const citable = citation !== null;
    const name = hadithNameForPart(place.collection, citation?.number, citable);
    // Labelled as the text and short-quotation paths label a match (review of
    // 9ef2b04): the number where it is citable; the model's citation only
    // where it names this collection within NEIGHBOUR_WINDOW of the entry,
    // in the import's own numbering (plan step 3); otherwise the collection's
    // name and "The model cited …".
    let numbering: HadithNumbering = POSITION_NUMBERING;
    try {
      numbering = await hadithNumberingFor(deps.storage, place.collection);
    } catch {
      // The resource list could not be read: the position numbering, as before step 3.
    }
    const citedNear = (input.reference ? parseHadithReferences(input.reference) : []).some(
      (ref) => ref.collection === place.collection && nearCited(numbering, Number(ref.number), place.entry.number),
    );
    const reference = citable
      ? `${place.collection}:${citation.number}`
      : citedNear
        ? input.reference
        : (collection?.displayName ?? place.collection);
    const modelCited = !citable && !citedNear && input.reference ? `The model cited ${input.reference}.` : undefined;
    const part = shortQuoteIsPart(place.entry.arabic, input.arabic);
    recordRetrieval({
      kind: 'hadith',
      outcome: 'hit',
      query: input.arabic.slice(0, 80),
      summary: `Identified from the ${place.from === 'card' ? 'card' : 'passage'}: the words are in ${name}.`,
      detail: [
        ['matched', `${place.collection} position ${place.entry.number}`],
        ['shown', part ? PART_SHOWN : WHOLE_SHOWN],
        ['before', enriched[at].partOf === HADITH_UNCERTAIN_NAME ? 'candidates to pick from' : 'not identified'],
        ['reference', input.reference ?? '(none)'],
      ],
    });
    const notes = [input.note, hadithContextNote(place.from, name), modelCited];
    enriched[at] = identified(
      part
        ? partOfHadith(input, reference, notes, name, english)
        : { ...input, english, source: 'hadith-json', reference, note: joinNotes(...notes), partOf: undefined, wholeHadith: undefined, hadithChoices: undefined, hadithPicked: undefined },
      place.collection,
      place.entry,
    );
  }
}

/**
 * The Arabic a card's coverage is measured on, after enrichment (FOUND_ISSUES
 * 122; review of eee6805): each enriched segment's own words, which since 122
 * are the book's for every verse segment, except two kinds whose Arabic is
 * not the passage's words in their place:
 *   - a verse shown after the prose that quotes it (121, its note opens with
 *     QURAN_QUOTED_ABOVE): its words are counted in that prose already, and
 *     its muṣḥaf text between two segments could cut the passage's closing
 *     words apart, which `coverageOf`'s reachedEnd reads as a card that
 *     stopped early;
 *   - a ḥadīth, whose Arabic sunnah.com's whole text may replace: the
 *     model's segment is measured for it. Ḥadīth segments are enriched one
 *     for one and in order, so the k-th is the model's k-th.
 */
export function arabicForCoverage(
  model: readonly TranslatedSegment[],
  enriched: readonly TranslatedSegment[],
): { arabic: string }[] {
  const hadith = model.filter((segment) => segment.type === 'hadith');
  let next = 0;
  return enriched
    .filter((segment) => !segment.note?.startsWith(QURAN_QUOTED_ABOVE))
    .map((segment) => (segment.type === 'hadith' ? { arabic: hadith[next++]?.arabic ?? segment.arabic } : segment));
}

/** A reference a verse segment may show, and the verses it names, in order. */
interface VerseCandidate {
  reference: string;
  /** «sūrah:āyah» keys (`verseKeysOf`); null for a reference that names none. */
  keys: string[] | null;
}

/**
 * The references a verse segment may show, best first: the verses detected
 * under its words, all of them in reading order as one candidate; then the
 * model's own reference. A detection that is ambiguous (the same words
 * elsewhere in the muṣḥaf: «إن في خلق السماوات والأرض…» opens both 2:164 and
 * 3:190) is left out of the first and comes after the model's reference, so
 * it yields when the model's fits the words too. Otherwise a local detection
 * beats the model's: one was proved against the Qurʾān text, the other was
 * recalled.
 *
 * The detected verses are one candidate, not one each (FOUND_ISSUES 120): a
 * segment the model made of several verses («68:1» to «68:4») stands on all
 * of them, and `verseFit` says which of them its words really quote.
 */
function verseCandidates(segment: TranslatedSegment, place: SegmentPlace | null, deps: EnrichDeps): VerseCandidate[] {
  const under = place
    ? (deps.knownVerses ?? []).filter((verse) => verse.end > place.start && verse.start < place.end)
    : [];
  const together = (verses: readonly PlacedVerse[]): VerseCandidate | null => {
    if (verses.length === 0) return null;
    const keys: string[] = [];
    for (const verse of verses) {
      for (const key of verseKeysOf(verse.reference) ?? []) if (!keys.includes(key)) keys.push(key);
    }
    return { reference: verses.map((verse) => verse.reference).join(', '), keys: keys.length > 0 ? keys : null };
  };
  const model = segment.reference?.trim() ?? '';
  const ordered = [
    together(under.filter((verse) => !verse.ambiguous)),
    model ? { reference: model, keys: verseKeysOf(model) } : null,
    under.some((verse) => verse.ambiguous) ? together(under) : null,
  ];
  const seen = new Set<string>();
  return ordered.filter((candidate): candidate is VerseCandidate => {
    if (!candidate) return false;
    const key = candidate.keys?.join(',') ?? candidate.reference;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Words beyond the verse in a model's verse segment, from this many on, are
 * a segment of their own (FOUND_ISSUES 122): commentary the model's piece
 * numbers took in with the verse. Fewer are the lead-in and the citation
 * around a quotation («كما قال الله تعالى:», «(البقرة: من الآية٢٥٥)»), and
 * stay with the verse they introduce. On the comparison's 181 cards 10
 * verse segments held such a run, 110 words in all.
 */
export const SPLIT_OFF_WORDS = 8;

/** The note on words split off a verse segment because they are not the verse. */
export function quranExtraWordsNote(references: readonly string[]): string {
  return `These words were in the model's segment for ${references.join(', ')} but are not the verse, and no English was given for them, so none is shown. A model-generated translation is deliberately not substituted.`;
}

/**
 * A verse segment, enriched: one verified segment for each verse its words
 * quote, in order (a range is fetched verse by verse: FOUND_ISSUES 120), or
 * the segment itself with no English and a note.
 *
 * A verified segment shows the book's own words it stands on, not the
 * muṣḥaf's text (FOUND_ISSUES 122, DECISIONS 2026-11-29): the verse's text
 * replaced every word the segment covered, and where the model's segment
 * took in more than the verse those words left the card, while its coverage,
 * measured before, still said 100 %. Several verses share the words out at
 * the first word of each; a run of SPLIT_OFF_WORDS words or more beyond the
 * verse is its own segment, the Arabic and a note. `show: 'mushaf'` is for a
 * verse shown after the prose that quotes it (121), whose words are already
 * on the card in that prose: it shows the muṣḥaf's text.
 */
async function enrichQuran(
  segment: TranslatedSegment,
  place: SegmentPlace | null,
  deps: EnrichDeps,
  show: 'book' | 'mushaf' = 'book',
): Promise<TranslatedSegment[]> {
  // The words the segment stands on: the passage's own where it was placed,
  // otherwise the Arabic the model gave.
  const quoted = place && deps.sourceText !== undefined ? deps.sourceText.slice(place.start, place.end) : segment.arabic;
  const candidates = verseCandidates(segment, place, deps);

  // The first candidate whose text fits the words wins. A candidate with a
  // verse that could not be fetched cannot be checked, so when none fits and
  // one of them failed the segment says it could not be retrieved, as before
  // 119; only when every candidate was fetched and none fits does it say the
  // words do not match. A passage of several verses is shown only when every
  // one of them was fetched: a verse missing from the middle would leave its
  // words under no English, with nothing to say so.
  let unchecked: string | null = null;
  for (const candidate of candidates) {
    // A reference that names no verse this app can fetch (a model's
    // «38:32:33», or a range of more than MAX_RANGE_VERSES) cannot be checked
    // either: it is unchecked, not "does not match" (review of 8b9d364).
    if (!candidate.keys) {
      unchecked ??= candidate.reference;
      continue;
    }
    const verses = [];
    for (const key of candidate.keys) {
      const verse = await fetchVerse(deps.http, deps.storage, key, deps.quran);
      if (!verse) break;
      verses.push(verse);
    }
    if (verses.length < candidate.keys.length) {
      unchecked ??= candidate.reference;
      continue;
    }
    const fit = verseFit(quoted, verses.map((verse) => verse.arabic));
    if (!fit.fits || !fit.quotes.some(Boolean)) continue;
    // Only the verses the words quote: a detected range that reaches the
    // next āyah by a letter or two (FOUND_ISSUES 130) or a model's range
    // wider than the quotation names verses that are not on the page.
    const keys = candidate.keys;
    const shown = verses
      .map((verse, index) => ({ verse, key: keys[index], from: fit.firstWordOf[index], index }))
      .filter((_, index) => fit.quotes[index]);
    const { words, first, last } = fit;
    const splitBefore = first >= SPLIT_OFF_WORDS;
    const splitAfter = words.length - 1 - last >= SPLIT_OFF_WORDS;
    // A cut falls at a space: the bracket or full stop touching a word goes
    // with that word.
    const isSpace = (c: string | undefined) => c !== undefined && c.trim() === '';
    const back = (at: number) => {
      while (at > 0 && !isSpace(quoted[at - 1])) at--;
      return at;
    };
    const ahead = (at: number) => {
      while (at < quoted.length && !isSpace(quoted[at])) at++;
      return at;
    };
    const begin = splitBefore ? back(words[first].start) : 0;
    const finish = splitAfter ? ahead(words[last].end) : quoted.length;
    const startOf = (index: number) => (index === 0 ? begin : back(words[shown[index].from].start));
    const extra = (arabic: string): TranslatedSegment => ({
      type: 'prose',
      arabic: arabic.trim(),
      english: '',
      note: quranExtraWordsNote(shown.map((entry) => entry.key)),
    });
    const out: TranslatedSegment[] = [];
    if (show === 'book' && splitBefore) out.push(extra(quoted.slice(0, begin)));
    shown.forEach((entry, index) => {
      const arabic =
        show === 'mushaf'
          ? entry.verse.arabic
          : quoted.slice(startOf(index), index + 1 < shown.length ? startOf(index + 1) : finish).trim();
      // Part of a verse: the book's words and no English (FOUND_ISSUES 132).
      // A verse shown after the prose that quotes it (`mushaf`) is the whole
      // verse in the muṣḥaf's text, so its English is of the words it shows.
      if (show === 'book' && isVersePart(fit, entry.index)) {
        out.push(partOfVerse(segment, arabic, entry.key, entry.verse, index === 0 ? segment.note : undefined));
        return;
      }
      out.push({
        ...segment,
        arabic,
        english: entry.verse.english,
        source: 'quran.com',
        reference: entry.key,
        note: joinNotes(index === 0 ? segment.note : undefined, `English: ${entry.verse.translationName}.`),
      });
    });
    if (show === 'book' && splitAfter) out.push(extra(quoted.slice(finish)));
    return out;
  }

  if (unchecked !== null || candidates.length === 0) {
    return [
      {
        ...segment,
        // The words the segment stands on (122): the passage's own where it
        // was placed, otherwise the Arabic the model echoed.
        arabic: quoted,
        english: '',
        source: undefined,
        ...(unchecked !== null ? { reference: unchecked } : {}),
        note: joinNotes(segment.note, QURAN_UNAVAILABLE),
      },
    ];
  }
  const references = candidates.map((candidate) => candidate.reference);
  recordRetrieval({
    kind: 'quran',
    outcome: 'no-match',
    query: references.join('; '),
    summary: 'The words of the verse segment are not the text of any verse it was given, so no English is shown.',
    detail: [['words', quoted.slice(0, 80)]],
  });
  return [
    {
      ...segment,
      arabic: quoted,
      english: '',
      source: undefined,
      // The words are not this verse's, so no reference stands above them as
      // if they were; the note names the references they were checked against.
      reference: undefined,
      note: joinNotes(segment.note, quranMismatchNote(references)),
    },
  ];
}

/**
 * The ḥadīth a card finds these words to be, for a shared matn and sharḥ to
 * carry (retrieval/sealedHadith.ts). Null unless one was identified with
 * confidence.
 */
export async function identifyHadith(
  arabic: string,
  reference: string | undefined,
  deps: EnrichDeps,
): Promise<FoundHadith | null> {
  const shown = await enrichHadith({ type: 'hadith', arabic, english: '', reference }, deps);
  const found = identifiedAs.get(shown);
  return found ? { ...found, part: shown.partOf !== undefined } : null;
}

/** A quotation in a shared matn and sharḥ, from what the link carries and nowhere else. */
function sealedSegment(segment: TranslatedSegment, lookup: SealedHadithLookup): TranslatedSegment {
  const cited = segment.reference ? parseHadithReferences(segment.reference).map((ref) => ref.collection) : [];
  const found = lookup(segment.arabic, [...new Set(cited)]);
  const english = found ? composeEnglish(found.entry) : '';
  if (!found || english === '') {
    return { ...segment, english: '', source: undefined, note: joinNotes(segment.note, HADITH_NOT_SEALED) };
  }
  const { collection, entry, part } = found;
  const citation = hadithCitation(collection, entry);
  // Labelled as a match by the text is (`enrichHadithByText`). Whether the
  // model's number is near the entry's is not asked: it is always named as
  // the model's.
  const reference = citation ? `${collection}:${citation.number}` : (hadithJsonCollection(collection)?.displayName ?? collection);
  const notes = [
    segment.note,
    citation ? undefined : HADITH_BY_TEXT,
    !citation && segment.reference ? `The model cited ${segment.reference}.` : undefined,
  ];
  return identified(
    part
      ? partOfHadith(segment, reference, notes, hadithNameForPart(collection, citation?.number, citation !== null), english)
      : { ...segment, english, source: 'hadith-json', reference, note: joinNotes(...notes) },
    collection,
    entry,
  );
}

async function enrichHadith(
  segment: TranslatedSegment,
  deps: EnrichDeps,
): Promise<TranslatedSegment> {
  if (deps.sealedHadith) return sealedSegment(segment, deps.sealedHadith);

  // A takhrīj often names more than one collection ("Bukhārī 1; Muslim 1907").
  // Each is tried in the model's order; the first that yields English wins.
  const references = segment.reference ? parseHadithReferences(segment.reference) : [];

  // Text first (plan, Design 6): a match proved against the imported Arabic
  // beats a reference the model recalled, whichever provider recalled it.
  // An error in the text search (the resource list or a row read that throws,
  // or a fault in the matcher) falls back to the reference path rather than
  // failing the card: the translation is already paid for (review of
  // e23fe93). An index that will not load never gets here: loadHadithIndexes
  // leaves that collection out and reports it. Nor does this make a broken
  // store survivable — the reference path reads storage too.
  let byText: TranslatedSegment | null = null;
  // The collections the text search really searched and found no candidate
  // in: only for those may a note say "no ḥadīth in the imported X matched
  // this text" (review of 15bcf20).
  const noCandidateIn = new Set<string>();
  try {
    byText = await enrichHadithByText(segment, references, deps, noCandidateIn);
  } catch (error) {
    noCandidateIn.clear();
    recordRetrieval({
      kind: 'hadith',
      outcome: 'lookup-failed',
      query: segment.arabic.slice(0, 80),
      summary: 'The text search failed; the reference was tried instead.',
      detail: [['error', error instanceof Error ? error.message : String(error)]],
    });
  }
  if (byText) return byText;

  // A quotation too short for the text search, proved by the cited number
  // and the whole collection (docs/plans/hadith-short-quote.md). A match
  // comes before sunnah.com because it is a text proof, like the search above
  // (Q5). An ambiguity does not end the card: sunnah.com and the old
  // exact-number rule (`shortQuoteHolds`) still get their turn, and the
  // ambiguity is only the note when they too find nothing (owner's answer,
  // 2026-11-23, review of 13604c5; Q9: the existing paths stay). Any other
  // miss in an imported collection is kept for the note, too. A tie the cited
  // number broke (FOUND_ISSUES 135) is not an ambiguity: it ends here, as two
  // ḥadīth to pick from, before sunnah.com and the exact-number rule, as a
  // tie the text search broke ends before the reference path. Where the
  // exact-number rule would have confirmed one of the two, that one lies in
  // the window too and is offered first; measured on the owner's cards, no
  // segment that was identified before became a picker.
  const short = await enrichHadithByShortQuote(segment, references, deps, noCandidateIn);
  if (short.segment) return short.segment;

  // sunnah.com, by the cited number. A record is shown only if its Arabic
  // agrees with the segment's (FOUND_ISSUES 116, `sunnahRecordAgrees`): one
  // that does not is dropped, logged, and the next citation tried; the card
  // names it when nothing else gives English. Cached records are checked the
  // same way, so one saved before this check cannot slip past it.
  //
  // Not asked for a collection whose newest import is sunnah.com's own dump
  // (FOUND_ISSUES 149), as Mālik and Aḥmad are never asked: the import below
  // answers by sunnah.com's numbers, Muslim's letters and the Forty included,
  // and where it finds nothing, sunnah.com's record at the same number holds
  // the same Arabic. Asking first spent a request under the daily cap on
  // «Muslim 8» or a Forty number, which sunnah.com does not serve. The sheet
  // has the same rule (`lookupHadith`), unless sunnah.com is its preferred
  // source. What the card gives up for these collections: sunnah.com's later
  // edits to the English since the dump (the import's age is shown in
  // Settings), and sunnah.com's full Arabic over the book's.
  const resources = await deps.storage.listQulResources();
  const notAsked = (ref: HadithReference): boolean =>
    SUNNAH_COM_SKIPPED.has(ref.collection) || hadithResourceFor(resources, ref.collection)?.numbering === 'sunnah';
  let record: HadithRecord | null = null;
  const refused: string[] = [];
  for (const reference of references) {
    if (notAsked(reference)) continue;
    const fetched = await fetchHadith(deps.http, deps.storage, reference, deps.sunnahApiKey);
    if (!fetched || fetched.english === '') continue;
    if (!sunnahRecordAgrees(fetched, segment.arabic)) {
      const name = `${fetched.collection}:${fetched.number}`;
      refused.push(name);
      recordRetrieval({
        kind: 'hadith',
        outcome: 'no-match',
        query: segment.arabic.slice(0, 80),
        summary: `sunnah.com's ${name}, fetched by its cited number, does not agree with the text, so its English is not shown.`,
        detail: [
          ['agreement', shingleCount(agreement(segment.arabic, fetched.arabic))],
          ['reference', segment.reference ?? '(none)'],
        ],
      });
      continue;
    }
    record = fetched;
    break;
  }
  // Why sunnah.com gave nothing, where the card ends without English: a
  // refused record, or the app's daily count used up (sunnahLimits.ts). The
  // second only where a key is set and a citation is one sunnah.com is asked.
  // The cap is logged only where the card then ends without English
  // (`noEnglish`), so the log never blames it for a card that had its
  // English from elsewhere.
  const capped =
    !record &&
    deps.sunnahApiKey !== '' &&
    references.some((ref) => !notAsked(ref)) &&
    sunnahLimiter.capReached();
  const sunnahNotes = [...refused.map(sunnahRefusedNote), capped ? SUNNAH_CAP_NOTE : undefined];
  const noEnglish = <T,>(result: T): T => {
    if (capped) {
      recordRetrieval({
        kind: 'hadith',
        outcome: 'data-absent',
        query: segment.reference ?? segment.arabic.slice(0, 80),
        summary: 'sunnah.com was not asked: the app\'s daily count of requests is used up.',
        detail: [['reference', segment.reference ?? '(none)']],
      });
    }
    return result;
  };

  if (!record) {
    // The imported hadith-json collections, when there are any. The reference
    // is the model's and so is only a candidate; `findLocalHadith` confirms it
    // against the Arabic the segment carries before any English is returned.
    let local: LocalHadith | null = null;
    for (const reference of references) {
      local = await findLocalHadith(
        deps.storage,
        `${reference.collection}:${reference.number}`,
        segment.arabic,
      );
      if (local) break;
    }
    if (local) {
      // Renumbered to the dataset only where the entry's number is citable
      // (`entryCitable`: Riyāḍ, the Forty, or an entry of a sunnah.com
      // import); elsewhere the dataset's position is not (or not proven to
      // be) the standard number.
      const reference = local.citation ? `${local.collection}:${local.citation.number}` : segment.reference;
      // Three words confirmed at the cited number (`shortQuoteHolds`) are a
      // part of that ḥadīth like any other short quotation, so no English
      // (FOUND_ISSUES 115). A longer quotation confirmed by shingles is not
      // measured against the matn here and keeps the English (FOUND_ISSUES
      // 116).
      if (local.shortQuote && shortQuoteIsPart(local.entry.arabic, segment.arabic)) {
        recordRetrieval({
          kind: 'hadith',
          outcome: 'hit',
          query: segment.arabic.slice(0, 80),
          summary: `A short quotation found at the cited number in ${hadithJsonCollection(local.collection)?.displayName ?? local.collection}.`,
          detail: [
            ['matched', `${local.collection} position ${local.entry.number}`],
            ['shown', PART_SHOWN],
            ['reference', segment.reference ?? '(none)'],
          ],
        });
        return identified(
          partOfHadith(
            segment,
            reference,
            [segment.note],
            hadithNameForPart(local.collection, local.citation?.number, local.citable),
            local.english,
          ),
          local.collection,
          local.entry,
        );
      }
      return identified(
        {
          ...segment,
          english: local.english,
          source: 'hadith-json',
          reference,
        },
        local.collection,
        local.entry,
      );
    }
    // A cited collection is imported and still gave nothing: say why
    // (Design 7), and mention the key only where it would make a request
    // (Q6). Nothing cited is imported: the notes below, as before.
    if (short.miss) {
      recordRetrieval({
        kind: 'hadith',
        outcome: 'no-match',
        query: segment.arabic.slice(0, 80),
        summary: `No English from the imported ${short.miss.name}: ${short.miss.status}.`,
        detail: [['reference', segment.reference ?? '(none)']],
      });
      const keyWouldHelp =
        !deps.sunnahApiKey && references.some((ref) => !notAsked(ref));
      if (short.miss.status === 'ambiguous' && short.offers?.length) {
        return noEnglish(ambiguousOffer(
          segment,
          [segment.note, hadithImportedMissNote(short.miss), ...sunnahNotes, keyWouldHelp ? HADITH_KEY_WOULD_HELP : undefined, overrunNote(segment.arabic)],
          short.offers,
        ));
      }
      return noEnglish({
        ...segment,
        english: '',
        source: undefined,
        note: joinNotes(
          segment.note,
          hadithImportedMissNote(short.miss),
          ...sunnahNotes,
          keyWouldHelp ? HADITH_KEY_WOULD_HELP : undefined,
          overrunNote(segment.arabic),
        ),
      });
    }
    return noEnglish({
      ...segment,
      english: '',
      source: undefined,
      note: joinNotes(
        segment.note,
        // A sunnah.com key cannot help where every cited collection is one
        // sunnah.com is never asked for (Mālik, Aḥmad, or one imported from
        // its dump), nor in a sharḥ of a non-citable collection when the
        // model cited nothing: its numbers are never sent there. Say where
        // the English comes from instead.
        (references.length > 0 && references.every(notAsked)) ||
          (references.length === 0 && isNonCitable(deps.hadithScope))
          ? HADITH_IMPORT_ONLY
          : deps.sunnahApiKey
            ? // The specific reason sunnah.com gave nothing, where there is one.
              sunnahNotes.some(Boolean)
              ? undefined
              : HADITH_UNAVAILABLE
            : HADITH_NEEDS_KEY,
        ...sunnahNotes,
        overrunNote(segment.arabic),
      ),
    });
  }

  return {
    ...segment,
    // Prefer sunnah.com's Arabic when it has it; otherwise keep the source's.
    arabic: record.arabic || segment.arabic,
    english: record.english,
    source: 'sunnah.com',
    reference: `${record.collection}:${record.number}`,
    note: joinNotes(segment.note, record.grade ? `Grading: ${record.grade}.` : undefined),
  };
}

/** «3 of 12 shingles», or why there were none to try. */
function shingleCount(result: { hits: number; tried: number }): string {
  return result.tried === 0
    ? 'too short to check (under four words)'
    : `${result.hits} of ${result.tried} four-word shingles`;
}

/**
 * Whether the book's collection is one whose printed numbers are never sent
 * to sunnah.com (a sharḥ of one of the six main books). A question about how
 * the book's own numbers are routed, so it stays on the registry and not on
 * the import (plan step 3's decisions), as HadithSheet's `scopedMiss` does.
 */
function isNonCitable(slug: string | null | undefined): boolean {
  const collection = slug ? hadithJsonCollection(slug) : undefined;
  return collection !== undefined && !collection.citableNumbers;
}

/**
 * The collections to search, in priority order (Q3): the book's own, then
 * Bukhārī, Muslim, then the registry's order. The order is the matcher's
 * collection priority.
 *
 * The tiers below do more than limit what is loaded, and the plan's Design 6
 * said otherwise (review of e23fe93). A tier-1 answer can differ from one pass
 * over every collection: the matcher prefers the member with the longer chain
 * before the collection's rank, so a fuller copy in an unsearched collection
 * would have won; a family in an unsearched collection could have made the
 * answer ambiguous; and the posting cap and the candidate cut count only what
 * is searched. That is the intent — the book's own collection and the ones
 * the model named are the better evidence — but it is a choice, not a no-op.
 */
function priorityOrder(scope: string | null | undefined, imported: ReadonlySet<string>): string[] {
  const order = [scope, 'bukhari', 'muslim', ...HADITH_JSON_COLLECTIONS.map((c) => c.slug)];
  const out: string[] = [];
  for (const slug of order) if (slug && imported.has(slug) && !out.includes(slug)) out.push(slug);
  return out;
}

/** A candidate as a person would name it: with its number only where the entry's number is citable (`hadithCitation`). */
function describeCandidate(slug: string, entry: HadithJsonEntry | undefined): string {
  const collection = hadithJsonCollection(slug);
  if (!collection) return slug;
  const citation = entry ? hadithCitation(slug, entry) : null;
  return citation ? `${collection.displayName} ${citation.number}` : collection.displayName;
}

/**
 * The imported English for a `hadith` segment, found by its text (for a part
 * of the ḥadīth found, the segment with the part note and no English:
 * FOUND_ISSUES 115); null when
 * nothing is imported, nothing matched, the English is empty, or the match is
 * ambiguous while the model cited a collection that was not searched — the
 * caller then tries the references as before, sunnah.com included (the
 * owner's answer, 2026-11-22).
 *
 * Tier 1 searches the book's collection and the ones the model cited; tier 2,
 * only when tier 1 found nothing at all, every imported collection. Any other
 * ambiguous answer ends the search: it is returned as Arabic with a note,
 * never resolved by a recalled number.
 */
async function enrichHadithByText(
  segment: TranslatedSegment,
  references: readonly HadithReference[],
  deps: EnrichDeps,
  /**
   * Filled with every collection searched in a tier that found no candidate
   * at all; emptied when the search ends in null for another reason (an
   * ambiguity beside an unsearched citation, a match with no English), so a
   * later note never claims a search found nothing when it found something.
   */
  noCandidateIn: Set<string>,
): Promise<TranslatedSegment | null> {
  if (segment.arabic.trim() === '') return null;
  const imported = new Set(
    (await deps.storage.listQulResources())
      .filter((resource) => resource.kind === 'hadith-json' && resource.collection)
      .map((resource) => resource.collection as string),
  );
  if (imported.size === 0) return null;

  const all = priorityOrder(deps.hadithScope, imported);
  const cited = new Set(references.map((ref) => ref.collection));
  const first = all.filter((slug) => slug === deps.hadithScope || cited.has(slug));
  const tiers = first.length > 0 && first.length < all.length ? [first, all] : [all];
  // Each cited collection's numbering (plan step 3): a sunnah.com import
  // resolves a cited number through its `num:` row; a hadith-json import
  // takes it as the file's position.
  const numberings = new Map<string, HadithNumbering>();
  for (const ref of references) {
    if (!numberings.has(ref.collection)) numberings.set(ref.collection, await hadithNumberingFor(deps.storage, ref.collection));
  }
  const numberingOf = (slug: string) => numberings.get(slug) ?? POSITION_NUMBERING;
  // Where the cited collection's numbers do not line up with the file's, the
  // number may only break a tie, at the place it lands in the file
  // (FOUND_ISSUES 135, `tiebreak`).
  const hints = references
    .map((ref) => numberHintFor(ref.collection, Number(ref.number), numberingOf(ref.collection), { tiebreak: true }))
    .filter((hint): hint is NumberHint => hint !== undefined);

  for (const tier of tiers) {
    const loaded = await loadHadithIndexes(deps.storage, tier, undefined, (collection, error) =>
      recordRetrieval({
        kind: 'hadith',
        outcome: 'lookup-failed',
        query: `text index of ${collection}`,
        summary: 'The text index could not be loaded or built; that collection was not searched.',
        detail: [['error', error instanceof Error ? error.message : String(error)]],
      }),
    );
    if (loaded.length === 0) continue;
    const result = await searchHadithText(deps.storage, loaded, segment.arabic, { mode: 'segment', hints });
    const searchedSet = new Set(loaded.map((item) => item.index.collection));
    const searched = [...searchedSet].join(', ');

    // An ambiguity among what was searched does not contradict a citation of
    // a collection that was not (not imported, or failed to load): the old
    // reference path, sunnah.com included, gets its turn. The owner's answer,
    // 2026-11-22 (review of e23fe93): before text came first, such a card had
    // sunnah.com's English.
    if (result.ambiguous && references.some((ref) => !searchedSet.has(ref.collection))) {
      noCandidateIn.clear();
      return null;
    }

    if (result.ambiguous) {
      const named = result.contenders.map((candidate) =>
        describeCandidate(candidate.collection, result.entries.get(`${candidate.collection}:${candidate.number}`)),
      );
      recordRetrieval({
        kind: 'hadith',
        outcome: 'no-match',
        query: segment.arabic.slice(0, 80),
        summary: `More than one ḥadīth matches this text: ${named.join('; ')}.`,
        detail: [['searched', searched], ['reference', segment.reference ?? '(none)']],
      });
      // FOUND_ISSUES 137: the two closest contenders are offered to confirm,
      // each with its own English, and neither is shown until one is picked.
      // Not where a contender matched on little but the formula: «جاء رجل إلى
      // رسول الله فقال» opens two different ḥadīth of Riyāḍ and is in neither
      // a quotation of «لا تغضب» could be (123), and offering them would be
      // offering two wrong ḥadīth. Each must have matched MIN_MATN_WORDS words
      // past the narrative formula.
      const offers = result.contenders
        .map((candidate) => {
          if (candidate.proofWords < MIN_MATN_WORDS) return null;
          const entry = result.entries.get(`${candidate.collection}:${candidate.number}`);
          return entry ? hadithChoiceFor(candidate.collection, entry, candidate.entryEnd) : null;
        })
        .slice(0, HADITH_TIE_CHOICES);
      // Only where each of them has an English to show: offering one of two
      // because the other has none would read as a choice between them.
      // And only between two: where more contend, the words are a sentence
      // many ḥadīth share (the shahāda, the tahlīl, 123's 31), and the two
      // offered would most often both be others (measured on book 9260).
      if (result.contenders.length <= HADITH_TIE_CHOICES && offers.length > 0 && offers.every((choice) => choice !== null)) {
        return ambiguousOffer(segment, [segment.note, hadithAmbiguousNote(named)], offers as HadithChoice[]);
      }
      return {
        ...segment,
        english: '',
        source: undefined,
        note: joinNotes(segment.note, hadithAmbiguousNote(named)),
      };
    }

    const chosen = result.chosen;
    if (!chosen) {
      for (const slug of searchedSet) noCandidateIn.add(slug);
      continue;
    }
    const entry = result.entries.get(`${chosen.collection}:${chosen.number}`);
    const english = entry ? composeEnglish(entry) : '';
    if (english === '') {
      noCandidateIn.clear();
      return null;
    }

    const collection = hadithJsonCollection(chosen.collection);
    const citation = entry ? hadithCitation(chosen.collection, entry) : null;
    const citable = citation !== null;
    // The whole family, repetitions included: Bukhārī repeats a ḥadīth under
    // many numbers, and a citation of any of them is a citation of this one
    // (review of 07b207b).
    const members = result.family;
    const notes: (string | undefined)[] = [segment.note];
    let reference: string | undefined;
    if (citable) {
      reference = `${chosen.collection}:${citation.number}`;
    } else if (
      segment.reference &&
      references.some((ref) =>
        members.some(
          (member) =>
            member.collection === ref.collection &&
            nearCited(numberingOf(ref.collection), Number(ref.number), member.number),
        ),
      )
    ) {
      // The model named this ḥadīth's collection with a number within
      // NEIGHBOUR_WINDOW of one of the places the dataset has it (any member
      // of the family, repetitions included): the same proof the
      // number path accepts, so its citation stands. A number further off —
      // «Ṣaḥīḥ al-Bukhārī 9999» — is not shown above proved English; it falls
      // to the name and "The model cited …" below (owner's answer, 2026-11-22,
      // review of e23fe93).
      reference = segment.reference;
    } else {
      reference = collection?.displayName ?? chosen.collection;
      notes.push(HADITH_BY_TEXT);
      if (segment.reference) notes.push(`The model cited ${segment.reference}.`);
    }
    // A part of this ḥadīth is identified and named, with no English
    // (FOUND_ISSUES 115). `entry` is set here: its English was read above.
    const part = entry !== undefined && textMatchIsPart(chosen.coverageOfMatn, entry.arabic, segment.arabic);

    // Whether to stand behind the choice (FOUND_ISSUES 125), asked of a part
    // only: a whole ḥadīth shows its English as before. Not confident, the
    // part offers the candidates instead of the whole ḥadīth's English.
    let choices: HadithChoice[] | null = null;
    if (result.tiebroken && entry) {
      // FOUND_ISSUES 135: the words fit more than one ḥadīth and the cited
      // number chose. Offered to pick from, part or whole: a number that only
      // broke a tie does not open a ḥadīth's English by itself.
      choices = hadithChoicesFor(result, result.entries).slice(0, HADITH_TIE_CHOICES);
    } else if (part && entry) {
      const cited = await citedElsewhere(deps, references, segment.arabic, members, entry.arabic);
      if (!result.confident || cited) {
        choices = hadithChoicesFor(result, result.entries);
        // The cited entry is often offered already: in six of the ten wrong
        // choices measured the right entry is a near miss, in one a rival.
        // Added only when it is not, one per family, and never past the cap
        // (review of 4151902).
        const offered = [chosen, ...result.alternatives];
        const already = offered.some((candidate) => {
          if (candidate.collection === cited?.collection && candidate.number === cited.entry.number) return true;
          const arabic = result.entries.get(`${candidate.collection}:${candidate.number}`)?.arabic;
          return cited !== null && arabic !== undefined && sameFamily(arabic, cited.entry.arabic);
        });
        if (cited && !already) {
          const own = hadithChoiceFor(cited.collection, cited.entry, isnadEnd(foldForMatch(cited.entry.arabic).words));
          if (own) choices.splice(1, 0, own);
        }
        choices = choices.slice(0, HADITH_CHOICES_MAX);
      }
    }

    recordRetrieval({
      kind: 'hadith',
      outcome: 'hit',
      query: segment.arabic.slice(0, 80),
      summary: `Identified by its text in ${collection?.displayName ?? chosen.collection}.`,
      detail: [
        ['searched', searched],
        ['matched', `${chosen.collection} position ${chosen.number}`],
        ['coverage of the passage', chosen.coverage.toFixed(2)],
        ['coverage of the matn', chosen.coverageOfMatn.toFixed(2)],
        ['shown', choices ? CHOICES_SHOWN : part ? PART_SHOWN : WHOLE_SHOWN],
        ['confident', String(result.confident)],
        ['tie broken by the cited number', result.tiebroken ? 'yes' : 'no'],
        ['proof words', String(chosen.proofWords)],
        ['repetitions', String(result.repetitions)],
        ['also in', result.also.map((member) => member.collection).join(', ') || '(none)'],
        ['reference', segment.reference ?? '(none)'],
      ],
    });
    if (choices) return uncertainPartOfHadith(segment, [segment.note], choices);
    if (part && entry) {
      return identified(
        partOfHadith(segment, reference, notes, hadithNameForPart(chosen.collection, citation?.number, citable), english),
        chosen.collection,
        entry,
      );
    }
    const whole: TranslatedSegment = {
      ...segment,
      english,
      source: 'hadith-json',
      reference,
      note: joinNotes(...notes),
    };
    return entry ? identified(whole, chosen.collection, entry) : whole;
  }
  return null;
}

/**
 * The ḥadīth a short quotation is from, proved by a cited number
 * (`findShortQuote`): named in the part note with no English, or shown with
 * its English where the few words are its whole matn (FOUND_ISSUES 115).
 * Without a match the reference path runs.
 *
 * Each reference is tried in the model's order and the first match wins.
 * When none matched, `miss` is why the first cited collection that is
 * imported gave nothing (ambiguous, too common, too short, nothing near the
 * number, or a quotation long enough for the text search), for the reference
 * path's note if it too finds nothing (Design 7). An ambiguity no longer ends
 * the card (owner's answer, 2026-11-23), so whether another cited collection
 * was searched changes only the note, which stays true either way. A read
 * that fails is logged and counts as not searched: it gives no miss.
 */
async function enrichHadithByShortQuote(
  segment: TranslatedSegment,
  references: readonly HadithReference[],
  deps: EnrichDeps,
  noCandidateIn: ReadonlySet<string>,
): Promise<{ segment: TranslatedSegment | null; miss: ImportedMiss | null; offers?: HadithChoice[] }> {
  let miss: ImportedMiss | null = null;
  // FOUND_ISSUES 137: where the first ambiguous collection has a family where
  // the cited number lands, its nearest two, to offer if nothing else answers.
  let offers: HadithChoice[] | undefined;
  if (segment.arabic.trim() === '' || references.length === 0) return { segment: null, miss };
  for (const ref of references) {
    const cited = Number(ref.number);
    let search: ShortQuoteSearch;
    try {
      search = await findShortQuote(deps.storage, ref.collection, cited, segment.arabic, { tiebreak: true });
    } catch (error) {
      recordRetrieval({
        kind: 'hadith',
        outcome: 'lookup-failed',
        query: segment.arabic.slice(0, 80),
        summary: `The short-quotation search of ${ref.collection} failed; that reference counts as not searched.`,
        detail: [['error', error instanceof Error ? error.message : String(error)]],
      });
      continue;
    }
    const { result } = search;
    if (result.status === 'not-imported') continue;
    const collection = hadithJsonCollection(ref.collection);
    let numbering: HadithNumbering = POSITION_NUMBERING;
    try {
      numbering = await hadithNumberingFor(deps.storage, ref.collection);
    } catch {
      // The resource list could not be read: the position numbering, as before step 3.
    }
    const name = collection?.displayName ?? ref.collection;
    if (result.status !== 'matched') {
      // A quotation too long for this search was the text search's: its
      // note may say nothing matched only where that search really ran on
      // this collection and found no candidate (review of 15bcf20).
      if (result.status === 'too-long' && !noCandidateIn.has(ref.collection)) continue;
      if (result.status === 'ambiguous' && miss === null && result.offered?.length && tellingWords(segment.arabic) >= CONTEXT_PROOF_WORDS) {
        const offered = result.offered
          .slice(0, HADITH_TIE_CHOICES)
          .map((entry) => hadithChoiceFor(ref.collection, entry, isnadEnd(foldForMatch(entry.arabic).words)));
        // As for the text search's: each with an English, or none offered.
        if (offered.every((choice) => choice !== null)) offers = offered as HadithChoice[];
      }
      miss ??= {
        status: result.status,
        name,
        number: ref.number,
        entryCount: search.entryCount,
        // Whether the number path compared any text: a quotation that the
        // apparatus stripper cuts under four words has no shingle to compare
        // (FOUND_ISSUES 74), so nothing may be said about the ḥadīth at N.
        numberCompared: agreement(segment.arabic, '').tried > 0,
      };
      continue;
    }

    const english = composeEnglish(result.entry);
    if (english === '') continue;

    // Labelled as a text match is (enrichHadithByText): the matched number
    // where it is citable; the model's citation where a member of the family
    // lies within NEIGHBOUR_WINDOW of it; otherwise the collection's name.
    const notes: (string | undefined)[] = [segment.note];
    const citation = hadithCitation(ref.collection, result.entry);
    const citable = citation !== null;
    let reference: string | undefined;
    if (citable) {
      reference = `${ref.collection}:${citation.number}`;
    } else if (segment.reference && result.family.some((n) => nearCited(numbering, cited, n))) {
      reference = segment.reference;
    } else {
      reference = name;
      notes.push(hadithShortQuoteNote(name));
      if (segment.reference) notes.push(`The model cited ${segment.reference}.`);
    }
    // Three to five words are a part of nearly every ḥadīth they are found
    // in, and a part shows no English (FOUND_ISSUES 115). Measured all the
    // same, because a matn can be that short (`shortQuoteIsPart`).
    const part = shortQuoteIsPart(result.entry.arabic, segment.arabic);
    // Confident only where the citation is confirmed by the entry's own words
    // inside the collection's window (FOUND_ISSUES 125, decided for the owner
    // 2026-11-29). `chooseShortQuote` accepts no entry outside the window, so
    // today every match passes; the test is kept so that a wider search
    // cannot open a ḥadīth found far from its citation behind "Show the full
    // ḥadīth". Since FOUND_ISSUES 135 it may accept one whose words a second
    // family also holds (`tiebroken`), and that is never opened either: it is
    // offered beside the other (`tieChoices`).
    // The window the search drew, around where the cited number lands in the
    // import's numbering (plan step 3), from which `distance` is counted.
    const window = search.window;
    const confirmed = result.distance >= -window.behind && result.distance <= window.ahead;
    const choiceOf = (entry: typeof result.entry) =>
      hadithChoiceFor(ref.collection, entry, isnadEnd(foldForMatch(entry.arabic).words));
    // FOUND_ISSUES 135: the phrase is in more than one ḥadīth and the cited
    // number chose (`tiebroken`): the chosen and the nearest other one are
    // offered to pick from, part or whole.
    const tieChoices = result.tiebroken
      ? [result.entry, ...(result.rivals ?? [])]
          .slice(0, HADITH_TIE_CHOICES)
          .map(choiceOf)
          .filter((choice): choice is HadithChoice => choice !== null)
      : [];
    const shortChoice = part && !confirmed ? choiceOf(result.entry) : null;

    recordRetrieval({
      kind: 'hadith',
      outcome: 'hit',
      query: segment.arabic.slice(0, 80),
      summary: `Identified by a short quotation in ${name}.`,
      detail: [
        ['matched', `${ref.collection} position ${result.entry.number}`],
        ['distance from the cited number', String(result.distance)],
        ['shown', tieChoices.length > 0 || shortChoice ? CHOICES_SHOWN : part ? PART_SHOWN : WHOLE_SHOWN],
        ['tie broken by the cited number', result.tiebroken ? (result.rivals ?? []).map((rival) => rival.number).join(', ') : 'no'],
        ['family', result.family.join(', ')],
        ['rows read', String(search.rowsRead)],
        ['ms', String(search.ms)],
        ['reference', segment.reference ?? '(none)'],
      ],
    });
    return {
      segment: tieChoices.length > 0
        ? uncertainPartOfHadith(segment, [segment.note], tieChoices)
        : shortChoice
        ? uncertainPartOfHadith(segment, [segment.note], [shortChoice])
        : identified(
            part
              ? partOfHadith(segment, reference, notes, hadithNameForPart(ref.collection, citation?.number, citable), english)
              : { ...segment, english, source: 'hadith-json', reference, note: joinNotes(...notes) },
            ref.collection,
            result.entry,
          ),
      miss: null,
    };
  }

  return { segment: null, miss, offers };
}

/**
 * Replace a takhrīj segment's English with the table's rendering.
 *
 * Returns the segment unchanged when it is not a takhrīj, which is the ordinary
 * case. Exported so both translation paths use the same function rather than
 * two implementations that could drift.
 */
export function applyTakhrijTable(segment: TranslatedSegment): TranslatedSegment {
  const rendered = renderTakhrij(segment.arabic);
  if (!rendered) return segment;
  return { ...segment, english: rendered.english, source: 'takhrij-table' };
}

/**
 * Why the lookup may have missed, when the segment holds commentary after the
 * quotation (retrieval/quotationOverrun.ts). Only on the unavailable path: a
 * ḥadīth found anyway needs no such note.
 */
function overrunNote(arabic: string): string | undefined {
  const words = hadithQuotationOverrun(arabic);
  return words === null ? undefined : quotationOverrunNote(words);
}

function joinNotes(...parts: (string | undefined)[]): string | undefined {
  const kept = parts.filter((part): part is string => Boolean(part && part.trim()));
  return kept.length ? kept.join(' ') : undefined;
}
