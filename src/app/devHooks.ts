// The dev server's side of the device harness. Loaded only by `npm run dev`.
//
// main.tsx imports this behind `if (import.meta.env.DEV)`. A build replaces
// that with `false`, so the branch and this whole module are dropped, and
// scripts/check-dev-only.mjs fails `npm run build` if anything of it (the
// `/__hashiya/` prefix, or DEV_HOOKS_MARKER) reaches `dist/`. The selection
// plan's Design 1 and step P3 (docs/plans/selection.md) say why it exists:
// DuckDuckGo on the tablet cannot be inspected, so the app reports what it
// did to the dev server it was loaded from, over `adb reverse`, and
// scripts/verify-device.mjs on the PC reads those reports back and asserts on
// them.
//
// It does four things:
//
// - Every selection-log record (services/selectionLog.ts) is POSTed to the
//   dev server's sink as it is made. The log records only while Experimental
//   features is on, as on any build.
// - `#/dev/seed/<fixture>` writes the fixture's rows through StorageAdapter,
//   turns Experimental features on, and opens the reader. This is the only
//   place that touches settings: a dev session that never opens the seed
//   route keeps whatever Experimental setting it had; one that did keeps it
//   on for that origin until it is switched off, as any setting does.
// - The first pointerdown after a load or a resize is reported as a
//   `calibrate` record, with its client position and devicePixelRatio, so the
//   harness can turn the rects below into points on the tablet's screen.
// - In a tab the seed route opened, where things are on screen (`layout`
//   records): the targets the fixture names, the selection's two ends, the
//   rail's buttons, open sheets and quick translations. Not in any other dev
//   tab, which pays nothing for it.
//
// It never reads, writes or sends an API key: the only storage it reads is
// the settings row, to set one flag in it, and the only localStorage keys it
// writes are the two setup flags and a book's Reading mode.

import * as selectionLog from '../services/selectionLog';
import { IdbStorageAdapter } from '../platform/storage/IdbStorageAdapter';
import { READING_MODE_PREFIX } from '../lib/localKeys';
import type { AppSettings } from '../types';

/**
 * scripts/check-dev-only.mjs looks for this in `dist/`: if it is ever found
 * there, this module reached a build. Used below, so it is not minified away
 * if that ever happens.
 */
export const DEV_HOOKS_MARKER = 'hashiya-dev-hooks';

const SINK = `${import.meta.env.BASE_URL}__hashiya/selection-log`;
const FIXTURE = `${import.meta.env.BASE_URL}__hashiya/fixture/`;

/** sessionStorage: the seed route opened this tab, so `layout` records are on. */
const HARNESS_KEY = 'hashiya-dev.harness';
/** sessionStorage: the fixture's targets, for `layout` records. */
const TARGETS_KEY = 'hashiya-dev.targets';
/** sessionStorage: a selection to set with setBaseAndExtent after the reload. */
const SELECT_KEY = 'hashiya-dev.select';

/** As scripts/selectionFixture.mjs builds it (DeviceFixture there). */
interface DeviceTarget {
  blockId: string;
  start: number;
  end: number;
  drawn?: boolean;
}
interface DeviceFixture {
  books: string[];
  rows: Record<string, unknown[]>;
  targets: Record<string, DeviceTarget>;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * This page load, on every record. The seed route reloads the tab, and
 * DuckDuckGo may open the seed URL in the tab already showing the reader: for
 * a moment the old page reports the reader's hash too. The harness waits for
 * a record from a page other than the one that seeded (verify-device.mjs,
 * `open`). Not an id of anything stored, so Math.random is enough.
 */
const PAGE = Math.random().toString(36).slice(2, 10);

/** Set while the seed route writes its rows, so no `layout` record is sent from a page about to reload. */
let seeding = false;

/** A record of the dev hook's own, beside the app's selection-log records. */
function post(kind: string, body: Record<string, unknown>): void {
  send({ source: 'dev', kind, at: Date.now(), ...body });
}

function send(record: Record<string, unknown>): void {
  // keepalive, so a record made just before a reload (the seed route's) still
  // arrives. Failures are dropped: diagnostics must not break the app.
  void fetch(SINK, {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ page: PAGE, ...record }),
  }).catch(() => {});
}

// ---- the selection log, forwarded --------------------------------------------

selectionLog.subscribe((record) => {
  send(record ? { source: 'app', ...record } : { source: 'app', kind: 'cleared', at: Date.now() });
});

// ---- calibration -------------------------------------------------------------

let calibrationArmed = true;
window.addEventListener('resize', () => {
  calibrationArmed = true;
});
window.addEventListener(
  'pointerdown',
  (event) => {
    if (!calibrationArmed) return;
    calibrationArmed = false;
    post('calibrate', {
      fields: {
        x: event.clientX,
        y: event.clientY,
        screenX: event.screenX,
        screenY: event.screenY,
        type: event.pointerType,
        dpr: window.devicePixelRatio,
        width: window.innerWidth,
        height: window.innerHeight,
        viewportTop: window.visualViewport?.offsetTop ?? null,
        viewportScale: window.visualViewport?.scale ?? null,
      },
    });
  },
  { capture: true, passive: true },
);

// ---- the seed route ----------------------------------------------------------

const SEED_ROUTE = /^#\/dev\/seed\/([a-z-]+)(?:\?(.*))?$/;

async function seed(name: string, query: string): Promise<void> {
  seeding = true;
  const params = new URLSearchParams(query);
  const response = await fetch(`${FIXTURE}${name}`);
  if (!response.ok) throw new Error(`fixture "${name}": HTTP ${response.status}`);
  const fixture = (await response.json()) as DeviceFixture;
  const book = params.get('book') ?? fixture.books[0];

  const storage = new IdbStorageAdapter();
  await storage.init();
  let rows = 0;
  for (const [store, list] of Object.entries(fixture.rows)) {
    await storage.putStoreRows(store, list);
    rows += list.length;
  }
  // The settings row as stored, with the one flag set. A fresh install has no
  // row yet; AppContext reads a stored row over its defaults, so a row with
  // only this flag in it is read as the defaults plus the flag. Hence the
  // cast: the row is a partial AppSettings by design.
  const stored = await storage.getSettings();
  await storage.putSettings({ ...stored, experimentalFeatures: true } as AppSettings);

  localStorage.setItem('shamela-reader.onboarded', '1');
  localStorage.setItem('shamela-reader.catalogOffered', '1');
  for (const id of fixture.books) localStorage.removeItem(READING_MODE_PREFIX + id);
  if (params.get('mode') === 'reading') localStorage.setItem(READING_MODE_PREFIX + book, 'reading');

  sessionStorage.setItem(HARNESS_KEY, '1');
  sessionStorage.setItem(TARGETS_KEY, JSON.stringify(fixture.targets));
  const select = params.get('select');
  if (select && fixture.targets[select]) {
    sessionStorage.setItem(SELECT_KEY, JSON.stringify(fixture.targets[select]));
  } else {
    sessionStorage.removeItem(SELECT_KEY);
  }

  post('seeded', { fields: { fixture: name, book, mode: params.get('mode') ?? 'study', rows, select } });
  // A reload, not a hash change: AppContext read the settings at startup.
  window.location.replace(`#/read/${encodeURIComponent(book)}`);
  window.location.reload();
}

function onRoute(): void {
  const match = SEED_ROUTE.exec(window.location.hash);
  if (!match) return;
  seed(match[1], match[2] ?? '').catch((error: unknown) => {
    seeding = false;
    post('seed-failed', { fields: { error: String(error) } });
    console.error(`[${DEV_HOOKS_MARKER}] seeding failed`, error);
  });
}
window.addEventListener('hashchange', onRoute);
onRoute();

// DuckDuckGo opens every intent in a new tab, and the harness's old reader
// tabs stay alive behind it. On the first tablet run one of them saved its
// reading position (useReadingPosition, 900 ms after the visible block
// changes, late as background timers are) after the next seed had written
// position 0, and the new reader opened 200,000 px down the book. So a
// harness tab that goes to the background leaves the reader: unloading clears
// the pending save, and the tablet stops piling up readers of a 1,200-block
// book. Only tabs the seed route opened (HARNESS_KEY is per tab).
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'hidden' || seeding) return;
  if (sessionStorage.getItem(HARNESS_KEY) !== '1') return;
  window.location.replace('about:blank');
});

// The harness's next seed route, left at the sink's `/go` (vite.config.ts says
// why: one `am start` per case piled up DuckDuckGo tabs). Polled only by a tab
// the seed route opened, only while it is in front, and only a seed route is
// followed, as the sink itself checks.
const GO = `${import.meta.env.BASE_URL}__hashiya/go`;
window.setInterval(() => {
  if (seeding || document.visibilityState !== 'visible') return;
  if (sessionStorage.getItem(HARNESS_KEY) !== '1') return;
  void fetch(GO, { cache: 'no-store' })
    .then((response) => (response.status === 200 ? response.text() : null))
    .then((hash) => {
      if (hash && SEED_ROUTE.test(hash)) window.location.hash = hash;
    })
    .catch(() => {});
}, 500);

// ---- where things are on screen ----------------------------------------------

/** The text node and offset at a character offset of a block, as check S finds them. */
function position(element: Element, offset: number, preferNext: boolean): [Node, number] | null {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let seen = 0;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const length = node.textContent?.length ?? 0;
    if (preferNext ? seen + length > offset : seen + length >= offset) return [node, offset - seen];
    seen += length;
  }
  return null;
}

const round = (value: number) => Math.round(value * 10) / 10;
const rectOf = (rect: DOMRect): Rect => ({ x: round(rect.left), y: round(rect.top), w: round(rect.width), h: round(rect.height) });

function blockElement(id: string): Element | null {
  return document.querySelector(`[data-block-id="${CSS.escape(id)}"]`);
}

/** A target's rect: its first line box, or, `drawn`, the widest box of its honorific's words. */
function targetRect(target: DeviceTarget): Rect | null {
  const element = blockElement(target.blockId);
  if (!element) return null;
  const start = position(element, target.start, true);
  const end = position(element, target.end, false);
  if (!start || !end) return null;
  if (target.drawn) {
    const honorific = start[0].parentElement?.closest('.honorific');
    const boxes = Array.from(honorific?.getClientRects() ?? []).sort((a, b) => b.width - a.width);
    return boxes[0] ? rectOf(boxes[0]) : null;
  }
  const range = document.createRange();
  range.setStart(start[0], start[1]);
  range.setEnd(end[0], end[1]);
  const box = Array.from(range.getClientRects()).find((rect) => rect.width > 0.5);
  return box ? rectOf(box) : null;
}

/** The caret at one end of a range: a line-high box of no width. */
function caretRect(node: Node, offset: number): Rect | null {
  const range = document.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  const box = range.getClientRects()[0] ?? range.getBoundingClientRect();
  return box && (box.height > 0 || box.width > 0) ? rectOf(box) : null;
}

const blockIdOf = (node: Node | null): string | null =>
  (node instanceof Element ? node : node?.parentElement)?.closest('[data-block-id]')?.getAttribute('data-block-id') ?? null;

function selectionLayout(): Record<string, unknown> | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  const backward = selection.anchorNode !== range.startContainer || selection.anchorOffset !== range.startOffset;
  return {
    start: caretRect(range.startContainer, range.startOffset),
    end: caretRect(range.endContainer, range.endOffset),
    startBlock: blockIdOf(range.startContainer),
    endBlock: blockIdOf(range.endContainer),
    backward,
    // The browser's own text, untrimmed, as its length and two ends (Q5).
    ...selectionLog.excerpt(selection.toString()),
  };
}

/**
 * The reader's notices (the bars over the text, `bg-notice` since dark mode),
 * their text without the Dismiss button's. Reading mode's no-key notice is
 * how the harness tells a paragraph tap was taken on an origin with no Gemini
 * key.
 */
function notices(): string[] {
  return Array.from(document.querySelectorAll('p.bg-notice'), (notice) =>
    Array.from(notice.childNodes)
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join('')
      .trim()
      .slice(0, 120),
  );
}

/** What a dialog is, for a report: its label, its heading, or the start of its text. */
function dialogName(dialog: Element): string {
  const labelledBy = dialog.getAttribute('aria-labelledby');
  const name =
    dialog.getAttribute('aria-label') ??
    (labelledBy ? document.getElementById(labelledBy)?.textContent : null) ??
    dialog.querySelector('h1, h2, h3')?.textContent ??
    dialog.textContent ??
    '';
  return name.replace(/\s+/g, ' ').trim().slice(0, 40);
}

function headerBottom(): number {
  const header = document.querySelector('header');
  return header ? Math.max(0, header.getBoundingClientRect().bottom) : 0;
}

function layout(targets: Record<string, DeviceTarget>): Record<string, unknown> {
  const top = headerBottom();
  const visible = (rect: Rect) => rect.y >= top && rect.y + rect.h <= window.innerHeight && rect.x >= 0 && rect.x + rect.w <= window.innerWidth;

  const blocks = Array.from(document.querySelectorAll('[data-block-id]'));
  const onScreen = blocks
    .filter((element) => {
      const rect = element.getBoundingClientRect();
      return rect.bottom > top && rect.top < window.innerHeight;
    })
    .map((element) => element.getAttribute('data-block-id'));

  const where: Record<string, Rect & { visible: boolean }> = {};
  for (const [name, target] of Object.entries(targets)) {
    const rect = targetRect(target);
    if (rect) where[name] = { ...rect, visible: visible(rect) };
  }

  const rail = document.querySelector('[role="toolbar"][aria-label="Actions for the selected text"]');
  const railButtons: Record<string, Rect> = {};
  for (const button of rail?.querySelectorAll('button') ?? []) {
    const label = button.getAttribute('aria-label') ?? button.textContent?.trim() ?? '';
    if (label) railButtons[label] = rectOf(button.getBoundingClientRect());
  }

  const controls: Record<string, Rect> = {};
  for (const button of document.querySelectorAll('button')) {
    const text = button.textContent?.trim() ?? '';
    if (/^(Hide|Show) cards$/.test(text) || /^[▲▼] Cards/.test(text)) controls.cards = rectOf(button.getBoundingClientRect());
  }

  return {
    hash: window.location.hash,
    width: window.innerWidth,
    height: window.innerHeight,
    dpr: window.devicePixelRatio,
    scrollY: Math.round(window.scrollY),
    viewportTop: window.visualViewport?.offsetTop ?? null,
    viewportScale: window.visualViewport?.scale ?? null,
    headerBottom: round(top),
    mounted: blocks.length,
    firstVisible: onScreen[0] ?? null,
    lastVisible: onScreen[onScreen.length - 1] ?? null,
    targets: where,
    selection: selectionLayout(),
    rail: railButtons,
    controls,
    dialogs: Array.from(document.querySelectorAll('[role="dialog"]'), dialogName),
    notices: notices(),
    quickTranslations: document.querySelectorAll('[data-quick-translation]').length,
  };
}

/**
 * What changes when anything the harness looks at moves: cheap to compute,
 * so the full layout is measured and sent only when it differs.
 */
function signature(): string {
  const selection = window.getSelection();
  const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
  return [
    window.location.hash,
    window.innerWidth,
    window.innerHeight,
    Math.round(window.scrollY),
    document.documentElement.scrollHeight,
    document.querySelectorAll('[data-block-id]').length,
    range ? `${blockIdOf(range.startContainer)}:${range.startOffset}-${blockIdOf(range.endContainer)}:${range.endOffset}:${range.collapsed}` : '-',
    document.querySelectorAll('[role="dialog"]').length,
    document.querySelectorAll('[data-quick-translation]').length,
    document.querySelectorAll('[role="toolbar"] button').length,
    // The rail is placed again a moment after a scroll stops, with nothing else
    // changing: without its place here the harness aimed a tap where it had been.
    Math.round(document.querySelector('[role="toolbar"]')?.getBoundingClientRect().top ?? -1),
    document.querySelectorAll('p.bg-notice').length,
  ].join('|');
}

/** Set the pending selection with setBaseAndExtent once its block is mounted (the plan's H3). */
function setPendingSelection(target: DeviceTarget, tries = 0): void {
  const element = blockElement(target.blockId);
  if (!element) {
    if (tries < 150) window.setTimeout(() => setPendingSelection(target, tries + 1), 100);
    else post('programmatic-select', { fields: { ok: false, reason: 'block never mounted' } });
    return;
  }
  const start = position(element, target.start, true);
  const end = position(element, target.end, false);
  if (start && end) window.getSelection()?.setBaseAndExtent(start[0], start[1], end[0], end[1]);
  post('programmatic-select', { fields: { ok: Boolean(start && end), blockId: target.blockId, start: target.start, end: target.end } });
}

if (sessionStorage.getItem(HARNESS_KEY) === '1' && !SEED_ROUTE.test(window.location.hash)) {
  const targets = JSON.parse(sessionStorage.getItem(TARGETS_KEY) ?? '{}') as Record<string, DeviceTarget>;
  const pending = sessionStorage.getItem(SELECT_KEY);
  if (pending) {
    sessionStorage.removeItem(SELECT_KEY);
    // After the reader has settled at its position, so the selection is not
    // made in a page still being laid out.
    window.setTimeout(() => setPendingSelection(JSON.parse(pending) as DeviceTarget), 1500);
  }
  let last = '';
  window.setInterval(() => {
    if (seeding) return;
    const now = signature();
    if (now === last) return;
    last = now;
    post('layout', { fields: layout(targets) });
  }, 300);
}

console.info(`[${DEV_HOOKS_MARKER}] the dev server's selection-log sink and seed route are on`);
