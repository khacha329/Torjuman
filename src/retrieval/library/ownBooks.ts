import type { StorageAdapter, PageMeta } from '../../platform/storage/StorageAdapter';
import type { Book, SourceRef } from '../../types';
import { letterFold, normalize } from '../../lib/arabic';
import { SHAMELA_CATEGORIES } from './categories';
import {
  shamelaPageUrl,
  type LibrarySource,
  type OpenedPage,
  type PageLocation,
  type SearchHit,
  type SearchQuery,
  type SearchResult,
} from './LibrarySource';

// The user's own imported books as a LibrarySource: the first source of every
// research profile that lists it, and the only one that works offline.
//
// Searched with the same block search the reader's search uses
// (`searchBlocks`, over Block.normalized). A page is the blocks of one Shamela
// page joined in reading order, so a quotation is sliced from the very text
// the reader shows, and its reference is the page's own ج/ص record. The
// crawl keeps no footnotes (spike: none of the five exported books has a
// footnote block), so a page's footnotes are unknown, not empty.

/** Book.author carries the death date: «محمد بن صالح بن محمد العثيمين (ت ١٤٢١هـ)». */
export function authorName(author: string): string {
  return author.replace(/\s*\((?:ت|المتوفى)[^)]*\)\s*$/, '').trim();
}

/** Whether a book's author is the one named: either name holds the other once folded. */
function sameAuthor(book: Book, names: string[]): boolean {
  const own = letterFold(authorName(book.author));
  if (own === '') return false;
  return names.some((name) => {
    const other = letterFold(authorName(name));
    return other !== '' && (own.includes(other) || other.includes(own));
  });
}

export class OwnBooksSource implements LibrarySource {
  readonly id = 'own-books' as const;
  readonly label = 'your books';
  readonly local = true;

  private readonly storage: StorageAdapter;
  /**
   * The blocks the selection spans: a passage is not evidence about itself.
   * Only those blocks. Until 2026-12-01 every block of the selected book that
   * held the phrase was skipped, which also threw away the author's other uses
   * of it — the very thing "Same author first" asks for.
   */
  private readonly selectedBlockIds: ReadonlySet<string>;
  private books: Promise<Book[]> | null = null;
  private readonly meta = new Map<string, Promise<Map<number, PageMeta>>>();

  constructor(storage: StorageAdapter, selectedBlockIds: Iterable<string> = []) {
    this.storage = storage;
    this.selectedBlockIds = new Set(selectedBlockIds);
  }

  private listBooks(): Promise<Book[]> {
    this.books ??= this.storage
      .listBooks()
      .then((books) => books.filter((book) => book.importStatus !== 'pending' && book.shamelaId > 0));
    return this.books;
  }

  private pageMeta(book: Book): Promise<Map<number, PageMeta>> {
    let entry = this.meta.get(book.id);
    if (!entry) {
      entry = this.storage.listPageMeta(book.id).then((rows) => new Map(rows.map((row) => [row.pageIndex, row])));
      this.meta.set(book.id, entry);
    }
    return entry;
  }

  private refFor(book: Book, pageId: number, page: PageMeta | undefined): SourceRef {
    return {
      sourceId: 'own-books',
      bookId: book.shamelaId,
      pageId,
      bookTitle: book.title,
      author: book.author,
      volume: page?.volume ?? null,
      printPage: page?.printPage ?? null,
      url: shamelaPageUrl(book.shamelaId, pageId),
      field: 'body',
      localBookId: book.id,
    };
  }

  async search(query: SearchQuery): Promise<SearchResult> {
    const categoryNames = new Set(
      (query.categoryIds ?? []).map((id) => SHAMELA_CATEGORIES[id]).filter(Boolean).map(letterFold),
    );
    const books = (await this.listBooks()).filter(
      (book) =>
        (query.includeDictionaries || book.role !== 'dictionary') &&
        (!query.bookIds?.length || query.bookIds.includes(book.shamelaId)) &&
        (!query.authorNames?.length || sameAuthor(book, query.authorNames)) &&
        (categoryNames.size === 0 || categoryNames.has(letterFold(book.category))),
    );
    if (books.length === 0) return { hits: [] };

    // Each term as the model wrote it first; a phrase that is nowhere in the
    // library then falls back to its longest words, which is how this search
    // worked before the model wrote terms (a phrase verbatim rarely hits).
    const phrases = query.terms.map(normalize).filter(Boolean);
    const words = [...new Set(phrases.flatMap((phrase) => phrase.split(' ')))]
      .filter((word) => word.length >= 4)
      .sort((a, b) => b.length - a.length)
      .slice(0, 3);
    const hits: SearchHit[] = [];
    const seen = new Set<string>();
    for (const round of [phrases, words]) {
      for (const book of books) {
        const meta = await this.pageMeta(book);
        for (const term of round) {
          for (const hit of await this.storage.searchBlocks(book.id, term, 4)) {
            if (this.selectedBlockIds.has(hit.block.id)) continue;
            const pageId = Number(hit.block.pageId.split(':p')[1] ?? NaN);
            if (!Number.isInteger(pageId)) continue;
            const key = `${book.shamelaId}/${pageId}`;
            if (seen.has(key)) continue;
            seen.add(key);
            hits.push({ ref: this.refFor(book, pageId, meta.get(pageId)), snippet: hit.block.text.slice(0, 300) });
            if (hits.length >= query.limit) return { hits };
          }
        }
      }
      if (hits.length > 0) break;
    }
    return { hits };
  }

  async openPages(pages: PageLocation[]): Promise<OpenedPage[]> {
    const books = new Map((await this.listBooks()).map((book) => [book.shamelaId, book]));
    const opened: OpenedPage[] = [];
    for (const location of pages) {
      const book = books.get(location.bookId);
      if (!book) continue;
      // The selected blocks are left out of the page the model sees: the
      // passage is not evidence about itself. The page is built from its
      // blocks here, so leaving some out alters no text; each block that is
      // kept is joined as stored.
      const blocks = (await this.storage.listBlocksForPage(`${book.id}:p${location.pageId}`)).filter(
        (block) => !this.selectedBlockIds.has(block.id),
      );
      if (blocks.length === 0) continue;
      const meta = await this.pageMeta(book);
      opened.push({
        ref: this.refFor(book, location.pageId, meta.get(location.pageId)),
        // One paragraph a line, as the blocks are paragraphs of the page.
        body: blocks.map((block) => block.text).join('\n'),
        footnotes: null,
      });
    }
    return opened;
  }

  /**
   * The page a printed ج/ص lands on, from the imported book's page records.
   * A one-volume book's pages carry no volume, so a citation with none
   * matches them; a citation with one matches only that volume. A citation
   * with no volume that fits pages in more than one volume resolves to
   * nothing rather than to a guess.
   */
  async resolvePrintedPage(bookId: number, volume: number | null, printPage: number): Promise<SourceRef | null> {
    const book = (await this.listBooks()).find((entry) => entry.shamelaId === bookId);
    if (!book) return null;
    const meta = await this.pageMeta(book);
    const fits = [...meta.values()]
      .filter((page) => page.printPage === printPage && (volume === null || page.volume === null || page.volume === volume))
      .sort((a, b) => a.pageIndex - b.pageIndex);
    if (volume === null && new Set(fits.map((page) => page.volume)).size > 1) return null;
    const found = fits[0];
    return found ? this.refFor(book, found.pageIndex, found) : null;
  }

  /** The imported books, for matching a printed citation's title against them. */
  async catalogue(): Promise<Book[]> {
    return this.listBooks();
  }
}
