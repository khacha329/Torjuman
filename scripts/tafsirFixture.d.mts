// Types for tafsirFixture.mjs, for scripts/verify-share-core.ts.
//
// tsconfig.scripts.json is strict and has no allowJs, so an untyped .mjs
// import fails `tsc -b` with TS7016, as selectionFixture.d.mts explains for
// its own fixture. Only what the core check reads is declared; the Playwright
// part (verify-share.mjs) is plain JavaScript and needs none. The rows are
// typed loosely on purpose: they are written raw into IndexedDB, and the core
// check casts the two stores it reads to the app's own types.

/** Rows by store name, written raw: `{ store: [row, …] }`. */
export type FixtureRows = Record<string, Record<string, unknown>[]>;

export declare const BOOK: string;
export declare const SURAHS: { number: number; name: string; ayat: number }[];
export declare const SHARED_SURAH: number;
export declare const SHARED_NODE: string;
export declare const SHARED_BLOCKS: string[];
export declare const CROSS_REFERENCES: string[];
export declare const ENTITY_LEMMA: string;
export declare const RANGE_ENTITY: string;
export declare const EARLY_QUOTATION: string;
export declare const EARLY_QUOTATION_BLOCK: string;
export declare const PRECEDENCE_SURAH: number;
export declare const PRECEDENCE_FORMS: Record<number, string>;
export declare const OTHER_AYAH: string;
export declare const UNMARKED_HEADING: number;
export declare const UNLISTED_SURAH: number;
export declare const REQUOTED: string;
export declare const tocNodeId: (key: number | string) => string;
export declare const SUBENTRY_SURAH: number;
export declare const introNodeId: (surahNumber: number) => string;
export declare const ayatNodeId: (surahNumber: number) => string;
export declare const subentryNodeId: (surahNumber: number) => string;
export declare const RUB_STARTS_IN_BOOK: { rub: number; surah: number; ayah: number }[];
export declare const LEMMAS: { ayah: string; blockId: string }[];
/** Keyed by sūrah number, 0 for the preface, 'closing' for the closing chapter. */
export declare const BLOCKS_BY_SURAH: Map<number | 'closing', string[]>;
export declare const SEEDED_ENTITIES: [id: string, reference: string][];
export declare function tafsirRows(): FixtureRows;
