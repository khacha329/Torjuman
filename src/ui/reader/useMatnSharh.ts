import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../../app/AppContext';
import { navigate } from '../../app/router';
import { refreshLink } from '../../retrieval/matnLinking';
import { headingIds } from '../../retrieval/matnMatches';
import { notePreviews, notesByParagraph, type NotePreview, type ParagraphNotes } from '../../retrieval/matnNotes';
import type { Block, Book } from '../../types';
import { rememberReturn } from './returnPlace';

// Reading mode: what the sharḥ linked to this matn has on each paragraph
// (docs/plans/matn-sharh.md, PR 6). From the two books on the tablet alone: no
// network, no key, and no wait for a translation.
//
// The stored matches are checked against both books once per open, before any
// is shown (`refreshLink`), in a worker. Until then, and when they cannot be
// shown, an open paragraph says so. A matn with no linked sharḥ shows nothing.

export type SharhLine = { kind: 'checking' } | { kind: 'problem'; message: string } | ParagraphNotes;

/** What a row's sharḥ line can do. One object while the matches stay the same, so rows skip rendering. */
export interface MatnSharhActions {
  preview: (noteBlockId: string) => NotePreview | null;
  /** Opens the sharḥ at a note; Back returns to paragraph `from`. */
  open: (from: string, noteBlockId: string) => void;
  /** The paragraph Back returned to: its list is open, as it was left. */
  returned: string | undefined;
}

type State =
  | Extract<SharhLine, { kind: 'checking' | 'problem' }>
  | { kind: 'ready'; sharhId: string; paragraphs: Map<string, ParagraphNotes>; preview: MatnSharhActions['preview'] };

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
  /** Reading mode, and not a shared chapter. */
  wanted: boolean;
  returned: string | undefined;
}) {
  const { storage } = useApp();
  const [state, setState] = useState<State | null>(null);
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
      const fresh = await refreshLink(storage, link, book, sharh, abort.signal);
      if (!fresh.active) return null;
      if (fresh.result.kind !== 'matched') return problem('it can no longer be matched. See Sharh in the book’s Library menu.');
      const [text, pages] = await Promise.all([storage.listBlocks(sharh.id), storage.listPageMeta(sharh.id)]);
      return {
        kind: 'ready',
        sharhId: sharh.id,
        paragraphs: notesByParagraph(fresh, blocks),
        preview: notePreviews(
          {
            blocks: text,
            pages: pages.map(({ pageIndex, volume, printPage }) => ({ id: `${sharh.id}:p${pageIndex}`, volume, printPage })),
          },
          fresh.result.notes.map((note) => note.blockId),
        ),
      };
    };
    load().then(
      (next) => {
        if (!abort.signal.aborted) setState(next);
      },
      (cause: unknown) => {
        if (abort.signal.aborted) return;
        console.warn('The matches with the sharḥ could not be checked', cause);
        setState(problem('its matches could not be checked. Open the book again to retry.'));
      },
    );
    return () => abort.abort();
  }, [storage, book, blocks, wanted, settled]);

  const linked = state !== null;
  const headings = useMemo(() => (linked ? headingIds(blocks) : null), [linked, blocks]);

  const lineFor = useCallback(
    (blockId: string): SharhLine | undefined => {
      if (!state || headings?.has(blockId)) return undefined;
      return state.kind === 'ready' ? state.paragraphs.get(blockId) : state;
    },
    [state, headings],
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
    if (state.kind !== 'ready') return { preview: () => null, open: () => undefined, returned };
    return {
      preview: state.preview,
      open: (from, noteBlockId) => {
        rememberReturn(from);
        navigate({ name: 'reader', bookId: state.sharhId, blockId: noteBlockId });
      },
      returned,
    };
  }, [state, returned]);

  return { shows, linesFor, actions };
}
