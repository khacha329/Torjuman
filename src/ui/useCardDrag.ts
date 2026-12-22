import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MouseEvent, PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { HOLD_MS, SLOP_PX, swallowNextClick } from './useLongPress';

// Drag to reorder the Library's book cards, with Pointer Events and nothing
// else (docs/plans/ui-feedback.md, D3; README "Arranging the library"). Two
// hooks: `useCardDrag` is the gesture on one card, and `useDropTargets` is the
// screen's half — where a drop would land, the bar that shows it, the copy of
// the card that follows the pointer, and the scroll at the box's edges.
//
// The gesture, by pointer:
//   - Touch and pen: a press held HOLD_MS without drifting more than SLOP_PX
//     lifts the card. Lifted and let go without moving, it opens the book's
//     menu, as a long press always has (the owner's Q14); lifted and moved,
//     it drags. A finger that moves before the hold is up was scrolling, and
//     the press is dropped, so the browser scrolls the Library as before.
//   - Mouse: a move of more than MOUSE_DRAG_PX with the main button down
//     drags at once, with no hold (Q12) — a mouse does not scroll by
//     dragging, so there is nothing to tell apart. A press without movement
//     is a click, so the title still opens the book; a held press still
//     lifts the card and opens the menu when let go; a right-click opens it.
//
// Why the tablet's scroll survives. The card keeps the default
// `touch-action`, which lets the browser pan the Library vertically from a
// swipe that starts on it. Only once the card is lifted does a `touchmove`
// listener on the card call `preventDefault`, which stops the pan the browser
// would otherwise start. It must be a native, non-passive listener attached
// before the touch starts: React's touch handlers are passive, and Chromium
// decides at `touchstart` whether a touch's moves can be cancelled at all, so
// a listener added on lifting would be too late. The page therefore stops
// scrolling only after a deliberate, still, half-second hold. And a hold
// that starts no text selection: the card is `select-none` with
// `-webkit-touch-callout: none` while arranging, and `contextmenu` is always
// cancelled — and taken as the lift when it comes during a press, since
// Android's own long press fires it at about the moment our timer does.
//
// Once lifted the card takes pointer capture, so every move comes to it
// wherever the finger goes; the moves and the lift are heard at the window,
// so a mouse that leaves the card before it has moved far enough to drag
// still ends the press. The click that follows the lift is dropped at the
// window (`swallowNextClick`, as after a long press), but only where one
// comes: after a lift without moving (the menu), and after a mouse's drag,
// where it would land on whatever is under the pointer. A touch that has
// moved makes no click, and arming the window for one anyway ate the next
// real tap — measured: verify:library's tap on a folder heading right after a
// touch drop did nothing. `pointercancel` (the system took the gesture) and
// Escape end a drag with nothing written.

/** How far a held mouse button must move before it drags, in CSS pixels. */
const MOUSE_DRAG_PX = 6;
/** How close to the box's top or bottom edge the pointer scrolls it, in CSS pixels. */
const EDGE_PX = 48;
/** The fastest the box scrolls while dragging, in CSS pixels per frame. */
const MAX_SCROLL_PX = 16;
/** The drop bar's thickness, in CSS pixels. */
const BAR_PX = 3;

export interface DragPoint {
  x: number;
  y: number;
}

/** What a card's drag tells the screen. */
export interface CardDragEvents {
  /** The pointer has started dragging `card`. */
  onDragStart: (point: DragPoint, card: HTMLElement) => void;
  onDragMove: (point: DragPoint) => void;
  /** Let go while dragging: the screen drops it where the pointer is. */
  onDragEnd: (point: DragPoint) => void;
  /** Escape, `pointercancel`, or the card gone: nothing is written. */
  onDragCancel: () => void;
}

/** How the card should look: as it is, lifted (held, not yet moved), or left behind by a drag. */
export type CardDragState = 'idle' | 'lifted' | 'dragging';

type Phase = 'idle' | 'pressing' | 'lifted' | 'dragging' | 'cancelled';

interface Press {
  pointerId: number;
  /** A mouse drags without a hold; touch and pen need one. */
  mouse: boolean;
  origin: DragPoint;
  last: DragPoint;
  /** Where the pointer was when the card lifted; a drag is measured from here. */
  liftedAt: DragPoint;
}

export interface CardDragHandlers {
  onPointerDown: (event: ReactPointerEvent) => void;
  onContextMenu: (event: MouseEvent) => void;
}

const distance = (a: DragPoint, b: DragPoint) => Math.hypot(a.x - b.x, a.y - b.y);

export function useCardDrag(
  options: CardDragEvents & { onLongPress: () => void; enabled: boolean },
): {
  ref: RefObject<HTMLDivElement | null>;
  handlers: CardDragHandlers | Record<string, never>;
  state: CardDragState;
} {
  const ref = useRef<HTMLDivElement>(null);
  const phase = useRef<Phase>('idle');
  const press = useRef<Press | null>(null);
  const timer = useRef<number | null>(null);
  const detach = useRef<(() => void) | null>(null);
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });
  const [state, setState] = useState<CardDragState>('idle');

  const clearTimer = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };

  const finish = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    detach.current?.();
    detach.current = null;
    press.current = null;
    phase.current = 'idle';
    setState('idle');
  }, []);

  // A card unmounted in the middle of a drag (its book deleted by another
  // tab, say) must not leave the screen's copy of it following nothing.
  useEffect(
    () => () => {
      const was = phase.current;
      finish();
      if (was === 'dragging') latest.current.onDragCancel();
    },
    [finish],
  );

  const enabled = options.enabled;
  useEffect(() => {
    const element = ref.current;
    if (!element || !enabled) return;
    const onTouchMove = (event: TouchEvent) => {
      const held = phase.current === 'lifted' || phase.current === 'dragging' || phase.current === 'cancelled';
      if (held && event.cancelable) event.preventDefault();
    };
    element.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => element.removeEventListener('touchmove', onTouchMove);
  }, [enabled]);

  const capture = (pointerId: number) => {
    // Throws if the pointer has already gone (lifted in the same instant);
    // the window still hears the lift, so nothing is lost.
    try {
      ref.current?.setPointerCapture(pointerId);
    } catch {
      /* the pointer is no longer active */
    }
  };

  const lift = () => {
    const current = press.current;
    if (!current || phase.current !== 'pressing') return;
    clearTimer();
    current.liftedAt = current.last;
    phase.current = 'lifted';
    setState('lifted');
    capture(current.pointerId);
  };

  const startDrag = (point: DragPoint) => {
    const current = press.current;
    const card = ref.current;
    if (!current || !card) return;
    clearTimer();
    phase.current = 'dragging';
    setState('dragging');
    capture(current.pointerId);
    latest.current.onDragStart(point, card);
  };

  const begin = (event: ReactPointerEvent) => {
    const point = { x: event.clientX, y: event.clientY };
    press.current = {
      pointerId: event.pointerId,
      mouse: event.pointerType === 'mouse',
      origin: point,
      last: point,
      liftedAt: point,
    };
    phase.current = 'pressing';
    timer.current = window.setTimeout(lift, HOLD_MS);

    const ours = (pointerEvent: PointerEvent) => press.current?.pointerId === pointerEvent.pointerId;
    const onMove = (pointerEvent: PointerEvent) => {
      const current = press.current;
      if (!current || !ours(pointerEvent)) return;
      const at = { x: pointerEvent.clientX, y: pointerEvent.clientY };
      current.last = at;
      if (phase.current === 'pressing') {
        const moved = distance(at, current.origin);
        if (current.mouse) {
          if (moved > MOUSE_DRAG_PX) startDrag(at);
        } else if (moved > SLOP_PX) {
          // A swipe: the browser is scrolling, and will send pointercancel.
          finish();
        }
      } else if (phase.current === 'lifted') {
        if (distance(at, current.liftedAt) > (current.mouse ? MOUSE_DRAG_PX : SLOP_PX)) startDrag(at);
      } else if (phase.current === 'dragging') {
        latest.current.onDragMove(at);
      }
    };
    const onUp = (pointerEvent: PointerEvent) => {
      if (!ours(pointerEvent)) return;
      const was = phase.current;
      const mouse = press.current?.mouse ?? false;
      finish();
      // Heard at the window before the click it produces, wherever the
      // pointer lifts. A press that never lifted the card is a click, and
      // keeps it.
      if (was === 'lifted' || was === 'cancelled' || (was === 'dragging' && mouse)) swallowNextClick();
      if (was === 'dragging') latest.current.onDragEnd({ x: pointerEvent.clientX, y: pointerEvent.clientY });
      else if (was === 'lifted') latest.current.onLongPress();
    };
    const onCancel = (pointerEvent: PointerEvent) => {
      if (!ours(pointerEvent)) return;
      const was = phase.current;
      finish();
      if (was === 'dragging') latest.current.onDragCancel();
    };
    const onKey = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key !== 'Escape') return;
      if (phase.current !== 'lifted' && phase.current !== 'dragging') return;
      keyEvent.preventDefault();
      const was = phase.current;
      // The press stays ours until it lifts, so its last moves and its lift
      // do nothing, and the click its lift makes is dropped.
      phase.current = 'cancelled';
      setState('idle');
      if (was === 'dragging') latest.current.onDragCancel();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey);
    detach.current = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey);
    };
  };

  const handlers: CardDragHandlers = {
    onPointerDown: (event) => {
      // A right-click is `contextmenu`'s; only the main button holds. A
      // second finger while one is down is not a new press.
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (press.current) return;
      begin(event);
    },
    onContextMenu: (event) => {
      event.preventDefault();
      // During a press it is the system's long press, which is ours: it
      // lifts the card, and letting go opens the menu. With no press it is
      // a right-click (its pointerdown is ignored above) or the keyboard's
      // menu key, and opens the menu at once.
      if (phase.current === 'pressing') {
        lift();
        return;
      }
      if (phase.current !== 'idle') return;
      latest.current.onLongPress();
    },
  };

  return { ref, handlers: options.enabled ? handlers : {}, state };
}

/** Where a drop lands: a section, and a place among its other books. */
export interface DropTarget<K extends string> {
  section: K;
  /** Counted without the dragged card, which stays in its grid while dragged. */
  index: number;
}

interface Bar {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Session<K extends string, T> {
  item: T;
  card: HTMLElement;
  point: DragPoint;
  target: DropTarget<K> | null;
  frame: number;
}

/**
 * The screen's half of a card drag. Every section registered with `zone` is
 * a drop target, its heading included (a collapsed or empty folder is only
 * a heading; a drop there goes to the section's top, Q17). The bar and the
 * copy that follows the pointer are positioned by writing their style
 * directly, not through React state, so a drag does not re-render every card
 * on every move; React renders them once, when the drag starts.
 */
export function useDropTargets<K extends string, T>(options: {
  /** The box that scrolls the cards (not the page). */
  box: RefObject<HTMLElement | null>;
  /** Selects the cards inside a zone. */
  cards: string;
  onDrop: (item: T, target: DropTarget<K>) => void;
}): {
  /** The item being dragged, for the copy that follows the pointer. */
  dragging: T | null;
  /** The ref for a section that takes drops. */
  zone: (key: K) => (element: HTMLElement | null) => () => void;
  events: (item: T) => CardDragEvents;
  bar: RefObject<HTMLDivElement | null>;
  ghost: RefObject<HTMLDivElement | null>;
} {
  const zones = useRef(new Map<K, HTMLElement>());
  const session = useRef<Session<K, T> | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });
  const [dragging, setDragging] = useState<T | null>(null);

  const zone = useCallback(
    (key: K) => (element: HTMLElement | null) => {
      if (element) zones.current.set(key, element);
      return () => {
        if (zones.current.get(key) === element) zones.current.delete(key);
      };
    },
    [],
  );

  /** The target under the point, and where its bar goes, in viewport pixels. */
  const targetAt = (point: DragPoint, card: HTMLElement): { target: DropTarget<K>; bar: Bar } | null => {
    const box = latest.current.box.current?.getBoundingClientRect();
    // A section scrolled up under the top bar is not under the pointer.
    if (box && (point.y < box.top || point.y > box.bottom || point.x < box.left || point.x > box.right)) {
      return null;
    }
    for (const [key, element] of zones.current) {
      const area = element.getBoundingClientRect();
      if (point.x < area.left || point.x > area.right || point.y < area.top || point.y > area.bottom) continue;
      const others = Array.from(element.querySelectorAll<HTMLElement>(latest.current.cards)).filter(
        (other) => other !== card,
      );
      if (others.length === 0) {
        // Empty but for the card itself, or a heading alone: its top, and the
        // bar under the heading.
        const heading = element.firstElementChild?.getBoundingClientRect() ?? area;
        return {
          target: { section: key, index: 0 },
          bar: { left: area.left, top: heading.bottom, width: area.width, height: BAR_PX },
        };
      }
      const grid = others[0].parentElement!;
      const style = getComputedStyle(grid);
      // The grid's own direction decides which half of a card is "after" it,
      // so the Library turned right to left would need no change here (Q16).
      const rtl = style.direction === 'rtl';
      const rects = others.map((other) => other.getBoundingClientRect());
      // The number of cards before the pointer in reading order: those whose
      // row it is below, and those in its row whose middle it has passed.
      let index = 0;
      for (const rect of rects) {
        const middle = (rect.left + rect.right) / 2;
        const past = rtl ? point.x < middle : point.x > middle;
        if (point.y > rect.bottom || (point.y >= rect.top && past)) index++;
      }
      const columns = style.gridTemplateColumns.split(' ').filter(Boolean).length;
      const gap = parseFloat(style.columnGap) || 0;
      const rowGap = parseFloat(style.rowGap) || 0;
      const before = rects[index - 1];
      const next = rects[index];
      let drawn: Bar;
      if (columns > 1) {
        // A vertical bar in a row: between two cards of the same row, or, at
        // a row's end, beside the card in the pointer's row — after the last
        // card of one row and before the first of the next are the same
        // place, and the bar is drawn where the pointer is.
        let x: number;
        let row: DOMRect;
        if (before && next && before.top === next.top) {
          x = rtl ? (before.left + next.right) / 2 : (before.right + next.left) / 2;
          row = next;
        } else if (before && (!next || point.y <= before.bottom)) {
          x = rtl ? before.left - gap / 2 : before.right + gap / 2;
          row = before;
        } else {
          x = rtl ? next!.right + gap / 2 : next!.left - gap / 2;
          row = next!;
        }
        drawn = { left: x - BAR_PX / 2, top: row.top, width: BAR_PX, height: row.height };
      } else {
        // One column: a horizontal bar between two cards.
        const y =
          before && next
            ? (before.bottom + next.top) / 2
            : next
              ? next.top - rowGap / 2
              : before!.bottom + rowGap / 2;
        const edge = next ?? before!;
        drawn = { left: edge.left, top: y - BAR_PX / 2, width: edge.width, height: BAR_PX };
      }
      return { target: { section: key, index }, bar: drawn };
    }
    return null;
  };

  /** Recomputes the target and redraws the bar and the copy. */
  const update = () => {
    const current = session.current;
    if (!current) return;
    const found = targetAt(current.point, current.card);
    current.target = found?.target ?? null;
    const box = latest.current.box.current?.getBoundingClientRect();
    const line = bar.current;
    if (line) {
      // Clipped to the box, so a bar beside a card half under the top bar
      // does not draw over it.
      const shown = found?.bar;
      const top = shown && box ? Math.max(shown.top, box.top) : shown?.top;
      const bottom = shown && box ? Math.min(shown.top + shown.height, box.bottom) : undefined;
      if (shown && top !== undefined && (bottom === undefined || bottom > top)) {
        line.style.display = 'block';
        line.style.left = `${shown.left}px`;
        line.style.top = `${top}px`;
        line.style.width = `${shown.width}px`;
        line.style.height = `${(bottom ?? shown.top + shown.height) - top}px`;
      } else {
        line.style.display = 'none';
      }
    }
    if (ghost.current) {
      // Above the pointer, so a finger does not cover it.
      ghost.current.style.transform = `translate(${current.point.x}px, ${current.point.y}px) translate(-50%, calc(-100% - 16px))`;
    }
  };

  // The bar and the copy exist only once React has rendered the drag.
  useLayoutEffect(() => {
    if (dragging !== null) update();
  });

  /** Scrolls the box while the pointer is near its top or bottom edge. */
  const tick = () => {
    const current = session.current;
    if (!current) return;
    const box = latest.current.box.current;
    if (box) {
      const rect = box.getBoundingClientRect();
      const y = current.point.y;
      const speed = (depth: number) => Math.min(MAX_SCROLL_PX, Math.ceil((MAX_SCROLL_PX * depth) / EDGE_PX));
      const delta =
        y < rect.top + EDGE_PX
          ? -speed(rect.top + EDGE_PX - y)
          : y > rect.bottom - EDGE_PX
            ? speed(y - (rect.bottom - EDGE_PX))
            : 0;
      if (delta !== 0) {
        const before = box.scrollTop;
        box.scrollTop += delta;
        // The cards have moved under a still pointer.
        if (box.scrollTop !== before) update();
      }
    }
    current.frame = window.requestAnimationFrame(tick);
  };

  const stop = () => {
    const current = session.current;
    if (current) window.cancelAnimationFrame(current.frame);
    session.current = null;
    setDragging(null);
  };

  useEffect(
    () => () => {
      const current = session.current;
      if (current) window.cancelAnimationFrame(current.frame);
      session.current = null;
    },
    [],
  );

  const events = (item: T): CardDragEvents => ({
    onDragStart: (point, card) => {
      if (session.current) window.cancelAnimationFrame(session.current.frame);
      session.current = { item, card, point, target: null, frame: 0 };
      session.current.frame = window.requestAnimationFrame(tick);
      setDragging(item);
    },
    onDragMove: (point) => {
      if (!session.current) return;
      session.current.point = point;
      update();
    },
    onDragEnd: (point) => {
      const current = session.current;
      if (!current) return;
      current.point = point;
      update();
      const target = current.target;
      stop();
      if (target) latest.current.onDrop(current.item, target);
    },
    onDragCancel: stop,
  });

  return { dragging, zone, events, bar, ghost };
}
