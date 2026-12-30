import type { Block, Book, MatchedNote, MatnSharhLink, MatnSharhResult } from '../types';
import { sha256 } from '../lib/hash';
import { wordsOf } from './matnAlign';
import { carryChoices, noteStanding, quotesItsMatn } from './matnChoices';
import { matchQuotedMatn } from './matnQuotes';
import { MATCHER_VERSION, matchMatnSharh, type MatnSharhBook } from './matnSharh';
import { matnFold } from './sharh';

// What stands between the matcher and the Library's "Sharh" page
// (docs/plans/matn-sharh.md, PR 5): when the matches must be made again, what
// to say of them, and which books to suggest. Pure, as the matcher is; the
// storage and the worker are in matnLinking.ts.

/** The part of a link that a rebuild replaces. */
export type Matches = Pick<MatnSharhLink, 'result' | 'choices' | 'matchedFrom'>;

/**
 * What identifies a book's text in `matchedFrom`: a hash of all the matcher
 * reads of it. Not the import time, which a book imported again changes with
 * every word the same, and which says nothing of a page repaired in place.
 */
export function textIdentity({ blocks, pages }: MatnSharhBook): string {
  return sha256(
    JSON.stringify([
      blocks.map(({ id, pageId, type, text }) => [id, pageId, type, text]),
      pages.map(({ id, volume, printPage }) => [id, volume, printPage]),
    ]),
  );
}

/** Under this share of certain notes a numbered sharḥ is tried as one that quotes its matn. */
const PLACED = 0.5;
/** A sharḥ with fewer numbered notes than this for a page has only stray numbers, not that layout. */
const NOTES_PER_PAGE = 0.1;

/**
 * Whichever of the two layouts the sharḥ has. The numbered one is read first
 * and stands when it places its notes, so that a sharḥ of that layout is never
 * read another way (docs/plans/sharh-layouts.md). Numbered notes that are not
 * placed, where the sharḥ does not quote this matn either, are another book's:
 * they are kept, and the page warns.
 */
export function matchBooks(matn: MatnSharhBook, sharh: MatnSharhBook): MatnSharhResult {
  const numbered = matchMatnSharh(matn, sharh);
  if (numbered.kind === 'too-long') return numbered;
  const notes = numbered.kind === 'matched' ? numbered.notes : [];
  const placed = notes.filter((note) => note.certainty === 'confident').length;
  if (notes.length > 0 && placed >= notes.length * PLACED) return numbered;
  const quoted = matchQuotedMatn(matn, sharh);
  if (quoted.kind === 'matched') return quoted;
  return notes.length > 0 && notes.length >= sharh.pages.length * NOTES_PER_PAGE ? numbered : quoted;
}

/**
 * The matches of these two books as they are now, with the owner's choices
 * carried over; or null when `before` was made from the same texts by the same
 * matcher, and so still holds.
 */
export function rebuildMatches(matn: MatnSharhBook, sharh: MatnSharhBook, before: Matches | null): Matches | null {
  const matchedFrom = { matcher: MATCHER_VERSION, matn: textIdentity(matn), sharh: textIdentity(sharh) };
  const from = before?.matchedFrom;
  if (from && from.matcher === matchedFrom.matcher && from.matn === matchedFrom.matn && from.sharh === matchedFrom.sharh) {
    return null;
  }
  const result = matchBooks(matn, sharh);
  return { result, choices: carryChoices(before?.choices ?? [], { matn, sharh, result }), matchedFrom };
}

// ---------------------------------------------------------------------------
// What the page says of the matches
// ---------------------------------------------------------------------------

/**
 * Under this share of matched notes the page warns. Measured on the two pairs
 * of the plan (2026-12-24): each matn with its own sharḥ matched 86% and 90% of
 * the notes, and with the other's sharḥ 1.5% and 3.4%. Half is far from both.
 */
const LOW_SHARE = 0.5;

export interface MatchSummary {
  notes: number;
  /** Notes with a place: the matcher's when confident, or the owner's own. */
  matched: number;
  unsure: number;
  low: boolean;
  /** Matn paragraphs the sharḥ prints with no note of their own. */
  withoutNote: number;
  /** Matn paragraphs that only unsure notes may be about: whether the sharḥ prints them is not known. */
  unsureParagraphs: number;
  /**
   * Matn paragraphs not found in the sharḥ, in book order, headings left out.
   * Of a sharḥ that quotes its matn, all with no note: whether it has their
   * words somewhere says nothing, since it may explain them without quoting.
   */
  notFound: Block[];
}

/** Null when nothing was matched: `result.kind` says why. */
export function summarise({ result, choices }: Pick<MatnSharhLink, 'result' | 'choices'>, matn: readonly Block[]): MatchSummary | null {
  if (result.kind !== 'matched') return null;
  // A phrase explained inside a passage is part of that note, not one more.
  const standings = result.notes.filter((note) => !note.within).map((note) => noteStanding(note, choices));
  const matched = standings.filter(
    (standing) => standing === 'confident' || (typeof standing === 'object' && standing.kind === 'place'),
  ).length;
  const status = new Map(result.paragraphs.map((paragraph) => [paragraph.blockId, paragraph.status]));
  // Where the owner has put a note, the paragraph has one, whatever the matcher made of it.
  for (const standing of standings) {
    if (typeof standing === 'object' && standing.kind === 'place') status.set(standing.place.blockId, 'noted');
  }
  const headings = headingIds(matn);
  const quotes = quotesItsMatn(result);
  const paragraphs = matn.filter((block) => !headings.has(block.id) && wordsOf(block.text).length > 0);
  return {
    notes: standings.length,
    matched,
    unsure: standings.filter((standing) => standing === 'unsure').length,
    low: matched < standings.length * LOW_SHARE || standings.length === 0,
    withoutNote: quotes ? 0 : paragraphs.filter((block) => status.get(block.id) === 'printed').length,
    unsureParagraphs: paragraphs.filter((block) => status.get(block.id) === 'unsure').length,
    notFound: paragraphs.filter((block) => status.get(block.id) === 'absent' || (quotes && status.get(block.id) === 'printed')),
  };
}

/** How many matches the owner is shown before a sharḥ that quotes its matn is trusted (the owner's Q3). */
const SAMPLES = 10;

/**
 * The passages to show: one from each tenth of the book's certain ones, since
 * the signs that open a passage change inside one book. Which one in each is
 * drawn by a hash of the two texts, so nobody picks them, and the page opened
 * again shows the same.
 */
export function samplesOf({ result, matchedFrom }: Pick<MatnSharhLink, 'result' | 'matchedFrom'>): MatchedNote[] {
  if (result.kind !== 'matched') return [];
  const certain = result.notes.filter((note) => note.within === null && note.certainty === 'confident');
  const parts = Math.min(SAMPLES, certain.length);
  return Array.from({ length: parts }, (_, part) => {
    const first = Math.floor((part * certain.length) / parts);
    const size = Math.floor(((part + 1) * certain.length) / parts) - first;
    const drawn = Number.parseInt(sha256(`${matchedFrom.matn} ${matchedFrom.sharh} ${part}`).slice(0, 8), 16);
    return certain[first + (drawn % size)]!;
  });
}

/**
 * The matn's chapter headings, which do not count as unmatched (the owner's
 * decision). Besides the blocks typed as headings: a turath book prints a
 * chapter's title a second time, as one or more ordinary paragraphs right under
 * its heading. Of the 49 paragraphs of pair 2's matn that this matcher does not
 * find, 15 are typed as headings, and leaving out the repeats too leaves 12. Four words of five are
 * enough, since the two printings differ by a word here and there.
 */
export function headingIds(blocks: readonly Pick<Block, 'id' | 'type' | 'text'>[]): Set<string> {
  const headings = new Set<string>();
  let title: Set<string> | null = null;
  for (const { id, type, text } of blocks) {
    const words = wordsOf(text);
    if (type === 'chapter_title') {
      headings.add(id);
      title = new Set(words);
    } else if (title && words.length > 0) {
      const repeated = words.filter((word) => title!.has(word)).length;
      if (repeated >= words.length * 0.8) headings.add(id);
      else title = null;
    }
  }
  return headings;
}

// ---------------------------------------------------------------------------
// Which books to suggest
// ---------------------------------------------------------------------------

/** Words of a title that say what kind of book it is, or nothing, as `matnFold` writes them. */
const SAYS_NOTHING = new Set(
  ['شرح', 'كتاب', 'متن', 'رسالة', 'مختصر', 'في', 'على', 'من', 'عن', 'إلى', 'بن', 'ابن'].map((word) => matnFold(word)),
);
const IS_SHARH = /شرح|حاشيه|تعليق/;

const titleWords = (title: string) =>
  new Set(
    matnFold(title)
      .split(' ')
      .map((word) => word.replace(/^و?ال/, ''))
      .filter((word) => word.length > 1 && !SAYS_NOTHING.has(word)),
  );

/**
 * Splits `books` into those whose title shares at least half the words of the
 * shorter title with the matn's, best first, and the rest as they came. Of the
 * shorter, because a sharḥ's title may add words («فتح … شرح …») or name one of
 * the several texts its matn is printed with.
 */
export function suggestSharhs(matn: Book, books: readonly Book[]): { suggested: Book[]; others: Book[] } {
  const wanted = titleWords(matn.title);
  const scored = books.map((book) => {
    const words = titleWords(book.title);
    const shared = [...words].filter((word) => wanted.has(word)).length;
    const share = shared / Math.max(1, Math.min(words.size, wanted.size));
    return { book, share, score: share + shared / 100 + (IS_SHARH.test(matnFold(book.title)) ? 1 : 0) };
  });
  return {
    suggested: scored
      .filter(({ share }) => share >= 0.5)
      .sort((a, b) => b.score - a.score)
      .map(({ book }) => book),
    others: scored.filter(({ share }) => share < 0.5).map(({ book }) => book),
  };
}
