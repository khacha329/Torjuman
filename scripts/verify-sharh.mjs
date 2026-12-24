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

const own = process.env.VERIFY_URL
  ? null
  : await preview({ preview: { port: 4179, strictPort: false }, logLevel: 'warn' });
const base = process.env.VERIFY_URL ?? own.resolvedUrls.local[0];
const browser = await chromium.launch();
try {
  const profiles = [['960x600', { width: 960, height: 600 }], ['600x960', { width: 600, height: 960 }]]
    .flatMap(([size, viewport]) => ['light', 'dark'].map((theme) => [`${size}-${theme}`, viewport, theme]));
  await Promise.all(profiles.map(async ([name, viewport, theme]) => {
    try {
      await runProfile(browser, base, name, viewport, theme);
    } catch (error) {
      check(name, 'ran to its end', error.message, null);
    }
  }));
} finally {
  await browser.close();
  await own?.close();
}

console.log(`\nScreenshots in ${OUT}`);
console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'} — ${checks - failures}/${checks} checks passed\n`);
process.exit(failures === 0 ? 0 : 1);
