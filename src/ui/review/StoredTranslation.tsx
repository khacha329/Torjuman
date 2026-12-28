import { useState } from 'react';
import { isModelWritten } from '../../translation/glossaryPass';
import type { TranslationCard } from '../../types';
import { IncompleteNotice } from '../reader/IncompleteNotice';
import { ProviderBadge, SegmentView, useWholeHadithOpen } from '../reader/TranslationCardView';

// A translation the owner already has of a card's paragraph, closed until it is
// tapped, for it may give away what is being recalled. Drawn by the card's own
// parts, as Reading mode's is (reader/QuickTranslationView.tsx), so a verse or a
// ḥadīth keeps its verified English. Nothing here asks for one.

export function StoredTranslation({ card }: { card: TranslationCard }) {
  const [open, setOpen] = useState(false);
  const whole = useWholeHadithOpen();
  // As in Reading mode: shown for the moment, stored nowhere.
  const [picks, setPicks] = useState<Record<number, number | undefined>>({});

  return (
    <div className="border-t border-rule">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="min-h-11 w-full rounded-md px-3 text-left text-sm text-muted hover:bg-rule/40"
      >
        {open ? 'Hide translation' : 'Show translation'}
      </button>
      {open && (
        <div className="px-3 pb-3 text-[15px]">
          <div className="mb-1.5 flex flex-wrap items-center gap-2 text-[11px] text-muted">
            <ProviderBadge card={card} />
          </div>
          <IncompleteNotice card={card} unit="paragraph" />
          <div className="space-y-2">
            {card.segments.map((segment, index) => (
              <SegmentView
                key={index}
                segment={segment}
                added={isModelWritten(segment) ? (card.glossesAdded ?? []).filter((gloss) => gloss.segment === index) : []}
                flags={isModelWritten(segment) ? (card.glossaryFlags ?? []).filter((flag) => flag.segment === index) : []}
                wholeOpen={whole.isOpen(index)}
                onToggleWhole={() => whole.toggle(index)}
                picked={index in picks ? picks[index] : segment.hadithPicked}
                pickedBy={() => 'reader'}
                onPick={(pick) => setPicks((was) => ({ ...was, [index]: pick }))}
                hideArabic={segment.type === 'prose'}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
