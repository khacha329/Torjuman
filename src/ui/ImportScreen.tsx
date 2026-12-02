import { useEffect, useState } from 'react';
import { useApp } from '../app/AppContext';
import { hrefFor, navigate } from '../app/router';
import { createBookFromPreview, fetchBookPreview, type BookPreview } from '../ingest/importer';
import { parseBookInput } from '../shamela/urls';
import { PROXY_AVAILABLE } from '../platform/http/WebHttpClient';
import { Button, Field, inputClass, LinkButton, ProgressBar, Spinner, TopBar } from './kit';
import { useCrawlProgress } from './useCrawlProgress';
import { percentOf } from '../lib/format';
import { SHAMELA_PACE } from '../ingest/rateLimiter';

/** The three roles a book can be imported into, and how they are described. */
const ROLES: [role: 'reading' | 'dictionary' | 'reference', label: string][] = [
  ['reading', 'Reading — appears in the library'],
  ['dictionary', 'Dictionary — word lookup by root'],
  ['reference', 'Reference work — searched by Sources'],
];

type Stage =
  | { name: 'input' }
  | { name: 'loading' }
  | { name: 'preview'; preview: BookPreview }
  | { name: 'crawling'; bookId: string };

export function ImportScreen() {
  const { http, storage, crawler } = useApp();
  const [stage, setStage] = useState<Stage>(
    crawler.current && crawler.isRunning
      ? { name: 'crawling', bookId: crawler.current.bookId }
      : { name: 'input' },
  );
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);

  // The stage above is read once, on mount. "Resume import" on the Library
  // navigates here first and starts the crawler second, and the crawler is
  // running only after a few IndexedDB reads, so this screen could mount
  // before it and show the empty input form for an import already under way
  // (FOUND_ISSUES 6). So it also listens: a crawl that starts while the form is
  // showing takes the screen, as one already running at mount does. Only from
  // the form — a preview being read, or a crawl panel, is left alone. Both
  // conditions, as at mount: `subscribe` replays the last progress at once, and
  // until FOUND_ISSUES 80 was fixed a crawl whose start threw left it saying
  // 'running' with nothing running, which must not take the screen.
  useEffect(
    () =>
      crawler.subscribe((progress) => {
        if (progress.status !== 'running' || !crawler.isRunning) return;
        setStage((current) =>
          current.name === 'input' ? { name: 'crawling', bookId: progress.bookId } : current,
        );
      }),
    [crawler],
  );

  const lookUp = async () => {
    const shamelaId = parseBookInput(input);
    if (!shamelaId) {
      setError('Enter a Shamela book ID (e.g. 9260) or a URL like https://shamela.ws/book/9260');
      return;
    }

    setError(null);
    setStage({ name: 'loading' });
    try {
      const preview = await fetchBookPreview(http, shamelaId);
      if (preview.totalPages === 0) {
        setError('Found the book, but could not determine its page count. It may not have any pages.');
        setStage({ name: 'input' });
        return;
      }
      setStage({ name: 'preview', preview });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      setStage({ name: 'input' });
    }
  };

  // Whether another book is crawling now (a catalog batch, say): the crawler
  // runs one book at a time, and `start` returns at once while it is busy.
  // Confirming a preview then created the book and never crawled it, and its
  // panel said "Starting import…" for good (FOUND_ISSUES 81). So the preview's
  // Import waits, with the reason, until that crawl stops, and nothing is
  // created meanwhile. The same two conditions the listener above reads.
  const [busy, setBusy] = useState<{ page: number; total: number } | null>(null);
  useEffect(
    () =>
      crawler.subscribe((progress) =>
        setBusy(
          progress.status === 'running' && crawler.isRunning
            ? { page: progress.currentPage, total: progress.totalPages }
            : null,
        ),
      ),
    [crawler],
  );

  const confirm = async (preview: BookPreview) => {
    if (crawler.isRunning) return;
    const book = await createBookFromPreview(storage, preview);
    setStage({ name: 'crawling', bookId: book.id });
    void crawler.start(book.id);
  };

  return (
    <div dir="ltr" className="ltr-isolate flex h-full flex-col">
      <TopBar title="Add book" subtitle="Import a book from the Shamela digital library">
        <LinkButton to={{ name: 'library' }} variant="ghost">
          Back to library
        </LinkButton>
      </TopBar>

      <div className="flex-1 overflow-auto p-6">
        <div className="mx-auto max-w-2xl">
          {(stage.name === 'input' || stage.name === 'loading') && (
            <div className="rounded-lg border border-rule bg-white p-6">
              <Field
                label="Shamela URL or book ID"
                hint="For example 9260, or https://shamela.ws/book/9260"
              >
                <input
                  className={inputClass}
                  dir="ltr"
                  value={input}
                  autoFocus
                  placeholder="9260"
                  onChange={(event) => setInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') void lookUp();
                  }}
                />
              </Field>

              {error && (
                <p className="mt-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                  {error}
                </p>
              )}

              {/* Said before the attempt rather than after it fails. Shamela
                  sends no CORS headers, so a browser can only reach it through
                  a proxy — the dev server's, or a deployed one. */}
              {!PROXY_AVAILABLE && (
                <div className="mt-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <strong>Importing is not available in this deployment.</strong> shamela.ws
                  cannot be reached from a browser without a proxy, and this build was made
                  without one. Two ways forward: deploy{' '}
                  <code className="rounded bg-amber-100 px-1">proxy/worker.js</code> and set
                  the <code className="rounded bg-amber-100 px-1">PROXY_URL</code> repository
                  variable, which makes importing work here; or import on a desktop with{' '}
                  <code className="rounded bg-amber-100 px-1">npm run dev</code> and move the
                  book across with{' '}
                  <a className="underline" href={hrefFor({ name: 'settings', tab: 'data' })}>
                    <strong>Library transfer</strong> in Settings
                  </a>
                  . Everything
                  else here works offline.
                </div>
              )}

              <div className="mt-4 flex items-center gap-3">
                <Button
                  variant="primary"
                  onClick={() => void lookUp()}
                  disabled={stage.name === 'loading' || !PROXY_AVAILABLE}
                >
                  Look up book
                </Button>
                {stage.name === 'loading' && <Spinner label="Reading the book page and index…" />}
              </div>
            </div>
          )}

          {stage.name === 'preview' && (
            <PreviewCard
              preview={stage.preview}
              busy={busy}
              onCancel={() => setStage({ name: 'input' })}
              onConfirm={(confirmed) => void confirm(confirmed)}
            />
          )}

          {stage.name === 'crawling' && <CrawlPanel bookId={stage.bookId} />}
        </div>
      </div>
    </div>
  );
}

function PreviewCard({
  preview: initial,
  busy,
  onConfirm,
  onCancel,
}: {
  preview: BookPreview;
  /** Another book's crawl under way, if one is (see `busy` in ImportScreen). */
  busy: { page: number; total: number } | null;
  onConfirm: (preview: BookPreview) => void;
  onCancel: () => void;
}) {
  const [preview, setPreview] = useState(initial);
  // At the ceiling of four pages a second (ingest/rateLimiter.ts); a slow
  // network or a back-off makes it longer, and the crawl panel then says so.
  const minutes = Math.max(1, Math.round(preview.totalPages / SHAMELA_PACE.maxPerSecond / 60));

  return (
    <div className="rounded-lg border border-rule bg-white p-6">
      <h2 className="arabic mb-1 text-2xl font-semibold" dir="rtl">
        {preview.title}
      </h2>
      <p className="arabic mb-5 text-muted" dir="rtl">
        {preview.author}
      </p>

      <dl className="mb-5 grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
        <Row label="Publisher" value={preview.publisher} arabic />
        <Row label="Edition" value={preview.edition} arabic />
        <Row label="Category" value={preview.category} arabic />
        <Row label="Volumes" value={String(preview.volumeCount)} />
        <Row label="Pages" value={preview.totalPages.toLocaleString()} />
        <Row label="Index entries" value={preview.toc.length.toLocaleString()} />
        <Row
          label="Structure profile"
          value={
            preview.structureProfile === 'hadith-commentary'
              ? 'Hadith commentary (hadith text styled apart from the commentary)'
              : 'Generic'
          }
        />
      </dl>

      {/* The same pipeline, three roles afterwards. A dictionary is looked up
          by root; a reference work — Fatḥ al-Bārī, an-Nawawī's sharḥ — is
          searched by Sources rather than read through; a reading book is read. */}
      <div className="mb-5 rounded-md border border-rule p-3">
        <p className="mb-2 text-sm font-medium">What is this book for?</p>
        <div className="flex flex-wrap gap-2">
          {ROLES.map(([role, label]) => (
            <button
              key={role}
              onClick={() => setPreview({ ...preview, role })}
              className={`rounded-md border px-3 py-1.5 text-sm ${
                preview.role === role
                  ? 'border-accent bg-accent/10 text-accent'
                  : 'border-rule hover:bg-parchment'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {preview.role === 'dictionary' && (
          <p className="mt-2 text-xs text-muted">
            It will not appear in the library. A root index is built from its contents so
            words can be looked up offline while reading.
          </p>
        )}
        {preview.role === 'reference' && (
          <p className="mt-2 text-xs text-muted">
            It will not appear in the library. Its passages become search targets for
            Sources, quoted with their own ج/ص — a local source, and a better one than
            anything from the web.
          </p>
        )}
      </div>

      <div className="mb-5 rounded-md border border-rule bg-parchment p-3 text-sm">
        <p className="mb-1 font-medium">About the import</p>
        <p className="text-muted">
          Pages are fetched at up to {SHAMELA_PACE.maxPerSecond} a second,{' '}
          {SHAMELA_PACE.maxInFlight} at a time, so about{' '}
          <strong>{minutes} {minutes === 1 ? 'minute' : 'minutes'}</strong> for this book.
          Shamela is a free scholarly library, and the import slows down by itself when it
          is asked to.
        </p>
        <p className="mt-2 text-muted">
          <strong>Keep the app open while it imports.</strong> The import runs only while this
          app is open; the screen is kept on meanwhile. If you close it, or the tablet sleeps,
          nothing fetched is lost and it resumes from where it stopped.
        </p>
      </div>

      {busy && (
        <p className="mb-3 rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
          Another book is importing now (page {busy.page.toLocaleString()} of{' '}
          {busy.total.toLocaleString()}). Books import one at a time, so this one can start when
          that one finishes or is paused; this preview stays here until then.
        </p>
      )}
      <div className="flex gap-2">
        <Button variant="primary" onClick={() => onConfirm(preview)} disabled={busy !== null}>
          Import {preview.totalPages.toLocaleString()} pages
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}

/** "about 12 minutes", "under a minute", "about 1 hour 5 minutes". */
function formatTimeLeft(seconds: number): string {
  if (seconds < 60) return 'under a minute';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `about ${hours} ${hours === 1 ? 'hour' : 'hours'}${rest > 0 ? ` ${rest} min` : ''}`;
}

function Row({ label, value, arabic }: { label: string; value: string; arabic?: boolean }) {
  if (!value) return null;
  return (
    <div className="flex justify-between gap-3 border-b border-rule/60 py-1">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className={arabic ? 'arabic text-right' : 'text-right'} dir={arabic ? 'rtl' : 'ltr'}>
        {value}
      </dd>
    </div>
  );
}

function CrawlPanel({ bookId }: { bookId: string }) {
  const { crawler, storage } = useApp();
  const progress = useCrawlProgress();
  const [blockCount, setBlockCount] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      void storage.countBlocks(bookId).then(setBlockCount);
    }, 2000);
    return () => clearInterval(timer);
  }, [storage, bookId]);

  if (!progress || progress.bookId !== bookId) {
    return (
      <div className="rounded-lg border border-rule bg-white p-6 text-sm text-muted">
        Starting import…
      </div>
    );
  }

  const percent = percentOf(progress.fetchedPages, progress.totalPages);
  const done = progress.status === 'complete';

  return (
    <div className="rounded-lg border border-rule bg-white p-6">
      <h2 className="mb-1 text-lg font-semibold">
        {done ? 'Import complete' : 'Importing'}
      </h2>
      <p className="mb-4 text-sm text-muted">
        {done
          ? `${progress.fetchedPages.toLocaleString()} pages and ${blockCount.toLocaleString()} paragraphs stored.`
          : `Fetching page ${progress.currentPage.toLocaleString()} of ${progress.totalPages.toLocaleString()}${
              progress.status === 'running' && progress.secondsLeft !== null
                ? ` — ${formatTimeLeft(progress.secondsLeft)} left`
                : ''
            }.`}
      </p>

      <ProgressBar percent={percent} className="mb-2" />
      <p className="mb-4 text-xs text-muted">
        {percent}% — {progress.fetchedPages.toLocaleString()} pages,{' '}
        {blockCount.toLocaleString()} paragraphs parsed
        {!done && progress.status === 'running' && progress.pagesPerSecond !== null && (
          <> · {progress.pagesPerSecond.toFixed(1)} pages a second</>
        )}
      </p>

      {!done && progress.status === 'running' && progress.allowedRate < SHAMELA_PACE.maxPerSecond && (
        <p className="mb-3 rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
          Shamela was slow to answer or asked the import to slow down, so it now fetches at
          most{' '}
          {progress.allowedRate.toFixed(progress.allowedRate < 1 ? 2 : 1)} pages a second
          {progress.waitingUntil !== null
            ? `, and asks for no page before ${new Date(progress.waitingUntil).toLocaleTimeString()}`
            : ''}. It
          speeds up again gradually.
        </p>
      )}

      {progress.lastError && (
        <p className="mb-3 rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
          Last problem: {progress.lastError}
        </p>
      )}

      {progress.failedPages.length > 0 && (
        <div className="mb-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm">
          <p className="mb-2 text-amber-900">
            {progress.failedPages.length} page
            {progress.failedPages.length === 1 ? '' : 's'} could not be fetched after three
            attempts: {progress.failedPages.slice(0, 12).join(', ')}
            {progress.failedPages.length > 12 ? '…' : ''}
          </p>
          <Button onClick={() => void crawler.retryFailed(bookId)}>Retry failed pages</Button>
        </div>
      )}

      <div className="flex gap-2">
        {!done && progress.status === 'running' && (
          <Button onClick={() => crawler.pause()}>Pause</Button>
        )}
        {!done && progress.status !== 'running' && (
          <Button variant="primary" onClick={() => void crawler.start(bookId)}>
            Resume
          </Button>
        )}
        <Button variant="primary" onClick={() => navigate({ name: 'reader', bookId })}>
          {done ? 'Open book' : 'Read what has arrived'}
        </Button>
        <LinkButton to={{ name: 'library' }}>Library</LinkButton>
      </div>

      {!done && (
        <p className="mt-4 text-xs text-muted">
          <strong>The app must stay open for the import to run.</strong> You can leave this
          screen for another one in the app, and the screen is kept on meanwhile. If you close
          the app, it resumes from where it stopped.
        </p>
      )}
    </div>
  );
}
