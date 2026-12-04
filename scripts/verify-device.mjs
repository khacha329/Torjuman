// Selection on the tablet itself, in DuckDuckGo, through adb: check W.
//
//   npm run dev -- --port 5181 --strictPort     (another terminal; leave it running)
//   npm run verify:device                       (this; the tablet on USB, debugging allowed)
//
//   node scripts/verify-device.mjs --dry        the plan of gestures, with no adb and no server
//   node scripts/verify-device.mjs --only W1,W12 --orientation landscape
//
// Why: selection goes wrong on the tablet, in DuckDuckGo's WebView (Android
// System WebView), and nowhere else, and that WebView cannot be inspected. Check
// S does the same selections in Chromium with setBaseAndExtent; this does them
// with real touches on the tablet (docs/plans/selection.md, Design 1 and step
// P3, cases W1–W12, questions H1–H10).
//
// How:
//
// 1. `adb devices`, then what the run depends on: the model, Android, the
//    DuckDuckGo and WebView versions, `long_press_timeout`, which `input`
//    subcommands this Android has, and whether `sendevent` could write.
// 2. `adb reverse tcp:5181 tcp:5181`, so the tablet reaches the PC's dev server
//    as http://localhost:5181 (a secure context, and an origin of its own: the
//    test data never touches the owner's library). The dev server's sink must
//    answer (vite.config.ts, selectionLogSink).
// 3. Each case opens `#/dev/seed/device?book=…` with `am start`: the dev hook
//    (src/app/devHooks.ts) writes the synthetic books of
//    scripts/selectionFixture.mjs, turns Experimental features on so the
//    selection log records, and opens the book at its top. The first
//    pointerdown after a load is a `calibrate` record (its client position and
//    devicePixelRatio), which turns the rects the hook reports into points on
//    the tablet's screen: device = offset + client × dpr.
// 4. The cases, in landscape and then in portrait (rotation set with
//    `settings put system user_rotation`, and put back at the end). Each one
//    makes its gestures with `adb shell input`, reads back what the app
//    recorded (GET on the sink), asserts on it, and saves a screencap into
//    .verify/device/ (gitignored: book text, even synthetic, stays off the
//    repository unless picked for a PR).
// 5. A line per case and orientation, PASS / FAIL / NOT-REALISTIC (adb cannot
//    make the gesture as a finger does) / BASELINE (a case for a later step,
//    W9 after P6, W10 after P7: today's behaviour is recorded, not judged;
//    W6's Reading half and W7 were until P5, which made them PASS or FAIL),
//    then the answers to H1–H10.
//
// Only the synthetic fixture is ever opened. A report from this run may go
// into a PR; a report from a real book may not (public repository).
//
// Exit code: 0 with no FAIL, 1 with any, 2 when the run could not start (no
// adb, no device, no dev server, DuckDuckGo did not open the page).
//
// Options:
//   --dry                   print the plan; touch nothing
//   --only W1,W2            these cases only
//   --orientation landscape | portrait | both (default both)
//   --handle dx,dy          where a selection handle is grabbed, in CSS px from
//                           the caret's bottom (default 6,14: outward and below)
//   --port 5181             the dev server's port (the same on both ends of adb reverse)
//   --bar top | bottom      where DuckDuckGo's address bar sits (default top, its
//                           default and the owner's tablet's)
// Environment:
//   ANDROID_SERIAL          which device, when several are attached
//   ADB                     the adb to run (default `adb` on PATH); a .mjs is run
//                           with node, as a stand-in for trying the harness

import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BOOK, RENDERED_BOOK, DEVICE_TARGETS } from './selectionFixture.mjs';

// ---- options -----------------------------------------------------------------

const argv = process.argv.slice(2);
const option = (name) => {
  const index = argv.indexOf(`--${name}`);
  if (index !== -1) return argv[index + 1] ?? '';
  const inline = argv.find((arg) => arg.startsWith(`--${name}=`));
  return inline ? inline.slice(name.length + 3) : null;
};
const DRY = argv.includes('--dry');
const ONLY = option('only') ? new Set(option('only').toUpperCase().split(',').map((id) => id.trim())) : null;
const ORIENTATIONS = { landscape: ['landscape'], portrait: ['portrait'], both: ['landscape', 'portrait'] }[option('orientation') ?? 'both'];
if (!ORIENTATIONS) {
  console.error('--orientation is landscape, portrait or both');
  process.exit(2);
}
const [HANDLE_DX, HANDLE_DY] = (option('handle') ?? '6,14').split(',').map(Number);
const BAR = option('bar') ?? 'top';
if (BAR !== 'top' && BAR !== 'bottom') {
  console.error('--bar is top or bottom');
  process.exit(2);
}

const PORT = Number(option('port') ?? 5181);
const SERVER = `http://localhost:${PORT}`;
const SINK = `${SERVER}/__hashiya/selection-log`;
const GO = `${SERVER}/__hashiya/go`;
const DEVICE_ORIGIN = `http://localhost:${PORT}`;
const DUCKDUCKGO = 'com.duckduckgo.mobile.android';
const ADB = process.env.ADB ?? 'adb';
const OUT = join('.verify', 'device');

/** The run cannot start; said plainly, exit 2. */
class SetupError extends Error {}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---- adb -----------------------------------------------------------------------

function run(args, { binary = false, timeout = 60_000 } = {}) {
  return new Promise((resolve, reject) => {
    // ADB may name a Node script: a stand-in adb, for trying the harness
    // without a tablet. Never through a shell, which would parse the `;` and
    // `&` meant for the tablet's.
    const script = /\.m?js$/i.test(ADB);
    const child = spawn(script ? process.execPath : ADB, script ? [ADB, ...args] : args, { windowsHide: true });
    const out = [];
    const err = [];
    child.stdout.on('data', (chunk) => out.push(chunk));
    child.stderr.on('data', (chunk) => err.push(chunk));
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`adb ${args.join(' ')}: no answer in ${timeout / 1000} s`));
    }, timeout);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error.code === 'ENOENT'
        ? new SetupError(`adb is not on PATH (looked for "${ADB}"). Install Android platform-tools, or set ADB to adb's full path.`)
        : error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const stdout = Buffer.concat(out);
      resolve({ code, stdout: binary ? stdout : stdout.toString('utf8'), stderr: Buffer.concat(err).toString('utf8') });
    });
  });
}

/** One `adb shell` command line, parsed by the tablet's shell: quote URLs in it. */
async function shell(command) {
  const { stdout, stderr } = await run(['shell', command]);
  return `${stdout}${stderr}`.trim();
}

// ---- the plan, or the device ---------------------------------------------------

/** Everything the cases do to the tablet goes through here, so --dry can print it instead. */
const device = {
  /** Set from `settings get secure long_press_timeout` (Android's default 400 ms until then). */
  longPressMs: 400,
  input: { draganddrop: true, motionevent: true, stylus: true },
  async shell(command, why) {
    if (DRY) {
      console.log(`      adb shell ${command}${why ? `    # ${why}` : ''}`);
      return '';
    }
    return shell(command);
  },
  tap(p, why) {
    fenced(p);
    return this.shell(`input tap ${p.x} ${p.y}`, why);
  },
  longPress(p, why) {
    // A swipe that does not move, held for twice the long-press time (plan, Design 1).
    fenced(p);
    return this.shell(`input swipe ${p.x} ${p.y} ${p.x} ${p.y} ${2 * this.longPressMs}`, why);
  },
  drag(a, b, ms, why) {
    fenced(a, b);
    return this.shell(`input swipe ${a.x} ${a.y} ${b.x} ${b.y} ${ms}`, why);
  },
  /** Press at a, move to b, hold there `holdMs` with small moves, lift: one shell, so adb adds no gaps. */
  hold(a, b, holdMs, why) {
    fenced(a, b, typeof b.y === 'number' ? { x: b.x, y: b.y + 1 } : null);
    const steps = Math.max(1, Math.round(holdMs / 500));
    const numeric = typeof b.y === 'number';
    // A move of a pixel either way every 0.4 s, so the finger is still
    // "moving" at the edge, as a resting finger's tremor is.
    const wiggle = Array.from({ length: steps }, (_, i) => `input motionevent MOVE ${b.x} ${numeric ? b.y + (i % 2) : b.y}; sleep 0.4`).join('; ');
    const middle = numeric ? `${Math.round((a.x + b.x) / 2)} ${Math.round((a.y + b.y) / 2)}` : '<halfway>';
    return this.shell(
      `input motionevent DOWN ${a.x} ${a.y}; input motionevent MOVE ${middle}; ` +
        `input motionevent MOVE ${b.x} ${b.y}; ${wiggle}; input motionevent UP ${b.x} ${b.y}`,
      why,
    );
  },
  doubleTap(p, why) {
    // Two `input` processes in one shell, a tenth of a second apart. Each
    // process starts a runtime, so the gap is measured, not assumed. Without
    // the pause the first tablet run (SM-X130, Android 16) put them 36–42 ms
    // apart, quicker than a finger, and no double-tap was recognised (nor was
    // one at 164–217 ms apart over the later runs, so the gap may not be the cause). The
    // case still says NOT-REALISTIC past 300 ms.
    fenced(p);
    return this.shell(`input tap ${p.x} ${p.y}; sleep 0.1; input tap ${p.x} ${p.y}`, why);
  },
  stylusSwipe(a, b, ms, why) {
    fenced(a, b);
    return this.shell(`input stylus swipe ${a.x} ${a.y} ${b.x} ${b.y} ${ms}`, why);
  },
  /** Set once a harness tab has opened a reader: from then on it is sent on with `/go`. */
  tabAlive: false,
  async open({ book, mode = 'study', select = null }) {
    const query = new URLSearchParams({ book, mode, ...(select ? { select } : {}) });
    const hash = `#/dev/seed/device?${query}`;
    const why = `open ${book} (${mode}${select ? `, ${select} selected by setBaseAndExtent` : ''})`;
    // DuckDuckGo opens every intent in a new tab and ignores Chrome's
    // com.android.browser.application_id (tried on the SM-X130: three intents,
    // three new tabs). So once a harness tab is up, the next seed route is
    // left at the sink's /go for that tab to follow, and an intent is the
    // fallback when it does not within 6 s.
    if (this.tabAlive) {
      if (DRY) {
        console.log(`      POST ${GO} ${hash}    # ${why}, in the harness tab`);
        return;
      }
      const seq = await mark();
      await fetch(GO, { method: 'POST', body: hash });
      try {
        await waitFor(seq, (r) => r.kind === 'seeded', 6000, 'seeded');
        return;
      } catch {
        await fetch(GO, { method: 'DELETE' });
        console.log('      (the harness tab did not take the route: an intent instead)');
      }
    }
    // Single quotes: the tablet's shell would otherwise take `&` and `?`.
    await this.shell(`am start -a android.intent.action.VIEW -d '${DEVICE_ORIGIN}/${hash}' ${DUCKDUCKGO}`, why);
  },
  async screencap(name) {
    if (DRY) {
      console.log(`      adb exec-out screencap -p > ${join(OUT, `${name}.png`)}`);
      return null;
    }
    const { stdout } = await run(['exec-out', 'screencap', '-p'], { binary: true });
    mkdirSync(OUT, { recursive: true });
    const path = join(OUT, `${name}.png`);
    writeFileSync(path, stdout);
    return { path, ...pngSize(stdout) };
  },
};

/** A PNG's width and height, from its IHDR chunk. */
function pngSize(bytes) {
  if (bytes.length < 24 || bytes.toString('latin1', 1, 4) !== 'PNG') return { width: 0, height: 0 };
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

// ---- the log -------------------------------------------------------------------

/** Every record read from the sink this run, oldest first. */
const log = [];
let lastSeq = 0;

async function sync() {
  if (DRY) return;
  const response = await fetch(`${SINK}?since=${lastSeq}`);
  const text = await response.text();
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const record = JSON.parse(line);
    log.push(record);
    lastSeq = Math.max(lastSeq, record.seq);
  }
}

/** The sequence number now: records after it are the next step's. */
async function mark() {
  await sync();
  return lastSeq;
}

const after = (seq, predicate = () => true) => log.filter((record) => record.seq > seq && predicate(record));
const appRecords = (seq, kind) => after(seq, (record) => record.source === 'app' && record.kind === kind);
const lastOf = (list) => list[list.length - 1] ?? null;

async function waitFor(seq, predicate, timeout, what) {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    await sync();
    const found = after(seq, predicate);
    if (found.length) return found[found.length - 1];
    await sleep(250);
  }
  throw new Error(`no ${what} within ${timeout / 1000} s`);
}

/** Where things are now: the latest layout record, after the hook's 300 ms poll has caught up. */
async function layout() {
  if (DRY) return null;
  await sleep(700);
  await sync();
  const latest = lastOf(log.filter((record) => record.kind === 'layout'));
  if (!latest) throw new Error('the page has reported no layout');
  return latest.fields;
}

/** The last debounced peek since `seq`: what the selection was when the gesture settled. */
async function peekSince(seq) {
  if (DRY) return null;
  await sleep(600);
  await sync();
  return lastOf(appRecords(seq, 'selectionchange'))?.fields ?? null;
}

/** The selection as the app last saw it, whenever that was: a gesture that changed nothing makes no new peek. */
function currentPeek() {
  return lastOf(log.filter((record) => record.source === 'app' && record.kind === 'selectionchange'))?.fields ?? null;
}

const blockIndex = (id) => (id ? Number(String(id).split(':').pop()) : null);
const parseEnd = (value) => {
  if (typeof value !== 'string') return null;
  const at = value.lastIndexOf('@');
  return { blockId: value.slice(0, at), offset: Number(value.slice(at + 1)), index: blockIndex(value.slice(0, at)) };
};

// ---- calibration ---------------------------------------------------------------

/**
 * client → device. `oy` and `ox` are the WebView's top-left on the screen in
 * device pixels; `scale` is devicePixelRatio. Measured from the first
 * pointerdown after a page load, and checked on every gesture after.
 */
let calibration = null;
let screen = { width: 0, height: 0 };

function toDevice(point) {
  if (DRY) return { x: `<${point.label ?? 'point'}.x>`, y: `<${point.label ?? 'point'}.y>` };
  return { x: Math.round(calibration.ox + point.x * calibration.scale), y: Math.round(calibration.oy + point.y * calibration.scale) };
}

const centre = (rect) => ({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2, label: rect.label });
const named = (name) => (DRY ? { x: 0, y: 0, w: 0, h: 0, label: name } : null);

/**
 * Tap a harmless place (plain text in the scrolling book, in Study) and learn
 * where the WebView is from where the tap arrived.
 */
async function calibrate(seq) {
  const where = await layout();
  if (DRY) {
    console.log('      (calibration: tap the word "calibrate" names; the calibrate record gives offset = device − client × dpr)');
    await device.tap(toDevice(named('calibrate')), 'calibration tap, plain text, Study');
    return;
  }
  // Plain words of the scrolling book's first paragraphs, in Study: a tap
  // there opens nothing.
  const words = ['calibrate', 'w1-word', 'w4-start', 'w6-elsewhere', 'w11-from'];
  const scale = where.dpr;
  // Where the page is, from the WebView's bounds: exact, unlike the guess
  // from the screen's height this once was (see `fence`). The tap below
  // confirms it against the page's own record of where it arrived.
  fence = await webViewBounds();
  calibration = { ox: fence.left, oy: fence.top, scale, height: where.height };
  console.log(`    the page on screen: [${fence.left},${fence.top}][${fence.right},${fence.bottom}] device px (uiautomator), ${Math.round((fence.bottom - fence.top) / scale)} CSS px tall against the page's ${where.height}`);
  let name = words.find((n) => where.targets[n]?.visible);
  if (!name) {
    // The first tablet run (SM-X130, DuckDuckGo 5.300) gave the page only
    // 893×391 CSS px in landscape, and every word sat below y 450. A scroll
    // drag needs no more precision than the guess has, so scroll the first
    // word into view with it and calibrate there.
    await bringIntoView('calibrate');
    const moved = await layout();
    followViewport(moved);
    name = words.find((n) => moved.targets[n]?.visible);
    if (!name) throw new Error('none of the calibration words is on screen, even after scrolling');
    where.targets = moved.targets;
    where.width = moved.width;
    where.height = moved.height;
    // The scroll drags' own pointerdowns came before the tap: count only
    // what follows it. devHooks arms its `calibrate` record once per resize,
    // and a drag may have used it up, so the app's own pointerdown record
    // (the same client position) is taken too.
    seq = await mark();
  }
  const target = where.targets[name];
  const aim = toDevice(centre(target));
  await device.tap(aim, 'calibration tap');
  const record = await waitFor(
    seq,
    (r) => r.kind === 'calibrate' || (r.source === 'app' && r.kind === 'pointerdown'),
    10_000,
    'calibrate or pointerdown record (the tap did not reach the page)',
  );
  const { x, y } = record.fields;
  const dpr = record.fields.dpr ?? scale;
  const width = record.fields.width ?? where.width;
  const height = record.fields.height ?? where.height;
  calibration = { ox: aim.x - x * dpr, oy: aim.y - y * dpr, scale: dpr, height };
  console.log(`    calibrated: the page's top-left at (${Math.round(calibration.ox)}, ${Math.round(calibration.oy)}) device px, dpr ${dpr}, viewport ${width}×${height} (from ${record.kind})`);
}

/**
 * DuckDuckGo's WebView on the screen, in device px, from `uiautomator dump`
 * (written to /data/local/tmp, the shell's own scratch space, and removed).
 * Calibration starts from it instead of a guess, and every gesture is fenced
 * inside it.
 *
 * Why: the first tablet runs guessed the page's place from the screen's
 * height, with nothing below the page. The SM-X130 has Samsung's taskbar
 * there (72 device px in landscape), so a calibration word near the page's
 * bottom was tapped on the taskbar instead: one run opened Google Messages,
 * the next Google Photos. The harness must never touch anything but the page.
 */
let fence = null;

async function webViewBounds() {
  const file = '/data/local/tmp/hashiya-ui.xml';
  const xml = await shell(`uiautomator dump ${file} >/dev/null 2>&1; cat ${file}; rm -f ${file}`);
  let best = null;
  for (const [node] of xml.matchAll(/<node [^>]*>/g)) {
    if (!node.includes('class="android.webkit.WebView"') || !node.includes(`package="${DUCKDUCKGO}"`)) continue;
    const m = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node);
    if (!m) continue;
    const [left, top, right, bottom] = m.slice(1).map(Number);
    const area = (right - left) * (bottom - top);
    if (area > 0 && (!best || area > best.area)) best = { left, top, right, bottom, area };
  }
  if (!best) throw new SetupError("DuckDuckGo's page is not on screen (no WebView in `uiautomator dump`): is DuckDuckGo in front?");
  return best;
}

/**
 * Refuse a gesture with any point outside the page: the WebView's sides and
 * bottom (which DuckDuckGo's address bar, at the top, does not move), and the
 * page's top as calibration last followed it. An error, so the case stops
 * there instead of touching the taskbar, the address bar or another app.
 */
function fenced(...points) {
  if (DRY) return;
  if (!fence) throw new SetupError('a gesture before the page was measured (the fence is not set)');
  // The top edge is not measured as the others are, so it is never above
  // what the page's own height allows: with the bar at the top the WebView's
  // bottom stays put, and the page's top is that bottom less the page's
  // height. A wrong recalibration (followViewport, longPressWord's retry)
  // cannot let a gesture onto DuckDuckGo's own bar.
  const height = calibration?.height;
  const fromHeight = BAR === 'top' && calibration && height ? fence.bottom - height * calibration.scale - 2 : fence.top;
  const top = calibration ? Math.max(calibration.oy, fromHeight) : fence.top;
  for (const p of points) {
    if (!p || typeof p.x !== 'number') continue;
    if (p.x < fence.left || p.x >= fence.right || p.y < top || p.y >= fence.bottom) {
      throw new Error(`refused a gesture at (${p.x}, ${p.y}): outside DuckDuckGo's page (x ${fence.left}–${fence.right}, y ${Math.round(top)}–${fence.bottom})`);
    }
  }
}

/**
 * When DuckDuckGo hides its address bar on a scroll, the page grows and, with
 * the bar above it, moves up by as much; when the bar comes back, the page
 * shrinks and moves down. Corrected from the layout's height, in both
 * directions. With the bar at the bottom (--bar bottom) the page's top stays
 * put. A bar that slides away without resizing the page is not seen here, and
 * the aim check below then reports the miss.
 *
 * This once guessed the bar's place from the page's top (more than 40 CSS px
 * down meant a bar above). The first tablet run calibrated while the bar was
 * hidden, with the page's top just under the status bar (31 CSS px), so the
 * bar's return was never followed and landscape's long-presses landed a line
 * too high.
 */
function followViewport(where) {
  if (DRY || !calibration || !where) return;
  const grown = where.height - calibration.height;
  if (grown === 0) return;
  const oy = BAR === 'top' ? calibration.oy - grown * calibration.scale : calibration.oy;
  calibration = { ...calibration, oy, height: where.height };
}

/** How far a gesture's pointerdown landed from where it was aimed, in CSS px; null if none was recorded. */
function aimError(seq, aimedClient) {
  const down = appRecords(seq, 'pointerdown')[0] ?? after(seq, (r) => r.kind === 'calibrate')[0];
  if (!down || !aimedClient) return null;
  return Math.round(Math.hypot(down.fields.x - aimedClient.x, down.fields.y - aimedClient.y));
}

// ---- moving round the page -------------------------------------------------------

/** Open a book of the fixture at its top, wait for the reader, and calibrate if asked. */
async function open(book, { mode = 'study', select = null, calibrateHere = false } = {}) {
  const seq = await mark();
  await device.open({ book, mode, select });
  if (DRY) {
    device.tabAlive = true;
    if (calibrateHere) await calibrate(seq);
    return null;
  }
  const seeded = await waitFor(seq, (r) => r.kind === 'seeded', 45_000, 'seeded record: DuckDuckGo did not open the seed page (dismiss anything it shows on the tablet, then run again)');
  const hash = `#/read/${encodeURIComponent(book)}`;
  // From the page the seed route reloaded into, not the one that seeded: if
  // DuckDuckGo opened the URL in the tab already showing the reader, that
  // page reports the reader's hash too until the reload takes it away.
  await waitFor(
    seq,
    (r) => r.kind === 'layout' && r.page !== seeded.page && r.fields.hash === hash && r.fields.mounted > 0,
    45_000,
    `reader for ${book}`,
  );
  await sleep(1500);
  // The seed writes position 0 for both books, so the reader opens at the
  // top. Anywhere else means a saved position overwrote the seed's (an old
  // tab of the harness's, which devHooks now sends to about:blank when it is
  // hidden): said plainly here rather than as a calibration that finds no word.
  const opened = await layout();
  if ((blockIndex(opened.firstVisible) ?? 0) > 3) {
    throw new Error(`the reader opened at ${opened.firstVisible}, not at the top: a saved reading position overwrote the seed's`);
  }
  device.tabAlive = true;
  if (calibrateHere) await calibrate(await mark());
  const where = await layout();
  followViewport(where);
  return where;
}

/**
 * Wait until a fling's momentum is spent: two layouts 300 ms apart at the
 * same scroll, 2 s at most. W4 once read the position mid-fling, flung again
 * on top, and landed at block 1194 of 1200 instead of ~400 past the start.
 */
async function settle() {
  if (DRY) return;
  let before = await layout();
  for (let wait = 0; wait < 7; wait++) {
    await sleep(300);
    const now = await layout();
    if (now.scrollY === before.scrollY) return;
    before = now;
  }
}

/**
 * Bring a target on screen with slow drags (no fling), never pulling down at
 * the top of the page, where DuckDuckGo would take it as pull-to-refresh.
 * With `also`, another target that must be on screen at the same time (the
 * other end of a gesture): the two are centred together. Landscape on the
 * SM-X130 leaves 391 CSS px of page, so centring one end alone could leave
 * the other below the page (W11's stylus swipe on the first tablet runs).
 */
async function bringIntoView(name, also = null) {
  if (DRY) {
    console.log(`      (slow drags until "${name}"${also ? ` and "${also}" are` : ' is'} on screen)`);
    return named(name);
  }
  // Fourteen tries of at most a third of the page each: the first tablet
  // runs' six did not reach the rendered book's sixth paragraph in landscape.
  for (let attempt = 0; attempt < 14; attempt++) {
    const where = await layout();
    followViewport(where);
    const own = where.targets[name];
    const other = also ? where.targets[also] : null;
    const target = own && also && other
      ? { ...own, y: Math.min(own.y, other.y), h: Math.max(own.y + own.h, other.y + other.h) - Math.min(own.y, other.y) }
      : own;
    if (own?.visible && (!also || other?.visible)) {
      // After a drag DuckDuckGo may still be sliding its address bar or the
      // page still settling, and a long-press aimed from this layout then
      // lands a paragraph off (W4 in landscape, the first tablet run). Aim
      // only from a layout that a second one, 400 ms on, agrees with.
      await sleep(400);
      const again = await layout();
      followViewport(again);
      const still = again.targets[name];
      if (still?.visible && (!also || again.targets[also]?.visible) && again.scrollY === where.scrollY && again.height === where.height && Math.abs(still.y - own.y) < 1) return still;
      continue;
    }
    const middle = where.headerBottom + (where.height - where.headerBottom) / 2;
    // A target the reader has not rendered (virtualised away) has no rect:
    // its block's place against the first visible block gives the direction.
    // This once assumed "below", and W4, coming back up the book, scrolled
    // further down instead.
    const wanted = blockIndex(DEVICE_TARGETS[name]?.blockId);
    const first = blockIndex(where.firstVisible);
    const delta = target ? target.y + target.h / 2 - middle : wanted !== null && first !== null && wanted < first ? -where.height : where.height;
    if (delta < 0 && where.scrollY < 5) break;
    const distance = Math.max(-where.height / 3, Math.min(where.height / 3, delta));
    const from = { x: where.width / 2, y: middle + distance / 2 };
    const to = { x: where.width / 2, y: middle - distance / 2 };
    await device.drag(toDevice(from), toDevice(to), 900, `scroll ${Math.round(distance)} px towards ${name}${also ? ` and ${also}` : ''}`);
  }
  throw new Error(`could not bring ${name}${also ? ` and ${also}` : ''} on screen`);
}

/**
 * Where to grab an end handle, relative to its caret: [outward, lower] times
 * --handle's dx and dy. Starts outward and below (an RTL end handle hangs to
 * the left of its caret, if Android draws it as Chromium does); the first
 * grab that moves a handle becomes the one tried first from then on.
 */
let preferredGrab = [-1, 1];

/** The point to grab a selection's end handle at, from its caret. */
function handlePoint(caret) {
  const [outward, lower] = preferredGrab;
  return { x: caret.x + outward * HANDLE_DX, y: caret.y + caret.h + HANDLE_DY * lower };
}

/**
 * Drag the selection's end handle so its caret lands on `target` (a rect, or
 * a client point with `caret: true`). Tried from three grab points, since
 * where Android draws an RTL end handle is measured, not known: a grab that
 * misses scrolls the page a little and leaves the selection, and the next
 * grab is computed from where the caret then is.
 */
async function dragEndHandle(target, label, ms = 900) {
  if (DRY) {
    await device.drag(toDevice({ label: 'end handle' }), toDevice({ label }), ms, `drag the end handle to ${label}`);
    return null;
  }
  const grabs = [preferredGrab, ...[[-1, 1], [0, 1.4], [1, 1]].filter(([a, b]) => a !== preferredGrab[0] || b !== preferredGrab[1])];
  for (const [outward, lower] of grabs) {
    const before = await layout();
    const end = before.selection?.end;
    if (!end) return { moved: false, reason: 'no selection to drag' };
    // Judged by the selection's end offset, not the caret's position: a grab
    // that misses scrolls the page, which moves the caret on screen and makes
    // no selectionchange.
    const endBefore = currentPeek()?.end;
    const grab = { x: end.x + outward * HANDLE_DX, y: end.y + end.h + HANDLE_DY * lower };
    // The caret is to land on the target; the finger stays as far below it as it grabbed.
    const goal = target.caret ? target : centre(target);
    const drop = { x: goal.x + (grab.x - end.x), y: goal.y + (grab.y - end.y - end.h / 2) };
    // A grab or a drop below the page (a caret on the last line in
    // landscape's 391 CSS px, a target scrolled off) would be refused by the
    // fence: try the next grab point instead, and keep the drop on the page,
    // where the case's own check then says how far the end got.
    if (grab.y > before.height - 4 || grab.y < before.headerBottom) continue;
    drop.y = Math.max(before.headerBottom + 4, Math.min(before.height - 8, drop.y));
    const seq = await mark();
    await device.drag(toDevice(grab), toDevice(drop), ms, `drag the end handle (grab ${outward},${lower}) to ${label}`);
    const peek = await peekSince(seq);
    if (peek?.active && peek.end !== endBefore) {
      preferredGrab = [outward, lower];
      return { moved: true, peek, grab: [outward, lower] };
    }
  }
  return { moved: false, reason: 'no grab point moved the end handle' };
}

// ---- the cases -------------------------------------------------------------------

/**
 * Each case: what it mirrors in S or R, the H questions it answers, whether
 * it is a baseline of a later step, and `run`, which returns
 * { status, detail, answers: { H1: '…' } }. In --dry, `run` prints its
 * gestures and returns nothing.
 */
const t = DEVICE_TARGETS;
const span = (name) => `${t[name].blockId}@${t[name].start}–${t[name].end}`;

/** Long-presses retried after a miss in the case being run: its result line says so. */
let aimRetries = [];

async function longPressWord(name, why, retried = false) {
  const target = await bringIntoView(name);
  const seq = await mark();
  const aim = DRY ? null : centre(target);
  await device.longPress(toDevice(DRY ? named(name) : aim), why ?? `long-press ${name} (${span(name)})`);
  const peek = await peekSince(seq);
  const error = DRY ? null : aimError(seq, aim);
  // DuckDuckGo hides its address bar in steps (391 → 455 CSS px over nine
  // resizes in landscape), and a long-press sent mid-animation landed 65 px
  // below its word, between paragraphs, and selected nothing (W4, the tablet
  // runs). The page says where the finger landed: correct the calibration by
  // the miss and try once more. A second miss is reported as it is.
  const down = DRY ? null : appRecords(seq, 'pointerdown')[0];
  if (!retried && !peek?.active && down && error !== null && error > 20) {
    calibration = {
      ...calibration,
      ox: calibration.ox - (down.fields.x - aim.x) * calibration.scale,
      oy: calibration.oy - (down.fields.y - aim.y) * calibration.scale,
    };
    console.log(`      (the long-press on ${name} landed ${error} px off and selected nothing: recalibrated from where it landed, and tried again)`);
    aimRetries.push(`${name} ${error} px off`);
    await sleep(500);
    return longPressWord(name, why, true);
  }
  return { seq, peek, aim, error };
}

const covers = (peek, name) => {
  const start = parseEnd(peek?.start);
  const end = parseEnd(peek?.end);
  return Boolean(start && end && start.blockId === t[name].blockId && start.offset <= t[name].start && end.offset >= t[name].end);
};

const clicksSince = (seq) => appRecords(seq, 'click').length;

/**
 * Whether the rail is drawn now, and how the long-press's pointer ended. Since
 * P4c the rail shows only once the selection has settled with no pointer down
 * on the text, so a long-press whose up or cancel never reached the page
 * would leave a selection with no rail: the peek alone cannot show that.
 */
const railShown = (where) => Object.keys(where?.rail ?? {}).length > 0;
const pointerEnd = (seq) =>
  appRecords(seq, 'pointerup').length ? 'pointerup' : appRecords(seq, 'pointercancel').length ? 'pointercancel' : 'neither up nor cancel';

/**
 * Whether a Reading-mode tap was taken as a paragraph tap. The tablet's
 * localhost origin has no API key (the harness never writes one), so a
 * paragraph tap shows the no-key notice instead of a quick translation; either
 * means the tap was taken.
 */
function tapTaken(where) {
  if (where.quickTranslations > 0) return `opened a quick translation (${where.quickTranslations})`;
  const notice = (where.notices ?? []).find((text) => /Reading mode translates/.test(text));
  return notice ? 'was taken as a paragraph tap (the no-key notice: no Gemini key on this origin)' : 'was not taken as a paragraph tap';
}

/** Whether a Reading-mode tap was taken as a paragraph tap (`tapTaken`, as a yes or no). */
const paragraphTapTaken = (where) => !/^was not taken/.test(tapTaken(where));

const CASES = [
  {
    id: 'W1',
    title: 'long-press a word',
    mirrors: 'S "inside one block"',
    async run(o) {
      await open(BOOK);
      const { seq, peek, error } = await longPressWord('w1-word');
      const where = await layout();
      const shot = await device.screencap(`${o}-W1-long-press`);
      if (DRY) return;
      const expected = { start: `${t['w1-word'].blockId}@${t['w1-word'].start}`, end: `${t['w1-word'].blockId}@${t['w1-word'].end}` };
      const answers = {
        H1: `Study, plain text: ${clicksSince(seq) ? 'a click followed the long-press' : 'no click after the long-press'}`,
        H9: `the system action bar: see ${shot?.path}`,
      };
      if (!peek?.active) return { status: 'FAIL', detail: `no selection after the long-press (aim off by ${error ?? '?'} px)`, answers };
      const ok = peek.start === expected.start && peek.end === expected.end;
      const rail = railShown(where);
      return {
        status: ok && rail ? 'PASS' : 'FAIL',
        detail: `${peek.start} → ${peek.end}${ok ? '' : `, expected ${expected.start} → ${expected.end}`}; rail ${rail ? 'shown' : 'NOT shown'} (the long-press ended with ${pointerEnd(seq)})`,
        answers,
      };
    },
  },
  {
    id: 'W2',
    title: 'long-press, drag the end handle to a later word in the paragraph',
    mirrors: 'S "inside one block"; FOUND_ISSUES 187 on the device',
    async run(o) {
      await open(BOOK);
      const first = await longPressWord('w1-word');
      if (!DRY && !first.peek?.active) return { status: 'FAIL', detail: 'the long-press made no selection to drag' };
      const later = DRY ? null : (await layout()).targets['w2-later'];
      const dragged = await dragEndHandle(later ?? named('w2-later'), 'w2-later');
      await device.screencap(`${o}-W2-handle-drag`);
      if (DRY) return;
      if (!dragged.moved) return { status: 'FAIL', detail: dragged.reason };
      const { peek } = dragged;
      const end = parseEnd(peek.end);
      const target = t['w2-later'];
      const landed = end?.blockId === target.blockId && end.offset >= target.start && end.offset <= target.end;
      const same = peek.length === peek.anchorLength && peek.first === peek.anchorFirst && peek.last === peek.anchorLast;
      return {
        status: landed && peek.start === `${t['w1-word'].blockId}@${t['w1-word'].start}` ? 'PASS' : 'FAIL',
        detail: `${peek.start} → ${peek.end} (target ${span('w2-later')}); the browser's text ${same ? 'is' : 'is NOT'} Block.text's (187)`,
        answers: { H8: `a handle drag: ${peek.raw} selectionchange events before the peek settled` },
      };
    },
  },
  {
    id: 'W3',
    title: 'long-press, hold the end handle at the bottom edge for 3 s',
    mirrors: 'S "~180 blocks" (shorter)',
    async run(o) {
      if (!DRY && !device.input.motionevent) return { status: 'NOT-REALISTIC', detail: '`input motionevent` is missing: a swipe lifts the finger at the edge instead of holding it' };
      await open(BOOK);
      const first = await longPressWord('w1-word');
      if (!DRY && !first.peek?.active) return { status: 'FAIL', detail: 'the long-press made no selection' };
      const before = await layout();
      const seq = await mark();
      if (DRY) {
        await device.hold(toDevice({ label: 'end handle' }), toDevice({ label: 'bottom edge' }), 3000, 'hold the end handle at the bottom edge');
      } else {
        const end = before.selection.end;
        const grab = handlePoint(end);
        const edge = { x: grab.x, y: before.height - 6 };
        await device.hold(toDevice(grab), toDevice(edge), 3000, 'hold the end handle at the bottom edge');
      }
      const now = await layout();
      await device.screencap(`${o}-W3-edge-hold`);
      if (DRY) return;
      const peek = lastOf(appRecords(seq, 'selectionchange'))?.fields;
      const start = parseEnd(peek?.start);
      const end = parseEnd(peek?.end);
      const scrolled = now.scrollY - before.scrollY;
      const ok = Boolean(peek?.active && end && start && end.index > start.index && peek.start === first.peek.start);
      return {
        status: ok ? 'PASS' : 'FAIL',
        detail: `${peek?.start ?? 'none'} → ${peek?.end ?? 'none'}; the page scrolled ${scrolled} px; the start block ${now.selection?.startBlock ? 'still holds the start (pinned)' : 'lost the start'}, the end in ${now.selection?.endBlock ?? 'no block'}`,
        answers: {
          H5: `holding a handle at the edge ${scrolled > 0 ? `scrolled the document ${scrolled} px` : 'did not scroll the document'}${end && start ? `, the end moved to block ${end.index}` : ''}`,
          H8: `held 3 s: ${appRecords(seq, 'selectionchange').map((r) => r.fields.raw).join(', ') || 'no'} raw selectionchange events per peek`,
        },
      };
    },
  },
  {
    id: 'W4',
    title: 'select across 3 paragraphs, swipe 400 blocks away and back, tap Translate',
    mirrors: 'S "5→8, scrolled away"',
    async run(o) {
      await open(BOOK);
      const first = await longPressWord('w4-start');
      if (!DRY && !first.peek?.active) return { status: 'FAIL', detail: 'the long-press made no selection' };
      let peek = first.peek;
      if (DRY) {
        console.log('      (if w4-end is not on screen: the end handle held at the bottom edge, 1.5 s at a time, until the end is two paragraphs on; when the handle is already at the edge, the page is scrolled up a third first)');
        await dragEndHandle(null, 'w4-end');
      } else {
        const where = await layout();
        if (where.targets['w4-end']?.visible) {
          peek = (await dragEndHandle(where.targets['w4-end'], 'w4-end')).peek ?? peek;
        }
        for (let tries = 0; tries < 5 && (parseEnd(peek?.end)?.index ?? 0) < blockIndex(t['w4-start'].blockId) + 2; tries++) {
          let now = await layout();
          followViewport(now);
          let grab = handlePoint(now.selection.end);
          if (now.height - 6 - grab.y < 40) {
            // The end handle is already at the bottom edge: holding it there
            // is a long-press on the text, which selects a new word (the first
            // tablet run, landscape: 391 CSS px of page). DuckDuckGo does not
            // autoscroll a held handle (H5), so do what a reader does: scroll
            // the page up a third with a slow drag, which keeps the
            // selection, and pull the handle down again.
            const middle = now.headerBottom + (now.height - now.headerBottom) / 2;
            const distance = (now.height - now.headerBottom) / 3;
            await device.drag(toDevice({ x: now.width / 2, y: middle + distance / 2 }), toDevice({ x: now.width / 2, y: middle - distance / 2 }), 900, 'scroll the page up a third, keeping the selection');
            await sleep(600);
            now = await layout();
            followViewport(now);
            if (!now.selection?.end) break;
            grab = handlePoint(now.selection.end);
          }
          const seq = await mark();
          await device.hold(toDevice(grab), toDevice({ x: grab.x, y: now.height - 6 }), 1500, 'hold the end handle at the bottom edge');
          peek = (await peekSince(seq)) ?? peek;
        }
      }
      const anchor = DRY ? null : { start: peek?.start, end: peek?.end };
      if (!DRY && (parseEnd(anchor.end)?.index ?? 0) < blockIndex(t['w4-start'].blockId) + 2) {
        return { status: 'FAIL', detail: `the selection did not reach three paragraphs (${anchor.start} → ${anchor.end})` };
      }
      // Away: flings until 400 blocks past the start; back: flings until it is on screen again.
      const startIndex = blockIndex(t['w4-start'].blockId);
      if (DRY) {
        console.log('      (flings up until block 401 is on screen, then down until block 1 is; never pulling at the very top)');
        await device.drag(toDevice({ label: 'lower middle' }), toDevice({ label: 'upper middle' }), 80, 'fling');
      } else {
        for (let flings = 0; flings < 120; flings++) {
          const where = await layout();
          if (blockIndex(where.firstVisible) >= startIndex + 400) break;
          await device.drag(toDevice({ x: where.width / 2, y: where.height * 0.8 }), toDevice({ x: where.width / 2, y: where.height * 0.25 }), 80, 'fling down the book');
          await settle();
        }
        for (let flings = 0; flings < 120; flings++) {
          const where = await layout();
          // Two screens short of the top: a fling from closer carried the page
          // to the top with finger travel left over, which DuckDuckGo took as
          // pull-to-refresh, and the page reloaded under the Translate tap
          // (portrait, the tablet runs). The slow drags below never pull there.
          if (blockIndex(where.firstVisible) <= startIndex + 1 || where.scrollY < 2 * where.height) break;
          // 40 ms over 0.3→0.9 of the page: at 80 ms over 0.3→0.85, landscape's
          // 391 CSS px made a drag of ~130 px with no momentum (portrait's
          // twice-as-long stroke flung), and W4 never got back to its start.
          await device.drag(toDevice({ x: where.width / 2, y: where.height * 0.3 }), toDevice({ x: where.width / 2, y: where.height * 0.9 }), 40, 'fling back up');
          await settle();
        }
        await bringIntoView('w4-start');
      }
      let where = await layout();
      followViewport(where);
      // The rail comes back once the selection is on screen again, a moment
      // after the scroll that brought it there.
      for (let wait = 0; !DRY && !where.rail.Translate && wait < 10; wait++) {
        await sleep(300);
        where = await layout();
        followViewport(where);
      }
      const translate = DRY ? named('rail: Translate') : where.rail.Translate;
      if (!translate) return { status: 'FAIL', detail: 'the rail is gone after the scroll (the selection was lost)' };
      const seq = await mark();
      await device.tap(toDevice(centre(translate)), 'tap Translate on the rail');
      await device.screencap(`${o}-W4-translate`);
      if (DRY) return;
      const action = await waitFor(seq, (r) => r.source === 'app' && r.kind === 'action' && r.fields.action === 'translate', 8000, 'Translate action').catch(() => null);
      if (!action) return { status: 'FAIL', detail: `no Translate action recorded (tap off by ${aimError(seq, centre(translate)) ?? '?'} px)` };
      const ok = action.fields.start === anchor.start && action.fields.end === anchor.end;
      return { status: ok ? 'PASS' : 'FAIL', detail: `resolved ${action.fields.start} → ${action.fields.end}${ok ? '' : `, selected ${anchor.start} → ${anchor.end}`}` };
    },
  },
  {
    id: 'W5',
    title: 'long-press inside a verse, a name and a numbered ḥadīth (Study)',
    mirrors: 'S marked-text cases; FOUND_ISSUES 107\'s tablet line',
    async run(o) {
      const results = [];
      const clicks = [];
      for (const name of ['w5-verse', 'w5-name', 'w5-hadith']) {
        await open(RENDERED_BOOK);
        const { seq, peek, error } = await longPressWord(name);
        const where = await layout();
        await device.screencap(`${o}-W5-${name}`);
        if (DRY) continue;
        clicks.push(clicksSince(seq));
        const ok = Boolean(peek?.active && covers(peek, name) && where.dialogs.length === 0 && railShown(where));
        results.push({ name, ok, text: `${name}: ${peek?.active ? `${peek.start} → ${peek.end}${railShown(where) ? '' : `, rail NOT shown (${pointerEnd(seq)})`}` : `no selection (aim off by ${error ?? '?'} px)`}${where.dialogs.length ? `, and a sheet opened (${where.dialogs.join(', ')})` : ''}` });
      }
      if (DRY) return;
      return {
        status: results.every((r) => r.ok) ? 'PASS' : 'FAIL',
        detail: results.map((r) => r.text).join('; '),
        answers: { H1: `Study, marked text: a click followed ${clicks.filter(Boolean).length} of 3 long-presses` },
      };
    },
  },
  {
    id: 'W6',
    title: 'select, then tap elsewhere on text, then on a name (Study); select, then tap elsewhere (Reading)',
    mirrors: 'the new tap-while-selected rule',
    async run(o) {
      await open(BOOK);
      const first = await longPressWord('w1-word');
      if (!DRY && !first.peek?.active) return { status: 'FAIL', detail: 'the long-press made no selection' };
      const elsewhere = await bringIntoView('w6-elsewhere');
      const seq = await mark();
      await device.tap(toDevice(DRY ? named('w6-elsewhere') : centre(elsewhere)), 'tap elsewhere on text while selected');
      const peek = await peekSince(seq);
      const where = await layout();
      await device.screencap(`${o}-W6-study-tap`);

      // P4c: the same with a marked name under the tap, where the rule changes
      // what happens. The tap collapses the selection before its click (H2), so
      // before P4c the click opened the name's sheet. Then the control: the
      // same tap with nothing selected opens it, so a miss cannot pass.
      await open(RENDERED_BOOK);
      const onPlain = await longPressWord('w7-plain', 'long-press a plain word, to tap a name while it is selected');
      const name = await bringIntoView('w5-name');
      const entitySeq = await mark();
      await device.tap(toDevice(DRY ? named('w5-name') : centre(name)), 'tap a name while text is selected');
      await sleep(DRY ? 0 : 900);
      const entityPeek = await peekSince(entitySeq);
      const entityWhere = await layout();
      await device.screencap(`${o}-W6-name-tap`);
      const controlName = await bringIntoView('w5-name');
      await device.tap(toDevice(DRY ? named('w5-name') : centre(controlName)), 'control: tap the name with nothing selected');
      await sleep(DRY ? 0 : 900);
      const controlWhere = await layout();
      await device.screencap(`${o}-W6-name-control`);

      // Reading mode since P5: a long-press selects there too, and the tap
      // while selected only clears it: no quick translation, no notice.
      await open(BOOK, { mode: 'reading' });
      const reading = await longPressWord('w1-word', 'Reading mode: long-press w1-word');
      const readingTarget = await bringIntoView('w6-elsewhere');
      const readingSeq = await mark();
      await device.tap(toDevice(DRY ? named('w6-elsewhere') : centre(readingTarget)), 'Reading mode: tap elsewhere');
      await sleep(DRY ? 0 : 900);
      const readingWhere = await layout();
      await device.screencap(`${o}-W6-reading-tap`);
      if (DRY) return;

      const down = appRecords(seq, 'pointerdown')[0];
      const click = appRecords(seq, 'click')[0];
      // The page's own selection, and the app's last peek: a tap that left the
      // selection alone makes no new peek at all.
      const cleared = !where.selection && !(peek ?? currentPeek())?.active;
      const opened = where.dialogs.length > 0 || where.quickTranslations > 0;
      const nameSelected = Boolean(onPlain.peek?.active);
      const nameCleared = !entityWhere.selection && !(entityPeek ?? currentPeek())?.active;
      const nameOpened = entityWhere.dialogs.length > 0;
      const controlOpened = controlWhere.dialogs.length > 0;
      const refused = appRecords(entitySeq, 'state').find((r) => r.fields.tap === 'refused');
      const namePass = nameSelected && nameCleared && !nameOpened && controlOpened;
      const readingSelected = Boolean(reading.peek?.active);
      const readingPass = readingSelected && !readingWhere.selection && !paragraphTapTaken(readingWhere) && readingWhere.dialogs.length === 0;
      return {
        status: cleared && !opened && namePass && readingPass ? 'PASS' : 'FAIL',
        detail: `Study: the selection ${cleared ? 'was cleared' : 'stayed'}${opened ? `, and something opened (${where.dialogs.join(', ') || `${where.quickTranslations} quick translations`})` : ', nothing opened'}. ` +
          `A name tapped while selected: ${nameSelected ? `the selection ${nameCleared ? 'was cleared' : 'stayed'}, ${nameOpened ? `and its sheet opened (${entityWhere.dialogs.join(', ')})` : 'nothing opened'}${refused ? ` (tap refused: ${refused.fields.why})` : ''}` : 'the long-press made no selection'}; ` +
          `the control tap on it with nothing selected ${controlOpened ? `opened ${controlWhere.dialogs.join(', ')}` : 'opened nothing (a miss: the case proves nothing)'}. ` +
          `Reading: the long-press ${readingSelected ? 'selected' : 'selected nothing'}; the tap while selected ${readingWhere.selection ? 'left it' : 'cleared it'}, and ${tapTaken(readingWhere)} (${appRecords(readingSeq, 'click').length} click)`,
        answers: {
          H2: click
            ? `a tap while selected: the selection was "${down?.fields.selection}" at pointerdown and "${click.fields.selection}" at click${click.fields.selection === 'range' ? ' (still there when the click came)' : ' (collapsed before the click)'}`
            : `a tap while selected: no click arrived (pointerdown saw "${down?.fields.selection ?? 'nothing'}")`,
        },
      };
    },
  },
  {
    id: 'W7',
    title: 'Reading mode: tap a paragraph, tap a verse in it, long-press a word',
    mirrors: 'R Reading-mode cases; S "Reading mode: a long press selects" (P5)',
    async run(o) {
      await open(RENDERED_BOOK, { mode: 'reading' });
      const plain = await bringIntoView('w7-plain');
      let seq = await mark();
      await device.tap(toDevice(DRY ? named('w7-plain') : centre(plain)), 'Reading mode: tap a plain paragraph');
      await sleep(DRY ? 0 : 1200);
      const afterPlain = await layout();
      await device.screencap(`${o}-W7-tap-paragraph`);
      const plainClicks = DRY ? 0 : clicksSince(seq);

      await open(RENDERED_BOOK, { mode: 'reading' });
      const verse = await bringIntoView('w7-verse');
      seq = await mark();
      await device.tap(toDevice(DRY ? named('w7-verse') : centre(verse)), 'Reading mode: tap the verse');
      await sleep(DRY ? 0 : 1200);
      const afterVerse = await layout();
      await device.screencap(`${o}-W7-tap-verse`);

      await open(RENDERED_BOOK, { mode: 'reading' });
      const press = await longPressWord('w7-word', 'Reading mode: long-press a word');
      await sleep(DRY ? 0 : 900);
      const afterPress = await layout();
      await device.screencap(`${o}-W7-long-press`);
      if (DRY) return;
      // P5: a tap anywhere is the paragraph's, a verse included (no sheet),
      // and a long-press selects, brings the rail, and its click translates
      // nothing (R2: the click after a long-press must not be taken).
      const pass =
        paragraphTapTaken(afterPlain) &&
        paragraphTapTaken(afterVerse) && afterVerse.dialogs.length === 0 &&
        Boolean(press.peek?.active) && railShown(afterPress) && !paragraphTapTaken(afterPress);
      return {
        status: pass ? 'PASS' : 'FAIL',
        detail: `tap on a paragraph: ${tapTaken(afterPlain)} (${plainClicks} click); ` +
          `tap on the verse: ${afterVerse.dialogs.length ? `a sheet (${afterVerse.dialogs.join(', ')})` : 'no sheet'}, and it ${tapTaken(afterVerse)}; ` +
          `long-press: ${press.peek?.active ? 'a selection' : 'no selection'}, the rail ${railShown(afterPress) ? 'drawn' : 'not drawn'} (${pointerEnd(press.seq)}), ${clicksSince(press.seq)} click after it, and it ${tapTaken(afterPress)}`,
        answers: { H1: `Reading mode: ${clicksSince(press.seq) ? `a click followed the long-press, and it ${tapTaken(afterPress)}${/^was taken|^opened/.test(tapTaken(afterPress)) ? ' (R2)' : ''}` : 'no click after the long-press'}` },
      };
    },
  },
  {
    id: 'W8',
    title: 'double-tap a word',
    mirrors: 'R double-tap',
    async run(o) {
      await open(RENDERED_BOOK);
      const word = await bringIntoView('w8-word');
      const seq = await mark();
      await device.doubleTap(toDevice(DRY ? named('w8-word') : centre(word)), 'double-tap the dictionary word');
      await sleep(DRY ? 0 : 1200);
      const where = await layout();
      await device.screencap(`${o}-W8-double-tap`);
      if (DRY) return;
      const downs = appRecords(seq, 'pointerdown');
      const gap = downs.length >= 2 ? downs[1].at - downs[0].at : null;
      const dictionary = appRecords(seq, 'action').some((r) => r.fields.action === 'dictionary');
      if (gap === null || gap > 300) {
        return { status: 'NOT-REALISTIC', detail: `the two taps came ${gap ?? '?'} ms apart; a double-tap must be under 300 ms. By finger instead` };
      }
      const peek = lastOf(appRecords(seq, 'selectionchange'))?.fields;
      const ok = dictionary && where.dialogs.length > 0 && !peek?.active;
      return { status: ok ? 'PASS' : 'FAIL', detail: `taps ${gap} ms apart; dictionary ${dictionary ? 'asked' : 'not asked'}; sheet ${where.dialogs.join(', ') || 'none'}; selection ${peek?.active ? 'left behind' : 'cleared'}` };
    },
  },
  {
    id: 'W9',
    title: 'select, rotate and back; select, open the panel; a selection set by setBaseAndExtent',
    mirrors: 'new (P6)',
    baseline: 'P6',
    async run(o, { turn }) {
      await open(BOOK);
      const first = await longPressWord('w1-word');
      const kept = (peek) => (peek?.active ? (peek.start === first.peek?.start && peek.end === first.peek?.end ? 'kept' : `moved to ${peek.start} → ${peek.end}`) : 'lost');
      await turn(o === 'landscape' ? 'portrait' : 'landscape');
      await sleep(DRY ? 0 : 800);
      await sync();
      const rotated = DRY ? null : currentPeek();
      await device.screencap(`${o}-W9-rotated`);
      await turn(o);
      await sleep(DRY ? 0 : 800);
      await sync();
      const back = DRY ? null : currentPeek();

      await open(BOOK);
      const second = await longPressWord('w1-word');
      const where = await layout();
      const seq = await mark();
      const cards = DRY ? named('Hide cards / ▲ Cards') : where.controls.cards;
      if (cards) await device.tap(toDevice(centre(cards)), 'tap the card panel control');
      await sleep(DRY ? 0 : 800);
      await sync();
      const panel = DRY ? null : currentPeek();
      const panelSelection = DRY ? null : (await layout()).selection;
      await device.screencap(`${o}-W9-panel`);

      // H3: does a selection the app sets (setBaseAndExtent) get native handles?
      const beforeSet = await mark();
      await open(BOOK, { select: 'w1-word' });
      if (!DRY) await waitFor(beforeSet, (r) => r.kind === 'programmatic-select', 20_000, 'programmatic selection');
      const shot = await device.screencap(`${o}-W9-set-by-the-app`);
      const set = DRY ? null : await layout();
      const later = DRY ? null : set.targets['w2-later'];
      const dragged = await dragEndHandle(later ?? named('w2-later'), 'w2-later');
      if (DRY) return;
      const panelKept = second.peek?.active ? (panel?.active && panelSelection ? 'kept' : 'lost') : 'not tried (no selection)';
      void seq;
      return {
        status: 'BASELINE',
        detail: `rotation: ${kept(rotated)}, and back: ${kept(back)}; the panel control: ${cards ? panelKept : 'not found'}`,
        answers: {
          H3: `a selection set with setBaseAndExtent: ${dragged.moved ? 'its end handle could be dragged (native handles shown)' : `no handle could be dragged at its end (${dragged.reason}); see ${shot?.path}`}`,
          H4: `the selection ${kept(rotated)} on rotating, ${kept(back)} on rotating back`,
        },
      };
    },
  },
  {
    id: 'W10',
    title: 'select mid-word, Grow ×3',
    mirrors: 'new (P7)',
    baseline: 'P7',
    async run(o) {
      await open(BOOK);
      await longPressWord('w1-word');
      const where = await layout();
      await device.screencap(`${o}-W10-rail`);
      if (DRY) return;
      const labels = Object.keys(where.rail ?? {});
      const grow = labels.find((label) => /^Grow/.test(label));
      return { status: 'BASELINE', detail: grow ? `the rail has "${grow}": this case asserts once P7 lands` : `no Grow on the rail yet (P7); the rail holds ${labels.length} buttons` };
    },
  },
  {
    id: 'W11',
    title: 'a stylus swipe over text',
    mirrors: 'new (P9 decides on it)',
    async run(o) {
      if (!DRY && !device.input.stylus) return { status: 'NOT-REALISTIC', detail: 'this Android\'s `input` has no stylus source' };
      await open(BOOK);
      const from = await bringIntoView('w11-from', 'w11-to');
      const where = await layout();
      const to = DRY ? named('w11-to') : where.targets['w11-to'];
      const seq = await mark();
      await device.stylusSwipe(toDevice(DRY ? named('w11-from') : centre(from)), toDevice(centre(to)), 600, 'stylus swipe across a line');
      const peek = await peekSince(seq);
      const now = await layout();
      await device.screencap(`${o}-W11-stylus`);
      if (DRY) return;
      const down = appRecords(seq, 'pointerdown')[0];
      return {
        status: 'BASELINE',
        detail: `pointerType "${down?.fields.type ?? 'none arrived'}", buttons ${down?.fields.buttons ?? '?'}; ${peek?.active ? `selected ${peek.start} → ${peek.end}` : 'selected nothing'}; the page scrolled ${now.scrollY - where.scrollY} px`,
        answers: { H7: `by hand: the S Pen's side button cannot be injected. An injected stylus swipe arrives as "${down?.fields.type ?? 'nothing'}" and ${peek?.active ? 'selects' : 'does not select'}` },
      };
    },
  },
  {
    id: 'W12',
    title: 'across an honorific: name to past the drawn words; on the drawn words; across a run of spaces',
    mirrors: 'S\'s ligature and space-run cases (FOUND_ISSUES 187, 190)',
    async run(o) {
      await open(RENDERED_BOOK);
      const name = await longPressWord('w12-name');
      let across = null;
      if (DRY || name.peek?.active) {
        const where = DRY ? null : await layout();
        across = await dragEndHandle(where?.targets['w12-past'] ?? named('w12-past'), 'w12-past');
      }
      const acrossShot = await device.screencap(`${o}-W12-across-honorific`);

      await open(RENDERED_BOOK);
      const drawn = await longPressWord('w12-drawn', 'long-press the drawn words of ﷺ');
      const drawnShot = await device.screencap(`${o}-W12-on-drawn-words`);

      await open(RENDERED_BOOK);
      const run = await longPressWord('w12-run-start');
      let spaces = null;
      if (DRY || run.peek?.active) {
        const where = DRY ? null : await layout();
        spaces = await dragEndHandle(where?.targets['w12-run-end'] ?? named('w12-run-end'), 'w12-run-end');
      }
      await device.screencap(`${o}-W12-space-run`);
      if (DRY) return;

      const ends = (length, first, last) => (length <= 12 ? `"${first}"` : `"${first}"…"${last}"`);
      const text = (peek) => (peek?.active
        ? `${peek.start} → ${peek.end}; the browser's text ${peek.length} characters ${ends(peek.length, peek.first, peek.last)}, Block.text's ${peek.anchorLength} ${ends(peek.anchorLength, peek.anchorFirst, peek.anchorLast)}`
        : 'no selection');
      const acrossPeek = across?.peek ?? null;
      const ok = Boolean(acrossPeek?.active && covers(acrossPeek, 'w12-name') && parseEnd(acrossPeek.end)?.offset >= t['w12-past'].start);
      return {
        status: ok ? 'PASS' : 'FAIL',
        detail: `name to past ﵁: ${text(acrossPeek)}; on the drawn words: ${text(drawn.peek)}; across the space run: ${text(spaces?.peek)}`,
        answers: {
          H10: `across ﵁: ${text(acrossPeek)} (highlight and handles: ${acrossShot?.path}); a long-press on the drawn words of ﷺ: ${text(drawn.peek)} (${drawnShot?.path})`,
        },
      };
    },
  },
];

const H_QUESTIONS = {
  H1: 'after a long-press that selected, does click fire?',
  H2: 'on a tap while selected, does the selection collapse before click?',
  H3: 'does setBaseAndExtent show native handles?',
  H4: 'does a selection survive rotation?',
  H5: 'do handles autoscroll the document?',
  H6: 'does a selection survive entities loading?',
  H7: 'does the S Pen button-drag select?',
  H8: 'is selectionchange sent during handle drags?',
  H9: 'where does the system action bar sit, and what does DuckDuckGo add?',
  H10: 'across an honorific: what is highlighted, where do the handles land, what does toString() give?',
};
/** Not answered by any case: said so, rather than left blank. */
const UNANSWERED = {
  H6: 'not measured here: nothing on the device makes entities arrive under a live selection on cue. P6 makes the trigger in S; by hand on the tablet if needed',
  H7: 'by hand: the S Pen side button cannot be injected (W11 shows what an injected stylus does)',
  H9: 'by eye, from the W1 screenshots',
};

// ---- the run ---------------------------------------------------------------------

async function setup() {
  const { stdout } = await run(['devices']);
  const rows = stdout.split(/\r?\n/).slice(1).map((line) => line.trim()).filter((line) => line && !line.startsWith('*')).map((line) => line.split(/\s+/));
  const serial = process.env.ANDROID_SERIAL;
  const chosen = serial ? rows.find(([id]) => id === serial) : rows.length === 1 ? rows[0] : null;
  if (rows.length === 0) {
    throw new SetupError('No Android device is attached (`adb devices` lists none). Connect the tablet by USB, unlock it, allow USB debugging when it asks, and run this again.');
  }
  if (serial && !chosen) throw new SetupError(`ANDROID_SERIAL is ${serial}, which is not attached (attached: ${rows.map(([id]) => id).join(', ')}).`);
  if (!chosen) throw new SetupError(`Several devices are attached (${rows.map(([id]) => id).join(', ')}): set ANDROID_SERIAL to the tablet's.`);
  if (chosen[1] === 'unauthorized') throw new SetupError('The tablet is attached but has not allowed USB debugging from this PC: unlock it, accept "Allow USB debugging?", and run this again.');
  if (chosen[1] !== 'device') throw new SetupError(`The tablet is attached but ${chosen[1]}: reconnect the cable and run this again.`);
  process.env.ANDROID_SERIAL = chosen[0];

  const prop = (name) => shell(`getprop ${name}`);
  const versionOf = (dump) => /versionName=(\S+)/.exec(dump)?.[1] ?? 'not installed';
  const help = await shell('input 2>&1');
  device.input = {
    draganddrop: /\bdraganddrop\b/.test(help),
    motionevent: /\bmotionevent\b/.test(help),
    stylus: /\bstylus\b/.test(help),
  };
  const longPress = Number(await shell('settings get secure long_press_timeout'));
  device.longPressMs = Number.isFinite(longPress) && longPress > 0 ? longPress : 400;
  const webview = /\(([\w.]+), ([^)]+)\)/.exec(await shell('dumpsys webviewupdate | grep -i "current webview package"'));
  const size = /(\d+)x(\d+)/.exec(await shell('wm size'));
  const rotation = {
    accelerometer: await shell('settings get system accelerometer_rotation'),
    user: await shell('settings get system user_rotation'),
  };
  const sendevent = await shell('test -w /dev/input/event0 && echo writable || echo not writable');
  const info = {
    device: `${await prop('ro.product.manufacturer')} ${await prop('ro.product.model')} (${chosen[0]})`,
    android: `${await prop('ro.build.version.release')} (SDK ${await prop('ro.build.version.sdk')})`,
    duckduckgo: versionOf(await shell(`dumpsys package ${DUCKDUCKGO} | grep versionName`)),
    webview: webview ? `${webview[1]} ${webview[2]}` : 'unknown',
    'long_press_timeout': `${device.longPressMs} ms${Number.isFinite(longPress) && longPress > 0 ? '' : ' (not set; Android\'s default)'}`,
    'input draganddrop': device.input.draganddrop ? 'yes' : 'no',
    'input motionevent': device.input.motionevent ? 'yes' : 'no',
    'input stylus': device.input.stylus ? 'yes' : 'no',
    sendevent: `/dev/input/event0 ${sendevent} by the shell user (not used)`,
    screen: size ? `${size[1]}×${size[2]} (natural)` : 'unknown',
    // Printed so a run that is killed before it puts these back (its finally
    // and SIGINT handler do) leaves the owner's settings on screen: a run
    // stopped mid-way once left the tablet locked in landscape, and the next
    // run saved that as the settings to restore.
    rotation: `user_rotation ${rotation.user}, accelerometer_rotation ${rotation.accelerometer} (put back at the end)`,
  };
  console.log('\nThe tablet');
  for (const [key, value] of Object.entries(info)) console.log(`  ${key.padEnd(20)} ${value}`);
  if (/not installed/.test(info.duckduckgo)) throw new SetupError(`DuckDuckGo (${DUCKDUCKGO}) is not installed on the tablet.`);

  const reverse = await run(['reverse', `tcp:${PORT}`, `tcp:${PORT}`]);
  if (reverse.code !== 0) throw new SetupError(`adb reverse tcp:${PORT} tcp:${PORT} failed: ${reverse.stderr.trim()}`);

  let response;
  try {
    response = await fetch(`${SINK}?since=0`);
  } catch {
    throw new SetupError(`Nothing answers on ${SERVER}. Start the dev server in another terminal and leave it running:\n  npm run dev -- --port ${PORT} --strictPort`);
  }
  if (response.status !== 200 || !/ndjson/.test(response.headers.get('content-type') ?? '')) {
    throw new SetupError(`Something answers on port ${PORT}, but not the dev server's selection-log sink (HTTP ${response.status}). Is it \`vite preview\`, or another app? The sink exists only under \`npm run dev\`.`);
  }
  await fetch(SINK, { method: 'DELETE' });
  await shell('input keyevent KEYCODE_WAKEUP');
  const natural = size && Number(size[1]) > Number(size[2]) ? 'landscape' : 'portrait';
  return { rotation, natural };
}

async function main() {
  console.log(`Check W: selection on the tablet, in DuckDuckGo, through adb${DRY ? ' (--dry: the plan only, nothing is touched)' : ''}`);
  const cases = CASES.filter((c) => !ONLY || ONLY.has(c.id));
  if (cases.length === 0) {
    console.error(`--only matched no case (there are ${CASES.map((c) => c.id).join(', ')})`);
    process.exit(2);
  }

  let restore = async () => {};
  let natural = 'landscape';
  if (DRY) {
    console.log('\nWould check: adb devices; getprop (model, Android); dumpsys (DuckDuckGo, WebView); settings get secure long_press_timeout;');
    console.log('  `input` help (draganddrop, motionevent, stylus); whether /dev/input/event0 is writable; wm size; the rotation settings.');
    console.log(`Would run: adb reverse tcp:${PORT} tcp:${PORT}; GET ${SINK} (the dev server must answer); DELETE it.`);
  } else {
    let saved;
    try {
      saved = await setup();
    } catch (error) {
      if (error instanceof SetupError) {
        console.error(`\nCannot start: ${error.message}`);
        process.exit(2);
      }
      throw error;
    }
    natural = saved.natural;
    restore = async () => {
      await shell(`settings put system user_rotation ${saved.rotation.user === 'null' ? 0 : saved.rotation.user}`);
      await shell(`settings put system accelerometer_rotation ${saved.rotation.accelerometer === 'null' ? 1 : saved.rotation.accelerometer}`);
    };
    process.on('SIGINT', () => {
      void restore().finally(() => process.exit(130));
    });
  }

  /** Turn the tablet to an orientation and wait for the page to follow. */
  const turn = async (orientation) => {
    const value = orientation === natural ? 0 : 1;
    await device.shell('settings put system accelerometer_rotation 0', 'rotation: fixed');
    await device.shell(`settings put system user_rotation ${value}`, `rotation: ${orientation}`);
    if (DRY) return;
    const until = Date.now() + 10_000;
    while (Date.now() < until) {
      await sleep(500);
      await sync();
      const latest = lastOf(log.filter((r) => r.kind === 'layout'));
      if (!latest || (latest.fields.width > latest.fields.height) === (orientation === 'landscape')) break;
    }
    await sleep(1000);
    const shot = await device.screencap(`${orientation}-rotation`);
    screen = { width: shot.width, height: shot.height };
  };

  const results = [];
  const answers = {};
  try {
    for (const orientation of ORIENTATIONS) {
      console.log(`\n=== ${orientation} ===`);
      await turn(orientation);
      // Calibrated once per orientation, on plain text in Study; each case's
      // first gesture is checked against it (aimError).
      calibration = null;
      fence = null;
      try {
        await open(BOOK, { calibrateHere: true });
      } catch (error) {
        throw new SetupError(`calibration in ${orientation} failed: ${String(error?.message ?? error)}`);
      }
      for (const testCase of cases) {
        console.log(`\n  ${testCase.id} ${testCase.title}  [mirrors ${testCase.mirrors}${testCase.baseline ? `; a baseline until ${testCase.baseline}` : ''}]`);
        let result;
        aimRetries = [];
        try {
          result = await testCase.run(orientation, { turn });
        } catch (error) {
          if (error instanceof SetupError) throw error;
          result = { status: 'FAIL', detail: `stopped: ${String(error?.message ?? error).split('\n')[0]}` };
        }
        if (DRY) continue;
        if (result && aimRetries.length) result.detail += ` (aim retried once: ${aimRetries.join(', ')})`;
        results.push({ id: testCase.id, orientation, ...result });
        console.log(`  ${result.status.padEnd(13)} ${testCase.id} ${orientation}: ${result.detail}`);
        for (const [h, answer] of Object.entries(result.answers ?? {})) (answers[h] ??= []).push(`${orientation}, ${testCase.id}: ${answer}`);
      }
    }
  } finally {
    if (!DRY) await restore();
  }
  if (DRY) {
    console.log('\nThen: the rotation settings put back, one PASS / FAIL / NOT-REALISTIC / BASELINE line per case and orientation, and H1–H10:');
    for (const [h, question] of Object.entries(H_QUESTIONS)) console.log(`  ${h.padEnd(4)} ${question}`);
    return 0;
  }

  console.log('\n=== Results ===');
  for (const r of results) console.log(`  ${r.status.padEnd(13)} ${r.id.padEnd(4)} ${r.orientation.padEnd(10)} ${r.detail}`);
  console.log('\n=== H1–H10 (docs/plans/selection.md, "Why this order") ===');
  for (const [h, question] of Object.entries(H_QUESTIONS)) {
    console.log(`  ${h}  ${question}`);
    const lines = answers[h] ?? [UNANSWERED[h] ?? 'no case answered it in this run'];
    if (answers[h] && UNANSWERED[h]) lines.push(UNANSWERED[h]);
    for (const line of lines) console.log(`        ${line}`);
  }
  console.log(`\nScreenshots in ${OUT}/ (gitignored). adb reverse tcp:${PORT} is left in place; \`adb reverse --remove tcp:${PORT}\` takes it away.`);
  const failed = results.filter((r) => r.status === 'FAIL').length;
  const count = (status) => results.filter((r) => r.status === status).length;
  console.log(`\n${failed ? 'FAIL' : 'PASS'} — ${count('PASS')} pass, ${failed} fail, ${count('NOT-REALISTIC')} not realistic, ${count('BASELINE')} baseline\n`);
  return failed ? 1 : 0;
}

process.exit(await main());
