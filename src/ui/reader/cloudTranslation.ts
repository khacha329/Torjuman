import type { Block, CloudProviderId, GlossaryEntry, TranslationCard, TranslationProfile } from '../../types';
import type { HttpClient } from '../../platform/http/HttpClient';
import type { StorageAdapter } from '../../platform/storage/StorageAdapter';
import { secrets } from '../../services/secrets';
import { coverageOf } from '../../translation/coverage';
import { withoutAddedGlosses } from '../../translation/parseSegments';
import { reportNetworkSuccess } from '../../app/useOnline';
import { translateWithFallback, type FallbackOutcome } from '../../translation/providers/fallback';
import type { TranslationResult } from '../../translation/TranslationProvider';
import { arabicForCoverage, enrichSegments } from '../../retrieval/enrich';
import { hadithResourceFor } from '../../retrieval/hadithJson';
import { excerptProviderFor, withHadithExcerpts } from '../../translation/hadithExcerpt';
import { sealedHadithLookup, type SealedHadith } from '../../retrieval/sealedHadith';
import { hadithScopeFor } from '../../quran/hadithScope';
import type { SelectionAnchor } from './selection';
import {
  hadithInPassage,
  translationRequestFor,
  withGlossaryPass,
  type passageFor,
} from './translationSteps';

// The cloud half of one translation: the provider's answer (through the
// fallback chain), then everything the app does to it before it is a card —
// the verses and ḥadīth filled in from their sources, coverage, the verified
// excerpts, the glossary pass. Moved verbatim from `translate` in
// useTranslator.ts (lecture mode, step 1: docs/plans/lecture-mode.md, Design 1)
// so that a card and a Reading mode quick translation go through the same
// steps and differ only in the model asked and the store written: a quick
// translation is a cheaper model, not a weaker rule. The caller keeps the key
// check, the cache, the loading card, the store, the clean-up, the session
// totals and the failed card, each in its own order.

export interface CloudTranslationInput {
  anchor: Pick<
    SelectionAnchor,
    'startBlockId' | 'startOffset' | 'endBlockId' | 'endOffset' | 'sourceText'
  >;
  standalone: boolean;
  /** The loading card the finished one is built from. */
  card: TranslationCard;
  blocks: Block[];
  bookId: string;
  activeProfile: TranslationProfile;
  glossary: GlossaryEntry[];
  useProviderId: CloudProviderId;
  useModel: string;
  apiKey: string;
  /**
   * The saved key of any other provider this translation may turn to: the
   * fallback chain's and the excerpts'. Passed in, not read here, so that a
   * student reading a shared book translates on the key sealed in the share and
   * never on one of their own (docs/plans/share-matn-sharh.md).
   */
  providerKeyFor: (id: CloudProviderId) => string;
  crossProvider: boolean;
  quran: { translationId: number; translationName: string };
  http: HttpClient;
  storage: StorageAdapter;
  passage: ReturnType<typeof passageFor>;
  /** In a shared matn and sharḥ, the ḥadīth of this book (`SharedPair.hadithOf`): nothing else is searched. */
  sealedHadith?: SealedHadith;
  /** The segments of the card a retranslation replaces, for its excerpts. */
  replacesSegments: TranslationCard['segments'];
  onChunk: (partial: string) => void;
  /**
   * Each HTTP request the translation sent, as it is answered, under the
   * provider it went to: retries and every model the fallback asked included
   * (FOUND_ISSUES 100). The caller counts requests here, not one per
   * translation, and only the usage and cost from the outcome.
   */
  onRequest: (providerId: CloudProviderId) => void;
  /**
   * The provider's answer, as soon as there is one: if enrichment or storing
   * the card then fails, the caller's failed card keeps that paid reply
   * (FOUND_ISSUES 55).
   */
  onAnswered: (outcome: FallbackOutcome) => void;
}

/**
 * What a request counted as it is answered adds to the session totals
 * besides itself: nothing yet. Its usage and cost come with the result
 * (FOUND_ISSUES 100).
 */
export const NOTHING_BILLED: Pick<TranslationResult, 'usage' | 'costUsd'> = {
  usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
  costUsd: null,
};

export interface CloudTranslationOutput {
  finished: TranslationCard;
  outcome: FallbackOutcome;
  /** The verified excerpts' own requests, each counted under its provider. */
  excerptRequests: Awaited<ReturnType<typeof withHadithExcerpts>>['requests'];
}

export async function translateOnCloud({
  anchor,
  standalone,
  card,
  blocks,
  bookId,
  activeProfile,
  glossary,
  useProviderId,
  useModel,
  apiKey,
  providerKeyFor,
  crossProvider,
  quran,
  http,
  storage,
  passage,
  sealedHadith,
  replacesSegments,
  onChunk,
  onRequest,
  onAnswered,
}: CloudTranslationInput): Promise<CloudTranslationOutput> {
  const { selected, before, after, known } = passage;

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
    keyFor: (id) => (id === useProviderId ? apiKey : providerKeyFor(id)),
    crossProvider,
    onChunk,
    onRequest,
  });
  onAnswered(outcome);
  reportNetworkSuccess();
  const result = {
    ...outcome.result,
    segments: withoutAddedGlosses(outcome.result.segments, anchor.sourceText),
  };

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
    quran,
    sunnahApiKey: sealedHadith ? '' : secrets.getSunnahKey(),
    ...(sealedHadith ? { sealedHadith: sealedHadithLookup(sealedHadith) } : {}),
    // The selection's text and the verses detected in it, so each
    // verse segment is given the verse under its own words
    // (FOUND_ISSUES 119).
    sourceText: anchor.sourceText,
    knownVerses: known.verses,
    hadithScope,
    // The numbered ḥadīth the passage holds or comments on, where a
    // short quotation nothing else identified is looked for
    // (FOUND_ISSUES 136). None for a passage translated on its own.
    knownHadith: standalone || sealedHadith
      ? []
      : hadithInPassage(
          blocks,
          anchor,
          hadithScope,
          // The scope's import numbering (sunnah-dump plan step 5); a failed read is a hadith-json import's answer.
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
        { anthropic: providerKeyFor('anthropic'), gemini: providerKeyFor('gemini') },
        { providerId: outcome.providerId, model: outcome.model },
      ),
      replacesSegments,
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
    // A reply that stopped part-way says so below, with where to go on from.
    ...(coverage.skipped && !result.incomplete ? { skipped: coverage.skipped } : {}),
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

  return { finished, outcome, excerptRequests: excerpts.requests };
}
