// Keeping the screen on while a book imports.
//
// A crawl runs in the page: when the tablet's screen goes off, Chrome on
// Android freezes the tab within a minute or so and the crawl stops where it
// is (it resumes on return, from what was stored, but the owner came back to
// find it had done nothing). The Screen Wake Lock API keeps the screen on
// while the app is visible. The browser drops the lock by itself whenever the
// page is hidden — another app in front, the tab switched — so it is asked for
// again each time the page becomes visible while an import still wants it.
//
// Behind an interface because the planned Android build (Capacitor) will run
// the download in a native background service that keeps working with the
// app closed; there this becomes a no-op, or the service's own notification.

export interface KeepAwake {
  /** An import has started: keep the screen on until `release`. */
  hold(): void;
  /** It paused, finished or failed. */
  release(): void;
}

export class ScreenWakeLock implements KeepAwake {
  private wanted = false;
  private sentinel: WakeLockSentinel | null = null;
  private requesting = false;

  constructor() {
    if (typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', () => {
      if (this.wanted && document.visibilityState === 'visible') void this.request();
    });
  }

  hold(): void {
    this.wanted = true;
    void this.request();
  }

  release(): void {
    this.wanted = false;
    const sentinel = this.sentinel;
    this.sentinel = null;
    // A release can fail if the browser already dropped it; nothing to do then.
    void sentinel?.release().catch(() => undefined);
  }

  private async request(): Promise<void> {
    if (this.requesting || (this.sentinel && !this.sentinel.released)) return;
    // Missing in older WebViews, and refused on a hidden page or without a
    // user gesture in some; the import runs either way, only without it.
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    this.requesting = true;
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      if (this.wanted) this.sentinel = sentinel;
      else void sentinel.release().catch(() => undefined);
    } catch {
      // Not allowed now (hidden, battery saver); the next visibilitychange tries again.
    } finally {
      this.requesting = false;
    }
  }
}

/** For the checks and for any host that has no screen to keep on. */
export const NO_KEEP_AWAKE: KeepAwake = { hold: () => undefined, release: () => undefined };
