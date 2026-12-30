// Review, the masāʾil due today asked one at a time (docs/plans/masala-cards.md,
// PR 3), checked in a real browser at the tablet's two sizes, light and dark.
//
//   npm run verify:masala-review
//   VERIFY_URL=http://localhost:4173/ node scripts/verify-masala-review.mjs   (against a running build)
//
// What it drives, with the network off and no key, on invented books and cards
// written straight into IndexedDB:
//   - the Library's "Review · n": there when cards are due, and only then;
//   - a card: the question alone, then the ruling, then the evidence, a stored
//     translation, the next date on each button, and nothing to type in;
//   - each answer stored as given; a double tap neither grades nor skips; a
//     forgotten card asked once more at the end; leaving half-way and coming back;
//   - "Open in the book": the paragraph under the header, and "Back to review"
//     and Back both return to the card as it was left;
//   - a book whose words changed, and a book that is gone;
//   - the 20 a day, and how many wait.
//
// The dates and the order are `npm run verify:masala`. Screenshots go to
// .verify/masala-review/<profile>/ (gitignored). Every sentence is invented, so
// they may be published with a PR.
//
// Not seen here: Android's own Back and keyboard, and a finger on the glass.

import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { preview } from 'vite';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, '.verify/masala-review');
const DAY = 86_400_000;
const NUMBER = 883002;
const BOOK = `shamela-${NUMBER}`;
const TITLE = 'كتاب البستان المخترع';
const FILLER = 'هذه جملة مخترعة عن ترتيب الأدوات في مخزن البستان، تطيل الصفحة ولا تذكر حكما، ثم تقول إن السلة النظيفة توضع مقلوبة حتى تجف.';

// Paragraph `n` is block `n`; the cards' own stand far down, so that opening one must scroll.
const RULING = 30;
const VERSE = 31;
const SECOND = 40;
const TEXTS = Array.from({ length: 60 }, (_, n) => `${n + 1}. ${FILLER}`);
TEXTS[RULING] = 'يسقى النخل مرة كل يوم في الصيف، ومرتين إذا اشتد الحر، ولا يسقى بعد المطر إلا أن تجف التربة.';
// Not a verse, and it says so.
TEXTS[VERSE] = 'والدليل: (هنا موضع الآية في هذا الكتاب المخترع وليست هذه الكلمات بآية)';
TEXTS[SECOND] = 'يجمع الثمر عند الغروب إذا نضج أكثره، ويترك ما لم ينضج إلى الأسبوع التالي.';
const idOf = (n) => `${BOOK}:p1:${n}`;
const ENGLISH = 'Palms are watered once a day in summer. (An invented book.)';
const bookRow = {
  id: BOOK, shamelaId: NUMBER, title: TITLE, author: 'مؤلف تجريبي', publisher: '', edition: '', volumeCount: 1, category: '',
  structureProfile: 'generic', importedAt: 1, importStatus: 'complete', totalPages: 1, fetchedPages: 1, volumeStarts: [1],
  hadithCollection: null, role: 'reading',
};
const blockRow = (n, text = TEXTS[n]) => ({
  id: idOf(n), bookId: BOOK, pageId: `${BOOK}:p1`, order: n, type: 'body', text, normalized: text, contentHash: `invented-${n}`,
  hadithNumber: null, tocNodeId: null, anchor: null, spans: [],
});
const translation = {
  id: 'quick-1', kind: 'translation', bookId: BOOK, startBlockId: idOf(RULING), startOffset: 0, endBlockId: idOf(RULING), endOffset: TEXTS[RULING].length,
  sourceText: TEXTS[RULING], segments: [{ type: 'prose', arabic: TEXTS[RULING], english: ENGLISH }], profileId: 'default', promptVersion: 1,
  glossaryHash: '', providerId: 'gemini', model: 'invented-model', cacheKey: 'invented', status: 'complete', createdAt: 1, updatedAt: 1, order: RULING,
};
const now = Date.now();
/** A card saved `days` ago. */
const cardRow = (id, days, question, paragraphs, extra = {}) => ({
  id, question: { text: question, from: 'heading' }, shamelaId: NUMBER, bookTitle: TITLE, chapter: 'باب سقي البستان', volume: 1, printPage: 41,
  paragraphs, answers: [], setAside: false, createdAt: now - days * DAY, updatedAt: now - days * DAY, ...extra,
});
const paragraph = (n, role = 'ruling') => ({ blockId: idOf(n), text: TEXTS[n], role });
const WATERING = 'باب سقي البستان: يسقى النخل مرة…';
const HARVEST = 'باب الحصاد: يجمع الثمر عند…';
const GONE = 'باب التقليم: تقلم الشجرة في…';
const GONE_TEXT = 'تقلم الشجرة في الخريف بعد سقوط الورق.';
const CARDS = [
  cardRow('watering', 9, WATERING, [paragraph(RULING), paragraph(VERSE, 'evidence')]),
  cardRow('harvest', 8, HARVEST, [paragraph(SECOND)]),
  cardRow('gone', 7, GONE, [{ blockId: 'shamela-883003:p1:0', text: GONE_TEXT, role: 'ruling' }], { shamelaId: 883003, bookTitle: 'كتاب محذوف مخترع' }),
  cardRow('new', 0, 'لم يحن وقتها', [paragraph(1)]),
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
      if (op === 'clear') tx.objectStore(store).clear();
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
  const asked = [];
  // What Gemini words a question as, at the end of the run. Null: nothing is reached.
  let wording = null;
  await page.route((url) => !url.href.startsWith(base), (route) => {
    asked.push(route.request().url());
    if (wording === null || !route.request().url().includes('generativelanguage')) return route.abort();
    return route.fulfill({
      status: 200,
      headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' },
      body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ question: wording }) }] }, finishReason: 'STOP' }], usageMetadata: {} }),
    });
  });
  const shot = (file) => page.screenshot({ path: join(dir, `${file}.png`) });
  const button = (label) => page.getByRole('button', { name: label, exact: true });
  const grade = (label) => page.getByRole('group', { name: 'How did it go?' }).getByRole('button', { name: label });
  const review = page.getByRole('link', { name: /^Review/ });
  const card = page.locator('[data-review-card]');
  const cardNow = async () => ((await card.count()) ? card.getAttribute('data-review-card') : null);
  const words = () => card.locator('[lang=ar]').allTextContents();
  const answersOf = async (id) => (await idb(page, 'all', 'masalaCards')).find((row) => row.id === id).answers.map(({ grade: given, again }) => given + (again ? '*' : ''));
  const until = (id) => page.waitForFunction((wanted) => (document.querySelector('[data-review-card]')?.getAttribute('data-review-card') ?? null) === wanted, id);
  /** A new set of buttons takes no tap at first. */
  const settle = () => page.waitForTimeout(500);
  const reveal = async () => {
    await settle();
    await button('Show answer').tap();
    await grade('Forgot').waitFor();
    await settle();
  };
  const library = async () => {
    await page.getByRole('link', { name: 'Library', exact: true }).first().tap();
    await page.getByText('New folder').waitFor();
    await page.waitForTimeout(200);
  };

  await page.goto(base);
  await page.evaluate(() => {
    localStorage.setItem('shamela-reader.onboarded', '1');
    localStorage.setItem('shamela-reader.catalogOffered', '1');
  });
  await page.reload();
  await page.getByText('No books yet').waitFor();
  await idb(page, 'put', 'books', [bookRow]);
  await idb(page, 'put', 'pages', [{ id: `${BOOK}:p1`, bookId: BOOK, pageIndex: 1, volume: 1, printPage: 41, rawHtml: '', fetchedAt: 1 }]);
  await idb(page, 'put', 'blocks', TEXTS.map((_, n) => blockRow(n)));
  await idb(page, 'put', 'quickTranslations', [translation]);
  await idb(page, 'put', 'masalaCards', [CARDS[3]]);
  await page.goto(`${base}#/`);
  await page.reload();
  await page.getByText('New folder').waitFor();
  await page.waitForTimeout(300);
  is('a card saved today is not due: no Review in the Library', await review.count(), 0);
  await idb(page, 'put', 'masalaCards', CARDS);
  await page.reload();
  await review.waitFor();
  is('three due', await review.textContent(), 'Review · 3');
  is('  the top bar keeps its three buttons on one line', await page.locator('header').first().evaluate((bar) => {
    const tops = [...bar.querySelectorAll('a')].map((link) => Math.round(link.getBoundingClientRect().top));
    return [tops.length, new Set(tops).size, bar.scrollWidth <= bar.clientWidth];
  }), [3, 1, true]);
  await shot('01-library');
  // Read before the network goes, as the installed app has them: the cards are drawn in the reader's font.
  await page.evaluate(() => Promise.all([document.fonts.load("20px 'Amiri'", 'باب'), document.fonts.load("600 20px 'Amiri'", 'باب')]));
  await context.setOffline(true);

  // The question.
  await review.tap();
  await until('watering');
  is('the most overdue first: its question alone', await words(), [WATERING]);
  is('  no answer, date or way to the book yet', [await grade('Forgot').count(), await button('Open in the book').count(), await page.getByText(TEXTS[RULING]).count()], [0, 0, 0]);
  is('  nothing to type in', await page.locator('input, textarea, select, [contenteditable]').count(), 0);
  await page.waitForTimeout(400);
  await shot('02-question');

  // Its answer. A double tap only shows it.
  await settle();
  await button('Show answer').dblclick();
  await grade('Forgot').waitFor();
  await page.waitForTimeout(200);
  is('a double tap on Show answer grades nothing', [await cardNow(), await answersOf('watering')], ['watering', []]);
  is('the ruling, and not yet the evidence', [await words(), await page.getByText(TEXTS[VERSE]).count()], [[WATERING, TEXTS[RULING]], 0]);
  is('  its book, volume and page', [await card.getByText(TITLE).count(), await card.getByText('ج١ ص٤١').count()], [1, 1]);
  is('  the next date on each button', await page.getByRole('group').getByRole('button').evaluateAll((all) => all.map((b) => [...b.children].map((line) => line.textContent))), [
    ['Forgot', 'tomorrow'], ['Partly', 'tomorrow'], ['Knew it', 'in 3 days'],
  ]);
  is('  a finger high', await page.getByRole('group').getByRole('button').evaluateAll((all) => all.every((b) => b.offsetHeight >= 44)), true);
  await shot('03-answer');
  is('a stored translation: closed until tapped', await page.getByText(ENGLISH).count(), 0);
  await button('Show translation').tap();
  await page.getByText(ENGLISH).waitFor();
  await button('Show evidence').tap();
  is('the evidence, when asked for', (await words()).includes(TEXTS[VERSE]), true);
  await page.waitForTimeout(200);
  is('  on the screen', await page.evaluate((text) => {
    const shown = [...document.querySelectorAll('[data-review-card] [lang=ar]')].find((element) => element.textContent === text).getBoundingClientRect();
    return shown.bottom <= document.querySelector('footer').getBoundingClientRect().top + 1;
  }, TEXTS[VERSE]), true);
  await shot('04-evidence');

  // To the book, and back, both ways.
  const inPlace = async (n) => {
    const block = page.locator(`p[data-block-id="${idOf(n)}"]`);
    await block.waitFor();
    await page.waitForTimeout(700);
    return block.evaluate((element) => {
      const top = element.getBoundingClientRect().top - document.querySelector('header').getBoundingClientRect().bottom;
      return top > -2 && top < 80;
    });
  };
  const asLeft = async () => [await cardNow(), (await words()).includes(TEXTS[VERSE]), await answersOf('watering')];
  await button('Open in the book').tap();
  is('Open in the book: the paragraph, under the header', await inPlace(RULING), true);
  is('  Back to review, in the Library button’s place', [await button('Back to review').count(), await page.getByRole('link', { name: '← Library' }).count()], [1, 0]);
  await shot('05-book');
  await button('Back to review').tap();
  await until('watering');
  is('Back to review: the card, as it was left', await asLeft(), ['watering', true, []]);
  await button('Open in the book').tap();
  await inPlace(RULING);
  await page.goBack();
  await until('watering');
  is('the browser’s Back: the same', await asLeft(), ['watering', true, []]);
  await context.setOffline(false);
  await page.reload();
  await until('watering');
  await context.setOffline(true);
  is('  and after a reload', await asLeft(), ['watering', true, []]);

  // The clock put on by a day: the tab came back, or was opened again.
  await page.clock.install({ time: Date.now() + DAY });
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await button('Show answer').waitFor();
  is('left open overnight: the new day begins with a question, its answer closed', [await cardNow(), await words()], ['watering', [WATERING]]);
  await reveal();
  await page.clock.setSystemTime(Date.now());
  await context.setOffline(false);
  await page.reload();
  await until('watering');
  await context.setOffline(true);
  is('  and a card left open on another day is a question again', [await button('Show answer').count(), await grade('Forgot').count()], [1, 0]);
  await reveal();

  // Forgot, by a double tap; then leave half-way.
  await settle();
  await grade('Forgot').dblclick();
  await until('harvest');
  await page.waitForTimeout(200);
  is('a double tap on Forgot: one answer, and the next card’s question', [await answersOf('watering'), await words()], [['forgot'], [HARVEST]]);
  await reveal();
  is('no evidence on this card: none offered', await button('Show evidence').count(), 0);
  await library();
  is('left half-way: what is still to ask, the forgotten one again included', await review.textContent(), 'Review · 3');
  await review.tap();
  await until('harvest');
  is('  Review opened anew: a question again', [await words(), await button('Show answer').count()], [[HARVEST], 1]);

  // Its words changed in the book meanwhile.
  await library();
  await idb(page, 'put', 'blocks', [blockRow(SECOND, 'يجمع الثمر عند الفجر.')]);
  await review.tap();
  await until('harvest');
  await reveal();
  await card.getByText('have changed since').waitFor();
  is('the book’s words changed: said, and the words saved are shown', [(await words()).at(-1), await button('Open in the book').count()], [TEXTS[SECOND], 1]);
  await grade('Knew it').tap();

  // A book that is gone.
  await until('gone');
  await reveal();
  is('the book is gone: said, and the card is asked all the same', [
    await card.getByText('not in the library').count(), (await words()).at(-1), await button('Open in the book').count(),
  ], [1, GONE_TEXT, 0]);
  await grade('Partly').tap();

  // The forgotten one, once more.
  await until('watering');
  is('forgotten: asked once more at the end', await card.getByText('Asked once more').count(), 1);
  await reveal();
  is('  with no dates to choose by', await page.getByRole('group').getByRole('button').allTextContents(), ['Forgot', 'Partly', 'Knew it']);
  await grade('Forgot').tap();
  await page.getByText('Nothing left to ask today').waitFor();
  is('  and not a third time', [await answersOf('watering'), await answersOf('harvest'), await answersOf('gone')], [['forgot', 'forgot*'], ['knew'], ['partly']]);
  await shot('06-done');
  is('an answer is no edit', (await idb(page, 'all', 'masalaCards')).every((row) => row.updatedAt === row.createdAt), true);
  await library();
  is('the Library: no Review', await review.count(), 0);
  is('nothing was sent', asked, []);

  // A book opened from the Library is not from Review.
  await page.getByRole('link', { name: TITLE }).or(page.getByText(TITLE)).first().tap();
  await page.locator('p[data-block-id]').first().waitFor();
  is('the book from the Library: its own way back', [await page.getByRole('link', { name: '← Library' }).count(), await button('Back to review').count()], [1, 0]);

  // Twenty a day.
  await idb(page, 'clear', 'masalaCards');
  await idb(page, 'put', 'masalaCards', Array.from({ length: 23 }, (_, n) => cardRow(`many-${n}`, 40 - n, `سؤال مخترع ${n + 1}`, [paragraph(n + 1)])));
  await page.getByRole('link', { name: '← Library' }).tap();
  await review.waitFor();
  is('23 due: 20 today', await review.textContent(), 'Review · 20');
  await review.tap();
  await until('many-0');
  is('  and it says that 3 wait', await page.getByText('20 to ask today · 3 more wait for another day').count(), 1);

  // Gemini's question. The first one copies the book, and is refused.
  const watering = async () => (await idb(page, 'all', 'masalaCards')).find((row) => row.id === 'watering');
  const waiting = async (done) => {
    const deadline = Date.now() + 15_000;
    while (!done(await watering()) && Date.now() < deadline) await page.waitForTimeout(100);
  };
  const another = card.getByRole('button', { name: 'Another question' });
  await reveal();
  is('no key: no other question is offered', [await another.count(), await button('Edit question').count()], [0, 1]);
  await library();
  await idb(page, 'clear', 'masalaCards');
  await idb(page, 'put', 'masalaCards', [CARDS[0]]);
  // Looked through for its verses when half of it was there, as a book opened during its import is. Until all of it is, nothing is sent.
  await idb(page, 'put', 'books', [{ ...bookRow, nameIndexSize: 0, importStatus: 'in-progress' }]);
  await idb(page, 'put', 'entities', [{
    id: `${BOOK}:e1`, bookId: BOOK, type: 'quran', startBlockId: idOf(VERSE), startOffset: 9, endBlockId: idOf(VERSE), endOffset: TEXTS[VERSE].length,
    text: TEXTS[VERSE].slice(9), matchQuality: 'unresolved', reference: null,
  }]);
  wording = 'What if يسقى النخل مرة كل يوم?';
  asked.length = 0;
  await context.setOffline(false);
  // A shared chapter first: its page asks for no card's question.
  await page.goto(`${base}#/share/none/none`);
  await page.evaluate(() => localStorage.setItem('shamela-reader.gemini-api-key', 'not-a-real-key'));
  await page.reload();
  await page.waitForTimeout(1500);
  is('in a shared chapter: nothing is asked of Gemini', asked.filter((url) => url.includes('generativelanguage')), []);
  await page.goto(`${base}#/review`);
  await until('watering');
  await page.waitForTimeout(1500);
  is('a book whose import has not finished: nothing of it is sent', asked.filter((url) => url.includes('generativelanguage')), []);
  await idb(page, 'put', 'books', [{ ...bookRow, nameIndexSize: 0 }]);
  await page.reload();
  await until('watering');
  await waiting((row) => row.question.refused);
  is('a question that copies the book: refused, the heading stays', (await watering()).question, { text: WATERING, from: 'heading', refused: true });
  asked.length = 0;
  await page.reload();
  await until('watering');
  await page.waitForTimeout(1000);
  is('  and it is not asked for at each opening', asked, []);
  is('  nor is another offered before the answer', await another.count(), 0);
  wording = 'How often are النخل watered in summer?';
  await reveal();
  await another.tap();
  const question = card.locator('[data-masala-question]');
  await question.waitFor();
  is('Another question: shown, labelled, one request', [await question.textContent(), await card.getByText('Question by Gemini').count(), asked.length], [wording, 1, 1]);
  is('  with its chapter now under it', await card.getByText('باب سقي البستان').count(), 1);
  is('  stored, as the owner’s change', [(await watering()).question.from, (await watering()).updatedAt > CARDS[0].updatedAt], ['model', true]);
  await card.getByRole('button', { name: 'Another question' }).scrollIntoViewIfNeeded();
  await shot('07-another');
  await another.tap();
  await card.getByRole('alert').waitFor();
  is('  the same one again: said, and the question stays', [await card.getByRole('alert').textContent(), await question.textContent()], [
    'No other question: Gemini’s could not be used: it is the same question again', wording,
  ]);
  wording = null;
  await another.tap();
  await card.getByText('Could not reach').waitFor();
  is('  no network: said, and the card can still be graded', await grade('Knew it').isEnabled(), true);
  page.once('dialog', (dialog) => dialog.accept('كم مرة يسقى النخل؟'));
  await button('Edit question').tap();
  await card.getByText('كم مرة يسقى النخل؟').waitFor();
  is('Edit question: the owner’s words, in Arabic as well', (await watering()).question, { text: 'كم مرة يسقى النخل؟', from: 'owner' });
  await grade('Knew it').tap();
  await page.getByText('Nothing left to ask today').waitFor();
  is('  and the answer beside it', [(await watering()).question.from, await answersOf('watering')], ['owner', ['knew']]);
  is('nothing is wider than the screen', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await context.close();
}

const own = process.env.VERIFY_URL
  ? null
  : await preview({ preview: { port: 4184, strictPort: false }, logLevel: 'warn' });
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
