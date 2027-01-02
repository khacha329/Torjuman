import { useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import type {
  Block,
  Entity,
  SelectionActionId,
  TocNode,
  TranslationCard,
} from '../../types';
import type { useMarks } from './useMarks';
import type { useSources } from './useSources';
import type { Masala } from './useMasala';
import { MasalaSheet } from './MasalaSheet';
import { MarginMenu } from './MarginMenu';
import { DictionarySheet } from './DictionarySheet';
import { BiographySheet } from './BiographySheet';
import { useMeaningAvailable } from './useMeaningAvailable';
import {
  entityContext,
  entityText,
} from '../../quran/entityService';
import { EntitySheet } from './EntitySheet';
import type { useSharh } from './useSharh';
import { CardPopover } from './CardPopover';
import type { CardMarker } from './cardLayout';
import { ShareChapter } from './ShareChapter';
import { TocDrawer } from './TocDrawer';
import type { SelectionSpan } from './railPlace';
import type { SelectionAnchor } from './selection';
import { SelectionRail } from './SelectionRail';
import { actionsFor } from './selectionActions';
import type { useTranslator } from './useTranslator';
import type { useWordLookup } from './useWordLookup';
import type { Scholarship } from '../../qul/scholarsFile';
import type { TermGlossary } from '../../qul/termsFile';
import { TermSheet, type TermLookup } from './TermSheet';
import { scholarsAt, type BiographyAsked } from './useScholars';
import { cardsOf, termsAt, useSelectionTerms } from './useTerms';
import type { useReaderNavigation } from './useReaderNavigation';

// The reader's sheets and popovers: the selection rail, the biography and
// dictionary sheets, the margin menu, the entity sheet, the card popover,
// Share and the contents drawer, each shown under its own condition, with
// `blockElementFor`, the helper only the rail uses. Moved verbatim from
// ReaderScreen.tsx in restructure Phase 5 step 5h3
// (docs/refactor/plans/phase5-big-ui-files.md).

export function ReaderSheets({
  selection,
  translator,
  dictionary,
  termGlossary,
  scholarship,
  biographyAvailable,
  withSelection,
  setBiography,
  runTranslate,
  sources,
  setActiveCardId,
  setGloss,
  lookUpWord,
  blocks,
  requestGloss,
  marks,
  biography,
  lookup,
  gloss,
  setLookup,
  visibleBlock,
  marginMenu,
  readOnly,
  addNoteToBlock,
  proposeBatch,
  setMarginMenu,
  entitySheet,
  setEntitySheet,
  runTranslateBlock,
  sharh,
  popover,
  citationFor,
  setPopover,
  showShare,
  shareButtonRef,
  bookId,
  entities,
  tocNodes,
  activeTocNodeId,
  setShowShare,
  showToc,
  setShowToc,
  jumpToPage,
  masala,
}: {
  selection: {
    active: boolean;
    singleWord: boolean;
    shortSelection: boolean;
    text: string;
    span: SelectionSpan | null;
  };
  translator: ReturnType<typeof useTranslator>;
  dictionary: ReturnType<typeof useWordLookup>['dictionary'];
  /** The imported glossary of technical terms (useTerms.ts). */
  termGlossary: TermGlossary | null;
  /** The imported scholars (useScholars.ts). */
  scholarship: Scholarship | null;
  biographyAvailable: boolean;
  withSelection: (action: SelectionActionId, act: (anchor: SelectionAnchor) => void) => void;
  setBiography: Dispatch<SetStateAction<BiographyAsked | null>>;
  runTranslate: (anchor: SelectionAnchor) => Promise<void>;
  sources: ReturnType<typeof useSources>;
  setActiveCardId: Dispatch<SetStateAction<string | null>>;
  setGloss: ReturnType<typeof useWordLookup>['setGloss'];
  lookUpWord: ReturnType<typeof useWordLookup>['lookUpWord'];
  blocks: Block[];
  requestGloss: ReturnType<typeof useWordLookup>['requestGloss'];
  marks: ReturnType<typeof useMarks>;
  biography: BiographyAsked | null;
  lookup: ReturnType<typeof useWordLookup>['lookup'];
  gloss: ReturnType<typeof useWordLookup>['gloss'];
  setLookup: ReturnType<typeof useWordLookup>['setLookup'];
  visibleBlock: Block | null;
  marginMenu: { block: Block; anchor: HTMLElement } | null;
  readOnly: boolean;
  addNoteToBlock: (block: Block) => Promise<void>;
  proposeBatch: (matnBlockId: string) => void;
  setMarginMenu: Dispatch<SetStateAction<{ block: Block; anchor: HTMLElement } | null>>;
  entitySheet: { entity: Entity; anchor: HTMLElement } | null;
  setEntitySheet: Dispatch<SetStateAction<{ entity: Entity; anchor: HTMLElement } | null>>;
  runTranslateBlock: (block: Block) => Promise<void>;
  sharh: ReturnType<typeof useSharh>;
  popover: { marker: CardMarker; anchor: HTMLElement } | null;
  citationFor: (card: TranslationCard) => string | undefined;
  setPopover: Dispatch<SetStateAction<{ marker: CardMarker; anchor: HTMLElement } | null>>;
  showShare: boolean;
  shareButtonRef: RefObject<HTMLSpanElement | null>;
  bookId: string;
  /** The book's entities as the reader loaded them, for Share's pick by āyāt. */
  entities: Entity[];
  tocNodes: TocNode[];
  activeTocNodeId: string | null;
  setShowShare: Dispatch<SetStateAction<boolean>>;
  showToc: boolean;
  setShowToc: Dispatch<SetStateAction<boolean>>;
  jumpToPage: ReturnType<typeof useReaderNavigation>['jumpToPage'];
  masala: Masala;
}) {
  const meaningAvailable = useMeaningAvailable(selection.text, selection.singleWord);
  // The clear terms come first, so the first hit says what the selection is.
  const term = useSelectionTerms(selection, termGlossary, blocks)[0]?.level ?? null;
  const [termLookup, setTermLookup] = useState<TermLookup | null>(null);
  // The rail's actions: which are offered (actionsFor, selectionActions.ts)
  // and what each does to the selection it resolves (`run`). The rail only
  // presents them (docs/plans/selection.md, step P4b).
  const actions = actionsFor(selection, {
    readOnly,
    busy: translator.busy,
    dictionaryAvailable: dictionary !== null,
    meaningAvailable,
    biographyAvailable: biographyAvailable || scholarship !== null,
    term,
  });
  const actionFor: Record<SelectionActionId, (anchor: SelectionAnchor) => void> = {
    biography: (anchor) => {
      const element = blockElementFor(anchor.startBlockId);
      if (element) setBiography({ selection: anchor.sourceText, anchor: element, scholars: scholarsAt(scholarship, blocks, anchor) });
    },
    translate: (anchor) => void runTranslate(anchor),
    sources: (anchor) => {
      void sources.create(anchor, translator.cards).then((card) => setActiveCardId(card.id));
    },
    dictionary: (anchor) => {
      const element = blockElementFor(anchor.startBlockId);
      if (element) {
        setGloss(null);
        lookUpWord(anchor.sourceText, element, cardsOf(termGlossary, termsAt(termGlossary, blocks, anchor)));
      }
    },
    term: (anchor) => {
      const element = blockElementFor(anchor.startBlockId);
      // The words selected can hold two terms, and the sheet offers both.
      const cards = cardsOf(termGlossary, termsAt(termGlossary, blocks, anchor).filter(({ level }) => level === 'clear'));
      if (element && cards.length > 0) setTermLookup({ cards, anchor: element });
    },
    meaning: (anchor) => {
      const element = blockElementFor(anchor.startBlockId);
      const block = blocks.find((entry) => entry.id === anchor.startBlockId);
      if (element && block) {
        // Both results share one sheet, so the dictionary entry is
        // fetched alongside — asking for one never blocks the other.
        lookUpWord(anchor.sourceText, element, cardsOf(termGlossary, termsAt(termGlossary, blocks, anchor)));
        void requestGloss(anchor.sourceText, block.text, block.type);
      }
    },
    markRead: (anchor) => void marks.markSelection(anchor, 'read'),
    markSkip: (anchor) => void marks.markSelection(anchor, 'skip'),
    clearMarks: (anchor) => void marks.clearMarksIn(anchor),
  };
  const run = (id: SelectionActionId) => withSelection(id, actionFor[id]);
  return (
    <>
      {selection.active && (
        <SelectionRail actions={actions} span={selection.span} run={run} />
      )}

      {biography && (
        <BiographySheet
          selection={biography.selection}
          scholars={biography.scholars}
          anchor={biography.anchor}
          onClose={() => setBiography(null)}
        />
      )}

      {lookup && (
        <DictionarySheet
          lookup={lookup}
          glossary={termGlossary}
          gloss={gloss}
          onClose={() => {
            setLookup(null);
            setGloss(null);
          }}
          onTranslateEntry={(text) => {
            setLookup(null);
            const block = blocks.find((entry) => entry.id === visibleBlock?.id) ?? blocks[0];
            if (!block) return;
            void translator.translate({
              anchor: {
                startBlockId: block.id,
                startOffset: 0,
                endBlockId: block.id,
                endOffset: block.text.length,
                sourceText: text,
              },
              // The block only gives the card a place; the entry is keyed and
              // sent as its own text (FOUND_ISSUES 26).
              standalone: true,
            });
          }}
        />
      )}

      {termLookup && termGlossary && (
        <TermSheet lookup={termLookup} glossary={termGlossary} onClose={() => setTermLookup(null)} />
      )}

      {marginMenu && !readOnly && (
        <MarginMenu
          block={marginMenu.block}
          anchor={marginMenu.anchor}
          current={marks.marks.find(
            (mark) => mark.scope === 'block' && mark.startBlockId === marginMenu.block.id,
          )}
          onSkip={(block) =>
            void marks.setMark(
              {
                startBlockId: block.id,
                startOffset: 0,
                endBlockId: block.id,
                endOffset: block.text.length,
              },
              'skip',
              'block',
            )
          }
          onRead={(block) =>
            void marks.setMark(
              {
                startBlockId: block.id,
                startOffset: 0,
                endBlockId: block.id,
                endOffset: block.text.length,
              },
              'read',
              'block',
            )
          }
          onClear={(block) => void marks.clearBlock(block)}
          onAddNote={(block) => void addNoteToBlock(block)}
          onTranslateAll={(block) => proposeBatch(block.id)}
          onClose={() => setMarginMenu(null)}
        />
      )}

      {entitySheet && (
        <EntitySheet
          entity={entitySheet.entity}
          anchor={entitySheet.anchor}
          // dorar.net looks a ḥadīth up by its text, not by a number, so the
          // sheet needs the Arabic the entity actually covers.
          sourceText={entityText(entitySheet.entity, blocks)}
          // …and the passage around it, because «وعن أبي هريرة رضي الله عنه
          // قال» sits before the matn. The narrator is what decides which of
          // dorar's records belong to this narration.
          contextText={entityContext(entitySheet.entity, blocks)}
          onClose={() => setEntitySheet(null)}
          onTranslateSurrounding={() => {
            const block = blocks.find(
              (entry) => entry.id === entitySheet.entity.startBlockId,
            );
            if (!block) return;
            void runTranslateBlock(block);
          }}
          // The matn as this book prints it is the search key. Not the
          // reference: the commentary numbers its ḥadīth on its own collection's
          // scheme, and no arithmetic connects the two.
          onSharh={(work) => {
            void sharh.lookup(
              entitySheet.entity,
              work,
              entityText(entitySheet.entity, blocks),
            );
          }}
          // The entity is anchored on the matn block, which is exactly where a
          // commentary range starts.
          onTranslateAll={() => proposeBatch(entitySheet.entity.startBlockId)}
        />
      )}

      <MasalaSheet masala={masala} />

      {popover && (
        <CardPopover
          marker={popover.marker}
          anchor={popover.anchor}
          cards={translator.cards}
          citationFor={citationFor}
          isStale={translator.isStale}
          onClose={() => setPopover(null)}
          onToggleCollapse={(card) => void translator.setCollapsed(card, !card.collapsed)}
          onRetranslate={(card, options) => void translator.retranslate(card, options)}
          isRetranslating={translator.isRetranslating}
          onTranslateRest={(card) => void translator.translateRest(card)}
          onDelete={(card) => void translator.remove(card)}
          onAddGlossaryTerm={(term) => void translator.addGlossaryTerm(term)}
          onPickHadith={(card, segment, pick) => void translator.setHadithPick(card, segment, pick)}
          vowelsFor={readOnly ? undefined : translator.vowelsFor}
        />
      )}

      {showShare && shareButtonRef.current && (
        <ShareChapter
          bookId={bookId}
          blocks={blocks}
          // Loaded for the whole book at open, so Share reads no storage for
          // its āyāt (docs/plans/share-updates.md, D10).
          entities={entities}
          tocNodes={tocNodes}
          // The chapter on screen, which is what "share this chapter" means.
          tocNodeId={activeTocNodeId}
          // …and the block on screen, which is where a pick by āyāt starts.
          visibleOrder={visibleBlock?.order ?? null}
          anchor={shareButtonRef.current}
          onClose={() => setShowShare(false)}
        />
      )}

      {showToc && (
        <TocDrawer
          nodes={tocNodes}
          activeNodeId={activeTocNodeId}
          onClose={() => setShowToc(false)}
          onSelect={(node) => {
            setShowToc(false);
            jumpToPage(node.pageIndex);
          }}
        />
      )}
    </>
  );
}

/** The mounted element for a block, for anchoring a sheet to it. */
function blockElementFor(blockId: string): HTMLElement | null {
  const element = document.querySelector(`[data-block-id="${blockId}"]`);
  return element instanceof HTMLElement ? element : null;
}
