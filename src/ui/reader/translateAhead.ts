import type { Block } from '../../types';

// Reading mode's translate ahead: after a tap, the next paragraphs of the
// chapter are translated in the background, so they are ready when the lesson
// reaches them (docs/plans/lecture-mode.md, Design 7). Pure, so check V can
// pin the limits; useQuickTranslations runs them.

/** The owner's numbers: 0 to 5, 2 by default (AppSettings.translateAhead). */
export const AHEAD_MAX = 5;
export const AHEAD_DEFAULT = 2;

/**
 * The setting as a count: a whole number from 0 to AHEAD_MAX. A stored value
 * out of range is clamped, and one that is not a number at all (a settings
 * row edited by hand, or written by a later version) reads as the default,
 * so it can never ask for more than five paragraphs.
 */
export function aheadCount(setting: unknown): number {
  if (typeof setting !== 'number' || !Number.isFinite(setting)) return AHEAD_DEFAULT;
  return Math.min(AHEAD_MAX, Math.max(0, Math.floor(setting)));
}

/**
 * Whether a block has no word in it: an empty one, a divider (`* * *`), a lone
 * bracket or a page number. Neither a tap nor a run ahead sends one: the model
 * asked for a translation of `* * *` called it a ḥadīth (FOUND_ISSUES 250).
 * «﷽» is one character that Unicode calls a symbol, and is words all the same.
 */
export function nothingToTranslate(block: Pick<Block, 'text'>): boolean {
  return !/[\p{L}\uFDFD]/u.test(block.text);
}

/**
 * The next `count` paragraphs after `fromId`, within its chapter.
 *
 * The chapter is the tapped block's table-of-contents node where it has one:
 * the blocks after it with the same `tocNodeId`. Where it has none (a book
 * whose contents were not matched to its blocks), the chapter runs to the next
 * `chapter_title` block. Translating past the chapter's end would spend
 * requests on a part of the book the lesson is not reading.
 *
 * Counted are paragraphs with something to translate: a block with no words
 * (`nothingToTranslate`) and a heading are passed over and not counted. A paragraph
 * already done (`done`: translated, in flight, or failed under today's key) is
 * counted and not returned — the window is the next `count` paragraphs, of
 * which only the ones still to do are asked for.
 */
export function aheadBlocks(
  blocks: Block[],
  fromId: string,
  count: number,
  done: (block: Block) => boolean = () => false,
): Block[] {
  const at = blocks.findIndex((block) => block.id === fromId);
  if (at === -1 || count <= 0) return [];
  const from = blocks[at]!;
  const out: Block[] = [];
  let counted = 0;
  for (let index = at + 1; index < blocks.length && counted < count; index++) {
    const block = blocks[index]!;
    if (from.tocNodeId !== null ? block.tocNodeId !== from.tocNodeId : block.type === 'chapter_title') break;
    if (block.type === 'chapter_title' || nothingToTranslate(block)) continue;
    counted++;
    if (!done(block)) out.push(block);
  }
  return out;
}
