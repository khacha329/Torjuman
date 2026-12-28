import type { MatchedNote, MatchedParagraph, MatnPlace, MatnSharhResult } from '../types';
import { markedPattern } from '../lib/arabic';
import { likeness, wordFor, wordsOf, type SourceBlock, type Word } from './matnAlign';
import { isDivider, isDots, pagesInPrintedOrder, type MatnSharhBook } from './matnSharh';

// Which passage of a sharḥ explains which words of its matn, for a sharḥ that
// quotes the matn and then explains it (docs/plans/sharh-layouts.md).
//
// matnSharh.ts reads another layout: matn at the top of the page, numbered
// notes under it. Here nothing is numbered, and the signs that open a passage
// change inside one book: "the author said", "the third verse", a star, a line
// that says only "sharḥ". So no sign is relied on alone. A paragraph that opens
// with a quotation is a candidate, and the matn's own order settles it: of all
// the places the quotations could have, the best run that only moves forward.
//
// - A quotation that moves forward opens a passage, and is a note.
// - One inside the passage being explained is a phrase of it (`within`).
// - Any other is a mention, a proof, or a verse the matn does not have there.
//
// Pure, as matnSharh.ts is: blocks and pages in, places out. No table of every
// word against every word is kept, so a long book costs time, not memory.

/** A note of a sharḥ that quotes: `MatchedNote`, and what this layout adds. */
export interface QuotedNote extends MatchedNote {
  /** The first matn word of the passage; `place` is its last. */
  from: MatnPlace;
  /** For a phrase: the block that opens the passage it belongs to. */
  within: string | null;
}

export type QuotedResult =
  | { kind: 'matched'; notes: QuotedNote[]; paragraphs: MatchedParagraph[] }
  | Exclude<MatnSharhResult, { kind: 'matched' }>;

// ---------------------------------------------------------------------------
// Reading the sharḥ: paragraphs that open with a quotation
// ---------------------------------------------------------------------------

const anyOf = (...written: string[]) => `(?:${written.map(markedPattern).join('|')})`;
const LETTER = 'ء-يٱ';
const word = (...written: string[]) => new RegExp(`(?<![${LETTER}])[وف]?${anyOf(...written)}(?![${LETTER}])`, 'u');

/** Words put before a quotation of the matn. */
const NAMES_THE_MATN = word('قوله', 'قال', 'قول', 'يقول', 'بقوله', 'المؤلف', 'المصنف', 'الماتن', 'الشارح', 'الآية', 'آية', 'الحديث', 'الموضع');
/** Who wrote the matn: said of a quotation, it is the matn, whatever else is said with it. */
const NAMES_ITS_AUTHOR = word('المؤلف', 'المصنف', 'الماتن');
/** Words put before a proof brought from elsewhere. */
const BRINGS_A_PROOF = word(
  'لقوله', 'كقوله', 'مثل', 'دليل', 'الدليل', 'ودليل', 'والدليل', 'كما', 'لقول', 'كقول', 'ولهذا', 'لأن', 'أيضا',
);
const SAYS_ALLAH = new RegExp(`${anyOf('قال', 'يقول', 'قول')}\\s+(?:${anyOf('الله', 'تعالى', 'النبي', 'الرسول')})`, 'u');
/** «الآية الثالثة: قوله تعالى»: numbered among the matn's own. Not «الحديث الصحيح», so the numbers are named. */
const NUMBERED = new RegExp(
  `${anyOf('الآية', 'الحديث', 'الموضع')}\\s+${anyOf(
    'الأول', 'الأولى', 'الثاني', 'الثانية', 'الثالث', 'الثالثة', 'الرابع', 'الرابعة', 'الخامس', 'الخامسة', 'السادس', 'السادسة',
    'السابع', 'السابعة', 'الثامن', 'الثامنة', 'التاسع', 'التاسعة', 'العاشر', 'العاشرة', 'الحادي', 'الحادية',
    'العشرون', 'العشرين', 'الثلاثون', 'الثلاثين', 'الأخير', 'الأخيرة',
  )}(?![${LETTER}])`,
  'u',
);
/** A line that says only that the explanation starts. */
const EXPLANATION_LINE = new RegExp(`^[\\s*•/:.\\[\\]]*(?:${anyOf('الشرح', 'شرح')}|ش)[\\s*•/:.\\[\\]]*$`, 'u');
const BULLET = /^\s*[*•]/;

/** The quotation marks a passage may open with, and what closes each. */
const MARKS: readonly [open: RegExp, close: string][] = [
  [/ـ\[/, ']ـ'],
  [/﴿/, '﴾'],
  [/«/, '»'],
  [/“/, '”'],
  [/\{/, '}'],
  [/"/, '"'],
  // Not a footnote's number, nor a verse's reference.
  [/\((?!\s*[٠-٩\d]+\s*\))/, ')'],
  [/\[(?![^\]]*[٠-٩\d]\s*\])/, ']'],
];
/**
 * Between round brackets, a prayer for the one who is named, and no quotation.
 * By its first two words: a verse may begin with «عزيز» or «عليه» alone.
 */
const PRAYER = [
  `${anyOf('رحمه', 'رحمهم', 'رضي', 'حفظه', 'صلى')}\\s+${anyOf('الله')}[^()]{0,40}`,
  `${anyOf('عليه')}\\s+${anyOf('السلام', 'الصلاة')}[^()]{0,40}`,
  `${anyOf('عز')}\\s+${anyOf('وجل')}`,
  `${anyOf('سبحانه')}\\s+${anyOf('وتعالى')}`,
  `${anyOf('تعالى')}`,
  '[ﷺﷻ﷿﵀﵁]',
].join('|');
const PRAYS = new RegExp(`\\(\\s*(?:${PRAYER})\\s*\\)`, 'gu');
/** How many letters may stand before the quotation, and how many paragraphs it may run over. */
const LONGEST_LEAD = 90;
const LONGEST_RUN = 4;
/** A quotation is alone in its paragraph when only so many words, «وقوله تعالى», stand before it. */
const SHORT_LEAD = 3;
/** A quotation of so many words or fewer is certain only near where the passage before it ended. */
const SURE_WORDS = 3;

const OPENS: Record<string, string> = { '»': '«', ')': '(', ']': '[', '}': '{', '”': '“' };

/**
 * Where a quotation that starts at `from` ends in `text`, or -1. The same mark
 * may open another inside it: a quotation in one, a footnote's number between
 * round brackets, a verse's reference between square ones. A straight mark too,
 * where the letters beside it say so.
 */
function closingOf(text: string, from: number, close: string): number {
  if (close !== '"') {
    const open = OPENS[close];
    let depth = 1;
    for (let at = from; open && at < text.length; at++) {
      if (text[at] === open) depth++;
      else if (text[at] === close && --depth === 0) return at;
    }
    // Opened more often than closed, which a misprint does: the first that closes.
    return text.indexOf(close, from);
  }
  let depth = 1;
  for (let at = text.indexOf('"', from); at >= 0; at = text.indexOf('"', at + 1)) {
    const opens = /[\s:(]/.test(text[at - 1] ?? ' ') && /[^\s.:،؛)"]/.test(text[at + 1] ?? ' ');
    depth += opens ? 1 : -1;
    if (depth === 0) return at;
  }
  return -1;
}

/** What is the editor's inside a quotation: a verse's reference, a footnote's number. */
const withoutApparatus = (text: string) => text.replace(/\[[^\]]*\]/g, ' ').replace(/\(\s*[٠-٩\d]+\s*\)/g, ' ');

/** A paragraph of the sharḥ that opens with a quotation. */
interface Quote {
  block: SourceBlock;
  words: Word[];
  /** What stands before it, or after it, says that the matn is quoted. */
  signed: boolean;
  /** It is counted among the matn's own: "the third verse". */
  numbered: boolean;
  /** A line that says only "sharḥ" follows. */
  announced: boolean;
  /** Nothing explains it: the next paragraph is another quotation. */
  listed: boolean;
}

/** The quotation a paragraph opens with, over as many paragraphs as it runs. */
interface Opening {
  /** What stands before it. */
  lead: string;
  /** From its first word on, to the end of the paragraph it closes in. */
  text: string;
  /** Where in `text` it closes, and with what. */
  end: number;
  close: string;
  /** The paragraph it closes in. */
  last: number;
}

function openingOf(rows: readonly Pick<SourceBlock, 'text'>[], row: number): Opening | null {
  const block = rows[row]!;
  let first: { at: number; length: number; close: string } | null = null;
  // Blanked, letter for letter, so that what is found stands where it is printed.
  const searched = block.text.replace(PRAYS, (prayer) => ' '.repeat(prayer.length));
  for (const [open, close] of MARKS) {
    const at = open.exec(searched);
    if (at && (!first || at.index < first.at)) first = { at: at.index, length: at[0].length, close };
  }
  if (!first || first.at > LONGEST_LEAD) return null;
  const { close } = first;
  let text = block.text.slice(first.at + first.length);
  let last = row;
  let end = closingOf(text, 0, close);
  while (end < 0 && last + 1 < rows.length && last - row < LONGEST_RUN - 1) {
    text += ` ${rows[++last]!.text}`;
    end = closingOf(text, 0, close);
  }
  if (end < 0) {
    // Never closed: what its own paragraph holds.
    last = row;
    text = block.text.slice(first.at + first.length);
    end = text.length;
  }
  return { lead: block.text.slice(0, first.at), text, end, close, last };
}

/**
 * Where the explanation of a passage starts: the paragraph its quotation
 * closes in, and what that paragraph says after it and a verse's reference. For the reader's preview,
 * which has the matn's words above it already.
 */
export function afterQuotation(rows: readonly Pick<SourceBlock, 'text'>[], row: number): { row: number; text: string } {
  const opening = openingOf(rows, row);
  if (!opening) return { row, text: rows[row]!.text };
  const { text, end, close, last } = opening;
  return { row: last, text: text.slice(end + close.length).replace(/^(?:\[[^\]]*\]|[\s.:،؛)\]»"*-])+/, '') };
}

/** A line that says nothing: only "sharḥ", or stars between two passages. */
export const saysNothing = (text: string) => EXPLANATION_LINE.test(text) || /^[\s*•]*$/.test(text);

function readQuotes(rows: readonly SourceBlock[]): Quote[] {
  const found = new Map<number, { quote: Quote; after: number; alone: boolean }>();
  rows.forEach((block, row) => {
    if (block.type === 'chapter_title') return;
    const opening = openingOf(rows, row);
    if (!opening) return;
    const { lead, text, end, close, last } = opening;
    const words = wordsOf(withoutApparatus(text.slice(0, end))).map(wordFor);
    if (!words.length) return;
    let after = last + 1;
    while (after < rows.length && (isDots(rows[after]!.text) || isDivider(rows[after]!.text))) after++;
    const announced = after < rows.length && EXPLANATION_LINE.test(rows[after]!.text);
    const numbered = NUMBERED.test(lead);
    const proof = !numbered && !NAMES_ITS_AUTHOR.test(lead) && (BRINGS_A_PROOF.test(lead) || SAYS_ALLAH.test(lead));
    const alone = wordsOf(withoutApparatus(text.slice(end))).length === 0 && wordsOf(lead).length <= SHORT_LEAD;
    const standsAlone = alone && !wordsOf(lead).length && words.length >= SURE_WORDS;
    const named = standsAlone || NAMES_THE_MATN.test(lead) || BULLET.test(lead) || close === ']ـ';
    found.set(row, {
      quote: { block, words, signed: announced || (named && !proof), numbered, announced, listed: false },
      after,
      alone,
    });
  });
  // The last of a list is left as it is: what follows it may explain it.
  for (const { quote, after, alone } of found.values()) {
    if (alone && found.get(after)?.alone && !quote.announced && !quote.numbered) quote.listed = true;
  }
  return [...found.values()].map(({ quote }) => quote);
}

// ---------------------------------------------------------------------------
// Finding a quotation's words in the matn
// ---------------------------------------------------------------------------

/** A place of the matn a quotation may have: its first and last words there, and how many agree. */
interface Place {
  from: number;
  to: number;
  agree: number;
}

const overlap = (a: Place, b: Place) => Math.min(a.to, b.to) - Math.max(a.from, b.from) + 1;
const sizeOf = (place: Place) => place.to - place.from + 1;

/** How far the two may drift apart, in words, before they are no longer the same text. */
const DRIFT = 7;
const LAST_WORD_DRIFT = 2;
/** The share of a quotation's words that the matn must hold there. */
const ENOUGH = 0.6;

const alike = (a: Word | undefined, b: Word | undefined) => a !== undefined && b !== undefined && likeness(a, b) > 0;

/** Follows two texts from a pair of words on, in one direction, over what only one of them has. */
function follow(quote: readonly Word[], matn: readonly Word[], q: number, m: number, step: 1 | -1) {
  let agree = 0;
  let last = m - step;
  while (q >= 0 && q < quote.length && m >= 0 && m < matn.length) {
    if (alike(quote[q], matn[m])) {
      agree++;
      last = m;
      q += step;
      m += step;
      continue;
    }
    let skip: [number, number] | null = null;
    for (let apart = 1; apart <= DRIFT && !skip; apart++) {
      for (let inQuote = 0; inQuote <= apart && !skip; inQuote++) {
        const [x, y] = [q + step * inQuote, m + step * (apart - inQuote)];
        // Two in a row, or one word would join texts that only share a «من». The
        // quotation's own last word has no next one: it may stand one word off.
        const goesOn =
          alike(quote[x], matn[y]) &&
          (alike(quote[x + step], matn[y + step]) || (quote[x + step] === undefined && apart <= LAST_WORD_DRIFT));
        if (goesOn) skip = [x, y];
      }
    }
    if (!skip) break;
    [q, m] = skip;
  }
  return { agree, last };
}

/** Where each pair of neighbouring matn words stands. */
function indexPairs(matn: readonly Word[]): Map<string, number[]> {
  const pairs = new Map<string, number[]>();
  for (let i = 0; i + 1 < matn.length; i++) {
    const key = `${matn[i]!.bare} ${matn[i + 1]!.bare}`;
    const at = pairs.get(key);
    if (at) at.push(i);
    else pairs.set(key, [i]);
  }
  return pairs;
}

function placesOf(quote: readonly Word[], matn: readonly Word[], pairs: Map<string, number[]>): Place[] {
  const places: Place[] = [];
  const tried = new Set<number>();
  for (let q = 0; q + 1 < quote.length; q++) {
    for (const m of pairs.get(`${quote[q]!.bare} ${quote[q + 1]!.bare}`) ?? []) {
      // Another pair on the same line leads to the same place.
      if (tried.has(m - q)) continue;
      tried.add(m - q);
      const on = follow(quote, matn, q, m, 1);
      const back = follow(quote, matn, q - 1, m - 1, -1);
      const place = { from: back.agree ? back.last : m, to: on.last, agree: on.agree + back.agree };
      if (place.agree / quote.length < ENOUGH) continue;
      if (!places.some((other) => other.from === place.from && other.to === place.to)) places.push(place);
    }
  }
  // Of places that overlap, the one that agrees best, and the shorter of two that agree as well.
  const beats = (a: Place, b: Place) => a.agree > b.agree || (a.agree === b.agree && sizeOf(a) < sizeOf(b));
  return places.filter((place) => !places.some((other) => overlap(other, place) > 0 && beats(other, place)));
}

// ---------------------------------------------------------------------------
// The best run in the matn's order
// ---------------------------------------------------------------------------

/** What opening one more passage costs, in words: a passage quoted whole is one note, not three. */
const PASSAGE_COST = 1.5;
const SIGN_WORTH = 1;
const NUMBERED_WORTH = 3;
const ANNOUNCED_WORTH = 3;
/** Of its words' worth, for a quotation with no sign, and for one that stands in a list. */
const UNSIGNED_SHARE = 0.4;
const LISTED_SHARE = 0.5;
/** A place quoted before with a sign of its own: taken again only when the order needs it. */
const REPEATED_COST = 1;
/** Neighbouring passages may share this many words at their ends. */
const SHARED = 2;

interface Step {
  quote: number;
  place: Place;
  worth: number;
}

/** Steps in the sharḥ's order, and the run of them that is worth the most. */
function bestRun(steps: readonly Step[], length: number): Step[] {
  // For each matn word, the best run that ends there or before it: a Fenwick
  // tree of maxima, since only the greatest of all earlier ends is asked for.
  const tree: number[] = new Array<number>(length + 2).fill(-1);
  const total = new Float64Array(steps.length);
  const before = new Int32Array(steps.length).fill(-1);
  const better = (a: number, b: number) => (a < 0 ? b : b < 0 || total[a]! >= total[b]! ? a : b);
  const upTo = (end: number) => {
    let best = -1;
    for (let i = end + 1; i > 0; i -= i & -i) best = better(best, tree[i]!);
    return best;
  };
  const put = (end: number, step: number) => {
    for (let i = end + 1; i < tree.length; i += i & -i) tree[i] = better(tree[i]!, step);
  };
  let best = -1;
  for (let i = 0; i < steps.length; ) {
    // All the places of one quotation are weighed before any is put in: it has one.
    let next = i;
    for (; next < steps.length && steps[next]!.quote === steps[i]!.quote; next++) {
      const { place, worth } = steps[next]!;
      // The end before it, but for a word or two shared.
      const reach = Math.min(place.from - 1 + SHARED, place.to - 1);
      before[next] = reach >= 0 ? upTo(reach) : -1;
      total[next] = worth + (before[next]! >= 0 ? total[before[next]!]! : 0);
    }
    for (; i < next; i++) {
      if (total[i]! <= 0) continue;
      put(steps[i]!.place.to, i);
      best = better(best, i);
    }
  }
  const run: Step[] = [];
  for (let at = best; at >= 0; at = before[at]!) run.unshift(steps[at]!);
  return run;
}

// ---------------------------------------------------------------------------
// The notes
// ---------------------------------------------------------------------------

/** How many words after the passage before it a short quotation may start and be certain. */
const NEAR = 40;
/**
 * The most steps of comparing words before the two books are "too long". Ten
 * times what the two sharḥs of the plan take with their matn, 0.4 and 1 million
 * (2026-12-28); a matn that repeats one sentence for pages takes thousands.
 */
const MOST_WORK = 10_000_000;
/** The least share of the matn's paragraphs with a certain note for the layout to be this one. */
const LEAST_NOTED = 0.5;

/** The passages of `sharh` by the words of `matn` they explain, and what each matn paragraph has. */
export function matchQuotedMatn(matnBook: MatnSharhBook, sharhBook: MatnSharhBook): QuotedResult {
  const paragraphs = matnBook.blocks.filter((block) => block.type !== 'footnote');
  const matn: Word[] = [];
  const places: MatnPlace[] = [];
  for (const { id, type, text } of paragraphs) {
    // A heading is the matn's editor's, and often says what the passage under it says.
    if (type === 'chapter_title') continue;
    wordsOf(text).forEach((folded, index) => {
      matn.push(wordFor(folded));
      places.push({ blockId: id, word: index });
    });
  }
  const quotes = readQuotes(pagesInPrintedOrder(sharhBook).flatMap((page) => page.blocks));
  if (!matn.length || !quotes.length) return { kind: 'unsupported-layout' };

  const pairs = indexPairs(matn);
  // Each pair of words the two share is followed over the quotation, at the most.
  let work = 0;
  for (const { words } of quotes) {
    for (let q = 0; q + 1 < words.length; q++) work += words.length * (pairs.get(`${words[q]!.bare} ${words[q + 1]!.bare}`)?.length ?? 0);
  }
  if (work > MOST_WORK) return { kind: 'too-long', cells: work };
  const found = quotes.map((quote) => placesOf(quote.words, matn, pairs));
  const signedBefore: Place[] = [];
  const steps: Step[] = [];
  quotes.forEach((quote, index) => {
    for (const place of found[index]!) {
      const repeated = signedBefore.some((other) => overlap(other, place) >= 0.8 * sizeOf(place));
      const share = (quote.signed ? 1 : UNSIGNED_SHARE) * (quote.listed ? LISTED_SHARE : 1);
      const sign = quote.numbered ? NUMBERED_WORTH : quote.announced ? ANNOUNCED_WORTH : quote.signed ? SIGN_WORTH : 0;
      const worth = place.agree * share - PASSAGE_COST + sign - (repeated && !quote.numbered ? REPEATED_COST : 0);
      if (worth > 0) steps.push({ quote: index, place, worth });
    }
    if (quote.signed && !quote.listed) signedBefore.push(...found[index]!);
  });
  const run = bestRun(steps, matn.length);

  const notes: QuotedNote[] = [];
  const noted = new Set<string>();
  const doubted = new Set<string>();
  run.forEach(({ quote: index, place }, i) => {
    const quote = quotes[index]!;
    const start = i ? run[i - 1]!.place.to : -1;
    const end = run[i + 1]?.place.from ?? matn.length;
    // Another place between its neighbours that agrees as well: which one is a guess.
    const rival = found[index]!.some(
      (other) => other !== place && other.agree >= place.agree && other.from > start - SHARED && other.to < end + SHARED,
    );
    // Of the first passage two words are too few even there: an introduction names the matn's chapters.
    const near = place.from - start <= NEAR && (i > 0 || place.agree >= SURE_WORDS);
    const sure = quote.signed && !rival && (near || place.agree > SURE_WORDS);
    for (let at = place.from; at <= place.to; at++) (sure ? noted : doubted).add(places[at]!.blockId);
    const note = (blockId: string, where: Place, within: string | null, certain: boolean): QuotedNote => ({
      blockId, certainty: certain ? 'confident' : 'unsure', by: 'words',
      place: places[where.to]!, range: null, from: places[where.from]!, within,
    });
    notes.push(note(quote.block.id, place, null, sure));
    for (let inner = index + 1; inner < (run[i + 1]?.quote ?? quotes.length); inner++) {
      const inside = found[inner]!.filter((other) => other.from >= place.from && other.to <= place.to);
      if (inside.length === 1) notes.push(note(quotes[inner]!.block.id, inside[0]!, quote.block.id, sure));
    }
  });

  const quoted = new Set<string>();
  for (const all of found) for (const { from, to } of all) for (let at = from; at <= to; at++) quoted.add(places[at]!.blockId);
  const statuses = paragraphs.map(({ id }): MatchedParagraph => ({
    blockId: id,
    status: noted.has(id) ? 'noted' : doubted.has(id) ? 'unsure' : quoted.has(id) ? 'printed' : 'absent',
  }));
  if (noted.size < LEAST_NOTED * new Set(places.map((place) => place.blockId)).size) return { kind: 'unsupported-layout' };
  return { kind: 'matched', notes, paragraphs: statuses };
}
