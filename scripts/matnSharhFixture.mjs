// Invented books about a garden, for `verify:sharh`, and the matn and sharḥ the
// reader opens there, which `verify:share` puts in one link. Every sentence is
// made up, so what shows them may be published.

export const T0 = 1_772_000_000_000;
export const READ_MATN = 881011;
export const READ_SHARH = 881012;

export const LINE = 'ـــــــــــــ';
export const TASKS = ['ازرع', 'اسق', 'اجمع', 'رتب', 'نظف', 'أصلح', 'احفظ', 'راقب'];
export const THINGS = ['النخل', 'التفاح', 'السياج', 'البذور', 'الأدوات', 'السلال', 'القناة', 'الحظيرة', 'التربة', 'الأغصان', 'الثمار'];
export const TIMES = ['في الربيع', 'عند الغروب', 'بعد المطر', 'قبل الشتاء', 'كل صباح', 'يوم الحصاد', 'أول الشهر'];
export const ENDS = ['حتى يكثر المحصول', 'بعيدا عن الرطوبة', 'قرب باب البستان', 'مع جيرانك الفلاحين', 'داخل مخزن نظيف'];
/** An invented sentence about a garden; each `n` under 3080 gives another. */
export const sentence = (n) =>
  `${TASKS[n % 8]} ${THINGS[n % 11]} ${TIMES[n % 7]} ثم انتظر ${ENDS[n % 5]} ولا تنس ${THINGS[(n * 3 + 4) % 11]} ${TIMES[(n * 2 + 3) % 7]}`;
export const digits = (n) => String(n).replace(/\d/g, (digit) => '٠١٢٣٤٥٦٧٨٩'[digit]);

// The reader's pair. The matn is a heading and 60 paragraphs; paragraph `n` is block `n`.
export const paragraphOf = (n) => sentence(200 + n);
export const halves = (text) => {
  const words = text.split(' ');
  return [words.slice(0, 8).join(' '), words.slice(8).join(' ')];
};
export const TWO = 10;
export const NEXT = 11;
export const ONE = 12;
export const ABSENT = 13;
export const UNSURE = 14;
export const LATER = 20;
/** Said to be a ḥadīth in `verify:share`, of the invented collection `inventedHadith` returns. */
export const QUOTED = 50;
/** Entries as an import of the Forty has them, with `english` for the one the paragraph quotes. */
export const inventedHadith = (english) => [paragraphOf(QUOTED), sentence(911), sentence(1322), sentence(1733)].map((arabic, i) => ({
  t: 'hadith-json', number: i + 1, idInBook: i + 1, chapterId: 1, chapterEnglish: '', narrator: '', arabic, text: i === 0 ? english : `Invented entry ${i + 1}.`,
}));
export const [twoA, twoB] = halves(paragraphOf(TWO));
export const [unsureA, unsureB] = halves(paragraphOf(UNSURE));
export const filler = (n) => Array.from({ length: 6 }, (_, i) => `سطر ${digits(i + 1)} من صفحة ${digits(n)} يطيل الكلام عن أحوال البستان وأهله في كل موسم من مواسم السنة.`);
export const READ_BOOKS = [
  [READ_MATN, 'واحة الزيتون', [['#أعمال الواحة', ...Array.from({ length: 60 }, (_, i) => paragraphOf(i + 1))]]],
  [READ_SHARH, 'شرح واحة الزيتون', [
    [`${twoA} (١) ${twoB} (٢)`, LINE, '(١) توضيح النصف الأول من الكلام.', '(٢) توضيح النصف الثاني، وهو يطول.', '........', 'ثم زاد فيه سطرا.', 'ثم زاد فيه سطرا.'],
    [paragraphOf(NEXT), LINE, 'وتمام الكلام في الصفحة التالية.', ...filler(2)],
    [`${paragraphOf(ONE)} (١)`, LINE, '(١) توضيح وحيد.', ...filler(3)],
    [`${unsureA} (١) ${unsureB} (١)`, LINE, '(١) توضيح لا يعرف موضعه.', ...filler(4)],
    ...Array.from({ length: 20 }, (_, i) => [`${paragraphOf(LATER + i)} (١)`, LINE, `(١) توضيح لاحق رقم ${digits(i)}.`, ...filler(5 + i)]),
  ]],
];

/** A book's rows in the stores `books`, `pages` and `blocks`; one that is not `whole` is half imported. */
export const rowsOf = ([shamelaId, title, sheets], n, whole = true) => {
  const bookId = `shamela-${shamelaId}`;
  let order = 0;
  return {
    books: [{
      id: bookId, shamelaId, title, author: 'مؤلف تجريبي', publisher: '', edition: '', volumeCount: 1, category: '',
      structureProfile: 'generic', importedAt: T0 - n, importStatus: whole ? 'complete' : 'in-progress',
      totalPages: whole ? sheets.length : 10, fetchedPages: sheets.length, volumeStarts: [1], hadithCollection: null, role: 'reading',
    }],
    pages: sheets.map((_, i) => ({
      id: `${bookId}:p${i + 1}`, bookId, pageIndex: i + 1, volume: 1, printPage: i + 1, rawHtml: '', fetchedAt: T0,
    })),
    blocks: sheets.flatMap((lines, i) => lines.map((line, row) => ({
      id: `${bookId}:p${i + 1}:${row}`, bookId, pageId: `${bookId}:p${i + 1}`, order: order++,
      type: line.startsWith('#') ? 'chapter_title' : 'body', text: line.replace(/^#/, ''), normalized: line.replace(/^#/, ''),
      contentHash: `${bookId}-${i}-${row}`, hadithNumber: null, tocNodeId: null, spans: [], anchor: null,
    }))),
  };
};
