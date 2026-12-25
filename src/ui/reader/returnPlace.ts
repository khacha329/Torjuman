import { useEffect, useState } from 'react';

// The paragraph a note of the sharḥ was opened from, so that Back returns to
// it with its translation open (docs/plans/matn-sharh.md, PR 6).
//
// Kept in the history entry's own state, not in a variable or the address.
// The reader is mounted afresh on Back, and an entry's state comes back with
// that entry and no other: the same book opened from the Library opens at its
// saved place. It also outlives the tab being put to sleep. In the address it
// would send every later reload to the paragraph.

const KEY = 'matnReturn';

function stored(): string | undefined {
  const state: unknown = window.history.state;
  if (typeof state !== 'object' || state === null || !(KEY in state)) return undefined;
  return typeof state[KEY] === 'string' ? state[KEY] : undefined;
}

/** Called just before leaving the matn for a note. */
export function rememberReturn(blockId: string): void {
  window.history.replaceState({ ...window.history.state, [KEY]: blockId }, '');
}

/**
 * The paragraph this open of the book returns to, if any, and the block to
 * open at: that paragraph, until a link names another block. Used once, so a
 * reload opens the saved place as ever.
 */
export function useReturnPlace(startBlockId: string | undefined): { blockId: string | undefined; openAt: string | undefined } {
  const [first] = useState(() => ({ blockId: stored(), startBlockId }));
  useEffect(() => {
    if (stored() === undefined) return;
    window.history.replaceState({ ...window.history.state, [KEY]: undefined }, '');
  }, []);
  return {
    blockId: first.blockId,
    openAt: startBlockId === first.startBlockId ? (first.blockId ?? startBlockId) : startBlockId,
  };
}
