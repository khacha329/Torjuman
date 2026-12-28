import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Ref,
} from 'react';
import {
  defaultRangeExtractor,
  useWindowVirtualizer,
  type Range as VirtualRange,
} from '@tanstack/react-virtual';
import type { Block, Entity, EntityRange, MarkRange, MasalaCard } from '../../types';
import type { PageMeta } from '../../platform/storage/StorageAdapter';
import * as selectionLog from '../../services/selectionLog';
import type { CardMarker, VisibleRange } from './cardLayout';
import { pinnedBlockIds, trackSelectionPins } from './selectionPins';
import { TYPE_CHROME, settleOn as settleOnBlock, textHeightFor } from './blockLayout';
import { BlockRow } from './BlockRow';
import { useKeepPlace } from './useKeepPlace';
import { useMadhhabNames } from './useMadhhabNames';
import type { InlineQuick } from './useQuickTranslations';
import type { MatnSharhActions, SharhLine } from './useMatnSharh';

// Virtualized reading surface.
//
// Six volumes is ~50,000 paragraphs. Mounting them all would freeze the tablet,
// so only what is on screen (plus a margin) is in the DOM.
//
// ---------------------------------------------------------------------------
// The document scrolls, not a box inside it
//
// The reader used to scroll inside its own overflow container. Android's
// native selection handles only autoscroll the *document* — drag a handle to
// the edge of a nested scroller and nothing moves, and the handles are clipped
// wrongly against its edges — so a selection could never be dragged further
// than one screen. The list is therefore a window virtualizer: the page itself
// scrolls, the reader's header is sticky, and the side panel is a sticky
// column with its own scrolling (ReaderScreen).
//
// The margin is wide: OVERSCAN blocks either side of the screen stay mounted,
// so a finger-dragged selection several screens long never spans an unmounted
// block. Each block's text renders with content-visibility: auto, so the
// browser skips laying out and painting the ones off screen and the larger
// window stays cheap. The blocks a live selection starts and ends in are also
// pinned — kept mounted wherever the reader scrolls — as a safety net for a
// selection longer than the margin. See selectionPins.ts.
// ---------------------------------------------------------------------------

/**
 * Blocks kept mounted either side of the screen. Sized for a selection of
 * about 200 paragraphs — several screens — dragged with a finger.
 */
export const OVERSCAN = 200;
//
// Margin layout. Both gutters live in the container's padding (below), and
// BlockRow.tsx draws in them by absolute positioning, never in the flow, so
// nothing in a row narrows the Arabic column:
//
//   right margin (the START side in RTL) — the card marker
//   left margin                          — the ج/ص citation
//   just outside the text                — the subtle translated-range border

export interface BlockListHandle {
  scrollToOrder: (order: number, align?: 'start' | 'center') => void;
  scrollToIndex: (index: number, align?: 'start' | 'center') => void;
  /** Whether a change of the text's width is moving the page (useKeepPlace), not the reader. */
  isKeepingPlace: () => boolean;
}

interface BlockListProps {
  blocks: Block[];
  pageMeta: Map<number, PageMeta>;
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  /**
   * The text column's box at most, gutters included, in px; undefined lets it
   * fill the column. From the Text width setting (readingBoxMaxWidth in
   * useLayoutMode).
   */
  maxWidth: number | undefined;
  /** Blocks covered by a card, marked subtly along their edge. */
  translatedBlockIds: Set<string>;
  /** One entry per block that any card starts in. */
  markers: Map<string, CardMarker>;
  /** Each block's share of the resolved entities. */
  entitiesByBlock: Map<string, EntityRange[]>;
  /**
   * Open a verse, ḥadīth or name: tapped in the text in Study, or its chip
   * tapped under a quick translation in Reading mode.
   */
  onEntityTap: (entity: Entity, anchor: HTMLElement) => void;
  /** Each block's share of the reading marks. */
  marksByBlock: Map<string, MarkRange[]>;
  /** Margin tap: toggle skip on this block. */
  /** Both absent in a shared view — see MarginTarget, in BlockRow.tsx. */
  onMarginTap?: (block: Block) => void;
  /** Margin long-press: open the Skip / Read / Clear / Note menu. */
  onMarginHold?: (block: Block, anchor: HTMLElement) => void;
  /**
   * Reading mode: a tap anywhere on a paragraph's text, a verse, ḥadīth or
   * name in it included (step P5). Absent in Study, where tapping the text is
   * how a cursor is placed before selecting, and a marked word opens its
   * sheet (see ReaderScreen).
   */
  onParagraphTap?: (block: Block, point: { x: number; y: number }) => void;
  /** Reading mode: the open paragraphs' quick translations, by block id. */
  quickByBlock?: ReadonlyMap<string, InlineQuick>;
  /** Reading mode: what the linked sharḥ has on each open paragraph, by block id. */
  sharhByBlock?: ReadonlyMap<string, SharhLine>;
  /** Held stable by its hook: every row takes it. */
  sharhActions?: MatnSharhActions;
  /** Reading mode: the open paragraphs that can be saved as a masʾala, with the cards each is in. */
  masalaByBlock?: ReadonlyMap<string, readonly MasalaCard[]>;
  onMasala?: (block: Block, card: MasalaCard | null, anchor: HTMLElement) => void;
  /** Retry a failed quick translation. */
  onQuickRetry?: (row: InlineQuick['row']) => void;
  /** Block to flash, e.g. after tapping a card or a search result. */
  flashBlockId: string | null;
  /** Search match to mark, in display-text offsets. */
  match: { blockId: string; range: [number, number] } | null;
  onVisibleBlockChange: (block: Block | null) => void;
  /**
   * The block at the middle of the area below the header, where a centred
   * jump lands it (settleOn): the read-mark arrows count from here.
   */
  onMiddleBlockChange: (block: Block | null) => void;
  /**
   * The orders of the first and last blocks wholly in view below the header
   * (null when none is): a read mark there counts as reached, and the arrows
   * pass over it (FOUND_ISSUES 52).
   */
  onWhollyInViewChange: (range: { first: number; last: number } | null) => void;
  onVisibleRangeChange: (range: VisibleRange) => void;
  onMarkerClick: (marker: CardMarker, anchor: HTMLElement) => void;
  handleRef: Ref<BlockListHandle>;
  /**
   * Height of the sticky header covering the top of the page. A jump lands
   * just below it rather than under it, a centred jump in the middle of what
   * it leaves visible (settleOn, blockLayout.ts), and a block hidden behind it
   * does not count as the one being read.
   */
  topInset: number;
  /**
   * Height of what covers the bottom of the page: in portrait, the sticky
   * cards handle, and the cards sheet when it is open. Only the read marks'
   * "wholly in view" leaves it out (FOUND_ISSUES 52): a block under the sheet
   * is not on screen.
   */
  bottomInset: number;
  /**
   * Feed the selection log the reader's touches, taps and viewport changes
   * (Experimental features; services/selectionLog.ts). While false no
   * listener is attached for it at all.
   */
  logSelection: boolean;
  /**
   * Whether a click on the text is a tap that should open what is under it
   * (useSelectionController's `tapAllowed`): decided by the gesture from its
   * pointerdown, since a tap that clears a selection has collapsed it by the
   * time its click arrives (docs/plans/selection.md, P4c).
   */
  tapAllowed: (event: MouseEvent) => boolean;
}

function pageIndexOf(block: Block): number {
  return Number(block.pageId.split(':p')[1] ?? 0);
}

/**
 * Tell the parent when one of `values` differs from the last ones told.
 *
 * Not an effect with dependencies: these values are read from the virtualizer,
 * not from state, so a render React drops can leave its dependencies in the
 * hook. The next render then counts the effect as unchanged and never runs
 * it. A book reopened at its saved place kept the paragraph above it as the
 * one being read, and saved that (FOUND_ISSUES 262). This looks each time the
 * list's effects run, and compares with what was really told.
 */
function useReportChange(values: readonly unknown[], report: () => void) {
  const toldRef = useRef<readonly unknown[] | null>(null);
  useEffect(() => {
    const told = toldRef.current;
    if (told !== null && values.every((value, index) => Object.is(value, told[index]))) return;
    toldRef.current = values;
    report();
  });
}

export function BlockList({
  blocks,
  pageMeta,
  fontFamily,
  fontSize,
  lineHeight,
  maxWidth,
  translatedBlockIds,
  markers,
  entitiesByBlock,
  onEntityTap,
  marksByBlock,
  onMarginTap,
  onMarginHold,
  onParagraphTap,
  quickByBlock,
  sharhByBlock,
  sharhActions,
  masalaByBlock,
  onMasala,
  onQuickRetry,
  flashBlockId,
  match,
  onVisibleBlockChange,
  onMiddleBlockChange,
  onWhollyInViewChange,
  onVisibleRangeChange,
  onMarkerClick,
  handleRef,
  topInset,
  bottomInset,
  logSelection,
  tapAllowed,
}: BlockListProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const colourNames = useMadhhabNames(blocks[0]?.bookId);

  /**
   * The list's distance from the top of the document — everything above it,
   * header and notices included. The window virtualizer measures every block
   * from the top of the page, so it needs this to know where block 0 begins.
   * Re-measured whenever the screen's root changes size, which is what a
   * notice or banner appearing or going, or the header wrapping onto a second
   * line, does. The root, not the body: html and body are fixed at 100% of the
   * viewport and the page overflows them, so the body never changes size and an
   * observer on it never fires.
   */
  const [scrollMargin, setScrollMargin] = useState(0);
  useLayoutEffect(() => {
    const element = listRef.current;
    if (!element) return;
    const measure = () => {
      const next = Math.round(element.getBoundingClientRect().top + window.scrollY);
      setScrollMargin((current) => (current === next ? current : next));
    };
    // The outermost element of this screen, directly under the app's mount.
    let screenRoot: HTMLElement = element;
    while (screenRoot.parentElement && screenRoot.parentElement.id !== 'root') {
      screenRoot = screenRoot.parentElement;
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(screenRoot);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  const indexById = useMemo(
    () => new Map(blocks.map((block, index) => [block.id, index])),
    [blocks],
  );

  /**
   * Entity tap.
   *
   * Handled here, at the block, rather than on the entity element itself. The
   * two interactions have to coexist: a tap opens the entity, a long-press and
   * drag selects text freely — including across and inside entities. Making the
   * entity a button would capture the pointer and break the drag. Instead the
   * click is only treated as a tap when `tapAllowed` says so: it left no
   * selection behind, and its gesture began with none, was short, did not
   * move and made none (useSelectionController.ts). So any drag falls through
   * to the normal selection path untouched, and a tap that only clears a
   * selection opens nothing.
   *
   * In Reading mode every tap the rule allows goes to `onParagraphTap`, which
   * shows or hides the paragraph's quick translation (a block with no words,
   * such as a divider, opens nothing: useQuickTranslations): a tap on a verse, a
   * ḥadīth or a name in it too (step P5, docs/plans/selection.md; the owner
   * asked that a tap in Reading mode always translate the whole paragraph).
   * Their sheets open from the chips under the quick translation instead
   * (QuickTranslationView). Text selects there as in Study since P5, so the
   * same rule keeps a long press's click from translating.
   */
  const handleBlockPointer = useCallback(
    (event: React.MouseEvent<HTMLParagraphElement>) => {
      if (!tapAllowed(event.nativeEvent)) return;

      // Reading mode's paragraph tap: anywhere on the paragraph.
      if (onParagraphTap) {
        const paragraph = event.currentTarget;
        const index = indexById.get(paragraph.getAttribute('data-block-id') ?? '');
        const block = index === undefined ? undefined : blocks[index];
        if (block) onParagraphTap(block, { x: event.clientX, y: event.clientY });
        return;
      }

      const target = (event.target as HTMLElement).closest?.('[data-entity-id]');
      if (!(target instanceof HTMLElement)) return;

      const id = target.getAttribute('data-entity-id');
      const blockId = target.closest('[data-block-id]')?.getAttribute('data-block-id');
      if (!id || !blockId) return;

      const range = entitiesByBlock
        .get(blockId)
        ?.find((candidate) => candidate.entity.id === id);
      // The element is handed over, not a rect: the popover follows the anchor
      // as the reader scrolls, which needs the live element to measure.
      if (range) onEntityTap(range.entity, target);
    },
    [blocks, indexById, entitiesByBlock, onEntityTap, onParagraphTap, tapAllowed],
  );

  // Pins are recorded the instant a selection starts — see selectionPins.ts.
  useEffect(() => trackSelectionPins(), []);

  /**
   * The selection log's view of the reader: every pointer that goes down on
   * the text (its type, where, for how long and how far it moved), the clicks,
   * double-clicks and context menus that follow, and each change of the
   * viewport's size or orientation. Each record says whether a selection
   * existed at that moment, which is what tells "the tap cleared it" from
   * "the selection was gone before the tap" (the plan's H1 and H2).
   *
   * Attached only while the log records, as passive capture listeners on the
   * surface, so nothing the reader does with these events changes and nothing
   * at all runs while Experimental features is off. A pointer's up and cancel
   * are heard on the window, since a mouse can be released anywhere; only
   * those that went down here are recorded. Native selection handles send no
   * pointer events (README, "Selection actions"), so a handle drag shows up
   * as selection changes alone.
   */
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!logSelection || !surface) return;

    const selectionState = () => {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0) return 'none';
      return selection.isCollapsed ? 'caret' : 'range';
    };
    const where = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      return {
        x: Math.round(event.clientX),
        y: Math.round(event.clientY),
        block: target?.closest('[data-block-id]')?.getAttribute('data-block-id') ?? null,
        entity: Boolean(target?.closest('[data-entity-id]')),
        selection: selectionState(),
      };
    };

    const down = new Map<number, { at: number; x: number; y: number }>();
    const onPointerDown = (event: PointerEvent) => {
      down.set(event.pointerId, { at: event.timeStamp, x: event.clientX, y: event.clientY });
      selectionLog.record('pointerdown', {
        type: event.pointerType,
        pointer: event.pointerId,
        buttons: event.buttons,
        ...where(event),
      });
    };
    const onPointerEnd = (event: PointerEvent) => {
      const start = down.get(event.pointerId);
      if (!start) return;
      down.delete(event.pointerId);
      selectionLog.record(event.type === 'pointerup' ? 'pointerup' : 'pointercancel', {
        type: event.pointerType,
        pointer: event.pointerId,
        ...where(event),
        ms: Math.round(event.timeStamp - start.at),
        moved: Math.round(Math.hypot(event.clientX - start.x, event.clientY - start.y)),
      });
    };
    const onMouse = (event: MouseEvent) => {
      selectionLog.record(
        event.type === 'click' ? 'click' : event.type === 'dblclick' ? 'dblclick' : 'contextmenu',
        where(event),
      );
    };

    let lastViewport = '';
    const onViewport = (cause: string) => {
      const width = window.innerWidth;
      const height = window.innerHeight;
      const orientation = window.screen.orientation?.type ?? null;
      const key = `${width}x${height} ${orientation}`;
      if (key === lastViewport) return;
      lastViewport = key;
      selectionLog.record('viewport', {
        cause,
        width,
        height,
        orientation,
        dpr: window.devicePixelRatio,
      });
    };
    const onResize = () => onViewport('resize');
    const onOrientation = () => onViewport('orientation');

    const capture = { capture: true, passive: true } as const;
    onViewport('open');
    surface.addEventListener('pointerdown', onPointerDown, capture);
    window.addEventListener('pointerup', onPointerEnd, capture);
    window.addEventListener('pointercancel', onPointerEnd, capture);
    surface.addEventListener('click', onMouse, capture);
    surface.addEventListener('dblclick', onMouse, capture);
    surface.addEventListener('contextmenu', onMouse, capture);
    window.addEventListener('resize', onResize, { passive: true });
    window.screen.orientation?.addEventListener('change', onOrientation);
    return () => {
      surface.removeEventListener('pointerdown', onPointerDown, capture);
      window.removeEventListener('pointerup', onPointerEnd, capture);
      window.removeEventListener('pointercancel', onPointerEnd, capture);
      surface.removeEventListener('click', onMouse, capture);
      surface.removeEventListener('dblclick', onMouse, capture);
      surface.removeEventListener('contextmenu', onMouse, capture);
      window.removeEventListener('resize', onResize);
      window.screen.orientation?.removeEventListener('change', onOrientation);
    };
  }, [logSelection]);

  /** The usual range, plus the selection's endpoint blocks wherever they are. */
  const rangeExtractor = useCallback(
    (range: VirtualRange) => {
      const base = defaultRangeExtractor(range);
      const first = base[0] ?? 0;
      const last = base[base.length - 1] ?? -1;
      const extra = pinnedBlockIds()
        .map((id) => indexById.get(id))
        .filter((index): index is number => index !== undefined && (index < first || index > last));
      return extra.length === 0 ? base : [...base, ...extra].sort((a, b) => a - b);
    },
    [indexById],
  );

  /**
   * The text column's width, for estimating how a paragraph will wrap. It
   * changes with the panel, the search column, rotation and window size.
   */
  const [columnWidth, setColumnWidth] = useState(672);
  useLayoutEffect(() => {
    const element = listRef.current;
    if (!element) return;
    const update = () => {
      const width = Math.round(element.getBoundingClientRect().width);
      if (width > 0) setColumnWidth((current) => (current === width ? current : width));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const estimateTextHeight = useCallback(
    (block: Block) => textHeightFor(block, columnWidth, fontSize, lineHeight),
    [columnWidth, fontSize, lineHeight],
  );

  const virtualizer = useWindowVirtualizer({
    count: blocks.length,
    scrollMargin,
    scrollPaddingStart: topInset,
    estimateSize: useCallback(
      (index: number) => {
        const block = blocks[index];
        return block
          ? Math.round(estimateTextHeight(block)) + TYPE_CHROME[block.type]
          : 120;
      },
      [blocks, estimateTextHeight],
    ),
    measureElement: (element) => element.getBoundingClientRect().height,
    overscan: OVERSCAN,
    rangeExtractor,
    getItemKey: useCallback((index: number) => blocks[index]?.id ?? index, [blocks]),
  });

  const items = virtualizer.getVirtualItems();

  const settleOn = useCallback(
    (index: number, align: 'start' | 'center') =>
      settleOnBlock(virtualizer, listRef, topInset, index, align),
    [topInset, virtualizer],
  );

  // The topmost visible block drives the ج/ص margin and the saved position;
  // the full visible range drives which cards the panel scopes to. Worked out
  // from the scroll position rather than from what is mounted: with OVERSCAN
  // blocks either side in the DOM, the first mounted block is far above the
  // screen, and a pinned block can be anywhere. A block behind the sticky
  // header is not counted as on screen — nor one showing less than a couple of
  // pixels below it, which is what a jump to the next block leaves of the one
  // before, once fractional positions are rounded.
  const scrollOffset = virtualizer.scrollOffset ?? 0;
  const viewTop = scrollOffset + topInset + 2;
  const viewBottom = scrollOffset + (virtualizer.scrollRect?.height ?? window.innerHeight);
  const onScreen = items.filter((item) => item.end > viewTop && item.start < viewBottom);
  const topIndex = onScreen[0]?.index;
  const bottomIndex = onScreen[onScreen.length - 1]?.index;

  const { jumpTo, isHolding } = useKeepPlace({
    virtualizer,
    listRef,
    blocks,
    indexById,
    columnWidth,
    topInset,
    topIndex,
    settle: settleOn,
  });

  useImperativeHandle(
    handleRef,
    () => ({
      scrollToOrder: (order, align = 'start') => {
        const index = blocks.findIndex((block) => block.order >= order);
        if (index >= 0) jumpTo(index, align);
      },
      scrollToIndex: (index, align = 'start') => {
        jumpTo(index, align);
      },
      isKeepingPlace: isHolding,
    }),
    [blocks, jumpTo, isHolding],
  );

  // The block at the middle of what the header leaves visible: where a
  // centred jump puts its block. The read-mark arrows count from it, so a
  // mark they have just centred is the one they move on from (FOUND_ISSUES
  // 39); counted from the top block, it was still "next".
  const viewMiddle = (viewTop - 2 + viewBottom) / 2;
  const middleIndex = onScreen.find((item) => item.start <= viewMiddle && item.end > viewMiddle)?.index;
  // The blocks wholly in view, top and bottom both inside what the header
  // leaves visible (a pixel either way, for rounding). A read mark in one of
  // them is on screen and counts as reached, by the owner's decision on
  // FOUND_ISSUES 52: a mark too near either end of the book to be centred
  // stayed after or before the middle block, and its arrow kept offering it,
  // a tap that did nothing. Wholly, not merely showing: a mark whose block
  // shows only a sliver at an edge is still worth a tap. And above the cards
  // handle and sheet that cover the bottom of the page in portrait: a block
  // under them is not on screen.
  const whole = onScreen.filter(
    (item) => item.start >= viewTop - 3 && item.end <= viewBottom - bottomInset + 1,
  );
  const wholeFirst = whole[0] === undefined ? undefined : blocks[whole[0].index]?.order;
  const wholeLast = whole.length === 0 ? undefined : blocks[whole[whole.length - 1]!.index]?.order;

  useReportChange([topIndex, blocks, onVisibleBlockChange], () => {
    onVisibleBlockChange(topIndex === undefined ? null : (blocks[topIndex] ?? null));
  });

  useReportChange([middleIndex, blocks, onMiddleBlockChange], () => {
    onMiddleBlockChange(middleIndex === undefined ? null : (blocks[middleIndex] ?? null));
  });

  useReportChange([wholeFirst, wholeLast, onWhollyInViewChange], () => {
    onWhollyInViewChange(
      wholeFirst === undefined || wholeLast === undefined ? null : { first: wholeFirst, last: wholeLast },
    );
  });

  useReportChange([topIndex, bottomIndex, onVisibleRangeChange], () => {
    if (topIndex === undefined || bottomIndex === undefined) return;
    onVisibleRangeChange({ startIndex: topIndex, endIndex: bottomIndex });
  });

  // The handlers rows receive, held stable. BlockList renders on every scroll
  // frame, and so does ReaderScreen whenever the top or the middle block
  // changes; a row handed a new function each time could not skip rendering,
  // and there are OVERSCAN of them either side of the screen. These always
  // call the latest handler, so nothing is lost by keeping their identity
  // fixed.
  const latest = useRef({ onMarginTap, onMarginHold, onMarkerClick, handleBlockPointer, onQuickRetry, onEntityTap, onMasala });
  latest.current = { onMarginTap, onMarginHold, onMarkerClick, handleBlockPointer, onQuickRetry, onEntityTap, onMasala };
  const stableMarginTap = useCallback((block: Block) => latest.current.onMarginTap?.(block), []);
  const stableMarginHold = useCallback(
    (block: Block, anchor: HTMLElement) => latest.current.onMarginHold?.(block, anchor),
    [],
  );
  const stableMarkerClick = useCallback(
    (marker: CardMarker, anchor: HTMLElement) => latest.current.onMarkerClick(marker, anchor),
    [],
  );
  const stableBlockClick = useCallback(
    (event: React.MouseEvent<HTMLParagraphElement>) => latest.current.handleBlockPointer(event),
    [],
  );
  const stableQuickRetry = useCallback(
    (row: InlineQuick['row']) => latest.current.onQuickRetry?.(row),
    [],
  );
  const stableMasala = useCallback(
    (block: Block, card: MasalaCard | null, anchor: HTMLElement) => latest.current.onMasala?.(block, card, anchor),
    [],
  );
  const stableEntityOpen = useCallback(
    (entity: Entity, anchor: HTMLElement) => latest.current.onEntityTap(entity, anchor),
    [],
  );

  return (
    <div ref={surfaceRef} className="reader-surface">
      {/* Padding lives on the outer box and the measured height on the inner
          one: absolutely-positioned virtual items resolve against the padding
          box, so combining the two would push every block under the top edge
          and let it run into the horizontal padding. */}
      {/* The gutters are what the margin furniture needs and no more
          (GUTTER_RIGHT, GUTTER_LEFT and GUTTER_LEFT_NARROW in useLayoutMode,
          which say what each holds): 48px on the right for the 44px margin
          tap target, 64px on the left for the ج/ص citation, 16px on the left
          below 640px where the citation is hidden. They were 80px each side
          (48 on a small screen), which testers read as too much empty space
          (docs/plans/ui-feedback.md, item 1). The max width is the Text
          width setting's cap plus the two gutters (readingBoxMaxWidth), set
          as a style because it is a value from settings, not a fixed class;
          with no cap (Full) the box fills the column. */}
      <div className="mx-auto w-full py-10 pr-12 pl-4 sm:pl-16" style={{ maxWidth }}>
        <div ref={listRef} className="relative" style={{ height: virtualizer.getTotalSize() }}>
          {items.map((item) => {
            const block = blocks[item.index];
            if (!block) return null;

            const pageIndex = pageIndexOf(block);
            const previous = blocks[item.index - 1];
            const startsPage = !previous || pageIndexOf(previous) !== pageIndex;

            return (
              <BlockRow
                key={item.key}
                index={item.index}
                block={block}
                // Positions are measured from the top of the page; the list
                // itself starts scrollMargin further down.
                offset={item.start - scrollMargin}
                measureRef={virtualizer.measureElement}
                pageStart={startsPage ? pageMeta.get(pageIndex) : undefined}
                marker={markers.get(block.id)}
                marks={marksByBlock.get(block.id)}
                entities={entitiesByBlock.get(block.id)}
                translated={translatedBlockIds.has(block.id)}
                flash={flashBlockId === block.id}
                highlight={match?.blockId === block.id ? match.range : undefined}
                colourNames={colourNames}
                fontFamily={fontFamily}
                fontSize={fontSize}
                lineHeight={lineHeight}
                intrinsicHeight={Math.round(estimateTextHeight(block))}
                onMarginTap={onMarginTap ? stableMarginTap : undefined}
                onMarginHold={onMarginHold ? stableMarginHold : undefined}
                onMarkerClick={stableMarkerClick}
                onBlockClick={stableBlockClick}
                quick={quickByBlock?.get(block.id)}
                onQuickRetry={stableQuickRetry}
                onQuickEntity={stableEntityOpen}
                sharh={sharhByBlock?.get(block.id)}
                sharhActions={sharhActions}
                masala={masalaByBlock?.get(block.id)}
                onMasala={stableMasala}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
