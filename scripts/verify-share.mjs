// Shared chapters, end to end, on the code as it is: the owner publishes a
// chapter, a visitor opens the link, and `npm run share:add` files the
// download.
//
//   npm run verify:share
//   node scripts/verify-share.mjs --no-build     (reuses .verify/share-dist)
//
// Step 1 of docs/plans/share-updates.md: the check that later steps (Update,
// "Publish as", āyah ranges) extend, written first so that what changes is
// measured against what was. Nothing in the app is changed for it and there is
// no test hook: the book is written straight into IndexedDB, as check L's are,
// and everything else is done through the screens.
//
// The build. A share is fetched first from VITE_SHARE_BASE_URL (raw
// githubusercontent on the default branch, set by vite.config.ts on a deploy)
// and then from the app's own copy, `<base>/shares/<id>.bin`
// (share/shareLink.ts, shareUrls). A local build has no base URL, so this
// builds its own with a fake one set in process.env, into .verify/share-dist,
// and serves that. Every request to the fake raw URL and to the same-origin
// shares/ path is answered from two maps here (what "GitHub" holds and what
// "the last deploy" shipped), so the repository's own public/shares/ files are
// never read; any other external host is aborted, so nothing leaves the
// machine.
//
// What it drives, at 960×600 and 600×960 with touch:
//   - the owner: open the synthetic tafsīr (scripts/tafsirFixture.mjs), go to
//     a sūrah from Contents, Share, Preview (its counts), Download. The file is
//     taken from the download event and read here, outside the app: its
//     header, and its body decrypted with the key from the `shareRecords` row
//     (read with raw IndexedDB), which must hold the span published by block
//     id, how it was chosen and revision 1 (step 2). The bundle must carry
//     revision 1 and exactly the chapter's
//     paragraphs, the cards, marks and entity with both ends in it, and no
//     card telemetry. The link shown must be the one the record rebuilds, and
//     Settings → Data → Published chapters must list the row. The seeded
//     entity row must have survived the reader's open (the plan's R9);
//   - the owner updates it (step 3): one more card written into the span,
//     Settings → Update shows the counts before and after and what the
//     visitor will see, Download the update gives `<id>.bin` again with the
//     same header id and other bytes, decrypted as revision 2 with updatedAt,
//     the first createdAt and the new card; the record keeps its key,
//     createdAt and range and gains revision 2, updatedAt and the new counts;
//     the row says "rev 2 · updated …" and stays in its place. A record from
//     before ranges were stored, one whose book is not in the library and one
//     whose span's ends are gone each show Update disabled with their reason;
//   - the owner re-publishes from the share sheet (step 4, "Publish as"): the
//     same range is preselected as an update of its record; a wider range,
//     picked as an update, keeps the file name and link, carries both sūrahs
//     as the next revision, and the record takes the new range and count (so
//     Settings' Update on it still passes its count check), with the label of
//     the range previewed even after the reader scrolled under the sheet; a
//     narrower one says how many paragraphs the link loses and is accepted
//     after it; a record from before ranges is preselected by its label and
//     gains a range by re-picking. A visitor then sees the wider file whole
//     under the first link;
//   - the visitor, in a fresh context with an empty database: the link with
//     the file on "GitHub" loads; with GitHub answering 404 and the deployed
//     copy present it still loads (today's fallback, recorded as behaviour: it
//     is also why a withdrawn share keeps working until the next release); with
//     both 404 it says the chapter could not be found. Where it loads, the
//     header names the book and the sūrah, every paragraph of the chapter and
//     no other is rendered (counted by scrolling the page through), a card's
//     English is on screen, and there is no Share button. After the update, a
//     visitor whose GitHub still serves the first version (its cache) sees
//     that, and a reload once it serves the update shows the new card;
//   - share:add, run with its working directory in a temporary folder: a
//     downloaded file under a browser's name is filed under its id; the same
//     file again is skipped as identical; a different file with the same id
//     is refused without --replace (exit 1, nothing written, both sizes and
//     times and the command to run again) and replaced with it, the flag
//     before or after the path; an unknown option prints the usage; a
//     misnamed file already inside public/shares/ is renamed in place, and
//     over a different same-id file only with --replace.
//
//   - by āyāt (step 8, D10): on the tafsīr, "By āyāt" opens at the rubʿ on
//     screen, its Starts/Ends are the core check's ids for that rubʿ, and the
//     file published holds exactly its paragraphs, recorded by āyāt (D2), and
//     a visitor sees exactly those; a rubʿ adjusted by paragraph (one later
//     start, one earlier end) is published as those paragraphs, recorded as
//     `blocks` with the unit's label, and Settings' Update keeps exactly them.
//     On a second tafsīr (scripts/ayahBooksFixture.mjs) four rubʿ across a
//     ḥizb's start are offered and a fifth refused with D4's sentence, the
//     ḥizb is offered with no "Through", al-Sajda is offered as a sūrah and
//     al-Aḥzāb, past the cap, is not; on a generic book "By āyāt" is disabled
//     with its reason.
//
//   - through the proxy (part 3, step 14, P3-D4): the build is given a fake
//     proxy, https://proxy.example.test, and every request to its /shares/
//     route is answered by the real proxy/worker.js, called in-process with an
//     in-memory KV and a fake token, as check T's Worker section does; its
//     CORS preflight is enforced here as a browser would (`proxyCors`). Every
//     visitor case above therefore meets the Worker's 404 first, as a deployed
//     app does for a share in git. Then, at both sizes: with no token the
//     sheet's proxy choice is disabled with its sentence and the download is
//     chosen; a wrong token gets the 401 sentence and writes no record and
//     nothing in KV; publishing through the proxy puts exactly the sealed file
//     in KV (opened here with the record's key) and a record with
//     `host: 'proxy'`, and says it is live; a visitor in a fresh context loads
//     it from the proxy; Settings' Update, on the proxy by default, warns
//     plainly when switched to the download (the proxy's copy wins), and
//     publishes revision 2, which the visitor sees on reload; Withdraw deletes
//     it from the proxy (KV empty, record gone, the visitor "could not be
//     found"). A record write that fails (IndexedDB's put broken in the
//     page), on a first publish and on an update: tried twice, then a plain
//     error that the file is live, with the link, and nothing deleted from
//     the proxy (the owner's answer of 2026-12-14, question 6). Garbage in
//     KV at a git share's id: the visitor falls through
//     to GitHub. An old Worker (proxy/worker.js as at 666f705, before the
//     route existed, read from git): publishing says the proxy needs
//     redeploying, and the visitor falls through to GitHub. The token is
//     checked absent from the DOM, the console and IndexedDB throughout.
//
// Screenshots go to .verify/share/<profile>/ (gitignored). The book is
// synthetic, so they may be published with a PR.
//
// What it does not see: a real network. How long raw.githubusercontent's CDN
// keeps an old file, and what DuckDuckGo calls the download, only the owner
// can see (the plan's Checks, "Owner only").

import { spawnSync } from 'node:child_process';
import { webcrypto } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { chromium } from 'playwright';
import { build, preview } from 'vite';
import currentWorker from '../proxy/worker.js';
import {
  ADDED_ENGLISH,
  addedCard,
  BLOCKS_BY_SURAH,
  BOOK,
  BOOK_TITLE,
  CARD_ENGLISH,
  ENTITY_LEMMA,
  LEMMAS,
  RANGE_ENTITY,
  RUB_STARTS_IN_BOOK,
  SEEDED_ENTITIES,
  SHARED_BLOCKS,
  SHARED_CARDS,
  SHARED_ENTITIES,
  SHARED_MARKS,
  SHARED_NODE,
  SHARED_SURAH,
  SHARED_TITLE,
  SURAHS,
  surahTitle,
  tafsirRows,
  tocNodeId,
} from './tafsirFixture.mjs';
import {
  GENERIC_BOOK,
  GENERIC_BOOK_TITLE,
  genericRows,
  HIZB_IN_RUN,
  LONG_BLOCKS_BY_SURAH,
  LONG_BOOK,
  LONG_BOOK_TITLE,
  LONG_LEMMAS,
  LONG_SURAH,
  longRows,
  PAST_RUN,
  PAST_RUN_START,
  RUN,
  SHORT_SURAH,
} from './ayahBooksFixture.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, '.verify/share-dist');
const OUT = join(ROOT, '.verify/share');
/** Never contacted: every request to it is answered by `serveShares`. */
const RAW_BASE = 'https://raw.githubusercontent.com/example/share-check/main/public/shares';
/** The build's proxy: never contacted either, its /shares/ answered by worker.js in-process. */
const PROXY_BASE = 'https://proxy.example.test';
/** The fake publishing token the in-process Worker accepts, and one it refuses. */
const TOKEN = 'verify-share-fake-publish-token-0001';
const WRONG_TOKEN = 'verify-share-wrong-publish-token-0002';
/** services/secrets.ts's storage key for it. */
const TOKEN_STORAGE_KEY = 'shamela-reader.share-publish-token';
/** The commit before part 3: its worker.js has no /shares/ route (the "old Worker"). */
const OLD_WORKER_COMMIT = '666f705';
const started = Date.now();

let failures = 0;
let checks = 0;

function check(label, actual, expected) {
  checks++;
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(
    ok
      ? `  ok    ${label}`
      : `  FAIL  ${label}\n        expected ${JSON.stringify(expected)}\n        actual   ${JSON.stringify(actual)}`,
  );
}

// ---- the build -----------------------------------------------------------------

if (!(process.argv.includes('--no-build') && existsSync(join(DIST, 'index.html')))) {
  // In process.env rather than on a command line, so it is the same under
  // Windows' shell; vite.config.ts reads it (resolveShareBaseUrl) and defines
  // import.meta.env.VITE_SHARE_BASE_URL from it.
  process.env.VITE_SHARE_BASE_URL = RAW_BASE;
  process.env.VITE_PROXY_URL = PROXY_BASE;
  const buildStarted = Date.now();
  try {
    // 'error': the chunk-size warnings are the same every time and would bury
    // the result.
    await build({ root: ROOT, build: { outDir: DIST, emptyOutDir: true }, logLevel: 'error' });
  } catch (error) {
    console.error(`\nFAIL — the build failed: ${error.message}`);
    process.exit(2);
  }
  // As every client build is: no dev-only code in it.
  const devOnly = spawnSync(process.execPath, [join(ROOT, 'scripts/check-dev-only.mjs'), DIST], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  process.stdout.write(devOnly.stdout ?? '');
  if (devOnly.status !== 0) {
    process.stderr.write(devOnly.stderr ?? '');
    process.exit(2);
  }
  console.log(`built .verify/share-dist in ${((Date.now() - buildStarted) / 1000).toFixed(1)} s`);
}

{
  // The fake base URL reached the bundle, or every visitor case below would be
  // testing the same-origin copy alone.
  const assets = join(DIST, 'assets');
  const found = readdirSync(assets)
    .filter((name) => name.endsWith('.js'))
    .some((name) => readFileSync(join(assets, name), 'utf8').includes(RAW_BASE));
  check('the build reads shares from the fake raw base URL first', found, true);
  const proxied = readdirSync(assets)
    .filter((name) => name.endsWith('.js'))
    .some((name) => readFileSync(join(assets, name), 'utf8').includes(PROXY_BASE));
  check('the build was given the fake proxy', proxied, true);
}

// ---- the proxy, in-process ---------------------------------------------------------

/**
 * The Worker as it was before part 3, from git, so "an old Worker" is the
 * real one and not a guess at it. Written under .verify/ (gitignored) and
 * imported from there.
 */
async function loadOldWorker() {
  const shown = spawnSync('git', ['show', `${OLD_WORKER_COMMIT}:proxy/worker.js`], { cwd: ROOT, encoding: 'utf8' });
  if (shown.status !== 0) {
    console.error(`\nFAIL — could not read the old Worker from git (${OLD_WORKER_COMMIT}): ${shown.stderr}`);
    process.exit(2);
  }
  const path = join(ROOT, '.verify/old-worker.mjs');
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, shown.stdout);
  return (await import(pathToFileURL(path).href)).default;
}
const oldWorker = await loadOldWorker();

/** Cloudflare KV, in memory: the four calls worker.js makes on it. */
function makeKv() {
  const store = new Map();
  return {
    store,
    async put(key, value) {
      store.set(key, new Uint8Array(await new Response(value).arrayBuffer()));
    },
    async get(key) {
      const found = store.get(key);
      return found ? new Response(found).body : null;
    },
    async delete(key) {
      store.delete(key);
    },
    async list({ prefix }) {
      return { keys: [...store.keys()].filter((key) => key.startsWith(prefix)).map((name) => ({ name })) };
    },
  };
}

/** A proxy for one scenario: a Worker, its KV, and the env it runs with. */
function makeProxy(base, { worker = currentWorker, kv = makeKv() } = {}) {
  return { worker, kv, env: { SHARES: kv, SHARE_PUBLISH_TOKEN: TOKEN, ALLOWED_ORIGINS: new URL(base).origin } };
}

/**
 * The CORS check a browser makes before a PUT or DELETE with the token
 * header, made here against the Worker's own preflight answer. Playwright may
 * answer a routed request's preflight itself, so without this an old Worker,
 * whose preflight allows neither the method nor the header, would look
 * reachable when a browser would refuse to send the request at all.
 */
async function proxyCors(proxy, url, method, origin) {
  const answer = await proxy.worker.fetch(
    new Request(url, {
      method: 'OPTIONS',
      headers: {
        Origin: origin,
        'Access-Control-Request-Method': method,
        'Access-Control-Request-Headers': 'content-type,x-publish-token',
      },
    }),
    proxy.env,
  );
  const methods = (answer.headers.get('access-control-allow-methods') ?? '').toUpperCase();
  const headers = (answer.headers.get('access-control-allow-headers') ?? '').toLowerCase();
  return (
    answer.ok &&
    answer.headers.get('access-control-allow-origin') === origin &&
    methods.split(',').map((m) => m.trim()).includes(method) &&
    headers.includes('x-publish-token')
  );
}

/** A route's request, handed to the Worker as the Request Cloudflare would give it. */
async function answerFromWorker(route, proxy, origin, log) {
  const request = route.request();
  const method = request.method();
  if (method === 'OPTIONS') {
    const answer = await proxy.worker.fetch(new Request(request.url(), { method, headers: await request.allHeaders() }), proxy.env);
    return route.fulfill({ status: answer.status, headers: Object.fromEntries(answer.headers), body: Buffer.from(await answer.arrayBuffer()) });
  }
  if ((method === 'PUT' || method === 'DELETE') && !(await proxyCors(proxy, request.url(), method, origin))) {
    log.push([`proxy ${method}`, 'blocked by CORS']);
    return route.abort('failed');
  }
  const headers = await request.allHeaders();
  const body = request.postDataBuffer();
  // The browser sends a Content-Length with a fixed body, and the Worker
  // requires one (411 without), but Playwright's intercepted request does
  // not list it; set from the body the browser sent.
  if (body && method !== 'GET') headers['content-length'] = String(body.length);
  const answer = await proxy.worker.fetch(
    new Request(request.url(), { method, headers: { ...headers, origin }, ...(body && method !== 'GET' ? { body } : {}) }),
    proxy.env,
  );
  log.push([method === 'GET' ? 'proxy' : `proxy ${method}`, answer.status]);
  return route.fulfill({ status: answer.status, headers: Object.fromEntries(answer.headers), body: Buffer.from(await answer.arrayBuffer()) });
}

// ---- helpers ---------------------------------------------------------------------

/** Raw IndexedDB in the page: put rows into a store, or read all of one. */
async function idb(page, op, store, rows) {
  return page.evaluate(
    async ({ op, store, rows }) => {
      const db = await new Promise((ok, fail) => {
        const request = indexedDB.open('shamela-reader');
        request.onsuccess = () => ok(request.result);
        request.onerror = () => fail(request.error);
      });
      try {
        const tx = db.transaction(store, op === 'all' ? 'readonly' : 'readwrite');
        const os = tx.objectStore(store);
        if (op === 'put') {
          for (const row of rows) os.put(row);
          await new Promise((ok, fail) => {
            tx.oncomplete = () => ok(undefined);
            tx.onerror = () => fail(tx.error);
          });
          return undefined;
        }
        return await new Promise((ok, fail) => {
          const request = os.getAll();
          request.onsuccess = () => ok(request.result);
          request.onerror = () => fail(request.error);
        });
      } finally {
        db.close();
      }
    },
    { op, store, rows },
  );
}

/**
 * Answers the two places a share is fetched from, from `raw` and `deployed`
 * (id → bytes; absent is a 404), and records each answer in `log`. The
 * same-origin app files are served by the preview server; any other external
 * host is aborted. Service workers are blocked in every context, so nothing
 * reaches the network around this.
 */
async function serveShares(context, base, { raw, deployed, log, proxy = makeProxy(base) }) {
  const origin = new URL(base).origin;
  // GitHub's raw host sends this; without it the page cannot read the answer.
  const cors = { 'access-control-allow-origin': '*' };
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    // Only the share route goes to the Worker: its forwarding routes would
    // reach the real upstreams from Node.
    if (url.origin === PROXY_BASE && url.pathname.startsWith('/shares/')) return answerFromWorker(route, proxy, origin, log);
    if (url.href.startsWith(`${RAW_BASE}/`)) {
      const id = url.pathname.split('/').pop().replace(/\.bin$/, '');
      const bytes = raw.get(id);
      log.push(['raw', bytes ? 200 : 404]);
      return bytes
        ? route.fulfill({ status: 200, body: bytes, contentType: 'application/octet-stream', headers: cors })
        : route.fulfill({ status: 404, body: '404: Not Found', contentType: 'text/plain', headers: cors });
    }
    if (url.origin === origin) {
      const share = /\/shares\/([A-Za-z0-9_-]+)\.bin$/.exec(url.pathname);
      if (!share) return route.continue();
      const bytes = deployed.get(share[1]);
      log.push(['deployed', bytes ? 200 : 404]);
      return bytes
        ? route.fulfill({ status: 200, body: bytes, contentType: 'application/octet-stream' })
        : route.fulfill({ status: 404, body: 'Not found', contentType: 'text/plain' });
    }
    return route.abort();
  });
}

async function newContext(browser, profile) {
  const context = await browser.newContext({
    ...profile.options,
    serviceWorkers: 'block',
    locale: 'en-US',
    acceptDownloads: true,
  });
  return context;
}

function watchErrors(page) {
  // Counted as a check that failed, so the summary's two numbers agree.
  page.on('pageerror', (error) => {
    checks++;
    failures++;
    console.log(`  FAIL  pageerror: ${error.message}`);
  });
}

const press = (profile, locator) => (profile.options.hasTouch ? locator.tap() : locator.click());

/**
 * The file, read as someone holding the link reads it, but here in Node and
 * not through the app's loader: the bytes the owner would commit, checked
 * against src/share/crypto.ts's layout (HSH2, flags, id length, id, 12-byte
 * IV, AES-GCM with the id as additional data, gzip when flag 1 is set). A
 * change to that layout fails here first, which is the point.
 */
async function openFile(bytes, keyText) {
  const file = Buffer.from(bytes);
  const magic = file.subarray(0, 4).toString('ascii');
  const flags = file[4];
  const idLength = file[5];
  const id = file.subarray(6, 6 + idLength);
  const iv = file.subarray(6 + idLength, 18 + idLength);
  const body = file.subarray(18 + idLength);
  const key = await webcrypto.subtle.importKey('raw', Buffer.from(keyText, 'base64url'), 'AES-GCM', false, ['decrypt']);
  let plain = Buffer.from(await webcrypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: id }, key, body));
  if (flags & 1) plain = gunzipSync(plain);
  return { magic, gzip: (flags & 1) === 1, id: id.toString('ascii'), bundle: JSON.parse(plain.toString('utf8')) };
}

const sorted = (list) => [...list].sort();

// ---- the owner's side --------------------------------------------------------------

async function ownerSide(browser, base, profile, dir) {
  console.log('  -- the owner publishes');
  const context = await newContext(browser, profile);
  await serveShares(context, base, { raw: new Map(), deployed: new Map(), log: [] });
  const page = await context.newPage();
  watchErrors(page);
  const shot = (file) => page.screenshot({ path: join(dir, `${file}.png`) });

  await page.goto(base);
  await page.evaluate(() => {
    localStorage.setItem('shamela-reader.onboarded', '1');
    localStorage.setItem('shamela-reader.catalogOffered', '1');
  });
  // The app must have created the database before rows can be written to it.
  await page.waitForFunction(async () =>
    (await indexedDB.databases()).some((db) => db.name === 'shamela-reader' && db.version >= 14),
  );
  for (const [store, rows] of Object.entries(tafsirRows())) await idb(page, 'put', store, rows);
  await page.goto(`${base}#/read/${BOOK}`);
  await page.reload();
  const header = page.locator('header').first();
  await header.getByText(BOOK_TITLE).waitFor();
  await page.locator('[data-block-id]').first().waitFor();

  // To a sūrah from Contents, as the owner does.
  await press(profile, page.getByRole('button', { name: 'Contents' }));
  await press(profile, page.getByRole('dialog', { name: 'Table of contents' }).getByRole('button', { name: SHARED_TITLE }));
  await header.getByText(SHARED_TITLE).waitFor({ timeout: 5000 }).catch(() => {});
  check('the reader is on the shared sūrah after Contents', await header.getByText(SHARED_TITLE).count(), 1);

  // R9: the open did not re-detect entities, so the lemmas known only by their
  // entity rows (the shared sūrah's, and step 7's range) are still there to
  // be shared.
  check('the seeded entity rows survived the reader\'s open',
    sorted((await idb(page, 'all', 'entities')).filter((row) => row.bookId === BOOK).map((row) => `${row.id} ${row.reference}`)),
    sorted(SEEDED_ENTITIES.map(([id, reference]) => `${id} ${reference}`)));
  await shot('01-chapter');

  await press(profile, header.getByRole('button', { name: 'Share' }));
  await page.getByText('Publish a chapter').waitFor();
  // From: the chapter on screen, in its bordered box (ShareChapter).
  check('Share: From is the sūrah on screen',
    (await page.locator('p.arabic.rounded.border').textContent())?.trim(), SHARED_TITLE);
  await shot('02-share');

  await press(profile, page.getByRole('button', { name: 'Preview what will be published' }));
  await page.getByRole('button', { name: 'Download the file' }).waitFor();
  const counts = Object.fromEntries(
    await page.locator('dl > div').evaluateAll((rows) =>
      rows.map((row) => [row.querySelector('dt').textContent, row.querySelector('dd').textContent])),
  );
  delete counts['File size'];
  check('Preview: the counts', counts, {
    Paragraphs: String(SHARED_BLOCKS.length), Cards: String(SHARED_CARDS.length), Marks: String(SHARED_MARKS.length),
    'Marked references': String(SHARED_ENTITIES.length), 'Narrator profiles': '0', 'Ḥadīth records': '0',
  });
  await shot('03-preview');

  const downloading = page.waitForEvent('download');
  await press(profile, page.getByRole('button', { name: 'Download the file' }));
  const download = await downloading;
  const fileName = download.suggestedFilename();
  const filePath = join(dir, fileName);
  await download.saveAs(filePath);
  const bytes = readFileSync(filePath);
  await page.getByText('The file must be named exactly').waitFor();
  const link = (await page.locator('p.font-mono').textContent()).trim();
  await shot('04-published');

  const records = await idb(page, 'all', 'shareRecords');
  check('one shareRecords row', records.length, 1);
  const record = records[0];
  const opened = await openFile(bytes, record.key);
  const u = new URL(base);
  check('the file: HSH2, gzipped', [opened.magic, opened.gzip], ['HSH2', true]);
  check('the file is named <id from its header>.bin', fileName, `${opened.id}.bin`);
  check('the record: its fields (no updatedAt before an update)', sorted(Object.keys(record)),
    ['blocks', 'bookId', 'bookTitle', 'bytes', 'cards', 'createdAt', 'id', 'key', 'marks', 'range', 'rangeLabel', 'revision', 'title']);
  // The span by block id, first and last as sealed, and how it was chosen
  // (docs/plans/share-updates.md, D2): one sūrah from Contents, no end.
  check('the record: its range is the span published, chosen from the TOC', record.range, {
    firstBlockId: SHARED_BLOCKS[0], lastBlockId: SHARED_BLOCKS[SHARED_BLOCKS.length - 1],
    by: { kind: 'toc', startTocId: SHARED_NODE, endTocId: null },
  });
  check('the record: revision 1', record.revision, 1);
  check('the record: id, title, book, range label, size, counts',
    [record.id, record.title, record.bookId, record.bookTitle, record.rangeLabel, record.bytes, record.blocks, record.cards, record.marks],
    [opened.id, `${BOOK_TITLE} — ${SHARED_TITLE}`, BOOK, BOOK_TITLE, SHARED_TITLE, bytes.length,
      SHARED_BLOCKS.length, SHARED_CARDS.length, SHARED_MARKS.length]);
  check('the record: a 32-byte key in base64url', Buffer.from(record.key, 'base64url').length, 32);
  check('the link shown is the record\'s', link, `${u.origin}${u.pathname}#/share/${record.id}/${record.key}`);

  const { bundle } = opened;
  check('the bundle: version, id, title, createdAt as recorded',
    [bundle.version, bundle.id, bundle.title, bundle.createdAt], [1, record.id, record.title, record.createdAt]);
  check('the bundle: revision 1, and no updatedAt on a first publish', [bundle.revision, 'updatedAt' in bundle], [1, false]);
  check('the record\'s range is the bundle\'s first and last paragraph',
    [record.range?.firstBlockId, record.range?.lastBlockId], [bundle.blocks[0].id, bundle.blocks[bundle.blocks.length - 1].id]);
  check('the bundle: exactly the chapter\'s paragraphs, in order', bundle.blocks.map((block) => block.id), SHARED_BLOCKS);
  check('the bundle: the cards with both ends in the chapter', sorted(bundle.cards.map((card) => card.id)), sorted(SHARED_CARDS));
  check('the bundle: the marks with both ends in the chapter', sorted(bundle.marks.map((mark) => mark.id)), sorted(SHARED_MARKS));
  check('the bundle: the entity lemma', bundle.entities.map((entity) => [entity.id, entity.reference]), [['entity-lemma', ENTITY_LEMMA]]);
  check('the bundle: no card carries cost, usage or a raw reply',
    bundle.cards.filter((card) => 'costUsd' in card || 'usage' in card || 'rawResponse' in card).length, 0);
  check('the bundle: the whole TOC, and only the page the chapter sits on',
    [bundle.tocNodes.length, bundle.pageMeta.map((meta) => meta.pageIndex)],
    [tafsirRows().tocNodes.length, [...new Set(tafsirRows().blocks.filter((b) => SHARED_BLOCKS.includes(b.id)).map((b) => Number(b.pageId.split(':p')[1])))]]);

  // Settings → Data → Published chapters lists it.
  await page.evaluate(() => {
    window.location.hash = '#/settings/data';
  });
  const published = page.locator('section').filter({ has: page.locator('h2', { hasText: 'Published chapters' }) }).last();
  await published.getByText(SHARED_TITLE).waitFor();
  const row = published.locator('div.rounded-md.border', { hasText: SHARED_TITLE });
  check('Published chapters: one row, with its counts',
    [await row.count(), (await row.textContent()).includes(`${SHARED_BLOCKS.length} paragraphs · ${SHARED_CARDS.length} cards · ${SHARED_MARKS.length} marks`)],
    [1, true]);
  check('Published chapters: Copy link and Withdraw',
    [await row.getByRole('button', { name: 'Copy link' }).count(), await row.getByRole('button', { name: 'Withdraw' }).count()],
    [1, 1]);
  await published.scrollIntoViewIfNeeded();
  await shot('05-published-chapters');

  // ---- step 3: Update from Settings -----------------------------------------
  //
  // One more card in the published span, written as the reader writes one;
  // then Update: the same id and key, a new body (a fresh IV, and the card),
  // revision 2, and the record upserted in place.
  console.log('  -- the owner updates it from Settings');
  await idb(page, 'put', 'cards', [addedCard()]);
  await page.reload();
  await published.getByText(SHARED_TITLE).waitFor();
  check('Update: offered on a record with its range', await row.getByRole('button', { name: 'Update' }).isEnabled(), true);
  await press(profile, row.getByRole('button', { name: 'Update' }));
  const panel = row.locator('div', { hasText: 'Update this chapter under the same link' }).last();
  await panel.getByRole('button', { name: 'Download the update' }).waitFor();
  const comparison = await panel.locator('tbody tr').evaluateAll((rows) =>
    rows.map((tr) => [...tr.querySelectorAll('th, td')].map((cell) => cell.textContent)));
  check('Update: published against rebuilt counts', comparison.slice(0, 3), [
    ['Paragraphs', String(SHARED_BLOCKS.length), String(SHARED_BLOCKS.length)],
    ['Cards', String(SHARED_CARDS.length), String(SHARED_CARDS.length + 1)],
    ['Marks', String(SHARED_MARKS.length), String(SHARED_MARKS.length)],
  ]);
  check('Update: the revisions in the heading', await panel.locator('thead th').evaluateAll((cells) => cells.map((cell) => cell.textContent)),
    ['', 'Published (rev 1)', 'Update (rev 2)']);
  check('Update: says the link stays and history is readable by link holders',
    [(await panel.textContent()).includes('The link stays the same'), (await panel.textContent()).includes('anyone with the link')],
    [true, true]);
  await panel.scrollIntoViewIfNeeded();
  await shot('05a-update-panel');

  const updating = page.waitForEvent('download');
  await press(profile, panel.getByRole('button', { name: 'Download the update' }));
  const update = await updating;
  check('Update: downloaded under the same name', update.suggestedFilename(), `${record.id}.bin`);
  // Beside the first file, not over it: share:add below uses both.
  const updatePath = join(dir, `rev2-${record.id}.bin`);
  await update.saveAs(updatePath);
  const updateBytes = readFileSync(updatePath);
  await panel.getByText('npm run share:add -- --replace').waitFor();
  // Storing the record refreshes the list, which hands the still-open panel
  // the updated record. The table must keep comparing what is online (rev 1)
  // with the file just downloaded (rev 2), not rev 2 with itself.
  await row.getByText('· rev 2 · updated', { exact: false }).waitFor();
  check('Update: after the download, the table still compares rev 1 with rev 2',
    [await panel.locator('thead th').evaluateAll((cells) => cells.map((cell) => cell.textContent)),
      (await panel.locator('tbody tr').evaluateAll((rows) =>
        rows.map((tr) => [...tr.querySelectorAll('th, td')].map((cell) => cell.textContent)))).slice(0, 3)],
    [['', 'Published (rev 1)', 'Update (rev 2)'], comparison.slice(0, 3)]);

  const updated = await openFile(updateBytes, record.key);
  check('Update: the header id is the same, the bytes are not', [updated.id, updateBytes.equals(bytes)], [record.id, false]);
  check('Update: the bundle is revision 2, updated now, created when first published',
    [updated.bundle.id, updated.bundle.revision, typeof updated.bundle.updatedAt, updated.bundle.updatedAt > record.createdAt, updated.bundle.createdAt],
    [record.id, 2, 'number', true, record.createdAt]);
  check('Update: the same paragraphs, and the new card', [updated.bundle.blocks.map((block) => block.id), sorted(updated.bundle.cards.map((card) => card.id))],
    [SHARED_BLOCKS, sorted([...SHARED_CARDS, 'card-added'])]);

  const after = await idb(page, 'all', 'shareRecords');
  const stored = after.find((row) => row.id === record.id);
  check('Update: still one record', after.length, 1);
  check('Update: the record keeps its key, createdAt, range, title and label',
    [stored.key, stored.createdAt, stored.range, stored.title, stored.rangeLabel],
    [record.key, record.createdAt, record.range, record.title, record.rangeLabel]);
  check('Update: the record has revision 2, the bundle\'s updatedAt, one more card and the new size',
    [stored.revision, stored.updatedAt, stored.blocks, stored.cards, stored.marks, stored.bytes],
    [2, updated.bundle.updatedAt, record.blocks, record.cards + 1, record.marks, updateBytes.length]);
  await press(profile, panel.getByRole('button', { name: 'Done' }));
  check('Update: the row says rev 2 and when', (await row.textContent()).includes(`rev 2 · updated ${await page.evaluate((at) => new Date(at).toLocaleDateString(), stored.updatedAt)}`), true);
  check('Update: the row counts the new card', (await row.textContent()).includes(`${SHARED_CARDS.length + 1} cards`), true);
  await shot('05b-updated');

  // Records that cannot be updated: one from before ranges were stored, one
  // whose book is no longer in the library, one whose span's ends are gone;
  // and two whose ends are there but whose chapter no longer matches them,
  // found only once the panel rebuilds: a heading whose subtree now starts at
  // another paragraph than the one published, and a heading that is gone.
  // Older than the real one, so they list after it (newest first, Q15).
  const legacy = (id, bookId, age, extra = {}) => ({
    id, key: record.key, title: `${BOOK_TITLE} — ${id}`, bookId, bookTitle: BOOK_TITLE, rangeLabel: id,
    createdAt: record.createdAt - age, bytes: 1000, blocks: 1, cards: 0, marks: 0, ...extra,
  });
  const range = { firstBlockId: SHARED_BLOCKS[0], lastBlockId: SHARED_BLOCKS[1], by: { kind: 'toc', startTocId: SHARED_NODE, endTocId: null } };
  await idb(page, 'put', 'shareRecords', [
    legacy('سجل قديم', BOOK, 1000),
    legacy('كتاب محذوف', 'shamela-880199', 2000, { range, revision: 1 }),
    legacy('فقرات مفقودة', BOOK, 3000, { range: { ...range, firstBlockId: `${BOOK}:b9999` }, revision: 1 }),
    legacy('فصل تغير', BOOK, 4000, {
      range: { ...range, firstBlockId: SHARED_BLOCKS[1], lastBlockId: SHARED_BLOCKS[SHARED_BLOCKS.length - 1] },
      revision: 1,
    }),
    legacy('عنوان محذوف', BOOK, 5000, {
      range: { firstBlockId: SHARED_BLOCKS[1], lastBlockId: SHARED_BLOCKS[2], by: { kind: 'toc', startTocId: `${BOOK}:toc:gone`, endTocId: null } },
      revision: 1,
    }),
  ]);
  await page.reload();
  await published.getByText('سجل قديم').waitFor();
  const blocked = async (label, words) => {
    const card = published.locator('div.rounded-md.border', { hasText: label });
    return [await card.getByRole('button', { name: 'Update' }).isDisabled(), (await card.textContent()).includes(words)];
  };
  check('a record from before ranges: Update disabled, with directions',
    await blocked('سجل قديم', 'published before updates existed'), [true, true]);
  check('a record whose book is gone: Update disabled, with its reason',
    await blocked('كتاب محذوف', 'no longer in this library'), [true, true]);
  check('a record whose span\'s ends are gone: Update disabled, with its reason',
    await blocked('فقرات مفقودة', 'no longer in the book'), [true, true]);
  check('the updated record is still first, the others after it (newest first publication)',
    await published.locator('span.arabic.text-right').evaluateAll((spans) => spans.map((span) => span.textContent)),
    [SHARED_TITLE, 'سجل قديم', 'كتاب محذوف', 'فقرات مفقودة', 'فصل تغير', 'عنوان محذوف']);
  await published.locator('div.rounded-md.border', { hasText: 'سجل قديم' }).scrollIntoViewIfNeeded();
  await shot('05c-update-disabled');

  // A single chapter is rebuilt through its subtree, as it was published, and
  // refused when that subtree no longer begins and ends at the stored ends.
  const changed = async (label) => {
    const card = published.locator('div.rounded-md.border', { hasText: label });
    const offered = await card.getByRole('button', { name: 'Update' }).isEnabled();
    await press(profile, card.getByRole('button', { name: 'Update' }));
    const opened = card.locator('div', { hasText: 'Update this chapter under the same link' }).last();
    await opened.getByText('contents have changed since', { exact: false }).waitFor();
    return [offered, await opened.getByRole('button', { name: 'Download the update' }).count(), (await opened.textContent()).includes('Publish as')];
  };
  check('a chapter whose subtree no longer starts at the stored first paragraph: no download, with directions',
    await changed('فصل تغير'), [true, 0, true]);
  check('a chapter whose heading is gone: no download, with directions',
    await changed('عنوان محذوف'), [true, 0, true]);
  check('the refusals wrote nothing', (await idb(page, 'all', 'shareRecords')).filter((row) => row.revision === 2).length, 1);
  await published.locator('div.rounded-md.border', { hasText: 'عنوان محذوف' }).scrollIntoViewIfNeeded();
  await shot('05d-update-contents-changed');

  // The paragraph count is the third check: a chapter whose ends are both in
  // place but whose published file held one paragraph more (a sub-heading
  // moved out, say) is refused too. And a two-chapter span, the sūrah before
  // the shared one through the shared one, cut as the order span between its
  // ends as it was published, updates.
  const earlier = SURAHS[SURAHS.findIndex((surah) => surah.number === SHARED_SURAH) - 1];
  const bookBlocks = tafsirRows().blocks;
  const spanStart = bookBlocks.find((block) => block.tocNodeId === tocNodeId(earlier.number));
  const spanEnd = bookBlocks.find((block) => block.id === SHARED_BLOCKS[SHARED_BLOCKS.length - 1]);
  const spanIds = bookBlocks.filter((block) => block.order >= spanStart.order && block.order <= spanEnd.order).map((block) => block.id);
  const whole = { firstBlockId: SHARED_BLOCKS[0], lastBlockId: SHARED_BLOCKS[SHARED_BLOCKS.length - 1], by: { kind: 'toc', startTocId: SHARED_NODE, endTocId: null } };
  // An ASCII id, as every real one is (generateShareId): openFile reads the
  // file's header id as Latin-1, which the Arabic labels above are not.
  const spanRecord = legacy('سورتان', BOOK, 7000, {
    id: 'span-two-chapters',
    range: { firstBlockId: spanStart.id, lastBlockId: spanEnd.id, by: { kind: 'toc', startTocId: tocNodeId(earlier.number), endTocId: SHARED_NODE } },
    revision: 1, blocks: spanIds.length,
  });
  await idb(page, 'put', 'shareRecords', [
    legacy('عدد مختلف', BOOK, 6000, { range: whole, revision: 1, blocks: SHARED_BLOCKS.length + 1 }),
    spanRecord,
  ]);
  await page.reload();
  await published.getByText('عدد مختلف').waitFor();
  check('a chapter whose ends are in place but whose paragraph count differs: no download, with directions',
    await changed('عدد مختلف'), [true, 0, true]);

  const spanCard = published.locator('div.rounded-md.border', { hasText: 'سورتان' });
  await press(profile, spanCard.getByRole('button', { name: 'Update' }));
  // Found from the list, not the row: the update relabels the row from its
  // headings, and the one open panel stays open through that.
  const spanPanel = published.locator('div', { hasText: 'Update this chapter under the same link' }).last();
  await spanPanel.getByRole('button', { name: 'Download the update' }).waitFor();
  check('a two-chapter span: the same paragraph count before and after',
    (await spanPanel.locator('tbody tr').first().evaluate((tr) => [...tr.querySelectorAll('th, td')].map((cell) => cell.textContent))),
    ['Paragraphs', String(spanIds.length), String(spanIds.length)]);
  const spanDownloading = page.waitForEvent('download');
  await press(profile, spanPanel.getByRole('button', { name: 'Download the update' }));
  const spanFile = readFileSync(await (await spanDownloading).path());
  await spanPanel.getByText('npm run share:add -- --replace').waitFor();
  const spanOpened = await openFile(spanFile, record.key);
  check('a two-chapter span: the update carries exactly the span published, as revision 2',
    [spanOpened.id, spanOpened.bundle.blocks.map((block) => block.id), spanOpened.bundle.revision],
    [spanRecord.id, spanIds, 2]);
  const spanStored = (await idb(page, 'all', 'shareRecords')).find((row) => row.id === spanRecord.id);
  check('a two-chapter span: the record is revision 2, keeps its range, and is labelled from both headings',
    [spanStored.revision, spanStored.range, spanStored.blocks, spanStored.rangeLabel],
    [2, spanRecord.range, spanIds.length, `${surahTitle(earlier)} — ${SHARED_TITLE}`]);

  // ---- step 4: "Publish as" in the share sheet --------------------------------
  //
  // The same range is offered as an update of its record; a wider one is
  // published under the same link and the record takes the new range and
  // count, so Settings' Update still passes its count check; a narrower one
  // says how many paragraphs the link loses; a record from before ranges is
  // preselected by its label and gains a range by re-picking.
  console.log('  -- the owner re-publishes from the share sheet ("Publish as")');
  const later = SURAHS[SURAHS.findIndex((surah) => surah.number === SHARED_SURAH) + 1];
  const laterIds = bookBlocks.filter((block) => block.tocNodeId === tocNodeId(later.number)).map((block) => block.id);
  const earlierIds = bookBlocks.filter((block) => block.tocNodeId === tocNodeId(earlier.number)).map((block) => block.id);
  const widerLabel = `${SHARED_TITLE} — ${surahTitle(later)}`;
  // From before ranges were stored, labelled with the earlier sūrah's title.
  const oldRecord = legacy(surahTitle(earlier), BOOK, 8000, { id: 'old-record-no-range', blocks: earlierIds.length });
  await idb(page, 'put', 'shareRecords', [oldRecord]);
  const ofBook = (await idb(page, 'all', 'shareRecords')).filter((row) => row.bookId === BOOK).length;

  const sheetFor = async (chapter, through) => {
    await page.goto(`${base}#/read/${BOOK}`);
    await page.reload();
    await header.getByText(BOOK_TITLE).waitFor();
    await page.locator('[data-block-id]').first().waitFor();
    await press(profile, page.getByRole('button', { name: 'Contents' }));
    await press(profile, page.getByRole('dialog', { name: 'Table of contents' }).getByRole('button', { name: chapter }));
    await header.getByText(chapter).waitFor({ timeout: 5000 });
    await press(profile, header.getByRole('button', { name: 'Share' }));
    await page.getByText('Publish a chapter').waitFor();
    if (through) {
      await page.locator('select', { has: page.locator('option', { hasText: 'Just this chapter' }) }).selectOption({ label: through });
    }
    await press(profile, page.getByRole('button', { name: 'Preview what will be published' }));
    await page.getByRole('button', { name: /^Download the (file|update)$/ }).waitFor();
  };
  const publishAs = page.getByLabel('Publish as');
  // Waits for the file sealed for that record: its revision line appears only
  // once the reseal is done. The button alone is not enough when another
  // record was preselected, since its label is already "Download the update".
  const asUpdateOf = async (id, revision) => {
    await publishAs.selectOption(id);
    await page.getByText(`replaces the published one as revision ${revision}`).waitFor();
  };
  const downloadUpdate = async (name) => {
    const downloading = page.waitForEvent('download');
    await press(profile, page.getByRole('button', { name: 'Download the update' }));
    const file = await downloading;
    const path = join(dir, name);
    await file.saveAs(path);
    await page.getByText('The link is unchanged.').waitFor();
    return { suggested: file.suggestedFilename(), bytes: readFileSync(path), link: (await page.locator('p.font-mono').textContent()).trim() };
  };
  const recordById = async (id) => (await idb(page, 'all', 'shareRecords')).find((row) => row.id === id);
  const droppedWarning = page.getByText(/of the published version (is|are) not in this range/);

  // The same range: its record, preselected.
  await sheetFor(SHARED_TITLE);
  check('Publish as: the same range is preselected as an update of its record',
    [await publishAs.inputValue(), await page.getByRole('button', { name: 'Download the update' }).count(), await droppedWarning.count()],
    [record.id, 1, 0]);
  check('Publish as: "A new link" and each of this book\'s records, not another book\'s',
    await publishAs.locator('option').evaluateAll((options) => options.map((option) => option.value)).then((values) => [values.length, values[0], values.includes('كتاب محذوف')]),
    [ofBook + 1, '', false]);
  await shot('10-publish-as-same');

  // Wider: through the next sūrah. Nothing has that range, so a new link is
  // the default; the owner picks the record.
  await press(profile, page.getByRole('button', { name: 'Change the range' }));
  await page.locator('select', { has: page.locator('option', { hasText: 'Just this chapter' }) }).selectOption({ label: surahTitle(later) });
  await press(profile, page.getByRole('button', { name: 'Preview what will be published' }));
  await page.getByRole('button', { name: /^Download the (file|update)$/ }).waitFor();
  check('Publish as: a range no record has defaults to a new link', await publishAs.inputValue(), '');
  await asUpdateOf(record.id, 3);
  check('Publish as, wider: nothing dropped, no warning', await droppedWarning.count(), 0);
  await shot('11-publish-as-wider');
  // The label is the previewed range's, not the chapter on screen at
  // Download: scroll the reader under the open sheet to the last sūrah first.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await header.getByText(surahTitle(SURAHS[SURAHS.length - 1])).waitFor({ timeout: 5000 }).catch(() => {});
  const onScreen = await header.getByText(surahTitle(SURAHS[SURAHS.length - 1])).count();
  const wider = await downloadUpdate(`rev3-${record.id}.bin`);
  const widerOpened = await openFile(wider.bytes, record.key);
  const widerIds = [...SHARED_BLOCKS, ...laterIds];
  check('Publish as, wider: the same file name and link', [wider.suggested, wider.link], [`${record.id}.bin`, link]);
  check('Publish as, wider: the same id, the wider paragraphs, revision 3',
    [widerOpened.id, widerOpened.bundle.blocks.map((block) => block.id), widerOpened.bundle.revision, widerOpened.bundle.createdAt],
    [record.id, widerIds, 3, record.createdAt]);
  const widerRecord = await recordById(record.id);
  check('Publish as, wider: the record takes the new range and count, keeps its key and createdAt',
    [widerRecord.range, widerRecord.blocks, widerRecord.revision, widerRecord.key, widerRecord.createdAt, widerRecord.updatedAt],
    [{ firstBlockId: SHARED_BLOCKS[0], lastBlockId: laterIds[laterIds.length - 1], by: { kind: 'toc', startTocId: SHARED_NODE, endTocId: tocNodeId(later.number) } },
      widerIds.length, 3, record.key, record.createdAt, widerOpened.bundle.updatedAt]);
  check('the label is the previewed range\'s, though the reader moved to another sūrah under the sheet',
    [onScreen, widerRecord.rangeLabel], [1, widerLabel]);
  await shot('12-publish-as-updated');

  // Settings' Update on the record "Publish as" wrote: offered, and its count
  // check passes (the record's count is the new file's).
  await page.evaluate(() => {
    window.location.hash = '#/settings/data';
  });
  const widerRow = published.locator('div.rounded-md.border', { hasText: widerLabel });
  await widerRow.waitFor();
  check('after "Publish as", Settings offers Update on the record', await widerRow.getByRole('button', { name: 'Update' }).isEnabled(), true);
  await press(profile, widerRow.getByRole('button', { name: 'Update' }));
  const widerPanel = widerRow.locator('div', { hasText: 'Update this chapter under the same link' }).last();
  await widerPanel.getByRole('button', { name: 'Download the update' }).waitFor({ timeout: 10_000 }).catch(() => {});
  check('after "Publish as", Settings\' rebuild passes its checks: the same paragraph count, rev 3 → 4',
    [await widerPanel.getByRole('button', { name: 'Download the update' }).count(),
      await widerPanel.locator('tbody tr').first().evaluate((tr) => [...tr.querySelectorAll('th, td')].map((cell) => cell.textContent)).catch(() => null),
      await widerPanel.locator('thead th').evaluateAll((cells) => cells.map((cell) => cell.textContent))],
    [1, ['Paragraphs', String(widerIds.length), String(widerIds.length)], ['', 'Published (rev 3)', 'Update (rev 4)']]);
  await press(profile, widerPanel.getByRole('button', { name: 'Cancel' }));

  // Narrower: back to the one sūrah, as an update of the wider record. The
  // next sūrah's paragraphs are what the link loses, and the preview says so.
  await sheetFor(SHARED_TITLE);
  await asUpdateOf(record.id, 4);
  check(`Publish as, narrower: "${laterIds.length} paragraphs of the published version are not in this range"`,
    await page.getByText(`${laterIds.length} paragraphs of the published version are not in this range`).count(), 1);
  await shot('13-publish-as-narrower');
  const narrower = await downloadUpdate(`rev4-${record.id}.bin`);
  const narrowerOpened = await openFile(narrower.bytes, record.key);
  const narrowerRecord = await recordById(record.id);
  check('Publish as, narrower: accepted after the warning: the one sūrah, revision 4, the record\'s range and count',
    [narrowerOpened.id, narrowerOpened.bundle.blocks.map((block) => block.id), narrowerOpened.bundle.revision,
      narrowerRecord.range, narrowerRecord.blocks, narrowerRecord.revision, narrowerRecord.rangeLabel],
    [record.id, SHARED_BLOCKS, 4, record.range, SHARED_BLOCKS.length, 4, SHARED_TITLE]);

  // A record from before ranges: preselected by its label, which is only a
  // guess the owner sees (Q4); what it published cannot be counted, and the
  // preview says that instead of a number.
  await sheetFor(surahTitle(earlier));
  check('Publish as: a record from before ranges is preselected by its label',
    [await publishAs.inputValue(), await page.getByText('The paragraphs this link published cannot be counted now').count()],
    [oldRecord.id, 1]);
  await shot('14-publish-as-old-record');
  const repicked = await downloadUpdate(`rev2-${oldRecord.id}.bin`);
  const repickedOpened = await openFile(repicked.bytes, oldRecord.key);
  const repickedRecord = await recordById(oldRecord.id);
  check('Publish as, old record: the same id, the re-picked sūrah, revision 2',
    [repicked.suggested, repickedOpened.id, repickedOpened.bundle.blocks.map((block) => block.id), repickedOpened.bundle.revision],
    [`${oldRecord.id}.bin`, oldRecord.id, earlierIds, 2]);
  check('Publish as, old record: it gains a range and the right count, and keeps its key and createdAt',
    [repickedRecord.range, repickedRecord.blocks, repickedRecord.revision, repickedRecord.key, repickedRecord.createdAt],
    [{ firstBlockId: earlierIds[0], lastBlockId: earlierIds[earlierIds.length - 1], by: { kind: 'toc', startTocId: tocNodeId(earlier.number), endTocId: null } },
      earlierIds.length, 2, oldRecord.key, oldRecord.createdAt]);

  await context.close();
  return { id: record.id, key: record.key, bytes, filePath, updateBytes, updatePath, widerBytes: wider.bytes, widerIds };
}

// ---- the visitor's side ------------------------------------------------------------

/** Every paragraph the reader renders, by scrolling the page from top to bottom. */
async function renderedBlocks(page) {
  const seen = new Set();
  await page.evaluate(() => window.scrollTo(0, 0));
  for (let step = 0; step < 100; step++) {
    await page.waitForTimeout(120);
    for (const id of await page.locator('[data-block-id]').evaluateAll((rows) => rows.map((row) => row.dataset.blockId))) {
      seen.add(id);
    }
    const atEnd = await page.evaluate(() => window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2);
    if (atEnd) break;
    await page.evaluate(() => window.scrollBy(0, Math.round(window.innerHeight * 0.7)));
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(200);
  return seen;
}

async function visitorSide(browser, base, profile, dir, share, scenario) {
  console.log(`  -- the visitor: ${scenario.label}`);
  const context = await newContext(browser, profile);
  const log = [];
  await serveShares(context, base, {
    raw: new Map(scenario.raw ? [[share.id, share.bytes]] : []),
    deployed: new Map(scenario.deployed ? [[share.id, share.bytes]] : []),
    log,
  });
  const page = await context.newPage();
  watchErrors(page);
  await page.goto(`${base}#/share/${share.id}/${share.key}`);

  if (scenario.loads) {
    const header = page.locator('header').first();
    await header.getByText(BOOK_TITLE).waitFor({ timeout: 15_000 });
    await page.locator('[data-block-id]').first().waitFor();
    check(`${scenario.name}: fetched from`, log, scenario.log);
    check(`${scenario.name}: the header names the book and the sūrah`,
      [await header.getByText(BOOK_TITLE).count(), await header.getByText(SHARED_TITLE).count()], [1, 1]);
    check(`${scenario.name}: no Share button in a shared view`, await header.getByRole('button', { name: 'Share' }).count(), 0);
    const seen = await renderedBlocks(page);
    check(`${scenario.name}: ${SHARED_BLOCKS.length} paragraphs, exactly the chapter's`, sorted(seen), sorted(SHARED_BLOCKS));
    // The card panel sits beside the text at 960×600 and is a bottom sheet
    // behind a handle at 600×960 (useLayoutMode): each profile says which, so
    // a missing handle fails rather than skipping the check.
    const handle = page.getByRole('button', { name: /^▲ Cards/ });
    check(`${scenario.name}: ${profile.cardsHandle ? 'a cards handle' : 'no cards handle (the panel is beside the text)'}`,
      await handle.count(), profile.cardsHandle ? 1 : 0);
    if (profile.cardsHandle && (await handle.count()) === 1) {
      check(`${scenario.name}: the cards handle counts the chapter's cards`,
        (await handle.textContent()).trim(), `▲ Cards (${SHARED_CARDS.length})`);
      await press(profile, handle);
    }
    const english = page.getByText(CARD_ENGLISH);
    await english.waitFor({ timeout: 5000 }).catch(() => {});
    check(`${scenario.name}: a card's English is on screen`, await english.isVisible(), true);
    check(`${scenario.name}: the first version: no card added since`, await page.getByText(ADDED_ENGLISH).count(), 0);
  } else {
    await page.getByText('This shared chapter could not be found.').waitFor({ timeout: 15_000 }).catch(() => {});
    check(`${scenario.name}: fetched from`, log, scenario.log);
    check(`${scenario.name}: "could not be found"`, await page.getByText('This shared chapter could not be found.').count(), 1);
    const detail = await page.getByText(/^Tried 3 location\(s\)/).textContent().catch(() => '');
    check(`${scenario.name}: the detail names the three 404s`,
      /^Tried 3 location\(s\) — 404 from proxy\.example\.test; 404 from raw\.githubusercontent\.com; 404 from [^;]+\.$/.test(detail ?? ''), true);
  }
  await page.screenshot({ path: join(dir, `${scenario.shot}.png`) });
  await context.close();
}

const SCENARIOS = [
  {
    name: 'on GitHub', label: 'the file on GitHub', shot: '06-visitor', raw: true, deployed: false, loads: true,
    log: [['proxy', 404], ['raw', 200]],
  },
  {
    name: 'GitHub 404, deployed copy', label: 'GitHub answers 404, the last deploy has the file', shot: '07-visitor-fallback',
    raw: false, deployed: true, loads: true, log: [['proxy', 404], ['raw', 404], ['deployed', 200]],
  },
  {
    name: 'both 404', label: 'neither has the file', shot: '08-visitor-missing', raw: false, deployed: false, loads: false,
    log: [['proxy', 404], ['raw', 404], ['deployed', 404]],
  },
];

/**
 * After the update: a visitor whose GitHub (its cache) still serves the first
 * version sees that; a reload once it serves the update shows the new card,
 * under the same link.
 */
async function visitorAfterUpdate(browser, base, profile, dir, share) {
  console.log('  -- the visitor after the update: GitHub\'s cache, then the update');
  const context = await newContext(browser, profile);
  const log = [];
  const raw = new Map([[share.id, share.bytes]]);
  await serveShares(context, base, { raw, deployed: new Map(), log });
  const page = await context.newPage();
  watchErrors(page);
  const cards = async () => {
    await page.locator('header').first().getByText(BOOK_TITLE).waitFor({ timeout: 15_000 });
    const handle = page.getByRole('button', { name: /^▲ Cards/ });
    if (profile.cardsHandle && (await handle.count()) === 1) await press(profile, handle);
    await page.getByText(CARD_ENGLISH).waitFor({ timeout: 5000 }).catch(() => {});
    return [await page.getByText(CARD_ENGLISH).isVisible(), await page.getByText(ADDED_ENGLISH).count()];
  };
  await page.goto(`${base}#/share/${share.id}/${share.key}`);
  check('update not yet past GitHub\'s cache: the first version', await cards(), [true, 0]);
  raw.set(share.id, share.updateBytes);
  await page.reload();
  const [first, added] = await cards();
  await page.getByText(ADDED_ENGLISH).waitFor({ timeout: 5000 }).catch(() => {});
  check('a reload once GitHub serves the update: the new card, same link',
    [first, await page.getByText(ADDED_ENGLISH).isVisible(), added], [true, true, 1]);
  check('both loads from GitHub, after the proxy\'s 404', log, [['proxy', 404], ['raw', 200], ['proxy', 404], ['raw', 200]]);
  await page.screenshot({ path: join(dir, '09-visitor-updated.png') });
  await context.close();
}

/** The wider file "Publish as" sealed under the first link: a visitor sees it, whole. */
async function visitorWider(browser, base, profile, dir, share) {
  console.log('  -- the visitor after "Publish as" widened the range');
  const context = await newContext(browser, profile);
  const log = [];
  await serveShares(context, base, { raw: new Map([[share.id, share.widerBytes]]), deployed: new Map(), log });
  const page = await context.newPage();
  watchErrors(page);
  await page.goto(`${base}#/share/${share.id}/${share.key}`);
  await page.locator('header').first().getByText(BOOK_TITLE).waitFor({ timeout: 15_000 });
  await page.locator('[data-block-id]').first().waitFor();
  check('the wider file under the same link: every paragraph of both sūrahs and no other',
    sorted(await renderedBlocks(page)), sorted(share.widerIds));
  check('the wider file: fetched from GitHub', log, [['proxy', 404], ['raw', 200]]);
  await page.screenshot({ path: join(dir, '15-visitor-wider.png') });
  await context.close();
}

// ---- share:add ---------------------------------------------------------------------

function shareAddPart(first, second) {
  console.log('\n=== share:add (Node, in a temporary folder) ===');
  const temp = mkdtempSync(join(tmpdir(), 'verify-share-add-'));
  try {
    const downloads = join(temp, 'Downloads');
    const shares = join(temp, 'public', 'shares');
    mkdirSync(downloads, { recursive: true });
    const run = (...args) => {
      const result = spawnSync(process.execPath, [join(ROOT, 'scripts/share-add.mjs'), ...args], { cwd: temp, encoding: 'utf8' });
      return { status: result.status, out: `${result.stdout}${result.stderr}` };
    };
    const filed = join(shares, `${first.id}.bin`);

    // A browser's name for the download.
    const renamed = join(downloads, 'chapter (1).bin');
    copyFileSync(first.filePath, renamed);
    let result = run(renamed);
    check('a renamed download: filed under its id', [result.status, existsSync(filed) && readFileSync(filed).equals(first.bytes)], [0, true]);
    check('a renamed download: its line', result.out.includes(`chapter (1).bin  ->  public/shares/${first.id}.bin`) && result.out.includes('1 bundle(s) filed'), true);
    check('a renamed download outside public/shares/ is copied, not moved', existsSync(renamed), true);

    // The same file again.
    result = run(renamed);
    check('the same file again: skipped as identical',
      [result.status, result.out.includes(`already present, identical: ${first.id}.bin`), result.out.includes('0 bundle(s) filed')],
      [0, true, true]);
    check('the same file again: the filed copy is unchanged', readFileSync(filed).equals(first.bytes), true);

    // A different file under the same id, the update (step 5, D7): refused
    // without --replace, with both sizes and the command to run again, and
    // nothing written; replaced with it, the flag after the path or before.
    const different = first.updateBytes;
    const differentPath = join(downloads, 'chapter (2).bin');
    copyFileSync(first.updatePath, differentPath);
    result = run(differentPath);
    check('a different file with the same id, without --replace: refused, exit 1, the filed copy untouched',
      [result.status, readFileSync(filed).equals(first.bytes), result.out.includes('0 bundle(s) filed, 1 refused')],
      [1, true, true]);
    check('the refusal names the id, both sizes and times, and the command with --replace',
      [result.out.includes(`refused: chapter (2).bin has the id ${first.id}`),
        result.out.includes(`public/shares/${first.id}.bin: ${first.bytes.length.toLocaleString('en-US')} bytes, modified `),
        result.out.includes(`chapter (2).bin: ${different.length.toLocaleString('en-US')} bytes, modified `),
        result.out.includes(`npm run share:add -- --replace "${differentPath}"`)],
      [true, true, true, true]);
    result = run(differentPath, '--replace');
    check('with --replace after the path: replaced, with a line',
      [result.status, result.out.includes(`replacing ${first.id}.bin (${first.bytes.length} → ${different.length} bytes)`), readFileSync(filed).equals(different)],
      [0, true, true]);
    const wider = join(downloads, `${first.id}.bin`);
    writeFileSync(wider, first.widerBytes);
    result = run('--replace', wider);
    check('with --replace before the path: replaced again (the "Publish as" file)',
      [result.status, result.out.includes(`replacing ${first.id}.bin (${different.length} → ${first.widerBytes.length} bytes)`), readFileSync(filed).equals(first.widerBytes)],
      [0, true, true]);
    result = run(wider);
    check('the same file again after a replace: skipped as identical, without the flag',
      [result.status, result.out.includes(`already present, identical: ${first.id}.bin`)], [0, true]);
    result = run('--force', wider);
    check('an unknown option: the usage, exit 1, nothing filed',
      [result.status, result.out.includes('Unknown option: --force'), result.out.includes('[--replace]')], [1, true, true]);

    // A misnamed file already inside public/shares/, with the folder named:
    // renamed in place, the README beside it left alone.
    writeFileSync(join(shares, 'README.md'), '# not a bundle\n');
    copyFileSync(second.filePath, join(shares, 'misnamed.bin'));
    result = run(shares);
    const left = sorted(readdirSync(shares));
    check('a misnamed file inside public/shares/: renamed in place',
      [result.status, result.out.includes(`misnamed.bin  ->  ${second.id}.bin  (renamed in place)`), left],
      [0, true, sorted([`${first.id}.bin`, `${second.id}.bin`, 'README.md'])]);
    check('the folder scan: the README is not reported', result.out.includes('README.md'), false);

    // In a folder, the same rule per file: a misnamed copy inside
    // public/shares/ whose id's file differs stays misnamed without the flag,
    // and is renamed over it with the flag.
    copyFileSync(first.filePath, join(shares, 'stale.bin'));
    result = run(shares);
    check('a folder scan meeting a different same-id file: refused, exit 1, both files left as they were',
      [result.status, result.out.includes(`refused: stale.bin has the id ${first.id}`), existsSync(join(shares, 'stale.bin')), readFileSync(filed).equals(first.widerBytes)],
      [1, true, true, true]);
    result = run(shares, '--replace');
    check('the same scan with --replace: renamed in place over it',
      [result.status, result.out.includes(`stale.bin  ->  ${first.id}.bin  (renamed in place)`), existsSync(join(shares, 'stale.bin')), readFileSync(filed).equals(first.bytes)],
      [0, true, false, true]);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

// ---- by āyāt (step 8) --------------------------------------------------------------

/**
 * The paragraph mode's window, read from the source so it is not copied by
 * hand: each select may list at most 2 × ADJUST_WINDOW + 1 paragraphs.
 */
const ADJUST_WINDOW = Number(
  /export const ADJUST_WINDOW = (\d+);/.exec(readFileSync(join(ROOT, 'src/ui/reader/ShareByAyat.tsx'), 'utf8'))[1],
);
const PAST_THE_CAP_TEXT = 'One link holds at most one ḥizb (four rubʿ). Publish the next part as a new link.';

/** Block ids from `first` to `last`, in the book's reading order. */
function idsBetween(rows, first, last) {
  const ordered = [...rows.blocks].sort((a, b) => a.order - b.order).map((block) => block.id);
  return ordered.slice(ordered.indexOf(first), ordered.indexOf(last) + 1);
}

/** The lemma block of an āyah of the tafsīr, as verify-share-core's lemmaBlock. */
const lemmaBlock = (ayah) => LEMMAS.find((lemma) => lemma.ayah === ayah)?.blockId ?? `no lemma ${ayah}`;

/** Open a book in the reader, Share, and wait for the sheet. */
async function openShare(page, base, profile, bookId, title) {
  await page.evaluate((hash) => {
    window.location.hash = hash;
  }, `#/read/${bookId}`);
  await page.reload();
  const header = page.locator('header').first();
  await header.getByText(title).waitFor();
  await page.locator('[data-block-id]').first().waitFor();
  return header;
}

/** What the sheet's Starts and Ends lines name, by block id. */
async function boundaries(page) {
  return [
    await page.locator('[data-share-starts]').first().getAttribute('data-share-starts'),
    await page.locator('[data-share-ends]').first().getAttribute('data-share-ends'),
  ];
}

/** Move a select's choice `by` options (a negative number moves up), or to its last with 'last'. */
async function stepSelect(page, selector, by) {
  const [index, count] = await page.locator(selector).evaluate((select) => [select.selectedIndex, select.options.length]);
  await page.locator(selector).selectOption({ index: by === 'last' ? count - 1 : index + by });
}

/** Update a Published chapters row from Settings and return the file opened, and the stored record after. */
async function updateRow(page, profile, dir, label, record, name) {
  await page.evaluate(() => {
    window.location.hash = '#/settings/data';
  });
  const published = page.locator('section').filter({ has: page.locator('h2', { hasText: 'Published chapters' }) }).last();
  const row = published.locator('div.rounded-md.border', { hasText: label }).first();
  await row.waitFor();
  const enabled = await row.getByRole('button', { name: 'Update' }).isEnabled();
  await press(profile, row.getByRole('button', { name: 'Update' }));
  const panel = row.locator('div', { hasText: 'Update this chapter under the same link' }).last();
  await panel.getByRole('button', { name: 'Download the update' }).waitFor();
  const updating = page.waitForEvent('download');
  await press(profile, panel.getByRole('button', { name: 'Download the update' }));
  const update = await updating;
  const path = join(dir, `${name}-rev2-${update.suggestedFilename()}`);
  await update.saveAs(path);
  await panel.getByText('npm run share:add -- --replace').waitFor();
  const opened = await openFile(readFileSync(path), record.key);
  const stored = (await idb(page, 'all', 'shareRecords')).find((entry) => entry.id === record.id);
  await press(profile, panel.getByRole('button', { name: 'Done' }));
  return { enabled, opened, stored };
}

/** Preview, download a new link, and return the file opened with its record. */
async function publishNew(page, profile, dir, name) {
  await press(profile, page.getByRole('button', { name: 'Preview what will be published' }));
  await page.getByRole('button', { name: 'Download the file' }).waitFor();
  const boundary = await boundaries(page);
  const downloading = page.waitForEvent('download');
  await press(profile, page.getByRole('button', { name: 'Download the file' }));
  const download = await downloading;
  const path = join(dir, `${name}-${download.suggestedFilename()}`);
  await download.saveAs(path);
  const bytes = readFileSync(path);
  await page.getByText('The file must be named exactly').waitFor();
  const link = (await page.locator('p.font-mono').textContent()).trim();
  const [, id] = /#\/share\/([^/]+)\//.exec(link);
  const record = (await idb(page, 'all', 'shareRecords')).find((row) => row.id === id);
  const opened = await openFile(bytes, record.key);
  return { bytes, link, record, bundle: opened.bundle, boundary };
}

async function ayahSide(browser, base, profile, dir) {
  console.log('  -- by āyāt');
  const context = await newContext(browser, profile);
  await serveShares(context, base, { raw: new Map(), deployed: new Map(), log: [] });
  const page = await context.newPage();
  watchErrors(page);
  const shot = (file) => page.screenshot({ path: join(dir, `${file}.png`) });

  await page.goto(base);
  await page.evaluate(() => {
    localStorage.setItem('shamela-reader.onboarded', '1');
    localStorage.setItem('shamela-reader.catalogOffered', '1');
  });
  await page.waitForFunction(async () =>
    (await indexedDB.databases()).some((db) => db.name === 'shamela-reader' && db.version >= 14),
  );
  const tafsir = tafsirRows();
  for (const rows of [tafsir, longRows(), genericRows()]) {
    for (const [store, list] of Object.entries(rows)) await idb(page, 'put', store, list);
  }

  // ---- the tafsīr: a rubʿ, as the core check places it ----------------------
  const [atSurah, inside] = RUB_STARTS_IN_BOOK;
  const blocksOf = (n) => BLOCKS_BY_SURAH.get(n) ?? [];
  const lastSurah = SURAHS[SURAHS.length - 1].number;
  // verify-share-core's "rubʿ <atSurah.rub>" and "rubʿ <inside.rub>" spans.
  const lastOfMidRange = (() => {
    const ids = blocksOf(inside.surah);
    return ids[ids.indexOf(lemmaBlock(`${inside.surah}:${inside.ayah + 1}`)) - 1];
  })();
  const rubAt = [blocksOf(atSurah.surah)[0], lastOfMidRange];
  const rubInside = [lemmaBlock(`${inside.surah}:${inside.ayah + 1}`), blocksOf(lastSurah).at(-1)];

  let header = await openShare(page, base, profile, BOOK, BOOK_TITLE);
  // The rubʿ's own opening heading on screen (the heading of the sūrah whose
  // first āyah starts the rubʿ): the sheet opens on that rubʿ, the unit whose span holds
  // the paragraph on screen (D10, the owner's answer of 2026-12-13), not the
  // rubʿ of the last lemma before the heading.
  {
    const openingTitle = surahTitle(SURAHS.find((surah) => surah.number === atSurah.surah));
    await press(profile, page.getByRole('button', { name: 'Contents' }));
    await press(profile, page.getByRole('dialog', { name: 'Table of contents' }).getByRole('button', { name: openingTitle }));
    await header.getByText(openingTitle).waitFor({ timeout: 5000 }).catch(() => {});
    await press(profile, header.getByRole('button', { name: 'Share' }));
    await page.getByText('Publish a chapter').waitFor();
    await press(profile, page.getByRole('button', { name: 'By āyāt' }));
    await page.locator('#share-unit').waitFor();
    check(`By āyāt: with sūrah ${atSurah.surah}'s heading on screen, the sheet opens on rubʿ ${atSurah.rub}, the one it opens`,
      await page.locator('#share-unit').inputValue(), String(atSurah.rub));
    await shot('19-by-ayat-opening-heading');
    header = await openShare(page, base, profile, BOOK, BOOK_TITLE);
  }
  // And with the sūrah after it on screen, inside the same rubʿ.
  const onScreen = SURAHS[SURAHS.findIndex((surah) => surah.number === atSurah.surah) + 1];
  if (onScreen.number >= inside.surah) throw new Error('verify-share: the sūrah after the rubʿ start is not inside the rubʿ');
  const atTitle = surahTitle(onScreen);
  await press(profile, page.getByRole('button', { name: 'Contents' }));
  await press(profile, page.getByRole('dialog', { name: 'Table of contents' }).getByRole('button', { name: atTitle }));
  await header.getByText(atTitle).waitFor({ timeout: 5000 }).catch(() => {});
  await press(profile, header.getByRole('button', { name: 'Share' }));
  await page.getByText('Publish a chapter').waitFor();
  check('By āyāt: offered on the tafsīr, "By chapter" pressed first',
    [await page.getByRole('button', { name: 'By āyāt' }).isEnabled(),
      await page.getByRole('button', { name: 'By chapter' }).getAttribute('aria-pressed')],
    [true, 'true']);
  await press(profile, page.getByRole('button', { name: 'By āyāt' }));
  await page.locator('#share-unit').waitFor();
  check(`By āyāt: Rubʿ, opening at rubʿ ${atSurah.rub}, the one on screen (sūrah ${onScreen.number})`,
    [await page.locator('#share-unit-kind').inputValue(), await page.locator('#share-unit').inputValue()],
    ['rub', String(atSurah.rub)]);
  check(`By āyāt: rubʿ ${atSurah.rub}'s Starts and Ends are the core check's paragraphs`, await boundaries(page), rubAt);
  await shot('20-by-ayat');

  const rub = await publishNew(page, profile, dir, `rub${atSurah.rub}`);
  const rubIds = idsBetween(tafsir, ...rubAt);
  check('By āyāt: the preview showed the same Starts and Ends', rub.boundary, rubAt);
  check(`By āyāt: the file holds exactly rubʿ ${atSurah.rub}'s paragraphs`, rub.bundle.blocks.map((block) => block.id), rubIds);
  check('By āyāt: the record says how it was chosen (D2)', rub.record.range, {
    firstBlockId: rubAt[0], lastBlockId: rubAt[1],
    by: { kind: 'ayah', unit: 'rub', first: atSurah.rub, last: atSurah.rub, from: `${atSurah.surah}:1`, to: RANGE_ENTITY.split('-')[1] },
  });
  await shot('21-by-ayat-published');

  // The visitor sees exactly those paragraphs.
  {
    const visitor = await newContext(browser, profile);
    await serveShares(visitor, base, { raw: new Map([[rub.record.id, rub.bytes]]), deployed: new Map(), log: [] });
    const view = await visitor.newPage();
    watchErrors(view);
    await view.goto(`${base}#/share/${rub.record.id}/${rub.record.key}`);
    await view.locator('header').first().getByText(BOOK_TITLE).waitFor({ timeout: 15_000 });
    await view.locator('[data-block-id]').first().waitFor();
    check(`By āyāt: the visitor sees exactly rubʿ ${atSurah.rub}'s ${rubIds.length} paragraphs`, sorted(await renderedBlocks(view)), sorted(rubIds));
    await view.screenshot({ path: join(dir, '22-by-ayat-visitor.png') });
    await visitor.close();
  }

  // ---- Adjust by paragraph: one later start, one earlier end ----------------
  await page.keyboard.press('Escape');
  header = await openShare(page, base, profile, BOOK, BOOK_TITLE);
  await press(profile, header.getByRole('button', { name: 'Share' }));
  await press(profile, page.getByRole('button', { name: 'By āyāt' }));
  await page.locator('#share-unit').selectOption(String(inside.rub));
  check(`rubʿ ${inside.rub}'s Starts and Ends are the core check's paragraphs`, await boundaries(page), rubInside);
  const insideLabel = (await page.locator('#share-unit option:checked').textContent()).trim();
  await press(profile, page.getByRole('button', { name: 'Adjust by paragraph' }));
  await page.locator('#share-starts').waitFor();
  check('Adjust by paragraph: the carried start and end are preselected', await boundaries(page), rubInside);
  const insideIds = idsBetween(tafsir, ...rubInside);
  const narrowed = [insideIds[1], insideIds[insideIds.length - 2]];
  const step = (selector, by) => stepSelect(page, selector, by);
  await step('#share-starts', 1);
  await step('#share-ends', -1);
  check('Adjust by paragraph: Starts and Ends move one paragraph in', await boundaries(page), narrowed);
  check('Adjust by paragraph: no Ends before the chosen Starts',
    await page.locator('#share-ends option').evaluateAll((options, starts) =>
      options.some((option) => Number(option.value) < starts), Number(await page.locator('#share-starts').inputValue())),
    false);
  await shot('23-by-paragraphs');
  const adjusted = await publishNew(page, profile, dir, 'adjusted');
  const narrowedIds = idsBetween(tafsir, ...narrowed);
  check('Adjust by paragraph: the file holds exactly the paragraphs chosen', adjusted.bundle.blocks.map((block) => block.id), narrowedIds);
  check('Adjust by paragraph: recorded as paragraphs, under the unit\'s label',
    [adjusted.record.range, adjusted.record.rangeLabel],
    [{ firstBlockId: narrowed[0], lastBlockId: narrowed[1], by: { kind: 'blocks', fromLabel: insideLabel } }, insideLabel]);

  // Settings' Update keeps exactly those paragraphs.
  const adjustedUpdate = await updateRow(page, profile, dir, insideLabel, adjusted.record, 'adjusted');
  check('Update: offered on the paragraph record', adjustedUpdate.enabled, true);
  check('Update of the paragraph record: the same id, revision 2, exactly the paragraphs chosen',
    [adjustedUpdate.opened.id, adjustedUpdate.opened.bundle.revision, adjustedUpdate.opened.bundle.blocks.map((block) => block.id)],
    [adjusted.record.id, 2, narrowedIds]);
  check('Update of the paragraph record: its range and label kept',
    [adjustedUpdate.stored.range, adjustedUpdate.stored.rangeLabel, adjustedUpdate.stored.revision],
    [adjusted.record.range, insideLabel, 2]);
  // …and of the record by āyāt: exactly the rubʿ's paragraphs again.
  const rubUpdate = await updateRow(page, profile, dir, rub.record.rangeLabel, rub.record, `rub${atSurah.rub}`);
  check(`Update of the āyāt record: offered, revision 2, exactly rubʿ ${atSurah.rub}'s paragraphs, its range kept`,
    [rubUpdate.enabled, rubUpdate.opened.bundle.revision, rubUpdate.opened.bundle.blocks.map((block) => block.id), rubUpdate.stored.range],
    [true, 2, rubIds, rub.record.range]);
  await shot('24-by-paragraphs-updated');

  // ---- the long tafsīr: the cap ----------------------------------------------
  header = await openShare(page, base, profile, LONG_BOOK, LONG_BOOK_TITLE);
  await press(profile, header.getByRole('button', { name: 'Share' }));
  await press(profile, page.getByRole('button', { name: 'By āyāt' }));
  await page.locator('#share-unit').selectOption(String(RUN.first));
  const through = page.locator('#share-through');
  check(`Through rubʿ ${RUN.first}: the next three within the cap, then rubʿ ${PAST_RUN.last} past it`,
    await through.locator('option').evaluateAll((options) => options.map((option) => option.value)),
    ['', ...[RUN.first + 1, RUN.first + 2, RUN.last, PAST_RUN.last].map(String)]);
  await through.selectOption(String(RUN.last));
  const lemmaAfterRun = LONG_LEMMAS.get(PAST_RUN_START);
  const longIds = LONG_BLOCKS_BY_SURAH.get(LONG_SURAH);
  check(`rubʿ ${RUN.first}–${RUN.last}, across ḥizb ${HIZB_IN_RUN}'s start: offered, from al-Aḥzāb's heading`,
    [await page.getByRole('alert').count(), await page.getByRole('button', { name: 'Preview what will be published' }).isEnabled(),
      (await boundaries(page))[0]],
    [0, true, longIds[0]]);
  check(`…to the paragraph before rubʿ ${PAST_RUN.last}'s first lemma (${PAST_RUN_START})`,
    (await boundaries(page))[1], longIds[longIds.indexOf(lemmaAfterRun) - 1]);
  await shot('25-four-rubs');
  await through.selectOption(String(PAST_RUN.last));
  check(`rubʿ ${PAST_RUN.first}–${PAST_RUN.last}: refused with D4's sentence, Preview disabled`,
    [(await page.getByRole('alert').textContent())?.trim(),
      await page.getByRole('button', { name: 'Preview what will be published' }).isEnabled()],
    ['One link holds at most one ḥizb (four rubʿ). Publish the next part as a new link.', false]);
  await shot('26-past-the-cap');

  // Paragraph mode from the four-rubʿ run: each select a window, and a
  // widening into the fifth rubʿ refused as the āyāt pick is (D4).
  await through.selectOption(String(RUN.last));
  await press(profile, page.getByRole('button', { name: 'Adjust by paragraph' }));
  await page.locator('#share-starts').waitFor();
  check(`By paragraphs: each select lists at most 2 × ${ADJUST_WINDOW} + 1 paragraphs`,
    [await page.locator('#share-starts option').count() <= 2 * ADJUST_WINDOW + 1,
      await page.locator('#share-ends option').count() <= 2 * ADJUST_WINDOW + 1],
    [true, true]);
  check('By paragraphs: the four-rubʿ run as carried is within the cap',
    [await page.getByRole('alert').count(), await page.getByRole('button', { name: 'Preview what will be published' }).isEnabled()],
    [0, true]);
  await stepSelect(page, '#share-ends', 'last');
  check(`By paragraphs: widened into rubʿ ${PAST_RUN.last}'s first lemma, refused with D4's sentence, Preview disabled`,
    [(await page.getByRole('alert').textContent())?.trim(),
      await page.getByRole('button', { name: 'Preview what will be published' }).isEnabled()],
    [PAST_THE_CAP_TEXT, false]);
  await shot('26a-by-paragraphs-past-the-cap');
  await press(profile, page.getByRole('button', { name: 'Back to the āyāt' }));

  await page.locator('#share-unit-kind').selectOption('hizb');
  check(`Ḥizb: ${HIZB_IN_RUN} offered, with no "Through" (one ḥizb is the cap)`,
    [await page.locator('#share-unit option').evaluateAll((options) => options.map((option) => option.value)).then((values) => values.includes(String(HIZB_IN_RUN))),
      await page.locator('#share-through').count()],
    [true, 0]);
  await page.locator('#share-unit').selectOption(String(HIZB_IN_RUN));
  check(`Ḥizb ${HIZB_IN_RUN}: Preview enabled`, await page.getByRole('button', { name: 'Preview what will be published' }).isEnabled(), true);

  await page.locator('#share-unit-kind').selectOption('surah');
  check(`Sūrah: al-Sajda (${SHORT_SURAH}) offered, al-Aḥzāb (${LONG_SURAH}) not, and the sheet says why`,
    [await page.locator('#share-unit option').evaluateAll((options) => options.map((option) => option.value)),
      await page.getByText('One sūrah is longer than one ḥizb').count()],
    [[String(SHORT_SURAH)], 1]);
  check('Sūrah: al-Sajda can be previewed', await page.getByRole('button', { name: 'Preview what will be published' }).isEnabled(), true);
  await shot('27-surahs');

  // Paragraph mode from one rubʿ, widened one paragraph into the next rubʿ's
  // first lemma: two rubʿ, within the cap, published as chosen.
  await page.locator('#share-unit-kind').selectOption('rub');
  await page.locator('#share-unit').selectOption(String(RUN.first));
  const oneRub = await boundaries(page);
  await press(profile, page.getByRole('button', { name: 'Adjust by paragraph' }));
  await page.locator('#share-ends').waitFor();
  await stepSelect(page, '#share-ends', 1);
  const longRows_ = longRows();
  const widenedIds = idsBetween(longRows_, oneRub[0], idsBetween(longRows_, oneRub[1], longIds.at(-1))[1]);
  check(`By paragraphs: rubʿ ${RUN.first} widened by one paragraph is within the cap`,
    [await page.getByRole('alert').count(), await boundaries(page)], [0, [widenedIds[0], widenedIds.at(-1)]]);
  const widened = await publishNew(page, profile, dir, 'widened');
  check('By paragraphs: the widened choice is published as chosen, recorded as paragraphs',
    [widened.bundle.blocks.map((block) => block.id), widened.record.range.by.kind], [widenedIds, 'blocks']);

  // ---- a generic book: no āyāt ------------------------------------------------
  header = await openShare(page, base, profile, GENERIC_BOOK, GENERIC_BOOK_TITLE);
  await press(profile, header.getByRole('button', { name: 'Share' }));
  await page.getByText('Publish a chapter').waitFor();
  check('a generic book: "By āyāt" disabled, with the reason',
    [await page.getByRole('button', { name: 'By āyāt' }).isEnabled(),
      await page.getByText('No verses with references were found in this book. Use chapters, or run Re-detect in Settings.').count()],
    [false, 1]);
  await shot('28-generic-no-ayat');
  await context.close();
}

// ---- through the proxy (part 3, step 14) -------------------------------------------

/** The share sheet's preview for the shared sūrah, from a fresh load of the book. */
async function openSheetPreview(page, base, profile) {
  await page.goto(`${base}#/read/${BOOK}`);
  await page.reload();
  const header = page.locator('header').first();
  await header.getByText(BOOK_TITLE).waitFor();
  await page.locator('[data-block-id]').first().waitFor();
  await press(profile, page.getByRole('button', { name: 'Contents' }));
  await press(profile, page.getByRole('dialog', { name: 'Table of contents' }).getByRole('button', { name: SHARED_TITLE }));
  await header.getByText(SHARED_TITLE).waitFor({ timeout: 5000 }).catch(() => {});
  await press(profile, header.getByRole('button', { name: 'Share' }));
  await page.getByText('Publish a chapter').waitFor();
  await press(profile, page.getByRole('button', { name: 'Preview what will be published' }));
  await page.getByText('How to publish').waitFor();
}

/** Every row of every store, as one string: where a token must not be. */
async function wholeDatabase(page) {
  return page.evaluate(async () => {
    const db = await new Promise((ok, fail) => {
      const request = indexedDB.open('shamela-reader');
      request.onsuccess = () => ok(request.result);
      request.onerror = () => fail(request.error);
    });
    try {
      const out = [];
      for (const name of db.objectStoreNames) {
        const rows = await new Promise((ok, fail) => {
          const request = db.transaction(name, 'readonly').objectStore(name).getAll();
          request.onsuccess = () => ok(request.result);
          request.onerror = () => fail(request.error);
        });
        out.push(JSON.stringify(rows));
      }
      return out.join('\n');
    } finally {
      db.close();
    }
  });
}

/** Neither token in the page's DOM (attributes and input values included), its console, or IndexedDB. */
async function tokenNowhere(page, consoleLines, where) {
  // Settings keeps every tab mounted, so while any of it is open the
  // Publishing chapters section's token field holds the saved token as its
  // value, and React mirrors that into the attribute (FOUND_ISSUES 242, left
  // for the owner). That one field, found by its section's heading, may hold it,
  // once, and only on a #/settings page. The token anywhere else, a second
  // time, or in any other field (another password field included) fails.
  const dom = await page.evaluate((tokens) => {
    // The token's password field in the "Publishing chapters" section, folded
    // or not (folded is hidden, not unmounted). The section's other one, the
    // Gemini key for shared chapters, is told apart by its label and may not
    // hold the token.
    const tokenField = (root) => {
      if (!location.hash.startsWith('#/settings')) return null;
      const heading = [...root.querySelectorAll('h2')].find((h2) => h2.textContent === 'Publishing chapters');
      const fields = heading?.closest('section')
        ?.querySelectorAll('input[type="password"]:not([aria-label="Gemini key for shared chapters"])') ?? [];
      return fields.length === 1 ? fields[0] : null;
    };
    const clone = document.documentElement.cloneNode(true);
    const html = clone.outerHTML;
    const occurrences = tokens.map((token) => html.split(token).length - 1);
    const field = tokenField(clone);
    const allowed = field !== null && tokens.includes(field.getAttribute('value') ?? '') ? 1 : 0;
    if (allowed) field.removeAttribute('value');
    const liveField = tokenField(document);
    const live = [...document.querySelectorAll('input, textarea')].filter((input) => input !== liveField);
    return {
      text: `${clone.outerHTML}\n${live.map((input) => input.value).join('\n')}`,
      total: occurrences.reduce((sum, count) => sum + count, 0),
      allowed,
    };
  }, [TOKEN, WRONG_TOKEN]);
  check(`${where}: the token in the page's HTML at most once, and only as the Publishing token field's value on Settings`,
    dom.total === dom.allowed, true);
  const db = await wholeDatabase(page);
  const consoleText = consoleLines.join('\n');
  check(`${where}: the token is not in the DOM, the console or IndexedDB`,
    [TOKEN, WRONG_TOKEN].map((token) => [dom.text.includes(token), consoleText.includes(token), db.includes(token)]),
    [[false, false, false], [false, false, false]]);
}

/** A page of the owner's, with the tafsīr seeded and the console recorded. */
async function proxyOwnerPage(browser, base, profile, proxy, log) {
  const context = await newContext(browser, profile);
  await serveShares(context, base, { raw: new Map(), deployed: new Map(), log, proxy });
  const page = await context.newPage();
  watchErrors(page);
  const consoleLines = [];
  page.on('console', (message) => consoleLines.push(message.text()));
  await page.goto(base);
  await page.evaluate(() => {
    localStorage.setItem('shamela-reader.onboarded', '1');
    localStorage.setItem('shamela-reader.catalogOffered', '1');
  });
  await page.waitForFunction(async () =>
    (await indexedDB.databases()).some((db) => db.name === 'shamela-reader' && db.version >= 14),
  );
  for (const [store, rows] of Object.entries(tafsirRows())) await idb(page, 'put', store, rows);
  return { context, page, consoleLines };
}

/**
 * Make every write to the shareRecords store fail in this page, as a full or
 * broken IndexedDB would, counting the attempts; `restore` undoes it. Lasts
 * until the page reloads.
 */
const breakRecordWrites = (page) =>
  page.evaluate(() => {
    window.__recordWrites = 0;
    window.__realPut = window.__realPut ?? IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function put(...args) {
      if (this.name === 'shareRecords') {
        window.__recordWrites++;
        throw new DOMException('Simulated by verify:share', 'QuotaExceededError');
      }
      return window.__realPut.apply(this, args);
    };
  });
const restoreRecordWrites = (page) =>
  page.evaluate(() => {
    if (window.__realPut) IDBObjectStore.prototype.put = window.__realPut;
    return window.__recordWrites;
  });

const setToken = (page, token) =>
  page.evaluate(({ key, token }) => localStorage.setItem(key, token), { key: TOKEN_STORAGE_KEY, token });

const radio = (scope, name) => scope.getByRole('radio', { name });

async function proxySide(browser, base, profile, dir, gitShare) {
  console.log('  -- through the proxy');
  const shot = (page, file) => page.screenshot({ path: join(dir, `${file}.png`) });
  const proxy = makeProxy(base);
  const ownerLog = [];
  const { context, page, consoleLines } = await proxyOwnerPage(browser, base, profile, proxy, ownerLog);

  // No token: the choice is there, disabled, with what to do; the download is chosen.
  await openSheetPreview(page, base, profile);
  check('no token: "Publish through the proxy" disabled, the download chosen',
    [await radio(page, /Publish through the proxy/).isDisabled(), await radio(page, /Download the file/).isChecked(),
      await page.getByRole('button', { name: 'Download the file' }).count()],
    [true, true, 1]);
  check('no token: it says where to add one',
    await page.getByText('Add a publishing token in Settings → Publishing chapters.').count(), 1);
  await shot(page, '30-proxy-no-token');

  // A wrong token: the 401 sentence, no record, nothing in KV.
  await setToken(page, WRONG_TOKEN);
  await openSheetPreview(page, base, profile);
  check('a token saved: the proxy is chosen by default', await radio(page, /Publish through the proxy/).isChecked(), true);
  await press(profile, page.getByRole('button', { name: 'Publish', exact: true }));
  await page.getByText('The proxy refused the publishing token.').waitFor({ timeout: 15_000 }).catch(() => {});
  check('a wrong token: the 401 sentence', await page.getByText('The proxy refused the publishing token.').count(), 1);
  check('a wrong token: no record written, nothing in KV',
    [(await idb(page, 'all', 'shareRecords')).length, proxy.kv.store.size], [0, 0]);
  check('a wrong token: one PUT, answered 401 (not retried)', ownerLog.filter(([what]) => what === 'proxy PUT'), [['proxy PUT', 401]]);
  await tokenNowhere(page, consoleLines, 'after the 401');
  await shot(page, '31-proxy-wrong-token');

  // The right token, but the record cannot be written (question 6): tried
  // twice, then the link is shown, since the file is live and the link holds
  // the only copy of its key. Nothing is deleted from the proxy.
  await setToken(page, TOKEN);
  await openSheetPreview(page, base, profile);
  await breakRecordWrites(page);
  await press(profile, page.getByRole('button', { name: 'Publish', exact: true }));
  const unrecorded = page.getByText(/this device has no record of it/);
  await unrecorded.waitFor({ timeout: 15_000 }).catch(() => {});
  const shownLink = (await page.getByLabel('The link').textContent().catch(() => ''))?.trim() ?? '';
  const [orphanId] = [...proxy.kv.store.keys()];
  const orphanKey = /#\/share\/[^/]+\/(.+)$/.exec(shownLink)?.[1] ?? '';
  const orphan = orphanId ? await openFile(proxy.kv.store.get(orphanId), orphanKey).catch(() => null) : null;
  check('a record that cannot be written, first publish: written twice, then the plain error with the link',
    [await restoreRecordWrites(page), await unrecorded.count(), shownLink.includes(`#/share/${orphanId}/`)], [2, 1, true]);
  check('  the file stays on the proxy and the link shown opens it; no record',
    [proxy.kv.store.size, orphan?.bundle.blocks.map((block) => block.id), (await idb(page, 'all', 'shareRecords')).length],
    [1, SHARED_BLOCKS, 0]);
  await tokenNowhere(page, consoleLines, 'after an unrecorded publish');
  await shot(page, '31a-proxy-unrecorded');
  // What the owner would do by hand (proxy/README.md, "Deleting one by hand").
  proxy.kv.store.clear();

  // The right token: published, live, in KV, recorded as on the proxy.
  await openSheetPreview(page, base, profile);
  await press(profile, page.getByRole('button', { name: 'Publish', exact: true }));
  await page.getByText('Published on the proxy.').waitFor({ timeout: 15_000 });
  check('published: it says it is live, and how long elsewhere',
    await page.getByText(/Live now\. Visitors who already have it open see the new version when they reload\. Some places may see the old one for about a minute, sometimes more\./).count(), 1);
  check('published: no download instructions', await page.getByText('The file must be named exactly').count(), 0);
  const records = await idb(page, 'all', 'shareRecords');
  check('published: one record, hosted on the proxy', [records.length, records[0]?.host], [1, 'proxy']);
  const record = records[0];
  const stored = proxy.kv.store.get(record.id);
  check('published: KV holds the file under the share id', stored !== undefined, true);
  const opened = await openFile(stored, record.key);
  check('published: the file in KV opens with the record\'s key, the chapter, revision 1',
    [opened.id, opened.bundle.blocks.map((block) => block.id), opened.bundle.revision, record.bytes],
    [record.id, SHARED_BLOCKS, 1, stored.length]);
  const link = (await page.locator('p.font-mono').textContent()).trim();
  const u = new URL(base);
  check('published: the link shown is the record\'s', link, `${u.origin}${u.pathname}#/share/${record.id}/${record.key}`);
  await tokenNowhere(page, consoleLines, 'after publishing');
  await shot(page, '32-proxy-published');

  // A visitor in a fresh context, with nothing in git: the proxy's copy.
  const visitorLog = [];
  const visitorContext = await newContext(browser, profile);
  await serveShares(visitorContext, base, { raw: new Map(), deployed: new Map(), log: visitorLog, proxy });
  const visitor = await visitorContext.newPage();
  watchErrors(visitor);
  const visitorConsole = [];
  visitor.on('console', (message) => visitorConsole.push(message.text()));
  const visitorCards = async () => {
    await visitor.locator('header').first().getByText(BOOK_TITLE).waitFor({ timeout: 15_000 });
    const handle = visitor.getByRole('button', { name: /^▲ Cards/ });
    if (profile.cardsHandle && (await handle.count()) === 1) await press(profile, handle);
    await visitor.getByText(CARD_ENGLISH).waitFor({ timeout: 5000 }).catch(() => {});
    return [await visitor.getByText(CARD_ENGLISH).isVisible(), await visitor.getByText(ADDED_ENGLISH).count()];
  };
  await visitor.goto(`${base}#/share/${record.id}/${record.key}`);
  check('the visitor: the proxy\'s copy, the first version', await visitorCards(), [true, 0]);
  check('the visitor: fetched from the proxy alone', visitorLog, [['proxy', 200]]);
  await visitor.screenshot({ path: join(dir, '33-proxy-visitor.png') });

  // Update from Settings: the proxy by default; the download warns.
  await idb(page, 'put', 'cards', [addedCard()]);
  await page.evaluate(() => {
    window.location.hash = '#/settings/data';
  });
  await page.reload();
  const published = page.locator('section').filter({ has: page.locator('h2', { hasText: 'Published chapters' }) }).last();
  const row = published.locator('div.rounded-md.border', { hasText: SHARED_TITLE }).first();
  await row.waitFor();
  check('Published chapters: the row says it is on the proxy', (await row.textContent()).includes('on the proxy'), true);
  await published.scrollIntoViewIfNeeded();
  await shot(page, '34-proxy-published-chapters');
  await press(profile, row.getByRole('button', { name: 'Update' }));
  const panel = row.locator('div', { hasText: 'Update this chapter under the same link' }).last();
  await panel.getByRole('button', { name: 'Publish the update' }).waitFor();
  check('Update: the proxy chosen by default', await radio(panel, /Publish through the proxy/).isChecked(), true);
  await press(profile, radio(panel, /Download the file/));
  const warning = panel.getByText(/visitors are served that copy before any file in git/);
  check('Update, switched to the download: the proxy\'s copy wins, said plainly',
    [await warning.count(), await panel.getByRole('button', { name: 'Download the update' }).count()], [1, 1]);
  await panel.scrollIntoViewIfNeeded();
  await shot(page, '35-proxy-update-download-warning');
  await press(profile, radio(panel, /Publish through the proxy/));
  // First with the record unwritable (question 6): the update is live, the
  // record is still revision 1, and the panel shows the link; then again,
  // with writes restored, which records it.
  await breakRecordWrites(page);
  await press(profile, panel.getByRole('button', { name: 'Publish the update' }));
  const updateUnrecorded = panel.getByText(/could not save its record/);
  await updateUnrecorded.waitFor({ timeout: 15_000 }).catch(() => {});
  const updateLink = (await panel.getByLabel('The link').textContent().catch(() => ''))?.trim() ?? '';
  const liveUnrecorded = await openFile(proxy.kv.store.get(record.id), record.key);
  check('a record that cannot be written, update: written twice, then the plain error with the unchanged link',
    [await restoreRecordWrites(page), await updateUnrecorded.count(), updateLink === link], [2, 1, true]);
  check('  the update is live on the proxy; the record still says revision 1',
    [liveUnrecorded.bundle.revision, (await idb(page, 'all', 'shareRecords')).find((entry) => entry.id === record.id)?.revision],
    [2, 1]);
  await panel.scrollIntoViewIfNeeded();
  await shot(page, '35a-proxy-update-unrecorded');
  await press(profile, panel.getByRole('button', { name: 'Publish the update' }));
  await panel.getByText('Updated on the proxy.').waitFor({ timeout: 15_000 });
  const updatedRecord = (await idb(page, 'all', 'shareRecords')).find((entry) => entry.id === record.id);
  const updated = await openFile(proxy.kv.store.get(record.id), record.key);
  check('Update: KV holds revision 2 with the new card, under the same id and key',
    [updated.id, updated.bundle.revision, updated.bundle.cards.some((card) => card.id === 'card-added')], [record.id, 2, true]);
  check('Update: the record is revision 2, still on the proxy, same key',
    [updatedRecord?.revision, updatedRecord?.host, updatedRecord?.key], [2, 'proxy', record.key]);
  await tokenNowhere(page, consoleLines, 'after the update');
  await panel.scrollIntoViewIfNeeded();
  await shot(page, '36-proxy-updated');
  await press(profile, panel.getByRole('button', { name: 'Done' }));

  await visitor.reload();
  const [, addedCount] = await visitorCards();
  await visitor.getByText(ADDED_ENGLISH).waitFor({ timeout: 5000 }).catch(() => {});
  check('the visitor reloads: revision 2, the new card',
    [addedCount, await visitor.getByText(ADDED_ENGLISH).isVisible()], [1, true]);

  // Withdraw: deleted from the proxy, then forgotten.
  await press(profile, row.getByRole('button', { name: 'Withdraw' }));
  await row.getByRole('button', { name: 'Delete it from the proxy' }).waitFor();
  await row.scrollIntoViewIfNeeded();
  await shot(page, '37-proxy-withdraw');
  await press(profile, row.getByRole('button', { name: 'Delete it from the proxy' }));
  await published.getByText('Nothing published yet').waitFor({ timeout: 15_000 });
  check('Withdraw: KV empty, the record gone',
    [proxy.kv.store.size, (await idb(page, 'all', 'shareRecords')).length], [0, 0]);
  check('Withdraw: one DELETE, answered 204', ownerLog.filter(([what]) => what === 'proxy DELETE'), [['proxy DELETE', 204]]);
  await tokenNowhere(page, consoleLines, 'after withdrawing');
  await visitor.reload();
  await visitor.getByText('This shared chapter could not be found.').waitFor({ timeout: 15_000 }).catch(() => {});
  check('the visitor after the withdrawal: "could not be found"',
    await visitor.getByText('This shared chapter could not be found.').count(), 1);
  check('the visitor: proxy, proxy, proxy, then 404 everywhere',
    visitorLog, [['proxy', 200], ['proxy', 200], ['proxy', 404], ['raw', 404], ['deployed', 404]]);
  check('the visitor\'s console has no token',
    [TOKEN, WRONG_TOKEN].map((token) => visitorConsole.join('\n').includes(token)), [false, false]);
  await visitorContext.close();
  await context.close();

  // Garbage in KV at a git share's id: the visitor falls through to GitHub.
  {
    const garbage = makeProxy(base);
    garbage.kv.store.set(gitShare.id, new TextEncoder().encode('not a share file'));
    const log = [];
    const ctx = await newContext(browser, profile);
    await serveShares(ctx, base, { raw: new Map([[gitShare.id, gitShare.bytes]]), deployed: new Map(), log, proxy: garbage });
    const p = await ctx.newPage();
    watchErrors(p);
    await p.goto(`${base}#/share/${gitShare.id}/${gitShare.key}`);
    await p.locator('header').first().getByText(BOOK_TITLE).waitFor({ timeout: 15_000 });
    check('garbage on the proxy at a git share\'s id: GitHub\'s file loads after it', log, [['proxy', 200], ['raw', 200]]);
    await ctx.close();
  }

  // An old Worker: publishing says the proxy needs redeploying; visitors fall through.
  {
    const old = makeProxy(base, { worker: oldWorker });
    const log = [];
    const owner = await proxyOwnerPage(browser, base, profile, old, log);
    await setToken(owner.page, TOKEN);
    await openSheetPreview(owner.page, base, profile);
    await press(profile, owner.page.getByRole('button', { name: 'Publish', exact: true }));
    const redeploy = owner.page.getByText(/needs redeploying/);
    await redeploy.waitFor({ timeout: 20_000 }).catch(() => {});
    check('an old Worker: publishing says the proxy needs redeploying', await redeploy.count(), 1);
    check('an old Worker: no record written', (await idb(owner.page, 'all', 'shareRecords')).length, 0);
    await tokenNowhere(owner.page, owner.consoleLines, 'an old Worker');
    await owner.page.screenshot({ path: join(dir, '38-proxy-old-worker.png') });
    await owner.context.close();

    const visitorOldLog = [];
    const ctx = await newContext(browser, profile);
    await serveShares(ctx, base, { raw: new Map([[gitShare.id, gitShare.bytes]]), deployed: new Map(), log: visitorOldLog, proxy: old });
    const p = await ctx.newPage();
    watchErrors(p);
    await p.goto(`${base}#/share/${gitShare.id}/${gitShare.key}`);
    await p.locator('header').first().getByText(BOOK_TITLE).waitFor({ timeout: 15_000 });
    check('an old Worker: the visitor falls through to GitHub', visitorOldLog, [['proxy', 404], ['raw', 200]]);
    await ctx.close();
  }
}

// ---- run ---------------------------------------------------------------------------

const PROFILES = [
  {
    name: 'Touch tablet, landscape 960x600',
    cardsHandle: false,
    options: { viewport: { width: 960, height: 600 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  },
  {
    name: 'Touch tablet, portrait 600x960',
    cardsHandle: true,
    options: { viewport: { width: 600, height: 960 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  },
];

rmSync(OUT, { recursive: true, force: true });
const server = await preview({ root: ROOT, build: { outDir: DIST }, preview: { port: 4179, strictPort: false }, logLevel: 'warn' });
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch();
const shares = [];
try {
  for (const profile of PROFILES) {
    console.log(`\n=== ${profile.name} ===`);
    const dir = join(OUT, profile.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase());
    mkdirSync(dir, { recursive: true });
    const share = await ownerSide(browser, base, profile, dir);
    shares.push(share);
    for (const scenario of SCENARIOS) await visitorSide(browser, base, profile, dir, share, scenario);
    await visitorAfterUpdate(browser, base, profile, dir, share);
    await visitorWider(browser, base, profile, dir, share);
    await ayahSide(browser, base, profile, dir);
    await proxySide(browser, base, profile, dir, share);
  }
} catch (error) {
  console.error(`\nFAIL — the check could not run: ${error.stack ?? error.message}`);
  await browser.close();
  await server.close();
  process.exit(2);
}
await browser.close();
await server.close();

check('two publishes, two ids', shares[0].id !== shares[1].id, true);
shareAddPart(shares[0], shares[1]);

console.log(`\nScreenshots in ${OUT}`);
console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'} — ${checks - failures}/${checks} checks passed, ${((Date.now() - started) / 1000).toFixed(0)} s\n`);
process.exit(failures === 0 ? 0 : 1);
