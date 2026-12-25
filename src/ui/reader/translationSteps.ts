import { vowelsFromQuick } from '../../translation/cardVowelling';
import type {
  Block,
  Entity,
  GlossaryEntry,
  ProviderId,
  QuickTranslation,
  TranslationCard,
  TranslationProfile,
} from '../../types';
import { newId } from '../../lib/id';
import { sha256 } from '../../lib/hash';
import { knownReferencesIn, versesInSelection } from '../../quran/entityService';
import { TranslationError, type TranslationRequest } from '../../translation/TranslationProvider';
import type { FallbackOutcome } from '../../translation/providers/fallback';
import { TRANSLITERATION_INSTRUCTION, cacheKeyFor } from '../../translation/prompt';
import { QUICK_TRANSLATION_MODEL, QUICK_TRANSLATION_PROVIDER } from '../../translation/models';
import { applyGlossary } from '../../translation/glossaryPass';
import { blocksInRange, contextAround, type SelectionAnchor } from './selection';
import { hadithJsonCollection } from '../../retrieval/hadithJson';
import type { KnownHadith } from '../../retrieval/enrich';

// The steps of one translation that only compute a value: the passage
// around the selection, the request handed to the provider, the loading and
// failed cards, and the streaming text without the card's entry. No
// storage, no React state, no `await`. The one exception is the loading
// card's `newId('card')` (a module counter and a random draw) and
// `Date.now()`, inside its literal as they were, so they run when the card
// is built. `translate` in useTranslator.ts keeps every other side effect,
// every `await` and its cache key in its own order (`isStale` keeps the
// other), and calls these where their text was. Its session-stats updaters
// stay in useTranslator.ts beside `SessionStats`, since importing that type
// here would make a file cycle. Moved verbatim from useTranslator.ts in
// restructure Phase 5 steps 5i1, 5i2 and 5i3
// (docs/refactor/plans/phase5-big-ui-files.md, Design §7 and the amendment
// to Q12).

/**
 * The anchor of a whole paragraph, as Translate all anchors each block:
 * Reading mode's quick translation of a tapped paragraph.
 */
export function paragraphAnchor(block: Pick<Block, 'id' | 'text'>) {
  return {
    startBlockId: block.id,
    startOffset: 0,
    endBlockId: block.id,
    endOffset: block.text.length,
    sourceText: block.text,
  };
}

/**
 * A quick translation's cache key: `cacheKeyFor` unchanged, over the whole
 * paragraph, the active profile and the glossary, with the quick provider and
 * model in place of the profile's — the way "Retranslate with…" keys a card on
 * another model (docs/plans/lecture-mode.md, D2). So a card of the same
 * paragraph made on the same model has the same key (D8), and a kept quick
 * row is a card `isStale` does not call stale.
 */
export function quickCacheKeyFor(
  block: Pick<Block, 'id' | 'text'>,
  profile: Pick<TranslationProfile, 'id' | 'version'>,
  glossaryHash: string,
): string {
  const { sourceText: _text, ...anchor } = paragraphAnchor(block);
  return cacheKeyFor({
    ...anchor,
    profileId: profile.id,
    profileVersion: profile.version,
    glossaryHash,
    providerId: QUICK_TRANSLATION_PROVIDER,
    model: QUICK_TRANSLATION_MODEL,
  });
}

/**
 * Reading mode's "Keep as card": a quick translation as a card of its own,
 * with a new id, open, and without the quick row's machine vowelling (which
 * belongs to Reading mode's view of the paragraph, not to a translation).
 * Everything else is the row as it is — its key, profile, model, segments,
 * cost — so the card is a card `isStale` reads under the same rule and the
 * cache serves it to a Study selection of the paragraph on that model
 * (docs/plans/lecture-mode.md, Design 9). The quick row is copied, not moved
 * (D9): the paragraph keeps showing it in Reading mode.
 */
export function cardFromQuick(row: QuickTranslation): TranslationCard {
  const { vowelling: _vowelling, replacesCardIds: _replaces, vowels: _vowels, ...card } = row;
  // The paragraph's accepted machine vowelling, laid on the card's prose
  // segments with its labels (docs/plans/reading-vowels.md D7), so the card
  // shows it with no new request. None, and the card has no `vowels`.
  const vowels = vowelsFromQuick(row);
  return { ...card, id: newId('card'), collapsed: false, ...(vowels.length > 0 ? { vowels } : {}) };
}

/**
 * The block ids a translation's cache key is built from.
 *
 * A selection is keyed by where it sits, as always. A standalone text — the
 * dictionary's "Translate this entry" — is anchored on the visible block only
 * so its card has a place in the panel; its key carries a hash of the text
 * instead, so it can never be served as, or served instead of, that block's own
 * translation (FOUND_ISSUES 26). `cacheKeyFor` itself is unchanged, so every
 * existing card keeps its key.
 *
 * The block id stays in a standalone key on purpose: the cache index covers
 * every book (`getCardByCacheKey`), and block ids carry their book's id, so
 * the prefix keeps a hit inside its own book. The cost is that the same entry
 * looked up from two different visible blocks is translated twice.
 */
export function cacheAnchorFor(
  anchor: Pick<
    SelectionAnchor,
    'startBlockId' | 'startOffset' | 'endBlockId' | 'endOffset' | 'sourceText'
  >,
  standalone: boolean,
): Pick<SelectionAnchor, 'startBlockId' | 'startOffset' | 'endBlockId' | 'endOffset'> {
  if (!standalone) {
    return {
      startBlockId: anchor.startBlockId,
      startOffset: anchor.startOffset,
      endBlockId: anchor.endBlockId,
      endOffset: anchor.endOffset,
    };
  }
  const id = `${anchor.startBlockId}#entry:${sha256(anchor.sourceText).slice(0, 16)}`;
  return { startBlockId: id, startOffset: 0, endBlockId: id, endOffset: anchor.sourceText.length };
}

/**
 * Whether two cards are of one passage: the same anchor and the same text,
 * whatever provider, model or profile made them. A dictionary entry's card
 * shares its block's anchor but not its text, so it is never the block's.
 */
export function samePassage(
  a: Pick<TranslationCard, 'startBlockId' | 'startOffset' | 'endBlockId' | 'endOffset' | 'sourceText'>,
  b: Pick<TranslationCard, 'startBlockId' | 'startOffset' | 'endBlockId' | 'endOffset' | 'sourceText'>,
): boolean {
  return (
    a.startBlockId === b.startBlockId &&
    a.startOffset === b.startOffset &&
    a.endBlockId === b.endBlockId &&
    a.endOffset === b.endOffset &&
    a.sourceText === b.sourceText
  );
}

/**
 * Whether the quick row is a card already: kept, or the same translation made
 * in Study on that model (docs/plans/lecture-mode.md, D8). Not a partial card,
 * which the cache does not serve; nor one older than the row, which was then
 * translated again: a kept card has its row's own time.
 */
export function isKeptAsCard(row: TranslationCard, cards: readonly TranslationCard[]): boolean {
  return cards.some(
    (card) => card.cacheKey === row.cacheKey && card.status === 'complete' && !card.partial && card.createdAt >= row.createdAt,
  );
}

/**
 * Whether `next` stopped part-way and so says less than `other`: a whole
 * translation, or a longer part. Then it does not take the other's place.
 */
export function stoppedShorterThan(
  next: Pick<TranslationCard, 'partial' | 'coverage'>,
  other: Pick<TranslationCard, 'partial' | 'coverage'>,
): boolean {
  return next.partial !== undefined && (other.partial === undefined || (next.coverage ?? 0) < (other.coverage ?? 0));
}

/**
 * Whether a card translates a text of its own (a dictionary entry), not the
 * passage it is anchored on.
 *
 * True for a card marked `standalone`. Also true for an entry card stored
 * before FOUND_ISSUES 26 was fixed, which has no flag and holds the visible
 * block's cache key (FOUND_ISSUES 53). Such a card is recognised as the
 * entry action made it: anchored on one whole block, from offset 0 to the
 * block's end, with text that is not in that block. A one-block selection's
 * text is the block's own stored text (FOUND_ISSUES 187; before that fix, the
 * browser's text, which collapses a run of spaces, so a whole-paragraph card
 * of such a paragraph stored then is taken for an entry), and the check is
 * on the trimmed text being anywhere in the block, so a selection matches only
 * if the block's stored text changed under it to a different text of the same
 * length (a re-import that rewrote it; inferred, not seen). Such a card is
 * then never served and is asked again. The block must be among `blocks`;
 * when it is not, nothing is claimed. Stored cards are left as they are
 * (DECISIONS, lane B2).
 */
export function isEntryCard(
  card: Pick<
    TranslationCard,
    'standalone' | 'startBlockId' | 'startOffset' | 'endBlockId' | 'endOffset' | 'sourceText'
  >,
  blocks: Block[],
): boolean {
  if (card.standalone === true) return true;
  if (card.startBlockId !== card.endBlockId || card.startOffset !== 0) return false;
  const block = blocks.find((entry) => entry.id === card.startBlockId);
  if (!block || card.endOffset !== block.text.length) return false;
  const text = card.sourceText.trim();
  return text !== '' && !block.text.includes(text);
}

/**
 * A standalone text's passage: nothing around it, nothing known in it. A
 * function, so every call gets its own empty arrays and nothing downstream can
 * change a shared object.
 */
export function standalonePassage(): ReturnType<typeof passageFor> {
  return { selected: [], before: [], after: [], known: { quran: [], hadith: [], verses: [] } };
}

export function passageFor(
  blocks: Block[],
  entities: Entity[],
  anchor: Pick<SelectionAnchor, 'startBlockId' | 'startOffset' | 'endBlockId' | 'endOffset' | 'sourceText'>,
) {
  const selected = blocksInRange(blocks, anchor.startBlockId, anchor.endBlockId);
  const { before, after } = contextAround(blocks, anchor.startBlockId, anchor.endBlockId);

  // Verses in this passage were resolved locally at import, against the
  // bundled muṣḥaf. No model call is needed to identify them. The references
  // go to the model as a list (the prompt is unchanged by FOUND_ISSUES 119);
  // the placed verses go to the enrichment, which gives each verse segment
  // the verse under its own words.
  const known = {
    ...knownReferencesIn(entities, new Set(selected.map((block) => block.id))),
    verses: versesInSelection(entities, selected, anchor),
  };
  return { selected, before, after, known };
}

/**
 * The numbered ḥadīth a passage holds or comments on, for the card's ḥadīth
 * lookup (`EnrichDeps.knownHadith`, FOUND_ISSUES 136): the numbered matn
 * blocks in the selection and the last one before it (a sharḥ comments on
 * the ḥadīth it last printed). Not stopped at a heading: the owner's Riyāḍ
 * sharḥ puts «[الشرح]», a chapter title, between every matn and its
 * commentary, and a chapter's opening commentary that is not about the last
 * ḥadīth costs nothing, since its words must still be found in that
 * ḥadīth's matn. Only in a book whose collection's
 * numbers line up with the file's (`numbersLineUp`: Riyāḍ, the Forty, …), or
 * whose collection is imported from sunnah.com's dump (`numbering` 'sunnah',
 * plan step 5: numbered as books cite it), so the printed number points near
 * the ḥadīth; the lookup still confirms it by the block's words. Nothing is
 * read: the blocks are in memory, and the caller passes the import's numbering.
 */
export function hadithInPassage(
  blocks: Block[],
  anchor: Pick<SelectionAnchor, 'startBlockId' | 'endBlockId'>,
  collection: string | null,
  numbering?: 'sunnah',
): KnownHadith[] {
  if (!collection || (numbering !== 'sunnah' && !hadithJsonCollection(collection)?.numbersLineUp)) return [];
  const start = blocks.findIndex((block) => block.id === anchor.startBlockId);
  const end = blocks.findIndex((block) => block.id === anchor.endBlockId);
  if (start < 0) return [];
  const numbered = (block: Block) => block.type === 'hadith_matn' && Boolean(block.hadithNumber);
  const found: Block[] = [];
  for (let i = start; i >= 0; i--) {
    if (numbered(blocks[i])) {
      found.push(blocks[i]);
      break;
    }
  }
  for (let i = start + 1; i <= Math.max(start, end); i++) if (numbered(blocks[i])) found.push(blocks[i]);
  return found.map((block) => ({ reference: `${collection}:${block.hadithNumber}`, arabic: block.text }));
}

export function translationRequestFor({
  anchor,
  before,
  after,
  selected,
  activeProfile,
  glossary,
  useModel,
  known,
}: {
  anchor: Pick<SelectionAnchor, 'sourceText'>;
  before: Block[];
  after: Block[];
  selected: Block[];
  activeProfile: TranslationProfile;
  glossary: GlossaryEntry[];
  useModel: string;
  known: ReturnType<typeof passageFor>['known'];
}): TranslationRequest {
  return {
    targetText: anchor.sourceText,
    contextBefore: before.map((block) => block.text).join('\n\n'),
    contextAfter: after.map((block) => block.text).join('\n\n'),
    blockTypes: selected.map((block) => block.type),
    systemPrompt: activeProfile.useTransliteration
      ? `${activeProfile.systemPrompt}\n\n${TRANSLITERATION_INSTRUCTION}`
      : activeProfile.systemPrompt,
    glossary,
    model: useModel,
    hadithNumbers: selected
      .map((block) => block.hadithNumber)
      .filter((value): value is string => Boolean(value)),
    knownQuranRefs: known.quran,
    allowExternalLookup: activeProfile.allowExternalLookup,
  };
}

export function loadingCard({
  bookId,
  anchor,
  activeProfile,
  glossaryHash,
  useProviderId,
  useModel,
  cacheKey,
  standalone,
}: {
  bookId: string;
  anchor: Pick<
    SelectionAnchor,
    'startBlockId' | 'startOffset' | 'endBlockId' | 'endOffset' | 'sourceText'
  >;
  activeProfile: TranslationProfile;
  glossaryHash: string;
  useProviderId: ProviderId;
  useModel: string;
  cacheKey: string;
  standalone: boolean;
}): TranslationCard {
  return {
    id: newId('card'),
    kind: 'translation',
    bookId,
    startBlockId: anchor.startBlockId,
    startOffset: anchor.startOffset,
    endBlockId: anchor.endBlockId,
    endOffset: anchor.endOffset,
    sourceText: anchor.sourceText,
    segments: [],
    profileId: activeProfile.id,
    promptVersion: activeProfile.version,
    glossaryHash,
    providerId: useProviderId,
    model: useModel,
    createdAt: Date.now(),
    // New cards open expanded — the user just asked for this translation,
    // so hiding it would be wrong.
    collapsed: false,
    cacheKey,
    status: 'loading',
    // Set by the finished card from what the provider reports. It was the
    // profile's setting, whatever the provider, so a Gemini card claimed a
    // search that never ran (FOUND_ISSUES 43).
    usedExternalLookup: false,
    ...(standalone ? { standalone: true } : {}),
  };
}

/**
 * A finished card with the glossary applied to it (translation/glossaryPass.ts):
 * a gloss added after a kept term the model left bare, and a flag for each
 * glossary term the model rendered otherwise. `translate` calls it once, on
 * the card it is about to store, whichever provider answered and on the
 * device too, after the verses and ḥadīth are filled in; Translate the rest,
 * Retranslate and Translate all go through `translate`, so they get it the
 * same way. A card served from the cache is the card as it was stored.
 *
 * The two fields are set only when there is something in them, so a card the
 * pass had nothing to do to is the card it would have been without it.
 */
export function withGlossaryPass(card: TranslationCard, glossary: GlossaryEntry[]): TranslationCard {
  const { segments, added, flags } = applyGlossary(card.segments, glossary);
  if (added.length === 0 && flags.length === 0) return card;
  return {
    ...card,
    segments,
    ...(added.length > 0 ? { glossesAdded: added } : {}),
    ...(flags.length > 0 ? { glossaryFlags: flags } : {}),
  };
}

/**
 * The card a failed translation leaves. `answered` is the provider's answer
 * when the failure came after it — enrichment or the card's write threw —
 * so the paid reply is kept as the card's raw text, with its usage, cost and
 * the model that gave it (FOUND_ISSUES 55). Such an error is not a
 * TranslationError and carried none of it.
 */
export function failedCard(
  card: TranslationCard,
  caught: unknown,
  answered: FallbackOutcome | null = null,
): TranslationCard {
  const error =
    caught instanceof TranslationError
      ? caught
      : new TranslationError(
          'api',
          caught instanceof Error ? caught.message : String(caught),
          answered
            ? {
                raw: answered.result.raw || null,
                usage: answered.result.usage,
                costUsd: answered.result.costUsd,
                answeredBy: answered.fallback
                  ? { providerId: answered.providerId, model: answered.model, fallback: answered.fallback }
                  : null,
              }
            : {},
        );

  const failed: TranslationCard = {
    ...card,
    // A fallback model gave this failure (providers/fallback.ts): the card
    // names it, as a finished card names the model that answered.
    ...(error.answeredBy
      ? {
          providerId: error.answeredBy.providerId,
          model: error.answeredBy.model,
          fallback: error.answeredBy.fallback,
        }
      : {}),
    status: 'error',
    error: error.message,
    errorKind: error.kind,
    rawResponse: error.raw ?? undefined,
    ...(error.stopReason !== null ? { stopReason: error.stopReason } : {}),
    // What was billed before the failure (a Claude research pass, say), so
    // the card's cost line shows it (FOUND_ISSUES 64).
    ...(error.usage ? { usage: error.usage, costUsd: error.costUsd } : {}),
  };
  return failed;
}

/**
 * The anchor of what a partial card did not translate, for "Translate the
 * rest": from `card.partial.untranslatedFrom` (an offset in `sourceText`) to
 * the card's own end.
 *
 * A selection's sourceText is its blocks' stored text, the first from
 * startOffset and the last up to endOffset, joined with a blank line
 * (selection.ts `storedText`); a one-block selection is that block's stored
 * text between its offsets. Before FOUND_ISSUES 187 was fixed it was the
 * browser's selection.toString(), which differs at a harakah edge and across
 * a run of spaces, so a card stored then may not match. The offset is walked
 * back through that join to a block and an offset in it. If the stored text
 * does not give back the card's sourceText exactly — the book was
 * re-imported, or an older card held the browser's text — the
 * walk would land somewhere else, so it returns null and the reader is asked
 * to select the rest by hand. A standalone card (a dictionary entry) has no
 * blocks behind its text: its rest keeps the card's anchor and carries the
 * text alone.
 */
export function remainderAnchor(
  blocks: Block[],
  card: Pick<
    TranslationCard,
    'startBlockId' | 'startOffset' | 'endBlockId' | 'endOffset' | 'sourceText' | 'standalone' | 'partial'
  >,
): SelectionAnchor | null {
  const from = card.partial?.untranslatedFrom;
  if (from === null || from === undefined) return null;
  const rest = card.sourceText.slice(from);
  const lead = rest.length - rest.trimStart().length;
  // Trimmed at the front only, so the rest's text is still exactly its blocks'
  // stored text and a rest that comes back partial can be walked again.
  const sourceText = rest.slice(lead);
  if (sourceText.trim() === '') return null;

  if (card.standalone) {
    return {
      startBlockId: card.startBlockId,
      startOffset: card.startOffset,
      endBlockId: card.endBlockId,
      endOffset: card.endOffset,
      sourceText,
    };
  }

  const covered = blocksInRange(blocks, card.startBlockId, card.endBlockId);
  if (covered.length === 0) return null;
  const pieces = covered.map((block, index) => ({
    block,
    start: index === 0 ? card.startOffset : 0,
    end: index === covered.length - 1 ? card.endOffset : block.text.length,
  }));
  const joined = pieces
    .map((piece) => piece.block.text.slice(piece.start, piece.end))
    .join('\n\n');
  if (joined !== card.sourceText) return null;

  // The offset of the rest's first character, walked to its block.
  let at = from + lead;
  for (const piece of pieces) {
    const length = piece.end - piece.start;
    if (at < length) {
      return {
        startBlockId: piece.block.id,
        startOffset: piece.start + at,
        endBlockId: card.endBlockId,
        endOffset: card.endOffset,
        sourceText,
      };
    }
    at -= length + 2;
    // Inside the blank line between two blocks: the rest starts the next one.
    if (at < 0) at = 0;
  }
  return null;
}

export function withoutStream(
  previous: Record<string, string>,
  card: Pick<TranslationCard, 'id'>,
): Record<string, string> {
  const next = { ...previous };
  delete next[card.id];
  return next;
}
