// The glossary, applied to a finished card by the app and not only asked of
// the model.
//
// Why it exists. The glossary and the profile's rule 5 are instructions in the
// system prompt, and a model follows them as far as it does. The owner's
// cards translated again by Gemini Flash-Lite (scripts/repro-compare.mjs,
// 2026-11-27; the 180 of 181 that are whole in both versions) kept 744 Arabic
// terms in the English and gave 469 of them no gloss, where his own cards
// left 104 of 1,087 so; and rendered a glossary
// term as the glossary says in 80% of the places it was found, his cards in
// 87% (FOUND_ISSUES 118 has the table, and what is known of the owner's own
// figures for the first pair, 427 and 95, which this count does not give).
// What the glossary says about a term is known to the app, so it does two
// things itself, once, after the model has answered and the verses and ḥadīth
// are filled in:
//
//   (a) Where a term the glossary gives a gloss for stands in a segment's
//       English as the kept term and nothing on the card glosses it, the
//       gloss is added in parentheses after it, at its first such place on
//       the card. The kept term is the glossary's Arabic in Arabic script
//       («عبادة»), or the part of its English outside the parenthesis where
//       the English has the shape «adab (proper conduct)».
//   (b) Where a term stands in a segment's Arabic and that segment's English
//       has neither the glossary's rendering nor the kept term, the card says
//       so (a flag: which term, what the glossary gives). The model's wording
//       is left as it wrote it.
//
// What it never touches. Only a `prose` or `poetry` segment whose English the
// model wrote (`source` 'model', or 'offline' for the on-device model) is
// read or changed. A `quran` or `hadith` segment is never model text and is
// never rewritten, whatever its source; nor is English that came from
// quran.com, sunnah.com, hadith-json, dorar.net or the takhrīj table. Such a
// segment is returned as the same object.
//
// First place on the card, not every place. The seeded profile's rule 5 says
// a kept term has "a brief English gloss immediately following in
// parentheses" and does not say how often; the owner's Gemini profile says
// "the FIRST time the term appears in the passage", and his glossary's own
// notes say "Gloss on first use". A card is one passage, so one gloss a term
// a card, and none where the model already gave one anywhere on it.
//
// A gloss that is already there is not doubled, as far as one can be
// recognised. A term counts as glossed when a parenthesis follows it («عبادة
// (worship)»), or when it is itself the parenthesis after the English
// («worship (عبادة)»): the two forms the comparison recognises, with a quote
// mark or markdown emphasis allowed between; and also when the gloss's own
// words stand within `NEAR` characters of it, parentheses not counted («adab,
// that is, proper conduct»). A term inside a parenthesis is never given one
// of its own. What is not recognised: a gloss in other words than the
// glossary's that does not follow in a parenthesis («adab, good manners,»).
//
// What the glossary's `note` does. It is free text the owner writes for the
// model, and this file reads only three things in it:
//   - «Gloss on first use: may Allah have mercy on him» (a note, or a line of
//     one, that begins "Gloss", up to a colon): the words after the colon, to
//     the first full stop, are the gloss. This is where an entry whose English is
//     «(leave in Arabic)» keeps its gloss; without such a note that entry has
//     none to add, since a note that is itself the gloss cannot be told from
//     a remark.
//   - "do not gloss", "no gloss": nothing is ever added after that term.
//   - A note that makes the rendering depend on the sense («when used in the
//     Jibrīl-ḥadīth sense», «Context-dependent», «in grading contexts»,
//     «sometimes»): the entry is left to the reader entirely, no gloss added
//     and no flag raised, because nothing here can tell which sense a word
//     has where it stands. A note that marks its sense some other way
//     («Grading») is not recognised, so that term is flagged wherever the
//     word stands as whole words. A flag is therefore a place to look, never
//     a verdict.
//
// Whole words. A term is found in Arabic as whole words through
// lib/arabic.ts' fold, with the article or a one-letter particle before it;
// a term inside a longer word («بر» in «برهان») is not found, and neither is
// a plural or a suffixed form. `placesOf` and its helpers were written for
// the comparison's count (scripts/repro-compare.mjs) and are the same rule
// here. The comparison keeps its own copy on purpose: it is the measure this
// pass is judged by, and a measure that ran the pass's own code could not
// find a fault in it.
//
// Two entries with the same Arabic («دين» religion, «دين» debt) are one term:
// either's rendering counts, and no gloss is added, since nothing says which
// is meant.
//
// Pure and deterministic: no storage, no clock, no model, and no dependence
// on the order the glossary is listed in. Running it on its own output
// changes nothing more: every added gloss is a parenthesis, and neither the
// "nearby" distance nor a place for a gloss is ever measured through one
// (check V).

import { DISPLAY_MARK_CLASS, letterFold } from '../lib/arabic';
import type { GlossAdded, GlossaryEntry, GlossaryFlag, TranslatedSegment } from '../types';
import { shiftModelWording } from '../retrieval/modelWording';

/** What the pass returns: the card's segments, and what it did to them. */
export interface GlossaryPassResult {
  segments: TranslatedSegment[];
  /** The glosses added, in the order they stand on the card. */
  added: GlossAdded[];
  /** The terms a segment's English does not render as the glossary says. */
  flags: GlossaryFlag[];
}

/**
 * How far from a kept term, in characters either way, its gloss's words count
 * as the gloss already given («adab, that is, proper conduct»).
 */
const NEAR = 60;

/** A segment whose English the model wrote, and which therefore may be read and added to. */
export function isModelWritten(segment: TranslatedSegment): boolean {
  return (
    (segment.type === 'prose' || segment.type === 'poetry') &&
    (segment.source === 'model' || segment.source === 'offline')
  );
}

// ------------------------------------------------------------ Arabic words

/**
 * A word of Arabic as printed: folded for comparing (lib/arabic.ts), with the
 * letter it ends on as printed. The fold makes ة and ه one letter, which a
 * search wants and a glossary does not: «عبادة» (worship) and «عباده» (His
 * servants) are different words, and only the printed ending tells them apart.
 */
interface PrintedWord {
  fold: string;
  last: string;
}

const DISPLAY_MARKS = new RegExp(`[${DISPLAY_MARK_CLASS}]`, 'gu');

/** A ligature («ﷺ») is spelled out (NFKC) so that it counts as the formula. */
function printedWords(text: string): PrintedWord[] {
  const words: PrintedWord[] = [];
  for (const printed of text.normalize('NFKC').split(/\s+/u)) {
    const folded = letterFold(printed).split(' ').filter(Boolean);
    const letters = printed.replace(DISPLAY_MARKS, '').match(/\p{L}/gu) ?? [];
    folded.forEach((fold, index) =>
      words.push({ fold, last: index === folded.length - 1 ? (letters.at(-1) ?? '') : '' }),
    );
  }
  return words;
}

/** False only when one word ends in ة and the other in ه, as printed. */
function sameEnding(a: string, b: string): boolean {
  return !(a !== b && a !== '' && b !== '' && 'ةه'.includes(a) && 'ةه'.includes(b));
}

/** What may stand before a word with the article in it: these cannot be read as part of another word. */
const ARTICLE_FORMS = ['ال', 'وال', 'فال', 'بال', 'كال', 'لل', 'ولل', 'فلل'];
/** One-letter particles, allowed only before a word long enough not to be made by them: «كمال» is not ك + «مال». */
const PARTICLES = ['و', 'ف', 'ب', 'ل', 'ك', 'وب', 'ول'];

/** The forms a glossary word may take at the head of its term in running text. */
function headForms(word: string): Set<string> {
  const forms = new Set([word, ...ARTICLE_FORMS.map((prefix) => prefix + word)]);
  if (word.length >= 4) for (const particle of PARTICLES) forms.add(particle + word);
  // A term written with its article («الآخرة») after ل: «للآخرة».
  if (word.startsWith('ال') && word.length >= 5) {
    for (const prefix of ['لل', 'ولل', 'فلل']) forms.add(prefix + word.slice(2));
  }
  return forms;
}

/**
 * Where a glossary term stands in Arabic, as whole words: the index of each
 * place, leaving out any place that overlaps a word in `taken`.
 *
 * Whole words on purpose: a substring search finds «بر» in «برهان». The first
 * word may carry the article or a particle (`headForms`), a later one the
 * article, and the last an accusative alif unless the term ends in ة. A word
 * must end as the term's word ends in print (`sameEnding`). A plural or a
 * pronoun suffix is not matched. What this cannot tell is sense: «ملك» the
 * king is found for «ملك» the angel.
 *
 * `alif: false` leaves the accusative alif out. The pass looks for every term
 * that way first, because the allowance reads «رضي الله عنهما» as «رضي الله
 * عنهم» with an alif, and the glossary has both.
 */
function placesOf(
  words: PrintedWord[],
  term: PrintedWord[],
  taken: ReadonlySet<number>,
  alif = true,
): number[] {
  const places: number[] = [];
  if (term.length === 0) return places;
  const heads = headForms(term[0].fold);
  for (let at = 0; at + term.length <= words.length; at++) {
    let all = true;
    for (let offset = 0; offset < term.length && all; offset++) {
      const word = words[at + offset];
      const wanted = term[offset];
      if (taken.has(at + offset)) {
        all = false;
        break;
      }
      const plain =
        offset === 0
          ? heads.has(word.fold)
          : word.fold === wanted.fold || word.fold === `ال${wanted.fold}`;
      if (plain) {
        all = sameEnding(word.last, wanted.last);
        continue;
      }
      // The accusative alif: «إخلاصاً» for «إخلاص». Never after ة, where
      // «حكمها» (its ruling) would be read as «حكمة».
      const stem =
        alif &&
        offset === term.length - 1 &&
        !wanted.fold.endsWith('ه') &&
        word.fold.length > 3 &&
        word.fold.endsWith('ا')
          ? word.fold.slice(0, -1)
          : null;
      all =
        stem !== null &&
        (offset === 0 ? heads.has(stem) : stem === wanted.fold || stem === `ال${wanted.fold}`);
    }
    if (all) places.push(at);
  }
  return places;
}

// ------------------------------------------------------------ Latin text

/**
 * English for comparing, with where each folded character came from: lower
 * case, no macrons or dots under letters, no ʿ ʾ or apostrophes, so that
 * «Īmān», «īmān» and «iman» are one word. This folds Latin only; Arabic goes
 * through lib/arabic.ts.
 */
interface FoldedText {
  text: string;
  /** For each folded character, where its source character starts and ends in the original. */
  starts: number[];
  ends: number[];
}

function foldLatinChar(char: string): string {
  return char
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[ʿʾʼ'’‘`]/g, '')
    .toLowerCase();
}

function foldLatin(text: string): FoldedText {
  let folded = '';
  const starts: number[] = [];
  const ends: number[] = [];
  let at = 0;
  for (const char of text) {
    for (const piece of foldLatinChar(char)) {
      folded += piece;
      for (let unit = 0; unit < piece.length; unit++) {
        starts.push(at);
        ends.push(at + char.length);
      }
    }
    at += char.length;
  }
  return { text: folded, starts, ends };
}

const foldPhrase = (text: string) => foldLatin(text).text.replace(/\s+/g, ' ').trim();

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** `phrase` as whole words in folded text; a plural ending is allowed when `plural` is set. */
function phrasePattern(phrase: string, plural: boolean): RegExp {
  const body = escapeRegex(phrase).replace(/ /g, '\\s+');
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}${plural ? '(?:e?s)?' : ''}(?![\\p{L}\\p{N}])`, 'gu');
}

/**
 * The phrases any one of which is a rendering's wording: the whole of it, and
 * each of its alternatives («aim, intent»), each without a leading article, so
 * that «his limbs» is «the limbs» and no flag.
 */
function phrasesOf(rendering: string): string[] {
  const withoutArticle = (phrase: string) => phrase.replace(/^(?:the|an|a)\s+/, '');
  const whole = foldPhrase(rendering);
  const phrases = [whole, ...whole.split(/\s*[,;/]\s*/)].map(withoutArticle);
  return [...new Set(phrases.filter((phrase) => /[\p{L}\p{N}]/u.test(phrase)))];
}

// ------------------------------------------------------- the glossary, read

/** One glossary entry as this pass reads it. */
interface Term {
  entry: GlossaryEntry;
  words: PrintedWord[];
  /** What is added in parentheses after the kept term, or null when the glossary gives nothing to add. */
  gloss: string | null;
  /** The rendering outside its parenthesis, folded («dar al-kufr»). Null for an instruction. */
  head: string | null;
  /** That head, when a gloss may be added after it: the kept term in Latin script. Null otherwise. */
  latin: string | null;
  /** The wordings that count as the glossary's rendering, folded. */
  phrases: string[];
  /** The gloss's own wordings, folded, for "is it already given nearby". */
  glossPhrases: string[];
  /** The note makes the rendering depend on the sense: nothing is added and nothing flagged. */
  conditional: boolean;
}

/** The whole English in parentheses: «(leave in Arabic)», «(leave as ﷺ)». */
const INSTRUCTION = /^\(.*\)$/su;
/** «adab (proper conduct)»: the kept term, then its gloss. */
const HEAD_AND_GLOSS = /^([^()]+?)\s*\(([^()]+)\)$/u;
/** «Gloss on first use: may Allah have mercy on him. Also …»: the gloss, to the first full stop. */
const NOTE_GLOSS = /^\s*gloss\b[^:\n]*:\s*(.+?)(?:\.(?=\s|$)|$)/imu;
const NOTE_NO_GLOSS = /\b(?:do not|don't|don’t|never|no)\s+gloss/iu;
const NOTE_CONDITIONAL = /\b(?:when|whenever|senses?|contexts?|sometimes|depend(?:s|ing|ent)?)\b/iu;

function readEntry(entry: GlossaryEntry): Term | null {
  const words = printedWords(entry.arabic);
  if (words.length === 0) return null;
  const english = entry.english.trim();
  const note = entry.note ?? '';
  const keepsArabic = INSTRUCTION.test(english);
  const shaped = keepsArabic ? null : HEAD_AND_GLOSS.exec(english);
  const head = keepsArabic ? null : shaped ? shaped[1].trim() : english;
  const inner = shaped ? shaped[2].trim() : null;
  const glossNote = NOTE_GLOSS.exec(note);
  const noteGloss = glossNote?.[1].trim() || null;
  // The clause that gives a gloss is not a condition on the rendering:
  // «Gloss when first used: …» is read as a gloss, not as "when".
  const conditional = NOTE_CONDITIONAL.test(
    glossNote ? note.replace(glossNote[0], ' ') : note,
  );
  const mayGloss = !conditional && !NOTE_NO_GLOSS.test(note);

  // After the Arabic: the glossary's parenthesis, else the note's gloss, else
  // the rendering itself («صلاة (prayer)»). After the Latin term only what is
  // not that term again.
  const added = inner ?? noteGloss;
  const gloss = mayGloss ? (added ?? head) : null;
  const foldedHead = head ? foldPhrase(head) : '';
  const latin = mayGloss && added ? foldedHead : null;

  const renderings = keepsArabic ? [] : [english, head ?? '', inner ?? '', noteGloss ?? ''];
  return {
    entry,
    words,
    gloss: gloss && gloss !== '' ? gloss : null,
    head: foldedHead !== '' ? foldedHead : null,
    latin: latin && latin !== '' ? latin : null,
    phrases: [...new Set(renderings.flatMap(phrasesOf))],
    glossPhrases: gloss ? phrasesOf(gloss) : [],
    conditional,
  };
}

/** By UTF-16 code unit, never by locale: two devices must order a glossary the same way. */
const byCode = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The glossary's entries, longest first: a formula («عليه الصلاة والسلام»)
 * takes its words before a one-word entry inside it («صلاة») is looked for, so
 * the word is not judged by the formula's rendering.
 *
 * In an order of its own, not the order it is handed: the app lists the
 * glossary by when each entry was added and a backup by id, and where two
 * entries could take the same words the answer must not depend on which list
 * this was. Two entries that fold to the same words are one term here: the
 * one written out («صلى الله عليه وسلم») before the one that only spells out
 * to it («ﷺ», whose entry is about the glyph).
 */
function readGlossary(glossary: GlossaryEntry[]): Term[] {
  const writtenOut = (entry: GlossaryEntry) => entry.arabic.normalize('NFKC') === entry.arabic;
  const ordered = [...glossary].sort(
    (a, b) =>
      Number(writtenOut(b)) - Number(writtenOut(a)) ||
      byCode(a.arabic, b.arabic) ||
      byCode(a.english, b.english) ||
      byCode(a.note ?? '', b.note ?? '') ||
      byCode(a.id, b.id),
  );
  const seen = new Map<string, Term>();
  const terms: Term[] = [];
  for (const entry of ordered) {
    const term = readEntry(entry);
    if (!term) continue;
    const key = term.words.map((word) => `${word.fold}/${word.last}`).join(' ');
    const kept = seen.get(key);
    if (!kept) {
      seen.set(key, term);
      terms.push(term);
      continue;
    }
    // The same words again. Either entry's rendering is the glossary's, a
    // condition on one is a condition on the term, and no gloss is added:
    // where the two differ nothing says which is meant, and two entries are
    // not compared field by field to find out whether they do.
    kept.phrases = [...new Set([...kept.phrases, ...term.phrases])];
    // A flag names what the glossary gives, which is now both.
    if (!kept.entry.english.split(' / ').includes(term.entry.english)) {
      kept.entry = { ...kept.entry, english: `${kept.entry.english} / ${term.entry.english}` };
    }
    kept.conditional = kept.conditional || term.conditional;
    kept.gloss = null;
    kept.latin = null;
    kept.glossPhrases = [];
  }
  // A stable sort: entries of one length stay in the order above.
  return terms.sort((a, b) => b.words.length - a.words.length);
}

// ------------------------------------------------------- reading the English

/**
 * A run of Arabic script inside English, with the marks its letters carry, a
 * tatweel (U+0640, which Unicode gives no script of its own) and the spaces
 * between its words.
 */
const ARABIC_RUN = /[\p{Script=Arabic}\p{M}\u0640]+(?:\s+[\p{Script=Arabic}\p{M}\u0640]+)*/gu;

/**
 * How a kept term stands where it was found. 'glossed' and 'aside' are the two
 * forms the comparison counts as glossed; 'near' has the gloss's words close
 * by; 'inside' is within a parenthesis that is not its own; 'bare' has none of
 * these, and is the only form a gloss is added after.
 */
type Form = 'glossed' | 'aside' | 'near' | 'inside' | 'bare';

/**
 * What may stand between a term and the parenthesis beside it: a quote mark, a
 * direction mark, a space, and (more than the comparison allows) a straight
 * single quote or markdown emphasis, «*adab* (proper conduct)».
 */
const BESIDE = `"'“”‘’«»*_\\s\\p{Cf}`;
/** A parenthesis opens right after: «عبادة (worship)». */
const GLOSS_FOLLOWS = new RegExp(`^[${BESIDE}]*\\(`, 'u');
/** The term is itself the parenthesis after the English: «worship (عبادة)». */
const OPENS_BEFORE = new RegExp(`\\([${BESIDE}]*$`, 'u');
/** What a gloss is added after when it touches the term: «"عبادة" (worship)», «*adab* (proper conduct)». */
const CLOSERS = `"'”’»*_`;

/** One segment's English, read once. */
interface ReadEnglish {
  english: string;
  folded: FoldedText;
  /** How many parentheses are open at each index. */
  depth: number[];
  runs: ArabicRun[];
}

interface ArabicRun {
  words: PrintedWord[];
  start: number;
  end: number;
  /** The term this run is, whole and nothing else, or null. */
  whole: Term | null;
}

/**
 * The term a run of Arabic is, when it is one term and nothing else: «عبادة»,
 * «والعبادة». Without the accusative alif: that allowance reads «رضي الله
 * عنهما» as «رضي الله عنهم» with an alif, and a gloss is only added after a
 * run that is the entry as written.
 */
function wholeTerm(words: PrintedWord[], terms: Term[]): Term | null {
  return (
    terms.find(
      (term) =>
        term.words.length === words.length &&
        placesOf(words, term.words, new Set(), false).length > 0,
    ) ?? null
  );
}

function readEnglish(english: string, terms: Term[]): ReadEnglish {
  const depth: number[] = [];
  let open = 0;
  for (const char of english) {
    if (char === ')') open = Math.max(0, open - 1);
    for (let unit = 0; unit < char.length; unit++) depth.push(open);
    if (char === '(') open++;
  }
  const runs: ArabicRun[] = [];
  for (const match of english.matchAll(ARABIC_RUN)) {
    const words = printedWords(match[0]);
    if (words.length === 0) continue;
    const end = match.index + match[0].length;
    runs.push({ words, start: match.index, end, whole: wholeTerm(words, terms) });
  }
  return { english, folded: foldLatin(english), depth, runs };
}

/**
 * Text with every closed parenthesis taken out, the nested ones too, each
 * with the space before it: exactly what this pass adds, so the text is the
 * same length with or without its glosses.
 */
function withoutParentheses(text: string): string {
  let out = text;
  for (;;) {
    const next = out.replace(/\s*\([^()]*\)/g, '');
    if (next === out) return out;
    out = next;
  }
}

/**
 * Where a gloss would go after a term that ends at `end`: past a closing
 * quote or emphasis that touches it («"عبادة" (worship)»), or null when the
 * term is joined to what follows, so that a gloss would split a word:
 * «adab-based», «عبادة's», «adab_rule».
 */
function glossPoint(english: string, end: number): number | null {
  if (english[end] === '-') return null;
  let at = end;
  while (at < english.length && CLOSERS.includes(english[at])) at++;
  const next = english.codePointAt(at);
  if (next !== undefined && /[\p{L}\p{N}]/u.test(String.fromCodePoint(next))) return null;
  return at;
}

function formAt(read: ReadEnglish, start: number, end: number, glossPhrases: string[]): Form {
  const { english } = read;
  // The comparison's two tests, over the same four characters.
  if (GLOSS_FOLLOWS.test(english.slice(end, end + 4))) return 'glossed';
  if (OPENS_BEFORE.test(english.slice(Math.max(0, start - 4), start))) return 'aside';
  // The distance is counted with parentheses left out. A gloss this pass adds
  // is a parenthesis, so adding one for another term can never push these
  // words out of reach, and a second run sees what the first saw.
  const before = withoutParentheses(english.slice(0, start)).slice(-NEAR);
  const after = withoutParentheses(english.slice(end)).slice(0, NEAR);
  const around = foldPhrase(`${before} | ${after}`);
  if (glossPhrases.some((phrase) => phrasePattern(phrase, true).test(around))) return 'near';
  if ((read.depth[start] ?? 0) > 0) return 'inside';
  return 'bare';
}

/**
 * Whether a run of Arabic in the English holds `term`: it is that term, or it
 * is longer and the term is among its words. A run that is another term whole
 * («رضي الله عنهما») does not hold this one.
 */
function runHolds(run: ArabicRun, term: Term): boolean {
  if (run.whole !== null && run.words.length === term.words.length) return run.whole === term;
  return placesOf(run.words, term.words, new Set()).length > 0;
}

/** Whether a segment's English keeps `term` in Arabic script anywhere. */
function keepsInArabic(read: ReadEnglish, term: Term): boolean {
  return read.runs.some((run) => runHolds(run, term));
}

interface Place {
  start: number;
  end: number;
}

/** Where a folded Latin phrase stands in the English, as whole words: offsets in the original. */
function latinPlaces(read: ReadEnglish, latin: string): Place[] {
  const places: Place[] = [];
  const { text, starts, ends } = read.folded;
  const silent = (at: number) => foldLatinChar(read.english[at]) === '';
  for (const match of text.matchAll(phrasePattern(latin, false))) {
    let start = starts[match.index];
    let end = ends[match.index + match[0].length - 1];
    // What the fold drops belongs to the word it stands in: a mark written
    // after its letter («a» + a combining macron), and the ʿ, ʾ or apostrophe
    // a transliteration begins or ends with («duʿāʾ», «ʿazm»). Without this
    // the gloss went in before the last one: «duʿā (supplication)ʾ».
    while (end < read.english.length && silent(end)) end++;
    while (start > 0 && silent(start - 1)) start--;
    places.push({ start, end });
  }
  return places;
}

// ------------------------------------------------------------------ the pass

interface Occurrence {
  segment: number;
  start: number;
  end: number;
  form: Form;
  /** A gloss may be added here if this is the term's first bare place. */
  place: boolean;
}

/**
 * Apply the glossary to a card's segments. See the top of this file for what
 * it does and what it leaves alone.
 *
 * `added[].at` is the offset, in the returned segment's English, where the
 * added text (a space and the parenthesis) begins, so the card can show which
 * words are the app's.
 */
export function applyGlossary(
  segments: TranslatedSegment[],
  glossary: GlossaryEntry[],
): GlossaryPassResult {
  const terms = readGlossary(glossary);
  const written = segments
    .map((segment, index) => ({ segment, index }))
    .filter(({ segment }) => isModelWritten(segment) && segment.english.trim() !== '');
  if (terms.length === 0 || written.length === 0) return { segments, added: [], flags: [] };

  // (a) Every place a kept term stands, then one gloss for each term that has
  // none anywhere on the card.
  const reads = new Map(
    written.map(({ segment, index }) => [index, readEnglish(segment.english, terms)]),
  );
  const foldedArabic = new Map(
    written.map(({ segment, index }) => [index, letterFold(segment.arabic)]),
  );
  const insertions: { segment: number; at: number; text: string; arabic: string }[] = [];
  const takenPlaces = new Set<string>();
  for (const term of terms) {
    if (term.gloss === null) continue;
    const letters = term.words.map((word) => word.fold).join(' ');
    const occurrences: Occurrence[] = [];
    for (const { index } of written) {
      const read = reads.get(index)!;
      for (const run of read.runs) {
        if (!runHolds(run, term)) continue;
        occurrences.push({
          segment: index,
          start: run.start,
          end: run.end,
          form: formAt(read, run.start, run.end, term.glossPhrases),
          // Only a run that is the term and nothing else: a term inside a
          // longer run is part of a quotation, and a gloss does not go into
          // the middle of one or after words it does not gloss.
          place: run.whole === term && glossPoint(read.english, run.end) !== null,
        });
      }
      if (term.latin !== null) {
        const places = latinPlaces(read, term.latin);
        if (places.length === 0) continue;
        // A gloss is added after the Latin term only beside its own Arabic:
        // the segment's Arabic has the term's letters (as part of a word too,
        // so «إيمانه» answers for «īmān»). An entry whose English begins with
        // an ordinary word («fear (khawf)») would otherwise be given its
        // parenthesis wherever that word first stood on a card. A gloss the
        // model gave it in any other segment still counts as the card's.
        const beside = foldedArabic.get(index)!.includes(letters);
        // Not inside a longer entry's own term: the «kufr» of «dār al-kufr»
        // is that entry's.
        const longer = terms
          .filter((other) => other !== term && other.head !== null && other.head.length > term.latin!.length)
          .flatMap((other) => latinPlaces(read, other.head!));
        for (const place of places) {
          if (longer.some((other) => other.start <= place.start && other.end >= place.end)) continue;
          occurrences.push({
            segment: index,
            ...place,
            form: formAt(read, place.start, place.end, term.glossPhrases),
            // Nor in the middle of a compound: «adab-based».
            place: beside && glossPoint(read.english, place.end) !== null,
          });
        }
      }
    }
    if (occurrences.some((occurrence) => occurrence.form !== 'bare' && occurrence.form !== 'inside')) {
      continue;
    }
    const first = occurrences
      .filter((occurrence) => occurrence.place && occurrence.form === 'bare')
      .sort((a, b) => a.segment - b.segment || a.start - b.start)[0];
    if (!first) continue;
    const at = glossPoint(reads.get(first.segment)!.english, first.end);
    if (at === null) continue;
    const key = `${first.segment}:${at}`;
    if (takenPlaces.has(key)) continue;
    takenPlaces.add(key);
    insertions.push({ segment: first.segment, at, text: ` (${term.gloss})`, arabic: term.entry.arabic });
  }

  const out = [...segments];
  const added: GlossAdded[] = [];
  const bySegment = new Map<number, typeof insertions>();
  for (const insertion of insertions) {
    bySegment.set(insertion.segment, [...(bySegment.get(insertion.segment) ?? []), insertion]);
  }
  for (const [index, list] of [...bySegment].sort((a, b) => a[0] - b[0])) {
    list.sort((a, b) => a.at - b.at);
    let english = segments[index].english;
    let wording = segments[index].modelWording;
    let shift = 0;
    for (const insertion of list) {
      const at = insertion.at + shift;
      english = english.slice(0, at) + insertion.text + english.slice(at);
      // The model's wording of scripture marked in this English (FOUND_ISSUES
      // 133) moves with the text, or takes in a gloss added inside it.
      wording = shiftModelWording(wording, at, insertion.text.length);
      added.push({ segment: index, at, text: insertion.text, arabic: insertion.arabic });
      shift += insertion.text.length;
    }
    out[index] = { ...segments[index], english, ...(wording ? { modelWording: wording } : {}) };
  }

  // (b) Read from the English as it now stands, so that a second run over
  // this result sees what this one saw.
  const flags: GlossaryFlag[] = [];
  for (const { index } of written) {
    const segment = out[index];
    const read =
      segment === segments[index] ? reads.get(index)! : readEnglish(segment.english, terms);
    const folded = read.folded.text;
    const words = printedWords(segment.arabic);
    // Words a term has already been found in: a word inside a longer entry is
    // that entry's. Every term is looked for without the accusative alif
    // first, then with it, so the allowance never takes a word from the entry
    // that is written that way.
    const taken = new Set<number>();
    const found = new Set<Term>();
    for (const alif of [false, true]) {
      for (const term of terms) {
        const places = placesOf(words, term.words, taken, alif);
        if (places.length === 0) continue;
        found.add(term);
        for (const at of places) {
          for (let offset = 0; offset < term.words.length; offset++) taken.add(at + offset);
        }
      }
    }
    for (const term of terms) {
      if (!found.has(term) || term.conditional) continue;
      if (keepsInArabic(read, term)) continue;
      if (term.phrases.some((phrase) => phrasePattern(phrase, true).test(folded))) continue;
      flags.push({ segment: index, arabic: term.entry.arabic, english: term.entry.english });
    }
  }

  // With nothing added the caller gets its own array back, so "nothing was
  // done" can be told by identity.
  return { segments: added.length > 0 ? out : segments, added, flags };
}
