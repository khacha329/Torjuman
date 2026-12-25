// Types for matnSharhFixture.mjs, for scripts/verify-share-core.ts: only what
// it reads, as tafsirFixture.d.mts explains.
import type { Block, Book, HadithJsonEntry } from '../src/types';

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
