import { createContext, useContext } from 'react';
import type { Block, ShareReader } from '../types';
import type { SealedHadith } from '../retrieval/sealedHadith';
import type { Route } from './router';

// A shared matn and its sharḥ, while a student has them open
// (docs/plans/share-matn-sharh.md).
//
// It is a shared view, so everything `useReadOnly` hides is hidden here too.
// What differs from a shared chapter is asked of this context: the two books
// are read in Reading mode only, a tap translates, and there are no cards. A
// context and not a prop, for the reason readOnly.ts gives.

export interface SharedPair {
  matnId: string;
  sharhId: string;
  /**
   * What a tap translates with, or null: then nothing is translated. The
   * sealed Gemini key is here and in no store, and is gone when the page
   * closes. Never the student's own key in its place (CLAUDE.md, Never).
   */
  reader: ShareReader | null;
  /** One of the two books in this link's address, at its saved place or at a block. */
  routeTo: (bookId: string, blockId?: string) => Route;
  /** The ḥadīth the owner's app found in one of the two books: the only place their English comes from. */
  hadithOf: (bookId: string) => SealedHadith | undefined;
  /** What a paragraph's translation is kept under on the student's device. */
  keyFor: (block: Pick<Block, 'id' | 'text'>) => string;
}

export const SharedPairContext = createContext<SharedPair | null>(null);

/** Null everywhere except inside a shared matn and sharḥ. */
export function useSharedPair(): SharedPair | null {
  return useContext(SharedPairContext);
}

const inLibrary: SharedPair['routeTo'] = (bookId, blockId) => ({ name: 'reader', bookId, blockId });

/** The address of a book, at a block if one is named: the Library's, or the shared link's. */
export function useBookRoute(): SharedPair['routeTo'] {
  return useSharedPair()?.routeTo ?? inLibrary;
}
