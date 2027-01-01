// Whether a quotation is on the Shamela page its link cites, letter for letter
// once vowels, punctuation and spacing are off. Shared by the scripts that make
// the app's private files (build-attributes-file.ts, build-terms-file.ts).

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeTurathBook, type TurathBookFile } from '../src/ingest/turathBook';
import { expandHonorifics, letterFold } from '../src/lib/arabic';

export type Checked = 'on-page' | 'beside-page' | 'not-found' | 'no-shamela-link';

export interface CitedQuote {
  ar: string;
  url: string | null;
}

interface PageLink {
  id: number;
  page: number;
}

/**
 * `folder` holds turath.io's book files, `<shamela id>.json`. A file that is
 * missing or unreadable is added to `problems`, once.
 */
export function quoteFinder(folder: string, problems: string[]) {
  const books = new Map<number, TurathBookFile | null>();

  function bookFile(id: number): TurathBookFile | null {
    if (!books.has(id)) {
      const path = join(folder, `${id}.json`);
      const book = existsSync(path) ? decodeTurathBook(JSON.parse(readFileSync(path, 'utf8'))) : null;
      if (!book) problems.push(`book ${id}: no readable books/${id}.json (https://files.turath.io/books-v3/${id}.json)`);
      books.set(id, book);
    }
    return books.get(id) ?? null;
  }

  const letters = (text: string) => letterFold(expandHonorifics(text.replace(/<[^>]*>/g, ''))).replace(/\s/g, '');

  /** The pieces of a quote that its author's ellipses separate, letters only. */
  const piecesOf = (quote: string) => quote.split(/…|\.{3}/).map(letters).filter(Boolean);

  const linksOf = (quote: CitedQuote): PageLink[] =>
    [...(quote.url ?? '').matchAll(/shamela\.ws\/book\/(\d+)\/(\d+)/g)].map(([, id, page]) => ({
      id: Number(id),
      page: Number(page),
    }));

  /** The letters of some pages. turath's page ids are Shamela's, counted from 1. */
  const lettersOn = (pages: PageLink[]) =>
    pages.map(({ id, page }) => letters(bookFile(id)?.pages[page - 1]?.text ?? '')).join('');

  /**
   * Looks for every piece of a quote on the pages it cites, then with the page on
   * either side: a quote can run over a page's end, and a link can be one page
   * off. One found that way is given the first page it is really on.
   */
  function check(quote: CitedQuote): { result: Checked; url: string | null } {
    const links = linksOf(quote);
    if (links.length === 0) return { result: 'no-shamela-link', url: quote.url };
    const pieces = piecesOf(quote.ar);
    const holds = (pages: PageLink[]) => {
      const text = lettersOn(pages);
      return pieces.length > 0 && pieces.every((piece) => text.includes(piece));
    };
    if (holds(links)) return { result: 'on-page', url: quote.url };
    const [first, last] = [links[0], links[links.length - 1]];
    const before = { id: first.id, page: first.page - 1 };
    const after = { id: last.id, page: last.page + 1 };
    // A page that is nearly all footnotes can hold a few words of the text.
    const third = { id: last.id, page: last.page + 2 };
    // A neighbour alone comes first, so a link one page off is corrected.
    for (const pages of [[before], [after], [...links, after], [before, ...links], [...links, after, third]]) {
      if (holds(pages)) {
        const url = pages[0] === first ? quote.url : `https://shamela.ws/book/${pages[0].id}/${pages[0].page}`;
        return { result: 'beside-page', url };
      }
    }
    return { result: 'not-found', url: quote.url };
  }

  return { check, letters, linksOf, lettersOn };
}
