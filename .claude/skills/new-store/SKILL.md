---
name: new-store
description: Checklist for any IndexedDB schema change in Torjuman — a new store, or a new index or key path on an existing one. Use before editing idbSchema.ts or DB_VERSION.
---

# IndexedDB schema changes (CLAUDE.md, trap 6)

`DB_VERSION` and its history are in `platform/storage/idbSchema.ts`. Both
branches of `upgradeDatabase` read the one `STORES` table there: a fresh
install creates every entry; an existing database takes one snapshot of its
store names first, then acts on each entry's `onUpgrade` (`recreate`,
`if-missing`, `assumed`), each store guarded by its own name.

## Is it a schema change?

**An optional value field inside rows of an existing store is not**: no store,
index or key path changes, so no `DB_VERSION` bump and no `STORES` edit (the
owner's ruling, `docs/plans/selection.md` Q13). Old rows lack the field, so the
code reading it must treat it as optional; a backfill need not be in the
upgrade branch.

## A new store

- [ ] its `Schema` type and `STORES` entry, with `onUpgrade: 'if-missing'`
      (`'recreate'` empties the store on every upgrade)
- [ ] its `StorageAdapter` methods: functions in its group's `idb*.ts` file, a
      delegate in `IdbStorageAdapter`, and `ShareStorageAdapter` (it implements
      the whole interface)
- [ ] if per book: `perBook: true`, the `SameUnion` assertion under
      `BOOK_STORES`, and check D's `EXPECTED_BOOK_STORES`
- [ ] if backed up: its `WorkBundle` field and a `WORK_STORES` entry in
      `idbBackup.ts`
- [ ] the `DB_VERSION` bump, with its line in the schema history
- [ ] check D (`scripts/verify-storage.mjs`): the store in `TODAY` and in the
      `without(...)` lists of the older entries; an `OLD_DATABASES` entry for
      the previous version without it, named in `BUNDLE_SCENARIOS` and
      `HARNESS_SCENARIOS` (D builds only the databases a scenario names); a
      reopen scenario at the new version; the expected version moved
- [ ] re-baseline, after checking the diff is the new store and nothing else

The full reasoning: `docs/refactor/RESTRUCTURE.md` §2, "Adding a store".

## Changing an existing store

A new index or key path is **not** a table edit: the upgrade branch never
alters a store that exists (`'recreate'` empties it). It needs its own
migration code in that branch, or fresh installs get it and every existing
tablet does not (FOUND_ISSUES 20).

## Afterwards

The whole-tablet transfer copies every store raw, but for one flagged
`staysOnDevice: true` in the table, and refuses a different schema
version, so both tablets must run the same app version. Say so in the PR.
