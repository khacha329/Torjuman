import type { Block, Book, Entity, HadithRecord, MatnSharhLink, QuickTranslation, QulResource, ReadingPosition, ShareVisitRow, TocNode } from '../types';
import type { PageMeta, SearchHit, StorageAdapter } from '../platform/storage/StorageAdapter';
import { asChapter, type PairBundle } from './pairBundle';
import { ShareStorageAdapter } from './ShareStorageAdapter';
import { visitKeyFor } from './visitKey';

/**
 * A shared matn and its sharḥ, read-only: `ShareStorageAdapter` for the matn,
 * with a second one for the sharḥ behind it. For what the file carries, each
 * answers for its own book and says "none" for any other, so a read by book
 * asks both and joins the answers. Everything else, the ignored writes and the
 * visitor's own data, is the chapter's, unchanged, but for the visit: the places
 * and the translations the student makes are kept on their device, in a store of
 * their own (`ShareVisitRow`), and read back from there and nowhere else.
 *
 * The sealed key is not reachable from here: `asChapter` leaves it out. Nor are
 * the sealed profile and glossary: `readerOf` gives those, and the profiles and
 * glossary read here are the visitor's own.
 */
export class PairStorageAdapter extends ShareStorageAdapter {
  private readonly sharh: ShareStorageAdapter;
  private readonly link: MatnSharhLink;
  private readonly shareId: string;
  /** What the device remembers of this link, read once; the visit's own writes are laid over it. */
  private visit: Promise<Visit> | undefined;

  constructor(pair: PairBundle, own: StorageAdapter) {
    super(asChapter(pair, pair.matn), own);
    this.shareId = pair.id;
    this.sharh = new ShareStorageAdapter(asChapter(pair, pair.sharh), own);
    // The link is on in the file, whatever the owner's tablet has made of it since.
    this.link = { ...pair.link, active: true };
  }

  override async getBook(id: string): Promise<Book | undefined> {
    return (await super.getBook(id)) ?? this.sharh.getBook(id);
  }

  override async listBooks(): Promise<Book[]> {
    return [...(await super.listBooks()), ...(await this.sharh.listBooks())];
  }

  override async listTocNodes(bookId: string): Promise<TocNode[]> {
    return [...(await super.listTocNodes(bookId)), ...(await this.sharh.listTocNodes(bookId))];
  }

  override async listBlockTocNodeIds(bookId: string): Promise<string[]> {
    return [...(await super.listBlockTocNodeIds(bookId)), ...(await this.sharh.listBlockTocNodeIds(bookId))];
  }

  /** `listFetchedPageIndices` and `countPages` read through this one. */
  override async listPageMeta(bookId: string): Promise<PageMeta[]> {
    return [...(await super.listPageMeta(bookId)), ...(await this.sharh.listPageMeta(bookId))];
  }

  override async listBlocks(bookId: string): Promise<Block[]> {
    return [...(await super.listBlocks(bookId)), ...(await this.sharh.listBlocks(bookId))];
  }

  override async getBlock(id: string): Promise<Block | undefined> {
    return (await super.getBlock(id)) ?? this.sharh.getBlock(id);
  }

  override async listBlocksForPage(pageId: string): Promise<Block[]> {
    return [...(await super.listBlocksForPage(pageId)), ...(await this.sharh.listBlocksForPage(pageId))];
  }

  override async countBlocks(bookId: string): Promise<number> {
    return (await super.countBlocks(bookId)) + (await this.sharh.countBlocks(bookId));
  }

  override async searchBlocks(bookId: string, query: string, limit: number): Promise<SearchHit[]> {
    return [...(await super.searchBlocks(bookId, query, limit)), ...(await this.sharh.searchBlocks(bookId, query, limit))];
  }

  override async searchBlocksLoose(bookId: string, query: string, limit: number): Promise<SearchHit[]> {
    return [...(await super.searchBlocksLoose(bookId, query, limit)), ...(await this.sharh.searchBlocksLoose(bookId, query, limit))];
  }

  override async listEntities(bookId: string): Promise<Entity[]> {
    return [...(await super.listEntities(bookId)), ...(await this.sharh.listEntities(bookId))];
  }

  /** The sealed link, and never one of the visitor's own. */
  override async listMatnSharhLinks(matnShamelaId?: number): Promise<MatnSharhLink[]> {
    return matnShamelaId === this.link.matnShamelaId ? [this.link] : [];
  }

  override async listMatnSharhLinksOfSharh(sharhShamelaId?: number): Promise<MatnSharhLink[]> {
    return sharhShamelaId === this.link.sharhShamelaId ? [this.link] : [];
  }

  /** Not the ḥadīth collections this device may have: the link's English is the only one shown. */
  override async listQulResources(): Promise<QulResource[]> {
    return (await super.listQulResources()).filter((resource) => resource.kind !== 'hadith-json');
  }

  /** Nor the English this device may have from sunnah.com: only what the sheet looked up during the visit, gradings. */
  override async getHadith(reference: string): Promise<HadithRecord | undefined> {
    return this.fetchedThisVisit.get(reference);
  }

  // ----------------------------------------------------------------- the visit

  private visited(): Promise<Visit> {
    this.visit ??= this.readVisit();
    return this.visit;
  }

  private async readVisit(): Promise<Visit> {
    const rows = await this.own.listShareVisit(this.shareId).catch((cause: unknown): ShareVisitRow[] => {
      console.warn('What this device remembers of the shared books could not be read', cause);
      return [];
    });
    const blocks = (await Promise.all((await this.listBooks()).map((book) => this.listBlocks(book.id)))).flat();
    const visit: Visit = { places: new Map(), translations: new Map() };
    const placed = placer(blocks);
    for (const row of rows) {
      if (row.kind === 'place') {
        visit.places.set(row.id, row.place);
        continue;
      }
      const block = placed(row.translation);
      if (block) {
        visit.translations.set(row.id, {
          ...row.translation,
          startBlockId: block.id,
          endBlockId: block.id,
          cacheKey: visitKeyFor(this.shareId, block),
        });
      }
    }
    return visit;
  }

  /**
   * A write to the device. One that fails is held in memory all the same: a
   * translation that arrived must be shown, not reported as a failure.
   */
  private async remember(write: () => Promise<void>): Promise<void> {
    await write().catch((cause: unknown) => console.warn('This device could not remember the visit', cause));
  }

  override async getReadingPosition(bookId: string): Promise<ReadingPosition | undefined> {
    return (await this.visited()).places.get(bookId);
  }

  override putReadingPosition = async (place: ReadingPosition): Promise<void> => {
    (await this.visited()).places.set(place.bookId, place);
    await this.remember(() => this.own.putShareVisit({ shareId: this.shareId, id: place.bookId, kind: 'place', place }));
  };

  override async listQuickTranslations(bookId: string): Promise<QuickTranslation[]> {
    return [...(await this.visited()).translations.values()].filter((row) => row.bookId === bookId);
  }

  override async getQuickTranslationByCacheKey(cacheKey: string): Promise<QuickTranslation | undefined> {
    // As the reader's own store answers: the newest that is finished and whole.
    return [...(await this.visited()).translations.values()]
      .filter((row) => row.cacheKey === cacheKey && row.status === 'complete' && !row.partial)
      .sort((a, b) => b.createdAt - a.createdAt)[0];
  }

  override putQuickTranslation = async (translation: QuickTranslation): Promise<void> => {
    (await this.visited()).translations.set(translation.id, translation);
    await this.remember(() => this.own.putShareVisit({ shareId: this.shareId, id: translation.id, kind: 'translation', translation }));
  };

  override deleteQuickTranslation = async (id: string): Promise<void> => {
    (await this.visited()).translations.delete(id);
    await this.remember(() => this.own.deleteShareVisit({ shareId: this.shareId, id, kind: 'translation' }));
  };
}

interface Visit {
  /** By book. */
  places: Map<string, ReadingPosition>;
  /** By their own id. */
  translations: Map<string, QuickTranslation>;
}

/**
 * The paragraph a kept translation is of, in the books as they are now. The
 * owner may have updated them since: a paragraph is known by its words, so one
 * that moved keeps its translation and one that changed is asked for again.
 * Where a moved one's words are printed more than once it is asked for again
 * too: nothing says which of them it was.
 */
function placer(blocks: Block[]): (row: QuickTranslation) => Block | undefined {
  const byId = new Map(blocks.map((block) => [block.id, block]));
  const byWords = new Map<string, Block[]>();
  const words = (bookId: string, text: string) => `${bookId}|${text}`;
  for (const block of blocks) {
    const key = words(block.bookId, block.text);
    const same = byWords.get(key);
    if (same) same.push(block);
    else byWords.set(key, [block]);
  }
  return (row) => {
    const there = byId.get(row.startBlockId);
    if (there?.text === row.sourceText) return there;
    const same = byWords.get(words(row.bookId, row.sourceText)) ?? [];
    return same.length === 1 ? same[0] : undefined;
  };
}
