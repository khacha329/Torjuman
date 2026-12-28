import { foldName } from '../../retrieval/narrator';
import type { Block } from '../../types';
import type { SelectionSpan } from './railPlace';

// Resolving a browser selection to block anchors.
//
// Native selection is used deliberately — browser bidi/RTL selection handling
// is mature and a hand-rolled implementation would be worse, especially with an
// S Pen. All this does is translate what the browser produced into
// (blockId, charOffset) pairs.

export interface SelectionAnchor {
  startBlockId: string;
  startOffset: number;
  endBlockId: string;
  endOffset: number;
  sourceText: string;
}

export const BLOCK_ATTRIBUTE = 'data-block-id';

export function blockElementFor(node: Node | null): HTMLElement | null {
  let current: Node | null = node;
  while (current) {
    if (current instanceof HTMLElement && current.hasAttribute(BLOCK_ATTRIBUTE)) {
      return current;
    }
    current = current.parentNode;
  }
  return null;
}

/**
 * Character offset of (node, offset) within a block element, counting only the
 * text the block actually renders. Relies on BlockText rendering Block.text
 * verbatim.
 */
function offsetWithin(blockElement: HTMLElement, node: Node, offset: number): number {
  const walker = document.createTreeWalker(blockElement, NodeFilter.SHOW_TEXT);
  let total = 0;

  while (walker.nextNode()) {
    const textNode = walker.currentNode;
    if (textNode === node) return total + offset;
    total += textNode.textContent?.length ?? 0;
  }

  // The anchor was on an element rather than a text node (e.g. a triple-click
  // that selected the whole paragraph). Clamp to the end.
  return total;
}

/**
 * Resolve the live selection to anchors.
 *
 * Called at *action* time, not when the selection is made. Nothing about the
 * selection is stored in the meantime — no Range, no rect. The reader is
 * virtualized, so a Range held across a scroll can point at unmounted nodes,
 * and resolving fresh at the moment the user taps sidesteps that entirely. It
 * also means a range still being adjusted with the native handles is never read
 * half-finished. (The endpoint blocks themselves are kept mounted for as long
 * as the selection lives — see selectionPins.ts.)
 *
 * `blocks` is the book's stored text, and every selection takes its text from
 * there rather than from the DOM. A selection across several blocks must:
 * only its two endpoint blocks are guaranteed to be mounted, so
 * selection.toString() would silently skip every block in between that has
 * scrolled out of the virtualized range. A selection inside one block does
 * too, so that its text is always the text at its offsets (below).
 */
export function readSelection(blocks: Block[] = []): SelectionAnchor | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;

  const range = selection.getRangeAt(0);
  const startBlock = blockElementFor(range.startContainer);
  const endBlock = blockElementFor(range.endContainer);
  if (!startBlock || !endBlock) return null;

  const startBlockId = startBlock.getAttribute(BLOCK_ATTRIBUTE)!;
  const startOffset = offsetWithin(startBlock, range.startContainer, range.startOffset);
  const endBlockId = endBlock.getAttribute(BLOCK_ATTRIBUTE)!;
  const endOffset = offsetWithin(endBlock, range.endContainer, range.endOffset);

  // One block's text is Block.text at the offsets, not the DOM's
  // (FOUND_ISSUES 187). The offsets were always exact, but
  // selection.toString() is not Block.text sliced at them in two cases,
  // measured in Chromium (docs/plans/selection.md, M3) and pinned by check S
  // ("rendered text"): an end between a letter and its harakah runs on to the
  // end of the cluster (47 of 1,012 sampled selections on a vowelled Shamela
  // paragraph, 149 of 2,433 on turath-style ones; «كَتَبَ طَالِب» came back
  // with its tanwīn), and a run of spaces, which turath keeps inside a
  // paragraph, comes back as one space or none at its edges (317 of 2,433).
  // `cacheKeyFor` hashes the offsets, not this text (translation/prompt.ts),
  // so no card's cache key changes. The DOM is the fallback for a block not
  // in `blocks`, as for several blocks, and for a selection with an end on an
  // element or offsets that make no range (`storedSlice`).
  const sourceText =
    startBlockId === endBlockId
      ? (storedSlice(blocks, startBlockId, range, startOffset, endOffset) ?? selection.toString())
      : (storedText(blocks, startBlockId, startOffset, endBlockId, endOffset) ??
        selection.toString());
  if (sourceText.trim() === '') return null;

  return { startBlockId, startOffset, endBlockId, endOffset, sourceText };
}

/**
 * The word around `offset` in a block's text: the run of characters between
 * the nearest whitespace or punctuation on either side. Null where `offset`
 * falls on whitespace or punctuation, or outside the text.
 *
 * For a double-tap that left no word selected (`wordAtPoint`): the browser's
 * own word selection is not there to read. Harakāt, shadda and
 * tatweel are neither space nor punctuation, so they stay inside the word, and
 * the dictionary lookup folds them as it does for a selected word.
 */
export function wordAt(text: string, offset: number): { start: number; end: number; word: string } | null {
  const boundary = /[\s\p{P}]/u;
  if (offset < 0 || offset >= text.length || boundary.test(text[offset]!)) return null;
  let start = offset;
  while (start > 0 && !boundary.test(text[start - 1]!)) start--;
  let end = offset + 1;
  while (end < text.length && !boundary.test(text[end]!)) end++;
  return { start, end, word: text.slice(start, end) };
}

/**
 * The word under a point on screen, read from the stored block's text.
 *
 * Written for Reading mode when its text could not be selected
 * (docs/plans/lecture-mode.md, D6), and since step P5 the fallback of every
 * double-tap that leaves no word selected for `readSelection` to read
 * (`dictionaryWordFor` in useSelectionController.ts): DuckDuckGo on the
 * owner's tablet leaves only a caret, in Study as in Reading mode (W8 by
 * finger, 2026-12-05). The character under the point is found by measuring
 * the block's own text with `Range` rectangles: each text node first, then
 * each character of the nodes near the point. `caretRangeFromPoint` is not
 * used, only this walk: whether it answers with the character or the
 * element's edge was not measured (it was written under `user-select: none`),
 * and a wrong word looked up is worse than none.
 *
 * A finger does not land on a glyph's box. The reader's line height (1.8 to
 * 3) leaves a gap between lines that native word selection snaps across, and
 * tall fonts' boxes overlap the next line's. So a character counts if the
 * point is within its width and within half a line of its box, and of those
 * the one whose vertical centre is nearest wins: not the first in the text,
 * which with overlapping boxes could be the line above. The offset counts
 * the text the block renders, as `offsetWithin` does, and the word is cut
 * from `Block.text`, never the DOM. The cost is one rectangle per character
 * of the text nodes near the point, once per double-tap.
 */
export function wordAtPoint(
  blocks: Block[],
  x: number,
  y: number,
): { word: string; start: number; blockId: string; element: HTMLElement } | null {
  const hit = document.elementFromPoint(x, y);
  const element = blockElementFor(hit);
  if (!element) return null;
  const blockId = element.getAttribute(BLOCK_ATTRIBUTE)!;
  const block = blocks.find((candidate) => candidate.id === blockId);
  if (!block) return null;

  /** How far the point is from a box vertically, or null if not near it. */
  const distance = (rect: DOMRect): number | null => {
    const slack = rect.height / 2;
    if (x < rect.left || x > rect.right || y < rect.top - slack || y > rect.bottom + slack) return null;
    return Math.abs((rect.top + rect.bottom) / 2 - y);
  };
  const nearest = (rects: DOMRectList): number | null => {
    let best: number | null = null;
    for (const rect of rects) {
      const away = distance(rect);
      if (away !== null && (best === null || away < best)) best = away;
    }
    return best;
  };

  const range = document.createRange();
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let total = 0;
  let best: { offset: number; away: number } | null = null;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const length = node.textContent?.length ?? 0;
    range.selectNodeContents(node);
    if (nearest(range.getClientRects()) !== null) {
      for (let at = 0; at < length; at++) {
        range.setStart(node, at);
        range.setEnd(node, at + 1);
        const away = nearest(range.getClientRects());
        if (away !== null && (best === null || away < best.away)) best = { offset: total + at, away };
      }
    }
    total += length;
  }
  if (!best) return null;
  const found = wordAt(block.text, best.offset);
  return found ? { word: found.word, start: found.start, blockId, element } : null;
}

/**
 * A one-block selection's text, from storage: Block.text between its offsets.
 *
 * Only when both ends of the range are on text nodes and the offsets make a
 * range inside the block (start before end, end within the text). Otherwise
 * null, and the caller takes the DOM's text, as it did for every one-block
 * selection before FOUND_ISSUES 187 was fixed. An end on an element rather
 * than a text node is what `offsetWithin` counts as the block's end
 * (FOUND_ISSUES 191), whatever the element and the offset in it, so its
 * offsets cannot be trusted to slice with:
 *
 * - a range set on the paragraph itself reads as starting and ending at the
 *   text's end, and a start at (paragraph, 0) as starting after its own end
 *   (check S): the slice is empty, and every action on the selection
 *   (Translate, Dictionary, Meaning, Biography, Study's double-tap) would do
 *   nothing;
 * - an end on an element inside the block (a span of marked text, an
 *   honorific's span), with the start before it, reads as ending at the
 *   text's end: the slice is a valid range, but runs on to the end of the
 *   paragraph (check S).
 *
 * The DOM's text gives the words selected in both. The anchors stay as wrong
 * as they were; 191 is left for its own fix.
 */
function storedSlice(blocks: Block[], blockId: string, range: Range, start: number, end: number): string | null {
  const onText = range.startContainer.nodeType === Node.TEXT_NODE && range.endContainer.nodeType === Node.TEXT_NODE;
  if (!onText) return null;
  const block = blocks.find((candidate) => candidate.id === blockId);
  if (!block || start < 0 || start >= end || end > block.text.length) return null;
  return block.text.slice(start, end);
}

/**
 * A multi-block selection's text, from storage.
 *
 * Joined with a blank line, which is what Chrome's selection.toString() puts
 * between two of these paragraphs — so a card made this way reads exactly as
 * one made when every block happened to be mounted. Null when either end is
 * not in `blocks`, and the caller falls back to the DOM.
 */
function storedText(
  blocks: Block[],
  startBlockId: string,
  startOffset: number,
  endBlockId: string,
  endOffset: number,
): string | null {
  const covered = blocksInRange(blocks, startBlockId, endBlockId);
  if (covered.length < 2) return null;
  const first = covered[0];
  const last = covered[covered.length - 1];
  return [
    first.text.slice(startOffset),
    ...covered.slice(1, -1).map((block) => block.text),
    last.text.slice(0, endOffset),
  ].join('\n\n');
}

/**
 * Longest selection still offered a biographical lookup.
 *
 * A name in this text runs from one word («عمر») to about five («أبو حفص عمر
 * بن الخطاب»). Past that it is a phrase, and offering to look it up in a
 * biographical dictionary would be an affordance that can only ever fail.
 *
 * The words counted are the name's own. This text writes a name with its
 * honorific after it, and a touch selection usually takes both: «عمر بن
 * الخطاب رضي الله عنه» is three words of name and three of honorific, six in
 * all, so the commonest way a name appears was one word too long to be
 * offered a lookup, while «رضي الله عنه» on its own, three words and no name,
 * was offered one (FOUND_ISSUES 108; check S). `foldName` is the fold the
 * lookup's own `foldQuery` is built on (biography/names.ts; that one also drops
 * a death date and a leading number), so the rail counts the words that will
 * be looked up. Only a selection short enough to be a name is folded at all:
 * this runs on every debounced selectionchange, a many-paragraph one included.
 */
export const NAME_MAX_WORDS = 5;

/** How many words of a selection are a name's, its honorific left out. */
function nameWords(text: string): number {
  return foldName(text).split(/\s+/).filter(Boolean).length;
}

export interface SelectionPeek {
  active: boolean;
  singleWord: boolean;
  /** Short enough to be a personal name — see NAME_MAX_WORDS. */
  shortSelection: boolean;
  /**
   * The selected text, trimmed, as the DOM reports it. Used only to ask
   * whether a single word's gloss is cached, so the rail can offer Meaning
   * offline (FOUND_ISSUES 33); every action still resolves its anchor with
   * `readSelection`.
   */
  text: string;
  /**
   * The selection's top and bottom in the viewport, for positioning the rail.
   *
   * A *position*, deliberately, not a Range: nothing about the selection is
   * held across time here either. It is read fresh on each debounced
   * selectionchange and used only to place a fixed element, so a stale value
   * can misplace the rail by a few pixels and can do nothing worse. Anchors are
   * still resolved at action time by `readSelection`.
   */
  span: SelectionSpan | null;
}

const NO_SELECTION: SelectionPeek = {
  active: false,
  singleWord: false,
  shortSelection: false,
  text: '',
  span: null,
};

/**
 * Whether a usable selection exists inside the reader, without resolving it.
 *
 * This is all the rail needs to decide whether to show, which actions to offer,
 * and where to sit, and it is cheap enough to run on every debounced
 * selectionchange.
 */
export function peekSelection(): SelectionPeek {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
    return NO_SELECTION;
  }

  if (!blockElementFor(selection.anchorNode) && !blockElementFor(selection.focusNode)) {
    return NO_SELECTION;
  }

  const text = selection.toString().trim();
  if (text === '') return NO_SELECTION;

  const words = text.length <= 120 ? nameWords(text) : 0;

  return {
    active: true,
    singleWord: !/\s/.test(text) && text.length <= 40,
    shortSelection: words >= 1 && words <= NAME_MAX_WORDS && text.length <= 120,
    text,
    span: selectionSpan(selection),
  };
}

/**
 * The top and bottom of the selection, clamped to the viewport.
 *
 * A selection running over several paragraphs has a tall bounding box whose
 * centre can sit off screen; clamping keeps the rail beside the part of the
 * selection that is actually visible.
 */
export function selectionSpan(selection = window.getSelection()): SelectionSpan | null {
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  // Measuring is best-effort. The reader is virtualized, so a range can point
  // at nodes that have been unmounted, and a non-layout environment has no
  // geometry at all — in both cases the rail falls back to centring on the
  // viewport, which is a worse position and not a broken one.
  let rect: DOMRect;
  try {
    const range = selection.getRangeAt(0);
    if (typeof range.getBoundingClientRect !== 'function') return null;
    rect = range.getBoundingClientRect();
  } catch {
    return null;
  }

  if (rect.height === 0 && rect.width === 0) return null;

  const top = Math.max(rect.top, 0);
  const bottom = Math.min(rect.bottom, window.innerHeight);
  if (bottom <= top) return null;
  return { top, bottom };
}

/** The blocks a selection covers, in reading order. */
export function blocksInRange(
  blocks: Block[],
  startBlockId: string,
  endBlockId: string,
): Block[] {
  const first = blocks.findIndex((block) => block.id === startBlockId);
  const last = blocks.findIndex((block) => block.id === endBlockId);
  if (first === -1 || last === -1) return [];

  const [from, to] = first <= last ? [first, last] : [last, first];
  return blocks.slice(from, to + 1);
}

/** The two blocks either side, supplied to the model as read-only context. */
export function contextAround(
  blocks: Block[],
  startBlockId: string,
  endBlockId: string,
): { before: Block[]; after: Block[] } {
  const first = blocks.findIndex((block) => block.id === startBlockId);
  const last = blocks.findIndex((block) => block.id === endBlockId);
  if (first === -1 || last === -1) return { before: [], after: [] };

  const [from, to] = first <= last ? [first, last] : [last, first];
  return {
    before: blocks.slice(Math.max(0, from - 2), from),
    after: blocks.slice(to + 1, to + 3),
  };
}
