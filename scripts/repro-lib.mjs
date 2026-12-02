// What the local reproduction harness's scripts share: where the owner's data
// is, the checks that keep it and the API keys out of the repository, and the
// readers for the two file formats the deployed app exports.
//
// Why it is its own file. `repro.mjs` (run the cases), `repro-find.mjs`
// (propose cases from the real data) and `repro-compare.mjs` (a free model
// against the owner's cards) all read local-data/, and the rules
// about that folder must be one implementation: a second copy of "is this
// ignored" or "redact the keys" is where one of them stops being true.
//
// The rules, from the owner's request (2026-11-27):
//   * local-data/ is never committed. Every script refuses to start unless git
//     ignores it and tracks nothing under it.
//   * keys.json is read here and nowhere else, by Node. A key reaches the test
//     browser only as the localStorage entry Settings itself writes
//     (services/secrets.ts' names, read from that file so the two cannot
//     drift). No VITE_ variable, no key in src/ or in a recorded response.
//     repro.mjs passes every line it writes to disk or the console, and the
//     error it stops on, through `redactor`, and `assertNoKeyIn` reads the
//     results back; repro-find.mjs loads no key at all. The one place a key
//     is on disk besides keys.json is the test browser's own profile while a
//     run lasts: see "Where the keys are" in repro.mjs. The one place a key
//     is used outside that browser is repro-compare.mjs' `judge`, which the
//     owner allowed for that step: Node sends the Anthropic key to
//     api.anthropic.com, a host the script names itself, and to nothing else.
//   * The dev server must not serve the folder: vite.config.ts denies
//     local-data/ (FOUND_ISSUES 111).
//   * Arabic text is compared with the app's own lib/arabic.ts, loaded through
//     the Vite server (`ssrLoadModule`), never with a regex written here
//     (CLAUDE.md, Style).

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createGunzip } from 'node:zlib';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();

/**
 * The checkout that holds the gitignored data folders.
 *
 * A lane runs in a worktree (`.claude/worktrees/<name>`), and local-data/,
 * hadith-json/, fixtures/ and qul/ exist once, in the main checkout. Rather
 * than junction the owner's data into each worktree (memory: a junction must
 * be removed by hand before `git worktree remove`, or the removal follows it),
 * a folder missing here is looked for there.
 */
function mainCheckout() {
  // `--git-common-dir` is `<main checkout>/.git` from any worktree.
  return resolve(ROOT, git('rev-parse', '--git-common-dir'), '..');
}

/** `name` in this checkout, else in the main one; null when neither has it. */
export function sharedFolder(name) {
  const here = join(ROOT, name);
  if (existsSync(here)) return here;
  const there = join(mainCheckout(), name);
  return existsSync(there) ? there : null;
}

/**
 * Refuse to run unless git ignores local-data/ and tracks nothing in it.
 *
 * Asked of git itself, in the checkout that holds the folder, with a path
 * inside it: a pattern that names the folder but does not match (a missing
 * slash, a negation further down) fails here instead of at the next
 * `git add -A`.
 */
export function assertDataIgnored(dataDir) {
  const checkout = resolve(dataDir, '..');
  const run = (...args) => execFileSync('git', args, { cwd: checkout, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  try {
    run('check-ignore', '-q', 'local-data/keys.json');
  } catch {
    throw new Error(
      `git does not ignore local-data/ in ${checkout}. Add the anchored pattern /local-data/ to .gitignore ` +
        '(CLAUDE.md, trap 1) before anything is created there. Nothing was read or written.',
    );
  }
  const tracked = run('ls-files', '--', 'local-data');
  if (tracked !== '') {
    throw new Error(`git tracks files under local-data/ in ${checkout}:\n${tracked}\nNothing was read or written.`);
  }
}

/** What local-data/ holds: every book export, the newest work backup, keys, cases. */
export function listData(dataDir) {
  const names = readdirSync(dataDir).filter((name) => statSync(join(dataDir, name)).isFile());
  const books = names.filter((name) => /\.hashiya(\s*\(\d+\))?\.gz$/.test(name) || name.endsWith('.hashiya')).sort();
  // The backup's name carries its date (`hashiya-work-2026-11-27.json`), so
  // the last by name is the newest.
  const backups = names.filter((name) => /^hashiya-work-.*\.json$/.test(name)).sort();
  return {
    books: books.map((name) => join(dataDir, name)),
    backup: backups.length ? join(dataDir, backups.at(-1)) : null,
    olderBackups: backups.slice(0, -1),
    keys: names.includes('keys.json') ? join(dataDir, 'keys.json') : null,
    cases: names.includes('cases.json') ? join(dataDir, 'cases.json') : null,
  };
}

/**
 * The localStorage names Settings saves each key under, read from
 * services/secrets.ts so a rename there cannot leave the harness writing a
 * name the app no longer reads.
 */
export function secretStorageNames() {
  const source = readFileSync(join(ROOT, 'src/services/secrets.ts'), 'utf8');
  const names = {};
  for (const id of ['anthropic', 'gemini']) {
    const found = new RegExp(`${id}: '([^']+)'`).exec(source);
    if (!found) throw new Error(`services/secrets.ts no longer names a localStorage entry for ${id}`);
    names[id] = found[1];
  }
  // sunnah.com's key is not a provider's, so secrets.ts names it on its own.
  const sunnah = /const SUNNAH_KEY = '([^']+)'/.exec(source);
  if (!sunnah) throw new Error('services/secrets.ts no longer names a localStorage entry for the sunnah.com key');
  names.sunnah = sunnah[1];
  return names;
}

/**
 * The keys in keys.json, and which are usable.
 *
 * A value that does not look like its provider's key (the file as first made
 * held two placeholders) counts as missing and is never sent anywhere: a
 * placeholder sent to a provider is a 401 that reads like a wrong key. Only
 * the shape is tested and only a yes or no leaves this function.
 */
export function loadKeys(path) {
  const empty = { values: {}, missing: ['gemini', 'anthropic'], why: 'local-data/keys.json is missing' };
  if (!path) return empty;
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return { ...empty, why: 'local-data/keys.json is not JSON' };
  }
  const shapes = { gemini: /^AIza[\w-]{30,}$/, anthropic: /^sk-ant-[\w-]{20,}$/ };
  const values = {};
  const missing = [];
  for (const [id, shape] of Object.entries(shapes)) {
    const value = typeof parsed?.[id] === 'string' ? parsed[id].trim() : '';
    if (shape.test(value)) values[id] = value;
    else missing.push(id);
  }
  // sunnah.com's key is optional: without it the harness runs as it always
  // did, sunnah.com unasked. Its shape is not published; an AWS API Gateway
  // key is 20 to 128 letters and digits, which is all that is tested. It is
  // in `values`, so the redactor and assertNoKeyIn cover it like the others,
  // and it is never in `missing`, so no case is skipped for want of it.
  const sunnah = typeof parsed?.sunnah === 'string' ? parsed.sunnah.trim() : '';
  if (/^[A-Za-z0-9]{20,128}$/.test(sunnah)) values.sunnah = sunnah;
  return {
    values,
    missing,
    why: missing.length
      ? `keys.json has no usable ${missing.join(' or ')} key (empty, or not the shape that provider's keys have)`
      : null,
  };
}

/** A function that replaces every key value in a string; used on all output. */
export function redactor(keys) {
  const values = Object.values(keys.values).filter((value) => value.length >= 8);
  return (text) => {
    let out = String(text);
    for (const value of values) out = out.split(value).join('[key removed]');
    return out;
  };
}

/** Fail if any file under `dir` holds a key. Read back from disk, after the run. */
export function assertNoKeyIn(dir, keys) {
  const values = Object.values(keys.values).filter((value) => value.length >= 8);
  if (values.length === 0 || !existsSync(dir)) return;
  const walk = (folder) => {
    for (const name of readdirSync(folder)) {
      const path = join(folder, name);
      if (statSync(path).isDirectory()) walk(path);
      else {
        const bytes = readFileSync(path);
        for (const value of values) {
          if (bytes.includes(Buffer.from(value, 'utf8'))) {
            throw new Error(`an API key is in ${path}. Delete that file; this is a harness bug.`);
          }
        }
      }
    }
  };
  walk(dir);
}

/**
 * One per-book transfer file (library/transfer.ts: NDJSON, gzipped), read the
 * way the app reads it: a header line, then page lines, then block lines.
 * Blocks come back in the app's field names.
 */
export async function readBookFile(path) {
  const raw = createReadStream(path);
  const lines = createInterface({ input: path.endsWith('.gz') ? raw.pipe(createGunzip()) : raw });
  let header = null;
  const pages = new Map();
  const blocks = [];
  for await (const line of lines) {
    if (line.trim() === '') continue;
    const record = JSON.parse(line);
    if (record.kind === 'header') header = record;
    else if (record.kind === 'page') pages.set(record.p, { pageIndex: record.p, volume: record.v, printPage: record.s });
    else if (record.kind === 'block') {
      blocks.push({
        id: record.id,
        pageId: record.g,
        pageIndex: Number(/:p(\d+)$/.exec(record.g)?.[1] ?? NaN),
        order: record.o,
        type: record.t,
        text: record.x,
        hadithNumber: record.h,
        tocNodeId: record.n,
        spans: record.z ?? [],
      });
    }
  }
  if (!header) throw new Error(`${path} has no header line: not a book export file`);
  blocks.sort((a, b) => a.order - b.order);
  return { path, book: header.book, toc: header.toc, counts: header.counts, pages, blocks };
}

/** Only the header of a book file, without reading the rest of it. */
export async function readBookHeader(path) {
  const raw = createReadStream(path);
  const lines = createInterface({ input: path.endsWith('.gz') ? raw.pipe(createGunzip()) : raw });
  try {
    for await (const line of lines) {
      if (line.trim() === '') continue;
      const record = JSON.parse(line);
      if (record.kind !== 'header') throw new Error(`${path} does not start with a header line`);
      return { path, book: record.book, counts: record.counts };
    }
  } finally {
    lines.close();
    raw.destroy();
  }
  throw new Error(`${path} is empty`);
}

/** The work backup, parsed. The file is only ever read. */
export function readBackup(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/**
 * What kind of work a book is, from Shamela's own category, and the role that
 * kind should have been imported with. `fits` is false for the mistake the
 * import screen allows: a dictionary or a biographical work left as 'reading',
 * which keeps it out of every lookup (dictionary/dictionaryService.ts reads
 * role 'dictionary'; biography/service.ts and retrieval/sharh.ts read role
 * 'reference' with the category).
 */
export function roleFit(book) {
  const category = book.category ?? '';
  let kind = 'a book to read';
  let wanted = null;
  if (category.includes('المعاجم')) [kind, wanted] = ['a dictionary', ['dictionary']];
  else if (category.includes('التراجم')) [kind, wanted] = ['a biographical work', ['reference']];
  else if (category.includes('شروح الحديث')) [kind, wanted] = ['a ḥadīth commentary', ['reading', 'reference']];
  const fits = wanted === null ? book.role === 'reading' || book.role === 'reference' : wanted.includes(book.role);
  return { kind, wanted, fits };
}

/** A Vite dev server for the app, on this machine only. */
export async function startVite({ listen }) {
  const { createServer } = await import('vite');
  const server = await createServer({
    root: ROOT,
    logLevel: 'warn',
    // In the system's temporary folder, one per checkout. Not the default,
    // which would make a node_modules/ inside a worktree and hide the main
    // checkout's from tools that stop at the first one they find; and not
    // .verify/, where it first was: `npm run verify` empties that folder, and
    // a server that starts on an empty cache optimises its dependencies again
    // and reloads the page under the run (it stopped the first paid run).
    cacheDir: join(tmpdir(), `torjuman-repro-vite-${createHash('sha1').update(ROOT).digest('hex').slice(0, 10)}`),
    server: { host: '127.0.0.1', strictPort: false, open: false },
  });
  if (listen) await server.listen();
  return server;
}

/**
 * A reply as the model sent it, from the text Playwright gives for it.
 *
 * Gemini streams `text/event-stream` with no charset, and Chromium reads such
 * a body as windows-1252: `response.text()` gave the UTF-8 reply as «â€”» for
 * «—», and `response.body()` the same text encoded again, so neither has the
 * bytes (measured, FOUND_ISSUES 134). Every windows-1252 character stands for
 * one byte, so the bytes are rebuilt and decoded as UTF-8. A text that is not
 * such a reading (a reply whose charset was given, read right) has a
 * character outside windows-1252 or does not decode, and is returned as it
 * is. Used by repro.mjs as it records and by repro-verses.mjs for recordings
 * made before.
 */
const CP1252 = new TextDecoder('windows-1252');
const BYTE_OF = new Map(Array.from({ length: 256 }, (_, byte) => [CP1252.decode(new Uint8Array([byte])), byte]));
export function asSent(text) {
  const bytes = [];
  for (const c of text) {
    if (!BYTE_OF.has(c)) return text;
    bytes.push(BYTE_OF.get(c));
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes));
  } catch {
    return text;
  }
}
