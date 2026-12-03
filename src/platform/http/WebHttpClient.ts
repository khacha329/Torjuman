import type { HttpClient, HttpRequestOptions, HttpResponse } from './HttpClient';
import { PROXY_URL } from './proxyUrl';

/**
 * Upstreams rewritten onto proxy paths. The prefixes are declared twice — in
 * vite.config.ts for the dev server, and in proxy/worker.js for the deployed
 * app — and are deliberately identical in both, so this one table serves both
 * environments and only the host in front of the prefix changes. The rest of
 * the app only ever deals in real upstream URLs.
 *
 * shamela.ws sends no CORS headers at all; api.sunnah.com does not advertise
 * them either. `needsProxy` marks a host that cannot be reached from a browser
 * without one. That distinction only starts to matter in a static deployment —
 * see below.
 */
export const PROXIED_ORIGINS: [origin: string, prefix: string, needsProxy: boolean][] = [
  ['https://shamela.ws', '/shamela', true],
  ['https://api.sunnah.com', '/sunnah', true],
  // quran.com does send CORS headers. It is proxied in development so that a
  // browser extension or strict privacy setting cannot break it, but it is the
  // one upstream here that works perfectly well without a proxy.
  // Not "/quran" — that path serves the bundled muṣḥaf from public/quran/.
  ['https://api.quran.com', '/quran-api', false],
  // dorar.net answers with JSONP rather than CORS headers, and 403s anything
  // that does not look like a browser. Proxy-only.
  ['https://dorar.net', '/dorar', true],
  // Shamela's hosted MCP server, for Sources (retrieval/library/shamelaMcp.ts).
  // Proxy-only, and not for CORS alone: it answers any request that carries an
  // Origin header with 403 "Invalid Origin header" (MCP's DNS-rebinding guard,
  // measured by the source spike on the preflight and the POST alike), and a
  // browser always sends one. The dev proxy and the Worker both drop it. A
  // distinct origin from https://shamela.ws, so the '/shamela' entry above
  // never claims it here; vite.config.ts lists '/shamela-mcp' before
  // '/shamela' for the same reason, since its proxy matches by prefix.
  ['https://mcp.shamela.ws', '/shamela-mcp', true],
  // turath.io's search API, for Sources (retrieval/library/turath.ts).
  // Proxy-only: it sends CORS headers to https://app.turath.io alone
  // (measured by the source spike), so a browser elsewhere cannot read it.
  // Its book files on files.turath.io are open to any origin, but Sources
  // does not use them.
  ['https://api.turath.io', '/turath-api', true],
];

/**
 * A host that needs the dev proxy, asked for where there is no dev proxy.
 *
 * ---------------------------------------------------------------------------
 * Why this is an explicit error rather than a failed fetch
 *
 * The proxy paths are declared in vite.config.ts and exist only while the Vite
 * dev server is running. On a static host — GitHub Pages — `/shamela/...` is
 * just a path that is not there, and because the service worker answers
 * navigations with index.html, a request to it can come back as *200 with a
 * page of HTML*. The parser then reports that Shamela returned no content,
 * which sends the reader looking at the parser for a fault that is nowhere near
 * it.
 *
 * So the impossible request is refused with the reason. Importing a book stays
 * a desktop-with-dev-server operation, and books reach the phone through
 * Library transfer, which is what that feature is for.
 *
 * The message says only what was refused and why, not what to do about it:
 * the advice depends on the request. It used to end with the import's advice
 * ("import on a desktop … Library transfer") whatever the request was for, so
 * a ḥadīth grading looked up on dorar.net told the reader about importing
 * books (FOUND_ISSUES 147). Each caller that shows it gives its own wording:
 * the import (ingest/importer.ts `withImportAdvice`) keeps that advice;
 * dorar.net's grading lookup and its Settings test, Shamela's MCP server and
 * turath.io name their own request. `isProxyUnavailable` (HttpClient.ts)
 * tells it apart.
 * ---------------------------------------------------------------------------
 */
export class ProxyUnavailableError extends Error {
  readonly origin: string;

  constructor(origin: string) {
    super(
      `${origin} cannot be reached from this build: it sends no CORS headers, so a ` +
        `browser needs a proxy in front of it (proxy/worker.js), and this build was ` +
        `made without one.`,
    );
    this.name = 'ProxyUnavailableError';
    this.origin = origin;
  }
}

/**
 * The deployed proxy, if this build was given one.
 *
 * Set at build time from the PROXY_URL repository variable (see
 * vite.config.ts), and empty otherwise, which is the honest default: a static
 * host cannot forward a request, so without this the proxy-only upstreams are
 * genuinely unreachable and say so rather than failing obscurely.
 *
 * In development it stays empty regardless — the Vite dev server is already
 * serving these prefixes same-origin, and routing a local request out to
 * Cloudflare and back would only add a network hop and a CORS preflight to
 * every page fetch while scraping a book.
 */
const PROXY_BASE: string = import.meta.env.DEV ? '' : PROXY_URL;

/**
 * Whether the proxy-only upstreams can be reached at all: same-origin paths
 * under the dev server, a deployed Worker otherwise.
 *
 * Read by ImportScreen and CatalogScreen, which say so before the attempt
 * rather than after it fails.
 */
export const PROXY_AVAILABLE = import.meta.env.DEV || PROXY_BASE !== '';

/**
 * Browser HttpClient for the web phase.
 *
 * Under Capacitor this is replaced by a NativeHttpClient that calls the same
 * upstream URLs directly — native HTTP is not subject to CORS — and the dev
 * proxy is dropped.
 */
export class WebHttpClient implements HttpClient {
  async get(url: string, options: HttpRequestOptions = {}): Promise<HttpResponse> {
    const response = await fetch(proxiedTarget(url), {
      method: 'GET',
      signal: options.signal,
      headers: options.headers,
      redirect: 'follow',
    });

    return {
      status: response.status,
      ok: response.ok,
      body: await response.text(),
      headers: headersOf(response),
    };
  }

  async head(url: string, options: HttpRequestOptions = {}): Promise<HttpResponse> {
    const response = await fetch(proxiedTarget(url), {
      method: 'HEAD',
      signal: options.signal,
      headers: options.headers,
      redirect: 'follow',
    });
    return { status: response.status, ok: response.ok, body: '', headers: headersOf(response) };
  }

  async post(
    url: string,
    body: string,
    options: HttpRequestOptions = {},
  ): Promise<HttpResponse & { headers: Record<string, string> }> {
    const response = await fetch(proxiedTarget(url), {
      method: 'POST',
      signal: options.signal,
      headers: options.headers,
      body,
      redirect: 'follow',
    });

    return {
      status: response.status,
      ok: response.ok,
      body: await response.text(),
      headers: headersOf(response),
    };
  }
}

/** A response's headers as a plain object; `Headers` already lowercases the names. */
function headersOf(response: Response): Record<string, string> {
  const headers: Record<string, string> = {};
  response.headers.forEach((value, name) => {
    headers[name] = value;
  });
  return headers;
}

/**
 * The URL a request for `url` is actually sent to: the same-origin dev-proxy
 * path, the deployed Worker's, or `url` itself for a host that needs neither.
 * Shared by GET and POST, so the two can never route one host differently.
 */
function proxiedTarget(url: string): string {
  for (const [origin, prefix, needsProxy] of PROXIED_ORIGINS) {
    if (!url.startsWith(origin)) continue;

    if (import.meta.env.DEV) {
      // Same-origin path; the Vite dev server forwards it.
      return prefix + url.slice(origin.length);
    }
    if (PROXY_BASE) {
      // Same prefix, absolute this time. quran.com goes through it too even
      // though it does not need to, so that one code path is exercised in
      // production rather than two.
      return PROXY_BASE + prefix + url.slice(origin.length);
    }
    if (needsProxy) {
      // Refuse rather than fetch a path that is not there and get index.html
      // back with a 200.
      throw new ProxyUnavailableError(origin);
    }
    return url;
  }
  return url;
}
