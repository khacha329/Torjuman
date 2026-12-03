import type { HadithChoice, HadithExcerpt, HadithJsonEntry, TranslatedSegment } from '../types';
import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import { BOOK_NUMBER, HADITH_JSON_COLLECTIONS, hadithResourceFor } from './hadithJson';
import { stripApparatus } from './sharh';
import { foldForMatch, isnadEnd } from './hadithText';

// ---------------------------------------------------------------------------
// The verified excerpt of a part (FOUND_ISSUES 138): what the app does around
// the model's choice, none of which reaches a model.
//
// The owner's order of 2026-11-30, item 3: "the model picks the sentence span
// of the verified English that matches the quoted Arabic; accept it only as a
// verbatim substring; show it inline labelled "excerpt from <collection>
// <number>"; the full ḥadīth stays behind the toggle. The model selects, never
// writes."
//
// So the app cuts the published English into numbered sentences here, a model
// answers with the numbers of the first and the last (translation/
// hadithExcerpt.ts), and the app takes its own slice of the English between
// them. Nothing a model writes is shown: an answer is two integers. The
// slice is then checked: it must be a verbatim part of the English, not all
// of it, neither much longer nor much shorter than the quotation can account
// for, and where the quoted words lie in the ḥadīth's Arabic.
//
// The dataset (hadith-json) gives each ḥadīth's English and Arabic whole, not
// sentence by sentence, so "where the quoted words lie" is measured by share:
// the quoted words' place in the Arabic matn, as a fraction of its words,
// against each sentence's place in the English after the narrator's line, as
// a fraction of its characters. Near, not exact: measured over the whole
// entry in phase 1, on 0b106p's iḥsān quotation of Riyāḍ 60 it gave sentences
// 13–14 of 22 where 13 alone is right, and, after the chain, on the owner's
// «أخبرني عن الإسلام» in Muslim the right sentence ended 0.09 before it. So it
// is a check with slack (PLACE_SLACK of the text either side), never the
// choice itself; it refuses only a choice far from the quoted words
// (FOUND_ISSUES 138 has the live counts).
// ---------------------------------------------------------------------------

/** One sentence of a composed English: its offsets, end exclusive. */
export interface ExcerptUnit {
  start: number;
  end: number;
}

/** A ḥadīth's English cut into sentences, and how many of them are the narrator's line. */
export interface ExcerptUnits {
  /** Exactly `composeEnglish(entry)`. */
  english: string;
  units: ExcerptUnit[];
  /** 1 where the entry has a narrator line (always the first unit), else 0. */
  narratorUnits: number;
}

/** `composeEnglish`'s own tidying, so the offsets below index the very string it composes. */
function tidy(input: string): string {
  return input
    .replace(/\s+/g, ' ')
    .replace(/\s+\.+$/, '')
    .trim();
}

// A sentence ends at . ! or ? (and any closing quotation marks or brackets
// after it) where a space and then a capital, a digit or an opening quotation
// mark follow. Not after an abbreviation the dataset's English uses inside a
// sentence («(i.e., the Day of Resurrection)»), nor after a single capital
// (an initial). Not at «;» or a comma: the owner asked for the sentence span
// (DECISIONS, "Decided for 138"), and a clause cut there was measured to
// halve the excerpt only where a sentence lists several things.
const SENTENCE_END = /([.!?]+["”’')\]]*)\s+(?=["“‘(\[]?[A-Z0-9'])/g;
const ABBREVIATION = /(?:\b(?:i\.e|e\.g|viz|cf|etc|Mr|Dr|St|No|vol|p|pp|ch|ibid|lit)|\b[A-Z])\.$/;

/**
 * The entry's English as `composeEnglish` joins it, cut into sentences: the
 * narrator line («Abū Hurairah (May Allah be pleased with him) reported:»),
 * which is never the rendering of a quotation, is a unit of its own, then the
 * text's sentences in order.
 */
export function excerptUnits(entry: Pick<HadithJsonEntry, 'narrator' | 'text'>): ExcerptUnits {
  const narrator = tidy(entry.narrator ?? '');
  const text = tidy(entry.text ?? '');
  const english = [narrator, text].filter(Boolean).join(' ');
  const units: ExcerptUnit[] = [];
  let base = 0;
  if (narrator) {
    units.push({ start: 0, end: narrator.length });
    base = narrator.length + 1;
  }
  if (!text) return { english, units, narratorUnits: units.length };
  let from = 0;
  SENTENCE_END.lastIndex = 0;
  for (let match = SENTENCE_END.exec(text); match; match = SENTENCE_END.exec(text)) {
    const end = match.index + match[1].length;
    if (ABBREVIATION.test(text.slice(Math.max(0, end - 8), end))) continue;
    units.push({ start: base + from, end: base + end });
    from = end + (match[0].length - match[1].length);
  }
  units.push({ start: base + from, end: base + text.length });
  return { english, units, narratorUnits: narrator ? 1 : 0 };
}

/** The quotation's words as a short quotation and a confirmation fold them: the book's number and apparatus off. */
export function quotationWords(quotation: string): string[] {
  return foldForMatch(stripApparatus(quotation.replace(BOOK_NUMBER, ''))).words;
}

/** Entry words further apart than this break a run of the quotation's words in it. */
const PLACE_GAP = 6;

/**
 * Where the quoted words lie in the entry's Arabic, as fractions of its matn
 * (its folded words after the chain, `isnadEnd`, unless the words are in the
 * chain): the longest common subsequence of the two, and of its matched words
 * the longest run with no gap over PLACE_GAP. Null where under half the
 * quotation's words are found in such a run: a quotation the search, a short
 * quotation or the owner put in this ḥadīth is there almost word for word,
 * so less than that is not a place to check against.
 *
 * The matn, not the whole entry: the English renders the chain as one
 * narrator's line, and Muslim's file prints whole chains, 44 words of 328 on
 * the ḥadīth of Jibrīl, which put the owner's «أخبرني عن الإسلام» at 0.62 of
 * the entry and its sentence at 0.47 of the English (measured live,
 * FOUND_ISSUES 138).
 */
export function quotationPlace(quotation: string, entryArabic: string): { from: number; to: number } | null {
  const quoted = quotationWords(quotation);
  const entry = foldForMatch(entryArabic).words;
  const m = quoted.length;
  const n = entry.length;
  if (m === 0 || n === 0) return null;
  const table = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      table[i][j] = quoted[i] === entry[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const at: number[] = [];
  for (let i = 0, j = 0; i < m && j < n; ) {
    if (quoted[i] === entry[j]) {
      at.push(j);
      i++;
      j++;
    } else if (table[i + 1][j] >= table[i][j + 1]) i++;
    else j++;
  }
  let best: number[] = [];
  let run: number[] = [];
  for (const j of at) {
    run = run.length > 0 && j - run[run.length - 1] > PLACE_GAP ? [j] : [...run, j];
    if (run.length > best.length) best = run;
  }
  if (best.length * 2 < m) return null;
  const chain = isnadEnd(entry);
  const start = best[0] >= chain && chain < n ? chain : 0;
  return { from: (best[0] - start) / (n - start), to: (best[best.length - 1] + 1 - start) / (n - start) };
}

/**
 * How far, as a share of the text, a chosen sentence may lie from the
 * quotation's place and still be taken for it: the two texts are not aligned,
 * and a translation runs longer in some places than others. On the owner's
 * ḥadīth of Jibrīl in Muslim the right sentence ended 0.09 before the place,
 * measured after the chain and the narrator's line (FOUND_ISSUES 138).
 */
export const PLACE_SLACK = 0.15;

/**
 * The sentences after the narrator's line whose share of that text overlaps
 * the quotation's share of the matn, widened by `slack` either side; where
 * none does (a place between two sentences), the one at its middle.
 */
export function placeWindow(cut: ExcerptUnits, place: { from: number; to: number }, slack = 0): { first: number; last: number } {
  const first = Math.min(cut.narratorUnits, cut.units.length - 1);
  const base = cut.units[first].start;
  const length = cut.english.length - base || 1;
  const share = (offset: number) => (offset - base) / length;
  const hit = cut.units.flatMap((unit, index) =>
    index >= first && share(unit.end) > place.from - slack && share(unit.start) < place.to + slack ? [index] : [],
  );
  if (hit.length > 0) return { first: hit[0], last: hit[hit.length - 1] };
  const middle = (place.from + place.to) / 2;
  const index = cut.units.findIndex((unit, at) => at >= first && share(unit.end) >= middle);
  const at = index < 0 ? cut.units.length - 1 : index;
  return { first: at, last: at };
}

/**
 * English words an excerpt may have for each quoted Arabic word, beyond its
 * longest sentence. Riyāḍ's English has 1.49 words for each Arabic word at
 * the median and 2.15 at the 95th centile (phase 1 of 138, over all 1,896
 * entries); the longest sentence is added because a sentence holding a few
 * quoted words is still one sentence (B: eleven quoted words, a sentence of
 * 54 that lists the five pillars).
 */
export const EXCERPT_WORDS_PER_QUOTED_WORD = 2.5;

/**
 * Fewest English words an excerpt may have for each quoted Arabic word. The
 * dataset's English has 1.05 words for each Arabic word at its 10th centile,
 * so a slice of under half the quotation's length cannot render all of it.
 * Measured live (FOUND_ISSUES 138): a card quoting 470 words of a long story
 * in Muslim was given three sentences by Haiku and the last one by Gemini,
 * each a true part of the quotation and neither the whole of it; no excerpt
 * of a shorter quotation fell under 0.88 of it.
 */
export const EXCERPT_MIN_WORDS_PER_QUOTED_WORD = 0.5;

/** Why a model's choice was not shown. */
export type ExcerptRejection = 'out-of-range' | 'narrator-only' | 'whole' | 'too-long' | 'too-short' | 'elsewhere' | 'not-placed' | 'not-verbatim';

/** What each rejection means, for the retrieval log. */
export const EXCERPT_REJECTIONS: Record<ExcerptRejection, string> = {
  'out-of-range': 'the sentence numbers given are not sentences of this English',
  'narrator-only': 'only the narrator’s line was chosen',
  whole: 'the whole English was chosen, which the toggle already shows',
  'too-long': 'more sentences than the quoted words can account for',
  'too-short': 'too few sentences to hold the rendering of every quoted word',
  elsewhere: 'not where the quoted words lie in the ḥadīth’s Arabic',
  'not-placed': 'the quoted words could not be placed in the ḥadīth’s Arabic',
  'not-verbatim': 'the slice is not a verbatim part of the published English',
};

const wordsIn = (text: string) => text.split(' ').filter(Boolean).length;

/**
 * A model's choice of sentences, checked: the app's slice of the published
 * English, or why not. `first` and `last` are 0-based. Nothing is normalised:
 * the slice is taken from `cut.english`, the very string the card stores as
 * the whole ḥadīth's English (`composeEnglish`, which collapsed runs of
 * white space to one space, trimmed the ends and dropped a trailing « .» when
 * it was composed), and only its own ends are trimmed.
 */
export function checkExcerpt(
  cut: ExcerptUnits,
  quotation: string,
  entryArabic: string,
  first: number,
  last: number,
): { ok: true; english: string } | { ok: false; reason: ExcerptRejection } {
  const count = cut.units.length;
  if (!Number.isInteger(first) || !Number.isInteger(last) || first < 0 || last < first || last >= count) {
    return { ok: false, reason: 'out-of-range' };
  }
  if (last < cut.narratorUnits) return { ok: false, reason: 'narrator-only' };
  if (first <= cut.narratorUnits && last === count - 1) return { ok: false, reason: 'whole' };
  const english = cut.english.slice(cut.units[first].start, cut.units[last].end).trim();
  if (english === '' || !cut.english.includes(english)) return { ok: false, reason: 'not-verbatim' };
  const longest = Math.max(...cut.units.slice(first, last + 1).map((unit) => wordsIn(cut.english.slice(unit.start, unit.end))));
  const quoted = quotationWords(quotation).length;
  if (wordsIn(english) > EXCERPT_WORDS_PER_QUOTED_WORD * quoted + longest) return { ok: false, reason: 'too-long' };
  if (wordsIn(english) < EXCERPT_MIN_WORDS_PER_QUOTED_WORD * quoted) return { ok: false, reason: 'too-short' };
  const place = quotationPlace(quotation, entryArabic);
  if (!place) return { ok: false, reason: 'not-placed' };
  const window = placeWindow(cut, place, PLACE_SLACK);
  if (last < window.first || first > window.last) return { ok: false, reason: 'elsewhere' };
  return { ok: true, english };
}

/**
 * `${collection}:${number}|${folded quotation}`: an excerpt asked for once is
 * not asked again for the same words. An entry of sunnah.com's dump is keyed
 * by its `urn` («muslim:u5029|…», plan step 5), not by its position, so an
 * excerpt chosen under one import's numbering is never reused for the ḥadīth
 * at that position in another.
 */
export function excerptKey(collection: string, number: number, quotation: string, urn?: number): string {
  return `${collection}:${urn !== undefined ? `u${urn}` : number}|${quotationWords(quotation).join(' ')}`;
}

/** The label over an excerpt: «Excerpt from Riyāḍ aṣ-Ṣāliḥīn 60», «Excerpt from a ḥadīth of Ṣaḥīḥ al-Bukhārī». */
export function hadithExcerptLabel(name: string): string {
  return `Excerpt from ${name}`;
}

/**
 * The quiet line under an excerpt: who chose the sentences, and that it wrote
 * none of them (the owner's "The model selects, never writes"). The English
 * itself carries the dataset's chip.
 */
export function hadithExcerptChosenBy(model: string): string {
  return `The sentences of its published English that hold the quoted words, chosen by ${model}, which wrote none of them.`;
}

/**
 * The entry a candidate names, from its name and position as
 * `hadithChoiceFor` made them («Riyāḍ aṣ-Ṣāliḥīn 580»; «a ḥadīth of Ṣaḥīḥ
 * al-Bukhārī» at position N in the file; «Ṣaḥīḥ Muslim 8a» with its position
 * in `at`, plan step 4). Null for a candidate from sunnah.com (on device),
 * which has no imported entry to cut.
 */
export function choiceEntry(choice: Pick<HadithChoice, 'name' | 'position' | 'source' | 'at'>): { collection: string; number: number } | null {
  if (choice.source !== 'hadith-json') return null;
  for (const collection of HADITH_JSON_COLLECTIONS) {
    if (choice.at !== undefined && choice.name.startsWith(`${collection.displayName} `)) {
      return { collection: collection.slug, number: choice.at };
    }
    if (choice.position !== undefined && choice.name === `a ḥadīth of ${collection.displayName}`) {
      return { collection: collection.slug, number: choice.position };
    }
    const cited = choice.name.startsWith(`${collection.displayName} `) ? choice.name.slice(collection.displayName.length + 1) : '';
    if (choice.position === undefined && /^\d+$/.test(cited)) return { collection: collection.slug, number: Number(cited) };
  }
  return null;
}

/** One imported entry by its collection and number, or null. */
export async function readHadithEntry(storage: StorageAdapter, collection: string, number: number): Promise<HadithJsonEntry | null> {
  const resource = hadithResourceFor(await storage.listQulResources(), collection);
  if (!resource) return null;
  const row = await storage.getQulEntry(resource.id, `${collection}:${number}`);
  return row?.value.t === 'hadith-json' ? row.value : null;
}

/**
 * The excerpt a segment shows, with the ḥadīth it names: a confident part's
 * own, or the picked candidate's. Only one that still lies, word for word, in
 * the English it was cut from, so a card edited elsewhere never shows words
 * that are not the published English.
 */
export function shownExcerpt(
  segment: TranslatedSegment,
): { excerpt: HadithExcerpt; name: string; picked: boolean; fromDump?: true } | null {
  if (segment.type !== 'hadith' || segment.english.trim() !== '' || segment.partOf === undefined) return null;
  const own = segment.hadithExcerpt;
  if (own && segment.wholeHadith && segment.wholeHadith.english.includes(own.english) && own.english !== '') {
    return { excerpt: own, name: segment.partOf, picked: false, ...(segment.wholeHadith.fromDump ? { fromDump: true as const } : {}) };
  }
  const picked = segment.hadithPicked === undefined ? undefined : segment.hadithChoices?.[segment.hadithPicked];
  const theirs = picked?.excerpt;
  if (picked && theirs && theirs.english !== '' && picked.english.includes(theirs.english)) {
    return { excerpt: theirs, name: picked.name, picked: true, ...(picked.fromDump ? { fromDump: true as const } : {}) };
  }
  return null;
}

/** An excerpt as "Copy English" copies it and the card filter reads it: its label, then its words. */
export function excerptText(segment: TranslatedSegment): string {
  const shown = shownExcerpt(segment);
  return shown ? `${hadithExcerptLabel(shown.name)}: ${shown.excerpt.english}` : '';
}
