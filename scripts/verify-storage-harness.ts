// Check D's in-page harness: the real storage code, run against Chromium's
// IndexedDB by scripts/verify-storage.mjs.
//
// This file is built by that script with Vite's JS API in library mode (no
// app config, no PWA plugin, no service worker) into .verify/storage/ and
// loaded into a stub page on the `vite preview` origin, so the per-book
// import's verse detection can fetch quran/uthmani.json from dist/ exactly as
// the app does. It imports, by path and unchanged:
//
//   platform/storage/IdbStorageAdapter   with the idb*.ts files beside it, the only IndexedDB code
//   library/transfer                     the per-book file (exportBook, importBookFile)
//   library/deviceTransfer               the whole-tablet file (export, inspect, restore)
//   library/starterPack                  the starter pack (export, inspect, import)
//   share/ShareStorageAdapter            the adapter over a shared bundle
//
// and exposes one function per scenario phase on `window.__dcheckHarness`.
// Every phase runs in a fresh browser context (an empty IndexedDB and
// localStorage); a scenario that needs two tablets runs one phase per tablet
// and passes the file between them through the Node side, as bytes.
//
// What a phase returns is the RESULTS half of the record: each call's return
// value or thrown message, in order, and row snapshots where a scenario needs
// one mid-way. The script takes the schema and the final rows itself, through
// raw IndexedDB helpers it injects into every page (`window.__dcheckPage`),
// so a dump never goes through the code it is checking.
//
// Synthetic data only: the repository is public. Book ids are shamela-99000x,
// the Arabic is a few invented words, and the one Qurʾānic verse is Sūrat
// al-Ikhlāṣ 112:1–2 copied from the committed public/quran/uthmani.json, so
// that verse detection has something to find.
//
// Type-checked by `tsc -b` through tsconfig.scripts.json, like every
// scripts/*.ts (FOUND_ISSUES 88); Vite strips the types. Rows are written loosely as
// `Row` and handed to the adapter `as never`: the adapter stores whatever it is
// given, and a row shaped exactly like the domain type would add nothing the
// check can see.

import { IdbStorageAdapter } from '../src/platform/storage/IdbStorageAdapter';
import { exportBook, importBookFile } from '../src/library/transfer';
import { exportDevice, inspectDeviceFile, restoreDevice } from '../src/library/deviceTransfer';
import { exportStarterPack, importStarterPack, inspectStarterPack, packLicence } from '../src/library/starterPack';
import { workBackupFile } from '../src/library/workBackup';
import { ShareStorageAdapter } from '../src/share/ShareStorageAdapter';
import { commitHadithJsonImport } from '../src/retrieval/hadithJsonImport';
import { hadithJsonCollection } from '../src/retrieval/hadithJson';
import type { StorageAdapter } from '../src/platform/storage/StorageAdapter';
import { letterFold, normalize } from '../src/lib/arabic';
import { BOOK_STORES } from '../src/platform/storage/idbSchema';

type Row = Record<string, unknown>;
type Rows = Record<string, Row[]>;

/** Injected by verify-storage.mjs into every page before any script runs. */
interface PageHelpers {
  put(rows: Rows): Promise<void>;
  rows(): Promise<Rows>;
  local(): [string, string][];
  setLocal(entries: [string, string][]): void;
}
const pageHelpers = (): PageHelpers =>
  (window as unknown as { __dcheckPage: PageHelpers }).__dcheckPage;

// ------------------------------------------------------------------ keys

/**
 * Fake API keys, under the localStorage names services/secrets.ts uses. The
 * script asserts these strings appear in no work backup, no per-book file and
 * no whole-tablet file written without keys — and do appear in the one
 * written with them. CLAUDE.md's Never, checked mechanically.
 */
export const FAKE_KEYS = {
  'shamela-reader.anthropic-api-key': 'sk-ant-d-check-not-a-real-key',
  'shamela-reader.gemini-api-key': 'AIza-d-check-not-a-real-key',
  'shamela-reader.sunnah-api-key': 'sunnah-d-check-not-a-real-key',
} as const;

/** The sending tablet's localStorage: the three keys, one app entry, one foreign. */
const SOURCE_LOCAL: [string, string][] = [
  ...Object.entries(FAKE_KEYS),
  ['shamela-reader.onboarded', '1'],
  ['other-app.note', 'not this app'],
];

/** The receiving tablet's own entries, before a restore. */
const TARGET_LOCAL: [string, string][] = [
  ['shamela-reader.anthropic-api-key', 'sk-ant-d-check-target-only-key'],
  ['shamela-reader.catalogOffered', '1'],
  ['other-app.note', 'the receiving tablet'],
];

// ------------------------------------------------------------------ data

const A = 'shamela-990001';
const B = 'shamela-990002';
const D = 'shamela-990003';
const T0 = 1_772_000_000_000;

const IKHLAS = 'قُلۡ هُوَ ٱللَّهُ أَحَدٌ ٱللَّهُ ٱلصَّمَدُ';

function book(id: string, shamelaId: number, title: string, extra: Row = {}): Row {
  return {
    id, shamelaId, title, author: 'مؤلف تجريبي', publisher: '', edition: '', volumeCount: 1,
    category: '', structureProfile: 'generic', importedAt: T0, importStatus: 'complete',
    totalPages: 2, fetchedPages: 2, volumeStarts: [1], hadithCollection: null, role: 'reading',
    ...extra,
  };
}

function block(bookId: string, page: number, order: number, text: string, extra: Row = {}): Row {
  return {
    id: `${bookId}:p${page}:${order}`, bookId, pageId: `${bookId}:p${page}`, order, type: 'body', text,
    normalized: normalize(text), contentHash: `hash-${order}`, hadithNumber: null, tocNodeId: null,
    spans: [], anchor: null, ...extra,
  };
}

function page(bookId: string, pageIndex: number, extra: Row = {}): Row {
  return {
    id: `${bookId}:p${pageIndex}`, bookId, pageIndex, volume: 1, printPage: pageIndex + 10,
    rawHtml: `<p>صفحة ${pageIndex}</p>`, fetchedAt: T0, ...extra,
  };
}

/**
 * What an import that never finished leaves (FOUND_ISSUES 77): a book's
 * table of contents, a page and two blocks under staged ids, as
 * `importBookFile` writes them before `adoptStagedBook`.
 */
function stagedCopy(bookId: string): Rows {
  const staging = `staging:${bookId}`;
  return {
    tocNodes: [{ ...toc(bookId, 1, 'باب مرحلي', 9), id: `staging:${bookId}:toc1`, bookId: staging }],
    pages: [{ ...page(bookId, 9), id: `staging:${bookId}:p9`, bookId: staging }],
    blocks: [0, 1].map((order) => ({
      ...block(bookId, 9, order, `نص مرحلي ${order}`),
      id: `staging:${bookId}:p9:${order}`, bookId: staging, pageId: `staging:${bookId}:p9`,
    })),
  };
}

function toc(bookId: string, index: number, title: string, pageIndex: number): Row {
  return { id: `${bookId}:toc${index}`, bookId, parentId: null, title, pageIndex, order: index, depth: 0 };
}

function card(id: string, bookId: string, cacheKey: string, createdAt = T0): Row {
  return {
    id, bookId, kind: 'translation', startBlockId: `${bookId}:p1:0`, startOffset: 0,
    endBlockId: `${bookId}:p1:0`, endOffset: 5, createdAt, collapsed: false, sourceText: 'نص قصير',
    segments: [{ type: 'prose', arabic: '', english: 'A short synthetic text.', source: 'model' }],
    profileId: 'profile-d', promptVersion: 1, glossaryHash: 'g', providerId: 'gemini',
    model: 'synthetic-model', cacheKey, status: 'complete',
  };
}

/**
 * A Reading mode quick translation (version 14): a translation card's row,
 * anchored on a whole block as a paragraph tap anchors it, in its own store.
 * `extra` adds a vowelling, or makes the row failed or partial.
 */
function quick(id: string, bookId: string, cacheKey: string, createdAt = T0, extra: Row = {}): Row {
  return {
    ...card(id, bookId, cacheKey, createdAt),
    startBlockId: `${bookId}:p1:1`, endBlockId: `${bookId}:p1:1`, endOffset: 12,
    sourceText: 'نص فقرة كاملة', model: 'synthetic-quick-model',
    ...extra,
  };
}

function mark(id: string, bookId: string, startBlockId = `${bookId}:p1:0`): Row {
  return {
    id, bookId, startBlockId, startOffset: 0, endBlockId: startBlockId, endOffset: 4,
    kind: 'read', scope: 'span', note: null, createdAt: T0, collapsed: false,
  };
}

function entity(id: string, bookId: string, startBlockId = `${bookId}:p1:0`): Row {
  return {
    id, bookId, kind: 'quran', startBlockId, startOffset: 0, endBlockId: startBlockId, endOffset: 4,
    reference: '112:1', confidence: 1,
  };
}

function dictionaryEntry(id: string, bookId: string, root = 'كتب'): Row {
  return { id, bookId, root, rootDisplay: root, pageIndex: 1, volume: 1, printPage: 11 };
}

function narrator(id: string, shard: string, namings: string[]): Row {
  return { id, shard, fullName: namings[0], namings, grade: 'ثقة', source: 'synthetic' };
}

function explanation(id: string, bookId: string): Row {
  return {
    id, bookId, kind: 'explanation', startBlockId: `${bookId}:p1:0`, startOffset: 0,
    endBlockId: `${bookId}:p1:0`, endOffset: 4, createdAt: T0, collapsed: false, parentCardId: null,
    query: 'Why?', explanation: 'A synthetic explanation.', localSources: [], webSources: [],
    status: 'complete', providerId: 'anthropic', model: 'synthetic-model',
  };
}

function sharh(id: string, bookId: string): Row {
  return {
    id, bookId, kind: 'sharh', startBlockId: `${bookId}:p1:0`, startOffset: 0,
    endBlockId: `${bookId}:p1:0`, endOffset: 4, createdAt: T0, collapsed: false,
    sharhBookId: D, text: 'شرح تجريبي',
  };
}

/**
 * A confirmed ḥadīth for a quoted passage (version 13), keyed as the caller
 * keys it: `${bookId}|${blockId}|${quote}`.
 */
function confirmation(bookId: string, blockId: string, quote: string, name: string, position?: number): Row {
  const row: Row = { key: `${bookId}|${blockId}|${quote}`, bookId, blockId, quote, name, confirmedAt: T0 };
  if (position !== undefined) row.position = position;
  return row;
}

function shareRecord(id: string, bookId: string, createdAt: number): Row {
  return {
    id, key: `share-key-${id}`, title: `مشاركة ${id}`, bookId, bookTitle: 'كتاب تجريبي',
    rangeLabel: 'الباب الأول', createdAt, bytes: 512, blocks: 2, cards: 1, marks: 1,
  };
}

const SETTINGS: Row = {
  providerId: 'gemini', activeProfileId: 'profile-d', fontFamily: 'Amiri', fontSize: 22,
  lineHeight: 1.9, panelWidth: 380, panelCollapsed: false, panelPosition: 'right',
  panelScope: 'visible', quranTranslationId: 20, quranTranslationName: 'Synthetic',
  hadithSourceId: 'sunnah', compileEnabled: false,
};

/**
 * One or two rows in each of the 28 stores — every store the whole-tablet
 * transfer moves, the backup reads, or an upgrade must keep. Keys are chosen
 * so key order differs from insertion order in the stores whose order a
 * method sorts.
 */
export function syntheticRows(): Rows {
  return {
    books: [book(A, 990001, 'كتاب المثال'), book(B, 990002, 'كتاب التراجم', { importedAt: T0 + 1 })],
    tocNodes: [toc(A, 0, 'الباب الأول', 1), toc(A, 1, 'الباب الثاني', 2), toc(B, 0, 'باب', 1)],
    pages: [page(A, 1), page(A, 2), page(B, 1)],
    blocks: [
      block(A, 1, 0, `قال تعالى: ﴿${IKHLAS}﴾ وهذا نص تجريبي.`),
      block(A, 1, 1, 'الطهارة شرط الصلاة في هذا المثال.'),
      block(A, 2, 2, 'باب آخر من النص التجريبي.'),
      block(B, 1, 0, 'ترجمة رجل من الرواة، نص تجريبي.'),
    ],
    entities: [entity('ent-a1', A)],
    dictionaryEntries: [dictionaryEntry('dict-b1', B)],
    marks: [mark('mark-a1', A)],
    cards: [card('card-a1', A, 'cache-a1'), card('card-b1', B, 'cache-b1')],
    explanationCards: [explanation('explain-a1', A)],
    sharhCards: [sharh('sharh-a1', A)],
    narratorProfiles: [
      narrator('itqan:1', 'itqan:shard-1', ['أحمد بن محمد', 'أحمد']),
      narrator(`taqrib:${A}:1`, `taqrib:${A}`, ['علي بن عبد الله', 'علي']),
    ],
    shareRecords: [shareRecord('share-a1', A, T0)],
    wordGlosses: [{
      word: 'الطهارة', display: 'الطَّهَارَة', root: 'طهر', meaning: 'purity', note: null,
      isTechnicalTerm: true, model: 'synthetic-model', createdAt: T0,
    }],
    qulResources: [{
      id: 'qul-d1', kind: 'tafsir', name: 'Synthetic tafsir', fileName: 'synthetic.json',
      byteSize: 100, entryCount: 2, format: 'json', importedAt: T0,
    }],
    qulEntries: [
      { id: 'qul-d1|112:1', resourceId: 'qul-d1', key: '112:1', value: { text: 'تفسير تجريبي' } },
      { id: 'qul-d1|112:2', resourceId: 'qul-d1', key: '112:2', value: { text: 'تفسير آخر' } },
    ],
    qulCompilations: [{
      cacheKey: 'compile-d1', ayahKey: '112:1', resourceIds: ['qul-d1'], providerId: 'gemini',
      model: 'synthetic-model', text: 'A synthetic compiled view.', createdAt: T0,
    }],
    biographyEntries: [{
      id: `${B}:bio1`, bookId: B, name: 'أحمد بن محمد', nameNormalized: 'احمد بن محمد', aliases: [],
      pageIndex: 1,
    }],
    profiles: [{
      id: 'profile-d', name: 'Synthetic profile', systemPrompt: 'Translate.', providerId: 'gemini',
      model: 'synthetic-model',
    }],
    glossary: [
      { id: 'gloss-2', arabic: 'النية', english: 'intention', note: null, addedAt: T0 + 2 },
      { id: 'gloss-1', arabic: 'الإخلاص', english: 'sincerity', note: 'synthetic', addedAt: T0 + 1 },
    ],
    quranVerses: [{
      reference: '112:1', arabic: 'قُلۡ هُوَ ٱللَّهُ أَحَدٌ', english: 'Say: He is God, One.',
      translationName: 'Synthetic', fetchedAt: T0,
    }],
    hadiths: [{
      reference: 'synthetic:1', collection: 'synthetic', number: '1', arabic: 'حديث تجريبي',
      english: 'A synthetic report.', grade: null, sourceUrl: null, fetchedAt: T0,
    }],
    crawlStates: [{ bookId: A, status: 'complete', nextPage: 3, failedPages: [], updatedAt: T0 }],
    positions: [
      { bookId: A, blockOrder: 1, updatedAt: T0 },
      { bookId: B, blockOrder: 0, updatedAt: T0 },
    ],
    settings: [{ ...SETTINGS, key: 'app' }],
    // Version 12 (lane UI-2). A pinned book, a book filed in a folder, and a
    // row for a book this tablet does not have (990004): the arrangement is
    // kept by Shamela ID whether or not the book is here.
    bookPlacements: [
      { shamelaId: 990002, pinned: true, position: 0, folderId: null, updatedAt: T0 },
      { shamelaId: 990001, pinned: false, position: 0, folderId: 'folder-d1', updatedAt: T0 },
      { shamelaId: 990004, pinned: false, position: 1, folderId: 'folder-d1', updatedAt: T0 },
    ],
    libraryFolders: [{ id: 'folder-d1', name: 'مجلد تجريبي', collapsed: false, createdAt: T0 }],
    // Version 13. One confirmation in each book; the one with a position is
    // of a collection whose numbers are not citable.
    hadithConfirmations: [
      confirmation(B, `${B}:p1:0`, 'ترجمه رجل', 'a ḥadīth of Jāmiʿ at-Tirmidhī', 412),
      confirmation(A, `${A}:p1:1`, 'الطهاره شرط الصلاه', 'Riyāḍ aṣ-Ṣāliḥīn 580'),
    ],
    // Version 14. A quick translation in each book; A's carries an accepted
    // machine vowelling, the field a card never has.
    quickTranslations: [
      quick('quick-a1', A, 'quick-cache-a1', T0, {
        vowelling: { text: 'الطَّهَارَةُ شَرْطُ الصَّلَاةِ', model: 'synthetic-vowelling-model', createdAt: T0 + 3 },
      }),
      quick('quick-b1', B, 'quick-cache-b1'),
    ],
  };
}

/** The synthetic rows of the named stores only, for an older database. */
function rowsFor(stores: string[]): Rows {
  const all = syntheticRows();
  return Object.fromEntries(stores.map((store) => [store, all[store] ?? []]));
}

// ------------------------------------------------------------------ recording

type Outcome =
  | { value: unknown }
  | { rejected: string }
  | { threw: string };

/**
 * The results of one phase, in call order.
 *
 * A call that throws synchronously is recorded as `threw`, one that returns a
 * rejected promise as `rejected`: Design §3 keeps each delegate's sync or
 * async form, and this is where that shows.
 */
class Recorder {
  readonly steps: [string, Outcome][] = [];
  readonly snapshots: Record<string, Rows> = {};
  readonly extra: Record<string, unknown> = {};

  async step(label: string, call: () => unknown): Promise<unknown> {
    let pending: unknown;
    try {
      pending = call();
    } catch (error) {
      this.steps.push([label, { threw: describe(error) }]);
      return undefined;
    }
    try {
      const value = await pending;
      this.steps.push([label, { value: toJson(value) }]);
      return value;
    } catch (error) {
      this.steps.push([label, { rejected: describe(error) }]);
      return undefined;
    }
  }

  async snapshot(label: string): Promise<void> {
    this.snapshots[label] = await pageHelpers().rows();
  }

  result(): unknown {
    return { steps: this.steps, snapshots: this.snapshots, ...this.extra };
  }
}

function describe(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return `non-Error: ${String(error)}`;
}

/** What JSON keeps of a value, with `undefined` made visible. */
function toJson(value: unknown): unknown {
  if (value === undefined) return '(undefined)';
  return JSON.parse(JSON.stringify(value, (_key, inner) => (inner === undefined ? '(undefined)' : inner)));
}

async function opened(record: Recorder): Promise<IdbStorageAdapter> {
  const adapter = new IdbStorageAdapter();
  await record.step('init', () => adapter.init());
  return adapter;
}

// ------------------------------------------------------------------ files

/** The file's text, gunzipped when it starts with the gzip magic bytes. */
async function textOf(blob: Blob): Promise<string> {
  const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  if (head[0] === 0x1f && head[1] === 0x8b) {
    const stream = blob.stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).text();
  }
  return blob.text();
}

async function base64Of(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function fileFrom(base64: string, name: string): File {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new File([bytes], name);
}

/** A file's type and text, which the record keeps, and its bytes, for the next tablet. */
async function fileRecord(blob: Blob): Promise<{ type: string; text: string; base64: string }> {
  return { type: blob.type, text: await textOf(blob), base64: await base64Of(blob) };
}

/**
 * A per-book file with one block line removed: the header still counts it.
 * Uncompressed, so it has no gzip magic bytes and the reader takes it as plain
 * text (by its content since FOUND_ISSUES 78; the name no longer decides).
 */
function shortFile(text: string): File {
  const lines = text.split('\n');
  const lastBlock = lines.map((line) => line.startsWith('{"kind":"block"')).lastIndexOf(true);
  lines.splice(lastBlock, 1);
  return new File([lines.join('\n')], 'a.hashiya');
}

// ------------------------------------------------------------------ phases

type Phase = (input: Record<string, unknown>) => Promise<unknown>;

/** Writes the synthetic rows of the given stores straight into the database. */
async function seedRaw(stores: string[]): Promise<void> {
  await pageHelpers().put(rowsFor(stores));
}

const ALL_STORES = Object.keys(syntheticRows());

/** The stores a work backup carries (exportWork's fields, settings included). */
const WORK_STORES = ['cards', 'explanationCards', 'sharhCards', 'marks', 'glossary', 'profiles', 'positions',
  'wordGlosses', 'quranVerses', 'hadiths', 'shareRecords', 'qulCompilations', 'bookPlacements', 'libraryFolders',
  'hadithConfirmations', 'quickTranslations', 'settings'];

/** The four stores a starter pack may carry, written here by hand, not taken from the module. */
const PACK_STORES = ['qulResources', 'qulEntries', 'glossary', 'profiles'];

/** The resources ticked for the pack in `pack-export`. */
const PACK_TICKED = ['qul-d1', 'qul_src_tirmidhi', 'qul_src_bukhari', 'qul-seed-matching-ayah'];

/** A hadith-json resource row of `collection`, as a sunnah.com dump import writes it. */
function collectionResource(id: string, collection: string, name: string, entryCount: number, extra: Row = {}): Row {
  return {
    id, kind: 'hadith-json', name, fileName: `${collection}.json`, byteSize: 100, entryCount, format: 'json',
    importedAt: T0, collection, numbering: 'sunnah', sourceUpdatedAt: '2026-06-17', honorifics: 'normalize', ...extra,
  };
}

/** One ḥadīth row; `n` makes the Arabic differ from row to row. */
function hadithRow(resourceId: string, collection: string, n: number, arabic = 'حديث تجريبي'): Row {
  return {
    id: `${resourceId}|${collection}:${n}`, resourceId, key: `${collection}:${n}`,
    value: { t: 'hadith-json', number: n, arabic: `${arabic} ${n}`, text: `report ${n}` },
  };
}

/**
 * The QUL rows the sending tablet holds beside `syntheticRows`' tafsīr
 * (qul-d1), for the starter-pack scenario only, so no older scenario's rows
 * change:
 *   - qul-d1-b, a tafsīr not ticked, whose id begins with qul-d1's: its rows
 *     sort just before qul-d1's ('-' is below '|'), and none may travel;
 *   - Tirmidhī and Bukhārī from sunnah.com's dump, ticked: Tirmidhī with a
 *     text-index part and a number map, which travel with it (Q11); Bukhārī
 *     with 501 rows, so the file holds three lines of it (250, 250, 1) and
 *     the import writes one full chunk of 500, then the last row with the
 *     resource row;
 *   - Mālik from hadith-json (personal use) and the seeded sūrah
 *     introductions (in copyright), which the export refuses;
 *   - the seeded matching-ayah, ticked although every install has it.
 */
function packSourceRows(): Rows {
  return {
    qulResources: [
      { id: 'qul-d1-b', kind: 'tafsir', name: 'Synthetic tafsir B', fileName: 'b.json', byteSize: 10, entryCount: 1, format: 'json', importedAt: T0 },
      collectionResource('qul_src_tirmidhi', 'tirmidhi', 'Jāmiʿ at-Tirmidhī — sunnah.com', 2),
      collectionResource('qul_src_bukhari', 'bukhari', 'Ṣaḥīḥ al-Bukhārī — sunnah.com', 501),
      { ...collectionResource('qul_src_malik', 'malik', 'Muwaṭṭaʾ Mālik — hadith-json', 1), numbering: undefined },
      {
        id: 'qul-seed-surah-info-en', kind: 'surah-info', name: 'Surah info', fileName: 'surah-info-en.json', byteSize: 10,
        entryCount: 1, format: 'json', importedAt: T0, seed: { slug: 'surah-info-en', version: 1 },
      },
      {
        id: 'qul-seed-matching-ayah', kind: 'ayah-matching', name: 'Matching ayah', fileName: 'matching-ayah.json', byteSize: 10,
        entryCount: 1, format: 'json', importedAt: T0, seed: { slug: 'matching-ayah', version: 1 },
      },
    ],
    qulEntries: [
      { id: 'qul-d1-b|112:1', resourceId: 'qul-d1-b', key: '112:1', value: { text: 'تفسير لم يختر' } },
      hadithRow('qul_src_tirmidhi', 'tirmidhi', 1),
      hadithRow('qul_src_tirmidhi', 'tirmidhi', 2),
      { id: 'qul_src_tirmidhi|idx:tirmidhi:0', resourceId: 'qul_src_tirmidhi', key: 'idx:tirmidhi:0', value: { t: 'hadith-index', v: 1, part: 0, hashes: 'AAAA', postings: 'AAAA' } },
      { id: 'qul_src_tirmidhi|num:tirmidhi', resourceId: 'qul_src_tirmidhi', key: 'num:tirmidhi', value: { t: 'hadith-numbers', v: 2, collection: 'tirmidhi', map: { 1: [1], 2: [2] } } },
      // Bare rows, so the record's copy of the file stays small.
      ...Array.from({ length: 501 }, (_, i) => ({
        id: `qul_src_bukhari|bukhari:${i + 1}`, resourceId: 'qul_src_bukhari', key: `bukhari:${i + 1}`, value: { number: i + 1 },
      })),
      hadithRow('qul_src_malik', 'malik', 1),
      { id: 'qul-seed-surah-info-en|1', resourceId: 'qul-seed-surah-info-en', key: '1', value: { text: 'introduction' } },
      { id: 'qul-seed-matching-ayah|112:1', resourceId: 'qul-seed-matching-ayah', key: '112:1', value: { matches: [] } },
    ],
  };
}

/**
 * The receiving tablet of `pack-import`'s merge: books and the work on them,
 * a settings row and a published share, its own glossary (one term the pack
 * has, spelled الاخلاص where the pack spells الإخلاص), a profile under the
 * pack's profile id, its own Tirmidhī under another id, its own seeded
 * matching-ayah with other rows, and a row an interrupted import of the
 * pack's Bukhārī left (no resource row lists it).
 */
function packTargetRows(): Rows {
  const all = syntheticRows();
  return {
    books: all.books,
    blocks: all.blocks,
    cards: [card('card-target', A, 'cache-target')],
    marks: all.marks,
    quickTranslations: all.quickTranslations,
    settings: all.settings,
    shareRecords: all.shareRecords,
    glossary: [
      { id: 'gloss-target', arabic: 'كلمة', english: 'word', note: null, addedAt: T0 },
      { id: 'gloss-target-ikhlas', arabic: 'الاخلاص', english: 'devotion', note: null, addedAt: T0 + 5 },
    ],
    profiles: [{ id: 'profile-d', name: 'The tester’s own edit', systemPrompt: 'Translate freely.', providerId: 'gemini', model: 'synthetic-model' }],
    qulResources: [
      collectionResource('qul_target_tirmidhi', 'tirmidhi', 'Jāmiʿ at-Tirmidhī — the tester’s own', 1, { importedAt: T0 + 9 }),
      {
        id: 'qul-seed-matching-ayah', kind: 'ayah-matching', name: 'Matching ayah (seeded here)', fileName: 'matching-ayah.json',
        byteSize: 10, entryCount: 1, format: 'json', importedAt: T0 + 9, seed: { slug: 'matching-ayah', version: 1 },
      },
    ],
    qulEntries: [
      hadithRow('qul_target_tirmidhi', 'tirmidhi', 1, 'نص الجهاز'),
      { id: 'qul-seed-matching-ayah|112:1', resourceId: 'qul-seed-matching-ayah', key: '112:1', value: { matches: ['here'] } },
      { id: 'qul_src_bukhari|stale:1', resourceId: 'qul_src_bukhari', key: 'stale:1', value: { left: 'by an interrupted import' } },
    ],
  };
}

const phases: Record<string, Phase> = {
  // -------------------------------------------------- schema and upgrades

  /** `init` alone, on whatever database the script built first. */
  async open() {
    const record = new Recorder();
    const adapter = await opened(record);
    await record.step('schemaVersion', () => adapter.schemaVersion);
    return record.result();
  },

  /** The old database's stores filled with one row each, then `init`. */
  async 'seed-then-open'(input) {
    await seedRaw(input.stores as string[]);
    return phases.open(input);
  },

  // -------------------------------------------------- method families

  /**
   * Every method of the interface on an adapter whose `init` was never
   * awaited, in the interface's order. Each is recorded as `rejected` (an
   * async method: the handle is read inside the promise), `threw` (read
   * synchronously — today only `listStoreNames`) or a value (an early return
   * before the handle is read, or the `schemaVersion` getter). Plan Design §3
   * keeps each delegate's sync or async form, and R5 relies on this to catch
   * a delegate that reads `this.handle` before it returns a promise.
   *
   * The calls are checked against the class's own prototype, so a method the
   * list misses — or one it names that the class lacks — fails the harness
   * rather than going unrecorded.
   */
  async 'before-init'() {
    const record = new Recorder();
    const s = new IdbStorageAdapter();
    const rows = syntheticRows();
    const r = (name: string, i = 0) => rows[name][i] as never;
    const calls: [string, string, () => unknown][] = [
      ['putBook', 'putBook', () => s.putBook(r('books'))],
      ['getBook', 'getBook', () => s.getBook(A)],
      ['listBooks', 'listBooks', () => s.listBooks()],
      ['deleteBook', 'deleteBook', () => s.deleteBook(A)],
      ['deleteStagedImports', 'deleteStagedImports', () => s.deleteStagedImports()],
      ['adoptStagedBook', 'adoptStagedBook', () => s.adoptStagedBook(r('books'), r('crawlStates'))],
      ['putTocNodes', 'putTocNodes', () => s.putTocNodes(rows.tocNodes as never)],
      ['listTocNodes', 'listTocNodes', () => s.listTocNodes(A)],
      ['putPage', 'putPage', () => s.putPage(r('pages'))],
      ['putPages', 'putPages', () => s.putPages([r('pages')])],
      ['getPage', 'getPage', () => s.getPage(A, 1)],
      ['listFetchedPageIndices', 'listFetchedPageIndices', () => s.listFetchedPageIndices(A)],
      ['listPageMeta', 'listPageMeta', () => s.listPageMeta(A)],
      ['countPages', 'countPages', () => s.countPages(A)],
      ['putBlocks([])', 'putBlocks', () => s.putBlocks([])],
      ['putBlocks', 'putBlocks', () => s.putBlocks(rows.blocks as never)],
      ['deleteBlocksForPage', 'deleteBlocksForPage', () => s.deleteBlocksForPage(`${A}:p1`)],
      ['listBlocksForPage', 'listBlocksForPage', () => s.listBlocksForPage(`${A}:p1`)],
      ['listBlocks', 'listBlocks', () => s.listBlocks(A)],
      ['getBlock', 'getBlock', () => s.getBlock(`${A}:p1:0`)],
      ['countBlocks', 'countBlocks', () => s.countBlocks(A)],
      ['searchBlocks ""', 'searchBlocks', () => s.searchBlocks(A, '', 10)],
      ['searchBlocks', 'searchBlocks', () => s.searchBlocks(A, normalize('الطهارة'), 10)],
      ['searchBlocksLoose ""', 'searchBlocksLoose', () => s.searchBlocksLoose(A, '', 10)],
      ['searchBlocksLoose', 'searchBlocksLoose', () => s.searchBlocksLoose(A, letterFold(normalize('الطهارة')), 10)],
      ['putEntities([])', 'putEntities', () => s.putEntities([])],
      ['putEntities', 'putEntities', () => s.putEntities(rows.entities as never)],
      ['listEntities', 'listEntities', () => s.listEntities(A)],
      ['clearEntities', 'clearEntities', () => s.clearEntities(A)],
      ['putDictionaryEntries([])', 'putDictionaryEntries', () => s.putDictionaryEntries([])],
      ['putDictionaryEntries', 'putDictionaryEntries', () => s.putDictionaryEntries(rows.dictionaryEntries as never)],
      ['listDictionaryEntries', 'listDictionaryEntries', () => s.listDictionaryEntries(B)],
      ['clearDictionaryEntries', 'clearDictionaryEntries', () => s.clearDictionaryEntries(B)],
      ['putMarks([])', 'putMarks', () => s.putMarks([])],
      ['putMarks', 'putMarks', () => s.putMarks(rows.marks as never)],
      ['listMarks', 'listMarks', () => s.listMarks(A)],
      ['deleteMarks([])', 'deleteMarks', () => s.deleteMarks([])],
      ['deleteMarks', 'deleteMarks', () => s.deleteMarks(['mark-a1'])],
      ['putCard', 'putCard', () => s.putCard(r('cards'))],
      ['listCards', 'listCards', () => s.listCards(A)],
      ['getCardByCacheKey', 'getCardByCacheKey', () => s.getCardByCacheKey('cache-a1')],
      ['deleteCard', 'deleteCard', () => s.deleteCard('card-a1')],
      ['putProfile', 'putProfile', () => s.putProfile(r('profiles'))],
      ['listProfiles', 'listProfiles', () => s.listProfiles()],
      ['getProfile', 'getProfile', () => s.getProfile('profile-d')],
      ['deleteProfile', 'deleteProfile', () => s.deleteProfile('profile-d')],
      ['putGlossaryEntry', 'putGlossaryEntry', () => s.putGlossaryEntry(r('glossary'))],
      ['listGlossary', 'listGlossary', () => s.listGlossary()],
      ['deleteGlossaryEntry', 'deleteGlossaryEntry', () => s.deleteGlossaryEntry('gloss-1')],
      ['putQuranVerse', 'putQuranVerse', () => s.putQuranVerse(r('quranVerses'))],
      ['getQuranVerse', 'getQuranVerse', () => s.getQuranVerse('112:1')],
      ['putHadith', 'putHadith', () => s.putHadith(r('hadiths'))],
      ['getHadith', 'getHadith', () => s.getHadith('synthetic:1')],
      ['putQulResource', 'putQulResource', () => s.putQulResource(r('qulResources'))],
      ['listQulResources', 'listQulResources', () => s.listQulResources()],
      ['deleteQulResource', 'deleteQulResource', () => s.deleteQulResource('qul-d1')],
      ['putQulEntries', 'putQulEntries', () => s.putQulEntries(rows.qulEntries as never)],
      ['getQulEntry', 'getQulEntry', () => s.getQulEntry('qul-d1', '112:1')],
      ['getQulEntries', 'getQulEntries', () => s.getQulEntries('qul-d1', ['112:1'])],
      ['putBiographyEntries', 'putBiographyEntries', () => s.putBiographyEntries(rows.biographyEntries as never)],
      ['listBiographyEntries()', 'listBiographyEntries', () => s.listBiographyEntries()],
      ['listBiographyEntries(B)', 'listBiographyEntries', () => s.listBiographyEntries(B)],
      ['clearBiographyEntries', 'clearBiographyEntries', () => s.clearBiographyEntries(B)],
      ['putQulCompilation', 'putQulCompilation', () => s.putQulCompilation(r('qulCompilations'))],
      ['getQulCompilation', 'getQulCompilation', () => s.getQulCompilation('compile-d1')],
      ['putCrawlState', 'putCrawlState', () => s.putCrawlState(r('crawlStates'))],
      ['getCrawlState', 'getCrawlState', () => s.getCrawlState(A)],
      ['putReadingPosition', 'putReadingPosition', () => s.putReadingPosition(r('positions'))],
      ['getReadingPosition', 'getReadingPosition', () => s.getReadingPosition(A)],
      ['putSettings', 'putSettings', () => s.putSettings(SETTINGS as never)],
      ['getSettings', 'getSettings', () => s.getSettings()],
      ['putExplanationCard', 'putExplanationCard', () => s.putExplanationCard(r('explanationCards'))],
      ['listExplanationCards', 'listExplanationCards', () => s.listExplanationCards(A)],
      ['deleteExplanationCard', 'deleteExplanationCard', () => s.deleteExplanationCard('explain-a1')],
      ['putSharhCard', 'putSharhCard', () => s.putSharhCard(r('sharhCards'))],
      ['listSharhCards', 'listSharhCards', () => s.listSharhCards(A)],
      ['deleteSharhCard', 'deleteSharhCard', () => s.deleteSharhCard('sharh-a1')],
      ['putNarratorProfiles([])', 'putNarratorProfiles', () => s.putNarratorProfiles([])],
      ['putNarratorProfiles', 'putNarratorProfiles', () => s.putNarratorProfiles(rows.narratorProfiles as never)],
      ['findNarratorProfiles (two letters)', 'findNarratorProfiles', () => s.findNarratorProfiles('أح')],
      ['findNarratorProfiles', 'findNarratorProfiles', () => s.findNarratorProfiles('أحمد')],
      ['listNarratorShards', 'listNarratorShards', () => s.listNarratorShards()],
      ['deleteNarratorShard', 'deleteNarratorShard', () => s.deleteNarratorShard('itqan:shard-1')],
      ['putShareRecord', 'putShareRecord', () => s.putShareRecord(r('shareRecords'))],
      ['listShareRecords', 'listShareRecords', () => s.listShareRecords()],
      ['deleteShareRecord', 'deleteShareRecord', () => s.deleteShareRecord('share-a1')],
      ['putWordGloss', 'putWordGloss', () => s.putWordGloss(r('wordGlosses'))],
      ['getWordGloss', 'getWordGloss', () => s.getWordGloss('الطهارة')],
      ['listWordGlosses', 'listWordGlosses', () => s.listWordGlosses()],
      ['listBookPlacements', 'listBookPlacements', () => s.listBookPlacements()],
      ['putBookPlacements([])', 'putBookPlacements', () => s.putBookPlacements([])],
      ['putBookPlacements', 'putBookPlacements', () => s.putBookPlacements(rows.bookPlacements as never)],
      ['listLibraryFolders', 'listLibraryFolders', () => s.listLibraryFolders()],
      ['putLibraryFolder', 'putLibraryFolder', () => s.putLibraryFolder(r('libraryFolders'))],
      ['deleteLibraryFolder', 'deleteLibraryFolder', () => s.deleteLibraryFolder('folder-d1')],
      ['getHadithConfirmations', 'getHadithConfirmations', () => s.getHadithConfirmations(A)],
      ['putHadithConfirmation', 'putHadithConfirmation', () => s.putHadithConfirmation(r('hadithConfirmations', 1))],
      ['deleteHadithConfirmation', 'deleteHadithConfirmation', () => s.deleteHadithConfirmation(`${A}|${A}:p1:1|الطهاره شرط الصلاه`)],
      ['listHadithConfirmations', 'listHadithConfirmations', () => s.listHadithConfirmations()],
      ['rewriteHadithConfirmations', 'rewriteHadithConfirmations', () => s.rewriteHadithConfirmations([])],
      ['putQuickTranslation', 'putQuickTranslation', () => s.putQuickTranslation(r('quickTranslations'))],
      ['listQuickTranslations', 'listQuickTranslations', () => s.listQuickTranslations(A)],
      ['getQuickTranslationByCacheKey', 'getQuickTranslationByCacheKey', () => s.getQuickTranslationByCacheKey('quick-cache-a1')],
      ['deleteQuickTranslation', 'deleteQuickTranslation', () => s.deleteQuickTranslation('quick-a1')],
      ['exportWork', 'exportWork', () => s.exportWork()],
      ['importWork', 'importWork', () => s.importWork({ cards: [] } as never)],
      ['schemaVersion', 'schemaVersion', () => s.schemaVersion],
      ['listStoreNames', 'listStoreNames', () => s.listStoreNames()],
      ['countStoreRows', 'countStoreRows', () => s.countStoreRows('books')],
      ['readStoreRows', 'readStoreRows', () => s.readStoreRows('books', undefined, 10)],
      ['putStoreRows([])', 'putStoreRows', () => s.putStoreRows('books', [])],
      ['putStoreRows', 'putStoreRows', () => s.putStoreRows('books', rows.books)],
      ['clearAllStores', 'clearAllStores', () => s.clearAllStores()],
    ];

    // The class's own members, less `init` and the private `handle` getter.
    // Phase 4 moved the other private helpers (`purgeIndex`, `loadSearchIndex`,
    // `untyped`) out of the class, so they are no longer listed; one that is
    // added back makes this fail until it is named. (`lazyHandle` is an
    // instance field, not on the prototype.)
    const PRIVATE = new Set(['constructor', 'init', 'handle']);
    const members = Object.getOwnPropertyNames(IdbStorageAdapter.prototype).filter((name) => !PRIVATE.has(name));
    const called = new Set(calls.map(([, method]) => method));
    const missing = members.filter((name) => !called.has(name));
    const unknown = [...called].filter((name) => !members.includes(name));
    if (missing.length > 0 || unknown.length > 0) {
      throw new Error(`before-init does not cover the class: missing ${missing.join(', ') || 'none'}; not in the class ${unknown.join(', ') || 'none'}`);
    }
    record.extra.methodsCovered = called.size;

    for (const [label, , call] of calls) await record.step(label, call);
    return record.result();
  },

  async 'family-books'() {
    const record = new Recorder();
    const s = await opened(record);
    const rows = syntheticRows();
    await record.step('putBook A', () => s.putBook(rows.books[0] as never));
    await record.step('putBook B', () => s.putBook(rows.books[1] as never));
    await record.step('getBook A', () => s.getBook(A));
    await record.step('getBook missing', () => s.getBook('shamela-999999'));
    await record.step('listBooks (newest import first)', () => s.listBooks());
    await record.step('putBook A again (replaces)', () => s.putBook({ ...rows.books[0], title: 'عنوان جديد' } as never));
    await record.step('listBooks', () => s.listBooks());
    return record.result();
  },

  async 'family-toc'() {
    const record = new Recorder();
    const s = await opened(record);
    await record.step('putTocNodes', () => s.putTocNodes([
      toc(A, 1, 'الثاني', 2), toc(A, 0, 'الأول', 1), toc(B, 0, 'باب', 1),
    ] as never));
    await record.step('listTocNodes A (by order)', () => s.listTocNodes(A));
    await record.step('listTocNodes missing', () => s.listTocNodes('shamela-999999'));
    return record.result();
  },

  async 'family-pages'() {
    const record = new Recorder();
    const s = await opened(record);
    for (const [bookId, index, volume, printPage] of [[A, 3, 2, 5], [A, 1, 1, 9], [A, 2, null, null], [B, 1, 1, 1]] as const) {
      await record.step(`putPage ${bookId} p${index}`, () => s.putPage(page(bookId, index, { volume, printPage }) as never));
    }
    await record.step('getPage A 2', () => s.getPage(A, 2));
    await record.step('getPage A 9 (missing)', () => s.getPage(A, 9));
    await record.step('listFetchedPageIndices A', () => s.listFetchedPageIndices(A));
    await record.step('listFetchedPageIndices missing', () => s.listFetchedPageIndices('shamela-999999'));
    await record.step('listPageMeta A', () => s.listPageMeta(A));
    await record.step('countPages A', () => s.countPages(A));
    await record.step('countPages B', () => s.countPages(B));
    // The crawl's batch write (ingest/crawler.ts), after the reads above so
    // their record stands: an empty batch, then two new pages and one already
    // stored, rewritten, in one call, and the reads that show it.
    await record.step('putPages([])', () => s.putPages([]));
    await record.step('putPages A p4, p5 and p1 again', () => s.putPages([
      page(A, 4, { volume: 2, printPage: 6 }),
      page(A, 5, { volume: 2, printPage: 7 }),
      page(A, 1, { volume: 1, printPage: 10 }),
    ] as never));
    await record.step('listFetchedPageIndices A after putPages', () => s.listFetchedPageIndices(A));
    await record.step('listPageMeta A after putPages', () => s.listPageMeta(A));
    await record.step('countPages A after putPages', () => s.countPages(A));
    return record.result();
  },

  async 'family-blocks'() {
    const record = new Recorder();
    const s = await opened(record);
    const query = normalize('الطهارة');
    await record.step('putBlocks([])', () => s.putBlocks([]));
    await record.step('putBlocks A', () => s.putBlocks([
      block(A, 2, 2, 'باب الطهارة الثاني.'),
      block(A, 1, 0, 'الطهارة شرط الصلاة.'),
      block(A, 1, 1, 'وقال: الطَّهارةُ، نصف الإيمان.'),
    ] as never));
    await record.step('putBlocks B', () => s.putBlocks([block(B, 1, 0, 'الطهارة في كتاب آخر.')] as never));
    await record.step('listBlocksForPage A p1', () => s.listBlocksForPage(`${A}:p1`));
    await record.step('listBlocks A', () => s.listBlocks(A));
    await record.step('getBlock', () => s.getBlock(`${A}:p1:1`));
    await record.step('getBlock missing', () => s.getBlock('nope'));
    await record.step('countBlocks A', () => s.countBlocks(A));
    await record.step('searchBlocks A ""', () => s.searchBlocks(A, '', 10));
    await record.step('searchBlocks A', () => s.searchBlocks(A, query, 10));
    await record.step('searchBlocks A limit 1', () => s.searchBlocks(A, query, 1));
    await record.step('searchBlocksLoose A ""', () => s.searchBlocksLoose(A, '', 10));
    await record.step('searchBlocksLoose A', () => s.searchBlocksLoose(A, letterFold(query), 10));
    // The in-memory index is now built for A; a later write must invalidate it.
    await record.step('putBlocks A (adds a hit)', () => s.putBlocks([block(A, 2, 3, 'تمام الطهارة.')] as never));
    await record.step('searchBlocks A after putBlocks', () => s.searchBlocks(A, query, 10));
    await record.step('deleteBlocksForPage A p2', () => s.deleteBlocksForPage(`${A}:p2`));
    await record.step('searchBlocks A after deleteBlocksForPage', () => s.searchBlocks(A, query, 10));
    await record.step('deleteBlocksForPage missing', () => s.deleteBlocksForPage('nope'));
    await record.step('countBlocks A', () => s.countBlocks(A));
    return record.result();
  },

  async 'family-entities-dictionary'() {
    const record = new Recorder();
    const s = await opened(record);
    // 501 rows: one past the 500-row batch both writers use.
    const many = (make: (i: number) => Row) => Array.from({ length: 501 }, (_, i) => make(i));
    await record.step('putEntities([])', () => s.putEntities([]));
    await record.step('putEntities A x501', () => s.putEntities(many((i) => entity(`ent-a${String(i).padStart(4, '0')}`, A)) as never));
    await record.step('putEntities B x2', () => s.putEntities([entity('ent-b1', B), entity('ent-b2', B)] as never));
    await record.step('listEntities A', () => s.listEntities(A));
    await record.step('clearEntities A', () => s.clearEntities(A));
    await record.step('listEntities A after clear', () => s.listEntities(A));
    await record.step('listEntities B', () => s.listEntities(B));
    await record.step('putDictionaryEntries([])', () => s.putDictionaryEntries([]));
    await record.step('putDictionaryEntries D x501', () => s.putDictionaryEntries(many((i) => dictionaryEntry(`dict-d${String(i).padStart(4, '0')}`, D)) as never));
    await record.step('putDictionaryEntries B', () => s.putDictionaryEntries([dictionaryEntry('dict-b1', B, 'علم')] as never));
    await record.step('listDictionaryEntries D', () => s.listDictionaryEntries(D));
    await record.step('clearDictionaryEntries D', () => s.clearDictionaryEntries(D));
    await record.step('listDictionaryEntries D after clear', () => s.listDictionaryEntries(D));
    await record.step('listDictionaryEntries B', () => s.listDictionaryEntries(B));
    return record.result();
  },

  async 'family-marks'() {
    const record = new Recorder();
    const s = await opened(record);
    await record.step('putMarks([])', () => s.putMarks([]));
    await record.step('putMarks', () => s.putMarks([mark('mark-2', A), mark('mark-1', A, `${A}:p1:1`), mark('mark-3', B)] as never));
    await record.step('listMarks A', () => s.listMarks(A));
    await record.step('putMarks mark-2 again (same key, moved) and mark-4', () => s.putMarks([
      mark('mark-2', A, `${A}:p2:2`), mark('mark-4', A),
    ] as never));
    await record.step('listMarks A', () => s.listMarks(A));
    await record.step('deleteMarks([])', () => s.deleteMarks([]));
    await record.step('deleteMarks mark-1, missing', () => s.deleteMarks(['mark-1', 'nope']));
    await record.step('listMarks A', () => s.listMarks(A));
    return record.result();
  },

  async 'family-cards'() {
    const record = new Recorder();
    const s = await opened(record);
    await record.step('putCard a1', () => s.putCard(card('card-a1', A, 'cache-a1') as never));
    await record.step('putCard a2', () => s.putCard(card('card-a2', A, 'cache-a2') as never));
    await record.step('putCard b1', () => s.putCard(card('card-b1', B, 'cache-b1') as never));
    // A hit through the byCacheKey index, before the row is replaced.
    await record.step('getCardByCacheKey cache-a2', () => s.getCardByCacheKey('cache-a2'));
    // Over an existing key: a put replaces the row (an add would reject).
    await record.step('putCard a2 again (same key, new cache key)', () => s.putCard(card('card-a2', A, 'cache-a2-new', T0 + 5) as never));
    await record.step('listCards A', () => s.listCards(A));
    // The replaced row is found under its new cache key and no longer under
    // the old one, so a lookup that always missed or read the wrong index
    // would show.
    await record.step('getCardByCacheKey cache-a2 (the replaced key)', () => s.getCardByCacheKey('cache-a2'));
    await record.step('getCardByCacheKey cache-a2-new (the new key)', () => s.getCardByCacheKey('cache-a2-new'));
    await record.step('getCardByCacheKey missing', () => s.getCardByCacheKey('nope'));
    // FOUND_ISSUES 65 (lane B2): two finished cards under one key, the older
    // with the lower id, which the index gives back first: the newer is
    // served. Deleted again, so every later step sees the rows it saw before.
    await record.step('putCard b2-older and b2-newer (one cache key)', async () => {
      await s.putCard(card('card-b2a', B, 'cache-b2', T0 + 1) as never);
      await s.putCard(card('card-b2b', B, 'cache-b2', T0 + 9) as never);
    });
    await record.step('getCardByCacheKey cache-b2 (the newer)', () => s.getCardByCacheKey('cache-b2'));
    await record.step('deleteCard b2-older and b2-newer', async () => {
      await s.deleteCard('card-b2a');
      await s.deleteCard('card-b2b');
    });
    await record.step('deleteCard a1', () => s.deleteCard('card-a1'));
    await record.step('deleteCard missing', () => s.deleteCard('nope'));
    await record.step('listCards A', () => s.listCards(A));
    return record.result();
  },

  async 'family-profiles'() {
    const record = new Recorder();
    const s = await opened(record);
    const rows = syntheticRows();
    await record.step('putProfile', () => s.putProfile(rows.profiles[0] as never));
    await record.step('putProfile 2', () => s.putProfile({ ...rows.profiles[0], id: 'profile-c', name: 'Another' } as never));
    await record.step('listProfiles', () => s.listProfiles());
    await record.step('getProfile', () => s.getProfile('profile-c'));
    await record.step('getProfile missing', () => s.getProfile('nope'));
    await record.step('deleteProfile', () => s.deleteProfile('profile-d'));
    await record.step('listProfiles', () => s.listProfiles());
    return record.result();
  },

  async 'family-glossary'() {
    const record = new Recorder();
    const s = await opened(record);
    for (const [id, addedAt] of [['gloss-b', 300], ['gloss-a', 100], ['gloss-c', 200]] as const) {
      await record.step(`putGlossaryEntry ${id}`, () => s.putGlossaryEntry({ id, arabic: 'كلمة', english: id, note: null, addedAt } as never));
    }
    await record.step('listGlossary (by addedAt)', () => s.listGlossary());
    await record.step('deleteGlossaryEntry gloss-a', () => s.deleteGlossaryEntry('gloss-a'));
    await record.step('listGlossary', () => s.listGlossary());
    return record.result();
  },

  async 'family-retrieval-cache'() {
    const record = new Recorder();
    const s = await opened(record);
    const rows = syntheticRows();
    await record.step('putQuranVerse', () => s.putQuranVerse(rows.quranVerses[0] as never));
    await record.step('getQuranVerse', () => s.getQuranVerse('112:1'));
    await record.step('getQuranVerse missing', () => s.getQuranVerse('1:1'));
    await record.step('putHadith', () => s.putHadith(rows.hadiths[0] as never));
    await record.step('getHadith', () => s.getHadith('synthetic:1'));
    await record.step('getHadith missing', () => s.getHadith('nope'));
    return record.result();
  },

  async 'family-qul'() {
    const record = new Recorder();
    const s = await opened(record);
    const resource = syntheticRows().qulResources[0];
    await record.step('putQulResource zeta', () => s.putQulResource({ ...resource, id: 'qul-z', name: 'Zeta words' } as never));
    await record.step('putQulResource alpha', () => s.putQulResource({ ...resource, id: 'qul-a', name: 'alpha tafsir' } as never));
    await record.step('listQulResources (by name)', () => s.listQulResources());
    await record.step('putQulEntries', () => s.putQulEntries([
      { id: 'qul-a|1:2', resourceId: 'qul-a', key: '1:2', value: 'b' },
      { id: 'qul-a|1:1', resourceId: 'qul-a', key: '1:1', value: 'a' },
      { id: 'qul-z|1:1', resourceId: 'qul-z', key: '1:1', value: 'z' },
    ] as never));
    await record.step('getQulEntry', () => s.getQulEntry('qul-a', '1:1'));
    await record.step('getQulEntry missing', () => s.getQulEntry('qul-a', '9:9'));
    await record.step('getQulEntries (a missing key)', () => s.getQulEntries('qul-a', ['1:2', '9:9', '1:1']));
    await record.step('deleteQulResource alpha', () => s.deleteQulResource('qul-a'));
    await record.step('listQulResources', () => s.listQulResources());
    await record.step('getQulEntries after delete', () => s.getQulEntries('qul-a', ['1:1', '1:2']));
    await record.step('putQulCompilation', () => s.putQulCompilation(syntheticRows().qulCompilations[0] as never));
    await record.step('getQulCompilation', () => s.getQulCompilation('compile-d1'));
    await record.step('getQulCompilation missing', () => s.getQulCompilation('nope'));
    return record.result();
  },

  async 'family-biography'() {
    const record = new Recorder();
    const s = await opened(record);
    const entry = (id: string, bookId: string) => ({ id, bookId, name: 'اسم', nameNormalized: 'اسم', aliases: [], pageIndex: 1 });
    await record.step('putBiographyEntries', () => s.putBiographyEntries([entry('bio-a2', A), entry('bio-a1', A), entry('bio-b1', B)] as never));
    await record.step('listBiographyEntries (every book)', () => s.listBiographyEntries());
    await record.step('listBiographyEntries A', () => s.listBiographyEntries(A));
    await record.step('clearBiographyEntries A', () => s.clearBiographyEntries(A));
    await record.step('listBiographyEntries (every book)', () => s.listBiographyEntries());
    return record.result();
  },

  async 'family-crawl-position-settings'() {
    const record = new Recorder();
    const s = await opened(record);
    await record.step('putCrawlState', () => s.putCrawlState({ bookId: A, status: 'paused', nextPage: 7, failedPages: [3], updatedAt: T0 } as never));
    await record.step('getCrawlState', () => s.getCrawlState(A));
    await record.step('getCrawlState missing', () => s.getCrawlState(B));
    await record.step('putReadingPosition', () => s.putReadingPosition({ bookId: A, blockOrder: 12, updatedAt: T0 } as never));
    await record.step('getReadingPosition', () => s.getReadingPosition(A));
    await record.step('getReadingPosition missing', () => s.getReadingPosition(B));
    await record.step('getSettings (none yet)', () => s.getSettings());
    await record.step('putSettings', () => s.putSettings(SETTINGS as never));
    await record.step('getSettings (the key field stripped)', () => s.getSettings());
    return record.result();
  },

  async 'family-explanation-sharh'() {
    const record = new Recorder();
    const s = await opened(record);
    await record.step('putExplanationCard a1', () => s.putExplanationCard(explanation('explain-a1', A) as never));
    await record.step('putExplanationCard b1', () => s.putExplanationCard(explanation('explain-b1', B) as never));
    await record.step('listExplanationCards A', () => s.listExplanationCards(A));
    await record.step('deleteExplanationCard a1', () => s.deleteExplanationCard('explain-a1'));
    await record.step('listExplanationCards A', () => s.listExplanationCards(A));
    await record.step('putSharhCard a1', () => s.putSharhCard(sharh('sharh-a1', A) as never));
    await record.step('putSharhCard b1', () => s.putSharhCard(sharh('sharh-b1', B) as never));
    await record.step('listSharhCards A', () => s.listSharhCards(A));
    await record.step('deleteSharhCard a1', () => s.deleteSharhCard('sharh-a1'));
    await record.step('listSharhCards A', () => s.listSharhCards(A));
    return record.result();
  },

  async 'family-narrators'() {
    const record = new Recorder();
    const s = await opened(record);
    // 501 in one shard (one past the 500-row batch), two Taqrīb rows sharing a
    // naming with each other and one with the Itqan shard.
    const itqan = Array.from({ length: 501 }, (_, i) =>
      narrator(`itqan:${String(i).padStart(4, '0')}`, 'itqan:shard-1', [`راو ${i}`, i === 0 ? 'أبو بكر' : `كنية ${i}`]));
    await record.step('putNarratorProfiles([])', () => s.putNarratorProfiles([]));
    await record.step('putNarratorProfiles itqan x501', () => s.putNarratorProfiles(itqan as never));
    await record.step('putNarratorProfiles taqrib x2', () => s.putNarratorProfiles([
      narrator(`taqrib:${A}:2`, `taqrib:${A}`, ['عبد الله بن عمر', 'أبو بكر']),
      narrator(`taqrib:${A}:1`, `taqrib:${A}`, ['عبد الله بن مسعود', 'أبو بكر']),
    ] as never));
    await record.step('findNarratorProfiles (two letters)', () => s.findNarratorProfiles('أب'));
    await record.step('findNarratorProfiles (multiEntry, three hits)', () => s.findNarratorProfiles('أبو بكر'));
    await record.step('findNarratorProfiles (one hit)', () => s.findNarratorProfiles('راو 7'));
    await record.step('findNarratorProfiles (none)', () => s.findNarratorProfiles('لا أحد'));
    await record.step('listNarratorShards', () => s.listNarratorShards());
    await record.step('deleteNarratorShard taqrib', () => s.deleteNarratorShard(`taqrib:${A}`));
    await record.step('listNarratorShards', () => s.listNarratorShards());
    await record.step('findNarratorProfiles after delete', () => s.findNarratorProfiles('أبو بكر'));
    return record.result();
  },

  async 'family-share-records'() {
    const record = new Recorder();
    const s = await opened(record);
    for (const [id, at] of [['share-1', 1], ['share-3', 3], ['share-2', 2]] as const) {
      await record.step(`putShareRecord ${id}`, () => s.putShareRecord(shareRecord(id, A, T0 + at) as never));
    }
    await record.step('listShareRecords (newest first)', () => s.listShareRecords());
    await record.step('deleteShareRecord share-3', () => s.deleteShareRecord('share-3'));
    await record.step('listShareRecords', () => s.listShareRecords());
    return record.result();
  },

  async 'family-word-glosses'() {
    const record = new Recorder();
    const s = await opened(record);
    const gloss = syntheticRows().wordGlosses[0];
    await record.step('putWordGloss', () => s.putWordGloss(gloss as never));
    await record.step('putWordGloss 2', () => s.putWordGloss({ ...gloss, word: 'الصلاة', meaning: 'prayer' } as never));
    await record.step('getWordGloss', () => s.getWordGloss('الطهارة'));
    await record.step('getWordGloss missing', () => s.getWordGloss('نوم'));
    await record.step('listWordGlosses', () => s.listWordGlosses());
    return record.result();
  },

  /**
   * The library's arrangement (version 12, lane UI-2): placements written in
   * one call and read back; folders listed in the order they were made
   * whatever their keys; a folder deleted, its books unfiled — an unpinned
   * one's place cleared, a pinned one's kept — and a book in another folder
   * and the books outside it untouched; and the rows left by `deleteBook`.
   */
  async 'family-library-arrangement'() {
    const record = new Recorder();
    const s = await opened(record);
    await record.step('listBookPlacements (empty)', () => s.listBookPlacements());
    await record.step('listLibraryFolders (empty)', () => s.listLibraryFolders());
    for (const [id, at, name] of [['folder-b', 2, 'ثانٍ'], ['folder-a', 3, 'ثالث'], ['folder-c', 1, 'أول']] as const) {
      await record.step(`putLibraryFolder ${id}`, () => s.putLibraryFolder({ id, name, collapsed: false, createdAt: T0 + at } as never));
    }
    await record.step('listLibraryFolders (by createdAt)', () => s.listLibraryFolders());
    await record.step('putLibraryFolder folder-a renamed and collapsed', () =>
      s.putLibraryFolder({ id: 'folder-a', name: 'ثالث (معدّل)', collapsed: true, createdAt: T0 + 3 } as never));
    const placement = (shamelaId: number, pinned: boolean, position: number | null, folderId: string | null) =>
      ({ shamelaId, pinned, position, folderId, updatedAt: T0 });
    await record.step('putBookPlacements', () => s.putBookPlacements([
      placement(990003, false, 1, 'folder-b'),
      placement(990001, false, 0, 'folder-b'),
      placement(990002, true, 4, 'folder-b'),
      placement(990004, false, 0, 'folder-c'),
      placement(990005, false, 2, null),
    ] as never));
    await record.step('putBookPlacements over an existing row', () => s.putBookPlacements([placement(990005, true, 0, null)] as never));
    await record.step('listBookPlacements (key order)', () => s.listBookPlacements());
    await record.step('deleteLibraryFolder folder-b', () => s.deleteLibraryFolder('folder-b'));
    await record.step('deleteLibraryFolder missing', () => s.deleteLibraryFolder('folder-x'));
    await record.step('listLibraryFolders', () => s.listLibraryFolders());
    await record.step('listBookPlacements', () => s.listBookPlacements());
    // A placement outlives its book: deleting the book leaves the row.
    await pageHelpers().put({ books: [book(A, 990001, 'كتاب المثال')] });
    await record.step('deleteBook A', () => s.deleteBook(A));
    await record.step('listBookPlacements after deleteBook', () => s.listBookPlacements());
    return record.result();
  },

  /**
   * The owner's confirmed ḥadīth per quoted passage (version 13): rows read by
   * book through the index, a passage confirmed again (a different candidate,
   * the same key) replacing its row, a confirmation withdrawn and a missing
   * key's delete resolving, and the rows `deleteBook` takes with its book —
   * the other book's kept.
   */
  async 'family-hadith-confirmations'() {
    const record = new Recorder();
    const s = await opened(record);
    const quote = 'انما الاعمال بالنيات';
    await record.step('getHadithConfirmations A (empty)', () => s.getHadithConfirmations(A));
    await record.step('putHadithConfirmation A p1:1', () =>
      s.putHadithConfirmation(confirmation(A, `${A}:p1:1`, quote, 'Riyāḍ aṣ-Ṣāliḥīn 1') as never));
    await record.step('putHadithConfirmation A p1:0 (a position, no citable number)', () =>
      s.putHadithConfirmation(confirmation(A, `${A}:p1:0`, 'قل هو الله احد', 'a ḥadīth of Jāmiʿ at-Tirmidhī', 2899) as never));
    await record.step('putHadithConfirmation B p1:0 (the same words, another book)', () =>
      s.putHadithConfirmation(confirmation(B, `${B}:p1:0`, quote, 'Ṣaḥīḥ al-Bukhārī 1') as never));
    await record.step('getHadithConfirmations A (key order)', () => s.getHadithConfirmations(A));
    await record.step('putHadithConfirmation A p1:1 again (another candidate replaces it)', () =>
      s.putHadithConfirmation({ ...confirmation(A, `${A}:p1:1`, quote, 'Ṣaḥīḥ Muslim 1907'), confirmedAt: T0 + 5 } as never));
    await record.step('getHadithConfirmations A', () => s.getHadithConfirmations(A));
    await record.step('deleteHadithConfirmation A p1:0', () => s.deleteHadithConfirmation(`${A}|${A}:p1:0|قل هو الله احد`));
    await record.step('deleteHadithConfirmation missing', () => s.deleteHadithConfirmation(`${A}|${A}:p9:9|لا شيء`));
    await record.step('getHadithConfirmations A', () => s.getHadithConfirmations(A));
    await record.step('getHadithConfirmations B', () => s.getHadithConfirmations(B));
    await record.step('getHadithConfirmations missing book', () => s.getHadithConfirmations('shamela-999999'));
    // Per book, as marks and cards are: deleting the book takes its rows.
    await pageHelpers().put({ books: [book(A, 990001, 'كتاب المثال')] });
    await record.step('deleteBook A', () => s.deleteBook(A));
    await record.step('getHadithConfirmations A after deleteBook', () => s.getHadithConfirmations(A));
    await record.step('getHadithConfirmations B after deleteBook A', () => s.getHadithConfirmations(B));
    // Plan step 5: every book's rows, and a re-import's compare-and-set
    // rewrite in one transaction. A row changed since it was read, or deleted
    // with its book, is skipped and never brought back.
    await record.step('putHadithConfirmation B p2:0 (a position)', () =>
      s.putHadithConfirmation(confirmation(B, `${B}:p2:0`, 'قل هو الله احد', 'a ḥadīth of Jāmiʿ at-Tirmidhī', 2899) as never));
    await record.step('listHadithConfirmations (every book, key order)', () => s.listHadithConfirmations());
    const bRow = confirmation(B, `${B}:p1:0`, quote, 'Ṣaḥīḥ al-Bukhārī 1');
    const bPosition = confirmation(B, `${B}:p2:0`, 'قل هو الله احد', 'a ḥadīth of Jāmiʿ at-Tirmidhī', 2899);
    const goneA: Row = { ...(confirmation(A, `${A}:p1:1`, quote, 'Ṣaḥīḥ Muslim 1907') as Row), confirmedAt: T0 + 5 };
    await record.step('rewriteHadithConfirmations: one renamed with its urn, one stale, one of a deleted book', () =>
      s.rewriteHadithConfirmations([
        { key: bRow.key as string, expected: bRow as never, next: { ...bRow, name: 'Ṣaḥīḥ al-Bukhārī 1', urn: 501 } as never },
        { key: bPosition.key as string, expected: { ...bPosition, position: 1 } as never, next: null },
        { key: goneA.key as string, expected: goneA as never, next: { ...goneA, urn: 9 } as never },
      ]));
    await record.step('rewriteHadithConfirmations: a drop', () =>
      s.rewriteHadithConfirmations([{ key: bPosition.key as string, expected: bPosition as never, next: null }]));
    await record.step('listHadithConfirmations after the rewrites', () => s.listHadithConfirmations());
    return record.result();
  },

  /**
   * Reading mode's quick translations (version 14): rows put and read by book
   * through the index; the cache lookup under the same rule as cards' — a
   * failed row and a partial one under the key are never served, and of two
   * finished rows the newer is, whatever their id order; a key held only by a
   * card is a miss here, and a quick row is never served as a card (the two
   * stores are apart); a delete, a missing id's delete resolving, and the rows
   * `deleteBook` takes with its book, the other book's kept.
   */
  async 'family-quick-translations'() {
    const record = new Recorder();
    const s = await opened(record);
    await record.step('listQuickTranslations A (empty)', () => s.listQuickTranslations(A));
    await record.step('putQuickTranslation a1 (with a vowelling)', () =>
      s.putQuickTranslation(syntheticRows().quickTranslations[0] as never));
    await record.step('putQuickTranslation a2', () => s.putQuickTranslation(quick('quick-a2', A, 'quick-cache-a2') as never));
    await record.step('putQuickTranslation b1', () => s.putQuickTranslation(quick('quick-b1', B, 'quick-cache-b1') as never));
    await record.step('listQuickTranslations A (key order)', () => s.listQuickTranslations(A));
    await record.step('getQuickTranslationByCacheKey quick-cache-a1 (the vowelling kept)', () =>
      s.getQuickTranslationByCacheKey('quick-cache-a1'));
    await record.step('getQuickTranslationByCacheKey missing', () => s.getQuickTranslationByCacheKey('nope'));
    // Under one key: a failed row and a partial one, each newer than the
    // finished rows, neither served; two finished rows, the older with the
    // lower id, which the index gives back first and which once won
    // (FOUND_ISSUES 65), the newer served.
    await record.step('putQuickTranslation four rows under quick-cache-x', async () => {
      await s.putQuickTranslation(quick('quick-x1', A, 'quick-cache-x', T0 + 1) as never);
      await s.putQuickTranslation(quick('quick-x2', A, 'quick-cache-x', T0 + 9) as never);
      await s.putQuickTranslation(quick('quick-x3', A, 'quick-cache-x', T0 + 20, {
        status: 'error', error: 'Synthetic failure.', errorKind: 'network', segments: [],
      }) as never);
      await s.putQuickTranslation(quick('quick-x4', A, 'quick-cache-x', T0 + 30, {
        partial: { message: 'Synthetic: the reply stopped.', untranslatedFrom: 6 },
      }) as never);
    });
    await record.step('getQuickTranslationByCacheKey quick-cache-x (the newer finished)', () =>
      s.getQuickTranslationByCacheKey('quick-cache-x'));
    await record.step('putQuickTranslation y1 (failed only)', () => s.putQuickTranslation(quick('quick-y1', A, 'quick-cache-y', T0, {
      status: 'error', error: 'Synthetic failure.', errorKind: 'network', segments: [],
    }) as never));
    await record.step('getQuickTranslationByCacheKey quick-cache-y (a failed row is no hit)', () =>
      s.getQuickTranslationByCacheKey('quick-cache-y'));
    // The two stores are apart, both ways.
    await record.step('putCard card-shared (cache-shared)', () => s.putCard(card('card-shared', A, 'cache-shared') as never));
    await record.step('getQuickTranslationByCacheKey cache-shared (a card is not a quick row)', () =>
      s.getQuickTranslationByCacheKey('cache-shared'));
    await record.step('getCardByCacheKey quick-cache-a2 (a quick row is not a card)', () => s.getCardByCacheKey('quick-cache-a2'));
    await record.step('listCards A (no quick row among them)', () => s.listCards(A));
    await record.step('deleteQuickTranslation x2', () => s.deleteQuickTranslation('quick-x2'));
    await record.step('getQuickTranslationByCacheKey quick-cache-x (the older finished, now the only one)', () =>
      s.getQuickTranslationByCacheKey('quick-cache-x'));
    await record.step('deleteQuickTranslation missing', () => s.deleteQuickTranslation('nope'));
    await record.step('listQuickTranslations A', () => s.listQuickTranslations(A));
    await record.step('listQuickTranslations missing book', () => s.listQuickTranslations('shamela-999999'));
    // Per book, as cards are: deleting the book takes its rows.
    await pageHelpers().put({ books: [book(A, 990001, 'كتاب المثال')] });
    await record.step('deleteBook A', () => s.deleteBook(A));
    await record.step('listQuickTranslations A after deleteBook', () => s.listQuickTranslations(A));
    await record.step('listQuickTranslations B after deleteBook A', () => s.listQuickTranslations(B));
    return record.result();
  },

  /** The six raw calls the whole-tablet transfer makes, on their own. */
  async 'family-raw-store-io'() {
    const record = new Recorder();
    const s = await opened(record);
    await seedRaw(ALL_STORES);
    await record.step('listStoreNames', () => s.listStoreNames());
    await record.step('countStoreRows glossary', () => s.countStoreRows('glossary'));
    await record.step('countStoreRows (no such store)', () => s.countStoreRows('nope'));
    const first = (await record.step('readStoreRows blocks, first 3', () => s.readStoreRows('blocks', undefined, 3))) as { lastKey: unknown };
    await record.step('readStoreRows blocks, after', () => s.readStoreRows('blocks', first.lastKey, 3));
    await record.step('readStoreRows blocks, past the end', () => s.readStoreRows('blocks', `${B}:p1:0`, 3));
    await record.step('readStoreRows (no such store)', () => s.readStoreRows('nope', undefined, 3));
    // The search cache is built for A, and putStoreRows must clear it.
    await record.step('searchBlocks A', () => s.searchBlocks(A, normalize('الطهارة'), 10));
    await record.step('putStoreRows blocks', () => s.putStoreRows('blocks', [block(A, 2, 9, 'الطهارة مرة أخرى.')]));
    await record.step('searchBlocks A after putStoreRows', () => s.searchBlocks(A, normalize('الطهارة'), 10));
    // Over existing rows, not only after a clear: a put replaces them.
    await record.step('putStoreRows glossary over existing keys', () => s.putStoreRows('glossary', [
      { id: 'gloss-1', arabic: 'الإخلاص', english: 'sincerity (replaced)', note: null, addedAt: T0 + 9 },
      { id: 'gloss-3', arabic: 'الصدق', english: 'truthfulness', note: null, addedAt: T0 + 3 },
    ]));
    await record.step('countStoreRows glossary', () => s.countStoreRows('glossary'));
    await record.step('listGlossary', () => s.listGlossary());
    await record.step('putStoreRows([])', () => s.putStoreRows('nope', []));
    await record.step('putStoreRows (no such store)', () => s.putStoreRows('nope', [{ id: 'x' }]));
    await record.snapshot('before clearAllStores');
    await record.step('clearAllStores', () => s.clearAllStores());
    await record.step('searchBlocks A after clearAllStores', () => s.searchBlocks(A, normalize('الطهارة'), 10));
    return record.result();
  },

  // -------------------------------------------------- per-book delete

  async 'delete-book'() {
    const record = new Recorder();
    const s = await opened(record);
    // With the seed's three blocks of A, 4,097: one more than PURGE_BATCH.
    const big = Array.from({ length: 4094 }, (_, i) =>
      block(A, 3 + Math.floor(i / 100), i + 3, i === 4093 ? 'الطهارة في آخر كتلة.' : `كتلة ${i}`));
    await seedRaw(ALL_STORES);
    // A row filed under A in every BOOK_STORES store, and the same for B.
    await pageHelpers().put({
      blocks: big,
      tocNodes: [toc(B, 1, 'باب آخر', 1)],
      entities: [entity('ent-b1', B)],
      dictionaryEntries: [dictionaryEntry('dict-a1', A)],
      marks: [mark('mark-b1', B)],
      explanationCards: [explanation('explain-b1', B)],
      sharhCards: [sharh('sharh-b1', B)],
      biographyEntries: [{ id: `${A}:bio1`, bookId: A, name: 'اسم', nameNormalized: 'اسم', aliases: [], pageIndex: 1 }],
      crawlStates: [{ bookId: B, status: 'paused', nextPage: 2, failedPages: [], updatedAt: T0 }],
    });
    // Unfinished imports of A and of B (FOUND_ISSUES 77): Remove takes A's
    // staged copy with A and leaves B's; the boot sweep then takes B's and
    // nothing of B itself.
    for (const rows of [stagedCopy(A), stagedCopy(B)]) await pageHelpers().put(rows);
    await record.step('countBlocks A', () => s.countBlocks(A));
    await record.step('searchBlocks A (builds the search cache)', () => s.searchBlocks(A, normalize('الطهارة'), 3));
    await record.snapshot('before deleteBook');
    await record.step('deleteBook A', () => s.deleteBook(A));
    await record.step('getBook A', () => s.getBook(A));
    await record.step('countBlocks A', () => s.countBlocks(A));
    await record.step('searchBlocks A (cache dropped)', () => s.searchBlocks(A, normalize('الطهارة'), 3));
    await record.step('listNarratorShards', () => s.listNarratorShards());
    await record.step('listShareRecords (outlives its book)', () => s.listShareRecords());
    await record.step('deleteBook missing', () => s.deleteBook('shamela-999999'));
    await record.step('staged blocks of A after deleteBook A', () => s.listBlocks(`staging:${A}`));
    await record.step('staged blocks of B after deleteBook A', () => s.listBlocks(`staging:${B}`));
    await record.snapshot('before deleteStagedImports');
    await record.step('deleteStagedImports', () => s.deleteStagedImports());
    await record.step('staged blocks of B after deleteStagedImports', () => s.listBlocks(`staging:${B}`));
    await record.step('staged toc of B after deleteStagedImports', () => s.listTocNodes(`staging:${B}`));
    await record.step('countBlocks B after deleteStagedImports', () => s.countBlocks(B));
    // A staged copy short of what its import read (rows removed mid-import):
    // adopting it is refused, and neither B nor the staged rows change. Then
    // the same copy adopted with the counts it has.
    await pageHelpers().put(stagedCopy(B));
    const bookB = await s.getBook(B);
    const crawlB = { bookId: B, status: 'complete', nextPage: 2, failedPages: [], updatedAt: T0 } as never;
    await record.step('adoptStagedBook B, expecting 3 blocks of 2', () =>
      s.adoptStagedBook(bookB!, crawlB, { toc: 1, pages: 1, blocks: 3 }));
    await record.step('countBlocks B after the refused adopt', () => s.countBlocks(B));
    await record.step('staged blocks of B after the refused adopt', () => s.listBlocks(`staging:${B}`));
    // Short of its table of contents only, as a small book's import is
    // before its first flush of pages and blocks.
    await record.step('adoptStagedBook B, expecting 2 contents entries of 1', () =>
      s.adoptStagedBook(bookB!, crawlB, { toc: 2, pages: 1, blocks: 2 }));
    await record.step('toc of B after the refused adopt', () => s.listTocNodes(B));
    await record.step('adoptStagedBook B, expecting what is there', () =>
      s.adoptStagedBook(bookB!, crawlB, { toc: 1, pages: 1, blocks: 2 }));
    await record.step('blocks of B after the adopt', () => s.listBlocks(B));
    return record.result();
  },

  // -------------------------------------------------- work backup

  async 'work-export'() {
    const record = new Recorder();
    pageHelpers().setLocal(SOURCE_LOCAL);
    const s = await opened(record);
    await seedRaw(ALL_STORES);
    const bundle = await record.step('exportWork', () => s.exportWork());
    // The bytes BackupSection saves: JSON.stringify(bundle), nothing else.
    record.extra.file = JSON.stringify(bundle);
    return record.result();
  },

  async 'work-import'(input) {
    const record = new Recorder();
    pageHelpers().setLocal(TARGET_LOCAL);
    const s = await opened(record);
    if (input.withBook) await pageHelpers().put({ books: [syntheticRows().books[1]] });
    if (input.overwrite) {
      // An older copy of every backed-up row under the same keys, marked so a
      // row that was not replaced shows; plus a row only this tablet has,
      // which a restore merges around rather than removing.
      const all = syntheticRows();
      const older: Rows = {};
      for (const store of WORK_STORES) older[store] = all[store].map((row) => ({ ...row, olderCopy: true }));
      older.cards.push({ ...card('card-target', A, 'cache-target'), olderCopy: false });
      await pageHelpers().put(older);
    }
    const bundle = JSON.parse(input.file as string) as Record<string, unknown>;
    if (input.dropShareRecords) delete bundle.shareRecords;
    // A backup written before lane C has no compilations (FOUND_ISSUES 18).
    if (input.dropQulCompilations) delete bundle.qulCompilations;
    // A backup written before version 12 has no arrangement.
    if (input.dropLibraryArrangement) {
      delete bundle.bookPlacements;
      delete bundle.libraryFolders;
    }
    // A backup written before version 13 has no ḥadīth confirmations.
    if (input.dropHadithConfirmations) delete bundle.hadithConfirmations;
    // A backup written before version 14 has no quick translations.
    if (input.dropQuickTranslations) delete bundle.quickTranslations;
    if (input.extraReferencedBook) {
      (bundle.referencedBooks as unknown[]).push({ shamelaId: 990999, bookId: 'shamela-990999', title: 'كتاب غائب' });
    }
    await record.step('importWork', () => s.importWork(bundle as never));
    await record.step('getSettings', () => s.getSettings());
    return record.result();
  },

  // -------------------------------------------------- per-book transfer

  async 'book-export'() {
    const record = new Recorder();
    pageHelpers().setLocal(SOURCE_LOCAL);
    const s = await opened(record);
    await seedRaw(ALL_STORES);
    // A dictionary book, so the import's other rebuild (the root index) runs.
    await pageHelpers().put({
      books: [book(D, 990003, 'معجم تجريبي', { role: 'dictionary', totalPages: 2 })],
      tocNodes: [toc(D, 0, '(كتب)', 1), toc(D, 1, '(علم)', 2), toc(D, 2, 'مقدمة', 1)],
      pages: [page(D, 1), page(D, 2)],
      blocks: [block(D, 1, 0, 'الكتاب معروف.'), block(D, 2, 1, 'العلم نقيض الجهل.')],
    });
    const files: Record<string, unknown> = {};
    for (const id of [A, D]) {
      const stored = (await s.getBook(id))!;
      // The step records the Blob's type only: its gzip bytes are the
      // browser's, not this code's, so the record keeps the text instead.
      let out: Blob | undefined;
      await record.step(`exportBook ${id}`, async () => {
        out = await exportBook(s, stored);
        return { type: out.type };
      });
      if (out) files[id] = await fileRecord(out);
    }
    record.extra.files = files;
    return record.result();
  },

  async 'book-import'(input) {
    const record = new Recorder();
    const s = await opened(record);
    const files = input.files as Record<string, { base64: string; text: string }>;
    const asked: string[] = [];
    const run = (label: string, file: File, answer?: boolean) =>
      record.step(label, () => importBookFile(s, file, {
        onConflict: answer === undefined ? undefined : async (existing) => {
          asked.push(`${label}: asked about ${existing.id}`);
          return answer;
        },
      }));
    if (input.mode === 'fresh') {
      await run('importBookFile A', fileFrom(files[A].base64, `990001 - x.hashiya.gz`));
      await run('importBookFile D (dictionary)', fileFrom(files[D].base64, `990003 - x.hashiya.gz`));
      await record.step('listEntities A (rebuilt)', () => s.listEntities(A));
      await record.step('listDictionaryEntries D (rebuilt)', () => s.listDictionaryEntries(D));
    }
    if (input.mode === 'conflict') {
      await run('importBookFile A', fileFrom(files[A].base64, `a.hashiya.gz`));
      // The user's work on A. LibraryTransfer.tsx's confirm says it is kept;
      // the record shows what a replace does to each (FOUND_ISSUES 24).
      await pageHelpers().put({
        marks: [mark('mark-kept', A)],
        cards: [card('card-kept', A, 'cache-kept')],
        explanationCards: [explanation('explain-kept', A)],
        sharhCards: [sharh('sharh-kept', A)],
        positions: [{ bookId: A, blockOrder: 2, updatedAt: T0 }],
        // Its place in the library (version 12), which a replace must keep.
        bookPlacements: [{ shamelaId: 990001, pinned: true, position: 0, folderId: null, updatedAt: T0 }],
        // A confirmed ḥadīth on its text (version 13): work, kept as cards are.
        hadithConfirmations: [confirmation(A, `${A}:p1:0`, 'قل هو الله احد', 'Riyāḍ aṣ-Ṣāliḥīn 1')],
        // A quick translation of one of its paragraphs (version 14): work,
        // kept as cards are.
        quickTranslations: [quick('quick-kept', A, 'quick-cache-kept')],
      });
      await record.snapshot('with the book');
      await run('importBookFile A, onConflict false', fileFrom(files[A].base64, `a.hashiya.gz`), false);
      await record.snapshot('after onConflict false');
      await run('importBookFile A, no onConflict', fileFrom(files[A].base64, `a.hashiya.gz`));
      await run('importBookFile A, onConflict true', fileFrom(files[A].base64, `a.hashiya.gz`), true);
      await record.snapshot('after onConflict true');
      // A replacement that fails part way. It once left no copy: the old one
      // was deleted before the new one was read, and the rollback deleted the
      // new one too. Since lane C the new copy is staged, so the book and the
      // work on it are as they were, and no staged row is left behind.
      await run('importBookFile A one block short, onConflict true', shortFile(files[A].text), true);
      await record.step('getBook A', () => s.getBook(A));
    }
    if (input.mode === 'short') {
      await run('importBookFile A, one block short', shortFile(files[A].text));
      await record.step('getBook A', () => s.getBook(A));
    }
    record.extra.asked = asked;
    return record.result();
  },

  // -------------------------------------------------- whole-tablet transfer

  async 'device-export'() {
    const record = new Recorder();
    pageHelpers().setLocal(SOURCE_LOCAL);
    const s = await opened(record);
    await seedRaw(ALL_STORES);
    const progress: string[] = [];
    const files: Record<string, unknown> = {};
    for (const includeApiKeys of [false, true]) {
      const label = includeApiKeys ? 'with-keys' : 'without-keys';
      let out: File | undefined;
      await record.step(`exportDevice ${label}`, async () => {
        out = (await exportDevice(s, {
          includeApiKeys,
          onProgress: (p) => progress.push(`${label} ${p.phase} ${p.done}/${p.total} ${p.message}`),
        })) as File;
        return { name: out.name, type: out.type };
      });
      if (out) files[label] = await fileRecord(out);
    }
    record.extra.files = files;
    record.extra.progress = progress;
    return record.result();
  },

  async 'device-restore'(input) {
    const record = new Recorder();
    pageHelpers().setLocal(TARGET_LOCAL);
    const s = await opened(record);
    // The receiving tablet already holds other rows, which a restore replaces.
    await pageHelpers().put({
      books: [book('shamela-990009', 990009, 'كتاب على الجهاز الآخر')],
      cards: [card('card-target', 'shamela-990009', 'cache-target')],
      glossary: [{ id: 'gloss-target', arabic: 'كلمة', english: 'word', note: null, addedAt: T0 }],
    });
    const file = fileFrom(input.base64 as string, 'hashiya-tablet.hashiya-device.gz');
    const progress: string[] = [];
    await record.step('inspectDeviceFile', () => inspectDeviceFile(file, s, (p) => progress.push(`${p.phase} ${p.done}/${p.total} ${p.message}`)));
    await record.step('restoreDevice', () => restoreDevice(file, s, { onProgress: (p) => progress.push(`${p.phase} ${p.done}/${p.total} ${p.message}`) }));
    await record.step('searchBlocks A after restore', () => s.searchBlocks(A, normalize('الطهارة'), 10));
    record.extra.progress = progress;
    return record.result();
  },

  async 'device-refusals'(input) {
    const record = new Recorder();
    pageHelpers().setLocal(TARGET_LOCAL);
    const s = await opened(record);
    await pageHelpers().put({
      books: [book('shamela-990009', 990009, 'كتاب على الجهاز الآخر')],
      glossary: [{ id: 'gloss-target', arabic: 'كلمة', english: 'word', note: null, addedAt: T0 }],
    });
    const before = { rows: await pageHelpers().rows(), local: pageHelpers().local() };
    const lines = (input.text as string).split('\n');
    const header = JSON.parse(lines[0]) as Record<string, unknown>;
    const withHeader = (changed: Record<string, unknown>) => [JSON.stringify({ ...header, ...changed }), ...lines.slice(1)].join('\n');
    const variants: [string, string][] = [
      ['schemaVersion 10', withHeader({ schemaVersion: 10 })],
      ['an unknown store', withHeader({ counts: { ...(header.counts as object), bogusStore: 0 } })],
      // The last rows line, the local line and the end marker gone (the text
      // ends in a newline, so the last element is empty).
      ['cut short', lines.slice(0, -4).join('\n') + '\n'],
      ['a line after the end marker', `${input.text as string}${JSON.stringify({ kind: 'local', items: {} })}\n`],
      ['a work backup instead', '{"version":11}\n'],
    ];
    const untouched: Record<string, boolean> = {};
    for (const [label, text] of variants) {
      const file = new File([text], 'x.hashiya-device');
      await record.step(`inspectDeviceFile, ${label}`, () => inspectDeviceFile(file, s));
      untouched[`after inspect, ${label}`] = await same(before);
    }
    // Pass 2 has its own header check, before it clears anything.
    const old = new File([variants[0][1]], 'x.hashiya-device');
    await record.step('restoreDevice, schemaVersion 10', () => restoreDevice(old, s));
    untouched['after restoreDevice, schemaVersion 10'] = await same(before);
    record.extra.untouched = untouched;
    return record.result();
  },

  // -------------------------------------------------- starter pack

  /**
   * Design 2.7 of docs/plans/tester-bundle.md: the sending tablet holds a row
   * in every store, the fake keys in localStorage, and the QUL resources of
   * `packSourceRows`. Four are ticked; the licence rule refuses two others,
   * and an id that is not here is refused too.
   */
  async 'pack-export'() {
    const record = new Recorder();
    pageHelpers().setLocal(SOURCE_LOCAL);
    const s = await opened(record);
    await seedRaw(ALL_STORES);
    await pageHelpers().put(packSourceRows());
    await record.step('packLicence of every resource here', async () =>
      (await s.listQulResources()).map((resource) => ({ id: resource.id, ...packLicence(resource) })));
    for (const [label, ids] of [
      ['in copyright', ['qul-d1', 'qul-seed-surah-info-en']],
      ['personal use', ['qul_src_malik']],
      ['not on this tablet', ['qul-d1', 'qul_not_here']],
    ] as const) {
      await record.step(`exportStarterPack, ${label}`, () => exportStarterPack(s, { resourceIds: ids, appVersion: 'd-check' }));
    }
    // What the owner's answers to Q8 and Q9 make the first real pack: no
    // resource ticked, the glossary and the profiles only. Its lines, short.
    await record.step('exportStarterPack, nothing ticked', async () =>
      (await textOf(await exportStarterPack(s, { resourceIds: [], appVersion: 'd-check' })))
        .split('\n').filter((line) => line !== '')
        .map((line) => {
          const value = JSON.parse(line) as Row;
          return value.kind === 'rows' ? `rows ${value.store as string} ${(value.rows as unknown[]).length}` : line;
        }));
    const progress: string[] = [];
    let out: File | undefined;
    await record.step('exportStarterPack', async () => {
      out = await exportStarterPack(s, {
        resourceIds: PACK_TICKED,
        appVersion: 'd-check',
        onProgress: (p) => progress.push(`${p.phase} ${p.done} ${p.message}`),
      });
      return { name: out.name, type: out.type };
    });
    if (out) record.extra.files = { pack: await fileRecord(out) };
    record.extra.progress = progress;
    return record.result();
  },

  /**
   * The pack opened on a fresh install, then again (every resource now kept),
   * or on a tablet that already holds books, work, its own glossary, a profile
   * under the pack's profile id, its own copy of one collection, its own
   * seeded matching-ayah, and rows an interrupted import of another
   * collection left behind. Every store but the four must be byte-identical
   * before and after, and localStorage untouched.
   */
  async 'pack-import'(input) {
    const record = new Recorder();
    pageHelpers().setLocal(TARGET_LOCAL);
    const s = await opened(record);
    const merge = input.mode === 'merge';
    if (merge) await pageHelpers().put(packTargetRows());
    const before = await pageHelpers().rows();
    const localBefore = pageHelpers().local();
    const file = fileFrom(input.base64 as string, 'hashiya-starter.hashiya-pack.gz');
    // The file's compressed size is the browser's gzip, not this code's, so
    // it is checked against the file rather than recorded.
    const sized = (summary: unknown) => {
      const value = summary as { fileBytes?: number } | undefined;
      return value ? { ...value, fileBytes: value.fileBytes === file.size ? 'the file’s size' : value.fileBytes } : value;
    };
    const progress: string[] = [];
    const onProgress = (p: { phase: string; done: number; message: string }) => progress.push(`${p.phase} ${p.done} ${p.message}`);
    await record.step('inspectStarterPack', async () => sized(await inspectStarterPack(file, s)));
    record.extra.inspectWroteNothing = await same({ rows: before, local: localBefore });
    await record.step('importStarterPack', async () => sized(await importStarterPack(file, s, onProgress)));
    if (!merge) await record.step('importStarterPack again', async () => sized(await importStarterPack(file, s)));
    const after = await pageHelpers().rows();
    const others = (rows: Rows) => JSON.stringify(Object.entries(rows).filter(([store]) => !PACK_STORES.includes(store)));
    record.extra.otherStoresUntouched = others(after) === others(before);
    record.extra.localStorageUntouched = JSON.stringify(pageHelpers().local()) === JSON.stringify(localBefore);
    const terms = (after.glossary ?? []).map((entry) => normalize(entry.arabic as string));
    record.extra.glossaryOneEntryPerTerm = terms.length === new Set(terms).size;
    if (merge) {
      // This tablet's own Tirmidhī and matching-ayah, row for row; none of the
      // pack's copies; and the interrupted import's rows gone.
      const own = (rows: Rows) => JSON.stringify([
        (rows.qulResources ?? []).filter((row) => ['qul_target_tirmidhi', 'qul-seed-matching-ayah'].includes(row.id as string)),
        (rows.qulEntries ?? []).filter((row) => ['qul_target_tirmidhi', 'qul-seed-matching-ayah'].includes(row.resourceId as string)),
      ]);
      record.extra.ownCopiesKept = own(after) === own(before);
      record.extra.packCopyOfKeptCollectionAbsent = !(after.qulEntries ?? []).some((row) => row.resourceId === 'qul_src_tirmidhi');
      record.extra.interruptedRowsGone = !(after.qulEntries ?? []).some((row) => row.id === 'qul_src_bukhari|stale:1');
    }
    record.extra.progress = progress;
    return record.result();
  },

  /**
   * Every file a pack reader must refuse, each through both passes, each
   * leaving the database and localStorage as they were.
   */
  async 'pack-refusals'(input) {
    const record = new Recorder();
    pageHelpers().setLocal(TARGET_LOCAL);
    const s = await opened(record);
    await pageHelpers().put({
      books: [book('shamela-990009', 990009, 'كتاب على الجهاز الآخر')],
      glossary: [{ id: 'gloss-target', arabic: 'كلمة', english: 'word', note: null, addedAt: T0 }],
    });
    const before = { rows: await pageHelpers().rows(), local: pageHelpers().local() };
    // Made here, from this tablet's rows, before anything is tried: a real
    // whole-tablet file and a real work backup.
    const device = await exportDevice(s, { includeApiKeys: false });
    const backup = workBackupFile(await s.exportWork());

    const text = input.text as string;
    const lines = text.split('\n');
    const header = JSON.parse(lines[0]) as Record<string, unknown>;
    // The text ends in a newline, so the end marker is the last but one.
    const endIndex = lines.length - 2;
    const end = JSON.parse(lines[endIndex]) as { counts: Record<string, number> };
    const withHeader = (changed: Record<string, unknown>) => [JSON.stringify({ ...header, ...changed }), ...lines.slice(1)].join('\n');
    const insertAt = (index: number, line: unknown) => [...lines.slice(0, index), JSON.stringify(line), ...lines.slice(index)].join('\n');
    const gzip = fileFrom(input.base64 as string, 'x.hashiya-pack.gz');
    const variants: [string, Blob][] = [
      ['a newer pack version', new Blob([withHeader({ version: 2 })])],
      ['a local line', new Blob([insertAt(endIndex, { kind: 'local', items: { 'shamela-reader.onboarded': '1' } })])],
      ['a cards rows line', new Blob([insertAt(1, { kind: 'rows', store: 'cards', rows: [card('card-pack', A, 'cache-pack')] })])],
      ['a header that names cards', new Blob([withHeader({ stores: [...(header.stores as string[]), 'cards'] })])],
      ['a whole-tablet file', device],
      ['a work backup', backup],
      ['a single book file', new Blob([`${JSON.stringify({ kind: 'header', version: 1, book: {}, toc: [], counts: { pages: 0, blocks: 0 } })}\n`])],
      ['a file cut short (gzip)', gzip.slice(0, Math.floor(gzip.size / 2))],
      ['no end marker', new Blob([[...lines.slice(0, endIndex), ''].join('\n')])],
      ['counts that disagree with the end marker', new Blob([[...lines.slice(0, endIndex), JSON.stringify({ ...end, counts: { ...end.counts, glossary: end.counts.glossary + 1 } }), ''].join('\n')])],
      ['a line after the end marker', new Blob([`${text}${JSON.stringify({ kind: 'rows', store: 'glossary', rows: [] })}\n`])],
      ['rows of a resource the header does not list', new Blob([withHeader({
        resources: (header.resources as Row[]).filter((resource) => resource.id !== 'qul_src_bukhari'),
      })])],
      // The keep decision is made from the header's collection, before the
      // resource row arrives; a row naming another would get past it.
      ['a resource row whose collection disagrees with its header', new Blob([lines.map((line) => {
        if (line === '') return line;
        const parsed = JSON.parse(line) as { kind: string; store?: string; rows?: Row[] };
        if (parsed.kind !== 'rows' || parsed.store !== 'qulResources') return line;
        return JSON.stringify({ ...parsed, rows: parsed.rows!.map((row) => (row.id === 'qul_src_bukhari' ? { ...row, collection: 'muslim' } : row)) });
      }).join('\n')])],
    ];
    const untouched: Record<string, boolean> = {};
    for (const [label, blob] of variants) {
      const file = new File([blob], 'x.hashiya-pack.gz');
      await record.step(`inspectStarterPack, ${label}`, () => inspectStarterPack(file, s));
      untouched[`after inspect, ${label}`] = await same(before);
      await record.step(`importStarterPack, ${label}`, () => importStarterPack(file, s));
      untouched[`after import, ${label}`] = await same(before);
    }
    record.extra.untouched = untouched;
    return record.result();
  },

  // ------------------------------------- confirmations across a re-import

  /**
   * Plan step 5: the owner's confirmations carried across a re-import, on the
   * real store. A synthetic Tirmidhī (letter-built words; inspections made
   * directly, so no registry length is needed) imported from hadith-json, then
   * from a dump that reorders it, drops one text and repeats a number, then
   * from a second dump with every text altered, carried by urn alone. Rows:
   * one that pairs, one of a book not on this device, one whose text is gone
   * (dropped), one of another collection (untouched), one with a name number
   * and no position (left), and, before the second dump, an old card's row
   * with a hadith-json position (left). The imports get random ids and
   * times, so only their names and counts are recorded, and they are removed
   * at the end; the confirmations are recorded whole.
   */
  async 'hadith-carry'() {
    const record = new Recorder();
    const s = await opened(record);
    const letters = 'بتثجحخدذرزسشصضطظعغفقكلمنهوي';
    const word = (n: number) => `${letters[n % 27]}${letters[Math.floor(n / 27) % 27]}${letters[Math.floor(n / 729) % 27]}ا`;
    const text = (seed: number) => Array.from({ length: 16 }, (_, k) => word(seed * 16 + k)).join(' ');
    const entry = (number: number, seed: number, extra: Row = {}) => ({
      t: 'hadith-json', number, idInBook: number, chapterId: 1, chapterEnglish: '', narrator: '', text: `english ${seed}`, arabic: text(seed), ...extra,
    });
    const commit = async (slug: string, values: Row[], sunnah: boolean) => {
      const collection = hadithJsonCollection(slug)!;
      const done = await commitHadithJsonImport(s, {
        collection, name: `${collection.displayName} — ${sunnah ? 'dump' : 'hadith-json'}`, fileName: `${slug}.json`, byteSize: 1, details: [], sample: '',
        entries: values.map((value) => ({ key: `${slug}:${value.number}`, value })),
        ...(sunnah ? { sunnah: { sourceUpdatedAt: '2026-06-17', sourceConvertedAt: '', honorifics: 'normalize', numbers: { t: 'hadith-numbers', v: 2, collection: slug, map: {} } } } : {}),
      } as never);
      return { name: done.name, entryCount: done.entryCount, numbering: done.numbering ?? null, confirmations: done.confirmations };
    };
    const imports = async () =>
      (await s.listQulResources()).map((resource) => ({ collection: resource.collection, name: resource.name, numbering: resource.numbering ?? null }));
    const tirmidhi = 'Jāmiʿ at-Tirmidhī';
    const gone = 'shamela-990999';

    await record.step('import Tirmidhī from hadith-json', () => commit('tirmidhi', Array.from({ length: 30 }, (_, i) => entry(i + 1, i + 1)), false));
    const rows = [
      confirmation(A, `${A}:p1:0`, 'نص اول', `a ḥadīth of ${tirmidhi}`, 5),
      confirmation(gone, `${gone}:p1:0`, 'نص ثان', `a ḥadīth of ${tirmidhi}`, 6),
      confirmation(A, `${A}:p1:1`, 'نص ثالث', `a ḥadīth of ${tirmidhi}`, 9),
      confirmation(B, `${B}:p1:0`, 'نص رابع', 'Riyāḍ aṣ-Ṣāliḥīn 4'),
      confirmation(B, `${B}:p1:1`, 'نص خامس', `${tirmidhi} 12`),
    ];
    for (const row of rows) await record.step(`putHadithConfirmation ${row.key}`, () => s.putHadithConfirmation(row as never));
    // Text n moves to position 31 − n; text 9 is gone; «20» names two rows.
    const dump1 = Array.from({ length: 30 }, (_, i) => {
      const seed = 30 - i;
      return entry(i + 1, seed === 9 ? 900 : seed, { urn: 9000 + seed, sunnahNumber: seed === 21 ? '20' : String(seed) });
    });
    await record.step('re-import from the dump (reordered, one text gone, a repeated number)', () => commit('tirmidhi', dump1, true));
    await record.step('imports after', imports);
    const carried = (await record.step('listHadithConfirmations after the dump', () => s.listHadithConfirmations())) as Row[] | undefined;
    // Keyed: every carried row names a dump entry with the very text its old row confirmed.
    const oldText = new Map(rows.map((row) => [row.key, text(row.position as number)]));
    record.extra.carriedTextsAgree = (carried ?? [])
      .filter((row) => row.urn !== undefined)
      .every((row) => dump1.find((value) => (value as Row).urn === row.urn)?.arabic === oldText.get(row.key as string));

    await record.step('putHadithConfirmation an old card’s row (a hadith-json position, no urn)', () =>
      s.putHadithConfirmation(confirmation(A, `${A}:p2:0`, 'نص سادس', `a ḥadīth of ${tirmidhi}`, 3) as never));
    const dump2 = dump1.map((value, i) => ({ ...value, number: ((i + 3) % 30) + 1, arabic: `${value.arabic} زيادة` }));
    await record.step('re-import from a newer dump (every text altered, positions moved)', () => commit('tirmidhi', dump2, true));
    await record.step('listHadithConfirmations after the second dump', () => s.listHadithConfirmations());

    const bundle = await record.step('exportWork', () => s.exportWork());
    record.extra.file = JSON.stringify(bundle);
    for (const resource of await s.listQulResources()) await s.deleteQulResource(resource.id);
    await record.step('imports removed', imports);
    return record.result();
  },

  /** The work backup taken after the carry, restored on a fresh tablet: the urns come with it. */
  async 'hadith-carry-restore'(input) {
    const record = new Recorder();
    const s = await opened(record);
    await record.step('importWork', () => s.importWork(JSON.parse(input.file as string) as never));
    await record.step('listHadithConfirmations', () => s.listHadithConfirmations());
    return record.result();
  },

  // -------------------------------------------------- share adapter

  async share() {
    const record = new Recorder();
    const own = await opened(record);
    await seedRaw(ALL_STORES);
    const rows = syntheticRows();
    const bundle = {
      version: 1, id: 'bundle-d', title: 'مشاركة تجريبية', createdAt: T0,
      sourceBook: { bookId: 'shamela-990005', shamelaId: 990005, title: 'كتاب مشارك', author: 'مؤلف', publisher: '' },
      blocks: [block('shamela-990005', 1, 0, 'نص مشارك تجريبي.')],
      pageMeta: [{ pageIndex: 1, volume: 1, printPage: 1 }],
      tocNodes: [], cards: [], explanations: [], sharh: [], marks: [], entities: [],
      resolved: { narrators: [], hadiths: [] },
    };
    // Held as the app holds it, a StorageAdapter: the class's own signatures
    // drop the arguments it ignores, and these calls pass them as the app does.
    // The four bulk calls at the end pass none, so they go through the class.
    const share = new ShareStorageAdapter(bundle as never, own);
    const s: StorageAdapter = share;
    await record.snapshot('before');
    const r = (name: keyof typeof rows, i = 0) => rows[name][i] as never;
    const ignored: [string, () => unknown][] = [
      ['putBook', () => s.putBook(r('books'))], ['deleteBook', () => s.deleteBook(A)],
      ['deleteStagedImports', () => s.deleteStagedImports()],
      ['adoptStagedBook', () => s.adoptStagedBook(r('books'), r('crawlStates'))],
      ['putTocNodes', () => s.putTocNodes(rows.tocNodes as never)], ['putPage', () => s.putPage(r('pages'))],
      ['putPages', () => s.putPages([r('pages')])],
      ['putBlocks', () => s.putBlocks(rows.blocks as never)], ['deleteBlocksForPage', () => s.deleteBlocksForPage(`${A}:p1`)],
      ['putEntities', () => s.putEntities(rows.entities as never)], ['clearEntities', () => s.clearEntities(A)],
      ['putMarks', () => s.putMarks([mark('mark-share', A)] as never)], ['deleteMarks', () => s.deleteMarks(['mark-a1'])],
      ['putCard', () => s.putCard(card('card-share', A, 'cache-share') as never)], ['deleteCard', () => s.deleteCard('card-a1')],
      ['putExplanationCard', () => s.putExplanationCard(explanation('explain-share', A) as never)],
      ['deleteExplanationCard', () => s.deleteExplanationCard('explain-a1')],
      ['putSharhCard', () => s.putSharhCard(sharh('sharh-share', A) as never)], ['deleteSharhCard', () => s.deleteSharhCard('sharh-a1')],
      ['putNarratorProfiles', () => s.putNarratorProfiles([narrator('share:1', 'share', ['اسم'])] as never)],
      ['deleteNarratorShard', () => s.deleteNarratorShard('itqan:shard-1')],
      ['putQulResource', () => s.putQulResource({ ...r('qulResources') as object, id: 'qul-share' } as never)],
      ['deleteQulResource', () => s.deleteQulResource('qul-d1')],
      ['putQulEntries', () => s.putQulEntries([{ id: 'qul-d1|1:1', resourceId: 'qul-d1', key: '1:1', value: 'x' }] as never)],
      ['putBiographyEntries', () => s.putBiographyEntries([{ id: 'bio-share', bookId: A }] as never)],
      ['clearBiographyEntries', () => s.clearBiographyEntries(B)],
      ['putDictionaryEntries', () => s.putDictionaryEntries([dictionaryEntry('dict-share', A)] as never)],
      ['clearDictionaryEntries', () => s.clearDictionaryEntries(B)],
      ['putProfile', () => s.putProfile({ ...r('profiles') as object, id: 'profile-share' } as never)],
      ['deleteProfile', () => s.deleteProfile('profile-d')],
      ['putGlossaryEntry', () => s.putGlossaryEntry({ id: 'gloss-share', arabic: 'ك', english: 'x', note: null, addedAt: 1 } as never)],
      ['deleteGlossaryEntry', () => s.deleteGlossaryEntry('gloss-1')],
      ['putShareRecord', () => s.putShareRecord(shareRecord('share-share', A, 1) as never)],
      ['deleteShareRecord', () => s.deleteShareRecord('share-a1')],
      ['putWordGloss', () => s.putWordGloss({ ...r('wordGlosses') as object, word: 'مشاركة' } as never)],
      ['putBookPlacements', () => s.putBookPlacements([{ shamelaId: 990005, pinned: true, position: 0, folderId: null, updatedAt: 1 }] as never)],
      ['putLibraryFolder', () => s.putLibraryFolder({ id: 'folder-share', name: 'x', collapsed: false, createdAt: 1 } as never)],
      ['deleteLibraryFolder', () => s.deleteLibraryFolder('folder-d1')],
      ['putHadithConfirmation', () => s.putHadithConfirmation(confirmation('shamela-990005', 'shamela-990005:p1:0', 'نص مشارك', 'Riyāḍ aṣ-Ṣāliḥīn 2') as never)],
      ['deleteHadithConfirmation', () => s.deleteHadithConfirmation(`${A}|${A}:p1:1|الطهاره شرط الصلاه`)],
      ['rewriteHadithConfirmations', () => s.rewriteHadithConfirmations([{ key: `${A}|${A}:p1:1|الطهاره شرط الصلاه`, expected: r('hadithConfirmations'), next: null }] as never)],
      ['putQuickTranslation', () => s.putQuickTranslation(quick('quick-share', 'shamela-990005', 'quick-cache-share') as never)],
      ['deleteQuickTranslation', () => s.deleteQuickTranslation('quick-a1')],
      ['putReadingPosition', () => s.putReadingPosition({ bookId: 'shamela-990005', blockOrder: 0, updatedAt: 1 } as never)],
      ['putCrawlState', () => s.putCrawlState({ bookId: 'shamela-990005', status: 'idle', nextPage: 1, failedPages: [], updatedAt: 1 } as never)],
    ];
    for (const [label, call] of ignored) await record.step(`ignored: ${label}`, call);
    // FOUND_ISSUES 151: a record fetched during the visit is kept in memory
    // for the visit, and never written (the check below covers it too).
    await record.step('visit: putHadith share:1 (memory only)', () => s.putHadith({ ...r('hadiths') as object, reference: 'share:1' } as never));
    record.extra.ignoredLeftDatabaseUnchanged = await same({ rows: record.snapshots.before, local: pageHelpers().local() });
    await record.step('through: putSettings', () => s.putSettings({ ...SETTINGS, fontSize: 30 } as never));
    await record.step('through: putQuranVerse', () => s.putQuranVerse({ ...r('quranVerses') as object, reference: '112:2' } as never));
    await record.step('through: putQulCompilation', () => s.putQulCompilation({ ...r('qulCompilations') as object, cacheKey: 'compile-share' } as never));
    // Reads that go through to the visitor's own database (the verse and the
    // compilation just written through among them), and the bundle-served
    // reads that must NOT reach it (a book, a card lookup, a position).
    const reads: [string, () => unknown][] = [
      ['own: getQuranVerse 112:2', () => s.getQuranVerse('112:2')],
      ['own: getQuranVerse 112:1', () => s.getQuranVerse('112:1')],
      ['own: listQulResources', () => s.listQulResources()],
      ['own: getQulEntry', () => s.getQulEntry('qul-d1', '112:1')],
      ['own: getQulEntries', () => s.getQulEntries('qul-d1', ['112:2', '9:9'])],
      ['own: getQulCompilation', () => s.getQulCompilation('compile-share')],
      ['own: getSettings', () => s.getSettings()],
      ['own: listProfiles', () => s.listProfiles()],
      ['own: getProfile', () => s.getProfile('profile-d')],
      ['own: listGlossary', () => s.listGlossary()],
      ['own: listShareRecords', () => s.listShareRecords()],
      ['own: getWordGloss', () => s.getWordGloss('الطهارة')],
      ['own: listWordGlosses', () => s.listWordGlosses()],
      ['own: listDictionaryEntries B', () => s.listDictionaryEntries(B)],
      ['own: listBiographyEntries', () => s.listBiographyEntries()],
      ['own: listNarratorShards', () => s.listNarratorShards()],
      ['bundle then own: findNarratorProfiles', () => s.findNarratorProfiles('أحمد')],
      ['own (bundle has none): getHadith', () => s.getHadith('synthetic:1')],
      ['visit: getHadith share:1 (put this visit; the database has none)', () => s.getHadith('share:1')],
      ['bundle: listBooks', () => s.listBooks()],
      ['bundle: getBook A (the visitor has it; the share does not)', () => s.getBook(A)],
      ['bundle: listBlocks A', () => s.listBlocks(A)],
      ['bundle: getCardByCacheKey (always a miss)', () => s.getCardByCacheKey('cache-a1')],
      ['bundle: getReadingPosition A (never recorded)', () => s.getReadingPosition(A)],
      ['bundle: getPage (no HTML travels)', () => s.getPage(A, 1)],
      ['bundle: listBookPlacements (none; the visitor has some)', () => s.listBookPlacements()],
      ['bundle: listLibraryFolders (none; the visitor has one)', () => s.listLibraryFolders()],
      ['bundle: getHadithConfirmations shared book (none)', () => s.getHadithConfirmations('shamela-990005')],
      ['bundle: getHadithConfirmations A (none; the visitor has one)', () => s.getHadithConfirmations(A)],
      ['bundle: listHadithConfirmations (none; the visitor has one)', () => s.listHadithConfirmations()],
      ['bundle: listQuickTranslations shared book (none)', () => s.listQuickTranslations('shamela-990005')],
      ['bundle: listQuickTranslations A (none; the visitor has one)', () => s.listQuickTranslations(A)],
      ['bundle: getQuickTranslationByCacheKey (always a miss; the visitor has the row)', () =>
        s.getQuickTranslationByCacheKey('quick-cache-a1')],
    ];
    for (const [label, call] of reads) await record.step(label, call);
    await record.step('schemaVersion (delegated)', () => s.schemaVersion);
    await record.step('exportWork', () => s.exportWork());
    await record.step('importWork', () => share.importWork());
    await record.step('listStoreNames', () => s.listStoreNames());
    await record.step('countStoreRows', () => share.countStoreRows());
    await record.step('readStoreRows', () => share.readStoreRows());
    await record.step('putStoreRows', () => share.putStoreRows());
    await record.step('clearAllStores', () => s.clearAllStores());
    return record.result();
  },
};

/** Whether the database and localStorage are exactly as they were. */
async function same(before: { rows: Rows; local: [string, string][] }): Promise<boolean> {
  const now = { rows: await pageHelpers().rows(), local: pageHelpers().local() };
  return JSON.stringify(now) === JSON.stringify(before);
}

(window as unknown as { __dcheckHarness: unknown }).__dcheckHarness = {
  fakeKeys: FAKE_KEYS,
  // The real list, for the order assertion in verify-storage.mjs.
  bookStores: [...BOOK_STORES],
  run: (name: string, input: Record<string, unknown> = {}) => {
    const phase = phases[name];
    if (!phase) throw new Error(`no harness phase "${name}"`);
    return phase(input);
  },
};
