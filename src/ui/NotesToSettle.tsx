import { useEffect, useState } from 'react';
import { useApp } from '../app/AppContext';
import { noteStanding } from '../retrieval/matnChoices';
import { answerNote, readBook } from '../retrieval/matnLinking';
import { notePreviews } from '../retrieval/matnNotes';
import { noteQuestions } from '../retrieval/matnPlaces';
import type { MatnSharhBook } from '../retrieval/matnSharh';
import type { Book, MatchedNote, MatnSharhLink } from '../types';
import { Button, Spinner } from './kit';
import { NotePlaces } from './NotePlaces';

// On the Library's Sharh page (docs/plans/matn-sharh.md, PR 7): the notes the
// matcher was not sure of, to settle one after the other, and those the owner
// has settled, to change. A note answered "None of these" stands under no
// paragraph, so this is the only place it can be changed later.
//
// Both lists are closed at first, and the two books are read only when one is
// opened: the page itself needs neither.

/** Rows shown at first, and added by "Show more": a wrong sharḥ can leave thousands. */
const ROWS = 50;

interface Texts {
  books: { matn: MatnSharhBook; sharh: MatnSharhBook };
  preview: ReturnType<typeof notePreviews>;
  ask: ReturnType<typeof noteQuestions>;
}

export function NotesToSettle({
  link,
  matn,
  sharh,
  onLink,
}: {
  link: MatnSharhLink;
  matn: Book;
  sharh: Book;
  onLink: (link: MatnSharhLink) => void;
}) {
  const { storage } = useApp();
  const [open, setOpen] = useState<'unsure' | 'settled' | null>(null);
  const [texts, setTexts] = useState<Texts | 'failed' | null>(null);
  const wanted = open !== null;
  // A phrase goes with its passage and has no question of its own.
  const notes = link.result.kind === 'matched' ? link.result.notes.filter((note) => !note.within) : [];

  useEffect(() => {
    if (!wanted) return;
    let left = false;
    Promise.all([readBook(storage, matn), readBook(storage, sharh)]).then(
      ([matnBook, sharhBook]) => {
        if (left) return;
        setTexts({
          books: { matn: matnBook, sharh: sharhBook },
          preview: notePreviews(sharhBook, notes),
          ask: noteQuestions(matnBook, sharhBook),
        });
      },
      () => !left && setTexts('failed'),
    );
    return () => {
      left = true;
    };
    // An answer changes the link and not its notes: nothing is read again for it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, storage, matn, sharh]);

  const standing = new Map(notes.map((note) => [note.blockId, noteStanding(note, link.choices)]));
  const groups = {
    unsure: notes.filter((note) => standing.get(note.blockId) === 'unsure'),
    settled: notes.filter((note) => typeof standing.get(note.blockId) === 'object'),
  };
  if (groups.unsure.length + groups.settled.length === 0) return null;

  const group = (name: 'unsure' | 'settled', label: string) =>
    groups[name].length > 0 && (
      <section aria-label={label} className="mb-3 overflow-hidden rounded-md border border-rule bg-surface">
        <button
          type="button"
          aria-expanded={open === name}
          onClick={() => setOpen(open === name ? null : name)}
          className="flex min-h-11 w-full items-center justify-between px-3 py-2 text-left text-sm font-medium hover:bg-parchment"
        >
          <span>{label}</span>
          <span aria-hidden>{open === name ? '▾' : '▸'}</span>
        </button>
        {open === name &&
          (texts === null ? (
            <p className="border-t border-rule px-3 py-2">
              <Spinner label="Reading the notes…" />
            </p>
          ) : texts === 'failed' ? (
            <p className="border-t border-rule px-3 py-2 text-sm text-danger-text">The notes could not be read. Open this page again.</p>
          ) : (
            <Notes key={name} notes={groups[name]} link={link} texts={texts} onLink={onLink} />
          ))}
      </section>
    );

  const counted = (count: number) => `${count.toLocaleString()} ${count === 1 ? 'note' : 'notes'}`;
  return (
    <div className="mb-6">
      {group('unsure', `${counted(groups.unsure.length)} not sure: choose the place`)}
      {group('settled', `${counted(groups.settled.length)} settled by you`)}
    </div>
  );
}

function Notes({
  notes,
  link,
  texts,
  onLink,
}: {
  notes: MatchedNote[];
  link: MatnSharhLink;
  texts: Texts;
  onLink: (link: MatnSharhLink) => void;
}) {
  const { storage, settings } = useApp();
  const [asking, setAsking] = useState<string | null>(null);
  const [rows, setRows] = useState(ROWS);
  return (
    <>
      <ul>
        {notes.slice(0, rows).map(({ blockId }) => {
          const question = asking === blockId ? texts.ask(link, blockId) : null;
          return (
            <li key={blockId} data-settle={blockId} className="border-t border-rule">
              <button
                type="button"
                aria-expanded={asking === blockId}
                onClick={() => setAsking(asking === blockId ? null : blockId)}
                className="block min-h-11 w-full px-3 py-2 hover:bg-parchment"
              >
                {question ? (
                  <span className="block text-left text-sm text-accent">Close</span>
                ) : (
                  <span
                    dir="rtl"
                    lang="ar"
                    style={{ fontFamily: `'${settings.fontFamily}', 'Amiri', serif` }}
                    className="arabic line-clamp-1 text-right text-base leading-loose"
                  >
                    {texts.preview(blockId)?.text}
                  </span>
                )}
              </button>
              {question && (
                <NotePlaces
                  question={question}
                  onAnswer={async (answer) => {
                    onLink(await answerNote(storage, link, texts.books, blockId, answer));
                    setAsking(null);
                  }}
                />
              )}
            </li>
          );
        })}
      </ul>
      {notes.length > rows && (
        <div className="border-t border-rule p-3">
          <Button onClick={() => setRows(rows + ROWS)}>Show more</Button>
        </div>
      )}
    </>
  );
}
