import { memo } from 'react';
import { BidiText } from '../../components/BidiText';
import { dueDay, studyDay } from '../../masala/review';
import type { Block, MasalaCard } from '../../types';

// The last line under an open paragraph in Reading mode: "Save masʾala", or
// that it is saved and when it is asked, which opens the card
// (docs/plans/masala-cards.md, PR 2). Inside the block's row and outside its
// paragraph, as the quick translation is.

/** "tomorrow", "in 3 days". */
export const inDays = (days: number) => (days === 1 ? 'tomorrow' : `in ${days} days`);

/** "asked tomorrow": when a card comes back, as its line and its sheet say it. */
export function askedWhen(card: MasalaCard): string {
  if (card.setAside) return 'set aside';
  const days = dueDay(card) - studyDay(Date.now());
  if (days <= 0) return 'asked today';
  return `asked ${inDays(days)}`;
}

// As wide as its words, at the left: the sheet's Save stands at the right, so a
// double tap here cannot land on it.
const LINE = 'block min-h-11 max-w-full rounded-md px-3 py-2 text-left text-sm text-muted hover:bg-rule/40';

export const MasalaLine = memo(function MasalaLine({
  block,
  cards,
  onOpen,
}: {
  block: Block;
  /** The cards this paragraph is in; none offers to save it. */
  cards: readonly MasalaCard[];
  onOpen: (block: Block, card: MasalaCard | null, anchor: HTMLElement) => void;
}) {
  return (
    <div dir="ltr" data-masala={block.id} className="ltr-isolate no-select -mt-2 mb-3">
      {cards.length === 0 && (
        <button type="button" onClick={(event) => onOpen(block, null, event.currentTarget)} className={LINE}>
          Save masʾala
        </button>
      )}
      {cards.map((card) => (
        <button key={card.id} type="button" onClick={(event) => onOpen(block, card, event.currentTarget)} className={LINE}>
          <span className="text-accent">Saved</span> · {askedWhen(card)}
          {cards.length > 1 && (
            <>
              {' '}
              · <BidiText>{card.question.text}</BidiText>
            </>
          )}
        </button>
      ))}
    </div>
  );
});
