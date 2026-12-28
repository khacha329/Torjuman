import { memo, useRef, useState } from 'react';
import { useApp } from '../../app/AppContext';
import type { ParagraphNote } from '../../retrieval/matnNotes';
import type { MatnSharhAnswer } from '../../types';
import { NotePlaces } from '../NotePlaces';
import type { MatnSharhActions, SharhLine } from './useMatnSharh';

// Under an open paragraph of a matn, after its quick translation: what its
// sharḥ has on it (docs/plans/matn-sharh.md, PR 6). One closed line for
// several notes, the preview itself for a single one. A preview opens the
// sharḥ at that note.
//
// Inside the block's row and outside its paragraph, as the quick translation
// is, so none of its Arabic is counted into a block offset. A note the matcher
// was unsure of says so, and asks for its place when tapped to (PR 7); in a
// shared matn and sharḥ it only says so.
//
// A sharḥ that quotes its matn has passages (docs/plans/sharh-layouts.md): one
// is a note here, with the phrases explained inside it one more tap away. Until
// the owner has said whether such a sharḥ is matched right, a paragraph with
// notes says "Not checked yet"; called wrong, every note is not sure.

const count = (notes: number) => `${notes} ${notes === 1 ? 'note' : 'notes'}`;

interface Props {
  /** The matn's paragraph. */
  blockId: string;
  line: SharhLine;
  actions: MatnSharhActions;
}

/** A note that left this paragraph by the owner's answer, and the way to have it back. */
interface Gone {
  undo: () => Promise<void>;
  said: string;
}

export const MatnSharhView = memo(function MatnSharhView(props: Props) {
  const { blockId, actions } = props;
  const [gone, setGone] = useState<Gone | null>(null);
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const answer = async (noteBlockId: string, given: MatnSharhAnswer) => {
    const { stays, undo } = await actions.answer(blockId, noteBlockId, given);
    setFailed(false);
    setGone(stays ? null : { undo, said: given.kind === 'none' ? 'Note set aside' : 'Note moved to another paragraph' });
    // The question was tall, and it has closed: what is said of the answer, or
    // the note where it stands, would be above the screen.
    const show = () => {
      const top = box.current?.getBoundingClientRect().top;
      if (top !== undefined && (top < 120 || top > window.innerHeight - 120)) box.current?.scrollIntoView({ block: 'center' });
    };
    requestAnimationFrame(show);
    // Again once the list has measured the shorter row, which can move the page.
    setTimeout(show, 200);
  };
  return (
    <div ref={box}>
      {/* It is no longer in the list, so the way to change it is said here;
          later, on the Library's Sharh page. */}
      {gone && (
        <div dir="ltr" data-note-gone className="ltr-isolate mt-1 mb-2 flex items-center justify-between rounded-md border border-rule bg-surface/80 pl-3 text-sm text-muted">
          <span role="status">{failed ? 'Could not undo. Open the book again.' : gone.said}</span>
          <button
            type="button"
            onClick={() => {
              gone.undo().then(() => setGone(null), () => setFailed(true));
            }}
            className="min-h-11 px-4 text-accent hover:bg-parchment"
          >
            Undo
          </button>
        </div>
      )}
      <Lines {...props} onAnswer={answer} />
    </div>
  );
});

function Lines({ blockId, line, actions, onAnswer }: Props & { onAnswer: (noteBlockId: string, given: MatnSharhAnswer) => Promise<void> }) {
  const [listOpen, setListOpen] = useState(actions.returned === blockId);
  const box = 'ltr-isolate mt-1 mb-4 overflow-hidden rounded-md border border-rule bg-surface/80 text-sm shadow-sm';
  const said = (text: string) => (
    <p dir="ltr" data-matn-sharh={blockId} className={`${box} px-3 py-2 text-muted`}>
      {text}
    </p>
  );

  if (line.kind === 'checking') return said('Sharh · checking the matches…');
  if (line.kind === 'problem') return said(`Sharh · ${line.message}`);
  if (line.kind === 'absent') return said('Not found in the sharh');
  if (line.kind === 'next' || line.kind === 'missed') {
    const next = line.blockId;
    const none = line.kind === 'missed' ? 'No note found' : 'No note of its own';
    if (next === null) return said(none);
    return (
      <div dir="ltr" data-matn-sharh={blockId} className={box}>
        <button
          type="button"
          onClick={() => actions.open(blockId, next)}
          className="min-h-11 w-full px-3 py-2 text-left text-muted hover:bg-parchment"
        >
          {none} · <span className="text-accent">see the next note</span>
        </button>
      </div>
    );
  }

  const { notes } = line;
  const unsure = notes.filter((note) => note.unsure).length;
  const single = notes.length === 1;
  const title = (
    <>
      <span className="font-medium text-ink">Sharh</span> · {count(notes.length)}
      {!single && unsure > 0 && ` · ${unsure} not ${actions.asks ? 'sure' : 'certain'}`}
      {actions.unchecked && ' · Not checked yet'}
    </>
  );
  return (
    <div dir="ltr" data-matn-sharh={blockId} className={box}>
      {single ? (
        <p className="px-3 pt-2 text-muted">{title}</p>
      ) : (
        <button
          type="button"
          aria-expanded={listOpen}
          onClick={() => setListOpen(!listOpen)}
          className="flex min-h-11 w-full items-center justify-between px-3 py-2 text-left text-muted hover:bg-parchment"
        >
          <span>{title}</span>
          <span aria-hidden>{listOpen ? '▾' : '▸'}</span>
        </button>
      )}
      {(single || listOpen) && (
        <ul className={single ? '' : 'border-t border-rule'}>
          {notes.map((note) => (
            <li key={note.blockId} className="border-rule not-first:border-t">
              <Note
                note={note}
                actions={actions}
                phrasesWereOpen={actions.returned === blockId && actions.returnedPassage === note.blockId}
                onOpen={(at, phrasesOpen) => actions.open(blockId, at, phrasesOpen ? note.blockId : undefined)}
                onAnswer={(given) => onAnswer(note.blockId, given)}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * A note's preview; and under it, for one that is not sure or that the owner
 * placed, the way to its question, which takes the preview's place: it shows
 * the same note, and more of it.
 */
function Note({
  note,
  actions,
  phrasesWereOpen,
  onOpen,
  onAnswer,
}: {
  note: ParagraphNote;
  actions: MatnSharhActions;
  /** Back came to this paragraph, which was left with this note's phrases open. */
  phrasesWereOpen: boolean;
  /** Opens the sharḥ at the note, or at a phrase inside it; Back finds the phrases as they stood. */
  onOpen: (at: string, phrasesOpen: boolean) => void;
  onAnswer: (given: MatnSharhAnswer) => Promise<void>;
}) {
  const [asking, setAsking] = useState(false);
  const [phrasesOpen, setPhrasesOpen] = useState(phrasesWereOpen);
  const phrases = note.phrases ?? [];
  const question = asking ? actions.question(note.blockId) : null;
  return (
    <>
      {!question && <Preview note={note} actions={actions} onOpen={() => onOpen(note.blockId, phrasesOpen)} />}
      {!question && phrases.length > 0 && (
        <button
          type="button"
          aria-expanded={phrasesOpen}
          onClick={() => setPhrasesOpen(!phrasesOpen)}
          className="flex min-h-11 w-full items-center justify-between px-3 py-2 text-left text-accent hover:bg-parchment"
        >
          <span>{phrases.length === 1 ? '1 phrase explained' : `${phrases.length} phrases explained`}</span>
          <span aria-hidden>{phrasesOpen ? '▾' : '▸'}</span>
        </button>
      )}
      {!question && phrasesOpen && (
        <ul data-sharh-phrases={note.blockId} className="mr-3 mb-2 border-r-2 border-rule">
          {phrases.map((phrase) => (
            <li key={phrase.blockId} className="border-rule not-first:border-t">
              <Preview note={phrase} actions={actions} onOpen={() => onOpen(phrase.blockId, true)} />
            </li>
          ))}
        </ul>
      )}
      {actions.asks && (note.unsure || note.chosen) && (
        <button
          type="button"
          aria-expanded={asking}
          onClick={() => setAsking(!asking)}
          className="min-h-11 w-full px-3 py-2 text-left text-muted hover:bg-parchment"
        >
          {note.chosen && 'Placed by you · '}
          <span className="text-accent">{asking ? 'Close' : note.chosen ? 'change' : 'Choose its place'}</span>
        </button>
      )}
      {question && (
        <NotePlaces
          question={question}
          onAnswer={async (given) => {
            await onAnswer(given);
            setAsking(false);
          }}
        />
      )}
    </>
  );
}

function Preview({
  note,
  actions,
  onOpen,
}: {
  note: Pick<ParagraphNote, 'blockId' | 'words'> & { unsure?: boolean };
  actions: MatnSharhActions;
  onOpen: () => void;
}) {
  const { settings } = useApp();
  const preview = actions.preview(note.blockId);
  const arabicFont = { fontFamily: `'${settings.fontFamily}', 'Amiri', serif` };
  return (
    <button type="button" data-sharh-note={note.blockId} onClick={onOpen} className="block w-full px-3 py-2 hover:bg-parchment">
      {(note.unsure || (preview && preview.pages > 1)) && (
        <span className="flex items-center gap-2 text-left text-xs text-muted">
          {note.unsure && (
            <span className="rounded border border-notice-edge bg-notice px-1.5 text-notice-ink">
              {!actions.asks ? 'Place not certain' : note.words === null ? 'Not sure it is about this paragraph' : 'Not sure'}
            </span>
          )}
          {preview && preview.pages > 1 && <span>{preview.pages} pages</span>}
        </span>
      )}
      {note.words && (
        <span dir="rtl" lang="ar" style={arabicFont} className="arabic block text-right text-base leading-loose font-semibold">
          {note.words}
        </span>
      )}
      {preview && preview.text !== '' && (
        <span dir="rtl" lang="ar" style={arabicFont} className="arabic line-clamp-2 text-right text-base leading-loose text-muted">
          {preview.text}
        </span>
      )}
    </button>
  );
}
