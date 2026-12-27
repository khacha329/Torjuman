import type { DBSchema, IDBPDatabase, IndexNames, StoreNames } from 'idb';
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
  Mark,
  HadithConfirmation,
  HadithRecord,
  LibraryFolder,
  MasalaCard,
  MatnSharhLink,
  Page,
  QulCompilation,
  QulEntry,
  QulResource,
  QuickTranslation,
  QuranVerse,
  ReadingPosition,
  ShareRecord,
  ShareVisitRow,
  TocNode,
  TranslationCard,
  TranslationProfile,
  WordGloss,
  StoredNarratorProfile,
} from '../../types';

// The database's name, version and shape, and the upgrade callback that
// builds it: both branches of it (an existing database brought up to date, a
// fresh install created whole) are `upgradeDatabase` below, which
// IdbStorageAdapter.init hands to openDB; every typed transaction in the
// adapter checks against `Schema`. Moved verbatim from IdbStorageAdapter.ts in
// restructure Phase 4 steps 4b and 4c (docs/refactor/plans/phase4-storage.md);
// the schema history stays with the version it explains. Since step 4j the
// fresh-install branch creates every store from the `STORES` table below, and
// since step 4k the existing-database branch reads the same table.

export const DB_NAME = 'shamela-reader';
// Schema history: v2 added entities, v3 reshaped them to a multi-block anchor,
// v4 added marks, v5 the dictionary root index, v6 explanation cards and the
// word-gloss cache, v7 imported QUL resources and their compiled views.
// Entities are derived, so an upgrade drops and rebuilds that store rather than
// migrating it; nothing else is touched.
// 8 adds biographyEntries. The store is derived from each book's own table of
// contents, so it is created empty and rebuilt on demand rather than migrated.
// 9 adds sharhCards: commentary retrieved verbatim from an imported sharḥ. Its
// own store rather than a kind inside `cards`, which is keyed for the
// translation cache — a card that was never generated has no cache key.
// 10 adds narratorProfiles, keyed by a unique id and indexed multiEntry on
// `namings`. Unlike biographyEntries — a few thousand short rows read whole —
// this store holds tens of thousands of full profiles, so a lookup must go
// through an index rather than load it.
// 11 adds shareRecords: what this device has published as a shared link. A few
// dozen tiny rows read whole, so no index. It holds each share's decryption
// key, which exists in no other place — see ShareRecord.
// 12 adds bookPlacements and libraryFolders: how the owner arranges the
// library (pins, a manual order, folders). Keyed by Shamela ID and kept off
// the Book record so a replaced book keeps its place — see BookPlacement. A
// few hundred tiny rows read whole, so no index.
// 13 adds hadithConfirmations: the owner's tap confirming which ḥadīth a quoted
// passage is, keyed by book, block and the quotation's folded words, so it
// survives a retranslation and serves every card over the same words. The
// owner's work on a book, like marks and cards: indexed by book, cleared with it
// and in the work backup — see HadithConfirmation.
// 14 adds quickTranslations: Reading mode's quick translations of whole
// paragraphs, rows shaped exactly like translation cards and indexed the same
// way (by book, by cache key), kept out of `cards` so they never crowd the card
// panel or its cache. The owner's work on a book, like cards: cleared with it,
// kept on a replacement, in the work backup — see QuickTranslation.
// 15 adds matnSharhLinks: a matn linked to its sharḥ, with the matches between
// them and the owner's choices where the matcher was not sure. Keyed by both
// Shamela IDs and, like bookPlacements, not per book, so a book deleted or
// replaced keeps its links. In the work backup — see MatnSharhLink.
// 16 adds shareVisits: a visitor's places and translations in a matn and sharḥ
// shared with them. Not per book, not in the work backup, and the one store the
// whole-tablet transfer passes over — see ShareVisitRow.
// 17 adds masalaCards: masāʾil the owner saved while reading, with every answer
// given since. Not per book, like matnSharhLinks, so a card outlives its book,
// and in the work backup — see MasalaCard.
export const DB_VERSION = 17;

export interface Schema extends DBSchema {
  books: { key: string; value: Book };
  tocNodes: { key: string; value: TocNode; indexes: { byBook: string } };
  pages: {
    key: string;
    value: Page;
    indexes: { byBook: string; byBookPage: [string, number] };
  };
  blocks: {
    key: string;
    value: Block;
    indexes: { byBook: string; byPage: string; byBookOrder: [string, number] };
  };
  entities: {
    key: string;
    value: Entity;
    indexes: { byBook: string; byStartBlock: string };
  };
  dictionaryEntries: {
    key: string;
    value: DictionaryEntry;
    indexes: { byBook: string; byRoot: string };
  };
  marks: {
    key: string;
    value: Mark;
    indexes: { byBook: string; byStartBlock: string };
  };
  cards: {
    key: string;
    value: TranslationCard;
    indexes: { byBook: string; byCacheKey: string };
  };
  // Sources cards and the Explain cards made before them (ResearchCard): a
  // Sources card is a new kind, not a new store, so no version bump (the
  // owner's order of 2026-12-02: "Reuse the cards store if you can"). Its rows
  // are keyed and indexed exactly as an explanation's.
  explanationCards: {
    key: string;
    value: ResearchCard;
    indexes: { byBook: string };
  };
  // Indexed by the book being READ, not the commentary quoted: a card is
  // anchored in the reader's own book, and that is what a delete has to follow.
  sharhCards: {
    key: string;
    value: SharhCard;
    indexes: { byBook: string };
  };
  hadithConfirmations: {
    key: string;
    value: HadithConfirmation;
    indexes: { byBook: string };
  };
  quickTranslations: {
    key: string;
    value: QuickTranslation;
    indexes: { byBook: string; byCacheKey: string };
  };
  narratorProfiles: {
    key: string;
    value: StoredNarratorProfile;
    indexes: { byNaming: string; byShard: string };
  };
  shareRecords: { key: string; value: ShareRecord };
  bookPlacements: { key: number; value: BookPlacement };
  libraryFolders: { key: string; value: LibraryFolder };
  matnSharhLinks: {
    key: [number, number];
    value: MatnSharhLink;
    indexes: { bySharh: number };
  };
  shareVisits: { key: [string, string, string]; value: ShareVisitRow };
  masalaCards: { key: string; value: MasalaCard; indexes: { byBook: number } };
  wordGlosses: { key: string; value: WordGloss };
  qulResources: { key: string; value: QulResource };
  qulEntries: {
    key: string;
    value: QulEntry;
    indexes: { byResource: string; byResourceKey: [string, string] };
  };
  qulCompilations: { key: string; value: QulCompilation };
  biographyEntries: {
    key: string;
    value: BiographyEntry;
    indexes: { byBook: string };
  };
  profiles: { key: string; value: TranslationProfile };
  glossary: { key: string; value: GlossaryEntry };
  quranVerses: { key: string; value: QuranVerse };
  hadiths: { key: string; value: HadithRecord };
  crawlStates: { key: string; value: CrawlState };
  positions: { key: string; value: ReadingPosition };
  settings: { key: string; value: AppSettings & { key: string } };
}

interface IndexSpec<S extends StoreNames<Schema>> {
  name: IndexNames<Schema, S>;
  keyPath: string | string[];
  multiEntry?: true;
}

interface StoreSpec<S extends StoreNames<Schema>> {
  keyPath: string | string[];
  indexes?: readonly IndexSpec<S>[];
  /** How a database opened at oldVersion >= 1 gets this store. */
  onUpgrade: 'assumed' | 'if-missing' | 'recreate';
  /**
   * Rows filed under a book, cleared with it by `deleteBook`. Only a store
   * with a `byBook` index can carry it: that index is what the clearing walks.
   */
  perBook?: 'byBook' extends IndexNames<Schema, S> ? true : never;
  /** Neither sent by a whole-tablet transfer nor emptied by receiving one. */
  staysOnDevice?: true;
}

/**
 * Every store, its key path and its indexes, in the order a fresh install
 * creates them and an upgrade walks them. Typed against `Schema`, so a store
 * the table misses, a store `Schema` does not know, or an index name `Schema`
 * does not list fails `tsc`.
 * Added in restructure Phase 4 step 4j (docs/refactor/plans/phase4-storage.md,
 * Design §2); the comments are the fresh-install branch's, moved verbatim.
 */
const TABLE = {
  books: { keyPath: 'id', onUpgrade: 'assumed' },
  tocNodes: {
    keyPath: 'id',
    indexes: [{ name: 'byBook', keyPath: 'bookId' }],
    onUpgrade: 'assumed',
    perBook: true,
  },
  pages: {
    keyPath: 'id',
    indexes: [
      { name: 'byBook', keyPath: 'bookId' },
      { name: 'byBookPage', keyPath: ['bookId', 'pageIndex'] },
    ],
    onUpgrade: 'assumed',
    perBook: true,
  },
  blocks: {
    keyPath: 'id',
    indexes: [
      { name: 'byBook', keyPath: 'bookId' },
      { name: 'byPage', keyPath: 'pageId' },
      { name: 'byBookOrder', keyPath: ['bookId', 'order'] },
    ],
    onUpgrade: 'assumed',
    perBook: true,
  },
  entities: {
    keyPath: 'id',
    indexes: [
      { name: 'byBook', keyPath: 'bookId' },
      { name: 'byStartBlock', keyPath: 'startBlockId' },
    ],
    onUpgrade: 'recreate',
    perBook: true,
  },
  dictionaryEntries: {
    keyPath: 'id',
    indexes: [
      { name: 'byBook', keyPath: 'bookId' },
      { name: 'byRoot', keyPath: 'root' },
    ],
    onUpgrade: 'if-missing',
    perBook: true,
  },
  // Indexed by startBlockId so the virtualized reader can look up the
  // marks for the blocks on screen without scanning thousands.
  marks: {
    keyPath: 'id',
    indexes: [
      { name: 'byBook', keyPath: 'bookId' },
      { name: 'byStartBlock', keyPath: 'startBlockId' },
    ],
    onUpgrade: 'if-missing',
    perBook: true,
  },
  cards: {
    keyPath: 'id',
    indexes: [
      { name: 'byBook', keyPath: 'bookId' },
      { name: 'byCacheKey', keyPath: 'cacheKey' },
    ],
    onUpgrade: 'assumed',
    perBook: true,
  },
  explanationCards: {
    keyPath: 'id',
    indexes: [{ name: 'byBook', keyPath: 'bookId' }],
    onUpgrade: 'if-missing',
    perBook: true,
  },
  // Retrieved commentary. Its own store rather than a kind inside
  // `cards`, because that store is keyed for the translation cache —
  // byCacheKey — and a card that was never generated has no cache key.
  sharhCards: {
    keyPath: 'id',
    indexes: [{ name: 'byBook', keyPath: 'bookId' }],
    onUpgrade: 'if-missing',
    perBook: true,
  },
  // The owner's confirmed ḥadīth per quoted passage (version 13). Per book,
  // as marks and cards are: work on a book's own blocks, cleared with it and
  // kept when the book is replaced (`adoptStagedBook`'s work stores).
  hadithConfirmations: {
    keyPath: 'key',
    indexes: [{ name: 'byBook', keyPath: 'bookId' }],
    onUpgrade: 'if-missing',
    perBook: true,
  },
  // Reading mode's quick translations (version 14). Indexed as `cards` is,
  // by book for the Quick tab and a delete, by cache key for the lookup a
  // tap makes before it asks the model. Per book: work on a book's own
  // blocks, cleared with it and kept when the book is replaced.
  quickTranslations: {
    keyPath: 'id',
    indexes: [
      { name: 'byBook', keyPath: 'bookId' },
      { name: 'byCacheKey', keyPath: 'cacheKey' },
    ],
    onUpgrade: 'if-missing',
    perBook: true,
  },
  // Imported narrator profiles. `byNaming` is multiEntry over every form a
  // man is cited under, so a short mention in a commentary reaches a
  // profile filed under a twelve-word nasab in one indexed read.
  narratorProfiles: {
    keyPath: 'id',
    indexes: [
      { name: 'byNaming', keyPath: 'namings', multiEntry: true },
      { name: 'byShard', keyPath: 'shard' },
    ],
    onUpgrade: 'if-missing',
  },
  // Shared chapters this device published. No index: there are a few
  // dozen at most and Settings reads all of them at once.
  shareRecords: { keyPath: 'id', onUpgrade: 'if-missing' },
  // The library's arrangement (version 12). Not per book: keyed by Shamela
  // ID and kept when a book is deleted or replaced, which is the point of it
  // (see BookPlacement). No index: the Library reads both stores whole, and a
  // folder's delete walks the placements, a few hundred rows at most.
  bookPlacements: { keyPath: 'shamelaId', onUpgrade: 'if-missing' },
  libraryFolders: { keyPath: 'id', onUpgrade: 'if-missing' },
  // A matn's links to its sharḥs (version 15). Not per book, as the two above.
  // The key begins with the matn, so a matn's rows are one range of it; the
  // index finds them from the sharḥ. An index because a row holds a whole
  // book's matches, too much to read every row for.
  matnSharhLinks: {
    keyPath: ['matnShamelaId', 'sharhShamelaId'],
    indexes: [{ name: 'bySharh', keyPath: 'sharhShamelaId' }],
    onUpgrade: 'if-missing',
  },
  // A visitor's own places and translations in a shared matn and sharḥ
  // (version 16). The key begins with the share, so a visit is one range of it
  // and needs no index.
  shareVisits: { keyPath: ['shareId', 'kind', 'id'], onUpgrade: 'if-missing', staysOnDevice: true },
  // Saved masāʾil (version 17). Not per book, so without the flag though it has
  // a `byBook` index: that one is on the Shamela ID, for the cards of one book.
  masalaCards: {
    keyPath: 'id',
    indexes: [{ name: 'byBook', keyPath: 'shamelaId' }],
    onUpgrade: 'if-missing',
  },
  wordGlosses: { keyPath: 'word', onUpgrade: 'if-missing' },
  // One store for all four QUL resource kinds. They share a shape — key
  // in, record out — so a single compound index serves every lookup and
  // deleting a resource is one range delete rather than four.
  qulResources: { keyPath: 'id', onUpgrade: 'if-missing' },
  qulEntries: {
    keyPath: 'id',
    indexes: [
      { name: 'byResource', keyPath: 'resourceId' },
      { name: 'byResourceKey', keyPath: ['resourceId', 'key'] },
    ],
    onUpgrade: 'if-missing',
  },
  qulCompilations: { keyPath: 'cacheKey', onUpgrade: 'if-missing' },
  // Derived from each book's contents, so indexed only by book: a lookup
  // reads every imported biographical work anyway, and there are three of
  // them at most.
  biographyEntries: {
    keyPath: 'id',
    indexes: [{ name: 'byBook', keyPath: 'bookId' }],
    onUpgrade: 'if-missing',
    // Its absence here was not harmless. Re-importing a biographical work left
    // the old index in place, and `ensureBiographyIndexes` only builds for a book
    // with NO entries — so the stale rows survived and kept pointing at page
    // indices from the previous import. That is what produced "the entry is on a
    // page that has not been fetched yet" for a book that was fully imported.
    perBook: true,
  },
  profiles: { keyPath: 'id', onUpgrade: 'assumed' },
  glossary: { keyPath: 'id', onUpgrade: 'assumed' },
  quranVerses: { keyPath: 'reference', onUpgrade: 'assumed' },
  hadiths: { keyPath: 'reference', onUpgrade: 'assumed' },
  crawlStates: { keyPath: 'bookId', onUpgrade: 'assumed' },
  positions: { keyPath: 'bookId', onUpgrade: 'assumed' },
  settings: { keyPath: 'key', onUpgrade: 'assumed' },
} satisfies { readonly [S in StoreNames<Schema>]: StoreSpec<S> };

/**
 * The same table, typed one spec per store for the code that walks it. Two
 * names because `BookStore` needs `TABLE`'s literal `perBook: true` entries,
 * and the walks need each entry seen as `StoreSpec<S>` of its own store.
 */
export const STORES: { readonly [S in StoreNames<Schema>]: StoreSpec<S> } = TABLE;

/**
 * Every store that files its rows under a book, and so must be cleared with it.
 *
 * Listed here rather than inline so that adding a per-book store is one line
 * away from being cleaned up too — `biographyEntries` was missed exactly
 * because the list was buried in the body of `deleteBook`.
 */
export const BOOK_STORES: readonly BookStore[] = (
  Object.keys(STORES) as StoreNames<Schema>[]
).filter(
  // The predicate is what `BookStore` says, read from the same entries.
  (name): name is BookStore => STORES[name].perBook === true,
);

export type BookStore = {
  [S in StoreNames<Schema>]: (typeof TABLE)[S] extends { perBook: true } ? S : never;
}[StoreNames<Schema>];

// `BookStore` was written out by hand until step 4l; this keeps it the same
// names (eleven since version 13 added hadithConfirmations, twelve since
// version 14 added quickTranslations), so `purgeIndex` still refuses any
// other store. It fails `tsc` if a flag is added or dropped without this line
// changing with it.
true satisfies SameUnion<
  BookStore,
  | 'tocNodes'
  | 'pages'
  | 'blocks'
  | 'entities'
  | 'dictionaryEntries'
  | 'marks'
  | 'cards'
  | 'explanationCards'
  | 'sharhCards'
  | 'hadithConfirmations'
  | 'quickTranslations'
  | 'biographyEntries'
>;

/** `true` when two unions hold exactly the same members; for compile-time checks. */
export type SameUnion<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

/**
 * Creates one store from its table entry: the key path, then each index in
 * listed order, with an options object only where `multiEntry` is set — the
 * same calls the hand-written fresh branch made. Generic over the store, and
 * reading the entry itself, so `tsc` ties each index name to that store.
 */
function createStore<S extends StoreNames<Schema>>(db: IDBPDatabase<Schema>, name: S): void {
  const spec: StoreSpec<S> = STORES[name];
  const store = db.createObjectStore(name, { keyPath: spec.keyPath });
  for (const index of spec.indexes ?? []) {
    if (index.multiEntry) {
      store.createIndex(index.name, index.keyPath, { multiEntry: true });
    } else {
      store.createIndex(index.name, index.keyPath);
    }
  }
}

/**
 * The `upgrade` callback `IdbStorageAdapter.init` passes to `openDB`: the
 * existing-database branch, then the fresh-install branch. Moved verbatim from
 * the callback's body in restructure Phase 4 step 4c; since step 4j the
 * fresh-install branch is a loop over `STORES`, and since step 4k the
 * existing-database branch is one too.
 */
export function upgradeDatabase(db: IDBPDatabase<Schema>, oldVersion: number): void {
  if (oldVersion >= 1) {
    // Upgrading an existing database: only touch what changed. Blocks,
    // cards, marks and the glossary are left exactly as they are.
    // Entities are derived, so that store is dropped and rebuilt by
    // detection rather than migrated.
    //
    // The names are read once, before anything is created, and every guard
    // asks that snapshot. Each `if-missing` store is guarded by its own name.
    // Until lane C the three QUL stores shared one guard, `qulResources`'s
    // (a `createdWith` field, kept from the one hand-written guard over all
    // three), so a database with `qulResources` but no `qulEntries` never got
    // `qulEntries`, and one with `qulEntries` but no `qulResources` could not
    // open at all: creating `qulEntries` again threw a ConstraintError and
    // aborted the upgrade (FOUND_ISSUES 21). Neither arises from the app's own
    // code; check D's three `odd-v10-without-*` databases pin them. Creation
    // follows the table's order; it cannot be observed, since store and index
    // names are listed sorted and a failed creation aborts the whole upgrade.
    const existing = new Set(db.objectStoreNames);
    for (const name of Object.keys(STORES) as StoreNames<Schema>[]) {
      const spec = STORES[name];
      if (spec.onUpgrade === 'recreate') {
        if (existing.has(name)) db.deleteObjectStore(name);
        createStore(db, name);
      } else if (spec.onUpgrade === 'if-missing' && !existing.has(name)) {
        createStore(db, name);
      }
    }
    return;
  }

  for (const name of Object.keys(STORES) as StoreNames<Schema>[]) {
    createStore(db, name);
  }
}
