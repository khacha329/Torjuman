import { useEffect, useState } from 'react';
import { useApp } from '../app/AppContext';
import type { PanelPosition, ReadingWidth } from '../types';

// Whether the card panel sits beside the text or comes up as a bottom sheet.
//
// This used to switch on '(min-width: 1024px)' alone, in two places with their
// own copies of the query. A landscape tablet narrower than that in CSS pixels
// got the bottom sheet even with plenty of room beside the text, while an older
// tablet with a wider viewport got the side panel. The question is not what
// kind of device this is but whether both panes fit, so that is what decides.

/** Comfortable on a tablet with an S Pen, and above the 44px floor. */
export const RAIL_WIDTH = 52;
/** The narrowest Arabic column worth reading beside a panel, in CSS pixels. */
export const MIN_READING_WIDTH = 420;
/** The draggable divider between the text and the panel. */
export const DIVIDER_WIDTH = 6;
/** The panel never renders narrower than this, nor is it dragged narrower. */
export const PANEL_MIN_WIDTH = 300;
/** Nor wider than this, on any screen. */
export const PANEL_MAX_WIDTH = 760;
/**
 * And never more than this share of the viewport, so the text keeps the larger
 * part. It was 0.45; at 960×600 that drew the panel 432 px wide and left the
 * Arabic 310 px of text, which testers called cramped (docs/plans/ui-feedback.md,
 * item 1, Q5). At 0.40 the panel is 384 px, still above PANEL_MIN_WIDTH. This
 * is a ceiling: the divider drags the panel narrower than it, never wider.
 */
export const PANEL_MAX_SHARE = 0.4;

// The text column's gutters: the empty space either side of the Arabic, sized
// to the furniture drawn in it and no wider. They were 80 px each side (48 on
// a phone-sized screen), which testers called too much empty space
// (docs/plans/ui-feedback.md, item 1). BlockList's padding classes must say the
// same numbers (`pr-12 pl-4 sm:pl-16`); they are Tailwind classes there so the
// small-screen switch stays in CSS.

/** The right gutter, the margin side: BlockRow's 44 px margin tap target (`-right-11 w-11`), and 4 px more for the card dot, which from 640 px up (`sm:-right-7`) reaches 48 px from the text. */
export const GUTTER_RIGHT = 48;
/** The left gutter from 640 px up: BlockRow's ج/ص citation (`-left-16 w-12`), whose box spans 16 to 64 px from the text. */
export const GUTTER_LEFT = 64;
/** The left gutter below 640 px, where the citation is hidden: only the translated bar (`-left-3`) is drawn there. */
export const GUTTER_LEFT_NARROW = 16;

/**
 * The longest line of book text each Text width choice allows, in CSS pixels;
 * null is no cap, the text fills its column. Narrow is the 42rem the reader
 * always had; Medium, 52rem, is about 74 characters a line at the default
 * 26 px. In px, not em, so a larger font for the eyes does not also widen the
 * column (docs/plans/ui-feedback.md, D1 and Q3).
 */
export const READING_WIDTH_CAP: Record<ReadingWidth, number | null> = {
  narrow: 672,
  medium: 832,
  full: null,
};

/** The choice of a device that never chose (Q3): wider than the old cap, which testers found narrow on a wide screen. */
export const DEFAULT_READING_WIDTH: ReadingWidth = 'medium';

/**
 * The Text width choice in effect: the stored one, or the default when none
 * is stored or the stored one is a value this version does not know (a
 * backup from a later version that added a choice, or an edited row). The
 * reader and the Settings select both read it, so they never disagree: an
 * unknown value looked up in the table would give undefined, and undefined
 * plus the gutters is NaN, which React writes as "NaNpx" and the browser
 * rejects (no limit at all), while the select would show its first option,
 * Narrow.
 */
export function readingWidthOf(choice: ReadingWidth | undefined): ReadingWidth {
  return choice !== undefined && Object.hasOwn(READING_WIDTH_CAP, choice) ? choice : DEFAULT_READING_WIDTH;
}

/**
 * The text column's box at most, gutters included, for a Text width choice:
 * the cap plus both wide-screen gutters, or undefined for no limit. Below
 * 640 px the left gutter is narrower, but no screen that narrow reaches the
 * smallest cap, so the box never binds there.
 */
export function readingBoxMaxWidth(choice: ReadingWidth | undefined): number | undefined {
  const cap = READING_WIDTH_CAP[readingWidthOf(choice)];
  return cap === null ? undefined : cap + GUTTER_LEFT + GUTTER_RIGHT;
}

/** At or above this width, side by side in any orientation: desktop is unchanged. */
export const DESKTOP_MIN_WIDTH = 1024;

/**
 * The narrowest landscape viewport with room for both panes: the rail, a
 * readable column, the divider and the smallest panel. Derived, not chosen, so
 * changing any of those moves it with them.
 */
export const SIDE_BY_SIDE_MIN_WIDTH =
  RAIL_WIDTH + MIN_READING_WIDTH + DIVIDER_WIDTH + PANEL_MIN_WIDTH;

/**
 * One media query, so the browser reports the switch as it happens: rotating
 * a tablet or resizing a window changes the layout without a reload.
 */
export const SIDE_BY_SIDE_QUERY =
  `(min-width: ${DESKTOP_MIN_WIDTH}px), ` +
  `(orientation: landscape) and (min-width: ${SIDE_BY_SIDE_MIN_WIDTH}px)`;

export type LayoutMode = 'beside' | 'sheet';

/** The layout for a panel-position setting, given whether both panes fit. */
export function resolveLayoutMode(position: PanelPosition, fits: boolean): LayoutMode {
  if (position === 'beside') return 'beside';
  if (position === 'sheet') return 'sheet';
  return fits ? 'beside' : 'sheet';
}

/**
 * The width the panel is drawn at, from the width saved for it.
 *
 * The saved width can come from a desktop, where 760px is reasonable; on a
 * 900px tablet it would leave the Arabic a sliver. So it is limited here, at
 * render time, to the smaller of PANEL_MAX_SHARE of the viewport and whatever
 * leaves the text its readable column — and never below PANEL_MIN_WIDTH. The
 * saved setting itself is left alone, so the desktop keeps its width.
 */
export function clampPanelWidth(saved: number, viewportWidth: number): number {
  const leavesTextReadable = viewportWidth - RAIL_WIDTH - DIVIDER_WIDTH - MIN_READING_WIDTH;
  const ceiling = Math.min(
    PANEL_MAX_WIDTH,
    Math.floor(viewportWidth * PANEL_MAX_SHARE),
    leavesTextReadable,
  );
  return Math.max(PANEL_MIN_WIDTH, Math.min(saved, ceiling));
}

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);
  return matches;
}

/** Beside the text or a bottom sheet, honouring the per-device override. */
export function useLayoutMode(): LayoutMode {
  const { settings } = useApp();
  const fits = useMediaQuery(SIDE_BY_SIDE_QUERY);
  return resolveLayoutMode(settings.panelPosition ?? 'auto', fits);
}

/** The viewport width, kept current through resizes and rotations. */
export function useViewportWidth(): number {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const update = () => setWidth(window.innerWidth);
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return width;
}

/**
 * One line for Copy diagnostics, so a layout bug can be read off a paste:
 * `viewport 900x600 @ dpr 2, landscape, layout beside (auto)`.
 */
export function describeLayout(position: PanelPosition): string {
  const fits = window.matchMedia(SIDE_BY_SIDE_QUERY).matches;
  const orientation = window.matchMedia('(orientation: landscape)').matches
    ? 'landscape'
    : 'portrait';
  const mode = resolveLayoutMode(position, fits);
  const why = position === 'auto' ? 'auto' : `set to ${position}`;
  return (
    `viewport ${window.innerWidth}x${window.innerHeight} @ dpr ${window.devicePixelRatio}, ` +
    `${orientation}, layout ${mode} (${why})`
  );
}
