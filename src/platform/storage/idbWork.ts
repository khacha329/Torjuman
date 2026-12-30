import type { IDBPDatabase } from 'idb';
import type {
  AppSettings,
  BookPlacement,
  ResearchCard,
  GlossaryEntry,
  HadithConfirmation,
  LibraryFolder,
  MasalaAnswer,
  MasalaCard,
  MasalaQuestion,
  MatnSharhLink,
  ShareVisitKey,
  ShareVisitRow,
  Mark,
  QuickTranslation,
  ReadingPosition,
  ShareRecord,
  SharhCard,
  TranslationCard,
  TranslationProfile,
  WordGloss,
} from '../../types';
import type { Schema } from './idbSchema';

// The user's work: marks, cards, profiles, glossary, reading positions,
// settings, explanation and sharḥ cards, share records and word glosses —
// and, since version 12, how the library is arranged (placements, folders);
// since version 13, the owner's confirmed ḥadīth per quoted passage; since
// version 14, Reading mode's quick translations; since version 15, matns linked
// to their sharḥs. And, since version 16, a visitor's reading of a shared matn
// and sharḥ, which no backup carries; since version 17, saved masāʾil.
// Moved verbatim from IdbStorageAdapter.ts in restructure Phase 4 step 4f
// (docs/refactor/plans/phase4-storage.md), each method made a function whose
// first parameter fetches the database handle — a fetcher rather than the
// handle for the reason given in idbTransfer.ts (`putMarks` and `deleteMarks`
// with an empty list resolve even before `init`).

export const SETTINGS_KEY = 'app';

export async function putMarks(handle: () => IDBPDatabase<Schema>, marks: Mark[]): Promise<void> {
  if (marks.length === 0) return;
  const tx = handle().transaction('marks', 'readwrite');
  await Promise.all(marks.map((mark) => tx.store.put(mark)));
  await tx.done;
}

export async function listMarks(
  handle: () => IDBPDatabase<Schema>,
  bookId: string,
): Promise<Mark[]> {
  return handle().getAllFromIndex('marks', 'byBook', bookId);
}

export async function deleteMarks(
  handle: () => IDBPDatabase<Schema>,
  ids: string[],
): Promise<void> {
  if (ids.length === 0) return;
  const tx = handle().transaction('marks', 'readwrite');
  await Promise.all(ids.map((id) => tx.store.delete(id)));
  await tx.done;
}

export async function putCard(
  handle: () => IDBPDatabase<Schema>,
  card: TranslationCard,
): Promise<void> {
  await handle().put('cards', card);
}

export async function listCards(
  handle: () => IDBPDatabase<Schema>,
  bookId: string,
): Promise<TranslationCard[]> {
  return handle().getAllFromIndex('cards', 'byBook', bookId);
}

/** The stores whose rows are translation cards keyed for the cache. */
type CachedCardStore = 'cards' | 'quickTranslations';

export async function getCardByCacheKey(
  handle: () => IDBPDatabase<Schema>,
  cacheKey: string,
): Promise<TranslationCard | undefined>;
export async function getCardByCacheKey(
  handle: () => IDBPDatabase<Schema>,
  cacheKey: string,
  store: 'quickTranslations',
): Promise<QuickTranslation | undefined>;
export async function getCardByCacheKey(
  handle: () => IDBPDatabase<Schema>,
  cacheKey: string,
  // Which store the walk reads. Reading mode's quick translations (version 14)
  // are served by the same rule as cards — finished, not partial, the newest —
  // so the rule is this one function rather than a copy of it that could drift;
  // `getQuickTranslationByCacheKey` below passes its store. Every caller of
  // the adapter's `getCardByCacheKey` reads `cards`, as before.
  store: CachedCardStore = 'cards',
): Promise<TranslationCard | undefined> {
  // Only a finished card is a cache hit (FOUND_ISSUES 41). A failed card is
  // stored under the key it was asked with, so serving it would show the same
  // error again with no request, and a transient failure would stick until the
  // card's own Retry. Several rows can share one key (a failed card and the
  // later success), so the index is walked rather than reading its first row.
  // A partial card (only part of the passage came back, TranslationCard.partial)
  // is not a hit either: selecting the passage again is how it is asked for
  // whole, and serving the part would answer that with the same part.
  //
  // Of several finished cards under one key, the newest (by createdAt) is
  // served. The first the index gave back is the lowest primary key, and a
  // card id begins with its creation time (lib/id.ts), so the oldest won
  // (FOUND_ISSUES 65). Two finished cards under one key come from a failed
  // delete in useTranslator's `dropSuperseded`, from retranslations that
  // overlapped before lane B2 allowed one at a time (FOUND_ISSUES 57), or from
  // two Translates of one passage in flight together, neither yet stored when
  // the other looked in the cache.
  let newest: TranslationCard | undefined;
  let cursor = await handle()
    .transaction(store)
    .store.index('byCacheKey')
    .openCursor(cacheKey);
  while (cursor) {
    const card = cursor.value;
    if (card.status === 'complete' && !card.partial && (!newest || card.createdAt > newest.createdAt)) {
      newest = card;
    }
    cursor = await cursor.continue();
  }
  return newest;
}

export async function deleteCard(handle: () => IDBPDatabase<Schema>, id: string): Promise<void> {
  await handle().delete('cards', id);
}

export async function putProfile(
  handle: () => IDBPDatabase<Schema>,
  profile: TranslationProfile,
): Promise<void> {
  await handle().put('profiles', profile);
}

export async function listProfiles(
  handle: () => IDBPDatabase<Schema>,
): Promise<TranslationProfile[]> {
  return handle().getAll('profiles');
}

export async function getProfile(
  handle: () => IDBPDatabase<Schema>,
  id: string,
): Promise<TranslationProfile | undefined> {
  return handle().get('profiles', id);
}

export async function deleteProfile(handle: () => IDBPDatabase<Schema>, id: string): Promise<void> {
  await handle().delete('profiles', id);
}

export async function putGlossaryEntry(
  handle: () => IDBPDatabase<Schema>,
  entry: GlossaryEntry,
): Promise<void> {
  await handle().put('glossary', entry);
}

export async function listGlossary(handle: () => IDBPDatabase<Schema>): Promise<GlossaryEntry[]> {
  const entries = await handle().getAll('glossary');
  return entries.sort((a, b) => a.addedAt - b.addedAt);
}

export async function deleteGlossaryEntry(
  handle: () => IDBPDatabase<Schema>,
  id: string,
): Promise<void> {
  await handle().delete('glossary', id);
}

export async function putReadingPosition(
  handle: () => IDBPDatabase<Schema>,
  position: ReadingPosition,
): Promise<void> {
  await handle().put('positions', position);
}

export async function getReadingPosition(
  handle: () => IDBPDatabase<Schema>,
  bookId: string,
): Promise<ReadingPosition | undefined> {
  return handle().get('positions', bookId);
}

export async function putSettings(
  handle: () => IDBPDatabase<Schema>,
  settings: AppSettings,
): Promise<void> {
  await handle().put('settings', { ...settings, key: SETTINGS_KEY });
}

export async function getSettings(
  handle: () => IDBPDatabase<Schema>,
): Promise<AppSettings | undefined> {
  const stored = await handle().get('settings', SETTINGS_KEY);
  if (!stored) return undefined;
  const { key: _key, ...settings } = stored;
  return settings;
}

export async function putExplanationCard(
  handle: () => IDBPDatabase<Schema>,
  card: ResearchCard,
): Promise<void> {
  await handle().put('explanationCards', card);
}

export async function listExplanationCards(
  handle: () => IDBPDatabase<Schema>,
  bookId: string,
): Promise<ResearchCard[]> {
  return handle().getAllFromIndex('explanationCards', 'byBook', bookId);
}

export async function deleteExplanationCard(
  handle: () => IDBPDatabase<Schema>,
  id: string,
): Promise<void> {
  await handle().delete('explanationCards', id);
}

export async function putSharhCard(
  handle: () => IDBPDatabase<Schema>,
  card: SharhCard,
): Promise<void> {
  await handle().put('sharhCards', card);
}

export async function listSharhCards(
  handle: () => IDBPDatabase<Schema>,
  bookId: string,
): Promise<SharhCard[]> {
  return handle().getAllFromIndex('sharhCards', 'byBook', bookId);
}

export async function deleteSharhCard(
  handle: () => IDBPDatabase<Schema>,
  id: string,
): Promise<void> {
  await handle().delete('sharhCards', id);
}

export async function putShareRecord(
  handle: () => IDBPDatabase<Schema>,
  record: ShareRecord,
): Promise<void> {
  await handle().put('shareRecords', record);
}

export async function listShareRecords(handle: () => IDBPDatabase<Schema>): Promise<ShareRecord[]> {
  const records = await handle().getAll('shareRecords');
  return records.sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * Forgets the local record. It does not, and cannot, unpublish anything.
 *
 * The file lives in a git repository that only the author can push to, so
 * withdrawing a share is deleting that file and pushing. Settings says so
 * rather than implying this button did it.
 */
export async function deleteShareRecord(
  handle: () => IDBPDatabase<Schema>,
  id: string,
): Promise<void> {
  await handle().delete('shareRecords', id);
}

export async function putWordGloss(
  handle: () => IDBPDatabase<Schema>,
  gloss: WordGloss,
): Promise<void> {
  await handle().put('wordGlosses', gloss);
}

export async function getWordGloss(
  handle: () => IDBPDatabase<Schema>,
  word: string,
): Promise<WordGloss | undefined> {
  return handle().get('wordGlosses', word);
}

export async function listWordGlosses(handle: () => IDBPDatabase<Schema>): Promise<WordGloss[]> {
  return handle().getAll('wordGlosses');
}

// The library's arrangement (version 12; see BookPlacement). Added after
// restructure Phase 4, so not moved code.

export async function listBookPlacements(
  handle: () => IDBPDatabase<Schema>,
): Promise<BookPlacement[]> {
  return handle().getAll('bookPlacements');
}

/**
 * Writes the placements in one transaction. A move renumbers a whole section,
 * and a section written half-way would leave two books with one place.
 */
export async function putBookPlacements(
  handle: () => IDBPDatabase<Schema>,
  placements: BookPlacement[],
): Promise<void> {
  if (placements.length === 0) return;
  const tx = handle().transaction('bookPlacements', 'readwrite');
  await Promise.all(placements.map((placement) => tx.store.put(placement)));
  await tx.done;
}

/** In the order they were made, which is the order the Library lists them. */
export async function listLibraryFolders(
  handle: () => IDBPDatabase<Schema>,
): Promise<LibraryFolder[]> {
  const folders = await handle().getAll('libraryFolders');
  return folders.sort(
    (a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

export async function putLibraryFolder(
  handle: () => IDBPDatabase<Schema>,
  folder: LibraryFolder,
): Promise<void> {
  await handle().put('libraryFolders', folder);
}

/**
 * Removes the folder and moves its books to Unfiled, in one transaction: a
 * folder deleted while its books still named it would leave them shown as
 * Unfiled anyway (a placement naming no folder is), but a failure between two
 * transactions could leave the folder in place with its books moved out, and
 * neither half is what was asked. No book is deleted.
 *
 * An unpinned book's place is cleared, so it arrives at the top of Unfiled
 * rather than wherever its old number falls among Unfiled's books. A pinned
 * book keeps its place: it is shown in Pinned, and its number is its place
 * there, which deleting a folder does not change.
 */
export async function deleteLibraryFolder(
  handle: () => IDBPDatabase<Schema>,
  id: string,
  now: number,
): Promise<void> {
  const tx = handle().transaction(['bookPlacements', 'libraryFolders'], 'readwrite');
  const placements = tx.objectStore('bookPlacements');
  const filed = (await placements.getAll()).filter((placement) => placement.folderId === id);
  await Promise.all([
    ...filed.map((placement) =>
      placements.put({
        ...placement,
        folderId: null,
        position: placement.pinned ? placement.position : null,
        updatedAt: now,
      }),
    ),
    tx.objectStore('libraryFolders').delete(id),
  ]);
  await tx.done;
}

// Matns linked to their sharḥs (version 15; see MatnSharhLink).

/** Every key that begins with this matn: an array sorts after any number. */
const linksOfMatn = (matnShamelaId: number) =>
  IDBKeyRange.bound([matnShamelaId], [matnShamelaId, []]);

export async function listMatnSharhLinks(
  handle: () => IDBPDatabase<Schema>,
  matnShamelaId: number,
): Promise<MatnSharhLink[]> {
  return handle().getAll('matnSharhLinks', linksOfMatn(matnShamelaId));
}

export async function listMatnSharhLinksOfSharh(
  handle: () => IDBPDatabase<Schema>,
  sharhShamelaId: number,
): Promise<MatnSharhLink[]> {
  return handle().getAllFromIndex('matnSharhLinks', 'bySharh', sharhShamelaId);
}

/**
 * Writes the link and, when it is active, turns the matn's others off, in one
 * transaction: a failure between two would leave the matn with two sharḥs, or
 * with none. Being turned off is a change like any other, so they take the
 * link's `updatedAt`: with their old one, a backup made before would turn them
 * on again when it is restored.
 */
export async function putMatnSharhLink(
  handle: () => IDBPDatabase<Schema>,
  link: MatnSharhLink,
): Promise<void> {
  const tx = handle().transaction('matnSharhLinks', 'readwrite');
  const others = link.active
    ? (await tx.store.getAll(linksOfMatn(link.matnShamelaId))).filter(
        (other) => other.active && other.sharhShamelaId !== link.sharhShamelaId,
      )
    : [];
  await Promise.all([
    ...others.map((other) => tx.store.put({ ...other, active: false, updatedAt: link.updatedAt })),
    tx.store.put(link),
  ]);
  await tx.done;
}

/**
 * A work backup's links joined to the tablet's own, in one transaction.
 *
 * Not written over them, as the other stores' rows are: one row holds every
 * choice made on a pair of books, so an older backup would take away all the
 * choices made since. Of a pair in both, the row changed later is kept (the
 * file's, when equal), with the choices of both and the later approval. And of a matn's links only the
 * one changed last stays active, since the file and the tablet may each have
 * brought one.
 */
export async function mergeMatnSharhLinks(
  handle: () => IDBPDatabase<Schema>,
  links: MatnSharhLink[],
): Promise<void> {
  const tx = handle().transaction('matnSharhLinks', 'readwrite');
  for (const matnShamelaId of new Set(links.map((link) => link.matnShamelaId))) {
    const rows = new Map(
      (await tx.store.getAll(linksOfMatn(matnShamelaId))).map((row) => [row.sharhShamelaId, row]),
    );
    for (const link of links) {
      if (link.matnShamelaId !== matnShamelaId) continue;
      const own = rows.get(link.sharhShamelaId);
      rows.set(link.sharhShamelaId, own ? joinLinks(own, link) : link);
    }
    const active = [...rows.values()]
      .filter((row) => row.active)
      .reduce<MatnSharhLink | null>((last, row) => (last && last.updatedAt > row.updatedAt ? last : row), null);
    await Promise.all(
      [...rows.values()].map((row) =>
        tx.store.put(
          active && row.active && row !== active
            ? { ...row, active: false, updatedAt: active.updatedAt }
            : row,
        ),
      ),
    );
  }
  await tx.done;
}

/** Two copies of one link: the later row, with the later choice for each note. */
function joinLinks(own: MatnSharhLink, file: MatnSharhLink): MatnSharhLink {
  const [kept, other] = own.updatedAt > file.updatedAt ? [own, file] : [file, own];
  const [from, otherFrom] = [kept.matchedFrom, other.matchedFrom];
  const sameTexts =
    from.matcher === otherFrom.matcher && from.matn === otherFrom.matn && from.sharh === otherFrom.sharh;
  let { matchedFrom } = kept;
  const choices = new Map(kept.choices.map((choice) => [choice.noteBlockId, choice]));
  for (const choice of other.choices) {
    const same = choices.get(choice.noteBlockId);
    if (same && same.chosenAt >= choice.chosenAt) continue;
    // Whether it stands was judged on the other row's texts. On different ones
    // nobody has judged it, so it is unsure until a rebuild does, and the row
    // asks for one: its own texts may be today's, and then nothing else would.
    if (!sameTexts) matchedFrom = { ...matchedFrom, matcher: 0 };
    choices.set(choice.noteBlockId, { ...choice, stands: choice.stands && sameTexts });
  }
  const joined: MatnSharhLink = { ...kept, matchedFrom, choices: [...choices.values()] };
  // The later word on the whole sharḥ, whichever row has it. It names the
  // matches it was said of, so on a row with others it does not hold.
  if (other.approval && !(kept.approval && kept.approval.decidedAt >= other.approval.decidedAt)) {
    joined.approval = other.approval;
  }
  return joined;
}

// The owner's confirmed ḥadīth per quoted passage (version 13; see
// HadithConfirmation). Added after restructure Phase 4, so not moved code. The
// caller builds the key; these only store rows under it.

export async function getHadithConfirmations(
  handle: () => IDBPDatabase<Schema>,
  bookId: string,
): Promise<HadithConfirmation[]> {
  return handle().getAllFromIndex('hadithConfirmations', 'byBook', bookId);
}

export async function putHadithConfirmation(
  handle: () => IDBPDatabase<Schema>,
  row: HadithConfirmation,
): Promise<void> {
  await handle().put('hadithConfirmations', row);
}

export async function deleteHadithConfirmation(
  handle: () => IDBPDatabase<Schema>,
  key: string,
): Promise<void> {
  await handle().delete('hadithConfirmations', key);
}

/** Every confirmation, of every book: a re-import carries them all (plan step 5), books not on this device included. */
export async function listHadithConfirmations(handle: () => IDBPDatabase<Schema>): Promise<HadithConfirmation[]> {
  return handle().getAll('hadithConfirmations');
}

/** A change `rewriteHadithConfirmations` makes only if the row is still `expected`. */
export interface HadithConfirmationChange {
  key: string;
  expected: HadithConfirmation;
  /** The row to write under `key`, or null to delete it. */
  next: HadithConfirmation | null;
}

/** Whether two rows are the same confirmation, as the carry read it. */
function sameConfirmation(a: HadithConfirmation, b: HadithConfirmation): boolean {
  return a.confirmedAt === b.confirmedAt && a.name === b.name && a.position === b.position && a.urn === b.urn;
}

/**
 * The carry of a re-import (plan step 5) in one transaction, compare-and-set:
 * each change is made only if the row under its key still equals what the
 * carry read. A row another tab re-confirmed, took back or deleted with its
 * book is skipped and counted, never brought back. All or nothing: a work
 * backup, one readonly transaction, sees all of it or none.
 */
export async function rewriteHadithConfirmations(
  handle: () => IDBPDatabase<Schema>,
  changes: readonly HadithConfirmationChange[],
): Promise<{ written: number; skipped: number }> {
  if (changes.length === 0) return { written: 0, skipped: 0 };
  const tx = handle().transaction('hadithConfirmations', 'readwrite');
  const store = tx.objectStore('hadithConfirmations');
  let written = 0;
  let skipped = 0;
  for (const change of changes) {
    const now = await store.get(change.key);
    if (!now || !sameConfirmation(now, change.expected)) {
      skipped++;
      continue;
    }
    if (change.next) await store.put(change.next);
    else await store.delete(change.key);
    written++;
  }
  await tx.done;
  return { written, skipped };
}

// Reading mode's quick translations (version 14; see QuickTranslation). Added
// after restructure Phase 4, so not moved code. The same calls as cards make
// on their own store, and the cache lookup is `getCardByCacheKey`'s walk.

export async function putQuickTranslation(
  handle: () => IDBPDatabase<Schema>,
  row: QuickTranslation,
): Promise<void> {
  await handle().put('quickTranslations', row);
}

export async function listQuickTranslations(
  handle: () => IDBPDatabase<Schema>,
  bookId: string,
): Promise<QuickTranslation[]> {
  return handle().getAllFromIndex('quickTranslations', 'byBook', bookId);
}

export async function getQuickTranslationByCacheKey(
  handle: () => IDBPDatabase<Schema>,
  cacheKey: string,
): Promise<QuickTranslation | undefined> {
  return getCardByCacheKey(handle, cacheKey, 'quickTranslations');
}

export async function deleteQuickTranslation(
  handle: () => IDBPDatabase<Schema>,
  id: string,
): Promise<void> {
  await handle().delete('quickTranslations', id);
}

// A visitor's places and translations in a shared matn and sharḥ (version 16;
// see ShareVisitRow).

export async function listShareVisit(
  handle: () => IDBPDatabase<Schema>,
  shareId: string,
): Promise<ShareVisitRow[]> {
  // An array sorts after every string, so this is every kind and id of the share.
  return handle().getAll('shareVisits', IDBKeyRange.bound([shareId], [shareId, []]));
}

export async function putShareVisit(
  handle: () => IDBPDatabase<Schema>,
  row: ShareVisitRow,
): Promise<void> {
  await handle().put('shareVisits', row);
}

export async function deleteShareVisit(
  handle: () => IDBPDatabase<Schema>,
  { shareId, kind, id }: ShareVisitKey,
): Promise<void> {
  await handle().delete('shareVisits', [shareId, kind, id]);
}

// Masāʾil the owner saved to be asked about (version 17; see MasalaCard).

export async function listMasalaCards(handle: () => IDBPDatabase<Schema>): Promise<MasalaCard[]> {
  return handle().getAll('masalaCards');
}

export async function listMasalaCardsOfBook(
  handle: () => IDBPDatabase<Schema>,
  shamelaId: number,
): Promise<MasalaCard[]> {
  return handle().getAllFromIndex('masalaCards', 'byBook', shamelaId);
}

/**
 * Writes the card with the answers already stored for it as well as its own: a
 * screen that read the card before a review must not take the review's answers
 * away by saving an edit.
 */
export async function putMasalaCard(
  handle: () => IDBPDatabase<Schema>,
  card: MasalaCard,
): Promise<void> {
  const tx = handle().transaction('masalaCards', 'readwrite');
  const stored = await tx.store.get(card.id);
  await tx.store.put(stored ? { ...card, answers: joinAnswers(stored.answers, card.answers) } : card);
  await tx.done;
}

/**
 * Adds one answer to the card as it is stored, so that nothing else in the row
 * is written from what a screen last read. A card deleted meanwhile stays
 * deleted.
 */
export async function addMasalaAnswer(
  handle: () => IDBPDatabase<Schema>,
  id: string,
  answer: MasalaAnswer,
): Promise<void> {
  const tx = handle().transaction('masalaCards', 'readwrite');
  const stored = await tx.store.get(id);
  if (stored) await tx.store.put({ ...stored, answers: joinAnswers(stored.answers, [answer]) });
  await tx.done;
}

/**
 * Puts a question in the place of `was`, in the card as it is stored: nothing
 * else in the row is written from what a screen last read. False, and nothing
 * written, when the card is gone or its question is no longer `was`, for a
 * question from Gemini can arrive after the owner has worded their own.
 *
 * `editedAt` when the owner asked for the change. A question the app fetched by
 * itself is no edit (`MasalaCard.updatedAt`).
 */
export async function replaceMasalaQuestion(
  handle: () => IDBPDatabase<Schema>,
  id: string,
  was: MasalaQuestion,
  question: MasalaQuestion,
  editedAt?: number,
): Promise<boolean> {
  const tx = handle().transaction('masalaCards', 'readwrite');
  const stored = await tx.store.get(id);
  const replaces = stored !== undefined && stored.question.from === was.from && stored.question.text === was.text;
  if (replaces) await tx.store.put({ ...stored, question, updatedAt: editedAt ?? stored.updatedAt });
  await tx.done;
  return replaces;
}

export async function deleteMasalaCard(
  handle: () => IDBPDatabase<Schema>,
  id: string,
): Promise<void> {
  await handle().delete('masalaCards', id);
}

/**
 * A work backup's masʾala cards joined to the tablet's own, in one transaction.
 *
 * Not written over them, because a row holds every answer given: an older
 * backup would undo the reviews since. Of a card in both, the one edited later
 * is kept (the file's, when equal), with the answers of both. The next date is
 * not in the row, so there is none to join: it follows from the answers.
 *
 * Where the one kept still asks the book's heading, it takes the other's
 * question if that is a worded one: a question the app fetched is no edit, so
 * the times do not say which copy has it.
 */
export async function mergeMasalaCards(
  handle: () => IDBPDatabase<Schema>,
  cards: MasalaCard[],
): Promise<void> {
  const tx = handle().transaction('masalaCards', 'readwrite');
  for (const card of cards) {
    const own = await tx.store.get(card.id);
    if (!own) {
      await tx.store.put(card);
      continue;
    }
    const [kept, other] = own.updatedAt > card.updatedAt ? [own, card] : [card, own];
    const question = kept.question.from === 'heading' && other.question.from !== 'heading' ? other.question : kept.question;
    await tx.store.put({ ...kept, question, answers: joinAnswers(own.answers, card.answers) });
  }
  await tx.done;
}

/** The answers of both, each once, oldest first. The same moment and grade is the same answer. */
function joinAnswers(a: MasalaAnswer[], b: MasalaAnswer[]): MasalaAnswer[] {
  const answers = new Map([...a, ...b].map((answer) => [`${answer.at} ${answer.grade}`, answer]));
  return [...answers.values()].sort((x, y) => x.at - y.at);
}
