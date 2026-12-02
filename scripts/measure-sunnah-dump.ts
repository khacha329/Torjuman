// Measure scripts/sunnah-dump-convert.mjs's output before the app uses it
// (docs/plans/sunnah-dump-import.md, Design 6):
//
//   npm run measure:sunnah-dump -- <convertedDir> <hadithJsonDir> [<report.md>]
//
// Through the app's own reader (`readHadithJson`), so "accepted" means what
// Settings would accept. Then, per collection:
//   - Riyāḍ and the Forty: is every row's position its sunnah.com number, as
//     their citable numbers require?
//   - the others: how often the reader's order steps back in sunnah.com's
//     numbers (adjacent pairs only; the converter writes number order);
//   - leftover markup: sunnah.com's own tags, HTML or entities in the Arabic
//     (plain square brackets are the editors' text and are not counted),
//     HTML or entities in the English;
//   - leftover honorific tokens, double «(ﷺ)», «(ﷺ)» after another prophet
//     or an angel (must be 0), and «Allah's Apostle» in every spelling, with
//     the converter's own pattern (scripts/sunnah-dump-text.mjs), so the
//     file's --honorifics mode can be checked;
//   - how many entries carry a narrator line, and how many have no English;
//   - the English against hadith-json's, every entry paired by text (the
//     four-word vote of the Part 1 report): identical, identical but for
//     spacing and quotation marks, or different, with the differences grouped
//     by the first word pair where they part. For information: hadith-json is
//     an older scrape with edits of its own, so a difference here is not an
//     error of the converter;
//   - with --api, the English against the API answers saved on the PC
//     (single ḥadīth and book pages, so lettered numbers too), word by word:
//     every stretch where they differ is listed. The API returns sunnah.com's
//     rows as edited since the dump, so this shows what changed, not a
//     rendering rule;
//   - the narrator line split as hadith-json splits it;
//   - grades and marked matn.
//
// Reads the owner's local files only and sends nothing. Its report names
// ḥadīth by number and quotes at most a few English words of a difference, so
// it can be pasted into a PR; the files themselves are never committed.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { letterFold } from '../src/lib/arabic';
import { composeEnglish, readHadithJson } from '../src/retrieval/hadithJson';
import type { HadithJsonEntry } from '../src/types';
// @ts-expect-error -- a plain .mjs module with no type declarations; only a RegExp is read.
import { HONORIFIC_TOKEN, NOT_THE_PROPHET } from './sunnah-dump-text.mjs';

const argv = process.argv.slice(2);
const apiAt = argv.indexOf('--api');
const apiDir = apiAt === -1 ? undefined : argv[apiAt + 1];
const positional = argv.filter((arg, i) => !arg.startsWith('--') && argv[i - 1] !== '--api');
const [convertedDir, hadithJsonDir, reportPath = join(convertedDir ?? '.', 'measure-report.md')] = positional;
if (!convertedDir || !hadithJsonDir) {
  console.error('Usage: npm run measure:sunnah-dump -- <convertedDir> <hadithJsonDir> [<report.md>] [--api <dir of saved API answers>]');
  process.exit(2);
}

/** hadith-json's file names, where they are not the slug. */
const HADITH_JSON_FILE: Record<string, string> = { riyadussalihin: 'riyad_assalihin.json' };

interface DumpExtras { sunnahNumber?: string; urn?: number; grade?: string; matnSpan?: [number, number][] }

const lines: string[] = ['# The sunnah.com dump, converted, against hadith-json', '', `Measured ${new Date().toISOString()}.`, ''];
const say = (line = '') => { lines.push(line); console.log(line); };

const shingles = (text: string) => {
  const words = letterFold(text).split(' ').filter(Boolean);
  const out = new Set<string>();
  for (let i = 0; i + 4 <= words.length; i++) out.add(words.slice(i, i + 4).join(' '));
  return [...out];
};
// Spacing, quotation marks and the space before «(ﷺ)» are not differences of
// wording: hadith-json writes «Allah(ﷺ)», the dump «Allah (ﷺ)».
const tidy = (text: string) =>
  text
    .replace(/[“”«»]/g, '"').replace(/[‘’`]/g, "'")
    .replace(/\s*\(ﷺ\)/g, ' (ﷺ)')
    .replace(/\s+([,.;:!?)"'])/g, '$1').replace(/(["'(])\s+/g, '$1')
    .replace(/\s+/g, ' ').trim();
const base = (number?: string) => Number(/^\d+/.exec(number ?? '')?.[0] ?? NaN);

for (const name of readdirSync(convertedDir).filter((file) => file.endsWith('.json') && file !== 'books.json').sort()) {
  const raw = JSON.parse(readFileSync(join(convertedDir, name), 'utf8'));
  const slug = name.replace('.json', '');
  say(`## ${slug}`);
  let reading;
  try {
    // measureOnly: the import refuses six collections until plan step 5; a
    // new dump is measured all the same.
    reading = readHadithJson(raw, name, { measureOnly: true });
  } catch (error) {
    say(`- **Refused by the app's reader:** ${error instanceof Error ? error.message : String(error)}`);
    say();
    continue;
  }
  const entries = reading.entries.map((entry) => entry.value);
  // The reader keeps only its own fields; the converter's extras are read from
  // the file in the reader's order (chapter, then idInBook), which is the
  // order its positions follow.
  const extras: DumpExtras[] = [...raw.hadiths]
    .sort((a: { chapterId: number; idInBook: number }, b: { chapterId: number; idInBook: number }) => a.chapterId - b.chapterId || a.idInBook - b.idInBook);
  say(`- Accepted by the app's reader as ${reading.collection.displayName}: ${entries.length} ḥadīth. ${reading.details.join(' ')}`);
  say(`- Source: ${raw.metadata?.source}, dump updated ${String(raw.metadata?.dumpUpdated ?? '').slice(0, 10)}.`);

  // Numbers.
  const numbered = extras.filter((extra) => extra.sunnahNumber);
  const equal = extras.filter((extra, i) => extra.sunnahNumber && /^\d+$/.test(extra.sunnahNumber) && Number(extra.sunnahNumber) === i + 1).length;
  let backwards = 0;
  const backExamples: string[] = [];
  for (let i = 1; i < extras.length; i++) {
    const a = extras[i - 1].sunnahNumber, b = extras[i].sunnahNumber;
    if (!a || !b || /^introduction/i.test(a) || /^introduction/i.test(b)) continue;
    if (base(b) < base(a)) { backwards++; if (backExamples.length < 4) backExamples.push(`${a} → ${b}`); }
  }
  say(`- Numbers: ${numbered.length} of ${extras.length} carry one; position = number for ${equal}; the order goes back ${backwards} time${backwards === 1 ? '' : 's'}${backExamples.length ? ` (${backExamples.join(', ')})` : ''}.`);

  // Leftovers.
  // sunnah.com's own tags and HTML; plain square brackets are the editors' text.
  const arabicTags = entries.filter((entry) =>
    /\[\/?(?:prematn|matn|postmatn|narrator|quran|poem|verse|place|name|commentary)\b|<[a-z/]|&[a-z#0-9]+;/i.test(entry.arabic)).length;
  const englishTags = entries.filter((entry) => /<[a-z/]|&[a-z#0-9]+;/i.test(composeEnglish(entry))).length;
  const spans = extras.filter((extra) => extra.matnSpan?.length);
  const badSpans = extras.filter((extra, i) => (extra.matnSpan ?? []).some(([s, e]) => s < 0 || e > entries[i].arabic.length || s >= e)).length;
  const graded = extras.filter((extra) => extra.grade).length;
  say(`- Markup left: Arabic ${arabicTags}, English ${englishTags}. Marked matn: ${spans.length} (${badSpans} out of range). Graded: ${graded}.`);
  const tokenPattern = new RegExp((HONORIFIC_TOKEN as RegExp).source, 'gi');
  const count = (pattern: RegExp) => entries.reduce((sum, entry) => sum + (composeEnglish(entry).match(pattern)?.length ?? 0), 0);
  const tokens = count(tokenPattern);
  const doubles = count(/\(ﷺ\)\W{0,3}\(ﷺ\)/g);
  // Every spelling the dump uses: «Allah's», «Allah’s», «Allah 's», «Allah s».
  const apostle = count(/\bAllah\s?['’]?\s?s Apostle\b/gi);
  // «(ﷺ)» after another prophet or an angel: must be 0 (it is the Prophet's alone).
  // Directly after the name, or after a title in apposition to it («David,
  // the Messenger of Allah (ﷺ)», «Moses, Allah's Messenger (ﷺ)»).
  const wrongName = count(new RegExp(
    String.raw`${NOT_THE_PROPHET as string}(?:,?\s+(?:the\s+|Allah\s?['’]?\s?s\s+)?(?:Prophet|Messenger|Apostle)(?:\s+of\s+All(?:a|aa)h)?)?\s*[^\w\s(]{0,2}\s*\(ﷺ\)`,
    'g',
  ));
  const rendered = count(/\(ﷺ\)/g);
  say(`- Honorifics (file written with --honorifics ${raw.metadata?.honorifics ?? '(not recorded)'}): tokens ${tokens}, «Allah's Apostle» ${apostle}, «(ﷺ)» ${rendered}, double «(ﷺ)» ${doubles}, «(ﷺ)» after another prophet or an angel ${wrongName}.`);
  const narrators = entries.filter((entry) => entry.narrator.trim() !== '').length;
  const noEnglish = entries.filter((entry) => composeEnglish(entry) === '').length;
  say(`- Narrator line separate: ${narrators} of ${entries.length}. No English: ${noEnglish}.`);

  // Against hadith-json.
  let hjEntries: HadithJsonEntry[] | null = null;
  try {
    const file = join(hadithJsonDir, HADITH_JSON_FILE[slug] ?? `${slug}.json`);
    hjEntries = readHadithJson(JSON.parse(readFileSync(file, 'utf8')), file).entries.map((entry) => entry.value);
  } catch {
    say('- hadith-json: no file to compare with.');
  }
  if (hjEntries) {
    const index = new Map<string, number[]>();
    entries.forEach((entry, i) => {
      for (const sh of shingles(entry.arabic)) {
        const list = index.get(sh);
        if (list) list.push(i); else index.set(sh, [i]);
      }
    });
    let paired = 0, identical = 0, tidyIdentical = 0, narratorSame = 0;
    const kinds = new Map<string, { count: number; example: string }>();
    for (const hj of hjEntries) {
      const own = shingles(hj.arabic);
      const votes = new Map<number, number>();
      for (const sh of own) for (const i of index.get(sh) ?? []) votes.set(i, (votes.get(i) ?? 0) + 1);
      let best = -1, top = 0;
      for (const [i, v] of votes) if (v > top) { top = v; best = i; }
      if (best < 0 || own.length === 0 || top / own.length < 0.6) continue;
      paired++;
      const ours = entries[best];
      const a = composeEnglish(hj), b = composeEnglish(ours);
      if (tidy(hj.narrator) === tidy(ours.narrator)) narratorSame++;
      if (a === b) { identical++; continue; }
      if (tidy(a) === tidy(b)) { tidyIdentical++; continue; }
      const wa = tidy(a).split(' '), wb = tidy(b).split(' ');
      let k = 0;
      while (k < wa.length && k < wb.length && wa[k] === wb[k]) k++;
      const kind = `${wa[k] ?? '(end)'} | ${wb[k] ?? '(end)'}`;
      const seen = kinds.get(kind);
      if (seen) seen.count++;
      else kinds.set(kind, { count: 1, example: `${slug} ${extras[best].sunnahNumber ?? `#${best + 1}`}: «…${wa.slice(Math.max(0, k - 2), k + 3).join(' ')}…» / «…${wb.slice(Math.max(0, k - 2), k + 3).join(' ')}…»` });
    }
    const differ = paired - identical - tidyIdentical;
    say(`- English against hadith-json, ${paired} of ${hjEntries.length} paired by text: identical ${identical}, identical but for spacing and quotation marks ${tidyIdentical}, different ${differ}. Narrator line the same: ${narratorSame}.`);
    const top = [...kinds.entries()].sort((x, y) => y[1].count - x[1].count).slice(0, 12);
    if (top.length) {
      say('- Where they part first (hadith-json | converted), most frequent:');
      for (const [kind, { count, example }] of top) say(`  - ${count}× \`${kind}\`, e.g. ${example}`);
    }
  }
  say();
}

// Against the API answers saved on the PC: single ḥadīth (`<slug>-<n>.json`)
// and book pages (`<slug>_book<b>_page<p>.json`, whose rows carry lettered
// numbers). Every stretch where the words differ is listed (a word-level
// longest common subsequence), so "differs only by «(ﷺ)»" is shown, not
// assumed.
function wordDiff(a: string[], b: string[]): { api: string; ours: string }[] {
  const n = a.length, m = b.length;
  const table: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  }
  const hunks: { api: string; ours: string }[] = [];
  let i = 0, j = 0, apiRun: string[] = [], ourRun: string[] = [];
  const flush = () => {
    if (apiRun.length || ourRun.length) hunks.push({ api: apiRun.join(' '), ours: ourRun.join(' ') });
    apiRun = []; ourRun = [];
  };
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) { flush(); i++; j++; }
    else if (j < m && (i === n || table[i][j + 1] >= table[i + 1][j])) ourRun.push(b[j++]);
    else apiRun.push(a[i++]);
  }
  flush();
  return hunks;
}

if (apiDir) {
  say('## Against the API (sunnah.com\'s rows as they are now)');
  const strip = (html: string) => html.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
  type ApiHadith = { collection?: string; hadithNumber?: string; hadith?: { lang: string; body: string }[] };
  const answers: { slug: string; number: string; english: string; from: string }[] = [];
  const skipped: string[] = [];
  for (const name of readdirSync(apiDir).filter((file) => file.endsWith('.json')).sort()) {
    let body: ApiHadith & { data?: ApiHadith[] };
    try { body = JSON.parse(readFileSync(join(apiDir, name), 'utf8')); } catch { skipped.push(`${name} (not JSON)`); continue; }
    const items = body.data ?? (body.hadith ? [body] : []);
    if (!items.length) { skipped.push(`${name} (no ḥadīth: an error or a listing)`); continue; }
    for (const item of items) {
      const english = item.hadith?.find((entry) => entry.lang === 'en');
      if (!english || !item.collection || !item.hadithNumber) continue;
      answers.push({ slug: item.collection === 'forty' ? 'nawawi40' : item.collection, number: String(item.hadithNumber).trim(), english: strip(english.body), from: name });
    }
  }
  let identical = 0;
  for (const answer of answers) {
    let rows: { sunnahNumber?: string; english: { narrator: string; text: string } }[];
    try { rows = JSON.parse(readFileSync(join(convertedDir, `${answer.slug}.json`), 'utf8')).hadiths; } catch { continue; }
    const row = rows.find((candidate) => candidate.sunnahNumber === answer.number);
    if (!row) { say(`- ${answer.slug} ${answer.number}: not in the converted file.`); continue; }
    const theirs = tidy(answer.english).split(' '), ours = tidy(composeEnglish(row.english)).split(' ');
    const hunks = wordDiff(theirs, ours);
    if (!hunks.length) { identical++; say(`- ${answer.slug} ${answer.number}: identical.`); continue; }
    say(`- ${answer.slug} ${answer.number}: ${hunks.length} difference${hunks.length === 1 ? '' : 's'}: ` +
      hunks.slice(0, 6).map((h) => `API «${h.api || '–'}» / converted «${h.ours || '–'}»`).join('; ') + (hunks.length > 6 ? '; …' : ''));
  }
  say(`- ${identical} of ${answers.length} identical.${skipped.length ? ` Skipped: ${skipped.join(', ')}.` : ''}`);
  say();
}
writeFileSync(reportPath, lines.join('\n') + '\n');
console.log(`Report: ${reportPath}`);
