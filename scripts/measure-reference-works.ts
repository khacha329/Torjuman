// The reference-works audit (docs/plans/reference-works.md): how the
// biography lookup and the sharḥ lookup behave on the owner's real books.
// Measurement, not a check: it prints numbers for
// local-data/results/reference-audit.md and fails nothing.
//
//   npm run measure:reference-works -- bio|sharh|glyphs|all
//
// Owner's PC only: it reads the owner's exports in local-data/ and turath's
// files in local-data/turath/ (see scripts/referenceWorks.ts), all gitignored,
// and runs the app's own index, lookup, entry reader and sharḥ search over
// them. Every name and ḥadīth sampled is listed, so the result can be checked
// by hand.

import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { BiographyEntry, Block, TocNode } from '../src/types';
import { hasTurath, loadExport, loadTurath, memoryStorage, turathHeadingsAsTheAppReads, type LoadedBook } from './referenceWorks';

const { buildBiographyIndex, entryNumberOf } = await import('../src/biography/buildIndex');
const { lookupBiography } = await import('../src/biography/lookup');
const { entryBlocks } = await import('../src/biography/service');
const { foldName } = await import('../src/retrieval/narrator');

const mode = process.argv[2] ?? 'all';
const outDir = join(process.cwd(), 'local-data', 'results', 'reference-audit');
mkdirSync(outDir, { recursive: true });
const out: string[] = [];
const say = (line = '') => {
  out.push(line);
  console.log(line);
};

// ---------------------------------------------------------------------------
// The sample: 30 names as Riyāḍ (the owner's 9260) prints them after «وعن»,
// which is what a reader selects. 22 of the most frequent Companions, three
// rarer ones in the long kunya-first form, five narrators who are not
// Companions. `who` is the person, matched against each work's contents
// lines (folded) to say which entry is the right one.
// ---------------------------------------------------------------------------
const SAMPLE: { printed: string; who: RegExp; companion: boolean }[] = [
  { printed: 'أبي هريرة', who: /ابو هريره|عبد الرحمن بن صخر/, companion: true },
  { printed: 'أنس', who: /^انس بن مالك بن النضر|^انس بن مالك الانصاري|^انس بن مالك$|^انس بن مالك خادم/, companion: true },
  { printed: 'عائشة', who: /^عايشه بنت (الصديق )?ابو بكر|^عايشه ام المومنين|^ام المومنين عايشه/, companion: true },
  { printed: 'ابن عمر', who: /^عبد الله بن عمر بن الخطاب/, companion: true },
  { printed: 'جابر', who: /^جابر بن عبد الله بن (عمرو بن )?حرام|^جابر بن عبد الله الانصاري|^جابر بن عبد الله$/, companion: true },
  { printed: 'ابن عباس', who: /^عبد الله بن عباس|^ابن عباس/, companion: true },
  { printed: 'ابن مسعود', who: /^عبد الله بن مسعود/, companion: true },
  { printed: 'أبي سعيد الخدري', who: /ابو سعيد الخدري|^سعد بن مالك بن سنان/, companion: true },
  { printed: 'عبد الله بن عمرو بن العاص', who: /^عبد الله بن عمرو? بن العاص/, companion: true },
  { printed: 'أبي موسى الأشعري', who: /ابو موسي الاشعري|^عبد الله بن قيس بن سليم/, companion: true },
  { printed: 'أبي ذر', who: /ابو ذر (جندب|الغفاري)|^جندب بن جناده/, companion: true },
  { printed: 'عمر بن الخطاب', who: /^عمر بن الخطاب|^امير المومنين عمر|^الخليفه عمر|^ابو حفص عمر/, companion: true },
  { printed: 'حذيفة', who: /^حذيفه بن اليمان|^حذيفه بن حسل/, companion: true },
  { printed: 'أبي الدرداء', who: /ابو الدرداء|^عويمر بن (زيد|عامر|مالك)/, companion: true },
  { printed: 'علي بن أبي طالب', who: /^علي بن ابو طالب|^امير المومنين علي|^ابو الحسن علي بن ابو طالب/, companion: true },
  { printed: 'سعد بن أبي وقاص', who: /^سعد بن ابو وقاص|^سعد بن مالك بن اهيب|^سعد بن مالك القرشي/, companion: true },
  { printed: 'أم سلمة', who: /^ام سلمه ام المومنين|^ام سلمه بنت ابو اميه|^هند بنت ابو اميه|ام المومنين ام سلمه/, companion: true },
  { printed: 'البراء بن عازب', who: /^البراء بن عازب/, companion: true },
  { printed: 'أبي مسعود البدري', who: /ابو مسعود البدري|ابو مسعود الانصاري|^عقبه بن عمرو بن ثعلبه/, companion: true },
  { printed: 'معاذ بن جبل', who: /^معاذ بن جبل/, companion: true },
  { printed: 'النعمان بن بشير', who: /^النعمان بن بشير/, companion: true },
  { printed: 'أبي بكر الصديق', who: /ابو بكر الصديق|^عبد الله بن عثمان بن عامر/, companion: true },
  { printed: 'أبي اليقظان عمار بن ياسر', who: /^عمار بن ياسر/, companion: true },
  { printed: 'أم هانئ فاختة بنت أبي طالب', who: /^ام هاني|^فاخته بنت ابو طالب/, companion: true },
  { printed: 'أبي نجيح العرباض بن سارية', who: /^ال?عرباض بن ساريه/, companion: true },
  { printed: 'عمرو بن شعيب', who: /^عمرو بن شعيب/, companion: false },
  { printed: 'مسروق', who: /^مسروق بن الاجدع|^مسروق$/, companion: false },
  { printed: 'أبي وائل شقيق بن سلمة', who: /^شقيق بن سلمه|^ابو وايل شقيق/, companion: false },
  { printed: 'قيس بن أبي حازم', who: /^قيس بن ابو حازم/, companion: false },
  { printed: 'زر بن حبيش', who: /^زر بن حبيش/, companion: false },
];

/** A contents line as the index sees it: number and death date off, folded. */
const tocName = (title: string) =>
  foldName(title.replace(/^\s*\[?\s*[0-9٠-٩]+\s*[-–—.)\]]?\s*/, '').replace(/[([][^)\]]*[)\]]/g, ' '));

interface Work {
  id: number;
  title: string;
  loaded: LoadedBook;
  entries: BiographyEntry[];
}

function indexWork(id: number, title: string, loaded: LoadedBook): Work {
  const result = buildBiographyIndex(loaded.book.id, loaded.toc, loaded.book.volumeStarts ?? []);
  say(
    `  ${id} ${loaded.source}: ${loaded.toc.length} contents lines, ${result.personCount} read as people, ` +
      `numbering ${result.usesNumbering ? 'yes' : 'no'}, ${result.entries.length} entries indexed` +
      (result.refusedBecause ? ` — REFUSED: ${result.refusedBecause}` : ''),
  );
  return { id, title, loaded, entries: result.entries };
}

/** Where the entry's own heading block really is, read from the body. */
function headingPage(loaded: LoadedBook, number: string, from: number): number | null {
  // Searched forward from the contents page: Siyar restarts its numbers in
  // every volume, so the first heading with the number anywhere is not it.
  for (let page = Math.max(1, from - 2); page <= from + 40; page++) {
    for (const block of loaded.byPage.get(`${loaded.book.id}:p${page}`) ?? []) {
      if (block.type === 'chapter_title' && entryNumberOf(block.text) === number) return page;
    }
  }
  return null;
}

async function bio() {
  say('# Biographies');
  say();
  say('## Indexes');
  const works: Work[] = [];
  works.push(indexWork(1110, 'أسد الغابة', loadExport(1110)));
  works.push(indexWork(9767, 'الإصابة', loadTurath(9767, 'الإصابة في تمييز الصحابة', 'التراجم والطبقات')));
  say('  (Siyar is measured from its turath copy below; the crawled copy is refused:)');
  const siyarCrawl = indexWork(10906, 'سير أعلام النبلاء (crawl)', loadExport(10906));
  works.push(indexWork(10906, 'سير أعلام النبلاء', loadTurath(10906, 'سير أعلام النبلاء', 'التراجم والطبقات')));
  const turathCopies: Work[] = [];
  for (const [id, title] of [[1110, 'أسد الغابة']] as const) {
    if (hasTurath(id)) turathCopies.push(indexWork(id, title, loadTurath(id, title, 'التراجم والطبقات')));
  }

  // What the fast import stores: the app's own decoding of each turath file
  // (0 contents lines for every rebuilt file until FOUND_ISSUES 220's fix).
  say();
  for (const id of [1110, 9767, 10906]) {
    if (hasTurath(id)) say(`  ${id} turath, decoded as the app decodes it today: ${turathHeadingsAsTheAppReads(id)} contents lines`);
  }
  // al-Iṣāba's lettered entries («٤٨٠٠ ز-», «١٢٠١ أ-», «… [(١)]-»), which
  // entryNumberOf reads as unnumbered (FOUND_ISSUES 222): a number, then a
  // letter or a bracketed number, then the dash.
  const isaba = works.find((work) => work.id === 9767)!;
  const lettered = isaba.loaded.toc.filter(
    (node) =>
      entryNumberOf(node.title) === null &&
      /^\s*\[?\s*[0-9٠-٩]+\s*(?:[ء-ي]|\[?\(\s*[0-9٠-٩]+\s*\)\]?)\s*[-–—]/.test(node.title),
  );
  say(`  9767 turath: ${lettered.length} contents lines numbered with a letter or a bracketed number, read as unnumbered`);

  const books = works.map((work) => ({ id: work.loaded.book.id, title: work.title }));
  const allEntries = works.flatMap((work) => work.entries);
  const storage = memoryStorage(works.map((work) => work.loaded));
  // The turath copies share an id with the crawled ones; give them their own.
  for (const work of turathCopies) {
    const id = `${work.loaded.book.id}-turath`;
    for (const entry of work.entries) entry.bookId = id;
  }
  const turathStorage = memoryStorage(turathCopies.map((work) => ({ ...work.loaded, book: { ...work.loaded.book, id: `${work.loaded.book.id}-turath` } })));

  say();
  say('## The 30 names');
  const rows: string[] = [];
  const totals = new Map<string, Record<string, number>>();
  const detail: unknown[] = [];

  for (const sample of SAMPLE) {
    const lookup = lookupBiography(sample.printed, allEntries, books);
    const record: Record<string, unknown> = { printed: sample.printed, folded: lookup.folded, total: lookup.total, books: {} };
    const cells: string[] = [];
    for (const work of works) {
      const t: Record<string, number> = totals.get(work.title) ?? { present: 0, indexed: 0, found: 0, first: 0, anchored: 0, landedRight: 0, wrongOnly: 0 };
      totals.set(work.title, t);
      const tocHits = work.loaded.toc.filter((node: TocNode) => sample.who.test(tocName(node.title)));
      const targets = work.entries.filter((entry) => sample.who.test(tocName(entry.name)));
      const group = lookup.groups.find((g) => g.bookId === work.loaded.book.id);
      const hits = group?.hits ?? [];
      const rank = hits.findIndex((hit) => targets.some((target) => target.id === hit.entry.id));
      const bookRecord: Record<string, unknown> = {
        inContents: tocHits.map((node) => `${node.title} @${node.pageIndex}`).slice(0, 6),
        indexedTargets: targets.map((entry) => `${entry.name} @${entry.pageIndex}-${entry.endPageIndex}`).slice(0, 6),
        candidates: hits.length,
        targetRank: rank,
        top: hits.slice(0, 5).map((hit) => `${hit.entry.name} (${hit.exact ? 'exact' : hit.matchedAs})`),
      };
      // The same hits, ties within a match kind broken by the entry's length
      // in pages (a major figure's entry is long) instead of alphabetically.
      const span = (entry: BiographyEntry) => entry.endPageIndex - entry.pageIndex;
      const RANK: Record<string, number> = { full: 0, 'ism-nasab': 1, kunya: 2, nisba: 3, ism: 4 };
      const byLength = [...hits].sort((a, b) => (a.exact !== b.exact ? (a.exact ? -1 : 1) : RANK[a.matchedAs] - RANK[b.matchedAs] || span(b.entry) - span(a.entry)));
      const lengthRank = byLength.findIndex((hit) => targets.some((target) => target.id === hit.entry.id));
      bookRecord.lengthRank = lengthRank;
      if (lengthRank >= 0) { t.lenTop3 = (t.lenTop3 ?? 0) + (lengthRank < 3 ? 1 : 0); }
      if (rank >= 0) { t.top3 = (t.top3 ?? 0) + (rank < 3 ? 1 : 0); }
      if (tocHits.length > 0) t.present++;
      if (targets.length > 0) t.indexed++;
      if (rank >= 0) t.found++;
      if (hits.length > 0 && rank < 0 && targets.length > 0) t.wrongOnly++;

      let cell = tocHits.length === 0 ? '—' : targets.length === 0 ? 'not indexed' : rank < 0 ? `miss (${hits.length})` : `#${rank + 1}/${hits.length} (by length #${lengthRank + 1})`;
      // Open the right entry the way the sheet does, and see where it lands.
      const target = rank >= 0 ? hits[rank].entry : targets[0];
      if (target) {
        const reading = await entryBlocks(storage as never, target);
        const truePage = target.entryNumber ? headingPage(work.loaded, target.entryNumber, target.pageIndex) : null;
        const firstText = reading.blocks[0]?.text ?? '';
        const opensOnHeading = reading.anchored && reading.blocks[0]?.type === 'chapter_title';
        const rightName = opensOnHeading && sample.who.test(tocName(firstText.replace(/^\[|\]$/g, '')));
        if (truePage === target.pageIndex) t.first++;
        if (reading.anchored) t.anchored++;
        if (rightName) t.landedRight++;
        bookRecord.landing = {
          contentsPage: target.pageIndex,
          headingPage: truePage,
          anchored: reading.anchored,
          blocks: reading.blocks.length,
          firstBlock: firstText.slice(0, 120),
          missingPages: reading.missingPages.length,
        };
        if (rank >= 0) cell += reading.anchored ? (truePage === target.pageIndex ? ' ✓' : ` page ${target.pageIndex}≠${truePage}`) : ' UNANCHORED';
      }
      (record.books as Record<string, unknown>)[work.title] = bookRecord;
      cells.push(cell);
    }
    rows.push(`| ${sample.printed} | ${lookup.folded} | ${lookup.total} | ${cells.join(' | ')} |`);
    detail.push(record);
  }

  say(`| printed | folded | all | ${works.map((w) => w.title).join(' | ')} |`);
  say(`|---|---|---|${works.map(() => '---').join('|')}|`);
  for (const row of rows) say(row);
  say();
  for (const [title, t] of totals) {
    say(
      `${title}: in contents ${t.present}/30, indexed ${t.indexed}, found by lookup ${t.found}, ` +
        `anchored ${t.anchored}, opens on the right heading ${t.landedRight}, contents page = heading page ${t.first}, ` +
        `only wrong people offered ${t.wrongOnly}, right person in the first three ${t.top3 ?? 0} (ranked by length ${t.lenTop3 ?? 0})`,
    );
  }
  writeFileSync(join(outDir, 'bio-30.json'), JSON.stringify(detail, null, 2));

  say(`Siyar crawled copy: ${siyarCrawl.entries.length} entries, so every name above is a miss on the tablet's copy.`);
  // Crawl against turath, same lookups.
  if (turathCopies.length > 0) {
    say();
    say('## Crawled against turath');
    const turathEntries = turathCopies.flatMap((work) => work.entries);
    for (const work of turathCopies) {
      const crawled = works.find((w) => w.id === work.id)!;
      let same = 0;
      let crawlOnly = 0;
      let turathOnly = 0;
      for (const sample of SAMPLE) {
        const a = lookupBiography(sample.printed, crawled.entries, books).groups[0]?.hits.some((hit) => sample.who.test(tocName(hit.entry.name))) ?? false;
        const b = lookupBiography(sample.printed, turathEntries.filter((e) => e.bookId === `${crawled.loaded.book.id}-turath`), [{ id: `${crawled.loaded.book.id}-turath`, title: 't' }]).groups[0]?.hits.some((hit) => sample.who.test(tocName(hit.entry.name))) ?? false;
        if (a === b) same++;
        else if (a) crawlOnly++;
        else turathOnly++;
      }
      let anchored = 0;
      const sampleEntries = pick(work.entries, 200, 7);
      for (const entry of sampleEntries) if ((await entryBlocks(turathStorage as never, entry)).anchored) anchored++;
      say(`${work.title}: contents ${work.loaded.toc.length} vs ${crawled.loaded.toc.length}; entries ${work.entries.length} vs ${crawled.entries.length}; 30 names same ${same}, crawl only ${crawlOnly}, turath only ${turathOnly}; 200 random turath entries anchored ${anchored}`);
    }
  }

  await cutter(works, SAMPLE);

  // 200 random entries per work through the app's own reader.
  say();
  say('## 200 random entries, the app\'s entry reader');
  for (const work of works) {
    let anchored = 0;
    let rightPage = 0;
    let missingHeading = 0;
    let runsPastNext = 0;
    const failures: string[] = [];
    for (const entry of pick(work.entries, 200, 1)) {
      const reading = await entryBlocks(storage as never, entry);
      const truePage = entry.entryNumber ? headingPage(work.loaded, entry.entryNumber, entry.pageIndex) : null;
      if (truePage === null) missingHeading++;
      if (truePage === entry.pageIndex) rightPage++;
      if (reading.anchored) anchored++;
      else if (failures.length < 8) failures.push(`${entry.name} @${entry.pageIndex} heading@${truePage} first: ${(reading.blocks[0]?.text ?? '').slice(0, 60)}`);
      if (reading.anchored && reading.blocks.slice(1).some((block) => block.type === 'chapter_title' && entryNumberOf(block.text) !== null)) runsPastNext++;
    }
    say(`${work.title}: anchored ${anchored}/200, contents page is the heading's page ${rightPage}/200, no numbered heading in the body ${missingHeading}/200, runs into the next entry ${runsPastNext}`);
    for (const failure of failures) say(`    ${failure}`);
  }
}

/** A seeded sample, so a rerun measures the same entries. */
export function pick<T>(list: T[], count: number, seed: number): T[] {
  let state = seed * 2654435761;
  const random = () => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return state / 0x7fffffff;
  };
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, count);
}


// ---------------------------------------------------------------------------
// The cutter, as a prototype measured here and nowhere else in the app.
//
// An entry starts at the block that OPENS with its own number («٣٨٣٠ -»,
// «١١٤٠٣-», «[١٢٦ -») and whose words include the first word of the
// contents name, whatever type the block was given. It ends just before the
// block that opens with the NEXT indexed entry's number. Footnotes are kept
// apart. The app's reader instead needs a `chapter_title` block, which a
// heading carrying a footnote marker or a sigla never is.
// ---------------------------------------------------------------------------
const DIGITS = '0-9٠-٩';
const OPENING_NUMBER = new RegExp(`^\\s*[\\[(]?\\s*([${DIGITS}]+)\\s*[-–—]`);
const openingNumber = (text: string) => OPENING_NUMBER.exec(text)?.[1] ?? null;
const bare = (text: string) => foldName(text.replace(/[0-9٠-٩]+/g, ' '));

interface Cut {
  ok: boolean;
  startPage: number | null;
  blocks: Block[];
  footnotes: Block[];
  endFound: boolean;
  endNameOk: boolean;
  foreign: number;
  pages: number;
}

const pageOf = (block: Block) => Number(/:p(\d+)$/.exec(block.pageId)![1]);

function cutEntry(loaded: LoadedBook, entry: BiographyEntry, next: BiographyEntry | undefined): Cut {
  const empty: Cut = { ok: false, startPage: null, blocks: [], footnotes: [], endFound: false, endNameOk: false, foreign: 0, pages: 0 };
  if (!entry.entryNumber) return empty;
  const firstWord = bare(entry.name).split(' ').filter((w) => w !== 'ابو' && w !== 'ام' && w !== 'بن')[0] ?? '';
  const nextFirst = next ? bare(next.name).split(' ').filter((w) => w !== 'ابو' && w !== 'ام' && w !== 'بن')[0] ?? '' : '';
  const blocks: Block[] = [];
  const footnotes: Block[] = [];
  let started = false;
  let startPage: number | null = null;
  let foreign = 0;
  for (let page = entry.pageIndex; page <= entry.pageIndex + 60; page++) {
    const list = loaded.byPage.get(`${loaded.book.id}:p${page}`);
    if (!list) continue;
    for (const block of list) {
      if (block.type === 'footnote') {
        if (started) footnotes.push(block);
        continue;
      }
      const number = openingNumber(block.text);
      if (!started) {
        if (number === entry.entryNumber && bare(block.text).includes(firstWord)) {
          started = true;
          startPage = page;
          blocks.push(block);
        }
        continue;
      }
      if (next?.entryNumber && number === next.entryNumber) {
        return { ok: true, startPage, blocks, footnotes, endFound: true, endNameOk: bare(block.text).includes(nextFirst), foreign, pages: page - startPage! + 1 };
      }
      if (number !== null) foreign++;
      blocks.push(block);
    }
    if (!started && page > entry.pageIndex + 1) return empty;
  }
  return { ok: started, startPage, blocks, footnotes, endFound: false, endNameOk: false, foreign, pages: 61 };
}

/** The name line: the entry's first body text, sigla off, to its first «،» or «.». */
function nameLine(cut: Cut): string {
  const head = cut.blocks[0]?.text ?? '';
  const body = cut.blocks.find((block, index) => index > 0 && block.text.trim() !== '')?.text ?? '';
  // Usd prints the heading as its own block and the name again after the
  // sigla; al-Iṣāba and Siyar put the name in the heading line itself and run
  // the nasab on into the next line.
  const line = /^\s*(?:[بدعس]\s*){1,4}:/.test(body) ? body.replace(/^\s*(?:[بدعس]\s*){1,4}:\s*/, '') : `${head.replace(OPENING_NUMBER, '')} ${body}`;
  return line.split(/[،.؛:]/)[0].replace(/[«»"*()[\]0-9٠-٩]/g, ' ').trim();
}

const FIELDS: [string, RegExp][] = [
  ['birth', /(?:^| )(?:ولد|مولده|ولادته)(?: |$)/],
  ['islam', /(?:^| )(?:اسلم|اسلامه|فاسلم|واسلم)(?: |$)/],
  ['battles', /شهد (?:بدرا|احدا|الخندق|المشاهد|الحديبيه|خيبر|الفتح|اليرموك|صفين|الجمل|بيعه الرضوان|العقبه)|غزا مع/],
  ['narrations', /(?:^| )(?:روي عن|روي عنه|حدث عن|حدث عنه|له رواي|روي له)/],
  ['distinctions', /فضايل|مناقب|بشره|بشر بالجنه|اول من|احد العشره|من السابقين|كاتب الوحي|حبر|فقيه/],
  ['death', /(?:^| )(?:توفي|مات|قتل|استشهد|وفاته)(?: |$)/],
];

/** Sentences of a cut, folded, each with the page it is on. */
function sentences(cut: Cut): { text: string; page: number }[] {
  return cut.blocks.flatMap((block) =>
    block.text.split(/(?<=[.؟!])\s+/).map((text) => ({ text: foldName(text), page: pageOf(block) })),
  );
}

async function cutter(works: Work[], sample: typeof SAMPLE) {
  const { deriveAliases } = await import('../src/biography/names');
  say();
  say('## The cutter (prototype): entry start and end by the work\'s own numbers');
  for (const work of works) {
    const entries = work.entries;
    const position = new Map(entries.map((entry, index) => [entry.id, index]));
    const cutOf = (entry: BiographyEntry) => cutEntry(work.loaded, entry, entries[position.get(entry.id)! + 1]);

    const run = (list: BiographyEntry[]) => {
      let ok = 0, onPage = 0, end = 0, endName = 0, clean = 0;
      const spans: number[] = [];
      const fails: string[] = [];
      for (const entry of list) {
        const cut = cutOf(entry);
        if (cut.ok) ok++;
        else if (fails.length < 5) fails.push(`${entry.name} @${entry.pageIndex}`);
        if (cut.startPage === entry.pageIndex) onPage++;
        if (cut.endFound) end++;
        if (cut.endNameOk) endName++;
        if (cut.ok && cut.foreign === 0) clean++;
        if (cut.ok) spans.push(cut.pages);
      }
      spans.sort((a, b) => a - b);
      return { ok, onPage, end, endName, clean, median: spans[Math.floor(spans.length / 2)] ?? 0, max: spans[spans.length - 1] ?? 0, fails };
    };
    const random = run(pick(entries, 200, 3));
    const targets = sample.map((s) => entries.find((entry) => s.who.test(tocName(entry.name)))).filter((e): e is BiographyEntry => !!e);
    const named = run(targets);
    say(
      `${work.title}: 200 random — start found ${random.ok}, on the contents page ${random.onPage}, next entry's opening found ${random.end} (its name agrees ${random.endName}), no stray numbered line inside ${random.clean}, pages median ${random.median} max ${random.max}`,
    );
    say(`    30 names (${targets.length} in this work) — start found ${named.ok}, on the contents page ${named.onPage}, end found ${named.end}, clean ${named.clean}, pages median ${named.median} max ${named.max}`);
    for (const fail of random.fails) say(`    not cut: ${fail}`);

    // Usd al-Ghāba's own pattern, over every entry.
    if (work.id === 1110) {
      let sigla = 0, akhrajahu = 0, all = 0;
      const combos = new Map<string, number>();
      for (const entry of entries) {
        const cut = cutOf(entry);
        if (!cut.ok) continue;
        all++;
        const second = cut.blocks[1]?.text ?? '';
        const match = /^\s*((?:[بدعس]\s*){1,4}):/.exec(second);
        if (match) {
          sigla++;
          const key = match[1].replace(/\s+/g, ' ').trim();
          combos.set(key, (combos.get(key) ?? 0) + 1);
        }
        if (cut.blocks.slice(-3).some((block) => /^\s*(?:اخرجه|أخرجه|أَخْرَجَهُ)/.test(block.text))) akhrajahu++;
      }
      say(`    Usd pattern over ${all} cut entries: sigla line after the heading ${sigla}; an «أخرجه …» line in the last three blocks ${akhrajahu}`);
      say(`    sigla: ${[...combos.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `«${k}» ${v}`).join(', ')}`);
    }

    // The lookup again, each entry also indexed under its name line (and the
    // «وهو …» clause in it), and with the article ignored.
    const noArticle = (value: string) => value.split(' ').map((t) => (t.startsWith('ال') && t.length > 4 ? t.slice(2) : t)).join(' ');
    const widened = entries.map((entry) => {
      const cut = cutOf(entry);
      if (!cut.ok) return entry;
      const line = nameLine(cut);
      const extra = [line, ...line.split(/ وهو /).slice(1)].flatMap((name) => deriveAliases(name));
      const all = [...entry.aliases, ...extra];
      const withVariants = [...all, ...all.map((a) => ({ ...a, value: noArticle(a.value) }))];
      const seen = new Set<string>();
      return { ...entry, aliases: withVariants.filter((a) => (seen.has(a.value) ? false : (seen.add(a.value), true))) };
    });
    let before = 0, after = 0;
    const gained: string[] = [];
    for (const s of sample) {
      const has = (list: BiographyEntry[], query: string) => lookupBiography(query, list, [{ id: work.loaded.book.id, title: work.title }]).groups[0]?.hits.some((hit) => s.who.test(tocName(hit.entry.name))) ?? false;
      const a = has(entries, s.printed);
      const b = has(widened, s.printed) || has(widened, noArticle(foldName(s.printed)));
      if (a) before++;
      if (b) after++;
      if (b && !a) gained.push(s.printed);
    }
    say(`    name-line aliases + article ignored: 30-name hits ${before} → ${after}${gained.length ? ` (gained: ${gained.join('، ')})` : ''}`);

    // Profile fields by fixed phrases, over the sampled people this work has.
    const counts = new Map<string, number>(FIELDS.map(([field]) => [field, 0]));
    let people = 0;
    const examples: string[] = [];
    for (const target of targets) {
      const cut = cutOf(target);
      if (!cut.ok) continue;
      people++;
      const list = sentences(cut);
      for (const [field, pattern] of FIELDS) {
        const found = list.find((sentence) => pattern.test(sentence.text));
        if (found) {
          counts.set(field, counts.get(field)! + 1);
          if (examples.length < 12 && (field === 'death' || field === 'battles')) examples.push(`${tocName(target.name).split(' ').slice(0, 3).join(' ')} / ${field} p${found.page}: ${found.text.slice(0, 90)}`);
        }
      }
    }

    // The owner's fixed phrases, strict, every first match listed for checking by hand.
    const STRICT: [string, RegExp][] = [
      ['توفي/مات سنة', /(?:^| )(?:توفي|توفيت|مات|ماتت)(?: [^ ]+){0,3} سنه /],
      ['شهد بدراً', /(?:^| )شهد بدرا/],
      ['أسلم', /(?:^| )(?:اسلم|واسلم|فاسلم)(?: |$)/],
    ];
    for (const [label, pattern] of STRICT) {
      let found = 0;
      const lines: string[] = [];
      for (const target of targets) {
        const cut = cutOf(target);
        if (!cut.ok) continue;
        const hit = sentences(cut).find((sentence) => pattern.test(sentence.text));
        if (!hit) continue;
        found++;
        const at = hit.text.search(pattern);
        lines.push(`        ${tocName(target.name).split(' ').slice(0, 4).join(' ')} p${hit.page}: …${hit.text.slice(Math.max(0, at - 50), at + 70)}…`);
      }
      say(`    strict «${label}»: ${found} of ${targets.length}`);
      if (process.env.SHOW_STRICT === String(work.id)) for (const line of lines) say(line);
    }
    say(`    profile fields by fixed phrase, ${people} sampled people cut: ${[...counts.entries()].map(([k, v]) => `${k} ${v}`).join(', ')}`);
    for (const example of examples) say(`      ${example}`);
  }
}

// ---------------------------------------------------------------------------
// The sharḥ lookup: 30 Riyāḍ ḥadīth, ten each «متفق عليه», «رواه البخاري»,
// «رواه مسلم» by the dataset's takhrīj, looked up in Fatḥ al-Bārī (1673) and
// al-Minhāj (1711) with the app's own findSharh, the matn being what a tap
// gives the sheet (entityText over the owner's 9260).
// ---------------------------------------------------------------------------
async function sharh() {
  const { readFileSync } = await import('node:fs');
  const { findSharh, matnShingles, matnFold, stripApparatus } = await import('../src/retrieval/sharh');
  const { buildQuranIndex } = await import('../src/quran/quranIndex');
  const { detectEntities, } = await import('../src/quran/detectEntities');
  const { entityText } = await import('../src/quran/entityService');
  say('# Sharḥ');
  const reader = loadExport(9260);
  const fath = loadExport(1673);
  const minhaj = loadExport(1711);
  const base = memoryStorage([fath, minhaj]);
  // SHARH_BODY_ONLY=1: search from each book's first «كتاب» contents line,
  // leaving out Hady al-Sārī (Fatḥ p1-493) and Nawawī's introductions (p1-143).
  const bodyStart: Record<string, number> = { [fath.book.id]: 494, [minhaj.book.id]: 144 };
  const storage = process.env.SHARH_BODY_ONLY
    ? { ...base, searchBlocksLoose: async (bookId: string, q: string, limit: number) => {
        const hits = [];
        for (const entry of base.foldedFor(bookId)) {
          if (pageOf(entry.block) < bodyStart[bookId]) continue;
          const at = entry.folded.indexOf(q);
          if (at === -1) continue;
          hits.push({ block: entry.block, matchStart: at, matchLength: q.length });
          if (hits.length >= limit) break;
        }
        return hits;
      } }
    : base;
  if (process.env.SHARH_BODY_ONLY) say('(front matter left out of the search)');
  const quran = buildQuranIndex(JSON.parse(readFileSync(join(process.cwd(), 'public', 'quran', 'uthmani.json'), 'utf8')));
  const entities = detectEntities(reader.book.id, reader.blocks, { quran, hadithCollection: 'riyadussalihin' } as never).filter((e) => e.type === 'hadith');
  const byNumber = new Map<number, (typeof entities)[number]>();
  for (const entity of entities) {
    const n = Number(/:(\d+)$/.exec(entity.reference)?.[1]);
    if (n && !byNumber.has(n)) byNumber.set(n, entity);
  }
  say(`9260: ${entities.length} ḥadīth entities, ${byNumber.size} numbered`);

  const dataset = JSON.parse(readFileSync(join(process.cwd(), 'hadith-json', 'riyad_assalihin.json'), 'utf8')).hadiths as { idInBook: number; arabic: string }[];
  const kind = (arabic: string) => {
    const tail = matnFold(arabic.slice(-80));
    if (/متفق عليه/.test(tail)) return 'both';
    if (/رواه البخاري/.test(tail) && !/مسلم|ابو داود|الترمذي/.test(tail)) return 'bukhari';
    if (/رواه مسلم/.test(tail) && !/البخاري|ابو داود|الترمذي/.test(tail)) return 'muslim';
    return null;
  };
  const pools: Record<string, number[]> = { both: [], bukhari: [], muslim: [] };
  for (const entry of dataset) {
    const k = kind(entry.arabic);
    if (k && byNumber.has(entry.idInBook)) pools[k].push(entry.idInBook);
  }
  const sample = (['both', 'bukhari', 'muslim'] as const).flatMap((k) => pick(pools[k], 10, 11).map((n) => ({ n, k })));
  say(`pools: both ${pools.both.length}, bukhari ${pools.bukhari.length}, muslim ${pools.muslim.length}; sample ${sample.map((s) => s.n).join(', ')}`);

  // Ground truth: the block in each book carrying the most of the matn's
  // 4-word runs, over every run and every block, with no limit.
  const grams = (text: string) => {
    const words = text.split(' ').filter(Boolean);
    const out = new Set<string>();
    for (let i = 0; i + 4 <= words.length; i++) out.add(words.slice(i, i + 4).join(' '));
    return out;
  };
  const blockGrams = new Map<string, Set<string>>();
  for (const book of [fath, minhaj]) for (const entry of storage.foldedFor(book.book.id)) blockGrams.set(entry.block.id, grams(entry.folded));
  const coverage = (blockId: string, matnGrams: Set<string>) => {
    const set = blockGrams.get(blockId);
    if (!set || matnGrams.size === 0) return 0;
    let hit = 0;
    for (const gram of matnGrams) if (set.has(gram)) hit++;
    return hit / matnGrams.size;
  };

  const rows: string[] = [];
  const tally: Record<string, Record<string, number>> = {};
  const detail: unknown[] = [];
  for (const { n, k } of sample) {
    const entity = byNumber.get(n)!;
    const matn = entityText(entity, reader.blocks);
    const matnGrams = grams(matnFold(stripApparatus(matn)));
    const shingles = matnShingles(matn);
    const cells: string[] = [];
    for (const book of [fath, minhaj]) {
      const expected = book === fath ? k !== 'muslim' : k !== 'bukhari';
      const name = book === fath ? 'Fatḥ' : 'Minhāj';
      const t = (tally[name] ??= { asked: 0, expected: 0, present: 0, returned: 0, right: 0, wrong: 0, missedPresent: 0, generic: 0, shingles: 0 });
      t.asked++;
      if (expected) t.expected++;
      let best = { id: '', cov: 0 };
      for (const entry of storage.foldedFor(book.book.id)) {
        const cov = coverage(entry.block.id, matnGrams);
        if (cov > best.cov) best = { id: entry.block.id, cov };
      }
      const present = best.cov >= 0.25;
      if (present) t.present++;
      for (const shingle of shingles) {
        t.shingles++;
        if (storage.countLoose(book.book.id, shingle) > 40) t.generic++;
      }
      // Variant (SHARH_DROP_GENERIC=1): a shingle matching more than 40 blocks is
      // not evidence and is left out, instead of keeping its first 40 in book
      // order; the rest score as findSharh scores them.
      let found = await findSharh(storage as never, book.book, matn);
      if (process.env.SHARH_DROP_GENERIC) {
        const score = new Map<string, { block: Block; hits: number }>();
        for (const shingle of shingles) {
          if (base.countLoose(book.book.id, shingle) > 40) continue;
          for (const hit of await storage.searchBlocksLoose(book.book.id, shingle, 40)) {
            const e = score.get(hit.block.id);
            if (e) e.hits++;
            else score.set(hit.block.id, { block: hit.block, hits: 1 });
          }
        }
        const top = [...score.values()].sort((a, b) => b.hits - a.hits || a.block.order - b.block.order)[0];
        found = top && top.hits >= 2 && found ? { ...found, matnBlock: top.block, shingleHits: top.hits } : top && top.hits >= 2 ? { book: book.book, matnBlock: top.block, commentary: [], shingleHits: top.hits, shinglesTried: shingles.length, truncated: false } : null;
      }
      let cell = `${present ? 'in' : 'absent'}(${Math.round(best.cov * 100)}%)`;
      if (found) {
        t.returned++;
        const cov = coverage(found.matnBlock.id, matnGrams);
        const right = cov >= 0.25 || found.matnBlock.id === best.id;
        if (right) t.right++;
        else t.wrong++;
        // Blocks of the card that quote three words of this matn in a row:
        // the commentary that is actually about it.
        const tri = new Set<string>();
        const mw = matnFold(stripApparatus(matn)).split(' ').filter(Boolean);
        for (let i = 0; i + 3 <= mw.length; i++) tri.add(mw.slice(i, i + 3).join(' '));
        const relevant = found.commentary.map((block) => {
          const w = matnFold(block.text).split(' ');
          for (let i = 0; i + 3 <= w.length; i++) if (tri.has(w.slice(i, i + 3).join(' '))) return true;
          return false;
        });
        const firstRelevant = relevant.indexOf(true);
        const nRelevant = relevant.filter(Boolean).length;
        t.relevantBlocks = (t.relevantBlocks ?? 0) + nRelevant;
        t.shownBlocks = (t.shownBlocks ?? 0) + found.commentary.length;
        if (right && nRelevant === 0) t.rightButNothingOnIt = (t.rightButNothingOnIt ?? 0) + 1;
        if (found.truncated) t.capped = (t.capped ?? 0) + 1;
        const page = Number(/:p(\d+)$/.exec(found.matnBlock.pageId)![1]);
        cell += ` → ${right ? 'RIGHT' : 'WRONG'} p${page} ${found.shingleHits}/${found.shinglesTried}, ${found.commentary.length} shown${found.truncated ? ' (cap)' : ''}, ${nRelevant} quote it (first at ${firstRelevant})`;
        detail.push({ n, k, book: name, matn: matn.slice(0, 120), block: found.matnBlock.text.slice(0, 160), right, best: best.cov, first: found.commentary[0]?.text.slice(0, 100) });
      } else {
        if (present) t.missedPresent++;
        cell += ' → none';
      }
      cells.push(cell);
    }
    rows.push(`| ${n} | ${k} | ${shingles.length} | ${cells.join(' | ')} |`);
  }
  say('| Riyāḍ | takhrīj | shingles | Fatḥ al-Bārī | al-Minhāj |');
  say('|---|---|---|---|---|');
  for (const row of rows) say(row);
  for (const [name, t] of Object.entries(tally)) {
    say(`${name}: capped ${t.capped ?? 0}, blocks shown ${t.shownBlocks ?? 0} of which quote the matn ${t.relevantBlocks ?? 0}, right passage but no shown block quotes it ${t.rightButNothingOnIt ?? 0}`);
    say(`${name}: asked ${t.asked}, takhrīj says it should be there ${t.expected}, matn present in some block (≥25% of its 4-word runs) ${t.present}, a passage returned ${t.returned} (right ${t.right}, wrong ${t.wrong}), present but nothing returned ${t.missedPresent}; shingles matching more than 40 blocks ${t.generic} of ${t.shingles}`);
  }
  writeFileSync(join(outDir, 'sharh-30.json'), JSON.stringify(detail, null, 2));
}

// ---------------------------------------------------------------------------
// Glyphs: every code point in these books, against what the app's own fonts
// draw. The reader's blocks are drawn in the reader font (Amiri by default,
// public/fonts); a code point neither Amiri nor Scheherazade New maps, inside
// or outside their unicode-range, falls to the device's own font.
// ---------------------------------------------------------------------------
async function glyphs() {
  const { woff2Codepoints } = await import('./fontCoverage');
  const { HONORIFIC_LIGATURES } = await import('../src/lib/arabic');
  const fonts = join(process.cwd(), 'public', 'fonts');
  const amiri = new Set([...woff2Codepoints(join(fonts, 'Amiri-400-arabic.woff2')), ...woff2Codepoints(join(fonts, 'Amiri-400-latin.woff2'))]);
  const scheherazade = new Set([...woff2Codepoints(join(fonts, 'ScheherazadeNew-400-arabic.woff2')), ...woff2Codepoints(join(fonts, 'ScheherazadeNew-400-latin.woff2'))]);
  const expanded = new Set(HONORIFIC_LIGATURES.map(([ligature]) => ligature.codePointAt(0)!));
  say('# Glyphs');
  say(`Amiri maps ${amiri.size} code points, Scheherazade New ${scheherazade.size}.`);
  const books: [string, () => LoadedBook][] = [
    ['1110 crawl', () => loadExport(1110)],
    ['1110 turath', () => loadTurath(1110, 'أسد الغابة', 'التراجم والطبقات')],
    ['9767 turath', () => loadTurath(9767, 'الإصابة', 'التراجم والطبقات')],
    ['10906 crawl', () => loadExport(10906)],
    ['10906 turath', () => loadTurath(10906, 'سير', 'التراجم والطبقات')],
    ['1673 crawl', () => loadExport(1673)],
    ['1711 crawl', () => loadExport(1711)],
    ['9260 crawl', () => loadExport(9260)],
  ];
  const name = (cp: number) => `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
  const all = new Map<number, Map<string, number>>();
  for (const [label, load] of books) {
    const loaded = load();
    const counts = new Map<number, number>();
    for (const block of loaded.blocks) for (const ch of block.text) {
      const cp = ch.codePointAt(0)!;
      if (cp < 0x80 || /\s/.test(ch)) continue;
      counts.set(cp, (counts.get(cp) ?? 0) + 1);
    }
    for (const node of loaded.toc) for (const ch of node.title) {
      const cp = ch.codePointAt(0)!;
      if (cp >= 0x80 && !/\s/.test(ch)) counts.set(cp, (counts.get(cp) ?? 0) + 0);
    }
    const missing = [...counts.entries()].filter(([cp]) => !amiri.has(cp)).sort((a, b) => b[1] - a[1]);
    say(`${label}: ${counts.size} distinct non-ASCII code points; not in Amiri: ${missing.length}`);
    for (const [cp, n] of missing) {
      const row = all.get(cp) ?? new Map();
      row.set(label, n);
      all.set(cp, row);
    }
  }
  say();
  say('| code point | char | not in Amiri; in Scheherazade? | reader expands it | occurrences by book |');
  say('|---|---|---|---|---|');
  for (const [cp, row] of [...all.entries()].sort((a, b) => a[0] - b[0])) {
    say(`| ${name(cp)} | ${String.fromCodePoint(cp)} | ${scheherazade.has(cp) ? 'yes' : 'no'} | ${expanded.has(cp) ? 'yes' : 'no'} | ${[...row.entries()].map(([k, v]) => `${k} ${v}`).join(', ')} |`);
  }
}

if (mode === 'bio' || mode === 'all') await bio();
if (mode === 'glyphs' || mode === 'all') await glyphs();
if (mode === 'sharh' || mode === 'all') await sharh();

// A variant run gets its own file, so it does not overwrite the plain one.
const variant = (process.env.SHARH_DROP_GENERIC ? '-drop-generic' : '') + (process.env.SHARH_BODY_ONLY ? '-body-only' : '');
writeFileSync(join(outDir, `${mode}${mode === 'sharh' ? variant : ''}.md`), out.join('\n'));
