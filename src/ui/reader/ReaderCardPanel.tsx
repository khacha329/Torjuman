import type { Dispatch, SetStateAction } from 'react';
import type { useApp } from '../../app/AppContext';
import type { PageMeta } from '../../platform/storage/StorageAdapter';
import type { Block, Card } from '../../types';
import type { useMarks } from './useMarks';
import type { useSources } from './useSources';
import type { useSharh } from './useSharh';
import { CardPanel, type PanelScope } from './CardPanel';
import type { QuickListProps } from './QuickList';
import type { VisibleRange } from './cardLayout';
import type { useTranslator } from './useTranslator';
import type { useReaderNavigation } from './useReaderNavigation';

// The reader's card panel, as the screen renders it beside the text or in the
// bottom sheet: every card kind in one list, and the one place the kinds are
// told apart for collapse and delete (plan Design §8). Moved verbatim from
// ReaderScreen.tsx in restructure Phase 5 step 5h4
// (docs/refactor/plans/phase5-big-ui-files.md).

export function ReaderCardPanel({
  allCards,
  blocks,
  pageMeta,
  translator,
  activeCardId,
  readOnly,
  sharedScope,
  settings,
  settledRange,
  sectionNodeId,
  setSharedScope,
  updateSettings,
  focusCard,
  marks,
  sources,
  sharh,
  editNote,
  quick,
  cardShown,
}: {
  allCards: Card[];
  blocks: Block[];
  pageMeta: Map<number, PageMeta>;
  translator: ReturnType<typeof useTranslator>;
  activeCardId: string | null;
  readOnly: boolean;
  sharedScope: PanelScope;
  settings: ReturnType<typeof useApp>['settings'];
  settledRange: VisibleRange | null;
  sectionNodeId: string | null;
  setSharedScope: Dispatch<SetStateAction<PanelScope>>;
  updateSettings: ReturnType<typeof useApp>['updateSettings'];
  focusCard: ReturnType<typeof useReaderNavigation>['focusCard'];
  marks: ReturnType<typeof useMarks>;
  sources: ReturnType<typeof useSources>;
  sharh: ReturnType<typeof useSharh>;
  editNote: (card: Card) => Promise<void>;
  /** Reading mode's Quick tab, where it is offered (CardPanel's `quick`). */
  quick?: Omit<QuickListProps, 'blocks' | 'citationFor'>;
  /** Counts each time a card is made active (ReaderScreen). */
  cardShown: number;
}) {
  return (
    <CardPanel
      cards={allCards}
      blocks={blocks}
      pageMeta={pageMeta}
      streaming={translator.streaming}
      activeCardId={activeCardId}
      stats={translator.stats}
      scope={readOnly ? sharedScope : settings.panelScope}
      visibleRange={settledRange}
      sectionNodeId={sectionNodeId}
      isStale={translator.isStale}
      onScopeChange={(scope: PanelScope) =>
        readOnly ? setSharedScope(scope) : void updateSettings({ panelScope: scope })
      }
      onFocusCard={focusCard}
      onToggleCollapse={(card) => {
        if (card.kind === 'note') void marks.setCollapsed(card.markId, !card.collapsed);
        else if (card.kind === 'explanation' || card.kind === 'sources') void sources.setCollapsed(card, !card.collapsed);
        else if (card.kind === 'sharh') void sharh.setCollapsed(card, !card.collapsed);
        else void translator.setCollapsed(card, !card.collapsed);
      }}
      onCollapseAll={(collapsed) => {
        void translator.setAllCollapsed(collapsed);
        for (const card of marks.noteCards) void marks.setCollapsed(card.markId, collapsed);
        for (const card of sources.cards) void sources.setCollapsed(card, collapsed);
        for (const card of sharh.cards) void sharh.setCollapsed(card, collapsed);
      }}
      onRetranslate={(card, options) => void translator.retranslate(card, options)}
      isRetranslating={translator.isRetranslating}
      onTranslateRest={(card) => void translator.translateRest(card)}
      onDelete={(card) => {
        if (card.kind === 'note') void marks.removeMark(card.markId);
        else if (card.kind === 'explanation' || card.kind === 'sources') void sources.remove(card);
        else if (card.kind === 'sharh') void sharh.remove(card);
        else void translator.remove(card);
      }}
      onEditNote={(card) => void editNote(card)}
      onAddGlossaryTerm={(term) => void translator.addGlossaryTerm(term)}
      onPickHadith={(card, segment, pick) => void translator.setHadithPick(card, segment, pick)}
      vowelsFor={readOnly ? undefined : translator.vowelsFor}
      sourcesActions={
        readOnly
          ? undefined
          : (card) => ({
              onQueryChange: (query) => sources.setQuery(card, query),
              onSearch: () => void sources.search(card),
              onSuggest: () => void sources.suggest(card),
              onSearchAgain: () => void sources.searchAgain(card),
              onTranslate: (number) => void sources.translate(card, number),
              onExplain: () => void sources.explain(card),
              onRetryExplanation: (explanation) => void sources.retryExplanation(card, explanation),
            })
      }
      sourcesStages={sources.stages}
      quick={quick}
      cardShown={cardShown}
    />
  );
}
