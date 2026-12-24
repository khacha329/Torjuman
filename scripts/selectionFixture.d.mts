// Types for selectionFixture.mjs.
//
// vite.config.ts imports the fixture for the dev server's fixture route, and
// tsconfig.node.json, which checks that file, is strict and has no allowJs:
// an untyped .mjs import there fails `tsc -b` with TS7016. The rows are
// typed loosely (a store name to plain objects) on purpose: they are written
// raw into IndexedDB, as a transfer writes them, and the app's own types are
// in tsconfig.app.json's world, not this one's.

/** Rows by store name, written raw: `{ store: [row, …] }`. */
export type FixtureRows = Record<string, Record<string, unknown>[]>;

export declare const BOOK: string;
export declare const BLOCKS: number;
export declare const NAME_BLOCK: number;
export declare const NAME: string;
export declare const HONORIFIC: string;
export declare function textOf(index: number): string;
export declare const blockId: (index: number) => string;
export declare const MARKED_BLOCK: number;
export declare const MARKED_WORDS: string;
export declare const MARKED_START: number;
export declare const MARKED_END: number;
export declare function selectionRows(): FixtureRows;

export declare const RENDERED_BOOK: string;
export declare const renderedId: (index: number) => string;
export declare const RADI: string;
export declare const RAHIMA: string;
export declare const SALLA: string;
export declare const JALLA: string;
export declare const RENDERED_TEXTS: readonly string[];
export declare function at(index: number, phrase: string): number;
export declare const after: (index: number, phrase: string) => number;
export declare const SEARCH_WORD: string;
export declare const SEARCH_BLOCK: number;
export declare const WORD: string;
export declare const WORD_BLOCK: number;
export declare const RENDERED_DICTIONARY: string;
export declare function renderedRows(): FixtureRows;

export declare const CONTENTS_BOOK: string;
/** A page's heading, the titles above it first, and the page's first paragraph. */
export interface ContentsPlace {
  titles: string[];
  blockId: string;
}
export declare function contentsBook(): { rows: FixtureRows; places: ContentsPlace[] };

/** Where the harness aims: a word by block and offsets, or an honorific's drawn words. */
export interface DeviceTarget {
  blockId: string;
  start: number;
  end: number;
  drawn?: boolean;
}

export interface DeviceFixture {
  /** The books it holds, the scrolling book first. */
  books: string[];
  rows: FixtureRows;
  targets: Record<string, DeviceTarget>;
}

export declare const DEVICE_TARGETS: Record<string, DeviceTarget>;
export declare function contentsFixture(): DeviceFixture;
export declare function deviceFixture(): DeviceFixture;
export declare const FIXTURE_NAMES: readonly string[];
export declare function fixture(name: string): DeviceFixture | null;
