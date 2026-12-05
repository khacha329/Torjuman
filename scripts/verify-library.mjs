// The Library's arrangement — pins, drag to reorder, Move earlier / Move
// later, folders — checked in a real browser on the tablet's two sizes and a
// desktop.
//
//   npm run verify:library
//   VERIFY_URL=http://localhost:4173/ node scripts/verify-library.mjs   (against a running build)
//
// Added with lane UI-2. What it drives, on each profile, through the real
// screen and nothing else (no test hook in the app): six synthetic books
// written straight into IndexedDB, then
//   - the order before anything is arranged: newest import first, no headings,
//     and on each card Pin and ⋯ only (the Move up / Move down arrows went
//     when drag came, step 4c);
//   - Pin to top from a card's button, and the Pinned heading it brings;
//   - a drag that moves a book one place later, and the rows it stores;
//   - a long press on a card's TITLE (touch on the tablets, a held mouse on
//     the desktop), let go without moving: the menu opens, the press does not
//     open the book, Move later is disabled on the last book, and the menu's
//     Move earlier and Move later move it;
//   - New folder; filing two books in it, one from the ⋯ button's menu and one
//     from a long press; Rename; collapse, a reload (it stays collapsed), and
//     open again;
//   - the book deleted from the Library and imported again (its `books` row
//     written afresh, with a newer import time): it comes back in its folder,
//     in its place, because the arrangement is keyed by Shamela ID and not
//     on the Book;
//   - Delete folder: its books move to the top of Unfiled, the folder is
//     gone, no book is deleted;
//   - Unpin, which sends the book back to the top of Unfiled;
//   - Pin on one book and the menu's Move later on another pressed back to
//     back, before the first write has been read back: both must land;
//   - drag to reorder (docs/plans/ui-feedback.md, steps 4b and 4c), with raw CDP
//     touches held 700 ms on the tablets and the mouse with no hold on the
//     desktop: a book dropped on the right half of another lands after it,
//     on the left half before it (the row's direction, with the second card
//     of a row as the target); a quick swipe that starts on a card scrolls
//     the box and moves nothing (a mouse wheel on the desktop); a drag ended
//     by touchCancel or Escape writes nothing; a drag held at the box's
//     bottom edge scrolls it; a drop into an empty folder, among a folder's
//     books (at the drop place), from a folder into Pinned (pinned there, its
//     folder kept, so Unpin later sends it home), onto a collapsed folder's
//     heading while the folder holds another book (stored at its top, before
//     that book), out of Pinned (unpinned, where it was dropped), and out of
//     a folder into Unfiled; and a tap or click on a title still opens the
//     book.
// Every step checks the order the screen shows, section by section, and the
// steps that store something check the rows in `bookPlacements` and
// `libraryFolders` with raw IndexedDB.
//
// Screenshots of the arranged states go to .verify/library/<profile>/ (gitignored).
// The books are synthetic (their titles are "كتاب تجريبي" and a number), so
// the screenshots may be published with a PR.
//
// What it does not see: share mode. The shared route renders the reader
// alone, never the Library, so there is no Library to look at there; the
// controls are hidden under `useReadOnly()` and ShareStorageAdapter ignores
// the writes, both checked by reading (and the second by check D).

import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { preview } from 'vite';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, '.verify/library');
const IDS = [880001, 880002, 880003, 880004, 880005, 880006];
const T0 = 1_772_000_000_000;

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

function bookRow(shamelaId, importedAt) {
  const n = IDS.indexOf(shamelaId) + 1;
  const complete = shamelaId !== 880002;
  return {
    id: `shamela-${shamelaId}`, shamelaId, title: `كتاب تجريبي ${n}`, author: 'مؤلف تجريبي',
    publisher: '', edition: '', volumeCount: 1, category: '', structureProfile: 'generic',
    importedAt, importStatus: complete ? 'complete' : 'in-progress', totalPages: 10,
    fetchedPages: complete ? 10 : 4, volumeStarts: [1], hadithCollection: null, role: 'reading',
  };
}

/** Raw IndexedDB in the page: put rows, read a store, delete a key. */
async function idb(page, op, store, arg) {
  return page.evaluate(
    async ({ op, store, arg }) => {
      const db = await new Promise((ok, fail) => {
        const request = indexedDB.open('shamela-reader');
        request.onsuccess = () => ok(request.result);
        request.onerror = () => fail(request.error);
      });
      try {
        const tx = db.transaction(store, op === 'all' ? 'readonly' : 'readwrite');
        const os = tx.objectStore(store);
        const result = await new Promise((ok, fail) => {
          const request = op === 'all' ? os.getAll() : op === 'put' ? null : os.delete(arg);
          if (op === 'put') {
            for (const row of arg) os.put(row);
            tx.oncomplete = () => ok(undefined);
            tx.onerror = () => fail(tx.error);
            return;
          }
          request.onsuccess = () => ok(request.result);
          request.onerror = () => fail(request.error);
        });
        return result;
      } finally {
        db.close();
      }
    },
    { op, store, arg },
  );
}

/** What the screen shows: each section's label and its books, in order. */
async function layout(page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('section')).map((section) => [
      section.getAttribute('aria-label'),
      Array.from(section.querySelectorAll('[data-book-card]')).map((card) => Number(card.dataset.bookCard)),
    ]),
  );
}

/** Waits up to 5 s for the layout, then checks it either way. */
async function expectLayout(page, label, expected) {
  const deadline = Date.now() + 5000;
  let actual = await layout(page);
  while (JSON.stringify(actual) !== JSON.stringify(expected) && Date.now() < deadline) {
    await page.waitForTimeout(100);
    actual = await layout(page);
  }
  check(label, actual, expected);
}

async function placements(page) {
  const rows = await idb(page, 'all', 'bookPlacements');
  return rows
    .map((row) => [row.shamelaId, row.pinned, row.position, row.folderId === null ? null : 'folder'])
    .sort((a, b) => a[0] - b[0]);
}

function card(page, shamelaId) {
  return page.locator(`[data-book-card="${shamelaId}"]`);
}

async function runProfile(browser, base, name, contextOptions) {
  console.log(`\n=== ${name} ===`);
  const touch = Boolean(contextOptions.hasTouch);
  const dir = join(OUT, name.replace(/[^a-z0-9]+/gi, '-').toLowerCase());
  mkdirSync(dir, { recursive: true });
  const context = await browser.newContext({ ...contextOptions, serviceWorkers: 'block', locale: 'en-US' });
  const page = await context.newPage();
  page.on('pageerror', (error) => {
    failures++;
    console.log(`  FAIL  pageerror: ${error.message}`);
  });
  page.on('dialog', (dialog) => void dialog.accept());
  // Nothing leaves the machine.
  await page.route((url) => !url.href.startsWith(base), (route) => route.abort());
  const shot = (file) => page.screenshot({ path: join(dir, `${file}.png`) });
  const press = (locator) => (touch ? locator.tap() : locator.click());

  /** The Library's scroll box: its scrollTop, or scrolled to a place. */
  const scrollTop = () => page.evaluate(() => document.querySelector('.flex-1.overflow-auto').scrollTop);
  const scrollBoxTo = (top) =>
    page.evaluate((top) => document.querySelector('.flex-1.overflow-auto').scrollTo(0, top), top);

  /** The point at fractions (fx, fy) of an element's box, in the viewport. */
  const pointIn = async (locator, fx = 0.5, fy = 0.5) => {
    const box = await locator.boundingBox();
    return { x: box.x + box.width * fx, y: box.y + box.height * fy };
  };

  /**
   * Scrolls the box so the middle of two elements sits at its centre, so a
   * drag from one to the other starts and ends clear of the edges, where the
   * box would scroll under the pointer.
   */
  const bringIntoView = async (a, b) => {
    const pa = await pointIn(a);
    const pb = await pointIn(b);
    await page.evaluate((middle) => {
      const box = document.querySelector('.flex-1.overflow-auto');
      const rect = box.getBoundingClientRect();
      box.scrollTop += middle - (rect.top + rect.height / 2);
    }, (pa.y + pb.y) / 2);
    await page.waitForTimeout(100);
  };

  /**
   * Drags from the centre of `from` to `to` (a point, or a function giving
   * one once the box has been scrolled): on the tablets a raw CDP touch held
   * 700 ms and then moved in steps, on the desktop the mouse moved in steps
   * with no hold. `during` runs before the end; `end` is 'drop' or 'cancel'
   * (touchCancel on the tablets, Escape on the desktop).
   */
  const drag = async (from, to, { during, end = 'drop', hold = true, start: given } = {}) => {
    const start = given ?? (await pointIn(from));
    const goal = typeof to === 'function' ? await to() : to;
    const steps = 12;
    const at = (i) => ({
      x: start.x + ((goal.x - start.x) * i) / steps,
      y: start.y + ((goal.y - start.y) * i) / steps,
    });
    if (touch) {
      const cdp = await context.newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
      await page.waitForTimeout(hold ? 700 : 30);
      for (let i = 1; i <= steps; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at(i)] });
        await page.waitForTimeout(16);
      }
      if (during) await during();
      await cdp.send('Input.dispatchTouchEvent', {
        type: end === 'cancel' ? 'touchCancel' : 'touchEnd',
        touchPoints: [],
      });
      await cdp.detach();
    } else {
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      for (let i = 1; i <= steps; i++) {
        await page.mouse.move(at(i).x, at(i).y);
        await page.waitForTimeout(16);
      }
      if (during) await during();
      if (end === 'cancel') {
        await page.keyboard.press('Escape');
        await page.mouse.move(goal.x + 10, goal.y + 10);
      }
      await page.mouse.up();
    }
    await page.waitForTimeout(150);
  };

  /** Drags `from` onto a fraction of `onto`'s box, both brought into view first. */
  const dragOnto = async (from, onto, fx, fy = 0.5, options) => {
    await bringIntoView(from, onto);
    await drag(from, () => pointIn(onto, fx, fy), options);
  };

  /** Holds on the element's centre for 700 ms: a touch on the tablets, the mouse on the desktop. */
  const longPress = async (locator) => {
    // Raw touches land where they are sent: on a card below the fold, nothing.
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    if (touch) {
      const cdp = await context.newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await page.waitForTimeout(700);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdp.detach();
    } else {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.waitForTimeout(700);
      await page.mouse.up();
    }
  };

  await page.goto(base);
  await page.evaluate(() => {
    localStorage.setItem('shamela-reader.onboarded', '1');
    localStorage.setItem('shamela-reader.catalogOffered', '1');
  });
  // The app must have created the database before rows can be written to it.
  await page.waitForFunction(async () =>
    (await indexedDB.databases()).some((db) => db.name === 'shamela-reader' && db.version >= 12),
  );
  await idb(page, 'put', 'books', IDS.map((id, i) => bookRow(id, T0 + i)));
  await page.goto(`${base}#/`);
  await page.reload();
  await card(page, 880006).waitFor();

  const all = [880006, 880005, 880004, 880003, 880002, 880001];

  // ---- nothing arranged ------------------------------------------------
  await expectLayout(page, 'unarranged: one section, newest import first', [['Other books', all]]);
  check('unarranged: no heading', await page.getByRole('heading', { name: /Pinned|Unfiled|Other books/ }).count(), 0);
  check('unarranged: no card has a Move button', await page.getByRole('button', { name: /^Move/ }).count(), 0);
  check('unarranged: each card has Pin and ⋯',
    [await page.getByRole('button', { name: 'Pin to top' }).count(), await page.getByRole('button', { name: 'More' }).count()],
    [6, 6]);
  await shot('01-unarranged');

  // ---- pin -------------------------------------------------------------
  await press(card(page, 880003).getByRole('button', { name: 'Pin to top' }));
  await expectLayout(page, 'pin: the book moves to Pinned', [
    ['Pinned', [880003]],
    ['Other books', [880006, 880005, 880004, 880002, 880001]],
  ]);
  check('pin: stored', await placements(page), [[880003, true, 0, null]]);

  // ---- a drag one place later -----------------------------------------
  await dragOnto(card(page, 880006), card(page, 880005), 0.75);
  await expectLayout(page, 'drag onto the next book\'s right half: after it', [
    ['Pinned', [880003]],
    ['Other books', [880005, 880006, 880004, 880002, 880001]],
  ]);
  check('drag one place later: the section is renumbered', await placements(page), [
    [880001, false, 4, null], [880002, false, 3, null], [880003, true, 0, null],
    [880004, false, 2, null], [880005, false, 0, null], [880006, false, 1, null],
  ]);

  // ---- long press on the title: the menu, not the book ------------------
  await longPress(card(page, 880001).locator('h2'));
  const menu = page.getByRole('dialog');
  await menu.waitFor({ timeout: 3000 }).catch(() => {});
  check('long press on the title: the menu opens', await menu.isVisible(), true);
  await page.waitForTimeout(300);
  check('long press on the title: the book is not opened', await page.evaluate(() => location.hash), '#/');
  await shot('02-menu');
  check('menu: Move later disabled on the last book', await menu.getByRole('button', { name: 'Move later' }).isDisabled(), true);
  await press(menu.getByRole('button', { name: 'Move earlier' }));
  await expectLayout(page, 'menu Move earlier: moves it, the menu stays', [
    ['Pinned', [880003]],
    ['Other books', [880005, 880006, 880004, 880001, 880002]],
  ]);
  check('menu stays open after Move earlier', await menu.isVisible(), true);
  await press(menu.getByRole('button', { name: 'Move later' }));
  await expectLayout(page, 'menu Move later: moves it back', [
    ['Pinned', [880003]],
    ['Other books', [880005, 880006, 880004, 880002, 880001]],
  ]);
  await press(menu.getByRole('button', { name: 'Move earlier' }));
  await expectLayout(page, 'menu Move earlier again', [
    ['Pinned', [880003]],
    ['Other books', [880005, 880006, 880004, 880001, 880002]],
  ]);
  await press(menu.getByRole('button', { name: 'Close' }));
  check('menu closes', await menu.count(), 0);

  // ---- folders ---------------------------------------------------------
  await press(page.getByRole('button', { name: 'New folder' }));
  await page.getByRole('textbox', { name: 'Folder name' }).fill('Hadith');
  await press(page.getByRole('button', { name: 'Create folder' }));
  await expectLayout(page, 'New folder: an empty folder, then Unfiled', [
    ['Pinned', [880003]],
    ['Hadith', []],
    ['Unfiled', [880005, 880006, 880004, 880001, 880002]],
  ]);
  const folders = await idb(page, 'all', 'libraryFolders');
  check('New folder: stored', folders.map((f) => [f.name, f.collapsed]), [['Hadith', false]]);

  await press(card(page, 880004).getByRole('button', { name: 'More' }));
  await press(menu.getByRole('radio', { name: 'Hadith' }));
  await longPress(card(page, 880002).locator('dl'));
  await menu.waitFor({ timeout: 3000 }).catch(() => {});
  check('long press on the card body: the menu opens', await menu.isVisible(), true);
  await press(menu.getByRole('radio', { name: 'Hadith' }));
  await expectLayout(page, 'filed: each arrives at the top of the folder', [
    ['Pinned', [880003]],
    ['Hadith', [880002, 880004]],
    ['Unfiled', [880005, 880006, 880001]],
  ]);
  check('a book is in at most one folder: one folderId per row', (await idb(page, 'all', 'bookPlacements')).every((row) => row.folderId === null || row.folderId === folders[0].id), true);

  await press(page.getByRole('button', { name: 'Rename' }));
  await page.getByRole('textbox', { name: 'Folder name' }).fill('Ḥadīth works');
  await press(page.getByRole('button', { name: 'Save' }));
  await expectLayout(page, 'Rename: the heading follows', [
    ['Pinned', [880003]],
    ['Ḥadīth works', [880002, 880004]],
    ['Unfiled', [880005, 880006, 880001]],
  ]);
  await page.evaluate(() => document.querySelector('.overflow-auto')?.scrollTo(0, 0));
  await shot('03-arranged');

  await press(page.getByRole('button', { name: 'Ḥadīth works' }));
  await expectLayout(page, 'collapse: the folder hides its books', [
    ['Pinned', [880003]],
    ['Ḥadīth works', []],
    ['Unfiled', [880005, 880006, 880001]],
  ]);
  await page.reload();
  await card(page, 880003).waitFor();
  await expectLayout(page, 'collapse: kept over a reload', [
    ['Pinned', [880003]],
    ['Ḥadīth works', []],
    ['Unfiled', [880005, 880006, 880001]],
  ]);
  check('collapse: aria-expanded false', await page.getByRole('button', { name: 'Ḥadīth works' }).getAttribute('aria-expanded'), 'false');
  await shot('04-folder-collapsed');
  await press(page.getByRole('button', { name: 'Ḥadīth works' }));
  await expectLayout(page, 'open again', [
    ['Pinned', [880003]],
    ['Ḥadīth works', [880002, 880004]],
    ['Unfiled', [880005, 880006, 880001]],
  ]);

  // ---- a book deleted and imported again keeps its place ----------------
  await press(card(page, 880004).getByRole('button', { name: 'Delete' }));
  await expectLayout(page, 'deleted: gone from its folder', [
    ['Pinned', [880003]],
    ['Ḥadīth works', [880002]],
    ['Unfiled', [880005, 880006, 880001]],
  ]);
  check('deleted: its placement row stays', (await placements(page)).some(([id]) => id === 880004), true);
  // Imported again: a fresh `books` row, newer than every other.
  await idb(page, 'put', 'books', [bookRow(880004, T0 + 100)]);
  await page.reload();
  await card(page, 880004).waitFor();
  await expectLayout(page, 'imported again: back in its folder, in its place', [
    ['Pinned', [880003]],
    ['Ḥadīth works', [880002, 880004]],
    ['Unfiled', [880005, 880006, 880001]],
  ]);
  // Replaced in place (as a per-book file or "Add book" again rewrite the row).
  await idb(page, 'put', 'books', [{ ...bookRow(880003, T0 + 200), title: 'كتاب تجريبي 3 (نسخة أخرى)' }]);
  await page.reload();
  await card(page, 880003).waitFor();
  await expectLayout(page, 'replaced in place: still pinned', [
    ['Pinned', [880003]],
    ['Ḥadīth works', [880002, 880004]],
    ['Unfiled', [880005, 880006, 880001]],
  ]);

  // ---- delete the folder -----------------------------------------------
  await press(page.getByRole('button', { name: 'Delete folder' }));
  await expectLayout(page, 'Delete folder: its books go to the top of Unfiled', [
    ['Pinned', [880003]],
    ['Other books', [880004, 880002, 880005, 880006, 880001]],
  ]);
  check('Delete folder: no folder row left', (await idb(page, 'all', 'libraryFolders')).length, 0);
  check('Delete folder: no row names a folder', (await idb(page, 'all', 'bookPlacements')).every((row) => row.folderId === null), true);
  check('Delete folder: every book is still there', (await idb(page, 'all', 'books')).length, 6);

  // ---- unpin -----------------------------------------------------------
  await press(card(page, 880003).getByRole('button', { name: 'Unpin' }));
  await expectLayout(page, 'Unpin: back at the top of the rest', [
    ['Other books', [880003, 880004, 880002, 880005, 880006, 880001]],
  ]);

  // ---- two presses back to back --------------------------------------
  // Pin, then Move on another book before the pin has been read back. Each
  // write is computed from the stores when its turn comes; computed from
  // what was rendered, the Move renumbered its section with 880004 still
  // unpinned and wrote the pin away.
  // Both clicks in one synchronous task, so the second certainly comes before
  // any write or re-render. (Two Playwright taps run in parallel are one
  // two-finger touch, and one of them never becomes a click.) The Move is
  // the menu's Move later, since the card has no arrow now: 880005's menu is
  // opened first, and the card's Pin under its backdrop is clicked from the
  // page, which no backdrop stops.
  await press(card(page, 880005).getByRole('button', { name: 'More' }));
  await menu.waitFor({ timeout: 3000 }).catch(() => {});
  await page.evaluate(() => {
    const pinButton = document.querySelector('[data-book-card="880004"] button[aria-label="Pin to top"]');
    const later = Array.from(document.querySelectorAll('[role="dialog"] button')).find(
      (button) => button.textContent.trim() === 'Move later',
    );
    pinButton.click();
    later.click();
  });
  await expectLayout(page, 'Pin then Move later at once: both land', [
    ['Pinned', [880004]],
    ['Other books', [880003, 880002, 880006, 880005, 880001]],
  ]);
  check('Pin then Move later at once: the pin is stored', (await placements(page)).find(([id]) => id === 880004)?.[1], true);
  await press(menu.getByRole('button', { name: 'Close' }));

  // ---- drag to reorder -------------------------------------------------
  // From Pinned [880004] and Other books [880003, 880002, 880006, 880005,
  // 880001], each stored 0, 1, 2… in its section.
  const other = (ids) => [['Pinned', [880004]], ['Other books', ids]];
  const where = touch ? 'held touch' : 'mouse';
  const bar = page.locator('div.fixed.bg-accent');

  await dragOnto(card(page, 880006), card(page, 880005), 0.75, 0.5, {
    during: async () => {
      check(`drag (${where}): the drop bar is shown`, await bar.isVisible(), true);
      await shot('05-dragging');
    },
  });
  await expectLayout(page, `drag (${where}): dropped on the right half of the next book, after it`,
    other([880003, 880002, 880005, 880006, 880001]));
  check(`drag (${where}): the section is renumbered`, await placements(page), [
    [880001, false, 4, null], [880002, false, 1, null], [880003, false, 0, null],
    [880004, true, 0, null], [880005, false, 2, null], [880006, false, 3, null],
  ]);
  check(`drag (${where}): the bar is gone after the drop`, await bar.count(), 0);
  check(`drag (${where}): no menu after the drop`, await page.getByRole('dialog').count(), 0);

  // The second card of the first row (880002): its left half is before it,
  // its right half after it, in the row's direction. In portrait's single
  // column the same halves read the same way.
  await dragOnto(card(page, 880005), card(page, 880002), 0.25);
  await expectLayout(page, `drag (${where}): on the left half of a row's second card, before it`,
    other([880003, 880005, 880002, 880006, 880001]));
  await dragOnto(card(page, 880006), card(page, 880005), 0.75);
  await expectLayout(page, `drag (${where}): on the right half of a row's second card, after it`,
    other([880003, 880005, 880006, 880002, 880001]));
  const settled = [
    [880001, false, 4, null], [880002, false, 3, null], [880003, false, 0, null],
    [880004, true, 0, null], [880005, false, 1, null], [880006, false, 2, null],
  ];
  check(`drag (${where}): the row's drops are stored`, await placements(page), settled);
  const settledLayout = other([880003, 880005, 880006, 880002, 880001]);

  // A quick swipe that starts on a card is the box's scroll, not a drag.
  await scrollBoxTo(0);
  await page.waitForTimeout(100);
  const scrolledFrom = await scrollTop();
  // The first card, near its foot: on screen at every size with the box at
  // its top, and room above for the finger to travel.
  const swipeCard = card(page, 880004);
  const swipeStart = await pointIn(swipeCard, 0.5, 0.9);
  if (touch) {
    await drag(swipeCard, { x: swipeStart.x, y: swipeStart.y - 200 }, { hold: false, start: swipeStart });
  } else {
    await page.mouse.move(swipeStart.x, swipeStart.y);
    await page.mouse.wheel(0, 300);
  }
  await page.waitForTimeout(500);
  const swipe = touch ? 'swipe on a card (touch, no hold)' : 'mouse wheel over a card';
  check(`${swipe}: the box scrolls`, (await scrollTop()) > scrolledFrom, true);
  await expectLayout(page, `${swipe}: nothing moves`, settledLayout);
  check(`${swipe}: nothing is written`, await placements(page), settled);
  check(`${swipe}: no menu`, await page.getByRole('dialog').count(), 0);

  // A drag ended by the system (touchCancel) or by Escape writes nothing.
  const ender = touch ? 'touchCancel' : 'Escape';
  await dragOnto(card(page, 880003), card(page, 880006), 0.75, 0.5, { end: 'cancel' });
  await expectLayout(page, `drag ended by ${ender}: nothing moves`, settledLayout);
  check(`drag ended by ${ender}: nothing is written`, await placements(page), settled);
  check(`drag ended by ${ender}: no menu, no bar`,
    [await page.getByRole('dialog').count(), await bar.count()], [0, 0]);

  // Held at the box's bottom edge, the drag scrolls the box.
  await scrollBoxTo(0);
  await page.waitForTimeout(100);
  const edge = await page.evaluate(() => {
    const rect = document.querySelector('.flex-1.overflow-auto').getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.bottom - 8 };
  });
  let autoscrolled = 0;
  await drag(card(page, 880004), edge, {
    end: 'cancel',
    during: async () => {
      const before = await scrollTop();
      await page.waitForTimeout(800);
      autoscrolled = (await scrollTop()) - before;
    },
  });
  check('drag held at the bottom edge: the box scrolls', autoscrolled > 0, true);
  check('drag held at the bottom edge, then ended: nothing is written', await placements(page), settled);

  // Across sections (Q13, Q17).
  await scrollBoxTo(0);
  await press(page.getByRole('button', { name: 'New folder' }));
  await page.getByRole('textbox', { name: 'Folder name' }).fill('Drop');
  await press(page.getByRole('button', { name: 'Create folder' }));
  await expectLayout(page, 'drag across sections: an empty folder', [
    ['Pinned', [880004]], ['Drop', []], ['Unfiled', [880003, 880005, 880006, 880002, 880001]],
  ]);
  const dropHeading = page.getByRole('button', { name: 'Drop', exact: true });
  await dragOnto(card(page, 880003), page.locator('section[aria-label="Drop"] p'), 0.5);
  await expectLayout(page, `drag (${where}) into an empty folder: filed`, [
    ['Pinned', [880004]], ['Drop', [880003]], ['Unfiled', [880005, 880006, 880002, 880001]],
  ]);
  await dragOnto(card(page, 880005), card(page, 880003), 0.75);
  await expectLayout(page, `drag (${where}) into a folder: filed at the drop place`, [
    ['Pinned', [880004]], ['Drop', [880003, 880005]], ['Unfiled', [880006, 880002, 880001]],
  ]);
  const dropRows = async () =>
    (await idb(page, 'all', 'bookPlacements'))
      .map((row) => [row.shamelaId, row.pinned, row.position, row.folderId === null ? null : 'Drop'])
      .sort((a, b) => a[0] - b[0]);
  const rowOf = async (id) => (await dropRows()).find(([rowId]) => rowId === id);
  // Out of a folder and into Pinned at once, before the pinned book: pinned
  // there, and its folder kept, as Pin keeps it (placeBook's Pinned branch).
  await dragOnto(card(page, 880005), card(page, 880004), 0.25);
  await expectLayout(page, `drag (${where}) from a folder into Pinned: pinned at the drop place`, [
    ['Pinned', [880005, 880004]], ['Drop', [880003]], ['Unfiled', [880006, 880002, 880001]],
  ]);
  check(`drag (${where}) into Pinned: stored pinned, first, its folder kept`,
    [await rowOf(880005), await rowOf(880004)],
    [[880005, true, 0, 'Drop'], [880004, true, 1, null]]);
  // Onto the collapsed folder's heading while the folder still holds a book
  // (880003), so its top is a different place from its end: 880006 must be
  // stored before 880003.
  await press(dropHeading);
  await expectLayout(page, 'the folder collapsed', [
    ['Pinned', [880005, 880004]], ['Drop', []], ['Unfiled', [880006, 880002, 880001]],
  ]);
  await dragOnto(card(page, 880006), dropHeading, 0.5);
  await expectLayout(page, `drag (${where}) onto a collapsed folder's heading: into it`, [
    ['Pinned', [880005, 880004]], ['Drop', []], ['Unfiled', [880002, 880001]],
  ]);
  check(`drag (${where}) onto a collapsed folder's heading: stored at its top, before the book already there`,
    [await rowOf(880006), await rowOf(880003)],
    [[880006, false, 0, 'Drop'], [880003, false, 1, 'Drop']]);
  await dragOnto(card(page, 880004), card(page, 880002), 0.75);
  await expectLayout(page, `drag (${where}) out of Pinned: unpinned, where it was dropped`, [
    ['Pinned', [880005]], ['Drop', []], ['Unfiled', [880002, 880004, 880001]],
  ]);
  await press(dropHeading);
  await expectLayout(page, 'the folder opened: the heading\'s drop is at its top', [
    ['Pinned', [880005]], ['Drop', [880006, 880003]], ['Unfiled', [880002, 880004, 880001]],
  ]);
  // Out of a folder into Unfiled: unfiled, at the drop place.
  await dragOnto(card(page, 880003), card(page, 880004), 0.75);
  await expectLayout(page, `drag (${where}) out of a folder into Unfiled: unfiled at the drop place`, [
    ['Pinned', [880005]], ['Drop', [880006]], ['Unfiled', [880002, 880004, 880003, 880001]],
  ]);
  check(`drag (${where}) out of a folder: stored unfiled`, await rowOf(880003), [880003, false, 2, null]);
  // The book dragged into Pinned kept its folder, so Unpin sends it home, to
  // the folder's top (relocateBook).
  await press(card(page, 880005).getByRole('button', { name: 'Unpin' }));
  await expectLayout(page, `drag (${where}): Unpin sends a book dragged into Pinned back to its folder`, [
    ['Drop', [880005, 880006]], ['Unfiled', [880002, 880004, 880003, 880001]],
  ]);
  check(`drag (${where}) across sections: stored`, await dropRows(), [
    [880001, false, 3, null], [880002, false, 0, null], [880003, false, 2, null],
    [880004, false, 1, null], [880005, false, 0, 'Drop'], [880006, false, 1, 'Drop'],
  ]);
  await scrollBoxTo(0);
  await shot('06-dragged-across');

  // The title is still a way into the book.
  await card(page, 880002).locator('h2').scrollIntoViewIfNeeded();
  await press(card(page, 880002).locator('h2'));
  await page.waitForFunction(() => location.hash.startsWith('#/read/'), null, { timeout: 5000 }).catch(() => {});
  check(`${touch ? 'a tap' : 'a click'} on a title still opens the book`,
    await page.evaluate(() => location.hash), '#/read/shamela-880002');

  await context.close();
}

const own = process.env.VERIFY_URL
  ? null
  : await preview({ preview: { port: 4176, strictPort: false }, logLevel: 'warn' });
const base = process.env.VERIFY_URL ?? own.resolvedUrls.local[0];

const browser = await chromium.launch();
try {
  await runProfile(browser, base, 'Touch tablet, landscape 960x600', {
    viewport: { width: 960, height: 600 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  });
  await runProfile(browser, base, 'Touch tablet, portrait 600x960', {
    viewport: { width: 600, height: 960 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  });
  await runProfile(browser, base, 'Desktop', { viewport: { width: 1280, height: 800 } });
} finally {
  await browser.close();
  await own?.close();
}

console.log(`\nScreenshots in ${OUT}`);
console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'} — ${checks - failures}/${checks} checks passed\n`);
process.exit(failures === 0 ? 0 : 1);
