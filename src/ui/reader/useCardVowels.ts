import { useCallback, useRef, useState } from 'react';
import { useApp } from '../../app/AppContext';
import { isOnlineNow } from '../../app/useOnline';
import { beginActivity } from '../../services/activity';
import { secrets } from '../../services/secrets';
import { loadQuranIndex } from '../../quran/quranIndex';
import { mayRequestVowels, storedVowels, vowelCard, vowelKindOf } from '../../translation/cardVowelling';
import { TASHKIL_PROVIDER } from '../../translation/models';
import { blockScriptureRanges } from '../../translation/tashkil';
import type { Block, Entity, ProviderId, SegmentVowelling, TranslationCard } from '../../types';
import type { TranslationResult } from '../../translation/TranslationProvider';

// The "Vowels" control of a translation card (docs/plans/reading-vowels.md
// D6): per card, whether the vowelled layer is shown, whether it is being
// filled, and why a segment is plain. All in memory; what is accepted is
// stored on the card by `saveVowels` (useTranslator), so it survives a
// reload, a backup and a shared chapter.
//
// A card that has stored vowelling opens with it shown. Pressed on a card
// that does not, it is shown and filled: verses and ḥadīth from their sources
// on this device, the prose in one Gemini request (translation/cardVowelling.ts).
// Pressed again, the layer is hidden; nothing stored changes.

/** What the card view needs to draw the control and the layer. */
export interface CardVowelsControl {
  /** The layer is shown on this card. */
  shown: boolean;
  /** Its vowelling is being filled. */
  pending: boolean;
  /**
   * The Vowels button is offered: Show vowelling is on and the card is
   * complete, and either new vowelling may be asked for (mayRequestVowels) or
   * the card has some stored, to show or hide.
   */
  offered: boolean;
  /** Why a segment is shown plain, by segment, for this session. */
  notes: ReadonlyMap<number, string>;
  toggle: () => void;
}

interface UseCardVowelsInput {
  blocks: readonly Block[];
  entities: readonly Entity[];
  entitiesLoaded: boolean;
  saveVowels: (card: TranslationCard, vowels: SegmentVowelling[]) => Promise<void>;
  countRequest: (providerId: ProviderId, result: Pick<TranslationResult, 'usage' | 'costUsd'>) => void;
}

const NO_NOTES: ReadonlyMap<number, string> = new Map();

/**
 * The verse and ḥadīth texts inside a card's selection, as its blocks print
 * them: Reading mode's scripture ranges (`blockScriptureRanges`) of every
 * block the card spans, cut to the selection, so a verse the selection begins
 * or ends inside is found by the part of it the card holds.
 */
export function scriptureTextsFor(
  card: Pick<TranslationCard, 'startBlockId' | 'startOffset' | 'endBlockId' | 'endOffset'>,
  blocks: readonly Block[],
  entities: readonly Entity[],
): string[] {
  const orderOf = new Map(blocks.map((block) => [block.id, block.order]));
  const first = orderOf.get(card.startBlockId);
  const last = orderOf.get(card.endBlockId);
  if (first === undefined || last === undefined) return [];
  const texts: string[] = [];
  for (const block of blocks) {
    if (block.order < first || block.order > last) continue;
    const from = block.id === card.startBlockId ? card.startOffset : 0;
    const to = block.id === card.endBlockId ? card.endOffset : block.text.length;
    for (const range of blockScriptureRanges(block, orderOf, entities)) {
      const start = Math.max(range.start, from);
      const end = Math.min(range.end, to);
      if (end > start) texts.push(block.text.slice(start, end));
    }
  }
  return texts;
}

export function useCardVowels({ blocks, entities, entitiesLoaded, saveVowels, countRequest }: UseCardVowelsInput) {
  const { settings, storage } = useApp();
  const mayRequest = mayRequestVowels(settings);
  const showVowelling = settings.showVowelling;
  const [shown, setShown] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const [notes, setNotes] = useState<ReadonlyMap<string, ReadonlyMap<number, string>>>(new Map());
  const pendingRef = useRef(new Set<string>());
  /** Prose segments a request refused this session, by card: not asked again until a reload (D2). */
  const refusedRef = useRef(new Map<string, Set<number>>());

  const fill = useCallback(
    async (card: TranslationCard) => {
      if (pendingRef.current.has(card.id)) return;
      pendingRef.current.add(card.id);
      setPending(new Set(pendingRef.current));
      const endActivity = beginActivity();
      try {
        const refused = refusedRef.current.get(card.id) ?? new Set<number>();
        const key = secrets.getProviderKey(TASHKIL_PROVIDER);
        const result = await vowelCard(card, {
          storage,
          quran: loadQuranIndex,
          scripture: scriptureTextsFor(card, blocks, entities),
          apiKey: key ? key : null,
          online: isOnlineNow(),
          entitiesLoaded,
          refused,
          now: Date.now,
        });
        // Counted as Reading mode's vowelling is: a reply Gemini billed,
        // accepted or not.
        if (result.requested && result.usage) countRequest(TASHKIL_PROVIDER, { usage: result.usage, costUsd: null });
        if (result.requested) {
          for (const index of result.notes.keys()) {
            if (vowelKindOf(card.segments[index]!) === 'prose') refused.add(index);
          }
          refusedRef.current.set(card.id, refused);
        }
        const before = storedVowels(card);
        if (result.vowels.length !== before.size || result.vowels.some((entry) => before.get(entry.segment) !== entry)) {
          await saveVowels(card, result.vowels);
        }
        setNotes((was) => new Map(was).set(card.id, result.notes));
      } catch (caught) {
        // A storage error (reading a ḥadīth source, writing the card): every
        // segment the card has says so, rather than an unhandled rejection
        // and a card that silently shows nothing (the step 2 review).
        const reason = `it could not be vowelled: ${caught instanceof Error ? caught.message : String(caught)}`;
        setNotes((was) => new Map(was).set(card.id, new Map(card.segments.map((_, index) => [index, reason]))));
      } finally {
        pendingRef.current.delete(card.id);
        setPending(new Set(pendingRef.current));
        endActivity();
      }
    },
    [blocks, countRequest, entities, entitiesLoaded, saveVowels, storage],
  );

  return useCallback(
    (card: TranslationCard): CardVowelsControl => {
      const stored = storedVowels(card).size > 0;
      const isShown = shown.get(card.id) ?? stored;
      const complete = card.status === 'complete';
      return {
        shown: isShown,
        pending: pending.has(card.id),
        offered: showVowelling && complete && (mayRequest || stored),
        notes: notes.get(card.id) ?? NO_NOTES,
        toggle: () => {
          setShown((was) => new Map(was).set(card.id, !isShown));
          // Shown again (or for the first time): fill what is missing, where
          // new vowelling may be asked for. With it off, the stored layer is
          // only shown or hidden.
          if (!isShown && mayRequest && complete) void fill(card);
        },
      };
    },
    [fill, mayRequest, notes, pending, showVowelling, shown],
  );
}
