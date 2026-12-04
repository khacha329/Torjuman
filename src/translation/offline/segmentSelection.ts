import type { Block, Entity, HadithChoice, TranslatedSegment } from '../../types';
import type { QuranEnglish, QuranIndex } from '../../quran/quranIndex';
import { renderTakhrij } from '../../lib/takhrij';
import { letterFold } from '../../lib/arabic';
import { HADITH_UNCERTAIN_NAME, hadithPartNote, hadithUncertainPartNote, versePartNote } from '../../retrieval/enrich';
import { isVersePart, verseFit } from '../../retrieval/verseFit';
import { markModelWording } from '../../retrieval/modelWording';

// Splitting a selection into pieces BEFORE any model sees it.
//
// ===========================================================================
// THE INVARIANT THIS FILE EXISTS TO ENFORCE
//
// A ḥadīth with no offline source must never reach the translation model.
// Not as a fallback, not as a last resort, not by any path.
//
// Everything else here degrades gracefully — a rough rendering of Ibn
// ʿUthaymīn's commentary is just rough, and the user can see that it is. But a
// machine-translated ḥadīth sitting beside verified content in the same card is
// exactly the failure the entity pipeline was built to prevent. Arabic plus an
// honest note is the correct output there.
//
// So this is structural, not a rule someone has to remember. The function
// returns two things: segments that are already finished, and a list of plain
// prose spans. Scripture never appears in the second list, so the offline
// provider — which only ever receives that list — has no way to reach it. The
// guard is the shape of the data, not a conditional.
// ===========================================================================

export interface ProseSpan {
  /** Index into the returned segments array, so the result slots back in. */
  slot: number;
  text: string;
}

export interface SegmentedSelection {
  /**
   * One entry per piece of the selection, in order. Scripture entries are
   * already complete; prose entries are placeholders awaiting translation.
   */
  segments: TranslatedSegment[];
  /** The ONLY text a model is permitted to see. */
  prose: ProseSpan[];
}

export const HADITH_NO_OFFLINE_SOURCE =
  'No verified English translation is available offline for this ḥadīth. It is shown in Arabic only — a machine translation is deliberately not produced for hadith text.';

/** The bundled English's name, as the offline note and a part's whole verse give it. */
const BUNDLED_TRANSLATION = 'Dr. Mustafa Khattab, The Clear Qurʾān (bundled)';

export const QURAN_OFFLINE_NOTE = `English: ${BUNDLED_TRANSLATION}.`;

/** A verified translation held locally for a ḥadīth entity's reference. */
export interface VerifiedHadith {
  /** The whole ḥadīth's verified Arabic (sunnah.com's); '' where only the English is held. */
  arabic: string;
  /** The whole ḥadīth's verified English. */
  english: string;
  source?: 'sunnah.com' | 'hadith-json';
  /** `source` 'hadith-json' from sunnah.com's dump (plan step 4): attributed to the dump. */
  fromDump?: true;
  /** The ḥadīth as the part note names it (`hadithNameForPart` in retrieval/enrich.ts). */
  name: string;
  /**
   * The entity's own words are only part of that ḥadīth: a short quotation in
   * a sharḥ, or a text match under QUOTED_IN_PART_BELOW of the matn. No
   * selection of such an entity holds the whole ḥadīth.
   */
  entityIsPart?: boolean;
  /**
   * The search found this ḥadīth by its text and could not stand behind the
   * choice (FOUND_ISSUES 125): the candidates, the chosen first. A part then
   * offers them in place of the whole ḥadīth's English.
   */
  choices?: HadithChoice[];
}

/**
 * One block's share of a verse or ḥadīth. `entity` is the verse or ḥadīth it
 * is a share of; a ḥadīth piece has none when it is the part of a
 * `hadith_matn` block that no ḥadīth entity covers (FOUND_ISSUES 71).
 */
type Piece = { start: number; end: number } & (
  | { type: 'quran'; entity: Entity }
  | { type: 'hadith'; entity?: Entity }
);

/**
 * Cut the selected text at the boundaries of the verses and ḥadīth it
 * contains, resolved or not (FOUND_ISSUES 68). Marked names (`narrator`,
 * `person`) cut nothing (FOUND_ISSUES 61). A `hadith_matn` block is ḥadīth
 * by its type, whether or not an entity marks it (FOUND_ISSUES 71).
 *
 * Offsets are block-relative, so the selection is walked block by block and the
 * entity ranges intersecting it are projected onto the selected substring.
 */
export function segmentSelection(options: {
  blocks: Block[];
  entities: Entity[];
  startBlockId: string;
  startOffset: number;
  endBlockId: string;
  endOffset: number;
  quran: QuranIndex;
  english: QuranEnglish;
  /**
   * Verified hadith translations already cached locally, by the entity's
   * reference, and by the entity itself for a caller that keys them by entity
   * (the on-device path does: two ḥadīth found mid-text can share one
   * reference and still be two spans, docs/plans/tester-bundle.md Design 3.4).
   */
  hadithLookup: (reference: string, entity?: Entity) => VerifiedHadith | null;
}): SegmentedSelection {
  const { blocks, entities, quran, english } = options;

  const orderOf = new Map(blocks.map((block) => [block.id, block.order]));
  const textOf = new Map(blocks.map((block) => [block.id, block.text]));
  const startOrder = orderOf.get(options.startBlockId) ?? 0;
  const endOrder = orderOf.get(options.endBlockId) ?? 0;

  const segments: TranslatedSegment[] = [];
  const prose: ProseSpan[] = [];
  /**
   * The segment each verse was emitted as, by entity id, and the block its
   * text last came from: a verse across a block edge has a share in each
   * block, and only the first is a segment (FOUND_ISSUES 69). `done`: the
   * first share already emitted every selected word of the verse, as its
   * parts (FOUND_ISSUES 132), so a later share adds nothing.
   */
  const verseSegments = new Map<string, { slot: number; block: Block; done: boolean }>();
  /** The block the last prose text came from, for the join to the next (FOUND_ISSUES 70). */
  let proseBlock: Block | null = null;

  for (const block of blocks) {
    if (block.order < startOrder || block.order > endOrder) continue;

    const from = block.id === options.startBlockId ? options.startOffset : 0;
    const to = block.id === options.endBlockId ? options.endOffset : block.text.length;
    if (to <= from) continue;

    // Entities overlapping this block's share of the selection.
    const covering: Piece[] = [];
    for (const entity of entities) {
      // An unresolved entity is cut out like any other. The detector marks a
      // ḥadīth `unresolved` when its matn carries no number: it is still a
      // ḥadīth, only one with nothing to look up, so it is emitted with the
      // no-offline-source note. Until FOUND_ISSUES 68 every unresolved entity
      // was skipped here, which left an unnumbered matn in the prose, where
      // the on-device model translated it. (No detector marks a verse
      // `unresolved` — an unmatched verse is left unmarked — but one would be
      // emitted with QURAN_UNRESOLVED_NOTE, not handed to the model.)
      //
      // Only verses and ḥadīth are cut out of the prose. A marked name
      // ('narrator', 'person') is a reading aid, not a passage, and stays in
      // the prose around it. Until FOUND_ISSUES 61 it was emitted as a ḥadīth:
      // on device a name in the selection was cut from the prose, shown
      // untranslated with the no-offline-source note, and, inside a ḥadīth,
      // shown twice.
      if (entity.type !== 'quran' && entity.type !== 'hadith') continue;

      const entityStart = entity.startBlockId === block.id ? entity.startOffset : 0;
      const entityEnd = entity.endBlockId === block.id ? entity.endOffset : block.text.length;
      const touchesBlock =
        entity.startBlockId === block.id ||
        entity.endBlockId === block.id ||
        ((orderOf.get(entity.startBlockId) ?? 0) < block.order &&
          (orderOf.get(entity.endBlockId) ?? 0) > block.order);
      if (!touchesBlock) continue;

      const overlapStart = Math.max(entityStart, from);
      const overlapEnd = Math.min(entityEnd, to);
      if (overlapEnd > overlapStart) {
        const share = { start: overlapStart, end: overlapEnd, entity };
        covering.push(entity.type === 'quran' ? { ...share, type: 'quran' } : { ...share, type: 'hadith' });
      }
    }

    // A matn block is ḥadīth by its type, not because an entity says so.
    // Until FOUND_ISSUES 71 the cut relied on entities alone, and the
    // reader's entities start as [] and load afterwards — or never, when the load
    // fails or a shared chapter carries none — so a translation run in that
    // window put every matn block into the prose, where the model translated
    // it. Every part of the block's share that no ḥadīth entity covers becomes
    // a ḥadīth piece of its own: with no entities, the whole share; with the
    // detector's entity, which spans the whole block, nothing is added. Such a
    // piece has no reference, so nothing is looked up for it and it carries
    // the no-offline-source note — the honest output for a ḥadīth the cut
    // cannot name.
    //
    // This is what keeps the invariant structural here: the ḥadīth pieces of a
    // matn block now cover its share end to end, and the walk below emits
    // prose only where no piece covers the text, so a matn block yields no
    // prose at all, whatever the entities are.
    //
    // A ḥadīth entity whose piece is in the block's share takes in the rest
    // of that share (`spanMatn`): the block is one ḥadīth, as the detector's
    // entity says.
    // A stored entity that stops short of its block (from before a re-parse
    // moved the text) left the rest as a piece of its own, so a whole-block
    // selection showed the whole verified ḥadīth and then that tail again
    // (FOUND_ISSUES 94), and a verse starting with the short entity and
    // running past it sorted first and hid the ḥadīth (FOUND_ISSUES 95).
    if (block.type === 'hadith_matn') {
      spanMatn(covering, from, to);
      covering.push(...uncoveredMatn(covering, from, to));
    }

    // At one start, the longer piece first, so a verse quoted inside a ḥadīth
    // that begins at the same offset is inside the ḥadīth, not before it. On
    // an exact tie, the ḥadīth first: otherwise the order the entities came in
    // decides, and the detector stores a block's verses before its ḥadīth, so
    // the verse would be emitted and the ḥadīth skipped as lying inside it —
    // its segment, note and any verified English missing from the card
    // (FOUND_ISSUES 72; the skip is 61's).
    const rank = (piece: Piece) => (piece.type === 'hadith' ? 0 : 1);
    covering.sort((a, b) => a.start - b.start || b.end - a.end || rank(a) - rank(b));

    // Walk the block's share, emitting prose between pieces. A piece that
    // lies wholly inside one already emitted (a verse quoted in a ḥadīth) is
    // skipped, and one that runs past it emits only the part not yet shown.
    // (Until FOUND_ISSUES 61 each piece was sliced from its own start after
    // `cursor` had moved past it, so overlapping text appeared twice.) Neither
    // changes what reaches the model: prose is only ever the gap before a
    // piece and the tail after the last, and only `pushProse` adds to `prose`.
    // A skipped verse is still read inside the ḥadīth's Arabic, without its
    // own bundled English; see FOUND_ISSUES 61.
    let cursor = from;
    for (const piece of covering) {
      if (piece.end <= cursor) continue;
      const start = Math.max(piece.start, cursor);
      if (start > cursor) {
        pushProse(block.text.slice(cursor, start), block);
      }
      pushEntity(piece, block.text.slice(start, piece.end), block);
      cursor = piece.end;
    }
    if (cursor < to) pushProse(block.text.slice(cursor, to), block);
  }

  return { segments, prose };

  function pushProse(text: string, block: Block): void {
    if (text.trim() === '') return;

    // A takhrīj formula is finished here, from the fixed table, and never
    // enters `prose` — so the on-device model does not see it and cannot
    // produce a fourth wording for «متفق عليه». The same table runs on the
    // cloud path in retrieval/enrich.ts, which is what makes the two agree.
    //
    // This recognises a formula that occupies a whole span, which is the shape
    // the pipeline produces: the parser marks takhrīj as its own block type,
    // and entity boundaries cut the text at the end of a matn. A formula
    // trailing a longer sentence is left to the translator, as before.
    const takhrij = renderTakhrij(text);
    if (takhrij) {
      segments.push({
        type: 'prose',
        arabic: text,
        english: takhrij.english,
        source: 'takhrij-table',
      });
      return;
    }

    // Merge with a preceding prose segment so a sentence broken only by
    // whitespace is not translated as two fragments. Two prose texts of one
    // block always have a piece's segment between them (a later share of a
    // verse, which adds none, starts its block), so this only ever joins one
    // block's last prose to the next block's first, and what stands between
    // them is `blockJoin`'s. Until FOUND_ISSUES 70 it was
    // nothing: the last word of one block and the first of the next reached
    // the model as one word. A newline between two paragraphs of a page keeps
    // them two sentences, since `splitSentences` cuts at it; a space across a
    // page break keeps a sentence that Shamela broke there whole, and one that
    // ended there is still cut at its terminator. (Joining every edge with a
    // newline would have split each sentence that runs over a page.)
    const previous = segments[segments.length - 1];
    if (previous && previous.type === 'prose' && previous.english === '' && proseBlock) {
      previous.arabic += blockJoin(proseBlock, block) + text;
      const slot = prose[prose.length - 1];
      slot.text = previous.arabic;
      proseBlock = block;
      return;
    }

    const slot = segments.length;
    segments.push({ type: 'prose', arabic: text, english: '', source: 'model' });
    prose.push({ slot, text });
    proseBlock = block;
  }

  function pushEntity(piece: Piece, sourceText: string, block: Block): void {
    if (piece.type === 'quran') {
      const { entity } = piece;

      // A later block's share of a verse already in the card. Until
      // FOUND_ISSUES 69 each share was a segment of its own, and each carried
      // the whole muṣḥaf text and English, so a verse across a page break
      // showed twice. The first share's segment already shows the whole
      // verse; only where the verse has no muṣḥaf text, so the segment shows
      // the book's words, does this share carry on its Arabic. The walk emits
      // a verse's share in a block before anything else there (it starts at
      // the block's offset 0) and leaves it last in the block before (it runs
      // to the end), so that segment is the last one. The detector always
      // sets `textUthmani` and joins at most two blocks, so the carrying-on
      // path does not arise today; where it would and something stands
      // between (a verse over three blocks, the middle one inside a ḥadīth),
      // the share is emitted as a segment of its own, as before 69, rather
      // than have its words shown nowhere (review of 8e22e5b); that segment
      // repeats the verse's English and note.
      const earlier = verseSegments.get(entity.id);
      if (earlier) {
        if (earlier.done || entity.textUthmani !== undefined) return;
        if (earlier.slot === segments.length - 1) {
          segments[earlier.slot].arabic += blockJoin(earlier.block, block) + sourceText;
          earlier.block = block;
          return;
        }
      }

      // Retrieved from the bundled muṣḥaf, never generated.
      const range = quran.flatRangeOf(entity.reference);
      const englishText = range ? english.range(range[0], range[1]) : '';

      // Part of a verse: the book's words, no English, and the whole verse
      // behind "Show the full verse", as on the card path (FOUND_ISSUES 132,
      // retrieval/enrich.ts). Measured on all the entity's selected words,
      // across a page break too, against each verse of its reference: the
      // detected run may quote part of a verse, and the selection may hold
      // part of the run. Where no verse is a part, the segment is as before.
      if (range && earlier === undefined) {
        const parts = versePartsOf(entity, range);
        if (parts) {
          verseSegments.set(entity.id, { slot: segments.length, block, done: true });
          segments.push(...parts);
          return;
        }
      }

      verseSegments.set(entity.id, { slot: segments.length, block, done: false });
      segments.push({
        type: 'quran',
        arabic: entity.textUthmani ?? sourceText,
        english: englishText,
        source: englishText ? 'quran.com' : undefined,
        reference: entity.reference,
        note: englishText ? QURAN_OFFLINE_NOTE : QURAN_UNRESOLVED_NOTE,
      });
      return;
    }

    // ---- the invariant ----------------------------------------------------
    // A hadith is emitted here and NOWHERE else, and it is never added to
    // `prose`. Whether a verified translation exists only decides what English
    // it carries; it never decides whether a model gets to see it. A piece
    // with no entity (the uncovered part of a matn block, FOUND_ISSUES 71)
    // has no reference, so it is never looked up.
    // A piece with no Arabic letter in it — the closing «.» or «»» after an
    // entity that stops before it, or a space — is not a ḥadīth of its own:
    // it was shown as a segment of one mark with the no-offline-source note,
    // or with the part note under a cached ḥadīth (FOUND_ISSUES 91). Nothing
    // of it would reach the model either way; it is left out, as `pushProse`
    // leaves out a span of whitespace.
    if (letterFold(sourceText) === '') return;

    const reference = piece.entity?.reference ?? '';
    const verified = reference ? options.hadithLookup(reference, piece.entity) : null;

    // A verified translation is of the whole ḥadīth, and its Arabic (when it
    // has one: sunnah.com's) is the whole ḥadīth too. Both are shown only
    // when the segment holds the whole of it: the selection covers the
    // entity's words (`selectsWhole`), and the entity is not itself a part of
    // the ḥadīth (`entityIsPart`: a three-word quotation in a sharḥ is found
    // by the same searches as the card path's, and selecting all three words
    // does not make them the ḥadīth).
    //
    // A part keeps the book's selected words and shows NO English: there is
    // no verified English for a fragment, the whole ḥadīth's English is not
    // what those words say, and a model's is never produced. Its note names
    // the ḥadīth it is part of, as the card path's does (retrieval/enrich.ts;
    // FOUND_ISSUES 115, the owner's instruction of 2026-11-28, which replaces
    // his answer of 2026-11-26 for 73). Between 73 and 115 a part carried the
    // whole ḥadīth's English under «Quoted in part; this is the whole
    // ḥadīth.»; until 73 the whole verified Arabic as well, with nothing
    // saying so.
    //
    // The whole ḥadīth's verified English is already in hand here (`verified`
    // is what would have been shown under the whole of it), so the part keeps
    // it in `wholeHadith` for the card's "Show the full ḥadīth" toggle, with
    // whose English it is, exactly as the card path does (FOUND_ISSUES 128).
    // It is still not the segment's English and is never added to `prose`.
    const whole = piece.entity !== undefined && selectsWhole(piece.entity) && !verified?.entityIsPart;

    // A part whose ḥadīth the text search could not stand behind offers the
    // candidates to pick from instead (FOUND_ISSUES 125), as the card path does.
    if (verified && !whole && verified.choices && verified.choices.length > 0) {
      segments.push({
        type: 'hadith',
        arabic: sourceText,
        english: '',
        reference: reference || undefined,
        partOf: HADITH_UNCERTAIN_NAME,
        hadithChoices: verified.choices,
        note: hadithUncertainPartNote(verified.choices.map((choice) => choice.name)),
      });
      return;
    }

    if (verified && !whole) {
      segments.push({
        type: 'hadith',
        arabic: sourceText,
        english: '',
        reference: reference || undefined,
        partOf: verified.name,
        ...(verified.english.trim() === ''
          ? {}
          : { wholeHadith: { english: verified.english, source: verified.source ?? 'sunnah.com', ...(verified.fromDump ? { fromDump: true as const } : {}) } }),
        note: hadithPartNote(verified.name),
      });
      return;
    }

    segments.push({
      type: 'hadith',
      arabic: verified?.arabic || sourceText,
      english: verified?.english ?? '',
      source: verified ? (verified.source ?? 'sunnah.com') : undefined,
      ...(verified?.fromDump ? { fromDump: true as const } : {}),
      reference: reference || undefined,
      note: verified ? undefined : HADITH_NO_OFFLINE_SOURCE,
    });
  }

  /**
   * The segments for a verse entity of which a verse is quoted only in part
   * (FOUND_ISSUES 132), or null where none is (the segment is then as it
   * always was). Words too few to fit the verses are a part unless the
   * selection holds the whole detected run. One segment per verse the words quote, in
   * order, as the card path's 120 makes them: a verse quoted whole shows its
   * muṣḥaf text and bundled English, as before; a part, the book's selected
   * words, no English, and the verse kept in `wholeVerse`. The words are the
   * entity's within the selection, across a page break too (`blockJoin`),
   * shared out at the first quoted word of each verse.
   */
  function versePartsOf(entity: Entity, range: [number, number]): TranslatedSegment[] | null {
    const first = orderOf.get(entity.startBlockId);
    const last = orderOf.get(entity.endBlockId);
    if (first === undefined || last === undefined) return null;
    let text = '';
    let previous: Block | null = null;
    for (const block of blocks) {
      if (block.order < Math.max(first, startOrder) || block.order > Math.min(last, endOrder)) continue;
      const from = Math.max(
        block.id === entity.startBlockId ? entity.startOffset : 0,
        block.id === options.startBlockId ? options.startOffset : 0,
      );
      const to = Math.min(
        block.id === entity.endBlockId ? entity.endOffset : block.text.length,
        block.id === options.endBlockId ? options.endOffset : block.text.length,
      );
      if (to <= from) continue;
      text += (previous ? blockJoin(previous, block) : '') + block.text.slice(from, to);
      previous = block;
    }
    const flats: number[] = [];
    for (let flat = range[0]; flat <= range[1]; flat++) flats.push(flat);
    const verses = flats.map((flat) => {
      const { surah, ayah } = quran.refAt(flat);
      return { key: `${surah}:${ayah}`, flat, arabic: quran.textOf(surah, ayah) ?? '' };
    });
    const fit = verseFit(text, verses.map((verse) => verse.arabic));
    const shown = fit.fits ? verses.map((verse, index) => ({ ...verse, index })).filter(({ index }) => fit.quotes[index]) : [];
    if (shown.length === 0) {
      // Too few words to fit (a touch selection that holds a word or two of
      // the verse: review of 7832fd1). Held whole, the detected run is as it
      // always was; cut short by the selection, it is a part of the verse or
      // passage it names, shown as one segment with no English.
      if (selectsWhole(entity)) return null;
      const englishText = english.range(range[0], range[1]);
      return [
        {
          type: 'quran',
          arabic: text.trim(),
          english: '',
          reference: entity.reference,
          partOf: entity.reference,
          ...(englishText.trim() === ''
            ? {}
            : {
                wholeVerse: {
                  arabic: verses.map((verse) => verse.arabic).join(' '),
                  english: englishText,
                  translationName: BUNDLED_TRANSLATION,
                },
              }),
          note: versePartNote(entity.reference),
        },
      ];
    }
    if (!shown.some(({ index }) => isVersePart(fit, index))) return null;
    const back = (at: number) => {
      while (at > 0 && text[at - 1].trim() !== '') at--;
      return at;
    };
    const startOf = (k: number) => (k === 0 ? 0 : back(fit.words[fit.firstWordOf[shown[k].index]].start));
    return shown.map((verse, k) => {
      const englishText = english.at(verse.flat) ?? '';
      if (!isVersePart(fit, verse.index)) {
        return {
          type: 'quran',
          arabic: verse.arabic,
          english: englishText,
          source: englishText ? 'quran.com' : undefined,
          reference: verse.key,
          note: englishText ? QURAN_OFFLINE_NOTE : QURAN_UNRESOLVED_NOTE,
        };
      }
      return {
        type: 'quran',
        arabic: text.slice(startOf(k), k + 1 < shown.length ? startOf(k + 1) : text.length).trim(),
        english: '',
        reference: verse.key,
        partOf: verse.key,
        ...(englishText.trim() === ''
          ? {}
          : { wholeVerse: { arabic: verse.arabic, english: englishText, translationName: BUNDLED_TRANSLATION } }),
        note: versePartNote(verse.key),
      };
    });
  }

  /**
   * Whether the selection holds the entity's words: from its first letter to
   * its last, or past both. What lies outside them inside the entity's span
   * (the entry number before a matn, its closing «.» or «»», a space) is not
   * the ḥadīth, and a touch selection often leaves it out: counting it made a
   * selection of the whole matn but its full stop read as "quoted in part"
   * (review of d3f99d9). An entity whose blocks are not in `blocks` is not
   * held whole.
   */
  function selectsWhole(entity: Entity): boolean {
    const first = orderOf.get(entity.startBlockId);
    const last = orderOf.get(entity.endBlockId);
    if (first === undefined || last === undefined) return false;
    const oneBlock = entity.startBlockId === entity.endBlockId;
    const startText = textOf.get(entity.startBlockId) ?? '';
    const endText = textOf.get(entity.endBlockId) ?? '';
    const wordsStart = firstLetter(startText, entity.startOffset, oneBlock ? entity.endOffset : startText.length);
    const wordsEnd = pastLastLetter(endText, oneBlock ? entity.startOffset : 0, entity.endOffset);
    const startsByIt = startOrder < first || (startOrder === first && options.startOffset <= wordsStart);
    const endsByIt = endOrder > last || (endOrder === last && options.endOffset >= wordsEnd);
    return startsByIt && endsByIt;
  }
}

const LETTER = /\p{L}/u;

// Where a span holds no letter, these return its own bounds, so a selection
// of punctuation alone is never the whole ḥadīth (review of bcc4da6: they
// returned the opposite bounds, which made any overlap count as whole). The
// scan stays inside the text, so an offset past its end is not tested as a
// character.

/** The first letter's offset in text[from, to), or `from` if there is none. */
function firstLetter(text: string, from: number, to: number): number {
  const end = Math.min(to, text.length);
  for (let i = Math.max(from, 0); i < end; i++) if (LETTER.test(text[i])) return i;
  return from;
}

/** The offset just past the last letter in text[from, to), or `to` if there is none. */
function pastLastLetter(text: string, from: number, to: number): number {
  const start = Math.max(from, 0);
  for (let i = Math.min(to, text.length) - 1; i >= start; i--) if (LETTER.test(text[i])) return i + 1;
  return to;
}

/**
 * What stands between two blocks' text where one span runs on from the first
 * into the second.
 *
 * A block is one paragraph of a Shamela page (`shamela/parsePage.ts` makes one
 * per `<p>`), and a page break is not a paragraph's end: Shamela breaks pages
 * mid-sentence (the reason `ingest/crawler.ts` detects entities over the
 * whole book). So two blocks of one page are two paragraphs, and a newline
 * stands between them; a block that opens the next page may carry on the
 * sentence before it, and a space does.
 */
function blockJoin(previous: Block, next: Block): string {
  return previous.pageId === next.pageId ? '\n' : ' ';
}

/**
 * A matn block's ḥadīth entity pieces stretched over the block's whole share
 * [from, to): the first from `from`, each to where the next starts, the last
 * to `to` (FOUND_ISSUES 94, 95). With the detector's entity, which spans the
 * block, nothing moves. Only a stored entity short of its block changes, and
 * its piece then holds the whole share: a verse quoted in the share lies
 * inside it, as under the detector's entity, so the ḥadīth is never hidden by a
 * verse that outruns it, and no tail is left to be shown a second time. The
 * entity's own offsets are untouched: whether the selection holds it whole
 * (`selectsWhole`) is asked of the entity, as before.
 */
function spanMatn(pieces: Piece[], from: number, to: number): void {
  const hadith = pieces
    .filter((piece) => piece.type === 'hadith' && piece.entity !== undefined)
    .sort((a, b) => a.start - b.start);
  if (hadith.length === 0) return;
  hadith[0].start = Math.min(hadith[0].start, from);
  for (let i = 0; i < hadith.length - 1; i++) hadith[i].end = Math.max(hadith[i].end, hadith[i + 1].start);
  hadith[hadith.length - 1].end = Math.max(hadith[hadith.length - 1].end, to);
}

/**
 * The parts of a matn block's share [from, to) that no ḥadīth piece covers,
 * as ḥadīth pieces with no entity (FOUND_ISSUES 71): since 94 only a share
 * that no ḥadīth entity reaches has any, and then it is the whole share (a
 * block with no entity, or a selection of a stale entity's block that misses
 * the entity, which so gets the no-offline-source note). Verses are
 * not counted as cover: a verse quoted in a matn is inside the ḥadīth
 * (FOUND_ISSUES 61), so a piece added here that encloses it reads it in the
 * ḥadīth's Arabic, as the detector's whole-block entity does. None of it is
 * prose.
 */
function uncoveredMatn(pieces: readonly Piece[], from: number, to: number): Piece[] {
  const hadith = pieces.filter((piece) => piece.type === 'hadith').sort((a, b) => a.start - b.start);
  const gaps: Piece[] = [];
  let at = from;
  for (const piece of hadith) {
    if (piece.start > at) gaps.push({ start: at, end: piece.start, type: 'hadith' });
    at = Math.max(at, piece.end);
  }
  if (at < to) gaps.push({ start: at, end: to, type: 'hadith' });
  return gaps;
}

const QURAN_UNRESOLVED_NOTE =
  'The verse could not be resolved against the bundled muṣḥaf, so no English is shown. A machine translation of scripture is deliberately not produced.';

/**
 * Slot translated prose back into the segments it came from.
 *
 * Only prose slots are ever written to. Scripture segments were finished before
 * the model ran and are returned untouched.
 */
export function applyProseTranslations(
  segmented: SegmentedSelection,
  translations: string[],
): TranslatedSegment[] {
  const segments = segmented.segments.map((segment) => ({ ...segment }));

  for (const [index, span] of segmented.prose.entries()) {
    const translated = translations[index];
    if (translated === undefined) continue;
    segments[span.slot] = {
      ...segments[span.slot],
      english: translated,
      source: 'offline',
    };
  }

  // A ḥadīth the commentary quotes between the book's quotation marks is in
  // the prose the on-device model translated: its English is marked as the
  // model's (FOUND_ISSUES 133). Verses never are: detection cuts them out.
  return markModelWording(segments);
}
