import { isIncomplete, MIN_COVERAGE } from '../../translation/coverage';
import type { TranslationCard } from '../../types';
import type { ReactNode } from 'react';

/** Whether the app itself says that words of the passage are missing. */
export function saysIncomplete(card: TranslationCard): boolean {
  if (card.status !== 'complete') return false;
  if (card.partial) return true;
  return (
    card.coverage !== undefined &&
    isIncomplete({
      sourceWords: 0,
      translatedWords: 0,
      ratio: card.coverage,
      reachedEnd: card.reachedEnd ?? true,
      ...(card.skipped ? { skipped: card.skipped } : {}),
    })
  );
}

/**
 * The notice above a translation that did not bring the whole passage back.
 *
 * An answer that left something out is well-formed and looks finished. The
 * only signal is the measurement, so it is stated plainly and above the text
 * rather than as a footnote under it — the point is to be seen before the
 * translation is trusted. Cards made before coverage was measured have no value
 * here and say nothing. A partial card says it is incomplete in its own words
 * and is not told twice.
 */
export function IncompleteNotice({
  card,
  unit,
  children,
}: {
  card: TranslationCard;
  /** What was translated, in the notice's words. */
  unit: 'passage' | 'paragraph';
  /** What the reader can do about it, where there is something. */
  children?: ReactNode;
}) {
  if (card.partial || card.coverage === undefined || !saysIncomplete(card)) return null;
  const reachedEnd = card.reachedEnd ?? true;

  return (
    <p className="mb-2 rounded-md border border-notice-edge bg-notice px-2 py-1.5 text-[11px] text-notice-ink">
      <strong>This translation is incomplete.</strong>{' '}
      {!reachedEnd ? (
        `It stops before the end of the ${unit}.`
      ) : card.skipped && card.coverage >= MIN_COVERAGE ? (
        // The longest gap only. Where so much is gone that the share is low,
        // the share says more.
        <>
          It leaves out {card.skipped.words} words of the {unit} in a row, from{' '}
          <bdi lang="ar" dir="rtl" className="arabic-inline">
            «{card.skipped.opening}…»
          </bdi>
          . Retranslating may bring them back.
        </>
      ) : (
        `About ${Math.round(card.coverage * 100)}% of the ${unit} came back.`
      )}
      {children ? <> {children}</> : null}
    </p>
  );
}
