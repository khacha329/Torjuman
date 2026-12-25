// The madhhab colour rules (src/madhhab/), one case or more for each rule of
// docs/plans/madhhab-colours.md, "Strips" and "Names".
//
//   npm run verify:madhhab
//
// Every text here is invented for the check: nothing is copied from a book,
// and what the sentences rule means nothing. Needs no fixture and no network,
// so it runs anywhere. How the rules do on the real book is
// `npm run measure:madhhab`, on the owner's PC.

import type { BlockType, InlineSpan } from '../src/types';

const { madhhabStrips } = await import('../src/madhhab/strips');
const { madhhabNames } = await import('../src/madhhab/names');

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

/** A paragraph: its text and type, a footnote unless it says otherwise. */
type Paragraph = string | [BlockType, string];
const M = 'maliki';
const H = 'hanafi';
const B = 'hanbali';
const S = 'shafii';

/** The strips of pages of paragraphs, one string a paragraph: «maliki+hanafi», or «-» for none. */
function strips(pages: Paragraph[][], indexes = pages.map((_, i) => i + 1)): string[] {
  const book = pages.map((page, i) => ({
    pageIndex: indexes[i],
    blocks: page.map((paragraph, k) => {
      const [type, text] = typeof paragraph === 'string' ? (['footnote', paragraph] as const) : paragraph;
      return { id: `${i}:${k}`, type, text };
    }),
  }));
  const found = madhhabStrips(book);
  return book.flatMap((page) => page.blocks.map((block) => found.get(block.id)?.join('+') ?? '-'));
}
const one = (what: string, paragraphs: Paragraph[], wanted: string[]) => check(what, strips([paragraphs]), wanted);

const MORE = 'ولا بأس بأن يغسل الكوب مرتين.';
const DOTS: Paragraph = ['body', '. . . . . . . . . .'];

// --- A label opens a paragraph -------------------------------------------------
one('a label with a dash and «قالوا»', ['المالكية - قالوا: يغسل الكوب مرة.'], [M]);
one('«قالوا» with no dash', ['الحنابلة قالوا: يغسل الكوب مرة.'], [B]);
one('a colon only', ['الحنفية: زادوا شرطًا في غسل الكوب.'], [H]);
one('another verb', ['الشافعية عدوا غسل الكوب من الآداب.'], [S]);
one('a number, a bracket or «=» before it', ['(١) الحنفية قالوا: يغسل.', '(٢) (الشافعية - قالوا: لا يغسل.', '=المالكية قالوا: يكره.'], [H, S, M]);
one('vowels do not hide it', ['الْمَالِكِيَّةُ - قَالُوا: يُغْسَلُ الكُوبُ.'], [M]);
one('a clear misprint', ['الماكية - قالوا: يغسل الكوب.'], [M]);
one('main text', [['body', 'الشافعية - يقولون: يغسل الكوب.'], ['body', MORE]], [S, S]);
one('words of respect, and a reservation, inside the label', ['الحنفية رحمهم الله تعالى - قالوا: يغسل.', 'المالكية في المشهور من المذهب قالوا: يكره.'], [H, M]);

// --- What is not a label -------------------------------------------------------
one('a passing mention', ['يغسل الكوب عند المالكية مرة واحدة.'], ['-']);
one('an opening «أما»', ['أما الحنفية فقد قالوا: يغسل الكوب.', MORE], ['-', '-']);
one('an opening «أما» ends the strip of another', ['المالكية - قالوا: يغسل.', 'وأما الشافعية فإنهم يقولون: لا يغسل.', MORE], [M, '-', '-']);
one('the rest of a sentence', [['body', 'والمالكية، وقال غيرهم: لا يغسل الكوب.']], ['-']);
check('a name that finishes the page before', strips([['يغسل الكوب عند'], ['الحنابلة في أكثر الأحوال.']]), ['-', '-']);

// --- One opinion shared by several --------------------------------------------
one('a shared label', ['الحنفية، والشافعية، والحنابلة - قالوا: يغسل.', MORE], [`${H}+${S}+${B}`, `${H}+${S}+${B}`]);
one('a shared label with a joined first word', ['والمالكية، والحنابلة، - قالوا: يغسل.'], [`${M}+${B}`]);
one('other jurists get no colour', ['المالكية، وأبو يوسف من الحنفية - قالوا: يغسل.', 'الإمام أبو حنيفة، والشافعية - قالوا: يكره.'], [M, S]);
one('jurists of no school end a strip', ['الحنفية - قالوا: يغسل.', 'الجمهور - قالوا: لا يغسل.', MORE], [H, '-', '-']);
one('a second school in a sentence is not in the label', ['الحنابلة قاسوا على المالكية: في غسل الكوب.'], [B]);
one('schools compared, not quoted', ['المالكية والشافعية اتفقوا على غسل الكوب.', MORE, 'الحنفية خالفوا المالكية في الكوب.', MORE], ['-', '-', '-', '-']);
one('the three imams, unnamed', ['الأئمة الثلاثة - قالوا: يغسل الكوب.', MORE], ['-', '-']);
one('the three imams, named', ['الأئمة الثلاثة - قالوا: يغسل، وهم المالكية والشافعية والحنابلة.'], [`${M}+${S}+${B}`]);

// --- Carrying on --------------------------------------------------------------
one('no label carries on', ['الشافعية - قالوا: يغسل.', MORE, 'فإذا انكسر الكوب فلا غسل عليه.'], [S, S, S]);
one('«قالوا» with no school carries on', ['المالكية - قالوا: يغسل.', 'قالوا: ويجفف بعد ذلك.'], [M, M]);
check('across pages, under other main text', strips([['المالكية - قالوا: يغسل.'], [['chapter_title', 'باب الأكواب'], ['body', 'الكوب إناء.'], MORE], [DOTS, MORE]]), [M, '-', '-', M, '-', M]);
check('not across a page that is missing', strips([['المالكية - قالوا: يغسل.'], [MORE]], [4, 6]), [M, '-']);
one('main text and footnotes do not mix', [['body', 'المالكية - يقولون: يغسل.'], MORE, 'الحنفية - قالوا: لا يغسل.', ['body', MORE]], [M, '-', H, M]);
one('one other school mentioned later on', ['الشافعية - قالوا: يغسل.', 'فإذا انكسر الكوب قبل غسله فلا شيء على صاحبه، خلافًا للمالكية.'], [S, S]);
one('a disagreement inside the school', ['الحنفية - قالوا: يغسل.', 'واختلف في الكوب الكبير، فقيل: يغسل مرتين، وقيل: مرة.', MORE], [H, H, H]);

// --- Stopping -----------------------------------------------------------------
const stops = (what: string, paragraph: Paragraph) => one(what, ['الحنابلة - قالوا: يغسل.', paragraph, MORE], [B, '-', '-']);
one('a new label', ['الحنابلة - قالوا: يغسل.', 'المالكية - قالوا: يكره.', MORE], [B, M, M]);
stops('a new footnote number', '(٢) الكوب إناء من زجاج.');
one('a numbered list is no footnote number', ['الحنابلة - قالوا: يغسل.', '٢ - أن يكون الكوب نظيفًا.', '-٣ - أن يكون فارغًا.'], [B, B, B]);
one('the bracket that closes the note', ['(١) (الحنابلة - قالوا: يغسل.', 'فإذا انكسر فلا غسل) .', MORE], [B, B, '-']);
one('a bracket opened in its own paragraph closes nothing', ['الحنابلة - قالوا: يغسل.', 'يغسل الكوب (وهو الإناء) .', MORE], [B, B, B]);
stops('a heading', 'مبحث في غسل الأكواب');
stops('a heading with no word that says so', 'غسل الكوب المكسور');
stops('a heading with a full stop', 'مبحث غسل الأكواب.');
one('a main-text heading', [['body', 'المالكية - يقولون: يغسل.'], ['chapter_title', 'باب الأطباق'], ['body', MORE]], [M, '-', '-']);
stops('general agreement', 'اتفق الفقهاء على أن الكوب إناء.');
stops('they agreed', 'واتفقوا: على أن الكوب إناء.');
stops('general disagreement', 'وقد اختلف العلماء في الكوب الكبير، فقيل: يغسل.');
one('«قالوا» does not restart what an agreement stopped', ['الحنابلة - قالوا: يغسل.', 'أجمع العلماء على أن الكوب إناء.', 'قالوا: ويجفف بعد ذلك.'], [B, '-', '-']);
stops('a comparison that opens with another school', 'وبهذا تعلم أن الحنابلة خالفوا الحنفية في غسل الكوب.');
stops('a comparison of several', 'فإذا انكسر الكوب قبل أن يغسل فلا شيء على صاحبه إلا عند المالكية، وأما الشافعية فلهم تفصيل.');
stops('all the imams', 'وعلى هذا فإن غسل الكوب قبل استعماله أمر يوافق عليه الأئمة الأربعة.');
stops('missing text', 'فإذا انكسر الكوب؟؟ عليه غسله.');
one('missing text under a label', ['الحنابلة - قالوا: يغسل؟؟ مرة.', MORE], [B, '-']);
one('an editor’s spelling note is not missing text', ['الحنابلة - قالوا: يغسل.', 'فإذا انكر [انكسر؟؟] الكوب فلا غسل.', MORE], [B, B, B]);
one('the end of a quotation, «اهـ»', ['الحنابلة - قالوا: يغسل.', 'يغسل الكوب مرتين اهـ.', MORE], [B, B, '-']);
one('the same written «اه»', ['الحنابلة - قالوا: يغسل. اه', MORE], [B, '-']);
one('a misprint of «أنه» ends nothing', ['الحنابلة - قالوا: ذكروا أه يغسل مرتين.', MORE], [B, B]);

one('the same with «اهـ» further back', ['الحنابلة - قالوا: يغسل اهـ. وهذا حسن.', MORE], [B, '-']);
one('a number after «اهـ»', ['الحنابلة - قالوا: يغسل اهـ (١)', MORE], [B, '-']);
stops('a footnote number printed with spaces', '( ٢ ) الكوب إناء من زجاج.');
stops('a heading that begins with a «و» of its own', 'وقت غسل الأكواب');
stops('a heading that asks', 'هل يغسل الكوب المكسور؟');
stops('a heading with a note number', 'غسل الكوب المكسور (١)');
stops('no disagreement between the jurists', 'لا خلاف بين الأئمة في غسل الكوب.');
stops('agreed between the schools', 'وهذا الحكم متفق عليه بين المذاهب.');
stops('missing text inside ordinary brackets', 'فإذا انكسر (الكوب؟؟ عليه) غسله.');
check('a page with no notes ends a note', strips([['المالكية - قالوا: يغسل.'], [['body', 'الكوب إناء.']], [DOTS, MORE]]), [M, '-', '-', '-']);
one('a chapter title that opens with a school', [['chapter_title', 'الحنفية وغسل الأكواب'], ['body', MORE]], ['-', '-']);

// --- A school that changes midway -----------------------------------------------
one('a real change', ['الحنفية - قالوا: يغسل الكوب مرة. المالكية - قالوا: يغسل مرتين.', MORE], ['-', M]);
one('the same school named again', ['الحنفية - قالوا: يغسل الكوب مرة. الحنفية - قالوا: ويجفف.', MORE], [H, H]);
one('a label dropped into a sentence', ['الحنفية - قالوا: يشترط أن يوضع الكوب في المالكية قالوا: الماء البارد.', MORE], [H, H]);
one('another school quoted in passing', ['الحنفية - قالوا: يغسل، إلا أن المالكية قالوا: يغسل مرتين.', MORE], [H, H]);
one('a school that a sentence is about', ['الحنفية - قالوا: يغسل. خلافًا للمالكية الذين قالوا: لا يغسل.', MORE], [H, H]);
one('neither for certain', ['الحنفية - قالوا: يغسل الكوب مرة، المالكية قالوا: مرتين.', MORE, 'الشافعية - قالوا: يكره.'], ['-', '-', S]);
one('a real change with no colon, or no «قالوا»', ['الحنفية - قالوا: يغسل. المالكية - قالوا لا يغسل.', MORE, 'الحنفية - قالوا: يغسل. الشافعية: لا يغسل.', MORE], ['-', M, '-', S]);
one('a change in a paragraph with no label', ['الحنفية - قالوا: يغسل.', 'ويجفف الكوب. المالكية - يقولون: لا يغسل.', MORE], [H, '-', M]);
one('another school answering, joined to the talk', ['الحنفية - قالوا: يغسل. والمالكية قالوا: لا يغسل.', MORE, 'الحنفية - قالوا: يغسل. وقال الشافعية: لا يغسل.', MORE], ['-', '-', '-', '-']);
one('general talk that comes to a school', ['غسل الكوب أمر حسن. المالكية - قالوا: يغسل مرتين.', MORE], ['-', '-']);

// --- Names ----------------------------------------------------------------------
const names = (text: string, spans: InlineSpan[] = []) => madhhabNames(text, spans).map(({ start, end, school }) => `${text.slice(start, end)} ${school}`);
check('the five names', names('الحنفية والمالكية، الشافعية. الحنابلة (الأحناف)'), [`الحنفية ${H}`, `والمالكية ${M}`, `الشافعية ${S}`, `الحنابلة ${B}`, `الأحناف ${H}`]);
check('joined forms, prefix included', names('وللمالكية رأي، للحنفية كالشافعية فالحنابلة'), [`وللمالكية ${M}`, `للحنفية ${H}`, `كالشافعية ${S}`, `فالحنابلة ${B}`]);
check('clear misprints', names('الماكية والخنابلة والشاقعية الحنفيةن'), [`الماكية ${M}`, `والخنابلة ${B}`, `والشاقعية ${S}`, `الحنفيةن ${H}`]);
check('vowels are part of the word', names('عِنْدَ الْحَنَفِيَّةِ رأي'), [`الْحَنَفِيَّةِ ${H}`]);
check('a dash drawn as a tatweel is not', names('الشافعيةـ قالوا'), [`الشافعية ${S}`]);
check('people, single forms and the bare word', names('مالك وأبو حنيفة والشافعي وأحمد، والحنبلي والمالكي، حنفية ومذهب شافعي'), []);
check('words one letter away', names('المالية والملكية والأصناف والكافية'), []);
check('a man called Ibn al-Ḥanafiyya, and the religion of Abraham', names('محمد بن الحنفية وابن الحنفية على الملة الحنيفية وبالملة الحنيفية للملة الحنيفية والشريعة الحنيفية، الحنيفية السمحة'), []);
const verse = 'قرأ (كلام فيه الحنفية) ثم سأل الحنفية';
check('a name inside a verse', names(verse, [{ start: 4, end: 22, kind: 'quran' }]), [`الحنفية ${H}`]);
check('and the one outside it is the one kept', madhhabNames(verse, [{ start: 4, end: 22, kind: 'quran' }]).map(({ start }) => start), [verse.lastIndexOf('الحنفية')]);

console.log(`${failed === 0 ? '✓' : '✗'} madhhab colours: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
