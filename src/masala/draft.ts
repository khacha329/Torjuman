import type { Block, Entity, MasalaCard, MasalaParagraph, MasalaQuestion, TocNode } from '../types';
import { blockScriptureRanges } from '../translation/tashkil';

// What a masʾala card is made of, read from the book it is saved from
// (docs/plans/masala-cards.md, "What the owner sees"). Pure: no network, no key
// and nothing typed. The hook and the sheet are in ui/reader.

const letters = (text: string) => text.match(/\p{L}/gu)?.length ?? 0;

/** A paragraph of the book's own words: not a heading, an editor's note or a divider. */
export function canSave(block: Pick<Block, 'type' | 'text'>): boolean {
  return block.type !== 'chapter_title' && block.type !== 'footnote' && letters(block.text) > 0;
}

/**
 * The paragraph a masʾala goes on to (`step` 1), or comes from (-1). Notes and
 * dividers are passed over: a masʾala may run over the end of a page. A heading
 * ends it.
 */
export function neighbour(blocks: readonly Block[], blockId: string, step: 1 | -1): Block | null {
  const from = blocks.findIndex((block) => block.id === blockId);
  if (from === -1) return null;
  for (let at = from + step; at >= 0 && at < blocks.length; at += step) {
    if (blocks[at].type === 'chapter_title') return null;
    if (canSave(blocks[at])) return blocks[at];
  }
  return null;
}

/**
 * What a paragraph starts as. Evidence when it is a verse or a ḥadīth: typed as
 * one, or at least half its letters are one, since a verse mostly stands after a
 * few words that bring it in. Only a start: a tap on the sheet switches it.
 */
export function startingRole(
  block: Block,
  orderOf: ReadonlyMap<string, number>,
  entities: readonly Entity[],
): MasalaParagraph['role'] {
  if (block.type === 'quran' || block.type === 'hadith_matn' || block.type === 'takhrij') return 'evidence';
  let scripture = 0;
  let counted = 0;
  for (const { start, end } of blockScriptureRanges(block, orderOf, entities).sort((a, b) => a.start - b.start)) {
    if (end <= counted) continue;
    scripture += letters(block.text.slice(Math.max(start, counted), end));
    counted = end;
  }
  return scripture * 2 >= letters(block.text) ? 'evidence' : 'ruling';
}

/**
 * The heading a paragraph stands under: the nearest one printed above it in the
 * same section of the contents, or else that section's own title.
 */
export function chapterOf(blocks: readonly Block[], blockId: string, tocNodes: readonly TocNode[]): string | null {
  const from = blocks.findIndex((block) => block.id === blockId);
  if (from === -1) return null;
  const section = blocks[from].tocNodeId;
  for (let at = from - 1; at >= 0 && blocks[at].tocNodeId === section; at--) {
    if (blocks[at].type === 'chapter_title') return blocks[at].text.trim() || null;
  }
  return tocNodes.find((node) => node.id === section)?.title.trim() || null;
}

/** The question a card always has: the heading, and the ruling's first three words. */
export function headingQuestion(chapter: string | null, paragraphs: readonly MasalaParagraph[]): MasalaQuestion {
  const ruling = paragraphs.find((paragraph) => paragraph.role === 'ruling') ?? paragraphs[0];
  // A number or a dash before the ruling is not one of its words.
  const words = (ruling?.text ?? '').split(/\s+/).filter((word) => /\p{L}/u.test(word));
  const opening = words.slice(0, 3).join(' ') + (words.length > 3 ? '…' : '');
  const heading = chapter?.replace(/[\s:.،]+$/u, '');
  return { text: heading ? `${heading}: ${opening}` : opening, from: 'heading' };
}

/**
 * Where each paragraph of a card stands in the book now. By its id while the
 * words there are the ones copied; or else the one other paragraph with those
 * words, for a book imported again may number its paragraphs differently; or
 * else the id, `changed`. Null when the book has neither.
 */
export function placesOf(cards: readonly MasalaCard[], blocks: readonly Block[]): Map<MasalaParagraph, { blockId: string; changed: boolean } | null> {
  const places = new Map<MasalaParagraph, { blockId: string; changed: boolean } | null>();
  if (cards.length === 0) return places;
  const textOf = new Map(blocks.map((block) => [block.id, block.text]));
  // Read through only when a paragraph is not where it was: a book can have 50,000.
  let byText: Map<string, string | null> | null = null;
  const elsewhere = (text: string) => {
    if (!byText) {
      byText = new Map();
      for (const block of blocks) byText.set(block.text, byText.has(block.text) ? null : block.id);
    }
    return byText.get(text) ?? null;
  };
  for (const paragraph of cards.flatMap((card) => card.paragraphs)) {
    const here = textOf.get(paragraph.blockId);
    if (here === paragraph.text) {
      places.set(paragraph, { blockId: paragraph.blockId, changed: false });
      continue;
    }
    const moved = elsewhere(paragraph.text);
    if (moved !== null) places.set(paragraph, { blockId: moved, changed: false });
    else places.set(paragraph, here === undefined ? null : { blockId: paragraph.blockId, changed: true });
  }
  return places;
}
