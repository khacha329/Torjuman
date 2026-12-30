import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import type { Block, Book, Entity, EntityRange, HadithJsonEntry, PlacedVerse, QulResource } from '../types';
import { detectEntities, hadithCollectionFor, unmatchedDelimitedSpans } from './detectEntities';
import { loadQuranIndex } from './quranIndex';
import {
  inlineCandidates,
  inlineHadithEntities,
  inlineHadithScope,
  inlineHadithWindows,
  inlineReference,
  matchInlineWindows,
} from './inlineHadith';
import { buildPersonIndex } from '../biography/detectNames';
import { isBiographicalWork } from '../biography/service';
import { hadithResourceFor, sharhCollectionFor } from '../retrieval/hadithJson';
import { loadHadithIndexes } from '../retrieval/hadithTextIndex';

// Building and rebuilding a book's entities.
//
// Regeneration is a supported operation rather than a migration: entities are
// derived entirely from blocks, so they can be thrown away and rebuilt at any
// time. Nothing here reads or writes blocks, cards, the glossary, or the
// retrieval caches, which is what makes that safe.

export interface EntityBuildResult {
  total: number;
  exact: number;
  partial: number;
  unresolved: number;
  crossBlock: number;
  /** Delimiter-paired spans that matched nothing — the useful diagnostic. */
  unmatched: { blockId: string; text: string }[];
  /** Ḥadīth found mid-text by their words (`matchedBy: 'text'`) and marked: identified or uncertain. */
  inlineHadith: number;
  /** Cues whose quotation matched no imported ḥadīth: stored `unresolved`, not marked (Q19). */
  unidentifiedCues: number;
  /** How long the whole detection took, when it was just run (not when counted from storage). */
  detectedMs?: number;
}

export function summarize(
  entities: Entity[],
  unmatched: { blockId: string; text: string }[] = [],
): EntityBuildResult {
  return {
    total: entities.length,
    exact: entities.filter((entity) => entity.matchQuality === 'exact').length,
    partial: entities.filter((entity) => entity.matchQuality === 'partial').length,
    unresolved: entities.filter((entity) => entity.matchQuality === 'unresolved').length,
    crossBlock: entities.filter((entity) => entity.startBlockId !== entity.endBlockId).length,
    unmatched,
    inlineHadith: entities.filter((entity) => entity.matchedBy === 'text' && entity.matchQuality !== 'unresolved').length,
    unidentifiedCues: entities.filter((entity) => entity.matchedBy === 'text' && entity.matchQuality === 'unresolved').length,
  };
}

/**
 * A book's entities with the ḥadīth found mid-text added. `detectEntities`'
 * own come first and unchanged, numbered matn included: the Riyāḍ guard of
 * docs/plans/tester-bundle.md (Design 3.6), which check V asserts over 9260's
 * fixture pages with this function. The inline pass never scans a matn
 * block, so nothing here overlaps a matn entity.
 */
export function withInlineHadith(detected: readonly Entity[], inline: readonly Entity[]): Entity[] {
  return [...detected, ...inline];
}

/**
 * The resource the inline pass reads for each imported ḥadīth collection:
 * the newest import of each, chosen by `hadithResourceFor` exactly as
 * `loadHadithIndexes` chooses it, so the stamp below names what was searched
 * and not an older copy left beside it.
 */
function searchedCollections(resources: readonly QulResource[]): QulResource[] {
  const collections = new Set<string>();
  for (const resource of resources) {
    if (resource.kind === 'hadith-json' && resource.collection) collections.add(resource.collection);
  }
  return [...collections]
    .map((collection) => hadithResourceFor(resources, collection))
    .filter((resource): resource is QulResource => resource !== undefined);
}

/**
 * What the inline pass was built against: each imported collection's newest
 * resource and its import time, sorted and joined, or '' with none imported.
 * Stored as `Book.hadithIndexStamp`; `ensureEntities` re-detects a book whose
 * stamp is not the current one, as it does for `nameIndexSize`, so importing
 * a collection marks the ḥadīth in books imported before it on their next
 * open (Q21).
 *
 * Both sides compute it from the resource list with this one function. The
 * first version stamped the book with the collections that had loaded but
 * compared against every hadith-json row, so a second import of a collection,
 * or one whose index failed to load, made every open of every book re-detect
 * it (review of b51d483).
 */
export function hadithIndexStamp(resources: readonly QulResource[]): string {
  return searchedCollections(resources)
    .map((resource) => `${resource.id}@${resource.importedAt}`)
    .sort()
    .join(',');
}

/**
 * Ḥadīth quoted mid-text (docs/plans/tester-bundle.md, Design 3; step 3c):
 * the pure detector of quran/inlineHadith.ts over every imported collection,
 * in the order the text search uses, with the candidates' Arabic read once per
 * collection between its two phases. Runs after `detectEntities`, so the
 * verify scripts and the share adapter, which have no index, call that as
 * before, and so its verse entities can be kept out of the cue windows.
 *
 * The caller stamps the book with what was attempted, whether or not every
 * index loaded. A collection whose index cannot load is skipped (and
 * `loadHadithIndexes` forgets the failure, so the next load tries again), but
 * the book is not re-detected on every open for it: a lost index fails the
 * same way each time, and re-detecting 9260 costs seconds per open. Settings
 * → Re-detect, or importing the collection again, which changes the stamp,
 * brings the marks back.
 */
async function detectInlineHadithIn(
  storage: StorageAdapter,
  book: Book,
  blocks: Block[],
  entities: readonly Entity[],
  resources: readonly QulResource[],
): Promise<Entity[]> {
  const imported = searchedCollections(resources);
  if (imported.length === 0) return [];
  const own = book.hadithCollection ?? hadithCollectionFor(book.title) ?? sharhCollectionFor(book);
  const scope = inlineHadithScope(own, new Set(imported.map((resource) => resource.collection!)));
  // Logged, since the book is stamped as attempted and the failure would
  // otherwise stay silent until Re-detect (review of b56295e).
  const loaded = await loadHadithIndexes(storage, scope, undefined, (collection, error) =>
    console.warn(`Ḥadīth quoted mid-text: the ${collection} index did not load, so it was not searched:`, error),
  );
  if (loaded.length === 0) return [];

  const indexes = loaded.map((item) => item.index);
  const windows = inlineHadithWindows(blocks, entities);
  const wanted = inlineCandidates(indexes, windows);
  const entries = new Map<string, HadithJsonEntry>();
  for (const { resource, index } of loaded) {
    const numbers = wanted.get(index.collection);
    if (!numbers?.length) continue;
    const rows = await storage.getQulEntries(
      resource.id,
      numbers.map((number) => `${index.collection}:${number}`),
    );
    for (const row of rows) {
      if (row.value.t === 'hadith-json') entries.set(`${index.collection}:${row.value.number}`, row.value);
    }
  }
  const numbering = new Map(loaded.map(({ resource, index }) => [index.collection, resource.numbering === 'sunnah' ? 'sunnah' : 'position'] as const));
  const detections = matchInlineWindows(blocks, windows, indexes, (collection, number) => entries.get(`${collection}:${number}`)?.arabic);
  return inlineHadithEntities(book.id, blocks, detections, (collection, number) => {
    const entry = entries.get(`${collection}:${number}`);
    return entry ? inlineReference(collection, entry, numbering.get(collection) ?? 'position') : null;
  });
}

/** Detect from scratch and replace whatever was stored for this book. */
export async function regenerateEntities(
  storage: StorageAdapter,
  book: Book,
): Promise<EntityBuildResult> {
  // The name index is read across ALL books, not this one: the names being
  // marked come from whichever biographical dictionaries are imported, and the
  // book being scanned is normally not one of them.
  const started = Date.now();
  const [quran, blocks, people, resources] = await Promise.all([
    loadQuranIndex(),
    storage.listBlocks(book.id),
    storage.listBiographyEntries(),
    storage.listQulResources(),
  ]);

  // Names are not marked inside a name dictionary.
  //
  // Taqrīb produced 16,174 of them, which is not a bug in the matcher — the
  // whole body of that book IS names, so nearly every block matches. It is
  // simply circular: nobody looks a narrator up from inside a narrator
  // dictionary, and the cost is 16,000 rows and a page painted end to end.
  // Commentaries stay marked; only the biographical works themselves opt out.
  const marksNames = !isBiographicalWork(book);

  const detected = detectEntities(book.id, blocks, {
    quran,
    hadithCollection: book.hadithCollection ?? hadithCollectionFor(book.title),
    people: marksNames ? buildPersonIndex(people) : undefined,
  });
  // A dictionary is looked up, never read, and gets no entities from its
  // import (ingest/crawler.ts); Re-detect on one still finds no ḥadīth in it.
  const stamp = book.role === 'dictionary' ? '' : hadithIndexStamp(resources);
  let inline: Entity[] = [];
  if (stamp) {
    // A storage error in the ḥadīth pass (a row read refused, a quota) must
    // not cost the book its verses: `detectEntities`' own are kept and the
    // book is stamped as attempted, like a collection that failed to load.
    try {
      inline = await detectInlineHadithIn(storage, book, blocks, detected, resources);
    } catch (error) {
      console.warn('Ḥadīth quoted mid-text were not detected:', error);
    }
  }
  const entities = withInlineHadith(detected, inline);

  // The stamps go before the marks do and come back after them, each write being
  // its own: marks half written stand beside a row without stamps, for whoever
  // reads them meanwhile (`entitiesAreCurrent`) and if the app is closed there.
  const { hadithIndexStamp: _previous, nameIndexSize: _size, ...rest } = book;
  await storage.putBook(rest);
  await storage.clearEntities(book.id);
  await storage.putEntities(entities);

  // Stamped so `ensureEntities` can tell stale from merely present. Recorded
  // even when this book does not mark names, so it is not rebuilt forever.
  // The ḥadīth stamp only when a collection is imported: with none the
  // row is written exactly as before step 3c (check D's book rows), and a
  // stamp left from collections since removed goes.
  await storage.putBook({
    ...rest,
    nameIndexSize: people.length,
    ...(stamp ? { hadithIndexStamp: stamp } : {}),
  });

  return {
    ...summarize(entities, unmatchedDelimitedSpans(blocks, detected)),
    detectedMs: Date.now() - started,
  };
}

/**
 * Whether these are all of a book's entities, or `ensureEntities` would build
 * them again: there are none, or what they were built with has changed since.
 * A caller that is not the one to build them reads the row after the entities:
 * read while they were being written, they come with a row that has no stamps.
 */
export async function entitiesAreCurrent(storage: StorageAdapter, book: Book, existing: readonly Entity[]): Promise<boolean> {
  // "Present" is not "current".
  //
  // The marked-name layer is derived from the imported biographical works, so
  // a book detected before one of those finished importing carries no names —
  // and the old gate, "has any entities at all", then blocked the rebuild
  // permanently, because the verse and ḥadīth entities were there in their
  // thousands. Comparing against the index size the layer was built with makes
  // finishing an import heal itself instead of needing Re-detect.
  const indexSize = (await storage.listBiographyEntries()).length;
  // The same for the imported ḥadīth collections, which the inline pass reads.
  // An absent stamp is "none imported", so a book detected with none is
  // current while there are none, and is not re-detected on every open.
  const stamp = book.role === 'dictionary' ? '' : hadithIndexStamp(await storage.listQulResources());
  return existing.length > 0 && book.nameIndexSize === indexSize && (book.hadithIndexStamp ?? '') === stamp;
}

/**
 * Entities for a book, detecting them once if they are not there yet.
 *
 * Books imported before entities existed, and books restored from an older
 * backup, land here with nothing stored and get built on first open.
 */
export async function ensureEntities(
  storage: StorageAdapter,
  book: Book,
): Promise<Entity[]> {
  const blocks = await storage.countBlocks(book.id);
  if (blocks === 0) return [];

  const existing = await storage.listEntities(book.id);
  if (await entitiesAreCurrent(storage, book, existing)) return existing;

  await regenerateEntities(storage, book);
  return storage.listEntities(book.id);
}

/**
 * Entities as per-block render ranges, with unresolved ones dropped.
 *
 * An entity can span a page break, so a single one may contribute a range to
 * two blocks: the tail of the first and the head of the second. Blocks between
 * them (there are none in practice, since a quotation crosses at most one
 * break) would be covered whole.
 */
export function markableByBlock(
  entities: Entity[],
  blocks: Block[],
): Map<string, EntityRange[]> {
  const byBlock = new Map<string, EntityRange[]>();
  const orderOf = new Map(blocks.map((block) => [block.id, block.order]));
  const lengthOf = new Map(blocks.map((block) => [block.id, block.text.length]));

  const push = (range: EntityRange) => {
    if (range.end <= range.start) return;
    const list = byBlock.get(range.blockId);
    if (list) list.push(range);
    else byBlock.set(range.blockId, [range]);
  };

  for (const entity of entities) {
    // An affordance that leads nowhere is worse than none, so unresolved
    // spans are stored but never marked.
    if (entity.matchQuality === 'unresolved') continue;

    if (entity.startBlockId === entity.endBlockId) {
      push({
        entity,
        blockId: entity.startBlockId,
        start: entity.startOffset,
        end: entity.endOffset,
      });
      continue;
    }

    const from = orderOf.get(entity.startBlockId);
    const to = orderOf.get(entity.endBlockId);
    if (from === undefined || to === undefined) continue;

    push({
      entity,
      blockId: entity.startBlockId,
      start: entity.startOffset,
      end: lengthOf.get(entity.startBlockId) ?? entity.startOffset,
    });
    push({ entity, blockId: entity.endBlockId, start: 0, end: entity.endOffset });

    for (const block of blocks) {
      if (block.order > from && block.order < to) {
        push({ entity, blockId: block.id, start: 0, end: block.text.length });
      }
    }
  }

  for (const list of byBlock.values()) {
    list.sort((a, b) => a.start - b.start);
  }

  return byBlock;
}

/**
 * The text an entity actually covers, read out of the blocks.
 *
 * A verse carries its muṣḥaf text on the entity itself, but a ḥadīth does not —
 * there is no bundled corpus to resolve it against — so its Arabic has to come
 * back out of the book. dorar.net searches by text rather than by number, which
 * is what makes this necessary.
 */
export function entityText(entity: Entity, blocks: Block[]): string {
  const orderOf = new Map(blocks.map((block) => [block.id, block.order]));
  const from = orderOf.get(entity.startBlockId);
  const to = orderOf.get(entity.endBlockId);
  if (from === undefined || to === undefined) return '';

  const parts: string[] = [];
  for (const block of blocks) {
    if (block.order < from || block.order > to) continue;
    const start = block.id === entity.startBlockId ? entity.startOffset : 0;
    const end = block.id === entity.endBlockId ? entity.endOffset : block.text.length;
    if (end > start) parts.push(block.text.slice(start, end));
  }
  return parts.join(' ').trim();
}

/**
 * The whole blocks an entity sits in, plus the one before it.
 *
 * The isnād formula naming the narrator — «وعن أبي هريرة رضي الله عنه قال» —
 * precedes the matn, and detection anchors an entity on the matn itself, so the
 * entity's own range almost never contains the name. Since the narrator is what
 * decides which of dorar's records belong to this narration, the surrounding
 * passage has to travel with it.
 */
export function entityContext(entity: Entity, blocks: Block[]): string {
  const orderOf = new Map(blocks.map((block) => [block.id, block.order]));
  const from = orderOf.get(entity.startBlockId);
  const to = orderOf.get(entity.endBlockId);
  if (from === undefined || to === undefined) return '';

  return blocks
    .filter((block) => block.order >= from - 1 && block.order <= to)
    .map((block) => block.text)
    .join('\n');
}

/**
 * The verses detected in a selection, each placed by offset in the
 * selection's own text: where the enrichment looks for the verse under each
 * verse segment's words (FOUND_ISSUES 119).
 *
 * `selected` is the selection's blocks in order (`blocksInRange`); its text is
 * theirs joined as `storedText` joins them (selection.ts): the first from
 * `startOffset`, the last up to `endOffset`, a blank line between. A verse
 * that runs past either end of the selection is clipped to it, and one wholly
 * outside it (a verse elsewhere in the first or last block, which
 * `knownReferencesIn` does list) is left out. When that join is not the
 * card's `sourceText` (a selection whose browser text differed from the
 * stored blocks, or a standalone text with no blocks behind it) no offset can
 * be trusted, so nothing is placed: the enrichment then checks the model's
 * own reference against the words instead. Measured: the join is the text in
 * all 181 of the comparison's cards.
 */
export function versesInSelection(
  entities: Entity[],
  selected: Block[],
  anchor: { startOffset: number; endOffset: number; sourceText: string },
): PlacedVerse[] {
  if (selected.length === 0) return [];
  const last = selected.length - 1;
  const pieces = selected.map((block, index) => ({
    block,
    from: index === 0 ? anchor.startOffset : 0,
    to: index === last ? anchor.endOffset : block.text.length,
  }));
  if (pieces.map((piece) => piece.block.text.slice(piece.from, piece.to)).join('\n\n') !== anchor.sourceText) {
    return [];
  }
  const at = new Map<string, { base: number; from: number; to: number }>();
  let base = 0;
  for (const piece of pieces) {
    at.set(piece.block.id, { base, from: piece.from, to: piece.to });
    base += piece.to - piece.from + 2;
  }
  // An offset in a block, as an offset in the selection's text, clipped to
  // that block's share of it.
  const offsetIn = (place: { base: number; from: number; to: number }, offset: number) =>
    place.base + Math.min(Math.max(offset, place.from), place.to) - place.from;

  const placed: PlacedVerse[] = [];
  for (const entity of entities) {
    if (entity.type !== 'quran' || entity.matchQuality === 'unresolved') continue;
    const first = at.get(entity.startBlockId);
    const end = at.get(entity.endBlockId);
    if (!first && !end) continue;
    const start = first ? offsetIn(first, entity.startOffset) : 0;
    const stop = end ? offsetIn(end, entity.endOffset) : anchor.sourceText.length;
    if (stop <= start) continue;
    placed.push({ reference: entity.reference, start, end: stop, ambiguous: entity.matchQuality === 'partial' });
  }
  return placed.sort((a, b) => a.start - b.start);
}

/** References for the verses inside a selected range, for the translator. */
export function knownReferencesIn(
  entities: Entity[],
  blockIds: Set<string>,
): { quran: string[]; hadith: string[] } {
  const quran: string[] = [];
  const hadith: string[] = [];

  for (const entity of entities) {
    if (entity.matchQuality === 'unresolved') continue;
    if (!blockIds.has(entity.startBlockId) && !blockIds.has(entity.endBlockId)) continue;
    if (entity.type === 'quran') quran.push(entity.reference);
    else hadith.push(entity.reference);
  }

  return { quran: [...new Set(quran)], hadith: [...new Set(hadith)] };
}
