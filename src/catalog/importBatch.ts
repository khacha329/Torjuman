import type { HttpClient } from '../platform/http/HttpClient';
import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import type { Crawler, CrawlOutcome, CrawlProgress } from '../ingest/crawler';
import { createBookFromPreview, fetchBookPreview } from '../ingest/importer';
import { turathHasBook, turathRefusal } from '../ingest/turathImport';
import type { ContentsProgress } from '../ingest/expandContents';
import type { CatalogEntry } from '../types';
import { importOrder } from './catalogService';
import { beginActivity } from '../services/activity';

// Importing a selection from the catalog, one book after another.
//
// ---------------------------------------------------------------------------
// Why this is a service and not a hook
//
// It used to be a hook inside CatalogScreen, and that put the batch's state in
// a different lifetime from the work it was tracking. The Crawler is built once
// for the whole app; the batch loop is a plain async function that keeps
// running whatever React does. So leaving the catalog screen did not stop an
// import — it orphaned one: the crawl carried on hitting Shamela while its only
// UI unmounted, and coming back produced a fresh, empty batch with no way to
// see or stop what was still running.
//
// The screen dealt with that by removing the way out, which is why an import
// used to pin you to that page. Owning the state here instead means you can
// leave, the progress follows you, and the Library can show it.
//
// ---------------------------------------------------------------------------
// Sequential, and a failure does not end the batch
//
// These are long crawls — the six-volume sharḥ is 3,784 pages — and they run
// against someone else's server. Running them concurrently would multiply the
// request rate by the number of books selected, which is the opposite of the
// courtesy delay the crawler already keeps between pages. So: one at a time.
//
// And a book that fails is recorded and stepped over rather than aborting the
// rest. Losing four successful imports because the fifth 404s is the worst
// possible outcome of a batch that takes half an hour, so each entry carries
// its own status, its own error, and its own retry.
//
// ---------------------------------------------------------------------------
// turath.io first, when it has the book
//
// A book turath.io has a file for, and that is not in the library yet, is
// imported from that file (Crawler.startTurath): one download, seconds
// rather than the crawl's minutes or hours, and no load on Shamela. This used
// to be reached only from Add book, so the catalog — the first-run path, and
// the one the tester guide sends friends down — always crawled; ARCHITECTURE
// flow 3 drew the batch through turath anyway (FOUND_ISSUES 195). Shamela's
// landing page is still read first, for the preview the book row is built
// from. A book already in the library continues from the source it was first
// imported from, as before, and when turath.io cannot be asked (offline,
// refused) the book is crawled.
// ---------------------------------------------------------------------------

export type EntryStatus =
  | 'queued'
  | 'importing'
  | 'done'
  /**
   * Stopped part-way, with everything fetched so far kept.
   *
   * Distinct from 'done' on purpose. `crawler.start()` returns normally when it
   * is paused, so marking the row done on return reported a book stopped at
   * page 200 of 3,784 as finished — and, because the crawler only runs entity
   * detection on a complete book, that book had no verse or ḥadīth marks
   * either. Resume it from the Library.
   */
  | 'partial'
  | 'failed'
  | 'skipped';

export interface EntryState {
  entry: CatalogEntry;
  status: EntryStatus;
  /** Pages fetched so far, for this row's own progress bar. */
  pagesDone: number;
  /**
   * While the book's collapsed contents are read, before its pages: how far.
   * al-Iṣāba's take about 1,376 requests (ingest/expandContents.ts).
   */
  contents: ContentsProgress | null;
  error: string | null;
  bookId: string | null;
  /** Where the text is coming from, once the import has started; null before. */
  source: CrawlProgress['source'] | null;
  /**
   * The import's stage (CrawlProgress.step): turath's download, reading and
   * storing, then 'indexing', which a Shamela crawl reports too at its end.
   */
  step: CrawlProgress['step'];
  /** CrawlProgress.currentPage: the page turath's file is being read or stored at, or the page a crawl is on. */
  stepPage: number;
  /**
   * The book's page total as the import knows it. turath.io counts pages its
   * own way, so its total can differ from the catalog's `approxPages`.
   */
  totalPages: number | null;
  /**
   * Why a book meant for turath.io is being crawled from Shamela instead
   * (its file could not be fetched or read). Shown in plain text, not red:
   * the import is going ahead.
   */
  note: string | null;
}

export interface BatchState {
  rows: EntryState[];
  running: boolean;
  /** Set once a stop has been asked for and the batch has not yet wound up. */
  stopping: boolean;
}

type Listener = (state: BatchState) => void;

const EMPTY: BatchState = { rows: [], running: false, stopping: false };

export class CatalogImportBatch {
  private listeners = new Set<Listener>();
  private state: BatchState = EMPTY;
  /** Skip everything still queued. */
  private cancelled = false;
  /**
   * "Stop now" only, not "Finish this book, then stop": the current book is
   * to be given up too. Both set `cancelled`; a book still in its first reads
   * is skipped only for this one (review of step 1b).
   */
  private haltNow = false;

  private readonly http: HttpClient;
  private readonly storage: StorageAdapter;
  private readonly crawler: Crawler;

  constructor(http: HttpClient, storage: StorageAdapter, crawler: Crawler) {
    this.http = http;
    this.storage = storage;
    this.crawler = crawler;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  get current(): BatchState {
    return this.state;
  }

  private set(patch: Partial<BatchState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener(this.state);
  }

  private patchRow(shamelaId: number, changes: Partial<EntryState>): void {
    this.set({
      rows: this.state.rows.map((row) =>
        row.entry.shamelaId === shamelaId ? { ...row, ...changes } : row,
      ),
    });
  }

  /**
   * Stop the current book where it stands and skip the rest.
   *
   * The crawler stops asking for pages at once and lets the requests already
   * out finish, so this takes effect within a page or two — not at the end of
   * the book. Everything already fetched is kept and the book resumes from
   * the Library.
   */
  stopNow(): void {
    if (!this.state.running) return;
    this.cancelled = true;
    this.haltNow = true;
    this.set({ stopping: true });
    // Only the batch's own book: while it waits for another book's crawl
    // (FOUND_ISSUES 142), that crawl is not the batch's to stop.
    if (this.crawling !== null && this.crawler.current?.bookId === this.crawling) this.crawler.pause();
    // A book still reading its contents has created nothing yet: stop asking.
    this.previewCancel?.abort();
    this.wakeWaiting();
  }

  /** Cancels the contents being read for the batch's book, before its pages. */
  private previewCancel: AbortController | null = null;

  /**
   * Let the book in progress finish, then stop before the next one.
   *
   * Deliberately does NOT pause the crawler — that is the whole difference from
   * stopNow, and the distinction the old single button got wrong: it was
   * labelled "Stop after this book" and paused immediately.
   */
  finishCurrentThenStop(): void {
    if (!this.state.running) return;
    this.cancelled = true;
    this.set({ stopping: true });
    this.wakeWaiting();
  }

  /** The batch's book while its crawl is (or may be) running; null otherwise. */
  private crawling: string | null = null;
  /** Ends a wait for another book's crawl early, when the batch is stopped. */
  private wakeWaiting: () => void = () => undefined;

  /** Clear a finished batch so the catalog offers its selection list again. */
  reset(): void {
    if (this.state.running) return;
    this.state = EMPTY;
    for (const listener of this.listeners) listener(this.state);
  }

  async start(selected: CatalogEntry[]): Promise<void> {
    if (this.state.running || selected.length === 0) return;
    this.cancelled = false;
    this.haltNow = false;

    // Smallest first, whatever order they were selected in, so there is
    // something readable while the largest is still crawling.
    const ordered = importOrder(selected);
    this.state = {
      rows: ordered.map((entry) => ({
        entry,
        status: 'queued' as const,
        pagesDone: 0,
        contents: null,
        error: null,
        bookId: null,
        source: null,
        step: null,
        stepPage: 0,
        totalPages: null,
        note: null,
      })),
      running: false,
      stopping: false,
    };
    await this.runBatch(ordered);
  }

  /** Re-run whatever did not finish, leaving completed books alone. */
  async retryFailed(): Promise<void> {
    if (this.state.running) return;
    const again = this.state.rows
      .filter(
        (row) =>
          row.status === 'failed' || row.status === 'skipped' || row.status === 'partial',
      )
      .map((row) => row.entry);
    if (again.length === 0) return;

    this.cancelled = false;
    this.haltNow = false;
    this.set({ stopping: false });
    await this.runBatch(importOrder(again));
  }

  get unfinishedCount(): number {
    return this.state.rows.filter(
      (row) => row.status === 'failed' || row.status === 'skipped' || row.status === 'partial',
    ).length;
  }

  get doneCount(): number {
    return this.state.rows.filter((row) => row.status === 'done').length;
  }

  private async runBatch(queue: CatalogEntry[]): Promise<void> {
    this.set({ running: true });
    // Holds back the service-worker update prompt: reloading part-way through
    // a crawl throws away the page in flight and restarts the batch UI.
    const endActivity = beginActivity();
    try {
      for (const entry of queue) {
        if (this.cancelled) {
          this.patchRow(entry.shamelaId, { status: 'skipped' });
          continue;
        }
        await this.importOne(entry);
      }
    } finally {
      endActivity();
      this.set({ running: false, stopping: false });
    }
  }

  /** Import one entry. Resolves either way; never throws into the batch. */
  private async importOne(entry: CatalogEntry): Promise<void> {
    this.patchRow(entry.shamelaId, { status: 'importing', error: null, note: null });

    let unsubscribe: (() => void) | undefined;
    const cancel = new AbortController();
    this.previewCancel = cancel;
    try {
      const fetched = await fetchBookPreview(this.http, entry.shamelaId, {
        signal: cancel.signal,
        onContentsProgress: (contents) => {
          if (contents.found > 0) this.patchRow(entry.shamelaId, { contents });
        },
      });
      this.previewCancel = null;
      this.patchRow(entry.shamelaId, { contents: null });
      if (fetched.totalPages === 0) {
        throw new Error('Shamela returned no page count for this book.');
      }

      // The catalog decides the role rather than the importer's guess: a
      // dictionary imported as a reading book lands in the library grid with
      // no root index built, which is a tedious thing to undo by hand. Both
      // roads take it: the turath road builds the book row from the preview
      // it is given, and builds a dictionary's root index only from that row.
      const preview = { ...fetched, role: entry.role };
      const bookId = preview.bookId;

      // The fast road only for a book not in the library (turathRefusal says
      // why, for the rest), and only when turath.io says it has the file.
      let fast =
        turathRefusal(await this.storage.getBook(bookId)) === null &&
        (await turathHasBook(this.http, entry.shamelaId)) === true;

      // "Stop now" during the reads after the preview (the library lookup,
      // and turath's HEAD, which can take up to 15 s): `stopNow` pauses only a
      // book whose import has started, so without this the book would go on
      // to import in full (FOUND_ISSUES 196). A Stop now during the preview
      // itself aborts its reads (`previewCancel`) and ends in the catch as
      // skipped. Nothing has been written yet. "Finish this book, then stop"
      // lets it go on, as it says.
      if (this.haltNow) {
        this.patchRow(entry.shamelaId, { status: 'skipped', error: null });
        return;
      }
      if (!fast) {
        await createBookFromPreview(this.storage, preview);
        // The same, for a "Stop now" during those writes: the book is in the
        // library now, with nothing fetched, and resumes from there.
        if (this.haltNow) {
          this.patchRow(entry.shamelaId, {
            status: 'partial',
            bookId,
            error: 'Stopped before the end. Everything fetched so far is kept — resume it from the Library.',
          });
          return;
        }
      }
      this.patchRow(entry.shamelaId, {
        bookId: fast ? null : bookId,
        source: fast ? 'turath' : 'shamela',
      });

      // While waiting its turn, the progress for this book id can be Add
      // book's own import of the same book: not this row's to show.
      let waiting = false;
      unsubscribe = this.crawler.subscribe((progress) => {
        if (progress.bookId !== bookId || waiting) return;
        const row = this.state.rows.find((r) => r.entry.shamelaId === entry.shamelaId);
        this.patchRow(entry.shamelaId, {
          pagesDone: progress.fetchedPages,
          source: progress.source,
          step: progress.step,
          stepPage: progress.currentPage,
          totalPages: progress.source === 'turath' && progress.totalPages > 0 ? progress.totalPages : null,
          // turath.io could not supply the file: the crawl that takes over
          // starts with the reason as its note (Crawler.turathInto).
          ...(row?.source === 'turath' && progress.source === 'shamela' ? { note: progress.lastError } : {}),
        });
      });

      const run = (): Promise<CrawlOutcome> =>
        fast ? this.crawler.startTurath(preview) : this.crawler.start(bookId);

      // Books crawl one at a time, and `start` returns 'busy' at once while
      // another is crawling — a book added by hand between two of the
      // batch's, or one resumed from the Library. This used to read
      // `crawler.current`, find the other book's progress there and mark the
      // row 'done': a book reported imported and never crawled (FOUND_ISSUES
      // 142). So it waits for the crawler to be free and asks again, and the
      // outcome is the one `start` returns for this book. `startTurath`
      // answers 'busy' the same way, having written nothing.
      this.crawling = bookId;
      let outcome = await run();
      while (outcome === 'busy' && !this.cancelled) {
        this.patchRow(entry.shamelaId, { error: 'Waiting for another book’s import to finish or pause…' });
        waiting = true;
        await Promise.race([
          this.crawler.whenIdle(),
          new Promise<void>((resolve) => {
            this.wakeWaiting = resolve;
          }),
        ]);
        this.wakeWaiting = () => undefined;
        waiting = false;
        if (this.cancelled) break;
        // The note goes as soon as the crawler is free: its own crawl shows
        // nothing in red.
        this.patchRow(entry.shamelaId, { error: null });
        // The crawl it waited for may have been this very book, from Add
        // book. It is in the library now, so the fast road would be refused;
        // the crawl road continues it from whichever source it came by.
        if (fast && turathRefusal(await this.storage.getBook(bookId)) !== null) {
          fast = false;
          this.patchRow(entry.shamelaId, { source: 'shamela', bookId });
        }
        outcome = await run();
      }

      // A fast import stopped while turath's file was still downloading
      // writes nothing (Crawler.turathInto), so the book is not in the
      // library and there is nothing there to resume. "Resume unfinished"
      // here imports it again.
      if (fast && outcome !== 'complete' && !(await this.storage.getBook(bookId))) {
        this.patchRow(entry.shamelaId, {
          status: 'skipped',
          error: 'Stopped before anything was stored, so it is not in the library.',
        });
        return;
      }

      const status: EntryStatus = outcome === 'complete' ? 'done' : 'partial';
      this.patchRow(entry.shamelaId, {
        status,
        bookId,
        error:
          status === 'partial'
            ? 'Stopped before the end. Everything fetched so far is kept — resume it from the Library.'
            : null,
      });
    } catch (error) {
      // Stopped while its contents were read: nothing was created, so it is
      // skipped like the books after it, not failed.
      // A TurathRefusedError lands here too. The book was looked for above,
      // and again after any wait, so it is left only for Add book creating
      // the book while turath's file was downloading here (the crawler looks
      // once more before writing); the refusal says what to do.
      this.patchRow(
        entry.shamelaId,
        cancel.signal.aborted
          ? { status: 'skipped', contents: null, error: null }
          : { status: 'failed', contents: null, error: error instanceof Error ? error.message : String(error) },
      );
    } finally {
      this.previewCancel = null;
      this.crawling = null;
      unsubscribe?.();
    }
  }
}
