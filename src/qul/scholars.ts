import { DISPLAY_MARK_CLASS, normalize } from '../lib/arabic';
import type { Scholar, ScholarName } from '../types';

// Which scholar a name in a paragraph means (docs/plans/scholars.md).
//
// By a list of names and the words around them, with no model and no network.
// What belongs to one man's name is in the private file, what holds for Arabic
// names in general is here. The rules were built on four books and tested once
// on four others, which are spent: change a rule only so that it names less.
//
// A wrong man looks as sure as a right one, so a doubtful name is never given
// one man: it comes with everyone it may be, or is no hit where it is plainly
// part of someone else's name or no name at all.

export interface ScholarHit {
  /** One man when `sure`; else everyone in the file it may be, which may be one. */
  men: string[];
  sure: boolean;
  /** It may also be someone who is not in the file. */
  others: boolean;
  /** Offsets into the text given, whole words, prefix and vowels included. */
  start: number;
  end: number;
}

interface Entry {
  words: string[];
  /** The first word with its hamza, which alone tells «أنس» from «إنس». */
  written: string;
  name: ScholarName;
  after: Set<string> | null;
  beside: Set<string> | null;
  then: Set<string>;
  unless: Set<string>;
}

export interface ScholarIndex {
  /** Names by their first word, the longest first. */
  names: Map<string, Entry[]>;
  companions: Set<string>;
}

const MARKS = new RegExp(`[${DISPLAY_MARK_CLASS}]`, 'g');
const WORD = new RegExp(`[ء-يٱ${DISPLAY_MARK_CLASS}]+`, 'g');

const setOf = (words: string): Set<string> => new Set(words.split(' '));

/** «أبي» and «أبا» are «أبو», and inside a name «ابن» is «بن», as books write both. */
function folded(word: string, first: boolean): string {
  if (word === 'ابي' || word === 'ابا') return 'ابو';
  return !first && word === 'ابن' ? 'بن' : word;
}

const nameWords = (text: string): string[] => normalize(text).split(' ').map((word, at) => folded(word, at === 0));
/** Two names with one key are one name to the matcher. */
export const nameKey = (text: string): string => nameWords(text).join(' ');

/** A man's own name as the file writes it, without what it says in brackets. */
export const ownName = (arabic: string): string => arabic.replace(/\(.*?\)/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * The listed names, and each man's own full name as a clear one. A full name of
 * one word is left out: only the list can say whether that is enough.
 */
export function buildScholarIndex(scholars: readonly Scholar[], listed: readonly ScholarName[]): ScholarIndex {
  const taken = new Set(listed.map((name) => nameKey(name.text)));
  const own = scholars.flatMap((scholar): ScholarName[] => {
    const text = ownName(scholar.arabic);
    const key = nameKey(text);
    if (!key.includes(' ') || taken.has(key)) return [];
    taken.add(key);
    return [{ text, level: 'clear', men: [scholar.id] }];
  });
  const names = new Map<string, Entry[]>();
  for (const name of [...listed, ...own]) {
    const words = nameWords(name.text);
    names.set(words[0], [
      ...(names.get(words[0]) ?? []),
      {
        words,
        written: name.text.split(' ')[0],
        name,
        after: name.after ? new Set(name.after.map(normalize)) : null,
        beside: name.beside ? new Set(name.beside.map(nameKey)) : null,
        then: new Set(name.then?.map(nameKey)),
        unless: new Set(name.unless?.map(normalize)),
      },
    ]);
  }
  for (const list of names.values()) list.sort((a, b) => b.words.length - a.words.length);
  return { names, companions: new Set(scholars.filter(({ tags }) => tags.includes('companion')).map(({ id }) => id)) };
}

// --------------------------------------------------------------- the words

interface Word {
  /** As printed, without vowels. */
  raw: string;
  text: string;
  start: number;
  end: number;
}

const wordsOf = (text: string): Word[] =>
  [...text.matchAll(WORD)]
    .map((match) => ({ raw: match[0].replace(MARKS, ''), text: normalize(match[0]), start: match.index, end: match.index + match[0].length }))
    .filter((word) => word.text !== '');

interface Form {
  text: string;
  /** What was taken off its front. */
  prefix: string;
}

/** The word as written, then without و or ف, then without ب, ك or ل («لل» read as «ال»). */
function formsOf(word: string): Form[] {
  if (word === 'وبن' || word === 'فبن') return [{ text: 'بن', prefix: word[0] }];
  const forms: Form[] = [{ text: word, prefix: '' }];
  if (/^[وف]/.test(word) && word.length >= 4) forms.push({ text: word.slice(1), prefix: word[0] });
  for (const { text, prefix } of [...forms]) {
    if (text.startsWith('لل') && text.length >= 5) forms.push({ text: `ال${text.slice(2)}`, prefix: `${prefix}ل` });
    else if (/^[بكل]/.test(text) && (text.length >= 5 || /^.(ابن|ابو|ابي|ابا)$/.test(text))) forms.push({ text: text.slice(1), prefix: prefix + text[0] });
  }
  return forms;
}

/** Without a joined و or ف, for the word before a name. */
function unjoined(word: string): string {
  if (word === 'وبن' || word === 'فبن') return 'بن';
  return /^[وف]/.test(word) && word.length >= 4 ? word.slice(1) : word;
}

/** First names: one of these right before a name makes it a longer name, of someone else. */
const FIRST_NAMES = setOf(
  'محمد احمد علي عمر عثمان سعيد الحسن الحسين حسن حسين ابراهيم اسماعيل يحيي يوسف موسي عيسي سليمان صالح عامر خالد بكر زيد سهل سعد ' +
    'طاهر جعفر القاسم قاسم حمزه يعقوب اسحاق داود هشام الله الرحمن العزيز الوهاب الملك الواحد الكريم الرحيم الحميد نعيم عوف معمر هلال كعب',
);

/** Words that come before a man who is quoted, and seldom before the everyday word. */
const CUES = setOf(
  'قال قول قولا روي رواه روايه اخرجه اخرج مذهب عند عن الامام حديث اصحاب ذهب خلافا وافقه كلام نص ونص يقول احتج استدل كره اجاز جوز ' +
    'اوجب منع خالف حكي نقل اختار يري راي سئل سال مسند موطا عنه وفاقا لقول كقول وبه قضي كتب خطب امر فعل زمن خلافه عهد جعل',
);

/** After these «بن» opens a name, so the book means «ابن». */
const BEFORE_IBN = setOf(
  'ان هو فيه سمع سمعت حدثنا اخبرنا مثل غير بين لفظ طريق كتاب قراءه وهو وعن منهم ذكر قاله حكاه رده سمي ضبطه علي الي من الشيخ',
);

const SOMEONES = setOf('بن ابن بنت ام ابو ابي ابا عبد ال بنو بني');
const TITLES = setOf('الامام الشيخ الحافظ القاضي العلامه الاستاذ المحقق');

/** A chain of narrators has its own men for «سفيان», «محمد» and «مسلم». */
const CHAIN = /حدثنا|حدثني|اخبرنا|انبانا|اخبرني/;
const STOP = /[،.:؛]/;
const BREAK = /[،.:؛(]/;

const isNisba = (word: string): boolean => /^ال.{2,}ي$/.test(word) && word !== 'الذي' && word !== 'التي';
/** As the tested rule had it, so «إلى» and «الذي» too. Mending that would name men it did not name, untested. */
const mayBeNisba = (word: string): boolean => word.startsWith('ال') && word.endsWith('ي');

/** «على» is the preposition, however it is vowelled; only «علي» is the man. */
const isPreposition = (word: Word): boolean => word.text === 'علي' && !word.raw.endsWith('ي');
const isFirstName = (word: Word | undefined): boolean => word !== undefined && FIRST_NAMES.has(word.text) && !isPreposition(word);

// ---------------------------------------------------------------- one name

interface Match {
  entry: Entry;
  prefix: string;
  /** Word numbers, the second one past the end. */
  from: number;
  to: number;
}

function longestAt(words: Word[], at: number, index: ScholarIndex): Match | null {
  let best: Match | null = null;
  for (const form of formsOf(words[at].text)) {
    let first = folded(form.text, true);
    if (first === 'بن' && (form.prefix || at === 0 || CUES.has(unjoined(words[at - 1].text)) || BEFORE_IBN.has(unjoined(words[at - 1].text)))) first = 'ابن';
    if (first === 'علي' && !words[at].raw.endsWith('ي')) continue;
    for (const entry of index.names.get(first) ?? []) {
      if (best && entry.words.length <= best.entry.words.length) break;
      if (entry.words.every((word, offset) => offset === 0 || (words[at + offset] && folded(words[at + offset].text, false) === word))) {
        best = { entry, prefix: form.prefix, from: at, to: at + entry.words.length };
      }
    }
  }
  if (!best) return null;
  // «إنس» is mankind and not Anas; «أ» and «إ» tell them apart, where a book writes them.
  const raw = words[at].raw.slice(best.prefix.length);
  const { written } = best.entry;
  return (written.includes('أ') && raw.includes('إ')) || (written.startsWith('إ') && raw.startsWith('أ')) ? null : best;
}

/** What is known of a name before the names beside it are looked at. */
interface Found extends Match {
  men: string[];
  others: boolean;
  level: ScholarName['level'];
}

type Honour = 'prophet' | 'peace' | 'pleased' | 'mercy' | null;

/** The words of honour behind a name, written out or as one sign. */
function honourAfter(text: string, words: Word[], to: number): Honour {
  const sign = /^\s*[-–]?\s*([ﷺ﵇﵁﵂﵃﵄﵀﵏])/.exec(text.slice(words[to - 1].end, words[to - 1].end + 6))?.[1];
  if (sign) return sign === 'ﷺ' ? 'prophet' : sign === '﵇' ? 'peace' : /[﵀﵏]/.test(sign) ? 'mercy' : 'pleased';
  const after = words.slice(to, to + 4).map((word) => word.text).join(' ');
  if (after.startsWith('صلي الله عليه')) return 'prophet';
  if (after.startsWith('عليه السلام') || after.startsWith('عليه الصلاه')) return 'peace';
  if (after.startsWith('رضي الله عن')) return 'pleased';
  return after.startsWith('رحمه الله') ? 'mercy' : null;
}

/** The name belongs to a longer one that is not on the list, so to someone else. */
function inLongerName(text: string, words: Word[], match: Match): boolean {
  const { entry, prefix, from, to } = match;
  const parts = entry.words;
  const before = words[from - 1] as Word | undefined;
  const next = words[to] as Word | undefined;
  const kunya = parts[0] === 'ابو' && parts.length === 2;

  if (before && !prefix && !BREAK.test(text.slice(before.end, words[from].start))) {
    if (parts[0] === 'ابن' && isFirstName(before)) return true;
    if (parts.length === 1) {
      if (isFirstName(before) || /^(بن|ابن|ابو|ابي|ابا)$/.test(words[from - 2]?.text ?? '') || before.text.endsWith('الدين')) return true;
      if (mayBeNisba(parts[0]) && before.text.startsWith('ال') && !TITLES.has(before.text)) return true;
    }
  }
  if (!next || entry.name.followed === 'him') return false;
  if (kunya && (mayBeNisba(next.text) || FIRST_NAMES.has(next.text))) return true;
  if (!isNisba(next.text)) return false;
  const gap = text.slice(words[to - 1].end, next.start);
  // «عثمان البتي» is a jurist of Basra; in «علي ﵁ البيهقي» a new name begins.
  return entry.name.level === 'bare' ? gap.trim() === '' : entry.name.followed === 'another' && !/[،.:؛)]/.test(gap);
}

/** Does the word before a bare name settle it? */
function cued(text: string, words: Word[], { entry, prefix, from }: Match): boolean {
  const before = words[from - 1] as Word | undefined;
  if (!before || /[.؛]/.test(text.slice(before.end, words[from].start))) return false;
  const word = unjoined(before.text);
  if (entry.after) return entry.after.has(word);
  return CUES.has(word) || (prefix === 'ل' && (word === 'خلافا' || word === 'وفاقا'));
}

/** The name at a word, or how many words to go on by. */
function nameAt(text: string, words: Word[], at: number, index: ScholarIndex): Found | number {
  const match = longestAt(words, at, index);
  if (!match) return 1;
  const { entry, prefix, to } = match;
  const { name } = entry;
  const length = to - at;
  const before = words[at - 1] as Word | undefined;
  const gap = before ? text.slice(before.end, words[at].start) : '';
  // Somebody's son or servant: «عبد الله بن عباس» is not the man «عباس».
  if (before && !prefix && SOMEONES.has(unjoined(before.text)) && !STOP.test(gap)) return 1;
  // «أحمد بن …», not on the list with what follows, is another man.
  if ((length === 1 || (entry.words[0] === 'ابو' && length === 2)) && /^(بن|ابن|بنت)$/.test(words[to]?.text ?? '') && !(length === 1 && name.followed === 'him')) return length;
  // «دار ابن الجوزي» is a publisher.
  if (before && unjoined(before.text) === 'دار' && !gap.trim()) return length;

  const honour = honourAfter(text, words, to);
  // A prophet of that name, or the word itself: «لا شريك له».
  if (name.level === 'bare' && (honour === 'prophet' || before?.text === 'لا')) return length;
  const companions = name.men.filter((id) => index.companions.has(id));
  if (name.level === 'bare' && honour === 'peace' && companions.length === 0) return length;

  const found: Found = { ...match, men: name.men, others: name.others ?? false, level: name.level };
  if (inLongerName(text, words, match)) {
    found.level = 'shared';
    found.others = true;
  }
  if (honour === 'pleased') {
    if (companions.length > 0) found.men = companions;
    else if (found.level !== 'clear') found.others = true;
    if (companions.length === 1 && (found.level === 'bare' || !found.others)) found.level = 'clear';
  } else if (honour === 'mercy' && companions.length < name.men.length) {
    found.men = name.men.filter((id) => !index.companions.has(id));
  }
  if (found.level === 'shared' && found.men.length === 1 && !found.others) found.level = 'clear';
  return found;
}

// -------------------------------------------------------------- a paragraph

/** «مالك والشافعي وأحمد»: nothing but «و», «أو», «ثم» or a comma between the two. */
function inARow(text: string, words: Word[], a: Found, b: Found): boolean {
  const gap = text.slice(words[a.to - 1].end, words[b.from].start).replace(MARKS, '');
  return /^[\s،,]*(?:و|أو|او|ثم)?[\s،,]*$/.test(gap) && (b.prefix.startsWith('و') || /[و،]/.test(gap));
}

/** Every name of a scholar in a paragraph's display text, in its order. */
export function scholarsIn(text: string, index: ScholarIndex): ScholarHit[] {
  const words = wordsOf(text);
  const chain = words.some((word) => CHAIN.test(word.text));
  // For `unless` a joined letter comes off however short the word is: «لكعب».
  const forms = new Set(words.flatMap(({ text: word }) => [...formsOf(word).map((form) => form.text), ...(/^[وفبل]/.test(word) ? [word.slice(1)] : [])]));
  const found: Found[] = [];
  for (let at = 0; at < words.length; ) {
    const name = nameAt(text, words, at, index);
    if (typeof name === 'number') {
      at += name;
      continue;
    }
    if (name.level === 'bare' && cued(text, words, name)) name.level = 'clear';
    if ([...name.entry.unless].some((word) => forms.has(word))) {
      name.level = 'shared';
      name.others = true;
    }
    found.push(name);
    at = name.to;
  }

  const rows = found.slice(1).flatMap((b, at) => (inARow(text, words, found[at], b) ? [[found[at], b] as const] : []));
  const key = (name: Found) => name.entry.words.join(' ');
  for (const [a, b] of rows) {
    if (!a.entry.then.has(key(b))) continue;
    for (const caliph of [a, b]) {
      const men = caliph.men.filter((id) => index.companions.has(id));
      // «عمر وعثمان البتي»: what follows the name has made him someone else.
      if (caliph.level === 'shared' || men.length === 0) continue;
      caliph.level = 'clear';
      caliph.men = men;
    }
  }
  // A name settled in this way may settle the one behind or before it.
  for (let changed = true; changed; ) {
    changed = false;
    for (const [a, b] of rows) {
      for (const [bare, settled] of [[a, b], [b, a]]) {
        if (bare.level !== 'bare' || settled.level !== 'clear') continue;
        if (bare.entry.beside && !bare.entry.beside.has(key(settled))) continue;
        bare.level = 'clear';
        changed = true;
      }
    }
  }

  return found.map(({ men, others, level, entry, from, to }) => {
    const sure = level === 'clear' && men.length === 1 && !(chain && entry.name.level === 'bare');
    // An unsettled bare name may be anybody's, or no name at all.
    return { men, sure, others: !sure && (others || entry.name.level === 'bare'), start: words[from].start, end: words[to - 1].end };
  });
}

/** A longer selection is a passage, not a name to look up; the longest full name has nine words. */
const MOST_WORDS = 10;

/**
 * The names a selection in a paragraph asks about, the sure ones first. One
 * word of a name is enough («البر» in «ابن عبد البر»), so the paragraph is read
 * and not the selected words alone.
 */
export function scholarsOfSelection(text: string, start: number, end: number, index: ScholarIndex): ScholarHit[] {
  const selected = wordsOf(text).filter((word) => word.start < end && word.end > start);
  if (selected.length === 0 || selected.length > MOST_WORDS) return [];
  const hits = scholarsIn(text, index).filter((hit) => hit.start < end && hit.end > start);
  const seen = new Set<string>();
  return [...hits.filter((hit) => hit.sure), ...hits.filter((hit) => !hit.sure)].filter((hit) => {
    const who = `${hit.sure} ${hit.men.join(' ')}`;
    return !seen.has(who) && seen.add(who);
  });
}
