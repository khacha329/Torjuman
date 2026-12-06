import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import type { Block, Book } from '../types';
import { DISPLAY_MARK_CLASS, expandHonorifics, letterFold, markedPattern } from '../lib/arabic';
import { recordRetrieval } from '../services/retrievalLog';

// Finding a ḥadīth's commentary in an imported sharḥ, by its own words.
//
// ---------------------------------------------------------------------------
// Why the matn is the key, and a number is not
//
// Riyāḍ aṣ-Ṣāliḥīn numbers its ḥadīth 1..1896. Ṣaḥīḥ Muslim numbers its own
// differently, Sharḥ an-Nawawī follows Muslim, and Fatḥ al-Bārī follows
// al-Bukhārī. There is no arithmetic between those numberings, so linking them
// means a cross-reference table — thousands of hand-verified pairs, per work,
// wrong in a way nobody would notice until a lesson.
//
// The text itself is the key that every work already shares. Searching for the
// matn finds the passage in whichever commentary is imported, with no table to
// build and none to maintain.
//
// ---------------------------------------------------------------------------
// Shingles, because narrations differ
//
// An exact substring search is the obvious implementation and it fails on
// exactly the cases that matter. The same ḥadīth reaches two collections
// through different chains, and the wording differs — a clause added, a synonym,
// a different opening formula. `searchBlocks` finds a literal substring, so one
// changed word in the middle defeats the whole query.
//
// So the matn is cut into overlapping short runs and each is searched
// separately. A block that matches several independent runs is the passage,
// even where no single long run matches. This is the approach verse detection
// already uses against the muṣḥaf, applied to a corpus that is stored rather
// than bundled.
//
// ---------------------------------------------------------------------------
// Not an-Nawawī
//
// Nothing here names a work. A commentary is any imported `reference` book in
// Shamela's own «شروح الحديث» category, which is metadata the importer already
// stores — so Fatḥ al-Bārī, Sharḥ an-Nawawī and anything else the reader adds
// appear as siblings, in one list, with no code change and no special case.
// ---------------------------------------------------------------------------

/** Shamela's own category for ḥadīth commentaries. */
export const COMMENTARY_CATEGORY = 'شروح الحديث';

export function isCommentaryWork(book: Book): boolean {
  return book.role === 'reference' && book.category.includes(COMMENTARY_CATEGORY);
}

/**
 * Words per shingle.
 *
 * Four is short enough to survive a differing clause and long enough not to be
 * a common phrase: «قال رسول الله صلى» would match half the book, but four
 * content words from the middle of a matn are effectively unique to it.
 */
const SHINGLE_WORDS = 4;

/** How many shingles to try. Bounds the work at ten passes over the index. */
const MAX_SHINGLES = 10;

/**
 * Hits a shingle may have. One matching more blocks than this is generic and
 * is dropped, not counted as evidence.
 *
 * It used to contribute its first 40 hits in book order, and that is where the
 * wrong cards came from: 40 of Fatḥ al-Bārī's 280 shingles (26 of al-Minhāj's)
 * match more than 40 blocks, so two generic runs met in an early block — Hady
 * al-Sārī, Nawawī's introduction — and outscored the real passage (the
 * reference-works audit, FOUND_ISSUES 227). Dropping them, measured on 30
 * Riyāḍ ḥadīth: Fatḥ right 20 → 21, wrong 4 → 2; al-Minhāj right 13 → 13,
 * wrong 5 → 2; three ḥadīth present in a book are no longer found, since
 * their only distinctive shingles were the generic ones (the owner's Q9:
 * dropping alone, which measured the same as dropping with the front matter
 * left out of the search).
 */
const PER_SHINGLE_LIMIT = 40;

/**
 * Independent shingles a block must match to be accepted.
 *
 * Two, not one. A single four-word run can coincide — formulaic openings recur
 * across ḥadīth — and returning the wrong commentary for a ḥadīth the reader is
 * about to teach from is worse than returning nothing. Two runs from different
 * parts of the same matn landing in the same block is not a coincidence.
 */
const MIN_SHINGLE_HITS = 2;

/** How far the commentary may run before it is cut off. */
const MAX_COMMENTARY_BLOCKS = 60;

export interface SharhPassage {
  book: Book;
  /** The block in the commentary carrying the matn. */
  matnBlock: Block;
  /** What follows it, up to the next ḥadīth. */
  commentary: Block[];
  /** How many independent shingles landed here, of how many tried (a generic one, dropped, is not counted as tried). */
  shingleHits: number;
  shinglesTried: number;
  /** True when the commentary hit the cap rather than a boundary. */
  truncated: boolean;
}

/**
 * Everything in a matn block that is not the ḥadīth's own words.
 *
 * Measured against a real lookup, only two of ten shingles drawn from a matn
 * block were actual matn. The rest were apparatus, and every piece of it is
 * guaranteed NOT to appear in another book:
 *
 *   ٤-            the collection's own entry number
 *   وعن فلان …    ITS isnād. Riyāḍ's chain is not Bukhārī's and not Muslim's,
 *                 so shingling the narrator searches for the one thing the two
 *                 books are certain to disagree about.
 *   رواه مسلم     the takhrīj line, which is this editor's, not the matn
 *   وفي رواية     an editorial aside introducing a variant
 *
 * Stripping them is not a heuristic tightening of the match — it is removing
 * text that was never searchable in the first place.
 */
const ENTRY_NUMBER = /^\s*[0-9٠-٩]+\s*[-–—]\s*/;

// A word's edges. JavaScript's `\b` knows only ASCII word characters, so in
// Arabic it marks no edge at all; a letter or a combining mark on the far
// side means the match is inside a word. Until FOUND_ISSUES 74 neither
// pattern below had an edge: «رواه» matched inside «ورواه» and «فرواه», and
// «أنه قال» stopped at the start of «قالوا», so the cut left «و», «ف» or «وا»
// in the edge shingle, which then could not hit.
const WORD_START = '(?<![\\p{L}\\p{M}])';
const WORD_END = '(?![\\p{L}\\p{M}])';

// The formulae as a book may print them, vowelled or bare. Until FOUND_ISSUES
// 75 they were literal bare letters run over the raw block text, before
// `normalize`, so «رَوَاهُ» or «رَضِيَ اللَّهُ عَنْهُ» never matched and a book
// printed vowelled kept its takhrīj and isnād in the shingles. Each is now
// written as before and widened by `markedPattern` (lib/arabic.ts): every
// letter may carry its ḥarakāt, superscript alef, Qurʾānic marks, the small
// high signs (honorific signs among them, since FOUND_ISSUES 89) or tatweel,
// and nothing else changes. No letter variant is folded. A first version did
// fold them, as the reader's search does, and «أن رسول الله» then matched the
// «ان» at the end of «كان رسول الله», the commonest narrative opening, and
// opened an isnād there (review of 6e195fd). The cut is made in the raw text,
// which every caller expects back.
const printed = markedPattern;

/** Any marks a letter carries, as `markedPattern` allows them. */
const MARKS = `[${DISPLAY_MARK_CLASS}]*`;

/**
 * At most `max` printed letters, lazily, each with whatever marks it carries,
 * so that a window measures a vowelled text as it measures a bare one.
 * Counted in code points, «رَضِيَ اللَّهُ عَنْهُ» (21) is nearly twice as long as
 * «رضي الله عنه» (12), and the isnād's 160 would hold little more than half
 * the chain. A letter is anything but a mark (and but `excluded`), so a run of
 * marks is read one way only.
 */
const letters = (excluded: string, max: number) =>
  `(?:[^${DISPLAY_MARK_CLASS}${excluded}]${MARKS}){0,${max}}?`;

/**
 * `printed(written)` with its last letter, a yāʾ, also matched as alif
 * maqṣūra: «رضى», «النبى» for «رضي», «النبي». 33 matn blocks of the owner's
 * book 9260 print «رضى الله عنه», and the isnād was kept in their shingles
 * (FOUND_ISSUES 96). Only this one letter, only at the end of these words:
 * folding every variant, the hamza too, made «أن رسول الله» match the «ان» of
 * «كان رسول الله» (review of 6e195fd), and no matn block of the owner's books
 * prints a bare «ان رسول الله» or «انه قال».
 */
function maqsura(written: string): string {
  return `${printed(written.slice(0, -1))}[يى]${MARKS}`;
}

/**
 * The isnād runs to its closer; the matn starts after it. Only the closer
 * that ends the match, «أنه قال», needed an edge, since only it decides where
 * the cut falls. The phrases that open the isnād are unanchored, as they were
 * before 74: one inside a longer word («وعن النبي», «بأن رسول الله») still
 * opens it.
 *
 * «رضي الله عنه» is also read as the one sign turath.io prints for it, ﵁ (and
 * ﵂ ﵃ ﵄ ﵅ for عنها, عنهم, عنهما, عنهن), as `COMPANION_FORMULA` in
 * shamela/structure.ts reads it. Until FOUND_ISSUES 186 only the spelled words
 * opened the isnād, so in a book imported from turath «عن أبي هريرة ﵁ قال:»
 * kept its isnād in the shingles; a crawled book, which spells the words, never
 * did. «أن رسول الله ﷺ» needs nothing: the sign is one more letter inside the
 * 40-letter run before «قال».
 */
const ISNAD_CLOSER = new RegExp(
  // Marks before the first letter too, which `.` used to step over.
  `^${MARKS}` +
    letters('', 160) +
    `(?:${maqsura('رضي')}\\s+${printed('الله عنه')}(?:${printed('ما')}|${printed('م')}|${printed('ا')})?` +
    `|[﵁﵂﵃﵄﵅]|${printed('أن رسول الله')}|${maqsura('عن النبي')})` +
    letters(':؛.', 40) +
    `(?:${printed('قال')}\\s*[:؛]|${printed('قالت')}\\s*[:؛]` +
    `|${printed('أن')}(?:${printed('ه')})?\\s+${printed('قال')}${WORD_END}|:)`,
  'u',
);

/**
 * The takhrīj tail and anything after it, from the start of the word that
 * opens it. «ورواه», «فأخرجه» and «ومتفق عليه» are the same formulae with the
 * conjunction written on, so the conjunction goes with them rather than being
 * left behind: the cut falls one letter earlier than it did before 74, at the
 * conjunction. Any other letter before the formula puts it inside a longer
 * word, and it no longer cuts there at all.
 */
const TAKHRIJ = new RegExp(
  `${WORD_START}(?:(?:[وف]${MARKS})?` +
    `(?:${printed('رواه')}|${printed('أخرجه')}|${printed('متفق عليه')})` +
    `|${printed('وفي رواية')})[\\s\\S]*$`,
  'u',
);

/**
 * The text before its takhrīj tail, the isnād left on. For measuring a
 * dataset entry's matn (hadithShortQuote.ts, `shareOfMatnByCount`): the
 * entry's chain is measured there by `isnadEnd`, which reads the dataset's
 * chains, while ISNAD_CLOSER above reads a book's. It cuts at the first
 * formula anywhere in the text, as `stripApparatus` does, not only at a
 * closing one.
 */
export function stripTakhrij(text: string): string {
  return text.replace(TAKHRIJ, '').trim();
}

export function stripApparatus(matn: string): string {
  let text = matn.replace(ENTRY_NUMBER, '');

  const isnad = ISNAD_CLOSER.exec(text);
  if (isnad) text = text.slice(isnad[0].length);

  text = text.replace(TAKHRIJ, '');
  return text.trim();
}

/**
 * The comparison form: normalised AND stripped of punctuation.
 *
 * `normalize` deliberately keeps punctuation, because block search is a
 * substring search over text the reader typed. Here it is fatal. The book
 * prints «قال: كنا مع النبي» and doubles its quotation brackets, so a shingle
 * carries a colon or «((» and then has to find the same mark, in the same
 * place, in a different editor's typesetting. It never does.
 *
 * Honorific signs are written out first (`expandHonorifics`): the dataset and
 * a crawled book spell «صلى الله عليه وسلم», a book imported from turath.io
 * prints ﷺ, and `letterFold` alone drops the sign, so every shingle that
 * crossed one held words the dataset's text does not have in that order and
 * missed (FOUND_ISSUES 186). Written out, a turath book's matn folds to what
 * the crawled copy of the same page folds to; a crawled book has no sign and
 * folds as before.
 */
export const matnFold = (text: string): string => letterFold(expandHonorifics(text));

/**
 * Overlapping word-runs drawn evenly across the matn.
 *
 * Spread rather than consecutive: ten shingles from the opening words would all
 * fail together on a narration whose opening formula differs, which is the
 * commonest difference of all. Sampling across the whole matn means a divergent
 * opening costs one shingle, not all of them.
 */
export function matnShingles(matn: string, count = MAX_SHINGLES): string[] {
  // Apparatus first, then punctuation. Both must go before the text is cut into
  // runs, or a stripped mark leaves a shingle straddling a gap that was never
  // in the other book either.
  const words = matnFold(stripApparatus(matn)).split(' ').filter(Boolean);
  if (words.length < SHINGLE_WORDS) return [];

  const last = words.length - SHINGLE_WORDS;
  const wanted = Math.min(count, last + 1);
  const shingles: string[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < wanted; i++) {
    const at = wanted === 1 ? 0 : Math.round((i * last) / (wanted - 1));
    const shingle = words.slice(at, at + SHINGLE_WORDS).join(' ');
    if (!seen.has(shingle)) {
      seen.add(shingle);
      shingles.push(shingle);
    }
  }

  return shingles;
}

/** Every imported work that could carry a commentary on a ḥadīth. */
export async function commentaryWorks(storage: StorageAdapter): Promise<Book[]> {
  const books = await storage.listBooks();
  return books.filter(isCommentaryWork);
}

/**
 * The passage in `book` that carries this matn, and the commentary after it.
 *
 * Returns null when nothing matched well enough, which is a normal answer: not
 * every ḥadīth in one collection is commented on in another.
 */
export async function findSharh(
  storage: StorageAdapter,
  book: Book,
  matn: string,
): Promise<SharhPassage | null> {
  const shingles = matnShingles(matn);

  const note = (
    outcome: 'hit' | 'no-match' | 'data-absent' | 'lookup-failed',
    summary: string,
    extra: [string, string][] = [],
  ) =>
    recordRetrieval({
      kind: 'hadith',
      outcome,
      query: `sharḥ in ${book.title}`,
      summary,
      detail: [
        ['bookId', book.id],
        ['shingles tried', String(shingles.length)],
        ['first shingle', shingles[0] ?? '(none)'],
        ...extra,
      ],
    });

  if (shingles.length === 0) {
    note('lookup-failed', 'The matn was too short to build a search key from.');
    return null;
  }

  // Score by how many DISTINCT shingles reach each block. A block matching one
  // shingle twice is not better evidence than a block matching it once.
  const score = new Map<string, { block: Block; hits: number }>();
  // Asked for one more than the limit, so a generic shingle shows itself and
  // is dropped (PER_SHINGLE_LIMIT says why).
  const generic: string[] = [];

  for (const shingle of shingles) {
    const hits = await storage.searchBlocksLoose(book.id, shingle, PER_SHINGLE_LIMIT + 1);
    if (hits.length > PER_SHINGLE_LIMIT) {
      generic.push(shingle);
      continue;
    }
    for (const hit of hits) {
      const existing = score.get(hit.block.id);
      if (existing) existing.hits += 1;
      else score.set(hit.block.id, { block: hit.block, hits: 1 });
    }
  }

  const best = [...score.values()].sort(
    (a, b) => b.hits - a.hits || a.block.order - b.block.order,
  )[0];
  const tried = shingles.length - generic.length;
  const dropped: [string, string][] =
    generic.length > 0
      ? [[`generic shingles dropped (over ${PER_SHINGLE_LIMIT} blocks each)`, generic.join(' | ')]]
      : [];

  if (!best || best.hits < MIN_SHINGLE_HITS) {
    note(
      'no-match',
      best
        ? `The best block matched only ${best.hits} of ${tried} shingles, ` +
            `below the ${MIN_SHINGLE_HITS} needed. No passage is shown rather than ` +
            `a passage that might be a different ḥadīth.`
        : tried === 0
          ? `Every shingle of the matn is generic in this work (each matches over ${PER_SHINGLE_LIMIT} blocks), so none is evidence.`
          : 'No block in this work matched any part of the matn.',
      [['blocks touched', String(score.size)], ...dropped],
    );
    return null;
  }

  const { commentary, truncated } = await followingBlocks(storage, best.block);

  note('hit', `Matched ${best.hits} of ${tried} shingles.`, [
    ['block', best.block.id],
    ['commentary blocks', String(commentary.length)],
    ['runners-up', String(score.size - 1)],
    ...dropped,
  ]);

  return {
    book,
    matnBlock: best.block,
    commentary,
    shingleHits: best.hits,
    shinglesTried: tried,
    truncated,
  };
}

/**
 * The page index a block sits on.
 *
 * Page ids are built as `${bookId}:p${pageIndex}` — by IdbStorageAdapter.getPage
 * and by the importer, in one format — and this is the only way back from a
 * block to the page after it without loading the whole book. Null when the id
 * does not have that shape, in which case the commentary stops at the end of
 * the block's own page rather than guessing.
 */
function pageIndexOf(pageId: string): number | null {
  const match = /:p(\d+)$/.exec(pageId);
  return match ? Number(match[1]) : null;
}

/**
 * Blocks after the matn, to the next ḥadīth.
 *
 * Walks page by page rather than loading the book: a six-volume sharḥ is tens
 * of thousands of blocks, and this runs when the reader taps a button and
 * expects an answer.
 */
async function followingBlocks(
  storage: StorageAdapter,
  matnBlock: Block,
): Promise<{ commentary: Block[]; truncated: boolean }> {
  const commentary: Block[] = [];
  let pageIndex = pageIndexOf(matnBlock.pageId);
  let pageId: string | null = matnBlock.pageId;

  while (pageId && commentary.length < MAX_COMMENTARY_BLOCKS) {
    const blocks = await storage.listBlocksForPage(pageId);

    for (const block of blocks) {
      if (block.order <= matnBlock.order) continue;
      // The next ḥadīth ends this one's commentary. Its own matn block is not
      // included: it belongs to the next entry, not this one.
      if (block.type === 'hadith_matn') {
        return { commentary, truncated: false };
      }
      commentary.push(block);
      if (commentary.length >= MAX_COMMENTARY_BLOCKS) {
        return { commentary, truncated: true };
      }
    }

    if (pageIndex === null) break;
    pageIndex += 1;
    const next = await storage.getPage(matnBlock.bookId, pageIndex);
    pageId = next ? next.id : null;
  }

  return { commentary, truncated: commentary.length >= MAX_COMMENTARY_BLOCKS };
}
