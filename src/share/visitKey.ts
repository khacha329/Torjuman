import type { Block } from '../types';
import { sha256 } from '../lib/hash';

/**
 * What a paragraph's translation is kept under on a student's device: the link,
 * the paragraph and its words. Not `cacheKeyFor`, which also names the profile
 * and the glossary: after an update only the paragraphs whose words changed are
 * asked for again (docs/plans/share-matn-sharh.md), and Retranslate is there
 * for the rest.
 */
export function visitKeyFor(shareId: string, block: Pick<Block, 'id' | 'text'>): string {
  return sha256([shareId, block.id, block.text].join('|'));
}
