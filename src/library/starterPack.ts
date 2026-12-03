import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import type { GlossaryEntry, QulEntry, QulResource, TranslationProfile } from '../types';
import { formatBytes } from '../lib/format';
import { canGzip, gzipStream } from '../lib/gzip';
import { mergeGlossary, type GlossaryMergeCounts, type ImportedRow } from '../lib/glossaryMerge';
import { newId } from '../lib/id';
import { readLines as readNdjsonLines, toLine, type NdjsonMessages } from './ndjsonFile';
import { readWorkBackup } from './workBackup';

// A starter pack for testers: the owner's chosen QUL resources and ḥadīth
// collections, glossary and translation profiles, as one file a friend opens
// on a fresh install (docs/plans/tester-bundle.md, Design 2).
//
// A format of its own rather than a filtered whole-tablet file. The tablet
// file's reader replaces the whole tablet and refuses another schema version;
// both are right for moving a tablet and wrong for a pack, and loosening them
// in deviceTransfer.ts would put the pack's rules into the one path that is
// allowed to carry API keys. So this file shares only the NDJSON reading and
// line formatting (ndjsonFile.ts) and keeps every rule of its own here.
//
// Never a key, by construction. This module imports nothing from services/
// (where secrets.ts lives) and never touches localStorage. It reads and writes
// four stores through the StorageAdapter and no other: `qulResources` and
// `qulEntries` (only the resources ticked at export), `glossary` and
// `profiles` (the owner's answer to Q7). There is no `local` line, and the
// reader refuses a file that has one, or that names any other store in its
// header or in a rows line. Check D's starter-pack scenario holds it to that
// with its fake keys.
//
// A merge, never a clear. Reading is two passes, as the tablet file's is: the
// first proves the file complete and allowed and writes nothing; only then,
// after the friend confirms, the second writes. Even then nothing is cleared:
// a collection the install already has is kept, the glossary is merged by its
// Arabic, and profiles are put by id (Design 2.4, the owner's answer to Q12).

export const STARTER_PACK_FORMAT = 'hashiya-starter';
/**
 * The pack's own version, and the only gate a reader applies (the owner's
 * answer to Q13). Bumped by a change that would make an older reader write
 * rows that are wrong, not by a new optional field: any app with the four
 * stores reads any pack of a version it knows.
 */
export const STARTER_PACK_VERSION = 1;
export const STARTER_PACK_EXTENSION = '.hashiya-pack.gz';

/** The only stores a pack may carry, on either side. */
export const STARTER_PACK_STORES = ['qulResources', 'qulEntries', 'glossary', 'profiles'] as const;
type PackStore = (typeof STARTER_PACK_STORES)[number];

/** Rows per line, as the tablet file writes them. */
const BATCH = 250;

/**
 * Entry rows per write when importing, as `commitHadithJsonImport` writes a
 * collection (the QUL import writes 1,000): one transaction over a few
 * thousand rows of text is where a tablet with a cold IndexedDB starts to
 * stall.
 */
const WRITE_CHUNK = 500;

// ------------------------------------------------------------------ licences

/**
 * Whether a resource may go in a pack, as the repository records its licence
 * (Design 2.6). Nothing here is confirmed from QUL or sunnah.com: QUL was down
 * and sunnah.com behind a challenge on the day the plan was written, so this
 * is the repository's record, and the rule the export applies.
 *
 * - `not-needed`: carrying it is allowed and pointless; every install has it.
 * - `not-confirmed`: allowed, but the export screen starts its tick off, and
 *   the owner's answers to Q8 and Q9 keep it out until the owner confirms it.
 * - `in-copyright` and `personal-use`: never carried. `exportStarterPack`
 *   refuses them whatever the screen sends.
 */
export type PackLicenceStatus = 'not-needed' | 'not-confirmed' | 'in-copyright' | 'personal-use';

export interface PackLicence {
  status: PackLicenceStatus;
  /** One or two sentences for the export screen, and the header's `licenceNote`. */
  note: string;
  mayCarry: boolean;
}

/**
 * Here rather than beside the seed manifest (`qul/seed.ts`, whose `licence`
 * strings these follow) because the library layer does not import `qul/`
 * today, and this module is the one that must enforce the rule. A seeded
 * resource is told by its `seed.slug`; the rest by kind, since a manual import
 * records no licence at all.
 */
export function packLicence(resource: Pick<QulResource, 'kind' | 'seed' | 'numbering'>): PackLicence {
  if (resource.kind === 'ayah-matching') {
    return {
      status: 'not-needed',
      note:
        'Computed matching data, no third-party text. Not needed: it is committed with the app and ' +
        'every install seeds it on its first online start.',
      mayCarry: true,
    };
  }
  if (resource.kind === 'surah-info') {
    // Every resource of this kind, not only the seeded slug: the one the
    // repository records (qul/seed.ts) is Mawdūdī's, in copyright, and a
    // manual import records no seed to tell it by. Any other sūrah
    // introduction is held back with it; wrong only in the safe direction.
    return {
      status: 'in-copyright',
      note: 'Sūrah introductions (the seeded one is Mawdūdī’s, from Tafhīm al-Qurʾān) — in copyright, or not known otherwise. Each tester installs them from QUL.',
      mayCarry: false,
    };
  }
  if (resource.kind === 'hadith-json') {
    if (resource.numbering === 'sunnah') {
      return {
        status: 'not-confirmed',
        note:
          "sunnah.com's data dump. Its terms, by email, cover an offline copy refreshed monthly; " +
          'whether it may be given to others is not recorded. Off until sunnah.com answers.',
        mayCarry: true,
      };
    }
    return {
      status: 'personal-use',
      note:
        'The hadith-json dataset, scraped from sunnah.com: personal use; a legitimate distribution ' +
        'method is a later decision (docs/RESOURCES.md).',
      mayCarry: false,
    };
  }
  if (resource.seed?.slug === 'muyassar') {
    return {
      status: 'not-confirmed',
      note: 'at-Tafsīr al-Muyassar, King Fahd Complex, modern. Redistribution terms not established.',
      mayCarry: true,
    };
  }
  if (resource.kind === 'topics') {
    return {
      status: 'not-confirmed',
      note: "QUL's topic grouping. No licence recorded.",
      mayCarry: true,
    };
  }
  return {
    status: 'not-confirmed',
    note: "No licence recorded. A classical work's age does not settle the terms of QUL's edition of it.",
    mayCarry: true,
  };
}

// ------------------------------------------------------------------ the file

/**
 * What the header says of each resource: enough for the confirm screen and
 * for the keep-or-add decision, which must be made before the resource's
 * first entry row is written, long before its own row arrives.
 *
 * `seed` is not in Design 2.2's list; it is what "matched by `seed.slug`"
 * (Design 2.4) needs to read before the rows.
 */
interface PackResource {
  id: string;
  kind: QulResource['kind'];
  name: string;
  collection?: string;
  seed?: { slug: string; version: number };
  entryCount: number;
  licenceNote: string;
}

/**
 * NDJSON, gzipped: one header, then batches of rows, then an end marker with
 * the rows per store. Each resource's entry rows come before its resource
 * row, so an import that writes in file order writes the resource row last.
 */
interface HeaderLine {
  kind: 'header';
  format: typeof STARTER_PACK_FORMAT;
  version: number;
  /** Informational: shown, never compared (Design 2.3). */
  schemaVersion: number;
  /** Informational, as `schemaVersion`. */
  appVersion: string;
  exportedAt: number;
  stores: PackStore[];
  resources: PackResource[];
}

interface RowsLine {
  kind: 'rows';
  store: string;
  rows: unknown[];
}

interface EndLine {
  kind: 'end';
  counts: Record<string, number>;
}

/**
 * Every line this reader can meet. `local` and a foreign header are here only
 * so they can be named in a refusal: a pack never has them.
 */
type Line =
  | HeaderLine
  | RowsLine
  | EndLine
  | { kind: 'local' }
  | { kind: 'header'; format?: unknown; version?: unknown; book?: unknown };

export interface StarterPackProgress {
  phase: 'writing' | 'checking' | 'importing' | 'done';
  /** Records so far. The total is the summary's `totalRows`, known after the first pass. */
  done: number;
  message: string;
}

type OnProgress = (progress: StarterPackProgress) => void;

// ------------------------------------------------------------------ export

export interface StarterPackExportOptions {
  /** The QUL resources and ḥadīth collections ticked. Each must be on this tablet. */
  resourceIds: readonly string[];
  /**
   * The build's version (`__APP_VERSION__`), passed in by the screen so this
   * module stays free of the build's globals, as `formatSelectionLog` does.
   * Informational only.
   */
  appVersion: string;
  onProgress?: OnProgress;
}

/**
 * Write the pack: the ticked resources with all their rows, then the glossary
 * and the profiles.
 *
 * Streamed, resource by resource and batch by batch, as `exportDevice` is: the
 * eight dump collections are tens of megabytes (Design 2.8), and a tablet that
 * ran out of memory half way would lose the export and possibly the tab.
 *
 * A resource's rows are read by key range rather than by its index: every
 * entry id is `${resourceId}|${key}` (types/qul.ts), so a resource's rows are
 * one contiguous run in the store's key order, the order `readStoreRows`
 * reads. Its text index (`idx:` rows) and cited-number map (`num:` row) are
 * rows of the same resource and travel with it (the owner's answer to Q11).
 */
export async function exportStarterPack(
  storage: StorageAdapter,
  options: StarterPackExportOptions,
): Promise<File> {
  const onProgress = options.onProgress ?? (() => {});
  onProgress({ phase: 'writing', done: 0, message: 'Reading what to pack…' });

  const ticked = new Set(options.resourceIds);
  const resources = (await storage.listQulResources()).filter((resource) => ticked.has(resource.id));
  if (resources.length !== ticked.size) {
    throw new Error('A resource chosen for the starter pack is no longer on this tablet. Reopen the list and try again.');
  }
  for (const resource of resources) {
    const licence = packLicence(resource);
    if (!licence.mayCarry) {
      throw new Error(`"${resource.name}" may not go in a starter pack: ${licence.note}`);
    }
  }

  const header: HeaderLine = {
    kind: 'header',
    format: STARTER_PACK_FORMAT,
    version: STARTER_PACK_VERSION,
    schemaVersion: storage.schemaVersion,
    appVersion: options.appVersion,
    exportedAt: Date.now(),
    stores: [...STARTER_PACK_STORES],
    resources: resources.map((resource) => ({
      id: resource.id,
      kind: resource.kind,
      name: resource.name,
      ...(resource.collection !== undefined ? { collection: resource.collection } : {}),
      ...(resource.seed !== undefined ? { seed: resource.seed } : {}),
      entryCount: resource.entryCount,
      licenceNote: packLicence(resource).note,
    })),
  };

  const counts: Record<PackStore, number> = { qulResources: 0, qulEntries: 0, glossary: 0, profiles: 0 };
  let written = 0;
  const report = (store: PackStore, rows: number, what: string) => {
    counts[store] += rows;
    written += rows;
    onProgress({ phase: 'writing', done: written, message: `Packing ${what} — ${written.toLocaleString()} records…` });
  };

  // The stages, in file order. One pull enqueues one line, so memory stays at
  // about one batch: the next is read only when compression has taken the
  // last.
  let resourceIndex = 0;
  let after: unknown = undefined;
  let entriesDone = false;
  let wholeStore: 'glossary' | 'profiles' = 'glossary';
  let stage: 'header' | 'resources' | 'stores' | 'end' | 'closed' = 'header';

  const lines = new ReadableStream<string>({
    async pull(controller) {
      if (stage === 'header') {
        controller.enqueue(toLine<Line>(header));
        stage = 'resources';
        return;
      }

      if (stage === 'resources') {
        while (resourceIndex < resources.length) {
          const resource = resources[resourceIndex];
          if (!entriesDone) {
            // Starting after the bare id: every row of this resource sorts
            // after it, and so may another resource's whose id begins with
            // this one ("qul-a-b|…" before "qul-a|…", '-' being below '|'),
            // which is skipped.
            if (after === undefined) after = resource.id;
            const prefix = `${resource.id}|`;
            const { rows, lastKey } = await storage.readStoreRows('qulEntries', after, BATCH);
            const mine: unknown[] = [];
            let past = rows.length === 0;
            for (const row of rows) {
              const id = (row as { id?: unknown }).id;
              if (typeof id === 'string' && id.startsWith(prefix)) {
                if ((row as { resourceId?: unknown }).resourceId === resource.id) mine.push(row);
              } else if (typeof id !== 'string' || id > prefix) {
                past = true;
                break;
              }
            }
            after = lastKey;
            if (past || lastKey === undefined) entriesDone = true;
            if (mine.length > 0) {
              controller.enqueue(toLine<Line>({ kind: 'rows', store: 'qulEntries', rows: mine }));
              report('qulEntries', mine.length, resource.name);
              return;
            }
            continue;
          }
          // The resource row last, after all its entries.
          controller.enqueue(toLine<Line>({ kind: 'rows', store: 'qulResources', rows: [resource] }));
          report('qulResources', 1, resource.name);
          resourceIndex++;
          after = undefined;
          entriesDone = false;
          return;
        }
        stage = 'stores';
      }

      if (stage === 'stores') {
        for (;;) {
          const { rows, lastKey } = await storage.readStoreRows(wholeStore, after, BATCH);
          if (rows.length > 0) {
            after = lastKey;
            controller.enqueue(toLine<Line>({ kind: 'rows', store: wholeStore, rows }));
            report(wholeStore, rows.length, wholeStore === 'glossary' ? 'the glossary' : 'the profiles');
            return;
          }
          after = undefined;
          if (wholeStore === 'profiles') break;
          wholeStore = 'profiles';
        }
        stage = 'end';
      }

      if (stage === 'end') {
        controller.enqueue(toLine<Line>({ kind: 'end', counts: { ...counts } }));
        stage = 'closed';
        controller.close();
      }
    },
  });

  const bytes = lines.pipeThrough(new TextEncoderStream());
  const blob = !canGzip()
    ? // Uncompressed rather than no pack at all. The reader tells the two
      // apart by content, not by the filename.
      await new Response(bytes).blob()
    : await new Response(gzipStream(bytes)).blob();

  onProgress({ phase: 'done', done: written, message: 'Ready to send.' });
  return new File([blob], starterPackFilename(header.exportedAt), { type: 'application/gzip' });
}

export function starterPackFilename(at: number = Date.now()): string {
  return `hashiya-starter-${new Date(at).toISOString().slice(0, 10)}${STARTER_PACK_EXTENSION}`;
}

// -------------------------------------------------------------------- read

/**
 * Whether a file is a starter pack, from its first line alone: the receive
 * screen's way of telling it from a tablet file (whose first line is the
 * tablet file's header) before either is read in full (Design 2.9). Anything
 * unreadable is "not a pack", and the tablet file's reader then says what is
 * wrong with it, as before packs existed.
 */
export async function isStarterPack(file: Blob): Promise<boolean> {
  try {
    for await (const line of readNdjsonLines<Line>(file, MESSAGES)) {
      return line.kind === 'header' && line.format === STARTER_PACK_FORMAT;
    }
  } catch {
    // Falls through: not a pack.
  }
  return false;
}

/** One resource of the pack, and what the import will do with it. */
export interface StarterPackResourceSummary {
  id: string;
  kind: QulResource['kind'];
  name: string;
  collection?: string;
  entryCount: number;
  licenceNote: string;
  /** Rows the file carries for it: its entries, text index and number map, and its resource row. */
  rows: number;
  /** Add it, or keep the copy this tablet already has and skip the pack's (Q12). */
  action: 'add' | 'keep';
  /** For `keep`: the resource here it matched, and by what. */
  keeps?: { id: string; name: string; by: 'collection' | 'seed' | 'id' };
}

/** What a pack holds and would do here, read without writing anything. */
export interface StarterPackSummary {
  packVersion: number;
  schemaVersion: number;
  appVersion: string;
  exportedAt: number;
  resources: StarterPackResourceSummary[];
  /** The merge by Arabic, counted against this tablet's glossary (lib/glossaryMerge.ts). */
  glossary: GlossaryMergeCounts & { inFile: number };
  /**
   * Profiles are put by id: `replaced` are this tablet's profiles with a
   * pack profile's id, by their names here, which the confirm screen must
   * name (the default profile always among them); `added` are new.
   */
  profiles: {
    replaced: { id: string; name: string; packName: string }[];
    added: { id: string; name: string }[];
  };
  /** Rows per store, as the end marker states and the file holds. */
  counts: Record<string, number>;
  totalRows: number;
  fileBytes: number;
  /**
   * Size once decompressed: roughly what it will take up here, as the tablet
   * file says of the same number. Not measured; IndexedDB adds its indexes.
   */
  uncompressedBytes: number;
  /** Null when there is room, or the browser does not say; else the sentence to show. */
  room: string | null;
}

/**
 * Pass 1: read the whole pack and prove it complete and allowed, writing
 * nothing. Every refusal of Design 2.7 is made here, before the friend is
 * asked to confirm.
 */
export async function inspectStarterPack(
  file: Blob,
  storage: StorageAdapter,
  onProgress: OnProgress = () => {},
): Promise<StarterPackSummary> {
  const glossaryRows: ImportedRow[] = [];
  const profileRows: TranslationProfile[] = [];
  const size = { bytes: 0 };
  const walked = await walkPack(
    file,
    storage,
    {
      glossary: (rows) => glossaryRows.push(...rows),
      profiles: (rows) => profileRows.push(...rows),
      progress: (done) =>
        onProgress({ phase: 'checking', done, message: `Checking the starter pack — ${done.toLocaleString()} records read…` }),
    },
    size,
  );

  const existing = await storage.listQulResources();
  const resources = walked.header.resources.map((resource): StarterPackResourceSummary => {
    const keeps = keptCopy(existing, resource);
    return {
      id: resource.id,
      kind: resource.kind,
      name: resource.name,
      ...(resource.collection !== undefined ? { collection: resource.collection } : {}),
      entryCount: resource.entryCount,
      licenceNote: resource.licenceNote,
      rows: walked.rowsPerResource.get(resource.id) ?? 0,
      action: keeps ? 'keep' : 'add',
      ...(keeps ? { keeps } : {}),
    };
  });

  // The merge run dry: the same generator the import drives, nothing written.
  // Its clock and ids are not used for anything but the count.
  const merge = mergeGlossary(await storage.listGlossary(), glossaryRows, { now: () => 0, newId: () => '' });
  let step = merge.next();
  while (!step.done) step = merge.next();

  const here = new Map((await storage.listProfiles()).map((profile) => [profile.id, profile]));
  const replaced: StarterPackSummary['profiles']['replaced'] = [];
  const added: StarterPackSummary['profiles']['added'] = [];
  for (const profile of profileRows) {
    const mine = here.get(profile.id);
    if (mine) replaced.push({ id: profile.id, name: mine.name, packName: profile.name });
    else added.push({ id: profile.id, name: profile.name });
  }

  const totalRows = Object.values(walked.counts).reduce((sum, count) => sum + count, 0);
  return {
    packVersion: walked.header.version,
    schemaVersion: walked.header.schemaVersion,
    appVersion: walked.header.appVersion,
    exportedAt: walked.header.exportedAt,
    resources,
    glossary: { inFile: glossaryRows.length, ...step.value },
    profiles: { replaced, added },
    counts: walked.counts,
    totalRows,
    fileBytes: file.size,
    uncompressedBytes: size.bytes,
    room: await roomForPack(size.bytes),
  };
}

/**
 * Pass 2: merge the pack into this tablet, after `inspectStarterPack` and the
 * friend's confirmation.
 *
 * It first reads the file once more, writing nothing, with the same checks
 * (the summary it returns is that pass's). The screen has already done that
 * pass, so this one is repeated work: one more read of a file of tens of
 * megabytes. It is paid so that no caller can write from a file that was not
 * checked in full, whatever the caller did first.
 *
 * Then, in file order:
 * - each resource not kept: `deleteQulResource(id)` first, which removes rows
 *   an interrupted earlier import left under the same id (a retry starts
 *   clean), then its rows in chunks of 500, then its resource row last. Cut
 *   off part way, it leaves rows that no resource row lists, which nothing
 *   reads and the next attempt deletes;
 * - a kept resource is skipped whole;
 * - once the last line is read and checked: the glossary, merged by Arabic
 *   through `mergeGlossary`, each entry written before the next is merged
 *   (as Settings → Glossary → Import JSON does), then the profiles, put by id.
 *
 * Nothing else is touched: no other store, and no localStorage.
 */
export async function importStarterPack(
  file: Blob,
  storage: StorageAdapter,
  onProgress: OnProgress = () => {},
): Promise<StarterPackSummary> {
  const summary = await inspectStarterPack(file, storage, onProgress);
  const action = new Map(summary.resources.map((resource) => [resource.id, resource.action]));

  const started = new Set<string>();
  const pending = new Map<string, QulEntry[]>();
  const glossaryRows: ImportedRow[] = [];
  const profileRows: TranslationProfile[] = [];
  let done = 0;

  const begin = async (resourceId: string) => {
    if (started.has(resourceId)) return;
    started.add(resourceId);
    await storage.deleteQulResource(resourceId);
  };
  const flush = async (resourceId: string, all: boolean) => {
    const rows = pending.get(resourceId) ?? [];
    while (rows.length >= WRITE_CHUNK || (all && rows.length > 0)) {
      await storage.putQulEntries(rows.splice(0, WRITE_CHUNK));
    }
  };

  // `done` counts a kept resource's rows too, as read past, so the count
  // reaches the summary's `totalRows` whatever is kept.
  await walkPack(file, storage, {
    entries: async (resource, rows) => {
      done += rows.length;
      if (action.get(resource.id) !== 'add') {
        onProgress({ phase: 'importing', done, message: `Skipping ${resource.name}: this tablet has its own…` });
        return;
      }
      await begin(resource.id);
      const list = pending.get(resource.id) ?? [];
      list.push(...rows);
      pending.set(resource.id, list);
      await flush(resource.id, false);
      onProgress({ phase: 'importing', done, message: `Adding ${resource.name} — ${done.toLocaleString()} records…` });
    },
    resource: async (row) => {
      done += 1;
      if (action.get(row.id) !== 'add') return;
      await begin(row.id);
      await flush(row.id, true);
      await storage.putQulResource(row);
    },
    glossary: (rows) => glossaryRows.push(...rows),
    profiles: (rows) => profileRows.push(...rows),
  });

  // The walk has read the end marker and found nothing after it, so the
  // glossary and the profiles are written from a file read to its end.
  onProgress({ phase: 'importing', done, message: 'Merging the glossary…' });
  const merge = mergeGlossary(await storage.listGlossary(), glossaryRows, {
    now: () => Date.now(),
    newId: () => newId('gloss'),
  });
  let step = merge.next();
  while (!step.done) {
    await storage.putGlossaryEntry(step.value);
    step = merge.next();
  }
  for (const profile of profileRows) await storage.putProfile(profile);
  done += glossaryRows.length + profileRows.length;

  onProgress({ phase: 'done', done, message: 'Done.' });
  return summary;
}

/**
 * Whether this tablet has room for the pack. Nothing is replaced, so only the
 * free space counts. Null when the browser does not say, as `roomFor` treats
 * it: the import then simply proceeds.
 */
async function roomForPack(bytes: number): Promise<string | null> {
  let estimate: StorageEstimate | undefined;
  try {
    estimate = await navigator.storage?.estimate?.();
  } catch {
    return null;
  }
  if (!estimate?.quota || estimate.usage === undefined) return null;
  const available = estimate.quota - estimate.usage;
  if (bytes <= available) return null;
  return `This tablet has about ${formatBytes(available)} free for the app, and the starter pack needs about ${formatBytes(bytes)}. Free some space and try again.`;
}

/**
 * The resource this tablet already has in the pack resource's place, if any
 * (Design 2.4, the owner's answer to Q12):
 * - a ḥadīth collection by its `collection` slug, the newest by `importedAt`
 *   as `hadithResourceFor` (retrieval/hadithJson.ts) picks one: resource ids
 *   are random per import, so the owner's id never matches a friend's;
 * - a seeded resource by its `seed.slug`;
 * - otherwise, and for every kind as a last rule, by id. That last rule also
 *   means the `deleteQulResource` before a write only ever removes rows that
 *   no resource row lists: a resource this tablet lists is never deleted.
 */
function keptCopy(
  existing: readonly QulResource[],
  resource: PackResource,
): StarterPackResourceSummary['keeps'] | undefined {
  if (resource.kind === 'hadith-json' && resource.collection !== undefined) {
    let best: QulResource | undefined;
    for (const mine of existing) {
      if (mine.kind !== 'hadith-json' || mine.collection !== resource.collection) continue;
      if (!best || mine.importedAt > best.importedAt) best = mine;
    }
    if (best) return { id: best.id, name: best.name, by: 'collection' };
  }
  if (resource.seed !== undefined) {
    const mine = existing.find((candidate) => candidate.seed?.slug === resource.seed?.slug);
    if (mine) return { id: mine.id, name: mine.name, by: 'seed' };
  }
  const same = existing.find((candidate) => candidate.id === resource.id);
  return same ? { id: same.id, name: same.name, by: 'id' } : undefined;
}

// ----------------------------------------------------------------- the walk

/** What a pass does with the rows it reads; the walk itself only checks. */
interface Visitor {
  entries?(resource: PackResource, rows: QulEntry[]): Promise<void>;
  resource?(row: QulResource): Promise<void>;
  glossary?(rows: ImportedRow[]): void;
  profiles?(rows: TranslationProfile[]): void;
  progress?(done: number): void;
}

interface Walked {
  header: HeaderLine;
  counts: Record<string, number>;
  rowsPerResource: Map<string, number>;
}

const MESSAGES: NdjsonMessages = {
  notThisFormat: 'That is not a starter pack, or it is damaged.',
  cutShort: 'The starter pack is incomplete: it was probably cut short while being sent. Ask for it again.',
  noDecompression: 'This browser cannot read compressed starter packs.',
};

/** "The starter pack is damaged: …", for the faults a sender's app never writes. */
function damaged(what: string): Error {
  return new Error(`The starter pack is damaged: ${what}`);
}

/**
 * Read the pack from its first line to its last, checking every rule, and
 * hand each batch of rows to the visitor once it has passed. Both passes
 * walk with it, so the import cannot write a row the inspection would have
 * refused. A fault found part way throws; what the visitor wrote before it
 * stays (the import's own check pass is what keeps that from happening).
 */
async function walkPack(
  file: Blob,
  storage: StorageAdapter,
  visitor: Visitor,
  size = { bytes: 0 },
): Promise<Walked> {
  // A work backup is one JSON object, not lines with a `kind`, and has no
  // final newline, so the line reader would call it cut short. Told apart
  // first, from its opening bytes, as the receive screen tells it apart.
  if ((await readWorkBackup(file)) !== null) {
    throw new Error('That is a work backup, not a starter pack. It goes under Settings → Data → Work backup.');
  }

  const localStores = new Set(storage.listStoreNames());
  let header: HeaderLine | null = null;
  let resources = new Map<string, PackResource>();
  const resourceRowSeen = new Set<string>();
  const rowsPerResource = new Map<string, number>();
  const seen: Record<string, number> = {};
  let seenTotal = 0;
  let end: EndLine | null = null;

  for await (const line of readNdjsonLines<Line>(file, MESSAGES, size)) {
    if (end) throw new Error('The starter pack continues past its end marker, so it is refused.');

    if (!header) {
      header = parseHeader(line, localStores);
      resources = new Map(header.resources.map((resource) => [resource.id, resource]));
      continue;
    }

    if (line.kind === 'local') {
      throw new Error(
        'That file carries settings or keys from the tablet that made it. A starter pack never does, so it is refused.',
      );
    }

    if (line.kind === 'rows' && 'store' in line) {
      const store = line.store;
      if (!(STARTER_PACK_STORES as readonly string[]).includes(store)) {
        throw new Error(`That file holds "${store}", which a starter pack never carries, so it is refused.`);
      }
      if (!header.stores.includes(store as PackStore)) {
        throw damaged(`it holds rows for "${store}" that its header does not list.`);
      }
      if (!Array.isArray(line.rows)) throw damaged('a batch of rows is not a list.');
      const rows: unknown[] = line.rows;

      if (store === 'qulEntries') {
        const byResource = new Map<string, QulEntry[]>();
        for (const row of rows) {
          const entry = asEntry(row);
          const resource = resources.get(entry.resourceId);
          if (!resource) throw damaged('it holds rows of a resource its header does not list.');
          if (resourceRowSeen.has(entry.resourceId)) {
            throw damaged(`rows of "${resource.name}" come after its resource row.`);
          }
          const list = byResource.get(entry.resourceId) ?? [];
          list.push(entry);
          byResource.set(entry.resourceId, list);
          rowsPerResource.set(entry.resourceId, (rowsPerResource.get(entry.resourceId) ?? 0) + 1);
        }
        for (const [resourceId, list] of byResource) await visitor.entries?.(resources.get(resourceId)!, list);
      } else if (store === 'qulResources') {
        for (const row of rows) {
          const resource = asResource(row, resources);
          if (resourceRowSeen.has(resource.id)) throw damaged(`"${resource.name}" appears twice.`);
          resourceRowSeen.add(resource.id);
          rowsPerResource.set(resource.id, (rowsPerResource.get(resource.id) ?? 0) + 1);
          await visitor.resource?.(resource);
        }
      } else if (store === 'glossary') {
        visitor.glossary?.(rows.map(asGlossaryRow));
      } else {
        visitor.profiles?.(rows.map(asProfile));
      }

      seen[store] = (seen[store] ?? 0) + rows.length;
      seenTotal += rows.length;
      visitor.progress?.(seenTotal);
      continue;
    }

    if (line.kind === 'end' && 'counts' in line) {
      end = line;
      continue;
    }

    throw damaged('it contains a line of an unknown kind.');
  }

  if (!header) throw new Error('That file is empty.');
  if (!end) throw new Error(MESSAGES.cutShort);

  if (typeof end.counts !== 'object' || end.counts === null) throw damaged('its end marker has no counts.');
  for (const store of Object.keys(end.counts)) {
    if (!header.stores.includes(store as PackStore)) {
      throw damaged(`its end marker counts "${store}", which its header does not list.`);
    }
  }
  for (const store of header.stores) {
    const stated = end.counts[store] ?? 0;
    const found = seen[store] ?? 0;
    if (stated !== found) {
      throw damaged(
        `it holds ${found.toLocaleString()} ${store} records and its end marker says ${String(stated)}. ` +
          'Ask for it again.',
      );
    }
  }
  for (const resource of header.resources) {
    if (!resourceRowSeen.has(resource.id)) throw new Error(MESSAGES.cutShort);
  }

  const counts: Record<string, number> = {};
  for (const store of header.stores) counts[store] = seen[store] ?? 0;
  return { header, counts, rowsPerResource };
}

/**
 * The first line, as a pack's header, or the refusal that names what the
 * file is instead: a tablet file and a book file each say where they go.
 */
function parseHeader(line: Line, localStores: ReadonlySet<string>): HeaderLine {
  if (line.kind !== 'header') throw new Error(MESSAGES.notThisFormat);
  if (line.format === 'hashiya-device') {
    throw new Error(
      'That is a whole-tablet transfer file, not a starter pack. It goes under Settings → Data → Move to ' +
        'another tablet, and it replaces everything on this tablet.',
    );
  }
  if (line.format === undefined && 'book' in line) {
    throw new Error('That is a single book file, not a starter pack. It goes under Settings → Data → Library transfer.');
  }
  if (line.format !== STARTER_PACK_FORMAT) throw new Error(MESSAGES.notThisFormat);

  const header = line as Partial<HeaderLine>;
  if (typeof header.version !== 'number' || !Number.isInteger(header.version) || header.version < 1) {
    throw damaged('its header has no version.');
  }
  if (header.version > STARTER_PACK_VERSION) {
    throw new Error(
      `That starter pack was written by a newer version of the app (pack version ${header.version}; this app ` +
        `reads up to ${STARTER_PACK_VERSION}). Update this app and open it again.`,
    );
  }
  if (!Array.isArray(header.stores)) throw damaged('its header lists no stores.');
  for (const store of header.stores as unknown[]) {
    if (typeof store !== 'string') throw damaged('its header lists a store without a name.');
    if (!(STARTER_PACK_STORES as readonly string[]).includes(store)) {
      throw new Error(`That file holds "${store}", which a starter pack never carries, so it is refused.`);
    }
    if (!localStores.has(store)) {
      throw new Error(`That starter pack holds "${store}", which this version of the app does not have. Update the app and open it again.`);
    }
  }
  if (!Array.isArray(header.resources)) throw damaged('its header lists no resources.');
  const ids = new Set<string>();
  for (const resource of header.resources as unknown[]) {
    const entry = resource as Partial<PackResource> | null;
    if (
      typeof entry !== 'object' || entry === null ||
      typeof entry.id !== 'string' || entry.id === '' ||
      typeof entry.kind !== 'string' || typeof entry.name !== 'string' ||
      typeof entry.entryCount !== 'number' || typeof entry.licenceNote !== 'string' ||
      (entry.collection !== undefined && typeof entry.collection !== 'string') ||
      (entry.seed !== undefined && (typeof entry.seed !== 'object' || entry.seed === null || typeof entry.seed.slug !== 'string'))
    ) {
      throw damaged('its header describes a resource it cannot read.');
    }
    if (ids.has(entry.id)) throw damaged(`its header lists "${entry.name}" twice.`);
    ids.add(entry.id);
  }
  return {
    kind: 'header',
    format: STARTER_PACK_FORMAT,
    version: header.version,
    schemaVersion: typeof header.schemaVersion === 'number' ? header.schemaVersion : 0,
    appVersion: typeof header.appVersion === 'string' ? header.appVersion : '',
    exportedAt: typeof header.exportedAt === 'number' ? header.exportedAt : 0,
    stores: header.stores as PackStore[],
    resources: header.resources as PackResource[],
  };
}

// Each row checked for what this module and the readers of the store rely
// on, and passed on as stored: a row from a newer app keeps fields this one
// does not know (Design 2.3), and IndexedDB keeps them.

function asEntry(row: unknown): QulEntry {
  const entry = row as Partial<QulEntry> | null;
  if (
    typeof entry !== 'object' || entry === null ||
    typeof entry.id !== 'string' || typeof entry.resourceId !== 'string' || typeof entry.key !== 'string' ||
    entry.id !== `${entry.resourceId}|${entry.key}` || entry.value === undefined
  ) {
    throw damaged('a QUL row is not one.');
  }
  return entry as QulEntry;
}

function asResource(row: unknown, listed: ReadonlyMap<string, PackResource>): QulResource {
  const resource = row as Partial<QulResource> | null;
  if (typeof resource !== 'object' || resource === null || typeof resource.id !== 'string') {
    throw damaged('a resource row is not one.');
  }
  const header = listed.get(resource.id);
  if (!header) throw damaged('it holds a resource its header does not list.');
  // The keep decision was made from the header's collection and seed, before
  // this row arrived; a row that names others would slip a second copy of a
  // collection the tablet already has past that decision (review of step 2b).
  if (
    resource.kind !== header.kind || typeof resource.name !== 'string' || typeof resource.entryCount !== 'number' ||
    resource.collection !== header.collection || resource.seed?.slug !== header.seed?.slug
  ) {
    throw damaged(`the row of "${header.name}" does not agree with its header.`);
  }
  return resource as QulResource;
}

/** A glossary row, as the merge reads it: its Arabic, English and note only. */
function asGlossaryRow(row: unknown): ImportedRow {
  const entry = row as Partial<GlossaryEntry> | null;
  if (
    typeof entry !== 'object' || entry === null ||
    typeof entry.arabic !== 'string' || typeof entry.english !== 'string' ||
    (entry.note !== undefined && entry.note !== null && typeof entry.note !== 'string')
  ) {
    throw damaged('a glossary row is not one.');
  }
  return { arabic: entry.arabic, english: entry.english, note: entry.note ?? null };
}

/**
 * A profile: its id and name checked, which the summary names it by, and the
 * rest as sent, since it comes from the same store on the owner's tablet. The
 * app's own load (`loadAll` in app/AppContext.tsx) then fills a missing
 * provider and moves a retired model to its successor, as it does for any
 * stored profile.
 */
function asProfile(row: unknown): TranslationProfile {
  const profile = row as Partial<TranslationProfile> | null;
  if (
    typeof profile !== 'object' || profile === null ||
    typeof profile.id !== 'string' || profile.id === '' || typeof profile.name !== 'string'
  ) {
    throw damaged('a profile row is not one.');
  }
  return profile as TranslationProfile;
}
