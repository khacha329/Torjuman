// The terms file in Settings, the rail's Term button, its card, and the closed
// line under the dictionary (docs/plans/terms.md, PR 2), in a real browser at
// the tablet's two sizes, light and dark, with the network off.
//
//   npm run verify:terms
//   VERIFY_URL=http://localhost:4173/ node scripts/verify-terms.mjs   (against a running build)
//
// The book, the dictionary and every card are invented, so the screenshots in
// .verify/terms/ may be published with a PR. Not seen here: a finger on the
// glass, and the real file.

import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { RENDERED_DICTIONARY, renderedRows } from './selectionFixture.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, '.verify/terms');
const NUMBER = 884002;
const BOOK = `shamela-${NUMBER}`;
const FILLER = 'هذه جملة مخترعة عن ترتيب الأدوات في المخزن، تطيل الصفحة ولا تقول شيئا.';
const PARAGRAPHS = [
  FILLER,
  'قال المؤلف المخترع: القلم الأزرق أداة للكتابة، والمسطرة أداة للقياس، والعمل بهما سهل، والدفتر في الدرج.',
  'وقال في موضع آخر: حبر قديم وجده في الصندوق ولم ينتفع به.',
  FILLER,
];
const TERMS = 1;
const INK = 2;
const idOf = (n) => `${BOOK}:p1:${n}`;
const ROWS = {
  books: [{
    id: BOOK, shamelaId: NUMBER, title: 'كتاب المخزن المخترع', author: 'مؤلف تجريبي', publisher: '', edition: '', volumeCount: 1, category: '',
    structureProfile: 'generic', importedAt: 1, importStatus: 'complete', totalPages: 1, fetchedPages: 1, volumeStarts: [1], hadithCollection: null, role: 'reading',
  }],
  pages: [{ id: `${BOOK}:p1`, bookId: BOOK, pageIndex: 1, volume: 1, printPage: 1, rawHtml: '', fetchedAt: 1 }],
  blocks: PARAGRAPHS.map((text, n) => ({
    id: idOf(n), bookId: BOOK, pageId: `${BOOK}:p1`, order: n, type: 'body', text, normalized: text, contentHash: `invented-term-${n}`,
    hadithNumber: null, tocNodeId: null, anchor: null, spans: [],
  })),
};
/** The selection checks' synthetic dictionary: one entry, the root of «العمل». */
const DICTIONARY = Object.fromEntries(Object.entries(renderedRows()).map(([store, rows]) => [
  store, rows.filter((row) => row.id === RENDERED_DICTIONARY || row.bookId === RENDERED_DICTIONARY),
]));

const quote = (source, extra = {}) => ({
  arabic: 'هذا تعريف مخترع للتجربة، لم يقله أحد من العلماء.', english: 'This is an invented definition for the test. No scholar said it.',
  source, url: 'https://example.org/1', checked: true, ...extra,
});
const card = (key, arabic, spellings, extra = {}) => ({
  key, arabic, translit: key, literal: `What ${key} is, word for word.`, field: 'invented',
  meaning: `1. What ${key} means to the people of the storehouse, in one invented sentence. 2. A second sense of it, also invented.`,
  definition: quote('Kitāb al-Makhzan, vol. 1, p. 12'), more: [], related: [], opposite: [], spellings: { clear: [], everyday: [], ...spellings }, ...extra,
});
const FILE = {
  format: 'torjuman-terms', version: 1, credit: { name: 'Invented author', site: 'example.org', url: 'https://example.org/' }, made: '2026-01-02',
  terms: [
    card('blue qalam', 'القلم الأزرق', { clear: ['القلم الأزرق'] }, {
      more: [quote('Another book', { url: 'javascript:alert(1)' })], related: ['misṭara', 'ʿamal', 'of no card'], opposite: ['ʿamal'],
    }),
    card('misṭara', 'المسطرة', { clear: ['المسطرة'] }, { field: 'tools', related: ['blue qalam'] }),
    card('ʿamal', 'العمل', { everyday: ['العمل'] }),
    card('old ḥibr', 'حبر قديم', { everyday: ['حبر قديم'] }),
  ],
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
  const kept = async () => (await idb(page, 'all', 'qulResources')).filter((row) => row.kind === 'terms').length;

  await page.goto(base);
  await page.evaluate((theme) => {
    localStorage.setItem('shamela-reader.onboarded', '1');
    localStorage.setItem('shamela-reader.catalogOffered', '1');
    localStorage.setItem('shamela-reader.theme', theme);
  }, colorScheme);
  await page.reload();
  await page.getByText('No books yet').waitFor();
  for (const [store, rows] of Object.entries(ROWS)) await idb(page, 'put', store, rows);

  await page.reload();

  const rail = page.getByRole('toolbar', { name: 'Actions for the selected text' });
  const button = (label) => rail.getByRole('button', { name: new RegExp(`^${label}`) });
  const sheet = page.getByRole('dialog');
  const open = async () => {
    await page.goto(`${base}#/`);
    await page.locator(`[data-book-card="${NUMBER}"]`).waitFor();
    await page.goto(`${base}#/read/${BOOK}`);
    await page.locator(`p[data-block-id="${idOf(TERMS)}"]`).waitFor();
    await page.waitForTimeout(500);
  };
  /** Select words as the handles would, and wait for the rail. */
  const select = async (words, n = TERMS) => {
    const at = PARAGRAPHS[n].indexOf(words);
    await page.evaluate(({ id, from, to }) => {
      const walker = document.createTreeWalker(document.querySelector(`p[data-block-id="${id}"]`), NodeFilter.SHOW_TEXT);
      const ends = [];
      for (let seen = 0; walker.nextNode(); seen += walker.currentNode.length) {
        for (const offset of [from, to].slice(ends.length)) if (seen + walker.currentNode.length >= offset) ends.push([walker.currentNode, offset - seen]);
      }
      window.getSelection().setBaseAndExtent(...ends[0], ...ends[1]);
    }, { id: idOf(n), from: at, to: at + words.length });
    await rail.waitFor();
    await page.waitForTimeout(250);
  };
  const close = async () => {
    await page.keyboard.press('Escape');
    await sheet.waitFor({ state: 'detached' });
  };
  const offered = async (words, n) => {
    await select(words, n);
    return [await button('Term').count(), await button('Dictionary').count() === 1 && await button('Dictionary').isEnabled()];
  };

  await open();
  is('no file: no Term, and the dictionary as it was', await offered('المسطرة'), [0, false]);

  // Settings.
  await page.goto(`${base}#/settings/library`);
  const section = page.locator('section', { has: page.getByRole('heading', { name: 'Technical terms' }) });
  await section.waitFor();
  const input = section.locator('input[type=file]');
  await input.setInputFiles(upload({ format: 'torjuman-attributes' }));
  await section.getByRole('alert').waitFor();
  is('a wrong file is refused, and nothing is kept', [(await section.getByRole('alert').textContent()).startsWith('That is not a terms file.'), await kept()], [true, 0]);
  await input.setInputFiles(upload(FILE));
  await section.getByText('4 terms, by Invented author').waitFor();
  is('what the file holds, before anything is written', [await section.getByRole('alert').count(), await kept()], [0, 0]);
  await section.getByRole('heading', { name: 'Technical terms' }).scrollIntoViewIfNeeded();
  await shot('01-import');
  await section.getByRole('button', { name: 'Import this' }).tap();
  await section.getByRole('button', { name: 'Remove' }).waitFor();
  is('imported, with its author, and not among the QUL resources', [
    await kept(), await section.getByText('Invented author, example.org').count(),
    await page.locator('section', { has: page.getByRole('heading', { name: 'QUL resources' }) }).getByText('Invented author').count(),
  ], [1, 1, 0]);
  await section.getByRole('button', { name: 'All terms' }).tap();
  await sheet.locator('[data-term-row="misṭara"]').tap();
  await page.waitForTimeout(300);
  is('All terms, from Settings: the list, and a card from it', await sheet.locator('[data-term]').getAttribute('data-term'), 'misṭara');
  await sheet.getByRole('button', { name: '← Back to all terms' }).tap();
  await page.waitForTimeout(300);
  await shot('10-from-settings');
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'detached' });

  // The Term button.
  await open();
  is('a word that is no term: no Term', await offered('الدفتر'), [0, false]);
  is('one word of a term of two words: Term', (await offered('الأزرق'))[0], 1);
  is('every button of the rail is on the screen, a finger high', await rail.getByRole('button').evaluateAll((all) => all.every((e) => {
    const { top, bottom, height } = e.getBoundingClientRect();
    return top >= 0 && bottom <= innerHeight && height >= 44;
  })), true);
  await shot('02-rail');
  await button('Term').tap();
  const view = sheet.locator('[data-term]');
  await view.waitFor();
  await page.waitForTimeout(400);
  const title = () => view.locator('h3').evaluate((h) => [...h.children].map((e) => e.textContent));
  const seen = (text) => view.getByText(text).first().isVisible();
  is('its card: the whole term, its senses, a definition with its source', [
    await title(), await seen('word for word'), await seen('A second sense of it'), await seen('This is an invented definition'), await seen('vol. 1, p. 12'),
  ], [['القلم الأزرق', 'blue qalam', 'invented'], true, true, true, true]);
  is('  the other quotes folded, and whose work it is', [
    await seen('Another book'), await view.getByRole('link', { name: 'Invented author, example.org' }).count(),
  ], [false, 1]);
  await shot('03-card');
  await view.getByText('More quotes (1)').tap();
  is('  a quote whose address is no web page has no link', [await seen('Another book'), await view.getByRole('link', { name: 'source' }).count()], [true, 1]);
  is('  an opposite is not a related term too, and a term with no card is not named', await view.locator('button').allTextContents(), ['ʿamal', 'misṭara', 'All terms']);
  is('  everything to tap is a finger high, and nothing is wider than the sheet', [
    await sheet.locator('[data-term] button, [data-term] summary, [data-term] a').evaluateAll((all) => all.filter((e) => e.checkVisibility()).every((e) => e.offsetHeight >= 44)),
    await view.evaluate((element) => element.scrollWidth <= element.clientWidth),
  ], [true, true]);
  await view.getByRole('button', { name: 'misṭara' }).tap();
  await page.waitForTimeout(200);
  const back = view.getByRole('button', { name: '← Back to blue qalam' });
  is('a related term opens in place, from its head', [(await title())[1], await back.evaluate((e) => e.getBoundingClientRect().top >= 0)], ['misṭara', true]);
  await shot('04-related');
  await back.tap();
  is('  and Back returns', [(await title())[1], await view.getByRole('button', { name: /Back/ }).count()], ['blue qalam', 0]);

  // All terms, from a card.
  await view.getByRole('button', { name: 'misṭara' }).tap();
  const list = sheet.locator('[data-all-terms]');
  const rows = () => list.locator('[data-term-row]').evaluateAll((all) => all.map((row) => row.getAttribute('data-term-row')));
  await sheet.getByRole('button', { name: 'All terms' }).tap();
  await list.waitFor();
  is('All terms, from a card: each once, in order', await rows(), ['ʿamal', 'blue qalam', 'misṭara', 'old ḥibr']);
  await page.waitForTimeout(300);
  await shot('08-all-terms');
  const search = list.getByRole('searchbox');
  const top = async () => Math.round((await search.boundingBox()).y);
  const before = await top();
  is('  from its head', await search.evaluate((e) => {
    const { x, y, width } = e.getBoundingClientRect();
    return document.elementFromPoint(x + width / 2, y + 4) === e;
  }), true);
  await search.fill('mistara');
  is('  searched as typed, without the dots; the box stays where it was', [await rows(), await top() === before], [['misṭara'], true]);
  await shot('09-search');
  await search.fill('xyz');
  is('  no match: said', [await rows(), await list.getByRole('status').textContent()], [[], '0 of 4 terms']);
  await search.fill('حبر');
  await list.locator('[data-term-row]').tap();
  is('  in Arabic; a term opens its card, which does not offer the list again', [(await title())[1], await sheet.getByRole('button', { name: 'All terms', exact: true }).count()], ['old ḥibr', 0]);
  await view.getByRole('button', { name: '← Back to all terms' }).tap();
  is('  Back: the list as it was left', [await rows(), await search.inputValue()], [['old ḥibr'], 'حبر']);
  await search.fill('');
  await list.getByRole('button', { name: 'tools' }).tap();
  is('  one field only', await rows(), ['misṭara']);
  await list.getByRole('button', { name: 'tools' }).tap();
  is('  everything to tap is a finger high, and nothing is wider than the sheet', [
    await list.locator('button, input').evaluateAll((all) => all.every((e) => e.offsetHeight >= 44)), await list.evaluate((e) => e.scrollWidth <= e.clientWidth),
  ], [true, true]);
  await close();
  await select('الأزرق أداة للكتابة، والمسطرة');
  await button('Term').tap();
  const choices = view.getByRole('group', { name: 'Terms in the selected words' }).getByRole('button');
  is('two terms selected: both offered, the first shown', [await choices.allTextContents(), (await title())[1]], [['blue qalam', 'misṭara'], 'blue qalam']);
  await choices.nth(1).tap();
  is('  and the other on a tap', (await title())[1], 'misṭara');
  await close();

  // An everyday word, with no dictionary imported.
  const line = sheet.locator('[data-also-term]');
  is('an everyday word: no Term, but the dictionary is offered', await offered('العمل'), [0, true]);
  await button('Dictionary').tap();
  await line.waitFor();
  is('  which says that there is none, and has the term closed', [
    await sheet.getByText('No dictionary is imported.').count(), await line.locator('summary').textContent(), await view.isVisible(),
  ], [1, 'Also a term: ʿamal', false]);
  await close();
  is('an everyday phrase: the same', await offered('حبر قديم', INK), [0, true]);
  await button('Dictionary').tap();
  await line.waitFor();
  is('  and the sheet does not claim to have looked it up', [
    await sheet.getByText('The dictionary looks up one word at a time.').count(), await line.locator('summary').textContent(),
  ], [1, 'Also a term: old ḥibr']);
  await close();

  // With a dictionary.
  for (const [store, rows] of Object.entries(DICTIONARY)) if (rows.length > 0) await idb(page, 'put', store, rows);
  await page.evaluate(() => localStorage.setItem('shamela-reader.anthropic-api-key', 'not-a-real-key'));
  await page.reload();
  await open();
  await select('العمل');
  await button('Dictionary').tap();
  await line.waitFor();
  await page.waitForTimeout(400);
  is('with a dictionary: its entry first, then the closed line', [await sheet.getByText('مدخل تجريبي').isVisible(), await view.isVisible()], [true, false]);
  await shot('05-dictionary');
  await line.locator('summary').first().tap();
  is('  opened: the card', [(await title())[1], await seen('A second sense of it')], ['ʿamal', true]);
  await line.scrollIntoViewIfNeeded();
  await shot('06-dictionary-open');
  await close();
  await select('العمل');
  await button('Meaning').tap();
  await line.waitFor();
  is('under Meaning too', await line.locator('summary').first().textContent(), 'Also a term: ʿamal');
  await close();
  const word = await page.evaluate(({ id, at }) => {
    const walker = document.createTreeWalker(document.querySelector(`p[data-block-id="${id}"]`), NodeFilter.SHOW_TEXT);
    for (let seen = 0; walker.nextNode(); seen += walker.currentNode.length) {
      if (seen + walker.currentNode.length <= at) continue;
      const range = document.createRange();
      range.setStart(walker.currentNode, at - seen);
      range.setEnd(walker.currentNode, at - seen + 1);
      const { x, y, width, height } = range.getBoundingClientRect();
      return { x: x + width / 2, y: y + height / 2 };
    }
  }, { id: idOf(TERMS), at: PARAGRAPHS[TERMS].indexOf('العمل') + 2 });
  await page.mouse.dblclick(word.x, word.y);
  await line.waitFor();
  is('and for a double tap', await line.locator('summary').first().textContent(), 'Also a term: ʿamal');
  await close();

  // Reading mode.
  await page.getByRole('button', { name: 'Reading', exact: true }).tap();
  await select('المسطرة');
  await button('Term').tap();
  await view.waitFor();
  await page.waitForTimeout(400);
  is('Reading mode: the same button and card', (await title())[1], 'misṭara');
  await shot('07-reading-mode');
  await close();
  await page.getByRole('button', { name: 'Study', exact: true }).tap();

  // Removed.
  await page.goto(`${base}#/settings/library`);
  page.once('dialog', (dialog) => dialog.accept());
  await section.getByRole('button', { name: 'Remove' }).tap();
  await section.getByRole('button', { name: 'Remove' }).waitFor({ state: 'detached' });
  is('removed: no row is left', [await kept(), (await idb(page, 'all', 'qulEntries')).filter((row) => row.key === 'terms').length], [0, 0]);
  await open();
  is('  and no Term', (await offered('المسطرة'))[0], 0);
  await select('العمل');
  await button('Dictionary').tap();
  await sheet.getByText('مدخل تجريبي').waitFor();
  is('  and no line under the dictionary', await line.count(), 0);
  await context.close();
}

const own = process.env.VERIFY_URL
  ? null
  : await preview({ preview: { port: 4187, strictPort: false }, logLevel: 'warn' });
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
