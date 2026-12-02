/**
 * Ḥāshiya proxy — the one piece of server the deployed app needs.
 *
 * ---------------------------------------------------------------------------
 * What this is for
 *
 * `npm run dev` runs a server, so Vite can forward /shamela/... to shamela.ws
 * from Node, where the same-origin policy does not apply. GitHub Pages is a
 * file host: there is no process there to forward anything, and shamela.ws
 * sends no Access-Control-Allow-Origin, so a direct fetch from the page is
 * fetched and then withheld from the script by the browser.
 *
 * This Worker is that missing forwarder. Its path prefixes are deliberately
 * identical to the ones in vite.config.ts, so the client mapping in
 * WebHttpClient.ts is the same table in both environments — only the host in
 * front of the prefix changes.
 *
 * ---------------------------------------------------------------------------
 * What it deliberately does NOT do
 *
 * - It never logs. Not the URL, not a header, not a query. A `console.log` here
 *   would end up in `wrangler tail` and in the Cloudflare dashboard, and the
 *   sunnah.com route (if you enable it) carries an API key.
 * - It forwards no credentials of its own and copies no Cookie or Authorization
 *   header from the caller. The outbound header set is built from scratch below
 *   rather than cloned, so nothing can leak through by omission.
 * - It proxies GET only, with two exceptions: the tablet-transfer relay at
 *   /transfer/, which stores encrypted pieces for an hour (see
 *   handleTransfer), and Shamela's MCP server at /shamela-mcp, which speaks
 *   JSON-RPC over POST and takes nothing else (see its ROUTES entry).
 * - It does not pass itself off as a browser where it has not been invited:
 *   the turath.io route names the app in its User-Agent (see HASHIYA_UA).
 * - It answers only for the hosts named in ROUTES. An open forwarder with
 *   your Cloudflare quota behind it and your Worker URL published in a public
 *   repository is a bad combination; the allowlist is what keeps this a
 *   Ḥāshiya proxy rather than a proxy.
 * ---------------------------------------------------------------------------
 */

/**
 * Shamela serves a lighter page to unrecognised agents, and dorar.net refuses
 * them outright with a 403. Both were checked against the live services; this
 * is the same string vite.config.ts sends for the same reason.
 */
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

/**
 * The opposite of BROWSER_UA, on purpose: turath.io is reached without its
 * maker's say-so (its route below), so every request says plainly which app
 * sends it and where its code is, and turath can see it and refuse it. The
 * same string as vite.config.ts sends for the dev server.
 */
const HASHIYA_UA = 'Hashiya/1.0 (Arabic study app; +https://github.com/khacha329/Torjuman)';

/**
 * `send`    headers this Worker adds on the way out.
 * `forward` headers copied from the caller, lowercase. Keep this list as short
 *           as it can possibly be — anything on it travels through Cloudflare.
 * `methods` what the route forwards; GET when absent.
 * `expose`  upstream response headers passed back to the page, besides
 *           Content-Type (and listed in Access-Control-Expose-Headers, or the
 *           page could not read them).
 */
const ROUTES = [
  {
    // Shamela's hosted MCP server, for Explain (src/retrieval/library/
    // shamelaMcp.ts). The one forwarding route that takes POST: MCP is
    // JSON-RPC in a POST body. Measured by the source spike (2026-11-30):
    // the server refuses any request carrying an Origin header with 403
    // "Invalid Origin header", which is MCP's DNS-rebinding guard, so a
    // browser cannot call it directly at all. The outbound headers below are
    // built from scratch, as everywhere in this file, so the browser's Origin
    // never reaches it. It answered statelessly (no Mcp-Session-Id was ever
    // issued), but the header is forwarded and exposed so that a server that
    // starts issuing one keeps working. Its terms (shamela.ws/page/terms,
    // 2026-09-19) allow research use and forbid bypassing rate limits; the
    // app retries a limited request once and then stops.
    prefix: '/shamela-mcp',
    origin: 'https://mcp.shamela.ws',
    send: {},
    forward: ['content-type', 'mcp-protocol-version', 'mcp-session-id'],
    methods: ['POST'],
    // Retry-After too: it is how a limit says how long to wait, and the app
    // waits that long (or, past its cap, does not retry at all). Rebuilt
    // headers would drop it, and a page cannot read it unless it is exposed.
    expose: ['Mcp-Session-Id', 'Retry-After'],
  },
  {
    // turath.io's search API, for Explain (src/retrieval/library/turath.ts):
    // search, open a page, a book's printed-page index. Its CORS answers only
    // https://app.turath.io and it publishes no terms (source spike,
    // 2026-11-30), so this route goes against a choice its maker made. The
    // owner decided to use it anyway, small and politely, and to stop if
    // turath objects or blocks this Worker (DECISIONS, "Explain with
    // turath"). Hence GET only, nothing of the caller's but Accept and
    // Accept-Language (no Cookie, no Origin: the outbound headers are built
    // from scratch, as everywhere here), and a User-Agent naming the app.
    // The app keeps to two requests a second and retries a 429 or 5xx once.
    prefix: '/turath-api',
    origin: 'https://api.turath.io',
    send: { 'User-Agent': HASHIYA_UA },
    forward: [],
    // How long a limit asks the app to wait; unreadable from the page unless exposed.
    expose: ['Retry-After'],
  },
  {
    prefix: '/shamela',
    origin: 'https://shamela.ws',
    send: { 'User-Agent': BROWSER_UA },
    forward: [],
    // The crawl's rate limiter holds every request until a 429's Retry-After
    // has passed (src/ingest/rateLimiter.ts); the page cannot read it unless
    // it is exposed.
    expose: ['Retry-After'],
  },
  {
    prefix: '/dorar',
    origin: 'https://dorar.net',
    send: { 'User-Agent': BROWSER_UA, Referer: 'https://dorar.net/' },
    forward: [],
  },
  {
    prefix: '/quran-api',
    origin: 'https://api.quran.com',
    send: {},
    forward: [],
  },

  // ---------------------------------------------------------------------
  // sunnah.com is commented out ON PURPOSE. Uncomment only if you accept
  // the trade-off described here.
  //
  // api.sunnah.com authenticates with an X-API-Key header, so enabling this
  // route means your sunnah.com key travels through this Worker on its way to
  // sunnah.com. The standing rule for this project is that a key goes nowhere
  // but its own provider's endpoint, and this Worker — even though the account
  // is yours — is a hop in between.
  //
  // Nothing breaks while it stays off. A hadith with no retrieved translation
  // already renders as Arabic plus an explicit note, which is the correct
  // output; it is never machine-translated. Turn it on only if you decide the
  // extra hop is acceptable, and know that this file never logs headers.
  // ---------------------------------------------------------------------
  // {
  //   prefix: '/sunnah',
  //   origin: 'https://api.sunnah.com',
  //   send: {},
  //   forward: ['x-api-key'],
  // },
]
  // Longest prefix first, so a future '/quran-api-v2' could never be swallowed
  // by '/quran-api'.
  .sort((a, b) => b.prefix.length - a.prefix.length);

/** Client headers that are always safe to pass along. */
const ALWAYS_FORWARD = ['accept', 'accept-language'];

/** Upstreams occasionally hang. Fail with a readable message instead. */
const UPSTREAM_TIMEOUT_MS = 25_000;

/**
 * The largest POST body forwarded. An MCP tool call from the app is a few
 * hundred bytes (the spike's largest request was under 1 KB); the cap keeps
 * this route from carrying anything else.
 */
const MAX_POST_BYTES = 64 * 1024;

export default {
  async fetch(request, env) {
    const requestOrigin = request.headers.get('Origin');
    const allow = allowedOrigin(requestOrigin, env);

    // Error responses always carry CORS headers, even when the origin is
    // rejected. Otherwise a misconfigured ALLOWED_ORIGINS surfaces in the
    // browser as an opaque "CORS error" with the explanation sitting in a body
    // the page is not permitted to read — which is exactly the kind of
    // misleading failure this proxy exists to avoid. The bodies are fixed
    // strings and disclose nothing.
    const echo = requestOrigin ?? '*';

    // The tablet-transfer relay has its own methods and its own storage, and
    // is handled entirely apart from the forwarding below. See handleTransfer.
    if (new URL(request.url).pathname.startsWith('/transfer/')) {
      return handleTransfer(request, env, allow, echo);
    }

    if (request.method === 'OPTIONS') {
      return allow ? preflight(allow) : fail(403, originRejected(requestOrigin), echo);
    }

    if (request.method !== 'GET' && request.method !== 'POST') {
      return fail(405, 'This proxy forwards GET requests, and POST on /shamela-mcp only.', echo);
    }

    if (!allow) {
      return fail(403, originRejected(requestOrigin), echo);
    }

    const url = new URL(request.url);
    const route = ROUTES.find(
      (candidate) =>
        url.pathname === candidate.prefix || url.pathname.startsWith(`${candidate.prefix}/`),
    );

    if (!route) {
      return fail(
        404,
        `No route for ${url.pathname}. This proxy serves only: ` +
          `${ROUTES.map((r) => r.prefix).join(', ')}.`,
        echo,
      );
    }

    const methods = route.methods ?? ['GET'];
    if (!methods.includes(request.method)) {
      return fail(405, `${route.prefix} forwards ${methods.join(' and ')} only.`, echo);
    }

    // A POST body is read whole, after its declared length is checked, and
    // re-checked once read: a body with no Content-Length (chunked) is
    // measured rather than trusted.
    let body;
    if (request.method === 'POST') {
      const declared = Number(request.headers.get('Content-Length') ?? 0);
      if (declared > MAX_POST_BYTES) return fail(413, 'That request body is too large.', echo);
      body = await request.text();
      if (new TextEncoder().encode(body).length > MAX_POST_BYTES) {
        return fail(413, 'That request body is too large.', echo);
      }
    }

    // pathname is already percent-encoded, and search is taken verbatim, so an
    // Arabic search term survives the hop unchanged. Do not re-encode either.
    const target = route.origin + url.pathname.slice(route.prefix.length) + url.search;

    // Built from scratch, never cloned from the incoming request: a Cookie or
    // Authorization header cannot reach the upstream by accident.
    const outbound = new Headers(route.send);
    for (const name of [...ALWAYS_FORWARD, ...route.forward]) {
      const value = request.headers.get(name);
      if (value) outbound.set(name, value);
    }

    let upstream;
    try {
      upstream = await fetch(target, {
        method: request.method,
        headers: outbound,
        body,
        redirect: 'follow',
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
    } catch (caught) {
      const reason = caught instanceof Error ? caught.message : String(caught);
      return fail(502, `Could not reach ${route.origin}: ${reason}`, echo);
    }

    // A fresh header set again, for the same reason: no Set-Cookie, no upstream
    // caching directives that would confuse the service worker.
    const headers = new Headers();
    const contentType = upstream.headers.get('Content-Type');
    if (contentType) headers.set('Content-Type', contentType);
    for (const name of route.expose ?? []) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    if (route.expose?.length) headers.set('Access-Control-Expose-Headers', route.expose.join(', '));
    headers.set('Access-Control-Allow-Origin', allow);
    headers.set('Vary', 'Origin');

    // Streamed rather than buffered, so a large book page does not sit in
    // Worker memory in full.
    return new Response(upstream.body, { status: upstream.status, headers });
  },
};

// ---------------------------------------------------------------------------
// Tablet transfer relay
//
// Moving a whole tablet to another goes through a file, and in WebView-based
// browsers (DuckDuckGo on Android) a large file cannot be saved at all: the
// download manager cannot read the page's blob, and a data: link the size of a
// library crashes the tab. So the app can instead upload the transfer here in
// pieces and the other tablet fetch them back — plain fetch() both ways, which
// those browsers handle fine.
//
// The one place this Worker stores anything, and the only routes that accept
// anything but GET. What it stores is ciphertext: each piece is AES-GCM
// encrypted in the browser under a key derived from the code the user types
// on the other tablet, and that code never reaches this Worker — the storage
// id is a hash of it. So this Worker, and the Cloudflare account behind it,
// hold opaque bytes that expire within the hour whether or not anyone collects
// them. Nothing is logged, as everywhere else in this file.
//
// Needs a KV namespace bound as TRANSFERS (proxy/README.md). Without one, these
// routes say so and everything else works as before.
// ---------------------------------------------------------------------------

/** `/transfer/<32 hex>` to delete, `/transfer/<32 hex>/<manifest|n>` to store or read. */
const TRANSFER_PATH = /^\/transfer\/([0-9a-f]{32})(?:\/(manifest|\d{1,3}))?$/;
/** Kept an hour, collected or not. */
const TRANSFER_TTL_SECONDS = 60 * 60;
/** The app sends 8 MiB pieces; the margin covers the IV and the GCM tag. */
const TRANSFER_MAX_PART_BYTES = 9 * 1024 * 1024;
/** About 1 GB in all — the free KV tier's whole storage allowance. */
const TRANSFER_MAX_PARTS = 120;

async function handleTransfer(request, env, allow, echo) {
  if (request.method === 'OPTIONS') {
    return allow ? transferPreflight(allow) : fail(403, originRejected(request.headers.get('Origin')), echo);
  }
  if (!allow) return fail(403, originRejected(request.headers.get('Origin')), echo);
  if (!env.TRANSFERS) {
    return fail(
      501,
      'Tablet transfer is not set up on this proxy: it needs a KV namespace bound as TRANSFERS. See proxy/README.md.',
      allow,
    );
  }

  const match = TRANSFER_PATH.exec(new URL(request.url).pathname);
  if (!match) return fail(404, 'Not a transfer path.', allow);
  const [, id, part] = match;
  if (part !== undefined && part !== 'manifest' && Number(part) >= TRANSFER_MAX_PARTS) {
    return fail(413, `A transfer can have at most ${TRANSFER_MAX_PARTS} pieces.`, allow);
  }

  if (request.method === 'DELETE' && part === undefined) {
    const listed = await env.TRANSFERS.list({ prefix: `${id}/` });
    await Promise.all(listed.keys.map((entry) => env.TRANSFERS.delete(entry.name)));
    return transferDone(allow);
  }

  if (part === undefined) return fail(405, 'Use PUT or GET on a piece, or DELETE on the transfer.', allow);

  if (request.method === 'PUT') {
    const length = Number(request.headers.get('Content-Length'));
    if (!length) return fail(411, 'A piece must say how long it is.', allow);
    if (length > TRANSFER_MAX_PART_BYTES) return fail(413, 'That piece is too large.', allow);
    // Streamed straight into KV rather than read into the Worker: an 8 MB
    // body copied in JavaScript would use up the free tier's CPU allowance.
    await env.TRANSFERS.put(`${id}/${part}`, request.body, {
      expirationTtl: TRANSFER_TTL_SECONDS,
    });
    return transferDone(allow);
  }

  if (request.method === 'GET') {
    const value = await env.TRANSFERS.get(`${id}/${part}`, { type: 'stream' });
    if (value === null) {
      return fail(
        404,
        'No transfer with that code. Check it — or it may have expired: a transfer is kept for an hour.',
        allow,
      );
    }
    return new Response(value, {
      headers: {
        'Content-Type': 'application/octet-stream',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': allow,
        Vary: 'Origin',
      },
    });
  }

  return fail(405, 'Use PUT, GET or DELETE.', allow);
}

function transferPreflight(allow) {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': allow,
      'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    },
  });
}

function transferDone(allow) {
  return new Response(null, {
    status: 204,
    headers: { 'Access-Control-Allow-Origin': allow, Vary: 'Origin' },
  });
}

/**
 * The value for Access-Control-Allow-Origin, or null to refuse.
 *
 * With ALLOWED_ORIGINS unset this answers anyone, which is convenient for the
 * first deploy and is not where you want to leave it: the Worker URL is baked
 * into a public build. With it set, a request must carry a matching Origin —
 * which a browser always sends cross-origin, and curl does not.
 *
 * The matched origin is echoed rather than '*' so that credentials-mode
 * requests behave, and Vary: Origin is set at the call site so a shared cache
 * cannot serve one site's answer to another.
 */
function allowedOrigin(requestOrigin, env) {
  const configured = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((entry) => entry.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  if (configured.length === 0) return requestOrigin ?? '*';
  if (!requestOrigin) return null;
  return configured.includes(requestOrigin) ? requestOrigin : null;
}

function originRejected(requestOrigin) {
  return (
    `Origin ${requestOrigin ?? '(none sent)'} is not in this proxy's ALLOWED_ORIGINS. ` +
    `Set that variable to the origin the app is served from — for a GitHub Pages ` +
    `project site that is https://<user>.github.io, with no repository path.`
  );
}

function preflight(allow) {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': allow,
      // POST for /shamela-mcp alone; the route check above refuses it
      // everywhere else.
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      // Only what a route actually forwards, plus the two standard ones.
      'Access-Control-Allow-Headers':
        'Accept, Accept-Language, X-API-Key, Content-Type, MCP-Protocol-Version, Mcp-Session-Id',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    },
  });
}

function fail(status, message, allow) {
  return new Response(JSON.stringify({ error: message }, null, 2), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': allow,
      Vary: 'Origin',
    },
  });
}
