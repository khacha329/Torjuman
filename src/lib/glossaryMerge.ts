import { normalize } from './arabic';
import type { GlossaryEntry } from '../types';

// The glossary import's merge rule, moved out of Settings → Glossary →
// Import JSON (ui/settings/GlossaryTable.tsx) as a pure function (step 2a of
// docs/plans/tester-bundle.md), so the starter pack merges a glossary by the
// same rule. It yields one entry at a time and the caller writes each before
// asking for the next, as the loop did: a row that makes the merge throw
// leaves the rows before it written, and each new entry's time (its id's and
// `addedAt`) is read between the writes, as before.

/** One row of an imported file. Both key spellings are accepted. */
export interface ImportedRow {
  arabic?: string;
  ar?: string;
  english?: string;
  en?: string;
  note?: string | null;
}

/** The counts, the generator's return value once every row is read. */
export interface GlossaryMergeCounts {
  added: number;
  updated: number;
  skipped: number;
}

/**
 * Bulk import. Existing terms are matched on the normalized Arabic — the
 * same fold search uses — so ة/ه and ى/ي variants update the entry that is
 * already there instead of quietly creating a second one for the same term.
 *
 * Yields the entries to put, in the order the rows came; a term twice in the
 * file is yielded twice, the second over the first.
 *
 * `now` is a clock, called once per new entry, not one time for the whole
 * import: the loop this came from read `Date.now()` for each, and one number
 * for all would give every new entry the same `addedAt`.
 */
export function* mergeGlossary(
  existingEntries: readonly GlossaryEntry[],
  rows: readonly ImportedRow[],
  { now, newId }: { now: () => number; newId: () => string },
): Generator<GlossaryEntry, GlossaryMergeCounts, void> {
  const existing = new Map<string, GlossaryEntry>();
  for (const entry of existingEntries) existing.set(normalize(entry.arabic), entry);

  let added = 0;
  let updated = 0;
  let skipped = 0;

  for (const row of rows) {
    const term = (row.arabic ?? row.ar ?? '').trim();
    const gloss = (row.english ?? row.en ?? '').trim();
    if (term === '' || gloss === '') {
      skipped++;
      continue;
    }

    const key = normalize(term);
    const previous = existing.get(key);
    const entry: GlossaryEntry = {
      // Reusing the id keeps this an update rather than a duplicate.
      id: previous?.id ?? newId(),
      arabic: term,
      english: gloss,
      note: row.note && String(row.note).trim() !== '' ? String(row.note).trim() : null,
      addedAt: previous?.addedAt ?? now(),
    };
    yield entry;
    existing.set(key, entry);
    if (previous) updated++;
    else added++;
  }

  return { added, updated, skipped };
}
