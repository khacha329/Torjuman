# The proxy

`npm run dev` runs a server, so Vite forwards `/shamela/…` to shamela.ws from
Node, where the same-origin policy does not apply. GitHub Pages is a file host:
there is no process there to forward anything, and shamela.ws sends no
`Access-Control-Allow-Origin`, so the browser fetches the page and then refuses
to let the script read it.

`worker.js` is that missing forwarder, deployed to Cloudflare Workers. With it,
importing works on the tablet. Without it, importing is a desktop operation and
books reach the tablet through **Settings → Library transfer**, which is what
that feature is for. Both are supported; nothing else in the app depends on
this.

Free tier is 100,000 requests a day and needs no card. A book import is roughly
one request per page fetched.

---

## Deploy it

The Worker's whole configuration is `proxy/wrangler.toml`: production at the
top level (`hashiya-proxy`) and a staging copy under `[env.staging]`
(`hashiya-proxy-staging`). Deploy it with the npm scripts, from the
repository root, never with a bare `wrangler deploy`: `staging/wrangler.toml`
is the staging *site*, a different Worker, and a bare deploy reads whichever
config the current folder holds. The scripts always pass
`--config proxy/wrangler.toml` and the environment.

| Command | What it deploys |
| --- | --- |
| `npm run proxy:stage` | `hashiya-proxy-staging`, at `https://hashiya-proxy-staging.khacha329.workers.dev` |
| `npm run proxy:deploy` | `hashiya-proxy`, production. Prints the target and asks you to type its name first; refuses without a terminal |
| `npm run stage` | the staging site, built against the **staging** proxy (`--production-proxy` to build against production) |

**1. Install wrangler and log in.**

```bash
npm install --global wrangler
wrangler login
```

That opens a browser to authorise. If you have no Cloudflare account it offers
to make one.

**2. Check `ALLOWED_ORIGINS` in `proxy/wrangler.toml`.**

Production's lists `https://khacha329.github.io`, the staging site under both
spellings of the workers.dev subdomain, and two localhost ports; staging's
lists the staging site and the dev server on port 5183 as both `localhost`
and `127.0.0.1`, for a relay run on the tablet over `adb reverse` (the
comment above it says why). It is not a secret, so it lives in `[vars]`, and
`keep_vars = true` means a deploy never deletes a variable set by hand in the
dashboard. An origin is scheme + host with **no path** — the site lives at
`https://khacha329.github.io/Torjuman/`, but its origin is just the host
part. Getting this wrong is the most likely cause of a 403 from the Worker.

**3. Deploy, staging first.**

```bash
npm run proxy:stage
npm run proxy:deploy
```

Each prints its URL, of the form
`https://<name>.<your-subdomain>.workers.dev` (this account's subdomain is
`khacha329`). Copy production's.

**4. Check it before wiring it in.**

```powershell
.\check.ps1 -WorkerUrl https://hashiya-proxy.<your-subdomain>.workers.dev
```

This step matters, and `npm run verify` cannot do it for you: that checks the
Worker's own logic against a stubbed upstream, but not whether the real services
answer *Cloudflare*. shamela.ws and dorar.net both treat unfamiliar clients
differently and dorar 403s aggressively, so a perfectly correct Worker can still
be refused. Better to learn that here than from a failed import on the tablet.

Note that a nonexistent book id still returns **200 with a generic page**, so
"Arabic HTML came back" is not on its own evidence that anything works — the
script looks for a book-page marker instead. Real ids to hand: 9260, 21812,
1673, 1711, 11244, 12145, 147927.

**5. Tell the build about it.**

On GitHub: **Settings → Secrets and variables → Actions → Variables → New
repository variable**.

- Name: `PROXY_URL`
- Value: the URL from step 3, no trailing slash

A *variable*, not a secret. It is a public URL that ends up in the built
JavaScript regardless, and marking it secret would only mean Actions redacts it
from the logs of whoever is debugging it later.

**6. Re-run the deploy workflow.** Actions → Deploy to GitHub Pages → Run
workflow. The amber "importing is not available" notice on the Import and
Catalog screens disappears when the build picked the variable up — that notice
is the indicator, so if it is still there, `PROXY_URL` did not arrive.

---

## What it will and will not do

It forwards **GET only** (the tablet-transfer relay below is the one route
that stores anything), to **six hosts only** (shamela.ws, dorar.net,
api.quran.com, mcp.shamela.ws, api.turath.io, and api.sunnah.com if you
enable it). `/turath-api` is turath.io's search API for Sources, used
without its maker's say-so (its CORS answers only its own app): it forwards
GET, sends a User-Agent naming this app and its repository, and exposes
`Retry-After`; if turath objects or blocks the Worker, Sources stops using
it (DECISIONS, "Explain with turath"). The one
exception to GET is `/shamela-mcp`, Shamela's MCP server for Sources, which
speaks JSON-RPC over POST: that route takes POST only, a body of at most
64 KB, forwards `Content-Type`, `MCP-Protocol-Version` and `Mcp-Session-Id`,
and never the page's `Origin` (the server refuses any request that carries
one). Redeploy the Worker for Sources to reach Shamela from the tablet. The allowlist is the point:
the Worker URL is inside a public build, so anyone can read it, and an open
forwarder backed by your quota is not a thing to publish.

`ALLOWED_ORIGINS` stops another *website* from using it. It is not a defence
against curl — an `Origin` header is trivially set by hand — so the host
allowlist is what actually bounds the damage. If the request count ever looks
wrong, Cloudflare's dashboard has per-Worker rate limiting.

**It never logs.** No URL, no header, no query. `[observability] enabled =
false` in `wrangler.toml` for the same reason. Turn it on deliberately while
debugging and off again after.

### sunnah.com is off by default

The `/sunnah` route is commented out in `worker.js`. `api.sunnah.com`
authenticates with an `X-API-Key` header, so enabling it means your sunnah.com
key travels through this Worker on the way to sunnah.com. The standing rule
here is that a key goes nowhere but its own provider's endpoint, and this
Worker — your account or not — is a hop in between.

Nothing breaks while it stays off: a hadith with no retrieved translation
already renders as Arabic with an explicit note, which is the correct output. It
is never machine-translated. Uncomment the route only if you decide the extra
hop is acceptable.

Your **Anthropic** key never touches this Worker at all. `api.anthropic.com`
sends CORS headers, so the app calls it directly and it is not in the routing
table.

---

## Tablet transfer relay (optional)

**Settings → Move to another tablet → Send through the proxy** uploads the
transfer file here in encrypted 8 MB pieces, and the other tablet fetches them
back with a 16-character code. It exists because WebView-based browsers —
DuckDuckGo on Android — cannot save a large file to Downloads: it comes out
0 bytes, or the tab crashes. Plain `fetch()` works in them, so this route goes
around the download manager entirely.

What this Worker holds is ciphertext. The code is never sent here: the storage
id is a hash of it, and the AES-GCM key is derived from it in the browser.
Pieces expire after **one hour** whether or not they are collected, and the
receiving tablet deletes them as soon as it has restored.

It needs a KV namespace — free tier, no card — and the staging copy has its
own, so staging never touches production's pieces:

```bash
npx wrangler kv namespace create TRANSFERS --config proxy/wrangler.toml
npx wrangler kv namespace create TRANSFERS_STAGING --config proxy/wrangler.toml
```

Each prints an `id`. The `[[kv_namespaces]]` blocks in `proxy/wrangler.toml`
hold this repository's (both bound as `TRANSFERS`, the name `worker.js`
reads); replace them with yours if you deploy your own Worker. Then deploy
again with `npm run proxy:stage` and `npm run proxy:deploy`.

Without the binding, `/transfer/` answers "not set up on this proxy" and
nothing else is affected. A transfer uses one KV write per 8 MB piece; the free tier allows
1,000 writes a day to different keys (1 a second to the same key) and 1 GB of storage per
account and per namespace, so a 100 MB library is 13 writes. (Cloudflare's docs, checked
2026-12-11; this line said "1 GB a day" until then, which was wrong: 1 GB is storage.)

---

## Changing it later

A change to `worker.js` goes to staging first, is tried there, and reaches
production at release:

```bash
npm run proxy:stage      # hashiya-proxy-staging
npm run stage            # the staging site, built against that proxy; try it on the tablet
```

`check.ps1` checks the staging proxy too, with the staging site's origin (the
Pages origin is refused there on purpose: the released app must never lean on
the staging proxy):

```powershell
.\proxy\check.ps1 -WorkerUrl https://hashiya-proxy-staging.khacha329.workers.dev -Origin https://hashiya-staging.khacha329.workers.dev
```

**At release, in this order:**

1. `npm run proxy:deploy` — production gets the Worker the release needs.
2. Check it: `.\proxy\check.ps1 -WorkerUrl https://hashiya-proxy.khacha329.workers.dev`,
   and one request through each route the change touched, with the Pages
   origin.
3. Then push the `v*` tag. A build tagged before its Worker is deployed
   reaches routes that are not there yet.

**Rolling back.** Every deploy is a version, and wrangler puts the previous
one back:

```bash
wrangler rollback --name hashiya-proxy            # production
wrangler rollback --name hashiya-proxy-staging    # staging
```

`wrangler deployments list --name <name>` shows the versions to choose from;
`wrangler rollback <version-id> --name <name>` goes to a particular one.

Other commands, each naming the config:

```bash
wrangler tail --config proxy/wrangler.toml --env staging   # live logs, while debugging — see the note above
wrangler delete --config proxy/wrangler.toml --env staging # remove the staging copy entirely
```

Deleting the Worker without clearing `PROXY_URL` leaves a build pointing at a
URL that 404s. Clear the variable and re-run the deploy workflow, and the app
returns to saying importing is unavailable, which is at least true.

## Keeping the two proxies in step

The path prefixes are declared in three places and must agree:

| Where | What it is for |
| --- | --- |
| `vite.config.ts` → `server.proxy` | the dev server |
| `proxy/worker.js` → `ROUTES` | the deployed app |
| `src/platform/http/WebHttpClient.ts` → `PROXIED_ORIGINS` | the client, both |

Adding an upstream means adding it to all three. The client table is the one
that decides whether a host is proxy-only (`needsProxy`), which is what turns
importing on and off in the UI.
