// The synthetic books the selection checks read, built in one place.
//
// Check S (scripts/verify-selection.mjs) writes these rows into the app's
// database in Chromium; the device harness (scripts/verify-device.mjs, the
// selection plan's P3) has the dev server hand the same rows to the tablet,
// so DuckDuckGo and Chromium select the same text. Every sentence was written
// for the checks and is from no book (the few words of Qurʾān the rendered
// book's verse entity covers excepted), so a screenshot or a selection report
// made on them can go into a PR (the repository is public).
//
// Plain Node scripts import this file itself. vite.config.ts imports it too,
// for the dev server's fixture route, and tsconfig.node.json is strict with
// no allowJs, so selectionFixture.d.mts beside it types what it exports.

export const BOOK = 'shamela-424242';
export const BLOCKS = 1200;

// One block names a person with the honorific after the name, as this kind of
// book does and as a touch selection usually takes it: three words of name,
// three of honorific. The rail offers Biography for up to five words
// (NAME_MAX_WORDS) and counted the honorific among them, so the commonest way
// a name is written was a word too long to look up (FOUND_ISSUES 108).
export const NAME_BLOCK = 11;
export const NAME = 'عمر بن الخطاب';
export const HONORIFIC = 'رضي الله عنه';

/** Distinct Arabic per block, long enough that each one wraps over lines. */
export function textOf(index) {
  const text =
    `الفقرة ${index}: إنما الأعمال بالنيات، وإنما لكل امرئ ما نوى، ` +
    `فمن كانت هجرته إلى الله ورسوله فهجرته إلى الله ورسوله — نهاية ${index}.`;
  return index === NAME_BLOCK ? `${text} رواه ${NAME} ${HONORIFIC} في خطبته.` : text;
}
export const blockId = (index) => `${BOOK}:p1:${index}`;

// One block carries marked text: an entity, as a detected verse, ḥadīth or
// name is. BlockText renders an entity in a span of its own with
// role="button", and index.css made every [role='button'] unselectable, so
// the browser left those words out of Selection.toString() — which was where a
// selection inside one block took its text (readSelection), and is still what
// the rail reads to decide what to offer (peekSelection). Found on the
// owner's book by the reproduction harness (FOUND_ISSUES 107): a marked name
// selected for Biography gave the rail nothing to show, and a name selected
// with «رضي الله عنه» after it was looked up as «رضي الله عنه» alone. Since
// FOUND_ISSUES 187's fix readSelection takes one block's text from storage, so
// what the browser itself gives back is checked here too, or the stored card
// would no longer show a return of 107.
export const MARKED_BLOCK = 9;
export const MARKED_WORDS = 'الأعمال بالنيات';
export const MARKED_START = textOf(MARKED_BLOCK).indexOf(MARKED_WORDS);
export const MARKED_END = MARKED_START + MARKED_WORDS.length;

/**
 * The scrolling book's rows ({ store: [row, …] }): 1,200 paragraphs on one
 * page and the one entity over the marked words.
 */
export function selectionRows() {
  return {
    books: [{
      id: BOOK, shamelaId: 424242, title: 'كتاب الاختبار', author: '', publisher: '', edition: '',
      volumeCount: 1, category: '', structureProfile: 'generic', importedAt: 1,
      importStatus: 'complete', totalPages: 1, fetchedPages: 1, volumeStarts: [1], hadithCollection: null,
      // The size of the name index the entities were built against: none is
      // imported here, so 0 says they are current and the reader keeps the
      // one written below instead of detecting afresh (as checks U and P do).
      nameIndexSize: 0,
    }],
    entities: [{
      id: 'entity-marked', bookId: BOOK, startBlockId: blockId(MARKED_BLOCK), startOffset: MARKED_START,
      endBlockId: blockId(MARKED_BLOCK), endOffset: MARKED_END, type: 'person', reference: MARKED_WORDS,
      label: MARKED_WORDS, matchQuality: 'exact', detectedAt: 1,
    }],
    pages: [{ id: `${BOOK}:p1`, bookId: BOOK, pageIndex: 1, volume: 1, printPage: 1, rawHtml: '', fetchedAt: 1 }],
    blocks: Array.from({ length: BLOCKS }, (_, i) => ({
      id: `${BOOK}:p1:${i}`, bookId: BOOK, pageId: `${BOOK}:p1`, order: i, type: 'body',
      text: textOf(i), normalized: textOf(i), contentHash: `h${i}`, hadithNumber: null,
      tocNodeId: null, spans: [], anchor: null,
    })),
  };
}

// ---- rendered text ------------------------------------------------------------
//
// Selection offsets count the characters of a paragraph's text nodes
// (selection.ts, offsetWithin), so they mean Block.text only while the page
// shows Block.text verbatim, under every layer BlockText draws (BlockText's
// own comment says why). This book puts every layer in a few paragraphs: the
// parser's four inline span kinds; a verse entity and a name entity under one
// span mark that starts inside the one and ends inside the other; a ḥadīth
// entity across two paragraphs with a narrator just before it; a block mark;
// digits, Latin and tatweel; turath's honorific ligatures, one glued to a name
// inside a name entity and ﷺ opening a segment right where a span mark ends,
// with their words drawn by CSS (index.css, `.honorific`); a turath-style
// paragraph with runs of two and three spaces, which turath does not collapse
// (ingest/turathBook.ts); vowelled paragraphs with tanwīn; and a search
// match. Every sentence was written for this check and is from no book,
// except the few words of Qurʾān (20:114) the verse entity covers.
// Measured first on c509596 and e97fb41 (docs/plans/selection.md, M1–M5).

export const RENDERED_BOOK = 'shamela-434343';
export const renderedId = (index) => `${RENDERED_BOOK}:p1:${index}`;
export const RADI = '﵁'; // ﵁ رضي الله عنه
export const RAHIMA = '﵀'; // ﵀ رحمه الله
export const SALLA = 'ﷺ'; // ﷺ صلى الله عليه وسلم
export const JALLA = 'ﷻ'; // ﷻ جل جلاله
export const RENDERED_TEXTS = [
  'تنبيه: قال الشيخ في درسه إن قوله تعالى ﴿وقل رب زدني علما﴾ [طه: ١١٤] أصل في طلب المزيد، وذكر خالد بن سعيد قول بعضهم ((من صبر على الدرس فهم)) ثم مضى.',
  'حدثنا يوسف بن حماد قال: كان شيخنا يقول للطلاب: «اجلسوا للعلم بسكينة،',
  'واسألوا عما لا تعلمون» ثم يبدأ الدرس بعد ذلك.',
  'باب في آداب المجلس وفي العمل بالعلم، وفيه مسائل يذكرها المعلم لطلابه أول كل درس.',
  'سنة ١٤٤٥ هـ (2024 م) قرأنا الجـــزء 3 من كتاب Notes على الشيـخ، وعدد صفحاته ٢٥ صفحة.',
  `وذكر الشيخ أبا هريرة${RADI} في درسه، وكان يصلي على النبي ${SALLA} في أوله، وذكر مالكا${RAHIMA} ثم قال: الله ${JALLA} أعلم.`,
  'قال  المعلم   لطلابه:  اقرؤوا   الدرس  قبل   المجلس.',
  `قَالَ شَيْخٌ${RAHIMA}: طَالِبٌ صَادِقٌ يَجِدُ عِلْمًا نَافِعًا، وَذَكَرَ أَنَسًا${RADI} فِي دَرْسِهِ.`,
  'كَتَبَ طَالِبٌ دَرْسًا جَدِيدًا فِي دَفْتَرٍ صَغِيرٍ.',
  'وفي آخر المجلس قدم المضيف سفرجلا للحاضرين ثم انصرفوا.',
  ...Array.from({ length: 14 }, (_, i) => `فقرة ${i + 10} من الكتاب الثاني، كتبت للتحقق من النص المعروض وليست من كتاب حقيقي.`),
];
/** Where `phrase` starts in a paragraph of the rendered-text book (the first occurrence). */
export function at(index, phrase) {
  const offset = RENDERED_TEXTS[index].indexOf(phrase);
  if (offset === -1) throw new Error(`"${phrase}" is not in paragraph ${index}`);
  return offset;
}
/** Where `phrase` ends in a paragraph of the rendered-text book. */
export const after = (index, phrase) => at(index, phrase) + phrase.length;
export const SEARCH_WORD = 'سفرجل';
export const SEARCH_BLOCK = 9;
/** A word whose root is the dictionary's one entry, for the double-tap control. */
export const WORD = 'العمل';
export const WORD_BLOCK = 3;
export const RENDERED_DICTIONARY = 'shamela-535353';

export function renderedRows() {
  const range = (index, phrase) => ({ startBlockId: renderedId(index), startOffset: at(index, phrase), endBlockId: renderedId(index), endOffset: after(index, phrase) });
  const entity = (id, type, reference, anchors) => ({
    id, bookId: RENDERED_BOOK, ...anchors, type, reference, label: reference, matchQuality: 'exact', detectedAt: 1,
  });
  const mark = (id, kind, scope, anchors) => ({
    id, bookId: RENDERED_BOOK, ...anchors, kind, scope, note: null, createdAt: 1, collapsed: false,
  });
  const spans = [
    { start: at(0, 'تنبيه:'), end: after(0, 'تنبيه:'), kind: 'emphasis' },
    { start: at(0, 'وقل رب زدني علما'), end: after(0, 'وقل رب زدني علما'), kind: 'quran' },
    { start: at(0, '[طه: ١١٤]'), end: after(0, '[طه: ١١٤]'), kind: 'quran_ref', reference: '20:114' },
    { start: at(0, '((من صبر'), end: after(0, 'فهم))'), kind: 'quote' },
  ];
  const blank = (index) => ({
    id: renderedId(index), bookId: RENDERED_BOOK, pageId: `${RENDERED_BOOK}:p1`, order: index, type: 'body',
    text: RENDERED_TEXTS[index], normalized: RENDERED_TEXTS[index], contentHash: `r${index}`, hadithNumber: null,
    tocNodeId: null, spans: index === 0 ? spans : [], anchor: null,
  });
  // The dictionary: one page, one root entry (ع م ل), as check R seeds it. Synthetic.
  const entryText = '(ع م ل) : مدخل تجريبي للتحقق من المعجم، وليس من كتاب حقيقي.';
  return {
    books: [
      {
        id: RENDERED_BOOK, shamelaId: 434343, title: 'كتاب النص المعروض', author: '', publisher: '', edition: '',
        volumeCount: 1, category: '', structureProfile: 'generic', importedAt: 2, importStatus: 'complete',
        totalPages: 1, fetchedPages: 1, volumeStarts: [1], hadithCollection: null, nameIndexSize: 0,
      },
      {
        id: RENDERED_DICTIONARY, shamelaId: 535353, title: 'معجم تجريبي', author: '', publisher: '', edition: '',
        volumeCount: 1, category: '', structureProfile: 'generic', importedAt: 3, importStatus: 'complete',
        totalPages: 1, fetchedPages: 1, volumeStarts: [1], hadithCollection: null, role: 'dictionary',
      },
    ],
    pages: [
      { id: `${RENDERED_BOOK}:p1`, bookId: RENDERED_BOOK, pageIndex: 1, volume: 1, printPage: 1, rawHtml: '', fetchedAt: 1 },
      { id: `${RENDERED_DICTIONARY}:p1`, bookId: RENDERED_DICTIONARY, pageIndex: 1, volume: 1, printPage: 1, rawHtml: '', fetchedAt: 1 },
    ],
    blocks: [
      ...RENDERED_TEXTS.map((_, index) => blank(index)),
      {
        id: `${RENDERED_DICTIONARY}:p1:0`, bookId: RENDERED_DICTIONARY, pageId: `${RENDERED_DICTIONARY}:p1`, order: 0, type: 'body',
        text: entryText, normalized: entryText, contentHash: 'd0', hadithNumber: null, tocNodeId: null, spans: [], anchor: null,
      },
    ],
    dictionaryEntries: [{ id: 'dict-r', bookId: RENDERED_DICTIONARY, root: 'عمل', rootDisplay: 'ع م ل', pageIndex: 1, volume: 1, printPage: 1 }],
    entities: [
      entity('r-verse', 'quran', '20:114', range(0, 'وقل رب زدني علما')),
      entity('r-name', 'person', 'خالد بن سعيد', range(0, 'خالد بن سعيد')),
      entity('r-hadith', 'hadith', 'synthetic:1', {
        startBlockId: renderedId(1), startOffset: at(1, '«'), endBlockId: renderedId(2), endOffset: after(2, '»'),
      }),
      entity('r-narrator', 'narrator', 'يوسف بن حماد', range(1, 'يوسف بن حماد')),
      entity('r-glued', 'person', 'أبا هريرة', range(5, `أبا هريرة${RADI}`)),
    ],
    marks: [
      // Starts inside the verse and ends inside the name.
      mark('r-read-across', 'read', 'span', {
        startBlockId: renderedId(0), startOffset: at(0, 'زدني'), endBlockId: renderedId(0), endOffset: after(0, 'خالد بن'),
      }),
      mark('r-skip-block', 'skip', 'block', {
        startBlockId: renderedId(3), startOffset: 0, endBlockId: renderedId(3), endOffset: RENDERED_TEXTS[3].length,
      }),
      // Ends exactly where ﷺ starts, so the sign opens the next segment.
      mark('r-read-before-sign', 'read', 'span', {
        startBlockId: renderedId(5), startOffset: at(5, 'يصلي'), endBlockId: renderedId(5), endOffset: at(5, SALLA),
      }),
    ],
  };
}

// ---- a long table of contents --------------------------------------------------
//
// For the contents drawer (docs/plans/matn-sharh.md, PR 2): 300 chapters, of
// which every tenth has 5 sections of 4 parts each, so 1,050 headings at three
// depths. Each chapter without sections, and each part, is one page of two
// paragraphs, and a paragraph names the deepest heading it is under, as an
// imported book's does. Check R and the tablet (the `contents` fixture) use it.

export const CONTENTS_BOOK = 'shamela-464647';
const contentsHeadingId = (path) => `${CONTENTS_BOOK}:toc${path.join('.')}`;

/**
 * The book's rows, and `places`: each page's heading (its title, and the
 * titles above it) with the page's first paragraph, in reading order.
 */
export function contentsBook() {
  const tocNodes = [];
  const pages = [];
  const blocks = [];
  const places = [];
  const heading = (path, title) => {
    tocNodes.push({
      id: contentsHeadingId(path), bookId: CONTENTS_BOOK,
      parentId: path.length > 1 ? contentsHeadingId(path.slice(0, -1)) : null,
      title, pageIndex: pages.length + 1, order: tocNodes.length, depth: path.length - 1,
    });
  };
  const page = (path, titles) => {
    const pageIndex = pages.length + 1;
    const pageId = `${CONTENTS_BOOK}:p${pageIndex}`;
    pages.push({ id: pageId, bookId: CONTENTS_BOOK, pageIndex, volume: 1, printPage: pageIndex, rawHtml: '', fetchedAt: 1 });
    places.push({ titles, blockId: `${pageId}:${blocks.length}` });
    for (let i = 0; i < 2; i++) {
      const order = blocks.length;
      const text = `الفقرة ${order}، تحت «${titles[titles.length - 1]}». ${'وفيه بيان لما سبق من القول. '.repeat(2 + (order % 5))}`;
      blocks.push({
        id: `${pageId}:${order}`, bookId: CONTENTS_BOOK, pageId, order, type: 'body', text, normalized: text,
        contentHash: `c${order}`, hadithNumber: null, tocNodeId: contentsHeadingId(path), spans: [], anchor: null,
      });
    }
  };
  for (let chapter = 1; chapter <= 300; chapter++) {
    // Some titles wrap over lines, so the rows differ in height as real ones do.
    const title = `الباب ${chapter}${chapter % 3 === 0 ? ' في ذكر مسائل متفرقة كتبت للتجربة وليست من كتاب حقيقي' : ''}`;
    heading([chapter], title);
    if (chapter % 10 !== 0) {
      page([chapter], [title]);
      continue;
    }
    for (let section = 1; section <= 5; section++) {
      const sectionTitle = `الفصل ${section} من الباب ${chapter}`;
      heading([chapter, section], sectionTitle);
      for (let part = 1; part <= 4; part++) {
        const partTitle = `المسألة ${part} من الفصل ${section} من الباب ${chapter}`;
        heading([chapter, section, part], partTitle);
        page([chapter, section, part], [title, sectionTitle, partTitle]);
      }
    }
  }
  return {
    places,
    rows: {
      books: [{
        id: CONTENTS_BOOK, shamelaId: 464647, title: 'كتاب الفهرس الطويل', author: '', publisher: '', edition: '',
        volumeCount: 1, category: '', structureProfile: 'generic', importedAt: 4, importStatus: 'complete',
        totalPages: pages.length, fetchedPages: pages.length, volumeStarts: [1], hadithCollection: null, nameIndexSize: 0,
      }],
      tocNodes, pages, blocks,
    },
  };
}

/** The tablet's copy, opened at a part deep in the book (chapter 150, section 3, part 2). */
export function contentsFixture() {
  const { rows, places } = contentsBook();
  const at = places.find((place) => place.titles[place.titles.length - 1] === 'المسألة 2 من الفصل 3 من الباب 150');
  rows.positions = [{ bookId: CONTENTS_BOOK, blockOrder: Number(at.blockId.split(':').pop()), updatedAt: 1 }];
  return { books: [CONTENTS_BOOK], rows, targets: {} };
}

// ---- the device fixture ----------------------------------------------------
//
// What the dev server's fixture route hands the tablet (vite.config.ts,
// `/__hashiya/fixture/device`), for src/app/devHooks.ts to write through
// StorageAdapter: both books above and the dictionary, a reading position at
// the top of each book so that every case starts in the same place, and the
// targets the harness aims at. A target is a word (or, `drawn`, the words an
// honorific's sign draws) by block and offsets; the dev hook reports where
// each one is on screen, and the harness turns that into a point on the
// tablet's screen (scripts/verify-device.mjs, calibration).

/** A target in the scrolling book: `phrase`'s first occurrence in block `index`. */
function inScrolling(index, phrase) {
  const start = textOf(index).indexOf(phrase);
  if (start === -1) throw new Error(`"${phrase}" is not in block ${index}`);
  return { blockId: blockId(index), start, end: start + phrase.length };
}

/** A target in the rendered-text book. */
function inRendered(index, phrase) {
  return { blockId: renderedId(index), start: at(index, phrase), end: after(index, phrase) };
}

/** Where the harness aims. Named by the W case that uses them. */
export const DEVICE_TARGETS = {
  // The scrolling book: plain paragraphs at its top (no entity before 9).
  'calibrate': inScrolling(1, 'فهجرته'),
  'w1-word': inScrolling(1, 'الأعمال'),
  'w2-later': inScrolling(1, 'ورسوله'),
  'w4-start': inScrolling(1, 'امرئ'),
  'w4-end': inScrolling(3, 'كانت'),
  'w6-elsewhere': inScrolling(2, 'لكل'),
  'w11-from': inScrolling(2, 'إنما'),
  'w11-to': inScrolling(2, 'نوى'),
  // The rendered-text book.
  'w5-verse': inRendered(0, 'زدني'),
  'w5-name': inRendered(0, 'خالد'),
  'w5-hadith': inRendered(1, 'اجلسوا'),
  'w7-plain': inRendered(4, 'قرأنا'),
  'w7-verse': inRendered(0, 'رب'),
  'w7-word': inRendered(4, 'صفحاته'),
  'w8-word': inRendered(WORD_BLOCK, WORD),
  'w12-name': inRendered(5, 'هريرة'),
  'w12-past': inRendered(5, 'درسه'),
  'w12-drawn': { ...inRendered(5, SALLA), drawn: true },
  'w12-run-start': inRendered(6, 'المعلم'),
  'w12-run-end': inRendered(6, 'الدرس'),
};

/** The device fixture: rows by store, the books it opens, and the targets. */
export function deviceFixture() {
  const scrolling = selectionRows();
  const rendered = renderedRows();
  const rows = {};
  for (const part of [scrolling, rendered]) {
    for (const [store, list] of Object.entries(part)) rows[store] = [...(rows[store] ?? []), ...list];
  }
  rows.positions = [BOOK, RENDERED_BOOK].map((bookId) => ({ bookId, blockOrder: 0, updatedAt: 1 }));
  return { books: [BOOK, RENDERED_BOOK], rows, targets: DEVICE_TARGETS };
}

/** The fixtures the dev server serves, by name. */
export const FIXTURE_NAMES = ['device', 'contents'];

/** A fixture by name, or null. */
export function fixture(name) {
  if (name === 'device') return deviceFixture();
  return name === 'contents' ? contentsFixture() : null;
}
