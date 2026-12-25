import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../../app/AppContext';
import { useBookRoute, useSharedPair } from '../../app/sharedPair';
import { answerNote, readBook, refreshLink, restoreChoice } from '../../retrieval/matnLinking';
import { headingIds } from '../../retrieval/matnMatches';
import { notePreviews, notesByParagraph, type NotePreview, type ParagraphNotes } from '../../retrieval/matnNotes';
import { noteQuestions, type NoteQuestion } from '../../retrieval/matnPlaces';
import type { MatnSharhBook } from '../../retrieval/matnSharh';
import type { Block, Book, MatnSharhAnswer, MatnSharhLink } from '../../types';
import { openNote } from './returnPlace';

// Reading mode: what the sharḥ linked to this matn has on each paragraph
// (docs/plans/matn-sharh.md, PR 6). From the two books on the tablet alone: no
// network, no key, and no wait for a translation.
//
// The stored matches are checked against both books once per open, before any
// is shown (`refreshLink`), in a worker. Until then, and when they cannot be
// shown, an open paragraph says so. A matn with no linked sharḥ shows nothing.
//
// In a shared matn and sharḥ the matches are used as the owner sealed them,
// with no check and no matcher: the students see what the owner saw. Nor are
// they asked anything: a note that is not sure only says so.

export type SharhLine = { kind: 'checking' } | { kind: 'problem'; message: string } | ParagraphNotes;

/** What a row's sharḥ line can do. One object while the matches stay the same, so rows skip rendering. */
export interface MatnSharhActions {
  preview: (noteBlockId: string) => NotePreview | null;
  /** Opens the sharḥ at a note; Back returns to paragraph `from`. */
  open: (from: string, noteBlockId: string) => void;
  /** Whether a note's place can be asked about and answered: not in a shared view. */
  asks: boolean;
  /** What to ask about a note that is not sure, or was settled by the owner. */
  question: (noteBlockId: string) => NoteQuestion | null;
  /** Stores the owner's answer, given under paragraph `from`, and shows the note where it now belongs. */
  answer: (from: string, noteBlockId: string, answer: MatnSharhAnswer) => Promise<Answered>;
  /** The paragraph Back returned to: its list is open, as it was left. */
  returned: string | undefined;
}

export interface Answered {
  /** The note is still under the paragraph it was answered from. */
  stays: boolean;
  undo: () => Promise<void>;
}

type State =
  | Extract<SharhLine, { kind: 'checking' | 'problem' }>
  | {
      kind: 'ready';
      link: MatnSharhLink;
      sharhId: string;
      books: { matn: MatnSharhBook; sharh: MatnSharhBook };
      preview: MatnSharhActions['preview'];
      ask: ReturnType<typeof noteQuestions>;
    };

const CHECKING: State = { kind: 'checking' };
const problem = (message: string): State => ({ kind: 'problem', message });

export function useMatnSharh({
  book,
  blocks,
  wanted,
  returned,
}: {
  book: Book | null;
  blocks: Block[];
  /** Reading mode. */
  wanted: boolean;
  returned: string | undefined;
}) {
  const { storage } = useApp();
  const shared = useSharedPair() !== null;
  const routeTo = useBookRoute();
  const [state, setState] = useState<State | null>(null);
  // Looked for, and there is none; `state` is null both then and before.
  const [unlinked, setUnlinked] = useState(false);
  const settled = state !== null && state.kind !== 'checking';

  useEffect(() => {
    // Once per open: switching to Study and back checks nothing again.
    if (!wanted || !book || blocks.length === 0 || settled) return;
    const abort = new AbortController();
    const load = async (): Promise<State | null> => {
      const link = (await storage.listMatnSharhLinks(book.shamelaId)).find((row) => row.active);
      if (!link || abort.signal.aborted) return null;
      setState(CHECKING);
      const sharh = (await storage.listBooks()).find((other) => other.shamelaId === link.sharhShamelaId);
      if (!sharh) return problem('it is not in the library.');
      if (book.importStatus !== 'complete' || sharh.importStatus !== 'complete') {
        return problem('both books must be fully imported.');
      }
      const fresh = shared ? link : await refreshLink(storage, link, book, sharh, abort.signal);
      if (!fresh.active) return null;
      if (fresh.result.kind !== 'matched') return problem('it can no longer be matched. See Sharh in the book’s Library menu.');
      const [matnBook, sharhBook] = await Promise.all([readBook(storage, book), readBook(storage, sharh)]);
      return {
        kind: 'ready',
        link: fresh,
        sharhId: sharh.id,
        books: { matn: matnBook, sharh: sharhBook },
        preview: notePreviews(sharhBook, fresh.result.notes.map((note) => note.blockId)),
        ask: noteQuestions(matnBook, sharhBook),
      };
    };
    load().then(
      (next) => {
        if (abort.signal.aborted) return;
        setState(next);
        setUnlinked(next === null);
      },
      (cause: unknown) => {
        if (abort.signal.aborted) return;
        console.warn('The matches with the sharḥ could not be checked', cause);
        setState(problem('its matches could not be checked. Open the book again to retry.'));
      },
    );
    return () => abort.abort();
  }, [storage, book, blocks, wanted, settled, shared]);

  const linked = state !== null;
  const link = state?.kind === 'ready' ? state.link : null;
  const paragraphs = useMemo(() => (link ? notesByParagraph(link, blocks) : null), [link, blocks]);
  const headings = useMemo(() => (linked ? headingIds(blocks) : null), [linked, blocks]);

  const lineFor = useCallback(
    (blockId: string): SharhLine | undefined => {
      if (!state || headings?.has(blockId)) return undefined;
      return state.kind === 'ready' ? paragraphs?.get(blockId) : state;
    },
    [state, paragraphs, headings],
  );
  const shows = useCallback((block: Block) => lineFor(block.id) !== undefined, [lineFor]);
  const linesFor = useCallback(
    (open: ReadonlySet<string>) =>
      new Map([...open].flatMap((id) => {
        const line = lineFor(id);
        return line ? [[id, line] as const] : [];
      })),
    [lineFor],
  );

  const actions = useMemo<MatnSharhActions | undefined>(() => {
    if (!state) return undefined;
    if (state.kind !== 'ready') return { preview: () => null, open: () => undefined, asks: false, question: () => null, answer: () => Promise.reject(new Error('the sharh is not ready')), returned };
    return {
      preview: state.preview,
      open: (from, noteBlockId) => openNote(from, state.sharhId, routeTo(state.sharhId, noteBlockId)),
      asks: !shared,
      question: (noteBlockId) => state.ask(state.link, noteBlockId),
      answer: async (from, noteBlockId, answer) => {
        // Not over another link's: the book may have been left meanwhile.
        const show = (link: MatnSharhLink) =>
          setState((now) => (now?.kind === 'ready' && now.books === state.books ? { ...now, link } : now));
        const before = state.link.choices.find((choice) => choice.noteBlockId === noteBlockId);
        const link = await answerNote(storage, state.link, state.books, noteBlockId, answer);
        show(link);
        const here = notesByParagraph(link, blocks).get(from);
        return {
          stays: here?.kind === 'notes' && here.notes.some((note) => note.blockId === noteBlockId),
          undo: async () =>
            show(
              before
                ? await restoreChoice(storage, link, before)
                : await answerNote(storage, link, state.books, noteBlockId, { kind: 'open' }),
            ),
        };
      },
      returned,
    };
  }, [state, returned, storage, blocks, shared, routeTo]);

  return { shows, linesFor, actions, linked, unlinked };
}
