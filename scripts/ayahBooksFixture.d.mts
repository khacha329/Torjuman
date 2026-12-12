// Types for ayahBooksFixture.mjs, for scripts/verify-share-core.ts, as
// tafsirFixture.d.mts declares its own: tsconfig.scripts.json has no allowJs.
// Only what the core check reads is declared.

import type { FixtureRows } from './tafsirFixture.mjs';

export declare const LONG_BOOK: string;
export declare const GENERIC_BOOK: string;
export declare const LONG_SURAHS: { number: number; name: string; ayat: number }[];
export declare const LONG_SURAH: number;
export declare const SHORT_SURAH: number;
export declare const RUN: { first: number; last: number };
export declare const PAST_RUN: { first: number; last: number };
export declare const PAST_RUN_START: string;
export declare const HIZB_IN_RUN: number;
export declare const LONG_BLOCKS_BY_SURAH: Map<number, string[]>;
export declare const LONG_LEMMAS: Map<string, string>;
export declare function longRows(): FixtureRows;
export declare function genericRows(): FixtureRows;
