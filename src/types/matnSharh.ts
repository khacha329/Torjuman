// A matn linked to its sharḥ: what the matcher found, and what the owner chose.
// Re-exported by index.ts: outside types/, import them from `types`.

/** A word of the matn: its paragraph, and its place in `matnFold(text)`. */
export interface MatnPlace {
  blockId: string;
  word: number;
}

export interface MatchedNote {
  /** The sharḥ's block the note opens with. */
  blockId: string;
  certainty: 'confident' | 'unsure';
  /**
   * What placed it: the printed `matn` it stands to; the `words` it opens
   * with; or nothing but the notes either side of it (`between`).
   */
  by: 'matn' | 'words' | 'between';
  /** The last matn word it explains. Null when only `range` is known. */
  place: MatnPlace | null;
  /** For a `between` note: the words its neighbours leave it, ends included. */
  range: { from: MatnPlace; to: MatnPlace } | null;
  /**
   * The first matn word it explains, `place` being the last. Only a sharḥ that
   * quotes its matn says where a passage starts (docs/plans/sharh-layouts.md).
   */
  from?: MatnPlace;
  /**
   * For a phrase explained inside a passage: the block that passage opens with.
   * Null for the passage itself; absent where the layout has no passages.
   */
  within?: string | null;
}

export interface MatchedParagraph {
  /** The matn's block. */
  blockId: string;
  /**
   * `noted`: a confident note. `unsure`: only unsure ones. `printed`: the
   * sharḥ prints it with no note. `absent`: the sharḥ does not print it.
   */
  status: 'noted' | 'unsure' | 'printed' | 'absent';
}

export type MatnSharhResult =
  | { kind: 'matched'; notes: MatchedNote[]; paragraphs: MatchedParagraph[] }
  /** The match would need more than `MAX_CELLS`. */
  | { kind: 'too-long'; cells: number }
  /** No matn with explanations was found in the sharḥ, or the matn has no words. */
  | { kind: 'unsupported-layout' };

/** What the owner said about a note the matcher was not sure of. */
export type MatnSharhAnswer =
  /** `from` is the first word, for a passage; a numbered note has only its last. */
  | { kind: 'place'; place: MatnPlace; from?: MatnPlace }
  /** "None of these", with the places that were offered: it says nothing of any other. */
  | { kind: 'none'; offered: MatnPlace[] }
  /**
   * An answer taken back: the matcher's word holds again. Stored, and not the
   * choice deleted, or restoring an older backup would bring the answer in again.
   */
  | { kind: 'open' };

/**
 * One choice, at most one for each note. It is made of words, not only of ids:
 * a book imported again can put other words under the same block id, so the
 * choice keeps a SHA-256 of what it was made on, and is held to it whenever the
 * matches are rebuilt (`carryChoices`, retrieval/matnChoices.ts).
 */
export interface MatnSharhChoice {
  /** The sharḥ's block the note opens with, as in `MatchedNote`. */
  noteBlockId: string;
  answer: MatnSharhAnswer;
  /** Of the matn paragraphs the answer names, and for a passage those between its ends. */
  matnHash: string;
  /** Of the whole note, up to the next one. */
  noteHash: string;
  /**
   * False once a rebuild found either text changed: the note is "Not sure"
   * again. The choice is kept, not deleted, so that a rebuild which finds the
   * old words back (the right book imported again) finds the answer too.
   */
  stands: boolean;
  chosenAt: number;
}

/** What a link's matches were made from: see `matchedFrom` in `MatnSharhLink`. */
export interface MatnSharhOrigin {
  matcher: number;
  matn: string;
  sharh: string;
}

/**
 * What the owner said of a whole sharḥ after looking at a sample of its
 * matches (docs/plans/sharh-layouts.md, Q3). It is said of one set of matches
 * and holds only while the link's `matchedFrom` equals `of`: other texts, or
 * another matcher, are to be looked at again. So nothing has to be turned off
 * at a rebuild, and it holds again when the same matches are back, unless a
 * later word has replaced it: a link keeps one.
 */
export interface MatnSharhApproval {
  /**
   * `right`: the notes may be shown as certain. `wrong`: one of the sample was
   * wrong, and every note is "Not sure". `open`: the word was taken back;
   * stored, for the reason an answer's `open` is.
   */
  verdict: 'right' | 'wrong' | 'open';
  of: MatnSharhOrigin;
  decidedAt: number;
}

/**
 * One matn and one of its sharḥs. Keyed by both Shamela IDs and kept in a store
 * of its own (`matnSharhLinks`, version 15), for `BookPlacement`'s reason: a
 * book replaced, or deleted and imported again, must not take the owner's
 * choices with it.
 */
export interface MatnSharhLink {
  matnShamelaId: number;
  sharhShamelaId: number;
  /**
   * The sharḥ this matn opens. At most one row of a matn has it: the storage
   * code turns the others off when it writes one. A replaced sharḥ keeps its
   * row, turned off, and with it its choices.
   */
  active: boolean;
  /**
   * What the matcher returned, untouched by any choice. The whole result, so
   * that a sharḥ which stops matching can say why without losing its choices.
   */
  result: MatnSharhResult;
  choices: MatnSharhChoice[];
  /**
   * What `result` was made from; when one of them differs, it is rebuilt. The
   * two books' are opaque, compared for equality and nothing else. `matcher` 0
   * is no matcher's number: a restore writes it on a row it brought choices to
   * from another text, so that a rebuild judges them.
   */
  matchedFrom: MatnSharhOrigin;
  /** Absent until the owner has said something of the whole sharḥ. */
  approval?: MatnSharhApproval;
  /** When the owner linked the two. */
  linkedAt: number;
  /** When the row last changed. Of two copies of a row, a restore keeps the later. */
  updatedAt: number;
}
