import { useCallback, useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import type { useApp } from '../../app/AppContext';
import type { SharedPair } from '../../app/sharedPair';
import { toArabicNumerals } from '../../lib/arabic';
import type { PageMeta } from '../../platform/storage/StorageAdapter';
import type { Block, Book } from '../../types';
import type { useMarks } from './useMarks';
import { Button, LinkButton } from '../kit';
import type { BlockListHandle } from './BlockList';
import type { useHeaderHeight } from './useHeaderHeight';
import type { ReadingMode } from './readingMode';
import type { TapShows } from './tapShows';
import { goBack } from './returnPlace';

// The reader's sticky header: the way back to the library, the book and
// section titles, the ج/ص of the visible block (a button that opens Search),
// the read-mark arrows, and the Contents, Search, Share and Show/Hide cards
// buttons. `ReadMarkNav` is its own part. Moved verbatim from ReaderScreen.tsx
// in restructure Phase 5 step 5h1 (docs/refactor/plans/phase5-big-ui-files.md).
//
// It also held a jump to a printed page, ج and ص boxes and a Go button, until
// the UI feedback plan (docs/plans/ui-feedback.md, item 2) folded that into
// Search: a page number typed there offers "Go to ج… ص…" (SearchPanel). The
// boxes took about a third of the header's first line, and in portrait pushed
// it onto a second.

export function ReaderHeader({
  headerRef,
  readOnly,
  pair,
  switchBook,
  openedFromMatn,
  openedFromReview,
  book,
  activeTocTitle,
  currentMeta,
  openSearch,
  marks,
  visibleBlock,
  middleBlock,
  whollyInView,
  listRef,
  setShowToc,
  showSearch,
  setShowSearch,
  shareButtonRef,
  setShowShare,
  sideBySide,
  updateSettings,
  settings,
  readingMode,
  setReadingMode,
  tapShows,
  setTapShows,
}: {
  headerRef: ReturnType<typeof useHeaderHeight>['headerRef'];
  readOnly: boolean;
  /** A shared matn and sharḥ: this is one of its two books. */
  pair: SharedPair | null;
  /** To the other of the two. */
  switchBook: (bookId: string) => void;
  /** This sharḥ was opened from a note under its matn (returnPlace.ts). */
  openedFromMatn: boolean;
  openedFromReview: boolean;
  book: Book;
  activeTocTitle: string | undefined;
  currentMeta: PageMeta | undefined;
  /** Opens Search with its box focused, for a word or a page number. */
  openSearch: () => void;
  marks: ReturnType<typeof useMarks>;
  visibleBlock: Block | null;
  middleBlock: Block | null;
  whollyInView: { first: number; last: number } | null;
  listRef: RefObject<BlockListHandle | null>;
  setShowToc: Dispatch<SetStateAction<boolean>>;
  showSearch: boolean;
  setShowSearch: Dispatch<SetStateAction<boolean>>;
  shareButtonRef: RefObject<HTMLSpanElement | null>;
  setShowShare: Dispatch<SetStateAction<boolean>>;
  sideBySide: boolean;
  updateSettings: ReturnType<typeof useApp>['updateSettings'];
  settings: ReturnType<typeof useApp>['settings'];
  readingMode: ReadingMode;
  setReadingMode: (mode: ReadingMode) => void;
  /** What a tap shows in Reading mode, in a matn with a sharḥ; elsewhere there is no choice. */
  tapShows: TapShows | undefined;
  setTapShows: (shows: TapShows) => void;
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
      {!readOnly && !openedFromMatn && !openedFromReview && (
        <LinkButton to={{ name: 'library' }} variant="ghost">
          ← Library
        </LinkButton>
      )}
      {/* In the Library button's place: with both, the header takes a second
          line in portrait. The Library is one step further, from the matn. */}
      {(openedFromMatn || openedFromReview) && (
        <Button variant="primary" onClick={goBack}>
          {openedFromMatn ? 'Back to matn' : 'Back to review'}
        </Button>
      )}
      {pair && !openedFromMatn && (
        <BookSwitch
          label="Matn or Sharh"
          options={[[pair.matnId, 'Matn'], [pair.sharhId, 'Sharh']]}
          chosen={book.id}
          onChoose={switchBook}
        />
      )}

      {/* Beside the switch a phone has no width left for the title, so there it
          is a line of its own under the buttons. */}
      <div
        className={pair ? 'order-last flex min-w-0 basis-full items-baseline gap-3 min-[480px]:order-none min-[480px]:block min-[480px]:flex-1' : 'min-w-0 flex-1'}
        dir={pair ? 'rtl' : undefined}
      >
        <p className={`arabic truncate text-sm font-semibold${pair ? ' shrink-0 max-w-[60%] min-[480px]:max-w-none' : ''}`} dir="rtl">
          {book.title}
        </p>
        {activeTocTitle && (
          <p className="arabic truncate text-[11px] text-muted" dir="rtl">
            {activeTocTitle}
          </p>
        )}
      </div>

      {/* Where the reader is, and the way to somewhere else: the jump to a
          page is one tap from where its boxes were (the owner's answer to
          Q10). Its name stays the ج/ص it shows, which is what a reader
          looking at it would call it; the title says what it does. */}
      {currentMeta && (
        <button
          type="button"
          onClick={openSearch}
          title="Find a word or a page"
          className="arabic shrink-0 rounded bg-parchment px-2 py-1 text-xs text-muted hover:bg-rule"
          dir="rtl"
        >
          {currentMeta.volume !== null && `ج${toArabicNumerals(currentMeta.volume)} `}
          {currentMeta.printPage !== null && `ص${toArabicNumerals(currentMeta.printPage)}`}
        </button>
      )}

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
      {!readOnly && <ReadingModeSwitch mode={readingMode} onChange={setReadingMode} tapShows={tapShows} setTapShows={setTapShows} />}

      <Button onClick={() => setShowToc(true)}>Contents</Button>
      <Button onClick={() => setShowSearch((value) => !value)}>Search</Button>
      {/* Publishing is the author's act and is never offered inside somebody
          else's shared view — a visitor cannot re-share what they were sent. */}
      {!readOnly && (
        <span ref={shareButtonRef}>
          <Button onClick={() => setShowShare(true)}>Share</Button>
        </span>
      )}
      {/* While Search has the panel's place (beside the text), the cards
          are not on screen whatever the setting says, so the button offers
          them: Show cards closes Search and opens the panel. */}
      {sideBySide && !pair && (
        <Button
          onClick={() => {
            if (showSearch) {
              setShowSearch(false);
              if (settings.panelCollapsed) void updateSettings({ panelCollapsed: false });
              return;
            }
            void updateSettings({ panelCollapsed: !settings.panelCollapsed });
          }}
          title="Ctrl/⌘ + \"
        >
          {settings.panelCollapsed || showSearch ? 'Show cards' : 'Hide cards'}
        </Button>
      )}
    </header>
  );
}

/** The two books of a shared pair, side by side as Study and Reading are. */
function BookSwitch({
  label,
  options,
  chosen,
  onChoose,
}: {
  label: string;
  options: [string, string][];
  chosen: string;
  onChoose: (id: string) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex shrink-0 overflow-hidden rounded-md border border-rule text-sm">
      {options.map(([id, text], index) => (
        <button
          key={id}
          type="button"
          onClick={() => id !== chosen && onChoose(id)}
          aria-pressed={id === chosen}
          className={`px-3 py-1.5 ${index > 0 ? 'border-l border-rule' : ''} ${
            id === chosen ? 'bg-accent text-on-solid' : 'bg-surface text-muted hover:bg-parchment'
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/**
 * The book's reading mode, as two buttons side by side: which one is on must
 * be readable at a glance in the middle of a lesson, which a single toggle
 * labelled with the mode it would switch to is not.
 *
 * In a matn with a sharḥ, Reading tapped again opens the choice of what a tap
 * shows. It has no button of its own because the header has no room for one in
 * portrait: it would take a second line.
 */
function ReadingModeSwitch({
  mode,
  onChange,
  tapShows,
  setTapShows,
}: {
  mode: ReadingMode;
  onChange: (mode: ReadingMode) => void;
  tapShows: TapShows | undefined;
  setTapShows: (shows: TapShows) => void;
}) {
  const [choosing, setChoosing] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const choice = mode === 'reading' ? tapShows : undefined;
  const options: [ReadingMode, string, string][] = [
    ['study', 'Study', 'Select a passage to translate it into a card, and mark the text'],
    ['reading', 'Reading', 'Tap a paragraph to see its quick translation under it'],
  ];
  const close = useCallback(() => setChoosing(false), []);
  return (
    <div ref={box} className="relative shrink-0">
      <div
        role="group"
        aria-label="Study or Reading"
        className="flex overflow-hidden rounded-md border border-rule text-xs"
      >
        {options.map(([id, label, hint], index) => (
          <button
            key={id}
            onClick={() => {
              if (id === 'reading' && choice) setChoosing(!choosing);
              else {
                setChoosing(false);
                onChange(id);
              }
            }}
            title={id === 'reading' && choice ? 'Choose what a tap shows' : hint}
            aria-pressed={mode === id}
            aria-haspopup={id === 'reading' && choice ? 'menu' : undefined}
            aria-expanded={id === 'reading' && choice ? choosing : undefined}
            className={`px-2 py-1 ${index > 0 ? 'border-l border-rule' : ''} ${
              mode === id ? 'bg-accent text-on-solid' : 'bg-surface text-muted hover:bg-parchment'
            }`}
          >
            {label}
            {id === 'reading' && choice && (
              <span aria-hidden>
                {choice !== 'both' && <span className="hidden min-[900px]:inline">: {choice === 'sharh' ? 'Sharh' : 'Translation'}</span>} ▾
              </span>
            )}
          </button>
        ))}
      </div>
      {choosing && choice && <TapShowsMenu box={box} shows={choice} onChoose={setTapShows} onClose={close} />}
    </div>
  );
}

const TAP_SHOWS: [TapShows, string, string][] = [
  ['both', 'Both', 'The translation, and the sharh under it'],
  ['translation', 'Translation', 'The sharh stays out of the way'],
  ['sharh', 'Sharh', 'Nothing is sent to Gemini'],
];

function TapShowsMenu({
  box,
  shows,
  onChoose,
  onClose,
}: {
  box: RefObject<HTMLDivElement | null>;
  shows: TapShows;
  onChoose: (shows: TapShows) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    // The tap that closes the menu does nothing else: on a paragraph it would
    // open it, and could send a request nobody meant.
    const outside = (event: MouseEvent) => {
      if (box.current?.contains(event.target as Node)) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('click', outside, true);
    document.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('click', outside, true);
      document.removeEventListener('keydown', onEscape);
    };
  }, [box, onClose]);

  return (
    <div
      dir="ltr"
      role="menu"
      aria-label="A tap shows"
      className="ltr-isolate absolute top-full right-0 z-50 mt-1 w-72 rounded-lg border border-rule bg-surface p-1 shadow-xl"
    >
      <p className="px-3 pt-1 text-xs text-muted">A tap on a paragraph shows</p>
      {TAP_SHOWS.map(([id, label, hint]) => (
        <button
          key={id}
          type="button"
          role="menuitemradio"
          aria-checked={shows === id}
          onClick={() => {
            onChoose(id);
            onClose();
          }}
          className="flex min-h-11 w-full items-center gap-2 rounded px-3 py-1.5 text-left hover:bg-parchment"
        >
          <span aria-hidden className="w-4 shrink-0 text-accent">{shows === id && '✓'}</span>
          <span>
            <span className="block text-sm">{label}</span>
            <span className="block text-xs text-muted">{hint}</span>
          </span>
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
