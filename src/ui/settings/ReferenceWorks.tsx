import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../app/AppContext';
import { navigate } from '../../app/router';
import { buildRootIndex, MISBAH_SHAMELA_ID } from '../../dictionary/dictionaryService';
import { listBiographyIndexStatuses, type BiographyIndexStatus } from '../../biography/service';
import { ownSource } from '../../ingest/rereadContents';
import type { Book } from '../../types';
import { Button, Spinner, SettingsSection } from '../kit';
import { RereadContentsStatus } from '../RereadContentsStatus';
import { useRereadContents } from '../useRereadContents';

// Consulted works live here rather than in the reading library. Two kinds, and
// the difference matters at lookup time: a dictionary is keyed by root and
// answers "what does this word mean", while a reference work — Fatḥ al-Bārī,
// an-Nawawī's sharḥ — is searched by passage and is what a Sources card quotes.

export function ReferenceWorks() {
  const { storage } = useApp();
  const [books, setBooks] = useState<Book[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  // A biographical work's name index: its count, or why it was refused
  // (FOUND_ISSUES 226). Keyed by book id; only biographical works have one.
  const [nameIndexes, setNameIndexes] = useState<Record<string, BiographyIndexStatus>>({});
  // Which row is working and what it is doing. Removing Fatḥ al-Bārī clears ten
  // stores and can take a few seconds even now that it batches — without a
  // label the button just sits there and the work reads as a dead press.
  const [busy, setBusy] = useState<{ id: string; label: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const all = await storage.listBooks();
    const consulted = all.filter(
      (book) => book.role === 'dictionary' || book.role === 'reference',
    );
    setBooks(consulted);

    const next: Record<string, number> = {};
    for (const book of consulted) {
      if (book.role !== 'dictionary') continue;
      next[book.id] = (await storage.listDictionaryEntries(book.id)).length;
    }
    setCounts(next);

    const statuses = await listBiographyIndexStatuses(storage);
    setNameIndexes(Object.fromEntries(statuses.map((status) => [status.bookId, status])));
  }, [storage]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Re-read contents (reference-works plan, step 3): for a biography stored
  // with too few contents lines, which is why its name index is refused or
  // short; the counts and the name index line are read again once it writes.
  const reread = useRereadContents(refresh);
  // While contents are being re-read nothing else on the list runs: a book
  // removed mid-read would have its new contents written after it (the
  // re-read checks for that too), and an index rebuilt then would be built
  // from the old contents.
  const locked = busy !== null || reread.running !== null;

  const rebuild = async (book: Book) => {
    setBusy({ id: book.id, label: 'Indexing…' });
    setError(null);
    try {
      const total = await buildRootIndex(storage, book);
      setCounts((previous) => ({ ...previous, [book.id]: total }));
    } catch (cause) {
      setError(`Could not rebuild the index: ${(cause as Error).message}`);
    } finally {
      setBusy(null);
    }
  };

  const remove = async (book: Book) => {
    if (!window.confirm(`Remove "${book.title}" and its root index from this device?`)) {
      return;
    }
    setBusy({ id: book.id, label: 'Removing…' });
    setError(null);
    try {
      await storage.deleteBook(book.id);
      await refresh();
    } catch (cause) {
      // A removal that fails silently is indistinguishable from one that is
      // merely slow, and the book stays on the list either way. Say which.
      setError(`Could not remove "${book.title}": ${(cause as Error).message}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <SettingsSection>
      <h2 className="text-base font-semibold">Reference works</h2>
      <p className="mt-0.5 mb-4 text-sm text-muted">
        Dictionaries for looking words up, and commentaries for Sources to quote. Both are
        entirely local — no model call and no network — so they work with the tablet
        offline.
      </p>

      {error && (
        <p className="mb-4 rounded-md border border-danger-edge bg-danger px-3 py-2 text-sm text-danger-text">
          {error}
        </p>
      )}

      {books.length === 0 ? (
        <div className="rounded-md border border-dashed border-rule p-4 text-sm">
          <p className="mb-1 font-medium">No dictionary imported</p>
          <p className="mb-3 text-muted">
            al-Miṣbāḥ al-Munīr fī Gharīb ash-Sharḥ al-Kabīr is concise and oriented to the
            vocabulary of fiqh and ḥadīth, which is the register of these texts. Import it
            with Shamela ID{' '}
            <code className="rounded bg-rule/50 px-1">{MISBAH_SHAMELA_ID}</code> and choose
            "Reference work" on the confirmation screen.
          </p>
          <Button onClick={() => navigate({ name: 'import' })}>Import a dictionary</Button>
        </div>
      ) : (
        <div className="space-y-2">
          {books.map((book) => (
            <div
              key={book.id}
              className="flex flex-wrap items-center gap-3 rounded-md border border-rule px-3 py-2"
            >
              <span className="shrink-0 rounded-full bg-rule/50 px-2 py-0.5 text-[10px]">
                {book.role === 'dictionary' ? 'Dictionary' : 'Reference'}
              </span>
              <span className="arabic min-w-0 flex-1 truncate text-right" dir="rtl" lang="ar">
                {book.title}
              </span>
              <span className="shrink-0 text-[11px] text-muted">
                {book.role === 'dictionary' &&
                  `${(counts[book.id] ?? 0).toLocaleString()} roots · `}
                {book.fetchedPages.toLocaleString()}/{book.totalPages.toLocaleString()} pages
              </span>
              {/* Only a dictionary has a root index to rebuild; a reference
                  work is searched through the ordinary block index. */}
              {book.role === 'dictionary' &&
                (busy?.id === book.id && busy.label === 'Indexing…' ? (
                  <Spinner label="Indexing…" />
                ) : (
                  <Button disabled={locked} onClick={() => void rebuild(book)}>
                    Rebuild index
                  </Button>
                ))}
              {busy?.id === book.id && busy.label === 'Removing…' ? (
                <Spinner label="Removing…" />
              ) : (
                <Button
                  variant="danger"
                  disabled={locked}
                  onClick={() => void remove(book)}
                >
                  Remove
                </Button>
              )}
              {nameIndexes[book.id] && <NameIndexLine status={nameIndexes[book.id]} />}
              <ContentsLine
                book={book}
                reread={reread}
                disabled={busy !== null}
              />
            </div>
          ))}
        </div>
      )}
    </SettingsSection>
  );
}

/**
 * A biographical work's name index, under its row: the entry count, or that
 * there is none and why, in the words the index builder refused it with. A
 * refused work used to look exactly like one that simply had nobody by that
 * name (FOUND_ISSUES 226).
 */
function NameIndexLine({ status }: { status: BiographyIndexStatus }) {
  if (status.entries > 0) {
    return (
      <p className="w-full text-[11px] text-muted">
        Name index: {status.entries.toLocaleString()} entries
      </p>
    );
  }
  if (status.readAsProfiles) {
    return (
      <p className="w-full text-[11px] text-muted">
        No name index, by design: its contents are letter headings, so the Biography lookup
        reads it from its text as narrator profiles instead.
      </p>
    );
  }
  if (status.refusedBecause) {
    return (
      // A notice, not an error: the work is still readable and searchable as
      // an ordinary book; only the name lookup cannot use it.
      <p className="w-full rounded-md border border-notice-edge bg-notice px-2 py-1.5 text-[11px] text-notice-ink">
        No name index: {status.refusedBecause}
      </p>
    );
  }
  return (
    <p className="w-full text-[11px] text-muted">
      Name index: not built yet. It is built the next time a book is opened in the reader.
    </p>
  );
}

/**
 * "Re-read contents" for one row: from the book's own source, and for a
 * book crawled from Shamela a second button that takes turath.io's file
 * instead — one download rather than a request for every collapsed branch
 * (al-Iṣāba's ≈1,376), but the other source's headings (the owner's Q4).
 * Only one runs at a time; the others are disabled meanwhile.
 */
function ContentsLine({
  book,
  reread,
  disabled,
}: {
  book: Book;
  reread: ReturnType<typeof useRereadContents>;
  disabled: boolean;
}) {
  const own = ownSource(book);
  const mine = reread.running?.bookId === book.id;
  const blocked = disabled || reread.running !== null;
  return (
    <div className="flex w-full flex-wrap items-center gap-2">
      {!mine && (
        <>
          <Button disabled={blocked} onClick={() => void reread.start(book, own)}>
            Re-read contents from {own === 'turath' ? 'turath.io' : 'Shamela'}
          </Button>
          {own === 'shamela' && (
            <Button variant="ghost" disabled={blocked} onClick={() => void reread.start(book, 'turath')}>
              From turath.io instead (faster)
            </Button>
          )}
        </>
      )}
      <RereadContentsStatus
        running={mine ? reread.running : null}
        result={reread.result?.bookId === book.id ? reread.result : null}
        onCancel={reread.cancel}
      />
    </div>
  );
}
