import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../app/AppContext';
import { secrets } from '../../services/secrets';
import { newId } from '../../lib/id';
import { normalize } from '../../lib/arabic';
import type { Block, ExplanationCard, LibrarySourceId, TranslationCard } from '../../types';
import { TranslationError } from '../../translation/TranslationProvider';
import {
  explainPhrase,
  passagesWithoutModel,
  EXPLAIN_PROVIDER_ID,
  explainModelFor,
} from '../../translation/explain';
import { cutPassage } from '../../translation/offline/passageCut';
import { costOf } from '../../translation/models';
import type { LibrarySource } from '../../retrieval/library/LibrarySource';
import { OwnBooksSource, authorName } from '../../retrieval/library/ownBooks';
import { ShamelaMcpSource } from '../../retrieval/library/shamelaMcp';
import { TurathSource } from '../../retrieval/library/turath';
import { findPrintedCitations } from '../../retrieval/library/printedCitation';
import { gatherSources } from '../../retrieval/library/research';
import { activeResearchProfile } from '../../retrieval/library/researchProfiles';
import { isOnlineNow } from '../../app/useOnline';
import type { SelectionAnchor } from './selection';

// "Explain this phrase" — a research question, answered into its own card.
//
// It never modifies the translation it hangs from, and deleting it leaves that
// translation untouched. What it consults is the active research profile's
// sources, in the profile's order (Settings → Translation → Research
// profiles); see translation/explain.ts for the run itself.

/**
 * A specific empty state, not a generic failure: it names what could be added.
 */
const NO_REFERENCE_WORKS =
  'Nothing in your library matches this phrase, and turath.io and Shamela are unavailable offline. ' +
  'Importing a commentary — Fatḥ al-Bārī, or an-Nawawī’s Sharḥ Ṣaḥīḥ Muslim — as a reference work ' +
  'would give this something to search. Settings → Library → Reference works.';

type ExplainAnchor = Pick<SelectionAnchor, 'startBlockId' | 'startOffset' | 'endBlockId' | 'endOffset' | 'sourceText'>;

/** Without a model: the phrase's longest words, as Explain searched before the model wrote terms. */
function wordsOf(phrase: string): string[] {
  return normalize(phrase)
    .split(' ')
    .filter((word) => word.length >= 4)
    .sort((a, b) => b.length - a.length)
    .slice(0, 3);
}

export function useExplanations(bookId: string, blocks: Block[]) {
  const { storage, http, settings, activeProfile } = useApp();
  const [cards, setCards] = useState<ExplanationCard[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  /** What a card in progress is doing, by card id. Not stored. */
  const [stages, setStages] = useState<Record<string, string>>({});

  useEffect(() => {
    void storage.listExplanationCards(bookId).then(setCards);
  }, [storage, bookId]);

  const upsert = useCallback((card: ExplanationCard) => {
    setCards((previous) => {
      const index = previous.findIndex((existing) => existing.id === card.id);
      if (index === -1) return [...previous, card];
      const next = [...previous];
      next[index] = card;
      return next;
    });
  }, []);

  /** Run (or re-run, for Retry) the card's Explain and store the outcome. */
  const run = useCallback(
    async (card: ExplanationCard): Promise<ExplanationCard> => {
      const profile = activeResearchProfile(settings.researchProfiles, settings.activeResearchProfileId);
      const online = isOnlineNow();
      const apiKey = secrets.getProviderKey(EXPLAIN_PROVIDER_ID);
      const book = await storage.getBook(bookId).catch(() => undefined);
      const block = blocks.find((entry) => entry.id === card.startBlockId);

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

      const loading: ExplanationCard = {
        ...card,
        status: 'loading',
        profileId: profile.id,
        profileName: profile.name,
        error: undefined,
        errorKind: undefined,
        rawResponse: undefined,
      };
      upsert(loading);
      setBusy(true);
      setNotice(null);
      const stage = (text: string) => setStages((previous) => ({ ...previous, [card.id]: text }));

      try {
        const citations = findPrintedCitations(card.query, await ownBooks.catalogue());
        const author = book ? authorName(book.author) : null;

        // Offline, or no key: no model to write terms or an explanation. The
        // user's own books are still searched with the phrase's own words,
        // and the sentence holding each is shown, cited to its ج/ص — a
        // first-class answer offline, not a consolation.
        if (!online || !apiKey) {
          if (online && !apiKey) {
            setNotice('Explaining needs an Anthropic key. Your own books are still searched.');
          }
          stage('Searching your books…');
          const ownOnly = { ...profile, sources: ['own-books' as const] };
          const terms = wordsOf(card.query);
          const gathered = await gatherSources({ profile: ownOnly, sources, terms, author, citations, selectedPages });
          const passages = passagesWithoutModel(gathered.pages, terms).map((passage) => ({ ...passage, segments: [] }));
          const finished: ExplanationCard = {
            ...loading,
            status: 'complete',
            explanation:
              passages.length > 0
                ? `${online ? 'No Anthropic key' : 'Offline'}: the passages below are from your own books. turath.io and Shamela were not consulted, and no explanation was generated — the citations are the result.`
                : '',
            searchTerms: terms,
            passages,
            droppedQuotes: 0,
            sourceNotes: gathered.notes,
            printedCitations: gathered.citations,
            error: passages.length === 0 ? NO_REFERENCE_WORKS : undefined,
            errorKind: passages.length === 0 ? 'network' : undefined,
          };
          await storage.putExplanationCard(finished);
          upsert(finished);
          return finished;
        }

        const result = await explainPhrase({
          apiKey,
          model: card.model,
          phrase: card.query,
          context: block?.text ?? card.query,
          profile,
          sources,
          author,
          bookId: book?.shamelaId ?? null,
          citations,
          selectedPages,
          cut: cutPassage,
          onStage: stage,
        });

        const finished: ExplanationCard = {
          ...loading,
          status: 'complete',
          explanation: result.explanation,
          searchTerms: result.searchTerms,
          passages: result.passages,
          droppedQuotes: result.droppedQuotes,
          sourceNotes: result.sourceNotes,
          printedCitations: result.printedCitations,
          usage: result.usage,
          costUsd: costOf(card.model, result.usage),
          ...(result.rawResponse ? { rawResponse: result.rawResponse } : {}),
        };
        await storage.putExplanationCard(finished);
        upsert(finished);
        return finished;
      } catch (caught) {
        const error =
          caught instanceof TranslationError
            ? caught
            : new TranslationError('api', caught instanceof Error ? caught.message : String(caught));

        const failed: ExplanationCard = {
          ...loading,
          status: 'error',
          error: error.message,
          errorKind: error.kind,
          // What the model wrote before the failure (FOUND_ISSUES 54): paid
          // for, so kept and shown, and a Retry starts over beside it.
          ...(error.raw ? { rawResponse: error.raw } : {}),
        };
        await storage.putExplanationCard(failed);
        upsert(failed);
        return failed;
      } finally {
        setBusy(false);
        setStages((previous) => {
          const next = { ...previous };
          delete next[card.id];
          return next;
        });
      }
    },
    [storage, http, settings.researchProfiles, settings.activeResearchProfileId, bookId, blocks, upsert],
  );

  const explain = useCallback(
    async (anchor: ExplainAnchor, translationCards: TranslationCard[]) => {
      // If the phrase sits inside a translated range, the explanation attaches
      // to that card and renders beneath it.
      const orderOf = new Map(blocks.map((block) => [block.id, block.order]));
      const position = orderOf.get(anchor.startBlockId) ?? 0;
      const parent = translationCards.find((candidate) => {
        const from = orderOf.get(candidate.startBlockId);
        const to = orderOf.get(candidate.endBlockId);
        return from !== undefined && to !== undefined && position >= from && position <= to;
      });

      const card: ExplanationCard = {
        id: newId('explain'),
        kind: 'explanation',
        bookId,
        parentCardId: parent?.id ?? null,
        startBlockId: anchor.startBlockId,
        startOffset: anchor.startOffset,
        endBlockId: anchor.endBlockId,
        endOffset: anchor.endOffset,
        createdAt: Date.now(),
        collapsed: false,
        query: anchor.sourceText,
        explanation: '',
        localSources: [],
        webSources: [],
        status: 'loading',
        providerId: EXPLAIN_PROVIDER_ID,
        model: explainModelFor(activeProfile.model),
      };
      return run(card);
    },
    [blocks, bookId, activeProfile.model, run],
  );

  /**
   * Run a failed card again. A failed card that kept a paid reply
   * (`rawResponse`) stays as it is and the retry is a new card beside it, so
   * the reply is never overwritten; the user deletes the old card when done
   * with it. A failed card with nothing kept is run again in place.
   */
  const retry = useCallback(
    (card: ExplanationCard) => {
      const model = explainModelFor(activeProfile.model);
      if (!card.rawResponse) return run({ ...card, model });
      return run({
        ...card,
        id: newId('explain'),
        createdAt: Date.now(),
        model,
        explanation: '',
        passages: undefined,
        searchTerms: undefined,
        sourceNotes: undefined,
        printedCitations: undefined,
        droppedQuotes: undefined,
        usage: undefined,
        costUsd: undefined,
      });
    },
    [run, activeProfile.model],
  );

  const setCollapsed = useCallback(
    async (card: ExplanationCard, collapsed: boolean) => {
      const next = { ...card, collapsed };
      upsert(next);
      await storage.putExplanationCard(next);
    },
    [storage, upsert],
  );

  const remove = useCallback(
    async (card: ExplanationCard) => {
      // Deleting an explanation leaves its parent translation untouched.
      await storage.deleteExplanationCard(card.id);
      setCards((previous) => previous.filter((existing) => existing.id !== card.id));
    },
    [storage],
  );

  return { cards, busy, notice, setNotice, explain, retry, stages, setCollapsed, remove };
}
