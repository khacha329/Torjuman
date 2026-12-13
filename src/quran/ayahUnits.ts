import type { Block, Entity, TocNode } from '../types';
import type { AyahRef } from './quranIndex';
import { rubStarts } from './divisions';
import { AYAH_COUNTS } from '../retrieval/quran';
import { surahName } from '../shamela/quranRefs';

// The muṣḥaf's units (sūrah, ḥizb, rubʿ) and where each falls in a book.
//
// docs/plans/share-updates.md, D8 and D9: a shared chapter of a tafsīr is
// chosen by āyāt ("By āyāt") as well as by its table of contents, because the
// divisions a reader studies by, the rubʿ and the ḥizb, are not in a tafsīr's
// own structure. Its contents often have one node per sūrah, or per run of
// āyāt, and a rubʿ starts in the middle of one as often as not. So the unit is
// found from the verses the book itself cites, and everything here is pure:
// blocks and entities in, block spans out, nothing read from storage or the
// network.
//
// Positions are flat indices in muṣḥaf order from 0 (1:1 is 0, 114:6 is
// 6,235), as quran/quranIndex.ts counts them. The āyah counts are
// retrieval/quran.ts's AYAH_COUNTS, the bundled muṣḥaf's own `counts` held
// equal to public/quran/uthmani.json by check V and by verify-share-core. They
// are read from there rather than from the muṣḥaf asset because that asset is
// fetched at runtime (loadQuranIndex) and the share sheet needs the units
// synchronously, and rather than copied a second time because two copies of
// one table drift. quran/ already imports retrieval/, so this adds no
// directory edge.
//
// Only sūrah, ḥizb and rubʿ: one ḥizb, four rubʿ, is the most a link carries
// (the owner's answer to Q2, as the owner restated it on 2026-12-12), so a
// juzʾ, two aḥzāb, is never a unit to pick (Q13). The cap itself is the
// picker's (step 8); nothing here enforces it.

export type AyahUnitKind = 'surah' | 'hizb' | 'rub';

/** Flat index of the first āyah of each sūrah. */
const SURAH_FIRST: readonly number[] = AYAH_COUNTS.reduce<number[]>((firsts, _count, index) => {
  firsts.push(index === 0 ? 0 : firsts[index - 1] + AYAH_COUNTS[index - 1]);
  return firsts;
}, []);

/** The number of āyāt in the muṣḥaf. */
const AYAH_TOTAL = AYAH_COUNTS.reduce((sum, count) => sum + count, 0);

/** surah:ayah -> flat index, or -1 when the muṣḥaf has no such āyah. */
export function flatIndexOf(surah: number, ayah: number): number {
  if (!Number.isInteger(surah) || surah < 1 || surah > AYAH_COUNTS.length) return -1;
  if (!Number.isInteger(ayah) || ayah < 1 || ayah > AYAH_COUNTS[surah - 1]) return -1;
  return SURAH_FIRST[surah - 1] + ayah - 1;
}

/** Flat index -> surah:ayah. Throws on a position outside the muṣḥaf. */
export function ayahAt(flat: number): AyahRef {
  const surah = lastAtOrBefore(SURAH_FIRST, checkedFlat(flat));
  return { surah: surah + 1, ayah: flat - SURAH_FIRST[surah] + 1 };
}

/** "s:a", the form a reference and a share record's `from`/`to` take. */
export function ayahKey(flat: number): string {
  const { surah, ayah } = ayahAt(flat);
  return `${surah}:${ayah}`;
}

/**
 * The flat index each rubʿ starts at. A ḥizb is every 4th rubʿ, starting with
 * the first (the generated table's comment), so both are read off one table.
 */
const RUB_FIRST: readonly number[] = rubStarts.map(([surah, ayah]) => flatIndexOf(surah, ayah));
const HIZB_FIRST: readonly number[] = RUB_FIRST.filter((_, index) => index % 4 === 0);

function firstsOf(kind: AyahUnitKind): readonly number[] {
  if (kind === 'surah') return SURAH_FIRST;
  return kind === 'hizb' ? HIZB_FIRST : RUB_FIRST;
}

function checkedFlat(flat: number): number {
  if (!Number.isInteger(flat) || flat < 0 || flat >= AYAH_TOTAL) {
    throw new RangeError(`${flat} is not a position in the muṣḥaf`);
  }
  return flat;
}

/** Index of the last entry of an increasing list that is at or before `value`. */
function lastAtOrBefore(list: readonly number[], value: number): number {
  let low = 0;
  let high = list.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (list[mid] <= value) low = mid;
    else high = mid - 1;
  }
  return low;
}

/** How many units of a kind the muṣḥaf has: 114 sūrahs, 60 aḥzāb, 240 arbāʿ. */
export function unitCount(kind: AyahUnitKind): number {
  return firstsOf(kind).length;
}

/** The unit, numbered from 1, that holds the āyah at a flat index. */
export function unitOf(kind: AyahUnitKind, flat: number): number {
  return lastAtOrBefore(firstsOf(kind), checkedFlat(flat)) + 1;
}

/**
 * A unit's first and last āyah, as flat indices. A unit runs to the āyah
 * before the next unit's first, and the last one to the end of the muṣḥaf.
 */
export function unitBounds(kind: AyahUnitKind, n: number): readonly [first: number, last: number] {
  const firsts = firstsOf(kind);
  if (!Number.isInteger(n) || n < 1 || n > firsts.length) {
    throw new RangeError(`there is no ${kind} ${n}`);
  }
  return [firsts[n - 1], n < firsts.length ? firsts[n] - 1 : AYAH_TOTAL - 1];
}

// ---- labels -----------------------------------------------------------------
//
// In Arabic, as the owner chose (Q13): «الحزب ٢ — البقرة ٧٥–١٤١» for a ḥizb and
// «الحزب ٢، الربع ٢ — البقرة ٩٢–١٠٥» for a rubʿ, which is how a reader names a
// quarter (by its ḥizb), not by its number among 240. A sūrah is named alone,
// «سورة البقرة», since its name already says which āyāt it holds; its āyāt are
// added only when the book covers it in part.

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const arabicNumber = (n: number): string => String(n).replace(/\d/g, (digit) => ARABIC_DIGITS[Number(digit)]);

/** «البقرة ٧٥–٩١», «البقرة ٧٥», or «البقرة ٢٨٢ – آل عمران ١٤» across a sūrah's end. */
function ayahSpanText(first: number, last: number): string {
  const from = ayahAt(first);
  const to = ayahAt(last);
  const name = (surah: number) => surahName(surah) ?? arabicNumber(surah);
  if (from.surah !== to.surah) {
    return `${name(from.surah)} ${arabicNumber(from.ayah)} – ${name(to.surah)} ${arabicNumber(to.ayah)}`;
  }
  if (from.ayah === to.ayah) return `${name(from.surah)} ${arabicNumber(from.ayah)}`;
  return `${name(from.surah)} ${arabicNumber(from.ayah)}–${arabicNumber(to.ayah)}`;
}

/** The units' own names, without their āyāt: «الحزب ٣، الربع ١–٢», «سورة العصر – سورة الهمزة». */
function unitsName(kind: AyahUnitKind, first: number, last: number): string {
  if (kind === 'surah') {
    const one = (n: number) => `سورة ${surahName(n) ?? arabicNumber(n)}`;
    return first === last ? one(first) : `${one(first)} – ${one(last)}`;
  }
  if (kind === 'hizb') {
    return first === last ? `الحزب ${arabicNumber(first)}` : `الحزب ${arabicNumber(first)}–${arabicNumber(last)}`;
  }
  const hizb = (n: number) => Math.ceil(n / 4);
  const quarter = (n: number) => ((n - 1) % 4) + 1;
  const one = (n: number) => `الحزب ${arabicNumber(hizb(n))}، الربع ${arabicNumber(quarter(n))}`;
  if (first === last) return one(first);
  if (hizb(first) === hizb(last)) return `${one(first)}–${arabicNumber(quarter(last))}`;
  return `${one(first)} – ${one(last)}`;
}

/**
 * The label of units `first` to `last` of a kind, showing the āyāt from
 * `from` to `to` (flat indices): the units' own bounds, or less where a book
 * covers them in part.
 */
function labelOf(kind: AyahUnitKind, first: number, last: number, from: number, to: number): string {
  const name = unitsName(kind, first, last);
  if (kind === 'surah') {
    if (from === unitBounds(kind, first)[0] && to === unitBounds(kind, last)[1]) return name;
    // One sūrah in part: «سورة البقرة ١–١٤١», its name said once.
    if (first === last) {
      const [a, b] = [ayahAt(from).ayah, ayahAt(to).ayah];
      return `${name} ${a === b ? arabicNumber(a) : `${arabicNumber(a)}–${arabicNumber(b)}`}`;
    }
  }
  return `${name} — ${ayahSpanText(from, to)}`;
}

/** A unit's label in Arabic (Q13), with the whole unit's āyāt. */
export function unitLabel(kind: AyahUnitKind, n: number): string {
  const [first, last] = unitBounds(kind, n);
  return labelOf(kind, n, n, first, last);
}

// ---- from āyāt to paragraphs (D9) ------------------------------------------

/**
 * Shown, and "By āyāt" disabled, when a book has fewer than two lemmas (D9
 * rule 5): with none there is nothing to place a unit by, and with one there
 * is no order to tell the book's lemmas from its quotations.
 */
export const NO_AYAH_IDENTITY =
  'No verses with references were found in this book. Use chapters, or run Re-detect in Settings.';

/** A paragraph taken as a lemma: an āyah the book's commentary explains. */
export interface Lemma {
  blockId: string;
  /** Position of the block in the book's reading order (AyahIdentity.blocks). */
  blockIndex: number;
  /** The āyah it is placed by, as a flat index: a range's first (rule 1). */
  first: number;
  /** A range's last āyah; equal to `first` for one āyah. */
  last: number;
}

/** A book with a lemma sequence: what every unit is placed by. */
export interface IdentifiedBook {
  identified: true;
  /** The book's blocks in reading order, the order every index here counts in. */
  blocks: readonly Block[];
  /** The lemma sequence: non-decreasing in `first`, in reading order. */
  lemmas: readonly Lemma[];
  /** Each contents node's parent, for the heading rule's same-level test (`opensNext`). */
  parentOf: ReadonlyMap<string, string | null>;
}

export type AyahIdentity = { identified: false; reason: string } | IdentifiedBook;

/** Where units `first` to `last` of a kind fall in a book. */
export interface AyahUnitSpan {
  kind: AyahUnitKind;
  first: number;
  last: number;
  /** In Arabic, with the āyāt the book holds of them. */
  label: string;
  /** Inclusive, in AyahIdentity.blocks. */
  firstIndex: number;
  lastIndex: number;
  firstBlockId: string;
  lastBlockId: string;
  /** "s:a" of the first lemma's āyah and of the last lemma's last āyah: a share record's `from` and `to` (D2). */
  from: string;
  to: string;
  /**
   * Set when the book begins inside these units (a later volume of a
   * tafsīr, say): the first āyah it has of them. The text before it is not in
   * the book, so the units are covered only in part (D9 rule 4).
   */
  startsAt: string | null;
  /**
   * Set when the book ends inside these units: the last āyah it reaches, for
   * "the book reaches 2:141 of it" (D9 rule 4).
   */
  reaches: string | null;
}

/**
 * "2:255", "2:255-2:257" as detection writes a range, or "72:21-23" with the
 * sūrah left out of the end, as flat indices. Null for anything else, an āyah
 * the muṣḥaf does not have, or a range that runs backwards: a reference that
 * cannot be placed is no reference here.
 */
export function parseAyahReference(reference: string): { first: number; last: number } | null {
  const match = /^(\d+):(\d+)(?:\s*[-–]\s*(?:(\d+):)?(\d+))?$/.exec(reference.trim());
  if (!match) return null;
  const first = flatIndexOf(Number(match[1]), Number(match[2]));
  if (first === -1) return null;
  if (match[4] === undefined) return { first, last: first };
  const last = flatIndexOf(Number(match[3] ?? match[1]), Number(match[4]));
  return last === -1 || last < first ? null : { first, last };
}

/**
 * The āyah a block stands for, if any (D9 rule 1, the owner's answer to Q12):
 * the book's own citation before detection. First the first verse span that
 * carries a reference (the Shamela parser copies a citation's reference onto
 * the verse before it); else the first citation span with one, for a verse
 * the parser left bare; else the first detected verse that starts in the
 * block, an exact match before a partial one. The book's own citation goes
 * first because detection can match a quotation to the wrong one of two
 * similar āyāt, and the author cannot.
 */
function ayahOfBlock(block: Block, detected: readonly Entity[] | undefined): { first: number; last: number } | null {
  const spans = [...block.spans].sort((a, b) => a.start - b.start);
  for (const kind of ['quran', 'quran_ref'] as const) {
    for (const span of spans) {
      if (span.kind !== kind || !span.reference) continue;
      const placed = parseAyahReference(span.reference);
      if (placed) return placed;
    }
  }
  if (!detected) return null;
  for (const quality of ['exact', 'partial'] as const) {
    const found = detected
      .filter((entity) => entity.matchQuality === quality)
      .sort((a, b) => a.startOffset - b.startOffset)
      .map((entity) => parseAyahReference(entity.reference))
      .find((placed) => placed !== null);
    if (found) return found;
  }
  return null;
}

/**
 * The longest non-decreasing subsequence of `values`, as indices into it
 * (D9 rule 2).
 *
 * A tafsīr explains its lemmas in muṣḥaf order and quotes other āyāt inside
 * the commentary, from other sūrahs or from earlier in the same one. The
 * quotations are the ones that break the order, so the longest run that
 * keeps it is the lemmas. Non-decreasing, not increasing: a lemma quoted
 * again in its own commentary stays, and harms nothing, since it is still
 * inside its unit.
 *
 * Patience sorting: each value goes on the first pile whose top is greater
 * (an upper bound, so an equal value extends a run rather than replacing it),
 * remembering the top of the pile before it. Where two runs are equally long
 * the one kept ends with the latest and smallest values. That drops a
 * quotation of the next unit's first āyah made two or more lemmas before it,
 * since the run through the lemmas is as long. It does not drop the same
 * quotation made in the commentary of the lemma just before it: that run is
 * one longer, so the quotation is kept and the unit starts there, inside the
 * previous unit's commentary. Telling that apart from a lemma quoted again in
 * its own commentary, which must stay, needs more than the sequence; the plan
 * leaves it to the owner, and the owner's ruling (2026-12-12) is to leave it:
 * shown in the preview, not guessed.
 */
function longestNonDecreasing(values: readonly number[]): number[] {
  const tops: number[] = [];
  const previous: number[] = new Array<number>(values.length);
  for (let i = 0; i < values.length; i++) {
    let low = 0;
    let high = tops.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (values[tops[mid]] <= values[i]) low = mid + 1;
      else high = mid;
    }
    previous[i] = low > 0 ? tops[low - 1] : -1;
    tops[low] = i;
  }
  const run: number[] = [];
  for (let i = tops.length > 0 ? tops[tops.length - 1] : -1; i !== -1; i = previous[i]) run.push(i);
  return run.reverse();
}

/**
 * A book's lemma sequence, or why it has none (D9 rules 1, 2 and 5). The
 * blocks may come in any order; they are put in reading order here. Entities
 * other than verses are ignored, so the reader's whole loaded list can be
 * passed. The contents nodes are the book's whole list, as the share sheet
 * already holds it (ShareChapter's `tocNodes`): only their parents are read,
 * for the heading rule (`opensNext`).
 */
export function identifyAyat(
  blocks: readonly Block[],
  entities: readonly Entity[],
  tocNodes: readonly TocNode[],
): AyahIdentity {
  const ordered = [...blocks].sort((a, b) => a.order - b.order);
  const detectedIn = new Map<string, Entity[]>();
  for (const entity of entities) {
    if (entity.type !== 'quran') continue;
    const list = detectedIn.get(entity.startBlockId);
    if (list) list.push(entity);
    else detectedIn.set(entity.startBlockId, [entity]);
  }

  const candidates: Lemma[] = [];
  ordered.forEach((block, blockIndex) => {
    const placed = ayahOfBlock(block, detectedIn.get(block.id));
    if (placed) candidates.push({ blockId: block.id, blockIndex, ...placed });
  });
  const lemmas = longestNonDecreasing(candidates.map((lemma) => lemma.first)).map((index) => candidates[index]);
  if (lemmas.length < 2) return { identified: false, reason: NO_AYAH_IDENTITY };
  const parentOf = new Map(tocNodes.map((node) => [node.id, node.parentId] as const));
  return { identified: true, blocks: ordered, lemmas, parentOf };
}

/** Index of the first lemma whose āyah is at or after `flat` (lemmas.length when none is). */
function firstLemmaFrom(lemmas: readonly Lemma[], flat: number): number {
  let low = 0;
  let high = lemmas.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (lemmas[mid].first < flat) low = mid + 1;
    else high = mid;
  }
  return low;
}

/** Whether contents node `id` is `ancestor` or lies anywhere under it. */
function isWithin(parentOf: ReadonlyMap<string, string | null>, id: string | null, ancestor: string | null): boolean {
  if (id === null || ancestor === null) return id === ancestor;
  // Bounded by the number of nodes, so a parent cycle in a bad import ends.
  for (let node: string | null | undefined = id, steps = 0; node && steps <= parentOf.size; steps++) {
    if (node === ancestor) return true;
    node = parentOf.get(node);
  }
  return false;
}

/**
 * Whether a block opens what follows a lemma rather than continuing it (D9
 * rule 3): a heading goes forward (Q11), but only a heading at the lemma's
 * own level or above (the owner's ruling of 2026-12-12: "A new contents
 * entry moves the boundary only if it is not inside the previous verse's own
 * entry"). So a sūrah's node, or a sibling of the lemma's, opens the next
 * unit, and a «مسألة» or «فصل» entry the contents file under the lemma's node
 * is still its commentary.
 *
 * How a `chapter_title` is treated is this session's reading of the ruling,
 * not the owner's words (docs/plans/share-updates.md, Owner's answers). A
 * real import opens a sub-entry with a `chapter_title` block
 * (ingest/turathBook.ts, shamela/parsePage.ts), so a title strictly inside
 * the lemma's node does not move the boundary either: a titled sub-entry is
 * still a sub-entry. A title on the lemma's own node, outside it or on no
 * node still does, so a sūrah heading still opens its unit in a book whose
 * contents give the sūrahs no entries of their own, which the ruling does
 * not address.
 */
function opensNext(book: IdentifiedBook, block: Block, lemmaNode: string | null): boolean {
  if (block.type === 'chapter_title') {
    const inside = block.tocNodeId !== null && block.tocNodeId !== lemmaNode
      && isWithin(book.parentOf, block.tocNodeId, lemmaNode);
    return !inside;
  }
  return !isWithin(book.parentOf, block.tocNodeId, lemmaNode);
}

/**
 * Where the text after one lemma stops belonging to it: the first block
 * after `lemma` that `opensNext`, so a sūrah's heading and introduction open
 * its unit and do not close the previous one. `end` is the index the search
 * stops at: the next lemma's block, or the book's end.
 */
function boundaryAfter(book: IdentifiedBook, lemma: Lemma, end: number): number {
  const node = book.blocks[lemma.blockIndex].tocNodeId;
  for (let i = lemma.blockIndex + 1; i < end; i++) {
    if (opensNext(book, book.blocks[i], node)) return i;
  }
  return end;
}

/**
 * The contents node the book's first unit opens with: the highest ancestor of
 * the first lemma's node that does not contain the book's opening, the first
 * block before the lemma whose node the contents list (or the lemma's node
 * itself, if even it contains that block).
 *
 * That is the entry the first lemma belongs to below the level the book's
 * opening (its preface) sits at. In the usual contents, the preface is a
 * top-level entry beside the sūrahs, and this is the sūrah's entry, however
 * deep under it the lemma is filed (under «تفسير الآيات» beside «فضل السورة»,
 * say). In a book whose contents have one root, or a volume entry holding the
 * preface and the sūrahs, it is still the sūrah's entry, where the plain
 * top-level ancestor would be the root and take the preface in.
 *
 * The opening is the first listed block, not simply the book's first block:
 * a title page before the first contents entry is on no node, or on one the
 * contents do not list (TocIndex.resolve in ingest/importer.ts gives null
 * there), and such a block is inside no node, so testing it stopped nothing,
 * the climb went to the root, and with one root the walk took the preface in.
 * No block before the opening is on a listed node, so none is inside the
 * owning node either, and the walk in `headingBefore` stops before it.
 *
 * With no listed block before the lemma, the owning node is the lemma's own:
 * then nothing before the lemma is inside any node, the walk takes none of it
 * and the unit starts at the lemma. That is the safer of the two readings the
 * review offered; the other, the walk with no contents (back to the nearest
 * `chapter_title`), would take in a title page's title and all of a preface
 * that has no title of its own.
 *
 * Its limits. A book with no preface, opening with the sūrah's own heading,
 * whose first lemma is under a sub-entry of that sūrah, gets the sub-entry,
 * and the sūrah's heading stays out, as before the ruling. And the preface is
 * known only as the entry holding the opening: a book whose first listed
 * entry is a title page at the top level, with the preface inside a volume
 * entry beside the sūrahs, has the volume as the owning node and the preface
 * in its first unit.
 */
function owningNode(book: IdentifiedBook, lemmaNode: string, lemmaIndex: number): string {
  let opening: string | null = null;
  for (let i = 0; i < lemmaIndex && opening === null; i++) {
    const node = book.blocks[i].tocNodeId;
    if (node !== null && book.parentOf.has(node)) opening = node;
  }
  if (opening === null) return lemmaNode;
  let owner = lemmaNode;
  for (let steps = 0; steps <= book.parentOf.size; steps++) {
    const parent = book.parentOf.get(owner) ?? null;
    if (parent === null || isWithin(book.parentOf, opening, parent)) break;
    owner = parent;
  }
  return owner;
}

/**
 * Where the book's first unit starts (D9 rule 4, the owner's ruling of
 * 2026-12-12: "The first unit starts at the nearest heading before the book's
 * first verse (a chapter title or new contents entry), never reaching back
 * into the book's preface").
 *
 * This session's reading, not the owner's words: the unit starts at the
 * first block of the run, back from the lemma, filed under its owning node
 * (`owningNode`) or anything inside it, `chapter_title`s inside it
 * included. A sūrah whose entry holds its heading, its introduction and its
 * lemmas then keeps all of them in the first unit, as a later sūrah does
 * when its heading is the first block of the gap that `opensNext`; and no
 * block outside that entry, the preface's or the book's title, is taken. The
 * owning node holds the book's opening only when it is the lemma's own node
 * (a book with no preface that opens with the sūrah heading on that node),
 * and then the opening belongs in the unit. Otherwise the walk stops after
 * the opening, and after a title page before it on no node or an unlisted
 * one (`owningNode` says where the preface can still come in).
 *
 * With no contents to go on (the lemma on no node, or a node the contents
 * list does not have, as when none were passed), the walk is the one this
 * step first had: back to the nearest `chapter_title`, or to the block after
 * the nearest block under a node not inside the lemma's, else the lemma.
 */
function headingBefore(book: IdentifiedBook, lemma: Lemma): number {
  const node = book.blocks[lemma.blockIndex].tocNodeId;
  if (node === null || !book.parentOf.has(node)) {
    for (let i = lemma.blockIndex - 1; i >= 0; i--) {
      const block = book.blocks[i];
      if (block.type === 'chapter_title') return i;
      if (!isWithin(book.parentOf, block.tocNodeId, node)) return i + 1;
    }
    return lemma.blockIndex;
  }
  const owner = owningNode(book, node, lemma.blockIndex);
  let start = lemma.blockIndex;
  while (start > 0 && isWithin(book.parentOf, book.blocks[start - 1].tocNodeId, owner)) start--;
  return start;
}

/**
 * Where units `first` to `last` of a kind fall in an identified book (D9
 * rules 3 and 4), or null when the book has no lemma in the first or the last
 * of them: a unit with no lemma is not offered.
 *
 * The span runs from the first lemma at or after the first unit's first āyah
 * to the block before the first lemma at or after the next unit's, each end
 * moved back to a heading between the two lemmas, as `boundaryAfter` says.
 * The book's first unit starts at the heading before its first lemma
 * (`headingBefore`); the text before that heading (the book's preface) is in
 * no unit.
 * After the book's last lemma the plan names no next lemma; a heading there
 * still goes forward, into no unit, so a closing chapter or an index is not
 * carried with the last āyāt (the "As built" note of step 7). Throws, as
 * unitBounds does, on a unit number the muṣḥaf does not have.
 */
export function unitSpan(
  identity: IdentifiedBook,
  kind: AyahUnitKind,
  first: number,
  last: number,
): AyahUnitSpan | null {
  if (last < first) return null;
  const { blocks, lemmas } = identity;
  const [low] = unitBounds(kind, first);
  const [lastLow, high] = unitBounds(kind, last);

  const start = firstLemmaFrom(lemmas, low);
  const next = firstLemmaFrom(lemmas, high + 1);
  if (start === lemmas.length || lemmas[start].first > unitBounds(kind, first)[1]) return null;
  if (next === 0 || lemmas[next - 1].first < lastLow) return null;
  const end = next - 1;

  const firstIndex =
    start === 0 ? headingBefore(identity, lemmas[0]) : boundaryAfter(identity, lemmas[start - 1], lemmas[start].blockIndex);
  const lastIndex =
    (next < lemmas.length
      ? boundaryAfter(identity, lemmas[end], lemmas[next].blockIndex)
      : boundaryAfter(identity, lemmas[end], blocks.length)) - 1;

  let reach = lemmas[start].last;
  for (let i = start; i <= end; i++) reach = Math.max(reach, lemmas[i].last);
  const startsInside = start === 0 && lemmas[0].first > low;
  const endsInside = next === lemmas.length && reach < high;
  const from = startsInside ? lemmas[0].first : low;
  const to = endsInside ? reach : high;

  return {
    kind,
    first,
    last,
    label: labelOf(kind, first, last, from, to),
    firstIndex,
    lastIndex,
    firstBlockId: blocks[firstIndex].id,
    lastBlockId: blocks[lastIndex].id,
    from: ayahKey(lemmas[start].first),
    to: ayahKey(reach),
    startsAt: startsInside ? ayahKey(lemmas[0].first) : null,
    reaches: endsInside ? ayahKey(reach) : null,
  };
}

/** Every unit of a kind the book has a lemma in, in order: what the picker offers. */
export function coveredUnits(
  identity: IdentifiedBook,
  kind: AyahUnitKind,
): AyahUnitSpan[] {
  const units = [...new Set(identity.lemmas.map((lemma) => unitOf(kind, lemma.first)))];
  return units.flatMap((n) => unitSpan(identity, kind, n, n) ?? []);
}

/**
 * The unit of a kind holding the last lemma at or before a block (by its
 * `order`). A block before the book's first lemma gets the first lemma's
 * unit. Step 8's default for the picker, and still its fallback
 * (`unitHoldingBlock`) for a block no unit's span holds.
 */
export function unitAtBlock(
  identity: IdentifiedBook,
  kind: AyahUnitKind,
  order: number,
): number {
  const { blocks, lemmas } = identity;
  let found = lemmas[0];
  for (const lemma of lemmas) {
    if (blocks[lemma.blockIndex].order > order) break;
    found = lemma;
  }
  return unitOf(kind, found.first);
}

/**
 * The unit of a kind whose span (D9: `unitSpan`, as `coveredUnits` gives
 * them) holds a block, by its `order`: the share sheet's default unit (D10).
 * The owner's answer of 2026-12-13: "Open on the unit whose span holds the
 * paragraph on screen, so the heading you're looking at picks its own sūrah
 * or rubʿ." `unitAtBlock` alone opened on the unit before when a unit's
 * opening heading was on screen, since the last lemma before a heading is
 * the previous unit's.
 *
 * A block no span holds (the preface, a closing chapter, or one that is not
 * in the book's blocks) falls back to `unitAtBlock`. `covered` is
 * `coveredUnits(identity, kind)`, passed by a caller that has it already.
 */
export function unitHoldingBlock(
  identity: IdentifiedBook,
  kind: AyahUnitKind,
  order: number,
  covered: readonly AyahUnitSpan[] = coveredUnits(identity, kind),
): number {
  const index = identity.blocks.findIndex((block) => block.order === order);
  const holding = index === -1 ? undefined : covered.find((span) => span.firstIndex <= index && index <= span.lastIndex);
  return holding ? holding.first : unitAtBlock(identity, kind, order);
}
