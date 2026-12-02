import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { beginActivity } from '../../services/activity';
import { coverageOf } from '../../translation/coverage';
import { useApp } from '../../app/AppContext';
import { secrets } from '../../services/secrets';
import { recordRetrieval } from '../../services/retrievalLog';
import { newId } from '../../lib/id';
import type { Block, Entity, HadithConfirmation, ProviderId, TranslationCard } from '../../types';
import { TranslationError, type TranslationResult } from '../../translation/TranslationProvider';
import { reportNetworkFailure, reportNetworkSuccess } from '../../app/useOnline';
import { providerFor, runnableProvider } from '../../translation/providers/registry';
import {
  translateWithFallback,
  type FallbackOutcome,
} from '../../translation/providers/fallback';
import { cacheKeyFor, glossaryHashOf } from '../../translation/prompt';
import { arabicForCoverage, enrichSegments, hadithNameForPart } from '../../retrieval/enrich';
import { findLocalHadith, fromSunnahDump, hadithResourceFor } from '../../retrieval/hadithJson';
import { findShortByReference, lookupByText, type TextLookup } from '../../retrieval/HadithSource';
import { shortQuoteIsPart } from '../../retrieval/hadithShortQuote';
import { sunnahRecordAgrees, sunnahRefusedNote } from '../../retrieval/sunnah';
import { hadithPassageKey, withHadithConfirmations } from '../../retrieval/hadithChoices';
import { excerptForChoice, excerptProviderFor, withHadithExcerpts } from '../../translation/hadithExcerpt';
import { loadQuranEnglish, loadQuranIndex } from '../../quran/quranIndex';
import { entityText } from '../../quran/entityService';
import {
  applyProseTranslations,
  segmentSelection,
  type VerifiedHadith,
} from '../../translation/offline/segmentSelection';
import { translateProse } from '../../translation/offline/OfflineProvider';
import { blocksInRange, type SelectionAnchor } from './selection';
import { hadithScopeFor } from './hadithScope';
import {
  cacheAnchorFor,
  failedCard,
  isEntryCard,
  loadingCard,
  passageFor,
  remainderAnchor,
  samePassage,
  hadithInPassage,
  standalonePassage,
  translationRequestFor,
  withGlossaryPass,
  withoutStream,
} from './translationSteps';

// Orchestrates one translation: pick the provider the profile pins → cache
// check → provider call → scripture retrieval → persist.
//
// Nothing here names a provider. The profile pins one, the registry hands back
// an implementation, and this code talks to the interface.

export interface TranslateRequest {
  anchor: Pick<
    SelectionAnchor,
    'startBlockId' | 'startOffset' | 'endBlockId' | 'endOffset' | 'sourceText'
  >;
  /** Re-run even if a cached card already covers this exact range. */
  force?: boolean;
  /** "Retranslate with…" — run this one on a different provider/model. */
  providerId?: ProviderId;
  model?: string;
  /**
   * Retranslate: the card this one replaces. It is removed only once the new
   * card is stored complete, so a refusal or a failure never costs the old
   * card (FOUND_ISSUES 42; a paid response is never discarded). On a failure
   * the old card stays whatever its status: a failed card can hold paid output
   * in `rawResponse` (a truncated or unparsed reply). The failed card records
   * it in `replacesCardIds`, so a later successful Retry of the failure
   * removes it too (FOUND_ISSUES 57.2).
   */
  replaces?: TranslationCard;
  /**
   * Translate `anchor.sourceText` as a text of its own, not as the passage the
   * anchor points at: the dictionary's "Translate this entry" (FOUND_ISSUES
   * 26). See `cacheAnchorFor` and `TranslationCard.standalone`.
   */
  standalone?: boolean;
}

/** Running totals for the reader's status line. */
export interface SessionStats {
  requests: number;
  requestsByProvider: Record<ProviderId, number>;
  costUsd: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

const EMPTY_STATS: SessionStats = {
  requests: 0,
  requestsByProvider: { anthropic: 0, gemini: 0, offline: 0 },
  costUsd: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
};

// The session-stats updaters of `translate`'s offline and cloud branches,
// moved verbatim from it in restructure Phase 5 step 5i3. They are here, not
// in translationSteps.ts, because `SessionStats` is declared here and
// importing it there would make a file cycle (the plan's amendment to Q12).
function withOfflineRequest(previous: SessionStats): SessionStats {
  return {
    ...previous,
    requests: previous.requests + 1,
    requestsByProvider: {
      ...previous.requestsByProvider,
      offline: previous.requestsByProvider.offline + 1,
    },
  };
}

// `result` is a finished translation's, or a failed one's billed usage and
// cost (TranslationError.usage, FOUND_ISSUES 64): either was a request paid.
function withCloudRequest(
  previous: SessionStats,
  useProviderId: ProviderId,
  result: Pick<TranslationResult, 'usage' | 'costUsd'>,
): SessionStats {
  return {
    requests: previous.requests + 1,
    requestsByProvider: {
      ...previous.requestsByProvider,
      [useProviderId]: previous.requestsByProvider[useProviderId] + 1,
    },
    costUsd: previous.costUsd + (result.costUsd ?? 0),
    cacheReadTokens: previous.cacheReadTokens + result.usage.cacheReadTokens,
    cacheWriteTokens: previous.cacheWriteTokens + result.usage.cacheWriteTokens,
  };
}

export function useTranslator(bookId: string, blocks: Block[], entities: Entity[] = []) {
  const { storage, http, activeProfile, glossary, settings, refreshGlossary } = useApp();

  const [cards, setCards] = useState<TranslationCard[]>([]);
  const [streaming, setStreaming] = useState<Record<string, string>>({});
  // How many translations are in flight, not one flag: with a manual
  // Translate during a batch, or a retranslate during either, the first to
  // finish cleared the flag and the rail's Translate and Explain came back
  // while the other was still running (FOUND_ISSUES 29).
  const [inFlight, setInFlight] = useState(0);
  const busy = inFlight > 0;
  const [notice, setNotice] = useState<string | null>(null);
  const [stats, setStats] = useState<SessionStats>(EMPTY_STATS);
  // The cards being retranslated now, by id: one retranslation of a card at
  // a time (FOUND_ISSUES 57.3). The ref is what `retranslate` reads, since two
  // taps can land before a render; the state is what the cards are drawn from.
  const retranslatingRef = useRef(new Set<string>());
  const [retranslating, setRetranslating] = useState<ReadonlySet<string>>(() => new Set());
  // The book's cards as last rendered, for the clean-up after a success
  // (`dropSuperseded`): `translate` is captured by a running batch, so it
  // cannot read `cards` from its own closure.
  const cardsRef = useRef(cards);
  useEffect(() => {
    cardsRef.current = cards;
  }, [cards]);

  useEffect(() => {
    void storage.listCards(bookId).then(setCards);
  }, [storage, bookId]);

  // The owner's confirmations of which ḥadīth a quoted passage is, for this
  // book (FOUND_ISSUES 137), by key. A failed read means none: the cards
  // still show, each with its own picks.
  const [confirmations, setConfirmations] = useState<ReadonlyMap<string, HadithConfirmation>>(new Map());
  useEffect(() => {
    let live = true;
    void storage
      .getHadithConfirmations(bookId)
      .then((rows) => {
        if (live) setConfirmations(new Map(rows.map((row) => [row.key, row])));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [storage, bookId]);

  // The cards as shown: each ḥadīth segment offering candidates, and not
  // picked on its own card, shows the pick its passage was confirmed with,
  // on whichever card it was made. Shown so, not stored so.
  const shownCards = useMemo(
    () =>
      confirmations.size === 0
        ? cards
        : cards.map((card) => {
            const segments = withHadithConfirmations(
              card.segments,
              card.bookId,
              blocksInRange(blocks, card.startBlockId, card.endBlockId),
              confirmations,
            );
            return segments === card.segments ? card : { ...card, segments };
          }),
    [cards, confirmations, blocks],
  );

  const glossaryHash = glossaryHashOf(glossary);

  /**
   * The offline path.
   *
   * The selection is cut into pieces FIRST, deterministically, against the
   * bundled muṣḥaf and the local hadith cache. Verses and hadith are finished
   * before anything is translated; only the leftover commentary prose is handed
   * to the model, and it is handed nothing else. A hadith with no verified
   * offline translation comes out as Arabic plus an honest note — it is never
   * routed to the model as a fallback, because the model is never given it.
   */
  const runOffline = useCallback(
    async (card: TranslationCard, modelId: string): Promise<TranslationCard> => {
      const [quran, english] = await Promise.all([loadQuranIndex(), loadQuranEnglish()]);

      // Verified hadith translations already cached locally, if any — for the
      // ḥadīth that touch the selection only, read together. Every ḥadīth in
      // the book was read, one after another, before each translation:
      // thousands of sequential reads on a large collection (FOUND_ISSUES 35).
      // segmentSelection looks a reference up only for an entity touching a
      // selected block, and any such ḥadīth overlaps the selection's block
      // range, so every ḥadīth it can look up is read here. (Since
      // FOUND_ISSUES 61 it looks up nothing for narrator and person entities.)
      // An entity end whose block is not in `blocks`, or a reversed one,
      // counts as unbounded, so malformed data reads too much rather than too
      // little.
      const orderOf = new Map(blocks.map((block) => [block.id, block.order]));
      const firstOrder = orderOf.get(card.startBlockId) ?? 0;
      const lastOrder = orderOf.get(card.endBlockId) ?? 0;
      const blockTexts = new Map(blocks.map((block) => [block.id, block.text]));
      // reference -> the matn the book prints for it, for the imported dataset
      // to be confirmed against.
      const references = new Map<string, string>();
      for (const entity of entities) {
        if (entity.type !== 'hadith' || !entity.reference) continue;
        const startOrder = orderOf.get(entity.startBlockId);
        const endOrder = orderOf.get(entity.endBlockId);
        const entityFirst =
          startOrder === undefined || endOrder === undefined
            ? -Infinity
            : Math.min(startOrder, endOrder);
        const entityLast =
          startOrder === undefined || endOrder === undefined
            ? Infinity
            : Math.max(startOrder, endOrder);
        if (entityLast < firstOrder || entityFirst > lastOrder) continue;
        // The entity's own words, as a tap gives the sheet (`entityText`, in
        // ReaderSheets), not its whole start block: a three-word quotation in
        // a longer paragraph was refused as too long by the short-quotation
        // search, so on device it never ran while a tap found it (review of
        // 677c4df; the owner's answer, 2026-11-23). The start block stays the
        // fallback where the entity's span gives nothing (an end block not in
        // the book, or an empty range); a missing start block gives '' either way.
        references.set(
          entity.reference,
          entityText(entity, blocks) || (blockTexts.get(entity.startBlockId) ?? ''),
        );
      }
      // The book's collection, for a ḥadīth its reference does not find (step
      // T2): a sharḥ of one of the six main books, whose references are
      // book-scoped (`<bookId>#n`), or a Riyāḍ number that does not confirm.
      // The same text search the sheet runs (`lookupByText`), so a tap and an
      // on-device translation show the same English.
      const scope = await storage
        .getBook(bookId)
        .then((book) => (book ? hadithScopeFor(book) : null))
        .catch(() => null);
      // What a search of the imported collection found, as the cut needs it:
      // the English, the ḥadīth's name for the part note, and whether the
      // entity's own words are only part of that ḥadīth (a short quotation,
      // or a text match under QUOTED_IN_PART_BELOW of the matn). The cut
      // shows the English only under the whole ḥadīth (FOUND_ISSUES 115).
      const found = (
        local: { english: string; collection: string; citable: boolean; citation: { number: string } | null; fromDump?: true },
        text: TextLookup,
      ) => ({
        english: local.english,
        name: hadithNameForPart(local.collection, local.citation?.number, local.citable),
        ...(local.fromDump ? { fromDump: true as const } : {}),
        entityIsPart: text.status === 'matched' && text.partial,
        // A text match the search could not stand behind (FOUND_ISSUES 125).
        ...(text.status === 'matched' && text.choices ? { choices: text.choices } : {}),
      });
      // Cached sunnah.com records refused on device, by reference, so their
      // segment can say why after the cut (the card and the sheet say so too).
      const refusedOnDevice = new Map<string, string>();
      const records = await Promise.all(
        [...references].map(async ([reference, matn]) => {
          const cached = await storage.getHadith(reference);
          // A cached English (sunnah.com's own) wins where its Arabic agrees
          // with the book's matn (FOUND_ISSUES 116); one that does not is
          // logged and left out, as the card and the sheet leave it out.
          // Otherwise the imported hadith-json collection, if the match
          // against the matn holds — by number first, then by text in the
          // book's collection. Nothing is fetched here: on device is offline,
          // so a stale record is refreshed by the next card or tap online.
          let record = cached;
          if (cached?.english && !sunnahRecordAgrees(cached, matn)) {
            recordRetrieval({
              kind: 'hadith',
              outcome: 'no-match',
              query: matn.slice(0, 80),
              summary: `sunnah.com's ${cached.collection}:${cached.number}, cached by its cited number, does not agree with the text, so its English is not used on device.`,
              detail: [['reference', reference]],
            });
            refusedOnDevice.set(reference, `${cached.collection}:${cached.number}`);
            record = undefined;
          }
          if (record?.english) return [reference, record, null] as const;
          const byNumber = await findLocalHadith(storage, reference, matn);
          if (byNumber) {
            const local = {
              english: byNumber.english,
              name: hadithNameForPart(byNumber.collection, byNumber.citation?.number, byNumber.citable),
              ...(fromSunnahDump(byNumber.entry) ? { fromDump: true as const } : {}),
              // Three words confirmed at their number are a part of that
              // ḥadīth. A longer matn confirmed by shingles is not measured
              // against the dataset's and counts as whole (FOUND_ISSUES 116).
              entityIsPart: byNumber.shortQuote === true && shortQuoteIsPart(byNumber.entry.arabic, matn),
            };
            return [reference, record, local] as const;
          }
          // A short quotation from its collection reference, as the sheet and
          // the card find it (docs/plans/hadith-short-quote.md, step 5).
          const byShort = await findShortByReference(storage, reference, matn);
          if (byShort) return [reference, record, found(byShort.local, byShort.text)] as const;
          if (!scope) return [reference, record, null] as const;
          const printed = /[#:](\d+)$/.exec(reference)?.[1];
          const byText = await lookupByText(
            storage,
            { collection: scope, numberHint: printed !== undefined ? Number(printed) : undefined },
            matn,
          );
          return [reference, record, byText.local ? found(byText.local, byText.text) : null] as const;
        }),
      );
      const cache = new Map<string, VerifiedHadith>();
      for (const [reference, record, local] of records) {
        if (record?.english) {
          // sunnah.com's record is named by its own number. Whether the
          // entity's words are all of it is not known here (FOUND_ISSUES 116).
          cache.set(reference, {
            arabic: record.arabic,
            english: record.english,
            name: hadithNameForPart(record.collection, record.number, true),
          });
        } else if (local) {
          // The book's own matn stays the Arabic; segmentSelection falls back to
          // the selected text when this is empty.
          cache.set(reference, { arabic: '', source: 'hadith-json', ...local });
        }
      }

      const segmented = segmentSelection({
        blocks,
        entities,
        startBlockId: card.startBlockId,
        startOffset: card.startOffset,
        endBlockId: card.endBlockId,
        endOffset: card.endOffset,
        quran,
        english,
        hadithLookup: (reference) => cache.get(reference) ?? null,
      });
      // A ḥadīth left without English because its cached sunnah.com record
      // did not agree with the text says so, beside the offline note.
      segmented.segments.forEach((segment, index) => {
        const refused = segment.type === 'hadith' && segment.reference && !segment.english
          ? refusedOnDevice.get(segment.reference)
          : undefined;
        if (refused) {
          segmented.segments[index] = {
            ...segment,
            note: [segment.note, sunnahRefusedNote(refused)].filter(Boolean).join(' '),
          };
        }
      });

      setStreaming((previous) => ({
        ...previous,
        [card.id]: `Translating ${segmented.prose.length} passage(s) on device…`,
      }));

      const translated = await translateProse(
        segmented.prose.map((span) => span.text),
        {
          modelId,
          glossary: glossary.map((entry) => ({
            arabic: entry.arabic,
            english: entry.english,
          })),
          onProgress: (done, total) =>
            setStreaming((previous) => ({
              ...previous,
              [card.id]: `Translating passage ${done} of ${total} on device…`,
            })),
        },
      );

      return {
        ...card,
        status: 'complete',
        segments: applyProseTranslations(segmented, translated),
        costUsd: 0,
      };
    },
    [blocks, bookId, entities, glossary, storage],
  );

  /** A card is stale when the key it was made with no longer matches today's. */
  const isStale = useCallback(
    (card: TranslationCard) =>
      card.cacheKey !==
      cacheKeyFor({
        ...cacheAnchorFor(card, card.standalone === true),
        profileId: activeProfile.id,
        profileVersion: activeProfile.version,
        glossaryHash,
        // Compared against the card's own provider and model, so simply
        // switching provider in settings does not mark every existing card
        // stale — only a change that would actually alter this card's output.
        // A card a fallback model answered is keyed by the model asked for.
        providerId: card.fallback?.fromProviderId ?? card.providerId,
        model: card.fallback?.fromModel ?? card.model,
      }),
    [activeProfile, glossaryHash],
  );

  const upsert = useCallback((card: TranslationCard) => {
    setCards((previous) => {
      const index = previous.findIndex((existing) => existing.id === card.id);
      if (index === -1) return [...previous, card];
      const next = [...previous];
      next[index] = card;
      return next;
    });
  }, []);

  /**
   * Remove what a finished translation supersedes, after it is stored:
   *
   * - the card a retranslation replaced (FOUND_ISSUES 42), and the cards that
   *   one was itself meant to replace (`replacesCardIds`): a Retry of a
   *   failed retranslation of A that succeeds removes A as well
   *   (FOUND_ISSUES 57.2);
   * - the earlier failed cards of the same passage (same anchor and text)
   *   that hold nothing paid for, no raw reply and no billed usage
   *   (FOUND_ISSUES 57.1). A failed card with raw output stays: a paid
   *   response is never discarded. Translate all does the same per block.
   *
   * It never throws. It runs inside `translate`'s `try`, after the new card is
   * stored complete, and a rejected delete reaching the `catch` would write a
   * failed card over that complete one (same id). A delete that fails leaves
   * the cards, which loses nothing, and says so.
   */
  const dropSuperseded = useCallback(
    async (finished: TranslationCard, replaced: TranslationCard | undefined) => {
      const doomed = new Set<string>();
      if (replaced) {
        doomed.add(replaced.id);
        for (const id of replaced.replacesCardIds ?? []) doomed.add(id);
      }
      for (const card of cardsRef.current) {
        if (
          card.status === 'error' &&
          samePassage(card, finished) &&
          !(card.rawResponse && card.rawResponse.trim() !== '') &&
          !card.usage
        ) {
          doomed.add(card.id);
        }
      }
      doomed.delete(finished.id);
      if (doomed.size === 0) return;
      try {
        for (const id of doomed) await storage.deleteCard(id);
        setCards((previous) => previous.filter((existing) => !doomed.has(existing.id)));
      } catch {
        setNotice('The new translation is saved, but the old card could not be removed.');
      }
    },
    [storage],
  );

  const translate = useCallback(
    async ({
      anchor,
      force = false,
      providerId,
      model,
      replaces,
      standalone = false,
    }: TranslateRequest) => {
      // The profile pins provider and model; an explicit override is only for
      // the card-level "retranslate with…" action. Either way the on-device
      // model is parked while Experimental features is off: the run goes to
      // the default cloud provider instead (`runnableProvider`), which covers
      // a profile still set to on-device and the Retranslate of an on-device
      // card alike.
      const { providerId: useProviderId, model: useModel } = runnableProvider(
        providerId ?? activeProfile.providerId,
        model ?? activeProfile.model,
        settings.experimentalFeatures,
      );
      const offline = useProviderId === 'offline';

      // The on-device path cuts a passage out of the stored blocks by its
      // anchor (segmentSelection), so it cannot translate a text that is not
      // in the book. Refused rather than translating the visible block in
      // its place (FOUND_ISSUES 26).
      if (offline && standalone) {
        setNotice(
          'A dictionary entry is translated by a cloud provider. Choose Claude or Gemini in the profile to translate it.',
        );
        return null;
      }

      let apiKey = '';
      if (!offline) {
        apiKey = secrets.getProviderKey(useProviderId);
        if (!apiKey) {
          setNotice(
            `No ${providerFor(useProviderId).displayName} API key is set. Add one in Settings before translating.`,
          );
          return null;
        }
      }

      const cacheKey = cacheKeyFor({
        ...cacheAnchorFor(anchor, standalone),
        profileId: activeProfile.id,
        profileVersion: activeProfile.version,
        glossaryHash,
        providerId: useProviderId,
        model: useModel,
      });

      if (!force) {
        const cached = await storage.getCardByCacheKey(cacheKey);
        // An entry card made before FOUND_ISSUES 26 was fixed holds the
        // block's key: it is never served as the block's translation
        // (FOUND_ISSUES 53). The block is then translated afresh.
        const oldEntry = cached && !standalone && isEntryCard(cached, blocks);
        if (cached && !oldEntry) {
          upsert(cached);
          return cached;
        }
      }

      // A standalone text is sent alone: the visible block it is anchored on
      // is not its context, and that block's types, ḥadīth numbers and verses
      // are not its own (FOUND_ISSUES 26).
      const { selected, before, after, known } = standalone
        ? standalonePassage()
        : passageFor(blocks, entities, anchor);

      const card: TranslationCard = loadingCard({
        bookId,
        anchor,
        activeProfile,
        glossaryHash,
        useProviderId,
        useModel,
        cacheKey,
        standalone,
      });

      // Held in memory only while in flight — a card left mid-request by a
      // closed tab should not come back as a permanently spinning row.
      upsert(card);
      setInFlight((count) => count + 1);
      setNotice(null);
      // Also held app-wide, so the service-worker update prompt waits: a reload
      // mid-request loses the passage and the tokens already spent on it.
      const endActivity = beginActivity();
      // The provider's answer, once there is one: if enrichment or storing
      // the card then fails, the failed card keeps that paid reply
      // (FOUND_ISSUES 55).
      let answered: FallbackOutcome | null = null;

      try {
        if (offline) {
          // The glossary pass, as on the cloud path below.
          const finished = withGlossaryPass(await runOffline(card, useModel), glossary);
          await storage.putCard(finished);
          upsert(finished);
          await dropSuperseded(finished, replaces);
          setStats((previous) => withOfflineRequest(previous));
          return finished;
        }

        // The profile's model first; if it is busy, the next one in the
        // fallback chain (providers/fallback.ts), and the card records which
        // answered. Its cache key stays the one asked for, so selecting the
        // passage again serves this card (the owner's answer, 2026-11-26).
        const outcome = await translateWithFallback({
          request: translationRequestFor({
            anchor,
            before,
            after,
            selected,
            activeProfile,
            glossary,
            useModel,
            known,
          }),
          providerId: useProviderId,
          keyFor: (id) => (id === useProviderId ? apiKey : secrets.getProviderKey(id)),
          crossProvider: settings.crossProviderFallback,
          onChunk: (partial) => setStreaming((previous) => ({ ...previous, [card.id]: partial })),
        });
        answered = outcome;
        reportNetworkSuccess();
        const result = outcome.result;

        // Read per translation, not held: a book is one IndexedDB get, and
        // nothing about the scope is stored (hadithScope.ts).
        // A failed read means no scope, never a failed card.
        const hadithScope = await storage
          .getBook(bookId)
          .then((book) => (book ? hadithScopeFor(book) : null))
          .catch(() => null);

        // The verses and ḥadīth filled in from their sources
        // (retrieval/enrich.ts), each verse segment the verse under its own
        // words.
        const segments = await enrichSegments(result.segments, {
          http,
          storage,
          quran: {
            translationId: settings.quranTranslationId,
            translationName: settings.quranTranslationName,
          },
          sunnahApiKey: secrets.getSunnahKey(),
          // The selection's text and the verses detected in it, so each
          // verse segment is given the verse under its own words
          // (FOUND_ISSUES 119).
          sourceText: anchor.sourceText,
          knownVerses: known.verses,
          hadithScope,
          // The numbered ḥadīth the passage holds or comments on, where a
          // short quotation nothing else identified is looked for
          // (FOUND_ISSUES 136). None for a passage translated on its own.
          knownHadith: standalone
            ? []
            : hadithInPassage(
                blocks,
                anchor,
                hadithScope,
                // The scope's import numbering (plan step 5); a failed read is a hadith-json import's answer.
                hadithScope
                  ? hadithResourceFor(await storage.listQulResources().catch(() => []), hadithScope)?.numbering
                  : undefined,
              ),
        });

        // Measured after enrichment (FOUND_ISSUES 122), against the Arabic
        // that was sent. A well-formed answer that quietly stopped half way
        // through the passage is indistinguishable from a complete one at
        // every other layer. Until 122 it was measured on the model's
        // segments, before a verse's text replaced the words under it, so a
        // card that lost words there still said 100 %. A ḥadīth's segment and
        // a verse shown after the prose that quotes it are measured as the
        // passage has them (`arabicForCoverage`).
        const coverage = coverageOf(anchor.sourceText, arabicForCoverage(result.segments, segments));

        // Each confident part's verified excerpt (FOUND_ISSUES 138): the
        // sentences of its ḥadīth's published English that render the quoted
        // words, chosen by a model as two numbers and checked by the app
        // (translation/hadithExcerpt.ts). After enrichment, whose rule that
        // nothing there reaches a model stands; on its answer, whose parts
        // know their entries. A retranslation keeps the excerpts the card it
        // replaces had for the same words. Anything that goes wrong leaves the
        // parts as they were: the card is never failed for it.
        let excerpts: Awaited<ReturnType<typeof withHadithExcerpts>> = { segments, requests: [], outcomes: [] };
        try {
          excerpts = await withHadithExcerpts(
            segments,
            excerptProviderFor(
              { anthropic: secrets.getProviderKey('anthropic'), gemini: secrets.getProviderKey('gemini') },
              { providerId: outcome.providerId, model: outcome.model },
            ),
            replaces?.segments ?? [],
          );
        } catch {
          // The parts as enrichment left them.
        }
        // The excerpts' cost is the card's too (the owner's decision 5): a
        // Claude excerpt under a Gemini card gives that card a cost.
        const excerptCost = excerpts.requests.reduce((sum, request) => sum + (request.costUsd ?? 0), 0);
        const priced = excerpts.requests.some((request) => request.costUsd !== null);

        // The glossary, applied by the app to the model's own segments once
        // the verses and ḥadīth are in (translation/glossaryPass.ts): the
        // last step before the card is stored, for every provider.
        const finished: TranslationCard = withGlossaryPass({
          ...card,
          providerId: outcome.providerId,
          model: outcome.model,
          ...(outcome.fallback ? { fallback: outcome.fallback } : {}),
          status: 'complete',
          usedExternalLookup: result.searched === true,
          usage: result.usage,
          costUsd: priced ? (result.costUsd ?? 0) + excerptCost : result.costUsd,
          coverage: coverage.ratio,
          reachedEnd: coverage.reachedEnd,
          // The reply stopped part-way: what came back whole is the card's
          // segments, and the card says why the rest is missing and offers to
          // translate it.
          ...(result.incomplete
            ? {
                ...(result.incomplete.stopReason !== null
                  ? { stopReason: result.incomplete.stopReason }
                  : {}),
                partial: {
                  message: result.incomplete.message,
                  untranslatedFrom: result.incomplete.untranslatedFrom,
                },
              }
            : {}),
          segments: excerpts.segments,
        }, glossary);

        await storage.putCard(finished);
        upsert(finished);
        await dropSuperseded(finished, replaces);

        setStats((previous) => withCloudRequest(previous, outcome.providerId, result));
        // Each excerpt request is a request of its own, under its provider.
        for (const request of excerpts.requests) {
          setStats((previous) => withCloudRequest(previous, request.providerId, request));
        }

        return finished;
      } catch (caught) {
        // The online signal learns from the outcome (FOUND_ISSUES 62): no
        // response at all marks the app offline; any response, an error
        // included, says the network is there. A fallback model that could
        // not be reached comes after others that answered, so it does not.
        if (!offline && caught instanceof TranslationError) {
          if (caught.condition === 'unreachable' && !caught.answeredBy) reportNetworkFailure();
          else reportNetworkSuccess();
        }
        const failedOnly = failedCard(card, caught, answered);
        // A failed retranslation remembers what it was meant to replace, so
        // its own successful Retry replaces that too (FOUND_ISSUES 57.2).
        const failed: TranslationCard = replaces
          ? { ...failedOnly, replacesCardIds: [replaces.id, ...(replaces.replacesCardIds ?? [])] }
          : failedOnly;
        await storage.putCard(failed);
        upsert(failed);
        // A failure that was billed (FOUND_ISSUES 64) counts in the session
        // totals, under the provider that billed it.
        if (failed.usage && failed.providerId !== 'offline') {
          const billed = { usage: failed.usage, costUsd: failed.costUsd ?? null };
          setStats((previous) => withCloudRequest(previous, failed.providerId, billed));
        }
        return failed;
      } finally {
        endActivity();
        setInFlight((count) => count - 1);
        setStreaming((previous) => withoutStream(previous, card));
      }
    },
    [
      activeProfile,
      blocks,
      bookId,
      entities,
      glossary,
      glossaryHash,
      http,
      settings.quranTranslationId,
      settings.quranTranslationName,
      settings.crossProviderFallback,
      settings.experimentalFeatures,
      storage,
      upsert,
      dropSuperseded,
    ],
  );

  // The old card is no longer deleted first: `translate` checks the key and
  // every other precondition, and removes the old card only after the new one
  // is stored (`replaces`). Deleting it up front lost a paid Claude card when
  // the chosen provider had no key (FOUND_ISSUES 42).
  //
  // One retranslation of a card at a time (FOUND_ISSUES 57.3): two started
  // while the first was in flight both survived, two new cards for one. The
  // card's Retranslate and Retry are disabled meanwhile (`isRetranslating`),
  // and a second call that still arrives is refused here with a notice.
  const retranslate = useCallback(
    async (
      card: TranslationCard,
      options: { providerId?: ProviderId; model?: string } = {},
    ) => {
      if (retranslatingRef.current.has(card.id)) {
        setNotice('This card is already being retranslated.');
        return null;
      }
      retranslatingRef.current.add(card.id);
      setRetranslating(new Set(retranslatingRef.current));
      try {
        return await translate({
          anchor: card,
          providerId: options.providerId,
          model: options.model,
          force: true,
          replaces: card,
          // An entry card from before FOUND_ISSUES 26 has no flag: it is
          // recognised, so it is retranslated alone and under an entry's key,
          // not with the block's context and key again (FOUND_ISSUES 53).
          standalone: isEntryCard(card, blocks),
        });
      } finally {
        retranslatingRef.current.delete(card.id);
        setRetranslating(new Set(retranslatingRef.current));
      }
    },
    [blocks, translate],
  );

  const isRetranslating = useCallback(
    (card: TranslationCard) => retranslating.has(card.id),
    [retranslating],
  );

  /**
   * "Translate the rest" on a partial card: a new translation of the part of
   * its passage that did not come back, on the card's own provider and model
   * (for a fallback card, the ones it asked for).
   * The partial card is kept — its segments were paid for, and the rest is a
   * card of its own beside it.
   */
  const translateRest = useCallback(
    async (card: TranslationCard) => {
      // An old entry card's rest is the rest of its own text (FOUND_ISSUES 53).
      const entry = isEntryCard(card, blocks);
      const anchor = remainderAnchor(blocks, entry ? { ...card, standalone: true } : card);
      if (!anchor) {
        setNotice(
          'The rest of this passage could not be found in the book. Select it and translate it.',
        );
        return null;
      }
      return translate({
        anchor,
        // A card a fallback model answered asks the model it asked for, through
        // the same chain and under that model's key (DECISIONS, lane B2): a
        // Gemini card Haiku answered goes back to the free model first.
        providerId: card.fallback?.fromProviderId ?? card.providerId,
        model: card.fallback?.fromModel ?? card.model,
        standalone: entry,
      });
    },
    [blocks, translate],
  );

  const remove = useCallback(
    async (card: TranslationCard) => {
      await storage.deleteCard(card.id);
      setCards((previous) => previous.filter((existing) => existing.id !== card.id));
    },
    [storage],
  );

  /**
   * Collapse state is presentation only and is persisted so it survives a
   * restart. It never touches the cache key, the anchor, or the card's
   * existence — a collapsed card is still a card.
   */
  const setCollapsed = useCallback(
    async (card: TranslationCard, collapsed: boolean) => {
      // The card as stored, not as shown (`shownCards`): a pick shown from
      // the passage's confirmation is not written onto it (FOUND_ISSUES 137).
      const stored = cardsRef.current.find((existing) => existing.id === card.id) ?? card;
      const next = { ...stored, collapsed };
      upsert(next);
      await storage.putCard(next);
    },
    [storage, upsert],
  );

  /**
   * The reader's pick among a part's candidate ḥadīth (FOUND_ISSUES 125),
   * kept on this card only, as its collapse state is: no cache key, no
   * anchor, no other card and no stored ḥadīth is touched, so a guess made
   * here labels nothing anywhere else. `undefined` clears it. A
   * retranslation sets the segment afresh and the pick goes with it.
   */
  const setHadithPick = useCallback(
    async (card: TranslationCard, segment: number, pick: number | undefined) => {
      // The card as stored, not as shown: a pick shown from a confirmation
      // made on another card is not written onto this one.
      const stored = cardsRef.current.find((existing) => existing.id === card.id) ?? card;
      const segments = stored.segments.map((existing, index) => {
        if (index !== segment) return existing;
        const { hadithPicked: _was, ...rest } = existing;
        return pick === undefined ? rest : { ...rest, hadithPicked: pick };
      });
      const next = { ...stored, segments };
      upsert(next);
      await storage.putCard(next);

      // The confirmation, per passage (FOUND_ISSUES 137): kept by the block
      // that holds the quoted words and the words themselves, so every card
      // over them shows it, a retranslation included. Taken back, it goes.
      // A quotation no one block holds keeps the pick on its card only.
      const quoted = stored.segments[segment];
      const place = quoted ? hadithPassageKey(stored.bookId, blocksInRange(blocks, stored.startBlockId, stored.endBlockId), quoted.arabic) : null;
      const choice = pick === undefined ? undefined : quoted?.hadithChoices?.[pick];
      if (place) {
        try {
          if (choice) {
            const row: HadithConfirmation = {
              key: place.key,
              bookId: stored.bookId,
              blockId: place.blockId,
              quote: place.quote,
              name: choice.name,
              ...(choice.position !== undefined ? { position: choice.position } : {}),
              // The candidate's sunnah.com id, for a dump import (plan step 5).
              ...(choice.urn !== undefined ? { urn: choice.urn } : {}),
              confirmedAt: Date.now(),
            };
            await storage.putHadithConfirmation(row);
            setConfirmations((was) => new Map(was).set(row.key, row));
          } else {
            await storage.deleteHadithConfirmation(place.key);
            setConfirmations((was) => {
              const next = new Map(was);
              next.delete(place.key);
              return next;
            });
          }
        } catch {
          // The pick on the card is stored already; the passage's confirmation
          // is the extra, and a failed write leaves it as it was.
        }
      }

      // The picked candidate's verified excerpt (FOUND_ISSUES 138, the
      // owner's decision 3 of "Decided for 138"): asked for now that the
      // reader has said which ḥadīth the words are, never before. Kept on the
      // candidate, on this card, so picking it again asks nothing; the cost
      // is the card's, as at translation. A failure leaves the pick as it is.
      if (!choice || pick === undefined || !quoted || choice.excerpt) return;
      const run = await excerptForChoice(
        storage,
        quoted,
        pick,
        excerptProviderFor(
          { anthropic: secrets.getProviderKey('anthropic'), gemini: secrets.getProviderKey('gemini') },
          stored,
        ),
      ).catch(() => null);
      if (!run) return;
      if (run.request) {
        const request = run.request;
        setStats((previous) => withCloudRequest(previous, request.providerId, request));
      }
      // The card as it is now: the reader may have picked again, or deleted
      // or retranslated it, while the request was out.
      const latest = cardsRef.current.find((existing) => existing.id === stored.id);
      const there = latest?.segments[segment];
      if (!latest || !there || there.arabic !== quoted.arabic || there.hadithChoices?.[pick]?.name !== choice.name) return;
      const excerpt = run.excerpt;
      const cost = run.request?.costUsd ?? null;
      if (!excerpt && cost === null) return;
      const updated: TranslationCard = {
        ...latest,
        segments: excerpt
          ? latest.segments.map((existing, index) =>
              index !== segment
                ? existing
                : { ...existing, hadithChoices: existing.hadithChoices?.map((option, at) => (at === pick ? { ...option, excerpt } : option)) },
            )
          : latest.segments,
        ...(cost !== null ? { costUsd: (latest.costUsd ?? 0) + cost } : {}),
      };
      upsert(updated);
      await storage.putCard(updated).catch(() => undefined);
    },
    [storage, upsert, blocks],
  );

  const setAllCollapsed = useCallback(
    async (collapsed: boolean, only?: TranslationCard[]) => {
      // As stored, not as shown (FOUND_ISSUES 137; `only` comes from the screen).
      const storedOf = (card: TranslationCard) => cards.find((existing) => existing.id === card.id) ?? card;
      const targets = (only ?? cards).map(storedOf).filter((card) => card.collapsed !== collapsed);
      if (targets.length === 0) return;

      const updated = targets.map((card) => ({ ...card, collapsed }));
      setCards((previous) =>
        previous.map((card) => {
          const match = updated.find((entry) => entry.id === card.id);
          return match ?? card;
        }),
      );
      for (const card of updated) await storage.putCard(card);
    },
    [cards, storage],
  );

  const addGlossaryTerm = useCallback(
    async (arabic: string) => {
      const english = window.prompt(`English rendering for "${arabic}":`, '');
      if (english === null || english.trim() === '') return;
      await storage.putGlossaryEntry({
        id: newId('gloss'),
        arabic,
        english: english.trim(),
        note: null,
        addedAt: Date.now(),
      });
      await refreshGlossary();
    },
    [storage, refreshGlossary],
  );

  return {
    cards: shownCards,
    streaming,
    busy,
    notice,
    setNotice,
    stats,
    translate,
    retranslate,
    isRetranslating,
    translateRest,
    remove,
    setCollapsed,
    setHadithPick,
    setAllCollapsed,
    addGlossaryTerm,
    isStale,
  };
}
