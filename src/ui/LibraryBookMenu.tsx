import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Book, LibraryFolder } from '../types';
import { navigate } from '../app/router';
import { ownSource } from '../ingest/rereadContents';
import { madhhabNamesOffer, readMadhhabNames, writeMadhhabNames, type NamesOffer } from '../madhhab/shownNames';
import { RereadContentsStatus } from './RereadContentsStatus';
import type { RereadResult, RereadRunning } from './useRereadContents';

// The menu a book card opens on a long press, or from its ⋯ button: pin, Move
// earlier / Move later, the folder it is filed in, its sharḥ (a page of its
// own, SharhScreen.tsx), the madhhab names' switch, and Re-read contents
// (reference-works plan, step 3). Earlier and later, not
// up and down: in the Library's grid the next book is as often to the right
// as below. They are the way to reorder without a drag — from a keyboard or a
// screen reader, or where a drag is awkward. A centred panel over a
// backdrop rather than a popover anchored to the card: on the tablet the card
// is under the finger that opened it, and a panel in the middle of the screen
// is never under it, never off the edge in portrait, and closes on a tap
// anywhere outside.
//
// Not in share mode: the Library renders it only for the owner's own books.

export function LibraryBookMenu({
  book,
  pinned,
  folderId,
  folders,
  canMoveEarlier,
  canMoveLater,
  onPin,
  onMove,
  onFile,
  rereading,
  rereadResult,
  rereadBusy,
  onReread,
  onCancelReread,
  onClose,
}: {
  book: Book;
  pinned: boolean;
  /** The folder it is filed in, or null for Unfiled. */
  folderId: string | null;
  folders: readonly LibraryFolder[];
  canMoveEarlier: boolean;
  canMoveLater: boolean;
  onPin: (pinned: boolean) => void;
  onMove: (delta: -1 | 1) => void;
  onFile: (folderId: string | null) => void;
  /** This book's contents being re-read, or null. */
  rereading: RereadRunning | null;
  rereadResult: RereadResult | null;
  /** Any book's contents being re-read: one at a time. */
  rereadBusy: boolean;
  onReread: () => void;
  onCancelReread: () => void;
  onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  // A re-read can take minutes (al-Iṣāba's ≈1,376 branches); a tap beside
  // the panel or Escape must not walk away from it with nothing on screen
  // saying it still runs. Cancel, beside its progress, stops it.
  const close = rereading ? () => {} : onClose;
  // Read through a ref, so the effect below runs once: re-run on each
  // progress tick, it would take the focus back to the panel from Cancel.
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    panel.current?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // A folder that no longer exists reads as Unfiled, as the Library shows it.
  const filedIn = folderId !== null && folders.some((folder) => folder.id === folderId) ? folderId : null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-ink/30 p-4"
      onClick={close}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={`Arrange ${book.title}`}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
        className="max-h-full w-full max-w-sm overflow-auto rounded-lg border border-rule bg-surface p-4 shadow-lg outline-none"
      >
        <p className="arabic mb-3 text-right text-lg leading-snug font-semibold" dir="rtl">
          {book.title}
        </p>

        <div className="flex flex-col gap-1">
          <MenuItem onClick={() => onPin(!pinned)}>{pinned ? 'Unpin' : 'Pin to top'}</MenuItem>
          <MenuItem onClick={() => onMove(-1)} disabled={!canMoveEarlier}>
            Move earlier
          </MenuItem>
          <MenuItem onClick={() => onMove(1)} disabled={!canMoveLater}>
            Move later
          </MenuItem>
        </div>

        <p className="mt-4 mb-1 text-xs font-medium text-muted uppercase">Folder</p>
        <div className="flex flex-col gap-1" role="radiogroup" aria-label="Folder">
          <FolderChoice checked={filedIn === null} onClick={() => onFile(null)}>
            Unfiled
          </FolderChoice>
          {folders.map((folder) => (
            <FolderChoice
              key={folder.id}
              checked={filedIn === folder.id}
              onClick={() => onFile(folder.id)}
            >
              {folder.name}
            </FolderChoice>
          ))}
        </div>
        {pinned && (
          <p className="mt-2 text-xs text-muted">
            A pinned book is shown under Pinned, and goes back to its folder when it is unpinned.
          </p>
        )}

        <p className="mt-4 mb-1 text-xs font-medium text-muted uppercase">Commentary</p>
        <div className="flex flex-col gap-1">
          {/* Leaving the Library cancels a re-read, so not while one runs. */}
          <MenuItem onClick={() => navigate({ name: 'sharh', bookId: book.id })} disabled={rereading !== null}>
            Sharh
          </MenuItem>
        </div>

        <p className="mt-4 mb-1 text-xs font-medium text-muted uppercase">Reading</p>
        <MadhhabNamesSwitch book={book} />

        <p className="mt-4 mb-1 text-xs font-medium text-muted uppercase">Contents</p>
        <div className="flex flex-col gap-1">
          {!rereading && (
            <MenuItem onClick={onReread} disabled={rereadBusy}>
              Re-read contents from {ownSource(book) === 'turath' ? 'turath.io' : 'Shamela'}
            </MenuItem>
          )}
          <div className="px-3">
            <RereadContentsStatus running={rereading} result={rereadResult} onCancel={onCancelReread} />
          </div>
        </div>

        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={rereading !== null}
            className="rounded-md border border-rule bg-surface px-3 py-1.5 text-sm hover:bg-parchment disabled:cursor-not-allowed disabled:opacity-40"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

/** Why a book is not offered the switch, in the reader's words. */
const NOT_OFFERED: Record<Exclude<NamesOffer, 'offered'>, string> = {
  'not-tested': 'So far only for al-Fiqh ʿalā al-Madhāhib al-Arbaʿa (Shamela 9849).',
  'not-from-turath': 'Only for the copy imported from turath.io. This one is from Shamela.',
};

/**
 * "Colour madhhab names", on or off for this book on this tablet
 * (docs/plans/madhhab-colours.md, "The switch"). The menu stays open on a
 * change, so the switch is seen to move. Where the book is not offered it, the
 * switch is off and greyed out, with the reason under it.
 */
function MadhhabNamesSwitch({ book }: { book: Book }) {
  const offer = madhhabNamesOffer(book);
  const [on, setOn] = useState(() => offer === 'offered' && readMadhhabNames(book.id));
  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-describedby={offer === 'offered' ? undefined : 'madhhab-names-reason'}
        disabled={offer !== 'offered'}
        onClick={() => {
          writeMadhhabNames(book.id, !on);
          setOn(!on);
        }}
        className="flex w-full items-center justify-between gap-3 rounded-md px-3 py-2.5 text-left text-sm hover:bg-parchment disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span>Colour madhhab names</span>
        <span className={on ? 'font-medium text-accent' : 'text-muted'}>{on ? 'On' : 'Off'}</span>
      </button>
      {offer !== 'offered' && (
        <p id="madhhab-names-reason" className="px-3 text-xs text-muted">
          {NOT_OFFERED[offer]}
        </p>
      )}
    </>
  );
}

function MenuItem({
  children,
  onClick,
  disabled,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="rounded-md px-3 py-2.5 text-left text-sm hover:bg-parchment disabled:cursor-not-allowed disabled:opacity-40"
    >
      {children}
    </button>
  );
}

function FolderChoice({
  children,
  checked,
  onClick,
}: {
  children: ReactNode;
  checked: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onClick}
      className={`flex items-center gap-2 rounded-md px-3 py-2.5 text-left text-sm hover:bg-parchment ${
        checked ? 'font-medium text-accent' : ''
      }`}
    >
      <span aria-hidden="true" className="w-4 text-center">
        {checked ? '✓' : ''}
      </span>
      <span className="min-w-0 truncate">{children}</span>
    </button>
  );
}
