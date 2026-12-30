// "Save masʾala" in Reading mode (docs/plans/masala-cards.md, PR 2), checked in
// a real browser at the tablet's two sizes, light and dark.
//
//   npm run verify:masala-reader
//   VERIFY_URL=http://localhost:4173/ node scripts/verify-masala-reader.mjs   (against a running build)
//
// What it drives, on an invented book written straight into IndexedDB:
//   - with no key and no network: a tapped paragraph opens with "Save masʾala"
//     alone; a heading and a footnote offer none; two taps save one paragraph;
//     the row stored, its question the heading and the ruling's first words;
//   - the sheet: nothing to type in; a verse starts as Evidence and cannot be
//     saved alone until it is marked the ruling; "Add previous" and "Add next"
//     pass over a footnote and stop at a heading; an end can be removed;
//   - under a translation and with it closed again; a paragraph in two cards;
//   - after a reload "Saved" is still there; the card opened, kept, deleted;
//   - the book's words changed, moved to another paragraph, or gone;
//   - nothing in Study.
//
// The dates and the pure rules are `npm run verify:masala`; that a student sees
// no "Save masʾala" is `npm run verify:share`. Screenshots go to
// .verify/masala-reader/<profile>/ (gitignored). Every sentence is invented, so
// they may be published with a PR.
//
// Not seen here: whether Android opens its keyboard, and a finger on the
// tablet's own glass.

import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { preview } from 'vite';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, '.verify/masala-reader');
const T0 = 1_772_000_000_000;
const NUMBER = 883001;
const BOOK = `shamela-${NUMBER}`;
const TITLE = 'كتاب البستان المخترع';

const FILLER = 'هذه جملة مخترعة عن ترتيب الأدوات في مخزن البستان، تطيل الصفحة ولا تذكر حكما، ثم تقول إن السلة النظيفة توضع مقلوبة حتى تجف.';
// [type, text, page]. Paragraph `n` is block `n`.
const RULING = 1;
const VERSE = 2;
const MORE = 3;
const NOTE = 4;
const LAST = 5;
const OTHER = 7;
const PARAGRAPHS = [
  ['chapter_title', 'باب سقي البستان:', 1],
  ['body', '١ - يسقى النخل مرة كل يوم في الصيف، ومرتين إذا اشتد الحر، ولا يسقى بعد المطر إلا أن تجف التربة.', 1],
  // Not a verse, and it says so: a made-up line in the place and styling of one.
  ['body', 'والدليل: (هنا موضع الآية في هذا الكتاب المخترع وليست هذه الكلمات بآية)', 1],
  ['body', 'ويستثنى من ذلك النخل الصغير، فإنه يسقى كل صباح حتى يكبر.', 1],
  ['footnote', '(١) هذه حاشية مخترعة في أسفل الصفحة.', 1],
  ['body', 'ومن نسي السقي يوما سقى في اليوم الذي بعده، ولا يزيد على المعتاد.', 2],
  ['chapter_title', 'باب الحصاد', 2],
  ['body', 'يجمع الثمر عند الغروب إذا نضج أكثره، ويترك ما لم ينضج إلى الأسبوع التالي.', 2],
  ...Array.from({ length: 30 }, (_, n) => ['body', `${n + 1}. ${FILLER}`, 3]),
];
const verse = PARAGRAPHS[VERSE][1];
const idOf = (n) => `${BOOK}:p${PARAGRAPHS[n][2]}:${n}`;
const ROWS = {
  books: [{
    id: BOOK, shamelaId: NUMBER, title: TITLE, author: 'مؤلف تجريبي', publisher: '', edition: '', volumeCount: 1, category: '',
    structureProfile: 'generic', importedAt: T0, importStatus: 'complete', totalPages: 3, fetchedPages: 3, volumeStarts: [1],
    hadithCollection: null, role: 'reading', nameIndexSize: 0,
  }],
  // One found and not placed, so that the book counts as looked through: of one with none, nothing is sent.
  entities: [{
    id: `${BOOK}:e1`, bookId: BOOK, type: 'quran', startBlockId: idOf(VERSE), startOffset: verse.indexOf('('), endBlockId: idOf(VERSE), endOffset: verse.length,
    text: verse.slice(verse.indexOf('(')), matchQuality: 'unresolved', reference: null,
  }],
  pages: [1, 2, 3].map((n) => ({ id: `${BOOK}:p${n}`, bookId: BOOK, pageIndex: n, volume: 1, printPage: 40 + n, rawHtml: '', fetchedAt: T0 })),
  blocks: PARAGRAPHS.map(([type, text, page], n) => ({
    id: idOf(n), bookId: BOOK, pageId: `${BOOK}:p${page}`, order: n, type, text, normalized: text, contentHash: `invented-${n}`,
    hadithNumber: null, tocNodeId: null, anchor: null,
    spans: n === VERSE ? [{ start: verse.indexOf('('), end: verse.length, kind: 'quran' }] : [],
  })),
};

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

/** Gemini's answer to a paragraph, as its stream sends it. */
const reply = {
  status: 200,
  headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*' },
  body: `data: ${JSON.stringify({
    candidates: [{
      content: { role: 'model', parts: [{ text: JSON.stringify([{ type: 'prose', arabic: PARAGRAPHS[MORE][1], english: 'Young palms are an exception: they are watered every morning until they grow. (An invented book.)' }]) }] },
      finishReason: 'STOP',
    }],
    usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
  })}\n\n`,
};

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
  const asked = [];
  // What Gemini words a saved card's question as. Null: it cannot be reached.
  let wording = null;
  const HARVEST_WORDING = 'When is الثمر gathered?';
  const questions = [];
  await page.route((url) => !url.href.startsWith(base), (route) => {
    const request = route.request();
    if (!request.url().includes('generativelanguage') || request.method() !== 'POST') return route.abort();
    if (!request.url().includes(':stream')) {
      if (wording === null) return route.abort();
      questions.push({ url: request.url(), body: request.postData() });
      return route.fulfill({
        status: 200,
        headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' },
        body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ question: route.request().postData().includes('يجمع الثمر') ? HARVEST_WORDING : wording }) }] }, finishReason: 'STOP' }], usageMetadata: {} }),
      });
    }
    asked.push(request.url());
    return route.fulfill(reply);
  });
  const shot = (file) => page.screenshot({ path: join(dir, `${file}.png`) });
  const block = (n) => page.locator(`p[data-block-id="${idOf(n)}"]`);
  const line = (n) => page.locator(`[data-masala="${idOf(n)}"]`);
  const said = (n) => line(n).getByRole('button').allTextContents();
  const sheet = page.getByRole('dialog');
  const inSheet = (label) => sheet.getByRole('button', { name: label, exact: true });
  const listed = () => sheet.locator('[data-masala-paragraph]').evaluateAll((items) =>
    items.map((item) => [Number(item.getAttribute('data-masala-paragraph').split(':')[2]), item.querySelector('[aria-checked=true]').textContent]));
  const cards = async () => (await idb(page, 'all', 'masalaCards')).sort((a, b) => a.createdAt - b.createdAt);
  const open = async () => {
    await page.goto(`${base}#/`);
    await page.reload();
    await page.goto(`${base}#/read/${BOOK}/${encodeURIComponent(idOf(RULING))}`);
    await block(RULING).waitFor();
    await page.waitForTimeout(700);
  };

  // The last touches, for a run that stops: a tap the reader refused as held, moved or doubled shows here.
  await page.addInitScript(() => {
    window.touches = [];
    for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'click', 'scroll']) {
      document.addEventListener(type, (event) => {
        const where = event.target.closest?.('[data-block-id]')?.getAttribute('data-block-id') ?? event.target.nodeName;
        window.touches.push(`${type} ${where} t=${Math.round(event.timeStamp)} seen=${Math.round(performance.now())} y=${Math.round(scrollY)}`);
      }, true);
    }
  });
  stops.set(name, async () => [
    page.url(), await page.evaluate(() => [...window.touches.slice(-8), `selected: ${getSelection().toString().length}`]).catch((error) => error.message),
  ]);
  await page.goto(base);
  await page.evaluate((book) => {
    localStorage.setItem('shamela-reader.onboarded', '1');
    localStorage.setItem('shamela-reader.catalogOffered', '1');
    localStorage.setItem(`shamela-reader.reading-mode.${book}`, 'reading');
  }, BOOK);
  await page.reload();
  await page.getByText('No books yet').waitFor();
  for (const [store, rows] of Object.entries(ROWS)) await idb(page, 'put', store, rows);
  await open();
  await context.setOffline(true);

  // No key, no network: one paragraph, two taps.
  await block(RULING).tap();
  await line(RULING).waitFor();
  is('no key, no network: the paragraph opens, and can be saved', await said(RULING), ['Save masʾala']);
  is('  the button is a finger high', await line(RULING).getByRole('button').evaluate((button) => button.offsetHeight >= 44), true);
  await line(RULING).getByRole('button').tap();
  await sheet.waitFor();
  is('the sheet: that paragraph, a ruling', await listed(), [[RULING, 'Ruling']]);
  is('  nothing to type in', await page.evaluate(() => [
    document.querySelectorAll('[role=dialog] :is(input, textarea, select, [contenteditable])').length, document.activeElement?.matches('input, textarea, [contenteditable]'),
  ]), [0, false]);
  is('  no heading or book end is offered as more of it', [await inSheet('Add previous').count(), await inSheet('Add next').count()], [0, 1]);
  await shot('01-sheet');
  await inSheet('Save').tap();
  await sheet.waitFor({ state: 'detached' });
  await line(RULING).getByText('Saved').waitFor();
  is('saved: said under the paragraph', await said(RULING), ['Saved · asked tomorrow']);
  const [first] = await cards();
  is('  the row', { ...first, id: '', createdAt: 0, updatedAt: first.updatedAt - first.createdAt }, {
    id: '', question: { text: 'باب سقي البستان: يسقى النخل مرة…', from: 'heading' }, shamelaId: NUMBER, bookTitle: TITLE, chapter: 'باب سقي البستان:',
    volume: 1, printPage: 41, paragraphs: [{ blockId: idOf(RULING), text: PARAGRAPHS[RULING][1], role: 'ruling' }],
    answers: [], setAside: false, createdAt: 0, updatedAt: 0,
  });
  await page.waitForTimeout(700);
  await block(0).tap();
  await block(NOTE).tap();
  await page.waitForTimeout(700);
  is('a heading and a footnote: nothing to save', [await line(0).count(), await line(NOTE).count()], [0, 0]);

  // A verse alone.
  await block(VERSE).tap();
  await line(VERSE).getByRole('button').tap();
  is('a verse starts as evidence, and is no masʾala alone', [await listed(), await inSheet('Save').isDisabled()], [[[VERSE, 'Evidence']], true]);
  await sheet.getByRole('radio', { name: 'Ruling' }).tap();
  is('  until it is marked the ruling', [await listed(), await inSheet('Save').isDisabled()], [[[VERSE, 'Ruling']], false]);
  await inSheet('Close').tap();
  await sheet.waitFor({ state: 'detached' });
  is('closed: nothing saved', (await cards()).length, 1);

  // With a key and the network: under a translation, several paragraphs.
  await context.setOffline(false);
  await page.evaluate(() => localStorage.setItem('shamela-reader.gemini-api-key', 'not-a-real-key'));
  await open();
  await idb(page, 'put', 'settings', [{ ...(await idb(page, 'all', 'settings'))[0], key: 'app', translateAhead: 0 }]);
  await open();
  await block(MORE).tap();
  await page.locator(`[data-quick-translation="${idOf(MORE)}"]`).getByText('An invented book').waitFor();
  is('under a translation', await page.evaluate(([a, b]) =>
    document.querySelector(a).getBoundingClientRect().bottom <= document.querySelector(b).getBoundingClientRect().bottom - 44,
  [`[data-quick-translation="${idOf(MORE)}"]`, `[data-masala="${idOf(MORE)}"]`]), true);
  is('  the paragraphs below do not run into it', await page.evaluate(([a, b]) =>
    document.querySelector(a).getBoundingClientRect().bottom <= document.querySelector(b).getBoundingClientRect().top + 1,
  [`[data-masala="${idOf(MORE)}"]`, `p[data-block-id="${idOf(NOTE)}"]`]), true);
  await line(MORE).evaluate((element) => element.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(300);
  await shot('02-button');
  const requests = asked.length;
  await line(MORE).getByRole('button').tap();
  await inSheet('Add previous').tap();
  await inSheet('Add previous').tap();
  await inSheet('Add next').tap();
  is('three added: in the book’s order, the footnote passed over', await listed(), [[RULING, 'Ruling'], [VERSE, 'Evidence'], [MORE, 'Ruling'], [LAST, 'Ruling']]);
  is('  and a heading ends it', [await inSheet('Add previous').count(), await inSheet('Add next').count()], [0, 0]);
  is('  only the two ends can be removed', await inSheet('Remove').count(), 2);
  await inSheet('Remove').last().tap();
  is('  one removed', [(await listed()).length, await inSheet('Add next').count()], [3, 1]);
  await sheet.locator('[data-masala-paragraph]').first().scrollIntoViewIfNeeded();
  await shot('03-sheet-three');
  await inSheet('Save').tap();
  await sheet.waitFor({ state: 'detached' });
  await line(MORE).getByText('Saved').waitFor();
  is('stored in order, with what each is', (await cards())[1].paragraphs.map(({ blockId, role }) => [blockId, role]), [
    [idOf(RULING), 'ruling'], [idOf(VERSE), 'evidence'], [idOf(MORE), 'ruling'],
  ]);
  is('  saving translated nothing, and Gemini out of reach leaves the heading', [asked.length - requests, (await cards())[1].question.from], [0, 'heading']);
  await page.waitForTimeout(300);
  await shot('04-saved');

  // Another chapter's heading, then a reload.
  await block(OTHER).tap();
  await line(OTHER).getByRole('button').tap();
  await inSheet('Save').tap();
  await line(OTHER).getByText('Saved').waitFor();
  is('another chapter: its own heading and page', (({ question, printPage }) => [question.text, printPage])((await cards())[2]), ['باب الحصاد: يجمع الثمر عند…', 42]);
  await open();
  await block(RULING).tap();
  await line(RULING).waitFor();
  is('after a reload, a paragraph in two cards: both', await said(RULING), [
    'Saved · asked tomorrow · باب سقي البستان: يسقى النخل مرة…', 'Saved · asked tomorrow · باب سقي البستان: يسقى النخل مرة…',
  ]);

  // The card, and delete.
  await line(RULING).getByRole('button').last().tap();
  await sheet.waitFor();
  is('the card: its question and paragraphs, and no notice', [await sheet.locator('[lang=ar]').allTextContents(), await sheet.getByText('These are the').count()], [
    ['باب سقي البستان: يسقى النخل مرة…', ...[RULING, VERSE, MORE].map((n) => PARAGRAPHS[n][1])], 0,
  ]);
  await shot('05-card');
  const where = await inSheet('Delete…').boundingBox();
  await inSheet('Delete…').tap();
  await shot('06-delete');
  await page.touchscreen.tap(where.x + where.width / 2, where.y + where.height / 2);
  await inSheet('Delete…').waitFor();
  is('Delete, and again in the same place: that is Keep', (await cards()).length, 3);
  await inSheet('Delete…').tap();
  await inSheet('Delete').tap();
  await sheet.waitFor({ state: 'detached' });
  is('deleted: that card alone', [(await cards()).length, await said(RULING)], [2, ['Saved · asked tomorrow']]);

  // The book's words changed; moved; gone.
  const rowOf = (n, text) => ({ ...ROWS.blocks[n], text });
  const cardSays = async (n) => {
    await open();
    if (!(await line(n).count())) await block(n).tap();
    await line(n).getByRole('button').first().tap();
    await sheet.waitFor();
    const notices = [await sheet.getByText('have changed since').count(), await sheet.getByText('No longer found').count()];
    const words = await sheet.locator('[lang=ar]').last().textContent();
    await inSheet('Close').tap();
    await sheet.waitFor({ state: 'detached' });
    return [notices, words === PARAGRAPHS[RULING][1]];
  };
  await idb(page, 'put', 'blocks', [rowOf(RULING, 'يسقى النخل مرة كل يومين في الصيف.')]);
  is('the book’s words changed: said, and the words saved are shown', await cardSays(RULING), [[1, 0], true]);
  await idb(page, 'put', 'blocks', [rowOf(LAST, PARAGRAPHS[RULING][1])]);
  is('the words now in another paragraph: the card is under that one, with no notice', await cardSays(LAST), [[0, 0], true]);
  await block(RULING).tap();
  await line(RULING).waitFor();
  is('  and not under the first', await said(RULING), ['Save masʾala']);

  // Gemini's question, for a card just saved and for the two that wait since it was out of reach.
  // Of the harvest too, whose passage has no النخل: that card gets a question in its own words.
  wording = 'How often are young النخل watered?';
  await open();
  await block(MORE).tap();
  await line(MORE).getByRole('button').tap();
  await inSheet('Add previous').tap();
  await inSheet('Save').tap();
  await sheet.waitFor({ state: 'detached' });
  const deadline = Date.now() + 15_000;
  while ((await cards()).some((card) => card.question.from !== 'model') && Date.now() < deadline) await page.waitForTimeout(100);
  is('Gemini’s question: on the card just saved, and on those saved before; no edit', (await cards()).map((card) => [card.question.text, card.question.from, card.updatedAt === card.createdAt]),
    [wording, HARVEST_WORDING, wording].map((text) => [text, 'model', true]));
  is('  one request each, the key not in the address', [questions.length, questions.some(({ url }) => url.includes('not-a-real-key'))], [3, false]);
  const sent = questions.map(({ body }) => body).find((body) => body.includes(PARAGRAPHS[MORE][1]));
  is('  the verse was cut out of what was sent', [sent.includes('والدليل: […]'), questions.some(({ body }) => body.includes('هنا موضع الآية'))], [true, false]);
  await line(MORE).getByRole('button').tap();
  await sheet.waitFor();
  is('  on its card without opening the book again, and said whose it is', [await sheet.locator('[data-masala-question]').textContent(), await sheet.getByText('Question by Gemini').count()], [wording, 1]);
  is('  read from the left', await sheet.locator('[data-masala-question]').evaluate((element) => getComputedStyle(element).direction), 'ltr');
  await shot('07-question');
  page.once('dialog', (dialog) => dialog.dismiss());
  await inSheet('Edit question').tap();
  is('Edit question, cancelled: as it was', (await cards()).at(-1).question.from, 'model');
  page.once('dialog', (dialog) => dialog.accept('When are they watered?'));
  await inSheet('Edit question').tap();
  await sheet.getByText('When are they watered?').waitFor();
  is('  worded by the owner: an edit, and no longer Gemini’s', [
    (await cards()).at(-1).question, (await cards()).at(-1).updatedAt > (await cards()).at(-1).createdAt, await sheet.getByText('Question by Gemini').count(),
  ], [{ text: 'When are they watered?', from: 'owner' }, true, 0]);
  await inSheet('Close').tap();
  await sheet.waitFor({ state: 'detached' });

  is('nothing is wider than the screen', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.getByRole('button', { name: 'Study', exact: true }).tap();
  is('Study: nothing', await page.locator('[data-masala]').count(), 0);
  await context.close();
}

/** What each run can still say of its page when it stops. */
const stops = new Map();
const own = process.env.VERIFY_URL
  ? null
  : await preview({ preview: { port: 4183, strictPort: false }, logLevel: 'warn' });
const base = process.env.VERIFY_URL ?? own.resolvedUrls.local[0];
const browser = await chromium.launch();
try {
  await Promise.all([['960x600', { width: 960, height: 600 }], ['600x960', { width: 600, height: 960 }]]
    .flatMap(([size, viewport]) => ['light', 'dark'].map((theme) =>
      run(browser, base, `${size}-${theme}`, viewport, theme).catch(async (error) => {
        check(`${size}-${theme}`, 'ran to its end', error.message, null);
        console.log('        last touches', JSON.stringify(await stops.get(`${size}-${theme}`)?.(), null, 1));
      }))));
} finally {
  await browser.close();
  await own?.close();
}

console.log(`\nScreenshots in ${OUT}`);
console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'} — ${checks - failures}/${checks} checks passed\n`);
process.exit(failures === 0 ? 0 : 1);
