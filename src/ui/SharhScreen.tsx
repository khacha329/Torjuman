import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useApp } from '../app/AppContext';
import { hrefFor } from '../app/router';
import type { Block, Book, MatnSharhLink, MatnSharhResult } from '../types';
import { approvalOf, asJudged, quotesItsMatn } from '../retrieval/matnChoices';
import { linkSharh, refreshLink, unlinkSharh } from '../retrieval/matnLinking';
import { suggestSharhs, summarise } from '../retrieval/matnMatches';
import { Button, LinkButton, Spinner, TopBar } from './kit';
import { NotesToSettle } from './NotesToSettle';
import { SharePair } from './SharePair';
import { SharhSamples } from './SharhSamples';

// The "Sharh" page of a matn (docs/plans/matn-sharh.md, PR 5), from the
// Library's book menu: which sharḥ it is linked to, how well the two matched,
// and the paragraphs the sharḥ does not have, each opening the matn at it.
//
// A page and not a panel of the menu: the list can be long, and Android's Back
// must return to it from the paragraph that was opened.
//
// The stored matches are checked against both books every time the page opens,
// before they are shown, and made again if either book has changed
// (`refreshLink`). The matcher runs in a worker, so the page answers meanwhile.

/** Rows shown at first, and added by "Show more": a wrong sharḥ can leave thousands. */
const ROWS = 100;

/**
 * Where the list was left for a paragraph, so that Back returns to that row:
 * how far down the page it stood. Not how far the page was scrolled, since the
 * notes above the list may have been open, and are closed on return.
 */
let leftAt: { bookId: string; blockId: string; top: number; rows: number } | null = null;

const FAILED: Record<Exclude<MatnSharhResult['kind'], 'matched'>, string> = {
  'too-long': 'These books are too long to match in this version.',
  'unsupported-layout': 'This sharh’s layout is not supported yet.',
};

interface Loaded {
  matn: Book;
  blocks: Block[];
  books: Book[];
  /** The Shamela ids of the sharḥs this matn was linked to before. */
  earlier: number[];
}

export function SharhScreen({ bookId }: { bookId: string }) {
  const { storage, settings } = useApp();
  const [loaded, setLoaded] = useState<Loaded | 'missing' | null>(null);
  const [link, setLink] = useState<MatnSharhLink | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [busy, setBusy] = useState<'checking' | 'matching' | 'unlinking' | null>(null);
  /** The check failed: the matches shown may be another text's, and must not be answered on. */
  const [unchecked, setUnchecked] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const running = useRef<AbortController | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState(() => (leftAt?.bookId === bookId ? leftAt.rows : ROWS));

  useEffect(() => {
    const abort = new AbortController();
    running.current = abort;
    const load = async () => {
      const [matn, books, blocks] = await Promise.all([
        storage.getBook(bookId),
        storage.listBooks(),
        storage.listBlocks(bookId),
      ]);
      const links = matn ? await storage.listMatnSharhLinks(matn.shamelaId) : [];
      if (abort.signal.aborted) return;
      if (!matn) {
        setLoaded('missing');
        return;
      }
      const current = links.find((row) => row.active) ?? null;
      setLoaded({ matn, blocks, books, earlier: links.map((row) => row.sharhShamelaId) });
      setLink(current);
      const sharh = current && books.find((book) => book.shamelaId === current.sharhShamelaId);
      if (!current || !sharh || !isWhole(matn) || !isWhole(sharh)) return;
      setBusy('checking');
      const fresh = await refreshLink(storage, current, matn, sharh, abort.signal);
      if (abort.signal.aborted) return;
      setLink(fresh.active ? fresh : null);
      setBusy(null);
    };
    load().catch((cause: unknown) => {
      if (abort.signal.aborted) return;
      setNotice(`Could not check the matches: ${messageOf(cause)}`);
      setUnchecked(true);
      setBusy(null);
    });
    // Leaving the page ends the matcher, whichever of the two started it.
    return () => {
      abort.abort();
      running.current?.abort();
    };
  }, [storage, bookId]);

  const shown = loaded !== null && loaded !== 'missing';
  // Not while the matches are checked: the list is not on the page yet.
  const settled = shown && busy === null;
  useEffect(() => {
    if (!settled) return;
    const left = leftAt;
    if (left?.bookId === bookId) {
      const row = box.current?.querySelector(`[data-not-found="${CSS.escape(left.blockId)}"]`);
      if (row) box.current?.scrollBy(0, row.getBoundingClientRect().top - left.top);
    }
    leftAt = null;
  }, [settled, bookId]);

  if (!shown) {
    return (
      <Page title="Sharh">
        <p className="text-sm text-muted">
          {loaded === 'missing' ? 'This book is no longer in the library.' : (notice ?? 'Loading…')}
        </p>
      </Page>
    );
  }

  const { matn, blocks, books, earlier } = loaded;
  const sharh = link ? books.find((book) => book.shamelaId === link.sharhShamelaId) : undefined;
  const arabicFont = { fontFamily: `'${settings.fontFamily}', 'Amiri', serif` };

  const choose = async (book: Book) => {
    const abort = new AbortController();
    running.current = abort;
    setNotice(null);
    setBusy('matching');
    try {
      const outcome = await linkSharh(storage, matn, book, abort.signal);
      if ('kind' in outcome) {
        setNotice(`${FAILED[outcome.kind]} Nothing was changed.`);
      } else {
        setLink(outcome);
        setUnchecked(false);
        setLoaded({ ...loaded, earlier: [...earlier, book.shamelaId] });
        setChoosing(false);
        setRows(ROWS);
      }
      box.current?.scrollTo(0, 0);
    } catch (cause) {
      if (!abort.signal.aborted) setNotice(`Could not link the sharh: ${messageOf(cause)}`);
    } finally {
      // Cancel aborts too, and must bring the list back; a page that was left ignores it.
      setBusy(null);
    }
  };

  const unlink = async () => {
    if (!link) return;
    setNotice(null);
    setBusy('unlinking');
    try {
      await unlinkSharh(storage, link);
      setLink(null);
      setChoosing(false);
    } catch (cause) {
      setNotice(`Could not unlink the sharh: ${messageOf(cause)}`);
    } finally {
      setBusy(null);
    }
  };

  // Called wrong by the owner, none of its notes counts as matched.
  const judged = link && asJudged(link);
  const summary = judged && summarise(judged, blocks);
  const quoting = link !== null && quotesItsMatn(link.result);
  // Only matches known to be true of both books as they are.
  const shareable =
    link?.result.kind === 'matched' && !quoting && !unchecked && sharh !== undefined && isWhole(matn) && isWhole(sharh);

  return (
    <Page title="Sharh" subtitle={<bdi className="arabic">{matn.title}</bdi>} box={box}>
      {notice && (
        <p role="alert" className="mb-4 rounded-md border border-danger-edge bg-danger px-3 py-2 text-sm text-danger-text">
          {notice}
        </p>
      )}

      {link && (
        <section aria-label="Linked sharh" className="mb-6 rounded-lg border border-rule bg-surface p-4">
          {sharh ? (
            <BookTitle book={sharh} />
          ) : (
            <p className="text-sm">The linked sharh (Shamela {link.sharhShamelaId}) is not in the library.</p>
          )}

          {busy === 'checking' ? (
            <p className="mt-3">
              <Spinner label="Checking the matches…" />
            </p>
          ) : !sharh || !isWhole(sharh) || !isWhole(matn) ? (
            <p className="mt-3 text-sm text-muted">
              Both books must be fully imported. The link is kept, and the matches are checked again when they are.
            </p>
          ) : link.result.kind !== 'matched' ? (
            <p className="mt-3 text-sm font-medium">{FAILED[link.result.kind]}</p>
          ) : (
            summary && (
              <>
                <p className="mt-3 text-sm font-medium">
                  {summary.matched.toLocaleString()} of {counted(summary.notes, 'note')} matched
                </p>
                {summary.unsure > 0 && (
                  <p className="text-sm text-muted">{summary.unsure.toLocaleString()} not sure</p>
                )}
                {summary.withoutNote > 0 && (
                  <p className="text-sm text-muted">
                    {counted(summary.withoutNote, 'paragraph')} printed in the sharh with no note of{' '}
                    {summary.withoutNote === 1 ? 'its' : 'their'} own
                  </p>
                )}
                {quoting && <p className="mt-1 text-sm text-muted">This kind of sharh cannot be shared with students yet.</p>}
                {summary.low && approvalOf(link) !== 'wrong' && (
                  <p className="mt-3 rounded-md border border-notice-edge bg-notice px-3 py-2 text-sm text-notice-ink">
                    Few notes matched. This may not be the sharh of this book.
                  </p>
                )}
              </>
            )
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            <Button onClick={() => setChoosing(!choosing)} disabled={busy !== null}>
              {choosing ? 'Keep this sharh' : 'Replace'}
            </Button>
            <Button onClick={() => void unlink()} disabled={busy !== null}>
              Unlink
            </Button>
            {shareable && (
              <Button onClick={() => setSharing(!sharing)} disabled={busy !== null} aria-expanded={sharing}>
                Share with students
              </Button>
            )}
          </div>
          {sharing && shareable && busy === null && (
            <SharePair
              key={link.sharhShamelaId}
              pair={{ matnShamelaId: link.matnShamelaId, sharhShamelaId: link.sharhShamelaId }}
              stamp={link.updatedAt}
              onClose={() => setSharing(false)}
            />
          )}
        </section>
      )}

      {busy === 'matching' ? (
        <div className="flex items-center gap-4">
          <Spinner label="Matching the two books…" />
          <Button onClick={() => running.current?.abort()}>Cancel</Button>
        </div>
      ) : !link || choosing ? (
        !isWhole(matn) ? (
          <p className="text-sm text-muted">Finish importing this book first, then link its sharh here.</p>
        ) : (
          <Chooser matn={matn} books={books} current={link?.sharhShamelaId} earlier={earlier} disabled={busy !== null} onChoose={choose} />
        )
      ) : (
        busy !== 'checking' &&
        sharh &&
        summary && (
          <>
          {quoting && !unchecked && isWhole(matn) && isWhole(sharh) && (
            <SharhSamples key={JSON.stringify(link.matchedFrom)} link={link} blocks={blocks} sharh={sharh} onLink={setLink} />
          )}
          {!unchecked && isWhole(matn) && isWhole(sharh) && <NotesToSettle key={link.sharhShamelaId} link={asJudged(link)} matn={matn} sharh={sharh} onLink={setLink} />}
          <section aria-label="Paragraphs not found">
            <h2 className="mb-1 text-sm font-semibold">
              {summary.notFound.length > 0
                ? `${counted(summary.notFound.length, 'paragraph')} ${quoting ? 'with no note found' : 'not found in the sharh'}`
                : quoting && summary.unsureParagraphs === 0
                  ? 'Every paragraph has a note'
                  : summary.unsureParagraphs === 0
                  ? 'Every paragraph was found in the sharh'
                  : 'No paragraph is known to be missing from the sharh'}
            </h2>
            {/* With a wrong sharḥ this can be all of them, and none "not found". */}
            {summary.unsureParagraphs > 0 && (
              <p className="mb-1 text-xs text-muted">
                {counted(summary.unsureParagraphs, 'paragraph')} not sure: the sharh may not {quoting ? 'explain' : 'have'}{' '}
                {summary.unsureParagraphs === 1 ? 'it' : 'them'}.
              </p>
            )}
            {summary.notFound.length > 0 && (
              <p className="mb-3 text-xs text-muted">Chapter headings are left out. Tap a paragraph to open it in the book.</p>
            )}
            <ul className="flex flex-col gap-2">
              {summary.notFound.slice(0, rows).map((block) => (
                <li key={block.id}>
                  <a
                    href={hrefFor({ name: 'reader', bookId: matn.id, blockId: block.id })}
                    data-not-found={block.id}
                    onClick={(event) => {
                      leftAt = { bookId, blockId: block.id, top: event.currentTarget.getBoundingClientRect().top, rows };
                    }}
                    className="block rounded-md border border-rule bg-surface px-3 py-2.5 hover:bg-parchment"
                  >
                    <span dir="rtl" lang="ar" style={arabicFont} className="arabic line-clamp-2 text-right text-lg leading-loose">
                      {block.text}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
            {summary.notFound.length > rows && (
              <div className="mt-3">
                <Button onClick={() => setRows(rows + ROWS)}>Show more</Button>
              </div>
            )}
          </section>
          </>
        )
      )}
    </Page>
  );
}

const isWhole = (book: Book) => book.importStatus === 'complete';
const messageOf = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));
const counted = (count: number, one: string) => `${count.toLocaleString()} ${count === 1 ? one : `${one}s`}`;

function Page({
  title,
  subtitle,
  box,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  box?: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}) {
  return (
    <div dir="ltr" className="ltr-isolate flex h-full flex-col">
      <TopBar title={title} subtitle={subtitle}>
        <LinkButton to={{ name: 'library' }} variant="ghost">
          Library
        </LinkButton>
      </TopBar>
      <div ref={box} className="flex-1 overflow-auto p-6">
        <div className="mx-auto max-w-2xl">{children}</div>
      </div>
    </div>
  );
}

function BookTitle({ book }: { book: Book }) {
  return (
    <>
      <p className="arabic text-right text-lg leading-snug font-semibold" dir="rtl">
        {book.title}
      </p>
      <p className="arabic text-right text-sm text-muted" dir="rtl">
        {book.author}
      </p>
    </>
  );
}

/** Every other book but the dictionaries, those with a like title first. */
function Chooser({
  matn,
  books,
  current,
  earlier,
  disabled,
  onChoose,
}: {
  matn: Book;
  books: Book[];
  current: number | undefined;
  earlier: number[];
  disabled: boolean;
  onChoose: (book: Book) => Promise<void>;
}) {
  const { suggested, others } = suggestSharhs(
    matn,
    books.filter((book) => book.id !== matn.id && book.shamelaId !== current && book.role !== 'dictionary'),
  );
  const list = (label: string, group: Book[]) =>
    group.length > 0 && (
      <section aria-label={label} className="mb-6">
        <h2 className="mb-2 text-xs font-medium text-muted uppercase">{label}</h2>
        <div className="flex flex-col gap-2">
          {group.map((book) => (
            <button
              key={book.id}
              type="button"
              disabled={disabled || !isWhole(book)}
              onClick={() => void onChoose(book)}
              className="rounded-md border border-rule bg-surface px-3 py-2.5 hover:bg-parchment disabled:cursor-not-allowed disabled:opacity-40"
            >
              <BookTitle book={book} />
              {!isWhole(book) && <p className="text-left text-xs text-muted">Not fully imported</p>}
              {earlier.includes(book.shamelaId) && <p className="text-left text-xs text-muted">Linked before</p>}
            </button>
          ))}
        </div>
      </section>
    );

  return (
    <>
      <p className="mb-4 text-sm text-muted">Choose the sharh of this book. Both must be fully imported.</p>
      {list('Suggested', suggested)}
      {list(suggested.length > 0 ? 'Other books' : 'Books', others)}
      {suggested.length + others.length === 0 && (
        <p className="text-sm text-muted">There is no other book in the library. Import the sharh first.</p>
      )}
    </>
  );
}
