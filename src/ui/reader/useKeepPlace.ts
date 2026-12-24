import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import type { useWindowVirtualizer } from '@tanstack/react-virtual';
import type { Block } from '../../types';

// Keeps the block being read under the header when the text column changes
// width: the screen turned, the window resized, the card panel dragged, shown
// or hidden (FOUND_ISSUES 252).
//
// Every paragraph wraps anew at a new width, so everything above the reader
// changes height, thousands of blocks of it deep in a long book. The
// virtualizer does not notice: it asks for the estimates again only when
// something else makes it rebuild, and it keeps the heights measured at the
// old width. The page then stood still while the text under it moved, by 5 to
// 13 pages on turning the screen and by up to 400 on turning it back.

/** How long a held place must need no correction before it is let go, in ms. */
const HOLD_MS = 400;
/**
 * A jump this recent is still being settled (`settleOn`, blockLayout.ts), and
 * the block it is going to is the one to keep, not the one it left.
 */
const JUMP_MS = 500;

/** What was being read: the block, and how much of it had passed the header. */
interface Place {
  blockId: string;
  /**
   * The share of the block above the header's lower edge, which means the same
   * line at another width; or, above the first block's start, the pixels to it.
   */
  gone: { share: number } | { px: number };
}

export function useKeepPlace({
  virtualizer,
  listRef,
  blocks,
  indexById,
  columnWidth,
  topInset,
  topIndex,
  settle,
}: {
  virtualizer: ReturnType<typeof useWindowVirtualizer>;
  listRef: RefObject<HTMLDivElement | null>;
  blocks: Block[];
  indexById: Map<string, number>;
  /** The measured width the current estimates were made for. */
  columnWidth: number;
  topInset: number;
  /** The first block on screen below the header: the one being read. */
  topIndex: number | undefined;
  settle: (index: number, align: 'start' | 'center') => void;
}): {
  jumpTo: (index: number, align: 'start' | 'center') => void;
  /** Whether the page is being moved to keep the place, not by the reader. */
  isHolding: () => boolean;
} {
  const placeRef = useRef<Place | null>(null);
  const holdingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const jumpRef = useRef<{ index: number; align: 'start' | 'center'; at: number } | null>(null);
  const widthRef = useRef(columnWidth);

  const letGo = useCallback(() => {
    clearTimeout(timerRef.current);
    if (!holdingRef.current) return;
    holdingRef.current = false;
    virtualizer.shouldAdjustScrollPositionOnItemSizeChange = undefined;
  }, [virtualizer]);

  const hold = useCallback(() => {
    holdingRef.current = true;
    // While a place is held the scroll position is set from it. The
    // virtualizer's own corrections, one per resized row above the screen,
    // would be added on top.
    virtualizer.shouldAdjustScrollPositionOnItemSizeChange = () => false;
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(letGo, HOLD_MS);
  }, [virtualizer, letGo]);

  // The width changed: forget every height and estimate afresh, then measure
  // the rows that are mounted. They are measured here because the browser may
  // already have reported their new size, before the old ones were forgotten,
  // and it reports a size once. By `resizeItem`, not `measureElement`, which
  // measures nothing for 150 ms after any scroll, the hold's own included: a
  // panel dragged in quick steps was left with gaps between its paragraphs.
  useLayoutEffect(() => {
    if (widthRef.current === columnWidth) return;
    widthRef.current = columnWidth;
    if (!placeRef.current) return;
    hold();
    virtualizer.measure();
    virtualizer.getTotalSize(); // Rebuilds, so each row is compared with its new estimate.
    listRef.current
      ?.querySelectorAll<HTMLElement>(':scope > [data-index]')
      .forEach((row) => virtualizer.resizeItem(Number(row.dataset.index), row.getBoundingClientRect().height));
    const jump = jumpRef.current;
    if (jump && performance.now() - jump.at < JUMP_MS) {
      letGo();
      settle(jump.index, jump.align);
    }
  }, [columnWidth, virtualizer, listRef, hold, letGo, settle]);

  // On every render, since each one can carry new heights: put a held place
  // back where it was, or, with none held, note the place.
  useLayoutEffect(() => {
    if (holdingRef.current) {
      const place = placeRef.current;
      const index = place ? indexById.get(place.blockId) : undefined;
      const item = index === undefined ? undefined : virtualizer.measurementsCache[index];
      if (!place || !item) return;
      const into = 'px' in place.gone ? place.gone.px : place.gone.share * item.size;
      const target = Math.max(0, item.start + into - topInset);
      if (Math.abs(window.scrollY - target) <= 1) return;
      hold();
      virtualizer.scrollToOffset(target);
      return;
    }
    // Between the screen turning and the new width reaching this component,
    // the positions here are still the old width's.
    const width = Math.round(listRef.current?.getBoundingClientRect().width ?? 0);
    if (width !== columnWidth || widthRef.current !== columnWidth) return;
    const item = topIndex === undefined ? undefined : virtualizer.measurementsCache[topIndex];
    const block = topIndex === undefined ? undefined : blocks[topIndex];
    if (!item || !block || item.size <= 0) return;
    const into = (virtualizer.scrollOffset ?? 0) + topInset - item.start;
    placeRef.current = {
      blockId: block.id,
      gone: into < 0 ? { px: into } : { share: into / item.size },
    };
  });

  // The reader's own touch, wheel or key ends the hold: from then on the page
  // is where he puts it.
  useEffect(() => {
    const events = ['pointerdown', 'touchstart', 'wheel', 'keydown'] as const;
    const onInput = () => {
      jumpRef.current = null;
      letGo();
    };
    for (const name of events) window.addEventListener(name, onInput, { capture: true, passive: true });
    return () => {
      for (const name of events) window.removeEventListener(name, onInput, { capture: true });
      letGo();
    };
  }, [letGo]);

  const jumpTo = useCallback(
    (index: number, align: 'start' | 'center') => {
      letGo();
      jumpRef.current = { index, align, at: performance.now() };
      settle(index, align);
    },
    [letGo, settle],
  );

  const isHolding = useCallback(() => holdingRef.current, []);

  return { jumpTo, isHolding };
}
