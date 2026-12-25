import { memo, useState } from 'react';
import { useApp } from '../../app/AppContext';
import type { ParagraphNote } from '../../retrieval/matnNotes';
import type { MatnSharhActions, SharhLine } from './useMatnSharh';

// Under an open paragraph of a matn, after its quick translation: what its
// sharḥ has on it (docs/plans/matn-sharh.md, PR 6). One closed line for
// several notes, the preview itself for a single one. A preview opens the
// sharḥ at that note.
//
// Inside the block's row and outside its paragraph, as the quick translation
// is, so none of its Arabic is counted into a block offset. A note the matcher
// was unsure of says so; choosing its place is PR 7.

const count = (notes: number) => `${notes} ${notes === 1 ? 'note' : 'notes'}`;

export const MatnSharhView = memo(function MatnSharhView({
  blockId,
  line,
  actions,
}: {
  /** The matn's paragraph. */
  blockId: string;
  line: SharhLine;
  actions: MatnSharhActions;
}) {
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
  if (line.kind === 'next') {
    const next = line.blockId;
    if (next === null) return said('No note of its own');
    return (
      <div dir="ltr" data-matn-sharh={blockId} className={box}>
        <button
          type="button"
          onClick={() => actions.open(blockId, next)}
          className="min-h-11 w-full px-3 py-2 text-left text-muted hover:bg-parchment"
        >
          No note of its own · <span className="text-accent">see the next note</span>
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
      {!single && unsure > 0 && ` · ${unsure} not sure`}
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
              <Preview note={note} actions={actions} onOpen={() => actions.open(blockId, note.blockId)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
});

function Preview({ note, actions, onOpen }: { note: ParagraphNote; actions: MatnSharhActions; onOpen: () => void }) {
  const { settings } = useApp();
  const preview = actions.preview(note.blockId);
  const arabicFont = { fontFamily: `'${settings.fontFamily}', 'Amiri', serif` };
  return (
    <button type="button" data-sharh-note={note.blockId} onClick={onOpen} className="block w-full px-3 py-2 hover:bg-parchment">
      {(note.unsure || (preview && preview.pages > 1)) && (
        <span className="flex items-center gap-2 text-left text-xs text-muted">
          {note.unsure && (
            <span className="rounded border border-notice-edge bg-notice px-1.5 text-notice-ink">
              {note.words === null ? 'Not sure it is about this paragraph' : 'Not sure'}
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
      {preview && (
        <span dir="rtl" lang="ar" style={arabicFont} className="arabic line-clamp-2 text-right text-base leading-loose text-muted">
          {preview.text}
        </span>
      )}
    </button>
  );
}
