// A shared matn and sharḥ, as a student opens it and as the owner publishes it
// (docs/plans/share-matn-sharh.md, PRs 4 and 5): the third part of `npm run verify:share`, on the build the second made.
//
//   node scripts/verify-share-pair.mjs      (after npm run verify:share once)
//
// The core part seals the invented garden books of matnSharhFixture.mjs into
// three files, `.verify/share-core/pair.json`: the first publish, one without a
// key, and an update that changes one paragraph. Here a fake proxy serves them
// and a fake Gemini answers, so nothing leaves this machine. Two things are
// looked at most: that a tap is paid for by the sealed key and never by the
// student's own, and that the sealed key is written nowhere.
//
// The student has an app of their own here, with a key and another prompt: the
// case where the wrong key could be spent without anyone seeing it.

import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { preview } from 'vite';
import worker from '../proxy/worker.js';
import { inventedHadith, LATER, ONE, QUOTED, paragraphOf, READ_BOOKS, READ_MATN, READ_SHARH, rowsOf, TWO, UNSURE } from './matnSharhFixture.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, '.verify/share-pair');
const DIST = join(ROOT, '.verify/share-dist');
const PROXY_BASE = 'https://proxy.example.test';
const OWN_KEY = 'not-a-real-key-of-the-student';
const TOKEN = 'verify-pair-fake-publish-token-0001';

const { id: SHARE, key: KEY, reader, files } = JSON.parse(readFileSync(join(ROOT, '.verify/share-core/pair.json'), 'utf8'));
const SEALED = reader.geminiKey;

let checks = 0;
let failures = 0;
function check(name, label, actual, expected) {
  checks++;
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(ok ? `  ok    [${name}] ${label}` : `  FAIL  [${name}] ${label}\n        expected ${JSON.stringify(expected)}\n        actual   ${JSON.stringify(actual)}`);
}

const json = (body, status = 200) => ({
  status, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify(body),
});
/** Gemini's answer to one paragraph, as its stream sends it. */
const translated = (arabic, english, finishReason = 'STOP', type = 'prose') => ({
  status: 200,
  headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*' },
  body: `data: ${JSON.stringify({
    candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify([{ type, arabic, english }]) }] }, finishReason }],
    usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
  })}\n\n`,
});
const fatha = (text) => text.replace(/([\u0621-\u064A])/g, '$1\u064E');
const vowelled = (texts) => json({
  candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(texts.map(fatha)) }] }, finishReason: 'STOP' }],
  usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
});

/** Every row of every store, by store, and localStorage: what a visit left behind. */
const leftBehind = (page) => page.evaluate(async () => {
  const db = await new Promise((ok, fail) => {
    const request = indexedDB.open('shamela-reader');
    request.onsuccess = () => ok(request.result);
    request.onerror = () => fail(request.error);
  });
  const stores = {};
  for (const name of db.objectStoreNames) {
    stores[name] = await new Promise((ok, fail) => {
      const request = db.transaction(name, 'readonly').objectStore(name).getAll();
      request.onsuccess = () => ok(request.result);
      request.onerror = () => fail(request.error);
    });
  }
  db.close();
  return { stores, local: { ...localStorage }, session: { ...sessionStorage } };
});

async function student(browser, base, { name, viewport, colorScheme }) {
  const dir = join(OUT, name);
  mkdirSync(dir, { recursive: true });
  const is = (label, actual, expected) => check(name, label, actual, expected);
  const context = await browser.newContext({
    viewport, colorScheme, hasTouch: true, isMobile: true, deviceScaleFactor: 2, serviceWorkers: 'block', locale: 'en-US',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const said = [];
  page.on('console', (message) => said.push(message.text()));
  page.on('pageerror', (error) => is('no error on the page', error.message, null));

  let served = 'first';
  let fetched = 0;
  let answer = null;
  let tapped = '';
  /** Each request to Gemini: the key it was paid with, and what it held. */
  const asked = [];
  const outside = [];
  await page.route((url) => !url.href.startsWith(base) || url.pathname.includes('/shares/'), async (route) => {
    const request = route.request();
    const url = request.url();
    if (url.startsWith(`${PROXY_BASE}/shares/`)) {
      fetched++;
      return route.fulfill({
        status: 200, body: Buffer.from(files[served], 'base64'),
        headers: { 'content-type': 'application/octet-stream', 'access-control-allow-origin': '*' },
      });
    }
    if (!url.includes('generativelanguage')) {
      outside.push(url.split('?')[0]);
      return route.abort();
    }
    if (request.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    }
    const vowels = url.includes(':generateContent');
    asked.push({ key: request.headers()['x-goog-api-key'], inUrl: url.includes(SEALED), vowels, body: request.postData() ?? '' });
    if (answer) return route.fulfill(answer);
    if (vowels) return route.fulfill(vowelled(JSON.parse(request.postDataJSON().contents[0].parts[0].text)));
    return route.fulfill(translated(tapped, `English number ${asked.filter((one) => !one.vowels).length}`));
  });

  const shot = (file) => page.screenshot({ path: join(dir, `${file}.png`) });
  const idOf = (book, sheet, row) => `shamela-${book}:p${sheet}:${row}`;
  const block = (id) => page.locator(`p[data-block-id="${id}"]`);
  const line = (n) => page.locator(`[data-matn-sharh="${idOf(READ_MATN, 1, n)}"]`);
  const translation = (id) => page.locator(`[data-quick-translation="${id}"]`);
  const tap = async (id) => {
    tapped = await block(id).textContent();
    await block(id).tap();
  };
  const bring = async (id) => {
    for (let turn = 0; turn < 60 && !(await block(id).count()); turn++) {
      await page.mouse.wheel(0, 500);
      await page.waitForTimeout(80);
    }
    await block(id).evaluate((element) => element.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(700);
  };
  const underHeader = async (id) => {
    await block(id).waitFor();
    await page.waitForTimeout(700);
    return page.evaluate((wanted) => Math.abs(
      document.querySelector(`p[data-block-id="${wanted}"]`).parentElement.getBoundingClientRect().top - document.querySelector('header').getBoundingClientRect().bottom,
    ) <= 24, id);
  };
  const onScreen = (id) => block(id).evaluate((element) => {
    const { top, bottom } = element.getBoundingClientRect();
    return bottom > 0 && top < innerHeight;
  });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const books = page.getByRole('group', { name: 'Matn or Sharh' });
  const book = (which) => books.getByRole('button', { name: which, exact: true });
  const open = async () => {
    await page.goto(`${base}#/`);
    await page.goto(`${base}#/share/${SHARE}/${KEY}`);
    await books.waitFor();
    await page.waitForTimeout(700);
  };
  const matn = (n) => idOf(READ_MATN, 1, n);
  const M = `shamela-${READ_MATN}`;
  const S = `shamela-${READ_SHARH}`;

  await page.goto(base);
  await page.evaluate((key) => {
    localStorage.setItem('shamela-reader.onboarded', '1');
    localStorage.setItem('shamela-reader.catalogOffered', '1');
    localStorage.setItem('shamela-reader.gemini-api-key', key);
  }, OWN_KEY);
  await page.reload();
  await page.getByText('No books yet').waitFor();
  // The verse sheet's Compiled tab, which asks a model on the device's own key.
  await page.evaluate((entries) => new Promise((ok, fail) => {
    const request = indexedDB.open('shamela-reader');
    request.onerror = () => fail(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction(['settings', 'qulResources', 'qulEntries'], 'readwrite');
      tx.objectStore('settings').put({ key: 'app', compileEnabled: true });
      // An import of their own, whose English must not be the one shown.
      tx.objectStore('qulResources').put({ id: 'own', kind: 'hadith-json', name: 'own', fileName: 'own.json', byteSize: 0, entryCount: entries.length, format: 'json', importedAt: 1, collection: 'nawawi40' });
      for (const value of entries) tx.objectStore('qulEntries').put({ id: `own|nawawi40:${value.number}`, resourceId: 'own', key: `nawawi40:${value.number}`, value });
      tx.oncomplete = () => { db.close(); ok(); };
      tx.onerror = () => fail(tx.error);
    };
  }), inventedHadith('The English of the student’s own import.'));
  await page.reload();
  await page.getByText('No books yet').waitFor();

  // Opened.
  await page.goto(`${base}#/share/${SHARE}/${KEY}`);
  await block(matn(1)).waitFor();
  is('the link opens on the matn', [await book('Matn').getAttribute('aria-pressed'), await book('Sharh').getAttribute('aria-pressed')], ['true', 'false']);
  is('  no Study, no cards and no way to a library', [
    await page.getByRole('group', { name: 'Study or Reading' }).count(),
    await page.getByRole('button', { name: /cards/i }).count(),
    await page.getByRole('button', { name: /library/i }).count(),
  ], [0, 0, 0]);
  is('  nothing is wider than the screen', await fits(), true);
  is('  the title can be read', await page.locator('header p').first().evaluate((element) => element.scrollWidth <= element.clientWidth), true);
  is('  on a line of its own only on a phone', await page.evaluate(() => document.querySelector('header').offsetHeight) > 80, name === 'phone');
  await shot('1-matn');

  // A tap, on the sealed key.
  await bring(matn(TWO));
  await tap(matn(TWO));
  await translation(matn(TWO)).getByText('English number 1').waitFor();
  await translation(matn(TWO)).locator('[data-machine-vowelling]').waitFor();
  is('a tap: a translation, then the harakāt', asked.map((one) => one.vowels), [false, true]);
  is('  both paid by the sealed key, sent in no address', asked.map((one) => [one.key, one.inUrl]), [[SEALED, false], [SEALED, false]]);
  is('  with the owner’s prompt and glossary', [asked[0].body.includes(reader.profile.systemPrompt), asked[0].body.includes('the sealed palms')], [true, true]);
  is('  and no "Save masʾala": the cards are the owner’s', await page.locator('[data-masala]').count(), 0);
  await line(TWO).getByRole('button').tap();
  is('  its two notes', await line(TWO).locator('[data-sharh-note]').count(), 2);
  is('  nothing is wider than the screen', await fits(), true);
  await shot('2-translated');

  // To the note and back.
  await line(TWO).locator('[data-sharh-note]').nth(1).tap();
  const note = idOf(READ_SHARH, 1, 3);
  is('a note opens the sharḥ at its first line', await underHeader(note), true);
  is('  with Back to matn in place of the switch', [await page.getByRole('button', { name: 'Back to matn', exact: true }).count(), await books.count()], [1, 0]);
  await tap(note);
  await translation(note).getByText('English number 2').waitFor();
  await shot('3-note');
  await page.getByRole('button', { name: 'Back to matn', exact: true }).tap();
  is('Back to matn: the paragraph, its translation still there', [await underHeader(matn(TWO)), await translation(matn(TWO)).getByText('English number 1').count()], [true, 1]);

  // An uncertain note is said to be one, and nothing is asked.
  await bring(matn(UNSURE));
  await tap(matn(UNSURE));
  await line(UNSURE).getByText(/not certain/).first().waitFor();
  is('a place not certain is said, with no question to answer', await line(UNSURE).getByRole('button', { name: /^(Yes|No|Right|Wrong)/ }).count(), 0);
  await shot('4-not-certain');

  // A verse is marked, a name is not.
  const marked = (n) => block(matn(n)).locator('span, mark, button').count();
  await bring(matn(ONE));
  is('a verse is marked and a name is not', [(await marked(ONE)) > 0, await marked(ONE + 1)], [true, 0]);

  // The switch keeps a place in each book.
  await bring(matn(LATER));
  await page.waitForTimeout(1500);
  const steps = await page.evaluate(() => history.length);
  await book('Sharh').tap();
  await page.waitForFunction(() => document.querySelector('p[data-block-id^="shamela-881012:"]'));
  const far = idOf(READ_SHARH, 6, 3);
  await bring(far);
  await page.waitForTimeout(1500);
  await shot('5-sharh');
  await book('Matn').tap();
  await block(matn(LATER)).waitFor();
  await page.waitForTimeout(700);
  is('the switch: the matn where it was left', await onScreen(matn(LATER)), true);
  await book('Sharh').tap();
  await block(far).waitFor();
  await page.waitForTimeout(700);
  is('  and the sharḥ where it was', await onScreen(far), true);
  is('  leaving no steps for the browser’s Back', await page.evaluate(() => history.length), steps);
  await book('Matn').tap();
  await block(matn(LATER)).waitFor();
  is('all of this read the file once', fetched, 1);

  // Opened again another day.
  const before = asked.length;
  await open();
  is('opened again: the matn, where it was left', await onScreen(matn(LATER)), true);
  await bring(matn(LATER));
  await page.evaluate(() => scrollTo(0, 0));
  await bring(matn(TWO));
  if (!(await translation(matn(TWO)).count())) await tap(matn(TWO));
  await translation(matn(TWO)).getByText('English number 1').waitFor();
  await translation(matn(TWO)).locator('[data-machine-vowelling]').waitFor();
  is('  the translation and its harakāt, asked for once only', asked.length, before);

  // What fails, in a student's words.
  const failing = async (n, status, wording) => {
    answer = json({ error: { code: status, message: status === 400 ? 'API key not valid. Please pass a valid API key.' : 'out of quota', status: status === 400 ? 'INVALID_ARGUMENT' : 'RESOURCE_EXHAUSTED', details: status === 400 ? [{ reason: 'API_KEY_INVALID' }] : [] } }, status);
    if (status === 429) answer.headers['retry-after'] = '900';
    await bring(matn(n));
    await tap(matn(n));
    await translation(matn(n)).getByText(wording).waitFor({ timeout: 40_000 });
    is(`${status}: said without Settings or a key to add`, /settings|your key|api key/i.test(await translation(matn(n)).innerText()), false);
    answer = null;
  };
  await failing(30, 400, 'Whoever sent you the link can update it.');
  await shot('6-key-refused');
  await failing(31, 429, 'Try again in a minute.');
  await shot('7-too-many');
  tapped = paragraphOf(31);
  await translation(matn(31)).getByRole('button', { name: 'Retry' }).tap();
  await translation(matn(31)).getByText('English number').waitFor();
  is('Retry asks again', await translation(matn(31)).getByRole('button', { name: 'Retry' }).count(), 0);
  await bring(matn(ONE));
  await tap(matn(ONE));
  await translation(matn(ONE)).locator('[data-machine-vowelling]').waitFor();
  const verse = paragraphOf(ONE).split(' ')[0];
  const lastVowels = asked.findLast((one) => one.vowels).body;
  is('the verse in a paragraph is not sent for harakāt, the rest is', [lastVowels.includes(verse), lastVowels.includes(paragraphOf(ONE).split(' ')[1])], [false, true]);
  await translation(matn(ONE)).getByRole('button', { name: /1:1/ }).tap();
  await page.getByRole('button', { name: 'Tafsīr', exact: true }).or(page.getByText('(bundled)')).first().waitFor();
  is('  its sheet offers nothing on the student’s own key', await page.getByRole('button', { name: 'Compiled', exact: true }).count(), 0);
  await shot('8-verse');

  // A ḥadīth: the owner's published English, on the card and in its sheet.
  await page.keyboard.press('Escape');
  const PUBLISHED = 'The published English of the owner.';
  await bring(matn(QUOTED));
  answer = translated(paragraphOf(QUOTED), 'The model’s own English.', 'STOP', 'hadith');
  await tap(matn(QUOTED));
  await translation(matn(QUOTED)).getByText(PUBLISHED).waitFor();
  answer = null;
  const card = await translation(matn(QUOTED)).innerText();
  is('a ḥadīth: the English the link carries, not the model’s nor the student’s import’s', [card.includes('The model’s own'), card.includes('own import')], [false, false]);
  await shot('8b-hadith');
  await translation(matn(QUOTED)).getByRole('button', { name: /Forty 1/ }).tap();
  await page.waitForFunction((wanted) => document.body.innerText.split(wanted).length > 2, PUBLISHED);
  is('  its sheet says the same', (await page.locator('body').innerText()).includes('own import'), false);
  await shot('8c-hadith-sheet');

  // The owner publishes an update: one paragraph of the matn has other words.
  served = 'updated';
  await open();
  const sent = asked.length;
  await page.evaluate(() => scrollTo(0, 0));
  await bring(matn(TWO));
  if (!(await translation(matn(TWO)).count())) await tap(matn(TWO));
  await translation(matn(TWO)).getByText('English number 1').waitFor();
  is('after an update: a paragraph with the same words is not asked again', asked.length, sent);
  await bring(matn(ONE));
  if (!(await translation(matn(ONE)).count())) await tap(matn(ONE));
  await translation(matn(ONE)).getByText('English number').waitFor();
  is('  the changed one is', asked.length > sent, true);

  // Published without a key: the student's own is not spent in its place.
  served = 'unkeyed';
  await open();
  const spent = asked.length;
  await bring(matn(40));
  await tap(matn(40));
  await page.getByText('This link was shared without translation.').waitFor();
  await page.waitForTimeout(500);
  is('a link without a key translates nothing', asked.length, spent);

  is('the student’s own key was never sent', asked.filter((one) => one.key !== SEALED).length, 0);
  // A verse's verified English, which the scripture rule wants before the model's.
  is('nothing else was asked of the network but a verse’s verified English', outside.filter((url) => !/\/verses\/by_key\/\d+:\d+$/.test(url)), []);
  const left = await leftBehind(page);
  const filled = Object.entries(left.stores).filter(([, rows]) => JSON.stringify(rows).includes(M) || JSON.stringify(rows).includes(S)).map(([store]) => store);
  is('the visit is in its own store and no other', filled, ['shareVisits']);
  is('the sealed key is in no store, no localStorage, no page and no console', [
    JSON.stringify(left).includes(SEALED), (await page.content()).includes(SEALED), said.join('\n').includes(SEALED),
  ], [false, false, false]);
  is('the student’s own key is as it was', left.local['shamela-reader.gemini-api-key'], OWN_KEY);
  await context.close();
}

/** The proxy's own code, with a store in memory. */
function makeProxy(base) {
  const kept = new Map();
  const env = {
    SHARE_PUBLISH_TOKEN: TOKEN,
    ALLOWED_ORIGINS: new URL(base).origin,
    SHARES: {
      get: async (id) => kept.get(id) ?? null,
      put: async (id, value) => { kept.set(id, value instanceof ArrayBuffer ? value : await new Response(value).arrayBuffer()); },
      delete: async (id) => { kept.delete(id); },
    },
  };
  const answer = async (route) => {
    const request = route.request();
    const method = request.method();
    const body = request.postDataBuffer();
    const headers = { ...(await request.allHeaders()), origin: new URL(base).origin };
    if (body) headers['content-length'] = String(body.length);
    const response = await worker.fetch(new Request(request.url(), { method, headers, ...(body && method !== 'GET' ? { body } : {}) }), env);
    return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) });
  };
  return { kept, answer };
}

/** The owner: publish from the Sharh page, update, withdraw; and the link, opened by someone else. */
async function owner(browser, base, { name, viewport, colorScheme }) {
  const dir = join(OUT, name);
  mkdirSync(dir, { recursive: true });
  const is = (label, actual, expected) => check(name, `owner: ${label}`, actual, expected);
  const options = { viewport, colorScheme, hasTouch: true, isMobile: true, deviceScaleFactor: 2, serviceWorkers: 'block', locale: 'en-US' };
  const proxy = makeProxy(base);
  const sent = [];
  let down = false;
  /** Stored by the proxy, and its answer lost on the way back. */
  let lost = false;
  let held = null;
  const connect = async (page) => {
    page.setDefaultTimeout(20_000);
    page.on('pageerror', (error) => is('no error on the page', error.message, null));
    await page.route((url) => !url.href.startsWith(base) || url.pathname.includes('/shares/'), async (route) => {
      const url = route.request().url();
      // The deployed site has no such file; the preview server would answer with its page.
      if (url.startsWith(base)) return route.fulfill({ status: 404, body: 'Not found' });
      if (!url.startsWith(`${PROXY_BASE}/shares/`)) return route.abort();
      if (down && route.request().method() === 'PUT') return route.fulfill({ status: 401, headers: { 'access-control-allow-origin': '*' }, body: '{}' });
      const body = route.request().postDataBuffer();
      if (body) sent.push(body);
      if (body && held) await held;
      if (body && lost) {
        await proxy.answer({ request: () => route.request(), fulfill: async () => {} });
        return route.abort('failed');
      }
      return proxy.answer(route);
    });
  };
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const said = [];
  page.on('console', (message) => said.push(message.text()));
  await connect(page);
  const shot = (file) => page.screenshot({ path: join(dir, `${file}.png`) });
  const save = (values) => page.evaluate((all) => { for (const [key, value] of Object.entries(all)) localStorage.setItem(key, value); }, values);
  const put = (rows) => page.evaluate((all) => new Promise((ok, fail) => {
    const request = indexedDB.open('shamela-reader');
    request.onerror = () => fail(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction(Object.keys(all), 'readwrite');
      for (const [store, list] of Object.entries(all)) for (const row of list) tx.objectStore(store).put(row);
      tx.oncomplete = () => { db.close(); ok(); };
      tx.onerror = () => fail(tx.error);
    };
  }), rows);
  const records = async () => (await leftBehind(page)).stores.shareRecords;

  await page.goto(base);
  await save({ 'shamela-reader.onboarded': '1', 'shamela-reader.catalogOffered': '1', 'shamela-reader.gemini-api-key': OWN_KEY });
  await page.reload();
  await page.getByText('No books yet').waitFor();
  const seeds = READ_BOOKS.map((book, n) => rowsOf(book, n));
  await put({ books: seeds.flatMap((seed) => seed.books), pages: seeds.flatMap((seed) => seed.pages), blocks: seeds.flatMap((seed) => seed.blocks) });

  const sharhPage = async () => {
    await page.goto(`${base}#/`);
    await page.goto(`${base}#/sharh/shamela-${READ_MATN}`);
    await page.reload();
  };
  const share = page.getByRole('button', { name: 'Share with students', exact: true });
  const panel = page.getByRole('region', { name: 'Share with students' });
  await sharhPage();
  await page.locator('button').filter({ has: page.getByText('شرح واحة الزيتون', { exact: true }) }).tap();
  await page.getByText('23 of 24 notes matched').waitFor();

  // Nothing to publish with, and the owner's own key refused.
  await share.tap();
  await panel.getByText('Save one first').waitFor();
  is('no key saved: said, with no Publish', await panel.getByRole('button', { name: 'Publish', exact: true }).count(), 0);
  await save({ 'shamela-reader.share-reader-gemini-key': OWN_KEY });
  await sharhPage();
  await share.tap();
  await panel.getByText('is the one you translate with yourself').waitFor();
  is('the owner’s own key is refused', await panel.getByRole('button', { name: 'Publish', exact: true }).count(), 0);
  await save({ 'shamela-reader.share-reader-gemini-key': SEALED });
  await sharhPage();
  await share.tap();
  await panel.getByText('Add a publishing token').waitFor();
  const publish = panel.getByRole('button', { name: 'Publish', exact: true });
  is('no publishing token: Publish waits for it', await publish.isDisabled(), true);
  await save({ 'shamela-reader.share-publish-token': TOKEN });
  await sharhPage();
  await share.tap();
  await publish.waitFor();
  is('before publishing: the notes that are not sure, and the key', [await panel.getByText('1 note is not sure').count(), await panel.getByText('Anyone who has the link can find it').count()], [1, 1]);
  is('  nothing has left the device', [sent.length, (await records()).length], [0, 0]);
  await panel.scrollIntoViewIfNeeded();
  await shot('9-share');

  // Refused, then published by the same press again.
  down = true;
  await publish.tap();
  await panel.getByRole('alert').getByText('The proxy refused the publishing token.').waitFor();
  is('refused by the proxy: nothing recorded', (await records()).length, 0);
  down = false;
  lost = true;
  await publish.tap();
  await panel.getByRole('alert').getByText('may be online all the same').waitFor();
  const kept = await records();
  is('stored, but the answer lost: its link is kept, so it can be withdrawn', [kept.length, [...proxy.kept.keys()]], [1, [kept[0].id]]);
  lost = false;
  await page.goto(`${base}#/settings/data`);
  await page.getByText('matn and sharh ·').scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: 'Withdraw', exact: true }).tap();
  await page.getByRole('button', { name: 'Delete it from the proxy', exact: true }).tap();
  await page.getByText('Nothing published yet').waitFor();
  is('  and it is', proxy.kept.size, 0);

  // The panel closed and opened again while the first file is still going out.
  await sharhPage();
  await share.tap();
  let release;
  held = new Promise((done) => { release = done; });
  await publish.tap();
  await panel.getByText('Publishing…').waitFor();
  await share.tap();
  await share.tap();
  const update = panel.getByRole('button', { name: 'Publish the update' });
  await update.waitFor();
  await update.tap();
  held = null;
  release();
  await panel.getByText('Updated. The link is the same').waitFor();
  is('opened again while sending: still one link and one file', [(await records()).map((one) => one.revision), proxy.kept.size], [[2], 1]);
  await page.goto(`${base}#/settings/data`);
  await page.getByText('matn and sharh ·').scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: 'Withdraw', exact: true }).tap();
  await page.getByRole('button', { name: 'Delete it from the proxy', exact: true }).tap();
  await page.getByText('Nothing published yet').waitFor();

  await sharhPage();
  await share.tap();
  await publish.tap();
  await panel.getByText('Published. Send this link').waitFor();
  const link = await panel.getByLabel('The link').innerText();
  await shot('10-published');
  const [record] = await records();
  is('published: one record, of the pair, on the proxy', [(await records()).length, record.pair, record.host, record.revision, record.readerKey], [1, { matnShamelaId: READ_MATN, sharhShamelaId: READ_SHARH }, 'proxy', 1, true]);
  is('  the one file there is the record’s', [[...proxy.kept.keys()], proxy.kept.get(record.id).byteLength], [[record.id], record.bytes]);

  // Whoever has the link.
  const visitor = await (await browser.newContext(options)).newPage();
  await connect(visitor);
  const heading = visitor.getByRole('group', { name: 'Matn or Sharh' });
  await visitor.goto(link);
  await heading.waitFor();
  is('the link opens both books for someone else', await visitor.locator('p[data-block-id^="shamela-881011:"]').first().isVisible(), true);

  // Again, for the same two books.
  await panel.getByRole('button', { name: 'Close' }).tap();
  await share.tap();
  await panel.getByRole('button', { name: 'Publish the update' }).waitFor();
  is('opened again: an update of the same link', await panel.getByText('under the same link').count(), 1);
  await page.goto(`${base}#/settings/data`);
  const row = page.locator('div').filter({ hasText: /matn and sharh ·/ }).last().locator('..');
  await page.getByText('matn and sharh ·').scrollIntoViewIfNeeded();
  await row.getByRole('button', { name: 'Update', exact: true }).tap();
  await panel.getByRole('button', { name: 'Publish the update' }).tap();
  await panel.getByText('Updated. The link is the same').waitFor();
  is('updated in Settings: the same link, the next revision', [await panel.getByLabel('The link').innerText() === link, (await records()).map((one) => [one.id === record.id, one.key === record.key, one.revision])], [true, [[true, true, 2]]]);
  await panel.scrollIntoViewIfNeeded();
  await shot('11-settings-updated');
  is('nothing is wider than the screen', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

  // The sealed key, in what left the device and in what stayed.
  const left = await leftBehind(page);
  is('the sealed key is not readable in what was sent, nor in a store, the page or the console', [
    sent.some((body) => body.includes(SEALED)), JSON.stringify(left.stores).includes(SEALED),
    (await page.evaluate(() => { const copy = document.documentElement.cloneNode(true); for (const field of copy.querySelectorAll('input[type=password]')) field.remove(); return copy.outerHTML; })).includes(SEALED),
    said.join('\n').includes(SEALED), link.includes(SEALED),
  ], [false, false, false, false, false]);

  // Unlinked: Update says why not, and the link stays.
  const linkRow = left.stores.matnSharhLinks[0];
  await put({ matnSharhLinks: [{ ...linkRow, active: false }] });
  await page.reload();
  await page.getByText('These two books are no longer linked').waitFor();
  is('unlinked: no Update, and why', await row.getByRole('button', { name: 'Update', exact: true }).isDisabled(), true);
  await put({ matnSharhLinks: [linkRow] });
  await page.reload();
  await page.getByText('matn and sharh ·').scrollIntoViewIfNeeded();

  await row.getByRole('button', { name: 'Withdraw', exact: true }).tap();
  await page.getByText('The Gemini key inside it is not taken back').waitFor();
  await shot('12-withdraw');
  await page.getByRole('button', { name: 'Delete it from the proxy', exact: true }).tap();
  await page.getByText('Nothing published yet').waitFor();
  is('withdrawn: gone from the proxy and from the list', [proxy.kept.size, (await records()).length], [0, 0]);
  await visitor.reload();
  await visitor.getByText('could not be found').waitFor();
  is('  and the link opens nothing', await heading.count(), 0);
  await visitor.context().close();
  await context.close();
}

rmSync(OUT, { recursive: true, force: true });
const started = Date.now();
const server = await preview({ root: ROOT, build: { outDir: DIST }, preview: { port: 4183, strictPort: false }, logLevel: 'warn' });
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch();
try {
  for (const device of [
    { name: 'tablet-landscape', viewport: { width: 960, height: 600 }, colorScheme: 'dark' },
    { name: 'tablet-portrait', viewport: { width: 600, height: 960 }, colorScheme: 'light' },
    { name: 'phone', viewport: { width: 390, height: 780 }, colorScheme: 'dark' },
  ]) {
    console.log(`\n=== a shared matn and sharḥ: ${device.name} ===`);
    await student(browser, base, device);
    await owner(browser, base, device);
  }
} catch (error) {
  failures++;
  console.error(`\nFAIL — the check could not run on: ${error.stack ?? error.message}`);
}
await browser.close();
await server.close();
console.log(`\nScreenshots in ${OUT}`);
console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'} — shared pair: ${checks} checks, ${failures} failed, ${((Date.now() - started) / 1000).toFixed(0)} s\n`);
process.exit(failures === 0 ? 0 : 1);
