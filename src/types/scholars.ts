// Yunus Blum's scholars, imported from a private file
// (scripts/build-scholars-file.ts, docs/plans/scholars.md).
// Re-exported by index.ts: outside types/, import them from `types`.

export interface ScholarYear {
  ah: number;
  ce: number;
  /** About that year. */
  circa?: true;
  /** Not his birth or death: a year he is known to have lived in. */
  flourished?: true;
}

/** One label, or two: `changed` from the first to the second, or `disputed` between them. */
export interface ScholarLabels {
  labels: string[];
  how?: 'changed' | 'disputed';
}

export interface ScholarWork {
  title: string;
  arabic: string;
  english: string;
  about: string;
  /** The author's own mark, 1 or 2. He explains it nowhere, so nothing shown may depend on a guess. */
  mark?: number;
  /** A key of the file's `sources`, or a link. */
  source: string;
}

export interface ScholarDispute {
  topic: string;
  sides: { label: string; claim: string; citation: string }[];
  note: string;
}

export interface Scholar {
  id: string;
  name: string;
  arabic: string;
  born?: ScholarYear;
  died: ScholarYear;
  /** Empty where the file states none. */
  school: ScholarLabels;
  creed: ScholarLabels;
  /** «companion», «successor», «sufi», «caliph» and such. */
  tags: string[];
  /** The school or group he founded. */
  founded?: string;
  note: string;
  /** Ids in the same file. Students are the men who name him here. `mark` (^, * or ~) is as unexplained as a work's. */
  teachers: { id: string; mark?: string }[];
  works: ScholarWork[];
  /** Said where he left no books. */
  worksNote?: string;
  dispute?: ScholarDispute;
  sources: string[];
}

/** A source of the whole file, named once. */
export interface ScholarSource {
  citation: string;
  url: string;
  covers: string;
}

/** The file's content as stored: one row, since a selection is looked for among all names. */
export interface ScholarsRecord {
  t: 'scholars';
  scholars: Scholar[];
  names: ScholarName[];
  sources: Record<string, ScholarSource>;
}

/**
 * A name as the books write it, and whose it is.
 *
 * `clear`: one man's wherever it stands. `bare`: one man's, but also an everyday
 * word or anybody's first name («مالك»), so it needs a sign beside it. `shared`:
 * several men's.
 */
export interface ScholarName {
  text: string;
  level: 'clear' | 'bare' | 'shared';
  men: string[];
  /** Known men of this name are not in the file. */
  others?: true;
  /** `bare`: the words that settle it when right before it, in place of the usual ones. */
  after?: string[];
  /** `bare`: the only names that settle it by standing in a row with it, besides `then`. */
  beside?: string[];
  /** `bare`: names that, right after it, settle both: the caliphs in a row. */
  then?: string[];
  /** Words that make it unclear anywhere in the paragraph. */
  unless?: string[];
  /** With a place or family name behind it: still `him` («أبو داود السجستاني»), or `another` man. */
  followed?: 'him' | 'another';
}
