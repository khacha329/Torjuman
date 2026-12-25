import type { Book, Entity } from '../types';
import type { HadithQuery } from '../retrieval/HadithSource';
import { hadithCollectionFor } from './detectEntities';
import { sharhCollectionFor } from '../retrieval/hadithJson';

/**
 * The hadith-json collection a book's ḥadīth belong to, for the text search
 * and the card path: the collection stored at import, else the one its title
 * names (Riyāḍ, the Forty), else the one it is a sharḥ of (the six main books,
 * `sharhCollectionFor`). Null for any other book.
 *
 * It lives here, not in `retrieval/`, because it needs `detectEntities`, and
 * `quran` already imports `retrieval`: the other way round would close a
 * cycle `npm run layers -- --check` fails on (plan, Design 8). Nothing is
 * stored, so a book imported before this existed needs no re-detection.
 */
export function hadithScopeFor(book: Pick<Book, 'title' | 'category' | 'hadithCollection'>): string | null {
  return book.hadithCollection ?? hadithCollectionFor(book.title) ?? sharhCollectionFor(book);
}

/** What the ḥadīth sheet looks up for a marked ḥadīth, but for the text around it. */
export function hadithQueryFor(entity: Entity, book: Book | undefined, arabicText: string): HadithQuery {
  const collection = book ? hadithScopeFor(book) : null;
  // The printed number, of a book-scoped reference (`<bookId>#n`) or a
  // collection's (`riyadussalihin:n`), is the hint for the text's candidates.
  const printed = /#(\d+)$/.exec(entity.reference ?? '')?.[1] ?? /:(\d+)$/.exec(entity.reference ?? '')?.[1];
  return {
    reference: entity.reference,
    arabicText,
    scope: collection ? { collection, numberHint: printed !== undefined ? Number(printed) : undefined } : undefined,
    ...(entity.matchedBy ? { matchedBy: entity.matchedBy } : {}),
  };
}
