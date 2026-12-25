import type { Block, MatchedNote, MatnPlace, MatnSharhLink } from '../types';
import { wordsOf } from './matnAlign';
import { noteStanding } from './matnChoices';
import { headingIds } from './matnMatches';
import { holdsNumber, isDivider, isDots, pagesInPrintedOrder, type MatnSharhBook } from './matnSharh';

// What the reader shows of a sharḥ under a paragraph of its matn
// (docs/plans/matn-sharh.md, PR 6): which notes are about it, the words each
// one explains, and a glance at the note. Pure, as the matcher is.

/** A note under a paragraph. */
export interface ParagraphNote {
  /** The sharḥ's block it opens with. */
  blockId: string;
  /** The matcher could not tell, and the owner has not said. */
  unsure: boolean;
  /** The owner chose this place. */
  chosen: boolean;
  /** The matn words it explains, as the matn prints them; null when only a range is known. */
  words: string | null;
}

export type ParagraphNotes =
  | { kind: 'notes'; notes: ParagraphNote[] }
  /** Printed in the sharḥ with no note of its own; `blockId` opens the next note, if any comes after it. */
  | { kind: 'next'; blockId: string | null }
  | { kind: 'absent' };

/** The most matn words a preview quotes: the last ones, which the note's marker follows. */
const QUOTED = 12;

/**
 * Words `from` to `to` of `matnFold(text)`, as `text` prints them. The fold
 * never joins two printed words, so counting each one's own gives the place.
 */
export function printedWords(text: string, from: number, to: number): string {
  let count = 0;
  const kept: string[] = [];
  for (const token of text.split(/\s+/)) {
    const first = count;
    count += wordsOf(token).length;
    if (count > from && first <= to && count > first) kept.push(token);
  }
  return kept.join(' ');
}

/** For each paragraph of the matn, by block id. A chapter heading has no entry: it shows nothing of the sharḥ. */
export function notesByParagraph(
  { result, choices }: Pick<MatnSharhLink, 'result' | 'choices'>,
  matn: readonly Block[],
): Map<string, ParagraphNotes> {
  const shown = new Map<string, ParagraphNotes>();
  if (result.kind !== 'matched') return shown;

  const order = new Map(matn.map((block, index) => [block.id, index]));
  const placed: { note: MatchedNote; place: MatnPlace }[] = [];
  type Entry = { note: MatchedNote; place: MatnPlace | null; unsure: boolean; chosen: boolean };
  const under = new Map<string, Entry[]>();
  const add = (blockId: string, entry: Entry) =>
    under.set(blockId, [...(under.get(blockId) ?? []), entry]);

  for (const note of result.notes) {
    const standing = noteStanding(note, choices);
    // "None of these": it is about no paragraph.
    if (typeof standing === 'object' && standing.kind === 'none') continue;
    const unsure = standing === 'unsure';
    const chosen = typeof standing === 'object';
    const place = chosen ? standing.place : note.place;
    if (place) {
      placed.push({ note, place });
      add(place.blockId, { note, place, unsure, chosen });
    } else if (note.range) {
      // It may be about any of them, so each one says so.
      const { from, to } = note.range;
      for (let i = order.get(from.blockId) ?? 0; i <= (order.get(to.blockId) ?? -1); i++) {
        const { id, text } = matn[i]!;
        // The range starts after the word the note before it was placed at.
        if (id === from.blockId && id !== to.blockId && from.word >= wordsOf(text).length - 1) continue;
        add(id, { note, place: null, unsure, chosen });
      }
    }
  }

  const at = ({ place }: { place: MatnPlace }) => order.get(place.blockId) ?? -1;
  placed.sort((a, b) => at(a) - at(b) || a.place.word - b.place.word);
  const status = new Map(result.paragraphs.map((paragraph) => [paragraph.blockId, paragraph.status]));
  const headings = headingIds(matn);

  matn.forEach(({ id, text }, index) => {
    if (headings.has(id) || !status.has(id) || wordsOf(text).length === 0) return;
    const entries = under.get(id);
    if (entries) {
      const ends = entries.flatMap(({ place }) => (place ? [place.word] : []));
      const notes = entries.map(({ note, place, unsure, chosen }): ParagraphNote => {
        if (!place) return { blockId: note.blockId, unsure, chosen, words: null };
        const before = Math.max(-1, ...ends.filter((word) => word < place.word));
        const from = Math.max(before + 1, place.word - QUOTED + 1);
        return { blockId: note.blockId, unsure, chosen, words: (from > before + 1 ? '… ' : '') + printedWords(text, from, place.word) };
      });
      shown.set(id, { kind: 'notes', notes });
    } else if (status.get(id) === 'absent') {
      shown.set(id, { kind: 'absent' });
    } else {
      shown.set(id, { kind: 'next', blockId: placed.find((entry) => at(entry) > index)?.note.blockId ?? null });
    }
  });
  return shown;
}

export interface NotePreview {
  /** The note's first words, as printed. */
  text: string;
  /** How many printed pages it runs over. */
  pages: number;
}

/** Enough for two lines on the widest screen; the rest is in the sharḥ. */
const PREVIEW_LENGTH = 320;

/**
 * Previews of the sharḥ's notes, by the block each opens with. A note runs to
 * the next one, over as many pages as it takes. Skipped, here and in the
 * length: the matn printed again at the top of each page it runs onto,
 * dividing and dotted lines, headings, and a line that says the same again.
 */
export function notePreviews(
  sharh: MatnSharhBook,
  noteBlockIds: readonly string[],
  most = PREVIEW_LENGTH,
): (noteBlockId: string) => NotePreview | null {
  const pages = pagesInPrintedOrder(sharh);
  const opens = new Set(noteBlockIds);
  const pageOf = new Map(pages.flatMap((page, index) => page.blocks.map((block) => [block.id, index] as const)));

  const read = (noteBlockId: string): NotePreview | null => {
    const first = pageOf.get(noteBlockId);
    if (first === undefined) return null;
    const lines: string[] = [];
    const seen = new Set<string>();
    const sheets = new Set<string>();
    let length = 0;
    for (let index = first; index < pages.length; index++) {
      const { blocks, sheet } = pages[index]!;
      const start = index === first ? blocks.findIndex((block) => block.id === noteBlockId) : 0;
      const divider = blocks.findIndex((block) => isDivider(block.text));
      const hasNote = blocks.some((block) => opens.has(block.id));
      for (let row = start; row < blocks.length; row++) {
        const { id, type, text } = blocks[row]!;
        if (opens.has(id) && id !== noteBlockId) return { text: lines.join(' '), pages: Math.max(1, sheets.size) };
        if (index > first && (row < divider || (divider < 0 && hasNote && holdsNumber(text)))) continue;
        if (type === 'chapter_title' || isDivider(text) || isDots(text)) continue;
        const words = wordsOf(text).join(' ');
        if (seen.has(words)) continue;
        seen.add(words);
        sheets.add(sheet);
        if (length < most) lines.push(text.length > most ? `${text.slice(0, most)}…` : text);
        length += text.length;
      }
    }
    return { text: lines.join(' '), pages: Math.max(1, sheets.size) };
  };
  // Kept: the last note runs to the end of the book, and a row draws often.
  const kept = new Map<string, NotePreview | null>();
  return (noteBlockId) => {
    if (!kept.has(noteBlockId)) kept.set(noteBlockId, read(noteBlockId));
    return kept.get(noteBlockId) ?? null;
  };
}
