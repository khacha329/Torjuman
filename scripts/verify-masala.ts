// When a masʾala card is asked again (src/masala/review.ts), against
// docs/plans/masala-cards.md, "When a card returns".
//
//   npm run verify:masala
//
// And what a card is made of when it is saved (src/masala/draft.ts), what of it
// is sent to Gemini and which question may be used (src/masala/question.ts).
//
// Runs on Helsinki's clock, for its two clock changes, wherever it is run.
// Needs no fixture and no network. That a restore joins two tablets' answers is
// `npm run verify:storage`.

import type { Block, Entity, MasalaAnswer, MasalaCard, MasalaGrade, TocNode } from '../src/types';

process.env.TZ = 'Europe/Helsinki';
const { cardsToReview, DAILY_LIMIT, daysAfter, dueDay, reviewQueue, studyDay } = await import('../src/masala/review');
const { canSave, chapterOf, headingQuestion, neighbour, placesOf, startingRole } = await import('../src/masala/draft');
const { headingToSend, proseOf, questionProblem } = await import('../src/masala/question');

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

/** Local time: `at('2027-01-10 21:00')`. */
const at = (text: string) => new Date(text.replace(' ', 'T')).getTime();
/** A study day as its date, so that a failure can be read. */
const date = (day: number) => new Date(day * 86_400_000).toISOString().slice(0, 10);
const answer = (text: string, grade: MasalaGrade, again?: true): MasalaAnswer => ({ at: at(text), grade, ...(again && { again }) });
const due = (created: string, ...answers: MasalaAnswer[]) => date(dueDay({ createdAt: at(created), answers }));

check('the clock is Helsinki’s', [new Date(at('2027-01-10 12:00')).getTimezoneOffset(), new Date(at('2027-07-10 12:00')).getTimezoneOffset()], [-120, -180]);

// --- The steps --------------------------------------------------------------------
const saved = '2027-01-10 21:00';
check('first asked the day after it is saved', due(saved), '2027-01-11');
{
  const answers: MasalaAnswer[] = [];
  const gaps: number[] = [];
  for (let i = 0; i < 9; i++) {
    const day = dueDay({ createdAt: at(saved), answers });
    answers.push(answer(`${date(day)} 21:00`, 'knew'));
    gaps.push(dueDay({ createdAt: at(saved), answers }) - day);
  }
  check('always known: each step, then every 180 days', gaps, [3, 7, 16, 35, 90, 180, 180, 180, 180]);
}
const three = [answer('2027-01-11 21:00', 'knew'), answer('2027-01-14 21:00', 'knew')];
check('known twice: 7 days', due(saved, ...three), '2027-01-21');
check('Partly: the same step again', due(saved, ...three, answer('2027-01-21 21:00', 'partly')), '2027-01-28');
check('Partly, then known: the next step', due(saved, ...three, answer('2027-01-21 21:00', 'partly'), answer('2027-01-28 21:00', 'knew')), '2027-02-13');
check('Partly the first time: a day', due(saved, answer('2027-01-11 21:00', 'partly')), '2027-01-12');
check('Forgot: back to one day', due(saved, ...three, answer('2027-01-21 21:00', 'forgot')), '2027-01-22');
check('Forgot, then known: from the start of the steps', due(saved, ...three, answer('2027-01-21 21:00', 'forgot'), answer('2027-01-22 21:00', 'knew')), '2027-01-25');

// --- One review, one answer ---------------------------------------------------------
const forgot = answer('2027-01-21 21:00', 'forgot');
check('the second answer of a review moves no date', due(saved, ...three, forgot, answer('2027-01-21 21:10', 'knew', true)), '2027-01-22');
check('  nor when 4:00 passes between the two', due(saved, ...three, answer('2027-01-22 03:55', 'forgot'), answer('2027-01-22 04:05', 'knew', true)), '2027-01-22');
check('two tablets, the same day: the first answer counts', due(saved, ...three, forgot, answer('2027-01-21 22:00', 'knew')), '2027-01-22');
check('answers out of order are read by their time', due(saved, forgot, three[1], three[0]), '2027-01-22');

// --- The day --------------------------------------------------------------------
check('saved at 3:59, it belongs to the evening before', due('2027-01-11 03:59'), '2027-01-11');
check('saved at 4:00, to the new day', due('2027-01-11 04:00'), '2027-01-12');
check('answered after midnight, counted from the evening before', due(saved, answer('2027-01-12 01:30', 'knew')), '2027-01-14');
check('a week away: counted from the day it was answered', due(saved, ...three, answer('2027-01-28 21:00', 'knew')), '2027-02-13');
// 28 March 2027: 3:00 becomes 4:00. 31 October 2027: 4:00 becomes 3:00.
check('the clocks go forward', due('2027-03-27 23:30'), '2027-03-28');
check('  and the next day is one day on', studyDay(at('2027-03-29 04:00')) - studyDay(at('2027-03-28 04:00')), 1);
check('  a step across it', due('2027-03-25 21:00', answer('2027-03-26 23:30', 'knew')), '2027-03-29');
check('the clocks go back', due('2027-10-30 23:30'), '2027-10-31');
check('  3:30, both times, is still the day before', [0, 3_600_000].map((later) => date(studyDay(at('2027-10-31 02:30') + 3_600_000 + later))), ['2027-10-30', '2027-10-30']);
check('  a step across it', due('2027-10-28 21:00', answer('2027-10-29 23:30', 'knew')), '2027-11-01');

// --- The day's cards ----------------------------------------------------------------
const card = (id: string, created: string, extra: Partial<MasalaCard> = {}): MasalaCard => ({
  id, question: { text: 'باب المثال', from: 'heading' }, shamelaId: 990001, bookTitle: 'كتاب المثال', chapter: 'باب المثال',
  volume: 1, printPage: 1, paragraphs: [{ blockId: 'shamela-990001:p1:0', text: 'نص المثال', role: 'ruling' }],
  answers: [], setAside: false, createdAt: at(created), updatedAt: at(created), ...extra,
});
const now = at('2027-02-10 21:00');
const names = ({ ask, waiting }: ReturnType<typeof cardsToReview>) => [ask.map(({ id }) => id).join(' '), waiting];
/** Twenty-five cards, saved on 1 to 25 January, listed newest first. */
const many = Array.from({ length: 25 }, (_, i) => card(`c${25 - i}`, `2027-01-${String(25 - i).padStart(2, '0')} 12:00`));
const first = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `c${from + i}`).join(' ');
check('the limit', DAILY_LIMIT, 20);
check('the 20 most overdue, and 5 wait', names(cardsToReview(many, now)), [first(1, 20), 5]);
const answered = (upTo: number) => many.map((c) => (Number(c.id.slice(1)) <= upTo ? { ...c, answers: [answer('2027-02-10 20:00', 'knew')] } : c));
check('eight answered today: 12 are left of the 20', names(cardsToReview(answered(8), now)), [first(9, 20), 5]);
check('all 20 answered: none today, 5 wait', names(cardsToReview(answered(20), now)), ['', 5]);
check('  and they are asked the next day', names(cardsToReview(answered(20), at('2027-02-11 04:00'))), [first(21, 25), 0]);
check('most overdue is by the due day, not by when it was saved', names(cardsToReview([
  card('old', '2027-01-01 12:00', { answers: [answer('2027-02-05 12:00', 'knew')] }),
  card('new', '2027-01-20 12:00'),
], now)), ['new old', 0]);
check('set aside, or not due yet: neither asked nor waiting', names(cardsToReview([
  card('aside', '2027-01-01 12:00', { setAside: true }),
  card('today', '2027-02-10 12:00'),
  card('yesterday', '2027-02-09 12:00'),
], now)), ['yesterday', 0]);
check('no cards', names(cardsToReview([], now)), ['', 0]);

// --- The order of a review -------------------------------------------------------------
/** What is asked now: a card's name, with * when it is its second asking. */
const queue = (cards: MasalaCard[], when = now) => reviewQueue(cards, when).ask.map(({ card: { id }, again }) => id + (again ? '*' : '')).join(' ');
const today = (text: string, grade: MasalaGrade, again?: true) => answer(`2027-02-10 ${text}`, grade, again);
const [one, two, late] = [card('one', '2027-01-01 12:00'), card('two', '2027-01-02 12:00'), card('late', '2027-01-03 12:00')];
check('a review: most overdue first', queue([late, two, one]), 'one two late');
check('forgotten: asked again, after the others', queue([{ ...one, answers: [today('20:00', 'forgot')] }, two, late]), 'two late one*');
check('  two of them, in the order they were forgotten', queue([{ ...one, answers: [today('20:05', 'forgot')] }, { ...two, answers: [today('20:00', 'forgot')] }]), 'two* one*');
check('  once only, however that went', queue([{ ...one, answers: [today('20:00', 'forgot'), today('20:10', 'forgot', true)] }]), '');
check('  not when only partly known', queue([{ ...one, answers: [today('20:00', 'partly')] }]), '');
check('  not when another tablet had it known first', queue([{ ...one, answers: [today('20:00', 'knew'), today('20:10', 'forgot')] }]), '');
check('  the next day it is simply due', queue([{ ...one, answers: [today('20:00', 'forgot')] }], at('2027-02-11 20:00')), 'one');
check('  set aside: not asked again', queue([{ ...one, setAside: true, answers: [today('20:00', 'forgot')] }]), '');
check('the date on each button', (['forgot', 'partly', 'knew'] as const).map((grade) => daysAfter({ createdAt: at(saved), answers: three }, grade, now)), [1, 7, 16]);
check('  of a card never asked', (['forgot', 'partly', 'knew'] as const).map((grade) => daysAfter(one, grade, now)), [1, 1, 3]);

// --- What a card is made of -----------------------------------------------------------
/** An invented book: [type, text, section of the contents]. */
const book = (rows: [Block['type'], string, string?][]): Block[] => rows.map(([type, text, section], n) => ({
  id: `b${n}`, bookId: 'x', pageId: 'x:p1', order: n, type, text, normalized: text, contentHash: `${n}`, hadithNumber: null,
  tocNodeId: section ?? null, spans: [], anchor: null,
}));
const garden = book([
  ['chapter_title', 'باب السقي:', 's1'], ['body', '١ - يسقى النخل كل يوم', 's1'], ['footnote', '(١) حاشية', 's1'], ['body', '* * *', 's1'],
  ['body', 'ولا يسقى بعد المطر', 's1'], ['chapter_title', 'باب الحصاد', 's2'], ['body', 'يجمع الثمر', 's2'], ['body', 'في قسم بلا عنوان مطبوع', 's3'],
]);
const toc = [{ id: 's3', title: 'قسم من الفهرس' }] as TocNode[];
check('saved: paragraphs, not headings, notes or dividers', garden.filter(canSave).map(({ id }) => id), ['b1', 'b4', 'b6', 'b7']);
check('the next paragraph passes over a note and a divider', neighbour(garden, 'b1', 1)?.id, 'b4');
check('  and the one before it', neighbour(garden, 'b4', -1)?.id, 'b1');
check('a heading, and the ends of the book, end a masʾala', [neighbour(garden, 'b1', -1), neighbour(garden, 'b4', 1), neighbour(garden, 'b7', 1), neighbour(garden, 'nowhere', 1)], [null, null, null, null]);
check('the heading above; or the contents’ title; or none', ['b4', 'b6', 'b7'].map((id) => chapterOf(garden, id, toc)), ['باب السقي:', 'باب الحصاد', 'قسم من الفهرس']);
check('  none', chapterOf(garden, 'b7', []), null);
const ruling = (text: string) => ({ blockId: 'b', text, role: 'ruling' as const });
check('the question: heading and three words, no number', headingQuestion('باب السقي:', [ruling('١ - يسقى النخل كل يوم')]), { text: 'باب السقي: يسقى النخل كل…', from: 'heading' });
check('  of the ruling, where evidence comes first', headingQuestion(null, [{ ...ruling('دليل من الكتاب هنا'), role: 'evidence' }, ruling('يسقى النخل')]).text, 'يسقى النخل');

const orders = new Map(garden.map((block) => [block.id, block.order]));
const quoting = (text: string, start: number, end: number): Block => ({ ...garden[1], text, spans: [{ start, end, kind: 'quran' }] });
check('half its letters a verse: evidence', startingRole(quoting('ابجد ابجد', 5, 9), orders, []), 'evidence');
check('  less than half: ruling', startingRole(quoting('ابجد ابجد', 6, 9), orders, []), 'ruling');
check('  counted once where two marks overlap', startingRole({ ...garden[1], text: 'ابجد ابجد', spans: [{ start: 6, end: 9, kind: 'quran' }, { start: 6, end: 9, kind: 'quote' }] }, orders, []), 'ruling');
const hadith = { id: 'e', type: 'hadith', startBlockId: 'b1', startOffset: 0, endBlockId: 'b6', endOffset: 2 } as Entity;
check('inside a ḥadīth that runs over several paragraphs: evidence', startingRole(garden[4], orders, [hadith]), 'evidence');
check('typed as a ḥadīth: evidence', startingRole({ ...garden[4], type: 'hadith_matn' }, orders, []), 'evidence');

/** Where a card's one paragraph, saved as `text` from block `id`, stands in the garden. */
const place = (id: string, text: string, blocks = garden) => [...placesOf([card('c', saved, { paragraphs: [{ blockId: id, text, role: 'ruling' }] })], blocks).values()][0];
check('where it was', place('b4', garden[4].text), { blockId: 'b4', changed: false });
check('the book numbers it differently now', place('b6', garden[4].text), { blockId: 'b4', changed: false });
check('its words changed', place('b4', 'كلام آخر'), { blockId: 'b4', changed: true });
check('gone', place('b99', 'كلام آخر'), null);
check('the same words in two other places: neither is chosen', place('b99', 'يجمع الثمر', [...garden, { ...garden[6], id: 'b8' }]), null);

// --- Gemini's question ------------------------------------------------------------------
const wet = 'لا يسقى النخل بعد المطر إلا أن تجف التربة';
const cites = 'والدليل قول القائل (كلام في موضع الآية) فدل على المنع';
const verseAt = { start: cites.indexOf('('), end: cites.indexOf(')') + 1 };
const plot = book([['chapter_title', 'باب السقي', 's1'], ['body', wet, 's1'], ['body', cites, 's1'], ['hadith_matn', 'لفظ في موضع الحديث', 's1']]);
const cardOf = (blocks: Block[], ...ids: number[]) =>
  card('q', saved, { paragraphs: ids.map((n) => ({ blockId: `b${n}`, text: blocks[n].text, role: n === 1 ? 'ruling' as const : 'evidence' as const })) });
const printed = plot.map((block, n) => (n === 2 ? { ...block, spans: [{ ...verseAt, kind: 'quran' as const }] } : block));
const withoutVerse = `Ruling: ${wet}\n\nEvidence: والدليل قول القائل […] فدل على المنع`;
check('sent: the prose, a verse the book prints cut out, a ḥadīth paragraph left out', proseOf(cardOf(printed, 1, 2, 3), printed, []), { text: withoutVerse });
const marked = { id: 'e', type: 'quran', startBlockId: 'b2', startOffset: verseAt.start, endBlockId: 'b2', endOffset: verseAt.end } as Entity;
check('  a verse the reader marked, the same', proseOf(cardOf(plot, 1, 2), plot, [marked]), { text: withoutVerse });
const speaks = (text: string) => {
  const said = printed.map((block, n) => (n === 1 ? { ...block, text } : block));
  const found = proseOf(cardOf(said, 1), said, []);
  return 'text' in found ? found.text : null;
};
check('  what is in quotation marks, whichever they are', ['قال: "كلام منقول" رواه فلان', 'قال: «كلام منقول» رواه فلان', 'قال: “كلام منقول” رواه فلان'].map(speaks), Array(3).fill('Ruling: قال: […] رواه فلان'));
check('  one left open, or closed only: nothing of that paragraph', ['قال: "كلام يتم', 'تمام الكلام" رواه فلان', 'قال: «كلام يتم', 'تمام الكلام» رواه فلان'].map(speaks), [null, null, null, null]);
check('  a verse or a ḥadīth in any other brackets, though nothing marks it', [
  'قال: ﴿كلام منقول﴾ فدل', 'قال: ((كلام منقول)) فدل', 'قال: {كلام منقول} فدل', 'قال: (كلام منقول) [سورة: ٣] فدل',
].map(speaks), ['Ruling: قال: […] فدل', 'Ruling: قال: […] فدل', 'Ruling: قال: […] فدل', 'Ruling: قال: […] [سورة: ٣] فدل']);
check('  common brackets stay', speaks('يسقى (وقيل يترك) النخل'), 'Ruling: يسقى (وقيل يترك) النخل');
const over = (...texts: string[]) => {
  const pages = book([['chapter_title', 'باب', 's1'], ...texts.map((text): [Block['type'], string, string] => [text.startsWith('(١)') ? 'footnote' : 'body', text, 's1'])]);
  return pages.slice(1).map((_, n) => {
    const found = proseOf(cardOf(pages, n + 1), pages, []);
    return 'text' in found;
  });
};
check('  a quotation over three paragraphs and a note: none of them', over('يسقى النخل', 'قال: "كلام', '(١) حاشية', 'وسطه', 'وآخره" رواه فلان', 'ثم يقطع'), [true, false, false, false, false, true]);
check('  one closed and another opened in one paragraph', over('قال: "كلام', 'آخره" رواه فلان، وقال: "كلام'), [false, false]);
check('  the heading: brackets and quotations cut out of it', ['باب السقي:', 'باب السقي ﴿آية﴾', 'فصل [في السقي]', 'باب في معنى «كلام»', 'باب السقي (كلام) [سورة: ٥]'].map(headingToSend), [
  'باب السقي:', 'باب السقي […]', 'فصل [في السقي]', 'باب في معنى […]', 'باب السقي […] [سورة: ٥]',
]);
check('  not sent when it brings in a verse or a ḥadīth in plain words, or is cut off', [
  'باب السقي وقال الله تعالى كلام', 'باب السقي فقالت كلام', 'باب السقي كقوله كلام', 'باب السقي للحديث كلام', 'باب أمر النبي بكلام',
  'بَابُ قَوْلِ اللهِ تعالى كلام', 'باب قوله تعالى كلام', 'باب قول النبي ﷺ كلام', 'باب «كلام', '﴿كلام﴾', null,
].map(headingToSend), Array(11).fill(null));
check('  nothing but scripture: nothing is sent', Object.keys(proseOf(cardOf(printed, 3), printed, [])), ['missing']);
check('  the words changed, or the book gone: nothing, for nothing says where the scripture is', [
  proseOf(cardOf(printed, 1), printed.map((block) => ({ ...block, text: `${block.text} زيادة` })), []), proseOf(cardOf(printed, 1), [], []),
].map((found) => Object.keys(found)), [['missing'], ['missing']]);
const problemOf = (question: string, before?: string) => questionProblem(question, cardOf(printed, 1, 2), before);
check('a question that may be used', problemOf('What is the ruling on سقي النخل after rain?'), null);
check('  three of the book’s words in a row', problemOf('When is it that يسقى النخل بعد rain?'), null);
check('  a word misspelled, or not the book’s at all: refused, and named', [problemOf('What is the ruling on سقي النحل?'), problemOf('What is the ruling on سقي الزرع?')], [
  'it has a word that is not in the book here (النحل)', 'it has a word that is not in the book here (الزرع)',
]);
check('  its words with vowels, joined on or with another ending are its words', problemOf('What of وَالنَّخْل, للمطر and النخلتين في summer?'), null);
check('  four: refused', problemOf('What if يسقى النخل بعد المطر?'), 'it repeats the book’s own words');
check('  four, vowelled and with a comma', problemOf('What if يُسْقَى النَّخْلُ، بَعْدَ المَطَر?'), 'it repeats the book’s own words');
check('  four of the verse', problemOf('What does كلام في موضع الآية show?'), 'it repeats the book’s own words');
check('  four that English parts: not in a row', problemOf('Is يسقى النخل the same as بعد المطر?'), null);
check('  not English; not a question; two; too long; nothing', [
  'ما حكم السقي؟', 'Watering after rain is disliked.', 'What? And when?', `What is ${'very '.repeat(60)}long?`, '',
].map((question) => problemOf(question) !== null), [true, true, true, true, true]);
check('  the same again', problemOf('What of rain?', 'What of rain? '), 'it is the same question again');

console.log(`${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
