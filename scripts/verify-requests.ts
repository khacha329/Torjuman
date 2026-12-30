// Check Q: every request each LLM call site sends, every error it maps, and
// the pure values the cache and the token budgets rest on.
//
//   npm run verify:requests                      compare with docs/refactor/phase3/requests.json
//   npm run verify:requests -- --write           write the record (Phase 3 step 3a, and the two
//                                                steps that add a section: plan Design §8)
//   npm run verify:requests -- --out <file>      write this run's record elsewhere, compare nothing
//
// Why it exists. Phase 3 of the restructure (docs/refactor/plans/
// phase3-provider-seams.md, Design §1) merges the four Anthropic clients, the
// identical error mappings and the two Gemini POSTs into shared modules. The
// promise is that no request, error, message, cache key or token budget
// changes by a byte. Nothing else in the repository can see a request: the
// typecheck does not, the bundle comparison cannot (code moves between
// modules), and `npm run verify` only runs on the owner's PC and checks
// cache-key relations, not values. This records them, on the old code first,
// and every later step must reproduce the record exactly.
//
// How. Built by Vite's SSR build, like `npm run verify`, and run in Node. It
// imports the real modules by path and calls them: the registry's two
// providers (translate, validateKey), explainQuotes, glossWord, compileAyah,
// and the pure functions in prompt, models, profiles, registry and secrets.
// No browser, no build of the app, no fixtures, no network.
//
//   * `globalThis.fetch` is replaced by a stub that records each call and
//     answers from the scenario's queue of canned responses. The SDK reads the
//     global `fetch` when a client is constructed (client.mjs:111,
//     internal/shims.mjs getDefaultFetch), and every call site constructs one
//     per call, so the stub reaches all four Anthropic sites and both Gemini
//     ones without touching src/. A request with no canned answer left, a
//     request outside a scenario, or one to a host other than the two model
//     hosts and Shamela's MCP server (Explain's library source, since
//     2026-12-01) fails the run loudly; it is never answered from the network.
//   * Recorded per request: method, URL, every header (through `new Headers`,
//     so names are lower-cased and sorted — order is not part of HTTP's
//     meaning, and the SDK builds them through its own merge), the body text
//     exactly as passed to fetch (never re-serialized: JSON key order is what
//     "byte-identical" means), and the names of any other init fields.
//   * A canned response can also drop the connection part-way through its
//     body (`dropAfterBytes`), the realistic way to reach the Anthropic
//     mapping's not-an-API-error branches (since FOUND_ISSUES 14, the
//     dropped-reply branch just before the last) and the body-read catches of
//     Gemini translate and compile: see the scenarios added after the 3a
//     review, near the end of the call-site scenarios.
//   * A queue entry can also work its answer out from the request it answers
//     (`answer`). The thinking model of FOUND_ISSUES 113 replies according to
//     the request's `max_tokens`, as the real one did, and its scenarios
//     assert what they are for (`expectCard`: a card, in so many requests),
//     since a record alone holds a failure as faithfully as a card.
//   * Every `ANTHROPIC_*` environment variable is deleted before anything
//     runs. The SDK reads ANTHROPIC_BASE_URL, ANTHROPIC_AUTH_TOKEN,
//     ANTHROPIC_CUSTOM_HEADERS and ANTHROPIC_LOG from process.env when a
//     client is built; the browser has no process.env, so this is what the
//     app sees. Without it the record would depend on the machine (the cloud
//     container sets ANTHROPIC_BASE_URL), and a set ANTHROPIC_AUTH_TOKEN would
//     put a real credential into an Authorization header of the record.
//
// What is pinned, and why (each would otherwise make two runs differ):
//
//   * setTimeout: a delay under 60 s is recorded in the scenario's `waits` and
//     run at 0 ms. That pins Gemini's 2/4/8 s backoff and the SDK's retry
//     sleeps without waiting for them. Longer ones (the SDK's 10-minute
//     request timeout, armed per request and cleared) pass through.
//   * Math.random = 0.5: the SDK's retry jitter when no retry-after header
//     is sent (the connection-failure scenarios).
//   * Date.now = 2026-11-16T12:00:00Z: gloss's createdAt, and the SDK's
//     reading of an HTTP-date retry-after (Date.parse(header) - Date.now()).
//     Only anthropic.translate.429-retry-after-http-date-only reaches that
//     branch: the older anthropic.translate.429-retry-after-http-date also
//     sends retry-after-ms, which the SDK reads first. There the app's
//     Number() made the date NaN until FOUND_ISSUES 11; since 15.4 the app
//     reads retry-after-ms first too (1 s), so the date is read by neither.
//     The -only scenario's date is read by both (30 s, this Date.now).
//   * Number.prototype.toLocaleString and String.prototype.localeCompare
//     default to 'en-US' when called without a locale: the truncation messages
//     format the budget with toLocaleString(). localeCompare stays pinned
//     in case a call site reaches one; glossaryHashOf, which once sorted with
//     it, sorts by code point since FOUND_ISSUES 13. Pinned in-process
//     rather than by running under LANG=C.UTF-8, because an environment
//     prefix in an npm script does not work in every shell, and on some
//     systems Node takes its default locale from the OS rather than LANG.
//   * navigator.onLine (Node's navigator has none): true, false in one gloss
//     scenario. localStorage: a Map, emptied before the secrets section.
//
// What is masked, and why. Four request headers: x-stainless-os,
// x-stainless-arch, x-stainless-runtime, x-stainless-runtime-version. They
// describe the machine running the check (Node on Linux here; Chrome on
// Android on the tablet), not the code; the record keeps their names with a
// placeholder value, so a header that disappears still shows. Nothing else is
// masked. user-agent and x-stainless-package-version carry the SDK version,
// which the lockfile pins: an SDK upgrade shows up here, which is right. The
// keys are fake, so x-api-key and x-goog-api-key are recorded as they are.
//
// Asserted on every scenario (a failure exits 1 even with --write): each fake
// key appears in exactly one place per request — its own header, x-api-key or
// x-goog-api-key — and in no URL, body, other header, result, error message,
// `raw` or progress string; no request carries an Authorization header. And
// once per run, the SDK-import allowlist (plan Q12, at the bottom of this
// file): which files of src/ may import `@anthropic-ai/sdk` as a value, and
// which may name GEMINI_BASE.
//
// What it does not cover. The browser: the platform headers are masked, and a
// browser's fetch may treat some headers (user-agent) differently from Node's;
// the owner's smoke test on the staged build covers that. The real APIs: the
// canned responses are written from the SDK's and the providers' parsers, not
// captured from the services. The UI paths that choose the inputs (which key,
// which model, which profile) — they are checked by U and by reading. The
// offline model's translation (only its model list and ids are recorded, in
// values.offlineModels). Explain's search of the user's own books, which sends
// no request (a stub source here; check V runs the real one), and its
// scripture cut, which needs the bundled muṣḥaf (a stub here; check V runs
// it). The Worker in front of Shamela (check V exercises it). AppContext's
// legacy-profile inference, which is inside a React callback until step 3m.
//
// Since the shared-chapters plan's step 13 (docs/plans/share-updates.md,
// part 3) it also records the requests to the proxy Worker's /shares/ route
// (share/proxyShares.ts: publish, update, withdraw) and the visitor's GETs
// (share/loadShare.ts), with a fake publishing token read through
// services/secrets.ts. A binary body, a share file, is recorded as what it
// opens to (`shareBody`, see `openedShareBody`), not as its bytes or length.
// Asserted on every scenario: the token is in the X-Publish-Token header of a
// PUT or DELETE to the proxy's /shares/ and nowhere else (no URL, body,
// other header, request to any other host, result, mapped error, progress,
// warning or log line), and the retrieval log never holds it.

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

const started = performance.now();
const ROOT = process.cwd();
const RECORD_PATH = join(ROOT, 'docs/refactor/phase3/requests.json');
/** Explain's library sources: they send no key, and Q records their requests like the providers'. */
const LIBRARY_ORIGINS = ['https://mcp.shamela.ws/', 'https://api.turath.io/'];
const args = process.argv.slice(2);
const WRITE = args.includes('--write');
const outFlag = args.indexOf('--out');
const OUT = outFlag >= 0 ? args[outFlag + 1] : null;
if (outFlag >= 0 && !OUT) {
  console.log('--out needs a file name');
  process.exit(2);
}

// ------------------------------------------------------------ environment

const scrubbedEnv = Object.keys(process.env)
  .filter((name) => name.startsWith('ANTHROPIC_'))
  .sort();
for (const name of scrubbedEnv) delete process.env[name];

const FIXED_NOW = Date.UTC(2026, 10, 16, 12, 0, 0);
Date.now = () => FIXED_NOW;
Math.random = () => 0.5;

const nativeToLocaleString = Number.prototype.toLocaleString;
Number.prototype.toLocaleString = function toLocaleString(
  this: number,
  locales?: string | string[],
  options?: Intl.NumberFormatOptions,
): string {
  return nativeToLocaleString.call(this, locales ?? 'en-US', options);
};
const nativeLocaleCompare = String.prototype.localeCompare;
String.prototype.localeCompare = function localeCompare(
  this: string,
  that: string,
  locales?: string | string[],
  options?: Intl.CollatorOptions,
): number {
  return nativeLocaleCompare.call(this, that, locales ?? 'en-US', options);
};

let online = true;
if (typeof globalThis.navigator === 'undefined') {
  Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true, writable: true });
}
Object.defineProperty(globalThis.navigator, 'onLine', { get: () => online, configurable: true });

const storageMap = new Map<string, string>();
const fakeLocalStorage = {
  getItem: (key: string) => (storageMap.has(key) ? (storageMap.get(key) as string) : null),
  setItem: (key: string, value: string) => void storageMap.set(key, String(value)),
  removeItem: (key: string) => void storageMap.delete(key),
  clear: () => storageMap.clear(),
  key: (index: number) => [...storageMap.keys()][index] ?? null,
  get length() {
    return storageMap.size;
  },
};
Object.defineProperty(globalThis, 'localStorage', {
  value: fakeLocalStorage,
  configurable: true,
  writable: true,
});

// ------------------------------------------------------------------ stubs

const ANTHROPIC_KEY = 'sk-ant-q-check-not-a-real-key';
const GEMINI_KEY = 'AIza-q-check-not-a-real-key';
/** The proxy publishing token (step 13), saved and read through services/secrets.ts. */
const PUBLISH_TOKEN = 'publish-q-check-not-a-real-token';
const FAKE_KEYS = [ANTHROPIC_KEY, GEMINI_KEY, PUBLISH_TOKEN];

/** A proxy for the share scenarios: the Q build has none of its own (no VITE_PROXY_URL). */
const PROXY_BASE = 'https://proxy.example.test';
const PROXY_SHARES = `${PROXY_BASE}/shares/`;
/** The deployed copy of a share, relative to the app (shareLink.ts, localUrl). */
const LOCAL_SHARES = '/shares/';

const ANTHROPIC_ORIGIN = 'https://api.anthropic.com/';
const GEMINI_ORIGIN = 'https://generativelanguage.googleapis.com/';

const MASKED_HEADERS = new Set([
  'x-stainless-os',
  'x-stainless-arch',
  'x-stainless-runtime',
  'x-stainless-runtime-version',
]);
const MASK = '(platform, masked)';

/** A canned answer: an HTTP response, or a fetch that throws. */
type Canned =
  | {
      status: number;
      headers?: Record<string, string>;
      body?: string | null;
      /** Serve the body as a stream in pieces of this many bytes (mid-line, mid-character). */
      pieceBytes?: number;
      /**
       * The connection drops after this many bytes of the body: the stream
       * serves them (in `pieceBytes` pieces, 61 if unset) and then errors with
       * `TypeError('network error')`, which is what Chrome's fetch gives when a
       * body read fails after the headers arrived. The SDK retries only a fetch
       * that fails before the headers, so this reaches each site's error
       * mapping as whatever the SDK or the site makes of a body read error.
       */
      dropAfterBytes?: number;
      /** A binary body (a share file), served as it is, in place of `body`. */
      bytes?: Uint8Array;
    }
  | { throws: string };

/**
 * A queue entry: a canned answer, or one worked out from the request it
 * answers. The second is for a reply that depends on what was asked, as a
 * real model's does on `max_tokens`: the thinking model further down answers
 * a small limit with thinking alone and a larger one with the card.
 */
type Queued = Canned | { answer: (request: RecordedRequest) => Canned };

interface RecordedRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string | null;
  /** Set only for a binary body: the share file it opens to (`openedShareBody`). */
  shareBody?: OpenedShareBody;
  otherInit: string[];
}

interface Active {
  id: string;
  queue: Queued[];
  requests: RecordedRequest[];
  waits: number[];
  warnings: string[];
  /** console.log, info and debug during the scenario: asserted key-free, not recorded. */
  logs: string[];
  unexpected: number;
  /** Requests the stub answered with a response (not a thrown fetch), by provider. */
  answered: Record<'anthropic' | 'gemini', number>;
}

let active: Active | null = null;
const harnessFailures: string[] = [];

function harnessFail(id: string, message: string): void {
  harnessFailures.push(`${id}: ${message}`);
}

const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;
globalThis.setTimeout = ((handler: (...a: unknown[]) => void, ms?: number, ...rest: unknown[]) => {
  const delay = Number(ms ?? 0);
  if (active && delay < 60_000) {
    active.waits.push(delay);
    return realSetTimeout(handler, 0, ...rest);
  }
  return realSetTimeout(handler, ms, ...rest);
}) as typeof setTimeout;

function makeResponse(canned: Extract<Canned, { status: number }>): Response {
  const init = { status: canned.status, headers: canned.headers ?? {} };
  if (canned.bytes) return new Response(canned.bytes as Uint8Array<ArrayBuffer>, init);
  if (canned.body == null) return new Response(null, init);
  if (canned.dropAfterBytes !== undefined) {
    // Pull-based, so the pieces before the drop are really read: an error
    // raised in start() would discard whatever was queued.
    const served = new TextEncoder().encode(canned.body).slice(0, canned.dropAfterBytes);
    const size = canned.pieceBytes ?? 61;
    let at = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (at >= served.length) {
          controller.error(new TypeError('network error'));
          return;
        }
        controller.enqueue(served.slice(at, at + size));
        at += size;
      },
    });
    return new Response(stream, init);
  }
  if (!canned.pieceBytes) return new Response(canned.body, init);
  const bytes = new TextEncoder().encode(canned.body);
  const size = canned.pieceBytes;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let at = 0; at < bytes.length; at += size) controller.enqueue(bytes.slice(at, at + size));
      controller.close();
    },
  });
  return new Response(stream, init);
}

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const scenario = active;
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (!scenario) {
    harnessFail('(outside a scenario)', `fetch ${url}`);
    throw new Error('Check Q: fetch outside a scenario');
  }
  const headers: Record<string, string> = {};
  for (const [name, value] of new Headers(init?.headers)) {
    headers[name] = MASKED_HEADERS.has(name) ? MASK : value;
  }
  let body: string | null = null;
  let shareBody: OpenedShareBody | undefined;
  if (typeof init?.body === 'string') body = init.body;
  else if (init?.body instanceof Uint8Array) {
    // A share file: recorded as what it opens to, and searched for a key as text.
    shareBody = await openedShareBody(init.body);
    if (containsFakeKey(new TextDecoder('latin1').decode(init.body))) harnessFail(scenario.id, `a key in a binary body to ${url}`);
  } else if (init?.body != null) harnessFail(scenario.id, `a request body that is not a string (${typeof init.body})`);
  const recorded: RecordedRequest = {
    method: init?.method ?? 'GET',
    url,
    headers,
    body,
    ...(shareBody === undefined ? {} : { shareBody }),
    otherInit: Object.keys(init ?? {})
      .filter((name) => name !== 'method' && name !== 'headers' && name !== 'body')
      .sort(),
  };
  scenario.requests.push(recorded);
  // Explain's library sources with requests, turath.io and Shamela's MCP
  // server (retrieval/library/turath.ts, shamelaMcp.ts); in the app they go
  // through the Worker.
  // And the share scenarios' proxy /shares/ and the app's own copy of a share.
  if (
    !url.startsWith(ANTHROPIC_ORIGIN) &&
    !url.startsWith(GEMINI_ORIGIN) &&
    !LIBRARY_ORIGINS.some((origin) => url.startsWith(origin)) &&
    !url.startsWith(PROXY_SHARES) &&
    !url.startsWith(LOCAL_SHARES)
  ) {
    harnessFail(scenario.id, `a request to an unexpected host: ${url}`);
  }
  const queued = scenario.queue.shift();
  if (!queued) {
    scenario.unexpected++;
    harnessFail(scenario.id, `request ${scenario.requests.length} has no canned response: ${url}`);
    throw new Error('Check Q: no canned response left');
  }
  const next = 'answer' in queued ? queued.answer(recorded) : queued;
  if ('throws' in next) throw new TypeError(next.throws);
  if (url.startsWith(ANTHROPIC_ORIGIN)) scenario.answered.anthropic++;
  else if (url.startsWith(GEMINI_ORIGIN)) scenario.answered.gemini++;
  return makeResponse(next);
}) as typeof fetch;

const realWarn = console.warn;
const realError = console.error;
console.warn = (...parts: unknown[]) => {
  if (active) active.warnings.push(parts.map(String).join(' '));
  else realWarn(...parts);
};
console.error = (...parts: unknown[]) => {
  if (active) active.warnings.push(parts.map(String).join(' '));
  else realError(...parts);
};
// Log lines too, for the key containment below: a key printed by a call site
// would reach the console and, on the tablet, anything reading it.
for (const level of ['log', 'info', 'debug'] as const) {
  const real = console[level];
  console[level] = (...parts: unknown[]) => {
    if (active) active.logs.push(parts.map(String).join(' '));
    else real(...parts);
  };
}

// ------------------------------------------------------------ the modules

const registry = await import('../src/translation/providers/registry');
const { translateWithFallback, fallbackChain } = await import('../src/translation/providers/fallback');
const { explainQuotes, EXPLAIN_MODEL } = await import('../src/translation/explain');
const { glossWord } = await import('../src/translation/gloss');
const { compileAyah, compileCacheKey } = await import('../src/qul/compile');
const { cacheKeyFor, glossaryHashOf } = await import('../src/translation/prompt');
const models = await import('../src/translation/models');
const { createDefaultProfile, STUDY_CIRCLE_PROMPT } = await import('../src/translation/profiles');
const { costOf } = await import('../src/translation/models');
const { secrets, API_KEY_STORAGE_KEYS } = await import('../src/services/secrets');
const { retrievalRecords } = await import('../src/services/retrievalLog');
const { putShare, deleteShare } = await import('../src/share/proxyShares');
const { loadShare } = await import('../src/share/loadShare');
const { sealBundle, openBundle, readShareId } = await import('../src/share/crypto');
// Static imports only (the transformers.js import inside it is dynamic and
// never runs here): its model list supplies the offline ids the
// offlineModels and providerIdForModel sections pass in.
const { OFFLINE_MODELS, offlineModelById } = await import('../src/translation/offline/OfflineProvider');

type TranslationRequest = import('../src/translation/TranslationProvider').TranslationRequest;
type StorageAdapter = import('../src/platform/storage/StorageAdapter').StorageAdapter;
type WordGloss = import('../src/types').WordGloss;
type GlossaryEntry = import('../src/types').GlossaryEntry;
type ProviderId = import('../src/types').ProviderId;
type CompileSource = import('../src/qul/compile').CompileSource;

// ------------------------------------------------------- the record shape

/**
 * JSON-safe copy: NaN and the infinities become strings (JSON.stringify would
 * write null), an undefined property is written as "(undefined)" rather than
 * dropped, so "absent" and "present but undefined" stay apart.
 */
function plain(value: unknown): unknown {
  if (typeof value === 'number') {
    if (Number.isNaN(value)) return 'NaN';
    if (!Number.isFinite(value)) return value > 0 ? 'Infinity' : '-Infinity';
    return value;
  }
  if (value === undefined) return '(undefined)';
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(plain);
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) out[key] = plain(entry);
  return out;
}

/** What a SyntaxError's message is recorded as (see describeError). */
const SYNTAX_ERROR_MASK = '(masked: the JavaScript engine\'s JSON parser wording)';

function describeError(error: unknown): Record<string, unknown> {
  if (!(error instanceof Error)) return { thrown: String(error) };
  const record: Record<string, unknown> = { class: error.constructor.name, name: error.name };
  for (const field of ['kind', 'message', 'retryAfterSeconds', 'raw'] as const) {
    if (field in error) record[field] = plain((error as unknown as Record<string, unknown>)[field]);
  }
  // TranslationError.stopReason (the provider's finish reason, or 'none'):
  // recorded only when set, so the errors that carry none read as before.
  const stopReason = (error as unknown as Record<string, unknown>).stopReason;
  if (stopReason !== undefined && stopReason !== null) record.stopReason = plain(stopReason);
  // Lane B2's fields (TranslationError.condition, usage, costUsd,
  // answeredBy), recorded only when set, as stopReason is.
  for (const field of ['condition', 'usage', 'costUsd', 'answeredBy'] as const) {
    const value = (error as unknown as Record<string, unknown>)[field];
    if (value !== undefined && value !== null) record[field] = plain(value);
  }
  // A SyntaxError's message is the JavaScript engine's wording, not the app's,
  // and it differs between Node versions: for the HTML body, `Unexpected token
  // '<', … is not valid JSON` in Node 20+, `Unexpected token < in JSON at
  // position 0` in Node 18. No step
  // can change it while the class stays SyntaxError, and a change in how the
  // app handles the error still shows in the class, name and kind. Masked so
  // Q gives the same answer on the owner's PC, whatever its Node.
  if (record.class === 'SyntaxError' && 'message' in record) record.message = SYNTAX_ERROR_MASK;
  return record;
}

type Entry = Record<string, unknown> & { id: string };
const record: Entry[] = [];

interface Context {
  progress: (partial: string) => void;
  /**
   * The translate call's `onRequest` (FOUND_ISSUES 100), by provider. A
   * scenario that passes it has its count compared with the responses the
   * stub gave each host: every answered request counted once, under its
   * provider, and none that never reached a host. Asserted, not recorded, so
   * the record is unchanged.
   */
  onRequest: (providerId: 'anthropic' | 'gemini') => void;
}

function containsFakeKey(text: string): boolean {
  return FAKE_KEYS.some((key) => text.includes(key));
}

/** Run one call-site scenario against its canned responses. */
async function scenario(
  id: string,
  queue: Queued[],
  run: (context: Context) => Promise<unknown>,
  extra?: () => Record<string, unknown>,
): Promise<void> {
  const progress: string[] = [];
  const scenarioState: Active = {
    id,
    queue: [...queue],
    requests: [],
    waits: [],
    warnings: [],
    logs: [],
    unexpected: 0,
    answered: { anthropic: 0, gemini: 0 },
  };
  const counted = { anthropic: 0, gemini: 0 };
  let counting = false;
  active = scenarioState;
  let outcome: Record<string, unknown>;
  let guard: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      run({
        progress: (partial) => void progress.push(partial),
        // Read once by the call that passes it on: reading it is what marks
        // the scenario as one whose count is compared, so a call that then
        // counts nothing fails rather than passing unchecked.
        get onRequest() {
          counting = true;
          return (providerId: 'anthropic' | 'gemini') => void counted[providerId]++;
        },
      }),
      new Promise((_, reject) => {
        guard = realSetTimeout(() => reject(new Error('Check Q: scenario did not finish in 20 s')), 20_000);
      }),
    ]);
    outcome = { result: plain(result) };
  } catch (error) {
    outcome = { error: describeError(error) };
    if (error instanceof Error && error.message.startsWith('Check Q:')) harnessFail(id, error.message);
  } finally {
    realClearTimeout(guard);
    active = null;
  }

  const entry: Entry = {
    id,
    requests: scenarioState.requests,
    waits: scenarioState.waits.map((ms) => plain(ms)),
    outcome,
    progress: { count: progress.length, last: progress.at(-1) ?? null },
    ...(extra ? extra() : {}),
  };
  // A scenario whose call was given onRequest: its counts are the responses
  // each host gave.
  if (counting && (counted.anthropic !== scenarioState.answered.anthropic || counted.gemini !== scenarioState.answered.gemini)) {
    harnessFail(
      id,
      `onRequest counted ${JSON.stringify(counted)}, the hosts answered ${JSON.stringify(scenarioState.answered)}`,
    );
  }
  if (scenarioState.warnings.length > 0) entry.warnings = scenarioState.warnings;
  if (scenarioState.queue.length > 0) entry.unusedResponses = scenarioState.queue.length;
  if (scenarioState.unexpected > 0) entry.unexpectedRequests = scenarioState.unexpected;
  record.push(entry);

  // Key containment: the CLAUDE.md "Never" for keys, checked on every path.
  scenarioState.requests.forEach((request, index) => {
    const where = `request ${index + 1}`;
    // A share request: to the proxy's /shares/, or the app's own copy. The
    // publishing token is in X-Publish-Token on a PUT or DELETE to the proxy,
    // and nowhere else; no other key ever, and no Authorization header.
    if (request.url.startsWith(PROXY_SHARES) || request.url.startsWith(LOCAL_SHARES)) {
      if (containsFakeKey(request.url)) harnessFail(id, `${where}: a key in the URL`);
      if (request.body !== null && containsFakeKey(request.body)) harnessFail(id, `${where}: a key in the body`);
      if ('authorization' in request.headers) harnessFail(id, `${where}: an Authorization header`);
      const carriers = Object.entries(request.headers).filter(([, value]) => containsFakeKey(value));
      const writes = request.url.startsWith(PROXY_SHARES) && (request.method === 'PUT' || request.method === 'DELETE');
      const expected = writes ? [['x-publish-token', PUBLISH_TOKEN]] : [];
      if (JSON.stringify(carriers) !== JSON.stringify(expected)) {
        harnessFail(id, `${where}: the publishing token is not in exactly X-Publish-Token of a write (${carriers.map(([n]) => n).join(', ') || 'none'})`);
      }
      return;
    }
    // A library source's request carries no key at all, in any place, and no
    // Authorization, Origin or Cookie header.
    if (LIBRARY_ORIGINS.some((origin) => request.url.startsWith(origin))) {
      if (containsFakeKey(JSON.stringify(request))) harnessFail(id, `${where}: a key in a request to a library source`);
      if (['authorization', 'origin', 'cookie'].some((name) => name in request.headers)) harnessFail(id, `${where}: an Authorization, Origin or Cookie header to a library source`);
      return;
    }
    const ownHeader = request.url.startsWith(ANTHROPIC_ORIGIN) ? 'x-api-key' : 'x-goog-api-key';
    const ownKey = request.url.startsWith(ANTHROPIC_ORIGIN) ? ANTHROPIC_KEY : GEMINI_KEY;
    if (containsFakeKey(request.url)) harnessFail(id, `${where}: a key in the URL`);
    if (request.body !== null && containsFakeKey(request.body)) harnessFail(id, `${where}: a key in the body`);
    if ('authorization' in request.headers) harnessFail(id, `${where}: an Authorization header`);
    const carriers = Object.entries(request.headers).filter(([, value]) => containsFakeKey(value));
    if (carriers.length !== 1 || carriers[0][0] !== ownHeader || carriers[0][1] !== ownKey) {
      harnessFail(id, `${where}: the key is not in exactly its own header (${carriers.map(([n]) => n).join(', ') || 'none'})`);
    }
  });
  if (containsFakeKey(JSON.stringify(outcome))) harnessFail(id, 'a key in the result or error');
  if (progress.some(containsFakeKey)) harnessFail(id, 'a key in a progress string');
  if (scenarioState.warnings.some(containsFakeKey)) harnessFail(id, 'a key in a console warning');
  if (scenarioState.logs.some(containsFakeKey)) harnessFail(id, 'a key in a log line');
  if (containsFakeKey(JSON.stringify(retrievalRecords()))) harnessFail(id, 'a key in the retrieval log');
  if (extra && containsFakeKey(JSON.stringify(extra()))) harnessFail(id, 'a key in what was stored');
}

function values(id: string, compute: () => unknown): void {
  record.push({ id, values: plain(compute()) });
}

// -------------------------------------------------------- canned answers

interface AnthropicBlock {
  type: 'text' | 'tool_use' | 'server_tool_use' | 'web_search_tool_result' | 'thinking';
  /**
   * text: the text deltas; tool_use and server_tool_use: the input_json
   * deltas; thinking: the signature deltas. A thinking block carries no text
   * here, as on the current Claude models when the request sets no
   * `thinking.display` (the claude-api skill: the default is "omitted", which
   * "streams `thinking` blocks with empty text").
   */
  deltas?: string[];
  id?: string;
  name?: string;
  /** web_search_tool_result: the whole block, sent in content_block_start. */
  block?: Record<string, unknown>;
}

/**
 * Token counts for a canned reply. A cache count may be null (the field sent
 * as null) or undefined (the field left out of message_start altogether, which
 * JSON.stringify does by itself): the API documents both counts as nullable,
 * and the app reads each with `?? 0`.
 */
interface CannedUsage {
  input: number;
  output: number;
  cacheRead: number | null | undefined;
  cacheWrite: number | null | undefined;
}

interface AnthropicMessage {
  model: string;
  blocks: AnthropicBlock[];
  stop: string;
  stopDetails?: Record<string, unknown>;
  usage?: CannedUsage;
  /**
   * End the stream with an in-stream `event: error` after this many events
   * (message_start counts as the first), instead of message_delta and
   * message_stop: what the API sends when it is overloaded part-way through a
   * reply that has already started.
   */
  errorAfterEvents?: number;
}

const DEFAULT_USAGE = { input: 120, output: 80, cacheRead: 0, cacheWrite: 400 };

let messageCounter = 0;
function messageId(): string {
  messageCounter++;
  return `msg_q${String(messageCounter).padStart(3, '0')}`;
}

function startBlock(block: AnthropicBlock): Record<string, unknown> {
  switch (block.type) {
    case 'text':
      return { type: 'text', text: '', citations: null };
    case 'tool_use':
    case 'server_tool_use':
      return { type: block.type, id: block.id, name: block.name, input: {} };
    case 'web_search_tool_result':
      return block.block ?? {};
    case 'thinking':
      return { type: 'thinking', thinking: '', signature: '' };
  }
}

/** An Anthropic Messages stream, as server-sent events. */
function anthropicStream(message: AnthropicMessage): Canned {
  const usage = message.usage ?? DEFAULT_USAGE;
  const events: Record<string, unknown>[] = [
    {
      type: 'message_start',
      message: {
        id: messageId(),
        type: 'message',
        role: 'assistant',
        model: message.model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: {
          input_tokens: usage.input,
          output_tokens: 1,
          cache_read_input_tokens: usage.cacheRead,
          cache_creation_input_tokens: usage.cacheWrite,
        },
      },
    },
  ];
  message.blocks.forEach((block, index) => {
    events.push({ type: 'content_block_start', index, content_block: startBlock(block) });
    for (const delta of block.deltas ?? []) {
      events.push({
        type: 'content_block_delta',
        index,
        delta:
          block.type === 'text'
            ? { type: 'text_delta', text: delta }
            : block.type === 'thinking'
              ? { type: 'signature_delta', signature: delta }
              : { type: 'input_json_delta', partial_json: delta },
      });
    }
    events.push({ type: 'content_block_stop', index });
  });
  events.push({
    type: 'message_delta',
    delta: {
      stop_reason: message.stop,
      stop_sequence: null,
      ...(message.stopDetails ? { stop_details: message.stopDetails } : {}),
    },
    usage: { output_tokens: usage.output },
  });
  events.push({ type: 'message_stop' });
  if (message.errorAfterEvents !== undefined) {
    events.length = message.errorAfterEvents;
    events.push({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } });
  }
  return {
    status: 200,
    headers: { 'content-type': 'text/event-stream', 'request-id': 'req_q_stream' },
    body: events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''),
    pieceBytes: 61,
  };
}

/** A non-streaming Messages response (messages.create). */
function anthropicJson(message: {
  model: string;
  content: Record<string, unknown>[];
  stop: string;
  usage?: CannedUsage;
}): Canned {
  const usage = message.usage ?? DEFAULT_USAGE;
  return {
    status: 200,
    headers: { 'content-type': 'application/json', 'request-id': 'req_q_json' },
    body: JSON.stringify({
      id: messageId(),
      type: 'message',
      role: 'assistant',
      model: message.model,
      content: message.content,
      stop_reason: message.stop,
      stop_sequence: null,
      usage: {
        input_tokens: usage.input,
        output_tokens: usage.output,
        cache_read_input_tokens: usage.cacheRead,
        cache_creation_input_tokens: usage.cacheWrite,
      },
    }),
  };
}

const ANTHROPIC_ERROR_TYPES: Record<number, string> = {
  400: 'invalid_request_error',
  401: 'authentication_error',
  403: 'permission_error',
  // A model the key is not offered (lane B2 steps over it in the fallback).
  404: 'not_found_error',
  429: 'rate_limit_error',
  500: 'api_error',
  // The overloaded answer's type and status, as the API documents them.
  529: 'overloaded_error',
};

/**
 * An Anthropic error response. Retryable statuses carry `retry-after-ms`
 * unless the scenario says otherwise, so the SDK never falls back to jittered
 * backoff (Math.random is pinned all the same).
 */
function anthropicError(status: number, headers: Record<string, string> = {}): Canned {
  return {
    status,
    headers: { 'content-type': 'application/json', 'request-id': `req_q_${status}`, ...headers },
    body: JSON.stringify({
      type: 'error',
      error: { type: ANTHROPIC_ERROR_TYPES[status] ?? 'api_error', message: `Synthetic ${status} for check Q.` },
    }),
  };
}

const RETRY_MS = { 'retry-after-ms': '250' };

function times<T>(count: number, make: () => T): T[] {
  return Array.from({ length: count }, make);
}

const CONNECTION_FAILURE: Canned = { throws: 'fetch failed' };

interface GeminiChunk {
  text?: string;
  finishReason?: string;
  usage?: { prompt: number; candidates: number; cached?: number };
}

/** A Gemini streamGenerateContent?alt=sse body, served in pieces split mid-line. */
function geminiStream(chunks: GeminiChunk[]): Canned {
  const body = chunks
    .map((chunk) => {
      const candidate: Record<string, unknown> = {
        content: { parts: chunk.text === undefined ? [] : [{ text: chunk.text }], role: 'model' },
      };
      if (chunk.finishReason) candidate.finishReason = chunk.finishReason;
      const payload: Record<string, unknown> = { candidates: [candidate] };
      if (chunk.usage) {
        payload.usageMetadata = {
          promptTokenCount: chunk.usage.prompt,
          candidatesTokenCount: chunk.usage.candidates,
          ...(chunk.usage.cached !== undefined ? { cachedContentTokenCount: chunk.usage.cached } : {}),
          totalTokenCount: chunk.usage.prompt + chunk.usage.candidates,
        };
      }
      return `data: ${JSON.stringify(payload)}\r\n\r\n`;
    })
    .join('');
  return { status: 200, headers: { 'content-type': 'text/event-stream' }, body, pieceBytes: 23 };
}

/** A reply that began and then said the service is busy, as Gemini sent it on 2026-12-22 (FOUND_ISSUES 249). */
function geminiBusyMidReply(chunks: GeminiChunk[], code = 503): Canned {
  const begun = geminiStream(chunks);
  if (!('body' in begun)) throw new Error('geminiStream answers with a body');
  const error = { error: { code, message: 'This model is currently experiencing high demand. Please try again later.', status: 'UNAVAILABLE' } };
  return { ...begun, body: `${begun.body}data: ${JSON.stringify(error)}\r\n\r\n${JSON.stringify(error, null, 2)}\n` };
}

function geminiError(status: number, message: string, apiStatus: string): Canned {
  return {
    status,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ error: { code: status, message, status: apiStatus } }),
  };
}

// --------------------------------------------------------- the inputs

// Synthetic, short, written for this check (no book text).
const GLOSSARY: GlossaryEntry[] = [
  { id: 'q-g1', arabic: 'المثال', english: 'the example', note: null, addedAt: 0 },
  { id: 'q-g2', arabic: 'التجربة', english: 'the trial', note: 'in the sense of a test', addedAt: 0 },
];

const TARGET = 'وهذا مثال قصير كتب للتجربة فقط.';

function translationRequest(overrides: Partial<TranslationRequest> = {}): TranslationRequest {
  return {
    targetText: TARGET,
    contextBefore: '',
    contextAfter: '',
    blockTypes: ['body'],
    systemPrompt: 'Translate the passage into plain English.',
    glossary: GLOSSARY,
    model: models.CLAUDE_SONNET_5_6,
    ...overrides,
  };
}

/** The one request per provider that runs the real profile text and every renderUser branch. */
function studyCircleRequest(model: string): TranslationRequest {
  return translationRequest({
    systemPrompt: STUDY_CIRCLE_PROMPT,
    contextBefore: 'سطر قبل النص للتجربة.',
    contextAfter: 'سطر بعد النص للتجربة.',
    blockTypes: ['body', 'hadith_matn', 'quran'],
    hadithNumbers: ['12'],
    knownQuranRefs: ['2:255'],
    model,
  });
}

const SEGMENTS_JSON = JSON.stringify({
  segments: [
    { type: 'prose', arabic: 'وهذا مثال قصير', english: 'And this is a short example' },
    { type: 'prose', arabic: 'كتب للتجربة فقط.', english: 'written only for the trial.', note: 'synthetic' },
  ],
});
const SEGMENTS_ARRAY = JSON.stringify(JSON.parse(SEGMENTS_JSON).segments);

/** Split a string into pieces of `size` characters (the deltas a stream would carry). */
function pieces(text: string, size: number): string[] {
  const out: string[] = [];
  for (let at = 0; at < text.length; at += size) out.push(text.slice(at, at + size));
  return out;
}

function emitTool(model: string, stop = 'tool_use'): Canned {
  return anthropicStream({
    model,
    blocks: [{ type: 'tool_use', id: 'toolu_q_emit', name: 'emit_translation', deltas: pieces(SEGMENTS_JSON, 40) }],
    stop,
  });
}

const anthropic = registry.providerFor('anthropic');
const gemini = registry.providerFor('gemini');

// ------------------------------------------------ Anthropic: translate

const SONNET = models.CLAUDE_SONNET_5_6;
const OPUS = models.CLAUDE_OPUS_5_6;
const translateAnthropic = (request: TranslationRequest) => (context: Context) => {
  const counted = context.onRequest;
  return anthropic.translate(request, ANTHROPIC_KEY, context.progress, () => counted('anthropic'));
};

await scenario('anthropic.translate.tool-call', [emitTool(SONNET)], translateAnthropic(studyCircleRequest(SONNET)));
await scenario('anthropic.translate.opus-effort', [emitTool(OPUS)], translateAnthropic(translationRequest({ model: OPUS })));
await scenario(
  'anthropic.translate.dig-deeper',
  [
    anthropicStream({
      model: SONNET,
      blocks: [
        { type: 'text', deltas: ['Looking up ', 'the example.'] },
        { type: 'server_tool_use', id: 'srvtoolu_q1', name: 'web_search', deltas: ['{"query":', '"example"}'] },
        {
          type: 'web_search_tool_result',
          block: {
            type: 'web_search_tool_result',
            tool_use_id: 'srvtoolu_q1',
            content: [
              { type: 'web_search_result', url: 'https://example.org/q', title: 'Example', encrypted_content: 'eq', page_age: null },
            ],
          },
        },
      ],
      stop: 'pause_turn',
    }),
    anthropicStream({ model: SONNET, blocks: [{ type: 'text', deltas: ['The example ', 'is synthetic.'] }], stop: 'end_turn' }),
    emitTool(SONNET),
  ],
  translateAnthropic(translationRequest({ allowExternalLookup: true })),
);
await scenario(
  'anthropic.translate.max-tokens-then-success',
  [emitTool(SONNET, 'max_tokens'), emitTool(SONNET)],
  translateAnthropic(translationRequest()),
);
await scenario(
  'anthropic.translate.max-tokens-twice',
  [emitTool(SONNET, 'max_tokens'), emitTool(SONNET, 'max_tokens')],
  translateAnthropic(translationRequest()),
);
await scenario(
  'anthropic.translate.json-in-text',
  [anthropicStream({ model: SONNET, blocks: [{ type: 'text', deltas: ['Here it is:\n```json\n', SEGMENTS_ARRAY, '\n```'] }], stop: 'end_turn' })],
  translateAnthropic(translationRequest()),
);
await scenario(
  'anthropic.translate.prose-only',
  [anthropicStream({ model: SONNET, blocks: [{ type: 'text', deltas: ['I would rather describe ', 'the passage in prose.'] }], stop: 'end_turn' })],
  translateAnthropic(translationRequest()),
);
await scenario(
  'anthropic.translate.refusal',
  [
    anthropicStream({
      model: SONNET,
      blocks: [],
      stop: 'refusal',
      stopDetails: { type: 'refusal', category: null, explanation: 'Synthetic refusal for check Q.' },
    }),
  ],
  translateAnthropic(translationRequest()),
);
await scenario('anthropic.translate.401', [anthropicError(401)], translateAnthropic(translationRequest()));
await scenario('anthropic.translate.403', [anthropicError(403)], translateAnthropic(translationRequest()));
await scenario(
  'anthropic.translate.429-retry-after-7',
  times(3, () => anthropicError(429, { 'retry-after-ms': '7000', 'retry-after': '7' })),
  translateAnthropic(translationRequest()),
);
// retry-after-ms wins in the SDK and, since FOUND_ISSUES 15.4, in the app too
// (1 s), so the HTTP date here is read by neither. Before 15.4 the app read
// the date (NaN by Number() until FOUND_ISSUES 11, a date after it).
// ...-http-date-only, further down, exercises the date on both sides.
await scenario(
  'anthropic.translate.429-retry-after-http-date',
  times(3, () => anthropicError(429, { 'retry-after-ms': '1000', 'retry-after': 'Mon, 16 Nov 2026 12:00:30 GMT' })),
  translateAnthropic(translationRequest()),
);
await scenario('anthropic.translate.400', [anthropicError(400)], translateAnthropic(translationRequest()));
await scenario('anthropic.translate.500', times(3, () => anthropicError(500, RETRY_MS)), translateAnthropic(translationRequest()));
await scenario('anthropic.translate.connection-failure', times(3, () => CONNECTION_FAILURE), translateAnthropic(translationRequest()));

// ---------------------------------------------- Anthropic: validateKey

const keyCheckOk = anthropicJson({
  model: models.ANTHROPIC_KEY_CHECK_MODEL,
  content: [{ type: 'text', text: 'H', citations: null }],
  stop: 'max_tokens',
  usage: { input: 8, output: 1, cacheRead: 0, cacheWrite: 0 },
});
const validateAnthropic = (key: string) => () => anthropic.validateKey(key);
await scenario('anthropic.validateKey.empty', [], validateAnthropic('  '));
await scenario('anthropic.validateKey.200', [keyCheckOk], validateAnthropic(ANTHROPIC_KEY));
await scenario('anthropic.validateKey.401', [anthropicError(401)], validateAnthropic(ANTHROPIC_KEY));
await scenario('anthropic.validateKey.403', [anthropicError(403)], validateAnthropic(ANTHROPIC_KEY));
await scenario('anthropic.validateKey.429', times(3, () => anthropicError(429, RETRY_MS)), validateAnthropic(ANTHROPIC_KEY));
await scenario('anthropic.validateKey.400', [anthropicError(400)], validateAnthropic(ANTHROPIC_KEY));
await scenario('anthropic.validateKey.connection-failure', times(3, () => CONNECTION_FAILURE), validateAnthropic(ANTHROPIC_KEY));
// FOUND_ISSUES 58: a server error is no verdict on the key (three answers: the SDK retries twice).
await scenario('anthropic.validateKey.500', times(3, () => anthropicError(500, RETRY_MS)), validateAnthropic(ANTHROPIC_KEY));
await scenario('anthropic.validateKey.529', times(3, () => anthropicError(529, RETRY_MS)), validateAnthropic(ANTHROPIC_KEY));

// --------------------------------------------------- Gemini: translate

const GEMINI_MODEL = models.GEMINI_DEFAULT_MODEL;
const translateGemini = (request: TranslationRequest) => (context: Context) => {
  const counted = context.onRequest;
  return gemini.translate(request, GEMINI_KEY, context.progress, () => counted('gemini'));
};
const geminiRequest = (overrides: Partial<TranslationRequest> = {}) =>
  translationRequest({ model: GEMINI_MODEL, ...overrides });

const geminiOk = () =>
  geminiStream([
    { text: SEGMENTS_ARRAY.slice(0, 30), usage: { prompt: 300, candidates: 10 } },
    { text: SEGMENTS_ARRAY.slice(30, 90), usage: { prompt: 300, candidates: 40, cached: 0 } },
    { text: SEGMENTS_ARRAY.slice(90), finishReason: 'STOP', usage: { prompt: 300, candidates: 75, cached: 0 } },
  ]);
const geminiTruncated = () =>
  geminiStream([
    { text: SEGMENTS_ARRAY.slice(0, 50), usage: { prompt: 300, candidates: 20 } },
    { text: SEGMENTS_ARRAY.slice(50, 70), finishReason: 'MAX_TOKENS', usage: { prompt: 300, candidates: 2048 } },
  ]);

await scenario('gemini.translate.success', [geminiOk()], translateGemini(studyCircleRequest(GEMINI_MODEL)));
await scenario('gemini.translate.max-tokens-then-success', [geminiTruncated(), geminiOk()], translateGemini(geminiRequest()));
await scenario('gemini.translate.max-tokens-twice', [geminiTruncated(), geminiTruncated()], translateGemini(geminiRequest()));
await scenario(
  'gemini.translate.safety',
  [geminiStream([{ text: '[', finishReason: 'SAFETY', usage: { prompt: 300, candidates: 1 } }])],
  translateGemini(geminiRequest()),
);
await scenario(
  'gemini.translate.malformed',
  [geminiStream([{ text: 'Not a JSON array at all.', finishReason: 'STOP', usage: { prompt: 300, candidates: 6 } }])],
  translateGemini(geminiRequest()),
);
await scenario(
  'gemini.translate.429-four-times-retry-after-0',
  times(4, () => ({ ...geminiError(429, 'Resource has been exhausted.', 'RESOURCE_EXHAUSTED'), headers: { 'content-type': 'application/json', 'retry-after': '0' } })),
  translateGemini(geminiRequest()),
);
await scenario(
  'gemini.translate.429-then-200',
  [geminiError(429, 'Resource has been exhausted.', 'RESOURCE_EXHAUSTED'), geminiOk()],
  translateGemini(geminiRequest()),
);
await scenario('gemini.translate.401', [geminiError(401, 'Request had invalid authentication credentials.', 'UNAUTHENTICATED')], translateGemini(geminiRequest()));
await scenario(
  'gemini.translate.400-api-key-not-valid',
  [geminiError(400, 'API key not valid. Please pass a valid API key.', 'INVALID_ARGUMENT')],
  translateGemini(geminiRequest()),
);
await scenario(
  'gemini.translate.400-model-not-found',
  [geminiError(400, 'models/gemini-q is not found for API version v1beta.', 'NOT_FOUND')],
  translateGemini(geminiRequest()),
);
// Three answers since lane B2: a 500 is retried twice before it is mapped.
await scenario(
  'gemini.translate.500-non-json',
  times(3, () => ({ status: 500, headers: { 'content-type': 'text/html' }, body: '<html>Synthetic 500</html>' })),
  translateGemini(geminiRequest()),
);
await scenario('gemini.translate.fetch-throws', [CONNECTION_FAILURE], translateGemini(geminiRequest()));
await scenario('gemini.translate.200-no-body', [{ status: 200, body: null }], translateGemini(geminiRequest()));

// ------------------------------------- Gemini: how a reply ends (the stops)
//
// Added with the change that names every finishReason, stops asking Gemini to
// echo the Arabic and keeps the whole segments of a reply that stops
// part-way. The passage is four synthetic sentences, so it is four numbered
// pieces (translation/sourceUnits.ts) and halves into two pieces each. The
// replies are in the new shape: each segment names the pieces it covers by
// `from` and `to`, and the app fills its Arabic in. "[ {" is the raw text the
// owner saw on the RECITATION failures; the cut fourth segment with no finish
// reason is the tablet's report.

const STOPS_TARGET =
  'الجملة الأولى للتجربة. الجملة الثانية للتجربة. الجملة الثالثة للتجربة. الجملة الرابعة للتجربة.';
const stopsRequest = () => geminiRequest({ targetText: STOPS_TARGET });
const piece = (from: number, to: number, english: string, type = 'prose') => ({ type, from, to, english });
/** A whole reply in the new shape, split across two chunks, then STOP. */
const piecesOk = (segments: unknown[], candidates = 40): Canned => {
  const text = JSON.stringify(segments);
  const cut = Math.floor(text.length / 2);
  return geminiStream([
    { text: text.slice(0, cut), usage: { prompt: 320, candidates: Math.floor(candidates / 2) } },
    { text: text.slice(cut), finishReason: 'STOP', usage: { prompt: 320, candidates } },
  ]);
};
const openBracket = (finishReason?: string): Canned =>
  geminiStream([{ text: '[ {', ...(finishReason ? { finishReason } : {}), usage: { prompt: 320, candidates: 2 } }]);
const FOUR = [
  piece(1, 1, 'The first sentence, for the test.'),
  piece(2, 2, 'The second sentence, for the test.'),
  piece(3, 3, 'The third sentence, for the test.'),
  piece(4, 4, 'The fourth sentence, for the test.'),
];
const HALF = [piece(1, 1, 'One half, its first sentence.'), piece(2, 2, 'One half, its second sentence.')];

await scenario('gemini.translate.pieces', [piecesOk([...FOUR.slice(0, 2), piece(3, 4, '', 'quran')], 60)], translateGemini(stopsRequest()));

// Quotations get pieces of their own, so a ḥadīth in "…" or ((…)) no longer
// shares one with the commentary after it (translation/sourceUnits.ts). Six
// pieces: قال الشيخ: | "متن…" | والمراد… | ثم قال: | ((متن ثان…)) | رواه مسلم.
const QUOTED_TARGET =
  'قال الشيخ: "متن للتجربة" والمراد به شيء آخر. ثم قال: ((متن ثان للتجربة)) رواه مسلم.';
const quotedRequest = () => geminiRequest({ targetText: QUOTED_TARGET });
await scenario(
  'gemini.translate.quoted-matn-pieces',
  [piecesOk([
    piece(1, 1, 'The shaykh said:'),
    piece(2, 2, '', 'hadith'),
    piece(3, 4, 'What is meant by it is something else. Then he said:'),
    piece(5, 6, '', 'hadith'),
  ])],
  translateGemini(quotedRequest()),
);
// The owner's card: an extra segment early on keeps the numbers in order but
// one piece late, and only the overflow at the end shows it. The clamp still
// fills the Arabic in; the segment now says why it may be wrong.
await scenario(
  'gemini.translate.numbers-run-past-the-end',
  [piecesOk([...FOUR, piece(5, 5, 'A fifth segment for a passage of four pieces.')])],
  translateGemini(stopsRequest()),
);
// A ḥadīth segment whose range takes in the commentary after the quotation.
// The provider passes it on unchanged, Arabic filled in from pieces 2–3: the
// note explaining it belongs to the ḥadīth lookup, and only when the lookup
// fails (retrieval/quotationOverrun.ts), so it is not recorded here.
await scenario(
  'gemini.translate.hadith-range-runs-on',
  [piecesOk([
    piece(1, 1, 'The shaykh said:'),
    piece(2, 3, '', 'hadith'),
    piece(4, 4, 'Then he said:'),
    piece(5, 6, '', 'hadith'),
  ])],
  translateGemini(quotedRequest()),
);
await scenario('gemini.translate.recitation-then-halves', [openBracket('RECITATION'), piecesOk(HALF), piecesOk(HALF)], translateGemini(stopsRequest()));
await scenario('gemini.translate.recitation-after-two-segments', [
  geminiStream([{ text: `${JSON.stringify(FOUR.slice(0, 2)).slice(0, -1)}, {"type":"prose","from":3`, finishReason: 'RECITATION', usage: { prompt: 320, candidates: 30 } }]),
  piecesOk([piece(1, 1, 'The third, sent alone.')]),
  piecesOk([piece(1, 1, 'The fourth, sent alone.')]),
], translateGemini(stopsRequest()));
await scenario('gemini.translate.recitation-again-in-second-half', [openBracket('RECITATION'), piecesOk(HALF), openBracket('RECITATION')], translateGemini(stopsRequest()));
await scenario('gemini.translate.recitation-again-in-first-half', [openBracket('RECITATION'), openBracket('RECITATION')], translateGemini(stopsRequest()));
await scenario('gemini.translate.recitation-one-word', [openBracket('RECITATION')], translateGemini(geminiRequest({ targetText: 'كلمة' })));
await scenario('gemini.translate.open-bracket-no-finish-reason', [openBracket()], translateGemini(stopsRequest()));
await scenario('gemini.translate.open-bracket-stop', [openBracket('STOP')], translateGemini(stopsRequest()));
await scenario(
  'gemini.translate.cut-mid-segment-no-finish-reason',
  [geminiStream([
    { text: JSON.stringify(FOUR.slice(0, 2)).slice(0, -1), usage: { prompt: 320, candidates: 20 } },
    { text: `,${JSON.stringify(FOUR[2])},{"type":"prose","from":4,"to":4,"english":"The fourth sen`, usage: { prompt: 320, candidates: 35 } },
  ])],
  translateGemini(stopsRequest()),
);
// The same two whole segments, then the connection drops a few bytes into
// the second chunk: the read throws (the `network` path), not a clean end.
const twoThenDrop = geminiStream([
  { text: JSON.stringify(FOUR.slice(0, 2)).slice(0, -1), usage: { prompt: 320, candidates: 20 } },
  { text: `,${JSON.stringify(FOUR.slice(2)).slice(1)}`, finishReason: 'STOP', usage: { prompt: 320, candidates: 40 } },
]) as Extract<Canned, { status: number }>;
const firstLineBytes = new TextEncoder().encode(String(twoThenDrop.body).split('\r\n\r\n')[0]).length + 4;
// `dropped` is declared further down, with the other body drops.
await scenario(
  'gemini.translate.cut-mid-segment-body-drop',
  [{ ...twoThenDrop, dropAfterBytes: firstLineBytes + 30 }],
  translateGemini(stopsRequest()),
);
await scenario(
  'gemini.translate.max-tokens-twice-after-segments',
  times(2, () => geminiStream([{ text: `${JSON.stringify(FOUR.slice(0, 3)).slice(0, -1)},{"type":"pro`, finishReason: 'MAX_TOKENS', usage: { prompt: 320, candidates: 2048 } }])),
  translateGemini(stopsRequest()),
);
await scenario(
  'gemini.translate.stop-without-closing-bracket',
  [geminiStream([{ text: JSON.stringify(FOUR).slice(0, -1), finishReason: 'STOP', usage: { prompt: 320, candidates: 50 } }])],
  translateGemini(stopsRequest()),
);
// STOP, but the array broke off after two of the four: partial, and its
// message does not call the kept segments "no structured output".
await scenario(
  'gemini.translate.stop-unclosed-after-two',
  [geminiStream([{ text: `${JSON.stringify(FOUR.slice(0, 2)).slice(0, -1)},{"type":"prose","from":3`, finishReason: 'STOP', usage: { prompt: 320, candidates: 30 } }])],
  translateGemini(stopsRequest()),
);
for (const reason of ['OTHER', 'BLOCKLIST', 'SPII', 'LANGUAGE', 'MALFORMED_RESPONSE', 'CONTINUATION', 'A_REASON_FROM_THE_FUTURE']) {
  await scenario(`gemini.translate.finish-${reason.toLowerCase().replace(/_/g, '-')}`, [openBracket(reason)], translateGemini(stopsRequest()));
}
await scenario(
  'gemini.translate.second-half-429',
  [openBracket('RECITATION'), piecesOk(HALF), ...times(4, () => ({ ...geminiError(429, 'Resource has been exhausted.', 'RESOURCE_EXHAUSTED'), headers: { 'content-type': 'application/json', 'retry-after': '0' } }))],
  translateGemini(stopsRequest()),
);
// FOUND_ISSUES 101: the first half after a RECITATION split fails before any
// whole segment came back. A rate limit is an error the fallback chain steps
// over, so, as before 101, no text is put on it (the review of 101: text on
// it would stop the chain asking the next model).
await scenario(
  'gemini.translate.recitation-then-first-half-429',
  [openBracket('RECITATION'), ...times(4, () => ({ ...geminiError(429, 'Resource has been exhausted.', 'RESOURCE_EXHAUSTED'), headers: { 'content-type': 'application/json', 'retry-after': '0' } }))],
  translateGemini(stopsRequest()),
);
// The same with an error the chain does not act on (a request refused as
// invalid): the RECITATION reply's text stays on the error, so the failed
// card shows it (FOUND_ISSUES 101).
await scenario(
  'gemini.translate.recitation-then-first-half-400',
  [openBracket('RECITATION'), geminiError(400, 'Request contains an invalid argument.', 'INVALID_ARGUMENT')],
  translateGemini(stopsRequest()),
);

// ------------------------------------------------- Gemini: validateKey

const validateGemini = (key: string) => () => gemini.validateKey(key);
const geminiModelsList: Canned = {
  status: 200,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ models: [{ name: 'models/gemini-3.7-flash' }] }),
};
await scenario('gemini.validateKey.empty', [], validateGemini(''));
await scenario('gemini.validateKey.200', [geminiModelsList], validateGemini(GEMINI_KEY));
await scenario('gemini.validateKey.400', [geminiError(400, 'API key not valid.', 'INVALID_ARGUMENT')], validateGemini(GEMINI_KEY));
await scenario('gemini.validateKey.401', [geminiError(401, 'Unauthenticated.', 'UNAUTHENTICATED')], validateGemini(GEMINI_KEY));
await scenario('gemini.validateKey.403', [geminiError(403, 'Permission denied.', 'PERMISSION_DENIED')], validateGemini(GEMINI_KEY));
await scenario('gemini.validateKey.500', [geminiError(500, 'Internal error.', 'INTERNAL')], validateGemini(GEMINI_KEY));
await scenario('gemini.validateKey.fetch-throws', [CONNECTION_FAILURE], validateGemini(GEMINI_KEY));

/// ------------------------------------------------------ Sources and Explain
//
// Sources and Explain (the owner's order "Split Explain into a free Sources
// and a paid Explain", 2026-12-02). A Sources search asks no model: it sends
// only the requests the library sources are sent — Shamela's MCP server
// (retrieval/library/shamelaMcp.ts) and turath.io (turath.ts) — and the
// quotes are sliced by the app (sourceQuotes.ts). What it may ask of a model,
// each only on a tap: Suggest terms and a quote's Translate, one Gemini
// Flash-Lite request each (translation/sources.ts), and Explain, one Claude
// request over the card's quotes (translation/explain.ts). Everything a
// source returns is synthetic: invented Arabic, invented book ids (9000x), no
// book text. The user's own books are a stub source with one page, since they
// send no request. Scripture is cut by a stub too (`cutWithVerse`): the real
// cut needs the bundled muṣḥaf, and check V runs it.
//
// Until that order Explain made three Claude requests (search terms, the
// explanation with its picked passages, the passages' translation), recorded
// here as explain.*; the search half of those scenarios is sources.* now, and
// the explanation half explain.*.

const { ShamelaMcpSource } = await import('../src/retrieval/library/shamelaMcp');
const { SEEDED_RESEARCH_PROFILES } = await import('../src/retrieval/library/researchProfiles');
const { gatherSources } = await import('../src/retrieval/library/research');
const { quotesFromPages } = await import('../src/retrieval/library/sourceQuotes');
const { suggestTerms, translateQuote } = await import('../src/translation/sources');
type ResearchProfile = import('../src/types').ResearchProfile;
type SourceQuote = import('../src/types').SourceQuote;
type LibrarySource = import('../src/retrieval/library/LibrarySource').LibrarySource;
type PassagePieces = import('../src/translation/sources').PassagePieces;
const profileNamed = (name: string): ResearchProfile => SEEDED_RESEARCH_PROFILES.find((profile) => profile.name === name)!;
const OWN_ONLY: ResearchProfile = { ...profileNamed('Ḥadīth commentary'), id: 'q-own-only', name: 'Own books only', sources: ['own-books'] };

/** The HttpClient the app hands its online sources, minus the proxy: Q records what reaches the wire. */
const directHttp = {
  // HttpClient.head is the fast import's alone; no Sources call sends one.
  head: async () => {
    throw new Error('no HEAD in check Q');
  },
  // turath.io's source reads with GET; Shamela's MCP server only POSTs.
  get: async (url: string, options: { headers?: Record<string, string> } = {}) => {
    const response = await fetch(url, { method: 'GET', headers: options.headers });
    const headers: Record<string, string> = {};
    response.headers.forEach((value, name) => {
      headers[name] = value;
    });
    return { status: response.status, ok: response.ok, body: await response.text(), headers };
  },
  post: async (url: string, body: string, options: { headers?: Record<string, string> } = {}) => {
    const response = await fetch(url, { method: 'POST', headers: options.headers, body });
    const headers: Record<string, string> = {};
    response.headers.forEach((value, name) => {
      headers[name] = value;
    });
    return { status: response.status, ok: response.ok, body: await response.text(), headers };
  },
};

const OWN_REF = {
  sourceId: 'own-books' as const,
  bookId: 90001,
  pageId: 12,
  bookTitle: 'كتاب تجريبي',
  author: 'مؤلف تجريبي',
  volume: 1,
  printPage: 12,
  url: 'https://shamela.ws/book/90001/12',
  field: 'body' as const,
  localBookId: 'shamela-90001',
};
const OWN_PAGE = 'هذه صفحة مصنوعة للفحص. وفيها معنى المثال القصير مشروحا بكلام مصنوع. وجملة ثالثة لا شأن لها.';
const ownBooksStub = (found = true): LibrarySource => ({
  id: 'own-books',
  label: 'your books',
  // As OwnBooksSource: on this device, so always searched and never the
  // online source the others take over from (research.ts).
  local: true,
  search: async () => ({ hits: found ? [{ ref: OWN_REF, snippet: '' }] : [] }),
  openPages: async () => (found ? [{ ref: OWN_REF, body: OWN_PAGE, footnotes: null }] : []),
});

/** A JSON-RPC answer to whichever request it meets, its id echoed. */
const mcpResult = (result: unknown): Queued => ({
  answer: (request) => ({
    status: 200,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: (JSON.parse(request.body ?? '{}') as { id?: number }).id ?? null, result }),
  }),
});
const mcpTool = (structured: unknown): Queued =>
  mcpResult({ content: [{ type: 'text', text: JSON.stringify(structured) }], structuredContent: structured, isError: false });
const MCP_INIT = mcpResult({ protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'q-shamela', version: '0' } });
const MCP_ACCEPTED: Canned = { status: 202, body: null };
const SHAMELA_HIT = {
  book_id: 90002,
  page_id: 7,
  title: 'شرح تجريبي',
  author: 'شارح تجريبي',
  citation: { markdown: '[شرح تجريبي (٢/ ٧٠)](https://shamela.ws/book/90002/7)' },
  preview: 'معاينة مصنوعة لا تقتبس.',
};
const MCP_SCOPED = mcpTool({ notice: 'synthetic', results: [SHAMELA_HIT] });
const MCP_FIND = mcpTool({ notice: 'synthetic', layers: [{ key: 'main', results: [SHAMELA_HIT] }, { key: 'secondary', results: [] }] });
const SHAMELA_BODY = 'متن شرح مصنوع للفحص. ومعنى المثال القصير عند الشارح كذا وكذا. وتمام الكلام هنا.';
const SHAMELA_NOTE = '(١) حاشية مصنوعة للمحقق على المثال القصير. ولا تنسب إلى الشارح.';
const MCP_OPEN = mcpTool({
  sources: [
    { book_id: 90002, page_id: 7, text: SHAMELA_BODY, citation: SHAMELA_HIT.citation, navigation: { previous_page_id: 6, next_page_id: 8 } },
    { book_id: 90002, page_id: 7, text: SHAMELA_NOTE, field: 'footnotes', citation: SHAMELA_HIT.citation, navigation: { previous_page_id: 6, next_page_id: 8 } },
  ],
});
const MCP_LIMITED: Canned = { status: 429, headers: { 'retry-after': '2' }, body: '' };

/** The phrases a user confirmed: the first stands on every synthetic page, the second on the own page only. */
const TERMS = ['المثال القصير', 'معنى المثال'];

/** A Sources search, as useSources runs it: the sources gathered, the quotes sliced. No model. */
const search =
  (options: { profile?: ResearchProfile; shamela?: boolean; ownFound?: boolean; turath?: boolean } = {}) =>
  async () => {
    const sources = new Map<'own-books' | 'turath' | 'shamela-mcp', LibrarySource>([['own-books', ownBooksStub(options.ownFound ?? true)]]);
    if (options.turath) {
      forgetTurathSession();
      sources.set('turath', new TurathSource(directHttp, noWait));
    }
    if (options.shamela) sources.set('shamela-mcp', new ShamelaMcpSource(directHttp));
    const gathered = await gatherSources({ profile: options.profile ?? OWN_ONLY, sources, terms: TERMS, author: 'مؤلف تجريبي', citations: [] });
    const { quotes, pagesWithoutQuote } = quotesFromPages(gathered.pages, TERMS);
    return { quotes, pagesWithoutQuote, notes: gathered.notes, totals: gathered.totals };
  };
const resultOf = (id: string) =>
  (record.find((candidate) => candidate.id === id)?.outcome as {
    result?: { quotes?: SourceQuote[]; notes?: string[]; totals?: { sourceId: string; term: string; count: number }[] };
  } | undefined)?.result;

// turath.io (the owner's order "Add turath to Explain", 2026-12-01): the
// seeded order asks it before Shamela. Its answers are synthetic like
// Shamela's: invented Arabic, an invented book id (90003). Its source keeps
// to two requests a second; here its clock never sleeps (check V runs the
// pace), and its session memory is cleared before each scenario.
const { TurathSource, forgetTurathSession } = await import('../src/retrieval/library/turath');
const noWait = { now: () => 0, sleep: async () => undefined };
const TURATH_META = JSON.stringify({ page_id: 5, page: 50, vol: '1', book_name: 'شرح تركي مصنوع', author_name: 'شارح مصنوع', headings: [] });
const TURATH_SEARCH: Canned = {
  status: 200,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ count: 1, data: [{ book_id: 90003, cat_id: 7, author_id: 1, meta: TURATH_META, snip: '<em>معنى</em> <em>المثال</em> عند الشارح', text: '' }] }),
};
const TURATH_PAGE: Canned = {
  status: 200,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    meta: TURATH_META,
    text: 'متن مصنوع للفحص من تراث. ومعنى المثال القصير عند الشارح ﵀ كذا وكذا.\n_________\n(^١) حاشية مصنوعة للمحقق على المثال القصير. ولا تنسب إلى الشارح.',
  }),
};
const TURATH_LIMITED: Canned = { status: 429, headers: { 'retry-after': '1' }, body: '' };
const TURATH_REF_URL = 'https://shamela.ws/book/90003/5';

// The owner's three profiles: Same author first (find_scoped on the author,
// then the library-wide find), Ḥadīth commentary (find, category 7), Ḥanafī
// fiqh (find, category 14). Each: Shamela's handshake and searches, one
// open_many for the page's body and footnotes. No model request.
await scenario('sources.profile.same-author', [MCP_INIT, MCP_ACCEPTED, MCP_SCOPED, MCP_FIND, MCP_OPEN], search({ profile: profileNamed('Same author first'), shamela: true }));
await scenario('sources.profile.hadith-commentary', [MCP_INIT, MCP_ACCEPTED, MCP_FIND, MCP_OPEN], search({ profile: profileNamed('Ḥadīth commentary'), shamela: true }));
await scenario('sources.profile.hanafi-fiqh', [MCP_INIT, MCP_ACCEPTED, MCP_FIND, MCP_OPEN], search({ profile: profileNamed('Ḥanafī fiqh'), shamela: true }));
/** Asserted, not only recorded: the quotes, their references the sources', the footnote the editor's. */
function expectQuotes(id: string): void {
  const quotes = resultOf(id)?.quotes ?? [];
  if (quotes.length !== 3) return harnessFail(id, `${quotes.length} quotes, 3 expected`);
  if (JSON.stringify(quotes[0].ref) !== JSON.stringify(OWN_REF)) harnessFail(id, 'the own quote\'s reference is not the source\'s');
  if (quotes.map((quote) => quote.number).join() !== '1,2,3') harnessFail(id, 'the quotes are not numbered 1, 2, 3');
  if (quotes[2].ref.url !== 'https://shamela.ws/book/90002/7' || quotes[2].ref.field !== 'footnotes' || quotes[2].speaker !== 'editor') {
    harnessFail(id, 'the footnote quote is not the editor\'s, or its reference is not Shamela\'s');
  }
  if (quotes.some((quote) => quote.translation !== undefined)) harnessFail(id, 'a quote translated before anyone asked');
}
for (const id of ['sources.profile.same-author', 'sources.profile.hadith-commentary', 'sources.profile.hanafi-fiqh']) expectQuotes(id);

// Shamela limiting: the one retry after the wait it asks for, then the card
// says so and goes on with the own page alone.
await scenario('sources.shamela-rate-limited', [MCP_INIT, MCP_ACCEPTED, MCP_LIMITED, MCP_LIMITED], search({ profile: profileNamed('Ḥadīth commentary'), shamela: true }));
// Shamela out of reach: no retry, a note, the own page alone.
await scenario('sources.shamela-unreachable', [CONNECTION_FAILURE], search({ profile: profileNamed('Ḥadīth commentary'), shamela: true }));
// Ḥadīth commentary with all three: one search per phrase on turath
// (category 7), its page opened with its footnotes, and Shamela never asked.
await scenario('sources.turath', [TURATH_SEARCH, TURATH_SEARCH, TURATH_PAGE], search({ profile: profileNamed('Ḥadīth commentary'), turath: true, shamela: true }));
// turath limiting twice: its one retry after the second it asks, then Shamela
// takes over and the card says so.
await scenario(
  'sources.turath-limited-handover',
  [TURATH_LIMITED, TURATH_LIMITED, MCP_INIT, MCP_ACCEPTED, MCP_FIND, MCP_OPEN],
  search({ profile: profileNamed('Ḥadīth commentary'), turath: true, shamela: true }),
);
{
  const turathRun = resultOf('sources.turath');
  const turathNote = turathRun?.quotes?.find((quote) => quote.ref.sourceId === 'turath' && quote.ref.field === 'footnotes');
  if (!turathNote || turathNote.ref.url !== TURATH_REF_URL || turathNote.speaker !== 'editor') {
    harnessFail('sources.turath', 'no turath footnote quote that is the editor\'s, credited to turath and linked to shamela.ws');
  }
  if ((turathRun?.notes ?? []).length !== 0) harnessFail('sources.turath', `notes where none were due: ${turathRun?.notes?.join(' | ')}`);
  if (JSON.stringify(turathRun?.totals) !== JSON.stringify(TERMS.map((term) => ({ sourceId: 'turath', term, count: 1 })))) {
    harnessFail('sources.turath', `turath's own counts are not the card's totals: ${JSON.stringify(turathRun?.totals)}`);
  }
  const handed = resultOf('sources.turath-limited-handover');
  if (JSON.stringify(handed?.notes) !== JSON.stringify(['Turath.io limited requests while searching; retried once, then continued with Shamela.'])) {
    harnessFail('sources.turath-limited-handover', `the card does not say turath was limited and Shamela took over: ${handed?.notes?.join(' | ')}`);
  }
  if (!handed?.quotes?.some((quote) => quote.ref.sourceId === 'shamela-mcp')) harnessFail('sources.turath-limited-handover', 'no quote from Shamela');
}
// Nothing found anywhere: no request, no quote.
await scenario('sources.nothing-found', [], search({ ownFound: false }));

// "Suggest terms": one Gemini Flash-Lite request, and the phrases it wrote.
// The owner's Q for this change, with "Translate" and "Explain" below.
const geminiJsonReply = (json: string, usage = { promptTokenCount: 412, candidatesTokenCount: 38 }): Canned => ({
  status: 200,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ candidates: [{ content: { parts: [{ text: json }], role: 'model' }, finishReason: 'STOP' }], usageMetadata: usage }),
});
await scenario(
  'sources.suggest-terms',
  [geminiJsonReply(JSON.stringify({ terms: ['المثال القصير', 'معنى المثال', 'المثال هو'] }))],
  (context) => {
    const counted = context.onRequest;
    return suggestTerms({ apiKey: GEMINI_KEY, selection: 'مثال قصير', context: TARGET, profile: profileNamed('Ḥadīth commentary'), onRequest: () => counted('gemini') });
  },
);
await scenario('sources.suggest-terms.401', [geminiError(401, 'Request had invalid authentication credentials.', 'UNAUTHENTICATED')], (context) => {
  const counted = context.onRequest;
  return suggestTerms({ apiKey: GEMINI_KEY, selection: 'مثال قصير', context: TARGET, profile: profileNamed('Ḥadīth commentary'), onRequest: () => counted('gemini') });
});

// "Translate" on one quote: the cut first (a stub here: a verse, then prose),
// and only the prose sent, in one Gemini Flash-Lite request.
const VERSE_IN_QUOTE = 'اللَّهُ لَا إِلَٰهَ إِلَّا هُوَ الْحَيُّ الْقَيُّومُ';
const cutWithVerse = async (arabic: string): Promise<PassagePieces> => ({
  segments: [
    { type: 'quran', arabic: VERSE_IN_QUOTE, english: 'Allah! There is no god except Him, the Ever-Living, All-Sustaining.', source: 'quran.com', reference: '2:255', note: 'English: Dr. Mustafa Khattab, The Clear Qurʾān (bundled).' },
    { type: 'prose', arabic, english: '' },
  ],
  prose: [{ slot: 1, text: arabic }],
});
const translateOne = (context: Context) => {
  const counted = context.onRequest;
  return translateQuote({ apiKey: GEMINI_KEY, arabic: 'وفيها معنى المثال القصير مشروحا بكلام مصنوع.', cut: cutWithVerse, onRequest: () => counted('gemini') });
};
await scenario('sources.translate-quote', [geminiJsonReply(JSON.stringify({ translations: ['And in it, the meaning of the short example, explained in made-up words.'] }), { promptTokenCount: 236, candidatesTokenCount: 27 })], translateOne);
await scenario('sources.translate-quote.503', [geminiError(503, 'The model is overloaded.', 'UNAVAILABLE')], translateOne);
{
  const entry = record.find((candidate) => candidate.id === 'sources.translate-quote');
  const requests = (entry?.requests ?? []) as { body: string | null }[];
  if (requests.length !== 1) harnessFail('sources.translate-quote', `${requests.length} requests, 1 expected`);
  if ((requests[0]?.body ?? '').includes('الْقَيُّومُ')) harnessFail('sources.translate-quote', 'the verse was sent to Gemini');
  const result = (entry?.outcome as { result?: { status?: string; segments?: { english: string; source?: string }[] } } | undefined)?.result;
  if (result?.status !== 'complete' || result.segments?.[0].source !== 'quran.com' || result.segments?.[1].source !== 'model') {
    harnessFail('sources.translate-quote', 'the verse is not the muṣḥaf\'s and the prose the model\'s');
  }
}

// "Explain": one Claude request, the selection and the card's quotes numbered.
const QUOTES: SourceQuote[] = [
  { number: 1, ref: OWN_REF, arabic: 'وفيها معنى المثال القصير مشروحا بكلام مصنوع.', speaker: 'author', term: TERMS[0] },
  {
    number: 2,
    ref: { sourceId: 'shamela-mcp', bookId: 90002, pageId: 7, bookTitle: 'شرح تجريبي', author: 'شارح تجريبي', volume: 2, printPage: 70, url: 'https://shamela.ws/book/90002/7', field: 'footnotes' },
    arabic: '(١) حاشية مصنوعة للمحقق على المثال القصير.',
    speaker: 'editor',
    term: TERMS[0],
  },
];
const EXPLANATION_JSON = JSON.stringify({ explanation: 'A synthetic explanation for check Q [1], with the editor’s note [2].' });
const tool = (model: string, name: string, json: string, usage?: CannedUsage) =>
  anthropicStream({ model, blocks: [{ type: 'tool_use', id: `toolu_q_${name}`, name, deltas: pieces(json, 50) }], stop: 'tool_use', usage });
const explainTool = (model = SONNET, json = EXPLANATION_JSON, usage?: CannedUsage) => tool(model, 'emit_explanation', json, usage);
const explain =
  (options: { model?: string; quotes?: SourceQuote[] } = {}) =>
  (context: Context) => {
    const counted = context.onRequest;
    return explainQuotes({
      apiKey: ANTHROPIC_KEY,
      model: options.model ?? SONNET,
      selection: 'مثال قصير',
      quotes: options.quotes ?? QUOTES,
      profile: profileNamed('Ḥadīth commentary'),
      onRequest: () => counted('anthropic'),
    });
  };

await scenario('explain.tool-call', [explainTool()], explain());
await scenario('explain.opus', [explainTool(OPUS)], explain({ model: OPUS }));
// A model that cites quotes the card does not have, and writes references of
// its own beside the explanation, as JSON in text: the explanation alone is
// read, and every [n] that names no quote is removed and counted.
await scenario(
  'explain.cites-missing-quotes',
  [
    anthropicStream({
      model: SONNET,
      blocks: [
        {
          type: 'text',
          deltas: [
            '```json\n',
            JSON.stringify({
              explanation: 'As the commentary says [1], and «كتاب مزعوم ٣/ ٤٤» [3], with the editor [2, 7].',
              passages: [{ book: 'كتاب مزعوم', author: 'مؤلف مزعوم', volume: 3, page: 44, url: 'https://example.com/fake' }],
            }),
            '\n```',
          ],
        },
      ],
      stop: 'end_turn',
    }),
  ],
  explain(),
);
{
  const result = (record.find((candidate) => candidate.id === 'explain.cites-missing-quotes')?.outcome as { result?: { text?: string; removedCitations?: number } } | undefined)?.result;
  if (result?.removedCitations !== 2 || /\[3\]|7\]/.test(result.text ?? '') || !/\[1\]/.test(result.text ?? '') || !/\[2\]/.test(result.text ?? '')) {
    harnessFail('explain.cites-missing-quotes', `the [n] not on the card were not removed and counted: ${JSON.stringify(result)}`);
  }
}
// No quotes on the card: nothing is sent.
await scenario('explain.no-quotes', [], explain({ quotes: [] }));
await scenario(
  'explain.neither',
  [anthropicStream({ model: SONNET, blocks: [{ type: 'text', deltas: ['An explanation ', 'in prose only.'] }], stop: 'end_turn' })],
  explain(),
);
await scenario('explain.401', [anthropicError(401)], explain());
await scenario('explain.403', [anthropicError(403)], explain());
await scenario('explain.429', times(3, () => anthropicError(429, RETRY_MS)), explain());
await scenario('explain.500', times(3, () => anthropicError(500, RETRY_MS)), explain());
await scenario('explain.connection-failure', times(3, () => CONNECTION_FAILURE), explain());

// --------------------------------------------------------------- Gloss

const CACHED_GLOSS: WordGloss = {
  word: 'مثال',
  display: 'مِثَال',
  root: 'م ث ل',
  meaning: 'an example (cached)',
  note: null,
  isTechnicalTerm: false,
  model: models.ANTHROPIC_GLOSS_MODEL,
  createdAt: 1,
};

function gloss(options: { apiKey?: string; cached?: WordGloss; offline?: boolean } = {}) {
  const lookups: string[] = [];
  const stored: unknown[] = [];
  const storage = {
    getWordGloss: async (word: string) => {
      lookups.push(word);
      return options.cached;
    },
    putWordGloss: async (entry: WordGloss) => {
      stored.push(entry);
    },
  } as unknown as StorageAdapter;
  return {
    run: async () => {
      online = !options.offline;
      try {
        return await glossWord(storage, {
          apiKey: options.apiKey ?? ANTHROPIC_KEY,
          model: models.ANTHROPIC_GLOSS_MODEL,
          word: 'مِثَال',
          sentence: TARGET,
          blockType: 'hadith_matn',
        });
      } finally {
        online = true;
      }
    },
    extra: () => ({ storage: { lookups: [...lookups], stored: plain(stored) } }),
  };
}

const GLOSS_JSON = { word: 'مِثَال', root: 'م ث ل', meaning: 'an example', note: ' as used here ', isTechnicalTerm: false };
const glossTool = anthropicJson({
  model: models.ANTHROPIC_GLOSS_MODEL,
  content: [{ type: 'tool_use', id: 'toolu_q_gloss', name: 'emit_gloss', input: GLOSS_JSON }],
  stop: 'tool_use',
});

async function glossScenario(id: string, queue: Canned[], options: Parameters<typeof gloss>[0] = {}) {
  const g = gloss(options);
  await scenario(id, queue, g.run, g.extra);
}

await glossScenario('gloss.tool-call', [glossTool]);
await glossScenario('gloss.text-recovered', [
  anthropicJson({
    model: models.ANTHROPIC_GLOSS_MODEL,
    content: [{ type: 'text', text: `Here:\n${JSON.stringify({ ...GLOSS_JSON, isTechnicalTerm: true })}`, citations: null }],
    stop: 'end_turn',
  }),
]);
await glossScenario('gloss.parse', [
  anthropicJson({ model: models.ANTHROPIC_GLOSS_MODEL, content: [{ type: 'text', text: 'Just prose.', citations: null }], stop: 'end_turn' }),
]);
await glossScenario('gloss.cached', [], { cached: CACHED_GLOSS });
await glossScenario('gloss.offline', [], { offline: true });
await glossScenario('gloss.no-key', [], { apiKey: '' });
await glossScenario('gloss.401', [anthropicError(401)]);
await glossScenario('gloss.403', [anthropicError(403)]);
await glossScenario('gloss.429', times(3, () => anthropicError(429, RETRY_MS)));
await glossScenario('gloss.connection-failure', times(3, () => CONNECTION_FAILURE));

// ------------------------------------------------------------- Compile

const COMPILE_SOURCE: CompileSource = {
  ayahLabel: 'Synthetic 1:1',
  ayahKey: '1:1',
  arabic: 'نص تجريبي',
  english: 'A synthetic text.',
  englishAttribution: 'Check Q',
  tafsir: [{ name: 'Tafsir Q', coverage: '1:1', text: 'شرح تجريبي قصير.' }],
  similar: [{ label: '1:2', arabic: 'نص آخر', english: 'Another text.' }],
  topics: [{ name: 'Testing', description: 'A synthetic topic.' }],
  surah: { name: 'Q', text: 'A synthetic surah note.' },
};
const compile = (providerId: 'anthropic' | 'gemini', model: string) => () =>
  compileAyah({ providerId, model, apiKey: providerId === 'anthropic' ? ANTHROPIC_KEY : GEMINI_KEY, source: COMPILE_SOURCE });
const compiledAnthropic = anthropicJson({
  model: SONNET,
  content: [
    { type: 'text', text: '  A compiled account, ', citations: null },
    { type: 'text', text: 'in two blocks.  ', citations: null },
  ],
  stop: 'end_turn',
});
const compiledGemini = (text: string): Canned => ({
  status: 200,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    candidates: [{ content: { parts: [{ text }, { text: ' Second part. ' }], role: 'model' }, finishReason: 'STOP' }],
    usageMetadata: { promptTokenCount: 500, candidatesTokenCount: 60, cachedContentTokenCount: 4, totalTokenCount: 560 },
  }),
});

await scenario('compile.anthropic.success', [compiledAnthropic], compile('anthropic', SONNET));
await scenario('compile.anthropic.401', [anthropicError(401)], compile('anthropic', SONNET));
await scenario('compile.anthropic.403', [anthropicError(403)], compile('anthropic', SONNET));
await scenario('compile.anthropic.429', times(3, () => anthropicError(429, RETRY_MS)), compile('anthropic', SONNET));
await scenario('compile.anthropic.connection-failure', times(3, () => CONNECTION_FAILURE), compile('anthropic', SONNET));
await scenario('compile.gemini.success', [compiledGemini(' A compiled account.')], compile('gemini', GEMINI_MODEL));
await scenario('compile.gemini.401', [geminiError(401, 'Unauthenticated.', 'UNAUTHENTICATED')], compile('gemini', GEMINI_MODEL));
await scenario('compile.gemini.403', [geminiError(403, 'Permission denied.', 'PERMISSION_DENIED')], compile('gemini', GEMINI_MODEL));
await scenario('compile.gemini.429', [geminiError(429, 'Resource has been exhausted.', 'RESOURCE_EXHAUSTED')], compile('gemini', GEMINI_MODEL));
await scenario('compile.gemini.500', [geminiError(500, 'Internal error.', 'INTERNAL')], compile('gemini', GEMINI_MODEL));
await scenario('compile.gemini.fetch-throws', [CONNECTION_FAILURE], compile('gemini', GEMINI_MODEL));
await scenario(
  'compile.gemini.empty-text',
  [
    {
      status: 200,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ candidates: [{ content: { parts: [{ text: '   ' }] } }] }),
    },
  ],
  compile('gemini', GEMINI_MODEL),
);

// ------------------------------- added after the step 3a review (gaps)
//
// Each group below covers a path a later Phase 3 step moves that the scenarios
// above did not reach. They run after every scenario above, so the message ids
// (msg_q…) and everything else those scenarios record are unchanged by them.

/** Different, non-zero cache counts per turn, so a merge that drops, swaps or keeps only the last shows in usage and cost. */
const TURN_USAGE = [
  { input: 1103, output: 211, cacheRead: 0, cacheWrite: 4409 },
  { input: 1301, output: 307, cacheRead: 4409, cacheWrite: 613 },
  { input: 1709, output: 419, cacheRead: 5011, cacheWrite: 823 },
  { input: 1907, output: 503, cacheRead: 5821, cacheWrite: 1031 },
];
const STRUCTURE_USAGE = { input: 907, output: 1201, cacheRead: 2003, cacheWrite: 3203 };
const RETRY_USAGE = { input: 911, output: 2399, cacheRead: 3203, cacheWrite: 17 };

/** One research turn with a search call and its result, ending as `stop`. */
function researchTurn(model: string, turn: number, stop: string, usage: CannedUsage = TURN_USAGE[turn]): Canned {
  const toolId = `srvtoolu_q_turn${turn}`;
  return anthropicStream({
    model,
    blocks: [
      { type: 'text', deltas: [`Turn ${turn + 1}: `, 'searching.'] },
      { type: 'server_tool_use', id: toolId, name: 'web_search', deltas: ['{"query":', `"turn ${turn + 1}"}`] },
      {
        type: 'web_search_tool_result',
        block: {
          type: 'web_search_tool_result',
          tool_use_id: toolId,
          content: [
            { type: 'web_search_result', url: `https://example.org/q${turn + 1}`, title: 'Example', encrypted_content: 'eq', page_age: null },
          ],
        },
      },
    ],
    stop,
    usage,
  });
}

function emitToolWithUsage(model: string, usage: CannedUsage, stop = 'tool_use'): Canned {
  return anthropicStream({
    model,
    blocks: [{ type: 'tool_use', id: 'toolu_q_emit', name: 'emit_translation', deltas: pieces(SEGMENTS_JSON, 40) }],
    stop,
    usage,
  });
}

// (a) for 3g's shared addUsage: summed usage across turns, cache counts included.
await scenario(
  'anthropic.translate.dig-deeper-cache-usage',
  [researchTurn(SONNET, 0, 'pause_turn'), researchTurn(SONNET, 1, 'end_turn'), emitToolWithUsage(SONNET, STRUCTURE_USAGE)],
  translateAnthropic(translationRequest({ allowExternalLookup: true })),
);
await scenario(
  'anthropic.translate.max-tokens-then-success-cache-usage',
  [emitToolWithUsage(SONNET, RETRY_USAGE, 'max_tokens'), emitToolWithUsage(SONNET, STRUCTURE_USAGE)],
  translateAnthropic(translationRequest()),
);
await scenario(
  'explain.cache-usage',
  // Explain's one request with cache counts of its own. (Until 2026-12-02 it
  // was three requests, each with its own counts, so keeping only the last
  // request's would show; the sum across two replies is still exercised by
  // explain.thinks-past-the-first-limit.)
  [explainTool(SONNET, EXPLANATION_JSON, STRUCTURE_USAGE)],
  explain(),
);

// (c) for 3h: four pause_turns use up the research turns at both sites; the
// fifth request is the structuring pass, with the notes of all four turns.
await scenario(
  'anthropic.translate.research-out-of-turns',
  [...[0, 1, 2, 3].map((turn) => researchTurn(SONNET, turn, 'pause_turn')), emitToolWithUsage(SONNET, STRUCTURE_USAGE)],
  translateAnthropic(translationRequest({ allowExternalLookup: true })),
);

// (b) for 3e: the error mappings' last branch. A connection that drops after
// the headers is the realistic input. For a streamed call (translate,
// Explain) MessageStream wraps the body's TypeError in a plain AnthropicError
// (lib/MessageStream.mjs, _MessageStream_handleError), which is no APIError
// subclass, with the TypeError as its cause. For messages.create
// (validateKey, gloss, compile) response.json() rejects with the TypeError
// itself; in validateKey that is the `throw toTranslationError(error)` line.
// Both landed in the last branch as kind 'api', and Gemini translate and
// compile did not catch a body read error at all. Since FOUND_ISSUES 14 every
// one of them is kind 'network'.
const dropped = (canned: Canned, bytes: number): Canned => ({ ...(canned as Extract<Canned, { status: number }>), dropAfterBytes: bytes });
await scenario('anthropic.translate.body-drop', [dropped(emitTool(SONNET), 900)], translateAnthropic(translationRequest()));
await scenario(
  'anthropic.translate.empty-event-stream',
  [{ status: 200, headers: { 'content-type': 'text/event-stream', 'request-id': 'req_q_empty' }, body: '' }],
  translateAnthropic(translationRequest()),
);
await scenario(
  'anthropic.translate.stream-error-event',
  [
    {
      status: 200,
      headers: { 'content-type': 'text/event-stream', 'request-id': 'req_q_overloaded' },
      body: `event: error\ndata: ${JSON.stringify({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } })}\n\n`,
    },
  ],
  translateAnthropic(translationRequest()),
);
await scenario('anthropic.validateKey.body-drop', [dropped(keyCheckOk, 40)], validateAnthropic(ANTHROPIC_KEY));
await scenario('explain.body-drop', [dropped(explainTool(), 700)], explain());
await glossScenario('gloss.body-drop', [dropped(glossTool, 40)]);
await scenario('compile.anthropic.body-drop', [dropped(compiledAnthropic, 40)], compile('anthropic', SONNET));
await scenario('compile.gemini.body-drop', [dropped(compiledGemini(' A compiled account.'), 40)], compile('gemini', GEMINI_MODEL));
await scenario('gemini.translate.body-drop', [dropped(geminiOk(), 120)], translateGemini(geminiRequest()));

// (d) for 3i: Gemini's own backoff past the first wait, 403, and the two
// places Gemini reports blocked content.
const gemini429 = (retryAfter?: string): Canned => ({
  ...geminiError(429, 'Resource has been exhausted.', 'RESOURCE_EXHAUSTED'),
  headers: { 'content-type': 'application/json', ...(retryAfter === undefined ? {} : { 'retry-after': retryAfter }) },
});
await scenario('gemini.translate.429-four-times-no-retry-after', times(4, () => gemini429()), translateGemini(geminiRequest()));
await scenario(
  'gemini.translate.429-http-date-none-3-then-200',
  // An HTTP-date retry-after was NaN to the old readRetryAfter (Number()), so
  // it backed off as if none were sent. Since FOUND_ISSUES 11 the date is
  // read (retryAfterSeconds, Date.now pinned): 30 s, then 4000 ms, then the
  // 3 s asked for. Still four requests.
  [gemini429('Mon, 16 Nov 2026 12:00:30 GMT'), gemini429(), gemini429('3'), geminiOk()],
  translateGemini(geminiRequest()),
);
// FOUND_ISSUES 67: a wait up to 60 s is still waited for; a longer one, as a
// number or as a date far ahead, fails at once with the wait it asked for.
await scenario('gemini.translate.429-retry-after-30-then-200', [gemini429('30'), geminiOk()], translateGemini(geminiRequest()));
await scenario('gemini.translate.429-retry-after-120', [gemini429('120')], translateGemini(geminiRequest()));
await scenario('gemini.translate.429-retry-after-far-date', [gemini429('Mon, 16 Nov 2026 18:00:00 GMT')], translateGemini(geminiRequest()));
await scenario('gemini.translate.403', [geminiError(403, 'Permission denied.', 'PERMISSION_DENIED')], translateGemini(geminiRequest()));
await scenario(
  'gemini.translate.prohibited-content',
  [geminiStream([{ text: '[', finishReason: 'PROHIBITED_CONTENT', usage: { prompt: 300, candidates: 1 } }])],
  translateGemini(geminiRequest()),
);
await scenario(
  'gemini.translate.prompt-blocked',
  // A blocked prompt: no candidates, only promptFeedback.blockReason. Until
  // FOUND_ISSUES 14.4 GeminiProvider did not read it, so it ended as an empty
  // parse failure; it is a refusal naming the reason since.
  [
    {
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
      body: `data: ${JSON.stringify({
        promptFeedback: { blockReason: 'PROHIBITED_CONTENT' },
        usageMetadata: { promptTokenCount: 300, totalTokenCount: 300 },
      })}\r\n\r\n`,
      pieceBytes: 23,
    },
  ],
  translateGemini(geminiRequest()),
);

// (f) compile with a bad Gemini key, which Gemini reports as 400, not 401.
await scenario(
  'compile.gemini.400',
  [geminiError(400, 'API key not valid. Please pass a valid API key.', 'INVALID_ARGUMENT')],
  compile('gemini', GEMINI_MODEL),
);

// The SDK's HTTP-date branch (client.mjs retryRequest: Date.parse(header) -
// Date.now(), 30 000 ms with Date.now pinned). The older http-date scenario
// above also sends retry-after-ms, which the SDK reads first, so its Date.parse
// never runs; this one sends the date alone. The app's own reading was
// Number() of the header, NaN in both. Since FOUND_ISSUES 11 it reads the
// date, so this one reports 30 s; since 15.4 it reads retry-after-ms first, so
// the older one reports 1 s.
await scenario(
  'anthropic.translate.429-retry-after-http-date-only',
  times(3, () => anthropicError(429, { 'retry-after': 'Mon, 16 Nov 2026 12:00:30 GMT' })),
  translateAnthropic(translationRequest()),
);

// ------------------------- added after the second review (gaps 3e-3i)
//
// Like the group above, these run after every earlier scenario, so nothing
// those record (message ids included) moves.

// (3e) A 429 whose retry-after the app could not read: retry-after-ms alone
// (the SDK waits its 250 ms; the app read only retry-after, so it reported
// null until FOUND_ISSUES 15.4, and reports 0.25 s since), and no retry header
// at all (the SDK's own jittered backoff, Math.random pinned; still null).
await scenario(
  'anthropic.translate.429-retry-after-ms-only',
  times(3, () => anthropicError(429, RETRY_MS)),
  translateAnthropic(translationRequest()),
);
await scenario(
  'anthropic.translate.429-no-retry-headers',
  times(3, () => anthropicError(429)),
  translateAnthropic(translationRequest()),
);

// (3e) An in-stream error after the reply has started: message_start, a block
// and some deltas, then `event: error`. Once in the research pass, where the
// text deltas reach the progress callback before the error, and once in the
// structuring pass, part-way through the tool's arguments.
await scenario(
  'anthropic.translate.dig-deeper-stream-error-after-text',
  [
    anthropicStream({
      model: SONNET,
      blocks: [{ type: 'text', deltas: ['Looking up ', 'the example ', 'in the sources'] }],
      stop: 'end_turn',
      // message_start, content_block_start, three text deltas.
      errorAfterEvents: 5,
    }),
  ],
  translateAnthropic(translationRequest({ allowExternalLookup: true })),
);
await scenario(
  'anthropic.translate.stream-error-after-tool-deltas',
  [
    anthropicStream({
      model: SONNET,
      blocks: [{ type: 'tool_use', id: 'toolu_q_emit', name: 'emit_translation', deltas: pieces(SEGMENTS_JSON, 40) }],
      stop: 'tool_use',
      // message_start, content_block_start, three input_json deltas.
      errorAfterEvents: 5,
    }),
  ],
  translateAnthropic(translationRequest()),
);

// (3f) Several text blocks in one reply at every site that joins them. A reply
// with web search on comes back as text, server_tool_use, web_search_tool_result
// and then the answer in several text blocks; each site joins them with '\n'.
// The join shows in the next request's research notes (translate, Explain), in
// the result's raw (translate's text fallback) or in the parse error's raw
// (Explain's structuring pass, gloss), whose successful paths parse the JSON
// out and so would not show a changed separator.
function searchedTurn(model: string, toolId: string, before: string[], after: string[], stop: string): Canned {
  return anthropicStream({
    model,
    blocks: [
      ...before.map((text): AnthropicBlock => ({ type: 'text', deltas: [text] })),
      { type: 'server_tool_use', id: toolId, name: 'web_search', deltas: ['{"query":', '"example"}'] },
      {
        type: 'web_search_tool_result',
        block: {
          type: 'web_search_tool_result',
          tool_use_id: toolId,
          content: [
            { type: 'web_search_result', url: 'https://example.org/q', title: 'Example', encrypted_content: 'eq', page_age: null },
          ],
        },
      },
      ...after.map((text): AnthropicBlock => ({ type: 'text', deltas: pieces(text, 9) })),
    ],
    stop,
  });
}
await scenario(
  'anthropic.translate.dig-deeper-multi-text-blocks',
  [
    searchedTurn(SONNET, 'srvtoolu_q_multi1', ['Searching for the term.'], ['The first result says ', 'the example is synthetic.'], 'pause_turn'),
    anthropicStream({
      model: SONNET,
      blocks: [
        { type: 'text', deltas: ['One more note: '] },
        { type: 'text', deltas: ['nothing else ', 'to add.'] },
      ],
      stop: 'end_turn',
    }),
    emitTool(SONNET),
  ],
  translateAnthropic(translationRequest({ allowExternalLookup: true })),
);
await scenario(
  'anthropic.translate.text-fallback-multi-text-blocks',
  [
    anthropicStream({
      model: SONNET,
      blocks: [
        { type: 'text', deltas: ['Here is the translation ', 'as JSON.'] },
        { type: 'text', deltas: ['```json\n', SEGMENTS_ARRAY, '\n```'] },
      ],
      stop: 'end_turn',
    }),
  ],
  translateAnthropic(translationRequest()),
);
await scenario(
  'explain.multi-text-blocks',
  [
    anthropicStream({
      model: SONNET,
      blocks: [
        { type: 'text', deltas: ['The explanation ', 'is this.'] },
        { type: 'text', deltas: ['```json\n', EXPLANATION_JSON, '\n```'] },
      ],
      stop: 'end_turn',
    }),
  ],
  explain(),
);
await scenario(
  'explain.multi-text-blocks-neither',
  [
    anthropicStream({
      model: SONNET,
      blocks: [
        { type: 'text', deltas: ['No structured answer.'] },
        { type: 'text', deltas: ['Only prose ', 'here.'] },
      ],
      stop: 'end_turn',
    }),
  ],
  explain(),
);
await glossScenario('gloss.multi-text-blocks-parse', [
  anthropicJson({
    model: models.ANTHROPIC_GLOSS_MODEL,
    content: [
      { type: 'text', text: 'The word means ', citations: null },
      { type: 'text', text: 'an example, roughly.', citations: null },
    ],
    stop: 'end_turn',
  }),
]);

// (3g) Cache counts null or left out, so each site's `?? 0` is reached. A null
// adds as 0 in JavaScript (`0 + null`), so the null scenarios pin only what the
// fallback value is; the absent ones are what make a dropped `?? 0` show (NaN).
// Mixed with numeric turns, so the sum across turns still shows.
const NULL_CACHE: CannedUsage = { input: 1213, output: 307, cacheRead: null, cacheWrite: null };
const ABSENT_CACHE: CannedUsage = { input: 1229, output: 311, cacheRead: undefined, cacheWrite: undefined };
await scenario('anthropic.translate.cache-usage-null', [emitToolWithUsage(SONNET, NULL_CACHE)], translateAnthropic(translationRequest()));
await scenario('anthropic.translate.cache-usage-absent', [emitToolWithUsage(SONNET, ABSENT_CACHE)], translateAnthropic(translationRequest()));
await scenario(
  'anthropic.translate.dig-deeper-cache-usage-absent-then-numbers',
  [researchTurn(SONNET, 0, 'end_turn', ABSENT_CACHE), emitToolWithUsage(SONNET, STRUCTURE_USAGE)],
  translateAnthropic(translationRequest({ allowExternalLookup: true })),
);
// Explain's one request, with its cache counts null and then left out.
await scenario('explain.cache-usage-null', [explainTool(SONNET, EXPLANATION_JSON, NULL_CACHE)], explain());
await scenario('explain.cache-usage-absent', [explainTool(SONNET, EXPLANATION_JSON, ABSENT_CACHE)], explain());

// (3i) compile's Gemini call with a 200 whose body is not the JSON it expects:
// empty, and an HTML page (a captive portal, say). Until FOUND_ISSUES 15.1
// response.json() rejected with V8's SyntaxError, which compileWithGemini did
// not catch, so the message recorded was V8's own; since, the body is read as
// text and a failed parse is an `api` TranslationError with the body as raw.
await scenario(
  'compile.gemini.200-empty-body',
  [{ status: 200, headers: { 'content-type': 'application/json' }, body: '' }],
  compile('gemini', GEMINI_MODEL),
);
await scenario(
  'compile.gemini.200-non-json',
  [{ status: 200, headers: { 'content-type': 'text/html' }, body: '<html>Synthetic portal page</html>' }],
  compile('gemini', GEMINI_MODEL),
);

// ------------------------------ lane B2: busy models, retired models, fallback
//
// The owner's three cases (DECISIONS, lane B2): Gemini's 503 "high demand",
// Claude's 529, and a model closed to new keys. The 503 body is Gemini's
// documented UNAVAILABLE error with the message the owner saw; the 529 is
// Anthropic's documented overloaded_error; the retired-model body is the
// wording the API gave for earlier retired models (404 NOT_FOUND, "no longer
// available to new users"). None was captured from the services for this
// check, as with every canned answer here (see the header).

const HIGH_DEMAND =
  'This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.';
const gemini503 = () => geminiError(503, HIGH_DEMAND, 'UNAVAILABLE');
const geminiRetired = (model: string) =>
  geminiError(
    404,
    `This model models/${model} is no longer available to new users. Please update your code to use a newer model for the latest features and improvements.`,
    'NOT_FOUND',
  );
/** The SDK's two retries of a 529 and the first try, each with a short retry-after-ms. */
const claude529 = () => times(3, () => anthropicError(529, RETRY_MS));
const FLASH_LITE_3_5 = models.GEMINI_3_5_FLASH_LITE;
const FLASH_3_8 = models.GEMINI_3_8_FLASH;
const FLASH_3_6 = models.GEMINI_3_6_FLASH;
const HAIKU = models.CLAUDE_HAIKU_5_5;

// The Gemini provider alone: the retries before any fallback.
await scenario('gemini.translate.503-then-success', [gemini503(), geminiOk()], translateGemini(geminiRequest()));
await scenario('gemini.translate.500-then-success', [geminiError(500, 'Internal error encountered.', 'INTERNAL'), geminiOk()], translateGemini(geminiRequest()));
await scenario('gemini.translate.503-three-times', times(3, gemini503), translateGemini(geminiRequest()));
// Busy after the reply began, one whole segment already there: the same retries.
const midReply = () => geminiBusyMidReply([{ text: `[${JSON.stringify(piece(1, 1, 'The first sentence, for the test.'))}, {`, usage: { prompt: 320, candidates: 20 } }]);
await scenario('gemini.translate.busy-mid-reply-then-success', [midReply(), geminiOk()], translateGemini(geminiRequest()));
await scenario('gemini.translate.busy-mid-reply-three-times', times(3, midReply), translateGemini(geminiRequest()));
// After a RECITATION split, the second half busy partway through: no other model
// is asked, since the first half is kept, so its own first segment is kept too.
await scenario(
  'gemini.translate.second-half-busy-mid-reply',
  [openBracket('RECITATION'), piecesOk(HALF), ...times(3, midReply)],
  translateGemini(stopsRequest()),
);
await scenario('gemini.translate.busy-after-finish', [geminiBusyMidReply([{ text: JSON.stringify([piece(1, 1, 'The whole passage, for the test.')]), finishReason: 'STOP', usage: { prompt: 320, candidates: 20 } }])], translateGemini(geminiRequest()));
await scenario('gemini.translate.retired-for-new-users', [geminiRetired('gemini-2.5-flash')], translateGemini(geminiRequest({ model: 'gemini-2.5-flash' })));
// The same words with a 403: still the model, never "your key was rejected".
await scenario(
  'gemini.translate.retired-403',
  [geminiError(403, 'This model models/gemini-2.5-pro is no longer available to new users.', 'PERMISSION_DENIED')],
  translateGemini(geminiRequest({ model: 'gemini-2.5-pro' })),
);
await scenario('gemini.translate.404-unknown-model', [geminiError(404, 'models/gemini-0-q is not found for API version v1beta, or is not supported for generateContent.', 'NOT_FOUND')], translateGemini(geminiRequest({ model: 'gemini-0-q' })));

// Test key: models.list in pages, the configured models it lacks.
const modelsPage = (names: [string, string[]?][], nextPageToken?: string): Canned => ({
  status: 200,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    models: names.map(([name, methods]) => ({
      name: `models/${name}`,
      ...(methods ? { supportedGenerationMethods: methods } : {}),
    })),
    ...(nextPageToken ? { nextPageToken } : {}),
  }),
});
const CONFIGURED = [...models.GEMINI_MODELS.map((option) => option.id), 'gemini-2.5-flash', FLASH_LITE_3_5];
const validateGeminiModels = () => () => gemini.validateKey(GEMINI_KEY, CONFIGURED);
await scenario(
  'gemini.validateKey.models-list-two-pages',
  [
    modelsPage([[FLASH_3_8, ['generateContent', 'countTokens']], [FLASH_LITE_3_5]], 'q-page-2'),
    // Listed, but not for generateContent: an embedding model of the same name would not do.
    modelsPage([[models.GEMINI_3_1_FLASH_LITE, ['generateContent']], [FLASH_3_6, ['embedContent']]]),
  ],
  validateGeminiModels(),
);
await scenario(
  'gemini.validateKey.models-list-second-page-fails',
  [modelsPage([[FLASH_3_8]], 'q-page-2'), gemini503()],
  validateGeminiModels(),
);
await scenario('gemini.validateKey.503', [gemini503()], validateGeminiModels());

// The chain. keyFor answers from the two fake keys; `cross` is the Settings switch.
const translateChain =
  (providerId: 'gemini' | 'anthropic', model: string, cross = true, keys: ProviderId[] = ['gemini', 'anthropic']) =>
  (context: Context) =>
    translateWithFallback({
      request: translationRequest({ model }),
      providerId,
      keyFor: (id) => (keys.includes(id) ? (id === 'gemini' ? GEMINI_KEY : ANTHROPIC_KEY) : ''),
      crossProvider: cross,
      onChunk: context.progress,
      onRequest: context.onRequest,
    });
const allBusyGemini = () => times(4 * 3, gemini503);

await scenario('fallback.gemini.busy-then-flash-3.8', [...times(3, gemini503), geminiOk()], translateChain('gemini', FLASH_LITE_3_5));
await scenario('fallback.gemini.busy-mid-reply-then-flash-3.8', [...times(3, midReply), geminiOk()], translateChain('gemini', FLASH_LITE_3_5));
await scenario(
  'fallback.gemini.retired-model-stepped-over',
  [...times(3, gemini503), geminiRetired(FLASH_3_8), geminiOk()],
  translateChain('gemini', FLASH_LITE_3_5),
);
await scenario('fallback.gemini.all-busy-then-haiku', [...allBusyGemini(), emitTool(HAIKU)], translateChain('gemini', FLASH_LITE_3_5));
await scenario('fallback.gemini.all-busy-switch-off', allBusyGemini(), translateChain('gemini', FLASH_LITE_3_5, false));
await scenario('fallback.gemini.all-busy-no-claude-key', allBusyGemini(), translateChain('gemini', FLASH_LITE_3_5, true, ['gemini']));
await scenario('fallback.gemini.all-busy-haiku-529', [...allBusyGemini(), ...claude529()], translateChain('gemini', FLASH_LITE_3_5));
// A Gemini profile with web lookup on: Haiku gets the plain request, one
// structuring pass and no web-search tool (the owner's answer to the review).
await scenario('fallback.gemini.all-busy-then-haiku-without-lookup', [...allBusyGemini(), emitTool(HAIKU)], (context) =>
  translateWithFallback({
    request: translationRequest({ model: FLASH_LITE_3_5, allowExternalLookup: true }),
    providerId: 'gemini',
    keyFor: (id) => (id === 'gemini' ? GEMINI_KEY : ANTHROPIC_KEY),
    crossProvider: true,
    onChunk: context.progress,
    onRequest: context.onRequest,
  }),
);
// A fallback model that answers with an error of its own: the error names it.
await scenario(
  'fallback.gemini.fallback-model-fails',
  [...times(3, gemini503), geminiError(400, 'Request contains an invalid argument.', 'INVALID_ARGUMENT')],
  translateChain('gemini', FLASH_LITE_3_5),
);
// Not an overload: no fallback at all.
await scenario('fallback.gemini.401-no-fallback', [geminiError(401, 'Request had invalid authentication credentials.', 'UNAUTHENTICATED')], translateChain('gemini', FLASH_LITE_3_5));
// FOUND_ISSUES 101: an overload of the first half after a RECITATION split.
// No text is put on a busy model's error, so the fallback asks the next model,
// as before 101 (the review of 101).
await scenario(
  'fallback.gemini.recitation-then-first-half-busy',
  [openBracket('RECITATION'), ...times(3, gemini503), geminiOk()],
  (context) =>
    translateWithFallback({
      request: translationRequest({ model: FLASH_LITE_3_5, targetText: STOPS_TARGET }),
      providerId: 'gemini',
      keyFor: (id) => (id === 'gemini' ? GEMINI_KEY : ANTHROPIC_KEY),
      crossProvider: true,
      onChunk: context.progress,
      onRequest: context.onRequest,
    }),
);
// The review of 155: a RECITATION reply with no text, then the first half
// busy. Nothing came back to keep, so the error carries neither raw text nor
// usage, and the fallback asks the next model, as before 101 and 155.
await scenario(
  'fallback.gemini.empty-recitation-then-first-half-busy',
  [geminiStream([{ text: '', finishReason: 'RECITATION', usage: { prompt: 320, candidates: 0 } }]), ...times(3, gemini503), geminiOk()],
  (context) =>
    translateWithFallback({
      request: translationRequest({ model: FLASH_LITE_3_5, targetText: STOPS_TARGET }),
      providerId: 'gemini',
      keyFor: (id) => (id === 'gemini' ? GEMINI_KEY : ANTHROPIC_KEY),
      crossProvider: true,
      onChunk: context.progress,
      onRequest: context.onRequest,
    }),
);
await scenario('fallback.gemini.retired-profile-model-no-fallback', [geminiRetired('gemini-2.5-flash')], translateChain('gemini', 'gemini-2.5-flash'));

await scenario('fallback.anthropic.529-then-haiku', [...claude529(), emitTool(HAIKU)], translateChain('anthropic', SONNET));
await scenario(
  'fallback.anthropic.529-everywhere-then-gemini',
  [...claude529(), ...claude529(), geminiOk()],
  translateChain('anthropic', SONNET),
);
await scenario('fallback.anthropic.haiku-529-switch-off', claude529(), translateChain('anthropic', HAIKU, false));
// A cheaper Claude model the key is not offered (404, which the SDK does not
// retry) is stepped over, as a Gemini one is: Opus busy, Sonnet 404, Haiku answers.
await scenario(
  'fallback.anthropic.404-stepped-over',
  [...claude529(), anthropicError(404), emitTool(HAIKU)],
  translateChain('anthropic', OPUS),
);
// An overload part-way through a paid reply: kept on the error, no fallback.
await scenario(
  'fallback.anthropic.overload-mid-reply-keeps-paid-text',
  [
    anthropicStream({
      model: SONNET,
      blocks: [{ type: 'tool_use', id: 'toolu_q_emit', name: 'emit_translation', deltas: pieces(SEGMENTS_JSON, 40) }],
      stop: 'tool_use',
      errorAfterEvents: 4,
    }),
  ],
  translateChain('anthropic', SONNET),
);

// FOUND_ISSUES 64: the research pass finishes and is billed, then the
// structuring pass is overloaded. The error carries the research pass's usage
// and cost, and the notes as raw; with paid output on it, no fallback runs.
const researchThen529 = () => [
  anthropicStream({ model: SONNET, blocks: [{ type: 'text', deltas: ['Notes on ', 'the example.'] }], stop: 'end_turn' }),
  ...claude529(),
];
await scenario('anthropic.translate.research-then-529', researchThen529(), translateAnthropic(translationRequest({ allowExternalLookup: true })));
await scenario('fallback.anthropic.research-then-529-no-fallback', researchThen529(), (context) =>
  translateWithFallback({
    request: translationRequest({ model: SONNET, allowExternalLookup: true }),
    providerId: 'anthropic',
    keyFor: (id) => (id === 'gemini' ? GEMINI_KEY : ANTHROPIC_KEY),
    crossProvider: true,
    onChunk: context.progress,
    onRequest: context.onRequest,
  }),
);

// FOUND_ISSUES 63: what the structuring pass keeps as raw. Text written
// instead of the tool call, then the stream fails: the text is kept. A
// refusal after a research pass: the notes are kept.
await scenario(
  'anthropic.translate.text-then-stream-error',
  [
    anthropicStream({
      model: SONNET,
      blocks: [{ type: 'text', deltas: ['[{"type":"prose",', '"english":"And this'] }],
      stop: 'end_turn',
      // message_start, content_block_start, two text deltas.
      errorAfterEvents: 4,
    }),
  ],
  translateAnthropic(translationRequest()),
);
await scenario(
  'anthropic.translate.research-then-refusal',
  [
    anthropicStream({ model: SONNET, blocks: [{ type: 'text', deltas: ['Notes on ', 'the example.'] }], stop: 'end_turn' }),
    anthropicStream({ model: SONNET, blocks: [], stop: 'refusal' }),
  ],
  translateAnthropic(translationRequest({ allowExternalLookup: true })),
);

// FOUND_ISSUES 113: a model that thinks before it answers. Claude Sonnet 5.5
// thinks when a request has no `thinking` field, thinking counts against
// `max_tokens`, and the request's limit was sized for the answer alone. Three
// of the owner's passages, run through the reader on 2026-11-27, each had the
// first request spent whole on thinking (`stop_reason: max_tokens`, no tool
// input at all); the one retry at double the limit then failed for the
// passage first sent with 2,580, cut off again at 5,160 with no word of the
// answer. These scenarios are that passage's size and that model, canned: the
// reply depends on the limit the request carries, as the real one did.

/**
 * A reply from a model that thinks for `thinkingTokens` and then writes an
 * answer of `answerTokens`, to a request with the limit its body carries:
 * thinking alone when the limit ends inside the thinking, the thinking and
 * the first half of the tool's arguments when it ends inside the answer, and
 * the whole card when there is room for both. Output tokens are the limit when
 * the reply is cut off, as the API bills it. The tool is translation's unless
 * another is named (Explain's, FOUND_ISSUES 114).
 */
function thinkingModel(
  model: string,
  thinkingTokens: number,
  answerTokens: number,
  tool: { id: string; name: string; json: string; buffered?: boolean } = { id: 'toolu_q_emit', name: 'emit_translation', json: SEGMENTS_JSON },
): Queued {
  const thinking: AnthropicBlock = { type: 'thinking', deltas: ['sig_q_thinking'] };
  const emit = (deltas: string[]): AnthropicBlock => ({ type: 'tool_use', id: tool.id, name: tool.name, deltas });
  const all = pieces(tool.json, 40);
  return {
    answer: (request) => {
      const limit = (JSON.parse(request.body ?? '{}') as { max_tokens?: number }).max_tokens ?? 0;
      const usage = (output: number): CannedUsage => ({ ...DEFAULT_USAGE, output });
      if (limit <= thinkingTokens) return anthropicStream({ model, blocks: [thinking], stop: 'max_tokens', usage: usage(limit) });
      if (limit < thinkingTokens + answerTokens) {
        // `buffered`: none of the arguments, as the real reply measured in
        // FOUND_ISSUES 114 had (the API streams a parameter only once it is
        // whole, so a reply cut off inside it sends one empty delta).
        const cut = tool.buffered ? [''] : all.slice(0, all.length / 2);
        return anthropicStream({ model, blocks: [thinking, emit(cut)], stop: 'max_tokens', usage: usage(limit) });
      }
      return anthropicStream({ model, blocks: [thinking, emit(all)], stop: 'tool_use', usage: usage(thinkingTokens + answerTokens) });
    },
  };
}

/** Synthetic Arabic of exactly `length` characters (no book text). */
const passageOf = (length: number): string => `${TARGET} `.repeat(Math.ceil(length / (TARGET.length + 1))).slice(0, length);

/**
 * What these scenarios are for, asserted and not only recorded: the card
 * completes, in this many requests. A record alone would have recorded the
 * failure as faithfully as it now records the card.
 */
function expectCard(id: string, requests: number): void {
  const entry = record.find((candidate) => candidate.id === id);
  const outcome = (entry?.outcome ?? {}) as { result?: { segments?: unknown[] }; error?: { kind?: string; message?: string } };
  const sent = Array.isArray(entry?.requests) ? entry.requests.length : 0;
  if (!outcome.result?.segments?.length) {
    harnessFail(id, `no card: ${outcome.error ? `${String(outcome.error.kind)}: ${String(outcome.error.message)}` : 'no segments'}`);
  }
  if (sent !== requests) harnessFail(id, `${sent} request(s) sent, ${requests} expected`);
}

// 1,612 characters: the passage of the measured failure (first limit 2,580).
// The model thinks a little longer than the 5,160 tokens that failure was cut
// off at, the only bound the measurement gives. One request must do.
const MEASURED_PASSAGE = passageOf(1_612);
await scenario(
  'anthropic.translate.thinks-before-answering',
  [thinkingModel(SONNET, 5_200, 2_300)],
  translateAnthropic(translationRequest({ targetText: MEASURED_PASSAGE })),
);
expectCard('anthropic.translate.thinks-before-answering', 1);

// The same passage and a model that thinks past any room sized in advance:
// the first request is cut off, and the one retry must complete the card.
// 40,000 tokens of thinking is more than double the first limit (37,160), so
// a retry that went back to doubling would be cut off again and fail here.
await scenario(
  'anthropic.translate.thinks-past-the-first-limit',
  [thinkingModel(SONNET, 40_000, 2_300), thinkingModel(SONNET, 40_000, 2_300)],
  translateAnthropic(translationRequest({ targetText: MEASURED_PASSAGE })),
);
expectCard('anthropic.translate.thinks-past-the-first-limit', 2);

// A long selection, 10,000 characters: longer than any card the owner has
// (3,466). Thinking grew with the passage on his cards (about 590 tokens and
// 2.14 more for each estimated token of Arabic, over 82 of them), which is
// 9,150 here, and the answer is taken at 3.7 tokens for each: his median on
// Sonnet 5, whose cards rarely went over the answer's allowance. One request
// must do.
await scenario(
  'anthropic.translate.long-selection-thinks-before-answering',
  [thinkingModel(SONNET, 9_150, 14_800)],
  translateAnthropic(translationRequest({ targetText: passageOf(10_000) })),
);
expectCard('anthropic.translate.long-selection-thinks-before-answering', 1);

// FOUND_ISSUES 114: Explain's structuring pass, the same exposure (since
// 2026-12-02 Explain's one request, which writes that same explanation). Its limit
// was the 2,048 floor on every model but Opus 5.5, and the reproduction
// harness measured it on Sonnet 5.5 (2026-11-29, one phrase, twice): the
// reply cut off at exactly 2,048 tokens, 389 and 711 of them thinking and the
// rest an answer not finished, no tool call arriving, and the card failing as
// "No structured explanation was returned". The canned model below thinks for
// the larger measured figure and answers in 2,000 tokens, more than the 1,659
// the first failure had already written when it was cut off. A reply cut off
// inside the answer sends none of it, as the measured ones did.
const EXPLAIN_EMIT = { id: 'toolu_q_emit_explanation', name: 'emit_explanation', json: EXPLANATION_JSON, buffered: true };

/** Asserted, not only recorded: an explanation, in this many requests. */
function expectExplanation(id: string, requests: number): void {
  const entry = record.find((candidate) => candidate.id === id);
  const outcome = (entry?.outcome ?? {}) as { result?: { text?: string }; error?: { kind?: string; message?: string } };
  const sent = Array.isArray(entry?.requests) ? entry.requests.length : 0;
  if (!outcome.result?.text) {
    harnessFail(id, `no explanation: ${outcome.error ? `${String(outcome.error.kind)}: ${String(outcome.error.message)}` : 'empty'}`);
  }
  if (sent !== requests) harnessFail(id, `${sent} request(s) sent, ${requests} expected`);
}

await scenario(
  'explain.thinks-before-answering',
  [thinkingModel(SONNET, 711, 2_000, EXPLAIN_EMIT)],
  explain(),
);
expectExplanation('explain.thinks-before-answering', 1);

// A model that thinks past the first limit: that reply is cut off, and the one
// retry, at the model's ceiling, must complete the explanation.
await scenario(
  'explain.thinks-past-the-first-limit',
  [thinkingModel(SONNET, 40_000, 2_000, EXPLAIN_EMIT), thinkingModel(SONNET, 40_000, 2_000, EXPLAIN_EMIT)],
  explain(),
);
expectExplanation('explain.thinks-past-the-first-limit', 2);

// And past the ceiling too: no further request, and the card says it was cut
// off, never that the reply could not be parsed.
await scenario(
  'explain.cut-off-twice',
  [thinkingModel(SONNET, 200_000, 2_000, EXPLAIN_EMIT), thinkingModel(SONNET, 200_000, 2_000, EXPLAIN_EMIT)],
  explain(),
);
{
  const entry = record.find((candidate) => candidate.id === 'explain.cut-off-twice');
  const error = (entry?.outcome as { error?: { kind?: string } } | undefined)?.error;
  if (error?.kind !== 'truncated') harnessFail('explain.cut-off-twice', `error kind ${String(error?.kind)}, truncated expected`);
  if (!Array.isArray(entry?.requests) || entry.requests.length !== 2) harnessFail('explain.cut-off-twice', 'not two requests');
}

values('values.fallbackChain', () => {
  const both = { crossProvider: true, hasKey: () => true };
  const own = { crossProvider: false, hasKey: () => true };
  const noOther = { crossProvider: true, hasKey: (id: string) => id !== 'anthropic' && id !== 'gemini' };
  const show = (steps: { providerId: string; model: string }[]) => steps.map((step) => `${step.providerId}:${step.model}`);
  return {
    geminiDefault: show(fallbackChain('gemini', FLASH_LITE_3_5, both)),
    gemini38: show(fallbackChain('gemini', FLASH_3_8, both)),
    geminiSuperseded: show(fallbackChain('gemini', 'gemini-3.7-flash', both)),
    geminiSwitchOff: show(fallbackChain('gemini', FLASH_LITE_3_5, own)),
    geminiNoClaudeKey: show(fallbackChain('gemini', FLASH_LITE_3_5, noOther)),
    fable: show(fallbackChain('anthropic', models.CLAUDE_FABLE_5_2, both)),
    sonnet: show(fallbackChain('anthropic', SONNET, both)),
    haiku: show(fallbackChain('anthropic', HAIKU, both)),
    supersededClaude: show(fallbackChain('anthropic', 'claude-sonnet-5', both)),
    haikuSwitchOff: show(fallbackChain('anthropic', HAIKU, own)),
  };
});

// ------------------------------------------- the verified excerpt (138)
//
// FOUND_ISSUES 138: the request that asks which numbered sentences of a
// part's ḥadīth's published English render the quoted Arabic. Haiku 5.5 with
// a strict tool and tool_choice auto, effort low, one try (maxRetries 0);
// Gemini, where no Claude key is set, with a responseSchema. Added at the end
// of the call sites, so every earlier scenario's message ids are as recorded.
// The ḥadīth is invented for this check, in B's shape: a narrator line, then
// sentences, the quoted words in the long third one.

const { excerptFor, EXCERPT_TOOL_NAME } = await import('../src/translation/hadithExcerpt');
const EXCERPT_ENTRY = {
  t: 'hadith-json' as const, number: 2, idInBook: 2, chapterId: 1, chapterEnglish: 'A test chapter',
  narrator: 'A synthetic narrator (check Q) reported:',
  text:
    'We sat with a teacher in a test garden. A stranger came and asked him about the first matter. ' +
    'He replied, "The first matter is that you say the test words, and that you keep the second rule; that you give the third gift." ' +
    'The stranger said: "You have spoken truly." He replied, "Remember the test words always."',
  arabic:
    'عن راو تجريبي قال بينما نحن جلوس في حديقة تجريبية إذ جاء رجل غريب فسأل عن الأمر الأول فقال الأمر الأول أن تقول الكلمات التجريبية وأن تحفظ القاعدة الثانية وتعطي الهدية الثالثة فقال صدقت فقال اذكر الكلمات التجريبية دائما',
};
const EXCERPT_QUOTE = '«أن تقول الكلمات التجريبية وأن تحفظ القاعدة الثانية»';
const excerpt = (providerId: 'anthropic' | 'gemini', entry = EXCERPT_ENTRY) => () =>
  excerptFor(
    { quotation: EXCERPT_QUOTE, collection: 'riyadussalihin', entry, name: 'Riyāḍ aṣ-Ṣāliḥīn 2' },
    providerId === 'anthropic'
      ? { providerId, model: models.ANTHROPIC_EXCERPT_MODEL, apiKey: ANTHROPIC_KEY }
      : { providerId, model: GEMINI_MODEL, apiKey: GEMINI_KEY },
  );
const excerptTool = (input: Record<string, unknown>, stop = 'tool_use') =>
  anthropicJson({
    model: models.ANTHROPIC_EXCERPT_MODEL,
    content: [
      { type: 'thinking', thinking: '', signature: 'sig_q_excerpt' },
      { type: 'tool_use', id: 'toolu_q_excerpt', name: EXCERPT_TOOL_NAME, input },
    ],
    stop,
  });
const excerptGemini = (text: string, finishReason = 'STOP'): Canned => ({
  status: 200,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    candidates: [{ content: { parts: [{ text }], role: 'model' }, finishReason }],
    usageMetadata: { promptTokenCount: 690, candidatesTokenCount: 18, totalTokenCount: 708 },
  }),
});

// A good span: sentence 4 (counted from 1, as asked), the one holding the words.
await scenario('excerpt.anthropic.chosen', [excerptTool({ found: true, first: 4, last: 4 })], excerpt('anthropic'));
// The answer in text: only its two numbers are read.
await scenario('excerpt.anthropic.text-fallback', [
  anthropicJson({
    model: models.ANTHROPIC_EXCERPT_MODEL,
    content: [{ type: 'text', text: 'Sentence four: {"found": true, "first": 4, "last": 4}', citations: null }],
    stop: 'end_turn',
  }),
], excerpt('anthropic'));
// Sentences that are not where the quoted words are; numbers that are not
// sentences; the whole English; found false; a refusal: nothing shown.
await scenario('excerpt.anthropic.elsewhere', [excerptTool({ found: true, first: 2, last: 2 })], excerpt('anthropic'));
await scenario('excerpt.anthropic.out-of-range', [excerptTool({ found: true, first: 9, last: 12 })], excerpt('anthropic'));
await scenario('excerpt.anthropic.whole', [excerptTool({ found: true, first: 1, last: 6 })], excerpt('anthropic'));
await scenario('excerpt.anthropic.not-found', [excerptTool({ found: false, first: 0, last: 0 })], excerpt('anthropic'));
await scenario('excerpt.anthropic.refusal', [anthropicJson({ model: models.ANTHROPIC_EXCERPT_MODEL, content: [], stop: 'refusal' })], excerpt('anthropic'));
// One try: a busy or failing service, or a refused key, ends it at once.
await scenario('excerpt.anthropic.401', [anthropicError(401)], excerpt('anthropic'));
await scenario('excerpt.anthropic.429', [anthropicError(429, RETRY_MS)], excerpt('anthropic'));
await scenario('excerpt.anthropic.connection-failure', [CONNECTION_FAILURE], excerpt('anthropic'));
// An English of one sentence after the narrator: nothing to choose, nothing sent.
await scenario('excerpt.anthropic.one-sentence', [], excerpt('anthropic', { ...EXCERPT_ENTRY, text: 'One test sentence.' }));
await scenario('excerpt.gemini.chosen', [excerptGemini('{"found": true, "first": 4, "last": 4}')], excerpt('gemini'));
await scenario('excerpt.gemini.safety', [excerptGemini('', 'SAFETY')], excerpt('gemini'));
await scenario('excerpt.gemini.429', [geminiError(429, 'Resource has been exhausted.', 'RESOURCE_EXHAUSTED')], excerpt('gemini'));
await scenario('excerpt.gemini.not-json', [{ status: 200, headers: { 'content-type': 'text/html' }, body: '<html>login</html>' }], excerpt('gemini'));

// ------------------------------------- Reading mode's machine vowelling (tashkīl)
//
// translation/tashkil.ts's one call: a non-streamed generateContent with a
// JSON-list schema, through gemini.ts's POST. Last among the call sites, so
// every scenario above records what it did before (docs/plans/lecture-mode.md,
// step 8).

const { requestTashkil } = await import('../src/translation/tashkil');
const tashkil = () => requestTashkil({ apiKey: GEMINI_KEY, texts: ['قال تعالى:', 'ثم بين المعنى'] });
const tashkilReply = (text: string, finishReason = 'STOP'): Canned => ({
  status: 200,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    candidates: [{ content: { parts: [{ text }], role: 'model' }, finishReason }],
    usageMetadata: { promptTokenCount: 180, candidatesTokenCount: 30, totalTokenCount: 210 },
  }),
});
await scenario('tashkil.gemini.success', [tashkilReply('["قَالَ تَعَالَى:","ثُمَّ بَيَّنَ المَعْنَى"]')], tashkil);
await scenario('tashkil.gemini.recitation', [tashkilReply('', 'RECITATION')], tashkil);
await scenario('tashkil.gemini.max-tokens', [tashkilReply('["قَالَ', 'MAX_TOKENS')], tashkil);
await scenario('tashkil.gemini.not-a-list', [tashkilReply('{"pieces":1}')], tashkil);
await scenario('tashkil.gemini.400-key', [geminiError(400, 'API key not valid. Please pass a valid API key.', 'INVALID_ARGUMENT')], tashkil);
await scenario('tashkil.gemini.403', [geminiError(403, 'Permission denied.', 'PERMISSION_DENIED')], tashkil);
await scenario('tashkil.gemini.429', [geminiError(429, 'Resource has been exhausted.', 'RESOURCE_EXHAUSTED')], tashkil);
await scenario('tashkil.gemini.503', [geminiError(503, 'The model is overloaded. Please try again later.', 'UNAVAILABLE')], tashkil);
await scenario('tashkil.gemini.fetch-throws', [CONNECTION_FAILURE], tashkil);

// A card's prose vowelled (docs/plans/reading-vowels.md D5): the same call,
// the card's prose segments' pieces in one list. The card holds a verse
// segment and a prose segment with that verse inside it, so the record shows
// neither verse is in the request. Invented text, the verse from 2:255.
const { prosePlans, vowelProse } = await import('../src/translation/cardVowelling');
const cardSegments: import('../src/types').TranslatedSegment[] = [
  { type: 'prose', arabic: 'قال الشارح في هذا الموضع كلاما حسنا', english: 'One.', source: 'model' },
  { type: 'quran', arabic: '﴿الله لا إله إلا هو الحي القيوم﴾', english: '', partOf: '2:255' },
  { type: 'prose', arabic: 'ثم ذكر قوله الله لا إله إلا هو الحي القيوم فبين معناه', english: 'Two.', source: 'model' },
];
await scenario(
  'tashkil.gemini.card-prose',
  [tashkilReply('["قَالَ الشَّارِحُ فِي هَذَا المَوْضِعِ كَلَامًا حَسَنًا","ثُمَّ ذَكَرَ قَوْلَهُ","فَبَيَّنَ مَعْنَاهُ"]')],
  // The outcomes as a list: a Map records as {}.
  async () => {
    const { outcomes, usage } = await vowelProse(GEMINI_KEY, cardSegments, prosePlans(cardSegments, [0, 1, 2], ['الله لا إله إلا هو الحي القيوم']));
    return { outcomes: [...outcomes], usage };
  },
);

// ------------------------------------------ a saved masʾala's question
//
// masala/question.ts (docs/plans/masala-cards.md, PR 4): one small request on
// the quick model through `askGemini`. The heading's verse is cut out here; the
// paragraphs' are before (`proseOf`, npm run verify:masala). Invented text.
const { askQuestion } = await import('../src/masala/question');
const RAIN = 'لا يسقى النخل بعد المطر إلا أن تجف التربة';
const questionFor = (before?: string) => () =>
  askQuestion({
    apiKey: GEMINI_KEY,
    card: { chapter: 'باب السقي ﴿موضع آية﴾', paragraphs: [{ blockId: 'b1', text: RAIN, role: 'ruling' }] },
    prose: `Ruling: ${RAIN}`,
    before,
  });
const questionReply = (question: unknown) => geminiJsonReply(JSON.stringify({ question }));
await scenario('masala-question.success', [questionReply(' What is the ruling on سقي النخل\nafter rain? ')], questionFor());
await scenario('masala-question.another', [questionReply('When may النخل be watered after rain?')], questionFor('What is the ruling on سقي النخل after rain?'));
await scenario('masala-question.copies-the-book', [questionReply('What if يسقى النخل بعد المطر?'), questionReply('When is النخل watered?')], questionFor());
await scenario('masala-question.misspelled-twice', [questionReply('When is النحل watered?'), questionReply('When is النحل watered again?')], questionFor());
await scenario('masala-question.not-a-string', [questionReply(7), questionReply(7)], questionFor());
await scenario('masala-question.recitation', [tashkilReply('', 'RECITATION')], questionFor());
await scenario('masala-question.429', [geminiError(429, 'Resource has been exhausted.', 'RESOURCE_EXHAUSTED')], questionFor());
await scenario('masala-question.fetch-throws', [CONNECTION_FAILURE], questionFor());

// ------------------------------------------ the schema never matched
//
// Sonnet 5.6 and Opus 5.6 can end a strict tool's reply with
// `stop_reason: "schema_enforcement_failed"`, a billed 200 whose arguments may
// be cut short. The canned replies hold a whole first segment, and a whole
// explanation, so either would read as a finished answer if the stop reason
// were not looked at: asserted, not only recorded, that neither does, that
// what came back is kept, and that no second paid request is sent. After the
// other call sites, so every scenario above keeps its message ids.
const SCHEMA_FAILED = 'schema_enforcement_failed';
function expectSchemaFailure(id: string, kept: string): void {
  const entry = record.find((candidate) => candidate.id === id);
  const outcome = (entry?.outcome ?? {}) as { result?: unknown; error?: { kind?: string; raw?: string | null; usage?: unknown } };
  if (outcome.result) harnessFail(id, 'a reply that never matched its schema was read as an answer');
  if (outcome.error?.kind !== 'parse') harnessFail(id, `error kind ${String(outcome.error?.kind)}, parse expected`);
  if (!outcome.error?.raw?.includes(kept)) harnessFail(id, 'what came back was not kept');
  if (!outcome.error?.usage) harnessFail(id, 'what it cost was not kept');
  if (!Array.isArray(entry?.requests) || entry.requests.length !== 1) harnessFail(id, 'not one request');
}
await scenario('anthropic.translate.schema-not-met', [emitTool(SONNET, SCHEMA_FAILED)], translateAnthropic(translationRequest()));
expectSchemaFailure('anthropic.translate.schema-not-met', 'And this is a short example');
await scenario(
  'explain.schema-not-met',
  [
    anthropicStream({
      model: SONNET,
      blocks: [{ type: 'tool_use', id: 'toolu_q_emit_explanation', name: 'emit_explanation', deltas: pieces(EXPLANATION_JSON, 50) }],
      stop: SCHEMA_FAILED,
    }),
  ],
  explain(),
);
expectSchemaFailure('explain.schema-not-met', 'A synthetic explanation for check Q');

// ------------------------------------------ shared chapters through the proxy
//
// The shared-chapters plan's step 13 (docs/plans/share-updates.md, part 3):
// the owner's PUT and DELETE to the Worker's /shares/ (share/proxyShares.ts),
// and the visitor's GETs, the proxy first (share/loadShare.ts). The token is
// saved and read through services/secrets.ts, as the share sheet will in step
// 14; the Worker's answers are canned with the statuses and JSON it gives
// (proxy/worker.js, handleShares; verify:share's core runs the real one).

/** A share id as the app makes them: 22 characters of base64url. */
const SHARE_ID = 'q-check-share-id-0001A';
const SHARE_KEY = new Uint8Array(32).map((_, i) => i + 1);
const OTHER_KEY = new Uint8Array(32).map((_, i) => 200 - i);

/** The smallest bundle isShareBundle accepts, with one block. */
function qShareBundle(id: string, title: string): import('../src/share/bundle').ShareBundle {
  return {
    version: 1,
    id,
    title,
    sourceBook: { bookId: 'shamela-990001', title: 'كتاب', author: null, publisher: '' } as never,
    createdAt: FIXED_NOW,
    blocks: [{ id: 'b1', text: 'نص' } as never],
    pageMeta: [],
    tocNodes: [],
    cards: [],
    explanations: [],
    sharh: [],
    marks: [],
    entities: [],
    resolved: { narrators: [], hadiths: [] } as never,
  };
}

interface OpenedShareBody {
  /** The id in the file's header. */
  headerId: string | null;
  /** Which of the check's keys opens it, or null for neither. */
  key: 'SHARE_KEY' | 'OTHER_KEY' | null;
  /**
   * The envelope's shape, read here and not by crypto.ts: the magic, the
   * flags byte, the id's length, the IV's length (the one this harness
   * decrypts with, null if none of the check's keys opens the file), and the
   * header's length, magic to the end of the IV. None of these depends on
   * gzip's output, as the body's total length did.
   */
  envelope: { magic: string; flags: number; idLength: number; ivLength: number | null; headerLength: number | null };
  /** The opened bundle: its id, title and revision, its JSON's length and SHA-256. */
  bundle?: { id: string; title: string; revision: number | null; jsonLength: number; jsonSha256: string };
}

/**
 * A share body as the record shows it: opened with the scenario keys, so the
 * record says which bundle went up, under which id and key, and not merely
 * how many bytes. Its length was the record before (step 13), and that
 * depended on the gzip output of the Node it ran on; the IV is random, so the
 * bytes themselves cannot be recorded either. What the bundle opens to is
 * fixed by the scenario, and checks more: a PUT of the wrong bundle, or
 * under the wrong key or id, now changes the record.
 */
/** The IV length crypto.ts's layout gives, confirmed by an AES-GCM open of the body here. */
const ENVELOPE_IV_BYTES = 12;

async function envelopeOf(bytes: Uint8Array): Promise<OpenedShareBody['envelope']> {
  const magic = new TextDecoder('latin1').decode(bytes.subarray(0, 4));
  const flags = bytes[4] ?? -1;
  const idLength = bytes[5] ?? -1;
  const idEnd = 6 + idLength;
  // Decrypted with Node's own Web Crypto, with the IV taken where the layout
  // puts it and the id as additional data: if a key opens it, the IV is that
  // long and the header ends after it.
  for (const key of [SHARE_KEY, OTHER_KEY]) {
    try {
      const imported = await globalThis.crypto.subtle.importKey('raw', key as Uint8Array<ArrayBuffer>, 'AES-GCM', false, ['decrypt']);
      await globalThis.crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: bytes.slice(idEnd, idEnd + ENVELOPE_IV_BYTES),
          additionalData: bytes.slice(6, idEnd),
        },
        imported,
        bytes.slice(idEnd + ENVELOPE_IV_BYTES),
      );
      return { magic, flags, idLength, ivLength: ENVELOPE_IV_BYTES, headerLength: idEnd + ENVELOPE_IV_BYTES };
    } catch {
      // Not this key; the next, or neither.
    }
  }
  return { magic, flags, idLength, ivLength: null, headerLength: null };
}

async function openedShareBody(bytes: Uint8Array): Promise<OpenedShareBody> {
  const headerId = readShareId(bytes);
  const envelope = await envelopeOf(bytes);
  for (const [name, key] of [['SHARE_KEY', SHARE_KEY], ['OTHER_KEY', OTHER_KEY]] as const) {
    try {
      const bundle = await openBundle(bytes, key);
      const json = JSON.stringify(bundle);
      return {
        headerId,
        key: name,
        envelope,
        bundle: {
          id: bundle.id,
          title: bundle.title,
          revision: bundle.revision ?? null,
          jsonLength: json.length,
          jsonSha256: createHash('sha256').update(json).digest('hex'),
        },
      };
    } catch {
      // Not this key; the next, or neither.
    }
  }
  return { headerId, key: null, envelope };
}

// Sealed once, outside any scenario (sealing sends nothing). Under the wrong
// key, it is a well-formed file that does not open: the "garbage at the
// proxy" of Q29, as a leaked token could write it.
const sealedShare = await sealBundle(qShareBundle(SHARE_ID, 'Bāb al-Ikhlāṣ'), SHARE_KEY);
const sealedUpdate = await sealBundle(qShareBundle(SHARE_ID, 'Bāb al-Ikhlāṣ, v2'), SHARE_KEY);
const sealedOtherKey = await sealBundle(qShareBundle(SHARE_ID, 'not this one'), OTHER_KEY);
const notAShare = new TextEncoder().encode('<!doctype html><title>404</title>');

/** The Worker's JSON error, as `fail` sends it. */
function workerFail(status: number, error: string): Canned {
  return { status, headers: { 'Content-Type': 'application/json; charset=utf-8' }, body: JSON.stringify({ error }, null, 2) };
}
const WORKER_DONE: Canned = { status: 204 };

/** The token as the sheet will read it: through secrets.ts, from the fake localStorage. */
function savedToken(): string {
  secrets.setPublishToken(PUBLISH_TOKEN);
  return secrets.getPublishToken();
}
const proxyOptions = () => ({ token: savedToken(), base: PROXY_BASE });

await scenario('share.proxy.put.204', [WORKER_DONE], async () => putShare(SHARE_ID, sealedShare, proxyOptions()));
await scenario('share.proxy.put.update-204', [WORKER_DONE], async () => putShare(SHARE_ID, sealedUpdate, proxyOptions()));
// The saved token, refused: what a token the Worker no longer has (rotated)
// gets. The token is still only in its header.
await scenario('share.proxy.put.401', [workerFail(401, 'Not allowed.')], async () =>
  putShare(SHARE_ID, sealedShare, proxyOptions()),
);
await scenario('share.proxy.put.413', [workerFail(413, 'That share is too large to publish through the proxy.')], async () =>
  putShare(SHARE_ID, sealedShare, proxyOptions()),
);
await scenario(
  'share.proxy.put.501',
  [workerFail(501, 'Publishing is not set up on this proxy: it needs a KV namespace bound as SHARES and the SHARE_PUBLISH_TOKEN secret. See proxy/README.md.')],
  async () => putShare(SHARE_ID, sealedShare, proxyOptions()),
);
await scenario('share.proxy.put.400', [workerFail(400, "That file's id does not match the path it was sent to.")], async () =>
  putShare(SHARE_ID, sealedShare, proxyOptions()),
);
await scenario('share.proxy.put.not-json-4xx', [{ status: 405, body: 'Method Not Allowed' }], async () =>
  putShare(SHARE_ID, sealedShare, proxyOptions()),
);
await scenario('share.proxy.put.503-then-204', [workerFail(503, 'busy'), WORKER_DONE], async () =>
  putShare(SHARE_ID, sealedShare, proxyOptions()),
);
await scenario(
  'share.proxy.put.500-three-times',
  [workerFail(500, 'The proxy could not store the share. Try again.'), workerFail(500, 'The proxy could not store the share. Try again.'), workerFail(500, 'The proxy could not store the share. Try again.')],
  async () => putShare(SHARE_ID, sealedShare, proxyOptions()),
);
// An old Worker: its preflight allows neither PUT nor DELETE, so the browser
// refuses before sending and fetch throws, as it does offline.
await scenario(
  'share.proxy.put.old-worker',
  [{ throws: 'Failed to fetch' }, { throws: 'Failed to fetch' }, { throws: 'Failed to fetch' }],
  async () => putShare(SHARE_ID, sealedShare, proxyOptions()),
);
await scenario('share.proxy.put.over-the-cap', [], async () =>
  putShare(SHARE_ID, new Uint8Array(1024 * 1024 + 1), proxyOptions()),
);
await scenario('share.proxy.put.no-token', [], async () => {
  secrets.setPublishToken('');
  return putShare(SHARE_ID, sealedShare, { token: secrets.getPublishToken(), base: PROXY_BASE });
});
await scenario('share.proxy.put.no-proxy', [], async () => putShare(SHARE_ID, sealedShare, { token: savedToken(), base: '' }));
await scenario('share.proxy.delete.204', [WORKER_DONE], async () => deleteShare(SHARE_ID, proxyOptions()));
await scenario('share.proxy.delete.401', [workerFail(401, 'Not allowed.')], async () =>
  deleteShare(SHARE_ID, proxyOptions()),
);
await scenario('share.proxy.delete.dropped-then-204', [{ throws: 'Failed to fetch' }, WORKER_DONE], async () =>
  deleteShare(SHARE_ID, proxyOptions()),
);

// The visitor. Only the title is recorded: the bundle is the one sealed above.
const visit = async (proxyBase: string, key = SHARE_KEY) => {
  const bundle = await loadShare({ id: SHARE_ID, key }, { proxyBase });
  return { id: bundle.id, title: bundle.title };
};
await scenario('share.visitor.proxy-first', [{ status: 200, bytes: sealedShare }], async () => visit(PROXY_BASE));
await scenario(
  'share.visitor.proxy-404-then-deployed-copy',
  [workerFail(404, 'No share with that id on this proxy.'), { status: 200, bytes: sealedShare }],
  async () => visit(PROXY_BASE),
);
await scenario(
  'share.visitor.old-worker-404-then-deployed-copy',
  [workerFail(404, 'No route for /shares/q-check-share-id-0001A. This proxy serves only: /shamela-mcp, /turath-api, /quran-api, /shamela, /dorar.'), { status: 200, bytes: sealedShare }],
  async () => visit(PROXY_BASE),
);
await scenario(
  'share.visitor.garbage-at-the-proxy-falls-through',
  [{ status: 200, bytes: sealedOtherKey }, { status: 200, bytes: sealedShare }],
  async () => visit(PROXY_BASE),
);
await scenario(
  'share.visitor.not-a-share-at-the-proxy-falls-through',
  [{ status: 200, bytes: notAShare }, { status: 200, bytes: sealedShare }],
  async () => visit(PROXY_BASE),
);
await scenario(
  'share.visitor.proxy-unreachable-then-deployed-copy',
  [{ throws: 'Failed to fetch' }, { status: 200, bytes: sealedShare }],
  async () => visit(PROXY_BASE),
);
await scenario(
  'share.visitor.nothing-opens',
  [{ status: 200, bytes: notAShare }, { status: 200, bytes: sealedOtherKey }],
  async () => visit(PROXY_BASE),
);
await scenario(
  'share.visitor.nowhere',
  [workerFail(404, 'No share with that id on this proxy.'), { status: 404, body: 'Not Found' }],
  async () => visit(PROXY_BASE),
);
await scenario('share.visitor.no-proxy-in-the-build', [{ status: 200, bytes: sealedShare }], async () => visit(''));
storageMap.clear();

// --------------------------------------------------------- pure values

// Every model ID models.ts names, in a fixed order, plus one it does not.
const CLAUDE_IDS = Object.entries(models)
  .filter(([name, value]) => name.startsWith('CLAUDE_') && typeof value === 'string')
  .map(([, value]) => value as string)
  .sort();
const GEMINI_IDS = models.GEMINI_MODELS.map((option) => option.id);
const MODEL_IDS = [...CLAUDE_IDS, ...GEMINI_IDS, 'some-unknown-model'];
const PROVIDER_IDS: ProviderId[] = ['anthropic', 'gemini', 'offline'];
const TEXTS = { short: 'مثال', medium: 'ب'.repeat(20_000), long: 'ب'.repeat(400_000) };

const SELECTION = {
  startBlockId: 'q-book:p1:b1',
  startOffset: 3,
  endBlockId: 'q-book:p1:b4',
  endOffset: 17,
  profileId: 'profile-study-circle',
  profileVersion: 1,
  glossaryHash: glossaryHashOf(GLOSSARY),
};

values('values.glossaryHashOf', () => ({
  twoEntries: glossaryHashOf(GLOSSARY),
  reversed: glossaryHashOf([...GLOSSARY].reverse()),
  empty: glossaryHashOf([]),
  noteChanged: glossaryHashOf([GLOSSARY[0], { ...GLOSSARY[1], note: 'changed' }]),
}));

values('values.cacheKeyFor', () => {
  const byProvider: Record<string, Record<string, string>> = {};
  for (const providerId of PROVIDER_IDS) {
    byProvider[providerId] = {};
    for (const model of [SONNET, GEMINI_MODEL]) byProvider[providerId][model] = cacheKeyFor({ ...SELECTION, providerId, model });
  }
  const base = { ...SELECTION, providerId: 'gemini' as const, model: GEMINI_MODEL };
  return {
    byProvider,
    glossaryHashChanged: cacheKeyFor({ ...base, glossaryHash: 'changed' }),
    versionChanged: cacheKeyFor({ ...base, profileVersion: 2 }),
    startOffsetChanged: cacheKeyFor({ ...base, startOffset: 4 }),
    endOffsetChanged: cacheKeyFor({ ...base, endOffset: 18 }),
    profileChanged: cacheKeyFor({ ...base, profileId: 'profile-other' }),
  };
});

values('values.compileCacheKey', () => {
  const base = { ayahKey: '1:1', resourceIds: ['tafsir-b', 'tafsir-a', 'topics'], providerId: 'anthropic' as const, model: SONNET };
  return {
    base: compileCacheKey(base),
    resourcesReordered: compileCacheKey({ ...base, resourceIds: ['topics', 'tafsir-a', 'tafsir-b'] }),
    resourceAdded: compileCacheKey({ ...base, resourceIds: [...base.resourceIds, 'similar'] }),
    gemini: compileCacheKey({ ...base, providerId: 'gemini', model: GEMINI_MODEL }),
    otherModel: compileCacheKey({ ...base, model: OPUS }),
    otherAyah: compileCacheKey({ ...base, ayahKey: '1:2' }),
  };
});

values('values.budgets', () => {
  const byModel: Record<string, unknown> = {};
  for (const model of MODEL_IDS) {
    const lengths: Record<string, unknown> = {};
    for (const [name, text] of Object.entries(TEXTS)) {
      lengths[name] = {
        translateMaxTokens: models.translateMaxTokens(text, model),
        maxTokensFor: models.maxTokensFor(text, 4, model),
        maxTokensForMultiplier6: models.maxTokensFor(text, 6, model),
        explainStructureMaxTokens: models.explainStructureMaxTokens(text, model),
      };
    }
    byModel[model] = {
      outputCeilingFor: models.outputCeilingFor(model),
      outputConfigFor: models.outputConfigFor(model),
      successorModel: models.successorModel(model),
      isClaudeModel: models.isClaudeModel(model),
      lengths,
    };
  }
  const withoutModel: Record<string, number> = {};
  for (const [name, text] of Object.entries(TEXTS)) withoutModel[name] = models.maxTokensFor(text);
  return { MAX_TOKENS_CEILING: models.MAX_TOKENS_CEILING, withoutModel, byModel };
});

values('values.costOf', () => {
  const usages = {
    typical: { inputTokens: 1_000, outputTokens: 500, cacheReadTokens: 2_000, cacheWriteTokens: 300 },
    overLongContext: { inputTokens: 150_000, outputTokens: 1_000, cacheReadTokens: 0, cacheWriteTokens: 0 },
  };
  const out: Record<string, unknown> = {};
  for (const model of MODEL_IDS) {
    out[model] = { typical: costOf(model, usages.typical), overLongContext: costOf(model, usages.overLongContext) };
  }
  return out;
});

values('values.registry', () => {
  const describe = (provider: ReturnType<typeof registry.providerFor>) => ({
    id: provider.id,
    displayName: provider.displayName,
    isFree: provider.isFree,
    keyHelpUrl: provider.keyHelpUrl,
    fitFor: provider.fitFor,
    availableModels: provider.availableModels,
    defaultModel: provider.defaultModel,
  });
  const byId: Record<string, unknown> = {};
  for (const id of PROVIDER_IDS) {
    const findModelOption: Record<string, unknown> = {};
    for (const model of MODEL_IDS) findModelOption[model] = registry.findModelOption(id, model);
    byId[id] = {
      providerFor: registry.providerFor(id).id,
      badgeFor: registry.badgeFor(id),
      modelsFor: registry.modelsFor(id),
      modelsForIsProviderArray: registry.modelsFor(id) === registry.providerFor(id).availableModels,
      defaultModelFor: registry.defaultModelFor(id),
      findModelOption,
    };
  }
  return {
    allProviders: registry.allProviders().map(describe),
    cloudProviderIds: registry.cloudProviderIds(),
    PROVIDER_ORDER: registry.PROVIDER_ORDER,
    DEFAULT_PROVIDER_ID: registry.DEFAULT_PROVIDER_ID,
    OFFLINE_PROVIDER_ID: registry.OFFLINE_PROVIDER_ID,
    byId,
    createDefaultProfile: createDefaultProfile(),
  };
});

values('values.secrets', () => {
  storageMap.clear();
  const snapshot = () => Object.fromEntries([...storageMap.entries()].sort());
  const reads = () =>
    Object.fromEntries(
      PROVIDER_IDS.map((id) => [id, { get: secrets.getProviderKey(id), has: secrets.hasProviderKey(id) }]),
    );
  const steps: Record<string, unknown> = {
    API_KEY_STORAGE_KEYS,
    initially: { storage: snapshot(), reads: reads(), hasAnyProviderKey: secrets.hasAnyProviderKey() },
  };
  secrets.setProviderKey('gemini', '  q-secrets-gemini  ');
  steps.afterGemini = { storage: snapshot(), reads: reads(), hasAnyProviderKey: secrets.hasAnyProviderKey() };
  secrets.setProviderKey('anthropic', 'q-secrets-anthropic');
  steps.afterAnthropic = { storage: snapshot(), reads: reads(), hasAnyProviderKey: secrets.hasAnyProviderKey() };
  secrets.setProviderKey('gemini', '   ');
  secrets.setProviderKey('anthropic', '');
  steps.afterClearing = { storage: snapshot(), reads: reads(), hasAnyProviderKey: secrets.hasAnyProviderKey() };
  secrets.setSunnahKey('q-secrets-sunnah');
  steps.sunnah = { storage: snapshot(), get: secrets.getSunnahKey(), hasAnyProviderKey: secrets.hasAnyProviderKey() };
  // The proxy publishing token (shared-chapters plan, step 12): trimmed and
  // cleared like the others, and never counted as a provider key.
  secrets.setPublishToken('  q-secrets-publish-token  ');
  steps.publishToken = { storage: snapshot(), get: secrets.getPublishToken(), hasAnyProviderKey: secrets.hasAnyProviderKey() };
  secrets.setPublishToken('');
  steps.publishTokenCleared = { storage: snapshot(), get: secrets.getPublishToken() };
  // The Gemini key for shared chapters: never read as the owner's own Gemini
  // key, and never counted as one (docs/plans/share-matn-sharh.md, PR 1).
  secrets.setShareReaderKey('  q-secrets-share-reader-key  ');
  steps.shareReaderKey = { storage: snapshot(), get: secrets.getShareReaderKey(), reads: reads(), hasAnyProviderKey: secrets.hasAnyProviderKey() };
  secrets.setShareReaderKey('');
  steps.shareReaderKeyCleared = { storage: snapshot(), get: secrets.getShareReaderKey() };
  storageMap.clear();
  return steps;
});

// For 3n: the offline model ids, which MODEL_IDS above does not hold, through
// every function 3n moves or that takes a model id, for every provider id.
values('values.offlineModels', () => {
  const ids = [...OFFLINE_MODELS.map((model) => model.id), 'some-unknown-model'];
  const byProvider: Record<string, unknown> = {};
  for (const providerId of PROVIDER_IDS) {
    const byModel: Record<string, unknown> = {};
    for (const model of ids) byModel[model] = registry.findModelOption(providerId, model);
    byProvider[providerId] = { findModelOption: byModel, defaultModelFor: registry.defaultModelFor(providerId) };
  }
  const byModel: Record<string, unknown> = {};
  for (const model of ids) {
    byModel[model] = {
      offlineModelById: offlineModelById(model).id,
      outputCeilingFor: models.outputCeilingFor(model),
      outputConfigFor: models.outputConfigFor(model),
      successorModel: models.successorModel(model),
      isClaudeModel: models.isClaudeModel(model),
      costOf: costOf(model, { inputTokens: 1_000, outputTokens: 500, cacheReadTokens: 2_000, cacheWriteTokens: 300 }),
    };
  }
  return { OFFLINE_MODELS, byProvider, byModel };
});

// Added in 3m (plan Design §8): the legacy-profile inference AppContext ran
// inline, `isClaudeModel(profile.model) ? 'anthropic' : 'gemini'`, now the
// registry's providerIdForModel. Every model id Q knows, the offline ones, and
// the empty string.
values('values.providerIdForModel', () => {
  const ids = [...MODEL_IDS, ...OFFLINE_MODELS.map((model) => model.id), 'some-model', ''];
  return Object.fromEntries(ids.map((model) => [model, registry.providerIdForModel(model)]));
});

// The Explain card's model: one, whatever the profile's (the owner's order of
// 2026-12-22). Until then this section recorded explainModelFor, which followed
// the profile's Claude model; that the reader ignores the profile is check P's
// to show (claude-explain-cut-off, on a Haiku profile).
values('values.explainModel', () => ({ EXPLAIN_MODEL }));

// ------------------------------------------- the SDK-import allowlist (Q12)

// Which files may import `@anthropic-ai/sdk` as a value (a type-only import is
// allowed anywhere), and which may name GEMINI_BASE. Through Phase 3 the
// lists were a superset that still named the call sites building their own
// client or URL; step 3r narrowed them to the end state (plan Design §10):
// the SDK as a value only in translation/anthropic.ts and AnthropicProvider.ts
// (which needs the SDK's error classes in validateKey), GEMINI_BASE only where
// it is defined and in translation/gemini.ts and GeminiProvider.ts (its key
// check's GET). A new file on either list is a decision, made in review.
const SDK_VALUE_IMPORTERS_ALLOWED = [
  'src/translation/anthropic.ts',
  'src/translation/providers/AnthropicProvider.ts',
];
const GEMINI_BASE_USERS_ALLOWED = [
  'src/translation/models.ts', // where it is defined
  'src/translation/gemini.ts',
  'src/translation/providers/GeminiProvider.ts',
];

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(path));
    else if (/\.(ts|tsx|mts)$/.test(entry.name)) out.push(path);
  }
  return out.sort();
}

const sdkImports: { file: string; kind: 'value' | 'type' }[] = [];
const geminiBaseUsers: string[] = [];
const geminiHostFiles: string[] = [];
for (const path of sourceFiles(join(ROOT, 'src'))) {
  const file = relative(ROOT, path).split('\\').join('/');
  const text = readFileSync(path, 'utf8');
  const statements = text.matchAll(/(?:^|\n)\s*(import|export)\s+([^;]*?)\s*from\s*['"]@anthropic-ai\/sdk(?:\/[^'"]*)?['"]/g);
  for (const match of statements) {
    const clause = match[2].trim();
    const named = clause.match(/\{([^}]*)\}/);
    const hasDefaultOrNamespace = clause.replace(/\{[^}]*\}/, '').replace(/^type\s+/, '').replace(/,/g, '').trim() !== '';
    const typeOnly =
      /^type\s/.test(clause) ||
      (!hasDefaultOrNamespace &&
        named !== null &&
        named[1].split(',').map((s) => s.trim()).filter(Boolean).every((s) => s.startsWith('type ')));
    sdkImports.push({ file, kind: typeOnly ? 'type' : 'value' });
  }
  if (/import\s*\(\s*['"]@anthropic-ai\/sdk/.test(text) || /(?:^|\n)\s*import\s+['"]@anthropic-ai\/sdk/.test(text)) {
    sdkImports.push({ file, kind: 'value' });
  }
  if (/\bGEMINI_BASE\b/.test(text)) geminiBaseUsers.push(file);
  if (text.includes('generativelanguage.googleapis.com')) geminiHostFiles.push(file);
}
for (const { file, kind } of sdkImports) {
  if (kind === 'value' && !SDK_VALUE_IMPORTERS_ALLOWED.includes(file)) {
    harnessFail('allowlist', `${file} imports @anthropic-ai/sdk as a value`);
  }
}
for (const file of geminiBaseUsers) {
  if (!GEMINI_BASE_USERS_ALLOWED.includes(file)) harnessFail('allowlist', `${file} names GEMINI_BASE`);
}
for (const file of geminiHostFiles) {
  if (file !== 'src/translation/models.ts') harnessFail('allowlist', `${file} names the Gemini host`);
}

// ------------------------------------------------------------- the result

const scenarioCount = record.filter((entry) => 'requests' in entry).length;
const requestCount = record.reduce((sum, entry) => sum + (Array.isArray(entry.requests) ? entry.requests.length : 0), 0);
const recordFile = {
  check: 'Q — recorded requests (scripts/verify-requests.ts)',
  masked: [
    ...[...MASKED_HEADERS].map((name) => `${name}: ${MASK}`),
    `SyntaxError message: ${SYNTAX_ERROR_MASK}`,
  ],
  pinned: {
    dateNow: new Date(FIXED_NOW).toISOString(),
    mathRandom: 0.5,
    defaultLocale: 'en-US',
    'setTimeout under 60 s': 'recorded in waits, run at 0 ms',
  },
  entries: record,
};
const text = `${JSON.stringify(recordFile, null, 2)}\n`;
const elapsed = ((performance.now() - started) / 1000).toFixed(2);

console.log(`Check Q: ${scenarioCount} call-site scenarios, ${requestCount} requests, ${record.length - scenarioCount} value sections; ${Buffer.byteLength(text).toLocaleString()} bytes; ${elapsed} s.`);
if (scrubbedEnv.length > 0) console.log(`  environment: removed ${scrubbedEnv.join(', ')} for this run (the browser has no process.env)`);
console.log(
  `  SDK imports: ${sdkImports.map(({ file, kind }) => `${file} (${kind})`).join(', ')}\n` +
    `  GEMINI_BASE: ${geminiBaseUsers.join(', ')}`,
);

for (const entry of record) {
  if (entry.unusedResponses) harnessFail(entry.id, `${String(entry.unusedResponses)} canned response(s) not requested`);
}

if (harnessFailures.length > 0) {
  console.log(`\nFAIL: ${harnessFailures.length} harness assertion(s)`);
  for (const failure of harnessFailures) console.log(`  ${failure}`);
  process.exit(1);
}

if (OUT) {
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, text);
  console.log(`  written to ${OUT}`);
  process.exit(0);
}

if (WRITE) {
  mkdirSync(dirname(RECORD_PATH), { recursive: true });
  writeFileSync(RECORD_PATH, text);
  console.log(`  written to ${relative(ROOT, RECORD_PATH)}`);
  process.exit(0);
}

let expectedText: string;
try {
  expectedText = readFileSync(RECORD_PATH, 'utf8');
} catch {
  console.log(`FAIL: no record at ${relative(ROOT, RECORD_PATH)} (run with --write on the old code first)`);
  process.exit(1);
}
if (expectedText === text) {
  console.log(`PASS: identical to ${relative(ROOT, RECORD_PATH)}`);
  process.exit(0);
}

// Report each differing entry with its first differing lines.
const expected = JSON.parse(expectedText) as typeof recordFile;
const expectedById = new Map(expected.entries.map((entry) => [entry.id, entry]));
const actualById = new Map(record.map((entry) => [entry.id, entry]));
const differing: string[] = [];
for (const id of new Set([...expectedById.keys(), ...actualById.keys()])) {
  const before = expectedById.get(id);
  const after = actualById.get(id);
  if (!before || !after) {
    differing.push(`${id}: ${before ? 'missing from this run' : 'not in the record'}`);
    continue;
  }
  const beforeLines = JSON.stringify(before, null, 2).split('\n');
  const afterLines = JSON.stringify(after, null, 2).split('\n');
  const first = beforeLines.findIndex((line, index) => line !== afterLines[index]);
  if (first === -1 && beforeLines.length === afterLines.length) continue;
  const at = first === -1 ? beforeLines.length : first;
  // A request body is one long line, so the excerpt starts a little before the
  // first character that differs rather than at the start of the line.
  const beforeLine = beforeLines[at] ?? '';
  const afterLine = afterLines[at] ?? '';
  let column = 0;
  while (column < beforeLine.length && beforeLine[column] === afterLine[column]) column++;
  const from = column > 120 ? column - 60 : 0;
  const excerpt = (lines: string[]) =>
    lines
      .slice(at, at + 3)
      .map((line, index) => `      ${index === 0 && from > 0 ? `…${line.slice(from, from + 200)}` : line.slice(0, 200)}`)
      .join('\n');
  differing.push(
    `${id}: first difference at line ${at + 1} of the entry, column ${column + 1}\n    record:\n${excerpt(beforeLines)}\n    this run:\n${excerpt(afterLines)}`,
  );
}
if (differing.length === 0) differing.push('(every entry is equal; the header or the formatting differs)');
console.log(`\nFAIL: ${differing.length} entr${differing.length === 1 ? 'y differs' : 'ies differ'} from ${relative(ROOT, RECORD_PATH)}`);
for (const line of differing) console.log(`  ${line}`);
process.exit(1);
