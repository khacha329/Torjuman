import type { ModelWording, TranslatedSegment } from '../types';
import { letterFold, mushafWords } from '../lib/arabic';
import { hadithJsonCollection } from './hadithJson';

// The model's own English for scripture it left inside a prose segment, found
// and marked as the model's (FOUND_ISSUES 133, the owner's order of
// 2026-11-29: "Mark it visibly as the model's rendering … so it can't be
// mistaken for the verse's translation. Apply the same to ḥadīth wording woven
// into prose … Never present model text for scripture without that marking.").
//
// Two kinds reach a prose segment's English:
//   - a verse the book marks as a quotation, woven into commentary that the
//     model translated whole (121): the verse's verified segments follow the
//     prose, and the prose keeps the model's rendering of it;
//   - a ḥadīth's words the commentary quotes between the book's quotation
//     marks («…», ((…))), which no ḥadīth segment holds. On the comparison's
//     181 Gemini cards 115 such runs of four words or more stand in prose
//     segments, 52 of them words of a matn the book prints; on the owner's
//     own 181 cards, 72 and 33.
//
// Where in the English the rendering is: a model is not asked to mark it, and
// the prompt is not changed for this (a prompt change re-records check Q and
// every card's cache key). What the model does do, measured on those cards,
// is carry the book's brackets and quotation marks into its English in the
// same order: «(وَتُوبُوا إِلَى اللَّهِ جَمِيعاً)» comes back «(And turn to
// Allah in repentance, all of you)». So the quotations of the Arabic and of
// the English are listed (`quotationGroups`), and only where the two lists are
// as long as each other is the n-th of the English taken for the n-th of the
// Arabic (`locateRenderings`). Anything else (the model dropped a bracket,
// added one, rendered the verse without marks, or left it out) and nothing is
// guessed: the whole English of the segment is marked as the model's,
// including its wording of the verse or ḥadīth (`span` absent).

/** A quotation in a text: its marks included (`start`, `end`), and the words inside. */
export interface QuotationGroup {
  start: number;
  end: number;
  words: number;
}

/**
 * Fewer words than this between quotation marks are not a quotation of
 * scripture on either side: a glossed term «(faith)», a single word the
 * commentary explains «((الخوف))», «(حَبَّةٍ)».
 */
export const MIN_QUOTED_WORDS = 3;

const ARABIC_LETTER = /[\u0621-\u064A\u0671]/g;
const LATIN_LETTER = /[A-Za-z\u00C0-\u024F\u1E00-\u1EFF]/g;
const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;

/**
 * The quotations of `text`, in order: between ((…)), (…), ﴿…﴾, «…», “…”,
 * "…", and in English ‘…’ and '…' at word boundaries. Citations (a digit
 * inside, once anything in square brackets is set aside: «(النساء: ١٦٦)»,
 * «(Al-Mumtahanah: part of ayah 1)») and quotations mostly in the other
 * script are left out, and so is an English parenthesis straight after a word
 * in Arabic script, which is the model's gloss of it («رحمه الله (may Allah
 * have mercy on him)»).
 *
 * In the Arabic the book's round brackets are read as alternating marks, not
 * as pairs: Shamela's text opens many a verse with «)» («قال تعالى:) يَا
 * أَيُّهَا … أَوْلِيَاءَ)»).
 */
export function quotationGroups(text: string, script: 'arabic' | 'english'): QuotationGroup[] {
  const pairs: [string, string][] = [['((', '))'], ['﴿', '﴾'], ['«', '»'], ['“', '”'], ['"', '"']];
  if (script === 'english') pairs.push(['‘', '’']);
  const groups: QuotationGroup[] = [];
  let at = 0;
  const wordStart = (i: number) => i === 0 || /[\s([{:—–-]/.test(text[i - 1]);
  const wordEnd = (i: number) => i >= text.length || /[\s)\]},.;:!?—–-]/.test(text[i]);
  while (at < text.length) {
    let close: string | null = null;
    let open = '';
    for (const [o, c] of pairs) {
      if (text.startsWith(o, at)) {
        open = o;
        close = c;
        break;
      }
    }
    if (close === null) {
      if (text[at] === '(' || (script === 'arabic' && text[at] === ')')) {
        open = text[at];
        close = ')';
      } else if (script === 'english' && text[at] === "'" && wordStart(at)) {
        open = "'";
        close = "'";
      }
    }
    if (close === null) {
      at++;
      continue;
    }
    let end = -1;
    if (open === '(' || open === ')') {
      // English: nested pairs; Arabic: the next round bracket of either way.
      let depth = 0;
      for (let i = at + 1; i < text.length; i++) {
        if (script === 'english' && text[i] === '(') depth++;
        else if (text[i] === ')' || (script === 'arabic' && text[i] === '(')) {
          if (depth === 0) {
            end = i + 1;
            break;
          }
          depth--;
        }
      }
    } else {
      for (let i = text.indexOf(close, at + open.length); i >= 0; i = text.indexOf(close, i + 1)) {
        if (open !== "'" || wordEnd(i + 1)) {
          end = i + close.length;
          break;
        }
      }
    }
    if (end < 0) {
      at += open.length;
      continue;
    }
    const inner = text.slice(at + open.length, end - close.length);
    const plain = inner.replace(/\[[^\]]*\]/g, ' ');
    const arabic = count(plain, ARABIC_LETTER);
    const latin = count(plain, LATIN_LETTER);
    const ownScript = script === 'arabic' ? arabic > latin : latin > arabic;
    const words = script === 'arabic' ? mushafWords(plain).filter((word) => word.folded !== '').length : plain.split(/\s+/).filter((word) => count(word, LATIN_LETTER) > 0).length;
    const gloss = script === 'english' && open === '(' && /[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFF][\s\u00A0]*$/.test(text.slice(Math.max(0, at - 3), at));
    if (ownScript && !/[0-9٠-٩]/.test(plain) && !gloss && words >= MIN_QUOTED_WORDS) groups.push({ start: at, end, words });
    at = end;
  }
  return groups;
}

/**
 * For each target (a span of `arabic` that is scripture: a woven verse, a
 * quoted ḥadīth), the span of `english` that renders it, or null when that
 * cannot be said (see the head of this file): the two texts' quotations are
 * not as many, a target lies in no quotation of the Arabic, or the English
 * quotation is out of all proportion to the Arabic one (under half its words,
 * or five times as many).
 */
export function locateRenderings(
  arabic: string,
  english: string,
  targets: readonly { start: number; end: number }[],
): ({ start: number; end: number }[] | null) {
  const inArabic = quotationGroups(arabic, 'arabic');
  const inEnglish = quotationGroups(english, 'english');
  if (inArabic.length === 0 || inArabic.length !== inEnglish.length) return null;
  const spans: { start: number; end: number }[] = [];
  for (const target of targets) {
    const overlap = (group: QuotationGroup) => Math.max(0, Math.min(group.end, target.end) - Math.max(group.start, target.start));
    let best = -1;
    inArabic.forEach((group, index) => {
      if (overlap(group) > 0 && (best < 0 || overlap(group) > overlap(inArabic[best]))) best = index;
    });
    if (best < 0) return null;
    const source = inArabic[best];
    const rendering = inEnglish[best];
    if (rendering.words * 2 < source.words || rendering.words > source.words * 5) return null;
    spans.push({ start: rendering.start, end: rendering.end });
  }
  return spans;
}

/** An editor's footnote marker, «(١)» to «(٩٩٩)». */
const FOOTNOTE_MARKER = /\([0-9٠-٩]{1,3}\)/g;

/**
 * The book's marks for speech, ((…)) and «…». Inside ((…)) a footnote marker
 * «(١)» may stand; any other parenthesis ends the match, as before 148.
 */
const QUOTED_SPEECH = /\(\(((?:[^()]|\([0-9٠-٩]{1,3}\))+)\)\)|«([^«»]+)»/g;

/**
 * Runs of a ḥadīth's words that a prose segment's Arabic quotes between the
 * book's marks for speech, ((…)) and «…», at least MIN_QUOTED_WORDS long:
 * the commentary's quotations of the ḥadīth it explains. Verses are bracketed
 * singly and are found by detection instead.
 */
export function quotedSpeechIn(arabic: string): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  for (const match of arabic.matchAll(QUOTED_SPEECH)) {
    const inner = match[1] ?? match[2] ?? '';
    if (mushafWords(inner).filter((word) => word.folded !== '').length < MIN_QUOTED_WORDS) continue;
    // A digit makes the quotation a citation («البخاري ١٢٣»), except a
    // footnote marker «(١)», which the editor sets inside a quoted ḥadīth as
    // anywhere else: until FOUND_ISSUES 148 one was enough to leave the
    // ḥadīth unmarked, and on a Sources quote to send it to the model.
    if (/[0-9٠-٩]/.test(inner.replace(FOOTNOTE_MARKER, ''))) continue;
    out.push({ start: match.index ?? 0, end: (match.index ?? 0) + match[0].length });
  }
  return out;
}

/** Four words in a row, as the ḥadīth search compares texts. */
const RUN = 4;

/**
 * The ḥadīth segment of the card whose words a quotation is, or null: four
 * of its words in a row (letterFold) are that segment's, or, for a
 * quotation shorter than that, all of them.
 */
export function hadithQuoted(quoted: string, segments: readonly TranslatedSegment[]): number | null {
  const words = letterFold(quoted).split(' ').filter(Boolean);
  const runs = (list: string[]) => {
    const out = new Set<string>();
    const n = Math.min(RUN, list.length);
    for (let i = 0; i + n <= list.length; i++) out.add(list.slice(i, i + n).join(' '));
    return out;
  };
  const wanted = runs(words);
  // A verified one first: the same words can be in a part with no English
  // and in the whole ḥadīth beside it (review of 133).
  let first: number | null = null;
  for (const [index, segment] of segments.entries()) {
    if (segment.type !== 'hadith') continue;
    const own = letterFold(segment.arabic).split(' ').filter(Boolean);
    const n = Math.min(RUN, words.length);
    let found = false;
    for (let i = 0; i + n <= own.length && !found; i++) found = wanted.has(own.slice(i, i + n).join(' '));
    if (!found) continue;
    if (hasVerifiedHadith(segment)) return index;
    first ??= index;
  }
  return first;
}

/** Whether a ḥadīth segment shows verified English: its own, or the whole ḥadīth behind its toggle. */
export function hasVerifiedHadith(segment: TranslatedSegment): boolean {
  return (
    (segment.english.trim() !== '' && (segment.source === 'sunnah.com' || segment.source === 'hadith-json')) ||
    Boolean(segment.wholeHadith?.english.trim())
  );
}

/**
 * The label under a segment whose English holds the model's wording of
 * scripture, in the owner's words: «model's wording of 9:40; verified
 * translation below».
 */
export function modelWordingLabel(marks: readonly ModelWording[]): string {
  const whole = marks.some((mark) => mark.span === undefined);
  const parts = wordingParts(marks);
  // The label says which words it means by their style, so it does not lean
  // on colour or on a hover (the tablet has none).
  return whole
    ? `Dashed line: this English is the model's and may hold its own wording of ${parts.join('. And of ')}.`
    : `In italics, dashed underline: the model's wording of ${parts.join('. And of ')}.`;
}

/** What the marks render and where each one's verified translation is: «9:40; verified translation below». */
function wordingParts(marks: readonly ModelWording[]): string[] {
  const named = (list: readonly ModelWording[]) => [...new Set(list.map((mark) => mark.name))].join(', ');
  const parts: string[] = [];
  const groups: [ModelWording['where'], string][] = [
    ['below', 'verified translation below'],
    ['above', 'verified translation above'],
    ['none', 'no verified translation is shown'],
  ];
  for (const [where, tail] of groups) {
    const list = marks.filter((mark) => mark.where === where);
    if (list.length > 0) parts.push(`${named(list)}; ${tail}`);
  }
  return parts;
}

/**
 * A segment's English as "Copy English" puts it on the clipboard, with the
 * model's wording of scripture marked in text, since a clipboard keeps no
 * italics and no dashed line (FOUND_ISSUES 134, the owner's "Never present
 * model text for scripture without that marking"). Each found rendering is
 * put between asterisks, and a line in brackets after the English says what
 * they mark, in the screen label's words; where the renderings could not be
 * placed (`spans` empty, the screen's dashed line) the bracketed line says the
 * whole English is the model's and may hold its wording. `marks` and `spans`
 * are the card's own reading of them (`wordingOf` in TranslationCardView), so
 * the clipboard and the screen mark the same words. With no marks the English
 * is returned as it is.
 */
export function copiedEnglish(
  english: string,
  marks: readonly ModelWording[],
  spans: readonly { start: number; end: number }[],
): string {
  if (marks.length === 0) return english;
  const parts = wordingParts(marks).join('. And of ');
  if (spans.length === 0) {
    return `${english}\n[This English is the model's and may hold its own wording of ${parts}.]`;
  }
  let out = '';
  let at = 0;
  for (const span of spans) {
    out += `${english.slice(at, span.start)}*${english.slice(span.start, span.end)}*`;
    at = span.end;
  }
  out += english.slice(at);
  return `${out}\n[Between asterisks: the model's wording of ${parts}.]`;
}

/**
 * A ḥadīth segment as a label names it: «Riyāḍ aṣ-Ṣāliḥīn 60», «Ṣaḥīḥ Muslim
 * 8a», «Ṣaḥīḥ al-Bukhārī», or its reference as it stands. For a segment from
 * sunnah.com's dump (`fromDump`, plan step 4) a reference of the `slug:number`
 * form is shown with its number. On the card path that form is the citation
 * of a citable entry («muslim:8a»); on device it is the book entity's own
 * reference. A model's citation is kept as the model wrote it («Ṣaḥīḥ Muslim
 * 8»), which this pattern does not read, unless the model wrote the slug form
 * itself, or for one of the two unnumbered dump rows (Nasāʾī, Q11).
 */
function hadithName(segment: TranslatedSegment): string {
  if (segment.partOf) return segment.partOf;
  const reference = segment.reference ?? '';
  // Every citation form `hadithCitation` prints: «8a», «715aa», «546b-d»,
  // «884b, c», «5208, 5209», «5709-5712», «1697/1698a», «Introduction 9».
  const match = /^([a-z-]+):(\d+[a-z]{0,2}(?:\s*[-,/]\s*(?:\d+[a-z]{0,2}|[a-z]{1,2}))*|Introduction \d+)$/i.exec(reference);
  const collection = match ? hadithJsonCollection(match[1]) : undefined;
  if (!match || !collection) return reference || 'the ḥadīth';
  return collection.citableNumbers || segment.source === 'sunnah.com' || segment.fromDump
    ? `${collection.displayName} ${match[2]}`
    : collection.displayName;
}

/** The name of an unidentified quotation: in this kind of sharḥ ((…)) is nearly always a ḥadīth or a report. */
export const UNIDENTIFIED_QUOTATION = 'a quoted ḥadīth or report';

/** A verse woven into a prose segment, as enrichment found it (121): its span in `text`, and what follows. */
export interface WovenVerse {
  start: number;
  end: number;
  name: string;
  where: ModelWording['where'];
}

/**
 * The card's segments with `modelWording` set on every segment of the
 * model's prose whose English renders scripture: the verses enrichment wove
 * (`woven`, by segment index, with the Arabic their offsets are in), and the
 * ḥadīth quotations of its Arabic (`quotedSpeechIn`). A quotation whose words
 * are a ḥadīth segment's of the same card is named after it, with where its
 * verified English stands; any other is «a quoted ḥadīth or report» with no
 * verified translation. Nothing a segment arrived with survives: the field is
 * set here outright, or left off.
 */
export function markModelWording(
  segments: readonly TranslatedSegment[],
  woven: ReadonlyMap<number, { text: string; verses: readonly WovenVerse[] }> = new Map(),
): TranslatedSegment[] {
  return segments.map((segment, index) => {
    const { modelWording: _ignored, ...plain } = segment;
    if (segment.type !== 'prose' || (segment.source !== 'model' && segment.source !== 'offline') || segment.english.trim() === '') {
      return segment.modelWording === undefined ? segment : plain;
    }
    const known = woven.get(index);
    const text = known?.text ?? segment.arabic;
    const targets: ({ start: number; end: number } & Omit<ModelWording, 'span'>)[] = (known?.verses ?? []).map((verse) => ({
      start: verse.start,
      end: verse.end,
      kind: 'quran',
      name: verse.name,
      where: verse.where,
    }));
    for (const quote of quotedSpeechIn(text)) {
      if (targets.some((target) => target.start < quote.end && target.end > quote.start)) continue;
      const found = hadithQuoted(text.slice(quote.start, quote.end), segments);
      const verified = found !== null && hasVerifiedHadith(segments[found]);
      targets.push({
        ...quote,
        kind: 'hadith',
        name: verified ? hadithName(segments[found]) : UNIDENTIFIED_QUOTATION,
        where: verified ? (found > index ? 'below' : 'above') : 'none',
      });
    }
    if (targets.length === 0) return segment.modelWording === undefined ? segment : plain;
    targets.sort((a, b) => a.start - b.start);
    const spans = locateRenderings(text, segment.english, targets);
    return {
      ...plain,
      modelWording: targets.map(({ kind, name, where }, at) => ({ kind, name, where, ...(spans ? { span: spans[at] } : {}) })),
    };
  });
}

/**
 * Spans moved by text the glossary pass puts into an English (` (gloss)` at
 * `at`): a span after it moves on, a span around it grows.
 */
export function shiftModelWording(marks: readonly ModelWording[] | undefined, at: number, length: number): ModelWording[] | undefined {
  if (!marks) return marks;
  return marks.map((mark) => {
    if (!mark.span) return mark;
    const { start, end } = mark.span;
    if (at <= start) return { ...mark, span: { start: start + length, end: end + length } };
    if (at < end) return { ...mark, span: { start, end: end + length } };
    return mark;
  });
}
