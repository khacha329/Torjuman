import { useMemo } from 'react';
import type { Block, TranslationCard } from '../../types';
import { isModelWritten } from '../../translation/glossaryPass';
import { modelWordingLabel } from '../../retrieval/modelWording';
import { blockOrderIndex, sortCardsByPosition } from './cardLayout';
import { ProviderBadge } from './TranslationCardView';

// The card panel's Quick tab: the book's Reading mode quick translations, in
// the order of the book (docs/plans/lecture-mode.md, Design 8). A list to look
// back over after a lesson and pick from, not a second card panel: each row is
// the paragraph's opening words, the English as it read under the paragraph,
// and two actions — "Keep as card", which copies the row into the cards
// (useTranslator.keep), and Delete. A verse or ḥadīth segment with no English
// says "Translation unavailable" here as it does under the paragraph. Prose
// whose English holds the model's own wording of a verse or ḥadīth
// (FOUND_ISSUES 133) is marked as on a card — dashed, italic — with the same
// label (`modelWordingLabel`), whole segment rather than its spans: a list row
// says that the model's wording is there, the card shows exactly where.

export interface QuickListProps {
  rows: TranslationCard[];
  blocks: Block[];
  /** ج/ص of the row's paragraph. */
  citationFor: (row: TranslationCard) => string | undefined;
  /** A card under the row's key exists: it has been kept, or was made in Study. */
  isKept: (row: TranslationCard) => boolean;
  isStale: (row: TranslationCard) => boolean;
  onKeep: (row: TranslationCard) => void;
  onDelete: (row: TranslationCard) => void;
  /** Bring the row's paragraph to the screen. */
  onFocus: (row: TranslationCard) => void;
}

export function QuickList({ rows, blocks, citationFor, isKept, isStale, onKeep, onDelete, onFocus }: QuickListProps) {
  const orderOf = useMemo(() => blockOrderIndex(blocks), [blocks]);
  const sorted = useMemo(
    () => sortCardsByPosition(rows.filter((row) => row.status !== 'loading'), orderOf),
    [rows, orderOf],
  );

  if (sorted.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-center">
        <p className="max-w-xs text-sm text-muted">
          In Reading mode, tap a paragraph to see its quick translation under it. Quick
          translations are listed here, to keep as cards.
        </p>
      </div>
    );
  }

  return (
    <div className="card-scroll flex-1 space-y-2 overflow-auto p-3" data-quick-list>
      {sorted.map((row) => {
        const kept = isKept(row);
        // Without their spans: the row marks whole segments, so its label is
        // the cautious one a card gives a whole-segment mark ("this English is
        // the model's and may hold its own wording of …"), not the one that
        // says exactly which words are the model's (the step 7 review).
        const marks = row.segments.flatMap((segment) =>
          isModelWritten(segment) ? (segment.modelWording ?? []).map(({ span: _span, ...mark }) => mark) : [],
        );
        return (
          <article
            key={row.id}
            // The paragraph, not the row's id: an id has a random part, and
            // check U's capture of this list must be the same on every run.
            data-quick-row={row.startBlockId}
            dir="ltr"
            className="ltr-isolate rounded-lg border border-rule bg-surface px-3 py-2 shadow-sm"
          >
            <button onClick={() => onFocus(row)} className="flex w-full min-w-0 items-center gap-2 text-left">
              <span dir="rtl" lang="ar" className="arabic min-w-0 flex-1 truncate text-right text-[14px]">
                {row.sourceText}
              </span>
              {citationFor(row) && (
                <span className="arabic shrink-0 text-[10px] text-muted" dir="rtl">
                  {citationFor(row)}
                </span>
              )}
            </button>
            <div className="mt-1">
              <ProviderBadge card={row} />
            </div>
            {row.status === 'error' ? (
              <p className="mt-1.5 text-[12px] text-notice-ink">
                Translation failed: {(row.error ?? 'no reason was given').replace(/\.\s*$/, '')}. Open the
                paragraph in Reading mode to see what came back and retry.
              </p>
            ) : (
              <>
                <p className="mt-1.5 line-clamp-4 text-[13px] leading-relaxed">
                  {row.segments.map((segment, index) => {
                    const text =
                      segment.english.trim() !== ''
                        ? segment.english
                        : segment.partOf
                          ? ''
                          : 'Translation unavailable';
                    if (!text) return null;
                    const modelWording = isModelWritten(segment) && (segment.modelWording ?? []).length > 0;
                    return (
                      <span key={index}>
                        {index > 0 && ' '}
                        <span
                          {...(modelWording
                            ? { 'data-model-wording': 'segment', className: 'border-b border-dashed border-muted italic' }
                            : {})}
                        >
                          {text}
                        </span>
                      </span>
                    );
                  })}
                </p>
                {marks.length > 0 && (
                  <p className="mt-1 text-[11px] text-muted">{modelWordingLabel(marks)}</p>
                )}
              </>
            )}
            {isStale(row) && row.status === 'complete' && (
              <p className="mt-1.5 text-[11px] text-notice-ink">
                The profile or glossary has changed since this was translated.
              </p>
            )}
            <footer className="mt-2 flex items-center gap-2 text-[11px]">
              {row.status === 'complete' &&
                (kept ? (
                  <span className="rounded bg-emerald-50 px-2 py-1 text-emerald-900">Kept as card</span>
                ) : (
                  <button
                    onClick={() => onKeep(row)}
                    className="rounded border border-accent/40 px-2 py-1 text-accent hover:bg-accent/10"
                  >
                    Keep as card
                  </button>
                ))}
              <button onClick={() => onDelete(row)} className="ml-auto rounded px-2 py-1 text-muted hover:bg-rule">
                Delete
              </button>
            </footer>
          </article>
        );
      })}
    </div>
  );
}
