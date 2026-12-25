import { useEffect, useState } from 'react';
import { useApp } from '../../app/AppContext';
import { useReadOnly } from '../../app/readOnly';
import { madhhabNamesOffer, readMadhhabNames } from '../../madhhab/shownNames';

/**
 * Whether the reader colours the schools' names in this book
 * (docs/plans/madhhab-colours.md, "The switch").
 *
 * The switch is in the Library, so it cannot change while a book is open and
 * is read once. The book's row is read too, because the entry alone does not
 * say which text it was turned on for: deleted and imported again from
 * Shamela, the book has the same id and is no longer offered the names. Until
 * the row is read the names are plain; colouring them moves nothing.
 *
 * Never in a shared chapter, which can have the id of a book of the visitor's
 * own: version 1 leaves shares out.
 */
export function useMadhhabNames(bookId: string | undefined): boolean {
  const { storage } = useApp();
  const readOnly = useReadOnly();
  const [shown, setShown] = useState(false);

  useEffect(() => {
    setShown(false);
    if (readOnly || bookId === undefined || !readMadhhabNames(bookId)) return;
    let current = true;
    storage.getBook(bookId).then(
      (book) => {
        if (current && book) setShown(madhhabNamesOffer(book) === 'offered');
      },
      () => {
        // The book's row could not be read: plain names, and the text as ever.
      },
    );
    return () => {
      current = false;
    };
  }, [storage, readOnly, bookId]);

  return shown;
}
