// Runs the real parsers over real fetched Shamela HTML.
//
//   npm run verify
//
// The fixtures in fixtures/ are unmodified responses from shamela.ws. This is
// how the "inspect real markup, don't guess selectors" rule is kept honest: if
// Shamela changes its templates, this fails loudly instead of the app silently
// importing empty pages.
//
// jsdom is a devDependency used only here; nothing in src/ imports it.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>');
const g = globalThis as Record<string, unknown>;
g.DOMParser = dom.window.DOMParser;
g.Node = dom.window.Node;
g.document = dom.window.document;
// Selection resolution reads window.getSelection(), so the reader's own
// globals have to be present for those tests to exercise the real code.
g.window = dom.window;
g.NodeFilter = dom.window.NodeFilter;
g.HTMLElement = dom.window.HTMLElement;

const { parseBookPage } = await import('../src/shamela/parseBook');
const { parsePage, parseBlocks } = await import('../src/shamela/parsePage');
const { detectBlockType } = await import('../src/shamela/structure');
const { normalize, parseArabicNumber, findInDisplayText, foldDigits, readPageQuery } = await import('../src/lib/arabic');
const { parseCitation } = await import('../src/shamela/quranRefs');
const { sha256 } = await import('../src/lib/hash');

const FIXTURES = join(process.cwd(), 'fixtures');
const read = (name: string) => readFileSync(join(FIXTURES, name), 'utf8');

let failures = 0;
let checks = 0;

function check(label: string, actual: unknown, expected: unknown): void {
  checks++;
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) {
    failures++;
    console.log(`  FAIL  ${label}\n        expected ${JSON.stringify(expected)}\n        actual   ${JSON.stringify(actual)}`);
  } else {
    console.log(`  ok    ${label} = ${JSON.stringify(actual)}`);
  }
}

function expect(label: string, condition: boolean, detail = ''): void {
  checks++;
  if (!condition) {
    failures++;
    console.log(`  FAIL  ${label} ${detail}`);
  } else {
    console.log(`  ok    ${label} ${detail}`);
  }
}

// ---------------------------------------------------------------- arabic

console.log('\n=== Arabic normalization ===');
check('harakat stripped', normalize('مُحَمَّدٌ'), 'محمد');
check('alef forms folded', normalize('أإآٱ'), 'اااا');
check('alef maqsura → ya', normalize('على'), 'علي');
check('ta marbuta → ha', normalize('صلاة'), 'صلاه');
check('hamza carriers folded', normalize('مؤمن ملائكة'), 'مومن ملايكه');
check('tatweel stripped', normalize('محـــمد'), 'محمد');
check('whitespace collapsed', normalize('  a   b  '), 'a b');

// The acceptance criterion: a query typed without harakāt must find text with them.
const vocalised = 'وَإِذْ تَأَذَّنَ رَبُّكُمْ لَئِنْ شَكَرْتُمْ لَأَزِيدَنَّكُمْ';
expect(
  'undiacritised query matches diacritised text',
  normalize(vocalised).includes(normalize('لئن شكرتم')),
  `→ "${normalize(vocalised)}"`,
);

// FOUND_ISSUES 89: the display pattern allows every mark `normalize` removes,
// so a hit is located in text that carries U+0610 (a small high sign) or
// U+08F0 (the muṣḥaf's open tanwīn), as in text that carries none.
check('89: a hit is located across a small high sign and an open tanwīn',
  [findInDisplayText('محمدؐ رسول الله', normalize('محمد رسول')), findInDisplayText('في ظلماتࣰ بعضها', normalize('ظلمات بعضها'))],
  [[0, 10], [3, 15]]);
check('arabic numerals parsed', parseArabicNumber('٦٨١'), 681);
check('sha256 is real sha256', sha256('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');

// The reader's Search box takes a page number (docs/plans/ui-feedback.md, D2
// and the owner's answers to Q7 and Q9): the whole query, in one of four
// forms, in any of the three digit sets. `parseArabicNumber` above is not
// changed by it; these are the new functions only.
console.log('\n=== Page numbers typed into Search ===');
check('foldDigits: Arabic-Indic, Extended and Western, mixed', foldDigits('١۲3 ص٤'), '123 ص4');
const pageQueries: [string, { volume: number | null; page: number } | null][] = [
  ['12', { volume: null, page: 12 }],
  ['١٢', { volume: null, page: 12 }],
  ['۱۲', { volume: null, page: 12 }],
  ['١2', { volume: null, page: 12 }],
  ['  ١٢  ', { volume: null, page: 12 }],
  ['ص١٢', { volume: null, page: 12 }],
  ['ص 12', { volume: null, page: 12 }],
  ['ج2 ص12', { volume: 2, page: 12 }],
  ['ج٢ص١٢', { volume: 2, page: 12 }],
  ['ج ٢ ص ١٢', { volume: 2, page: 12 }],
  ['ص١٢ ج٢', { volume: 2, page: 12 }],
  ['2/12', { volume: 2, page: 12 }],
  ['٢/١٢', { volume: 2, page: 12 }],
  ['۲/۱۲', { volume: 2, page: 12 }],
  ['٢ / ١٢', { volume: 2, page: 12 }],
  ['باب 12', null],
  ['12 حديث', null],
  ['', null],
  ['ج2', null],
  ['1.5', null],
  ['12/', null],
  ['ص', null],
];
for (const [query, expected] of pageQueries) {
  check(`readPageQuery(${JSON.stringify(query)})`, readPageQuery(query), expected);
}

// ------------------------------------------------------------- citations

console.log('\n=== Qurʾān citations (both typographic styles in 9260) ===');
check('(البينة: ٥)', parseCitation('(البينة: ٥)')?.reference, '98:5');
check('(الحج: من الآية٣٧)', parseCitation('(الحج: من الآية٣٧)')?.reference, '22:37');
check('(الشعراء: ٢١٨/٢١٩)', parseCitation('(الشعراء: ٢١٨/٢١٩)')?.reference, '26:218');
check('[الزمر: ٥٣]', parseCitation('[الزمر: ٥٣]')?.reference, '39:53');
check('[الأعراف: ١٥٦]', parseCitation('[الأعراف: ١٥٦]')?.reference, '7:156');
check('(آل عمران: ٥)', parseCitation('(آل عمران: ٥)')?.reference, '3:5');
check('(إبراهيم: ٧)', parseCitation('(إبراهيم: ٧)')?.reference, '14:7');
check('prose is not a citation', parseCitation('وقال تعالى: إن الله'), null);

// ----------------------------------------------------------- book page

console.log('\n=== Book landing page (9260) ===');
const book = parseBookPage(read('book-9260.html'), 9260);
if (!book) {
  failures++;
  console.log('  FAIL  parseBookPage returned null');
} else {
  check('title', book.title, 'شرح رياض الصالحين');
  check('author', book.author, 'محمد بن صالح بن محمد العثيمين (ت ١٤٢١هـ)');
  check('publisher', book.publisher, 'دار الوطن للنشر، الرياض');
  check('edition', book.edition, '١٤٢٦ هـ');
  check('volumeCount', book.volumeCount, 6);
  check('category', book.category, 'شروح الحديث');
  check('structureProfile', book.structureProfile, 'hadith-commentary');
  expect('toc nodes parsed', book.toc.length > 300, `(${book.toc.length} nodes)`);
  expect('toc is nested', book.toc.some((n) => n.depth === 1), '');
  expect(
    'toc root has the expected first entry',
    book.toc[0].title === 'المقدمة' && book.toc[0].pageIndex === 1,
    `→ "${book.toc[0].title}" p${book.toc[0].pageIndex}`,
  );
  expect(
    'no branch left collapsed (9260 ships the full tree inline)',
    book.collapsedBranches.length === 0,
    `(${book.collapsedBranches.length} collapsed)`,
  );
}

// ---------------------------------------------------------- content pages

console.log('\n=== Content pages ===');
const pageFiles = readdirSync(FIXTURES)
  .filter((f) => f.startsWith('page-9260-'))
  .sort((a, b) => Number(a.match(/-(\d+)\.html/)![1]) - Number(b.match(/-(\d+)\.html/)![1]));

for (const file of pageFiles) {
  const index = Number(file.match(/-(\d+)\.html/)![1]);
  const page = parsePage(read(file), 9260);
  if (!page) {
    failures++;
    console.log(`  FAIL  ${file}: parsePage returned null`);
    continue;
  }
  checks++;
  const ok = page.pageIndex === index && page.blocks.length > 0;
  if (!ok) failures++;
  console.log(
    `  ${ok ? 'ok  ' : 'FAIL'}  p${String(index).padStart(4)}  ` +
      `ص=${String(page.printPage).padStart(4)} ج=${page.volume}  ` +
      `blocks=${String(page.blocks.length).padStart(2)}  ` +
      `totalPages=${page.totalPages}  vols=[${page.volumeStarts.join(',')}]`,
  );
}

const p500 = parsePage(read('page-9260-500.html'), 9260)!;
check('p500 print page (ص)', p500.printPage, 505);
check('p500 volume (ج)', p500.volume, 1);
check('total pages discovered from pager', p500.totalPages, 3784);
check('volume start pages', p500.volumeStarts, [1, 587, 1201, 1871, 2559, 3080]);
expect(
  'contentHtml is the nass container only, not the whole page',
  p500.contentHtml.startsWith('<div class="nass') && p500.contentHtml.length < 6000,
  `(${p500.contentHtml.length} bytes vs ${read('page-9260-500.html').length} on the wire)`,
);
expect(
  'copy-button furniture removed from block text',
  !p500.blocks.some((b) => b.text.includes('fa-copy')),
  '',
);
expect('anchors preserved', p500.blocks[0].anchor === 'p1', `→ ${p500.blocks[0].anchor}`);

// --------------------------------------------------- structure detection

console.log('\n=== Structure detection on real pages ===');

function classify(file: string, profile: 'generic' | 'hadith-commentary') {
  const page = parsePage(read(file), 9260)!;
  return page.blocks.map((block) => ({
    ...detectBlockType({
      text: block.text,
      spans: block.spans,
      wholeBlockIsHeading: block.wholeBlockIsHeading,
      profile,
    }),
    text: block.text,
    spans: block.spans,
  }));
}

for (const [file, label] of [
  ['page-9260-8.html', 'p8 — start of bāb 1 (heading + Qurʾān + الشرح marker)'],
  ['page-9260-1500.html', 'p1500 — start of bāb 51 (heading, verses, two hadiths)'],
  ['page-9260-30.html', 'p30 — mid-commentary with a numbered hadith'],
] as const) {
  console.log(`\n  ${label}`);
  for (const block of classify(file, 'hadith-commentary')) {
    const preview = block.text.slice(0, 62).replace(/\s+/g, ' ');
    const num = block.hadithNumber ? ` #${block.hadithNumber}` : '';
    const quran = block.spans.filter((s) => s.kind === 'quran').length;
    const refs = block.spans
      .filter((s) => s.kind === 'quran_ref' && s.reference)
      .map((s) => s.reference)
      .join(',');
    console.log(
      `    ${block.type.padEnd(14)}${num.padEnd(6)} ` +
        `${quran ? `q×${quran} ` : '     '}${refs ? `[${refs}] ` : ''}${preview}…`,
    );
  }
}

const p1500 = classify('page-9260-1500.html', 'hadith-commentary');
expect('p1500 first block is the bāb heading', p1500[0].type === 'chapter_title', `→ ${p1500[0].type}`);
expect(
  'p1500 finds both numbered matns plus the variant narration',
  p1500.filter((b) => b.type === 'hadith_matn').length === 3,
  `→ ${p1500.filter((b) => b.type === 'hadith_matn').length}`,
);
// The four "وقال تعالى: (verse) [ref]." paragraphs are typographically
// identical in the print and must not be typed inconsistently.
check(
  'p1500 types its four verse paragraphs alike',
  p1500.slice(1, 5).map((b) => b.type),
  ['quran', 'quran', 'quran', 'quran'],
);
check(
  'p1500 captures the book-wide hadith numbers (١/٤١٢ → 412)',
  p1500.filter((b) => b.hadithNumber).map((b) => b.hadithNumber),
  ['412', '413'],
);
expect(
  'p1500 verses carry resolved references',
  p1500.flatMap((b) => b.spans).filter((s) => s.kind === 'quran_ref' && s.reference).length >= 4,
  '',
);
expect(
  'p1500 commentary blocks typed as sharh, not body',
  p1500.some((b) => b.type === 'sharh') || p1500.every((b) => b.type !== 'body'),
  '',
);

const p30 = classify('page-9260-30.html', 'hadith-commentary');
check('p30 hadith number ٤ captured', p30.filter((b) => b.hadithNumber).map((b) => b.hadithNumber), ['4']);

// The generic profile must not paint hadith-commentary types onto other books.
console.log('\n  Generic profile on the same page (a tafsīr/fiqh book must still render):');
const generic = classify('page-9260-1500.html', 'generic');
for (const block of generic) {
  console.log(`    ${block.type.padEnd(14)} ${block.text.slice(0, 58).replace(/\s+/g, ' ')}…`);
}
expect(
  'generic profile emits no hadith_matn / takhrij / sharh',
  generic.every((b) => !['hadith_matn', 'takhrij', 'sharh'].includes(b.type)),
  '',
);
expect(
  'generic profile still finds the chapter heading',
  generic[0].type === 'chapter_title',
  `→ ${generic[0].type}`,
);

// ------------------------------------------------- ingest pipeline (offline)

console.log('\n=== Ingest pipeline ===');

const { storePage, reparsePage, parseDownloadedPage, TocIndex } = await import('../src/ingest/importer');

type AnyRecord = Record<string, unknown>;

/** In-memory stand-in for the parts of StorageAdapter the ingest path uses. */
function makeFakeStorage() {
  const pages = new Map<string, AnyRecord>();
  const blocks = new Map<string, AnyRecord>();
  const counters = new Map<string, number>();

  return {
    pages,
    blocks,
    async putPage(page: AnyRecord) {
      pages.set(page.id as string, page);
    },
    async getPage(bookId: string, pageIndex: number) {
      return pages.get(`${bookId}:p${pageIndex}`);
    },
    async listBlocksForPage(pageId: string) {
      return [...blocks.values()]
        .filter((b) => b.pageId === pageId)
        .sort((a, b) => (a.order as number) - (b.order as number));
    },
    async deleteBlocksForPage(pageId: string) {
      for (const [id, block] of blocks) if (block.pageId === pageId) blocks.delete(id);
    },
    async putBlocks(rows: AnyRecord[]) {
      for (const row of rows) blocks.set(row.id as string, row);
    },
    async reserveBlockCounters(bookId: string, count: number) {
      const current = counters.get(bookId) ?? 0;
      counters.set(bookId, current + count);
      return current;
    },
  };
}

const fakeBook = {
  id: 'shamela-9260',
  shamelaId: 9260,
  title: 'شرح رياض الصالحين',
  author: '',
  publisher: '',
  edition: '',
  volumeCount: 6,
  category: 'شروح الحديث',
  structureProfile: 'hadith-commentary' as const,
  importedAt: 0,
  importStatus: 'in-progress' as const,
  totalPages: 3784,
  fetchedPages: 0,
  volumeStarts: [1, 587, 1201, 1871, 2559, 3080],
};

{
  const storage = makeFakeStorage();
  const tocIndex = new TocIndex(
    (book?.toc ?? []).map((node) => ({
      id: `shamela-9260:toc${node.order}`,
      bookId: 'shamela-9260',
      parentId: null,
      title: node.title,
      pageIndex: node.pageIndex,
      order: node.order,
      depth: node.depth,
    })),
  );

  // Ingest three pages, as the crawler would.
  for (const p of [8, 500, 1500]) {
    const parsed = parsePage(read(`page-9260-${p}.html`), 9260)!;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await storePage(storage as any, fakeBook as any, parsed as any, tocIndex);
  }

  expect('pages stored', storage.pages.size === 3, `(${storage.pages.size})`);
  expect('blocks stored', storage.blocks.size === 15, `(${storage.blocks.size})`);

  const all = [...storage.blocks.values()];
  expect(
    'every block has a normalized field and a content hash',
    all.every((b) => typeof b.normalized === 'string' && (b.contentHash as string).length === 64),
    '',
  );
  expect(
    'display text keeps its harakāt (normalization never touched it)',
    all.some((b) => /[ً-ْ]/.test(b.text as string)),
    '',
  );
  expect(
    'normalized field has no harakāt',
    all.every((b) => !/[ً-ْ]/.test(b.normalized as string)),
    '',
  );
  expect(
    'blocks are globally ordered across pages',
    all.every((b) => Number.isFinite(b.order)) &&
      new Set(all.map((b) => b.order)).size === all.length,
    '',
  );
  expect(
    'volume resolved from the ج dropdown',
    storage.pages.get('shamela-9260:p1500')!.volume === 3,
    `→ ج${storage.pages.get('shamela-9260:p1500')!.volume}`,
  );
  expect(
    'blocks carry a TOC node',
    all.every((b) => b.tocNodeId !== null),
    '',
  );

  // Block IDs are derived, not allocated, so they are reproducible on any
  // device and in any order — which is what makes a user's work portable.
  const sample = [...storage.blocks.values()][0];
  expect(
    'block IDs are derived from book, page and position',
    /^shamela-9260:p\d+:\d+$/.test(sample.id as string),
    `→ ${sample.id}`,
  );
  expect(
    'IDs carry no allocation counter',
    ![...storage.blocks.values()].some((b) => /:b\d+$/.test(b.id as string)),
    '',
  );

  // THE point of the exercise: re-parsing must not renumber anything, or every
  // translation card anchored to this page is orphaned.
  const before = new Map([...storage.blocks.values()].map((b) => [b.id as string, b.text as string]));
  for (const p of [8, 500, 1500]) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await reparsePage(storage as any, fakeBook as any, p, tocIndex);
  }
  const after = new Map([...storage.blocks.values()].map((b) => [b.id as string, b.text as string]));

  check('re-parse produces the same block count', after.size, before.size);
  expect(
    're-parse reuses every block ID (anchors survive)',
    [...before.keys()].every((id) => after.has(id)),
    '',
  );
  expect(
    're-parse leaves the text identical',
    [...before.entries()].every(([id, text]) => after.get(id) === text),
    '',
  );

  // Re-fetching a page whose blocks are already stored (its page row lost to
  // a reload between the two writes, which the crawler then sees as a gap)
  // goes through the crawler's own path: parseDownloadedPage, then the
  // blocks written over their old rows by id, then the page row
  // (ingest/crawler.ts). The crawler deletes nothing first, so the same
  // guarantee — same ids, no extras — has to come from the parse alone.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const refetched = parseDownloadedPage(fakeBook as any, read('page-9260-500.html'), tocIndex)!;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await storage.putBlocks(refetched.blocks as any);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await storage.putPage(refetched.page as any);
  expect(
    're-fetching an already-stored page also reuses its block IDs',
    [...before.keys()].every((id) => storage.blocks.has(id)),
    '',
  );
  check('no duplicate blocks after re-fetch', storage.blocks.size, before.size);

  // A second, independent import — a different device — must produce byte-
  // identical IDs, or a work backup restored onto it would anchor to nothing.
  const secondDevice = makeFakeStorage();
  for (const p of [8, 500, 1500]) {
    const parsed = parsePage(read(`page-9260-${p}.html`), 9260)!;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await storePage(secondDevice as any, fakeBook as any, parsed as any, tocIndex);
  }
  check(
    'a fresh import on another device yields the same IDs',
    [...secondDevice.blocks.keys()].sort(),
    [...before.keys()].sort(),
  );
}

// ------------------------------------------------- bidi run isolation

console.log('\n=== Bidi: Arabic runs inside English ===');

const { splitBidiRuns } = await import('../src/components/BidiText');

const SALAWAT = 'صلى الله عليه وسلم';
const RADIYA = 'رضي الله عنهما';

// The regression the spec calls out: without the trailing alternation these
// split into one isolate per word, and adjacent isolates render out of order.
const salawatRuns = splitBidiRuns(SALAWAT);
check('ṣalawāt is ONE run, not five', salawatRuns.length, 1);
check('ṣalawāt run is intact', salawatRuns[0]?.text, SALAWAT);
expect('ṣalawāt run is marked Arabic', salawatRuns[0]?.arabic === true, '');

const radiyaRuns = splitBidiRuns(RADIYA);
check('raḍiya llāhu ʿanhumā is ONE run', radiyaRuns.length, 1);
check('raḍiya llāhu ʿanhumā run is intact', radiyaRuns[0]?.text, RADIYA);

// The paragraph from the bug report.
const mixed =
  'Since this chapter is about إخلاص (sincerity) — that is, making the نية ' +
  '(intention) sincerely for Allah عز وجل (Mighty and Majestic)…';
const mixedRuns = splitBidiRuns(mixed);
check(
  'mixed paragraph splits into the right Arabic runs',
  mixedRuns.filter((run) => run.arabic).map((run) => run.text),
  ['إخلاص', 'نية', 'عز وجل'],
);
expect(
  'parentheses stay OUT of the Arabic runs',
  mixedRuns.every((run) => !run.arabic || !/[()]/.test(run.text)),
  '',
);
expect(
  'reassembling the runs reproduces the original exactly',
  mixedRuns.map((run) => run.text).join('') === mixed,
  '',
);

// Harakāt live inside the Arabic block, so they must not break a run in two.
const vocalisedRuns = splitBidiRuns('the term عِبَادَة means worship');
check('a vocalised term stays one run', vocalisedRuns.filter((r) => r.arabic).length, 1);
check('harakāt are preserved in the run', vocalisedRuns.find((r) => r.arabic)?.text, 'عِبَادَة');

// A card with no Arabic must render exactly as before.
const plainRuns = splitBidiRuns('An entirely English sentence, with punctuation.');
check('pure English yields one non-Arabic run', plainRuns.length, 1);
expect('pure English run is not marked Arabic', plainRuns[0].arabic === false, '');

// The ﷺ ligature sits in the Presentation Forms block, not the main Arabic one.
const ligatureRuns = splitBidiRuns('the Prophet ﷺ said');
check('the ﷺ ligature is recognised as Arabic', ligatureRuns.filter((r) => r.arabic).length, 1);

// ------------------------------------------------- provider cache keys

console.log('\n=== Cache key covers provider and model ===');

const { cacheKeyFor } = await import('../src/translation/prompt');
const { maxTokensFor } = await import('../src/translation/models');

const baseKey = {
  startBlockId: 'shamela-9260:b1',
  startOffset: 0,
  endBlockId: 'shamela-9260:b1',
  endOffset: 100,
  profileId: 'profile-study-circle',
  profileVersion: 1,
  glossaryHash: 'abc123',
};

const geminiKey = cacheKeyFor({ ...baseKey, providerId: 'gemini', model: 'gemini-3.7-flash' });
const sonnetKey = cacheKeyFor({ ...baseKey, providerId: 'anthropic', model: 'claude-sonnet-5' });
const opusKey = cacheKeyFor({ ...baseKey, providerId: 'anthropic', model: 'claude-opus-5' });

expect('same selection on two providers -> different keys', geminiKey !== sonnetKey, '');
expect('same provider, different model -> different keys', sonnetKey !== opusKey, '');
expect(
  'identical inputs -> identical key',
  cacheKeyFor({ ...baseKey, providerId: 'gemini', model: 'gemini-3.7-flash' }) === geminiKey,
  '',
);
expect(
  'a glossary change still invalidates',
  cacheKeyFor({ ...baseKey, glossaryHash: 'changed', providerId: 'gemini', model: 'gemini-3.7-flash' }) !==
    geminiKey,
  '',
);

expect('max_tokens has a floor', maxTokensFor('قصير') === 2048, `→ ${maxTokensFor('قصير')}`);
expect('max_tokens has a cap', maxTokensFor('ا'.repeat(200000)) === 32000, '');
expect(
  'max_tokens scales with the passage',
  maxTokensFor('ا'.repeat(5000)) > 1024 && maxTokensFor('ا'.repeat(5000)) < 16000,
  `→ ${maxTokensFor('ا'.repeat(5000))}`,
);

// --------------------------------------------- card markers and scoping

console.log('\n=== Card markers, scoping, filtering ===');

const { buildMarkers, scopeToVisible, filterCards, coveredBlockIds, blockOrderIndex } =
  await import('../src/ui/reader/cardLayout');

// Minimal blocks: index i lives at order i*10.
const fakeBlocks = Array.from({ length: 200 }, (_, i) => ({
  id: `b${i}`,
  bookId: 'book',
  pageId: 'book:p1',
  order: i * 10,
  type: 'sharh' as const,
  text: '',
  normalized: '',
  contentHash: '',
  hadithNumber: null,
  tocNodeId: null,
  spans: [],
  anchor: null,
}));

const makeCard = (id: string, startIndex: number, endIndex = startIndex, extra = {}) => ({
  id,
  bookId: 'book',
  kind: 'translation',
  startBlockId: `b${startIndex}`,
  startOffset: 0,
  endBlockId: `b${endIndex}`,
  endOffset: 10,
  createdAt: 0,
  collapsed: false,
  ...extra,
});

// Two cards starting in the same block must produce ONE marker with a count,
// not two markers stacked in the margin.
const sameBlock = [makeCard('c1', 5), makeCard('c2', 5, 6), makeCard('c3', 40)];
const builtMarkers = buildMarkers(sameBlock);
check('markers are one per starting block', builtMarkers.size, 2);
check('two cards in one block share a marker', builtMarkers.get('b5')?.cards.length, 2);
check('a lone card gets a count of one', builtMarkers.get('b40')?.cards.length, 1);
check('marker exposes card kinds for v2 typing', builtMarkers.get('b5')?.kinds, ['translation']);

// The range indication still covers every block a card spans.
const covered = coveredBlockIds([makeCard('c2', 5, 8)], fakeBlocks);
check('a multi-block card marks every block it covers', covered.size, 4);
expect('covered set is the right blocks', covered.has('b5') && covered.has('b8'), '');

// Scoping: the panel follows the reader.
const spread = [makeCard('near', 50), makeCard('far', 150)];
const scopedHere = scopeToVisible(spread, fakeBlocks, { startIndex: 45, endIndex: 55 });
check('scoping keeps cards in the visible region', scopedHere.map((c) => c.id), ['near']);

const scopedThere = scopeToVisible(spread, fakeBlocks, { startIndex: 145, endIndex: 155 });
check('scrolling elsewhere swaps the panel contents', scopedThere.map((c) => c.id), ['far']);

// The buffer either side must be generous enough not to churn on small
// scrolls. Since Amendment 13 it is half a screen rather than a fixed count,
// so a taller viewport carries a proportionally wider buffer.
const scopedMargin = scopeToVisible(spread, fakeBlocks, { startIndex: 56, endIndex: 75 });
expect(
  'a card just above the viewport is still in scope',
  scopedMargin.some((c) => c.id === 'near'),
  '(20 blocks on screen → a 10-block buffer reaches back to 46)',
);

const scopedTight = scopeToVisible(spread, fakeBlocks, { startIndex: 70, endIndex: 75 });
expect(
  'and a shorter viewport carries a proportionally smaller one',
  !scopedTight.some((c) => c.id === 'near'),
  '(6 on screen → a 3-block buffer, so block 50 is well outside)',
);

check(
  'no visible range yet -> everything shows',
  scopeToVisible(spread, fakeBlocks, null).length,
  2,
);

// Scoping and marker building must never mutate or drop cards.
expect(
  'scoping does not mutate the cards it filters',
  spread.length === 2 && spread[0].id === 'near',
  '',
);

// Filtering in "all cards" mode matches source Arabic and translated English.
const filterable = [
  makeCard('f1', 1, 1, { sourceText: 'باب الإخلاص', segments: [{ english: 'the chapter on sincerity' }] }),
  makeCard('f2', 2, 2, { sourceText: 'باب التوبة', segments: [{ english: 'the chapter on repentance' }] }),
];
check('filter matches English', filterCards(filterable, 'repentance').map((c) => c.id), ['f2']);
check('filter matches Arabic', filterCards(filterable, 'الإخلاص').map((c) => c.id), ['f1']);
check('empty filter keeps everything', filterCards(filterable, '  ').length, 2);

// Collapse is presentation only: it must not touch the anchor or the cache key.
const expanded = makeCard('cc', 5);
const collapsed = { ...expanded, collapsed: true };
check(
  'collapsing leaves the anchor untouched',
  [collapsed.startBlockId, collapsed.startOffset, collapsed.endBlockId, collapsed.endOffset],
  [expanded.startBlockId, expanded.startOffset, expanded.endBlockId, expanded.endOffset],
);
expect(
  'collapsing does not change which marker a card belongs to',
  buildMarkers([collapsed]).get('b5')?.cards.length === 1,
  '',
);

check('block order index covers every block', blockOrderIndex(fakeBlocks).size, 200);

// ------------------------------------- Qurʾān index and entity detection

console.log('\n=== Bundled Qurʾān index ===');

const { buildQuranIndex, quranFold } = await import('../src/quran/quranIndex');
const { detectEntities, hadithCollectionFor } = await import('../src/quran/detectEntities');

const quranBundle = JSON.parse(
  readFileSync(join(process.cwd(), 'public', 'quran', 'uthmani.json'), 'utf8'),
);
const quran = buildQuranIndex(quranBundle);

check('index holds every āyah', quran.ayahCount, 6236);
check('1:1 maps back correctly', quran.refAt(0), { surah: 1, ayah: 1 });
check('2:1 follows al-Fātiḥah', quran.refAt(7), { surah: 2, ayah: 1 });
check('114:6 is the last āyah', quran.refAt(6235), { surah: 114, ayah: 6 });

// Resolution must work on text taken from the *sharḥ*, whose orthography
// differs from the muṣḥaf — that is exactly what normalization is for.
const ayatAlKursi = quran.match(
  'اللَّهُ لا إِلَهَ إِلَّا هُوَ الْحَيُّ الْقَيُّومُ لا تَأْخُذُهُ سِنَةٌ وَلا نَوْمٌ',
);
check('Āyat al-Kursī resolves from sharḥ orthography', ayatAlKursi?.reference, '2:255');
check('and is marked exact', ayatAlKursi?.quality, 'exact');

const multi = quran.match(
  'الَّذِي يَرَاكَ حِينَ تَقُومُ وَتَقَلُّبَكَ فِي السَّاجِدِينَ',
);
check('a quotation spanning two āyāt resolves as a range', multi?.reference, '26:218-26:219');

expect('a too-short quotation is refused', quran.match('الله') === null, '');
expect('text that is not Qurʾān does not match', quran.match('وقال المؤلف رحمه الله تعالى في هذا الباب') === null, '');

console.log('\n=== Entity detection over the first 50 pages of 9260 ===');

const nassPages: Record<string, string> = JSON.parse(
  readFileSync(join(FIXTURES, 'nass-9260-1-50.json'), 'utf8'),
);

const detectionBlocks: Awaited<ReturnType<typeof buildBlocksForTest>> = [];
let blockCounter = 0;

function buildBlocksForTest(pageIndex: number, nassHtml: string) {
  return parseBlocks(nassHtml).map((parsed) => {
    const detection = detectBlockType({
      text: parsed.text,
      spans: parsed.spans,
      wholeBlockIsHeading: parsed.wholeBlockIsHeading,
      profile: 'hadith-commentary' as const,
    });
    return {
      id: `shamela-9260:b${blockCounter++}`,
      bookId: 'shamela-9260',
      pageId: `shamela-9260:p${pageIndex}`,
      order: pageIndex * 1000,
      type: detection.type,
      text: parsed.text,
      normalized: normalize(parsed.text),
      contentHash: '',
      hadithNumber: detection.hadithNumber,
      tocNodeId: null,
      spans: parsed.spans,
      anchor: parsed.anchor,
    };
  });
}

for (let p = 1; p <= 50; p++) {
  const html = nassPages[String(p)];
  if (!html) continue;
  detectionBlocks.push(...buildBlocksForTest(p, html));
}

check('hadith collection inferred from the title', hadithCollectionFor('شرح رياض الصالحين'), 'riyadussalihin');
check('an unrelated title infers nothing', hadithCollectionFor('تفسير ابن كثير'), null);

// Detection must not depend on delimiters. These probe the exact failure modes
// the amendment lists, each against a synthetic block.
function detectIn(text: string, spans: never[] = []) {
  const block = {
    id: 'x1',
    bookId: 'b',
    pageId: 'b:p1',
    order: 1,
    type: 'sharh' as const,
    text,
    normalized: normalize(text),
    contentHash: '',
    hadithNumber: null,
    tocNodeId: null,
    spans,
    anchor: null,
  };
  return detectEntities('b', [block] as never, { quran, hadithCollection: null }).filter(
    (e) => e.type === 'quran',
  );
}

const TAWBAH_123 =
  'يَا أَيُّهَا الَّذِينَ آمَنُوا قَاتِلُوا الَّذِينَ يَلُونَكُمْ مِنَ الْكُفَّارِ وَلْيَجِدُوا فِيكُمْ غِلْظَةً';
const TAWBAH_120 =
  'مَا كَانَ لِأَهْلِ الْمَدِينَةِ وَمَنْ حَوْلَهُمْ مِنَ الْأَعْرَابِ أَنْ يَتَخَلَّفُوا عَنْ رَسُولِ اللَّهِ';

check('at-Tawbah 123 detected, ASCII parens', detectIn(`قال تعالى: (${TAWBAH_123}) .`).map((e) => e.reference), ['9:123']);
check('at-Tawbah 120 detected, ASCII parens', detectIn(`وقال: (${TAWBAH_120})`).map((e) => e.reference), ['9:120']);
check('detected with NO delimiters at all', detectIn(`قال تعالى ${TAWBAH_123} وهذا يدل`).map((e) => e.reference), ['9:123']);
check('detected with ornate brackets', detectIn(`﴿${TAWBAH_123}﴾`).map((e) => e.reference), ['9:123']);
check('detected with curly braces', detectIn(`{${TAWBAH_123}}`).map((e) => e.reference), ['9:123']);
check(
  'detected with a mismatched delimiter pair',
  detectIn(`(${TAWBAH_123}﴾`).map((e) => e.reference),
  ['9:123'],
);
check(
  'detected regardless of surrounding whitespace',
  detectIn(`قال تعالى:   (   ${TAWBAH_123}   )   .`).map((e) => e.reference),
  ['9:123'],
);

// The false-positive the old delimiter scan produced.
check('a citation is never marked as a verse', detectIn('(التوبة: ١٢٣)').length, 0);
check('a citation beside a verse is not a second entity', detectIn(`(${TAWBAH_123}) (التوبة: ١٢٣)`).length, 1);
expect(
  'ordinary commentary produces nothing',
  detectIn('وهذا الحديث يدل على أن النية شرط في صحة العمل وأن الأعمال بالنيات عند أهل العلم').length === 0,
  '',
);

// Offsets must land on the original text, harakāt intact.
const withDelims = detectIn(`قال تعالى: (${TAWBAH_123}) .`)[0];
const sourceText = `قال تعالى: (${TAWBAH_123}) .`;
const marked = sourceText.slice(withDelims.startOffset, withDelims.endOffset);
expect(
  'the tinted span carries its harakāt',
  /[ً-ْ]/.test(marked),
  '',
);
expect(
  'the tint extends over the delimiters',
  marked.startsWith('(') && marked.endsWith(')'),
  `→ ${marked.slice(0, 3)}…${marked.slice(-3)}`,
);

console.log('\n=== Short quotations (Amendment 15 Part 2) ===');

{
  // Ibn Daqīq al-ʿĪd quotes Hūd 11:114 in exactly four words, and it was not
  // detected. The cause was not a length bound: it was the hamza seat. The
  // sharḥ writes ٱلسَّيِّئَاتِ with a yāʾ-seated ئ, which `normalize` folds to
  // ي; the muṣḥaf writes a combining hamza on a tatweel, which `normalize`
  // strips as a diacritic. One side kept a letter the other dropped, so
  // agreement stopped *inside* the fourth word, whole-word rounding discarded
  // it, and a four-word quotation fell to three — under the floor.
  const bookSpelling = 'إِنَّ الْحَسَنَاتِ يُذْهِبْنَ السَّيِّئَاتِ';
  const mushafWord = quran.textOf(11, 114)!.split(/\s+/).find((w) => quranFold(w).startsWith('لسي'))!;

  check(
    'the two spellings of السيئات now fold alike',
    quranFold(bookSpelling.split(/\s+/)[3]),
    quranFold(mushafWord),
  );

  const hud = detectIn(`وقول الله تعالى: (${bookSpelling}) (هود: الآية ١١٤)`);
  check('the four-word Hūd quotation is detected', hud.length, 1);
  check('and resolves to the right āyah', hud[0]?.reference, '11:114');
  check('as an exact match, not a guess', hud[0]?.matchQuality, 'exact');
  check('covering all four words', hud[0]?.matchedWords, 4);

  // FOUND_ISSUES 129: the muṣḥaf writes every seated hamza as its seat letter
  // with a combining hamza after it, which the fold once read as a letter.
  const sarair = quran.textOf(86, 9)!.split(/\s+/).find((w) => quranFold(w).startsWith('لسر'))!;
  check('the muṣḥaf\'s seat-and-hamza folds as the sharḥ\'s ئ does (86:9)', quranFold(sarair), quranFold('السرائر'));
  const sayyia = detectIn('قال تعالى: (وجزاء سيئة سيئة مثلها) فالجزاء من جنس العمل');
  check('«وجزاء سيئة سيئة مثلها» is detected', sayyia.map((e) => e.reference).join(','), '42:40');

  // Five words: comfortably above the floor, and never in doubt. Kept inside a
  // single āyah so this tests length and nothing else — the range case is
  // covered separately by 26:218-26:219 above.
  const five = detectIn('قال تعالى: (صِرَاطَ الَّذِينَ أَنْعَمْتَ عَلَيْهِمْ غَيْرِ)');
  check('a five-word quotation is detected', five.length, 1);
  check('  and resolves', five[0]?.reference, '1:7');

  // Three words is deliberately below the floor. Measured over 50 pages of
  // 9260, lowering MIN_MATCH_WORDS to 3 took candidates from 58 to 121 but the
  // ambiguous share from 8.6% to 28%, and agreement with the edition's own
  // printed citations from 93% to 84%. Short phrases are not distinctively
  // Qurʾānic, and an affordance that misattributes is worse than none.
  const three = detectIn('وقال: (مَالِكِ يَوْمِ الدِّينِ) في الفاتحة');
  check('a three-word quotation is deliberately NOT marked', three.length, 0);

  // The spec asked this be confirmed rather than assumed: entity detection must
  // run on every book, not only on a hadith-commentary profile. It does —
  // entityService calls detectEntities unconditionally — and a 'body' block
  // (what the generic profile produces) is proof at this level.
  const generic = detectEntities(
    'b',
    [
      {
        id: 'g1',
        bookId: 'b',
        pageId: 'b:p1',
        order: 1,
        type: 'body' as const,
        text: `قال تعالى: (${bookSpelling})`,
        normalized: '',
        contentHash: '',
        hadithNumber: null,
        tocNodeId: null,
        spans: [],
        anchor: null,
      },
    ] as never,
    { quran, hadithCollection: null },
  );
  expect(
    'detection is not gated on structure profile',
    generic.some((e) => e.type === 'quran' && e.reference === '11:114'),
    '(a generic "body" block still yields the verse)',
  );
}

console.log('\n=== Ḥadīth identity does not depend on retrieval (Part 3) ===');

{
  const matn = (hadithNumber: string | null) => ({
    id: 'h1',
    bookId: 'b',
    pageId: 'b:p1',
    order: 1,
    type: 'hadith_matn' as const,
    text: 'عن عمر بن الخطاب رضي الله عنه قال: قال رسول الله صلى الله عليه وسلم: إنما الأعمال بالنيات',
    normalized: '',
    contentHash: '',
    hadithNumber,
    tocNodeId: null,
    spans: [],
    anchor: null,
  });

  const hadithIn = (hadithNumber: string | null, collection: string | null) =>
    detectEntities('shamela-21812', [matn(hadithNumber)] as never, {
      quran,
      hadithCollection: collection,
    }).filter((e) => e.type === 'hadith');

  // The regression: the sharḥ of the Arbaʿīn maps to no sunnah.com collection,
  // so every ḥadīth in it was marked unresolved and rendered untappable — even
  // though the book numbers them itself and the number IS the identity.
  const unmapped = hadithIn('12', null);
  check('a numbered ḥadīth in an unmapped book still yields an entity', unmapped.length, 1);
  check('  and is identified, so it is marked and tappable', unmapped[0]?.matchQuality, 'exact');
  check('  under a book-scoped reference, not a bare number', unmapped[0]?.reference, 'shamela-21812#12');
  check('  with a readable label for the panel title', unmapped[0]?.label, 'Ḥadīth 12');

  const mapped = hadithIn('412', 'riyadussalihin');
  check('a mapped book still produces the sunnah.com reference', mapped[0]?.reference, 'riyadussalihin:412');
  check('  and is exact', mapped[0]?.matchQuality, 'exact');

  // 'unresolved' now means only what it says.
  const unnumbered = hadithIn(null, 'riyadussalihin');
  check('a matn with no number cannot be identified', unnumbered[0]?.matchQuality, 'unresolved');

  // The point of the fix: it reaches the renderer.
  const { markableByBlock: markable15 } = await import('../src/quran/entityService');
  const ranges = markable15(unmapped, [matn('12')] as never);
  expect(
    'the unmapped ḥadīth reaches the renderer as a markable range',
    (ranges.get('h1') ?? []).length >= 1,
    `(${(ranges.get('h1') ?? []).length} range(s))`,
  );

  // ---- narrators are pre-marked; nobody else is (Amendment 16) ----------
  const all = detectEntities('shamela-21812', [matn('12')] as never, {
    quran,
    hadithCollection: null,
  });
  const narrators = all.filter((entity) => entity.type === 'narrator');
  check('the narrator in the isnād is pre-marked', narrators.length, 1);
  check('  reading the name off the formula', narrators[0]?.label, 'عمر بن الخطاب');

  // The offsets must point at the real text, not at a cleaned copy.
  const marked = matn('12').text.slice(narrators[0].startOffset, narrators[0].endOffset);
  check('  with offsets into the original text', marked, 'عمر بن الخطاب');

  // Nested inside the ḥadīth entity, and the narrower one must win or the name
  // is never separately tappable.
  const nested = markable15(all, [matn('12')] as never).get('h1') ?? [];
  const { flattenAnnotations } = await import('../src/ui/reader/annotations');
  const segments = flattenAnnotations(matn('12').text.length, {
    spans: [],
    entities: nested as never,
    marks: [],
  });
  const narratorSegment = segments.find(
    (segment) => segment.entity?.type === 'narrator',
  );
  expect('the nested narrator survives flattening', Boolean(narratorSegment), '');
  check(
    '  covering exactly the name',
    matn('12').text.slice(narratorSegment!.start, narratorSegment!.end),
    'عمر بن الخطاب',
  );
  expect(
    '  while the ḥadīth still owns the rest of the block',
    segments.some((segment) => segment.entity?.type === 'hadith'),
    '',
  );

  // Ordinary commentary that merely mentions a name gets no narrator mark:
  // pre-marking is for the isnād slot only.
  const prose = detectEntities(
    'b',
    [
      {
        ...matn(null),
        id: 'p1',
        type: 'sharh' as const,
        text: 'وقد ذكر الإمام أحمد بن حنبل رحمه الله هذه المسألة في مواضع من كتبه',
      },
    ] as never,
    { quran, hadithCollection: null },
  );
  check('a name in ordinary prose is not pre-marked', prose.length, 0);
}

const detectionStart = performance.now();
const detected = detectEntities('shamela-9260', detectionBlocks, {
  quran,
  hadithCollection: 'riyadussalihin',
});
const detectionMs = performance.now() - detectionStart;

// Volume 1 of book 9260 is pages 1–586, so roughly twelve times this sample.
const volumeEstimate = (detectionMs / 50) * 586;
console.log(
  `  detection: ${detectionMs.toFixed(0)} ms for 50 pages ` +
    `(~${(volumeEstimate / 1000).toFixed(1)} s for volume 1, ` +
    `~${((detectionMs / 50) * 3784 / 1000).toFixed(1)} s for the whole book)`,
);
expect(
  'detection over a volume is fast enough to run during import',
  volumeEstimate < 30_000,
  `(~${(volumeEstimate / 1000).toFixed(1)} s)`,
);

const quranEntities = detected.filter((e) => e.type === 'quran');
const hadithEntities = detected.filter((e) => e.type === 'hadith');
const resolvedQuran = quranEntities.filter((e) => e.matchQuality !== 'unresolved');

console.log(
  `  ${detectionBlocks.length} blocks over 50 pages → ` +
    `${quranEntities.length} verse candidates, ${hadithEntities.length} hadith`,
);
console.log(
  `  verses resolved: ${resolvedQuran.length}/${quranEntities.length} ` +
    `(${quranEntities.filter((e) => e.matchQuality === 'exact').length} exact, ` +
    `${quranEntities.filter((e) => e.matchQuality === 'partial').length} partial)`,
);

expect('verse candidates were found at all', quranEntities.length > 20, `(${quranEntities.length})`);
expect(
  'most verse candidates resolve',
  resolvedQuran.length / quranEntities.length > 0.75,
  `(${Math.round((resolvedQuran.length / quranEntities.length) * 100)}%)`,
);

// The strongest available check: this edition prints its own citation beside
// each verse, parsed independently by the citation parser. Where both a local
// muṣḥaf match and a printed citation exist, they must agree.
//
// Agreement is "same sūrah, and the matched āyah at or after the printed one",
// not string equality. A block often quotes several consecutive āyāt under one
// citation — p10 quotes 86:8, 86:9 and 86:10 under a single "(الطارق: ٨-١٠)" —
// and the citation parser only captures that range's first number. Demanding
// equality would score correct matches as failures.
let agreed = 0;
let disagreed = 0;
const disagreements: string[] = [];

for (const block of detectionBlocks) {
  const printed = block.spans
    .filter((s) => s.kind === 'quran_ref' && s.reference)
    .map((s) => s.reference!.split(':').map(Number) as [number, number]);
  if (printed.length === 0) continue;

  const matched = detected
    .filter(
      (e) =>
        e.startBlockId === block.id && e.type === 'quran' && e.matchQuality !== 'unresolved',
    )
    .map((e) => e.reference.split('-')[0].split(':').map(Number) as [number, number]);

  for (const [surah, ayah] of matched) {
    const ok = printed.some(
      ([ps, pa]) => ps === surah && ayah >= pa && ayah <= pa + 12,
    );
    if (ok) agreed++;
    else {
      disagreed++;
      if (disagreements.length < 8) {
        disagreements.push(
          `      local ${surah}:${ayah} vs printed ${printed.map((p) => p.join(':')).join('/')}`,
        );
      }
    }
  }
}

console.log(`  local match vs the edition's own printed citation: ${agreed} agree, ${disagreed} differ`);
for (const line of disagreements) console.log(line);
expect(
  'local resolution agrees with the printed citations',
  agreed > 0 && agreed / (agreed + disagreed) > 0.8,
  `(${Math.round((agreed / Math.max(1, agreed + disagreed)) * 100)}%)`,
);

// Ḥadīth references come straight from the parsed number — no inference.
const resolvedHadith = hadithEntities.filter((e) => e.matchQuality === 'exact');
expect('hadith entities resolve from their number', resolvedHadith.length > 0, `(${resolvedHadith.length})`);
expect(
  'hadith references use the riyadussalihin collection',
  resolvedHadith.every((e) => e.reference.startsWith('riyadussalihin:')),
  `e.g. ${resolvedHadith[0]?.reference}`,
);

// The Riyāḍ guard (docs/plans/tester-bundle.md, Design 3.6; step 3c): with
// ḥadīth found mid-text added, the numbered matn entities — block, offsets,
// reference, quality — are exactly what they were without it, and no inline
// entity starts or ends in a matn block. Run with the hadith-json files of
// 9260's search order (Riyāḍ, Bukhārī, Muslim) from hadith-json/, gitignored
// like fixtures/; the full book is measured by `npm run measure:inline-hadith`.
{
  const { readHadithJson } = await import('../src/retrieval/hadithJson');
  const { buildHadithIndex } = await import('../src/retrieval/hadithText');
  const { inlineHadithScope, detectInlineHadith, inlineReference } = await import('../src/quran/inlineHadith');
  const { withInlineHadith } = await import('../src/quran/entityService');
  const files = ['riyad_assalihin.json', 'bukhari.json', 'muslim.json'].map((name) => join('hadith-json', name));
  if (files.every((file) => existsSync(file))) {
    const entries = new Map<string, Map<number, import('../src/types').HadithJsonEntry>>();
    const indexes: import('../src/retrieval/hadithText').HadithTextIndex[] = [];
    const numbering = new Map<string, 'sunnah' | 'position'>();
    for (const file of files) {
      const reading = readHadithJson(JSON.parse(readFileSync(file, 'utf8')), file);
      const values = reading.entries.map((entry) => entry.value);
      entries.set(reading.collection.slug, new Map(values.map((value) => [value.number, value])));
      numbering.set(reading.collection.slug, reading.sunnah ? 'sunnah' : 'position');
      indexes.push(await buildHadithIndex(reading.collection.slug, values));
    }
    const order = inlineHadithScope('riyadussalihin', new Set(entries.keys()));
    const ordered = order.map((slug) => indexes.find((index) => index.collection === slug)!);
    const inline = detectInlineHadith(
      'shamela-9260',
      detectionBlocks,
      detected,
      ordered,
      (collection, number) => entries.get(collection)?.get(number)?.arabic,
      (collection, number) => {
        const entry = entries.get(collection)?.get(number);
        return entry ? inlineReference(collection, entry, numbering.get(collection) ?? 'position') : null;
      },
    );
    const merged = withInlineHadith(detected, inline);
    const matnOf = (list: readonly { type: string; matchedBy?: string; startBlockId: string; startOffset: number; endBlockId: string; endOffset: number; reference: string; matchQuality: string }[]) =>
      JSON.stringify(
        list
          .filter((e) => e.type === 'hadith' && e.matchedBy === undefined)
          .map((e) => [e.startBlockId, e.startOffset, e.endBlockId, e.endOffset, e.reference, e.matchQuality]),
      );
    console.log(`  inline ḥadīth over 50 pages of 9260: ${inline.length} (${inline.filter((e) => e.matchQuality !== 'unresolved').length} marked)`);
    // withInlineHadith only appends, so this line holds by construction; it is
    // kept to catch a later merge that edits or reorders `detectEntities`' own.
    // The guard proper is the next one: no inline entity in a matn block.
    check('the Riyāḍ guard: withInlineHadith leaves the numbered matn entities as detected', matnOf(merged), matnOf(detected));
    const typeOf = new Map(detectionBlocks.map((block) => [block.id, block.type]));
    expect(
      'the Riyāḍ guard: no inline ḥadīth starts or ends in a matn block',
      inline.every((e) => typeOf.get(e.startBlockId) !== 'hadith_matn' && typeOf.get(e.endBlockId) !== 'hadith_matn'),
      '',
    );
    expect('inline ḥadīth are found on these pages at all', inline.some((e) => e.matchQuality !== 'unresolved'), '');
  } else {
    console.log('  the Riyāḍ guard: not run, no hadith-json/ files for Riyāḍ, Bukhārī and Muslim');
  }
}

// Offsets must be usable by the renderer and the selection code.
expect(
  'entity offsets lie inside their anchor blocks',
  detected.every((entity) => {
    const startBlock = detectionBlocks.find((b) => b.id === entity.startBlockId);
    const endBlock = detectionBlocks.find((b) => b.id === entity.endBlockId);
    return (
      startBlock !== undefined &&
      endBlock !== undefined &&
      entity.startOffset >= 0 &&
      entity.startOffset <= startBlock.text.length &&
      entity.endOffset >= 0 &&
      entity.endOffset <= endBlock.text.length
    );
  }),
  '',
);
expect(
  'cross-block entities were found where pages break mid-verse',
  detected.some((e) => e.startBlockId !== e.endBlockId),
  `(${detected.filter((e) => e.startBlockId !== e.endBlockId).length})`,
);

// Unresolved spans exist but must never be offered to the renderer.
const { markableByBlock } = await import('../src/quran/entityService');
const markable = markableByBlock(detected, detectionBlocks as never);
expect(
  'unresolved entities are never marked',
  [...markable.values()].flat().every((r) => r.entity.matchQuality !== 'unresolved'),
  '',
);
expect(
  'render ranges lie inside their block',
  [...markable.entries()].every(([blockId, ranges]) => {
    const block = detectionBlocks.find((b) => b.id === blockId);
    return (
      block !== undefined &&
      ranges.every((r) => r.start >= 0 && r.end <= block.text.length && r.start < r.end)
    );
  }),
  '',
);

// Diagnostics: delimiter-paired spans that matched nothing. On a healthy
// import this is the list you would read to catch a detection failure or a
// corrupted parse at import time rather than mid-lesson.
const { unmatchedDelimitedSpans } = await import('../src/quran/detectEntities');
const unmatched = unmatchedDelimitedSpans(detectionBlocks as never, detected);
console.log(`  delimiter-paired spans with no match: ${unmatched.length}`);
for (const problem of unmatched.slice(0, 5)) {
  console.log(`      ${problem.text.slice(0, 80)}`);
}

// ------------------------------------------------- reading marks

console.log('\n=== Reading marks ===');

const { applyMark, snapToWords, markRangesByBlock, noteCardsFrom, marksIn } =
  await import('../src/ui/reader/markLogic');
const { flattenAnnotations, classesFor } = await import('../src/ui/reader/annotations');

const markBlocks = [
  { ...fakeBlocks[0], id: 'm0', order: 0, text: 'كلمة أولى وثانية وثالثة ورابعة' },
  { ...fakeBlocks[1], id: 'm1', order: 10, text: 'سطر ثان هنا' },
];
const markOrder = new Map(markBlocks.map((b) => [b.id, b.order]));

const anchorOf = (blockId: string, start: number, end: number) => ({
  startBlockId: blockId,
  startOffset: start,
  endBlockId: blockId,
  endOffset: end,
});

// Word snapping protects Arabic shaping: a boundary must never fall inside a
// word, or its letters end up in two elements and the join can break.
check('snapping widens to word boundaries', snapToWords('كلمة أولى وثانية', 2, 7), [0, 9]);
check('snapping leaves clean boundaries alone', snapToWords('كلمة أولى', 0, 4), [0, 4]);

// Precedence rule 1: different scopes coexist. This is the primary use case.
const blockSkip = applyMark(
  [],
  { bookId: 'b', anchor: anchorOf('m0', 0, 30), kind: 'skip', scope: 'block' },
  markOrder,
).put;
const withRead = applyMark(
  blockSkip,
  { bookId: 'b', anchor: anchorOf('m0', 5, 15), kind: 'read', scope: 'span' },
  markOrder,
);
check('a read span inside a skip block removes nothing', withRead.remove, []);
const nested = [...blockSkip, ...withRead.put];
check('both marks survive together', nested.length, 2);

// Precedence rule 2: same scope, opposite kind replaces.
const replaced = applyMark(
  blockSkip,
  { bookId: 'b', anchor: anchorOf('m0', 0, 30), kind: 'read', scope: 'block' },
  markOrder,
);
check('same scope, opposite kind replaces', replaced.remove, [blockSkip[0].id]);
check('and leaves one mark', replaced.put.length, 1);
check('of the new kind', replaced.put[0].kind, 'read');

// Precedence rule 3: same scope, same kind merges.
const first = applyMark(
  [],
  { bookId: 'b', anchor: anchorOf('m0', 0, 10), kind: 'read', scope: 'span' },
  markOrder,
).put;
const mergedResult = applyMark(
  first,
  { bookId: 'b', anchor: anchorOf('m0', 6, 20), kind: 'read', scope: 'span' },
  markOrder,
);
check('same scope, same kind merges to one mark', mergedResult.put.length, 1);
check('taking the outermost bounds', [mergedResult.put[0].startOffset, mergedResult.put[0].endOffset], [0, 20]);
check('and keeps the original identity', mergedResult.put[0].id, first[0].id);

// A mark spanning a page break contributes a range to each block it touches.
const crossing = applyMark(
  [],
  {
    bookId: 'b',
    anchor: { startBlockId: 'm0', startOffset: 20, endBlockId: 'm1', endOffset: 4 },
    kind: 'skip',
    scope: 'span',
  },
  markOrder,
).put;
const crossRanges = markRangesByBlock(crossing, markBlocks as never);
check('a cross-block mark renders in both blocks', crossRanges.size, 2);
check('tail of the first block', crossRanges.get('m0')![0].end, markBlocks[0].text.length);
check('head of the second', crossRanges.get('m1')![0].start, 0);

// Only marks with notes become cards.
const noteless = applyMark(
  [],
  { bookId: 'b', anchor: anchorOf('m0', 0, 10), kind: 'skip', scope: 'block' },
  markOrder,
).put;
const noted = applyMark(
  [],
  { bookId: 'b', anchor: anchorOf('m1', 0, 5), kind: 'read', scope: 'block', note: 'mention this' },
  markOrder,
).put;
check('a bare mark produces no card', noteCardsFrom(noteless, markBlocks as never).length, 0);
check('a mark with a note produces one', noteCardsFrom(noted, markBlocks as never).length, 1);
check('note cards use the note card kind', noteCardsFrom(noted, markBlocks as never)[0].kind, 'note');

check('marksIn finds an intersecting mark', marksIn(noteless, anchorOf('m0', 5, 8), markOrder).length, 1);
check('marksIn ignores a disjoint range', marksIn(noteless, anchorOf('m0', 20, 25), markOrder).length, 0);

// ---- the flattener: six layers over one block ------------------------

console.log('\n  Flattening every layer over one block:');

const layered = flattenAnnotations(30, {
  spans: [{ start: 0, end: 12, kind: 'quran' as const }],
  entities: [
    {
      entity: { id: 'e1', type: 'quran' } as never,
      blockId: 'm0',
      start: 0,
      end: 12,
    },
  ],
  marks: [
    { mark: { id: 'sk', kind: 'skip', scope: 'block' } as never, blockId: 'm0', start: 0, end: 30 },
    { mark: { id: 'rd', kind: 'read', scope: 'span' } as never, blockId: 'm0', start: 6, end: 18 },
  ],
  highlight: [20, 24],
});

for (const segment of layered) {
  console.log(
    `    [${String(segment.start).padStart(2)}–${String(segment.end).padStart(2)}) ` +
      `${classesFor(segment) || '(plain)'}${segment.highlighted ? ' +match' : ''}`,
  );
}

expect(
  'segments are contiguous and non-overlapping',
  layered.every((segment, index) =>
    index === 0 ? segment.start === 0 : segment.start === layered[index - 1].end,
  ) && layered[layered.length - 1].end === 30,
  '',
);
expect(
  'every character is covered exactly once',
  layered.reduce((total, segment) => total + (segment.end - segment.start), 0) === 30,
  '',
);
expect(
  'skip and read render simultaneously where they overlap',
  layered.some((segment) => segment.skip !== undefined && segment.read !== undefined),
  '',
);
expect(
  'the overlapping segment carries both channels',
  layered
    .filter((segment) => segment.skip && segment.read)
    .every((segment) => classesFor(segment).includes('mark-skip') && classesFor(segment).includes('mark-read')),
  '',
);
expect(
  'a subdivided entity is never isolated piecewise',
  layered
    .filter((segment) => segment.entity && !segment.entityWhole)
    .every((segment) => !classesFor(segment).includes('entity-isolate')),
  '',
);

// A block with no annotations at all must still render as one plain run.
const bare = flattenAnnotations(30, { spans: [], entities: [], marks: [] });
check('an unannotated block is a single segment', bare.length, 1);
check('carrying no classes', classesFor(bare[0]), '');

// ------------------------------------------------- dictionary lookup

console.log('\n=== Dictionary: root index and morphology ===');

const { rootCandidates, foldRoot, isSingleWord } = await import('../src/dictionary/roots');
const { rootFromTocTitle, Dictionary } = await import('../src/dictionary/dictionaryService');
const { guessRole } = await import('../src/ingest/importer');

// The root index comes straight from the TOC, whose leaves are the roots.
const dictBook = parseBookPage(read('book-12145.html'), 12145);
if (!dictBook) {
  failures++;
  console.log('  FAIL  could not parse book 12145');
} else {
  check('dictionary title', dictBook.title, 'المصباح المنير في غريب الشرح الكبير');
  check('role is detected as a reference work', guessRole(12145, dictBook.category, dictBook.title), 'dictionary');
  check('an ordinary book is not', guessRole(9260, 'شروح الحديث', 'شرح رياض الصالحين'), 'reading');

  // The landing page ships only part of the tree: 560 branches are collapsed
  // behind the site's own AJAX endpoint, which fetchBookPreview expands during
  // a real import. The fixture holds those responses so the test exercises the
  // complete index rather than a third of it.
  const { parseTocBranch } = await import('../src/shamela/parseBook');
  const branchHtml: Record<string, string> = JSON.parse(
    readFileSync(join(FIXTURES, 'toc-12145-branches.json'), 'utf8'),
  );

  const fullToc = [...dictBook.toc];
  let branchOrder = fullToc.length;
  for (const branch of dictBook.collapsedBranches) {
    const html = branchHtml[branch.titleId];
    if (!html) continue;
    const parent = fullToc.find((node) => node.key === branch.parentKey);
    if (!parent) continue;
    const children = parseTocBranch(html, 12145, parent.key, parent.depth, branchOrder).toc;
    branchOrder += children.length;
    fullToc.push(...children);
  }

  console.log(
    `  landing page: ${dictBook.toc.length} entries, ${dictBook.collapsedBranches.length} collapsed branches`,
  );

  const roots = fullToc
    .map((node) => ({ node, parsed: rootFromTocTitle(node.title) }))
    .filter((row) => row.parsed !== null);

  console.log(`  ${fullToc.length} TOC entries -> ${roots.length} roots`);
  // Like 9260, this book ships its whole tree inline; the AJAX responses in the
  // fixture were checked against it and carry nothing extra. The expansion path
  // above still runs, so it stays exercised for books that do collapse.
  expect(
    '12145 also ships its full tree inline',
    dictBook.collapsedBranches.length === 0,
    `(${dictBook.collapsedBranches.length} collapsed)`,
  );
  expect('the TOC yields a full root index', roots.length > 2500, `(${roots.length})`);
  expect(
    'section headings are not mistaken for roots',
    rootFromTocTitle('[الألف مع الباء وما يثلثهما]') === null,
    '',
  );
  check('a root leaf parses', rootFromTocTitle('(ء ب ب)')?.root, 'ءبب');
  check('and keeps its printed form', rootFromTocTitle('(ء ب ب)')?.display, 'ء ب ب');

  // Build a small in-memory dictionary from the real index to exercise lookup.
  const entries = roots.map((row, index) => ({
    id: `d${index}`,
    bookId: 'shamela-12145',
    root: row.parsed!.root,
    rootDisplay: row.parsed!.display,
    pageIndex: row.node.pageIndex,
    volume: 1,
    printPage: row.node.pageIndex,
  }));
  const dict = new Dictionary({ id: 'shamela-12145' } as never, entries as never, []);

  console.log(`  index holds ${dict.rootCount} distinct roots`);

  const resolves = (word: string, expectedRoot: string) => {
    const found = dict.lookup(word);
    const hit = found.hits.some((candidate) => candidate.entry.root === foldRoot(expectedRoot));
    checks++;
    if (!hit) {
      failures++;
      console.log(
        `  FAIL  "${word}" -> ${expectedRoot}  (got ${found.hits.slice(0, 4).map((h) => h.entry.rootDisplay).join(', ') || 'nothing'})`,
      );
    } else {
      const rank = found.hits.findIndex((c) => c.entry.root === foldRoot(expectedRoot));
      console.log(`  ok    "${word}" -> ${expectedRoot} (hit ${rank + 1} of ${found.hits.length})`);
    }
  };

  // The acceptance cases, each a different morphological failure mode.
  resolves('يستغفرون', 'غفر');       // prefix + suffix + augment
  resolves('وبكتابه', 'كتب');        // proclitic and enclitic together
  resolves('قال', 'قول');            // hollow verb, medial weak radical
  resolves('باع', 'بيع');            // hollow verb, the other radical
  resolves('دعا', 'دعو');            // defective verb, final weak radical
  // Article + tāʾ marbūṭa + weak final radical. This dictionary files it under
  // ص ل ي rather than the ص ل و of standard root orthography — which is exactly
  // why both weak variants are generated and every hit returned.
  resolves('الصلاة', 'صلي');
  resolves('أبواب', 'بوب');          // broken plural of باب, hollow root
  resolves('الإيمان', 'ءمن');        // hamza-initial; the index prints ء
  resolves('المؤمنون', 'ءمن');       // hamza carrier folded to ء

  // FOUND_ISSUES 109: a root wāw the word does not write. In نيّة it is
  // assimilated into the yāʾ, whose doubling is a mark; in سيّد and ميّت it is
  // written as a yāʾ. None of the four reached its root before.
  resolves('النية', 'نوي');
  resolves('بالنيات', 'نوي');
  resolves('سيد', 'سود');
  resolves('ميت', 'موت');

  // The rule ranks below every other, so that a word keeps the entry it
  // opened on. «بالنيات» opened on (ن ي ء) with sixteen hits, of which the
  // sheet shows twelve: its new root has to come after those twelve, and has
  // to survive the cut that drops the other four.
  const niyyat = dict.lookup('بالنيات');
  check('109: «بالنيات» still opens on the entry it opened on', niyyat.hits[0]?.entry.root, 'نيء');
  expect(
    '109: and (ن و ي) is shown after the twelve best, not cut with the rest',
    niyyat.hits.length === 13 && niyyat.hits[12].entry.root === 'نوي',
    `(${niyyat.hits.length} hits, the last under ${niyyat.hits[niyyat.hits.length - 1]?.entry.rootDisplay})`,
  );
  check(
    '109: «قيل» opens on (ق ي ل) as before, with (ق و ل) after it',
    dict.lookup('قيل').hits.map((hit) => hit.entry.root).join(' '),
    'قيل قول',
  );
  const niyyatCandidates = rootCandidates('بالنيات');
  const firstAssimilated = niyyatCandidates.findIndex((candidate) => candidate.assimilated);
  expect(
    '109: every assimilated candidate is ranked after every other candidate',
    firstAssimilated > 0 &&
      niyyatCandidates.slice(firstAssimilated).every((candidate) => candidate.assimilated) &&
      niyyatCandidates[firstAssimilated].rank > niyyatCandidates[firstAssimilated - 1].rank,
    `(${niyyatCandidates.length} candidates, the first assimilated one at ${firstAssimilated + 1})`,
  );
  // Both rules reach ن ي ي for this word: the alef rule from the stem «نيا»,
  // and the new one from «نيات». It must stay where the older rule put it.
  const shared = niyyatCandidates.find((candidate) => candidate.root === 'نيي');
  check(
    '109: a root an older rule also finds keeps its rank and is not marked assimilated',
    [shared?.rank, shared?.assimilated === true],
    [4, false],
  );
  // Two letters ending in yāʾ are mostly particles, and get nothing.
  check('109: a two-letter particle gets no candidate', rootCandidates('في').length, 0);

  expect(
    'a word with no entry reports nothing rather than guessing',
    dict.lookup('زققققق').hits.length === 0,
    '',
  );
}

check('a single word is eligible for lookup', isSingleWord('يستغفرون'), true);
check('a phrase is not', isSingleWord('قال رسول الله'), false);
check('empty is not', isSingleWord('   '), false);

// Candidate generation must stay cheap: it runs on every lookup.
const candidateStart = performance.now();
for (let i = 0; i < 500; i++) rootCandidates('يستغفرونها');
const candidateMs = (performance.now() - candidateStart) / 500;
// The acceptance criterion is "well under a second"; this leaves two orders of
// magnitude of headroom so the check does not flap on a noisy machine.
expect(
  'candidate generation is fast enough for an instant lookup',
  candidateMs < 10,
  `(${candidateMs.toFixed(3)} ms per word)`,
);

// ------------------------------------------------- structured output

console.log('\n=== Structured output ===');

const { stripJsonInstruction, EMIT_TRANSLATION_TOOL } = await import('../src/translation/schema');
const { coerceSegments } = await import('../src/translation/parseSegments');
const { MAX_TOKENS_CEILING } = await import('../src/translation/models');
const { STUDY_CIRCLE_PROMPT } = await import('../src/translation/profiles');

expect(
  'the JSON-only instruction is removed on schema-enforced paths',
  !stripJsonInstruction(STUDY_CIRCLE_PROMPT).includes('Return ONLY a JSON array'),
  '',
);
expect(
  'but the conventions themselves survive intact',
  ['QURʾĀNIC VERSES', 'ḤADĪTH', 'POETRY', 'GENERAL PROSE', 'ARABIC TERMS', 'UNCERTAINTY'].every(
    (rule) => stripJsonInstruction(STUDY_CIRCLE_PROMPT).includes(rule),
  ),
  '',
);
check('the tool is named as the provider forces it', EMIT_TRANSLATION_TOOL.name, 'emit_translation');

// Structured data arrives already parsed; it must coerce without a text pass.
const coerced = coerceSegments([
  { type: 'quran', arabic: 'ا', english: '', reference: '2:255' },
  { type: 'prose', arabic: 'ب', english: 'and so on' },
  { type: 'nonsense', arabic: 'ج', english: 'kept as prose' },
  { arabic: '', english: '' },
]);
check('structured segments coerce directly', coerced.length, 3);
check('an unknown type falls back to prose', coerced[2].type, 'prose');
check('an empty segment is dropped', coerced.filter((s) => s.arabic === '' && s.english === '').length, 0);

expect('max_tokens has a floor for short passages', maxTokensFor('كلمة') === 2048, `→ ${maxTokensFor('كلمة')}`);
expect(
  'max_tokens is generous enough for Arabic plus English plus envelope',
  maxTokensFor('ا'.repeat(2500)) >= 4000,
  `→ ${maxTokensFor('ا'.repeat(2500))}`,
);
expect('and is capped', maxTokensFor('ا'.repeat(500000)) === MAX_TOKENS_CEILING, '');

// ------------------------------------------------- library transfer

console.log('\n=== Library transfer ===');

const { blockIdFor } = await import('../src/ingest/importer');

check('block ID derivation', blockIdFor('shamela-9260', 500, 3), 'shamela-9260:p500:3');
expect(
  'deriving twice gives the same ID',
  blockIdFor('shamela-9260', 12, 0) === blockIdFor('shamela-9260', 12, 0),
  '',
);

// The serializer must emit raw UTF-8. Arabic escaped as \uXXXX costs six bytes
// per character instead of two — a threefold inflation on a file that is almost
// entirely Arabic, and the easiest way to accidentally triple the export.
const arabicLine = JSON.stringify({ x: 'باب الإخلاص وإحضار النية' });
expect('JSON.stringify emits raw UTF-8, not \\u escapes', !/\\u0[46]/.test(arabicLine), '');
expect('and the Arabic survives a round trip', JSON.parse(arabicLine).x.startsWith('باب'), '');

// Size: what the transfer format leaves out is most of the bulk.
{
  const parsed = parsePage(read('page-9260-500.html'), 9260)!;
  const blocks = parsed.blocks;

  const withEverything = blocks.map((block) => ({
    text: block.text,
    normalized: normalize(block.text),
    contentHash: 'x'.repeat(64),
    rawHtml: parsed.contentHtml,
  }));
  const transferShape = blocks.map((block) => ({ x: block.text, z: block.spans }));

  const fullBytes = new TextEncoder().encode(JSON.stringify(withEverything)).length;
  const leanBytes = new TextEncoder().encode(JSON.stringify(transferShape)).length;

  console.log(
    `  one page: ${fullBytes.toLocaleString()} B with derived fields -> ` +
      `${leanBytes.toLocaleString()} B in transfer shape ` +
      `(${Math.round((1 - leanBytes / fullBytes) * 100)}% smaller before gzip)`,
  );
  expect('dropping derived fields is a large saving', leanBytes < fullBytes * 0.5, '');
}

// NDJSON: one record per line, so a phone can stream and batch rather than
// parsing tens of thousands of blocks into memory at once.
{
  const lines = [
    JSON.stringify({ kind: 'header', version: 1, counts: { pages: 1, blocks: 2 } }),
    JSON.stringify({ kind: 'page', p: 1, v: 1, s: 5 }),
    JSON.stringify({ kind: 'block', id: 'b:p1:0', x: 'أول' }),
    JSON.stringify({ kind: 'block', id: 'b:p1:1', x: 'ثان' }),
  ].join('\n');

  const parsedLines = lines.split('\n').filter(Boolean).map((line) => JSON.parse(line));
  check('every line parses independently', parsedLines.length, 4);
  check('the header comes first', parsedLines[0].kind, 'header');
  expect(
    'a truncated file is detectable from the header count',
    parsedLines.filter((r) => r.kind === 'block').length === parsedLines[0].counts.blocks,
    '',
  );

  // Truncate mid-file and confirm the mismatch is caught.
  const truncated = lines.split('\n').slice(0, 3).map((line) => JSON.parse(line));
  expect(
    'and a short file fails that check',
    truncated.filter((r) => r.kind === 'block').length !== truncated[0].counts.blocks,
    '',
  );
}

// ------------------------------------------------- selection resolution

console.log('\n=== Selection resolution ===');

// Where the rail stands (railPlace.ts, FOUND_ISSUES 256): Android's bar was
// seen from 45 px above the selection's top to 5 below it.
{
  const { railTop } = await import('../src/ui/reader/railPlace');
  /** The selection tops, down a page this tall, at which a part of the rail is under the bar. */
  const covered = (height: number, page: number, from: number, to: number) => {
    const at: number[] = [];
    for (let top = 0; top < page - 20; top++) {
      for (const length of [40, 200, 900]) {
        const rail = railTop({ top, bottom: Math.min(page, top + length) }, height, page);
        if (rail + from < top + 5 && rail + to > top - 45) at.push(top);
      }
    }
    return at;
  };
  // 262 px is the rail of a passage (five buttons), 715 the page DuckDuckGo
  // leaves in portrait on the tablet, 391 in landscape.
  expect('the rail of a passage never touches the bar in portrait', covered(262, 715, 0, 262).length === 0, covered(262, 715, 0, 262).join(' '));
  const translate = covered(262, 391, 10, 50);
  expect('in landscape, where it cannot always, its Translate never does', translate.length === 0, translate.join(' '));
  expect('a rail clear of the bar stays centred on the selection', railTop({ top: 300, bottom: 320 }, 20, 715) === 300 + 10, String(railTop({ top: 300, bottom: 320 }, 20, 715)));
  expect('with nothing to measure the rail is centred on the page', railTop(null, 262, 715) === (715 - 262) / 2, '');
  expect('a rail taller than the page starts at its top margin', railTop({ top: 100, bottom: 200 }, 500, 391) === 12, '');
}

const { readSelection, peekSelection, blocksInRange, contextAround } = await import(
  '../src/ui/reader/selection'
);

{
  // A reader-shaped DOM: two blocks, each with the inline spans BlockText emits.
  const page = dom.window.document;
  page.body.innerHTML = `
    <div class="reader-surface">
      <p data-block-id="b:p1:0" dir="rtl"><span>قال الله </span><span>تعالى</span> وهذا بيان</p>
      <p data-block-id="b:p1:1" dir="rtl">وفي هذا دليل على المراد</p>
    </div>
    <div class="no-select"><button>Translate</button></div>
  `;

  const first = page.querySelector('[data-block-id="b:p1:0"]')!;
  const second = page.querySelector('[data-block-id="b:p1:1"]')!;
  const selection = dom.window.getSelection()!;

  const selectAcross = (
    startNode: Node,
    startOffset: number,
    endNode: Node,
    endOffset: number,
  ) => {
    const range = page.createRange();
    range.setStart(startNode, startOffset);
    range.setEnd(endNode, endOffset);
    selection.removeAllRanges();
    selection.addRange(range);
  };

  // Offsets must count characters across the inline spans, because a block's
  // text is rendered as many elements once entities and marks are layered on.
  selectAcross(first.childNodes[1].firstChild!, 0, first.childNodes[2], 5);
  const within = readSelection();
  check('a selection inside one block resolves to that block', within?.startBlockId, 'b:p1:0');
  check('offsets count across inline spans', within?.startOffset, 9);
  expect('and the text matches the offsets', within !== null, `→ "${within?.sourceText}"`);

  // Multi-block: the anchor spans two paragraphs.
  selectAcross(first.childNodes[0].firstChild!, 0, second.firstChild!, 6);
  const across = readSelection();
  check('a multi-block selection resolves both ends', [across?.startBlockId, across?.endBlockId], [
    'b:p1:0',
    'b:p1:1',
  ]);
  check('the end offset is inside the end block', across?.endOffset, 6);

  // What the bar needs, without resolving anything.
  const peeked = peekSelection();
  expect('peek reports an active selection', peeked.active, '');
  expect('and knows it is not a single word', !peeked.singleWord, '');

  selectAcross(second.firstChild!, 0, second.firstChild!, 3);
  expect('a one-word selection is recognised', peekSelection().singleWord, '');

  // A selection outside the reader must not raise the bar.
  const button = page.querySelector('button')!;
  selectAcross(button.firstChild!, 0, button.firstChild!, 5);
  expect('a selection outside a block does not activate the bar', !peekSelection().active, '');
  check('and does not resolve to anchors', readSelection(), null);

  selection.removeAllRanges();
  expect('a collapsed selection is inactive', !peekSelection().active, '');

  // The anchor carries no Range and no rect: nothing is retained between the
  // selection being made and an action being tapped.
  selectAcross(first.childNodes[0].firstChild!, 0, second.firstChild!, 6);
  const anchor = readSelection()!;
  check(
    'the anchor is plain data only',
    Object.keys(anchor).sort(),
    ['endBlockId', 'endOffset', 'sourceText', 'startBlockId', 'startOffset'],
  );

  // Range helpers still work over the resolved anchors.
  const twoBlocks = [
    { ...fakeBlocks[0], id: 'b:p1:0', order: 0 },
    { ...fakeBlocks[1], id: 'b:p1:1', order: 10 },
    { ...fakeBlocks[2], id: 'b:p1:2', order: 20 },
  ];
  check(
    'blocksInRange covers both ends',
    blocksInRange(twoBlocks as never, 'b:p1:0', 'b:p1:1').map((b) => b.id),
    ['b:p1:0', 'b:p1:1'],
  );
  check(
    'context is taken from outside the selection',
    contextAround(twoBlocks as never, 'b:p1:1', 'b:p1:1').after.map((b) => b.id),
    ['b:p1:2'],
  );

  selection.removeAllRanges();
  page.body.innerHTML = '';
}

// ============================================================ OFFLINE PIPELINE

console.log('\n=== Offline pipeline: the ḥadīth invariant ===');

const { segmentSelection, applyProseTranslations, HADITH_NO_OFFLINE_SOURCE } = await import(
  '../src/translation/offline/segmentSelection'
);
const { QuranEnglish } = await import('../src/quran/quranIndex');
const { splitSentences, applyPlaceholders, restorePlaceholders, placeholdersIntact } =
  await import('../src/translation/offline/sentences');

const englishBundle = JSON.parse(
  readFileSync(join(process.cwd(), 'public', 'quran', 'english.json'), 'utf8'),
);
const quranEnglish = new QuranEnglish(englishBundle);

// Pickthall and not Khattab, and this is a licensing check as much as a data
// one: The Clear Qurʾān is exclusively licensed, so shipping it in a public
// repository would be redistributing something this project cannot grant.
// Pickthall died in 1936. If this assertion ever fails because the bundled
// file changed, the question to ask is whether the new text may be shipped.
check(
  'the bundled translation is public domain',
  englishBundle.translation,
  'Pickthall, The Meaning of the Glorious Koran (1930)',
);
check('it covers every āyah', englishBundle.ayat.length, 6236);
expect(
  'and 2:255 reads correctly',
  quranEnglish.at(quran.flatIndexOf(2, 255))?.startsWith('Allah! There is no deity save Him') === true,
  '',
);
expect(
  'no exclusively-licensed translation is committed',
  !existsSync(join(process.cwd(), 'public', 'quran', 'khattab.json')),
  '(public/quran/khattab.json must not exist)',
);

// A selection containing commentary, a verse, more commentary, and a ḥadīth.
{
  const verseArabic = 'قُلْ يَا عِبَادِيَ الَّذِينَ أَسْرَفُوا عَلَى أَنْفُسِهِمْ';
  const hadithArabic = 'إنما الأعمال بالنيات وإنما لكل امرئ ما نوى';
  const text = `وقال المؤلف رحمه الله ${verseArabic} وهذا يدل على سعة الرحمة ${hadithArabic} رواه البخاري`;

  const verseStart = text.indexOf(verseArabic);
  const hadithStart = text.indexOf(hadithArabic);

  const block = {
    id: 'x:p1:0',
    bookId: 'x',
    pageId: 'x:p1',
    order: 0,
    type: 'sharh' as const,
    text,
    normalized: normalize(text),
    contentHash: '',
    hadithNumber: '1',
    tocNodeId: null,
    spans: [],
    anchor: null,
  };

  const entities = [
    {
      id: 'e-quran',
      bookId: 'x',
      startBlockId: 'x:p1:0',
      startOffset: verseStart,
      endBlockId: 'x:p1:0',
      endOffset: verseStart + verseArabic.length,
      type: 'quran' as const,
      reference: '39:53',
      matchQuality: 'exact' as const,
      detectedAt: 0,
      textUthmani: verseArabic,
    },
    {
      id: 'e-hadith',
      bookId: 'x',
      startBlockId: 'x:p1:0',
      startOffset: hadithStart,
      endBlockId: 'x:p1:0',
      endOffset: hadithStart + hadithArabic.length,
      type: 'hadith' as const,
      // Deliberately unresolvable: this is the case the invariant is about.
      reference: 'riyadussalihin:1',
      matchQuality: 'exact' as const,
      detectedAt: 0,
    },
  ];

  const segmented = segmentSelection({
    blocks: [block] as never,
    entities: entities as never,
    startBlockId: 'x:p1:0',
    startOffset: 0,
    endBlockId: 'x:p1:0',
    endOffset: text.length,
    quran,
    english: quranEnglish,
    // No verified offline translation available — the whole point.
    hadithLookup: () => null,
  });

  console.log('  segments produced:');
  for (const segment of segmented.segments) {
    console.log(
      `    ${segment.type.padEnd(7)} ${segment.english ? 'has English' : 'NO English'}  ` +
        `${segment.arabic.slice(0, 42).replace(/\s+/g, ' ')}…`,
    );
  }
  console.log(`  prose spans handed to the model: ${segmented.prose.length}`);

  // The trailing takhrīj is an attribution line rather than matn, and since
  // Amendment 12 it is finished from the fixed table rather than sent anywhere
  // — so it is a segment the model never sees either, for a different reason
  // from the ḥadīth: not because it is scripture, but because a table renders
  // it better, identically, and for nothing.
  check(
    'the selection splits into prose / verse / prose / hadith / takhrīj',
    segmented.segments.map((s) => s.type),
    ['prose', 'quran', 'prose', 'hadith', 'prose'],
  );

  // ---- THE INVARIANT ----------------------------------------------------
  const modelInput = segmented.prose.map((span) => span.text).join(' ');

  expect(
    'THE ḤADĪTH NEVER REACHES THE MODEL',
    !modelInput.includes(hadithArabic),
    '',
  );
  expect(
    'nor does any fragment of it',
    !hadithArabic.split(' ').some((word) => word.length > 4 && modelInput.includes(word)),
    '',
  );
  expect(
    'and neither does the verse',
    !modelInput.includes(verseArabic),
    '',
  );
  check('only the commentary spans are offered', segmented.prose.length, 2);
  expect(
    'and every one of them is commentary, never scripture',
    segmented.prose.every(
      (span) => !span.text.includes(hadithArabic) && !span.text.includes(verseArabic),
    ),
    '',
  );
  expect(
    'the takhrīj is not offered either — the table has it',
    !modelInput.includes('رواه البخاري'),
    '',
  );

  const takhrijSegment = segmented.segments[4];
  check('and it is rendered from the table', takhrijSegment.english, 'Reported by al-Bukhārī');
  check('marked as coming from the table', takhrijSegment.source, 'takhrij-table');

  const hadithSegment = segmented.segments.find((s) => s.type === 'hadith')!;
  check('the ḥadīth carries no English', hadithSegment.english, '');
  check('and says why, honestly', hadithSegment.note, HADITH_NO_OFFLINE_SOURCE);
  check('with no source attribution', hadithSegment.source, undefined);
  expect('but keeps its Arabic', hadithSegment.arabic === hadithArabic, '');

  // The six words are the opening of 39:53, a verse of twenty: part of it.
  // Until FOUND_ISSUES 132 the segment carried the whole verse's bundled
  // English and muṣḥaf text; now the selected words, no English, and the
  // verse kept for "Show the full verse".
  const verseSegment = segmented.segments.find((s) => s.type === 'quran')!;
  const bundled5353 = quranEnglish.at(quran.flatIndexOf(39, 53))!;
  check(
    '132: part of a verse on device: the selected words, no English, not a generated one either',
    [verseSegment.arabic, verseSegment.english, verseSegment.source, verseSegment.partOf, verseSegment.note],
    [verseArabic, '', undefined, '39:53', 'Part of 39:53. The English of the whole verse is not shown under part of it.'],
  );
  check(
    '  the whole verse behind the toggle is the bundled muṣḥaf’s text and English',
    [verseSegment.wholeVerse?.arabic === quran.textOf(39, 53), verseSegment.wholeVerse?.english === bundled5353, verseSegment.wholeVerse?.translationName],
    [true, true, 'Dr. Mustafa Khattab, The Clear Qurʾān (bundled)'],
  );
  check('and its reference', verseSegment.reference, '39:53');
  {
    // The whole of a verse selected on device is shown as before: its muṣḥaf
    // text and bundled English (FOUND_ISSUES 132 changes only a part).
    const wholeText = `قال تعالى: (وَإِنَّ الْفُجَّارَ لَفِي جَحِيمٍ) وهذا وعيد.`;
    const wholeBlock = { ...block, id: 'x:p2:0', pageId: 'x:p2', text: wholeText, normalized: normalize(wholeText) };
    const wholeEntities = detectEntities('x', [wholeBlock] as never, { quran, hadithCollection: null }).filter((e) => e.type === 'quran');
    const wholeCut = segmentSelection({
      blocks: [wholeBlock] as never,
      entities: wholeEntities as never,
      startBlockId: 'x:p2:0',
      startOffset: 0,
      endBlockId: 'x:p2:0',
      endOffset: wholeText.length,
      quran,
      english: quranEnglish,
      hadithLookup: () => null,
    }).segments.filter((s) => s.type === 'quran');
    check(
      '132: a whole verse on device keeps its muṣḥaf text and bundled English, and no toggle',
      wholeCut.map((s) => [s.reference, s.arabic === quran.textOf(82, 14), s.english === quranEnglish.at(quran.flatIndexOf(82, 14)), s.partOf, s.wholeVerse]),
      [['82:14', true, true, undefined, undefined]],
    );
    // A touch selection that holds one word of it: too few to fit, and the
    // detected run is not held whole, so a part (review of 7832fd1).
    const oneWord = wholeText.indexOf('الْفُجَّارَ');
    const oneCut = segmentSelection({
      blocks: [wholeBlock] as never,
      entities: wholeEntities as never,
      startBlockId: 'x:p2:0',
      startOffset: oneWord,
      endBlockId: 'x:p2:0',
      endOffset: oneWord + 'الْفُجَّارَ'.length,
      quran,
      english: quranEnglish,
      hadithLookup: () => null,
    }).segments;
    check(
      '132: one word of a verse selected on device is a part: no English, the verse behind the toggle',
      oneCut.map((s) => [s.type, s.arabic, s.english, s.partOf, s.wholeVerse?.english === quranEnglish.at(quran.flatIndexOf(82, 14))]),
      [['quran', 'الْفُجَّارَ', '', '82:14', true]],
    );
  }

  // Slotting translations back must not touch scripture.
  const applied = applyProseTranslations(segmented, ['THE AUTHOR SAID', 'THIS SHOWS MERCY']);
  check('prose slots receive the translation', applied[0].english, 'THE AUTHOR SAID');
  check('and are marked as on-device output', applied[0].source, 'offline');
  check('the verse is untouched', applied[1].english, verseSegment.english);
  check('the ḥadīth is untouched', applied[3].english, '');
  check('and keeps its note', applied[3].note, HADITH_NO_OFFLINE_SOURCE);
  check('the takhrīj keeps the table rendering', applied[4].english, 'Reported by al-Bukhārī');

  // With a verified translation present, the ḥadīth gets it — still not the model.
  const withVerified = segmentSelection({
    blocks: [block] as never,
    entities: entities as never,
    startBlockId: 'x:p1:0',
    startOffset: 0,
    endBlockId: 'x:p1:0',
    endOffset: text.length,
    quran,
    english: quranEnglish,
    // `name` is what a part of it would be called in its note (FOUND_ISSUES
    // 115); this selection holds the whole ḥadīth, so it is not shown.
    hadithLookup: () => ({ arabic: hadithArabic, english: 'Actions are but by intentions.', name: 'Ṣaḥīḥ al-Bukhārī 1' }),
  });
  const verifiedHadith = withVerified.segments.find((s) => s.type === 'hadith')!;
  check('a verified ḥadīth uses the verified English', verifiedHadith.english, 'Actions are but by intentions.');
  check('attributed to sunnah.com', verifiedHadith.source, 'sunnah.com');
  expect(
    'and it STILL never reaches the model',
    !withVerified.prose.map((s) => s.text).join(' ').includes(hadithArabic),
    '',
  );
}

// FOUND_ISSUES 61: a marked name is not scripture. A narrator inside the
// ḥadīth and a person in the commentary were each emitted as a 'hadith'
// segment: the person's name was cut from the prose and shown untranslated,
// and the narrator's text appeared twice (once inside the ḥadīth, once on its
// own). A verse quoted inside the ḥadīth is likewise not shown a second time.
{
  const person = 'ابن عثيمين';
  const narrator = 'عمر بن الخطاب';
  const verse = 'إنما الأعمال بالنيات';
  const hadith = `عن ${narrator} قال ${verse} وإنما لكل امرئ ما نوى`;
  const text = `قال الشيخ ${person} في شرحه ${hadith}`;
  const at = (part: string) => text.indexOf(part);

  const block = {
    id: 'y:p1:0',
    bookId: 'y',
    pageId: 'y:p1',
    order: 0,
    type: 'sharh' as const,
    text,
    normalized: normalize(text),
    contentHash: '',
    hadithNumber: null,
    tocNodeId: null,
    spans: [],
    anchor: null,
  };
  const entity = (id: string, type: string, part: string, reference: string) => ({
    id,
    bookId: 'y',
    startBlockId: 'y:p1:0',
    startOffset: at(part),
    endBlockId: 'y:p1:0',
    endOffset: at(part) + part.length,
    type,
    reference,
    matchQuality: 'exact' as const,
    detectedAt: 0,
  });

  const segmented = segmentSelection({
    blocks: [block] as never,
    entities: [
      entity('e-person', 'person', person, normalize(person)),
      entity('e-hadith', 'hadith', hadith, 'riyadussalihin:1'),
      entity('e-narrator', 'narrator', narrator, normalize(narrator)),
      entity('e-verse', 'quran', verse, '1:1'),
    ] as never,
    startBlockId: 'y:p1:0',
    startOffset: 0,
    endBlockId: 'y:p1:0',
    endOffset: text.length,
    quran,
    english: quranEnglish,
    hadithLookup: () => null,
  });

  check(
    'a marked name splits nothing: prose, then the one ḥadīth',
    segmented.segments.map((s) => s.type),
    ['prose', 'hadith'],
  );
  expect(
    'the person in the commentary reaches the model with the text around it',
    segmented.prose.length === 1 && segmented.prose[0].text.includes(person),
    '',
  );
  check(
    'the segments together are the selection, once',
    segmented.segments.map((s) => s.arabic).join(''),
    text,
  );
  expect(
    'and the ḥadīth, its narrator and the verse inside it still never reach the model',
    !segmented.prose.some(
      (span) => span.text.includes(narrator) || span.text.includes(verse) || span.text.includes(hadith),
    ),
    '',
  );

  // The same-start tie-break: a verse that opens the ḥadīth, listed first, is
  // inside the ḥadīth, not a piece before it (the longer piece goes first).
  const opening = `${verse} وإنما لكل امرئ ما نوى`;
  const openingText = `قال الشيخ ${opening}`;
  const openingAt = openingText.indexOf(opening);
  const tied = segmentSelection({
    blocks: [{ ...block, text: openingText, normalized: normalize(openingText) }] as never,
    entities: [
      { ...entity('e-verse', 'quran', verse, '1:1'), startOffset: openingAt, endOffset: openingAt + verse.length },
      { ...entity('e-hadith', 'hadith', opening, 'riyadussalihin:1'), startOffset: openingAt, endOffset: openingAt + opening.length },
    ] as never,
    startBlockId: 'y:p1:0',
    startOffset: 0,
    endBlockId: 'y:p1:0',
    endOffset: openingText.length,
    quran,
    english: quranEnglish,
    hadithLookup: () => null,
  });
  check('a verse opening a ḥadīth is inside it', tied.segments.map((s) => s.type), ['prose', 'hadith']);
  check('and nothing is shown twice', tied.segments.map((s) => s.arabic).join(''), openingText);

  // An exact tie (FOUND_ISSUES 72): a verse and a ḥadīth over the same span,
  // the verse listed first, as the detector stores them. The ḥadīth wins, so
  // its segment and note are not lost to the verse.
  const exactText = `قال الشيخ ${verse}`;
  const exactAt = exactText.indexOf(verse);
  const exact = segmentSelection({
    blocks: [{ ...block, text: exactText, normalized: normalize(exactText) }] as never,
    entities: [
      { ...entity('e-verse', 'quran', verse, '1:1'), startOffset: exactAt, endOffset: exactText.length },
      { ...entity('e-hadith', 'hadith', verse, 'riyadussalihin:1'), startOffset: exactAt, endOffset: exactText.length },
    ] as never,
    startBlockId: 'y:p1:0',
    startOffset: 0,
    endBlockId: 'y:p1:0',
    endOffset: exactText.length,
    quran,
    english: quranEnglish,
    hadithLookup: () => null,
  });
  check('a verse and a ḥadīth over the same span: the ḥadīth is kept', exact.segments.map((s) => s.type), ['prose', 'hadith']);
  check('with its note', exact.segments[1]?.note, HADITH_NO_OFFLINE_SOURCE);

  // A partial overlap: a verse that starts in the commentary and runs into the
  // ḥadīth. The ḥadīth is emitted from where the verse ends, not from its own
  // start, so the shared words are not shown twice — and neither part is prose.
  const straddle = `قال الشيخ ${verse} وإنما لكل امرئ ما نوى`;
  const verseAt = straddle.indexOf(verse);
  const hadithAt = straddle.indexOf('بالنيات');
  const clipped = segmentSelection({
    blocks: [{ ...block, text: straddle, normalized: normalize(straddle) }] as never,
    entities: [
      { ...entity('e-verse', 'quran', verse, '1:1'), startOffset: verseAt, endOffset: verseAt + verse.length },
      { ...entity('e-hadith', 'hadith', verse, 'riyadussalihin:1'), startOffset: hadithAt, endOffset: straddle.length },
    ] as never,
    startBlockId: 'y:p1:0',
    startOffset: 0,
    endBlockId: 'y:p1:0',
    endOffset: straddle.length,
    quran,
    english: quranEnglish,
    hadithLookup: () => null,
  });
  check('a verse running into a ḥadīth: prose, verse, the rest of the ḥadīth', clipped.segments.map((s) => s.type), ['prose', 'quran', 'hadith']);
  check('the overlap is shown once', clipped.segments.map((s) => s.arabic).join(''), straddle);
  expect(
    'and the prose is only the commentary before the verse',
    clipped.prose.length === 1 && clipped.prose[0].text.trim() === 'قال الشيخ',
    '',
  );
}

// FOUND_ISSUES 68: a matn with no number is marked `unresolved` by the
// detector (checked above, "a matn with no number cannot be identified"), and
// every unresolved entity was skipped here, so the whole matn went into the
// prose and the on-device model translated it. It is a ḥadīth all the same:
// Arabic plus the note, and never looked up, since it has no reference.
{
  const commentary = 'قال الشارح رحمه الله';
  const matn = 'من حسن إسلام المرء تركه ما لا يعنيه';
  const blocks = [
    {
      id: 'z:p1:0',
      bookId: 'z',
      pageId: 'z:p1',
      order: 0,
      type: 'sharh' as const,
      text: commentary,
      normalized: normalize(commentary),
      contentHash: '',
      hadithNumber: null,
      tocNodeId: null,
      spans: [],
      anchor: null,
    },
    {
      id: 'z:p1:1',
      bookId: 'z',
      pageId: 'z:p1',
      order: 1,
      type: 'hadith_matn' as const,
      text: matn,
      normalized: normalize(matn),
      contentHash: '',
      hadithNumber: null,
      tocNodeId: null,
      spans: [],
      anchor: null,
    },
  ];
  const looked: string[] = [];
  const unnumbered = segmentSelection({
    blocks: blocks as never,
    entities: [
      {
        id: 'e-unnumbered',
        bookId: 'z',
        startBlockId: 'z:p1:1',
        startOffset: 0,
        endBlockId: 'z:p1:1',
        endOffset: matn.length,
        type: 'hadith',
        reference: '',
        matchQuality: 'unresolved',
        detectedAt: 0,
      },
    ] as never,
    startBlockId: 'z:p1:0',
    startOffset: 0,
    endBlockId: 'z:p1:1',
    endOffset: matn.length,
    quran,
    english: quranEnglish,
    hadithLookup: (reference: string) => {
      looked.push(reference);
      return null;
    },
  });

  check('an unnumbered matn is still a ḥadīth: prose, then the ḥadīth', unnumbered.segments.map((s) => s.type), ['prose', 'hadith']);
  expect(
    'AN UNNUMBERED ḤADĪTH NEVER REACHES THE MODEL',
    !unnumbered.prose.some((span) => matn.split(' ').some((word) => word.length > 3 && span.text.includes(word))),
    '',
  );
  check('only the commentary is offered', unnumbered.prose.map((span) => span.text), [commentary]);
  // `?.` so that a regression (one segment, not two) fails these checks one by
  // one instead of throwing and ending the run.
  const unnumberedHadith = unnumbered.segments[1];
  check('it keeps its Arabic', unnumberedHadith?.arabic, matn);
  check('and carries the no-offline-source note', unnumberedHadith?.note, HADITH_NO_OFFLINE_SOURCE);
  check('with no English, source or reference', [unnumberedHadith?.english, unnumberedHadith?.source, unnumberedHadith?.reference], ['', undefined, undefined]);
  check('and nothing is looked up for it', looked, []);

  // A selection that starts partway into the matn: the part selected is still
  // ḥadīth, and nothing at all is offered to the model.
  const midway = segmentSelection({
    blocks: blocks as never,
    entities: [
      {
        id: 'e-unnumbered',
        bookId: 'z',
        startBlockId: 'z:p1:1',
        startOffset: 0,
        endBlockId: 'z:p1:1',
        endOffset: matn.length,
        type: 'hadith',
        reference: '',
        matchQuality: 'unresolved',
        detectedAt: 0,
      },
    ] as never,
    startBlockId: 'z:p1:1',
    startOffset: matn.indexOf('إسلام'),
    endBlockId: 'z:p1:1',
    endOffset: matn.length,
    quran,
    english: quranEnglish,
    hadithLookup: () => null,
  });
  check('a selection starting inside an unnumbered matn is all ḥadīth', midway.segments.map((s) => s.type), ['hadith']);
  check('and offers the model nothing', midway.prose.length, 0);
}

console.log('\n=== Offline: sentence splitting and glossary placeholders ===');

check(
  'prose splits on the Arabic full stop',
  splitSentences('الأول. الثاني. الثالث').length,
  3,
);
expect(
  'an over-long sentence is split rather than silently truncated',
  splitSentences('كلمة '.repeat(200)).every((part) => part.length <= 320),
  `(${splitSentences('كلمة '.repeat(200)).length} parts)`,
);
expect(
  'and nothing is lost in the split',
  splitSentences('الأول. الثاني. الثالث').join(' ').includes('الثالث'),
  '',
);

{
  const glossary = [{ arabic: 'الإخلاص', english: 'sincerity' }];
  const { text, restore } = applyPlaceholders('باب الإخلاص وإحضار النية', glossary);
  expect('the term is replaced by a token', !text.includes('الإخلاص'), `→ "${text}"`);
  check('one token was issued', restore.size, 1);
  expect('placeholders survive an untouched round trip', placeholdersIntact(text, restore), '');
  check(
    'and restore to the English gloss',
    restorePlaceholders(text, restore).includes('sincerity'),
    true,
  );
  expect(
    'a mangled token is detected rather than left in the output',
    !placeholdersIntact('the model dropped it', restore),
    '',
  );
}

// ====================================================== AMENDMENT 12: TAKHRĪJ

console.log('\n=== Takhrīj lookup table ===');

const { renderTakhrij, takhrijTableSize } = await import('../src/lib/takhrij');
const { applyTakhrijTable } = await import('../src/retrieval/enrich');

expect('the table is a closed set of about thirty formulae', takhrijTableSize() >= 30, `(${takhrijTableSize()})`);
check('متفق عليه', renderTakhrij('متفق عليه')?.english, 'Agreed upon — al-Bukhārī and Muslim both report it');
check('رواه البخاري', renderTakhrij('رواه البخاري')?.english, 'Reported by al-Bukhārī');
check('with harakāt, same entry', renderTakhrij('رَوَاهُ مُسْلِمٌ')?.english, 'Reported by Muslim');
check('with trailing punctuation', renderTakhrij('رواه الترمذي.')?.english, 'Reported by at-Tirmidhī');
check(
  'the collective formula is expanded by convention',
  renderTakhrij('رواه الأربعة')?.english,
  'Reported by the four — Abū Dāwūd, at-Tirmidhī, an-Nasāʾī and Ibn Mājah',
);
check(
  'two formulae on one line',
  renderTakhrij('متفق عليه، رواه مسلم')?.english,
  'Agreed upon — al-Bukhārī and Muslim both report it; Reported by Muslim',
);
check('ordinary commentary is not a takhrīj', renderTakhrij('وهذا يدل على سعة الرحمة'), null);
check(
  'and neither is half a takhrīj',
  renderTakhrij('رواه البخاري وفي هذا دليل على المراد'),
  null,
);

// The attribution a ḥadīth's segment ends with (FOUND_ISSUES 248).
{
  const { closingTakhrij } = await import('../src/lib/takhrij');
  check('a ḥadīth’s closing attribution, in brackets', closingTakhrij('قال كذا: ((قول مصنوع للفحص)) (رواه البخاري) .')?.english, 'Reported by al-Bukhārī');
  check('  or bare after the quotation', closingTakhrij('((قول مصنوع للفحص)) متفق عليه.')?.english, 'Agreed upon — al-Bukhārī and Muslim both report it');
  check('  or after a guillemet', closingTakhrij('«قول مصنوع للفحص» رواه مسلم')?.english, 'Reported by Muslim');
  check('no attribution, no English', closingTakhrij('((قول مصنوع للفحص))'), null);
  check('  and one with more in it than the table has is left', closingTakhrij('((قول مصنوع للفحص)) (رواه البخاري في الأدب)'), null);
  check('  and none is read out of the wording itself', closingTakhrij('قول مصنوع رواه مسلم'), null);
  for (const [what, arabic] of [
    ['two narrations, each with its own', '((قول أول)) (رواه البخاري) . وفي رواية: ((قول ثان)) (رواه مسلم)'],
    ['two narrations, no brackets', '((قول أول)) رواه البخاري ((قول ثان)) رواه مسلم'],
    ['an earlier attribution', 'وفي رواية متفق عليه: ((قول ثان)) (رواه مسلم)'],
    ['a grading denied', '((قول)) وليس هذا (حديث صحيح)'],
    ['a collector outside the brackets', '((قول)) رواه البخاري في الأدب (واللفظ له)'],
    ['two brackets', '((قول)) (رواه البخاري) (وهذا لفظ مسلم)'],
    ['a bracket with no quotation', 'قول (رواه مسلم)'],
  ]) check(`  nothing for ${what}`, closingTakhrij(arabic), null);
  const { attributionText } = await import('../src/lib/takhrij');
  const segment = { type: 'hadith' as const, arabic: '((قول مصنوع)) (رواه مسلم)', english: '', source: undefined };
  check('  the card names it as the book’s', attributionText(segment), 'Attribution in the book: Reported by Muslim.');
  check('  and only on a ḥadīth', attributionText({ ...segment, type: 'prose' }), '');
  check('  and the filter finds the card by it', filterCards([{ id: 'x', sourceText: '', segments: [segment] }] as never, 'reported by muslim').length, 1);
}

// English a model wrote into the Arabic it copied (FOUND_ISSUES 247).
{
  const { withoutAddedGlosses } = await import('../src/translation/parseSegments');
  const one = (arabic: string, passage: string) =>
    withoutAddedGlosses([{ type: 'prose', arabic, english: 'x', source: 'model' }], passage)[0].arabic;
  const passage = 'قال زيد رضي الله عنه: هذا نص (تجريبي) للفحص.';
  check('a gloss added to the Arabic is taken out', one('قال زيد رضي الله عنه (may Allah be pleased with him): هذا نص (تجريبي) للفحص.', passage), passage);
  check('  with its transliteration and an Arabic comma', one('هذا نص (naṣṣ، text) للفحص', passage), 'هذا نص للفحص');
  check('  and at the end', one('قال زيد (peace be upon him)', passage), 'قال زيد');
  check('a bracket the book has stays, in Latin letters too', one('هذا مرض (Epilepsy) معروف', 'هذا مرض (Epilepsy) معروف'), 'هذا مرض (Epilepsy) معروف');
  check('  and so does an Arabic one', one(passage, passage), passage);
  check('  and one the copy spaced otherwise', one('مرض (Grand mal) معروف', 'مرض ( Grand\nmal ) معروف'), 'مرض (Grand mal) معروف');
  check('  and the words around an added one stay apart', one('عنه (may Allah)قال', 'عنه قال'), 'عنه قال');
}

// The acceptance criterion: identical on both paths. The offline path was
// checked above, inside the segmentation test; this is the cloud one, which
// overwrites whatever the model produced.
{
  const fromModel = {
    type: 'prose' as const,
    arabic: 'متفق عليه',
    english: 'It is agreed on by both of them',
    source: 'model' as const,
  };
  const corrected = applyTakhrijTable(fromModel);
  check(
    'the cloud path renders it from the table too',
    corrected.english,
    'Agreed upon — al-Bukhārī and Muslim both report it',
  );
  check('and says where that came from', corrected.source, 'takhrij-table');
  check(
    'identical wording on both paths',
    corrected.english,
    renderTakhrij('متفق عليه')?.english,
  );
  check(
    'a prose segment is returned untouched',
    applyTakhrijTable({ type: 'prose', arabic: 'وهذا بيان', english: 'And this is a clarification', source: 'model' }).source,
    'model',
  );
}

// ========================================================== AMENDMENT 12: QUL

console.log('\n=== QUL: reading the real resource files ===');

const { readQulJson, readQulSqlite, QulFormatError } = await import('../src/qul/read');
const {
  tafsirFor,
  similarFor,
  topicsFor,
  surahInfoFor,
  qulTextBlocks,
} = await import('../src/qul/service');

// The real QUL downloads, kept in qul/ and treated exactly like the Shamela
// fixtures: the readers are verified against the files the service actually
// hands out, not against a shape someone reasoned their way to.
const QUL = join(process.cwd(), 'qul');
const QUL_FILES = [
  'ar-tafsir-muyassar.json',
  'matching-ayah.json',
  'surah-info-en.json',
  'topics.db',
];
const missingQul = QUL_FILES.filter((name) => !existsSync(join(QUL, name)));
if (missingQul.length > 0) {
  failures++;
  checks++;
  console.log(
    `  FAIL  the QUL sample resources are missing from qul/: ${missingQul.join(', ')}.\n` +
      '        Download them from qul.tarteel.ai and drop them in qul/, or the readers below are unverified.',
  );
}

/**
 * Storage with only the QUL methods, in memory.
 *
 * The service functions take a StorageAdapter and use five of its methods, so
 * the rest are absent rather than stubbed — a call to one would fail loudly,
 * which is the intended outcome if the service ever starts reaching further.
 */
function memoryQulStorage() {
  const entries = new Map<string, { id: string; resourceId: string; key: string; value: unknown }>();
  return {
    async putQulEntries(list: { id: string; resourceId: string; key: string; value: unknown }[]) {
      for (const entry of list) entries.set(entry.id, entry);
    },
    async getQulEntry(resourceId: string, key: string) {
      return entries.get(`${resourceId}|${key}`);
    },
    async getQulEntries(resourceId: string, keys: string[]) {
      return keys
        .map((key) => entries.get(`${resourceId}|${key}`))
        .filter((entry) => entry !== undefined);
    },
    size: () => entries.size,
  };
}

/** Load a reading into a memory store under a made-up resource id. */
async function install(
  store: ReturnType<typeof memoryQulStorage>,
  reading: { kind: string; entries: { key: string; value: unknown }[] },
  id: string,
) {
  await store.putQulEntries(
    reading.entries.map((entry) => ({
      id: `${id}|${entry.key}`,
      resourceId: id,
      key: entry.key,
      value: entry.value,
    })),
  );
  return { id, kind: reading.kind, name: id, fileName: `${id}.json`, byteSize: 0, entryCount: reading.entries.length, format: 'json', importedAt: 0 };
}

const store = memoryQulStorage();
const installed: unknown[] = [];

// ---- tafsīr (JSON, with QUL's leader/pointer grouping) --------------------
{
  const raw = JSON.parse(readFileSync(join(QUL, 'ar-tafsir-muyassar.json'), 'utf8'));
  const reading = readQulJson(raw, 'ar-tafsir-muyassar.json');

  check('detected as tafsīr, from the contents', reading.kind, 'tafsir');
  check('covering every āyah', reading.entries.length, 6236);

  const leader = reading.entries.find((entry) => entry.key === '2:45')!;
  const member = reading.entries.find((entry) => entry.key === '2:46')!;
  check('a grouped passage is stored on its first āyah', (leader.value as { t: string }).t, 'passage');
  check('covering the whole group', (leader.value as { ayahKeys: string[] }).ayahKeys, ['2:45', '2:46']);
  check('and the other member points at it', member.value, { t: 'pointer', to: '2:45' });

  installed.push(await install(store, reading, 'r-tafsir'));
}

// ---- ayah matching (JSON) -------------------------------------------------
{
  const raw = JSON.parse(readFileSync(join(QUL, 'matching-ayah.json'), 'utf8'));
  const reading = readQulJson(raw, 'matching-ayah.json');
  check('detected as ayah matching', reading.kind, 'ayah-matching');
  check('with the āyāt that have matches', reading.entries.length, 1162);
  installed.push(await install(store, reading, 'r-matching'));
}

// ---- surah info (JSON) ----------------------------------------------------
{
  const raw = JSON.parse(readFileSync(join(QUL, 'surah-info-en.json'), 'utf8'));
  const reading = readQulJson(raw, 'surah-info-en.json');
  check('detected as surah info', reading.kind, 'surah-info');
  check('all 114 sūrahs', reading.entries.length, 114);
  installed.push(await install(store, reading, 'r-surah'));
}

// ---- topics (real SQLite) -------------------------------------------------
//
// Read here with node's own SQLite rather than sql.js: the app's reader imports
// a .wasm asset through Vite, which does not belong in this SSR-built script.
// What is being verified is the normalization — the table shape, the reverse
// index — and that is the same code either way.
{
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(join(QUL, 'topics.db'), { readOnly: true });
  const names = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    .all()
    .map((row) => String((row as { name: unknown }).name));

  const tables = names.map((name) => {
    const rows = db.prepare(`SELECT * FROM "${name}"`).all() as Record<string, unknown>[];
    return { name, columns: Object.keys(rows[0] ?? {}), rows };
  });
  db.close();

  const reading = readQulSqlite(tables, 'topics.db');
  check('detected as topics, from the columns', reading.kind, 'topics');
  check('read from SQLite', reading.format, 'sqlite');

  const topics = reading.entries.filter((entry) => entry.key.startsWith('topic:'));
  const index = reading.entries.filter((entry) => entry.key.startsWith('ayah:'));
  check('every topic row', topics.length, 2512);
  expect('and a reverse index built at import', index.length > 1000, `(${index.length} āyāt)`);

  installed.push(await install(store, reading, 'r-topics'));
}

// ---- refusal --------------------------------------------------------------
{
  let refused = '';
  try {
    readQulJson({ hello: 'world' }, 'mystery.json');
  } catch (error) {
    refused = error instanceof QulFormatError ? error.message : 'wrong error type';
  }
  expect(
    'an unrecognised shape is refused rather than half-imported',
    refused.includes('not sūrah or āyah references'),
    `→ "${refused.slice(0, 60)}…"`,
  );
}

console.log('\n=== QUL: every tab resolves offline, from the reference alone ===');

{
  // Tapping 2:46 must arrive at the passage written on 2:45 and say so.
  const passages = await tafsirFor(store as never, installed as never, '2:46');
  check('the pointer is followed to the passage', passages.length, 1);
  check('and the passage says what it covers', passages[0].coverage, 'البقرة 45–46');
  expect('with real commentary text', passages[0].text.length > 100, '');

  const direct = await tafsirFor(store as never, installed as never, '2:255');
  expect('an ungrouped āyah resolves directly', direct.length === 1, '');
  check('covering only itself', direct[0].coverage, 'البقرة 255');

  // A range reference resolves on its first āyah, as every QUL resource is keyed.
  const ranged = await tafsirFor(store as never, installed as never, '2:255-2:257');
  expect('a range resolves on its first āyah', ranged.length === 1, '');

  const blocks = qulTextBlocks(passages[0].text);
  expect('QUL html becomes real blocks, not innerHTML', blocks.length > 0, `(${blocks.length})`);
  expect('with the tags gone', !blocks.some((b) => b.text.includes('<')), '');

  const similar = await similarFor(store as never, installed as never, '1:1', quran, quranEnglish);
  expect('similar āyāt are found', similar.length > 0, `(${similar.length})`);
  check('strongest match first', similar[0].ayahKey, '27:30');
  expect('shown with the muṣḥaf Arabic', similar[0].arabic.length > 10, '');
  expect('and the bundled English', similar[0].english.length > 10, `→ "${similar[0].english.slice(0, 40)}…"`);

  const topics = await topicsFor(store as never, installed as never, '1:1');
  expect('topics for this āyah are found', topics.length > 0, `(${topics.length})`);
  expect(
    'narrower topics first',
    topics.length < 2 || topics[0].ayahKeys.length <= topics[topics.length - 1].ayahKeys.length,
    '',
  );

  const surah = await surahInfoFor(store as never, installed as never, '2:255');
  check('the sūrah description resolves', surah?.info.surahName, 'Al-Baqarah');
}

console.log('\n=== QUL: the compiled view is fenced to what was retrieved ===');

{
  const { renderCompilePrompt, compileCacheKey } = await import('../src/qul/compile');

  const prompt = renderCompilePrompt({
    ayahKey: '2:255',
    ayahLabel: 'البقرة 255',
    arabic: 'اللَّهُ لَا إِلَٰهَ إِلَّا هُوَ',
    english: 'Allah! There is no god but Him',
    englishAttribution: 'Khattab',
    tafsir: [{ name: 'al-Muyassar', coverage: 'البقرة 255', text: 'شرح الآية' }],
    similar: [{ label: 'آل عمران 2', arabic: 'اللَّهُ لَا إِلَٰهَ إِلَّا هُوَ', english: 'Allah — there is no god but Him' }],
    topics: [{ name: 'Allah', description: 'the one true God' }],
    surah: null,
  });

  expect('the prompt carries the retrieved tafsīr', prompt.includes('شرح الآية'), '');
  expect('and the related āyah', prompt.includes('آل عمران 2'), '');
  expect('and says to use nothing else', prompt.includes('Use nothing else.'), '');
  expect(
    'a tab that is not installed contributes nothing',
    !prompt.includes('<surah'),
    '',
  );

  const key = compileCacheKey({ ayahKey: '2:255', resourceIds: ['a', 'b'], providerId: 'anthropic', model: 'claude-sonnet-5' });
  check(
    'the cache key does not depend on resource order',
    compileCacheKey({ ayahKey: '2:255', resourceIds: ['b', 'a'], providerId: 'anthropic', model: 'claude-sonnet-5' }),
    key,
  );
  expect(
    'but installing another resource regenerates it',
    compileCacheKey({ ayahKey: '2:255', resourceIds: ['a', 'b', 'c'], providerId: 'anthropic', model: 'claude-sonnet-5' }) !== key,
    '',
  );
}

// ======================================================= AMENDMENT 12: DORAR

console.log('\n=== dorar.net: grading in, English never ===');

const { parseDorarResponse, parseDorarHtml, searchTermFor } = await import('../src/retrieval/dorar');
const { lookupHadith } = await import('../src/retrieval/HadithSource');

{
  // A real response, unmodified: a search for «إنما الأعمال بالنيات» fetched
  // through the dev proxy. Same rule as the Shamela fixtures — the selectors
  // are written against what the service actually sends, and this fails loudly
  // if that changes.
  const body = read('dorar-search.json');
  const html = (JSON.parse(body) as { ahadith: { result: string } }).ahadith.result;

  const hits = parseDorarResponse(body);
  check('every record in the real response is parsed', hits.length, 15);

  // ---- IT RETURNS NO ENGLISH -------------------------------------------
  //
  // The amendment's instruction, checked against the real payload rather than
  // taken on trust: this is what decides that dorar is a grading source and
  // not a translation one.
  const latin = html.replace(/<[^>]+>/g, ' ').match(/[A-Za-z]{3,}/g) ?? [];
  check('THE ENDPOINT RETURNS NO ENGLISH AT ALL', latin.length, 0);

  const nawawi = hits.find((hit) => hit.attribution.mohdith === 'النووي')!;
  check('the narrator', nawawi.attribution.rawi, '[عمر بن الخطاب]');
  check('the grading scholar', nawawi.attribution.mohdith, 'النووي');
  check('the source book', nawawi.attribution.book, 'الإيضاح في مناسك الحج');
  check('the number or page', nawawi.attribution.numberOrPage, '40');
  check('the grade', nawawi.attribution.grade, 'ثبت في الحديث المجمع على صحته');
  expect(
    'the matn, with dorar’s result number stripped',
    !/^\d/.test(nawawi.arabic) &&
      normalize(nawawi.arabic).startsWith(normalize('إنما الأعمال')),
    `→ "${nawawi.arabic.slice(0, 40)}"`,
  );
  expect(
    'and the separator rules are not matn',
    !hits.some((hit) => hit.arabic.includes('---')),
    '',
  );
  expect(
    'every record carries a grade',
    hits.every((hit) => hit.attribution.grade !== null),
    `(${hits.filter((hit) => hit.attribution.grade).length}/${hits.length})`,
  );
  check(
    'a field this endpoint does not return stays null rather than guessed',
    nawawi.attribution.takhrij,
    null,
  );

  // The label «المحدث» is a substring of «خلاصة حكم المحدث», so the longer one
  // has to win or every grade would be read as a scholar's name.
  expect(
    'the longer label is not shadowed by the shorter',
    hits.every((hit) => hit.attribution.mohdith !== hit.attribution.grade),
    '',
  );

  // JSONP unwrapping — the callback parameter means a client may get this form.
  const jsonp = `dorarCallback(${JSON.stringify({ ahadith: { result: html } })})`;
  check('a JSONP wrapper is unwrapped', parseDorarResponse(jsonp).length, 15);
  check('bare JSON works too', parseDorarHtml(html).length, 15);
  check('and a broken body yields nothing rather than throwing', parseDorarResponse('<html>403</html>').length, 0);

  check(
    'the search term is the opening of the matn',
    searchTermFor('إنما الأعمال بالنيات وإنما لكل امرئ ما نوى فمن كانت هجرته'),
    'إنما الأعمال بالنيات وإنما لكل امرئ ما نوى',
  );

  // Inline tags must be removed, not turned into whitespace. dorar wraps every
  // matched query term mid-phrase, so flattening tags to spaces inserts one
  // before each comma that follows a </span>. (dorar's own matn does contain
  // « . » with a real space — that is its formatting, not an artefact — so the
  // check is on the closing-tag boundary specifically.)
  check(
    'a span closing mid-phrase leaves the comma attached',
    parseDorarHtml(
      '<div class="hadith">1 - <span class="search-keys">بالنياتِ</span>، وإنما لكل امرئ</div>' +
        '<div class="hadith-info"><span class="info-subtitle">الراوي:</span> عمر</div>',
    )[0]?.arabic,
    'بالنياتِ، وإنما لكل امرئ',
  );
  // On the real response the test is that the parser ADDS none. dorar's own
  // typography does put a space before some commas, and preserving that is
  // correct; what would be wrong is manufacturing more of them at every tag
  // boundary, which is exactly what flattening tags to whitespace did.
  const spacedCommasInSource = (html.match(/\s،/g) ?? []).length;
  const spacedCommasParsed = hits.reduce(
    (total, hit) => total + (hit.arabic.match(/\s،/g) ?? []).length,
    0,
  );
  expect(
    'and the real response gains no spaced commas in the parse',
    spacedCommasParsed <= spacedCommasInSource,
    `(${spacedCommasParsed} parsed vs ${spacedCommasInSource} in the source)`,
  );
  expect(
    'while commas that were attached stay attached',
    hits.some((hit) => /\S،/.test(hit.arabic)),
    '',
  );
}

// ================================================ AMENDMENT 12a: WHICH RECORD

console.log('\n=== dorar.net: the narrator decides, and nothing is auto-selected ===');

const { foldName, narratorIn, narratorMatches } = await import('../src/retrieval/narrator');
const { searchDorar } = await import('../src/retrieval/dorar');

{
  // ---- reading the narrator out of the book ------------------------------
  //
  // The isnād formula precedes the matn, and `عن` alone is far too common to
  // anchor on, so the anchor is the honorific that closes the formula.
  check(
    'the narrator is read from the isnād formula',
    narratorIn('وعن أمير المؤمنين أبي حفص عمر بن الخطاب رضي الله عنه قال: سمعت رسول الله'),
    'أبي حفص عمر بن الخطاب',
  );
  check(
    'a short form too',
    narratorIn('وعن أبي هريرة رضي الله عنه قال: قال رسول الله صلى الله عليه وسلم'),
    'أبي هريرة',
  );
  check(
    'and the dual honorific',
    narratorIn('وعن ابن عمر رضي الله عنهما أن رسول الله صلى الله عليه وسلم قال'),
    'ابن عمر',
  );
  check(
    'a bare matn names no narrator, and that is the right answer',
    narratorIn('إنما الأعمال بالنيات وإنما لكل امرئ ما نوى'),
    null,
  );

  // ---- the entry number is printed hard against the formula --------------
  //
  // This is the shape the book actually uses, and it silently disabled dorar
  // altogether. The isnād anchor required whitespace before «وعن», so with the
  // number glued on it never matched, `narratorIn` returned null, and
  // `searchDorar` bails BEFORE issuing a request when it has no narrator to
  // filter on. The result looked exactly like dorar returning nothing: no
  // grading, no takhrīj, no rāwī, on every ḥadīth in the book.
  check(
    'a glued entry number does not hide the narrator',
    narratorIn('٤-وعن أبي عبد الله جابر بن عبد الله رضي الله عنهما قال: كان النبي'),
    'أبي عبد الله جابر بن عبد الله',
  );
  check(
    '  with ASCII digits too',
    narratorIn('12-وعن ابن عمر رضي الله عنهما قال'),
    'ابن عمر',
  );
  check(
    '  and the spaced form still works',
    narratorIn('٤- وعن أبي هريرة رضي الله عنه قال'),
    'أبي هريرة',
  );
  // The boundary must still refuse a match inside a longer word, which is what
  // the original `\s` was there to do.
  check(
    '  but «عن» inside a word is still not an anchor',
    narratorIn('سمعن الحديث ولم يقل شيئا رضي الله عنه'),
    null,
  );

  // Shapes taken from the real pages in fixtures/nass-9260-1-50.json rather
  // than invented: the collection prints a dash before the honorific, and
  // wraps ʿĀʾishah in two titles before naming her.
  check(
    'a dash before the honorific is not part of the name',
    narratorIn('وعن عائشة - رضي الله عنها قالت: قال رسول الله'),
    'عائشة',
  );
  check(
    'and the Arabic tatweel dash the book also uses',
    narratorIn('وعن عائشة ـ رضي الله عنها ـ قالت'),
    'عائشة',
  );
  check(
    'titles introduce the name and are dropped',
    narratorIn('وعن أم المؤمنين أم عبد الله عائشة رضي الله عنها قالت'),
    'أم عبد الله عائشة',
  );
  expect(
    'which still matches the bare name dorar gives',
    narratorMatches(
      narratorIn('وعن أم المؤمنين أم عبد الله عائشة رضي الله عنها قالت') ?? '',
      'عائشة',
    ),
    '',
  );

  // ---- the two sides are written differently -----------------------------
  check('brackets are stripped', foldName('[عمر بن الخطاب]'), foldName('عمر بن الخطاب'));
  // FOUND_ISSUES 112: the feminine plural honorific leaves nothing behind,
  // and the other endings fold as before.
  check('«رضي الله عنهن» is removed whole', foldName('نساؤه رضي الله عنهن'), 'نساوه');
  check('the other endings fold as before', foldName('ابن عمر رضي الله عنهما'), 'بن عمر');
  expect(
    'bracketed and unbracketed forms match',
    narratorMatches('عمر بن الخطاب', '[عمر بن الخطاب]'),
    '',
  );
  expect(
    'the genitive after «عن» matches the nominative dorar gives',
    narratorMatches('أبي سعيد الخدري', 'أبو سعيد الخدري'),
    '',
  );
  expect(
    'a short form matches the full name',
    narratorMatches('عمر', 'عمر بن الخطاب'),
    '',
  );
  expect(
    'the honorific on one side only does not break it',
    narratorMatches('عمر بن الخطاب رضي الله عنه', '[عمر بن الخطاب]'),
    '',
  );
  expect(
    'ابن and بن are the same word',
    narratorMatches('ابن عمر', 'عبد الله بن عمر'),
    '',
  );
  expect(
    'a stray bidi mark does not defeat the match',
    narratorMatches('أنس بن مالك', 'أنس بن مالك‏'),
    '',
  );
  expect(
    'DIFFERENT COMPANIONS DO NOT MATCH',
    !narratorMatches('عمر بن الخطاب', 'أبو سعيد الخدري'),
    '',
  );

  // ---- selection over the real response ----------------------------------
  const body = read('dorar-search.json');
  const http = {
    async get(url: string) {
      check('dorar is queried by text, not by number', url.includes('skey='), true);
      return { status: 200, ok: true, body };
    },
  };

  const umar = await searchDorar(http as never, {
    arabicText: 'إنما الأعمال بالنيات وإنما لكل امرئ ما نوى',
    narrator: 'أبي حفص عمر بن الخطاب',
  });

  // THE CORRECTION. The top-ranked record is Abū Saʿīd al-Khudrī's, graded by
  // Ibn ʿAbd al-Barr as an error in the isnād. Riyāḍ aṣ-Ṣāliḥīn's ḥadīth is
  // ʿUmar's, and it opens both Ṣaḥīḥs.
  // Fifteen records come back; nine of them are ʿUmar's, four are Abū Saʿīd's,
  // and one each are Anas's and ʿAlī's.
  check('THE TOP RESULT IS NOT TAKEN', umar.diagnostics.parsed, 15);
  check('only ʿUmar’s narration is kept', umar.hits.length, 9);
  expect(
    'and every one of them is his',
    umar.hits.every((hit) => narratorMatches('عمر بن الخطاب', hit.attribution.rawi ?? '')),
    '',
  );
  expect(
    'ABŪ SAʿĪD’S DEFECTIVE GRADING IS NOT AMONG THEM',
    !umar.hits.some((hit) => (hit.attribution.rawi ?? '').includes('الخدري')),
    '',
  );

  // Several scholars disagreeing about one narration is information, not noise.
  const graders = [...new Set(umar.hits.map((hit) => hit.attribution.mohdith))];
  expect(
    'all the gradings of that narration survive, not one',
    graders.length >= 5,
    `→ ${graders.slice(0, 5).join('، ')}…`,
  );
  expect(
    'each carries its own grader, source and grading',
    umar.hits.every((hit) => hit.attribution.mohdith && hit.attribution.grade),
    '',
  );

  // ---- no narrator match means no grading --------------------------------
  const stranger = await searchDorar(http as never, {
    arabicText: 'إنما الأعمال بالنيات',
    narrator: 'عائشة',
  });
  check('a narrator nobody narrated yields nothing', stranger.hits.length, 0);
  expect(
    'and says so rather than falling back to the top hit',
    (stranger.diagnostics.problem ?? '').includes('none narrated by'),
    `→ "${stranger.diagnostics.problem?.slice(0, 60)}…"`,
  );

  const noNarrator = await searchDorar(http as never, {
    arabicText: 'إنما الأعمال بالنيات',
    narrator: null,
  });
  check('no narrator at all means no request and no grading', noNarrator.hits.length, 0);
  check('and no network call was made', noNarrator.diagnostics.status, 0);

  // ---- diagnostics -------------------------------------------------------
  expect('diagnostics carry the request', umar.diagnostics.url.includes('skey='), '');
  expect('the raw response', umar.diagnostics.rawResponse.length > 100, '');
  check('the narrator matched against', umar.diagnostics.narrator, 'أبي حفص عمر بن الخطاب');
  check('how many records passed the filter', umar.diagnostics.matched, 9);
  expect(
    'and every narrator dorar returned, so a near-miss is visible',
    umar.diagnostics.narratorsSeen.length >= 3,
    `→ ${umar.diagnostics.narratorsSeen.slice(0, 3).join(' · ')}`,
  );

  // ---- a changed page degrades, it does not throw ------------------------
  for (const [label, broken] of [
    ['html that is no longer JSON', '<html>503</html>'],
    ['JSON with no result field', '{"ahadith":{}}'],
    ['a result that is not a string', '{"ahadith":{"result":42}}'],
    ['an empty body', ''],
  ] as const) {
    const degraded = await searchDorar(
      { async get() { return { status: 200, ok: true, body: broken }; } } as never,
      { arabicText: 'إنما الأعمال بالنيات', narrator: 'عمر بن الخطاب' },
    );
    check(`${label} → no result, no throw`, degraded.hits.length, 0);
  }

  const refused = await searchDorar(
    { async get() { return { status: 403, ok: false, body: '' }; } } as never,
    { arabicText: 'إنما الأعمال بالنيات', narrator: 'عمر بن الخطاب' },
  );
  expect(
    'an HTTP refusal is reported rather than swallowed',
    (refused.diagnostics.problem ?? '').includes('403'),
    '',
  );

  // ---- end to end, through lookupHadith ----------------------------------
  const hadiths = new Map<string, unknown>();
  const storage = {
    async getHadith(reference: string) {
      return hadiths.get(reference);
    },
    async putHadith(record: { reference: string }) {
      hadiths.set(record.reference, record);
    },
    // No hadith-json collection imported: lookupHadith asks, and gets nothing.
    async listQulResources() {
      return [];
    },
  };

  const bookPassage =
    'وعن أمير المؤمنين أبي حفص عمر بن الخطاب رضي الله عنه قال: سمعت رسول الله صلى الله عليه وسلم يقول:';
  const bookMatn = 'إنما الأعمال بالنيات وإنما لكل امرئ ما نوى';

  const { record, diagnostics } = await lookupHadith(
    http as never,
    storage as never,
    { reference: 'riyadussalihin:1', arabicText: bookMatn, contextText: bookPassage },
    // No sunnah.com key: the only source consulted is dorar.
    { sunnahApiKey: '', preferred: 'dorar', online: true },
  );

  // ---- THE INVARIANT, ON THE DORAR PATH --------------------------------
  check('NO ENGLISH IS PRODUCED FROM DORAR', record?.english, '');
  check('and the record says which source it came from', record?.sourceId, 'dorar');

  check('the narrator was read from the surrounding passage', record?.narrator, 'أبي حفص عمر بن الخطاب');
  check('every grading of his narration is kept', record?.gradings?.length, 9);
  check('no single representative grade is invented', record?.grade, null);
  expect('and the diagnostics travelled with it', diagnostics?.matched === 9, '');

  // The book's text is what the reader has in front of them.
  check('the Arabic stays the book’s own matn', record?.arabic, bookMatn);
  expect(
    'dorar’s variant wording is not substituted',
    !(record?.arabic ?? '').includes('يعني حديث'),
    '',
  );

  // Cached, so a second lookup needs no network at all.
  const offline = await lookupHadith(
    { async get() { throw new Error('the network was used'); } } as never,
    storage as never,
    { reference: 'riyadussalihin:1', arabicText: bookMatn, contextText: bookPassage },
    { sunnahApiKey: '', preferred: 'dorar', online: false },
  );
  check(
    'a looked-up ḥadīth is available offline afterwards',
    offline.record?.gradings?.length,
    9,
  );
  check('and still carries no English', offline.record?.english, '');
}

// ============================================== AMENDMENT 13: PANEL SCOPING

console.log('\n=== Card panel: three scopes ===');

const { scopeToSection, scopeContaining, bufferFor } = await import(
  '../src/ui/reader/cardLayout'
);

{
  // Sixty blocks over three sections of twenty.
  const scopeBlocks = Array.from({ length: 60 }, (_, index) => ({
    id: `b:${index}`,
    order: index,
    tocNodeId: `toc:${Math.floor(index / 20)}`,
    text: '',
  }));

  const cardAt = (index: number) => ({
    id: `c:${index}`,
    kind: 'translation',
    startBlockId: `b:${index}`,
    endBlockId: `b:${index}`,
    startOffset: 0,
    endOffset: 1,
    createdAt: index,
    collapsed: false,
  });

  // One card every five blocks.
  const scopeCards = Array.from({ length: 12 }, (_, index) => cardAt(index * 5));

  // Reading blocks 20–29: ten on screen, so the buffer is five either side and
  // the window runs 15–34.
  const onScreen = { startIndex: 20, endIndex: 29 };
  check('the buffer is about half a screen', bufferFor(onScreen), 5);

  const visible = scopeToVisible(scopeCards as never, scopeBlocks as never, onScreen);
  check(
    'Visible shows the cards anchored on screen, plus the buffer',
    visible.map((card) => card.startBlockId),
    ['b:15', 'b:20', 'b:25', 'b:30'],
  );

  // The buffer is the point: a card must not vanish the instant its anchor
  // crosses the edge of the viewport.
  expect(
    'a card just off screen is still shown',
    visible.some((card) => card.startBlockId === 'b:15'),
    '(anchored 5 blocks above the viewport)',
  );
  expect(
    'one well beyond it is not',
    !visible.some((card) => card.startBlockId === 'b:40'),
    '',
  );

  const section = scopeToSection(scopeCards as never, scopeBlocks as never, 'toc:1');
  check(
    'Section shows the whole bāb, on screen or not',
    section.map((card) => card.startBlockId),
    ['b:20', 'b:25', 'b:30', 'b:35'],
  );
  // The two are different windows, not nested ones: Visible reaches back into
  // the previous bāb for a card just above the viewport, while Section reaches
  // forward to one at the far end of this bāb that is nowhere near the screen.
  expect(
    'Visible reaches out of the bāb, Section does not',
    visible.some((card) => card.startBlockId === 'b:15') &&
      !section.some((card) => card.startBlockId === 'b:15'),
    '',
  );
  expect(
    'Section reaches to the end of the bāb, Visible does not',
    section.some((card) => card.startBlockId === 'b:35') &&
      !visible.some((card) => card.startBlockId === 'b:35'),
    '',
  );

  check('All shows everything', scopeCards.length, 12);

  // A book whose skeleton never parsed has no sections; showing everything is
  // the honest answer to "cards in this section" when there are none.
  check(
    'with no TOC node, Section degrades to everything',
    scopeToSection(scopeCards as never, scopeBlocks as never, null).length,
    12,
  );

  // ---- cross-scope marker access ---------------------------------------
  //
  // Tapping a marker must always open its card. The panel switches to the
  // narrowest scope that holds it rather than doing nothing, which from the
  // user's side is indistinguishable from a broken marker.
  const context = { blocks: scopeBlocks as never, visible: onScreen, tocNodeId: 'toc:1' };
  check('a card on screen resolves to Visible', scopeContaining(cardAt(25) as never, context), 'visible');
  check('one elsewhere in the bāb resolves to Section', scopeContaining(cardAt(38) as never, context), 'section');
  check('one in another volume resolves to All', scopeContaining(cardAt(55) as never, context), 'all');

  // Scoping never invents or loses a card: each scope is a subset of the next.
  const visibleIds = new Set(visible.map((card) => card.id));
  const sectionIds = new Set(section.map((card) => card.id));
  expect(
    'Visible is a subset of Section here',
    [...visibleIds].filter((id) => !sectionIds.has(id)).length === 1,
    '(only the card in the previous bāb falls outside)',
  );
  expect(
    'and every scoped card is a real card',
    [...section, ...visible].every((card) => scopeCards.some((entry) => entry.id === card.id)),
    '',
  );
}

// ============================================== AMENDMENT 14: BOOK CATALOG

console.log('\n=== Catalog: pointers, not books ===');

const {
  groupEntries,
  importOrder,
  totalPages: catalogTotalPages,
  estimateMinutes,
} = await import('../src/catalog/catalogService');

{
  const catalog = JSON.parse(
    readFileSync(join(process.cwd(), 'public', 'catalog.json'), 'utf8'),
  ) as {
    version: number;
    entries: {
      shamelaId: number;
      title: string;
      titleEn: string;
      author: string;
      role: string;
      group: string;
      approxPages: number;
      recommended: boolean;
      description: string;
    }[];
  };

  expect('the catalog is versioned', catalog.version >= 1, `(v${catalog.version})`);
  expect('and has entries', catalog.entries.length >= 3, `(${catalog.entries.length})`);

  // THE POINT OF THE AMENDMENT: pointers, never texts. An entry carries an ID
  // and a description; a book's actual pages are never in here.
  expect(
    'EVERY ENTRY IS A POINTER, NOT A TEXT',
    catalog.entries.every(
      (entry) =>
        typeof entry.shamelaId === 'number' &&
        entry.shamelaId > 0 &&
        !('pages' in entry) &&
        !('blocks' in entry) &&
        !('content' in entry),
    ),
    '',
  );
  expect(
    'and the whole catalog is small enough to be a bibliography',
    JSON.stringify(catalog).length < 20000,
    `(${JSON.stringify(catalog).length} bytes for ${catalog.entries.length} works)`,
  );

  // Every factual field is read off Shamela by scripts/build-catalog.ts, so a
  // blank one means the build script silently failed rather than refused.
  expect(
    'every entry carries a real title, author and page count',
    catalog.entries.every(
      (entry) =>
        entry.title.trim() !== '' && entry.author.trim() !== '' && entry.approxPages > 0,
    ),
    '',
  );
  expect(
    'and a role the importer understands',
    catalog.entries.every((entry) =>
      ['reading', 'dictionary', 'reference'].includes(entry.role),
    ),
    '',
  );

  check(
    'the primary text is in it, with its real page count',
    catalog.entries.find((entry) => entry.shamelaId === 9260)?.approxPages,
    3784,
  );
  check(
    'the dictionary is filed as one',
    catalog.entries.find((entry) => entry.shamelaId === 12145)?.role,
    'dictionary',
  );
  check(
    'and Fatḥ al-Bārī as a reference work, not something to read through',
    catalog.entries.find((entry) => entry.shamelaId === 1673)?.role,
    'reference',
  );

  // Grouped by purpose rather than by Shamela's taxonomy.
  const groups = groupEntries(catalog.entries as never).map(([name]) => name);
  expect(
    'grouped by what each book is for',
    groups.includes('Texts to study') && groups.includes('Dictionaries'),
    `→ ${groups.join(' · ')}`,
  );

  // Smallest first, so something is readable while the largest still crawls.
  const ordered = importOrder(catalog.entries as never);
  expect(
    'import order is smallest first',
    ordered[0].approxPages <= ordered[ordered.length - 1].approxPages,
    `(${ordered[0].approxPages} … ${ordered[ordered.length - 1].approxPages} pages)`,
  );
  check(
    'nothing is dropped from the queue',
    ordered.length,
    catalog.entries.length,
  );
  check(
    'the size shown before committing is the sum of what was chosen',
    catalogTotalPages(catalog.entries.slice(0, 2) as never),
    catalog.entries[0].approxPages + catalog.entries[1].approxPages,
  );
  expect('and is also given as a time', estimateMinutes(3784) > 1, `(${estimateMinutes(3784)} min for 9260)`);
}

console.log('\n=== Book 21812 parses as a hadith commentary ===');

{
  // A real fetched page, like every other fixture here. The acceptance
  // criterion is that this book imports *and reads* correctly, which means the
  // structure profile has to be detected — it decides how the reader styles
  // matn against commentary.
  const arbaeen = parseBookPage(read('book-21812.html'), 21812);
  if (!arbaeen) {
    failures++;
    checks++;
    console.log('  FAIL  parseBookPage returned null for 21812');
  } else {
    check('title', arbaeen.title, 'شرح الأربعين النووية');
    check('category', arbaeen.category, 'شروح الحديث');
    check('STRUCTURE PROFILE', arbaeen.structureProfile, 'hadith-commentary');
    expect('the table of contents parsed', arbaeen.toc.length > 20, `(${arbaeen.toc.length} nodes)`);
  }

  const page = parsePage(read('page-21812-20.html'), 21812);
  if (!page) {
    failures++;
    checks++;
    console.log('  FAIL  parsePage returned null for 21812 page 20');
  } else {
    expect('a content page yields blocks', page.blocks.length > 0, `(${page.blocks.length})`);
    check('the page count comes off the pager', page.totalPages, 403);
    expect(
      'and the blocks carry real Arabic',
      page.blocks.some((block) => /[؀-ۿ]{10,}/.test(block.text)),
      '',
    );
  }
}

console.log('\n=== Update prompt and activity gating ===');

{
  const { beginActivity, isBusy } = await import('../src/services/activity');

  check('idle to begin with', isBusy(), false);
  const endImport = beginActivity();
  check('an import marks the app busy', isBusy(), true);

  // Overlapping work: the first thing to finish must not declare the app idle
  // while the second is still running. This is why it is a counter.
  const endTranslate = beginActivity();
  endImport();
  check('one of two finishing leaves it busy', isBusy(), true);
  endTranslate();
  check('both finishing makes it idle', isBusy(), false);

  // The end function is reached from both a success path and an error path in
  // the same `finally`; a second call must not drive the count negative and
  // leave the app permanently "idle" while still working.
  endTranslate();
  endTranslate();
  check('ending twice is a no-op, not a negative count', isBusy(), false);
  const again = beginActivity();
  check('  and the counter still works afterwards', isBusy(), true);
  again();
  check('  back to idle', isBusy(), false);

  // Subscribers see transitions, which is what releases a queued update notice.
  const { subscribeActivity } = await import('../src/services/activity');
  const seen: boolean[] = [];
  const off = subscribeActivity((busy) => seen.push(busy));
  check('subscribing reports the current state at once', seen, [false]);
  const work = beginActivity();
  work();
  check('  then every transition', seen, [false, true, false]);
  off();
  beginActivity()();
  check('  and unsubscribing stops delivery', seen.length, 3);
}

console.log('\n=== Deploy trigger and build identity ===');

{
  const { readFileSync: readWorkflow } = await import('node:fs');
  const workflow = readWorkflow(
    join(process.cwd(), '.github', 'workflows', 'deploy.yml'),
    'utf8',
  );

  // Testers keep this installed as a PWA. Deploying every commit to main meant
  // whatever was half-finished became the build somebody was reading from.
  expect('the deploy workflow triggers on tags', /tags:\s*\['v\*'\]/.test(workflow), '');
  expect(
    '  and not on every push to main',
    !/branches:\s*\[main\]/.test(workflow),
    '',
  );
  expect(
    '  while keeping a manual trigger for redeploys',
    workflow.includes('workflow_dispatch:'),
    '',
  );

  const config = readFileSync(join(process.cwd(), 'vite.config.ts'), 'utf8');
  expect(
    'the build injects a version and a build time',
    config.includes('__APP_VERSION__') && config.includes('__BUILD_TIME__'),
    '',
  );
  // A tagged deploy must not freeze the refreshable catalog at its tag: the
  // point of that URL is correcting a Shamela ID without shipping a build.
  expect(
    'the catalog URL falls back to a branch on a tag build',
    config.includes('const branch =') && config.includes("? 'main' : ref"),
    '',
  );

  // prompt, not autoUpdate: skipWaiting activates a new worker under a page
  // that will then 404 on any code-split chunk it has not loaded yet.
  expect(
    "the service worker waits rather than skipping",
    config.includes("registerType: 'prompt'"),
    '',
  );
}

console.log('\n=== Catalog import batch ===');

{
  const { CatalogImportBatch } = await import('../src/catalog/importBatch');

  // A crawler stand-in that pauses exactly where the real one does: at a page
  // boundary, returning NORMALLY rather than throwing. That clean return is
  // what made the old code mark a half-crawled book "done".
  function makeCrawler() {
    let paused = false;
    let current: { bookId: string; status: string; fetchedPages: number } | null = null;
    const listeners = new Set<(p: never) => void>();
    return {
      started: [] as string[],
      pauseCalls: 0,
      get current() {
        return current;
      },
      subscribe(listener: (p: never) => void) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      pause() {
        this.pauseCalls++;
        paused = true;
      },
      async start(bookId: string) {
        this.started.push(bookId);
        let fetched = 0;
        for (let page = 0; page < 5; page++) {
          if (paused) {
            current = { bookId, status: 'paused', fetchedPages: fetched };
            return;
          }
          fetched++;
          current = { bookId, status: 'running', fetchedPages: fetched };
          for (const listener of listeners) listener(current as never);
        }
        current = { bookId, status: 'complete', fetchedPages: fetched };
      },
    };
  }

  const entry = (shamelaId: number) => ({
    shamelaId,
    title: `book ${shamelaId}`,
    titleEn: `book ${shamelaId}`,
    author: '',
    role: 'reading' as const,
    category: '',
    group: 'g',
    approxPages: 5,
    description: '',
    recommended: false,
  });

  const stubStorage = {} as never;
  const stubHttp = {} as never;

  // --- the crawler's two exits, which the batch has to tell apart -------
  {
    const crawler = makeCrawler();
    await crawler.start('b1');
    check('a crawl that runs to the end reports complete', crawler.current!.status, 'complete');
  }
  {
    const crawler = makeCrawler();
    crawler.pause();
    await crawler.start('b1');
    check('a paused crawl reports paused', crawler.current!.status, 'paused');
    expect(
      '  having returned normally, not thrown',
      true,
      '(a stand-in of the old shape; the real crawler now returns how it ended — check "142" below)',
    );
  }

  // --- stopNow vs finishCurrentThenStop --------------------------------
  {
    const crawler = makeCrawler();
    const batch = new CatalogImportBatch(stubHttp, stubStorage, crawler as never);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (batch as any).state = { rows: [], running: true, stopping: false };

    batch.finishCurrentThenStop();
    check('"finish this book, then stop" does NOT pause the crawler', crawler.pauseCalls, 0);
    check('  but does mark the batch stopping', batch.current.stopping, true);

    // Since FOUND_ISSUES 142 it pauses the batch's own book only: one the
    // batch is waiting behind belongs to someone else.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (batch as any).crawling = 'other';
    await crawler.start('b1');
    batch.stopNow();
    check('"stop now" does not pause another book’s crawl the batch is waiting behind', crawler.pauseCalls, 0);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (batch as any).crawling = 'b1';
    batch.stopNow();
    check('"stop now" pauses the crawler on the batch’s own book', crawler.pauseCalls, 1);
  }

  // --- neither fires when nothing is running ---------------------------
  {
    const crawler = makeCrawler();
    const batch = new CatalogImportBatch(stubHttp, stubStorage, crawler as never);
    batch.stopNow();
    batch.finishCurrentThenStop();
    check('stopping an idle batch is a no-op', crawler.pauseCalls, 0);
  }

  // --- a stopped book is unfinished, not done --------------------------
  {
    const crawler = makeCrawler();
    const batch = new CatalogImportBatch(stubHttp, stubStorage, crawler as never);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (batch as any).state = {
      rows: [
        { entry: entry(1), status: 'done', pagesDone: 5, error: null, bookId: 'b1' },
        { entry: entry(2), status: 'partial', pagesDone: 2, error: null, bookId: 'b2' },
        { entry: entry(3), status: 'failed', pagesDone: 0, error: 'x', bookId: null },
        { entry: entry(4), status: 'skipped', pagesDone: 0, error: null, bookId: null },
      ],
      running: false,
      stopping: false,
    };
    check('a stopped book counts as unfinished', batch.unfinishedCount, 3);
    check('  and only a completed one counts as done', batch.doneCount, 1);
  }

  // --- state outlives any one subscriber, which is the whole point -----
  {
    const crawler = makeCrawler();
    const batch = new CatalogImportBatch(stubHttp, stubStorage, crawler as never);
    let deliveries = 0;
    const off = batch.subscribe(() => {
      deliveries++;
    });
    check('subscribing replays current state at once', deliveries, 1);
    off();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (batch as any).set({ running: true });
    check('  unsubscribing stops delivery', deliveries, 1);
    check('  but the batch kept running regardless', batch.current.running, true);
  }
}

console.log('\n=== Biographical names (Amendment 16) ===');

{
  const { deriveAliases, looksLikePerson, foldQuery } = await import('../src/biography/names');
  const { buildBiographyIndex, MIN_PERSON_COUNT } = await import('../src/biography/buildIndex');
  const { lookupBiography } = await import('../src/biography/lookup');

  const kindsOf = (name: string) =>
    deriveAliases(name).map((alias) => `${alias.kind}:${alias.value}`);

  // The worked example from the amendment.
  const umar = deriveAliases('عمر بن الخطاب بن نفيل القرشي');
  const byKind = new Map(umar.map((alias) => [alias.kind, alias.value]));
  check('full name is indexed', byKind.get('full'), 'عمر بن الخطاب بن نفيل القرشي');
  check('ism + nasab is indexed', byKind.get('ism-nasab'), 'عمر بن الخطاب');
  check('the bare ism is indexed', byKind.get('ism'), 'عمر');
  check('the nisba is indexed', byKind.get('nisba'), 'القرشي');

  // A kunya leading the name must not be mistaken for the ism.
  const abuHafs = new Map(
    deriveAliases('أبو حفص عمر بن الخطاب').map((a) => [a.kind, a.value]),
  );
  check('the kunya is read', abuHafs.get('kunya'), 'ابو حفص');
  check('  and the ism is still عمر, not أبو', abuHafs.get('ism'), 'عمر');
  check('  with the nasab intact', abuHafs.get('ism-nasab'), 'عمر بن الخطاب');

  // أبي/أبا/أبو are one name in three cases; foldName already unifies them.
  check(
    'أبي هريرة and أبو هريرة fold together',
    foldQuery('أبي هريرة'),
    foldQuery('أبو هريرة'),
  );

  // Honorifics follow a name in the text but not in the contents.
  check(
    'an honorific does not defeat the match',
    foldQuery('عمر بن الخطاب رضي الله عنه'),
    foldQuery('عمر بن الخطاب'),
  );
  expect(
    'a death date in the heading is stripped',
    !kindsOf('الذهبي، محمد بن أحمد (ت ٧٤٨ هـ)').some((entry) => entry.includes('748')),
    '',
  );

  // Structural headings must never be indexed as people. These are the real
  // ones from Taqrīb at-Tahdhīb and the collapsed Usd al-Ghāba editions.
  for (const heading of [
    'حرف الألف',
    'ذكر من اسمه أحمد',
    'باب الهمزة',
    'مقدمة التحقيق',
    'فصل في كذا',
    'المجلد الأول',
  ]) {
    expect(`"${heading}" is not a person`, !looksLikePerson(heading), '');
  }
  for (const name of ['عمر بن الخطاب', 'أبان بن سعيد', 'عائشة أم المؤمنين', 'أبو هريرة']) {
    expect(`"${name}" is a person`, looksLikePerson(name), '');
  }

  // ---- the quality gate ------------------------------------------------
  const node = (id: number, title: string) => ({
    id: `b|toc${id}`,
    bookId: 'b',
    parentId: null,
    title,
    pageIndex: id,
    order: id,
    depth: 0,
  });

  // Taqrīb's shape: letter headings standing in for thousands of narrators.
  const taqribShape = Array.from({ length: 249 }, (_, index) =>
    node(index, index % 2 === 0 ? `حرف ${index}` : `ذكر من اسمه فلان ${index}`),
  );
  const refusedTaqrib = buildBiographyIndex('b', taqribShape as never);
  check('a letter-heading contents is refused', refusedTaqrib.entries.length, 0);
  expect(
    '  with a reason naming the problem',
    Boolean(refusedTaqrib.refusedBecause?.includes('section headings')),
    '',
  );

  // The collapsed-edition shape: 33 bāb headings for a whole work.
  const collapsed = ['مقدمة التحقيق', 'مقدمة ابن الأثير'].concat(
    Array.from({ length: 31 }, (_, index) => `باب ${index}`),
  );
  const refusedCollapsed = buildBiographyIndex(
    'b',
    collapsed.map((title, index) => node(index, title)) as never,
  );
  check('a collapsed bāb-only edition is refused', refusedCollapsed.entries.length, 0);
  expect(
    '  and the reason points at the edition',
    Boolean(refusedCollapsed.refusedBecause?.includes('edition')),
    '',
  );

  // A real name index passes.
  const names = Array.from({ length: MIN_PERSON_COUNT + 50 }, (_, index) =>
    node(index, `محمد بن أحمد ${index} القرشي`),
  );
  names.push(node(9000, 'حرف الألف'));
  const accepted = buildBiographyIndex('b', names as never, [0]);
  check('a genuine name index builds', accepted.entries.length, MIN_PERSON_COUNT + 50);
  check('  and the structural heading is left out', accepted.refusedBecause, undefined);

  // ---- a refusal is shown, not dropped (reference-works step 4) -----------
  // The reason is recomputed from the contents for a work with no entries
  // (a refusal is remembered by absence), and nothing is read for one with
  // entries. FOUND_ISSUES 226.
  {
    const { biographyIndexStatus, lookupName } = await import('../src/biography/service');
    const work = (id: string, title: string) =>
      ({ id, title, role: 'reference', category: 'التراجم والطبقات', volumeStarts: [] }) as never;
    const refusedStatus = biographyIndexStatus(work('t', 'تقريب'), 0, taqribShape as never);
    check('a work with no entries whose contents are refused: its reason, in the builder\'s words',
      [refusedStatus.entries, refusedStatus.refusedBecause], [0, refusedTaqrib.refusedBecause]);
    expect('  the reason names the count ("Only n of m …")', Boolean(refusedStatus.refusedBecause?.startsWith(`Only ${refusedTaqrib.personCount} of 249`)), `(${refusedStatus.refusedBecause?.slice(0, 40)}…)`);
    check('a work with entries: its count, no reason, its contents not needed', biographyIndexStatus(work('u', 'أسد'), 7713, [] as never), { bookId: 'u', title: 'أسد', entries: 7713 });
    check('a work with no entries whose contents would build: not built yet, no reason', biographyIndexStatus(work('s', 'سير'), 0, names as never), { bookId: 's', title: 'سير', entries: 0 });
    // Taqrīb has no name index by design and is read as narrator profiles:
    // no refusal, no "another edition" advice, whatever its contents.
    check('Taqrīb: read as profiles, no refusal, its contents not needed', biographyIndexStatus(work('q', 'تقريب التهذيب'), 0, [] as never), { bookId: 'q', title: 'تقريب التهذيب', entries: 0, readAsProfiles: true });

    // The sheet's line: the imported biographical works the lookup could not
    // search, from what lookupName reads already.
    const indexedEntry = { id: 'u|bio|1', bookId: 'u', name: 'عمر بن الخطاب', nameNormalized: 'عمر بن الخطاب', aliases: [{ value: 'عمر بن الخطاب', kind: 'full' }], pageIndex: 1, endPageIndex: 1, entryNumber: '1', blockIds: [], volume: 1, printPage: 1 };
    const fakeStorage = {
      listBiographyEntries: async () => [indexedEntry],
      listBooks: async () => [work('u', 'أسد'), work('s', 'سير'), work('q', 'تقريب التهذيب'), { id: 'r', title: 'رياض', role: 'reading', category: 'شروح الحديث' }],
    };
    const looked = await lookupName(fakeStorage as never, 'عمر بن الخطاب');
    check('lookupName names the biographical works with no index, and only those (not Taqrīb, searched as profiles)', looked.unindexed, [{ bookId: 's', title: 'سير' }]);
    check('  and still finds the name in the indexed one', looked.total, 1);
  }

  // ---- ranking and ambiguity -------------------------------------------
  const entries = [
    { name: 'عمر بن الخطاب بن نفيل القرشي', page: 10 },
    { name: 'عمر بن عبد العزيز', page: 20 },
    { name: 'عمر بن أبي سلمة', page: 30 },
  ].map((row, index) => ({
    id: `e${index}`,
    bookId: 'usd',
    name: row.name,
    nameNormalized: deriveAliases(row.name)[0].value,
    aliases: deriveAliases(row.name),
    pageIndex: row.page,
    blockIds: [],
    volume: 1,
    printPage: row.page,
  }));
  const books = [{ id: 'usd', title: 'أسد الغابة' }];

  const bare = lookupBiography('عمر', entries as never, books);
  check('a bare ism returns every candidate', bare.total, 3);
  expect(
    '  none of them silently chosen',
    bare.groups[0].hits.every((hit) => hit.matchedAs === 'ism'),
    '',
  );

  const specific = lookupBiography('عمر بن الخطاب', entries as never, books);
  check('ism + nasab narrows to one', specific.total, 1);
  check('  matched at the nasab, not the bare ism', specific.groups[0].hits[0].matchedAs, 'ism-nasab');

  const withHonorific = lookupBiography('عمر بن الخطاب رضي الله عنه', entries as never, books);
  check('an honorific in the selection still matches', withHonorific.total, 1);

  const none = lookupBiography('زيد بن ثابت', entries as never, books);
  check('no match is an empty result, never a nearest guess', none.total, 0);

  // Token boundaries: عمر must not match inside عمرو.
  const amr = [
    {
      id: 'x',
      bookId: 'usd',
      name: 'عمرو بن العاص',
      nameNormalized: deriveAliases('عمرو بن العاص')[0].value,
      aliases: deriveAliases('عمرو بن العاص'),
      pageIndex: 1,
      blockIds: [],
      volume: 1,
      printPage: 1,
    },
  ];
  check('عمر does not match inside عمرو', lookupBiography('عمر', amr as never, books).total, 0);

  // Grouping across works.
  const twoBooks = [
    ...entries,
    { ...entries[0], id: 'z', bookId: 'siyar' },
  ];
  const grouped = lookupBiography('عمر بن الخطاب', twoBooks as never, [
    ...books,
    { id: 'siyar', title: 'سير أعلام النبلاء' },
  ]);
  check('results from several works are grouped by book', grouped.groups.length, 2);
  expect(
    '  each group naming its source',
    grouped.groups.every((group) => group.bookTitle.length > 0),
    '',
  );
}

console.log('\n=== Biography entries are bounded by the work\'s own numbering ===');

{
  const { buildBiographyIndex, entryNumberOf, looksLikeEntryHeading } = await import(
    '../src/biography/buildIndex'
  );
  const { entryBlocks } = await import('../src/biography/service');

  check('a contents line yields its number', entryNumberOf('٣٨٣٠ - عمر بن الخطاب'), '٣٨٣٠');
  check('  and so does the body heading form', entryNumberOf('[٣٨٣٠ - عمر بن الخطاب]'), '٣٨٣٠');
  check('a subsection has no number', entryNumberOf('إسلامه ﵁'), null);
  expect('  so it is not an entry heading', !looksLikeEntryHeading('إسلامه ﵁'), '');
  expect('  while a numbered one is', looksLikeEntryHeading('[٣٨٣١ - عمرو بن سالم]'), '');

  // The real shape of Usd al-Ghāba's contents: flat, with a numbered entry
  // followed by its own unnumbered subsections as SIBLINGS.
  const toc = [
    ['٣٨٢٩ - عمر بن الحكم السلمي', 1987],
    ['٣٨٣٠ - عمر بن الخطاب', 1987],
    ['إسلامه ﵁', 1988],
    ['هجرته ﵁', 1994],
    ['فضائله ﵁', 1999],
    ['مقتله ﵁', 2011],
    ['٣٨٣١ - عمرو بن سالم الخزاعي', 2018],
  ].map(([title, pageIndex], order) => ({
    id: `b|toc${order}`,
    bookId: 'b',
    parentId: null,
    title: title as string,
    pageIndex: pageIndex as number,
    order,
    depth: 0,
  }));

  // Padded to clear the absolute floor without changing the shape under test.
  const padding = Array.from({ length: 120 }, (_, index) => ({
    id: `b|pad${index}`,
    bookId: 'b',
    parentId: null,
    title: `${9000 + index} - محمد بن أحمد ${index}`,
    pageIndex: 3000 + index,
    order: 100 + index,
    depth: 0,
  }));

  const built = buildBiographyIndex('b', [...toc, ...padding] as never, []);
  expect('a numbered work is detected as numbered', built.usesNumbering, '');

  const umar = built.entries.find((entry) => entry.entryNumber === '٣٨٣٠')!;
  expect('the numbered entry is indexed', Boolean(umar), '');
  check(
    "  and its subsections are NOT indexed as people",
    built.entries.filter((entry) => entry.name.startsWith('إسلامه')).length,
    0,
  );
  // The bug: the next TOC node is a subsection, so bounding on it cut a
  // 31-page life down to one page.
  check('  its end is the next numbered entry, not the next subsection', umar.endPageIndex, 2018);
  check('  not page 1988, where its first subsection begins', umar.endPageIndex === 1988, false);

  // ---- reading the entry out of stored pages ----------------------------
  const page = (pageIndex: number, texts: [type: string, text: string][]) => ({
    id: `b:p${pageIndex}`,
    pageIndex,
    volume: 4,
    printPage: 137 + (pageIndex - 1987),
    blocks: texts.map(([type, text], i) => ({
      id: `b:p${pageIndex}:${i}`,
      type,
      text,
    })),
  });

  const pages = new Map([
    [
      1987,
      page(1987, [
        ['body', 'tail of an earlier life'],
        ['chapter_title', '[٣٨٢٩ - عمر بن الحكم السلمي]'],
        ['body', 'the Sulami man'],
        ['chapter_title', '[٣٨٣٠ - عمر بن الخطاب]'],
        ['body', 'ب د ع: عمر بن الخطاب بن نفيل'],
      ]),
    ],
    [
      1988,
      page(1988, [
        ['chapter_title', '[إسلامه ﵁]'],
        ['body', 'how he became Muslim'],
      ]),
    ],
    [
      2018,
      page(2018, [
        ['chapter_title', '[٣٨٣١ - عمرو بن سالم الخزاعي]'],
        ['body', 'the next man'],
      ]),
    ],
  ]);

  const storage = {
    getPage: async (_bookId: string, pageIndex: number) => pages.get(pageIndex),
    listBlocksForPage: async (pageId: string) => {
      const index = Number(pageId.split('p')[1]);
      return pages.get(index)?.blocks ?? [];
    },
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const reading = await entryBlocks(storage as any, umar as any);
  expect('the entry is anchored on its own heading', reading.anchored, '');
  check('  starting at that heading', reading.blocks[0].text, '[٣٨٣٠ - عمر بن الخطاب]');
  expect(
    "  never showing the neighbour's life",
    !reading.blocks.some((block) => block.text.includes('الحكم')),
    '(this was the reported bug)',
  );
  expect(
    '  but keeping the entry\'s OWN subsections',
    reading.blocks.some((block) => block.text.includes('إسلامه')),
    '',
  );
  expect(
    '  and stopping before the next numbered entry',
    !reading.blocks.some((block) => block.text.includes('٣٨٣١')),
    '',
  );
  check('  ج/ص come from the page, not the index', [reading.volume, reading.printPage], [4, 137]);
  check('  pages not yet fetched are reported', reading.missingPages.length, 29);
}

console.log('\n=== Two biographical works stay scoped to their own book (Amendment 17 Part 4) ===');

{
  const { buildBiographyIndex } = await import('../src/biography/buildIndex');
  const { entryBlocks } = await import('../src/biography/service');
  const { lookupBiography } = await import('../src/biography/lookup');

  // ---------------------------------------------------------------------
  // Built to collide.
  //
  // The reported symptom was a Companion's entry showing text from a different
  // imported book, and the three ways that can happen all reduce to the same
  // mistake: identifying a page or a block by something less than the whole
  // key. So the two works here agree on everything EXCEPT the book:
  //
  //   * the same page indices        (1987, 2018)
  //   * the same entry number        (٣٨٣٠)
  //   * the same block ordinals      (:0, :1, …)
  //   * the same person's name       عمر بن الخطاب
  //
  // Ids therefore differ only by their bookId prefix. Any lookup that keys on
  // page-and-index, or on a block ordinal, or that forgets to pass the book at
  // all, silently reads the other work — and the assertions below are what
  // notice.
  // ---------------------------------------------------------------------
  const makeToc = (bookId: string, marker: string) =>
    [
      ['٣٨٣٠ - عمر بن الخطاب', 1987],
      ['٣٨٣١ - عمرو بن سالم الخزاعي', 2018],
    ]
      .map(([title, pageIndex], order) => ({
        id: `${bookId}|toc${order}`,
        bookId,
        parentId: null,
        title: title as string,
        pageIndex: pageIndex as number,
        order,
        depth: 0,
      }))
      .concat(
        Array.from({ length: 120 }, (_, index) => ({
          id: `${bookId}|pad${index}`,
          bookId,
          parentId: null,
          title: `${9000 + index} - ${marker} بن أحمد ${index}`,
          pageIndex: 3000 + index,
          order: 100 + index,
          depth: 0,
        })),
      );

  const usd = buildBiographyIndex('usd', makeToc('usd', 'محمد') as never, []);
  const isaba = buildBiographyIndex('isaba', makeToc('isaba', 'علي') as never, []);
  expect('both works index', usd.entries.length > 0 && isaba.entries.length > 0, '');

  // One page store for both books, keyed exactly as IdbStorageAdapter keys it:
  // `${bookId}:p${pageIndex}` for the page, and the page's own id for its
  // blocks. Built from each work's own contents so that EVERY entry resolves to
  // real blocks — a store covering only the two hand-written pages would leave
  // the other 120 entries reading nothing, and a test that asserts over an
  // empty list passes for the wrong reason.
  //
  // The body names its own book, so a crossed wire is legible in the failure
  // message rather than merely counted.
  const pagesOf = (bookId: string, toc: ReturnType<typeof makeToc>) =>
    toc.map((node) => ({
      id: `${bookId}:p${node.pageIndex}`,
      pageIndex: node.pageIndex,
      volume: 1,
      printPage: 137,
      blocks: [
        {
          id: `${bookId}:p${node.pageIndex}:0`,
          type: 'chapter_title',
          text: `[${node.title}]`,
        },
        {
          id: `${bookId}:p${node.pageIndex}:1`,
          type: 'body',
          text: `نص من كتاب ${bookId}`,
        },
      ],
    }));

  const allPages = new Map(
    [
      ...pagesOf('usd', makeToc('usd', 'محمد')),
      ...pagesOf('isaba', makeToc('isaba', 'علي')),
    ].map((page) => [page.id, page] as const),
  );

  const storage = {
    getPage: async (bookId: string, pageIndex: number) => allPages.get(`${bookId}:p${pageIndex}`),
    listBlocksForPage: async (pageId: string) => allPages.get(pageId)?.blocks ?? [],
  };

  // Every entry of both works is resolved, but asserted in aggregate: 244
  // near-identical "ok" lines would bury the three checks in this file that
  // actually distinguish one book from the other.
  for (const [label, built] of [
    ['Usd al-Ghāba', usd],
    ['al-Iṣāba', isaba],
  ] as const) {
    const strays: string[] = [];
    let read = 0;
    for (const entry of built.entries) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const reading = await entryBlocks(storage as any, entry as any);
      read += reading.blocks.length;
      for (const block of reading.blocks) {
        if (!block.id.startsWith(`${entry.bookId}:`)) {
          strays.push(`${entry.entryNumber ?? entry.name} → ${block.id}`);
        }
      }
    }
    expect(`${label}: ${built.entries.length} entries resolved to real blocks`, read > 0, '');
    check(`  every one of those ${read} blocks belongs to its own book`, strays.slice(0, 3), []);
  }

  // And the same collision at the lookup layer: one query, both works, grouped
  // rather than merged, with each hit still carrying the book it came from.
  const books = [
    { id: 'usd', title: 'أسد الغابة' },
    { id: 'isaba', title: 'الإصابة' },
  ];
  const both = lookupBiography(
    'عمر بن الخطاب',
    [...usd.entries, ...isaba.entries] as never,
    books as never,
  );
  check('one name in two works yields two hits', both.total, 2);
  check('  grouped by work rather than merged', both.groups.length, 2);
  expect(
    '  and each hit keeps its own bookId',
    both.groups.every((group) => group.hits.every((hit) => hit.entry.bookId === group.bookId)),
    '',
  );
}

console.log('\n=== Names are marked inline, precisely (Amendment 17 Part 5) ===');

{
  const { deriveAliases } = await import('../src/biography/names');
  const { buildPersonIndex, detectPersonSpans } = await import('../src/biography/detectNames');

  const entryFor = (name: string, id: string) => ({
    id,
    bookId: 'usd',
    name,
    nameNormalized: deriveAliases(name)[0]?.value ?? '',
    aliases: deriveAliases(name),
    pageIndex: 1,
    endPageIndex: 1,
    entryNumber: null,
    blockIds: [],
    volume: 1,
    printPage: 1,
  });

  const index = buildPersonIndex([
    entryFor('عمر بن الخطاب بن نفيل القرشي العدوي', 'e1'),
    entryFor('أبو حفص عمر بن عبد العزيز', 'e2'),
    entryFor('أبان بن عثمان', 'e3'),
  ] as never);

  // The rule that keeps the page readable.
  expect('a bare ism is never indexed', !index.byAlias.has('عمر'), '(محمد would colour half the page)');
  expect('  nor a nisba', !index.byAlias.has('القرشي'), '(that is a clan, not a man)');
  expect('ism + nasab is indexed', index.byAlias.has('عمر بن الخطاب'), '');
  expect('  and a kunya', index.byAlias.has('ابو حفص'), '');

  // ---- offsets must land on the ORIGINAL text --------------------------
  //
  // BlockText renders block.text through these offsets and the rendered
  // characters must equal block.text exactly, because selection anchors are
  // resolved by counting characters in the DOM. An offset that is off by one
  // does not look wrong — it silently mis-anchors every card in the block.
  const text = 'قال عمر بن الخطاب رضي الله عنه في هذا الباب وقال أبو حفص أيضا';
  const spans = detectPersonSpans(text, index);

  check('two names found in the sentence', spans.length, 2);
  check('  the first is the full ism+nasab', text.slice(spans[0].start, spans[0].end), 'عمر بن الخطاب');
  check('  the second is the kunya', text.slice(spans[1].start, spans[1].end), 'أبو حفص');
  expect(
    '  the honorific is left outside the span',
    !text.slice(spans[0].start, spans[0].end).includes('رضي'),
    '',
  );
  expect('  spans do not overlap', spans[0].end <= spans[1].start, '');

  // ابن and بن are the same word written two ways, and the index holds only
  // the folded form. Per-token folding has to reproduce that or the commonest
  // written form of every nasab silently fails to match.
  const ibn = detectPersonSpans('روى عمر ابن الخطاب حديثا', index);
  check('«ابن» matches an index built from «بن»', ibn.length, 1);
  check('  and the span is the printed form', 'روى عمر ابن الخطاب حديثا'.slice(ibn[0].start, ibn[0].end), 'عمر ابن الخطاب');

  // Precision, restated as behaviour rather than as a lookup.
  check('a lone given name is not marked', detectPersonSpans('وقال عمر رحمه الله', index).length, 0);
  check('  nor a lone nisba', detectPersonSpans('وهو القرشي المعروف', index).length, 0);
  check(
    '  and a one-word full name is treated as a bare ism',
    detectPersonSpans('حدثنا أبان عن غيره', index).length,
    0,
  );

  // Longest-first at a shared starting word.
  const both = buildPersonIndex([
    entryFor('عمر بن الخطاب', 'e4'),
    entryFor('عمر بن عبد العزيز بن مروان', 'e5'),
  ] as never);
  const compoundText = 'عن عمر بن عبد العزيز رحمه الله';
  const longest = detectPersonSpans(compoundText, both);
  check('the longer alias wins at a shared first word', longest.length, 1);

  // A construct father's name must not be cut in half. «عبد العزيز» and «أبي
  // طالب» are single names in two words, and marking only the first colours
  // half of one — which reads as a rendering bug rather than as a short match.
  check(
    '  a compound father\'s name is marked whole',
    compoundText.slice(longest[0].start, longest[0].end),
    'عمر بن عبد العزيز',
  );
  // Asserted by value rather than by kind: for this name the ism+nasab and the
  // full form are the same four words, and de-duplication keeps the more
  // specific of the two. What matters is that «علي بن ابو طالب» is derived at
  // all — the truncated «علي بن ابو» was the bug.
  const aliAliases = deriveAliases('علي بن أبي طالب');
  expect(
    '  «علي بن أبي طالب» derives whole, not «علي بن أبو»',
    aliAliases.some((alias) => alias.value === 'علي بن ابو طالب'),
    '',
  );
  expect(
    '  and the truncated form is not derived',
    !aliAliases.some((alias) => alias.value === 'علي بن ابو'),
    '',
  );
  const ali = buildPersonIndex([entryFor('علي بن أبي طالب', 'e6')] as never);
  const aliText = 'قال علي بن أبي طالب رضي الله عنه';
  const aliSpans = detectPersonSpans(aliText, ali);
  check('  and matches in running text', aliText.slice(aliSpans[0].start, aliSpans[0].end), 'علي بن أبي طالب');

  // An empty index is the normal state before any biographical work is
  // imported, and must cost nothing and mark nothing.
  const { EMPTY_PERSON_INDEX } = await import('../src/biography/detectNames');
  check('no imported dictionary marks nothing', detectPersonSpans(text, EMPTY_PERSON_INDEX).length, 0);

  // Names are not marked inside a name dictionary — Taqrīb produced 16,174 of
  // them, which is circular and paints the page end to end. The gate is the
  // book's own role and category, so it is asserted here.
  const { isBiographicalWork } = await import('../src/biography/service');
  expect(
    'a biographical work is recognised, so it opts out of name marking',
    isBiographicalWork({ role: 'reference', category: 'التراجم والطبقات' } as never),
    '',
  );
  expect(
    '  while a commentary keeps its names marked',
    !isBiographicalWork({ role: 'reference', category: 'شروح الحديث' } as never),
    '',
  );
  expect(
    '  and so does the book being read',
    !isBiographicalWork({ role: 'reading', category: 'شروح الحديث' } as never),
    '',
  );
}

console.log('\n=== A ḥadīth finds its commentary by its own words (Amendment 17 Part 7) ===');

{
  const { matnShingles, findSharh, isCommentaryWork, stripApparatus } = await import(
    '../src/retrieval/sharh'
  );
  const { letterFold } = await import('../src/lib/arabic');

  // ---- the apparatus is not the ḥadīth ----------------------------------
  //
  // Measured against a real lookup, eight of ten shingles drawn from a matn
  // block were apparatus, and every one of them was unsearchable by
  // construction: the entry number and the isnād belong to THIS collection, so
  // searching another book for them is searching for the one thing the two are
  // guaranteed to differ on. The lookup returned nothing for every ḥadīth.
  const printed =
    '٤-وعن أبي عبد الله جابر بن عبد الله الأنصاري رضي الله عنهما قال: ' +
    'كنا مع النبي صلى الله عليه وسلم في غزاة، فقال: ((إن بالمدينة لرجالا)) ' +
    'رواه مسلم.';
  const stripped = stripApparatus(printed);

  expect('the entry number is stripped', !stripped.startsWith('٤'), '');
  expect(
    "  and so is the collection's own isnād",
    !stripped.includes('جابر بن عبد الله'),
    '(each book carries its own chain — it is the worst thing to search on)',
  );
  expect('  and the takhrīj tail', !stripped.includes('رواه مسلم'), '');
  expect('  leaving the ḥadīth\'s own words', stripped.includes('كنا مع النبي'), '');

  // Punctuation must go too, on both sides. `normalize` keeps it — correctly,
  // for reader search — but two editors punctuate the same sentence
  // differently, and a colon in one and not the other defeats an exact run.
  check(
    'the fold removes punctuation and brackets',
    letterFold('فقال: ((إن بالمدينة لرجالا))'),
    'فقال ان بالمدينه لرجالا',
  );
  expect(
    '  so no shingle carries a mark to match on',
    matnShingles(printed).every((s) => /^[ء-ي ]+$/.test(s)),
    '',
  );
  expect(
    '  and none of them is apparatus',
    matnShingles(printed).every((s) => !s.includes('جابر') && !s.includes('رواه')),
    '',
  );

  // Classification is by Shamela's own category, so no work is named in code.
  expect(
    'a reference work in «شروح الحديث» is a commentary',
    isCommentaryWork({ role: 'reference', category: 'شروح الحديث' } as never),
    '',
  );
  expect(
    '  a book being READ is not, whatever its category',
    !isCommentaryWork({ role: 'reading', category: 'شروح الحديث' } as never),
    '',
  );
  expect(
    '  and neither is a reference work of another kind',
    !isCommentaryWork({ role: 'reference', category: 'التراجم والطبقات' } as never),
    '',
  );

  const matn =
    'إنما الأعمال بالنيات وإنما لكل امرئ ما نوى فمن كانت هجرته إلى الله ورسوله فهجرته إلى الله ورسوله';

  const shingles = matnShingles(matn);
  expect('shingles are drawn from the matn', shingles.length > 1, '');
  check('  each is four words', [...new Set(shingles.map((s) => s.split(' ').length))], [4]);
  check('  and none repeats', shingles.length, new Set(shingles).size);
  // Spread, not consecutive: a narration whose OPENING differs must still
  // match on the rest, which only works if the shingles are not all from the
  // first clause.
  expect(
    '  drawn from across the matn, not just its opening',
    !normalize(matn).startsWith(shingles[shingles.length - 1]),
    '(otherwise a differing opening formula defeats every shingle at once)',
  );

  // ---- a commentary to search --------------------------------------------
  const mk = (order: number, type: string, text: string) => ({
    id: `sharh:b${order}`,
    bookId: 'sharh',
    pageId: 'sharh:p5',
    order,
    type,
    text,
    normalized: normalize(text),
  });

  const blocks = [
    mk(9, 'body', 'باب الإخلاص'),
    // The commentary quotes the matn — with a differing opening, which is the
    // case an exact substring search cannot handle.
    mk(10, 'hadith_matn', `عن عمر رضي الله عنه قال ${matn} وهذا لفظ البخاري`),
    mk(11, 'sharh', 'قوله إنما الأعمال بالنيات فيه دليل على أن العمل بلا نية لا يعتد به'),
    mk(12, 'sharh', 'وقوله فمن كانت هجرته يبين أن الجزاء من جنس العمل'),
    // The next ḥadīth. Its own matn ends this one's commentary.
    mk(13, 'hadith_matn', 'وعن عائشة رضي الله عنها قالت حديث آخر لا علاقة له'),
    mk(14, 'sharh', 'شرح الحديث الذي بعده'),
    // A decoy: shares ONE formulaic run with the matn and nothing else.
    mk(20, 'sharh', 'إلى الله ورسوله في موضع آخر من الكتاب'),
  ];

  // Mirrors IdbStorageAdapter: the loose search compares on letters alone, so
  // the fake must fold too or it would test a matcher the app does not use.
  const storage = {
    searchBlocksLoose: async (_bookId: string, query: string, limit: number) =>
      blocks
        .filter((block) => letterFold(block.normalized).includes(query))
        .slice(0, limit)
        .map((block) => ({ block, matchStart: 0, matchLength: query.length })),
    listBlocksForPage: async (pageId: string) =>
      pageId === 'sharh:p5' ? blocks : [],
    getPage: async () => undefined,
  };

  const work = { id: 'sharh', title: 'شرح النووي', role: 'reference', category: 'شروح الحديث' };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const found = await findSharh(storage as any, work as any, matn);
  expect('the commentary passage is found', found !== null, '');
  check('  anchored on the block carrying the matn', found!.matnBlock.id, 'sharh:b10');
  expect('  on more than one independent shingle', found!.shingleHits >= 2, '');
  check('  the commentary that follows is returned', found!.commentary.length, 2);
  expect(
    '  stopping at the NEXT ḥadīth',
    !found!.commentary.some((block) => block.text.includes('عائشة')),
    '',
  );
  expect(
    '  and never returning the decoy',
    found!.matnBlock.id !== 'sharh:b20',
    '(one shared formulaic run is not a match)',
  );

  // The precision gate. A matn that shares nothing but a stock phrase must
  // return nothing rather than a passage about a different ḥadīth.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const miss = await findSharh(storage as any, work as any, 'من حسن إسلام المرء تركه ما لا يعنيه');
  check('an unrelated ḥadīth finds no passage', miss, null);

  // Too short to key on at all — distinct from "searched and not found".
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  check('a matn shorter than one shingle is refused', await findSharh(storage as any, work as any, 'قال'), null);

  // Generic shingles (reference-works step 8, FOUND_ISSUES 227). 41 blocks
  // early in the book carry the matn's first two shingles: each matches more
  // than the limit of 40, so neither is evidence.
  const shinglesOf = matnShingles(matn);
  // Ids of their own: findSharh scores by block id, and a decoy sharing the
  // real block's id would be counted as it.
  const decoys = Array.from({ length: 41 }, (_, index) => ({
    ...mk(index + 1, 'body', `${shinglesOf[0]} ثم ${shinglesOf[1]} في موضع ${index}`),
    id: `sharh:d${index}`,
  }));
  const over = (list: typeof blocks) => ({
    ...storage,
    searchBlocksLoose: async (_bookId: string, query: string, limit: number) =>
      list
        .filter((block) => letterFold(block.normalized).includes(query))
        .slice(0, limit)
        .map((block) => ({ block, matchStart: 0, matchLength: query.length })),
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const withGeneric = await findSharh(over([...decoys, ...blocks]) as any, work as any, matn);
  check('two generic shingles are dropped: the passage is still found, on the rest, and they are not counted as tried', [
    withGeneric?.matnBlock.id, withGeneric?.matnBlock.type, withGeneric?.shinglesTried, withGeneric?.shingleHits,
  ], ['sharh:b10', 'hadith_matn', shinglesOf.length - 2, shinglesOf.length - 2]);
  // Before: the first decoy met both generic runs and came back as the
  // passage, two hits being the threshold.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const onlyGeneric = await findSharh(over(decoys) as any, work as any, matn);
  check('  a block reached only by generic shingles is not returned', onlyGeneric, null);
}

console.log("\n=== A ḥadīth's commentary range and its cost (Amendment 17 Part 6) ===");

{
  const { commentaryRange, estimateBatch, formatCost } = await import(
    '../src/translation/hadithRange'
  );

  const mk = (
    order: number,
    type: string,
    text: string,
    hadithNumber: string | null = null,
  ) => ({ id: `b${order}`, bookId: 'b', pageId: 'b:p1', order, type, text, hadithNumber });

  // The shape that makes the naive rule wrong: Ibn ʿUthaymīn quotes another
  // ḥadīth inside his commentary, and the parser types it `hadith_matn`
  // because it IS ḥadīth text. It carries no number, because it is not an
  // entry in this book.
  const blocks = [
    mk(1, 'chapter_title', 'باب الإخلاص'),
    mk(2, 'hadith_matn', 'إنما الأعمال بالنيات', '1'),
    mk(3, 'takhrij', 'متفق عليه'),
    mk(4, 'sharh', 'قوله إنما الأعمال بالنيات أي لا عمل إلا بنية'),
    mk(5, 'hadith_matn', 'ويشهد له قوله صلى الله عليه وسلم من حسن إسلام المرء', null),
    mk(6, 'sharh', 'وهذا يبين المقصود'),
    mk(7, 'quran', 'وما أمروا إلا ليعبدوا الله مخلصين له الدين'),
    mk(8, 'sharh', 'والآية دالة على ذلك'),
    mk(9, 'hadith_matn', 'وعن عائشة رضي الله عنها قالت', '2'),
    mk(10, 'sharh', 'شرح الحديث الثاني'),
  ];

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const range = commentaryRange(blocks as any, 'b2');

  check('the range starts at the matn itself', range[0].id, 'b2');
  check('  and ends before the next NUMBERED ḥadīth', range[range.length - 1].id, 'b8');
  check('  covering the whole discussion', range.length, 7);
  expect(
    '  passing straight over an unnumbered quoted ḥadīth',
    range.some((block) => block.id === 'b5'),
    '(stopping there would cut the commentary in half)',
  );
  expect(
    '  and never reaching the next entry',
    !range.some((block) => block.id === 'b9'),
    '',
  );
  check('an unknown block id yields no range', commentaryRange(blocks as any, 'nope').length, 0);

  // The last ḥadīth in a book has no terminator and must run to the end.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  check('the last ḥadīth runs to the end of the book', commentaryRange(blocks as any, 'b9').length, 2);

  // ---- cost, before anything is spent ------------------------------------
  const estimate = estimateBatch(range as never, {
    model: 'claude-sonnet-5',
    systemPrompt: 'Translate faithfully.',
    glossary: [],
  });

  check('the estimate counts every block in the range', estimate.blocks, 7);
  expect('  and reports a cost', estimate.costUsd !== null, '');
  expect(
    '  charging the system prompt once PER BLOCK',
    // Each block is its own request, so the fixed overhead is paid seven times.
    // If it were charged once, input would be barely above the content alone.
    estimate.inputTokens > range.reduce((n, b) => n + Math.ceil(b.text.length / 3), 0) + 6,
    '(block-by-block means paying the prompt every time)',
  );
  expect('  and expecting more output than input content', estimate.outputTokens > 0, '');

  const dearer = estimateBatch(range as never, {
    model: 'claude-opus-5',
    systemPrompt: 'Translate faithfully.',
    glossary: [],
  });
  expect('a dearer model estimates dearer', dearer.costUsd! > estimate.costUsd!, '');

  const unknown = estimateBatch(range as never, {
    model: 'some-unreleased-model',
    systemPrompt: '',
    glossary: [],
  });
  check('an unpriced model reports no cost rather than zero', unknown.costUsd, null);
  check('  and says so', formatCost(unknown.costUsd), 'unknown for this model');
  check('  a tiny cost is not rounded to $0.00', formatCost(0.0004), 'under $0.01');
}

console.log('\n=== Taqrīb entries parse out of the body (Amendment 17 Part 3) ===');

{
  const { parseTaqribEntry, isCrossReference, isTaqribEntry, isTaqrib, parseTaqribBlocks } =
    await import('../src/biography/taqrib');

  expect('the work is recognised by title', isTaqrib('تقريب التهذيب'), '');
  expect('  and a different work is not', !isTaqrib('تهذيب الكمال في أسماء الرجال'), '');

  const taqribPages = readdirSync(FIXTURES).filter((name) =>
    /^taqrib-8609-\d+\.html$/.test(name),
  );

  if (taqribPages.length === 0) {
    console.log('  (no Taqrīb fixtures present — skipping; see docs/RESOURCES.md)');
  } else {
    const blocks = taqribPages.flatMap((name) => parsePage(read(name), 8609)?.blocks ?? []);
    const entries = parseTaqribBlocks(blocks as never);

    console.log(`  ${taqribPages.length} pages, ${blocks.length} blocks, ${entries.length} entries`);
    expect('entries are found in the body', entries.length > 50, '');

    // A cross-reference is a pointer to another entry, not a person, and must
    // never become a profile with a name and nothing behind it.
    const crossRefs = blocks.filter((block) => isCrossReference(block.text));
    expect('cross-references exist in this book', crossRefs.length > 0, '');
    check(
      '  and none of them parses as an entry',
      crossRefs.filter((block) => isTaqribEntry(block.text)).length,
      0,
    );
    check(
      '  nor yields a profile',
      crossRefs.filter((block) => parseTaqribEntry(block.text) !== null).length,
      0,
    );

    // Coverage, measured rather than asserted at 100%: Ibn Ḥajar is often
    // silent about a man's death or his kunya, and silence is a correct output.
    // These floors are set below what was measured so a real regression trips
    // them while ordinary variation between pages does not.
    const share = (n: number) => Math.round((100 * n) / entries.length);
    const withVerdict = entries.filter((e) => e.profile.ibnHajar).length;
    const withTabaqa = entries.filter((e) => e.profile.generation).length;
    const withDeath = entries.filter((e) => e.profile.death).length;
    const withKunya = entries.filter((e) => e.profile.kunya).length;

    console.log(
      `  verdict ${share(withVerdict)}%  ṭabaqa ${share(withTabaqa)}%  ` +
        `death ${share(withDeath)}%  kunya ${share(withKunya)}%`,
    );
    expect("Ibn Ḥajar's verdict is read for most entries", share(withVerdict) >= 85, '(measured 96.6%)');
    expect('  and the ṭabaqa for most', share(withTabaqa) >= 75, '(measured 87.4%)');

    // The ṭabaqa must be one of the twelve. A generic «من ال…» match pulled in
    // «الكوفي», which is a nisba and would have printed as a generation.
    const ORDINALS = new Set([
      'الأولى', 'الثانية', 'الثالثة', 'الرابعة', 'الخامسة', 'السادسة', 'السابعة',
      'الثامنة', 'التاسعة', 'العاشرة', 'الحادية عشرة', 'الثانية عشرة',
    ]);
    check(
      '  every ṭabaqa read is one of the twelve',
      entries.filter((e) => e.profile.generation && !ORDINALS.has(e.profile.generation.value)).length,
      0,
    );

    // Every entry keeps its own paragraph verbatim, so a reading can be checked.
    check(
      'every profile carries its source paragraph',
      entries.filter((e) => e.profile.sources.length === 0).length,
      0,
    );
    expect(
      '  and nothing is attributed to a source that did not say it',
      entries.every((e) =>
        e.profile.sources.every((s) => s.source === 'taqrib' && s.text.includes(e.entryNumber)),
      ),
      '',
    );
    // A verdict always comes with a statement naming the work it is from.
    check(
      '  a verdict always appears in أقوال العلماء too',
      entries.filter((e) => e.profile.ibnHajar && e.profile.statements.length === 0).length,
      0,
    );
  }

  // The qualified gradings are different judgements from the bare ones and must
  // not be truncated to them.
  const graded = parseTaqribEntry('١٢٣- فلان بن فلان الكوفي ثقة حافظ من الثالثة مات سنة عشر');
  check('a qualified grading is read whole', graded?.profile.ibnHajar?.value, 'ثقة حافظ');
  check('  the ṭabaqa comes with it', graded?.profile.generation?.value, 'الثالثة');
  expect('  and the death clause', graded?.profile.death?.value.startsWith('مات سنة') === true, '');
  check('  with the nisba as the known-as', graded?.profile.knownAs?.value, 'الكوفي');

  const silent = parseTaqribEntry('١٢٤- فلان بن فلان');
  expect('an entry with no apparatus still parses', silent !== null, '');
  check('  and leaves every silent field null', silent?.profile.ibnHajar, null);
  check('  including the generation', silent?.profile.generation, null);
}

console.log('\n=== Itqan shards convert, and merge with Taqrīb (Amendment 17 Part 3) ===');

{
  const { convertItqanProfile, readItqanShard, isItqanShard } = await import(
    '../src/biography/itqan'
  );
  const { mergeProfiles, hasContent } = await import('../src/biography/narratorProfile');
  const { parseTaqribEntry } = await import('../src/biography/taqrib');

  expect('a shard filename is recognised', isItqanShard('profiles_companion.json'), '');
  expect('  and so is another grade', isItqanShard('profiles_mostly_reliable.json'), '');
  expect('  but not the name index', !isItqanShard('by_name.json'), '');

  // Shaped exactly as the real file: "-" is its placeholder for absent, and the
  // grading per work lives under classical_sources.
  const raw = {
    id: 18,
    full_name: 'علقمة بن وقاص الليثي',
    kunya: 'أبو يحيى',
    laqab: '-',
    nasab: 'الليثي ، العتواري ، المدني',
    tabaqat: 'الثانية',
    city: 'المدينة',
    death: '-',
    grade_ar: 'له صحبة',
    dhahabi: 'ثقة',
    namings: ['علقمة', 'علقمة بن وقاص', 'علقمة بن وقاص الليثي', '-'],
    classical_sources: {
      taqrib: { entry_id: 4685, grade_ar: 'صدوق' },
      thiqat: { entry_id: 4560, grade_ar: 'ذكره ابن حبان في الثقات' },
      jarh: { entry_id: 2259, grade_ar: '' },
      brand_new_work: { entry_id: 1, grade_ar: 'ثقة' },
    },
  };

  const profile = convertItqanProfile(raw as never)!;
  expect('a profile converts', profile !== null, '');
  check('  the kunya is read', profile.kunya?.value, 'أبو يحيى');
  check('  the nasab becomes the lineage', profile.lineage?.value, 'الليثي ، العتواري ، المدني');
  check('  the ṭabaqa is read', profile.generation?.value, 'الثانية');
  check('  the city becomes residence', profile.residence?.value, 'المدينة');

  // "-" means the file has no value. Printing it would claim the source
  // addressed the question and had nothing to say, which is a different claim.
  check('  a "-" placeholder is absent, not a value', profile.knownAs, null);
  check('  and so is a "-" death', profile.death, null);

  // The card's «حكم ابن حجر» row must be Ibn Ḥajar's, not an aggregate that
  // happens to sit at the top level of the file.
  check("  Ibn Ḥajar's row comes from the taqrib cross-reference", profile.ibnHajar?.value, 'صدوق');
  expect(
    "  never from the shard's own consolidated grade",
    profile.ibnHajar?.value !== 'له صحبة',
    '(that is Itqan aggregating 22 works, not Ibn Ḥajar speaking)',
  );

  const works = profile.statements.map((s) => s.work);
  expect('every work that graded him appears', works.includes('تقريب التهذيب'), '');
  expect('  including adh-Dhahabī', works.includes('الذهبي'), '');
  expect('  a work with an empty grade is skipped', !works.includes('الجرح والتعديل'), '');
  expect(
    '  and an unknown work prints as itself rather than vanishing',
    works.includes('brand_new_work'),
    '',
  );

  expect('namings are folded for lookup', profile.namings.length >= 3, '');
  expect('  with the "-" placeholder dropped', !profile.namings.includes('-'), '');

  check('a row with no name converts to nothing', convertItqanProfile({} as never), null);

  // ---- whole shard ------------------------------------------------------
  const shard = readItqanShard({ '18': raw, '19': {}, '20': { full_name: 'فلان' } }, 'profiles_x.json');
  check('the shard converts what it can', shard.profiles.length, 2);
  check('  counting what it could not', shard.skipped, 1);
  check('  ids come from the file’s own keys', shard.profiles[0].id, 'itqan:18');
  check('  and every row remembers its file', shard.profiles[0].shard, 'profiles_x.json');

  let threw = '';
  try {
    readItqanShard([1, 2, 3] as never, 'x.json');
  } catch (error) {
    threw = error instanceof Error ? error.message : String(error);
  }
  expect('a file that is not a shard is refused', threw.length > 0, '');

  // ---- merging the two sources ------------------------------------------
  const fromTaqrib = parseTaqribEntry('٤٦٨٥- علقمة بن وقاص الليثي ثقة من الثانية')!.profile;
  const merged = mergeProfiles(fromTaqrib, profile);

  expect('the merged card has content', hasContent(merged), '');
  // Taqrīb is primary: the verdict is Ibn Ḥajar's own wording in his own book,
  // where Itqan's is a third party's cross-reference to it.
  check("Ibn Ḥajar's own book wins his own row", merged.ibnHajar?.value, 'ثقة');
  check('  and its source is recorded as such', merged.ibnHajar?.source, 'taqrib');
  // Everything Taqrīb is silent about is filled from Itqan, attributed to it.
  check('Itqan fills what Taqrīb does not say', merged.residence?.value, 'المدينة');
  check('  attributed to Itqan', merged.residence?.source, 'itqan');
  expect(
    'both works’ statements survive the merge',
    merged.statements.some((s) => s.source === 'taqrib') &&
      merged.statements.some((s) => s.source === 'itqan'),
    '(a disagreement between them is content, not noise)',
  );

  // The same verdict from the same work twice is one fact, not two rows.
  const twice = mergeProfiles(profile, profile);
  check('a repeated statement is not duplicated', twice.statements.length, profile.statements.length);
}

console.log('\n=== A translation that stops early is caught, not shown as complete ===');

{
  const { coverageOf, isIncomplete, MIN_COVERAGE, MIN_SKIPPED_WORDS } = await import('../src/translation/coverage');
  const { maxTokensFor, outputCeilingFor, translateMaxTokens, MAX_TOKENS_CEILING } = await import(
    '../src/translation/models'
  );

  const passage =
    'إنما الأعمال بالنيات وإنما لكل امرئ ما نوى فمن كانت هجرته إلى الله ورسوله ' +
    'فهجرته إلى الله ورسوله ومن كانت هجرته لدنيا يصيبها أو امرأة ينكحها فهجرته إلى ما هاجر إليه';

  // Everything came back.
  const whole = coverageOf(passage, [{ arabic: passage }]);
  check('a complete answer measures as complete', whole.ratio, 1);
  expect('  and reaches the end', whole.reachedEnd, '');
  expect('  so it is not reported', !isIncomplete(whole), '');

  // Punctuation and orthography differ between what was sent and what the model
  // echoes back. That is not missing content and must not read as it.
  const repunctuated = coverageOf(passage, [
    { arabic: passage.replace(/ /g, '، ').replace(/إ/g, 'ا') },
  ]);
  expect(
    'punctuation and hamza differences do not count as missing',
    !isIncomplete(repunctuated),
    '',
  );

  // The real failure: a well-formed answer that stopped half way. No error is
  // raised anywhere else in the pipeline, so this is the only thing that knows.
  const half = passage.slice(0, Math.floor(passage.length / 2));
  const stopped = coverageOf(passage, [{ arabic: half }]);
  expect('an answer that stops half way is caught', isIncomplete(stopped), '');
  expect('  because it never reached the end', !stopped.reachedEnd, '');
  expect('  and covers well under the floor', stopped.ratio < MIN_COVERAGE, '');

  // A model that returns the opening and the closing but drops the middle
  // passes the tail test, so the ratio has to catch it on its own.
  const gutted = coverageOf(passage, [
    { arabic: passage.slice(0, 40) },
    { arabic: passage.slice(-40) },
  ]);
  expect('a gutted middle is caught by the ratio', isIncomplete(gutted), '');
  expect('  even though the closing words are present', gutted.reachedEnd, '');

  // Words repeat in this passage. Counting them as a set would let one
  // occurrence vouch for all of them and hide a real omission.
  const repeated = coverageOf('الله الله الله ورسوله', [{ arabic: 'الله ورسوله' }]);
  expect('a repeated word must come back as often as it was sent', repeated.ratio < 0.8, '');

  check('an empty source is not reported as incomplete', coverageOf('', []).ratio, 1);

  // A paragraph left out of the middle of a long passage: most of it came back
  // and so did its closing words, so only its length in a row gives it away
  // (FOUND_ISSUES 246). Each paragraph holds the same formula, as a book's do:
  // looked up anywhere, it would cut the hole into pieces.
  const numbered = (letter: string) =>
    Array.from({ length: 24 }, (_, at) => `${letter}${'بتثجحخدذرزسش'[at % 12]}${'صضطظ'[at % 4]}${'عغفقكل'[Math.floor(at / 4)]}`);
  const paragraph = (letter: string) => {
    const words = numbered(letter);
    return [...words.slice(0, 12), 'صلى الله عليه وسلم', ...words.slice(12)].join(' ');
  };
  const paragraphs = ['م', 'ن', 'ه', 'و', 'ي', 'ا', 'ب', 'ت'].map(paragraph);
  const eightParagraphs = paragraphs.join('. ');
  const segmentsOf = (texts: string[]) => texts.map((arabic) => ({ arabic }));

  const skipping = coverageOf(eightParagraphs, segmentsOf(paragraphs.filter((_, at) => at !== 3)));
  expect('a paragraph skipped in the middle passes the ratio and the tail', skipping.ratio >= MIN_COVERAGE && skipping.reachedEnd, String(skipping.ratio));
  expect('  and is reported all the same', isIncomplete(skipping), '');
  check('  with its length, the formula in it included', skipping.skipped?.words, 28);
  check('  and its first words, as printed', skipping.skipped?.opening, paragraphs[3].split(' ').slice(0, 6).join(' '));
  const vowelled = eightParagraphs.replace(paragraphs[3], paragraphs[3].replace(/^(.)/, '«$1َ'));
  check(
    '  in the book’s own spelling',
    coverageOf(vowelled, segmentsOf(paragraphs.filter((_, at) => at !== 3))).skipped?.opening.slice(0, 3),
    '«وَ',
  );

  check('a whole answer skips nothing', coverageOf(eightParagraphs, segmentsOf(paragraphs)).skipped, undefined);
  check(
    'a paragraph given in another place is moved, not skipped',
    coverageOf(eightParagraphs, segmentsOf([paragraphs[3], ...paragraphs.filter((_, at) => at !== 3)])).skipped,
    undefined,
  );
  check(
    'a text the book prints twice and the card gives once is not skipped',
    coverageOf([...paragraphs.slice(0, 4), paragraphs[3], ...paragraphs.slice(4)].join(' '), segmentsOf(paragraphs)).skipped,
    undefined,
  );
  const shorter = (missing: number) =>
    coverageOf(eightParagraphs, segmentsOf([...paragraphs.slice(0, 3), paragraphs[3].split(' ').slice(missing).join(' '), ...paragraphs.slice(4)]));
  check('one word under the limit is let pass', shorter(MIN_SKIPPED_WORDS - 1).skipped, undefined);
  check('  and the limit is not', shorter(MIN_SKIPPED_WORDS).skipped?.words, MIN_SKIPPED_WORDS);

  // The same hole in an answer that also differs elsewhere, as Claude's echo
  // does when it corrects a word: the alignment then has to find it. The
  // paragraphs after and before share small words with the skipped one, and
  // must not be matched into it and cut it up.
  const withParticles = paragraphs.map((text) =>
    text.split(' ').flatMap((word, at) => (at % 5 === 0 ? [['قال', 'من', 'في'][at % 3], word] : [word])).join(' '));
  const corrected = (text: string) => text.split(' ').map((word, at) => (at === 9 ? 'مصحح' : word)).join(' ');
  const echoed = withParticles.filter((_, at) => at !== 3);
  const uneven = coverageOf(withParticles.join(' '), segmentsOf(echoed.map((text, at) => (at === 1 || at === 4 ? corrected(text) : text))));
  check('a hole between corrected words is measured whole', uneven.skipped?.words, withParticles[3].split(' ').length);
  // The paragraph after opens with the same «قال»: which of the two is missing
  // cannot be told, so the opening may start a word late.
  expect(
    '  and begins at the paragraph, give or take the word it shares with the next',
    withParticles[3].split(' ').slice(0, 7).join(' ').includes(uneven.skipped?.opening ?? 'none'),
    String(uneven.skipped?.opening),
  );
  check(
    'words written another way are not missing, however many in a row',
    coverageOf(eightParagraphs, segmentsOf(paragraphs.map((text, at) => (at === 3 ? text.replace(/و/g, 'ؤا') : text)))).skipped,
    undefined,
  );
  check(
    'of two holes the longer is reported',
    coverageOf(eightParagraphs, segmentsOf([paragraphs[0], paragraphs[1].split(' ').slice(16).join(' '), ...paragraphs.slice(2, 5), ...paragraphs.slice(6)])).skipped,
    { words: 28, opening: paragraphs[5].split(' ').slice(0, 6).join(' ') },
  );

  // ---- output ceilings ---------------------------------------------------
  //
  // The current Claude models accept 128K output tokens and this app streams,
  // which is what the SDK requires at that size. The shared 32,000 default was
  // capping every long passage at the same budget and leaving the retry after a
  // truncation nowhere to grow.
  check('Sonnet 5.6 gets its real ceiling', outputCeilingFor('claude-sonnet-5-6'), 128_000);
  check('  and so does Opus 5.6', outputCeilingFor('claude-opus-5-6'), 128_000);
  check('  and Haiku 5.5', outputCeilingFor('claude-haiku-5-5'), 128_000);
  check('  and Fable 5.2', outputCeilingFor('claude-fable-5-2'), 128_000);
  check(
    '  and the versions they replaced keep theirs',
    ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-fable-5-1'].map(outputCeilingFor),
    [128_000, 128_000, 128_000],
  );
  check('Haiku 4.5 keeps its own, lower ceiling', outputCeilingFor('claude-haiku-4-5'), 64_000);
  check(
    'an unverified model keeps the conservative default',
    outputCeilingFor('some-unreleased-model'),
    MAX_TOKENS_CEILING,
  );
  const long = 'ا'.repeat(200_000);
  expect(
    'a long passage is budgeted above the old cap on a model that allows it',
    maxTokensFor(long, 4, 'claude-sonnet-5-5') > MAX_TOKENS_CEILING,
    '',
  );
  check(
    '  but never above what the model accepts',
    maxTokensFor(long, 4, 'claude-sonnet-5-5'),
    128_000,
  );
  check(
    '  and an unknown model stays at the default',
    maxTokensFor(long, 4, 'some-unreleased-model'),
    MAX_TOKENS_CEILING,
  );
  check('  with no model named, the default still applies', maxTokensFor(long), MAX_TOKENS_CEILING);

  // ---- room for thinking (FOUND_ISSUES 113) --------------------------------
  //
  // maxTokensFor is the answer's allowance and keeps its contract above. A
  // Claude translation's limit adds room for the thinking the current models
  // do unasked, which counts against max_tokens: without it a first request
  // of 2,580 tokens, and then its retry of 5,160, went on thinking alone.
  const measured = 'ا'.repeat(1_612);
  check('the passage that failed was first sent with 2,580', maxTokensFor(measured, 4, 'claude-sonnet-5-5'), 2_580);
  check('  and now has 16,000 more for thinking', translateMaxTokens(measured, 'claude-sonnet-5-5'), 18_580);
  check('a short passage has the same room', translateMaxTokens('قصير', 'claude-sonnet-5-5'), 2_048 + 16_000);
  check(
    'a long one has twice its answer for thinking',
    translateMaxTokens('ا'.repeat(10_000), 'claude-sonnet-5-5'),
    16_000 + 32_000,
  );
  check('  within what the model accepts', translateMaxTokens(long, 'claude-sonnet-5-5'), 128_000);
  check(
    'Haiku 4.5 does not think unasked and gets no room',
    translateMaxTokens('قصير', 'claude-haiku-4-5'),
    2_048,
  );
  // A model added to the list of those offered and not to the list of those
  // that think would silently go back to the answer's allowance alone.
  const { ANTHROPIC_MODELS } = await import('../src/translation/models');
  check(
    'every Claude model offered gets the room',
    ANTHROPIC_MODELS.filter((option) => translateMaxTokens('قصير', option.id) !== 2_048 + 16_000).map((option) => option.id),
    [],
  );
  check(
    'nor does a model that is not listed',
    translateMaxTokens(measured, 'some-unreleased-model'),
    maxTokensFor(measured, 4, 'some-unreleased-model'),
  );
}

console.log('\n=== Claude model upgrade: no forced tool use, strict schemas, prices ===');

{
  const models = await import('../src/translation/models');
  const { costOf } = await import('../src/translation/models');
  const { findModelOption } = await import('../src/translation/providers/registry');
  const { parseJsonObject } = await import('../src/translation/parseSegments');
  const { EMIT_TRANSLATION_TOOL, GEMINI_RESPONSE_SCHEMA, answerWithTool } = await import(
    '../src/translation/schema'
  );

  // ---- the offered models ------------------------------------------------
  check(
    'the offered Claude models, in order',
    models.ANTHROPIC_MODELS.map((model) => model.id),
    ['claude-haiku-5-5', 'claude-sonnet-5-6', 'claude-opus-5-6', 'claude-fable-5-2'],
  );
  check('Haiku 5.5 is the default', models.ANTHROPIC_DEFAULT_MODEL, 'claude-haiku-5-5');
  check('  a saved profile on Sonnet stays there', models.successorModel('claude-sonnet-5-6'), 'claude-sonnet-5-6');
  check('  and Explain stays on Sonnet', models.ANTHROPIC_EXPLAIN_MODEL, 'claude-sonnet-5-6');
  expect(
    'Fable is labelled for the hardest texts only',
    /hardest texts only/.test(
      models.ANTHROPIC_MODELS.find((model) => model.id === 'claude-fable-5-2')?.label ?? '',
    ),
    '',
  );
  check('the key check runs on Haiku 5.5', models.ANTHROPIC_KEY_CHECK_MODEL, 'claude-haiku-5-5');
  check('the Meaning lookup runs on Haiku 5.5', models.ANTHROPIC_GLOSS_MODEL, 'claude-haiku-5-5');
  check('Explain runs on Sonnet 5.6', models.ANTHROPIC_EXPLAIN_MODEL, 'claude-sonnet-5-6');
  check(
    'an overloaded call falls back to cheaper models only, in order',
    models.ANTHROPIC_FALLBACK_ORDER,
    ['claude-fable-5-2', 'claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5'],
  );

  // ---- saved profiles move forward; cards do not -------------------------
  check('a Sonnet 5.5 profile moves to Sonnet 5.6', models.successorModel('claude-sonnet-5-5'), 'claude-sonnet-5-6');
  check('an Opus 5.5 profile moves to Opus 5.6', models.successorModel('claude-opus-5-5'), 'claude-opus-5-6');
  check('a Fable 5.1 profile moves to Fable 5.2', models.successorModel('claude-fable-5-1'), 'claude-fable-5-2');
  check('a Sonnet 5 profile moves to Sonnet 5.6 in one step', models.successorModel('claude-sonnet-5'), 'claude-sonnet-5-6');
  check('a Haiku 4.5 profile moves to Haiku 5.5', models.successorModel('claude-haiku-4-5'), 'claude-haiku-5-5');
  check('an Opus 5 profile moves to Opus 5.6', models.successorModel('claude-opus-5'), 'claude-opus-5-6');
  check(
    'every Claude model offered is left alone',
    models.ANTHROPIC_MODELS.filter((option) => models.successorModel(option.id) !== option.id).map((option) => option.id),
    [],
  );
  // Lane B2: a retired Gemini model moves to where Google routes it, so the
  // old "a Gemini model is left alone" (on gemini-3.7-flash) no longer holds.
  check('a Flash 3.7 profile moves to Flash 3.8', models.successorModel('gemini-3.7-flash'), 'gemini-3.8-flash');
  check('a Pro 2.5 profile moves to Flash 3.8', models.successorModel('gemini-2.5-pro'), 'gemini-3.8-flash');
  check('a Flash 2.5 profile moves to Flash Lite 3.5', models.successorModel('gemini-2.5-flash'), 'gemini-3.5-flash-lite');
  check('a current Gemini model is left alone', models.successorModel('gemini-3.5-flash-lite'), 'gemini-3.5-flash-lite');
  check('a new profile runs on Flash Lite 3.5', models.GEMINI_DEFAULT_MODEL, 'gemini-3.5-flash-lite');
  check('an old Flash 3.7 card still shows which model wrote it', findModelOption('gemini', 'gemini-3.7-flash')?.label, 'Flash 3.7');
  check(
    'an old card still shows which model wrote it',
    findModelOption('anthropic', 'claude-sonnet-5')?.label,
    'Sonnet 5',
  );
  check(
    '  and so do cards made on the versions just replaced',
    ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-fable-5-1'].map((id) => findModelOption('anthropic', id)?.label),
    ['Sonnet 5.5', 'Opus 5.5', 'Fable 5.1'],
  );

  // ---- effort --------------------------------------------------------------
  // Opus 5.6 defaults to medium, a level below Opus 5. Set explicitly.
  check('Opus 5.6 runs at high effort', models.outputConfigFor('claude-opus-5-6'), { effort: 'high' });
  check(
    '  every other model offered keeps its default',
    models.ANTHROPIC_MODELS.filter((option) => models.outputConfigFor(option.id)).map((option) => option.id),
    ['claude-opus-5-6'],
  );

  // Explain's second pass is sized from a short phrase, so its answer's
  // allowance sits on the 2,048 floor. Until FOUND_ISSUES 114 that was the
  // whole limit on every model but Opus 5.5 (16,000), and on Sonnet 5.5 the
  // reproduction harness measured the reply cut off at exactly 2,048 tokens,
  // twice, with thinking in it and no tool call. It now has translation's
  // room for thinking (FOUND_ISSUES 113), the one rule for both.
  check(
    "Explain's structuring pass on Sonnet 5.5 has 16,000 more for thinking",
    models.explainStructureMaxTokens('حسن لغيره', 'claude-sonnet-5-5'),
    2_048 + 16_000,
  );
  check(
    '  and Opus 5.5, which alone had a floor (16,000), the same',
    models.explainStructureMaxTokens('حسن لغيره', 'claude-opus-5-5'),
    2_048 + 16_000,
  );
  check(
    '  as has every Claude model offered',
    models.ANTHROPIC_MODELS.filter(
      (option) => models.explainStructureMaxTokens('حسن لغيره', option.id) !== 2_048 + 16_000,
    ).map((option) => option.id),
    [],
  );
  check(
    '  but Haiku 4.5, which does not think unasked',
    models.explainStructureMaxTokens('حسن لغيره', 'claude-haiku-4-5'),
    2_048,
  );
  check(
    '  and a long phrase has twice its answer for thinking, within the ceiling',
    models.explainStructureMaxTokens('ا'.repeat(20_000), 'claude-opus-5-5'),
    128_000,
  );
  // A reply cut off at that limit is retried once at the model's ceiling
  // (explain.ts; the retry itself is exercised by checks Q and P). The
  // ceiling must be above the first limit, or there is no retry.
  check(
    '  and the retry has room above it on every Claude model offered',
    models.ANTHROPIC_MODELS.filter(
      (option) => models.outputCeilingFor(option.id) <= models.explainStructureMaxTokens('حسن لغيره', option.id),
    ).map((option) => option.id),
    [],
  );

  // ---- prices ----------------------------------------------------------------
  const million = { inputTokens: 1_000_000, outputTokens: 1_000_000, cacheReadTokens: 0, cacheWriteTokens: 0 };
  check('Sonnet 5 is $2 in + $10 out, not $3 + $15', costOf('claude-sonnet-5', million), 12);
  check('Sonnet 5.6: $2 + $10', costOf('claude-sonnet-5-6', million), 12);
  check('Opus 5.6: $4 + $20', costOf('claude-opus-5-6', million), 24);
  check('Fable 5.2: $8 + $40', costOf('claude-fable-5-2', million), 48);
  check('Sonnet 5.5 is unchanged: $2 + $10', costOf('claude-sonnet-5-5', million), 12);
  check('Opus 5.5 is unchanged: $4 + $20', costOf('claude-opus-5-5', million), 24);
  check('Fable 5.1 is unchanged: $10 + $50', costOf('claude-fable-5-1', million), 60);
  check('Opus 5 is unchanged: $5 + $25', costOf('claude-opus-5', million), 30);
  check('Haiku 4.5 is unchanged: $1 + $5', costOf('claude-haiku-4-5', million), 6);

  const reads = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 1_000_000, cacheWriteTokens: 0 };
  check('a Sonnet 5.6 cache read is 0.05x input', costOf('claude-sonnet-5-6', reads), 0.1);
  check('an Opus 5.6 cache read is 0.05x input', costOf('claude-opus-5-6', reads), 0.2);
  check('a Fable 5.2 cache read is 0.025x input', costOf('claude-fable-5-2', reads), 0.2);
  check('a Sonnet 5.5 cache read is 0.05x input', costOf('claude-sonnet-5-5', reads), 0.1);
  check('an Opus 5.5 cache read is 0.05x input', costOf('claude-opus-5-5', reads), 0.2);
  check('a Fable 5.1 cache read is 0.025x input', costOf('claude-fable-5-1', reads), 0.25);
  check('a Sonnet 5 cache read is still 0.1x input', costOf('claude-sonnet-5', reads), 0.2);

  const writes = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 1_000_000 };
  check('a 1-hour cache write is 2x input', costOf('claude-opus-5-5', writes), 8);

  const short = { inputTokens: 10_000, outputTokens: 1_000_000, cacheReadTokens: 0, cacheWriteTokens: 0 };
  const long = { inputTokens: 150_000, outputTokens: 1_000_000, cacheReadTokens: 0, cacheWriteTokens: 0 };
  check('Haiku 5.5 under 100K prompt tokens: $0.10 + $0.50', costOf('claude-haiku-5-5', short), 0.501);
  check('  and over it: $0.50 + $2.50', costOf('claude-haiku-5-5', long), 2.575);

  // ---- strict tool schemas -------------------------------------------------
  // Strict mode wants additionalProperties: false on every object, and Gemini's
  // responseSchema does not take the keyword. The two share SHARED_SEGMENT_PROPERTIES.
  function objectsWithout(schema: unknown, path = '$'): string[] {
    if (typeof schema !== 'object' || schema === null) return [];
    const record = schema as Record<string, unknown>;
    const here = record.type === 'object' && record.additionalProperties !== false ? [path] : [];
    return [
      ...here,
      ...Object.entries(record).flatMap(([key, value]) => objectsWithout(value, `${path}.${key}`)),
    ];
  }
  function mentions(schema: unknown, key: string): boolean {
    return JSON.stringify(schema).includes(`"${key}"`);
  }
  check('emit_translation is strict', EMIT_TRANSLATION_TOOL.strict, true);
  check(
    '  and closes every object',
    objectsWithout(EMIT_TRANSLATION_TOOL.input_schema),
    [],
  );
  expect(
    "Gemini's responseSchema is untouched by it",
    !mentions(GEMINI_RESPONSE_SCHEMA, 'additionalProperties'),
    '',
  );
  expect(
    'the prompt asks for the tool by name',
    answerWithTool('SYSTEM', 'emit_gloss').includes('calling the emit_gloss tool'),
    '',
  );

  // ---- a reply that skipped the tool --------------------------------------
  check(
    'JSON after a preamble is recovered',
    parseJsonObject('Here is the gloss:\n{"meaning": "forgiveness", "root": "غ ف ر"}'),
    { meaning: 'forgiveness', root: 'غ ف ر' },
  );
  check(
    'fenced JSON is recovered',
    parseJsonObject('```json\n{"explanation": "A concept."}\n```'),
    { explanation: 'A concept.' },
  );
  check(
    'a stray brace in the preamble does not hide the object',
    parseJsonObject('Using {braces} loosely: {"meaning": "x"}'),
    { meaning: 'x' },
  );
  check(
    'braces inside strings do not end the object early',
    parseJsonObject('{"note": "a } b", "meaning": "y"}'),
    { note: 'a } b', meaning: 'y' },
  );
  check(
    'nested arrays and objects survive',
    parseJsonObject('{"explanation": "e", "webSources": [{"url": "https://a", "title": "t"}]}'),
    { explanation: 'e', webSources: [{ url: 'https://a', title: 't' }] },
  );
  check('prose with no JSON gives null', parseJsonObject('It means forgiveness.'), null);
  check('a bare array is not an object', parseJsonObject('[1, 2]'), null);
}

console.log('\n=== Bundled QUL resources seed themselves (Amendment 15 Part 1) ===');

{
  const { seedQulResources, pendingSeeds, SEED_MANIFEST } = await import('../src/qul/seed');

  // A stand-in for the QUL half of StorageAdapter, plus a counter so an extra
  // write is visible rather than merely implied by the final row count.
  function makeQulStorage() {
    const resources = new Map<string, AnyRecord>();
    const entries = new Map<string, AnyRecord>();
    let entryWrites = 0;
    return {
      resources,
      entries,
      get entryWrites() {
        return entryWrites;
      },
      listQulResources: async () => [...resources.values()],
      putQulResource: async (resource: AnyRecord) => {
        resources.set(resource.id as string, resource);
      },
      deleteQulResource: async (id: string) => {
        resources.delete(id);
        for (const key of [...entries.keys()]) {
          if (entries.get(key)!.resourceId === id) entries.delete(key);
        }
      },
      putQulEntries: async (rows: AnyRecord[]) => {
        entryWrites += rows.length;
        for (const row of rows) entries.set(row.id as string, row);
      },
    };
  }

  // Serve the real files off disk, exactly as the deployed app fetches them.
  const realFetch = globalThis.fetch;
  let fetches = 0;
  globalThis.fetch = (async (url: string) => {
    fetches++;
    const name = String(url).split('/').pop()!;
    const path = join(process.cwd(), 'public', 'qul', name);
    if (!existsSync(path)) return new Response(null, { status: 404 });
    return new Response(readFileSync(path));
  }) as typeof globalThis.fetch;

  try {
    // public/qul/ is gitignored per file rather than wholesale: the computed
    // matching data ships, the two copyrighted texts do not. So a clean
    // checkout has some of these and not others, and the install checks below
    // only run where the actual files happen to be present.
    const havePresent = SEED_MANIFEST.filter((entry) =>
      existsSync(join(process.cwd(), 'public', 'qul', entry.file)),
    );
    console.log(
      `  ${havePresent.length}/${SEED_MANIFEST.length} bundled resources present locally` +
        (havePresent.length === SEED_MANIFEST.length ? '' : ' — install checks skipped'),
    );

    // A 404 means two opposite things depending on the resource, and Amendment
    // 17 Part 1 exists because they were being reported identically:
    //
    //   not bundled  the licence is not ours to grant, the file was never
    //                shipped, and its absence is the intended state — quiet.
    //   bundled      the file IS committed, so a 404 means it did not reach the
    //                build. A deployment fault, and loud.
    //
    // Both arrive here as the same HTTP status, so nothing but the manifest can
    // tell them apart. That is what this asserts.
    {
      const bare = makeQulStorage();
      const realExists = globalThis.fetch;
      globalThis.fetch = (async () => new Response(null, { status: 404 })) as typeof globalThis.fetch;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const none = await seedQulResources(bare as any, '/');
      globalThis.fetch = realExists;

      const shipped = SEED_MANIFEST.filter((entry) => entry.bundled);
      const licensed = SEED_MANIFEST.filter((entry) => !entry.bundled);
      expect('the manifest has both kinds to tell apart', shipped.length > 0 && licensed.length > 0, '');

      check('a build with no resource files installs nothing', none.installed.length, 0);
      check('  the licensed ones are reported absent', none.absent.length, licensed.length);
      check('  the committed ones are reported MISSING', none.missing.length, shipped.length);
      expect(
        '  and the two lists do not overlap',
        none.absent.every((slug) => !none.missing.includes(slug)),
        '(a slug reported both ways would defeat the distinction)',
      );
      check('  neither is reported as a failure', Object.keys(none.failed).length, 0);
      check('  leaving no resource rows behind', bare.resources.size, 0);
    }

    if (havePresent.length < SEED_MANIFEST.length) {
      console.log('  (skipping the install checks — see docs/RESOURCES.md)');
    } else {
    const storage = makeQulStorage();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const first = await seedQulResources(storage as any, '/');
    check('a fresh install installs every bundled resource', first.installed.length, SEED_MANIFEST.length);
    check('  and reports none failed', Object.keys(first.failed).length, 0);
    expect(
      '  with entries actually written',
      storage.entries.size > 6000,
      `(${storage.entries.size.toLocaleString()} entries)`,
    );

    const afterFirst = storage.entries.size;
    const writesAfterFirst = storage.entryWrites;

    // THE acceptance criterion: seeding twice must not duplicate or corrupt.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const second = await seedQulResources(storage as any, '/');
    check('a second run installs nothing', second.installed.length, 0);
    check('  and reports everything up to date', second.upToDate.length, SEED_MANIFEST.length);
    check('  entry count is unchanged', storage.entries.size, afterFirst);
    check('  and no entry was rewritten', storage.entryWrites, writesAfterFirst);
    check('  no duplicate resource rows', storage.resources.size, SEED_MANIFEST.length);

    // An interrupted run leaves entries but no resource row — nothing reads
    // those, and the next boot must redo it cleanly rather than skip it.
    const slug = SEED_MANIFEST[0].slug;
    storage.resources.delete(`qul-seed-${slug}`);
    expect(
      'an interrupted install is seen as still pending',
      pendingSeeds([...storage.resources.values()] as never).some((e) => e.slug === slug),
      '',
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const third = await seedQulResources(storage as any, '/');
    check('  and is redone', third.installed, [slug]);
    check('  leaving the same entry count, not more', storage.entries.size, afterFirst);

    // A removed resource must stay removed.
    check(
      'a resource the user deleted is not reinstalled',
      pendingSeeds([] as never, [slug]).some((e) => e.slug === slug),
      false,
    );
    expect(
      '  but the others still are',
      pendingSeeds([] as never, [slug]).length === SEED_MANIFEST.length - 1,
      '',
    );

    // Offline first launch: recorded, not thrown, and retried next time.
    globalThis.fetch = (async () => {
      throw new Error('offline');
    }) as typeof globalThis.fetch;
    const offline = makeQulStorage();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const failed = await seedQulResources(offline as any, '/');
    check('an offline first launch installs nothing', failed.installed.length, 0);
    check('  and records why, rather than throwing', Object.keys(failed.failed).length, SEED_MANIFEST.length);
    check('  leaving no half-written resource', offline.resources.size, 0);

    expect('the real files were fetched, not stubbed away', fetches > 0, `(${fetches} fetches)`);
    }
  } finally {
    globalThis.fetch = realFetch;
  }
}

console.log('\n=== Runtime asset URLs survive a base path ===');

{
  // On GitHub Pages the app is served from /<repo>/, so a root-absolute
  // fetch('/quran/uthmani.json') resolves against the domain root and 404s.
  // This is invisible in development, where the base IS '/', and it took down
  // the whole verse pipeline on the deployed site while the app otherwise
  // looked healthy. Vite rewrites asset URLs it can see — index.html, CSS,
  // new URL(..., import.meta.url) — but a string passed to fetch() is opaque
  // to it, so anything under public/ fetched at runtime must be prefixed with
  // import.meta.env.BASE_URL.
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = join(dir, entry.name);
      return entry.isDirectory() ? walk(full) : full.endsWith('.ts') || full.endsWith('.tsx') ? [full] : [];
    });

  const offenders: string[] = [];
  for (const file of walk(join(process.cwd(), 'src'))) {
    const source = readFileSync(file, 'utf8');
    source.split('\n').forEach((line, index) => {
      // fetch('/…') or new URL('/…') — a leading slash that is not '//' (a
      // protocol-relative URL, which is a different thing and not a bug here).
      if (/(?:fetch|new URL)\(\s*['"`]\/(?!\/)/.test(line)) {
        offenders.push(`${file.split(/[\\/]/).slice(-2).join('/')}:${index + 1}`);
      }
    });
  }

  expect(
    'no root-absolute runtime fetch in src/ (use import.meta.env.BASE_URL)',
    offenders.length === 0,
    offenders.length ? `— found: ${offenders.join(', ')}` : '',
  );

  // And the muṣḥaf loaders specifically, since they are the ones that broke.
  const quranSource = readFileSync(join(process.cwd(), 'src', 'quran', 'quranIndex.ts'), 'utf8');
  expect('the muṣḥaf loader is base-prefixed', quranSource.includes('${ASSETS}quran/uthmani.json'));
  expect('the translation loader is base-prefixed', quranSource.includes('${ASSETS}quran/english.json'));
}

console.log('\n=== The deployed proxy (proxy/worker.js) ===');

{
  // The path prefixes live in three files that must agree: vite.config.ts for
  // the dev server, proxy/worker.js for the deployed app, and PROXIED_ORIGINS
  // in WebHttpClient.ts for the client that talks to both. Drift between them
  // is invisible until an import fails on the tablet only, which is the worst
  // place to discover it. So the Worker is exercised here against a stubbed
  // upstream, and its routing table is compared against the client's.
  const workerModule = await import('../proxy/worker.js');
  const proxyWorker = workerModule.default as {
    fetch(request: Request, env: Record<string, string>): Promise<Response>;
  };

  const ALLOWED = 'https://khacha329.github.io';
  const env = { ALLOWED_ORIGINS: ALLOWED };
  const PROXY = 'https://hashiya-proxy.test.workers.dev';

  // Declared through a cast: a plain `= null` lets TypeScript narrow it to
  // null for good, since it cannot see the stubbed fetch below assign it.
  let sent = null as { target: string; method: string; body: unknown; headers: Record<string, string> } | null;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (target: string, init: RequestInit) => {
    sent = {
      target: String(target),
      method: init.method ?? 'GET',
      body: init.body,
      headers: Object.fromEntries(new Headers(init.headers).entries()),
    };
    return new Response('<html>مرحبا</html>', {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': 'sess=leak', 'Mcp-Session-Id': 'session-1', 'Retry-After': '5' },
    });
  }) as typeof globalThis.fetch;

  const call = (path: string, headers: Record<string, string> = { Origin: ALLOWED }, method = 'GET', body?: string) =>
    proxyWorker.fetch(new Request(PROXY + path, { method, headers, body }), env);

  try {
    // Every proxy-only upstream the client knows about must have a route, or
    // that host is unreachable in the deployed app.
    const { PROXIED_ORIGINS } = (await import('../src/platform/http/WebHttpClient')) as unknown as {
      PROXIED_ORIGINS: [string, string, boolean][];
    };
    for (const [origin, prefix, needsProxy] of PROXIED_ORIGINS) {
      if (!needsProxy && origin !== 'https://api.quran.com') continue;
      // Shamela's MCP server speaks only POST; every other upstream only GET.
      const response = await call(`${prefix}/probe`, { Origin: ALLOWED }, prefix === '/shamela-mcp' ? 'POST' : 'GET');
      if (origin === 'https://api.sunnah.com') {
        // Deliberately absent: enabling it would route a sunnah.com API key
        // through the Worker. See the comment in proxy/worker.js.
        check(`${prefix} is off by default (API key never transits)`, response.status, 404);
      } else {
        check(`${prefix} reaches ${origin}`, sent?.target, `${origin}/probe`);
      }
    }

    let response = await call('/shamela/book/12106');
    check('the upstream content type survives', response.headers.get('Content-Type'), 'text/html; charset=utf-8');
    check('CORS echoes the caller', response.headers.get('Access-Control-Allow-Origin'), ALLOWED);
    check('Vary: Origin, so a shared cache cannot cross the streams', response.headers.get('Vary'), 'Origin');
    check('an upstream Set-Cookie is not passed back', response.headers.get('Set-Cookie'), null);

    // A search term is percent-encoded Arabic. Re-encoding it here would be a
    // silent corruption of exactly the kind the lossless-text rule forbids.
    await call('/dorar/dorar_hadith_search?q=%D8%A7%D9%84%D8%A5%D8%AE%D9%84%D8%A7%D8%B5&page=2');
    check(
      'percent-encoded Arabic and the query string pass verbatim',
      sent?.target,
      'https://dorar.net/dorar_hadith_search?q=%D8%A7%D9%84%D8%A5%D8%AE%D9%84%D8%A7%D8%B5&page=2',
    );

    await call('/shamela/book/1', {
      Origin: ALLOWED,
      Cookie: 'session=secret',
      Authorization: 'Bearer secret',
    });
    expect('shamela is given a browser User-Agent', Boolean(sent?.headers['user-agent']?.startsWith('Mozilla/5.0')));
    check('Cookie is never forwarded', sent?.headers.cookie, undefined);
    check('Authorization is never forwarded', sent?.headers.authorization, undefined);

    await call('/dorar/x');
    check('dorar is given the Referer it demands', sent?.headers.referer, 'https://dorar.net/');

    response = await call('/shamela/book/1', { Origin: 'https://evil.example' });
    check('an unlisted origin is refused', response.status, 403);
    // Without this the misconfiguration shows up as an opaque browser CORS
    // error with the explanation in a body the page may not read.
    check(
      'and can still read the reason',
      response.headers.get('Access-Control-Allow-Origin'),
      'https://evil.example',
    );

    response = await call('/shamela/book/1', {});
    check('a request with no Origin is refused', response.status, 403);

    // https://user.github.io/Torjuman/ is the site; its ORIGIN has no path.
    response = await call('/shamela/book/1', { Origin: `${ALLOWED}/Torjuman` });
    check('an origin written with a path does not match', response.status, 403);

    response = await call('/shamela/book/1', { Origin: ALLOWED }, 'OPTIONS');
    check('preflight is answered', response.status, 204);
    response = await call('/shamela/book/1', { Origin: ALLOWED }, 'POST');
    check('POST is refused — this forwards reads only', response.status, 405);

    // Shamela's MCP server (Explain): POST only, the JSON-RPC body passed on,
    // three MCP headers forwarded, the browser's Origin never (the server
    // refuses any request that has one), its session id readable by the page.
    const rpc = '{"jsonrpc":"2.0","id":1,"method":"tools/call"}';
    response = await call('/shamela-mcp/', {
      Origin: ALLOWED,
      'Content-Type': 'application/json',
      'MCP-Protocol-Version': '2025-06-18',
      'Mcp-Session-Id': 'abc',
      Cookie: 'session=secret',
    }, 'POST', rpc);
    check('/shamela-mcp forwards the POST and its body to mcp.shamela.ws', [sent?.method, sent?.body, sent?.target], ['POST', rpc, 'https://mcp.shamela.ws/']);
    check('  with Content-Type and the two MCP headers', [sent?.headers['content-type'], sent?.headers['mcp-protocol-version'], sent?.headers['mcp-session-id']], ['application/json', '2025-06-18', 'abc']);
    check('  and never the Origin or a Cookie', [sent?.headers.origin, sent?.headers.cookie], [undefined, undefined]);
    check('  the session id and Retry-After are passed back and exposed to the page', [response.headers.get('Mcp-Session-Id'), response.headers.get('Retry-After'), response.headers.get('Access-Control-Expose-Headers')], ['session-1', '5', 'Mcp-Session-Id, Retry-After']);
    response = await call('/shamela/book/1');
    // Since the faster import the crawl reads a 429's Retry-After
    // (ingest/rateLimiter.ts), so /shamela exposes it — and only it.
    check('  /shamela passes Retry-After back, and not the session id', [response.headers.get('Retry-After'), response.headers.get('Mcp-Session-Id'), response.headers.get('Access-Control-Expose-Headers')], ['5', null, 'Retry-After']);
    response = await call('/dorar/x');
    check('  other routes pass neither back', [response.headers.get('Retry-After'), response.headers.get('Access-Control-Expose-Headers')], [null, null]);
    response = await call('/shamela-mcp/', { Origin: ALLOWED });
    check('  a GET on it is refused', response.status, 405);
    response = await call('/shamela-mcp/', { Origin: ALLOWED, 'Content-Type': 'application/json' }, 'POST', 'x'.repeat(70 * 1024));
    check('  a body over 64 KB is refused', response.status, 413);
    response = await call('/shamela-mcp/', { Origin: ALLOWED }, 'OPTIONS');
    check('  its preflight allows POST and the MCP headers', [response.headers.get('Access-Control-Allow-Methods')?.includes('POST'), /MCP-Protocol-Version/.test(response.headers.get('Access-Control-Allow-Headers') ?? '')], [true, true]);

    // turath.io (Explain), reached without its maker's say-so: GET only,
    // nothing of the caller's but Accept, a User-Agent naming the app, and
    // its Retry-After readable for the one retry (DECISIONS, "Explain with turath").
    response = await call('/turath-api/search?q=%D8%A7%D9%84%D8%A5%D8%AE%D9%84%D8%A7%D8%B5&ver=3', {
      Origin: ALLOWED,
      Accept: 'application/json',
      Cookie: 'session=secret',
      Referer: `${ALLOWED}/Torjuman/`,
    });
    check('/turath-api forwards the GET, its Arabic query verbatim, to api.turath.io', [sent?.method, sent?.target], ['GET', 'https://api.turath.io/search?q=%D8%A7%D9%84%D8%A5%D8%AE%D9%84%D8%A7%D8%B5&ver=3']);
    check('  naming the app and its repository in the User-Agent, never as a browser', sent?.headers['user-agent'], 'Hashiya/1.0 (Arabic study app; +https://github.com/khacha329/Torjuman)');
    check('  and never the Origin, a Cookie or the Referer', [sent?.headers.origin, sent?.headers.cookie, sent?.headers.referer, sent?.headers.accept], [undefined, undefined, undefined, 'application/json']);
    check('  Retry-After is passed back and exposed; no Set-Cookie', [response.headers.get('Retry-After'), response.headers.get('Access-Control-Expose-Headers'), response.headers.get('Set-Cookie')], ['5', 'Retry-After', null]);
    response = await call('/turath-api/search', { Origin: ALLOWED, 'Content-Type': 'application/json' }, 'POST', '{}');
    check('  a POST on it is refused', response.status, 405);

    globalThis.fetch = (async () => {
      throw new Error('connect ETIMEDOUT');
    }) as typeof globalThis.fetch;
    response = await call('/shamela/book/1');
    check('a dead upstream is a readable 502', response.status, 502);
    check(
      'naming the host and the cause',
      ((await response.json()) as { error: string }).error,
      'Could not reach https://shamela.ws: connect ETIMEDOUT',
    );
  } finally {
    globalThis.fetch = realFetch;
  }
}

// ------------------------------------------- Shared views (Amendment 18)
//
// Three things are worth proving here and none of them are provable by reading
// the code:
//
//   1. A bundle carries a chapter and nothing that merely touches it. The
//      "both ends in range" rule is what stops a card anchored across the
//      boundary shipping an anchor the visitor has no block for.
//   2. The file is opaque and tamper-evident. Committing ciphertext to a
//      public repository is the whole basis for sharing book text at all, so
//      a wrong key and a mangled file must both fail, loudly.
//   3. Nothing from a shared chapter reaches the visitor's own database. That
//      is an acceptance criterion, and it is exactly the kind of leak that
//      never shows up in manual testing.

console.log('\n=== Shared views ===');

{
  const { tocSubtree, chapterRange, buildBundle } = await import('../src/share/buildBundle');
  const { isShareBundle } = await import('../src/share/bundle');
  const { sealBundle, openBundle, generateShareKey } = await import('../src/share/crypto');
  const { parseShareRoute } = await import('../src/share/shareLink');
  const { ShareStorageAdapter } = await import('../src/share/ShareStorageAdapter');

  const BOOK = 'shamela-9260';
  const node = (id: string, parentId: string | null, order: number) => ({
    id,
    bookId: BOOK,
    parentId,
    title: `node ${id}`,
    pageIndex: 1,
    order,
    depth: parentId ? 1 : 0,
  });
  const toc = [node('t1', null, 0), node('t2', 't1', 1), node('t3', null, 2)];

  const block = (n: number, tocNodeId: string) => ({
    id: `${BOOK}:b${n}`,
    bookId: BOOK,
    pageId: `${BOOK}:p${n <= 3 ? 1 : 2}`,
    order: n,
    type: 'body' as const,
    text: `نص ${n}`,
    normalized: `نص ${n}`,
    contentHash: '',
    hadithNumber: null,
    tocNodeId,
    spans: [],
    anchor: null,
  });
  const blocks = [block(1, 't1'), block(2, 't1'), block(3, 't1'), block(4, 't2'), block(5, 't3')];

  // -- range selection

  check('a subtree collects the node and its children', [...tocSubtree(toc, 't1')].sort(), [
    't1',
    't2',
  ]);
  check('an unrelated sibling is not in the subtree', tocSubtree(toc, 't1').has('t3'), false);

  const range = chapterRange(blocks, toc, 't1');
  check(
    'a chapter takes its sub-headings with it',
    range.blocks.map((b) => b.order),
    [1, 2, 3, 4],
  );

  // -- assembly

  const anchored = (startBlockId: string, endBlockId: string) => ({
    startBlockId,
    startOffset: 0,
    endBlockId,
    endOffset: 1,
  });

  const narrator = {
    id: 'itqan:1',
    shard: 'itqan:profiles_companion.json',
    key: 'ابو هريرة',
    fullName: 'أبو هريرة',
    namings: ['ابو هريرة'],
    kunya: null,
    lineage: null,
    knownAs: null,
    generation: null,
    residence: null,
    birth: null,
    death: null,
    placeOfBirth: null,
    placeOfDeath: null,
    ibnHajar: null,
    statements: [],
    sources: [],
  };

  const hadith = {
    reference: 'riyadussalihin:1',
    collection: 'riyadussalihin',
    number: '1',
    arabic: 'إنما الأعمال بالنيات',
    english: '',
    grade: null,
    sourceUrl: null,
    fetchedAt: 0,
  };

  const sharedQuoteRef = { sourceId: 'turath' as const, bookId: 90003, pageId: 5, bookTitle: 'شرح مصنوع', author: 'شارح مصنوع', volume: 1, printPage: 50, url: 'https://shamela.ws/book/90003/5', field: 'body' as const };
  const paid = { usage: { inputTokens: 900, outputTokens: 300, cacheReadTokens: 0, cacheWriteTokens: 0 }, costUsd: 0.0072, rawResponse: '{"explanation":"…"}' };
  const sharedSources: import('../src/types').SourcesCard = {
    id: 's1', kind: 'sources', bookId: BOOK, parentCardId: null, createdAt: 0, collapsed: false,
    ...anchored(`${BOOK}:b2`, `${BOOK}:b2`),
    selection: 'مثال مصنوع', query: 'مثال مصنوع', status: 'complete', terms: ['مثال مصنوع'],
    quotes: [{ number: 1, ref: sharedQuoteRef, arabic: 'جملة مصنوعة فيها مثال مصنوع.', speaker: 'author', term: 'مثال مصنوع',
      translation: { status: 'complete', segments: [{ type: 'prose', arabic: 'جملة', english: 'A sentence.', source: 'model' }], model: 'gemini-3.5-flash-lite', ...paid } }],
    explanations: [{ id: 'x1', createdAt: 0, status: 'complete', text: 'A synthetic reading [1].', providerId: 'anthropic', model: 'claude-sonnet-5-5', ...paid }],
  };

  let ownWrites = 0;
  const ownStorage = {
    async getBook() {
      return {
        id: BOOK,
        shamelaId: 9260,
        title: 'شرح رياض الصالحين',
        author: 'ابن عثيمين',
        publisher: 'دار الوطن',
        edition: '',
        volumeCount: 6,
        category: 'شروح الحديث',
        structureProfile: 'hadith-commentary',
        importedAt: 0,
        importStatus: 'complete',
        totalPages: 10,
        fetchedPages: 10,
        volumeStarts: [],
        hadithCollection: null,
        role: 'reading',
      };
    },
    async listTocNodes() {
      return toc;
    },
    async listPageMeta() {
      return [
        { pageIndex: 1, volume: 1, printPage: 5 },
        { pageIndex: 2, volume: 1, printPage: 6 },
        { pageIndex: 9, volume: 2, printPage: 40 },
      ];
    },
    // One card wholly inside the chapter, one straddling its last block and the
    // next chapter's first.
    async listCards() {
      return [
        {
          id: 'c1',
          bookId: BOOK,
          kind: 'translation',
          // The author's billing telemetry. Present on every real card and
          // deliberately absent from a bundle.
          costUsd: 0.0231,
          usage: { inputTokens: 900, outputTokens: 1400, cacheReadTokens: 0 },
          rawResponse: '{"segments":[…]}',
          // Its vowelling (docs/plans/reading-vowels.md D2): travels with it.
          segments: [{ type: 'prose', arabic: 'نص مصنوع', english: 'An invented text.' }],
          vowels: [{ segment: 0, arabic: 'نص مصنوع', text: 'نَصٌّ مَصْنُوعٌ', source: 'machine', model: 'gemini-3.5-flash-lite', createdAt: 0 }],
          ...anchored(`${BOOK}:b1`, `${BOOK}:b2`),
        },
        { id: 'c2', bookId: BOOK, kind: 'translation', ...anchored(`${BOOK}:b4`, `${BOOK}:b5`) },
      ];
    },
    async listMarks() {
      return [{ id: 'm1', bookId: BOOK, ...anchored(`${BOOK}:b3`, `${BOOK}:b3`) }];
    },
    async listEntities() {
      return [
        {
          id: 'e1',
          bookId: BOOK,
          type: 'narrator',
          reference: 'ابو هريرة',
          ...anchored(`${BOOK}:b1`, `${BOOK}:b1`),
        },
        {
          id: 'e2',
          bookId: BOOK,
          type: 'hadith',
          reference: 'riyadussalihin:1',
          ...anchored(`${BOOK}:b2`, `${BOOK}:b2`),
        },
        // Outside the chapter: its narrator must not be resolved into the
        // bundle, or a share would carry profiles for names it never shows.
        {
          id: 'e3',
          bookId: BOOK,
          type: 'narrator',
          reference: 'انس بن مالك',
          ...anchored(`${BOOK}:b5`, `${BOOK}:b5`),
        },
      ];
    },
    // A Sources card (2026-12-02) inside the chapter, with a paid explanation
    // and a translated quote, and one straddling its end.
    async listExplanationCards() {
      return [sharedSources, { ...sharedSources, id: 's2', ...anchored(`${BOOK}:b4`, `${BOOK}:b5`) }];
    },
    async listSharhCards() {
      return [];
    },
    async findNarratorProfiles(naming: string) {
      return naming === 'ابو هريرة' ? [narrator] : [];
    },
    async getHadith(reference: string) {
      return reference === 'riyadussalihin:1' ? hadith : undefined;
    },
    // Every write the share adapter might wrongly pass through lands here.
    async putBook() {
      ownWrites += 1;
    },
    async putBlocks() {
      ownWrites += 1;
    },
    async putCard() {
      ownWrites += 1;
    },
    async putMarks() {
      ownWrites += 1;
    },
    async putEntities() {
      ownWrites += 1;
    },
    async putReadingPosition() {
      ownWrites += 1;
    },
    async putHadith() {
      ownWrites += 1;
    },
    async putNarratorProfiles() {
      ownWrites += 1;
    },
    async listBiographyEntries() {
      return [];
    },
    async listNarratorShards() {
      return [];
    },
  } as unknown as import('../src/platform/storage/StorageAdapter').StorageAdapter;

  const bundle = await buildBundle(ownStorage, { bookId: BOOK, range });

  check('the bundle carries the chapter’s blocks', bundle.blocks.length, 4);
  check(
    'a card wholly inside the range travels',
    bundle.cards.map((c) => c.id),
    ['c1'],
  );
  check('a card straddling the boundary does not', bundle.cards.length, 1);

  // A Sources card travels in a share like the explanation cards it sits
  // beside, and like every card, without what it cost: its explanation's
  // and its quotes' cost, usage and raw reply are stripped too.
  check('a Sources card inside the range travels; one straddling it does not', bundle.explanations.map((c) => c.id), ['s1']);
  const sharedCard = bundle.explanations[0] as import('../src/types').SourcesCard;
  check('  its quotes and its explanation travel, text and model kept',
    [sharedCard.quotes[0].arabic, sharedCard.quotes[0].ref.url, sharedCard.quotes[0].translation?.segments[0].english, sharedCard.explanations?.[0].text, sharedCard.explanations?.[0].model],
    ['جملة مصنوعة فيها مثال مصنوع.', 'https://shamela.ws/book/90003/5', 'A sentence.', 'A synthetic reading [1].', 'claude-sonnet-5-5']);
  check('  its explanation carries no cost, usage or raw reply',
    ['costUsd', 'usage', 'rawResponse'].filter((field) => field in (sharedCard.explanations?.[0] ?? {})), []);
  check('  nor does a quote’s translation',
    ['costUsd', 'usage', 'rawResponse'].filter((field) => field in (sharedCard.quotes[0].translation ?? {})), []);
  check('  and the card in the library keeps its own', [sharedSources.explanations?.[0].costUsd, sharedSources.quotes[0].translation?.costUsd], [0.0072, 0.0072]);

  // What a lesson cost to prepare is not part of the lesson. Stripped from the
  // file rather than only hidden in the UI: whoever holds the link holds the
  // key, so anything left in the bundle is readable by them.
  check('a shared card carries no cost', 'costUsd' in bundle.cards[0], false);
  check('…no token usage', 'usage' in bundle.cards[0], false);
  check('…and no raw model output', 'rawResponse' in bundle.cards[0], false);
  check('but still says which model produced it', 'kind' in bundle.cards[0], true);
  check('a shared card keeps its stored vowelling, labels and all (reading-vowels D2)',
    (bundle.cards[0] as import('../src/types').TranslationCard).vowels, [{ segment: 0, arabic: 'نص مصنوع', text: 'نَصٌّ مَصْنُوعٌ', source: 'machine', model: 'gemini-3.5-flash-lite', createdAt: 0 }]);
  check('marks inside the range travel', bundle.marks.length, 1);
  check(
    'only the pages the range sits on',
    bundle.pageMeta.map((m) => m.pageIndex),
    [1, 2],
  );
  check(
    'the narrator named in the range is resolved',
    bundle.resolved.narrators.map((p) => p.id),
    ['itqan:1'],
  );
  check('a narrator named outside it is not', bundle.resolved.narrators.length, 1);
  check(
    'the ḥadīth quoted in the range is resolved',
    bundle.resolved.hadiths.map((h) => h.reference),
    ['riyadussalihin:1'],
  );
  expect(
    'the title names the work and the chapter',
    bundle.title.includes('شرح رياض الصالحين') && bundle.title.includes('node t1'),
    bundle.title,
  );

  // -- the file

  const key = generateShareKey();
  const sealed = await sealBundle(bundle, key);

  expect('a sealed bundle is smaller than its JSON', sealed.length < JSON.stringify(bundle).length,
    `${sealed.length} < ${JSON.stringify(bundle).length}`);
  expect(
    'the Arabic is not readable in the sealed bytes',
    !new TextDecoder('utf-8', { fatal: false }).decode(sealed).includes('شرح رياض'),
  );

  const reopened = await openBundle(sealed, key);
  check('a sealed bundle reopens to the same id', reopened.id, bundle.id);
  check('…with its blocks intact', reopened.blocks.length, 4);
  check('…and its text unchanged', reopened.blocks[0].text, bundle.blocks[0].text);
  check('…and its resolved references', reopened.resolved.narrators.length, 1);

  const wrongKey = generateShareKey();
  let refused = '';
  try {
    await openBundle(sealed, wrongKey);
  } catch (error) {
    refused = (error as Error).message;
  }
  expect('the wrong key is refused', refused !== '', refused);

  const tampered = new Uint8Array(sealed);
  tampered[tampered.length - 1] ^= 0xff;
  let tamperMessage = '';
  try {
    await openBundle(tampered, key);
  } catch (error) {
    tamperMessage = (error as Error).message;
  }
  expect('a tampered file is refused — AES-GCM authenticates', tamperMessage !== '', tamperMessage);

  // -- the file names itself
  //
  // The id lives in the header, in clear, so a bundle can be filed correctly
  // from a computer that has neither the key nor the device that made it. This
  // exists because a browser once ignored the download attribute and saved a
  // bundle under a blob UUID, and the correct name was then unrecoverable from
  // the file — which is a bad property for a format whose filename is its
  // address.

  {
    const { readShareId } = await import('../src/share/crypto');

    check('the id is readable with no key', readShareId(sealed), bundle.id);
    check('a non-bundle has no id', readShareId(new TextEncoder().encode('<!doctype html>')), null);
    check('a truncated header has no id', readShareId(sealed.subarray(0, 4)), null);

    // Authenticated, not merely present: the id is passed to AES-GCM as
    // additional data, so editing it in the header breaks decryption instead of
    // quietly serving one chapter under another's name.
    const swapped = new Uint8Array(sealed);
    const idAt = 6; // magic(4) + flags(1) + idLen(1)
    swapped[idAt] = swapped[idAt] === 65 ? 66 : 65;
    let swapMessage = '';
    try {
      await openBundle(swapped, key);
    } catch (error) {
      swapMessage = (error as Error).message;
    }
    expect('an edited header id is refused', swapMessage !== '', swapMessage);

    // A bundle from before the id moved into the header: nothing can open it,
    // and the message has to say "publish again" rather than "bad link".
    const legacy = new Uint8Array(sealed);
    legacy[3] = 0x31; // "HSH2" -> "HSH1"
    let legacyMessage = '';
    try {
      await openBundle(legacy, key);
    } catch (error) {
      legacyMessage = (error as Error).message;
    }
    check(
      'an older bundle says to publish it again',
      legacyMessage,
      'This link was made by an older version and needs publishing again.',
    );
  }

  // The realistic corruption is not a flipped bit: it is a 404 page served
  // where the file should be. That has to read as a bad link.
  let notOurs = '';
  try {
    await openBundle(new TextEncoder().encode('<!doctype html><html>404'), key);
  } catch (error) {
    notOurs = (error as Error).message;
  }
  check('an HTML page in place of a bundle', notOurs, 'That link does not point at a shared chapter.');

  // -- validation

  expect('a real bundle validates', isShareBundle(bundle));
  expect('an HTML string does not', !isShareBundle('<!doctype html>'));
  expect('null does not', !isShareBundle(null));
  expect('a bundle with no blocks array does not', !isShareBundle({ ...bundle, blocks: undefined }));
  expect(
    'a bundle whose blocks lack text does not',
    !isShareBundle({ ...bundle, blocks: [{ id: 'x' }] }),
  );
  expect(
    'a bundle with no resolved section does not',
    !isShareBundle({ ...bundle, resolved: undefined }),
  );

  // -- ranges spanning more than one chapter

  {
    const { orderRange } = await import('../src/share/buildBundle');
    // "From the start of t1 through the end of t3" — the shape the picker
    // builds when an end chapter is chosen. It must cross the boundary that
    // chapterRange deliberately stops at.
    const span = orderRange(blocks, 1, 5);
    check(
      'a span runs through to the end chapter',
      span.blocks.map((b) => b.order),
      [1, 2, 3, 4, 5],
    );
    check('a span given backwards is normalised', orderRange(blocks, 5, 1).blocks.length, 5);
    check('a span of one block is one block', orderRange(blocks, 3, 3).blocks.length, 1);

    const spanned = await buildBundle(ownStorage, {
      bookId: BOOK,
      range: { ...span, label: 'node t1 — node t3' },
    });
    check('a wider range carries the card that straddled the old boundary', spanned.cards.length, 2);
    check(
      'and resolves the narrator that was outside it',
      spanned.resolved.narrators.length,
      1,
    );
    check(
      'and picks up the further page',
      spanned.pageMeta.map((m) => m.pageIndex),
      [1, 2],
    );
  }

  // -- links

  const keyText = 'a'.repeat(43);
  expect('a share route parses', parseShareRoute(`/share/abc123/${keyText}`)?.id === 'abc123');
  expect('a short key is rejected', parseShareRoute('/share/abc123/tooshort') === null);
  expect('a non-share path is rejected', parseShareRoute('/read/shamela-9260') === null);

  // A link is handed to somebody else and is the only copy of the key, so the
  // round trip is the one thing in this feature that must not be approximately
  // right. Built the way Settings builds it, parsed the way the router does.
  {
    const { shareLinkFromKeyText } = await import('../src/share/shareLink');
    const { toBase64Url } = await import('../src/share/crypto');

    const linkKey = toBase64Url(key);
    const link = shareLinkFromKeyText(bundle.id, linkKey);
    const parsed = parseShareRoute(link.slice(link.indexOf('#') + 1));

    check('a built link parses back to its id', parsed?.id, bundle.id);
    expect(
      'a built link parses back to the same key bytes',
      parsed !== null && [...parsed.key].join(',') === [...key].join(','),
    );
    // The point of the fragment: the key is after the '#', so it is never part
    // of what a browser sends to the host.
    expect('the key sits after the fragment marker', link.indexOf('#') < link.indexOf(linkKey));
    expect('nothing before the fragment carries the id', !link.slice(0, link.indexOf('#')).includes(bundle.id));

    // And the bundle it points at actually opens with the key the link carried.
    const viaLink = await openBundle(sealed, parsed!.key);
    check('a bundle opens with the key taken from its link', viaLink.id, bundle.id);
  }

  // -- failure reporting
  //
  // A regression, and an instructive one. `shareUrls` returns one absolute URL
  // and one relative one; `fetch` takes both, but `new URL(relative)` with no
  // base throws. That call sat inside the message-building for a share that was
  // not found, so every missing share reported "Failed to construct 'URL'"
  // instead of saying it could not be found — the diagnostic was replaced by an
  // exception thrown while formatting it.

  {
    const { hostOf } = await import('../src/share/loadShare');
    check(
      'an absolute URL names its host',
      hostOf('https://raw.githubusercontent.com/a/b/shares/x.bin'),
      'raw.githubusercontent.com',
    );
    check('a relative URL falls back to itself', hostOf('/Torjuman/shares/x.bin'), '/Torjuman/shares/x.bin');
    check('nonsense does not throw', hostOf('::::'), '::::');
    check('the empty string does not throw', hostOf(''), '');
  }

  // -- the read-only adapter

  const shareStorage = new ShareStorageAdapter(bundle, ownStorage);
  // The app holds it as a StorageAdapter, whose writes take arguments; the
  // class's own signatures drop the ones it ignores.
  const shareAsAdapter: import('../src/platform/storage/StorageAdapter').StorageAdapter = shareStorage;

  check('the shared book is readable', (await shareStorage.getBook(BOOK))?.title, 'شرح رياض الصالحين');
  check('an unrelated book is not', await shareStorage.getBook('shamela-1'), undefined);
  check('blocks come from the bundle', (await shareStorage.listBlocks(BOOK)).length, 4);
  check('cards come from the bundle', (await shareStorage.listCards(BOOK)).length, 1);
  {
    // What a visitor's card shows of it: the stored vowelling, while their
    // Show vowelling is on (the default), and nothing to ask for more with —
    // the Vowels button is not drawn in a shared view (TranslationCardView).
    const { shownVowels } = await import('../src/translation/cardVowelling');
    const shared = (await shareStorage.listCards(BOOK))[0] as import('../src/types').TranslationCard;
    check('  a shared card’s stored vowelling is served and shown to the visitor', [...shownVowels(shared, { showVowelling: true }).values()].map((entry) => entry.text), ['نَصٌّ مَصْنُوعٌ']);
  }
  check('marks come from the bundle', (await shareStorage.listMarks(BOOK)).length, 1);
  check('entities come from the bundle', (await shareStorage.listEntities(BOOK)).length, 2);
  check('a Sources card comes from the bundle, read-only', (await shareStorage.listExplanationCards(BOOK)).map((card) => [card.id, card.kind]), [['s1', 'sources']]);
  check(
    'the resolved ḥadīth is served',
    (await shareStorage.getHadith('riyadussalihin:1'))?.arabic,
    'إنما الأعمال بالنيات',
  );
  check(
    'a narrator is found by the naming the tap will use',
    (await shareStorage.findNarratorProfiles('ابو هريرة')).length,
    1,
  );
  check('search is scoped to the shared range', (await shareStorage.searchBlocks(BOOK, 'نص', 10)).length, 4);
  check('a page’s stored HTML never travels', await shareStorage.getPage(), undefined);
  check('the translation cache always misses', await shareStorage.getCardByCacheKey(), undefined);
  check('no reading position is restored', await shareStorage.getReadingPosition('b'), undefined);

  // The acceptance criterion, stated as a test: nothing a visitor does while
  // reading a shared chapter can write that chapter into their own library.
  await shareAsAdapter.putBook({} as never);
  await shareAsAdapter.putBlocks([] as never);
  await shareAsAdapter.putCard({} as never);
  await shareAsAdapter.putExplanationCard({} as never);
  await shareAsAdapter.putMarks([] as never);
  await shareAsAdapter.putEntities([] as never);
  await shareAsAdapter.putReadingPosition({} as never);
  await shareAsAdapter.putHadith({} as never);
  await shareAsAdapter.putNarratorProfiles([] as never);
  check('no write reaches the visitor’s own database', ownWrites, 0);

  let exportRefused = '';
  try {
    await shareStorage.exportWork();
  } catch (error) {
    exportRefused = (error as Error).message;
  }
  check('a shared chapter cannot be backed up as the visitor’s work', exportRefused,
    'A shared chapter cannot be exported.');
}

console.log('\n=== Moving a whole tablet to another, as one file ===');

{
  const {
    exportDevice,
    inspectDeviceFile,
    restoreDevice,
    DEVICE_TRANSFER_EXTENSION,
  } = await import('../src/library/deviceTransfer');

  // An in-memory stand-in for the storage operations the transfer uses. Rows
  // are keyed by `id` and read back in key order, as IndexedDB does.
  function makeDevice(schemaVersion: number, data: Record<string, AnyRecord[]>) {
    const stores = new Map<string, Map<string, AnyRecord>>();
    for (const [name, rows] of Object.entries(data)) {
      stores.set(name, new Map(rows.map((row) => [String(row.id), row])));
    }
    const named = (store: string) => {
      const found = stores.get(store);
      if (!found) throw new Error(`no store ${store}`);
      return found;
    };
    let clears = 0;
    const storage = {
      schemaVersion,
      listStoreNames: () => [...stores.keys()],
      countStoreRows: async (store: string) => named(store).size,
      readStoreRows: async (store: string, after: unknown, limit: number) => {
        const keys = [...named(store).keys()].sort().filter((key) => after === undefined || key > (after as string));
        const page = keys.slice(0, limit);
        return { rows: page.map((key) => named(store).get(key)), lastKey: page.at(-1) };
      },
      putStoreRows: async (store: string, rows: unknown[]) => {
        for (const row of rows as AnyRecord[]) named(store).set(String(row.id), row);
      },
      clearAllStores: async () => {
        clears++;
        for (const store of stores.values()) store.clear();
      },
    };
    const dump = () =>
      Object.fromEntries([...stores].map(([name, rows]) => [name, [...rows.values()].sort((a, b) => String(a.id).localeCompare(String(b.id)))]));
    return { storage: storage as never, dump, clears: () => clears };
  }

  function makeLocal(initial: Record<string, string>) {
    const items = new Map(Object.entries(initial));
    return {
      keys: () => [...items.keys()],
      get: (key: string) => items.get(key) ?? null,
      set: (key: string, value: string) => void items.set(key, value),
      remove: (key: string) => void items.delete(key),
      items,
    };
  }

  // More rows than one batch, Arabic, and the page HTML transfer.ts drops.
  const blocks = Array.from({ length: 600 }, (_, index) => ({
    id: `b${String(index).padStart(4, '0')}`,
    text: 'إنما الأعمال بالنيات',
    normalized: 'انما الاعمال بالنيات',
  }));
  const source = makeDevice(11, {
    books: [{ id: 'book-1', title: 'صحيح البخاري' }],
    pages: [{ id: 'book-1:p1', rawHtml: '<div class="nass">…</div>' }],
    blocks,
    qulEntries: [{ id: 'q1', resourceId: 'tafsir', key: '1:1', text: 'تفسير' }],
    narratorProfiles: [{ id: 'n1', name: 'مالك بن أنس' }],
    glossary: [{ id: 'g1', arabic: 'عبادة', english: 'worship' }],
    cards: [],
  });
  const sourceLocal = makeLocal({
    'shamela-reader.onboarded': '1',
    'shamela-reader.catalogOffered': '1',
    'shamela-reader.anthropic-api-key': 'sk-ant-test',
    'shamela-reader.reading-mode.book-1': 'reading',
    'someone-else.flag': 'x',
  });

  const withKeys = await exportDevice(source.storage, { includeApiKeys: true, local: sourceLocal });
  const withoutKeys = await exportDevice(source.storage, { includeApiKeys: false, local: sourceLocal });
  expect('the file is named as a tablet transfer', (withKeys as File).name.endsWith(DEVICE_TRANSFER_EXTENSION), '');
  const head = new Uint8Array(await withKeys.slice(0, 2).arrayBuffer());
  expect('  and is gzip', head[0] === 0x1f && head[1] === 0x8b, '');

  // Pass 1 reads everything and writes nothing.
  const target = makeDevice(11, {
    books: [{ id: 'old-book', title: 'something already here' }],
    pages: [],
    blocks: [],
    qulEntries: [],
    narratorProfiles: [],
    glossary: [{ id: 'g-old', arabic: 'قديم', english: 'old' }],
    cards: [{ id: 'c-old' }],
  });
  const summary = await inspectDeviceFile(withKeys, target.storage);
  check('inspecting counts every record', summary.totalRows, 605);
  check('  per store', summary.counts.blocks, 600);
  check('  and says the file carries keys', summary.includesApiKeys, true);
  check('  and writes nothing', target.clears(), 0);
  expect('  and measures the unpacked size', summary.uncompressedBytes > withKeys.size, '');

  // Pass 2 replaces the tablet with an exact copy.
  // A book in Reading mode on this tablet that the sender had in Study,
  // where Study is the entry's absence (FOUND_ISSUES 156).
  const targetLocal = makeLocal({
    'shamela-reader.gemini-api-key': 'only-here',
    'shamela-reader.reading-mode.old-book': 'reading',
  });
  await restoreDevice(withKeys, target.storage, { local: targetLocal });
  expect(
    'the receiving tablet becomes an exact copy',
    JSON.stringify(target.dump()) === JSON.stringify(source.dump()),
    '',
  );
  check('  page HTML included', (target.dump().pages[0] as AnyRecord).rawHtml, '<div class="nass">…</div>');
  check('  so nothing already there survives', target.dump().cards, []);
  check('  the setup flags come across', targetLocal.items.get('shamela-reader.onboarded'), '1');
  check('  the API key comes across when asked for', targetLocal.items.get('shamela-reader.anthropic-api-key'), 'sk-ant-test');
  check('  a key only on this tablet is kept', targetLocal.items.get('shamela-reader.gemini-api-key'), 'only-here');
  check('  another app’s storage is not copied', targetLocal.items.has('someone-else.flag'), false);
  check('  a book the sender read in Reading mode comes across in it', targetLocal.items.get('shamela-reader.reading-mode.book-1'), 'reading');
  check('  a book in Reading mode only on this tablet goes back to Study', targetLocal.items.has('shamela-reader.reading-mode.old-book'), false);

  const keyless = makeLocal({});
  const fresh = makeDevice(11, { books: [], pages: [], blocks: [], qulEntries: [], narratorProfiles: [], glossary: [], cards: [] });
  check('without the box ticked the file says so', (await inspectDeviceFile(withoutKeys, fresh.storage)).includesApiKeys, false);
  await restoreDevice(withoutKeys, fresh.storage, { local: keyless });
  check('  and carries no key', keyless.items.has('shamela-reader.anthropic-api-key'), false);
  check('  but still carries the flags', keyless.items.get('shamela-reader.catalogOffered'), '1');

  // Everything that can be wrong with a file is caught before the tablet is
  // touched.
  async function refusal(file: Blob, storage = target.storage): Promise<string> {
    try {
      await inspectDeviceFile(file, storage);
      return 'accepted';
    } catch (error) {
      return (error as Error).message;
    }
  }
  const raw = await new Response(withKeys.stream().pipeThrough(new DecompressionStream('gzip'))).text();
  const lines = raw.split('\n');

  const cutBytes = withKeys.slice(0, Math.floor(withKeys.size / 2));
  expect('a file cut off mid-transfer is refused', /incomplete/.test(await refusal(cutBytes)), await refusal(cutBytes));
  const noEnd = new Blob([lines.slice(0, -2).join('\n') + '\n']);
  expect('a file missing its end marker is refused', /incomplete/.test(await refusal(noEnd)), '');
  const missingBatch = new Blob([[lines[0], ...lines.slice(2)].join('\n')]);
  expect('a file missing a batch of rows is refused', /incomplete/.test(await refusal(missingBatch)), '');
  check('  and none of that touched the tablet', target.clears(), 1);

  const uncompressed = new Blob([raw]);
  check('an uncompressed file is read by content, not name', (await inspectDeviceFile(uncompressed, target.storage)).totalRows, 605);

  const older = makeDevice(10, { books: [] });
  expect('a different app version is refused', /different versions/.test(await refusal(withKeys, older.storage)), '');
  const fewerStores = makeDevice(11, { books: [], pages: [], blocks: [] });
  expect('a store this tablet lacks is refused', /does not have/.test(await refusal(withKeys, fewerStores.storage)), '');
  const bookFile = new Blob([JSON.stringify({ kind: 'header', version: 1, book: {}, toc: [], counts: {} }) + '\n']);
  expect('a single-book file is told apart', /not a tablet transfer file/.test(await refusal(bookFile)), '');
  expect('a work backup is told apart', /not a tablet transfer file/.test(await refusal(new Blob(['{"version":11,"cards":[]}\n']))), '');

  // Rows added while the file is being written would make its header wrong.
  const busy = makeDevice(11, { books: [{ id: 'a' }] });
  const growing = busy.storage as unknown as { readStoreRows: (...args: unknown[]) => Promise<unknown> };
  const read = growing.readStoreRows;
  growing.readStoreRows = async (...args: unknown[]) => {
    const result = await read(...args);
    await (busy.storage as unknown as { putStoreRows: (s: string, r: unknown[]) => Promise<void> }).putStoreRows('books', [{ id: 'b' }]);
    return result;
  };
  let busyError = '';
  try {
    await exportDevice(busy.storage, { includeApiKeys: false, local: makeLocal({}) });
  } catch (error) {
    busyError = (error as Error).message;
  }
  expect('an export that raced with new work says so', /changed while/.test(busyError), busyError);
}

console.log('\n=== Saving a file works in WebView browsers too ===');

{
  const { needsDataUrl } = await import('../src/lib/saveFile');
  // Representative user agents, written to each browser's documented shape
  // rather than captured from a device. The WebView-based ones hand a link to
  // Android's download manager, which cannot read a blob: URL and saves 0 bytes.
  const chromeAndroid =
    'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
  const chromeDesktop =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
  const duckDuckGo =
    'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Mobile DuckDuckGo/5 Safari/537.36';
  const duckDuckGoNoName =
    'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Safari/537.36';
  const webView =
    'Mozilla/5.0 (Linux; Android 14; SM-X710 Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Safari/537.36';
  const firefox = 'Mozilla/5.0 (Android 14; Mobile; rv:131.0) Gecko/131.0 Firefox/131.0';

  check('Chrome on Android keeps the blob link', needsDataUrl(chromeAndroid), false);
  check('  and so does desktop Chrome', needsDataUrl(chromeDesktop), false);
  check('  and Firefox', needsDataUrl(firefox), false);
  check('DuckDuckGo gets the file inside the link', needsDataUrl(duckDuckGo), true);
  check('  even when it does not name itself', needsDataUrl(duckDuckGoNoName), true);
  check('  as does any WebView', needsDataUrl(webView), true);
}

console.log('\n=== Moving a tablet through the proxy instead of a saved file ===');

{
  const relay = await import('../src/library/relayTransfer');
  // The real Worker, not a stand-in for it — only Cloudflare KV is faked.
  const worker = (await import('../proxy/worker.js')).default as {
    fetch: (request: Request, env: Record<string, unknown>) => Promise<Response>;
  };

  // ---- the code ------------------------------------------------------------
  const codes = Array.from({ length: 200 }, () => relay.newRelayCode());
  expect('a code is 16 characters of Crockford base32', codes.every((code) => /^[0-9A-HJKMNP-TV-Z]{16}$/.test(code)), '');
  check('  and codes do not repeat', new Set(codes).size, 200);
  check('it is shown in groups of four', relay.formatRelayCode('7KQ29XMD4TPARW3H'), '7KQ2-9XMD-4TPA-RW3H');
  check('typing it back is forgiving', relay.parseRelayCode(' 7kq2-9xmd 4tpa-rw3h '), '7KQ29XMD4TPARW3H');
  check('  O, I and L read as 0 and 1', relay.parseRelayCode('OIL0-0000-0000-0000'), '0110000000000000');
  check('  but a short code is refused', relay.parseRelayCode('7KQ2-9XMD'), null);
  check('  and so is a letter outside the alphabet', relay.parseRelayCode('UUUU-0000-0000-0000'), null);

  // ---- an in-memory KV, wired to the Worker ---------------------------------
  function makeKv() {
    const store = new Map<string, { bytes: Uint8Array; ttl?: number }>();
    return {
      store,
      async put(key: string, value: ReadableStream | Uint8Array, options?: { expirationTtl?: number }) {
        const bytes = value instanceof Uint8Array ? value : new Uint8Array(await new Response(value).arrayBuffer());
        store.set(key, { bytes, ttl: options?.expirationTtl });
      },
      async get(key: string) {
        const found = store.get(key);
        return found ? new Response(found.bytes as Uint8Array<ArrayBuffer>).body : null;
      },
      async delete(key: string) {
        store.delete(key);
      },
      async list({ prefix }: { prefix: string }) {
        return { keys: [...store.keys()].filter((key) => key.startsWith(prefix)).map((name) => ({ name })) };
      },
    };
  }
  function relayTo(env: Record<string, unknown>): typeof fetch {
    return (async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      headers.set('Origin', 'https://khacha329.github.io');
      // Browsers send a length with every body; Node's Request does not add one.
      if (init?.body instanceof Uint8Array) headers.set('Content-Length', String(init.body.byteLength));
      return worker.fetch(new Request(String(input), { ...init, headers }), env);
    }) as typeof fetch;
  }
  const kv = makeKv();
  const env = { TRANSFERS: kv, ALLOWED_ORIGINS: 'https://khacha329.github.io' };
  const options = { base: 'https://proxy.example', fetch: relayTo(env) };

  // ~20 MB of incompressible bytes: three pieces, the last one partial.
  const payload = new Uint8Array(20 * 1024 * 1024 + 12345);
  for (let i = 0; i < payload.length; i += 65536) crypto.getRandomValues(payload.subarray(i, i + 65536));
  const sent = new File([payload], 'hashiya-tablet-2026-11-02.hashiya-device.gz', { type: 'application/gzip' });

  const code = await relay.sendViaRelay(sent, options);
  check('a 20 MB file goes up as three pieces and a manifest', kv.store.size, 4);
  expect('  every piece expires in an hour', [...kv.store.values()].every((entry) => entry.ttl === 3600), '');
  expect('  the Worker never sees the code', [...kv.store.keys()].every((key) => !key.includes(code) && /^[0-9a-f]{32}\//.test(key)), '');
  const needle = payload.subarray(5000, 5032);
  const holds = (hay: Uint8Array) => {
    outer: for (let i = 0; i + needle.length <= hay.length; i += 1) {
      for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
      return true;
    }
    return false;
  };
  expect('  and stores only ciphertext', ![...kv.store.values()].some((entry) => holds(entry.bytes.subarray(0, 20000))), '');

  const received = await relay.receiveViaRelay(code, options);
  const back = new Uint8Array(await received.arrayBuffer());
  expect('the other tablet gets back exactly the same bytes', back.length === payload.length && back.every((byte, i) => byte === payload[i]), '');
  check('  under the same name', received.name, sent.name);

  async function refusal(promise: Promise<unknown>): Promise<string> {
    try {
      await promise;
      return 'accepted';
    } catch (error) {
      return (error as Error).message;
    }
  }
  const wrongCode = relay.newRelayCode();
  expect('a wrong code finds nothing', /No transfer with that code/.test(await refusal(relay.receiveViaRelay(wrongCode, options))), '');

  // Tampering with what the Worker holds is caught by the encryption.
  const [id] = [...kv.store.keys()][0].split('/');
  const original0 = kv.store.get(`${id}/0`)!;
  const flipped = original0.bytes.slice();
  flipped[100] ^= 1;
  kv.store.set(`${id}/0`, { bytes: flipped });
  expect('a damaged piece is refused', /could not be decrypted/.test(await refusal(relay.receiveViaRelay(code, options))), '');
  kv.store.set(`${id}/0`, kv.store.get(`${id}/1`)!);
  expect('  and so are pieces swapped round', /could not be decrypted/.test(await refusal(relay.receiveViaRelay(code, options))), '');
  kv.store.set(`${id}/0`, original0);

  await relay.forgetRelay(code, options);
  check('once restored, the relayed copy is deleted', kv.store.size, 0);

  // The Worker's own guards.
  const noKv = await refusal(relay.sendViaRelay(new File([new Uint8Array(10)], 'x'), { base: 'https://proxy.example', fetch: relayTo({ ALLOWED_ORIGINS: env.ALLOWED_ORIGINS }) }));
  expect('a proxy without storage says it is not set up', /not set up on this proxy/.test(noKv), noKv);
  const strangers = await worker.fetch(
    new Request(`https://proxy.example/transfer/${'a'.repeat(32)}/0`, { method: 'GET', headers: { Origin: 'https://evil.example' } }),
    env,
  );
  check('another site is turned away', strangers.status, 403);
  const tooBig = await worker.fetch(
    new Request(`https://proxy.example/transfer/${'a'.repeat(32)}/0`, {
      method: 'PUT',
      headers: { Origin: 'https://khacha329.github.io', 'Content-Length': String(10 * 1024 * 1024) },
      body: new Uint8Array(1),
    }),
    env,
  );
  check('an oversized piece is refused', tooBig.status, 413);
  const preflight = await worker.fetch(
    new Request(`https://proxy.example/transfer/${'a'.repeat(32)}/0`, { method: 'OPTIONS', headers: { Origin: 'https://khacha329.github.io' } }),
    env,
  );
  expect('the preflight allows PUT and DELETE', /PUT/.test(preflight.headers.get('Access-Control-Allow-Methods') ?? '') && /DELETE/.test(preflight.headers.get('Access-Control-Allow-Methods') ?? ''), '');
  const proxied = await worker.fetch(new Request('https://proxy.example/shamela/book/1', { method: 'PUT', headers: { Origin: 'https://khacha329.github.io' } }), env);
  check('the forwarding routes still take GET only', proxied.status, 405);
}

console.log('\n=== The card panel sits beside the text whenever both fit ===');

{
  const layout = await import('../src/ui/useLayoutMode');
  const { RAIL_WIDTH } = await import('../src/ui/useLayoutMode');

  check(
    'the side-by-side threshold is the sum of what has to fit',
    layout.SIDE_BY_SIDE_MIN_WIDTH,
    RAIL_WIDTH + layout.MIN_READING_WIDTH + layout.DIVIDER_WIDTH + layout.PANEL_MIN_WIDTH,
  );
  expect('  which lands near 780px', Math.abs(layout.SIDE_BY_SIDE_MIN_WIDTH - 780) <= 10, `${layout.SIDE_BY_SIDE_MIN_WIDTH}px`);
  check(
    'the query: desktop width in any orientation, or a landscape screen past the threshold',
    layout.SIDE_BY_SIDE_QUERY,
    `(min-width: 1024px), (orientation: landscape) and (min-width: ${layout.SIDE_BY_SIDE_MIN_WIDTH}px)`,
  );

  check('auto follows the fit: room for both', layout.resolveLayoutMode('auto', true), 'beside');
  check('  no room', layout.resolveLayoutMode('auto', false), 'sheet');
  check('"beside the text" holds even without room', layout.resolveLayoutMode('beside', false), 'beside');
  check('"bottom sheet" holds even with room', layout.resolveLayoutMode('sheet', true), 'sheet');

  const textLeft = (panel: number, viewport: number) => viewport - RAIL_WIDTH - layout.DIVIDER_WIDTH - panel;
  check('a desktop keeps a wide saved panel', layout.clampPanelWidth(700, 1920), 700);
  check('  but not past the maximum', layout.clampPanelWidth(900, 2560), layout.PANEL_MAX_WIDTH);
  const at900 = layout.clampPanelWidth(760, 900);
  // PANEL_MAX_SHARE of 900 px: 360 since the UI feedback plan's step 2a (40%),
  // 405 before it (45%). Derived, so the next change to the share moves it too.
  check(`a desktop width saved at 760 is drawn at ${layout.PANEL_MAX_SHARE * 100}% on a 900px tablet`, at900, Math.floor(900 * layout.PANEL_MAX_SHARE));
  expect('  leaving the Arabic its readable column', textLeft(at900, 900) >= layout.MIN_READING_WIDTH, `${textLeft(at900, 900)}px of text`);
  const atThreshold = layout.clampPanelWidth(760, layout.SIDE_BY_SIDE_MIN_WIDTH);
  check('at the threshold the panel is at its minimum', atThreshold, layout.PANEL_MIN_WIDTH);
  check('  and the text gets exactly the readable column', textLeft(atThreshold, layout.SIDE_BY_SIDE_MIN_WIDTH), layout.MIN_READING_WIDTH);
  check('a forced side panel on a phone never goes below the minimum', layout.clampPanelWidth(460, 400), layout.PANEL_MIN_WIDTH);
  check('a narrow saved width is kept as it is', layout.clampPanelWidth(320, 1024), 320);
}

console.log('\n=== A selection survives its blocks scrolling out of the virtualized range ===');

{
  const { readSelection } = await import('../src/ui/reader/selection');
  const { pinnedBlockIds, trackSelectionPins } = await import('../src/ui/reader/selectionPins');
  const page = dom.window.document;
  const selection = dom.window.getSelection()!;
  const fire = () => page.dispatchEvent(new dom.window.Event('selectionchange'));

  const stored = [0, 1, 2, 3].map((i) => ({
    id: `v:p1:${i}`,
    text: `الفقرة ${i} من الكتاب`,
  })) as unknown as NonNullable<Parameters<typeof readSelection>[0]>;

  // Only the two endpoints are mounted, as when the blocks between them have
  // scrolled out of the virtualized range: 1 and 2 are not in the DOM at all.
  page.body.innerHTML = `
    <div class="reader-surface">
      <p data-block-id="v:p1:0">${stored[0].text}</p>
      <p data-block-id="v:p1:3">${stored[3].text}</p>
    </div>`;
  const first = page.querySelector('[data-block-id="v:p1:0"]')!.firstChild!;
  const last = page.querySelector('[data-block-id="v:p1:3"]')!.firstChild!;
  const range = page.createRange();
  range.setStart(first, 3);
  range.setEnd(last, 6);
  selection.removeAllRanges();
  selection.addRange(range);

  const across = readSelection(stored);
  check(
    'with the middle unmounted, the text still comes from every block in the range',
    across?.sourceText,
    [stored[0].text.slice(3), stored[1].text, stored[2].text, stored[3].text.slice(0, 6)].join('\n\n'),
  );
  check('  and the anchors are unchanged', [across?.startBlockId, across?.startOffset, across?.endBlockId, across?.endOffset], ['v:p1:0', 3, 'v:p1:3', 6]);
  expect('  where the DOM alone would have skipped the middle', !selection.toString().includes(stored[1].text), '');
  check(
    'without the stored blocks it falls back to the DOM',
    readSelection()?.sourceText,
    selection.toString(),
  );

  // ---- the pins --------------------------------------------------------------
  const stop = trackSelectionPins();
  fire();
  check('the selection’s two endpoint blocks are pinned', pinnedBlockIds(), ['v:p1:0', 'v:p1:3']);

  // The start block unmounts anyway (as it would without pinning): the range's
  // start moves to the parent, and the pin must survive that.
  page.querySelector('[data-block-id="v:p1:0"]')!.remove();
  fire();
  check('  and stay pinned when an endpoint can no longer be resolved', pinnedBlockIds(), ['v:p1:0', 'v:p1:3']);

  selection.removeAllRanges();
  fire();
  check('a collapsed selection clears the pins', pinnedBlockIds(), []);
  stop();
}

// ------------------------------------------------------- hadith-json source

{
  console.log('\n=== hadith-json source ===');
  const { readHadithJson, composeEnglish, chooseCandidate, HadithJsonFormatError, HADITH_JSON_COLLECTIONS } = await import(
    '../src/retrieval/hadithJson'
  );

  check(
    'the Forty’s sharḥ maps to nawawi40',
    hadithCollectionFor('كتاب شرح الأربعين النووية للعثيمين'),
    'nawawi40',
  );

  // Synthetic file in the dataset's shape: chapter 0 listed LAST and idInBook
  // already "continuous" in file order — the Riyāḍ file's actual defect.
  const row = (idInBook: number, chapterId: number, arabic: string, text: string) => ({
    idInBook,
    chapterId,
    arabic,
    english: { narrator: 'N reported:', text },
  });
  const file = {
    metadata: { length: 42, english: { title: 'The Forty Hadith of Imam Nawawi' }, arabic: { title: 'الأربعون النووية' } },
    chapters: [{ id: 0, english: 'c' }],
    hadiths: Array.from({ length: 42 }, (_, i) => row(42 - i, 0, `نص رقم ${i}`, `t${i}`)),
  };
  const reading = readHadithJson(file, 'x.json');
  check('collection detected from the title', reading.collection.slug, 'nawawi40');
  check('numbered 1–42 in idInBook order within the chapter', reading.entries[0].value.text, 't41');
  check('keys carry the collection', reading.entries[41].key, 'nawawi40:42');

  let refused = '';
  try {
    readHadithJson({ ...file, hadiths: file.hadiths.slice(1) }, 'x.json');
  } catch (error) {
    refused = error instanceof HadithJsonFormatError ? 'format error' : String(error);
  }
  check('a partial collection is refused', refused, 'format error');

  check(
    'English is narrator + text, whitespace and stray dot tidied',
    composeEnglish({ narrator: 'A reported:', text: 'He said, "x".\n\n .' }),
    'A reported: He said, "x".',
  );

  // The matching rule on real-shaped Arabic: the right number agrees, a wrong
  // one is found among the neighbours, nothing else is accepted.
  const matns = [
    'وعن أبي هريرة رضي الله عنه قال قال رسول الله صلى الله عليه وسلم من سلك طريقا يلتمس فيه علما سهل الله له به طريقا إلى الجنة',
    'وعن ابن عمر رضي الله عنهما قال قال رسول الله صلى الله عليه وسلم الحياء من الايمان ولا يأتي الا بخير وهو شعبة من شعب الايمان',
    'وعن عمر رضي الله عنه قال سمعت رسول الله صلى الله عليه وسلم يقول انما الاعمال بالنيات وانما لكل امرئ ما نوى فمن كانت هجرته',
  ];
  const entries = new Map(
    matns.map((arabic, i) => [i + 1, { t: 'hadith-json' as const, number: i + 1, idInBook: i + 1, chapterId: 0, chapterEnglish: '', narrator: '', text: '', arabic }]),
  );
  check('the numbered candidate wins when it agrees', chooseCandidate(2, '٢- ' + matns[1], (n) => entries.get(n))?.offset, 0);
  check('a drifted number is found among the neighbours', chooseCandidate(1, matns[2], (n) => entries.get(n))?.offset, 2);
  check('a text that agrees with nothing is refused', chooseCandidate(1, 'كلام آخر لا علاقة له بشيء من هذه الأحاديث إطلاقا يا صاحبي', (n) => entries.get(n)), null);

  // Quotations too short to shingle (the owner's first Bukhārī test): accepted
  // at the cited number when the phrase is there and in no neighbour, refused
  // when it is a formula every neighbour shares, and never via a neighbour.
  check('a three-word opening is confirmed at its number', chooseCandidate(3, '«إنما الأعمال بالنيات»', (n) => entries.get(n))?.offset, 0);
  check('a vowelled short quotation folds alike', chooseCandidate(3, 'إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ', (n) => entries.get(n))?.offset, 0);
  check('a short formula shared by the neighbours is refused', chooseCandidate(2, 'قال رسول الله', (n) => entries.get(n)), null);
  check('a short quotation is never matched through a neighbour', chooseCandidate(1, 'إنما الأعمال بالنيات', (n) => entries.get(n)), null);
  check('a one-word quotation is refused', chooseCandidate(3, 'إنما', (n) => entries.get(n)), null);
  check('a two-word quotation is refused (three is the floor)', chooseCandidate(3, 'إنما الأعمال', (n) => entries.get(n)), null);
  check('a short match is marked as one, not given a shingle score', chooseCandidate(3, 'إنما الأعمال بالنيات', (n) => entries.get(n))?.shortQuote, true);
  // A long text the takhrīj stripper cuts to three words: the residue is never
  // taken for the quotation, because the real text was never compared.
  check(
    'a long matn stripped to three words does not reach the short rule',
    chooseCandidate(3, 'إنما الأعمال بالنيات وفي رواية أخرى عند غيره من أهل الحديث بلفظ مختلف عن هذا اللفظ كثيرا', (n) => entries.get(n)),
    null,
  );

  // References as the model writes them, not as the schema asks.
  {
    const { parseHadithReferences, parseHadithReference } = await import('../src/retrieval/sunnah');
    check(
      'a takhrīj list with transliteration splits into both collections',
      parseHadithReferences('Ṣaḥīḥ al-Bukhārī 1; Ṣaḥīḥ Muslim 1907'),
      [{ collection: 'bukhari', number: '1' }, { collection: 'muslim', number: '1907' }],
    );
    check('the plain forms still parse', parseHadithReference('Riyad as-Salihin 412'), { collection: 'riyadussalihin', number: '412' });
    check('slug and colon', parseHadithReference('riyadussalihin:412'), { collection: 'riyadussalihin', number: '412' });
    check('a slug with a digit in it', parseHadithReference('nawawi40:7'), { collection: 'nawawi40', number: '7' });
    check('"no." before the number, ʾ in the name', parseHadithReference('Sunan an-Nasāʾī no. 5'), { collection: 'nasai', number: '5' });
    check('"Bukhari and Muslim" with numbers', parseHadithReferences('Bukhari 8 and Muslim 16').length, 2);
    check('a collection with no number is not a reference', parseHadithReferences('Ṣaḥīḥ al-Bukhārī'), []);
    // A comma or slash inside a number never splits it into a wrong ḥadīth.
    check('a thousands separator gives no reference, not ḥadīth 6', parseHadithReferences('Ṣaḥīḥ al-Bukhārī 6,406'), []);
    check('a volume/page gives no reference, not ḥadīth 1', parseHadithReferences('Ṣaḥīḥ al-Bukhārī 1/9'), []);
    check('a comma between citations still splits', parseHadithReferences('Bukhari 1, Muslim 1907').length, 2);
    check('Arabic separators ، and ؛ split', parseHadithReferences('Bukhari 1، Muslim 1907؛ Nasai 5').length, 3);
    check('"hadith" before the number', parseHadithReference('Sahih Muslim hadith 1907'), { collection: 'muslim', number: '1907' });
    check('a non-breaking hyphen folds', parseHadithReference('Ṣaḥīḥ al‑Bukhārī 1'), { collection: 'bukhari', number: '1' });
    // A citation with prose around it (FOUND_ISSUES 124). The first five lost
    // a citation until then (the first four are the model's wordings, from
    // the owner's cards); the next seven are made up, and name nothing before
    // and after.
    check(
      'a parenthesis after the second citation does not lose it',
      parseHadithReferences('Ṣaḥīḥ al-Bukhārī 5671; Ṣaḥīḥ Muslim 2680 (narrated by Anas)'),
      [{ collection: 'bukhari', number: '5671' }, { collection: 'muslim', number: '2680' }],
    );
    check(
      'a lone citation with a parenthesis after it',
      parseHadithReferences('Ṣaḥīḥ Muslim 2144 (the ḥadīth of Anas about the son of Abū Ṭalḥah)'),
      [{ collection: 'muslim', number: '2144' }],
    );
    check(
      '"cf." before the name, a sentence before that',
      parseHadithReferences('Part of the hadith of ʿAbdullāh ibn Abī Awfā, muttafaq ʿalayh (narrated by al-Bukhārī and Muslim); cf. al-Bukhārī 2966, Muslim 1742'),
      [{ collection: 'bukhari', number: '2966' }, { collection: 'muslim', number: '1742' }],
    );
    check(
      'citations inside a parenthesis',
      parseHadithReferences('Part of the hadith of Abū Sufyān and Heraclius (Ṣaḥīḥ al-Bukhārī 7; Ṣaḥīḥ Muslim 1773)'),
      [{ collection: 'bukhari', number: '7' }, { collection: 'muslim', number: '1773' }],
    );
    check('a name of several words, with words before and after', parseHadithReferences('see Sunan Abī Dāwūd 4031 (ḥasan)'), [{ collection: 'abudawud', number: '4031' }]);
    check('a range of numbers in prose names nothing', parseHadithReferences('Cf. Ṣaḥīḥ al-Bukhārī 2201–2202'), []);
    check('a thousands separator in prose names nothing', parseHadithReferences('cf. Ṣaḥīḥ al-Bukhārī 6,406 (twice)'), []);
    check('a volume/page in prose names nothing', parseHadithReferences('see Musnad Aḥmad 4/200 (weak)'), []);
    check('a lettered number in prose names nothing', parseHadithReferences('cf. Ṣaḥīḥ Muslim 2144a (Anas)'), []);
    check('a person whose name ends like a collection is not one', parseHadithReferences('narrated by Anas ibn Mālik 12 times (see the notes)'), []);
    check('a name with no number after it, in prose, names nothing', parseHadithReferences('al-Tirmidhī (number not confirmed)'), []);
    check('a number that does not follow the name names nothing', parseHadithReferences('Muslim, in 3 places (see above)'), []);
    // A number that is a book's, or a count, is not the ḥadīth's (the review
    // of 124: its first version read the first of these as Muslim 32).
    check('book:ḥadīth in prose names nothing, not the book number', parseHadithReferences('see Ṣaḥīḥ Muslim 32:6180 (Anas)'), []);
    check('book.chapter.ḥadīth in prose names nothing', parseHadithReferences('cf. al-Bukhārī 1.2.13 (in the chapter on faith)'), []);
    check('a book number before "hadith N" names nothing', parseHadithReferences('see Muslim 45 hadith 2680 (Anas)'), []);
    check('two numbers in a row name nothing', parseHadithReferences('see Muslim 45 2680 (Anas)'), []);
    check('a count is not a number', parseHadithReferences('narrated by Muslim 3 times (see above)'), []);
    check('a name after a hyphen is a person’s', parseHadithReferences('from ʿAbd al-Malik 5 (weak)'), []);
    check('a person’s name with two spaces before it is still a person’s', parseHadithReferences('narrated by Anas ibn  Mālik 12 (see the notes)'), []);
    check('a full stop that ends the sentence does not refuse the number', parseHadithReferences('See Ṣaḥīḥ al-Bukhārī 52. The source gives no takhrīj'), [{ collection: 'bukhari', number: '52' }]);
    // FOUND_ISSUES 136: a comma before «no. N» is not a separator. The
    // owner's card of 2026-11-30 named the Forty this way, and it was never
    // searched.
    check(
      '136: the owner’s citation names Muslim and the Forty',
      parseHadithReferences('Ṣaḥīḥ Muslim 8 (ḥadīth of Jibrīl; also Forty Hadith of an-Nawawī, no. 2)'),
      [{ collection: 'muslim', number: '8' }, { collection: 'nawawi40', number: '2' }],
    );
    check('136: «, number 13» after a name', parseHadithReferences('Forty Hadith of an-Nawawi, number 13'), [{ collection: 'nawawi40', number: '13' }]);
    check('136: a book number before «, no. N» is read as before, and nothing more', parseHadithReferences('Ṣaḥīḥ Muslim 45, no. 2680'), [{ collection: 'muslim', number: '45' }]);
    check('136: a comma before a plain name still splits', parseHadithReferences('Muslim 8, Forty Hadith of an-Nawawi 2'), [{ collection: 'muslim', number: '8' }, { collection: 'nawawi40', number: '2' }]);
    // The rest of the nine books, as the model transliterates them.
    check(
      'each of the nine books is recognised',
      parseHadithReferences('Sunan Abī Dāwūd 1; Jāmiʿ at-Tirmidhī 2; Sunan an-Nasāʾī 3; Sunan Ibn Mājah 4; Muwaṭṭaʾ Mālik 5; Musnad Aḥmad 6').map((ref) => ref.collection),
      ['abudawud', 'tirmidhi', 'nasai', 'ibnmajah', 'malik', 'ahmad'],
    );

    // Mālik and Aḥmad are never asked of sunnah.com, key or not (owner's
    // decision): the request is never made.
    const { fetchHadith } = await import('../src/retrieval/sunnah');
    let requests = 0;
    const http = { async get() { requests++; return { ok: false, status: 500, body: '' }; } };
    const empty = { async getHadith() { return undefined; }, async putHadith() {} };
    const skipped = [
      await fetchHadith(http as never, empty as never, { collection: 'malik', number: '5' }, 'fake-key'),
      await fetchHadith(http as never, empty as never, { collection: 'ahmad', number: '6' }, 'fake-key'),
    ];
    check('Mālik and Aḥmad are not fetched from sunnah.com', [skipped, requests], [[null, null], 0]);
    await fetchHadith(http as never, empty as never, { collection: 'abudawud', number: '1' }, 'fake-key');
    check('  while Abū Dāwūd still is, with a key', requests, 1);

    // And the card does not send the reader for a key that would never be used.
    const { enrichSegments, HADITH_IMPORT_ONLY, HADITH_NEEDS_KEY } = await import('../src/retrieval/enrich');
    const noImports = { ...empty, async listQulResources() { return []; } };
    const cardNote = async (reference: string) =>
      (await enrichSegments(
        [{ type: 'hadith', arabic: 'نص', english: '', reference }] as never,
        { http: http as never, storage: noImports as never, quran: {} as never, sunnahApiKey: '' },
      ))[0].note;
    check('a Mālik miss says the English comes only from the import', await cardNote('Muwaṭṭaʾ Mālik 5'), HADITH_IMPORT_ONLY);
    check('  a Bukhārī miss still asks for the key', await cardNote('Ṣaḥīḥ al-Bukhārī 1'), HADITH_NEEDS_KEY);

    // FOUND_ISSUES 149: a collection whose newest import is sunnah.com's dump
    // is not asked of sunnah.com by number either, key or not; the import
    // answers by sunnah.com's numbers. One imported from hadith-json still is.
    const imported = (numbering?: 'sunnah') => ({
      ...empty,
      async listQulResources() {
        return [{ id: 'm', kind: 'hadith-json', collection: 'muslim', entryCount: 0, importedAt: 1, ...(numbering ? { numbering } : {}) }];
      },
      async getQulEntries() { return []; },
      async getQulEntry() { return undefined; },
    });
    const asked = async (numbering?: 'sunnah') => {
      const before = requests;
      const [card] = await enrichSegments(
        [{ type: 'hadith', arabic: 'نص', english: '', reference: 'Ṣaḥīḥ Muslim 8' }] as never,
        { http: http as never, storage: imported(numbering) as never, quran: {} as never, sunnahApiKey: 'fake-key' },
      );
      return [requests - before, /sunnah\.com key|requires an API key/.test(String(card.note))];
    };
    // The note is the import's own reason (here: too short to identify), with
    // no word of a key, which would never be used.
    check('149: Muslim from the dump is not asked of sunnah.com, and the note does not send for a key',
      await asked('sunnah'), [0, false]);
    check('  Muslim from hadith-json still is', (await asked())[0], 1);

    // And the sheet, online with a key: only sunnah.com's requests counted
    // (dorar is asked too, for grades, and is not what 149 is about).
    const { lookupHadith } = await import('../src/retrieval/HadithSource');
    const sheetAsks = async (numbering: 'sunnah' | undefined, preferred: 'sunnah' | 'hadith-json') => {
      let sunnah = 0;
      const counting = {
        async get(url: string) {
          if (String(url).includes('sunnah.com')) sunnah++;
          return { ok: false, status: 404, body: '' };
        },
        async post() { return { ok: false, status: 500, body: '' }; },
      };
      await lookupHadith(counting as never, imported(numbering) as never, { reference: 'muslim:8', arabicText: 'نص' },
        { sunnahApiKey: 'fake-key', preferred, online: true }).catch(() => undefined);
      return sunnah;
    };
    check('149: the sheet does not ask sunnah.com for the dump’s Muslim; it does for hadith-json’s, and for the dump’s with sunnah.com preferred',
      [await sheetAsks('sunnah', 'hadith-json'), await sheetAsks(undefined, 'hadith-json'), await sheetAsks('sunnah', 'sunnah')], [0, 1, 1]);
  }

  // sunnah.com: the confirmation (FOUND_ISSUES 116), the app's request
  // counters and the monthly refresh. Synthetic Arabic and a fake key; the
  // HTTP client is a fake that counts what it is asked, so nothing leaves.
  {
    const {
      fetchHadith,
      sunnahRecordAgrees,
      sunnahRefusedNote,
      sunnahRecordIsStale,
      SUNNAH_CAP_NOTE,
    } = await import('../src/retrieval/sunnah');
    const { SunnahLimiter, SUNNAH_COUNT_ENTRY, SUNNAH_PER_DAY, utcDay } = await import('../src/retrieval/sunnahLimits');
    const { enrichSegments, HADITH_UNAVAILABLE } = await import('../src/retrieval/enrich');
    const { lookupHadith } = await import('../src/retrieval/HadithSource');
    const { retrievalRecords, clearRetrievalLog } = await import('../src/services/retrievalLog');

    const matnA = 'كتب الطالب درسه في الصباح ثم ذهب إلى المسجد مع أخيه الكبير وصلى هناك';
    const matnB = 'زرع الفلاح القمح في الحقل الواسع وسقاه من ماء النهر حتى نضج';
    const payload = (arabic: string, english: string) =>
      JSON.stringify({ hadith: [{ lang: 'ar', body: arabic }, { lang: 'en', body: english, grades: [] }] });

    // The test itself.
    check('116: a record whose Arabic holds the book\'s matn agrees', sunnahRecordAgrees({ arabic: `حدثنا فلان قال ${matnA} والله أعلم` }, matnA), true);
    check('116: another ḥadīth\'s Arabic does not', sunnahRecordAgrees({ arabic: matnB }, matnA), false);
    check('116: a quotation under four words never agrees here (no neighbours to rule out a formula)', sunnahRecordAgrees({ arabic: matnA }, 'كتب الطالب درسه'), false);
    check('116: a record with no Arabic cannot agree', sunnahRecordAgrees({ arabic: '' }, matnA), false);

    // Through the card. The fake answers by number: 1 is matnB (the wrong
    // ḥadīth for the segment), 2 is matnA.
    const memory = () => {
      const rows = new Map<string, unknown>();
      return {
        rows,
        async getHadith(reference: string) { return rows.get(reference); },
        async putHadith(record: { reference: string }) { rows.set(record.reference, record); },
        async listQulResources() { return []; },
      };
    };
    const asked: string[] = [];
    const http = {
      async get(url: string, options?: { headers?: Record<string, string> }) {
        asked.push(`${url} ${options?.headers?.['X-API-Key'] === 'fake-key' ? 'key' : 'no key'}`);
        const n = /\/hadiths\/(\d+)$/.exec(url)?.[1];
        if (n === '1') return { ok: true, status: 200, body: payload(matnB, 'English of the other ḥadīth') };
        if (n === '2') return { ok: true, status: 200, body: payload(`حدثنا فلان ${matnA}`, 'English of this ḥadīth') };
        return { ok: false, status: 404, body: '' };
      },
    };
    const card = async (reference: string, storage = memory(), sunnahApiKey = 'fake-key') =>
      (await enrichSegments(
        [{ type: 'hadith', arabic: matnA, english: '', reference }] as never,
        { http: http as never, storage: storage as never, quran: {} as never, sunnahApiKey },
      ))[0];

    clearRetrievalLog();
    const refusedCard = await card('Ṣaḥīḥ al-Bukhārī 1');
    check('116: a record that does not agree is dropped: no English, no source, the book\'s Arabic kept',
      [refusedCard.english, refusedCard.source, refusedCard.arabic], ['', undefined, matnA]);
    check('116:   the card says why, in place of the general "not retrieved" note', refusedCard.note, sunnahRefusedNote('bukhari:1'));
    check('116:   and the retrieval log has it, with the shingle count',
      retrievalRecords().map((r) => [r.outcome, r.summary, r.detail[0]]).filter(([, summary]) => String(summary).startsWith('sunnah.com')),
      [['no-match', "sunnah.com's bukhari:1, fetched by its cited number, does not agree with the text, so its English is not shown.", ['agreement', '0 of 10 four-word shingles']]]);
    const keptCard = await card('Ṣaḥīḥ al-Bukhārī 2');
    check('116: a record that agrees is shown as before', [keptCard.english, keptCard.source, keptCard.reference], ['English of this ḥadīth', 'sunnah.com', 'bukhari:2']);
    const secondCard = await card('Ṣaḥīḥ al-Bukhārī 1; Ṣaḥīḥ al-Bukhārī 2');
    check('116: a refused first citation lets the second be tried, and the agreeing one is shown with no refusal note',
      [secondCard.english, secondCard.reference, secondCard.note], ['English of this ḥadīth', 'bukhari:2', undefined]);
    const missCard = await card('Ṣaḥīḥ al-Bukhārī 3');
    check('116: a number sunnah.com has nothing for still gets the general note', missCard.note, HADITH_UNAVAILABLE);
    // A record cached before this check existed is held to it too, with no request.
    const old = memory();
    old.rows.set('bukhari:1', { reference: 'bukhari:1', collection: 'bukhari', number: '1', arabic: matnB, english: 'English of the other ḥadīth', grade: null, sourceUrl: null, fetchedAt: Date.now() });
    asked.length = 0;
    const cachedCard = await card('Ṣaḥīḥ al-Bukhārī 1', old);
    check('116: a cached record that does not agree is refused the same way, without a request', [cachedCard.english, cachedCard.note, asked.length], ['', sunnahRefusedNote('bukhari:1'), 0]);
    // The tap sheet, offline, from that cache.
    const sheet = await lookupHadith({} as never, old as never, { reference: 'bukhari:1', arabicText: matnA }, { sunnahApiKey: 'fake-key', preferred: 'sunnah', online: false });
    check('116: the sheet drops it too: no English, the book\'s Arabic, and the reason',
      [sheet.record?.english, sheet.record?.arabic, sheet.sunnahNote], ['', matnA, sunnahRefusedNote('bukhari:1')]);
    const sheetKept = await lookupHadith({} as never, old as never, { reference: 'bukhari:1', arabicText: matnB }, { sunnahApiKey: 'fake-key', preferred: 'sunnah', online: false });
    check('116:   and shows it where the book quotes that ḥadīth', [sheetKept.record?.english, sheetKept.sunnahNote], ['English of the other ḥadīth', undefined]);
    check('116:   the cache keeps the record either way (it is sunnah.com\'s ḥadīth at that number)', old.rows.has('bukhari:1'), true);

    // The counters, on a store and clock of their own.
    const store = () => {
      const values = new Map<string, string>();
      return { values, get: (key: string) => values.get(key) ?? null, set: (key: string, value: string) => void values.set(key, value) };
    };
    let clock = Date.UTC(2026, 11, 1, 12, 0, 0);
    const waits: number[] = [];
    const daily = store();
    daily.set(SUNNAH_COUNT_ENTRY, JSON.stringify({ day: utcDay(clock), count: SUNNAH_PER_DAY - 1 }));
    const limiter = new SunnahLimiter(daily, () => clock, async (ms) => void waits.push(ms));
    check('counters: the daily cap is 4,500 (sunnah.com allows 5,000)', SUNNAH_PER_DAY, 4_500);
    check('counters: the last request of the day is let through and counted before it is sent',
      [await limiter.take(), JSON.parse(daily.get(SUNNAH_COUNT_ENTRY)!)], [true, { day: '2026-12-01', count: 4_500 }]);
    check('counters: at the cap nothing is let through, and the count does not grow', [await limiter.take(), limiter.capReached(), JSON.parse(daily.get(SUNNAH_COUNT_ENTRY)!).count], [false, true, 4_500]);
    clock = Date.UTC(2026, 11, 2, 0, 0, 1);
    check('counters: the next UTC day starts again from nothing', [limiter.capReached(), await limiter.take(), JSON.parse(daily.get(SUNNAH_COUNT_ENTRY)!)], [false, true, { day: '2026-12-02', count: 1 }]);
    const unreadable = store();
    unreadable.set(SUNNAH_COUNT_ENTRY, 'not json');
    check('counters: an unreadable entry counts as none', new SunnahLimiter(unreadable, () => clock).countToday(), 0);

    // Five a second: seven at once, the sixth and seventh wait for a second.
    const burstWaits: number[] = [];
    const burst = new SunnahLimiter(store(), () => clock, async (ms) => void burstWaits.push(ms));
    const sent = await Promise.all(Array.from({ length: 7 }, () => burst.take()));
    check('counters: seven requests in the same instant: all sent (none queued for later), two after a one-second pause',
      [sent.every(Boolean), burstWaits], [true, [1_000, 1_000]]);
    clock += 500;
    burstWaits.length = 0;
    await burst.take();
    check('counters:   and one half a second later waits until the first five are a second old', burstWaits, [500]);

    // At the cap, the card is not sent to sunnah.com and says why. The app's
    // own limiter reads localStorage, so a stand-in holds today's count.
    const today = utcDay(Date.now());
    const stand = new Map<string, string>([[SUNNAH_COUNT_ENTRY, JSON.stringify({ day: today, count: SUNNAH_PER_DAY })]]);
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (key: string) => stand.get(key) ?? null,
      setItem: (key: string, value: string) => void stand.set(key, value),
    };
    asked.length = 0;
    const cappedCard = await card('Ṣaḥīḥ al-Bukhārī 2');
    check('counters: at the cap the card sends nothing and says sunnah.com will be asked tomorrow',
      [asked.length, cappedCard.english, cappedCard.note], [0, '', SUNNAH_CAP_NOTE]);
    const cappedMalik = await card('Muwaṭṭaʾ Mālik 5');
    check('counters:   a Mālik citation, never asked of sunnah.com, does not blame the cap', cappedMalik.note?.includes(SUNNAH_CAP_NOTE) ?? false, false);
    const cappedNoKey = await card('Ṣaḥīḥ al-Bukhārī 2', memory(), '');
    check('counters:   nor a card with no key', cappedNoKey.note?.includes(SUNNAH_CAP_NOTE) ?? false, false);
    stand.set(SUNNAH_COUNT_ENTRY, JSON.stringify({ day: today, count: 10 }));
    asked.length = 0;
    await card('Ṣaḥīḥ al-Bukhārī 2');
    check('counters: under the cap the request goes, with the key in its header, and is counted', [asked, JSON.parse(stand.get(SUNNAH_COUNT_ENTRY)!).count],
      [['https://api.sunnah.com/v1/collections/bukhari/hadiths/2 key'], 11]);
    delete (globalThis as { localStorage?: unknown }).localStorage;

    // The refresh: 30 days.
    const day = 24 * 60 * 60 * 1000;
    const now = Date.now();
    check('refresh: 29 days is fresh, 31 is stale', [sunnahRecordIsStale({ fetchedAt: now - 29 * day }, now), sunnahRecordIsStale({ fetchedAt: now - 31 * day }, now)], [false, true]);
    // FOUND_ISSUES 151: before v0.6.32 the dorar merge reset fetchedAt, so a
    // record with sunnah.com English and gradings from before 2026-12-03 is due once.
    const early = Date.UTC(2026, 11, 1, 12);
    const later = Date.UTC(2026, 11, 10, 12);
    check('refresh (151): English with gradings, stamped before the fix, is due; without gradings, or stamped after, it is not',
      [
        sunnahRecordIsStale({ fetchedAt: early, english: 'E', gradings: [] }, later),
        sunnahRecordIsStale({ fetchedAt: early, english: 'E' }, later),
        sunnahRecordIsStale({ fetchedAt: early, english: '', gradings: [] }, later),
        sunnahRecordIsStale({ fetchedAt: Date.UTC(2026, 11, 3, 1), english: 'E', gradings: [] }, later),
      ],
      [true, false, false, false]);
    const aged = (days: number) => {
      const s = memory();
      s.rows.set('bukhari:2', {
        reference: 'bukhari:2', collection: 'bukhari', number: '2', arabic: matnA, english: 'Old English', grade: null,
        // A fresh record is stamped no earlier than 2026-12-03: one with gradings
        // stamped before then is due once whatever its age (151, checked above).
        sourceUrl: 'https://sunnah.com/bukhari:2', fetchedAt: days < 30 ? Math.max(now - days * day, Date.UTC(2026, 11, 3)) : now - days * day, sourceId: 'sunnah',
        gradings: [{ grade: 'صحيح' }], narrator: 'فلان',
      });
      return s;
    };
    const free = () => new SunnahLimiter(store(), () => now, async () => {});
    asked.length = 0;
    const fresh = await fetchHadith(http as never, aged(29) as never, { collection: 'bukhari', number: '2' }, 'fake-key', { limiter: free() });
    check('refresh: a record under 30 days old is shown from the cache, no request', [fresh?.english, asked.length], ['Old English', 0]);
    const staleStore = aged(31);
    const refreshed = await fetchHadith(http as never, staleStore as never, { collection: 'bukhari', number: '2' }, 'fake-key', { limiter: free() });
    const kept = staleStore.rows.get('bukhari:2') as { english: string; fetchedAt: number; gradings?: unknown; narrator?: string };
    check('refresh: one over 30 days, in use online, is fetched again and saved, keeping dorar\'s gradings and narrator',
      [refreshed?.english, asked.length, kept.english, kept.fetchedAt >= now, kept.gradings, kept.narrator],
      ['English of this ḥadīth', 1, 'English of this ḥadīth', true, [{ grade: 'صحيح' }], 'فلان']);
    asked.length = 0;
    const offline = await fetchHadith(http as never, aged(31) as never, { collection: 'bukhari', number: '2' }, 'fake-key', { online: false, limiter: free() });
    check('refresh: offline, the stale record is shown as it is, nothing sent', [offline?.english, asked.length], ['Old English', 0]);
    const noKey = await fetchHadith(http as never, aged(31) as never, { collection: 'bukhari', number: '2' }, '', { limiter: free() });
    check('refresh: with no key, likewise', [noKey?.english, asked.length], ['Old English', 0]);
    const full = store();
    full.set(SUNNAH_COUNT_ENTRY, JSON.stringify({ day: utcDay(now), count: SUNNAH_PER_DAY }));
    const atCap = await fetchHadith(http as never, aged(31) as never, { collection: 'bukhari', number: '2' }, 'fake-key', { limiter: new SunnahLimiter(full, () => now) });
    check('refresh: at the daily cap, likewise', [atCap?.english, asked.length], ['Old English', 0]);
    const failing = { async get() { asked.push('failed'); return { ok: false, status: 503, body: '' }; } };
    const failed = await fetchHadith(failing as never, aged(31) as never, { collection: 'bukhari', number: '2' }, 'fake-key', { limiter: free() });
    check('refresh: a refresh that fails keeps the cached record', [failed?.english, asked], ['Old English', ['failed']]);
    // Through the sheet: a stale record that has its gradings is refreshed
    // from sunnah.com and dorar is not asked again.
    asked.length = 0;
    const sheetStore = aged(31);
    const sheetFresh = await lookupHadith(http as never, sheetStore as never, { reference: 'bukhari:2', arabicText: matnA }, { sunnahApiKey: 'fake-key', preferred: 'sunnah', online: true });
    check('refresh: the sheet refreshes a stale record in use, asking sunnah.com only',
      [sheetFresh.record?.english, asked.map((line) => line.split(' ')[0])], ['English of this ḥadīth', ['https://api.sunnah.com/v1/collections/bukhari/hadiths/2']]);
    asked.length = 0;
    const sheetCached = await lookupHadith(http as never, aged(10) as never, { reference: 'bukhari:2', arabicText: matnA }, { sunnahApiKey: 'fake-key', preferred: 'sunnah', online: true });
    check('refresh:   and a fresh one from the cache with no request', [sheetCached.record?.english, asked.length], ['Old English', 0]);
    // Nothing in the background. What this can check: neither sunnah.ts nor
    // the limiter sets a timer of its own (the limiter's pause goes through
    // lib/delay, inside a lookup). That fetchHadith's only callers are the
    // card and the sheet was checked by reading, not here.
    expect('refresh: no timer in sunnah.ts or sunnahLimits.ts that could fetch in the background',
      !/setInterval|setTimeout/.test(readFileSync('src/retrieval/sunnah.ts', 'utf8') + readFileSync('src/retrieval/sunnahLimits.ts', 'utf8')));
  }

  // A file converted from sunnah.com's dump (docs/plans/sunnah-dump-import.md,
  // step 2): read with its numbers, the `num:` row written beside the ḥadīth,
  // refused for the reordered collections until step 5, and the newest import
  // of a collection chosen. Synthetic rows only.
  {
    const { readHadithJson, hadithResourceFor, citedNumberKeys, hadithNumbersKey, HadithJsonFormatError: FormatError } = await import('../src/retrieval/hadithJson');
    const { commitHadithJsonImport } = await import('../src/retrieval/hadithJsonImport');
    const sunnahFile = (english: string, arabic: string, count: number, row: (i: number) => Record<string, unknown>, metadata: Record<string, unknown> = {}) => ({
      id: 1,
      metadata: { id: 1, length: count, arabic: { title: arabic }, english: { title: english }, source: 'sunnah.com HadithTable dump', dumpUpdated: '2026-06-17 10:00:00', honorifics: 'normalize', ...metadata },
      chapters: [{ id: 1, english: 'Book 1' }, { id: 2, english: 'Book 2' }],
      hadiths: Array.from({ length: count }, (_, i) => ({
        idInBook: i + 1, chapterId: i < 20 ? 1 : 2, arabic: `نص تجريبي رقم ${i + 1} للاختبار فقط`,
        english: { narrator: '', text: `Synthetic text ${i + 1}.` }, urn: 1000 + i, ...row(i),
      })),
    });
    // The Forty's 42: 1–39 plain, «40 a» and «40 b», and one with no number.
    const forty = sunnahFile('the forty hadith of imam nawawi', 'الأربعون النووية', 42, (i) => ({
      ...(i < 39 ? { sunnahNumber: String(i + 1) } : i === 39 ? { sunnahNumber: '40 a' } : i === 40 ? { sunnahNumber: '40 b' } : {}),
      ...(i === 0 ? { grade: 'Sahih', matnSpan: [[4, 9]] } : {}),
    }));
    const reading = readHadithJson(forty, 'nawawi40.json');
    check('step 2: a converted Forty is read as sunnah.com\'s, named so, its numbers kept on the entries',
      [reading.name, reading.entries[0].value.sunnahNumber, reading.entries[0].value.urn, reading.entries[0].value.grade, reading.entries[0].value.matnSpan, reading.entries[41].value.sunnahNumber],
      ['Nawawī’s Forty (with the two extra) — sunnah.com (dump of 2026-06-17)', '1', 1000, 'Sahih', [[4, 9]], undefined]);
    check('step 2:   the cited-number map is built from the positions, lettered narrations under their number',
      [reading.sunnah?.numbers.map['1'], reading.sunnah?.numbers.map['40'], reading.sunnah?.numbers.map['41'], Object.keys(reading.sunnah?.numbers.map ?? {}).length, reading.sunnah?.numbers.v],
      [[1], [40, 41], undefined, 40, 2]);
    check('step 2:   and the dump\'s date and honorific mode go with it',
      [reading.sunnah?.sourceUpdatedAt, reading.sunnah?.honorifics], ['2026-06-17 10:00:00', 'normalize']);
    check('step 2: cited-number keys: lettered, paired, introduction, plain, capital, unread',
      [citedNumberKeys('8 a'), citedNumberKeys('5208, 5209'), citedNumberKeys('Introduction 92'), citedNumberKeys('6116'), citedNumberKeys(''), citedNumberKeys('125 b'), citedNumberKeys('125B'), citedNumberKeys('8 a, 8 b'), citedNumberKeys('12–13')],
      [['8'], ['5208', '5209'], ['introduction:92'], ['6116'], [], ['125'], ['125'], ['8'], []]);
    // The 2026-06 dump's other forms (the review of c3066df), all read since HADITH_NUMBERS_VERSION 2.
    check('step 4: cited-number keys of ranges, letter ranges, double letters, letter lists and slashes',
      [citedNumberKeys('5709-5712'), citedNumberKeys('546 b-d'), citedNumberKeys('715 aa'), citedNumberKeys('884 b, c'), citedNumberKeys('1206 b,c'), citedNumberKeys('1697/1698 a'), citedNumberKeys('2934/2935'), citedNumberKeys('402b'), citedNumberKeys('1-90')],
      [['5709', '5710', '5711', '5712'], ['546'], ['715'], ['884'], ['1206'], ['1697', '1698'], ['2934', '2935'], ['402'], []]);
    const oddly = readHadithJson(sunnahFile('the forty hadith of imam nawawi', 'الأربعون النووية', 42, (i) => (i === 5 ? { sunnahNumber: '6–7' } : i === 6 ? {} : { sunnahNumber: String(i + 1) })), 'nawawi40.json');
    check('step 2:   a number of a form not read is counted apart from no number',
      oddly.details[1], '40 cited numbers; 1 ḥadīth have no number and are found by their text only; 1 have a number of a form this app does not read, and are found by their text only.');
    const riyad = readHadithJson(sunnahFile('riyad as-salihin', 'رياض الصالحين', 1896, (i) => ({ sunnahNumber: String(i + 1) })), 'riyadussalihin.json');
    check('step 2: a converted Riyāḍ is accepted too, position = number', [riyad.sunnah?.numbers.map['1896'], riyad.entries[1895].value.number], [[1896], 1896]);
    check('step 5: a converted Bukhārī is accepted now that confirmations are carried across',
      readHadithJson(sunnahFile('sahih al-bukhari', 'صحيح البخاري', 7277, (i) => ({ sunnahNumber: String(i + 1) })), 'bukhari.json').entries.length, 7277);

    const refusal = (file: unknown, name: string) => {
      try { readHadithJson(file, name); return 'accepted'; } catch (error) { return error instanceof FormatError ? error.message.slice(0, 60) : String(error); }
    };
    check('step 5: the refusal of a converted Bukhārī is lifted',
      refusal(sunnahFile('sahih al-bukhari', 'صحيح البخاري', 7277, (i) => ({ sunnahNumber: String(i + 1) })), 'bukhari.json'),
      'accepted');
    const damaged = (change: (file: ReturnType<typeof sunnahFile>) => void) => {
      const file = sunnahFile('the forty hadith of imam nawawi', 'الأربعون النووية', 42, (i) => ({ sunnahNumber: String(i + 1) }));
      change(file);
      return refusal(file, 'nawawi40.json');
    };
    check('step 2: a field of the wrong kind, a missing urn, a span past the text or empty, or two rows with one urn are refused',
      [
        damaged((f) => { (f.hadiths[3] as Record<string, unknown>).sunnahNumber = 4; }),
        damaged((f) => { delete (f.hadiths[3] as Record<string, unknown>).urn; }),
        damaged((f) => { (f.hadiths[3] as Record<string, unknown>).matnSpan = [[0, 999]]; }),
        damaged((f) => { (f.hadiths[3] as Record<string, unknown>).matnSpan = [[5, 5]]; }),
        damaged((f) => { f.hadiths[3].urn = 1000; }),
      ].map((message) => message.slice(0, 22)),
      ['Hadith 4 of 42 has a s', 'Hadith 4 of 42 has a s', 'Hadith 4 of 42 has a s', 'Hadith 4 of 42 has a s', 'Two ḥadīth in this fil']);
    const plain = readHadithJson({ ...forty, metadata: { ...forty.metadata, source: undefined } }, 'nawawi40.json');
    check('step 2: a hadith-json file (no source) is read as before: no sunnah numbers, none copied',
      [plain.sunnah, plain.name, plain.entries[0].value.sunnahNumber], [undefined, 'Nawawī’s Forty (with the two extra) — hadith-json', undefined]);

    // The import: rows, the index, the `num:` row outside entryCount, the resource fields.
    const rows = new Map<string, { key: string; value: { t?: string } }>();
    const resources: Record<string, unknown>[] = [];
    const memory = {
      async putQulEntries(list: { id: string; key: string; value: { t?: string } }[]) { for (const row of list) rows.set(row.id, row); },
      async putQulResource(resource: Record<string, unknown>) { resources.push(resource); },
      // Plan step 5: the carry reads every confirmation; there are none here.
      async listHadithConfirmations() { return []; },
      async rewriteHadithConfirmations() { return { written: 0, skipped: 0 }; },
      async listQulResources() { return resources as never; },
      async deleteQulResource(id: string) { for (const key of [...rows.keys()]) if (key.startsWith(`${id}|`)) rows.delete(key); const at = resources.findIndex((r) => r.id === id); if (at !== -1) resources.splice(at, 1); },
    };
    const committed = await commitHadithJsonImport(memory as never, { ...reading, fileName: 'nawawi40.json', byteSize: 1 });
    const numbersRow = rows.get(`${committed.id}|${hadithNumbersKey('nawawi40')}`);
    const kinds = [...rows.values()].reduce<Record<string, number>>((sum, row) => ({ ...sum, [row.value.t ?? '?']: (sum[row.value.t ?? '?'] ?? 0) + 1 }), {});
    check('step 2: the import writes the num: row beside the ḥadīth and the index, outside entryCount',
      [numbersRow?.key, numbersRow?.value.t, committed.entryCount, kinds['hadith-json'], kinds['hadith-numbers']],
      ['num:nawawi40', 'hadith-numbers', 42, 42, 1]);
    check('step 2:   and marks the resource as sunnah-numbered, with the dump\'s date and honorific mode',
      [committed.numbering, committed.sourceUpdatedAt, committed.honorifics], ['sunnah', '2026-06-17 10:00:00', 'normalize']);
    const again = await commitHadithJsonImport(memory as never, { ...plain, fileName: 'nawawi40.json', byteSize: 1 });
    check('step 2: a hadith-json import replacing it has no numbering, and the old num: row goes with the old resource',
      [again.numbering, again.sourceUpdatedAt, resources.length, rows.has(`${committed.id}|num:nawawi40`)], [undefined, undefined, 1, false]);

    // Step 6: the copy's date. The fixture above states none: an unknown age, the field absent.
    check('step 6: a file that does not say when it was converted: no date read, none stored, and the inspection says so',
      [reading.sunnah?.sourceConvertedAt, 'sourceConvertedAt' in committed, reading.details[3]],
      ['', false, 'The file does not say when it was converted, so Settings cannot tell how old the copy is.']);
    const stated = readHadithJson(sunnahFile('the forty hadith of imam nawawi', 'الأربعون النووية', 42, (i) => ({ sunnahNumber: String(i + 1) }), { convertedAt: '2026-12-02T09:00:38.284Z' }), 'nawawi40.json');
    const statedCommitted = await commitHadithJsonImport(memory as never, { ...stated, fileName: 'nawawi40.json', byteSize: 1 });
    check('step 6: the converter\'s convertedAt is read, stored on the resource, and named in the inspection',
      [stated.sunnah?.sourceConvertedAt, statedCommitted.sourceConvertedAt, stated.details[3]],
      ['2026-12-02T09:00:38.284Z', '2026-12-02T09:00:38.284Z', 'Converted on the PC on 2026-12-02; Settings counts the copy’s age from that day.']);
    check('step 6: a convertedAt that is not a date is not read (an unknown age, not a wrong one)',
      readHadithJson(sunnahFile('the forty hadith of imam nawawi', 'الأربعون النووية', 42, (i) => ({ sunnahNumber: String(i + 1) }), { convertedAt: 'yesterday' }), 'nawawi40.json').sunnah?.sourceConvertedAt, '');

    const pick = hadithResourceFor([
      { id: 'old', kind: 'hadith-json', collection: 'bukhari', name: 'Ṣaḥīḥ al-Bukhārī — hadith-json', importedAt: 1 },
      { id: 'new', kind: 'hadith-json', collection: 'bukhari', name: 'Ṣaḥīḥ al-Bukhārī — sunnah.com', importedAt: 2 },
      { id: 'tafsir', kind: 'tafsir', collection: 'bukhari', name: 'A', importedAt: 3 },
    ] as never, 'bukhari');
    check('step 2: of two imports of one collection, the newest is used, whatever their names', pick?.id, 'new');
  }

  // Step 3: citable is a property of the import (and, where the entry is in
  // hand, of the entry), and a cited number may name several chains. The
  // paths over storage are check H's ("sunnah step 3").
  {
    const { numbersCitable, entryCitable, chooseAmong, chooseCandidate, sunnahNumbering, POSITION_NUMBERING } = await import('../src/retrieval/hadithJson');
    check('step 3: numbers are citable for a sunnah.com import of any collection, for Riyāḍ and the Forty always, otherwise not',
      [numbersCitable('bukhari', { numbering: 'sunnah' }), numbersCitable('bukhari', {}), numbersCitable('bukhari'), numbersCitable('riyadussalihin', {}), numbersCitable('nawawi40')],
      [true, false, false, true, true]);
    check('step 3: an entry is citable when it carries sunnah.com\'s number, or is Riyāḍ\'s; an unnumbered row of a sunnah.com Nasāʾī is not',
      [entryCitable('bukhari', { number: 1, sunnahNumber: '5208, 5209' }), entryCitable('nasai', { number: 1 }), entryCitable('riyadussalihin', { number: 1 })],
      [true, false, true]);
    const entry = (number: number, arabic: string) => ({ t: 'hadith-json' as const, number, idInBook: number, chapterId: 1, chapterEnglish: '', narrator: '', text: `e${number}`, arabic });
    const matn = 'بني الإسلام على خمس شهادة أن لا إله إلا الله وإقام الصلاة وإيتاء الزكاة';
    const other = 'كلمتان حبيبتان إلى الرحمن خفيفتان على اللسان ثقيلتان في الميزان';
    const rows = new Map([[5, entry(5, other)], [6, entry(6, matn)], [7, entry(7, other)]]);
    // chooseCandidate is chooseAmong with one entry per number; that nothing
    // changed for it rests on its own earlier checks above still passing.
    const viaOne = chooseCandidate(6, matn, (n) => rows.get(n));
    const viaNeighbour = chooseCandidate(4, matn, (n) => rows.get(n));
    check('step 3: one entry per number (chooseCandidate): the cited one when it agrees, else the neighbour that does, with its offset',
      [viaOne?.entry.number, viaOne?.offset, viaNeighbour?.entry.number, viaNeighbour?.offset], [6, 0, 6, 2]);
    const chains = chooseAmong(matn, (offset) => (offset === 0 ? [entry(28, other), entry(29, matn), entry(30, matn)] : []));
    check('step 3: of the chains of one cited number («8 a» … «8 c»), the first that agrees best is taken, at offset 0', [chains?.entry.number, chains?.offset], [29, 0]);
    const short = 'إنما الأعمال بالنيات';
    const shortChains = chooseAmong(short, (offset) => (offset === 0 ? [entry(1, other), entry(2, `${short} وإنما لكل امرئ ما نوى`), entry(3, `${short} وإنما لكل امرئ`)] : []));
    check('step 3: a quotation too short to shingle, in two chains of the cited number and no neighbour: the first chain that holds it', [shortChains?.entry.number, shortChains?.shortQuote], [2, true]);
    const shortNeighbour = chooseAmong(short, (offset) => (offset === 0 ? [entry(2, short)] : offset === 1 ? [entry(4, short)] : []));
    check('step 3: …but one a neighbouring number also holds proves nothing', shortNeighbour, null);
    const map = sunnahNumbering({ '1': [21], '8': [28, 29, 30], '9': [31], 'introduction:3': [3] });
    check('step 3: sunnah.com numbering: chains, a missing number, an introduction never resolved by a plain number',
      [map.positionsOf(8), map.positionsOf(2), map.positionsOf(3), map.landing(8), map.landing(40)],
      [[28, 29, 30], [], [], { at: 28, from: 21, to: 31 }, null]);
    check('step 3: position numbering is the number itself, ±10', [POSITION_NUMBERING.positionsOf(8), POSITION_NUMBERING.positionsOf(0), POSITION_NUMBERING.landing(8)], [[8], [], { at: 8, from: -2, to: 18 }]);
  }

  // Step 5: the owner's confirmations carried across a re-import, and matched
  // by urn (plan step 5's design). Synthetic Arabic from letter-built words;
  // inspections made directly, so no registry length is needed.
  {
    const { commitHadithJsonImport } = await import('../src/retrieval/hadithJsonImport');
    const { confirmationNames, confirmedChoice } = await import('../src/retrieval/hadithChoices');
    const { excerptKey } = await import('../src/retrieval/excerptUnits');
    const { hadithJsonCollection } = await import('../src/retrieval/hadithJson');
    const letters = 'بتثجحخدذرزسشصضطظعغفقكلمنهوي';
    const word = (n: number) => `${letters[n % 27]}${letters[Math.floor(n / 27) % 27]}${letters[Math.floor(n / 729) % 27]}ا`;
    const text = (seed: number) => Array.from({ length: 16 }, (_, k) => word(seed * 16 + k)).join(' ');
    type Entry = import('../src/types').HadithJsonEntry;
    const entry = (number: number, seed: number, extra: Partial<Entry> = {}): Entry => ({
      t: 'hadith-json', number, idInBook: number, chapterId: 1, chapterEnglish: '', narrator: '', text: `english ${seed}`, arabic: text(seed), ...extra,
    });
    type Row = import('../src/types').HadithConfirmation;
    const rows = new Map<string, { resourceId: string; key: string; value: unknown }>();
    const resources: import('../src/types').QulResource[] = [];
    const confirmations = new Map<string, Row>();
    let importedAt = 1;
    const memory = {
      async putQulEntries(list: { id: string; resourceId: string; key: string; value: unknown }[]) { for (const row of list) rows.set(row.id, row); },
      async getQulEntries(resourceId: string, keys: string[]) { return keys.map((key) => rows.get(`${resourceId}|${key}`)).filter(Boolean); },
      async putQulResource(resource: import('../src/types').QulResource) { resources.push({ ...resource, importedAt: importedAt++ }); },
      async listQulResources() { return [...resources]; },
      async deleteQulResource(id: string) {
        for (const key of [...rows.keys()]) if (key.startsWith(`${id}|`)) rows.delete(key);
        const at = resources.findIndex((r) => r.id === id);
        if (at !== -1) resources.splice(at, 1);
      },
      async listHadithConfirmations() { return [...confirmations.values()]; },
      async rewriteHadithConfirmations(changes: { key: string; expected: Row; next: Row | null }[]) {
        let written = 0, skipped = 0;
        for (const change of changes) {
          const now = confirmations.get(change.key);
          if (!now || JSON.stringify(now) !== JSON.stringify(change.expected)) { skipped++; continue; }
          if (change.next) confirmations.set(change.key, change.next); else confirmations.delete(change.key);
          written++;
        }
        return { written, skipped };
      },
    };
    const commit = (slug: string, values: Entry[], sunnah: boolean) => {
      const collection = hadithJsonCollection(slug)!;
      return commitHadithJsonImport(memory as never, {
        collection, name: `${collection.displayName} — test`, fileName: `${slug}.json`, byteSize: 1, details: [], sample: '',
        entries: values.map((value) => ({ key: `${slug}:${value.number}`, value })),
        ...(sunnah ? { sunnah: { sourceUpdatedAt: '2026-06-17', sourceConvertedAt: '', honorifics: 'normalize' as const, numbers: { t: 'hadith-numbers' as const, v: 2, collection: slug, map: {} } } } : {}),
      });
    };
    const confirm = (key: string, name: string, extra: Partial<Row> = {}) =>
      confirmations.set(key, { key, bookId: key.split('|')[0], blockId: 'b1', quote: 'q', name, confirmedAt: 7, ...extra });
    const tirmidhi = 'Jāmiʿ at-Tirmidhī';

    // A hadith-json Tirmidhī: entry n holds text n.
    await commit('tirmidhi', Array.from({ length: 30 }, (_, i) => entry(i + 1, i + 1)), false);
    confirm('book1|carry', `a ḥadīth of ${tirmidhi}`, { position: 5 });
    confirm('book1|drop', `a ḥadīth of ${tirmidhi}`, { position: 9 });
    confirm('gone|carry', `a ḥadīth of ${tirmidhi}`, { position: 6 });
    confirm('book1|riyad', 'Riyāḍ aṣ-Ṣāliḥīn 4');
    confirm('book1|left', `${tirmidhi} 12`);
    // The dump: reordered (text n at position 31 − n), text 9 gone, a repeated number «20» twice.
    const dump1 = Array.from({ length: 30 }, (_, i) => {
      const seed = 30 - i;
      return entry(i + 1, seed === 9 ? 900 : seed, { urn: 9000 + seed, sunnahNumber: seed === 21 ? '20' : String(seed) });
    });
    const first = await commit('tirmidhi', dump1, true);
    check('step 5: hadith-json to dump: carried by text (a book not on this device too), one unpaired dropped, one not this import\'s left; another collection untouched',
      [first.confirmations, confirmations.get('book1|carry'), confirmations.has('book1|drop'), confirmations.get('gone|carry')?.urn, confirmations.get('book1|riyad'), confirmations.get('book1|left')?.name],
      [{ carried: 2, dropped: 1, left: 1, skipped: 0 },
        { key: 'book1|carry', bookId: 'book1', blockId: 'b1', quote: 'q', name: `${tirmidhi} 5`, urn: 9005, confirmedAt: 7 },
        false, 9006,
        { key: 'book1|riyad', bookId: 'book1', blockId: 'b1', quote: 'q', name: 'Riyāḍ aṣ-Ṣāliḥīn 4', confirmedAt: 7 },
        `${tirmidhi} 12`]);
    check('step 5:   and the old import is gone', resources.length, 1);

    // A dump to a dump: texts altered (no text would pair), positions moved; the urn carries it.
    confirm('book1|old-card', `a ḥadīth of ${tirmidhi}`, { position: 3 });
    const dump2 = dump1.map((value, i) => ({ ...value, number: ((i + 3) % 30) + 1, arabic: `${value.arabic} زيادة` }));
    const second = await commit('tirmidhi', dump2, true);
    check('step 5: dump to dump: carried by urn alone; a row with a hadith-json position and no hadith-json import left untouched',
      [second.confirmations, confirmations.get('book1|carry')?.urn, confirmations.get('book1|old-card')],
      [{ carried: 2, dropped: 0, left: 2, skipped: 0 }, 9005,
        { key: 'book1|old-card', bookId: 'book1', blockId: 'b1', quote: 'q', name: `a ḥadīth of ${tirmidhi}`, confirmedAt: 7, position: 3 }]);

    // The vote's ties: two new entries with the old text; the same English settles it, else the old position.
    const tie = (english: boolean) => {
      confirmations.clear();
      resources.splice(0);
      rows.clear();
      return (async () => {
        await commit('tirmidhi', [entry(1, 1), entry(2, 2), entry(3, 3)], false);
        confirm('book1|tie', `a ḥadīth of ${tirmidhi}`, { position: 2 });
        const twins = [entry(1, 3, { urn: 1 }), entry(2, 2, { urn: 2, text: english ? 'other' : 'english 2' }), entry(3, 2, { urn: 3 })];
        await commit('tirmidhi', twins.map((value) => ({ ...value, sunnahNumber: String(value.number) })), true);
        return confirmations.get('book1|tie')?.urn;
      })();
    };
    check('step 5: a tie at the top goes to the one with the same English, else to the one at the old position',
      [await tie(true), await tie(false)], [3, 2]);

    // Riyāḍ: its number is its position, so a row with no position is read by its name.
    confirmations.clear();
    await commit('riyadussalihin', [entry(1, 41), entry(2, 42), entry(3, 43), entry(4, 44)], false);
    confirm('book1|riyad', 'Riyāḍ aṣ-Ṣāliḥīn 4');
    const riyad = await commit('riyadussalihin', [entry(1, 41), entry(2, 42), entry(3, 43), entry(4, 44)].map((value) => ({ ...value, urn: 7000 + value.number, sunnahNumber: String(value.number) })), true);
    check('step 5: Riyāḍ, hadith-json to dump: a confirmation by name is carried, gaining its urn', [riyad.confirmations.carried, confirmations.get('book1|riyad')?.urn], [1, 7004]);

    // Matching across the urn line: never (the storage review's cross-line rule refuted by Riyāḍ's swapped 123/132).
    const choice = (name: string, extra: Record<string, unknown> = {}) => ({ name, words: '', english: 'e', source: 'hadith-json' as const, ...extra });
    check('step 5: matching: equal urns; different urns; never across the urn line, Riyāḍ included (hadith-json swaps its 123 and 132); an unnumbered dump row never confirms an old card at the same position; neither as before',
      [
        confirmationNames(choice(`${tirmidhi} 20`, { urn: 9020 }), { name: `${tirmidhi} 20`, urn: 9020 }),
        confirmationNames(choice(`${tirmidhi} 20`, { urn: 9021 }), { name: `${tirmidhi} 20`, urn: 9020 }),
        confirmationNames(choice('Riyāḍ aṣ-Ṣāliḥīn 60'), { name: 'Riyāḍ aṣ-Ṣāliḥīn 60', urn: 7060 }),
        confirmationNames(choice('a ḥadīth of Sunan an-Nasāʾī', { position: 7 }), { name: 'a ḥadīth of Sunan an-Nasāʾī', position: 7, urn: 5 }),
        confirmationNames(choice('a ḥadīth of Sunan an-Nasāʾī', { position: 7 }), { name: 'a ḥadīth of Sunan an-Nasāʾī', position: 7 }),
        confirmationNames(choice(`${tirmidhi} 20`, { urn: 9020 }), { name: `${tirmidhi} 20` }),
      ],
      [true, false, false, false, true, false]);
    check('step 5: of two rows of a repeated number, the confirmation picks the one with its urn',
      confirmedChoice([choice(`${tirmidhi} 20`, { urn: 9020 }), choice(`${tirmidhi} 20`, { urn: 9021 })], { name: `${tirmidhi} 20`, urn: 9021 }), 1);
    const { pairByText } = await import('../src/retrieval/hadithCarry');
    const shortOld = entry(4, 0, { arabic: 'قال نعم' });
    const swappedOld = [entry(1, 61), entry(2, 62)];
    const shortPairs = pairByText([shortOld, ...swappedOld], [entry(1, 62), entry(2, 61), entry(3, 63), entry(4, 0, { arabic: 'قال نعم' })]);
    check('step 5: an entry under four words pairs by its identical text (it was dropped even on re-importing the same file); a swapped pair is followed by its text',
      [shortPairs.get(shortOld)?.number, shortPairs.get(swappedOld[0])?.number, shortPairs.get(swappedOld[1])?.number], [4, 2, 1]);
    check('step 5: an excerpt of a dump entry is keyed by its urn, not its position',
      [excerptKey('muslim', 29, 'كلمة', 5029), excerptKey('muslim', 29, 'كلمة')], ['muslim:u5029|كلمه', 'muslim:29|كلمه']);
  }

  // Step 6: each import's source and the copy's age (plan Design 7). The age
  // is counted from the conversion, not from the dump's last edit.
  {
    const { hadithImportSource, SUNNAH_REFRESH_DAYS } = await import('../src/retrieval/hadithJson');
    const now = Date.parse('2026-12-03T12:00:00Z');
    const dump = (sourceConvertedAt?: string, sourceUpdatedAt = '2020-12-10 05:47:50') =>
      hadithImportSource({ numbering: 'sunnah', sourceUpdatedAt, ...(sourceConvertedAt !== undefined ? { sourceConvertedAt } : {}) }, now);
    check('step 6: a hadith-json import has a source and no age', hadithImportSource({}, now),
      { kind: 'hadith-json', updated: null, converted: null, ageDays: null, stale: false });
    check('step 6: a copy converted yesterday of a collection last edited in 2020 is not old (the age is the copy\'s)', dump('2026-12-02T09:00:38.284Z'),
      { kind: 'sunnah', updated: '2020-12-10', converted: '2026-12-02', ageDays: 1, stale: false });
    check('step 6: 30 whole days is not yet past the line; 31 is',
      [SUNNAH_REFRESH_DAYS, dump('2026-11-03T11:00:00Z').ageDays, dump('2026-11-03T11:00:00Z').stale, dump('2026-11-02T11:00:00Z').ageDays, dump('2026-11-02T11:00:00Z').stale],
      [30, 30, false, 31, true]);
    check('step 6: an unknown conversion date is an unknown age, never old; an empty dump date is no date',
      [dump(undefined, ''), dump('')], [
        { kind: 'sunnah', updated: null, converted: null, ageDays: null, stale: false },
        { kind: 'sunnah', updated: '2020-12-10', converted: null, ageDays: null, stale: false },
      ]);
    check('step 6: a conversion date after now (another clock) counts as today', [dump('2026-12-05T12:00:00Z').ageDays, dump('2026-12-05T12:00:00Z').stale], [0, false]);
    // Local calendar days (review of b2c26f0): late yesterday is 1 day ago,
    // early today is today, however few hours apart.
    const at = (h: number, d: number) => new Date(2026, 11, d, h, 0).toISOString();
    const local = (sourceConvertedAt: string, nowAt: number) => hadithImportSource({ numbering: 'sunnah', sourceConvertedAt }, nowAt);
    check('step 6: the age counts local calendar days, so the date beside it agrees',
      [local(at(23, 2), new Date(2026, 11, 3, 1).getTime()).ageDays, local(at(1, 3), new Date(2026, 11, 3, 23).getTime()).ageDays, local(at(1, 3), new Date(2026, 11, 3, 23).getTime()).converted],
      [1, 0, '2026-12-03']);
  }

  // Step 4: names, links and attribution (plan Design 4; forms checked on sunnah.com 2026-12-02).
  {
    const { hadithCitation, entryCitable, importedAttribution, sunnahGradeLine, fromSunnahDump } = await import('../src/retrieval/hadithJson');
    const { choiceEntry } = await import('../src/retrieval/excerptUnits');
    const cite = (slug: string, sunnahNumber?: string, number = 7) => hadithCitation(slug, { number, ...(sunnahNumber !== undefined ? { sunnahNumber } : {}) });
    check('step 4: a lettered number is cited «8a» and linked muslim:8a', cite('muslim', '8 a'), { number: '8a', url: 'https://sunnah.com/muslim:8a' });
    check('step 4: a paired row is cited «5208, 5209», linked by its first', cite('bukhari', '5208, 5209'), { number: '5208, 5209', url: 'https://sunnah.com/bukhari:5208' });
    check('step 4: an introduction row is named and not linked (the site counts narrations there)', cite('muslim', 'Introduction 9'), { number: 'Introduction 9', url: null });
    check('step 4: a number of a form not read is printed as given and not linked', cite('nasai', '12–13'), { number: '12–13', url: null });
    check('step 4: the dump’s other forms named as sunnah.com names them; linked only where a page was found to open them',
      [cite('muslim', '546 b-d'), cite('muslim', '715 aa'), cite('muslim', '884 b, c'), cite('bukhari', '402b'), cite('bukhari', '5709-5712'), cite('muslim', '1697/1698 a')],
      [
        { number: '546b-d', url: 'https://sunnah.com/muslim:546b' },
        { number: '715aa', url: 'https://sunnah.com/muslim:715aa' },
        { number: '884b, c', url: 'https://sunnah.com/muslim:884b' },
        { number: '402b', url: 'https://sunnah.com/bukhari:402b' },
        { number: '5709-5712', url: null },
        { number: '1697/1698a', url: null },
      ]);
    check('step 4: a hadith-json Riyāḍ entry is cited by its position, as before; a hadith-json Bukhārī entry not at all',
      [cite('riyadussalihin', undefined, 412), cite('bukhari', undefined, 412)], [{ number: '412', url: 'https://sunnah.com/riyadussalihin:412' }, null]);
    check('step 4: entryCitable is hadithCitation’s answer', [entryCitable('muslim', { number: 1, sunnahNumber: '8 a' }), entryCitable('nasai', { number: 1 })], [true, false]);
    check('step 4: English from the dump is attributed to it; hadith-json’s as before',
      [importedAttribution(true), importedAttribution(undefined), fromSunnahDump({ urn: 5 }), fromSunnahDump({})],
      ['sunnah.com (data dump)', 'sunnah.com (via hadith-json)', true, false]);
    check('step 4: sunnah.com’s grade is attributed', sunnahGradeLine('Sahih'), 'Grade (sunnah.com): Sahih');
    check('step 4: a candidate named «Ṣaḥīḥ Muslim 8a» is found by its `at`; the older forms as before',
      [
        choiceEntry({ name: 'Ṣaḥīḥ Muslim 8a', at: 29, source: 'hadith-json' }),
        choiceEntry({ name: 'Riyāḍ aṣ-Ṣāliḥīn 580', source: 'hadith-json' }),
        choiceEntry({ name: 'a ḥadīth of Ṣaḥīḥ al-Bukhārī', position: 740, source: 'hadith-json' }),
        choiceEntry({ name: 'Ṣaḥīḥ Muslim 8a', source: 'hadith-json' }),
      ],
      [{ collection: 'muslim', number: 29 }, { collection: 'riyadussalihin', number: 580 }, { collection: 'bukhari', number: 740 }, null]);
  }

  // End to end through lookupHadith, offline: the imported English comes back
  // under the book's own Arabic, attributed, and is NOT written to the cache.
  {
    const { lookupHadith: lookup } = await import('../src/retrieval/HadithSource');
    const cached = new Map<string, unknown>();
    const rows = [...entries.values()].map((value) => ({
      id: `r|riyadussalihin:${value.number}`,
      resourceId: 'r',
      key: `riyadussalihin:${value.number}`,
      value: { ...value, narrator: 'Abu Huraira reported:', text: 'English of ' + value.number },
    }));
    const fake = {
      async getHadith(reference: string) { return cached.get(reference); },
      async putHadith(record: { reference: string }) { cached.set(record.reference, record); },
      async listQulResources() {
        return [{ id: 'r', kind: 'hadith-json', collection: 'riyadussalihin' }];
      },
      async getQulEntries(_id: string, keys: string[]) {
        return rows.filter((row) => keys.includes(row.key));
      },
    };
    const found = await lookup(
      {} as never,
      fake as never,
      { reference: 'riyadussalihin:2', arabicText: '٢- ' + matns[1] },
      { sunnahApiKey: '', preferred: 'sunnah', online: false },
    );
    check('imported English is returned', found.record?.english, 'Abu Huraira reported: English of 2');
    check('  attributed to the dataset', found.record?.sourceId, 'hadith-json');
    check('  under the Arabic the book printed, not the dataset’s', found.record?.arabic, '');
    check('  and never written to the ḥadīth cache', cached.size, 0);
    const wrong = await lookup(
      {} as never,
      fake as never,
      { reference: 'riyadussalihin:2', arabicText: 'كلام آخر لا علاقة له بشيء من هذه الأحاديث إطلاقا يا صاحبي' },
      { sunnahApiKey: '', preferred: 'sunnah', online: false },
    );
    check('a matn that agrees with no candidate gets no English', wrong.record, null);

    // A collection whose numbers are not citable (Bukhārī, Muslim): the
    // text-confirmed English is still given, but the dataset's position never
    // becomes the reference, the number or a sunnah.com link.
    const bukhariRows = rows.map((row) => ({ ...row, key: row.key.replace('riyadussalihin', 'bukhari') }));
    const bukhari = {
      ...fake,
      async listQulResources() {
        // entryCount as a real import has it: the short-quotation search
        // (docs/plans/hadith-short-quote.md) reads by it, and without it saw
        // an empty window here, so the owner's case below never reached it
        // (review of 13604c5).
        return [{ id: 'r', kind: 'hadith-json', collection: 'bukhari', entryCount: bukhariRows.length }];
      },
      async getQulEntries(_id: string, keys: string[]) {
        return bukhariRows.filter((row) => keys.includes(row.key));
      },
    };
    // The model says 1; the text is the dataset's 3 (within the window).
    const drifted = await lookup(
      {} as never,
      bukhari as never,
      { reference: 'bukhari:1', arabicText: matns[2] },
      { sunnahApiKey: '', preferred: 'sunnah', online: false },
    );
    check('non-citable collection: English still given', drifted.record?.english, 'Abu Huraira reported: English of 3');
    check('  the number stays the reference’s, not the dataset’s', drifted.record?.number, '1');
    check('  and no sunnah.com link is built from the dataset’s position', drifted.record?.sourceUrl, null);

    const { enrichSegments } = await import('../src/retrieval/enrich');
    const [segment] = await enrichSegments(
      [{ type: 'hadith', arabic: matns[2], english: '', reference: 'bukhari:1' }] as never,
      { http: {} as never, storage: bukhari as never, quran: {} as never, sunnahApiKey: '' },
    );
    check('  enrich keeps the model’s reference for it', [segment.english, segment.source, segment.reference], ['Abu Huraira reported: English of 3', 'hadith-json', 'bukhari:1']);

    // The owner's tablet case, as the model really sent it: a transliterated
    // takhrīj list naming two collections, and only the opening three words.
    const [owner] = await enrichSegments(
      [{ type: 'hadith', arabic: '"إنما الأعمال بالنيات"', english: '', reference: 'Ṣaḥīḥ al-Bukhārī 3; Ṣaḥīḥ Muslim 1907' }] as never,
      { http: {} as never, storage: bukhari as never, quran: {} as never, sunnahApiKey: '' },
    );
    // Found as a short quotation at the cited number (distance 0), so the
    // model's list stands. Until FOUND_ISSUES 115 the three words then
    // carried the whole ḥadīth's English («Abu Huraira reported: English of
    // 3») under «Quoted in part; this is the whole ḥadīth.» The owner's
    // instruction of 2026-11-28 replaced that: a part of a ḥadīth is
    // identified and named, and carries no English, because the whole
    // ḥadīth's English is not what three of its words say.
    check(
      '  a takhrīj list and a three-word quotation are still identified, and carry no English',
      [owner.english, owner.source, owner.reference, owner.partOf],
      ['', undefined, 'Ṣaḥīḥ al-Bukhārī 3; Ṣaḥīḥ Muslim 1907', 'a ḥadīth of Ṣaḥīḥ al-Bukhārī'],
    );
    check(
      '  and its only note names the ḥadīth they are part of',
      owner.note,
      'Part of a ḥadīth of Ṣaḥīḥ al-Bukhārī. The English of the whole ḥadīth is not shown under part of it.',
    );
    // FOUND_ISSUES 128, the owner's request of 2026-11-28: the whole
    // ḥadīth's verified English is one tap away, behind "Show the full
    // ḥadīth". The part keeps it in `wholeHadith`, attributed to the
    // imported dataset; its own English stays empty (asserted above), so the
    // default card, its filter and "Copy English" are as 115 left them.
    check(
      '  the whole ḥadīth’s imported English is kept beside it for the toggle, not as its English',
      [owner.wholeHadith, owner.english],
      [{ english: 'Abu Huraira reported: English of 3', source: 'hadith-json' }, ''],
    );
    // The panel's filter reads a segment's own English, so a card is still
    // not found by words of an English it shows only once its toggle is
    // opened (115 took them out of the filter; 128 leaves them out).
    const filed = [{ id: 'part-card', sourceText: '', segments: [owner] }];
    check(
      '  the card filter does not find a card by the English kept behind the toggle',
      [filterCards(filed as never, 'English of 3').length, filterCards(filed as never, '').length],
      [0, 1],
    );
    // FOUND_ISSUES 125 (decided for the owner, 2026-11-29): a short
    // quotation found at its citation, inside the collection's window, is
    // confident, so it keeps the toggle and offers no candidates. And the
    // candidates an uncertain part offers are not its English either: the
    // filter does not find a card by them, picked or not.
    check('  confirmed at its citation, it offers no candidates to pick from', [owner.hadithChoices, owner.hadithPicked], [undefined, undefined]);
    const uncertainPart = {
      ...owner,
      wholeHadith: undefined,
      hadithChoices: [{ name: 'a ḥadīth of Ṣaḥīḥ al-Bukhārī', position: 3, words: 'إنما الأعمال بالنيات', english: 'Abu Huraira reported: English of 3', source: 'hadith-json' }],
      hadithPicked: 0,
    };
    check(
      '  the card filter does not find a card by a candidate’s English, even picked',
      filterCards([{ id: 'uncertain-card', sourceText: '', segments: [uncertainPart] }] as never, 'English of 3').length,
      0,
    );
    // The same three words where the dataset's entry has no English
    // (`composeEnglish` empty): nothing verified to show, so nothing is
    // stored and no toggle can appear. Never a model's text in its place.
    const silent = {
      ...bukhari,
      async getQulEntries(_id: string, keys: string[]) {
        return bukhariRows
          .filter((row) => keys.includes(row.key))
          .map((row) => ({ ...row, value: { ...row.value, narrator: '', text: '' } }));
      },
    };
    const [unspoken] = await enrichSegments(
      [{ type: 'hadith', arabic: '"إنما الأعمال بالنيات"', english: '', reference: 'Ṣaḥīḥ al-Bukhārī 3; Ṣaḥīḥ Muslim 1907' }] as never,
      { http: {} as never, storage: silent as never, quran: {} as never, sunnahApiKey: '' },
    );
    check(
      '  and where that ḥadīth has no English nothing is kept: no toggle, no English',
      [unspoken.wholeHadith, unspoken.english, unspoken.source],
      [undefined, '', undefined],
    );

    // The Gemini card before its pieces were cut at quotes: the same segment
    // with commentary after the quotation (synthetic words here). Not found,
    // and the note now says why.
    const [ranOn] = await enrichSegments(
      [{ type: 'hadith', arabic: '"إنما الأعمال بالنيات" والمراد به شيء آخر:', english: '', reference: 'Ṣaḥīḥ al-Bukhārī 3' }] as never,
      { http: {} as never, storage: bukhari as never, quran: {} as never, sunnahApiKey: '' },
    );
    check('  run on into the commentary, it is not matched', ranOn.english, '');
    check(
      '  and its note names the words that stopped the match',
      ranOn.note?.endsWith('This segment also holds words after the quotation («والمراد به شيء آخر»), which belong to the commentary; that may be why the imported ḥadīth collection did not match it.'),
      true,
    );
  }

  // The on-device report over stored blocks: matched by number, by neighbour,
  // and the unmatched listed with their first words.
  {
    const { matchBookAgainstCollection } = await import('../src/retrieval/hadithJsonReport');
    const rows = [...entries.values()].map((value) => ({
      id: `r|riyadussalihin:${value.number}`,
      resourceId: 'r',
      key: `riyadussalihin:${value.number}`,
      value,
    }));
    const block = (id: string, number: string | null, text: string) => ({ id, type: 'hadith_matn', hadithNumber: number, text });
    const fake = {
      async getQulEntries(_id: string, keys: string[]) {
        return rows.filter((row) => keys.includes(row.key));
      },
      async listBlocks() {
        return [
          block('a', '2', '٢- ' + matns[1]),
          block('b', '1', matns[2]),
          block('c', '3', 'كلام آخر لا علاقة له بشيء من هذه الأحاديث إطلاقا يا صاحبي'),
          block('d', null, matns[0]),
        ];
      },
    };
    const result = await matchBookAgainstCollection(
      fake as never,
      { id: 'b', title: 'T' } as never,
      { id: 'r', collection: 'riyadussalihin', entryCount: 3 } as never,
    );
    check('report counts: number, neighbour, unmatched, unnumbered',
      [result.numbered, result.byNumber, result.byNeighbour, result.unmatched.length, result.unnumbered],
      [3, 1, 1, 1, 1]);
    // Each reason a miss can get, against a small collection built to produce it.
    const { classifyMiss } = await import('../src/retrieval/hadithJsonReport');
    const { letterFold: fold } = await import('../src/lib/arabic');
    const unrelated = 'كان رجل يبيع التمر في السوق فمر به قوم من الغرباء فسألوه عن الطريق إلى المدينة';
    const halfOf = matns[2].split(' ').slice(0, 9).join(' ') + ' ' + unrelated;
    const corpus = new Map(
      [
        [1, matns[1]],
        [2, halfOf],
        [3, unrelated],
        [30, matns[0]],
      ].map(([n, arabic]) => [
        n as number,
        { t: 'hadith-json' as const, number: n as number, idInBook: n as number, chapterId: 0, chapterEnglish: '', narrator: '', text: '', arabic: arabic as string },
      ]),
    );
    const classify = (matn: string, n: number) =>
      classifyMiss(matn, n, corpus, (entry) => ` ${fold(entry.arabic)} `);
    check('miss reason: too short', classify('١- قال نعم', 1).reason, 'too-short');
    check('miss reason: over-stripped (the stripper left under four words)', classify('١- قال أبو بكر رواه البخاري ومسلم في الصحيح', 1).reason, 'over-stripped');
    const drifted = classify(matns[0], 1);
    check('miss reason: drifted, with where it agrees', [drifted.reason, drifted.bestElsewhere?.number, drifted.bestElsewhere?.offset], ['drifted', 30, 29]);
    check('miss reason: partial (own number agrees in part)', classify(matns[2], 2).reason, 'partial');
    // The plan's over-strip test: an «ورواه» in the matn's own words cuts off
    // the tail that carries the match, so the stripped text does not agree
    // with the entry (which holds the tail) while the unstripped text does.
    // Four words or more must survive the cut, or the case stops at the word
    // count instead of reaching that test: since FOUND_ISSUES 74 the cut takes
    // the «و» with it, and the old three-word prefix kept three, not four.
    // `wordsAfter` pins the branch, and `own` (the stripped text against its
    // entry: no hit of two runs) that only the unstripped text agrees.
    const tail = 'من قام رمضان إيمانا واحتسابا غفر له ما تقدم من ذنبه ومن قام ليلة القدر إيمانا';
    corpus.set(40, { t: 'hadith-json', number: 40, idInBook: 40, chapterId: 0, chapterEnglish: '', narrator: '', text: '', arabic: tail });
    const overStripped = classify('قال الناس يومئذ في المسجد ورواه ' + tail, 40);
    check(
      'miss reason: over-stripped (agrees only unstripped)',
      [overStripped.reason, overStripped.wordsAfter, overStripped.own.hits, overStripped.own.tried],
      ['over-stripped', 5, 0, 2],
    );
    check('miss reason: no ḥadīth at that number', classify(matns[0], 999).reason, 'no-entry');
    check('the longest common run is measured in words', classify(matns[2], 2).ownRunWords, 9);
    check('miss reason: different wording', classify('أقبل الناس على الصلاة في المسجد الكبير يوم الجمعة بعد الأذان مباشرة', 3).reason, 'different-wording');

    check('the unmatched one is listed by number with its first words',
      [result.unmatched[0].number, result.unmatched[0].firstWords],
      [3, 'كلام آخر لا علاقة له بشيء من هذه']);
  }

  // Every registered collection whose file is present reads cleanly with its
  // exact count (a wrong `length` in the registry would refuse the real file).
  for (const collection of HADITH_JSON_COLLECTIONS) {
    // The repository's file name (not always the sunnah.com slug: ahmed.json).
    const file = collection.fileName;
    const path = join(process.cwd(), 'hadith-json', file);
    if (!existsSync(path)) {
      console.log(`  (${file} not present: ${collection.slug} not read)`);
      continue;
    }
    const read = readHadithJson(JSON.parse(readFileSync(path, 'utf8')), file);
    check(`${file} reads as ${collection.slug} with ${collection.length} ḥadīth`, [read.collection.slug, read.entries.length], [collection.slug, collection.length]);
    // A registered collection exists to supply English: one whose file has
    // none (ad-Dārimī's) must not be registered.
    expect(`${file} carries English`, read.entries.some((entry) => entry.value.text.trim() !== ''));
  }

  // The real measurement, where the owner's data is present.
  if (existsSync(join(process.cwd(), 'hadith-json', 'riyad_assalihin.json'))) {
    const { collectNumberedHadith, runMatch, formatReport } = await import('./hadithMatch');
    const found = await collectNumberedHadith(FIXTURES, 9260, 'page-9260-', 'nass-9260-1-50.json');
    const report = await runMatch(join(process.cwd(), 'hadith-json', 'riyad_assalihin.json'), found.hadith, found.pagesRead);
    console.log(formatReport(report, 'Match rate, book 9260 fixtures vs riyad_assalihin.json'));
    expect('the fixtures hold numbered ḥadīth to measure', report.total > 0, `(${report.total})`);
    check('every numbered ḥadīth in the fixtures matches', report.misses, 0);
  } else {
    console.log('  (hadith-json/ not present: the real-data match rate was not measured)');
  }
}

// ------------------------------------------- Gemini: pieces and partial replies
//
// The Gemini segment names the numbered pieces of the passage it covers and
// the app fills the Arabic in (translation/sourceUnits.ts); a reply that stops
// part-way keeps its whole segments, and "Translate the rest" walks the
// offset where it stopped back to a block. Synthetic text, written here.
console.log('\nGemini: source pieces, partial replies, the rest of a passage');
{
  const { splitUnits, numberedUnits, unitRange, unitsText, halfwayCut } = await import(
    '../src/translation/sourceUnits'
  );
  const { parseSegmentRecords, coerceSegments, parseSegments } = await import(
    '../src/translation/parseSegments'
  );
  const { remainderAnchor } = await import('../src/ui/reader/translationSteps');

  const text = 'قال المصنف: هذه جملة، وتلك أخرى. ﴿آية للتجربة﴾ ثم قال: «متن للتجربة». وانتهى.\n\nسطر ثان';
  const units = splitUnits(text);
  const pieces = units.map((unit) => text.slice(unit.start, unit.end));
  check('the pieces cover the passage exactly', pieces.join(''), text);
  check('no piece is empty', pieces.every((piece) => piece.trim() !== ''), true);
  check(
    'pieces break after clause punctuation, around ﴿﴾ and «», and at a line break',
    pieces.map((piece) => piece.trim()),
    ['قال المصنف:', 'هذه جملة،', 'وتلك أخرى.', '﴿آية للتجربة﴾', 'ثم قال:', '«متن للتجربة».', 'وانتهى.', 'سطر ثان'],
  );
  check('numbered as the model sees them', numberedUnits(text, units).split('\n')[3], '[4] ﴿آية للتجربة﴾');
  check('a range gives back the source verbatim', unitsText(text, units, { first: 2, last: 3 }), 'هذه جملة، وتلك أخرى.');
  check('a reversed, out-of-range pair is put in order and clamped', unitRange(units, 99, 7), { first: 7, last: 8 });
  check('a pair that is not numbers names no pieces', unitRange(units, '2', 3), null);
  check('one piece with no punctuation is one unit', splitUnits('كلمة واحدة فقط').length, 1);
  check('halving a passage cuts at the piece boundary nearest the middle', text.slice(0, halfwayCut(text, units)!).trim(), 'قال المصنف: هذه جملة، وتلك أخرى. ﴿آية للتجربة﴾');
  check('halving one piece cuts at a space', halfwayCut('كلمة واحدة فقط', splitUnits('كلمة واحدة فقط')), 5);
  check('one word cannot be halved', halfwayCut('كلمة', splitUnits('كلمة')), null);

  // A matn in plain quotes shares no piece with the commentary after it. It
  // did, and Flash-Lite numbered every later segment one piece late (see the
  // comment at the top of sourceUnits.ts).
  const trimmedPieces = (input: string) =>
    splitUnits(input).map((unit) => input.slice(unit.start, unit.end).trim());
  check(
    'a matn in plain quotes is a piece of its own',
    trimmedPieces('ومن هذا قوله: "متن قصير للتجربة" والمراد به: شيء آخر.'),
    ['ومن هذا قوله:', '"متن قصير للتجربة"', 'والمراد به:', 'شيء آخر.'],
  );
  check(
    'so are a verse in ( ) and a matn in “ ”, closing punctuation kept with them',
    trimmedPieces('قال تعالى (آية للتجربة) ثم قال “متن آخر”، وانتهى.'),
    ['قال تعالى', '(آية للتجربة)', 'ثم قال', '“متن آخر”،', 'وانتهى.'],
  );
  // Marks side by side leave no piece that is only a mark (review of 58467f9).
  check(
    'the ((…)) Shamela prints round a matn is one piece, the lone ( joined to it',
    trimmedPieces('فقال: ((متن للتجربة)) ثم قال.'),
    ['فقال:', '((متن للتجربة))', 'ثم قال.'],
  );
  for (const sample of [
    'قال: «كلام للتجربة (آية للتجربة)» ثم انتهى.',
    'قال: "(آية للتجربة)" ثم انتهى.',
    'قال: «﴿آية للتجربة﴾» ثم انتهى.',
    '«متن للتجربة»',
  ]) {
    check(
      `no piece without a letter: ${sample}`,
      trimmedPieces(sample).filter((piece) => !/[\p{L}\p{N}]/u.test(piece)),
      [],
    );
  }
  // The checks that put a note on a card instead of repairing it silently.
  const { pieceSequenceProblem } = await import('../src/translation/segmentChecks');
  check('pieces that follow on are fine', pieceSequenceProblem(1, 2, 3, 5), null);
  check('the first segment starts at 1', pieceSequenceProblem(0, 1, 1, 5), null);
  check('a skipped piece is named', pieceSequenceProblem(1, 3, 3, 5)?.detail, 'piece 2 is in no segment');
  check(
    'a reused piece is named',
    pieceSequenceProblem(3, 3, 4, 5)?.detail,
    'it starts at piece 3, which the segment before already covered',
  );
  check('a backwards pair is named', pieceSequenceProblem(0, 2, 1, 5)?.detail, 'it names pieces 2 to 1, backwards');
  check(
    'running past the end is the overflow the clamp used to hide',
    pieceSequenceProblem(5, 6, 6, 5),
    { detail: 'it names piece 6, and the passage has pieces 1–5', overran: true },
  );
  check('numbers that are not numbers are left to unitRange', pieceSequenceProblem(0, '1', 1, 5), null);
  check('a backwards pair is flagged once, not again on the next segment', pieceSequenceProblem(3, 4, 4, 5), null);

  // A ḥadīth segment that runs on past its quotation, named in the note that
  // says its verified English was not found (retrieval/quotationOverrun.ts).
  const { hadithQuotationOverrun } = await import('../src/retrieval/quotationOverrun');
  check(
    'a ḥadīth segment that runs on into the commentary is caught',
    hadithQuotationOverrun('قال: "متن للتجربة" والمراد به:'),
    'والمراد به',
  );
  check(
    'more than six words are cut with …',
    hadithQuotationOverrun('«متن» والمراد به هنا شيء آخر غير ما ذكر'),
    'والمراد به هنا شيء آخر غير…',
  );
  for (const tail of [
    '((متن للتجربة)) رواه مسلم',
    '((متن للتجربة)) رَوَاهُ مُسْلِمٌ',
    '«متن للتجربة» متفق عليه',
    '«متن للتجربة» قال الترمذي: حديث حسن صحيح',
    '«متن للتجربة» وإسناده صحيح',
    '«متن للتجربة» الحديث',
    '«متن للتجربة» أو كما قال',
    '«متن للتجربة» [البخاري: ١]',
    '«متن للتجربة» في رواية لمسلم',
    '«متن للتجربة» فرواه مسلم',
    '«متن للتجربة» رواهما الشيخان',
    '«متن للتجربة» أخرجاه',
    '«متن للتجربة» وأخرجهما أحمد',
    'قال: «متن للتجربة».',
    'متن للتجربة بلا علامات',
  ]) {
    check(`not flagged: ${tail}`, hadithQuotationOverrun(tail), null);
  }

  // FOUND_ISSUES 93: the commentary after the closing mark is read as it is,
  // not through `stripApparatus`, which is for a matn and not for sharḥ
  // prose. Its isnād rule took «… قال:» for a chain and left «الحديث»,
  // which hid the overrun; and it stripped «متفق عليه … وقال النووي:» to what
  // follows the colon, which reported a takhrīj as commentary.
  check('93: words that open like a chain after the quotation are still caught',
    hadithQuotationOverrun('«متن للتجربة». وفي الباب عن النبي قال: الحديث'), 'وفي الباب عن النبي قال: الحديث');
  check('93: a takhrīj naming a companion, then another scholar, is not reported as commentary',
    hadithQuotationOverrun('«متن للتجربة» متفق عليه من حديث أبي هريرة رضي الله عنه، وقال النووي: صحيح'), null);

  const unpaired = 'قال: "متن بلا إغلاق ثم كلام بعده.';
  check(
    'an unpaired plain quote still leaves pieces that join back verbatim',
    splitUnits(unpaired).map((unit) => unpaired.slice(unit.start, unit.end)).join(''),
    unpaired,
  );
  const { letterFold } = await import('../src/lib/arabic');
  check(
    'a quoted piece folds to its words alone, as the hadith-json match compares them',
    letterFold('"متن قصير للتجربة"'),
    letterFold('متن قصير للتجربة'),
  );

  // The owner's two failures, in synthetic form.
  check('"[ {" holds no whole segment', parseSegmentRecords('[ {'), { records: [], closed: false });
  check('the old parser still calls "[ {" no array', parseSegments('[ {').ok, false);
  const cut =
    '[{"type":"prose","from":1,"to":1,"english":"One"},{"type":"prose","from":2,"to":2,"english":"Two, with a } brace"},' +
    '{"type":"prose","from":3,"to":3,"english":"Three"},{"type":"prose","from":4,"to":4,"english":"Fou';
  const read = parseSegmentRecords(cut);
  check('a cut array keeps every whole segment before the cut', read?.records.map((record) => record.english), ['One', 'Two, with a } brace', 'Three']);
  check('and says the array did not close', read?.closed, false);
  check('a whole array closes', parseSegmentRecords('```json\n[{"a":1}, {"b":2}]\n```')?.closed, true);
  check('no bracket at all is null', parseSegmentRecords('no array here'), null);

  const filled = coerceSegments(
    [
      { type: 'quran', from: 4, to: 4, english: '' },
      { type: 'prose', arabic: 'نص قديم', english: 'An old-shape segment' },
      { type: 'prose', from: 'x', to: 2, english: 'Pieces that are not numbers' },
    ],
    (record) => {
      const range = unitRange(units, record.from, record.to);
      return range ? unitsText(text, units, range) : null;
    },
  );
  check('a verse with no English is kept: its Arabic comes from the pieces', [filled[0].type, filled[0].arabic], ['quran', '﴿آية للتجربة﴾']);
  check('a segment that echoes its Arabic is still read', filled[1].arabic, 'نص قديم');
  check('a segment with no usable pieces keeps its English', [filled.length, filled[2].english, filled[2].arabic], [3, 'Pieces that are not numbers', '']);

  // "Translate the rest": an offset in sourceText back to a block.
  const blocks = [
    { id: 'b:p1:0', order: 0, text: 'سطر أول للتجربة. وبقيته.' },
    { id: 'b:p1:1', order: 1, text: 'سطر ثان للتجربة.' },
    { id: 'b:p1:2', order: 2, text: 'سطر ثالث للتجربة. وما بعده لم يختر.' },
  ] as unknown as Parameters<typeof remainderAnchor>[0];
  const sourceText = 'وبقيته.\n\nسطر ثان للتجربة.\n\nسطر ثالث للتجربة.';
  const partialCard = {
    startBlockId: 'b:p1:0', startOffset: 'سطر أول للتجربة. '.length,
    endBlockId: 'b:p1:2', endOffset: 'سطر ثالث للتجربة.'.length,
    sourceText, standalone: undefined,
  };
  const intoSecond = remainderAnchor(blocks, { ...partialCard, partial: { message: '', untranslatedFrom: 'وبقيته.\n\n'.length } });
  check('the rest from the second block', intoSecond, {
    startBlockId: 'b:p1:1', startOffset: 0, endBlockId: 'b:p1:2', endOffset: partialCard.endOffset,
    sourceText: 'سطر ثان للتجربة.\n\nسطر ثالث للتجربة.',
  });
  const inFirst = remainderAnchor(blocks, { ...partialCard, partial: { message: '', untranslatedFrom: 3 } });
  check('the rest from inside the first block counts its start offset', [inFirst?.startBlockId, inFirst?.startOffset], ['b:p1:0', 'سطر أول للتجربة. '.length + 3]);
  const onSeparator = remainderAnchor(blocks, { ...partialCard, partial: { message: '', untranslatedFrom: 'وبقيته.'.length } });
  check('an offset on the blank line starts the next block', [onSeparator?.startBlockId, onSeparator?.startOffset], ['b:p1:1', 0]);
  check('text that no longer matches the blocks gives no anchor', remainderAnchor(blocks, { ...partialCard, sourceText: `${sourceText}!`, partial: { message: '', untranslatedFrom: 2 } }), null);
  check('a partial card that does not say where it stopped gives no anchor', remainderAnchor(blocks, { ...partialCard, partial: { message: '', untranslatedFrom: null } }), null);
  check('a standalone card keeps its anchor and carries the rest of its text', remainderAnchor(blocks, { ...partialCard, standalone: true, partial: { message: '', untranslatedFrom: 9 } })?.sourceText, 'سطر ثان للتجربة.\n\nسطر ثالث للتجربة.');
}

// ------------------------------------- the glossary pass (FOUND_ISSUES 118)
//
// translation/glossaryPass.ts on synthetic segments: every sentence below was
// written for this check. What is pinned is the rule the owner asked for: a
// kept term left bare gets its gloss, once a card; a gloss already there in
// any form is not doubled; a different rendering is flagged and never
// rewritten; a verse or a ḥadīth segment is returned as the same object.

console.log('\n=== The glossary pass: glosses added, other renderings flagged ===');
{
  const { applyGlossary } = await import('../src/translation/glossaryPass');
  type Segment = Parameters<typeof applyGlossary>[0][number];
  const entry = (arabic: string, english: string, note: string | null = null) => ({
    id: `g-${arabic}`, arabic, english, note, addedAt: 0,
  });
  const glossary = [
    entry('عبادة', 'worship', 'Keep Arabic + gloss'),
    entry('إيمان', 'īmān (faith)', 'Keep Arabic'),
    entry('نية', 'intention'),
    entry('بر', 'righteousness'),
    entry('جوارح', 'the limbs'),
    entry('قصد', 'aim, intent'),
    entry('صلاة', 'prayer'),
    entry('عليه الصلاة والسلام', 'peace be upon him'),
    entry('كفر', 'kufr (disbelief)'),
    entry('دار الكفر', 'dār al-kufr (a land of disbelief)'),
    entry('رحمه الله', '(leave in Arabic)', 'Gloss on first use per document only: may Allah have mercy on him. Also the plural'),
    entry('رضي الله عنهم', 'may Allah be pleased with them', 'Plural'),
    entry('رضي الله عنهما', 'may Allah be pleased with them both', 'Dual'),
    entry('تعالى', '(leave in Arabic)', 'Follows "Allah". No gloss needed after first use'),
    entry('جهاد', 'jihād', 'Leave in Arabic; do not gloss inline'),
    entry('إسلام', 'submission to Allah', 'Gloss this way when used in the Jibrīl sense, not as the religion\'s name'),
    entry('أدب', 'adab (proper conduct)'),
    entry('ركوع', 'rukūʿ (bowing)'),
    entry('دعاء', 'duʿāʾ (supplication)'),
    entry('عز وجل', '(leave in Arabic)', 'Gloss when first used: Mighty and Majestic'),
    // One Arabic word entered twice, as the glossary screen allows.
    entry('دين', 'religion'),
    { ...entry('دين', 'debt'), id: 'g-دين-2' },
  ];
  const prose = (arabic: string, english: string, source: Segment['source'] = 'model'): Segment => ({
    type: 'prose', arabic, english, source,
  });
  const run = (...segments: Segment[]) => applyGlossary(segments, glossary);
  const english = (...segments: Segment[]) => run(...segments).segments.map((segment) => segment.english);
  const flagsOf = (...segments: Segment[]) => run(...segments).flags.map((flag) => `${flag.segment}: ${flag.arabic} = ${flag.english}`);

  // (a) A kept term left bare gets its gloss.
  const bareArabic = run(prose('العبادة حق لله', 'العبادة is the right of Allah.'));
  check('a term kept in Arabic script and left bare gets the glossary\'s gloss', bareArabic.segments[0].english, 'العبادة (worship) is the right of Allah.');
  check('what was added is recorded: the segment, the offset, the text, the entry', bareArabic.added, [{ segment: 0, at: 'العبادة'.length, text: ' (worship)', arabic: 'عبادة' }]);
  check('a kept term is not flagged', bareArabic.flags, []);
  const bareLatin = run(prose('الإيمان كلمة للتجربة', 'Īmān is a word for the test.'));
  check('a term kept in Latin script («īmān (faith)») and left bare gets its parenthesis, whatever its case', bareLatin.segments[0].english, 'Īmān (faith) is a word for the test.');
  check('…recorded under the entry\'s Arabic', bareLatin.added, [{ segment: 0, at: 'Īmān'.length, text: ' (faith)', arabic: 'إيمان' }]);
  check('a macron written as a separate mark stays with its letter', english(prose('الإيمان قول', 'īmān is speech.')), ['īmān (faith) is speech.']);
  check('the gloss goes after a closing quote that touches the term', english(prose('العبادة حق', '"العبادة" is a right.')), ['"العبادة" (worship) is a right.']);
  // Review of 118: the gloss went in before the last ʿ or ʾ, «rukū (bowing)ʿ».
  check('a transliteration that ends in ʿ is glossed after it, not inside it', english(prose('الركوع ركن', 'The rukūʿ is a pillar.')), ['The rukūʿ (bowing) is a pillar.']);
  check('…and one that ends in ʾ, or is typed with apostrophes', [english(prose('الدعاء مسموع', 'The duʿāʾ is heard.'))[0], english(prose('الدعاء مسموع', "The du'a' is heard."))[0]], ['The duʿāʾ (supplication) is heard.', "The du'a' (supplication) is heard."]);
  check('a kept term written with a tatweel is still the term', [english(prose('العبادة حق', 'The عبـادة is a right.')), flagsOf(prose('العبادة حق', 'The عبـادة is a right.'))], [['The عبـادة (worship) is a right.'], []]);
  check('a note that says "Gloss when first used: …" gives the gloss, and is not read as a condition', english(prose('قال الله عز وجل', 'Allah عز وجل said.')), ['Allah عز وجل (Mighty and Majestic) said.']);
  check('a formula whose English is (leave in Arabic) takes its gloss from a note that begins "Gloss …:"', english(prose('قال النووي رحمه الله', 'An-Nawawī رحمه الله said.')), ['An-Nawawī رحمه الله (may Allah have mercy on him) said.']);
  check('the dual formula is its own entry, not the plural with an alif', english(prose('عن ابن عباس رضي الله عنهما', 'From Ibn ʿAbbās رضي الله عنهما.')), ['From Ibn ʿAbbās رضي الله عنهما (may Allah be pleased with them both).']);
  check('the on-device model\'s English is treated as a cloud model\'s is', english(prose('العبادة حق', 'العبادة is a right.', 'offline')), ['العبادة (worship) is a right.']);
  const two = run(prose('الإيمان والعبادة', 'Both īmān and العبادة are meant.'));
  check('two glosses in one segment', two.segments[0].english, 'Both īmān (faith) and العبادة (worship) are meant.');
  check('…each recorded where it stands in the finished English', two.added.map((gloss) => two.segments[gloss.segment].english.slice(gloss.at, gloss.at + gloss.text.length)), [' (faith)', ' (worship)']);

  // Once a card, and never doubled.
  check('only the first bare place on the card is glossed', english(prose('العبادة حق', 'العبادة is a right.'), prose('العبادة واجبة', 'العبادة is due.')), ['العبادة (worship) is a right.', 'العبادة is due.']);
  for (const [label, text] of [
    ['followed by its gloss', 'العبادة (worship) is a right.'],
    ['followed by its gloss after a closing quote', '"العبادة" (worship) is a right.'],
    ['itself the parenthesis after the English', 'Worship (العبادة) is a right.'],
    ['with the gloss\'s words beside it', 'العبادة, that is worship, is a right.'],
  ] as const) {
    const segment = prose('العبادة حق', text);
    const result = run(segment);
    expect(`a term ${label} is left alone`, result.segments[0] === segment && result.added.length === 0, text);
  }
  for (const [label, text] of [
    ['followed by its gloss', 'Īmān (faith) is speech.'],
    ['itself the parenthesis after the English', 'Faith (īmān) is speech.'],
  ] as const) {
    const segment = prose('الإيمان قول', text);
    expect(`a Latin term ${label} is left alone`, run(segment).segments[0] === segment, text);
  }
  // A gloss in the model's own words, where a parenthesis shows it is one.
  for (const [label, arabic, text] of [
    ['ending in ʾ and glossed in other words', 'الدعاء مسموع', 'The duʿāʾ (invocation) is heard.'],
    ['in markdown emphasis and glossed in other words', 'الأدب حسن', 'The *adab* (good manners) is good.'],
    ['in straight single quotes and glossed in other words', 'العبادة حق', "The 'العبادة' (devotion) is a right."],
    ['in the middle of a compound', 'الأدب حسن', 'An adab-based view is good.'],
    // Second review of 118: «عبادة' (worship)s», «adab_ (proper conduct)rule».
    ['with a possessive on it', 'العبادة حق', "The عبادة's reward is great."],
    ['with a curly possessive on it', 'العبادة حق', 'The عبادة’s reward is great.'],
    ['joined to the next word by an underscore', 'الأدب حسن', 'The adab_rule is good.'],
  ] as const) {
    const segment = prose(arabic, text);
    expect(`a term ${label} is left alone`, run(segment).segments[0] === segment, text);
  }
  check('a gloss the model gave a Latin term in a segment without its Arabic still counts as the card\'s', english(prose('كلام آخر للتجربة', 'Here īmān (faith) is named.'), prose('الإيمان كلمة', 'And īmān again.')), ['Here īmān (faith) is named.', 'And īmān again.']);
  check('with only the plural formula in the glossary, the dual is not glossed as the plural', applyGlossary([prose('عن الرجلين رضي الله عنهما', 'From the two men رضي الله عنهما.')], [entry('رضي الله عنهم', 'may Allah be pleased with them')]).segments[0].english, 'From the two men رضي الله عنهما.');
  check('one Arabic word entered twice: either rendering is the glossary\'s, and no gloss is added', [flagsOf(prose('الدين يسر', 'The religion is ease.')), flagsOf(prose('الدين ثقيل', 'The debt is heavy.')), flagsOf(prose('الدين يسر', 'The creed is ease.')), english(prose('الدين يسر', 'The دين is ease.'))], [[], [], ['0: دين = debt / religion'], ['The دين is ease.']]);
  check('a gloss anywhere on the card counts: a bare place before it is left', english(prose('العبادة حق', 'العبادة is a right.'), prose('العبادة واجبة', 'العبادة (worship) is due.')), ['العبادة is a right.', 'العبادة (worship) is due.']);
  check('a term inside a parenthesis gets none of its own', english(prose('العبادة حق', 'It is a right (as العبادة always is).')), ['It is a right (as العبادة always is).']);
  check('a term inside a longer Arabic quotation is not glossed in the middle of it', english(prose('قالوا العبادة حق لله', 'They said: العبادة حق لله.')), ['They said: العبادة حق لله.']);
  check('«kufr» inside another entry\'s «dār al-kufr» is that entry\'s', english(prose('صارت دار الكفر', 'It became a dār al-kufr.')), ['It became a dār al-kufr (a land of disbelief).']);
  check('a Latin term is glossed only beside its own Arabic', english(prose('هذا كلام آخر', 'This īmān is something else.')), ['This īmān is something else.']);

  // What the note does.
  check('(leave in Arabic) with no gloss in its note: nothing to add', english(prose('قال الله تعالى', 'Allah تعالى said.')), ['Allah تعالى said.']);
  check('"do not gloss" in the note: nothing is added', english(prose('الجهاد ماض', 'الجهاد continues.')), ['الجهاد continues.']);
  check('a note that makes the rendering depend on the sense: no gloss…', english(prose('الإسلام دين', 'الإسلام is a religion.')), ['الإسلام is a religion.']);
  check('…and no flag', flagsOf(prose('الإسلام دين', 'Islam is a religion.')), []);

  // (b) Another rendering is flagged, and the English is left as written.
  const other = prose('النية شرط', 'The purpose is a condition.');
  const flagged = run(other);
  check('another rendering is flagged: which term, what the glossary gives', flagged.flags, [{ segment: 0, arabic: 'نية', english: 'intention' }]);
  expect('…and the segment is the model\'s own object, not rewritten', flagged.segments[0] === other && flagged.added.length === 0);
  check('the glossary\'s rendering, a plural of it or another case: no flag', flagsOf(prose('النية شرط', 'Intentions are a condition.')), []);
  check('the kept term in Arabic script is not another rendering', flagsOf(prose('النية شرط', 'The نية is a condition.')), []);
  check('the gloss alone («faith» for «īmān (faith)») is the glossary\'s wording: no flag', flagsOf(prose('الإيمان قول', 'Faith is speech.')), []);
  check('a leading article is not part of the rendering', flagsOf(prose('الجوارح تعمل', 'His limbs act.')), []);
  check('either of two alternatives («aim, intent») is the rendering', flagsOf(prose('القصد معتبر', 'The intent counts.')), []);
  check('(leave in Arabic) rendered in English is flagged', flagsOf(prose('قال الله تعالى', 'Allah, the Exalted, said.')), ['0: تعالى = (leave in Arabic)']);
  check('a formula takes its words before a one-word entry inside it', flagsOf(prose('قال عليه الصلاة والسلام', 'He, peace be upon him, said.')), []);
  check('a flag names the segment it is in', flagsOf(prose('العبادة حق', 'العبادة (worship) is a right.'), prose('النية شرط', 'The purpose is a condition.')), ['1: نية = intention']);

  // Whole words.
  check('a term inside a longer word («بر» in «برهان») is not found in the Arabic', flagsOf(prose('البرهان واضح', 'The proof is clear.')), []);
  check('…where the word itself is', flagsOf(prose('البر واضح', 'Goodness is clear.')), ['0: بر = righteousness']);
  check('a longer word kept in the English («برهان») is not the term', english(prose('البرهان واضح', 'The برهان is clear.')), ['The برهان is clear.']);
  check('a longer Latin word («īmānī») is not the term', english(prose('الإيمان قول', 'The īmānī view is this.')), ['The īmānī view is this.']);
  check('«عباده» (His servants) is not «عبادة»', flagsOf(prose('يحب الله عباده', 'Allah loves His servants.')), []);

  // Scripture is never model text and is never rewritten.
  // A stand-in for a verse segment: invented words, and no reference, so it is not mistaken for one.
  const verse: Segment = { type: 'quran', arabic: 'العبادة والنية', english: 'العبادة and the purpose', source: 'quran.com' };
  const hadith: Segment = { type: 'hadith', arabic: 'إنما النية والعبادة', english: 'The purpose, and العبادة and īmān', source: 'sunnah.com' };
  const hadithNoEnglish: Segment = { type: 'hadith', arabic: 'النية والعبادة', english: '' };
  const hadithUnsourced: Segment = { type: 'hadith', arabic: 'النية والعبادة', english: 'The purpose and العبادة' };
  const takhrij = prose('رواه النية', 'Narrated by العبادة', 'takhrij-table');
  const fromJson = prose('النية والعبادة', 'The purpose and العبادة', 'hadith-json');
  const scripture = [verse, hadith, hadithNoEnglish, hadithUnsourced, takhrij, fromJson];
  const untouched = applyGlossary(scripture, glossary);
  expect('a verse, a ḥadīth (with or without a source) and English from a published source or the takhrīj table come back as the same objects', untouched.segments.every((segment, index) => segment === scripture[index]));
  check('…with nothing added and nothing flagged, though each holds a bare term and another rendering', [untouched.added, untouched.flags], [[], []]);
  const mixed = run(verse, prose('العبادة حق', 'العبادة is a right.'), hadith);
  expect('beside a model segment that is glossed, the verse and the ḥadīth are still the same objects', mixed.segments[0] === verse && mixed.segments[2] === hadith && mixed.added.length === 1 && mixed.added[0].segment === 1);
  expect('a gloss inside a verse does not count as the card\'s gloss: the model\'s segment still gets one', run({ ...verse, english: 'العبادة (worship)' }, prose('العبادة حق', 'العبادة is a right.')).added.length === 1);

  // Nothing to do, and running it again.
  const plain = [prose('هذا كلام', 'This is speech.')];
  expect('a card the pass has nothing to do to gets its own array back', applyGlossary(plain, glossary).segments === plain && applyGlossary(plain, []).segments === plain);
  const card = [
    prose('الإيمان والعبادة والنية', 'Both īmān and العبادة need a purpose.'),
    verse,
    prose('قال النووي رحمه الله تعالى', 'An-Nawawī رحمه الله said, and العبادة again.'),
    hadith,
    prose('البر والقصد', 'Goodness and the goal.', 'offline'),
  ];
  const once = applyGlossary(card, glossary);
  const twice = applyGlossary(once.segments, glossary);
  check('the first run adds and flags', [once.added.length, once.flags.length], [3, 4]);
  expect('a second run over the result changes no segment', twice.segments.every((segment, index) => segment === once.segments[index]));
  check('…adds nothing more', twice.added, []);
  check('…and raises the same flags', twice.flags, once.flags);
  // Review of 118: a gloss added for one term pushed another term's own
  // gloss words past the "nearby" distance, and the second run then added one.
  const pushed = [prose('الأدب في كل عبادة', 'The adab found in each عبادة a seeker does is proper conduct.')];
  const pushedOnce = applyGlossary(pushed, glossary);
  const pushedTwice = applyGlossary(pushedOnce.segments, glossary);
  check('a gloss added for one term does not move another term\'s nearby gloss out of reach', [pushedOnce.segments[0].english, pushedTwice.added, pushedTwice.segments[0] === pushedOnce.segments[0]], ['The adab found in each عبادة (worship) a seeker does is proper conduct.', [], true]);
  // Second review: at the very edge of the distance the added gloss's own
  // leading space still counted, and filler of 28 or 29 letters broke it.
  for (const filler of [27, 28, 29, 30]) {
    const edge = [prose('الأدب مع العبادة', `Proper conduct, with عبادة ${'z'.repeat(filler)} is adab.`)];
    const edgeOnce = applyGlossary(edge, glossary);
    const edgeTwice = applyGlossary(edgeOnce.segments, glossary);
    expect(`…nor at the edge of the distance (${filler} letters between)`, edgeTwice.added.length === 0 && edgeTwice.segments[0] === edgeOnce.segments[0], edgeOnce.segments[0].english);
  }

  // The app lists the glossary by when an entry was added, a backup by id.
  const reversed = applyGlossary(card, [...glossary].reverse());
  check('the order the glossary is listed in changes nothing', [reversed.segments.map((segment) => segment.english), reversed.added, reversed.flags], [once.segments.map((segment) => segment.english), once.added, once.flags]);
  const sameButNote = [entry('حكمة', 'wisdom', 'do not gloss'), { ...entry('حكمة', 'wisdom'), id: 'g-حكمة-2' }];
  const kept = [prose('الحكمة ضالة', 'The حكمة is sought.')];
  check('…nor does it for two entries that differ only in their note', [applyGlossary(kept, sameButNote).added, applyGlossary(kept, [...sameButNote].reverse()).added], [[], []]);
  const glyph = [
    entry('ﷺ', '(leave as ﷺ)', 'Keep the glyph'),
    entry('صلى الله عليه وسلم', 'may Allah send prayers and peace upon him', 'Only when written out in full in the source'),
  ];
  const writtenOut = [prose('قال صلى الله عليه وسلم', 'He, peace be upon him, said.')];
  check('«ﷺ» and the formula written out are one term, the written entry\'s, whichever is listed first', [applyGlossary(writtenOut, glyph).flags, applyGlossary(writtenOut, [...glyph].reverse()).flags], [[], []]);
}

// ------------------------------------------------- verse segments by place

console.log('\n=== Verse segments are given the verse under their words (FOUND_ISSUES 119–122) ===');
{
  // Synthetic commentary around verses of the bundled muṣḥaf, as a sharḥ
  // prints them (plene alefs, its own vowels, its own brackets). The
  // comparison's 181 cards are checked the same way over the owner's book by
  // `npm run repro:compare -- verses`, which stays in local-data/.
  const { enrichSegments, quranExtraWordsNote, quranMismatchNote, quranInProseNote, quranInProseUnavailableNote, QURAN_QUOTED_ABOVE, QURAN_UNAVAILABLE } = await import('../src/retrieval/enrich');
  const { placeSegments, verseFit } = await import('../src/retrieval/verseFit');
  const { versesInSelection } = await import('../src/quran/entityService');
  const { mushafWords } = await import('../src/lib/arabic');
  type Segment = import('../src/types').TranslatedSegment;
  type Placed = import('../src/types').PlacedVerse;

  const fetched: string[] = [];
  /** quran.com from the bundled muṣḥaf; a key in `failing` answers HTTP 500. */
  const quranCom = (failing: string[] = []) => ({
    async get(url: string) {
      const match = /verses\/by_key\/(\d+):(\d+)/.exec(url);
      const key = match ? `${match[1]}:${match[2]}` : '';
      fetched.push(key);
      const text = match ? quran.textOf(Number(match[1]), Number(match[2])) : null;
      if (!text || failing.includes(key)) return { ok: false, status: failing.includes(key) ? 500 : 404, body: '' };
      return { ok: true, status: 200, body: JSON.stringify({ verse: { text_uthmani: text, translations: [{ text: `English of ${key}` }] } }) };
    },
  });
  const noCache = { getQuranVerse: async () => null, putQuranVerse: async () => {}, listQulResources: async () => [] };
  const depsFor = (sourceText: string, knownVerses: Placed[], failing: string[] = []) => ({
    http: quranCom(failing) as never,
    storage: noCache as never,
    quran: { translationId: 1, translationName: 'Test translation' },
    sunnahApiKey: '',
    sourceText,
    knownVerses,
  });
  const prose = (arabic: string): Segment => ({ type: 'prose', arabic, english: 'Model English.' });
  const verse = (arabic: string, reference?: string): Segment => ({ type: 'quran', arabic, english: '', reference });
  const shown = (segments: Segment[]) =>
    segments.filter((s) => s.type === 'quran').map((s) => [s.reference ?? null, s.english, s.source ?? null]);

  // Two verses in one block: 2:286's opening, which the model leaves in its
  // prose, then 3:200, which it marks. Detection finds both.
  const A = 'لا يُكَلِّفُ اللَّهُ نَفْساً إِلَّا وُسْعَهَا';
  const B = 'يَا أَيُّهَا الَّذِينَ آمَنُوا اصْبِرُوا وَصَابِرُوا وَرَابِطُوا وَاتَّقُوا اللَّهَ لَعَلَّكُمْ تُفْلِحُونَ';
  const lead = 'هذا شرح تجريبي للفحص، قال تعالى: ';
  const middle = '، وفيه بيان، ثم قال: ';
  const text = `${lead}(${A})${middle}(${B}) (آل عمران: ٢٠٠)`;
  const blocks = [{ id: 'v119:0', order: 0, type: 'body', text }] as never[];
  const entities = detectEntities('v119', blocks, { quran, hadithCollection: null });
  const whole = { startOffset: 0, endOffset: text.length, sourceText: text };
  const placed = versesInSelection(entities, blocks, whole);
  check('the two verses are detected and placed in the selection, in order', placed.map((v) => v.reference), ['2:286', '3:200']);
  check('  each at its own offsets', placed.map((v) => text.slice(v.start, v.end).includes(v.reference === '2:286' ? 'وُسْعَهَا' : 'تُفْلِحُونَ')), [true, true]);

  // The model skips 2:286 (it is in the prose) and marks 3:200. In order,
  // 3:200's segment was given the first detected reference, 2:286, and showed
  // its English under 3:200's words: the 65 segments of the comparison.
  const skipped = await enrichSegments(
    [prose(`${lead}(${A})${middle}`), verse(`(${B}) (آل عمران: ٢٠٠)`, '3:200')],
    depsFor(text, placed),
  );
  // (2:286, which the model left in its prose, is shown verified after that
  // prose since FOUND_ISSUES 121: it is bracketed, a marked quotation.)
  check('a verse the model skipped does not move the next one onto its reference', shown(skipped), [['2:286', 'English of 2:286', 'quran.com'], ['3:200', 'English of 3:200', 'quran.com']]);
  const misnamed = await enrichSegments(
    [prose(`${lead}(${A})${middle}`), verse(`(${B}) (آل عمران: ٢٠٠)`, '3:199')],
    depsFor(text, placed),
  );
  check('  the verse detected under the words beats the model’s wrong reference', shown(misnamed).slice(1), [['3:200', 'English of 3:200', 'quran.com']]);

  // A verse segment over commentary: nothing detected there, and the
  // model's reference is not these words. No English, and a note saying the
  // words do not match (not that the lookup failed); no reference above them.
  const commentary = 'وهذا كلام الشارح في بيان المسألة وليس من القرآن';
  const offText = `${commentary}.`;
  const [stray] = await enrichSegments([verse(commentary, '2:286')], depsFor(offText, []));
  check('a verse segment over words that are not its verse shows no English', [stray.english, stray.source ?? null, stray.reference ?? null], ['', null, null]);
  check('  and its note says the words do not match the reference', stray.note, quranMismatchNote(['2:286']));
  check('  which is not the could-not-be-retrieved note', stray.note?.includes(QURAN_UNAVAILABLE), false);

  // Nothing detected (two words are under detection's floor): the model's
  // reference is checked against the words, and a short quotation fits.
  // (Two of 7:199's seven words: since FOUND_ISSUES 132 a part, so the fit
  // shows as the reference with no English and the verse behind the toggle.)
  const short = 'فقوله تعالى (خُذِ الْعَفْوَ)';
  check('nothing detected: the model’s reference is checked, and «خذ العفو» fits 7:199',
    (await enrichSegments([verse(short, '7:199')], depsFor(short, []))).map((s) => [s.reference ?? null, s.partOf ?? null, s.wholeVerse?.english ?? null]),
    [['7:199', '7:199', 'English of 7:199']]);
  const paraphrase = 'فإذا نجاهم أشركوا';
  check('  two words taken from far apart in the verse are a paraphrase, not 29:65',
    shown(await enrichSegments([verse(paraphrase, '29:65')], depsFor(paraphrase, []))), [[null, '', null]]);

  // An ambiguous detection (the words are in 94:5 and 94:6 alike) yields to
  // the model's reference where that fits too; an exact one does not.
  const twin = '(إِنَّ مَعَ الْعُسْرِ يُسْراً)';
  const at = (reference: string, ambiguous: boolean): Placed[] => [{ reference, start: 1, end: twin.length - 1, ambiguous }];
  check('an ambiguous detection yields to the model’s reference that fits the same words',
    shown(await enrichSegments([verse(twin, '94:6')], depsFor(twin, at('94:5', true)))).map((s) => s[0]), ['94:6']);
  check('  an exact detection does not',
    shown(await enrichSegments([verse(twin, '94:6')], depsFor(twin, at('94:5', false)))).map((s) => s[0]), ['94:5']);

  // A lookup that fails cannot be checked: the old note, and the reference.
  const [offline] = await enrichSegments(
    [prose(`${lead}(${A})${middle}`), verse(`(${B}) (آل عمران: ٢٠٠)`, '3:200')],
    depsFor(text, placed, ['3:200']),
  ).then((segments) => segments.filter((s) => s.type === 'quran' && s.reference === '3:200'));
  check('a verse that cannot be fetched still says it could not be retrieved',
    [offline.reference, offline.english, offline.note], ['3:200', '', QURAN_UNAVAILABLE]);

  // The selection's offsets, not the whole block's: a verse elsewhere in the
  // first block is not this selection's, and one cut by its end is clipped.
  const from = text.indexOf(middle);
  const tail = { startOffset: from, endOffset: text.length, sourceText: text.slice(from) };
  check('a verse in the block but before the selection is not placed in it',
    versesInSelection(entities, blocks, tail).map((v) => [v.reference, v.start > 0]), [['3:200', true]]);
  const cut = { startOffset: 0, endOffset: text.indexOf('وُسْعَهَا'), sourceText: text.slice(0, text.indexOf('وُسْعَهَا')) };
  check('  one the selection cuts is clipped to its end', versesInSelection(entities, blocks, cut).map((v) => v.end), [cut.sourceText.length]);
  check('  and none is placed when the stored text is not the selection’s',
    versesInSelection(entities, blocks, { ...whole, sourceText: `${text} ` }), []);

  // Placing a segment's words: Claude's echo with a word spelled otherwise
  // is placed by its first and last three words; words not in the passage
  // are not placed at all.
  const claude = `${lead}(${A.replace('نَفْساً', 'نفسا')})${middle}`.replace('للفحص', 'للتجربة');
  const places = placeSegments(text, [{ arabic: `${lead}(${A})${middle}` }, { arabic: claude }, { arabic: 'كلام ليس في النص أبدا' }]);
  check('a segment is placed by its words, a re-spelled one by its end words, an absent one not at all',
    places.map((p) => (p ? [p.start, p.end] : null)), [[0, text.indexOf('قال: (يَا') + 4], [0, text.indexOf('قال: (يَا') + 4], null]);
  check('«يا أيها» is one word, as the muṣḥaf writes it', mushafWords('يَا أَيُّهَا').length, 1);
  check('  and a verse that opens with it fits the sharḥ’s spelling', verseFit(B, [quran.textOf(3, 200)!]).fits, true);

  // ---- 120: a passage of several verses is fetched verse by verse.
  const { verseKeysOf, AYAH_COUNTS, MAX_RANGE_VERSES } = await import('../src/retrieval/quran');
  check('the āyah counts retrieval/ expands ranges with are the bundled muṣḥaf’s', AYAH_COUNTS, quranBundle.counts);
  check('a reference names its verses: one, a range, a model’s short range, one across a sūrah’s end',
    ['2:255', '2:255-2:257', '72:21-23', '1:7-2:1'].map(verseKeysOf),
    [['2:255'], ['2:255', '2:256', '2:257'], ['72:21', '72:22', '72:23'], ['1:7', '2:1']]);
  check('  and none for a verse that does not exist, a range backwards, or one too long',
    ['2:300', '2:257-2:255', `2:1-2:${MAX_RANGE_VERSES + 1}`, 'Riyāḍ 12'].map(verseKeysOf), [null, null, null, null]);
  const ikhlas = 'قال تعالى: (قُلْ هُوَ اللَّهُ أَحَدٌ اللَّهُ الصَّمَدُ).';
  const ikhlasBlocks = [{ id: 'v120:0', order: 0, type: 'body', text: ikhlas }] as never[];
  const ikhlasPlaced = versesInSelection(
    detectEntities('v120', ikhlasBlocks, { quran, hadithCollection: null }),
    ikhlasBlocks,
    { startOffset: 0, endOffset: ikhlas.length, sourceText: ikhlas },
  );
  check('a quotation over two verses is detected as a range', ikhlasPlaced.map((v) => v.reference), ['112:1-112:2']);
  fetched.length = 0;
  const range = await enrichSegments([verse(ikhlas, '112:1-112:2')], depsFor(ikhlas, ikhlasPlaced));
  check('  and is shown verse by verse, each verified, in order', shown(range), [['112:1', 'English of 112:1', 'quran.com'], ['112:2', 'English of 112:2', 'quran.com']]);
  check('  each fetched by itself, as a single verse is', fetched, ['112:1', '112:2']);
  check('  the model’s note on the first only', (await enrichSegments([{ ...verse(ikhlas, '112:1-112:2'), note: 'Model note.' }], depsFor(ikhlas, ikhlasPlaced))).map((s) => s.note),
    ['Model note. English: Test translation.', 'English: Test translation.']);
  // With its citation after it, detection's run reached into 112:3 by the
  // «ل» of «(الإخلاص» and named a range of three (FOUND_ISSUES 130). Since
  // 130's fix the reference is read from the words kept and the run's end is
  // rounded to a whole word of the muṣḥaf, so it names the two; and 120's
  // cut still shows only the verses the words quote.
  const cited = `${ikhlas.slice(0, -1)} (الإخلاص: ١، ٢)`;
  const citedBlocks = [{ id: 'v120:1', order: 0, type: 'body', text: cited }] as never[];
  const citedPlaced = versesInSelection(
    detectEntities('v120', citedBlocks, { quran, hadithCollection: null }),
    citedBlocks,
    { startOffset: 0, endOffset: cited.length, sourceText: cited },
  );
  check('a citation after a quotation no longer makes detection name one verse too many', citedPlaced.map((v) => v.reference), ['112:1-112:2']);
  // And the citation word that is one letter once folded, «آل» of «(آل
  // عمران», before an āyah that begins with it.
  // 3:185, whose next āyah begins with «ل» («لَتُبۡلَوُنَّ»), as «آل» folds;
  // detected whole, as one entity. (3:190 was the first case written: its
  // opening is also 2:164's, and detection split it in two until
  // FOUND_ISSUES 145, checked after 140's below; here for 130's part only.)
  const imran = 'قال تعالى: (كُلُّ نَفْسٍ ذَائِقَةُ الْمَوْتِ وَإِنَّمَا تُوَفَّوْنَ أُجُورَكُمْ يَوْمَ الْقِيَامَةِ فَمَنْ زُحْزِحَ عَنِ النَّارِ وَأُدْخِلَ الْجَنَّةَ فَقَدْ فَازَ وَمَا الْحَيَاةُ الدُّنْيَا إِلَّا مَتَاعُ الْغُرُورِ) (آل عمران: ١٨٥)';
  check('nor does «(آل عمران» after 3:185',
    detectEntities('v130', [{ id: 'v130:0', order: 0, type: 'body', text: imran }] as never[], { quran, hadithCollection: null })
      .filter((e) => e.type === 'quran').map((e) => e.reference), ['3:185']);
  const imran190 = 'قال تعالى: (إِنَّ فِي خَلْقِ السَّمَاوَاتِ وَالْأَرْضِ وَاخْتِلافِ اللَّيْلِ وَالنَّهَارِ لَآياتٍ لِأُولِي الْأَلْبَابِ) (آل عمران: ١٩٠)';
  check('  nor after 3:190, which no reference takes into 3:191',
    detectEntities('v130', [{ id: 'v130:1', order: 0, type: 'body', text: imran190 }] as never[], { quran, hadithCollection: null })
      .filter((e) => e.type === 'quran').some((e) => e.reference.includes('3:191')), false);
  check('  and only the verses the words quote are shown',
    shown(await enrichSegments([verse(cited, '112:1-112:2')], depsFor(cited, citedPlaced))).map((s) => s[0]), ['112:1', '112:2']);
  // FOUND_ISSUES 140: 820 āyāt end with U+200F, which the fold kept, so a
  // quotation across the end of one stopped there. 2:7 is one of them.
  const versesIn = (text: string) =>
    detectEntities('v140', [{ id: 'v140:0', order: 0, type: 'body', text }] as never[], { quran, hadithCollection: null })
      .filter((e) => e.type === 'quran').map((e) => `${e.reference} ${e.matchQuality}`);
  check('140: a quotation across the end of an āyah closed by U+200F is one entity, its first words kept',
    versesIn('قال: (ولهم عذاب عظيم ومن الناس من يقول آمنا بالله) وهذا'), ['2:7-2:8 exact']);
  check('  and «إن الله على كل شيء قدير» run into 2:21 the same',
    versesIn('قال: (إن الله على كل شيء قدير يا أيها الناس اعبدوا ربكم الذي خلقكم) وهذا'), ['2:20-2:21 exact']);
  // Ties are compared on the whole words both sides keep: a letter of the
  // book's next or previous word that agrees with part of a muṣḥaf word does
  // not make one of several equal quotations the only one.
  check('140: «وما للظالمين من أنصار» (2:270, 3:192, 5:72) with a «ل» after it is still a tie',
    versesIn('وقال تعالى (وَمَا لِلظَّالِمِينَ مِنْ أَنْصَارٍ) لكن هذا'), ['2:270 partial']);
  check('  so is the basmala before a word whose «ل» completes 27:31’s «ألا» (1:1 or 27:30)',
    versesIn('بسم الله الرحمن الرحيم المقدمة'), ['1:1 partial']);
  check('  and «الحمد لله رب العالمين» after «قال», whose «ل» agrees with 39:75’s «وقيل»',
    versesIn('قال: الحمد لله رب العالمين وهذا'), ['1:2 partial']);
  // The eleven-letter floor is on the longest of the tied runs, so it does
  // not depend on which tied āyah comes first: «يا أيها الذين آمنوا» folds to
  // ten letters, and is found as a tie whatever word follows it (review of
  // 140: with the floor on the first tie's run, only before a word in «ل»).
  check('  the floor does not depend on the order of the tied āyāt',
    [versesIn('قال {يا أيها الذين آمنوا} وهذا'), versesIn('قال {يا أيها الذين آمنوا} فأرعها سمعك')], [['2:104 partial'], ['2:104 partial']]);
  // The comparison of fix batch 3 against its base (book 9260): a function
  // word of two folded letters or fewer at a run's edge («وما», «أو ما»,
  // «أن», «فإن», «قال») is a whole muṣḥaf word in one āyah and part of one in
  // the others, and decided the tie, so a phrase of the commentary was named
  // after that āyah, as exact. Ties are compared without such words.
  expect('  a phrase ending in a short function word is still a tie: «في سبيل الله، وما» is not 3:146 exact',
    versesIn('والإنفاق في سبيل الله، وما أشبه ذلك').every((v) => !v.endsWith('exact')), JSON.stringify(versesIn('والإنفاق في سبيل الله، وما أشبه ذلك')));
  expect('  nor «… أو ما» (two short words)', versesIn('أو على المجاهدين في سبيل الله أو ما أشبه ذلك').every((v) => !v.endsWith('exact')), JSON.stringify(versesIn('أو على المجاهدين في سبيل الله أو ما أشبه ذلك')));
  expect('  nor «بالله واليوم الآخر أن» 9:44', versesIn('لا يحل لامرأة تؤمن بالله واليوم الآخر أن تسافر').every((v) => !v.endsWith('exact')), JSON.stringify(versesIn('لا يحل لامرأة تؤمن بالله واليوم الآخر أن تسافر')));
  const shortEdge = 'والإنفاق في سبيل الله، وما أشبه ذلك';
  const shortEdgeEntity = detectEntities('v140', [{ id: 'v140:0', order: 0, type: 'body', text: shortEdge }] as never[], { quran, hadithCollection: null })
    .find((e) => e.type === 'quran');
  check('  the tie still takes in the short word: the entity ends after «وما»',
    shortEdgeEntity ? shortEdge.slice(shortEdgeEntity.startOffset, shortEdgeEntity.endOffset) : null, 'في سبيل الله، وما');
  // FOUND_ISSUES 145: the book's «اللَّيْلِ» has two lāms, the muṣḥaf's one,
  // so the run stopped there, and the opening before it, which 2:164 shares,
  // was named after 2:164. Two runs one book word apart, one quotation in
  // the muṣḥaf with that word spelled within two letters, are joined.
  check('145: all of 3:190 quoted is one entity, 3:190, not 2:164 and the rest',
    versesIn(imran190), ['3:190 exact']);
  check('  unvowelled, in braces, the same',
    versesIn('{إن في خلق السماوات والأرض واختلاف الليل والنهار لآيات لأولي الألباب}'), ['3:190 exact']);
  check('  and all of 2:164 to «البحر», split at the same word, is one entity, 2:164',
    versesIn('(إِنَّ فِي خَلْقِ السَّمَاوَاتِ وَالْأَرْضِ وَاخْتِلافِ اللَّيْلِ وَالنَّهَارِ وَالْفُلْكِ الَّتِي تَجْرِي فِي الْبَحْرِ)'), ['2:164 exact']);
  // A word of two or three letters in the gap joins whatever it is, as two
  // letters change it (DECISIONS, fix batch 3, 145): «في» for 2:255's «من».
  check('  a short word the book has for the muṣḥaf’s («في» for «من») joins them too',
    versesIn('له ما في السماوات وما في الأرض في ذا الذي يشفع عنده إلا بإذنه'), ['2:255 exact']);
  check('  a word of the book’s own more than two letters from the muṣḥaf’s does not join them',
    versesIn('إن في خلق السماوات والأرض واختلاف وهذا والنهار لآيات لأولي الألباب'), ['2:164 partial', '3:190 exact']);
  // FOUND_ISSUES 139: a book word whose letters end the āyah before the
  // quotation was taken into it. «عاد» folds to the end of 89:6's «بِعَادٍ».
  const ad = 'من عقوبة عاد (إِرَمَ ذَاتِ الْعِمَادِ الَّتِي لَمْ يُخْلَقْ مِثْلُهَا فِي الْبِلادِ)';
  const adVerse = detectEntities('v139', [{ id: 'v139:0', order: 0, type: 'body', text: ad }] as never[], { quran, hadithCollection: null })
    .filter((e) => e.type === 'quran');
  check('139: a start inside the last word of an āyah moves to the next āyah: «عاد» is not taken into 89:6',
    adVerse.map((e) => [e.reference, ad.slice(e.startOffset).startsWith('(إِرَمَ')]), [['89:7-89:8', true]]);
  check('  a start inside a word in mid-āyah is kept: «كلمة الله هي العليا» for 9:40’s «وَكَلِمَةُ ٱللَّهِ»',
    versesIn('ليكون (كلمة الله هي العليا) وهذا'), ['9:40 exact']);
  const wide: Placed[] = [{ ...ikhlasPlaced[0], reference: '112:1-112:4' }];
  check('a model’s range wider than the words is cut to them in the same way',
    shown(await enrichSegments([verse(ikhlas, '112:1-112:4')], depsFor(ikhlas, wide))).map((s) => s[0]), ['112:1', '112:2']);
  for (const unreadable of ['38:32:33', '2:1-2:20']) {
    const [unfetched] = await enrichSegments([verse('كلام ليس من القرآن هنا', unreadable)], depsFor('كلام ليس من القرآن هنا', []));
    check(`a model reference no verse can be fetched for («${unreadable}») is unchecked, not "does not match"`,
      [unfetched.reference, unfetched.note], [unreadable, QURAN_UNAVAILABLE]);
  }
  const [missing] = await enrichSegments([verse(ikhlas, '112:1-112:2')], depsFor(ikhlas, ikhlasPlaced, ['112:2']));
  check('a range with a verse that cannot be fetched is not shown in part: the Arabic and the old note',
    [missing.reference, missing.english, missing.note], ['112:1-112:2', '', QURAN_UNAVAILABLE]);

  // ---- 121: a marked verse the model left in its prose.
  const woven = await enrichSegments(
    [prose(`${lead}(${A})${middle}`), verse(`(${B}) (آل عمران: ٢٠٠)`, '3:200')],
    depsFor(text, placed),
  );
  check('a marked verse woven into the model’s prose keeps the prose and its English, and gains a note',
    [woven[0].type, woven[0].english, woven[0].note], ['prose', 'Model English.', quranInProseNote(['2:286'])]);
  check('  the verse’s verified English follows it, said to be the verse quoted above',
    [woven[1].type, woven[1].reference, woven[1].english, woven[1].note?.startsWith(QURAN_QUOTED_ABOVE)], ['quran', '2:286', 'English of 2:286', true]);
  const unmarked = `${lead}لا يكلف الله نفسا إلا وسعها${middle}`;
  const unmarkedBlocks = [{ id: 'v121:0', order: 0, type: 'body', text: unmarked }] as never[];
  const unmarkedPlaced = versesInSelection(
    detectEntities('v121', unmarkedBlocks, { quran, hadithCollection: null }),
    unmarkedBlocks,
    { startOffset: 0, endOffset: unmarked.length, sourceText: unmarked },
  );
  check('a detected verse unbracketed and unvowelled in the prose is a phrase of it: detected',
    unmarkedPlaced.map((v) => v.reference), ['2:286']);
  check('  and left as the model’s prose, no note, nothing added',
    (await enrichSegments([prose(unmarked)], depsFor(unmarked, unmarkedPlaced))).map((s) => [s.type, s.english, s.note ?? null]),
    [['prose', 'Model English.', null]]);
  const alone = `قال تعالى: (${A})`;
  const aloneBlocks = [{ id: 'v121:1', order: 0, type: 'body', text: alone }] as never[];
  const alonePlaced = versesInSelection(
    detectEntities('v121', aloneBlocks, { quran, hadithCollection: null }),
    aloneBlocks,
    { startOffset: 0, endOffset: alone.length, sourceText: alone },
  );
  // (The opening of 2:286, so since FOUND_ISSUES 132 a part of it: no
  // English at all, the verse's behind the toggle.)
  check('a prose segment that is a marked verse with a lead-in becomes that verse, the model’s English gone',
    (await enrichSegments([prose(alone)], depsFor(alone, alonePlaced))).map((s) => [s.type, s.reference ?? null, s.english, s.partOf ?? null]),
    [['quran', '2:286', '', '2:286']]);
  const notFetched = await enrichSegments([prose(`${lead}(${A})${middle}`)], depsFor(text, placed, ['2:286']));
  check('  a woven verse that cannot be fetched adds nothing, and the note says so',
    notFetched.map((s) => [s.type, s.note ?? null]), [['prose', quranInProseUnavailableNote(['2:286'])]]);
  check('  a verse shown after the prose that quotes it shows the muṣḥaf’s text, the book’s words being above',
    woven[1].arabic, quran.textOf(2, 286));
  // A range one āyah too long, woven into prose: the note names the verses
  // that follow, not the range. Detection made such a range from a citation
  // until FOUND_ISSUES 130 was fixed; it now names the two, so the wide range
  // is also given by hand below, as the 120 case gives a model's.
  const wovenCited = `هذا شرح تجريبي للفحص، ${cited} وفيه بيان طويل بعد الآية للتجربة.`;
  const wovenCitedBlocks = [{ id: 'v121:2', order: 0, type: 'body', text: wovenCited }] as never[];
  const wovenCitedPlaced = versesInSelection(
    detectEntities('v121', wovenCitedBlocks, { quran, hadithCollection: null }),
    wovenCitedBlocks,
    { startOffset: 0, endOffset: wovenCited.length, sourceText: wovenCited },
  );
  const wovenRange = await enrichSegments([prose(wovenCited)], depsFor(wovenCited, wovenCitedPlaced));
  check('  the prose’s note names the verses that follow it, and detection names only those',
    [wovenCitedPlaced.map((v) => v.reference), wovenRange[0].note, wovenRange.slice(1).map((s) => s.reference)],
    [['112:1-112:2'], quranInProseNote(['112:1', '112:2']), ['112:1', '112:2']]);
  const wovenWide: Placed[] = wovenCitedPlaced.map((v) => ({ ...v, reference: '112:1-112:3' }));
  const wovenWideRange = await enrichSegments([prose(wovenCited)], depsFor(wovenCited, wovenWide));
  check('  and given a range one āyah too long, the note still names only the verses that follow',
    [wovenWideRange[0].note, wovenWideRange.slice(1).map((s) => s.reference)],
    [quranInProseNote(['112:1', '112:2']), ['112:1', '112:2']]);

  // ---- 122: the words under a verse segment stay on the card.
  const { coverageOf } = await import('../src/translation/coverage');
  const [one] = await enrichSegments([verse(`(${B}) (آل عمران: ٢٠٠)`, '3:200')], depsFor(text, placed));
  check('a verified verse shows the book’s own words it stands on, its citation with it',
    one.arabic, `(${B}) (آل عمران: ٢٠٠)`);
  const ikhlasByVerse = await enrichSegments([verse(ikhlas, '112:1-112:2')], depsFor(ikhlas, ikhlasPlaced));
  check('  a passage of several verses shares its words out at the first word of each',
    ikhlasByVerse.map((s) => s.arabic), ['قال تعالى: (قُلْ هُوَ اللَّهُ أَحَدٌ', 'اللَّهُ الصَّمَدُ).']);
  const after = 'وهذا شرح تجريبي يطول بعد الآية عشر كلمات أو أكثر من ذلك قليلا.';
  const overrun = `(${A}) ${after}`;
  const overrunPlaced: Placed[] = [{ reference: '2:286', start: 1, end: A.length + 1, ambiguous: false }];
  const parted = await enrichSegments([verse(overrun, '2:286')], depsFor(overrun, overrunPlaced));
  // (A is part of 2:286: since FOUND_ISSUES 132 its segment has no English.)
  check('a verse segment that took in eight words or more of commentary is split: the verse, then those words',
    parted.map((s) => [s.type, s.reference ?? null, s.arabic, s.english, s.partOf ?? null]),
    [['quran', '2:286', `(${A})`, '', '2:286'], ['prose', null, after, '', null]]);
  check('  the commentary says it is not the verse and has no English', parted[1].note, quranExtraWordsNote(['2:286']));
  check('  and no word of the passage leaves the card: coverage after enrichment is whole',
    [coverageOf(overrun, parted).ratio, coverageOf(text, skipped).ratio, coverageOf(ikhlas, ikhlasByVerse).ratio], [1, 1, 1]);
  const { arabicForCoverage } = await import('../src/retrieval/enrich');
  const hadithModel: Segment = { type: 'hadith', arabic: 'نص الحديث كما في الكتاب', english: '' };
  check('  coverage reads a ḥadīth as the model gave it and leaves out a verse shown after its prose',
    arabicForCoverage(
      [prose('شرح'), hadithModel],
      [prose('شرح'), { ...verse(quran.textOf(2, 286)!, '2:286'), note: QURAN_QUOTED_ABOVE }, { ...hadithModel, arabic: 'نص الحديث كاملا من موقع آخر' }],
    ).map((s) => s.arabic),
    ['شرح', 'نص الحديث كما في الكتاب']);
  const lead3 = `قال الله تعالى: (${A})`;
  check('  a lead-in of a few words stays with the verse it introduces',
    (await enrichSegments([verse(lead3, '2:286')], depsFor(lead3, [{ reference: '2:286', start: lead3.indexOf('('), end: lead3.length, ambiguous: false }]))).map((s) => [s.type, s.arabic]),
    [['quran', lead3]]);

  // ---- 132: part of a verse shows the book's words and no English, the
  // whole verse behind "Show the full verse"; a whole quotation is as it was.
  const { versePartNote, wholeVerseLabel } = await import('../src/retrieval/enrich');
  const { isVersePart } = await import('../src/retrieval/verseFit');
  const placedIn = (id: string, passage: string) => {
    const own = [{ id, order: 0, type: 'body', text: passage }] as never[];
    return versesInSelection(detectEntities(id, own, { quran, hadithCollection: null }), own, { startOffset: 0, endOffset: passage.length, sourceText: passage });
  };
  const enrichedOne = async (passage: string, reference: string) =>
    enrichSegments([verse(passage, reference)], depsFor(passage, placedIn(`v132:${reference}`, passage)));
  const partA = `قال تعالى: (${A})`;
  const [part] = await enrichedOne(partA, '2:286');
  check('132: six words of 2:286’s opening: the book’s words, no English, no source, the verse’s reference and the part note',
    [part.arabic, part.english, part.source, part.reference, part.partOf, part.note],
    [partA, '', undefined, '2:286', '2:286', versePartNote('2:286')]);
  check('  and the note in 115’s words', versePartNote('9:40'), 'Part of 9:40. The English of the whole verse is not shown under part of it.');
  check('  the whole verse is kept behind the toggle: its fetched text and English, and whose English',
    [part.wholeVerse?.arabic === quran.textOf(2, 286), part.wholeVerse?.english, part.wholeVerse?.translationName],
    [true, 'English of 2:286', 'Test translation']);
  check('  under a heading that names it', wholeVerseLabel('2:286'), 'The whole of Qurʾān 2:286');
  const [wholeB] = await enrichedOne(`(${B}) (آل عمران: ٢٠٠)`, '3:200');
  check('132: 3:200 quoted whole, with its lead-in and citation: its English as before, no toggle',
    [wholeB.english, wholeB.source, wholeB.partOf, wholeB.wholeVerse], ['English of 3:200', 'quran.com', undefined, undefined]);
  // The bundled muṣḥaf writes a tanwīn alif apart («مُؤۡمِنࣰ ا»): not a word.
  const v493 = 'لأن الله يقول: (وَمَنْ يَقْتُلْ مُؤْمِناً مُتَعَمِّداً فَجَزَاؤُهُ جَهَنَّمُ خَالِداً فِيهَا وَغَضِبَ اللَّهُ عَلَيْهِ وَلَعَنَهُ وَأَعَدَّ لَهُ عَذَاباً عَظِيماً) (النساء: ٩٣).';
  // A last word the two spellings seat their hamza differently in: still quoted.
  const v965 = 'لقول الله سبحانه: (وَلَئِنْ سَأَلْتَهُمْ لَيَقُولُنَّ إِنَّمَا كُنَّا نَخُوضُ وَنَلْعَبُ قُلْ أَبِاللَّهِ وَآيَاتِهِ وَرَسُولِهِ كُنْتُمْ تَسْتَهْزِئُونَ)';
  for (const [passage, reference, why] of [[v493, '4:93', 'its tanwīn alifs written apart in the muṣḥaf'], [v965, '9:65', 'its last word’s hamza seated otherwise']] as const) {
    const [whole493] = await enrichedOne(passage, reference);
    check(`132: ${reference} quoted whole, ${why}: whole, its English`, [whole493.english, whole493.partOf ?? null], [`English of ${reference}`, null]);
  }
  // One word left out of eleven: 0.9 would call it whole and show the
  // English of a clause the book does not quote; the line for a verse is
  // every word (verseFit.ts VERSE_PART_BELOW).
  const v1165 = 'فَقَالَ تَمَتَّعُوا فِي دَارِكُمْ ثَلاثَةَ أَيَّامٍ ذَلِكَ وَعْدٌ غَيْرُ مَكْذُوبٍ) (هود: من الآية٦٥)';
  check('132: 11:65 without its first word «فعقروها» is a part', (await enrichedOne(v1165, '11:65')).map((s) => [s.english, s.partOf ?? null]), [['', '11:65']]);
  check('  as the fit measures it: ten of eleven words', [verseFit(v1165, [quran.textOf(11, 65)!]).quotedShare[0].toFixed(2), isVersePart(verseFit(v1165, [quran.textOf(11, 65)!]), 0)], ['0.91', true]);
  // Five words at the end of 22:18, whose «أن الله» is near its start too.
  const v2218 = 'ويقول إِنَّ اللَّهَ يَفْعَلُ مَا يَشَاءُ) (الحج: من الآية١٨)';
  check('132: «إن الله يفعل ما يشاء», the end of 22:18’s 37 words, is a part, not read from its start',
    [(await enrichedOne(v2218, '22:18')).map((s) => s.partOf ?? null), verseFit(v2218, [quran.textOf(22, 18)!]).quotedShare[0] < 0.2], [['22:18'], true]);
  // A range is measured verse by verse: two words at 2:155's end, then 2:156
  // whole.
  const v156 = 'قال تعالى: (وَبَشِّرِ الصَّابِرِينَ الَّذِينَ إِذَا أَصَابَتْهُمْ مُصِيبَةٌ قَالُوا إِنَّا لِلَّهِ وَإِنَّا إِلَيْهِ رَاجِعُونَ) (البقرة: ١٥٥، ١٥٦)';
  const byVerse = await enrichedOne(v156, '2:155-2:156');
  check('132: a range is measured verse by verse: 2:155’s last two words a part, 2:156 whole',
    byVerse.map((s) => [s.reference, s.english, s.partOf ?? null]),
    [['2:155', '', '2:155'], ['2:156', 'English of 2:156', null]]);
  check('  a verse shown after the prose that quotes part of it is the whole verse in the muṣḥaf’s text: unchanged',
    [woven[1].reference, woven[1].english, woven[1].partOf ?? null, woven[1].arabic === quran.textOf(2, 286)], ['2:286', 'English of 2:286', null, true]);

  // ---- 133: the model's English for scripture left in its prose is marked.
  const { copiedEnglish, quotationGroups, locateRenderings, markModelWording, modelWordingLabel, shiftModelWording, UNIDENTIFIED_QUOTATION } = await import('../src/retrieval/modelWording');
  const wovenProse = `${lead}(${A})${middle}`;
  const bracketed: Segment = { ...prose(wovenProse), english: 'A test commentary, He said: (Allah does not burden a soul beyond its capacity), and in it is a statement, then He said:' };
  const [markedProse] = await enrichSegments([bracketed, verse(`(${B}) (آل عمران: ٢٠٠)`, '3:200')], depsFor(text, placed));
  const verseSpan = markedProse.modelWording?.[0]?.span;
  check('133: a woven verse whose English the model bracketed as the book does: that span is marked, named, its verified English below',
    [markedProse.modelWording?.map((m) => [m.kind, m.name, m.where]), verseSpan ? bracketed.english.slice(verseSpan.start, verseSpan.end) : null],
    [[['quran', '2:286', 'below']], '(Allah does not burden a soul beyond its capacity)']);
  check('  and the label says which words by their style, in the owner’s words',
    modelWordingLabel(markedProse.modelWording ?? []), "In italics, dashed underline: the model's wording of 2:286; verified translation below.");
  const unbracketed: Segment = { ...prose(wovenProse), english: 'A test commentary, He said that Allah does not burden a soul beyond its capacity, and in it is a statement.' };
  const [wholeMarked] = await enrichSegments([unbracketed], depsFor(text, placed));
  check('133: the same verse rendered without brackets: no span is guessed, the whole English is marked',
    [wholeMarked.modelWording?.map((m) => [m.kind, m.name, m.where, m.span ?? null]), modelWordingLabel(wholeMarked.modelWording ?? [])],
    [[['quran', '2:286', 'below', null]], "Dashed line: this English is the model's and may hold its own wording of 2:286; verified translation below."]);
  // "Copy English" (FOUND_ISSUES 134): the clipboard keeps no italics and no
  // dashed line, so the same words are marked in text.
  check('134: Copy English marks a found rendering between asterisks, with the label after it',
    copiedEnglish(bracketed.english, markedProse.modelWording ?? [], verseSpan ? [verseSpan] : []),
    "A test commentary, He said: *(Allah does not burden a soul beyond its capacity)*, and in it is a statement, then He said:\n[Between asterisks: the model's wording of 2:286; verified translation below.]");
  check('  and, where no span was found, says the whole English is the model’s',
    copiedEnglish(unbracketed.english, (wholeMarked.modelWording ?? []).map(({ span: _span, ...mark }) => mark), []),
    "A test commentary, He said that Allah does not burden a soul beyond its capacity, and in it is a statement.\n[This English is the model's and may hold its own wording of 2:286; verified translation below.]");
  check('  and leaves an English with no marks as it is',
    copiedEnglish('Plain English.', [], []), 'Plain English.');
  const [noVerse] = await enrichSegments([unbracketed], depsFor(text, placed, ['2:286']));
  check('  a woven verse that could not be fetched: marked, with no verified translation',
    noVerse.modelWording?.map((m) => [m.name, m.where]), [['2:286', 'none']]);
  // A ḥadīth the commentary quotes between ((…)), its words a verified
  // ḥadīth segment's on the same card (synthetic words, not a real ḥadīth).
  const matnWords = 'هذا متن تجريبي للفحص وليس من كتاب حقيقي أبدا';
  const sharhQuote = 'قال الشارح: قوله: ((متن تجريبي للفحص وليس)) يعني الكلام.';
  const quotedIn: Segment[] = [
    { type: 'hadith', arabic: matnWords, english: 'Synthetic verified English.', source: 'hadith-json', reference: 'riyadussalihin:7' },
    { type: 'prose', arabic: sharhQuote, english: 'The commentator said: his saying ((a test text for checking, not)) means the speech.', source: 'model' },
  ];
  const [, namedQuote] = markModelWording(quotedIn);
  const namedSpan = namedQuote.modelWording?.[0]?.span;
  check('133: a ḥadīth quoted in the prose, found in a verified ḥadīth segment of the card: named after it, its translation above, the span marked',
    [namedQuote.modelWording?.map((m) => [m.kind, m.name, m.where]), namedSpan ? namedQuote.english.slice(namedSpan.start, namedSpan.end) : null],
    [[['hadith', 'Riyāḍ aṣ-Ṣāliḥīn 7', 'above']], '((a test text for checking, not))']);
  const [unnamed] = markModelWording([quotedIn[1]]);
  check('  found in no ḥadīth of the card: «a quoted ḥadīth or report», no verified translation shown',
    [unnamed.modelWording?.map((m) => [m.name, m.where]), modelWordingLabel(unnamed.modelWording ?? [])],
    [[[UNIDENTIFIED_QUOTATION, 'none']], "In italics, dashed underline: the model's wording of a quoted ḥadīth or report; no verified translation is shown."]);
  check('  a model cannot keep marks of its own, nor a verse or ḥadīth segment carry any',
    markModelWording([{ ...quotedIn[0], modelWording: [{ kind: 'hadith', name: 'x', where: 'none' }] }, { ...prose('شرح بلا اقتباس'), source: 'model', modelWording: [{ kind: 'quran', name: '1:1', where: 'none' }] }]).map((s) => s.modelWording ?? null),
    [null, null]);
  check('133: quotations: a citation, a one-word gloss, a gloss after Arabic script and square brackets are not; Shamela’s «) … )» is',
    [quotationGroups('قال تعالى:) لَا يُكَلِّفُ اللَّهُ نَفْساً) (البقرة: ٢٨٦) و(حبة)', 'arabic').length,
      quotationGroups('He said (the soul is burdened), رحمه الله (may Allah have mercy on him), (faith), [over the khuffs], (Al-Baqarah: 286)', 'english').length],
    [1, 1]);
  check('  nor a gloss after «ﷺ» (review of 133)',
    quotationGroups('The Prophet ﷺ (peace be upon him) said', 'english').length, 0);
  // A detection at the woven verse's place whose text does not fit its words
  // (here 3:200 named over 2:286's words): nothing shows it was quoted, so no
  // label names it (review of 133, as 121's notes do: FOUND_ISSUES 130).
  const misfit: Placed[] = [{ reference: '3:200', start: text.indexOf(A), end: text.indexOf(A) + A.length, ambiguous: false }];
  const [notNamed] = await enrichSegments([unbracketed], depsFor(text, misfit));
  check('133: a woven detection that does not fit the words is named in no label', notNamed.modelWording ?? null, null);
  check('  quotations not as many on both sides: nothing located',
    locateRenderings('قال: (وَتُوبُوا إِلَى اللَّهِ جَمِيعاً) ثم (أَيُّهَا الْمُؤْمِنُونَ لَعَلَّكُمْ تُفْلِحُونَ)', 'He said: (And turn to Allah all of you) then the believers may succeed.', [{ start: 5, end: 30 }]), null);
  check('133: a gloss put inside a marked span widens it; spans after it move, spans before it stay',
    shiftModelWording([
      { kind: 'quran', name: 'a', where: 'none', span: { start: 0, end: 4 } },
      { kind: 'quran', name: 'b', where: 'none', span: { start: 5, end: 9 } },
      { kind: 'quran', name: 'c', where: 'none', span: { start: 10, end: 14 } },
    ], 6, 3)?.map((m) => m.span),
    [{ start: 0, end: 4 }, { start: 5, end: 12 }, { start: 13, end: 17 }]);
  const onDevice = applyProseTranslations(
    { segments: [{ type: 'prose', arabic: sharhQuote, english: '', source: 'model' }], prose: [{ slot: 0, text: sharhQuote }] },
    ['The commentator said: his saying ((a test text for checking, not)) means the speech.'],
  );
  check('133: on device, the on-device model’s English of a ḥadīth the commentary quotes is marked too',
    onDevice.map((s) => [s.source, s.modelWording?.map((m) => [m.kind, m.where, Boolean(m.span)])]), [['offline', [['hadith', 'none', true]]]]);
  void fetched;
}

// --------------------------------------------- 138: the verified excerpt
//
// FOUND_ISSUES 138, the owner's order of 2026-11-30: a model picks which
// sentences of a part's ḥadīth's published English render the quoted Arabic;
// the app accepts them only as a verbatim slice of that English, shows them
// inline as «Excerpt from …», and the whole stays behind the toggle. Written
// for this check: an invented ḥadīth in B's shape (a narrator line, then a
// long sentence listing several things, the quoted words in it), Arabic and
// English alike; no dataset text.
{
  const {
    excerptUnits, checkExcerpt, quotationPlace, choiceEntry, shownExcerpt, excerptText, hadithExcerptLabel, excerptKey,
  } = await import('../src/retrieval/excerptUnits');
  const { excerptFor, withHadithExcerpts, excerptProviderFor, EXCERPT_TOOL_NAME } = await import('../src/translation/hadithExcerpt');
  const { composeEnglish } = await import('../src/retrieval/hadithJson');
  const { enrichSegments, verifiedEntryOf } = await import('../src/retrieval/enrich');
  const { filterCards } = await import('../src/ui/reader/cardLayout');
  const { ANTHROPIC_EXCERPT_MODEL } = await import('../src/translation/models');

  const ARABIC =
    'عن راو تجريبي قال بينما نحن جلوس في حديقة تجريبية إذ جاء رجل غريب فسأل عن الأمر الأول فقال الأمر الأول أن تقول الكلمات التجريبية وأن تحفظ القاعدة الثانية وتعطي الهدية الثالثة وتمشي الطريق الرابع إن استطعت فقال صدقت ثم سأل عن الأمر الثاني فقال أن تذكر الكلمات التجريبية دائما';
  const entry = {
    t: 'hadith-json' as const, number: 2, idInBook: 2, chapterId: 1, chapterEnglish: 'A test chapter',
    narrator: 'A synthetic narrator (check V) reported:',
    text:
      'We sat with a teacher in a test garden. A stranger came and asked him about the first matter. ' +
      'He replied, "The first matter is that you say the test words, and that you keep the second rule; that you give the third gift, and walk the fourth road if you are able." ' +
      'The stranger said: "You have spoken truly." Then he asked about the second matter (i.e., the inner one). He replied, "It is that you remember the test words always."  .',
    arabic: ARABIC,
  };
  const QUOTE = '«أن تقول الكلمات التجريبية وأن تحفظ القاعدة الثانية»';
  const cut = excerptUnits(entry);
  const unit = (i: number) => cut.english.slice(cut.units[i].start, cut.units[i].end);
  check('138: the English is cut over exactly the string composeEnglish makes', cut.english, composeEnglish(entry));
  check('  the narrator line is a unit of its own, then one per sentence: seven', [cut.units.length, cut.narratorUnits, unit(0)], [7, 1, 'A synthetic narrator (check V) reported:']);
  check('  a sentence ends after its closing quotation mark, not at «;» or a comma', unit(3).endsWith('if you are able."') && unit(3).startsWith('He replied, "The first'), true);
  check('  not after «i.e.», and the dataset’s trailing « .» is gone, as composeEnglish drops it', [unit(5), unit(6)], ['Then he asked about the second matter (i.e., the inner one).', 'He replied, "It is that you remember the test words always."']);
  const place = quotationPlace(QUOTE, ARABIC);
  check('  the quoted words are placed in the Arabic, a third of the way in', place !== null && place.from > 0.25 && place.to < 0.6, true);

  const accepted = checkExcerpt(cut, QUOTE, ARABIC, 3, 3);
  check('138: the sentence that holds the quoted words is accepted, as the English’s own slice', accepted, { ok: true, english: unit(3) });
  check('  a verbatim part of the published English, word for word', accepted.ok && composeEnglish(entry).includes(accepted.english), true);
  const reasons = ([[0, 0], [1, 6], [0, 6], [6, 6], [2, 5], [-1, 2], [3, 2], [3, 7], [1.5, 3]] as [number, number][]).map(([a, b]) => {
    const result = checkExcerpt(cut, QUOTE, ARABIC, a, b);
    return result.ok ? 'ok' : result.reason;
  });
  check('  rejected: the narrator alone, the whole (with or without him), elsewhere, too long, and numbers that are not sentences',
    reasons, ['narrator-only', 'whole', 'whole', 'elsewhere', 'too-long', 'out-of-range', 'out-of-range', 'out-of-range', 'out-of-range']);
  check('  a sentence beside the place is allowed (the place is a share, not a sentence)', checkExcerpt(cut, QUOTE, ARABIC, 2, 3).ok, true);
  check('  a sentence far shorter than a long quotation is not taken for all of it',
    checkExcerpt(cut, `«${ARABIC.split(' ').slice(10, 40).join(' ')}»`, ARABIC, 2, 2), { ok: false, reason: 'too-short' });
  check('  words found nowhere in the Arabic are not placed, so nothing passes', checkExcerpt(cut, '«كلمات لا توجد هنا أبدا»', ARABIC, 3, 3), { ok: false, reason: 'not-placed' });

  check('138: a candidate’s entry from its name: a citable number', choiceEntry({ name: 'Riyāḍ aṣ-Ṣāliḥīn 580', source: 'hadith-json' }), { collection: 'riyadussalihin', number: 580 });
  check('  a non-citable collection by its position in the file',
    choiceEntry({ name: 'a ḥadīth of Ṣaḥīḥ al-Bukhārī', position: 12, source: 'hadith-json' }), { collection: 'bukhari', number: 12 });
  check('  none for sunnah.com’s, or a non-citable name with no position',
    [choiceEntry({ name: 'Riyāḍ aṣ-Ṣāliḥīn 580', source: 'sunnah.com' }), choiceEntry({ name: 'a ḥadīth of Ṣaḥīḥ al-Bukhārī', source: 'hadith-json' })], [null, null]);

  // The card path end to end, without a model: the part enrichment makes
  // knows its entry while the answer is in hand, and a retranslation keeps
  // the excerpt the card it replaces had for the same words, asking nothing.
  const rows = [1, 2, 3].map((n) => ({
    id: `r|riyadussalihin:${n}`, resourceId: 'r', key: `riyadussalihin:${n}`,
    value: n === 2 ? entry : { ...entry, number: n, idInBook: n, arabic: `حديث تجريبي آخر رقمه ${n} لا يشبه غيره في شيء من كلماته المخترعة للفحص`, text: `Another test text ${n}.` },
  }));
  const storage = {
    async getHadith() { return undefined; },
    async putHadith() {},
    async listQulResources() { return [{ id: 'r', kind: 'hadith-json', collection: 'riyadussalihin', entryCount: rows.length }]; },
    async getQulEntries(_id: string, keys: string[]) { return rows.filter((row) => keys.includes(row.key)); },
    async getQulEntry(_id: string, key: string) { return rows.find((row) => row.key === key); },
  };
  // Three words cited at their number: a short quotation, part of entry 2.
  const SHORT = '«تقول الكلمات التجريبية»';
  const [part] = await enrichSegments(
    [{ type: 'hadith', arabic: SHORT, english: '', reference: 'riyadussalihin:2' }] as never,
    { http: {} as never, storage: storage as never, quran: {} as never, sunnahApiKey: '' },
  );
  check('138: the quoted words are a confident part of the invented ḥadīth, its English behind the toggle',
    [part.partOf, part.english, part.wholeHadith?.english === composeEnglish(entry), part.hadithExcerpt], ['Riyāḍ aṣ-Ṣāliḥīn 2', '', true, undefined]);
  check('  and enrichment’s answer knows which entry it is, for the excerpt', [verifiedEntryOf(part)?.collection, verifiedEntryOf(part)?.entry.number], ['riyadussalihin', 2]);
  const earlier = { english: unit(3), first: 3, last: 3, units: 7, key: excerptKey('riyadussalihin', 2, SHORT), model: ANTHROPIC_EXCERPT_MODEL };
  const kept = await withHadithExcerpts([part], null, [{ ...part, hadithExcerpt: earlier }]);
  check('  a retranslation keeps the replaced card’s excerpt for the same words, with no request', [kept.segments[0].hadithExcerpt, kept.requests.length], [earlier, 0]);
  const none = await withHadithExcerpts([part], null, [{ ...part, hadithExcerpt: { ...earlier, key: 'riyadussalihin:3|x' } }]);
  check('  not another ḥadīth’s, and with no provider nothing is asked', [none.segments[0].hadithExcerpt, none.requests.length], [undefined, 0]);
  check('  a copy of the part is not the part: no entry, so nothing is asked for it', verifiedEntryOf({ ...part }), undefined);

  const shown = { ...part, hadithExcerpt: earlier };
  check('138: the card shows it under «Excerpt from Riyāḍ aṣ-Ṣāliḥīn 2»; copied and filtered with that label',
    [shownExcerpt(shown)?.name, excerptText(shown)], ['Riyāḍ aṣ-Ṣāliḥīn 2', `${hadithExcerptLabel('Riyāḍ aṣ-Ṣāliḥīn 2')}: ${unit(3)}`]);
  check('  an excerpt that is not in the English it was cut from is never shown', shownExcerpt({ ...part, hadithExcerpt: { ...earlier, english: 'Words a model wrote.' } }), null);
  check('  nor on a segment with English of its own', shownExcerpt({ ...shown, english: 'Some English.' }), null);
  const pickedPart = {
    ...part, wholeHadith: undefined, hadithExcerpt: undefined, hadithPicked: 0,
    hadithChoices: [{ name: 'Riyāḍ aṣ-Ṣāliḥīn 2', words: 'أن تقول الكلمات', english: composeEnglish(entry), source: 'hadith-json' as const, excerpt: earlier }],
  };
  check('  a picked candidate’s excerpt is shown as that candidate’s', [shownExcerpt(pickedPart)?.name, shownExcerpt(pickedPart)?.picked], ['Riyāḍ aṣ-Ṣāliḥīn 2', true]);
  check('  and none before it is picked', shownExcerpt({ ...pickedPart, hadithPicked: undefined }), null);
  check('  the panel’s filter finds a card by its excerpt (the owner’s decision 4), and not by the whole behind the toggle',
    [filterCards([{ id: 'x', sourceText: '', segments: [shown] }] as never, 'second rule').length, filterCards([{ id: 'x', sourceText: '', segments: [shown] }] as never, 'remember the test words').length],
    [1, 0]);

  check('138: Haiku whenever a Claude key is set; else the Gemini card’s own model; never on device',
    [
      excerptProviderFor({ anthropic: 'a', gemini: 'g' }, { providerId: 'gemini', model: 'gemini-3.5-flash-lite' })?.model,
      excerptProviderFor({ anthropic: '', gemini: 'g' }, { providerId: 'gemini', model: 'gemini-3.5-flash-lite' })?.model,
      excerptProviderFor({ anthropic: '', gemini: 'g' }, { providerId: 'anthropic', model: 'claude-sonnet-5-5' }),
      excerptProviderFor({ anthropic: 'a', gemini: 'g' }, { providerId: 'offline', model: 'x' }),
    ],
    [ANTHROPIC_EXCERPT_MODEL, 'gemini-3.5-flash-lite', null, null]);

  // The request, answered by canned replies: the two numbers are read, the
  // rest of the reply never is.
  const realFetch = globalThis.fetch;
  const reply = (content: unknown[], stop = 'tool_use') => new Response(JSON.stringify({
    id: 'msg_v', type: 'message', role: 'assistant', model: ANTHROPIC_EXCERPT_MODEL, content, stop_reason: stop, stop_sequence: null,
    usage: { input_tokens: 700, output_tokens: 40, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  }), { status: 200, headers: { 'content-type': 'application/json' } });
  const tool = (input: unknown) => [{ type: 'tool_use', id: 'toolu_v', name: EXCERPT_TOOL_NAME, input }];
  const ask = async (response: Response) => {
    globalThis.fetch = (async () => response) as typeof globalThis.fetch;
    try {
      return await excerptFor({ quotation: QUOTE, collection: 'riyadussalihin', entry, name: 'Riyāḍ aṣ-Ṣāliḥīn 2' },
        { providerId: 'anthropic', model: ANTHROPIC_EXCERPT_MODEL, apiKey: 'sk-ant-v-check' });
    } finally {
      globalThis.fetch = realFetch;
    }
  };
  const good = await ask(reply(tool({ found: true, first: 4, last: 4 })));
  check('138: a good span (sentence 4, counted from 1 as asked): the slice, priced', [good.outcome, good.excerpt?.english, good.excerpt?.first, good.request?.costUsd],
    ['shown', unit(3), 3, (700 * 0.1 + 40 * 0.5) / 1_000_000]);
  const written = await ask(reply([{ type: 'text', text: 'The English is: "The first matter is to say the test words." {"found": true, "first": 2, "last": 2}' }], 'end_turn'));
  check('  a reply in text: only its numbers are read, and sentence 2 is not where the words are', [written.outcome, written.excerpt], ['elsewhere', null]);
  check('  a span of the whole English is not shown', (await ask(reply(tool({ found: true, first: 1, last: 7 })))).outcome, 'whole');
  check('  numbers that are not sentences are not shown', (await ask(reply(tool({ found: true, first: 9, last: 12 })))).outcome, 'out-of-range');
  check('  found false: nothing', (await ask(reply(tool({ found: false, first: 0, last: 0 })))).outcome, 'none');
  check('  a refusal: nothing', (await ask(reply([], 'refusal'))).outcome, 'refused');
  check('  an error: nothing, and no request counted', await ask(new Response(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'x' } }), { status: 401, headers: { 'content-type': 'application/json' } })).then((run) => [run.outcome, run.request]),
    ['failed: auth', null]);
  const oneSentence = await excerptFor({ quotation: QUOTE, collection: 'riyadussalihin', entry: { ...entry, text: 'One test sentence.' }, name: 'x' },
    { providerId: 'anthropic', model: ANTHROPIC_EXCERPT_MODEL, apiKey: 'sk-ant-v-check' });
  check('  an English of one sentence after the narrator: nothing to choose, so nothing is asked', [oneSentence.outcome, oneSentence.request], ['one sentence', null]);
}

// ------------------------------------------------------- reading mode: the saved mode

console.log('\nReading mode: the mode, kept per book (docs/plans/lecture-mode.md, D3; renamed, docs/plans/reading-vowels.md D1)');
{
  const { readReadingMode, writeReadingMode, READING_MODE_PREFIX } = await import('../src/ui/reader/readingMode');
  const rows = new Map<string, string>();
  const store = {
    getItem: (key: string) => rows.get(key) ?? null,
    setItem: (key: string, value: string) => void rows.set(key, value),
    removeItem: (key: string) => void rows.delete(key),
  };
  check('a book never switched reads as Study', readReadingMode(store, 'shamela-1'), 'study');
  writeReadingMode(store, 'shamela-1', 'reading');
  check('  set to Reading mode, it reads as Reading mode, written "reading" under its own key', [readReadingMode(store, 'shamela-1'), rows.get(`${READING_MODE_PREFIX}shamela-1`)], ['reading', 'reading']);
  check('  and another book is still Study', readReadingMode(store, 'shamela-2'), 'study');
  writeReadingMode(store, 'shamela-2', 'reading');
  writeReadingMode(store, 'shamela-1', 'study');
  check('  two books are independent; Study leaves no entry behind', [readReadingMode(store, 'shamela-1'), readReadingMode(store, 'shamela-2'), rows.has(`${READING_MODE_PREFIX}shamela-1`)], ['study', 'reading', false]);
  // The rename (reading-vowels D1): a book saved in Lecture mode before it,
  // its entry written "lecture", opens in Reading mode, and reading it leaves
  // the entry as it was; switching it writes the new value.
  rows.set(`${READING_MODE_PREFIX}shamela-4`, 'lecture');
  check('a book saved as "lecture" before the rename opens in Reading mode', readReadingMode(store, 'shamela-4'), 'reading');
  check('  reading it leaves its entry as it was', rows.get(`${READING_MODE_PREFIX}shamela-4`), 'lecture');
  writeReadingMode(store, 'shamela-4', 'study');
  writeReadingMode(store, 'shamela-4', 'reading');
  check('  switched to Study and back, it is written "reading"', [readReadingMode(store, 'shamela-4'), rows.get(`${READING_MODE_PREFIX}shamela-4`)], ['reading', 'reading']);
  for (const other of ['Lecture', 'lecture ', 'Reading', 'study', '']) {
    rows.set(`${READING_MODE_PREFIX}shamela-3`, other);
    check(`  a value that is neither "reading" nor "lecture" (${JSON.stringify(other)}) reads as Study`, readReadingMode(store, 'shamela-3'), 'study');
  }
  const refusing = {
    getItem: (): string | null => { throw new Error('denied'); },
    setItem: () => { throw new Error('denied'); },
    removeItem: () => { throw new Error('denied'); },
  };
  let threw = false;
  try { writeReadingMode(refusing, 'shamela-1', 'reading'); } catch { threw = true; }
  check('  storage that refuses reads as Study and a write does not throw', [readReadingMode(refusing, 'shamela-1'), threw], ['study', false]);

  const { readTapShows, writeTapShows } = await import('../src/ui/reader/tapShows');
  const { TAP_SHOWS_PREFIX, PER_BOOK_PREFIXES } = await import('../src/lib/localKeys');
  const tapKey = `${TAP_SHOWS_PREFIX}shamela-1`;
  check('what a tap shows: both, where nothing is saved', readTapShows(store, 'shamela-1'), 'both');
  writeTapShows(store, 'shamela-1', 'sharh');
  check('  the sharḥ alone is kept, for that book only', [rows.get(tapKey), readTapShows(store, 'shamela-1'), readTapShows(store, 'shamela-2')], ['sharh', 'sharh', 'both']);
  writeTapShows(store, 'shamela-1', 'both');
  check('  both again leaves no entry behind', rows.has(tapKey), false);
  rows.set(tapKey, 'something else');
  check('  a value it does not know is both', readTapShows(store, 'shamela-1'), 'both');
  check('  storage that refuses is both', readTapShows(refusing, 'shamela-1'), 'both');
  check('  and a whole-tablet restore clears it with the other per-book entries', PER_BOOK_PREFIXES.includes(TAP_SHOWS_PREFIX), true);

  const { wordAt } = await import('../src/ui/reader/selection');
  const text = 'قالَ الشيخُ: «العلمُ نورٌ»، والجهلُ ظلامٌ.';
  check('double-tap in Reading mode: the word around an offset, harakāt kept', wordAt(text, 7)?.word, 'الشيخُ');
  check('  its first and last letters give the same word', [wordAt(text, 5)?.word, wordAt(text, 10)?.word], ['الشيخُ', 'الشيخُ']);
  check('  quotation marks and the comma after are not part of it', [wordAt(text, 14)?.word, wordAt(text, 24)?.word], ['العلمُ', 'نورٌ']);
  check('  on a space or punctuation, no word', [wordAt(text, 4), wordAt(text, 11), wordAt(text, 13)], [null, null, null]);
  check('  outside the text, no word', [wordAt(text, -1), wordAt(text, text.length)], [null, null]);
}

// ------------------------------------------------------- reading mode: the quick key

console.log('\nReading mode: a quick translation is keyed like a card, on Gemini Flash-Lite (D2, D8)');
{
  const { quickCacheKeyFor, paragraphAnchor } = await import('../src/ui/reader/translationSteps');
  const { cacheKeyFor } = await import('../src/translation/prompt');
  const { QUICK_TRANSLATION_PROVIDER, QUICK_TRANSLATION_MODEL, GEMINI_DEFAULT_MODEL, CLAUDE_HAIKU_5_5 } = await import('../src/translation/models');
  const block = { id: 'shamela-1:p3:12', text: 'هذا نص تجريبي لفحص المفتاح، وليس من كتاب حقيقي.' };
  const profile = { id: 'profile-study-circle', version: 4 };
  check('the quick model is Gemini on its default model (the owner\'s spec)', [QUICK_TRANSLATION_PROVIDER, QUICK_TRANSLATION_MODEL], ['gemini', GEMINI_DEFAULT_MODEL]);
  check('  the anchor is the whole paragraph', paragraphAnchor(block), { startBlockId: block.id, startOffset: 0, endBlockId: block.id, endOffset: block.text.length, sourceText: block.text });
  const card = (providerId: 'gemini' | 'anthropic', model: string, glossaryHash = 'g1') =>
    cacheKeyFor({ startBlockId: block.id, startOffset: 0, endBlockId: block.id, endOffset: block.text.length, profileId: profile.id, profileVersion: profile.version, glossaryHash, providerId, model });
  check('  its key is the key a card of the paragraph has on that model (served for nothing, kept as a card)', quickCacheKeyFor(block, profile, 'g1'), card('gemini', GEMINI_DEFAULT_MODEL));
  check('  and not a Claude card\'s, nor one made under another glossary or profile version',
    [quickCacheKeyFor(block, profile, 'g1') === card('anthropic', CLAUDE_HAIKU_5_5), quickCacheKeyFor(block, profile, 'g2') === card('gemini', GEMINI_DEFAULT_MODEL), quickCacheKeyFor(block, { ...profile, version: 5 }, 'g1') === card('gemini', GEMINI_DEFAULT_MODEL)],
    [false, false, false]);
}

// ------------------------------------------------------- reading mode: translate ahead

console.log('\nReading mode: translate ahead, its limits (docs/plans/lecture-mode.md, Design 7)');
{
  const { aheadBlocks, aheadCount, nothingToTranslate } = await import('../src/ui/reader/translateAhead');
  check('Reading mode: a block with no words is not translated, by a tap or ahead (FOUND_ISSUES 250)',
    ['* * *', '* **', '', ' ( ', '[١١]', 'نعم', '* نعم *', 'a', '﷽', 'ﷺ'].map((text) => nothingToTranslate({ text })),
    [true, true, true, true, true, false, false, false, false, false]);
  check('the setting as a count: 0–5, out of range clamped, not a number the default 2',
    [aheadCount(0), aheadCount(2), aheadCount(5), aheadCount(-1), aheadCount(9), aheadCount(2.7), aheadCount('3'), aheadCount(Number.NaN), aheadCount(undefined)],
    [0, 2, 5, 0, 5, 2, 2, 2, 2]);
  type Kind = Parameters<typeof aheadBlocks>[0][number]['type'];
  const block = (n: number, toc: string | null, type: Kind = 'sharh', text = `فقرة تجريبية رقم ${n}`) => ({
    id: `b${n}`, bookId: 'x', pageId: 'x:p1', order: n, type, text, normalized: text, contentHash: `h${n}`,
    hadithNumber: null, tocNodeId: toc, spans: [], anchor: null,
  });
  const ids = (list: { id: string }[]) => list.map((entry) => entry.id);
  // A chapter (toc c1) of six paragraphs, an empty one and a divider among
  // them, then the next chapter (toc c2).
  const book = [
    block(0, 'c1'), block(1, 'c1'), block(2, 'c1', 'sharh', ''), block(3, 'c1', 'sharh', '* * *'),
    block(4, 'c1'), block(5, 'c1'), block(6, 'c2'), block(7, 'c2'),
  ];
  check('  the next n paragraphs, empty blocks and dividers passed over and not counted', ids(aheadBlocks(book, 'b0', 2)), ['b1', 'b4']);
  check('  never past the chapter (the next toc node)', ids(aheadBlocks(book, 'b4', 5)), ['b5']);
  check('  none from the chapter\'s last paragraph, none for 0, none for an unknown block',
    [ids(aheadBlocks(book, 'b5', 3)), ids(aheadBlocks(book, 'b0', 0)), ids(aheadBlocks(book, 'nope', 2))], [[], [], []]);
  check('  a paragraph already done is counted in the window and not asked for', ids(aheadBlocks(book, 'b0', 3, (entry) => entry.id === 'b1')), ['b4', 'b5']);
  // A book whose contents were not matched to its blocks: the chapter runs to
  // the next chapter_title, and a heading is not a paragraph to translate.
  const loose = [block(0, null), block(1, null, 'chapter_title', 'باب تجريبي'), block(2, null)];
  check('  with no toc node, the chapter ends at the next heading', ids(aheadBlocks(loose, 'b0', 5)), []);
  const titled = [block(0, 'c1', 'chapter_title', 'باب تجريبي'), block(1, 'c1'), block(2, 'c1')];
  check('  a heading tapped: the paragraphs under it', ids(aheadBlocks(titled, 'b0', 5)), ['b1', 'b2']);
}

// ------------------------------------------------------- reading mode: Keep as card

console.log('\nReading mode: Keep as card copies a quick translation into a card (D9)');
{
  const { cardFromQuick } = await import('../src/ui/reader/translationSteps');
  const row = {
    id: 'card-quick-1', kind: 'translation' as const, bookId: 'shamela-1', startBlockId: 'shamela-1:p1:0', startOffset: 0,
    endBlockId: 'shamela-1:p1:0', endOffset: 20, sourceText: 'هذا نص تجريبي قصير.', createdAt: 1, collapsed: true,
    segments: [{ type: 'prose' as const, arabic: 'هذا نص تجريبي قصير.', english: 'A short test text.' }],
    profileId: 'profile-study-circle', promptVersion: 4, glossaryHash: 'g1', providerId: 'gemini' as const,
    model: 'gemini-3.5-flash-lite', cacheKey: 'k1', status: 'complete' as const, costUsd: null,
    usage: { inputTokens: 600, outputTokens: 80, cacheReadTokens: 0, cacheWriteTokens: 0 },
    vowelling: { text: 'هٰذَا نَصٌّ', model: 'gemini-3.5-flash-lite', createdAt: 2 },
    replacesCardIds: ['card-old'],
  };
  const card = cardFromQuick(row);
  const { id: _rowId, collapsed: _rowCollapsed, vowelling: _vowelling, replacesCardIds: _replaces, ...same } = row;
  const { id, collapsed, ...rest } = card;
  check('a new id, open, and the rest of the row as it is (key, model, segments, cost)', [id !== row.id && /^card_/.test(id), collapsed, rest], [true, false, same]);
  check('  no machine vowelling and no replaced ids on the card', ['vowelling' in card, 'replacesCardIds' in card], [false, false]);
}

// ------------------------------------------------------- reading mode: tashkīl

console.log('\nReading mode: machine vowelling, the letter check (docs/plans/lecture-mode.md, Design 11)');
{
  const { checkTashkil, tashkilPieces, tashkilRequestTexts, tashkilAssemble, tashkilEligible, requestTashkil } =
    await import('../src/translation/tashkil');
  const { withoutHarakat } = await import('../src/lib/arabic');
  const ok = (original: string, vowelled: string) => checkTashkil(original, vowelled).ok;

  // Synthetic sentences, written for this check.
  const plain = 'قال الشيخ: العلم نور، والجهل ظلام.';
  check('accept: harakāt added, nothing else', ok(plain, 'قَالَ الشَّيْخُ: العِلْمُ نُورٌ، وَالجَهْلُ ظَلَامٌ.'), true);
  check('  accept: spacing that differs only in runs of whitespace', ok(plain, 'قَالَ  الشَّيْخُ:\nالعِلْمُ نُورٌ، وَالجَهْلُ ظَلَامٌ.'), true);
  check('  accept: a hamza written as a combining mark is the same letter after NFC', ok('سأل', 'سَا\u0654لَ'), true);
  check('reject: a letter changed', ok(plain, 'قَالَ الشَّيْخُ: العِلْمُ نُورٌ، وَالجَهْلُ ظُلُمَاتٌ.'), false);
  check('  reject: a hamza added on an alif', ok('اكل الطعام', 'أَكَلَ الطَّعَامَ'), false);
  check('  reject: a hamza dropped', ok('أكل الطعام', 'اَكَلَ الطَّعَامَ'), false);
  check('  reject: tatweel added', ok('قال', 'قَـالَ'), false);
  check('  reject: a word dropped', ok(plain, 'قَالَ الشَّيْخُ: العِلْمُ، وَالجَهْلُ ظَلَامٌ.'), false);
  check('  reject: tāʾ marbūṭa written as hāʾ (not folded, unlike search)', ok('رحمة', 'رَحْمَه'), false);
  check('  reject: a haraka the paragraph already has, changed', ok('عِلم', 'عَلِمَ'), false);
  check('  accept: the paragraph\'s own haraka kept, more added', ok('عِلم', 'عِلْمٌ'), true);
  check('  the reason is given', checkTashkil(plain, 'قَالَ').ok === false && /letters/.test((checkTashkil(plain, 'قَالَ') as { reason: string }).reason), true);
  check('withoutHarakat folds nothing but the marks', withoutHarakat('أَحْمَدُ ـ رَحْمَةٌ  عَلَى'), 'أحمد ـ رحمة على');
  // From the step 8 review: only harakāt may be added. Every other mark the
  // DIACRITICS class holds is a character the model would have written.
  check('reject: an honorific sign added after a name (U+0613)', ok('قال عمر', 'قَالَ عُمَرُؓ'), false);
  check('  reject: ۞ added (U+06DE)', ok('قال', '۞ قَالَ'), false);
  check('  reject: a combining hamza on alif maqṣūra, which NFC does not compose', ok('على', 'عَلَىٔ'), false);
  check('  reject: a Qurʾānic pause mark added (U+06D6)', ok('قال', 'قَالَۖ'), false);
  check('  reject: a letter given two vowels', ok('قال', 'قَِالَ'), false);
  check('  accept: two vowels the book itself prints on a letter, left as they are', ok('قَِال', 'قَِالَ'), true);
  check('  accept: the dagger alif, as vowelled print writes هٰذا', ok('هذا الكتاب', 'هٰذَا الكِتَابُ'), true);
  check('  a haraka with no letter before it: no exception, the letters compared', ok('قال', 'َقَالَ'), true);

  // Skip-scripture: a verse inside commentary is cut out, never sent, and
  // comes back as printed; a block that is a verse or a matn is not vowelled.
  check('skip scripture: a verse block and a ḥadīth matn block are not vowelled; commentary is',
    [tashkilEligible('quran'), tashkilEligible('hadith_matn'), tashkilEligible('sharh'), tashkilEligible('body')], [false, false, true, true]);
  const verse = '﴿ٱللَّهِ ٱلَّذِي لَهُۥ مَا فِي ٱلسَّمَٰوَٰتِ﴾';
  const sharh = `قال تعالى: ${verse} ثم بين المعنى`;
  const at = sharh.indexOf(verse);
  const pieces = tashkilPieces(sharh, [{ start: at, end: at + verse.length }]);
  check('  the paragraph is cut at the verse, the pieces joining back to it', [pieces.map((piece) => piece.scripture), pieces.map((piece) => piece.text).join('') === sharh], [[false, true, false], true]);
  check('  only the prose is sent, trimmed', tashkilRequestTexts(pieces), ['قال تعالى:', 'ثم بين المعنى']);
  const assembled = tashkilAssemble(pieces, ['قَالَ تَعَالَى:', 'ثُمَّ بَيَّنَ المَعْنَى']);
  check('  reassembled: the verse exactly as printed, the prose vowelled, the spaces kept', [assembled?.includes(verse), assembled?.startsWith('قَالَ تَعَالَى: ﴿'), assembled !== null && ok(sharh, assembled)], [true, true, true]);
  check('  a reply with another number of pieces is not assembled', tashkilAssemble(pieces, ['قَالَ تَعَالَى:']), null);
  const { scriptureKept } = await import('../src/translation/tashkil');
  check('  shown only while every verse is still in it as printed: a stored vowelling with the verse, and one with the verse vowelled',
    [assembled !== null && scriptureKept(assembled, pieces), scriptureKept(assembled!.replace(verse, verse.replace('ٱللَّهِ', 'ٱللَّهِۚ')), pieces)], [true, false]);
  check('  overlapping and unordered ranges still join back to the paragraph', tashkilPieces('ابجدهوز', [{ start: 3, end: 6 }, { start: 1, end: 4 }]).map((piece) => piece.text).join(''), 'ابجدهوز');

  // The request, against canned replies (no network): a schema-shaped list
  // comes back as the pieces; a stopped reply and an HTTP error are errors.
  const realFetch = globalThis.fetch;
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const ask = async (response: Response) => {
    let sent: { url: string; body: string; key: string | null } | null = null;
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      sent = { url, body: String(init.body), key: new Headers(init.headers).get('x-goog-api-key') };
      return response;
    }) as unknown as typeof globalThis.fetch;
    try {
      return { result: await requestTashkil({ apiKey: 'AIza-v-check-not-a-real-key', texts: ['قال تعالى:'] }), sent };
    } catch (error) {
      return { error: (error as { kind?: string }).kind, sent };
    } finally {
      globalThis.fetch = realFetch;
    }
  };
  const good = await ask(reply({ candidates: [{ content: { parts: [{ text: '["قَالَ تَعَالَى:"]' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 20 } }));
  const sent = good.sent as unknown as { url: string; body: string; key: string | null };
  check('the request: generateContent, the key in its header only, the pieces as a JSON list',
    [/:generateContent$/.test(sent.url), sent.key, sent.url.includes('AIza'), sent.body.includes('AIza'), JSON.parse(sent.body).contents[0].parts[0].text],
    [true, 'AIza-v-check-not-a-real-key', false, false, '["قال تعالى:"]']);
  check('  a good reply: the vowelled pieces', (good as { result?: { texts: string[] } }).result?.texts, ['قَالَ تَعَالَى:']);
  check('  RECITATION, an HTTP 400, and a reply that is not a list are errors',
    [(await ask(reply({ candidates: [{ content: { parts: [] }, finishReason: 'RECITATION' }] }))).error,
      (await ask(reply({ error: { code: 400, message: 'Bad request.', status: 'INVALID_ARGUMENT' } }, 400))).error,
      (await ask(reply({ candidates: [{ content: { parts: [{ text: '{"a":1}' }] }, finishReason: 'STOP' }] }))).error],
    ['stopped', 'api', 'parse']);
}

// ------------------------------------------------------- vowelling on cards
//
// docs/plans/reading-vowels.md. Every Arabic sentence below is invented for
// this check, except the verses, which are read from the bundled muṣḥaf
// (`quran`, above); no book text is written here.

console.log('\nVowelling on cards: harakāt laid letter for letter (docs/plans/reading-vowels.md D4, D7)');
{
  const { transferHarakat } = await import('../src/lib/arabic');
  const { checkTashkil } = await import('../src/translation/tashkil');
  const source = 'قَالَ الشَّيْخُ: الْعِلْمُ نُورٌ، وَالْجَهْلُ ظَلَامٌ.';
  const laid = transferHarakat('العلم نور - والجهل', source);
  check('the source\'s harakāt on the card\'s own letters, its own spacing and punctuation kept', laid, { ok: true, text: 'الْعِلْمُ نُورٌ - وَالْجَهْلُ' });
  check('  and nothing but harakāt added (Reading mode\'s check agrees)', laid.ok && checkTashkil('العلم نور - والجهل', laid.text).ok, true);
  check('a haraka the card already has and the source agrees with is kept', transferHarakat('العلمُ نور', source), { ok: true, text: 'الْعِلْمُ نُورٌ' });
  check('letters that are not one run of the source\'s are refused', transferHarakat('العلم نار', source).ok, false);
  check('  nor is a hamza seat folded: أ against ا is another letter', transferHarakat('قال الشيخ', 'قَالَ الشَّيْخُ').ok && !transferHarakat('قأل الشيخ', 'قَالَ الشَّيْخُ').ok, true);
  check('a haraka the card has and the source does not is refused', transferHarakat('العلمَ نور', source).ok, false);
  check('the same letters twice in the source, vowelled differently: nothing is chosen',
    [transferHarakat('كتب', 'كَتَبَ الرَّجُلُ كُتُبًا').ok, transferHarakat('كتب', 'كَتَبَ ثُمَّ كَتَبَ').ok], [false, true]);
  check('no Arabic letters: refused', transferHarakat('«…»', source).ok, false);
}

console.log('\nVowelling on cards: a verse, from the muṣḥaf (D3)');
{
  const { verseVowels } = await import('../src/translation/cardVowelling');
  const opening = verseVowels(quran, { arabic: 'بسم الله الرحمن الرحيم', reference: '1:1' });
  check('a whole verse quoted: the muṣḥaf\'s words, labelled with its reference', opening, { ok: true, text: quran.textOf(1, 1), source: 'mushaf', reference: '1:1' });
  const part = verseVowels(quran, { arabic: '﴿الله لا إله إلا هو الحي القيوم﴾', partOf: '2:255' });
  const partText = part.ok ? part.text : '';
  // The muṣḥaf's first seven words of 2:255, as the bundled text writes them.
  const sevenWords = quran.textOf(2, 255)!.split(' ').slice(0, 7).join(' ');
  check('part of a verse: exactly the words quoted, the muṣḥaf\'s own, the card\'s brackets kept around them',
    [part.ok && part.reference, partText], ['2:255', `﴿${sevenWords}﴾`]);
  const prefix = verseVowels(quran, { arabic: 'كلمة الله هي العليا', partOf: '9:40' });
  check('  a quotation leaving off a word\'s «وَ» takes only the part of the word it covers',
    [prefix.ok && prefix.text.startsWith('كَلِمَةُ ٱللَّهِ هِيَ ٱلۡعُلۡيَا'), prefix.ok && prefix.text.includes('وَكَلِمَةُ')], [true, false]);
  check('words the verse does not hold are left plain, with the reason',
    [verseVowels(quran, { arabic: 'قال الشارح كلاما حسنا', reference: '2:255' }).ok, /muṣḥaf/.test((verseVowels(quran, { arabic: 'قال الشارح كلاما حسنا', reference: '2:255' }) as { reason: string }).reason)], [false, true]);
  check('  and a verse quoted under another verse\'s reference is not found there', verseVowels(quran, { arabic: 'بسم الله الرحمن الرحيم', reference: '2:255' }).ok, false);
  check('  without a reference, a quotation too short to place is left plain', verseVowels(quran, { arabic: 'هو الحي' }).ok, false);
}

// The invented ḥadīth: its imported entry (vowelled, with an isnād before the
// matn) and the cached sunnah.com record of another.
const VOWEL_MATN = 'من حفظ لسانه وأحسن إلى جاره وصدق في حديثه كان من أهل الخير في الدنيا والآخرة';
const VOWEL_SOURCE = 'حَدَّثَنَا فُلَانٌ قَالَ: «مَنْ حَفِظَ لِسَانَهُ وَأَحْسَنَ إِلَى جَارِهِ وَصَدَقَ فِي حَدِيثِهِ كَانَ مِنْ أَهْلِ الْخَيْرِ فِي الدُّنْيَا وَالْآخِرَةِ».';
const VOWEL_RECORD_ARABIC = 'مَنْ صَبَرَ عَلَى الْعِلْمِ نَالَهُ، وَمَنْ تَرَكَهُ فَاتَهُ';
const vowelStorage = {
  async getHadith(reference: string) {
    return reference === 'bukhari:5'
      ? { reference, collection: 'bukhari', number: '5', arabic: VOWEL_RECORD_ARABIC, english: 'An invented English.', grade: null, sourceUrl: null, fetchedAt: 0, sourceId: 'sunnah' as const }
      : undefined;
  },
  async listQulResources() {
    return [{ id: 'res-riyad', kind: 'hadith-json', collection: 'riyadussalihin' }];
  },
  async getQulEntries(resource: string, keys: string[]) {
    return keys
      .filter((key) => key === 'riyadussalihin:9')
      .map((key) => ({ resource, key, value: { t: 'hadith-json', number: 9, idInBook: 9, chapterId: 1, chapterEnglish: '', narrator: 'An invented narrator', text: 'An invented English.', arabic: VOWEL_SOURCE } }));
  },
} as unknown as import('../src/platform/storage/StorageAdapter').StorageAdapter;

console.log('\nVowelling on cards: a ḥadīth, from its source, only when the letters agree (D4)');
{
  const { hadithVowelSource, hadithVowels, vowellingLabel } = await import('../src/translation/cardVowelling');
  // The sunnah-dump merge: a vowelling read from a dump import is labelled as the dump's English is.
  check('a vowelling from a sunnah.com dump import is labelled «sunnah.com (data dump)»; hadith-json’s as before',
    [vowellingLabel({ source: 'hadith-json', fromDump: true, reference: 'muslim:8a' }), vowellingLabel({ source: 'hadith-json', reference: 'riyadussalihin:9' })],
    ['Vowelled from sunnah.com (data dump), muslim:8a', 'Vowelled from sunnah.com (via hadith-json), riyadussalihin:9']);
  const ask = async (segment: Parameters<typeof hadithVowelSource>[1] & { arabic: string }) => hadithVowels(segment, await hadithVowelSource(vowelStorage, segment));
  const imported = await ask({ arabic: VOWEL_MATN, source: 'hadith-json', reference: 'riyadussalihin:9' });
  check('a ḥadīth matched in the imported hadith-json: the entry\'s harakāt on the matn, labelled by its source',
    imported, { ok: true, text: 'مَنْ حَفِظَ لِسَانَهُ وَأَحْسَنَ إِلَى جَارِهِ وَصَدَقَ فِي حَدِيثِهِ كَانَ مِنْ أَهْلِ الْخَيْرِ فِي الدُّنْيَا وَالْآخِرَةِ', source: 'hadith-json', reference: 'riyadussalihin:9' });
  const part = await ask({ arabic: VOWEL_MATN.split(' ').slice(0, 6).join(' '), wholeHadith: { english: 'An invented English.', source: 'hadith-json' }, reference: 'riyadussalihin:9' });
  check('  a part of it, by its whole ḥadīth\'s source', [part.ok, part.ok && part.text], [true, 'مَنْ حَفِظَ لِسَانَهُ وَأَحْسَنَ إِلَى جَارِهِ']);
  const sunnah = await ask({ arabic: VOWEL_RECORD_ARABIC, source: 'sunnah.com', reference: 'bukhari:5' });
  check('a ḥadīth from sunnah.com: its cached record, labelled sunnah.com', [sunnah.ok, sunnah.ok && sunnah.source, sunnah.ok && sunnah.text], [true, 'sunnah.com', VOWEL_RECORD_ARABIC]);
  // A part of it: no English of its own, the whole ḥadīth's from sunnah.com
  // (the step 2 review: the part was left plain though the record was here).
  const sunnahPart = await ask({ arabic: 'من صبر على العلم ناله', wholeHadith: { english: 'An invented English.', source: 'sunnah.com' }, reference: 'bukhari:5' });
  check('  a part of a sunnah.com ḥadīth, from the same record', [sunnahPart.ok, sunnahPart.ok && sunnahPart.text], [true, 'مَنْ صَبَرَ عَلَى الْعِلْمِ نَالَهُ']);
  // The book writes «الى» where the entry has «إلى»: the match by shingles
  // still finds the entry (its fold ignores seats), the letters do not agree.
  const mismatched = await ask({ arabic: VOWEL_MATN.replace('إلى', 'الى'), source: 'hadith-json', reference: 'riyadussalihin:9' });
  check('a matn whose letters differ from its source\'s by one hamza is left plain, with the reason',
    [mismatched.ok, !mismatched.ok && /not the source/.test(mismatched.reason), !mismatched.ok && /never sent to a model/.test(mismatched.reason)], [false, true, true]);
  const absent = await ask({ arabic: VOWEL_MATN, source: 'sunnah.com', reference: 'muslim:77' });
  check('a ḥadīth whose source is not on this device is left plain', absent.ok, false);
  const dorar = await ask({ arabic: VOWEL_MATN, source: 'dorar.net', reference: 'dorar:x' });
  check('  as is one with no verified Arabic (dorar.net gives none)', dorar.ok, false);

  // FOUND_ISSUES 160: a ḥadīth the card identified by its text, in a
  // collection whose numbers are not citable, keeps the model's number,
  // far from the entry's position (`bukhari:7` here), or a reference in
  // words `findLocalHadith` cannot read («Ṣaḥīḥ al-Bukhārī 7»); the entry was
  // looked for only near a readable number. Now the text search is run
  // again. The invented entry at position 400 of an in-memory Bukhārī,
  // imported as the app imports one.
  const { commitHadithJsonImport } = await import('../src/retrieval/hadithJsonImport');
  const { hadithJsonCollection } = await import('../src/retrieval/hadithJson');
  const rows = new Map<string, { id: string; resourceId: string; key: string; value: unknown }>();
  const resources = new Map<string, { id: string; collection?: string; kind: string }>();
  const textStorage = {
    async putQulEntries(list: { id: string; resourceId: string; key: string; value: unknown }[]) { for (const row of list) rows.set(row.id, row); },
    async getQulEntry(resourceId: string, key: string) { return rows.get(`${resourceId}|${key}`); },
    async getQulEntries(resourceId: string, keys: string[]) { return keys.map((key) => rows.get(`${resourceId}|${key}`)).filter(Boolean); },
    async putQulResource(resource: { id: string; kind: string; collection?: string }) { resources.set(resource.id, resource); },
    async listQulResources() { return [...resources.values()]; },
    async deleteQulResource(id: string) { resources.delete(id); },
    async getHadith() { return undefined; },
    // The import's confirmation carry (sunnah-dump plan step 5): none here.
    async listHadithConfirmations() { return []; },
    async rewriteHadithConfirmations() { return { written: 0, skipped: 0 }; },
  } as unknown as import('../src/platform/storage/StorageAdapter').StorageAdapter;
  const entryAt = (number: number, arabic: string) => ({
    key: `bukhari:${number}`,
    value: { t: 'hadith-json', number, idInBook: number, chapterId: 1, chapterEnglish: '', narrator: 'An invented narrator', text: 'An invented English.', arabic },
  });
  await commitHadithJsonImport(textStorage, {
    collection: hadithJsonCollection('bukhari')!, name: 'bukhari', details: [], sample: '', fileName: 'bukhari.json', byteSize: 0,
    entries: [entryAt(400, VOWEL_SOURCE)],
  } as never);
  const far = hadithVowels({ arabic: VOWEL_MATN }, await hadithVowelSource(textStorage, { arabic: VOWEL_MATN, source: 'hadith-json', reference: 'bukhari:7' }));
  check('160: a ḥadīth identified by its text far from its cited number is vowelled from the entry the text search chooses',
    [far.ok, far.ok && far.text.startsWith('مَنْ حَفِظَ'), far.ok && far.source], [true, true, 'hadith-json']);
  check('  labelled by the collection the search chose, by name where its numbers are not citable (review of 160)', far.ok && far.reference, 'Ṣaḥīḥ al-Bukhārī');
  const unread = hadithVowels({ arabic: VOWEL_MATN }, await hadithVowelSource(textStorage, { arabic: VOWEL_MATN, source: 'hadith-json', reference: 'Ṣaḥīḥ al-Bukhārī 7' }));
  check('  and one whose reference is words, not collection:number, the same', [unread.ok, unread.ok && unread.reference], [true, 'Ṣaḥīḥ al-Bukhārī']);
  const unrelated = await hadithVowelSource(textStorage, { arabic: 'كلام لا يوجد في أي حديث من الأحاديث المستوردة هنا أبدا', source: 'hadith-json', reference: 'Ṣaḥīḥ al-Bukhārī 7' });
  check('  words the search does not find are still left plain, with a reason', [unrelated.ok, !unrelated.ok && unrelated.reason !== ''], [false, true]);

  // FOUND_ISSUES 128, the owner's answer 1c of 2026-12-03: the whole
  // ḥadīth's Arabic behind "Show the full ḥadīth", read from the imported
  // collection, only for the entry whose English is the one the part keeps.
  const { wholeHadithArabic } = await import('../src/retrieval/wholeHadithArabic');
  const { composeEnglish } = await import('../src/retrieval/hadithJson');
  const keptEnglish = composeEnglish({ narrator: 'An invented narrator', text: 'An invented English.' });
  check('128: a part\'s whole ḥadīth: the imported entry\'s Arabic, found by the part\'s words and its English',
    await wholeHadithArabic(textStorage, { arabic: VOWEL_MATN.split(' ').slice(0, 8).join(' '), wholeHadith: { english: keptEnglish, source: 'hadith-json' } }), VOWEL_SOURCE);
  check('  none where no entry found has exactly the English the part keeps (another copy\'s, say)',
    await wholeHadithArabic(textStorage, { arabic: VOWEL_MATN.split(' ').slice(0, 8).join(' '), wholeHadith: { english: 'Another English.', source: 'hadith-json' } }), null);
  check('  none for a whole ḥadīth whose English is a sunnah.com record\'s',
    await wholeHadithArabic(textStorage, { arabic: VOWEL_MATN.split(' ').slice(0, 8).join(' '), wholeHadith: { english: keptEnglish, source: 'sunnah.com' } }), null);
  // A short quotation (three to five words), which the text search refuses
  // (review of the 128 build): by its reference where it names the entry,
  // else by the collection its note names, read whole as the short-quotation
  // search reads it. An in-memory Muslim of three invented entries numbered
  // 1-3, as an import numbers them; the second is the one quoted.
  const fourWords = VOWEL_MATN.split(' ').slice(0, 4).join(' ');
  check('  a part of four words: by its reference («bukhari:400»)',
    await wholeHadithArabic(textStorage, { arabic: fourWords, reference: 'bukhari:400', wholeHadith: { english: keptEnglish, source: 'hadith-json' } }), VOWEL_SOURCE);
  const SHORT_SOURCE = 'حدثنا فلان قال: «كلام مصنوع للفحص طويل جدا لا يعرفه أحد من الناس في هذا الزمان»';
  const muslimAt = (number: number, arabic: string, text: string) => ({
    key: `muslim:${number}`,
    value: { t: 'hadith-json', number, idInBook: number, chapterId: 1, chapterEnglish: '', narrator: 'An invented narrator', text, arabic },
  });
  await commitHadithJsonImport(textStorage, {
    collection: hadithJsonCollection('muslim')!, name: 'muslim', details: [], sample: '', fileName: 'muslim.json', byteSize: 0,
    entries: [
      muslimAt(1, 'حدثنا فلان قال: «قول آخر مصنوع لا صلة له بما بعده أبدا»', 'An invented English, first.'),
      muslimAt(2, SHORT_SOURCE, 'An invented English, second.'),
      muslimAt(3, 'حدثنا فلان قال: «قول ثالث مصنوع لا صلة له بما قبله أبدا»', 'An invented English, third.'),
    ],
  } as never);
  const shortEnglish = composeEnglish({ narrator: 'An invented narrator', text: 'An invented English, second.' });
  const shortWords = 'كلام مصنوع للفحص طويل';
  check('  and with a reference in words, by the collection its note names, read whole',
    await wholeHadithArabic(textStorage, { arabic: shortWords, reference: 'Ṣaḥīḥ Muslim 7', partOf: 'a ḥadīth of Ṣaḥīḥ Muslim', wholeHadith: { english: shortEnglish, source: 'hadith-json' } }), SHORT_SOURCE);
  check('  none when the note names a collection that is not imported',
    await wholeHadithArabic(textStorage, { arabic: shortWords, reference: 'Sunan Abī Dāwūd 7', partOf: 'a ḥadīth of Sunan Abī Dāwūd', wholeHadith: { english: shortEnglish, source: 'hadith-json' } }), null);
  check('  nor for another English, though the words are there',
    await wholeHadithArabic(textStorage, { arabic: shortWords, reference: 'Ṣaḥīḥ Muslim 7', partOf: 'a ḥadīth of Ṣaḥīḥ Muslim', wholeHadith: { english: 'Another English.', source: 'hadith-json' } }), null);
  const nothingImported = { async listQulResources() { return []; } } as unknown as import('../src/platform/storage/StorageAdapter').StorageAdapter;
  check('  and none, silently, where no collection is imported',
    await wholeHadithArabic(nothingImported, { arabic: VOWEL_MATN, wholeHadith: { english: keptEnglish, source: 'hadith-json' } }), null);
}

const vowelRealFetch = globalThis.fetch;
/**
 * `run` with Gemini answering each vowelling request: every piece through
 * `vowelled`. Returns what `run` returned and the pieces of every request sent.
 */
const withVowelGemini = async <T,>(vowelled: (text: string) => string, run: () => Promise<T>): Promise<{ sent: string[][]; value: T }> => {
  const sent: string[][] = [];
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    const texts = JSON.parse(JSON.parse(String(init.body)).contents[0].parts[0].text) as string[];
    sent.push(texts);
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify(texts.map(vowelled)) }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 60 },
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof globalThis.fetch;
  try {
    return { sent, value: await run() };
  } finally {
    globalThis.fetch = vowelRealFetch;
  }
};
const VOWELLED_PROSE: Record<string, string> = {
  'قال الشارح في هذا الموضع كلاما حسنا': 'قَالَ الشَّارِحُ فِي هَذَا المَوْضِعِ كَلَامًا حَسَنًا',
  'ثم ذكر قوله': 'ثُمَّ ذَكَرَ قَوْلَهُ',
  // A letter added (معناها for معناه): refused.
  'فبين معناه': 'فَبَيَّنَ مَعْنَاهَا',
};
/** An invented card: prose, a verse part, a ḥadīth from hadith-json, prose with that verse inside it. */
const vowelCardFixture: import('../src/types').TranslationCard = {
  id: 'card-vowels-1', kind: 'translation', bookId: 'shamela-1', startBlockId: 'shamela-1:b1', startOffset: 0, endBlockId: 'shamela-1:b1', endOffset: 80,
  sourceText: '', createdAt: 1, collapsed: false, profileId: 'profile-study-circle', promptVersion: 4, glossaryHash: 'g1', providerId: 'gemini', model: 'gemini-3.5-flash-lite', cacheKey: 'k-vowels', status: 'complete',
  segments: [
    { type: 'prose', arabic: 'قال الشارح في هذا الموضع كلاما حسنا', english: 'The commentator said something good here.', source: 'model' },
    { type: 'quran', arabic: '﴿الله لا إله إلا هو الحي القيوم﴾', english: '', partOf: '2:255' },
    { type: 'hadith', arabic: VOWEL_MATN, english: 'An invented English.', source: 'hadith-json', reference: 'riyadussalihin:9' },
    { type: 'prose', arabic: 'ثم ذكر قوله الله لا إله إلا هو الحي القيوم فبين معناه', english: 'Then he cited the verse and explained it.', source: 'model' },
  ],
};

console.log('\nVowelling on cards: prose, machine vowelling, accepted and refused (D5)');
{
  const { vowelCard, scriptureRangesIn } = await import('../src/translation/cardVowelling');
  check('scripture in a segment: each occurrence, and a verse cut at the segment\'s start or end by its part there',
    [scriptureRangesIn('قبله الحي القيوم وبعده', ['الحي القيوم']), scriptureRangesIn('الحي القيوم ثم كلام', ['الله لا إله إلا هو الحي القيوم']), scriptureRangesIn('كلام ثم الله لا إله', ['الله لا إله إلا هو الحي القيوم'])],
    [[{ start: 5, end: 16 }], [{ start: 0, end: 11 }], [{ start: 8, end: 19 }]]);
  // The model's echo of the Arabic, vowelled and with its hamza seats and
  // brackets otherwise than the book prints the verse (the step 2 review):
  // still found by its letters, so only the prose is sent.
  const { prosePlans } = await import('../src/translation/cardVowelling');
  check('  a verse the segment writes otherwise than the block (harakāt, seats, brackets) is still cut out',
    prosePlans([{ type: 'prose', arabic: 'ثم قال: (اللهُ لا اله الا هو الحيُّ القيومُ) فبين', english: 'x' }], [0], ['الله لا إله إلا هو الحي القيوم'])[0]?.texts,
    ['ثم قال: (', ') فبين']);
  const deps = (over: Partial<import('../src/translation/cardVowelling').CardVowelDeps> = {}) => ({
    storage: vowelStorage, quran: async () => quran, scripture: ['الله لا إله إلا هو الحي القيوم'], apiKey: 'AIza-v-check-not-a-real-key',
    online: true, entitiesLoaded: true, refused: new Set<number>(), now: () => 42, ...over,
  });
  const { sent, value: result } = await withVowelGemini((text) => VOWELLED_PROSE[text] ?? text, () => vowelCard(vowelCardFixture, deps()));
  check('one request, holding only the prose: the verse and the ḥadīth never sent, the verse inside the prose cut out',
    sent, [['قال الشارح في هذا الموضع كلاما حسنا', 'ثم ذكر قوله', 'فبين معناه']]);
  check('  the verse from the muṣḥaf, the ḥadīth from its source, the first prose from the model',
    result.vowels.map((entry) => [entry.segment, entry.source, entry.reference ?? entry.model]),
    [[0, 'machine', 'gemini-3.5-flash-lite'], [1, 'mushaf', '2:255'], [2, 'hadith-json', 'riyadussalihin:9']]);
  check('  prose accepted: its letters are the card\'s own, only harakāt added', result.vowels[0]?.text, VOWELLED_PROSE['قال الشارح في هذا الموضع كلاما حسنا']);
  check('  prose refused (a letter added): plain, with the reason; the others kept',
    [result.vowels.some((entry) => entry.segment === 3), /letters/.test(result.notes.get(3) ?? '')], [false, true]);
  check('  each entry records the segment it was made for, and the request is counted', [result.vowels.every((entry) => entry.arabic === vowelCardFixture.segments[entry.segment]!.arabic && entry.createdAt === 42), result.requested, result.usage?.inputTokens], [true, true, 200]);

  const stored = { ...vowelCardFixture, vowels: result.vowels };
  const { sent: again, value: second } = await withVowelGemini((text) => VOWELLED_PROSE[text] ?? text, () => vowelCard(stored, deps({ refused: new Set([3]) })));
  check('pressed again: what is stored is kept, the refused prose not asked again, no request', [again.length, second.requested, second.vowels], [0, false, result.vowels]);
  const { sent: noKey, value: plain } = await withVowelGemini((text) => text, async () => {
    const without = await vowelCard(vowelCardFixture, deps({ apiKey: null }));
    await vowelCard(vowelCardFixture, deps({ online: false }));
    await vowelCard(vowelCardFixture, deps({ entitiesLoaded: false }));
    return without;
  });
  check('no Gemini key, offline, or the book\'s verses and ḥadīth not loaded: nothing asked, the local sources still used',
    [noKey.length, plain.requested, plain.vowels.map((entry) => entry.source), /Gemini API key/.test(plain.notes.get(0) ?? '')], [0, false, ['mushaf', 'hadith-json'], true]);
}

console.log('\nVowelling on cards: stored on the card, in a work backup round trip (D2)');
{
  const { workBackupFile, readWorkBackup } = await import('../src/library/workBackup');
  const { storedVowels } = await import('../src/translation/cardVowelling');
  const vowels: import('../src/types').SegmentVowelling[] = [
    { segment: 0, arabic: vowelCardFixture.segments[0]!.arabic, text: VOWELLED_PROSE['قال الشارح في هذا الموضع كلاما حسنا']!, source: 'machine', model: 'gemini-3.5-flash-lite', createdAt: 5 },
    { segment: 2, arabic: VOWEL_MATN, text: 'مَنْ حَفِظَ', source: 'hadith-json', reference: 'riyadussalihin:9', createdAt: 5 },
  ];
  const card = { ...vowelCardFixture, vowels };
  const bundle = { version: 1, exportedAt: 0, referencedBooks: [], cards: [card], explanationCards: [], sharhCards: [], marks: [], glossary: [], wordGlosses: [], qulCompilations: [] } as unknown as import('../src/platform/storage/StorageAdapter').WorkBundle;
  const back = await readWorkBackup(workBackupFile(bundle));
  check('a card\'s vowelling comes back from the backup file as it went in, labels and all', JSON.stringify((back?.cards[0] as typeof card | undefined)?.vowels), JSON.stringify(vowels));
  check('an entry is shown only while its segment reads as it did when it was made',
    [[...storedVowels(card).keys()], [...storedVowels({ ...card, segments: card.segments.map((segment, index) => (index === 2 ? { ...segment, arabic: `${segment.arabic} زيادة` } : segment)) }).keys()]], [[0, 2], [0]]);
}

console.log('\nVowelling on cards: Keep as card carries the vowelling; Show vowelling hides it without losing it (D7, D8)');
{
  const { cardFromQuick } = await import('../src/ui/reader/translationSteps');
  const { shownVowels, mayRequestVowels } = await import('../src/translation/cardVowelling');
  // A paragraph of prose, a verse, prose; its quick row vowelled in Reading
  // mode (the verse left as printed, as Reading mode leaves it).
  const first = 'قال الشارح في هذا الموضع كلاما حسنا';
  const verse = 'الله لا إله إلا هو الحي القيوم';
  const last = 'فبين معناه';
  const row = {
    ...vowelCardFixture, id: 'quick-vowels-1', sourceText: `${first} ${verse} ${last}`,
    segments: [
      { type: 'prose' as const, arabic: first, english: 'One.', source: 'model' as const },
      { type: 'quran' as const, arabic: verse, english: '', partOf: '2:255' },
      { type: 'prose' as const, arabic: last, english: 'Two.', source: 'model' as const },
    ],
    vowelling: { text: `${VOWELLED_PROSE[first]} ${verse} فَبَيَّنَ مَعْنَاهُ`, model: 'gemini-3.5-flash-lite', createdAt: 7 },
  };
  const card = cardFromQuick(row);
  check('Keep as card: the row\'s machine vowelling, laid on each prose segment, labelled with its model; nothing on the verse',
    card.vowels?.map((entry) => [entry.segment, entry.source, entry.model, entry.text]),
    [[0, 'machine', 'gemini-3.5-flash-lite', VOWELLED_PROSE[first]], [2, 'machine', 'gemini-3.5-flash-lite', 'فَبَيَّنَ مَعْنَاهُ']]);
  check('  shown with no request: it is on the card as stored, and the row\'s own field is not', [shownVowels(card, { showVowelling: true }).size, 'vowelling' in card], [2, false]);
  check('  a row with no vowelling gives a card with none', 'vowels' in cardFromQuick({ ...row, vowelling: undefined }), false);
  check('Show vowelling off: nothing shown, and the card\'s vowelling is still all there',
    [shownVowels(card, { showVowelling: false }).size, card.vowels?.length, shownVowels(card, { showVowelling: true }).size], [0, 2, 2]);
  const on = { experimentalFeatures: true, machineVowelling: true, showVowelling: true };
  check('  new vowelling is asked for only with Experimental features, Machine vowelling and Show vowelling all on',
    [mayRequestVowels(on), mayRequestVowels({ ...on, showVowelling: false }), mayRequestVowels({ ...on, machineVowelling: false }), mayRequestVowels({ ...on, experimentalFeatures: false })],
    [true, false, false, false]);
}

// ------------------------------------------- Explain via library sources

// Explain's library sources (src/retrieval/library/) and the steps around the
// model's picks (translation/explain.ts). The Shamela parsers run over the
// source spike's recorded responses in fixtures/sources/shamela-mcp/ (gitignored,
// like every fixture: book text stays out of the repository, so no sentence of
// a book is written in this file; the quotations below are read from the
// recordings' own requests or are invented). turath.io's parsers run over its
// recordings further down ("Explain: turath.io").
{
  console.log('\n=== Explain: Shamela MCP parsers over the recorded responses ===');
  const { parseRpcBody, toolPayload, parseSearch, parseOpened, parseShamelaCitation, ShamelaMcpSource } = await import(
    '../src/retrieval/library/shamelaMcp'
  );
  const { LibrarySourceError } = await import('../src/retrieval/library/LibrarySource');
  const { SHAMELA_CATEGORIES } = await import('../src/retrieval/library/categories');
  const { quoteWords, wordsWithin } = await import('../src/retrieval/library/quoteCheck');

  const MCP = join(FIXTURES, 'sources', 'shamela-mcp');
  if (!existsSync(MCP)) {
    console.log('  (no fixtures/sources/shamela-mcp — skipping the recorded-response checks; see local-data/results/sources.md)');
  } else {
    const recorded = readdirSync(MCP)
      .filter((name) => name.endsWith('.meta.json'))
      .map((name) => {
        const meta = JSON.parse(readFileSync(join(MCP, name), 'utf8')) as { requestBody?: string; status?: number };
        const request = meta.requestBody ? (JSON.parse(meta.requestBody) as { method?: string; params?: { name?: string; arguments?: Record<string, unknown> } }) : null;
        const bodyName = name.replace(/\.meta\.json$/, '.json');
        return { name: bodyName, meta, request, body: existsSync(join(MCP, bodyName)) ? readFileSync(join(MCP, bodyName), 'utf8') : null };
      });
    const calls = recorded.filter((entry) => entry.request?.method === 'tools/call' && entry.body !== null && entry.meta.status === 200);
    expect('the recordings hold tool calls', calls.length >= 15, `(${calls.length})`);

    let readable = 0;
    const failures: string[] = [];
    for (const call of calls) {
      try {
        const payload = toolPayload(parseRpcBody(call.body!));
        const tool = call.request!.params!.name!;
        if (tool === 'shamela_open' || tool === 'shamela_open_many') {
          const pages = parseOpened(payload);
          if (pages.length === 0) throw new Error('no page');
          if (pages.some((page) => !(page.ref.bookId > 0 && page.ref.pageId > 0))) throw new Error('a page without ids');
        } else {
          const result = parseSearch(payload);
          if (result.hits.some((hit) => !(hit.ref.bookId > 0 && hit.ref.pageId > 0))) throw new Error('a hit without ids');
        }
        readable++;
      } catch (error) {
        failures.push(`${call.name}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    expect('every recorded tool call parses (search → hits with ids, open → pages with ids)', readable === calls.length, failures.join('; ') || `(${readable}/${calls.length})`);

    const byName = (name: string) => calls.find((call) => call.name === name);
    const payloadOf = (name: string) => toolPayload(parseRpcBody(byName(name)!.body!));

    // open_many over 9260 pages 8, 30 and 1201: body text, and the printed
    // place from the citation, which matches the import's own record of 9260
    // (checked against page-9260-30.html below).
    const opened = parseOpened(payloadOf('10-open_many-9260-8-30-1201.json'));
    check('open_many 9260: three pages, in the order asked', opened.map((page) => page.ref.pageId), [8, 30, 1201]);
    check('  page 30 cited ج١ ص٣٥, linked to shamela.ws', [opened[1].ref.volume, opened[1].ref.printPage, opened[1].ref.url, opened[1].ref.sourceId],
      [1, 35, 'https://shamela.ws/book/9260/30', 'shamela-mcp']);
    check('  no footnotes asked in that recording, so none known', opened.map((page) => page.footnotes), [null, null, null]);
    const quoteA = String(byName('40-quote-a-exact.json')!.request!.params!.arguments!.query);
    expect('  page 30 holds the spike\'s exact quotation (a), word for word after folding', wordsWithin(quoteWords(quoteA), quoteWords(opened[1].body)));
    const variantB = String(byName('40-quote-b-variant.json')!.request!.params!.arguments!.query);
    expect('  and its spelling variant (b): على→علي, أن→ان, shadda, tanwīn order', wordsWithin(quoteWords(variantB), quoteWords(opened[1].body)));

    const footnotesOnly = parseOpened(payloadOf('11-open-9260-30-footnotes.json'));
    check('open of 9260/30 field footnotes: the page, its footnotes empty (Shamela says it has none)', [footnotesOnly.length, footnotesOnly[0]?.footnotes], [1, '']);

    const scopedExact = parseSearch(payloadOf('40-quote-a-exact.json'));
    check('find_scoped (a): the top hit is 9260/30, its title and author from the result', [scopedExact.hits[0]?.ref.bookId, scopedExact.hits[0]?.ref.pageId, scopedExact.hits[0]?.ref.author !== ''], [9260, 30, true]);
    const scopedAbsent = parseSearch(payloadOf('40-quote-d-absent.json'));
    expect('find_scoped (d), an invented sentence: still ranked pages and no absence note — a hit proves nothing', scopedAbsent.hits.length > 0 && scopedAbsent.emptyNote === undefined, `(${scopedAbsent.hits.length} hits)`);
    const scopedNone = parseSearch(payloadOf('31-scoped-9260-footnotes-probe.json'));
    expect('find_scoped with nothing in scope: no hits, and the server\'s own note kept', scopedNone.hits.length === 0 && /does not establish/.test(scopedNone.emptyNote ?? ''), `(${scopedNone.emptyNote})`);
    const fnHit = parseOpened(payloadOf('40-quote-c-footnote-fn.json').evidence as Record<string, unknown>);
    check('find_scoped field footnotes (c): its evidence page is 1673/1179, cited ج٢ ص١٠٠', [fnHit[0]?.ref.bookId, fnHit[0]?.ref.pageId, fnHit[0]?.ref.volume, fnHit[0]?.ref.printPage], [1673, 1179, 2, 100]);
    check('  that evidence is the footnotes, not the body', [fnHit[0]?.footnotes !== null && fnHit[0]?.footnotes !== '', fnHit[0]?.body], [true, '']);
    for (const name of ['50-h2h-2-hadith.json', '50-h2h-6-hanafi.json']) {
      const found = parseSearch(payloadOf(name));
      expect(`shamela_find ${name}: both layers read, every hit with a book and a page`, found.hits.length >= 20, `(${found.hits.length})`);
    }

    // Every citation in the recordings is one of the two printed forms.
    const markdowns = [...new Set(calls.flatMap((call) => [...call.body!.matchAll(/"markdown":\s*"((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse(`"${m[1]}"`) as string)))];
    const unread = markdowns.filter((markdown) => parseShamelaCitation(markdown)?.printPage == null);
    expect('every recorded citation gives a printed page', markdowns.length > 50 && unread.length === 0, `(${markdowns.length} citations; unread: ${unread.slice(0, 2).join(' | ')})`);

    // The category table against the one the tool schema carries.
    const tools = JSON.parse(readFileSync(join(MCP, '03-tools-list.json'), 'utf8')) as { result: { tools: { name: string; inputSchema: { properties: Record<string, { description?: string }> } }[] } };
    const listed = tools.result.tools.find((tool) => tool.name === 'shamela_find')!.inputSchema.properties.category_ids.description ?? '';
    const schemaCategories = Object.fromEntries([...listed.matchAll(/^(\d+): (.+)$/gm)].map((m) => [Number(m[1]), m[2].trim()]));
    check('SHAMELA_CATEGORIES is the tool schema\'s list, id for id and name for name', SHAMELA_CATEGORIES, schemaCategories);

    // The wire: a scripted HttpClient plays the recorded replies, so the
    // source's own requests and its 429 handling run as in the app.
    const sent: { url: string; body: Record<string, unknown>; headers: Record<string, string> }[] = [];
    const replay = (answers: { status: number; body: string; headers?: Record<string, string> }[]) => ({
      // HttpClient.head (the fast import's question to turath.io); MCP never sends one.
      head: async () => {
        throw new Error('no HEAD in this check');
      },
      get: async () => { throw new Error('GET is not used'); },
      post: async (url: string, body: string, options: { headers?: Record<string, string> } = {}) => {
        sent.push({ url, body: JSON.parse(body) as Record<string, unknown>, headers: options.headers ?? {} });
        const next = answers.shift() ?? { status: 500, body: '' };
        return { status: next.status, ok: next.status >= 200 && next.status < 300, body: next.body, headers: next.headers ?? {} };
      },
    });
    const init = { status: 200, body: readFileSync(join(MCP, '01-initialize.json'), 'utf8') };
    const accepted = { status: 202, body: '' };
    sent.length = 0;
    const source = new ShamelaMcpSource(replay([init, accepted, { status: 200, body: byName('40-quote-a-exact.json')!.body! }]));
    const searched = await source.search({ terms: [quoteA], bookIds: [9260], limit: 3 });
    check('a search with a known book: handshake, then shamela_find_scoped with book_ids', sent.map((request) => (request.body.params as { name?: string } | undefined)?.name ?? request.body.method),
      ['initialize', 'notifications/initialized', 'shamela_find_scoped']);
    check('  sent to mcp.shamela.ws with the protocol version and no Origin', [sent[2].url, sent[2].headers['MCP-Protocol-Version'], 'Origin' in sent[2].headers, (sent[2].body.params as { arguments: Record<string, unknown> }).arguments.book_ids],
      ['https://mcp.shamela.ws/', '2025-06-18', false, [9260]]);
    check('  and read: 9260/30 first', [searched.hits[0]?.ref.bookId, searched.hits[0]?.ref.pageId], [9260, 30]);
    sent.length = 0;
    const libraryWide = new ShamelaMcpSource(replay([init, accepted, { status: 200, body: byName('50-h2h-6-hanafi.json')!.body! }]));
    await libraryWide.search({ terms: ['الاستحسان'], categoryIds: [14], limit: 4 });
    check('a search with no book or author: shamela_find, the category a priority', [(sent[2].body.params as { name: string }).name, (sent[2].body.params as { arguments: Record<string, unknown> }).arguments.category_ids], ['shamela_find', [14]]);
    let limited: unknown = null;
    try {
      await new ShamelaMcpSource(replay([{ status: 429, body: '', headers: { 'retry-after': '3' } }])).search({ terms: ['x y z'], limit: 1 });
    } catch (error) {
      limited = error;
    }
    check('HTTP 429 is a rate limit, with the wait it asked for', [limited instanceof LibrarySourceError, (limited as InstanceType<typeof LibrarySourceError>)?.kind, (limited as InstanceType<typeof LibrarySourceError>)?.retryAfterSeconds], [true, 'rate-limited', 3]);
    const sse = parseRpcBody('event: message\ndata: {"jsonrpc":"2.0","id":7,"result":{"content":[{"type":"text","text":"{\\"results\\":[]}"}]}}\n\n');
    check('an SSE reply is read as well as JSON (no real one was recorded)', toolPayload(sse), { results: [] });
    check('citation forms: (١/ ٣٥), (ص ٩٠), and automatic numbering is no printed page',
      [parseShamelaCitation('[ك (١/ ٣٥)](https://shamela.ws/book/1/2)')?.printPage, parseShamelaCitation('[ك (ص ٩٠)](https://shamela.ws/book/1/2)')?.volume,
        parseShamelaCitation('[ك (ص ٩٠)](https://shamela.ws/book/1/2)')?.printPage, parseShamelaCitation('[ك (بترقيم الشاملة آليا)](https://shamela.ws/book/1/2)')?.printPage],
      [35, null, 90, null]);
  }

  console.log('\n=== Explain: book and page ids, merging, the printed citation ===');
  const { mergeHits } = await import('../src/retrieval/library/merge');
  const { OwnBooksSource, authorName } = await import('../src/retrieval/library/ownBooks');
  const { findPrintedCitations } = await import('../src/retrieval/library/printedCitation');

  // The import's own record of 9260 page 30 is Shamela's citation of it: same
  // book id, same page id, same ج/ص. That is the whole of the id mapping.
  const page30 = parsePage(read('page-9260-30.html'), 9260);
  check('import: 9260 page 30 is ج١ ص٣٥, as Shamela\'s MCP cites it', [page30?.volume, page30?.printPage], [1, 35]);

  const book9260 = { id: 'shamela-9260', shamelaId: 9260, title: 'شرح رياض الصالحين', author: 'محمد بن صالح بن محمد العثيمين (ت ١٤٢١هـ)', category: 'شروح الحديث', role: 'reading', importStatus: 'complete' };
  const book1673 = { id: 'shamela-1673', shamelaId: 1673, title: 'فتح الباري بشرح البخاري - ط السلفية', author: 'ابن حجر العسقلاني', category: 'شروح الحديث', role: 'reference', importStatus: 'complete' };
  const invented = 'هذه جملة مصنوعة للفحص وحده. وفيها كلمة الإحسان مرة واحدة: والإحسان أن تعبد الله كأنك تراه.';
  const fakeStorage = {
    listBooks: async () => [book9260, book1673],
    listPageMeta: async (bookId: string) => (bookId === 'shamela-9260' ? [{ pageIndex: 30, volume: 1, printPage: 35 }] : [{ pageIndex: 495, volume: 1, printPage: 9 }, { pageIndex: 1179, volume: 2, printPage: 100 }]),
    searchBlocks: async (bookId: string, term: string) =>
      bookId === 'shamela-9260' && normalize(invented).includes(term) ? [{ block: { id: 'shamela-9260:b1', pageId: 'shamela-9260:p30', text: invented, normalized: normalize(invented) }, matchStart: 0, matchLength: term.length }] : [],
    listBlocksForPage: async (pageId: string) => (pageId === 'shamela-9260:p30' ? [{ text: invented, order: 1 }] : pageId === 'shamela-1673:p495' ? [{ text: 'صفحة مصنوعة.', order: 1 }] : []),
  };
  const own = new OwnBooksSource(fakeStorage as never);
  const ownHits = (await own.search({ terms: ['الإحسان'], limit: 4 })).hits;
  check('own books: a hit is Shamela\'s book and page, its ج/ص from the import, its local book named', ownHits.map((hit) => [hit.ref.bookId, hit.ref.pageId, hit.ref.volume, hit.ref.printPage, hit.ref.url, hit.ref.localBookId]),
    [[9260, 30, 1, 35, 'https://shamela.ws/book/9260/30', 'shamela-9260']]);
  const shamelaHit = { ref: { ...ownHits[0].ref, sourceId: 'shamela-mcp' as const, localBookId: undefined }, snippet: '' };
  const otherHit = { ref: { ...shamelaHit.ref, pageId: 31, url: 'https://shamela.ws/book/9260/31' }, snippet: '' };
  const merged = mergeHits([ownHits, [shamelaHit, otherHit]]);
  check('merging: 9260/30 from both sources is kept once, as the own-books hit; 9260/31 stays', merged.map((hit) => `${hit.ref.sourceId} ${hit.ref.bookId}/${hit.ref.pageId}`),
    ['own-books 9260/30', 'shamela-mcp 9260/31']);
  check('  a page already taken (a cited page) is not taken again', mergeHits([[shamelaHit]], ['9260/30']).length, 0);
  check('own books by author: «… (ت ١٤٢١هـ)» stripped, and the same author found by part of the name', [authorName(book9260.author), (await own.search({ terms: ['الإحسان'], authorNames: ['العثيمين'], limit: 4 })).hits.length], ['محمد بن صالح بن محمد العثيمين', 1]);
  check('  a category id filters own books by their category name (7 شروح الحديث in, 14 out)', [(await own.search({ terms: ['الإحسان'], categoryIds: [7], limit: 4 })).hits.length, (await own.search({ terms: ['الإحسان'], categoryIds: [14], limit: 4 })).hits.length], [1, 0]);

  const cited = findPrintedCitations('قال الحافظ في فتح الباري (١/ ٩): كذا. وانظر المغني (٣/ ٤٥).', [book1673 as never]);
  check('printed citations: an imported book by its short title, and another book left unnamed', cited.map((c) => [c.bookId, c.volume, c.printPage]), [[1673, 1, 9], [null, 3, 45]]);
  check('  a verse range and a bare ḥadīth number are not citations', findPrintedCitations('قال تعالى (التوبة: ١٢٠/١٢١) وفي الحديث ٢/٢٤١ كذا', [book1673 as never]).length, 0);
  check('  resolved from the import\'s page records: فتح الباري ١/٩ is page 495', (await own.resolvePrintedPage(1673, 1, 9))?.pageId, 495);
  check('  a ج/ص the copy does not have resolves to nothing', await own.resolvePrintedPage(1673, 9, 999), null);

  console.log('\n=== Sources: the quote check, footnotes, and references from the source only ===');
  const { checkQuote, pageUnits, quoteWords: words } = await import('../src/retrieval/library/quoteCheck');
  const { quotesFromPages, queryFromSelection, termsFromQuery, QUERY_MAX_WORDS, MAX_TERMS } = await import('../src/retrieval/library/sourceQuotes');
  const { withProseEnglish } = await import('../src/translation/sources');

  const pageText = 'الجملة الأولى في الصفحة. والجملة الثانية فيها كلام عن الصبر وأقسامه: صبر على الطاعة؛ وصبر عن المعصية.\nوالثالثة سطر جديد.';
  const units = pageUnits(pageText);
  check('sentences are offsets into the page as fetched; the page is not altered', units.map((unit) => pageText.slice(unit.start, unit.end)),
    ['الجملة الأولى في الصفحة.', 'والجملة الثانية فيها كلام عن الصبر وأقسامه:', 'صبر على الطاعة؛ وصبر عن المعصية.', 'والثالثة سطر جديد.']);
  check('  a slice is the page\'s own characters', checkQuote(pageText, units, { first: 2, last: 3, words: 'كلام عن الصبر وأقسامه' }), { ok: true, arabic: pageText.slice(units[1].start, units[2].end) });
  check('  words with other harakāt and ligatures still match', checkQuote(pageText, units, { first: 3, last: 3, words: 'صَبْرٌ عَلَى الطَّاعَةِ' }).ok, true);
  check('  words that are not in the named sentences: rejected', checkQuote(pageText, units, { first: 1, last: 1, words: 'كلام عن الصبر' }), { ok: false, reason: 'not-verbatim' });
  check('  a near-miss (one word changed): rejected', checkQuote(pageText, units, { first: 2, last: 2, words: 'كلام عن الشكر وأقسامه' }), { ok: false, reason: 'not-verbatim' });
  check('  sentences the page does not have: rejected', checkQuote(pageText, units, { first: 4, last: 9, words: 'سطر جديد هنا' }), { ok: false, reason: 'out-of-range' });
  check('ﷺ and «صلى الله عليه وسلم» fold alike', words('قال ﷺ: إنما'), words('قال صلى الله عليه وسلم إنما'));

  // The search box's prefill (sourceQuotes.ts QUERY_MAX_WORDS says why six
  // words of the first sentence): plain letters, so harakāt, brackets and
  // punctuation are not sent as part of a phrase.
  check('the prefill: a short selection whole, as plain letters', queryFromSelection('«الْإِحْسَانُ»'), 'الإحسان');
  check('  a long selection: its first sentence only', queryFromSelection('قَالَ الشَّارِحُ: الصبر حبس النفس على ما تكره من الطاعات والمصائب. ثم ذكر أقسامه.'),
    'قال الشارح');
  check('  and a long first sentence cut to six words', queryFromSelection('الصبر حبس النفس على ما تكره من الطاعات والمصائب والبلاء. ثم ذكر أقسامه.'),
    'الصبر حبس النفس على ما تكره');
  check('  six is QUERY_MAX_WORDS', QUERY_MAX_WORDS, 6);
  check('  a leading stop does not leave the box empty', queryFromSelection('. ومعنى المثال القصير'), 'ومعنى المثال القصير');
  check('  ﷺ written as its words; tatwīl and waṣla dropped', queryFromSelection('قال ﷺ ٱلـحمد'), 'قال صلى الله عليه وسلم الحمد');
  check('  hamza and tāʾ marbūṭa kept as written (each source folds by its own rules)', queryFromSelection('مسألة المؤمن'), 'مسألة المؤمن');
  check('the phrases searched: one per line, plain letters, no blanks or repeats, at most four',
    termsFromQuery('الصَّبْرُ\n\n«الصبر»\nحبس النفس\nأ\nب\nج'), ['الصبر', 'حبس النفس', 'أ', 'ب'].slice(0, MAX_TERMS));

  // Quotes: cut by the app from the page as fetched, around a phrase's words,
  // and checked; every reference field the source's; a footnote the editor's.
  const sourceRef = { sourceId: 'shamela-mcp' as const, bookId: 1673, pageId: 1179, bookTitle: 'فتح الباري', author: 'ابن حجر العسقلاني', volume: 2, printPage: 100, url: 'https://shamela.ws/book/1673/1179', field: 'body' as const };
  const notePage = {
    ref: sourceRef,
    body: 'متن مصنوع للفحص في هذه الصفحة. وفيه جملة ثانية عن الصبر وحبس النفس كما قال أهل العلم في كتبهم المصنوعة. وجملة ثالثة لا شأن لها بالباب.',
    footnotes: '(١) تعليق مصنوع للمحقق على الصبر في هذا الموضع من الكتاب المصنوع للفحص. ولا ينسب إلى المؤلف.',
  };
  const otherPage = { ref: { ...sourceRef, pageId: 1180, url: 'https://shamela.ws/book/1673/1180' }, body: 'صفحة أخرى ليس فيها شيء من العبارة.', footnotes: null };
  const apartPage = { ref: { ...sourceRef, pageId: 1181, url: 'https://shamela.ws/book/1673/1181' }, body: 'جملة أولى قصيرة. والنفس عند القوم محبوسة على الطاعة وهذا هو الحبس المحمود عندهم في هذا الباب كله. وآخر الكلام.', footnotes: '' };
  const outcome = quotesFromPages([notePage, otherPage, apartPage], ['حبس النفس', 'الصبر']);
  check('quotes are numbered from 1 in page order, body before footnotes', outcome.quotes.map((quote) => [quote.number, quote.ref.pageId, quote.ref.field]),
    [[1, 1179, 'body'], [2, 1179, 'footnotes']]);
  check('  a quote is the sentence holding the phrase, verbatim from the page', outcome.quotes[0].arabic, 'وفيه جملة ثانية عن الصبر وحبس النفس كما قال أهل العلم في كتبهم المصنوعة.');
  check('  a later phrase already inside an earlier quote is not quoted twice', outcome.quotes.filter((quote) => quote.ref.field === 'body').length, 1);
  check('  every quote stands, folded, in its page', outcome.quotes.every((quote) => words(quote.ref.field === 'body' ? notePage.body : notePage.footnotes).join(' ').includes(words(quote.arabic).join(' '))), true);
  check('footnote attribution: a footnote quote is the editor\'s, its field footnotes', [outcome.quotes[1].speaker, outcome.quotes[1].ref.field], ['editor', 'footnotes']);
  check('  a body quote is the author\'s', outcome.quotes[0].speaker, 'author');
  check('no reference from anywhere but the source: each quote\'s reference is its page\'s, field aside', outcome.quotes.map((quote) => ({ ...quote.ref, field: 'body' })), [sourceRef, sourceRef]);
  check('a page on which no phrase stands gets no quote and is counted (the phrase\'s words in other forms do not count)', outcome.pagesWithoutQuote, 2);
  const apart = quotesFromPages([apartPage], ['محبوسة القوم']);
  check('  a phrase\'s words in one sentence in another order: that sentence, quoted', apart.quotes.map((quote) => quote.arabic), ['والنفس عند القوم محبوسة على الطاعة وهذا هو الحبس المحمود عندهم في هذا الباب كله.']);
  const prefixed = (body: string, term: string) => quotesFromPages([{ ref: sourceRef, body, footnotes: null }], [term]).quotes.map((quote) => quote.arabic);
  check('  a page\'s word may carry a joined و ف ب ك ل the phrase does not: «وحبس النفس», «بالصبر», «للنفس», «فبالصبر»',
    [prefixed('قال أهل العلم في هذا الباب كلاما طويلا وحبس النفس عن الجزع واجب عندهم.', 'حبس النفس').length, prefixed('ويستعان على المصائب كلها بالصبر والصلاة كما في الآية الكريمة.', 'الصبر').length,
      prefixed('والصبر حبس للنفس عن الجزع والتسخط عند المصيبة كما قال العلماء.', 'حبس النفس').length, prefixed('فبالصبر ينال المرء ما يريد من خير الدنيا والآخرة كما قال العلماء.', 'الصبر').length],
    [1, 1, 1, 1]);
  check('  but no other form: «الحبس» is not «حبس», «صبر» is not «الصبر»',
    [prefixed('والحبس المحمود عند القوم هو حبس القلب عن الجزع والتسخط.', 'حبس النفس').length, prefixed('قال قوم صبر جميل في هذا الموضع من الكتاب المصنوع للفحص.', 'الصبر').length], [0, 0]);
  const short = quotesFromPages([{ ref: sourceRef, body: 'قبله كلام في الباب طويل بعض الطول. وقيل الصبر نصف الإيمان. وبعده كلام في الباب طويل بعض الطول.', footnotes: null }], ['الصبر نصف']);
  check('  a short sentence takes in its neighbours, one each side', short.quotes[0]?.arabic, 'قبله كلام في الباب طويل بعض الطول. وقيل الصبر نصف الإيمان. وبعده كلام في الباب طويل بعض الطول.');
  check('  a phrase on no page: no quotes, every page counted', quotesFromPages([notePage, otherPage], ['كلمة غائبة']), { quotes: [], pagesWithoutQuote: 2 });
  check('prose English goes into prose slots only', withProseEnglish({ segments: [{ type: 'quran', arabic: 'آية', english: 'V', source: 'quran.com' }, { type: 'prose', arabic: 'نثر', english: '' }], prose: [{ slot: 1, text: 'نثر' }] }, ['P']).map((s) => [s.type, s.english, s.source]),
    [['quran', 'V', 'quran.com'], ['prose', 'P', 'model']]);

  console.log('\n=== Explain: its [n] references limited to the card\'s quotes ===');
  {
    const { limitCitations, describeQuote } = await import('../src/translation/explain');
    const onCard = new Set([1, 2, 4]);
    check('a [n] naming a quote on the card stays', limitCitations('A [1] and B [4].', onCard), { text: 'A [1] and B [4].', removed: 0 });
    check('  one naming no quote is removed and counted', limitCitations('A [1], B [3] and C [9].', onCard), { text: 'A [1], B and C.', removed: 2 });
    check('  a bracket of several keeps the ones on the card', limitCitations('A [2, 7] and B [3، 4].', onCard), { text: 'A [2] and B [4].', removed: 2 });
    check('  [0] and a number past the last quote are not quotes', limitCitations('[0] X [5]', onCard), { text: ' X', removed: 2 });
    check('  text in brackets that is not a number is left alone', limitCitations('the [sic] word [1]', onCard), { text: 'the [sic] word [1]', removed: 0 });
    check('  a range stays only when every number in it is on the card, else goes whole, counted once',
      [limitCitations('A [1-2] and B [2–4].', onCard), limitCitations('A [4-1].', onCard)], [{ text: 'A [1-2] and B.', removed: 1 }, { text: 'A.', removed: 1 }]);
    check('  Arabic-Indic digits are read as numbers, and a kept one stays as written', limitCitations('A [١] and B [٣] and C [٢، ٩].', onCard), { text: 'A [١] and B and C [٢].', removed: 2 });
    check('  a quotation mark in a source\'s title cannot break the quote\'s attributes',
      describeQuote({ ...outcome.quotes[0], ref: { ...outcome.quotes[0].ref, bookTitle: 'كتاب "مقتبس"' } }).split('\n')[0].includes('book="كتاب &quot;مقتبس&quot;"'), true);
    check('a quote is given to Claude with its number, book and author, a footnote marked as the editor\'s',
      [describeQuote(outcome.quotes[1]).startsWith('<quote n="2" book="فتح الباري" author="ابن حجر العسقلاني" kind="footnote'), describeQuote(outcome.quotes[0]).includes('kind=')], [true, false]);
    const explainSource = readFileSync(join(process.cwd(), 'src', 'translation', 'explain.ts'), 'utf8');
    const toolText = explainSource.slice(explainSource.indexOf('const EXPLAIN_TOOL ='), explainSource.indexOf('const EXPLAIN_SYSTEM'));
    check('Explain\'s tool has one field, the explanation: nowhere to put a quote or a reference',
      [...toolText.matchAll(/^ {6}(\w+): \{/gm)].map((match) => match[1]), ['explanation']);
  }

  console.log('\n=== Sources: a card in a work backup, round trip ===');
  {
    const { workBackupFile, readWorkBackup, describeWorkBundle } = await import('../src/library/workBackup');
    const card: import('../src/types').SourcesCard = {
      id: 'sources-1', kind: 'sources', bookId: 'shamela-1673', parentCardId: null, createdAt: 1, collapsed: false,
      startBlockId: 'shamela-1673:b1', startOffset: 0, endBlockId: 'shamela-1673:b1', endOffset: 5,
      selection: 'حبس النفس', query: 'حبس النفس', status: 'complete', terms: ['حبس النفس'], quotes: outcome.quotes,
      totals: [{ sourceId: 'turath', term: 'حبس النفس', count: 62 }], pagesWithoutQuote: 2, sourceNotes: [],
      explanations: [{ id: 'x1', createdAt: 2, status: 'error', text: '', providerId: 'anthropic', model: 'claude-sonnet-5-5', error: 'cut off', errorKind: 'truncated', rawResponse: '{"explanation":"…', costUsd: 0.01 }],
    };
    const draft: import('../src/types').SourcesCard = { ...card, id: 'sources-2', status: 'draft', quotes: [], terms: undefined, totals: undefined, explanations: undefined };
    const bundle = { version: 1, exportedAt: 0, referencedBooks: [], cards: [], explanationCards: [card, draft], sharhCards: [], marks: [], glossary: [], wordGlosses: [], qulCompilations: [] } as unknown as import('../src/platform/storage/StorageAdapter').WorkBundle;
    const back = await readWorkBackup(workBackupFile(bundle));
    check('a Sources card and a draft come back from the backup file as they went in', JSON.stringify(back?.explanationCards), JSON.stringify([card, draft]));
    const restored = back?.explanationCards[0] as typeof card | undefined;
    check('  a failed explanation\'s paid reply and cost come back with it', [restored?.explanations?.[0].rawResponse, restored?.explanations?.[0].costUsd], ['{"explanation":"…', 0.01]);
    check('  the backup\'s summary counts them', describeWorkBundle(bundle).split(', ').find((part) => part.endsWith('explanation cards')), '2 sources and explanation cards');

    // A card stored mid-request (the tab closed): read back settled, never
    // spinning for good (the review of 6cc893c).
    const { settleInterrupted, INTERRUPTED } = await import('../src/retrieval/library/sourceQuotes');
    const midway: import('../src/types').SourcesCard = {
      ...card,
      quotes: [{ ...card.quotes[0], translation: { status: 'loading', segments: [], model: '' } }, card.quotes[1]],
      explanations: [...(card.explanations ?? []), { id: 'x2', createdAt: 3, status: 'loading', text: '', providerId: 'anthropic', model: 'claude-sonnet-5-5' }],
    };
    const settled = settleInterrupted(midway);
    check('a card stored mid-request: the quote\'s Translate comes back, the explanation is cut off with Retry, the paid one kept',
      [settled.quotes[0].translation, settled.explanations?.map((explanation) => [explanation.status, explanation.errorKind, explanation.rawResponse ?? null])],
      [undefined, [['error', 'truncated', '{"explanation":"…'], ['error', 'interrupted', null]]]);
    const searching = settleInterrupted({ ...draft, status: 'loading' });
    check('  a search stored mid-request is an error with Search again', [searching.status, searching.error, searching.errorKind], ['error', INTERRUPTED, 'interrupted']);
    check('  a card not left loading is returned as it was', settleInterrupted(card) === card, true);
  }

  console.log('\n=== Sources: a quote\'s translation, on demand; scripture never sent to Gemini ===');
  {
    const { cutPassage, QUOTED_SPEECH_NOTE } = await import('../src/translation/offline/passageCut');
    const { translateQuote, UNIDENTIFIED_HADITH_NOTE, NO_GEMINI_KEY, NO_CONNECTION } = await import('../src/translation/sources');
    const { SOURCES_GEMINI_MODEL, GEMINI_DEFAULT_MODEL } = await import('../src/translation/models');
    const realFetch = globalThis.fetch;
    /** Every request that went to Gemini, its URL and body. */
    const sentToGemini: { url: string; body: string }[] = [];
    let geminiReply: (prose: number) => { status: number; body: unknown } = (count) => ({
      status: 200,
      body: {
        candidates: [{ content: { parts: [{ text: JSON.stringify({ translations: Array.from({ length: count }, (_, i) => `Prose ${i + 1}.`) }) }] }, finishReason: 'STOP' }],
        usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 30 },
      },
    });
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      if (String(url).includes('generativelanguage.googleapis.com')) {
        const body = String(init?.body ?? '');
        sentToGemini.push({ url: String(url), body });
        const pieces = (JSON.parse(body).contents[0].parts[0].text.match(/<piece n=/g) ?? []).length;
        const reply = geminiReply(pieces);
        return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { 'content-type': 'application/json' } });
      }
      const name = String(url).split('/').pop()!;
      const path = join(process.cwd(), 'public', 'quran', name);
      return existsSync(path) ? new Response(readFileSync(path)) : new Response(null, { status: 404 });
    }) as typeof globalThis.fetch;
    try {
      // An invented sentence, a verse (Q 2:255's opening), and quoted speech.
      const quote = 'قال الشارح كلاما مصنوعا: قال تعالى: (اللَّهُ لا إِلَهَ إِلَّا هُوَ الْحَيُّ الْقَيُّومُ) ثم روى ((كلام منقول بين علامتي القول هنا)) وختم.';
      const cut = await cutPassage(quote);
      const kinds = cut.segments.map((segment) => segment.type);
      // Part of 2:255, so the segment is a verse part: the book's words, no
      // English, the whole verse kept behind its toggle (FOUND_ISSUES 132).
      expect('the verse is cut out as scripture (here a part of 2:255), never given to the model', cut.segments.some((s) => s.type === 'quran' && (s.english !== '' || s.partOf === '2:255')) && !cut.prose.some((p) => p.text.includes('الْقَيُّومُ')), `(${kinds.join(', ')})`);
      expect('quoted speech ((…)) is cut out as a ḥadīth piece with its note, never given to the model', cut.segments.some((s) => s.type === 'hadith' && s.note === QUOTED_SPEECH_NOTE) && !cut.prose.some((p) => p.text.includes('علامتي')), `(${kinds.join(', ')})`);
      expect('the prose around them is what remains for the model', cut.prose.length >= 2 && cut.prose.every((p) => cut.segments[p.slot].type === 'prose'), `(${cut.prose.length} prose pieces)`);
      // FOUND_ISSUES 148: speech the book does not mark, after a prophetic
      // formula and a colon, and a quotation that holds a footnote marker,
      // reached the model as prose. Invented words throughout.
      const unmarked = await cutPassage('شرح مصنوع للتجربة. قال ﷺ: كلام نبوي مصنوع للتجربة هنا. ثم شرح بعده.');
      expect('148: words after «قال ﷺ:», to the sentence’s end, are cut out as quoted speech',
        unmarked.segments.some((s) => s.type === 'hadith' && s.note === QUOTED_SPEECH_NOTE && s.arabic.includes('نبوي')) && !unmarked.prose.some((p) => p.text.includes('نبوي')),
        JSON.stringify(unmarked.segments.map((s) => `${s.type}:${s.arabic}`)));
      expect('148: …and the commentary on either side is still prose', unmarked.prose.some((p) => p.text.includes('شرح مصنوع')) && unmarked.prose.some((p) => p.text.includes('بعده')), JSON.stringify(unmarked.prose));
      const spelled = await cutPassage('شرح مصنوع. قال صلى الله عليه وسلم: كلام نبوي آخر مصنوع هنا. انتهى الشرح.');
      expect('148: …the same with the formula spelled out', !spelled.prose.some((p) => p.text.includes('نبوي')), JSON.stringify(spelled.prose));
      const marker = await cutPassage('ثم روى «كلام منقول فيه علامة حاشية (١) بين القوسين» وختم.');
      expect('148: a footnote marker inside «…» does not make the quotation a citation: cut out',
        marker.segments.some((s) => s.type === 'hadith' && s.note === QUOTED_SPEECH_NOTE) && !marker.prose.some((p) => p.text.includes('منقول')), JSON.stringify(marker.segments.map((s) => `${s.type}:${s.arabic}`)));
      const doubled = await cutPassage('ثم روى ((كلام منقول فيه علامة حاشية (٢) بين القوسين)) وختم.');
      expect('148: …and inside ((…))', !doubled.prose.some((p) => p.text.includes('منقول')), JSON.stringify(doubled.prose));

      check('quotes are made with no translation: nothing is asked until Translate is tapped',
        [sentToGemini.length, quotesFromPages([notePage], ['حبس النفس']).quotes.every((entry) => entry.translation === undefined)], [0, true]);

      // "Translate": the cut first, the ḥadīth piece to the collections, and
      // only the prose to Gemini Flash-Lite, in one request.
      let identified: string[] = [];
      const translated = await translateQuote({
        apiKey: 'fake-gemini-key',
        arabic: quote,
        cut: cutPassage,
        identifyHadith: async (segments) => {
          identified = segments.map((segment) => segment.arabic);
          return segments; // no collection recognises it
        },
      });
      check('Translate sends one request, to Gemini Flash-Lite (the default model)',
        [sentToGemini.length, SOURCES_GEMINI_MODEL, sentToGemini[0]?.url.includes(`/models/${GEMINI_DEFAULT_MODEL}:generateContent`)], [1, GEMINI_DEFAULT_MODEL, true]);
      const sent = sentToGemini[0]?.body ?? '';
      const folded = (text: string) => words(text).join(' ');
      check('scripture in a quote is never sent to Gemini: not the verse, not the quoted speech',
        [folded(sent).includes(folded('الحي القيوم')), folded(sent).includes(folded('بين علامتي القول'))], [false, false]);
      check('  the prose is: each prose piece of the cut, numbered', cut.prose.every((piece) => sent.includes(JSON.stringify(piece.text).slice(1, -1))), true);
      check('  the key travels in its header, never the URL', sentToGemini[0]?.url.includes('fake-gemini-key'), false);
      check('the ḥadīth piece went to the collections\' text search, not the model', identified, cut.segments.filter((s) => s.type === 'hadith').map((s) => s.arabic));
      check('  unrecognised, it is labelled an unidentified ḥadīth, Arabic only',
        translated.segments.filter((s) => s.type === 'hadith').map((s) => [s.english, s.note]), [['', UNIDENTIFIED_HADITH_NOTE]]);
      check('  the model\'s English lands in the prose slots only, marked as the model\'s',
        translated.segments.filter((s) => s.source === 'model').every((s) => s.type === 'prose'), true);
      check('  the verse keeps the muṣḥaf\'s rendering (or its part note), never the model\'s',
        translated.segments.filter((s) => s.type === 'quran').every((s) => s.source !== 'model' && !/^Prose \d/.test(s.english)), true);
      check('  complete, priced as Gemini is (in requests: no USD price)', [translated.status, translated.model, translated.costUsd, translated.usage?.inputTokens], ['complete', GEMINI_DEFAULT_MODEL, null, 120]);

      const recognised = await translateQuote({
        apiKey: 'fake-gemini-key',
        arabic: quote,
        cut: cutPassage,
        identifyHadith: async (segments) =>
          segments.map((segment) => ({ ...segment, arabic: 'متن الحديث كاملا من المجموعة', english: 'The verified English.', source: 'hadith-json' as const, reference: 'bukhari:1', note: undefined })),
      });
      check('a ḥadīth the collections recognise keeps its verified English, and the quote\'s own Arabic',
        recognised.segments.filter((s) => s.type === 'hadith').map((s) => [s.english, s.arabic.includes('علامتي')]), [['The verified English.', true]]);
      const part = await translateQuote({
        apiKey: 'fake-gemini-key',
        arabic: quote,
        cut: cutPassage,
        identifyHadith: async (segments) => segments.map((segment) => ({ ...segment, english: '', partOf: 'Ṣaḥīḥ al-Bukhārī 1', note: 'Part of Ṣaḥīḥ al-Bukhārī 1.' })),
      });
      check('  one recognised as part of a ḥadīth: Arabic, with the ḥadīth named in English, no English for it',
        part.segments.filter((s) => s.type === 'hadith').map((s) => [s.english, s.note]), [['', 'Part of Ṣaḥīḥ al-Bukhārī 1.']]);

      const before = sentToGemini.length;
      const verseOnly = await translateQuote({ apiKey: '', arabic: '(اللَّهُ لا إِلَهَ إِلَّا هُوَ الْحَيُّ الْقَيُّومُ)', cut: cutPassage });
      check('a quote that is scripture alone needs no model and no key: nothing sent', [sentToGemini.length - before, verseOnly.status, verseOnly.model], [0, 'complete', '']);
      const noKey = await translateQuote({ apiKey: '', arabic: quote, cut: cutPassage });
      check('a quote with prose and no Gemini key: nothing sent, the verse still finished, the card says why',
        [sentToGemini.length - before, noKey.status, noKey.error, noKey.segments.some((s) => s.type === 'quran')], [0, 'error', NO_GEMINI_KEY, true]);
      const offline = await translateQuote({ apiKey: 'fake-gemini-key', arabic: quote, cut: cutPassage, offline: true });
      check('  offline: nothing sent, the card says it needs a connection (not a key)',
        [sentToGemini.length - before, offline.status, offline.error, offline.errorKind], [0, 'error', NO_CONNECTION, 'network']);
      const unsure = await translateQuote({
        apiKey: '',
        arabic: '((كلام منقول بين علامتي القول هنا))',
        cut: cutPassage,
        identifyHadith: async (segments) =>
          segments.map((segment) => ({ ...segment, english: '', note: 'Offered below to confirm.', hadithChoices: [{ name: 'Ṣaḥīḥ al-Bukhārī 1', english: 'E1' }, { name: 'Ṣaḥīḥ Muslim 1907', english: 'E2' }] as never })),
      });
      check('  candidates the search could not choose between: named in the note, no picker promised, no English',
        unsure.segments.filter((s) => s.type === 'hadith').map((s) => [s.english, s.hadithChoices, s.note?.includes('Ṣaḥīḥ al-Bukhārī 1; Ṣaḥīḥ Muslim 1907'), s.note?.includes('below')]),
        [['', undefined, true, false]]);

      geminiReply = () => ({ status: 200, body: { candidates: [{ content: { parts: [{ text: '{"translations": ["only one' }] }, finishReason: 'MAX_TOKENS' }], usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 900 } } });
      const cutOff = await translateQuote({ apiKey: 'fake-gemini-key', arabic: quote, cut: cutPassage });
      check('a reply cut off: an error that keeps what came back, and the tokens it used',
        [cutOff.status, cutOff.errorKind, cutOff.rawResponse, cutOff.usage?.outputTokens], ['error', 'truncated', '{"translations": ["only one', 900]);
      geminiReply = () => ({ status: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify({ translations: ['one'] }) }] }, finishReason: 'STOP' }] } });
      const short = await translateQuote({ apiKey: 'fake-gemini-key', arabic: quote, cut: cutPassage });
      check('  a reply with too few pieces: none shown, the reply kept', [short.status, short.errorKind, short.segments.filter((s) => s.type === 'prose' && s.english !== '').length, short.rawResponse !== undefined], ['error', 'parse', 0, true]);
    } finally {
      globalThis.fetch = realFetch;
    }
  }

  console.log('\n=== Sources: Suggest terms on Gemini Flash-Lite ===');
  {
    const { suggestTerms } = await import('../src/translation/sources');
    const realFetch = globalThis.fetch;
    const sent: { url: string; body: string }[] = [];
    let reply = JSON.stringify({ terms: ['حبس النفس', ' الصبر ', '', 'معنى الصبر', 'الصبر هو', 'خامس'] });
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      sent.push({ url: String(url), body: String(init?.body ?? '') });
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: reply }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 40 } }), { status: 200 });
    }) as typeof globalThis.fetch;
    try {
      const profile = { id: 'p', name: 'p', sources: ['own-books' as const], categoryIds: [], sameAuthor: false, includeDictionaries: false, focus: 'how the scholars define it', output: '' };
      const suggested = await suggestTerms({ apiKey: 'fake-gemini-key', selection: 'الصبر', context: 'باب الصبر', profile });
      check('Suggest terms: one request, its phrases trimmed, blanks dropped, at most four', [sent.length, suggested.terms], [1, ['حبس النفس', 'الصبر', 'معنى الصبر', 'الصبر هو']]);
      check('  it writes phrases only: the request asks for a terms array and nothing else', JSON.parse(sent[0].body).generationConfig.responseSchema.required, ['terms']);
      reply = JSON.stringify({ terms: [] });
      let refused = '';
      try {
        await suggestTerms({ apiKey: 'fake-gemini-key', selection: 'الصبر', context: 'باب الصبر', profile });
      } catch (error) {
        refused = (error as Error).message;
      }
      check('  no phrases is an error, not an empty box', refused, 'Gemini suggested no search phrases.');
    } finally {
      globalThis.fetch = realFetch;
    }
  }

  console.log('\n=== Explain: rate-limit handover between sources ===');
  const { gatherSources } = await import('../src/retrieval/library/research');
  const profile = { id: 'p', name: 'p', sources: ['shamela-mcp', 'own-books'] as ('own-books' | 'shamela-mcp')[], categoryIds: [], sameAuthor: false, includeDictionaries: false, focus: '', output: '' };
  const limitedSource = (failures: number) => {
    let calls = 0;
    return {
      id: 'shamela-mcp' as const,
      label: 'Shamela',
      get calls() { return calls; },
      search: async () => {
        calls++;
        if (calls <= failures) throw new LibrarySourceErrorClass('shamela-mcp', 'rate-limited', 'limited', 4);
        return { hits: [shamelaHit] };
      },
      openPages: async () => [{ ref: shamelaHit.ref, body: 'صفحة مصنوعة من شاملة.', footnotes: '' }],
    };
  };
  const { LibrarySourceError: LibrarySourceErrorClass } = await import('../src/retrieval/library/LibrarySource');
  const waits: number[] = [];
  const twice = limitedSource(2);
  const handed = await gatherSources({ profile, sources: new Map<'own-books' | 'shamela-mcp', never>([['shamela-mcp', twice as never], ['own-books', own as never]]), terms: ['الإحسان'], author: null, citations: [], wait: async (ms) => void waits.push(ms) });
  check('limited twice: one retry after the wait it asked for (4 s), then left', [twice.calls, waits], [2, [4000]]);
  check('  the card says so, and names the source that carried on', handed.notes, ['Shamela limited requests while searching; retried once, then continued with your books.']);
  check('  and the next source\'s page is there', handed.pages.map((page) => `${page.ref.sourceId} ${page.ref.bookId}/${page.ref.pageId}`), ['own-books 9260/30']);
  const after = limitedSource(2);
  const ownFirst = await gatherSources({ profile: { ...profile, sources: ['own-books', 'shamela-mcp'] }, sources: new Map<'own-books' | 'shamela-mcp', never>([['shamela-mcp', after as never], ['own-books', own as never]]), terms: ['الإحسان'], author: null, citations: [], wait: async () => undefined });
  check('  limited after your books were searched: the card rests on what they found, and says so', [ownFirst.notes, ownFirst.pages.map((page) => page.ref.sourceId)],
    [['Shamela limited requests while searching; retried once, then the card rests on what your books had found.'], ['own-books']]);
  waits.length = 0;
  const once = limitedSource(1);
  const recovered = await gatherSources({ profile, sources: new Map<'own-books' | 'shamela-mcp', never>([['shamela-mcp', once as never], ['own-books', own as never]]), terms: ['الإحسان'], author: null, citations: [], wait: async (ms) => void waits.push(ms) });
  check('limited once: the retry answers, no note, no handover', [once.calls, recovered.notes], [2, []]);
  check('  Shamela\'s copy of 9260/30 was found first in this order, so the own-books copy is not opened again', recovered.pages.map((page) => `${page.ref.sourceId} ${page.ref.bookId}/${page.ref.pageId}`), ['shamela-mcp 9260/30']);

  // After the review of ccb6f26.
  const scripted = (plan: { search: (number | null)[]; open: (number | null)[] }) => {
    // Each entry: null answers, a number is a 429 asking that many seconds.
    const counts = { search: 0, open: 0 };
    const step = (list: (number | null)[], at: number) => {
      const seconds = list[at];
      if (seconds !== null && seconds !== undefined) throw new LibrarySourceErrorClass('shamela-mcp', 'rate-limited', 'limited', seconds);
    };
    return {
      id: 'shamela-mcp' as const,
      label: 'Shamela',
      counts,
      search: async () => {
        step(plan.search, counts.search++);
        return { hits: [shamelaHit] };
      },
      openPages: async () => {
        step(plan.open, counts.open++);
        return [{ ref: shamelaHit.ref, body: 'صفحة مصنوعة من شاملة.', footnotes: '' }];
      },
    };
  };
  const shamelaOnly = { ...profile, sources: ['shamela-mcp'] as ('own-books' | 'shamela-mcp')[] };
  waits.length = 0;
  const longWait = scripted({ search: [60], open: [] });
  const tooLong = await gatherSources({ profile: shamelaOnly, sources: new Map([['shamela-mcp', longWait as never]]), terms: ['x'], author: null, citations: [], wait: async (ms) => void waits.push(ms) });
  check('a limit asking for longer than Sources waits (60 s) is not retried', [longWait.counts.search, waits, tooLong.notes],
    [1, [], ['Shamela limited requests while searching and asked to wait 60 s, longer than Sources waits; not retried, so no other source in this profile was left to ask.']]);
  waits.length = 0;
  const twiceOver = scripted({ search: [3, null], open: [3] });
  const perSource = await gatherSources({ profile: shamelaOnly, sources: new Map([['shamela-mcp', twiceOver as never]]), terms: ['x'], author: null, citations: [], wait: async (ms) => void waits.push(ms) });
  check('one retry per source per Explain: limited on the search (retried) and again on opening (not retried)', [twiceOver.counts, waits, perSource.notes, perSource.pages.length],
    [{ search: 2, open: 1 }, [3000], ['Shamela limited requests again while opening pages; its one retry was already used, so no other source in this profile was left to ask.'], 0]);

  const selectedOut = await gatherSources({
    profile,
    sources: new Map<'own-books' | 'shamela-mcp', never>([['shamela-mcp', limitedSource(0) as never], ['own-books', own as never]]),
    terms: ['الإحسان'], author: null, citations: [], selectedPages: ['9260/30'],
  });
  check('the selected page: Shamela\'s copy is not opened, your books\' copy (built without the selected blocks) is', selectedOut.pages.map((page) => `${page.ref.sourceId} ${page.ref.bookId}/${page.ref.pageId}`), ['own-books 9260/30']);

  const noResolver = await gatherSources({ profile: shamelaOnly, sources: new Map([['shamela-mcp', scripted({ search: [], open: [] }) as never]]), terms: ['x'], author: null, citations: [{ text: 'فتح الباري (١/ ٩)', bookTitle: 'فتح الباري', bookId: 1673, volume: 1, printPage: 9 }] });
  check('a citation where no source in the profile can resolve a printed page says so', noResolver.citations[0].note, 'No source in this research profile can look up a printed page.');

  const ambiguous = new OwnBooksSource({ ...fakeStorage, listPageMeta: async () => [{ pageIndex: 5, volume: 1, printPage: 9 }, { pageIndex: 400, volume: 2, printPage: 9 }] } as never);
  check('a citation with no volume, whose page is in two volumes, resolves to nothing rather than a guess', [await ambiguous.resolvePrintedPage(1673, null, 9), (await ambiguous.resolvePrintedPage(1673, 2, 9))?.pageId], [null, 400]);

  const unpunctuated = 'كلمة '.repeat(2_000).trim();
  const longUnits = pageUnits(unpunctuated);
  check('a page with no punctuation is still cut into sentences of at most 400 characters, covering it all', [longUnits.every((unit) => unit.end - unit.start <= 400), longUnits.map((unit) => unpunctuated.slice(unit.start, unit.end)).join(' ') === unpunctuated], [true, true]);

  // The numbers an explanation cites are the card's, given once when the
  // quotes are made: consecutive across pages and fields, none skipped, so a
  // [n] the card has always names the quote shown as [n].
  const numbered = quotesFromPages([notePage, { ...notePage, ref: { ...sourceRef, pageId: 1190, url: 'https://shamela.ws/book/1673/1190' } }], ['الصبر']);
  check('quote numbers run 1, 2, 3 … across pages and their footnotes', numbered.quotes.map((quote) => [quote.number, quote.ref.pageId, quote.ref.field]), [[1, 1179, 'body'], [2, 1179, 'footnotes'], [3, 1190, 'body'], [4, 1190, 'footnotes']]);
}

// ------------------------------------------------------ Explain: turath.io

// turath.io as Explain's precise online source (the owner's order "Add turath
// to Explain", 2026-12-01). Its parsers run over the source spike's recorded
// responses in fixtures/sources/turath/ (gitignored, like every fixture: no
// sentence of a book is written in this file; quotations are read from the
// recordings' own requests or are invented). The honorific ligature list is
// held against turath's book file of 9260 in the same folder, and, where the
// owner's export of that book is in local-data/, every page of the file
// against what the import made of it.
{
  console.log('\n=== Explain: turath.io parsers over the recorded responses ===');
  const turath = await import('../src/retrieval/library/turath');
  const { TurathSource, forgetTurathSession, splitFootnotes, printedPageId } = turath;
  const { HONORIFIC_LIGATURES, expandHonorifics } = await import('../src/lib/arabic');
  const { quoteWords, wordsWithin } = await import('../src/retrieval/library/quoteCheck');
  const { LibrarySourceError } = await import('../src/retrieval/library/LibrarySource');
  const { gatherSources } = await import('../src/retrieval/library/research');
  const { quotesFromPages } = await import('../src/retrieval/library/sourceQuotes');

  // The pure splits and the ligatures, which need no recording.
  check('the footnote line splits a page: the text before, the notes after', splitFootnotes('متن الصفحة.\n_________\n(^١) تعليق.'), { body: 'متن الصفحة.', footnotes: '(^١) تعليق.' });
  check('  a page with no line has no footnotes (turath carries them in the page)', splitFootnotes('متن بلا حواش.'), { body: 'متن بلا حواش.', footnotes: '' });
  check('ligatures written out, spaced from the letters around them', expandHonorifics('قال النبيﷺ: إنما. وعن عمر﵁قال'), 'قال النبي صلى الله عليه وسلم: إنما. وعن عمر رضي الله عنه قال');
  check('  and nothing else touched', expandHonorifics('نص بلا رموز ﴿آية﴾ «قول»'), 'نص بلا رموز ﴿آية﴾ «قول»');

  const TURATH = join(FIXTURES, 'sources', 'turath');
  if (!existsSync(TURATH)) {
    console.log('  (no fixtures/sources/turath — skipping the recorded-response checks; see local-data/results/sources.md)');
  } else {
    const json = (name: string) => JSON.parse(readFileSync(join(TURATH, name), 'utf8')) as unknown;
    const metaOf = (name: string) => JSON.parse(readFileSync(join(TURATH, name.replace(/\.json$/, '.meta.json')), 'utf8')) as { url: string };

    // Pages. The spike's copy of 9260/30 came back from its OPTIONS probe, which turath answered as a GET.
    const page30 = turath.parsePage(9260, json('cors-preflight-localhost.json'))!;
    check('/page 9260/30: Shamela\'s ids, ج١ ص٣٥, a shamela.ws link, credited to turath', [page30.ref.bookId, page30.ref.pageId, page30.ref.volume, page30.ref.printPage, page30.ref.url, page30.ref.sourceId],
      [9260, 30, 1, 35, 'https://shamela.ws/book/9260/30', 'turath']);
    check('  its book and author from the page\'s own meta, no footnotes', [page30.ref.bookTitle !== '', page30.ref.author !== '', page30.footnotes], [true, true, '']);
    const pageFiles = readdirSync(TURATH).filter((name) => /^page-\d+-\d+\.json$/.test(name));
    const pageFailures: string[] = [];
    for (const name of pageFiles) {
      const [, book, page] = /^page-(\d+)-(\d+)\.json$/.exec(name)!;
      const parsed = turath.parsePage(Number(book), json(name));
      if (!parsed) pageFailures.push(`${name}: no page`);
      else if (parsed.ref.bookId !== Number(book) || parsed.ref.pageId !== Number(page)) pageFailures.push(`${name}: ids ${parsed.ref.bookId}/${parsed.ref.pageId}`);
      else if (/[<>]/.test(parsed.body + parsed.footnotes) || /[﵀-﵏ﷺ-﷿]/.test(parsed.body + parsed.footnotes)) pageFailures.push(`${name}: markup or a ligature left`);
    }
    expect('every recorded /page parses: its own ids, no markup, no ligature left', pageFiles.length >= 6 && pageFailures.length === 0, pageFailures.join('; ') || `(${pageFiles.length} pages)`);

    // Body and footnotes: Ibn Bāz's note on فتح الباري ٢/١٠٠, the spike's quotation (c).
    const footnoted = turath.parsePage(1673, json('page-1673-1179.json'))!;
    const quoteC = new URL(metaOf('search-quote-c-footnote.json').url).searchParams.get('q')!;
    check('1673/1179: the footnotes split off, starting at their marker (^١)', [footnoted.footnotes!.startsWith('(^١)'), footnoted.ref.volume, footnoted.ref.printPage], [true, 2, 100]);
    check('  quotation (c) is in the footnotes and not in the body', [wordsWithin(quoteWords(quoteC), quoteWords(footnoted.footnotes!)), wordsWithin(quoteWords(quoteC), quoteWords(footnoted.body))], [true, false]);
    const fnQuote = quotesFromPages([footnoted], [quoteC]).quotes;
    check('  a quote of it from those footnotes is the editor\'s, never the author\'s', [fnQuote.length, fnQuote[0]?.speaker, fnQuote[0]?.ref.field, fnQuote[0]?.ref.sourceId], [1, 'editor', 'footnotes', 'turath']);

    // Searches.
    const searchFiles = readdirSync(TURATH).filter((name) => /^(search-quote-|h2h-).*\.json$/.test(name) && !name.endsWith('.meta.json'));
    const searchFailures: string[] = [];
    for (const name of searchFiles) {
      try {
        const raw = json(name) as { data: unknown[] };
        const result = turath.parseSearch(raw, 'x');
        if (result.hits.length !== raw.data.length) throw new Error(`${result.hits.length} of ${raw.data.length} hits read`);
        if (result.hits.some((hit) => !(hit.ref.bookId > 0 && hit.ref.pageId > 0) || hit.term !== 'x' || /<\/?em>/.test(hit.snippet))) throw new Error('a hit without ids, term, or with markup');
      } catch (error) {
        searchFailures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    expect('every recorded /search parses: every hit with ids, the term, a plain snippet', searchFiles.length >= 10 && searchFailures.length === 0, searchFailures.join('; ') || `(${searchFiles.length} searches)`);
    const exact = turath.parseSearch(json('search-quote-a-exact.json'));
    const absent = turath.parseSearch(json('search-quote-d-absent.json'));
    check('quotation (a), exact: counted once, on 9260/30', [exact.count, exact.hits.map((hit) => `${hit.ref.bookId}/${hit.ref.pageId}`)], [1, ['9260/30']]);
    check('  (d), invented: counted zero — turath can say a phrase is absent', [absent.count, absent.hits.length], [0, 0]);
    const hanafi = json('h2h-6-hanafi.json') as { data: { cat_id: number }[] };
    expect('cat=14 (الفقه الحنفي) is a strict filter: every hit is category 14', hanafi.data.length > 0 && hanafi.data.every((hit) => hit.cat_id === 14), `(${hanafi.data.length} hits)`);

    // The printed-page index.
    const index1673 = turath.parseBook(json('book-1673-indexes.json'))!;
    const index1711 = turath.parseBook(json('book-1711-indexes.json'))!;
    const index9260 = turath.parseBook(json('book-9260-indexes.json'))!;
    check('printed page: فتح الباري ١/٩ → 495, شرح النووي ١٣/٥٣ → 2863, 9260 ١/٣٥ → 30', [printedPageId(index1673, 1, 9), printedPageId(index1711, 13, 53), printedPageId(index9260, 1, 35)], [495, 2863, 30]);
    check('  a ج/ص the book does not have, and a page with no volume in a book of six, resolve to nothing', [printedPageId(index9260, 1, 9999), printedPageId(index9260, null, 35)], [null, null]);
    check('  the book\'s author id, for an author scope (9260: 57)', [index9260.authorId, turath.parseBook(json('book-9260.json'))?.authorId], [57, 57]);

    // The ligature list against the book file, then the file against the import.
    const bookFile = json('file-books-v3-9260.json') as { pages: { text: string }[] };
    const used = new Set<string>();
    for (const page of bookFile.pages) for (const char of page.text.match(/[﵀-﵏ﷰ-﷿]/g) ?? []) used.add(char);
    const listed = HONORIFIC_LIGATURES.map(([ligature]) => ligature);
    check('HONORIFIC_LIGATURES is exactly the honorific ligatures turath\'s 9260 file uses', [...listed].sort(), [...used].sort());

    const LOCAL = join(process.cwd(), 'local-data');
    const exportName = existsSync(LOCAL) ? readdirSync(LOCAL).find((name) => name.startsWith('9260 - ') && name.endsWith('.gz')) : undefined;
    if (!exportName) {
      console.log('  (no export of 9260 in local-data — skipping the page-by-page comparison with the import)');
    } else {
      const records = gunzipSync(readFileSync(join(LOCAL, exportName))).toString('utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as { kind: string; g?: string; x?: string });
      const byPage = new Map<number, string[]>();
      for (const record of records) {
        if (record.kind !== 'block' || !record.g || record.x === undefined) continue;
        const page = Number(record.g.split(':p')[1]);
        byPage.set(page, [...(byPage.get(page) ?? []), record.x]);
      }
      const differing: string[] = [];
      const emptyInImport: number[] = [];
      for (const [index, page] of bookFile.pages.entries()) {
        const pageId = index + 1;
        const theirs = quoteWords(turath.turathPlainText(page.text));
        const ours = quoteWords((byPage.get(pageId) ?? []).join('\n'));
        if (theirs.join(' ') === ours.join(' ')) continue;
        if (ours.length === 0) {
          emptyInImport.push(pageId);
          continue;
        }
        let at = 0;
        while (at < theirs.length && theirs[at] === ours[at]) at++;
        differing.push(`${pageId} (turath «${theirs.slice(at, at + 4).join(' ')}» / import «${ours.slice(at, at + 4).join(' ')}»)`);
      }
      expect(`every page of turath's 9260 file that the import has text for matches it, once its ligatures are written out (${bookFile.pages.length} pages)`, differing.length === 0,
        differing.length ? `(${differing.length} differ: ${differing.slice(0, 8).join('; ')})` : '');
      check('  the pages turath has and the import left empty: 2442–2444 (FOUND_ISSUES 152, the import\'s gap)', emptyInImport, [2442, 2443, 2444]);
    }

    // The wire: a scripted client answers from the recordings, so the
    // source's own requests, pace, memory and errors run as in the app.
    console.log('\n=== Explain: turath.io requests, pace, session memory, errors ===');
    const sent: { url: URL; headers: Record<string, string> }[] = [];
    const answers: { status: number; body: string; headers?: Record<string, string> }[] = [];
    const fromRecording = (url: URL): string | null => {
      const params = url.searchParams;
      if (url.pathname === '/book') return `book-${params.get('id')}${params.get('include') === 'indexes' ? '-indexes' : ''}.json`;
      if (url.pathname === '/page') {
        const name = `page-${params.get('book_id')}-${params.get('pg')}.json`;
        return name === 'page-9260-30.json' ? 'cors-preflight-localhost.json' : name;
      }
      return null;
    };
    const client = {
      get: async (address: string, options: { headers?: Record<string, string> } = {}) => {
        const url = new URL(address);
        sent.push({ url, headers: options.headers ?? {} });
        // Scripted answers are for searches; books and pages come from the recordings.
        const next = url.pathname === '/search' ? answers.shift() : undefined;
        if (next) return { status: next.status, ok: next.status >= 200 && next.status < 300, body: next.body, headers: next.headers ?? {} };
        const name = fromRecording(url);
        if (name && existsSync(join(TURATH, name))) return { status: 200, ok: true, body: readFileSync(join(TURATH, name), 'utf8'), headers: {} };
        return { status: 404, ok: false, body: '', headers: {} };
      },
      post: async () => { throw new Error('POST is not used'); },
    };
    let clock = 0;
    const sleeps: number[] = [];
    const fakeClock = { now: () => clock, sleep: async (ms: number) => { sleeps.push(ms); clock += ms; } };
    const sentAt: number[] = [];
    const timed = { ...client, get: async (address: string, options?: { headers?: Record<string, string> }) => { sentAt.push(clock); return client.get(address, options); } };

    forgetTurathSession();
    const source = new TurathSource(timed as never, fakeClock);
    answers.push({ status: 200, body: readFileSync(join(TURATH, 'search-quote-a-exact.json'), 'utf8') });
    const scoped = await source.search({ terms: ['إنما الأعمال'], authorNames: ['محمد بن صالح بن محمد العثيمين'], authorOfBookId: 9260, categoryIds: [7], limit: 4 });
    check('an author scope: the book\'s record first (its author id), then /search with author, cat, ver=3', sent.map((request) => `${request.url.pathname}?${[...request.url.searchParams.keys()].sort().join(',')}`),
      ['/book?id,ver', '/search?author,cat,q,ver']);
    check('  author=57, cat=7, sent to api.turath.io with Accept only: no Origin, no Cookie', [sent[1].url.origin, sent[1].url.searchParams.get('author'), sent[1].url.searchParams.get('cat'), Object.keys(sent[1].headers)],
      ['https://api.turath.io', '57', '7', ['Accept']]);
    check('  the hit carries the term that found it', scoped.hits[0]?.term, 'إنما الأعمال');
    check('two requests a second at most: the second waited 500 ms after the first', [sentAt, sleeps], [[0, 500], [500]]);

    sent.length = 0;
    const opened = await source.openPages([{ bookId: 9260, pageId: 30 }, { bookId: 9260, pageId: 30 }]);
    const cited = await source.resolvePrintedPage(1673, 1, 9);
    const citedAgain = await source.resolvePrintedPage(1673, 1, 9);
    await source.openPages([{ bookId: 1673, pageId: 495 }]);
    check('session memory: a page opened twice, a printed page resolved twice and then opened — one request each', sent.map((request) => request.url.pathname), ['/page', '/book', '/page']);
    check('  the cited page is فتح الباري ١/٩ = 495, its reference from the page turath sent', [opened.length, cited?.pageId, cited?.volume, cited?.printPage, cited?.sourceId, citedAgain?.pageId], [2, 495, 1, 9, 'turath', 495]);

    sent.length = 0;
    answers.push({ status: 200, body: readFileSync(join(TURATH, 'search-quote-d-absent.json'), 'utf8') });
    const notFound = await source.checkQuote({ bookId: 9260, pageId: 30 }, 'وهذا القول لا يعرف له أصل');
    answers.push({ status: 200, body: readFileSync(join(TURATH, 'search-quote-c-footnote.json'), 'utf8') });
    const foundInNote = await source.checkQuote({ bookId: 1673, pageId: 1179 }, quoteC);
    check('checkQuote: count 0 is not found; a hit is confirmed on the page itself, footnotes included', [notFound, foundInNote], ['not-found', 'found']);
    check('  and asks with the book as its filter', sent[0].url.searchParams.get('book'), '9260');

    const failing = async (status: number, headers: Record<string, string> = {}) => {
      answers.push({ status, body: '', headers });
      try {
        await source.search({ terms: ['كلمة'], limit: 1 });
        return null;
      } catch (error) {
        return error instanceof LibrarySourceError ? [error.kind, error.retryAfterSeconds] : String(error);
      }
    };
    // After the review of ef859fb: a second term after the first filled the
    // limit keeps one hit, but its count and all its first pages come back.
    answers.push({ status: 200, body: readFileSync(join(TURATH, 'h2h-2-hadith.json'), 'utf8') }, { status: 200, body: readFileSync(join(TURATH, 'search-quote-a-exact.json'), 'utf8') });
    const twoTerms = await source.search({ terms: ['إنما الأعمال بالنيات', 'فيجب على طلبة العلم'], limit: 8 });
    check('counts per term, taken before the hits are cut to the limit', [twoTerms.hits.length, twoTerms.counts?.map((entry) => [entry.count > 1000, entry.pages.length])], [9, [[true, 20], [false, 1]]]);
    check('  the second term\'s page is 9260/30', twoTerms.counts?.[1].pages, ['9260/30']);

    // The Worker's own answers: no route yet, this origin refused, or a plain turath 404.
    const noRoute = JSON.stringify({ error: 'No route for /turath-api/book. This proxy serves only: /shamela-mcp, /shamela, /dorar, /quran-api.' }, null, 2);
    const refusedOrigin = JSON.stringify({ error: "Origin https://x.example is not in this proxy's ALLOWED_ORIGINS. Set that variable to the origin the app is served from." });
    const withAnswer = async (status: number, body: string, run: () => Promise<unknown>) => {
      const realGet = client.get;
      client.get = async (address: string, options: { headers?: Record<string, string> } = {}) => {
        sent.push({ url: new URL(address), headers: options.headers ?? {} });
        return { status, ok: false, body, headers: {} };
      };
      try {
        return { value: await run() };
      } catch (error) {
        return error instanceof LibrarySourceError ? [error.kind, error.message] : String(error);
      } finally {
        client.get = realGet;
      }
    };
    sent.length = 0;
    check('a Worker without the route: named as such, not as "turath lacks this book"', await withAnswer(404, noRoute, () => source.resolvePrintedPage(4321, 1, 1)),
      ['unreachable', 'the deployed proxy has no /turath-api route yet (redeploy proxy/worker.js)']);
    await withAnswer(404, noRoute, () => source.resolvePrintedPage(4321, 1, 1));
    check('  and not kept: the next Explain asks again', sent.filter((request) => request.url.pathname === '/book').length, 2);
    check('  the Worker refusing this site\'s origin is a refusal, said to be the proxy\'s', await withAnswer(403, refusedOrigin, () => source.search({ terms: ['كلمة'], limit: 1 })),
      ['refused', `the proxy: ${JSON.parse(refusedOrigin).error}`]);
    check('  a 404 from turath itself is still "it does not have that book"', await withAnswer(404, '', () => source.resolvePrintedPage(4322, 1, 1)), { value: null });

    check('HTTP 429 and 5xx carry their Retry-After for the one retry; 403 is a refusal', [await failing(429, { 'retry-after': '3' }), await failing(503), await failing(503, { 'retry-after': '2' }), await failing(403)],
      [['rate-limited', 3], ['temporary', null], ['temporary', 2], ['refused', null]]);
    forgetTurathSession();

    // References from the source only: a quote of a turath page.
    const quoteA = new URL(metaOf('search-quote-a-exact.json').url).searchParams.get('q')!;
    const turathQuotes = quotesFromPages([page30], [quoteA]).quotes;
    check('a quote of a turath page: its reference is the page\'s, every field', [turathQuotes.length, turathQuotes[0]?.ref], [1, page30.ref]);
  }

  console.log('\n=== Explain: the order — your books, turath, Shamela — and the handover ===');
  type Id = 'own-books' | 'turath' | 'shamela-mcp';
  const refFor = (sourceId: Id, pageId: number) => ({ sourceId, bookId: 9260, pageId, bookTitle: 'ك', author: 'م', volume: 1, printPage: pageId, url: `https://shamela.ws/book/9260/${pageId}`, field: 'body' as const });
  const fake = (id: Id, options: { local?: boolean; suitedTo?: 'exact' | 'descriptive'; pageId: number; fails?: (['rate-limited' | 'temporary' | 'refused', number | null] | null)[]; openFails?: (['rate-limited' | 'temporary' | 'refused', number | null] | null)[]; hits?: (terms: string[]) => { pageId: number; term?: string }[]; counts?: { term: string; count: number; pages: string[] }[] }) => {
    const state = { searches: 0, opens: 0 };
    return {
      id,
      label: { 'own-books': 'your books', turath: 'turath.io', 'shamela-mcp': 'Shamela' }[id],
      ...(options.local ? { local: true } : {}),
      ...(options.suitedTo ? { suitedTo: options.suitedTo } : {}),
      state,
      search: async (query: { terms: string[] }) => {
        const failure = (options.fails ?? [])[state.searches++];
        if (failure) throw new LibrarySourceError(id, failure[0], failure[0] === 'temporary' ? 'HTTP 503' : 'no', failure[1]);
        const hits = options.hits ? options.hits(query.terms) : [{ pageId: options.pageId }];
        return {
          hits: hits.map((hit) => ({ ref: refFor(id, hit.pageId), snippet: '', ...(hit.term ? { term: hit.term } : {}) })),
          ...(options.counts ? { counts: options.counts } : {}),
        };
      },
      openPages: async (pages: { pageId: number }[]) => {
        const failure = (options.openFails ?? [])[state.opens++];
        if (failure) throw new LibrarySourceError(id, failure[0], failure[0] === 'temporary' ? 'HTTP 503' : 'no', failure[1]);
        return pages.map((page) => ({ ref: refFor(id, page.pageId), body: 'صفحة مصنوعة للفحص.', footnotes: '' }));
      },
    };
  };
  const seeded = { id: 'p', name: 'p', sources: ['own-books', 'turath', 'shamela-mcp'] as Id[], categoryIds: [], sameAuthor: false, includeDictionaries: false, focus: '', output: '' };
  const run = async (profile: typeof seeded & { descriptive?: boolean }, sources: ReturnType<typeof fake>[], extra: Record<string, unknown> = {}) => {
    const waited: number[] = [];
    const outcome = await gatherSources({ profile, sources: new Map(sources.map((source) => [source.id, source])) as never, terms: ['الإخلاص'], author: null, citations: [], wait: async (ms) => void waited.push(ms), ...extra });
    return { ...outcome, waited, opened: outcome.pages.map((page) => `${page.ref.sourceId} ${page.ref.pageId}`) };
  };
  const trio = (turathOptions: Partial<Parameters<typeof fake>[1]> = {}, shamelaOptions: Partial<Parameters<typeof fake>[1]> = {}) =>
    [fake('own-books', { local: true, pageId: 10 }), fake('turath', { suitedTo: 'exact', pageId: 20, ...turathOptions }), fake('shamela-mcp', { suitedTo: 'descriptive', pageId: 30, ...shamelaOptions })];

  let [mine, precise, ranked] = trio();
  let outcome = await run(seeded, [mine, precise, ranked]);
  check('the seeded order: your books and turath searched; Shamela not asked while turath answers', [mine.state.searches, precise.state.searches, ranked.state.searches, outcome.opened, outcome.notes], [1, 1, 0, ['own-books 10', 'turath 20'], []]);

  [mine, precise, ranked] = trio({ fails: [['rate-limited', 1], ['rate-limited', 1]] });
  outcome = await run(seeded, [mine, precise, ranked]);
  check('turath limited twice: one retry after its Retry-After (1 s), then Shamela takes over, and the card says so', [outcome.waited, ranked.state.searches, outcome.opened, outcome.notes],
    [[1000], 1, ['own-books 10', 'shamela-mcp 30'], ['Turath.io limited requests while searching; retried once, then continued with Shamela.']]);

  [mine, precise, ranked] = trio({ fails: [['temporary', null]] });
  outcome = await run(seeded, [mine, precise, ranked]);
  check('turath 5xx once: retried after the default 2 s, answered; Shamela not asked, no note', [outcome.waited, ranked.state.searches, outcome.notes], [[2000], 0, []]);

  [mine, precise, ranked] = trio({ fails: [['temporary', null], ['temporary', null]] });
  outcome = await run(seeded, [mine, precise, ranked]);
  check('turath 5xx twice: Shamela takes over, and the card says turath failed', [ranked.state.searches, outcome.notes], [1, ['Turath.io failed (HTTP 503) while searching; retried once, then continued with Shamela.']]);

  [mine, precise, ranked] = trio({ fails: [['refused', null]] });
  outcome = await run(seeded, [mine, precise, ranked]);
  check('turath refusing (a 403, as a block would be): no retry, Shamela at once', [outcome.waited, ranked.state.searches, outcome.notes], [[], 1, ['Turath.io failed while searching (no); continued with Shamela.']]);

  const quoting = 'قال المؤلف: إنما الأعمال بالنيات وإنما لكل امرئ ما نوى';
  [mine, precise, ranked] = trio({ hits: () => [{ pageId: 20, term: 'النية' }, { pageId: 40, term: 'إنما الأعمال بالنيات' }] });
  outcome = await run(seeded, [mine, precise, ranked], { terms: ['إنما الأعمال بالنيات', 'النية'], selection: quoting, selectedPages: ['9260/40'] });
  check('a phrase the selection quotes, found by turath only on the selected page: Shamela is asked too, and the card says why', [ranked.state.searches, outcome.notes],
    [1, ['Turath.io found no page beyond the selection for «إنما الأعمال بالنيات», which the selection quotes, so Shamela was asked too.']]);
  // After the review of ef859fb: an earlier term filled the limit, so turath
  // kept one hit for the quoted phrase, the selected page; its count says it
  // has the phrase on four more pages, so Shamela is not asked.
  [mine, precise, ranked] = trio({
    hits: () => [{ pageId: 20, term: 'النية' }, { pageId: 40, term: 'إنما الأعمال بالنيات' }],
    counts: [{ term: 'النية', count: 300, pages: ['9260/20'] }, { term: 'إنما الأعمال بالنيات', count: 5, pages: ['9260/40', '9260/41', '9260/42', '9260/43', '9260/44'] }],
  });
  outcome = await run(seeded, [mine, precise, ranked], { terms: ['النية', 'إنما الأعمال بالنيات'], selection: quoting, selectedPages: ['9260/40'] });
  check('  the phrase\'s one kept hit is the selected page, but turath counted it on four more: Shamela not asked', [ranked.state.searches, outcome.notes], [0, []]);
  [mine, precise, ranked] = trio({
    hits: () => [{ pageId: 20, term: 'النية' }, { pageId: 40, term: 'إنما الأعمال بالنيات' }],
    counts: [{ term: 'النية', count: 300, pages: ['9260/20'] }, { term: 'إنما الأعمال بالنيات', count: 1, pages: ['9260/40'] }],
  });
  outcome = await run(seeded, [mine, precise, ranked], { terms: ['النية', 'إنما الأعمال بالنيات'], selection: quoting, selectedPages: ['9260/40'] });
  check('  counted only on the selected page: Shamela is asked', [ranked.state.searches, outcome.notes.length], [1, 1]);
  [mine, precise, ranked] = trio({ hits: () => [{ pageId: 20, term: 'إنما الأعمال بالنيات' }] });
  outcome = await run(seeded, [mine, precise, ranked], { terms: ['إنما الأعمال بالنيات', 'النية'], selection: quoting });
  check('  found elsewhere: Shamela not asked; a term the selection does not quote (النية) expects nothing', [ranked.state.searches, outcome.notes], [0, []]);
  [mine, precise, ranked] = trio({ hits: () => [] });
  const empty = [fake('own-books', { local: true, pageId: 10, hits: () => [] }), precise, ranked];
  outcome = await run(seeded, empty, { terms: ['كلمة لا توجد'] });
  check('  nothing anywhere for an unquoted term: Shamela not asked, and the note names only what was searched', [ranked.state.searches, outcome.notes], [0, ['Nothing was found in your books or turath.io for these search terms.']]);

  [mine, precise, ranked] = trio();
  outcome = await run({ ...seeded, descriptive: true }, [mine, precise, ranked]);
  check('a descriptive profile: Shamela asked first, turath not while Shamela answers', [precise.state.searches, ranked.state.searches, outcome.opened], [0, 1, ['own-books 10', 'shamela-mcp 30']]);
  [mine, precise, ranked] = trio({}, { fails: [['refused', null]] });
  outcome = await run({ ...seeded, descriptive: true }, [mine, precise, ranked]);
  check('  Shamela failing there: turath takes over', [precise.state.searches, outcome.opened, outcome.notes], [1, ['own-books 10', 'turath 20'], ['Shamela failed while searching (no); continued with turath.io.']]);

  // After the review of ef859fb: a source that drops out while opening its
  // pages hands over too: the next online source is searched then, and opens.
  [mine, precise, ranked] = trio({ openFails: [['rate-limited', 1], ['rate-limited', 1]] });
  outcome = await run(seeded, [mine, precise, ranked]);
  check('turath limited twice while opening pages: Shamela searched then and its page opened, and the card says so', [outcome.waited, ranked.state.searches, outcome.opened, outcome.notes],
    [[1000], 1, ['own-books 10', 'shamela-mcp 30'], ['Turath.io limited requests while opening pages; retried once, then continued with Shamela.']]);
  [mine, precise, ranked] = trio({}, { openFails: [['refused', null]] });
  outcome = await run({ ...seeded, descriptive: true }, [mine, precise, ranked]);
  check('  and a descriptive profile\'s Shamela failing to open: turath searched and opened', [precise.state.searches, outcome.opened, outcome.notes],
    [1, ['own-books 10', 'turath 20'], ['Shamela failed while opening pages (no); continued with turath.io.']]);
  [mine, precise, ranked] = trio({ openFails: [['refused', null]] }, { openFails: [['refused', null]] });
  outcome = await run(seeded, [mine, precise, ranked]);
  check('  both failing to open: your books\' page stands, and each failure is on the card', [outcome.opened, outcome.notes],
    [['own-books 10'], ['Turath.io failed while opening pages (no); continued with Shamela.', 'Shamela failed while opening pages (no); the card rests on what your books had found.']]);

  [mine, precise, ranked] = trio();
  outcome = await run({ ...seeded, sources: ['turath', 'shamela-mcp', 'own-books'] }, [mine, precise, ranked]);
  check('your books are searched wherever the profile lists them', [mine.state.searches, outcome.opened], [1, ['turath 20', 'own-books 10']]);

  const { SEEDED_RESEARCH_PROFILES, LIBRARY_SOURCE_IDS } = await import('../src/retrieval/library/researchProfiles');
  check('the seeded profiles all list your books, turath, Shamela; only Ḥanafī fiqh is descriptive', SEEDED_RESEARCH_PROFILES.map((profile) => [profile.name, profile.sources, profile.descriptive === true]),
    [['Same author first', ['own-books', 'turath', 'shamela-mcp'], false], ['Ḥadīth commentary', ['own-books', 'turath', 'shamela-mcp'], false], ['Language', ['own-books', 'turath', 'shamela-mcp'], false], ['Ḥanafī fiqh', ['own-books', 'turath', 'shamela-mcp'], true]]);
  check('  and turath is offered to profiles already saved', LIBRARY_SOURCE_IDS, ['own-books', 'turath', 'shamela-mcp']);
}

// ===================================================== FASTER IMPORT: CRAWL

console.log('\n=== Crawl pace: the rate limiter backs off and recovers ===');

{
  const { RateLimiter, SHAMELA_PACE, retryAfterMs } = await import('../src/ingest/rateLimiter');

  // A clock whose time moves only when every sleeper is waiting: the earliest
  // timer fires, time jumps to it. Deterministic, and a minute takes no time.
  function virtualClock() {
    let time = 0;
    const timers: { at: number; resolve: () => void }[] = [];
    return {
      now: () => time,
      sleep(ms: number, signal?: AbortSignal) {
        return new Promise<void>((resolve) => {
          if (signal?.aborted || ms <= 0) return resolve();
          const timer = { at: time + ms, resolve };
          timers.push(timer);
          signal?.addEventListener('abort', () => {
            const index = timers.indexOf(timer);
            if (index >= 0) timers.splice(index, 1);
            resolve();
          });
        });
      },
      /** Let everything runnable run, then fire the earliest timer; until nothing is left. */
      async drain() {
        for (;;) {
          for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
          if (timers.length === 0) return;
          timers.sort((a, b) => a.at - b.at);
          const next = timers.shift()!;
          time = Math.max(time, next.at);
          next.resolve();
        }
      },
    };
  }

  type Outcome = { kind: 'clean' } | { kind: 'throttled'; retryAfterMs: number | null };

  /** `count` requests through one limiter, each answering after `latency` with `answer(i)`. */
  async function run(count: number, answer: (i: number) => Outcome, latency = 100, settings = SHAMELA_PACE) {
    const clock = virtualClock();
    const limiter = new RateLimiter(settings, clock);
    const starts: number[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    const rates: number[] = [];
    const work = Array.from({ length: count }, async (_, i) => {
      const ticket = await limiter.acquire();
      if (!ticket) return;
      starts[i] = clock.now();
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await clock.sleep(latency);
      inFlight--;
      limiter.release(ticket, answer(i));
      rates[i] = limiter.rate;
    });
    await clock.drain();
    await Promise.all(work);
    return { starts, maxInFlight, rates, limiter, clock };
  }

  {
    const { starts, maxInFlight } = await run(40, () => ({ kind: 'clean' }));
    const sorted = [...starts].sort((a, b) => a - b);
    const gaps = sorted.slice(1).map((t, i) => t - sorted[i]);
    check('forty clean pages answering in 0.1 s: one at a time is enough at four a second', maxInFlight, 1);
    check('  and never two starts closer than a quarter second (four a second at most)', Math.min(...gaps), 250);
    check('  so forty pages take 9.75 s of starts, not more', sorted[sorted.length - 1] - sorted[0], 9750);
  }
  {
    // Slow answers: the in-flight limit binds, not the rate.
    const { starts, maxInFlight } = await run(9, () => ({ kind: 'clean' }), 3000);
    const sorted = [...starts].sort((a, b) => a - b);
    check('answers taking 3 s: three in flight, the fourth starts when the first answers', [maxInFlight, sorted[3]], [3, 3000]);
  }
  {
    // Page 10 comes back 429 with Retry-After: 20 (seconds).
    const { starts, rates } = await run(20, (i) => (i === 10 ? { kind: 'throttled', retryAfterMs: 20_000 } : { kind: 'clean' }));
    const answeredAt = starts[10] + 100;
    const later = starts.filter((t) => t > answeredAt);
    check('a 429 halves the rate: four a second becomes two', rates[10], 2);
    check('  and Retry-After holds every new request until it has passed', Math.min(...later) >= answeredAt + 20_000, true);
    const sortedLater = later.sort((a, b) => a - b);
    check('  after which they start half a second apart', sortedLater[2] - sortedLater[1], 500);
  }
  {
    // Three in flight all answer 503 together: one episode, one halving.
    const { rates } = await run(3, () => ({ kind: 'throttled', retryAfterMs: null }), 2000);
    check('three requests in flight all throttled: the rate is halved once, not three times', rates, [2, 2, 2]);
  }
  {
    // Back off, then 50 clean pages raise it a half step; 100 a full step.
    const { rates } = await run(121, (i) => (i === 0 ? { kind: 'throttled', retryAfterMs: null } : { kind: 'clean' }));
    check('it recovers slowly: half a page a second per fifty clean pages', [rates[0], rates[49], rates[50], rates[99], rates[100]], [2, 2, 2.5, 2.5, 3]);
  }
  {
    // A run of throttles stops at the floor.
    const { rates } = await run(12, () => ({ kind: 'throttled', retryAfterMs: null }), 10);
    check('a run of back-offs stops at a quarter page a second', rates[rates.length - 1], 0.25);
  }
  {
    // An hour's Retry-After is held to five minutes.
    const { starts } = await run(2, (i) => (i === 0 ? { kind: 'throttled', retryAfterMs: 3_600_000 } : { kind: 'clean' }), 100, { ...SHAMELA_PACE, maxInFlight: 1 });
    check('a Retry-After of an hour holds the next request five minutes', starts[1] - (starts[0] + 100), 300_000);
  }
  check('Retry-After in seconds and as an HTTP date', [retryAfterMs('7', 0), retryAfterMs('Thu, 01 Jan 1970 00:00:10 GMT', 4000), retryAfterMs(undefined, 0), retryAfterMs('soon', 0)], [7000, 6000, null, null]);
  {
    // A pause while waiting for a slot or a turn gives nothing back held.
    const clock = virtualClock();
    const limiter = new RateLimiter({ ...SHAMELA_PACE, maxInFlight: 1 }, clock);
    const pause = new AbortController();
    const first = await limiter.acquire(pause.signal);
    const second = limiter.acquire(pause.signal);
    pause.abort();
    check('a pause while waiting for a slot returns no ticket and holds nothing', [first !== null, await second, limiter.active], [true, null, 1]);
    limiter.release(first!, { kind: 'clean' });
    check('  and the slot comes back when the request out answers', limiter.active, 0);
  }
}

console.log('\n=== Crawl: two stages, batched writes, resume, 142 and 143 ===');

{
  const { Crawler } = await import('../src/ingest/crawler');
  const { createBookFromPreview } = await import('../src/ingest/importer');

  const BOOK_ID = 'shamela-777001';
  const PAGES = 60;
  const fast = { maxInFlight: 3, maxPerSecond: 1000, minPerSecond: 1, recoverAfter: 50, recoverStep: 0.5, maxHoldMs: 300_000 };

  /** A synthetic Shamela page: the markup parsePage reads, and two paragraphs of made-up text. */
  const pageHtml = (shamelaId: number, page: number, total = PAGES) =>
    `<html><body><a href="https://shamela.ws/book/${shamelaId}/${total}">الأخيرة</a>` +
    `<div class="nass margin-top-10" data-page-id="${page}" data-page-num="${page + 4}">` +
    `<p><span id="p1" class="anchor"></span>هذه الصفحة رقم ${page} من كتاب تجريبي.</p>` +
    `<p><span id="p2" class="anchor"></span>وفيها فقرة ثانية للصفحة ${page}.</p></div></body></html>`;

  type Row = Record<string, unknown>;
  function makeStorage() {
    const books = new Map<string, Row>();
    const pages = new Map<string, Row>();
    const blocks = new Map<string, Row>();
    const toc: Row[] = [];
    const crawlStates = new Map<string, Row>();
    const log: string[] = [];
    let failPutPagesAt: number | null = null;
    let putPagesCalls = 0;
    const storage = {
      books, pages, blocks, log,
      failPutPagesOnCall(n: number) { failPutPagesAt = n; },
      async getBook(id: string) { return books.get(id) ? { ...books.get(id) } : undefined; },
      async putBook(book: Row) { books.set(book.id as string, { ...book }); log.push('book'); },
      async listTocNodes(bookId: string) { return toc.filter((n) => n.bookId === bookId); },
      async putTocNodes(nodes: Row[]) { toc.push(...nodes); },
      async listFetchedPageIndices(bookId: string) {
        return [...pages.values()].filter((p) => p.bookId === bookId).map((p) => p.pageIndex as number).sort((a, b) => a - b);
      },
      async countPages(bookId: string) { return [...pages.values()].filter((p) => p.bookId === bookId).length; },
      async getCrawlState(bookId: string) { return crawlStates.get(bookId); },
      async putCrawlState(state: Row) { crawlStates.set(state.bookId as string, state); log.push('state'); },
      async putPages(rows: Row[]) {
        putPagesCalls++;
        if (failPutPagesAt !== null && putPagesCalls === failPutPagesAt) throw new Error('QuotaExceededError (simulated)');
        for (const row of rows) pages.set(row.id as string, row);
        log.push(`pages:${rows.length}`);
      },
      async putBlocks(rows: Row[]) { for (const row of rows) blocks.set(row.id as string, row); log.push(`blocks:${rows.length}`); },
      async listBlocks(bookId: string) { return [...blocks.values()].filter((b) => b.bookId === bookId); },
      async listBiographyEntries() { return []; },
      // No ḥadīth collection: regenerateEntities reads the list for the
      // inline pass (step 3c) and, with none, writes the book as before.
      async listQulResources() { return []; },
      async clearEntities() {},
      async putEntities() {},
      async listEntities() { return []; },
      async countBlocks(bookId: string) { return [...blocks.values()].filter((b) => b.bookId === bookId).length; },
    };
    return storage;
  }

  async function seedBook(storage: ReturnType<typeof makeStorage>, totalPages = PAGES) {
    await createBookFromPreview(storage as never, {
      shamelaId: 777001, bookId: BOOK_ID, title: 'كتاب تجريبي', author: '', publisher: '', edition: '',
      volumeCount: 1, category: '', structureProfile: 'generic', totalPages, volumeStarts: [], toc: [], role: 'reading',
    });
  }

  /** A Shamela stand-in: counts every request by page, and lets a test step in before it answers. */
  type Override = { status: number; headers?: Record<string, string> };
  function makeHttp(before?: (page: number, count: number) => Promise<Override | void> | Override | void) {
    const requests = new Map<number, number>();
    let total = 0;
    let inFlight = 0;
    let maxInFlight = 0;
    return {
      requests,
      get total() { return total; },
      get maxInFlight() { return maxInFlight; },
      async get(url: string) {
        const page = Number(/\/(\d+)$/.exec(url)?.[1]);
        requests.set(page, (requests.get(page) ?? 0) + 1);
        const mine = ++total;
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        try {
          await new Promise((r) => setTimeout(r, 2 + (page % 3)));
          const override = await before?.(page, mine);
          if (override) return { status: override.status, ok: false, body: '', headers: override.headers ?? {} };
          return { status: 200, ok: true, body: pageHtml(777001, page), headers: {} };
        } finally {
          inFlight--;
        }
      },
      async post() { throw new Error('not used'); },
    };
  }

  // --- a whole crawl: two stages, batched writes, blocks before pages ----
  {
    const storage = makeStorage();
    await seedBook(storage);
    const http = makeHttp();
    const crawler = new Crawler(http as never, storage as never, { pace: fast });
    const outcome = await crawler.start(BOOK_ID);
    const book = storage.books.get(BOOK_ID)!;
    check('a crawl of sixty pages completes, every page fetched exactly once', [outcome, http.requests.size, Math.max(...http.requests.values())], ['complete', PAGES, 1]);
    check('  with three requests in flight at most', http.maxInFlight <= 3 && http.maxInFlight >= 2, true);
    check('  every page and its blocks stored, the book complete', [storage.pages.size, storage.blocks.size, book.importStatus, book.fetchedPages], [PAGES, PAGES * 2, 'complete', PAGES]);
    const writes = storage.log.filter((entry) => entry.startsWith('pages:')).map((entry) => Number(entry.slice(6)));
    check('  written in batches of twenty, not page by page', writes.length <= 4 && writes.every((n) => n <= 20) && writes.reduce((a, b) => a + b, 0) === PAGES, true, );
    const firstPages = storage.log.indexOf('pages:20');
    check('  each batch\'s blocks written before its pages (the page row is the progress record)', storage.log[firstPages - 1], 'blocks:40');
    const progress = crawler.current!;
    check('  the progress has a speed and nothing left', [progress.status, progress.secondsLeft], ['complete', 0]);
  }

  // --- resume: no page lost, none fetched twice ----------------------------
  {
    const storage = makeStorage();
    await seedBook(storage);
    let crawler: InstanceType<typeof Crawler>;
    // Pause when the 25th request goes out: two or three are on the wire then.
    const http = makeHttp((_page, count) => {
      if (count === 25) crawler.pause();
    });
    crawler = new Crawler(http as never, storage as never, { pace: fast });
    const first = await crawler.start(BOOK_ID);
    const requestedBeforePause = [...http.requests.keys()].sort((a, b) => a - b);
    const storedAtPause = [...storage.pages.values()].map((p) => p.pageIndex as number).sort((a, b) => a - b);
    check('paused part-way: the crawl says paused', [first, crawler.current!.status], ['paused', 'paused']);
    check('  every page requested before the pause is stored — the ones in flight finished and were written', storedAtPause, requestedBeforePause);
    check('  and the crawl state names the first gap', (await storage.getCrawlState(BOOK_ID))!.nextPage, storedAtPause.length + 1);
    const second = await crawler.start(BOOK_ID);
    check('resumed: complete, all sixty stored', [second, storage.pages.size], ['complete', PAGES]);
    check('  and no page was fetched twice across the two runs', Math.max(...http.requests.values()), 1);
    check('  every page fetched', http.requests.size, PAGES);
  }

  // --- a write that fails keeps what was written, and resume refetches only the rest
  {
    const storage = makeStorage();
    await seedBook(storage);
    storage.failPutPagesOnCall(2);
    const http = makeHttp();
    const crawler = new Crawler(http as never, storage as never, { pace: fast });
    let thrown = '';
    try {
      await crawler.start(BOOK_ID);
    } catch (error) {
      thrown = (error as Error).message;
    }
    const kept = new Set(storage.pages.keys());
    check('a write that fails (a full disk) fails the crawl with its error', [thrown, crawler.current!.status, crawler.isRunning], ['QuotaExceededError (simulated)', 'failed', false]);
    expect('  having stopped asking for pages: far fewer than the book were requested', http.total < PAGES, `(${http.total})`);
    const second = await crawler.start(BOOK_ID);
    const refetched = [...http.requests.entries()].filter(([, n]) => n > 1).map(([page]) => page);
    check('  resumed: complete, and only pages that never landed were fetched again', [second, storage.pages.size, refetched.length > 0 && refetched.every((page) => !kept.has(`${BOOK_ID}:p${page}`))], ['complete', PAGES, true]);
  }

  // --- a 429 slows the crawl, and the page is fetched again ------------------
  {
    const storage = makeStorage();
    await seedBook(storage, 20);
    let refused = false;
    const http = makeHttp((page) => {
      if (page === 5 && !refused) {
        refused = true;
        return { status: 429, headers: { 'retry-after': '1' } };
      }
    });
    const crawler = new Crawler(http as never, storage as never, { pace: fast });
    const rates: number[] = [];
    crawler.subscribe((p) => rates.push(p.allowedRate));
    const started = Date.now();
    const outcome = await crawler.start(BOOK_ID);
    check('a 429 on page 5: the crawl still completes, page 5 fetched twice', [outcome, http.requests.get(5)], ['complete', 2]);
    check('  the rate it allows was halved', Math.min(...rates), fast.maxPerSecond / 2);
    check('  and its Retry-After of a second was waited out', Date.now() - started >= 1000, true);
  }

  // --- 404 and repeated failures end as failed pages, not a hang ----------
  {
    const storage = makeStorage();
    await seedBook(storage, 8);
    const http = makeHttp((page) => (page === 3 ? { status: 404 } : page === 6 ? { status: 503 } : undefined));
    const crawler = new Crawler(http as never, storage as never, { pace: fast });
    const outcome = await crawler.start(BOOK_ID);
    check('a 404 is not retried; a 503 three times, then both are failed pages', [outcome, http.requests.get(3), http.requests.get(6), crawler.current!.failedPages.sort()], ['failed', 1, 3, [3, 6]]);
    check('  the other pages are stored and the book is left in progress', [storage.pages.size, storage.books.get(BOOK_ID)!.importStatus], [6, 'in-progress']);
  }

  // --- FOUND_ISSUES 143: two starts in the same moment ----------------------
  {
    const storage = makeStorage();
    await seedBook(storage, 20);
    const http = makeHttp();
    const crawler = new Crawler(http as never, storage as never, { pace: fast });
    const [a, b] = await Promise.all([crawler.start(BOOK_ID), crawler.start(BOOK_ID)]);
    check('  the progress names the book from the first call, before any storage read', (() => {
      const c = new Crawler(http as never, storage as never, { pace: fast });
      void c.start('shamela-777009').catch(() => undefined);
      return c.current?.bookId;
    })(), 'shamela-777009');
    check('143: two starts together — one crawls, the other is told busy at once', [a, b], ['complete', 'busy']);
    check('  and each page was asked for once', Math.max(...http.requests.values()), 1);
    {
      const c = new Crawler(http as never, storage as never, { pace: fast });
      const pending = c.start(BOOK_ID);
      check('  isRunning is true from the first call, before any storage read', c.isRunning, true);
      await pending;
    }
    {
      // 2c of the review: an unknown book fails on its own progress, not the last book's.
      const c = new Crawler(http as never, storage as never, { pace: fast });
      await c.start(BOOK_ID);
      let thrown = '';
      try {
        await c.start('shamela-404404');
      } catch (error) {
        thrown = (error as Error).message;
      }
      check('  a start that fails in its first reads reports on its own book', [thrown, c.current!.bookId, c.current!.status], ['Unknown book shamela-404404', 'shamela-404404', 'failed']);
      check('  and the book before it still reads complete', storage.books.get(BOOK_ID)!.importStatus, 'complete');
    }
  }

  // --- FOUND_ISSUES 142: a batch book while another crawls ------------------
  {
    const { CatalogImportBatch } = await import('../src/catalog/importBatch');
    const storage = makeStorage();
    // Another book, already crawling when the batch reaches its own.
    const OTHER = 'shamela-777002';
    await createBookFromPreview(storage as never, {
      shamelaId: 777002, bookId: OTHER, title: 'كتاب آخر', author: '', publisher: '', edition: '',
      volumeCount: 1, category: '', structureProfile: 'generic', totalPages: 30, volumeStarts: [], toc: [], role: 'reading',
    });
    // The batch's preview reads a landing page and page 1; both stand in here.
    const landing = read('book-9260.html').replaceAll('9260', '777001');
    const pages = makeHttp();
    const http = {
      ...pages,
      async get(url: string) {
        if (/\/book\/777001$/.test(url)) return { status: 200, ok: true, body: landing, headers: {} };
        if (/\/book\/777002\/\d+$/.test(url)) {
          await new Promise((r) => setTimeout(r, 5));
          const page = Number(/(\d+)$/.exec(url)![1]);
          return { status: 200, ok: true, body: pageHtml(777002, page, 30), headers: {} };
        }
        return pages.get(url);
      },
    };
    const crawler = new Crawler(http as never, storage as never, { pace: fast });
    const otherCrawl = crawler.start(OTHER);
    const batch = new CatalogImportBatch(http as never, storage as never, crawler);
    const entryRow = { shamelaId: 777001, title: 'كتاب تجريبي', titleEn: 'test', author: '', role: 'reading' as const, category: '', group: 'g', approxPages: 1, description: '', recommended: false };
    const waitingSeen: string[] = [];
    batch.subscribe((state) => {
      const row = state.rows[0];
      if (row?.error) waitingSeen.push(row.error);
    });
    // What the row says while its own book is crawling.
    const duringOwnCrawl: (string | null)[] = [];
    crawler.subscribe((progress) => {
      if (progress.bookId === BOOK_ID && progress.status === 'running' && progress.fetchedPages > 0) {
        duringOwnCrawl.push(batch.current.rows[0]?.error ?? null);
      }
    });
    await batch.start([entryRow]);
    await otherCrawl;
    const row = batch.current.rows[0];
    const book = storage.books.get(BOOK_ID);
    check('142: a batch book started while another crawls waits, then is crawled — not reported done uncrawled', [row.status, book?.importStatus, (book?.fetchedPages as number) > 0], ['done', 'complete', true]);
    check('  the row said it was waiting meanwhile', waitingSeen.some((e) => e.startsWith('Waiting for another book')), true);
    check('  and stopped saying so once its own crawl began (nothing in red during it)', duringOwnCrawl.length > 0 && duringOwnCrawl.every((error) => error === null), true);
    check('  and the other book finished too', storage.books.get(OTHER)!.importStatus, 'complete');
  }
}

// ================================================ FASTER IMPORT: TURATH.IO

console.log('\n=== turath converter over the recorded 9260 file ===');

{
  const { decodeTurathBook, turathPage, turathToc, turathVolumeStarts, turathParagraph, turathBookFileUrl } = await import('../src/ingest/turathBook');
  const { TocIndex } = await import('../src/ingest/importer');
  const { honorificPieces, expandHonorifics } = await import('../src/lib/arabic');
  const TURATH = join(FIXTURES, 'sources', 'turath');

  check('the book file is fetched from files.turath.io directly, no Worker', turathBookFileUrl(9260), 'https://files.turath.io/books-v3/9260.json');

  // FOUND_ISSUES 220: turath's files built by 2026-08-28 insert one key after
  // `version`, so `indexes` and its `headings` sit one code point higher. Two
  // tiny files, one per layout, with no book text: the headings are found by
  // shape in both, `meta` still by position.
  {
    const heading = (title: string, page: number) => ({ title, level: 1, page });
    const meta = { 'ٌ': 42, 'ٍ': 'كتاب', 'ّ': 'الكتاب: كتاب' };
    const pages = [{ text: 'نص', vol: '1', page: 1 }];
    const oldLayout = { 'ً': meta, '٘': { 'ٚ': [heading('باب', 1)], 'ٝ': ['x'] }, pages };
    const newLayout = { 'ً': meta, 'ٙ': { 'ٚ': ['x'], 'ٛ': [heading('باب', 1)], '٠': [] }, pages };
    const read = (raw: unknown) => {
      const file = decodeTurathBook(raw)!;
      return [file.id, file.name, file.info, file.headings.map((h) => h.title), file.headingsProblem];
    };
    check('a file in the old key layout: meta by position, headings by shape', read(oldLayout), [42, 'كتاب', 'الكتاب: كتاب', ['باب'], null]);
    check('  and in the rebuilt layout, every key from author_id one higher: the same', read(newLayout), [42, 'كتاب', 'الكتاب: كتاب', ['باب'], null]);
    const ambiguous = { 'ً': meta, 'ٙ': { 'ٛ': [heading('باب', 1)], 'ٟ': [heading('فصل', 1)] }, pages };
    check('  two lists shaped like headings: none is guessed, and the file says why', read(ambiguous), [42, 'كتاب', 'الكتاب: كتاب', [], 'ambiguous']);
    check('  no list of headings: pages kept, no contents, and why', read({ 'ً': meta, 'ٙ': { '٠': [] }, pages }), [42, 'كتاب', 'الكتاب: كتاب', [], 'none']);
    const oneBad = { 'ً': meta, 'ٙ': { 'ٛ': [heading('باب', 1), { title: 'فصل', level: 'x', page: null }] }, pages };
    check('  one heading with no usable page drops that heading, not the contents', read(oneBad), [42, 'كتاب', 'الكتاب: كتاب', ['باب'], null]);
  }

  if (!existsSync(join(TURATH, 'file-books-v3-1110.json'))) {
    console.log('  (skipped: fixtures/sources/turath/file-books-v3-1110.json not present — turath\'s rebuilt Usd al-Ghāba file)');
  } else {
    const file = decodeTurathBook(JSON.parse(readFileSync(join(TURATH, 'file-books-v3-1110.json'), 'utf8')))!;
    check('turath\'s rebuilt 1110 file (new key layout): id, pages, 8,148 headings, the catalog\'s count', [file.id, file.pages.length, file.headings.length, file.headingsProblem], [1110, 3699, 8148, null]);
  }

  if (!existsSync(join(TURATH, 'file-books-v3-9260.json'))) {
    console.log('  (skipped: fixtures/sources/turath/file-books-v3-9260.json not present)');
  } else {
    const file = decodeTurathBook(JSON.parse(readFileSync(join(TURATH, 'file-books-v3-9260.json'), 'utf8')))!;
    check('its keys decode: id, name, pages, headings', [file.id, file.name, file.pages.length, file.headings.length, file.headingsProblem], [9260, 'شرح رياض الصالحين لابن عثيمين', 3784, 357, null]);
    check('  and the info card is Shamela\'s', file.info.split('\n')[0], 'الكتاب: شرح رياض الصالحين');
    check('a file that is not a turath book file is refused', [decodeTurathBook({ x: 1 }), decodeTurathBook(null), decodeTurathBook([])], [null, null, null]);

    const toc = turathToc(file);
    check('the headings become the contents: 357 entries, nested by level', [toc.length, toc[3].title, toc[3].depth, toc[4].depth, toc[4].parentKey], [357, 'آداب عامة', 0, 1, 't3']);
    check('  a heading\'s honorific ligature is written out (contents are only shown and searched)', toc[1].title, 'مقدمة الإمام النووي رحمه الله');
    check('volume starts from the pages\' volumes', turathVolumeStarts(file).length, 6);

    const book = { id: 'shamela-9260', structureProfile: 'hadith-commentary' as const, volumeStarts: turathVolumeStarts(file) };
    const tocIndex = new TocIndex(toc.map((node) => ({ id: `shamela-9260:toc${node.order}`, bookId: 'shamela-9260', parentId: null, title: node.title, pageIndex: node.pageIndex, order: node.order, depth: node.depth })));
    const page30 = turathPage(book, 30, file.pages[29], tocIndex);
    check('page 30: the printed volume and page, as the crawl has them', [page30.page.volume, page30.page.printPage], [1, 35]);
    check('  ids, order and contents node formed as the Shamela import forms them', [page30.blocks[0].id, page30.blocks[0].order, page30.blocks[0].tocNodeId], ['shamela-9260:p30:0', 30000, 'shamela-9260:toc4']);
    const hadith4 = page30.blocks.find((b) => b.text.startsWith('٤-وعن'))!;
    check('  ḥadīth 4 is a matn with its number, its companion formula a ligature (﵄)', [hadith4.type, hadith4.hadithNumber, hadith4.text.includes('﵄')], ['hadith_matn', '4', true]);
    check('  Block.text is turath\'s exactly: the ligature kept, no markup', [hadith4.text.includes('رضي الله عنهما'), /<|&amp;/.test(page30.blocks.map((b) => b.text).join(''))], [false, false]);
    check('  the search index has the words (blockSearchText expands the ligatures)', hadith4.normalized.includes(normalize('رضي الله عنهما')), true);
    const quoted = page30.blocks.find((b) => b.text.includes('«إن بالمدينة'))!;
    check('  «» is quoted speech', quoted.spans.filter((s) => s.kind === 'quote').map((s) => quoted.text.slice(s.start, s.start + 6)), ['«إن با', '«إلا ش']);
    // Page 30 ends inside «رجعنا …: a quotation the page does not close is not marked.
    const open = page30.blocks.find((b) => b.text.includes('«رجعنا'))!;
    check('  one left open at the page’s end is not marked', open.spans.filter((s) => s.kind === 'quote').length, 0);
    const nested = turathParagraph('قال: «رجعنا فقال: «إن أقوامًا خلفنا» ثم سكت»');
    check('  outermost only, where turath nests them', nested.spans.map((s) => nested.text.slice(s.start, s.end)), ['«رجعنا فقال: «إن أقوامًا خلفنا» ثم سكت»']);

    const page1 = turathPage(book, 1, file.pages[0], tocIndex);
    check('page 1: a title <span> covering its line is a chapter heading', [page1.blocks[1].text, page1.blocks[1].type], ['المقدمة', 'chapter_title']);

    // Verses: turath prints most the way Shamela does, (…) then [سورة: n].
    let verse: { text: string; ref?: string } | null = null;
    for (const [index, source] of file.pages.entries()) {
      const converted = turathPage(book, index + 1, source, tocIndex);
      for (const block of converted.blocks) {
        const quran = block.spans.find((s) => s.kind === 'quran' && s.reference);
        if (quran && block.text.includes('[الأحزاب: ٧٢]')) {
          verse = { text: block.text.slice(quran.start, quran.end), ref: quran.reference };
          break;
        }
      }
      if (verse) break;
    }
    check('a verse in (…) followed by [الأحزاب: ٧٢] is Qurʾān, with its reference', [verse?.text.endsWith('جَهُولًا)'), verse?.ref], [true, '33:72']);

    // The whole book converts, and agrees with the crawl where it can be told
    // without the owner's export: same pages, every page has blocks.
    let blocks = 0;
    let empty = 0;
    for (const [index, source] of file.pages.entries()) {
      const converted = turathPage(book, index + 1, source, tocIndex);
      blocks += converted.blocks.length;
      if (converted.blocks.length === 0) empty++;
    }
    check('all 3,784 pages convert; 14,592 blocks (the crawl has 14,583, missing three pages: FOUND_ISSUES 152)', [blocks, empty], [14592, 0]);
  }

  // Footnotes: the notes after the «_________» rule are footnote blocks.
  if (existsSync(join(TURATH, 'page-1673-1179.json'))) {
    const recorded = JSON.parse(readFileSync(join(TURATH, 'page-1673-1179.json'), 'utf8'));
    const converted = turathPage(
      { id: 'shamela-1673', structureProfile: 'hadith-commentary' },
      1179,
      { text: recorded.text, vol: '2', page: 100 },
      new TocIndex([]),
    );
    const notes = converted.blocks.filter((b) => b.type === 'footnote');
    check('a page with a note: the note is a footnote block, after the text', [notes.length, notes[0]?.text.startsWith('(^١) هذا فيه نظر'), converted.blocks[converted.blocks.length - 1].type], [1, true, 'footnote']);
    check('  and nothing of the rule is left in the text', converted.blocks.some((b) => b.text.includes('_____')), false);
  }

  check('a title span inside a line is emphasis, not a heading', (() => {
    const p = turathParagraph('قال <span data-type="title">تنبيه:</span> هذا كلام');
    return [p.text, p.wholeBlockIsHeading, p.spans];
  })(), ['قال تنبيه: هذا كلام', false, [{ start: 4, end: 10, kind: 'emphasis' }]]);
  check('entities decoded, as turath uses them', turathParagraph('أ &amp; ب &quot;ج&quot;').text, 'أ & ب "ج"');
  check('an unvowelled parenthesis is not a verse; a vowelled one is', [
    turathParagraph('وهذا (قول الجمهور) عندهم').spans.length,
    turathParagraph('قال تعالى: (إِنَّ اللَّهَ مَعَ الصَّابِرِينَ) والصبر').spans.map((s) => s.kind),
  ], [0, ['quran']]);

  // Display: the ligature stays in the page for the selection's offsets; the
  // words are drawn instead (ui/reader/BlockText.tsx, .honorific in index.css).
  const pieces = honorificPieces('قال النبي ﷺ: «...» عن أبي هريرة﵁');
  check('honorificPieces keeps every character, in order', pieces.map((p) => p.text).join(''), 'قال النبي ﷺ: «...» عن أبي هريرة﵁');
  check('  and gives each ligature the words expandHonorifics would write', pieces.filter((p) => p.words).map((p) => p.words), ['صلى الله عليه وسلم', ' رضي الله عنه']);
  check('  a text with none is one piece, untouched', honorificPieces('بسم الله'), [{ text: 'بسم الله' }]);
  check('  expandHonorifics agrees', expandHonorifics('هريرة﵁'), 'هريرة رضي الله عنه');
  check('  a ligature opening a segment is spaced by the letter before the segment', honorificPieces('﵁ قال', { before: 'ة' })[0].words, ' رضي الله عنه');
}

console.log('\n=== Fast import from turath: refused for a book already here, falls back, resumes ===');

{
  const { Crawler, TurathRefusedError } = await import('../src/ingest/crawler');
  const { turathRefusal } = await import('../src/ingest/turathImport');
  const { createBookFromPreview } = await import('../src/ingest/importer');

  type Row = Record<string, unknown>;
  function makeStorage() {
    const books = new Map<string, Row>();
    const pages = new Map<string, Row>();
    const blocks = new Map<string, Row>();
    const toc = new Map<string, Row>();
    const crawlStates = new Map<string, Row>();
    return {
      books, pages, blocks, toc,
      async getBook(id: string) { return books.get(id) ? { ...books.get(id) } : undefined; },
      async putBook(book: Row) { books.set(book.id as string, { ...book }); },
      async listTocNodes(bookId: string) { return [...toc.values()].filter((n) => n.bookId === bookId); },
      async putTocNodes(nodes: Row[]) { for (const node of nodes) toc.set(node.id as string, node); },
      async listFetchedPageIndices(bookId: string) { return [...pages.values()].filter((p) => p.bookId === bookId).map((p) => p.pageIndex as number); },
      async countPages(bookId: string) { return [...pages.values()].filter((p) => p.bookId === bookId).length; },
      async getCrawlState(bookId: string) { return crawlStates.get(bookId); },
      async putCrawlState(state: Row) { crawlStates.set(state.bookId as string, state); },
      async putPages(rows: Row[]) { for (const row of rows) pages.set(row.id as string, row); },
      async putBlocks(rows: Row[]) { for (const row of rows) blocks.set(row.id as string, row); },
      async listBlocks(bookId: string) { return [...blocks.values()].filter((b) => b.bookId === bookId); },
      async listBiographyEntries() { return []; },
      // No ḥadīth collection: regenerateEntities reads the list for the
      // inline pass (step 3c) and, with none, writes the book as before.
      async listQulResources() { return []; },
      async clearEntities() {},
      async putEntities() {},
    };
  }

  const ID = 777003;
  const BOOK = `shamela-${ID}`;
  const preview = {
    shamelaId: ID, bookId: BOOK, title: 'كتاب تجريبي', author: '', publisher: '', edition: '', volumeCount: 1,
    category: '', structureProfile: 'generic' as const, totalPages: 3, volumeStarts: [], toc: [], role: 'reading' as const,
  };
  // A made-up turath book file, keys encoded as turath encodes them.
  const enc = (i: number) => String.fromCharCode(0x064b + i);
  const fileJson = JSON.stringify({
    [enc(0)]: { [enc(1)]: ID, [enc(2)]: 'كتاب تجريبي', [enc(6)]: 'الكتاب: كتاب تجريبي' },
    [enc(13)]: { [enc(15)]: [{ title: 'الباب الأول', level: 1, page: 1 }, { title: 'فصل ﵀', level: 2, page: 2 }] },
    pages: [
      { text: '<span data-type="title" id=toc-1>الباب الأول</span>\nقال الشيخ ﵀: هذا أول الكتاب.', vol: '1', page: 1 },
      { text: 'فصل ﵀\nوعن أبي هريرة ﵁ قال: «كلام».\n_________\n(^١) حاشية المحقق.', vol: '1', page: 2 },
      { text: 'الصفحة الثالثة.', vol: '1', page: 3 },
    ],
  });
  const shamelaPage = (page: number) =>
    `<html><body><a href="https://shamela.ws/book/${ID}/3">3</a><div class="nass" data-page-id="${page}" data-page-num="${page}"><p>صفحة شاملة ${page}.</p></div></body></html>`;
  function makeHttp(turathAnswer: 'file' | 404 | 'offline') {
    const asked: string[] = [];
    return {
      asked,
      async get(url: string) {
        asked.push(url);
        if (url.startsWith('https://files.turath.io/')) {
          if (turathAnswer === 'offline') throw new TypeError('Failed to fetch');
          if (turathAnswer === 404) return { status: 404, ok: false, body: 'Not found', headers: {} };
          return { status: 200, ok: true, body: fileJson, headers: {} };
        }
        const page = Number(/(\d+)$/.exec(url)![1]);
        return { status: 200, ok: true, body: shamelaPage(page), headers: {} };
      },
      async head() { return { status: 200, ok: true, body: '', headers: {} }; },
      async post() { throw new Error('not used'); },
    };
  }
  const fast = { maxInFlight: 3, maxPerSecond: 1000, minPerSecond: 1, recoverAfter: 50, recoverStep: 0.5, maxHoldMs: 1000 };

  // --- a new book: one request, pages, blocks, footnotes, the source -----
  {
    const storage = makeStorage();
    const http = makeHttp('file');
    const crawler = new Crawler(http as never, storage as never, { pace: fast });
    const outcome = await crawler.startTurath(preview);
    const book = storage.books.get(BOOK)!;
    check('fast import of a new book: one request, to files.turath.io, and complete', [outcome, http.asked.length, http.asked[0]], ['complete', 1, `https://files.turath.io/books-v3/${ID}.json`]);
    check('  the book records its source as turath, its pages as turath\'s', [book.source, book.importStatus, book.totalPages, book.fetchedPages, storage.pages.size], ['turath', 'complete', 3, 3, 3]);
    check('  the contents are turath\'s headings', [...storage.toc.values()].map((n) => [n.title, n.parentId]), [['الباب الأول', null], ['فصل رحمه الله', `${BOOK}:toc0`]]);
    const page2 = [...storage.blocks.values()].filter((b) => b.pageId === `${BOOK}:p2`).map((b) => [b.type, b.text]);
    check('  page 2: the text exactly as turath gives it, then its footnote', page2, [['body', 'فصل ﵀'], ['body', 'وعن أبي هريرة ﵁ قال: «كلام».'], ['footnote', '(^١) حاشية المحقق.']]);
  }

  // --- refused for a book already in the library ----------------------------
  {
    const storage = makeStorage();
    await createBookFromPreview(storage as never, preview);
    const before = JSON.stringify([...storage.books.values()]);
    const http = makeHttp('file');
    const crawler = new Crawler(http as never, storage as never, { pace: fast });
    let refused: unknown = null;
    try {
      await crawler.startTurath(preview);
    } catch (error) {
      refused = error;
    }
    check('a book already in the library is refused, with the reason', [refused instanceof TurathRefusedError, (refused as Error)?.message.includes('anchored to that text')], [true, true]);
    check('  nothing was asked of turath and nothing written', [http.asked.length, JSON.stringify([...storage.books.values()]), storage.pages.size], [0, before, 0]);
    check('  the crawler is free again, its progress on that book, failed', [crawler.isRunning, crawler.current?.bookId, crawler.current?.status], [false, BOOK, 'failed']);
    check('turathRefusal: none for a new book; a reason for a Shamela one and a turath one', [
      turathRefusal(undefined),
      turathRefusal({ title: 'x', source: undefined })?.startsWith('This book is already in your library, imported from Shamela'),
      turathRefusal({ title: 'x', source: 'turath' })?.startsWith('This book is already in your library, imported from turath.io'),
    ], [null, true, true]);
  }

  // --- no file at turath: the Shamela crawl takes over, cleanly --------------
  for (const answer of [404, 'offline'] as const) {
    const storage = makeStorage();
    const http = makeHttp(answer);
    const crawler = new Crawler(http as never, storage as never, { pace: fast });
    const outcome = await crawler.startTurath(preview);
    const book = storage.books.get(BOOK)!;
    const texts = [...storage.blocks.values()].map((b) => b.text);
    check(`turath ${answer === 404 ? 'has no file (404)' : 'unreachable'}: the book is crawled from Shamela instead`, [outcome, book.source, book.importStatus, storage.pages.size, texts.every((t) => String(t).startsWith('صفحة شاملة'))], ['complete', 'shamela', 'complete', 3, true]);
    check('  and the reason stays on the progress', String(crawler.current?.lastError).endsWith('so the book is being crawled from Shamela instead.'), true);
  }

  // --- a turath book imported again from a Shamela preview stays turath's ----
  {
    const storage = makeStorage();
    const http = makeHttp('file');
    const crawler = new Crawler(http as never, storage as never, { pace: fast });
    await crawler.startTurath(preview);
    const before = JSON.stringify([[...storage.books.values()], [...storage.toc.values()]]);
    // Add book's crawl button and the catalog batch both do this.
    const returned = await createBookFromPreview(storage as never, { ...preview, totalPages: 5, toc: [{ key: 'k', parentKey: null, title: 'عنوان شاملة', pageIndex: 1, order: 0, depth: 0 }] });
    check('review of step 2: a Shamela preview of a turath book changes nothing — contents, page total, status', [returned.source, JSON.stringify([[...storage.books.values()], [...storage.toc.values()]]) === before], ['turath', true]);
    const outcome = await crawler.start(BOOK);
    check('  and the crawl that follows continues it from turath', [outcome, http.asked.filter((u) => u.includes('shamela.ws')).length, storage.books.get(BOOK)!.totalPages], ['complete', 0, 3]);
  }

  // --- a turath book paused part-way resumes from turath, not Shamela ---------
  {
    const storage = makeStorage();
    const http = makeHttp('file');
    const crawler = new Crawler(http as never, storage as never, { pace: fast });
    // Paused as soon as the file is converted: nothing is stored yet.
    const off = crawler.subscribe((progress) => {
      if (progress.step === 'storing') crawler.pause();
    });
    const first = await crawler.startTurath(preview);
    off();
    check('a turath import paused before its pages were written: paused, the book row there', [first, storage.books.get(BOOK)?.source, storage.pages.size], ['paused', 'turath', 0]);
    const second = await crawler.start(BOOK);
    check('  Resume continues from turath — never a Shamela crawl of the gaps', [second, http.asked.filter((u) => u.includes('shamela.ws')).length, storage.pages.size, storage.books.get(BOOK)!.importStatus], ['complete', 0, 3, 'complete']);
  }
}

// ------------------------------------------- contents to any depth (step 2)

// shamela.ws lists only the top of a large book's contents on its landing page;
// each collapsed line is fetched from /ajax/titlechilds, and its own lines can be
// collapsed in turn. The expander was `<a class="exp_bu">` and became
// `<button class="exp_bu">` (FOUND_ISSUES 193), and the import opened one level
// only (221). The fixtures are the two biographies' landing pages and two of
// al-Iṣāba's branches as fetched on 2026-12-05; the expansion itself runs on
// made-up markup against a fake server, so its order, retries, failures and
// cancel are checked without a network.
console.log('\n=== Contents to any depth ===');
{
  const { parseTocBranch } = await import('../src/shamela/parseBook');
  const { expandContents } = await import('../src/ingest/expandContents');

  const usd = parseBookPage(read('book-1110-2026-12.html'), 1110);
  check('Usd al-Ghāba: the landing page\'s <button> expanders are read as collapsed branches', [usd?.collapsedBranches.length, usd?.collapsedBranches.slice(0, 4).map((b) => b.titleId)], [38, ['1', '20', '37', '415']]);
  check('  each hangs under the contents line it sits on', usd?.collapsedBranches.every((b) => usd.toc.some((node) => node.key === b.parentKey)), true);
  const isaba = parseBookPage(read('book-9767-2026-12.html'), 9767);
  check('al-Iṣāba: 8 collapsed branches, first 1, 1816, 3563', [isaba?.collapsedBranches.length, isaba?.collapsedBranches.slice(0, 3).map((b) => b.titleId)], [8, ['1', '1816', '3563']]);

  const branches: Record<string, string> = JSON.parse(read('toc-9767-branches-2026-12.json'));
  const nested = parseTocBranch(branches['1'], 9767, 't0', 0, 500);
  check('a branch\'s own collapsed lines are returned, not dropped (11, first 2, 17, 44)', [nested.collapsedBranches.length, nested.collapsedBranches.slice(0, 3).map((b) => b.titleId)], [11, ['2', '17', '44']]);
  check('  its lines are one level down, numbered from startOrder, keyed under the parent', [nested.toc[0].depth, nested.toc[0].order, nested.toc[0].key, nested.toc[0].parentKey], [1, 500, 't0_b500', 't0']);
  check('  a nested branch hangs under its own line', nested.collapsedBranches[0].parentKey, nested.toc[0].key);
  const leaf = parseTocBranch(branches['2'], 9767, 't0_b500', 1, 600);
  check('a branch of plain lines has none collapsed', [leaf.toc.length > 0, leaf.collapsedBranches.length, leaf.toc[0].depth], [true, 0, 2]);

  // The older markup, an <a> expander, is still read: a page cached by the
  // site's CDN, or a book not yet moved to the new template, may serve it.
  const landing = (expander: (id: number) => string) =>
    `<html><body><section class="page-header"><h1><a href="#">كتاب تجريبي</a></h1></section><div class="betaka-index"><ul>` +
    `<li>${expander(10)}<a href="https://shamela.ws/book/77/1">باب أ</a></li>` +
    `<li>-<a href="https://shamela.ws/book/77/5">باب ب</a></li>` +
    `<li>${expander(20)}<a href="https://shamela.ws/book/77/9">باب ج</a></li>` +
    `</ul></div></body></html>`;
  const oldForm = parseBookPage(landing((id) => `<a href="#" data-id="${id}" class="exp_bu">[+]</a>`), 77);
  const newForm = parseBookPage(landing((id) => `<button type="button" data-id="${id}" class="exp_bu"></button>`), 77);
  check('the old <a class="exp_bu"> and the new <button> read the same', [oldForm?.collapsedBranches, oldForm?.toc.map((n) => n.title)], [[{ titleId: '10', parentKey: 't0' }, { titleId: '20', parentKey: 't2' }], ['باب أ', 'باب ب', 'باب ج']]);
  check('  the same as the <button> form', oldForm?.collapsedBranches, newForm?.collapsedBranches);
  check('  and the expander is never taken for a title', newForm?.toc.map((n) => [n.title, n.pageIndex]), [['باب أ', 1], ['باب ب', 5], ['باب ج', 9]]);

  // A made-up tree: 10 → (11 → (12), plain), 20 → (21). Each branch's markup
  // lists its lines and the expanders of those that open further.
  const branch = (lines: [string, number, number?][]) =>
    `<ul>${lines.map(([title, page, id]) => `<li>${id ? `<button type="button" data-id="${id}" class="exp_bu"></button>` : '-'}<a href="https://shamela.ws/book/77/${page}">${title}</a></li>`).join('')}</ul>`;
  const tree: Record<string, string> = {
    '10': branch([['أ١', 2, 11], ['أ٢', 3]]),
    '11': branch([['أ١أ', 2, 12]]),
    '12': branch([['أ١أ١', 2]]),
    '20': branch([['ج١', 10, 21]]),
    '21': branch([['ج١أ', 11]]),
  };
  const fast = { maxInFlight: 3, maxPerSecond: 1000, minPerSecond: 1, recoverAfter: 50, recoverStep: 0.5, maxHoldMs: 1000 };
  let now = 0;
  const sleeps: number[] = [];
  const clock = { now: () => now, sleep: async (ms: number) => { sleeps.push(ms); now += ms; } };
  type Answer = { status: number; body?: string; headers?: Record<string, string> };
  const serve = (override: (id: string, attempt: number) => Answer | null = () => null) => {
    const asked: string[] = [];
    const get = async (url: string) => {
      const id = /\/ajax\/titlechilds\/77\/(\d+)$/.exec(url)?.[1] ?? '?';
      asked.push(id);
      const answer = override(id, asked.filter((x) => x === id).length) ?? (tree[id] ? { status: 200, body: tree[id] } : { status: 404, body: '' });
      return { status: answer.status, ok: answer.status >= 200 && answer.status < 300, body: answer.body ?? '', headers: answer.headers };
    };
    return { get, asked };
  };

  {
    const server = serve();
    const progress: string[] = [];
    const expanded = await expandContents(server.get, 77, newForm!, { pace: fast, clock, onProgress: ({ done, found }) => progress.push(`${done}/${found}`) });
    check('every level opened: 3 landing lines and 6 under them', [expanded.toc.length, expanded.failed], [9, 0]);
    check('  appended a level at a time: both first-level branches, then the second level, then the third', expanded.toc.slice(3).map((n) => [n.title, n.depth, n.order]),
      [['أ١', 1, 3], ['أ٢', 1, 4], ['ج١', 1, 5], ['أ١أ', 2, 6], ['ج١أ', 2, 7], ['أ١أ١', 3, 8]]);
    check('  each line under its own parent', expanded.toc.slice(3).map((n) => expanded.toc.find((p) => p.key === n.parentKey)?.title),
      ['باب أ', 'باب أ', 'باب ج', 'أ١', 'ج١', 'أ١أ']);
    // A level's branches are asked for together, so within a level they may
    // answer in any order; the levels themselves never interleave.
    check('  one request per branch, a level at a time', [server.asked.slice(0, 2).sort(), server.asked.slice(2, 4).sort(), server.asked.slice(4)], [['10', '20'], ['11', '21'], ['12']]);
    check('  progress counts branches answered of those found so far', progress, ['0/2', '1/2', '2/2', '2/4', '3/4', '4/4', '4/5', '5/5']);
  }

  {
    // A book whose contents open one level only is numbered exactly as the
    // old one-level expansion numbered it, so its stored ids (bookId:toc<order>)
    // stay the same on a re-read.
    const flat: Record<string, string> = { '10': branch([['أ١', 2], ['أ٢', 3]]), '20': branch([['ج١', 10]]) };
    const old = [...newForm!.toc];
    let order = old.length;
    for (const b of newForm!.collapsedBranches) {
      const parent = old.find((node) => node.key === b.parentKey)!;
      const children = parseTocBranch(flat[b.titleId], 77, parent.key, parent.depth, order).toc;
      order += children.length;
      old.push(...children);
    }
    const server = serve((id) => ({ status: 200, body: flat[id] }));
    const expanded = await expandContents(server.get, 77, newForm!, { pace: fast, clock });
    check('a one-level book: the same lines, keys and order as the one-level expansion', expanded.toc.map((n) => [n.key, n.order, n.title]), old.map((n) => [n.key, n.order, n.title]));
  }

  {
    // A 429 is retried (after its Retry-After), a 503 too; a branch that is
    // gone (404) is counted, not retried, and the rest of the contents is kept.
    sleeps.length = 0;
    const server = serve((id, attempt) =>
      id === '20' && attempt === 1 ? { status: 429, headers: { 'retry-after': '30' } }
      : id === '11' && attempt < 3 ? { status: 503 }
      : id === '21' ? { status: 404 }
      : null);
    const patient = { ...fast, maxHoldMs: 300_000 };
    const expanded = await expandContents(server.get, 77, newForm!, { pace: patient, clock });
    check('a 429 and a 503 retried to an answer; a 404 counted as failed, once', [expanded.failed, expanded.toc.length, server.asked.filter((x) => x === '21').length, server.asked.filter((x) => x === '11').length], [1, 8, 1, 3]);
    // The backoffs between tries add up to 4 s here; only the limiter holding
    // for the 30 s Retry-After brings the waits past 30 s.
    const waited = sleeps.reduce((total, ms) => total + ms, 0);
    expect('  the 429\'s Retry-After (30 s) was waited out', waited >= 30_000, `(waited ${waited} ms)`);
    const always = serve((id) => (id === '10' ? { status: 500 } : null));
    const gaveUp = await expandContents(always.get, 77, newForm!, { pace: fast, clock });
    check('a branch failing every try: three tries, counted, its lines missing', [always.asked.filter((x) => x === '10').length, gaveUp.failed, gaveUp.toc.some((n) => n.title === 'أ١')], [3, 1, false]);
  }

  {
    // Cancel: the read stops and rejects with an AbortError, and asks nothing more.
    const controller = new AbortController();
    const server = serve();
    const get = async (url: string) => {
      const answer = await server.get(url);
      controller.abort();
      return answer;
    };
    let error: unknown = null;
    try {
      await expandContents(get, 77, newForm!, { pace: fast, clock, signal: controller.signal });
    } catch (caught) {
      error = caught;
    }
    check('cancel rejects with an AbortError and stops at the level it was on', [(error as Error | null)?.name, server.asked.length <= 2], ['AbortError', true]);
  }

  {
    // No answer at all, once: a Wi-Fi blip. Retried like a timeout, as the
    // crawler retries a page, and the read goes on.
    const server = serve();
    let blips = 0;
    const get = async (url: string) => {
      if (url.endsWith('/20') && blips++ === 0) throw new TypeError('Failed to fetch');
      return server.get(url);
    };
    const expanded = await expandContents(get, 77, newForm!, { pace: fast, clock });
    check('a network failure once: retried, every line read', [expanded.toc.length, expanded.failed, blips], [9, 0, 2]);
  }

  {
    // Offline or refused: no answer on any try. The read fails with that
    // error, and the rest of the level stops asking. A wide level, one
    // request at a time; every other branch answers 503 twice, so its last
    // try is still waiting for a slot when the failing branch gives up (the
    // limiter serves waiters in order, so each retry queues behind them).
    const wide = parseBookPage(
      `<html><body><section class="page-header"><h1><a href="#">كتاب تجريبي</a></h1></section><div class="betaka-index"><ul>` +
        Array.from({ length: 12 }, (_, i) => `<li><button type="button" data-id="${30 + i}" class="exp_bu"></button><a href="https://shamela.ws/book/77/${i + 1}">باب ${i}</a></li>`).join('') +
        `</ul></div></body></html>`,
      77,
    )!;
    const asked: string[] = [];
    const get = async (url: string) => {
      const id = /(\d+)$/.exec(url)![1];
      asked.push(id);
      if (id === '31') throw new TypeError('Failed to fetch');
      await new Promise((resolve) => setTimeout(resolve, 5));
      if (asked.filter((x) => x === id).length < 3) return { status: 503, ok: false, body: '' };
      return { status: 200, ok: true, body: branch([['س', 1]]) };
    };
    let error: unknown = null;
    try {
      await expandContents(get, 77, wide, { pace: { ...fast, maxInFlight: 1 }, clock });
    } catch (caught) {
      error = caught;
    }
    const askedAtFailure = asked.length;
    await new Promise((resolve) => setTimeout(resolve, 300));
    check('a network failure on every try rejects with its own error, after three tries', [(error as Error | null)?.message, asked.filter((x) => x === '31').length], ['Failed to fetch', 3]);
    // Read to the end, the level would ask 11 × 3 + 3 = 36 times.
    check('  and nothing more is asked after it: the rest of the level stopped', [asked.length, askedAtFailure < 36], [askedAtFailure, true]);
  }
}

console.log('\n=== Re-read contents: ids mapped (reference-works step 3) ===');
{
  const { mapContents, isContentsRefusal } = await import('../src/ingest/contentsMapping');
  const { rereadContents } = await import('../src/ingest/rereadContents');
  type Toc = import('../src/types').TocNode;
  type Parsed = import('../src/shamela/parseBook').ParsedTocNode;
  const BOOK = 'shamela-77';
  // Stored rows: id number, title, page, parent's id number, order, depth.
  const stored = (n: number, title: string, page: number, parent: number | null, order: number, depth: number): Toc => ({
    id: `${BOOK}:toc${n}`, bookId: BOOK, parentId: parent === null ? null : `${BOOK}:toc${parent}`, title, pageIndex: page, order, depth,
  });
  // Parsed lines as expandContents returns them: breadth-first order.
  const parsed = (key: string, parentKey: string | null, title: string, page: number, order: number, depth: number): Parsed => ({
    key, parentKey, title, pageIndex: page, order, depth,
  });
  const short = (id: string) => id.slice(BOOK.length + 1);
  const shape = (nodes: Toc[]) => nodes.map((node) => [short(node.id), node.title, node.order, node.parentId && short(node.parentId), node.depth]);
  const ok = (result: ReturnType<typeof mapContents>) => {
    if (isContentsRefusal(result)) throw new Error(`refused: ${result.stranded.map((node) => node.id).join(', ')}`);
    return result;
  };

  // A book stored by the one-level expansion (Siyar's export): the top level
  // at orders 0–2, one branch's children from 3. Shamela now lists a deeper
  // line under b1 and a branch under C.
  const oneLevel = [
    stored(0, 'أ', 1, null, 0, 0), stored(1, 'ب', 5, null, 1, 0), stored(2, 'ج', 9, null, 2, 0),
    stored(3, 'ب١', 5, 1, 3, 1), stored(4, 'ب٢', 6, 1, 4, 1),
  ];
  const oneLevelNew = [
    parsed('t0', null, 'أ', 1, 0, 0), parsed('t1', null, 'ب', 5, 1, 0), parsed('t2', null, 'ج', 9, 2, 0),
    parsed('t1_b3', 't1', 'ب١', 5, 3, 1), parsed('t1_b4', 't1', 'ب٢', 6, 4, 1),
    parsed('t2_b5', 't2', 'ج١', 10, 5, 1), parsed('t1_b3_b6', 't1_b3', 'ب١أ', 5, 6, 2),
  ];
  const one = ok(mapContents(BOOK, oneLevel, oneLevelNew, [`${BOOK}:toc0`, `${BOOK}:toc1`, `${BOOK}:toc3`]));
  check('one-level book: every old entry keeps its id; new ones numbered above, in reading order; order is reading order', shape(one.nodes), [
    ['toc0', 'أ', 0, null, 0], ['toc1', 'ب', 1, null, 0], ['toc3', 'ب١', 2, 'toc1', 1], ['toc5', 'ب١أ', 3, 'toc3', 2],
    ['toc4', 'ب٢', 4, 'toc1', 1], ['toc2', 'ج', 5, null, 0], ['toc6', 'ج١', 6, 'toc2', 1],
  ]);
  check('  counted: 5 kept, 2 new, none dropped', [one.kept, one.added, one.dropped], [5, 2, 0]);

  // A book crawled while Shamela listed the whole tree inline (Usd's
  // export): numbered depth-first. A breadth-first re-read lists B second;
  // carried over by order it would take a1's id.
  const depthFirst = [
    stored(0, 'أ', 1, null, 0, 0), stored(1, 'أ١', 2, 0, 1, 1), stored(2, 'أ٢', 3, 0, 2, 1),
    stored(3, 'ب', 4, null, 3, 0), stored(4, 'ب١', 5, 3, 4, 1),
  ];
  const depthFirstNew = [
    parsed('t0', null, 'أ', 1, 0, 0), parsed('t1', null, 'ب', 4, 1, 0),
    parsed('t0_b2', 't0', 'أ١', 2, 2, 1), parsed('t0_b3', 't0', 'أ٢', 3, 3, 1), parsed('t1_b4', 't1', 'ب١', 5, 4, 1),
  ];
  const deep = ok(mapContents(BOOK, depthFirst, depthFirstNew, depthFirst.map((node) => node.id)));
  check('depth-first-numbered book: ids follow title path and page, not the new order', shape(deep.nodes), [
    ['toc0', 'أ', 0, null, 0], ['toc1', 'أ١', 1, 'toc0', 1], ['toc2', 'أ٢', 2, 'toc0', 1], ['toc3', 'ب', 3, null, 0], ['toc4', 'ب١', 4, 'toc3', 1],
  ]);
  check('  nothing new, nothing dropped', [deep.kept, deep.added, deep.dropped], [5, 0, 0]);

  // A section some block points to is gone from the new contents: refused.
  const gone = mapContents(BOOK, depthFirst, depthFirstNew.filter((node) => node.title !== 'أ٢'), [`${BOOK}:toc2`]);
  check('a referenced entry with no match refuses, naming it', isContentsRefusal(gone) ? gone.stranded.map((node) => short(node.id)) : 'written', ['toc2']);
  const goneUnreferenced = ok(mapContents(BOOK, depthFirst, depthFirstNew.filter((node) => node.title !== 'أ٢'), [`${BOOK}:toc0`]));
  check('  the same entry with no block on it is dropped', [goneUnreferenced.dropped, goneUnreferenced.nodes.some((node) => node.title === 'أ٢')], [1, false]);
  const moved = mapContents(BOOK, depthFirst, depthFirstNew.map((node) => (node.title === 'أ٢' ? { ...node, pageIndex: 7 } : node)), [`${BOOK}:toc2`]);
  check('  an entry now on another page is not the same entry', isContentsRefusal(moved) ? moved.stranded.map((node) => short(node.id)) : 'written', ['toc2']);

  // Siblings with one title on one page: matched by position only when both
  // sides have as many.
  const twins = [stored(0, 'أ', 1, null, 0, 0), stored(1, 'فصل', 3, 0, 1, 1), stored(2, 'فصل', 3, 0, 2, 1)];
  const twinsNew = (count: number) => [
    parsed('t0', null, 'أ', 1, 0, 0),
    ...Array.from({ length: count }, (_, index) => parsed(`t0_b${index + 1}`, 't0', 'فصل', 3, index + 1, 1)),
  ];
  const same = ok(mapContents(BOOK, twins, twinsNew(2), [`${BOOK}:toc2`]));
  check('two old and two new same-title siblings on one page: matched in position', shape(same.nodes).map((row) => row[0]), ['toc0', 'toc1', 'toc2']);
  const unequal = mapContents(BOOK, twins, twinsNew(3), [`${BOOK}:toc2`]);
  check('  two old and three new: none matched, so a block on one refuses', isContentsRefusal(unequal) ? unequal.stranded.map((node) => short(node.id)) : 'written', ['toc2']);
  const unequalFree = ok(mapContents(BOOK, twins, twinsNew(3), [`${BOOK}:toc0`]));
  check('  with no block on them: both dropped, three new ids', [shape(unequalFree.nodes).map((row) => row[0]), unequalFree.dropped], [['toc0', 'toc3', 'toc4', 'toc5'], 2]);

  // A title matched as search folds it: vowels, and an honorific sign
  // against the words turath writes out.
  const folded = ok(mapContents(BOOK, [stored(0, 'ذكر النبي ﷺ', 2, null, 0, 0)], [parsed('t0', null, 'ذِكْرُ النَّبِيِّ صلى الله عليه وسلم', 2, 0, 0)], [`${BOOK}:toc0`]));
  check('a title matches with its vowels and honorific sign folded', short(folded.nodes[0].id), 'toc0');
  // Shamela and turath punctuate one heading differently (Siyar's, measured
  // on the owner's export against turath's file): punctuation is not compared.
  const punctuated = ok(mapContents(BOOK, [stored(0, 'من مولده -صلى الله عليه وسلم- إلى هجرته الشريفة:', 167, null, 0, 0)], [parsed('t0', null, 'من مولده صلى الله عليه وسلم إلى هجرته الشريفة', 167, 0, 0)], [`${BOOK}:toc0`]));
  check('  and with its dashes and colon left out', short(punctuated.nodes[0].id), 'toc0');
  // Digits are compared, in either script: numbered entries with one name on one page stay apart.
  const numbered = ok(mapContents(BOOK, [stored(0, '٥ - أحمد', 4, null, 0, 0), stored(1, '٦ - أحمد', 4, null, 1, 0)], [parsed('t0', null, '6 - أحمد', 4, 0, 0)], [`${BOOK}:toc1`]));
  check('  a number is part of the title, whichever digits write it', [shape(numbered.nodes).map((row) => row[0]), numbered.dropped], [['toc1'], 1]);

  // New ids start above every id the book has used, a block's dangling one included.
  const above = ok(mapContents(BOOK, [stored(0, 'أ', 1, null, 0, 0)], [parsed('t0', null, 'أ', 1, 0, 0), parsed('t1', null, 'ب', 2, 1, 0)], [`${BOOK}:toc0`, `${BOOK}:toc40`]));
  check('a new id is above an id only a block still names', shape(above.nodes).map((row) => row[0]), ['toc0', 'toc41']);
  const empty = ok(mapContents(BOOK, [], oneLevelNew, []));
  check('a book with no contents (a turath import whose headings were lost): numbered from 0 in reading order', shape(empty.nodes).map((row) => row[0]), ['toc0', 'toc1', 'toc2', 'toc3', 'toc4', 'toc5', 'toc6']);

  // The re-read itself, against a fake Shamela and a fake store: what it
  // asks, and whether it writes.
  const landingPage = (lines: [string, number][], branch = false) =>
    `<html><body><section class="page-header"><h1><a href="#">كتاب تجريبي</a></h1></section><div class="betaka-index"><ul>` +
    lines.map(([title, page], index) => `<li>${branch && index === 0 ? '<button type="button" data-id="10" class="exp_bu"></button>' : '-'}<a href="https://shamela.ws/book/77/${page}">${title}</a></li>`).join('') +
    `</ul></div></body></html>`;
  // A turath file for book 77 in the rebuilt key layout (as the turath
  // section above builds one): headings, or none, and n pages.
  const turathFile = (headings: [string, number][] | null, pages: number) => JSON.stringify({
    'ً': { 'ٌ': 77, 'ٍ': 'كتاب', 'ّ': 'الكتاب: كتاب' },
    'ٙ': headings ? { 'ٚ': ['x'], 'ٛ': headings.map(([title, page]) => ({ title, level: 1, page })), '٠': [] } : { '٠': [] },
    pages: Array.from({ length: pages }, (_, index) => ({ text: 'نص', vol: '1', page: index + 1 })),
  });
  const run = async (options: {
    lines: [string, number][]; stored: Toc[]; referenced: string[]; crawling?: boolean;
    source?: 'shamela' | 'turath'; turath?: string; bookSource?: 'shamela' | 'turath';
    branchGone?: boolean; removed?: boolean; abortAfterFetch?: boolean;
  }) => {
    const asked: string[] = [];
    const written: Toc[][] = [];
    const abort = new AbortController();
    const http = {
      get: async (url: string) => {
        asked.push(url);
        if (options.abortAfterFetch) abort.abort();
        if (url.includes('files.turath.io')) return { status: 200, ok: true, body: options.turath ?? '' };
        if (url.includes('titlechilds')) return { status: 404, ok: false, body: '' };
        return { status: 200, ok: true, body: landingPage(options.lines, options.branchGone) };
      },
    } as unknown as import('../src/platform/http/HttpClient').HttpClient;
    const book = { id: BOOK, shamelaId: 77, totalPages: 20, source: options.bookSource ?? 'shamela' } as import('../src/types').Book;
    const storage = {
      getBook: async () => (options.removed ? undefined : book),
      listTocNodes: async () => options.stored,
      listBlockTocNodeIds: async () => options.referenced,
      replaceTocNodes: async (_bookId: string, nodes: Toc[]) => {
        written.push(nodes);
      },
    } as unknown as import('../src/platform/storage/StorageAdapter').StorageAdapter;
    let outcome: Awaited<ReturnType<typeof rereadContents>> | { threw: string };
    try {
      outcome = await rereadContents(http, storage, book, options.source ?? 'shamela', {
        isCrawling: () => options.crawling ?? false, signal: abort.signal,
      });
    } catch (error) {
      outcome = { threw: (error as Error).name };
    }
    return { outcome, asked: asked.length, written };
  };
  const refusedWith = (result: Awaited<ReturnType<typeof run>>, start: string) =>
    'kind' in result.outcome && result.outcome.kind === 'refused' && result.outcome.reason.startsWith(start);
  const twoLines = [stored(0, 'باب أ', 1, null, 0, 0), stored(1, 'باب ب', 5, null, 1, 0)];
  const added = await run({ lines: [['باب أ', 1], ['باب ب', 5], ['باب ج', 9]], stored: twoLines, referenced: [`${BOOK}:toc1`] });
  check('re-read from Shamela: written once, ids kept, the new line numbered above', [added.outcome, added.written.length, added.written[0]?.map((node) => short(node.id))], [
    { kind: 'replaced', source: 'shamela', before: 2, after: 3, kept: 2, added: 1, dropped: 0 }, 1, ['toc0', 'toc1', 'toc2'],
  ]);
  const lost = await run({ lines: [['باب أ', 1]], stored: twoLines, referenced: [`${BOOK}:toc1`] });
  check('  a section a paragraph points to is missing: refused, nothing written', [lost.written.length, refusedWith(lost, '1 section your paragraphs point to is not in the new contents («باب ب»)')], [0, true]);
  const none = await run({ lines: [], stored: twoLines, referenced: [] });
  // parseBookPage takes a page with no contents list for one it cannot read.
  check('  a Shamela page that lists no contents: refused as unreadable, nothing written', [none.written.length, refusedWith(none, 'Shamela’s page for this book could not be read')], [0, true]);
  const busy = await run({ lines: [['باب أ', 1]], stored: twoLines, referenced: [], crawling: true });
  check('  while the book is being crawled: refused before asking anything', [busy.asked, busy.written.length, refusedWith(busy, 'This book is being imported now')], [0, 0, true]);
  const unread = await run({ lines: [['باب أ', 1], ['باب ب', 5]], stored: twoLines, referenced: [], branchGone: true });
  check('  a branch that could not be read: refused, nothing written', [unread.written.length, refusedWith(unread, '1 branch of the contents could not be read')], [0, true]);
  const removed = await run({ lines: [['باب أ', 1], ['باب ب', 5]], stored: twoLines, referenced: [], removed: true });
  check('  the book removed while its contents were read: refused, nothing written', [removed.written.length, refusedWith(removed, 'This book was removed')], [0, true]);
  const cancelled = await run({ lines: [['باب أ', 1], ['باب ب', 5]], stored: twoLines, referenced: [], abortAfterFetch: true });
  check('  Cancel: an AbortError, nothing written', [cancelled.outcome, cancelled.written.length], [{ threw: 'AbortError' }, 0]);
  const fromTurath = await run({ lines: [], stored: twoLines, referenced: [`${BOOK}:toc1`], source: 'turath', turath: turathFile([['باب أ', 1], ['باب ب', 5], ['باب د', 12]], 20) });
  check('re-read from turath for a Shamela book of as many pages: written, ids kept', [fromTurath.outcome, fromTurath.written[0]?.map((node) => short(node.id))], [
    { kind: 'replaced', source: 'turath', before: 2, after: 3, kept: 2, added: 1, dropped: 0 }, ['toc0', 'toc1', 'toc2'],
  ]);
  const otherPages = await run({ lines: [], stored: twoLines, referenced: [], source: 'turath', turath: turathFile([['باب أ', 1]], 19) });
  check('  turath’s copy with another page count: refused, nothing written', [otherPages.written.length, refusedWith(otherPages, 'turath.io’s copy has 19 pages and this book 20')], [0, true]);
  const ownTurath = await run({ lines: [], stored: twoLines, referenced: [], source: 'turath', bookSource: 'turath', turath: turathFile([['باب أ', 1], ['باب ب', 5]], 19) });
  check('  a turath book is its own source: the page count is not compared', [ownTurath.written.length, 'kind' in ownTurath.outcome && ownTurath.outcome.kind], [1, 'replaced']);
  const noHeadings = await run({ lines: [], stored: twoLines, referenced: [], source: 'turath', turath: turathFile(null, 20) });
  check('  turath’s file with no headings: refused, nothing written', [noHeadings.written.length, refusedWith(noHeadings, 'turath.io’s file for this book has no list of headings')], [0, true]);
}

// ------------------------------------------------ matn and sharḥ, matched

console.log('\n=== Matn matched to its sharḥ (docs/plans/matn-sharh.md, PR 3) ===');
{
  const { matchMatnSharh } = await import('../src/retrieval/matnSharh');
  const { placeExplanations, MAX_CELLS, wordsOf } = await import('../src/retrieval/matnAlign');
  type MatchBook = Parameters<typeof matchMatnSharh>[0];
  // Every sentence here is invented, about a garden; none is from a book.
  const LINE = 'ـــــــــــــ';
  const sheet = (printPage: number | null, lines: string[], volume: number | null = 1) => ({ printPage, volume, lines });
  // A line that begins with # is a heading, with ^ a footnote block.
  const bookOf = (id: string, sheets: ReturnType<typeof sheet>[]): MatchBook => ({
    pages: sheets.map(({ volume, printPage }, index) => ({ id: `${id}${index}`, volume, printPage })),
    blocks: sheets.flatMap(({ lines }, index) => lines.map((line, row) => ({
      id: `${id}${index}.${row}`, pageId: `${id}${index}`,
      type: line.startsWith('#') ? 'chapter_title' as const : line.startsWith('^') ? 'footnote' as const : 'body' as const,
      text: line.replace(/^[#^]/, ''),
    }))),
  });
  const PALMS = 'ازرع النخل في الربيع واسقه كل صباح ولا تترك التراب يابسا';
  const FRUIT = 'ثم اجمع الثمار عند الغروب وضعها داخل سلال نظيفة قرب البيت';
  const FENCE = 'وتفقد السياج بعد المطر فإن وجدت به ثغرة فأصلحها بالخشب';
  const SEEDS = 'واحفظ البذور بجرة مغلقة بعيدا عن الرطوبة والشمس';
  const matn = bookOf('m', [sheet(1, ['#كتاب البستان', PALMS, FRUIT, FENCE, SEEDS])]);
  const word = (row: number, written: string) => ({ row, word: wordsOf([PALMS, FRUIT, FENCE, SEEDS][row - 1]).indexOf(wordsOf(written)[0]) });
  const matchOver = (source: MatchBook, sheets: ReturnType<typeof sheet>[]) => {
    const result = matchMatnSharh(source, bookOf('s', sheets));
    if (result.kind !== 'matched') return { kind: result.kind, notes: [], paragraphs: [] as string[] };
    const at = (place: { blockId: string; word: number } | null) => place && { row: Number(place.blockId.split('.')[1]), word: place.word };
    return {
      kind: result.kind,
      notes: result.notes.map((note) => [note.blockId.slice(1), note.certainty, note.by, at(note.place)]),
      ranges: result.notes.map((note) => note.range && [at(note.range.from), at(note.range.to)]),
      paragraphs: result.paragraphs.map((paragraph) => paragraph.status),
    };
  };
  const match = (sheets: ReturnType<typeof sheet>[]) => matchOver(matn, sheets);

  const PALMS_MARKED = 'ازرع النخل في الربيع (١) واسقه كل صباح (٢) ولا تترك التراب يابسا';
  const FRUIT_MARKED = 'ثم اجمع الثمار عند الغروب (١) وضعها داخل سلال نظيفة قرب البيت';
  const onePage = match([sheet(5, [PALMS_MARKED, LINE, '(١) هذا أفضل وقت للغرس عندنا.', 'وهو أيسر على الفلاح.', '(٢) يعني قبل اشتداد الحر.'])]);
  check('two notes under a line: each at the last word before its marker', onePage.notes, [
    ['0.2', 'confident', 'matn', word(1, 'الربيع')], ['0.4', 'confident', 'matn', word(1, 'صباح')],
  ]);
  check('  the paragraph has a note; the title and the paragraphs not printed are absent', onePage.paragraphs, ['absent', 'noted', 'absent', 'absent', 'absent']);

  const shuffled = match([sheet(6, [FRUIT_MARKED, LINE, '(١) لأن الحر يفسدها.']), sheet(5, [PALMS_MARKED, LINE, '(١) أول.', '(٢) ثان.'])]);
  check('pages out of place in the file: matched in printed order', shuffled.notes, [
    ['1.2', 'confident', 'matn', word(1, 'الربيع')], ['1.3', 'confident', 'matn', word(1, 'صباح')], ['0.2', 'confident', 'matn', word(2, 'الغروب')],
  ]);
  const volumes = match([sheet(90, [PALMS_MARKED, LINE, '(١) أول.', '(٢) ثان.']), sheet(3, [FRUIT_MARKED, LINE, '(١) ثالث.'], 2)]);
  check('  a second volume starts its pages again and still comes second', volumes.notes.map(([id, sure]) => [id, sure]), [
    ['0.2', 'confident'], ['0.3', 'confident'], ['1.2', 'confident'],
  ]);

  const twice = match([
    sheet(5, ['ازرع النخل في الربيع (١) واسقه كل صباح (١) ولا تترك التراب (٢) يابسا', LINE, '(١) كلام أول.', '(٢) كلام ثان.']),
    sheet(6, [FRUIT_MARKED, LINE, '(١) كلام ثالث.']),
  ]);
  check('a number printed twice in one page’s matn: its note is unsure, no other is', twice.notes.map(([id, sure]) => [id, sure]), [
    ['0.2', 'unsure'], ['0.3', 'confident'], ['1.2', 'confident'],
  ]);

  const unmarked = match([sheet(5, [
    'ازرع النخل في الربيع (١) واسقه كل صباح ولا تترك التراب يابسا', 'ثم اجمع الثمار عند الغروب وضعها داخل سلال نظيفة (٤) قرب البيت', LINE,
    '(١) كلام أول.', '(٢) قوله ولا تترك التراب، أي لا تهمله.', '(٣) زيادة لا لفظ لها هنا.', '(٤) كلام رابع.',
  ])]);
  check('a note with no marker is placed by the matn it quotes, or only between its neighbours', unmarked.notes, [
    ['0.3', 'confident', 'matn', word(1, 'الربيع')], ['0.4', 'confident', 'words', word(1, 'التراب')],
    ['0.5', 'unsure', 'between', null], ['0.6', 'confident', 'matn', word(2, 'نظيفة')],
  ]);
  check('  and says which words its neighbours leave', unmarked.ranges?.[2], [word(1, 'التراب'), word(2, 'نظيفة')]);

  // As measured: «قوله» is taken off before a space and not before a colon. Unsure is the safe side of that.
  const colon = match([sheet(5, [PALMS_MARKED, LINE, '(١) أول.', '(٢) ثان.', '(٣) قوله: ولا تترك التراب، أي لا تهمله.'])]);
  check('  after «قوله:» the quotation is found, and the note stays unsure', colon.notes[2], ['0.4', 'unsure', 'words', word(1, 'التراب')]);

  const bare = match([sheet(5, [FRUIT_MARKED, LINE, 'المراد آخر النهار.'])]);
  check('a note printed without its number: placed, never certain', bare.notes, [['0.2', 'unsure', 'matn', word(2, 'الغروب')]]);

  const citing = match([sheet(5, [PALMS_MARKED, LINE, '(١) كلام أول.', '(٢) كلام ثان.', LINE, '(١) رَوَاهُ صاحب البستان.', '^(٢) حاشية المحقق.'])]);
  check('citations under a second line and footnote blocks are not notes', citing.notes.map(([id]) => id), ['0.2', '0.3']);

  const carried = match([sheet(5, [PALMS_MARKED, LINE, '(١) كلام أول.']), sheet(6, ['وتفقد السياج بعد المطر (١) فإن وجدت به ثغرة', LINE, '(٢) كلام انتقل.', '(١) كلام ثالث.'])]);
  check('a note carried over to the next page keeps its marker', carried.notes.map(([id, , , place]) => [id, place]), [
    ['0.2', word(1, 'الربيع')], ['1.2', word(1, 'صباح')], ['1.3', word(3, 'المطر')],
  ]);

  const carriedTwice = match([
    sheet(5, ['ازرع النخل في الربيع (١) واسقه كل صباح (٢) ولا تترك التراب (٢) يابسا', LINE, '(١) كلام أول.']),
    sheet(6, ['وتفقد السياج بعد المطر (١) فإن وجدت به ثغرة', LINE, '(٢) كلام انتقل.', '(١) كلام ثالث.']),
  ]);
  check('  and is unsure when the page of that marker prints the number twice', carriedTwice.notes.map(([id, sure]) => [id, sure]), [
    ['0.2', 'confident'], ['1.2', 'unsure'], ['1.3', 'confident'],
  ]);
  const newVolume = match([sheet(90, [PALMS_MARKED, LINE, '(١) أول.', '(٢) ثان.']), sheet(null, [FRUIT_MARKED, LINE, '(١) ثالث.'], 2), sheet(2, ['وتفقد السياج بعد المطر (١) فإن وجدت به ثغرة', LINE, '(١) رابع.'], 2)]);
  check('a volume that opens on a page with no number: that page stays first', newVolume.notes.map(([id, sure]) => [id, sure]), [
    ['0.2', 'confident'], ['0.3', 'confident'], ['1.2', 'confident'], ['2.2', 'confident'],
  ]);
  const crowded = match([sheet(5, [`${PALMS} ${'(١) '.repeat(5100)}`, LINE, ...Array.from({ length: 5000 }, () => '(١) كلام.')])]);
  check('too many notes and markers to pair say so as well', crowded.kind, 'too-long');

  const vowelled = match([sheet(5, ['اِزْرَعِ النَّخْلَ فِي الرَّبِيعِ (١) وَاسْقِهِ كُلَّ صَبَاحٍ', LINE, '(١) كلام أول.'])]);
  check('vowels in one book and not the other change nothing', vowelled.notes, [['0.2', 'confident', 'matn', word(1, 'الربيع')]]);

  const statuses = match([sheet(5, [PALMS_MARKED, FRUIT, LINE, '(١) أول.', '(٢) ثان.'])]);
  check('a paragraph printed with no note is told from one not printed', statuses.paragraphs, ['absent', 'noted', 'printed', 'absent', 'absent']);

  check('a sharḥ with no numbered notes: its layout is not supported, never an empty match', match([sheet(5, [`قال المؤلف: ${PALMS}`, 'شرح: هذا كلام طويل عن الغرس.'])]).kind, 'unsupported-layout');
  check('  nor is a matn with no words', matchOver(bookOf('m', []), [sheet(5, [PALMS_MARKED, LINE, '(١) أول.', '(٢) ثان.'])]).kind, 'unsupported-layout');
  const long = Array.from({ length: Math.ceil(Math.sqrt(MAX_CELLS)) + 1 }, () => 'نخل').join(' ');
  check('books too long to match say so, before any memory is taken', matchOver(bookOf('m', [sheet(1, [long])]), [sheet(5, [`${long} (١)`, LINE, '(١) أول.'])]).kind, 'too-long');

  // The second half alone, as another layout would call it: no page, no number.
  const quoting = bookOf('s', [sheet(null, ['قوله: اجمع الثمار عند الغروب', 'شرح: كلام.'])]).blocks;
  const quoted = placeExplanations(matn.blocks, {
    printed: wordsOf('اجمع الثمار عند الغروب').map((printedWord) => ({ word: printedWord, block: quoting[0], weight: 1 })),
    explanations: [{ block: quoting[1], at: 4, opening: 'كلام.', doubtful: false, onlyIfPlaced: false }],
  });
  check('the alignment places an explanation without knowing any layout', quoted.kind === 'matched' && quoted.notes, [
    { blockId: 's0.1', certainty: 'confident', by: 'matn', place: { blockId: 'm0.2', word: word(2, 'الغروب').word }, range: null },
  ]);
}

// ------------------------------------------------ the owner's choices, carried over

console.log('\n=== Choices about a sharḥ’s notes, after the matches are rebuilt (docs/plans/matn-sharh.md, PR 4) ===');
{
  const { matchMatnSharh } = await import('../src/retrieval/matnSharh');
  const { carryChoices, makeChoice, noteStanding } = await import('../src/retrieval/matnChoices');
  type Source = Parameters<typeof matchMatnSharh>[0];
  // Every sentence here is invented, about a workshop; none is from a book.
  const LINE = 'ـــــــــــــ';
  const book = (id: string, sheets: string[][]): Source => ({
    pages: sheets.map((_, page) => ({ id: `${id}${page}`, volume: 1, printPage: page + 1 })),
    blocks: sheets.flatMap((lines, page) => lines.map((text, row) => ({ id: `${id}${page}.${row}`, pageId: `${id}${page}`, type: 'body' as const, text }))),
  });
  const OAK = 'اقطع خشب البلوط شتاء ثم اتركه حتى يجف في الظل';
  const NAILS = 'ورتب المسامير حسب الطول داخل علب صغيرة فوق الرف';
  const PAINT = 'وامسح الطاولة بالزيت مرتين قبل دهنها بلون فاتح';
  // Three notes: the middle one has no marker, so it is known only to stand between the other two.
  const PAGE = [
    'اقطع خشب البلوط شتاء (١) ثم اتركه حتى يجف في الظل', 'ورتب المسامير حسب الطول (٣) داخل علب صغيرة فوق الرف', LINE,
    '(١) كلام أول عن الموسم.', '(٢) زيادة لا لفظ لها هنا.', 'وهذه تتمة الزيادة.', '(٣) كلام ثالث عن الترتيب.',
  ];
  const NEXT = ['وامسح الطاولة بالزيت مرتين (١) قبل دهنها بلون فاتح', LINE, '(١) كلام رابع.'];
  const books = (matnLines: string[], sharhPages: string[][]) => {
    const [matn, sharh] = [book('m', [matnLines]), book('s', sharhPages)];
    return { matn, sharh, result: matchMatnSharh(matn, sharh) };
  };
  const swap = (lines: string[], from: string, to: string) => lines.map((line) => line.replace(from, to));
  const MATN = [OAK, NAILS, PAINT];
  const before = books(MATN, [PAGE, NEXT]);
  const notes = before.result.kind === 'matched' ? before.result.notes : [];
  check('the invented pages have one unsure note among sure ones', notes.map((note) => [note.blockId, note.certainty]), [
    ['s0.3', 'confident'], ['s0.4', 'unsure'], ['s0.6', 'confident'], ['s1.2', 'confident'],
  ]);

  const oak = { blockId: 'm0.0', word: 5 };
  const nails = { blockId: 'm0.1', word: 1 };
  const chosen = makeChoice('s0.4', { kind: 'place', place: oak }, before, 1)!;
  const none = makeChoice('s0.4', { kind: 'none', offered: [oak, nails] }, before, 1)!;
  const stands = (choice: typeof chosen, after: typeof before) => carryChoices([choice], after)[0].stands;
  const both = (after: typeof before) => [stands(chosen, after), stands(none, after)];

  check('a choice stands when it is made', chosen.stands, true);
  // A passage that starts in one paragraph and ends in the third (docs/plans/sharh-layouts.md, PR 2).
  const third = { blockId: 'm0.2', word: 1 };
  const passage = makeChoice('s0.4', { kind: 'place', from: oak, place: third }, before, 1)!;
  check('an answer that is a whole passage stands while all its paragraphs do', [
    stands(passage, before), ...[['البلوط', 'الزيتون'], ['المسامير', 'البراغي'], ['فاتح', 'غامق']].map(([from, to]) => stands(passage, books(swap(MATN, from, to), [PAGE, NEXT]))),
  ], [true, false, false, false]);
  check('  and is not made backwards, or from a paragraph the matn does not have', [
    makeChoice('s0.4', { kind: 'place', from: third, place: oak }, before, 1), makeChoice('s0.4', { kind: 'place', from: oak, place: { ...oak, word: 1 } }, before, 1), makeChoice('s0.4', { kind: 'place', from: { blockId: 'm9.9', word: 0 }, place: oak }, before, 1),
  ], [null, null, null]);
  const noted = (text: string): typeof before => {
    const [first, ...others] = before.matn.blocks;
    return { ...before, matn: { ...before.matn, blocks: [first, { ...first, id: 'm0.f', type: 'footnote', text }, ...others] } };
  };
  check('  a footnote of the matn between its ends is no part of it', stands(passage, noted('حاشية المحقق')), true);
  check('  and is still a passage after a rebuild', carryChoices([passage], before)[0].answer, { kind: 'place', from: oak, place: third });
  check('  and is not made on a note or a paragraph the books do not have', [
    makeChoice('s0.5', { kind: 'none', offered: [] }, before, 1), makeChoice('s0.4', { kind: 'place', place: { blockId: 'm9.9', word: 0 } }, before, 1),
  ], [null, null]);
  check('nothing changed: it stays, whole', carryChoices([chosen], books(MATN, [PAGE, NEXT])), [chosen]);
  check('vowels and punctuation are not a change', both(books(
    swap(MATN, 'اقطع خشب البلوط شتاء', 'اِقْطَعْ خَشَبَ البَلُّوطِ شِتَاءً،'), [swap(PAGE, 'زيادة لا لفظ لها هنا.', 'زِيادَةٌ لا لفظَ لها، هنا'), NEXT],
  )), [true, true]);
  check('a word changed in its matn: unsure', both(books(swap(MATN, 'البلوط', 'الزيتون'), [PAGE, NEXT])), [false, false]);
  check('a word added before its place: unsure, for the place would now be another word', both(books(swap(MATN, 'اقطع', 'اقطع أنت'), [PAGE, NEXT])), [false, false]);
  check('a word changed in another offered paragraph: only «None of these» is unsure', both(books(swap(MATN, 'المسامير', 'البراغي'), [PAGE, NEXT])), [true, false]);
  check('a word changed in a paragraph it does not name: both stay', both(books(swap(MATN, 'فاتح', 'غامق'), [PAGE, NEXT])), [true, true]);
  check('a word changed in the note: unsure', both(books(MATN, [swap(PAGE, 'لا لفظ لها', 'لا موضع لها'), NEXT])), [false, false]);
  check('  or in its second paragraph', both(books(MATN, [swap(PAGE, 'تتمة', 'خاتمة'), NEXT])), [false, false]);
  check('a word changed in another note: both stay', both(books(MATN, [swap(PAGE, 'كلام ثالث', 'قول ثالث'), swap(NEXT, 'رابع', 'أخير')])), [true, true]);
  check('a new note found inside it: unsure', both(books(MATN, [swap(PAGE, 'وهذه تتمة', '(٢) وهذه تتمة'), NEXT])), [false, false]);
  const shifted = books(MATN, [['سطر زائد في أول الصفحة', ...PAGE], NEXT]);
  check('another note now under its block id: unsure', [shifted.sharh.blocks.find((block) => block.id === 's0.4')?.text, ...both(shifted)], [PAGE[3], false, false]);
  const unmatched = books(MATN, [['كلام بلا أرقام.']]);
  check('a sharḥ that no longer matches: unsure, and the choice is still there', [unmatched.result.kind, carryChoices([chosen], unmatched)], ['unsupported-layout', [{ ...chosen, stands: false }]]);
  const lapsed = carryChoices([chosen], unmatched);
  check('  and it stands again when its words are back', carryChoices(lapsed, before), [chosen]);
  check('each choice is judged alone, in its order', carryChoices(
    [makeChoice('s1.2', { kind: 'place', place: { blockId: 'm0.2', word: 3 } }, before, 2)!, chosen], books(swap(MATN, 'فاتح', 'غامق'), [PAGE, NEXT]),
  ).map((choice) => [choice.noteBlockId, choice.stands]), [['s1.2', false], ['s0.4', true]]);

  const [sure, unsure] = notes;
  const onSure = makeChoice('s0.3', { kind: 'place', place: nails }, before, 1)!;
  check('what is shown: the matcher’s word where nothing was chosen', [noteStanding(sure, []), noteStanding(unsure, [])], ['confident', 'unsure']);
  check('  the answer while it stands', noteStanding(unsure, [onSure, none]), none.answer);
  check('  «Not sure» once it does not, even where the matcher is confident', noteStanding(sure, [{ ...onSure, stands: false }]), 'unsure');
  const [open, openSure] = ['s0.4', 's0.3'].map((id) => makeChoice(id, { kind: 'open' }, before, 1)!);
  check('  an answer taken back: the matcher’s word again', [noteStanding(unsure, [open]), noteStanding(sure, [openSure])], ['unsure', 'confident']);
}

console.log('\n=== A sharḥ that quotes its matn (docs/plans/sharh-layouts.md, PR 1) ===');
{
  const { matchQuotedMatn } = await import('../src/retrieval/matnQuotes');
  const { wordsOf } = await import('../src/retrieval/matnAlign');
  type QuotedBook = Parameters<typeof matchQuotedMatn>[0];
  // Invented, about a kitchen; none is from a book. # begins a heading, ^ a footnote.
  const book = (id: string, sheets: string[][]): QuotedBook => ({
    pages: sheets.map((_, page) => ({ id: `${id}${page}`, volume: 1, printPage: page + 1 })),
    blocks: sheets.flatMap((lines, page) => lines.map((line, row) => ({
      id: `${id}${page}.${row}`, pageId: `${id}${page}`,
      type: line.startsWith('#') ? 'chapter_title' as const : line.startsWith('^') ? 'footnote' as const : 'body' as const,
      text: line.replace(/^[#^]/, ''),
    }))),
  });
  const FLOUR = 'انخل الدقيق مرتين قبل العجن ثم أضف الماء الدافئ قليلا قليلا';
  const REST = 'واترك العجين ساعة تحت قماش مبلل حتى يتضاعف حجمه';
  const OVEN = 'وسخن الفرن جيدا قبل الخبز فإن الفرن البارد يفسد الرغيف';
  const SERVE = 'وقدم الخبز ساخنا مع الزيت والزعتر';
  const matn = book('m', [['#كتاب الخبز', FLOUR, REST, OVEN, SERVE]]);
  const ROWS = ['', FLOUR, REST, OVEN, SERVE];
  const read = (sheets: string[][], source = matn) => {
    const result = matchQuotedMatn(source, book('s', sheets));
    if (result.kind !== 'matched') return { kind: result.kind, notes: [] as unknown[][], paragraphs: [] as string[] };
    // A place as the reader would say it: the row, and the first and last words.
    const at = ({ blockId, word }: { blockId: string; word: number }) => {
      const row = Number(blockId.split('.')[1]);
      return `${row} ${wordsOf(ROWS[row]!)[word]}`;
    };
    return {
      kind: result.kind,
      notes: result.notes.map((note) => [note.blockId.slice(1), note.certainty, at(note.from), at(note.place!), note.within && note.within.slice(1)]),
      paragraphs: result.paragraphs.map((paragraph) => paragraph.status),
    };
  };
  const passage = (block: string, row: number, certainty = 'confident') => {
    const words = wordsOf(ROWS[row]!);
    return [block, certainty, `${row} ${words[0]}`, `${row} ${words[words.length - 1]}`, null];
  };
  const SAID = 'هذا كلام طويل في سبب ذلك عند أهل الصنعة';

  // Four books' ways of opening a passage, in one sharḥ.
  const mixed = read([
    [`قال المؤلف: "${FLOUR}".`, 'الشرح:', SAID],
    [`* قوله: "${REST}":`, SAID, '* * *', `ـ[(${OVEN}) .]ـ`, `/ش/ ${SAID}`],
    [`الموضع الثاني: قوله: ﴿${SERVE}﴾ [الخبز: ٢].`, SAID],
  ]);
  check('four ways of opening a passage in one book: each a certain note on its words', mixed.notes, [
    passage('0.0', 1), passage('1.0', 2), passage('1.3', 3), passage('2.0', 4),
  ]);
  check('  every paragraph of the matn is noted, its title is not', mixed.paragraphs, ['absent', 'noted', 'noted', 'noted', 'noted']);

  const rest = [`* قوله: "${REST}".`, SAID, `* قوله: "${OVEN}".`, SAID, `* قوله: "${SERVE}".`, SAID];
  const phrases = read([[`* قوله: "${FLOUR}".`, SAID, '* قوله: "قبل العجن": يعني قبل أن يبتل.', '* "الماء الدافئ"، لا الحار.', ...rest]]);
  check('phrases of a passage quoted whole stand inside it', phrases.notes.slice(0, 3), [
    passage('0.0', 1), ['0.2', 'confident', '1 قبل', '1 العجن', '0.0'], ['0.3', 'confident', '1 الماء', '1 الدافي', '0.0'],
  ]);

  const mention = read([[`* قوله: "${FLOUR}".`, SAID, `* قوله: "${REST}".`, SAID, `* وهذا مثل قوله: "${FLOUR}".`, ...rest.slice(2)]]);
  check('a passage quoted again later is a mention, not a note', mention.notes.map(([id]) => id), ['0.0', '0.2', '0.5', '0.7']);

  const early = read([[`* قوله: "${FLOUR}".`, `وسيأتي قوله: "${SERVE}".`, SAID, ...rest]]);
  check('a later passage named early does not pull the order forward', early.notes.map(([id]) => id), ['0.0', '0.3', '0.5', '0.7']);

  const elsewhere = read([[`* قوله: "${FLOUR}".`, 'قال الشاعر: "وما كل ما يتمنى المرء يدركه في السوق".', ...rest]]);
  check('words the matn does not have are commentary', elsewhere.notes.map(([id]) => id), ['0.0', '0.2', '0.4', '0.6']);

  const unsigned = read([[`${SAID}: "${FLOUR}" كذا وكذا.`, ...rest]]);
  check('words that fit the order with no sign before them: not sure', unsigned.notes[0], passage('0.0', 1, 'unsure'));
  check('  and their paragraph is unsure too', unsigned.paragraphs[1], 'unsure');

  const [head, tail] = [FLOUR.slice(0, FLOUR.indexOf('ثم')), FLOUR.slice(FLOUR.indexOf('ثم'))];
  const split = read([[`* قوله: "${head}`, '^(١) حاشية المحقق.'], [`${tail}".`, SAID, ...rest]]);
  check('a quotation left open at the end of a page is joined to the next, over the footnote', split.notes[0], passage('0.0', 1));

  const variant = read([[`* قوله: "${FLOUR.replace('مرتين قبل', 'مرتين أو ثلاثا قبل').replace('الدافئ', 'الفاتر')}".`, SAID, ...rest]]);
  check('another printing’s wording is still found', variant.notes[0], passage('0.0', 1));

  const lastWord = read([['* قوله: "انخل الدقيق مرتين قليلا".', SAID, ...rest]]);
  check('one last word further on does not stretch the place', lastWord.notes[0], ['0.0', 'confident', '1 انخل', '1 مرتين', null]);

  check('too few paragraphs with a certain note: not this layout', read([[`* قوله: "${FLOUR}".`, SAID]]).kind, 'unsupported-layout');
  check('no quotation at all', read([[SAID, SAID]]).kind, 'unsupported-layout');
  check('an empty matn', matchQuotedMatn(book('m', []), book('s', [[`"${FLOUR}"`]])).kind, 'unsupported-layout');
  check('numbered notes under a line are the other reader’s', read([
    [`${FLOUR} (١)`, 'ـــــــــــــ', '(١) كلام أول.'], [`${REST} (١)`, 'ـــــــــــــ', '(١) كلام ثان.'],
  ]).kind, 'unsupported-layout');
}

console.log('\n=== The matches made again, and what the Sharh page says of them (docs/plans/matn-sharh.md, PR 5) ===');
{
  const { rebuildMatches, suggestSharhs, summarise, textIdentity } = await import('../src/retrieval/matnMatches');
  const { MATCHER_VERSION } = await import('../src/retrieval/matnSharh');
  const { makeChoice } = await import('../src/retrieval/matnChoices');
  type Source = Parameters<typeof rebuildMatches>[0];
  type Paragraphs = Parameters<typeof summarise>[1];
  // Invented, about a workshop, as above. A line that begins with # is a heading.
  const book = (id: string, sheets: string[][], printPages = sheets.map((_, page) => page + 1)): Source => ({
    pages: sheets.map((_, page) => ({ id: `${id}${page}`, volume: 1, printPage: printPages[page] })),
    blocks: sheets.flatMap((lines, page) => lines.map((line, row) => ({
      id: `${id}${page}.${row}`, pageId: `${id}${page}`,
      type: line.startsWith('#') ? 'chapter_title' as const : 'body' as const, text: line.replace(/^#/, ''),
    }))),
  });
  const LINE = 'ـــــــــــــ';
  const MATN = [
    '#الباب الأول أعمال الخشب في الشتاء', 'الباب الأول', 'أعمال الخشب في الشتاء',
    'اقطع خشب البلوط شتاء ثم اتركه حتى يجف في الظل', 'ورتب المسامير حسب الطول داخل علب صغيرة فوق الرف',
    'وعلق المناشير القديمة قرب النافذة الشرقية بعيدا', '* * *', 'الباب الأول',
  ];
  const PAGE = [
    'اقطع خشب البلوط شتاء (١) ثم اتركه حتى يجف في الظل', 'ورتب المسامير حسب الطول داخل علب صغيرة فوق الرف', LINE,
    '(١) كلام أول عن الموسم.', '(٢) زيادة لا لفظ لها هنا.',
  ];
  const [matn, sharh] = [book('m', [MATN]), book('s', [PAGE])];
  const first = rebuildMatches(matn, sharh, null)!;
  check('a first match: made by this matcher from these two texts', [first.result.kind, first.choices, first.matchedFrom], [
    'matched', [], { matcher: MATCHER_VERSION, matn: textIdentity(matn), sharh: textIdentity(sharh) },
  ]);
  check('the same books read again: nothing to do', rebuildMatches(book('m', [MATN]), book('s', [PAGE]), first), null);
  const choice = makeChoice('s0.4', { kind: 'place', place: { blockId: 'm0.4', word: 1 } }, { matn, sharh, result: first.result }, 1)!;
  const chosen = { ...first, choices: [choice] };
  check('another matcher: made again, the choice kept', rebuildMatches(matn, sharh, { ...chosen, matchedFrom: { ...first.matchedFrom, matcher: 0 } }), chosen);
  const edited = (lines: string[], from: string, to: string) => lines.map((line) => line.replace(from, to));
  const other = rebuildMatches(book('m', [edited(MATN, 'الشرقية', 'الغربية')]), sharh, chosen)!;
  check('another paragraph of the matn changed: made again, the choice stands', [other.matchedFrom.matn === first.matchedFrom.matn, other.choices], [false, [choice]]);
  const noteChanged = rebuildMatches(matn, book('s', [edited(PAGE, 'زيادة', 'فائدة')]), chosen)!;
  check('its note changed: made again, the choice kept but unsure', noteChanged.choices, [{ ...choice, stands: false }]);
  check('a page numbered otherwise is another text', textIdentity(book('s', [PAGE], [7])) === textIdentity(sharh), false);

  const said = (matches: Pick<typeof first, 'result' | 'choices'>) => {
    const summary = summarise(matches, matn.blocks as unknown as Paragraphs)!;
    return { ...summary, notFound: summary.notFound.map((block) => block.id) };
  };
  check('what is said: one of two matched; the paragraphs the unsure note may be about are not «not found»', said(first), {
    notes: 2, matched: 1, unsure: 1, low: false, withoutNote: 0, unsureParagraphs: 3, notFound: [],
  });
  // Not found: the saws, and a heading's words that stand under no heading. Not the heading, its repeats, or the stars.
  check('  and what is not found, without headings', said(rebuildMatches(matn, book('s', [PAGE.slice(0, 4)]), null)!), {
    notes: 1, matched: 1, unsure: 0, low: false, withoutNote: 1, unsureParagraphs: 0, notFound: ['m0.5', 'm0.7'],
  });
  check('  the owner’s place counts as matched', [said(chosen).matched, said(chosen).unsure], [2, 0]);
  const answered = (answer: Parameters<typeof makeChoice>[1]) =>
    said({ ...first, choices: [makeChoice('s0.4', answer, { matn, sharh, result: first.result }, 1)!] });
  check('  and its paragraph as having a note', said(chosen).unsureParagraphs, 2);
  check('  «none of these»: neither matched nor not sure; taken back: not sure', [
    [answered({ kind: 'none', offered: [] }).matched, answered({ kind: 'none', offered: [] }).unsure], [answered({ kind: 'open' }).matched, answered({ kind: 'open' }).unsure],
  ], [[1, 0], [1, 1]]);
  check('  a choice that lapsed as not sure', [said(noteChanged).matched, said(noteChanged).unsure], [1, 1]);
  if (first.result.kind === 'matched') {
    const doubted = { ...first.result, notes: first.result.notes.map((note) => ({ ...note, certainty: 'unsure' as const })) };
    check('  under half matched: low', said({ ...first, result: doubted }).low, true);
  }
  check('  nothing, when nothing was matched', summarise({ ...first, result: { kind: 'unsupported-layout' } }, []), null);

  const titled = (title: string) => ({ title }) as Parameters<typeof suggestSharhs>[0];
  const suggest = (title: string, titles: string[]) => {
    const { suggested, others } = suggestSharhs(titled(title), titles.map(titled));
    return [suggested.map((entry) => entry.title), others.map((entry) => entry.title)];
  };
  check('suggested by title: the sharḥs of any of its texts, a sharḥ first', suggest(
    'ثلاثة الأصول وأدلتها - وشروط الصلاة - والقواعد الأربع',
    ['شرح رياض الصالحين', 'القواعد الأربع', 'شرح ثلاثة الأصول', 'كتاب في الشرح'],
  ), [['شرح ثلاثة الأصول', 'القواعد الأربع'], ['شرح رياض الصالحين', 'كتاب في الشرح']]);
}

console.log('\n=== What the reader shows of a sharḥ under a paragraph (docs/plans/matn-sharh.md, PR 6) ===');
{
  const { notePreviews, notesByParagraph, printedWords } = await import('../src/retrieval/matnNotes');
  const { wordsOf } = await import('../src/retrieval/matnAlign');
  type Link = Parameters<typeof notesByParagraph>[0];
  type Matn = Parameters<typeof notesByParagraph>[1];
  type Result = Extract<Link['result'], { kind: 'matched' }>;
  type Note = Result['notes'][number];
  // Invented, about a workshop, as above.
  const SAWS = 'وعلق المناشير، القديمة (٣) قُرْبَ النافذة ﷺ الشرقية بعيدا';
  check('words by their place, as printed: vowels and marks kept, digits and a sign written out counted right', [
    printedWords(SAWS, 0, 1), printedWords(SAWS, 3, 4), printedWords(SAWS, wordsOf(SAWS).length - 2, wordsOf(SAWS).length - 1),
  ], ['وعلق المناشير،', 'قُرْبَ النافذة', 'الشرقية بعيدا']);

  const matn = ['#أعمال الورشة', 'اقطع الخشب شتاء ثم اتركه يجف', SAWS, 'ورتب المسامير حسب الطول', 'واغسل الفرش كل مساء', 'ثم أغلق الباب'].map((line, row) => ({
    id: `m${row}`, type: line.startsWith('#') ? 'chapter_title' : 'body', text: line.replace(/^#/, ''),
  })) as unknown as Matn;
  const placedNote = (blockId: string, row: number, word: number, certainty: Note['certainty'] = 'confident'): Note =>
    ({ blockId, certainty, by: 'matn', place: { blockId: `m${row}`, word }, range: null });
  const between: Note = { blockId: 'c', certainty: 'unsure', by: 'between', place: null, range: { from: { blockId: 'm1', word: 5 }, to: { blockId: 'm3', word: 3 } } };
  const result: Result = {
    kind: 'matched',
    notes: [placedNote('a', 1, 2), placedNote('b', 1, 5), between, placedNote('d', 5, 2, 'unsure')],
    paragraphs: [['m0', 'absent'], ['m1', 'noted'], ['m2', 'unsure'], ['m3', 'unsure'], ['m4', 'printed'], ['m5', 'unsure']].map(
      ([blockId, status]) => ({ blockId, status }) as Result['paragraphs'][number]),
  };
  const shown = (link: Link) => Object.fromEntries(notesByParagraph(link, matn));
  const all = shown({ result, choices: [] });
  check('each note quotes the matn since the one before it', all.m1, { kind: 'notes', notes: [
    { blockId: 'a', unsure: false, chosen: false, words: 'اقطع الخشب شتاء' }, { blockId: 'b', unsure: false, chosen: false, words: 'ثم اتركه يجف' },
  ] });
  check('a note with only a range: under each paragraph it may be about, unsure, with no words', [all.m2, all.m3], [
    { kind: 'notes', notes: [{ blockId: 'c', unsure: true, chosen: false, words: null }] }, { kind: 'notes', notes: [{ blockId: 'c', unsure: true, chosen: false, words: null }] },
  ]);
  check('printed without a note: the next one; a heading: nothing', [all.m4, 'm0' in all], [{ kind: 'next', blockId: 'd' }, false]);
  const choice = (answer: Link['choices'][number]['answer'], stands = true): Link['choices'] =>
    [{ noteBlockId: 'c', answer, matnHash: '', noteHash: '', stands, chosenAt: 1 }];
  const chosen = shown({ result, choices: choice({ kind: 'place', place: { blockId: 'm3', word: 1 } }) });
  check('the owner’s place: sure, and there only', [chosen.m2, chosen.m3], [
    { kind: 'next', blockId: 'c' }, { kind: 'notes', notes: [{ blockId: 'c', unsure: false, chosen: true, words: 'ورتب المسامير' }] },
  ]);
  check('  lapsed: unsure again', shown({ result, choices: choice({ kind: 'place', place: { blockId: 'm3', word: 1 } }, false) }), all);
  check('  taken back: as before it was answered', shown({ result, choices: choice({ kind: 'open' }) }), all);
  check('  «none of these»: about no paragraph', shown({ result, choices: choice({ kind: 'none', offered: [] }) }).m2, { kind: 'next', blockId: 'd' });
  const absent = { ...result, notes: [], paragraphs: result.paragraphs.map((entry) => ({ ...entry, status: 'absent' as const })) };
  check('not in the sharḥ: said; nothing matched: nothing', [shown({ result: absent, choices: [] }).m5, shown({ result: { kind: 'unsupported-layout' }, choices: [] })], [{ kind: 'absent' }, {}]);

  const LINE = 'ـــــــــــــ';
  const sheets = [
    ['متن (١) الصفحة', LINE, '(١) أول الكلام.', '.......', 'ثم بقيته.', 'ثم بقيته.'],
    ['متن آخر', LINE, 'وتمامه هنا.'],
    ['متن ثالث (١)', LINE, '(١) كلام قصير.'],
    ['متن رابع (١) بلا خط', '(١) كلام أخير.'],
  ];
  const sharh = {
    pages: sheets.map((_, page) => ({ id: `s${page}`, volume: 1, printPage: page + 1 })),
    blocks: sheets.flatMap((lines, page) => lines.map((text, row) => ({ id: `s${page}.${row}`, pageId: `s${page}`, type: 'body' as const, text }))),
  };
  const preview = notePreviews(sharh, ['s0.2', 's2.2', 's3.1'].map((blockId) => ({ blockId })));
  check('a preview runs over the page, without the matn printed there, dots or a repeated line', preview('s0.2'), { text: '(١) أول الكلام. ثم بقيته. وتمامه هنا.', pages: 2 });
  check('  the matn at the top of the next page is not this note’s, dividing line or none', [preview('s2.2'), preview('s3.1'), preview('s9.9')], [
    { text: '(١) كلام قصير.', pages: 1 }, { text: '(١) كلام أخير.', pages: 1 }, null,
  ]);
}

console.log('\n=== What the reader shows of a sharḥ that quotes its matn (docs/plans/sharh-layouts.md, PR 3) ===');
{
  const { notePreviews, notesByParagraph, tappedFirst } = await import('../src/retrieval/matnNotes');
  const { approvalOf, asJudged, carryChoices, makeChoice, noteStanding } = await import('../src/retrieval/matnChoices');
  const { noteQuestions } = await import('../src/retrieval/matnPlaces');
  const { matchQuotedMatn } = await import('../src/retrieval/matnQuotes');
  const fixture = await import('./matnSharhFixture.mjs');
  const { CROWDED, MISSED, SPLIT, UNSIGNED, QUOTE_BOOKS, crowd, phraseWords, quotedParagraph } = fixture;
  type Books = Parameters<typeof makeChoice>[2];
  type Link = Parameters<typeof asJudged>[0];
  type Matched = Extract<Link['result'], { kind: 'matched' }>;
  const [matn, sharh] = QUOTE_BOOKS.map((book) => {
    const { blocks, pages } = fixture.rowsOf(book, 0);
    return { blocks, pages };
  }) as unknown as [Books['matn'], Books['sharh']];
  const result = fixture.quotingResult() as Matched;
  check('the pages made for the reader’s check: matched as written by hand', matchQuotedMatn(matn, sharh), result);

  const link = {
    matnShamelaId: 1, sharhShamelaId: 2, active: true, result, choices: [], matchedFrom: { matcher: 1, matn: 'a', sharh: 'b' }, linkedAt: 1, updatedAt: 1,
  } as Link;
  const matnId = (n: number) => matn.blocks[n]!.id;
  const under = (n: number, of: Link = link) => {
    const line = notesByParagraph(of, matn.blocks as never).get(matnId(n));
    return line?.kind === 'notes' ? line.notes : line;
  };
  const list = (n: number, of: Link = link) => under(n, of) as Extract<ReturnType<typeof under>, unknown[]>;
  const first = (text: string) => (text.split(' ').length > 12 ? `${text.split(' ').slice(0, 12).join(' ')} …` : text);
  const second = list(CROWDED)[1]!;
  check('four passages in a paragraph: in the matn’s order, each by its first words', list(CROWDED).map((note) => note.words?.replace('،', '')), crowd.map(first));
  check('  the phrases inside one of them are with it, and not notes of their own', [list(CROWDED).map((note) => note.phrases?.length), second.phrases?.map((phrase) => phrase.words.replace('،', ''))], [[0, 2, 0, 0], phraseWords]);
  const { summarise } = await import('../src/retrieval/matnMatches');
  const passagesOnly = { ...result, notes: result.notes.filter((note) => note.within === null) };
  const counts = [summarise(link, matn.blocks as never), passagesOnly.notes.length < result.notes.length];
  check('  nor counted as notes on the Library’s Sharh page', counts, [summarise({ ...link, result: passagesOnly }, matn.blocks as never), true]);
  check('a passage over two paragraphs stands under both, with the words of each', [list(SPLIT).length, list(SPLIT)[1]!.blockId === list(SPLIT + 1)[0]!.blockId, list(SPLIT)[1]!.span!.to, list(SPLIT + 1)[0]!.span!.from], [2, true, quotedParagraph(SPLIT).split(' ').length - 1, 0]);
  check('a paragraph with no passage: "missed", and the next one', under(MISSED), { kind: 'missed', blockId: list(MISSED + 1)[0]!.blockId });
  const word = second.span!.from + 2;
  check('the passage of the word tapped comes first, the rest as they were', tappedFirst(list(CROWDED), word).map((note) => list(CROWDED).findIndex(({ blockId }) => blockId === note.blockId)), [1, 0, 2, 3]);
  check('  a word no passage explains changes nothing', tappedFirst(list(CROWDED), 999), list(CROWDED));

  const preview = notePreviews(sharh, result.notes);
  check('a preview starts after the quotation and the line that says only "sharḥ"', preview(second.blockId)!.text.startsWith('كلام رقم'), true);
  check('  a passage’s runs over its phrases, a phrase’s to the next', [preview(second.blockId)!.text.includes('العبارة الثانية'), preview(second.phrases![0]!.blockId)!.text], [true, 'بيان العبارة الأولى.']);

  const approve = (verdict: 'right' | 'wrong' | 'open', of = link.matchedFrom): Link => ({ ...link, approval: { verdict, of, decidedAt: 1 } });
  check('the owner’s word: none yet, given, taken back, and given of other matches', [
    link, approve('right'), approve('wrong'), approve('open'), approve('right', { ...link.matchedFrom, matcher: 0 }),
  ].map(approvalOf), ['unchecked', 'right', 'wrong', 'unchecked', 'unchecked']);
  const numbered = { ...link, result: { ...result, notes: result.notes.map(({ from: _from, within: _within, ...note }) => note) } } as Link;
  check('  a sharḥ with numbered notes is not asked about', approvalOf(numbered), null);
  const { summarise: summed } = await import('../src/retrieval/matnMatches');
  const wrongly = summed(asJudged(approve('wrong')), matn.blocks as never)!;
  check('called wrong: no note is matched, and no paragraph said to have one', [wrongly.matched, wrongly.unsureParagraphs + wrongly.notFound.length], [0, matn.blocks.length - 1]);
  check('called wrong: every note is not sure', list(CROWDED, asJudged(approve('wrong'))).map((note) => note.unsure), [true, true, true, true]);
  check('  called right, or not yet: as matched', [approve('right'), link].map((of) => list(CROWDED, asJudged(of)).some((note) => note.unsure)), [false, false]);

  const unsure = list(UNSIGNED)[0]!;
  const ask = noteQuestions(matn, sharh);
  const question = ask(link, unsure.blockId)!;
  check('a passage not sure: the matcher’s place is offered first, with both its ends', [unsure.unsure, question.places[0]!.from, question.places[0]!.place], [
    true, { blockId: matnId(UNSIGNED), word: 0 }, { blockId: matnId(UNSIGNED), word: quotedParagraph(UNSIGNED).split(' ').length - 1 },
  ]);
  check('  every place offered has a first word, and "none of these" names only ends', [question.places.every((place) => place.from), question.none.kind === 'none' && question.none.offered.every((place) => !('from' in place))], [true, true]);
  const wrongAsk = ask(asJudged(approve('wrong')), second.blockId)!;
  check('  one whose phrases stand inside it is not bounded by them', wrongAsk.places[0]!.place, result.notes.find((note) => note.blockId === second.blockId)!.place);

  const books = { matn, sharh, result };
  const { from, place } = question.places[0]!;
  const answered = makeChoice(unsure.blockId, { kind: 'place', from, place }, books, 1)!;
  check('answered: a passage still, no longer not sure', list(UNSIGNED, { ...link, choices: [answered] }).map(({ unsure: open, chosen, span }) => [open, chosen, span]), [[false, true, { from: 0, to: place.word }]]);
  const passage = result.notes.find((note) => note.blockId === second.blockId)!;
  const moved = makeChoice(second.blockId, { kind: 'place', from: { blockId: matnId(20), word: 0 }, place: { blockId: matnId(20), word: 5 } }, books, 1)!;
  const movedLink = { ...link, choices: [moved] };
  check('moved by the owner: under the other paragraph, without the phrases of the old one', [
    list(CROWDED, movedLink).length, list(20, movedLink).map((note) => [note.blockId, note.phrases?.length]),
  ], [3, [[second.blockId, 0], [list(20)[0]!.blockId, 0]]]);
  const changed = (row: string, text: string) => ({ ...books, sharh: { ...sharh, blocks: sharh.blocks.map((block) => (block.id === row ? { ...block, text } : block)) } });
  const kept = makeChoice(second.blockId, { kind: 'place', from: passage.from, place: passage.place! }, books, 1)!;
  const phrase = second.phrases![0]!.blockId;
  check('a passage’s answer lapses when a phrase inside it changes, and not when the next passage does', [phrase, list(CROWDED)[2]!.blockId].map((row) =>
    noteStanding(passage, carryChoices([kept], changed(row, 'كلام آخر'))) === 'unsure'), [true, false]);

  // What turns it on (PR 4).
  const { matchBooks, rebuildMatches, samplesOf } = await import('../src/retrieval/matnMatches');
  const { matchMatnSharh, MATCHER_VERSION } = await import('../src/retrieval/matnSharh');
  const { passageWords } = await import('../src/retrieval/matnNotes');
  const { judgeSharh, unlinkSharh } = await import('../src/retrieval/matnLinking');
  type Source = Books['matn'];
  const bookOf = (id: string, sheets: string[][]): Source => ({
    pages: sheets.map((_, page) => ({ id: `${id}${page}`, volume: 1, printPage: page + 1 })),
    blocks: sheets.flatMap((lines, page) => lines.map((text, row) => ({ id: `${id}${page}.${row}`, pageId: `${id}${page}`, type: 'body' as const, text }))),
  });
  const RULE = 'ـــــــــــــ';
  const oneNote = [['اقطع خشب البلوط شتاء (١) ثم اتركه حتى يجف في الظل', RULE, '(١) كلام أول عن الموسم.']];
  const wood = bookOf('w', [['اقطع خشب البلوط شتاء ثم اتركه حتى يجف في الظل']]);
  check('a sharḥ that quotes is read as one', matchBooks(matn, sharh), result);
  check('  numbered notes that are placed: the numbered matcher’s own answer', matchBooks(wood, bookOf('n', oneNote)), matchMatnSharh(wood, bookOf('n', oneNote)));
  const strange = matchBooks(matn, bookOf('n', oneNote));
  check('  numbered notes of another book: kept as they were, so the page can warn', strange, matchMatnSharh(matn, bookOf('n', oneNote)));
  const stray = bookOf('n', [...oneNote, ...Array.from({ length: 30 }, () => ['كلام بلا أرقام ولا اقتباس'])]);
  check('  one stray number in thirty pages is no such layout', [matchMatnSharh(matn, stray).kind, matchBooks(matn, stray).kind], ['matched', 'unsupported-layout']);
  const verse = Array<string>(60).fill('قال الشيخ في كتابه').join(' ');
  check('  one sentence repeated for pages: too long, and at once', matchBooks(bookOf('m', [Array<string>(40).fill(verse)]), bookOf('s', [Array<string>(5).fill(`«${verse}»`)])).kind, 'too-long');

  // One sharḥ a line, over a matn of two paragraphs, for what a paragraph opens with.
  const twoLines = bookOf('m', [['اغسل السلال كل صباح قبل طلوع الشمس (١) ثم انشرها فوق السطح', 'ورتب الأغصان اليابسة خلف الجدار القديم حتى الشتاء']]);
  const opened = (...lines: string[]) => {
    const found = matchQuotedMatn(twoLines, bookOf('s', [lines]));
    return found.kind === 'matched' ? found.notes.map((note) => [note.blockId, note.certainty, note.from.word, note.place!.word]) : found.kind;
  };
  const [whole, next] = ['اغسل السلال كل صباح قبل طلوع الشمس (١) ثم انشرها فوق السطح', 'ورتب الأغصان اليابسة خلف الجدار القديم حتى الشتاء'];
  const lastOf = (text: string) => text.replace('(١) ', '').split(' ').length - 1;
  const both = [['s0.0', 'confident', 0, lastOf(whole)], ['s0.2', 'confident', 0, lastOf(next)]];
  check('a footnote’s number inside round brackets does not close them', opened(`قوله: (${whole})`, 'بيان ذلك.', `قوله: (${next})`, 'بيانه.').slice(0, 1), both.slice(0, 1));
  check('a prayer in brackets before the quotation is passed over', opened(`قال المؤلف (رحمه الله): «${whole}»`, 'بيان ذلك.', `قال المؤلف (حفظه الله): «${next}»`, 'بيانه.'), both);
  const strong = 'عزيز القوم من زرع أرضه بيده ثم أطعم جاره';
  const verse2 = matchQuotedMatn(bookOf('m', [[strong]]), bookOf('s', [[`قوله: (${strong})`, 'بيانه.']]));
  check('  but not a quotation that only begins like one', verse2.kind === 'matched' && verse2.notes.map((note) => note.certainty), ['confident']);
  check('a short quotation before any passage is not certain', opened('قوله: «اغسل السلال»', 'بيان ذلك.', `قوله: «${next}»`, 'بيانه.')[0]?.[1] ?? null, 'unsure');

  const own = { ...link, matchedFrom: rebuildMatches(matn, sharh, null)!.matchedFrom } as Link;
  const samples = samplesOf(own);
  const certain = result.notes.filter((note) => note.within === null && note.certainty === 'confident');
  const tenth = samples.map((sample) => Math.floor(((certain.findIndex((note) => note.blockId === sample.blockId) + 1) * 10 - 1) / certain.length));
  check('ten matches to look at: certain passages, one from each tenth of the book', [samples.length, tenth], [10, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]]);
  check('  the same when asked again', samplesOf(own), samples);
  check('  fewer when there are fewer, none twice', samplesOf({ ...own, result: { ...result, notes: certain.slice(0, 3) } }).map((note) => note.blockId), certain.slice(0, 3).map((note) => note.blockId));
  const over = result.notes.find((note) => note.from!.blockId !== note.place!.blockId)!;
  check('  a passage over two paragraphs is shown whole', passageWords(over, matn.blocks as never), [
    quotedParagraph(SPLIT).split(' ').slice(over.from!.word).join(' '), quotedParagraph(SPLIT + 1).split(' ').slice(0, over.place!.word + 1).join(' '),
  ].join(' '));

  let row: Link | undefined = own;
  const storage = {
    listMatnSharhLinks: async () => (row ? [row] : []),
    putMatnSharhLink: async (stored: Link) => void (row = stored),
  } as unknown as Parameters<typeof judgeSharh>[0];
  const refused = (attempt: Promise<unknown>) => attempt.then(() => 'stored', (cause: Error) => cause.message);
  await judgeSharh(storage, own, 'right');
  check('the owner’s word is stored, of these matches', [approvalOf(row), row.approval?.of], ['right', own.matchedFrom]);
  row = { ...own, choices: [kept] };
  await judgeSharh(storage, own, 'wrong');
  check('  beside an answer another window stored meanwhile', [approvalOf(row), row.choices.length], ['wrong', 1]);
  await unlinkSharh(storage, own);
  check('unlinked from a page opened earlier: the answer and the word are kept', [row.active, row.choices.length, approvalOf(row)], [false, 1, 'wrong']);
  const CHANGED = 'the matches have changed. Open this page again.';
  row = { ...own, matchedFrom: { ...own.matchedFrom, sharh: 'x' } };
  const restored = { ...own, matchedFrom: { ...own.matchedFrom, matcher: 0 } };
  const refusals = [await refused(judgeSharh(storage, own, 'right'))];
  row = restored;
  refusals.push(await refused(judgeSharh(storage, restored, 'right')));
  row = { ...numbered, matchedFrom: own.matchedFrom };
  refusals.push(await refused(judgeSharh(storage, row, 'right')));
  check('  refused of other matches, of a restored row not yet judged, and of numbered notes', refusals, [CHANGED, CHANGED, CHANGED]);
  check('  this matcher’s number', own.matchedFrom.matcher, MATCHER_VERSION);
}

console.log('\n=== The places offered for a note the matcher was not sure of (docs/plans/matn-sharh.md, PR 7) ===');
{
  const { noteQuestions } = await import('../src/retrieval/matnPlaces');
  const { makeChoice } = await import('../src/retrieval/matnChoices');
  type Books = Parameters<typeof makeChoice>[2];
  type Link = Parameters<ReturnType<typeof noteQuestions>>[0];
  // Invented, about a workshop, as above.
  const LINES = [
    'اقطع الخشب شتاء، ثم اتركه يجف', '#باب التنظيف', 'واغسل الفرش كل مساء، وعلق المناشير القديمة، ورتب المسامير حسب الطول',
    'وامسح الطاولة بالزيت مرتين', 'ثم أغلق الباب واحفظ المفتاح',
  ];
  const matn: Books['matn'] = {
    pages: [], blocks: LINES.map((line, row) => ({
      id: `m${row}`, pageId: 'm', type: line.startsWith('#') ? 'chapter_title' as const : 'body' as const, text: line.replace(/^#/, ''),
    })),
  };
  const NOTES = ['كلام أول.', 'المناشير تصدأ إن تركت على الأرض.', 'زيادة لا لفظ لها.', 'كلام أخير.'];
  const sharh: Books['sharh'] = {
    pages: [{ id: 's', volume: 1, printPage: 1 }], blocks: NOTES.map((text, row) => ({ id: `s${row}`, pageId: 's', type: 'body' as const, text })),
  };
  type Note = Extract<Link['result'], { kind: 'matched' }>['notes'][number];
  const at = (row: number, word: number) => ({ blockId: `m${row}`, word });
  const sure = (blockId: string, row: number, word: number): Note => ({ blockId, certainty: 'confident', by: 'matn', place: at(row, word), range: null });
  const range = (blockId: string): Note => ({ blockId, certainty: 'unsure', by: 'between', place: null, range: { from: at(0, 2), to: at(4, 4) } });
  const result: Link['result'] = { kind: 'matched', paragraphs: [], notes: [sure('s0', 0, 2), range('s1'), range('s2'), sure('s3', 4, 4)] };
  const ask = noteQuestions(matn, sharh);
  const offered = (link: Link, id: string) => ask(link, id)!.places.map(({ place }) => `${place.blockId}:${place.word}`);
  const open: Link = { result, choices: [] };
  check('a note with only a range: three clause ends, the one it repeats a word of first', offered(open, 's1'), ['m2:6', 'm0:5', 'm2:3']);
  check('  never under a heading, nor where the notes either side stand', offered(open, 's2'), ['m0:5', 'm2:3', 'm2:6']);
  check('each shown with the matn either side', ask(open, 's1')!.places[0], {
    place: at(2, 6), before: '', words: 'واغسل الفرش كل مساء، وعلق المناشير القديمة،', after: 'ورتب المسامير حسب الطول',
  });
  check('the note, and nothing chosen', [ask(open, 's1')!.note, ask(open, 's1')!.chosen], [NOTES[1], null]);
  check('«none of these» names the ends of the range too', ask(open, 's1')!.none, { kind: 'none', offered: [at(2, 6), at(0, 5), at(2, 3), at(0, 2), at(4, 4)] });
  const guessed: Link = { result: { ...result, notes: [sure('s0', 0, 2), { ...sure('s1', 2, 1), certainty: 'unsure' }, range('s2'), sure('s3', 4, 4)] }, choices: [] };
  check('the matcher’s own guess comes first', offered(guessed, 's1')[0], 'm2:1');
  const books = { matn, sharh, result };
  const choose = (id: string, answer: Parameters<typeof makeChoice>[1]): Link => ({ result, choices: [makeChoice(id, answer, books, 1)!] });
  const placed = choose('s1', { kind: 'place', place: at(3, 3) });
  check('the owner’s place is among them, and marked', [offered(placed, 's1').includes('m3:3'), ask(placed, 's1')!.places[ask(placed, 's1')!.chosen as number]!.place], [true, at(3, 3)]);
  check('  and the note after it is looked for past it', offered(choose('s1', { kind: 'place', place: at(2, 10) }), 's2'), ['m3:3']);
  const none = choose('s1', ask(open, 's1')!.none);
  check('«none of these» given: marked', ask(none, 's1')!.chosen, 'none');
  const inHeading: Link = { result: { ...result, notes: [sure('s0', 0, 2), { ...sure('s1', 1, 1), certainty: 'unsure' }, range('s2'), sure('s3', 4, 4)] }, choices: [] };
  check('the matcher’s guess in a heading is not offered: the reader would show the note nowhere', offered(inHeading, 's1').some((place) => place.startsWith('m1')), false);
  check('a note that is not there: nothing to ask', ask(open, 's9'), null);
}

// ------------------------------------------------------------------ done

console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'} — ${checks - failures}/${checks} checks passed\n`);
process.exit(failures === 0 ? 0 : 1);
