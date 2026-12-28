import { useEffect, useRef, useState } from 'react';
import { useApp } from '../../app/AppContext';
import type { Block, MasalaCard, MasalaParagraph } from '../../types';
import { Button } from '../kit';
import { AnchoredPanel } from './AnchoredPanel';
import { askedWhen } from './MasalaLine';
import { MasalaQuestionText, MasalaWords, printedPlace, promptForQuestion, SavedWordsNotice } from './MasalaWords';
import type { Masala } from './useMasala';

// The sheet a masʾala is saved from, and the one its card opens in
// (docs/plans/masala-cards.md, PR 2). No text box in either: nothing has to be
// typed. "Edit question" is for an owner who wants to.

const problem = (what: string, cause: unknown) => `${what}: ${cause instanceof Error ? cause.message : String(cause)}`;

export function MasalaSheet({ masala }: { masala: Masala }) {
  const { sheet, shown } = masala;
  if (sheet?.kind === 'new') return <NewMasala key={sheet.block.id} masala={masala} block={sheet.block} anchor={sheet.anchor} />;
  if (sheet && shown) return <SavedMasala key={shown.id} masala={masala} card={shown} anchor={sheet.anchor} />;
  return null;
}

function NewMasala({ masala, block, anchor }: { masala: Masala; block: Block; anchor: HTMLElement }) {
  const [paragraphs, setParagraphs] = useState<MasalaParagraph[]>(() => [masala.paragraphOf(block)]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const added = useRef<string | null>(null);

  // The paragraph just added is what the next tap is about: its role, or "Add next" again.
  useEffect(() => {
    if (added.current === null) return;
    list.current?.querySelector(`[data-masala-paragraph="${added.current}"]`)?.scrollIntoView({ block: 'nearest' });
    added.current = null;
  }, [paragraphs]);

  const first = paragraphs[0];
  const last = paragraphs[paragraphs.length - 1];
  const previous = masala.neighbour(first.blockId, -1);
  const next = masala.neighbour(last.blockId, 1);
  const hasRuling = paragraphs.some((paragraph) => paragraph.role === 'ruling');

  const add = (found: Block, where: 'before' | 'after') => {
    added.current = found.id;
    const paragraph = masala.paragraphOf(found);
    setParagraphs((was) => (where === 'before' ? [paragraph, ...was] : [...was, paragraph]));
  };
  const save = async () => {
    setBusy(true);
    setFailed(null);
    try {
      await masala.save(paragraphs);
      masala.close();
    } catch (cause) {
      setFailed(problem('Could not save', cause));
      setBusy(false);
    }
  };

  return (
    <AnchoredPanel
      anchor={anchor}
      preferSheet
      title={<span className="text-sm font-medium">Save masʾala</span>}
      onClose={masala.close}
      footer={
        <div className="flex min-h-11 flex-wrap items-center justify-end gap-3">
          {failed ? (
            <p role="alert" className="text-sm text-danger-text">
              {failed}
            </p>
          ) : (
            !hasRuling && <p className="text-sm text-muted">Mark one paragraph as the ruling.</p>
          )}
          <button
            type="button"
            disabled={busy || !hasRuling}
            onClick={() => void save()}
            className="min-h-11 rounded-md border border-accent bg-accent px-8 text-sm text-on-solid hover:opacity-90 disabled:opacity-40"
          >
            Save
          </button>
        </div>
      }
    >
      <div className="mx-auto flex max-w-2xl flex-col gap-2 px-3 py-3">
        {previous && <Add onClick={() => add(previous, 'before')}>Add previous</Add>}
        <ul ref={list} className="flex flex-col gap-2">
          {paragraphs.map((paragraph, index) => (
            <li key={paragraph.blockId} data-masala-paragraph={paragraph.blockId} className="rounded-md border border-rule bg-parchment/40">
              <div className="flex items-center gap-2 px-2 pt-2">
                <RoleSwitch
                  role={paragraph.role}
                  onChange={(role) =>
                    setParagraphs((was) => was.map((entry) => (entry.blockId === paragraph.blockId ? { ...entry, role } : entry)))
                  }
                />
                {/* An end only, so that what is left is still one passage; and not the one it was opened on. */}
                {paragraph.blockId !== block.id && (index === 0 || index === paragraphs.length - 1) && (
                  <button
                    type="button"
                    onClick={() => setParagraphs((was) => was.filter((entry) => entry.blockId !== paragraph.blockId))}
                    className="ml-auto min-h-11 rounded-md px-3 text-sm text-muted hover:bg-rule/40"
                  >
                    Remove
                  </button>
                )}
              </div>
              <MasalaWords text={paragraph.text} />
            </li>
          ))}
        </ul>
        {next && <Add onClick={() => add(next, 'after')}>Add next</Add>}
      </div>
    </AnchoredPanel>
  );
}

function SavedMasala({ masala, card, anchor }: { masala: Masala; card: MasalaCard; anchor: HTMLElement }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const place = printedPlace(card);
  const { storage } = useApp();

  const edit = async () => {
    setFailed(null);
    try {
      // The card here is drawn again by `onQuestion`.
      await promptForQuestion(storage, card);
    } catch (cause) {
      setFailed(problem('Could not change the question', cause));
    }
  };
  const remove = async () => {
    setBusy(true);
    setFailed(null);
    try {
      await masala.remove(card.id);
      masala.close();
    } catch (cause) {
      setFailed(problem('Could not delete', cause));
      setBusy(false);
    }
  };

  return (
    <AnchoredPanel
      anchor={anchor}
      preferSheet
      title={
        <>
          <span className="text-sm font-medium">Saved masʾala</span>
          <span className="text-xs text-muted">{askedWhen(card)}</span>
        </>
      }
      onClose={masala.close}
      footer={
        <div className="flex min-h-11 flex-wrap items-center justify-end gap-3">
          {failed && (
            <p role="alert" className="text-sm text-danger-text">
              {failed}
            </p>
          )}
          {asking ? (
            <>
              <p className="text-sm">
                Delete this card{card.answers.length > 0 && ' and its answers'}? The book is not changed.
              </p>
              <Button variant="danger" disabled={busy} onClick={() => void remove()}>
                Delete
              </Button>
              {/* Last, so that it is what stands where "Delete…" did: a double tap deletes nothing. */}
              <Button onClick={() => setAsking(false)}>Keep</Button>
            </>
          ) : (
            <>
              <Button onClick={() => void edit()}>Edit question</Button>
              <Button variant="danger" onClick={() => setAsking(true)}>
                Delete…
              </Button>
            </>
          )}
        </div>
      }
    >
      <div className="mx-auto max-w-2xl px-3 py-3">
        <p className="text-xs font-medium text-muted">Question</p>
        <MasalaQuestionText question={card.question} />
        <ul className="mt-2 flex flex-col gap-2">
          {card.paragraphs.map((paragraph) => {
            const found = masala.placeOf(paragraph);
            return (
              <li key={paragraph.blockId} className="rounded-md border border-rule bg-parchment/40">
                <p className="px-3 pt-2 text-xs font-medium text-muted">{paragraph.role === 'ruling' ? 'Ruling' : 'Evidence'}</p>
                {(!found || found.changed) && <SavedWordsNotice changed={found !== null} />}
                <MasalaWords text={paragraph.text} />
              </li>
            );
          })}
        </ul>
        {place && (
          <p dir="rtl" className="mt-2 text-xs text-muted">
            {place}
          </p>
        )}
      </div>
    </AnchoredPanel>
  );
}

function RoleSwitch({ role, onChange }: { role: MasalaParagraph['role']; onChange: (role: MasalaParagraph['role']) => void }) {
  return (
    <div role="radiogroup" aria-label="What this paragraph is" className="flex rounded-md border border-rule bg-surface">
      {(['ruling', 'evidence'] as const).map((choice) => (
        <button
          key={choice}
          type="button"
          role="radio"
          aria-checked={role === choice}
          onClick={() => onChange(choice)}
          className={`min-h-11 rounded-md px-4 text-sm ${role === choice ? 'bg-accent/15 font-medium text-ink' : 'text-muted'}`}
        >
          {choice === 'ruling' ? 'Ruling' : 'Evidence'}
        </button>
      ))}
    </div>
  );
}

function Add({ onClick, children }: { onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="min-h-11 w-full rounded-md border border-dashed border-rule px-3 text-sm text-accent hover:bg-parchment"
    >
      {children}
    </button>
  );
}
