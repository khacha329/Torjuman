import { useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import type { useApp } from '../../app/AppContext';
import { parseArabicNumber, toArabicNumerals } from '../../lib/arabic';
import type { PageMeta } from '../../platform/storage/StorageAdapter';
import type { Block, Book } from '../../types';
import type { useMarks } from './useMarks';
import { Button, LinkButton } from '../kit';
import type { BlockListHandle } from './BlockList';
import type { useReaderNavigation } from './useReaderNavigation';
import type { useHeaderHeight } from './useHeaderHeight';
import type { ReadingMode } from './readingMode';

// The reader's sticky header: the way back to the library, the book and
// section titles, the ج/ص of the visible block, the jump to a printed page,
// the read-mark arrows, and the Contents, Search, Share and Show/Hide cards
// buttons. `ReadMarkNav` and `JumpToPage` are its own parts. Moved verbatim
// from ReaderScreen.tsx in restructure Phase 5 step 5h1
// (docs/refactor/plans/phase5-big-ui-files.md).

export function ReaderHeader({
  headerRef,
  readOnly,
  book,
  activeTocTitle,
  currentMeta,
  pageMeta,
  jumpToPage,
  marks,
  visibleBlock,
  middleBlock,
  whollyInView,
  listRef,
  setShowToc,
  setShowSearch,
  shareButtonRef,
  setShowShare,
  sideBySide,
  updateSettings,
  settings,
  readingMode,
  setReadingMode,
}: {
  headerRef: ReturnType<typeof useHeaderHeight>['headerRef'];
  readOnly: boolean;
  book: Book;
  activeTocTitle: string | undefined;
  currentMeta: PageMeta | undefined;
  pageMeta: Map<number, PageMeta>;
  jumpToPage: ReturnType<typeof useReaderNavigation>['jumpToPage'];
  marks: ReturnType<typeof useMarks>;
  visibleBlock: Block | null;
  middleBlock: Block | null;
  whollyInView: { first: number; last: number } | null;
  listRef: RefObject<BlockListHandle | null>;
  setShowToc: Dispatch<SetStateAction<boolean>>;
  setShowSearch: Dispatch<SetStateAction<boolean>>;
  shareButtonRef: RefObject<HTMLSpanElement | null>;
  setShowShare: Dispatch<SetStateAction<boolean>>;
  sideBySide: boolean;
  updateSettings: ReturnType<typeof useApp>['updateSettings'];
  settings: ReturnType<typeof useApp>['settings'];
  readingMode: ReadingMode;
  setReadingMode: (mode: ReadingMode) => void;
}) {
  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-30 flex shrink-0 flex-wrap items-center gap-2 border-b border-rule bg-surface/85 px-3 py-2 backdrop-blur"
    >
      {/* A shared link is a chapter, not a door into the app.
          Someone sent this to read; the library behind it is not theirs and
          holds nothing for them. With the banner's exit gone too, a shared
          view now has no route out at all, which is the intent: the page
          shows what was shared and stops there. Note this hides the
          affordance, not the route — the app is client-side, so anyone who
          edits the URL still lands on their own (empty) library. */}
      {!readOnly && (
        <LinkButton to={{ name: 'library' }} variant="ghost">
          ← Library
        </LinkButton>
      )}

      <div className="min-w-0 flex-1">
        <p className="arabic truncate text-sm font-semibold" dir="rtl">
          {book.title}
        </p>
        {activeTocTitle && (
          <p className="arabic truncate text-[11px] text-muted" dir="rtl">
            {activeTocTitle}
          </p>
        )}
      </div>

      {currentMeta && (
        <span className="arabic shrink-0 rounded bg-parchment px-2 py-1 text-xs text-muted" dir="rtl">
          {currentMeta.volume !== null && `ج${toArabicNumerals(currentMeta.volume)} `}
          {currentMeta.printPage !== null && `ص${toArabicNumerals(currentMeta.printPage)}`}
        </span>
      )}

      <JumpToPage pageMeta={pageMeta} onJump={jumpToPage} />

      {marks.readPositions.length > 0 && (
        <ReadMarkNav
          positions={marks.readPositions}
          currentOrder={(middleBlock ?? visibleBlock)?.order ?? 0}
          whollyInView={whollyInView}
          onJump={(order) => listRef.current?.scrollToOrder(order, 'center')}
        />
      )}

      {/* Study or Reading, remembered per book (readingMode.ts). Not in a
          shared view: a visitor has no key, and Reading mode only translates. */}
      {!readOnly && <ReadingModeSwitch mode={readingMode} onChange={setReadingMode} />}

      <Button onClick={() => setShowToc(true)}>Contents</Button>
      <Button onClick={() => setShowSearch((value) => !value)}>Search</Button>
      {/* Publishing is the author's act and is never offered inside somebody
          else's shared view — a visitor cannot re-share what they were sent. */}
      {!readOnly && (
        <span ref={shareButtonRef}>
          <Button onClick={() => setShowShare(true)}>Share</Button>
        </span>
      )}
      {sideBySide && (
        <Button
          onClick={() => void updateSettings({ panelCollapsed: !settings.panelCollapsed })}
          title="Ctrl/⌘ + \"
        >
          {settings.panelCollapsed ? 'Show cards' : 'Hide cards'}
        </Button>
      )}
    </header>
  );
}

/**
 * The book's reading mode, as two buttons side by side: which one is on must
 * be readable at a glance in the middle of a lesson, which a single toggle
 * labelled with the mode it would switch to is not.
 */
function ReadingModeSwitch({
  mode,
  onChange,
}: {
  mode: ReadingMode;
  onChange: (mode: ReadingMode) => void;
}) {
  const options: [ReadingMode, string, string][] = [
    ['study', 'Study', 'Select a passage to translate it into a card, and mark the text'],
    ['reading', 'Reading', 'Tap a paragraph to see its quick translation under it'],
  ];
  return (
    <div
      role="group"
      aria-label="Study or Reading"
      className="inline-flex shrink-0 overflow-hidden rounded-md border border-rule text-xs"
    >
      {options.map(([id, label, hint], index) => (
        <button
          key={id}
          onClick={() => onChange(id)}
          title={hint}
          aria-pressed={mode === id}
          className={`px-2 py-1 ${index > 0 ? 'border-l border-rule' : ''} ${
            mode === id ? 'bg-accent text-on-solid' : 'bg-surface text-muted hover:bg-parchment'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/**
 * Jump between passages marked to be read out, for running a session.
 *
 * Navigation only: it moves the scroll position and changes nothing about what
 * is displayed. Nothing is ever hidden or filtered.
 *
 * "Previous" and "next" are counted from `currentOrder`, the block at the
 * middle of the area below the header — where the jump centres a mark — so
 * the mark just reached is neither, and each arrow moves on from it. Counted
 * from the top block, a mark ↓ had centred was still below it, and ↓ found
 * it again (FOUND_ISSUES 39).
 *
 * A mark whose block is wholly on screen counts as reached too, by the
 * owner's decision (2026-11-26) on FOUND_ISSUES 52, and the arrows pass over
 * it to the next mark, or are off if there is none. A mark in the first or
 * last half-screen of the book cannot be centred: the jump was clamped at the
 * end of the page, nothing moved, and the arrow went on offering the same
 * mark, a tap that did nothing.
 */
function ReadMarkNav({
  positions,
  currentOrder,
  whollyInView,
  onJump,
}: {
  positions: number[];
  currentOrder: number;
  whollyInView: { first: number; last: number } | null;
  onJump: (order: number) => void;
}) {
  const reached = (order: number) =>
    whollyInView !== null && order >= whollyInView.first && order <= whollyInView.last;
  const previous = [...positions].reverse().find((order) => order < currentOrder && !reached(order));
  const next = positions.find((order) => order > currentOrder && !reached(order));

  return (
    <div className="flex shrink-0 items-center gap-0.5 rounded-md border border-rule">
      <button
        onClick={() => previous !== undefined && onJump(previous)}
        disabled={previous === undefined}
        className="px-2 py-1 text-xs text-muted hover:bg-rule disabled:opacity-30"
        title="Previous passage marked to read"
      >
        ↑
      </button>
      <span className="text-[10px] text-muted" title="Passages marked to read">
        {positions.length}
      </span>
      <button
        onClick={() => next !== undefined && onJump(next)}
        disabled={next === undefined}
        className="px-2 py-1 text-xs text-muted hover:bg-rule disabled:opacity-30"
        title="Next passage marked to read"
      >
        ↓
      </button>
    </div>
  );
}

/** Jump by printed volume/page (ج / ص), the numbers he will have in the book. */
function JumpToPage({
  pageMeta,
  onJump,
}: {
  pageMeta: Map<number, PageMeta>;
  onJump: (pageIndex: number) => void;
}) {
  const [volume, setVolume] = useState('');
  const [page, setPage] = useState('');

  const go = () => {
    const targetPage = parseArabicNumber(page);
    if (targetPage === null) return;
    const targetVolume = parseArabicNumber(volume);

    for (const meta of pageMeta.values()) {
      if (meta.printPage !== targetPage) continue;
      if (targetVolume !== null && meta.volume !== targetVolume) continue;
      onJump(meta.pageIndex);
      return;
    }
  };

  return (
    <div className="flex shrink-0 items-center gap-1 text-xs">
      <span className="arabic text-muted">ج</span>
      <input
        value={volume}
        onChange={(event) => setVolume(event.target.value)}
        onKeyDown={(event) => event.key === 'Enter' && go()}
        className="w-10 rounded border border-rule px-1 py-1 text-center"
        aria-label="Volume"
      />
      <span className="arabic text-muted">ص</span>
      <input
        value={page}
        onChange={(event) => setPage(event.target.value)}
        onKeyDown={(event) => event.key === 'Enter' && go()}
        className="w-14 rounded border border-rule px-1 py-1 text-center"
        aria-label="Printed page"
      />
      <Button onClick={go}>Go</Button>
    </div>
  );
}
