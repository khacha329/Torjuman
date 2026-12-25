// The Library's "Sharh" page (docs/plans/matn-sharh.md, PR 5), checked in a
// real browser at the tablet's two sizes, light and dark.
//
//   npm run verify:sharh
//   VERIFY_URL=http://localhost:4173/ node scripts/verify-sharh.mjs   (against a running build)
//
// What it drives, on synthetic books written straight into IndexedDB:
//   - from a book's ⋯ menu to the page; the sharḥ suggested by its title; a
//     book not fully imported cannot be chosen;
//   - a match cancelled, and one left by going to the Library: nothing stored;
//   - link: the count, the paragraphs not found (headings left out), the row
//     stored; one tapped opens the matn at it, and Back returns to the list
//     where it was left;
//   - opened again with nothing changed, the row is not written; with the
//     sharḥ changed, or another matcher's number on the row, the matches are
//     made again and the choices are still there;
//   - Replace: a sharḥ of another layout and two books over the size limit
//     each say so and change nothing; another matn's sharḥ is linked, with the
//     low-match warning, and the first keeps its row, turned off;
//   - the first linked again: its choices are back;
//   - Unlink: no active link, both rows kept;
//   - a linked sharḥ deleted from the Library: said, and the link kept.
//
// Then the reader (PR 6), on a second pair of books, in Reading mode:
//   - under a tapped paragraph, below its translation and while that is still
//     awaited: one closed line for two notes, their previews once tapped, the
//     preview at once for a single note; "not sure", "no note of its own",
//     "not found"; nothing under a heading, and nothing in Study;
//   - a note opens the sharḥ at its first line, lit for a moment, and the
//     sharḥ's saved place stays unwritten until the reader scrolls there;
//   - Back returns to the paragraph with its translation and its list open,
//     and asks for nothing, even where the translation was still on its way;
//   - Reading tapped again offers what a tap shows: Both, the translation or
//     the sharḥ alone, which asks a model for nothing; kept after a reload;
//   - with no key and no network the line is there all the same, also in the
//     installed app started with no network.
//
// The four profiles run at once, each in a context (so a database) of its own.
// Screenshots go to .verify/sharh/<profile>/ (gitignored). Every sentence is
// invented, so they may be published with a PR.
//
// Not seen here: whether the matcher blocks the screen on the tablet, and
// Android's own Back. The rebuild's rules are in `npm run verify`.

import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { preview } from 'vite';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, '.verify/sharh');
const T0 = 1_772_000_000_000;

const MATN = 881001;
const SHARH = 881002;
const PROSE = 881003;
const HUGE = 881004;
const PARTIAL = 881005;
const WRONG = 881006;
const READ_MATN = 881011;
const READ_SHARH = 881012;

// ---------------------------------------------------------------- the books

const LINE = 'ـــــــــــــ';
const TASKS = ['ازرع', 'اسق', 'اجمع', 'رتب', 'نظف', 'أصلح', 'احفظ', 'راقب'];
const THINGS = ['النخل', 'التفاح', 'السياج', 'البذور', 'الأدوات', 'السلال', 'القناة', 'الحظيرة', 'التربة', 'الأغصان', 'الثمار'];
const TIMES = ['في الربيع', 'عند الغروب', 'بعد المطر', 'قبل الشتاء', 'كل صباح', 'يوم الحصاد', 'أول الشهر'];
const ENDS = ['حتى يكثر المحصول', 'بعيدا عن الرطوبة', 'قرب باب البستان', 'مع جيرانك الفلاحين', 'داخل مخزن نظيف'];
/** An invented sentence about a garden; each `n` under 3080 gives another. */
const sentence = (n) =>
  `${TASKS[n % 8]} ${THINGS[n % 11]} ${TIMES[n % 7]} ثم انتظر ${ENDS[n % 5]} ولا تنس ${THINGS[(n * 3 + 4) % 11]} ${TIMES[(n * 2 + 3) % 7]}`;
const digits = (n) => String(n).replace(/\d/g, (digit) => '٠١٢٣٤٥٦٧٨٩'[digit]);

/** 24 paragraphs under two headings, each printed again below its heading as turath prints them. */
const matnPages = [0, 1].map((chapter) => [
  `#الباب ${['الأول', 'الثاني'][chapter]} أعمال البستان`, `الباب ${['الأول', 'الثاني'][chapter]}`,
  ...Array.from({ length: 12 }, (_, i) => sentence(chapter * 12 + i)),
]);
/** Prints the first 14 of them, two to a page, each with a note: ten are not found. */
const sharhPages = Array.from({ length: 7 }, (_, page) => {
  const printed = [sentence(page * 2), sentence(page * 2 + 1)];
  return [
    ...printed.map((text, i) => `${text} (${digits(i + 1)})`), LINE,
    `(${digits(1)}) هذا توضيح أول لعمل من أعمال البستان.`, `(${digits(2)}) وهذا توضيح ثان يذكر سبب العمل.`,
  ];
});
/** Another garden's: the layout is right, and none of the sentences is the matn's. */
const wrongPages = Array.from({ length: 8 }, (_, page) => [
  `سافر التاجر إلى مدينة بعيدة رقم ${digits(page)} (١) وحمل معه أقمشة ملونة`, LINE, '(١) توضيح عن السفر والتجارة.',
]);
/** 5,100 notes against 5,100 markers: over the limit before any matn is read. */
const hugePages = Array.from({ length: 102 }, () => [
  Array.from({ length: 50 }, (_, i) => `كلمة (${digits(i + 1)})`).join(' '), LINE,
  ...Array.from({ length: 50 }, (_, i) => `(${digits(i + 1)}) توضيح.`),
]);

// The reader's pair. The matn is a heading and 60 paragraphs; paragraph `n` is block `n`.
const paragraphOf = (n) => sentence(200 + n);
const halves = (text) => {
  const words = text.split(' ');
  return [words.slice(0, 8).join(' '), words.slice(8).join(' ')];
};
const TWO = 10;
const NEXT = 11;
const ONE = 12;
const ABSENT = 13;
const UNSURE = 14;
const LATER = 20;
const [twoA, twoB] = halves(paragraphOf(TWO));
const [unsureA, unsureB] = halves(paragraphOf(UNSURE));
const filler = (n) => Array.from({ length: 6 }, (_, i) => `سطر ${digits(i + 1)} من صفحة ${digits(n)} يطيل الكلام عن أحوال البستان وأهله في كل موسم من مواسم السنة.`);
const READ_BOOKS = [
  [READ_MATN, 'واحة الزيتون', [['#أعمال الواحة', ...Array.from({ length: 60 }, (_, i) => paragraphOf(i + 1))]]],
  [READ_SHARH, 'شرح واحة الزيتون', [
    [`${twoA} (١) ${twoB} (٢)`, LINE, '(١) توضيح النصف الأول من الكلام.', '(٢) توضيح النصف الثاني، وهو يطول.', '........', 'ثم زاد فيه سطرا.', 'ثم زاد فيه سطرا.'],
    [paragraphOf(NEXT), LINE, 'وتمام الكلام في الصفحة التالية.', ...filler(2)],
    [`${paragraphOf(ONE)} (١)`, LINE, '(١) توضيح وحيد.', ...filler(3)],
    [`${unsureA} (١) ${unsureB} (١)`, LINE, '(١) توضيح لا يعرف موضعه.', ...filler(4)],
    ...Array.from({ length: 20 }, (_, i) => [`${paragraphOf(LATER + i)} (١)`, LINE, `(١) توضيح لاحق رقم ${digits(i)}.`, ...filler(5 + i)]),
  ]],
];

const BOOKS = [
  [MATN, 'بستان النخيل', matnPages],
  [SHARH, 'شرح بستان النخيل', sharhPages],
  [PROSE, 'حكايات القرية', [['قال الراوي إن القرية كانت هادئة.', 'ثم جاء المطر.']]],
  [HUGE, 'موسوعة الحقول', hugePages],
  [PARTIAL, 'شرح بستان النخيل الكبير', [['صفحة أولى.']]],
  [WRONG, 'رحلة التاجر', wrongPages],
];

const rowsOf = ([shamelaId, title, sheets], n) => {
  const bookId = `shamela-${shamelaId}`;
  let order = 0;
  const whole = shamelaId !== PARTIAL;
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

// ------------------------------------------------------------------- checks

let failures = 0;
let checks = 0;
function check(name, label, actual, expected) {
  checks++;
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(
    ok ? `  ok    [${name}] ${label}`
      : `  FAIL  [${name}] ${label}\n        expected ${JSON.stringify(expected)}\n        actual   ${JSON.stringify(actual)}`,
  );
}

/** Raw IndexedDB in the page: put rows, read a store, or delete a key. */
const idb = (page, op, store, arg) =>
  page.evaluate(async ({ op, store, arg }) => {
    const db = await new Promise((ok, fail) => {
      const request = indexedDB.open('shamela-reader');
      request.onsuccess = () => ok(request.result);
      request.onerror = () => fail(request.error);
    });
    try {
      const tx = db.transaction(store, op === 'all' ? 'readonly' : 'readwrite');
      const os = tx.objectStore(store);
      const all = op === 'all' ? os.getAll() : null;
      if (op === 'put') for (const row of arg) os.put(row);
      if (op === 'delete') os.delete(arg);
      await new Promise((ok, fail) => {
        tx.oncomplete = ok;
        tx.onerror = () => fail(tx.error);
      });
      return all?.result;
    } finally {
      db.close();
    }
  }, { op, store, arg });

async function runProfile(browser, base, name, viewport, colorScheme) {
  const dir = join(OUT, name);
  mkdirSync(dir, { recursive: true });
  const context = await browser.newContext({
    viewport, colorScheme, hasTouch: true, isMobile: true, deviceScaleFactor: 2, serviceWorkers: 'block', locale: 'en-US',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const is = (label, actual, expected) => check(name, label, actual, expected);
  page.on('pageerror', (error) => is('no error on the page', error.message, null));
  // Nothing leaves the machine.
  await page.route((url) => !url.href.startsWith(base), (route) => route.abort());
  const shot = (file) => page.screenshot({ path: join(dir, `${file}.png`) });
  const button = (label) => page.getByRole('button', { name: label, exact: true });
  const links = async () => (await idb(page, 'all', 'matnSharhLinks')).sort((a, b) => a.sharhShamelaId - b.sharhShamelaId);
  const active = async () => (await links()).map((row) => [row.sharhShamelaId, row.active]);
  const list = page.getByRole('region', { name: 'Paragraphs not found' });
  /** A book in the list of sharḥs, by its whole title. */
  const choice = (shamelaId) =>
    page.locator('button').filter({ has: page.getByText(BOOKS.find((entry) => entry[0] === shamelaId)[1], { exact: true }) });
  const openPage = async () => {
    await page.goto(`${base}#/`);
    await page.goto(`${base}#/sharh/shamela-${MATN}`);
  };

  await page.goto(base);
  await page.evaluate(() => {
    localStorage.setItem('shamela-reader.onboarded', '1');
    localStorage.setItem('shamela-reader.catalogOffered', '1');
  });
  await page.reload();
  await page.getByText('No books yet').waitFor();
  const seeds = BOOKS.map(rowsOf);
  for (const store of ['books', 'pages', 'blocks']) await idb(page, 'put', store, seeds.flatMap((seed) => seed[store]));
  await page.reload();

  // From the Library's menu.
  await page.locator(`[data-book-card="${MATN}"]`).getByRole('button', { name: 'More' }).tap();
  await button('Sharh').scrollIntoViewIfNeeded();
  await shot('01-menu');
  await button('Sharh').tap();
  const suggested = page.getByRole('region', { name: 'Suggested' });
  await suggested.waitFor();
  is('the sharḥs are suggested by title', await suggested.locator('button p.font-semibold').allTextContents(), ['شرح بستان النخيل', 'شرح بستان النخيل الكبير']);
  is('  one not fully imported cannot be chosen', [await choice(SHARH).isDisabled(), await choice(PARTIAL).isDisabled()], [false, true]);
  await shot('02-choose');

  // Cancelled, then left, with the matcher's file held back so that it cannot finish first.
  let release = () => {};
  const held = /matnMatches\.worker/;
  await page.route(held, async (route) => {
    await new Promise((done) => { release = done; });
    await route.continue().catch(() => {});
  });
  await choice(SHARH).tap();
  await button('Cancel').tap();
  await suggested.waitFor();
  release();
  is('cancelled: the list is back, nothing stored and no error', [await links(), await page.getByRole('alert').count()], [[], 0]);
  await choice(SHARH).tap();
  await button('Cancel').waitFor();
  await page.getByRole('link', { name: 'Library' }).tap();
  await page.locator(`[data-book-card="${MATN}"]`).waitFor();
  release();
  await page.unroute(held);
  await page.waitForTimeout(500);
  is('left while matching: nothing stored', await links(), []);
  await openPage();
  await suggested.waitFor();

  // Link.
  await choice(SHARH).tap();
  await page.getByText('14 of 14 notes matched').waitFor();
  is('linked: ten paragraphs not found, no heading among them', await list.getByRole('heading').textContent(), '10 paragraphs not found in the sharh');
  is('  no low-match warning', await page.getByText('Few notes matched').count(), 0);
  is('  the row is stored, active', await active(), [[SHARH, true]]);
  await shot('03-linked');

  // A paragraph opens in the matn, and Back returns to its place in the list.
  const target = list.getByRole('link').last();
  await target.scrollIntoViewIfNeeded();
  const scrolled = () => page.evaluate(() => Math.round(document.querySelector('.flex-1.overflow-auto').scrollTop));
  const left = await scrolled();
  is('the list is long enough to scroll', left > 0, true);
  await target.tap();
  const paragraph = sentence(23);
  await page.getByText(paragraph).first().waitFor();
  await page.waitForFunction((text) => {
    const block = [...document.querySelectorAll('[data-block-id]')].find((element) => element.textContent.includes(text));
    const box = block?.getBoundingClientRect();
    return box && box.top >= 0 && box.bottom <= innerHeight;
  }, paragraph).then(() => true, () => false).then((seen) => is('a tapped paragraph opens in the matn, on the screen', seen, true));
  await shot('04-opened');
  await page.goBack();
  await list.waitFor();
  await page.waitForTimeout(100);
  is('  Back returns to the list where it was left', Math.abs((await scrolled()) - left) <= 2, true);

  // Nothing changed, then the matcher, then the sharḥ.
  const [stored] = await links();
  await openPage();
  await list.waitFor();
  is('opened again, nothing changed: the row is not written', await links(), [stored]);
  const kept = {
    noteBlockId: stored.result.notes[0].blockId, answer: { kind: 'place', place: stored.result.notes[0].place },
    matnHash: 'of other words', noteHash: 'of other words', stands: true, chosenAt: T0,
  };
  await idb(page, 'put', 'matnSharhLinks', [{ ...stored, choices: [kept], matchedFrom: { ...stored.matchedFrom, matcher: 0 } }]);
  await openPage();
  await page.getByText('13 of 14 notes matched').waitFor();
  const [again] = await links();
  is('another matcher’s matches: made again, the choice kept and judged', [again.matchedFrom, again.choices], [stored.matchedFrom, [{ ...kept, stands: false }]]);
  const lastPage = seeds[1].blocks.filter((block) => block.pageId.endsWith(':p7'));
  await idb(page, 'put', 'blocks', lastPage.map((block) => ({ ...block, text: 'صفحة أخرى بلا أرقام' })));
  await openPage();
  await page.getByText('11 of 12 notes matched').waitFor();
  const [changed] = await links();
  is('the sharḥ changed: made again, the choice still there', [
    changed.matchedFrom.sharh !== stored.matchedFrom.sharh, changed.matchedFrom.matn === stored.matchedFrom.matn, changed.choices.length,
  ], [true, true, 1]);

  // Replace.
  await button('Replace').tap();
  await choice(PROSE).tap();
  await page.getByText('This sharh’s layout is not supported yet.').waitFor();
  await shot('05-layout');
  is('a sharḥ of another layout: said, nothing changed', await links(), [changed]);
  await choice(HUGE).tap();
  await page.getByText('These books are too long to match in this version.').waitFor();
  await shot('06-too-long');
  is('too long: said, nothing changed', await links(), [changed]);
  await choice(WRONG).tap();
  await page.getByText('Few notes matched').waitFor();
  is('  and no claim that its paragraphs were found', [
    await page.getByText('Every paragraph was found').count(), await page.getByText('24 paragraphs not sure').count(),
  ], [0, 1]);
  await shot('07-low');
  is('another sharḥ: linked with a warning, the first turned off with its choice', [await active(), (await links())[0].choices.length], [[[SHARH, false], [WRONG, true]], 1]);

  // Back to the first, then no link.
  await button('Replace').tap();
  is('the first is marked as linked before', await choice(SHARH).getByText('Linked before').count(), 1);
  await choice(SHARH).tap();
  await page.getByText('11 of 12 notes matched').waitFor();
  is('linked again: its choice is back', [await active(), (await links())[0].choices.length], [[[SHARH, true], [WRONG, false]], 1]);
  await button('Unlink').tap();
  await suggested.waitFor();
  is('unlinked: both rows kept, neither active', [await active(), (await links())[0].choices.length], [[[SHARH, false], [WRONG, false]], 1]);

  // A linked sharḥ that is gone.
  await choice(SHARH).tap();
  await page.getByText('11 of 12 notes matched').waitFor();
  await idb(page, 'delete', 'books', `shamela-${SHARH}`);
  await openPage();
  await page.getByText(`The linked sharh (Shamela ${SHARH}) is not in the library.`).waitFor();
  is('the sharḥ deleted: said, and the link kept', (await active())[0], [SHARH, true]);
  is('nothing is wider than the screen', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await context.close();
}

/** Gemini's answer to one paragraph, as its stream sends it. */
const reply = (arabic, english) => ({
  status: 200,
  headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*' },
  body: `data: ${JSON.stringify({
    candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify([{ type: 'prose', arabic, english }]) }] }, finishReason: 'STOP' }],
    usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
  })}\n\n`,
});

async function runReader(browser, base, name, viewport, colorScheme) {
  const dir = join(OUT, name);
  mkdirSync(dir, { recursive: true });
  const context = await browser.newContext({
    viewport, colorScheme, hasTouch: true, isMobile: true, deviceScaleFactor: 2, serviceWorkers: 'block', locale: 'en-US',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const is = (label, actual, expected) => check(name, `reader: ${label}`, actual, expected);
  page.on('pageerror', (error) => is('no error on the page', error.message, null));
  const asked = [];
  let holding = null;
  let tapped = 0;
  await page.route((url) => !url.href.startsWith(base), async (route) => {
    const request = route.request();
    if (!request.url().includes('generativelanguage') || request.method() !== 'POST') return route.abort();
    asked.push(request.url());
    if (holding) await holding.gate;
    return route.fulfill(reply(paragraphOf(tapped), `English number ${asked.length}`)).catch(() => {});
  });
  const hold = () => {
    let release;
    const gate = new Promise((done) => { release = done; });
    holding = { gate };
    return () => { holding = null; release(); };
  };
  const shot = (file) => page.screenshot({ path: join(dir, `${file}.png`) });
  const id = (book, sheet, row) => `shamela-${book}:p${sheet}:${row}`;
  const block = (blockId) => page.locator(`p[data-block-id="${blockId}"]`);
  const matnBlock = (n) => id(READ_MATN, 1, n);
  const tap = (n) => {
    tapped = n;
    return block(matnBlock(n)).tap();
  };
  const line = (n) => page.locator(`[data-matn-sharh="${matnBlock(n)}"]`);
  const translation = (n) => page.locator(`[data-quick-translation="${matnBlock(n)}"]`);
  const positions = async () => (await idb(page, 'all', 'positions')).map((row) => row.bookId).sort();
  const openAt = async (n) => {
    await page.goto(`${base}#/`);
    await page.goto(`${base}#/read/shamela-${READ_MATN}/${encodeURIComponent(matnBlock(n))}`);
    await block(matnBlock(n)).waitFor();
    await page.waitForTimeout(700);
  };
  /** Where a block's top stands under the header, in px, once the page is still. */
  const underHeader = async (blockId) => {
    await block(blockId).waitFor();
    await page.waitForTimeout(700);
    return page.evaluate((wanted) => Math.round(
      document.querySelector(`p[data-block-id="${wanted}"]`).parentElement.getBoundingClientRect().top - document.querySelector('header').getBoundingClientRect().bottom,
    ), blockId);
  };
  const near = (px) => Math.abs(px) <= 24;

  await page.goto(base);
  await page.evaluate((matn) => {
    localStorage.setItem('shamela-reader.onboarded', '1');
    localStorage.setItem('shamela-reader.catalogOffered', '1');
    localStorage.setItem('shamela-reader.gemini-api-key', 'not-a-real-key');
    localStorage.setItem(`shamela-reader.reading-mode.shamela-${matn}`, 'reading');
  }, READ_MATN);
  await page.reload();
  await page.getByText('No books yet').waitFor();
  const seeds = READ_BOOKS.map(rowsOf);
  for (const store of ['books', 'pages', 'blocks']) await idb(page, 'put', store, seeds.flatMap((seed) => seed[store]));

  // No link: a tap translates and nothing is said of a sharḥ.
  await openAt(30);
  await tap(30);
  await translation(30).getByText('English number').waitFor();
  is('no sharḥ linked: no line', await page.locator('[data-matn-sharh]').count(), 0);

  await page.goto(`${base}#/sharh/shamela-${READ_MATN}`);
  await page.locator('button').filter({ has: page.getByText('شرح واحة الزيتون', { exact: true }) }).tap();
  await page.getByText('23 of 24 notes matched').waitFor();

  // Two notes: a closed line, there before the translation is.
  await openAt(TWO);
  let release = hold();
  await tap(TWO);
  await line(TWO).getByText('· 2 notes').waitFor();
  await translation(TWO).getByText('Translating…').waitFor();
  is('two notes: one closed line, while the translation is awaited', [
    await translation(TWO).getByText('Translating…').count(), await line(TWO).locator('[data-sharh-note]').count(),
  ], [1, 0]);
  release();
  await translation(TWO).getByText('English number').waitFor();
  is('  under the translation', await page.evaluate(([a, b]) =>
    document.querySelector(a).getBoundingClientRect().bottom <= document.querySelector(b).getBoundingClientRect().top,
  [`[data-quick-translation="${matnBlock(TWO)}"]`, `[data-matn-sharh="${matnBlock(TWO)}"]`]), true);
  await shot('10-reader-closed');
  await line(TWO).getByRole('button').tap();
  const previews = line(TWO).locator('[data-sharh-note]');
  const arabicOf = (n) => previews.nth(n).locator('[lang=ar]').allTextContents();
  is('tapped: both previews, each with the matn words it explains', [(await arabicOf(0)), (await arabicOf(1))[0]], [[twoA, '(١) توضيح النصف الأول من الكلام.'], twoB]);
  is('  and the length of the one that runs over a page', [await previews.nth(0).getByText('pages').count(), await previews.nth(1).getByText('2 pages').count()], [0, 1]);
  const second = (await arabicOf(1))[1];
  is('  no dotted line, and a repeated line once', [second.includes('....'), second.split('ثم زاد فيه سطرا').length - 1, second.includes(paragraphOf(NEXT))], [false, 1, false]);
  await shot('11-reader-previews');

  // Into the sharḥ at the second note, and Back.
  await page.waitForTimeout(1200);
  const before = asked.length;
  const places = await positions();
  const note = id(READ_SHARH, 1, 3);
  await previews.nth(1).tap();
  await block(note).waitFor();
  is('a note opens the sharḥ at its first line', near(await underHeader(note)), true);
  is('  lit', await block(note).evaluate((element) => element.className.includes('bg-flash')), true);
  await shot('12-sharh-opened');
  await page.waitForTimeout(1200);
  is('  and its saved place is not written', await positions(), places);
  const backToMatn = page.getByRole('button', { name: 'Back to matn', exact: true });
  await page.reload();
  await block(note).waitFor();
  is('  Back to matn is there, after a reload too', await backToMatn.count(), 1);
  // Twice at once, as an impatient finger does: one step back all the same.
  await backToMatn.evaluate((button) => { button.click(); button.click(); });
  await translation(TWO).getByText('English number').waitFor();
  await line(TWO).locator('[data-sharh-note]').first().waitFor();
  is('Back to matn: the paragraph under the header, its translation and its list open', near(await underHeader(matnBlock(TWO))), true);
  is('  and nothing was asked for', asked.length, before);
  is('  the return is used once', await page.evaluate(() => history.state?.matnReturn ?? null), null);
  is('  no Back to matn in the matn', await backToMatn.count(), 0);
  await shot('13-back');

  // The other kinds of paragraph.
  await block(matnBlock(NEXT)).scrollIntoViewIfNeeded();
  await tap(NEXT);
  await line(NEXT).getByText('No note of its own').waitFor();
  await shot('14-no-note');
  await line(NEXT).getByRole('button').tap();
  is('no note of its own: the next note opens', near(await underHeader(id(READ_SHARH, 3, 2))), true);
  // The reader's own scroll there saves the sharḥ's place, and Back still returns.
  await page.mouse.wheel(0, 500);
  await page.waitForFunction(() => !location.hash.includes('%3A'));
  is('  scrolled there: its place is saved', (await positions()).includes(`shamela-${READ_SHARH}`), true);
  is('  and Back to matn is still there', await backToMatn.count(), 1);
  await page.goBack();
  is('  and Back returns to the paragraph all the same', near(await underHeader(matnBlock(NEXT))), true);

  // The address still named the paragraph the matn was opened at, another one.
  await page.mouse.wheel(0, 500);
  is('  scrolled after that: no block is left in the address', await page.waitForFunction(() => !location.hash.includes('%3A')).then(() => true, () => false), true);

  // Translated again, a note opened and Back while the new one is still out:
  // first a quick translation, then a card shown in its place.
  const again = (n) => translation(n).getByRole('button', { name: 'Retranslate' });
  for (const kind of ['a translation', 'a card']) {
    if (kind === 'a card') {
      const row = (await idb(page, 'all', 'quickTranslations')).find((entry) => entry.startBlockId === matnBlock(TWO));
      await idb(page, 'put', 'cards', [{ ...row, id: 'card_kept_for_this_check' }]);
      await idb(page, 'delete', 'quickTranslations', row.id);
      await page.goto(`${base}#/`);
      await page.reload();
    }
    await openAt(TWO);
    await tap(TWO);
    await translation(TWO).getByText(kind === 'a card' ? 'Your card' : 'English number').first().waitFor();
    await line(TWO).getByRole('button').first().tap();
    await page.waitForTimeout(700);
    const sent = asked.length;
    const answer = hold();
    await again(TWO).tap();
    await translation(TWO).getByText('Retranslating…').waitFor();
    await line(TWO).locator('[data-sharh-note]').nth(1).tap();
    await block(note).waitFor();
    await backToMatn.tap();
    await translation(TWO).getByText('Retranslating…').waitFor();
    is(`${kind} asked for again, then a note and Back: the old one is shown`, await translation(TWO).getByText('English number').count(), 1);
    answer();
    await translation(TWO).getByText(`English number ${sent + 1}`).waitFor();
    is('  then the new one, for one request', asked.length, sent + 1);
    is('  and one row is stored', (await idb(page, 'all', 'quickTranslations')).filter((entry) => entry.startBlockId === matnBlock(TWO)).length, 1);
  }

  await page.goto(`${base}#/`);
  await page.goto(`${base}#/read/shamela-${READ_SHARH}`);
  await block(id(READ_SHARH, 3, 2)).waitFor();
  is('the sharḥ opened from the Library: no Back to matn', await backToMatn.count(), 0);

  await openAt(ABSENT);
  await tap(ABSENT);
  await line(ABSENT).getByText('Not found in the sharh').waitFor();
  await tap(UNSURE);
  await line(UNSURE).getByText('Not sure', { exact: true }).waitFor();
  is('an unsure note: its one preview says so', await line(UNSURE).locator('[data-sharh-note]').count(), 1);
  await shot('15-not-sure');

  // Settled where it stands (PR 7): the question, then "None of these", Undo, another paragraph, and back.
  const noteId = id(READ_SHARH, 4, 2);
  const answers = async () => (await idb(page, 'all', 'matnSharhLinks'))[0].choices.map((choice) => [choice.noteBlockId, choice.answer.kind]);
  const settle = page.locator('[data-note-places]');
  const offered = settle.locator('button[aria-pressed]');
  await line(UNSURE).getByRole('button', { name: 'Choose its place' }).tap();
  await settle.waitFor();
  is('the question: the note, three places and "None of these"', [
    await settle.getByText('توضيح لا يعرف موضعه').count(), await offered.count(), await settle.locator('[aria-pressed=true]').count(),
  ], [1, 4, 0]);
  await settle.scrollIntoViewIfNeeded();
  await shot('17-choose-place');
  await offered.nth(3).tap();
  const gone = page.locator('[data-note-gone]');
  await gone.getByText('Note set aside').waitFor();
  is('"None of these": gone from the paragraph, and stored', [await line(UNSURE).locator('[data-sharh-note]').count(), await answers()], [0, [[noteId, 'none']]]);
  await page.waitForTimeout(700);
  is('  said on the screen, with Undo', await gone.evaluate((element) => {
    const { top, bottom } = element.getBoundingClientRect();
    return top >= document.querySelector('header').getBoundingClientRect().bottom && bottom <= innerHeight;
  }), true);
  await shot('18-set-aside');
  await gone.getByRole('button', { name: 'Undo' }).tap();
  await line(UNSURE).getByText('Not sure', { exact: true }).waitFor();
  is('  Undo: not sure again, kept as an answer taken back', [await gone.count(), await answers()], [0, [[noteId, 'open']]]);
  await line(UNSURE).getByRole('button', { name: 'Choose its place' }).tap();
  await offered.nth(1).tap();
  await gone.getByText('Note moved to another paragraph').waitFor();
  is('another paragraph’s place: moved there', [await line(UNSURE).locator('[data-sharh-note]').count(), await answers()], [0, [[noteId, 'place']]]);
  await gone.getByRole('button', { name: 'Undo' }).tap();
  await line(UNSURE).getByRole('button', { name: 'Choose its place' }).tap();
  await offered.first().tap();
  await line(UNSURE).getByText('Placed by you').waitFor();
  is('its own paragraph: it stays, no longer "Not sure"', [
    await gone.count(), await line(UNSURE).locator('[data-sharh-note]').count(), await line(UNSURE).getByText('Not sure', { exact: true }).count(), await settle.count(),
  ], [0, 1, 0, 0]);
  await page.reload();
  await block(matnBlock(UNSURE)).waitFor();
  await page.waitForTimeout(700);
  await tap(UNSURE);
  await line(UNSURE).getByText('Placed by you').waitFor();
  is('  and after a reload', await answers(), [[noteId, 'place']]);
  await line(UNSURE).getByRole('button', { name: 'change' }).tap();
  is('changed later: the choice is marked, and can be taken back', [
    await offered.first().getAttribute('aria-pressed'), await settle.getByRole('button', { name: 'Take my choice back' }).count(),
  ], ['true', 1]);

  // The same on the Library's Sharh page.
  // Undo over a choice that had lapsed puts it back whole, so that it can stand again.
  const [placedRow] = await idb(page, 'all', 'matnSharhLinks');
  const lapsed = { ...placedRow.choices[0], stands: false };
  await idb(page, 'put', 'matnSharhLinks', [{ ...placedRow, choices: [lapsed] }]);
  await page.reload();
  await block(matnBlock(UNSURE)).waitFor();
  await page.waitForTimeout(700);
  await tap(UNSURE);
  await line(UNSURE).getByRole('button', { name: 'Choose its place' }).tap();
  await offered.nth(3).tap();
  await gone.getByRole('button', { name: 'Undo' }).tap();
  await line(UNSURE).getByText('Not sure', { exact: true }).waitFor();
  const [undone] = (await idb(page, 'all', 'matnSharhLinks'))[0].choices;
  is('Undo over a lapsed choice: it is back, still lapsed', { ...undone, chosenAt: 0 }, { ...lapsed, chosenAt: 0 });
  await idb(page, 'put', 'matnSharhLinks', [placedRow]);

  await page.goto(`${base}#/sharh/shamela-${READ_MATN}`);
  await page.getByText('24 of 24 notes matched').waitFor();
  const settled = page.getByRole('button', { name: '1 note settled by you' });
  is('the Sharh page: matched, one settled, none not sure', [await settled.count(), await page.getByText('not sure: choose').count()], [1, 0]);
  await settled.tap();
  await page.locator(`[data-settle="${noteId}"] > button`).tap();
  await offered.nth(3).tap();
  await page.getByText('23 of 24 notes matched').waitFor();
  is('  "None of these": still listed there, so it can be changed', [await settled.count(), await answers()], [1, [[noteId, 'none']]]);
  await page.locator(`[data-settle="${noteId}"] > button`).tap();
  await shot('19-page-settled');
  await settle.getByRole('button', { name: 'Take my choice back' }).tap();
  await page.getByRole('button', { name: '1 note not sure: choose the place' }).tap();
  await page.locator(`[data-settle="${noteId}"] > button`).tap();
  await settle.waitFor();
  await shot('20-page-not-sure');
  is('  taken back: under "not sure" again', await answers(), [[noteId, 'open']]);

  // What a tap shows: both, the translation or the sharḥ alone.
  const reading = page.getByRole('button', { name: 'Reading', exact: true });
  const menu = page.getByRole('menu', { name: 'A tap shows' });
  const choose = async (label) => {
    await reading.tap();
    await menu.getByRole('menuitemradio').filter({ has: page.getByText(label, { exact: true }) }).tap();
    await menu.waitFor({ state: 'detached' });
  };
  const shown = async (n) => [await translation(n).count(), await line(n).count()];
  const ALONE = LATER + 2;
  await openAt(ALONE);
  const headerHeight = () => page.evaluate(() => document.querySelector('header').offsetHeight);
  const height = await headerHeight();
  await reading.tap();
  await menu.waitFor();
  is('Reading tapped again: what a tap shows, Both until changed', await menu.locator('[aria-checked=true]').getByText('Both', { exact: true }).count(), 1);
  await shot('21-tap-shows');
  const unasked = asked.length;
  await tap(ALONE);
  await menu.waitFor({ state: 'detached' });
  await page.waitForTimeout(500);
  is('  a tap beside the menu only closes it', [await shown(ALONE), asked.length], [[0, 0], unasked]);
  await choose('Sharh');
  is('Sharh chosen: the header is no taller', await headerHeight(), height);
  await tap(ALONE);
  await line(ALONE).locator('[data-sharh-note]').waitFor();
  await page.waitForTimeout(700);
  is('  a tap shows the notes alone, and nothing is asked for, ahead or here', [await shown(ALONE), asked.length], [[0, 1], unasked]);
  await shot('22-sharh-alone');
  await line(ALONE).locator('[data-sharh-note]').tap();
  await backToMatn.tap();
  await line(ALONE).locator('[data-sharh-note]').waitFor();
  await page.waitForTimeout(700);
  is('  a note opened and Back: the same', [await shown(ALONE), asked.length], [[0, 1], unasked]);
  await page.reload();
  await block(matnBlock(ALONE)).waitFor();
  // At once, while the link is still being looked for.
  await tap(ALONE);
  await line(ALONE).locator('[data-sharh-note]').waitFor();
  await page.waitForTimeout(500);
  is('  and after a reload', [await shown(ALONE), asked.length], [[0, 1], unasked]);
  await choose('Translation');
  await page.waitForTimeout(500);
  is('Translation chosen: the notes go, and still nothing is asked for', [await shown(ALONE), asked.length], [[0, 0], unasked]);
  await tap(ALONE);
  await translation(ALONE).getByText('English number').waitFor();
  is('  the paragraph tapped is translated, with no notes', await shown(ALONE), [1, 0]);
  await shot('23-translation-alone');
  await choose('Sharh');
  is('Sharh again: its translation is put away', await shown(ALONE), [0, 1]);
  await choose('Both');
  is('Both: the two are there', await shown(ALONE), [1, 1]);
  is('  and Both is written as no entry', await page.evaluate(() => Object.keys(localStorage).filter((key) => key.includes('tap-shows'))), []);

  // Left while the translation was on its way.
  await openAt(LATER + 5);
  await page.waitForTimeout(500);
  release = hold();
  const sent = asked.length;
  await tap(LATER + 5);
  await line(LATER + 5).locator('[data-sharh-note]').tap();
  await block(id(READ_SHARH, 10, 2)).waitFor();
  await page.goBack();
  await translation(LATER + 5).getByText('Translating…').waitFor();
  is('Back while the translation is on its way: awaited, not asked for again', asked.length - sent, 1);
  release();
  await translation(LATER + 5).getByText('English number').waitFor();

  // Machine vowelling on, and discarded: Back must not pay for it again.
  await openAt(LATER + 8);
  await idb(page, 'put', 'settings', [{
    ...(await idb(page, 'all', 'settings'))[0], key: 'app', experimentalFeatures: true, machineVowelling: true, showVowelling: true, translateAhead: 0,
  }]);
  await page.reload();
  await block(matnBlock(LATER + 8)).waitFor();
  await page.waitForTimeout(700);
  await tap(LATER + 8);
  await translation(LATER + 8).getByText('Machine vowelling discarded').waitFor();
  const vowelled = asked.length;
  await line(LATER + 8).locator('[data-sharh-note]').tap();
  await block(id(READ_SHARH, 13, 2)).waitFor();
  await page.goBack();
  await translation(LATER + 8).getByText('English number').waitFor();
  await page.waitForTimeout(700);
  is('Back asks for no vowelling either', asked.length, vowelled);

  // A heading, then no key and no network, then Study.
  await openAt(1);
  await tap(0);
  await translation(0).getByText('English number').waitFor();
  is('a heading: nothing of the sharḥ', await line(0).count(), 0);
  await tap(0);
  await translation(0).waitFor({ state: 'detached' });
  await choose('Sharh');
  await tap(0);
  await page.getByText('The sharh has no notes on this.').waitFor();
  is('  with the sharḥ alone: said, and it does not open', await shown(0), [0, 0]);
  // Opened for the sharḥ, then the choice changed: a tap translates, where it would have closed.
  await openAt(LATER + 17);
  await tap(LATER + 17);
  await line(LATER + 17).waitFor();
  await choose('Both');
  await page.waitForTimeout(500);
  is('opened for the sharḥ, then Both: no translation until a tap', await shown(LATER + 17), [0, 1]);
  await tap(LATER + 17);
  await translation(LATER + 17).getByText('English number').waitFor();
  is('  which translates it, and leaves it open', await shown(LATER + 17), [1, 1]);
  // A heading open with its translation shows nothing once that is put away.
  await openAt(1);
  await tap(0);
  await translation(0).waitFor();
  await choose('Sharh');
  await choose('Translation');
  await tap(0);
  await translation(0).waitFor({ state: 'detached' });
  await choose('Both');
  await page.evaluate(() => localStorage.removeItem('shamela-reader.gemini-api-key'));
  await openAt(LATER + 15);
  await page.waitForTimeout(500);
  const unkeyed = asked.length;
  await context.setOffline(true);
  await tap(LATER + 15);
  await line(LATER + 15).locator('[data-sharh-note]').waitFor();
  await shot('16-no-key');
  is('no key, no network: the preview is there, and nothing was asked for', [await translation(LATER + 15).count(), asked.length], [0, unkeyed]);
  await line(LATER + 15).locator('[data-sharh-note]').tap();
  is('  and it opens', near(await underHeader(id(READ_SHARH, 20, 2))), true);
  // With no service worker here, the matcher's file needs the server again; runOffline has one.
  await context.setOffline(false);
  await page.goBack();
  await line(LATER + 15).locator('[data-sharh-note]').waitFor();
  is('  and Back, with the line still open', near(await underHeader(matnBlock(LATER + 15))), true);
  is('nothing is wider than the screen', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.getByRole('button', { name: 'Study', exact: true }).tap();
  is('Study: no line', await page.locator('[data-matn-sharh]').count(), 0);
  await context.close();
}

/** The installed app with no network from its start: the service worker holds the matcher's file too. */
async function runOffline(browser, base) {
  const context = await browser.newContext({ viewport: { width: 960, height: 600 }, hasTouch: true, isMobile: true, locale: 'en-US' });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  await page.goto(base);
  await page.evaluate((matn) => {
    localStorage.setItem('shamela-reader.onboarded', '1');
    localStorage.setItem('shamela-reader.catalogOffered', '1');
    localStorage.setItem(`shamela-reader.reading-mode.shamela-${matn}`, 'reading');
  }, READ_MATN);
  await page.reload();
  await page.getByText('No books yet').waitFor();
  const seeds = READ_BOOKS.map(rowsOf);
  for (const store of ['books', 'pages', 'blocks']) await idb(page, 'put', store, seeds.flatMap((seed) => seed[store]));
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await context.setOffline(true);
  await page.goto(`${base}#/sharh/shamela-${READ_MATN}`);
  await page.reload();
  await page.locator('button').filter({ has: page.getByText('شرح واحة الزيتون', { exact: true }) }).tap();
  await page.getByText('23 of 24 notes matched').waitFor();
  const paragraph = `shamela-${READ_MATN}:p1:${LATER}`;
  await page.goto(`${base}#/read/shamela-${READ_MATN}/${encodeURIComponent(paragraph)}`);
  await page.reload();
  await page.locator(`p[data-block-id="${paragraph}"]`).tap();
  const note = page.locator(`[data-matn-sharh="${paragraph}"] [data-sharh-note]`);
  await note.tap();
  await page.locator(`p[data-block-id="shamela-${READ_SHARH}:p5:2"]`).waitFor();
  await page.goBack();
  await note.waitFor();
  check('offline', 'linked, opened and returned with no network at all', await note.count(), 1);
  await context.close();
}

const own = process.env.VERIFY_URL
  ? null
  : await preview({ preview: { port: 4179, strictPort: false }, logLevel: 'warn' });
const base = process.env.VERIFY_URL ?? own.resolvedUrls.local[0];
const browser = await chromium.launch();
try {
  const profiles = [['960x600', { width: 960, height: 600 }], ['600x960', { width: 600, height: 960 }]]
    .flatMap(([size, viewport]) => ['light', 'dark'].map((theme) => [`${size}-${theme}`, viewport, theme]));
  // One after the other in a profile: eight pages at once would slow each other down.
  const offline = runOffline(browser, base).catch((error) => check('offline', 'ran to its end', error.message, null));
  await Promise.all(profiles.map(async ([name, viewport, theme]) => {
    for (const run of [runProfile, runReader]) {
      try {
        await run(browser, base, name, viewport, theme);
      } catch (error) {
        check(name, `${run.name} ran to its end`, error.message, null);
      }
    }
  }));
  await offline;
} finally {
  await browser.close();
  await own?.close();
}

console.log(`\nScreenshots in ${OUT}`);
console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'} — ${checks - failures}/${checks} checks passed\n`);
process.exit(failures === 0 ? 0 : 1);
