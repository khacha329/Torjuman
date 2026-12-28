import { useState } from 'react';
import { useApp } from '../app/AppContext';
import type { NoteQuestion } from '../retrieval/matnPlaces';
import type { MatnSharhAnswer } from '../types';

// The question about a note of the sharḥ the matcher was not sure of
// (docs/plans/matn-sharh.md, PR 7): the note, up to three places of the matn it
// may be about, and "None of these". The same in the reader, under a paragraph,
// and on the Library's Sharh page.
//
// Everything needed to answer is on it: the note's text, and for each place the
// words the note would explain, in bold, with the matn either side of them.

const choice = 'block min-h-11 w-full rounded-md border px-3 py-2 disabled:opacity-40';
const plain = 'border-rule bg-surface hover:bg-parchment';
const picked = 'border-accent bg-parchment';

export function NotePlaces({
  question,
  onAnswer,
}: {
  question: NoteQuestion;
  /** Stores the answer; rejected, the message says why. */
  onAnswer: (answer: MatnSharhAnswer) => Promise<void>;
}) {
  const { settings } = useApp();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const arabicFont = { fontFamily: `'${settings.fontFamily}', 'Amiri', serif` };
  const { note, places, chosen, none } = question;

  const give = async (answer: MatnSharhAnswer) => {
    setBusy(true);
    setFailed(null);
    try {
      await onAnswer(answer);
    } catch (cause) {
      setFailed(`Could not save: ${cause instanceof Error ? cause.message : String(cause)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div dir="ltr" data-note-places className="border-t border-rule bg-parchment/40 px-3 py-3 text-sm">
      <p className="text-xs font-medium text-muted">The note</p>
      <p dir="rtl" lang="ar" style={arabicFont} className="arabic max-h-48 overflow-y-auto text-right text-base leading-loose">
        {note}
      </p>
      <p className="mt-3 mb-2 text-xs font-medium text-muted">
        {places.length > 0 ? 'Which words of the matn is it about? Tap the place.' : 'No place in the matn can be suggested.'}
      </p>
      <div className="flex flex-col gap-2">
        {places.map(({ place, from, before, words, after }, index) => (
          <button
            key={`${place.blockId}:${place.word}`}
            type="button"
            disabled={busy}
            aria-pressed={chosen === index}
            onClick={() => void give({ kind: 'place', place, ...(from && { from }) })}
            className={`${choice} ${chosen === index ? picked : plain}`}
          >
            <span dir="rtl" lang="ar" style={arabicFont} className="arabic block text-right text-base leading-loose text-muted">
              {before} <span className="font-semibold text-ink">{words}</span> {after}
            </span>
          </button>
        ))}
        <button
          type="button"
          disabled={busy}
          aria-pressed={chosen === 'none'}
          onClick={() => void give(none)}
          className={`${choice} text-left ${chosen === 'none' ? picked : plain}`}
        >
          None of these
        </button>
        {chosen !== null && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void give({ kind: 'open' })}
            className={`${choice} border-transparent text-left text-accent hover:bg-parchment`}
          >
            Take my choice back
          </button>
        )}
      </div>
      {failed && (
        <p role="alert" className="mt-2 text-danger-text">
          {failed}
        </p>
      )}
    </div>
  );
}
