// The reader with the page as its scroller, checked in a real browser.
//
//   npm run verify:reader     (builds first; or VERIFY_URL=… node scripts/verify-reader-scroll.mjs)
//   VERIFY_ONLY=<text> node scripts/verify-reader-scroll.mjs   (only the controls scenarios
//                             whose title contains <text>, against the last build)
//   VERIFY_BROWSER=webkit node scripts/verify-reader-scroll.mjs   (the Reading-mode
//                             scenarios in Playwright's WebKit, reported, never
//                             gating: an early warning for the iPad; needs
//                             `npx playwright install webkit` once)
//
// BlockList is a window virtualizer: the document scrolls, the header is
// sticky, and the side panel is a sticky column (or, in portrait, a sheet held
// to the bottom of the screen). This checks everything that used to rely on the
// reader's own scroll box, on touch-tablet profiles in landscape and portrait:
//
//   - the page is what scrolls, and the header and panel stay put
//   - jump-to-page, the table of contents and search land on the right block
//   - the reading position is restored after a reload
//   - measured heights stay right with content-visibility: on-screen blocks
//     neither overlap nor leave gaps, wherever the page has been scrolled
//   - DOM size and long tasks while scrolling a long section (reported)
//
// Then, after both profiles and on a book of their own (the same 1,500
// blocks plus three read marks, two translation cards and a small dictionary
// book), the reader's controls, each scenario in a fresh browser context so
// that nothing above runs on a different page and no scenario inherits
// another's state (Phase 5 plan, Design §1.2; step 5b):
//
//   - landscape: Ctrl+\ and the header's Hide cards with the edge tab; a
//     margin marker opening its card in the panel; a card in the panel
//     bringing its block to the middle; the read-mark ↑ ↓ and ↓ in turn
//     (FOUND_ISSUES 39); read marks near the ends of the book reached
//     (FOUND_ISSUES 52); a centred jump at the middle below the header,
//     settled in a few passes (FOUND_ISSUES 40); double-tap opening the
//     dictionary; the restored position applied once; a second book opened
//     by its URL at its own position (FOUND_ISSUES 31); an open popover's
//     outside-tap listener kept while the page scrolls (FOUND_ISSUES 34); a
//     popover that fits on neither side of its anchor, and one with too
//     little room on either side, opened as the sheet (FOUND_ISSUES 47); an
//     open popover following its anchor moved without a scroll (FOUND_ISSUES
//     49); the divider dragged with a mouse; a divider drag ended by pointercancel
//     (FOUND_ISSUES 27); the margin menu's outside-tap listener kept while
//     the reader renders (FOUND_ISSUES 48); a second pointer during a divider
//     drag (FOUND_ISSUES 50); leaving the reader mid-drag (FOUND_ISSUES
//     51); the divider dragged with a finger (its width reported, its end
//     judged); each Text width landing a ص jump, and a width changed in
//     Settings and back keeping the top block (docs/plans/ui-feedback.md,
//     step 2b; the cards hidden, so the widths differ); Search's "Go to ج…
//     ص…" rows for a page number, typed in each digit set, pressed and by
//     Enter, a page the book does not have, and a book in two parts, the
//     header's ج/ص opening Search, and Search in the card panel's place
//     (the same plan, item 2)
//   - both: the screen turned and turned back deep in a book of 12,000 blocks,
//     in Study and Reading mode, after a jump, and with a scroll right after;
//     and the width changed in quick steps (FOUND_ISSUES 252); a link that
//     opens the book at a block (docs/plans/matn-sharh.md, PR 1); the contents
//     drawer opening at the current heading, the page behind it still (PR 2);
//     a book reopened untouched keeping its saved place (FOUND_ISSUES 262)
//   - portrait: the cards sheet's handle; the handle's count of every card
//     kind (FOUND_ISSUES 28); a marker opening a popover; the read-mark ↑ ↓
//     and ↓ in turn (FOUND_ISSUES 39); read marks near the ends, and one
//     under the open cards sheet (FOUND_ISSUES 52); the centred jump
//     (FOUND_ISSUES 40);
//     double-tap; the two Text width scenarios (the screen narrower than
//     every cap, so they check the jump and the position, not a new width);
//     Search's "Go to" rows, as in landscape, and Search as a drawer over
//     the text
//
// Like verify-selection.mjs it needs Chromium through Playwright, and is kept
// out of `npm run verify` because jsdom has no layout. SCREENSHOT_DIR, if set,
// receives a mid-selection screenshot of each layout.

import { readFileSync } from 'node:fs';
import { chromium, webkit } from 'playwright';
import { preview } from 'vite';
import { CONTENTS_BOOK, contentsBook } from './selectionFixture.mjs';

/**
 * The panel's share of the screen at most, read from the source the way
 * verify-markup reads the theme key: the panel-drag scenario checks the clamp
 * at exactly this share, and a copy here would go stale when it moves (it did:
 * 0.45 to 0.40 in the UI feedback plan's step 2a).
 */
const PANEL_MAX_SHARE = Number(
  /export const PANEL_MAX_SHARE = ([0-9.]+);/.exec(
    readFileSync(new URL('../src/ui/useLayoutMode.ts', import.meta.url), 'utf8'),
  )[1],
);

/** The narrowest text column the side-by-side layout allows, read from the source as above. */
const MIN_READING_WIDTH = Number(
  /export const MIN_READING_WIDTH = ([0-9]+);/.exec(
    readFileSync(new URL('../src/ui/useLayoutMode.ts', import.meta.url), 'utf8'),
  )[1],
);

/**
 * The theme of a device with no choice (System since 2026-12-07, Light in
 * v0.6.36), read from the source as above: the theme scenario expects it.
 */
const DEFAULT_THEME = /export const DEFAULT_THEME: ThemeChoice = '([a-z]+)'/.exec(
  readFileSync(new URL('../src/app/theme.ts', import.meta.url), 'utf8'),
)[1];

const BOOK = 'shamela-515151';
const BLOCKS = 1500;
const PER_PAGE = 5;
const SEARCH_WORD = 'قنطرير';
const SEARCH_BLOCK = 1100;
/** A Qurʾānic verse (14:7), which the reader detects and marks as tappable. */
const VERSE_BLOCK = 12;
const VERSE =
  'وَإِذْ تَأَذَّنَ رَبُّكُمْ لَئِن شَكَرْتُمْ لَأَزِيدَنَّكُمْ ۖ وَلَئِن كَفَرْتُمْ إِنَّ عَذَابِي لَشَدِيدٌ';

// Twice this check hung with nothing on screen and the CPU idle (Phase 4
// step 4n, after its last portrait step; Phase 5 step 5a, between the
// landscape report and the portrait start), on bundles that had not
// changed, and five traced runs afterwards did not reproduce it. A hang
// gives no clue where it was, and once Phase 5 adds scenarios a hang caused
// by a real regression would look the same. So, by the owner's decision
// (Phase 5 plan, Owner's answers, the amendment to Q2), the waits around
// setup and teardown get limits of their own (the seed, the onboarding
// write, opening and closing contexts, closing the browser and the preview
// server), the seed's IndexedDB writes also fail on an abort or a blocked
// open, and a watchdog bounds every other wait, naming the step it was in. No assertion
// changed: a stall is reported as a failure of its own, not as a pass.
let currentStep = 'starting';
const step = (label) => { currentStep = label; };
const STALL_MS = 10 * 60_000;
const watchdog = setTimeout(() => {
  console.log(`\nFAIL — stalled for ${STALL_MS / 60_000} min at: ${currentStep}\n`);
  process.exit(2);
}, STALL_MS);
watchdog.unref();
/** A wait that had no limit of its own, given one, and named if it runs out. */
function within(ms, label, promise) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms: ${label}`)), ms);
  });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

let failures = 0;
let checks = 0;
function check(label, ok, detail = '') {
  checks++;
  if (!ok) failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`);
}

const blockId = (index) => `${BOOK}:p${pageOf(index)}:${index}`;
function pageOf(index) {
  return Math.floor(index / PER_PAGE) + 1;
}
const firstBlockOfPage = (page) => (page - 1) * PER_PAGE;

function textOf(index) {
  if (index === VERSE_BLOCK) return VERSE;
  const word = index === SEARCH_BLOCK ? ` ${SEARCH_WORD}` : '';
  // Lengths vary so blocks differ in height, as real paragraphs do.
  const extra = 'وفيه بيان لما سبق من القول. '.repeat(index % 4);
  return `الفقرة ${index}: إنما الأعمال بالنيات، وإنما لكل امرئ ما نوى${word}. ${extra}`;
}

async function seed(page, count = BLOCKS, text = textOf) {
  const toc = [
    { title: 'كتاب الطهارة', page: 1 },
    { title: 'كتاب الصلاة', page: 60 },
    { title: 'كتاب الصيام', page: 200 },
  ];
  await within(60_000, 'seeding the book', page.evaluate(
    async ({ book, count, perPage, texts, toc }) => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('shamela-reader');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('seed: opening the database was blocked'));
      });
      const put = (store, rows) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(store, 'readwrite');
          for (const row of rows) tx.objectStore(store).put(row);
          tx.oncomplete = resolve;
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error ?? new Error(`seed: the ${store} transaction was aborted`));
        });
      const pages = Math.ceil(count / perPage);
      await put('books', [{
        id: book, shamelaId: 515151, title: 'كتاب التمرير', author: '', publisher: '', edition: '',
        volumeCount: 1, category: '', structureProfile: 'generic', importedAt: 1,
        importStatus: 'complete', totalPages: pages, fetchedPages: pages, volumeStarts: [1], hadithCollection: null,
      }]);
      await put('pages', Array.from({ length: pages }, (_, i) => ({
        id: `${book}:p${i + 1}`, bookId: book, pageIndex: i + 1, volume: 1, printPage: i + 1, rawHtml: '', fetchedAt: 1,
      })));
      await put('tocNodes', toc.map((node, i) => ({
        id: `${book}:toc${i}`, bookId: book, parentId: null, title: node.title, pageIndex: node.page, order: i, depth: 0,
      })));
      await put('blocks', Array.from({ length: count }, (_, i) => {
        const pageIndex = Math.floor(i / perPage) + 1;
        return {
          id: `${book}:p${pageIndex}:${i}`, bookId: book, pageId: `${book}:p${pageIndex}`, order: i, type: 'body',
          text: texts[i], normalized: texts[i], contentHash: `h${i}`, hadithNumber: null,
          tocNodeId: null, spans: [], anchor: null,
        };
      }));
      db.close();
    },
    { book: BOOK, count, perPage: PER_PAGE, texts: Array.from({ length: count }, (_, i) => text(i)), toc },
  ));
}

/** Where a block sits on screen, and where the header ends. */
async function placement(page, index) {
  return page.evaluate((id) => {
    const element = document.querySelector(`[data-block-id="${id}"]`);
    const header = document.querySelector('header');
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    return {
      top: Math.round(rect.top),
      bottom: Math.round(rect.bottom),
      headerBottom: Math.round(header?.getBoundingClientRect().bottom ?? 0),
      viewport: window.innerHeight,
    };
  }, blockId(index));
}

/** The block the reader counts as "at the top": first one not behind the header. */
async function topBlock(page) {
  return page.evaluate(() => {
    const headerBottom = document.querySelector('header').getBoundingClientRect().bottom;
    let best = null;
    for (const element of document.querySelectorAll('[data-block-id]')) {
      const rect = element.parentElement.parentElement.getBoundingClientRect();
      if (rect.bottom <= headerBottom || rect.top >= window.innerHeight) continue;
      const index = Number(element.getAttribute('data-block-id').split(':').pop());
      if (best === null || index < best) best = index;
    }
    return best;
  });
}

/** On-screen blocks must sit edge to edge: no overlap, no gap. */
async function contiguity(page) {
  return page.evaluate(() => {
    const items = Array.from(document.querySelectorAll('[data-index]'))
      .map((element) => ({ index: Number(element.getAttribute('data-index')), rect: element.getBoundingClientRect() }))
      .filter(({ rect }) => rect.bottom > 0 && rect.top < window.innerHeight)
      .sort((a, b) => a.index - b.index);
    let worst = 0;
    for (let i = 1; i < items.length; i++) {
      if (items[i].index !== items[i - 1].index + 1) continue;
      worst = Math.max(worst, Math.abs(items[i].rect.top - items[i - 1].rect.bottom));
    }
    return { pairs: items.length - 1, worst: Math.round(worst * 10) / 10 };
  });
}

async function settle(page, ms = 500) {
  await page.waitForTimeout(ms);
}

async function runProfile(browser, base, name, options, layout, screenshot) {
  console.log(`\n=== ${name} ===`);
  step(`${name}: opening a context`);
  const context = await within(60_000, `${name}: opening a context`, browser.newContext(options));
  // Long tasks from the very start, so the scroll measurement sees them all.
  await context.addInitScript(() => {
    window.__longTasks = [];
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) window.__longTasks.push({ start: entry.startTime, duration: entry.duration });
      }).observe({ type: 'longtask', buffered: true });
    } catch {
      // Not supported: reported as unavailable.
      window.__longTasks = null;
    }
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => console.log(`  pageerror: ${error.message}`));
  // Its popover check waits for the bundled translation, as the controls
  // scenarios below do.
  await ownHostOnly(page, base);

  step(`${name}: loading the app`);
  await page.goto(base);
  await within(30_000, `${name}: marking onboarding done`, page.evaluate(() => {
    localStorage.setItem('shamela-reader.onboarded', '1');
    localStorage.setItem('shamela-reader.catalogOffered', '1');
  }));
  await page.waitForFunction(() => document.body.innerText.length > 0);
  step(`${name}: seeding`);
  await seed(page);
  step(`${name}: opening the book`);
  await page.goto(`${base}#/read/${encodeURIComponent(BOOK)}`);
  await page.reload();
  await page.locator(`[data-block-id="${blockId(0)}"]`).waitFor();
  await settle(page);

  // REPORT_ONLY measures and nothing else, so the same numbers can be taken
  // from a build where the reader still scrolls in a box of its own.
  step(`${name}: the checks`);
  if (!process.env.REPORT_ONLY) await runChecks(page, layout);
  step(`${name}: measuring scrolling`);
  await reportScrolling(page);
  if (screenshot) await screenshotSelection(page, screenshot);
  step(`${name}: closing the context`);
  await within(60_000, `${name}: closing the context`, context.close());
}

async function runChecks(page, layout) {
  // ---- the page scrolls, the chrome stays ------------------------------------
  const scroller = await page.evaluate(() => {
    const surface = document.querySelector('.reader-surface');
    return {
      document: document.scrollingElement.scrollHeight > window.innerHeight * 10,
      nested: surface.scrollHeight > surface.clientHeight + 1 && getComputedStyle(surface).overflowY !== 'visible',
    };
  });
  check('the document is the scroller', scroller.document && !scroller.nested, JSON.stringify(scroller));

  await page.evaluate(() => window.scrollTo(0, 20000));
  await settle(page);
  const chrome = await page.evaluate(() => {
    const header = document.querySelector('header').getBoundingClientRect();
    const aside = document.querySelector('aside')?.getBoundingClientRect() ?? null;
    const sheet = Array.from(document.querySelectorAll('button')).find((b) => /Cards \(|Hide cards/.test(b.textContent) && b.className.includes('border-t'));
    return {
      scrolled: Math.round(window.scrollY),
      headerTop: Math.round(header.top),
      headerBottom: Math.round(header.bottom),
      asideTop: aside ? Math.round(aside.top) : null,
      asideBottom: aside ? Math.round(aside.bottom) : null,
      sheetBottom: sheet ? Math.round(sheet.getBoundingClientRect().bottom) : null,
      viewport: window.innerHeight,
    };
  });
  check('the header stays at the top while the page scrolls', chrome.scrolled > 10000 && chrome.headerTop === 0, JSON.stringify(chrome));
  if (layout === 'beside') {
    check(
      'the card panel is a column held under the header, to the bottom of the screen',
      chrome.asideTop === chrome.headerBottom && Math.abs(chrome.asideBottom - chrome.viewport) <= 1,
      `aside ${chrome.asideTop}–${chrome.asideBottom}, header ends ${chrome.headerBottom}, viewport ${chrome.viewport}`,
    );
  } else {
    check(
      'the cards sheet stays at the bottom of the screen',
      chrome.sheetBottom !== null && Math.abs(chrome.sheetBottom - chrome.viewport) <= 1,
      `sheet bar ends ${chrome.sheetBottom}, viewport ${chrome.viewport}`,
    );
  }
  check('  and the blocks on screen sit edge to edge', (await contiguity(page)).worst <= 1.5, JSON.stringify(await contiguity(page)));

  // ---- a popover follows its anchor as the page scrolls -----------------------
  if (layout === 'beside') {
    await page.evaluate(() => window.scrollTo(0, 0));
    await settle(page);
    const verse = page.locator(`[data-block-id="${blockId(VERSE_BLOCK)}"] [data-entity-id]`).first();
    if ((await verse.count()) === 0) {
      check('the verse is detected, so its popover can be tested', false, 'no entity marked');
    } else {
      // The verse is put high on the screen and the popover's content waited
      // for, so the popover is measured at its final size and fits below the
      // verse both before and after the 60 px scroll. Before FOUND_ISSUES 37
      // was fixed it kept the place chosen for its short loading state, which
      // this check then measured; once it places itself again as it grows,
      // a verse lower down could find it clamped above (top 12) before the
      // scroll and below after it, depending on whether the translation had
      // arrived — a race in the check, not a fault in following the anchor.
      await verse.scrollIntoViewIfNeeded();
      await page.evaluate(({ id, y }) => {
        const element = document.querySelector(`[data-block-id="${id}"] [data-entity-id]`);
        window.scrollBy(0, element.getBoundingClientRect().top - y);
      }, { id: blockId(VERSE_BLOCK), y: POPOVER_ANCHOR_Y });
      await settle(page, 300);
      await verse.click();
      const close = page.getByRole('button', { name: 'Close', exact: true });
      await close.waitFor({ timeout: 5000 });
      await page.locator('[role="dialog"]').getByText('(bundled)').waitFor({ timeout: 10_000 });
      await settle(page, 300);
      const panelTop = () =>
        page.evaluate(() => {
          const button = Array.from(document.querySelectorAll('button[aria-label="Close"]')).pop();
          return Math.round(button.closest('.fixed').getBoundingClientRect().top);
        });
      const before = await panelTop();
      await page.evaluate(() => window.scrollBy(0, 60));
      await settle(page, 300);
      const after = await panelTop();
      check('a popover follows its anchor as the page scrolls', Math.abs(before - after - 60) <= 2, `top ${before} → ${after}`);
      await page.evaluate(() => window.scrollBy(0, 3000));
      await settle(page, 400);
      check('  and closes once its text has left the screen', (await close.count()) === 0);
    }
  }

  // ---- jump to page (ج/ص) -----------------------------------------------------
  // Through Search's "Go to" row since the header's ج/ص boxes went
  // (docs/plans/ui-feedback.md, step 3c); the criteria are the boxes'.
  await jumpToPrinted(page, 120);
  const jumped = await placement(page, firstBlockOfPage(120));
  check(
    'jump to ص 120 puts its first block just below the header',
    jumped !== null && jumped.top >= jumped.headerBottom - 2 && jumped.top <= jumped.headerBottom + 80,
    JSON.stringify(jumped),
  );
  const indicator = await page.locator('header').innerText();
  check('  and the ج/ص indicator follows', indicator.includes('ص١٢٠'), indicator.match(/ج[^\s]*\s?ص[^\s]*/)?.[0] ?? indicator.slice(0, 60));
  check('  with the blocks on screen edge to edge', (await contiguity(page)).worst <= 1.5, JSON.stringify(await contiguity(page)));

  // ---- table of contents --------------------------------------------------------
  await page.getByRole('button', { name: 'Contents' }).click();
  await page.getByRole('button', { name: 'كتاب الصيام' }).click();
  await settle(page, 900);
  const toc = await placement(page, firstBlockOfPage(200));
  check(
    'a contents entry (page 200) lands on its first block, below the header',
    toc !== null && toc.top >= toc.headerBottom - 2 && toc.top <= toc.headerBottom + 80,
    JSON.stringify(toc),
  );

  // ---- search ----------------------------------------------------------------------
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByPlaceholder('بحث في هذا الكتاب…').fill(SEARCH_WORD);
  await page.getByText('1 result').waitFor({ timeout: 10_000 });
  await page.locator('button', { hasText: SEARCH_WORD }).first().click();
  await settle(page, 900);
  const found = await placement(page, SEARCH_BLOCK);
  const middle = found && (found.top + found.bottom) / 2;
  const visibleMiddle = found && (found.headerBottom + found.viewport) / 2;
  check(
    `a search result (block ${SEARCH_BLOCK}) is brought to the middle of the screen`,
    found !== null && Math.abs(middle - visibleMiddle) < found.viewport * 0.2,
    JSON.stringify(found),
  );
  check('  with the blocks on screen edge to edge', (await contiguity(page)).worst <= 1.5, JSON.stringify(await contiguity(page)));
  // In portrait Search is a drawer that a result closes (docs/plans/ui-feedback.md,
  // step 3d); beside the text it stays open and is closed here.
  const searchClose = page.getByRole('button', { name: 'Close', exact: true });
  if (await page.getByPlaceholder('بحث في هذا الكتاب…').count()) await searchClose.first().click();

  // Scrolling back up over blocks laid out for the first time: their real
  // heights replace the estimates as they come on screen, and the page must not
  // be left with overlaps or gaps.
  for (let step = 0; step < 25; step++) {
    await page.evaluate(() => window.scrollBy(0, -400));
    await page.waitForTimeout(40);
  }
  await settle(page);
  check('scrolling up into never-seen blocks leaves no overlap or gap', (await contiguity(page)).worst <= 1.5, JSON.stringify(await contiguity(page)));

  // ---- reading position survives a reload ------------------------------------------
  // Block 700 opens page 141; the jump puts it at the top, below the header.
  await jumpToPrinted(page, pageOf(700));
  const before = await topBlock(page);
  check('(before reloading, block 700 is the one at the top)', before === 700, `top block ${before}`);
  await page.waitForTimeout(1300); // saved 900ms after scrolling stops
  await page.reload();
  await page.locator('header').waitFor();
  await page.waitForFunction(() => window.scrollY > 1000, null, { timeout: 10_000 }).catch(() => {});
  await settle(page, 900);
  const after = await topBlock(page);
  check('the reading position is restored after a reload', before !== null && after !== null && Math.abs(after - before) <= 1, `before ${before}, after ${after}`);

}

/** DOM size and long tasks while scrolling a long section. Reported, not judged. */
async function reportScrolling(page) {
  const report = await page.evaluate(async () => {
    // Whichever element scrolls: the page here, or the reader's own box in a
    // build from before this change.
    const surface = document.querySelector('.reader-surface');
    const nested =
      surface.scrollHeight > surface.clientHeight + 1 && getComputedStyle(surface).overflowY !== 'visible';
    const scroller = nested ? surface : document.scrollingElement;
    scroller.scrollTop = 0;
    await new Promise((resolve) => setTimeout(resolve, 500));
    const started = performance.now();
    const target = Math.min(scroller.scrollHeight * 0.6, 240000);
    await new Promise((resolve) => {
      const step = () => {
        scroller.scrollTop += 120;
        if (scroller.scrollTop >= target || performance.now() - started > 90000) resolve();
        else requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    const ended = performance.now();
    await new Promise((resolve) => setTimeout(resolve, 300));
    const tasks = (window.__longTasks ?? []).filter((t) => t.start >= started && t.start <= ended);
    return {
      scroller: nested ? 'reader box' : 'page',
      scrolledPx: Math.round(scroller.scrollTop),
      seconds: Math.round((ended - started) / 100) / 10,
      domNodes: document.getElementsByTagName('*').length,
      mountedBlocks: document.querySelectorAll('[data-block-id]').length,
      longTasks: window.__longTasks === null ? 'unsupported' : tasks.length,
      longestMs: tasks.length ? Math.round(Math.max(...tasks.map((t) => t.duration))) : 0,
      totalBlockingMs: Math.round(tasks.reduce((sum, t) => sum + Math.max(0, t.duration - 50), 0)),
    };
  });
  console.log(`  report: ${JSON.stringify(report)}`);
}

/** A selection across four paragraphs, near the top, with the rail showing. */
async function screenshotSelection(page, screenshot) {
  {
    await page.evaluate(() => window.scrollTo(0, 0));
    await settle(page);
    await page.evaluate((ids) => {
      const position = (id, offset) => {
        const walker = document.createTreeWalker(document.querySelector(`[data-block-id="${id}"]`), NodeFilter.SHOW_TEXT);
        walker.nextNode();
        return [walker.currentNode, offset];
      };
      const [a, ao] = position(ids[0], 9);
      const [b, bo] = position(ids[1], 20);
      window.getSelection().setBaseAndExtent(a, ao, b, bo);
      document.querySelector(`[data-block-id="${ids[0]}"]`).scrollIntoView({ block: 'center' });
    }, [blockId(4), blockId(7)]);
    await settle(page, 700);
    await page.screenshot({ path: screenshot });
  }
}

// ------------------------------------------------- the reader's controls (5b)
//
// Added in Phase 5 step 5b, on the code as it was, so that the moves of the
// screen's hooks and parts that follow have something to fail on: before this
// nothing asserted the behaviour of the divider, Ctrl+\, Hide cards, the
// sheet's handle, a marker or card tap, the read-mark ↑ ↓, double-tap or the
// restore's guard (check U pictures some of those states, but judges no
// behaviour).
//
// Every scenario opens its own context and seeds the book afresh, so the
// existing checks and the performance report above run on exactly the page
// they always did (cards and marks would add marker and band nodes and move
// the DOM-node count), and a scenario that fails leaves nothing behind for
// the next. The extra rows are synthetic, like the book.

/** Two translation cards: one for the marker scenarios, one far down for the card tap. */
const MARKER_BLOCK = 300;
const CARD_BLOCK = 1000;
/** A block given a card with part of a ḥadīth by the one scenario that opens its whole ḥadīth (FOUND_ISSUES 128). */
const PART_BLOCK = 320;
/** A block given a note by the one scenario that counts the sheet handle's cards. */
const NOTE_BLOCK = 200;
/** Where the verse is put before its popover is opened to follow a scroll: high enough that the popover fits below it. */
const POPOVER_ANCHOR_Y = 120;
/** A centred jump's tolerance, and the most jump writes it may take to settle in each layout (FOUND_ISSUES 40). */
const CENTRED_TOLERANCE_PX = 4;
const CENTRED_MAX_JUMPS_LANDSCAPE = 2;
const CENTRED_MAX_JUMPS_PORTRAIT = 4;
/** The verse's place, and the small scrolls, for the outside-tap listener check: the verse stays on screen. */
const LISTENER_ANCHOR_Y = 450;
/** Where the verse sits, and how far it is moved, for the popover that follows it (FOUND_ISSUES 49). */
const MOVED_ANCHOR_Y = 150;
const MOVED_ANCHOR_PX = 40;
/**
 * Where the verse sits for a popover that fits on neither side of it
 * (FOUND_ISSUES 47): at 960×600 the verse's middle is then at the middle of
 * the screen, with about 257 px of room above it and below it, and the grown
 * Qurʾān popover is taller (297 px in the container, 274 on the owner's PC).
 */
const SQUEEZED_ANCHOR_Y = 277;
/** A window short enough that a popover cannot show half of itself beside the verse (47). */
const SHORT_VIEWPORT = 340;
const LISTENER_SCROLL_STEPS = 8;
const LISTENER_SCROLL_PX = 35;
/** How long the bundled translation is held back, and where the verse sits, for the growing popover. */
const GROWTH_DELAY_MS = 2500;
const LOW_ANCHOR_Y = 380;
/** A second book, opened by a hash change from the first, and its saved position. */
const SECOND_BOOK = 'shamela-515153';
const SECOND_BLOCKS = 400;
const SECOND_POSITION = 300;
/** Three read marks, for the header's ↑ ↓. */
const READ_MARKS = [400, 450, 500];
/** A ج/ص page past the last read mark (block 545 opens it). */
const PAST_READ_MARKS = 110;
/** A small dictionary book, so double-tap has something to open. */
const DICTIONARY = 'shamela-515152';
/** The word double-tapped, in every block's text; its root is the dictionary's entry. */
const DOUBLE_TAP_WORD = 'الأعمال';
const DOUBLE_TAP_BLOCK = 2;

async function seedControls(page) {
  const cardText = (index) => textOf(index);
  const card = (key, index) => ({
    id: `card-${key}`, bookId: BOOK, kind: 'translation', startBlockId: blockId(index), startOffset: 0,
    endBlockId: blockId(index), endOffset: cardText(index).length, createdAt: 1 + index, collapsed: false,
    sourceText: cardText(index),
    segments: [{ type: 'prose', arabic: '', english: `Paragraph ${index}: a placeholder translation, not from a real book.`, source: 'model' }],
    coverage: 1, reachedEnd: true, profileId: 'profile-study-circle', promptVersion: 1, glossaryHash: 'synthetic',
    providerId: 'gemini', model: 'gemini-3.7-flash', cacheKey: `synthetic-${key}`, status: 'complete',
    usage: { inputTokens: 1200, outputTokens: 300, cacheReadTokens: 0, cacheWriteTokens: 0 }, costUsd: null,
  });
  const read = (index) => ({
    id: `mark-read-${index}`, bookId: BOOK, startBlockId: blockId(index), startOffset: 0,
    endBlockId: blockId(index), endOffset: textOf(index).length, kind: 'read', scope: 'block',
    note: null, createdAt: 1 + index, collapsed: false,
  });
  // The dictionary: one page, one root entry (ع م ل) and its text. Synthetic.
  const entryText = '(ع م ل) : مدخل تجريبي للتحقق من المعجم، وليس من كتاب حقيقي.';
  const rows = {
    books: [{
      id: DICTIONARY, shamelaId: 515152, title: 'معجم تجريبي', author: '', publisher: '', edition: '',
      volumeCount: 1, category: '', structureProfile: 'generic', importedAt: 1, importStatus: 'complete',
      totalPages: 1, fetchedPages: 1, volumeStarts: [1], hadithCollection: null, role: 'dictionary',
    }],
    pages: [{ id: `${DICTIONARY}:p1`, bookId: DICTIONARY, pageIndex: 1, volume: 1, printPage: 1, rawHtml: '', fetchedAt: 1 }],
    blocks: [{
      id: `${DICTIONARY}:p1:0`, bookId: DICTIONARY, pageId: `${DICTIONARY}:p1`, order: 0, type: 'body',
      text: entryText, normalized: entryText, contentHash: 'd0', hadithNumber: null, tocNodeId: null, spans: [], anchor: null,
    }],
    dictionaryEntries: [{ id: 'dict-0', bookId: DICTIONARY, root: 'عمل', rootDisplay: 'ع م ل', pageIndex: 1, volume: 1, printPage: 1 }],
    cards: [card('marker', MARKER_BLOCK), card('far', CARD_BLOCK)],
    marks: READ_MARKS.map(read),
  };
  await putRows(page, 'seeding the controls rows', rows);
}

/** Write synthetic rows ({ store: [row, …] }) straight into the app's database. */
async function putRows(page, label, rows) {
  await within(60_000, label, page.evaluate(async (rows) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('shamela-reader');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('seed: opening the database was blocked'));
    });
    for (const [store, list] of Object.entries(rows)) {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readwrite');
        for (const row of list) tx.objectStore(store).put(row);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error ?? new Error(`seed: the ${store} transaction was aborted`));
      });
    }
    db.close();
  }, rows));
}

/** The settings row as stored (one row, key 'app'), or null before the first write. */
async function storedSettings(page) {
  return within(30_000, 'reading the settings row', page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('shamela-reader');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const request = db.transaction('settings').objectStore('settings').get('app');
        request.onsuccess = () => resolve(request.result ?? null);
        request.onerror = () => reject(request.error);
      });
    } finally {
      db.close();
    }
  }));
}

/** The card panel's width, or null with no panel; and whether the edge tab shows. */
async function panelState(page) {
  return page.evaluate(() => {
    const aside = document.querySelector('aside');
    return {
      aside: aside ? Math.round(aside.getBoundingClientRect().width) : null,
      edgeTab: document.querySelector('button[aria-label="Show cards"]') !== null,
    };
  });
}

/** Whether a block's paragraph carries the flash (bg-flash/70). */
async function flashed(page, index) {
  return page.evaluate(
    (id) => document.querySelector(`[data-block-id="${id}"]`)?.classList.contains('bg-flash/70') ?? null,
    blockId(index),
  );
}

/**
 * The block at the middle of the screen below the header, and whether it is
 * `index`: a jump off by one block puts another block there. A centred jump
 * lands its block's middle on that point (FOUND_ISSUES 40, fixed in lane A;
 * before, it landed half a header lower), and `centredJump` judges how close
 * it lands; this judges only which block is there.
 */
async function atMiddle(page, index) {
  return page.evaluate((target) => {
    const headerBottom = document.querySelector('header').getBoundingClientRect().bottom;
    const middle = (headerBottom + window.innerHeight) / 2;
    let found = null;
    for (const element of document.querySelectorAll('[data-block-id]')) {
      const rect = element.getBoundingClientRect();
      if (rect.top <= middle && rect.bottom > middle) {
        found = { block: Number(element.getAttribute('data-block-id').split(':').pop()), top: Math.round(rect.top), bottom: Math.round(rect.bottom) };
      }
    }
    return { ...found, middle: Math.round(middle), ok: found?.block === target };
  }, index);
}

/**
 * A centred jump (FOUND_ISSUES 40): the read-mark ↓ from the top of the book
 * centres the first mark. Its block's middle must land within a few px of the
 * middle of the area below the header — the place `atMiddle` judges — and the
 * jump must settle in a few passes. They are counted as the jump writes the
 * page gets from the tap until a second after it: the `window.scrollTo` calls
 * that carry a `behavior`, which are the virtualizer's scrollToIndex and
 * scrollToOffset (one per settleOn pass) and its reconciling pass; its
 * adjustments for blocks measured for the first time pass no behavior and
 * are not counted. Before the fix every centred jump ran all eight of
 * settleOn's passes: 8 writes in landscape, 10 in portrait.
 *
 * The bound is per layout (`maxJumps`), from what the fix measured. Landscape
 * takes 2: the first pass lands a few px off, from estimated heights next to
 * the target, and the second on it. Portrait takes 4: three passes and one
 * reconciling re-write of the same offset. Its taller visible area holds a
 * block between the header and the target that is first measured after the
 * second pass and shrinks about 55 px; the virtualizer compensates only for
 * blocks above the top of the window, so the target moves and needs a third
 * pass.
 */
async function centredJump(page, maxJumps) {
  await page.evaluate(() => {
    window.__jumps = 0;
    const scrollTo = window.scrollTo.bind(window);
    window.scrollTo = (...args) => {
      const options = args[0];
      if (options && typeof options === 'object' && options.behavior !== undefined) window.__jumps++;
      return scrollTo(...args);
    };
  });
  await page.getByTitle('Next passage marked to read').click();
  await settle(page, 1000);
  const jumps = await page.evaluate(() => window.__jumps);
  // The virtual item, margins and all — what settleOn centres.
  const found = await page.evaluate((index) => {
    const element = document.querySelector(`[data-index="${index}"]`);
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    return { top: rect.top, bottom: rect.bottom, headerBottom: document.querySelector('header').getBoundingClientRect().bottom, viewport: window.innerHeight };
  }, READ_MARKS[0]);
  const middle = found && Math.round((found.top + found.bottom) / 2);
  const visibleMiddle = found && Math.round((found.headerBottom + found.viewport) / 2);
  const off = found ? middle - visibleMiddle : null;
  check(
    `a centred jump (↓ to block ${READ_MARKS[0]}) puts its block's middle at the middle of the area below the header`,
    off !== null && Math.abs(off) <= CENTRED_TOLERANCE_PX,
    `block middle ${middle}, middle below the header ${visibleMiddle}, off by ${off}`,
  );
  check(
    `  and settles in at most ${maxJumps} jump writes`,
    jumps <= maxJumps,
    `${jumps} jump writes`,
  );
}

/**
 * ↓ ↓ ↓ from the top of the book visits the three read marks in order
 * (FOUND_ISSUES 39). ReadMarkNav used to find "next" from the block at the
 * top of the screen; a mark it had just centred sits below that block, so the
 * second ↓ found the same mark and the page stayed where it was. It now
 * counts from the block at the middle of the area below the header, where a
 * centred jump lands.
 */
async function readMarkSequence(page) {
  const next = page.getByTitle('Next passage marked to read');
  const visited = [];
  for (let step = 0; step < READ_MARKS.length; step++) {
    await next.click();
    await settle(page, 900);
    visited.push((await atMiddle(page, READ_MARKS[step])).block ?? null);
  }
  const disabled = await next.isDisabled();
  check(
    `↓ ↓ ↓ from the top visits the read marks in order (${READ_MARKS.join(', ')}), and ↓ is then off`,
    visited.join() === READ_MARKS.join() && disabled,
    `at the middle after each ↓: ${visited.join(', ')}; ↓ disabled after: ${disabled}`,
  );
}

/**
 * The jump to ج/ص page `printed`: Search opened by its header button (unless
 * it is open already), the number typed, and its "Go to ج١ ص…" row pressed,
 * which closes Search before the jump. Until the UI feedback plan's step 3c
 * this typed the number into the header's ص box and pressed Go; every caller
 * continues from the same state as then (Search closed, the page at the top).
 */
async function jumpToPrinted(page, printed, wait = 900) {
  const box = page.getByPlaceholder(SEARCH_PLACEHOLDER);
  if ((await box.count()) === 0) await page.getByRole('button', { name: 'Search', exact: true }).click();
  await box.fill(String(printed));
  await page.getByRole('button', { name: `Go to ج١ ص${arabicDigits(printed)}`, exact: true }).click();
  await settle(page, wait);
}

/**
 * The Text width setting (docs/plans/ui-feedback.md, step 2b). Its widths
 * change every block's line count and so its height (trap 7): the estimates
 * read the measured column, and these check that a jump still lands and the
 * blocks still sit edge to edge at each width, and that changing the width in
 * Settings and coming back keeps the reader where it was.
 */
async function textWidthScenarios(browser, base, profile) {
  await scenario(browser, base, profile, 'each text width: a ص jump lands below the header', async (page) => {
    const results = [];
    for (const choice of ['narrow', 'full']) {
      const row = await storedSettings(page);
      await putRows(page, `choosing Text width: ${choice}`, { settings: [{ ...(row ?? {}), key: 'app', readingWidth: choice }] });
      await page.reload();
      await page.locator(`[data-block-id="${blockId(0)}"]`).waitFor();
      await settle(page);
      // With the panel beside the text a tablet's column is narrower than
      // any cap, so every choice draws the same width; hidden, they differ.
      const hide = page.getByRole('button', { name: 'Hide cards', exact: true });
      if (await hide.count()) {
        await hide.tap();
        await settle(page, 400);
      }
      await jumpToPrinted(page, 120);
      const jumped = await placement(page, firstBlockOfPage(120));
      const column = await page.evaluate(() =>
        Math.round(document.querySelector('[data-index]')?.getBoundingClientRect().width ?? 0));
      results.push({ choice, column, jumped, contiguity: await contiguity(page) });
    }
    for (const { choice, column, jumped, contiguity: edges } of results) {
      check(
        `  ${choice}: ص 120's first block just below the header, the blocks edge to edge`,
        jumped !== null && jumped.top >= jumped.headerBottom - 2 && jumped.top <= jumped.headerBottom + 80 && edges.worst <= 1.5,
        `column ${column}px, ${JSON.stringify(jumped)}, ${JSON.stringify(edges)}`,
      );
    }
    // Where the panel can hide (landscape), Narrow and Full must really draw
    // two widths, or the jumps above were never checked at two widths.
    check(
      '  the two choices drew their own widths (in portrait the screen is narrower than both)',
      profile.short === 'portrait' || results[0].column !== results[1].column,
      results.map(({ choice, column }) => `${choice} ${column}px`).join(', '),
    );
    console.log(`  report: ${JSON.stringify({ textWidths: results.map(({ choice, column }) => ({ choice, column })) })}`);
  });

  await scenario(browser, base, profile, 'the text width changed in Settings and back', async (page) => {
    // Hidden, so that in landscape the widths differ (see the scenario above).
    const hide = page.getByRole('button', { name: 'Hide cards', exact: true });
    if (await hide.count()) {
      await hide.tap();
      await settle(page, 400);
    }
    await jumpToPrinted(page, pageOf(700));
    await page.waitForTimeout(1300); // saved 900ms after scrolling stops
    const before = await topBlock(page);
    const choose = async (choice) => {
      await page.goto(`${base}#/settings/reading`);
      await page.getByLabel('Text width').selectOption(choice);
      await page.waitForFunction(
        async (want) => {
          const db = await new Promise((resolve, reject) => {
            const request = indexedDB.open('shamela-reader');
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
          });
          const row = await new Promise((resolve) => {
            const request = db.transaction('settings').objectStore('settings').get('app');
            request.onsuccess = () => resolve(request.result ?? null);
            request.onerror = () => resolve(null);
          });
          db.close();
          return row?.readingWidth === want;
        },
        choice,
        { timeout: 10_000 },
      );
      await page.goto(`${base}#/read/${encodeURIComponent(BOOK)}`);
      await page.locator('header').waitFor();
      await page.waitForFunction(() => window.scrollY > 1000, null, { timeout: 10_000 }).catch(() => {});
      await settle(page, 900);
      return topBlock(page);
    };
    const column = () =>
      page.evaluate(() => Math.round(document.querySelector('[data-index]')?.getBoundingClientRect().width ?? 0));
    // Narrow first, then Full: from the default (Medium, which with the cards
    // hidden at 960 is as wide as Full) each is then a real change of width.
    const narrow = await choose('narrow');
    const narrowColumn = await column();
    const full = await choose('full');
    const fullColumn = await column();
    check(
      'the text width changed in Settings: back in the book, the same block is at the top (±1)',
      before !== null && Math.abs(full - before) <= 1 && Math.abs(narrow - before) <= 1,
      `top ${before} → ${narrow} at Narrow (${narrowColumn}px) → ${full} at Full (${fullColumn}px)`,
    );
    check(
      '  and the column really changed width (in portrait the screen is narrower than both)',
      profile.short === 'portrait' || narrowColumn !== fullColumn,
      `Narrow ${narrowColumn}px, Full ${fullColumn}px`,
    );
  });
}

/** A number in Arabic-Indic digits (٠–٩), as an Arabic keyboard types it. */
const arabicDigits = (value) => String(value).replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
/** A number in Extended Arabic-Indic digits (۰–۹), as a Persian or Urdu keyboard types it. */
const extendedDigits = (value) => String(value).replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);

const SEARCH_PLACEHOLDER = 'بحث في هذا الكتاب…';

/** Search, opened by the header's button; its box. */
async function openSearch(page) {
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const box = page.getByPlaceholder(SEARCH_PLACEHOLDER);
  await box.waitFor({ timeout: 5000 });
  return box;
}

/**
 * The rows under Search's box, top to bottom: the "Go to" rows, the "No page"
 * row and the text results, each as its text and whether it is disabled.
 * Once the text search has answered (its status line counts the results), so
 * that the order judged is the final one.
 */
async function searchRows(page) {
  // Past the text search's 250 ms debounce first: until it starts, the status
  // line still counts the previous query's results.
  await page.waitForTimeout(400);
  await page.waitForFunction((placeholder) => {
    const box = document.querySelector(`input[placeholder="${placeholder}"]`);
    const status = box?.parentElement?.nextElementSibling?.textContent ?? '';
    return /^\d+ results?$/.test(status.trim());
  }, SEARCH_PLACEHOLDER, { timeout: 10_000 });
  return page.evaluate((placeholder) => {
    const box = document.querySelector(`input[placeholder="${placeholder}"]`);
    const list = box.parentElement.parentElement.lastElementChild;
    return Array.from(list.querySelectorAll('button')).map((button) => ({
      text: button.innerText.replace(/\s+/g, ' ').trim(),
      disabled: button.disabled,
    }));
  }, SEARCH_PLACEHOLDER);
}

const isPageRow = (row) => row.text.startsWith('Go to ') || row.text.startsWith('No page ');

/** Counts the jump writes from here on, as `centredJump` does; read with `jumpWrites`. */
async function countJumpWrites(page) {
  await page.evaluate(() => {
    window.__jumps = 0;
    if (window.__jumpsCounted) return;
    window.__jumpsCounted = true;
    const scrollTo = window.scrollTo.bind(window);
    window.scrollTo = (...args) => {
      const options = args[0];
      if (options && typeof options === 'object' && options.behavior !== undefined) window.__jumps++;
      return scrollTo(...args);
    };
  });
}
const jumpWrites = (page) => page.evaluate(() => window.__jumps);

/**
 * Risk R5 of docs/plans/ui-feedback.md: a "Go to" row closes Search and jumps
 * two frames later, so the jump is aimed at the layout without the search
 * column. To ص 12, near the top, it then lands on its first aim — one write,
 * `scrollToIndex`'s, in every run at both tablet sizes. Aimed while the
 * column was still there (the jump made first and Search closed after, tried
 * once on purpose), the text widened under it and this failed at both sizes;
 * the landing criterion alone may still pass, since settleOn converges. To
 * ص 120, 600 blocks down, the first aim rests on estimated heights, and one
 * run in three took a second pass in portrait however Search closed: two
 * writes, the bound `centredJump` allows in landscape. Jumped first, that
 * one landed on another page altogether (ص 219).
 */
const PAGE_JUMP_MAX_WRITES = 1;
const PAGE_JUMP_DEEP_MAX_WRITES = 2;

/** Where the block with this id sits on screen, as `placement` says it for the main book. */
async function placementOf(page, id) {
  return page.evaluate((id) => {
    const element = document.querySelector(`[data-block-id="${id}"]`);
    const header = document.querySelector('header');
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    return {
      top: Math.round(rect.top),
      bottom: Math.round(rect.bottom),
      headerBottom: Math.round(header?.getBoundingClientRect().bottom ?? 0),
      viewport: window.innerHeight,
    };
  }, id);
}

/** The criterion of the header's old ج/ص jump: the page's first block just below the header. */
const landedBelowHeader = (spot) =>
  spot !== null && spot.top >= spot.headerBottom - 2 && spot.top <= spot.headerBottom + 80;

/** A book in two parts, each printing its pages from 1 (synthetic). */
const PARTS_BOOK = 'shamela-515154';
const PARTS_PAGES = 30;
const PARTS_PER_PAGE = 4;
const partsBlockId = (pageIndex, n) => `${PARTS_BOOK}:p${pageIndex}:${(pageIndex - 1) * PARTS_PER_PAGE + n}`;

async function seedPartsBook(page) {
  const pages = PARTS_PAGES * 2;
  const blocks = [];
  for (let pageIndex = 1; pageIndex <= pages; pageIndex++) {
    const volume = pageIndex <= PARTS_PAGES ? 1 : 2;
    const printPage = pageIndex - (volume - 1) * PARTS_PAGES;
    for (let n = 0; n < PARTS_PER_PAGE; n++) {
      const order = (pageIndex - 1) * PARTS_PER_PAGE + n;
      // Arabic-Indic numbers in the text, as a Shamela book prints them, so
      // that "١٢" is a text search with results as well as a page.
      const text = `فقرة ${arabicDigits(n + 1)} من الصفحة ${arabicDigits(printPage)} في الجزء ${arabicDigits(volume)}، وفيها بيان لما سبق من القول. `.repeat(1 + (order % 3));
      blocks.push({
        id: partsBlockId(pageIndex, n), bookId: PARTS_BOOK, pageId: `${PARTS_BOOK}:p${pageIndex}`, order, type: 'body',
        text, normalized: text, contentHash: `t${order}`, hadithNumber: null, tocNodeId: null, spans: [], anchor: null,
      });
    }
  }
  await putRows(page, 'seeding the two-part book', {
    books: [{
      id: PARTS_BOOK, shamelaId: 515154, title: 'كتاب في جزأين', author: '', publisher: '', edition: '',
      volumeCount: 2, category: '', structureProfile: 'generic', importedAt: 3, importStatus: 'complete',
      totalPages: pages, fetchedPages: pages, volumeStarts: [1, PARTS_PAGES + 1], hadithCollection: null,
    }],
    pages: Array.from({ length: pages }, (_, i) => {
      const volume = i < PARTS_PAGES ? 1 : 2;
      return {
        id: `${PARTS_BOOK}:p${i + 1}`, bookId: PARTS_BOOK, pageIndex: i + 1, volume,
        printPage: i + 1 - (volume - 1) * PARTS_PAGES, rawHtml: '', fetchedAt: 1,
      };
    }),
    blocks,
  });
  await page.evaluate((book) => { location.hash = `#/read/${encodeURIComponent(book)}`; }, PARTS_BOOK);
  await page.locator(`[data-block-id="${partsBlockId(1, 0)}"]`).waitFor({ timeout: 10_000 });
  await settle(page);
}

/** The text column's width, and what stands beside it: the panel, its divider, its edge tab, the Search drawer. */
async function besideText(page) {
  return page.evaluate(() => {
    const column = document.querySelector('.reader-surface')?.parentElement?.getBoundingClientRect();
    const drawer = document.querySelector('[role="dialog"][aria-label="Search this book"]');
    const box = document.querySelector('input[placeholder="بحث في هذا الكتاب…"]');
    return {
      column: column ? Math.round(column.width) : null,
      panel: document.querySelector('aside') !== null,
      divider: document.querySelector('[role="separator"][aria-label="Resize card panel"]') !== null,
      edgeTab: document.querySelector('button[aria-label="Show cards"]') !== null,
      drawer: drawer !== null,
      searchWidth: box ? Math.round(box.parentElement.parentElement.getBoundingClientRect().width) : null,
    };
  });
}

/**
 * Search's place (docs/plans/ui-feedback.md, step 3d; FOUND_ISSUES 210):
 * beside the text it takes the card panel's place — panel, divider and edge
 * tab gone, the text column as wide as with the panel, so opening it moves
 * nothing — and in portrait it is a drawer over the text that a result
 * closes. Either way a result still brings its block to the middle.
 */
async function searchPlaceScenario(browser, base, profile) {
  await scenario(browser, base, profile, 'Search takes the panel\'s place, or is a drawer, and the text keeps its width', async (page) => {
    await jumpToPrinted(page, 120);
    const before = { ...(await besideText(page)), top: await topBlock(page) };
    await openSearch(page);
    await settle(page, 600);
    const open = { ...(await besideText(page)), top: await topBlock(page) };
    if (profile.short === 'landscape') {
      check(
        '  beside the text: no panel, divider or edge tab while Search is open, and the text column keeps its width (at least MIN_READING_WIDTH)',
        before.panel && !open.panel && !open.divider && !open.edgeTab && !open.drawer &&
          open.column === before.column && open.column >= MIN_READING_WIDTH,
        `before ${JSON.stringify(before)}, open ${JSON.stringify(open)}`,
      );
    } else {
      check(
        '  in portrait: Search is a drawer over the text, and the text column keeps its width',
        open.drawer && open.column === before.column,
        `before ${JSON.stringify(before)}, open ${JSON.stringify(open)}`,
      );
    }
    check('  and opening it moves nothing: the same block is at the top', before.top !== null && open.top === before.top, `top ${before.top} → ${open.top}`);

    await page.getByPlaceholder(SEARCH_PLACEHOLDER).fill(SEARCH_WORD);
    await page.getByText('1 result').waitFor({ timeout: 10_000 });
    await page.locator('button', { hasText: SEARCH_WORD }).first().click();
    await settle(page, 900);
    const found = await placement(page, SEARCH_BLOCK);
    const middle = found && (found.top + found.bottom) / 2;
    const visibleMiddle = found && (found.headerBottom + found.viewport) / 2;
    const stillOpen = (await page.getByPlaceholder(SEARCH_PLACEHOLDER).count()) === 1;
    check(
      profile.short === 'landscape'
        ? `  a result brings block ${SEARCH_BLOCK} to the middle, and Search stays open beside it`
        : `  a result closes the drawer and brings block ${SEARCH_BLOCK} to the middle`,
      found !== null && Math.abs(middle - visibleMiddle) < found.viewport * 0.2 &&
        stillOpen === (profile.short === 'landscape'),
      `${JSON.stringify(found)}, Search open ${stillOpen}`,
    );

    if (profile.short === 'landscape') {
      // The header's cards button gives the panel its place back.
      await page.getByRole('button', { name: 'Show cards', exact: true }).click();
      await settle(page, 400);
      const after = await besideText(page);
      const closed = (await page.getByPlaceholder(SEARCH_PLACEHOLDER).count()) === 0;
      check('  Show cards in the header closes Search and the panel is back', closed && after.panel && after.divider, JSON.stringify({ closed, ...after }));
    }
  });

  // With the cards hidden there is no panel's place to take, so Search is a
  // drawer here too: a column there narrowed the text, and the long jumps
  // made just after it closed missed by hundreds of blocks (FOUND_ISSUES 219,
  // seen in step 3c). The same jumps as runChecks' and "the reading position
  // is restored once": ص 141 from far down the book, then ص 20 from there.
  if (profile.short !== 'landscape') return;
  await scenario(browser, base, profile, 'Search with the cards hidden: a drawer, and long Go-row jumps land', async (page) => {
    await page.getByRole('button', { name: 'Hide cards', exact: true }).click();
    await settle(page, 400);
    await jumpToPrinted(page, pageOf(SEARCH_BLOCK));
    const before = { ...(await besideText(page)), top: await topBlock(page) };
    await openSearch(page);
    await settle(page, 600);
    const open = { ...(await besideText(page)), top: await topBlock(page) };
    check(
      '  with the cards hidden, Search is a drawer and the text column keeps its width and its top block',
      !before.panel && open.drawer && open.column === before.column && open.top === before.top,
      `before ${JSON.stringify(before)}, open ${JSON.stringify(open)}`,
    );
    const results = [];
    for (const [printed, index] of [[pageOf(700), firstBlockOfPage(pageOf(700))], [20, firstBlockOfPage(20)]]) {
      await countJumpWrites(page);
      await jumpToPrinted(page, printed);
      results.push({ printed, spot: await placement(page, index), top: await topBlock(page), index, writes: await jumpWrites(page) });
    }
    for (const { printed, spot, top, index, writes } of results) {
      // Landing only, as runChecks and the restore scenario judge these: a
      // long jump through never-measured blocks takes settleOn several
      // passes however Search closed (4 for ص 20 from block 700, measured),
      // so the writes are reported here, not bounded.
      check(
        `  ص ${printed} from where the reader was: its first block (${index}) just below the header`,
        landedBelowHeader(spot) && top === index,
        `top block ${top}, ${JSON.stringify(spot)}, ${writes} jump writes`,
      );
    }
  });
}

/**
 * Search finds pages too (docs/plans/ui-feedback.md, item 2, steps 3b–3c):
 * a query that is a page number offers "Go to ج… ص…" rows above the text
 * results; a row, or Enter, closes Search and lands the page's first block
 * just below the header — the criterion the header's ج/ص input was held to;
 * a page the book does not have says so; in a two-part book each part's page
 * is offered, the reader's own part first.
 */
async function searchPageScenarios(browser, base, profile) {
  await searchPlaceScenario(browser, base, profile);
  await scenario(browser, base, profile, 'Search: the header\'s ج/ص opens it, focused, and the page boxes are gone', async (page) => {
    const header = page.locator('header');
    const old = {
      inputs: await header.locator('input').count(),
      go: await header.getByRole('button', { name: 'Go', exact: true }).count(),
    };
    const height = await header.evaluate((element) => Math.round(element.getBoundingClientRect().height));
    check('  the header has no ج/ص boxes and no Go button', old.inputs === 0 && old.go === 0, `${old.inputs} inputs, ${old.go} Go buttons; header ${height}px tall`);
    console.log(`  report: ${JSON.stringify({ headerHeight: height })}`);

    const chip = page.getByTitle('Find a word or a page');
    await chip.tap();
    const box = page.getByPlaceholder(SEARCH_PLACEHOLDER);
    await box.waitFor({ timeout: 5000 });
    const focused = () => box.evaluate((element) => ({
      focused: document.activeElement === element,
      selected: element.selectionStart === 0 && element.selectionEnd === element.value.length,
      value: element.value,
    }));
    const first = await focused();
    check('  a tap on the ج/ص opens Search with its box focused', first.focused, JSON.stringify(first));

    if (profile.short === 'portrait') {
      // In portrait Search is a drawer over the header as well (step 3d), so
      // the ج/ص cannot be tapped again while it is open; the shaded text
      // beside the drawer closes it.
      await page.getByRole('button', { name: 'Close search', exact: true }).tap();
      await settle(page, 300);
      const closed = (await box.count()) === 0;
      check('  in portrait, a tap on the shaded text beside the drawer closes Search', closed, `Search closed ${closed}`);
      return;
    }
    // Typed, then the focus taken away; a second tap must give it back
    // without closing Search, the number selected to be typed over.
    await box.fill(arabicDigits(120));
    await box.evaluate((element) => element.blur());
    await chip.tap();
    await settle(page, 300);
    const again = await focused();
    const open = (await box.count()) === 1;
    check(
      '  with Search open, a second tap keeps it open and focuses the box, what was typed selected',
      open && again.focused && again.selected && again.value === arabicDigits(120),
      JSON.stringify({ open, ...again }),
    );
  });

  await scenario(browser, base, profile, 'Search: a page number offers its Go row first, and the row lands', async (page) => {
    const row = `Go to ج١ ص${arabicDigits(12)}`;
    for (const typed of [arabicDigits(12), extendedDigits(12), '12']) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await settle(page, 400);
      const box = await openSearch(page);
      await box.fill(typed);
      const rows = await searchRows(page);
      const pageRows = rows.filter(isPageRow);
      const textRows = rows.filter((entry) => !isPageRow(entry));
      // This book writes its numbers in Western digits ("الفقرة 12"), so only
      // "12" also finds text; the two-part book below has Arabic-Indic ones.
      check(
        `  "${typed}": one Go row, ${row}, first, the text results under it`,
        pageRows.length === 1 && rows[0]?.text === row && !rows[0].disabled &&
          (typed !== '12' || textRows.length > 0) && rows.slice(1).every((entry) => !isPageRow(entry)),
        `${rows.length} rows: ${rows.slice(0, 3).map((entry) => entry.text.slice(0, 30)).join(' | ')}`,
      );
      await countJumpWrites(page);
      await page.getByRole('button', { name: row, exact: true }).click();
      await settle(page, 900);
      const closed = (await page.getByPlaceholder(SEARCH_PLACEHOLDER).count()) === 0;
      const spot = await placement(page, firstBlockOfPage(12));
      const edges = await contiguity(page);
      const writes = await jumpWrites(page);
      check(
        `  pressing it closes Search and puts ص 12's first block just below the header, the blocks edge to edge, on its first aim`,
        closed && landedBelowHeader(spot) && edges.worst <= 1.5 && writes <= PAGE_JUMP_MAX_WRITES,
        `Search closed ${closed}, ${JSON.stringify(spot)}, ${JSON.stringify(edges)}, ${writes} jump writes`,
      );
    }

    // Enter takes the first row, from deeper in the book.
    await page.evaluate(() => window.scrollTo(0, 0));
    await settle(page, 400);
    const box = await openSearch(page);
    await box.fill(arabicDigits(120));
    await page.getByRole('button', { name: `Go to ج١ ص${arabicDigits(120)}`, exact: true }).waitFor({ timeout: 5000 });
    await countJumpWrites(page);
    await box.press('Enter');
    await settle(page, 900);
    const closed = (await page.getByPlaceholder(SEARCH_PLACEHOLDER).count()) === 0;
    const spot = await placement(page, firstBlockOfPage(120));
    const edges = await contiguity(page);
    const writes = await jumpWrites(page);
    check(
      '  Enter on "١٢٠" does the same: Search closed, ص 120\'s first block just below the header, edge to edge, in at most two aims',
      closed && landedBelowHeader(spot) && edges.worst <= 1.5 && writes <= PAGE_JUMP_DEEP_MAX_WRITES,
      `Search closed ${closed}, ${JSON.stringify(spot)}, ${JSON.stringify(edges)}, ${writes} jump writes`,
    );
    const indicator = await page.locator('header').innerText();
    check('  and the ج/ص indicator follows', indicator.includes(`ص${arabicDigits(120)}`), indicator.match(/ج[^\s]*\s?ص[^\s]*/)?.[0] ?? indicator.slice(0, 60));
  });

  await scenario(browser, base, profile, 'Search: a page the book does not have says so', async (page) => {
    const missing = 9999;
    const box = await openSearch(page);
    await box.fill(arabicDigits(missing));
    const rows = await searchRows(page);
    const want = `No page ${arabicDigits(missing)} in this book`;
    check(
      `  "${arabicDigits(missing)}": one disabled row, "${want}", and no Go row`,
      rows[0]?.text === want && rows[0].disabled && !rows.some((entry) => entry.text.startsWith('Go to ')),
      rows.map((entry) => `${entry.text}${entry.disabled ? ' (disabled)' : ''}`).slice(0, 3).join(' | '),
    );
    const before = await page.evaluate(() => Math.round(window.scrollY));
    await box.press('Enter');
    await settle(page, 600);
    const after = await page.evaluate(() => Math.round(window.scrollY));
    const open = (await page.getByPlaceholder(SEARCH_PLACEHOLDER).count()) === 1;
    check('  Enter then does nothing: the page stays put and Search stays open', before === after && open, `scrollY ${before} → ${after}, open ${open}`);
  });

  await scenario(browser, base, profile, 'Search: a two-part book offers each part\'s page, the reader\'s part first', async (page) => {
    await seedPartsBook(page);
    const first = `Go to ج١ ص${arabicDigits(12)}`;
    const second = `Go to ج٢ ص${arabicDigits(12)}`;

    let box = await openSearch(page);
    await box.fill(`ص${arabicDigits(12)}`);
    let rows = await searchRows(page);
    check(
      `  "ص١٢" in part 1: two rows, ${first} then ${second}`,
      rows[0]?.text === first && rows[1]?.text === second && rows.filter(isPageRow).length === 2,
      rows.slice(0, 3).map((entry) => entry.text.slice(0, 30)).join(' | '),
    );

    await box.fill(arabicDigits(12));
    rows = await searchRows(page);
    check(
      '  "١٢": the same two rows, and the text results under them (the book prints ١٢)',
      rows[0]?.text === first && rows[1]?.text === second && rows.length > 2 && rows.slice(2).every((entry) => !isPageRow(entry)),
      `${rows.length} rows: ${rows.slice(0, 3).map((entry) => entry.text.slice(0, 30)).join(' | ')}`,
    );

    await page.getByRole('button', { name: second, exact: true }).click();
    await settle(page, 900);
    const spot = await placementOf(page, partsBlockId(PARTS_PAGES + 12, 0));
    check(
      `  ${second} lands part 2's page 12 just below the header`,
      (await page.getByPlaceholder(SEARCH_PLACEHOLDER).count()) === 0 && landedBelowHeader(spot),
      JSON.stringify(spot),
    );

    // The reader is taken to the end of the book (part 2) with Search already
    // open: opening a search column beside the text narrows it, and before
    // step 3d that reflow alone could carry the reader back into part 1.
    // The page's height is still being measured in the narrowed column, so
    // its end moves as it is reached: scrolled to the end again until the
    // header names part 2 (a few tries at most).
    box = await openSearch(page);
    const part = async () => (await page.locator('header').innerText()).match(/ج[^\s]*\s?ص[^\s]*/)?.[0] ?? '(no ج/ص)';
    for (let attempt = 0; attempt < 6 && !(await part()).startsWith('ج٢'); attempt++) {
      await page.evaluate(() => window.scrollTo(0, document.scrollingElement.scrollHeight));
      await settle(page, 600);
    }
    await box.fill(`ص${arabicDigits(12)}`);
    rows = await searchRows(page);
    const indicator = await part();
    check(
      `  "ص١٢" again, the reader now in part 2: ${second} first`,
      indicator.startsWith('ج٢') && rows[0]?.text === second && rows[1]?.text === first,
      `${rows.slice(0, 2).map((entry) => entry.text).join(' | ')}; the header says ${indicator}`,
    );

    for (const typed of [`ج${arabicDigits(2)} ص${arabicDigits(12)}`, `ص${arabicDigits(12)} ج${arabicDigits(2)}`, `${arabicDigits(2)}/${arabicDigits(12)}`]) {
      await box.fill(typed);
      rows = await searchRows(page);
      check(
        `  "${typed}": one row, ${second}`,
        rows.filter(isPageRow).length === 1 && rows[0]?.text === second,
        rows.slice(0, 2).map((entry) => entry.text.slice(0, 30)).join(' | '),
      );
    }
  });
}

/**
 * One scenario in a fresh context: the app booted, the book and the controls
 * rows seeded, the book opened at its top. A scenario that throws is one
 * failure, named, and the run goes on to the next.
 */
async function scenario(browser, base, profile, title, run, seedBook = seed) {
  // VERIFY_ONLY=<text> runs just the scenarios whose title contains it (and
  // skips the two profile runs above): for trying one scenario against a
  // build while working on it. Without it, everything runs. A filter is named
  // in the result line, and one that runs no check fails the run, so a value
  // left in a shell cannot pass the gate with nothing checked.
  if (ONLY && !title.includes(ONLY)) return;
  const label = `${profile.short}: ${title}`;
  console.log(`  -- ${title}`);
  step(`${label}: opening a context`);
  const context = await within(60_000, `${label}: opening a context`, browser.newContext(profile.options));
  try {
    const page = await context.newPage();
    page.on('pageerror', (error) => console.log(`  pageerror: ${error.message}`));
    step(`${label}: loading the app`);
    await page.goto(base);
    await within(30_000, `${label}: marking onboarding done`, page.evaluate(() => {
      localStorage.setItem('shamela-reader.onboarded', '1');
      localStorage.setItem('shamela-reader.catalogOffered', '1');
    }));
    await page.waitForFunction(() => document.body.innerText.length > 0);
    // The app must have created its stores before the seed opens the database
    // without a version. In Chromium it always had by the time the page shows
    // text; in WebKit it had not ("One of the specified object stores was not
    // found"), so wait for it, as verify-library.mjs does. Opened only once it
    // exists, so this never creates an empty database of its own.
    await page.waitForFunction(async () => {
      if (!(await indexedDB.databases()).some((db) => db.name === 'shamela-reader')) return false;
      return new Promise((resolve) => {
        const request = indexedDB.open('shamela-reader');
        request.onsuccess = () => {
          const ready = request.result.objectStoreNames.contains('books');
          request.result.close();
          resolve(ready);
        };
        request.onerror = () => resolve(false);
      });
    });
    step(`${label}: seeding`);
    await seedBook(page);
    await seedControls(page);
    step(`${label}: opening the book`);
    await page.goto(`${base}#/read/${encodeURIComponent(BOOK)}`);
    await page.reload();
    await page.locator(`[data-block-id="${blockId(0)}"]`).waitFor();
    await settle(page);
    step(label);
    await run(page, context);
  } catch (error) {
    check(`${title}: the scenario ran to its end`, false, String(error?.message ?? error).split('\n')[0]);
  } finally {
    step(`${label}: closing the context`);
    await within(60_000, `${label}: closing the context`, context.close());
  }
}

/** The book's saved reading position (its block's order), or null. */
async function savedPosition(page, book = BOOK) {
  return (await savedRow(page, book))?.blockOrder ?? null;
}

/** The whole row, which also says when it was saved. */
async function savedRow(page, book) {
  return within(30_000, 'reading the saved position', page.evaluate(async (book) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('shamela-reader');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const request = db.transaction('positions').objectStore('positions').get(book);
        request.onsuccess = () => resolve(request.result ?? null);
        request.onerror = () => reject(request.error);
      });
    } finally {
      db.close();
    }
  }, book));
}

const REOPENED = 'a book reopened at its saved place keeps it';
/** Places in the contents book where the paragraph above the saved one shrinks from its estimate. */
const REOPENED_PLACES = [40, 183, 300, 427, 555, 702, 848, 963, 1111, 1290, 1444, 1601];

/**
 * A book opened again and again and not touched (FOUND_ISSUES 262): the saved
 * place stays the paragraph it was, whether the page is reloaded or the book
 * is opened from the Library. Before the fix the paragraph above was saved
 * at some of the places, not the same ones each run, so many are tried. Then a finger's
 * swipe, which must still save where it ends.
 */
async function reopenedKeepsPlace(page, base, context) {
  const { rows } = contentsBook();
  await putRows(page, 'seeding the long contents', rows);
  const hash = `#/read/${encodeURIComponent(CONTENTS_BOOK)}`;
  const place = (order) => putRows(page, 'seeding the saved place', {
    positions: [{ bookId: CONTENTS_BOOK, blockOrder: order, updatedAt: 1 }],
  });
  const inLibrary = page.getByText(rows.books[0].title).first();
  /** Open the book and wait past the save: the place saved by this opening (null if it saved none), and the one on screen. */
  const open = async (from, order) => {
    const before = await savedRow(page, CONTENTS_BOOK);
    await page.goto(`${base}#/`);
    // A fresh page, as when the app is started: with the reader's code already
    // run once, the Library's openings did not show the fault.
    await page.reload();
    await inLibrary.waitFor({ timeout: 10_000 });
    if (from === 'the Library') await inLibrary.tap();
    else {
      await page.goto(`${base}${hash}`);
      await page.reload();
    }
    await page.locator(`[data-index="${order}"]`).waitFor({ timeout: 10_000 });
    await page.waitForTimeout(PAST_SAVE_MS);
    // Then on until the place is saved: each time the paragraphs above are
    // measured the 900 ms starts again, and on a busy computer the save came
    // after the look, or over the next place seeded. A slow page also saves the
    // paragraph above for a second or two (FOUND_ISSUES 263), so what counts is
    // the place it comes to; one that stays wrong is wrong at the limit too.
    let after = await savedRow(page, CONTENTS_BOOK);
    const limit = Date.now() + SAVE_LIMIT_MS;
    while ((after.updatedAt <= before.updatedAt || after.blockOrder !== order) && Date.now() < limit) {
      await page.waitForTimeout(100);
      after = await savedRow(page, CONTENTS_BOOK);
    }
    return {
      saved: after.updatedAt > before.updatedAt ? after.blockOrder : null,
      top: (await readingPlace(page))?.index ?? null,
    };
  };

  for (const from of ['a reload', 'the Library']) {
    const moved = [];
    for (const order of REOPENED_PLACES) {
      await place(order);
      const { saved, top } = await open(from, order);
      if (saved !== order || top !== order) moved.push({ order, saved, top });
    }
    check(
      `opened once from ${from} at each of ${REOPENED_PLACES.length} places: the saved place is the same`,
      moved.length === 0,
      `moved: ${JSON.stringify(moved)}`,
    );
  }

  await place(848);
  const sequence = [];
  for (let i = 0; i < 6; i++) sequence.push((await open('a reload', 848)).saved);
  check('  and reopened six times in a row', sequence.every((saved) => saved === 848), `848 → ${sequence.join(', ')}`);

  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 520 }] });
  for (let y = 490; y >= 160; y -= 30) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200, y }] });
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(PAST_SAVE_MS);
  const swiped = { saved: await savedPosition(page, CONTENTS_BOOK), top: (await readingPlace(page))?.index ?? null };
  check('  a swipe then saves the paragraph it ends at', swiped.top > 848 && swiped.saved === swiped.top, JSON.stringify(swiped));
}

const CONTENTS = 'the contents drawer opens at the current heading, and the page behind it stays';

/**
 * The contents drawer in a book of 1,050 headings, three deep
 * (docs/plans/matn-sharh.md, PR 2): opened at the book's first heading, at one
 * among hundreds of its own depth, at one two branches down, and at the last,
 * it shows that heading, in the middle of the list wherever the list can
 * scroll that far. Opening it, opening a branch, scrolling the list past its
 * end and closing it leave the page where it was.
 */
async function contentsDrawer(page, base) {
  const { rows, places } = contentsBook();
  await putRows(page, 'seeding the long contents', rows);
  const list = page.locator('[role="dialog"][aria-label="Table of contents"] nav');
  const scrollY = () => page.evaluate(() => window.scrollY);
  const heading = (title) => places.find((place) => place.titles[place.titles.length - 1].startsWith(title));
  const last = places[places.length - 1];

  for (const [what, place] of [
    ['the first heading', places[0]],
    ['a heading among hundreds of its depth', heading('الباب 155')],
    ['a heading two branches down', heading('المسألة 2 من الفصل 3 من الباب 150')],
    ['the last heading', last],
  ]) {
    await page.goto(`${base}#/read/${encodeURIComponent(CONTENTS_BOOK)}/${encodeURIComponent(place.blockId)}`);
    await page.reload();
    await page.locator(`[data-block-id="${place.blockId}"]`).waitFor({ timeout: 10_000 });
    await settle(page, 900);
    const before = await scrollY();
    await page.getByRole('button', { name: 'Contents', exact: true }).tap();
    await list.waitFor();
    await settle(page, 200);
    const title = place.titles[place.titles.length - 1];
    /** The heading marked as current, and where its row is in the list. */
    const current = () => list.evaluate((nav) => {
      const button = nav.querySelector('button.text-accent');
      if (!button) return null;
      const row = button.parentElement.getBoundingClientRect();
      const box = nav.getBoundingClientRect();
      return {
        title: button.textContent,
        inView: row.top >= box.top && row.bottom <= box.bottom,
        offMiddle: Math.round((row.top + row.bottom) / 2 - (box.top + box.bottom) / 2),
        scrollTop: Math.round(nav.scrollTop),
        end: nav.scrollHeight - nav.clientHeight,
      };
    });
    const shown = await current();
    // At the end of the book the last screen can hold more than one heading's
    // text, and the current one is the first of them.
    const right = shown !== null && (place === last ? shown.title.endsWith('من الباب 300') : shown.title === title);
    const atAnEdge = shown !== null && (shown.scrollTop <= 1 || shown.scrollTop >= shown.end - 1);
    check(
      `opened at ${what}: it is in view${place === places[0] || place === last ? '' : ', in the middle of the list'}`,
      right && shown.inView &&
        (place === places[0] || place === last ? atAnEdge : Math.abs(shown.offMiddle) <= 2),
      JSON.stringify(shown),
    );
    const opened = await scrollY();
    check('  and the page behind has not moved', opened === before, `${before} → ${opened}`);

    if (place === last) {
      // A scroll at the list's edge has nowhere to go
      // but the page behind, unless the list keeps it. Tried at the list's
      // top and upwards: the page is at its own end, so only up would show.
      const box = await list.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await list.evaluate((nav) => { nav.scrollTop = 0; });
      await page.mouse.wheel(0, -1500);
      await settle(page, 400);
      const pushed = await scrollY();
      check('  the list scrolled past its edge leaves the page where it was', pushed === before, `${before} → ${pushed}`);
    } else if (place.titles.length > 1) {
      // Opening another branch must not bring the list back to the heading.
      await list.evaluate((nav) => { nav.scrollTop -= 300; });
      await list.getByRole('button', { name: 'Expand' }).first().evaluate((button) => button.click());
      await settle(page, 200);
      const open = await list.getByRole('button', { name: 'Collapse' }).count();
      const after = await current();
      check(
        '  scrolled by hand and a branch opened: the list is not pulled back to the heading',
        open === 3 && after !== null && Math.abs(after.offMiddle) >= 200,
        JSON.stringify({ open, ...after }),
      );
    }
    await page.getByRole('button', { name: 'Close', exact: true }).tap();
    await settle(page, 200);
    const closed = await scrollY();
    check('  nor once it is closed', closed === before, `${before} → ${closed}`);
  }
}

const LINKED = 'a link opens the book at a block, and saves no place until the reader scrolls';
/** The place saved before any link is followed, and the blocks linked to. */
const LINK_SAVED = 300;
const LINK_FIRST = 703;
const LINK_SECOND = 902;
/** Past the 900 ms the reader waits before it saves a position. */
const PAST_SAVE_MS = 1500;
/** How long a reopened book's place is given to be saved, and to be the right one. */
const SAVE_LIMIT_MS = 10_000;

/**
 * A link to a block (docs/plans/matn-sharh.md, PR 1): on a fresh load and with
 * the book already open, its first line lands under the header and it flashes;
 * looking, tapping the text and turning the screen save nothing; the reader's
 * own scroll, or a jump asked for, saves the new place and takes the block out
 * of the address, so a reload stays there. No step adds a history entry.
 */
async function linkedBlock(page, profile) {
  const bookHash = `#/read/${encodeURIComponent(BOOK)}`;
  const linkTo = (id) => `${bookHash}/${encodeURIComponent(id)}`;
  const replaceHash = (hash) => page.evaluate((to) => window.location.replace(to), hash);
  const address = () => page.evaluate(() => ({ hash: window.location.hash, entries: window.history.length }));
  /** The linked paragraph is the first below the header, its top line clear of it. */
  const landed = async (index) => {
    const at = await placement(page, index);
    const top = await topBlock(page);
    return { ok: at !== null && top === index && at.top >= at.headerBottom && at.top - at.headerBottom <= 40, top, at };
  };

  await putRows(page, 'seeding the saved place', { positions: [{ bookId: BOOK, blockOrder: LINK_SAVED, updatedAt: 1 }] });
  await replaceHash(linkTo(blockId(LINK_FIRST)));
  await page.reload();
  await page.locator(`[data-block-id="${blockId(LINK_FIRST)}"]`).waitFor({ timeout: 10_000 });
  const flash = await page.waitForFunction(
    (id) => document.querySelector(`[data-block-id="${id}"]`)?.classList.contains('bg-flash/70'),
    blockId(LINK_FIRST), { timeout: 1500 },
  ).then(() => true, () => false);
  await settle(page, 900);
  const first = await landed(LINK_FIRST);
  check(`a link opens the book at block ${LINK_FIRST}, its first line under the header, and flashes it`, first.ok && flash, JSON.stringify({ ...first, flash }));

  await page.waitForTimeout(PAST_SAVE_MS);
  const looked = await savedPosition(page);
  await page.locator(`[data-block-id="${blockId(LINK_FIRST)}"]`).tap({ position: { x: 60, y: 12 } });
  await page.waitForTimeout(PAST_SAVE_MS);
  const tapped = await savedPosition(page);
  check('  looking, and tapping the text, leave the saved place as it was', looked === LINK_SAVED && tapped === LINK_SAVED, `saved ${LINK_SAVED}, after looking ${looked}, after a tap ${tapped}`);

  const before = await address();
  await replaceHash(linkTo(blockId(LINK_SECOND)));
  await settle(page, 900);
  const second = await landed(LINK_SECOND);
  const after = await address();
  await page.waitForTimeout(PAST_SAVE_MS);
  const moved = await savedPosition(page);
  check(
    `  a link to block ${LINK_SECOND} of the open book moves there, adds no history entry and saves nothing`,
    second.ok && after.entries === before.entries && moved === LINK_SAVED,
    JSON.stringify({ ...second, entries: [before.entries, after.entries], saved: moved }),
  );

  const { width, height } = profile.options.viewport;
  // Each right after a touch, as when a thumb rests on the text: the page is
  // moved by the new width, not by the reader.
  const tapLinked = () => page.locator(`[data-block-id="${blockId(LINK_SECOND)}"]`).tap({ position: { x: 60, y: 12 } });
  await tapLinked();
  await page.waitForTimeout(400); // past the double-tap, so the next tap is a tap of its own
  if (profile.short === 'landscape') {
    await page.getByRole('button', { name: 'Hide cards' }).click();
    await settle(page, 900);
    await page.getByRole('button', { name: 'Show cards' }).first().click();
    await page.waitForTimeout(PAST_SAVE_MS);
    const toggled = await savedPosition(page);
    const toggledTop = await topBlock(page);
    check('  hiding and showing the cards keeps the block and saves nothing', toggled === LINK_SAVED && toggledTop === LINK_SECOND, `top block ${toggledTop}, saved ${toggled}`);
    await tapLinked();
  }
  await page.setViewportSize({ width: height, height: width });
  await settle(page, 900);
  await page.setViewportSize({ width, height });
  await page.waitForTimeout(PAST_SAVE_MS);
  const turned = await savedPosition(page);
  const turnedTop = await topBlock(page);
  check('  turning the screen just after a touch, and back, keeps the block and saves nothing', turned === LINK_SAVED && turnedTop === LINK_SECOND, `top block ${turnedTop}, saved ${turned}`);

  await page.mouse.move(width / 3, height / 2);
  for (let i = 0; i < 6; i++) {
    await page.mouse.wheel(0, 250);
    await page.waitForTimeout(60);
  }
  await page.waitForTimeout(PAST_SAVE_MS);
  const scrolledTop = await topBlock(page);
  const scrolled = await savedPosition(page);
  const own = await address();
  check(
    "  the reader's own scroll saves the new place and takes the block out of the address",
    scrolledTop > LINK_SECOND && scrolled === scrolledTop && own.hash === bookHash && own.entries === after.entries,
    JSON.stringify({ top: scrolledTop, saved: scrolled, ...own, entriesBefore: after.entries }),
  );
  await page.reload();
  await page.locator('header').waitFor();
  await page.waitForFunction(() => window.scrollY > 1000, null, { timeout: 10_000 }).catch(() => {});
  await settle(page, 900);
  const reloaded = await topBlock(page);
  check('  and a reload opens there, not at the link', Math.abs(reloaded - scrolledTop) <= 1, `top block ${reloaded}, left at ${scrolledTop}`);

  await replaceHash(linkTo(blockId(LINK_FIRST)));
  await settle(page, 1200);
  await jumpToPrinted(page, 20);
  await page.waitForTimeout(PAST_SAVE_MS);
  const jumped = await savedPosition(page);
  const jumpedHash = (await address()).hash;
  check('  a jump to a page from a linked block saves that page', jumped === firstBlockOfPage(20) && jumpedHash === bookHash, `saved ${jumped}, address ${jumpedHash}`);

  await replaceHash(linkTo(`${BOOK}:p9999:0`));
  await page.reload();
  await page.locator('header').waitFor();
  await page.waitForFunction(() => window.scrollY > 1000, null, { timeout: 10_000 }).catch(() => {});
  await settle(page, 900);
  const missing = await topBlock(page);
  check('  a link to a block the book does not have opens it at its saved place', Math.abs(missing - firstBlockOfPage(20)) <= 1, `top block ${missing}, saved ${jumped}`);
}

/** The header's ↑ ↓ between read marks: the counter, then each jump centres its mark. */
async function readMarkJumps(page) {
  const counter = (await page.getByTitle('Passages marked to read').innerText()).trim();
  check('the read-mark counter says 3', counter === '3', `counter "${counter}"`);
  const next = page.getByTitle('Next passage marked to read');
  const previous = page.getByTitle('Previous passage marked to read');

  // From the top of the book, ↓ goes to the first mark.
  await next.click();
  await settle(page, 900);
  const first = await atMiddle(page, READ_MARKS[0]);
  check(`↓ from the top brings the first read mark (block ${READ_MARKS[0]}) to the middle`, first.ok, JSON.stringify(first));

  // From past the last mark, ↑ twice goes to the last and then the middle one.
  await jumpToPrinted(page, PAST_READ_MARKS);
  await previous.click();
  await settle(page, 900);
  const last = await atMiddle(page, READ_MARKS[2]);
  check(`↑ from past the marks brings the last (block ${READ_MARKS[2]}) to the middle`, last.ok, JSON.stringify(last));
  await previous.click();
  await settle(page, 900);
  const middle = await atMiddle(page, READ_MARKS[1]);
  check(`  and ↑ again the one before it (block ${READ_MARKS[1]})`, middle.ok, JSON.stringify(middle));

  // ↓ from a mark that ↑ centred: reported. Until FOUND_ISSUES 39 was fixed
  // ReadMarkNav found "next" from the block at the top of the screen, and a
  // centred mark is below it, so this landed on the same mark again (450);
  // it now goes on to 500. `readMarkSequence` judges ↓ in turn from the top.
  await next.click();
  await settle(page, 900);
  const landed = (await atMiddle(page, READ_MARKS[2])).block ?? null;
  console.log(`  report: ${JSON.stringify({ readMarkDown: { from: READ_MARKS[1], next: READ_MARKS[2], atMiddle: landed } })}`);
}

/** Read marks too near either end of the book to be centred (FOUND_ISSUES 52). */
const EDGE_READ_MARKS = [1, BLOCKS - 1];

/**
 * A read mark that cannot be centred counts as reached once it is wholly on
 * screen (FOUND_ISSUES 52, the owner's decision of 2026-11-26). Two more
 * marks are seeded, one near the top of the book and one near its end. At the
 * top, block 1's mark is on screen, so ↓ goes past it to the first of the
 * others; ↑ from there jumps to block 1 (centred as far as the top of the
 * page allows) and is then off. Past the middle marks, ↓ jumps to the mark
 * near the end (clamped at the bottom in portrait; whether the page reached
 * its bottom is reported) and is then off. On the old code
 * ↓ at the top offered block 1 and did not move, and after each clamped jump
 * the arrow still offered the same mark.
 */
async function readMarkEdges(page) {
  const read = (index) => ({
    id: `mark-read-${index}`, bookId: BOOK, startBlockId: blockId(index), startOffset: 0,
    endBlockId: blockId(index), endOffset: textOf(index).length, kind: 'read', scope: 'block',
    note: null, createdAt: 1 + index, collapsed: false,
  });
  await putRows(page, 'seeding the edge read marks', { marks: EDGE_READ_MARKS.map(read) });
  await page.reload();
  await page.locator(`[data-block-id="${blockId(0)}"]`).waitFor();
  await settle(page);
  const next = page.getByTitle('Next passage marked to read');
  const previous = page.getByTitle('Previous passage marked to read');
  const scrollY = () => page.evaluate(() => Math.round(window.scrollY));
  const whollyShown = (index) => page.evaluate((id) => {
    const rect = document.querySelector(`[data-block-id="${id}"]`)?.getBoundingClientRect();
    const headerBottom = document.querySelector('header').getBoundingClientRect().bottom;
    return rect ? rect.top >= headerBottom - 1 && rect.bottom <= window.innerHeight + 1 : false;
  }, blockId(index));

  const atTop = { scrollY: await scrollY(), previousOff: await previous.isDisabled() };
  await next.click();
  await settle(page, 900);
  const first = await atMiddle(page, READ_MARKS[0]);
  check(
    `at the top, ↓ goes past the read mark on screen (block ${EDGE_READ_MARKS[0]}) to block ${READ_MARKS[0]}`,
    atTop.scrollY === 0 && atTop.previousOff && first.ok,
    `at the top: scrollY ${atTop.scrollY}, ↑ off ${atTop.previousOff}; after ↓: ${JSON.stringify(first)}`,
  );
  await previous.click();
  await settle(page, 900);
  const back = { shown: await whollyShown(EDGE_READ_MARKS[0]), scrollY: await scrollY(), previousOff: await previous.isDisabled(), nextOn: !(await next.isDisabled()) };
  check(
    `  ↑ from there brings block ${EDGE_READ_MARKS[0]} wholly on screen near the top, and is then off`,
    back.shown && back.scrollY < 200 && back.previousOff && back.nextOn,
    JSON.stringify(back),
  );

  // Past the middle marks, ↓ goes to the one near the end.
  await jumpToPrinted(page, PAST_READ_MARKS);
  const pastOn = !(await next.isDisabled());
  if (pastOn) await next.click();
  await settle(page, 900);
  const end = {
    shown: await whollyShown(EDGE_READ_MARKS[1]),
    atBottom: await page.evaluate(() => Math.round(window.scrollY + window.innerHeight) >= document.documentElement.scrollHeight - 2),
    nextOff: await next.isDisabled(),
    previousOn: !(await previous.isDisabled()),
  };
  check(
    `near the end, ↓ jumps to the last mark (block ${EDGE_READ_MARKS[1]}), wholly shown, and is then off`,
    pastOn && end.shown && end.nextOff && end.previousOn,
    `↓ on past the middle marks ${pastOn}; after: ${JSON.stringify(end)}`,
  );
}

/**
 * A read mark under the portrait cards sheet is not on screen (FOUND_ISSUES
 * 52): with the sheet open, the first read mark is put wholly inside the
 * window but under the sheet, below the middle block, and ↓ must bring it to
 * the middle. Counted as on screen, as the first version of 52's fix did by
 * measuring to the bottom of the window, ↓ went past it to the next mark.
 */
async function readMarkUnderSheet(page) {
  await page.getByRole('button', { name: /^▲ Cards/ }).tap();
  await settle(page, 400);
  const sheetTop = await page.evaluate(() => Math.round(document.querySelector('div.sticky.bottom-0').getBoundingClientRect().top));
  await jumpToPrinted(page, pageOf(READ_MARKS[0]));
  // The mark's block under the sheet, wholly inside the window and below the
  // middle of the area under the header (where ↓ counts from): its top 80 px
  // below that middle.
  await page.evaluate(({ id }) => {
    const middle = (document.querySelector('header').getBoundingClientRect().bottom + window.innerHeight) / 2;
    const rect = document.querySelector(`[data-block-id="${id}"]`).getBoundingClientRect();
    window.scrollBy(0, rect.top - (middle + 80));
  }, { id: blockId(READ_MARKS[0]) });
  await settle(page, 500);
  const under = await page.evaluate(({ id, sheetTop }) => {
    const rect = document.querySelector(`[data-block-id="${id}"]`).getBoundingClientRect();
    return { top: Math.round(rect.top), bottom: Math.round(rect.bottom), sheetTop, viewport: window.innerHeight };
  }, { id: blockId(READ_MARKS[0]), sheetTop });
  await page.getByTitle('Next passage marked to read').click();
  await settle(page, 900);
  const landed = await atMiddle(page, READ_MARKS[0]);
  check(
    `with the cards sheet open, ↓ goes to a read mark under the sheet (block ${READ_MARKS[0]})`,
    under.top > under.sheetTop && under.bottom <= under.viewport && under.top > landed.middle && landed.ok,
    `under the sheet before: ${JSON.stringify(under)}; after ↓: ${JSON.stringify(landed)}`,
  );
}

/**
 * Double-tap a word: the dictionary sheet opens and the selection is gone.
 * With `exact`, also that it opened on the tapped word: its root ع م ل, the
 * dictionary's one entry, matched directly, not by the full-text fallback.
 * Reading mode asks this, since there the word comes from the tap's position
 * (`wordAtPoint`), not from a native selection (the step 4 review).
 */
async function doubleTap(page, { exact = false } = {}) {
  const point = await page.evaluate(({ id, word }) => {
    const element = document.querySelector(`[data-block-id="${id}"]`);
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const at = walker.currentNode.textContent.indexOf(word);
      if (at === -1) continue;
      const range = document.createRange();
      range.setStart(walker.currentNode, at);
      range.setEnd(walker.currentNode, at + word.length);
      const rect = range.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }
    return null;
  }, { id: blockId(DOUBLE_TAP_BLOCK), word: DOUBLE_TAP_WORD });
  if (!point) throw new Error(`"${DOUBLE_TAP_WORD}" is not on screen in block ${DOUBLE_TAP_BLOCK}`);
  await page.mouse.dblclick(point.x, point.y);
  const sheet = page.locator('[role="dialog"]', { hasText: 'Dictionary' });
  const opened = await sheet.waitFor({ timeout: 5000 }).then(() => true, () => false);
  const heading = opened ? (await sheet.locator('[lang="ar"]').first().innerText()).trim() : null;
  check('double-tap on a word opens the dictionary sheet', opened, `heading ${JSON.stringify(heading)}`);
  if (exact) {
    const viaFullText = opened && (await sheet.getByText('No root matched directly').count()) > 0;
    check('  on the tapped word: its root, matched directly', heading === 'ع م ل' && !viaFullText, `heading ${JSON.stringify(heading)}, full-text ${viaFullText}`);
  }
  await settle(page, 300);
  const selection = await page.evaluate(() => ({
    collapsed: window.getSelection()?.isCollapsed ?? true,
    rail: document.querySelector('[role="toolbar"]') !== null,
  }));
  check('  and leaves no selection behind (no rail)', selection.collapsed && !selection.rail, JSON.stringify(selection));
}

/**
 * Reading mode's gestures (docs/plans/lecture-mode.md, step 4): the header's
 * switch is remembered for this book across a reload; the margin is not a
 * control; the text can be selected as in Study, and the quick translation
 * cannot (selection step P5, which reversed lecture-mode's D6); double-tap
 * still opens the dictionary on the word tapped; and Study brings the margin
 * back and forgets the entry.
 */
async function readingGestures(page) {
  const key = `shamela-reader.reading-mode.${BOOK}`;
  const readingButton = page.getByRole('button', { name: 'Reading', exact: true });
  const studyButton = page.getByRole('button', { name: 'Study', exact: true });
  const marginTargets = () => page.locator('[aria-label="Tap to mark this passage skip"]').count();
  const studyMargins = await marginTargets();
  // The mechanism itself, the computed user-select. Until selection step P5
  // it pinned none on the paragraphs in Reading mode, and a drag and a
  // triple-click that selected nothing; since P5 a long press selects there
  // as in Study (the owner's item 7), so the paragraphs must stay text, and
  // only the quick translation under one is none. There is no key in this
  // scenario, so no quick translation opens: a stand-in, under the same
  // class as the reading column, measures the rule that applies to one. The
  // selection itself, the rail and the tap rule in Reading mode are check S's
  // (readingLongPress), which can set a selection as a long press leaves it.
  const userSelect = () =>
    page.evaluate((id) => getComputedStyle(document.querySelector(`[data-block-id="${id}"]`)).userSelect, blockId(0));
  const quickSelect = () =>
    page.evaluate(() => {
      const column = document.createElement('div');
      column.className = 'reader-reading-mode';
      const quick = document.createElement('div');
      quick.setAttribute('data-quick-translation', 'stand-in');
      quick.textContent = 'stand-in';
      column.append(quick);
      document.body.append(column);
      const value = getComputedStyle(quick).userSelect;
      column.remove();
      return value;
    });
  const studySelect = await userSelect();
  await readingButton.tap();
  const readingSelect = await userSelect();
  const readingQuickSelect = await quickSelect();
  const stored = await page.evaluate((name) => localStorage.getItem(name), key);
  check(
    'Reading mode: the switch is on and remembered for this book, and the margin is no longer a control',
    (await readingButton.getAttribute('aria-pressed')) === 'true' && stored === 'reading' && studyMargins > 0 && (await marginTargets()) === 0,
    `stored ${JSON.stringify(stored)}, margin targets ${studyMargins} → ${await marginTargets()}`,
  );

  check(
    '  the text can be selected as in Study (user-select text → text), and a quick translation cannot (none)',
    studySelect === 'text' && readingSelect === 'text' && readingQuickSelect === 'none',
    `paragraph ${studySelect} → ${readingSelect}, quick translation ${readingQuickSelect}`,
  );

  await doubleTap(page, { exact: true });
  await page.keyboard.press('Escape');
  // The double-tap's two clicks must not also open (and close) the
  // paragraph's quick translation: with no key here, opening it would put up
  // the "translates on Gemini" notice (readingTap.ts).
  await settle(page, 500);
  const opened = await page.evaluate(() => ({
    inline: document.querySelectorAll('[data-quick-translation]').length,
    notice: document.body.innerText.includes('Reading mode translates on Gemini'),
  }));
  check('  and the double-tap neither opened the paragraph nor asked for a translation', opened.inline === 0 && !opened.notice, JSON.stringify(opened));

  await page.reload();
  await page.locator(`[data-block-id="${blockId(0)}"]`).waitFor();
  await settle(page);
  check(
    '  after a reload the book is still in Reading mode',
    (await page.getByRole('button', { name: 'Reading', exact: true }).getAttribute('aria-pressed')) === 'true' && (await marginTargets()) === 0,
  );

  await page.getByRole('button', { name: 'Study', exact: true }).tap();
  const after = await page.evaluate((name) => localStorage.getItem(name), key);
  check(
    '  Study again: the margin is a control again and the entry is gone',
    // Counted as present, not equal to before: after the reload a different
    // number of rows is mounted (205 and 206 in portrait).
    (await studyButton.getAttribute('aria-pressed')) === 'true' && after === null && (await marginTargets()) > 0,
    `stored ${JSON.stringify(after)}, margin targets ${await marginTargets()}`,
  );
}

/** The paragraph Reading mode's inline scenario opens. */
const QUICK_BLOCK = 2;
/** Long, so the open translation makes its row much taller (synthetic). */
const QUICK_ENGLISH = `Paragraph ${QUICK_BLOCK} in quick translation: ${'a synthetic sentence written for check R, not from a real book. '.repeat(8)}`;

/**
 * Reading mode's inline quick translation and the virtualizer (trap 7; the
 * plan's step 5). A Gemini key and Reading mode are set, and Gemini's host is
 * answered with one canned translation. A tap on a paragraph opens it under
 * the paragraph after the tap's wait; its row is measured again (taller by
 * the translation, the rows below moved, still edge to edge); a jump to a
 * page far below lands on its block, and back at the top the paragraph is
 * still open, its row still edge to edge with the next.
 */
async function readingInline(page) {
  await page.route('https://generativelanguage.googleapis.com/**', (route) => {
    const text = JSON.stringify([{ type: 'prose', arabic: textOf(QUICK_BLOCK), english: QUICK_ENGLISH }]);
    const payload = { candidates: [{ content: { parts: [{ text }], role: 'model' }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 600, candidatesTokenCount: 200, totalTokenCount: 800 } };
    return route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: `data: ${JSON.stringify(payload)}\r\n\r\n` });
  });
  await page.evaluate((book) => {
    localStorage.setItem('shamela-reader.gemini-api-key', 'AIza-r-check-not-a-real-key');
    localStorage.setItem(`shamela-reader.reading-mode.${book}`, 'reading');
  }, BOOK);
  await page.reload();
  await page.locator(`[data-block-id="${blockId(0)}"]`).waitFor();
  await settle(page);

  const rowHeight = () => page.locator(`[data-index="${QUICK_BLOCK}"]`).evaluate((element) => element.getBoundingClientRect().height);
  const before = await rowHeight();
  const point = await page.evaluate((id) => {
    const element = document.querySelector(`[data-block-id="${id}"]`);
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    walker.nextNode();
    const range = document.createRange();
    range.setStart(walker.currentNode, 3);
    range.setEnd(walker.currentNode, 4);
    const rect = range.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }, blockId(QUICK_BLOCK));
  await page.touchscreen.tap(point.x, point.y);
  const under = page.locator(`[data-quick-translation="${blockId(QUICK_BLOCK)}"]`);
  const shown = await under.getByText('a synthetic sentence written for check R').first().waitFor({ timeout: 10_000 }).then(() => true, () => false);
  await settle(page, 600);
  const after = await rowHeight();
  const inline = shown ? await under.evaluate((element) => element.getBoundingClientRect().height) : 0;
  // "Save masʾala", the row's last line (docs/plans/masala-cards.md, PR 2): it is measured with the row too.
  const line = await page.locator(`[data-masala="${blockId(QUICK_BLOCK)}"]`).evaluate((element) => element.getBoundingClientRect().height);
  check(
    'Reading mode: a tapped paragraph shows its quick translation under it, and its row is measured again',
    shown && line >= 44 && after - before > 100 && Math.abs(after - before - inline - line) < 40,
    `row ${Math.round(before)} → ${Math.round(after)} px, the translation ${Math.round(inline)} px, the masʾala line ${Math.round(line)} px`,
  );
  const joined = await contiguity(page);
  check('  the rows on screen still sit edge to edge', joined.worst <= 1.5, JSON.stringify(joined));

  await jumpToPrinted(page, 20);
  // Measured as the app counts the block at the top (BlockList: a block
  // showing less than 2 px below the header is not on screen), not with
  // topBlock's exact edge: the open translation's row is 694.375 px high, and
  // the landing came out 0.16 px below the header in landscape and 0.38 px
  // above it in portrait, so topBlock named the block before in one of them.
  const edge = await page.evaluate((id) => {
    const row = document.querySelector(`[data-block-id="${id}"]`)?.parentElement?.parentElement;
    return row ? row.getBoundingClientRect().top - document.querySelector('header').getBoundingClientRect().bottom : null;
  }, blockId(firstBlockOfPage(20)));
  check('  a jump to a page far below lands on its block, at the header', edge !== null && Math.abs(edge) < 2, `block ${firstBlockOfPage(20)}'s row ${edge === null ? 'not mounted' : `${edge.toFixed(2)} px from the header`}`);

  await jumpToPrinted(page, 1);
  const still = await under.count();
  const joinedAgain = await contiguity(page);
  check(
    '  and back at the top the paragraph is still open, the rows edge to edge',
    still === 1 && joinedAgain.worst <= 1.5,
    `open ${still}, ${JSON.stringify(joinedAgain)}`,
  );
}

/**
 * Selection step P5 (docs/plans/selection.md): in Reading mode a tap on a
 * verse is its paragraph's. Block 12 is the verse 14:7 and nothing else, so
 * before P5 a tap on it opened the Qurʾān sheet and its paragraph could not
 * be translated by a tap at all. Now it opens the paragraph's quick
 * translation and no sheet, and under it "In this paragraph:" holds the
 * verse's chip, which opens the sheet. Every request but the app's own is
 * aborted, so the quick translation ends in its error panel: the chips show
 * whatever its status (the owner's Q8), and the sheet has the bundled
 * translation.
 */
async function readingVerse(page, base) {
  await ownHostOnly(page, base);
  // The paragraph before the verse becomes a divider, for the tap below.
  await page.evaluate(async (id) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('shamela-reader');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction('blocks', 'readwrite');
      const store = tx.objectStore('blocks');
      const read = store.get(id);
      read.onsuccess = () => store.put({ ...read.result, text: '* * *', normalized: '* * *' });
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, blockId(VERSE_BLOCK - 1));
  await page.evaluate((book) => {
    localStorage.setItem('shamela-reader.gemini-api-key', 'AIza-r-check-not-a-real-key');
    localStorage.setItem(`shamela-reader.reading-mode.${book}`, 'reading');
  }, BOOK);
  await page.reload();
  await page.locator(`[data-block-id="${blockId(0)}"]`).waitFor();
  await settle(page);

  const verse = page.locator(`[data-block-id="${blockId(VERSE_BLOCK)}"] [data-entity-id]`).first();
  if (!(await verse.waitFor({ timeout: 10_000 }).then(() => true, () => false))) {
    check('Reading mode: the verse is detected, so a tap on it can be tested', false, 'no entity marked');
    return;
  }
  // High on the screen, so its quick translation and the chip fit below it.
  await page.evaluate(({ id, y }) => {
    const element = document.querySelector(`[data-block-id="${id}"] [data-entity-id]`);
    window.scrollBy(0, element.getBoundingClientRect().top - y);
  }, { id: blockId(VERSE_BLOCK), y: POPOVER_ANCHOR_Y });
  await settle(page, 300);
  // A divider has nothing to translate, so a tap on it opens nothing
  // (FOUND_ISSUES 250). The verse's tap after it shows that taps do work here.
  const divider = page.locator(`[data-block-id="${blockId(VERSE_BLOCK - 1)}"]`);
  const line = await divider.boundingBox();
  await page.touchscreen.tap(line.x + line.width / 2, line.y + line.height / 2);
  await settle(page, 700);
  const afterDivider = await page.locator('[data-quick-translation]').count();
  const dividerText = await divider.innerText();
  check(
    'Reading mode: a tap on a divider opens nothing',
    dividerText.trim() === '* * *' && afterDivider === 0,
    `text ${JSON.stringify(dividerText)}, quick translations ${afterDivider}`,
  );

  const box = await verse.boundingBox();
  await page.touchscreen.tap(box.x + box.width / 2, box.y + Math.min(box.height / 2, 20));
  const quick = page.locator(`[data-quick-translation="${blockId(VERSE_BLOCK)}"]`);
  const opened = await quick.waitFor({ timeout: 5000 }).then(() => true, () => false);
  await settle(page, 600);
  const sheetsAfterTap = await page.locator('[role="dialog"]').count();
  check(
    "Reading mode: a tap on a verse opens its paragraph's quick translation, not the verse's sheet",
    opened && sheetsAfterTap === 0,
    `quick translation ${opened ? 'open' : 'not open'}, sheets ${sheetsAfterTap}`,
  );

  const failed = await quick.getByRole('button', { name: /Retry/ }).first().waitFor({ timeout: 10_000 }).then(() => true, () => false);
  const chips = quick.locator('[data-quick-entities] button');
  const count = await chips.count();
  const label = count ? await chips.first().getAttribute('aria-label') : null;
  if (count === 1) await chips.first().tap();
  const dialog = page.locator('[role="dialog"]');
  const sheet = await dialog.getByText('(bundled)').first().waitFor({ timeout: 10_000 }).then(() => true, () => false);
  check(
    `  under it, with its translation failed, "In this paragraph:" has the verse's chip, and the chip opens the verse's sheet`,
    failed && count === 1 && /^Qurʾān /.test(label ?? '') && sheet,
    `error panel ${failed}, chips ${count} (${JSON.stringify(label)}), sheet with the bundled translation ${sheet}`,
  );
}

/** The block whose margin is long-pressed to open the margin menu. */
const MARGIN_MENU_BLOCK = 1;

/**
 * Requests to anything but the app's own server are aborted. The Qurʾān
 * popover shows the bundled translation, and on a machine with a network
 * quran.com's could arrive and replace it: a wait for "(bundled)" then ran
 * out (about one run in four on the owner's PC), and a popover's height
 * depended on the network. Registered before any route of a scenario's own,
 * which then takes precedence for its URLs.
 */
async function ownHostOnly(page, base) {
  const own = new URL(base).host;
  await page.route('**/*', (route) => (new URL(route.request().url()).host === own ? route.continue() : route.abort()));
}

/**
 * Count the document's pointerdown registrations from here on, in
 * `window.__pointerdownAdds`: an outside-tap listener removed and added back
 * shows as one more registration.
 */
async function countPointerdownAdds(page) {
  await page.evaluate(() => {
    window.__pointerdownAdds = 0;
    const add = document.addEventListener.bind(document);
    document.addEventListener = (type, listener, options) => {
      if (type === 'pointerdown') window.__pointerdownAdds++;
      return add(type, listener, options);
    };
  });
}

/**
 * A finger's long press on a block's margin, through CDP touch events, so it
 * comes as the tablet's would: touchstart, held past the 480 ms the margin
 * waits, touchend. The margin menu opens.
 */
async function longPressMargin(page, context, index) {
  const target = page.locator(`[data-index="${index}"] [role="button"][aria-label$="skip"]`);
  const box = await target.boundingBox();
  if (!box) throw new Error(`block ${index}'s margin is not on screen`);
  const point = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + Math.min(20, box.height / 2)) };
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: point.x, y: point.y }] });
  await page.waitForTimeout(650);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await settle(page, 300);
}

const ROTATION = 'the screen turned deep in a long book keeps the place';
const longBook = (page) => seed(page, LONG_BLOCKS, longTextOf);

async function landscapeControls(browser, base, profile) {
  await scenario(browser, base, profile, ROTATION, (page) => rotationKeepsPlace(page, profile), longBook);
  await scenario(browser, base, profile, LINKED, (page) => linkedBlock(page, profile));
  await scenario(browser, base, profile, CONTENTS, (page) => contentsDrawer(page, base));
  await scenario(browser, base, profile, REOPENED, (page, context) => reopenedKeepsPlace(page, base, context));
  await scenario(browser, base, profile, 'Ctrl+\\ toggles the card panel', async (page) => {
    const before = await panelState(page);
    await page.keyboard.press('Control+Backslash');
    await settle(page, 400);
    const hidden = await panelState(page);
    const storedHidden = (await storedSettings(page))?.panelCollapsed ?? null;
    check(
      'Ctrl+\\ hides the panel and leaves the edge tab, and the setting is stored',
      before.aside !== null && hidden.aside === null && hidden.edgeTab && storedHidden === true,
      `panel ${before.aside} → ${hidden.aside}, edge tab ${hidden.edgeTab}, stored panelCollapsed ${storedHidden}`,
    );
    await page.keyboard.press('Control+Backslash');
    await settle(page, 400);
    const shown = await panelState(page);
    const storedShown = (await storedSettings(page))?.panelCollapsed ?? null;
    check(
      '  and again brings it back at its width, stored',
      hidden.aside === null && shown.aside === before.aside && !shown.edgeTab && storedShown === false,
      `panel ${shown.aside}, edge tab ${shown.edgeTab}, stored panelCollapsed ${storedShown}`,
    );
  });

  await scenario(browser, base, profile, 'Hide cards and the edge tab', async (page) => {
    const before = await panelState(page);
    await page.getByRole('button', { name: 'Hide cards', exact: true }).tap();
    await settle(page, 400);
    const hidden = await panelState(page);
    const label = await page.locator('header').getByRole('button', { name: /^(Show|Hide) cards$/ }).innerText();
    check(
      'Hide cards hides the panel, leaves the edge tab, and the button says Show cards',
      before.aside !== null && hidden.aside === null && hidden.edgeTab && label.trim() === 'Show cards',
      `panel ${before.aside} → ${hidden.aside}, edge tab ${hidden.edgeTab}, button "${label.trim()}"`,
    );
    // Tapped only if it is there, so a panel that never hid fails here too.
    if (hidden.edgeTab) await page.locator('button[aria-label="Show cards"]').tap();
    await settle(page, 400);
    const shown = await panelState(page);
    check(
      '  and the edge tab brings it back at the width it had',
      hidden.edgeTab && shown.aside === before.aside && !shown.edgeTab,
      `panel ${shown.aside}, edge tab ${shown.edgeTab}`,
    );
  });

  await scenario(browser, base, profile, 'a margin marker opens its card in the panel', async (page) => {
    await jumpToPrinted(page, pageOf(MARKER_BLOCK));
    await page.locator(`[data-index="${MARKER_BLOCK}"] button[aria-label="Open translation"]`).tap();
    await settle(page, 300);
    const state = await page.evaluate(() => {
      const card = document.querySelector('aside [data-card-id="card-marker"] article');
      return { inPanel: card !== null, active: card?.classList.contains('border-accent') ?? false, popover: document.querySelector('[role="dialog"]') !== null };
    });
    const flashOn = await flashed(page, MARKER_BLOCK);
    check('tapping a marker makes its card the active one in the panel, no popover', state.inPanel && state.active && !state.popover, JSON.stringify(state));
    await page.waitForTimeout(2000);
    const flashOff = await flashed(page, MARKER_BLOCK);
    check('  and flashes its block, cleared after 1.6 s', flashOn === true && flashOff === false, `flash ${flashOn} → ${flashOff}`);
  });

  await scenario(browser, base, profile, 'a card in the panel brings its text to the middle', async (page) => {
    await page.locator('aside').getByRole('button', { name: 'All', exact: true }).tap();
    const card = page.locator(`aside [data-card-id="card-far"] article`);
    await card.waitFor();
    await card.locator('p[lang="ar"]').tap();
    await settle(page, 900);
    const found = await placement(page, CARD_BLOCK);
    const middle = found && (found.top + found.bottom) / 2;
    const visibleMiddle = found && (found.headerBottom + found.viewport) / 2;
    const active = await card.evaluate((element) => element.classList.contains('border-accent'));
    check(
      `tapping a card brings its block (${CARD_BLOCK}) to the middle of the screen, the card active`,
      found !== null && Math.abs(middle - visibleMiddle) < found.viewport * 0.2 && active,
      `${JSON.stringify(found)}, active ${active}`,
    );
    check('  and flashes the block', (await flashed(page, CARD_BLOCK)) === true);
  });

  await scenario(browser, base, profile, 'the read-mark ↑ ↓', readMarkJumps);
  await scenario(browser, base, profile, 'the read-mark ↓ in turn from the top', readMarkSequence);
  await scenario(browser, base, profile, 'read marks near the ends of the book count as reached', readMarkEdges);
  await scenario(browser, base, profile, 'a centred jump lands at the middle below the header', (page) => centredJump(page, CENTRED_MAX_JUMPS_LANDSCAPE));
  await scenario(browser, base, profile, 'double-tap opens the dictionary', doubleTap);
  await scenario(browser, base, profile, 'Reading mode: text selects, the quick translation does not, no margin marking, double-tap looks up', readingGestures);
  await scenario(browser, base, profile, 'Reading mode: an open quick translation is measured, and jumps still land', readingInline);
  await scenario(browser, base, profile, "Reading mode: a tap on a verse opens its paragraph, the chip its sheet", (page) => readingVerse(page, base));

  // Dark mode (docs/plans/dark-mode.md, the owner's Q12): switching the theme
  // changes colours only, so nothing may move. With Theme: System the app
  // follows the device, so the switch here is the device's, emulated while
  // the book is open mid-way: the top block and scrollY must be exactly as
  // they were, through Light → Dark → Light. A margin, padding or border
  // width that differed between the themes would move every block below it.
  // First, with no choice made, a dark device draws what DEFAULT_THEME says
  // (dark under System, the default since 2026-12-07; light under v0.6.36's
  // Light). Then System is chosen, in the settings row and the mirror as the
  // app writes them, and the page loaded again, so the switch below runs
  // under System whatever the default.
  await scenario(browser, base, profile, 'switching the theme moves nothing', async (page) => {
    const theme = () => page.evaluate(() => document.documentElement.getAttribute('data-theme'));
    await page.emulateMedia({ colorScheme: 'dark' });
    await settle(page, 600);
    const unchosen = await theme();
    await page.emulateMedia({ colorScheme: 'light' });
    const byDefault = DEFAULT_THEME === 'system' ? 'dark' : DEFAULT_THEME;
    check(`with no theme chosen, a dark device draws ${byDefault} (the default, ${DEFAULT_THEME})`, unchosen === byDefault, `data-theme ${unchosen}`);
    const row = await storedSettings(page);
    await putRows(page, 'choosing Theme: System', { settings: [{ ...(row ?? {}), key: 'app', theme: 'system' }] });
    await page.evaluate(() => localStorage.setItem('shamela-reader.theme', 'system'));
    await page.reload();
    await page.locator(`[data-block-id="${blockId(0)}"]`).waitFor();
    await settle(page);
    await jumpToPrinted(page, pageOf(700));
    await settle(page, 900);
    const where = () =>
      page.evaluate(() => ({ y: Math.round(window.scrollY), theme: document.documentElement.getAttribute('data-theme') }));
    const before = { ...(await where()), top: await topBlock(page) };
    await page.emulateMedia({ colorScheme: 'dark' });
    await settle(page, 600);
    const dark = { ...(await where()), top: await topBlock(page) };
    await page.emulateMedia({ colorScheme: 'light' });
    await settle(page, 600);
    const after = { ...(await where()), top: await topBlock(page) };
    check(
      'switching the theme Light → Dark → Light moves nothing',
      before.theme === 'light' && dark.theme === 'dark' && after.theme === 'light' &&
        dark.top === before.top && after.top === before.top && dark.y === before.y && after.y === before.y,
      `themes ${before.theme}/${dark.theme}/${after.theme}, top ${before.top}/${dark.top}/${after.top}, scrollY ${before.y}/${dark.y}/${after.y}`,
    );
  });

  await textWidthScenarios(browser, base, profile);
  await searchPageScenarios(browser, base, profile);

  await scenario(browser, base, profile, 'the reading position is restored once', async (page) => {
    await jumpToPrinted(page, pageOf(700));
    await page.waitForTimeout(1300); // saved 900ms after scrolling stops
    await page.reload();
    await page.locator('header').waitFor();
    await page.waitForFunction(() => window.scrollY > 1000, null, { timeout: 10_000 }).catch(() => {});
    await settle(page, 900);
    const restored = await topBlock(page);
    // Then a jump elsewhere, and long enough for the position to be saved and
    // for any second restore to have pulled the page back.
    await jumpToPrinted(page, 20);
    const jumped = await topBlock(page);
    await page.waitForTimeout(2500);
    const later = await topBlock(page);
    check(
      'after the restore, a jump elsewhere stays where it landed',
      Math.abs(restored - 700) <= 1 && jumped === firstBlockOfPage(20) && later === jumped,
      `restored ${restored}, jumped to ${jumped}, 2.5 s later ${later}`,
    );
  });

  // A popover whose content arrives after it opens is placed again at its
  // final size (FOUND_ISSUES 37). The bundled translation is held back, so the
  // Qurʾān popover first places itself in its short loading state, below a
  // verse low on the screen; when the translation arrives it is several times
  // taller and no longer fits below. Nothing renders the reader in between —
  // no scroll, no resize, no tap — so only the popover's own size change can
  // place it again, not the reader re-rendering it.
  await scenario(browser, base, profile, 'a popover is placed again when its content grows', async (page) => {
    await ownHostOnly(page, base);
    let held = 0;
    await page.route('**/quran/english.json', async (route) => {
      held++;
      await new Promise((resolve) => setTimeout(resolve, GROWTH_DELAY_MS));
      await route.continue();
    });
    const verse = page.locator(`[data-block-id="${blockId(VERSE_BLOCK)}"] [data-entity-id]`).first();
    await verse.waitFor({ timeout: 10_000 });
    await page.evaluate(({ id, y }) => {
      const element = document.querySelector(`[data-block-id="${id}"] [data-entity-id]`);
      window.scrollBy(0, element.getBoundingClientRect().top - y);
    }, { id: blockId(VERSE_BLOCK), y: LOW_ANCHOR_Y });
    await settle(page, 500);
    await verse.click();
    const dialog = page.locator('[role="dialog"]');
    await dialog.waitFor({ timeout: 5000 });
    await settle(page, 300);
    const box = () => page.evaluate(() => {
      const panel = document.querySelector('[role="dialog"]');
      const rect = panel.getBoundingClientRect();
      return { top: Math.round(rect.top), bottom: Math.round(rect.bottom), height: Math.round(rect.height), viewport: window.innerHeight };
    });
    const loading = await box();
    await dialog.getByText('(bundled)').waitFor({ timeout: GROWTH_DELAY_MS + 10_000 });
    await settle(page, 500);
    const grown = await box();
    check(
      'a popover that grows after opening is placed again, wholly on screen',
      held === 1 && grown.height > loading.height + 100 && grown.top >= 0 && grown.bottom <= grown.viewport,
      `loading ${JSON.stringify(loading)}, grown ${JSON.stringify(grown)}, translation requests held ${held}`,
    );
  });

  // An open popover follows its anchor when the anchor moves with no scroll,
  // no resize and no change in the popover's size (FOUND_ISSUES 49): layout
  // above it inside the viewport changes. Here the verse's own block gets
  // 40 px of padding above its text, set by hand on the element, so the verse
  // moves down while the block's top, below the header, stays put and the
  // virtualizer has nothing to correct by scrolling. The popover's place is
  // then compared with where a fresh placement puts it — a scroll event
  // dispatched by hand on the document, as a page scroll's is (on the
  // window, the popover's `contains` check would throw on its target), which
  // the popover answers by placing itself again —
  // so the check does not depend on which side it lands. On the old code it
  // stayed where it was until that scroll.
  await scenario(browser, base, profile, 'an open popover follows its anchor when layout moves it without a scroll', async (page) => {
    await ownHostOnly(page, base);
    const verse = page.locator(`[data-block-id="${blockId(VERSE_BLOCK)}"] [data-entity-id]`).first();
    await verse.waitFor({ timeout: 10_000 });
    await page.evaluate(({ id, y }) => {
      const element = document.querySelector(`[data-block-id="${id}"] [data-entity-id]`);
      window.scrollBy(0, element.getBoundingClientRect().top - y);
    }, { id: blockId(VERSE_BLOCK), y: MOVED_ANCHOR_Y });
    await settle(page, 500);
    await verse.click();
    const dialog = page.locator('[role="dialog"]');
    await dialog.getByText('(bundled)').waitFor({ timeout: 10_000 });
    await settle(page, 500);
    const state = () => page.evaluate((id) => {
      const panel = document.querySelector('[role="dialog"]').getBoundingClientRect();
      const anchor = document.querySelector(`[data-block-id="${id}"] [data-entity-id]`).getBoundingClientRect();
      return { panelTop: Math.round(panel.top), anchorTop: Math.round(anchor.top), anchorBottom: Math.round(anchor.bottom), scrollY: Math.round(window.scrollY) };
    }, blockId(VERSE_BLOCK));
    const before = await state();
    await page.evaluate(({ id, px }) => {
      document.querySelector(`[data-block-id="${id}"]`).style.paddingTop = `${px}px`;
    }, { id: blockId(VERSE_BLOCK), px: MOVED_ANCHOR_PX });
    await settle(page, 300);
    const moved = await state();
    await page.evaluate(() => document.dispatchEvent(new Event('scroll')));
    await settle(page, 300);
    const replaced = await state();
    const detail = `before ${JSON.stringify(before)}, after the padding ${JSON.stringify(moved)}, after a scroll event ${JSON.stringify(replaced)}`;
    check(
      'an open popover is placed again when its anchor moves without a scroll',
      moved.anchorTop - before.anchorTop >= MOVED_ANCHOR_PX - 2 && moved.scrollY === before.scrollY && moved.panelTop !== before.panelTop && moved.panelTop === replaced.panelTop,
      detail,
    );
  });

  // A popover that fits on neither side of its anchor (FOUND_ISSUES 47, the
  // owner's decision of 2026-11-26): it goes on the side with more room, its
  // height capped to that room, its body scrolling, and it never covers the
  // anchor. The verse is put where the grown Qurʾān popover fits neither
  // below nor above it. On the old code the popover was clamped to the top of
  // the screen at its full height, over the verse. SCREENSHOT_DIR, if set,
  // receives a screenshot of it.
  await scenario(browser, base, profile, 'a popover that fits on neither side of its anchor', async (page) => {
    // The screenshot holds only committed text.
    await ownHostOnly(page, base);
    const verse = page.locator(`[data-block-id="${blockId(VERSE_BLOCK)}"] [data-entity-id]`).first();
    await verse.waitFor({ timeout: 10_000 });
    await page.evaluate(({ id, y }) => {
      const element = document.querySelector(`[data-block-id="${id}"] [data-entity-id]`);
      window.scrollBy(0, element.getBoundingClientRect().top - y);
    }, { id: blockId(VERSE_BLOCK), y: SQUEEZED_ANCHOR_Y });
    await settle(page, 500);
    await verse.click();
    const dialog = page.locator('[role="dialog"]');
    await dialog.getByText('(bundled)').waitFor({ timeout: 10_000 });
    await settle(page, 500);
    const found = await page.evaluate((id) => {
      const panel = document.querySelector('[role="dialog"]');
      const body = panel.querySelector('.panel-body');
      const p = panel.getBoundingClientRect();
      const a = document.querySelector(`[data-block-id="${id}"] [data-entity-id]`).getBoundingClientRect();
      return {
        panel: { top: Math.round(p.top), bottom: Math.round(p.bottom) },
        anchor: { top: Math.round(a.top), bottom: Math.round(a.bottom) },
        body: { scrollHeight: body.scrollHeight, clientHeight: body.clientHeight },
        viewport: window.innerHeight,
      };
    }, blockId(VERSE_BLOCK));
    if (shots) await page.screenshot({ path: `${shots}/landscape-960x600-popover-squeezed.png` });
    const clear = found.panel.bottom <= found.anchor.top || found.panel.top >= found.anchor.bottom;
    const roomBelow = found.viewport - found.anchor.bottom;
    const roomAbove = found.anchor.top;
    const largerSide = roomBelow >= roomAbove ? found.panel.top >= found.anchor.bottom : found.panel.bottom <= found.anchor.top;
    const onScreen = found.panel.top >= 0 && found.panel.bottom <= found.viewport;
    const scrolls = found.body.scrollHeight > found.body.clientHeight;
    check(
      'a popover that fits on neither side of its verse sits on the side with more room, clear of the verse and on screen',
      clear && largerSide && onScreen,
      JSON.stringify(found),
    );
    check(
      '  with its height capped and its body scrolling',
      scrolls,
      `body scrollHeight ${found.body.scrollHeight}, clientHeight ${found.body.clientHeight}`,
    );
  });

  // Where even the larger side of the anchor cannot show half of the
  // popover, its content opens as the bottom sheet instead (FOUND_ISSUES 47,
  // the owner's follow-up decision of 2026-11-26). The synthetic book's verse
  // is short, so the window is made 340 px tall (still the side-by-side
  // layout at 960 px wide) and the verse put at its middle: about 128 px on
  // each side, under half of the grown Qurʾān popover. Capped to that side
  // instead, the popover showed a sliver of its content.
  await scenario(browser, base, profile, 'a popover with too little room on either side opens as the sheet', async (page) => {
    await ownHostOnly(page, base);
    await page.setViewportSize({ width: 960, height: SHORT_VIEWPORT });
    await settle(page, 500);
    const aside = (await panelState(page)).aside;
    const verse = page.locator(`[data-block-id="${blockId(VERSE_BLOCK)}"] [data-entity-id]`).first();
    await verse.waitFor({ timeout: 10_000 });
    await page.evaluate(({ id }) => {
      const element = document.querySelector(`[data-block-id="${id}"] [data-entity-id]`);
      const rect = element.getBoundingClientRect();
      window.scrollBy(0, rect.top + rect.height / 2 - window.innerHeight / 2);
    }, { id: blockId(VERSE_BLOCK) });
    await settle(page, 500);
    await verse.click();
    const dialog = page.locator('[role="dialog"]');
    await dialog.getByText('(bundled)').waitFor({ timeout: 10_000 });
    await settle(page, 500);
    const found = await page.evaluate(() => {
      const panel = document.querySelector('[role="dialog"]');
      const rect = panel.getBoundingClientRect();
      return {
        sheet: panel.classList.contains('inset-x-0') && panel.classList.contains('bottom-0'),
        left: Math.round(rect.left),
        bottom: Math.round(rect.bottom),
        width: Math.round(rect.width),
        viewport: { width: window.innerWidth, height: window.innerHeight },
      };
    });
    if (shots) await page.screenshot({ path: `${shots}/landscape-960x340-popover-as-sheet.png` });
    check(
      'a popover with room for under half of it on either side of its verse opens as the bottom sheet',
      aside !== null && found.sheet && found.left === 0 && found.width === found.viewport.width && found.bottom === found.viewport.height,
      `card panel beside the text ${aside}; ${JSON.stringify(found)}`,
    );
  });

  // "Show the full ḥadīth" in a card popover (FOUND_ISSUES 128). A card that
  // holds part of a ḥadīth keeps the whole ḥadīth's verified English behind
  // a toggle, closed by default. With the panel hidden a marker opens the
  // card as a popover (its own text is short); opening the toggle makes it
  // much longer, and a popover that cannot show half of its content becomes
  // the bottom sheet (47), which until fix batch 4 remounted the card (84).
  // The toggle's state was therefore kept above the panel (CardPopover), or
  // the sheet came up with the ḥadīth closed again at the very tap that
  // opened it; it stays there, and this scenario checks the result either
  // way. The English is a placeholder long enough (sixty sentences) to need
  // the sheet wherever the marker sits; it is seeded here alone, so no other
  // scenario has the card.
  await scenario(browser, base, profile, 'a card popover that becomes the sheet keeps the whole ḥadīth open', async (page) => {
    const wholeEnglish = Array.from({ length: 60 }, (_, i) => `Sentence ${i + 1} of a placeholder English, not from a real book.`).join(' ');
    const text = textOf(PART_BLOCK);
    await putRows(page, 'seeding a card with part of a ḥadīth', {
      cards: [{
        id: 'card-part', bookId: BOOK, kind: 'translation', startBlockId: blockId(PART_BLOCK), startOffset: 0,
        endBlockId: blockId(PART_BLOCK), endOffset: text.length, createdAt: 1 + PART_BLOCK, collapsed: false,
        sourceText: text,
        segments: [{
          type: 'hadith', arabic: text, english: '', reference: 'Ṣaḥīḥ al-Bukhārī 5',
          partOf: 'a ḥadīth of Ṣaḥīḥ al-Bukhārī',
          wholeHadith: { english: wholeEnglish, source: 'hadith-json' },
          note: 'Part of a ḥadīth of Ṣaḥīḥ al-Bukhārī. The English of the whole ḥadīth is not shown under part of it.',
        }],
        coverage: 1, reachedEnd: true, profileId: 'profile-study-circle', promptVersion: 1, glossaryHash: 'synthetic',
        providerId: 'gemini', model: 'gemini-3.7-flash', cacheKey: 'synthetic-part', status: 'complete',
        usage: { inputTokens: 1200, outputTokens: 300, cacheReadTokens: 0, cacheWriteTokens: 0 }, costUsd: null,
      }],
    });
    await page.reload();
    await page.locator(`[data-block-id="${blockId(0)}"]`).waitFor();
    await settle(page);

    // First in the panel, with the reader at the top of the book, far from
    // the card's block: a tap anywhere else on a card brings its text to the
    // middle of the screen, and the toggle's tap must not (it is a tap for
    // more of the card, not for the page). Without the button's
    // stopPropagation the reader jumps to block 320 here.
    await page.locator('aside').getByRole('button', { name: 'All', exact: true }).tap();
    const inPanel = page.locator('aside [data-card-id="card-part"]');
    await inPanel.waitFor({ timeout: 5000 });
    // The button is brought into view first, so that what is measured is the
    // tap alone and not the scroll that makes it reachable.
    const showInPanel = inPanel.getByRole('button', { name: 'Show the full ḥadīth', exact: true });
    await showInPanel.scrollIntoViewIfNeeded();
    await settle(page, 400);
    const scrollBefore = await page.evaluate(() => Math.round(window.scrollY));
    await showInPanel.tap();
    await settle(page, 900);
    const panelOpen = await page.evaluate(() => ({
      scrollY: Math.round(window.scrollY),
      english: document.querySelector('aside [data-card-id="card-part"]')?.innerText.includes('Sentence 60 of a placeholder English') ?? false,
    }));
    check(
      '"Show the full ḥadīth" on a card in the panel opens it there and leaves the reader where it was',
      panelOpen.english && panelOpen.scrollY === scrollBefore,
      `scrollY ${scrollBefore} → ${panelOpen.scrollY}, the whole ḥadīth shown ${panelOpen.english}`,
    );

    await page.getByRole('button', { name: 'Hide cards', exact: true }).tap();
    await settle(page, 400);
    await jumpToPrinted(page, pageOf(PART_BLOCK));
    // The marker at the middle of the screen, as in the squeezed-popover
    // scenario above: a popover's body is capped at 60vh and scrolls, so one
    // with that much room on a side stays a popover however long its content
    // is. With about half the screen on each side it fits on neither, and
    // then it is the share of its content it can show that decides.
    const marker = page.locator(`[data-index="${PART_BLOCK}"] button[aria-label="Open translation"]`);
    await marker.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      window.scrollBy(0, rect.top + rect.height / 2 - window.innerHeight / 2);
    });
    await settle(page, 500);
    await marker.tap();
    const dialog = page.locator('[role="dialog"]');
    const show = dialog.getByRole('button', { name: 'Show the full ḥadīth', exact: true });
    await show.waitFor({ timeout: 5000 });
    await settle(page, 400);
    const read = () => page.evaluate(() => {
      const panel = document.querySelector('[role="dialog"]');
      const button = Array.from(panel.querySelectorAll('button')).find((b) => b.textContent.includes('the full ḥadīth'));
      return {
        sheet: panel.classList.contains('inset-x-0') && panel.classList.contains('bottom-0'),
        english: panel.innerText.includes('Sentence 60 of a placeholder English'),
        button: button ? button.textContent.replace(/[▸▾]/g, '').trim() : null,
        buttonHeight: button ? Math.round(button.getBoundingClientRect().height) : null,
        unavailable: panel.innerText.includes('Translation unavailable'),
      };
    });
    const closed = await read();
    check(
      'a card with part of a ḥadīth opens as a popover, the whole ḥadīth closed behind a finger-sized button',
      !closed.sheet && !closed.english && closed.button === 'Show the full ḥadīth' && closed.buttonHeight >= 44 && !closed.unavailable,
      JSON.stringify(closed),
    );
    await show.tap();
    await dialog.getByRole('button', { name: 'Hide the full ḥadīth', exact: true }).waitFor({ timeout: 5000 }).catch(() => {});
    await settle(page, 600);
    const opened = await read();
    if (shots) await page.screenshot({ path: `${shots}/landscape-960x600-whole-hadith-popover-as-sheet.png` });
    check(
      '  and "Show the full ḥadīth" there, which makes it the bottom sheet, leaves the ḥadīth open',
      opened.sheet && opened.english && opened.button === 'Hide the full ḥadīth',
      JSON.stringify(opened),
    );
  });

  // The candidates in a card popover (FOUND_ISSUES 125). A part whose ḥadīth
  // the search could not stand behind offers candidates to pick from in place
  // of "Show the full ḥadīth". Picking one opens its English, which makes the
  // popover the bottom sheet (which until fix batch 4 remounted the card), as
  // in 128's scenario above. The pick is kept on the card (`hadithPicked`,
  // stored), so the sheet comes up with it still open; this checks that,
  // and that the stored card holds the pick. One candidate, as most such parts measured on the
  // owner's sharḥ offer (176 of 222): with two the closed card is already too
  // tall for a popover there and opens as the sheet, and there is no change
  // of container to survive. The same block as above: each scenario has its
  // own context, and this card is seeded here alone.
  await scenario(browser, base, profile, 'a card popover that becomes the sheet keeps the picked candidate ḥadīth open', async (page) => {
    const english = (n) => Array.from({ length: 60 }, (_, i) => `Sentence ${i + 1} of placeholder English ${n}, not from a real book.`).join(' ');
    const text = textOf(PART_BLOCK);
    await putRows(page, 'seeding a card with an uncertain part of a ḥadīth', {
      cards: [{
        id: 'card-choices', bookId: BOOK, kind: 'translation', startBlockId: blockId(PART_BLOCK), startOffset: 0,
        endBlockId: blockId(PART_BLOCK), endOffset: text.length, createdAt: 1 + PART_BLOCK, collapsed: false,
        sourceText: text,
        segments: [{
          // A few of the block's words, as a quoted part is: with the whole
          // block the closed card is too tall for a popover at the middle of
          // the screen and opens as the sheet, leaving no change to survive.
          type: 'hadith', arabic: text.split(' ').slice(0, 6).join(' '), english: '',
          partOf: 'a ḥadīth not identified with confidence',
          hadithChoices: [
            { name: 'a ḥadīth of Ṣaḥīḥ al-Bukhārī', position: 9, words: 'كلمات تجريبية ثانية', english: english('two'), source: 'hadith-json' },
          ],
          note: 'Part of a ḥadīth the search could not identify with confidence; the closest is a ḥadīth of Ṣaḥīḥ al-Bukhārī. The English of a whole ḥadīth is not shown under part of it.',
        }],
        coverage: 1, reachedEnd: true, profileId: 'profile-study-circle', promptVersion: 1, glossaryHash: 'synthetic',
        providerId: 'gemini', model: 'gemini-3.7-flash', cacheKey: 'synthetic-choices', status: 'complete',
        usage: { inputTokens: 1200, outputTokens: 300, cacheReadTokens: 0, cacheWriteTokens: 0 }, costUsd: null,
      }],
    });
    await page.reload();
    await page.locator(`[data-block-id="${blockId(0)}"]`).waitFor();
    await settle(page);

    await page.getByRole('button', { name: 'Hide cards', exact: true }).tap();
    await settle(page, 400);
    await jumpToPrinted(page, pageOf(PART_BLOCK));
    // A third of the way down, not the middle as above: the candidate makes
    // the closed card taller than 128's, and from the middle it opens as the
    // sheet at once, leaving no change of container to check (measured: it is
    // a popover from 0.30 to 0.42 of the height, and the sheet once picked).
    const marker = page.locator(`[data-index="${PART_BLOCK}"] button[aria-label="Open translation"]`);
    await marker.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      window.scrollBy(0, rect.top + rect.height / 2 - window.innerHeight / 3);
    });
    await settle(page, 500);
    await marker.tap();
    const dialog = page.locator('[role="dialog"]');
    const candidate = dialog.locator('[data-hadith-choice="0"]');
    await candidate.waitFor({ timeout: 5000 });
    await settle(page, 400);
    const read = () => page.evaluate(() => {
      const panel = document.querySelector('[role="dialog"]');
      const buttons = Array.from(panel.querySelectorAll('[data-hadith-choice]'));
      return {
        sheet: panel.classList.contains('inset-x-0') && panel.classList.contains('bottom-0'),
        two: panel.innerText.includes('Sentence 60 of placeholder English two'),
        pressed: buttons.map((b) => b.getAttribute('aria-pressed')),
        heights: buttons.map((b) => Math.round(b.getBoundingClientRect().height)),
        toggle: panel.innerText.includes('Show the full ḥadīth'),
      };
    });
    const closed = await read();
    check(
      'an uncertain part opens as a popover with its candidate, finger-sized, not picked, no toggle',
      !closed.sheet && !closed.two && closed.pressed.join() === 'false' &&
        closed.heights.every((h) => h >= 44) && !closed.toggle,
      JSON.stringify(closed),
    );
    await candidate.tap();
    await page.waitForFunction(() => document.querySelector('[role="dialog"]')?.innerText.includes('Sentence 60 of placeholder English two'), null, { timeout: 5000 }).catch(() => {});
    await settle(page, 600);
    const picked = await read();
    const stored = await page.evaluate(() => new Promise((resolve) => {
      const open = indexedDB.open('shamela-reader');
      open.onsuccess = () => {
        const request = open.result.transaction('cards').objectStore('cards').get('card-choices');
        request.onsuccess = () => resolve(request.result?.segments?.[0]?.hadithPicked ?? null);
        request.onerror = () => resolve(null);
      };
      open.onerror = () => resolve(null);
    }));
    if (shots) await page.screenshot({ path: `${shots}/landscape-960x600-hadith-choice-popover-as-sheet.png` });
    check(
      '  and picking one there, which makes it the bottom sheet, leaves that ḥadīth open and stores the pick',
      picked.sheet && picked.two && picked.pressed.join() === 'true' && stored === 0,
      `${JSON.stringify(picked)}; stored pick ${stored}`,
    );
  });

  // An open popover keeps its one outside-tap listener while the reader
  // renders under it (FOUND_ISSUES 34). Scrolling changes the top block, and
  // each change renders the reader; its sheets' `onClose`s are inline arrows,
  // new on every render. When AnchoredPanel's effects depended on `onClose`,
  // each render took the document's pointerdown listener away and added it
  // back a tick later, and a tap in that tick was not seen as an outside tap.
  // Counted rather than tapped: the tick is too short to hit on purpose.
  await scenario(browser, base, profile, 'an open popover keeps its outside-tap listener while the page scrolls', async (page) => {
    await ownHostOnly(page, base);
    await page.evaluate(() => {
      window.__pointerdownAdds = 0;
      const add = document.addEventListener.bind(document);
      document.addEventListener = (type, listener, options) => {
        if (type === 'pointerdown') window.__pointerdownAdds++;
        return add(type, listener, options);
      };
    });
    const verse = page.locator(`[data-block-id="${blockId(VERSE_BLOCK)}"] [data-entity-id]`).first();
    await verse.waitFor({ timeout: 10_000 });
    await page.evaluate(({ id, y }) => {
      const element = document.querySelector(`[data-block-id="${id}"] [data-entity-id]`);
      window.scrollBy(0, element.getBoundingClientRect().top - y);
    }, { id: blockId(VERSE_BLOCK), y: LISTENER_ANCHOR_Y });
    await settle(page, 500);
    const addsBeforeOpening = await page.evaluate(() => window.__pointerdownAdds);
    await verse.click();
    const dialog = page.locator('[role="dialog"]');
    await dialog.getByText('(bundled)').waitFor({ timeout: 10_000 });
    await settle(page, 500);
    const topBefore = await topBlock(page);
    const addsBefore = await page.evaluate(() => window.__pointerdownAdds);
    // The popover's own registration, so a listener never added at all
    // cannot pass as "none re-added".
    const addedOnOpening = addsBefore - addsBeforeOpening;
    for (let step = 0; step < LISTENER_SCROLL_STEPS; step++) {
      await page.evaluate((px) => window.scrollBy(0, px), LISTENER_SCROLL_PX);
      await settle(page, 150);
    }
    const topAfter = await topBlock(page);
    const added = (await page.evaluate(() => window.__pointerdownAdds)) - addsBefore;
    const open = (await dialog.count()) === 1;
    check(
      'an open popover does not re-register its outside-tap listener as the reader renders',
      open && topAfter !== topBefore && addedOnOpening >= 1 && added === 0,
      `top block ${topBefore} → ${topAfter}, pointerdown listeners added on opening ${addedOnOpening}, while scrolling ${added}, still open ${open}`,
    );
    // Then a tap on the text, clear of the popover and of its verse, must
    // close it: an outside tap still works after the scrolls. This does not
    // catch 34's fault — the old code's gap was one tick after each render,
    // and a tap here lands well after it (on the old code it closes too); the
    // registration count above is the guard. No other R or S scenario taps
    // outside an open popover.
    const target = await page.evaluate((anchorId) => {
      const panel = document.querySelector('[role="dialog"]').getBoundingClientRect();
      const anchor = document.querySelector(`[data-block-id="${anchorId}"] [data-entity-id]`)?.getBoundingClientRect();
      const headerBottom = document.querySelector('header').getBoundingClientRect().bottom;
      const away = (x, y, r) => !r || x < r.left - 20 || x > r.right + 20 || y < r.top - 20 || y > r.bottom + 20;
      // A point on a block's plain text, 20 px clear of the popover and the
      // verse, and not on any entity (a tap there would open another sheet,
      // not be a plain outside tap).
      for (let y = Math.ceil(headerBottom) + 20; y < window.innerHeight - 10; y += 10) {
        for (let x = 20; x < window.innerWidth; x += 20) {
          if (!away(x, y, panel) || !away(x, y, anchor)) continue;
          const hit = document.elementFromPoint(x, y);
          if (hit?.closest('[data-entity-id]')) continue;
          const block = hit?.closest('[data-block-id]');
          if (block && block.getAttribute('data-block-id') !== anchorId) {
            return { x, y, block: block.getAttribute('data-block-id') };
          }
        }
      }
      return null;
    }, blockId(VERSE_BLOCK));
    if (target) await page.touchscreen.tap(target.x, target.y);
    await settle(page, 400);
    const closed = (await dialog.count()) === 0;
    check(
      '  and a tap on the text outside it then closes it',
      target !== null && closed,
      `tapped ${target ? `${target.block} at ${target.x},${target.y}` : 'nothing (no block clear of the popover)'}, closed ${closed}`,
    );
  });

  // The margin menu keeps its one outside-tap listener while the reader
  // renders under it (FOUND_ISSUES 48), as an open popover does (34 above).
  // Its `onClose` is an inline arrow in ReaderSheets, new on every reader
  // render; while the menu's effect depended on it, each render took the
  // document's pointerdown listener away and added it back a tick later, and
  // a tap in that tick was not seen as an outside tap. The page is scrolled
  // to change the top block, which renders the reader. Counted, as in 34's
  // scenario: the tick is too short to hit on purpose.
  await scenario(browser, base, profile, 'the margin menu keeps its outside-tap listener while the reader renders', async (page, context) => {
    await countPointerdownAdds(page);
    await longPressMargin(page, context, MARGIN_MENU_BLOCK);
    const menu = page.locator('[role="menu"]');
    const opened = (await menu.count()) === 1;
    const addedOnOpening = await page.evaluate(() => window.__pointerdownAdds);
    const topBefore = await topBlock(page);
    for (let step = 0; step < LISTENER_SCROLL_STEPS; step++) {
      await page.evaluate((px) => window.scrollBy(0, px), LISTENER_SCROLL_PX);
      await settle(page, 150);
    }
    const topAfter = await topBlock(page);
    const added = (await page.evaluate(() => window.__pointerdownAdds)) - addedOnOpening;
    const stillOpen = (await menu.count()) === 1;
    check(
      'a long press on the margin opens the margin menu, which does not re-register its outside-tap listener as the reader renders',
      opened && stillOpen && topAfter !== topBefore && addedOnOpening >= 1 && added === 0,
      `opened ${opened}, top block ${topBefore} → ${topAfter}, pointerdown listeners added on opening ${addedOnOpening}, while scrolling ${added}, still open ${stillOpen}`,
    );
    // A tap on the text, clear of the menu, closes it.
    const box = await menu.boundingBox();
    const tap = { x: box && box.x > 480 ? 160 : 700, y: 400 };
    await page.touchscreen.tap(tap.x, tap.y);
    await settle(page, 300);
    const closed = (await menu.count()) === 0;
    check('  and a tap on the text outside it then closes it', opened && closed, `tapped ${tap.x},${tap.y}, closed ${closed}`);
  });

  // A hash change straight from one book to another (FOUND_ISSUES 31): the
  // second book opens at its own saved position, not at the top. Reachable
  // only by editing the URL — the Library is otherwise between two books —
  // but a reader screen reused across books also restored nothing and could
  // save the first book's place under the second's id.
  await scenario(browser, base, profile, 'a second book opened by its URL restores its own position', async (page) => {
    const id = (index) => `${SECOND_BOOK}:p${Math.floor(index / PER_PAGE) + 1}:${index}`;
    const pages = Math.ceil(SECOND_BLOCKS / PER_PAGE);
    await putRows(page, 'seeding the second book', {
      books: [{
        id: SECOND_BOOK, shamelaId: 515153, title: 'كتاب ثان', author: '', publisher: '', edition: '',
        volumeCount: 1, category: '', structureProfile: 'generic', importedAt: 2, importStatus: 'complete',
        totalPages: pages, fetchedPages: pages, volumeStarts: [1], hadithCollection: null,
      }],
      pages: Array.from({ length: pages }, (_, i) => ({
        id: `${SECOND_BOOK}:p${i + 1}`, bookId: SECOND_BOOK, pageIndex: i + 1, volume: 1, printPage: i + 1, rawHtml: '', fetchedAt: 1,
      })),
      blocks: Array.from({ length: SECOND_BLOCKS }, (_, i) => ({
        id: id(i), bookId: SECOND_BOOK, pageId: `${SECOND_BOOK}:p${Math.floor(i / PER_PAGE) + 1}`, order: i, type: 'body',
        text: textOf(i), normalized: textOf(i), contentHash: `s${i}`, hadithNumber: null, tocNodeId: null, spans: [], anchor: null,
      })),
      positions: [{ bookId: SECOND_BOOK, blockOrder: SECOND_POSITION, updatedAt: 1 }],
    });
    await page.evaluate((book) => { location.hash = `#/read/${encodeURIComponent(book)}`; }, SECOND_BOOK);
    await page.locator(`[data-block-id^="${SECOND_BOOK}:"]`).first().waitFor({ timeout: 10_000 });
    await page.waitForFunction(() => window.scrollY > 1000, null, { timeout: 10_000 }).catch(() => {});
    await settle(page, 900);
    const top = await topBlock(page);
    const firstBookLeft = await page.locator(`[data-block-id^="${BOOK}:"]`).count();
    check(
      'a hash change to another book opens it at its own saved position',
      top !== null && Math.abs(top - SECOND_POSITION) <= 1 && firstBookLeft === 0,
      `top block ${top}, saved ${SECOND_POSITION}, first book's blocks still mounted ${firstBookLeft}`,
    );
  });

  // The divider drags are the scenarios that write the panel's width; they
  // run last (the plan's 5b): the mouse drag, the drag ended by a
  // pointercancel, then the finger's.
  await scenario(browser, base, profile, 'the divider, dragged with a mouse', async (page) => {
    const divider = page.getByRole('separator', { name: 'Resize card panel' });
    const drag = async (to) => {
      const box = await divider.boundingBox();
      const from = { x: box.x + box.width / 2, y: box.y + 200 };
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      const during = await page.evaluate(() => document.body.style.userSelect);
      await page.mouse.move(to, from.y, { steps: 8 });
      await page.mouse.up();
      await settle(page, 400);
      const after = await page.evaluate(() => document.body.style.userSelect);
      return { from: Math.round(from.x), to, during, after, ...(await panelState(page)), stored: (await storedSettings(page))?.panelWidth ?? null };
    };
    const width = await page.evaluate(() => window.innerWidth);
    const start = (await panelState(page)).aside;
    // 60 px to the right: narrower by the drag. (It was 120 px; from the 384 px
    // ceiling of the UI feedback plan's step 2a, 120 px would cross
    // PANEL_MIN_WIDTH, and the clamp, not the pointer, would decide the width.
    // To the left first, as the plan put it, cannot widen it here: 960 px is
    // already at the clamp's ceiling, PANEL_MAX_SHARE of the screen: 40%,
    // 384 px, since the UI feedback plan's step 2a; 45% and 432 px before it.)
    const narrower = await drag(Math.round((await divider.boundingBox()).x + 3 + 60));
    check(
      'dragging the divider 60 px right narrows the panel to the pointer, and stores that width',
      narrower.aside === width - narrower.to && Math.abs(start - narrower.aside - 60) <= 6 && narrower.stored === narrower.aside,
      `panel ${start} → ${narrower.aside} (pointer at ${narrower.to}), stored ${narrower.stored}`,
    );
    // Far to the left: held at the clamp's ceiling, in the panel and in the setting.
    const wider = await drag(200);
    check(
      `  dragged far left it stops at the clamp (${PANEL_MAX_SHARE * 100}% of the screen), and stores the clamped width`,
      wider.aside === Math.floor(width * PANEL_MAX_SHARE) && wider.stored === wider.aside,
      `panel ${wider.aside}, stored ${wider.stored}`,
    );
    check(
      '  and text selection is off during each drag and back on after',
      narrower.during === 'none' && wider.during === 'none' && narrower.after === '' && wider.after === '',
      `during ${JSON.stringify([narrower.during, wider.during])}, after ${JSON.stringify([narrower.after, wider.after])}`,
    );
  });

  // A drag that ends in pointercancel (FOUND_ISSUES 27) — what a browser sends
  // when it takes a finger drag for itself. The cancel is dispatched on the
  // window by hand, so it comes at a known point of the drag on every run: it
  // must stop the drag where it got to, store that width, and turn text
  // selection back on, and the moves after it must not resize the panel.
  // Until the drag ends nothing is stored: every pointermove used to write the
  // whole settings row.
  await scenario(browser, base, profile, 'a divider drag that ends in pointercancel', async (page) => {
    const divider = page.getByRole('separator', { name: 'Resize card panel' });
    const box = await divider.boundingBox();
    const from = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + 200) };
    const start = (await panelState(page)).aside;
    const storedAtStart = (await storedSettings(page))?.panelWidth ?? null;
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 60, from.y, { steps: 4 });
    await settle(page, 300);
    const during = { aside: (await panelState(page)).aside, stored: (await storedSettings(page))?.panelWidth ?? null };
    await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 })));
    await settle(page, 300);
    const cancelled = {
      aside: (await panelState(page)).aside,
      stored: (await storedSettings(page))?.panelWidth ?? null,
      userSelect: await page.evaluate(() => document.body.style.userSelect),
    };
    // The button is still down in Playwright's mouse: these are moves of a
    // pointer the page has been told is cancelled.
    await page.mouse.move(from.x + 120, from.y, { steps: 4 });
    await settle(page, 300);
    const afterMoves = (await panelState(page)).aside;
    await page.mouse.up();
    await settle(page, 300);
    const detail = `panel ${start} → ${during.aside} during, ${cancelled.aside} at the cancel, ${afterMoves} after more moves; stored ${storedAtStart} → ${during.stored} during, ${cancelled.stored} at the cancel; user-select ${JSON.stringify(cancelled.userSelect)}`;
    check(
      'a divider drag stores its width only when it ends',
      during.aside < start && during.stored === storedAtStart,
      detail,
    );
    check(
      '  a pointercancel ends it where it got to: the width stored, text selection back on',
      cancelled.aside === during.aside && cancelled.stored === during.aside && cancelled.userSelect === '',
      detail,
    );
    check(
      '  and moves after the cancel leave the panel alone',
      afterMoves === cancelled.aside,
      detail,
    );
  });

  // A divider drag belongs to the pointer that started it (FOUND_ISSUES 50).
  // While the mouse drags the divider, a second pointer's events arrive —
  // dispatched by hand, so they come at known points of the drag on every
  // run: a pointerdown on the divider, a pointermove far to the left, and a
  // pointerup. None may move the panel or end the drag; the mouse's own
  // moves then still resize it, and its release stores the width. On the old
  // code the second pointer's move resized the panel to where it was and its
  // pointerup ended the drag.
  await scenario(browser, base, profile, 'a second pointer during a divider drag', async (page) => {
    const divider = page.getByRole('separator', { name: 'Resize card panel' });
    const box = await divider.boundingBox();
    const from = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + 200) };
    const start = (await panelState(page)).aside;
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 60, from.y, { steps: 4 });
    await settle(page, 200);
    const during = (await panelState(page)).aside;
    const other = (type, clientX) => page.evaluate(({ type, clientX, y }) => {
      const event = new PointerEvent(type, { pointerId: 7, pointerType: 'touch', isPrimary: false, clientX, clientY: y, bubbles: true });
      const target = type === 'pointerdown' ? document.querySelector('[role="separator"]') : window;
      target.dispatchEvent(event);
    }, { type, clientX, y: from.y });
    await other('pointerdown', from.x);
    await other('pointermove', 200);
    await settle(page, 200);
    const afterOtherMove = (await panelState(page)).aside;
    await other('pointerup', 200);
    await settle(page, 200);
    const afterOtherUp = {
      aside: (await panelState(page)).aside,
      userSelect: await page.evaluate(() => document.body.style.userSelect),
    };
    await page.mouse.move(from.x + 100, from.y, { steps: 4 });
    await settle(page, 200);
    const afterMouseMove = (await panelState(page)).aside;
    await page.mouse.up();
    await settle(page, 300);
    const released = {
      aside: (await panelState(page)).aside,
      stored: (await storedSettings(page))?.panelWidth ?? null,
      userSelect: await page.evaluate(() => document.body.style.userSelect),
    };
    const detail = `panel ${start} → ${during} in the drag, ${afterOtherMove} after the other pointer's move, ${afterOtherUp.aside} after its pointerup (user-select ${JSON.stringify(afterOtherUp.userSelect)}), ${afterMouseMove} after the mouse moved on, ${released.aside} released; stored ${released.stored}, user-select ${JSON.stringify(released.userSelect)}`;
    check(
      "a second pointer's move and release during a divider drag neither move the panel nor end the drag",
      during < start && afterOtherMove === during && afterOtherUp.aside === during && afterOtherUp.userSelect === 'none',
      detail,
    );
    check(
      '  and the dragging pointer then still resizes it, and its release stores the width',
      afterMouseMove < during && released.aside === afterMouseMove && released.stored === released.aside && released.userSelect === '',
      detail,
    );
  });

  // Leaving the reader in the middle of a divider drag (FOUND_ISSUES 51):
  // the drag starts with the mouse, and with the button still down the hash
  // changes to the Library, which unmounts the reader. Text selection must be
  // back on on the next screen, and the width the drag reached stored. On
  // the old code `user-select` stayed "none" until a reload, and the width
  // was lost.
  await scenario(browser, base, profile, 'leaving the reader in the middle of a divider drag', async (page) => {
    const divider = page.getByRole('separator', { name: 'Resize card panel' });
    const box = await divider.boundingBox();
    const from = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + 200) };
    const start = (await panelState(page)).aside;
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 80, from.y, { steps: 4 });
    await settle(page, 200);
    const during = {
      aside: (await panelState(page)).aside,
      userSelect: await page.evaluate(() => document.body.style.userSelect),
    };
    await page.evaluate(() => { location.hash = '#/'; });
    await page.waitForFunction(() => document.querySelector('[data-block-id]') === null, null, { timeout: 10_000 });
    await settle(page, 400);
    const left = {
      userSelect: await page.evaluate(() => document.body.style.userSelect),
      stored: (await storedSettings(page))?.panelWidth ?? null,
    };
    await page.mouse.up();
    const detail = `panel ${start} → ${during.aside} in the drag (user-select ${JSON.stringify(during.userSelect)}); after leaving, user-select ${JSON.stringify(left.userSelect)}, stored width ${left.stored}`;
    check(
      'leaving the reader mid-drag turns text selection back on',
      during.userSelect === 'none' && left.userSelect === '',
      detail,
    );
    check(
      '  and stores the width the drag reached',
      during.aside < start && left.stored === during.aside,
      detail,
    );
  });

  // Reported (Phase 5 plan, Design §1.2): what Chromium's touch emulation
  // does with the divider. Until FOUND_ISSUES 27 was fixed the divider had no
  // touch-action and its window listeners ignored pointercancel, so the
  // browser took the drag part way and left it switched on: the report read
  // after 405, userSelect "none", and a stray mouse move resized the panel to
  // 300. Now the line shows what the fixed divider does, and its tail is
  // judged below. Only the tablet can say what a real finger does (the plan's
  // M, item 3).
  await scenario(browser, base, profile, 'the divider, dragged with a finger', async (page, context) => {
    const divider = page.getByRole('separator', { name: 'Resize card panel' });
    const box = await divider.boundingBox();
    const from = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + 200) };
    const before = (await panelState(page)).aside;
    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] });
    for (let i = 1; i <= 8; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + 15 * i, y: from.y }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await settle(page, 400);
    const after = await panelState(page);
    const userSelect = await page.evaluate(() => document.body.style.userSelect);
    const stored = (await storedSettings(page))?.panelWidth ?? null;
    // A plain mouse move over the text, no button held.
    await page.mouse.move(700, 300);
    await page.mouse.move(720, 320);
    await settle(page, 400);
    const afterStrayMove = (await panelState(page)).aside;
    console.log(`  report: ${JSON.stringify({ fingerDrag: { from: from.x, to: from.x + 120, before, after: after.aside, userSelect, storedWidth: stored, afterStrayMouseMove: afterStrayMove } })}`);
    // Judged since FOUND_ISSUES 27 was fixed: however far the finger got, the
    // drag is over once it ends — selection back on, and a stray mouse move
    // does not resize the panel. How far a real finger gets is the tablet's
    // to say.
    check(
      'after a finger drag on the divider, text selection is back on and a stray mouse move leaves the panel alone',
      userSelect === '' && afterStrayMove === after.aside,
      `user-select ${JSON.stringify(userSelect)}, panel ${after.aside} → ${afterStrayMove} after the stray move`,
    );
  });
}

/**
 * A long book for the rotation scenario: FOUND_ISSUES 252 grows with the
 * number of blocks above the reader, and its paragraphs run from one line to
 * most of a screen, as a commentary's do.
 */
const LONG_BLOCKS = 12_000;
const longTextOf = (index) =>
  `الفقرة ${index}: إنما الأعمال بالنيات. ${'وفيه بيان لما سبق من القول. '.repeat((index * 7) % 23)}`;

/** The block under the header's lower edge, and how much of it has gone by. */
async function readingPlace(page) {
  return page.evaluate(() => {
    const edge = document.querySelector('header').getBoundingClientRect().bottom;
    for (const item of document.querySelectorAll('[data-index]')) {
      const rect = item.getBoundingClientRect();
      // The same two pixels BlockList allows before a block counts as read.
      if (rect.top > edge + 2 || rect.bottom <= edge + 2) continue;
      return {
        index: Number(item.getAttribute('data-index')),
        gone: Math.round(((edge - rect.top) / rect.height) * 100) / 100,
      };
    }
    return null;
  });
}

/**
 * The screen turned, and turned back, deep in a long book (FOUND_ISSUES 252):
 * the block being read stays under the header, as far through as it was, in
 * Study and in Reading mode. Then again after a jump, and with a
 * scroll by hand right after it.
 */
async function rotationKeepsPlace(page, profile) {
  const { width, height } = profile.options.viewport;
  const same = (was, is) => was !== null && is !== null && was.index === is.index && Math.abs(was.gone - is.gone) <= 0.06;
  for (const mode of ['study', 'reading']) {
    await page.evaluate(
      ({ book, mode }) => localStorage.setItem(`shamela-reader.reading-mode.${book}`, mode),
      { book: BOOK, mode },
    );
    await page.reload();
    await page.locator('[data-index]').first().waitFor();
    // The saved position is restored first, later in a book this long.
    await settle(page, 1500);
    for (const share of [0.25, 0.8]) {
      await page.evaluate((share) => window.scrollTo(0, Math.round(document.scrollingElement.scrollHeight * share)), share);
      await settle(page);
      const before = await readingPlace(page);
      await page.setViewportSize({ width: height, height: width });
      await settle(page, 900);
      const turned = await readingPlace(page);
      const edges = await contiguity(page);
      await page.setViewportSize({ width, height });
      await settle(page, 900);
      const back = await readingPlace(page);
      check(
        `${mode}: the screen turned and turned back at ${share * 100}% of the book keeps the block being read`,
        same(before, turned) && same(before, back) && edges.worst <= 1,
        JSON.stringify({ before, turned, back, edges }),
      );
    }
  }

  // The width changed in quick steps, as a dragged panel or window edge does:
  // a step that arrives while the last one's scroll is still settling must
  // measure the rows all the same, or they are left with gaps between them.
  for (const [share, by, wait] of [[0.25, 20, 40], [0.5, 4, 16]]) {
    await page.evaluate((share) => window.scrollTo(0, Math.round(document.scrollingElement.scrollHeight * share)), share);
    await settle(page);
    const before = await readingPlace(page);
    for (let narrower = by; narrower <= 260; narrower += by) {
      await page.setViewportSize({ width: width - narrower, height });
      await page.waitForTimeout(wait);
    }
    await settle(page, 900);
    const narrowed = await readingPlace(page);
    const edges = await contiguity(page);
    await page.setViewportSize({ width, height });
    await settle(page, 900);
    const back = await readingPlace(page);
    check(
      `narrowed by 260 px in steps of ${by} px: no gaps, and the block being read stays`,
      same(before, narrowed) && same(before, back) && edges.worst <= 1,
      JSON.stringify({ before, narrowed, back, edges }),
    );
  }

  // Turned in the same moment as a jump: the jump's block wins, not the block
  // that was being read before it.
  await jumpToPrinted(page, pageOf(9000), 0);
  await page.setViewportSize({ width: height, height: width });
  await settle(page, 900);
  const jumped = await readingPlace(page);
  await page.setViewportSize({ width, height });
  await settle(page, 900);
  const jumpedBack = await readingPlace(page);
  check(
    'a jump to a page, the screen turned after it and turned back: still at that page',
    jumped?.index === 9000 && jumpedBack?.index === 9000,
    JSON.stringify({ jumped, jumpedBack }),
  );

  // Scrolled by hand right after turning: the reader's own scroll is not undone.
  await page.setViewportSize({ width: height, height: width });
  await page.waitForTimeout(100);
  await page.mouse.move(200, 300);
  await page.mouse.wheel(0, 3000);
  await settle(page, 900);
  const wheeled = await readingPlace(page);
  check('scrolled right after turning: the scroll stands', wheeled !== null && wheeled.index > 9002, JSON.stringify(wheeled));
}

async function portraitControls(browser, base, profile) {
  await textWidthScenarios(browser, base, profile);

  await scenario(browser, base, profile, 'the cards sheet opens and closes', async (page) => {
    await page.evaluate(() => window.scrollTo(0, 5000));
    await settle(page);
    const scrolled = await page.evaluate(() => Math.round(window.scrollY));
    await page.getByRole('button', { name: /^▲ Cards/ }).tap();
    await settle(page, 400);
    const open = await page.evaluate(() => {
      const sheet = document.querySelector('div.sticky.bottom-0 > div');
      return {
        height: sheet ? Math.round(sheet.getBoundingClientRect().height) : null,
        bottom: sheet ? Math.round(sheet.getBoundingClientRect().bottom) : null,
        scrollY: Math.round(window.scrollY),
        viewport: window.innerHeight,
      };
    });
    check(
      'the handle opens a sheet 55% of the screen tall at its bottom, and the page does not scroll',
      open.height === Math.round(open.viewport * 0.55) && Math.abs(open.bottom - open.viewport) <= 1 && open.scrollY === scrolled,
      `${JSON.stringify(open)}, scrollY before ${scrolled}`,
    );
    // Tapped only if the sheet opened, so a handle that does nothing fails here too.
    const hide = page.getByRole('button', { name: '▼ Hide cards' });
    if ((await hide.count()) === 1) await hide.tap();
    await settle(page, 400);
    const closed = await page.evaluate(() => ({
      sheet: document.querySelector('div.sticky.bottom-0 > div') !== null,
      scrollY: Math.round(window.scrollY),
    }));
    const handle = await page.getByRole('button', { name: /^▲ Cards/ }).count();
    check(
      '  and tapped again closes it, the page still where it was',
      open.height !== null && !closed.sheet && handle === 1 && closed.scrollY === scrolled,
      `${JSON.stringify(closed)}, handle ${handle}`,
    );
  });

  // The handle counts every card kind the sheet lists (FOUND_ISSUES 28), as
  // the landscape edge tab does: the controls seed has two translation cards,
  // and one note is added here, so a handle counting translations alone says 2.
  await scenario(browser, base, profile, 'the sheet handle counts notes too', async (page) => {
    await putRows(page, 'seeding a note', {
      marks: [{
        id: 'mark-note', bookId: BOOK, startBlockId: blockId(NOTE_BLOCK), startOffset: 0,
        endBlockId: blockId(NOTE_BLOCK), endOffset: textOf(NOTE_BLOCK).length, kind: 'skip', scope: 'block',
        note: 'A placeholder note, not from a real book.', createdAt: 1 + NOTE_BLOCK, collapsed: false,
      }],
    });
    await page.reload();
    await page.locator(`[data-block-id="${blockId(0)}"]`).waitFor();
    await settle(page);
    const handle = page.getByRole('button', { name: /^▲ Cards/ });
    const text = (await handle.count()) === 1 ? (await handle.innerText()).trim() : null;
    check('the sheet handle counts translations and notes alike', text === '▲ Cards (3)', `handle ${JSON.stringify(text)}`);
  });

  await scenario(browser, base, profile, 'a margin marker opens a popover', async (page) => {
    await jumpToPrinted(page, pageOf(MARKER_BLOCK));
    await page.locator(`[data-index="${MARKER_BLOCK}"] button[aria-label="Open translation"]`).tap();
    const popover = page.locator('[role="dialog"]', { hasText: `Paragraph ${MARKER_BLOCK}: a placeholder translation` });
    const opened = await popover.waitFor({ timeout: 5000 }).then(() => true, () => false);
    const title = opened ? (await popover.locator('.text-\\[11px\\].font-medium').first().innerText()).trim() : null;
    check('tapping a marker opens its card in a popover', opened && title === 'Translation', `title ${JSON.stringify(title)}`);
  });

  await scenario(browser, base, profile, 'the read-mark ↑ ↓', readMarkJumps);
  await scenario(browser, base, profile, 'the read-mark ↓ in turn from the top', readMarkSequence);
  await scenario(browser, base, profile, 'read marks near the ends of the book count as reached', readMarkEdges);
  await scenario(browser, base, profile, 'a read mark under the open cards sheet is not on screen', readMarkUnderSheet);
  await scenario(browser, base, profile, 'a centred jump lands at the middle below the header', (page) => centredJump(page, CENTRED_MAX_JUMPS_PORTRAIT));
  await scenario(browser, base, profile, 'double-tap opens the dictionary', doubleTap);
  await scenario(browser, base, profile, 'Reading mode: text selects, the quick translation does not, no margin marking, double-tap looks up', readingGestures);
  await scenario(browser, base, profile, 'Reading mode: an open quick translation is measured, and jumps still land', readingInline);
  await scenario(browser, base, profile, "Reading mode: a tap on a verse opens its paragraph, the chip its sheet", (page) => readingVerse(page, base));
  await searchPageScenarios(browser, base, profile);
  await scenario(browser, base, profile, ROTATION, (page) => rotationKeepsPlace(page, profile), longBook);
  await scenario(browser, base, profile, LINKED, (page) => linkedBlock(page, profile));
  await scenario(browser, base, profile, CONTENTS, (page) => contentsDrawer(page, base));
  await scenario(browser, base, profile, REOPENED, (page, context) => reopenedKeepsPlace(page, base, context));
}

const BROWSER = process.env.VERIFY_BROWSER ?? 'chromium';
const ENGINES = { chromium, webkit };
if (!ENGINES[BROWSER]) {
  console.error(`VERIFY_BROWSER is chromium or webkit, not ${JSON.stringify(BROWSER)}`);
  process.exit(2);
}
// WebKit runs the Reading-mode subset only (docs/plans/selection.md, Design 1:
// "S, and the Reading-mode subset of R"), and is reported, never gated on.
const WEBKIT_REPORT = BROWSER !== 'chromium';
const ONLY = process.env.VERIFY_ONLY ?? (WEBKIT_REPORT ? 'Reading mode' : '');

const own = process.env.VERIFY_URL
  ? null
  : await preview({ preview: { port: 4175, strictPort: false }, logLevel: 'warn' });
const base = process.env.VERIFY_URL ?? own.resolvedUrls.local[0];
const shots = process.env.SCREENSHOT_DIR;

if (WEBKIT_REPORT) console.log(`${BROWSER}: the Reading-mode scenarios, report only, never gating`);
const browser = await ENGINES[BROWSER].launch();
try {
  if (!ONLY) await runProfile(
    browser, base, 'Touch tablet, landscape 960×600',
    { viewport: { width: 960, height: 600 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
    'beside', shots && `${shots}/landscape-960x600-selection.png`,
  );
  if (!ONLY) await runProfile(
    browser, base, 'Touch tablet, portrait 600×960',
    { viewport: { width: 600, height: 960 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
    'sheet', shots && `${shots}/portrait-600x960-selection.png`,
  );
  if (!process.env.REPORT_ONLY) {
    console.log('\n=== The reader\'s controls, landscape 960×600 (each in a fresh context) ===');
    await landscapeControls(browser, base, {
      short: 'landscape',
      options: { viewport: { width: 960, height: 600 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
    });
    console.log('\n=== The reader\'s controls, portrait 600×960 (each in a fresh context) ===');
    await portraitControls(browser, base, {
      short: 'portrait',
      options: { viewport: { width: 600, height: 960 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
    });
  }
} finally {
  step('closing the browser');
  await within(60_000, 'closing the browser', browser.close());
  step('closing the preview server');
  await within(60_000, 'closing the preview server', own ? own.close() : Promise.resolve());
}

const passed = failures === 0 && checks > 0;
const filter = ONLY ? ` (only scenarios matching ${JSON.stringify(ONLY)})` : '';
if (WEBKIT_REPORT) {
  console.log(`\nREPORT (${BROWSER}, report only, not gating) — ${checks - failures}/${checks} checks passed${filter}\n`);
  process.exit(0);
}
console.log(`\n${passed ? 'PASS' : 'FAIL'} — ${checks - failures}/${checks} checks passed${filter}\n`);
process.exit(passed ? 0 : 1);
