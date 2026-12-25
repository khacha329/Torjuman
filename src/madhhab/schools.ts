// The four schools as a book names them: which written word names which school
// (docs/plans/madhhab-colours.md, "Names"). names.ts colours the words found
// here. The strips, which wait for a second attempt on the branch
// claude/madhhab-colours, read a paragraph's opening label with the same rules.

import { DISPLAY_MARK_CLASS } from '../lib/arabic';

export type School = 'maliki' | 'hanafi' | 'hanbali' | 'shafii';

/** An Arabic letter, in text whose marks and tatweel are gone. */
export const LETTER = '[\\u0621-\\u064A]';

/** A school's name in a text, by offsets into the text it was looked for in. */
export interface SchoolWord {
  start: number;
  end: number;
  school: School;
}

const MARK = new RegExp(`[${DISPLAY_MARK_CLASS}]`);

/**
 * A display text without its vowels and tatweel, so that a rule written in
 * bare letters also reads a vowelled one, and `at`, which gives the display
 * offset of each bare character (and, at the end, the text's length).
 */
export function bareText(text: string): { bare: string; at: number[] } {
  let bare = '';
  const at: number[] = [];
  for (let i = 0; i < text.length; i++) {
    if (MARK.test(text[i])) continue;
    bare += text[i];
    at.push(i);
  }
  at.push(text.length);
  return { bare, at };
}

/**
 * The plural names, after «ال» or «لل», with the misprints that can be
 * nothing else. The misprints were read off the book's own word list, its
 * locked pages left out. They are listed and not matched by likeness: one
 * letter away from these names stand «المالية», «الأصناف» and «الملكية»,
 * which are ordinary words, and «الشافعي», which is usually the Imam.
 */
const STEMS: Record<string, School> = {
  حنفية: 'hanafi',
  حنيفية: 'hanafi',
  أحناف: 'hanafi',
  احناف: 'hanafi',
  حناف: 'hanafi',
  مالكية: 'maliki',
  ماكية: 'maliki',
  شافعية: 'shafii',
  شاقعية: 'shafii',
  حنابلة: 'hanbali',
  حنبابلة: 'hanbali',
  خنابلة: 'hanbali',
  حنايلة: 'hanbali',
  حناللة: 'hanbali',
  حنبلة: 'hanbali',
  حابلة: 'hanbali',
  حنابة: 'hanbali',
};

/** Misprints that lost a letter of the article itself. */
const BROKEN: Record<string, School> = { واشافعية: 'shafii', فلحنفية: 'hanafi' };

// The whole written word: joined «و», «ف», «ب», «ك», the article, the name, and
// the stray «ن» this book's file prints after some of them («المالكيةن»).
const NAME = new RegExp(
  `(?<!${LETTER})(?:[وف]?[بك]?(?:ال|لل)(${Object.keys(STEMS).join('|')})ن?|(${Object.keys(BROKEN).join('|')}))(?!${LETTER})`,
  'g',
);

/** «محمد بن الحنفية» is a man, and «الملة الحنيفية السمحة» is the religion of Abraham. */
const NOT_A_SCHOOL = new RegExp(`(?<!${LETTER})(?:[وفبكل]{0,2}ا?بن|[وف]?[بكل]?(?:ال|ل)?(?:ملة|شريعة|ديانة))\\s+$`);
const THE_RELIGION = /^\s+(?:السمحة|السمحاء|البيضاء)/;

/** Every school name in a bare text, in order. */
export function schoolWords(bare: string): SchoolWord[] {
  const words: SchoolWord[] = [];
  for (const match of bare.matchAll(NAME)) {
    if (NOT_A_SCHOOL.test(bare.slice(Math.max(0, match.index - 14), match.index))) continue;
    if (THE_RELIGION.test(bare.slice(match.index + match[0].length))) continue;
    const school = match[1] ? STEMS[match[1]] : BROKEN[match[2]];
    words.push({ start: match.index, end: match.index + match[0].length, school });
  }
  return words;
}
