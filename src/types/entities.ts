// Verses, ḥadīth and names found in the text, and translated segments.
// Re-exported by index.ts: outside types/, import them from `types`.

/**
 * A quoted verse or hadith, located in the text and resolved to a reference.
 *
 * Entities are derived data, kept in their own store. Detection can be improved
 * and re-run for a whole book without touching blocks, cards, or annotations —
 * `regenerateEntities` is a supported operation, not a migration.
 */
export interface Entity {
  id: string;
  bookId: string;
  /**
   * The same multi-block anchor shape translation cards use. A quotation can
   * straddle a page break, and therefore a block boundary, so an entity is not
   * confined to one block.
   */
  startBlockId: string;
  startOffset: number; // within the start block's display text
  endBlockId: string;
  endOffset: number; // within the end block's display text
  /**
   * 'narrator' is the one pre-marked *name* in the app, and deliberately the
   * only one. A ḥadīth's narrator sits in a structurally identifiable slot —
   * after عن/حدثنا/أخبرنا inside a hadith_matn block — which makes it a
   * high-precision, low-volume case: one per ḥadīth, in a known position.
   * Every other name is looked up on demand from the selection rail, because
   * tinting the hundreds a six-volume commentary mentions would bury the
   * marks, verses and translated ranges already competing for the same
   * visual channels.
   */
  /**
   * 'person' is the second marked name layer, added in Amendment 17 Part 5, and
   * it is the opposite trade to 'narrator': low precision of *identity* in
   * exchange for coverage. A narrator is one man in a known slot; a person is
   * any multi-word name that appears in an imported biographical index, marked
   * without deciding which of the people bearing it is meant. Both open the
   * same lookup, which shows every candidate — so marking is a claim that this
   * is a name, never a claim about whose.
   *
   * It renders in colour rather than as a background tint, because names are
   * frequent enough that another background layer would bury the marks, verses
   * and translated ranges already competing for that channel.
   */
  type: 'quran' | 'hadith' | 'narrator' | 'person';
  reference: string; // "2:255" | "2:255-2:257" | "riyadussalihin:412" | folded name
  matchQuality: 'exact' | 'partial' | 'unresolved';
  detectedAt: number;
  /** Muṣḥaf text for a resolved verse, so the sheet needs no network at all. */
  textUthmani?: string;
  /** Human label, e.g. "al-Baqarah 255". */
  label?: string;
  /** Words matched against the muṣḥaf; drives the diagnostics view. */
  matchedWords?: number;
  /**
   * 'text' for a ḥadīth found mid-text by its words after a cue
   * (quran/inlineHadith.ts; docs/plans/tester-bundle.md, Design 3.3), not a
   * `hadith_matn` block. Its sheet answers from the imported collections only
   * and asks neither sunnah.com nor dorar, and nothing it finds is cached
   * under its reference: the span is a fragment, and stored as a ḥadīth's
   * Arabic it would stand for the whole (R6, Q28). Absent on every other
   * entity. Not indexed: the `entities` store is derived and rebuilt.
   */
  matchedBy?: 'text';
}

/** One block's share of an entity, for rendering. */
export interface EntityRange {
  entity: Entity;
  blockId: string;
  start: number;
  end: number;
}

/**
 * A verse detected in a selection, placed by its offsets in the selection's
 * own text (the card's `sourceText`). Built by `versesInSelection`
 * (quran/entityService.ts) for the translation's enrichment, which gives each
 * verse segment the detected verse under its words rather than the next
 * reference of a list (FOUND_ISSUES 119). Never stored.
 */
export interface PlacedVerse {
  /** "2:255" or "2:255-2:257", as the entity has it. */
  reference: string;
  /** Offsets into the selection's text, end exclusive, clipped to it. */
  start: number;
  end: number;
  /** The words also occur elsewhere in the muṣḥaf (the entity's `partial`). */
  ambiguous: boolean;
}

/** The model's wording of one verse or ḥadīth inside a prose segment's English (FOUND_ISSUES 133). */
export interface ModelWording {
  kind: 'quran' | 'hadith';
  /** What it renders, as the label names it: «9:40», «Riyāḍ aṣ-Ṣāliḥīn 60», «a quoted ḥadīth or report». */
  name: string;
  /** Where on the card its verified translation is: after this segment, before it, or nowhere. */
  where: 'below' | 'above' | 'none';
  /**
   * The rendering's offsets in the segment's `english`, end exclusive. Absent
   * where it could not be found reliably: the whole English is then marked as
   * the model's and as possibly holding it.
   */
  span?: { start: number; end: number };
}

/**
 * One ḥadīth a part may be from, offered on the card when the search could
 * not identify it with confidence (FOUND_ISSUES 125). Every field is the
 * imported dataset's; none is a model's.
 */
export interface HadithChoice {
  /** As a part note names a ḥadīth: «Riyāḍ aṣ-Ṣāliḥīn 580», «a ḥadīth of Jāmiʿ at-Tirmidhī». */
  name: string;
  /**
   * The entry's position in the imported file, for a collection whose numbers
   * are not citable: shown as that ("position N in the file"), never as a
   * citation. Absent where `name` already carries the citable number.
   */
  position?: number;
  /** A few words of the entry's own Arabic, as the dataset prints them, to tell the candidates apart. */
  words: string;
  /** The whole ḥadīth's published English (`composeEnglish`). */
  english: string;
  source: 'hadith-json' | 'sunnah.com';
  /**
   * `source` 'hadith-json' from a file converted from sunnah.com's dump: the
   * attribution says «sunnah.com (data dump)» (plan step 4). Absent for
   * hadith-json's own files and on every choice made before it.
   */
  fromDump?: true;
  /**
   * The entry's position in that import, for a candidate named by sunnah.com's
   * number («Ṣaḥīḥ Muslim 8a», plan step 4): never shown; it is how the
   * excerpt finds the entry (`choiceEntry`), since «8a» is one of several
   * positions under 8. `position` stays for what it was: the shown position of
   * an entry whose number is not citable.
   */
  at?: number;
  /**
   * The entry's sunnah.com id (`HadithJsonEntry.urn`), for a candidate from
   * sunnah.com's dump (plan step 5): what a confirmation of it records, since
   * two rows of a repeated number share a name.
   */
  urn?: number;
  /**
   * The sentences of `english` that hold the quoted words, fetched when the
   * reader picks this candidate (FOUND_ISSUES 138). Still the dataset's
   * words: a model chose which of them, never wrote any.
   */
  excerpt?: HadithExcerpt;
}

/**
 * The sentences of a ḥadīth's published English that render the words a part
 * quotes, shown inline under the part as «Excerpt from Riyāḍ aṣ-Ṣāliḥīn 60»
 * (FOUND_ISSUES 138, the owner's order of 2026-11-30: "the model picks the
 * sentence span of the verified English that matches the quoted Arabic;
 * accept it only as a verbatim substring … The model selects, never writes").
 *
 * The app cuts the English into numbered sentences (retrieval/excerptUnits.ts)
 * and a model answers with two of those numbers; `english` is the app's own
 * slice of the published English between them, kept only after the checks
 * there (a verbatim slice, not the whole, not too long for the quotation, and
 * where the quoted words lie in the ḥadīth's Arabic). Set by the app, never
 * by a model: a model's segment is built field by field (`coerceSegment`) and
 * knows no such field.
 */
export interface HadithExcerpt {
  /** The published English's own words, `units[first].start` to `units[last].end`. */
  english: string;
  /** The first and last sentence chosen, 0-based, among `units`. */
  first: number;
  last: number;
  /** How many sentences the English was cut into when they were chosen. */
  units: number;
  /** `${collection}:${number}|${the quotation's folded words}`: what was asked, so a retranslation reuses it. */
  key: string;
  /** The model that chose the sentences, for the card's attribution. */
  model: string;
}

/**
 * The owner's confirmation of which ḥadīth a quoted passage is, made with a tap
 * on one of a card's `hadithChoices` (the owner's order of 2026-11-30, item 4).
 * Kept per passage rather than on the card, so it survives a retranslation and
 * applies to every card over the same quoted words in the same book. Its own
 * store, `hadithConfirmations` (version 13); the owner's work, so it is in the
 * work backup and goes with its book when the book is deleted.
 */
export interface HadithConfirmation {
  /** `${bookId}|${blockId}|${quote}` */
  key: string;
  bookId: string;
  blockId: string;
  /** The quotation's folded words, joined by single spaces. */
  quote: string;
  /** The confirmed candidate as `HadithChoice` names it. */
  name: string;
  /** `HadithChoice.position`, where the collection's numbers are not citable. */
  position?: number;
  /**
   * `HadithChoice.urn`: the confirmed entry's sunnah.com id, for a candidate
   * from sunnah.com's dump (plan step 5). Matched before the name
   * (`confirmedChoice`), and how the row is carried across a re-import.
   */
  urn?: number;
  confirmedAt: number;
}

export type SegmentType = 'quran' | 'hadith' | 'poetry' | 'prose';

export interface TranslatedSegment {
  type: SegmentType;
  arabic: string;
  english: string;
  /**
   * Where the English came from. `offline` marks output from the on-device
   * translation model and must stay visually distinct from cloud output — a
   * card produced offline should never be mistaken for a Sonnet card when
   * preparing a lesson from it.
   *
   * `takhrij-table` marks a rendering taken from the fixed lookup table in
   * lib/takhrij.ts. It is deliberately its own source rather than being folded
   * into `model`: those thirty formulae are rendered identically on every path,
   * at no cost, and the card should say so.
   */
  source?:
    | 'quran.com'
    | 'sunnah.com'
    // The user's imported hadith-json English; shown as "sunnah.com (via
    // hadith-json)", or "sunnah.com (data dump)" with `fromDump`.
    | 'hadith-json'
    | 'model'
    | 'offline'
    | 'takhrij-table'
    | 'dorar.net';
  /** `source` 'hadith-json' from a file converted from sunnah.com's dump (plan step 4); see `HadithChoice.fromDump`. */
  fromDump?: true;
  reference?: string; // "2:255" or "Riyad as-Salihin 1"
  note?: string; // e.g. "Poem summarized rather than translated"
  /**
   * Set on a `hadith` segment that holds only part of a verified ḥadīth: the
   * ḥadīth it is part of, as its note names it («Riyāḍ aṣ-Ṣāliḥīn 60», «a
   * ḥadīth of Ṣaḥīḥ al-Bukhārī»). Such a segment has no English on purpose
   * (the verified English is of the whole ḥadīth, and a model's is never
   * shown: FOUND_ISSUES 115), so the card shows its note in place of
   * "Translation unavailable", which would read as a lookup that failed.
   *
   * Also set, since FOUND_ISSUES 132, on a `quran` segment that holds only
   * part of a verse: the verse's reference («9:40»), for the same reason.
   * Which of the two it is, is the segment's `type`.
   */
  partOf?: string;
  /**
   * Beside `partOf` on a `quran` segment, and only there: the verse the
   * part is of, its fetched text and published English (quran.com's, or the
   * bundled muṣḥaf's on device), kept for the card's "Show the full verse"
   * toggle (FOUND_ISSUES 132, as 128 keeps `wholeHadith`). Not this segment's
   * English: `english` stays empty. Never a model's.
   */
  wholeVerse?: { arabic: string; english: string; translationName: string };
  /**
   * On a segment of the model's prose (or the on-device model's) whose
   * English renders scripture the commentary quotes: a verse woven into it
   * (121) or a ḥadīth's words between the book's quotation marks. The card
   * marks those words as the model's (FOUND_ISSUES 133), so they are never
   * read as the verse's or the ḥadīth's translation. Set by the app
   * (retrieval/modelWording.ts), never by a model.
   */
  modelWording?: ModelWording[];
  /**
   * Beside `partOf`, and only there: the published, verified English of the
   * WHOLE ḥadīth the part was found in, kept for the card's "Show the full
   * ḥadīth" toggle (FOUND_ISSUES 128, the owner's request of 2026-11-28).
   * It is not this segment's English: `english` stays empty, and the card's
   * filter and "Copy English" read `english` alone. `source` says whose
   * English it is, for the attribution beside it: the imported hadith-json
   * collection (`composeEnglish`), or on device a cached sunnah.com record.
   * Never a model's. Absent when that ḥadīth has no English, and on every
   * card made before this (no toggle until it is retranslated).
   */
  wholeHadith?: { english: string; source: 'hadith-json' | 'sunnah.com'; fromDump?: true };
  /**
   * Beside `wholeHadith`, and only there: the sentences of that English that
   * render the quoted words, shown inline under the part as «Excerpt from …»
   * while the whole stays behind the toggle (FOUND_ISSUES 138). Absent where
   * none was chosen or the choice failed a check; a part then shows as before.
   */
  hadithExcerpt?: HadithExcerpt;
  /**
   * In place of `wholeHadith`, beside `partOf`, where the search could not
   * stand behind its choice (FOUND_ISSUES 125): the chosen first, then the
   * other ḥadīth the quoted words may be. The card offers them to pick from
   * rather than opening one that may be wrong. Set by the app, never by a
   * model, and set outright wherever an enrichment makes a part (a model's
   * segment never carries the field: `coerceSegment`), so a retranslation starts
   * with nothing picked.
   */
  hadithChoices?: HadithChoice[];
  /**
   * The index in `hadithChoices` the reader picked, kept on this card only:
   * it is the reader's choice, shown as that, and changes nothing the app
   * stores or looks up anywhere else (no other card, no cache). A shared
   * chapter shows it as the owner's choice.
   */
  hadithPicked?: number;
  uncertainTerms?: string[];
}
