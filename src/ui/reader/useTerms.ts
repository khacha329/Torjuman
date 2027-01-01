import { useEffect, useLayoutEffect, useState } from 'react';
import type { StorageAdapter } from '../../platform/storage/StorageAdapter';
import { termsOfSelection, type TermHit } from '../../qul/terms';
import { loadTermGlossary, type TermGlossary } from '../../qul/termsFile';
import type { Block, TermCard } from '../../types';
import { readSelection, type SelectionAnchor, type SelectionPeek } from './selection';

// The imported glossary of technical terms in the reader (docs/plans/terms.md):
// held in memory for the session, as the dictionary is, and asked only about
// words the reader selects.

/** Null until it is loaded, where none is imported, and in a shared view. */
export function useTermGlossary(storage: StorageAdapter): TermGlossary | null {
  const [glossary, setGlossary] = useState<TermGlossary | null>(null);
  useEffect(() => {
    let current = true;
    void loadTermGlossary(storage).then((loaded) => {
      if (current) setGlossary(loaded);
    });
    return () => {
      current = false;
    };
  }, [storage]);
  return glossary;
}

/** The terms a resolved selection asks about. One paragraph only: no term runs on into the next. */
export function termsAt(glossary: TermGlossary | null, blocks: Block[], anchor: SelectionAnchor | null): TermHit[] {
  if (!glossary || !anchor || anchor.startBlockId !== anchor.endBlockId) return [];
  const block = blocks.find((entry) => entry.id === anchor.startBlockId);
  return block ? termsOfSelection(block.text, anchor.startOffset, anchor.endOffset, glossary.index) : [];
}

/** The cards of some hits, each once. */
export function cardsOf(glossary: TermGlossary | null, hits: TermHit[]): TermCard[] {
  return hits.flatMap(({ key }) => glossary?.cards.get(key) ?? []);
}

/** The cards of a word no selection stands for: a double-tap measured at its point. */
export function cardsOfWord(glossary: TermGlossary | null, word: string): TermCard[] {
  return glossary ? cardsOf(glossary, termsOfSelection(word, 0, word.length, glossary.index)) : [];
}

const NONE: TermHit[] = [];

/**
 * The same for the selection that stands now, so the rail knows what to offer.
 * Read each time the selection is peeked at; the action resolves it again. In a
 * layout effect, so that the rail is not drawn first without its button.
 */
export function useSelectionTerms(selection: Pick<SelectionPeek, 'active' | 'shortSelection'>, glossary: TermGlossary | null, blocks: Block[]): TermHit[] {
  const [hits, setHits] = useState(NONE);
  useLayoutEffect(() => {
    const found = glossary && selection.active && selection.shortSelection ? termsAt(glossary, blocks, readSelection(blocks)) : NONE;
    setHits(found.length > 0 ? found : NONE);
  }, [selection, glossary, blocks]);
  return hits;
}
