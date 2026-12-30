import { useApp } from '../../app/AppContext';
import { editQuestion } from '../../app/masalaQuestions';
import { BidiText } from '../../components/BidiText';
import { toArabicNumerals } from '../../lib/arabic';
import type { StorageAdapter } from '../../platform/storage/StorageAdapter';
import type { MasalaCard, MasalaQuestion } from '../../types';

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

/**
 * The question. The book's heading is Arabic; Gemini's is English with Arabic
 * terms in it, and says whose it is, since nobody has read it before the owner
 * does. The owner's own is in whichever they wrote.
 */
export function MasalaQuestionText({ question, fontSize }: { question: MasalaQuestion; fontSize?: number }) {
  if (!/\p{Script=Latin}/u.test(question.text)) return <MasalaWords text={question.text} strong fontSize={fontSize} />;
  return (
    <div dir="ltr" className="px-3 pb-2">
      <p data-masala-question className="text-lg font-semibold leading-relaxed" style={fontSize === undefined ? undefined : { fontSize: fontSize * 0.85 }}>
        <BidiText>{question.text}</BidiText>
      </p>
      {question.from === 'model' && <p className="mt-1 text-xs text-muted">Question by Gemini</p>}
    </div>
  );
}

/**
 * The owner's own wording, in the system's one-line prompt, as a note on a
 * passage is written. Null when nothing was changed. Never asked for: it is a
 * button the owner looks for.
 */
export async function promptForQuestion(storage: StorageAdapter, card: Pick<MasalaCard, 'id' | 'question'>): Promise<MasalaQuestion | null> {
  const text = window.prompt('Question for this masʾala:', card.question.text)?.trim();
  if (!text || text === card.question.text) return null;
  return editQuestion(storage, card.id, text);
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
