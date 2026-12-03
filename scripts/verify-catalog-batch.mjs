// The catalog batch on the turath road (step 1b of docs/plans/tester-bundle.md),
// checked in a real browser on the tablet's two sizes.
//
//   npm run verify:catalog-batch
//
// What it drives, through the real catalog screen and nothing else (no test
// hook in the app), with every request answered here and none reaching the
// network:
//   - a synthetic three-book catalog, served in place of the bundled one;
//   - Shamela, behind a proxy build (VITE_PROXY_URL=https://proxy.invalid),
//     answered with synthetic landing pages and pages;
//   - files.turath.io answered per book: 880101 has a file (a dictionary, so
//     the catalog's role must reach the book row and its root index be
//     built); 880102 is a 404, so it is crawled; 880103 says it has a file
//     and then fails to send it, so the crawl takes over with the reason
//     shown on the row.
// Then:
//   1. the batch: each row's text while its import runs (the turath file is
//      held until the row says it is downloading), each book's row in
//      IndexedDB afterwards (source, role, status, pages), 880101's root
//      index, and which Shamela pages were asked for: none of 880101's
//      beyond the two the preview reads;
//   2. "Stop now" while turath's file is still downloading: nothing is
//      stored, the row says the book is not in the library, and "Resume 1
//      unfinished" imports it.
//
// Why a script of its own and not a scenario in verify-library.mjs, as the
// plan proposed: that check serves the plain `dist/`, whose build has no
// proxy, so the catalog's Import button is disabled there (PROXY_AVAILABLE).
// This one makes its own proxy build, as check U does.
//
// Screenshots go to .verify/catalog-batch/<profile>/ (gitignored). Every
// title is "كتاب تجريبي" and a letter, so they may be published with a PR.

import { mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { preview } from 'vite';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, '.verify/catalog-batch');
const BUILD = join(ROOT, '.verify/catalog-batch-build');
const PROXY = 'https://proxy.invalid';
const TURATH = 'https://files.turath.io';

const FAST = 880101;
const CRAWLED = 880102;
const FELL_BACK = 880103;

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

// ------------------------------------------------------------------ the build

function build() {
  // The variables check U clears, for the same reason: a deploy's settings in
  // the environment would change what the build fetches (a remote catalog).
  const env = { ...process.env, VITE_PROXY_URL: PROXY };
  for (const name of ['GITHUB_REPOSITORY', 'GITHUB_REF_NAME', 'GITHUB_SHA', 'BASE_PATH', 'VITE_CATALOG_URL', 'VITE_SHARE_BASE_URL', 'PROXY_URL']) {
    delete env[name];
  }
  const started = Date.now();
  const result = spawnSync(
    process.execPath,
    [join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', BUILD, '--emptyOutDir', '--logLevel', 'warn'],
    { cwd: ROOT, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  if (result.status !== 0) {
    process.stdout.write(result.stdout ?? '');
    process.stderr.write(result.stderr ?? '');
    throw new Error(`vite build exited ${result.status}`);
  }
  console.log(`built in ${((Date.now() - started) / 1000).toFixed(1)} s`);
}

// ------------------------------------------------------------ synthetic data

const LETTER = { [FAST]: 'أ', [CRAWLED]: 'ب', [FELL_BACK]: 'ج' };
const title = (id) => `كتاب تجريبي ${LETTER[id]}`;
const PAGES = 3;

const CATALOG = {
  version: 1,
  updatedAt: '2026-12-03',
  entries: [FAST, CRAWLED, FELL_BACK].map((id, n) => ({
    shamelaId: id,
    title: title(id),
    titleEn: `Synthetic book ${n + 1}`,
    author: 'مؤلف تجريبي',
    role: id === FAST ? 'dictionary' : 'reading',
    category: 'كتب تجريبية',
    group: 'Tester books',
    // Smallest first is the batch's order (importOrder), so the books run
    // 880101, 880102, 880103.
    approxPages: PAGES + n,
    description: 'Written for check verify:catalog-batch; not a real book.',
    recommended: true,
  })),
};

/** Shamela's landing page, as much of it as parseBookPage reads. */
function landingPage(id) {
  return `<!doctype html><html><body>
<section class="page-header"><h1><a href="/book/${id}">كتاب ${title(id)}</a></h1></section>
<ol class="breadcrumb"><li><a href="/category/1">كتب تجريبية</a></li></ol>
<div>الكتاب: ${title(id)}<br>المؤلف: مؤلف تجريبي<br>عدد الأجزاء: 1</div>
<div class="betaka-index"><ul><li><a href="/book/${id}/1">الباب الأول</a></li><li><a href="/book/${id}/3">الباب الثاني</a></li></ul></div>
</body></html>`;
}

/** One Shamela page: parsePage reads `div.nass`, and the page total from the page links. */
function shamelaPage(id, pageIndex) {
  const links = Array.from({ length: PAGES }, (_, i) => `<a href="/book/${id}/${i + 1}">${i + 1}</a>`).join(' ');
  return `<!doctype html><html><body>
<div class="nass" data-page-id="${pageIndex}" data-page-num="${pageIndex}"><p>هذا نص تجريبي في الصفحة ${pageIndex} من ${title(id)}.</p></div>
<nav>${links}</nav>
</body></html>`;
}

/** turath.io's book file (decodeTurathBook reads plain key names too). Contents titles in brackets are roots. */
function turathFile(id) {
  return JSON.stringify({
    meta: { id, name: title(id), info: '' },
    indexes: {
      headings: [
        { title: '(كتب)', level: 1, page: 1 },
        { title: '(علم)', level: 1, page: 2 },
        { title: '(قرأ)', level: 1, page: 3 },
      ],
    },
    pages: Array.from({ length: PAGES }, (_, i) => ({ text: `نص تجريبي من turath في الصفحة ${i + 1}.`, vol: '1', page: i + 1 })),
  });
}

// ------------------------------------------------------------------ browser

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, HEAD, OPTIONS' };

/**
 * A context whose every request is answered here. `holdTurath` keeps a book's
 * file request unanswered until `release(id)`: the row's downloading text can
 * be read, and "Stop now" can land, while the file is on the wire.
 */
async function newContext(browser, base, profile) {
  const context = await browser.newContext({
    viewport: profile.viewport,
    hasTouch: profile.touch,
    isMobile: profile.touch,
    deviceScaleFactor: 1,
    locale: 'en-US',
    timezoneId: 'UTC',
    serviceWorkers: 'block',
  });
  const origin = new URL(base).origin;
  const requests = [];
  const held = new Map();
  const releases = new Map();
  const net = {
    requests,
    hold(id) {
      held.set(id, new Promise((ok) => releases.set(id, ok)));
    },
    release(id) {
      releases.get(id)?.();
      held.delete(id);
    },
  };

  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });

    if (url.origin === origin) {
      if (url.pathname.endsWith('/catalog.json')) {
        return route.fulfill({ status: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify(CATALOG) });
      }
      return route.continue();
    }

    if (url.origin === PROXY) {
      requests.push(`${method} shamela ${url.pathname.replace(/^\/shamela/, '')}`);
      const book = /^\/shamela\/book\/(\d+)$/.exec(url.pathname);
      const page = /^\/shamela\/book\/(\d+)\/(\d+)$/.exec(url.pathname);
      if (book && LETTER[book[1]]) return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'text/html' }, body: landingPage(Number(book[1])) });
      if (page && LETTER[page[1]]) return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'text/html' }, body: shamelaPage(Number(page[1]), Number(page[2])) });
      return route.fulfill({ status: 404, headers: CORS, body: 'Not found' });
    }

    if (url.origin === TURATH) {
      const match = /^\/books-v3\/(\d+)\.json$/.exec(url.pathname);
      const id = match ? Number(match[1]) : 0;
      requests.push(`${method} turath ${id}`);
      if (id === CRAWLED || !LETTER[id]) return route.fulfill({ status: 404, headers: CORS, body: 'Not found' });
      if (method === 'HEAD') return route.fulfill({ status: 200, headers: CORS });
      if (held.has(id)) {
        await held.get(id);
        // Stopped meanwhile: the app aborted the request, and answering an
        // aborted route throws.
        return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: turathFile(id) }).catch(() => undefined);
      }
      if (id === FELL_BACK) return route.fulfill({ status: 500, headers: CORS, body: 'Server error' });
      return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: turathFile(id) });
    }

    // Anything else would be the real network.
    requests.push(`${method} other ${url.origin}`);
    return route.abort();
  });

  await context.addInitScript(() => {
    localStorage.setItem('shamela-reader.onboarded', '1');
    localStorage.setItem('shamela-reader.catalogOffered', '1');
  });
  return { context, net };
}

/** Every row of a store, read with raw IndexedDB in the page. */
async function rows(page, store) {
  return page.evaluate(async (store) => {
    const db = await new Promise((ok, fail) => {
      const request = indexedDB.open('shamela-reader');
      request.onsuccess = () => ok(request.result);
      request.onerror = () => fail(request.error);
    });
    try {
      return await new Promise((ok, fail) => {
        const request = db.transaction(store, 'readonly').objectStore(store).getAll();
        request.onsuccess = () => ok(request.result);
        request.onerror = () => fail(request.error);
      });
    } finally {
      db.close();
    }
  }, store);
}

/** The progress row of one book: its whole text. */
const rowOf = (page, id) => page.locator('.rounded-md.border.p-3').filter({ hasText: title(id) });

async function openCatalog(page, base) {
  await page.goto(`${base}#/catalog`);
  await page.getByText('Catalog v1').waitFor();
}

// ---------------------------------------------------------------- scenarios

async function theBatch(browser, base, profile, dir) {
  const { context, net } = await newContext(browser, base, profile);
  const page = await context.newPage();
  await openCatalog(page, base);
  check('three synthetic books offered, all ticked', await page.locator('input[type="checkbox"]:checked').count(), 3);

  net.hold(FAST);
  await page.getByRole('button', { name: 'Import 3 selected' }).click();

  // 880101: its file held, so the row stays on the download.
  await rowOf(page, FAST).getByText('downloading from turath.io').waitFor();
  check('a turath book\'s row says it is downloading from turath.io', true, true);
  await page.screenshot({ path: join(dir, 'downloading.png') });
  net.release(FAST);

  // Then the other two, in turn: a 404, and a file that fails.
  await rowOf(page, FELL_BACK).getByText('turath.io answered HTTP 500, so the book is being crawled from Shamela instead.').waitFor({ timeout: 60_000 });
  check('a file that fails: the row gives the reason, in plain text', await rowOf(page, FELL_BACK).locator('p.text-muted').count(), 1);
  await page.getByRole('button', { name: 'Go to the library' }).waitFor({ timeout: 60_000 });
  await page.screenshot({ path: join(dir, 'finished.png') });

  for (const id of [FAST, CRAWLED, FELL_BACK]) {
    check(`book ${id}'s row says imported`, await rowOf(page, id).getByText('imported', { exact: true }).count(), 1);
  }
  check('the fell-back row keeps its reason after finishing', await rowOf(page, FELL_BACK).locator('p.text-muted').count(), 1);

  const books = Object.fromEntries((await rows(page, 'books')).map((b) => [b.shamelaId, b]));
  const summary = (b) => b && { source: b.source, role: b.role, importStatus: b.importStatus, fetchedPages: b.fetchedPages, totalPages: b.totalPages };
  check('880101 came from turath, as the catalog\'s dictionary, complete', summary(books[FAST]), { source: 'turath', role: 'dictionary', importStatus: 'complete', fetchedPages: 3, totalPages: 3 });
  check('880102 (no file on turath) was crawled from Shamela', summary(books[CRAWLED]), { source: 'shamela', role: 'reading', importStatus: 'complete', fetchedPages: 3, totalPages: 3 });
  check('880103 (its file failed) was crawled from Shamela', summary(books[FELL_BACK]), { source: 'shamela', role: 'reading', importStatus: 'complete', fetchedPages: 3, totalPages: 3 });

  const pages = await rows(page, 'pages');
  const pagesOf = (id) => pages.filter((p) => p.bookId === books[id]?.id).length;
  check('pages stored per book', [pagesOf(FAST), pagesOf(CRAWLED), pagesOf(FELL_BACK)], [3, 3, 3]);

  const roots = (await rows(page, 'dictionaryEntries')).filter((e) => e.bookId === books[FAST]?.id).map((e) => e.root).sort();
  check('880101 has its root index, from turath\'s contents', roots.length, 3);

  const asked = (id) => net.requests.filter((r) => r.includes(`/book/${id}`) || r.endsWith(`turath ${id}`));
  check('880101: the preview\'s two Shamela pages, then turath\'s HEAD and file', asked(FAST), [`GET shamela /book/${FAST}`, `GET shamela /book/${FAST}/1`, `HEAD turath ${FAST}`, `GET turath ${FAST}`]);
  check('880102: no file asked for after the 404', asked(CRAWLED).filter((r) => r.includes('turath')), [`HEAD turath ${CRAWLED}`]);
  check('880102: every page crawled from Shamela', asked(CRAWLED).filter((r) => /\/book\/\d+\/\d+$/.test(r)).length >= 3, true);
  check('nothing went to the real network', net.requests.filter((r) => r.includes(' other ')), []);

  await context.close();
}

async function stopWhileDownloading(browser, base, profile, dir) {
  const { context, net } = await newContext(browser, base, profile);
  const page = await context.newPage();
  await openCatalog(page, base);
  const boxes = page.locator('input[type="checkbox"]');
  for (let i = 0; i < (await boxes.count()); i++) await boxes.nth(i).setChecked(false);
  await boxes.nth(0).setChecked(true);

  net.hold(FAST);
  await page.getByRole('button', { name: 'Import 1 selected' }).click();
  await rowOf(page, FAST).getByText('downloading from turath.io').waitFor();
  await page.getByRole('button', { name: 'Stop now' }).click();
  await rowOf(page, FAST).getByText('Stopped before anything was stored, so it is not in the library.').waitFor();
  check('stopped mid-download: the row says skipped', await rowOf(page, FAST).getByText('skipped', { exact: true }).count(), 1);
  check('stopped mid-download: no book row', (await rows(page, 'books')).length, 0);
  await page.screenshot({ path: join(dir, 'stopped.png') });
  net.release(FAST);

  await page.getByRole('button', { name: 'Resume 1 unfinished' }).click();
  await page.getByRole('button', { name: 'Go to the library' }).waitFor({ timeout: 60_000 });
  const books = await rows(page, 'books');
  check('resumed: imported from turath', books.map((b) => [b.source, b.importStatus]), [['turath', 'complete']]);
  check('resumed: the row says imported', await rowOf(page, FAST).getByText('imported', { exact: true }).count(), 1);
  await context.close();
}

// ---------------------------------------------------------------------- run

const PROFILES = [
  { name: 'tablet-landscape', viewport: { width: 960, height: 600 }, touch: true },
  { name: 'tablet-portrait', viewport: { width: 600, height: 960 }, touch: true },
];

build();
const server = await preview({ root: ROOT, build: { outDir: BUILD }, preview: { port: 4177, strictPort: false }, logLevel: 'warn' });
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch();
try {
  for (const profile of PROFILES) {
    const dir = join(OUT, profile.name);
    mkdirSync(dir, { recursive: true });
    console.log(`\n${profile.name} (${profile.viewport.width}×${profile.viewport.height})`);
    await theBatch(browser, base, profile, dir);
    await stopWhileDownloading(browser, base, profile, dir);
  }
} finally {
  await browser.close();
  await new Promise((done) => server.httpServer.close(done));
}

console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'} — ${checks - failures}/${checks} checks`);
process.exit(failures === 0 ? 0 : 1);
