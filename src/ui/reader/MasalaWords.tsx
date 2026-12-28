import { useApp } from '../../app/AppContext';
import { toArabicNumerals } from '../../lib/arabic';
import type { MasalaCard } from '../../types';

// What a masʾala card shows wherever it is shown: in its sheet over the book
// (MasalaSheet.tsx) and in Review (ui/review/ReviewScreen.tsx).

/** The book's words, in the reader's font; at the reader's size when `fontSize` gives it. */
export function MasalaWords({ text, strong = false, fontSize }: { text: string; strong?: boolean; fontSize?: number }) {
  const { settings } = useApp();
  return (
    <p
      dir="rtl"
      lang="ar"
      style={{ fontFamily: `'${settings.fontFamily}', 'Amiri', serif`, ...(fontSize !== undefined && { fontSize }) }}
      className={`arabic px-3 pb-2 text-right text-lg leading-loose ${strong ? 'font-semibold' : ''}`}
    >
      {text}
    </p>
  );
}

/** Said of a paragraph whose words are not, or not so, in the book now. */
export function SavedWordsNotice({ changed }: { changed: boolean }) {
  return (
    <p className="mx-3 mt-1 rounded border border-notice-edge bg-notice px-2 py-1 text-xs text-notice-ink">
      {changed ? 'The book’s words here have changed since. These are the ones saved.' : 'No longer found in the book. These are the words saved.'}
    </p>
  );
}

/** The card's ج and ص, or '' when the book states neither. */
export function printedPlace(card: Pick<MasalaCard, 'volume' | 'printPage'>): string {
  return [
    card.volume !== null && `ج${toArabicNumerals(card.volume)}`,
    card.printPage !== null && `ص${toArabicNumerals(card.printPage)}`,
  ].filter(Boolean).join(' ');
}
