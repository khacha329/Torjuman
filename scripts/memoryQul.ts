import type { StorageAdapter } from '../src/platform/storage/StorageAdapter';
import type { QulEntry, QulResource } from '../src/types';

/** The part of the store that qul/ uses, in memory. */
export function memory() {
  const rows = new Map<string, QulEntry>();
  const resources = new Map<string, QulResource>();
  const state = { failResource: false };
  const storage = {
    async putQulEntries(entries: QulEntry[]) { for (const entry of entries) rows.set(entry.id, entry); if (state.failResource) throw new Error('full'); },
    async putQulResource(resource: QulResource) { resources.set(resource.id, resource); },
    async listQulResources() { return [...resources.values()]; },
    async deleteQulResource(id: string) { resources.delete(id); for (const [key, row] of rows) if (row.resourceId === id) rows.delete(key); },
    async getQulEntry(id: string, key: string) { return rows.get(`${id}|${key}`); },
    async getQulEntries(id: string, keys: string[]) { return keys.flatMap((key) => rows.get(`${id}|${key}`) ?? []); },
  } as unknown as StorageAdapter;
  return { storage, rows, resources, state };
}
