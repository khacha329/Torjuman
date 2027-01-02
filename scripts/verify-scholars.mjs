// The scholars file in Settings, and who a selected name is, at the head of the
// Biography sheet (docs/plans/scholars.md, PR 2), in a real browser at the
// tablet's two sizes, light and dark, with the network off.
//
//   npm run verify:scholars
//   VERIFY_URL=http://localhost:4173/ node scripts/verify-scholars.mjs   (against a running build)
//
// The book and every scholar are invented, so the screenshots in
// .verify/scholars/ may be published with a PR. Not seen here: a finger on the
// glass, and the real file.

import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { preview } from 'vite';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, '.verify/scholars');
const NUMBER = 884003;
const BOOK = `shamela-${NUMBER}`;
const FILLER = 'هذه جملة مخترعة عن ترتيب الأدوات في المخزن، تطيل الصفحة ولا تقول شيئا.';
const PARAGRAPHS = [
  FILLER,
  'واختار ابن الدواة أن الحبر الأزرق أولى، وخالفه المسطري في كتابه، ونقل المخزني عنهما قولين، وقال صابر: هما سواء.',
  'وعبر الناس وهم في صابر من الأمر، ثم رجعوا إلى المخزن.',
  FILLER,
];
const NAMES = 1;
const EVERYDAY = 2;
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

const man = (id, name, arabic, ah, extra = {}) => ({
  id, name, arabic, died: { ah, ce: Math.round(ah * 0.97 + 622) }, school: { labels: ['School of the Pen'] }, creed: { labels: ['Invented label'] }, tags: [],
  note: `What the author says of ${name}, in one invented sentence.`, teachers: [], works: [], sources: ['catalogue'], ...extra,
});
const work = (n, extra = {}) => ({
  title: `Invented Title ${n}`, arabic: `الكتاب المخترع ${n}`, english: `The Invented Book ${n}`, about: 'On the order of the tools in a storehouse.', source: 'catalogue', ...extra,
});
const FILE = {
  format: 'torjuman-scholars', version: 1, credit: { name: 'Invented author', site: 'example.org', url: 'https://example.org/' }, made: '2026-01-02',
  sources: {
    catalogue: { citation: 'The Invented Catalogue of Writers, 3 vols', url: 'https://example.org/1', covers: '' },
    unsafe: { citation: 'A source with a bad address', url: 'javascript:alert(1)', covers: '' },
  },
  scholars: [
    man('dawat', 'Ibn al-Dawat', 'أبو الورق ابن الدواة', 463, {
      born: { ah: 368, ce: 978 }, school: { labels: ['School of Ink', 'School of the Pen'], how: 'changed' }, creed: { labels: ['First label', 'Second label'], how: 'disputed' },
      teachers: [{ id: 'sabir' }, { id: 'old', mark: '^' }], works: [work(1), work(2), work(3), work(4), { ...work(5), title: 'Doubted Title', mark: 2 }], sources: ['catalogue', 'unsafe'],
      dispute: { topic: 'What they said of his label', note: '', sides: [{ label: 'One side', claim: 'He held the first.', citation: 'Invented book 1/12' }, { label: 'The other side', claim: 'He held the second.', citation: 'Invented book 2/34' }] },
    }),
    man('mistari', 'al-Mistari', 'المسطري الكاتب', 520, { school: { labels: [] }, teachers: [{ id: 'dawat' }], worksNote: 'No book of his is known.' }),
    man('makhzani', 'al-Makhzani the Elder', 'المخزني الكبير', 610, { teachers: [{ id: 'dawat' }] }),
    man('younger', 'al-Makhzani the Younger', 'المخزني الصغير', 702),
    man('sabir', 'Sabir', 'صابر بن كاتب', 390),
    man('old', 'A man of old', 'قديم بن كاتب', 90),
    ...Array.from({ length: 9 }, (_, n) => man(`student${n}`, `Student ${n + 1}`, `تلميذ رقم ${n}`, 480 + n, { teachers: [{ id: 'dawat' }] })),
  ],
  names: [
    { text: 'ابن الدواة', level: 'clear', men: ['dawat'] }, { text: 'المسطري', level: 'clear', men: ['mistari'] },
    { text: 'المخزني', level: 'shared', men: ['makhzani', 'younger'], others: true }, { text: 'صابر', level: 'bare', men: ['sabir'] },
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
  const kept = async () => (await idb(page, 'all', 'qulResources')).filter((row) => row.kind === 'scholars').length;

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
    await page.locator(`p[data-block-id="${idOf(NAMES)}"]`).waitFor();
    await page.waitForTimeout(500);
  };
  /** Select words as the handles would, and wait for the rail. */
  const select = async (words, n = NAMES) => {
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
  const biography = async (words, n) => {
    await select(words, n);
    await button('Biography').tap();
    await sheet.waitFor();
  };
  const searched = () => sheet.getByText('in the biographical works on this device').waitFor();

  await open();
  await select('ابن الدواة');
  is('no file and no biographical work: Biography is offered, and asleep', await button('Biography').isEnabled(), false);

  // Settings.
  await page.goto(`${base}#/settings/library`);
  const section = page.locator('section', { has: page.getByRole('heading', { name: 'Scholars', exact: true }) });
  await section.waitFor();
  const input = section.locator('input[type=file]');
  await input.setInputFiles(upload({ format: 'torjuman-terms' }));
  await section.getByRole('alert').waitFor();
  is('a wrong file is refused, and nothing is kept', [(await section.getByRole('alert').textContent()).startsWith('That is not a scholars file.'), await kept()], [true, 0]);
  await input.setInputFiles(upload(FILE));
  await section.getByText('15 scholars, by Invented author').waitFor();
  is('what the file holds, before anything is written', [await section.getByRole('alert').count(), await kept()], [0, 0]);
  await section.getByRole('heading', { name: 'Scholars', exact: true }).scrollIntoViewIfNeeded();
  await shot('01-import');
  await section.getByRole('button', { name: 'Import this' }).tap();
  await section.getByRole('button', { name: 'Remove' }).waitFor();
  is('imported, with its author, and not among the QUL resources', [
    await kept(), await section.getByText('Invented author, example.org').count(),
    await page.locator('section', { has: page.getByRole('heading', { name: 'QUL resources' }) }).getByText('Invented author').count(),
  ], [1, 1, 0]);

  // One man.
  await open();
  const view = sheet.locator('[data-scholars]');
  const card = view.locator('[data-scholar]');
  const title = () => card.locator('h3').evaluate((h) => [...h.children].map((e) => e.textContent));
  const seen = (text) => view.getByText(text).first().isVisible();
  await biography('الدواة');
  await card.waitFor();
  await searched();
  await page.waitForTimeout(400);
  is('one word of his name: his card', await title(), ['أبو الورق ابن الدواة', 'Ibn al-Dawat']);
  is('  his schools and his death in both calendars', await seen('School of Ink, then School of the Pen · died 463 AH / 1071'), true);
  is('  a line about him, three works, the others folded, and no doubted one', [
    await seen('What the author says of Ibn al-Dawat'), await seen('Invented Title 3'), await seen('Invented Title 4'), await view.getByText('More works (1)').count(), await view.getByText('Doubted Title').count(),
  ], [true, true, false, 1, 0]);
  const people = (label) => view.getByRole('group', { name: label }).getByRole('button');
  is('  his teachers, without the one of an unexplained mark; his students by year, eight of them', [
    await people('Teachers').allTextContents(), (await people('Students').allTextContents()).slice(0, 2), await people('Students').count(), await people('Students').last().textContent(),
  ], [['Sabir'], ['Student 1', 'Student 2'], 9, 'All 11']);
  is('  his label is not in sight', [await seen('First label'), await view.getByRole('link', { name: 'Invented author, example.org' }).count()], [false, 1]);
  is('  the biographical works below say that they have nothing, without advice', [
    await sheet.getByText('in the biographical works on this device').count(), await sheet.getByText('No nearest match').count(),
  ], [1, 0]);
  await shot('02-card');
  await view.getByText('More', { exact: true }).tap();
  is('More: the label, disputed, with both sides, and the sources of the entry', [
    await seen('Disputed: First label or Second label'), await seen('He held the second.'), await seen('Invented book 2/34'), await seen('Sources for this entry'), await seen('Born 368 AH / 978'),
  ], [true, true, true, true, true]);
  is('  a source whose address is no web page has no link', [await seen('A source with a bad address'), await view.getByRole('link', { name: 'A source with a bad address' }).count()], [true, 0]);
  await view.getByText('More', { exact: true }).scrollIntoViewIfNeeded();
  await shot('03-more');
  await people('Students').last().tap();
  is('  all his students on a tap', await people('Students').count(), 11);
  is('  everything to tap is a finger high, and nothing is wider than the sheet', [
    await view.locator('button, summary, a').evaluateAll((all) => all.filter((e) => e.checkVisibility()).every((e) => e.offsetHeight >= 44)),
    await view.evaluate((element) => element.scrollWidth <= element.clientWidth),
  ], [true, true]);
  await people('Students').getByText('al-Mistari').or(view.getByRole('button', { name: 'al-Mistari' })).first().tap();
  await page.waitForTimeout(200);
  const back = view.getByRole('button', { name: '← Back to Ibn al-Dawat' });
  is('a student opens in place, from his head', [(await title())[1], await back.evaluate((e) => e.getBoundingClientRect().top >= 0), await seen('School not stated · died 520 AH')], ['al-Mistari', true, true]);
  await shot('04-student');
  await back.tap();
  is('  and Back returns', [(await title())[1], await view.getByRole('button', { name: /Back/ }).count()], ['Ibn al-Dawat', 0]);
  await close();

  // Several men.
  await biography('المخزني');
  const rows = view.locator('[data-scholar-list] li button');
  await rows.first().waitFor();
  await searched();
  await page.waitForTimeout(400);
  is('a name of several: all of them, none chosen', [await rows.count(), await card.count(), await seen('This name is used for several people.'), await seen('It may also be someone who is not in this list')], [2, 0, true, true]);
  is('  each with his school and death', await rows.nth(1).textContent(), 'المخزني الصغيرal-Makhzani the YoungerSchool of the Pen · died 702 AH / 1303');
  await shot('05-several');
  await rows.nth(0).tap();
  is('  a tap opens his card', (await title())[1], 'al-Makhzani the Elder');
  await view.getByRole('button', { name: '← Back to the list' }).tap();
  is('  Back: the list', await rows.count(), 2);
  await close();

  // The words around a name.
  await biography('صابر', EVERYDAY);
  await rows.first().waitFor();
  is('a name that is also a word: asked, not told', [await rows.count(), await seen('do not settle who it is')], [1, true]);
  await close();
  await biography('صابر');
  await card.waitFor();
  is('  the same after «وقال»: the man', (await title())[1], 'Sabir');
  await close();
  // Two names selected.
  await biography('المسطري في كتابه، ونقل المخزني');
  const choices = view.getByRole('group', { name: 'Names in the selected words' }).getByRole('button');
  await choices.first().waitFor();
  is('two names selected: the sure man first', [await choices.allTextContents(), (await title())[1]], [['المسطري', 'المخزني'], 'al-Mistari']);
  await choices.nth(1).tap();
  is('  and the other on a tap', await rows.count(), 2);
  await close();
  await biography('الحبر');
  await searched();
  is('a word that is no name: the sheet as it was', [await view.count(), await sheet.getByText('No nearest match').count()], [0, 1]);
  await close();

  // Reading mode.
  await page.getByRole('button', { name: 'Reading', exact: true }).tap();
  await biography('المسطري');
  await card.waitFor();
  await page.waitForTimeout(400);
  is('Reading mode: the same card', (await title())[1], 'al-Mistari');
  await shot('06-reading-mode');
  await close();
  await page.getByRole('button', { name: 'Study', exact: true }).tap();

  // Removed.
  await page.goto(`${base}#/settings/library`);
  page.once('dialog', (dialog) => dialog.accept());
  await section.getByRole('button', { name: 'Remove' }).tap();
  await section.getByRole('button', { name: 'Remove' }).waitFor({ state: 'detached' });
  is('removed: no row is left', [await kept(), (await idb(page, 'all', 'qulEntries')).filter((row) => row.key === 'scholars').length], [0, 0]);
  await open();
  await select('المسطري');
  is('  and Biography is as before', await button('Biography').isEnabled(), false);
  await context.close();
}

const own = process.env.VERIFY_URL
  ? null
  : await preview({ preview: { port: 4188, strictPort: false }, logLevel: 'warn' });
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
