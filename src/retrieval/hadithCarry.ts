import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import type { HadithConfirmation, HadithJsonEntry, QulResource } from '../types';
import { letterFold } from '../lib/arabic';
import { composeEnglish, hadithJsonCollection, hadithResourceFor } from './hadithJson';
import { choiceIdentity, namedCollection } from './hadithChoices';

// Carrying the owner's confirmations across a re-import (docs/plans/
// sunnah-dump-import.md, step 5's design, as revised by the storage review).
//
// A confirmation (FOUND_ISSUES 137) names the ḥadīth the owner picked by the
// name a candidate had: «a ḥadīth of Ṣaḥīḥ Muslim» at position 92, «Riyāḍ
// aṣ-Ṣāliḥīn 60», or, under a dump import, «Ṣaḥīḥ Muslim 8a» with its `urn`.
// Replacing a collection's import renumbers its entries, so the row would
// name another ḥadīth. Here each row is found in the import it was made
// under, paired by text into the new one, and renamed as the new one names
// it; a row that does not pair is dropped and counted, never pointed at a
// guess (the owner's answer to Q8). Nothing is written here: the import
// writes the plan in one compare-and-set transaction.
//
// A row is read only against the numbering it was made under. A row with no
// `urn` has a hadith-json position, which is read in a position-numbered
// import only; read in a dump import it names another ḥadīth, so without one
// the row is left as it is (and under `confirmationNames` it confirms only
// the old cards it came from).

/** Share of the old entry's four-word runs the paired entry must hold (Part 1's vote). */
const PAIR_SHARE = 0.6;

/** Rows per `getQulEntries` when an old import is read whole, as the index self-heal reads them. */
const READ_BATCH = 500;

export interface ConfirmationCarry {
  /** The compare-and-set changes: `next` null drops the row. */
  changes: { key: string; expected: HadithConfirmation; next: HadithConfirmation | null }[];
  /** Rows renamed to the new import (written only where the name, position or urn changes). */
  carried: number;
  /** Rows whose old entry was found but did not pair into the new import: dropped (Q8). */
  dropped: number;
  /** Rows not this import's to carry: left as they are. */
  left: number;
}

const EMPTY: ConfirmationCarry = { changes: [], carried: 0, dropped: 0, left: 0 };

/** Every distinct run of four folded words: the vote's ballots. */
function fourWordRuns(arabic: string): Set<string> {
  const words = letterFold(arabic).split(' ').filter(Boolean);
  const runs = new Set<string>();
  for (let i = 0; i + 4 <= words.length; i++) runs.add(words.slice(i, i + 4).join(' '));
  return runs;
}

const sameEnglish = (a: HadithJsonEntry, b: HadithJsonEntry) =>
  composeEnglish(a).replace(/\s+/g, ' ') === composeEnglish(b).replace(/\s+/g, ' ');

/**
 * Each old entry's match in `entries`, by Part 1's four-word vote, or null.
 * Every four-word run of the folded Arabic votes for the entries that hold
 * it; the top must hold PAIR_SHARE of the old entry's runs. A tie at the top
 * is a verbatim repeat: the one with the same English is taken, else the one
 * at the old position. An old entry under four words has no runs: the entry
 * with the very same folded Arabic is taken, by the same tie rules (review of
 * 6173594: such an entry was dropped even on re-importing the same file).
 * The runs are built for the old entries only, and `entries` scanned once.
 * Exported for scripts/measure-sunnah-carry.ts, which measures this very rule
 * on the real files.
 */
export function pairByText(
  olds: readonly HadithJsonEntry[],
  entries: readonly HadithJsonEntry[],
): Map<HadithJsonEntry, HadithJsonEntry | null> {
  const ballots = new Map<string, HadithJsonEntry[]>();
  const runCount = new Map<HadithJsonEntry, number>();
  const short = new Map<string, HadithJsonEntry[]>();
  for (const old of olds) {
    const runs = fourWordRuns(old.arabic);
    runCount.set(old, runs.size);
    if (runs.size === 0) {
      // An entry with no letters at all pairs with nothing (it would match every other such).
      const folded = letterFold(old.arabic).trim();
      if (folded !== '') (short.get(folded) ?? short.set(folded, []).get(folded)!).push(old);
    }
    for (const run of runs) (ballots.get(run) ?? ballots.set(run, []).get(run)!).push(old);
  }
  const votes = new Map<HadithJsonEntry, Map<HadithJsonEntry, number>>();
  const same = new Map<HadithJsonEntry, HadithJsonEntry[]>();
  if (ballots.size > 0 || short.size > 0) {
    for (const entry of entries) {
      for (const old of short.get(letterFold(entry.arabic).trim()) ?? []) (same.get(old) ?? same.set(old, []).get(old)!).push(entry);
      if (ballots.size === 0) continue;
      for (const run of fourWordRuns(entry.arabic)) {
        for (const old of ballots.get(run) ?? []) {
          const tally = votes.get(old) ?? votes.set(old, new Map()).get(old)!;
          tally.set(entry, (tally.get(entry) ?? 0) + 1);
        }
      }
    }
  }
  const settle = (old: HadithJsonEntry, tied: HadithJsonEntry[]): HadithJsonEntry | null => {
    if (tied.length === 1) return tied[0];
    const english = tied.filter((entry) => sameEnglish(entry, old));
    if (english.length === 1) return english[0];
    // Among the English matches where there are several, else among all tied.
    return (english.length > 1 ? english : tied).find((entry) => entry.number === old.number) ?? null;
  };
  const out = new Map<HadithJsonEntry, HadithJsonEntry | null>();
  for (const old of olds) {
    const runs = runCount.get(old) ?? 0;
    if (runs === 0) {
      out.set(old, settle(old, same.get(old) ?? []) ?? null);
      continue;
    }
    const tally = votes.get(old);
    let top = 0;
    for (const count of tally?.values() ?? []) if (count > top) top = count;
    if (!tally || top / runs < PAIR_SHARE) {
      out.set(old, null);
      continue;
    }
    out.set(old, settle(old, [...tally].filter(([, count]) => count === top).map(([entry]) => entry)));
  }
  return out;
}

/** The confirmations of `slug` in the new import's terms. Reads; writes nothing. */
export async function planConfirmationCarry(
  storage: StorageAdapter,
  slug: string,
  /** The new import's entries, by position (1 … N): the inspection's, in memory. */
  entries: readonly HadithJsonEntry[],
): Promise<ConfirmationCarry> {
  const rows = (await storage.listHadithConfirmations()).filter((row) => namedCollection(row.name)?.slug === slug);
  if (rows.length === 0) return EMPTY;

  // The imports present before this one is written: the newest of the
  // collection (a row with `urn` was made under a dump import), and the
  // newest position-numbered one (a row without was made under hadith-json).
  const resources = (await storage.listQulResources()).filter(
    (resource) => resource.kind === 'hadith-json' && resource.collection === slug,
  );
  const newestOther = hadithResourceFor(resources, slug);
  const newestByPosition = hadithResourceFor(
    resources.filter((resource) => resource.numbering !== 'sunnah'),
    slug,
  );
  const byUrn = new Map<number, HadithJsonEntry>();
  for (const entry of entries) if (entry.urn !== undefined) byUrn.set(entry.urn, entry);

  // The old dump's entries for the urns the new import lacks, read once in
  // batches; only those are kept (review of 6173594: not the whole import).
  const wanted = new Set(
    rows.filter((row) => row.urn !== undefined && !byUrn.has(row.urn)).map((row) => row.urn as number),
  );
  let oldByUrn: Map<number, HadithJsonEntry> | null = null;
  const readOldByUrn = async (resource: QulResource) => {
    if (oldByUrn) return oldByUrn;
    oldByUrn = new Map();
    for (let from = 1; from <= resource.entryCount; from += READ_BATCH) {
      const keys: string[] = [];
      for (let n = from; n < from + READ_BATCH && n <= resource.entryCount; n++) keys.push(`${slug}:${n}`);
      for (const row of await storage.getQulEntries(resource.id, keys)) {
        if (row.value.t === 'hadith-json' && row.value.urn !== undefined && wanted.has(row.value.urn)) oldByUrn.set(row.value.urn, row.value);
      }
    }
    return oldByUrn;
  };

  // Each row: the new entry it names already (by urn), or the old entry to
  // pair by text, or nothing (left).
  const direct = new Map<HadithConfirmation, HadithJsonEntry>();
  const toPair = new Map<HadithConfirmation, HadithJsonEntry>();
  let left = 0;
  const citable = hadithJsonCollection(slug)?.citableNumbers === true;
  for (const row of rows) {
    if (row.urn !== undefined) {
      const same = byUrn.get(row.urn);
      if (same) {
        direct.set(row, same);
        continue;
      }
      const old = newestOther?.numbering === 'sunnah' ? (await readOldByUrn(newestOther)).get(row.urn) : undefined;
      if (old) toPair.set(row, old);
      else left++;
      continue;
    }
    // A hadith-json position: `position`, or for Riyāḍ and the Forty the
    // number in the name: the hadith-json position the row was made under
    // (its name printed that position). Paired by text, so Riyāḍ's 123 and
    // 132, which the two datasets have in each other's place, go where their text is.
    const named = citable ? /\s(\d+)$/.exec(row.name) : null;
    const position = row.position ?? (named ? Number(named[1]) : undefined);
    if (position === undefined || !newestByPosition) {
      left++;
      continue;
    }
    const [found] = await storage.getQulEntries(newestByPosition.id, [`${slug}:${position}`]);
    if (found?.value.t === 'hadith-json') toPair.set(row, found.value);
    else left++;
  }

  const pairs = pairByText([...new Set(toPair.values())], entries);
  const paired = (_row: HadithConfirmation, old: HadithJsonEntry) => pairs.get(old) ?? null;

  const changes: ConfirmationCarry['changes'] = [];
  let carried = 0;
  let dropped = 0;
  const rename = (row: HadithConfirmation, entry: HadithJsonEntry) => {
    carried++;
    const { name, position, urn } = choiceIdentity(slug, entry);
    if (row.name === name && row.position === position && row.urn === urn) return;
    // Rebuilt, not spread over the old fields: a new entry with no `urn` (a
    // dump replaced by hadith-json) must drop it.
    const next: HadithConfirmation = {
      key: row.key,
      bookId: row.bookId,
      blockId: row.blockId,
      quote: row.quote,
      name,
      ...(position !== undefined ? { position } : {}),
      ...(urn !== undefined ? { urn } : {}),
      confirmedAt: row.confirmedAt,
    };
    changes.push({ key: row.key, expected: row, next });
  };
  for (const [row, entry] of direct) rename(row, entry);
  for (const [row, old] of toPair) {
    const entry = paired(row, old);
    if (entry) rename(row, entry);
    else {
      dropped++;
      changes.push({ key: row.key, expected: row, next: null });
    }
  }
  return { changes, carried, dropped, left };
}
