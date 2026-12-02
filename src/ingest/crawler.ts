import type { HttpClient } from '../platform/http/HttpClient';
import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import { NO_KEEP_AWAKE, type KeepAwake } from '../platform/device/wakeLock';
import { pageUrl } from '../shamela/urls';
import { regenerateEntities } from '../quran/entityService';
import { buildRootIndex } from '../dictionary/dictionaryService';
import { createBookFromPreview, getForImport, parseDownloadedPage, TocIndex, type BookPreview } from './importer';
import { convertTurathBook, downloadTurathBook, turathRefusal, type ConvertedBook } from './turathImport';
import { RateLimiter, realClock, retryAfterMs, SHAMELA_PACE, type PaceClock, type PaceSettings } from './rateLimiter';
import type { Block, Book, Page } from '../types';

// Resumable page crawler.
//
// Resumability is not kept in a cursor that could drift out of step with what
// actually landed: the set of stored pages *is* the progress record. On every
// start the crawler diffs the stored page indices against the book's page count
// and fetches only the gaps, so closing the tab, sleeping the tablet, or losing
// the network mid-crawl all resume correctly and never re-fetch a stored page.
//
// Two stages, run together (December 2026). Stage 1 downloads: it asks for
// pages through the HttpClient, paced by the rate limiter (rateLimiter.ts —
// up to three in flight, four a second at most, backing off when Shamela
// pushes back), and hands each page's raw HTML on. Stage 2 parses: it turns
// the HTML into the page row and its blocks (`parseDownloadedPage`, which
// touches neither network nor storage) while the next pages are still on the
// wire. They are kept apart because the planned Android build will move the
// download into a native background service that works with the app closed;
// only stage 1 changes then.
//
// Writes are batched: the pages parsed since the last write, their blocks, the
// crawl state and the book row go to storage every BATCH_PAGES pages or
// BATCH_MS milliseconds, whichever comes first, and always at a pause, at the
// end, and when something fails. One transaction a page, four of them, was
// what each page cost once the fixed pause went. Blocks are written before
// their pages, because the page row is the progress record: a crash between
// the two leaves the page a gap, fetched again and its blocks rewritten under
// the same derived ids, never a page with no blocks. A reload in the middle of
// a batch loses at most that batch, which is fetched again on resume; a pause
// loses nothing, because the requests already out are let finish and parsed
// before it writes.

const MAX_ATTEMPTS = 3;
/** A turath book is written 200 pages at a time: it is all in memory, and fewer transactions is faster. */
const TURATH_BATCH_PAGES = 200;
const BATCH_PAGES = 20;
const BATCH_MS = 5000;
/** A page request that has not answered by now is given up and counted as a throttle. */
const REQUEST_TIMEOUT_MS = 30_000;
/** Speed is measured over the pages stored in this window. */
const SPEED_WINDOW_MS = 30_000;

export interface CrawlProgress {
  bookId: string;
  status: 'idle' | 'running' | 'paused' | 'complete' | 'failed';
  currentPage: number;
  fetchedPages: number;
  totalPages: number;
  failedPages: number[];
  lastError: string | null;
  /** Pages stored a second over the last half minute; null until there is enough to say. */
  pagesPerSecond: number | null;
  /** Seconds until the rest are in at that speed; null with no speed yet. */
  secondsLeft: number | null;
  /** The pace allowed now, in pages a second: the ceiling, or less after a back-off. */
  allowedRate: number;
  /** Shamela asked us to wait (Retry-After): nothing is requested before this moment. */
  waitingUntil: number | null;
  /** Where this import's text comes from: the Shamela crawl, or turath.io's whole-book file. */
  source: 'shamela' | 'turath';
  /**
   * What a turath import is doing — fetching the file, turning it into pages
   * and blocks, writing them, finding verses and ḥadīth at the end — and, for
   * a Shamela crawl, 'indexing' at its end. Null while crawling.
   */
  step: 'downloading' | 'converting' | 'storing' | 'indexing' | null;
}

/** A fast import refused, with the reason in words; nothing was written. */
export class TurathRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TurathRefusedError';
  }
}

/**
 * How a call to `start` ended. 'busy' is the one that crawled nothing:
 * another book's crawl was running, and books crawl one at a time.
 */
export type CrawlOutcome = 'complete' | 'paused' | 'failed' | 'busy';

type Listener = (progress: CrawlProgress) => void;

export interface CrawlerOptions {
  keepAwake?: KeepAwake;
  pace?: PaceSettings;
  clock?: PaceClock;
  batchPages?: number;
  batchMs?: number;
  requestTimeoutMs?: number;
}

/** A page on its way through the two stages. */
interface Job {
  pageIndex: number;
  attempt: number;
}

export class Crawler {
  private listeners = new Set<Listener>();
  private paused = false;
  private running = false;
  private progress: CrawlProgress | null = null;
  private pauseSignal: AbortController | null = null;
  private idleWaiters: (() => void)[] = [];

  private readonly http: HttpClient;
  private readonly storage: StorageAdapter;
  private readonly keepAwake: KeepAwake;
  private readonly pace: PaceSettings;
  private readonly clock: PaceClock;
  private readonly batchPages: number;
  private readonly batchMs: number;
  private readonly requestTimeoutMs: number;

  constructor(http: HttpClient, storage: StorageAdapter, options: CrawlerOptions = {}) {
    this.http = http;
    this.storage = storage;
    this.keepAwake = options.keepAwake ?? NO_KEEP_AWAKE;
    this.pace = options.pace ?? SHAMELA_PACE;
    this.clock = options.clock ?? realClock;
    this.batchPages = options.batchPages ?? BATCH_PAGES;
    this.batchMs = options.batchMs ?? BATCH_MS;
    this.requestTimeoutMs = options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    if (this.progress) listener(this.progress);
    return () => this.listeners.delete(listener);
  }

  get current(): CrawlProgress | null {
    return this.progress;
  }

  get isRunning(): boolean {
    return this.running;
  }

  /** Resolves once no crawl is running (at once if none is). */
  whenIdle(): Promise<void> {
    if (!this.running) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  /**
   * Stop asking for pages. The requests already out are let finish, and what
   * they bring is parsed and written before the crawl reports 'paused', so
   * resuming fetches no page twice.
   */
  pause(): void {
    this.paused = true;
    this.pauseSignal?.abort();
  }

  private emit(patch: Partial<CrawlProgress>): void {
    if (!this.progress) return;
    this.progress = { ...this.progress, ...patch };
    for (const listener of this.listeners) listener(this.progress);
  }

  /**
   * Fetch every page not already stored. Safe to call again at any time — it
   * picks up wherever the stored pages leave off. Resolves with how it ended;
   * 'busy', having done nothing, when another crawl is running.
   */
  async start(bookId: string, options: { onlyPages?: number[] } = {}): Promise<CrawlOutcome> {
    return this.exclusive(bookId, () => this.crawl(bookId, options));
  }

  /**
   * The fast import: the whole book from turath.io's file in one request
   * (turathImport.ts, turathBook.ts), for a book not in the library yet.
   * Throws TurathRefusedError, having written nothing, for one that is. When
   * turath.io has no file for it, or the file cannot be fetched or read, the
   * book is crawled from Shamela instead, with the reason in the progress.
   */
  async startTurath(preview: BookPreview): Promise<CrawlOutcome> {
    return this.exclusive(preview.bookId, () => this.importTurath(preview));
  }

  /** One import at a time, whichever kind; the wake lock and the progress follow it. */
  private async exclusive(bookId: string, work: () => Promise<CrawlOutcome>): Promise<CrawlOutcome> {
    if (this.running) return 'busy';
    // The progress names this book from the first moment, not the previous
    // one: a start that fails in its first reads (an unknown book) must not
    // mark the last book failed, and a catalog batch's "Stop now" must see
    // its own book here before the reads are done (review of step 1).
    // Claimed before the first await (FOUND_ISSUES 143): it used to be set
    // only after four IndexedDB reads, and two starts inside that gap — a
    // catalog batch's next book and a tap on Resume — both ran, shared one
    // progress and one pause flag, and doubled the rate of requests.
    this.running = true;
    this.paused = false;
    this.pauseSignal = new AbortController();
    this.progress = {
      bookId,
      status: 'running',
      currentPage: 0,
      fetchedPages: 0,
      totalPages: 0,
      failedPages: [],
      lastError: null,
      pagesPerSecond: null,
      secondsLeft: null,
      allowedRate: this.pace.maxPerSecond,
      waitingUntil: null,
      source: 'shamela',
      step: null,
    };
    this.keepAwake.hold();
    try {
      return await work();
    } catch (error) {
      // Anything here can throw — saving the crawl state, the book row, the
      // entities or the root index (a full disk, say) — and `finally` alone
      // cleared only `running`, so the progress kept saying 'running': the
      // Library showed "Importing…" for a crawl that had stopped and hid
      // Resume import until a reload (FOUND_ISSUES 80). The error still goes
      // to the caller, as before.
      this.emit({
        status: 'failed',
        lastError: error instanceof Error ? error.message : String(error),
        step: null,
      });
      throw error;
    } finally {
      this.keepAwake.release();
      this.pauseSignal = null;
      this.running = false;
      const waiters = this.idleWaiters;
      this.idleWaiters = [];
      for (const resolve of waiters) resolve();
    }
  }

  /** Re-attempt only the pages that exhausted their retries. */
  async retryFailed(bookId: string): Promise<CrawlOutcome> {
    if (this.running) return 'busy';
    const state = await this.storage.getCrawlState(bookId);
    if (!state || state.failedPages.length === 0) return 'complete';
    return this.start(bookId, { onlyPages: [...state.failedPages] });
  }

  private async crawl(bookId: string, options: { onlyPages?: number[]; note?: string }): Promise<CrawlOutcome> {
    const book = await this.storage.getBook(bookId);
    if (!book) throw new Error(`Unknown book ${bookId}`);
    // A book imported from turath.io is continued from turath.io: its pages
    // must all be the one text (Book.source).
    if (book.source === 'turath') return this.turathInto(book, null);

    const tocIndex = new TocIndex(await this.storage.listTocNodes(bookId));
    const stored = new Set(await this.storage.listFetchedPageIndices(bookId));

    const targets =
      options.onlyPages ??
      Array.from({ length: book.totalPages }, (_, i) => i + 1).filter((p) => !stored.has(p));

    const state = await this.storage.getCrawlState(bookId);
    const failed = new Set(options.onlyPages ? [] : (state?.failedPages ?? []));
    const limiter = new RateLimiter(this.pace, this.clock);

    this.progress = {
      bookId,
      status: 'running',
      currentPage: targets[0] ?? book.totalPages,
      fetchedPages: stored.size,
      totalPages: book.totalPages,
      failedPages: [...failed],
      lastError: options.note ?? null,
      pagesPerSecond: null,
      secondsLeft: null,
      allowedRate: limiter.rate,
      waitingUntil: null,
      source: 'shamela',
      step: null,
    };
    for (const listener of this.listeners) listener(this.progress);

    // ---- the hand-over between the stages --------------------------------
    const toDownload: Job[] = targets.map((pageIndex) => ({ pageIndex, attempt: 1 }));
    const downloaded: (Job & { html: string })[] = [];
    let wake: (() => void) | null = null;
    const nudge = () => {
      const resume = wake;
      wake = null;
      resume?.();
    };
    /** Pages in either stage: queued, on the wire, waiting to parse, or retrying. */
    let outstanding = toDownload.length;
    const settle = () => {
      outstanding--;
      nudge();
    };

    // ---- stage 1: download ----------------------------------------------
    const signal = this.pauseSignal!.signal;
    const downloadOne = async (job: Job): Promise<void> => {
      if (job.attempt > 1) {
        // Exponential backoff for the page's own retry: 1s, 2s.
        await this.clock.sleep(1000 * 2 ** (job.attempt - 2), signal);
      }
      const ticket = this.paused ? null : await limiter.acquire(signal);
      if (!ticket) {
        // Paused before it went: it stays a gap, for the next start.
        settle();
        return;
      }
      this.emit({ currentPage: job.pageIndex, allowedRate: limiter.rate, waitingUntil: limiter.heldUntil });

      const timeout = new AbortController();
      const timer = setTimeout(() => timeout.abort(), this.requestTimeoutMs);
      let response;
      try {
        // Through getForImport: a build without the proxy says so in the
        // import's words (FOUND_ISSUES 147).
        response = await getForImport(this.http, pageUrl(book.shamelaId, job.pageIndex), { signal: timeout.signal });
      } catch (error) {
        const timedOut = timeout.signal.aborted;
        limiter.release(ticket, timedOut ? { kind: 'throttled', retryAfterMs: null } : { kind: 'neutral' });
        retry(job, timedOut ? `no answer in ${this.requestTimeoutMs / 1000} s` : error instanceof Error ? error.message : String(error));
        return;
      } finally {
        clearTimeout(timer);
      }

      if (response.status === 429 || response.status >= 500) {
        limiter.release(ticket, {
          kind: 'throttled',
          retryAfterMs: retryAfterMs(response.headers?.['retry-after'], this.clock.now()),
        });
        this.emit({ allowedRate: limiter.rate, waitingUntil: limiter.heldUntil });
        retry(job, `HTTP ${response.status}`);
        return;
      }
      limiter.release(ticket, { kind: response.status === 404 || response.ok ? 'clean' : 'neutral' });

      // A 404 means the page genuinely does not exist; retrying cannot help.
      if (response.status === 404) {
        this.emit({ lastError: `Page ${job.pageIndex} does not exist (404).` });
        markFailed(job.pageIndex);
        return;
      }
      if (!response.ok) {
        retry(job, `HTTP ${response.status}`);
        return;
      }
      downloaded.push({ ...job, html: response.body });
      nudge();
    };

    const retry = (job: Job, message: string) => {
      if (job.attempt >= MAX_ATTEMPTS || this.paused) {
        if (job.attempt >= MAX_ATTEMPTS) {
          this.emit({ lastError: `Page ${job.pageIndex}: ${message}` });
          markFailed(job.pageIndex);
        } else {
          settle(); // paused: left a gap
        }
        return;
      }
      // At the front, so a page is not left behind the whole book.
      toDownload.unshift({ pageIndex: job.pageIndex, attempt: job.attempt + 1 });
      nudge();
    };

    const markFailed = (pageIndex: number) => {
      failed.add(pageIndex);
      this.emit({ failedPages: [...failed] });
      settle();
    };

    const downloader = async (): Promise<void> => {
      for (;;) {
        if (this.paused) {
          // Whatever is still queued stays a gap.
          outstanding -= toDownload.length;
          toDownload.length = 0;
          nudge();
          return;
        }
        const job = toDownload.shift();
        if (!job) {
          if (outstanding === 0) return;
          // A retry may be queued by a request still out; wait for news.
          await new Promise<void>((resolve) => {
            const previous = wake;
            wake = () => {
              previous?.();
              resolve();
            };
          });
          continue;
        }
        await downloadOne(job);
      }
    };

    // ---- stage 2: parse, and write in batches -----------------------------
    let pendingPages: Page[] = [];
    let pendingBlocks: Block[] = [];
    let lastWrite = this.clock.now();
    const storedAt: number[] = [];

    const write = async (): Promise<void> => {
      lastWrite = this.clock.now();
      if (pendingPages.length > 0) {
        const pages = pendingPages;
        const blocks = pendingBlocks;
        pendingPages = [];
        pendingBlocks = [];
        await this.storage.putBlocks(blocks);
        await this.storage.putPages(pages);
        for (const page of pages) {
          stored.add(page.pageIndex);
          failed.delete(page.pageIndex);
        }
      }
      await this.saveState(bookId, 'running', nextGap(), [...failed]);
      await this.putBookRow(book, { fetchedPages: stored.size });
      this.emit({ fetchedPages: stored.size, failedPages: [...failed], ...this.speed(storedAt, book.totalPages - stored.size) });
    };

    const nextGap = () => {
      for (let page = 1; page <= book.totalPages; page++) if (!stored.has(page)) return page;
      return book.totalPages + 1;
    };

    const parser = async (): Promise<void> => {
      for (;;) {
        const item = downloaded.shift();
        if (item) {
          // A parser that throws on a page is treated like one that found no
          // text: fetched again, then a failed page, and the crawl goes on.
          let parsed: ReturnType<typeof parseDownloadedPage> = null;
          try {
            parsed = parseDownloadedPage(book, item.html, tocIndex);
          } catch {
            parsed = null;
          }
          if (!parsed) {
            retry(item, 'page markup did not contain a text container');
          } else {
            pendingPages.push(parsed.page);
            pendingBlocks.push(...parsed.blocks);
            storedAt.push(this.clock.now());
            settle();
          }
        } else if (outstanding === 0) {
          return;
        } else {
          // Nothing to parse yet: wait for a page, or, with a batch waiting
          // to be written, for its time to be up — never a timer with nothing
          // to write, which would spin.
          const news = new Promise<void>((resolve) => {
            const previous = wake;
            wake = () => {
              previous?.();
              resolve();
            };
          });
          if (pendingPages.length > 0) {
            await Promise.race([news, this.clock.sleep(Math.max(1, lastWrite + this.batchMs - this.clock.now()))]);
          } else {
            await news;
          }
        }
        if (
          pendingPages.length >= this.batchPages ||
          (pendingPages.length > 0 && this.clock.now() - lastWrite >= this.batchMs)
        ) {
          await write();
        }
      }
    };

    // A write that fails (a full disk) stops the downloads too, and waits for
    // the requests already out, so nothing is still landing once `start`
    // has returned and another crawl may begin.
    let failure: unknown = null;
    const parsing = parser().catch((error: unknown) => {
      failure = error;
      this.paused = true;
      this.pauseSignal?.abort();
      outstanding -= toDownload.length;
      toDownload.length = 0;
      nudge();
    });
    const workers = Array.from({ length: this.pace.maxInFlight }, () => downloader());
    await Promise.all([parsing, ...workers]);
    // Whatever arrived is kept, at a pause and when something failed too.
    if (pendingPages.length > 0 || downloaded.length > 0) {
      for (const item of downloaded.splice(0)) {
        let parsed: ReturnType<typeof parseDownloadedPage> = null;
        try {
          parsed = parseDownloadedPage(book, item.html, tocIndex);
        } catch {
          parsed = null;
        }
        if (parsed) {
          pendingPages.push(parsed.page);
          pendingBlocks.push(...parsed.blocks);
        }
      }
      if (failure === null) await write();
      else await write().catch(() => undefined);
    }
    if (failure !== null) throw failure;

    const complete = failed.size === 0 && stored.size >= book.totalPages;

    // A Pause tapped once every page is in (during the last write) is too
    // late to stop anything: the book is finished as if it had not been.
    if (this.paused && !complete) {
      this.emit({ status: 'paused', waitingUntil: null });
      await this.saveState(bookId, 'paused', nextGap(), [...failed]);
      return 'paused';
    }

    if (complete) {
      this.emit({ status: 'running', lastError: options.note ?? null, step: 'indexing' });
      const finished = { ...((await this.storage.getBook(bookId)) ?? book), fetchedPages: stored.size };

      if (book.role === 'dictionary') {
        // A dictionary is looked up, not read: it gets a root index instead
        // of verse and hadith entities.
        await buildRootIndex(this.storage, finished);
      } else {
        // Entity detection runs once over the finished book rather than
        // inside each page's parse. Shamela breaks pages mid-sentence, so a
        // quoted verse can straddle a page boundary — and joining the halves
        // is only possible once the following page exists. Per-page
        // detection would silently miss every one of those.
        await regenerateEntities(this.storage, finished);
      }
    }

    this.emit({ status: complete ? 'complete' : 'failed', waitingUntil: null, secondsLeft: complete ? 0 : null, step: null });
    await this.saveState(bookId, complete ? 'complete' : 'idle', book.totalPages, [...failed]);
    await this.putBookRow(book, {
      fetchedPages: stored.size,
      importStatus: complete ? 'complete' : 'in-progress',
    });
    return complete ? 'complete' : 'failed';
  }

  // ---- the fast import from turath.io ----------------------------------------

  private async importTurath(preview: BookPreview): Promise<CrawlOutcome> {
    const refusal = turathRefusal(await this.storage.getBook(preview.bookId));
    if (refusal) throw new TurathRefusedError(refusal);
    return this.turathInto(null, preview);
  }

  /**
   * Download, convert and store a turath book: a new one from its preview
   * (falling back to the Shamela crawl when turath cannot supply it), or one
   * already imported from turath (`existing`), converted again whole and
   * written over its rows — same ids, same text — when it was paused or
   * stopped part-way.
   */
  private async turathInto(existing: Book | null, preview: BookPreview | null): Promise<CrawlOutcome> {
    const bookId = existing?.id ?? preview!.bookId;
    const shamelaId = existing?.shamelaId ?? preview!.shamelaId;
    this.progress = {
      bookId,
      status: 'running',
      currentPage: 0,
      fetchedPages: existing?.fetchedPages ?? 0,
      totalPages: existing?.totalPages ?? preview!.totalPages,
      failedPages: [],
      lastError: null,
      pagesPerSecond: null,
      secondsLeft: null,
      allowedRate: this.pace.maxPerSecond,
      waitingUntil: null,
      source: 'turath',
      step: 'downloading',
    };
    for (const listener of this.listeners) listener(this.progress);

    const download = await downloadTurathBook(this.http, shamelaId, this.pauseSignal?.signal);
    if ('paused' in download) {
      // Paused while the file was on the wire: nothing was written. A book
      // already here resumes from turath later; a new one is not in the
      // library at all, so there is nothing to resume, and the panel says so.
      if (existing) {
        await this.saveState(bookId, 'paused', 1, []);
        this.emit({ status: 'paused', step: null });
      } else {
        this.emit({ status: 'failed', step: null, lastError: 'Stopped before anything was stored. Look the book up again to import it.' });
      }
      return 'paused';
    }
    let converted: ConvertedBook | null = null;
    let problem = 'problem' in download ? download.problem : '';
    if ('file' in download) {
      this.emit({ step: 'converting', totalPages: download.file.pages.length });
      try {
        converted = await convertTurathBook(
          { id: bookId, structureProfile: existing?.structureProfile ?? preview!.structureProfile },
          download.file,
          (done) => this.emit({ currentPage: done }),
        );
      } catch (error) {
        problem = `turath.io’s file could not be converted (${error instanceof Error ? error.message : String(error)})`;
      }
    }

    if (!converted) {
      if (existing) throw new Error(`${problem}. The pages already stored are kept.`);
      // Nothing written yet, so the Shamela crawl takes over cleanly.
      await createBookFromPreview(this.storage, preview!, 'shamela');
      return this.crawl(bookId, { note: `${problem}, so the book is being crawled from Shamela instead.` });
    }

    // Looked for again: a catalog batch or Add book could have created it
    // from Shamela while the file was downloading, and turath's pages must
    // not go into a Shamela book (review of faster import step 2).
    if (!existing) {
      const refusal = turathRefusal(await this.storage.getBook(bookId));
      if (refusal) throw new TurathRefusedError(refusal);
    }
    const book =
      existing ??
      (await createBookFromPreview(
        this.storage,
        { ...preview!, toc: converted.toc, totalPages: converted.totalPages, volumeStarts: converted.volumeStarts },
        'turath',
      ));

    // Written in batches like the crawl's — blocks before pages, then the
    // crawl state and the book row — so "Read what has arrived" works and a
    // pause keeps what is in.
    this.emit({ step: 'storing', currentPage: 0, totalPages: converted.totalPages });
    let stored = 0;
    for (let at = 0; at < converted.pages.length; at += TURATH_BATCH_PAGES) {
      if (this.paused) {
        await this.saveState(bookId, 'paused', at + 1, []);
        await this.putBookRow(book, { fetchedPages: stored });
        this.emit({ status: 'paused', step: null });
        return 'paused';
      }
      const batch = converted.pages.slice(at, at + TURATH_BATCH_PAGES);
      await this.storage.putBlocks(batch.flatMap((entry) => entry.blocks));
      await this.storage.putPages(batch.map((entry) => entry.page));
      stored = at + batch.length;
      await this.saveState(bookId, 'running', stored + 1, []);
      await this.putBookRow(book, { fetchedPages: stored, totalPages: converted.totalPages });
      this.emit({ fetchedPages: stored, currentPage: stored });
    }

    this.emit({ step: 'indexing' });
    const finished = { ...((await this.storage.getBook(bookId)) ?? book), fetchedPages: stored };
    if (finished.role === 'dictionary') await buildRootIndex(this.storage, finished);
    else await regenerateEntities(this.storage, finished);

    await this.saveState(bookId, 'complete', converted.totalPages, []);
    await this.putBookRow(book, { fetchedPages: stored, importStatus: 'complete' });
    this.emit({ status: 'complete', step: null, secondsLeft: 0 });
    return 'complete';
  }

  /**
   * The book row with a crawl's fields changed, read again first: the owner
   * can open the book and change its settings while it imports, and writing
   * back the copy read at the start would undo that.
   */
  private async putBookRow(book: Book, patch: Partial<Book>): Promise<void> {
    const latest = (await this.storage.getBook(book.id)) ?? book;
    await this.storage.putBook({ ...latest, ...patch });
  }

  /** Pages a second over the last SPEED_WINDOW_MS, and the time left at that speed. */
  private speed(storedAt: number[], remaining: number): Pick<CrawlProgress, 'pagesPerSecond' | 'secondsLeft'> {
    const now = this.clock.now();
    while (storedAt.length > 0 && now - storedAt[0] > SPEED_WINDOW_MS) storedAt.shift();
    // Ten pages and five seconds at least, or the first few read as a burst.
    if (storedAt.length < 10) return { pagesPerSecond: null, secondsLeft: null };
    const span = Math.max(now - storedAt[0], 5000) / 1000;
    const pagesPerSecond = (storedAt.length - 1) / span;
    return { pagesPerSecond, secondsLeft: Math.round(remaining / pagesPerSecond) };
  }

  private async saveState(
    bookId: string,
    status: 'idle' | 'running' | 'paused' | 'complete',
    nextPage: number,
    failedPages: number[],
  ): Promise<void> {
    await this.storage.putCrawlState({
      bookId,
      status,
      nextPage,
      failedPages,
      updatedAt: Date.now(),
    });
  }
}
