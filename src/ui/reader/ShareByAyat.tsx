import { useMemo, useState } from 'react';
import type { Block } from '../../types';
import {
  coveredUnits,
  unitHoldingBlock,
  unitSpan,
  type AyahUnitKind,
  type AyahUnitSpan,
  type IdentifiedBook,
} from '../../quran/ayahUnits';
import {
  NO_LEMMA_IN_PARAGRAPHS,
  PAST_THE_CAP,
  rangeOfSpan,
  rubsOfParagraphs,
  withinCap,
} from '../../share/buildBundle';
import type { PickedRange } from '../../share/updateShare';
import { Button } from '../kit';

// The share sheet's pick by āyāt, and the paragraph mode it carries into
// (docs/plans/share-updates.md, D10 and its "Narrowing" paragraph).
//
// ---------------------------------------------------------------------------
// By āyāt
//
// A tafsīr's own headings rarely say where a rubʿ or a ḥizb begins, so the
// units are placed by the āyāt the book explains (quran/ayahUnits.ts, D9):
// the sheet identifies the book once when it opens, and every select change
// only places units in that. The unit select lists the units the book has a
// lemma in, of one kind, and starts at the one whose span holds the paragraph
// on screen (the owner's answer of 2026-12-13). "Through"
// lists the following units up to the cap (one ḥizb, D4) and the first unit
// past it, which is refused with its sentence, so the owner sees where the
// cap falls rather than a list that silently stops. A sūrah longer than the
// cap is not offered at all: it is shared by ḥizb or rubʿ, and the sheet says
// which sūrahs that leaves out.
//
// ---------------------------------------------------------------------------
// By paragraphs
//
// Where a unit's boundary lands one paragraph off (a quotation ahead of time,
// the owner's ruling: shown, not guessed), "Adjust by paragraph" carries the
// pick's first and last paragraph into two selects (the owner's answer of
// 2026-12-12, "Switch to paragraphs"). The share is then recorded by those
// paragraphs, `by: { kind: 'blocks', fromLabel }`, under the unit's label,
// and Settings' Update keeps exactly them (D2). Each select is a window of
// ADJUST_WINDOW around its own carried end.
//
// The windows do not bound the cap: a pick already at four rubʿ, widened by
// a paragraph into the next rubʿ's first lemma, would be five, and the owner
// ruled "up to four consecutive rubʿ in one link" (D4). So a paragraph choice
// is held to the cap too, counted over the lemmas inside it
// (share/buildBundle.ts, rubsOfParagraphs), and refused with D4's sentence
// past it, as the āyāt pickers refuse; a choice with no lemma inside it has
// no āyah to count by and is refused with its own sentence. (Step 8 first
// said the windows made a second rule needless; its review found the
// widening, cf35298.)
// ---------------------------------------------------------------------------

/**
 * How many paragraphs each of the paragraph mode's selects offers on either
 * side of its carried end: Starts around the āyāt pick's first paragraph,
 * Ends around its last (never before the chosen start), so each lists at
 * most 2 × ADJUST_WINDOW + 1. A sūrah's heading and introduction, or a
 * lemma's commentary, is a handful of paragraphs in the books measured, so
 * twenty reaches over the neighbouring lemma's commentary; and the select
 * stays one a finger can scroll on the tablet. (Step 8 first listed Starts
 * from twenty before the start to the carried end, which for a ḥizb is
 * hundreds of options.) It sits beside the chapter mode's RANGE_CHOICES
 * (ShareChapter.tsx) in purpose: a native select long enough to be useful
 * and short enough to use.
 */
export const ADJUST_WINDOW = 20;

const KIND_NAMES: Record<AyahUnitKind, string> = { surah: 'Sūrah', hizb: 'Ḥizb', rub: 'Rubʿ' };

/** The first words of a paragraph, for a select's option or the Starts line. */
function firstWords(text: string, count = 8): string {
  const words = text.trim().split(/\s+/);
  return words.length > count ? `${words.slice(0, count).join(' ')}…` : words.join(' ');
}

/** The last words of a paragraph, for the Ends line. */
function lastWords(text: string, count = 8): string {
  const words = text.trim().split(/\s+/);
  return words.length > count ? `…${words.slice(-count).join(' ')}` : words.join(' ');
}

type Mode = 'toc' | 'ayah' | 'blocks';

/** The paragraph mode's state: what was carried from the āyāt pick, and the two choices. */
interface Adjusted {
  /** Indices in the identified book's blocks of the āyāt pick's first and last paragraph. */
  carriedFirst: number;
  carriedLast: number;
  /** The carried units' label, which the share keeps. */
  fromLabel: string;
  start: number;
  end: number;
}

/**
 * The sheet's mode and its by-āyāt and by-paragraph picks. Held by the sheet,
 * not by the pickers, so a pick survives a Preview and "Change the range".
 * `identity` is the book identified once for the open sheet; `visibleOrder`
 * the order of the block on screen, for the default unit (D10).
 */
export function useAyahPick(identity: IdentifiedBook | null, visibleOrder: number | null) {
  const [mode, setMode] = useState<Mode>('toc');
  const [kind, setKind] = useState<AyahUnitKind>('rub');
  const [chosen, setChosen] = useState<number | null>(null);
  const [through, setThrough] = useState<number | null>(null);
  const [adjusted, setAdjusted] = useState<Adjusted | null>(null);

  const covered = useMemo(() => (identity ? coveredUnits(identity, kind) : []), [identity, kind]);
  // A sūrah past the cap is not offered alone (D4): by ḥizb or rubʿ only.
  // A ḥizb is the cap and a rubʿ a quarter of it, so neither is ever left out.
  const offered = useMemo(() => covered.filter((span) => withinCap(kind, span.first, span.first)), [covered, kind]);
  const leftOut = covered.length - offered.length;

  const first = useMemo(() => {
    if (!identity || offered.length === 0) return null;
    if (chosen !== null && offered.some((span) => span.first === chosen)) return chosen;
    // The unit whose span holds the block on screen (the owner's answer of
    // 2026-12-13), else the lemma rule (quran/ayahUnits.ts, unitHoldingBlock).
    const here = visibleOrder === null ? offered[0].first : unitHoldingBlock(identity, kind, visibleOrder, covered);
    // The unit on screen when it is offered; else the next one offered, so a
    // long sūrah on screen defaults to the sūrah after it; else the last.
    return (offered.find((span) => span.first >= here) ?? offered[offered.length - 1]).first;
  }, [identity, offered, covered, chosen, visibleOrder, kind]);

  /** The following units for "Through": those within the cap, then the first past it. */
  const throughChoices = useMemo(() => {
    if (first === null) return [];
    const later = covered.filter((span) => span.first > first);
    const inside = later.filter((span) => withinCap(kind, first, span.first));
    const past = later.find((span) => !withinCap(kind, first, span.first));
    // Shown only when one following unit fits: for a ḥizb, the cap itself,
    // a select whose only choice is refused would offer nothing.
    return inside.length === 0 ? [] : past ? [...inside, past] : inside;
  }, [covered, first, kind]);

  const last = through !== null && throughChoices.some((span) => span.first === through) ? through : first;
  const pastCap = first !== null && last !== null && !withinCap(kind, first, last);
  const span: AyahUnitSpan | null =
    identity && first !== null && last !== null && !pastCap ? unitSpan(identity, kind, first, last) : null;

  const ayahPick = (): PickedRange | null => {
    if (!identity || !span) return null;
    const range = rangeOfSpan(identity, span);
    return {
      range,
      label: span.label,
      // In D2's order, so preselect's comparison of a record's `by` with the
      // pick's (JSON, share/updateShare.ts) does not depend on how it was built.
      by: { kind: 'ayah', unit: kind, first: span.first, last: span.last, from: span.from, to: span.to },
    };
  };

  // The cap on the paragraph choice (D4): the rubʿ its lemmas reach.
  const paragraphRubs = identity && adjusted ? rubsOfParagraphs(identity, adjusted.start, adjusted.end) : null;
  const paragraphRefusal =
    !adjusted ? null
    : paragraphRubs === null ? NO_LEMMA_IN_PARAGRAPHS
    : withinCap('rub', paragraphRubs[0], paragraphRubs[1]) ? null
    : PAST_THE_CAP;

  const blocksPick = (): PickedRange | null => {
    // Refused choices make no pick, so neither Preview nor, after it,
    // "Publish as" (which reseals the previewed pick) can seal one.
    if (!identity || !adjusted || paragraphRefusal !== null) return null;
    const blocks = identity.blocks.slice(adjusted.start, adjusted.end + 1);
    return {
      range: { blocks, label: adjusted.fromLabel },
      label: adjusted.fromLabel,
      by: { kind: 'blocks', fromLabel: adjusted.fromLabel },
    };
  };

  return {
    mode,
    setMode: (next: Mode) => setMode(next === 'blocks' && !adjusted ? 'ayah' : next),
    kind,
    setKind: (next: AyahUnitKind) => {
      setKind(next);
      setChosen(null);
      setThrough(null);
    },
    offered,
    leftOut,
    first,
    choose: (n: number) => {
      setChosen(n);
      setThrough(null);
    },
    throughChoices,
    through: last === first ? null : last,
    setThrough,
    pastCap,
    span,
    adjusted,
    /** Carry the āyāt pick's first and last paragraph into the paragraph mode. */
    adjust: () => {
      if (!span) return;
      setAdjusted({
        carriedFirst: span.firstIndex,
        carriedLast: span.lastIndex,
        fromLabel: span.label,
        start: span.firstIndex,
        end: span.lastIndex,
      });
      setMode('blocks');
    },
    setAdjusted,
    /** Why the paragraph choice cannot be shared (past the cap, or no lemma in it), or null. */
    paragraphRefusal,
    /** The pick the sheet previews in the current mode, or null when there is none to make. */
    pick: () => (mode === 'ayah' ? ayahPick() : mode === 'blocks' ? blocksPick() : null),
  };
}

export type AyahPick = ReturnType<typeof useAyahPick>;

/** "By chapter" / "By āyāt", with the reason when the book has no āyāt to go by. */
export function ModeSwitch({ pick, noAyat }: { pick: AyahPick; noAyat: string | null }) {
  const options: [Mode, string][] = [
    ['toc', 'By chapter'],
    ['ayah', 'By āyāt'],
  ];
  return (
    <div>
      <div role="group" aria-label="Choose the range" className="inline-flex overflow-hidden rounded-md border border-rule text-xs">
        {options.map(([id, label], index) => {
          // The paragraph mode is reached from a pick by āyāt and goes back to
          // it, so "By āyāt" stays pressed in it.
          const pressed = id === 'toc' ? pick.mode === 'toc' : pick.mode !== 'toc';
          return (
            <button
              key={id}
              type="button"
              aria-pressed={pressed}
              disabled={id === 'ayah' && noAyat !== null}
              onClick={() => pick.setMode(id)}
              className={`px-2.5 py-1 disabled:cursor-not-allowed disabled:opacity-40 ${index > 0 ? 'border-l border-rule' : ''} ${
                pressed ? 'bg-accent text-on-solid' : 'bg-surface text-muted hover:bg-parchment'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>
      {noAyat !== null && <p className="mt-1 text-[11px] text-muted">{noAyat}</p>}
    </div>
  );
}

const selectClass = 'w-full rounded-md border border-rule bg-surface px-2 py-1.5 text-sm';

/** The Starts and Ends lines: the pick's first and last words, to check on the tablet before sealing. */
export function Boundaries({ first, last }: { first: Block; last: Block }) {
  return (
    <div className="space-y-1 rounded-md border border-rule bg-parchment px-2.5 py-2 text-[11px]">
      <p data-share-starts={first.id}>
        <span className="text-muted">Starts </span>
        <span dir="rtl" lang="ar" className="arabic text-[13px]">
          «{firstWords(first.text)}»
        </span>
      </p>
      <p data-share-ends={last.id}>
        <span className="text-muted">Ends </span>
        <span dir="rtl" lang="ar" className="arabic text-[13px]">
          «{lastWords(last.text)}»
        </span>
      </p>
    </div>
  );
}

/** The unit kind, the unit, "Through", the cap, Starts/Ends and "Adjust by paragraph". */
export function AyahPicker({ pick, identity }: { pick: AyahPick; identity: IdentifiedBook }) {
  const { kind, offered, first, span } = pick;
  const name = KIND_NAMES[kind].toLowerCase();
  return (
    <>
      <div className="grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-2">
        <label htmlFor="share-unit-kind" className="font-medium">
          Unit
        </label>
        <select
          id="share-unit-kind"
          value={kind}
          onChange={(event) => pick.setKind(event.target.value as AyahUnitKind)}
          className={selectClass}
        >
          {(Object.keys(KIND_NAMES) as AyahUnitKind[]).map((id) => (
            <option key={id} value={id}>
              {KIND_NAMES[id]}
            </option>
          ))}
        </select>

        {offered.length > 0 && first !== null && (
          <>
            <label htmlFor="share-unit" className="font-medium">
              From
            </label>
            <select
              id="share-unit"
              dir="rtl"
              lang="ar"
              value={first}
              onChange={(event) => pick.choose(Number(event.target.value))}
              className={`arabic ${selectClass}`}
            >
              {offered.map((unit) => (
                <option key={unit.first} value={unit.first}>
                  {unit.label}
                </option>
              ))}
            </select>
          </>
        )}

        {pick.throughChoices.length > 0 && first !== null && (
          <>
            <label htmlFor="share-through" className="font-medium">
              Through
            </label>
            <select
              id="share-through"
              dir="rtl"
              lang="ar"
              value={pick.through ?? ''}
              onChange={(event) => pick.setThrough(event.target.value === '' ? null : Number(event.target.value))}
              className={`arabic ${selectClass}`}
            >
              <option value="">Just this {name}</option>
              {pick.throughChoices.map((unit) => (
                <option key={unit.first} value={unit.first}>
                  {unit.label}
                </option>
              ))}
            </select>
          </>
        )}
      </div>

      {offered.length === 0 && (
        <p className="text-muted">No {name} in this book fits in one link. Choose ḥizb or rubʿ.</p>
      )}
      {kind === 'surah' && pick.leftOut > 0 && (
        <p className="text-[11px] text-muted">
          {pick.leftOut === 1 ? 'One sūrah is' : `${pick.leftOut} sūrahs are`} longer than one ḥizb, so{' '}
          {pick.leftOut === 1 ? 'it is' : 'they are'} not listed: share {pick.leftOut === 1 ? 'it' : 'them'} by
          ḥizb or rubʿ.
        </p>
      )}

      {pick.pastCap && (
        <p role="alert" className="rounded-md border border-notice-edge bg-notice px-2.5 py-2 text-[11px] text-notice-ink">
          {PAST_THE_CAP}
        </p>
      )}

      {span && (
        <>
          {(span.startsAt || span.reaches) && (
            <p className="text-[11px] text-muted">
              The book has {span.first === span.last ? 'this' : 'these'} only in part:{' '}
              {span.startsAt ? `it begins at ${span.startsAt}` : ''}
              {span.startsAt && span.reaches ? ' and ' : ''}
              {span.reaches ? `it reaches ${span.reaches}` : ''}.
            </p>
          )}
          <Boundaries first={identity.blocks[span.firstIndex]} last={identity.blocks[span.lastIndex]} />
          <Button onClick={pick.adjust}>Adjust by paragraph</Button>
        </>
      )}
    </>
  );
}

/** "By paragraphs": Starts and Ends selects around the carried āyāt pick. */
export function ParagraphPicker({ pick, identity }: { pick: AyahPick; identity: IdentifiedBook }) {
  const { adjusted } = pick;
  if (!adjusted) return null;
  const { carriedFirst, carriedLast, start, end } = adjusted;
  const count = identity.blocks.length;
  const indices = (low: number, high: number) => Array.from({ length: high - low + 1 }, (_, i) => low + i);
  const startChoices = indices(Math.max(0, carriedFirst - ADJUST_WINDOW), Math.min(count - 1, carriedFirst + ADJUST_WINDOW));
  const endChoices = indices(Math.max(start, carriedLast - ADJUST_WINDOW), Math.min(count - 1, carriedLast + ADJUST_WINDOW));
  const option = (index: number) => (
    <option key={index} value={index}>
      {firstWords(identity.blocks[index].text)}
    </option>
  );
  return (
    <>
      <p className="text-[11px] text-muted">
        By paragraphs, from{' '}
        <span dir="rtl" lang="ar" className="arabic text-[13px] text-ink">
          {adjusted.fromLabel}
        </span>
        . The share keeps that name and exactly the paragraphs chosen here.
      </p>
      <div className="grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-2">
        <label htmlFor="share-starts" className="font-medium">
          Starts
        </label>
        <select
          id="share-starts"
          dir="rtl"
          lang="ar"
          value={start}
          onChange={(event) => {
            const next = Number(event.target.value);
            // Never an end before the start: the end moves up with it.
            pick.setAdjusted({ ...adjusted, start: next, end: Math.max(end, next) });
          }}
          className={`arabic ${selectClass}`}
        >
          {startChoices.map(option)}
        </select>
        <label htmlFor="share-ends" className="font-medium">
          Ends
        </label>
        <select
          id="share-ends"
          dir="rtl"
          lang="ar"
          value={end}
          onChange={(event) => pick.setAdjusted({ ...adjusted, end: Number(event.target.value) })}
          className={`arabic ${selectClass}`}
        >
          {endChoices.map(option)}
        </select>
      </div>
      {pick.paragraphRefusal && (
        <p role="alert" className="rounded-md border border-notice-edge bg-notice px-2.5 py-2 text-[11px] text-notice-ink">
          {pick.paragraphRefusal}
        </p>
      )}
      <Boundaries first={identity.blocks[start]} last={identity.blocks[end]} />
      <Button onClick={() => pick.setMode('ayah')}>Back to the āyāt</Button>
    </>
  );
}
