// Screenshots and measurements for docs/plans/ui-feedback.md.
//
//   node scripts/capture-ui-feedback.mjs before   (default) -> docs/plans/ui-feedback/before/*.png
//   node scripts/capture-ui-feedback.mjs after              -> docs/plans/ui-feedback/after/*.png
//
// It builds the app into .verify/ui-feedback/build (vite build, no tsc;
// SKIP_BUILD=1 reuses it), serves it with
// vite preview, seeds SYNTHETIC books, cards, a Sources card, placements and
// folders straight into IndexedDB (the approach of scripts/verify-markup.mjs,
// copied, not imported), and writes:
//   - PNGs named <item>-<what>--<size>-<theme>.png into the repo's
//     docs/plans/ui-feedback/<phase>/ (the only tracked files it writes);
//   - measurements.json and alignment-survey.json into .verify/ui-feedback/<phase>/.
// It was written in a scratch folder while planning and kept here (the plan's
// Q22) so the "after" shots of each step are taken the same way.
// ONLY=<prefix> runs only the captures whose name starts with it;
// SIZES=960x600,600x960 runs only those profiles.
//
// Nothing leaves the machine: every request that is not the preview server
// is aborted, except Gemini's host, answered with a canned quick translation.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const HERE = join(ROOT, '.verify/ui-feedback');
const PHASE = process.argv[2] ?? 'before';
// The phase names a folder under docs/plans/ui-feedback, so only these two:
// anything else (a path, a typo) would write somewhere the plan never links.
if (PHASE !== 'before' && PHASE !== 'after') throw new Error(`phase must be "before" or "after", not "${PHASE}"`);
const OUT = join(ROOT, 'docs/plans/ui-feedback', PHASE);
const DATA = join(HERE, PHASE);
const BUILD = join(HERE, 'build');
const ONLY = process.env.ONLY ?? '';
mkdirSync(OUT, { recursive: true });
mkdirSync(DATA, { recursive: true });

const { chromium } = await import(pathToFileURL(join(ROOT, 'node_modules/playwright/index.mjs')).href);
const { preview } = await import(pathToFileURL(join(ROOT, 'node_modules/vite/dist/node/index.js')).href);

const DB_VERSION = Number(/export const DB_VERSION = (\d+);/.exec(readFileSync(join(ROOT, 'src/platform/storage/idbSchema.ts'), 'utf8'))[1]);
const THEME_KEY = /export const THEME_KEY = '([^']+)'/.exec(readFileSync(join(ROOT, 'src/app/theme.ts'), 'utf8'))[1];
const FIXED_NOW = Date.UTC(2026, 2, 1, 9, 30, 0);

// ------------------------------------------------------------------ build

for (const name of ['GITHUB_REPOSITORY', 'GITHUB_REF_NAME', 'GITHUB_SHA', 'BASE_PATH', 'VITE_CATALOG_URL', 'VITE_SHARE_BASE_URL', 'PROXY_URL', 'VITE_PROXY_URL']) delete process.env[name];
if (!(process.env.SKIP_BUILD && existsSync(join(BUILD, 'index.html')))) {
  const started = Date.now();
  const result = spawnSync(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', BUILD, '--emptyOutDir', '--logLevel', 'warn'], {
    cwd: ROOT, env: { ...process.env, VITE_PROXY_URL: '' }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) {
    process.stdout.write(result.stdout ?? '');
    process.stderr.write(result.stderr ?? '');
    throw new Error(`vite build exited ${result.status}`);
  }
  console.log(`built in ${((Date.now() - started) / 1000).toFixed(1)} s`);
}

// ------------------------------------------------------------------ synthetic seed

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const ar = (n) => String(n).replace(/[0-9]/g, (d) => ARABIC_INDIC[Number(d)]);
const normalize = (s) => s.replace(/[\u064B-\u065F\u0670]/g, '').replace(/\u0640/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/\s+/g, ' ').trim();

const BOOK = 'shamela-900101';
const BOOK_TITLE = 'كتاب المثال في العرض والمحاذاة';
const SENTENCES = [
  'هذا نص تجريبي للتحقق من العرض، وليس من كتاب حقيقي',
  'وفيه كلام طويل يمتد على عدة أسطر ليظهر عرض العمود وما حوله من فراغ',
  'ثم يذكر المؤلف مسألة أخرى في الباب نفسه ويبين وجه القول فيها',
  'قال الشارح: وهذا ظاهر لمن تأمله في موضعه (١٢)',
  'والمقصود هنا بيان الطريقة لا استيفاء الأقوال، فليعلم ذلك',
  'وقد تقدم نحو هذا في الجزء الأول ص ١٢ من هذا الكتاب',
];
const PAGES_PER_VOLUME = 12;
const VOLUMES = 2;
const PER_PAGE = 3;

function seedBook() {
  const at = FIXED_NOW - 86_400_000;
  const pages = [];
  const blocks = [];
  let order = 0;
  for (let v = 1; v <= VOLUMES; v++) {
    for (let p = 1; p <= PAGES_PER_VOLUME; p++) {
      const pageIndex = (v - 1) * PAGES_PER_VOLUME + p;
      // The printed page restarts in each volume, as in a real multi-volume
      // edition: ص١٢ exists in ج١ and in ج٢.
      pages.push({ id: `${BOOK}:p${pageIndex}`, bookId: BOOK, pageIndex, volume: v, printPage: p, rawHtml: '', fetchedAt: at });
      for (let k = 0; k < PER_PAGE; k++) {
        const n = order + 1;
        const count = 2 + ((order * 7) % 4);
        const body = Array.from({ length: count }, (_, i) => SENTENCES[(order + i) % SENTENCES.length]).join('، ');
        const text = `الفقرة ${ar(n)}: ${body}.`;
        const type = order === 4 ? 'hadith_matn' : 'body';
        blocks.push({
          id: `${BOOK}:p${pageIndex}:${order}`, bookId: BOOK, pageId: `${BOOK}:p${pageIndex}`, order, type,
          text, normalized: normalize(text), contentHash: `h${order}`, hadithNumber: type === 'hadith_matn' ? '1' : null,
          tocNodeId: null, spans: [], anchor: null,
        });
        order++;
      }
    }
  }
  const toc = ['الباب الأول', 'الباب الثاني', 'الجزء الثاني: الباب الأول'].map((title, i) => ({
    id: `${BOOK}:toc${i}`, bookId: BOOK, parentId: null, title, pageIndex: [1, 7, 13][i], order: i, depth: 0,
  }));
  const book = {
    id: BOOK, shamelaId: 900101, title: BOOK_TITLE, author: 'مؤلف تجريبي', publisher: '', edition: '', volumeCount: VOLUMES,
    category: '', structureProfile: 'generic', importedAt: at, importStatus: 'complete', totalPages: pages.length,
    fetchedPages: pages.length, volumeStarts: [1, PAGES_PER_VOLUME + 1], hadithCollection: null, role: 'reading', nameIndexSize: 0,
  };
  return { book, pages, blocks, toc };
}

/**
 * Translation cards whose English is built to show bidi trouble if there is
 * any: a line opening with an Arabic word, Western digits beside Arabic-Indic
 * ones, brackets and a trailing period. Synthetic.
 */
function seedCards(blocks) {
  const at = FIXED_NOW - 3_600_000;
  const card = (index, english, arabic, extra = {}) => {
    const block = blocks[index];
    return {
      id: `card-${index}`, bookId: BOOK, kind: 'translation', startBlockId: block.id, startOffset: 0,
      endBlockId: block.id, endOffset: block.text.length, createdAt: at + index, collapsed: false, sourceText: block.text,
      segments: [{ type: 'prose', arabic, english, source: 'model' }],
      coverage: 1, reachedEnd: true, profileId: 'profile-study-circle', promptVersion: 1, glossaryHash: 'synthetic',
      providerId: 'gemini', model: 'gemini-3.7-flash', cacheKey: `synthetic-${index}`, status: 'complete',
      usage: { inputTokens: 1200, outputTokens: 300, cacheReadTokens: 0, cacheWriteTokens: 0 }, costUsd: null,
      ...extra,
    };
  };
  return [
    card(0, 'Paragraph 1: this is a synthetic test text for checking the layout, not from a real book.', blocks[0].text.slice(0, 60)),
    card(1, 'الإخلاص means sincerity: the synthetic passage says the intention comes first (p. 12).', 'الإخلاص'),
    card(2, '(12) He said: “This is a test of brackets” — see vol. 2, p. 12.', '(١٢) قال: هذا اختبار'),
  ];
}

function seedSources(blocks) {
  const at = FIXED_NOW - 1_800_000;
  const ref = (pageId, field) => ({
    sourceId: field === 'footnotes' ? 'turath' : 'shamela-mcp', bookId: 90002, pageId, bookTitle: 'شرح تجريبي', author: 'شارح تجريبي',
    volume: 2, printPage: 70, url: `https://shamela.ws/book/90002/${pageId}`, field,
  });
  return [{
    id: 'sources-1', kind: 'sources', bookId: BOOK, parentCardId: null, startBlockId: blocks[3].id, startOffset: 0, endBlockId: blocks[3].id, endOffset: 12,
    createdAt: at, collapsed: false, selection: 'نص تجريبي', query: 'نص تجريبي\nمعنى النص', status: 'complete',
    profileId: 'research-hadith-commentary', profileName: 'Ḥadīth commentary', terms: ['نص تجريبي', 'معنى النص'],
    quotes: [
      { number: 1, ref: ref(7, 'body'), arabic: 'وهذا نص تجريبي للتحقق من العرض، وليس من كتاب حقيقي، ومعناه ظاهر لمن تأمله في موضعه من الكتاب.', speaker: 'author', term: 'نص تجريبي' },
      {
        number: 2, ref: ref(8, 'footnotes'), arabic: '(١) حاشية تجريبية للمحقق على معنى النص في هذا الموضع.', speaker: 'editor', term: 'معنى النص',
        translation: { status: 'complete', model: 'gemini-3.5-flash-lite', costUsd: null, segments: [{ type: 'prose', arabic: '(١) حاشية تجريبية', english: '(1) A test note by the editor on the meaning of the text here.', source: 'model' }] },
      },
    ],
    totals: [{ sourceId: 'turath', term: 'معنى النص', count: 62 }], pagesWithoutQuote: 1, sourceNotes: [],
    explanations: [{
      id: 'explanation-1', createdAt: at + 1, status: 'complete', providerId: 'anthropic', model: 'claude-sonnet-5-5', removedCitations: 0,
      text: 'شرح تجريبي reads the passage plainly [1], and the editor adds a note on its meaning [2]. A synthetic explanation.',
      usage: { inputTokens: 1700, outputTokens: 900, cacheReadTokens: 0, cacheWriteTokens: 0 }, costUsd: 0.0124,
    }],
  }];
}

function seedLibrary() {
  const at = FIXED_NOW - 86_400_000;
  const ids = [880001, 880002, 880003, 880004, 880005, 880006];
  const books = ids.map((shamelaId, i) => ({
    id: `shamela-${shamelaId}`, shamelaId, title: `كتاب تجريبي ${ar(i + 1)}${i === 4 ? ' في شرح الأحاديث المختارة من الصحيحين' : ''}`, author: 'مؤلف تجريبي',
    publisher: '', edition: '', volumeCount: 1 + (i % 3), category: '', structureProfile: i % 2 ? 'hadith-commentary' : 'generic',
    importedAt: at + i, importStatus: i === 1 ? 'in-progress' : 'complete', totalPages: 100, fetchedPages: i === 1 ? 40 : 100,
    volumeStarts: [1], hadithCollection: null, role: 'reading',
  }));
  const folder = { id: 'folder-u1', name: 'شروح الحديث', collapsed: false, createdAt: at };
  const placements = [
    { shamelaId: 880003, pinned: true, position: 0, folderId: null, updatedAt: at },
    { shamelaId: 880002, pinned: false, position: 0, folderId: folder.id, updatedAt: at },
    { shamelaId: 880004, pinned: false, position: 1, folderId: folder.id, updatedAt: at },
  ];
  return { books, libraryFolders: [folder], bookPlacements: placements };
}

// ------------------------------------------------------------------ browser

const PROFILES = [
  { size: '960x600', options: { viewport: { width: 960, height: 600 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, touch: true },
  { size: '600x960', options: { viewport: { width: 600, height: 960 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, touch: true },
  { size: '1440x900', options: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }, touch: false },
];

async function idbPut(page, rows) {
  await page.evaluate(async (rows) => {
    const db = await new Promise((ok, fail) => {
      const request = indexedDB.open('shamela-reader');
      request.onsuccess = () => ok(request.result);
      request.onerror = () => fail(request.error);
    });
    for (const [store, list] of Object.entries(rows)) {
      await new Promise((ok, fail) => {
        const tx = db.transaction(store, 'readwrite');
        for (const row of list) tx.objectStore(store).put(row);
        tx.oncomplete = ok;
        tx.onerror = () => fail(tx.error);
      });
    }
    db.close();
  }, rows);
}

async function patchSettings(page, patch) {
  await page.evaluate(async (patch) => {
    const db = await new Promise((ok, fail) => {
      const request = indexedDB.open('shamela-reader');
      request.onsuccess = () => ok(request.result);
      request.onerror = () => fail(request.error);
    });
    await new Promise((ok, fail) => {
      const tx = db.transaction('settings', 'readwrite');
      const store = tx.objectStore('settings');
      const request = store.get('app');
      request.onsuccess = () => store.put({ ...(request.result ?? {}), ...patch, key: 'app' });
      tx.oncomplete = ok;
      tx.onerror = () => fail(tx.error);
    });
    db.close();
  }, patch);
}

async function newPage(browser, base, profile, theme, { rows, settings = {}, local = {}, quick = false } = {}) {
  const context = await browser.newContext({ ...profile.options, colorScheme: theme, locale: 'en-US', timezoneId: 'UTC', serviceWorkers: 'block' });
  const origin = new URL(base).origin;
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin) {
      if (/^\/(shamela|sunnah|quran-api|dorar)(\/|$)/.test(url.pathname)) return route.abort();
      return route.continue();
    }
    if (quick && url.hostname === 'generativelanguage.googleapis.com') {
      const english = quick.english;
      const text = JSON.stringify([{ type: 'prose', arabic: quick.arabic, english }]);
      const payload = { candidates: [{ content: { parts: [{ text }], role: 'model' }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 600, candidatesTokenCount: 60, totalTokenCount: 660 } };
      return route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: `data: ${JSON.stringify(payload)}\r\n\r\n` });
    }
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => console.log(`    pageerror: ${error.message}`));
  await page.clock.setFixedTime(FIXED_NOW);
  await page.goto(base);
  await page.evaluate(() => {
    localStorage.setItem('shamela-reader.onboarded', '1');
    localStorage.setItem('shamela-reader.catalogOffered', '1');
  });
  const seeded = () =>
    page.evaluate(async (version) => {
      const known = await indexedDB.databases();
      if (!known.some((db) => db.name === 'shamela-reader' && db.version === version)) return false;
      const db = await new Promise((ok, fail) => {
        const request = indexedDB.open('shamela-reader');
        request.onsuccess = () => ok(request.result);
        request.onerror = () => fail(request.error);
      });
      try {
        const row = await new Promise((ok, fail) => {
          const request = db.transaction('qulResources').objectStore('qulResources').get('qul-seed-matching-ayah');
          request.onsuccess = () => ok(request.result);
          request.onerror = () => fail(request.error);
        });
        return row !== undefined;
      } finally {
        db.close();
      }
    }, DB_VERSION);
  const deadline = Date.now() + 30_000;
  while (!(await seeded())) {
    if (Date.now() > deadline) throw new Error('first boot did not finish seeding within 30 s');
    await new Promise((r) => setTimeout(r, 200));
  }
  if (rows) await idbPut(page, rows);
  await patchSettings(page, { theme: 'system', ...settings });
  await page.evaluate(([key, local]) => {
    localStorage.setItem(key, 'system');
    for (const [k, v] of Object.entries(local)) localStorage.setItem(k, v);
  }, [THEME_KEY, local]);
  await page.reload();
  await page.waitForFunction(() => document.body.innerText.length > 0);
  return page;
}

async function settle(page, ms = 600) {
  await page.evaluate(() => document.fonts.ready);
  let last = '';
  for (let i = 0; i < 30; i++) {
    await page.waitForTimeout(150);
    const now = await page.evaluate(() => JSON.stringify([window.scrollY, document.querySelector('[data-block-id]')?.getBoundingClientRect().top, document.body.scrollHeight]));
    if (now === last) break;
    last = now;
  }
  await page.waitForTimeout(ms);
}

const wanted = (name) => !ONLY || name.startsWith(ONLY);
const shots = [];
async function shot(target, name, size, theme) {
  const file = `${name}--${size}-${theme}.png`;
  if (!wanted(name)) return;
  await target.screenshot({ path: join(OUT, file) });
  shots.push(file);
  console.log(`  ${file}`);
}

// ------------------------------------------------------------------ in-page probes

/** The reader's text column against what is around it, in CSS px. */
function measureReader() {
  const vw = window.innerWidth;
  const surface = document.querySelector('.reader-surface');
  const box = surface.firstElementChild;
  const list = box.firstElementChild;
  const column = surface.parentElement.getBoundingClientRect();
  const b = box.getBoundingClientRect();
  const l = list.getBoundingClientRect();
  const cs = getComputedStyle(box);
  const aside = document.querySelector('aside');
  const divider = document.querySelector('[role="separator"][aria-label="Resize card panel"]');
  const edgeTab = document.querySelector('button[aria-label="Show cards"]');
  const search = document.querySelector('input[placeholder="بحث في هذا الكتاب…"]')?.closest('div.sticky');
  const neighbour = [divider, edgeTab, search].filter(Boolean).map((e) => e.getBoundingClientRect().left);
  const right = neighbour.length ? Math.min(...neighbour) : vw;
  const paras = [...document.querySelectorAll('p[data-block-id]')].filter((p) => {
    const r = p.getBoundingClientRect();
    return r.bottom > 0 && r.top < innerHeight && r.height > 0;
  });
  let inkLeft = Infinity;
  let inkRight = -Infinity;
  for (const p of paras) {
    const range = document.createRange();
    range.selectNodeContents(p);
    for (const r of range.getClientRects()) {
      if (r.width < 1) continue;
      inkLeft = Math.min(inkLeft, r.left);
      inkRight = Math.max(inkRight, r.right);
    }
  }
  const fontSize = paras[0] ? parseFloat(getComputedStyle(paras[0]).fontSize) : null;
  const round = (n) => Math.round(n * 10) / 10;
  return {
    viewport: `${vw}x${innerHeight}`,
    readingArea: { left: round(column.left), right: round(column.right), width: round(column.width) },
    box: { left: round(b.left), width: round(b.width), maxWidth: cs.maxWidth, paddingLeft: cs.paddingLeft, paddingRight: cs.paddingRight },
    text: { left: round(l.left), right: round(l.right), width: round(l.width) },
    emptyLeft: round(l.left),
    railReserved: round(column.left),
    emptyRight: round(right - l.right),
    rightNeighbour: neighbour.length ? round(right) : 'viewport edge',
    panelWidth: aside ? round(aside.getBoundingClientRect().width) : null,
    textShare: round((l.width / vw) * 100),
    ink: { left: round(inkLeft), right: round(inkRight) },
    fontSize,
    charsPerLineEstimate: fontSize ? Math.round(l.width / (fontSize * 0.43)) : null,
  };
}

/**
 * Every element holding text of its own, with the alignment its line box
 * really gets: the block container's direction and text-align, and where the
 * text sits inside it. Flags Arabic drawn flush left inside a wider box,
 * English drawn flush right, and English whose paragraph direction is RTL.
 */
function surveyAlignment(where) {
  const AR = /[\u0600-\u06FF]/;
  const LAT = /[A-Za-z]{2,}/;
  const out = [];
  const blockish = new Set(['block', 'list-item', 'table-cell', 'flex', 'grid', 'inline-block', 'flow-root']);
  for (const el of document.querySelectorAll('body *')) {
    const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').replace(/\s+/g, ' ').trim();
    if (own.length < 2) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || r.bottom < 0 || r.top > innerHeight * 3) continue;
    let blk = el;
    while (blk && !blockish.has(getComputedStyle(blk).display)) blk = blk.parentElement;
    if (!blk) continue;
    const bcs = getComputedStyle(blk);
    const arabic = AR.test(own);
    const latin = LAT.test(own);
    const range = document.createRange();
    range.selectNodeContents(blk);
    const rects = [...range.getClientRects()].filter((x) => x.width > 0);
    if (rects.length === 0) continue;
    const inkL = Math.min(...rects.map((x) => x.left));
    const inkR = Math.max(...rects.map((x) => x.right));
    const br = blk.getBoundingClientRect();
    const padL = parseFloat(bcs.paddingLeft) + parseFloat(bcs.borderLeftWidth);
    const padR = parseFloat(bcs.paddingRight) + parseFloat(bcs.borderRightWidth);
    const slackLeft = Math.round(inkL - (br.left + padL));
    const slackRight = Math.round(br.right - padR - inkR);
    const sits = slackLeft < 4 && slackRight > 12 ? 'left' : slackRight < 4 && slackLeft > 12 ? 'right' : slackLeft > 12 && slackRight > 12 ? 'centre' : 'full';
    const lines = new Map();
    for (const x of rects) { const k = Math.round(x.top / 4); const v = lines.get(k) ?? { l: Infinity, r: -Infinity }; v.l = Math.min(v.l, x.left); v.r = Math.max(v.r, x.right); lines.set(k, v); }
    const lastKey = Math.max(...lines.keys());
    const last = lines.get(lastKey);
    const lastLine = lines.size < 2 ? null : (last.l - (br.left + padL) < 4 && br.right - padR - last.r > 12 ? 'left' : br.right - padR - last.r < 4 && last.l - (br.left + padL) > 12 ? 'right' : 'other');
    const flags = [];
    if (arabic && !latin && bcs.direction === 'rtl' && (bcs.textAlign === 'left' || lastLine === 'left')) flags.push('arabic-rtl-but-left-aligned');
    if (arabic && !latin && sits === 'left') flags.push('arabic-flush-left');
    if (latin && !arabic && sits === 'right') flags.push('english-flush-right');
    if (latin && bcs.direction === 'rtl') flags.push('english-in-rtl-paragraph');
    if (arabic && latin) flags.push('mixed');
    const path = [];
    for (let e = el; e && e !== document.body && path.length < 4; e = e.parentElement) {
      path.unshift(`${e.tagName.toLowerCase()}${e.getAttribute('dir') ? `[dir=${e.getAttribute('dir')}]` : ''}${e.className && typeof e.className === 'string' ? '.' + e.className.split(/\s+/).slice(0, 3).join('.') : ''}`);
    }
    out.push({
      where, text: own.slice(0, 60), flags, sits, lines: lines.size, lastLine, direction: bcs.direction, textAlign: bcs.textAlign,
      blockTag: blk.tagName.toLowerCase(), blockDir: blk.getAttribute('dir'), path: path.join(' > '),
      rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
    });
  }
  return out;
}

// ------------------------------------------------------------------ captures

const measurements = [];
const survey = [];
const header = {};

async function run(browser, base, profile) {
  const { size, touch } = profile;
  const seed = seedBook();
  const blocks = seed.blocks;
  const readerRows = {
    books: [seed.book], pages: seed.pages, blocks, tocNodes: seed.toc,
    cards: seedCards(blocks), explanationCards: seedSources(blocks),
  };
  const openReader = async (theme, options = {}) => {
    const page = await newPage(browser, base, profile, theme, { rows: readerRows, ...options });
    await page.evaluate((b) => (window.location.hash = `#/read/${encodeURIComponent(b)}`), BOOK);
    await page.locator('[data-block-id]').first().waitFor();
    await settle(page);
    return page;
  };
  const beside = size !== '600x960';

  for (const theme of ['light', 'dark']) {
    // ---- item 1: margins, the panel shown (landscape, desktop) or the sheet (portrait)
    let page = await openReader(theme);
    const m = await page.evaluate(measureReader);
    if (theme === 'light') measurements.push({ size, state: beside ? 'panel shown' : 'portrait (sheet)', ...m });
    await shot(page, beside ? 'margins-panel' : 'margins', size, theme);
    // ---- item 2: the header as it is
    const h = page.locator('header').first();
    if (theme === 'light') header[size] = await h.evaluate((e) => Math.round(e.getBoundingClientRect().height));
    await shot(h, 'jump-header', size, theme);
    // ---- item 4: the survey, and the card panel
    if (theme === 'light') survey.push(...(await page.evaluate(surveyAlignment, `reader ${size}`)));
    if (beside) {
      await shot(page.locator('aside').first(), 'align-card-panel', size, theme);
    } else {
      await page.getByRole('button', { name: /^▲ Cards/ }).click();
      await settle(page, 400);
      if (theme === 'light') survey.push(...(await page.evaluate(surveyAlignment, `reader ${size} sheet open`)));
      await shot(page, 'align-card-sheet', size, theme);
    }
    await page.context().close();
  }

  // ---- item 1: the panel hidden (landscape, desktop)
  if (beside) {
    const page = await openReader('light');
    await page.getByRole('button', { name: 'Hide cards', exact: true }).click();
    await settle(page);
    measurements.push({ size, state: 'panel hidden', ...(await page.evaluate(measureReader)) });
    await shot(page, 'margins-nopanel', size, 'light');
    await page.context().close();
  }

  // ---- item 2: search open, a number typed (today it is a text search)
  {
    const page = await openReader('light');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByPlaceholder('بحث في هذا الكتاب…').fill('١٢');
    await page.getByText(/^\d+ results?$/).waitFor({ timeout: 10_000 }).catch(() => {});
    await settle(page, 300);
    measurements.push({ size, state: 'search open', ...(await page.evaluate(measureReader)) });
    survey.push(...(await page.evaluate(surveyAlignment, `search ${size}`)));
    await shot(page, 'jump-search-digits', size, 'light');
    await page.context().close();
  }

  // ---- item 4: Reading mode's quick translation under a paragraph
  {
    const english = 'الفقرة ١ — Paragraph 1: a synthetic quick translation, starting with an Arabic word (p. 12).';
    const page = await openReader('light', {
      settings: { translateAhead: 0 },
      local: { 'shamela-reader.gemini-api-key': 'AIza-not-a-real-key-ui-feedback', [`shamela-reader.reading-mode.${BOOK}`]: 'reading' },
      quick: { arabic: blocks[6].text, english },
    });
    const target = page.locator(`[data-block-id="${blocks[6].id}"]`);
    await target.evaluate((node) => node.scrollIntoView({ block: 'center' }));
    await settle(page, 300);
    const point = await target.evaluate((element) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      walker.nextNode();
      const range = document.createRange();
      range.setStart(walker.currentNode, 3);
      range.setEnd(walker.currentNode, 4);
      const rect = range.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    });
    if (touch) await page.touchscreen.tap(point.x, point.y);
    else await page.mouse.click(point.x, point.y);
    const ok = await page.locator('[data-quick-translation]').first().waitFor({ timeout: 8000 }).then(() => true, () => false);
    await settle(page, 500);
    if (ok) {
      survey.push(...(await page.evaluate(surveyAlignment, `reading mode ${size}`)));
      await shot(page, 'align-quick', size, 'light');
    } else console.log(`  (no quick translation appeared at ${size})`);
    await page.context().close();
  }

  // ---- item 3: the Library
  for (const theme of ['light', 'dark']) {
    const page = await newPage(browser, base, profile, theme, { rows: seedLibrary() });
    await page.evaluate(() => (window.location.hash = '#/'));
    await page.locator('[data-book-card]').first().waitFor();
    await settle(page, 300);
    await shot(page, 'library', size, theme);
    if (theme === 'light') {
      survey.push(...(await page.evaluate(surveyAlignment, `library ${size}`)));
      await page.locator('[data-book-card="880001"]').getByRole('button', { name: 'More' }).click();
      await page.getByRole('dialog').waitFor();
      await settle(page, 200);
      await shot(page, 'library-menu', size, theme);
    }
    await page.context().close();
  }

  // ---- item 4: Settings → Reading's sample paragraph
  {
    const page = await newPage(browser, base, profile, 'light', {});
    await page.evaluate(() => (window.location.hash = '#/settings/reading'));
    await page.getByText('Text size', { exact: false }).first().waitFor();
    await settle(page, 300);
    survey.push(...(await page.evaluate(surveyAlignment, `settings reading ${size}`)));
    const sample = page.locator('section p.arabic[dir="rtl"]').first();
    if (await sample.count()) {
      await sample.scrollIntoViewIfNeeded();
      await shot(sample, 'align-settings-sample', size, 'light');
    }
    await page.context().close();
  }
}

const server = await preview({ root: ROOT, build: { outDir: BUILD }, preview: { port: 4190, strictPort: false }, logLevel: 'warn' });
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch();
try {
  const sizes = process.env.SIZES ? process.env.SIZES.split(',') : null;
  for (const profile of PROFILES) {
    if (sizes && !sizes.includes(profile.size)) continue;
    console.log(`== ${profile.size}`);
    await run(browser, base, profile);
  }
} finally {
  await browser.close();
  await server.close();
}
writeFileSync(join(DATA, 'measurements.json'), JSON.stringify({ measurements, headerHeight: header }, null, 2));
writeFileSync(join(DATA, 'alignment-survey.json'), JSON.stringify(survey, null, 2));
console.log(`\n${shots.length} screenshots in ${OUT}\nmeasurements and survey in ${DATA}`);
