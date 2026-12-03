import { newId } from '../lib/id';
import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import type { QulResource } from '../types';
import { HadithJsonFormatError, hadithNumbersKey, readHadithJson, type HadithJsonReading } from './hadithJson';
import { writeHadithIndex, type IndexProgress } from './hadithTextIndex';
import { planConfirmationCarry, type ConfirmationCarry } from './hadithCarry';

// Importing a hadith-json file: inspect, then commit.
//
// Split in two for the reason the QUL import is (qul/importResource.ts): these
// files are downloaded by hand from a repository that holds dozens of them, and
// "I picked the wrong one" is the likely mistake. Showing the collection, the
// count and a real excerpt before anything is written turns it into a cancelled
// dialog instead of a resource to hunt down and delete.

export interface HadithJsonInspection extends HadithJsonReading {
  fileName: string;
  byteSize: number;
}

export async function inspectHadithJsonFile(file: File): Promise<HadithJsonInspection> {
  let root: unknown;
  try {
    root = JSON.parse(await file.text());
  } catch {
    throw new HadithJsonFormatError(
      'That file is not JSON. hadith-json files are .json; if it arrived zipped, extract it first.',
    );
  }
  return { ...readHadithJson(root, file.name), fileName: file.name, byteSize: file.size };
}

/**
 * Write an inspected collection, replacing an earlier import of the same one.
 *
 * Rows go in before the resource row (which is what every lookup starts from),
 * so an interrupted import leaves rows nothing reads rather than a collection
 * that half-answers; on a failed write the partial rows are removed. The old
 * copy is deleted only after the new one is complete.
 *
 * The text index (retrieval/hadithTextIndex.ts) is built from the entries
 * already in memory and written with the rows, before the resource row, so it
 * follows the same rule; onProgress reports the build, which on Bukhārī is
 * the slow part.
 *
 * The owner's confirmations of this collection are carried across (plan step
 * 5, hadithCarry.ts): the plan is made inside the same `try`, before the
 * resource row, so a failure there touches nothing; it is written after the
 * resource row in one compare-and-set transaction, and a failure there
 * removes the new import, so the old one stays in use; only then are the old
 * imports deleted.
 */
export async function commitHadithJsonImport(
  storage: StorageAdapter,
  inspection: HadithJsonInspection,
  onProgress?: (progress: IndexProgress) => void,
): Promise<HadithJsonCommit> {
  const id = newId('qul');
  let carry: ConfirmationCarry;

  try {
    // In chunks, as the QUL import does: one transaction over ~1,900 rows of
    // text is where a tablet with a cold IndexedDB starts to stall.
    for (let index = 0; index < inspection.entries.length; index += 500) {
      await storage.putQulEntries(
        inspection.entries.slice(index, index + 500).map((entry) => ({
          id: `${id}|${entry.key}`,
          resourceId: id,
          key: entry.key,
          value: entry.value,
        })),
      );
    }
    await writeHadithIndex(
      storage,
      id,
      inspection.collection.slug,
      inspection.entries.map((entry) => entry.value),
      onProgress,
    );
    // A sunnah.com file's cited-number map, written like the index: beside
    // the rows, before the resource row, and outside `entries`, so
    // `entryCount` stays the number of ḥadīth rows (readers build the keys
    // `slug:1` … `slug:N` from it).
    if (inspection.sunnah) {
      const key = hadithNumbersKey(inspection.collection.slug);
      await storage.putQulEntries([{ id: `${id}|${key}`, resourceId: id, key, value: inspection.sunnah.numbers }]);
    }
    carry = await planConfirmationCarry(
      storage,
      inspection.collection.slug,
      inspection.entries.map((entry) => entry.value),
    );
  } catch (error) {
    await storage.deleteQulResource(id);
    throw error;
  }

  const resource: QulResource = {
    id,
    kind: 'hadith-json',
    name: inspection.name,
    fileName: inspection.fileName,
    byteSize: inspection.byteSize,
    entryCount: inspection.entries.length,
    format: 'json',
    importedAt: Date.now(),
    collection: inspection.collection.slug,
    ...(inspection.sunnah
      ? {
          numbering: 'sunnah' as const,
          sourceUpdatedAt: inspection.sunnah.sourceUpdatedAt,
          // Absent, not '', when the file does not state it: an unknown age (step 6).
          ...(inspection.sunnah.sourceConvertedAt ? { sourceConvertedAt: inspection.sunnah.sourceConvertedAt } : {}),
          honorifics: inspection.sunnah.honorifics,
        }
      : {}),
  };
  await storage.putQulResource(resource);

  let skipped: number;
  try {
    ({ skipped } = await storage.rewriteHadithConfirmations(carry.changes));
  } catch (error) {
    // Nothing was written (one transaction): the new import goes, the old stays in use.
    await storage.deleteQulResource(id);
    throw error;
  }

  for (const old of await storage.listQulResources()) {
    if (old.kind === 'hadith-json' && old.collection === resource.collection && old.id !== id) {
      await storage.deleteQulResource(old.id);
    }
  }
  return {
    ...resource,
    confirmations: { carried: carry.carried, dropped: carry.dropped, left: carry.left, skipped },
  };
}

/**
 * What an import wrote, and what became of the owner's confirmations of the
 * collection (plan step 5): carried to the new import, dropped as unpaired
 * (Q8), left as not this import's to carry, or skipped because another tab
 * changed them meanwhile. A skipped row is also counted in `carried` or
 * `dropped`, as planned: only two tabs at once make one. The stored resource
 * row has no `confirmations`.
 */
export type HadithJsonCommit = QulResource & {
  confirmations: { carried: number; dropped: number; left: number; skipped: number };
};

/**
 * The status line for the import screen: what became of the confirmations,
 * or nothing when the collection had none.
 */
export function confirmationsCarriedNote(confirmations: HadithJsonCommit['confirmations']): string {
  const { carried, dropped, left, skipped } = confirmations;
  const parts: string[] = [];
  if (carried) parts.push(`${carried} confirmation${carried === 1 ? '' : 's'} carried across`);
  if (dropped) parts.push(`${dropped} could not be matched to the new file and ${dropped === 1 ? 'was' : 'were'} dropped (confirm ${dropped === 1 ? 'it' : 'them'} again)`);
  if (left) parts.push(`${left} made under another numbering ${left === 1 ? 'was' : 'were'} left as ${left === 1 ? 'it was' : 'they were'}`);
  if (skipped) parts.push(`${skipped} changed meanwhile ${skipped === 1 ? 'was' : 'were'} left alone`);
  return parts.length ? `${parts.join('; ')}.` : '';
}

export async function listHadithJsonResources(storage: StorageAdapter): Promise<QulResource[]> {
  return (await storage.listQulResources()).filter((resource) => resource.kind === 'hadith-json');
}
