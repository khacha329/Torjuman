import { useCallback, useEffect, useRef, useState } from 'react';
import * as selectionLog from '../../services/selectionLog';
import type { Block, SelectionActionId } from '../../types';
import { isSingleWord } from '../../dictionary/roots';
import {
  peekSelection,
  readSelection,
  wordAtPoint,
  type SelectionAnchor,
  type SelectionPeek,
} from './selection';
import type { useWordLookup } from './useWordLookup';

// The reader's selection: whether one exists and what the rail needs to show
// for it, the actions run against it, the double-tap that opens the
// dictionary, the selection log's recording, and clearing it. One place, so
// that the rules about when a selection counts live together instead of in
// ReaderScreen, BlockList, ReaderSheets and readingTap
// (docs/plans/selection.md, Design §3).
//
// Step P4a moved these out of ReaderScreen.tsx verbatim, comments included:
// the `selectionchange` effect, `withSelection`, the `dblclick` effect, the
// log's recording effect and `anchorFieldsForLog`. `reset` is the clearing
// that `setReadingMode` did inline. Step P4b decided the actions apart from
// the rail.
//
// Step P4c adds the states and the tap rule, the first change of behaviour:
//
// - `idle`: no selection.
// - `selecting`: a selection exists and is changing: a pointer is down on the
//   text, or the last `selectionchange` came less than 150 ms ago. Native
//   handles send no pointer events (README, "Selection actions"), so for a
//   handle drag the time is the only signal.
// - `settled`: a selection exists and has been still for 150 ms with no
//   pointer down on the text. The rail is shown only in this state.
// - `acting`: an action is running. The `selectionchange` its own clearing
//   sends is ignored, and the state goes to `idle`.
//
// A tap is decided by the gesture it belongs to, remembered from its
// pointerdown, not by the selection when the click arrives. On Android a tap
// collapses the selection *before* its click (H2, measured on the owner's
// tablet in P3), so at click time a tap meant to clear a selection looked
// like a tap on bare text and opened whatever was under it. `tapAllowed`
// says no to a gesture that began with a selection, was held, moved, was
// cancelled, or made a selection. The clearing itself is the browser's: the
// tap collapses the selection (H2), and this only keeps the click from doing
// anything else.

/**
 * A peek's anchor for its selection-log record: where it starts and ends, and
 * the stored text's length and two ends under names of their own, beside the
 * browser's text that the peek's own `length`, `first` and `last` describe.
 * The two differ where FOUND_ISSUES 187 would have (a split harakah, a run of
 * spaces), which is what the device harness's W2 and W12 look for.
 */
function anchorFieldsForLog(anchor: SelectionAnchor | null): selectionLog.SelectionLogFields {
  if (!anchor) return { start: null, end: null };
  const { start, end, length, first, last } = selectionLog.describeAnchor(anchor);
  return { start, end, anchorLength: length, anchorFirst: first, anchorLast: last };
}

/** The controller's states (docs/plans/selection.md, Design §3). */
export type SelectionPhase = 'idle' | 'selecting' | 'settled' | 'acting';

/**
 * A press this long or longer is a long-press, not a tap: Android's
 * `long_press_timeout`, 500 ms on the owner's tablet (P3's baseline).
 */
const LONG_PRESS_MS = 500;
/** A finger that moved this far between down and up was dragging. */
const TAP_SLOP_PX = 8;
/**
 * A click this long after the last gesture's pointerup is not that gesture's
 * (a keyboard or scripted click): the rule before P4c decides it, the
 * selection as it stands.
 */
const CLICK_AFTER_UP_MS = 1000;
/**
 * How long `acting` waits for the `selectionchange` of its own clearing,
 * which does not come when the selection was already gone.
 */
const ACTING_LIMIT_MS = 500;
/**
 * A pointer that went down this long ago with no up or cancel heard is
 * forgotten. While a pointer is down on a selection, the peek looks again
 * every `RECHECK_MS`, so a lost pointerup holds the rail back for about this
 * long at most, not for good.
 */
const POINTER_FORGOTTEN_MS = 10_000;
/** How long the peek waits to look again while a pointer is down (plus its 150 ms). */
const RECHECK_MS = 1000;

/** One gesture on the text, from its pointerdown. */
interface Gesture {
  at: number;
  x: number;
  y: number;
  /** A selection existed (or the controller was not idle) when it went down. */
  beganSelected: boolean;
  /** A selection in the reader appeared while it was down. */
  selectionAppeared: boolean;
  end: { at: number; ms: number; moved: number; cancelled: boolean } | null;
}

/** Whether the document's selection is a range with an end in the reader. */
function readerHasRange(): boolean {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return false;
  const inBlock = (node: Node | null) => {
    const element = node instanceof Element ? node : node?.parentElement;
    return Boolean(element?.closest('[data-block-id]'));
  };
  return inBlock(selection.anchorNode) || inBlock(selection.focusNode);
}

/** Whether a pointer went down on the reader's text. */
function onReaderText(event: Event): boolean {
  const target = event.target instanceof Element ? event.target : null;
  return Boolean(target?.closest('[data-block-id]'));
}

/**
 * The word a double-tap at the event's point asks the dictionary for, and
 * the paragraph to anchor its sheet to: the browser's own word selection if
 * the double-tap made one, and otherwise the word measured under the point
 * (`wordAtPoint`). Null when neither finds a single word.
 *
 * Both, because browsers differ. Chrome on a desktop selects the word on a
 * double-click, and before step P5 that selection was all Study read.
 * DuckDuckGo on the owner's tablet delivers both taps (44–77 ms apart) and a
 * `dblclick`, but leaves only a caret, no word selected (W8 by finger,
 * 2026-12-05), so Study's double-tap opened nothing there. Reading mode
 * always measured the point, since nothing could be selected in it; now that
 * its text selects too, it takes the same two roads as Study. The selection
 * comes first where it exists because it is the word the user saw
 * highlighted, which `wordAtPoint`'s nearest-line rule might not pick. The
 * drawn words of an honorific have no characters of their own, so on the
 * point road a double-tap on them finds nothing, as before (FOUND_ISSUES 190).
 */
function dictionaryWordFor(
  blocks: Block[],
  event: MouseEvent,
): { word: string; element: HTMLElement; via: 'selection' | 'point'; anchor: SelectionAnchor | null } | null {
  const target = event.target instanceof Element ? event.target : null;
  const paragraph = target?.closest('[data-block-id]');
  const selected = readSelection(blocks);
  if (selected && isSingleWord(selected.sourceText) && paragraph instanceof HTMLElement) {
    return { word: selected.sourceText, element: paragraph, via: 'selection', anchor: selected };
  }
  const found = wordAtPoint(blocks, event.clientX, event.clientY);
  if (found && isSingleWord(found.word)) {
    return { word: found.word, element: found.element, via: 'point', anchor: null };
  }
  return null;
}

export function useSelectionController({
  blocks,
  logSelection,
  dictionary,
  lookUpWord,
  cancelWaitingTap,
}: {
  blocks: Block[];
  /** Whether the selection log records: Experimental features is on. */
  logSelection: boolean;
  dictionary: ReturnType<typeof useWordLookup>['dictionary'];
  /** Opens the dictionary for a word; the anchor is its selection, where the double-tap made one. */
  lookUpWord: (word: string, element: HTMLElement, anchor: SelectionAnchor | null) => void;
  /**
   * Drops a Reading-mode tap still waiting out its 300 ms (readingTap.ts):
   * a double-tap is not a tap, whatever its first click started.
   */
  cancelWaitingTap: () => void;
}) {
  const [selection, setSelection] = useState<SelectionPeek>({
    active: false,
    singleWord: false,
    shortSelection: false,
    text: '',
    span: null,
  });

  const [phase, setPhaseState] = useState<SelectionPhase>('idle');
  // The state as the listeners read it, between renders.
  const phaseRef = useRef<SelectionPhase>('idle');
  /** Move to `next`, and record the transition in the selection log. */
  const setPhase = useCallback((next: SelectionPhase, cause: string) => {
    const from = phaseRef.current;
    if (from === next) return;
    phaseRef.current = next;
    setPhaseState(next);
    if (selectionLog.isRecording()) selectionLog.record('state', { from, to: next, cause });
  }, []);

  /** Pointers down on the text now, by id, with when each went down. */
  const pointersDown = useRef(new Map<number, number>());
  /** The latest gesture on the text, for `tapAllowed`. */
  const gesture = useRef<Gesture | null>(null);
  const actingTimer = useRef<number | undefined>(undefined);

  /** An action is running: ignore its clearing, then go back to `idle`. */
  const startActing = useCallback(
    (action: string) => {
      setPhase('acting', action);
      window.clearTimeout(actingTimer.current);
      actingTimer.current = window.setTimeout(() => {
        if (phaseRef.current === 'acting') setPhase('idle', 'acted, no clearing heard');
      }, ACTING_LIMIT_MS);
    },
    [setPhase],
  );

  /**
   * The selection log records while Experimental features is on, and only
   * while the reader is open: the module reads no settings, so the reader
   * passes the flag (services/selectionLog.ts). The records stay after the
   * reader closes, for Settings → About → Selection log to copy.
   */
  useEffect(() => {
    selectionLog.setRecording(logSelection);
    return () => selectionLog.setRecording(false);
  }, [logSelection]);

  /**
   * Track whether a selection exists, so the selection rail can show.
   *
   * `selectionchange` on `document`, not `pointerup` on the reader: on Android
   * the selection handles are native UI drawn above the WebView, so dragging
   * them delivers no pointer event to the page at all. A pointerup handler
   * fires only on some later, unrelated tap. selectionchange *is* delivered
   * during handle drags, which makes it the only correct signal here.
   *
   * Debounced because it fires continuously during a drag. Nothing is resolved
   * against the stored blocks here: `peekSelection` keeps only what the rail
   * needs to show, choose its actions and place itself — whether a selection
   * exists, whether it is one word or short enough to be a name, its text, and
   * its vertical centre.
   *
   * The one exception is the selection log, and only while it records: each
   * peek's record carries the anchor `readSelection` resolves at that moment
   * (block ids and offsets, and the stored text's length and two ends beside
   * the browser's). The device harness asserts on those offsets, since a
   * gesture on the tablet ends in a peek rather than an action
   * (docs/plans/selection.md, P3). The blocks are read through a ref, so the
   * listener is still added once.
   */
  const blocksForLog = useRef(blocks);
  useEffect(() => {
    blocksForLog.current = blocks;
  }, [blocks]);
  useEffect(() => {
    let timer: number;
    const down = pointersDown.current;

    /** Pointers down on the text, leaving out any whose up was lost. */
    const pointerIsDown = () => {
      const now = performance.now();
      for (const [id, at] of down) {
        if (now - at > POINTER_FORGOTTEN_MS) down.delete(id);
      }
      return down.size > 0;
    };

    // The peek, 150 ms after the last change, or after the last pointer on the
    // text came up while a selection stood. It settles the state: `idle` with
    // no selection, `settled` with one and no pointer down.
    const schedulePeek = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const peek = peekSelection();
        setSelection(peek);
        if (selectionLog.isRecording()) {
          selectionLog.record('selectionchange', {
            active: peek.active,
            singleWord: peek.singleWord,
            short: peek.shortSelection,
            centerY: peek.span && Math.round((peek.span.top + peek.span.bottom) / 2),
            ...selectionLog.excerpt(peek.text),
            ...anchorFieldsForLog(peek.active ? readSelection(blocksForLog.current) : null),
          });
        }
        if (phaseRef.current === 'acting') return;
        if (!peek.active) setPhase('idle', 'peek');
        else if (!pointerIsDown()) setPhase('settled', 'peek');
        // A finger still on the text: its up settles the selection. Look again
        // in a while too, in case that up is never heard.
        else timer = window.setTimeout(schedulePeek, RECHECK_MS);
      }, 150);
    };

    const onSelectionChange = () => {
      // The selection log counts every raw event and records each peek
      // (services/selectionLog.ts): one boolean test each while it is off.
      selectionLog.noteSelectionChange();
      const inReader = readerHasRange();
      if (phaseRef.current === 'acting') {
        // The action's own clearing: no peek, and the action is over. A new
        // selection made this fast is not the clearing, and is followed.
        if (!inReader) {
          window.clearTimeout(actingTimer.current);
          setPhase('idle', 'acted');
          return;
        }
        window.clearTimeout(actingTimer.current);
      }
      if (inReader) {
        const current = gesture.current;
        if (current && current.end === null && pointerIsDown()) current.selectionAppeared = true;
        setPhase('selecting', 'selectionchange');
      }
      schedulePeek();
    };

    // Pointers on the text, heard in the capture phase before anything the
    // reader does with them, and passive: they change nothing about the
    // events. Ups and cancels are heard on the window, since a finger can lift
    // anywhere; only those that went down on the text count.
    const onPointerDown = (event: PointerEvent) => {
      if (!onReaderText(event)) return;
      down.set(event.pointerId, performance.now());
      const selected = phaseRef.current !== 'idle' || readerHasRange();
      gesture.current = {
        at: event.timeStamp,
        x: event.clientX,
        y: event.clientY,
        beganSelected: selected,
        selectionAppeared: false,
        end: null,
      };
      if (selected && phaseRef.current !== 'acting') setPhase('selecting', 'pointerdown');
    };
    const onPointerEnd = (event: PointerEvent) => {
      if (!down.delete(event.pointerId)) return;
      // Drop any pointer whose own up was lost, so this one's up still counts.
      pointerIsDown();
      const current = gesture.current;
      if (current && current.end === null) {
        current.end = {
          at: event.timeStamp,
          ms: event.timeStamp - current.at,
          moved: Math.hypot(event.clientX - current.x, event.clientY - current.y),
          cancelled: event.type === 'pointercancel',
        };
      }
      // The selection may have been still for a while under the finger: it
      // settles 150 ms after the finger lifts.
      if (down.size === 0 && phaseRef.current === 'selecting') schedulePeek();
    };

    const capture = { capture: true, passive: true } as const;
    document.addEventListener('selectionchange', onSelectionChange);
    document.addEventListener('pointerdown', onPointerDown, capture);
    window.addEventListener('pointerup', onPointerEnd, capture);
    window.addEventListener('pointercancel', onPointerEnd, capture);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(actingTimer.current);
      document.removeEventListener('selectionchange', onSelectionChange);
      document.removeEventListener('pointerdown', onPointerDown, capture);
      window.removeEventListener('pointerup', onPointerEnd, capture);
      window.removeEventListener('pointercancel', onPointerEnd, capture);
    };
  }, [setPhase]);

  /**
   * Run an action against the selection as it stands right now. `action`
   * names it for the selection log, with the anchor it resolved to.
   */
  const withSelection = useCallback(
    (action: SelectionActionId, act: (anchor: SelectionAnchor) => void) => {
      const resolved = readSelection(blocks);
      if (selectionLog.isRecording()) {
        selectionLog.record('action', { action, ...selectionLog.describeAnchor(resolved) });
      }
      if (!resolved) return;
      startActing(action);
      act(resolved);
      window.getSelection()?.removeAllRanges();
      setSelection({
        active: false,
        singleWord: false,
        shortSelection: false,
        text: '',
        span: null,
      });
    },
    [blocks, startActing],
  );

  /**
   * Double-tap opens the dictionary directly.
   *
   * No new gesture is introduced: the browser already sends a `dblclick` for a
   * double-tap, and the word comes from its word selection where it makes one,
   * or from where the finger landed where it does not (`dictionaryWordFor`).
   * In Study and Reading mode alike since step P5 (docs/plans/selection.md).
   *
   * The action is unambiguous here, so the sheet opens directly and the rail
   * is skipped. Either way the selection is cleared: a word selection would
   * otherwise stay up with the system bar over the sheet, and the caret a
   * double-tap leaves on the tablet with it.
   *
   * A Reading-mode tap still waiting for its 300 ms is dropped too. Its own
   * second click cancels it where a double-tap selects nothing (readingTap.ts),
   * but where it selects a word that second click began with no selection and
   * made one, so the tap rule refuses it and it never reaches the waiting tap,
   * which would then open the paragraph under the dictionary.
   */
  useEffect(() => {
    const onDoubleClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest?.('[data-block-id]')) return;
      cancelWaitingTap();
      if (!dictionary) return;

      const found = dictionaryWordFor(blocks, event);
      if (!found) return;
      if (selectionLog.isRecording()) {
        selectionLog.record('action', {
          action: 'dictionary',
          via: found.via === 'selection' ? 'dblclick' : 'dblclick, at the point',
          ...(found.anchor ? selectionLog.describeAnchor(found.anchor) : selectionLog.excerpt(found.word)),
        });
      }
      lookUpWord(found.word, found.element, found.anchor);
      startActing('dictionary');
      window.getSelection()?.removeAllRanges();
      setSelection({
        active: false,
        singleWord: false,
        shortSelection: false,
        text: '',
        span: null,
      });
    };

    document.addEventListener('dblclick', onDoubleClick);
    return () => document.removeEventListener('dblclick', onDoubleClick);
  }, [blocks, cancelWaitingTap, dictionary, lookUpWord, startActing]);

  /**
   * Drop the selection, its handles and the system bar with it, and the
   * rail's peek. Switching to Reading mode calls it: a selection made for
   * Study's work is not carried into a lesson (ReaderScreen's
   * `setReadingMode`).
   */
  const reset = useCallback(() => {
    window.getSelection()?.removeAllRanges();
    setSelection({
      active: false,
      singleWord: false,
      shortSelection: false,
      text: '',
      span: null,
    });
    setPhase('idle', 'reset');
  }, [setPhase]);

  /**
   * Whether a click on the text is a tap that should do something: in Study
   * open the entity under it, in Reading mode toggle the paragraph's quick
   * translation, wherever on the paragraph it lands. Asked by BlockList's
   * `handleBlockPointer`, the one place those taps start. Since step P5 a
   * long press selects in Reading mode too, so this is also what keeps its
   * click from translating the paragraph it selected in.
   *
   * No while a selection stands (the rule before P4c, kept). Otherwise the
   * click's gesture decides, as remembered from its pointerdown: no if it
   * began with a selection (the tap that clears one does only that), was held
   * for a long-press, moved, was cancelled, or made a selection. A click with
   * no gesture of its own just before it is decided by the first rule alone.
   */
  const tapAllowed = useCallback((event: MouseEvent): boolean => {
    if (readerHasRange()) return false;
    const current = gesture.current;
    if (!current?.end || event.timeStamp - current.end.at > CLICK_AFTER_UP_MS) return true;
    const refused = current.beganSelected
      ? 'began with a selection'
      : current.end.cancelled
        ? 'cancelled'
        : current.selectionAppeared
          ? 'made a selection'
          : current.end.ms >= LONG_PRESS_MS
            ? 'held'
            : current.end.moved >= TAP_SLOP_PX
              ? 'moved'
              : null;
    if (refused !== null && selectionLog.isRecording()) {
      selectionLog.record('state', {
        tap: 'refused',
        why: refused,
        ms: Math.round(current.end.ms),
        moved: Math.round(current.end.moved),
      });
    }
    return refused === null;
  }, []);

  return {
    // The rail's view: a selection counts only once it has settled, so the
    // rail does not show while a selection is still being made or changed.
    selection: phase === 'settled' ? selection : { ...selection, active: false },
    phase,
    withSelection,
    reset,
    tapAllowed,
  };
}
