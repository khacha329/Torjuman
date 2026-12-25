import { memo, useMemo, useState } from 'react';
import type { Entity, EntityRange } from '../../types';
import { BidiText } from '../../components/BidiText';
import { IncompleteNotice, saysIncomplete } from './IncompleteNotice';
import { isModelWritten } from '../../translation/glossaryPass';
import { Spinner } from '../kit';
import { useApp } from '../../app/AppContext';
import { useSharedPair } from '../../app/sharedPair';
import { geminiModelName } from '../../translation/gemini';
import { ErrorPanel, ProviderBadge, SegmentView, useWholeHadithOpen } from './TranslationCardView';
import type { InlineQuick } from './useQuickTranslations';

// Reading mode's quick translation, under its paragraph (docs/plans/
// lecture-mode.md, Design 6).
//
// The card's own parts, not a second rendering of a translation: each segment
// through `SegmentView`, so a verse or a ḥadīth shows its verified English, or
// says it is unavailable, exactly as on a card, and the model's wording of
// scripture is marked the same way; a failure through `ErrorPanel`, which shows
// what came back, the reason, and Retry. What a card has and this does not:
// the Arabic of a prose segment again (it is the paragraph just above; a
// verse, a ḥadīth or a line of poetry keeps its words, so its verified English
// or "unavailable" is seen against them), the streaming reply, the Retranslate
// menu's choice of model, the glossary candidates and Copy — this is read during a lesson.
//
// Rendered inside the block's row, after the paragraph and outside it, so its
// text is never counted into a block offset; the virtualizer measures the row
// with it, which is why open paragraphs are kept in memory only (D4).
//
// Under it, "In this paragraph:" and a chip for each verse, ḥadīth and name
// marked in the paragraph (step P5, docs/plans/selection.md; the owner's Q8).
// In Reading mode a tap anywhere on a paragraph translates it, a tap on a
// marked word included, so their sheets open from here instead: the same
// EntitySheet or BiographySheet as a tap in Study, anchored to the chip.
// Shown whatever the translation's status, loading and failed included: the
// details of a verse do not wait on, or fail with, the model's English.

/**
 * The chip's accessible name: the kind of entity, as BlockText says it, then
 * the chip's own visible label, so the name contains what is shown (a
 * ḥadīth's too, where BlockText says its reference).
 */
function entityName(entity: Entity): string {
  const label = entity.label ?? entity.reference;
  return entity.type === 'quran'
    ? `Qurʾān ${label}`
    : entity.type === 'narrator'
      ? `Narrator ${label}`
      : entity.type === 'person'
        ? `Look up ${label}`
        : `Ḥadīth ${label}`;
}

/** The marked words' own look, so a chip reads as the words it stands for (index.css). */
const CHIP_CLASS: Record<Entity['type'], string> = {
  quran: 'entity-quran',
  hadith: 'entity-hadith',
  narrator: 'entity-narrator',
  person: 'entity-person',
};

export const QuickTranslationView = memo(function QuickTranslationView({
  quick,
  onRetry,
  entities,
  onOpenEntity,
}: {
  quick: InlineQuick;
  onRetry: (row: InlineQuick['row']) => void;
  /** The paragraph's marked verses, ḥadīth and names (BlockRow's `entities`). */
  entities: EntityRange[] | undefined;
  onOpenEntity: (entity: Entity, anchor: HTMLElement) => void;
}) {
  const { row, retrying, servedFromCard, vowelling, again } = quick;
  const asking = retrying || again?.status === 'loading';
  const incomplete = saysIncomplete(row);
  // Once, in one of two places: a quiet word at the end of the first line, or a
  // button in the notice that says words are missing. Not beside a failure's
  // Retry, which asks for the same thing. While the harakāt are being asked
  // for it waits: their answer is stored on this row.
  const retranslate = row.status === 'complete' && again?.status !== 'error' && (
    <button
      type="button"
      onClick={() => onRetry(row)}
      disabled={asking || vowelling?.kind === 'pending'}
      className={
        incomplete
          ? 'mt-1.5 block rounded-md border border-current/30 bg-surface/70 px-3 py-1.5 text-xs font-medium hover:bg-surface disabled:opacity-40'
          : '-my-1 ml-auto rounded px-2 py-1.5 text-muted hover:bg-rule disabled:opacity-40'
      }
    >
      {asking ? 'Retranslating…' : 'Retranslate'}
    </button>
  );
  // One chip per entity, in the order the paragraph has them. An entity has
  // one range per block (markableByBlock), so the map only keeps the ids,
  // which are the chips' keys, unique if that ever changes.
  const chips = useMemo(() => {
    const byId = new Map<string, Entity>();
    for (const range of [...(entities ?? [])].sort((a, b) => a.start - b.start)) {
      if (!byId.has(range.entity.id)) byId.set(range.entity.id, range.entity);
    }
    return [...byId.values()];
  }, [entities]);
  const { settings } = useApp();
  const shared = useSharedPair() !== null;
  const wholeOpen = useWholeHadithOpen();
  // A pick among a part's candidate ḥadīth is shown for the moment and stored
  // nowhere here: the card panel is where a pick is kept (FOUND_ISSUES 125).
  const [picks, setPicks] = useState<Record<number, number | undefined>>({});

  return (
    <div
      dir="ltr"
      data-quick-translation={row.startBlockId}
      className="ltr-isolate mt-1 mb-4 rounded-md border border-rule bg-surface/80 px-3 py-2 text-[15px] shadow-sm"
    >
      <div className="mb-1.5 flex flex-wrap items-center gap-2 text-[11px] text-muted">
        <span className="font-medium text-ink">{servedFromCard ? 'Your card' : 'Quick translation'}</span>
        <ProviderBadge card={row} />
        {!incomplete && retranslate}
      </div>

      {/* "Translating…" only, never the stream: it is the model's raw reply,
          its own wording of a verse or a ḥadīth included, and it would grow
          the measured row as it arrived (the step 5 review). */}
      {row.status === 'loading' && <Spinner label="Translating…" />}

      {/* Machine vowelling (translation/tashkil.ts), above the English: the
          paragraph again with the harakāt a model added, labelled as the
          model's, and shown only while it still checks against the
          paragraph's letters. Discarded, it says why and the paragraph above
          stays as printed. */}
      {vowelling?.kind === 'shown' && (
        <div data-machine-vowelling className="mb-2 rounded-md border border-dashed border-muted/60 px-2 py-1.5">
          <p className="mb-1 text-[11px] text-muted">
            Machine vowelling — harakāt added by Gemini {geminiModelName(vowelling.model)}, not the book’s
          </p>
          <p
            dir="rtl"
            lang="ar"
            className="arabic"
            style={{
              fontFamily: `'${settings.fontFamily}', 'Amiri', serif`,
              fontSize: Math.max(18, settings.fontSize - 4),
              ['--reader-line-height' as string]: String(settings.lineHeight),
            }}
          >
            {vowelling.text}
          </p>
        </div>
      )}
      {vowelling?.kind === 'pending' && <p className="mb-2 text-[11px] text-muted">Adding machine vowelling…</p>}
      {vowelling?.kind === 'discarded' && (
        <p className="mb-2 text-[11px] text-muted">Machine vowelling discarded: {vowelling.reason}.</p>
      )}

      {row.status === 'error' && <ErrorPanel card={row} onRetry={() => onRetry(row)} retrying={retrying} />}

      {again?.status === 'error' && (
        <div className="mb-2">
          <p className="mb-1 text-[11px] text-muted">Translating again failed. The translation you had is below.</p>
          <ErrorPanel card={again} onRetry={() => onRetry(again)} retrying={asking} />
        </div>
      )}
      {again?.status === 'complete' && (
        <p className="mb-2 text-[11px] text-muted">
          The new translation stopped part-way, so this one was kept.{!shared && ' The new one is in the Quick tab.'}
        </p>
      )}

      {row.status === 'complete' && row.partial && (
        <div className="mb-2 rounded-md border border-notice-edge bg-notice px-2 py-1.5 text-[11px] text-notice-ink">
          <strong>Only part of this paragraph was translated.</strong> {row.partial.message}
          {retranslate}
        </div>
      )}
      <IncompleteNotice card={row} unit="paragraph">
        {retranslate}
      </IncompleteNotice>

      {row.status === 'complete' && (
        <div className="space-y-2">
          {row.segments.map((segment, index) => (
            <SegmentView
              key={index}
              segment={segment}
              added={isModelWritten(segment) ? (row.glossesAdded ?? []).filter((gloss) => gloss.segment === index) : []}
              flags={isModelWritten(segment) ? (row.glossaryFlags ?? []).filter((flag) => flag.segment === index) : []}
              wholeOpen={wholeOpen.isOpen(index)}
              onToggleWhole={() => wholeOpen.toggle(index)}
              picked={index in picks ? picks[index] : segment.hadithPicked}
              pickedBy={() => 'reader'}
              onPick={(pick) => setPicks((was) => ({ ...was, [index]: pick }))}
              hideArabic={segment.type === 'prose'}
            />
          ))}
        </div>
      )}

      {chips.length > 0 && (
        <div data-quick-entities className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-rule pt-1.5 text-[11px] text-muted">
          <span>In this paragraph:</span>
          {chips.map((entity) => (
            <button
              key={entity.id}
              type="button"
              onClick={(event) => onOpenEntity(entity, event.currentTarget)}
              aria-label={entityName(entity)}
              title={entityName(entity)}
              className={`entity-tint ${CHIP_CLASS[entity.type]} px-1.5 py-0.5 text-[12px] text-ink`}
            >
              <BidiText>{entity.label ?? entity.reference}</BidiText>
            </button>
          ))}
        </div>
      )}
    </div>
  );
});
