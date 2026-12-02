// The pace of a Shamela crawl: how many page requests may be in flight, how
// often a new one may start, and how that changes when Shamela pushes back.
//
// Shamela is a free scholarly library, and this crawls it page by page. Do not
// hammer it. Until December 2026 that meant one request at a time with a
// fixed 300–500 ms pause after each, which on the owner's tablet measured
// about one page a second — an hour for the six volumes of 9260 — almost all
// of it spent waiting: a page answers in ~200–800 ms through the proxy and
// parses in a few. The owner's decision (2026-12-02) is a ceiling of four
// pages a second with at most three requests in flight, which keeps the
// crawl well below what one reader clicking through the site's own pager at
// speed would send, and makes the same book about fifteen minutes.
//
// The ceiling is not a target to hold whatever happens. Shamela publishes no
// limits, so the crawl listens instead: a 429, a 5xx or a timeout halves the
// rate at once (once per episode — three requests in flight that all come
// back 429 are one signal, not three), a Retry-After holds every new request
// until it has passed, and the rate climbs back only slowly, half a page a
// second for every fifty pages that come back clean, so a server that pushed
// back once is not met again at full speed a moment later. Retry-After
// reaches the page through the proxy only because its `/shamela` route
// exposes the header (proxy/worker.js); a deployed Worker older than that
// drops it, and only the halving applies.
//
// Pure and clock-injected, so `npm run verify` drives it with a fake clock
// (check V, "rate limiter").

export interface PaceClock {
  now(): number;
  /** Resolves after `ms`, or early if `signal` aborts (it never rejects). */
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
}

export const realClock: PaceClock = {
  now: () => Date.now(),
  sleep: (ms, signal) =>
    new Promise<void>((resolve) => {
      if (signal?.aborted || ms <= 0) return resolve();
      const timer = setTimeout(done, ms);
      function done() {
        clearTimeout(timer);
        signal?.removeEventListener('abort', done);
        resolve();
      }
      signal?.addEventListener('abort', done);
    }),
};

export interface PaceSettings {
  /** Requests waiting on an answer at once. */
  maxInFlight: number;
  /** The ceiling, in requests a second. */
  maxPerSecond: number;
  /** The floor a run of back-offs stops at. */
  minPerSecond: number;
  /** Clean answers in a row before the rate is raised a step. */
  recoverAfter: number;
  /** How much one step raises it, in requests a second. */
  recoverStep: number;
  /**
   * The longest Retry-After honoured as given. A longer one is held to this:
   * the crawl keeps the screen awake and the owner watching, and an hour's
   * silence would read as a hang. The halved rate still applies after it.
   */
  maxHoldMs: number;
}

/** The owner's numbers, 2026-12-02: three in flight, four a second at most. */
export const SHAMELA_PACE: PaceSettings = {
  maxInFlight: 3,
  maxPerSecond: 4,
  minPerSecond: 0.25,
  recoverAfter: 50,
  recoverStep: 0.5,
  maxHoldMs: 5 * 60 * 1000,
};

/** One request's permission to go, handed back with how it went. */
export interface PaceTicket {
  readonly startedAt: number;
}

export type PaceOutcome =
  /** An answer that says nothing about load: a 200, or a 404 for a page that is not there. */
  | { kind: 'clean' }
  /** A 429, a 5xx or a timeout. `retryAfterMs` from the response's Retry-After, if it had one. */
  | { kind: 'throttled'; retryAfterMs: number | null }
  /** Neither: the request never got an answer (offline), or was given up before it went. */
  | { kind: 'neutral' };

export class RateLimiter {
  private readonly settings: PaceSettings;
  private readonly clock: PaceClock;
  private allowed: number;
  private inFlight = 0;
  /** Earliest moment the next request may start. */
  private nextStart = 0;
  /** A Retry-After being honoured: nothing starts before this. */
  private holdUntil = 0;
  /** When the rate was last cut; a throttle from a request started before it is the same episode. */
  private lastCutAt = -Infinity;
  private cleanRun = 0;
  private readonly slotWaiters: (() => void)[] = [];

  constructor(settings: PaceSettings = SHAMELA_PACE, clock: PaceClock = realClock) {
    this.settings = settings;
    this.clock = clock;
    this.allowed = settings.maxPerSecond;
  }

  /** Requests a second allowed now. */
  get rate(): number {
    return this.allowed;
  }

  /** When a Retry-After is holding every request back, until when; else null. */
  get heldUntil(): number | null {
    return this.holdUntil > this.clock.now() ? this.holdUntil : null;
  }

  get active(): number {
    return this.inFlight;
  }

  /**
   * Wait for a free slot and this request's turn, then hold the slot until
   * `release`. Resolves null when `signal` aborts first (a pause), with no
   * slot held.
   */
  async acquire(signal?: AbortSignal): Promise<PaceTicket | null> {
    if (signal?.aborted) return null;
    if (this.inFlight >= this.settings.maxInFlight) {
      // Handed a slot directly by `release`, which leaves the count as it was.
      const got = await new Promise<boolean>((resolve) => {
        const onAbort = () => {
          const index = this.slotWaiters.indexOf(grant);
          if (index >= 0) this.slotWaiters.splice(index, 1);
          resolve(false);
        };
        const grant = () => {
          signal?.removeEventListener('abort', onAbort);
          resolve(true);
        };
        this.slotWaiters.push(grant);
        signal?.addEventListener('abort', onAbort, { once: true });
      });
      if (!got) return null;
    } else {
      this.inFlight++;
    }

    // Each start reserves the next one's earliest moment, so requests that
    // queue up together still go out evenly spaced rather than in a burst.
    for (;;) {
      const now = this.clock.now();
      const at = Math.max(now, this.nextStart, this.holdUntil);
      if (at <= now) break;
      await this.clock.sleep(at - now, signal);
      if (signal?.aborted) {
        this.freeSlot();
        return null;
      }
    }
    const startedAt = this.clock.now();
    this.nextStart = startedAt + 1000 / this.allowed;
    return { startedAt };
  }

  /** Give the slot back and say how the request went. */
  release(ticket: PaceTicket, outcome: PaceOutcome): void {
    const now = this.clock.now();
    if (outcome.kind === 'clean') {
      this.cleanRun++;
      if (this.cleanRun >= this.settings.recoverAfter) {
        this.cleanRun = 0;
        this.allowed = Math.min(this.settings.maxPerSecond, this.allowed + this.settings.recoverStep);
      }
    } else if (outcome.kind === 'throttled') {
      this.cleanRun = 0;
      if (ticket.startedAt >= this.lastCutAt) {
        this.allowed = Math.max(this.settings.minPerSecond, this.allowed / 2);
        this.lastCutAt = now;
      }
      if (outcome.retryAfterMs !== null && outcome.retryAfterMs > 0) {
        this.holdUntil = Math.max(this.holdUntil, now + Math.min(outcome.retryAfterMs, this.settings.maxHoldMs));
      }
      // The slower spacing starts now, not after a request reserved at the old one.
      this.nextStart = Math.max(this.nextStart, now + 1000 / this.allowed);
    }
    this.freeSlot();
  }

  private freeSlot(): void {
    const next = this.slotWaiters.shift();
    if (next) next();
    else this.inFlight--;
  }
}

/** Retry-After in milliseconds: seconds, or an HTTP date read from now. Null when absent or unreadable. */
export function retryAfterMs(value: string | undefined, now: number): number | null {
  if (value === undefined || value.trim() === '') return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - now) : null;
}
