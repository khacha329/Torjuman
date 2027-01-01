// Which technical term a selected word is (src/qul/terms.ts,
// docs/plans/terms.md). Every term and sentence here is invented.
//
//   npm run verify:terms

import type { TermCard, TermSpellings } from '../src/types';

const { buildTermIndex, termsIn, termsOfSelection } = await import('../src/qul/terms');

let failed = 0;
let passed = 0;
function check(what: string, found: unknown, wanted: unknown) {
  if (JSON.stringify(found) === JSON.stringify(wanted)) {
    passed++;
    return;
  }
  failed++;
  console.log(`✗ ${what}\n    wanted ${JSON.stringify(wanted)}\n    found  ${JSON.stringify(found)}`);
}

const quote = { arabic: 'قول مخترع', english: 'An invented saying.', source: 'Invented book', url: 'https://example.org/', checked: true };
const card = (key: string, spellings: TermSpellings): TermCard => ({
  key, arabic: key, translit: key, literal: key, meaning: key, field: 'invented', definition: quote, more: [], related: [], opposite: [], spellings,
});
const index = buildTermIndex([
  card('pencil', { clear: ['القلم', 'قلم الرصاص'], everyday: ['قلم'] }),
  card('blue pencil', { clear: ['القلم الأزرق'], everyday: [] }),
  card('reason', { clear: [], everyday: ['علة', 'العلة'] }),
  card('tie', { clear: ['التقليد'], everyday: [], unless: ['الغنم'] }),
  card('house', { clear: ['بيت مسكون'], everyday: [] }),
]);

/** What is found, as [key, level, the words]. */
const found = (text: string) => termsIn(text, index).map((hit) => [hit.key, hit.level, text.slice(hit.start, hit.end)]);

check('a clear word', found('كتبت القلم هنا'), [['pencil', 'clear', 'القلم']]);
check('an everyday word', found('هذا قلم جديد'), [['pencil', 'everyday', 'قلم']]);
check('the longest spelling wins', found('رأيت القلم الأزرق اليوم'), [['blue pencil', 'clear', 'القلم الأزرق']]);
check('a clear phrase holds its everyday word', found('اشتريت قلم الرصاص'), [['pencil', 'clear', 'قلم الرصاص']]);
check('vowels, tatweel and hamza do not matter, and are inside the word', found('رَأَيْتُ القَـلَمَ الازرقَ.'), [['blue pencil', 'clear', 'القَـلَمَ الازرقَ']]);
check('joined letters', ['والقلم', 'بالقلم', 'فبالقلم', 'كالقلم', 'للقلم', 'وللقلم'].map((word) => found(word)[0]?.[2]), ['والقلم', 'بالقلم', 'فبالقلم', 'كالقلم', 'للقلم', 'وللقلم']);
check('too short once a letter is off: «فعلة» is not «علة»', found('وكل فعلة منه'), []);
check('the same word with its article and a joined letter', found('فالعلة واضحة'), [['reason', 'everyday', 'فالعلة']]);
check('part of a longer word is not the word', found('القلمان والأقلام'), []);
check('punctuation beside a word', found('«القلم»، (القلم)').length, 2);
check('a word that rules the clear sense out', found('التقليد في الغنم'), [['tie', 'everyday', 'التقليد']]);
check('… also with a joined letter', found('التقليد للغنم'), [['tie', 'everyday', 'التقليد']]);
check('… and not without it', found('التقليد في العلم'), [['tie', 'clear', 'التقليد']]);
check('nothing in an empty text', found(''), []);

const text = 'كتب بالقلم الأزرق علة القلم في بيت مسكون بعيد عن الناس';
const asked = (words: string) => {
  const start = text.indexOf(words);
  return termsOfSelection(text, start, start + words.length, index).map((hit) => hit.key);
};
check('one word of a phrase finds the phrase', asked('الأزرق'), ['blue pencil']);
check('part of a word is enough', asked('قلم الأز'), ['blue pencil']);
check('the clear term comes before the everyday one', asked('علة القلم'), ['pencil', 'reason']);
check('a word beside a term is not the term', asked('بعيد'), []);
check('a space alone asks nothing', termsOfSelection(text, 3, 4, index), []);
check('five words may ask', asked('القلم في بيت مسكون بعيد'), ['pencil', 'house']);
check('six words are a passage', asked('القلم في بيت مسكون بعيد عن'), []);
check('a term twice is given once', termsOfSelection('القلم والقلم', 0, 12, index).length, 1);

console.log(`${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
