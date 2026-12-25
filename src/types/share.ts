// Shared chapters.
// Re-exported by index.ts: outside types/, import them from `types`.

import type { QuickTranslation } from './cards';
import type { ReadingPosition } from './persistence';
import type { GlossaryEntry, TranslationProfile } from './translation';

/**
 * A chapter this device has published as a shared link.
 *
 * ---------------------------------------------------------------------------
 * Why the key is stored here
 *
 * A share bundle is encrypted and its key lives in the link's fragment and
 * nowhere else — not in the file, not in the repository, not on any server.
 * That is what makes committing book text to a public repository defensible,
 * and it has one consequence: lose the link and the chapter is unrecoverable.
 *
 * So the key is kept beside the record of what was published. Settings can then
 * hand back a working link for anything this device has ever shared, which is
 * the difference between a list of shares and a list of filenames.
 *
 * This is content, not a credential — it unlocks a chapter the author chose to
 * publish, and anyone holding the link already has it. It is emphatically not a
 * provider API key, which never enters any record, and leaves the device only
 * in a whole-tablet transfer the user has explicitly asked to carry it.
 * ---------------------------------------------------------------------------
 */
export interface ShareRecord {
  id: string;
  /** base64url, as it appears in the link. */
  key: string;
  /** "Riyāḍ aṣ-Ṣāliḥīn — Bāb al-Ikhlāṣ" */
  title: string;
  bookId: string;
  bookTitle: string;
  /** Which chapters went in, for the row's second line. */
  rangeLabel: string;
  createdAt: number;
  /** Exact size of the published file, as generated. */
  bytes: number;
  blocks: number;
  cards: number;
  marks: number;
  // The three fields below are optional because a record written before
  // updates existed lacks them, and it stays a valid record: everything that
  // reads one treats them as possibly missing. They are values inside rows
  // of the existing `shareRecords` store, not a store, index or key path, so
  // there is no DB_VERSION bump (CLAUDE.md trap 6, last paragraph, and the
  // owner's ruling it cites). The work backup and the whole-tablet transfer
  // copy rows whole, so the fields travel with no code of their own.
  /**
   * The exact span published, for an update to rebuild
   * (docs/plans/share-updates.md, D2 and Q3). Absent on a record from before
   * updates existed.
   */
  range?: ShareRecordRange;
  /** When the share was last updated; absent until its first update. */
  updatedAt?: number;
  /** 1 when published, one more on each update; absent on an older record, which reads as 1. */
  revision?: number;
  /**
   * Where visitors are served the file from (docs/plans/share-updates.md,
   * P3-D4). 'proxy' once it has been put on the proxy Worker's /shares/, and
   * kept 'proxy' until it is deleted there, even after an update downloaded
   * for git: visitors try the proxy first, so its copy is the one they see,
   * and Withdraw must delete it there. Absent means 'repo', the file in
   * public/shares/, as every record before part 3 is. Optional for the same
   * reasons as the fields above: no store, index or key path changes, and a
   * record without it is a valid repository-hosted one.
   */
  host?: 'repo' | 'proxy';
  /**
   * Set when the link holds a matn and its sharḥ, both whole
   * (docs/plans/share-matn-sharh.md): `bookId` and `title` are then the matn's,
   * `bookTitle` the sharḥ's, and there is no `range`. Shamela's ids, as in the
   * link between the two, so it still names them after a book is imported again.
   */
  pair?: { matnShamelaId: number; sharhShamelaId: number };
  /** A Gemini key for its readers is sealed in the file. Never the key itself (CLAUDE.md, Never). */
  readerKey?: true;
}

/**
 * The span a share was published from.
 *
 * Kept by immutable block id (Block.id), never by TOC node or āyah: a contents
 * re-read can renumber TOC ids (FOUND_ISSUES 230) and re-detection can move an
 * āyah boundary by a paragraph, and the span the owner saw in the preview and
 * published is the one thing an update must not move without being asked.
 * `by` says how it was chosen, for the label and for picking it again.
 */
export interface ShareRecordRange {
  firstBlockId: string;
  lastBlockId: string;
  by:
    | { kind: 'toc'; startTocId: string; endTocId: string | null }
    | {
        kind: 'ayah';
        unit: 'surah' | 'hizb' | 'rub';
        first: number;
        last: number;
        /** "s:a" of the first and last lemma. */
        from: string;
        to: string;
      }
    // A by-āyāt pick narrowed or widened by paragraph in the share sheet
    // (docs/plans/share-updates.md, D10 "Narrowing", the owner's answer of
    // 2026-12-12). Only the label of the unit it was carried from is kept:
    // the paragraphs are the two block ids above, as for every kind, and the
    // unit no longer describes them. Another variant inside the same optional
    // field of `shareRecords` rows, so not a schema change (CLAUDE.md trap 6,
    // last paragraph); a reader that does not know it sees a `by` it does not
    // switch on, and Update reads only the two ids and the count.
    | { kind: 'blocks'; fromLabel: string };
}

/**
 * What a visitor's taps translate with, sealed inside the shared file and
 * nowhere else (CLAUDE.md, Never). In the visitor's app it stays in memory:
 * never in their localStorage or IndexedDB, a log or an error message.
 */
export interface ShareReader {
  /** The one saved as "Gemini key for shared chapters", not the owner's own. */
  geminiKey: string;
  /** The owner's, when sealed. */
  profile: TranslationProfile;
  glossary: GlossaryEntry[];
}

/**
 * What a visitor's own device remembers of a shared matn and sharḥ
 * (docs/plans/share-matn-sharh.md): where they were in each book, and the
 * paragraphs they had translated, tashkeel included. A place is keyed by its
 * book, a translation by its own id.
 *
 * In a store of its own (`shareVisits`, version 16), under the share's id. In
 * the reader's own stores a visit would appear among their books' work, and
 * the owner opening their own link would mix it with theirs. It stays on the
 * device: in no backup, and neither sent nor erased by a whole-tablet
 * transfer. Never here: the key the translations were made with (`ShareReader`).
 */
export type ShareVisitRow = { shareId: string; id: string } & (
  | { kind: 'place'; place: ReadingPosition }
  | { kind: 'translation'; translation: QuickTranslation }
);

/** What names one row. */
export type ShareVisitKey = Pick<ShareVisitRow, 'shareId' | 'kind' | 'id'>;
