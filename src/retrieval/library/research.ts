import type { LibrarySourceId, PrintedCitation, ResearchProfile, SourceTotal } from '../../types';
import {
  LibrarySourceError,
  type LibrarySource,
  type OpenedPage,
  type SearchHit,
  type TermCount,
} from './LibrarySource';
import { mergeHits, pageKey } from './merge';
import type { FoundCitation } from './printedCitation';
import { quoteWords, wordsWithin } from './quoteCheck';

// Gathering the pages a Sources card quotes from: the sources a research
// profile names, in its order, searched, merged and opened.
//
// Nothing here reaches a model, and nothing here names a source: it walks
// the profile's ids through the table it is handed. What it returns is page
// text exactly as each source sent it, the citations in the selection with
// the page each resolves to, and the notes the card shows about what happened
// at the sources.
//
// Which sources are asked (the owner's order "Add turath to Explain",
// 2026-12-01): the user's own books always. Of the online sources, only the
// first in the profile's order is asked to begin with; each later one takes
// over when the one before it fails, is rate-limited past its one retry, or
// finds nothing for a phrase the selection itself quotes (one that must exist
// somewhere, so finding nothing means that source lacks it). A profile marked
// descriptive asks a source suited to descriptive questions first. So with
// the seeded order (own books, turath, Shamela), turath answers precise
// questions, and Shamela steps in where turath cannot and leads on concepts.
//
// Rate limits (the owner's order, 2026-12-01): a source that says it is
// limiting requests is retried once, after the wait it asks for, and if it
// limits again it is left for the rest of this search and the next source
// carries on, with a note on the card saying so. A limit is never worked
// around: no second retry, no other route to the same service. "Once" is per
// source and per search, not per call: a source limited on its search, then
// again on opening pages, is not retried the second time. A source that asks
// for a longer wait than MAX_RETRY_WAIT_MS is not retried at all, since
// retrying sooner than it asked would be working around the limit (both
// readings by the implementing session after the review of ccb6f26: DECISIONS,
// "Explain via library sources", 4).

/** How many pages one source may contribute. Every page opened is a request to someone. */
export const PAGES_PER_SOURCE = 4;
/** The longest a rate limit's one retry waits; a source asking for longer is not retried. */
const MAX_RETRY_WAIT_MS = 10_000;
/** The wait when a limited source does not say how long. */
const DEFAULT_RETRY_WAIT_MS = 2_000;
/**
 * A search term of at least this many words that stands word for word in the
 * selection is a phrase the selection quotes: one an online source is expected
 * to find. A shorter term is too common to expect anything of.
 */
const QUOTED_PHRASE_MIN_WORDS = 3;

export interface GatherOptions {
  profile: ResearchProfile;
  sources: ReadonlyMap<LibrarySourceId, LibrarySource>;
  /** The search phrases, as the user confirmed them (sourceQuotes.ts `termsFromQuery`). */
  terms: string[];
  /** The selected book's author, for a same-author profile; null when unknown. */
  author: string | null;
  /**
   * The selected book's Shamela id, for a source that scopes an author by a
   * book of his (turath.io). Null or absent when unknown.
   */
  bookId?: number | null;
  /**
   * The selected phrase and the text around it. A search term that stands in
   * it word for word is a phrase the selection quotes, and an online source
   * that finds nothing for one hands over to the next.
   */
  selection?: string;
  /** "book vol/page" citations found in the selection. */
  citations: FoundCitation[];
  /**
   * The pages the selection is on, by `pageKey`. Another source's copy of one
   * is never opened: it would quote the selected passage back as evidence
   * about itself. The reader's own copy (a ref with `localBookId`) may be,
   * since OwnBooksSource builds it without the selected blocks.
   */
  selectedPages?: string[];
  /** For the rate-limit wait; replaced by checks. */
  wait?: (ms: number) => Promise<void>;
}

export interface GatherOutcome {
  /** Resolved citations' pages first, then each source's, in profile order. */
  pages: OpenedPage[];
  citations: PrintedCitation[];
  /** For the card: a rate limit and the handover, a source out of reach, a search that found nothing. */
  notes: string[];
  /**
   * Each searched source's own count of the pages a phrase matched, where it
   * gives one (turath.io), the largest it gave under any scope. The card shows
   * them as the total beside the quotes it took.
   */
  totals: SourceTotal[];
}

const defaultWait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function gatherSources(options: GatherOptions): Promise<GatherOutcome> {
  const { profile, sources } = options;
  const wait = options.wait ?? defaultWait;
  const notes: string[] = [];
  // Your own books where the profile lists them, and the online sources in
  // the remaining places in the profile's order, except that a descriptive
  // profile puts a source suited to descriptive questions first.
  const listed = profile.sources.filter((id) => sources.has(id));
  const online = listed.filter((id) => !sources.get(id)!.local);
  const onlineOrder = profile.descriptive
    ? [
        ...online.filter((id) => sources.get(id)!.suitedTo === 'descriptive'),
        ...online.filter((id) => sources.get(id)!.suitedTo !== 'descriptive'),
      ]
    : online;
  let nextOnline = 0;
  const order = listed.map((id) => (sources.get(id)!.local ? id : onlineOrder[nextOnline++]));
  /** Sources that limited twice or failed: not asked again in this search. */
  const dropped = new Set<LibrarySourceId>();
  /** Sources whose one retry is spent. */
  const retried = new Set<LibrarySourceId>();
  /** Each searched source's hits, by id (filled in step 2, and by a handover in step 3). */
  const found = new Map<LibrarySourceId, SearchHit[]>();

  /**
   * The online source that takes over from online source `id`: the next one
   * in order not yet searched and still in play. Undefined when there is none.
   */
  const takeoverAfter = (id: LibrarySourceId): LibrarySourceId | undefined =>
    order.slice(order.indexOf(id) + 1).find((later) => !sources.get(later)!.local && !found.has(later) && !dropped.has(later));

  /**
   * Who carries on after `id` drops out, for the handover note: for an online
   * source, the online source that takes over from it; else the next source
   * still in play, or the ones before it that were already consulted, or no
   * one.
   */
  const nextAfter = (id: LibrarySourceId): { source: LibrarySource; already: boolean } | null => {
    const at = order.indexOf(id);
    const takeover = sources.get(id)!.local ? undefined : takeoverAfter(id);
    if (takeover) return { source: sources.get(takeover)!, already: false };
    for (const later of order.slice(at + 1)) if (!dropped.has(later)) return { source: sources.get(later)!, already: false };
    for (const earlier of order.slice(0, at)) if (!dropped.has(earlier)) return { source: sources.get(earlier)!, already: true };
    return null;
  };

  /**
   * One call to a source, under the rate-limit rule. Null when the source is
   * (now) out of play; the note is already written.
   */
  async function call<T>(source: LibrarySource, what: string, run: () => Promise<T>): Promise<T | null> {
    if (dropped.has(source.id)) return null;
    try {
      return await run();
    } catch (first) {
      const error = asSourceError(source, first);
      if (error.kind === 'rate-limited' || error.kind === 'temporary') {
        // A 5xx from a source that asks for its retry (turath.io) takes the
        // same one retry as a limit; the note says which of the two it was.
        const trouble = error.kind === 'rate-limited' ? 'limited requests' : `failed (${error.message})`;
        const again = error.kind === 'rate-limited' ? 'limited requests again' : `failed again (${error.message})`;
        const seconds = error.retryAfterSeconds;
        const waitMs = seconds === null ? DEFAULT_RETRY_WAIT_MS : seconds * 1000;
        if (retried.has(source.id) || waitMs > MAX_RETRY_WAIT_MS) {
          dropped.add(source.id);
          notes.push(
            retried.has(source.id)
              ? `${capital(source.label)} ${again} while ${what}; its one retry was already used, so ${handover(nextAfter(source.id))}.`
              : `${capital(source.label)} ${trouble} while ${what} and asked to wait ${seconds} s, longer than Sources waits; not retried, so ${handover(nextAfter(source.id))}.`,
          );
          return null;
        }
        retried.add(source.id);
        await wait(waitMs);
        try {
          return await run();
        } catch (second) {
          const retryError = asSourceError(source, second);
          dropped.add(source.id);
          const next = nextAfter(source.id);
          notes.push(
            retryError.kind === 'rate-limited' || retryError.kind === 'temporary'
              ? `${capital(source.label)} ${trouble} while ${what}; retried once, then ${handover(next)}.`
              : `${capital(source.label)} ${trouble} while ${what}; the one retry failed (${retryError.message}), so ${handover(next)}.`,
          );
          return null;
        }
      }
      dropped.add(source.id);
      notes.push(`${capital(source.label)} failed while ${what} (${error.message}); ${handover(nextAfter(source.id))}.`);
      return null;
    }
  }

  // 1. Citations in the selection, resolved where a source can.
  const citations: PrintedCitation[] = [];
  const citedPages: OpenedPage[] = [];
  for (const found of options.citations) {
    const base = { text: found.text, bookTitle: found.bookTitle, volume: found.volume, printPage: found.printPage };
    if (found.bookId === null) {
      // turath.io resolves any book's printed page, but by the book's id, and
      // a title the app cannot match to a book of yours gives it none.
      citations.push({ ...base, ref: null, note: 'This book is not in your library, so there is no book id to look its printed page up by.' });
      continue;
    }
    let resolved: PrintedCitation | null = null;
    const asked: string[] = [];
    for (const id of order) {
      const source = sources.get(id)!;
      if (!source.resolvePrintedPage || dropped.has(id)) continue;
      asked.push(source.label);
      const ref = await call(source, 'looking up a printed page', () =>
        source.resolvePrintedPage!(found.bookId!, found.volume, found.printPage),
      );
      if (!ref) continue;
      const [page] = (await call(source, 'opening a cited page', () => source.openPages([ref]))) ?? [];
      if (page) citedPages.push(page);
      resolved = { ...base, ref };
      break;
    }
    citations.push(
      resolved ?? {
        ...base,
        ref: null,
        note:
          asked.length > 0
            ? `No page with that volume and page number in ${asked.join(' or ')}.`
            : 'No source in this research profile can look up a printed page.',
      },
    );
  }

  // 2. Search each source in order: a same-author scope first where the
  // profile asks for one, then the profile's categories.
  // Online, only the lead source is asked at first; `askNext` says whether
  // the next online source takes over.
  const scopes: { authorNames?: string[]; authorOfBookId?: number; categoryIds?: number[] }[] = [];
  if (profile.sameAuthor && options.author) {
    scopes.push({ authorNames: [options.author], ...(options.bookId ? { authorOfBookId: options.bookId } : {}) });
  }
  scopes.push({ categoryIds: profile.categoryIds });

  const selected = new Set(options.selectedPages ?? []);
  const selectionWords = quoteWords(options.selection ?? '');
  const quotedPhrases = options.terms.filter((term) => {
    const words = quoteWords(term);
    return words.length >= QUOTED_PHRASE_MIN_WORDS && wordsWithin(words, selectionWords);
  });

  const totals: SourceTotal[] = [];
  /** The sources actually searched, in the order they were, for the note when nothing was found. */
  const searched: LibrarySourceId[] = [];

  /**
   * Search one source under every scope. For an online source, whether the
   * next online source must take over: this one dropped out, or found no
   * page beyond the selection for a phrase the selection quotes (with a note
   * naming the phrases).
   */
  async function searchSource(id: LibrarySourceId): Promise<boolean> {
    const source = sources.get(id)!;
    searched.push(id);
    const hits: SearchHit[] = [];
    const counts: TermCount[] = [];
    for (const scope of scopes) {
      if (hits.length >= PAGES_PER_SOURCE) break;
      const result = await call(source, 'searching', () =>
        source.search({
          terms: options.terms,
          ...scope,
          includeDictionaries: profile.includeDictionaries,
          limit: PAGES_PER_SOURCE * 2,
        }),
      );
      if (!result) break;
      hits.push(...result.hits);
      counts.push(...(result.counts ?? []));
    }
    found.set(id, hits);
    for (const entry of counts) {
      const known = totals.find((total) => total.sourceId === id && total.term === entry.term);
      if (!known) totals.push({ sourceId: id, term: entry.term, count: entry.count });
      else known.count = Math.max(known.count, entry.count);
    }
    if (source.local) return false;
    if (dropped.has(id)) return true;

    // Found beyond the selection: by the source's own count where it gives
    // one (turath.io: a count per term, and every page of its first results,
    // so hits cut to the limit cannot pass for "nothing"); else by its hits.
    const foundBeyond = (phrase: string): boolean => {
      const counted = counts.filter((entry) => entry.term === phrase);
      if (counted.length > 0) {
        return counted.some((entry) => entry.count > entry.pages.length || entry.pages.some((key) => !selected.has(key)));
      }
      return hits.some((hit) => (hit.term === undefined || hit.term === phrase) && !selected.has(pageKey(hit.ref)));
    };
    const missed = quotedPhrases.filter((phrase) => !foundBeyond(phrase));
    const next = takeoverAfter(id);
    if (missed.length > 0 && next) {
      notes.push(
        `${capital(source.label)} found no page beyond the selection for ${missed.map((phrase) => `«${phrase}»`).join(', ')}, which the selection quotes, so ${sources.get(next)!.label} was asked too.`,
      );
    }
    return missed.length > 0;
  }

  let askNext = true;
  for (const id of order) {
    const source = sources.get(id)!;
    if (!source.local && !askNext) continue;
    const takeOver = await searchSource(id);
    if (!source.local) askNext = takeOver;
  }

  // 3. Each source in order opens its share, at most PAGES_PER_SOURCE: one
  // list, a page once, the earlier source's copy kept. The shares are worked
  // out again before each source opens, since a source that drops out while
  // opening gives its pages up, and an online source that drops out then
  // hands over to the next online source, which is searched there and then
  // (the owner's order: retry once, then hand over).
  const usable = (hits: SearchHit[]) => hits.filter((hit) => hit.ref.localBookId !== undefined || !selected.has(pageKey(hit.ref)));
  const cited = citedPages.map((page) => pageKey(page.ref));
  const opened = new Set<LibrarySourceId>();
  const pages: OpenedPage[] = [...citedPages];
  for (const id of order) {
    const source = sources.get(id)!;
    if (!found.has(id) || dropped.has(id)) continue;
    const holders = order.filter((other) => found.has(other) && (opened.has(other) || !dropped.has(other)));
    const merged = mergeHits(holders.map((other) => usable(found.get(other)!)), cited);
    const mine = merged.filter((hit) => hit.ref.sourceId === id).slice(0, PAGES_PER_SOURCE);
    if (mine.length === 0) continue;
    const got = await call(source, 'opening pages', () => source.openPages(mine.map((hit) => hit.ref)));
    if (got) {
      opened.add(id);
      pages.push(...got.filter((page) => page.body.trim() !== '' || (page.footnotes ?? '').trim() !== ''));
      continue;
    }
    const next = source.local ? undefined : takeoverAfter(id);
    if (next) await searchSource(next);
  }

  if (pages.length === 0 && notes.length === 0) {
    notes.push(`Nothing was found in ${searched.map((id) => sources.get(id)!.label).join(' or ')} for these search terms.`);
  }
  return { pages, citations, notes, totals };
}

function asSourceError(source: LibrarySource, error: unknown): LibrarySourceError {
  if (error instanceof LibrarySourceError) return error;
  return new LibrarySourceError(source.id, 'unreachable', error instanceof Error ? error.message : String(error));
}

function handover(next: { source: LibrarySource; already: boolean } | null): string {
  if (!next) return 'no other source in this profile was left to ask';
  return next.already ? `the card rests on what ${next.source.label} had found` : `continued with ${next.source.label}`;
}

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
