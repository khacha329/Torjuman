import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { useApp } from '../../app/AppContext';
import { useReadOnly } from '../../app/readOnly';
import { useSharedPair } from '../../app/sharedPair';
import { secrets } from '../../services/secrets';
import { hrefFor, replaceRoute } from '../../app/router';
import { toArabicNumerals } from '../../lib/arabic';
import type { PageMeta } from '../../platform/storage/StorageAdapter';
import type { Block, Book, Card, Entity, TocNode, TranslationCard } from '../../types';
import { useMarks } from './useMarks';
import { useSources } from './useSources';
import { ensureBiographyIndexes } from '../../biography/service';
import { ensureNarratorSources } from '../../biography/narratorService';
import {
  ensureEntities,
  markableByBlock,
} from '../../quran/entityService';
import { useSharh } from './useSharh';
import { useBatchTranslate } from './useBatchTranslate';
import {
  commentaryRange,
  estimateBatch,
  type BatchEstimate,
} from '../../translation/hadithRange';
import { LinkButton, Spinner } from '../kit';
import { BlockList, type BlockListHandle } from './BlockList';
import type { PanelScope } from './CardPanel';
import {
  buildMarkers,
  coveredBlockIds,
  scopeContaining,
  type CardMarker,
  type VisibleRange,
} from './cardLayout';
import { isKeptAsCard } from './translationSteps';
import { SearchPanel, type SearchResult } from './SearchPanel';
import type { SelectionAnchor } from './selection';
import { useReadingMode, type ReadingMode } from './readingMode';
import { useQuickTranslations } from './useQuickTranslations';
import { useMasala } from './useMasala';
import { useMatnSharh } from './useMatnSharh';
import { useTapShows, type TapShows } from './tapShows';
import { useOpenedFromMatn, useOpenedFromReview, useReturnPlace } from './returnPlace';
import { useSingleTap } from './readingTap';
import { useDebounced } from './useAnimatedList';
import { useTranslator } from './useTranslator';
import {
  clampPanelWidth,
  DIVIDER_WIDTH,
  readingBoxMaxWidth,
  useLayoutMode,
  useViewportWidth,
  RAIL_WIDTH,
} from '../useLayoutMode';
import { useWordLookup } from './useWordLookup';
import { scholarsAt, useScholarship, type BiographyAsked } from './useScholars';
import { cardsOf, cardsOfWord, termsAt, useTermGlossary } from './useTerms';
import { useReadingPosition } from './useReadingPosition';
import { useReaderNavigation } from './useReaderNavigation';
import { useSelectionController } from './useSelectionController';
import { usePanelControls } from './usePanelControls';
import { useHeaderHeight } from './useHeaderHeight';
import { ReaderHeader } from './ReaderHeader';
import { CommentaryBars } from './CommentaryBars';
import { ReaderSheets } from './ReaderSheets';
import { ReaderCardPanel } from './ReaderCardPanel';

// The reader. It owns the state its parts share — the book and its blocks,
// the selection, the visible block and range, the open sheet and popover,
// the active card — and the five domain hooks over it (translator, marks,
// explanations, sharḥ, batch), and it lays out the columns: the rail spacer,
// the block list, the search column, the divider and the card panel, or the
// bottom sheet. Its parts (ReaderHeader, CommentaryBars, ReaderSheets,
// ReaderCardPanel) and hooks (useWordLookup, useReadingPosition,
// useReaderNavigation, usePanelControls, useHeaderHeight,
// useSelectionController) take what they use as props and parameters of the
// same names.
//
// It was kept at about 850 lines on purpose (restructure Phase 5, Design
// §6.5 and Q11 of docs/refactor/plans/phase5-big-ui-files.md), and has grown
// since to about 980. What is left is the state those parts share and the
// code that writes it, the columns' JSX, and the props handed to the parts.
// The data loading was left here, because a hook holding the blocks would be
// called before useTranslator and every open would send its storage requests
// in a different order. The selection tracking, the other candidate then, has
// since moved to useSelectionController (docs/plans/selection.md, step P4a),
// so that the rules on when a selection counts can sit in one hook. Splitting
// further means a context, which was rejected (Design §6.3, Q10): its value is
// new on every render, so every consumer would re-render anyway, and its reads
// are harder to check than a props list.

export function ReaderScreen({
  bookId,
  startBlockId,
}: {
  bookId: string;
  /** The block a link opens the book at, instead of the saved reading position. */
  startBlockId?: string;
}) {
  // The profile as it runs: the batch's estimate is for the model that will
  // answer, which for a parked on-device profile is the default cloud one.
  const { storage, settings, updateSettings, runningProfile, glossary } = useApp();
  // True only inside a shared view. Everything it gates is a control that
  // spends money, needs a key, or writes to a library the viewer does not own.
  const readOnly = useReadOnly();
  // A shared matn and sharḥ: a shared view with no cards, no rail and no choice
  // of mode, where a tap translates (docs/plans/share-matn-sharh.md).
  const pair = useSharedPair();
  // Study or Reading, per book; one of them, fixed, in a shared view (readingMode.ts).
  const [readingMode, storeReadingMode] = useReadingMode(bookId, pair ? 'reading' : readOnly ? 'study' : null);
  const inReadingMode = readingMode === 'reading';
  // Beside the text or a bottom sheet — decided by whether both fit, not by
  // device class, and switched live on rotation. See src/ui/useLayoutMode.ts.
  const sideBySide = useLayoutMode() === 'beside';
  const viewportWidth = useViewportWidth();

  // Back from a note of the sharḥ: the paragraph it was opened from.
  const returned = useReturnPlace(startBlockId);
  const openedFromMatn = useOpenedFromMatn(bookId);
  const openedFromReview = useOpenedFromReview(bookId);

  const [book, setBook] = useState<Book | null>(null);
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [tocNodes, setTocNodes] = useState<TocNode[]>([]);
  const [pageMeta, setPageMeta] = useState<Map<number, PageMeta>>(new Map());
  const [loading, setLoading] = useState(true);

  const [showToc, setShowToc] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  // Bumped each time the header's ج/ص asks for Search, so that its box takes
  // the focus again when Search was already open (autoFocus acts on mount).
  const [searchFocus, setSearchFocus] = useState(0);
  const openSearch = useCallback(() => {
    setShowSearch(true);
    setSearchFocus((count) => count + 1);
  }, []);
  const [sheetOpen, setSheetOpen] = useState(false);

  /** The name being looked up, and what the sheet anchors to. */
  const [biography, setBiography] = useState<BiographyAsked | null>(null);
  /** Whether any biographical work is imported, so the rail can say so. */
  const [biographyAvailable, setBiographyAvailable] = useState(false);
  const [activeCardId, setActiveCardIdState] = useState<string | null>(null);
  // How many times a card has been made active, the one already active
  // included: the card panel leaves its Quick tab for the cards on each
  // (CardPanel's `cardShown`), which an unchanged id alone would not tell it.
  const [cardShown, setCardShown] = useState(0);
  const setActiveCardId = useCallback<Dispatch<SetStateAction<string | null>>>((next) => {
    setActiveCardIdState(next);
    setCardShown((count) => count + 1);
  }, []);
  const [visibleBlock, setVisibleBlock] = useState<Block | null>(null);
  const [middleBlock, setMiddleBlock] = useState<Block | null>(null);
  const [whollyInView, setWhollyInView] = useState<{ first: number; last: number } | null>(null);
  // The portrait cards handle and sheet, held to the bottom of the screen,
  // and their height: a read mark under them is not on screen
  // (FOUND_ISSUES 52).
  const bottomBarRef = useRef<HTMLDivElement>(null);
  const [bottomInset, setBottomInset] = useState(0);
  const [visibleRange, setVisibleRange] = useState<VisibleRange | null>(null);
  const [match, setMatch] = useState<{ blockId: string; range: [number, number] } | null>(null);
  // The anchoring element is kept, not a rect: the panel follows its anchor as
  // the reader scrolls and closes only when that text leaves the viewport.
  const [popover, setPopover] = useState<{
    marker: CardMarker;
    anchor: HTMLElement;
  } | null>(null);
  const [entities, setEntities] = useState<Entity[]>([]);
  // Whether `entities` is the book's, not the empty list it starts as: machine
  // vowelling waits for it (useQuickTranslations).
  const [entitiesLoaded, setEntitiesLoaded] = useState(false);
  // A failed entity load, said in a bar with Try again (FOUND_ISSUES 85).
  // `entityAttempt` is bumped by Try again to run the load once more.
  const [entityLoadError, setEntityLoadError] = useState<string | null>(null);
  const [entityAttempt, setEntityAttempt] = useState(0);
  const [entitySheet, setEntitySheet] = useState<{
    entity: Entity;
    anchor: HTMLElement;
  } | null>(null);

  const listRef = useRef<BlockListHandle>(null);

  const shareButtonRef = useRef<HTMLSpanElement>(null);
  const [showShare, setShowShare] = useState(false);
  /**
   * The card panel's scope inside a shared view, defaulting to All.
   *
   * Visible is the right default for the reader's own library: a six-volume
   * commentary holds thousands of cards and scoping them to what is on screen
   * is what keeps the panel usable. A shared chapter is a few hundred blocks
   * and a few dozen cards, so that reasoning does not carry over — and the
   * failure it produces is severe. A visitor lands at the top of the chapter,
   * the first translation is pages further in, and the panel is empty. Nothing
   * tells them a scope control exists, so an empty panel reads as "this share
   * has no translations" — which is the one thing a share exists to deliver.
   *
   * Kept in memory rather than in settings: the scope belongs to this viewing,
   * not to the visitor's own reading preferences, and a shared chapter must not
   * quietly rewrite those. The selector still works; only its default differs.
   */
  const [sharedScope, setSharedScope] = useState<PanelScope>('all');

  // Computed up here because the marker handler needs it: the panel being open
  // decides whether a marker tap scrolls the panel or opens a popover.
  //
  // Search takes the panel's place while it is open beside the text (the UI
  // feedback plan's step 3d), so the panel is not open then, and a marker
  // opens its popover as with the panel hidden. Its collapsed setting is not
  // touched: closing Search gives the panel back as it was.
  const panelBeside = sideBySide && !settings.panelCollapsed && !pair;
  const panelVisible = panelBeside && !showSearch;

  /**
   * What the Visible scope reads, held still while the reader is moving.
   *
   * The live range updates on every frame of a flick. Handing that to the panel
   * is exactly what makes it strobe, so the panel gets the settled value and
   * everything else — the ج/ص margin, the reading position — keeps the live one.
   */
  const settledRange = useDebounced(visibleRange, 220);

  /** The chapter or bāb the reader is inside, for the Section scope. */
  const sectionNodeId = visibleBlock?.tocNodeId ?? null;

  const translator = useTranslator(bookId, blocks, entities, entitiesLoaded);
  const marks = useMarks(bookId, blocks);
  // Its Suggest terms, Translate and Explain requests are counted in the
  // translator's session line too (FOUND_ISSUES 159).
  const sources = useSources(bookId, blocks, translator.countRequest);
  const sharh = useSharh(bookId, blocks);
  const batch = useBatchTranslate(translator.translate);
  // Reading mode: what the linked sharḥ has on each paragraph.
  const matnSharh = useMatnSharh({ book, blocks, wanted: inReadingMode, returned: returned.blockId, returnedList: returned.list });
  // Reading mode: "Save masʾala" under an open paragraph. Never in a shared view.
  const masala = useMasala({ book, blocks, entities, tocNodes, pageMeta, offered: !readOnly });
  // What a tap shows, in a matn with a sharḥ (tapShows.ts). The stored choice
  // holds until the link has been looked for, so that a tap in that moment asks
  // for no translation the reader chose not to have.
  const [storedTapShows, storeTapShows] = useTapShows(bookId);
  // In a shared pair there is no choice, and this device's own for the same
  // book is not the shared one's.
  const tapShows = pair || matnSharh.unlinked ? 'both' : storedTapShows;
  const showsWithout = useCallback(
    (block: Block) => {
      // It can be saved whatever a tap shows, and with no key.
      if (masala.offers(block)) return true;
      if (tapShows === 'translation') return false;
      return matnSharh.shows(block) || (tapShows === 'sharh' && !matnSharh.linked);
    },
    [masala.offers, matnSharh.linked, matnSharh.shows, tapShows],
  );
  // Reading mode's quick translations, counted in the translator's session
  // totals (docs/plans/lecture-mode.md).
  const quick = useQuickTranslations({
    bookId,
    blocks,
    entities,
    entitiesLoaded,
    inReadingMode,
    countRequest: translator.countRequest,
    translates: tapShows !== 'sharh',
    showsWithout,
    reopened: returned.blockId,
  });
  const sharhLines = useMemo(
    () => (tapShows === 'translation' ? undefined : matnSharh.linesFor(quick.open)),
    [matnSharh.linesFor, quick.open, tapShows],
  );
  const masalaLines = useMemo(() => masala.linesFor(quick.open), [masala.linesFor, quick.open]);
  const singleTap = useSingleTap();

  /**
   * A batch that has been costed but not started.
   *
   * Held separately from the run itself so the estimate can be shown and
   * declined: the amendment's requirement is that the price is seen BEFORE
   * anything is spent, which means a state between asking and running.
   */
  const [batchProposal, setBatchProposal] = useState<{
    range: Block[];
    estimate: BatchEstimate;
  } | null>(null);

  const proposeBatch = useCallback(
    (matnBlockId: string) => {
      const range = commentaryRange(blocks, matnBlockId);
      if (range.length === 0) return;
      setBatchProposal({
        range,
        estimate: estimateBatch(range, {
          model: runningProfile.model,
          systemPrompt: runningProfile.systemPrompt,
          glossary,
        }),
      });
    },
    [blocks, runningProfile.model, runningProfile.systemPrompt, glossary],
  );

  const [marginMenu, setMarginMenu] = useState<{
    block: Block;
    anchor: HTMLElement;
  } | null>(null);

  const { dictionary, lookup, setLookup, gloss, setGloss, requestGloss, lookUpWord } =
    useWordLookup({ storage });
  const termGlossary = useTermGlossary(storage);
  const scholarship = useScholarship(storage);
  /** A double-tapped word. Where the browser selected it, a term of several words is found by it too. */
  const lookUpTapped = useCallback(
    (word: string, element: HTMLElement, anchor: SelectionAnchor | null) =>
      lookUpWord(word, element, anchor ? cardsOf(termGlossary, termsAt(termGlossary, blocks, anchor)) : cardsOfWord(termGlossary, word)),
    [lookUpWord, termGlossary, blocks],
  );

  /** Every card kind shares the panel, and the anchor fields order them. */
  const allCards = useMemo<Card[]>(
    () => [...translator.cards, ...marks.noteCards, ...sources.cards, ...sharh.cards],
    [translator.cards, marks.noteCards, sources.cards, sharh.cards],
  );

  const editNote = useCallback(
    async (card: Card) => {
      const markId = card.kind === 'note' ? card.markId : null;
      if (!markId) return;
      const current = marks.marks.find((mark) => mark.id === markId);
      const next = window.prompt('Note for this passage:', current?.note ?? '');
      if (next === null) return;
      await marks.setNote(markId, next.trim() === '' ? null : next.trim());
    },
    [marks],
  );

  const addNoteToBlock = useCallback(
    async (block: Block) => {
      const existing = marks.marks.find(
        (mark) => mark.scope === 'block' && mark.startBlockId === block.id,
      );
      const next = window.prompt('Note for this passage:', existing?.note ?? '');
      if (next === null) return;

      if (existing) {
        await marks.setNote(existing.id, next.trim() === '' ? null : next.trim());
        return;
      }
      // A note with no mark yet implies skip, the default block-scope mark.
      await marks.setMark(
        {
          startBlockId: block.id,
          startOffset: 0,
          endBlockId: block.id,
          endOffset: block.text.length,
        },
        'skip',
        'block',
        next.trim() === '' ? null : next.trim(),
      );
    },
    [marks],
  );

  // Until a key exists, the reader carries a quiet persistent prompt rather
  // than letting the first Translate tap fail with an error.
  const [hasKey, setHasKey] = useState(() => secrets.hasAnyProviderKey());
  useEffect(() => {
    const check = () => setHasKey(secrets.hasAnyProviderKey());
    window.addEventListener('focus', check);
    return () => window.removeEventListener('focus', check);
  }, []);

  // ------------------------------------------------------------------ load

  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    (async () => {
      const [loadedBook, loadedBlocks, loadedToc, meta] = await Promise.all([
        storage.getBook(bookId),
        storage.listBlocks(bookId),
        storage.listTocNodes(bookId),
        storage.listPageMeta(bookId),
      ]);
      if (cancelled) return;

      setBook(loadedBook ?? null);
      setBlocks(loadedBlocks);
      setTocNodes(loadedToc);
      setPageMeta(new Map(meta.map((entry) => [entry.pageIndex, entry])));
      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [storage, bookId]);

  // Entities are derived data, so a book imported before detection existed —
  // or restored from an older backup — builds them here on first open.
  //
  // Never in a shared view. Its entities travelled with the bundle already
  // resolved, and detection is not a safe thing to re-run over them: it reads
  // the imported biographical works to decide which names to mark, a visitor
  // has none, and `regenerateEntities` would therefore replace a marked-up
  // chapter with an unmarked one. Read what the bundle carried and stop.
  useEffect(() => {
    if (!book || blocks.length === 0) return;
    let cancelled = false;
    const load = readOnly ? storage.listEntities(book.id) : ensureEntities(storage, book);
    // A rejected load used to go unhandled: the reader kept `entities` as
    // they were, on first open `[]`, so no verse, ḥadīth or name was marked
    // or tappable, nothing said why, and only reopening the book tried again
    // (FOUND_ISSUES 85). It is now said in a bar with Try again.
    // `entitiesLoaded` stays false, so machine vowelling, which must know
    // where the scripture is, still waits.
    load.then(
      (found) => {
        if (cancelled) return;
        setEntities(found);
        setEntitiesLoaded(true);
        setEntityLoadError(null);
      },
      (error: unknown) => {
        if (cancelled) return;
        console.warn("Loading the book's verses, ḥadīth and names failed", error);
        setEntityLoadError(error instanceof Error ? error.message : String(error));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [storage, book, blocks.length, readOnly, entityAttempt]);

  // Names are left unmarked in a shared pair: what is known of a man is in the
  // owner's imported works and not in the file, so a tap on one could only say
  // that nothing was found.
  const entitiesByBlock = useMemo(
    () => markableByBlock(pair ? entities.filter(({ type }) => type === 'quran' || type === 'hadith') : entities, blocks),
    [entities, blocks, pair],
  );

  // Above useReadingPosition, which jumps to a linked block through it.
  const { flashBlockId, flash, jumpToBlock, jumpToPage, focusCard } =
    useReaderNavigation({ blocks, listRef, setActiveCardId });

  useReadingPosition({ storage, bookId, startBlockId: returned.openAt, addressBlockId: startBlockId, loading, blocks, visibleBlock, listRef, jumpToBlock });

  // ------------------------------------------------------------- selection

  // Checked once per book rather than on every selection: the rail needs to
  // know whether to offer the action at all, and importing a biographical work
  // mid-read is not a thing that happens.
  useEffect(() => {
    let cancelled = false;
    // Indexes any biographical work imported but not yet indexed, then reports
    // whether the action has anything to search.
    void ensureBiographyIndexes(storage).then(({ indexed }) => {
      if (!cancelled) setBiographyAvailable(indexed);
    });
    // Taqrīb is read from its body rather than its contents, so it is built
    // here rather than by the index above, which refuses it — correctly.
    void ensureNarratorSources(storage).then(({ available }) => {
      if (!cancelled && available) setBiographyAvailable(true);
    });
    return () => {
      cancelled = true;
    };
  }, [storage]);

  // The selection log records while Experimental features is on; BlockList
  // takes the flag too, for its pointer records.
  const logSelection = settings.experimentalFeatures;
  // The selection, the actions run on it, the double-tap and the selection
  // log (useSelectionController.ts, docs/plans/selection.md P4).
  const {
    selection,
    withSelection,
    reset: resetSelection,
    tapAllowed,
  } = useSelectionController({
    blocks,
    logSelection,
    // No dictionary in a shared pair: the two books and nothing else.
    dictionary: pair ? null : dictionary,
    lookUpWord: lookUpTapped,
    cancelWaitingTap: singleTap.cancel,
  });

  /**
   * Switching to Reading mode drops any selection, with its rail and handles.
   * Reading mode selects too since step P5 (docs/plans/selection.md), but a
   * selection made for Study's work is not what a lesson starts from, and the
   * owner's plan keeps the clearing.
   */
  const setReadingMode = useCallback(
    (mode: ReadingMode) => {
      if (mode === 'reading') {
        // The margin menu too: the margin is not a control in Reading mode.
        setMarginMenu(null);
        resetSelection();
      }
      // A paragraph tap still waiting for its 300 ms is dropped:
      // it belongs to the mode being left. So is translating ahead, a run
      // under way or one a tap still in flight would start: Study asks for
      // nothing in the background.
      singleTap.cancel();
      if (mode === 'study') quick.stopAhead();
      storeReadingMode(mode);
    },
    [quick.stopAhead, resetSelection, singleTap, storeReadingMode],
  );

  /**
   * To the other book of a shared pair, in place: going to and fro adds
   * nothing for Back to walk through. The place is saved now, since the timer
   * that saves it ends with this reader.
   */
  const switchBook = useCallback(
    (to: string) => {
      if (!pair) return;
      if (visibleBlock) void storage.putReadingPosition({ bookId, blockOrder: visibleBlock.order, updatedAt: Date.now() });
      replaceRoute(pair.routeTo(to));
    },
    [bookId, pair, storage, visibleBlock],
  );

  const setTapShows = useCallback(
    (shows: TapShows) => {
      // As at a change of mode: a tap still waiting belongs to the choice being left.
      singleTap.cancel();
      if (shows === 'sharh') quick.stopAhead();
      storeTapShows(shows);
    },
    [quick.stopAhead, singleTap, storeTapShows],
  );

  const runTranslate = useCallback(
    async (anchor: SelectionAnchor) => {
      const card = await translator.translate({ anchor });
      if (card) {
        setActiveCardId(card.id);
        if (!sideBySide) setSheetOpen(true);
      }
    },
    [translator, sideBySide],
  );

  /** "Translate the surrounding passage" from an entity sheet. */
  const runTranslateBlock = useCallback(
    async (block: Block) => {
      const card = await translator.translate({
        anchor: {
          startBlockId: block.id,
          startOffset: 0,
          endBlockId: block.id,
          endOffset: block.text.length,
          sourceText: block.text,
        },
      });
      if (card) {
        setActiveCardId(card.id);
        if (!sideBySide) setSheetOpen(true);
      }
    },
    [translator, sideBySide],
  );

  // ------------------------------------------------------------ navigation

  /**
   * A "Go to ج… ص…" row in Search: Search closes, and the jump is made two
   * animation frames later. When Search still opened as a column beside the
   * text (beside the panel, or beside hidden cards), closing it gave the text
   * its width back, which changes every
   * paragraph's height (trap 7), and a jump aimed before that was computed
   * from the narrow column's heights (FOUND_ISSUES 219). Search now takes the
   * panel's place or is a drawer, so closing it changes no width and the wait
   * is a guard: one frame lets the closed layout (the panel back, the drawer
   * gone) be measured, the second lets the height estimates that read it
   * render, so the jump is computed as Contents' is. It is kept so that a
   * later change to where Search opens cannot quietly bring the miss back;
   * check R counts the jump's writes and would show a jump aimed too early.
   */
  const jumpToPageFromSearch = useCallback(
    (pageIndex: number) => {
      setShowSearch(false);
      requestAnimationFrame(() => requestAnimationFrame(() => jumpToPage(pageIndex)));
    },
    [jumpToPage],
  );

  // Text→panel sync now runs through the margin marker rather than a tap on
  // the paragraph itself. Tapping the text is how you place a cursor before
  // selecting, so making it also move the panel fought with selection.

  const translatedBlockIds = useMemo(
    () => coveredBlockIds(translator.cards, blocks),
    [translator.cards, blocks],
  );

  const markers = useMemo(() => buildMarkers(translator.cards), [translator.cards]);

  const citationFor = useMemo(() => {
    const byId = new Map(blocks.map((block) => [block.id, block]));
    return (card: TranslationCard): string | undefined => {
      const block = byId.get(card.startBlockId);
      if (!block) return undefined;
      const meta = pageMeta.get(Number(block.pageId.split(':p')[1] ?? 0));
      if (!meta) return undefined;
      const parts: string[] = [];
      if (meta.volume !== null) parts.push(`ج${toArabicNumerals(meta.volume)}`);
      if (meta.printPage !== null) parts.push(`ص${toArabicNumerals(meta.printPage)}`);
      return parts.join(' ') || undefined;
    };
  }, [blocks, pageMeta]);

  /**
   * Tapping a margin marker.
   *
   * With the panel open the panel is the right place to answer; with it closed
   * a popover keeps the reader's layout intact rather than reflowing the page
   * mid-sentence for what is meant to be a glance.
   */
  const handleMarkerClick = useCallback(
    (marker: CardMarker, anchorElement: HTMLElement) => {
      const first = marker.cards[0];
      if (!first) return;

      if (panelVisible) {
        // A marker must always open its card, including one the active scope
        // filters out — a marker that silently does nothing is a marker the
        // user reasonably concludes is broken. So the panel switches to the
        // narrowest scope that holds it rather than failing.
        const holding = scopeContaining(first, {
          blocks,
          visible: settledRange,
          tocNodeId: sectionNodeId,
        });
        if (holding !== settings.panelScope) {
          void updateSettings({ panelScope: holding });
        }

        const card = translator.cards.find((entry) => entry.id === first.id);
        if (card?.collapsed) void translator.setCollapsed(card, false);
        setActiveCardId(first.id);
        flash(marker.blockId);
        return;
      }

      setPopover({ marker, anchor: anchorElement });
    },
    [
      blocks,
      flash,
      panelVisible,
      sectionNodeId,
      settledRange,
      settings.panelScope,
      translator,
      updateSettings,
    ],
  );

  const { beginDrag, dragWidth } = usePanelControls({ settings, updateSettings });

  const { headerRef, headerHeight } = useHeaderHeight({ loading, book });

  // Measured as the header is: the bar exists only in portrait, once the book
  // has loaded, and grows when the sheet opens.
  useLayoutEffect(() => {
    const bar = bottomBarRef.current;
    if (!bar) {
      setBottomInset(0);
      return;
    }
    const update = () => setBottomInset(bar.offsetHeight);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [loading, sideBySide]);

  /**
   * A side column that stays on screen while the page scrolls: it starts under
   * the sticky header and fills the rest of the screen, scrolling on its own.
   */
  const stickyColumn = { top: headerHeight, height: `calc(100dvh - ${headerHeight}px)` };

  // ----------------------------------------------------------------- render

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner label="Opening book…" />
      </div>
    );
  }

  if (!book) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3">
        <p className="text-sm text-muted">
          {readOnly ? 'This shared chapter could not be opened.' : 'That book is not in this library.'}
        </p>
        {!readOnly && <LinkButton to={{ name: 'library' }}>Back to library</LinkButton>}
      </div>
    );
  }

  const currentPageIndex = visibleBlock
    ? Number(visibleBlock.pageId.split(':p')[1] ?? 0)
    : 0;
  const currentMeta = pageMeta.get(currentPageIndex);
  const activeTocNodeId = visibleBlock?.tocNodeId ?? null;
  const activeTocTitle = tocNodes.find((node) => node.id === activeTocNodeId)?.title;

  // The Quick tab: in Reading mode, and in Study wherever the book has quick
  // translations to keep; never in a shared chapter (D10).
  const quickPanel =
    !readOnly && (inReadingMode || quick.rows.length > 0)
      ? {
          rows: quick.rows,
          isKept: (row: TranslationCard) => isKeptAsCard(row, translator.cards),
          isStale: quick.isStale,
          onKeep: (row: TranslationCard) => void translator.keep(row),
          onDelete: (row: TranslationCard) => void quick.remove(row),
          onFocus: (row: TranslationCard) => jumpToBlock(row.startBlockId),
        }
      : undefined;

  const cardPanel = (
    <ReaderCardPanel
      allCards={allCards}
      blocks={blocks}
      pageMeta={pageMeta}
      translator={translator}
      activeCardId={activeCardId}
      readOnly={readOnly}
      sharedScope={sharedScope}
      settings={settings}
      settledRange={settledRange}
      sectionNodeId={sectionNodeId}
      setSharedScope={setSharedScope}
      updateSettings={updateSettings}
      focusCard={focusCard}
      marks={marks}
      sources={sources}
      sharh={sharh}
      editNote={editNote}
      quick={quickPanel}
      cardShown={cardShown}
    />
  );

  // Where Search opens: in the card panel's place when the panel is beside
  // the text, or else as a drawer over the text (portrait, or the cards
  // hidden). Either way the text column keeps its width, so opening Search
  // moves nobody and a "Go to" jump is aimed at the layout it lands in: a
  // column added beside a hidden panel narrowed the text, and jumps made
  // just after it closed missed by hundreds of blocks (FOUND_ISSUES 219).
  const searchBeside = panelBeside;

  const searchPanel = (
    <SearchPanel
      bookId={bookId}
      pageMeta={pageMeta}
      currentVolume={currentMeta?.volume ?? null}
      inShare={readOnly && !pair}
      focusRequest={searchFocus}
      onClose={() => setShowSearch(false)}
      onJumpToPage={jumpToPageFromSearch}
      onJump={(result: SearchResult) => {
        if (result.range) setMatch({ blockId: result.block.id, range: result.range });
        // The drawer covers the text it would show; beside the text, Search
        // stays open for the next result, as it always has.
        if (!searchBeside) setShowSearch(false);
        jumpToBlock(result.block.id);
      }}
    />
  );

  return (
    // The app shell is English. Only the reading surface itself is RTL, and it
    // sets that on its own blocks — direction is never inherited across here.
    //
    // min-h-full, not h-full: the page grows with the text and the document
    // scrolls (see BlockList for why). A fixed-height root would also stop
    // the sticky header and side columns sticking after the first screen,
    // since a sticky element never leaves its parent's box.
    <div dir="ltr" className="ltr-isolate flex min-h-full flex-col">
      {/* Amendment 18: "No API key required or requested." A visitor was sent a
          chapter to read, not invited to set up a translation provider. */}
      {!hasKey && !readOnly && <NoKeyBanner />}
      <ReaderHeader
        headerRef={headerRef}
        readOnly={readOnly}
        pair={pair}
        switchBook={switchBook}
        openedFromMatn={openedFromMatn}
        openedFromReview={openedFromReview}
        book={book}
        activeTocTitle={activeTocTitle}
        currentMeta={currentMeta}
        openSearch={openSearch}
        marks={marks}
        visibleBlock={visibleBlock}
        middleBlock={middleBlock}
        whollyInView={whollyInView}
        listRef={listRef}
        setShowToc={setShowToc}
        showSearch={showSearch}
        setShowSearch={setShowSearch}
        shareButtonRef={shareButtonRef}
        setShowShare={setShowShare}
        sideBySide={sideBySide}
        updateSettings={updateSettings}
        settings={settings}
        readingMode={readingMode}
        tapShows={matnSharh.linked ? tapShows : undefined}
        setTapShows={setTapShows}
        setReadingMode={setReadingMode}
      />

      {book.importStatus !== 'complete' && (
        <p className="shrink-0 border-b border-notice-edge bg-notice px-3 py-1.5 text-[11px] text-notice-ink">
          This book is still importing — {book.fetchedPages.toLocaleString()} of{' '}
          {book.totalPages.toLocaleString()} pages are available so far.
        </p>
      )}

      {entityLoadError && (
        <p className="flex shrink-0 items-center gap-2 border-b border-notice-edge bg-notice px-3 py-1.5 text-[11px] text-notice-ink">
          Verses, ḥadīth and names could not be marked in this book ({entityLoadError}).
          <button
            onClick={() => {
              setEntityLoadError(null);
              setEntityAttempt((attempt) => attempt + 1);
            }}
            className="ml-auto rounded px-1.5 hover:bg-notice-strong"
          >
            Try again
          </button>
          <button onClick={() => setEntityLoadError(null)} className="rounded px-1.5 hover:bg-notice-strong">
            Dismiss
          </button>
        </p>
      )}

      {sources.notice && (
        <p className="flex shrink-0 items-center gap-2 border-b border-notice-edge bg-notice px-3 py-1.5 text-[11px] text-notice-ink">
          {sources.notice}
          <button onClick={() => sources.setNotice(null)} className="ml-auto rounded px-1.5 hover:bg-notice-strong">
            Dismiss
          </button>
        </p>
      )}

      {inReadingMode && quick.notice && (
        <p className="flex shrink-0 items-center gap-2 border-b border-notice-edge bg-notice px-3 py-1.5 text-[11px] text-notice-ink">
          {quick.notice}
          <button
            onClick={() => quick.setNotice(null)}
            className="ml-auto rounded px-1.5 hover:bg-rule"
          >
            Dismiss
          </button>
        </p>
      )}

      {translator.notice && (
        <p className="flex shrink-0 items-center gap-2 border-b border-notice-edge bg-notice px-3 py-1.5 text-[11px] text-notice-ink">
          {translator.notice}
          <button
            onClick={() => translator.setNotice(null)}
            className="ml-auto rounded px-1.5 hover:bg-notice-strong"
          >
            Dismiss
          </button>
        </p>
      )}

      <CommentaryBars
        sharh={sharh}
        batchProposal={batchProposal}
        batch={batch}
        activeProfile={runningProfile}
        setBatchProposal={setBatchProposal}
      />

      <div className="flex flex-1">
        {/* The rail's width, reserved rather than floated over.
            The Arabic column must measure the same with a selection as
            without one — text that reflows the moment you select it is worse
            than a permanently narrower column, and this way it is neither. */}
        {/* A shared pair has no rail, and a phone has no width to spare. */}
        {!pair && (
          <div
            className="shrink-0"
            style={{ width: `calc(${RAIL_WIDTH}px + env(safe-area-inset-left, 0px))` }}
            aria-hidden
          />
        )}

        <div className={inReadingMode ? 'min-w-0 flex-1 reader-reading-mode' : 'min-w-0 flex-1'}>
          {blocks.length === 0 ? (
            <div className="flex h-full items-center justify-center p-8 text-center text-sm text-muted">
              No text has been imported for this book yet.
            </div>
          ) : (
            <BlockList
              blocks={blocks}
              pageMeta={pageMeta}
              fontFamily={settings.fontFamily}
              fontSize={settings.fontSize}
              lineHeight={settings.lineHeight}
              maxWidth={readingBoxMaxWidth(settings.readingWidth)}
              translatedBlockIds={translatedBlockIds}
              markers={markers}
              entitiesByBlock={entitiesByBlock}
              // A verse, ḥadīth or name tapped in Study, or its chip under a
              // quick translation in Reading mode, where a tap on the text
              // itself is the paragraph's (step P5, docs/plans/selection.md).
              // The sheet is anchored to whichever was tapped.
              onEntityTap={(entity, anchorElement) => {
                // A name opens the biographical lookup rather than the
                // verse/ḥadīth sheet — both kinds of it. `label` is the name as
                // the book printed it; `reference` is its folded form.
                //
                // The selection passed is the printed form deliberately: the
                // lookup re-folds it, and the sheet's header shows the reader
                // the words they actually tapped rather than a normalised
                // string they never wrote.
                if (entity.type === 'narrator' || entity.type === 'person') {
                  setBiography({
                    selection: entity.label ?? entity.reference,
                    anchor: anchorElement,
                    scholars: scholarsAt(scholarship, blocks, entity),
                  });
                  return;
                }
                setEntitySheet({ entity, anchor: anchorElement });
              }}
              // Reading mode: a tap anywhere on a paragraph, a verse, ḥadīth or
              // name in it included, opens or closes its quick translation, once
              // it is sure not to be half of a double-tap.
              onParagraphTap={
                inReadingMode
                  ? (block, point) => {
                      // Read now: by the time the tap counts, the page may have moved under the point.
                      const word = matnSharh.wordAt(point);
                      singleTap.tap(`block:${block.id}`, () => {
                        matnSharh.tapped(block.id, word);
                        quick.toggle(block);
                      });
                    }
                  : undefined
              }
              quickByBlock={inReadingMode && tapShows !== 'sharh' ? quick.inline : undefined}
              sharhByBlock={inReadingMode ? sharhLines : undefined}
              sharhActions={matnSharh.actions}
              masalaByBlock={inReadingMode ? masalaLines : undefined}
              onMasala={masala.open}
              onQuickRetry={(row) => void quick.retry(row)}
              marksByBlock={marks.byBlock}
              // The author's marks still render in the margin; the margin just
              // stops being a control. Undefined rather than a no-op so the
              // band also leaves the tab order — see MarginTarget. Likewise in
              // Reading mode: a tap near the margin while following a lesson
              // must not mark a passage skip. Marks are made there from the
              // rail, after a long press (step P5; the owner's Q7).
              onMarginTap={readOnly || inReadingMode ? undefined : (block) => void marks.toggleBlockSkip(block)}
              onMarginHold={
                readOnly || inReadingMode
                  ? undefined
                  : (block, anchorElement) => setMarginMenu({ block, anchor: anchorElement })
              }
              flashBlockId={flashBlockId}
              match={match}
              onVisibleBlockChange={setVisibleBlock}
              onMiddleBlockChange={setMiddleBlock}
              onWhollyInViewChange={setWhollyInView}
              onVisibleRangeChange={setVisibleRange}
              onMarkerClick={handleMarkerClick}
              handleRef={listRef}
              topInset={headerHeight}
              bottomInset={bottomInset}
              logSelection={logSelection}
              tapAllowed={tapAllowed}
            />
          )}
        </div>

        {/* Search beside the text takes the card panel's place: the panel,
            its divider and its edge tab are not drawn while it is open, and
            it is exactly as wide as the panel and divider were. A search
            column added beside the panel at 384 px left the text 0 px wide at
            960×600 (FOUND_ISSUES 210); and at the panel's width the text
            column keeps its width, so opening Search reflows nothing and
            moves nobody from where they were reading (trap 7). With the
            cards hidden there is no place to take, and Search is the drawer
            below. */}
        {showSearch && searchBeside && (
          <div
            className="sticky shrink-0 self-start"
            style={{
              ...stickyColumn,
              width: DIVIDER_WIDTH + clampPanelWidth(dragWidth ?? settings.panelWidth, viewportWidth),
            }}
          >
            {searchPanel}
          </div>
        )}

        {panelVisible && (
          <>
            <div
              onPointerDown={(event) => {
                // A second pointer during a drag is not a new drag
                // (FOUND_ISSUES 50).
                if (!beginDrag(event.pointerId)) return;
                // Captured, so a drag that leaves the narrow divider keeps
                // coming to it; the events still bubble to the window
                // listeners in usePanelControls, which do the resizing.
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              // touch-none: without it the browser may take a finger drag on
              // the divider as a pan and cancel it (FOUND_ISSUES 27). Only the
              // divider, so the page still scrolls under a finger elsewhere.
              className="sticky shrink-0 cursor-col-resize touch-none self-start bg-rule/60 transition hover:bg-accent/40"
              style={{ ...stickyColumn, width: DIVIDER_WIDTH }}
              role="separator"
              aria-label="Resize card panel"
            />
            <aside
              className="sticky shrink-0 self-start overflow-hidden border-l border-rule bg-parchment"
              // A sticky column, scrolling on its own: the page scrolls the
              // text, and the cards must not scroll away with it. Clamped to
              // what this screen can spare; the saved width is untouched, so a
              // desktop's wide panel stays wide there.
              style={{ ...stickyColumn, width: clampPanelWidth(dragWidth ?? settings.panelWidth, viewportWidth) }}
            >
              {cardPanel}
            </aside>
          </>
        )}

        {/* Collapsed, the panel leaves an edge tab behind. A control that
            disappears along with the thing it controls is how a collapsed
            panel becomes a permanently collapsed one. The divider position is
            remembered, so reopening restores the width it had. It stays
            while Search's drawer covers it: taking its 20 px away would
            change the text's width, which Search must not (FOUND_ISSUES 219). */}
        {sideBySide && settings.panelCollapsed && !pair && (
          <button
            onClick={() => void updateSettings({ panelCollapsed: false })}
            title="Show cards (Ctrl/⌘ + \)"
            aria-label="Show cards"
            className="group sticky flex w-5 shrink-0 cursor-pointer items-center justify-center self-start border-l border-rule bg-parchment transition hover:bg-accent/10"
            style={stickyColumn}
          >
            <span className="flex flex-col items-center gap-1.5 text-[10px] text-muted group-hover:text-accent">
              <span aria-hidden>‹</span>
              <span className="[writing-mode:vertical-rl] tracking-wide">
                Cards{allCards.length > 0 ? ` (${allCards.length})` : ''}
              </span>
            </span>
          </button>
        )}
      </div>

      {/* Narrow / portrait: the panel becomes a bottom sheet, held to the
          bottom of the screen — the page is as long as the book, and the end
          of it is not where the cards belong. */}
      {!sideBySide && !pair && (
        <div ref={bottomBarRef} className="sticky bottom-0 z-30 flex flex-col">
          <button
            onClick={() => setSheetOpen((open) => !open)}
            className="shrink-0 border-t border-rule bg-surface py-2 text-sm text-muted"
          >
            {sheetOpen ? '▼ Hide cards' : `▲ Cards (${allCards.length})`}
          </button>
          {sheetOpen && (
            <div className="h-[55vh] shrink-0 border-t border-rule bg-parchment">
              {cardPanel}
            </div>
          )}
        </div>
      )}

      {/* In portrait, and beside the text with the cards hidden, Search is
          a drawer over the text, as Contents is: a column beside the text
          took 384 of 600 px in portrait and left the Arabic 68 px wide
          (FOUND_ISSUES 210), and with the cards hidden it narrowed the text
          (FOUND_ISSUES 219). Over the text it changes no width, so the
          reader is where it was when Search closes; a result or a "Go to"
          row closes it, and a tap on the shaded text does too. */}
      {showSearch && !searchBeside && (
        <div className="fixed inset-0 z-40 flex" role="dialog" aria-label="Search this book">
          <button className="flex-1 bg-scrim/20" onClick={() => setShowSearch(false)} aria-label="Close search" />
          <div className="h-full w-[min(26rem,85vw)] shadow-xl">{searchPanel}</div>
        </div>
      )}

      <ReaderSheets
        // The rail in Reading mode too, Study's whole list, marks included,
        // since a long press selects there (step P5; the owner's Q6 and Q7).
        // Only the margin stays inert in Reading mode.
        selection={pair ? { ...selection, active: false } : selection}
        translator={translator}
        dictionary={dictionary}
        termGlossary={termGlossary}
        scholarship={scholarship}
        biographyAvailable={biographyAvailable}
        withSelection={withSelection}
        setBiography={setBiography}
        runTranslate={runTranslate}
        sources={sources}
        setActiveCardId={setActiveCardId}
        setGloss={setGloss}
        lookUpWord={lookUpWord}
        blocks={blocks}
        requestGloss={requestGloss}
        marks={marks}
        biography={biography}
        lookup={lookup}
        gloss={gloss}
        setLookup={setLookup}
        visibleBlock={visibleBlock}
        marginMenu={marginMenu}
        readOnly={readOnly}
        addNoteToBlock={addNoteToBlock}
        proposeBatch={proposeBatch}
        setMarginMenu={setMarginMenu}
        entitySheet={entitySheet}
        setEntitySheet={setEntitySheet}
        runTranslateBlock={runTranslateBlock}
        sharh={sharh}
        popover={popover}
        citationFor={citationFor}
        setPopover={setPopover}
        showShare={showShare}
        shareButtonRef={shareButtonRef}
        bookId={bookId}
        entities={entities}
        tocNodes={tocNodes}
        activeTocNodeId={activeTocNodeId}
        setShowShare={setShowShare}
        showToc={showToc}
        setShowToc={setShowToc}
        jumpToPage={jumpToPage}
        masala={masala}
      />
    </div>
  );
}

/** Unobtrusive, persistent, and dismissable only by actually adding a key. */
function NoKeyBanner() {
  return (
    <div
      dir="ltr"
      className="ltr-isolate flex shrink-0 flex-wrap items-center gap-2 border-b border-ok-edge bg-ok px-3 py-1.5 text-[11px] text-ok-ink"
    >
      <span>
        No translation key yet. Gemini's is free, needs no payment method, and takes about
        two minutes.
      </span>
      <a
        href={hrefFor({ name: 'settings', tab: 'translation' })}
        className="rounded border border-ok-edge-strong bg-surface px-2 py-0.5 font-medium hover:bg-ok-strong"
      >
        Add a key
      </a>
    </div>
  );
}
