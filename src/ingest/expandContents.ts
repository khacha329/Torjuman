import type { HttpRequestOptions, HttpResponse } from '../platform/http/HttpClient';
import { parseTocBranch, type CollapsedBranch, type ParsedTocNode } from '../shamela/parseBook';
import { tocChildrenUrl } from '../shamela/urls';
import { RateLimiter, realClock, retryAfterMs, SHAMELA_PACE, type PaceClock, type PaceSettings } from './rateLimiter';

// A book's whole table of contents, from a landing page that leaves branches
// collapsed.
//
// shamela.ws lists only the top of a large book's contents on its landing
// page; each "[+]" is fetched from /ajax/titlechilds/<book>/<title id>, and a
// branch's own lines can be collapsed in turn. The import used to open one
// level only, so Siyar kept 106 of its 6,162 lines and al-Iṣāba, whose people
// sit four to seven levels down, far fewer (FOUND_ISSUES 221). This opens
// every level.
//
// Breadth-first, a level at a time. Each level's branches are fetched
// together, at the crawl's pace (`RateLimiter`, three in flight, four a second
// at most, halving on a 429, a 5xx or a timeout, honouring Retry-After),
// and then appended in the order the level listed them, each node taking
// `order = toc.length`. So a book's nodes are numbered the same however the
// answers arrive, and a book whose contents open one level deep is numbered
// exactly as the one-level expansion numbered it (its stored ids are
// `${bookId}:toc${order}`, so such a book's ids do not move; a book stored
// with another numbering is mapped by title path instead, the plan's
// Design 5).
// Depth-first was rejected: it would renumber everything after the first
// nested branch of such a book.
//
// Measured on the owner's PC (docs/plans/reference-works.md, the audit):
// Usd al-Ghāba ≈379 branches, Siyar ≈109, al-Iṣāba ≈1,376.

/** How far the contents have been read: branches answered, of those found so far. */
export interface ContentsProgress {
  done: number;
  found: number;
}

export interface ExpandedContents {
  toc: ParsedTocNode[];
  /** Branches that still failed after their retries; their lines are missing. */
  failed: number;
}

export interface ExpandOptions {
  onProgress?: (progress: ContentsProgress) => void;
  /** Cancel: the expansion stops and rejects with an AbortError. */
  signal?: AbortSignal;
  pace?: PaceSettings;
  clock?: PaceClock;
  requestTimeoutMs?: number;
}

/** A GET for the import: `getForImport` in the app, `getForContents` in build-catalog, a fake server in check V. */
export type ContentsGet = (url: string, options?: HttpRequestOptions) => Promise<HttpResponse>;

/** Tries per branch: the first and two retries, as the crawl gives a page. */
const ATTEMPTS = 3;

function aborted(): DOMException {
  return new DOMException('Reading the contents was cancelled.', 'AbortError');
}

export async function expandContents(
  get: ContentsGet,
  shamelaId: number,
  landing: { toc: ParsedTocNode[]; collapsedBranches: CollapsedBranch[] },
  options: ExpandOptions = {},
): Promise<ExpandedContents> {
  const { onProgress, signal } = options;
  const clock = options.clock ?? realClock;
  const timeoutMs = options.requestTimeoutMs ?? 30_000;
  const limiter = new RateLimiter(options.pace ?? SHAMELA_PACE, clock);

  const toc = [...landing.toc];
  const byKey = new Map(toc.map((node) => [node.key, node]));
  let level = landing.collapsedBranches;
  let found = level.length;
  let done = 0;
  let failed = 0;
  onProgress?.({ done, found });

  // Stops every branch still waiting or on the wire: the caller's Cancel, or
  // a branch that gave up on a network error. Without it the rest of a level
  // (hundreds of branches in al-Iṣāba) kept asking Shamela after the read had
  // already failed, unseen, and beside the next look-up's own limiter (the
  // review of step 2).
  const stop = new AbortController();
  const live = signal ? AbortSignal.any([signal, stop.signal]) : stop.signal;

  /** One branch's HTML, or null when it could not be read. */
  const fetchBranch = async (branch: CollapsedBranch): Promise<string | null> => {
    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
      if (attempt > 1) await clock.sleep(1000 * 2 ** (attempt - 2), live);
      if (live.aborted) throw aborted();
      const ticket = await limiter.acquire(live);
      if (!ticket) throw aborted();
      const timeout = AbortSignal.timeout(timeoutMs);
      let response: HttpResponse;
      try {
        response = await get(tocChildrenUrl(shamelaId, branch.titleId), {
          signal: AbortSignal.any([live, timeout]),
        });
      } catch (error) {
        if (live.aborted) {
          limiter.release(ticket, { kind: 'neutral' });
          throw aborted();
        }
        const timedOut = timeout.aborted;
        limiter.release(ticket, timedOut ? { kind: 'throttled', retryAfterMs: null } : { kind: 'neutral' });
        // No answer at all: retried like a timeout, as the crawler retries a
        // page, so one Wi-Fi blip minutes into al-Iṣāba does not lose the
        // read. Still failing on the last try means offline or refused (a
        // build without the proxy says so in the import's words): the whole
        // read fails with that error, and every other branch stops.
        if (!timedOut && attempt === ATTEMPTS) {
          stop.abort();
          throw error;
        }
        continue;
      }
      if (response.status === 429 || response.status >= 500) {
        limiter.release(ticket, {
          kind: 'throttled',
          retryAfterMs: retryAfterMs(response.headers?.['retry-after'], clock.now()),
        });
        continue;
      }
      limiter.release(ticket, { kind: 'clean' });
      // Any other answer (a 404 for a branch that is gone) will not change on a retry.
      return response.ok ? response.body : null;
    }
    return null;
  };

  while (level.length > 0) {
    let answers: (string | null)[];
    try {
      answers = await Promise.all(
        level.map(async (branch) => {
          const html = await fetchBranch(branch);
          done++;
          onProgress?.({ done, found });
          return html;
        }),
      );
    } catch (error) {
      // The first branch to throw decides the error; the rest are stopped.
      stop.abort();
      throw signal?.aborted ? aborted() : error;
    }
    if (live.aborted) throw aborted();

    const next: CollapsedBranch[] = [];
    level.forEach((branch, index) => {
      const html = answers[index];
      const parent = byKey.get(branch.parentKey);
      if (html === null || !parent) {
        if (html === null) failed++;
        return;
      }
      const parsed = parseTocBranch(html, shamelaId, parent.key, parent.depth, toc.length);
      for (const node of parsed.toc) {
        toc.push(node);
        byKey.set(node.key, node);
      }
      next.push(...parsed.collapsedBranches);
    });
    found += next.length;
    if (next.length > 0) onProgress?.({ done, found });
    level = next;
  }

  return { toc, failed };
}
