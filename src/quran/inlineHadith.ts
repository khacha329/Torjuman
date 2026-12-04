import type { Block, Entity, HadithJsonEntry } from '../types';
import { newId } from '../lib/id';
import { findInDisplayText, HONORIFIC_LIGATURES, honorificPieces, letterFold } from '../lib/arabic';
import {
  candidateNumbers,
  findHadithByText,
  foldForMatch,
  type HadithTextIndex,
  type TextCandidate,
  type TextMatchResult,
} from '../retrieval/hadithText';
import { citedNumberKeys, hadithCitation, HADITH_JSON_COLLECTIONS, numbersCitable } from '../retrieval/hadithJson';
import { hadithNameForPart } from '../retrieval/hadithChoices';

// Ḥadīth quoted mid-text: found by their words, gated by a cue.
//
// ---------------------------------------------------------------------------
// What this is
//
// Step 3a of docs/plans/tester-bundle.md (Design 3), which is "step 6" of
// docs/plans/hadith-text-matching.md, never built until now. Until this, a
// ḥadīth was an entity only when it was a whole `hadith_matn` block
// (detectEntities.ts); a ḥadīth the commentary quotes inside its own prose —
// the only kind al-Uṣūl ath-Thalātha's sharḥ has — was found by nothing.
//
// Verses are found by content alone, every block against the muṣḥaf. A ḥadīth
// cannot be: the imported collections hold tens of thousands of entries whose
// narrative and chain formulae recur in any commentary, and scan mode alone
// (`findHadithByText` with `mode: 'scan'`) would find them in prose that
// quotes nothing. So a match counts only after a cue — «قال رسول الله»,
// «قوله ﷺ», «في الحديث» … — and only when the matched words start within
// CUE_GAP_WORDS of the cue's end. The harness (scripts/measure-inline-hadith.ts)
// prints the same run without the gate, so the owner sees what the gate costs
// and what it saves (Q18).
//
// It is pure: no storage, no network, no React. It runs in two phases so the
// app can keep detection synchronous and read the candidates' Arabic once per
// collection in between, exactly as the text search does
// (`searchHadithText`): `inlineHadithWindows` (blocks → windows), then the
// caller reads what `inlineCandidates` names, then `matchInlineWindows` and
// `inlineHadithEntities`. `regenerateEntities` (quran/entityService.ts) runs it
// after `detectEntities` over every imported collection (step 3c), and the
// sheet asks neither sunnah.com nor dorar for an inline match
// (`HadithQuery.matchedBy`, R6, Q28; step 3d).
// ---------------------------------------------------------------------------

/**
 * Folded words a cue's window holds after the cue: a ḥadīth longer than this
 * is still found by its opening words. The plan's starting value, to be tuned
 * only by the harness (Q23).
 */
export const CUE_WINDOW_WORDS = 80;

/**
 * The gate: a matched chain must start within this many of the matcher's
 * words after the cue's end. Room for a narrator's name and «قال:» between
 * «عن النبي» and the matn, and for a form of the ṣalāh the table does not
 * hold; not for a sentence of commentary. The plan's starting value (Q23).
 */
export const CUE_GAP_WORDS = 12;

/**
 * Other words a cue may hold, in all, between its word groups and before its
 * tail: a Companion's name in «عن أبي هريرة أنه قال», or a form of the ṣalāh
 * the honorific table does not hold. Counted after the cue fold has deleted
 * the persons' honorifics, so «﵁» or «عليه السلام» costs nothing. The plan's
 * starting value (Q23).
 */
export const CUE_SLACK_WORDS = 3;

/**
 * Fewest words, the honorifics left out, a delimited quotation after a cue
 * needs to become an unidentified ḥadīth when nothing matched it (Q19): «قال
 * ﷺ: «نعم»» is an answer, not a report to look up.
 */
export const MIN_UNIDENTIFIED_WORDS = 4;

/**
 * Folded words that open a dataset entry's own apparatus: the takhrīj
 * («رواه مسلم», «أخرجه», «متفق عليه») and a grading («حديث حسن صحيح»,
 * «رويناه في كتاب الحجة»), with whatever follows them up to the next
 * narration («وعن …») or variant («وفي رواية …», «وفي لفظ …»), which is the
 * ḥadīth's text again.
 *
 * Step 3b, from the labels of 2026-12-04 (docs/plans/tester-bundle.md,
 * Design 3.6). The Riyāḍ and Forty datasets keep an-Nawawī's apparatus inside
 * each entry, and a sharḥ quotes that apparatus too, after «قوله» or after the
 * «عن النبي» of an isnād it discusses. Five of the eleven ✗ in the labelled
 * marks were exactly that, across 21812, 12836 and 9260: an attribution
 * («رواه إماما المحدثين …», 21812 p10), a grading («حديث حسن صحيح، رويناه …»,
 * p392), an isnād remark («فأسقط أبا سعيد، وله طرق …», 21812 p323 and 12836
 * p64) and a word gloss («المرآة هو بفتح الميم …», 9260 p3238), each matched
 * confidently to the entry that carries it. Those words are the editor's,
 * not the ḥadīth, so a chain that starts in them is refused.
 *
 * Only those two collections (APPARATUS_COLLECTIONS): the first version read
 * every collection and cost a real quotation in 9260 (p2937), because a
 * Muslim isnād says «ذكر حديثا رواه عن النبي» before its matn. And the
 * apparatus ends where a narration or variant resumes: the first version ran
 * it to the entry's end and cost Forty 27's second narration («رواه مسلم.
 * وعن وابصة …», 21812 p268).
 */
const APPARATUS_WORDS = new Set(['رواه', 'ورواه', 'فرواه', 'اخرجه', 'واخرجه', 'فاخرجه', 'رويناه', 'ورويناه']);

/** The datasets whose entries carry an editor's apparatus after the matn: an-Nawawī's two books. */
const APPARATUS_COLLECTIONS = new Set(['riyadussalihin', 'nawawi40']);

/**
 * The stretches of an entry that are its apparatus, in its `foldForMatch`
 * words (the words `TextCandidate.entryStart` counts), each [from, to), in
 * order. Empty for a collection outside APPARATUS_COLLECTIONS.
 */
export function entryApparatus(collection: string, words: readonly string[]): [number, number][] {
  if (!APPARATUS_COLLECTIONS.has(collection)) return [];
  const out: [number, number][] = [];
  let open = -1;
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const next = words[i + 1];
    if (open === -1) {
      const opens =
        APPARATUS_WORDS.has(word) ||
        ((word === 'متفق' || word === 'ومتفق') && next === 'عليه') ||
        ((word === 'حديث' || word === 'هذا') && (next === 'حسن' || next === 'صحيح'));
      if (opens) open = i;
    } else {
      const resumes = word === 'وعن' || (word === 'وفي' && (next === 'روايه' || next === 'رواية' || next === 'لفظ'));
      if (resumes) {
        out.push([open, i]);
        open = -1;
      }
    }
  }
  if (open !== -1) out.push([open, words.length]);
  return out;
}

/**
 * How far into the following block a window reads: 40 words, the verses' own
 * LOOKAHEAD_WORDS (detectEntities.ts), so a quotation cut by a page break is
 * read as far as a verse is. Not imported from there: that constant is not
 * exported, and step 3a leaves detectEntities.ts unchanged (the plan's files
 * for it); step 3c, which wires this module in beside detectEntities, may
 * share the one constant.
 */
export const INLINE_LOOKAHEAD_WORDS = 40;

// ----------------------------------------------------------------- the cues

export type CueKind = 'speech' | 'transmission' | 'his-word' | 'report';

interface CueDefinition {
  kind: CueKind;
  /**
   * The cue's word groups, as written. The words of one group must be
   * adjacent; between two groups, and before the tail, CUE_SLACK_WORDS other
   * words may sit in all.
   */
  groups: readonly string[];
  /** Words that belong to the cue when they follow it within what is left of the slack. */
  tail?: string;
}

/**
 * The plan's proposed list (Design 3.2, approved as the starting list: Q17).
 * Written as a person writes them and folded below, so «أن» is «ان» and «إلى»
 * would be «الي» without anyone spelling the fold by hand. Not the passage
 * cut's PROPHETIC_SPEECH regex (translation/offline/passageCut.ts):
 * FOUND_ISSUES 175 lists the printings it misses, and a regex over the
 * printed text would have to know every honorific's printing besides.
 */
const CUE_LIST: readonly CueDefinition[] = [
  // The Prophet's speech.
  { kind: 'speech', groups: ['قال رسول الله'] },
  { kind: 'speech', groups: ['قال النبي'] },
  { kind: 'speech', groups: ['وقال رسول الله'] },
  { kind: 'speech', groups: ['فقال رسول الله'] },
  { kind: 'speech', groups: ['يقول رسول الله'] },
  { kind: 'speech', groups: ['قول النبي'] },
  { kind: 'speech', groups: ['قول الرسول'] },
  { kind: 'speech', groups: ['سمعت رسول الله'], tail: 'يقول' },
  { kind: 'speech', groups: ['سمعت النبي'] },
  // Transmission.
  { kind: 'transmission', groups: ['عن النبي'], tail: 'أنه قال' },
  { kind: 'transmission', groups: ['عن رسول الله'] },
  { kind: 'transmission', groups: ['أن النبي'] },
  { kind: 'transmission', groups: ['أن رسول الله'] },
  // «أنه قال» after a Companion's name: the name is the slack.
  { kind: 'transmission', groups: ['عن', 'أنه قال'] },
  // His word, referred to; never before a divine name (`isVerseCue`).
  { kind: 'his-word', groups: ['قوله'] },
  { kind: 'his-word', groups: ['لقوله'] },
  { kind: 'his-word', groups: ['كقوله'] },
  { kind: 'his-word', groups: ['ومنه قوله'] },
  { kind: 'his-word', groups: ['في قوله'] },
  // Reference to a report.
  { kind: 'report', groups: ['في الحديث'] },
  { kind: 'report', groups: ['وفي الحديث'] },
  { kind: 'report', groups: ['في حديث'] },
  { kind: 'report', groups: ['كما في حديث'] },
  { kind: 'report', groups: ['جاء في الحديث'] },
  { kind: 'report', groups: ['ثبت عن النبي'] },
  { kind: 'report', groups: ['صح عن النبي'] },
  { kind: 'report', groups: ['وفي الصحيحين'] },
  { kind: 'report', groups: ['في الصحيح'] },
];

interface FoldedCue {
  kind: CueKind;
  /** The cue as listed, for the harness's report. */
  phrase: string;
  groups: readonly (readonly string[])[];
  tail: readonly string[];
}

const foldPhrase = (phrase: string): string[] => letterFold(phrase).split(' ').filter(Boolean);

const CUES: readonly FoldedCue[] = CUE_LIST.map((cue) => ({
  kind: cue.kind,
  phrase: [...cue.groups, ...(cue.tail ? [`(${cue.tail})`] : [])].join(' … '),
  groups: cue.groups.map(foldPhrase),
  tail: cue.tail ? foldPhrase(cue.tail) : [],
}));

/**
 * The four divine honorifics of `HONORIFIC_LIGATURES`, by their spelled form.
 * The cue fold keeps them (Design 3.2): they are what tells «قوله ﷿», a verse
 * cue, from «قوله ﷺ», a ḥadīth cue. The matcher's own fold deletes them with
 * every other phrase of the table (FOUND_ISSUES 186), and `letterFold` drops
 * turath's ﷿ and ﷻ outright, so neither could be read for this.
 */
const DIVINE_HONORIFICS = new Set(['عز وجل', 'جل جلاله', 'سبحانه وتعالى', 'تبارك وتعالى'].map((phrase) => foldPhrase(phrase).join(' ')));

/**
 * The honorifics of persons, deleted by the cue fold: the ṣalāh in the forms
 * the table holds, «رضي الله عنه» and its forms, «عليه السلام» and its forms,
 * «رحمه الله» and «رحمهم الله». Derived from `HONORIFIC_LIGATURES`, as the
 * matcher's `HONORIFICS` is (Q24), so a sign added to the table is read here
 * too; the divine four are the only ones left in.
 */
const PERSON_HONORIFICS: readonly (readonly string[])[] = HONORIFIC_LIGATURES.map(([, words]) => foldPhrase(words)).filter(
  (words) => !DIVINE_HONORIFICS.has(words.join(' ')),
);

/**
 * After «قوله» and its forms, any of these within two words of the cue fold
 * makes it a verse cue, not a ḥadīth cue: verses are already found by
 * content (detectEntities.ts). The first word of each divine honorific is
 * enough («عز» of «عز وجل», «جل» of «جل جلاله»). «الله» is in the list as
 * the plan has it, with one exception in `isVerseCue`. It also refuses «قوله
 * ﷺ: «إن الله …»», whose own «الله» is the second word after the cue; what
 * that costs is for the harness to show and step 3b to decide.
 */
const DIVINE_AFTER = new Set(['تعالى', 'سبحانه', 'عز', 'جل', 'تبارك', 'الله'].map((word) => letterFold(word)));
const ALLAH = letterFold('الله');
const SALLA = letterFold('صلى');

// ------------------------------------------------------------- the words

/**
 * A word of block text as both views read it.
 *
 * `folded` is the word with its honorific sign written out (`honorificPieces`,
 * the words `expandHonorifics` would put there) and `letterFold` applied: the
 * cue fold before its deletions and, joined, a text `foldForMatch` reads the
 * same as the block's own. Where the word is in the block is kept as the piece
 * it came from (a whitespace-delimited token, or one honorific sign of it) and
 * its place among the piece's words; its exact letters are found only for the
 * few words an entity starts or ends on (`spanOf`), not for every word of a
 * six-volume book.
 */
export interface InlineWord {
  /** Index of the word's block in the blocks given to `inlineHadithWindows`. */
  blockIndex: number;
  from: number;
  to: number;
  /** The word's place among its piece's folded words; -1 for a word of an honorific sign, whose span is the sign. */
  nth: number;
  folded: string;
  /** Inside a verse found in the same blocks: left out of every window (Design 3.1). */
  inVerse: boolean;
}

/** A place in the blocks: which block, and the offset in its display text. */
export interface InlinePosition {
  blockIndex: number;
  offset: number;
}

function tokenise(blocks: readonly Block[], blockIndex: number, verses: VerseRanges, limit?: number): InlineWord[] {
  const block = blocks[blockIndex];
  const words: InlineWord[] = [];
  const pattern = /\S+/gu;
  let match: RegExpExecArray | null;
  let taken = 0;
  while ((match = pattern.exec(block.text)) !== null) {
    if (limit !== undefined && taken >= limit) break;
    taken++;
    let at = match.index;
    for (const piece of honorificPieces(match[0])) {
      const from = at;
      const to = at + piece.text.length;
      at = to;
      const folded = foldPhrase(piece.words ?? piece.text);
      folded.forEach((word, k) => {
        words.push({ blockIndex, from, to, nth: piece.words ? -1 : k, folded: word, inVerse: verses.covers(block.id, from, to) });
      });
    }
  }
  return words;
}

/**
 * The exact letters of a word in its block, harakāt included: the span an
 * entity's offsets point at. A piece that folds to one word is that word with
 * its punctuation and brackets left off; one that folds to more («قال:((إنما»)
 * is read word by word from its start.
 */
function spanOf(blocks: readonly Block[], word: InlineWord): [number, number] {
  if (word.nth < 0) return [word.from, word.to];
  const piece = blocks[word.blockIndex].text.slice(word.from, word.to);
  const folded = foldPhrase(piece);
  let cursor = 0;
  let found: [number, number] = [0, piece.length];
  for (let k = 0; k <= word.nth && k < folded.length; k++) {
    const hit = findInDisplayText(piece.slice(cursor), folded[k]);
    if (!hit) return [word.from, word.to];
    found = [cursor + hit[0], cursor + hit[1]];
    cursor = found[1];
  }
  return [word.from + found[0], word.from + found[1]];
}

/** The verse entities' ranges, by block, to leave their words out of every window. */
class VerseRanges {
  private readonly byBlock = new Map<string, [number, number][]>();

  constructor(blocks: readonly Block[], entities: readonly Entity[]) {
    const lengthOf = new Map(blocks.map((block) => [block.id, block.text.length]));
    const add = (blockId: string, from: number, to: number) => {
      const list = this.byBlock.get(blockId) ?? [];
      list.push([from, to]);
      this.byBlock.set(blockId, list);
    };
    for (const entity of entities) {
      if (entity.type !== 'quran') continue;
      if (entity.startBlockId === entity.endBlockId) {
        add(entity.startBlockId, entity.startOffset, entity.endOffset);
      } else {
        add(entity.startBlockId, entity.startOffset, lengthOf.get(entity.startBlockId) ?? entity.startOffset);
        add(entity.endBlockId, 0, entity.endOffset);
      }
    }
  }

  covers(blockId: string, from: number, to: number): boolean {
    return (this.byBlock.get(blockId) ?? []).some(([start, end]) => from < end && start < to);
  }
}

// ----------------------------------------------------------------- cue fold

/**
 * The cue fold (Design 3.2): the words' places that survive deleting the
 * persons' honorifics, in order. Phrases are compared word for word, as
 * `foldForMatch` compares its own.
 */
function cueView(words: readonly InlineWord[]): number[] {
  const kept: number[] = [];
  let i = 0;
  outer: while (i < words.length) {
    for (const phrase of PERSON_HONORIFICS) {
      if (phrase.every((word, k) => words[i + k]?.folded === word)) {
        i += phrase.length;
        continue outer;
      }
    }
    kept.push(i);
    i++;
  }
  return kept;
}

interface FoundCue {
  cue: FoldedCue;
  /** The cue's first and last word, as places in the scan's words (`last` inclusive). */
  first: number;
  last: number;
  /** Where the cue ends in the cue view (exclusive): where the next cue may start. */
  viewEnd: number;
}

/** The cue starting at `at` in the cue view, the longest of those that match there, or null. */
function cueAt(words: readonly InlineWord[], view: readonly number[], at: number): FoundCue | null {
  let best: { cue: FoldedCue; end: number } | null = null;
  for (const cue of CUES) {
    const end = matchCue(words, view, at, cue);
    if (end !== null && (!best || end > best.end)) best = { cue, end };
  }
  if (!best) return null;
  const covered = view.slice(at, best.end);
  if (covered.some((index) => words[index].inVerse)) return null;
  if (best.cue.kind === 'his-word' && isVerseCue(words, view, best.end)) return null;
  return { cue: best.cue, first: view[at], last: view[best.end - 1], viewEnd: best.end };
}

/** Where in the view a cue matched from `at` ends (exclusive), or null. */
function matchCue(words: readonly InlineWord[], view: readonly number[], at: number, cue: FoldedCue): number | null {
  const wordAt = (p: number) => (p < view.length ? words[view[p]].folded : undefined);
  const groupAt = (group: readonly string[], p: number) => group.every((word, k) => wordAt(p + k) === word);

  if (!groupAt(cue.groups[0], at)) return null;
  let p = at + cue.groups[0].length;
  let slack = CUE_SLACK_WORDS;
  for (const group of cue.groups.slice(1)) {
    let skipped = 0;
    while (skipped <= slack && !groupAt(group, p + skipped)) skipped++;
    if (skipped > slack) return null;
    slack -= skipped;
    p += skipped + group.length;
  }
  if (cue.tail.length > 0) {
    for (let skipped = 0; skipped <= slack; skipped++) {
      if (groupAt(cue.tail, p + skipped)) return p + skipped + cue.tail.length;
    }
  }
  return p;
}

/**
 * «قوله تعالى», «قوله ﷿», «قوله سبحانه»: a verse cue. Read on the cue fold,
 * where the divine honorifics are still words (turath's ﷿ expanded), within
 * two words of the cue. «الله» preceded by «صلى» is the ṣalāh in a form the
 * table does not hold («قوله صلى الله عليه وعلى آله وسلم»), which the cue fold
 * keeps; it is the Prophet's, so the cue stands.
 */
function isVerseCue(words: readonly InlineWord[], view: readonly number[], end: number): boolean {
  for (let p = end; p < end + 2 && p < view.length; p++) {
    const word = words[view[p]].folded;
    if (!DIVINE_AFTER.has(word)) continue;
    if (word === ALLAH && p > 0 && words[view[p - 1]].folded === SALLA) continue;
    return true;
  }
  return false;
}

// ---------------------------------------------------------------- quotations

/** Openers a quotation after a cue starts with, and the closer each one waits for. */
interface QuoteOpener {
  open: string;
  close: string;
}

const QUOTE_OPENERS: readonly QuoteOpener[] = [
  { open: '«', close: '»' },
  { open: '((', close: ')' },
  { open: '“', close: '”' },
  { open: '"', close: '"' },
];

/** Where a sentence ends, for a quotation after a colon: the stop marks Arabic and Latin print. */
const SENTENCE_END = '.؟?!';

/**
 * Where a quotation opened at `at` in the first of `texts` closes: just past
 * its closer, in that text or the next (a quotation cut by a page break), or
 * null when they end first. Nested pairs are counted, so «… «…» …» closes at
 * the outer closer, and ((… (الصافات: ٨٩) …)) at the doubled one, the
 * citation's parenthesis inside it notwithstanding.
 */
function closeAfter(texts: readonly string[], at: number, opener: QuoteOpener): { textIndex: number; offset: number } | null {
  if (opener.open === opener.close) {
    for (let t = 0; t < texts.length; t++) {
      const end = texts[t].indexOf(opener.close, t === 0 ? at + 1 : 0);
      if (end !== -1) return { textIndex: t, offset: end + 1 };
    }
    return null;
  }
  const first = opener.open[0];
  let depth = 0;
  for (let t = 0; t < texts.length; t++) {
    const text = texts[t];
    for (let i = t === 0 ? at : 0; i < text.length; i++) {
      if (text[i] === first) depth++;
      else if (text[i] === opener.close && --depth === 0) return { textIndex: t, offset: i + 1 };
    }
  }
  return null;
}

/** The earliest quotation opener in `text` from `from` to `to`, or null. */
function openerIn(text: string, from: number, to: number): { at: number; opener: QuoteOpener } | null {
  let best: { at: number; opener: QuoteOpener } | null = null;
  for (const opener of QUOTE_OPENERS) {
    const at = text.indexOf(opener.open, from);
    if (at !== -1 && at < to && (!best || at < best.at)) best = { at, opener };
  }
  return best;
}

/**
 * The quotation a cue opens: delimited («…», ((…)), “…”, "…") when an opener
 * sits between the cue and the next word the cue fold keeps; else, when a
 * colon sits there, from that word to the sentence's end in its block
 * (Design 3.3, Q19).
 */
export interface InlineQuotation {
  start: InlinePosition;
  end: InlinePosition;
  /** 'quote': delimited, and `start` and `end` take the delimiters in; 'colon': the words only. */
  delimited: 'quote' | 'colon';
  /**
   * Its first word is inside a verse found in the same blocks: «في قوله:
   * (وما أمروا …)» is a verse quoted after a cue that did not say «تعالى».
   * Such a quotation never becomes an unidentified ḥadīth: the verse is
   * already an entity, and an unresolved ḥadīth over it would have the
   * on-device cut take the verse for a ḥadīth. Seen in the first run of the
   * harness over 9260.
   */
  opensWithVerse: boolean;
}

function quotationAfter(
  blocks: readonly Block[],
  cueEnd: InlinePosition,
  firstWord: InlinePosition,
  lastBlock: number,
): InlineQuotation | null {
  // The text between the cue's last letter and the next word the cue fold
  // keeps: «قال رسول الله ﷺ: «» or «قوله ﷺ: ((». It may run over a block's end.
  const stretches: { blockIndex: number; from: number; to: number }[] =
    cueEnd.blockIndex === firstWord.blockIndex
      ? [{ blockIndex: cueEnd.blockIndex, from: cueEnd.offset, to: firstWord.offset }]
      : [
          { blockIndex: cueEnd.blockIndex, from: cueEnd.offset, to: blocks[cueEnd.blockIndex].text.length },
          { blockIndex: firstWord.blockIndex, from: 0, to: firstWord.offset },
        ];

  for (const stretch of stretches) {
    const text = blocks[stretch.blockIndex].text;
    const found = openerIn(text, stretch.from, stretch.to);
    if (!found) continue;
    // The closer, in the opener's block, else in the next block of the scan.
    const texts = stretch.blockIndex < lastBlock ? [text, blocks[stretch.blockIndex + 1].text] : [text];
    const close = closeAfter(texts, found.at, found.opener);
    if (!close) return null;
    return {
      start: { blockIndex: stretch.blockIndex, offset: found.at },
      end: { blockIndex: stretch.blockIndex + close.textIndex, offset: close.offset },
      delimited: 'quote',
      opensWithVerse: false,
    };
  }

  for (const stretch of stretches) {
    const text = blocks[stretch.blockIndex].text;
    if (!text.slice(stretch.from, stretch.to).includes(':')) continue;
    const words = blocks[firstWord.blockIndex].text;
    let end = words.length;
    for (let i = firstWord.offset; i < words.length; i++) {
      if (SENTENCE_END.includes(words[i])) {
        end = i;
        break;
      }
    }
    return { start: firstWord, end: { blockIndex: firstWord.blockIndex, offset: end }, delimited: 'colon', opensWithVerse: false };
  }
  return null;
}

const before = (a: InlinePosition, b: InlinePosition) => a.blockIndex < b.blockIndex || (a.blockIndex === b.blockIndex && a.offset < b.offset);

// ------------------------------------------------------------------ windows

export interface InlineCue {
  kind: CueKind;
  /** The cue as listed («قال رسول الله», «عن … أنه قال (…)»). */
  phrase: string;
  start: InlinePosition;
  end: InlinePosition;
}

/**
 * One cue's window, or one block's without the gate: the words the matcher
 * reads, the cue, and the quotation the cue opens.
 */
export interface InlineWindow {
  /** The block whose scan made it; a match must start there or after its cue. */
  blockIndex: number;
  /** Null for a window of the ungated run (`ungatedWindows`). */
  cue: InlineCue | null;
  /** The window's words, verse words left out. */
  words: readonly InlineWord[];
  /** `words` folded and joined: what `candidateNumbers` and `findHadithByText` read. */
  text: string;
  quotation: InlineQuotation | null;
}

/**
 * Phase 1 (Design 3.1): every cue's window in the blocks, in reading order.
 *
 * `entities` are the ones `detectEntities` found in the same blocks; their
 * verses are left out of every window, and «قوله تعالى» is not a cue. Each
 * block that is not a `hadith_matn` block is read with the next block's
 * first INLINE_LOOKAHEAD_WORDS words, as verses are, so a quotation cut by a
 * page break is one window; a cue in the lookahead belongs to the next
 * block's own scan.
 * A `hadith_matn` block is never read, not even as lookahead: it is already
 * one ḥadīth entity, and an inline one must not start or end inside it
 * (the Riyāḍ guard, Design 3.6).
 */
export function inlineHadithWindows(blocks: readonly Block[], entities: readonly Entity[]): InlineWindow[] {
  const verses = new VerseRanges(blocks, entities);
  const windows: InlineWindow[] = [];
  for (let index = 0; index < blocks.length; index++) {
    if (blocks[index].type === 'hadith_matn') continue;
    const words = scanWords(blocks, index, verses);
    const view = cueView(words);
    const cues: FoundCue[] = [];
    for (let p = 0; p < view.length; ) {
      const cue = cueAt(words, view, p);
      if (!cue) {
        p++;
        continue;
      }
      cues.push(cue);
      p = cue.viewEnd;
    }
    const lastBlock = words.length > 0 ? words[words.length - 1].blockIndex : index;
    cues.forEach((cue, k) => {
      if (words[cue.first].blockIndex !== index) return;
      windows.push(cueWindow(blocks, words, view, cue, cues[k + 1] ?? null, lastBlock));
    });
  }
  return windows;
}

/**
 * The same blocks as one window each, every word but verse words, with no
 * cue: the run without the gate that the harness prints beside the gated one
 * (Design 3.6). Not for the app.
 */
export function ungatedWindows(blocks: readonly Block[], entities: readonly Entity[]): InlineWindow[] {
  const verses = new VerseRanges(blocks, entities);
  const windows: InlineWindow[] = [];
  for (let index = 0; index < blocks.length; index++) {
    if (blocks[index].type === 'hadith_matn') continue;
    const words = scanWords(blocks, index, verses).filter((word) => !word.inVerse);
    if (words.length === 0) continue;
    windows.push({ blockIndex: index, cue: null, words, text: words.map((word) => word.folded).join(' '), quotation: null });
  }
  return windows;
}

/** A block's words and the next block's first INLINE_LOOKAHEAD_WORDS, unless the next is a matn block. */
function scanWords(blocks: readonly Block[], index: number, verses: VerseRanges): InlineWord[] {
  const words = tokenise(blocks, index, verses);
  const next = blocks[index + 1];
  if (next && next.type !== 'hadith_matn') words.push(...tokenise(blocks, index + 1, verses, INLINE_LOOKAHEAD_WORDS));
  return words;
}

function cueWindow(
  blocks: readonly Block[],
  words: readonly InlineWord[],
  view: readonly number[],
  cue: FoundCue,
  nextCue: FoundCue | null,
  lastBlock: number,
): InlineWindow {
  const firstLetters = spanOf(blocks, words[cue.first]);
  const lastLetters = spanOf(blocks, words[cue.last]);
  const cueEnd: InlinePosition = { blockIndex: words[cue.last].blockIndex, offset: lastLetters[1] };

  // The first word after the cue that the cue fold keeps: past «ﷺ» and «﵁»,
  // which sit between a cue and its quotation.
  const afterInView = view.find((index) => index > cue.last);
  const firstWord: InlinePosition | null =
    afterInView === undefined ? null : { blockIndex: words[afterInView].blockIndex, offset: spanOf(blocks, words[afterInView])[0] };
  const found = firstWord ? quotationAfter(blocks, cueEnd, firstWord, lastBlock) : null;
  const opening = found ? words.find((word, i) => i > cue.last && before(found.start, { blockIndex: word.blockIndex, offset: word.to })) : undefined;
  const quotation = found ? { ...found, opensWithVerse: opening?.inVerse ?? false } : null;

  // The window: the words after the cue, verse words left out, up to
  // CUE_WINDOW_WORDS, ending at the close of the quotation the cue opens or
  // at the next cue.
  const kept: InlineWord[] = [];
  const stopAt = nextCue ? nextCue.first : words.length;
  for (let i = cue.last + 1; i < stopAt && kept.length < CUE_WINDOW_WORDS; i++) {
    const word = words[i];
    if (quotation?.delimited === 'quote' && !before({ blockIndex: word.blockIndex, offset: word.from }, quotation.end)) break;
    if (!word.inVerse) kept.push(word);
  }
  return {
    blockIndex: words[cue.first].blockIndex,
    cue: {
      kind: cue.cue.kind,
      phrase: cue.cue.phrase,
      start: { blockIndex: words[cue.first].blockIndex, offset: firstLetters[0] },
      end: cueEnd,
    },
    words: kept,
    text: kept.map((word) => word.folded).join(' '),
    quotation,
  };
}

// ----------------------------------------------------------------- matching

/**
 * Phase 2: the ḥadīth whose Arabic the matcher will need, by collection, over
 * every window: the union of `candidateNumbers` per window, for the caller to
 * read once per collection before `matchInlineWindows`.
 */
export function inlineCandidates(indexes: readonly HadithTextIndex[], windows: readonly InlineWindow[]): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const window of windows) {
    if (window.words.length === 0) continue;
    for (const [collection, numbers] of candidateNumbers(indexes, window.text, 'scan')) {
      const list = out.get(collection) ?? [];
      for (const number of numbers) if (!list.includes(number)) list.push(number);
      out.set(collection, list);
    }
  }
  return out;
}

/**
 * What one window came to.
 *
 * - 'identified': one family, a confident choice (`TextMatchResult.confident`);
 * - 'uncertain': matched, but ambiguous or not confident (Q20);
 * - 'unidentified': no chain passed the gate, and the cue opens a quotation
 *   of at least MIN_UNIDENTIFIED_WORDS words (Q19);
 * - 'none': nothing.
 */
export type InlineOutcome = 'identified' | 'uncertain' | 'unidentified' | 'none';

export interface InlineDetection {
  window: InlineWindow;
  outcome: InlineOutcome;
  /** The matcher's answer, for 'identified' and 'uncertain'. */
  result: TextMatchResult | null;
  /** The chain that passed the gate: the chosen, or an ambiguity's best contender. */
  chain: TextCandidate | null;
  /** The span in the blocks; null for 'none'. */
  start: InlinePosition | null;
  end: InlinePosition | null;
}

/**
 * Phase 3 (Design 3.1): each window matched in scan mode and gated.
 *
 * `indexes` are the imported collections in the order `inlineHadithScope`
 * gives; `arabicOf` returns the Arabic of the candidates `inlineCandidates`
 * named. With `gate: false` (the harness's ungated run) a chain is kept
 * wherever it starts in its window's own block.
 */
export function matchInlineWindows(
  blocks: readonly Block[],
  windows: readonly InlineWindow[],
  indexes: readonly HadithTextIndex[],
  arabicOf: (collection: string, number: number) => string | undefined,
  options: { gate?: boolean } = {},
): InlineDetection[] {
  const gate = options.gate ?? true;
  return windows.map((window) => matchWindow(blocks, window, indexes, arabicOf, gate));
}

function matchWindow(
  blocks: readonly Block[],
  window: InlineWindow,
  indexes: readonly HadithTextIndex[],
  arabicOf: (collection: string, number: number) => string | undefined,
  gate: boolean,
): InlineDetection {
  const none: InlineDetection = { window, outcome: 'none', result: null, chain: null, start: null, end: null };
  const result = window.words.length > 0 ? findHadithByText(indexes, window.text, { mode: 'scan', arabicOf }) : null;
  const best = result ? result.chosen ?? result.contenders[0] ?? null : null;
  // A chain that starts in the entry's own apparatus matched the editor's
  // words, not the ḥadīth (APPARATUS_WORDS, step 3b).
  const source = best ? arabicOf(best.collection, best.number) : undefined;
  const inApparatus =
    best !== null &&
    source !== undefined &&
    entryApparatus(best.collection, foldForMatch(source).words).some(([from, to]) => best.entryStart >= from && best.entryStart < to);
  const chain = inApparatus ? null : best;

  if (result && chain) {
    // The matcher's words are the window's with the honorifics deleted;
    // `source` leads each back to the window's own.
    const folded = foldForMatch(window.text);
    const first = window.words[folded.source[chain.queryStart]];
    const last = window.words[folded.source[chain.queryEnd - 1]];
    const passes = gate ? chain.queryStart <= CUE_GAP_WORDS : first.blockIndex === window.blockIndex;
    if (passes) {
      const startLetters = spanOf(blocks, first);
      const endLetters = spanOf(blocks, last);
      return {
        window,
        outcome: result.chosen && result.confident && !result.ambiguous ? 'identified' : 'uncertain',
        result,
        chain,
        start: { blockIndex: first.blockIndex, offset: extendOpen(blocks[first.blockIndex].text, startLetters[0]) },
        end: { blockIndex: last.blockIndex, offset: extendClose(blocks[last.blockIndex].text, endLetters[1]) },
      };
    }
  }

  const quotation = window.quotation;
  if (!gate || !quotation || quotation.opensWithVerse) return none;
  // Words of the quotation the matcher would read: no verse words, no honorifics.
  const inside = window.words.filter(
    (word) =>
      before(quotation.start, { blockIndex: word.blockIndex, offset: word.to }) &&
      before({ blockIndex: word.blockIndex, offset: word.from }, quotation.end),
  );
  const count = foldForMatch(inside.map((word) => word.folded).join(' ')).words.length;
  if (count < MIN_UNIDENTIFIED_WORDS) return none;
  return { window, outcome: 'unidentified', result, chain: null, start: quotation.start, end: quotation.end };
}

const OPENING_MARKS = '«(“"';
const CLOSING_MARKS = '»)”"';

/** Over whitespace and up to two opening marks before the span («((»), as `extendToDelimiter` does for verses. */
function extendOpen(text: string, offset: number): number {
  let cursor = offset;
  while (cursor > 0 && /\s/.test(text[cursor - 1])) cursor--;
  let taken = 0;
  while (cursor > 0 && taken < 2 && OPENING_MARKS.includes(text[cursor - 1])) {
    cursor--;
    taken++;
  }
  return taken > 0 ? cursor : offset;
}

/** Over whitespace, a stop mark, and up to two closing marks after the span; only when a closing mark is there. */
function extendClose(text: string, offset: number): number {
  let cursor = offset;
  while (cursor < text.length && (/\s/.test(text[cursor]) || '.،؛!؟'.includes(text[cursor]))) cursor++;
  let taken = 0;
  while (cursor < text.length && taken < 2 && CLOSING_MARKS.includes(text[cursor])) {
    cursor++;
    taken++;
  }
  return taken > 0 ? cursor : offset;
}

// ------------------------------------------------------------------ entities

/**
 * An inline ḥadīth entity. `matchedBy` (an optional field of `Entity`) marks
 * it as found by text, so the sheet asks neither sunnah.com nor dorar for it
 * (step 3d, R6, Q28).
 */
export type InlineHadithEntity = Entity & { type: 'hadith'; matchedBy: 'text' };

/** A matched ḥadīth's reference and label, or null when it cannot be named by one. */
export type DescribeHadith = (collection: string, number: number) => { reference: string; label: string } | null;

/**
 * The reference and label for an imported entry (Design 3.3): the reference
 * `findLocalHadith` resolves back to the same entry, and the label
 * `hadithNameForPart` gives, which never prints a dataset's position as a
 * citation.
 *
 * - A sunnah.com import (`numbering` 'sunnah'): the number as sunnah.com cites
 *   it, its lead number only («8 a» as «8», the text choosing among the
 *   letters, as for a citation). Null for an entry with no plain number (an
 *   «Introduction» row, or none at all): its entity is marked unnamed.
 * - A position-numbered import: the position.
 */
export function inlineReference(
  collection: string,
  entry: Pick<HadithJsonEntry, 'number' | 'sunnahNumber'>,
  numbering: 'sunnah' | 'position',
): { reference: string; label: string } | null {
  if (numbering === 'sunnah') {
    const lead = entry.sunnahNumber ? citedNumberKeys(entry.sunnahNumber)[0] : undefined;
    if (!lead || !/^\d+$/.test(lead)) return null;
    return { reference: `${collection}:${lead}`, label: hadithNameForPart(collection, hadithCitation(collection, entry)?.number, true) };
  }
  return { reference: `${collection}:${entry.number}`, label: hadithNameForPart(collection, entry.number, numbersCitable(collection)) };
}

/**
 * The collections to search, in the order the owner chose for the text
 * search (Q3 of the old plan): the book's own, then Bukhārī, Muslim, then the
 * registry's order; only those imported. The same rule as the card path's
 * `priorityOrder` (retrieval/enrich.ts), not imported from there so this
 * module does not pull the card path in.
 */
export function inlineHadithScope(bookCollection: string | null, imported: ReadonlySet<string>): string[] {
  const order = [bookCollection, 'bukhari', 'muslim', ...HADITH_JSON_COLLECTIONS.map((collection) => collection.slug)];
  const out: string[] = [];
  for (const slug of order) if (slug && imported.has(slug) && !out.includes(slug)) out.push(slug);
  return out;
}

/**
 * The entities for the detections (Design 3.3), overlapping ones dropped:
 *
 * - 'identified': `exact`, with the reference and label `describe` gives;
 *   `partial` and no reference when it gives none;
 * - 'uncertain': `partial`, reference '' — the sheet re-runs the text search
 *   on the span and lists the candidates, never one chosen for the reader
 *   (Q20);
 * - 'unidentified': `unresolved`, reference '', exactly what an unnumbered
 *   matn gets: not marked (`markableByBlock`), cut from the on-device model's
 *   prose, counted in Settings (Q19).
 *
 * Where two overlap, an identified one wins over an uncertain one, and either
 * over an unidentified one; then the earlier.
 */
export function inlineHadithEntities(
  bookId: string,
  blocks: readonly Block[],
  detections: readonly InlineDetection[],
  describe: DescribeHadith,
  now: number = Date.now(),
): InlineHadithEntity[] {
  const rank: Record<InlineOutcome, number> = { identified: 0, uncertain: 1, unidentified: 2, none: 3 };
  const ordered = detections
    .filter((detection) => detection.outcome !== 'none' && detection.start && detection.end)
    .sort((a, b) => rank[a.outcome] - rank[b.outcome] || (before(a.start!, b.start!) ? -1 : before(b.start!, a.start!) ? 1 : 0));
  const kept: InlineDetection[] = [];
  for (const detection of ordered) {
    const clashes = kept.some((other) => before(detection.start!, other.end!) && before(other.start!, detection.end!));
    if (!clashes) kept.push(detection);
  }
  kept.sort((a, b) => (before(a.start!, b.start!) ? -1 : before(b.start!, a.start!) ? 1 : 0));

  return kept.map((detection) => {
    const named = detection.outcome === 'identified' && detection.chain ? describe(detection.chain.collection, detection.chain.number) : null;
    const quality: Entity['matchQuality'] =
      detection.outcome === 'unidentified' ? 'unresolved' : named ? 'exact' : 'partial';
    return {
      id: newId('ent'),
      bookId,
      startBlockId: blocks[detection.start!.blockIndex].id,
      startOffset: detection.start!.offset,
      endBlockId: blocks[detection.end!.blockIndex].id,
      endOffset: detection.end!.offset,
      type: 'hadith',
      reference: named?.reference ?? '',
      matchQuality: quality,
      detectedAt: now,
      ...(named ? { label: named.label } : {}),
      ...(detection.chain ? { matchedWords: detection.chain.matchedWords } : {}),
      matchedBy: 'text',
    };
  });
}

/**
 * Both phases at once, for a caller that already holds every candidate's
 * Arabic (check H, the harness). The app reads the Arabic between the phases
 * instead (step 3c).
 */
export function detectInlineHadith(
  bookId: string,
  blocks: readonly Block[],
  entities: readonly Entity[],
  indexes: readonly HadithTextIndex[],
  arabicOf: (collection: string, number: number) => string | undefined,
  describe: DescribeHadith,
): InlineHadithEntity[] {
  const windows = inlineHadithWindows(blocks, entities);
  return inlineHadithEntities(bookId, blocks, matchInlineWindows(blocks, windows, indexes, arabicOf), describe);
}
