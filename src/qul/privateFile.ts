import { newId } from '../lib/id';
import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import type { QulEntry, QulResource, ResourceCredit } from '../types';

// What the private files have in common (attributes.ts, termsFile.ts,
// scholarsFile.ts): one
// copy on the device, replaced whole and removed whole. Each is a kind of its
// own in the store of the QUL resources, because it has their shape: a key and
// a row, and one delete that takes all of it away.

export type PrivateKind = Extract<QulResource['kind'], 'attributes' | 'terms' | 'scholars'>;

/** A file that is not the one asked for, or is damaged: its message is for the owner. */
export class PrivateFileError extends Error {}

export const isText = (value: unknown): value is string => typeof value === 'string';
export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Whose work it is, with a web address: one of another kind could run as script. */
export const isCredit = (value: unknown): value is ResourceCredit =>
  isRecord(value) && [value.name, value.site, value.url].every(isText) && /^https?:\/\//.test(String(value.url));

/**
 * The imported file, the newest if there are two: an import closed between
 * writing the new copy and finishing the old one's removal leaves both.
 */
export function privateResource(resources: QulResource[], kind: PrivateKind): QulResource | null {
  return resources.filter((resource) => resource.kind === kind).sort((a, b) => b.importedAt - a.importedAt)[0] ?? null;
}

/** Take every copy off the device, or every copy but one. */
export async function removePrivate(storage: StorageAdapter, kind: PrivateKind, keep?: string): Promise<void> {
  for (const resource of await storage.listQulResources()) {
    if (resource.kind === kind && resource.id !== keep) await storage.deleteQulResource(resource.id);
  }
}

/**
 * Write an inspected file, replacing an earlier one.
 *
 * Rows before the resource row, which every lookup starts from, and the old
 * copy deleted only once the new one is whole: an interrupted import leaves
 * what was there.
 */
export async function commitPrivate(
  storage: StorageAdapter,
  described: Pick<QulResource, 'name' | 'fileName' | 'byteSize' | 'entryCount' | 'credit' | 'madeAt'> & { kind: PrivateKind },
  rows: Pick<QulEntry, 'key' | 'value'>[],
): Promise<QulResource> {
  const id = newId('qul');
  const resource: QulResource = { ...described, id, format: 'json', importedAt: Date.now() };
  try {
    await storage.putQulEntries(rows.map((row) => ({ ...row, id: `${id}|${row.key}`, resourceId: id })));
    await storage.putQulResource(resource);
  } catch (error) {
    await storage.deleteQulResource(id);
    throw error;
  }
  await removePrivate(storage, described.kind, id);
  return resource;
}
