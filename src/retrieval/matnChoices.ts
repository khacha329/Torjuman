import type {
  Block, MatchedNote, MatnSharhAnswer, MatnSharhChoice, MatnSharhLink, MatnSharhResult,
} from '../types';
import { sha256 } from '../lib/hash';
import { wordsOf } from './matnAlign';
import { pagesInPrintedOrder, type MatnSharhBook } from './matnSharh';

// The owner's choices about the notes the matcher was not sure of, and what
// becomes of them when the matches are rebuilt (docs/plans/matn-sharh.md).
//
// The rule is the owner's: a choice stays only if its matn words and its note
// are unchanged; otherwise the note is "Not sure" again. Both are compared as
// the matcher reads them, by `wordsOf`: vowels and punctuation are not a
// change, a word is.
//
// - "Its matn words" are the whole paragraph they stand in. A place is a count
//   of words from the paragraph's start, so a word added before it would point
//   the choice at another word; and the few words before a place can be the
//   same in two paragraphs, where a whole paragraph is not.
// - "Its note" runs to the next note, as it does for the reader. So a note is
//   changed too when a new one is found inside it. A passage's runs to the
//   next passage, the phrases explained inside it being part of it.
//
// Where it cannot tell, it asks again: a wrong place shown as the owner's own
// choice costs more than a question does. Pure, as the matcher is.

/** The matn and the sharḥ, and what the matcher made of them. */
export interface MatchedBooks {
  matn: MatnSharhBook;
  sharh: MatnSharhBook;
  result: MatnSharhResult;
}

const hashOf = (texts: readonly string[]) => sha256(texts.map((text) => wordsOf(text).join(' ')).join('\n'));

/** The two hashes of a choice as these books have it; null for a text they lack. */
function hashesIn({ matn, sharh, result }: MatchedBooks) {
  const paragraphs = new Map(matn.blocks.map((block) => [block.id, block.text]));
  const order = new Map(matn.blocks.map((block, row) => [block.id, row]));
  const printed: Pick<Block, 'id' | 'text'>[] = pagesInPrintedOrder(sharh).flatMap((page) => page.blocks);
  const rows = new Map(printed.map((block, row) => [block.id, row]));
  const notes = result.kind === 'matched' ? result.notes : [];
  const opens = new Set(notes.map((note) => note.blockId));
  const phrases = new Set(notes.flatMap((note) => (note.within ? [note.blockId] : [])));

  return {
    matn(answer: MatnSharhAnswer): string | null {
      if (answer.kind === 'place' && answer.from) {
        // A passage explains the paragraphs between its ends too. Not the
        // footnotes there, which are the matn's editor's and never matched.
        const [first, last] = [order.get(answer.from.blockId), order.get(answer.place.blockId)];
        if (first === undefined || last === undefined || first > last || (first === last && answer.from.word > answer.place.word)) return null;
        const explained = matn.blocks.slice(first, last + 1).filter((block) => block.type !== 'footnote');
        return hashOf(explained.map((block) => block.text));
      }
      const places = answer.kind === 'place' ? [answer.place] : answer.kind === 'none' ? answer.offered : [];
      const texts = [...new Set(places.map((place) => place.blockId))].map((id) => paragraphs.get(id));
      return texts.every((text) => text !== undefined) ? hashOf(texts) : null;
    },
    note(noteBlockId: string): string | null {
      const first = rows.get(noteBlockId);
      if (first === undefined || !opens.has(noteBlockId)) return null;
      const ends = (id: string) => opens.has(id) && (phrases.has(noteBlockId) || !phrases.has(id));
      let end = first + 1;
      while (end < printed.length && !ends(printed[end].id)) end++;
      return hashOf(printed.slice(first, end).map((block) => block.text));
    },
  };
}

/** A new choice, tied to the words it is made on. Null when these books do not have them. */
export function makeChoice(
  noteBlockId: string,
  answer: MatnSharhAnswer,
  books: MatchedBooks,
  chosenAt: number,
): MatnSharhChoice | null {
  const hashes = hashesIn(books);
  const matnHash = hashes.matn(answer);
  const noteHash = hashes.note(noteBlockId);
  if (matnHash === null || noteHash === null) return null;
  return { noteBlockId, answer, matnHash, noteHash, stands: true, chosenAt };
}

/**
 * The choices after a rebuild, each judged afresh against the new books and
 * matches. None is dropped: one that no longer holds has `stands` false, and
 * stands again if a later rebuild finds its words back.
 */
export function carryChoices(choices: readonly MatnSharhChoice[], rebuilt: MatchedBooks): MatnSharhChoice[] {
  if (choices.length === 0) return [];
  const hashes = hashesIn(rebuilt);
  return choices.map((choice) => ({
    ...choice,
    stands: hashes.matn(choice.answer) === choice.matnHash && hashes.note(choice.noteBlockId) === choice.noteHash,
  }));
}

/**
 * What to show for a note: the owner's answer while it stands. A note whose
 * answer no longer stands is unsure even where the matcher is now confident:
 * the owner answered once, and is asked again rather than overruled. An answer
 * taken back is none.
 */
export function noteStanding(
  note: MatchedNote,
  choices: readonly MatnSharhChoice[],
): MatchedNote['certainty'] | Exclude<MatnSharhAnswer, { kind: 'open' }> {
  const choice = choices.find(({ noteBlockId }) => noteBlockId === note.blockId);
  if (!choice || choice.answer.kind === 'open') return note.certainty;
  return choice.stands ? choice.answer : 'unsure';
}

// ---------------------------------------------------------------------------
// The owner's word on a whole sharḥ (docs/plans/sharh-layouts.md, Q3)
// ---------------------------------------------------------------------------

/** Whether these are the matches of a sharḥ that quotes its matn: only its notes say what they are within. */
export const quotesItsMatn = (result: MatnSharhResult) =>
  result.kind === 'matched' && result.notes.some((note) => note.within !== undefined);

/**
 * What the owner has said of these very matches; `unchecked` when nothing, or
 * only of others. Null for a sharḥ with numbered notes, which is not asked about.
 */
export function approvalOf({ result, approval, matchedFrom }: Pick<MatnSharhLink, 'result' | 'approval' | 'matchedFrom'>): 'right' | 'wrong' | 'unchecked' | null {
  if (!quotesItsMatn(result)) return null;
  if (!approval || approval.verdict === 'open') return 'unchecked';
  const { of } = approval;
  const same = of.matcher === matchedFrom.matcher && of.matn === matchedFrom.matn && of.sharh === matchedFrom.sharh;
  return same ? approval.verdict : 'unchecked';
}

/** The matches as the owner's word leaves them: called wrong, none of them is certain. */
export function asJudged(link: MatnSharhLink): MatnSharhLink {
  if (link.result.kind !== 'matched' || approvalOf(link) !== 'wrong') return link;
  const { notes, paragraphs } = link.result;
  return {
    ...link,
    result: {
      ...link.result,
      notes: notes.map((note) => ({ ...note, certainty: 'unsure' as const })),
      paragraphs: paragraphs.map((paragraph) => (paragraph.status === 'noted' ? { ...paragraph, status: 'unsure' as const } : paragraph)),
    },
  };
}
