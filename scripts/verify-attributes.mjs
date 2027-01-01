// The attributes file in Settings, and the verse sheet's Attributes tab
// (docs/plans/attributes.md, PR 2), in a real browser at the tablet's two
// sizes, light and dark.
//
//   npm run verify:attributes
//   VERIFY_URL=http://localhost:4173/ node scripts/verify-attributes.mjs   (against a running build)
//
// What it drives, with the network off: a wrong file refused; the preview, then
// the import; a verse tapped in Study, with its tab; a quotation of another part
// of the same verse, with no tab; the same tab from Reading mode; a ḥadīth
// with the proving words, and one without; Remove, after which nothing is left.
//
// The book and every card are invented, and the verses are the bundled
// muṣḥaf's, so the screenshots in .verify/attributes/ may be published with a
// PR. Not seen here: a finger on the glass, and the real file.

import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { preview } from 'vite';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, '.verify/attributes');
const NUMBER = 884001;
const BOOK = `shamela-${NUMBER}`;
const FILLER = 'هذه جملة مخترعة عن ترتيب الأدوات في المخزن، تطيل الصفحة ولا تقول شيئا.';

const mushaf = JSON.parse(readFileSync(join(ROOT, 'public/quran/uthmani.json'), 'utf8'));
const ayah = (surah, number) => mushaf.ayat[mushaf.counts.slice(0, surah - 1).reduce((sum, count) => sum + count, 0) + number - 1];
/** Words of 2:255, which has no sign standing apart in the parts used here. */
const words = (from, to) => ayah(2, 255).split(' ').slice(from, to + 1).join(' ');
const PARAGRAPHS = [
  FILLER,
  `قال المؤلف المخترع: ﴿${words(0, 9)}﴾ ثم انتهى كلامه.`,
  `وقال في موضع آخر: ﴿${words(30, 37)}﴾ ثم انتهى كلامه.`,
  FILLER,
  'حديث مخترع للتجربة: كتب الكاتب المخترع سبع كلمات هنا ثم سكت.',
  'حديث مخترع آخر: كتب الكاتب رسالة قصيرة ثم سكت.',
];
const BOTH = 1;
const NEITHER = 2;
const PROVES = 4;
const PROVES_NOT = 5;
const idOf = (n) => `${BOOK}:p1:${n}`;
const ROWS = {
  books: [{
    id: BOOK, shamelaId: NUMBER, title: 'كتاب المخزن المخترع', author: 'مؤلف تجريبي', publisher: '', edition: '', volumeCount: 1, category: '',
    structureProfile: 'generic', importedAt: 1, importStatus: 'complete', totalPages: 1, fetchedPages: 1, volumeStarts: [1], hadithCollection: null, role: 'reading',
  }],
  pages: [{ id: `${BOOK}:p1`, bookId: BOOK, pageIndex: 1, volume: 1, printPage: 1, rawHtml: '', fetchedAt: 1 }],
  blocks: PARAGRAPHS.map((text, n) => ({
    id: idOf(n), bookId: BOOK, pageId: `${BOOK}:p1`, order: n, type: n >= PROVES ? 'hadith_matn' : 'body', text, normalized: text, contentHash: `invented-${n}`,
    hadithNumber: n >= PROVES ? String(n) : null, tocNodeId: null, anchor: null, spans: [],
  })),
};

const quote = (who, school, extra = {}) => ({
  who, died: '300', work: `Kitāb al-Mukhtaraʿ (${school})`, place: 'vol. 1, p. 12', arabic: 'هذا قول مخترع للتجربة، لم يقله أحد من العلماء.',
  english: 'This is an invented saying for the test. No scholar said it.', url: 'https://example.org/1', checked: true, ...extra,
});
const card = (key, name, runs, extra = {}) => ({
  key, name, translit: name, arabic: 'صفة مخترعة', category: 'invented', meaning: `What ${name} means, in one invented line.`,
  verses: [{ ref: '2:255', words: [{ ayah: '2:255', words: runs }] }, { ref: '112:1', words: [{ ayah: '112:1', words: [[3, 3]] }] }],
  hadith: [], tafsir: [quote('Invented commentator', 'on the hadith', { explains: 'Invented 7' }), quote('Invented mufassir', 'tafsir', { explains: '2:255' }), quote('Mufassir of another verse', 'tafsir', { explains: '112:1' })],
  groups: [
    { school: 'later_ashari', name: 'The later school', quotes: [quote('Scholar of the later school', 'later')] },
    { school: 'salaf', name: 'The Salaf', quotes: [quote('Scholar of the Salaf', 'salaf', { url: 'https://example.org/1 ; https://example.org/2' })] },
    { school: 'athari', name: 'Ahl al-Hadith', quotes: [quote('Scholar of hadith', 'athari', { url: 'javascript:alert(1)', note: 'An invented note.' })] },
  ],
  otherReadings: 'An invented other reading.', reply: 'An invented answer.', sharedQuotes: 'Some of these quotes speak of both.', ...extra,
});
const FILE = {
  format: 'torjuman-attributes', version: 1, credit: { name: 'Invented author', site: 'example.org', url: 'https://example.org/' },
  made: '2026-01-02', mushaf: mushaf.edition, attributes: [card('first', 'First attribute', [[3, 4]]), card('second', 'Second attribute', [[5, 6]], {
    hadith: [{ ref: 'Invented 7', narrator: null, arabic: 'كتب الكاتب المخترع ⟦سبع⟧ كلمات هنا', url: 'https://example.org/7' }],
  })],
};
const upload = (content) => ({ name: 'invented.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(content)) });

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

/** Raw IndexedDB in the page: put rows, or count a store. */
const idb = (page, op, store, arg) =>
  page.evaluate(async ({ op, store, arg }) => {
    const db = await new Promise((ok, fail) => {
      const request = indexedDB.open('shamela-reader');
      request.onsuccess = () => ok(request.result);
      request.onerror = () => fail(request.error);
    });
    try {
      const tx = db.transaction(store, op === 'put' ? 'readwrite' : 'readonly');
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

async function run(browser, base, name, viewport, colorScheme) {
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
  const kept = async () => (await idb(page, 'all', 'qulResources')).filter((row) => row.kind === 'attributes').length;

  await page.goto(base);
  await page.evaluate((theme) => {
    localStorage.setItem('shamela-reader.onboarded', '1');
    localStorage.setItem('shamela-reader.catalogOffered', '1');
    localStorage.setItem('shamela-reader.theme', theme);
  }, colorScheme);
  await page.reload();
  await page.getByText('No books yet').waitFor();
  for (const [store, rows] of Object.entries(ROWS)) await idb(page, 'put', store, rows);

  // Settings.
  await page.goto(`${base}#/settings/library`);
  const section = page.locator('section', { has: page.getByRole('heading', { name: 'Allah’s attributes' }) });
  await section.waitFor();
  const input = section.locator('input[type=file]');
  await input.setInputFiles(upload({ cards: [] }));
  await section.getByRole('alert').waitFor();
  is('a wrong file is refused, and nothing is kept', [(await section.getByRole('alert').textContent()).startsWith('That is not an attributes file.'), await kept()], [true, 0]);
  await input.setInputFiles(upload(FILE));
  await section.getByText('2 attributes, by Invented author').waitFor();
  is('what the file holds, before anything is written', [
    await section.getByText('4 verses').count(), await section.getByText('12 quotes').count(), await section.getByRole('alert').count(), await kept(),
  ], [1, 1, 0, 0]);
  await section.getByRole('heading', { name: 'Allah’s attributes' }).scrollIntoViewIfNeeded();
  await shot('01-preview');
  await section.getByRole('button', { name: 'Import this' }).tap();
  await section.getByRole('button', { name: 'Remove' }).waitFor();
  is('imported, with its author', [await kept(), await section.getByText('Invented author, example.org').count()], [1, 1]);
  is('  and not listed among the QUL resources', await page.locator('section', { has: page.getByRole('heading', { name: 'QUL resources' }) }).getByText('Invented author').count(), 0);
  await shot('02-imported');

  // Study.
  const sheet = page.getByRole('dialog');
  const tapVerse = async (n) => {
    await page.goto(`${base}#/`);
    await page.locator(`[data-book-card="${NUMBER}"]`).waitFor();
    await page.goto(`${base}#/read/${BOOK}`);
    await page.locator(`p[data-block-id="${idOf(n)}"] [data-entity-id]`).first().tap();
    await sheet.getByRole('button', { name: 'Translation', exact: true }).or(sheet.getByText('(bundled)')).first().waitFor();
    await sheet.getByText('(bundled)').waitFor();
  };
  const tab = sheet.getByRole('button', { name: 'Attributes', exact: true });
  await tapVerse(BOTH);
  await tab.tap();
  const body = sheet.locator('[data-attributes]');
  await body.waitFor();
  await page.waitForTimeout(400);
  const marked = () => body.locator('mark').evaluateAll((all) => all.map((element) => element.textContent));
  is('a verse that proves two: both named, the first shown', [
    await body.getByRole('group').getByRole('button').allTextContents(), await body.getByRole('heading', { level: 3 }).textContent(),
  ], [['First attribute', 'Second attribute'], 'First attributeصفة مخترعة']);
  is('  its proving words, highlighted', await marked(), [words(3, 4)]);
  const seen = async (text) => body.getByText(text).first().isVisible();
  is('  the Salaf open, then Ahl al-Ḥadīth', await body.locator('h4').evaluateAll((all) => all.filter((h) => h.checkVisibility()).map((h) => h.textContent)), ['The Salaf', 'Ahl al-Hadith']);
  is('  the other school, the tafsīr and the answer folded', [
    await seen('Scholar of the later school'), await seen('Invented mufassir'), await seen('An invented answer.'),
  ], [false, false, false]);
  is('  a quote with two sources has both; an address that is no web page has none', await body.locator('blockquote').evaluateAll((all) => all.slice(0, 2).map((q) => [...q.querySelectorAll('a')].map((a) => a.href))), [
    ['https://example.org/1', 'https://example.org/2'], [],
  ]);
  is('  whose work it is', await body.getByRole('link', { name: 'Invented author, example.org' }).count(), 1);
  await shot('03-tab');
  await body.getByText('Tafsīr of this verse (1)').tap();
  is('the tafsīr of this verse, and not of another', [await seen('Invented mufassir'), await body.getByText('Mufassir of another verse').count()], [true, 0]);
  await body.getByText('Other readings', { exact: true }).tap();
  is('the other readings: the school under its own name, the answer under its author’s', [
    await seen('Invented author’s summary'),
    await seen('The later school'), await seen('Scholar of the later school'), await seen('Invented author’s answer'),
  ], [true, true, true, true]);
  await body.getByText('Invented author’s answer').scrollIntoViewIfNeeded();
  await shot('04-other-readings');
  await body.getByText('More proofs (1)').tap();
  const proof = body.locator('button[aria-expanded]');
  await proof.tap();
  await proof.scrollIntoViewIfNeeded();
  is('another proof opens in place, its words highlighted', (await marked()).length, 2);
  await shot('05-more-proofs');
  await body.getByRole('button', { name: 'Second attribute' }).tap();
  is('the second attribute: its own words, and folded again', [await marked(), await seen('Scholar of the later school')], [[words(5, 6)], false]);
  is('everything to tap is a finger high', await body.locator('button, summary').evaluateAll((all) => all.filter((e) => e.checkVisibility()).every((e) => e.offsetHeight >= 44)), true);
  is('nothing is wider than the sheet', await body.evaluate((element) => element.scrollWidth <= element.clientWidth), true);

  await tapVerse(NEITHER);
  is('another part of the same verse: no Attributes tab', await tab.count(), 0);

  // Reading mode: a tap on a verse is its paragraph's, so the sheet opens from the
  // verse's button under the translation, which fails here: the key is invented and the network is off.
  await page.evaluate(() => localStorage.setItem('shamela-reader.gemini-api-key', 'not-a-real-key'));
  await page.reload();
  await page.getByRole('button', { name: 'Reading', exact: true }).tap();
  await page.locator(`p[data-block-id="${idOf(BOTH)}"]`).tap({ position: { x: 30, y: 12 } });
  await page.locator('[data-quick-entities]').getByRole('button', { name: /^Qurʾān/ }).tap();
  await tab.tap();
  is('Reading mode: the verse’s button under the translation leads to the same tab', await body.getByRole('group').getByRole('button').allTextContents(), ['First attribute', 'Second attribute']);
  await shot('06-reading-mode');
  await page.reload();
  await page.locator(`p[data-block-id="${idOf(PROVES)}"]`).waitFor();
  await page.waitForTimeout(400);
  await page.locator(`p[data-block-id="${idOf(PROVES)}"]`).tap({ position: { x: 30, y: 12 } });
  await page.locator('[data-quick-entities]').getByRole('button', { name: /^Ḥadīth/ }).tap();
  await sheet.locator('[data-hadith-attributes]').waitFor();
  is('  and a ḥadīth’s button to its sheet, with the attribute', await sheet.locator('[data-hadith-attributes] > summary').textContent(), 'Attributes: Second attribute');
  await page.reload();
  // The mode is remembered, and the last look below is in Study.
  await page.getByRole('button', { name: 'Study', exact: true }).tap();

  // A ḥadīth, by its words.
  const tapHadith = async (n) => {
    await page.goto(`${base}#/`);
    await page.locator(`[data-book-card="${NUMBER}"]`).waitFor();
    await page.goto(`${base}#/read/${BOOK}`);
    // A tap while a page just loaded is still settling can open nothing.
    await page.locator(`p[data-block-id="${idOf(n)}"] .entity-hadith`).first().waitFor();
    await page.waitForTimeout(400);
    await page.locator(`p[data-block-id="${idOf(n)}"] .entity-hadith`).first().tap();
    await sheet.getByText('Ḥadīth', { exact: true }).waitFor();
  };
  const fold = sheet.locator('[data-hadith-attributes]');
  await tapHadith(PROVES);
  await fold.waitFor();
  is('a ḥadīth with the proving words: the attribute named on a closed fold', [await fold.locator('> summary').textContent(), await body.isVisible()], ['Attributes: Second attribute', false]);
  await fold.locator('> summary').tap();
  is('  opened: the card’s ḥadīth, its proving word highlighted, and where it is from', [
    await marked(), await seen('Invented 7, in the card’s wording'), await body.getByText('On this ḥadīth (1)').count(), await body.getByText('More proofs (2)').count(),
  ], [['سبع'], true, 1, 1]);
  is('  everything to tap is a finger high, and nothing is wider than the sheet', [
    await fold.locator('button, summary').evaluateAll((all) => all.filter((e) => e.checkVisibility()).every((e) => e.offsetHeight >= 44)),
    await fold.evaluate((element) => element.scrollWidth <= element.clientWidth),
  ], [true, true]);
  await fold.scrollIntoViewIfNeeded();
  await shot('07-hadith');
  await tapHadith(PROVES_NOT);
  await page.waitForTimeout(600);
  is('a ḥadīth without them: nothing', await fold.count(), 0);

  // Removed.
  await page.goto(`${base}#/settings/library`);
  page.once('dialog', (dialog) => dialog.accept());
  await section.getByRole('button', { name: 'Remove' }).tap();
  await section.getByRole('button', { name: 'Remove' }).waitFor({ state: 'detached' });
  is('removed: no row is left', [await kept(), (await idb(page, 'all', 'qulEntries')).filter((row) => /attribute|ayah:/.test(row.key) && JSON.stringify(row).includes('attribute')).length], [0, 0]);
  await tapVerse(BOTH);
  is('  and no tab', await tab.count(), 0);
  await tapHadith(PROVES);
  await page.waitForTimeout(600);
  is('  and nothing under the ḥadīth', await fold.count(), 0);
  await context.close();
}

const own = process.env.VERIFY_URL
  ? null
  : await preview({ preview: { port: 4186, strictPort: false }, logLevel: 'warn' });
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
