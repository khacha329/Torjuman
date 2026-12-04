import { useId, useState, type ReactNode } from 'react';
import { BidiText } from '../../components/BidiText';
import type {
  GlossAdded,
  GlossaryFlag,
  HadithChoice,
  ModelWording,
  ProviderId,
  SegmentVowelling,
  TranslatedSegment,
  TranslationCard,
} from '../../types';
import { OFFLINE_MODELS } from '../../translation/offline/OfflineProvider';
import { allProviders, badgeFor, providerFor, findModelOption, modelLabel, providerIdForModel } from '../../translation/providers/registry';
import { Spinner } from '../kit';
import { isIncomplete } from '../../translation/coverage';
import { successorModel } from '../../translation/models';
import { useReadOnly } from '../../app/readOnly';
import { useApp } from '../../app/AppContext';
import { importedAttribution } from '../../retrieval/hadithJson';
import { WHOLE_HADITH_FOUND_IN, WHOLE_VERSE_PART_OF, wholeHadithLabel, wholeVerseLabel } from '../../retrieval/enrich';
import { isModelWritten } from '../../translation/glossaryPass';
import { copiedEnglish, modelWordingLabel } from '../../retrieval/modelWording';
import { HADITH_CHOICES_PROMPT, HADITH_PICKED_SENTENCE, hadithPickedLabel } from '../../retrieval/hadithChoices';
import { excerptText, hadithExcerptChosenBy, hadithExcerptLabel, shownExcerpt } from '../../retrieval/excerptUnits';
import { shownVowels, vowellingLabel } from '../../translation/cardVowelling';
import type { CardVowelsControl } from './useCardVowels';
import { useWholeHadithArabic } from './useWholeHadithArabic';

/** A card with no vowelled layer shown, and no reasons to give. */
const NO_VOWELS: ReadonlyMap<number, SegmentVowelling> = new Map();
const NO_VOWEL_NOTES: ReadonlyMap<number, string> = new Map();

const SEGMENT_STYLE: Record<TranslatedSegment['type'], { label: string; frame: string }> = {
  quran: { label: 'Qurʾān', frame: 'border-l-2 border-verse/50 bg-verse/5' },
  hadith: { label: 'Ḥadīth', frame: 'border-l-2 border-accent/50 bg-matn' },
  poetry: { label: 'Poetry', frame: 'border-l-2 border-muted/40 bg-rule/20' },
  prose: { label: '', frame: '' },
};

export function TranslationCardView({
  card,
  streamingText,
  isStale,
  isActive,
  citation,
  onFocus,
  onToggleCollapse,
  onRetranslate,
  retranslating = false,
  onTranslateRest,
  onDelete,
  onAddGlossaryTerm,
  wholeHadithOpen,
  onPickHadith,
  vowels,
}: {
  card: TranslationCard;
  streamingText?: string;
  isStale: boolean;
  isActive: boolean;
  /** ج/ص for the card's anchor, shown on the collapsed header row. */
  citation?: string;
  onFocus: () => void;
  onToggleCollapse: () => void;
  onRetranslate: (options?: { providerId?: ProviderId; model?: string }) => void;
  /**
   * A retranslation of this card is in flight: Retranslate and Retry are off
   * until it ends, one at a time (FOUND_ISSUES 57.3).
   */
  retranslating?: boolean;
  /** A partial card's "Translate the rest". */
  onTranslateRest?: () => void;
  onDelete: () => void;
  onAddGlossaryTerm: (term: string) => void;
  /**
   * Which segments have "Show the full ḥadīth" open, when the card's owner
   * keeps that (the card popover: see `useWholeHadithOpen` below). Left out,
   * the card keeps its own, closed to begin with.
   */
  wholeHadithOpen?: WholeHadithOpen;
  /**
   * Keep (or, with `undefined`, clear) the reader's pick among a segment's
   * candidate ḥadīth on this card (FOUND_ISSUES 125). Left out, and always in
   * a shared chapter, a pick is shown for the moment and stored nowhere.
   */
  onPickHadith?: (segment: number, pick: number | undefined) => void;
  /**
   * The card's Vowels control (useCardVowels, docs/plans/reading-vowels.md
   * D6). Left out — always in a shared chapter — the card shows its stored
   * vowelling, while Show vowelling is on, and offers no button.
   */
  vowels?: CardVowelsControl;
}) {
  const readOnly = useReadOnly();
  const { settings } = useApp();
  // The vowelled layer (D6, D8): the stored vowelling that still holds, while
  // Show vowelling is on and the card's control has it shown; why a segment
  // is plain, only while the layer is.
  const control = readOnly ? undefined : vowels;
  const layerOn = control?.shown ?? true;
  const layer = layerOn ? shownVowels(card, settings) : NO_VOWELS;
  const plainWhy = layerOn && settings.showVowelling && control ? control.notes : NO_VOWEL_NOTES;
  // Picks made where none is stored (read-only, or no handler): by segment.
  const [shownPicks, setShownPicks] = useState<Record<number, number | undefined>>({});
  const storesPicks = !readOnly && onPickHadith !== undefined;
  const [copied, setCopied] = useState(false);
  const [showRetranslateMenu, setShowRetranslateMenu] = useState(false);
  const ownWholeOpen = useWholeHadithOpen();
  const wholeOpen = wholeHadithOpen ?? ownWholeOpen;

  // "Copy English" copies the card's own English. The whole ḥadīth behind a
  // part's toggle is not this card's rendering of the passage and is left
  // out, open or closed (FOUND_ISSUES 128), as the panel's filter leaves it
  // out (`filterCards`). A part's verified excerpt, which the card shows
  // inline, is copied with its label, «Excerpt from …: …» (FOUND_ISSUES 138,
  // the owner's decision 4), and found by the filter likewise. The model's
  // wording of a verse or ḥadīth is copied with a mark in text, the same words
  // the card marks (`copiedEnglish`): it used to read on the clipboard as any
  // other English (FOUND_ISSUES 134).
  const englishText = card.segments
    .map((segment) => {
      if (!segment.english) return excerptText(segment);
      const wording = wordingOf(segment);
      return copiedEnglish(segment.english, wording.marks, wording.spans);
    })
    .filter(Boolean)
    .join('\n\n');

  const copyEnglish = async () => {
    try {
      await navigator.clipboard.writeText(englishText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  const uncertainTerms = [
    ...new Set(card.segments.flatMap((segment) => segment.uncertainTerms ?? [])),
  ];

  const frame = `ltr-isolate rounded-lg border bg-surface transition ${
    isActive ? 'border-accent shadow-md' : 'border-rule shadow-sm hover:border-accent/40'
  }`;

  // Collapsed cards stay visible as a compact row rather than disappearing.
  // The row carries enough to identify the card — the opening words of the
  // Arabic, its ج/ص, and which provider produced it — so the panel remains a
  // usable navigation surface without expanding anything.
  if (card.collapsed) {
    return (
      <article dir="ltr" className={`${frame} px-3 py-2`}>
        <div className="flex items-center gap-2">
          <button
            onClick={onToggleCollapse}
            className="shrink-0 rounded px-1 text-xs text-muted hover:bg-rule"
            aria-label="Expand card"
            title="Expand"
          >
            ▸
          </button>
          <button onClick={onFocus} className="flex min-w-0 flex-1 items-center gap-2">
            <span
              dir="rtl"
              lang="ar"
              className="arabic min-w-0 flex-1 truncate text-right text-[14px]"
            >
              {card.sourceText}
            </span>
          </button>
          {citation && (
            <span className="arabic shrink-0 text-[10px] text-muted" dir="rtl">
              {citation}
            </span>
          )}
          <CompactBadge card={card} />
        </div>
      </article>
    );
  }

  return (
    // The whole card is English UI. Direction is set explicitly here rather
    // than inherited — the reader pane around it is dir="rtl".
    <article dir="ltr" onClick={onFocus} className={`${frame} p-4`}>
      <div className="mb-1 flex items-start gap-2">
        <button
          onClick={(event) => {
            event.stopPropagation();
            onToggleCollapse();
          }}
          className="shrink-0 rounded px-1 text-xs text-muted hover:bg-rule"
          aria-label="Collapse card"
          title="Collapse"
        >
          ▾
        </button>
        <div className="min-w-0 flex-1">
          <ProviderBadge card={card} />
        </div>
      </div>

      {/* Arabic source: its own RTL island. */}
      <p
        dir="rtl"
        lang="ar"
        className="arabic mt-2 mb-3 max-h-28 overflow-hidden text-[15px] leading-loose text-muted"
        style={{ ['--reader-line-height' as string]: '1.9' }}
      >
        {card.sourceText}
      </p>

      {card.status === 'loading' && (
        <div className="rounded-md border border-rule bg-parchment p-3">
          <Spinner label="Translating…" />
          {streamingText && (
            <>
              {/* The reply as it arrives, before verses and ḥadīth are found
                  and verified: its English may hold the model's own wording
                  of scripture, which nothing marks yet, so the preview says
                  so (FOUND_ISSUES 134). */}
              <p className="mt-2 text-[10px] text-muted italic">
                The model's reply as it arrives, unchecked. Verses and ḥadīth are verified and marked when it is done.
              </p>
              <pre className="mt-1 max-h-40 overflow-auto text-[11px] leading-snug whitespace-pre-wrap text-muted">
                {streamingText.slice(-800)}
              </pre>
            </>
          )}
        </div>
      )}

      {card.status === 'error' && (
        <ErrorPanel card={card} onRetry={() => onRetranslate()} retrying={retranslating} />
      )}

      {/* An answer that stopped early is well-formed and looks finished. The
          only signal is the measurement, so it is stated plainly and above the
          text rather than as a footnote under it — the point is to be seen
          before the translation is trusted. Cards made before coverage was
          measured have no value here and say nothing. A partial card says
          it is incomplete in its own words, below, and is not told twice. */}
      {card.status === 'complete' && !card.partial && card.coverage !== undefined && isIncomplete({
        sourceWords: 0,
        translatedWords: 0,
        ratio: card.coverage,
        reachedEnd: card.reachedEnd ?? true,
      }) && (
        <p className="mb-2 rounded-md border border-notice-edge bg-notice px-2 py-1.5 text-[11px] text-notice-ink">
          <strong>This translation is incomplete.</strong>{' '}
          {card.reachedEnd === false
            ? 'It stops before the end of the passage.'
            : `About ${Math.round(card.coverage * 100)}% of the passage came back.`}{' '}
          Translate a shorter selection, or use <em>Translate all</em> on a ḥadīth,
          which goes block by block.
        </p>
      )}

      {/* The reply stopped part-way and its whole segments were kept. Said
          above them, like the coverage notice, with why and with the one
          action that finishes the job. */}
      {card.status === 'complete' && card.partial && (
        <div className="mb-2 rounded-md border border-notice-edge bg-notice px-2 py-1.5 text-[11px] text-notice-ink">
          <p>
            <strong>Only part of this passage was translated.</strong> {card.partial.message}{' '}
            The segments below are what came back whole.
          </p>
          <StopReasonLine stopReason={card.stopReason} />
          {!readOnly && onTranslateRest && card.partial.untranslatedFrom !== null && (
            <button
              onClick={(event) => {
                event.stopPropagation();
                onTranslateRest();
              }}
              className="mt-1.5 rounded-md border border-current/30 bg-surface/70 px-3 py-1 text-xs font-medium hover:bg-surface"
            >
              Translate the rest
            </button>
          )}
        </div>
      )}

      {card.status === 'complete' && (
        <div className="space-y-3">
          {card.segments.map((segment, index) => (
            <SegmentView
              key={index}
              segment={segment}
              // The pass records only segments the model wrote; asked again
              // here, so nothing a card row says can mark or flag a verse or
              // a ḥadīth.
              added={
                isModelWritten(segment)
                  ? (card.glossesAdded ?? []).filter((gloss) => gloss.segment === index)
                  : []
              }
              // Like the candidate terms below: what the glossary says is the
              // translator's business, and a visitor has no glossary to check
              // a rendering against. The added glosses are marked for everyone,
              // since they say whose words are on the card.
              flags={
                readOnly || !isModelWritten(segment)
                  ? []
                  : (card.glossaryFlags ?? []).filter((flag) => flag.segment === index)
              }
              wholeOpen={wholeOpen.isOpen(index)}
              onToggleWhole={() => wholeOpen.toggle(index)}
              picked={storesPicks ? segment.hadithPicked : index in shownPicks ? shownPicks[index] : segment.hadithPicked}
              pickedBy={(pick) => (!readOnly ? 'reader' : pick === segment.hadithPicked ? 'owner' : 'visitor')}
              onPick={(pick) =>
                storesPicks ? onPickHadith?.(index, pick) : setShownPicks((was) => ({ ...was, [index]: pick }))
              }
              vowelled={layer.get(index)}
              plainWhy={plainWhy.get(index)}
            />
          ))}
        </div>
      )}

      {/* The glossary steers future translations, so it belongs to whoever is
          doing the translating. A visitor has none to steer. */}
      {!readOnly && uncertainTerms.length > 0 && (
        <div className="mt-3 border-t border-rule pt-3">
          <p className="mb-1.5 text-[11px] text-muted">
            Terms the model flagged as candidates for the glossary:
          </p>
          <div className="flex flex-wrap gap-1.5">
            {uncertainTerms.map((term) => (
              <button
                key={term}
                onClick={() => onAddGlossaryTerm(term)}
                className="rounded-full border border-accent/40 bg-accent/5 px-2.5 py-1 text-sm hover:bg-accent/15"
                title="Add to glossary"
              >
                <BidiText>{term}</BidiText>
                <span className="ml-1 text-muted">+</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {isStale && card.status === 'complete' && (
        <p className="mt-3 rounded-md border border-notice-edge bg-notice px-2.5 py-2 text-[11px] text-notice-ink">
          The profile or glossary has changed since this was translated. It is left as it
          is — retranslate when you want it refreshed.
        </p>
      )}

      <footer className="mt-3 flex flex-wrap items-center gap-2 border-t border-rule pt-3 text-[11px]">
        {!readOnly && (
          <div className="relative">
            <button
              onClick={() => setShowRetranslateMenu((open) => !open)}
              disabled={retranslating}
              // The dimming class only while disabled, so the button's markup
              // is unchanged otherwise (check U).
              className={`rounded px-2 py-1 text-muted hover:bg-rule${retranslating ? ' opacity-40' : ''}`}
            >
              {retranslating ? 'Retranslating…' : 'Retranslate ▾'}
            </button>
            {showRetranslateMenu && (
              <RetranslateMenu
                card={card}
                onPick={(options) => {
                  setShowRetranslateMenu(false);
                  onRetranslate(options);
                }}
                onClose={() => setShowRetranslateMenu(false)}
              />
            )}
          </div>
        )}
        {/* "Dig deeper" used to live here and re-translated the passage over
            the top of work the user already had. It is now Sources (and its
            Explain), on a text selection, because the question is about a specific phrase and the
            answer belongs in its own card. */}
        <button
          onClick={() => void copyEnglish()}
          disabled={!englishText}
          className="rounded px-2 py-1 text-muted hover:bg-rule disabled:opacity-40"
        >
          {copied ? 'Copied' : 'Copy English'}
        </button>
        {/* The card's Arabic with harakāt (docs/plans/reading-vowels.md D6):
            never in a shared view, where the stored vowelling is simply shown. */}
        {control?.offered && (
          <button
            onClick={control.toggle}
            disabled={control.pending}
            aria-pressed={control.shown}
            title="Show the Arabic with harakāt: verses from the muṣḥaf, ḥadīth from their source, prose by machine"
            className={`rounded px-2 py-1 hover:bg-rule ${control.shown ? 'text-accent' : 'text-muted'}${control.pending ? ' opacity-40' : ''}`}
          >
            {control.pending ? 'Vowelling…' : 'Vowels'}
          </button>
        )}
        {/* Copy English stays in a shared view — taking a translation away to
            read from is the whole point of being sent one. Delete does not. */}
        {!readOnly && (
          <button
            onClick={onDelete}
            className="ml-auto rounded px-2 py-1 text-danger-text hover:bg-danger"
          >
            Delete
          </button>
        )}
      </footer>
    </article>
  );
}

/**
 * Which service and model produced this card.
 *
 * Not decoration: the user teaches from these, and needs to know at a glance
 * whether a passage was checked quickly on the free tier or translated on
 * Sonnet before he relies on it.
 */
/** Provider identity at collapsed-row scale. */
function CompactBadge({ card }: { card: TranslationCard }) {
  const badge = badgeFor(card.providerId);
  const tone =
    card.providerId === 'offline'
      ? 'border-neutral-edge-strong bg-neutral-mid text-neutral-ink-strong'
      : badge.isFree
        ? 'border-ok-edge-strong bg-ok text-ok-ink'
        : 'border-accent/40 bg-accent/10 text-accent';

  return (
    <span
      className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] font-medium ${tone}`}
      title={`${badge.displayName} · ${card.model}`}
    >
      {badge.displayName}
    </span>
  );
}

export function ProviderBadge({ card }: { card: TranslationCard }) {
  const offline = card.providerId === 'offline';
  const badge = badgeFor(card.providerId);
  const option = offline
    ? OFFLINE_MODELS.find((entry) => entry.id === card.model)
    : findModelOption(card.providerId, card.model);
  const modelName = option ? option.label.split(' — ')[0] : card.model;

  // An offline card must never be mistaken for a Sonnet card when preparing a
  // lesson from it, so it gets its own colour rather than sharing the free tier's.
  const tone = offline
    ? 'border-neutral-edge-strong bg-neutral-mid text-neutral-ink-strong'
    : badge.isFree
      ? 'border-ok-edge-strong bg-ok text-ok-ink'
      : 'border-accent/40 bg-accent/10 text-accent';

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${tone}`}>
        {badge.displayName} · {modelName}
      </span>
      {offline && (
        <span
          className="text-[10px] text-neutral-ink"
          title="Translated on this device by a machine-translation model. Good for the gist; not for a passage you will teach from."
        >
          on-device — for the gist
        </span>
      )}
      {!offline && badge.isFree && <span className="text-[10px] text-muted">free tier</span>}
      <CostLabel card={card} />
      {/* Only a provider that can search may say so. Cards made before
          FOUND_ISSUES 43 carry the profile's setting instead of what ran, so
          a stored Gemini card can still say true; its provider's canSearch
          keeps it from claiming a search, without the card naming a provider
          (FOUND_ISSUES 66). */}
      {card.usedExternalLookup && badge.canSearch && (
        <span className="text-[10px] text-muted">· web search</span>
      )}
      {/* The badge above names the model that answered; when that is not
          the profile's, this says which was asked and why it did not
          answer (lane B2, providers/fallback.ts). */}
      {card.fallback && (
        <span className="w-full text-[10px] text-notice-ink-mid">{card.fallback.note}</span>
      )}
    </div>
  );
}

function formatUsd(value: number): string {
  if (value === 0) return '$0';
  if (value < 0.01) return `$${value.toFixed(4)}`;
  return `$${value.toFixed(3)}`;
}

function CostLabel({ card }: { card: TranslationCard }) {
  const readOnly = useReadOnly();

  // What a translation cost is the author's business, not the reader's. In his
  // own library it is the point — he is deciding whether a passage is worth
  // Sonnet — but on a chapter handed to a study circle it is a price tag on
  // somebody's lesson preparation, and it tells the person reading it nothing
  // they can act on. The provider badge stays: whether a rendering came from a
  // model at all is something a reader genuinely needs to know.
  if (readOnly) return null;
  // A failed card shows what was billed before it failed, a Claude research
  // pass say (FOUND_ISSUES 64); a failure that billed nothing has no usage.
  if (card.status === 'loading' || !card.usage) return null;

  const cached = card.usage.cacheReadTokens > 0;

  return (
    <span className="ml-auto flex items-center gap-1.5 text-[10px] text-muted">
      {card.costUsd !== null && card.costUsd !== undefined && (
        <span title="Estimated from the token counts the API reported">
          {formatUsd(card.costUsd)}
        </span>
      )}
      {cached && (
        <span
          className="rounded bg-ok px-1 text-ok-ink-mid"
          title={`${card.usage.cacheReadTokens.toLocaleString()} tokens served from the prompt cache instead of being re-billed as fresh input`}
        >
          cached ×{card.usage.cacheReadTokens.toLocaleString()}
        </span>
      )}
    </span>
  );
}

/**
 * Errors are separated by kind. "Your key is wrong" and "wait a minute" send the
 * user to entirely different places, and a generic message sends him to the
 * wrong one.
 */
/**
 * A failed translation.
 *
 * The user has already been billed for this response, so it is never thrown
 * away: whatever came back is shown in a readable form, the reason is stated
 * specifically rather than as a generic failure, and the raw text is persisted
 * so it survives navigating away.
 */
export function ErrorPanel({
  card,
  onRetry,
  retrying,
}: {
  card: TranslationCard;
  onRetry: () => void;
  /** Its Retry is a retranslation already in flight (FOUND_ISSUES 57.3). */
  retrying: boolean;
}) {
  const kind = card.errorKind;
  const soft =
    kind === 'rate-limit' ||
    kind === 'truncated' ||
    kind === 'parse' ||
    kind === 'stopped' ||
    kind === 'interrupted';

  const tone = soft
    ? 'border-notice-edge bg-notice text-notice-ink'
    : 'border-danger-edge bg-danger text-danger-ink';

  const heading =
    kind === 'rate-limit'
      ? 'Rate limited — not a key problem'
      : kind === 'auth'
        ? 'API key rejected'
        : kind === 'network'
          ? 'Network problem'
          : kind === 'interrupted'
            ? 'Connection interrupted'
            : kind === 'stopped'
              ? 'The model stopped early'
              : kind === 'truncated'
                ? 'The answer was cut off'
                : kind === 'parse'
                  ? 'No structured output returned'
                  : kind === 'refusal'
                    ? 'The model declined'
                    : 'Translation failed';

  return (
    <div className={`rounded-md border p-3 text-sm ${tone}`}>
      <p className="mb-1 font-medium">{heading}</p>
      <p className="mb-2">{card.error}</p>
      <StopReasonLine stopReason={card.stopReason} />

      {kind === 'auth' && (
        <p className="text-xs opacity-80">
          Open Settings and check the key for {providerFor(card.providerId).displayName}.
        </p>
      )}
      {kind === 'rate-limit' && (
        <p className="text-xs opacity-80">Your key is valid. Wait a moment, then retry.</p>
      )}
      {kind === 'interrupted' && (
        <p className="text-xs opacity-80">Nothing is wrong with the passage or the key. Retry.</p>
      )}

      <button
        onClick={(event) => {
          event.stopPropagation();
          onRetry();
        }}
        disabled={retrying}
        className={`mt-1 rounded-md border border-current/30 bg-surface/70 px-3 py-1 text-xs font-medium hover:bg-surface${retrying ? ' opacity-40' : ''}`}
      >
        {retrying ? 'Retrying…' : 'Retry'}
      </button>

      {card.rawResponse && card.rawResponse.trim() !== '' && (
        <details className="mt-3" open>
          <summary className="cursor-pointer text-xs opacity-80">
            What the model did return — kept so this response is not wasted
          </summary>
          <div
            dir="ltr"
            className="ltr-isolate mt-2 max-h-56 overflow-auto rounded bg-surface/70 p-2 text-[12px] leading-relaxed whitespace-pre-wrap"
          >
            <BidiText>{card.rawResponse}</BidiText>
          </div>
        </details>
      )}
    </div>
  );
}

/**
 * The card's diagnostics: how the model's reply ended, as the provider
 * reported it. Shown wherever a card failed or came back partial because of
 * that ending, so "the connection was cut" and "Gemini stopped on its own"
 * can be told apart without the raw text.
 */
function StopReasonLine({ stopReason }: { stopReason?: string }) {
  if (stopReason === undefined) return null;
  return (
    <p className="mb-1 font-mono text-[10px] opacity-75">
      Finish reason:{' '}
      {stopReason === 'none' ? 'none — the stream ended without one' : stopReason}
    </p>
  );
}

/** "Retranslate with…" — upgrade a quick free-tier check to Sonnet. */
function RetranslateMenu({
  card,
  onPick,
  onClose,
}: {
  card: TranslationCard;
  onPick: (options?: { providerId?: ProviderId; model?: string }) => void;
  onClose: () => void;
}) {
  // The on-device models are offered only with Experimental features on: the
  // translator is parked behind that switch (AppSettings.experimentalFeatures).
  const { settings } = useApp();
  return (
    <>
      <button className="fixed inset-0 z-10 cursor-default" onClick={onClose} aria-hidden />
      <div className="absolute bottom-full left-0 z-20 mb-1 w-64 rounded-lg border border-rule bg-surface p-1 shadow-lg">
        {/* The card's own provider and model, not the profile's: with no
            options `translate` takes the active profile's, so a card made on
            another model or profile was retranslated on that one
            (FOUND_ISSUES 99). A card a fallback model answered asks the model
            it asked for, through the same chain, as Translate the rest does
            (DECISIONS, lane B2): a Gemini card Haiku answered goes back to
            Gemini, not to a paid Haiku request. A retired model goes to its
            successor, as a saved profile does; an on-device card is parked
            like any other on-device run while Experimental features is off. */}
        <button
          onClick={() =>
            onPick({
              providerId: card.fallback?.fromProviderId ?? card.providerId,
              model: successorModel(card.fallback?.fromModel ?? card.model),
            })
          }
          className="block w-full rounded px-2 py-1.5 text-left text-[12px] hover:bg-parchment"
        >
          Same provider and model
        </button>
        {/* Upgrading a rough on-device rendering once connectivity returns is
            the main reason this menu exists. */}
        {allProviders().map((provider) => (
          <div key={provider.id} className="mt-1 border-t border-rule/60 pt-1">
            <p className="px-2 py-0.5 text-[10px] text-muted">
              {provider.displayName}
              {provider.isFree ? ' · free' : ' · paid'}
            </p>
            {provider.availableModels.map((model) => (
              <button
                key={model.id}
                onClick={() => onPick({ providerId: provider.id, model: model.id })}
                className="block w-full rounded px-2 py-1.5 text-left text-[12px] hover:bg-parchment"
              >
                {model.label}
              </button>
            ))}
          </div>
        ))}
        {settings.experimentalFeatures && (
          <div className="mt-1 border-t border-rule/60 pt-1">
            <p className="px-2 py-0.5 text-[10px] text-muted">On device · no key</p>
            {OFFLINE_MODELS.map((model) => (
              <button
                key={model.id}
                onClick={() => onPick({ providerId: 'offline', model: model.id })}
                className="block w-full rounded px-2 py-1.5 text-left text-[12px] hover:bg-parchment"
              >
                {model.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

/**
 * A segment's English with the glosses the app added marked
 * (translation/glossaryPass.ts): each is drawn in the muted colour with a
 * dotted underline, and the line under the segment says what the mark means.
 * The model's words stay in the ordinary colour, so the two are told apart at
 * a glance. A record that no longer matches the text at its offset is not
 * drawn, so the English is never cut in the wrong place.
 *
 * With nothing to mark this is the one <BidiText> it always was.
 */
function SegmentEnglish({
  english,
  added,
  wording = [],
  describedBy,
}: {
  english: string;
  added: GlossAdded[];
  /**
   * The model's wording of scripture to mark (FOUND_ISSUES 133), in order and
   * apart: italic with a dashed underline, so it is told by its shape and not
   * by colour alone, and described by the label under the segment.
   */
  wording?: { start: number; end: number }[];
  describedBy?: string;
}) {
  const marks = [...added]
    .sort((a, b) => a.at - b.at)
    .filter((gloss) => english.startsWith(gloss.text, gloss.at));
  if (wording.length > 0) return <MarkedEnglish english={english} glosses={marks} wording={wording} describedBy={describedBy} />;
  if (marks.length === 0) return <BidiText>{english}</BidiText>;

  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const gloss of marks) {
    // The space before the parenthesis stays with the model's text.
    const lead = gloss.text.length - gloss.text.trimStart().length;
    if (gloss.at + lead < cursor) continue;
    parts.push(<BidiText key={`t${cursor}`}>{english.slice(cursor, gloss.at + lead)}</BidiText>);
    parts.push(
      <span
        key={`g${gloss.at}`}
        data-gloss-added=""
        className="text-muted underline decoration-dotted underline-offset-2"
      >
        <BidiText>{gloss.text.slice(lead)}</BidiText>
      </span>,
    );
    cursor = gloss.at + gloss.text.length;
  }
  parts.push(<BidiText key={`t${cursor}`}>{english.slice(cursor)}</BidiText>);
  return <>{parts}</>;
}

/**
 * The English cut into the model's own text, its wording of scripture
 * (marked) and the glosses the app added (marked as above, inside a marked
 * span too). Pieces are cut at every gloss and every span edge.
 */
function MarkedEnglish({
  english,
  glosses,
  wording,
  describedBy,
}: {
  english: string;
  glosses: GlossAdded[];
  wording: { start: number; end: number }[];
  describedBy?: string;
}) {
  const cuts = new Set<number>([0, english.length]);
  const glossAt = new Map<number, number>();
  for (const gloss of glosses) {
    const lead = gloss.text.length - gloss.text.trimStart().length;
    glossAt.set(gloss.at + lead, gloss.at + gloss.text.length);
    cuts.add(gloss.at + lead);
    cuts.add(gloss.at + gloss.text.length);
  }
  for (const span of wording) {
    cuts.add(Math.max(0, Math.min(span.start, english.length)));
    cuts.add(Math.max(0, Math.min(span.end, english.length)));
  }
  const points = [...cuts].sort((a, b) => a - b);
  const inWording = (at: number) => wording.findIndex((span) => span.start <= at && at < span.end);
  const out: ReactNode[] = [];
  let group: ReactNode[] = [];
  let groupOf = -1;
  const flush = () => {
    if (group.length === 0) return;
    if (groupOf >= 0) {
      out.push(
        <span
          key={`w${groupOf}`}
          data-model-wording=""
          aria-describedby={describedBy}
          className="italic underline decoration-dashed decoration-1 underline-offset-4"
        >
          {group}
        </span>,
      );
    } else out.push(...group);
    group = [];
  };
  for (let i = 0; i + 1 < points.length; i++) {
    const [from, to] = [points[i], points[i + 1]];
    if (from === to) continue;
    const owner = inWording(from);
    if (owner !== groupOf) {
      flush();
      groupOf = owner;
    }
    const text = english.slice(from, to);
    group.push(
      glossAt.get(from) === to ? (
        <span key={`g${from}`} data-gloss-added="" className="text-muted underline decoration-dotted underline-offset-2">
          <BidiText>{text}</BidiText>
        </span>
      ) : (
        <BidiText key={`t${from}`}>{text}</BidiText>
      ),
    );
  }
  flush();
  return <>{out}</>;
}

/**
 * "Show the full ḥadīth" under part of a ḥadīth (FOUND_ISSUES 128, the
 * owner's request of 2026-11-28): the part shows the book's words and a note
 * and no English (115), and this puts the whole ḥadīth's verified English one
 * tap away without putting it under the few quoted words.
 *
 * Closed by default; nothing is stored, so a card drawn afresh is closed
 * again. Whether it is open is held by the card (`useWholeHadithOpen`), not
 * here. A real button the height of the selection rail's (44 px), since the
 * card's footer buttons are too small to be the one way to the English on a
 * tablet, and nothing here depends on hover. A tap on it is not a tap on the
 * card (`stopPropagation`), as with "Translate the rest".
 *
 * Open, the heading names the ḥadīth as the part note does (`partOf`; never
 * a dataset's own position as a number) and the sentence under it says it is
 * the ḥadīth the quoted words were found in, not a translation of them: the
 * text search sometimes names a different ḥadīth (FOUND_ISSUES 125), and
 * this is then that ḥadīth's English. Since 125's fix this toggle is drawn
 * only for a confident choice; otherwise the part offers the candidates
 * (`HadithChoices`, below). The English is the imported
 * collection's (or, from an on-device card, a cached sunnah.com record's)
 * and is attributed as a whole ḥadīth's is in the segment's heading. The
 * Arabic above it stays the book's own words. Since the owner's answer 1c of
 * 2026-12-03 (DECISIONS, "Fix batch 3", 128) the whole ḥadīth's Arabic stands
 * under the sentence, above its English, read from the imported collection
 * when the toggle opens and never stored (`useWholeHadithArabic`); where the
 * collection is not imported, or no entry of it has exactly this English, it
 * is left out and the toggle reads as it did.
 */
function WholeHadith({
  hadith,
  whole,
  part,
  open,
  onToggle,
}: {
  /** The ḥadīth's name, as the part note has it (`TranslatedSegment.partOf`). */
  hadith: string;
  whole: NonNullable<TranslatedSegment['wholeHadith']>;
  /** The part itself, which the whole ḥadīth is found again from. */
  part: Pick<TranslatedSegment, 'arabic' | 'reference'>;
  open: boolean;
  onToggle: () => void;
}) {
  const arabic = useWholeHadithArabic(
    open ? { arabic: part.arabic, reference: part.reference, partOf: hadith, wholeHadith: whole } : null,
  );
  return (
    <WholeBehindToggle
      marker={{ 'data-whole-hadith': open ? 'open' : 'closed' }}
      showLabel="Show the full ḥadīth"
      hideLabel="Hide the full ḥadīth"
      heading={wholeHadithLabel(hadith)}
      attribution={whole.source === 'hadith-json' ? importedAttribution(whole.fromDump) : whole.source}
      sentence={WHOLE_HADITH_FOUND_IN}
      arabic={arabic ?? undefined}
      english={whole.english}
      open={open}
      onToggle={onToggle}
    />
  );
}

/**
 * "Show the full verse" under part of a verse (FOUND_ISSUES 132, the owner's
 * order of 2026-11-29): 128's toggle, the same button, state and place. Open,
 * it shows the verse's muṣḥaf text above its English, so the English reads
 * as the translation of the whole verse it is and not of the few words
 * above, with whose English it is («English: …», as a whole verse's note
 * says it).
 */
function WholeVerse({
  reference,
  whole,
  open,
  onToggle,
}: {
  /** The verse's reference, as the part note has it (`TranslatedSegment.partOf`). */
  reference: string;
  whole: NonNullable<TranslatedSegment['wholeVerse']>;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <WholeBehindToggle
      marker={{ 'data-whole-verse': open ? 'open' : 'closed' }}
      showLabel="Show the full verse"
      hideLabel="Hide the full verse"
      heading={wholeVerseLabel(reference)}
      attribution="quran.com"
      sentence={`${WHOLE_VERSE_PART_OF} English: ${whole.translationName}.`}
      arabic={whole.arabic}
      english={whole.english}
      open={open}
      onToggle={onToggle}
    />
  );
}

/**
 * The button and what it opens, for a whole ḥadīth (128) or a whole verse
 * (132). With no `arabic` the markup is 128's as it was (a whole ḥadīth whose
 * Arabic is not on this device, or not yet read).
 */
function WholeBehindToggle({
  marker,
  showLabel,
  hideLabel,
  heading,
  attribution,
  sentence,
  arabic,
  english,
  open,
  onToggle,
}: {
  /** The data attribute the checks find the toggle by, and its state. */
  marker: Record<string, string>;
  showLabel: string;
  hideLabel: string;
  heading: string;
  attribution: string;
  sentence: string;
  arabic?: string;
  english: string;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="mt-2" {...marker}>
      <button
        type="button"
        aria-expanded={open}
        onClick={(event) => {
          event.stopPropagation();
          onToggle();
        }}
        className="flex min-h-11 w-full items-center justify-between gap-2 rounded-md border border-accent/40 bg-surface px-3 text-left text-[13px] font-medium text-accent active:bg-accent/10"
      >
        <span>{open ? hideLabel : showLabel}</span>
        <span aria-hidden>{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="mt-2 rounded-md border border-rule bg-surface px-3 py-2.5">
          <div className="mb-1 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[11px] text-muted">
            <span className="font-medium">
              <BidiText>{heading}</BidiText>
            </span>
            <span className="ml-auto rounded-full bg-parchment px-1.5 py-0.5 text-[10px] text-verse">
              {attribution}
            </span>
          </div>
          <p dir="ltr" className="ltr-isolate mb-2 text-[11px] text-muted italic">
            {sentence}
          </p>
          {arabic && (
            <p
              dir="rtl"
              lang="ar"
              className="arabic mb-2 text-[17px] leading-loose"
              style={{ ['--reader-line-height' as string]: '2.0' }}
            >
              {arabic}
            </p>
          )}
          <p dir="ltr" className="ltr-isolate text-[14px] leading-relaxed">
            <BidiText>{english}</BidiText>
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * The candidates under a part whose ḥadīth the search could not identify with
 * confidence (FOUND_ISSUES 125, the owner's order of 2026-11-29: "otherwise
 * show the candidates' numbers and let me pick, rather than opening one that
 * may be wrong"). In place of "Show the full ḥadīth", never beside it.
 *
 * One button per candidate, as tall as that toggle (44 px) and the width of
 * the segment: the ḥadīth's name as the part note gives it (with its number
 * where the collection's numbers are citable), for any other collection its
 * position in the imported file in muted text, never as a citation, and six
 * of its own Arabic words from the dataset, which is what tells two reports
 * with one opening apart. Nothing depends on hover. A tap opens that ḥadīth's
 * published English under a heading saying whose choice it is; a tap on the
 * picked one closes it. A tap here is not a tap on the card
 * (`stopPropagation`), as with the toggle.
 *
 * On the reader's own card the pick is kept on the card (`hadithPicked`), so
 * it is there after a reload and when a popover becomes the bottom sheet; in
 * a shared chapter the owner's pick is shown as his, and what a visitor opens
 * is said to be neither.
 */
function HadithChoices({
  choices,
  picked,
  pickedBy,
  onPick,
}: {
  choices: HadithChoice[];
  picked: number | undefined;
  pickedBy: (pick: number) => 'reader' | 'owner' | 'visitor';
  onPick: (pick: number | undefined) => void;
}) {
  const shown = picked === undefined ? undefined : choices[picked];
  return (
    <div className="mt-2" data-hadith-choices={picked === undefined ? 'none' : String(picked)}>
      <p dir="ltr" className="ltr-isolate text-[11px] text-muted italic">
        {HADITH_CHOICES_PROMPT}
      </p>
      <div role="group" aria-label="Candidate ḥadīth" className="mt-1.5 space-y-1.5">
        {choices.map((choice, index) => (
          <button
            key={index}
            type="button"
            aria-pressed={index === picked}
            data-hadith-choice={index}
            onClick={(event) => {
              event.stopPropagation();
              onPick(index === picked ? undefined : index);
            }}
            className={`flex min-h-11 w-full flex-col items-stretch justify-center gap-0.5 rounded-md border px-3 py-1.5 text-left active:bg-accent/10 ${
              index === picked ? 'border-accent bg-accent/10' : 'border-accent/40 bg-surface'
            }`}
          >
            <span className="flex flex-wrap items-baseline gap-x-2 text-[13px] font-medium text-accent">
              <BidiText>{choice.name}</BidiText>
              {choice.position !== undefined && (
                <span className="text-[11px] font-normal text-muted">position {choice.position} in the file</span>
              )}
            </span>
            <span dir="rtl" lang="ar" className="arabic text-[15px] leading-relaxed">
              {choice.words}
            </span>
          </button>
        ))}
      </div>
      {shown && picked !== undefined && (
        <div className="mt-2 rounded-md border border-rule bg-surface px-3 py-2.5" data-hadith-picked="">
          <div className="mb-1 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[11px] text-muted">
            <span className="font-medium">
              <BidiText>{`${wholeHadithLabel(shown.name)}: ${hadithPickedLabel(pickedBy(picked))}`}</BidiText>
            </span>
            <span className="ml-auto rounded-full bg-parchment px-1.5 py-0.5 text-[10px] text-verse">
              {shown.source === 'hadith-json' ? importedAttribution(shown.fromDump) : shown.source}
            </span>
          </div>
          <p dir="ltr" className="ltr-isolate mb-2 text-[11px] text-muted italic">
            {HADITH_PICKED_SENTENCE}
          </p>
          <p dir="ltr" className="ltr-isolate text-[14px] leading-relaxed">
            <BidiText>{shown.english}</BidiText>
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * A part's verified excerpt (FOUND_ISSUES 138, the owner's order of
 * 2026-11-30: "show it inline labelled "excerpt from <collection> <number>";
 * the full ḥadīth stays behind the toggle"). Directly under the book's
 * Arabic, where a whole ḥadīth's English stands, and in the same style: it is
 * the published translation's own words, not the model's, so none of the
 * italics and dashed lines that mark a model's wording of scripture (133).
 * The label names the ḥadīth as the part note does (its number only where
 * citable), the chip says whose English it is, and a quiet line says a model
 * chose the sentences and wrote none of them. Nothing here is a control: the
 * toggle under the note is unchanged.
 */
function HadithExcerptView({ label, english, model, fromDump }: { label: string; english: string; model: string; fromDump?: true }) {
  return (
    <div className="mb-2" data-hadith-excerpt="">
      <div className="mb-1 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[11px] text-muted">
        <span className="font-medium">
          <BidiText>{label}</BidiText>
        </span>
        <span className="ml-auto rounded-full bg-surface px-1.5 py-0.5 text-[10px] text-verse">{importedAttribution(fromDump)}</span>
      </div>
      <p dir="ltr" className="ltr-isolate text-[14px] leading-relaxed">
        <BidiText>{english}</BidiText>
      </p>
      <p dir="ltr" className="ltr-isolate mt-1 text-[11px] text-muted italic">
        {hadithExcerptChosenBy(modelLabel(providerIdForModel(model), model))}
      </p>
    </div>
  );
}

/**
 * Which of a card's segments have their whole ḥadīth open ("Show the full
 * ḥadīth"), by segment index, and the tap that opens or closes one.
 */
export interface WholeHadithOpen {
  isOpen: (segment: number) => boolean;
  toggle: (segment: number) => void;
}

/**
 * That state, for whoever must keep it. A card in the panel keeps its own
 * (`TranslationCardView` calls this when it is given none). The card popover
 * keeps it above its `AnchoredPanel` instead (CardPopover.tsx): opening the
 * whole ḥadīth makes the card longer, a popover that can no longer show half
 * of its content becomes the bottom sheet, and until fix batch 4 that change
 * remounted the card (FOUND_ISSUES 84), so state kept inside the card was
 * lost at the very tap that set it, and the sheet came up with the ḥadīth
 * closed again. The change keeps the card mounted now; the state stays above
 * the panel all the same, so the toggle does not depend on it.
 */
export function useWholeHadithOpen(): WholeHadithOpen {
  const [open, setOpen] = useState<ReadonlySet<number>>(() => new Set());
  return {
    isOpen: (segment) => open.has(segment),
    toggle: (segment) =>
      setOpen((was) => {
        const next = new Set(was);
        if (!next.delete(segment)) next.add(segment);
        return next;
      }),
  };
}

/**
 * What of a segment's English to mark as the model's wording of scripture.
 * A span out of order, overlapping another or past the English (a card
 * edited by an older build, say) is not trusted: the whole English is marked
 * then, never nothing.
 */
function wordingOf(segment: TranslatedSegment): { marks: ModelWording[]; spans: { start: number; end: number }[]; whole: boolean } {
  const marks = isModelWritten(segment) && segment.english.trim() !== '' ? (segment.modelWording ?? []) : [];
  if (marks.length === 0) return { marks, spans: [], whole: false };
  const spans = marks.map((mark) => mark.span);
  const sound = spans.every(
    (span, index) =>
      span !== undefined &&
      span.start < span.end &&
      span.end <= segment.english.length &&
      (index === 0 || (spans[index - 1]?.end ?? Infinity) <= span.start),
  );
  return sound ? { marks, spans: spans as { start: number; end: number }[], whole: false } : { marks: marks.map(({ span: _span, ...mark }) => mark), spans: [], whole: true };
}

export function SegmentView({
  segment,
  added,
  flags,
  wholeOpen,
  onToggleWhole,
  picked,
  pickedBy,
  onPick,
  hideArabic = false,
  vowelled,
  plainWhy,
}: {
  segment: TranslatedSegment;
  /** The glosses the app added to this segment's English. */
  added: GlossAdded[];
  /** The glossary terms this segment's English renders otherwise. */
  flags: GlossaryFlag[];
  /** Whether this segment's whole ḥadīth is open, and the tap that changes it. */
  wholeOpen: boolean;
  onToggleWhole: () => void;
  /** The candidate ḥadīth picked on this segment, if any (FOUND_ISSUES 125). */
  picked: number | undefined;
  /** Whose pick a candidate is, for its heading. */
  pickedBy: (pick: number) => 'reader' | 'owner' | 'visitor';
  onPick: (pick: number | undefined) => void;
  /**
   * Leave the segment's Arabic out: Reading mode's quick translation of a
   * prose segment, whose Arabic is the paragraph just above it
   * (QuickTranslationView). A card always shows it.
   */
  hideArabic?: boolean;
  /**
   * The segment's Arabic vowelled, shown in place of its printed Arabic with
   * where its harakāt came from (TranslationCard.vowels, D6); `plainWhy`, why
   * a segment the card was asked to vowel is shown as printed.
   */
  vowelled?: SegmentVowelling;
  plainWhy?: string;
}) {
  const style = SEGMENT_STYLE[segment.type];
  const fontFamily = useApp().settings.fontFamily;
  const noEnglish = segment.english.trim() === '';
  // Part of a verified ḥadīth has no English on purpose (FOUND_ISSUES 115),
  // and since 132 part of a verse: its note names the ḥadīth or verse it is
  // part of and says why. "Translation unavailable" there would read as a
  // lookup that failed, so nothing stands between the Arabic and the note.
  const withheld = noEnglish && segment.partOf !== undefined;
  const unavailable = noEnglish && !withheld;
  // The whole ḥadīth's verified English, one tap away (FOUND_ISSUES 128).
  // Only on a part (`withheld`), only when that ḥadīth has an English, and
  // closed until its button is tapped: the default stays the book's words
  // and the note.
  const whole = withheld && segment.wholeHadith?.english.trim() ? segment.wholeHadith : undefined;
  // The same for part of a verse (FOUND_ISSUES 132): the whole verse's
  // verified text and English, on a verse segment only.
  const wholeVerse =
    withheld && segment.type === 'quran' && segment.wholeVerse?.english.trim() ? segment.wholeVerse : undefined;
  // In place of the whole ḥadīth, where the search could not stand behind its
  // choice (FOUND_ISSUES 125): the candidates to pick from. Never beside a
  // whole ḥadīth: the card path sets one or the other.
  const choices = withheld && !whole && segment.type === 'hadith' ? (segment.hadithChoices ?? []).filter((choice) => choice.english.trim() !== '') : [];
  // The model's wording of a verse or ḥadīth inside this English (FOUND_ISSUES
  // 133): its own spans where they were found and still lie in the English in
  // order, else the whole English, marked and labelled. Only on what a model
  // wrote.
  const wordingLabelId = useId();
  const wording = wordingOf(segment);
  // The verified excerpt (FOUND_ISSUES 138): the sentences of the ḥadīth's
  // published English that render the quoted words, inline under them; for
  // an uncertain part, the picked candidate's, once it has been fetched.
  const excerpt = withheld ? shownExcerpt(picked === segment.hadithPicked ? segment : { ...segment, hadithPicked: picked }) : null;

  return (
    <div className={`rounded-md ${style.frame} ${style.frame ? 'px-3 py-2.5' : ''}`}>
      {(style.label || segment.reference) && (
        <div className="mb-1.5 flex items-baseline gap-2 text-[11px] text-muted">
          {style.label && <span className="font-medium">{style.label}</span>}
          {segment.reference && <span>{segment.reference}</span>}
          {segment.source && segment.source !== 'model' && (
            <span className="ml-auto rounded-full bg-surface px-1.5 py-0.5 text-[10px] text-verse">
              {segment.source === 'hadith-json' ? importedAttribution(segment.fromDump) : segment.source}
            </span>
          )}
        </div>
      )}

      {segment.arabic && !hideArabic && (
        <p
          dir="rtl"
          lang="ar"
          className="arabic mb-2 text-[17px] leading-loose"
          style={{
            ['--reader-line-height' as string]: '2.0',
            // Every segment's Arabic is drawn in the reader's font, Amiri
            // behind it, as the blocks, the Qurʾān sheet's verse and Reading
            // mode's quick translations are. The `arabic` class sets no
            // family, and the system font stack drew the muṣḥaf's Uthmānī
            // marks (ٱ, small high letters, pause signs) as empty boxes
            // (FOUND_ISSUES 38). Only a vowelled segment had the font, from
            // vowelling on cards; the printed Arabic of every card was in
            // the system stack (FOUND_ISSUES 161).
            fontFamily: `'${fontFamily}', 'Amiri', serif`,
            // Room above a vowelled segment: the muṣḥaf's high pause signs
            // reached up into the segment's label line in check U's 600×960
            // capture.
            ...(vowelled ? { paddingTop: '0.35em' } : {}),
          }}
          // The attribute only when vowelled, so it marks the vowelled segments alone.
          {...(vowelled ? { 'data-vowelled': vowelled.source } : {})}
        >
          {vowelled ? vowelled.text : segment.arabic}
        </p>
      )}
      {segment.arabic && !hideArabic && vowelled && (
        <p data-vowelling-label className="-mt-1 mb-2 text-[10px] text-muted">
          {vowellingLabel(vowelled)}
        </p>
      )}
      {segment.arabic && !hideArabic && !vowelled && plainWhy && (
        <p data-vowelling-plain className="-mt-1 mb-2 text-[10px] text-muted">
          Not vowelled: {plainWhy.replace(/\.\s*$/, '')}.
        </p>
      )}

      {excerpt && (
        <HadithExcerptView
          label={excerpt.picked && picked !== undefined ? `${hadithExcerptLabel(excerpt.name)}: ${hadithPickedLabel(pickedBy(picked))}` : hadithExcerptLabel(excerpt.name)}
          english={excerpt.excerpt.english}
          model={excerpt.excerpt.model}
          fromDump={excerpt.fromDump}
        />
      )}

      {withheld ? null : unavailable ? (
        <p className="rounded border border-notice-edge bg-notice px-2 py-1.5 text-[12px] text-notice-ink">
          Translation unavailable
        </p>
      ) : (
        // The primary case for <bdi>: English prose with Arabic terms and their
        // parenthetical glosses embedded in it.
        <p
          dir="ltr"
          className={`ltr-isolate text-[14px] leading-relaxed${
            wording.whole ? ' border-l-2 border-dashed border-muted pl-2 italic' : ''
          }`}
          {...(wording.whole ? { 'data-model-wording': 'whole', 'aria-describedby': wordingLabelId } : {})}
        >
          <SegmentEnglish english={segment.english} added={added} wording={wording.spans} describedBy={wordingLabelId} />
        </p>
      )}

      {wording.marks.length > 0 && (
        <p id={wordingLabelId} dir="ltr" className="ltr-isolate mt-1.5 text-[11px] font-medium text-muted" data-model-wording-label="">
          <BidiText>{modelWordingLabel(wording.marks)}</BidiText>
        </p>
      )}

      {segment.note && (
        <p dir="ltr" className="ltr-isolate mt-1.5 text-[11px] text-muted italic">
          <BidiText>{segment.note}</BidiText>
        </p>
      )}

      {whole && segment.partOf !== undefined && (
        <WholeHadith hadith={segment.partOf} whole={whole} part={segment} open={wholeOpen} onToggle={onToggleWhole} />
      )}
      {wholeVerse && segment.partOf !== undefined && (
        <WholeVerse reference={segment.partOf} whole={wholeVerse} open={wholeOpen} onToggle={onToggleWhole} />
      )}
      {choices.length > 0 && (
        <HadithChoices
          choices={choices}
          picked={picked !== undefined && picked < choices.length ? picked : undefined}
          pickedBy={pickedBy}
          onPick={onPick}
        />
      )}

      {/* What the glossary pass did here, in the note's own style: quiet
          lines under the text, not a warning. The first explains the dotted
          glosses above; each of the others names one term the English does
          not render as the glossary has it, which is a place to look and not
          a verdict (the pass cannot tell a word's sense). */}
      {added.length > 0 && (
        <p dir="ltr" className="ltr-isolate mt-1.5 text-[11px] text-muted italic">
          <BidiText>
            {`${added.length === 1 ? 'Gloss' : 'Glosses'} added from the glossary:${added
              .map((gloss) => `${gloss.text} for ${gloss.arabic}`)
              .join(';')}.`}
          </BidiText>
        </p>
      )}
      {flags.map((flag) => (
        <p
          key={flag.arabic}
          dir="ltr"
          className="ltr-isolate mt-1.5 text-[11px] text-muted italic"
        >
          <BidiText>{`Glossary: ${flag.arabic} = ${flag.english}. Not in this English.`}</BidiText>
        </p>
      ))}
    </div>
  );
}
