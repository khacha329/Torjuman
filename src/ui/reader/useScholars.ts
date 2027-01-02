import { useEffect, useState } from 'react';
import type { StorageAdapter } from '../../platform/storage/StorageAdapter';
import { scholarsOfSelection, type ScholarHit } from '../../qul/scholars';
import { loadScholars, type Scholarship } from '../../qul/scholarsFile';
import type { Block } from '../../types';
import type { SelectionAnchor } from './selection';

// The imported scholars in the reader (docs/plans/scholars.md): held in memory
// for the session, as the glossary is, and asked only when Biography is pressed
// or a marked name is tapped.

/** A name as the page writes it, and whose it may be. */
export interface NamedHit extends ScholarHit {
  written: string;
}

export interface NamedScholars {
  hits: NamedHit[];
  scholarship: Scholarship;
}

/** What the biography sheet was opened for. */
export interface BiographyAsked {
  selection: string;
  anchor: HTMLElement;
  scholars: NamedScholars | null;
}

/** Null until it is loaded, where none is imported, and in a shared view. */
export function useScholarship(storage: StorageAdapter): Scholarship | null {
  const [scholarship, setScholarship] = useState<Scholarship | null>(null);
  useEffect(() => {
    let current = true;
    void loadScholars(storage).then((loaded) => {
      if (current) setScholarship(loaded);
    });
    return () => {
      current = false;
    };
  }, [storage]);
  return scholarship;
}

/** The names a stretch of one paragraph asks about, or null where there is none. */
export function scholarsAt(
  scholarship: Scholarship | null,
  blocks: Block[],
  at: Pick<SelectionAnchor, 'startBlockId' | 'startOffset' | 'endBlockId' | 'endOffset'>,
): NamedScholars | null {
  const block = at.startBlockId === at.endBlockId ? blocks.find((entry) => entry.id === at.startBlockId) : undefined;
  if (!scholarship || !block) return null;
  const hits = scholarsOfSelection(block.text, at.startOffset, at.endOffset, scholarship.index);
  return hits.length > 0 ? { scholarship, hits: hits.map((hit) => ({ ...hit, written: block.text.slice(hit.start, hit.end) })) } : null;
}
