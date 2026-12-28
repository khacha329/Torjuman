import type { MatnPlace, MatnSharhAnswer, MatnSharhLink } from '../types';
import { wordsOf, type SourceBlock } from './matnAlign';
import { noteStanding } from './matnChoices';
import { headingIds } from './matnMatches';
import { notePreviews, printedWords } from './matnNotes';
import type { MatnSharhBook } from './matnSharh';

// Where a note the matcher was not sure of may belong, for the owner to choose
// (docs/plans/matn-sharh.md, PR 7): up to three places of the matn. Pure, as
// the matcher is, and it decides nothing.
//
// The notes come in the matn's order, so a note's place is between those of
// the nearest notes either side of it that are certain. In that stretch it is
// after the words a clause ends with, since that is where a marker is printed.
// The matcher's own guess comes first; the rest are ranked by the words each
// clause shares with the note, which usually repeats some of what it explains.
//
// For a sharḥ that quotes its matn a place has a first word too. Only its
// passages are asked about, and only they bound one another: a phrase goes
// with its passage.

/** The most places offered (the owner's decision). */
const OFFERED = 3;
/** How much of a note is compared: it names the words it explains at its start. */
const NOTE_WORDS = 40;

/** A word that says something, without what is joined to its front; null for a short one. */
const telling = (word: string): string | null => {
  const bare = word.replace(/^[وفبل]?ال|^[وف]/, '');
  return bare.length >= 3 ? bare : null;
};

interface Clause {
  /** Its first and last words, counted over the whole matn. */
  from: number;
  to: number;
  place: MatnPlace;
}

/** What `suggestPlaces` reads of a matn, made once for all its notes. */
export interface MatnClauses {
  words: string[];
  clauses: Clause[];
  /** Where each paragraph starts, in words of the whole matn. */
  starts: Map<string, number>;
  headings: Set<string>;
}

/** The matn cut where its punctuation or a paragraph ends. A heading has no clause: the reader shows no note under one. */
export function clausesOf(matn: readonly SourceBlock[]): MatnClauses {
  const headings = headingIds(matn);
  const words: string[] = [];
  const clauses: Clause[] = [];
  const starts = new Map<string, number>();
  for (const { id, type, text } of matn) {
    if (type === 'footnote') continue;
    const start = words.length;
    starts.set(id, start);
    let from = start;
    const close = () => {
      if (words.length > from && !headings.has(id)) {
        clauses.push({ from, to: words.length - 1, place: { blockId: id, word: words.length - 1 - start } });
      }
      from = words.length;
    };
    for (const token of text.split(/\s+/)) {
      words.push(...wordsOf(token));
      if (/[.،,؛;:؟?!)\]}»﴾"]$/.test(token)) close();
    }
    close();
  }
  return { words, clauses, starts, headings };
}

/** A place offered: the last word a note explains, and for a passage the first. */
type Offered = Pick<Extract<MatnSharhAnswer, { kind: 'place' }>, 'place' | 'from'>;

/**
 * Up to three places for a note, the likeliest first; none when the matn has
 * no words where it may stand. `noteText` is the note without the matn printed
 * above it.
 */
export function suggestPlaces(
  noteBlockId: string,
  noteText: string,
  { result, choices }: Pick<MatnSharhLink, 'result' | 'choices'>,
  { words, clauses, starts, headings }: MatnClauses,
): Offered[] {
  if (result.kind !== 'matched') return [];
  const notes = result.notes.filter((other) => !other.within);
  const index = notes.findIndex((note) => note.blockId === noteBlockId);
  const note = notes[index];
  if (!note) return [];
  const at = (place: MatnPlace) => (starts.get(place.blockId) ?? 0) + place.word;
  /** The place of a note that is certain, by the matcher or the owner. */
  const certain = (row: number): number | null => {
    const other = notes[row]!;
    const standing = noteStanding(other, choices);
    if (typeof standing === 'object') return standing.kind === 'place' ? at(standing.place) : null;
    return standing === 'confident' && other.place ? at(other.place) : null;
  };
  let low = -1;
  for (let row = index - 1; row >= 0 && low < 0; row--) low = certain(row) ?? -1;
  let high = words.length;
  for (let row = index + 1; row < notes.length && high === words.length; row++) high = certain(row) ?? high;

  const own = note.place && at(note.place);
  // The notes around it are out of order: only its own paragraphs can be trusted.
  if (low >= high || (own !== null && (own < low || own > high))) {
    const ends = note.place ? [note.place, note.place] : [note.range!.from, note.range!.to];
    low = (starts.get(ends[0]!.blockId) ?? 0) - 1;
    high = [...starts.values()].find((start) => start > at(ends[1]!)) ?? words.length;
  }

  const said = new Set(wordsOf(noteText).slice(0, NOTE_WORDS).flatMap((word) => telling(word) ?? []));
  const ranked = clauses
    .filter((clause) => clause.to > low && clause.to < high)
    .map((clause) => {
      const own = new Set(words.slice(Math.max(clause.from, low + 1), clause.to + 1).flatMap((word) => telling(word) ?? []));
      return { clause, shared: [...own].filter((word) => said.has(word)).length };
    });
  const from = own ?? low;
  // Equal ones by how near they are to the guess, or to the note before.
  ranked.sort((a, b) => b.shared - a.shared || Math.abs(a.clause.to - from) - Math.abs(b.clause.to - from));

  const offered: (Offered & { word: number })[] = [];
  // The matcher may have placed it in a heading, where the reader would show it nowhere.
  if (note.place && !headings.has(note.place.blockId)) offered.push({ word: own!, place: note.place, ...(note.from && { from: note.from }) });
  for (const { clause } of ranked) {
    if (offered.length === OFFERED) break;
    // Two places a word apart are one place to a reader.
    if (offered.every(({ word }) => Math.abs(word - clause.to) > 1)) {
      const from = { blockId: clause.place.blockId, word: clause.place.word - (clause.to - clause.from) };
      offered.push({ word: clause.to, place: clause.place, ...(note.from && { from }) });
    }
  }
  if (offered.length === 0 && note.range && !headings.has(note.range.to.blockId)) return [{ place: note.range.to }];
  return offered.map(({ word: _, ...place }) => place);
}

// ---------------------------------------------------------------------------
// The question as the owner sees it
// ---------------------------------------------------------------------------

/** A place offered, with enough of the matn around it to tell it from the others. */
export interface OfferedPlace {
  place: MatnPlace;
  /** For a passage: the first word it would explain. */
  from?: MatnPlace;
  before: string;
  /** The words the note would explain, the last ones before its marker. */
  words: string;
  after: string;
}

export interface NoteQuestion {
  /** The note's text, cut when it is very long. */
  note: string;
  places: OfferedPlace[];
  /** The owner's answer while it stands: a place's index in `places`, or none of them. */
  chosen: number | 'none' | null;
  /** What "None of these" stores. */
  none: MatnSharhAnswer;
}

const EXPLAINED = 8;
const AROUND = 14;
/** Enough of a note to know what it is about; a note can run over fourteen pages. */
const NOTE_LENGTH = 700;

/** Asks about the notes of one pair of books. What it reads of them is made at the first question. */
export function noteQuestions(matn: MatnSharhBook, sharh: MatnSharhBook) {
  let clauses: MatnClauses | null = null;
  let texts: ReturnType<typeof notePreviews> | null = null;
  const paragraphs = new Map(matn.blocks.map((block) => [block.id, block.text]));

  const show = ({ place, from }: Offered): OfferedPlace => {
    const text = paragraphs.get(place.blockId) ?? '';
    const last = wordsOf(text).length - 1;
    const starts = from && (from.blockId === place.blockId ? from.word : 0);
    const explained = Math.max(starts ?? 0, place.word - EXPLAINED + 1);
    const first = Math.max(0, explained - AROUND);
    const end = Math.min(last, place.word + AROUND);
    return {
      place,
      ...(from && { from }),
      before: explained > 0 ? (first > 0 ? '… ' : '') + printedWords(text, first, explained - 1) : '',
      words: printedWords(text, explained, place.word),
      after: place.word < last ? printedWords(text, place.word + 1, end) + (end < last ? ' …' : '') : '',
    };
  };

  return (link: Pick<MatnSharhLink, 'result' | 'choices'>, noteBlockId: string): NoteQuestion | null => {
    const note = link.result.kind === 'matched' ? link.result.notes.find(({ blockId }) => blockId === noteBlockId) : undefined;
    if (!note || link.result.kind !== 'matched') return null;
    clauses ??= clausesOf(matn.blocks);
    texts ??= notePreviews(sharh, link.result.notes, { most: NOTE_LENGTH, quotation: true });
    const text = texts(noteBlockId)?.text ?? '';
    let places = suggestPlaces(noteBlockId, text, link, clauses);
    const standing = noteStanding(note, link.choices);
    let chosen: NoteQuestion['chosen'] = null;
    if (typeof standing === 'object') {
      if (standing.kind === 'none') chosen = 'none';
      else {
        const { place, from } = standing;
        const same = ({ place: other }: Offered) => other.blockId === place.blockId && other.word === place.word;
        // Answers given since to the notes around it can leave it out of what is offered now.
        if (!places.some(same)) places = [{ place, ...(from && { from }) }, ...places].slice(0, OFFERED);
        chosen = places.findIndex(same);
      }
    }
    return {
      note: text,
      places: places.map(show),
      chosen,
      // A note with only a range is refused for all of it: its ends are named too.
      none: { kind: 'none', offered: [...places.map(({ place }) => place), ...(note.range ? [note.range.from, note.range.to] : [])] },
    };
  };
}
