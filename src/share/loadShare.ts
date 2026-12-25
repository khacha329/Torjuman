import { SHARE_VERSION, type ShareBundle } from './bundle';
import { InsecureContextError, openShared } from './crypto';
import { isPair, PAIR_VERSION, type PairBundle } from './pairBundle';
import { shareUrls, type ShareRef } from './shareLink';

// Fetching and opening a shared chapter, or a shared matn and its sharḥ.
//
// A visitor arriving on one of these links has no account, no key, no imported
// books and quite possibly no idea what this app is. Every failure therefore
// has to say what went wrong in a sentence they could act on or forward — the
// one outcome that must never happen is a blank page, which is what an
// unhandled rejection in the loader would produce.

export class ShareLoadError extends Error {
  /** Shown under the message, when there is something more concrete to add. */
  readonly detail: string | null;

  constructor(message: string, detail: string | null = null) {
    super(message);
    this.name = 'ShareLoadError';
    this.detail = detail;
  }
}

/**
 * A host to name in a failure message, from a URL that may be relative.
 *
 * `shareUrls` returns absolute URLs and one relative one, and `fetch`
 * accepts both — but `new URL(relative)` with no base throws. That threw while
 * *building the error message* for a share that was not found, inside the try;
 * the catch then called it again and the exception escaped, so every missing
 * share reported "Failed to construct 'URL': Invalid URL" instead of saying it
 * could not be found.
 *
 * Hence a helper that cannot throw. Formatting a diagnostic must never be able
 * to replace the diagnostic.
 */
export function hostOf(url: string): string {
  try {
    return new URL(url, globalThis.location?.href).host || url;
  } catch {
    return url;
  }
}

/** The parts of the environment loading needs, so it can be tested without a network. */
export interface LoadShareOptions {
  /** The proxy to try first; the build's own (PROXY_URL) when absent. */
  proxyBase?: string;
  fetch?: typeof fetch;
}

/**
 * Fetch and open the bundle, trying each candidate URL in turn.
 *
 * Up to three places hold a copy: the proxy, where the tablet publishes; the
 * repository branch, which is current the moment a share is committed; and
 * the deployed build, which is only as new as the last release. They are
 * tried in that order (shareUrls). A 404 is completely normal at the proxy for
 * a share that lives in git, and at the branch for a share published before
 * the URL scheme existed, so it falls through rather than failing.
 *
 * So does a file that arrives and will not open (P3-D3, the owner's answer to
 * Q29): a wrong magic, a failed decryption, an id that does not match. A copy
 * at the proxy that is garbage, whether written with a leaked publishing token
 * or by a bug, must not break a link whose file is safe in the repository.
 * The first file that opens wins, and its version is checked by the caller:
 * a newer format is not a reason to fall back to an older copy. Only when no
 * candidate opens is an error reported: the last open failure if a file
 * arrived at all, since that is the one worth reading, otherwise "could not
 * be found" with every place tried.
 */
async function fetchAndOpen(ref: ShareRef, options: LoadShareOptions): Promise<ShareBundle | PairBundle> {
  const urls = shareUrls(ref.id, options.proxyBase);
  const doFetch = options.fetch ?? fetch;
  const failures: string[] = [];
  let openFailure: Error | null = null;

  for (const url of urls) {
    let bytes: Uint8Array;
    try {
      const response = await doFetch(url, { cache: 'no-cache' });
      if (!response.ok) {
        failures.push(`${response.status} from ${hostOf(url)}`);
        continue;
      }
      bytes = new Uint8Array(await response.arrayBuffer());
    } catch (cause) {
      failures.push(`${hostOf(url)}: ${(cause as Error).message}`);
      continue;
    }
    try {
      return await openShared(bytes, ref.key);
    } catch (cause) {
      // No other copy can open without WebCrypto either: say so at once.
      if (cause instanceof InsecureContextError) throw new ShareLoadError(cause.message);
      openFailure = cause as Error;
    }
  }

  if (openFailure) throw new ShareLoadError(openFailure.message);
  throw new ShareLoadError(
    'This shared chapter could not be found.',
    failures.length > 0
      ? `Tried ${urls.length} location(s) — ${failures.join('; ')}.`
      : null,
  );
}

/**
 * The whole path: fetch, decrypt, decompress, validate, version-check.
 *
 * The version check is last and is deliberately strict. A bundle is a file
 * somebody may open years after it was made, and rendering a format this build
 * only half understands would show them a chapter with pieces silently missing
 * — which, for material somebody is teaching from, is worse than an error.
 */
export async function loadShare(ref: ShareRef, options: LoadShareOptions = {}): Promise<ShareBundle | PairBundle> {
  const bundle = await fetchAndOpen(ref, options);
  if (isPair(bundle)) return bundle;

  if (bundle.version > SHARE_VERSION) {
    throw new ShareLoadError(
      'This link was made by a newer version of the app.',
      `The chapter is in format ${bundle.version}; this build reads up to ${PAIR_VERSION}. Reload the page to pick up the latest version.`,
    );
  }
  if (bundle.version < SHARE_VERSION) {
    throw new ShareLoadError(
      'This link is in a format this build no longer reads.',
      `The chapter is in format ${bundle.version}; this build reads ${SHARE_VERSION}. Ask whoever sent it to publish it again.`,
    );
  }

  return bundle;
}
