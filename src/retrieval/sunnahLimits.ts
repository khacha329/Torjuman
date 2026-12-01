// The app's own count of requests to api.sunnah.com, so it stays inside the
// limits sunnah.com set when it issued the owner's key (their email, December
// 2026): 5 requests a second and 5,000 a day.
//
// Why the app counts at all. sunnah.com answers an over-limit request with an
// error, and the key could be withdrawn for repeated overruns; the owner's
// key is shared by every device he uses, and nothing on sunnah.com's side
// tells a browser how much of the day is left. So the app keeps its own
// count and stops short:
//
//   - a second: at most 5. A sixth request in the same second waits for the
//     oldest of the five to be a second old. That is a pause of under a
//     second inside the same lookup, not a queue: nothing is kept for later.
//     A request is counted when its place is taken, so one whose sheet is
//     closed during the pause is still sent and still counted.
//   - a day: at most 4,500, counted in localStorage per UTC day, so a reload
//     does not reset it. 500 under sunnah.com's 5,000 because the count is
//     per device and the key is not: a second tablet, or the harness, spends
//     from the same 5,000 without this device knowing. At the cap sunnah.com
//     is not asked again until the next UTC day. Nothing is queued, the card
//     says why it has no sunnah.com English, and cached records still show.
//
// Every request sent is counted, whatever its answer: sunnah.com counts the
// ones that fail too. A request is counted before it is sent, so two lookups
// running at once cannot both take the last slot.
//
// The day is UTC because sunnah.com's day is not stated; UTC is the common
// default for an API gateway's quota, and a day that resets a few hours
// late errs the safe way more often than not. Not measured.

import { delay } from '../lib/delay';

/** sunnah.com's limit a second (their email). */
export const SUNNAH_PER_SECOND = 5;

/** The app's limit a day: sunnah.com allows 5,000; see the header for the 500 kept back. */
export const SUNNAH_PER_DAY = 4_500;

/** The localStorage entry holding today's count, as `{"day":"2026-12-01","count":12}`. */
export const SUNNAH_COUNT_ENTRY = 'shamela-reader.sunnah-requests';

/** The slice of localStorage the counter needs, so the checks can run without a browser. */
export interface CounterStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

const browserStore: CounterStore = {
  get: (key) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set: (key, value) => {
    try {
      localStorage.setItem(key, value);
    } catch {
      // A browser that refuses storage (private mode, quota) keeps the
      // per-second limit, which is in memory, and loses the daily count. The
      // alternative — refusing every request — would punish the owner for a
      // browser setting; sunnah.com's own limit still applies behind it.
    }
  },
};

/** The UTC day a moment falls in, as `2026-12-01`. */
export function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

export class SunnahLimiter {
  /** When each of the last few requests was sent (ms), oldest first. */
  private readonly recent: number[] = [];

  private readonly store: CounterStore;
  private readonly now: () => number;
  private readonly wait: (ms: number) => Promise<void>;

  constructor(
    store: CounterStore = browserStore,
    now: () => number = Date.now,
    wait: (ms: number) => Promise<void> = delay,
  ) {
    this.store = store;
    this.now = now;
    this.wait = wait;
  }

  /** Requests counted today (UTC), from the stored entry; 0 for another day's or an unreadable one. */
  countToday(): number {
    const raw = this.store.get(SUNNAH_COUNT_ENTRY);
    if (!raw) return 0;
    try {
      const parsed = JSON.parse(raw) as { day?: unknown; count?: unknown };
      return parsed.day === utcDay(this.now()) && typeof parsed.count === 'number' && parsed.count >= 0
        ? parsed.count
        : 0;
    } catch {
      return 0;
    }
  }

  /** Whether today's cap is reached, so sunnah.com is not asked again today. */
  capReached(): boolean {
    return this.countToday() >= SUNNAH_PER_DAY;
  }

  /**
   * Take one request's place: false at the daily cap (send nothing), true
   * once the request may be sent, after any wait the per-second limit needs.
   * The request is counted here, before it is sent.
   */
  async take(): Promise<boolean> {
    const count = this.countToday();
    if (count >= SUNNAH_PER_DAY) return false;
    const start = this.now();
    this.store.set(SUNNAH_COUNT_ENTRY, JSON.stringify({ day: utcDay(start), count: count + 1 }));

    // The slot is reserved now, at the time it will be sent, so a lookup that
    // starts while this one waits lines up behind it rather than beside it.
    while (this.recent.length > 0 && this.recent[0] <= start - 1_000) this.recent.shift();
    const sendAt =
      this.recent.length < SUNNAH_PER_SECOND
        ? start
        : this.recent[this.recent.length - SUNNAH_PER_SECOND] + 1_000;
    this.recent.push(Math.max(start, sendAt));
    this.recent.sort((a, b) => a - b);
    if (sendAt > start) await this.wait(sendAt - start);
    return true;
  }
}

/** The app's one limiter: one per page, so every lookup shares the counts. */
export const sunnahLimiter = new SunnahLimiter();
