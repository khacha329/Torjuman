// Two more synthetic books for the share sheet's pick by āyāt
// (docs/plans/share-updates.md, step 8; scripts/verify-share.mjs and
// verify-share-core.ts).
//
// The cap (D4, the owner's ruling of 2026-12-12) is one ḥizb: four
// consecutive rubʿ, or whole sūrahs within four. tafsirFixture.mjs's book
// (93–105) cannot show it: its sūrahs each fall in one or two rubʿ, and it
// holds only the end of one ḥizb. Step 7 left the long sūrah to this step,
// "or a second synthetic book". A second book, because placing al-Aḥzāb in the
// first would begin that book at 33:1 with a gap to 93, moving most of step
// 7's core checks and growing the Playwright book by some 220 paragraphs; a
// book of its own leaves every one of them as it was.
//
//   - LONG_BOOK, a tafsīr of al-Sajda (32) and al-Aḥzāb (33). Al-Sajda falls
//     within two rubʿ and is offered as a sūrah; al-Aḥzāb runs over five, the
//     shortest sūrah past the cap, and is not. Inside al-Aḥzāb four
//     consecutive rubʿ run across a ḥizb's start (RUN), all four offered, and
//     the fifth after it is refused (PAST_RUN). Its ḥizb, whole, is offered.
//     The rubʿ and ḥizb are read from src/quran/divisions.ts by its
//     one-entry-per-line format, as tafsirFixture's are, and the shape is
//     checked here, so a table that no longer gives it stops the check
//     rather than passing on a different book.
//   - GENERIC_BOOK, a book of plain paragraphs under three chapters, with no
//     verse marked anywhere: "By āyāt" is disabled on it, with the reason.
//
// Every sentence is filler written for this check, from no book, and the
// verse text is the same invented filler as tafsirFixture's, not the muṣḥaf:
// the screenshots can go into a PR (the repository is public, CLAUDE.md
// "Never"). A sūrah's name and āyah count are public facts; verify-share-core
// checks the counts against the bundled muṣḥaf.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const LONG_BOOK = 'shamela-880101';
export const LONG_BOOK_TITLE = 'تفسير تجريبي ثان لسورتين';
export const GENERIC_BOOK = 'shamela-880102';
export const GENERIC_BOOK_TITLE = 'كتاب تجريبي بلا آيات';

/** The long book's sūrahs: number, name, āyāt. */
export const LONG_SURAHS = [
  { number: 32, name: 'السجدة', ayat: 30 },
  { number: 33, name: 'الأحزاب', ayat: 73 },
];
/** The sūrah past the cap. */
export const LONG_SURAH = 33;
/** The sūrah within it. */
export const SHORT_SURAH = 32;

/**
 * The rubʿ the long sūrah's āyāt fall in, from the generated table: { first,
 * last } as rubʿ numbers from 1, and the ḥizb whose start falls inside them.
 * Read from the working directory, as tafsirFixture reads the same file.
 */
const LONG_RUBS = (() => {
  const starts = readFileSync(join(process.cwd(), 'src', 'quran', 'divisions.ts'), 'utf8')
    .split('\n')
    .flatMap((line) => {
      const match = /^\s*\[(\d+), (\d+)\],\s*$/.exec(line);
      return match ? [[Number(match[1]), Number(match[2])]] : [];
    });
  // The rubʿ holding an āyah: the last whose start is at or before it.
  const rubOf = (surah, ayah) =>
    starts.reduce((found, [s, a], index) => (s < surah || (s === surah && a <= ayah) ? index + 1 : found), 0);
  const long = LONG_SURAHS.find((surah) => surah.number === LONG_SURAH);
  const short = LONG_SURAHS.find((surah) => surah.number === SHORT_SURAH);
  const first = rubOf(LONG_SURAH, 1);
  const last = rubOf(LONG_SURAH, long.ayat);
  const shortRubs = rubOf(SHORT_SURAH, short.ayat) - rubOf(SHORT_SURAH, 1) + 1;
  // Four consecutive rubʿ from the sūrah's first: they must cross a ḥizb's
  // start (a rubʿ number one past a multiple of four) after their first.
  const crossing = [first + 1, first + 2, first + 3].find((rub) => rub % 4 === 1);
  if (last - first + 1 !== 5 || shortRubs > 4 || crossing === undefined || starts[first - 1][1] !== 1) {
    throw new Error(
      `ayahBooksFixture: al-Aḥzāb falls in rubʿ ${first}–${last} and al-Sajda in ${shortRubs}, ` +
        'not the shape this book is built for (five, at most four, a ḥizb start inside the first four)',
    );
  }
  return { first, last, hizbStart: crossing, lastStart: `${starts[last - 1][0]}:${starts[last - 1][1]}` };
})();

/** Four consecutive rubʿ inside al-Aḥzāb, across a ḥizb's start: offered. */
export const RUN = { first: LONG_RUBS.first, last: LONG_RUBS.first + 3 };
/** The same run one rubʿ longer: past the cap, refused. */
export const PAST_RUN = { first: LONG_RUBS.first, last: LONG_RUBS.first + 4 };
/** The āyah the fifth rubʿ starts at, "s:a": RUN ends before its lemma. */
export const PAST_RUN_START = LONG_RUBS.lastStart;
/**
 * The ḥizb whose start is inside RUN: offered, and the book reaches only into
 * it (its last rubʿ begins in the sūrah after al-Aḥzāb, which the book does
 * not have).
 */
export const HIZB_IN_RUN = (LONG_RUBS.hizbStart - 1) / 4 + 1;

const DIGITS = '٠١٢٣٤٥٦٧٨٩';
const arabicDigits = (n) => String(n).replace(/\d/g, (d) => DIGITS[Number(d)]);

/** A span over `phrase`'s first occurrence in `text`. */
function span(text, phrase, kind, reference) {
  const start = text.indexOf(phrase);
  if (start === -1) throw new Error(`"${phrase}" is not in "${text}"`);
  return { start, end: start + phrase.length, kind, reference };
}

function rowsFor(bookId, pagesOf) {
  const pages = [];
  const blocks = [];
  const tocNodes = [];
  let order = 0;
  const page = (pageIndex) => {
    pages.push({ id: `${bookId}:p${pageIndex}`, bookId, pageIndex, volume: 1, printPage: pageIndex, rawHtml: '', fetchedAt: 1 });
    return `${bookId}:p${pageIndex}`;
  };
  const push = (pageId, nodeId, type, text, spans = []) => {
    const id = `${bookId}:b${order}`;
    blocks.push({
      id, bookId, pageId, order, type, text, normalized: text, contentHash: `t${order}`,
      hadithNumber: null, tocNodeId: nodeId, spans, anchor: null,
    });
    order++;
    return id;
  };
  const node = (key, title, pageIndex) => {
    const id = `${bookId}:toc:${key}`;
    tocNodes.push({ id, bookId, parentId: null, title, pageIndex, order: tocNodes.length, depth: 0 });
    return id;
  };
  pagesOf({ page, push, node });
  return { pages, blocks, tocNodes };
}

function bookRow(id, shamelaId, title, category, pages) {
  return {
    id, shamelaId, title, author: 'مؤلف تجريبي', publisher: '', edition: '',
    volumeCount: 1, category, structureProfile: 'generic', importedAt: 1_772_000_000_000,
    importStatus: 'complete', totalPages: pages, fetchedPages: pages,
    volumeStarts: [1], hadithCollection: null, role: 'reading',
    // As tafsirFixture's: no name index and no ḥadīth collection, so the
    // reader keeps the (here, absent) entities instead of detecting afresh.
    nameIndexSize: 0,
  };
}

/** Block ids by sūrah number, in reading order. */
export const LONG_BLOCKS_BY_SURAH = new Map();
/** The lemma block of each āyah of the long book, by "s:a". */
export const LONG_LEMMAS = new Map();

const LONG = rowsFor(LONG_BOOK, ({ page, push, node }) => {
  const preface = node('preface', 'مقدمة', 1);
  const prefacePage = page(1);
  push(prefacePage, preface, 'chapter_title', 'مقدمة');
  push(prefacePage, preface, 'body', 'مقدمة تجريبية للكتاب الثاني، كتبت للتحقق من مشاركة الآيات وليست من كتاب حقيقي.');
  LONG_SURAHS.forEach((surah, index) => {
    const pageId = page(index + 2);
    const title = `سورة ${surah.name}`;
    const nodeId = node(surah.number, title, index + 2);
    const ids = [];
    const add = (type, text, spans) => {
      const id = push(pageId, nodeId, type, text, spans);
      ids.push(id);
      return id;
    };
    add('chapter_title', title);
    add('body', `مقدمة تجريبية لسورة ${surah.name}، كتبت للتحقق وليست من كتاب حقيقي.`);
    for (let ayah = 1; ayah <= surah.ayat; ayah++) {
      const ref = `${surah.number}:${ayah}`;
      const verse = `﴿نص تجريبي يقوم مقام الآية ${arabicDigits(ayah)} من سورة ${surah.name}﴾`;
      const cite = `[${surah.name}: ${arabicDigits(ayah)}]`;
      const text = `${verse} ${cite}`;
      LONG_LEMMAS.set(ref, add('quran', text, [span(text, verse, 'quran', ref), span(text, cite, 'quran_ref', ref)]));
      add('body', `شرح تجريبي للآية ${arabicDigits(ayah)} من سورة ${surah.name}: كلام موضوع للتحقق وليس من كتاب حقيقي.`);
    }
    LONG_BLOCKS_BY_SURAH.set(surah.number, ids);
  });
});

const GENERIC = rowsFor(GENERIC_BOOK, ({ page, push, node }) => {
  for (let chapter = 1; chapter <= 3; chapter++) {
    const title = `الباب ${arabicDigits(chapter)}`;
    const nodeId = node(chapter, title, chapter);
    const pageId = page(chapter);
    push(pageId, nodeId, 'chapter_title', title);
    for (let n = 1; n <= 4; n++) {
      push(pageId, nodeId, 'body', `فقرة تجريبية ${arabicDigits(n)} من ${title}، كتبت للتحقق وليست من كتاب حقيقي، ولا آية فيها.`);
    }
  }
});

/** The long book's rows, by store, written raw as tafsirRows' are. */
export function longRows() {
  return {
    books: [bookRow(LONG_BOOK, 880101, LONG_BOOK_TITLE, 'التفسير', LONG.pages.length)],
    pages: LONG.pages,
    tocNodes: LONG.tocNodes,
    blocks: LONG.blocks,
  };
}

/** The generic book's rows, by store. */
export function genericRows() {
  return {
    books: [bookRow(GENERIC_BOOK, 880102, GENERIC_BOOK_TITLE, 'الأدب', GENERIC.pages.length)],
    pages: GENERIC.pages,
    tocNodes: GENERIC.tocNodes,
    blocks: GENERIC.blocks,
  };
}
