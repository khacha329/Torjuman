import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../app/AppContext';
import { approvalOf } from '../retrieval/matnChoices';
import { judgeSharh, readBook } from '../retrieval/matnLinking';
import { samplesOf } from '../retrieval/matnMatches';
import { notePreviews, passageWords } from '../retrieval/matnNotes';
import type { Block, Book, MatnSharhLink } from '../types';
import { Button, Spinner } from './kit';

// On the Library's Sharh page, for a sharḥ that quotes its matn
// (docs/plans/sharh-layouts.md, the owner's Q3): ten of its matches, one after
// the other, each to be called right or wrong. Until all are called right its
// notes say "Not checked yet"; one called wrong makes every note "Not sure".
//
// Only the last word is stored, not the ten answers: leaving halfway starts
// again. A word given can be taken back here at any time.

/** Enough of a note to judge it by, and the box scrolls. */
const SHOWN = 700;

export function SharhSamples({
  link,
  blocks,
  sharh,
  onLink,
}: {
  link: MatnSharhLink;
  /** The matn's. */
  blocks: readonly Block[];
  sharh: Book;
  onLink: (link: MatnSharhLink) => void;
}) {
  const { storage, settings } = useApp();
  const said = approvalOf(link);
  const samples = useMemo(() => samplesOf(link), [link]);
  /** Which one is shown; null while closed. */
  const [at, setAt] = useState<number | null>(null);
  const [preview, setPreview] = useState<ReturnType<typeof notePreviews> | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const open = at !== null;

  useEffect(() => {
    if (!open || preview) return;
    let left = false;
    readBook(storage, sharh).then(
      (book) => {
        const notes = link.result.kind === 'matched' ? link.result.notes : [];
        // With the quotation: whether it is these words of the matn is half the question.
        if (!left) setPreview(() => notePreviews(book, notes, { most: SHOWN, quotation: true }));
      },
      () => !left && setFailed('The sharh could not be read. Open this page again.'),
    );
    return () => {
      left = true;
    };
  }, [open, preview, storage, sharh, link]);

  if (said === null) return null;

  const judge = async (verdict: 'right' | 'wrong' | 'open') => {
    setBusy(true);
    setFailed(null);
    try {
      onLink(await judgeSharh(storage, link, verdict));
      setAt(null);
    } catch (cause) {
      setFailed(`Could not save: ${cause instanceof Error ? cause.message : String(cause)}`);
    } finally {
      setBusy(false);
    }
  };

  const sample = at === null ? undefined : samples[at];
  const arabicFont = { fontFamily: `'${settings.fontFamily}', 'Amiri', serif` };
  const passage = 'arabic max-h-48 overflow-y-auto text-right text-base leading-loose';
  return (
    <section aria-label="Check the matches" className="mb-6 rounded-lg border border-rule bg-surface p-4 text-sm">
      {said !== 'unchecked' ? (
        <>
          <p className="font-medium">{said === 'right' ? 'You checked these matches: right' : 'You marked a match wrong'}</p>
          <p className="mt-1 text-muted">
            {said === 'right' ? 'Its notes are shown without a warning.' : 'Every note you have not placed yourself now says “Not sure”.'}
          </p>
          <div className="mt-3">
            <Button onClick={() => void judge('open')} disabled={busy}>
              Check again
            </Button>
          </div>
        </>
      ) : at === null || !sample ? (
        <>
          <p className="font-medium">Not checked yet</p>
          <p className="mt-1 text-muted">
            This sharh is matched by the words it quotes, so its matches need your word once. Look at {samples.length} of
            them, from the whole book. If one is wrong, every note will say “Not sure”.
          </p>
          <div className="mt-3">
            <Button variant="primary" onClick={() => setAt(0)} disabled={samples.length === 0}>
              Check {samples.length} matches
            </Button>
          </div>
        </>
      ) : (
        <div data-sample={sample.blockId}>
          <div className="flex items-center justify-between [&>button]:min-h-11">
            <p className="font-medium">
              Match {at + 1} of {samples.length}
            </p>
            <Button
              variant="ghost"
              onClick={() => {
                setAt(null);
                setFailed(null);
              }}
              disabled={busy}
            >
              Close
            </Button>
          </div>
          <p className="mt-2 text-xs font-medium text-muted">The matn</p>
          <p key={`matn ${at}`} dir="rtl" lang="ar" style={arabicFont} className={`${passage} font-semibold`}>
            {passageWords(sample, blocks)}
          </p>
          <p className="mt-3 text-xs font-medium text-muted">The sharh there</p>
          {preview ? (
            <p key={`sharh ${at}`} dir="rtl" lang="ar" style={arabicFont} className={passage}>
              {preview(sample.blockId)?.text}
            </p>
          ) : (
            !failed && <Spinner label="Reading the sharh…" />
          )}
          <p className="mt-3">Does the sharh explain these words here?</p>
          {/* Apart, and as large as a finger: Wrong is stored at once. */}
          <div className="mt-2 flex flex-wrap gap-4 [&>button]:min-h-11 [&>button]:min-w-24">
            <Button
              variant="primary"
              onClick={() => (at + 1 < samples.length ? setAt(at + 1) : void judge('right'))}
              disabled={busy || !preview}
            >
              Right
            </Button>
            <Button onClick={() => void judge('wrong')} disabled={busy || !preview}>
              Wrong
            </Button>
            {at > 0 && (
              <Button variant="ghost" onClick={() => setAt(at - 1)} disabled={busy}>
                Previous
              </Button>
            )}
          </div>
        </div>
      )}
      {failed && (
        <p role="alert" className="mt-2 text-danger-text">
          {failed}
        </p>
      )}
    </section>
  );
}
