import { transferHarakat } from '../lib/arabic';
import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import type { QuranIndex } from '../quran/quranIndex';
import { findLocalHadith, fromSunnahDump, hadithCitation, hadithJsonCollection, importedAttribution } from '../retrieval/hadithJson';
import { loadHadithIndexes, searchHadithText } from '../retrieval/hadithTextIndex';
import type {
  AppSettings,
  QuickTranslation,
  SegmentVowelling,
  TranslatedSegment,
  TranslationCard,
  TranslationUsage,
} from '../types';
import { geminiModelName } from './gemini';
import { checkTashkil, requestTashkil, tashkilAssemble, tashkilPieces, tashkilRequestTexts, type TashkilPiece } from './tashkil';
import { TranslationError } from './TranslationProvider';

// Vowelling on a translation card (docs/plans/reading-vowels.md): the card's
// Arabic shown again with harakāt, as a layer, from the best source each
// segment has. `Block.text` and the card's segments are never changed; what
// is accepted is stored beside them, on the card (`TranslationCard.vowels`),
// so it is fetched once, travels in the work backup and the tablet transfer
// with the card, and is shown in a shared chapter.
//
// Three sources, one per kind of segment, and a segment is never given
// another kind's:
//
//   * A verse: the bundled muṣḥaf's own vowelled words for exactly the words
//     the card quotes (`QuranIndex.vowelledQuote`, D3), labelled "muṣḥaf".
//     No model, no request; the match against the muṣḥaf is the proof.
//   * A ḥadīth: the Arabic of the source the card's ḥadīth came from — the
//     cached sunnah.com record, or the imported hadith-json entry confirmed
//     against the segment's text — laid on the card's own letters only when
//     those letters are one run of the source's, letter for letter
//     (`transferHarakat`, D4), labelled by the source. Otherwise plain, with
//     the reason. A ḥadīth is never sent to a model.
//   * Prose (and poetry): Reading mode's machine vowelling, the same request
//     and the same check (translation/tashkil.ts, D5), with the verses and
//     ḥadīth the reader knows of in the card's blocks cut out and never sent.
//     Each segment is checked on its own and kept or refused on its own.
//
// Only what is accepted is stored. A reason a segment is plain is the
// caller's to keep for the session (D2).

/** The three sources a segment can have, by its type. */
export type VowelKind = 'verse' | 'hadith' | 'prose';

export function vowelKindOf(segment: Pick<TranslatedSegment, 'type'>): VowelKind {
  return segment.type === 'quran' ? 'verse' : segment.type === 'hadith' ? 'hadith' : 'prose';
}

/**
 * The card's stored vowelling, by segment, that still holds: an entry is
 * shown only while its segment's Arabic is exactly the one it was made for.
 */
export function storedVowels(card: Pick<TranslationCard, 'segments' | 'vowels'>): Map<number, SegmentVowelling> {
  const shown = new Map<number, SegmentVowelling>();
  for (const entry of card.vowels ?? []) {
    if (card.segments[entry.segment]?.arabic === entry.arabic) shown.set(entry.segment, entry);
  }
  return shown;
}

/**
 * What a card shows of its stored vowelling under the reader's settings:
 * nothing while "Show vowelling (harakāt)" is off (D8). It only hides: the
 * card's `vowels` are left as they are.
 */
export function shownVowels(
  card: Pick<TranslationCard, 'segments' | 'vowels'>,
  settings: Pick<AppSettings, 'showVowelling'>,
): Map<number, SegmentVowelling> {
  return settings.showVowelling ? storedVowels(card) : new Map();
}

/**
 * Whether new vowelling may be asked for: the Experimental features switch
 * and its Machine vowelling switch (which decide whether anything is
 * requested), and Show vowelling (with display off there is nothing to show
 * a vowelling on, so nothing is asked).
 */
export function mayRequestVowels(
  settings: Pick<AppSettings, 'experimentalFeatures' | 'machineVowelling' | 'showVowelling'>,
): boolean {
  return settings.experimentalFeatures && settings.machineVowelling && settings.showVowelling;
}

/** The label under a vowelled segment: where its harakāt came from. */
export function vowellingLabel(entry: Pick<SegmentVowelling, 'source' | 'reference' | 'model' | 'fromDump'>): string {
  switch (entry.source) {
    case 'mushaf':
      return `Vowelled from the muṣḥaf${entry.reference ? `, ${entry.reference}` : ''}`;
    case 'hadith-json':
      return `Vowelled from ${importedAttribution(entry.fromDump)}${entry.reference ? `, ${entry.reference}` : ''}`;
    case 'sunnah.com':
      return `Vowelled from sunnah.com${entry.reference ? `, ${entry.reference}` : ''}`;
    case 'machine':
      // As Reading mode labels its vowelling (QuickTranslationView).
      return `Machine vowelling — harakāt added by ${entry.model ? `Gemini ${geminiModelName(entry.model)}` : 'a model'}, not the book’s`;
  }
}

/** A segment vowelled, or why it is left plain. */
export type VowelOutcome =
  | { ok: true; text: string; source: SegmentVowelling['source']; fromDump?: true; reference?: string; model?: string }
  | { ok: false; reason: string };

/** A verse segment, from the bundled muṣḥaf (D3). */
export function verseVowels(index: QuranIndex, segment: Pick<TranslatedSegment, 'arabic' | 'reference' | 'partOf'>): VowelOutcome {
  // A part names the verse it is of in `partOf` ("9:40"); a whole verse, in
  // `reference`. Either narrows the search to that verse.
  const found = index.vowelledQuote(segment.arabic, segment.partOf ?? segment.reference);
  if (!found) return { ok: false, reason: 'these words were not found in the muṣḥaf as the card quotes them, so they are shown as printed' };
  return { ok: true, text: found.text, source: 'mushaf', reference: found.reference };
}

/** Where a ḥadīth segment's Arabic can be read again, on this device. */
export type HadithVowelSource =
  | { ok: true; arabic: string; source: 'hadith-json' | 'sunnah.com'; fromDump?: true; reference: string }
  | { ok: false; reason: string };

/**
 * The Arabic of the source a ḥadīth segment's English came from (D4). Read
 * from what is on this device; nothing is fetched:
 *
 *   * from sunnah.com, whole or a part: the record cached under the
 *     segment's reference when the card was made;
 *   * from hadith-json, whole or a part: the imported entry that
 *     `findLocalHadith` confirms against the segment's text, near its
 *     reference; failing that, the entry the text search chooses with
 *     confidence over every imported collection (FOUND_ISSUES 160: a ḥadīth
 *     identified by its text, in a collection whose numbers are not
 *     citable, keeps the model's or the book's number, far from the
 *     dataset's position, or a reference in words `findLocalHadith` cannot
 *     read, so it was never found). The card stores no entry; the search is
 *     run again, without enrichment's tiers or hints, so where one ḥadīth is
 *     in several collections it may choose another copy than the one the
 *     English came from: it is labelled by the collection it chose, never by
 *     the segment's reference. Either way the letters must then agree
 *     (`hadithVowels`).
 *
 * A file converted from sunnah.com's dump is an import like hadith-json's
 * (docs/plans/sunnah-dump-import.md): read by the same two routes, named by
 * sunnah.com's number (`hadithCitation`) and labelled «sunnah.com (data
 * dump)» (`fromDump`).
 */
export async function hadithVowelSource(
  storage: StorageAdapter,
  segment: Pick<TranslatedSegment, 'arabic' | 'reference' | 'source' | 'wholeHadith'>,
): Promise<HadithVowelSource> {
  const reference = segment.reference?.trim() ?? '';
  // A whole ḥadīth from sunnah.com, or a part of one whose whole ḥadīth's
  // English is sunnah.com's (the step 2 review).
  if ((segment.source === 'sunnah.com' || segment.wholeHadith?.source === 'sunnah.com') && reference !== '') {
    const record = await storage.getHadith(reference);
    if (record && record.arabic.trim() !== '' && record.sourceId !== 'dorar') {
      return { ok: true, arabic: record.arabic, source: 'sunnah.com', reference };
    }
    return { ok: false, reason: 'the sunnah.com record it came from is not on this device, so it is shown as printed' };
  }
  const fromImport = segment.source === 'hadith-json' || segment.wholeHadith?.source === 'hadith-json';
  if (fromImport && reference !== '') {
    const local = await findLocalHadith(storage as StorageAdapter, reference, segment.arabic);
    if (local && local.entry.arabic.trim() !== '') {
      return {
        ok: true,
        arabic: local.entry.arabic,
        source: 'hadith-json',
        ...(fromSunnahDump(local.entry) ? { fromDump: true as const } : {}),
        // The citation, not the position: a dump entry's number is sunnah.com's (step 4).
        reference: local.citation ? `${local.collection}:${local.citation.number}` : reference,
      };
    }
  }
  if (fromImport) {
    const byText = await entryByText(storage, segment.arabic);
    if (byText) return byText;
  }
  return { ok: false, reason: 'no verified source’s Arabic for this ḥadīth is on this device, so it is shown as printed; a ḥadīth is never sent to a model' };
}

/**
 * The imported entry the text search chooses with confidence for `arabic`,
 * over every imported collection, as the card path's search reads a segment
 * (`mode: 'segment'`): its Arabic, and what it is: `collection:number` where
 * the entry has a citation (`hadithCitation`: sunnah.com's number for a dump
 * entry, the position for a hadith-json Riyāḍ or Forty), else the
 * collection's name alone,
 * as a part's note names it (review of 160). Null for no choice, an
 * ambiguity, or a choice the search does not stand behind (FOUND_ISSUES 125).
 * The first call in a session loads every imported collection's index (each
 * is then kept for the session; one imported before indexes existed is
 * built then, which takes seconds on the tablet).
 */
async function entryByText(
  storage: StorageAdapter,
  arabic: string,
): Promise<{ ok: true; arabic: string; source: 'hadith-json'; fromDump?: true; reference: string } | null> {
  if (arabic.trim() === '') return null;
  const collections = (await storage.listQulResources())
    .filter((resource) => resource.kind === 'hadith-json' && resource.collection)
    .map((resource) => resource.collection as string);
  if (collections.length === 0) return null;
  const loaded = await loadHadithIndexes(storage, collections);
  if (loaded.length === 0) return null;
  const result = await searchHadithText(storage, loaded, arabic, { mode: 'segment' });
  const chosen = result.chosen;
  if (!chosen || result.ambiguous || !result.confident) return null;
  const entry = result.entries.get(`${chosen.collection}:${chosen.number}`);
  if (!entry || entry.arabic.trim() === '') return null;
  const collection = hadithJsonCollection(chosen.collection);
  // Cited as the import cites it (sunnah-dump plan step 4): sunnah.com's number
  // for a dump entry, the position for a hadith-json Riyāḍ or Forty, else the name.
  const citation = hadithCitation(chosen.collection, entry);
  const reference = citation ? `${chosen.collection}:${citation.number}` : (collection?.displayName ?? chosen.collection);
  return { ok: true, arabic: entry.arabic, source: 'hadith-json', ...(fromSunnahDump(entry) ? { fromDump: true as const } : {}), reference };
}

/** A ḥadīth segment, from its source's Arabic, only when the letters agree (D4). */
export function hadithVowels(segment: Pick<TranslatedSegment, 'arabic'>, found: HadithVowelSource): VowelOutcome {
  if (!found.ok) return found;
  const laid = transferHarakat(segment.arabic, found.arabic);
  if (!laid.ok) {
    return { ok: false, reason: `${laid.reason} (${found.source === 'hadith-json' ? importedAttribution(found.fromDump) : 'sunnah.com'}, ${found.reference}), so it is shown as printed; a ḥadīth is never sent to a model` };
  }
  return { ok: true, text: laid.text, source: found.source, ...(found.fromDump ? { fromDump: true as const } : {}), reference: found.reference };
}

/** One prose segment as it would be sent: its pieces, and the texts of its prose pieces. */
export interface ProsePlan {
  index: number;
  pieces: TashkilPiece[];
  texts: string[];
}

/** Fewest letters of scripture worth looking for in a segment. */
const MIN_SCRIPTURE_LETTERS = 4;

/** A letter, for finding scripture in a segment: the hamza and the Arabic letters. */
const SCRIPTURE_LETTER = /[ء-غف-يٱ-ۓ]/;
/** A mark that belongs to the letter before it, so a range ends after it. */
const TRAILING_MARK = /[ؐ-ًؚ-ٰٟۖ-ۭ]/;
/** Letters that the model's echo of the Arabic may write otherwise than the book. */
const LETTER_FOLD: Record<string, string> = { 'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا', 'ى': 'ي', 'ة': 'ه', 'ؤ': 'و', 'ئ': 'ي' };

/** A text's letters, folded one for one (LETTER_FOLD), each with its offset in the text. */
function lettersOf(text: string): { letters: string; at: number[] } {
  let letters = '';
  const at: number[] = [];
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;
    if (!SCRIPTURE_LETTER.test(char)) continue;
    letters += LETTER_FOLD[char] ?? char;
    at.push(index);
  }
  return { letters, at };
}

/**
 * Where scripture stands in a segment: each occurrence of each text in
 * `scripture` (the verses and ḥadīth the reader knows of in the card's
 * blocks, as the blocks print them), and a text that runs over the segment's
 * start or end (a verse cut between a verse segment and this one): its part
 * at either end.
 *
 * Found by their letters, not their characters (the step 2 review): a card's
 * segments hold the model's echo of the Arabic, which may differ from the
 * block's text in harakāt, hamza seats, brackets, punctuation or spacing, and
 * a verse missed by an exact search would be sent to the model as prose. So
 * both sides are reduced to their letters (LETTER_FOLD), matched there, and
 * mapped back to the segment's offsets; a range ends after its last letter's
 * marks.
 */
export function scriptureRangesIn(text: string, scripture: readonly string[]): { start: number; end: number }[] {
  const { letters, at } = lettersOf(text);
  const endAfter = (letter: number) => {
    let end = at[letter]! + 1;
    while (end < text.length && TRAILING_MARK.test(text[end]!)) end++;
    return end;
  };
  const ranges: { start: number; end: number }[] = [];
  for (const raw of scripture) {
    const piece = lettersOf(raw).letters;
    if (piece.length < MIN_SCRIPTURE_LETTERS) continue;
    for (let found = letters.indexOf(piece); found !== -1; found = letters.indexOf(piece, found + 1)) {
      ranges.push({ start: at[found]!, end: endAfter(found + piece.length - 1) });
    }
    // Its end at the segment's start, its start at the segment's end: the
    // longest such overlap, if it is long enough to mean anything.
    for (let length = Math.min(piece.length - 1, letters.length); length >= MIN_SCRIPTURE_LETTERS; length--) {
      if (letters.startsWith(piece.slice(piece.length - length))) {
        ranges.push({ start: 0, end: endAfter(length - 1) });
        break;
      }
    }
    for (let length = Math.min(piece.length - 1, letters.length); length >= MIN_SCRIPTURE_LETTERS; length--) {
      if (letters.endsWith(piece.slice(0, length))) {
        ranges.push({ start: at[letters.length - length]!, end: text.length });
        break;
      }
    }
  }
  return ranges;
}

/** The card's prose segments that need a vowelling, cut as they would be sent (D5). */
export function prosePlans(segments: readonly TranslatedSegment[], wanted: readonly number[], scripture: readonly string[]): ProsePlan[] {
  return wanted
    .filter((index) => segments[index] && vowelKindOf(segments[index]!) === 'prose')
    .map((index) => {
      const pieces = tashkilPieces(segments[index]!.arabic, scriptureRangesIn(segments[index]!.arabic, scripture));
      return { index, pieces, texts: tashkilRequestTexts(pieces) };
    })
    .filter((plan) => plan.texts.length > 0);
}

/** What one prose request came to: each segment kept or refused, and what it cost. */
export interface ProseVowels {
  outcomes: Map<number, VowelOutcome>;
  usage: TranslationUsage | null;
}

/**
 * The card's prose segments vowelled in one request, all their pieces in one
 * list, through Reading mode's `requestTashkil`; each segment assembled and
 * checked on its own (`checkTashkil`: its own letters, its harakāt kept, no
 * letter given two vowels). An error of the request (TranslationError)
 * refuses every segment with its message and keeps the usage it carries, so
 * a stopped reply is still counted.
 */
export async function vowelProse(
  apiKey: string,
  segments: readonly TranslatedSegment[],
  plans: readonly ProsePlan[],
): Promise<ProseVowels> {
  const outcomes = new Map<number, VowelOutcome>();
  if (plans.length === 0) return { outcomes, usage: null };
  const texts = plans.flatMap((plan) => plan.texts);
  let result;
  try {
    result = await requestTashkil({ apiKey, texts });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    for (const plan of plans) outcomes.set(plan.index, { ok: false, reason });
    return { outcomes, usage: error instanceof TranslationError ? error.usage : null };
  }
  if (result.texts.length !== texts.length) {
    for (const plan of plans) outcomes.set(plan.index, { ok: false, reason: 'the model gave back a different number of pieces' });
    return { outcomes, usage: result.usage };
  }
  let next = 0;
  for (const plan of plans) {
    const vowelled = tashkilAssemble(plan.pieces, result.texts.slice(next, next + plan.texts.length));
    next += plan.texts.length;
    const original = segments[plan.index]!.arabic;
    const check = vowelled === null ? { ok: false as const, reason: 'the model gave back a different number of pieces' } : checkTashkil(original, vowelled);
    outcomes.set(plan.index, check.ok && vowelled !== null ? { ok: true, text: vowelled, source: 'machine', model: result.model } : { ok: false, reason: check.ok ? 'it could not be assembled' : check.reason });
  }
  return { outcomes, usage: result.usage };
}

/** Everything vowelling a card needs from outside it. */
export interface CardVowelDeps {
  storage: StorageAdapter;
  quran: () => Promise<QuranIndex>;
  /** The verse and ḥadīth texts in the card's blocks, as printed (D5). */
  scripture: readonly string[];
  /** Null: no Gemini key. */
  apiKey: string | null;
  online: boolean;
  /** The book's verse and ḥadīth entities have loaded; prose waits for them. */
  entitiesLoaded: boolean;
  /** Prose segments refused earlier this session: not asked again (D2). */
  refused: ReadonlySet<number>;
  now: () => number;
}

/** What vowelling a card came to: its new `vowels`, the reasons for what is plain, and any usage to count. */
export interface CardVowelResult {
  vowels: SegmentVowelling[];
  notes: Map<number, string>;
  /** Set when a prose request was made (counted in the session line, as Reading mode's is). */
  usage: TranslationUsage | null;
  requested: boolean;
}

/**
 * Vowel what a card is missing: each segment without a stored vowelling that
 * still holds, from its own source. Verses and ḥadīth first (local, free),
 * then the prose in one request where a key, a connection and the book's
 * entities allow. The card's existing entries that still hold are kept;
 * nothing else of the card is touched.
 */
export async function vowelCard(card: TranslationCard, deps: CardVowelDeps): Promise<CardVowelResult> {
  const kept = storedVowels(card);
  const vowels: SegmentVowelling[] = [...kept.values()];
  const notes = new Map<number, string>();
  const missing = card.segments.map((_, index) => index).filter((index) => !kept.has(index) && /[ء-ي]/.test(card.segments[index]!.arabic));
  const accept = (index: number, outcome: VowelOutcome) => {
    if (outcome.ok) {
      vowels.push({
        segment: index,
        arabic: card.segments[index]!.arabic,
        text: outcome.text,
        source: outcome.source,
        ...(outcome.fromDump ? { fromDump: true as const } : {}),
        ...(outcome.reference ? { reference: outcome.reference } : {}),
        ...(outcome.model ? { model: outcome.model } : {}),
        createdAt: deps.now(),
      });
    } else notes.set(index, outcome.reason);
  };

  let quran: QuranIndex | null = null;
  for (const index of missing) {
    const segment = card.segments[index]!;
    const kind = vowelKindOf(segment);
    if (kind === 'verse') {
      try {
        quran ??= await deps.quran();
        accept(index, verseVowels(quran, segment));
      } catch {
        notes.set(index, 'the bundled muṣḥaf did not load, so it is shown as printed');
      }
    } else if (kind === 'hadith') {
      accept(index, hadithVowels(segment, await hadithVowelSource(deps.storage, segment)));
    }
  }

  const prose = missing.filter((index) => vowelKindOf(card.segments[index]!) === 'prose' && !deps.refused.has(index));
  let usage: TranslationUsage | null = null;
  let requested = false;
  if (prose.length > 0) {
    const why = !deps.entitiesLoaded
      ? 'the book’s verses and ḥadīth are still loading; press Vowels again in a moment'
      : deps.apiKey === null
        ? 'machine vowelling needs a Gemini API key (Settings)'
        : !deps.online
          ? 'machine vowelling needs a connection'
          : null;
    if (why !== null) {
      for (const index of prose) notes.set(index, why);
    } else {
      const plans = prosePlans(card.segments, prose, deps.scripture);
      if (plans.length > 0) {
        requested = true;
        const result = await vowelProse(deps.apiKey!, card.segments, plans);
        usage = result.usage;
        for (const [index, outcome] of result.outcomes) accept(index, outcome);
      }
    }
  }
  vowels.sort((a, b) => a.segment - b.segment);
  return { vowels, notes, usage, requested };
}

/**
 * The vowelling a kept quick translation brings to its card (D7): the
 * paragraph's accepted machine vowelling laid on each prose segment the
 * paragraph's letters hold, by the same letter-for-letter `transferHarakat`.
 * Verses and ḥadīth were left as printed in Reading mode, so they bring
 * nothing; the card vowels them from their sources when Vowels is pressed.
 */
export function vowelsFromQuick(row: Pick<QuickTranslation, 'segments' | 'vowelling'>): SegmentVowelling[] {
  const vowelling = row.vowelling;
  if (!vowelling) return [];
  const vowels: SegmentVowelling[] = [];
  row.segments.forEach((segment, index) => {
    if (vowelKindOf(segment) !== 'prose' || !/[ء-ي]/.test(segment.arabic)) return;
    const laid = transferHarakat(segment.arabic, vowelling.text);
    // Only where the model's harakāt are really there: a segment whose words
    // the paragraph's vowelling left as printed (a verse in the prose) brings
    // nothing new.
    if (!laid.ok || laid.text === segment.arabic) return;
    vowels.push({ segment: index, arabic: segment.arabic, text: laid.text, source: 'machine', model: vowelling.model, createdAt: vowelling.createdAt });
  });
  return vowels;
}
