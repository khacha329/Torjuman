import type { SearchHit } from './LibrarySource';

/** The key two sources agree on for one page: Shamela's book and page ids. */
export function pageKey(ref: { bookId: number; pageId: number }): string {
  return `${ref.bookId}/${ref.pageId}`;
}

/**
 * Hits from several sources, as one list without repeats: a page is kept the
 * first time it appears and dropped every later time, by Shamela book and
 * page id. The lists come in the profile's source order, so a page the user
 * holds stays the own-books hit (which the reader can open in place) when
 * Shamela finds it too, and Shamela is never asked to open it.
 *
 * `already` holds pages taken before the search (a printed citation's page).
 */
export function mergeHits(lists: SearchHit[][], already: Iterable<string> = []): SearchHit[] {
  const seen = new Set(already);
  const merged: SearchHit[] = [];
  for (const list of lists) {
    for (const hit of list) {
      const key = pageKey(hit.ref);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(hit);
    }
  }
  return merged;
}
