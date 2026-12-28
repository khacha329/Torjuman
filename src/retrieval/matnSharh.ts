import type { MatnSharhResult, Page } from '../types';
import { markedPattern, parseArabicNumber } from '../lib/arabic';
import {
  MAX_CELLS, placeExplanations, wordsOf, type PrintedWord, type SharhReading, type SourceBlock,
} from './matnAlign';

// Which note of a sharḥ explains which words of its matn
// (docs/plans/matn-sharh.md).
//
// `sharh.ts` answers another question, where a commentary quotes one ḥadīth,
// by searching; here one book is the matn of the other, and the whole of both
// is lined up at once. Pure: blocks and pages in, places out. No storage, no
// network, no clock.
//
// It is done in two halves, kept apart so that a sharḥ laid out another way
// needs only another first half:
//
// 1. Reading the layout (this file, `readNumberedNotes`): which words of the
//    sharḥ are matn, and where each explanation starts. It sees the sharḥ
//    alone, never the matn.
// 2. Lining the printed matn up with the matn, and placing the explanations by
//    it (matnAlign.ts). It knows nothing of pages.
//
// The layout read here: the top of a page prints a piece of the matn with
// markers in it, «(١)», «(٢)», a line divides the page, and below it each
// paragraph that opens with a number explains the words before that marker.
//
// - The sharḥ's pages are put in printed order. In one measured book thirteen
//   of them stand elsewhere in the file, and read as they stand its matn jumps
//   back and forth.
// - Notes are paired with markers in order, inside one printed page, because
//   the numbering starts again on each.

/**
 * Raised by one with every change that can move a match, here, in
 * matnAlign.ts, matnQuotes.ts or `matchBooks`: a stored match made by another number is rebuilt.
 */
export const MATCHER_VERSION = 2;

/** The parts of a book the matcher reads: its blocks in book order, its pages. */
export interface MatnSharhBook {
  blocks: readonly SourceBlock[];
  pages: readonly Pick<Page, 'id' | 'volume' | 'printPage'>[];
}

// ---------------------------------------------------------------------------
// Reading a page
// ---------------------------------------------------------------------------

const NUMBER = '\\(\\s*([٠-٩\\d]{1,2})\\s*\\)';
const MARKER = new RegExp(NUMBER, 'g');
const OPENS_WITH_NUMBER = new RegExp(`^\\s*${NUMBER}`);
const anyOf = (...written: string[]) => `(?:${written.map(markedPattern).join('|')})`;

/** A numbered line that only says where a ḥadīth or verse is found. */
const CITATION = new RegExp(
  '^\\s*\\([٠-٩\\d]+\\)\\s*' +
    anyOf('رواه', 'أخرجه', 'تقدم تخريجه', 'سبق تخريجه', 'مسلم،', 'البخاري،', 'أنظر', 'انظر', 'متفق'),
  'u',
);
/** How a paragraph that explains words begins, when its number was not printed. */
const EXPLAINS = new RegExp(`^${anyOf('أي', 'قوله', 'المراد', 'يعني')}\\s`, 'u');
/** The words a note may put before the matn it quotes. */
const BEFORE_QUOTE = new RegExp(`^\\s*${anyOf('قوله', 'أي')}\\s`, 'u');

/** The line between matn and notes: a row of taṭwīl, sometimes with a stray ت. */
export const isDivider = (text: string) => /^[ـ\s.ت]+$/.test(text) && text.includes('ـ');
export const isDots = (text: string) => /^[\s.]*$/.test(text);
/** Whether a note's number stands anywhere in it, as in the matn a page prints. */
export const holdsNumber = (text: string) => new RegExp(NUMBER).test(text);
const endsSentence = (text: string) => /[.؟!"]\s*$/.test(text.replace(/\(\s*[٠-٩\d]+\s*\)\s*/g, ''));

const openingNumber = (text: string): number | null => {
  const found = OPENS_WITH_NUMBER.exec(text);
  return found ? parseArabicNumber(found[1]) : null;
};

/** One page of the sharḥ, in printed order, without its footnotes. `sheet` is its volume and printed page. */
interface SharhPage {
  blocks: SourceBlock[];
  volume: number;
  printPage: number;
  sheet: string;
}

export function pagesInPrintedOrder(sharh: MatnSharhBook): SharhPage[] {
  const known = new Map(sharh.pages.map((page) => [page.id, page]));
  const pages = new Map<string, SharhPage>();
  let volume = 0;
  let printPage = 0;
  for (const block of sharh.blocks) {
    if (block.type === 'footnote') continue;
    let page = pages.get(block.pageId);
    if (!page) {
      // A page with no number of its own takes the one before it in the file.
      const own = known.get(block.pageId);
      if (own?.volume != null && own.volume !== volume) {
        volume = own.volume;
        printPage = 0;
      }
      printPage = own?.printPage ?? printPage;
      page = { blocks: [], volume, printPage, sheet: `${volume}:${printPage}` };
      pages.set(block.pageId, page);
    }
    page.blocks.push(block);
  }
  // The sort is stable, so pages that share a number keep the file's order.
  return [...pages.values()].sort((a, b) => a.volume - b.volume || a.printPage - b.printPage);
}

interface Marker {
  number: number;
  page: number;
  /** The index of the first printed word after it. */
  at: number;
  taken: boolean;
}

interface Note {
  block: SourceBlock;
  page: number;
  /** Its place among the page's blocks. */
  row: number;
  number: number;
  citation: boolean;
  /** Under a second divider, where a page's own footnotes stand. */
  low: boolean;
  /** The number was corrected from the one printed. */
  renumbered: boolean;
  unnumbered: boolean;
  marker: Marker | null;
}

function readPages(pages: SharhPage[]): { printed: PrintedWord[]; markers: Marker[]; notes: Note[] } {
  const printed: PrintedWord[] = [];
  const markers: Marker[] = [];
  const notes: Note[] = [];
  pages.forEach(({ blocks }, page) => {
    const divider = blocks.findIndex((block) => isDivider(block.text));
    const second = divider < 0 ? -1 : blocks.findIndex((block, row) => row > divider && isDivider(block.text));
    const numbers = new Set(blocks.map((block) => openingNumber(block.text)).filter((number) => number !== null));
    const numbered = blocks.filter((block, row) => row > divider && OPENS_WITH_NUMBER.test(block.text));
    const onlyCitations = divider >= 0 && numbered.length > 0 && numbered.every((block) => CITATION.test(block.text));
    let inNotes = false;
    let content = 0;
    blocks.forEach((block, row) => {
      if (block.type === 'chapter_title' || isDivider(block.text) || isDots(block.text)) return;
      content++;
      const number = openingNumber(block.text);
      // Matn may itself open with a marker, for words that ended on the page before.
      const matnOpensWithMarker = number !== null && content === 1 && divider > row;
      if (number !== null && !matnOpensWithMarker) {
        inNotes = true;
        notes.push({
          block, page, row, number,
          citation: CITATION.test(block.text), low: second >= 0 && row > second,
          renumbered: false, unnumbered: false, marker: null,
        });
        return;
      }
      if (inNotes) return;
      const inside = [...block.text.matchAll(MARKER)].map((found) => ({
        number: parseArabicNumber(found[1])!, start: found.index, end: found.index + found[0].length,
      }));
      // With no divider, matn is told from a note that runs on by the markers in it.
      const above = divider >= 0 ? row < divider : numbers.size > 0;
      if (!above && !inside.some((marker) => numbers.has(marker.number))) return;
      // A verse's reference, [البقرة: ٢], is the editor's. Blanked, not cut: the offsets stay.
      const text = block.text.replace(/\[[^\]]*\]/g, (reference) => ' '.repeat(reference.length));
      const add = (part: string) => {
        for (const word of wordsOf(part)) printed.push({ word, block, weight: onlyCitations ? 0.5 : 1 });
      };
      let from = 0;
      for (const marker of inside) {
        add(text.slice(from, marker.start));
        if (!(matnOpensWithMarker && marker.start < 3)) {
          markers.push({ number: marker.number, page, at: printed.length, taken: false });
        }
        from = marker.end;
      }
      add(text.slice(from));
    });
  });
  return { printed, markers, notes };
}

// ---------------------------------------------------------------------------
// Notes and markers
// ---------------------------------------------------------------------------

/** «(٢) (٢)» for (١) (٢): the first of two equal numbers, when the one before it is missing. */
function correctRepeatedNumbers(notes: Note[]): void {
  notes.forEach((note, i) => {
    const before = notes[i - 1];
    const after = notes[i + 1];
    if (!after || after.page !== note.page || after.number !== note.number || after.citation || after.low) return;
    if (note.number <= 1 || (before && before.page === note.page && before.number === note.number - 1)) return;
    note.number--;
    note.renumbered = true;
    after.renumbered = true;
  });
}

/** Pairs notes with markers, neither out of order, for the best total. */
function pairInOrder(notes: Note[], markers: Marker[], pages: SharhPage[]): void {
  const opensPage = notes.map((note, i) => i === 0 || notes[i - 1].page !== note.page);
  const fit = (n: number, marker: Marker): number => {
    const note = notes[n];
    const apart = Math.abs(note.page - marker.page);
    if (apart > 4) return -9;
    const same = note.number === marker.number;
    // Only the note that opens a page can belong to a marker of another one:
    // it was carried over, and its number, above 1, says so.
    const carriedOver = same && note.number > 1 && opensPage[n];
    if (pages[note.page].sheet !== pages[marker.page].sheet && !carriedOver) return -9;
    return (same ? 4 : -2) - apart * 0.5 - (note.citation ? 1.5 : 0) - (note.low ? 2 : 0);
  };
  const total = Array.from({ length: notes.length + 1 }, () => new Float32Array(markers.length + 1));
  for (let i = 1; i <= notes.length; i++) {
    for (let j = 1; j <= markers.length; j++) {
      total[i][j] = Math.max(total[i - 1][j], total[i][j - 1], total[i - 1][j - 1] + fit(i - 1, markers[j - 1]));
    }
  }
  let i = notes.length;
  let j = markers.length;
  while (i > 0 && j > 0) {
    if (total[i][j] === total[i - 1][j]) i--;
    else if (total[i][j] === total[i][j - 1]) j--;
    else {
      notes[--i].marker = markers[--j];
      markers[j].taken = true;
    }
  }
}

/**
 * A marker left over may belong to a note printed without its number: a
 * paragraph among the page's notes that begins as an explanation does, or the
 * first one under the divider of a page that has no numbered note at all.
 */
function addUnnumberedNotes(notes: Note[], markers: Marker[], pages: SharhPage[]): void {
  for (const marker of markers) {
    if (marker.taken) continue;
    const { blocks } = pages[marker.page];
    const divider = blocks.findIndex((block) => isDivider(block.text));
    let row = -1;
    const before = notes
      .filter((note) => note.page === marker.page && note.marker !== null && note.marker.at <= marker.at)
      .at(-1);
    if (before) {
      const next = blocks.findIndex((block, r) => r > before.row && OPENS_WITH_NUMBER.test(block.text));
      row = blocks.findIndex((block, r) => r > before.row && (next < 0 || r < next) && EXPLAINS.test(block.text));
    } else if (divider >= 0 && !blocks.some((block) => OPENS_WITH_NUMBER.test(block.text))) {
      const first = blocks.findIndex((block, r) => r > divider && block.type !== 'chapter_title' && !isDots(block.text));
      const last = pages[marker.page - 1]?.blocks
        .filter((block) => !isDots(block.text) && !isDivider(block.text) && !CITATION.test(block.text))
        .at(-1);
      // Unless the page before broke off mid-sentence: then it is that note, going on.
      if (!last || endsSentence(last.text)) row = first;
    }
    if (row < 0) continue;
    marker.taken = true;
    notes.push({
      block: blocks[row], page: marker.page, row, number: marker.number,
      citation: false, low: false, renumbered: false, unnumbered: true, marker,
    });
  }
  notes.sort((a, b) => a.page - b.page || a.row - b.row);
}

/**
 * The numbers a page prints more than once in its matn, as `page/number`. Which
 * of the two markers a note of that number belongs to is a guess, usually right
 * and sometimes not, so the note is never certain (the owner's rule,
 * 2026-12-24). `page` is a page of the file: on a printed page that the file
 * splits over several, the numbering may well begin again.
 */
function repeatedNumbers(markers: Marker[]): Set<string> {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const { page, number } of markers) {
    const key = `${page}/${number}`;
    if (seen.has(key)) repeated.add(key);
    seen.add(key);
  }
  return repeated;
}

/** The first half, for a sharḥ of numbered notes under printed matn. */
export function readNumberedNotes(sharh: MatnSharhBook): SharhReading | { kind: 'too-long'; cells: number } {
  const pages = pagesInPrintedOrder(sharh);
  const { printed, markers, notes } = readPages(pages);
  // The pairing keeps four bytes for each note and marker, under the same limit.
  const cells = notes.length * markers.length * 4;
  if (cells > MAX_CELLS) return { kind: 'too-long', cells };
  correctRepeatedNumbers(notes);
  pairInOrder(notes, markers, pages);
  addUnnumberedNotes(notes, markers, pages);
  const repeated = repeatedNumbers(markers);
  return {
    printed,
    explanations: notes
      // A numbered citation that no marker claimed is an ordinary footnote.
      .filter((note) => note.marker !== null || !(note.citation || note.low))
      .map(({ block, page, marker, number, citation, low, renumbered, unnumbered }) => ({
        block,
        at: marker && marker.at,
        opening: block.text.replace(OPENS_WITH_NUMBER, '').replace(BEFORE_QUOTE, ''),
        doubtful:
          renumbered || unnumbered || (marker !== null && marker.number !== number) ||
          repeated.has(`${marker?.page ?? page}/${number}`),
        onlyIfPlaced: citation || low,
      })),
  };
}

/** The notes of `sharh` by the words of `matn` they explain, and what each matn paragraph has. */
export function matchMatnSharh(matn: MatnSharhBook, sharh: MatnSharhBook): MatnSharhResult {
  const reading = readNumberedNotes(sharh);
  return 'kind' in reading ? reading : placeExplanations(matn.blocks, reading);
}
