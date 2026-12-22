// Where the selection rail stands, decided apart from the rail so the rule can
// be checked without a DOM.
//
// Android draws its own selection bar (Translate, Copy, Select all, Share)
// above the page, just over the first selected line. The page cannot see it or
// move it, and where it lies from left to right is Android's choice: on the
// tablet it has reached the left edge, over the rail's Translate, and the tap
// went to Google with the selected text (FOUND_ISSUES 256). What the page does
// know is the selection's top, so the rail keeps out of the whole strip above
// it, wherever along the strip the bar is.

/** The top and bottom of the selection, in viewport y, clamped to the screen. */
export interface SelectionSpan {
  top: number;
  bottom: number;
}

/** Kept between the rail and the top and bottom of the screen. */
const MARGIN = 12;
/**
 * How far the bar reaches above the selection's top, and how far below it.
 * Measured on the tablet's screenshots of check W, in both orientations: the
 * bar is 48 px tall and overlaps the first line by up to 5. The rest is slack.
 */
const BAR_ABOVE = 54;
const BAR_BELOW = 10;
/** The first button's place in the rail: its padding (py-2), and h-11. */
const FIRST_BUTTON_TOP = 8;
const FIRST_BUTTON_BOTTOM = 52;

/**
 * The rail's top, for a rail this tall in a viewport this tall.
 *
 * Centred on the selection and clamped to the screen where that is clear of
 * the bar's strip; otherwise just under the strip, beside the selected text;
 * otherwise just over it. In landscape a rail can be too tall for either. Then
 * the first button, Translate, is the one kept as clear as can be, by standing
 * the rail at the top or the bottom of the screen: it is the button used most,
 * and the bar's own Translate is what a tap there would reach. For the five
 * buttons of a passage that always clears it. The taller rail of one to five
 * words has no such place while the selection is just under the header.
 */
export function railTop(span: SelectionSpan | null, height: number, viewportHeight: number): number {
  const highest = MARGIN;
  const lowest = Math.max(MARGIN, viewportHeight - height - MARGIN);
  const clamp = (top: number) => Math.min(Math.max(top, highest), lowest);
  const centred = clamp((span ? (span.top + span.bottom) / 2 : viewportHeight / 2) - height / 2);
  if (!span) return centred;

  const barTop = span.top - BAR_ABOVE;
  const barBottom = span.top + BAR_BELOW;
  const clear = (top: number, bottom: number) => bottom <= barTop || top >= barBottom;

  const whole = [centred, barBottom, barTop - height].find(
    (top) => top >= highest && top <= lowest && clear(top, top + height),
  );
  if (whole !== undefined) return whole;

  /** How much of the first button the strip covers, with the rail's top here. */
  const covered = (top: number) =>
    Math.max(
      0,
      Math.min(top + FIRST_BUTTON_BOTTOM, barBottom) - Math.max(top + FIRST_BUTTON_TOP, barTop),
    );
  return [centred, highest, lowest].reduce((best, top) =>
    covered(top) < covered(best) ? top : best,
  );
}
