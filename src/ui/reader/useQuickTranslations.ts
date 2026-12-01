import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../app/AppContext';
import { reportNetworkFailure, reportNetworkSuccess } from '../../app/useOnline';
import { beginActivity } from '../../services/activity';
import { secrets } from '../../services/secrets';
import type { Block, Entity, ProviderId, QuickTranslation, TranslationCard } from '../../types';
import { TranslationError, type TranslationResult } from '../../translation/TranslationProvider';
import type { FallbackOutcome } from '../../translation/providers/fallback';
import { glossaryHashOf } from '../../translation/prompt';
import { QUICK_TRANSLATION_MODEL, QUICK_TRANSLATION_PROVIDER } from '../../translation/models';
import { translateOnCloud } from './cloudTranslation';
import {
  failedCard,
  isEntryCard,
  loadingCard,
  paragraphAnchor,
  passageFor,
  quickCacheKeyFor,
  samePassage,
  withoutStream,
} from './translationSteps';

// Lecture mode's quick translations: a tapped paragraph translated whole,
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
// The key is `quickCacheKeyFor` (translationSteps.ts): `cacheKeyFor`
// unchanged, with the quick provider and model in place of the profile's. So
// a card the reader made of the same paragraph on the same model is the same
// translation: it is shown for nothing and never copied (D8).

export interface UseQuickTranslationsInput {
  bookId: string;
  blocks: Block[];
  entities: Entity[];
  /** The translator's session totals, which quick requests share (D11). */
  countRequest: (providerId: ProviderId, result: Pick<TranslationResult, 'usage' | 'costUsd'>) => void;
}

export function useQuickTranslations({ bookId, blocks, entities, countRequest }: UseQuickTranslationsInput) {
  const { storage, http, activeProfile, glossary, settings } = useApp();
  const glossaryHash = glossaryHashOf(glossary);

  /** The book's quick rows as stored, plus any in flight (held in memory only). */
  const [rows, setRows] = useState<QuickTranslation[]>([]);
  /** Cards served in place of a quick translation, by block (D8). Not stored. */
  const [served, setServed] = useState<ReadonlyMap<string, TranslationCard>>(new Map());
  const [streaming, setStreaming] = useState<Record<string, string>>({});
  /** The paragraphs whose quick translation is open. In memory only (D4). */
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);
  /** The rows a Retry is running for, so a second tap waits for the first. */
  const [retrying, setRetrying] = useState<ReadonlySet<string>>(new Set());
  const rowsRef = useRef(rows);
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);

  useEffect(() => {
    let live = true;
    void storage
      .listQuickTranslations(bookId)
      .then((stored) => {
        if (live) setRows(stored);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [storage, bookId]);

  const keyFor = useCallback(
    (block: Block) => quickCacheKeyFor(block, activeProfile, glossaryHash),
    [activeProfile, glossaryHash],
  );

  const upsert = useCallback((row: QuickTranslation) => {
    setRows((previous) => {
      const index = previous.findIndex((existing) => existing.id === row.id);
      if (index === -1) return [...previous, row];
      const next = [...previous];
      next[index] = row;
      return next;
    });
  }, []);

  /**
   * What is shown under a paragraph: a row in flight for it first, then its
   * newest row under today's key, then a card served for it. A row under an
   * older key (the glossary or profile changed since) is not shown here — a
   * tap translates the paragraph afresh — and stays listed in the Quick tab.
   */
  const shownFor = useCallback(
    (block: Block): TranslationCard | undefined => {
      const key = keyFor(block);
      const mine = rows.filter((row) => row.startBlockId === block.id && row.cacheKey === key);
      const loading = mine.find((row) => row.status === 'loading');
      if (loading) return loading;
      const newest = [...mine].sort((a, b) => b.createdAt - a.createdAt)[0];
      return newest ?? served.get(block.id);
    },
    [keyFor, rows, served],
  );

  /**
   * After a success, what it supersedes: the failed row a Retry replaced, and
   * earlier failed rows of the paragraph with nothing paid on them — the rule
   * `dropSuperseded` keeps for cards. A failed row holding a raw reply or
   * billed usage stays until deleted by hand. Never throws: the new row is
   * already stored.
   */
  const dropSuperseded = useCallback(
    async (finished: QuickTranslation, replaced: QuickTranslation | undefined) => {
      const doomed = new Set<string>();
      if (replaced) doomed.add(replaced.id);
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
   * Translate one paragraph quickly. Resolves to what is now shown for it
   * (a stored row, a served card, a failed row), or null when nothing was
   * asked (no Gemini key).
   */
  const run = useCallback(
    async (
      block: Block,
      { force = false, replaces }: { force?: boolean; replaces?: QuickTranslation } = {},
    ): Promise<TranslationCard | null> => {
      // Always Gemini (D15): with no Gemini key nothing falls to the
      // profile's provider, which may be a paid one.
      const apiKey = secrets.getProviderKey(QUICK_TRANSLATION_PROVIDER);
      if (!apiKey) {
        setNotice('Lecture mode translates on Gemini. Add a Gemini API key in Settings to use it.');
        return null;
      }
      const anchor = paragraphAnchor(block);
      const cacheKey = keyFor(block);

      if (!force) {
        const cached = await storage.getQuickTranslationByCacheKey(cacheKey);
        if (cached) {
          upsert(cached);
          return cached;
        }
        // A card of the same paragraph on the same model and profile is the
        // same translation: shown, not copied (D8). An entry card holding a
        // block's key from before FOUND_ISSUES 26 is not (FOUND_ISSUES 53).
        const card = await storage.getCardByCacheKey(cacheKey);
        if (card && !isEntryCard(card, blocks)) {
          setServed((previous) => new Map(previous).set(block.id, card));
          return card;
        }
      }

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
          crossProvider: settings.crossProviderFallback,
          quran: {
            translationId: settings.quranTranslationId,
            translationName: settings.quranTranslationName,
          },
          http,
          storage,
          passage,
          replacesSegments: replaces?.segments ?? [],
          onChunk: (partial) => setStreaming((previous) => ({ ...previous, [loading.id]: partial })),
          onAnswered: (provided) => {
            answered = provided;
          },
        });
        await storage.putQuickTranslation(finished);
        upsert(finished);
        await dropSuperseded(finished, replaces);
        countRequest(outcome.providerId, outcome.result);
        for (const request of excerptRequests) countRequest(request.providerId, request);
        return finished;
      } catch (caught) {
        // The online signal learns from the outcome, as `translate`'s does.
        if (caught instanceof TranslationError) {
          if (caught.condition === 'unreachable' && !caught.answeredBy) reportNetworkFailure();
          else reportNetworkSuccess();
        }
        const failed: QuickTranslation = failedCard(loading, caught, answered);
        try {
          await storage.putQuickTranslation(failed);
        } catch {
          // Shown anyway; it is lost on reload, as a card would be.
        }
        upsert(failed);
        if (failed.usage) {
          countRequest(failed.providerId, { usage: failed.usage, costUsd: failed.costUsd ?? null });
        }
        return failed;
      } finally {
        endActivity();
        setStreaming((previous) => withoutStream(previous, loading));
      }
    },
    [
      activeProfile,
      blocks,
      bookId,
      countRequest,
      dropSuperseded,
      entities,
      glossary,
      glossaryHash,
      http,
      keyFor,
      settings.crossProviderFallback,
      settings.quranTranslationId,
      settings.quranTranslationName,
      storage,
      upsert,
    ],
  );

  /**
   * A tap on a paragraph: open its quick translation, translating it if
   * nothing is shown for it yet, or close it. A failed row is shown, not
   * retried: a retry spends a request and is the reader's call (Retry).
   */
  const toggle = useCallback(
    (block: Block) => {
      if (open.has(block.id)) {
        setOpen((was) => {
          const next = new Set(was);
          next.delete(block.id);
          return next;
        });
        return;
      }
      setOpen((was) => new Set(was).add(block.id));
      if (!shownFor(block)) void run(block);
    },
    [open, run, shownFor],
  );

  /** Retry a failed row: asked again, and on success it replaces the row. */
  const retry = useCallback(
    async (row: TranslationCard) => {
      const block = blocks.find((candidate) => candidate.id === row.startBlockId);
      if (!block || retrying.has(row.id)) return;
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
    [blocks, retrying, run],
  );

  /** The open paragraphs and what each shows, for the block list. */
  const inline = useMemo(() => {
    const byId = new Map(blocks.map((block) => [block.id, block]));
    const shown = new Map<string, InlineQuick>();
    for (const id of open) {
      const block = byId.get(id);
      const row = block ? shownFor(block) : undefined;
      if (!row) continue;
      shown.set(id, {
        row,
        streaming: streaming[row.id],
        retrying: retrying.has(row.id),
        servedFromCard: row.status === 'complete' && served.get(id)?.id === row.id,
      });
    }
    return shown;
  }, [blocks, open, retrying, served, shownFor, streaming]);

  return { rows, inline, notice, setNotice, toggle, retry, run, keyFor };
}

/** What one open paragraph shows under it. */
export interface InlineQuick {
  row: TranslationCard;
  streaming: string | undefined;
  retrying: boolean;
  /** A card of the same paragraph and model, shown in place (D8). */
  servedFromCard: boolean;
}
