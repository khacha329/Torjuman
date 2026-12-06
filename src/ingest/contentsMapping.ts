import type { TocNode } from '../types';
import type { ParsedTocNode } from '../shamela/parseBook';
import { expandHonorifics, foldDigits, normalize } from '../lib/arabic';

// Re-read contents (reference-works plan, Design 5): new contents for a book
// already in the library, mapped onto the ids its rows already carry.
//
// A block names its section by contents id (`Block.tocNodeId`), and cards,
// the Section scope, a shared chapter and translate-ahead all go through
// that id, so a re-read must not renumber the entries blocks point at. The
// id cannot be carried over by order: a book stored by the one-level
// expansion was numbered breadth-first, but one crawled while Shamela still
// listed the whole tree inline was numbered depth-first (the owner's Usd
// export: top-level entries at orders 0, 19, 36, 414 …), and a breadth-first
// re-read would renumber nearly all of it. So each new entry is matched to an
// old one by what it is — its titles from the root down, folded, and its
// page — and keeps that entry's id.
//
// Only the id is kept. `order` is given again to every entry, in reading
// order (a node before its children, siblings as the source lists them):
// the contents panel, the share adapter and the name index's next-entry
// bound all sort on it, so an entry the re-read nests into the middle of the
// book must sort there, not after everything the old contents had.

export interface ContentsMapping {
  /** The new contents rows, ids mapped, `order` in reading order. */
  nodes: TocNode[];
  /** New entries that kept an old entry's id. */
  kept: number;
  /** New entries that were given a new id. */
  added: number;
  /** Old entries with no match, which no block points at: dropped. */
  dropped: number;
}

export interface ContentsRefusal {
  /** Old entries some block points at that the new contents do not have. */
  stranded: TocNode[];
}

/** A new entry not yet given an id: the parsed fields, its parent, depth and order in the tree. */
interface Placed {
  node: ParsedTocNode;
  parent: Placed | null;
  depth: number;
}

/**
 * A title as matched: honorific signs written out (a stored title may carry
 * one: an old import's, or a source that starts using them; `turathToc` has
 * always written them out), folded as search folds it, and then letters and
 * digits only. Punctuation goes because the two sources punctuate one
 * heading differently: Siyar's «من مولده -صلى الله عليه وسلم- إلى هجرته
 * الشريفة:» on Shamela has neither the dashes nor the colon in turath's file,
 * and kept them stranded the one block section that turned on it (the
 * owner's export, mapped onto turath's file on the PC). Digits stay, folded
 * to one script: a numbered entry («٥ - أحمد») must not become the same
 * title as the next one with the same name.
 */
function foldTitle(title: string): string {
  return foldDigits(normalize(expandHonorifics(title)))
    .replace(/[^ء-ي0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Separators that no folded title contains. */
const PATH_JOIN = '\u0001';
const PAGE_JOIN = '\u0002';

/**
 * The tree in reading order: each node, then its children, siblings in
 * `rank` order. A node whose parent is missing, or whose chain of parents
 * runs into a loop (a corrupt row; never written by the app), is read as a
 * root, so every node appears exactly once.
 */
function readingOrder<T>(
  items: readonly T[],
  idOf: (item: T) => string,
  parentOf: (item: T) => string | null,
  rank: (item: T) => number,
): { item: T; depth: number; parent: T | null }[] {
  const byId = new Map(items.map((item) => [idOf(item), item]));
  // A parent counts only if following parents from it never comes back to
  // the child; otherwise the child is taken as a root.
  const parentKept = new Map<T, T | null>();
  for (const item of items) {
    const parentId = parentOf(item);
    let parent = parentId === null ? null : (byId.get(parentId) ?? null);
    if (parent !== null) {
      const seen = new Set<T>([item]);
      let walk: T | null = parent;
      while (walk !== null) {
        if (seen.has(walk)) {
          parent = null;
          break;
        }
        seen.add(walk);
        const up = parentOf(walk);
        walk = up === null ? null : (byId.get(up) ?? null);
      }
    }
    parentKept.set(item, parent);
  }
  const children = new Map<T | null, T[]>();
  for (const item of items) {
    const parent = parentKept.get(item) ?? null;
    const list = children.get(parent);
    if (list) list.push(item);
    else children.set(parent, [item]);
  }
  for (const list of children.values()) list.sort((a, b) => rank(a) - rank(b));

  const out: { item: T; depth: number; parent: T | null }[] = [];
  // Iterative, so a book nested a few hundred levels deep (never seen) could
  // not overflow the stack.
  const stack: { item: T; depth: number; parent: T | null }[] = (children.get(null) ?? [])
    .map((item) => ({ item, depth: 0, parent: null as T | null }))
    .reverse();
  while (stack.length > 0) {
    const entry = stack.pop()!;
    out.push(entry);
    const below = children.get(entry.item) ?? [];
    for (let index = below.length - 1; index >= 0; index -= 1) {
      stack.push({ item: below[index], depth: entry.depth + 1, parent: entry.item });
    }
  }
  return out;
}

/** The number at the end of a contents id (`…:toc17` → 17), or null for another shape. */
function idNumber(id: string): number | null {
  const match = /:toc(\d+)$/.exec(id);
  return match ? Number(match[1]) : null;
}

/** Keys grouped, each group keeping the reading order its members arrived in. */
function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

/**
 * Map new contents onto a book's stored ones.
 *
 * - A new entry matches an old one with the same folded title path from the
 *   root and the same page, and keeps its id.
 * - Where several old or several new entries share a path and page
 *   (siblings with one title on one page), they are matched by position
 *   only if both sides have the same number of them; otherwise none of them
 *   is matched: a guess could move a block to the wrong section.
 * - An unmatched new entry gets `${bookId}:toc${n}`, n above the highest
 *   number in any id the book has used — its entries' and the ids its blocks
 *   name, even one no entry has any more — so no new id can take an old
 *   one's place. Not the highest order: after a re-read the two differ.
 * - If an old entry that some block points at has no match, the re-read is
 *   refused and nothing is to be written (the owner's Q13: blocks are not
 *   written again). An id a block names that no old entry has is already
 *   dangling and is left as it is.
 */
export function mapContents(
  bookId: string,
  previous: readonly TocNode[],
  incoming: readonly ParsedTocNode[],
  /** Each `tocNodeId` the book's blocks carry. */
  referenced: readonly string[],
): ContentsMapping | ContentsRefusal {
  // Old entries, in reading order, each with its folded title path.
  const oldTree = readingOrder(previous, (node) => node.id, (node) => node.parentId, (node) => node.order);
  const oldPath = new Map<TocNode, string>();
  for (const { item, parent } of oldTree) {
    const above = parent === null ? '' : `${oldPath.get(parent)!}${PATH_JOIN}`;
    oldPath.set(item, `${above}${foldTitle(item.title)}`);
  }

  // New entries, in reading order, with theirs.
  const newTree = readingOrder(incoming, (node) => node.key, (node) => node.parentKey, (node) => node.order);
  const placed = new Map<ParsedTocNode, Placed>();
  const newPath = new Map<Placed, string>();
  const newOrdered: Placed[] = [];
  for (const { item, depth, parent } of newTree) {
    const entry: Placed = { node: item, parent: parent === null ? null : placed.get(parent)!, depth };
    placed.set(item, entry);
    const above = entry.parent === null ? '' : `${newPath.get(entry.parent)!}${PATH_JOIN}`;
    newPath.set(entry, `${above}${foldTitle(item.title)}`);
    newOrdered.push(entry);
  }

  const oldGroups = groupBy(oldTree.map(({ item }) => item), (node) => `${oldPath.get(node)}${PAGE_JOIN}${node.pageIndex}`);
  const newGroups = groupBy(newOrdered, (entry) => `${newPath.get(entry)}${PAGE_JOIN}${entry.node.pageIndex}`);

  const idFor = new Map<Placed, string>();
  const matchedOld = new Set<string>();
  for (const [key, news] of newGroups) {
    const olds = oldGroups.get(key);
    if (!olds || olds.length !== news.length) continue;
    news.forEach((entry, index) => {
      idFor.set(entry, olds[index].id);
      matchedOld.add(olds[index].id);
    });
  }

  const referencedIds = new Set(referenced);
  const stranded = oldTree
    .map(({ item }) => item)
    .filter((node) => referencedIds.has(node.id) && !matchedOld.has(node.id));
  if (stranded.length > 0) return { stranded };

  let highest = -1;
  for (const id of [...previous.map((node) => node.id), ...referenced]) {
    const number = idNumber(id);
    if (number !== null && number > highest) highest = number;
  }
  let added = 0;
  for (const entry of newOrdered) {
    if (idFor.has(entry)) continue;
    highest += 1;
    added += 1;
    idFor.set(entry, `${bookId}:toc${highest}`);
  }

  const nodes: TocNode[] = newOrdered.map((entry, order) => ({
    id: idFor.get(entry)!,
    bookId,
    parentId: entry.parent === null ? null : idFor.get(entry.parent)!,
    title: entry.node.title,
    pageIndex: entry.node.pageIndex,
    order,
    depth: entry.depth,
  }));
  return { nodes, kept: newOrdered.length - added, added, dropped: previous.length - matchedOld.size };
}

export function isContentsRefusal(result: ContentsMapping | ContentsRefusal): result is ContentsRefusal {
  return 'stranded' in result;
}
