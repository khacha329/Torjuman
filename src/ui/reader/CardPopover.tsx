import type { CardVowelsControl } from './useCardVowels';
import { useState } from 'react';
import type { ProviderId, TranslationCard } from '../../types';
import { TranslationCardView, type WholeHadithOpen } from './TranslationCardView';
import { AnchoredPanel } from './AnchoredPanel';
import type { CardMarker } from './cardLayout';
import { excerptText } from '../../retrieval/excerptUnits';

// Shown when a margin marker is tapped while the card panel is closed.
//
// Deliberately not a reopening of the panel: reflowing the whole layout
// mid-sentence is disruptive, and someone tapping a marker while reading wants
// a glance, not a mode change.
//
// A full passage translation is long enough that it outgrows a floating
// popover, so this asks for the bottom sheet whenever the content is
// substantial. A sheet can go near-full-height without covering the anchored
// text, and its drag handle is an obvious dismiss affordance on a tablet. Short
// entity lookups keep the popover; same component, chosen by length.

/** Roughly a screenful of translated text. */
const SHEET_THRESHOLD_CHARS = 600;

export function CardPopover({
  marker,
  anchor,
  cards,
  citationFor,
  isStale,
  onClose,
  onToggleCollapse,
  onRetranslate,
  isRetranslating,
  onTranslateRest,
  onDelete,
  onAddGlossaryTerm,
  onPickHadith,
  vowelsFor,
}: {
  marker: CardMarker;
  anchor: HTMLElement;
  cards: TranslationCard[];
  citationFor: (card: TranslationCard) => string | undefined;
  isStale: (card: TranslationCard) => boolean;
  onClose: () => void;
  onToggleCollapse: (card: TranslationCard) => void;
  onRetranslate: (
    card: TranslationCard,
    options?: { providerId?: ProviderId; model?: string },
  ) => void;
  /** Whether a retranslation of the card is in flight (FOUND_ISSUES 57.3). */
  isRetranslating?: (card: TranslationCard) => boolean;
  /** A partial card's "Translate the rest" (useTranslator `translateRest`). */
  onTranslateRest: (card: TranslationCard) => void;
  onDelete: (card: TranslationCard) => void;
  onAddGlossaryTerm: (term: string) => void;
  /** Keep or clear a pick among a part's candidate ḥadīth (FOUND_ISSUES 125): stored on the card, so it outlives the popover becoming the sheet. */
  onPickHadith?: (card: TranslationCard, segment: number, pick: number | undefined) => void;
  /** A translation card's Vowels control (useCardVowels). */
  vowelsFor?: (card: TranslationCard) => CardVowelsControl;
}) {
  const shown = cards.filter((card) => marker.cards.some((entry) => entry.id === card.id));

  // Several cards can start in one block, so this may be a short list.
  const [expandedId, setExpandedId] = useState<string | null>(
    shown.length === 1 ? (shown[0]?.id ?? null) : null,
  );

  // Which "Show the full ḥadīth" toggles are open, by card and segment. Kept
  // here, above the AnchoredPanel, and not inside the card: opening one makes
  // the card longer, and a popover that can then show under half its content
  // becomes the bottom sheet, which remounted the card until fix batch 4
  // (FOUND_ISSUES 84). Kept in the card, the state was lost at the tap that
  // set it and the sheet came up with the ḥadīth closed (FOUND_ISSUES 128).
  // Since 84's fix the change keeps the card mounted; the state stays here
  // all the same, so the toggle does not depend on how the panel draws.
  const [openWhole, setOpenWhole] = useState<ReadonlySet<string>>(() => new Set());
  const wholeHadithOpenFor = (cardId: string): WholeHadithOpen => ({
    isOpen: (segment) => openWhole.has(`${cardId}|${segment}`),
    toggle: (segment) =>
      setOpenWhole((was) => {
        const next = new Set(was);
        const key = `${cardId}|${segment}`;
        if (!next.delete(key)) next.add(key);
        return next;
      }),
  });

  // The length that chooses popover or sheet is the card's own text: the
  // whole ḥadīth behind a part's toggle is not counted while it is closed,
  // so a card opens as it did before the toggle existed. Opened in a popover
  // it is placed again like any content that grows (FOUND_ISSUES 47). A
  // part's verified excerpt is shown, so it is counted (FOUND_ISSUES 138).
  const contentLength = shown.reduce(
    (total, card) =>
      total +
      card.sourceText.length +
      card.segments.reduce((sum, segment) => sum + (segment.english || excerptText(segment)).length, 0),
    0,
  );

  return (
    <AnchoredPanel
      anchor={anchor}
      onClose={onClose}
      preferSheet={contentLength > SHEET_THRESHOLD_CHARS || shown.length > 1}
      title={
        <span className="text-[11px] font-medium">
          {shown.length === 1 ? 'Translation' : `${shown.length} translations start here`}
        </span>
      }
    >
      <div className="space-y-2">
        {shown.map((card) => (
          <TranslationCardView
            key={card.id}
            // Expansion is driven locally so opening a card here does not
            // rewrite its persisted collapse state — a glance mutates nothing.
            card={{ ...card, collapsed: shown.length > 1 && expandedId !== card.id }}
            isStale={isStale(card)}
            isActive={false}
            citation={citationFor(card)}
            onFocus={() => setExpandedId(card.id)}
            onToggleCollapse={() =>
              shown.length > 1
                ? setExpandedId((current) => (current === card.id ? null : card.id))
                : onToggleCollapse(card)
            }
            onRetranslate={(options) => onRetranslate(card, options)}
            retranslating={isRetranslating?.(card) ?? false}
            onTranslateRest={() => onTranslateRest(card)}
            onDelete={() => {
              onDelete(card);
              if (shown.length === 1) onClose();
            }}
            onAddGlossaryTerm={onAddGlossaryTerm}
            wholeHadithOpen={wholeHadithOpenFor(card.id)}
            onPickHadith={onPickHadith ? (segment, pick) => onPickHadith(card, segment, pick) : undefined}
            vowels={vowelsFor?.(card)}
          />
        ))}
      </div>
    </AnchoredPanel>
  );
}
