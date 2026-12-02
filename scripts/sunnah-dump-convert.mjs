// sunnah.com's own data dump (HadithTable.sql.gz) → one file per collection
// in the hadith-json shape Settings → Ḥadīth English imports.
//
//   node scripts/sunnah-dump-convert.mjs <HadithTable.sql.gz> <outDir> [--books <books.json>] [--fetch-books]
//
// Why a script on the PC and not an import in the app (docs/plans/
// sunnah-dump-import.md, Design 1): the dump is 98 MB of MySQL with
// sunnah.com's own markup, it reaches the owner through a browser (the
// site's Cloudflare check refuses scripts), and the app already has a careful
// import for this shape. So the app learns only the four optional fields
// below, not SQL.
//
// What it writes per collection, beside what hadith-json carries:
//   sunnahNumber  the number as sunnah.com cites it ("6116", "8 a",
//                 "5208, 5209", "Introduction 92"); absent where the dump
//                 has none (2 rows of Nasāʾī)
//   urn           sunnah.com's arabicURN, stable from one dump to the next
//   grade         englishgrade1 as given ("Sahih", "Darussalam: Hasan"),
//                 absent where empty
//   matnSpan      [[start, end], …] character offsets in `arabic` of the
//                 text the dump marks [matn]…[/matn]; absent where unmarked
//
// Order. Rows are written so that the reader's sort (chapter, then idInBook)
// gives sunnah.com's number order: Muslim's «Introduction n» first, then the
// leading number, then the narration's letter. Riyāḍ's and the Forty's
// positions then equal their numbers, as with hadith-json (the measurement
// script checks every row). The dump's own URN order is not number order.
//
// The English. The dump holds sunnah.com's raw text: HTML, and honorifics as
// tokens («(PBUH)», «(saws)», «(may peace be upon him)», «Allah's Apostle»).
// The site and its API show the tokens as «(ﷺ)» and «Allah's Apostle» as
// «Allah's Messenger (ﷺ)»; that is all this script renders. Measured
// against the API's own answers (scripts/measure-sunnah-dump.ts --api): 4 of
// 9 identical, and the other 5 differ only by an «(ﷺ)» the live site adds
// after «the Prophet» or «Messenger of Allah» where the dump has none, or a
// space. That insertion is not copied: the site leaves it out in a vocative,
// the shahāda and beside Tirmidhī's own «(s.a.w)», a rule not visible from
// here, and guessing it would add words sunnah.com's file does not have.
// hadith-json is no yardstick for this: it is an older scrape with its own
// edits (it drops Riyāḍ's takhrīj and the Forty's bracketed words).
//
// Book names. The dump has none. With --fetch-books the script asks
// api.sunnah.com once per collection (/collections/{name}/books) with the key
// in local-data/keys.json ("sunnah"), sent only in the X-API-Key header to
// api.sunnah.com and never printed, and saves the names to the --books file
// for later dumps. Without it, a missing name is written as «Book n».
//
// Untrusted input: the dump is parsed, never executed. Run it from outside
// the folder that holds the dump. Nothing it reads or writes is committed:
// local-data/ is gitignored.
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createGunzip } from 'node:zlib';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * The collections converted (owner's answers 1, 2 and 10: no Mālik, ad-Dārimī
 * or Aḥmad), with the titles `detectCollection` in retrieval/hadithJson.ts
 * recognises — they must stay equal to HADITH_JSON_COLLECTIONS' `titles[0]`
 * and `arabicTitle`, which the measurement checks by reading every file with
 * the app's own reader — and the row count the dump is expected to hold.
 */
const COLLECTIONS = [
  { slug: 'bukhari', dump: 'bukhari', english: 'sahih al-bukhari', arabic: 'صحيح البخاري', rows: 7277 },
  { slug: 'muslim', dump: 'muslim', english: 'sahih muslim', arabic: 'صحيح مسلم', rows: 7459 },
  { slug: 'abudawud', dump: 'abudawud', english: 'sunan abi dawud', arabic: 'سنن أبي داود', rows: 5276 },
  { slug: 'tirmidhi', dump: 'tirmidhi', english: "jami' al-tirmidhi", arabic: 'جامع الترمذي', rows: 4053 },
  { slug: 'nasai', dump: 'nasai', english: "sunan al-nasa'i", arabic: 'سنن النسائي', rows: 5768 },
  { slug: 'ibnmajah', dump: 'ibnmajah', english: 'sunan ibn majah', arabic: 'سنن ابن ماجه', rows: 4345 },
  { slug: 'riyadussalihin', dump: 'riyadussalihin', english: 'riyad as-salihin', arabic: 'رياض الصالحين', rows: 1896 },
  // Nawawī's Forty is book 1 of the dump's `forty`; books 2 and 3 are other forties.
  { slug: 'nawawi40', dump: 'forty', book: '1', english: 'the forty hadith of imam nawawi', arabic: 'الأربعون النووية', rows: 42 },
];

// ------------------------------------------------------------------ arguments

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => {
  const at = args.indexOf(name);
  return at === -1 ? undefined : args[at + 1];
};
const [dumpPath, outDir] = args.filter((arg, i) => !arg.startsWith('--') && args[i - 1] !== '--books');
if (!dumpPath || !outDir) {
  console.error('Usage: node scripts/sunnah-dump-convert.mjs <HadithTable.sql.gz> <outDir> [--books <books.json>] [--fetch-books]');
  process.exit(2);
}
const booksPath = option('--books') ?? join(outDir, 'books.json');

// ------------------------------------------------------------------ the dump

/**
 * Every row of every INSERT into HadithTable, as objects keyed by the
 * CREATE TABLE's columns. A small MySQL-dump reader: quoted strings with
 * backslash escapes, NULL, and statements across chunk boundaries. Anything
 * that is not HadithTable is skipped.
 */
async function readDump(path) {
  const head = readFileSync(path).subarray(0, 2);
  if (head[0] !== 0x1f || head[1] !== 0x8b) throw new Error(`${path} is not gzip. Download HadithTable.sql.gz from sunnah.com in a browser.`);
  const rows = [];
  let columns = null;
  let table = null;
  let state = 'stmt';
  let stmt = '';
  let tuple = null;
  let field = '';
  let quoted = false;
  let inString = false;
  let escape = false;
  let depth = 0;
  let lineComment = false;
  const unescape = { n: '\n', r: '\r', t: '\t', 0: '\0', Z: '\x1a' };
  const pushField = () => {
    tuple.push(quoted ? field : field.trim() === 'NULL' ? null : field.trim());
    field = '';
    quoted = false;
  };
  const stream = createReadStream(path).pipe(createGunzip());
  stream.setEncoding('utf8');
  for await (const chunk of stream) {
    for (let i = 0; i < chunk.length; i++) {
      const c = chunk[i];
      if (state === 'stmt') {
        if (inString) {
          stmt += c;
          if (escape) escape = false;
          else if (c === '\\') escape = true;
          else if (c === "'") inString = false;
          continue;
        }
        if (lineComment) { if (c === '\n') lineComment = false; continue; }
        if (c === '-' && chunk[i + 1] === '-' && stmt.trim() === '') { lineComment = true; continue; }
        if (c === "'") { inString = true; stmt += c; continue; }
        stmt += c;
        if (/^\s*INSERT\s+INTO/i.test(stmt) && /VALUES\s*$/i.test(stmt.slice(-12))) {
          table = /INSERT\s+INTO\s+`?(\w+)`?/i.exec(stmt)[1];
          state = 'values';
          stmt = '';
          continue;
        }
        if (c === ';') {
          const create = /CREATE TABLE\s+`?(\w+)`?\s*\(([\s\S]*)\)/i.exec(stmt);
          if (create && create[1] === 'HadithTable') columns = [...create[2].matchAll(/^\s*`(\w+)`\s+/gm)].map((m) => m[1]);
          stmt = '';
        }
        continue;
      }
      if (inString) {
        if (escape) { field += unescape[c] ?? c; escape = false; }
        else if (c === '\\') escape = true;
        else if (c === "'") inString = false;
        else field += c;
        continue;
      }
      if (c === "'") { inString = true; quoted = true; continue; }
      if (c === '(' && depth === 0) { depth = 1; tuple = []; field = ''; quoted = false; continue; }
      if (depth === 1) {
        if (c === ',') { pushField(); continue; }
        if (c === ')') {
          pushField();
          depth = 0;
          if (table === 'HadithTable') {
            if (!columns) throw new Error('HadithTable rows came before its CREATE TABLE; not the dump this script knows.');
            rows.push(Object.fromEntries(columns.map((name, index) => [name, tuple[index]])));
          }
          tuple = null;
          continue;
        }
        field += c;
        continue;
      }
      if (c === ';') { state = 'stmt'; table = null; }
    }
  }
  if (!columns) throw new Error('No HadithTable in this file; not sunnah.com\'s dump.');
  for (const needed of ['collection', 'bookNumber', 'hadithNumber', 'arabicURN', 'arabicText', 'englishText', 'englishgrade1', 'last_updated']) {
    if (!columns.includes(needed)) throw new Error(`HadithTable has no column ${needed}; the dump's layout changed, so nothing was written.`);
  }
  return rows;
}

// ------------------------------------------------------------------ the text

/** sunnah.com's own Arabic tags, as the profile of the dump counted them. */
const SUNNAH_TAGS = 'prematn|matn|postmatn|narrator|quran|poem|verse|place|name|commentary';

/**
 * sunnah.com's Arabic markup removed, the text inside the tags kept, and the
 * marked matn's place recorded. The narrators' tooltips (their full names)
 * are attributes, so they go with the tag. HTML goes too: the Forty links its
 * takhrīj («<a href="/bukhari/1/1">[رقم:1]</a>»), and an entity is decoded in
 * the same pass so the matn's offsets stay true. Square brackets that are not
 * one of sunnah.com's tags are the editors' own text («[صحيح]», «[هي]») and
 * stay.
 */
export function cleanArabic(raw) {
  let out = '';
  const spans = [];
  let open = null;
  const tag = new RegExp(`\\[(\\/?)(${SUNNAH_TAGS})(?:\\s[^\\]]*)?\\]|<[^>]+>|&#?[a-z0-9]+;`, 'gi');
  let last = 0;
  for (const match of raw.matchAll(tag)) {
    out += raw.slice(last, match.index);
    last = match.index + match[0].length;
    if (match[0].startsWith('&')) {
      out += decode(match[0]);
      continue;
    }
    if (match[2]?.toLowerCase() === 'matn') {
      if (!match[1]) open = out.length;
      else if (open !== null) { spans.push([open, out.length]); open = null; }
    }
  }
  out += raw.slice(last);
  // Whitespace collapsed after the spans were taken would move them, so the
  // spans are recomputed over the collapsed text.
  const collapsed = collapse(out, spans);
  return collapsed;
}

/** Collapse runs of whitespace and trim, carrying the spans' offsets along. */
function collapse(text, spans) {
  const map = [];
  let out = '';
  let space = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    map[i] = out.length;
    if (/\s/.test(c)) {
      if (!space && out.length > 0) { out += ' '; }
      space = true;
    } else {
      out += c;
      space = false;
    }
  }
  map[text.length] = out.length;
  const trimmed = out.replace(/\s+$/, '');
  const fit = (offset) => Math.min(map[offset], trimmed.length);
  const matnSpan = spans
    .map(([start, end]) => {
      let s = fit(start);
      if (trimmed[s] === ' ') s++;
      return [s, fit(end)];
    })
    .filter(([start, end]) => end > start);
  return { text: trimmed, matnSpan };
}

const ENTITIES = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
const decode = (text) =>
  text
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (whole, name) => ENTITIES[name.toLowerCase()] ?? whole);

/**
 * The honorific tokens as the site renders them (see the header). Every
 * token below was seen in the dump; Tirmidhī's «(s.a.w)» and Nasāʾī's
 * «[SAW]» are left alone, because the API leaves them too.
 */
export function renderHonorifics(text) {
  return text
    .replace(/\s*\((?:PBUH|pbuh|saws|SAWS|saw|SAW|may peace be upon him|peace be upon him|may peace and blessings be upon him)\)/g, ' (ﷺ)')
    .replace(/\bAllah's Apostle\b(?! \(ﷺ\))/g, "Allah's Messenger (ﷺ)")
    .replace(/\bAllah's Apostle\b/g, "Allah's Messenger")
    .replace(/\bApostle of Allah\b/g, 'Messenger of Allah');
}

/**
 * The English as text, split as hadith-json splits it: a first paragraph
 * ending in «:» («Narrated Abu Huraira:») is the narrator line, the rest the
 * text. One without that shape (Muslim's «It is narrated on the authority of
 * …») is all text.
 */
export function cleanEnglish(html) {
  const paragraphs = html
    .replace(/<br\s*\/?>/gi, '\n')
    .split(/<p[^>]*>|<\/p>|\n\s*\n/i)
    .map((part) => renderHonorifics(decode(part.replace(/<[^>]+>/g, ''))).replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (paragraphs.length > 1 && paragraphs[0].endsWith(':') && paragraphs[0].length <= 200) {
    return { narrator: paragraphs[0], text: paragraphs.slice(1).join(' ') };
  }
  return { narrator: '', text: paragraphs.join(' ') };
}

/** Where a row sorts: «Introduction n» first, then the number, then its letter. */
function orderOf(number) {
  const intro = /^introduction\s+(\d+)\s*([a-z]?)$/i.exec(number);
  if (intro) return [0, Number(intro[1]), intro[2] ?? ''];
  const plain = /^(\d+)\s*([a-z]?)/i.exec(number);
  return plain ? [1, Number(plain[1]), plain[2].toLowerCase()] : null;
}
const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0) || (a[3] ?? 0) - (b[3] ?? 0);

// ------------------------------------------------------------------ books

async function bookNames(slugs) {
  const saved = existsSync(booksPath) ? JSON.parse(readFileSync(booksPath, 'utf8')) : {};
  if (!flag('--fetch-books')) return saved;
  const keys = JSON.parse(readFileSync(join(ROOT, 'local-data/keys.json'), 'utf8'));
  const key = String(keys.sunnah ?? '').trim();
  if (!/^[A-Za-z0-9]{20,128}$/.test(key)) throw new Error('--fetch-books needs a "sunnah" key in local-data/keys.json.');
  for (const name of slugs) {
    if (saved[name]) continue;
    const response = await fetch(`https://api.sunnah.com/v1/collections/${name}/books?limit=100`, { headers: { 'X-API-Key': key } });
    if (!response.ok) throw new Error(`sunnah.com answered ${response.status} for the books of ${name}.`);
    const body = await response.json();
    saved[name] = Object.fromEntries(
      (body.data ?? []).map((book) => [String(book.bookNumber), {
        english: book.book?.find((entry) => entry.lang === 'en')?.name ?? '',
        arabic: book.book?.find((entry) => entry.lang === 'ar')?.name ?? '',
      }]),
    );
    console.log(`  book names of ${name}: ${Object.keys(saved[name]).length}`);
    // Well under sunnah.com's 5 a second.
    await new Promise((done) => setTimeout(done, 300));
  }
  mkdirSync(dirname(booksPath), { recursive: true });
  writeFileSync(booksPath, JSON.stringify(saved, null, 1));
  return saved;
}

// ------------------------------------------------------------------ convert

const rows = await readDump(dumpPath);
const books = await bookNames([...new Set(COLLECTIONS.map((c) => c.dump))]);
mkdirSync(outDir, { recursive: true });
const convertedAt = new Date().toISOString();
const report = [];

for (const collection of COLLECTIONS) {
  const own = rows
    .filter((row) => row.collection === collection.dump && (!collection.book || row.bookNumber === collection.book))
    .sort((a, b) => Number(a.arabicURN) - Number(b.arabicURN));
  if (own.length !== collection.rows) {
    throw new Error(`${collection.slug}: the dump has ${own.length} rows, ${collection.rows} expected. Nothing was written for it; the dump changed shape.`);
  }

  // A row with no number sorts directly after the row before it in URN order.
  let previous = [1, 0, ''];
  const keyed = own.map((row, index) => {
    const number = String(row.hadithNumber ?? '').trim();
    const order = number ? orderOf(number) : null;
    const key = order ? [...order, 0] : [...previous.slice(0, 3), index + 1];
    if (order) previous = order;
    return { row, number, key };
  });
  const unordered = keyed.filter((item) => item.number && !orderOf(item.number));
  if (unordered.length) throw new Error(`${collection.slug}: numbers this script cannot order: ${unordered.slice(0, 5).map((item) => item.number).join(', ')}`);
  keyed.sort((a, b) => compare(a.key, b.key));

  // Books in the order their first ḥadīth appears, so the reader's sort by
  // chapter, then idInBook, keeps the number order above.
  const bookOrder = [];
  for (const { row } of keyed) if (!bookOrder.includes(row.bookNumber)) bookOrder.push(row.bookNumber);
  const chapterOf = new Map(bookOrder.map((book, index) => [book, index + 1]));
  const names = books[collection.dump] ?? {};

  let newest = '';
  const hadiths = keyed.map(({ row, number }, index) => {
    const arabic = cleanArabic(row.arabicText ?? '');
    const grade = (row.englishgrade1 ?? '').replace(/<[^>]+>/g, '').trim();
    if ((row.last_updated ?? '') > newest) newest = row.last_updated;
    return {
      id: Number(row.arabicURN),
      idInBook: index + 1,
      chapterId: chapterOf.get(row.bookNumber),
      bookId: 1,
      arabic: arabic.text,
      english: cleanEnglish(row.englishText ?? ''),
      ...(number ? { sunnahNumber: number } : {}),
      urn: Number(row.arabicURN),
      ...(grade ? { grade } : {}),
      ...(arabic.matnSpan.length ? { matnSpan: arabic.matnSpan } : {}),
    };
  });

  const file = {
    id: 1,
    metadata: {
      id: 1,
      length: hadiths.length,
      arabic: { title: collection.arabic, author: '', introduction: '' },
      english: { title: collection.english, author: '', introduction: '' },
      source: 'sunnah.com HadithTable dump',
      dumpUpdated: newest,
      convertedAt,
    },
    chapters: bookOrder.map((book, index) => ({
      id: index + 1,
      bookId: 1,
      bookNumber: book,
      arabic: names[book]?.arabic ?? '',
      english: names[book]?.english || `Book ${book}`,
    })),
    hadiths,
  };
  writeFileSync(join(outDir, `${collection.slug}.json`), JSON.stringify(file));
  report.push(`${collection.slug.padEnd(15)} ${String(hadiths.length).padStart(5)} ḥadīth, ${bookOrder.length} books (${bookOrder.filter((b) => names[b]?.english).length} named), dump updated ${newest.slice(0, 10)}, ${hadiths.filter((h) => !h.sunnahNumber).length} without a number`);
}
console.log(report.join('\n'));
console.log(`Written to ${outDir}`);
