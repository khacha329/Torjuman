// The single seam through which the app reaches shamela.ws and the retrieval
// APIs. Nothing outside src/platform/http calls fetch() against those hosts.
//
// Web phase:    WebHttpClient rewrites shamela.ws URLs onto the Vite dev-server
//               proxy path, because shamela.ws sends no CORS headers.
// Capacitor:    a NativeHttpClient using @capacitor/http talks to shamela.ws
//               directly — native HTTP is not subject to CORS — and the proxy
//               goes away. Only this directory changes.

export interface HttpResponse {
  status: number;
  ok: boolean;
  body: string;
  /**
   * The response's headers, lowercase. Read by turath.io's source for a
   * limit's Retry-After (retrieval/library/turath.ts); optional so a
   * scripted client in the checks may leave it out.
   */
  headers?: Record<string, string>;
}

export interface HttpRequestOptions {
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

export interface HttpClient {
  get(url: string, options?: HttpRequestOptions): Promise<HttpResponse>;
  /**
   * A POST with a string body. Added for Shamela's MCP server
   * (retrieval/library/shamelaMcp.ts), which speaks JSON-RPC over POST and is
   * the one upstream that needs it; every other caller only reads. The
   * response's headers are returned too, since an MCP server may hand back a
   * session id in one.
   */
  post(url: string, body: string, options?: HttpRequestOptions): Promise<HttpResponse & { headers: Record<string, string> }>;
  /**
   * A HEAD: whether something is there, without its body. Added for the fast
   * import, which asks whether turath.io has a book's file (6.8 MB for 9260)
   * before offering it (ingest/turathImport.ts `turathHasBook`, asked by
   * the Add book screen). `body` is ''.
   */
  head(url: string, options?: HttpRequestOptions): Promise<HttpResponse>;
}

export class HttpError extends Error {
  readonly status: number;
  readonly url: string;

  constructor(message: string, status: number, url: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.url = url;
  }
}

/**
 * Whether `error` is WebHttpClient's ProxyUnavailableError: a host that needs
 * the proxy, asked for in a build made without one. Told by name, so a caller
 * holding only this interface need not import the web client (a native client
 * never throws it), as Shamela's MCP source and turath.io's already told it.
 * The error's message names the host and the reason only; each caller that
 * shows it says what that means for its own request (FOUND_ISSUES 147).
 */
export function isProxyUnavailable(error: unknown): error is Error & { origin: string } {
  return error instanceof Error && error.name === 'ProxyUnavailableError';
}
