// The madhhab names in the reader and their switch in the Library menu
// (docs/plans/madhhab-colours.md), checked in a real browser at the tablet's
// two sizes, light and dark.
//
//   npm run verify:madhhab-reader
//   VERIFY_URL=http://localhost:4173/ node scripts/verify-madhhab-reader.mjs   (against a running build)
//
// What it drives, on an invented book written straight into IndexedDB under
// the tested book's number, as turath's copy:
//   - the switch: off at first, on with a tap, remembered; greyed out with its
//     reason on another book and on a copy from Shamela, where a tap does
//     nothing;
//   - the reader before the switch: no name marked. After: every name in a
//     heading, main text and footnotes, vowels in it; light colours the word,
//     dark underlines it and leaves its colour; no text changed and no
//     paragraph's height moved;
//   - over a read mark both lines are drawn; over a skip mark; in a search
//     hit; not inside a verse;
//   - a selection that starts inside one name and ends inside another holds
//     those letters, and marks the words it touches (useMarks widens every mark
//     to whole words);
//   - a tap on a name: nothing in Study, the paragraph's translation in
//     Reading mode, as on any other word;
//   - the switch left on, then the book's row changed to Shamela's: plain.
//
// The rule itself is `npm run verify:madhhab`. Screenshots go to
// .verify/madhhab-reader/<profile>/ (gitignored). Every sentence is invented,
// so they may be published with a PR.
//
// Not seen here: the underline at reading size on the tablet's own screen, and
// Android's selection handles.

import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { preview } from 'vite';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, '.verify/madhhab-reader');
const T0 = 1_772_000_000_000;

const TESTED = 9849;
const OTHER = 882001;
const BOOK = `shamela-${TESTED}`;
const KEY = `shamela-reader.madhhab-names.${BOOK}`;
const MODE = `shamela-reader.reading-mode.${BOOK}`;

const FILLER = 'هذه جملة مخترعة عن ترتيب الأكواب على الرف، تطيل الصفحة ولا تسمي أحدا، ثم تذكر أن الكوب النظيف يوضع مقلوبا حتى يجف.';
// [type, text]. Paragraph `n` is block `n`; the four named below are looked up by number.
const READ = 3;
const SKIP = 4;
const HIT = 5;
const VERSE = 6;
const PLAIN = 7;
const PARAGRAPHS = [
  ['chapter_title', 'ترتيب الأكواب عند المالكية'],
  ['body', 'ترتيب الأكواب على الرف فيه تفصيل: فاتفق الحنفية، والشافعية على أن الكوب يوضع مقلوبا، وقال المالكية والحنابلة: يوضع حيث شاء صاحبه، خلافا للمالكية في الكوب الصغير (١) .'],
  ['footnote', '(١) الْحَنَفِيَّةُ - قالوا: يوضع الكوب على اليمين. وأما وَالشَّافِعِيَّةُ فلهم في الكوب الكبير قولان، ومثلهم الحنابلة. أما مالك وأبو حنيفة والشافعي فأشخاص، فلا تلون أسماؤهم.'],
  ['footnote', 'هذه فقرة مقروءة: يوضع الكوب عند المالكية قريبا من الماء، وعند الحنفية بعيدا عنه، ثم يجفف.'],
  ['footnote', 'هذه فقرة متروكة: يوضع الكوب عند الشافعية في الخزانة، وعند الحنابلة على الطاولة، ثم يغطى.'],
  ['footnote', 'كلمة البحث هنا: ملعقة الحنابلة توضع بجوار الكوب، ولا تترك فيه.'],
  // Not a verse, and it says so: a made-up line in the place and styling of one.
  ['body', 'مكان آية للتجربة: (هنا موضع الآية وفيه كلمة الحنفية) ثم قال الحنفية كلاما بعدها.'],
  ['body', FILLER],
  ...Array.from({ length: 30 }, () => ['body', FILLER]),
];
const verseText = PARAGRAPHS[VERSE][1];
const VERSE_SPAN = { start: verseText.indexOf('('), end: verseText.indexOf(')') + 1, kind: 'quran' };
/** The text as search reads it (lib/arabic.ts, `normalize`), for the letters these sentences use. */
const folded = (text) => text.replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي');
const idOf = (n) => `${BOOK}:p1:${n}`;

const bookRow = (shamelaId, title, source) => ({
  id: `shamela-${shamelaId}`, shamelaId, title, author: 'مؤلف تجريبي', publisher: '', edition: '', volumeCount: 1, category: '',
  structureProfile: 'generic', importedAt: T0 - shamelaId, importStatus: 'complete', totalPages: 1, fetchedPages: 1, volumeStarts: [1],
  hadithCollection: null, role: 'reading', source,
});
const ROWS = {
  books: [bookRow(TESTED, 'كتاب الأكواب المخترع', 'turath'), bookRow(OTHER, 'كتاب الملاعق المخترع', 'turath')],
  pages: [{ id: `${BOOK}:p1`, bookId: BOOK, pageIndex: 1, volume: 1, printPage: 1, rawHtml: '', fetchedAt: T0 }],
  blocks: PARAGRAPHS.map(([type, text], n) => ({
    id: idOf(n), bookId: BOOK, pageId: `${BOOK}:p1`, order: n, type, text, normalized: folded(text), contentHash: `invented-${n}`,
    hadithNumber: null, tocNodeId: null, spans: n === VERSE ? [VERSE_SPAN] : [], anchor: null,
  })),
  marks: [[READ, 'read'], [SKIP, 'skip']].map(([n, kind]) => ({
    id: `mark-${kind}`, bookId: BOOK, startBlockId: idOf(n), startOffset: 0, endBlockId: idOf(n), endOffset: PARAGRAPHS[n][1].length,
    kind, scope: 'block', note: null, createdAt: T0, collapsed: false,
  })),
};

/** The names each of the first paragraphs should show. */
const NAMES = [
  ['المالكية maliki'],
  ['الحنفية hanafi', 'والشافعية shafii', 'المالكية maliki', 'والحنابلة hanbali', 'للمالكية maliki'],
  ['الْحَنَفِيَّةُ hanafi', 'وَالشَّافِعِيَّةُ shafii', 'الحنابلة hanbali'],
  ['المالكية maliki', 'الحنفية hanafi'],
  ['الشافعية shafii', 'الحنابلة hanbali'],
  ['الحنابلة hanbali'],
  ['الحنفية hanafi'],
  [],
];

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

/** Raw IndexedDB in the page: put rows, or read a store. */
const idb = (page, op, store, arg) =>
  page.evaluate(async ({ op, store, arg }) => {
    const db = await new Promise((ok, fail) => {
      const request = indexedDB.open('shamela-reader');
      request.onsuccess = () => ok(request.result);
      request.onerror = () => fail(request.error);
    });
    try {
      const tx = db.transaction(store, op === 'all' ? 'readonly' : 'readwrite');
      const all = op === 'all' ? tx.objectStore(store).getAll() : null;
      if (op === 'put') for (const row of arg) tx.objectStore(store).put(row);
      await new Promise((ok, fail) => {
        tx.oncomplete = ok;
        tx.onerror = () => fail(tx.error);
      });
      return all?.result;
    } finally {
      db.close();
    }
  }, { op, store, arg });

/** What the first paragraphs show: their text, height, and names with how each is drawn. */
const drawn = (page) =>
  page.evaluate((ids) => ids.map((id) => {
    const p = document.querySelector(`p[data-block-id="${id}"]`);
    // Consecutive pieces of one name are one name.
    const names = [...p.querySelectorAll('.madhhab-name')].map((element) => {
      const style = getComputedStyle(element);
      return {
        word: `${element.textContent} ${/madhhab-name-(\w+)/.exec(element.className)[1]}`,
        coloured: style.color !== getComputedStyle(element.parentElement).color,
        colour: style.color, line: style.textDecorationLine, lineColour: style.textDecorationColor,
        outer: element.parentElement === p ? 'none' : getComputedStyle(element.parentElement).textDecorationLine,
        outerOffset: element.parentElement === p ? '' : getComputedStyle(element.parentElement).textUnderlineOffset,
        offset: style.textUnderlineOffset,
      };
    });
    // Laid out, not estimated: off screen a paragraph has its estimate's height.
    p.style.contentVisibility = 'visible';
    const { height } = p.getBoundingClientRect();
    p.style.contentVisibility = 'auto';
    return { text: p.textContent, height, names };
  }), PARAGRAPHS.slice(0, 8).map((_, n) => idOf(n)));

const LIGHT = { maliki: 'rgb(116, 102, 0)', hanafi: 'rgb(40, 117, 44)', hanbali: 'rgb(179, 38, 30)', shafii: 'rgb(31, 95, 191)' };
const DARK = { maliki: 'rgb(232, 212, 77)', hanafi: 'rgb(124, 207, 132)', hanbali: 'rgb(240, 128, 121)', shafii: 'rgb(134, 174, 240)' };

async function run(browser, base, name, viewport, theme) {
  const dir = join(OUT, name);
  mkdirSync(dir, { recursive: true });
  const context = await browser.newContext({
    viewport, colorScheme: theme, hasTouch: true, isMobile: true, deviceScaleFactor: 2, serviceWorkers: 'block', locale: 'en-US',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const is = (label, actual, expected) => check(name, label, actual, expected);
  page.on('pageerror', (error) => is('no error on the page', error.message, null));
  // Nothing leaves the machine.
  await page.route((url) => !url.href.startsWith(base), (route) => route.abort());
  const shot = (file) => page.screenshot({ path: join(dir, `${file}.png`) });
  const menuOf = async (shamelaId) => {
    await page.goto(`${base}#/`);
    await page.locator(`[data-book-card="${shamelaId}"]`).getByRole('button', { name: 'More' }).tap();
    const toggle = page.getByRole('switch', { name: 'Colour madhhab names' });
    await toggle.scrollIntoViewIfNeeded();
    return toggle;
  };
  const block = (n) => page.locator(`p[data-block-id="${idOf(n)}"]`);
  const open = async () => {
    await page.goto(`${base}#/`);
    await page.locator(`[data-book-card="${TESTED}"]`).waitFor();
    await page.goto(`${base}#/read/${BOOK}`);
    await block(1).waitFor();
    // Asked for by name: `fonts.ready` alone can resolve before the reader's
    // font is requested, and the lines then break as another font's.
    await page.evaluate(async (text) => {
      const { fontFamily } = getComputedStyle(document.querySelector('p[data-block-id]'));
      await Promise.all(['400', '700'].map((weight) => document.fonts.load(`${weight} 20px ${fontFamily}`, text)));
      await document.fonts.ready;
    }, PARAGRAPHS[1][1]);
    await page.waitForTimeout(500);
  };

  await page.goto(base);
  await page.evaluate(() => {
    localStorage.setItem('shamela-reader.onboarded', '1');
    localStorage.setItem('shamela-reader.catalogOffered', '1');
    localStorage.setItem('shamela-reader.gemini-api-key', 'not-a-real-key');
  });
  await page.reload();
  await page.getByText('No books yet').waitFor();
  for (const [store, rows] of Object.entries(ROWS)) await idb(page, 'put', store, rows);
  await page.reload();

  // Off.
  await open();
  const before = await drawn(page);
  is('the switch off: no name is marked', before.flatMap((row) => row.names), []);
  is('  the text is the book’s', before.map((row) => row.text), PARAGRAPHS.slice(0, 8).map(([, text]) => text));

  // The switch.
  const other = await menuOf(OTHER);
  is('another book: greyed out, with the reason', [await other.isDisabled(), await other.getAttribute('aria-checked'), await page.getByText('So far only for al-Fiqh').count()], [true, 'false', 1]);
  await shot('menu-other-book');
  await page.reload();
  let toggle = await menuOf(TESTED);
  is('the tested book: offered, and off', [await toggle.isDisabled(), await toggle.getAttribute('aria-checked')], [false, 'false']);
  await toggle.tap();
  is('  on with a tap, the menu still open', [await toggle.getAttribute('aria-checked'), await page.evaluate((key) => localStorage.getItem(key), KEY)], ['true', 'on']);
  await shot('menu-on');
  await page.reload();
  toggle = await menuOf(TESTED);
  is('  and still on after a reload', await toggle.getAttribute('aria-checked'), 'true');
  await page.reload();

  // On.
  await open();
  await page.locator('.madhhab-name').first().waitFor();
  const after = await drawn(page);
  is('every name, in headings, main text and footnotes, and none in the verse', after.map((row) => row.names.map(({ word }) => word)), NAMES);
  is('  no letter of the text changed', after.map((row) => row.text), before.map((row) => row.text));
  is('  no paragraph’s height moved', after.map((row) => row.height), before.map((row) => row.height));
  const names = after.flatMap((row) => row.names);
  const school = ({ word }) => word.split(' ').at(-1);
  if (theme === 'light') {
    is('light: the word in its school’s colour, no line', names.every((one) => one.colour === LIGHT[school(one)] && one.line === 'none'), true);
  } else {
    is('dark: the word’s colour as it was, a line in its school’s', names.every((one) => !one.coloured && one.line === 'underline' && one.lineColour === DARK[school(one)]), true);
  }
  is('in a read mark: the mark’s own line is still there', after[READ].names.map((one) => one.outer), ['underline', 'underline']);
  if (theme === 'dark') is('  and the name’s is nearer the word', after[READ].names.every((one) => parseFloat(one.offset) < parseFloat(one.outerOffset)), true);
  is('in a skip mark: the highlight is still there', await block(SKIP).locator('.mark-skip .madhhab-name').count(), 2);
  await shot('reader');

  // A selection from inside one name to inside another, made a read mark.
  const text = PARAGRAPHS[1][1];
  const from = text.indexOf('والشافعية') + 4;
  const to = text.indexOf('والحنابلة') + 5;
  await page.evaluate(({ id, from, to }) => {
    const element = document.querySelector(`p[data-block-id="${id}"]`);
    const at = (offset) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      let seen = 0;
      while (walker.nextNode()) {
        const length = walker.currentNode.data.length;
        if (offset <= seen + length) return [walker.currentNode, offset - seen];
        seen += length;
      }
      throw new Error('past the end');
    };
    getSelection().setBaseAndExtent(...at(from), ...at(to));
  }, { id: idOf(1), from, to });
  const rail = page.getByRole('toolbar', { name: 'Actions for the selected text' });
  await rail.waitFor();
  is('a selection from inside one name to inside another holds just those letters', await page.evaluate(() => getSelection().toString()), text.slice(from, to));
  await shot('selection');
  await rail.getByRole('button', { name: 'Mark to be read out in the session' }).tap();
  await page.waitForFunction((id) => document.querySelector(`p[data-block-id="${id}"] .mark-read`), idOf(1));
  const made = (await idb(page, 'all', 'marks')).filter((mark) => !mark.id.startsWith('mark-'));
  is('  marked, it is the words it touches', made.map((mark) => text.slice(mark.startOffset, mark.endOffset)), ['والشافعية على أن الكوب يوضع مقلوبا، وقال المالكية والحنابلة:']);
  is('  and the names under it are whole, the text unchanged', [(await drawn(page))[1].names.map(({ word }) => word), await block(1).textContent()], [NAMES[1], text]);
  await page.evaluate(() => getSelection().removeAllRanges());
  await shot('marks');

  // A search hit over a name.
  await page.getByRole('button', { name: 'Search', exact: true }).tap();
  await page.getByPlaceholder('بحث في هذا الكتاب…').fill('ملعقة الحنابلة');
  await page.locator('button').filter({ hasText: 'كلمة البحث هنا' }).first().tap();
  const hit = block(HIT).locator('mark');
  await hit.first().waitFor();
  const hitName = block(HIT).locator('.madhhab-name mark');
  is('in a search hit: the hit’s text colour, over the name', [
    await hitName.textContent(), await hitName.evaluate((element) => getComputedStyle(element).color === getComputedStyle(document.body).color),
  ], ['الحنابلة', true]);
  await page.waitForTimeout(1500);
  await shot('search-hit');

  // Taps.
  await open();
  const nameIn = (n) => block(n).locator('.madhhab-name').last();
  await nameIn(HIT).tap();
  await page.waitForTimeout(700);
  is('Study: a tap on a name opens nothing', [await page.locator('[role="dialog"]').count(), await page.locator('[data-quick-translation]').count()], [0, 0]);
  await page.evaluate((key) => localStorage.setItem(key, 'reading'), MODE);
  await page.reload();
  await block(HIT).locator('.madhhab-name').last().waitFor();
  await page.waitForTimeout(500);
  await nameIn(HIT).tap();
  await page.locator(`[data-quick-translation="${idOf(HIT)}"]`).waitFor();
  is('Reading: it is a tap on the paragraph', [await page.locator('[data-quick-translation]').count(), await page.locator('[role="dialog"]').count()], [1, 0]);
  is('nothing is wider than the screen', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

  // The same book from Shamela, the switch left on.
  await idb(page, 'put', 'books', [bookRow(TESTED, 'كتاب الأكواب المخترع', 'shamela')]);
  await page.reload();
  await open();
  is('a copy from Shamela, the switch left on: plain', await page.locator('.madhhab-name').count(), 0);
  toggle = await menuOf(TESTED);
  is('  greyed out, off, with the reason', [await toggle.isDisabled(), await toggle.getAttribute('aria-checked'), await page.getByText('Only for the copy imported from turath.io').count()], [true, 'false', 1]);
  await shot('menu-from-shamela');
  await context.close();
}

const own = process.env.VERIFY_URL
  ? null
  : await preview({ preview: { port: 4181, strictPort: false }, logLevel: 'warn' });
const base = process.env.VERIFY_URL ?? own.resolvedUrls.local[0];
const browser = await chromium.launch();
try {
  await Promise.all([['960x600', { width: 960, height: 600 }], ['600x960', { width: 600, height: 960 }]]
    .flatMap(([size, viewport]) => ['light', 'dark'].map((theme) =>
      run(browser, base, `${size}-${theme}`, viewport, theme).catch((error) => check(`${size}-${theme}`, 'ran to its end', error.message, null)))));
} finally {
  await browser.close();
  await own?.close();
}

console.log(`\nScreenshots in ${OUT}`);
console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'} — ${checks - failures}/${checks} checks passed\n`);
process.exit(failures === 0 ? 0 : 1);
