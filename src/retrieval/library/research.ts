import type { LibrarySourceId, PrintedCitation, ResearchProfile } from '../../types';
import {
  LibrarySourceError,
  type LibrarySource,
  type OpenedPage,
  type SearchHit,
} from './LibrarySource';
import { mergeHits, pageKey } from './merge';
import type { FoundCitation } from './printedCitation';

// Gathering the pages an Explain may quote from: the sources a research
// profile names, in its order, searched, merged and opened.
//
// Nothing here reaches a model, and nothing here names a source: it walks
// the profile's ids through the table it is handed. What it returns is page
// text exactly as each source sent it, the citations in the selection with
// the page each resolves to, and the notes the card shows about what happened
// at the sources.
//
// Rate limits (the owner's order, 2026-12-01): a source that says it is
// limiting requests is retried once, after the wait it asks for, and if it
// limits again it is left for the rest of this Explain and the next source
// carries on, with a note on the card saying so. A limit is never worked
// around: no second retry, no other route to the same service. "Once" is per
// source and per Explain, not per call: a source limited on its search, then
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

export interface GatherOptions {
  profile: ResearchProfile;
  sources: ReadonlyMap<LibrarySourceId, LibrarySource>;
  /** The model's Arabic search terms. */
  terms: string[];
  /** The selected book's author, for a same-author profile; null when unknown. */
  author: string | null;
  /** "book vol/page" citations found in the selection. */
  citations: FoundCitation[];
  /**
   * The pages the selection is on, by `pageKey`. Another source's copy of one
   * is never opened: it would hand the model the selected passage as evidence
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
}

const defaultWait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function gatherSources(options: GatherOptions): Promise<GatherOutcome> {
  const { profile, sources } = options;
  const wait = options.wait ?? defaultWait;
  const notes: string[] = [];
  const order = profile.sources.filter((id) => sources.has(id));
  /** Sources that limited twice or failed: not asked again in this Explain. */
  const dropped = new Set<LibrarySourceId>();
  /** Sources whose one retry is spent. */
  const retried = new Set<LibrarySourceId>();

  /**
   * Who carries on after `id` drops out, for the handover note: the next
   * source still in play, or else the ones before it that were already
   * consulted, or no one.
   */
  const nextAfter = (id: LibrarySourceId): { source: LibrarySource; already: boolean } | null => {
    const at = order.indexOf(id);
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
      if (error.kind === 'rate-limited') {
        const seconds = error.retryAfterSeconds;
        const waitMs = seconds === null ? DEFAULT_RETRY_WAIT_MS : seconds * 1000;
        if (retried.has(source.id) || waitMs > MAX_RETRY_WAIT_MS) {
          dropped.add(source.id);
          notes.push(
            retried.has(source.id)
              ? `${capital(source.label)} limited requests again while ${what}; its one retry was already used, so ${handover(nextAfter(source.id))}.`
              : `${capital(source.label)} limited requests while ${what} and asked to wait ${seconds} s, longer than Explain waits; not retried, so ${handover(nextAfter(source.id))}.`,
          );
          return null;
        }
        retried.add(source.id);
        await wait(waitMs);
        try {
          return await run();
        } catch (second) {
          const again = asSourceError(source, second);
          dropped.add(source.id);
          const next = nextAfter(source.id);
          notes.push(
            again.kind === 'rate-limited'
              ? `${capital(source.label)} limited requests while ${what}; retried once, then ${handover(next)}.`
              : `${capital(source.label)} limited requests while ${what}; the one retry failed (${again.message}), so ${handover(next)}.`,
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
      citations.push({ ...base, ref: null, note: 'This book is not in your library, and Shamela cannot look up a printed page.' });
      continue;
    }
    let resolved: PrintedCitation | null = null;
    let asked = false;
    for (const id of order) {
      const source = sources.get(id)!;
      if (!source.resolvePrintedPage || dropped.has(id)) continue;
      asked = true;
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
        note: asked
          ? 'Your copy of this book has no page with that volume and page number.'
          : 'No source in this research profile can look up a printed page.',
      },
    );
  }

  // 2. Search each source in order: a same-author scope first where the
  // profile asks for one, then the profile's categories.
  const scopes: { authorNames?: string[]; categoryIds?: number[] }[] = [];
  if (profile.sameAuthor && options.author) scopes.push({ authorNames: [options.author] });
  scopes.push({ categoryIds: profile.categoryIds });

  const found: SearchHit[][] = [];
  for (const id of order) {
    const source = sources.get(id)!;
    const hits: SearchHit[] = [];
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
    }
    found.push(hits);
  }

  // 3. One list, a page once, the earlier source's copy kept; then each
  // source opens its own share, at most PAGES_PER_SOURCE.
  const selected = new Set(options.selectedPages ?? []);
  const merged = mergeHits(
    found.map((hits) => hits.filter((hit) => hit.ref.localBookId !== undefined || !selected.has(pageKey(hit.ref)))),
    citedPages.map((page) => pageKey(page.ref)),
  );
  const pages: OpenedPage[] = [...citedPages];
  for (const id of order) {
    const source = sources.get(id)!;
    const mine = merged.filter((hit) => hit.ref.sourceId === id).slice(0, PAGES_PER_SOURCE);
    if (mine.length === 0) continue;
    const opened = await call(source, 'opening pages', () => source.openPages(mine.map((hit) => hit.ref)));
    if (opened) pages.push(...opened.filter((page) => page.body.trim() !== '' || (page.footnotes ?? '').trim() !== ''));
  }

  if (pages.length === 0 && notes.length === 0) {
    notes.push(`Nothing was found in ${order.map((id) => sources.get(id)!.label).join(' or ')} for these search terms.`);
  }
  return { pages, citations, notes };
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
