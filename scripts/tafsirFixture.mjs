// A synthetic tafsīr, for the shared-chapter check (scripts/verify-share.mjs).
//
// docs/plans/share-updates.md, step 1: the check publishes a chapter of this
// book and opens it as a visitor, on today's code; later steps add āyah
// ranges (rubʿ, ḥizb, a short sūrah), and those need a book shaped the way a
// tafsīr is, which none of the other fixtures are:
//
//   - the table of contents has one node per sūrah (and the author's preface),
//     but for one sūrah, with entries inside two sūrahs' nodes (both below),
//     and nothing per rubʿ or ḥizb: the divisions a reader wants to share by
//     are not in the book's own structure;
//   - each sūrah opens with its heading and an introduction, so between the
//     last lemma of one sūrah and the first of the next there are two
//     paragraphs that belong to neither āyah;
//   - the lemmas (the āyāt the commentary explains) are marked every way a
//     real import marks them: a `quran` block whose spans carry the reference;
//     a `quran` block whose verse span has none and whose citation has it (the
//     Shamela parser copies the citation's reference to the verse, but a
//     citation it could not parse leaves both bare); a verse inline in a
//     commentary paragraph; two āyāt in one block; and one lemma known only
//     from an entity row, with no span at all;
//   - the commentary cites other āyāt out of order (one from another sūrah,
//     one from earlier in the same sūrah), which must never move a boundary;
//   - and, for the āyah units of step 7 (src/quran/ayahUnits.ts), the book
//     spans two consecutive rubʿ starts, read from src/quran/divisions.ts by
//     its one-entry-per-line format (RUB_STARTS_IN_BOOK), so no boundary is
//     copied by hand: one at a sūrah's first āyah, where the sūrah's heading
//     must open the rubʿ, and one inside a sūrah, where the lemma itself does.
//     Around the second, the lemma before the start is a two-āyah quotation
//     known only by an entity whose reference is a range ending on the start
//     (it counts by its first āyah, so the next rubʿ opens at the lemma after
//     it; a partial match of another āyah starts before it, and the exact
//     match wins), and the commentary two lemmas before it quotes that next lemma's
//     āyah ahead of time, which must not pull the rubʿ's start back into it;
//   - two lemmas that name another āyah too (PRECEDENCE_FORMS): a citation
//     of it before the verse, and a detected entity row misplacing the verse;
//     the book's own reference on the verse must win, as D9 rule 1 says;
//   - a sūrah heading that is not a `chapter_title`, and a sūrah that has no
//     contents node of its own (UNMARKED_HEADING, UNLISTED_SURAH), so each
//     half of the heading rule is tested alone;
//   - a lemma's own āyah quoted again in its commentary (REQUOTED), which
//     stays in the sequence;
//   - titled contents entries inside two sūrahs' own nodes (introNodeId,
//     ayatNodeId, SUBENTRY_SURAH): the first sūrah's introduction and the
//     entry holding its lemmas, and a «مسألة» closing the commentary of a
//     sūrah's last lemma, none of which moves a boundary;
//   - and a closing chapter after the last sūrah, which belongs to no unit.
//
// The sūrahs run from the one before the first of those starts to al-Fīl, so
// the shared sūrah (al-Humazah) and its neighbours are as they were in step 1.
// A sūrah's name and āyah count are public facts, not book text;
// verify-share-core checks the counts against the bundled muṣḥaf.
//
// Every sentence was written for this check and is from no book. The verse
// text too is invented filler ("نص تجريبي يقوم مقام الآية …"), not the muṣḥaf:
// nothing on today's path reads a verse's words, only its spans and
// references, so the screenshots can go into a PR (the repository is public,
// CLAUDE.md "Never").
//
// The rows are { store: [row, …] }, as selectionFixture.mjs builds them, and
// are written raw into IndexedDB: the check runs against a production build,
// where the dev server's `#/dev/seed/<fixture>` route (src/app/devHooks.ts)
// does not exist.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const BOOK = 'shamela-880100';
export const SHAMELA_ID = 880100;
export const BOOK_TITLE = 'تفسير تجريبي للتحقق من المشاركة';

/** The sūrahs in the book, in order: number, name, āyāt. */
export const SURAHS = [
  { number: 93, name: 'الضحى', ayat: 11 },
  { number: 94, name: 'الشرح', ayat: 8 },
  { number: 95, name: 'التين', ayat: 8 },
  { number: 96, name: 'العلق', ayat: 19 },
  { number: 97, name: 'القدر', ayat: 5 },
  { number: 98, name: 'البينة', ayat: 8 },
  { number: 99, name: 'الزلزلة', ayat: 8 },
  { number: 100, name: 'العاديات', ayat: 11 },
  { number: 101, name: 'القارعة', ayat: 11 },
  { number: 102, name: 'التكاثر', ayat: 8 },
  { number: 103, name: 'العصر', ayat: 3 },
  { number: 104, name: 'الهمزة', ayat: 9 },
  { number: 105, name: 'الفيل', ayat: 5 },
];

/** The sūrah the check shares as a chapter, and whose rows carry the special cases. */
export const SHARED_SURAH = 104;

/**
 * The rubʿ starts inside the book after its first āyah, as { rub, surah, ayah }
 * with `rub` from 1, read from the generated table's lines («  [100, 9],»).
 * Read from the working directory, as verify-share-core reads the muṣḥaf:
 * both scripts run from the repository's root (npm), and the core check is
 * bundled into .verify/, where a path relative to this file would not hold.
 */
export const RUB_STARTS_IN_BOOK = (() => {
  const starts = readFileSync(join(process.cwd(), 'src', 'quran', 'divisions.ts'), 'utf8')
    .split('\n')
    .flatMap((line) => {
      const match = /^\s*\[(\d+), (\d+)\],\s*$/.exec(line);
      return match ? [{ surah: Number(match[1]), ayah: Number(match[2]) }] : [];
    });
  const inBook = ({ surah, ayah }) => {
    const index = SURAHS.findIndex((entry) => entry.number === surah);
    return index !== -1 && ayah <= SURAHS[index].ayat && !(index === 0 && ayah === 1);
  };
  const found = starts.flatMap((start, index) => (inBook(start) ? [{ rub: index + 1, ...start }] : []));
  // The cases below need exactly this shape; a table that no longer gives it
  // must stop the check here rather than let it pass on a different book.
  const [atSurah, inside] = found;
  const midSurah = inside && SURAHS.find((entry) => entry.number === inside.surah);
  if (found.length !== 2 || inside.rub !== atSurah.rub + 1 || atSurah.ayah !== 1
    || inside.ayah < 3 || inside.ayah >= midSurah.ayat || inside.surah === SHARED_SURAH) {
    throw new Error(`tafsirFixture: the rubʿ starts in the book are ${JSON.stringify(found)}, not the two this book is shaped for`);
  }
  return found;
})();

/** The rubʿ start inside a sūrah, around which the range entity and the early quotation sit. */
const MID = RUB_STARTS_IN_BOOK[1];

const DIGITS = '٠١٢٣٤٥٦٧٨٩';
const arabicDigits = (n) => String(n).replace(/\d/g, (d) => DIGITS[Number(d)]);

export const surahTitle = (surah) => `سورة ${surah.name}`;
export const tocNodeId = (key) => `${BOOK}:toc:${key}`;
export const blockId = (order) => `${BOOK}:b${order}`;

const verseFiller = (surah, ayah) =>
  `نص تجريبي يقوم مقام الآية ${arabicDigits(ayah)} من سورة ${surah.name}`;
const citation = (surah, ayah) => `[${surah.name}: ${arabicDigits(ayah)}]`;
const commentary = (surah, ayah, n) =>
  `شرح تجريبي ${arabicDigits(n)} للآية ${arabicDigits(ayah)} من سورة ${surah.name}: ` +
  'كلام موضوع للتحقق من مشاركة الفصول، وليس من كتاب حقيقي، يذكر فيه المعنى ثم الإعراب ثم القراءات بإيجاز.';

/** A span over `phrase`'s first occurrence in `text`. */
function span(text, phrase, kind, reference) {
  const start = text.indexOf(phrase);
  if (start === -1) throw new Error(`"${phrase}" is not in "${text}"`);
  return { start, end: start + phrase.length, kind, ...(reference ? { reference } : {}) };
}

/**
 * How the lemma of each āyah is marked, in the shared sūrah. Every other
 * sūrah's lemmas are plain `quran` blocks with both references.
 */
const SHARED_FORMS = {
  1: 'block',
  2: 'pair', // 2 and 3 in one block
  4: 'entity', // no span: only an entity row says this is 104:4
  5: 'inline',
  6: 'bare-verse', // the verse span has no reference, its citation does
  7: 'block', // its commentary cites 50:16 and 104:1, out of order
  8: 'block',
  9: 'inline',
};

/** The āyah the lemma known only by its entity row stands for. */
export const ENTITY_LEMMA = `${SHARED_SURAH}:4`;
/** The commentary paragraph with the out-of-order cross-references. */
export const CROSS_REFERENCES = ['50:16', `${SHARED_SURAH}:1`];

/** The range the lemma just before the mid-sūrah rubʿ start is known by: that āyah and the start. */
export const RANGE_ENTITY = `${MID.surah}:${MID.ayah - 1}-${MID.surah}:${MID.ayah}`;
/** The āyah quoted ahead of time in the commentary two lemmas before the start: the next rubʿ's first lemma. */
export const EARLY_QUOTATION = `${MID.surah}:${MID.ayah + 1}`;

/**
 * Two lemmas whose block names another āyah as well, for the precedence of
 * D9 rule 1 (Q12): one whose paragraph cites another āyah *before* the verse
 * (the verse span's own reference wins over an earlier citation span), and
 * one a detected entity row misplaces (the book's own citation wins over
 * detection). The other āyah is OTHER_AYAH; a wrong precedence places the
 * lemma there, out of order, and the lemma drops out of the sequence.
 */
export const PRECEDENCE_SURAH = 96;
export const PRECEDENCE_FORMS = { 7: 'citation-first', 12: 'detected-other' };
export const OTHER_AYAH = '2:255';

/**
 * The two halves of the heading rule (D9 rule 3), each alone: a sūrah whose
 * heading the parser did not mark (a `body` block, so only its new contents
 * node opens the sūrah), and the sūrah after it, which the contents leave out
 * (its blocks stay under the node before, so only its `chapter_title` does).
 */
export const UNMARKED_HEADING = 101;
/** A lemma whose second commentary paragraph quotes its own āyah again. */
export const REQUOTED = '97:3';
export const UNLISTED_SURAH = 102;

/**
 * Contents entries filed under a sūrah's node, for the heading rule's
 * same-level test (the owner's ruling of 2026-12-12, as this session reads
 * it: docs/plans/share-updates.md, Owner's answers). Each opens with a
 * `chapter_title`, as a real import's sub-entry does (ingest/turathBook.ts,
 * shamela/parsePage.ts).
 *
 * The first sūrah has two, side by side under its node: «فضل السورة», its
 * introduction, and «تفسير الآيات», which holds every lemma of the sūrah, so
 * the book's first lemma sits under a child of the sūrah's node, a sibling of
 * the introduction's. The first unit must still open at the sūrah's heading,
 * past both titles, and never reach the preface.
 *
 * SUBENTRY_SURAH's last lemma's commentary goes on under a «مسألة» entry just
 * before the next sūrah: still that lemma's commentary, so the boundary
 * stays at the next sūrah's heading.
 */
export const SUBENTRY_SURAH = 99;
export const introNodeId = (surahNumber) => tocNodeId(`${surahNumber}:intro`);
export const ayatNodeId = (surahNumber) => tocNodeId(`${surahNumber}:ayat`);
export const subentryNodeId = (surahNumber) => tocNodeId(`${surahNumber}:masala`);

/** How each āyah's lemma is marked: the shared sūrah's cases, the range around MID, else a plain block. */
function formOf(surah, ayah) {
  if (surah.number === SHARED_SURAH) return SHARED_FORMS[ayah];
  if (surah.number === PRECEDENCE_SURAH && PRECEDENCE_FORMS[ayah]) return PRECEDENCE_FORMS[ayah];
  if (surah.number === MID.surah && ayah === MID.ayah - 1) return 'entity-range';
  if (surah.number === MID.surah && ayah === MID.ayah) return undefined; // inside the range
  return 'block';
}

/**
 * The book's blocks, TOC, pages and the shared sūrah's special cases, built
 * once. Returns the rows and the ids the check asserts on.
 */
function build() {
  const blocks = [];
  const tocNodes = [];
  const pages = [];
  const entities = [];
  /** Block ids by sūrah number (0: the preface). */
  const bySurah = new Map();
  /** The block id of each lemma in the shared sūrah, by āyah. */
  const lemmaOf = new Map();
  /** Every lemma in the book, in reading order: its block and the āyah it is placed by. */
  const lemmas = [];
  /** The paragraph that quotes EARLY_QUOTATION ahead of time. */
  let earlyQuotation = null;
  let order = 0;

  const page = (pageIndex) => {
    pages.push({
      id: `${BOOK}:p${pageIndex}`, bookId: BOOK, pageIndex, volume: 1, printPage: pageIndex + 2,
      rawHtml: '', fetchedAt: 1,
    });
    return `${BOOK}:p${pageIndex}`;
  };
  const push = (pageId, nodeId, surahKey, type, text, spans = []) => {
    const id = blockId(order);
    blocks.push({
      id, bookId: BOOK, pageId, order, type, text, normalized: text, contentHash: `t${order}`,
      hadithNumber: null, tocNodeId: nodeId, spans, anchor: null,
    });
    order++;
    if (!bySurah.has(surahKey)) bySurah.set(surahKey, []);
    bySurah.get(surahKey).push(id);
    return id;
  };

  // The author's preface, on page 1.
  const prefaceNode = tocNodeId('preface');
  tocNodes.push({ id: prefaceNode, bookId: BOOK, parentId: null, title: 'مقدمة المؤلف', pageIndex: 1, order: 0, depth: 0 });
  const prefacePage = page(1);
  push(prefacePage, prefaceNode, 0, 'chapter_title', 'مقدمة المؤلف');
  for (let n = 1; n <= 3; n++) {
    push(prefacePage, prefaceNode, 0, 'body',
      `فقرة تجريبية ${arabicDigits(n)} من المقدمة، كتبت للتحقق من مشاركة الفصول وليست من كتاب حقيقي، يذكر فيها المؤلف منهجه في الكتاب.`);
  }

  let previousNode = prefaceNode;
  SURAHS.forEach((surah, index) => {
    const pageIndex = index + 2;
    const pageId = page(pageIndex);
    // A sūrah the contents leave out stays under the node before it.
    const nodeId = surah.number === UNLISTED_SURAH ? previousNode : tocNodeId(surah.number);
    if (nodeId !== previousNode) {
      tocNodes.push({ id: nodeId, bookId: BOOK, parentId: null, title: surahTitle(surah), pageIndex, order: tocNodes.length, depth: 0 });
    }
    previousNode = nodeId;
    // The node the sūrah's blocks are filed under; the first sūrah's change it.
    let blockNode = nodeId;
    const add = (type, text, spans) => push(pageId, blockNode, surah.number, type, text, spans);

    // The heading and the introduction, before the first lemma. The first
    // sūrah's introduction and lemmas are under entries of their own, inside
    // the sūrah's, each opening with its title.
    add(surah.number === UNMARKED_HEADING ? 'body' : 'chapter_title', surahTitle(surah));
    const intro = `مقدمة تجريبية لسورة ${surah.name}: فيها عدد آياتها ومكان نزولها وفضلها، كتبت للتحقق وليست من كتاب حقيقي.`;
    if (index === 0) {
      blockNode = introNodeId(surah.number);
      tocNodes.push({ id: blockNode, bookId: BOOK, parentId: nodeId, title: 'فضل السورة', pageIndex, order: tocNodes.length, depth: 1 });
      add('chapter_title', 'فضل السورة');
      add('body', intro);
      blockNode = ayatNodeId(surah.number);
      tocNodes.push({ id: blockNode, bookId: BOOK, parentId: nodeId, title: 'تفسير الآيات', pageIndex, order: tocNodes.length, depth: 1 });
      add('chapter_title', 'تفسير الآيات');
    } else {
      add('body', intro);
    }

    const shared = surah.number === SHARED_SURAH;
    for (let ayah = 1; ayah <= surah.ayat; ayah++) {
      const form = formOf(surah, ayah);
      if (form === undefined) continue; // the second āyah of a pair or a range
      const ref = `${surah.number}:${ayah}`;
      const verse = `﴿${verseFiller(surah, ayah)}﴾`;
      let lemma;
      if (form === 'block' || form === 'bare-verse') {
        const text = `${verse} ${citation(surah, ayah)}`;
        lemma = add('quran', text, [
          span(text, verse, 'quran', form === 'block' ? ref : undefined),
          span(text, citation(surah, ayah), 'quran_ref', ref),
        ]);
      } else if (form === 'citation-first') {
        const text = `ونظيره ما في [البقرة: ٢٥٥]، وقوله: ${verse} ${citation(surah, ayah)}`;
        lemma = add('quran', text, [
          span(text, '[البقرة: ٢٥٥]', 'quran_ref', OTHER_AYAH),
          span(text, verse, 'quran', ref),
          span(text, citation(surah, ayah), 'quran_ref', ref),
        ]);
      } else if (form === 'detected-other') {
        const text = `${verse} ${citation(surah, ayah)}`;
        lemma = add('quran', text, [
          span(text, verse, 'quran', ref),
          span(text, citation(surah, ayah), 'quran_ref', ref),
        ]);
        entities.push({
          id: 'entity-other', bookId: BOOK, startBlockId: lemma, startOffset: 0, endBlockId: lemma,
          endOffset: verse.length, type: 'quran', reference: OTHER_AYAH, label: OTHER_AYAH,
          matchQuality: 'exact', detectedAt: 1,
        });
      } else if (form === 'pair') {
        const next = `﴿${verseFiller(surah, ayah + 1)}﴾`;
        const text = `${verse} ${citation(surah, ayah)} ${next} ${citation(surah, ayah + 1)}`;
        const ref2 = `${surah.number}:${ayah + 1}`;
        lemma = add('quran', text, [
          span(text, verse, 'quran', ref),
          span(text, citation(surah, ayah), 'quran_ref', ref),
          span(text, next, 'quran', ref2),
          span(text, citation(surah, ayah + 1), 'quran_ref', ref2),
        ]);
        if (shared) lemmaOf.set(ayah + 1, lemma);
      } else if (form === 'inline') {
        const text = `قوله تعالى: ${verse} ${citation(surah, ayah)} ثم يبدأ الشرح التجريبي لهذه الآية في الفقرة نفسها.`;
        lemma = add('body', text, [
          span(text, verse, 'quran', ref),
          span(text, citation(surah, ayah), 'quran_ref', ref),
        ]);
      } else if (form === 'entity') {
        const text = `قوله: ${verse}`;
        lemma = add('body', text);
        const start = text.indexOf(verse);
        entities.push({
          id: 'entity-lemma', bookId: BOOK, startBlockId: lemma, startOffset: start, endBlockId: lemma,
          endOffset: start + verse.length, type: 'quran', reference: ref, label: ref,
          matchQuality: 'exact', detectedAt: 1,
        });
      } else if (form === 'entity-range') {
        // Two āyāt quoted as one, with no span: detection's range reference
        // (RANGE_ENTITY, written as detection writes one) is all that places it.
        const next = `﴿${verseFiller(surah, ayah + 1)}﴾`;
        const text = `قوله: ${verse} ${next}`;
        lemma = add('body', text);
        const start = text.indexOf(verse);
        entities.push({
          id: 'entity-range', bookId: BOOK, startBlockId: lemma, startOffset: start, endBlockId: lemma,
          endOffset: text.indexOf(next) + next.length, type: 'quran', reference: RANGE_ENTITY, label: RANGE_ENTITY,
          matchQuality: 'exact', detectedAt: 1,
        });
        // And a partial match of another āyah earlier in the paragraph: the
        // exact match places the lemma, though it starts later.
        entities.push({
          id: 'entity-partial', bookId: BOOK, startBlockId: lemma, startOffset: 0, endBlockId: lemma,
          endOffset: start, type: 'quran', reference: OTHER_AYAH, label: OTHER_AYAH,
          matchQuality: 'partial', detectedAt: 1,
        });
      }
      if (shared) lemmaOf.set(ayah, lemma);
      lemmas.push({ ayah: ref, blockId: lemma });

      // The commentary: two paragraphs under every lemma; under 104:7 the
      // first cites 50:16, then 104:1, out of the book's order.
      if (shared && ayah === 7) {
        const far = '﴿نص تجريبي يقوم مقام آية من سورة أخرى﴾';
        const back = `﴿${verseFiller(surah, 1)}﴾`;
        const text =
          `${commentary(surah, ayah, 1)} ونظيره قوله تعالى ${far} [ق: ١٦] ` +
          `وقد مضى في أول السورة قوله ${back} ${citation(surah, 1)} فلا يعاد.`;
        add('body', text, [
          span(text, far, 'quran', CROSS_REFERENCES[0]),
          span(text, '[ق: ١٦]', 'quran_ref', CROSS_REFERENCES[0]),
          span(text, back, 'quran', CROSS_REFERENCES[1]),
          span(text, citation(surah, 1), 'quran_ref', CROSS_REFERENCES[1]),
        ]);
      } else if (surah.number === MID.surah && ayah === MID.ayah - 2) {
        // Two lemmas before the mid-sūrah start, the commentary quotes the
        // next rubʿ's first lemma ahead of time.
        const ahead = `﴿${verseFiller(surah, MID.ayah + 1)}﴾`;
        const text = `${commentary(surah, ayah, 1)} وسيأتي قوله ${ahead} ${citation(surah, MID.ayah + 1)} في موضعه.`;
        earlyQuotation = add('body', text, [
          span(text, ahead, 'quran', EARLY_QUOTATION),
          span(text, citation(surah, MID.ayah + 1), 'quran_ref', EARLY_QUOTATION),
        ]);
      } else {
        add('body', commentary(surah, ayah, 1));
      }
      if (ref === REQUOTED) {
        // The lemma's own āyah quoted again in its commentary: it stays in the
        // sequence (non-decreasing), and moves nothing.
        const again = `﴿${verseFiller(surah, ayah)}﴾`;
        const text = `${commentary(surah, ayah, 2)} وأعاد قوله ${again} ${citation(surah, ayah)} للتأكيد.`;
        const id = add('body', text, [
          span(text, again, 'quran', ref),
          span(text, citation(surah, ayah), 'quran_ref', ref),
        ]);
        lemmas.push({ ayah: ref, blockId: id });
      } else {
        add('body', commentary(surah, ayah, 2));
      }
    }

    if (surah.number === SUBENTRY_SURAH) {
      const childId = subentryNodeId(surah.number);
      tocNodes.push({ id: childId, bookId: BOOK, parentId: nodeId, title: 'مسألة', pageIndex, order: tocNodes.length, depth: 1 });
      push(pageId, childId, surah.number, 'chapter_title', 'مسألة');
      push(pageId, childId, surah.number, 'body', `مسألة تجريبية في آخر سورة ${surah.name}، كتبت للتحقق وليست من كتاب حقيقي.`);
      push(pageId, childId, surah.number, 'body', 'تتمة المسألة التجريبية: كلام موضوع يكمل شرح الآية الأخيرة قبل السورة التالية.');
    }
  });

  // A closing chapter after the last sūrah, on its own page.
  const closingNode = tocNodeId('closing');
  tocNodes.push({ id: closingNode, bookId: BOOK, parentId: null, title: 'خاتمة الكتاب', pageIndex: SURAHS.length + 2, order: tocNodes.length, depth: 0 });
  const closingPage = page(SURAHS.length + 2);
  push(closingPage, closingNode, 'closing', 'chapter_title', 'خاتمة الكتاب');
  push(closingPage, closingNode, 'closing', 'body',
    'خاتمة تجريبية كتبت للتحقق من مشاركة الفصول وليست من كتاب حقيقي، يحمد فيها المؤلف ربه على التمام.');

  return { blocks, tocNodes, pages, entities, bySurah, lemmaOf, lemmas, earlyQuotation };
}

const BUILT = build();

/** The shared sūrah's TOC node and title, as the reader shows it. */
export const SHARED_NODE = tocNodeId(SHARED_SURAH);
export const SHARED_TITLE = surahTitle(SURAHS.find((surah) => surah.number === SHARED_SURAH));
/** The shared chapter's block ids, in reading order: what a visitor must see. */
export const SHARED_BLOCKS = BUILT.bySurah.get(SHARED_SURAH);
/** The lemma block of each āyah of the shared sūrah. */
export const LEMMA_BLOCKS = BUILT.lemmaOf;
/**
 * Every lemma of the book in reading order, as { ayah: "s:a", blockId }: the
 * sequence ayahUnits must find, REQUOTED's repetition included.
 */
export const LEMMAS = BUILT.lemmas;
/** Block ids by sūrah number, in reading order; 0 is the preface and 'closing' the closing chapter. */
export const BLOCKS_BY_SURAH = BUILT.bySurah;
/** The commentary paragraph quoting EARLY_QUOTATION ahead of time. */
export const EARLY_QUOTATION_BLOCK = BUILT.earlyQuotation;

const textOf = (id) => BUILT.blocks.find((block) => block.id === id).text;
const lastOf = (surahNumber) => BUILT.bySurah.get(surahNumber).at(-1);

// ---- cards and marks ---------------------------------------------------------
//
// Two cards and two marks inside the shared sūrah, and one of each kind that
// must stay behind: a card that starts in the sūrah before and ends on the
// shared sūrah's heading (both ends in range, or it is not carried:
// share/buildBundle.ts), a card in the sūrah after, and a mark in the sūrah
// before. The first card carries a cost and usage, which buildBundle strips.

/** What the visitor must see in the card panel. */
export const CARD_ENGLISH = 'The first lemma, in a placeholder translation written for this check.';

function card(id, startBlockId, startOffset, endBlockId, endOffset, english, extra = {}) {
  return {
    id, bookId: BOOK, kind: 'translation', startBlockId, startOffset, endBlockId, endOffset,
    createdAt: 1_772_000_000_000, collapsed: false,
    sourceText: startBlockId === endBlockId ? textOf(startBlockId).slice(startOffset, endOffset) : textOf(startBlockId),
    segments: [{ type: 'prose', arabic: '', english, source: 'model' }],
    coverage: 1, reachedEnd: true, profileId: 'profile-study-circle', promptVersion: 1, glossaryHash: 'synthetic',
    providerId: 'gemini', model: 'gemini-3.7-flash', cacheKey: `synthetic-${id}`, status: 'complete',
    usage: { inputTokens: 1200, outputTokens: 300, cacheReadTokens: 0, cacheWriteTokens: 0 }, costUsd: null,
    ...extra,
  };
}

function mark(id, kind, scope, startBlockId, startOffset, endBlockId, endOffset) {
  return {
    id, bookId: BOOK, startBlockId, startOffset, endBlockId, endOffset, kind, scope,
    note: null, createdAt: 1_772_000_000_000, collapsed: false,
  };
}

const firstLemma = LEMMA_BLOCKS.get(1);
const firstCommentary = SHARED_BLOCKS[SHARED_BLOCKS.indexOf(firstLemma) + 1];
const pairLemma = LEMMA_BLOCKS.get(2);
const laterCommentary = SHARED_BLOCKS[SHARED_BLOCKS.indexOf(LEMMA_BLOCKS.get(5)) + 1];
const sharedHeading = SHARED_BLOCKS[0];
const nextSurah = SURAHS[SURAHS.findIndex((surah) => surah.number === SHARED_SURAH) + 1].number;
const prevSurah = SURAHS[SURAHS.findIndex((surah) => surah.number === SHARED_SURAH) - 1].number;

const CARDS = [
  card('card-lemma', firstLemma, 0, firstLemma, textOf(firstLemma).length, CARD_ENGLISH, {
    costUsd: 0.0042,
  }),
  card('card-commentary', firstCommentary, 0, firstCommentary, 40,
    'Part of the first commentary paragraph, in a placeholder translation.'),
  card('card-straddling', lastOf(prevSurah), 0, sharedHeading, textOf(sharedHeading).length,
    'A placeholder translation across two sūrahs.'),
  card('card-elsewhere', BUILT.bySurah.get(nextSurah)[2], 0, BUILT.bySurah.get(nextSurah)[2], 20,
    'A placeholder translation in the next sūrah.'),
];

const MARKS = [
  mark('mark-read', 'read', 'block', pairLemma, 0, pairLemma, textOf(pairLemma).length),
  mark('mark-skip', 'skip', 'span', laterCommentary, 10, laterCommentary, 60),
  mark('mark-elsewhere', 'read', 'block', lastOf(prevSurah), 0, lastOf(prevSurah), textOf(lastOf(prevSurah)).length),
];

/**
 * A card added after the first publish, for an update to carry: on the
 * sūrah's introduction, near the top, so a visitor sees it without scrolling.
 */
export const ADDED_ENGLISH = 'The introduction, in a placeholder translation added after the first publish.';
export function addedCard() {
  const intro = SHARED_BLOCKS[1];
  return card('card-added', intro, 0, intro, textOf(intro).length, ADDED_ENGLISH);
}

/** What a bundle of the shared sūrah must carry, by id. */
export const SHARED_CARDS = ['card-lemma', 'card-commentary'];
export const SHARED_MARKS = ['mark-read', 'mark-skip'];
export const SHARED_ENTITIES = ['entity-lemma'];
/** Every entity row the book is seeded with, which the reader's open must keep. */
export const SEEDED_ENTITIES = BUILT.entities.map((entity) => [entity.id, entity.reference]);

/** Every row, by store: the book, its pages, TOC, blocks, entities, cards and marks. */
export function tafsirRows() {
  return {
    books: [{
      id: BOOK, shamelaId: SHAMELA_ID, title: BOOK_TITLE, author: 'مؤلف تجريبي', publisher: '', edition: '',
      volumeCount: 1, category: 'التفسير', structureProfile: 'generic', importedAt: 1_772_000_000_000,
      importStatus: 'complete', totalPages: BUILT.pages.length, fetchedPages: BUILT.pages.length,
      volumeStarts: [1], hadithCollection: null, role: 'reading',
      // No name index and no ḥadīth collection are imported, so 0 and no
      // stamp say the entities are current: the reader keeps the seeded entity
      // row instead of detecting afresh (quran/entityService.ts,
      // ensureEntities), which would drop the lemma known only by it.
      nameIndexSize: 0,
    }],
    pages: BUILT.pages,
    tocNodes: BUILT.tocNodes,
    blocks: BUILT.blocks,
    entities: BUILT.entities,
    cards: CARDS,
    marks: MARKS,
  };
}
