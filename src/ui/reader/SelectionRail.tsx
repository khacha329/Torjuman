import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useReadOnly } from '../../app/readOnly';
import { RAIL_WIDTH } from '../useLayoutMode';

// Actions for the current selection, in a vertical rail on the left edge.
//
// ---------------------------------------------------------------------------
// Why the left edge, and why not the bottom
//
// Amendment 10 moved these actions to a bar pinned to the bottom, to get clear
// of the system selection toolbar that Android draws above the WebView. That
// worked until Chrome started rendering its own "search the selected text"
// suggestion chip near the bottom of the viewport — also above page content,
// also on top of the bar. Two pieces of browser chrome now compete for the
// bottom edge, and the app loses both times.
//
// Left is the right answer for three reasons, none of them about the chip:
//
//   1. The reading surface is RTL, so the left edge is the *trailing* margin —
//      the side least likely to hold the text just selected.
//   2. The right margin is already spoken for by mark bands and the
//      translated-range indicator from Amendments 3 and 5.
//   3. The system chip is a bottom-edge phenomenon; a vertical rail simply is
//      not in that space.
//
// Its width is reserved in the reader layout rather than floated over the text,
// so the Arabic column is exactly as wide with the rail showing as without it.
// Nothing reflows when a selection is made.
//
// This is built as the primary interaction surface, not as a workaround. The
// eventual Capacitor build can override `startActionMode` and suppress the
// system chip entirely — at which point the rail stays, because it is better.
// ---------------------------------------------------------------------------

export interface SelectionRailProps {
  /** True when the selection is exactly one word — enables the word actions. */
  singleWord: boolean;
  /**
   * True when the selection is short enough to be a name — roughly one to five
   * words. Longer than that is a phrase, and offering to look it up in a
   * biographical dictionary would be an affordance that never succeeds.
   */
  shortSelection: boolean;
  busy: boolean;
  dictionaryAvailable: boolean;
  meaningAvailable: boolean;
  /** Whether any biographical work is imported and indexed. */
  biographyAvailable: boolean;
  /**
   * Viewport y of the middle of the selection. The rail centres on it where
   * there is room and clamps to stay wholly on screen where there is not.
   */
  centerY: number | null;
  onTranslate: () => void;
  /** A Sources card for the selection: a search box, prefilled, searched only when confirmed. */
  onSources: () => void;
  onMeaning: () => void;
  onDictionary: () => void;
  onBiography: () => void;
  onMarkRead: () => void;
  onMarkSkip: () => void;
  onClearMarks: () => void;
}

export function SelectionRail({
  singleWord,
  shortSelection,
  busy,
  dictionaryAvailable,
  meaningAvailable,
  biographyAvailable,
  centerY,
  onTranslate,
  onSources,
  onMeaning,
  onDictionary,
  onBiography,
  onMarkRead,
  onMarkSkip,
  onClearMarks,
}: SelectionRailProps) {
  const readOnly = useReadOnly();
  const railRef = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState<number | null>(null);

  // Centred on the selection, clamped so the whole rail stays on screen — the
  // case that matters is a selection in the first or last line of the viewport,
  // where centring alone would put half the actions out of reach.
  useEffect(() => {
    const place = () => {
      const height = railRef.current?.offsetHeight ?? 0;
      const margin = 12;
      const wanted = (centerY ?? window.innerHeight / 2) - height / 2;
      const highest = margin;
      const lowest = Math.max(margin, window.innerHeight - height - margin);
      setTop(Math.min(Math.max(wanted, highest), lowest));
    };

    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [centerY, singleWord]);

  return (
    <div
      ref={railRef}
      dir="ltr"
      role="toolbar"
      aria-label="Actions for the selected text"
      // Above the card bottom sheet, which sits at z-50.
      className="ltr-isolate no-select selection-rail fixed z-[60] flex flex-col items-center gap-1 rounded-r-xl border border-l-0 border-rule bg-surface/95 py-2 shadow-[2px_0_12px_rgba(0,0,0,0.10)] backdrop-blur"
      style={{
        top: top ?? -9999,
        left: 'env(safe-area-inset-left, 0px)',
        width: RAIL_WIDTH,
        visibility: top === null ? 'hidden' : 'visible',
      }}
      // Tapping the rail must not alter or clear the selection, which is what
      // every action is about to read.
      onMouseDown={(event) => event.preventDefault()}
      onTouchStart={(event) => event.preventDefault()}
    >
      {/* Translate spends somebody's money on somebody's key, and Sources
          makes a card whose Explain does. In a shared view there is neither
          key nor a card list to add to, so they are absent rather than
          disabled — see app/readOnly.ts. */}
      {!readOnly && (
        <>
          <RailAction
            label={busy ? 'Translating…' : 'Translate'}
            onClick={onTranslate}
            disabled={busy}
            primary
          >
            {busy ? <SpinnerIcon /> : <TranslateIcon />}
          </RailAction>

          {/* Free: it asks no model. Explain is a button on the card it makes. */}
          <RailAction label="Sources — what the books say about this phrase" onClick={onSources}>
            <SourcesIcon />
          </RailAction>
        </>
      )}

      {/* Biography sits between the phrase actions and the word actions
          because a name is neither: one to five words, which is shorter than a
          phrase worth translating and longer than a word worth glossing.

          Deliberately NOT a pre-marked tint on every name in the text. A
          six-volume commentary names hundreds of people, and tinting them all
          would bury the marks, entities and translated ranges already
          competing for the same visual channels. On demand costs nothing when
          unused. */}
      {shortSelection && (
        <>
          <Divider />
          <RailAction
            label={
              biographyAvailable
                ? 'Biography — look this name up in the imported biographical works'
                : 'Biography — none imported; Settings → Library → Add from catalog'
            }
            onClick={onBiography}
            disabled={!biographyAvailable}
          >
            <BiographyIcon />
          </RailAction>
        </>
      )}

      {singleWord && (
        <>
          <Divider />
          {/* Meaning is a model call; Dictionary is a lookup in a book the
              visitor may have imported themselves, and stays. */}
          {!readOnly && (
            <RailAction
              label={
                meaningAvailable
                  ? 'Meaning — English, as used in this sentence'
                  : 'Meaning — not cached; needs a connection and a key. Dictionary works offline'
              }
              onClick={onMeaning}
              disabled={!meaningAvailable}
            >
              <MeaningIcon />
            </RailAction>
          )}
          <RailAction
            label={
              dictionaryAvailable
                ? 'Dictionary — the classical entry for this word’s root'
                : 'Dictionary — none imported; Settings → Library → Reference works'
            }
            onClick={onDictionary}
            disabled={!dictionaryAvailable}
          >
            <DictionaryIcon />
          </RailAction>
        </>
      )}

      {/* The author's marks are shown in a shared view but cannot be changed:
          they are the preparation being handed over, not a shared workspace. */}
      {!readOnly && (
        <>
          <Divider />

          <RailAction label="Mark to be read out in the session" onClick={onMarkRead}>
            <ReadIcon />
          </RailAction>
          <RailAction label="Mark to be passed over" onClick={onMarkSkip}>
            <SkipIcon />
          </RailAction>
          <RailAction label="Clear any marks touching this selection" onClick={onClearMarks} muted>
            <ClearIcon />
          </RailAction>
        </>
      )}
    </div>
  );
}

function Divider() {
  return <span className="my-0.5 h-px w-6 bg-rule" aria-hidden />;
}

/**
 * One icon button.
 *
 * Icons only, because seven labelled buttons stacked vertically would be a
 * column of text down the side of the page. The label is the accessible name,
 * the hover title, and — since neither exists on a touchscreen — a flyout on
 * long press.
 */
function RailAction({
  children,
  label,
  onClick,
  disabled,
  primary,
  muted,
}: {
  children: ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
  muted?: boolean;
}) {
  const [showLabel, setShowLabel] = useState(false);
  const holdTimer = useRef<number | undefined>(undefined);

  const startHold = () => {
    holdTimer.current = window.setTimeout(() => setShowLabel(true), 450);
  };
  const endHold = () => {
    window.clearTimeout(holdTimer.current);
    setShowLabel(false);
  };

  useEffect(() => () => window.clearTimeout(holdTimer.current), []);

  const tone = primary
    ? 'bg-accent text-on-solid hover:opacity-90'
    : muted
      ? 'text-muted hover:bg-rule'
      : 'text-ink hover:bg-rule';

  return (
    <div className="relative">
      <button
        onClick={onClick}
        disabled={disabled}
        title={label}
        aria-label={label}
        onPointerDown={startHold}
        onPointerUp={endHold}
        onPointerLeave={endHold}
        onPointerCancel={endHold}
        onContextMenu={(event) => event.preventDefault()}
        // 44px is the floor for a tap target and this is the app's primary
        // interaction surface, so it gets more than the floor.
        className={`flex h-11 w-11 items-center justify-center rounded-lg transition disabled:cursor-not-allowed disabled:opacity-40 ${tone}`}
      >
        {children}
      </button>

      {showLabel && (
        <span className="pointer-events-none absolute top-1/2 left-full z-10 ms-2 -translate-y-1/2 rounded-md bg-ink px-2 py-1 text-[11px] whitespace-nowrap text-on-solid shadow-lg">
          {label}
        </span>
      )}
    </div>
  );
}

// Inline SVG rather than an icon dependency: seven glyphs is not a reason to
// add a package, and these inherit `currentColor` so the tones above just work.

const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

function TranslateIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" {...stroke} aria-hidden>
      <path d="M4 5h8M8 5v2c0 3-1.8 5.5-4 6.5" />
      <path d="M5.5 9c1 2.2 2.9 3.8 5.5 4.5" />
      <path d="m12.5 20 3.75-9 3.75 9M14 17.2h4.5" />
    </svg>
  );
}

function SourcesIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" {...stroke} aria-hidden>
      <path d="M9.5 9a2.5 2.5 0 1 1 3.4 2.3c-.6.3-.9.9-.9 1.5v.7" />
      <circle cx="12" cy="17" r=".6" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="8.5" />
    </svg>
  );
}

function MeaningIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" {...stroke} aria-hidden>
      <path d="M4 17V7a1 1 0 0 1 1-1h5.5a2.5 2.5 0 0 1 2.5 2.5V18" />
      <path d="M13 8.5A2.5 2.5 0 0 1 15.5 6H20a1 1 0 0 1 1 1v10" />
      <path d="M4 17h7.5M13 17H21" />
    </svg>
  );
}

function DictionaryIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" {...stroke} aria-hidden>
      <path d="M5 4h11a2 2 0 0 1 2 2v14H6a1.5 1.5 0 0 1 0-3h12" />
      <path d="M9 8h6M9 11.5h4" />
    </svg>
  );
}

/** A person, for the biographical lookup. Distinct in silhouette from the
 *  book-shaped Dictionary icon it sits next to. */
function BiographyIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" {...stroke} aria-hidden>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5.5 20a6.5 6.5 0 0 1 13 0" />
    </svg>
  );
}

function ReadIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" {...stroke} aria-hidden>
      <path d="M4 8h16M4 12h11" />
      <path d="M4 18h16" strokeWidth="2.6" className="text-accent" />
    </svg>
  );
}

function SkipIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden>
      <rect x="3.5" y="8" width="17" height="8" rx="1.5" className="fill-skip" opacity="0.45" />
      <path d="M6 12h12" {...stroke} />
    </svg>
  );
}

function ClearIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" {...stroke} aria-hidden>
      <path d="m8.5 15.5 7-7M8.5 8.5l7 7" />
      <circle cx="12" cy="12" r="8.5" />
    </svg>
  );
}

function SpinnerIcon() {
  return (
    <span className="h-4 w-4 animate-spin rounded-full border-2 border-on-solid/40 border-t-on-solid" />
  );
}
