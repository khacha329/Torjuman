// Types for matnSharhFixture.mjs, for scripts/verify-share-core.ts and
// scripts/verify-parsers.ts: only what they read, as tafsirFixture.d.mts explains.
import type { Block, Book, HadithJsonEntry, MatnSharhResult } from '../src/types';

export declare const READ_MATN: number;
export declare const READ_SHARH: number;
/** Shamela's id, the title, and the lines of each page. */
export declare const READ_BOOKS: [number, string, string[][]][];
/** Paragraphs of the matn, by what its sharḥ has on them. */
export declare const ONE: number;
export declare const QUOTED: number;
export declare const inventedHadith: (english: string) => HadithJsonEntry[];
export declare const sentence: (n: number) => string;
export declare const paragraphOf: (n: number) => string;
export declare const rowsOf: (book: [number, string, string[][]], n: number, whole?: boolean) => {
  books: [Book];
  pages: { id: string; pageIndex: number; volume: number; printPage: number }[];
  blocks: Block[];
};
/** The pair whose sharḥ quotes its matn, by what it has on each paragraph. */
export declare const QUOTE_BOOKS: [number, string, string[][]][];
export declare const CROWDED: number;
export declare const SPLIT: number;
export declare const MISSED: number;
export declare const UNSIGNED: number;
export declare const crowd: string[];
export declare const phraseWords: string[];
export declare const quotedParagraph: (n: number) => string;
export declare const quotingResult: () => MatnSharhResult;
