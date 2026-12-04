import { useCallback, useEffect, useMemo, useRef } from 'react';

// Reading mode's taps, told apart from a double-tap.
//
// A double-tap opens the dictionary, in Reading mode as in Study, and the browser
// delivers it as two clicks and then a dblclick. Acted on at once, the first
// click would open the paragraph's quick translation and the second close it,
// so every dictionary lookup would flicker the paragraph under the finger. So a
// tap waits READING_TAP_DELAY_MS before it counts; a second click on the same
// target inside that time cancels it, and the dblclick does the rest
// (docs/plans/lecture-mode.md, D5). Since selection step P5 a tap on a verse,
// ḥadīth or name in Reading mode is its paragraph's too, so the target is
// always the paragraph. Where a double-tap selects its word (Chrome on a
// desktop) the second click is refused by the tap rule and never gets here;
// the dblclick itself cancels the waiting tap then (useSelectionController).
// In Study a tap on plain text does nothing, which is why only Reading mode
// needs this. `event.detail` (the click count) was the alternative:
// it is not reliable in Android WebViews, where DuckDuckGo runs. 300 ms is
// about the double-tap interval Android itself uses; a shorter wait would let
// a slow double-tap through as a tap. The delay is what a tap costs, and it
// is the owner's to judge on the tablet (M).

export const READING_TAP_DELAY_MS = 300;

/**
 * Returns `tap(key, act)`: `act` runs READING_TAP_DELAY_MS later unless
 * another tap with the same key arrives first, in which case neither runs. A
 * tap with another key lets a waiting one run at once and then waits itself:
 * two paragraphs tapped in quick succession are two taps, not a double-tap.
 * And `cancel()`, which drops a waiting tap: switching to Study inside the
 * wait must not open a paragraph, and spend a request, from Study.
 */
export function useSingleTap(): { tap: (key: string, act: () => void) => void; cancel: () => void } {
  const pending = useRef<{ key: string; act: () => void; timer: number } | null>(null);

  useEffect(
    () => () => {
      if (pending.current) window.clearTimeout(pending.current.timer);
    },
    [],
  );

  const tap = useCallback((key: string, act: () => void) => {
    const waiting = pending.current;
    if (waiting) {
      window.clearTimeout(waiting.timer);
      pending.current = null;
      if (waiting.key === key) return;
      waiting.act();
    }
    const timer = window.setTimeout(() => {
      pending.current = null;
      act();
    }, READING_TAP_DELAY_MS);
    pending.current = { key, act, timer };
  }, []);

  const cancel = useCallback(() => {
    if (pending.current) window.clearTimeout(pending.current.timer);
    pending.current = null;
  }, []);

  return useMemo(() => ({ tap, cancel }), [tap, cancel]);
}
