import type {
  AppSettings,
  BiographyEntry,
  Block,
  Book,
  BookPlacement,
  CrawlState,
  DictionaryEntry,
  Entity,
  ResearchCard,
  SharhCard,
  GlossaryEntry,
  LibraryFolder,
  MasalaAnswer,
  MasalaCard,
  MasalaQuestion,
  MatnSharhLink,
  Mark,
  WordGloss,
  HadithConfirmation,
  HadithRecord,
  Page,
  QulCompilation,
  QulEntry,
  QulResource,
  QuickTranslation,
  QuranVerse,
  ReadingPosition,
  ShareRecord,
  ShareVisitKey,
  ShareVisitRow,
  TocNode,
  TranslationCard,
  TranslationProfile,
  StoredNarratorProfile,
} from '../../types';

// The only interface the app knows about for persistence.
//
// The IndexedDB implementation is IdbStorageAdapter.ts and the idb*.ts files
// beside it: idbSchema.ts holds the schema, its one STORES table and the
// upgrade that reads it, and one file per store group holds that group's
// methods. They are the only app code that uses IndexedDB. Swapping in native
// SQLite under Capacitor means writing one more implementation of this
// interface; no caller changes.

/**
 * The user's own work: small, precious, irreplaceable.
 *
 * Book *content* is deliberately absent — it is regenerable, it is enormous,
 * and it moves as its own per-book file (see src/library/transfer.ts). Because
 * block IDs are deterministic, this bundle restores cleanly onto a device where
 * the books were imported separately, which is the normal path to a new device.
 *
 * API keys are never included. The one file that can carry them is the
 * whole-tablet transfer, and only when the user ticks the box that says so.
 */
export interface WorkBundle {
  version: number;
  exportedAt: number;
  /** Shamela IDs of the books this work refers to, so gaps can be reported. */
  referencedBooks: { shamelaId: number; bookId: string; title: string }[];
  cards: TranslationCard[];
  explanationCards: ResearchCard[];
  sharhCards: SharhCard[];
  marks: Mark[];
  glossary: GlossaryEntry[];
  profiles: TranslationProfile[];
  positions: ReadingPosition[];
  wordGlosses: WordGloss[];
  quranVerses: QuranVerse[];
  hadiths: HadithRecord[];
  /**
   * Chapters this device published, with their decryption keys.
   *
   * Included deliberately. A share's key exists only in the link and in this
   * record, so a backup that left them out would mean every published link
   * became unreachable on moving to a new device — the chapters would have to
   * be republished under new ids, breaking links already handed out.
   *
   * Absent on a bundle written before shares existed, hence optional.
   *
   * This does not weaken the rule above it: a share key unlocks a chapter its
   * author chose to publish and that anyone holding the link can already read.
   * Provider API keys are a different thing entirely and are still never here.
   */
  shareRecords?: ShareRecord[];
  /**
   * Compiled verse views: the one generated thing in the QUL feature, each a
   * paid model call. In no work backup until lane C (FOUND_ISSUES 18).
   *
   * Kept by the owner's choice knowing the limit (2026-11-26, DECISIONS.md):
   * a compilation's cache key includes the ids of the resources installed when
   * it was made, and a resource imported by hand gets a random id. So a
   * restored compilation is found again on the same tablet, after a
   * whole-tablet transfer, or for a seeded resource (fixed ids) — and on a new
   * tablet whose tafsīrs were imported afresh, almost never. Unfound rows cost
   * a few kilobytes and nothing else.
   *
   * Absent on a bundle written before lane C, hence optional.
   */
  qulCompilations?: QulCompilation[];
  /**
   * How the library is arranged: pins, the manual order and folder
   * membership, by Shamela ID, and the folders themselves (version 12). In
   * the backup because the arrangement is the owner's own work with no other
   * copy; keyed by Shamela ID, so it applies to a book imported afresh on the
   * new tablet. Absent on a bundle written before version 12, hence optional.
   */
  bookPlacements?: BookPlacement[];
  libraryFolders?: LibraryFolder[];
  /**
   * The owner's confirmed ḥadīth per quoted passage (version 13). The owner's
   * own work with no other copy, as cards and marks are; keyed by block id,
   * which is deterministic, so it binds to a book imported afresh on the new
   * tablet. Absent on a bundle written before version 13, hence optional.
   */
  hadithConfirmations?: HadithConfirmation[];
  /**
   * Reading mode's quick translations (version 14). Paid for like cards, and
   * the paragraph's machine vowelling exists nowhere else, so they travel as
   * the owner's work; keyed by block id like cards, so they bind to a book
   * imported afresh on the new tablet. Absent on a bundle written before
   * version 14, hence optional. Not counted among the restored cards.
   */
  quickTranslations?: QuickTranslation[];
  /**
   * Matns linked to their sharḥs (version 15), with the owner's choices, which
   * exist nowhere else. Keyed by Shamela ID, so a link waits for its books on a
   * new tablet. A restore joins these to the tablet's own rather than writing
   * over them (`mergeMatnSharhLinks`, idbWork.ts). Absent on a bundle written
   * before version 15, hence optional.
   */
  matnSharhLinks?: MatnSharhLink[];
  /**
   * Saved masāʾil with every answer given (version 17), which exist nowhere
   * else. A restore joins these to the tablet's own rather than writing over
   * them (`mergeMasalaCards`, idbWork.ts), so an old backup undoes no review; a
   * card deleted since the backup comes back, as translation cards do. Absent on
   * a bundle written before version 17, hence optional.
   */
  masalaCards?: MasalaCard[];
  settings: AppSettings | null;
}

/** What a work restore found missing. */
export interface WorkRestoreReport {
  /** Translation, explanation and sharḥ cards together. */
  restoredCards: number;
  restoredMarks: number;
  missingBooks: { shamelaId: number; title: string }[];
}

export interface PageMeta {
  pageIndex: number;
  volume: number | null;
  printPage: number | null;
}

export interface SearchHit {
  block: Block;
  /** Offset of the match within `block.normalized`. */
  matchStart: number;
  matchLength: number;
}

/**
 * Where a per-book import writes the copy it is reading until the whole file
 * is in (FOUND_ISSUES 24; library/transfer.ts). A staged row is the real row
 * with this prefix on its `id`, its `bookId` and, for a block, its `pageId`:
 * the keys stay clear of the book already on the device, and no query by the
 * real book or page reaches a staged row. `adoptStagedBook` strips the prefix.
 */
export const STAGING_PREFIX = 'staging:';

/** The staged form of an id or a book id. */
export function stagedId(id: string): string {
  return `${STAGING_PREFIX}${id}`;
}

export interface StorageAdapter {
  init(): Promise<void>;

  // Books
  putBook(book: Book): Promise<void>;
  getBook(id: string): Promise<Book | undefined>;
  listBooks(): Promise<Book[]>;
  deleteBook(id: string): Promise<void>;
  /**
   * Remove every staged row an unfinished import left (FOUND_ISSUES 77): run
   * at boot. `deleteBook` also removes the book's own staged copy.
   */
  deleteStagedImports(): Promise<void>;
  /**
   * Make a staged import (`stagedId(book.id)`) the book, in one transaction:
   * the book's old text and everything derived from it go — table of
   * contents, pages, blocks, entities, dictionary and biography entries, its
   * Taqrīb narrator profiles — the staged rows take their real ids, and the
   * book and its crawl state are written. The user's work on the book (marks,
   * translation, explanation and sharḥ cards, the reading position) is not
   * touched. All of it happens, or none: a failure leaves the book as it was
   * and the staged rows where they were.
   */
  adoptStagedBook(
    book: Book,
    crawlState: CrawlState,
    /**
     * The contents entries, pages and blocks the import read. When given,
     * the staged rows moved must number exactly these, or nothing is
     * committed and it throws: staged rows can be removed while an import
     * runs (FOUND_ISSUES 77).
     */
    expected?: { toc: number; pages: number; blocks: number },
  ): Promise<void>;

  // Table of contents
  putTocNodes(nodes: TocNode[]): Promise<void>;
  listTocNodes(bookId: string): Promise<TocNode[]>;
  /**
   * Replace every contents entry of the book with `nodes`, in one
   * transaction: none of the old rows survive unless `nodes` writes them
   * again. Throws, changing nothing, if a node belongs to another book.
   */
  replaceTocNodes(bookId: string, nodes: TocNode[]): Promise<void>;
  /** Each distinct non-null `tocNodeId` the book's blocks carry, sorted. */
  listBlockTocNodeIds(bookId: string): Promise<string[]>;

  // Pages
  putPage(page: Page): Promise<void>;
  /**
   * Several pages in one transaction: a crawl writes in batches of about
   * twenty (ingest/crawler.ts), and one transaction a page was most of what a
   * page cost once the pause between requests went.
   */
  putPages(pages: Page[]): Promise<void>;
  getPage(bookId: string, pageIndex: number): Promise<Page | undefined>;
  /** Page indices already stored, ascending. Used to find crawl gaps. */
  listFetchedPageIndices(bookId: string): Promise<number[]>;
  /**
   * Volume and print-page numbers for every stored page, without retaining the
   * stored HTML. The reader needs ج/ص for the margin and for jump-to-page.
   */
  listPageMeta(bookId: string): Promise<PageMeta[]>;
  countPages(bookId: string): Promise<number>;

  // Blocks
  putBlocks(blocks: Block[]): Promise<void>;
  deleteBlocksForPage(pageId: string): Promise<void>;
  /** Blocks already stored for a page, in order. Used to keep IDs stable. */
  listBlocksForPage(pageId: string): Promise<Block[]>;
  listBlocks(bookId: string): Promise<Block[]>;
  getBlock(id: string): Promise<Block | undefined>;
  countBlocks(bookId: string): Promise<number>;
  searchBlocks(bookId: string, normalizedQuery: string, limit: number): Promise<SearchHit[]>;
  /** Search on letters alone — for matching a passage across two books. */
  searchBlocksLoose(bookId: string, foldedQuery: string, limit: number): Promise<SearchHit[]>;

  // Entities (derived; safe to regenerate)
  putEntities(entities: Entity[]): Promise<void>;
  listEntities(bookId: string): Promise<Entity[]>;
  /** Drop a book's entities so detection can be re-run over it. */
  clearEntities(bookId: string): Promise<void>;

  // Dictionary
  putDictionaryEntries(entries: DictionaryEntry[]): Promise<void>;
  listDictionaryEntries(bookId: string): Promise<DictionaryEntry[]>;
  clearDictionaryEntries(bookId: string): Promise<void>;

  // Marks
  putMarks(marks: Mark[]): Promise<void>;
  listMarks(bookId: string): Promise<Mark[]>;
  deleteMarks(ids: string[]): Promise<void>;

  // Cards
  putCard(card: TranslationCard): Promise<void>;
  listCards(bookId: string): Promise<TranslationCard[]>;
  /** A finished (`complete`) card under this key; a failed or loading one is never a hit. */
  getCardByCacheKey(cacheKey: string): Promise<TranslationCard | undefined>;
  deleteCard(id: string): Promise<void>;

  // Translation profiles
  putProfile(profile: TranslationProfile): Promise<void>;
  listProfiles(): Promise<TranslationProfile[]>;
  getProfile(id: string): Promise<TranslationProfile | undefined>;
  deleteProfile(id: string): Promise<void>;

  // Glossary
  putGlossaryEntry(entry: GlossaryEntry): Promise<void>;
  listGlossary(): Promise<GlossaryEntry[]>;
  deleteGlossaryEntry(id: string): Promise<void>;

  // Retrieval caches
  putQuranVerse(verse: QuranVerse): Promise<void>;
  getQuranVerse(reference: string): Promise<QuranVerse | undefined>;
  putHadith(record: HadithRecord): Promise<void>;
  getHadith(reference: string): Promise<HadithRecord | undefined>;

  // QUL resources
  //
  // Imported once from a file the user downloaded, then queried entirely
  // locally: every lookup is by sūrah or sūrah:āyah, which the entity already
  // knows, so none of these ever needs a search, an inference or a network.
  putQulResource(resource: QulResource): Promise<void>;
  listQulResources(): Promise<QulResource[]>;
  /** Removes the resource and every entry belonging to it. */
  deleteQulResource(id: string): Promise<void>;
  putQulEntries(entries: QulEntry[]): Promise<void>;
  getQulEntry(resourceId: string, key: string): Promise<QulEntry | undefined>;
  /** Several keys at once — the Topics tab needs a topic per ID. */
  getQulEntries(resourceId: string, keys: string[]): Promise<QulEntry[]>;

  // Biographical name index, derived from each work's own table of contents
  putBiographyEntries(entries: BiographyEntry[]): Promise<void>;
  /** Every imported work's entries when `bookId` is omitted. */
  listBiographyEntries(bookId?: string): Promise<BiographyEntry[]>;
  clearBiographyEntries(bookId: string): Promise<void>;

  // Compiled views — the one generated thing in the QUL feature
  putQulCompilation(record: QulCompilation): Promise<void>;
  getQulCompilation(cacheKey: string): Promise<QulCompilation | undefined>;

  // Crawl bookkeeping
  putCrawlState(state: CrawlState): Promise<void>;
  getCrawlState(bookId: string): Promise<CrawlState | undefined>;

  // Reading position
  putReadingPosition(position: ReadingPosition): Promise<void>;
  getReadingPosition(bookId: string): Promise<ReadingPosition | undefined>;

  // Settings
  putSettings(settings: AppSettings): Promise<void>;
  getSettings(): Promise<AppSettings | undefined>;

  // Sources cards, and the Explain cards made before them: one store, both kinds.
  putExplanationCard(card: ResearchCard): Promise<void>;
  listExplanationCards(bookId: string): Promise<ResearchCard[]>;
  deleteExplanationCard(id: string): Promise<void>;

  // Retrieved commentary, anchored in the book being read.
  putSharhCard(card: SharhCard): Promise<void>;
  listSharhCards(bookId: string): Promise<SharhCard[]>;
  deleteSharhCard(id: string): Promise<void>;

  // Imported narrator profiles, looked up through a multiEntry index rather
  // than by reading the store: there are tens of thousands of them.
  putNarratorProfiles(profiles: StoredNarratorProfile[]): Promise<void>;
  findNarratorProfiles(naming: string): Promise<StoredNarratorProfile[]>;
  listNarratorShards(): Promise<{ shard: string; count: number }[]>;
  deleteNarratorShard(shard: string): Promise<void>;

  // Chapters this device has published as shared links. The record carries the
  // decryption key, which exists nowhere else — see ShareRecord.
  putShareRecord(record: ShareRecord): Promise<void>;
  listShareRecords(): Promise<ShareRecord[]>;
  /** Forgets the local record; it cannot unpublish anything (see idbWork.ts). */
  deleteShareRecord(id: string): Promise<void>;

  // Word gloss cache
  putWordGloss(gloss: WordGloss): Promise<void>;
  getWordGloss(word: string): Promise<WordGloss | undefined>;
  listWordGlosses(): Promise<WordGloss[]>;

  // How the library is arranged: pins, the manual order, folders. Keyed by
  // Shamela ID and kept apart from the book, so it survives the book being
  // replaced, or deleted and imported again — see BookPlacement.
  listBookPlacements(): Promise<BookPlacement[]>;
  /** All in one transaction: a move renumbers a whole section. */
  putBookPlacements(placements: BookPlacement[]): Promise<void>;
  /** In the order they were made. */
  listLibraryFolders(): Promise<LibraryFolder[]>;
  putLibraryFolder(folder: LibraryFolder): Promise<void>;
  /** Removes the folder; its books move to Unfiled. No book is deleted. */
  deleteLibraryFolder(id: string): Promise<void>;

  // Matns linked to their sharḥs. Kept apart from both books, as the library's
  // arrangement is — see MatnSharhLink.
  /** A matn's links, the active one and any it replaced. */
  listMatnSharhLinks(matnShamelaId: number): Promise<MatnSharhLink[]>;
  /** The links in which this book is the sharḥ, active or not. */
  listMatnSharhLinksOfSharh(sharhShamelaId: number): Promise<MatnSharhLink[]>;
  /** Writes one link; an active one turns the matn's others off with it. */
  putMatnSharhLink(link: MatnSharhLink): Promise<void>;

  // A visitor's own places and translations in a matn and sharḥ shared with
  // them, under the share's id. On this device alone — see ShareVisitRow.
  listShareVisit(shareId: string): Promise<ShareVisitRow[]>;
  putShareVisit(row: ShareVisitRow): Promise<void>;
  deleteShareVisit(row: ShareVisitKey): Promise<void>;

  // Masāʾil the owner saved to be asked about, kept apart from their book —
  // see MasalaCard. When one is next asked is masala/review.ts's to say.
  listMasalaCards(): Promise<MasalaCard[]>;
  listMasalaCardsOfBook(shamelaId: number): Promise<MasalaCard[]>;
  /** Writes a card, or an edit of one. Answers already stored for it stay. */
  putMasalaCard(card: MasalaCard): Promise<void>;
  /** Adds one answer; nothing else in the card changes, `updatedAt` included. */
  addMasalaAnswer(id: string, answer: MasalaAnswer): Promise<void>;
  /** In the place of `was` only: false when the card is gone or asks something else by now. `editedAt` for the owner's own change. */
  replaceMasalaQuestion(id: string, was: MasalaQuestion, question: MasalaQuestion, editedAt?: number): Promise<boolean>;
  deleteMasalaCard(id: string): Promise<void>;

  // The owner's confirmed ḥadīth per quoted passage, keyed
  // `${bookId}|${blockId}|${quote}` by the caller — see HadithConfirmation.
  getHadithConfirmations(bookId: string): Promise<HadithConfirmation[]>;
  putHadithConfirmation(row: HadithConfirmation): Promise<void>;
  deleteHadithConfirmation(key: string): Promise<void>;
  /** Every book's confirmations, for a re-import's carry (plan step 5). */
  listHadithConfirmations(): Promise<HadithConfirmation[]>;
  /**
   * A re-import's carry in one transaction, each change made only if its row
   * still equals `expected` (compare-and-set); `next` null deletes.
   */
  rewriteHadithConfirmations(
    changes: readonly { key: string; expected: HadithConfirmation; next: HadithConfirmation | null }[],
  ): Promise<{ written: number; skipped: number }>;

  // Reading mode's quick translations — card-shaped rows in their own store,
  // never among the cards (see QuickTranslation).
  putQuickTranslation(row: QuickTranslation): Promise<void>;
  listQuickTranslations(bookId: string): Promise<QuickTranslation[]>;
  /** As `getCardByCacheKey`: the newest finished, not partial, row under this key. */
  getQuickTranslationByCacheKey(cacheKey: string): Promise<QuickTranslation | undefined>;
  deleteQuickTranslation(id: string): Promise<void>;

  // Work backup — user work only, never book content and never API keys
  exportWork(): Promise<WorkBundle>;
  importWork(bundle: WorkBundle): Promise<WorkRestoreReport>;

  // Whole-device transfer: every store but `shareVisits`, which stays on its
  // device and which none of these calls touches; row for row, untouched. The file
  // format lives in src/library/deviceTransfer.ts; these are the only storage
  // operations it needs, kept generic so that file never names a store's
  // backing technology.

  /** The database schema version. A transfer is only read by the same one. */
  readonly schemaVersion: number;
  listStoreNames(): string[];
  countStoreRows(store: string): Promise<number>;
  /**
   * Up to `limit` rows in key order, starting after `after` (exclusive), or
   * from the start when it is undefined. `lastKey` is undefined when the store
   * has no rows past `after`.
   */
  readStoreRows(
    store: string,
    after: unknown,
    limit: number,
  ): Promise<{ rows: unknown[]; lastKey: unknown }>;
  putStoreRows(store: string, rows: unknown[]): Promise<void>;
  /** Empty every store a transfer carries. Used only by a confirmed whole-device restore. */
  clearAllStores(): Promise<void>;
}
