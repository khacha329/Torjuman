// A synthetic tafsīr, for the shared-chapter check (scripts/verify-share.mjs).
//
// docs/plans/share-updates.md, step 1: the check publishes a chapter of this
// book and opens it as a visitor, on today's code; later steps add āyah
// ranges (rubʿ, ḥizb, a short sūrah), and those need a book shaped the way a
// tafsīr is, which none of the other fixtures are:
//
//   - the table of contents has one node per sūrah (and the author's preface),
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
//     one from earlier in the same sūrah), which must never move a boundary.
//
// The references are arbitrary for now (short sūrahs, so the book is small).
// Step 7 of the plan re-chooses them around two consecutive rubʿ starts read
// from src/quran/divisions.ts; SURAHS below is the one place to change.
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

export const BOOK = 'shamela-880100';
export const SHAMELA_ID = 880100;
export const BOOK_TITLE = 'تفسير تجريبي للتحقق من المشاركة';

/** The sūrahs in the book, in order: number, name, āyāt. */
export const SURAHS = [
  { number: 103, name: 'العصر', ayat: 3 },
  { number: 104, name: 'الهمزة', ayat: 9 },
  { number: 105, name: 'الفيل', ayat: 5 },
];

/** The sūrah the check shares as a chapter, and whose rows carry the special cases. */
export const SHARED_SURAH = 104;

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

  SURAHS.forEach((surah, index) => {
    const pageIndex = index + 2;
    const pageId = page(pageIndex);
    const nodeId = tocNodeId(surah.number);
    tocNodes.push({ id: nodeId, bookId: BOOK, parentId: null, title: surahTitle(surah), pageIndex, order: index + 1, depth: 0 });
    const add = (type, text, spans) => push(pageId, nodeId, surah.number, type, text, spans);

    // The heading and the introduction, before the first lemma.
    add('chapter_title', surahTitle(surah));
    add('body', `مقدمة تجريبية لسورة ${surah.name}: فيها عدد آياتها ومكان نزولها وفضلها، كتبت للتحقق وليست من كتاب حقيقي.`);

    const shared = surah.number === SHARED_SURAH;
    for (let ayah = 1; ayah <= surah.ayat; ayah++) {
      const form = shared ? SHARED_FORMS[ayah] : 'block';
      if (form === undefined) continue; // the second āyah of a pair
      const ref = `${surah.number}:${ayah}`;
      const verse = `﴿${verseFiller(surah, ayah)}﴾`;
      let lemma;
      if (form === 'block' || form === 'bare-verse') {
        const text = `${verse} ${citation(surah, ayah)}`;
        lemma = add('quran', text, [
          span(text, verse, 'quran', form === 'block' ? ref : undefined),
          span(text, citation(surah, ayah), 'quran_ref', ref),
        ]);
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
      }
      if (shared) lemmaOf.set(ayah, lemma);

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
      } else {
        add('body', commentary(surah, ayah, 1));
      }
      add('body', commentary(surah, ayah, 2));
    }
  });

  return { blocks, tocNodes, pages, entities, bySurah, lemmaOf };
}

const BUILT = build();

/** The shared sūrah's TOC node and title, as the reader shows it. */
export const SHARED_NODE = tocNodeId(SHARED_SURAH);
export const SHARED_TITLE = surahTitle(SURAHS.find((surah) => surah.number === SHARED_SURAH));
/** The shared chapter's block ids, in reading order: what a visitor must see. */
export const SHARED_BLOCKS = BUILT.bySurah.get(SHARED_SURAH);
/** The lemma block of each āyah of the shared sūrah. */
export const LEMMA_BLOCKS = BUILT.lemmaOf;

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
