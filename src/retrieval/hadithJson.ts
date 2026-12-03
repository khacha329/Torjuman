import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import type { HadithJsonEntry, HadithNumbers, QulEntry, QulResource } from '../types';
import { expandHonorifics, letterFold, normalize } from '../lib/arabic';
import { COMMENTARY_CATEGORY, matnShingles, stripApparatus } from './sharh';

// The hadith-json dataset (github.com/AhmedBaset/hadith-json, scraped from
// sunnah.com) as a local ḥadīth source.
//
// ---------------------------------------------------------------------------
// What it supplies, and what it does not
//
// The English — narrator line plus text — and nothing else. The Arabic in the
// file is kept only to prove identity (below); the reader keeps seeing the
// book's own matn. Gradings still come from dorar. The English counts as a
// verified translation (it is sunnah.com's, attributed as such), so showing it
// does not touch the rule that scripture is never machine-translated.
//
// It is personal data the user imports and it is never committed or bundled
// (see .gitignore and docs/RESOURCES.md). The rows live in the QUL resource
// store as kind 'hadith-json'; see types/qul.ts for why.
//
// ---------------------------------------------------------------------------
// Numbers: trust the position, not `idInBook`
//
// The dataset's `idInBook` is not the number a book prints. In the Riyāḍ file
// it is unique over 1–1896 but ordered by *file* position, and the file lists
// «كتاب المقدمات» (chapter id 0, 679 ḥadīth, the real beginning of the book —
// «إنما الأعمال بالنيات» is its first) after chapters 1–19, so `idInBook`
// calls the intentions ḥadīth number 1218. Another export of the same data
// restarts `idInBook` in each chapter. Both are handled by ignoring it: the
// continuous number is the cumulative position over the chapters sorted by
// chapter id, each chapter in `idInBook` order. `idInBook` is kept on the row
// only so the import screen can say how many numbers it disagrees with.
//
// ---------------------------------------------------------------------------
// And not even that, alone
//
// A number is only a candidate. The sharḥ's numbering is its own and has been
// seen to drift from sunnah.com's, and showing the English of a different
// ḥadīth under a matn is far worse than showing none. So the candidate is
// confirmed by comparing the book's matn with the dataset's Arabic, with the
// same four-word shingles the sharḥ lookup uses (`matnShingles`: apparatus
// stripped, letters folded, drawn evenly across the matn). When the number
// misses, the neighbouring numbers are tried by text. When nothing agrees, no
// English is shown and the sheet says so.
// ---------------------------------------------------------------------------

export interface HadithJsonCollection {
  /** The sunnah.com slug; also the prefix of the references the book detects. */
  slug: string;
  /** What the file's own metadata calls it, lower-cased, any of which matches. */
  titles: string[];
  /** Arabic title as the file prints it, matched after folding. */
  arabicTitle: string;
  displayName: string;
  /** The file's name in the dataset's repository (db/by_book/…), as the owner downloads it. */
  fileName: string;
  /** The count the file's metadata claims; a different count is refused. */
  length: number;
  /**
   * Whether the number the importer derives is one the owner would cite.
   *
   * True where it was checked against the book itself (Riyāḍ: the sharḥ's
   * printed numbers match, 412 and 413 included). False where it is only the
   * dataset's own running index: Bukhārī agrees with the standard numbering at
   * the start («إنما الأعمال بالنيات» is 1, «بني الإسلام على خمس» is 8) but the
   * file has 7,277 ḥadīth against the standard 7,563, so by the end it is 286
   * behind: the closing ḥadīth («كلمتان حبيبتان إلى الرحمن», standard 7563) is
   * the file's last row, 7277, and its two earlier occurrences (standard 6406
   * and 6682) are 6167 and 6438;
   * Muslim's matches neither the standard nor sunnah.com's (the five pillars,
   * standard 16, are 110–112 here), and its introduction is listed last like
   * Riyāḍ's. For those, text is the identification and the number must not be
   * printed as a citation. Measured with `npm run measure:hadith-corpus`.
   */
  citableNumbers: boolean;
  /**
   * Title fragments a commentary on this collection carries («فتح الباري بشرح
   * البخاري»), for `sharhCollectionFor`. Only on the six main books whose
   * numbers are not citable: Riyāḍ and the Forty are recognised by
   * `hadithCollectionFor` and keep their number-first path. Mālik and Aḥmad
   * have none yet (owner's answer to Q16).
   */
  sharhTitles?: string[];
  /**
   * Where a cited number may land in this dataset, for a short quotation
   * (hadithShortQuote.ts): from `behind` below the cited number to `ahead`
   * above it. Absent means ±NEIGHBOUR_WINDOW, the window the number path uses.
   * Bukhārī's `ahead` is written as 10, not NEIGHBOUR_WINDOW, because this
   * table is built before that constant is declared below.
   *
   * Bukhārī had the first, because its drift was measured first: the file is
   * behind the standard numbering by 0 at the start, 239 at standard 6406, 244
   * at 6682 and 286 at the end (`citableNumbers` above), and 241 at 6607 (the
   * owner's «إنما الأعمال بالخواتيم», the file's 6366; measured for the plan,
   * docs/plans/hadith-short-quote.md, Current state). None of those anchors
   * has the file ahead. So 300 behind covers the end with margin, and 10
   * ahead covers small local disorder. Until FOUND_ISSUES 135 every other
   * collection kept ±10 (owner's answers Q1 and Q13 of
   * docs/plans/hadith-short-quote.md), and the window never chose between two
   * ḥadīth. Since 135 Muslim's window is `citedPositions` below, and in
   * Bukhārī, Muslim and Tirmidhī (`numberBreaksTies`) the window may break a
   * tie on a card: where the phrase lies in two families and only one has a
   * member in the window, that one is offered first, beside the other, never
   * opened. Elsewhere the phrase must still lie in one family of the whole
   * collection, and the number only refuses that family when it lies far
   * from the citation.
   *
   * Tirmidhī's since FOUND_ISSUES 135: 10 behind, 100 ahead, the window 127
   * measured. The file runs ahead of the printed numbers as it goes on (+0 at
   * 96, +16 at 1421, +70 at each of 2396, 2403, 2516, 2518 and 2621, the
   * owner's cards' citations confirmed by their words), and has 97 more
   * entries than the 3,956 printed numbers, so the gap at the end is at most
   * that (the end inferred from the counts, not measured).
   */
  citedNumberWindow?: { behind: number; ahead: number };
  /**
   * Where a cited number lands in this file, for a collection whose file
   * follows no offset at all (FOUND_ISSUES 135): pairs of a printed number
   * and the file's position for it, joined by straight lines, and how far
   * either side of the line to look. Used in place of `citedNumberWindow`.
   *
   * Only Muslim has them. sunnah.com, which the file is scraped from, lists
   * every chain of a ḥadīth as its own entry (8a, 8b, 8c …), so the file has
   * 7,459 entries where ʿAbd al-Bāqī's numbering, which books cite, has 3,033,
   * and its introduction comes first in the importer's order: Ḥadīth Jibrīl,
   * Muslim 8, is the file's 92. The pairs are measured on the owner's copy of
   * al-Minhāj (Nawawī's sharḥ, book 1711), which prints ʿAbd al-Bāqī's
   * numbers in brackets: 1,631 of its 2,255 numbered ḥadīth were found in the
   * file by the words the commentary quotes, and each pair here is the median
   * of one stretch of 250 numbers. Against the line, 95 % of those 1,631 lie
   * within 42 of it and 99 % within 143 (the 1 % is mostly the measurement's
   * own misreadings, a quotation of another ḥadīth in the commentary); the
   * owner's cards' 25 Muslim citations confirmed by their words lie within
   * 33, one excepted (a citation 692 off, of another ḥadīth). So 75 either
   * side. Numbers only: no text of the book or the file is here.
   */
  citedPositions?: { anchors: readonly (readonly [number, number])[]; band: number };
  /**
   * Whether a number as books cite it lands within NEIGHBOUR_WINDOW of the
   * same ḥadīth in this file (FOUND_ISSUES 135, measured on the owner's
   * books and cards; `citableNumbers` is the stricter question of whether the
   * file's number may be printed as the citation). Where it does not, the
   * cited number is never asked to find a ḥadīth by itself: the whole
   * collection is searched by text, and the number, carried through
   * `citedNumberWindow` or `citedPositions`, only breaks a tie between
   * ḥadīth the words fit equally (the owner's order of 2026-11-30).
   */
  numbersLineUp: boolean;
}

export const HADITH_JSON_COLLECTIONS: HadithJsonCollection[] = [
  {
    slug: 'riyadussalihin',
    titles: ['riyad as-salihin', 'riyad us-salihin'],
    arabicTitle: 'رياض الصالحين',
    displayName: 'Riyāḍ aṣ-Ṣāliḥīn',
    fileName: 'riyad_assalihin.json',
    length: 1896,
    citableNumbers: true,
    // Book 9260's 1,654 printed numbers: 1,600 confirmed by their matn within
    // ten (1,271 at the number itself, 322 one below it, 7 one to ten above).
    numbersLineUp: true,
  },
  {
    slug: 'nawawi40',
    titles: ['the forty hadith of imam nawawi', 'forty hadith of an-nawawi'],
    arabicTitle: 'الأربعون النووية',
    displayName: 'Nawawī’s Forty (with the two extra)',
    fileName: 'nawawi40.json',
    length: 42,
    citableNumbers: true,
    // 42 entries, the 42 the collection numbers; one card's citation, exact.
    numbersLineUp: true,
  },
  {
    slug: 'bukhari',
    titles: ['sahih al-bukhari'],
    arabicTitle: 'صحيح البخاري',
    displayName: 'Ṣaḥīḥ al-Bukhārī',
    fileName: 'bukhari.json',
    length: 7277,
    citableNumbers: false,
    sharhTitles: ['البخاري'],
    citedNumberWindow: { behind: 300, ahead: 10 },
    // Fatḥ al-Bārī's (book 1673) numbered ḥadīth found by their text: 40 of
    // 45, the file behind by 15 at 627, 75 at 2121, 163 at 3786, 287 at 7558.
    numbersLineUp: false,
  },
  {
    slug: 'muslim',
    titles: ['sahih muslim'],
    arabicTitle: 'صحيح مسلم',
    displayName: 'Ṣaḥīḥ Muslim',
    fileName: 'muslim.json',
    length: 7459,
    citableNumbers: false,
    // Not «مسلم» alone: it is in hundreds of titles that are not about this book.
    sharhTitles: ['صحيح مسلم', 'مسلم بن الحجاج'],
    citedPositions: {
      anchors: [
        [8, 92], [116, 316], [626, 1421], [876, 2029], [1112, 2570], [1368, 3319], [1652, 4259],
        // The last pair is the file's last entry for ʿAbd al-Bāqī's last
        // number, from the counts (the introduction is first, so the book's
        // last ḥadīth is the file's 7,459th), not measured.
        [1875, 4812], [2119, 5506], [2378, 6096], [2613, 6583], [2873, 7133], [3033, 7459],
      ],
      band: 75,
    },
    numbersLineUp: false,
  },
  // The rest of the nine books, measured on 2026-11-22 with
  // `npm run measure:hadith-corpus`. Every file's `idInBook` is unique and
  // continuous; Ibn Mājah lists its chapter 0 last like Riyāḍ and Muslim, the
  // others have none. None has been checked against the standard numbering, so
  // none is citable: Claude's number is a candidate the text must confirm, and
  // the card keeps the reference the model gave. Where the dataset drifts more
  // than NEIGHBOUR_WINDOW from the cited number, only the text index (the plan's
  // steps 2–4) will find it.
  //
  // Left out: ad-Dārimī. The file has 3,406 ḥadīth and no English at all
  // (0.00 MB measured), so it can supply nothing this source exists to supply.
  {
    slug: 'abudawud',
    titles: ['sunan abi dawud'],
    arabicTitle: 'سنن أبي داود',
    displayName: 'Sunan Abī Dāwūd',
    fileName: 'abudawud.json',
    length: 5276,
    citableNumbers: false,
    sharhTitles: ['أبي داود', 'أبى داود'],
    // The owner's cards' citations confirmed by their words: 7 of 7 one or
    // two above the cited number (3236, 3892, 4031 twice, 4950, 4990, 5230).
    numbersLineUp: true,
  },
  {
    slug: 'tirmidhi',
    titles: ["jami' al-tirmidhi", 'jami al-tirmidhi'],
    arabicTitle: 'جامع الترمذي',
    displayName: 'Jāmiʿ at-Tirmidhī',
    fileName: 'tirmidhi.json',
    length: 4053,
    citableNumbers: false,
    sharhTitles: ['الترمذي'],
    citedNumberWindow: { behind: 10, ahead: 100 },
    numbersLineUp: false,
  },
  {
    slug: 'nasai',
    titles: ["sunan al-nasa'i", 'sunan an-nasai'],
    arabicTitle: 'سنن النسائي',
    displayName: 'Sunan an-Nasāʾī',
    fileName: 'nasai.json',
    length: 5768,
    citableNumbers: false,
    // «المجتبى» is the Sunan's own title (al-Mujtabā), which its commentaries name.
    sharhTitles: ['النسائي', 'المجتبى'],
    // One card's citation, two above (157); the file has ten entries more
    // than the 5,758 printed numbers, so the gap stays within ten (inferred).
    numbersLineUp: true,
  },
  {
    slug: 'ibnmajah',
    titles: ['sunan ibn majah'],
    arabicTitle: 'سنن ابن ماجه',
    displayName: 'Sunan Ibn Mājah',
    fileName: 'ibnmajah.json',
    length: 4345,
    citableNumbers: false,
    // `normalize` folds ة to ه, so «ابن ماجة» is covered too.
    sharhTitles: ['ابن ماجه'],
    // One card's citation, two above (3803); four entries more than the
    // 4,341 printed numbers (inferred).
    numbersLineUp: true,
  },
  {
    slug: 'malik',
    titles: ['muwatta malik'],
    arabicTitle: 'موطأ مالك',
    displayName: 'Muwaṭṭaʾ Mālik',
    fileName: 'malik.json',
    length: 1985,
    citableNumbers: false,
    // No citation of it on the owner's books or cards, so not measured, and
    // not treated as lining up.
    numbersLineUp: false,
  },
  {
    // Only 1,374 ḥadīth: the part of the Musnad sunnah.com has translated, not
    // the whole of it. Its running index cannot be the Musnad's numbering.
    slug: 'ahmad',
    titles: ['musnad ahmad ibn hanbal'],
    arabicTitle: 'مسند الإمام أحمد بن حنبل',
    displayName: 'Musnad Aḥmad (the translated part)',
    fileName: 'ahmed.json',
    length: 1374,
    citableNumbers: false,
    numbersLineUp: false,
  },
];

export function hadithJsonCollection(slug: string): HadithJsonCollection | undefined {
  return HADITH_JSON_COLLECTIONS.find((collection) => collection.slug === slug);
}

/**
 * The window around a cited number where a short quotation's ḥadīth may lie:
 * from `behind` below the cited number to `ahead` above it. For a collection
 * with `citedPositions` it is drawn around the file's position for that
 * number, so either side can be negative: Muslim 8 lands at the file's 92, so
 * its window is the file's 17 to 167 (`behind` −9, `ahead` 159, counted from
 * the cited 8). Without `cited` such a collection
 * has the default ±NEIGHBOUR_WINDOW.
 */
export function citedWindowFor(slug: string, cited?: number): { behind: number; ahead: number } {
  const collection = hadithJsonCollection(slug);
  const positions = collection?.citedPositions;
  if (positions && cited !== undefined) {
    const at = Math.round(positionFor(positions.anchors, cited));
    return { behind: cited - (at - positions.band), ahead: at + positions.band - cited };
  }
  return collection?.citedNumberWindow ?? { behind: NEIGHBOUR_WINDOW, ahead: NEIGHBOUR_WINDOW };
}

/** The file's position for a printed number, on the straight lines between the anchors. */
function positionFor(anchors: readonly (readonly [number, number])[], cited: number): number {
  const [first] = anchors;
  if (cited <= first[0]) return first[1] - (first[0] - cited);
  for (let i = 1; i < anchors.length; i++) {
    const [x0, y0] = anchors[i - 1];
    const [x1, y1] = anchors[i];
    if (cited <= x1) return y0 + ((cited - x0) * (y1 - y0)) / (x1 - x0);
  }
  const last = anchors[anchors.length - 1];
  return last[1] + (cited - last[0]);
}

/**
 * Whether a cited number may break a tie between ḥadīth the words fit
 * equally (FOUND_ISSUES 135): a collection whose numbers do not line up with
 * the file's, but whose relation to them was measured (`citedNumberWindow`,
 * `citedPositions`). Bukhārī, Muslim and Tirmidhī. Not Mālik or Aḥmad, whose
 * relation nothing measured; and not a collection whose numbers line up,
 * where the owner's earlier answer stands (Q3 of
 * docs/plans/hadith-short-quote.md: the number never chooses between two).
 */
export function numberBreaksTies(slug: string, numbering?: HadithNumbering): boolean {
  const collection = hadithJsonCollection(slug);
  return (
    // An import numbered as books cite it (a sunnah.com dump, plan step 3)
    // lines up by construction: the owner's earlier answer stands for it too.
    numbering?.kind !== 'sunnah' &&
    collection !== undefined &&
    !collection.numbersLineUp &&
    (collection.citedNumberWindow !== undefined || collection.citedPositions !== undefined)
  );
}

/**
 * The collection a book comments on, when it is a sharḥ of one of the six main
 * books; null otherwise.
 *
 * A book qualifies by Shamela's own «شروح الحديث» category — tested with
 * `includes`, as `isCommentaryWork` does; the hadith-commentary structure that
 * types its matns is given only to an exact match (parseBook.ts), so a book
 * that merely contains the words passes here and finds nothing — AND
 * exactly one collection's title fragment in its `normalize`d title: a title
 * naming two — a zawāʾid or a comparison — is no one collection's sharḥ. The
 * answer is a scope for the text search, never a proof: a book recognised
 * wrongly searches one collection, finds nothing and says so, because the text
 * must still match (plan, Design 8).
 */
export function sharhCollectionFor(book: { title: string; category: string }): string | null {
  if (!book.category.includes(COMMENTARY_CATEGORY)) return null;
  const title = normalize(book.title);
  const named = HADITH_JSON_COLLECTIONS.filter(
    (collection) =>
      !collection.citableNumbers &&
      collection.sharhTitles?.some((fragment) => title.includes(normalize(fragment))),
  );
  return named.length === 1 ? named[0].slug : null;
}

// ------------------------------------------------------------- citability

/**
 * Whether an import's numbers may be printed and linked as citations (plan
 * step 3, owner's answer to Q3: a property of the import, not of the
 * collection). A file converted from sunnah.com's dump is numbered as
 * sunnah.com cites it; a hadith-json file only where its positions were
 * checked against the book (`citableNumbers`: Riyāḍ, the Forty). With no
 * import, the registry's answer.
 *
 * The number printed is the entry's citation (`hadithCitation`, plan step 4).
 */
export function numbersCitable(slug: string, resource?: Pick<QulResource, 'numbering'>): boolean {
  return resource?.numbering === 'sunnah' || (hadithJsonCollection(slug)?.citableNumbers ?? false);
}

/**
 * The same for one entry, where the entry is in hand: an entry of a
 * sunnah.com import is citable only when it carries a number (Nasāʾī has two
 * that do not, Q11), so it is asked of the entry rather than of its import.
 * An entry carries `sunnahNumber` only from such an import (`dumpFields`).
 */
export function entryCitable(slug: string, entry: Pick<HadithJsonEntry, 'number' | 'sunnahNumber'>): boolean {
  return hadithCitation(slug, entry) !== null;
}

/** How an entry is cited: the number as printed, and its sunnah.com page where one can be built. */
export interface HadithCitation {
  /** «8a», «5208, 5209», «Introduction 9», «412». */
  number: string;
  url: string | null;
}

/**
 * The citation of one entry (plan step 4), or null where its number may not
 * be cited (`numbersCitable`). An entry of a sunnah.com import is cited as
 * sunnah.com cites it, which was checked on the site on 2026-12-02:
 * - the number as the dump gives it, with no space before a letter: «8 a» is
 *   «8a», «546 b-d» «546b-d», «884 b, c» «884b, c», as the site names them;
 *   «5208, 5209» stays «5208, 5209», as the page names it (not «5208» alone,
 *   as Design 4 had it: a reader who cited 5209 should see it in the name);
 * - linked where `readSunnahNumber` found a page that opens it, by its first
 *   number and letter (`muslim:8a`, `bukhari:5208`); ranges and slashes are
 *   named and not linked;
 * - «Introduction 9» is named so and not linked: the site addresses its
 *   introduction by narration count (`muslim/introduction/8` is «Introduction
 *   9»), which the dump does not give;
 * - a form not read is printed as given and not linked.
 * Any other citable entry (Riyāḍ, the Forty from hadith-json) is cited by its
 * position, which is its number, as before.
 */
export function hadithCitation(slug: string, entry: Pick<HadithJsonEntry, 'number' | 'sunnahNumber'>): HadithCitation | null {
  const given = entry.sunnahNumber;
  if (given !== undefined) {
    const intro = SUNNAH_INTRODUCTION.exec(given.trim());
    if (intro) return { number: `Introduction ${Number(intro[1])}`, url: null };
    const read = readSunnahNumber(given);
    if (!read) return { number: given, url: null };
    return {
      number: given.trim().replace(/(\d)\s+(?=[a-z])/gi, '$1'),
      url: read.link ? `https://sunnah.com/${slug}:${read.link}` : null,
    };
  }
  return hadithJsonCollection(slug)?.citableNumbers
    ? { number: String(entry.number), url: `https://sunnah.com/${slug}:${entry.number}` }
    : null;
}

/**
 * Whether an entry came from a file converted from sunnah.com's dump: every
 * such entry carries its `urn` (`dumpFieldsValid`), and no hadith-json entry
 * does. Its English is then attributed to the dump, not to hadith-json.
 */
export function fromSunnahDump(entry: Pick<HadithJsonEntry, 'urn'>): boolean {
  return entry.urn !== undefined;
}

/** The attribution shown under the English. */
export const HADITH_JSON_ATTRIBUTION = 'sunnah.com (via hadith-json)';

/** The attribution for English from a file converted from sunnah.com's dump (plan step 4). */
export const SUNNAH_DUMP_ATTRIBUTION = 'sunnah.com (data dump)';

/** The attribution of imported English: the dump's or hadith-json's. */
export function importedAttribution(fromDump: boolean | undefined): string {
  return fromDump ? SUNNAH_DUMP_ATTRIBUTION : HADITH_JSON_ATTRIBUTION;
}

/**
 * sunnah.com's terms ask that an offline copy be refreshed at least monthly
 * (plan Design 7). The same 30 as sunnah.ts's SUNNAH_REFRESH_DAYS for the
 * API's cache; not imported from there, since sunnah.ts imports this file.
 */
export const SUNNAH_REFRESH_DAYS = 30;

const DAY_MS = 86_400_000;

/** The local calendar day of a time, YYYY-MM-DD. */
function localDay(at: number): string {
  const date = new Date(at);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Local midnight of a time's day. */
function localMidnight(at: number): number {
  const date = new Date(at);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Where an import's English came from, and how old the copy is: what Settings lists per collection (plan step 6). */
export interface HadithImportSource {
  kind: 'sunnah' | 'hadith-json';
  /** The dump's newest change to this collection (YYYY-MM-DD), as the file states it; null where it does not. */
  updated: string | null;
  /** The local day the converter wrote the file (YYYY-MM-DD): the copy's date. Null where the file does not state it. */
  converted: string | null;
  /**
   * Calendar days from `converted` to today, in local days, so the date and
   * «(1 day ago)» beside it agree (review of b2c26f0); never below 0, so a
   * date after today (another clock) reads «today». Null when `converted` is.
   */
  ageDays: number | null;
  /** Past SUNNAH_REFRESH_DAYS. An unknown age is never stale (step 2's decision: unknown, not old). */
  stale: boolean;
}

/**
 * The source and age of an import. The age is the copy's, counted from
 * `sourceConvertedAt`, not from `sourceUpdatedAt`: the dump's dates are
 * sunnah.com's last edits to each collection, which can be years before the
 * download (the 2026-06 dump: the Forty 2020-12-10, Riyāḍ 2025-04-27), so
 * counting from them would call a copy made today old. A hadith-json import
 * has neither date and no age.
 */
export function hadithImportSource(
  resource: Pick<QulResource, 'numbering' | 'sourceUpdatedAt' | 'sourceConvertedAt'>,
  now: number,
): HadithImportSource {
  if (resource.numbering !== 'sunnah') return { kind: 'hadith-json', updated: null, converted: null, ageDays: null, stale: false };
  const updated = /^\d{4}-\d{2}-\d{2}/.exec(resource.sourceUpdatedAt ?? '')?.[0] ?? null;
  const at = resource.sourceConvertedAt ? Date.parse(resource.sourceConvertedAt) : Number.NaN;
  if (Number.isNaN(at)) return { kind: 'sunnah', updated, converted: null, ageDays: null, stale: false };
  // Rounded: a day across a daylight-saving change is 23 or 25 hours.
  const ageDays = Math.max(0, Math.round((localMidnight(now) - localMidnight(at)) / DAY_MS));
  return { kind: 'sunnah', updated, converted: localDay(at), ageDays, stale: ageDays > SUNNAH_REFRESH_DAYS };
}

/**
 * sunnah.com's grade of an entry of its dump, as the card's note and the
 * sheet give it: attributed, beside dorar's gradings, never judged by the
 * app (owner's answer to Q5).
 */
export function sunnahGradeLine(grade: string): string {
  return `Grade (sunnah.com): ${grade}`;
}

// ------------------------------------------------------------------ reading

export class HadithJsonFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HadithJsonFormatError';
  }
}

export interface HadithJsonDraftEntry {
  key: string;
  value: HadithJsonEntry;
}

export interface HadithJsonReading {
  collection: HadithJsonCollection;
  name: string;
  entries: HadithJsonDraftEntry[];
  /**
   * A file converted from sunnah.com's dump: its numbering, the dump's date
   * and honorific mode for the resource row, and the `num:` row's map built
   * from the entries' final positions. Absent for a hadith-json file.
   */
  sunnah?: {
    sourceUpdatedAt: string;
    /** `metadata.convertedAt` where it is a date, else '' (an unknown age; step 6). */
    sourceConvertedAt: string;
    honorifics: 'normalize' | 'keep';
    numbers: HadithNumbers;
  };
  /** Facts about what was read, so the user confirms against the real thing. */
  details: string[];
  sample: string;
}

interface RawHadith {
  idInBook: number;
  chapterId: number;
  arabic: string;
  english: { narrator: string; text: string };
  sunnahNumber?: unknown;
  urn?: unknown;
  grade?: unknown;
  matnSpan?: unknown;
}

/** What scripts/sunnah-dump-convert.mjs writes in `metadata.source`. */
export const SUNNAH_DUMP_SOURCE = 'sunnah.com HadithTable dump';

/** The `num:` row's current version (`HadithNumbers.v`). */
// 2 since the review of c3066df: ranges, letter ranges, double letters and
// slashes are read (`readSunnahNumber`). A row of 1 is rebuilt in memory.
export const HADITH_NUMBERS_VERSION = 2;

/**
 * The `num:` row's key. A resource's keys have three shapes that cannot
 * meet: `<slug>:<n>` (a ḥadīth), `idx:<slug>:<part>` (the text index,
 * hadithTextIndex.ts) and `num:<slug>`; no registry slug is `idx` or `num`.
 */
export function hadithNumbersKey(slug: string): string {
  return `num:${slug}`;
}

/** «Introduction 92», as the dump writes Muslim's introduction (83 rows in the 2026-06 dump). */
const SUNNAH_INTRODUCTION = /^introduction\s+(\d+)$/i;

/** Widest numeric range read («3006-3014» is the widest in the 2026-06 dump). */
const SUNNAH_RANGE_MAX = 20;

/**
 * One of sunnah.com's numbers (not an introduction) read: the numbers it
 * answers to, and the page that opens it. Null for a form not read. The
 * 2026-06 dump's forms (measured over the converted files after the review
 * of c3066df: the earlier reader read 27 rows' numbers not at all), each
 * checked on sunnah.com on 2026-12-02 («402b», the same form as «8a», was
 * not opened itself):
 * - «6116», «8 a», «715 aa»: one number; `muslim:8a`, `muslim:715aa`.
 * - «5208, 5209», «8 a, 8 b»: each number; linked by the first, `bukhari:5208`.
 * - «546 b-d», «884 b, c», «1206 b,c»: chains of one number; `muslim:546b`,
 *   `muslim:884b` open them (the site names them «546b-d», «884b, c»).
 * - «5709-5712», «3006-3014»: every number of the range; **not linked**.
 *   `bukhari:5709` opens its row, but `muslim:3006` is not found and
 *   `muslim:3006-3014` opens an unrelated page, so no range is trusted.
 * - «1697/1698 a», «2934/2935»: both numbers; **not linked**, no form found
 *   (`muslim:2934` is the row «2934 a», another ḥadīth).
 */
function readSunnahNumber(given: string): { numbers: number[]; link: string | null } | null {
  const text = given.trim();
  if (!/^\d+[\d\s,a-z/-]*$/i.test(text)) return null;
  const numbers: number[] = [];
  const add = (n: number) => {
    if (!numbers.includes(n)) numbers.push(n);
  };
  let ranged = false;
  let wide = false;
  const rest = text.replace(/(\d+)\s*-\s*(\d+)/g, (_, a: string, b: string) => {
    const from = Number(a);
    const to = Number(b);
    if (to <= from || to - from > SUNNAH_RANGE_MAX) wide = true;
    else for (let n = from; n <= to; n++) add(n);
    ranged = true;
    return ' ';
  });
  if (wide) return null;
  // A range written first keeps its place at the front: «5709-5712» is 5709 first.
  for (const match of rest.matchAll(/\d+/g)) add(Number(match[0]));
  if (numbers.length === 0) return null;
  const lead = /^(\d+)\s*([a-z]{1,2})?(?![a-z])/i.exec(text);
  const link = ranged || text.includes('/') || !lead ? null : `${Number(lead[1])}${(lead[2] ?? '').toLowerCase()}`;
  return { numbers, link };
}

/**
 * The cited numbers one of sunnah.com's numbers answers to, as `num:` map
 * keys: «8 a» → «8»; «5208, 5209» → «5208», «5209»; «5709-5712» → «5709» …
 * «5712»; «1697/1698 a» → «1697», «1698»; «Introduction 92» →
 * «introduction:92»; «6116» → «6116». Empty for a form `readSunnahNumber`
 * does not read.
 */
export function citedNumberKeys(sunnahNumber: string): string[] {
  const intro = SUNNAH_INTRODUCTION.exec(sunnahNumber.trim());
  if (intro) return [`introduction:${Number(intro[1])}`];
  return (readSunnahNumber(sunnahNumber)?.numbers ?? []).map(String);
}

/**
 * The imported resource for a collection: the newest by `importedAt` when
 * there are two. There are two only in the moment of a replacement (the new
 * one is written before the old is deleted), or for good when the tab was
 * killed in that moment; the newest is the one the owner chose last. Before
 * this, readers took the first by name, which a sunnah.com import
 * («… — sunnah.com») loses to the hadith-json one it replaced.
 */
export function hadithResourceFor(resources: readonly QulResource[], slug: string): QulResource | undefined {
  let best: QulResource | undefined;
  for (const resource of resources) {
    if (resource.kind !== 'hadith-json' || resource.collection !== slug) continue;
    if (!best || resource.importedAt > best.importedAt) best = resource;
  }
  return best;
}

interface RawBook {
  metadata?: {
    length?: number;
    arabic?: { title?: string };
    english?: { title?: string };
  };
  chapters?: { id: number; english?: string }[];
  hadiths?: unknown;
}

function isRawHadith(value: unknown): value is RawHadith {
  if (value === null || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  const english = row.english as Record<string, unknown> | null | undefined;
  return (
    typeof row.idInBook === 'number' &&
    typeof row.chapterId === 'number' &&
    typeof row.arabic === 'string' &&
    english !== null &&
    typeof english === 'object' &&
    typeof english.narrator === 'string' &&
    typeof english.text === 'string'
  );
}

function detectCollection(book: RawBook, fileName: string): HadithJsonCollection {
  const english = (book.metadata?.english?.title ?? '').toLowerCase().trim();
  const arabic = letterFold(book.metadata?.arabic?.title ?? '');
  const found = HADITH_JSON_COLLECTIONS.find(
    (collection) =>
      collection.titles.includes(english) || arabic === letterFold(collection.arabicTitle),
  );
  if (found) return found;

  const named = [english, book.metadata?.arabic?.title, fileName].filter(Boolean).join(' / ');
  throw new HadithJsonFormatError(
    `This looks like a hadith-json file, but not one of the collections supported so far ` +
      `(${HADITH_JSON_COLLECTIONS.map((collection) => collection.displayName).join(', ')}). ` +
      `It calls itself: ${named || '(no title)'}.`,
  );
}

/**
 * Read one hadith-json file. Nothing is written; a file that is not what it
 * claims to be is refused with the reason, because a collection that is silently
 * short looks exactly like a complete one.
 */
export function readHadithJson(root: unknown, fileName: string): HadithJsonReading {
  if (root === null || typeof root !== 'object' || Array.isArray(root)) {
    throw new HadithJsonFormatError(
      'That file is JSON, but not a hadith-json book. Expected an object with "metadata", "chapters" and "hadiths".',
    );
  }
  const book = root as RawBook;
  if (!Array.isArray(book.hadiths) || !book.metadata) {
    throw new HadithJsonFormatError(
      'That file is JSON, but not a hadith-json book. Expected an object with "metadata", "chapters" and "hadiths".',
    );
  }

  const collection = detectCollection(book, fileName);
  const rows = book.hadiths as unknown[];
  const bad = rows.findIndex((row) => !isRawHadith(row));
  if (bad !== -1) {
    throw new HadithJsonFormatError(
      `Hadith ${bad + 1} of ${rows.length} is missing a field (idInBook, chapterId, arabic, english.narrator or english.text).`,
    );
  }
  const hadiths = rows as RawHadith[];

  if (hadiths.length !== collection.length) {
    throw new HadithJsonFormatError(
      `${collection.displayName} has ${collection.length} ḥadīth in this dataset; the file has ${hadiths.length}. ` +
        'Importing a partial collection would make the numbers after the gap point at the wrong ḥadīth, so it is refused.',
    );
  }

  const dump = (book.metadata as { source?: unknown }).source === SUNNAH_DUMP_SOURCE;
  if (dump) {
    const wrong = hadiths.findIndex((hadith) => !dumpFieldsValid(hadith));
    if (wrong !== -1) {
      throw new HadithJsonFormatError(
        `Hadith ${wrong + 1} of ${hadiths.length} has a sunnah.com field of the wrong kind (sunnahNumber, urn, grade or matnSpan); ` +
          'the file is not what scripts/sunnah-dump-convert.mjs writes.',
      );
    }
    const urns = new Set(hadiths.map((hadith) => hadith.urn));
    if (urns.size !== hadiths.length) {
      throw new HadithJsonFormatError('Two ḥadīth in this file share one sunnah.com id (urn); the file is damaged.');
    }
  }

  const chapterNames = new Map((book.chapters ?? []).map((chapter) => [chapter.id, chapter.english ?? '']));

  // Chapter id, then idInBook within it. See the header for why not idInBook.
  const ordered = [...hadiths].sort(
    (a, b) => a.chapterId - b.chapterId || a.idInBook - b.idInBook,
  );

  const entries: HadithJsonDraftEntry[] = ordered.map((hadith, index) => {
    const number = index + 1;
    return {
      key: `${collection.slug}:${number}`,
      value: {
        t: 'hadith-json',
        number,
        idInBook: hadith.idInBook,
        chapterId: hadith.chapterId,
        chapterEnglish: chapterNames.get(hadith.chapterId) ?? '',
        narrator: hadith.english.narrator,
        text: hadith.english.text,
        arabic: hadith.arabic,
        ...(dump ? dumpFields(hadith) : {}),
      },
    };
  });

  const disagree = entries.filter((entry) => entry.value.idInBook !== entry.value.number).length;
  const chapters = new Set(hadiths.map((hadith) => hadith.chapterId)).size;
  const empty = entries.filter((entry) => composeEnglish(entry.value) === '').length;

  const details = [
    `${entries.length} ḥadīth in ${chapters} chapter${chapters === 1 ? '' : 's'}, numbered 1–${entries.length} in book order`,
    disagree === 0
      ? 'The file’s own idInBook agrees with that numbering throughout.'
      : `The file’s own idInBook disagrees with that numbering for ${disagree} of them — expected for this dataset, and the reason it is not used.`,
  ];
  if (empty > 0) details.push(`${empty} have no English text and will show none.`);

  const first = entries[0].value;
  if (!dump) {
    return {
      collection,
      name: `${collection.displayName} — hadith-json`,
      entries,
      details,
      sample: `${first.number}. ${composeEnglish(first)}`.slice(0, 240),
    };
  }

  // The `num:` map, from the positions just given (never from the file).
  const { numbers, unnumbered, unread } = buildHadithNumbers(collection.slug, entries.map((entry) => entry.value));
  const map = numbers.map;
  const metadata = book.metadata as { dumpUpdated?: unknown; convertedAt?: unknown; honorifics?: unknown };
  const sourceUpdatedAt = typeof metadata.dumpUpdated === 'string' ? metadata.dumpUpdated : '';
  const sourceConvertedAt =
    typeof metadata.convertedAt === 'string' && !Number.isNaN(Date.parse(metadata.convertedAt)) ? metadata.convertedAt : '';
  const honorifics = metadata.honorifics === 'keep' ? 'keep' : 'normalize';
  const day = sourceUpdatedAt.slice(0, 10);
  return {
    collection,
    name: `${collection.displayName} — sunnah.com${day ? ` (dump of ${day})` : ''}`,
    entries,
    details: [
      `${entries.length} ḥadīth in sunnah.com's own numbering, from its data dump${day ? ` (newest change ${day})` : ''}.`,
      `${Object.keys(map).length} cited numbers` +
        (unnumbered ? `; ${unnumbered} ḥadīth have no number and are found by their text only` : '') +
        (unread ? `; ${unread} have a number of a form this app does not read, and are found by their text only` : '') +
        '.',
      honorifics === 'normalize'
        ? 'The honorific after a title of the Prophet is written «(ﷺ)», as the converter normalised it.'
        : 'The honorific is written as the dump has it.',
      sourceConvertedAt
        ? `Converted on the PC on ${localDay(Date.parse(sourceConvertedAt))}; Settings counts the copy’s age from that day.`
        : 'The file does not say when it was converted, so Settings cannot tell how old the copy is.',
    ],
    sample: `${first.sunnahNumber ?? first.number}. ${composeEnglish(first)}`.slice(0, 240),
    sunnah: {
      sourceUpdatedAt,
      sourceConvertedAt,
      honorifics,
      numbers,
    },
  };
}

/**
 * The `num:` row for a sunnah.com import's entries, from their positions and
 * `sunnahNumber`s: at import (`readHadithJson`), and again when a reader
 * finds the row missing or of another version (`hadithNumberingOf`).
 * `unnumbered` counts entries with no number (Nasāʾī's 2, Q11); `unread`,
 * those whose number has a form `citedNumberKeys` does not read (none in
 * the 2026-06 dump since `readSunnahNumber`; the earlier reader missed 27:
 * ranges, letter ranges, double letters and slashes). Both are found by
 * their text only.
 */
export function buildHadithNumbers(
  slug: string,
  entries: readonly Pick<HadithJsonEntry, 'number' | 'sunnahNumber'>[],
): { numbers: HadithNumbers; unnumbered: number; unread: number } {
  const map: Record<string, number[]> = {};
  let unnumbered = 0;
  let unread = 0;
  for (const value of entries) {
    const keys = value.sunnahNumber ? citedNumberKeys(value.sunnahNumber) : [];
    if (keys.length === 0) {
      if (value.sunnahNumber) unread++;
      else unnumbered++;
    }
    for (const key of keys) (map[key] ??= []).push(value.number);
  }
  return { numbers: { t: 'hadith-numbers', v: HADITH_NUMBERS_VERSION, collection: slug, map }, unnumbered, unread };
}

function isWholeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/** The optional sunnah.com fields of a converted file's row, each of the right kind if present; `urn` required. */
function dumpFieldsValid(hadith: RawHadith): boolean {
  if (hadith.sunnahNumber !== undefined && typeof hadith.sunnahNumber !== 'string') return false;
  if (!isWholeNumber(hadith.urn)) return false;
  if (hadith.grade !== undefined && typeof hadith.grade !== 'string') return false;
  if (hadith.matnSpan !== undefined) {
    if (!Array.isArray(hadith.matnSpan)) return false;
    for (const span of hadith.matnSpan as unknown[]) {
      if (!Array.isArray(span) || span.length !== 2) return false;
      const [start, end] = span as unknown[];
      if (!isWholeNumber(start) || !isWholeNumber(end) || start >= end || end > hadith.arabic.length) return false;
    }
  }
  return true;
}

/** The sunnah.com fields copied onto an entry (validated by `dumpFieldsValid`). */
function dumpFields(hadith: RawHadith): Partial<HadithJsonEntry> {
  return {
    ...(typeof hadith.sunnahNumber === 'string' && hadith.sunnahNumber.trim() !== '' ? { sunnahNumber: hadith.sunnahNumber.trim() } : {}),
    urn: hadith.urn as number,
    ...(typeof hadith.grade === 'string' && hadith.grade.trim() !== '' ? { grade: hadith.grade.trim() } : {}),
    ...(Array.isArray(hadith.matnSpan) && hadith.matnSpan.length ? { matnSpan: hadith.matnSpan as [number, number][] } : {}),
  };
}

// ------------------------------------------------------------------ English

/** Narrator line and text as one passage, with the dataset's stray whitespace and dots tidied. */
export function composeEnglish(entry: Pick<HadithJsonEntry, 'narrator' | 'text'>): string {
  const tidy = (input: string) =>
    input
      .replace(/\s+/g, ' ')
      .replace(/\s+\.+$/, '')
      .trim();
  return [tidy(entry.narrator), tidy(entry.text)].filter(Boolean).join(' ');
}

// ----------------------------------------------------------------- matching

/**
 * The leading number as a book prints it: «٤-» or «١/٤١٢ ـ». `stripApparatus`
 * knows only the first form, and the second would otherwise put digits into a
 * shingle that the dataset's Arabic cannot contain.
 */
export const BOOK_NUMBER = /^\s*[٠-٩0-9]+\s*(?:\/\s*[٠-٩0-9]+\s*)?[-ـ–—]\s*/u;

/** Neighbouring numbers tried by text when the numbered one does not agree. */
export const NEIGHBOUR_WINDOW = 10;

/** Fraction of the book's shingles the candidate must contain. */
export const MIN_AGREEMENT = 0.6;

export interface Agreement {
  hits: number;
  tried: number;
}

/**
 * How many of the book matn's shingles occur in the dataset's Arabic.
 *
 * `tried` is 0 when the matn is under four words once the apparatus is stripped;
 * such a matn does not agree by shingles. `chooseCandidate` may still confirm
 * it at the cited number by the narrower `shortQuoteHolds`.
 */
export function agreement(bookMatn: string, datasetArabic: string): Agreement {
  const shingles = matnShingles(bookMatn.replace(BOOK_NUMBER, ''));
  if (shingles.length === 0) return { hits: 0, tried: 0 };
  const haystack = ` ${letterFold(datasetArabic)} `;
  const hits = shingles.filter((shingle) => haystack.includes(` ${shingle} `)).length;
  return { hits, tried: shingles.length };
}

export function agrees(result: Agreement): boolean {
  return result.tried > 0 && result.hits >= Math.min(2, result.tried) && result.hits / result.tried >= MIN_AGREEMENT;
}

/**
 * Fewest words a quotation too short to shingle may have and still be checked.
 * Three, not two (review of 87f2a5e): a two-word phrase of middling frequency
 * sits by chance in one ḥadīth and none of its twenty neighbours often enough
 * to matter where the cited number is itself uncertain (Muslim, late Bukhārī).
 */
export const SHORT_QUOTE_WORDS = 3;

/**
 * Most words the quotation may have BEFORE stripping. The rule tests what
 * `stripApparatus` leaves, and the stripper cuts the rest of a text at the
 * first takhrīj-like word: a long matn cut to three words by an «ورواه» in its
 * own text would otherwise be accepted on that residue while the real text was
 * never compared. (Added while the cut could fall mid-word, FOUND_ISSUES 74.
 * Then the residue kept a stray «و» that a dataset entry seldom held, which
 * refused some cut-down matns by accident; since the fix the cut takes the
 * «و» with it, the residue is clean and more likely to be found, so this
 * guard is now the only thing refusing them.) A short quotation with a lead-in
 * the stripper removes («عن النبي ﷺ قال: …») stays under this; a cut-down long
 * matn does not.
 */
export const SHORT_QUOTE_MAX_RAW_WORDS = 12;

/**
 * A quotation too short for four-word shingles, confirmed another way.
 *
 * A sharḥ — and the model, when it boxes one — often quotes only a ḥadīth's
 * opening: «إنما الأعمال بالنيات» is three words, so `agreement` tries no
 * shingle and the owner's first Bukhārī test was refused although the dataset's
 * ḥadīth 1 says exactly that. The rule: the quotation, stripped of apparatus as
 * `matnShingles` strips it and folded, occurs in the numbered candidate as
 * consecutive words, AND in none of the neighbours
 * within the window. The second half is what keeps a formula out: «قال رسول
 * الله» or «صلى الله عليه» is in nearly every ḥadīth around any number, so it
 * proves nothing and is refused; a phrase found only at the cited number is
 * that ḥadīth. Only the cited number is accepted this way, never a neighbour —
 * with so few words, the number has to carry half the proof.
 */
function shortQuoteHolds(
  bookMatn: string,
  candidate: HadithJsonEntry,
  at: (offset: number) => readonly HadithJsonEntry[],
): boolean {
  // Signs written out, as `matnShingles` does: the entry spells what a book
  // from turath.io prints as ﷺ or ﵁ (FOUND_ISSUES 186).
  const unnumbered = expandHonorifics(bookMatn.replace(BOOK_NUMBER, ''));
  const raw = letterFold(unnumbered).split(' ').filter(Boolean);
  if (raw.length > SHORT_QUOTE_MAX_RAW_WORDS) return false;
  const words = letterFold(stripApparatus(unnumbered)).split(' ').filter(Boolean);
  if (words.length < SHORT_QUOTE_WORDS) return false;
  const phrase = ` ${words.join(' ')} `;
  const holds = (entry: HadithJsonEntry) => ` ${letterFold(entry.arabic)} `.includes(phrase);
  if (!holds(candidate)) return false;
  // An entry the cited number itself names is not its neighbour: in
  // sunnah.com's numbering the row «100, 101» is named by 100 and by 101, so
  // it is in `at(0)` and in `at(±1)`. Whether two rows of the cited number may
  // both hold the phrase is `chooseAmong`'s question.
  const own = new Set(at(0).map((entry) => entry.number));
  for (let offset = -NEIGHBOUR_WINDOW; offset <= NEIGHBOUR_WINDOW; offset++) {
    if (offset !== 0 && at(offset).some((entry) => !own.has(entry.number) && holds(entry))) return false;
  }
  return true;
}

export interface HadithMatch {
  entry: HadithJsonEntry;
  /** matched number minus the book's number; 0 when the number itself held. */
  offset: number;
  agreement: Agreement;
  /**
   * Confirmed by `shortQuoteHolds`, not by shingles. `agreement` is then a
   * placeholder 1/1, so a report should say "short quotation", not a score.
   */
  shortQuote?: true;
}

/**
 * Pick the dataset's ḥadīth for a book's matn.
 *
 * The numbered candidate wins whenever it agrees. Otherwise the best-agreeing
 * neighbour does, nearest first on a tie. `byNumber` is a lookup, not the whole
 * list, so the caller decides whether that is a Map or a handful of IndexedDB
 * reads.
 */
export function chooseCandidate(
  number: number,
  bookMatn: string,
  byNumber: (n: number) => HadithJsonEntry | undefined,
): HadithMatch | null {
  return chooseAmong(bookMatn, (offset) => {
    const entry = byNumber(number + offset);
    return entry ? [entry] : [];
  });
}

/**
 * `chooseCandidate` where a cited number may name more than one entry:
 * `at(offset)` gives the entries the cited number plus `offset` names, in
 * file order. In a position numbering that is one entry; in sunnah.com's,
 * Muslim 8 is «8 a» … «8 e», the chains of one ḥadīth (plan step 3). Among
 * the entries of one number the best-agreeing wins, the first on a tie;
 * with one entry per number this is `chooseCandidate` exactly.
 */
export function chooseAmong(
  bookMatn: string,
  at: (offset: number) => readonly HadithJsonEntry[],
): HadithMatch | null {
  const ratio = (result: Agreement) => result.hits / result.tried;
  const exact = at(0);
  let best: HadithMatch | null = null;
  for (const entry of exact) {
    const result = agreement(bookMatn, entry.arabic);
    if (agrees(result) && (!best || ratio(result) > ratio(best.agreement))) best = { entry, offset: 0, agreement: result };
  }
  if (best) return best;
  // `tried` is the book's shingle count, the same for every entry.
  if (exact.length > 0 && agreement(bookMatn, '').tried === 0) {
    const holding = exact.filter((entry) => shortQuoteHolds(bookMatn, entry, at));
    const [held] = holding;
    // Rows of one cited number are of two kinds. «8 a», «8 b» are chains of
    // one ḥadīth, and the first that holds the phrase stands for it. Two rows
    // with the same number («55» twice in Tirmidhī; Ibn Mājah and Nasāʾī have
    // such too: the plan's Risks) are two ḥadīth, and a phrase both hold
    // proves neither.
    const repeated = holding.some((other) => other !== held && other.sunnahNumber !== undefined && other.sunnahNumber === held.sunnahNumber);
    if (held && !repeated) return { entry: held, offset: 0, agreement: { hits: 1, tried: 1 }, shortQuote: true };
  }

  for (let distance = 1; distance <= NEIGHBOUR_WINDOW; distance++) {
    for (const offset of [distance, -distance]) {
      for (const entry of at(offset)) {
        const result = agreement(bookMatn, entry.arabic);
        if (!agrees(result)) continue;
        if (!best || ratio(result) > ratio(best.agreement)) best = { entry, offset, agreement: result };
      }
    }
  }
  return best;
}

// ------------------------------------------------------------------- lookup

const REFERENCE = /^([a-z0-9]+):(\d+)$/;

/**
 * How an import turns a cited number into the file's positions (plan step 3).
 *
 * 'position': the cited number is taken as the file's position, as for every
 * hadith-json import; FOUND_ISSUES 135's mapping (`citedWindowFor`,
 * `numberBreaksTies`) still applies on top, per collection.
 * 'sunnah': a file converted from sunnah.com's dump, numbered as books cite
 * it; a cited number resolves through the import's `num:` row. The positions
 * run in sunnah.com's number order (the converter writes them so), so the
 * positions of the numbers n − w … n + w are one stretch of the file.
 */
export interface HadithNumbering {
  kind: 'sunnah' | 'position';
  /** The file's positions a cited number names, ascending; none when the import has no such number. */
  positionsOf(cited: number): number[];
  /**
   * Where a cited number lands in the file: `at`, its first position, and
   * `from` … `to`, the positions of the numbers within ±NEIGHBOUR_WINDOW of
   * it in this numbering. Null when none of those numbers is in the file.
   * Where the number itself is not but a neighbour is, `at` is the middle
   * of the stretch.
   */
  landing(cited: number): { at: number; from: number; to: number } | null;
}

/** A hadith-json import's numbering, and the answer when nothing is imported. */
export const POSITION_NUMBERING: HadithNumbering = {
  kind: 'position',
  positionsOf: (cited) => (cited >= 1 ? [cited] : []),
  landing: (cited) => ({ at: cited, from: cited - NEIGHBOUR_WINDOW, to: cited + NEIGHBOUR_WINDOW }),
};

/** A sunnah.com import's numbering, from its `num:` map. */
export function sunnahNumbering(map: Readonly<Record<string, readonly number[]>>): HadithNumbering {
  const byNumber = new Map<number, number[]>();
  // Only plain numbers are cited (`REFERENCE`); «introduction:92» is kept in
  // the row for a later reader and not resolved here.
  for (const [key, positions] of Object.entries(map)) if (/^\d+$/.test(key)) byNumber.set(Number(key), [...positions]);
  const positionsOf = (cited: number) => byNumber.get(cited) ?? [];
  return {
    kind: 'sunnah',
    positionsOf,
    landing(cited) {
      let from = Number.POSITIVE_INFINITY;
      let to = Number.NEGATIVE_INFINITY;
      for (let n = cited - NEIGHBOUR_WINDOW; n <= cited + NEIGHBOUR_WINDOW; n++) {
        for (const position of positionsOf(n)) {
          if (position < from) from = position;
          if (position > to) to = position;
        }
      }
      if (from > to) return null;
      return { at: positionsOf(cited)[0] ?? Math.round((from + to) / 2), from, to };
    },
  };
}

/**
 * A sunnah.com import whose numbers could be neither read nor rebuilt (rows
 * lost): no cited number names a position, so the number paths find nothing
 * and the text search alone answers. Never position numbering: in six of the
 * eight collections a position is not the number cited.
 */
const UNRESOLVED_NUMBERING: HadithNumbering = { kind: 'sunnah', positionsOf: () => [], landing: () => null };

/** Whether a position lies within ±NEIGHBOUR_WINDOW of a cited number, in the import's numbering. */
export function nearCited(numbering: HadithNumbering, cited: number, position: number): boolean {
  const landing = numbering.landing(cited);
  return landing !== null && position >= landing.from && position <= landing.to;
}

/** Rows per `getQulEntries` when the `num:` row is rebuilt, as the index self-heal reads them. */
const NUMBERS_READ_BATCH = 500;

/** One per collection: replaced when the collection is re-imported (another id or `importedAt`). */
const numberingMemo = new Map<string, { key: string; pending: Promise<HadithNumbering> }>();

/**
 * The numbering of one import. A sunnah.com import's `num:` row is read once
 * and kept. The row is derived data (types/qul.ts `HadithNumbers`): missing,
 * or of another version `v`, it is rebuilt from the entries' `sunnahNumber`
 * in memory, never written back. Should that read fail too, the import's
 * numbers resolve to nothing (`UNRESOLVED_NUMBERING`), not remembered, so
 * the next call tries again. It never throws.
 */
export async function hadithNumberingOf(storage: StorageAdapter, resource: QulResource): Promise<HadithNumbering> {
  const slug = resource.collection;
  if (resource.numbering !== 'sunnah' || !slug) return POSITION_NUMBERING;
  const key = `${resource.id}@${resource.importedAt}`;
  const held = numberingMemo.get(slug);
  if (held?.key === key) return held.pending;
  const pending = loadSunnahNumbering(storage, resource, slug).catch(() => {
    if (numberingMemo.get(slug)?.pending === pending) numberingMemo.delete(slug);
    return UNRESOLVED_NUMBERING;
  });
  numberingMemo.set(slug, { key, pending });
  return pending;
}

/** `hadithNumberingOf` for the collection's current import; position numbering when there is none. */
export async function hadithNumberingFor(storage: StorageAdapter, slug: string): Promise<HadithNumbering> {
  const resource = hadithResourceFor(await storage.listQulResources(), slug);
  return resource ? hadithNumberingOf(storage, resource) : POSITION_NUMBERING;
}

async function loadSunnahNumbering(storage: StorageAdapter, resource: QulResource, slug: string): Promise<HadithNumbering> {
  const [row] = await storage.getQulEntries(resource.id, [hadithNumbersKey(slug)]);
  if (row?.value.t === 'hadith-numbers' && row.value.v === HADITH_NUMBERS_VERSION) return sunnahNumbering(row.value.map);
  const entries: HadithJsonEntry[] = [];
  for (let from = 1; from <= resource.entryCount; from += NUMBERS_READ_BATCH) {
    const keys: string[] = [];
    for (let n = from; n < from + NUMBERS_READ_BATCH && n <= resource.entryCount; n++) keys.push(`${slug}:${n}`);
    for (const entry of await storage.getQulEntries(resource.id, keys)) {
      if (entry.value.t === 'hadith-json') entries.push(entry.value);
    }
  }
  // A lost row may have carried a cited number: a map built without it would
  // send that number to a neighbour's chain. As the index's read-back does.
  if (entries.length !== resource.entryCount) {
    throw new Error(`${slug}: ${entries.length} of ${resource.entryCount} ḥadīth rows found; its cited numbers were not rebuilt.`);
  }
  entries.sort((a, b) => a.number - b.number);
  return sunnahNumbering(buildHadithNumbers(slug, entries).numbers.map);
}

export interface LocalHadith extends HadithMatch {
  collection: string;
  /**
   * Whether the entry's number may be shown as a citation or used in a
   * sunnah.com link (`entryCitable`): an entry of a sunnah.com import that
   * carries its number, or of Riyāḍ or the Forty. Otherwise the English is
   * still text-confirmed and shown, but the number stays whatever the book
   * or the model said it was.
   */
  citable: boolean;
  /** `hadithCitation`: the number to print and link; null when not `citable`. */
  citation: HadithCitation | null;
  resource: QulResource;
  english: string;
}

/**
 * The imported English for a reference such as "riyadussalihin:412", confirmed
 * against the book's matn. Null when no collection is imported, the reference is
 * not in one, or nothing in reach agrees with the text — all normal answers.
 */
export async function findLocalHadith(
  storage: StorageAdapter,
  reference: string,
  bookMatn: string,
): Promise<LocalHadith | null> {
  const parsed = REFERENCE.exec(reference);
  if (!parsed || !hadithJsonCollection(parsed[1])) return null;
  const slug = parsed[1];
  const number = Number(parsed[2]);

  const resource = hadithResourceFor(await storage.listQulResources(), slug);
  if (!resource) return null;

  // The cited number and its neighbours ±NEIGHBOUR_WINDOW, in the import's
  // own numbering (plan step 3): for a hadith-json import the positions
  // themselves, as before; for a sunnah.com import each number's chains
  // through the `num:` row. `offset` is then counted in sunnah.com's numbers.
  const numbering = await hadithNumberingOf(storage, resource);
  const byOffset = new Map<number, number[]>();
  for (let offset = -NEIGHBOUR_WINDOW; offset <= NEIGHBOUR_WINDOW; offset++) {
    if (number + offset >= 1) byOffset.set(offset, numbering.positionsOf(number + offset));
  }
  const keys = [...new Set([...byOffset.values()].flat())].map((position) => `${slug}:${position}`);
  const rows: QulEntry[] = keys.length > 0 ? await storage.getQulEntries(resource.id, keys) : [];
  const entries = new Map<number, HadithJsonEntry>();
  for (const row of rows) {
    if (row.value.t === 'hadith-json') entries.set(row.value.number, row.value);
  }

  const match = chooseAmong(bookMatn, (offset) =>
    (byOffset.get(offset) ?? []).flatMap((position) => entries.get(position) ?? []),
  );
  if (!match) return null;
  const english = composeEnglish(match.entry);
  if (english === '') return null;
  const citation = hadithCitation(slug, match.entry);
  return { ...match, collection: slug, citable: citation !== null, citation, resource, english };
}
