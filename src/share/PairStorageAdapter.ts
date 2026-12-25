import type { Block, Book, Entity, MatnSharhLink, TocNode } from '../types';
import type { PageMeta, SearchHit, StorageAdapter } from '../platform/storage/StorageAdapter';
import { asChapter, type PairBundle } from './pairBundle';
import { ShareStorageAdapter } from './ShareStorageAdapter';

/**
 * A shared matn and its sharḥ, read-only: `ShareStorageAdapter` for the matn,
 * with a second one for the sharḥ behind it. For what the file carries, each
 * answers for its own book and says "none" for any other, so a read by book
 * asks both and joins the answers. Everything else, the ignored writes and the
 * visitor's own data, is the chapter's, unchanged.
 *
 * The sealed key is not reachable from here: `asChapter` leaves it out. Nor are
 * the sealed profile and glossary: `readerOf` gives those, and the profiles and
 * glossary read here are the visitor's own.
 */
export class PairStorageAdapter extends ShareStorageAdapter {
  private readonly sharh: ShareStorageAdapter;
  private readonly link: MatnSharhLink;

  constructor(pair: PairBundle, own: StorageAdapter) {
    super(asChapter(pair, pair.matn), own);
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
}
