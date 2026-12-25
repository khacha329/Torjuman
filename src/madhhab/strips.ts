// The strips part of the madhhab colours: which school, or schools, a whole
// paragraph speaks for (docs/plans/madhhab-colours.md, "Strips").
//
// The book is read once, in order. Its main text and its footnotes are two
// texts printed on the same pages, so each has its own running opinion: a
// footnote goes on under the next page's main text, and a main-text heading
// does not end it. A label that opens a paragraph starts an opinion,
// paragraphs without one carry it on, and everything that might end it does:
// a missing strip is a small loss, a wrong one misleads.

import type { Block } from '../types';
import { bareText, LETTER, schoolWords, type School } from './schools';

export interface StripPage {
  /** The page's place in the book. A page that is missing ends every strip. */
  pageIndex: number;
  blocks: readonly Pick<Block, 'id' | 'type' | 'text'>[];
}

/** A pattern for whole words, over bare text. */
const word = (pattern: string) => `(?<!${LETTER})(?:${pattern})(?!${LETTER})`;

const SAID = 'قالوا|قالو|يقولون';
/** A list of holders ends in «قالوا»; one jurist alone, or two, in «قال» or «قالا». */
const HEAD_END = new RegExp(word(`${SAID}|قال|قالا`));

/** What may be printed before a paragraph's first word: brackets, a number, «=» for a note carried over. */
const LEAD = new RegExp(`^(?:(?!${LETTER}).)*`, 's');
/** «(١)», the number of a new footnote. A list prints its numbers bare: «٢ -». */
const NOTE_NUMBER = /^[\s=\-–([]*\(\s*[\d٠-٩]+\s*\)/;

/** The first word of a head that lists jurists before, or in place of, the schools. */
const JURIST = new RegExp(`^و?(?:الإمام|الإمامان|أبو|ابن|الصاحبان|صاحبا|محمد|زفر|الأئمة|الجمهور|جمهور|الظاهرية|بعضهم)(?!${LETTER})`);
/** Longer than any label's list of holders, its «في أظهر روايتيهم» included. */
const HEAD_WORDS = 24;

/** «الأئمة الثلاثة»: three of the four, which three only the paragraph can say. */
const THREE_IMAMS = new RegExp(word('و?الأئمة الثلاثة'));

/** The book speaking of all the jurists at once: their agreement, or that they differ. */
const GENERAL = new RegExp(
  `^(?:[وف]?(?:قد|لقد)\\s+)?(?:[وف]?(?:اتفق|اتفقت|اتفقوا|يتفق|أجمع|أجمعت|أجمعوا|اختلف|اختلفت|اختلفوا)` +
    `|[وف]?(?:الأئمة|العلماء|الفقهاء|الجمهور|جمهور)` +
    `|[وف]?(?:قال|يقول|ذهب|يرى|ذكر)\\s+(?:الأئمة|العلماء|الفقهاء|الجمهور|جمهور))(?!${LETTER})`,
);

/** Several schools at once, wherever a paragraph names them so. */
const ALL_SCHOOLS = new RegExp(word('المذاهب الأربعة|الأئمة (?:الثلاثة|الأربعة)'));
/**
 * The jurists or the schools set side by side. Only in a paragraph's opening:
 * further on it is one school's evidence. «عند الفقهاء» is not here, because it
 * explains a term.
 */
const BETWEEN_ALL = new RegExp(word('(?:بين|باتفاق|بإجماع)\\s+(?:جميع\\s+)?(?:الأئمة|الفقهاء|العلماء|المذاهب)'));

/**
 * «واختلف في كذا فقيل …»: nobody is named, and the views that follow are
 * anonymous, which is how the book reports a disagreement inside one school.
 * One that does name a school or its jurists is stopped by `comparesSchools`.
 */
const WITHIN_ONE_SCHOOL = new RegExp(`^[وف]?اختلف\\s+(?:في|فيما|فيه)(?!${LETTER})[^.]*(?<!${LETTER})(?:[وف]?قيل|[وف]?قال بعضهم|[وف]?بعضهم|قولين)(?!${LETTER})`);

/** How far into a paragraph a school's name makes the paragraph about that school. */
const OPENING_WORDS = 8;

const TITLE_WORD = new RegExp(`^(?:مبحث|باب|فصل|كتاب|تنبيه|حكم|تعريف|كيفية|حكمة)(?!${LETTER})`);
/** A paragraph that opens with one of these goes on from the one before, however short it is. */
const GOES_ON = new RegExp(`^(?:(?!(?:وقت|وجوب|وطء|ولد|ولاية|وصية|وديعة|وكالة|وقف|وليمة|وضوء|فرائض|فروض|فرض|فضل|فسخ|فدية|فطر)(?!${LETTER}))[وف]${LETTER}+|أما|لأن|ثم|لكن|بل|أو|أي)(?!${LETTER})`);
const TITLE_LENGTH = 60;

/** «اهـ» at the end of a paragraph, or anywhere when it is printed with its tatweel. */
const QUOTATION_ENDS = /(?<![\u0621-\u064A])[اأ]\s?هـ?(?:[\s.)\]،؛:"»]|\([\d٠-٩]+\))*$|(?<![\u0621-\u064A])[اأ]\s?هـ(?![\u0621-\u064A])/;
/** «؟؟», where the file itself has lost some text. */
const MISSING = /؟\s?؟/;
/**
 * An editor's note that offers another spelling, «[ورود؟؟]»: nothing is missing
 * there. Square brackets are the editor's; round ones are anybody's, so in them
 * the marks must close a note of three words at most.
 */
const SPELLING_NOTE = new RegExp(`\\[[^\\][]{0,40}${LETTER}[^\\][]{0,40}\\]|\\(\\s*${LETTER}+(?:\\s+${LETTER}+){0,2}\\s*؟\\s?؟\\s*\\)`, 'g');

/** Words after which a sentence cannot stop, so a school named next is only mentioned in it. */
const UNFINISHED = new RegExp(
  `(?<!${LETTER})(?:[وف]?(?:أن|إن|أما|لأن|لكن|ولكن|كما|عند|إذا|إذ|إلا|حيث|قد|من|في|على|عن|إلى|بين|مع|ثم|لا|له|لها|أو|هو|هي|هم)|و)$`,
);

const sameSchools = (a: readonly School[] | null, b: readonly School[] | null) =>
  a !== null && b !== null && a.length === b.length && a.every((school) => b.includes(school));

const unique = (schools: School[]) => [...new Set(schools)];

/** What a school does in a comparison: «الحنفية خالفوا المالكية», which is no opinion's label. */
const COMPARED = new RegExp(`^\\s*(?:[وي]?تفقون|اتفقوا|متفقون|يوافقون|وافقوا|موافقون|يخالفون|خالفوا|مخالفون|اختلفوا مع|مختلفون)(?!${LETTER})`);

/** Words that make a head a sentence about a school and not a list: «خلافًا للمالكية الذين قالوا». */
const SENTENCE = new RegExp(word('الذين|[وف]?[إأ]نهم|إلا|على|كما|يقول|[وف]?لكنهم|حيث'));

interface Label {
  /** Empty for a label that names others: «الجمهور - قالوا». */
  schools: School[];
  /** Where its list of names ends in the paragraph. */
  end: number;
}

/**
 * The schools a list of holders names: «الحنفية، والمالكية في المشهور». One
 * after «من» is not a holder but where a jurist belongs: «وأبو يوسف من
 * الحنفية». Null when a second school is not joined to the list, so that the
 * words are a sentence about it («الحنابلة وافقوا المالكية»).
 */
function holders(head: string): School[] | null {
  if (SENTENCE.test(head)) return null;
  const schools: School[] = [];
  for (const { start, end, school } of schoolWords(head)) {
    const before = head.slice(0, start);
    if (new RegExp(`(?<!${LETTER})من\\s+$`).test(before)) continue;
    const joined =
      /^و/.test(head.slice(start, end)) ||
      !new RegExp(LETTER).test(before) ||
      /[،,]\s*$/.test(before) ||
      new RegExp(`(?<!${LETTER})(?:عن|قولي|و|جمهور)\\s*$`).test(before);
    if (!joined) return null;
    schools.push(school);
  }
  return unique(schools);
}

/** The schools that stand together at the start of a text, joined by «و» or commas. */
function namesInARow(text: string): Label {
  const schools: School[] = [];
  let from = 0;
  for (const { start, end, school } of schoolWords(text)) {
    const between = text.slice(from, start);
    if (new RegExp(LETTER).test(between.replace(/و\s*$/, ''))) break;
    if (schools.length > 0 && !/^و/.test(text.slice(start, end)) && !/[،,و]\s*$/.test(between)) break;
    schools.push(school);
    from = end;
  }
  return { schools: unique(schools), end: from };
}

/** The label a paragraph opens with; null when it opens with none. */
function openingLabel(text: string, goesOn: boolean): Label | null {
  const first = schoolWords(text)[0];
  const opensWithSchool = first?.start === 0 && !/^[فبكل]/.test(text);
  const opensWithJurist = JURIST.test(text);
  if (!opensWithSchool && !opensWithJurist) {
    // «ابن أبي ليلى - قال:», whoever they are: somebody else's opinion begins.
    return new RegExp(`^(?!و?ق)[^.:؟]{2,60}[-–]\\s*(?:${SAID}|قال|قالا)\\s*:`).test(text) ? { schools: [], end: 0 } : null;
  }

  const end = HEAD_END.exec(text);
  // A full stop between two names is a misprinted comma; anywhere else it ends a sentence.
  const head = end && text.slice(0, end.index);
  const isHead =
    head !== null &&
    head.split(/\s+/).length <= HEAD_WORDS &&
    !/[:؟؛]/.test(head) &&
    !/\.(?!\s*و(?:ال|أبو))/.test(head.trimEnd());
  if (isHead) {
    if (THREE_IMAMS.test(head)) {
      const named = unique(schoolWords(text).map(({ school }) => school));
      return { schools: named.length === 3 ? named : [], end: end!.index };
    }
    const schools = holders(head);
    if (schools && (schools.length > 0 || opensWithJurist)) return { schools, end: end!.index };
  }
  if (!opensWithSchool) return null;
  // Without «قالوا», «و» or a page that breaks off mid-sentence can make the
  // name the rest of a sentence: «عند الشافعية | والمالكية، وقال …».
  const marked = /^\s*[-–:]/.test(text.slice(first.end));
  if (/^و/.test(text) || (goesOn && !marked)) return null;
  const label = namesInARow(text);
  return COMPARED.test(text.slice(label.end)) ? null : label;
}

type Change = { kind: 'change'; schools: School[] } | { kind: 'unclear' } | null;

/** How a school's own words are brought in: «- قالوا», with its colon or without, or a colon alone. */
const SPEAKS = new RegExp(`(?<!${LETTER})(?:${SAID})(?!${LETTER})|:`);
/** «وقال الحنفية:», a report inside somebody else's words. */
const REPORTED = new RegExp(`(?:^|[.؟!]\\s*)[وف]?(?:قال|يقول|يرى|ذهب)\\s+$`);

/**
 * Another school speaking further on in a paragraph. After a finished
 * sentence it is a new opinion, printed without its own paragraph. In the
 * middle of a phrase it is either a passing mention («إلا أن المالكية قالوا»)
 * or a label the file has dropped into a sentence that goes on after it, and
 * the opinion does not change. Anything between the two is unclear.
 */
function changeInside(text: string, after: number, running: readonly School[] | null): Change {
  let change: Change = null;
  let now = running;
  let from = after;
  for (const { start, end } of schoolWords(text)) {
    if (start < from) continue;
    const rest = text.slice(start);
    const said = SPEAKS.exec(rest);
    if (!said || said.index > 120) continue;
    const before = text.slice(0, start);
    const finished = /[.؟!:][\s)\]»"]*$/.test(before);
    const reported = REPORTED.test(before);
    // Without «قالوا:» a name in mid-sentence is only a name.
    if (!finished && !reported && !new RegExp(`^(?:قالوا)\\s*[-–]*\\s*:`).test(rest.slice(said.index))) continue;
    const head = rest.slice(0, said.index);
    if (/[.:؟؛]/.test(head)) continue;
    const schools = holders(head);
    if (!schools || schools.length === 0) continue;
    from = end + said.index;
    if (/^[بكل]/.test(rest) || (/^[وف]/.test(rest) && !finished)) continue;
    if (sameSchools(schools, now)) continue;
    if (finished && !/^[وف]/.test(rest)) {
      change = { kind: 'change', schools };
      now = schools;
    } else if (finished || reported || (!/\($|^$/.test(before.trimEnd()) && !UNFINISHED.test(before.trimEnd()))) {
      // «والحنفية قالوا», after a full stop: their opinion, or this one's answer to it.
      change = { kind: 'unclear' };
      now = null;
    }
  }
  return change;
}

function isHeading(paragraph: string, goesOn: boolean): boolean {
  const text = paragraph.trim();
  if (text === '' || text.length > TITLE_LENGTH) return false;
  if (TITLE_WORD.test(text)) return true;
  if (goesOn || GOES_ON.test(text)) return false;
  const title = text.replace(/\s*(?:\([\d٠-٩]+\)|؟)\s*$/, '');
  return new RegExp(`${LETTER}$`).test(title) && !/[.:،؛]/.test(title);
}

/** Whether an unlabelled paragraph turns to other schools than the running one. */
function comparesSchools(text: string, running: readonly School[]): boolean {
  const opening = text.split(/\s+/).slice(0, OPENING_WORDS).join(' ');
  if (/^[وف]?أما(?![\u0621-\u064A])/.test(text) && schoolWords(opening)[0]?.start < 12) return true;
  if (ALL_SCHOOLS.test(text) || BETWEEN_ALL.test(opening)) return true;
  const others = (part: string) => unique(schoolWords(part).map(({ school }) => school)).filter((school) => !running.includes(school));
  return others(opening).length > 0 || others(text).length > 1;
}

/** Whether a paragraph closes a bracket it did not open: the one round the whole note. */
function closesNote(bare: string): boolean {
  if (!/[)\]][\s.]*$/.test(bare)) return false;
  let depth = 0;
  for (const char of bare.replace(NOTE_NUMBER, '')) {
    if (char === '(' || char === '[') depth++;
    else if (char === ')' || char === ']') depth--;
  }
  return depth < 0;
}

/** Whether the text breaks off, as the last paragraph of a page often does. */
const breaksOff = (bare: string) => !/[.؟!:]["»)\]\s=]*$/.test(bare.trimEnd());

interface Stream {
  running: School[] | null;
  /** The paragraph before broke off at the foot of its page. */
  brokeOff: boolean;
}

/**
 * The schools of every paragraph that gets a strip, by block id. A paragraph
 * that gets none is not in the map. Several schools are one shared opinion,
 * in the order the label names them.
 */
export function madhhabStrips(pages: readonly StripPage[]): Map<string, School[]> {
  const strips = new Map<string, School[]>();
  const streams: Record<'main' | 'notes', Stream> = {
    main: { running: null, brokeOff: false },
    notes: { running: null, brokeOff: false },
  };
  let previous: number | null = null;
  for (const page of pages) {
    if (previous !== null && page.pageIndex !== previous + 1) {
      streams.main = { running: null, brokeOff: false };
      streams.notes = { running: null, brokeOff: false };
    }
    previous = page.pageIndex;
    // A note runs on from the foot of one page to the foot of the next.
    if (!page.blocks.some((block) => block.type === 'footnote')) streams.notes = { running: null, brokeOff: false };
    const first = { main: true, notes: true };
    for (const block of page.blocks) {
      const name = block.type === 'footnote' ? 'notes' : 'main';
      const { bare } = bareText(block.text);
      // The dotted line that stands for a page with no main text of its own.
      if (/^[\s.…]*$/.test(bare)) continue;
      const stream = streams[name];
      const goesOn = first[name] && stream.brokeOff;
      first[name] = false;
      const schools = readParagraph(block, bare, stream, goesOn);
      if (schools) strips.set(block.id, schools);
      stream.brokeOff = breaksOff(bare);
    }
  }
  return strips;
}

/** One paragraph: its strip, and in `stream` what the next one carries on. */
function readParagraph(block: StripPage['blocks'][number], bare: string, stream: Stream, goesOn: boolean): School[] | null {
  const missing = MISSING.test(bare.replace(SPELLING_NOTE, ''));
  const text = bare.replace(LEAD, '');
  const numbered = NOTE_NUMBER.test(bare);
  const label = block.type === 'chapter_title' ? null : openingLabel(text, goesOn && !numbered);
  let own: School[] | null;
  let compares = false;
  if (label) {
    own = label.schools.length > 0 ? label.schools : null;
  } else {
    const stops =
      block.type === 'chapter_title' ||
      text === '' ||
      missing ||
      numbered ||
      (GENERAL.test(text) && !WITHIN_ONE_SCHOOL.test(text)) ||
      isHeading(text, goesOn);
    own = stops ? null : stream.running;
    compares = own !== null && comparesSchools(text, own);
  }
  stream.running = compares ? null : own;

  // The new school's own label can be what makes a short paragraph look like a
  // comparison, so a change is looked for before the comparison ends the strip.
  const change = changeInside(text, label?.end ?? 0, own);
  if (change) {
    // Only an opinion can change into another: general talk in which a school
    // begins to speak has no label that opens it, so nothing starts there.
    stream.running = own !== null && change.kind === 'change' ? change.schools : null;
    own = null;
  }
  if (compares) own = null;
  if (missing || closesNote(bare) || QUOTATION_ENDS.test(block.text)) stream.running = null;
  return own;
}
