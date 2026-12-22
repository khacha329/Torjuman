// The local reproduction harness: the real app, the owner's real data, the
// real providers.
//
//   npm run repro                      every case in local-data/cases.json
//   npm run repro -- --only a,b        only the cases with these ids
//   npm run repro -- --no-paid         the local lookups only; no provider call
//   npm run repro -- --reuse           keep the test browser's profile between
//                                      runs (local-data/.profile), so the books
//                                      are imported once
//   npm run repro -- --headed          show the browser
//   npm run repro -- --cases <name>    another cases file in local-data/
//   npm run repro -- --out <name>      write to local-data/results/<name>/, the
//                                      same folder every run, not a new one
//                                      named by the time
//   npm run repro -- --resume          with --out: leave out the cases that
//                                      folder already holds a result for
//   npm run repro -- --cap <n>         provider requests this run may send
//                                      (default 30)
//   npm run repro -- --pace <seconds>  wait this long after each case that
//                                      called a provider
//   npm run repro -- --shard 1/2       only the first half of the cases left to
//                                      run (every second one), so that two runs
//                                      can share a folder and go at once
//   npm run repro -- --canned          answer every request to Claude here, from
//                                      the case's old card (repro-canned.mjs):
//                                      no key is loaded and nothing is paid.
//                                      Needs an --out ending in '-canned'
//   npm run repro -- --hadith-dir <dir>  import the ḥadīth files of <dir>
//                                      (relative to the checkout, or absolute)
//                                      in place of hadith-json/. Given again,
//                                      each folder is imported in turn, so a
//                                      later folder's file replaces an earlier
//                                      one of the same collection, as Settings
//                                      replaces it: `--hadith-dir ../hadith-json
//                                      --hadith-dir local-data/sunnah/converted-normalize`
//                                      from a worktree beside the checkout
//                                      (no fallback to the main checkout here,
//                                      unlike hadith-json/ alone) is
//                                      hadith-json with sunnah.com's dump in
//                                      place of the eight it converts
//                                      (docs/plans/sunnah-dump-import.md, step 7)
//
// Why it exists. Every other check in scripts/ runs on synthetic books and
// canned provider responses, so that it can run anywhere and commit its
// record. What they cannot show is a bug that needs the owner's own cards, a
// real 14,000-block commentary, the imported ḥadīth collections or a live
// model's actual answer. This runs exactly that, on the owner's PC, and keeps
// everything it reads and writes in the gitignored local-data/. A case it
// finds failing is fixed in src/ and then pinned by a synthetic scenario in
// check Q or P; this harness is where the bug is found, not where it stays
// fixed.
//
// What a run does.
//   1. Refuses to start unless git ignores local-data/ (repro-lib.mjs).
//   2. Starts the Vite dev server on 127.0.0.1 (the dev server, not a preview
//      of the build: its proxy routes are what reach quran.com, sunnah.com and
//      dorar here, as on the owner's desk) and Chromium with a new, empty
//      profile at 960×600 touch, the tablet's landscape.
//   3. Writes the keys from local-data/keys.json into that browser's
//      localStorage under services/secrets.ts' names, as Settings does.
//   4. In Settings, through the screen's own file inputs: imports every book
//      export in local-data/, every hadith-json collection in hadith-json/,
//      then restores the work backup.
//   5. Reports each book with its role, flagging a dictionary or a
//      biographical work that is not in the role its lookups read.
//   6. Runs each case through the reader: opens the book at the case's block,
//      makes the selection the way the native handles do (setBaseAndExtent,
//      as checks S and P do), and presses the rail's own button, or taps the
//      ḥadīth. What is recorded is what the app stored and showed.
//   7. Writes results, the provider's raw responses and a screenshot per case
//      under local-data/results/<time>/ (or the folder --out names), and
//      prints pass or fail per case.
//
// Paid calls. Translate, Meaning and Explain (on a Sources card) call a provider. Every request to
// a provider's host is counted as it leaves the browser, and the one past the
// cap (PAID_CAP: 30, or --cap) is refused there, whatever the case that sent
// it: one Translate can be several requests (a retry, a research turn, a
// passage sent in halves). The cap is one number for both providers, and a
// Gemini case can end at Claude when Gemini is busy (the app's fallback), so
// the run's "Provider requests" line says how many each provider was sent.
// The run's cost is printed from the usage each response reports,
// priced with translation/models.ts' own table. Dictionary, biography and
// ḥadīth lookups and `enrich` call no provider, cost nothing and always run
// (a ḥadīth tap can still ask dorar.net for a grading, through the dev proxy).
//
// A long run, over several sittings. The owner's comparison of a free model
// against every existing card (scripts/repro-compare.mjs) is some 200 cases
// against a provider whose free-tier limits are not published, so it cannot be
// one run under one cap. `--out comparison --resume --cap 250 --pace 6` is
// that run: the folder is fixed, a case that has a result in it is left out,
// and the run ends by itself, cleanly, after the first case in which a
// provider answered 429 or the cap refused a request, and after three cases
// in a row that could not reach the provider at all. That stop is in every
// run, with or without these flags. A case counts as having a result unless
// it was skipped, did not run to its end, or was cut short from outside the
// model (`interrupted`: the rate limit, the cap, and for a translate case a
// network that could not be reached); those run again, and none of them
// replaces an answer the folder already holds.
// A result is matched by the case's id alone: change a case's model and give
// it a new id, or a new folder. The same command is then given again, an hour
// or a day later. Each run that reaches its end adds a line to the folder's
// runs.ndjson, since a case run twice keeps only its last result; a run that
// was killed adds none, so the result files are the surer count of the two.
//
// A comparison's own rules. A cases file may carry `rules`, which hold for
// every run of it, whatever flags are given (scripts/repro-compare.mjs writes
// them, the owner's request of 2026-12-22):
//   onlyModel   the one model that may answer. The app's fallback to other
//               models is switched off (the setting, and no other provider's
//               key in the browser), and a request to any other model is
//               refused here, so every case is that model's answer or a failure
//   usdCap      dollars for the whole comparison, over all its runs and the
//               judge, kept in the --out folder (repro-spend.mjs). The request
//               that could pass it is refused before it is sent
//   books       the only book exports to import; the others are not needed
//
// Where the keys are while it runs. In the test browser's localStorage, as the
// owner asked, and so in that browser's profile. Without --reuse the profile
// is a temporary one that Playwright deletes. With --reuse it is
// local-data/.profile, on disk: the keys are in it for as long as the run
// lasts, and when the run ends, by finishing, by an error or by Ctrl+C,
// the entries are removed and the profile's localStorage files are deleted
// (`cleanup`). A run killed outright (the process ended from outside, the
// power) cannot do that; delete local-data/.profile after one. keys.json is
// read from local-data/, or from the path in REPRO_KEYS for a file kept
// outside the repository.
//
// The cases file (local-data/cases.json): { "cases": [ … ] }, each with
//   id        a short name, used for the result files
//   kind      translate | meaning | dictionary | biography | hadith | explain
//             | enrich | excerpt | tap
//   book      the Shamela id (9260)
//   page      the Shamela page index (the number in the page's URL), or
//             { "volume": 1, "page": 55 } for the printed ج/ص; optional, the
//             whole book is searched without it
//   and what to act on:
//     card       the first words of an existing card's Arabic (or its id): the
//                card is found in the work backup and its exact range is
//                selected again, to compare the old card with the new one
//     range      { startBlockId, startOffset, endBlockId, endOffset }: exactly
//                these blocks and offsets, as a card stores them. For a part
//                of a card's range (one block of it, as Translate all sends).
//     selection  the Arabic to select, or "first words … last words"
//     word       one word (meaning, dictionary)
//     name       a name as the book writes it (biography)
//     number     the ḥadīth's printed number (hadith)
//   A `tap` case is Reading mode: `from`, a block's id, and `count` (3): that
//   paragraph and the ones after it are tapped in turn with a finger, as in a
//   lesson, on the owner's profile, and what is stored and shown under each is
//   kept. Translate ahead runs as it does in the app, so a case of 3 taps sends
//   about 5 requests. The first is always Gemini's; with a Claude key loaded, a
//   ḥadīth's excerpt and a fallback from a busy Gemini go to Claude and are
//   paid. `rules.onlyModel` keeps it to one model. The screenshots are
//   <id>-1.png and on.
//   An `enrich` case names a card and calls no provider: the card's ḥadīth
//   segments, as the model returned them then (the app's own notes and English
//   taken off), are put through retrieval/enrich.ts again against what is
//   imported now. It answers "would this card's ḥadīth resolve today" for
//   free; what it cannot show is what today's model would return. A card the
//   work backup does not hold yet (made after it) is given inline instead of
//   `card`: `range` (as described under "and what to act on") and `segments`, the model's ḥadīth segments
//   as the owner's card shows them (`arabic` and `reference`). Since
//   FOUND_ISSUES 136 the lookup is also given the passage's numbered ḥadīth,
//   as the reader gives it (`hadithInPassage`).
//   An `excerpt` case is an `enrich` case (a card, or `range` and `segments`)
//   that then asks for each confident part's verified excerpt (FOUND_ISSUES
//   138), as the reader does after enrichment: paid, capped and counted like
//   any provider request. `excerptProvider` 'anthropic' (the default: Haiku
//   5.5) or 'gemini' (`excerptModel`, default the app's default Gemini
//   model). Its result lists each part with the excerpt shown or none;
//   `expected.excerpts` is how many must be shown.
//   provider, model   for translate: which provider and model the profile is
//             pinned to for this case (default: the profile as it is)
//   profile   for translate: the profile's id or name (default: the card's own
//             when the case names a card, else the active one)
//   expected  what must hold; see `judge` below. A case without it passes when
//             the action completes.
//   explained a sentence saying why a failure is accepted for now; the case
//             is then printed as failing but does not fail the run.

import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { cannedPlan, cannedReply } from './repro-canned.mjs';
import {
  assertDataIgnored, assertNoKeyIn, listData, loadKeys, readBackup, readBookFile, readBookHeader,
  asSent, redactor, roleFit, secretStorageNames, sharedFolder, startVite,
} from './repro-lib.mjs';
import { hasFinalUsage, hasServerTool, openLedger, worstCaseOf } from './repro-spend.mjs';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const valueOf = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const ONLY = valueOf('--only')?.split(',').map((id) => id.trim()) ?? null;
const NO_PAID = flag('--no-paid');
const REUSE = flag('--reuse');
const HEADED = flag('--headed');
const OUT = valueOf('--out');
const RESUME = flag('--resume');
const CANNED = flag('--canned');

/** A flag's whole number of at least `least`, or `fallback` when the flag is absent. */
function numberOf(name, fallback, least) {
  if (!flag(name)) return fallback;
  const value = Number(valueOf(name));
  if (!Number.isInteger(value) || value < least) {
    console.log(`${name} takes a whole number of at least ${least}. Nothing was run.`);
    process.exit(2);
  }
  return value;
}

/** Provider requests one run may send; the next is refused in the browser. */
const PAID_CAP = numberOf('--cap', 30, 1);
/** Seconds to wait after a case that called a provider (--pace). */
const PACE = numberOf('--pace', 0, 0);
// The name becomes a folder under results/, so it may not name a path out of it.
// Nor may it start with '-': `--out --resume` is a forgotten name, not a folder.
if (flag('--out') && !/^\w[\w.-]*$/.test(OUT ?? '')) {
  console.log("--out takes a folder name of letters, digits, '.', '-' and '_', not starting with '.' or '-'. Nothing was run.");
  process.exit(2);
}
if (RESUME && !OUT) {
  console.log('--resume needs --out <name>: a run in a folder named by the time has nothing to resume. Nothing was run.');
  process.exit(2);
}
// Canned answers must never lie in a folder of real ones, where --resume and
// the report would take them for the model's.
if (CANNED && !/-canned$/.test(OUT ?? '')) {
  console.log("--canned needs --out <name> ending in '-canned'. Nothing was run.");
  process.exit(2);
}
if (!CANNED && /-canned$/.test(OUT ?? '')) {
  console.log("A folder ending in '-canned' holds canned answers only. Nothing was run.");
  process.exit(2);
}
const shard = flag('--shard') ? /^([1-9])\/([1-9])$/.exec(valueOf('--shard') ?? '') : ['', '1', '1'];
if (!shard || Number(shard[1]) > Number(shard[2]) || (Number(shard[2]) > 1 && REUSE)) {
  console.log('--shard takes i/n, i no larger than n, and not with --reuse (one kept profile cannot be open twice). Nothing was run.');
  process.exit(2);
}
const [SHARD, SHARDS] = [Number(shard[1]), Number(shard[2])];
/** Added to the names of the files each run writes for itself. */
const shardTag = SHARDS > 1 ? `-${SHARD}of${SHARDS}` : '';
const VIEWPORT = { width: 960, height: 600 };
const PAID_KINDS = new Set(['translate', 'meaning', 'explain', 'excerpt', 'tap']);
const MODEL_HOSTS = { 'generativelanguage.googleapis.com': 'gemini', 'api.anthropic.com': 'anthropic' };

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const started = Date.now();

// ---------------------------------------------------------------- the data

const dataDir = sharedFolder('local-data');
if (!dataDir) {
  console.log('There is no local-data/ folder in this checkout or the main one. Nothing to run.');
  process.exit(2);
}
assertDataIgnored(dataDir);
const data = listData(dataDir);
// A canned run has no business with the real keys: it is given a made-up one,
// which the app needs to see before it will send anything.
const keys = CANNED
  ? { values: { anthropic: 'sk-ant-canned-not-a-real-key-0000' }, missing: ['gemini'], why: null }
  : loadKeys(process.env.REPRO_KEYS || data.keys);
const redact = redactor(keys);
const say = (line = '') => console.log(redact(line));

const casesPath = valueOf('--cases') ? join(dataDir, valueOf('--cases')) : data.cases;
if (!casesPath || !existsSync(casesPath)) {
  say('local-data/cases.json does not exist yet. Run `npm run repro:find` to propose one.');
  process.exit(2);
}
const casesFile = JSON.parse(readFileSync(casesPath, 'utf8'));
const allCases = casesFile.cases ?? [];
const rules = casesFile.rules ?? {};
if (rules.usdCap !== undefined && !OUT) {
  say('This cases file has a dollar cap, which is kept in the results folder: name it with --out. Nothing was run.');
  process.exit(2);
}
if (rules.out && OUT !== rules.out && OUT !== `${rules.out}-canned`) {
  say(`This cases file belongs to --out ${rules.out}, where its spending is counted. Nothing was run.`);
  process.exit(2);
}
if (rules.books) data.books = data.books.filter((path) => rules.books.some((id) => basename(path).startsWith(`${id} `)));
// A case's id names its result files, so it may not name a path out of results/.
const badId = allCases.find((entry) => !/^[\w.-]+$/.test(entry.id ?? ''));
if (badId) {
  say(`A case's id may hold only letters, digits, '.', '-' and '_': ${JSON.stringify(badId.id)}. Nothing was run.`);
  process.exit(2);
}
const cases = ONLY ? allCases.filter((entry) => ONLY.includes(entry.id)) : allCases;
const backup = data.backup ? readBackup(data.backup) : null;

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const outDir = join(dataDir, 'results', OUT ?? stamp);
mkdirSync(outDir, { recursive: true });
const writeJson = (name, value) => writeFileSync(join(outDir, name), redact(JSON.stringify(value, null, 2)));

say(`Data: ${dataDir}`);
say(`  ${data.books.length} book file(s), work backup ${data.backup ? basename(data.backup) : 'MISSING'}, ${cases.length} case(s)`);
if (keys.why) say(`  Keys: ${keys.why}. Paid cases for that provider are skipped, not failed.`);

// ------------------------------------------------- the app's own modules

const server = await startVite({ listen: true });
const base = server.resolvedUrls.local[0];
const arabic = await server.ssrLoadModule('/src/lib/arabic.ts');
const models = await server.ssrLoadModule('/src/translation/models.ts');
const sunnah = await server.ssrLoadModule('/src/retrieval/sunnah.ts');
const storageNames = secretStorageNames();
const ledger = rules.usdCap !== undefined ? openLedger(outDir, rules.usdCap) : null;
/** The provider whose key goes into the browser under `onlyModel`; the others' stay out of it. */
const onlyProvider = !rules.onlyModel ? null : rules.onlyModel.startsWith('claude-') ? 'anthropic' : 'gemini';
const browserKeys = Object.entries(keys.values).filter(([id]) => !onlyProvider || id === onlyProvider || id === 'sunnah');

// --------------------------------------------------------- the browser

const contextOptions = {
  viewport: VIEWPORT, hasTouch: true, isMobile: true, deviceScaleFactor: 1,
  locale: 'en-US', serviceWorkers: 'block',
};
const profileDir = join(dataDir, '.profile');
const signaturePath = join(profileDir, 'repro-signature.json');
// Every --hadith-dir in the order given, or hadith-json/ as before.
const hadithDirs = args.flatMap((arg, i) => (arg === '--hadith-dir' ? [args[i + 1]] : []));
if (hadithDirs.some((dir) => !dir || !existsSync(resolve(dir)))) {
  console.log(`--hadith-dir needs a folder that exists: ${hadithDirs.join(', ')}. Nothing was run.`);
  process.exit(2);
}
const hadithFolders = hadithDirs.length > 0 ? hadithDirs.map((dir) => resolve(dir)) : [sharedFolder('hadith-json')].filter(Boolean);
const hadithFiles = hadithFolders.flatMap((dir) =>
  readdirSync(dir).filter((name) => name.endsWith('.json') && name !== 'books.json').sort().map((name) => join(dir, name)));
// What was imported into a kept profile: a changed file rebuilds it.
const signature = JSON.stringify([...data.books, ...hadithFiles, data.backup].filter(Boolean).map((path) => {
  const stat = statSync(path);
  return [basename(path), stat.size, stat.mtimeMs];
}));
let reused = false;
let browser = null;
let context;
if (REUSE) {
  reused = existsSync(signaturePath) && readFileSync(signaturePath, 'utf8') === signature;
  if (!reused) rmSync(profileDir, { recursive: true, force: true });
  context = await chromium.launchPersistentContext(profileDir, { ...contextOptions, headless: !HEADED });
} else {
  // A new, empty profile that is gone when the run ends.
  browser = await chromium.launch({ headless: !HEADED });
  context = await browser.newContext(contextOptions);
}

// Every provider request is counted and captured here, and refused past the cap.
const paid = { sent: 0, refused: 0, refusedAtCap: 0, otherModel: [], byProvider: { gemini: 0, anthropic: 0 } };
const sentAt = new WeakMap(); // request -> when it left, for the whole time a reply took
let allowPaid = false;
let capture = null; // the running case's list of provider exchanges
const reservations = new WeakMap(); // request -> its entry in the dollar ledger
let refusal = null; // why the last request refused at a cap was refused
let running = null; // the running case and how many requests it has sent, for --canned
const bodyOf = (request) => { try { return JSON.parse(request.postData() ?? '{}'); } catch { return {}; } };
/** The model a request asks for: in the body for Claude, in the path for Gemini. */
const modelAsked = (request, provider) => (provider === 'anthropic' ? bodyOf(request).model : /models\/([^:]+)/.exec(new URL(request.url()).pathname)?.[1]) ?? null;
await context.route((url) => url.hostname in MODEL_HOSTS, async (route) => {
  const provider = MODEL_HOSTS[new URL(route.request().url()).hostname];
  if (!allowPaid || paid.sent >= PAID_CAP) {
    paid.refused++;
    // Counted apart: a request that arrives when no paid case is running (a
    // retry after its case timed out) is refused too, and is not the cap.
    if (allowPaid) { paid.refusedAtCap++; refusal = `the cap of ${PAID_CAP} provider requests was reached`; }
    return route.abort('blockedbyclient');
  }
  const request = route.request();
  const model = modelAsked(request, provider);
  if (rules.onlyModel && model !== rules.onlyModel) {
    paid.refused++;
    paid.otherModel.push(model);
    return route.abort('blockedbyclient');
  }
  if (ledger && provider === 'anthropic') {
    const body = request.postData() ?? '';
    // A profile with external lookup on sends the web search tool.
    const reserved = hasServerTool(bodyOf(request).tools) ? { ok: false, why: 'this request offers web search, whose cost cannot be capped; turn external lookup off in the profile' } : ledger.reserve({
      what: `translate:${running?.id ?? '?'}`, model,
      worstUsd: worstCaseOf(models, model, Buffer.byteLength(body, 'utf8'), bodyOf(request).max_tokens ?? Infinity),
    });
    if (!reserved.ok) {
      paid.refused++;
      paid.refusedAtCap++;
      refusal = `the dollar cap: ${reserved.why}`;
      return route.abort('blockedbyclient');
    }
    reservations.set(request, reserved.id);
  }
  paid.sent++;
  paid.byProvider[provider]++;
  sentAt.set(request, Date.now());
  if (CANNED) return route.fulfill(cannedReply({ body: bodyOf(request), card: running.card, behaviour: running.behaviour, attempt: running.sent++ }));
  return route.continue();
});
/**
 * Replace a request's reservation by its real cost. Only by a cost that is
 * known: a refusal by HTTP status is not billed, and a reply is priced once
 * it holds its final counts (`hasFinalUsage`). Anything else, a reply cut off
 * on the way included, leaves the worst case standing.
 */
function settleSpend(request, status, exchange) {
  const id = reservations.get(request);
  if (!id) return;
  if (status >= 400) ledger.settle(id, 0);
  else if (hasFinalUsage(exchange.response)) ledger.settle(id, usageOf(exchange).costUsd ?? NaN);
}
context.on('response', (response) => {
  const url = new URL(response.url());
  if (!(url.hostname in MODEL_HOSTS) || !capture) return;
  const exchange = {
    provider: MODEL_HOSTS[url.hostname],
    // The path only. Neither provider is sent its key in the URL (check P
    // asserts that), and headers are never recorded here at all.
    path: url.pathname,
    status: response.status(),
    // When the request left, so that `ms` counts the wait for the first byte
    // too, which is most of what the reader waits for.
    startedAt: sentAt.get(response.request()) ?? Date.now(),
    request: response.request().postData() ?? '',
    response: null,
  };
  capture.push(exchange);
  // Stored as the model sent it: Playwright reads Gemini's charset-less
  // event stream as windows-1252, so the text is turned back (`asSent`), and
  // `decoded` tells a reader not to do it again (FOUND_ISSUES 134).
  exchange.done = response.text().then(
    (text) => { exchange.response = asSent(text); exchange.decoded = true; exchange.ms = Date.now() - exchange.startedAt; settleSpend(response.request(), exchange.status, exchange); },
    (error) => { exchange.response = `(the body could not be read: ${error.message})`; },
  );
});

const page = context.pages()[0] ?? (await context.newPage());
const pageLog = [];
page.on('pageerror', (error) => pageLog.push(`pageerror: ${error.message}`));
page.on('console', (message) => { if (message.type() === 'error') pageLog.push(`console: ${message.text()}`); });
page.on('dialog', (dialog) => void dialog.accept());

// ------------------------------------------------- leaving nothing behind

/** Set once the profiles are read: puts back the rows a case pinned. */
let restorePinned = null;
let closing = null;

/**
 * Take the keys out of the browser and close everything, once, however the
 * run ends. A kept profile also loses its localStorage files: removing an
 * entry is a logical delete, and the store keeps the bytes until it compacts.
 * The onboarding flags and the keys are written afresh at every start, so
 * nothing the next run needs is lost; the imported books are in IndexedDB.
 */
function cleanup() {
  closing ??= (async () => {
    await restorePinned?.().catch(() => {});
    await page.evaluate((names) => { for (const name of names) localStorage.removeItem(name); }, Object.values(storageNames)).catch(() => {});
    await context.close().catch(() => {});
    await browser?.close().catch(() => {});
    await server.close().catch(() => {});
    if (REUSE) {
      try {
        rmSync(join(profileDir, 'Default', 'Local Storage'), { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
      } catch {
        console.log('The kept profile\'s localStorage could not be deleted, and it held the keys during the run. Delete local-data/.profile by hand.');
      }
    }
  })();
  return closing;
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => void cleanup().finally(() => process.exit(130)));
// An error anywhere below, a rejected top-level await included, arrives here.
process.on('uncaughtException', async (error) => {
  await cleanup();
  console.log(redact(`The run stopped: ${String(error?.stack ?? error)}`));
  process.exit(1);
});

// ------------------------------------------------ IndexedDB, read directly

/**
 * Run `body(db, arg)` in the page against the app's database.
 *
 * Tried again when the page is reloaded under it: on a cold cache the dev
 * server finds a dependency it had not optimised, optimises it and reloads
 * every open page, which ends whatever was being evaluated there.
 */
const withDb = async (body, arg) => {
  for (let attempt = 0; ; attempt++) {
    try {
      return await withDbOnce(body, arg);
    } catch (error) {
      if (attempt >= 3 || !/Execution context was destroyed|navigation/i.test(String(error?.message))) throw error;
      await page.waitForLoadState('load').catch(() => {});
      await sleep(1000);
    }
  }
};
const withDbOnce = (body, arg) => page.evaluate(async ({ source, arg }) => {
  const db = await new Promise((ok, fail) => {
    const request = indexedDB.open('shamela-reader');
    request.onsuccess = () => ok(request.result);
    request.onerror = () => fail(request.error);
  });
  const all = (store, index, key) => new Promise((ok, fail) => {
    const target = index ? db.transaction(store).objectStore(store).index(index) : db.transaction(store).objectStore(store);
    const request = key === undefined ? target.getAll() : target.getAll(key);
    request.onsuccess = () => ok(request.result);
    request.onerror = () => fail(request.error);
  });
  const count = (store, index, key) => new Promise((ok, fail) => {
    const target = index ? db.transaction(store).objectStore(store).index(index) : db.transaction(store).objectStore(store);
    const request = key === undefined ? target.count() : target.count(key);
    request.onsuccess = () => ok(request.result);
    request.onerror = () => fail(request.error);
  });
  const write = (store, act) => new Promise((ok, fail) => {
    const tx = db.transaction(store, 'readwrite');
    act(tx.objectStore(store));
    tx.oncomplete = () => ok();
    tx.onerror = () => fail(tx.error);
    tx.onabort = () => fail(tx.error ?? new Error(`the ${store} write was aborted`));
  });
  try {
    // eslint-disable-next-line no-new-func -- the body is this script's own source
    return await new Function('db', 'all', 'count', 'write', 'arg', `return (${source})(db, all, count, write, arg);`)(db, all, count, write, arg);
  } finally {
    db.close();
  }
}, { source: body.toString(), arg });

const rowsOf = (store) => withDb((db, all, count, write, store) => all(store), store);

// --------------------------------------------------------------- the boot

say(`\nApp: ${base}  (Chromium ${VIEWPORT.width}×${VIEWPORT.height} touch${REUSE ? reused ? ', profile reused' : ', profile rebuilt' : ', new profile'})`);
await page.goto(base);
await page.evaluate(({ entries }) => {
  localStorage.setItem('shamela-reader.onboarded', '1');
  localStorage.setItem('shamela-reader.catalogOffered', '1');
  for (const [name, value] of entries) localStorage.setItem(name, value);
}, { entries: browserKeys.map(([id, value]) => [storageNames[id], value]) });
await page.reload();
{
  const deadline = Date.now() + 60_000;
  for (;;) {
    const ready = await page.evaluate(async () => (await indexedDB.databases()).some((db) => db.name === 'shamela-reader'));
    if (ready && (await rowsOf('profiles')).length > 0) break;
    if (Date.now() > deadline) throw new Error('the app did not finish its first boot within 60 s');
    await sleep(300);
  }
}

// ------------------------------------------------------------ the imports

const fileInputAfter = (buttonName) =>
  page.getByRole('button', { name: buttonName, exact: true }).locator('xpath=following-sibling::input[@type="file"][1]');

/** The text of the first element matching `pattern` inside the section headed `heading`. */
const sectionStatus = (heading, pattern) => page.evaluate(({ heading, pattern }) => {
  const title = Array.from(document.querySelectorAll('h2')).find((h) => h.textContent.trim() === heading);
  const section = title?.closest('section') ?? title?.parentElement?.parentElement ?? title?.parentElement;
  if (!section) return null;
  const hit = Array.from(section.querySelectorAll('p, div')).find((el) => el.children.length <= 1 && new RegExp(pattern).test(el.textContent.trim()));
  return hit ? hit.textContent.trim() : null;
}, { heading, pattern });

async function waitFor(label, probe, timeoutMs, everyMs = 500) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`timed out: ${label}`);
    await sleep(everyMs);
  }
}

const imports = [];
if (!reused) {
  // Settings is in tabs since main's settings tabs: the books and the work
  // backup are under Data, the ḥadīth files under Library. A section of a tab
  // not shown is in the page but hidden, so each import opens its tab first.
  const openTab = async (tab, button) => {
    await page.goto(`${base}#/settings/${tab}`);
    await page.getByRole('button', { name: button, exact: true }).waitFor({ timeout: 30_000 });
  };
  await openTab('data', 'Import a book file');

  // Consulted works before the books read: a reading book marks names against
  // whatever biographical index exists when it is first opened.
  const headers = [];
  for (const path of data.books) headers.push(await readBookHeader(path));
  headers.sort((a, b) => (a.book.role === 'reading') - (b.book.role === 'reading'));

  for (const { path, book } of headers) {
    const before = Date.now();
    await fileInputAfter('Import a book file').setInputFiles(path);
    const status = await waitFor(`importing ${basename(path)}`, async () => {
      const row = (await withDb((db, all, count, write, id) => all('books', undefined, id), book.id))[0];
      if (row?.importStatus !== 'complete') return null;
      return sectionStatus('Library transfer', '^(Imported “|Imported "|Import failed|The book was imported, but|Import cancelled)');
    }, 30 * 60_000, 1500);
    imports.push({ file: basename(path), status, seconds: Math.round((Date.now() - before) / 1000) });
    say(`  book    ${book.shamelaId}  ${status}  (${imports.at(-1).seconds} s)`);
  }

  if (hadithFiles.length > 0) await openTab('library', 'Import ḥadīth file');
  for (const path of hadithFiles) {
    const before = Date.now();
    // By id, not by count: a later --hadith-dir's file replaces the import of
    // its collection, so the count stays the same (sunnah-dump plan step 7).
    const ids = async () => (await rowsOf('qulResources')).filter((row) => row.kind === 'hadith-json').map((row) => row.id);
    const have = new Set(await ids());
    await fileInputAfter('Import ḥadīth file').setInputFiles(path);
    const confirm = page.getByRole('button', { name: 'Import this', exact: true });
    const outcome = await waitFor(`reading ${basename(path)}`, async () =>
      (await confirm.isVisible()) ? 'ready' : await sectionStatus('Ḥadīth English', '^Not imported'), 5 * 60_000);
    if (outcome !== 'ready') {
      imports.push({ file: basename(path), status: outcome });
      say(`  hadith  ${basename(path)}  ${outcome}`);
      continue;
    }
    await confirm.click();
    const status = await waitFor(`importing ${basename(path)}`, async () => {
      const added = (await ids()).some((id) => !have.has(id));
      const text = await sectionStatus('Ḥadīth English', '^(Imported |Not imported)');
      return text && (added || /^Not imported/.test(text)) ? text : null;
    }, 30 * 60_000, 1000);
    imports.push({ file: basename(path), status, seconds: Math.round((Date.now() - before) / 1000) });
    say(`  hadith  ${basename(path)}  ${status.replace(' It resolves offline from now on.', '')}  (${imports.at(-1).seconds} s)`);
  }

  if (data.backup) {
    await openTab('data', 'Restore from a work backup');
    await fileInputAfter('Restore from a work backup').setInputFiles(data.backup);
    const status = await waitFor('restoring the work backup', () =>
      sectionStatus('Work backup', '^(Restored |Restore failed|That file is not a work backup)'), 5 * 60_000);
    imports.push({ file: basename(data.backup), status });
    say(`  backup  ${status}`);
  }
  if (REUSE) writeFileSync(signaturePath, signature);
}

// ------------------------------------------------------- the book report

// The name index of a biographical work is built when a reader first opens
// (biography/service.ts, ensureBiographyIndexes), so one is opened before the
// counts are read; otherwise every such work reports no names.
{
  // Without a biographical work (a comparison's `books`) there is no index to
  // wait for, and the wait would run to its limit.
  const books = await rowsOf('books');
  const reading = books.find((book) => book.role === 'reading');
  if (reading && books.some((book) => roleFit(book).kind === 'a biographical work')) {
    await page.goto(`${base}#/read/${encodeURIComponent(reading.id)}`);
    await page.locator('[data-block-id]').first().waitFor({ state: 'attached', timeout: 120_000 });
    await waitFor('the name index', async () =>
      (await withDb((db, all, count) => count('biographyEntries'))) > 0 || null, 60_000).catch(() => null);
  }
}

const bookRows = await rowsOf('books');
const bookReport = [];
for (const book of bookRows.sort((a, b) => a.shamelaId - b.shamelaId)) {
  const fit = roleFit(book);
  const counts = await withDb(async (db, all, count, write, id) => ({
    blocks: await count('blocks', 'byBook', id),
    roots: await count('dictionaryEntries', 'byBook', id),
    names: await count('biographyEntries', 'byBook', id),
    entities: await count('entities', 'byBook', id),
  }), book.id);
  bookReport.push({
    shamelaId: book.shamelaId, title: book.title, category: book.category, role: book.role,
    kind: fit.kind, fits: fit.fits, wantedRole: fit.wanted, pages: book.fetchedPages,
    hadithCollection: book.hadithCollection, ...counts,
  });
}
const collections = (await rowsOf('qulResources')).filter((row) => row.kind === 'hadith-json')
  .map((row) => ({ collection: row.collection, name: row.name, entries: row.entryCount }));
say('\nBooks');
for (const row of bookReport) {
  const extra = row.role === 'dictionary' ? `, ${row.roots} roots` : row.names ? `, ${row.names} names` : '';
  say(`  ${row.fits ? ' ' : '!'} ${String(row.shamelaId).padEnd(6)} ${row.role.padEnd(10)} ${row.kind}: ${row.title} (${row.pages} pages${extra})`);
  if (!row.fits) say(`      ROLE DOES NOT FIT: ${row.kind} imported as '${row.role}'; its lookups read role ${row.wantedRole.map((r) => `'${r}'`).join(' or ')}.`);
}
say(`Ḥadīth collections imported: ${collections.map((c) => `${c.collection} (${c.entries})`).join(', ') || 'none'}`);
writeJson(`books${shardTag}.json`, { imports, books: bookReport, hadithCollections: collections });

// ------------------------------------------------------ finding the range

const bookFiles = new Map(); // shamelaId -> parsed file, read when a case first needs it
async function bookFor(shamelaId) {
  if (!bookFiles.has(shamelaId)) {
    const path = data.books.find((candidate) => basename(candidate).startsWith(`${shamelaId} `));
    if (!path) throw new Error(`no export file for book ${shamelaId} in local-data/`);
    bookFiles.set(shamelaId, await readBookFile(path));
  }
  return bookFiles.get(shamelaId);
}

function pageIndexOf(file, page) {
  if (page === undefined || page === null) return null;
  if (typeof page === 'number') return page;
  const hit = [...file.pages.values()].find((meta) => meta.volume === (page.volume ?? meta.volume) && meta.printPage === page.page);
  if (!hit) throw new Error(`no page with volume ${page.volume} and printed page ${page.page}`);
  return hit.pageIndex;
}

/** Offsets of `phrase` in display text, harakāt and letter variants tolerated. */
const locate = (text, phrase) => arabic.findInDisplayText(text, arabic.normalize(phrase));

/** The first block from `from` on that holds `phrase`, with its offsets. */
function findPhrase(blocks, phrase, from = 0, nth = 1) {
  let seen = 0;
  for (let index = from; index < blocks.length; index++) {
    const hit = locate(blocks[index].text, phrase);
    if (hit && ++seen === nth) return { index, start: hit[0], end: hit[1] };
  }
  return null;
}

function findCard(reference) {
  if (!backup) throw new Error('the case names a card but there is no work backup');
  const wanted = arabic.normalize(reference);
  const hits = backup.cards.filter((card) => card.id === reference || arabic.normalize(card.sourceText ?? '').startsWith(wanted));
  if (hits.length === 0) throw new Error(`no card in the work backup starts with «${reference}»`);
  if (hits.length > 1) throw new Error(`${hits.length} cards in the work backup start with «${reference}»; use more words, or the card's id`);
  return hits[0];
}

/** Where a case acts: the block range to select, and the old card if it names one. */
async function rangeFor(entry) {
  const file = await bookFor(entry.book);
  if (entry.card) {
    const card = findCard(entry.card);
    return {
      file, card, text: card.sourceText,
      startBlockId: card.startBlockId, startOffset: card.startOffset, endBlockId: card.endBlockId, endOffset: card.endOffset,
    };
  }
  if (entry.range) {
    const { startBlockId, startOffset, endBlockId, endOffset } = entry.range;
    if (![startOffset, endOffset].every((offset) => Number.isInteger(offset) && offset >= 0)) {
      throw new Error('a range needs startOffset and endOffset, whole numbers of characters into their blocks');
    }
    const first = file.blocks.findIndex((block) => block.id === startBlockId);
    const last = file.blocks.findIndex((block) => block.id === endBlockId);
    if (first < 0 || last < first) throw new Error(`the range ${startBlockId} … ${endBlockId} is not in the export of book ${entry.book}`);
    const text = first === last
      ? file.blocks[first].text.slice(startOffset, endOffset)
      : [file.blocks[first].text.slice(startOffset), ...file.blocks.slice(first + 1, last).map((b) => b.text), file.blocks[last].text.slice(0, endOffset)].join('\n');
    if (text.trim() === '') throw new Error(`the range ${startBlockId}@${startOffset} … ${endBlockId}@${endOffset} holds no text`);
    return { file, text, startBlockId, startOffset, endBlockId, endOffset };
  }
  const pageIndex = pageIndexOf(file, entry.page);
  const blocks = pageIndex === null ? file.blocks : file.blocks.filter((block) => block.pageIndex === pageIndex);
  if (blocks.length === 0) throw new Error(`page ${JSON.stringify(entry.page)} of book ${entry.book} has no blocks`);

  if (entry.kind === 'hadith') {
    const block = blocks.find((candidate) => candidate.hadithNumber !== null && arabic.parseArabicNumber(String(candidate.hadithNumber)) === Number(entry.number));
    if (!block) throw new Error(`no block numbered ${entry.number}${pageIndex === null ? '' : ` on page ${pageIndex}`}`);
    return { file, block, text: block.text, startBlockId: block.id, startOffset: 0, endBlockId: block.id, endOffset: block.text.length };
  }

  const wanted = entry.selection ?? entry.word ?? entry.name;
  if (!wanted) throw new Error('the case names no card, range, selection, word, name or number');
  const [head, tail] = wanted.split(/\s*…\s*/);
  const first = findPhrase(blocks, head, 0, entry.occurrence ?? 1);
  if (!first) throw new Error(`«${head}» was not found${pageIndex === null ? ' in the book' : ` on page ${pageIndex}`}`);
  let last = first;
  if (tail !== undefined) {
    // The closing words, at or after the opening ones.
    const sameBlock = locate(blocks[first.index].text.slice(first.start), tail);
    last = sameBlock
      ? { index: first.index, start: first.start + sameBlock[0], end: first.start + sameBlock[1] }
      : findPhrase(blocks, tail, first.index + 1);
    if (!last) throw new Error(`«${tail}» was not found after «${head}»`);
  }
  const startBlock = blocks[first.index];
  const endBlock = blocks[last.index];
  const text = startBlock === endBlock
    ? startBlock.text.slice(first.start, last.end)
    : [startBlock.text.slice(first.start), ...blocks.slice(first.index + 1, last.index).map((b) => b.text), endBlock.text.slice(0, last.end)].join('\n');
  return { file, text, startBlockId: startBlock.id, startOffset: first.start, endBlockId: endBlock.id, endOffset: last.end };
}

// ------------------------------------------------------ driving the reader

async function openAt(file, blockId) {
  const block = file.blocks.find((candidate) => candidate.id === blockId);
  if (!block) throw new Error(`block ${blockId} is not in the export of book ${file.book.shamelaId}; the card was made on a different import`);
  // The reader restores this row once on mount (useReadingPosition), which is
  // the app's own way to arrive at a block far into a virtualized book.
  await withDb((db, all, count, write, row) => write('positions', (store) => store.put(row)),
    { bookId: file.book.id, blockOrder: block.order, updatedAt: Date.now() });
  await page.goto(`${base}#/read/${encodeURIComponent(file.book.id)}`);
  await page.reload();
  const target = page.locator(`[data-block-id="${blockId}"]`);
  await target.waitFor({ state: 'attached', timeout: 120_000 });
  // The reader is still arriving: it restores the position, measures rows and
  // corrects the scroll several times (BlockList's settleOn), and each
  // correction can remount the rows a selection was made in. So the page is
  // left alone until it has stopped moving, the block is centred only if it is
  // off screen, and it is left to stop again.
  await stillPage();
  const onScreen = await target.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return rect.top >= 80 && rect.top <= window.innerHeight - 120;
  }).catch(() => false);
  if (!onScreen) {
    await page.locator(`[data-block-id="${blockId}"]`).evaluate((node) => node.scrollIntoView({ block: 'center' }));
    await stillPage();
  }
  return target;
}

/** Wait until the page has not scrolled or changed height for a second. */
async function stillPage(timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  let last = '';
  let same = 0;
  while (Date.now() < deadline) {
    const now = await page.evaluate(() => `${Math.round(window.scrollY)}/${document.documentElement.scrollHeight}`);
    same = now === last ? same + 1 : 0;
    if (same >= 4) return;
    last = now;
    await sleep(250);
  }
}

async function select(range) {
  // The marked names and verses arrive after the text does and re-render the
  // block, which drops a selection made before them; so the selection is made
  // again if the rail has not come up.
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await selectOnce(range);
      return;
    } catch {
      await sleep(1500);
    }
  }
  // The range is set and the rail still is not up: the reader's own reading of
  // the selection (Selection.toString, as selection.ts takes it) came back
  // empty. Say what it saw, since that is the finding.
  const seen = await page.evaluate(() => window.getSelection()?.toString() ?? '');
  throw new Error(
    `the rail did not come up: the selection covers ${[...range.text].length} characters of the book, ` +
      `and the reader read ${seen.trim() === '' ? 'nothing' : `only «${seen.trim().slice(0, 60)}»`} from it`,
  );
}

async function selectOnce(range) {
  await page.evaluate(({ from, fromOffset, to, toOffset }) => {
    const position = (id, offset) => {
      const element = document.querySelector(`[data-block-id="${id}"]`);
      if (!element) throw new Error(`block ${id} is not mounted`);
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      let seen = 0;
      while (walker.nextNode()) {
        const length = walker.currentNode.textContent.length;
        if (seen + length >= offset) return [walker.currentNode, offset - seen];
        seen += length;
      }
      throw new Error(`offset ${offset} is past the end of ${id}`);
    };
    const [startNode, startOffset] = position(from, fromOffset);
    const [endNode, endOffset] = position(to, toOffset);
    window.getSelection().setBaseAndExtent(startNode, startOffset, endNode, endOffset);
  }, { from: range.startBlockId, fromOffset: range.startOffset, to: range.endBlockId, toOffset: range.endOffset });
  await page.waitForFunction(() =>
    document.querySelector('[role="toolbar"][aria-label="Actions for the selected text"]')?.style.visibility === 'visible', null, { timeout: 5_000 });
}

/**
 * A range that ends in another block needs that block mounted too. The list is
 * virtualized, so a long card's last block may not be; scrolling to it and
 * back keeps both within the overscan for the ranges cards really have.
 */
async function mountRange(range) {
  if (range.startBlockId === range.endBlockId) return;
  const end = page.locator(`[data-block-id="${range.endBlockId}"]`);
  if ((await end.count()) === 0) {
    await page.mouse.wheel(0, 1200);
    await end.waitFor({ state: 'attached', timeout: 20_000 });
  }
}

const railButton = (start) =>
  page.getByRole('toolbar', { name: 'Actions for the selected text' }).getByRole('button', { name: new RegExp(`^${start}`) });

/** The open sheet's text, once it has stopped changing and shows no spinner. */
async function settledSheet(timeoutMs = 60_000) {
  const dialog = page.locator('[role="dialog"]').last();
  await dialog.waitFor({ timeout: 20_000 });
  let last = '';
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    await sleep(700);
    const text = (await dialog.innerText()).trim();
    const waiting = /Looking it up…|Looking up…|Searching the imported works…|Reading the entry…|Finding it by its text/.test(text);
    if (!waiting && text === last) return text;
    if (Date.now() > deadline) return `${text}\n(the sheet had not settled after ${timeoutMs / 1000} s)`;
    last = text;
  }
}

const sameAnchor = (a, b) =>
  a.startBlockId === b.startBlockId && a.startOffset === b.startOffset && a.endBlockId === b.endBlockId && a.endOffset === b.endOffset;

/** The bars above the text: the translator's notice ("No … API key is set") among them. */
const noticeText = () => page.evaluate(() => {
  const header = document.querySelector('header');
  const out = [];
  for (const child of header?.parentElement?.children ?? []) {
    if (child === header || child.querySelector('[data-block-id]') || child.matches('[role="toolbar"], [role="dialog"]')) continue;
    const text = child.innerText?.trim();
    if (text) out.push(text);
  }
  return out.join(' | ');
});

// ------------------------------------------------- pinning the profile

const originalProfiles = await rowsOf('profiles');
const originalSettings = (await rowsOf('settings')).find((row) => row.key === 'app') ?? null;
// A kept profile must not carry one run's pinned provider and model into the
// next run's "the profile as it is".
restorePinned = () => withDb(async (db, all, count, write, { profiles, settings }) => {
  await write('profiles', (store) => { for (const row of profiles) store.put(row); });
  if (settings) await write('settings', (store) => store.put(settings));
}, { profiles: originalProfiles, settings: originalSettings });

/** Pin the case's profile, provider and model in the test browser's database. */
async function pinProfile(entry, oldCard) {
  const wantedId = entry.profile ?? oldCard?.profileId ?? originalSettings?.activeProfileId;
  const profile = originalProfiles.find((row) => row.id === wantedId || row.name === wantedId) ?? originalProfiles[0];
  const providerId = entry.provider ?? profile.providerId;
  const model = entry.model
    ?? (providerId === profile.providerId ? profile.model
      : providerId === 'gemini' ? models.GEMINI_DEFAULT_MODEL : models.ANTHROPIC_DEFAULT_MODEL);
  await withDb(async (db, all, count, write, { profiles, pinned, settings }) => {
    await write('profiles', (store) => { for (const row of profiles) store.put(row.id === pinned.id ? pinned : row); });
    await write('settings', (store) => store.put({ ...settings, key: 'app', activeProfileId: pinned.id, providerId: pinned.providerId }));
  }, { profiles: originalProfiles, pinned: { ...profile, providerId, model }, settings: { ...(originalSettings ?? {}), ...(rules.onlyModel ? { crossProviderFallback: false } : {}) } });
  return { profileId: profile.id, profileName: profile.name, providerId, model: models.successorModel(model) };
}

// ------------------------------------------------------------- judging

const fold = (text) => arabic.letterFold(arabic.normalize(text ?? ''));
const lower = (text) => (text ?? '').toLowerCase();
const words = (text) => (text ?? '').trim().split(/\s+/).filter(Boolean).length;

/**
 * Check a result against the case's `expected`. Every key is optional:
 *
 *   status            the card's status (default 'complete' when a card is made)
 *   english           strings that must each appear in the card's English, or
 *                     the sheet's text (case-insensitive)
 *   notEnglish        strings that must not
 *   text              strings that must each appear in the sheet as shown
 *   root              (dictionary, meaning) the root the entry must be under
 *   entry / person    (dictionary / biography) text the entry shown must hold
 *   collection        (hadith) the collection's name as the sheet gives it
 *   cites             (explain) titles of the reference works it must cite
 *   wholeSelection    the text the reader took from the selection is all of
 *                     the range selected: the card's Arabic, or for a lookup
 *                     the selection the sheet names, lacks none of its letters
 *   minCoverage       the least share of the selection that must come back
 *   everyHadith       holds for every ḥadīth segment of the card:
 *       withinSelection  its Arabic is words of the selection, not more
 *       hasEnglish       it carries English
 *       source           where that English came from ('hadith-json', …)
 *       citedHasEnglish  a segment whose reference the app can read as one of
 *                        the nine books and a number carries English, unless
 *                        it is part of a ḥadīth (`partOf`), which carries
 *                        none on purpose (FOUND_ISSUES 115)
 *       partNotWhole     a quotation of part of a ḥadīth does not carry the
 *                        whole ḥadīth's English: no segment has the note
 *                        «Quoted in part; this is the whole ḥadīth.» (what
 *                        marked one that did, until FOUND_ISSUES 115), and
 *                        none marked `partOf` has any English
 *   segment           an object, or a list of them; each must match at least
 *                     one segment: { type, source, reference, english, note,
 *                     maxEnglishWords } (strings are "includes")
 */
function judge(expected, result) {
  const failures = [];
  const need = (ok, message) => { if (!ok) failures.push(message); };
  const card = result.card ?? null;
  const shown = result.sheet ?? '';
  const english = card ? card.segments.map((segment) => segment.english).join('\n') : (result.explanation?.explanation ?? shown);

  if (card) need(card.status === (expected.status ?? 'complete'), `the card is '${card.status}'${card.error ? `: ${card.error}` : ''}, expected '${expected.status ?? 'complete'}'`);
  for (const text of [expected.english ?? []].flat()) need(lower(english).includes(lower(text)), `the English does not contain “${text}”`);
  for (const text of [expected.notEnglish ?? []].flat()) need(!lower(english).includes(lower(text)), `the English contains “${text}”`);
  for (const text of [expected.text ?? [], expected.entry ?? [], expected.person ?? [], expected.collection ?? []].flat()) {
    need(fold(shown).includes(fold(text)) || lower(shown).includes(lower(text)), `the sheet does not show “${text}”`);
  }
  if (expected.root) {
    const root = fold(expected.root).replace(/\s+/g, '');
    need(fold(shown).replace(/\s+/g, '').includes(root) || fold(result.gloss?.root ?? '').replace(/\s+/g, '') === root,
      `the root shown is not ${expected.root}`);
  }
  if (expected.cites) {
    const cited = (result.explanation?.quotes ?? result.explanation?.localSources ?? []).map((source) => fold(source.ref?.bookTitle ?? source.bookTitle));
    for (const title of [expected.cites].flat()) need(cited.some((name) => name.includes(fold(title))), `it does not cite ${title}`);
  }
  if (expected.wholeSelection && result.selectedText !== undefined) {
    const wanted = fold(result.selectedText).replace(/\s+/g, '');
    const taken = fold(card ? card.sourceText : shown).replace(/\s+/g, '');
    const complete = card ? taken.length >= wanted.length : taken.includes(wanted);
    need(complete, card
      ? `the card holds ${taken.length} letters of a selection of ${wanted.length}: marked text in the selection was left out`
      : 'the sheet does not name the whole selection: part of it never reached the lookup');
  }
  if (expected.minCoverage !== undefined && card) need((card.coverage ?? 0) >= expected.minCoverage, `coverage is ${card.coverage}, below ${expected.minCoverage}`);

  if (expected.everyHadith && card) {
    const rule = expected.everyHadith;
    const selection = fold(card.sourceText).replace(/\s+/g, '');
    card.segments.forEach((segment, index) => {
      if (segment.type !== 'hadith') return;
      const where = `ḥadīth segment ${index + 1}`;
      if (rule.withinSelection) need(selection.includes(fold(segment.arabic).replace(/\s+/g, '')), `${where}: its Arabic is not words of the selection (${words(segment.arabic)} words shown)`);
      if (rule.hasEnglish) need((segment.english ?? '').trim() !== '', `${where}: no English (${segment.note ?? 'no note'})`);
      if (rule.source) need(segment.source === rule.source, `${where}: source is ${segment.source ?? 'none'}, expected ${rule.source}`);
      if (rule.citedHasEnglish && !segment.partOf && segment.reference && sunnah.parseHadithReferences(segment.reference).length > 0) {
        need((segment.english ?? '').trim() !== '', `${where}: cites ${segment.reference.slice(0, 60)} and shows no English (${(segment.note ?? 'no note').slice(-150)})`);
      }
      if (rule.partNotWhole) {
        need(!(segment.note ?? '').includes('this is the whole ḥadīth') && !(segment.partOf && (segment.english ?? '').trim() !== ''),
          `${where}: ${words(segment.arabic)} quoted word(s) carry the whole ḥadīth's English (${words(segment.english)} words)`);
      }
    });
  }
  for (const wanted of [expected.segment ?? []].flat()) {
    const match = (card?.segments ?? []).some((segment) =>
      (!wanted.type || segment.type === wanted.type) &&
      (!wanted.source || segment.source === wanted.source) &&
      (!wanted.reference || lower(segment.reference).includes(lower(wanted.reference))) &&
      (!wanted.english || lower(segment.english).includes(lower(wanted.english))) &&
      (!wanted.note || lower(segment.note).includes(lower(wanted.note))) &&
      (!wanted.partOf || lower(segment.partOf).includes(lower(wanted.partOf))) &&
      (wanted.wholeHadith === undefined || (segment.wholeHadith !== undefined) === wanted.wholeHadith) &&
      (wanted.arabic === undefined || fold(segment.arabic).includes(fold(wanted.arabic))) &&
      (wanted.maxEnglishWords === undefined || words(segment.english) <= wanted.maxEnglishWords));
    need(match, `no segment matches ${JSON.stringify(wanted)}`);
  }
  return failures;
}

/** The old card beside the new one, in the terms a reader would compare them. */
function compareCards(old, fresh) {
  const outline = (card) => ({
    provider: `${card.providerId}/${card.model}`,
    status: card.status,
    segments: card.segments.length,
    types: card.segments.map((segment) => segment.type[0]).join(''),
    coverage: card.coverage ?? null,
    englishWords: words(card.segments.map((segment) => segment.english).join(' ')),
    hadith: card.segments.filter((segment) => segment.type === 'hadith').map((segment) => ({
      arabicWords: words(segment.arabic), englishWords: words(segment.english),
      source: segment.source ?? null, reference: segment.reference ?? null, note: segment.note ?? null,
    })),
    quran: card.segments.filter((segment) => segment.type === 'quran').map((segment) => segment.reference ?? null),
    costUsd: card.costUsd ?? null,
  });
  return {
    // The app keeps a raw response only on a card whose reply failed to parse.
    oldRawResponse: old.rawResponse ? 'stored on the card' : 'none stored: the app keeps the raw reply only when it failed to parse',
    old: outline(old),
    new: outline(fresh),
  };
}

// ---------------------------------------------------- usage and its cost

function usageOf(exchange) {
  const body = exchange.response ?? '';
  const events = [];
  for (const line of body.split('\n')) {
    if (!line.startsWith('data:')) continue;
    try { events.push(JSON.parse(line.slice(5))); } catch { /* a keep-alive or a cut line */ }
  }
  if (events.length === 0) { try { events.push(JSON.parse(body)); } catch { /* not JSON */ } }
  if (exchange.provider === 'anthropic') {
    let model = null;
    const usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
    for (const event of events) {
      const message = event.message ?? (event.type === 'message' ? event : null);
      if (message) {
        model = message.model ?? model;
        usage.inputTokens = message.usage?.input_tokens ?? usage.inputTokens;
        usage.cacheReadTokens = message.usage?.cache_read_input_tokens ?? usage.cacheReadTokens;
        usage.cacheWriteTokens = message.usage?.cache_creation_input_tokens ?? usage.cacheWriteTokens;
        usage.outputTokens = message.usage?.output_tokens ?? usage.outputTokens;
      }
      // message_delta's counts are the request's final ones, and win where it
      // has them. On a reply that used the server's web search its input count
      // is far larger than message_start's, because the search results the
      // model read are input too (FOUND_ISSUES 131: 8,283 at the start and
      // 49,572 to 101,261 at the end in the explain-again runs). The app's card
      // prices the same final counts (the SDK's finalMessage, addUsage).
      if (event.type === 'message_delta') {
        usage.inputTokens = event.usage?.input_tokens ?? usage.inputTokens;
        usage.cacheReadTokens = event.usage?.cache_read_input_tokens ?? usage.cacheReadTokens;
        usage.cacheWriteTokens = event.usage?.cache_creation_input_tokens ?? usage.cacheWriteTokens;
        usage.outputTokens = event.usage?.output_tokens ?? usage.outputTokens;
      }
    }
    // A reply may name a dated version of the model asked for, which the price
    // table does not list; it is then priced as the model asked for.
    const asked = /"model":\s*"([^"]+)"/.exec(exchange.request ?? '')?.[1];
    return { model, usage, costUsd: (model ? models.costOf(model, usage) : null) ?? (model && asked ? models.costOf(asked, usage) : null) };
  }
  const last = events.filter((event) => event.usageMetadata).at(-1);
  const meta = last?.usageMetadata ?? {};
  return {
    model: last?.modelVersion ?? /models\/([^:]+)/.exec(exchange.path)?.[1] ?? null,
    usage: {
      inputTokens: meta.promptTokenCount ?? 0,
      outputTokens: (meta.candidatesTokenCount ?? 0) + (meta.thoughtsTokenCount ?? 0),
      cacheReadTokens: meta.cachedContentTokenCount ?? 0,
      cacheWriteTokens: 0,
    },
    // translation/models.ts prices no Gemini model: the app's Gemini path is
    // the free tier, counted in requests.
    costUsd: null,
  };
}

// ------------------------------------------------- enriching again, free

/**
 * An `enrich` case's card given inline (`range` and `segments`): for a card
 * newer than the work backup. Its segments are the case's, as the model
 * returned them on the owner's card.
 */
function inlineCard(entry) {
  if (!entry.range || !Array.isArray(entry.segments)) throw new Error('an enrich case names a card, or gives its range and segments');
  return {
    id: `case-${entry.id}`,
    bookId: `shamela-${entry.book}`,
    ...entry.range,
    sourceText: entry.sourceText ?? '',
    status: 'complete',
    providerId: entry.provider ?? 'unknown',
    model: entry.model ?? 'unknown',
    segments: entry.segments.map((segment) => ({ type: 'hadith', english: '', ...segment })),
  };
}

/**
 * A stored card's ḥadīth segments through retrieval/enrich.ts once more, in
 * the page, with the app's own storage and HTTP client, and the sunnah.com
 * key where keys.json has one (read in the page from the localStorage entry
 * the harness wrote, as the reader reads it; requests go through the dev
 * server's /sunnah proxy to api.sunnah.com and nowhere else). The app's
 * modules are imported from the dev server by the paths the app itself loads
 * them from.
 */
async function enrichAgain(card, excerpt = null) {
  return page.evaluate(async ({ card, excerpt }) => {
    const [enrich, { IdbStorageAdapter }, { WebHttpClient }, { hadithScopeFor }, steps, { secrets: keyStore }] = await Promise.all([
      import('/src/retrieval/enrich.ts'),
      import('/src/platform/storage/IdbStorageAdapter.ts'),
      import('/src/platform/http/WebHttpClient.ts'),
      import('/src/ui/reader/hadithScope.ts'),
      import('/src/ui/reader/translationSteps.ts'),
      import('/src/services/secrets.ts'),
    ]);
    const storage = new IdbStorageAdapter();
    await storage.init();
    const book = await storage.getBook(card.bookId);
    const settings = await storage.getSettings();
    // What the app added to the model's note, taken off again: its fixed
    // sentences, and the three it composes. HADITH_QUOTED_IN_PART is no
    // longer given to a card (FOUND_ISSUES 115), but the cards made before
    // that carry it. HADITH_IMPORT_ONLY said «the imported hadith-json file»
    // until the sunnah-dump import; cards made before carry that wording.
    const fixed = [
      enrich.HADITH_UNAVAILABLE, enrich.HADITH_NEEDS_KEY, enrich.HADITH_IMPORT_ONLY, enrich.HADITH_BY_TEXT,
      enrich.HADITH_QUOTED_IN_PART, enrich.HADITH_KEY_WOULD_HELP,
      enrich.HADITH_IMPORT_ONLY.replace('the imported file', 'the imported hadith-json file'),
    ];
    const bare = (note) => {
      let out = note ?? '';
      for (const sentence of fixed) out = out.split(sentence).join('');
      out = out.replace(/This text matches more than one ḥadīth[^.]*\. A model-generated translation is deliberately not substituted\./g, '');
      out = out.replace(/The model cited [^.]*\./g, '');
      out = out.replace(/Part of [^.]*\. The English of the whole ḥadīth is not shown under part of it\./g, '');
      return out.trim() || undefined;
    };
    const asReturned = card.segments
      .map((segment, index) => ({ segment, index }))
      .filter(({ segment }) => segment.type === 'hadith')
      .map(({ segment, index }) => ({ index, segment: { type: 'hadith', arabic: segment.arabic, english: '', reference: segment.reference, note: bare(segment.note) } }));
    // (`partOf` is the app's too, and is left off with the English: the
    // segment is rebuilt from the four fields above.)
    const hadithScope = book ? hadithScopeFor(book) : null;
    // The passage's numbered ḥadīth, as the reader hands them over (FOUND_ISSUES 136).
    // None for a passage translated on its own, as the reader gives none.
    // With the scope's import numbering, as the reader passes it (sunnah-dump plan step 5).
    const { hadithResourceFor } = await import('/src/retrieval/hadithJson.ts');
    const numbering = hadithScope ? hadithResourceFor(await storage.listQulResources(), hadithScope)?.numbering : undefined;
    const knownHadith = steps.hadithInPassage && !card.standalone
      ? steps.hadithInPassage(await storage.listBlocks(card.bookId), card, hadithScope, numbering)
      : [];
    const enriched = await enrich.enrichSegments(asReturned.map((item) => item.segment), {
      http: new WebHttpClient(),
      storage,
      quran: { translationId: settings?.quranTranslationId, translationName: settings?.quranTranslationName },
      sunnahApiKey: keyStore.getSunnahKey(),
      hadithScope,
      knownHadith,
    });
    // An `excerpt` case (FOUND_ISSUES 138): each confident part's verified
    // excerpt asked for, as the reader asks right after enrichment, of the
    // provider the case names (Haiku 5.5, or a Gemini model), with the key
    // the harness wrote into the test browser. In this same evaluate: the
    // parts know their entries only while enrichment's answer is in hand.
    let done = enriched;
    let asked = null;
    if (excerpt) {
      const [{ withHadithExcerpts }, { secrets }, models] = await Promise.all([
        import('/src/translation/hadithExcerpt.ts'),
        import('/src/services/secrets.ts'),
        import('/src/translation/models.ts'),
      ]);
      const provider = excerpt.provider === 'gemini'
        ? { providerId: 'gemini', model: excerpt.model ?? models.GEMINI_DEFAULT_MODEL, apiKey: secrets.getProviderKey('gemini') }
        : { providerId: 'anthropic', model: models.ANTHROPIC_EXCERPT_MODEL, apiKey: secrets.getProviderKey('anthropic') };
      const result = await withHadithExcerpts(enriched, provider);
      done = result.segments;
      asked = { provider: provider.providerId, model: provider.model, outcomes: result.outcomes };
    }
    const segments = card.segments.slice();
    asReturned.forEach((item, position) => { segments[item.index] = done[position]; });
    return excerpt ? { card: { ...card, segments }, asked } : { ...card, segments };
  }, { card, excerpt });
}

// -------------------------------------------------------------- one case

/**
 * What the running case sent, kept where the loop can read it when the case
 * throws: the case's own result object is lost with the exception, and a 429
 * or a request refused at the cap must stop the run all the same.
 */
let sentByCase = null;

async function runCase(entry) {
  const result = { id: entry.id, kind: entry.kind, why: entry.why ?? null };
  const isPaid = PAID_KINDS.has(entry.kind);
  if (isPaid && NO_PAID) return { ...result, outcome: 'skipped', reason: '--no-paid' };
  if (isPaid && paid.sent >= PAID_CAP) return { ...result, outcome: 'skipped', reason: `the run's cap of ${PAID_CAP} provider requests was reached` };

  if (entry.kind === 'excerpt') return runExcerpt(entry, result);

  if (entry.kind === 'enrich') {
    const old = entry.card ? findCard(entry.card) : inlineCard(entry);
    const before = Date.now();
    result.card = await enrichAgain(old);
    result.seconds = Math.round((Date.now() - before) / 100) / 10;
    result.comparison = compareCards(old, result.card);
    const failures = judge(entry.expected ?? {}, result);
    return { ...result, outcome: failures.length ? 'fail' : 'pass', failures };
  }

  if (entry.kind === 'tap') return runTaps(entry, result);

  const range = await rangeFor(entry);
  result.selectedText = range.text;
  result.selection = { words: words(range.text), startBlockId: range.startBlockId, endBlockId: range.endBlockId, opening: range.text.slice(0, 60) };

  let pinned = null;
  if (entry.kind === 'translate') pinned = await pinProfile(entry, range.card);
  const needs = entry.kind === 'translate' ? pinned.providerId : entry.kind === 'meaning' || entry.kind === 'explain' ? 'anthropic' : null;
  if (needs && needs !== 'offline' && !keys.values[needs]) {
    return { ...result, outcome: 'skipped', reason: `no ${needs} key in local-data/keys.json` };
  }
  if (pinned) result.profile = pinned;
  running = { id: entry.id, card: range.card ?? null, behaviour: cannedPlan[allCases.indexOf(entry) % cannedPlan.length], sent: 0 };

  capture = [];
  allowPaid = isPaid;
  const refusedBefore = paid.refusedAtCap;
  const before = Date.now();
  try {
    const target = await openAt(range.file, range.startBlockId);

    if (entry.kind === 'hadith') {
      const entity = target.locator('[data-entity-id][aria-label^="Ḥadīth"]').first();
      await entity.waitFor({ state: 'attached', timeout: 180_000 });
      result.entity = await entity.getAttribute('aria-label');
      await entity.tap();
      result.sheet = await settledSheet(90_000);
    } else {
      await mountRange(range);
      await select(range);

      if (entry.kind === 'translate') {
        // The old card would answer from the cache; the test browser's copy
        // goes (the backup file is only ever read) so the provider is asked.
        const stale = (await rowsOf('cards')).filter((card) => sameAnchor(card, range));
        await withDb((db, all, count, write, ids) => write('cards', (store) => { for (const id of ids) store.delete(id); }), stale.map((card) => card.id));
        if (stale.length) { await page.reload(); await openAt(range.file, range.startBlockId); await mountRange(range); await select(range); }
        await railButton('Translate').click();
        const made = await waitFor('the new card', async () => {
          const card = (await rowsOf('cards')).find((row) => sameAnchor(row, range) && row.createdAt >= before - 2000);
          if (card) return { card };
          const notice = await noticeText();
          return /API key|could not|cannot|failed/i.test(notice) ? { notice } : null;
        }, 8 * 60_000, 1000);
        result.card = made.card ?? null;
        result.notice = made.notice ?? null;
        if (range.card && result.card) result.comparison = compareCards(range.card, result.card);
      } else if (entry.kind === 'explain') {
        // Since 2026-12-02: the rail's Sources makes a card, its Search runs
        // the free search, and the card's Explain is the one paid request.
        const had = new Set((await rowsOf('explanationCards')).map((row) => row.id));
        await railButton('Sources').click();
        const box = page.getByLabel(/Search for \(one phrase per line/);
        await box.waitFor({ timeout: 20_000 });
        await page.locator('[data-card-id]').filter({ has: box }).getByRole('button', { name: 'Search', exact: true }).click();
        const searched = await waitFor('the search', async () =>
          (await rowsOf('explanationCards')).find((row) => !had.has(row.id) && row.kind === 'sources' && row.status !== 'loading' && row.status !== 'draft') ?? null, 5 * 60_000, 1500);
        if (searched.quotes?.length > 0) {
          await page.locator(`[data-card-id="${searched.id}"]`).getByRole('button', { name: /^Explain/ }).click();
          result.explanation = await waitFor('the explanation', async () => {
            const row = (await rowsOf('explanationCards')).find((candidate) => candidate.id === searched.id);
            const latest = row?.explanations?.at(-1);
            return latest && latest.status !== 'loading' ? row : null;
          }, 10 * 60_000, 1500);
        } else {
          result.explanation = searched;
        }
      } else if (entry.kind === 'meaning') {
        await railButton('Meaning').click();
        result.sheet = await settledSheet(120_000);
        result.gloss = (await rowsOf('wordGlosses')).find((row) => row.createdAt >= before - 2000) ?? null;
      } else if (entry.kind === 'dictionary') {
        await railButton('Dictionary').click();
        result.sheet = await settledSheet();
      } else if (entry.kind === 'biography') {
        const button = railButton('Biography');
        if ((await button.count()) === 0) throw new Error('the rail offers no Biography for this selection (more than five words?)');
        await button.click();
        result.sheet = await settledSheet();
      } else {
        throw new Error(`unknown kind '${entry.kind}'`);
      }
    }
    await sleep(600);
  } finally {
    allowPaid = false;
    result.seconds = Math.round((Date.now() - before) / 100) / 10;
    await Promise.race([Promise.all(capture.map((exchange) => exchange.done)), sleep(15_000)]);
    const exchanges = capture.map(({ done, ...rest }) => ({ ...rest, ...usageOf(rest) }));
    capture = null;
    result.requests = exchanges.map(({ provider, model, status, ms, usage, costUsd }) => ({ provider, model, status, ms, usage, costUsd }));
    // A provider answered 429 somewhere in this case, whether or not the app's
    // own retry then got through: the run ends after it (see the loop).
    if (exchanges.some((exchange) => exchange.status === 429)) result.rateLimited = true;
    // The harness's own cap refused a request this case sent (its second, say:
    // the cap is tested only where a case starts). The app saw a dead network.
    if (paid.refusedAtCap > refusedBefore) result.refusedAtCap = paid.refusedAtCap - refusedBefore;
    sentByCase = { seconds: result.seconds, requests: result.requests, rateLimited: result.rateLimited, refusedAtCap: result.refusedAtCap };
    if (exchanges.length) writeJson(`${entry.id}.raw.json`, exchanges);
    await page.screenshot({ path: join(outDir, `${entry.id}.png`) }).catch(() => {});
    await page.keyboard.press('Escape').catch(() => {});
  }

  const failures = judge(entry.expected ?? {}, result);
  return { ...result, outcome: failures.length ? 'fail' : 'pass', failures };
}

/** A tap on a paragraph at a point of it that is on no verse, ḥadīth or name. */
async function tapParagraph(blockId) {
  const paragraph = page.locator(`[data-block-id="${blockId}"]`);
  // The page is virtualized: a paragraph past a long translation is not there
  // until it is scrolled near.
  for (let i = 0; i < 40 && (await paragraph.count()) === 0; i++) {
    await page.evaluate(() => window.scrollBy(0, 300));
    await sleep(200);
  }
  if ((await paragraph.count()) === 0) return false;
  await paragraph.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await stillPage();
  const point = await paragraph.evaluate((node) => {
    const box = node.getBoundingClientRect();
    for (let y = Math.max(box.top + 4, 90); y < Math.min(box.bottom - 2, window.innerHeight - 60); y += 6) {
      for (let x = box.left + 4; x < box.right - 2; x += 10) {
        const hit = document.elementFromPoint(x, y);
        if (hit === node || (node.contains(hit) && !hit.closest('[data-entity-id]'))) return { x, y };
      }
    }
    return null;
  });
  if (!point) return false;
  await page.touchscreen.tap(point.x, point.y);
  return true;
}

/** A `tap` case: Reading mode, one paragraph after another. */
async function runTaps(entry, result) {
  if (!keys.values.gemini) return { ...result, outcome: 'skipped', reason: 'no gemini key in local-data/keys.json' };
  const file = await bookFor(entry.book);
  const first = file.blocks.findIndex((block) => block.id === entry.from);
  if (first === -1) throw new Error(`no block ${entry.from}`);
  // A heading is not a paragraph a reader taps for its translation.
  const blocks = file.blocks.slice(first, first + 12).filter((block) => block.type !== 'chapter_title').slice(0, entry.count ?? 3);
  result.profile = await pinProfile(entry, null);
  running = { id: entry.id, card: null, behaviour: null, sent: 0 };
  await page.evaluate((key) => localStorage.setItem(key, 'reading'), `shamela-reader.reading-mode.${file.book.id}`);
  result.taps = [];
  capture = [];
  allowPaid = true;
  const refusedBefore = paid.refusedAtCap;
  const before = Date.now();
  const sentBefore = paid.sent;
  const failures = [];
  const { nothingToTranslate } = await server.ssrLoadModule('/src/ui/reader/translateAhead.ts');
  const rowsNow = async () => (await rowsOf('quickTranslations')).filter((row) => row.bookId === file.book.id);
  try {
    await openAt(file, blocks[0].id);
    for (const [index, block] of blocks.entries()) {
      const tap = { block: block.id, type: block.type, text: block.text };
      result.taps.push(tap);
      const at = Date.now();
      if (!(await tapParagraph(block.id))) { failures.push(`${block.id}: it was not reached, or no point of it is off its verses and ḥadīth`); continue; }
      const shown = page.locator(`[data-quick-translation="${block.id}"]`);
      try {
        await shown.waitFor({ timeout: 10_000 });
      } catch {
        tap.notice = await noticeText().catch(() => null);
        tap.nothing = nothingToTranslate(block);
        if (tap.nothing) continue; // A divider opens nothing, on purpose.
        failures.push(`${block.id}: the tap opened nothing`);
        continue;
      }
      await waitFor('the quick translation', async () => !/Translating…/.test(await shown.innerText()), 4 * 60_000, 200);
      tap.ms = Date.now() - at;
      tap.row = (await rowsNow()).filter((row) => row.startBlockId === block.id).sort((a, b) => b.createdAt - a.createdAt)[0] ?? null;
      if (tap.row?.status !== 'complete') failures.push(`${block.id}: '${tap.row?.status ?? 'no row'}' ${tap.row?.error ?? ''}`);
      await sleep(400);
      tap.shown = await shown.innerText();
      tap.box = await shown.evaluate((node) => ({ wide: node.scrollWidth > node.clientWidth + 1, pageWide: document.documentElement.scrollWidth > window.innerWidth + 1 }));
      await page.screenshot({ path: join(outDir, `${entry.id}-${index + 1}.png`) }).catch(() => {});
    }
    // The paragraphs translated ahead: let them land before the requests stop.
    let last = -1;
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline && (paid.sent !== last || capture.length < paid.sent - sentBefore)) { last = paid.sent; await sleep(3000); }
    await Promise.race([Promise.all(capture.map((exchange) => exchange.done)), sleep(60_000)]);
    await sleep(1500);
    const tapped = new Set(blocks.map((block) => block.id));
    result.ahead = (await rowsNow()).filter((row) => row.createdAt >= before - 2000 && !tapped.has(row.startBlockId));
  } finally {
    allowPaid = false;
    // A later case on this book selects text, which Reading mode does not allow.
    await page.evaluate((key) => localStorage.removeItem(key), `shamela-reader.reading-mode.${file.book.id}`).catch(() => {});
    result.seconds = Math.round((Date.now() - before) / 100) / 10;
    const exchanges = capture.map(({ done, ...rest }) => ({ ...rest, ...usageOf(rest) }));
    capture = null;
    result.requests = exchanges.map(({ provider, model, status, ms, usage, costUsd }) => ({ provider, model, status, ms, usage, costUsd }));
    if (exchanges.some((exchange) => exchange.status === 429)) result.rateLimited = true;
    if (paid.refusedAtCap > refusedBefore) result.refusedAtCap = paid.refusedAtCap - refusedBefore;
    sentByCase = { seconds: result.seconds, requests: result.requests, rateLimited: result.rateLimited, refusedAtCap: result.refusedAtCap };
    if (exchanges.length) writeJson(`${entry.id}.raw.json`, exchanges);
  }
  return { ...result, outcome: failures.length ? 'fail' : 'pass', failures };
}

/**
 * An `excerpt` case (FOUND_ISSUES 138): a card's ḥadīth segments enriched
 * again, as an `enrich` case does, and then each confident part's verified
 * excerpt asked of a provider (`excerptProvider`: 'anthropic', the default,
 * for Haiku 5.5, or 'gemini' with `excerptModel`), paid and capped like any
 * provider request. The result holds each part's excerpt or why none, and
 * the Arabic it stands under, for reading the choice against the quotation.
 */
async function runExcerpt(entry, result) {
  const which = entry.excerptProvider ?? 'anthropic';
  if (!keys.values[which]) return { ...result, outcome: 'skipped', reason: `no ${which} key in local-data/keys.json` };
  const old = entry.card ? findCard(entry.card) : inlineCard(entry);
  capture = [];
  allowPaid = true;
  const refusedBefore = paid.refusedAtCap;
  const before = Date.now();
  try {
    const answer = await enrichAgain(old, { provider: which, model: entry.excerptModel ?? null });
    result.card = answer.card;
    result.asked = answer.asked;
    result.excerpts = answer.card.segments.flatMap((segment, index) => (segment.type === 'hadith' && segment.partOf
      ? [{
          segment: index + 1,
          quoted: segment.arabic,
          partOf: segment.partOf,
          confident: Boolean(segment.wholeHadith),
          excerpt: segment.hadithExcerpt ?? null,
          sentences: segment.hadithExcerpt?.units ?? null,
        }]
      : []));
  } finally {
    allowPaid = false;
    result.seconds = Math.round((Date.now() - before) / 100) / 10;
    await Promise.race([Promise.all(capture.map((exchange) => exchange.done)), sleep(15_000)]);
    const exchanges = capture.map(({ done, ...rest }) => ({ ...rest, ...usageOf(rest) }));
    capture = null;
    result.requests = exchanges.map(({ provider, model, status, ms, usage, costUsd }) => ({ provider, model, status, ms, usage, costUsd }));
    if (exchanges.some((exchange) => exchange.status === 429)) result.rateLimited = true;
    if (paid.refusedAtCap > refusedBefore) result.refusedAtCap = paid.refusedAtCap - refusedBefore;
    sentByCase = { seconds: result.seconds, requests: result.requests, rateLimited: result.rateLimited, refusedAtCap: result.refusedAtCap };
    if (exchanges.length) writeJson(`${entry.id}.raw.json`, exchanges);
  }
  const failures = judge(entry.expected ?? {}, result);
  const shown = (result.excerpts ?? []).filter((part) => part.excerpt).length;
  if (entry.expected?.excerpts !== undefined && shown !== entry.expected.excerpts) failures.push(`${shown} excerpt(s) shown, expected ${entry.expected.excerpts}`);
  return { ...result, outcome: failures.length ? 'fail' : 'pass', failures };
}

// ----------------------------------------------------------------- the run

/**
 * Whether a result is the model's answer to its case.
 *
 * Not one that was skipped (the cap, a missing key), one cut short from
 * outside the model (`interrupted`, see `interruptionOf`), or one that did
 * not run to its end. A card the model itself failed on, an answer cut off at
 * the token limit or one that parsed as nothing, is an answer, and what a
 * comparison is there to count. A 'network' card is tested here too, for a
 * file written before a run marked it `interrupted` itself.
 */
const isAnswer = (result) =>
  (result.outcome === 'pass' || result.outcome === 'fail') && !result.interrupted && result.ranToEnd !== false
    && result.card?.errorKind !== 'network';

/** Whether results/<--out>/ already holds this case's answer (--resume). */
function alreadyDone(entry) {
  const path = join(outDir, `${entry.id}.json`);
  if (!existsSync(path)) return false;
  try {
    return isAnswer(JSON.parse(readFileSync(path, 'utf8')).result);
  } catch {
    return false; // a file cut short by a killed run
  }
}

/**
 * Why a case's result is not the model's answer, or null when it is one.
 *
 * A request refused at the cap reaches the app as a dead network, and so does
 * a network that is down: the card says 'network', and counting it would hold
 * a failure of the harness or the line against the model. A 429 anywhere in a
 * case that did not end in a whole card is the rate limit's doing whatever
 * the card calls it (after a busy model's fallbacks it says 'overloaded').
 */
function interruptionOf(entry, result) {
  if (result.outcome !== 'pass' && result.outcome !== 'fail') return null;
  const card = result.card ?? null;
  // A lookup that makes no card (Meaning, Explain) is whole when it passed:
  // the SDK's own retry got past the 429.
  const whole = card ? card.status === 'complete' && !card.partial : entry.kind !== 'translate' && result.outcome === 'pass';
  if (result.refusedAtCap && !whole) return 'cap';
  if (result.rateLimited && !whole) return 'rate-limit';
  if (entry.kind === 'translate' && (card?.errorKind === 'network' || (!card && result.ranToEnd !== false && (result.requests ?? []).length === 0 && !/API key/i.test(result.notice ?? '')))) return 'network';
  return null;
}

const left = RESUME ? cases.filter((entry) => !alreadyDone(entry)) : cases;
// By place in the whole file, not in what is left: two runs that start a
// moment apart see different cases left, and would both take some.
const todo = left.filter((entry) => cases.indexOf(entry) % SHARDS === SHARD - 1);
say(`\nCases${NO_PAID ? ' (local lookups only)' : ''}${RESUME ? `: ${cases.length - left.length} already in ${basename(outDir)}/, ${todo.length} to run` : ''}${SHARDS > 1 ? ` (part ${SHARD} of ${SHARDS})` : ''}`);
const results = [];
let stopped = null; // why the run ended before its last case
let unreachable = 0; // cases in a row that could not reach their provider
try {
  for (const entry of todo) {
    let result;
    sentByCase = null;
    try {
      result = await runCase(entry);
    } catch (error) {
      result = {
        id: entry.id, kind: entry.kind, outcome: 'fail', ranToEnd: false, ...(sentByCase ?? {}),
        failures: [`did not run to its end: ${String(error?.message ?? error).split('\n')[0]}`],
      };
    }
    if (result.outcome === 'fail' && entry.explained) result.explained = entry.explained;
    const interruption = interruptionOf(entry, result);
    if (interruption) result.interrupted = interruption;
    results.push(result);
    // A case that got no answer this time (skipped at the cap or by
    // --no-paid, the network down) does not replace the answer an earlier run
    // left in a folder the runs share.
    if (!(OUT && !isAnswer(result) && alreadyDone(entry))) writeJson(`${entry.id}.json`, { case: entry, result });
    const cost = (result.requests ?? []).reduce((sum, request) => sum + (request.costUsd ?? 0), 0);
    const calls = result.requests?.length ? `, ${result.requests.length} request(s)${cost ? `, $${cost.toFixed(4)}` : ''}` : '';
    const label = result.outcome === 'pass' ? 'PASS' : result.outcome === 'skipped' ? 'SKIP' : result.explained ? 'FAIL (explained)' : 'FAIL';
    say(`  ${label.padEnd(16)} ${entry.id}  [${entry.kind}${result.seconds ? `, ${result.seconds} s` : ''}${calls}]`);
    if (result.reason) say(`      ${result.reason}`);
    for (const failure of result.failures ?? []) say(`      ${failure}`);
    if (result.explained) say(`      explained: ${result.explained}`);
    if (result.interrupted) say(`      not an answer (${result.interrupted}): --resume runs it again`);
    if (result.rateLimited) {
      stopped = `a provider answered 429 (rate limit) during ${entry.id}`;
      break;
    }
    if (result.refusedAtCap) {
      stopped = `${refusal ?? 'a cap was reached'}, inside ${entry.id}`;
      break;
    }
    unreachable = result.interrupted === 'network' ? unreachable + 1 : 0;
    if (unreachable >= 3) {
      stopped = 'three cases in a row could not reach their provider';
      break;
    }
    if (PACE && result.requests?.length && entry !== todo.at(-1)) await sleep(PACE * 1000);
  }
} finally {
  await cleanup();
}

// ---------------------------------------------------------------- summary

const requests = results.flatMap((result) => result.requests ?? []);
const claudeCost = requests.filter((r) => r.provider === 'anthropic').reduce((sum, r) => sum + (r.costUsd ?? 0), 0);
const geminiTokens = requests.filter((r) => r.provider === 'gemini').reduce((sum, r) => sum + (r.usage?.inputTokens ?? 0) + (r.usage?.outputTokens ?? 0), 0);
const count = (outcome) => results.filter((result) => result.outcome === outcome).length;
const unexplained = results.filter((result) => result.outcome === 'fail' && !result.explained);
const summary = {
  at: new Date(started).toISOString(),
  seconds: Math.round((Date.now() - started) / 1000),
  passed: count('pass'), failed: count('fail'), failedUnexplained: unexplained.length, skipped: count('skipped'),
  paid: {
    cap: PAID_CAP, requestsSent: paid.sent,
    // Every refused request, and apart from them those refused because the
    // cap was reached during a paid case: a request that arrives while no paid
    // case runs (a retry after its case timed out) is refused too, and is not
    // the cap (the route above counts the two apart).
    requestsRefused: paid.refused, requestsRefusedAtTheCap: paid.refusedAtCap,
    byProvider: paid.byProvider,
    // Under `onlyModel`: the models other requests asked for, all refused.
    refusedOtherModels: paid.otherModel,
    claudeUsd: Number(claudeCost.toFixed(4)),
    geminiTokens,
    geminiNote: 'translation/models.ts prices no Gemini model (the free tier is counted in requests), so no dollar figure is given for Gemini.',
  },
  stopped,
  notReached: todo.length - results.length,
  pageErrors: pageLog.slice(0, 50),
  results: results.map(({ id, kind, outcome, failures, reason, explained, seconds }) => ({ id, kind, outcome, failures, reason, explained, seconds })),
};
writeJson(`summary${shardTag}.json`, summary);
// One line per run in a folder that several runs share (--out): a case run
// again keeps only its last result, so its earlier requests are counted only
// here. A run that is killed never gets this far and leaves no line.
if (OUT) {
  appendFileSync(join(outDir, 'runs.ndjson'), redact(JSON.stringify({
    at: summary.at, seconds: summary.seconds, cases: results.length, stopped,
    requestsSent: paid.sent, byProvider: paid.byProvider, claudeUsd: summary.paid.claudeUsd, geminiTokens,
  })) + '\n');
}
assertNoKeyIn(outDir, keys);

say(`\n${summary.passed} passed, ${summary.failed} failed${summary.failed ? ` (${summary.failed - unexplained.length} explained)` : ''}, ${summary.skipped} skipped, in ${summary.seconds} s`);
say(`Provider requests: ${paid.sent} of ${PAID_CAP} allowed (Gemini ${paid.byProvider.gemini}, Claude ${paid.byProvider.anthropic})${paid.refused ? `, ${paid.refused} refused` : ''}`);
say(`Cost of this run: Claude $${claudeCost.toFixed(4)}; Gemini ${paid.byProvider.gemini} request(s), ${geminiTokens.toLocaleString()} tokens (free tier, not priced in models.ts)`);
if (paid.otherModel.length) say(`Refused, not ${rules.onlyModel}: ${paid.otherModel.join(', ')}`);
if (ledger) {
  const totals = ledger.totals();
  say(`The whole comparison so far: $${totals.usd.toFixed(4)} of $${ledger.capUsd.toFixed(2)}, ${totals.requests} request(s)${totals.unsettled ? `, of which ${totals.unsettled} counted at their worst case ($${totals.unsettledUsd.toFixed(4)})` : ''}`);
}
if (pageLog.length) say(`Page errors: ${pageLog.length} (first: ${pageLog[0].slice(0, 160)})`);
say(`Results: ${outDir}`);
if (stopped) {
  say(`\nStopped early: ${stopped}. ${summary.notReached} case(s) were not reached.`);
  say(`Give the same command again later${RESUME ? '' : `, with --out ${basename(outDir)} --resume,`} to go on from here.`);
  process.exit(3);
}
process.exit(unexplained.length ? 1 : 0);
