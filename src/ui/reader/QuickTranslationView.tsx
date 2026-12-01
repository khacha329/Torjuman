import { memo, useState } from 'react';
import { isIncomplete } from '../../translation/coverage';
import { isModelWritten } from '../../translation/glossaryPass';
import { Spinner } from '../kit';
import { ErrorPanel, ProviderBadge, SegmentView, useWholeHadithOpen } from './TranslationCardView';
import type { InlineQuick } from './useQuickTranslations';

// Lecture mode's quick translation, under its paragraph (docs/plans/
// lecture-mode.md, Design 6).
//
// The card's own parts, not a second rendering of a translation: each segment
// through `SegmentView`, so a verse or a ḥadīth shows its verified English, or
// says it is unavailable, exactly as on a card, and the model's wording of
// scripture is marked the same way; a failure through `ErrorPanel`, which shows
// what came back, the reason, and Retry. What a card has and this does not:
// the Arabic of a prose segment again (it is the paragraph just above; a verse
// or a ḥadīth keeps its words, so its verified English or "unavailable" is
// seen against them), the Retranslate menu, the glossary candidates and Copy —
// this is read during a lesson, and the card panel's Quick tab has the rest.
//
// Rendered inside the block's row, after the paragraph and outside it, so its
// text is never counted into a block offset; the virtualizer measures the row
// with it, which is why open paragraphs are kept in memory only (D4).

export const QuickTranslationView = memo(function QuickTranslationView({
  quick,
  onRetry,
}: {
  quick: InlineQuick;
  onRetry: (row: InlineQuick['row']) => void;
}) {
  const { row, streaming, retrying, servedFromCard } = quick;
  const wholeOpen = useWholeHadithOpen();
  // A pick among a part's candidate ḥadīth is shown for the moment and stored
  // nowhere here: the card panel is where a pick is kept (FOUND_ISSUES 125).
  const [picks, setPicks] = useState<Record<number, number | undefined>>({});

  return (
    <div
      dir="ltr"
      data-quick-translation={row.startBlockId}
      className="ltr-isolate mt-1 mb-4 rounded-md border border-rule bg-white/80 px-3 py-2 text-[15px] shadow-sm"
    >
      <div className="mb-1.5 flex flex-wrap items-center gap-2 text-[11px] text-muted">
        <span className="font-medium text-ink">{servedFromCard ? 'Your card' : 'Quick translation'}</span>
        <ProviderBadge card={row} />
      </div>

      {row.status === 'loading' && (
        <div>
          <Spinner label="Translating…" />
          {streaming && (
            <p className="mt-1 max-h-24 overflow-hidden text-[11px] leading-snug whitespace-pre-wrap text-muted">
              {streaming.slice(-300)}
            </p>
          )}
        </div>
      )}

      {row.status === 'error' && <ErrorPanel card={row} onRetry={() => onRetry(row)} retrying={retrying} />}

      {row.status === 'complete' && row.partial && (
        <p className="mb-2 rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-[11px] text-amber-900">
          <strong>Only part of this paragraph was translated.</strong> {row.partial.message}
        </p>
      )}
      {row.status === 'complete' &&
        !row.partial &&
        row.coverage !== undefined &&
        isIncomplete({ sourceWords: 0, translatedWords: 0, ratio: row.coverage, reachedEnd: row.reachedEnd ?? true }) && (
          <p className="mb-2 rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-[11px] text-amber-900">
            <strong>This translation is incomplete.</strong>{' '}
            {row.reachedEnd === false
              ? 'It stops before the end of the paragraph.'
              : `About ${Math.round(row.coverage * 100)}% of the paragraph came back.`}
          </p>
        )}

      {row.status === 'complete' && (
        <div className="space-y-2">
          {row.segments.map((segment, index) => (
            <SegmentView
              key={index}
              segment={segment}
              added={isModelWritten(segment) ? (row.glossesAdded ?? []).filter((gloss) => gloss.segment === index) : []}
              flags={isModelWritten(segment) ? (row.glossaryFlags ?? []).filter((flag) => flag.segment === index) : []}
              wholeOpen={wholeOpen.isOpen(index)}
              onToggleWhole={() => wholeOpen.toggle(index)}
              picked={index in picks ? picks[index] : segment.hadithPicked}
              pickedBy={() => 'reader'}
              onPick={(pick) => setPicks((was) => ({ ...was, [index]: pick }))}
              hideArabic={segment.type === 'prose'}
            />
          ))}
        </div>
      )}
    </div>
  );
});
