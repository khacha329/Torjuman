import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../app/AppContext';
import { navigate } from '../app/router';
import { useReadOnly } from '../app/readOnly';
import type { Book, BookPlacement, LibraryFolder } from '../types';
import {
  arrangeLibrary,
  moveBook,
  placeBook,
  placementOf,
  relocateBook,
  type LibrarySection,
  type SectionKey,
} from '../library/arrangement';
import { newId } from '../lib/id';
import { reviewQueue } from '../masala/review';
import { ownSource } from '../ingest/rereadContents';
import { Button, LinkButton, TopBar } from './kit';
import { useCrawlProgress } from './useCrawlProgress';
import { useCatalogImport } from './useCatalogImport';
import { LibraryBookCard } from './LibraryBookCard';
import { LibraryBookMenu } from './LibraryBookMenu';
import { useRereadContents } from './useRereadContents';
import { FolderNameForm, LibraryFolderHeader, LibrarySectionHeading } from './LibraryFolderHeader';
import { useDropTargets } from './useCardDrag';

// The Library: the reading books, arranged by the owner — Pinned at the top,
// then folders in the order they were made, then Unfiled. The ordering rules
// are library/arrangement.ts; the arrangement itself is stored apart from the
// books, by Shamela ID (see BookPlacement), so replacing a book keeps it.
//
// With no pin and no folder the screen is one grid in the order it has always
// had, newest import first, with no headings. The arranging controls — the
// buttons on each card, its drag and its long-press menu, New folder, and
// each folder's collapse, Rename and Delete — are hidden, not disabled, in
// share mode (app/readOnly.ts says why hidden).
//
// A book is moved by dragging its card (ui/useCardDrag.ts has the gesture),
// or one place at a time by its menu's Move earlier / Move later. Every
// section shown is a drop target, its heading included, so a book can be
// dragged into or out of a folder, Pinned or Unfiled, and onto a collapsed
// folder's heading (the folder's top); the rule for what a drop writes is
// `placeBook`. The scroll box is the one that scrolls at its edges
// while a card is dragged, because the Library scrolls in its own box, not
// the page.

export function LibraryScreen() {
  const { storage, crawler } = useApp();
  const arranging = !useReadOnly();
  const [books, setBooks] = useState<Book[] | null>(null);
  const [placements, setPlacements] = useState<ReadonlyMap<number, BookPlacement>>(new Map());
  const [folders, setFolders] = useState<LibraryFolder[]>([]);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [due, setDue] = useState(0);
  const progress = useCrawlProgress();
  // A catalog import runs at app level now, so it keeps going while you read.
  // This is where it stays visible once you have left the catalog screen —
  // otherwise it would be a crawl hitting Shamela with nothing on screen
  // saying so.
  const batch = useCatalogImport();

  const refresh = useCallback(async () => {
    // Dictionaries and reference works are consulted, not read through, so
    // they stay out of the grid. They live in Settings → Reference works.
    const all = await storage.listBooks();
    setBooks(all.filter((book) => book.role === 'reading' || book.role === undefined));
  }, [storage]);

  const refreshArrangement = useCallback(async () => {
    // A failed read shows the books unarranged rather than no books at all.
    try {
      const [rows, list] = await Promise.all([
        storage.listBookPlacements(),
        storage.listLibraryFolders(),
      ]);
      setPlacements(new Map(rows.map((row) => [row.shamelaId, row])));
      setFolders(list);
    } catch (cause) {
      setError(`Could not read how the library is arranged: ${(cause as Error).message}`);
    }
  }, [storage]);

  useEffect(() => {
    void refresh();
  }, [refresh, progress?.fetchedPages]);

  useEffect(() => {
    void refreshArrangement();
  }, [refreshArrangement]);

  // The masāʾil to ask today. Counted again when the app comes back to the
  // front: a tablet left on the Library overnight has a new day's cards.
  useEffect(() => {
    if (!arranging) return;
    let live = true;
    const count = () => {
      if (document.visibilityState !== 'visible') return;
      storage.listMasalaCards().then(
        (cards) => live && setDue(reviewQueue(cards, Date.now()).ask.length),
        (cause: unknown) => console.warn('The saved masāʾil could not be read', cause),
      );
    };
    count();
    document.addEventListener('visibilitychange', count);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', count);
    };
  }, [storage, arranging]);

  // Stable, because the menu's Escape listener is keyed on it.
  // Re-read contents from the book menu (reference-works plan, step 3; the
  // owner's Q14: any book, since every book fast-imported from a turath file
  // whose headings were lost has none). Its result belongs to the menu it
  // was started from, so it is cleared when that menu closes.
  const reread = useRereadContents();
  const dismissReread = reread.dismiss;
  const closeMenu = useCallback(() => {
    setMenuFor(null);
    dismissReread();
  }, [dismissReread]);

  const sections = useMemo(
    () => (books ? arrangeLibrary(books, placements, folders) : []),
    [books, placements, folders],
  );

  // The books as last rendered, for writes queued before the next render.
  const booksNow = useRef<Book[]>([]);
  booksNow.current = books ?? [];
  const queue = useRef<Promise<void>>(Promise.resolve());

  /**
   * Writes, then reads back, so the screen shows what was stored. One at a
   * time: a second tap lands before the first write has been read back, and
   * computed from what was rendered it would renumber a section from rows
   * that are already out of date — a Move made just after a Pin could write
   * the pin away.
   */
  const arrange = (what: string, write: () => Promise<void>) => {
    const run = async () => {
      setError(null);
      try {
        await write();
      } catch (cause) {
        setError(`Could not ${what}: ${(cause as Error).message}`);
      }
      await refreshArrangement();
    };
    queue.current = queue.current.then(run, run);
    return queue.current;
  };

  /** Placement rows computed from the stores as they are now, not as rendered. */
  const writePlacements = (
    what: string,
    compute: (
      sections: LibrarySection[],
      placements: ReadonlyMap<number, BookPlacement>,
      folders: LibraryFolder[],
    ) => BookPlacement[],
  ) =>
    arrange(what, async () => {
      const [rows, list] = await Promise.all([
        storage.listBookPlacements(),
        storage.listLibraryFolders(),
      ]);
      const current = new Map(rows.map((row) => [row.shamelaId, row]));
      const now = arrangeLibrary(booksNow.current, current, list);
      await storage.putBookPlacements(compute(now, current, list));
    });

  const box = useRef<HTMLDivElement>(null);
  const drop = useDropTargets<SectionKey, Book>({
    box,
    cards: '[data-book-card]',
    onDrop: (book, target) =>
      void writePlacements('move the book', (s, p, f) =>
        placeBook(s, p, f, book, target, Date.now()),
      ),
  });

  const pin = (book: Book, pinned: boolean) =>
    writePlacements(pinned ? 'pin the book' : 'unpin the book', (s, p, f) =>
      relocateBook(s, p, f, book, { pinned }, Date.now()),
    );

  const move = (book: Book, delta: -1 | 1) =>
    writePlacements('move the book', (s, p) => moveBook(s, p, book, delta, Date.now()));

  const file = (book: Book, folderId: string | null) =>
    writePlacements('move the book to that folder', (s, p, f) =>
      relocateBook(s, p, f, book, { folderId }, Date.now()),
    );

  const createFolder = (name: string) =>
    arrange('create the folder', () =>
      storage.putLibraryFolder({ id: newId('folder'), name, collapsed: false, createdAt: Date.now() }),
    );

  /** A folder changed from its stored row, not the rendered one, for the queue's reason. */
  const updateFolder = (what: string, id: string, change: (folder: LibraryFolder) => LibraryFolder) =>
    arrange(what, async () => {
      const stored = (await storage.listLibraryFolders()).find((folder) => folder.id === id);
      if (stored) await storage.putLibraryFolder(change(stored));
    });

  const renameFolder = (folder: LibraryFolder, name: string) =>
    updateFolder('rename the folder', folder.id, (stored) => ({ ...stored, name }));

  const toggleFolder = (folder: LibraryFolder) =>
    updateFolder(folder.collapsed ? 'open the folder' : 'collapse the folder', folder.id, (stored) => ({
      ...stored,
      collapsed: !stored.collapsed,
    }));

  const deleteFolder = async (folder: LibraryFolder, count: number) => {
    const confirmed = window.confirm(
      `Delete the folder "${folder.name}"?\n\n` +
        (count === 0
          ? 'It is empty.'
          : `Its ${count === 1 ? 'one book moves' : `${count} books move`} to Unfiled.`) +
        ' No book is deleted.',
    );
    if (!confirmed) return;
    await arrange('delete the folder', () => storage.deleteLibraryFolder(folder.id));
  };

  const remove = async (book: Book) => {
    // A chapter published from the book outlives it (FOUND_ISSUES 19), which
    // is worth saying before the yes, not discovering after.
    // A failed read only loses the extra sentence; the delete is still asked.
    const published = await storage
      .listShareRecords()
      .then((records) => records.some((record) => record.bookId === book.id || record.pair?.sharhShamelaId === book.shamelaId))
      .catch(() => false);
    const confirmed = window.confirm(
      `Delete "${book.title}"?\n\nThis removes the imported text, and any translation cards anchored to it, from this device. It cannot be undone.` +
        (published
          ? '\n\nChapters you published from it keep working for anyone with the link, and stay under Settings → Data → Published chapters.'
          : ''),
    );
    if (!confirmed) return;
    // A large book takes long enough to clear that an unchanged card reads as a
    // dead press. Say the row is going, and say so if it did not.
    setDeleting(book.id);
    setError(null);
    try {
      await storage.deleteBook(book.id);
      await refresh();
    } catch (cause) {
      setError(`Could not delete "${book.title}": ${(cause as Error).message}`);
    } finally {
      setDeleting(null);
    }
  };

  const resume = async (book: Book) => {
    // Books import one at a time; `start` would return 'busy' and do nothing
    // (FOUND_ISSUES 142). Say so instead of opening a screen for another book.
    if (crawler.isRunning) {
      setError(
        `Another book is importing now, and books import one at a time. Resume "${book.title}" when it finishes or is paused.`,
      );
      return;
    }
    navigate({ name: 'import' });
    void crawler.start(book.id);
  };

  const pinnedSection = sections.find((section) => section.key === 'pinned');
  const unfiledSection = sections.find((section) => section.key === 'unfiled');
  const hasPins = (pinnedSection?.books.length ?? 0) > 0;
  const hasFolders = folders.length > 0;
  const menuBook = menuFor ? books?.find((book) => book.id === menuFor) : undefined;
  const menuSection = menuBook
    ? sections.find((section) => section.books.some((book) => book.id === menuBook.id))
    : undefined;

  const grid = (section: LibrarySection) => (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {section.books.map((book) => {
        const isCrawling = progress?.bookId === book.id && progress.status === 'running';
        const placement = placementOf(placements, book.shamelaId);
        return (
          <LibraryBookCard
            key={book.id}
            book={book}
            isCrawling={isCrawling}
            deleting={deleting === book.id}
            anyDeleting={deleting !== null}
            onDelete={() => void remove(book)}
            onResume={() => void resume(book)}
            arranging={arranging}
            pinned={placement.pinned}
            onPin={() => void pin(book, !placement.pinned)}
            onOpenMenu={() => setMenuFor(book.id)}
            drag={drop.events(book)}
          />
        );
      })}
    </div>
  );

  return (
    <div dir="ltr" className="ltr-isolate flex h-full flex-col">
      <TopBar title="Library" subtitle="Shamela reader & translation study tool">
        {due > 0 && <LinkButton to={{ name: 'review' }}>Review · {due}</LinkButton>}
        <LinkButton to={{ name: 'settings' }} variant="ghost">
          Settings
        </LinkButton>
        <LinkButton to={{ name: 'import' }} variant="primary">
          Add book
        </LinkButton>
      </TopBar>

      <div ref={box} className="flex-1 overflow-auto p-6">
        {batch.running && (
          <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-accent/40 bg-accent/5 px-3 py-2 text-xs">
            <span className="font-medium">
              Importing from the catalog — {batch.doneCount} of {batch.rows.length} done
            </span>
            {batch.rows.find((row) => row.status === 'importing') && (
              <span dir="rtl" lang="ar" className="arabic text-[13px]">
                {batch.rows.find((row) => row.status === 'importing')!.entry.title}
              </span>
            )}
            <span className="text-muted">
              {batch.stopping ? 'Stopping after the current page.' : 'Carries on while you read.'}
            </span>
            <span className="ms-auto flex gap-2">
              <LinkButton to={{ name: 'catalog' }}>Show progress</LinkButton>
              <Button onClick={batch.stopNow} disabled={batch.stopping}>
                Stop now
              </Button>
            </span>
          </div>
        )}

        {error && (
          <p className="mb-4 rounded-md border border-danger-edge bg-danger px-3 py-2 text-sm text-danger-text">
            {error}
          </p>
        )}

        {books === null && <p className="text-sm text-muted">Loading…</p>}

        {books?.length === 0 && (
          <div className="mx-auto mt-16 max-w-md text-center">
            <p className="mb-1 text-sm font-medium">No books yet</p>
            <p className="mb-5 text-sm text-muted">
              Start from the <strong>catalog</strong> — a short list of recommended works
              with their Shamela IDs already looked up — or add one directly by pasting its
              Shamela URL or ID.
            </p>
            <div className="mb-3">
              <LinkButton to={{ name: 'catalog' }} variant="primary">
                Browse the catalog
              </LinkButton>
            </div>
            <LinkButton to={{ name: 'import' }}>Add a book by ID</LinkButton>
          </div>
        )}

        {arranging && books !== null && books.length > 0 && (
          <div className="mb-4">
            {creatingFolder ? (
              <FolderNameForm
                submitLabel="Create folder"
                onSubmit={(name) => {
                  setCreatingFolder(false);
                  void createFolder(name);
                }}
                onCancel={() => setCreatingFolder(false)}
              />
            ) : (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Button onClick={() => setCreatingFolder(true)}>New folder</Button>
                <span className="text-xs text-muted">
                  Drag a book to move it (hold it first on a touchscreen), or tap its ⋯ to pin it or file it in a folder.
                </span>
              </div>
            )}
          </div>
        )}

        {books !== null && books.length > 0 && (
          <div className="flex flex-col gap-6">
            {hasPins && pinnedSection && (
              <section ref={drop.zone('pinned')} aria-label="Pinned">
                <LibrarySectionHeading label="Pinned" count={pinnedSection.books.length} />
                {grid(pinnedSection)}
              </section>
            )}

            {sections
              .filter((section) => section.folder !== null)
              .map((section) => {
                const folder = section.folder!;
                // In share mode a folder cannot be opened again, so it is
                // never shown collapsed there.
                const collapsed = arranging && folder.collapsed;
                return (
                  <section key={section.key} ref={drop.zone(section.key)} aria-label={folder.name}>
                    <LibraryFolderHeader
                      folder={folder}
                      count={section.books.length}
                      arranging={arranging}
                      onToggle={() => void toggleFolder(folder)}
                      onRename={(name) => void renameFolder(folder, name)}
                      onDelete={() => void deleteFolder(folder, section.books.length)}
                    />
                    {!collapsed &&
                      (section.books.length > 0 ? (
                        grid(section)
                      ) : (
                        <p className="text-sm text-muted">
                          No books in this folder yet.
                          {arranging && ' Drag a book here, or tap its ⋯ and choose this folder.'}
                        </p>
                      ))}
                  </section>
                );
              })}

            {unfiledSection && (unfiledSection.books.length > 0 || hasFolders) && (
              <section ref={drop.zone('unfiled')} aria-label={hasFolders ? 'Unfiled' : 'Other books'}>
                {(hasPins || hasFolders) && (
                  <LibrarySectionHeading
                    label={hasFolders ? 'Unfiled' : 'Other books'}
                    count={unfiledSection.books.length}
                  />
                )}
                {unfiledSection.books.length > 0 ? (
                  grid(unfiledSection)
                ) : (
                  <p className="text-sm text-muted">Every book is pinned or in a folder.</p>
                )}
              </section>
            )}
          </div>
        )}
      </div>

      {arranging && menuBook && menuSection && (
        <LibraryBookMenu
          book={menuBook}
          pinned={placementOf(placements, menuBook.shamelaId).pinned}
          folderId={placementOf(placements, menuBook.shamelaId).folderId}
          folders={folders}
          canMoveEarlier={menuSection.books[0]?.id !== menuBook.id}
          canMoveLater={menuSection.books[menuSection.books.length - 1]?.id !== menuBook.id}
          onPin={(pinned) => {
            // The menu closes on a choice, except while its book's contents
            // are being re-read: closed, nothing would show that read's
            // progress or result.
            if (!reread.running) closeMenu();
            void pin(menuBook, pinned);
          }}
          onMove={(delta) => void move(menuBook, delta)}
          onFile={(folderId) => {
            if (!reread.running) closeMenu();
            void file(menuBook, folderId);
          }}
          rereading={reread.running?.bookId === menuBook.id ? reread.running : null}
          rereadResult={reread.result?.bookId === menuBook.id ? reread.result : null}
          rereadBusy={reread.running !== null}
          onReread={() => void reread.start(menuBook, ownSource(menuBook))}
          onCancelReread={reread.cancel}
          onClose={closeMenu}
        />
      )}

      {/* While a card is dragged: the bar where it would land (in the accent,
          an existing token, so check C has no new pair to measure), and a
          copy of its title and author that follows the pointer. Both are
          placed by useDropTargets writing their style on every move. */}
      {drop.dragging && (
        <>
          <div
            ref={drop.bar}
            aria-hidden="true"
            style={{ display: 'none' }}
            className="pointer-events-none fixed z-40 rounded-full bg-accent"
          />
          <div
            ref={drop.ghost}
            aria-hidden="true"
            className="pointer-events-none fixed top-0 left-0 z-50 w-60 rounded-lg border border-accent bg-surface p-3 shadow-lg"
          >
            <p className="arabic truncate text-right text-base leading-snug font-semibold" dir="rtl">
              {drop.dragging.title}
            </p>
            <p className="arabic truncate text-right text-sm text-muted" dir="rtl">
              {drop.dragging.author}
            </p>
          </div>
        </>
      )}
    </div>
  );
}
