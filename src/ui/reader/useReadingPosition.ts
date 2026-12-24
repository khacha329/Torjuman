import { useEffect, useRef, useState, type RefObject } from 'react';
import type { useApp } from '../../app/AppContext';
import { replaceRoute } from '../../app/router';
import type { Block } from '../../types';
import type { BlockListHandle } from './BlockList';
import type { useReaderNavigation } from './useReaderNavigation';

// Where the reader opens a book, and the place saved for it: the saved reading
// position restored once the blocks are in, or the block a link names
// (`startBlockId`, docs/plans/matn-sharh.md PR 1), and the position saved,
// debounced, as the visible block changes. `restoredRef` is its own.
// Moved verbatim from ReaderScreen.tsx in restructure Phase 5 step 5g2
// (docs/refactor/plans/phase5-big-ui-files.md); the link came later.

/** How long a jump to a linked block may still be settling (`settleOn`, blockLayout.ts), in ms. */
const SETTLE_MS = 500;
/** A scroll this soon after a touch, wheel or key is the reader's own, in ms. */
const INPUT_MS = 1000;

export function useReadingPosition({
  storage,
  bookId,
  startBlockId,
  loading,
  blocks,
  visibleBlock,
  listRef,
  jumpToBlock,
}: {
  storage: ReturnType<typeof useApp>['storage'];
  bookId: string;
  startBlockId: string | undefined;
  loading: boolean;
  blocks: Block[];
  visibleBlock: Block | null;
  listRef: RefObject<BlockListHandle | null>;
  jumpToBlock: ReturnType<typeof useReaderNavigation>['jumpToBlock'];
}) {
  const restoredRef = useRef(false);
  /** The linked block last jumped to, so that one link makes one jump. */
  const arrivedRef = useRef<string | undefined>(undefined);
  const arrivedAtRef = useRef(0);
  // Opened at a linked block and not moved since: a quick look, which leaves
  // the saved position as it was.
  const [looking, setLooking] = useState(false);

  // Go to the linked block. Declared before the restore, which it replaces. A
  // block the book does not have (a re-import can change them) is passed over,
  // and the book opens at its saved position as from the Library.
  useEffect(() => {
    if (loading || blocks.length === 0 || arrivedRef.current === startBlockId) return;
    arrivedRef.current = startBlockId;
    if (startBlockId === undefined || !blocks.some((block) => block.id === startBlockId)) return;
    restoredRef.current = true;
    arrivedAtRef.current = performance.now();
    setLooking(true);
    requestAnimationFrame(() => {
      arrivedAtRef.current = performance.now();
      // Its first line under the header, where a reader starts it, and not
      // the middle of the screen, where a card's or a search result's goes.
      jumpToBlock(startBlockId, 'start');
    });
  }, [loading, blocks, startBlockId, jumpToBlock]);

  // Restore the saved reading position once the blocks are in.
  useEffect(() => {
    if (loading || blocks.length === 0 || restoredRef.current) return;
    restoredRef.current = true;
    void storage.getReadingPosition(bookId).then((position) => {
      if (position) {
        requestAnimationFrame(() => listRef.current?.scrollToOrder(position.blockOrder));
      }
    });
  }, [loading, blocks.length, storage, bookId]);

  // The look ends with the reader's own scroll, or a jump asked for from
  // Contents, Search or a card. The page also scrolls by itself, when the jump
  // settles and when the screen turns, so a scroll counts only just after a
  // touch, wheel or key. A tap alone (to translate the paragraph) moves
  // nothing and ends nothing.
  useEffect(() => {
    if (!looking) return;
    let inputAt = -Infinity;
    const events = ['pointerdown', 'touchstart', 'touchmove', 'wheel', 'keydown'] as const;
    const onInput = () => {
      inputAt = performance.now();
    };
    const onScroll = () => {
      const now = performance.now();
      if (now - arrivedAtRef.current > SETTLE_MS && now - inputAt < INPUT_MS) setLooking(false);
    };
    for (const name of events) window.addEventListener(name, onInput, { capture: true, passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      for (const name of events) window.removeEventListener(name, onInput, { capture: true });
      window.removeEventListener('scroll', onScroll);
    };
  }, [looking]);

  // Read when a position is saved, not a dependency: dropping the link must
  // not save the same position a second time.
  const linkedRef = useRef(startBlockId);
  linkedRef.current = startBlockId;

  // Persist it as he reads, throttled so scrolling does not thrash IndexedDB.
  useEffect(() => {
    if (!visibleBlock || looking) return;
    const timer = setTimeout(() => {
      void storage.putReadingPosition({
        bookId,
        blockOrder: visibleBlock.order,
        updatedAt: Date.now(),
      });
      // From here the saved position is where he is. A link left in the
      // address would take him back to its block on a reload, or on coming
      // back from Settings.
      if (linkedRef.current !== undefined) replaceRoute({ name: 'reader', bookId });
    }, 900);
    return () => clearTimeout(timer);
  }, [visibleBlock, looking, storage, bookId]);
}
