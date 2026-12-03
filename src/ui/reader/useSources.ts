import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../app/AppContext';
import { secrets } from '../../services/secrets';
import { newId } from '../../lib/id';
import type {
  Block,
  LibrarySourceId,
  ProviderId,
  ResearchCard,
  ResearchProfile,
  SourcesCard,
  SourcesExplanation,
  TranslationCard,
} from '../../types';
import { TranslationError, type TranslationResult } from '../../translation/TranslationProvider';
import { explainQuotes, EXPLAIN_PROVIDER_ID, explainModelFor } from '../../translation/explain';
import { suggestTerms, translateQuote } from '../../translation/sources';
import { cutPassage } from '../../translation/offline/passageCut';
import { costOf, SOURCES_PROVIDER_ID } from '../../translation/models';
import { enrichSegments } from '../../retrieval/enrich';
import type { LibrarySource } from '../../retrieval/library/LibrarySource';
import { OwnBooksSource, authorName } from '../../retrieval/library/ownBooks';
import { ShamelaMcpSource } from '../../retrieval/library/shamelaMcp';
import { TurathSource } from '../../retrieval/library/turath';
import { findPrintedCitations } from '../../retrieval/library/printedCitation';
import { gatherSources } from '../../retrieval/library/research';
import { queryFromSelection, quotesFromPages, settleInterrupted, termsFromQuery } from '../../retrieval/library/sourceQuotes';
import { activeResearchProfile } from '../../retrieval/library/researchProfiles';
import { isOnlineNow } from '../../app/useOnline';
import type { SelectionAnchor } from './selection';
import { NOTHING_BILLED } from './cloudTranslation';

// Sources and Explain, answered into one card (the owner's order "Split
// Explain into a free Sources and a paid Explain", 2026-12-02).
//
// "Sources" on the selection rail makes a draft card holding the search box,
// prefilled from the selection; nothing is searched until the user confirms.
// The search is free: the user's own books, then the active research
// profile's library sources in its order, and quotes the app slices from the
// pages they return (retrieval/library/). On top of that, and only when the
// user taps for it: "Suggest terms" and a quote's "Translate" on Gemini
// Flash-Lite, and "Explain" on Claude, which reads the card's quotes and is
// labelled as its reading. The card never modifies the translation it hangs
// from, and deleting it leaves that translation untouched.
//
// The Explain cards made before this are in the same store and the same
// list: shown as they were, collapsible and deletable, never re-run.

type SourcesAnchor = Pick<SelectionAnchor, 'startBlockId' | 'startOffset' | 'endBlockId' | 'endOffset' | 'sourceText'>;

/** When the search finds nothing at all: what could be added. */
const NOTHING_FOUND_OFFLINE =
  'Nothing in your library holds these phrases, and turath.io and Shamela are unavailable offline. ' +
  'Importing a commentary — Fatḥ al-Bārī, or an-Nawawī’s Sharḥ Ṣaḥīḥ Muslim — as a reference work ' +
  'would give this something to search. Settings → Library → Reference works.';

/**
 * The translator's session totals (`useTranslator`'s `countRequest`), which a
 * Sources card's requests share: Suggest terms and a quote's Translate on
 * Gemini, Explain on Claude (FOUND_ISSUES 159). Each request is counted as it
 * is answered, and what it billed when it is done (`requests` 0).
 */
export type CountRequest = (
  providerId: ProviderId,
  result: Pick<TranslationResult, 'usage' | 'costUsd'>,
  requests?: number,
) => void;

export function useSources(bookId: string, blocks: Block[], countRequest: CountRequest) {
  const { storage, http, settings, activeProfile } = useApp();
  const [cards, setCards] = useState<ResearchCard[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  /** What a card is doing ("Searching…", "Explaining…"), by card id. Not stored. */
  const [stages, setStages] = useState<Record<string, string>>({});
  /**
   * The cards as last set, read by the steps that finish later: two quotes
   * translated at once must each land on the card as the other left it, not
   * on the card as it was when the tap happened.
   */
  const current = useRef<ResearchCard[]>([]);

  useEffect(() => {
    void storage.listExplanationCards(bookId).then((stored) => {
      // A card stored mid-request (the tab closed) is read back settled, not
      // spinning for good (sourceQuotes.ts `settleInterrupted`). The stored
      // row is left as it is until the card next changes.
      current.current = stored.map(settleInterrupted);
      setCards(current.current);
    });
  }, [storage, bookId]);

  const put = useCallback((card: ResearchCard) => {
    const index = current.current.findIndex((existing) => existing.id === card.id);
    current.current = index === -1 ? [...current.current, card] : current.current.map((existing) => (existing.id === card.id ? card : existing));
    setCards(current.current);
  }, []);

  /** Apply a change to the card as it stands now, show it, and store it. */
  const change = useCallback(
    async (id: string, update: (card: SourcesCard) => SourcesCard): Promise<SourcesCard | null> => {
      const card = current.current.find((existing) => existing.id === id);
      if (!card || card.kind !== 'sources') return null;
      const next = update(card);
      put(next);
      await storage.putExplanationCard(next);
      return next;
    },
    [put, storage],
  );

  const setStage = useCallback((id: string, stage: string | null) => {
    setStages((previous) => {
      const next = { ...previous };
      if (stage === null) delete next[id];
      else next[id] = stage;
      return next;
    });
  }, []);

  const profileFor = useCallback(
    (card: SourcesCard): ResearchProfile =>
      settings.researchProfiles?.find((profile) => profile.id === card.profileId) ??
      activeResearchProfile(settings.researchProfiles, settings.activeResearchProfileId),
    [settings.researchProfiles, settings.activeResearchProfileId],
  );

  const contextOf = useCallback(
    (card: SourcesCard) => blocks.find((entry) => entry.id === card.startBlockId)?.text ?? card.selection,
    [blocks],
  );

  /** A draft card for the selection: the search box, prefilled, and nothing searched. */
  const create = useCallback(
    async (anchor: SourcesAnchor, translationCards: TranslationCard[]): Promise<SourcesCard> => {
      // If the selection sits inside a translated range, the card attaches to
      // that translation and renders beneath it.
      const orderOf = new Map(blocks.map((block) => [block.id, block.order]));
      const position = orderOf.get(anchor.startBlockId) ?? 0;
      const parent = translationCards.find((candidate) => {
        const from = orderOf.get(candidate.startBlockId);
        const to = orderOf.get(candidate.endBlockId);
        return from !== undefined && to !== undefined && position >= from && position <= to;
      });
      const profile = activeResearchProfile(settings.researchProfiles, settings.activeResearchProfileId);
      const card: SourcesCard = {
        id: newId('sources'),
        kind: 'sources',
        bookId,
        parentCardId: parent?.id ?? null,
        startBlockId: anchor.startBlockId,
        startOffset: anchor.startOffset,
        endBlockId: anchor.endBlockId,
        endOffset: anchor.endOffset,
        createdAt: Date.now(),
        collapsed: false,
        selection: anchor.sourceText,
        query: queryFromSelection(anchor.sourceText),
        status: 'draft',
        profileId: profile.id,
        profileName: profile.name,
        quotes: [],
      };
      put(card);
      await storage.putExplanationCard(card);
      return card;
    },
    [blocks, bookId, put, settings.researchProfiles, settings.activeResearchProfileId, storage],
  );

  /** The search box edited: shown at once, stored with it. */
  const setQuery = useCallback(
    (card: SourcesCard, query: string) => void change(card.id, (latest) => ({ ...latest, query })),
    [change],
  );

  /** "Suggest terms": Gemini Flash-Lite writes one to four phrases into the box. Nothing is searched. */
  const suggest = useCallback(
    async (card: SourcesCard) => {
      const apiKey = secrets.getProviderKey(SOURCES_PROVIDER_ID);
      if (!apiKey) {
        setNotice('Suggesting search phrases uses Gemini. Add a Gemini API key in Settings, or type the phrases yourself.');
        return;
      }
      if (!isOnlineNow()) {
        setNotice('Suggesting search phrases needs a connection. Type the phrases yourself, and your own books are still searched.');
        return;
      }
      setNotice(null);
      setStage(card.id, 'Suggesting search phrases…');
      try {
        const result = await suggestTerms({
          apiKey,
          selection: card.selection,
          context: contextOf(card),
          profile: profileFor(card),
          onRequest: () => countRequest(SOURCES_PROVIDER_ID, NOTHING_BILLED),
        });
        countRequest(SOURCES_PROVIDER_ID, { usage: result.usage, costUsd: null }, 0);
        await change(card.id, (latest) => ({ ...latest, query: result.terms.join('\n'), termsSuggestedBy: result.model }));
      } catch (caught) {
        const error = caught instanceof TranslationError ? caught : new TranslationError('api', String(caught));
        if (error.usage) countRequest(SOURCES_PROVIDER_ID, { usage: error.usage, costUsd: null }, 0);
        setNotice(`No search phrases were suggested: ${error.message}`);
      } finally {
        setStage(card.id, null);
      }
    },
    [change, contextOf, countRequest, profileFor, setStage],
  );

  /** The confirmed search: the sources searched, the pages opened, the quotes sliced and checked. */
  const search = useCallback(
    async (shown: SourcesCard) => {
      // The box as last typed, not as the render that drew the button had it.
      const latest = current.current.find((existing) => existing.id === shown.id);
      const card = latest?.kind === 'sources' ? latest : shown;
      const terms = termsFromQuery(card.query);
      if (terms.length === 0) {
        setNotice('Type at least one Arabic search phrase, one per line.');
        return;
      }
      setNotice(null);
      const profile = profileFor(card);
      const online = isOnlineNow();
      const book = await storage.getBook(bookId).catch(() => undefined);

      // Own books always; turath.io and Shamela only online. A profile that
      // lists none of those in play still runs, and the card says nothing was found.
      const from = blocks.find((entry) => entry.id === card.startBlockId)?.order ?? -1;
      const to = blocks.find((entry) => entry.id === card.endBlockId)?.order ?? from;
      const selectedBlocks = blocks.filter((entry) => entry.order >= from && entry.order <= to);
      const ownBooks = new OwnBooksSource(storage, selectedBlocks.map((entry) => entry.id));
      // The selection's pages by Shamela book and page id: another source's
      // copy of one is not opened (research.ts `selectedPages`).
      const selectedPages = book
        ? [...new Set(selectedBlocks.map((entry) => `${book.shamelaId}/${entry.pageId.split(':p')[1]}`))]
        : [];
      const sources = new Map<LibrarySourceId, LibrarySource>([['own-books', ownBooks]]);
      if (online) {
        sources.set('turath', new TurathSource(http));
        sources.set('shamela-mcp', new ShamelaMcpSource(http));
      }

      await change(card.id, (latest) => ({
        ...latest,
        status: 'loading',
        query: terms.join('\n'),
        profileId: profile.id,
        profileName: profile.name,
        error: undefined,
        errorKind: undefined,
      }));
      setStage(card.id, online ? 'Searching the library…' : 'Searching your books…');
      try {
        const gathered = await gatherSources({
          profile,
          sources,
          terms,
          author: book ? authorName(book.author) : null,
          bookId: book?.shamelaId ?? null,
          // A phrase found word for word here is one the selection quotes; an
          // online source that finds nothing for it hands over.
          selection: `${card.selection}\n${contextOf(card)}`,
          citations: findPrintedCitations(card.selection, await ownBooks.catalogue()),
          selectedPages,
        });
        const { quotes, pagesWithoutQuote } = quotesFromPages(gathered.pages, terms);
        const notes = [...gathered.notes];
        if (!online && quotes.length === 0) notes.push(NOTHING_FOUND_OFFLINE);
        await change(card.id, (latest) => ({
          ...latest,
          status: 'complete',
          terms,
          quotes,
          totals: gathered.totals,
          pagesWithoutQuote,
          sourceNotes: notes,
          printedCitations: gathered.citations,
        }));
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : String(caught);
        await change(card.id, (latest) => ({ ...latest, status: 'error', error: `The search failed: ${message}`, errorKind: 'api' }));
      } finally {
        setStage(card.id, null);
      }
    },
    [blocks, bookId, change, contextOf, http, profileFor, setStage, storage],
  );

  /**
   * A new draft beside a searched card, with its phrases, to search again
   * differently. The searched card stays as it is, since its explanations
   * cite its quotes by number.
   */
  const searchAgain = useCallback(
    async (card: SourcesCard) => {
      // A new search takes the profile active now, as a new card does.
      const profile = activeResearchProfile(settings.researchProfiles, settings.activeResearchProfileId);
      const draft: SourcesCard = {
        ...card,
        id: newId('sources'),
        profileId: profile.id,
        profileName: profile.name,
        createdAt: Date.now(),
        collapsed: false,
        status: 'draft',
        terms: undefined,
        quotes: [],
        totals: undefined,
        pagesWithoutQuote: undefined,
        sourceNotes: undefined,
        printedCitations: undefined,
        explanations: undefined,
        error: undefined,
        errorKind: undefined,
      };
      put(draft);
      await storage.putExplanationCard(draft);
      return draft;
    },
    [put, storage, settings.researchProfiles, settings.activeResearchProfileId],
  );

  /** One quote's English, on demand (translation/sources.ts). */
  const translate = useCallback(
    async (card: SourcesCard, number: number) => {
      const quote = card.quotes.find((entry) => entry.number === number);
      if (!quote) return;
      const withTranslation = (translation: NonNullable<typeof quote.translation>) => (latest: SourcesCard): SourcesCard => ({
        ...latest,
        quotes: latest.quotes.map((entry) => (entry.number === number ? { ...entry, translation } : entry)),
      });
      setNotice(null);
      await change(card.id, withTranslation({ status: 'loading', segments: [], model: '' }));
      const translation = await translateQuote({
        apiKey: secrets.getProviderKey(SOURCES_PROVIDER_ID),
        offline: !isOnlineNow(),
        arabic: quote.arabic,
        cut: cutPassage,
        // The card path's ḥadīth enrichment, for the ḥadīth pieces only: the
        // text search over the imported collections. No sunnah.com key and no
        // scope: a quote from another book cites no number to fetch by, and
        // its collection is not the reader's book's.
        identifyHadith: (segments) =>
          enrichSegments(segments, {
            http,
            storage,
            quran: { translationId: settings.quranTranslationId, translationName: settings.quranTranslationName },
            sunnahApiKey: '',
            hadithScope: null,
          }),
        onRequest: () => countRequest(SOURCES_PROVIDER_ID, NOTHING_BILLED),
      });
      // What the request billed, a failed one's included (translateQuote
      // never throws: a failure is a translation with status 'error').
      if (translation.usage) {
        countRequest(SOURCES_PROVIDER_ID, { usage: translation.usage, costUsd: translation.costUsd ?? null }, 0);
      }
      await change(card.id, withTranslation(translation));
    },
    [change, countRequest, http, settings.quranTranslationId, settings.quranTranslationName, storage],
  );

  /** Run one explanation onto the card; `replacing` is a failed one that kept nothing, replaced in place. */
  const runExplanation = useCallback(
    async (card: SourcesCard, replacing?: string) => {
      const apiKey = secrets.getProviderKey(EXPLAIN_PROVIDER_ID);
      if (!apiKey) {
        setNotice('Explain is Claude’s reading of the quotes. Add an Anthropic API key in Settings to use it.');
        return;
      }
      if (!isOnlineNow()) {
        setNotice('Explain needs a connection. The quotes on the card are complete without it.');
        return;
      }
      setNotice(null);
      const model = explainModelFor(activeProfile.model);
      const loading: SourcesExplanation = {
        id: replacing ?? newId('explanation'),
        createdAt: Date.now(),
        status: 'loading',
        text: '',
        providerId: EXPLAIN_PROVIDER_ID,
        model,
      };
      const withExplanation = (explanation: SourcesExplanation) => (latest: SourcesCard): SourcesCard => {
        const list = latest.explanations ?? [];
        return {
          ...latest,
          explanations: list.some((entry) => entry.id === explanation.id)
            ? list.map((entry) => (entry.id === explanation.id ? explanation : entry))
            : [...list, explanation],
        };
      };
      await change(card.id, withExplanation(loading));
      setStage(card.id, 'Explaining…');
      try {
        const result = await explainQuotes({
          apiKey,
          model,
          selection: card.selection,
          quotes: card.quotes,
          profile: profileFor(card),
          onRequest: () => countRequest(EXPLAIN_PROVIDER_ID, NOTHING_BILLED),
        });
        countRequest(EXPLAIN_PROVIDER_ID, { usage: result.usage, costUsd: costOf(model, result.usage) }, 0);
        await change(
          card.id,
          withExplanation({
            ...loading,
            status: 'complete',
            text: result.text,
            removedCitations: result.removedCitations,
            usage: result.usage,
            costUsd: costOf(model, result.usage),
            // The reply as it came, kept when markers were removed from it, so
            // what was taken out can be seen.
            ...(result.removedCitations > 0 ? { rawResponse: result.raw } : {}),
          }),
        );
      } catch (caught) {
        const error = caught instanceof TranslationError ? caught : new TranslationError('api', caught instanceof Error ? caught.message : String(caught));
        // A failure that was billed adds what it billed, as a card's does.
        if (error.usage) countRequest(EXPLAIN_PROVIDER_ID, { usage: error.usage, costUsd: costOf(model, error.usage) }, 0);
        await change(
          card.id,
          withExplanation({
            ...loading,
            status: 'error',
            error: error.message,
            errorKind: error.kind,
            ...(error.usage ? { usage: error.usage, costUsd: costOf(model, error.usage) } : {}),
            // Paid for, so kept and shown; a Retry adds a new one beside it.
            ...(error.raw ? { rawResponse: error.raw } : {}),
          }),
        );
      } finally {
        setStage(card.id, null);
      }
    },
    [activeProfile.model, change, countRequest, profileFor, setStage],
  );

  const explain = useCallback((card: SourcesCard) => runExplanation(card), [runExplanation]);

  /**
   * Run a failed explanation again. One that kept a paid reply, or cost
   * anything, stays, and the retry is a new one beside it, so neither is ever
   * overwritten; one that kept nothing is run again in its place.
   */
  const retryExplanation = useCallback(
    (card: SourcesCard, explanation: SourcesExplanation) =>
      // One that cost something keeps it on the card too, beside its retry.
      runExplanation(card, explanation.rawResponse || explanation.usage ? undefined : explanation.id),
    [runExplanation],
  );

  const setCollapsed = useCallback(
    async (card: ResearchCard, collapsed: boolean) => {
      const next = { ...card, collapsed };
      put(next);
      await storage.putExplanationCard(next);
    },
    [put, storage],
  );

  const remove = useCallback(
    async (card: ResearchCard) => {
      // Deleting it leaves its parent translation untouched.
      await storage.deleteExplanationCard(card.id);
      current.current = current.current.filter((existing) => existing.id !== card.id);
      setCards(current.current);
    },
    [storage],
  );

  return {
    cards,
    notice,
    setNotice,
    stages,
    create,
    setQuery,
    suggest,
    search,
    searchAgain,
    translate,
    explain,
    retryExplanation,
    setCollapsed,
    remove,
  };
}
