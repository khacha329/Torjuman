import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../app/AppContext';
import { useSharedPair } from '../../app/sharedPair';
import { isOnlineNow, reportNetworkFailure, reportNetworkSuccess } from '../../app/useOnline';
import { beginActivity } from '../../services/activity';
import { secrets } from '../../services/secrets';
import type { Block, CloudProviderId, Entity, ProviderId, QuickTranslation, TranslationCard } from '../../types';
import { TranslationError, type TranslationResult } from '../../translation/TranslationProvider';
import type { FallbackOutcome } from '../../translation/providers/fallback';
import { glossaryHashOf } from '../../translation/prompt';
import { QUICK_TRANSLATION_MODEL, QUICK_TRANSLATION_PROVIDER } from '../../translation/models';
import { NOTHING_BILLED, translateOnCloud } from './cloudTranslation';
import { aheadBlocks, aheadCount, nothingToTranslate } from './translateAhead';
import { mayRequestVowels } from '../../translation/cardVowelling';
import {
  blockScriptureRanges,
  checkTashkil,
  requestTashkil,
  scriptureKept,
  tashkilAssemble,
  tashkilEligible,
  tashkilPieces,
  tashkilRequestTexts,
} from '../../translation/tashkil';
import {
  failedCard,
  isEntryCard,
  loadingCard,
  paragraphAnchor,
  passageFor,
  quickCacheKeyFor,
  samePassage,
  stoppedShorterThan,
} from './translationSteps';

// Reading mode's quick translations: a tapped paragraph translated whole,
// shown under it (docs/plans/lecture-mode.md, Design 1–3, 6, 10).
//
// The same pipeline as a card. `translateOnCloud` is the card's own cloud
// half, moved out of `translate` for this: the passage with its context, the
// profile's prompt and glossary, the fallback chain and the cross-provider
// switch, then the verses and ḥadīth replaced by their verified text or
// "translation unavailable", the verified excerpts and the glossary pass. Only
// the model asked (Gemini on its default model, QUICK_TRANSLATION_MODEL) and
// the store written (`quickTranslations`, not `cards`) differ, so a quick
// translation is a cheaper model, never a weaker rule.
//
// Like a card, a paid reply is never thrown away: a failure is stored as a
// failed row with whatever came back and the reason, shown under the
// paragraph with Retry, and a Retry that succeeds replaces it.
//
// A finished translation can be asked for again (Retranslate): a reply can be
// well-formed and still leave words out. The one there stays on screen and in
// the store until its replacement is stored, and a new one that failed, or
// stopped part-way where the old did not, never takes its place.
//
// The key is `quickCacheKeyFor` (translationSteps.ts): `cacheKeyFor`
// unchanged, with the quick provider and model in place of the profile's. So
// a card the reader made of the same paragraph on the same model is the same
// translation: it is shown for nothing and never copied (D8).
//
// Translate ahead (Design 7, D7): once a tapped paragraph's translation is
// there, the next `settings.translateAhead` paragraphs of its chapter
// (translateAhead.ts) are asked for in the background, and stored, not
// opened. One request ahead at a time, across runs too. Never while the app is
// offline, and never while a quick request is failing: the last one ended in a
// failure, until one succeeds. Every tap that opens a paragraph takes a run id
// at once, before its own request; a later opening tap, switching to Study
// (`stopAhead`) and leaving the book each invalidate it, so a run they
// overtake never starts, or stops before its next request (the one in flight
// finishes). Each paragraph is checked again just before it is asked for, and
// `run` never sends a second request for a key already in flight, so a
// paragraph the reader taps while it waits ahead is asked for once. Each
// request is counted in the session line like a tap's.
//
// In a shared matn and sharḥ (app/sharedPair.ts) the key, the profile and the
// glossary are the ones sealed in the file, and only those: with none in it
// nothing is translated, and the student's own key is never spent. Gemini
// alone, nothing ahead, and the harakāt always asked for (the owner's answers
// Q35 to Q37, docs/plans/share-updates.md). The rows are kept by the shared
// view's storage, under a key of their own (`SharedPair.keyFor`).

/**
 * The requests out now, by key, over every open of a book: one tapped just
 * before a note of the sharḥ was opened may still be out when Back opens the
 * matn again. That open shows and takes the same reply instead of paying for
 * another. `inFlightRef` cannot tell, being gone with the reader that sent it.
 */
const requestsOut = new Map<string, { loading: QuickTranslation; done: Promise<QuickTranslation> }>();

export interface UseQuickTranslationsInput {
  bookId: string;
  blocks: Block[];
  entities: Entity[];
  /**
   * The book's entities have loaded. Until then `entities` is empty whether
   * or not the book has any, and machine vowelling waits: it must know where
   * the verses and ḥadīth are before it sends anything (the step 8 review).
   */
  entitiesLoaded: boolean;
  /**
   * The book is read in Reading mode now. Machine vowelling asks for nothing
   * in Study: a paragraph opened in Reading mode whose translation arrives after a
   * switch to Study is not vowelled (the final review).
   */
  inReadingMode: boolean;
  /**
   * A tap asks for a translation. Not where the reader chose the sharḥ alone
   * (tapShows.ts): then nothing here sends a request.
   */
  translates: boolean;
  /**
   * The translator's session totals, which quick requests share (D11).
   * `requests` defaults to one; a quick translation counts its requests as
   * they are answered and then its result with none (FOUND_ISSUES 100).
   */
  countRequest: (
    providerId: ProviderId,
    result: Pick<TranslationResult, 'usage' | 'costUsd'>,
    requests?: number,
  ) => void;
  /**
   * Whether an open paragraph shows something with no translation, and so with
   * no key: its sharḥ's notes (docs/plans/matn-sharh.md, PR 6), or "Save
   * masʾala" (docs/plans/masala-cards.md, PR 2), which every paragraph of the
   * owner's own books has.
   */
  showsWithout: (block: Block) => boolean;
  /** The paragraph Back returned to, open again with what is stored for it. */
  reopened: string | undefined;
}

export function useQuickTranslations({ bookId, blocks, entities, entitiesLoaded, inReadingMode, translates, countRequest, showsWithout, reopened }: UseQuickTranslationsInput) {
  const { storage, http, settings, ...own } = useApp();
  const pair = useSharedPair();
  const activeProfile = pair?.reader?.profile ?? own.activeProfile;
  const glossary = pair?.reader?.glossary ?? own.glossary;
  /** The keys a translation may use, read when it is asked for. */
  const providerKeyFor = useCallback(
    (id: CloudProviderId): string => {
      if (!pair) return secrets.getProviderKey(id);
      return id === QUICK_TRANSLATION_PROVIDER ? (pair.reader?.geminiKey ?? '') : '';
    },
    [pair],
  );
  const noKey = pair
    ? 'This link was shared without translation.'
    : 'Reading mode translates on Gemini. Add a Gemini API key in Settings to use it.';
  const ahead = pair ? 0 : aheadCount(settings.translateAhead);
  const crossProvider = !pair && settings.crossProviderFallback;
  const glossaryHash = glossaryHashOf(glossary);

  /** The book's quick rows as stored, plus any in flight (held in memory only). */
  const [rows, setRows] = useState<QuickTranslation[]>([]);
  /**
   * Cards served in place of a quick translation, by the key they were found
   * under (D8), so a glossary or profile change, which changes the key, stops
   * serving one. Not stored.
   */
  const [served, setServed] = useState<ReadonlyMap<string, TranslationCard>>(new Map());
  /** The paragraphs whose quick translation is open. In memory only (D4). */
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(reopened === undefined ? [] : [reopened]));
  /**
   * The open paragraphs a tap opened while it shows the sharḥ alone. With translations
   * shown again, a stored one of theirs is not vowelled until they are tapped.
   */
  const sharhOnlyRef = useRef(new Set<string>(translates || reopened === undefined ? [] : [reopened]));
  const [notice, setNotice] = useState<string | null>(null);
  /** The rows a Retry is running for, so a second tap waits for the first. */
  const [retrying, setRetrying] = useState<ReadonlySet<string>>(new Set());
  /**
   * A vowelling asked for and not stored, by quick row id: in flight, or
   * discarded with its reason (failed, or not the paragraph's letters). In
   * memory only: a discarded vowelling is asked again after a reload, never
   * stored as text that might later be shown (D12).
   */
  const [vowelNotes, setVowelNotes] = useState<ReadonlyMap<string, VowelNote>>(new Map());
  const rowsRef = useRef(rows);
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);
  /** The last quick request ended in a failure: nothing ahead until one succeeds. */
  const failingRef = useRef(false);
  /**
   * The current run ahead's id: bumped by every tap that opens a paragraph,
   * by `stopAhead` and on leaving the book. A run whose id is no longer this
   * one does not start, or stops before its next request.
   */
  const aheadRunRef = useRef(0);
  /** The keys with a request out now, so none is asked for twice at once. */
  const inFlightRef = useRef(new Set<string>());
  /**
   * The keys with a row, kept as each row is set, not after a render as
   * `rowsRef` is: a run ahead reads it between awaits.
   */
  const rowKeysRef = useRef(new Set<string>());
  /** The run ahead's request out now, if any: the next one waits for it. */
  const lastAheadRef = useRef<Promise<unknown>>(Promise.resolve());
  // Leaving the book stops a run ahead too: its requests are for a book no
  // longer on screen.
  useEffect(
    () => () => {
      aheadRunRef.current++;
    },
    [],
  );

  useEffect(() => {
    let live = true;
    void storage
      .listQuickTranslations(bookId)
      .then((stored) => {
        if (!live) return;
        for (const row of stored) rowKeysRef.current.add(row.cacheKey);
        // A row already here is as new as the stored one, or newer: a request
        // out from before this open may have put it there.
        setRows((here) => [...stored.filter((row) => !here.some((own) => own.id === row.id)), ...here]);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [storage, bookId]);

  const keyFor = useCallback(
    (block: Block) => (pair ? pair.keyFor(block) : quickCacheKeyFor(block, activeProfile, glossaryHash)),
    [activeProfile, glossaryHash, pair],
  );

  const upsert = useCallback((row: QuickTranslation) => {
    rowKeysRef.current.add(row.cacheKey);
    setRows((previous) => {
      const index = previous.findIndex((existing) => existing.id === row.id);
      if (index === -1) return [...previous, row];
      const next = [...previous];
      next[index] = row;
      return next;
    });
  }, []);

  /**
   * What is shown under a paragraph, of its rows under today's key and a card
   * served under it: the newest translation (one that stopped part-way only
   * where there is no fuller one), then a row in flight, then the newest
   * failure. So a translation asked for again stays until the new one is
   * there, and stays if that fails. A row or card under an older key (the
   * glossary or profile changed since) is not shown here — a tap translates
   * the paragraph afresh — and the row stays listed in the Quick tab.
   */
  const rowsFor = useCallback(
    (block: Block): { shown: TranslationCard | undefined; mine: QuickTranslation[] } => {
      const key = keyFor(block);
      const mine = rows
        .filter((row) => row.startBlockId === block.id && row.cacheKey === key)
        .sort((a, b) => b.createdAt - a.createdAt);
      const card = served.get(key);
      const finished: TranslationCard[] = mine.filter((row) => row.status === 'complete');
      // After the rows: a card is what a paragraph with no row of its own shows.
      if (card) finished.push(card);
      let shown = finished[0];
      for (const other of finished) if (stoppedShorterThan(shown, other)) shown = other;
      return { shown: shown ?? mine.find((row) => row.status === 'loading') ?? mine[0], mine };
    },
    [keyFor, rows, served],
  );
  const shownFor = useCallback((block: Block) => rowsFor(block).shown, [rowsFor]);

  /**
   * After a success, what it supersedes — the rule `dropSuperseded` keeps for
   * cards: the failed row a Retry replaced, and the rows that one was itself
   * meant to replace (`replacesCardIds`, FOUND_ISSUES 57.2: a Retry that fails
   * and a later one that succeeds leave one row); and earlier failed rows of
   * the paragraph with nothing paid on them. Any other failed row holding a
   * raw reply or billed usage stays until it is deleted by hand. So does a
   * translation that the new one, stopped part-way, says less than. Never
   * throws: the new row is already stored.
   */
  const dropSuperseded = useCallback(
    async (finished: QuickTranslation, replaced: QuickTranslation | undefined) => {
      const doomed = new Set<string>();
      if (replaced) {
        doomed.add(replaced.id);
        for (const id of replaced.replacesCardIds ?? []) doomed.add(id);
      }
      for (const row of rowsRef.current) {
        if (
          row.status === 'error' &&
          samePassage(row, finished) &&
          !(row.rawResponse && row.rawResponse.trim() !== '') &&
          !row.usage
        ) {
          doomed.add(row.id);
        }
      }
      doomed.delete(finished.id);
      for (const row of rowsRef.current) {
        if (row.status !== 'complete') continue;
        if (stoppedShorterThan(finished, row)) doomed.delete(row.id);
        // A part kept beside a whole translation: the new one is whole too.
        else if (row.partial && !finished.partial && row.cacheKey === finished.cacheKey) doomed.add(row.id);
      }
      if (doomed.size === 0) return;
      try {
        for (const id of doomed) await storage.deleteQuickTranslation(id);
        setRows((previous) => previous.filter((row) => !doomed.has(row.id)));
      } catch {
        // The rows stay, which loses nothing.
      }
    },
    [storage],
  );

  /**
   * Show a request sent before this open, and take its answer. What the answer
   * replaced has left the store, not this open's rows: they are read again.
   */
  const joinRequest = useCallback(
    async ({ loading, done }: { loading: QuickTranslation; done: Promise<QuickTranslation> }) => {
      upsert(loading);
      const answer = await done;
      upsert(answer);
      try {
        const stored = new Set((await storage.listQuickTranslations(bookId)).map((row) => row.id));
        setRows((here) =>
          here.filter((row) => row.cacheKey !== answer.cacheKey || row.id === answer.id || row.status === 'loading' || stored.has(row.id)),
        );
      } catch {
        // A row too many in the Quick tab until the book is opened again.
      }
      return answer;
    },
    [bookId, storage, upsert],
  );

  /**
   * Translate one paragraph quickly. Resolves to what is now shown for it
   * (a stored row, a served card, a failed row), or null when nothing was
   * asked: no Gemini key (`toggle` checks first, so only a Retry or a run
   * ahead whose key has since been removed lands here), or a request for the
   * same key already out (its loading row is what is shown). `storedOnly`
   * asks for nothing: what is stored, or a request already out.
   */
  const run = useCallback(
    async (
      block: Block,
      { force = false, replaces, storedOnly = false }: { force?: boolean; replaces?: QuickTranslation; storedOnly?: boolean } = {},
    ): Promise<TranslationCard | null> => {
      // Always Gemini (D15): with no Gemini key nothing falls to the
      // profile's provider, which may be a paid one.
      const apiKey = providerKeyFor(QUICK_TRANSLATION_PROVIDER);
      if (!apiKey && !storedOnly) {
        setNotice(noKey);
        return null;
      }
      const anchor = paragraphAnchor(block);
      const cacheKey = keyFor(block);
      // Taken before the reads below: one that ends during them is still joined.
      const before = requestsOut.get(cacheKey);

      if (!force) {
        const cached = await storage.getQuickTranslationByCacheKey(cacheKey);
        if (cached) {
          upsert(cached);
          if (before) void joinRequest(before);
          return cached;
        }
        // A card of the same paragraph on the same model and profile is the
        // same translation: shown, not copied (D8). An entry card holding a
        // block's key from before FOUND_ISSUES 26 is not (FOUND_ISSUES 53).
        const card = await storage.getCardByCacheKey(cacheKey);
        if (card && !isEntryCard(card, blocks)) {
          setServed((previous) => new Map(previous).set(cacheKey, card));
          if (before) void joinRequest(before);
          return card;
        }
      }
      // Checked after the awaits above, and taken (just before the `try` whose
      // `finally` gives it back) before the next one: a tap and a run ahead
      // reaching the same paragraph send one request.
      if (inFlightRef.current.has(cacheKey)) return null;
      const out = requestsOut.get(cacheKey) ?? before;
      if (out) return joinRequest(out);
      if (storedOnly || !apiKey) return null;

      // The harakāt are the paragraph's, not the translation's: one asked for
      // again keeps them, or their discard, and sends no second request.
      const replacedRows = replaces && rowsRef.current.filter((row) => row.id === replaces.id || replaces.replacesCardIds?.includes(row.id));
      const vowelling = replacedRows?.find((row) => row.vowelling)?.vowelling;

      const passage = passageFor(blocks, entities, anchor);
      const loading: QuickTranslation = loadingCard({
        bookId,
        anchor,
        activeProfile,
        glossaryHash,
        useProviderId: QUICK_TRANSLATION_PROVIDER,
        useModel: QUICK_TRANSLATION_MODEL,
        cacheKey,
        standalone: false,
      });
      upsert(loading);
      setNotice(null);
      // Held app-wide, as a card's is: the update prompt waits rather than
      // reloading the page over a request being paid for.
      const endActivity = beginActivity();
      let answered: FallbackOutcome | null = null;
      inFlightRef.current.add(cacheKey);
      let answer: (row: QuickTranslation) => void = () => undefined;
      requestsOut.set(cacheKey, { loading, done: new Promise((resolve) => { answer = resolve; }) });

      try {
        const { finished, outcome, excerptRequests } = await translateOnCloud({
          anchor,
          standalone: false,
          card: loading,
          blocks,
          bookId,
          activeProfile,
          glossary,
          useProviderId: QUICK_TRANSLATION_PROVIDER,
          useModel: QUICK_TRANSLATION_MODEL,
          apiKey,
          providerKeyFor,
          crossProvider,
          quran: {
            translationId: settings.quranTranslationId,
            translationName: settings.quranTranslationName,
          },
          http,
          storage,
          passage,
          // Empty and not absent where the link has none: then too nothing is searched.
          ...(pair ? { sealedHadith: pair.hadithOf(bookId) ?? { entries: [], quotations: [], unsure: [], marks: {} } } : {}),
          replacesSegments: replaces?.segments ?? [],
          // Nothing of the reply is shown until it is a translation: the
          // stream is the model's raw JSON, its own wording of a verse or a
          // ḥadīth included, which the finished view never shows (the step 5
          // review). The paragraph says "Translating…" until then.
          onChunk: () => undefined,
          // Each request as it is answered, retries and fallback models
          // included, as a card's are (FOUND_ISSUES 100).
          onRequest: (sentTo) => countRequest(sentTo, NOTHING_BILLED),
          onAnswered: (provided) => {
            answered = provided;
          },
        });
        const row: QuickTranslation = vowelling ? { ...finished, vowelling } : finished;
        if (pair && row.partial) row.partial = { ...row.partial, message: 'Gemini stopped before its end.' };
        await storage.putQuickTranslation(row);
        setVowelNotes((was) => {
          const note = replacedRows?.map((old) => was.get(old.id)).find((found) => found?.kind === 'discarded');
          return note ? new Map(was).set(row.id, note) : was;
        });
        upsert(row);
        // Never throws. Before the answer, so a reader waiting for it reads
        // the store without what was replaced.
        await dropSuperseded(row, replaces);
        answer(row);
        countRequest(outcome.providerId, outcome.result, 0);
        for (const request of excerptRequests) countRequest(request.providerId, request);
        failingRef.current = false;
        return row;
      } catch (caught) {
        // The online signal learns from the outcome, as `translate`'s does.
        if (caught instanceof TranslationError) {
          if (caught.condition === 'unreachable' && !caught.answeredBy) reportNetworkFailure();
          else reportNetworkSuccess();
        }
        const failedOnly: QuickTranslation = failedCard(loading, caught, answered);
        if (pair) failedOnly.error = sharedFailure(caught);
        // A failed Retry remembers what it was meant to replace, so its own
        // successful Retry replaces that too (FOUND_ISSUES 57.2, as for cards).
        const failed: QuickTranslation = replaces
          ? { ...failedOnly, replacesCardIds: [replaces.id, ...(replaces.replacesCardIds ?? [])] }
          : failedOnly;
        try {
          await storage.putQuickTranslation(failed);
        } catch {
          // Shown anyway; it is lost on reload, as a card would be.
        }
        upsert(failed);
        answer(failed);
        if (failed.usage) {
          countRequest(failed.providerId, { usage: failed.usage, costUsd: failed.costUsd ?? null }, 0);
        }
        failingRef.current = true;
        return failed;
      } finally {
        inFlightRef.current.delete(cacheKey);
        requestsOut.delete(cacheKey);
        endActivity();
      }
    },
    [
      activeProfile,
      blocks,
      bookId,
      countRequest,
      crossProvider,
      dropSuperseded,
      entities,
      glossary,
      glossaryHash,
      http,
      joinRequest,
      keyFor,
      noKey,
      pair,
      providerKeyFor,
      settings.quranTranslationId,
      settings.quranTranslationName,
      storage,
      upsert,
    ],
  );

  const runRef = useRef(run);
  runRef.current = run;
  const keyForRef = useRef(keyFor);
  keyForRef.current = keyFor;

  // Asks for nothing: Back is not a tap, so it spends nothing. Nor on machine
  // vowelling, until the paragraph is tapped again: a vowelling discarded, or
  // still out, before the note was opened is not known to this open.
  const unvowelledRef = useRef(reopened);
  const reopenedRef = useRef(false);
  useEffect(() => {
    const block = reopenedRef.current ? undefined : blocks.find((candidate) => candidate.id === reopened);
    if (!block) return;
    reopenedRef.current = true;
    void runRef.current(block, { storedOnly: true });
  }, [blocks, reopened]);

  const servedRef = useRef(served);
  servedRef.current = served;

  /**
   * Translate ahead of `from`, as run `runId`: the paragraphs translateAhead.ts
   * names, one request at a time. A paragraph with any row under today's key
   * — translated, failed (a failure is the reader's to retry, not the
   * background's) — or a request out for it, or a card served for it, is
   * passed over, checked again just before each request.
   */
  const translateAheadOf = useCallback(
    async (from: Block, runId: number) => {
      if (ahead === 0) return;
      const done = (block: Block) => {
        const key = keyForRef.current(block);
        return rowKeysRef.current.has(key) || inFlightRef.current.has(key) || servedRef.current.has(key);
      };
      const stopped = () =>
        aheadRunRef.current !== runId ||
        !isOnlineNow() ||
        failingRef.current ||
        // A key removed since the tap: nothing to ask with, and no notice
        // from the background.
        !providerKeyFor(QUICK_TRANSLATION_PROVIDER);
      for (const block of aheadBlocks(blocks, from.id, ahead, done)) {
        // One request ahead at a time, whichever run sent the last one.
        await lastAheadRef.current.catch(() => undefined);
        if (stopped()) return;
        if (done(block)) continue;
        const request = runRef.current(block);
        lastAheadRef.current = request;
        await request;
      }
    },
    [ahead, blocks, providerKeyFor],
  );

  /**
   * A tap on a paragraph: open its quick translation, translating it if
   * nothing is shown for it yet, or close it. A failed row is shown, not
   * retried: a retry spends a request and is the reader's call (Retry). With
   * no Gemini key the notice says so, and the paragraph opens only if it has
   * something else to show (`showsWithout`): a heading does not, and an open
   * paragraph showing nothing would take the next tap to close. Once
   * what it shows is a translation, the paragraphs after it are translated
   * ahead; after a failure, nothing is. A block with no words opens nothing.
   * Where a tap shows the sharḥ alone it asks for nothing. The choice can
   * change with paragraphs open, so one that is open and shows nothing, or
   * only its sharḥ where a tap translates, is opened by the tap, not closed.
   */
  const toggle = useCallback(
    (block: Block) => {
      if (nothingToTranslate(block)) return;
      if (unvowelledRef.current === block.id) unvowelledRef.current = undefined;
      const close = () =>
        setOpen((was) => {
          const next = new Set(was);
          next.delete(block.id);
          return next;
        });
      sharhOnlyRef.current.delete(block.id);
      if (!translates) {
        if (!showsWithout(block)) setNotice('The sharh has no notes on this.');
        else if (open.has(block.id)) close();
        else {
          sharhOnlyRef.current.add(block.id);
          setOpen((was) => new Set(was).add(block.id));
        }
        return;
      }
      const shown = shownFor(block);
      const isOpen = open.has(block.id) && (shown !== undefined || showsWithout(block));
      const hasKey = providerKeyFor(QUICK_TRANSLATION_PROVIDER) !== '';
      if (!isOpen && !shown && !hasKey) {
        setNotice(noKey);
        if (showsWithout(block)) setOpen((was) => new Set(was).add(block.id));
        return;
      }
      if (isOpen && (shown || !hasKey)) {
        close();
        return;
      }
      setOpen((was) => new Set(was).add(block.id));
      // The run ahead's id is taken now, before this paragraph's own request:
      // a mode switch, leaving the book or another tap while that request is
      // out means no run ahead starts from it.
      const runId = ++aheadRunRef.current;
      if (shown) {
        // A card asked for again whose replacement failed or stopped part-way:
        // after a reload only that row is known, and the card is looked up.
        if (shown.partial || (shown.status === 'error' && shown.replacesCardIds)) {
          const key = keyFor(block);
          void storage
            .getCardByCacheKey(key)
            .then((card) => {
              if (card && !isEntryCard(card, blocks)) setServed((was) => new Map(was).set(key, card));
            })
            .catch(() => undefined);
        }
        if (shown.status === 'complete') void translateAheadOf(block, runId);
        return;
      }
      void run(block).then((result) => {
        if (result?.status === 'complete') void translateAheadOf(block, runId);
      });
    },
    [blocks, keyFor, noKey, open, providerKeyFor, run, shownFor, showsWithout, storage, translateAheadOf, translates],
  );

  /**
   * Retry a failed row, or Retranslate a finished one: asked again, and on
   * success the new row replaces it. One request a paragraph: a second tap
   * before the screen has changed finds the first one's key in flight.
   */
  const retry = useCallback(
    async (row: TranslationCard) => {
      const block = blocks.find((candidate) => candidate.id === row.startBlockId);
      if (!block || retrying.has(row.id) || inFlightRef.current.has(keyFor(block))) return;
      setRetrying((was) => new Set(was).add(row.id));
      try {
        await run(block, { force: true, replaces: row });
      } finally {
        setRetrying((was) => {
          const next = new Set(was);
          next.delete(row.id);
          return next;
        });
      }
    },
    [blocks, keyFor, retrying, run],
  );

  // ---------------------------------------------------------- machine vowelling

  // New vowelling is asked for only with Experimental features, Machine
  // vowelling and Show vowelling all on (mayRequestVowels); a stored one is
  // shown whenever Show vowelling is (docs/plans/reading-vowels.md D8).
  const vowellingOn = pair ? settings.showVowelling : mayRequestVowels(settings);
  const vowellingShown = settings.showVowelling;
  const vowelingRef = useRef(new Set<string>());

  /**
   * The verses and ḥadīth in `block`, as offsets in its text: what machine
   * vowelling leaves as printed. The reader's marked ones — an entity that
   * starts or ends in another block covers this one from or to its edge — and
   * the verse text and quoted prophetic speech the book's markup prints
   * (`spans` of kind 'quran' and 'quote'), so a verse the detector did not
   * resolve is not sent either.
   */
  const scriptureIn = useCallback(
    // Moved to tashkil.ts unchanged, so a card's vowelling cuts its prose the
    // same way (docs/plans/reading-vowels.md D5).
    (block: Block) => blockScriptureRanges(block, new Map(blocks.map((entry) => [entry.id, entry.order])), entities),
    [blocks, entities],
  );

  /**
   * Whether a stored vowelling may be shown for `block` as it is now: its
   * letters are still the paragraph's own, and each verse and ḥadīth in the
   * paragraph is still in it exactly as printed.
   */
  const vowellingShows = useCallback(
    (text: string, block: Block) =>
      checkTashkil(block.text, text).ok && scriptureKept(text, tashkilPieces(block.text, scriptureIn(block))),
    [scriptureIn],
  );

  /**
   * Vowel an open paragraph's quick translation row, once: only a complete
   * row of a block that is not scripture, with no vowelling that still checks
   * against the paragraph, and only with a Gemini key. The prose is sent; the
   * result is accepted only by `checkTashkil`, then stored on the row.
   */
  const vowel = useCallback(
    async (row: QuickTranslation, block: Block) => {
      if (!vowellingOn || !entitiesLoaded || !tashkilEligible(block.type) || row.status !== 'complete') return;
      if (row.vowelling && vowellingShows(row.vowelling.text, block)) return;
      if (vowelingRef.current.has(row.id) || vowelNotes.has(row.id)) return;
      const apiKey = providerKeyFor(QUICK_TRANSLATION_PROVIDER);
      if (!apiKey) return;
      const pieces = tashkilPieces(block.text, scriptureIn(block));
      const texts = tashkilRequestTexts(pieces);
      // All scripture, or empty: nothing to vowel.
      if (texts.length === 0) return;

      vowelingRef.current.add(row.id);
      setVowelNotes((was) => new Map(was).set(row.id, { kind: 'pending' }));
      const endActivity = beginActivity();
      const discard = (reason: string) =>
        setVowelNotes((was) => new Map(was).set(row.id, { kind: 'discarded', reason }));
      try {
        const result = await requestTashkil({ apiKey, texts });
        countRequest(QUICK_TRANSLATION_PROVIDER, { usage: result.usage, costUsd: null });
        const vowelled = tashkilAssemble(pieces, result.texts);
        if (vowelled === null) {
          discard('the model gave back a different number of pieces');
          return;
        }
        const check = checkTashkil(block.text, vowelled);
        if (!check.ok) {
          discard(check.reason);
          return;
        }
        // The row as it is now, which a Retry or a delete may have changed.
        const latest = rowsRef.current.find((existing) => existing.id === row.id);
        if (!latest || latest.status !== 'complete') return;
        const next: QuickTranslation = {
          ...latest,
          vowelling: { text: vowelled, model: result.model, createdAt: Date.now() },
        };
        await storage.putQuickTranslation(next);
        upsert(next);
        setVowelNotes((was) => {
          const map = new Map(was);
          map.delete(row.id);
          return map;
        });
      } catch (caught) {
        // A stopped reply Gemini billed is counted, as a failed card's is.
        if (caught instanceof TranslationError && caught.usage) {
          countRequest(QUICK_TRANSLATION_PROVIDER, { usage: caught.usage, costUsd: null });
        }
        discard(!pair && caught instanceof Error ? caught.message.replace(/\.\s*$/, '') : 'the request failed');
      } finally {
        vowelingRef.current.delete(row.id);
        endActivity();
      }
    },
    [countRequest, entitiesLoaded, pair, providerKeyFor, scriptureIn, storage, upsert, vowelNotes, vowellingOn, vowellingShows],
  );

  // An open paragraph whose quick translation is complete is vowelled, while
  // the switch is on: when it opens, when its translation arrives, or when the
  // switch is turned on with it open. Never one only translated ahead.
  useEffect(() => {
    if (!vowellingOn || !inReadingMode || !translates) return;
    for (const id of open) {
      if (id === unvowelledRef.current || sharhOnlyRef.current.has(id)) continue;
      const block = blocks.find((candidate) => candidate.id === id);
      const row = block ? shownFor(block) : undefined;
      // A served card is not a quick row: Reading mode vowels quick rows only
      // (D8, D12); a card has its own Vowels (docs/plans/reading-vowels.md).
      const quickRow = row ? rows.find((existing) => existing.id === row.id) : undefined;
      if (block && quickRow) void vowel(quickRow, block);
    }
  }, [blocks, inReadingMode, open, rows, shownFor, translates, vowel, vowellingOn]);

  /** The open paragraphs and what each shows, for the block list. */
  const inline = useMemo(() => {
    const byId = new Map(blocks.map((block) => [block.id, block]));
    const shown = new Map<string, InlineQuick>();
    for (const id of open) {
      const block = byId.get(id);
      if (!block) continue;
      const { shown: row, mine } = rowsFor(block);
      if (!row) continue;
      const again =
        row.status !== 'complete'
          ? undefined
          : (mine.find((other) => other.status === 'loading') ??
            mine.find((other) => other.status === 'error' && other.replacesCardIds?.includes(row.id)) ??
            mine.find((other) => other.createdAt > row.createdAt && stoppedShorterThan(other, row)));
      // What the paragraph shows of its vowelling: a stored one only if it
      // still checks against the paragraph's text as it is now.
      const quickRow = rows.find((existing) => existing.id === row.id);
      let vowelling: InlineQuick['vowelling'];
      if (vowellingShown && tashkilEligible(block.type) && quickRow) {
        const note = vowelNotes.get(quickRow.id);
        if (quickRow.vowelling && vowellingShows(quickRow.vowelling.text, block)) {
          vowelling = { kind: 'shown', text: quickRow.vowelling.text, model: quickRow.vowelling.model };
        } else if (note) {
          vowelling = note;
        }
      }
      shown.set(id, {
        row,
        retrying: retrying.has(row.id),
        servedFromCard: [...served.values()].some((card) => card.id === row.id),
        ...(vowelling ? { vowelling } : {}),
        ...(again ? { again } : {}),
      });
    }
    return shown;
  }, [blocks, open, retrying, rows, rowsFor, served, vowelNotes, vowellingShown, vowellingShows]);

  /** A quick row is stale when today's key for its paragraph is another. */
  const isStale = useCallback(
    (row: TranslationCard) => {
      const block = blocks.find((candidate) => candidate.id === row.startBlockId);
      return block ? row.cacheKey !== keyFor(block) : false;
    },
    [blocks, keyFor],
  );

  /**
   * The Quick tab's Delete: the row goes from the store and the screen. The
   * only way a failed row holding a paid reply leaves (as a card's Delete is),
   * so it is the reader's act, never the background's.
   */
  const remove = useCallback(
    async (row: TranslationCard) => {
      await storage.deleteQuickTranslation(row.id);
      setRows((previous) => {
        const next = previous.filter((existing) => existing.id !== row.id);
        rowKeysRef.current = new Set(next.map((existing) => existing.cacheKey));
        return next;
      });
      // Its paragraph closes if this was what it showed and no other row
      // under the same key is left: open, it would show nothing, and the next
      // tap would only close it. A stale row's delete leaves the paragraph as
      // it is (it shows today's row).
      const shownHere = !isStale(row) && !rowsRef.current.some((existing) => existing.id !== row.id && existing.cacheKey === row.cacheKey);
      if (shownHere) {
        setOpen((was) => {
          if (!was.has(row.startBlockId)) return was;
          const next = new Set(was);
          next.delete(row.startBlockId);
          return next;
        });
      }
    },
    [isStale, storage],
  );

  /** Stop a run ahead before its next request (switching to Study, or to the sharḥ alone). */
  const stopAhead = useCallback(() => {
    aheadRunRef.current++;
  }, []);

  return { rows, open, inline, notice, setNotice, toggle, retry, run, keyFor, stopAhead, isStale, remove };
}

/**
 * A failure as a student reads it, who has no key and no Settings to open (the
 * owner's answer Q43, docs/plans/share-updates.md).
 */
function sharedFailure(caught: unknown): string {
  const kind = caught instanceof TranslationError ? caught.kind : null;
  if (kind === 'auth') return 'The key these books were shared with was refused. Whoever sent you the link can update it.';
  if (kind === 'rate-limit') return 'Too many requests on the shared key just now. Try again in a minute.';
  return 'Gemini could not translate this paragraph just now. Tap Retry to ask again.';
}

/** Machine vowelling asked for and not shown: in flight, or discarded and why. */
type VowelNote = { kind: 'pending' } | { kind: 'discarded'; reason: string };

/** What one open paragraph shows under it. */
export interface InlineQuick {
  row: TranslationCard;
  retrying: boolean;
  /** A card of the same paragraph and model, shown in place (D8). */
  servedFromCard: boolean;
  /**
   * The finished translation shown was asked for again, and this is the newer
   * request: still out, failed, or stopped part-way and so not in its place.
   */
  again?: QuickTranslation;
  /**
   * Machine vowelling, while Show vowelling is on and the paragraph is not
   * scripture: the vowelled paragraph, or that it is being asked for, or why
   * it was discarded.
   */
  vowelling?: { kind: 'shown'; text: string; model: string } | VowelNote;
}
