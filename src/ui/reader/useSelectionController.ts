import { useCallback, useEffect, useRef, useState } from 'react';
import * as selectionLog from '../../services/selectionLog';
import type { Block } from '../../types';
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
// that `setReadingMode` did inline. Step P4b adds the actions apart from the
// rail; P4c the states (idle, selecting, settled, acting) and the tap rule
// decided at pointerdown, which is the first change of behaviour.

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

export function useSelectionController({
  blocks,
  logSelection,
  dictionary,
  inReadingMode,
  lookUpWord,
}: {
  blocks: Block[];
  /** Whether the selection log records: Experimental features is on. */
  logSelection: boolean;
  dictionary: ReturnType<typeof useWordLookup>['dictionary'];
  inReadingMode: boolean;
  lookUpWord: ReturnType<typeof useWordLookup>['lookUpWord'];
}) {
  const [selection, setSelection] = useState<SelectionPeek>({
    active: false,
    singleWord: false,
    shortSelection: false,
    text: '',
    centerY: null,
  });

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

    const onSelectionChange = () => {
      // The selection log counts every raw event and records each peek
      // (services/selectionLog.ts): one boolean test each while it is off.
      selectionLog.noteSelectionChange();
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const peek = peekSelection();
        setSelection(peek);
        if (selectionLog.isRecording()) {
          selectionLog.record('selectionchange', {
            active: peek.active,
            singleWord: peek.singleWord,
            short: peek.shortSelection,
            centerY: peek.centerY === null ? null : Math.round(peek.centerY),
            ...selectionLog.excerpt(peek.text),
            ...anchorFieldsForLog(peek.active ? readSelection(blocksForLog.current) : null),
          });
        }
      }, 150);
    };

    document.addEventListener('selectionchange', onSelectionChange);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('selectionchange', onSelectionChange);
    };
  }, []);

  /**
   * Run an action against the selection as it stands right now. `action`
   * names it for the selection log, with the anchor it resolved to (the
   * rail's ids, as the selection plan's SelectionActionId will name them).
   */
  const withSelection = useCallback(
    (action: string, act: (anchor: SelectionAnchor) => void) => {
      const resolved = readSelection(blocks);
      if (selectionLog.isRecording()) {
        selectionLog.record('action', { action, ...selectionLog.describeAnchor(resolved) });
      }
      if (!resolved) return;
      act(resolved);
      window.getSelection()?.removeAllRanges();
      setSelection({
        active: false,
        singleWord: false,
        shortSelection: false,
        text: '',
        centerY: null,
      });
    },
    [blocks],
  );

  /**
   * Double-tap opens the dictionary directly.
   *
   * No new gesture is introduced: selecting a word on double-click is already
   * native browser behaviour, so this hooks the resulting selection rather than
   * reimplementing word detection.
   *
   * Except in Reading mode, where nothing can be selected (index.css,
   * `.reader-reading-mode`) and the word is found from where the finger landed
   * instead (`wordAtPoint`, docs/plans/lecture-mode.md D6).
   */
  useEffect(() => {
    const onDoubleClick = (event: MouseEvent) => {
      if (!dictionary) return;
      const target = event.target as HTMLElement | null;
      if (!target?.closest?.('[data-block-id]')) return;

      if (inReadingMode) {
        const found = wordAtPoint(blocks, event.clientX, event.clientY);
        if (found && isSingleWord(found.word)) {
          if (selectionLog.isRecording()) {
            selectionLog.record('action', {
              action: 'dictionary',
              via: 'dblclick, Reading mode',
              ...selectionLog.excerpt(found.word),
            });
          }
          lookUpWord(found.word, found.element);
        }
        return;
      }

      const found = readSelection(blocks);
      if (!found || !isSingleWord(found.sourceText)) return;
      if (selectionLog.isRecording()) {
        selectionLog.record('action', {
          action: 'dictionary',
          via: 'dblclick',
          ...selectionLog.describeAnchor(found),
        });
      }

      const element = target.closest('[data-block-id]');
      if (element instanceof HTMLElement) {
        lookUpWord(found.sourceText, element);
        // The action is unambiguous here, so the sheet opens directly and the
        // rail is skipped. Clearing the selection also takes the system bar
        // with it.
        window.getSelection()?.removeAllRanges();
        setSelection({
        active: false,
        singleWord: false,
        shortSelection: false,
        text: '',
        centerY: null,
      });
      }
    };

    document.addEventListener('dblclick', onDoubleClick);
    return () => document.removeEventListener('dblclick', onDoubleClick);
  }, [blocks, dictionary, inReadingMode, lookUpWord]);

  /**
   * Drop the selection, its handles and the system bar with it, and the
   * rail's peek. Switching to Reading mode calls it, so the rail and handles
   * do not outlive the mode that allowed them.
   */
  const reset = useCallback(() => {
    window.getSelection()?.removeAllRanges();
    setSelection({
      active: false,
      singleWord: false,
      shortSelection: false,
      text: '',
      centerY: null,
    });
  }, []);

  return { selection, withSelection, reset };
}
