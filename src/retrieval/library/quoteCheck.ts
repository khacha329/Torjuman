import { letterFold } from '../../lib/arabic';

// What the app does around the passages a model picks, none of which lets a
// model's words onto a card as a quotation.
//
// The pattern is the verified ḥadīth excerpt's (retrieval/excerptUnits.ts,
// FOUND_ISSUES 138): the app cuts each fetched page into numbered sentences,
// the model answers with a text and the numbers of the first and last
// sentence, and the app takes its own slice of the page between them. The
// model also writes the words it means to quote; they are never shown, only
// checked: they must stand, word for word after folding, inside the slice.
// A model that points at the wrong sentences, or misremembers what they say,
// has its passage left off the card.
//
// Nothing here alters fetched text. Offsets index the page string exactly as
// the source returned it; the folds below build parallel strings for
// comparison only, as `normalize` does for block search (lib/arabic.ts).

/**
 * The honorific ligatures a source writes as one character where another
 * edition writes the words. Measured by the source spike on 9260: turath's
 * text matched Shamela's on 3,767 of 3,784 pages once its map of 16 was
 * expanded, and the pages it sampled of the rest differed only by two it had
 * left out (﵌, and عليها السلام). Its map is not in its results, so this list
 * is not a copy of it: it is the commoner honorifics of U+FD40–FD4D and
 * U+FDFA–FDFF, those two included, and not all of that range. Shamela's own text writes the
 * words; a page from another source may not, and a quotation written either
 * way must match the other. A ligature missing here makes a quotation fail
 * the check and be dropped, never match wrongly.
 */
const LIGATURES: [string, string][] = [
  ['ﷺ', 'صلى الله عليه وسلم'], // ﷺ
  ['﵌', 'صلى الله عليه وآله وسلم'], // ﵌
  ['ﷻ', 'جل جلاله'], // ﷻ
  ['﷿', 'عز وجل'], // ﷿
  ['﷾', 'سبحانه وتعالى'], // ﷾
  ['﵀', 'رحمه الله'], // ﵀
  ['﵁', 'رضي الله عنه'], // ﵁
  ['﵂', 'رضي الله عنها'], // ﵂
  ['﵃', 'رضي الله عنهم'], // ﵃
  ['﵄', 'رضي الله عنهما'], // ﵄
  ['﵅', 'رضي الله عنهن'], // ﵅
  ['﵇', 'عليه السلام'], // ﵇
  ['﵈', 'عليهم السلام'], // ﵈
  ['﵉', 'عليهما السلام'], // ﵉
  ['﵊', 'عليه الصلاة والسلام'], // ﵊
  ['﵍', 'عليها السلام'], // ﵍
];

/**
 * The fold a quotation is compared by: the ligatures expanded, then
 * `letterFold` (normalize, then letters and single spaces only), so the
 * harakāt, the alif and yāʾ forms, tanwīn written before or after its alif,
 * «…» against ((…)), and punctuation all stop mattering. Returns the folded
 * words.
 */
export function quoteWords(text: string): string[] {
  let expanded = text;
  for (const [ligature, words] of LIGATURES) expanded = expanded.split(ligature).join(` ${words} `);
  const folded = letterFold(expanded);
  return folded === '' ? [] : folded.split(' ');
}

/** Whether `needle`'s words stand, in order and unbroken, among `haystack`'s. */
export function wordsWithin(needle: string[], haystack: string[]): boolean {
  if (needle.length === 0 || needle.length > haystack.length) return false;
  outer: for (let at = 0; at + needle.length <= haystack.length; at++) {
    for (let k = 0; k < needle.length; k++) {
      if (haystack[at + k] !== needle[k]) continue outer;
    }
    return true;
  }
  return false;
}

/** One sentence of a page: offsets into the page text exactly as fetched, end exclusive. */
export interface PageUnit {
  start: number;
  end: number;
}

// A sentence ends at an Arabic or Latin full stop, question or exclamation
// mark, or a colon, with any closing bracket or quotation mark after it, as
// `splitSentences` cuts prose for the on-device model; and at a line break,
// since a source's lines are paragraphs.
const UNIT_END = /[.؟?!:][)»”"\]]*(?=\s)|\n+/g;
/** A sentence longer than this is cut again at its Arabic commas, so a pick can be narrow. */
const UNIT_MAX_CHARS = 400;

/**
 * The page's text cut into sentences, by offset. Whitespace between
 * sentences belongs to none; a unit is never empty.
 */
export function pageUnits(text: string): PageUnit[] {
  const raw: PageUnit[] = [];
  let from = 0;
  UNIT_END.lastIndex = 0;
  for (let match = UNIT_END.exec(text); match; match = UNIT_END.exec(text)) {
    const end = match[0].startsWith('\n') ? match.index : match.index + match[0].length;
    raw.push({ start: from, end });
    from = match.index + match[0].length;
  }
  raw.push({ start: from, end: text.length });

  const units: PageUnit[] = [];
  for (const unit of raw) {
    for (const piece of cutLong(text, unit)) {
      const trimmed = trim(text, piece);
      if (trimmed.end > trimmed.start) units.push(trimmed);
    }
  }
  return units;
}

function cutLong(text: string, unit: PageUnit): PageUnit[] {
  if (unit.end - unit.start <= UNIT_MAX_CHARS) return [unit];
  const pieces: PageUnit[] = [];
  let from = unit.start;
  for (let at = text.indexOf('،', unit.start); at !== -1 && at < unit.end; at = text.indexOf('،', at + 1)) {
    if (at + 1 - from >= UNIT_MAX_CHARS / 2) {
      pieces.push({ start: from, end: at + 1 });
      from = at + 1;
    }
  }
  pieces.push({ start: from, end: unit.end });
  // A piece with no comma to cut at (unpunctuated text, which Shamela's
  // pages can be) is cut at the last space before the limit, so no unit, and
  // so no passage, outgrows the budgets that rest on sentences (the review
  // of ccb6f26: one unit could carry a whole 16,000-character page).
  return pieces.flatMap((piece) => wrapAtSpaces(text, piece));
}

function wrapAtSpaces(text: string, unit: PageUnit): PageUnit[] {
  const out: PageUnit[] = [];
  let from = unit.start;
  while (unit.end - from > UNIT_MAX_CHARS) {
    const space = text.lastIndexOf(' ', from + UNIT_MAX_CHARS);
    const cut = space > from ? space : from + UNIT_MAX_CHARS;
    out.push({ start: from, end: cut });
    from = cut;
  }
  out.push({ start: from, end: unit.end });
  return out;
}

function trim(text: string, unit: PageUnit): PageUnit {
  let { start, end } = unit;
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  return { start, end };
}

/** A quotation the model chose: a text, its first and last sentence (1-based), and the words it means. */
export interface QuoteChoice {
  first: number;
  last: number;
  words: string;
}

/** At most this many sentences a passage: a card points at sources, it does not reproduce them. */
const MAX_UNITS = 12;
/** A quotation of fewer words than this proves nothing about the page. */
const MIN_WORDS = 3;

/** Why a choice is not on the card. */
export type QuoteRejection = 'out-of-range' | 'too-long' | 'too-short' | 'not-verbatim' | 'not-on-page';

export const QUOTE_REJECTIONS: Record<QuoteRejection, string> = {
  'out-of-range': 'it named sentences the page does not have',
  'too-long': `it ran over ${MAX_UNITS} sentences`,
  'too-short': `it quoted fewer than ${MIN_WORDS} words`,
  'not-verbatim': 'the words it gave are not, word for word, in the sentences it named',
  'not-on-page': 'the slice did not match the fetched page',
};

export type QuoteCheck = { ok: true; arabic: string } | { ok: false; reason: QuoteRejection };

/**
 * The slice of `pageText` the choice names, checked: the sentences exist,
 * there are not too many, the model's own words stand inside the slice word
 * for word, and the slice is, folded, a run of the page's words. `arabic` is
 * the page's own characters between the first sentence's start and the
 * last's end.
 */
export function checkQuote(pageText: string, units: PageUnit[], choice: QuoteChoice): QuoteCheck {
  const { first, last } = choice;
  if (!Number.isInteger(first) || !Number.isInteger(last) || first < 1 || last < first || last > units.length) {
    return { ok: false, reason: 'out-of-range' };
  }
  if (last - first + 1 > MAX_UNITS) return { ok: false, reason: 'too-long' };

  const arabic = pageText.slice(units[first - 1].start, units[last - 1].end);
  const sliceWords = quoteWords(arabic);
  const claimed = quoteWords(choice.words);
  if (claimed.length < MIN_WORDS || sliceWords.length < MIN_WORDS) return { ok: false, reason: 'too-short' };
  if (!wordsWithin(claimed, sliceWords)) return { ok: false, reason: 'not-verbatim' };
  if (!wordsWithin(sliceWords, quoteWords(pageText))) return { ok: false, reason: 'not-on-page' };
  return { ok: true, arabic };
}
