import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { fixture, FIXTURE_NAMES } from './scripts/selectionFixture.mjs';

/**
 * The dev server's selection-log sink and fixture route, for the device
 * harness (scripts/verify-device.mjs; docs/plans/selection.md, Design 1 and
 * step P3).
 *
 * DuckDuckGo on the tablet cannot be inspected, so in a dev build the app
 * reports what it did: src/app/devHooks.ts POSTs every selection-log record
 * here, and the harness on the PC reads them back with a GET and asserts on
 * them. The same module seeds the synthetic books from the fixture route.
 *
 * How it stays out of production, and why each line of this is the way it is:
 *
 * - `apply: 'serve'` keeps it out of `vite build` altogether.
 * - `vite preview`, which checks S, R, U and P run against, resolves its
 *   config with command `serve` too, so it does load this plugin. What keeps
 *   the sink out of preview is that preview runs only `configurePreviewServer`
 *   hooks. So `configureServer` must stay this plugin's ONLY hook: no
 *   `configurePreviewServer`, `transform`, `config`, `resolveId` or any other.
 * - `npm run dev` is `vite --host`, so the whole LAN can reach the dev
 *   server. The sink answers loopback only: `adb reverse` arrives on loopback,
 *   and so does the harness's own GET.
 * - No CORS header of any kind: the app calls it from its own origin. Vite's
 *   own dev CORS middleware runs first and allows any localhost origin, so
 *   the sink takes back the headers it added and refuses a request whose
 *   Origin is not the dev server's own: another page on this PC (another dev
 *   server, a local tool) cannot read or write the log.
 * - Records are kept in memory, at most MAX_RECORDS of them, and a request
 *   body is capped at MAX_BODY bytes.
 * - The sink is mounted at the root, `/__hashiya`, ahead of Vite's base
 *   middleware, while devHooks posts to `${BASE_URL}__hashiya/…`. The two
 *   agree only while the dev server's base is `/`, as `npm run dev` has it;
 *   a dev server started with a non-root BASE_PATH would miss the sink.
 *
 * The app side is reached only through `import.meta.env.DEV` in main.tsx, and
 * scripts/check-dev-only.mjs fails `npm run build` (and the client builds of
 * the verify scripts) if this path's prefix or the dev hook's marker reaches
 * `dist/`.
 */
function selectionLogSink(): Plugin {
  const PREFIX = '/__hashiya';
  const MAX_BODY = 64 * 1024;
  const MAX_RECORDS = 20_000;
  const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
  /** One JSON object per record, each given the sink's own sequence number. */
  let lines: string[] = [];
  let seq = 0;
  /**
   * The next seed route for the harness tab to go to, taken once. DuckDuckGo
   * opens every `am start` in a new tab, and a full run of check W opened
   * about fifty, past the counter's 99 and enough that the tab under test was
   * reloaded mid-case. So after the first case the harness leaves the next
   * route here, and the harness tab, polling while it is in front, goes there
   * itself. Only a seed route is taken (SEED_HASH), so this cannot send the
   * tab anywhere else.
   */
  let next: string | null = null;
  const SEED_HASH = /^#\/dev\/seed\/[a-z-]+(\?[A-Za-z0-9=&%._-]*)?$/;

  const send = (res: ServerResponse, status: number, body: string, type = 'text/plain; charset=utf-8') => {
    for (const name of ['Access-Control-Allow-Origin', 'Access-Control-Allow-Credentials', 'Access-Control-Expose-Headers', 'Vary']) {
      res.removeHeader(name);
    }
    res.statusCode = status;
    res.setHeader('Content-Type', type);
    res.setHeader('Cache-Control', 'no-store');
    res.end(body);
  };

  const readBody = (req: IncomingMessage): Promise<string | null> =>
    new Promise((resolve) => {
      const chunks: Buffer[] = [];
      let size = 0;
      let done = false;
      req.on('data', (chunk: Buffer) => {
        if (done) return;
        size += chunk.length;
        if (size > MAX_BODY) {
          done = true;
          resolve(null);
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (!done) resolve(Buffer.concat(chunks).toString('utf8'));
      });
      req.on('error', () => {
        if (!done) resolve(null);
      });
    });

  return {
    name: 'selection-log-sink',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(PREFIX, (req, res) => {
        void (async () => {
          if (!LOOPBACK.has(req.socket.remoteAddress ?? '')) {
            send(res, 403, 'loopback only');
            return;
          }
          // The app's own requests carry its own origin (a POST always has an
          // Origin header); the harness's, from Node, carry none.
          const origin = req.headers.origin;
          if (origin !== undefined && origin !== `http://${req.headers.host}` && origin !== `https://${req.headers.host}`) {
            send(res, 403, 'same origin only');
            return;
          }
          // Mounted at PREFIX, so req.url is the rest of the path.
          const url = new URL(req.url ?? '/', 'http://loopback');

          if (url.pathname === '/selection-log') {
            if (req.method === 'POST') {
              const body = await readBody(req);
              if (body === null) {
                send(res, 413, `a record is at most ${MAX_BODY} bytes`);
                return;
              }
              let record: unknown;
              try {
                record = JSON.parse(body);
              } catch {
                send(res, 400, 'not JSON');
                return;
              }
              if (typeof record !== 'object' || record === null || Array.isArray(record)) {
                send(res, 400, 'a record is one JSON object');
                return;
              }
              seq++;
              lines.push(JSON.stringify({ seq, receivedAt: Date.now(), ...record }));
              if (lines.length > MAX_RECORDS) lines = lines.slice(-MAX_RECORDS);
              send(res, 204, '');
              return;
            }
            if (req.method === 'GET') {
              // ?since=<seq> returns only the records after it, so the harness
              // reads each case's records without clearing between cases.
              const since = Number(url.searchParams.get('since') ?? 0) || 0;
              const body = lines.filter((line) => (JSON.parse(line) as { seq: number }).seq > since);
              send(res, 200, body.length ? `${body.join('\n')}\n` : '', 'application/x-ndjson; charset=utf-8');
              return;
            }
            if (req.method === 'DELETE') {
              lines = [];
              send(res, 204, '');
              return;
            }
            send(res, 405, 'POST, GET or DELETE');
            return;
          }

          if (url.pathname === '/go') {
            if (req.method === 'POST') {
              const body = await readBody(req);
              const hash = body?.trim() ?? '';
              if (!SEED_HASH.test(hash)) {
                send(res, 400, 'a seed route, #/dev/seed/<fixture>?<query>');
                return;
              }
              next = hash;
              send(res, 204, '');
              return;
            }
            if (req.method === 'GET') {
              const hash = next;
              next = null;
              send(res, hash ? 200 : 204, hash ?? '');
              return;
            }
            if (req.method === 'DELETE') {
              next = null;
              send(res, 204, '');
              return;
            }
            send(res, 405, 'POST, GET or DELETE');
            return;
          }

          const named = /^\/fixture\/([a-z-]+)$/.exec(url.pathname);
          if (named && req.method === 'GET') {
            const built = fixture(named[1]);
            if (!built) {
              send(res, 404, `no fixture "${named[1]}"; there is ${FIXTURE_NAMES.join(', ')}`);
              return;
            }
            send(res, 200, JSON.stringify(built), 'application/json; charset=utf-8');
            return;
          }

          send(res, 404, 'not a dev route');
        })();
      });
    },
  };
}

/**
 * The path the app is served from.
 *
 * On GitHub Pages a project site lives at `https://<user>.github.io/<repo>/`,
 * so every asset URL has to carry `/<repo>/` or the page loads and then 404s
 * on its own JavaScript. Rather than hard-coding a repo name that has to be
 * kept in step with whatever the repository is actually called, this reads it
 * from `GITHUB_REPOSITORY` — which Actions always sets to `owner/repo` — and
 * falls back to `/` everywhere else, so `npm run dev` and `npm run preview`
 * are unaffected.
 *
 * `BASE_PATH` overrides both, for a custom domain or a subdirectory host.
 * A user or org site (`<user>.github.io`) is served from the root, so it is
 * detected and left alone.
 */
function resolveBase(): string {
  if (process.env.BASE_PATH) return process.env.BASE_PATH;

  const repo = process.env.GITHUB_REPOSITORY?.split('/')[1];
  if (!repo || repo.endsWith('.github.io')) return '/';
  return `/${repo}/`;
}

const base = resolveBase();

/**
 * Where the refreshable catalog lives.
 *
 * Same reasoning as the base path: derived from `GITHUB_REPOSITORY` rather than
 * hard-coded, so the recommended set can be corrected by editing one file in
 * the repository without shipping a build, and renaming the repo does not break
 * it. Absent locally, where the bundled copy is the only copy.
 *
 * raw.githubusercontent.com sends `access-control-allow-origin: *`, so — unlike
 * shamela.ws — this one is reachable from the deployed PWA with no proxy.
 */
function resolveCatalogUrl(): string {
  if (process.env.VITE_CATALOG_URL) return process.env.VITE_CATALOG_URL;

  const repository = process.env.GITHUB_REPOSITORY;
  if (!repository) return '';

  // Deliberately NOT the tag this build was cut from.
  //
  // Deploys come from tags now, and GITHUB_REF_NAME is therefore "v0.4.0" on a
  // release build. Pointing the catalog at that would freeze it: the whole
  // reason this URL exists is that a wrong Shamela ID can be corrected by
  // editing one file, with no new build — and a tagged ref makes that
  // impossible until the next release. A tag ref falls back to the default
  // branch; anything else (a branch build, a workflow_dispatch) uses itself.
  const ref = process.env.GITHUB_REF_NAME;
  const branch = !ref || /^v\d/.test(ref) ? 'main' : ref;
  return `https://raw.githubusercontent.com/${repository}/${branch}/public/catalog.json`;
}

/**
 * Where published share bundles are read from.
 *
 * Identical reasoning to the catalog above, and the same deliberate choice of
 * the branch over the tag — more sharply here, because a share is the most
 * time-sensitive thing this app publishes. "Here is what we covered in session
 * twelve" is sent the same week; making it wait for a tagged release would turn
 * every share into a deploy. Reading from the branch means publishing one is a
 * single commit, which is exactly what Amendment 18 asks for.
 *
 * Bundles are encrypted and their keys live only in the links, so what sits at
 * this URL is opaque either way. See src/share/crypto.ts.
 */
function resolveShareBaseUrl(): string {
  if (process.env.VITE_SHARE_BASE_URL) return process.env.VITE_SHARE_BASE_URL;

  const repository = process.env.GITHUB_REPOSITORY;
  if (!repository) return '';

  const ref = process.env.GITHUB_REF_NAME;
  const branch = !ref || /^v\d/.test(ref) ? 'main' : ref;
  return `https://raw.githubusercontent.com/${repository}/${branch}/public/shares`;
}

/**
 * The deployed proxy that stands in for the dev server's forwarding.
 *
 * GitHub Pages serves files; it cannot forward a request. shamela.ws, dorar.net
 * and api.sunnah.com all send no CORS headers, so the deployed app can only
 * reach them through something that will. That something is proxy/worker.js on
 * Cloudflare Workers, and this is where its URL enters the build — from a
 * repository *variable* (not a secret: it is a public URL, and pretending
 * otherwise would only hide it from the person maintaining it).
 *
 * Empty when unset, and the app then says importing is unavailable rather than
 * failing at the first fetch. See ProxyUnavailableError.
 *
 * The trailing slash is stripped because the prefixes it is concatenated with
 * already start with one, and `https://…workers.dev//shamela` is a 404.
 */
function resolveProxyUrl(): string {
  const raw = process.env.VITE_PROXY_URL ?? process.env.PROXY_URL ?? '';
  return raw.trim().replace(/\/+$/, '');
}

/**
 * A human-usable version for this build.
 *
 * Deploys are cut from tags now, so on a release build GITHUB_REF_NAME is the
 * tag itself — "v0.4.0" — which is exactly what a tester should quote. Off a
 * tag it falls back to the package version plus the short commit, which is
 * still unambiguous; and locally it says so plainly rather than inventing a
 * version number that does not correspond to anything.
 */
function resolveVersion(): string {
  const ref = process.env.GITHUB_REF_NAME;
  if (ref && /^v\d/.test(ref)) return ref;

  const sha = process.env.GITHUB_SHA?.slice(0, 7);
  const pkg = process.env.npm_package_version ?? '0.0.0';
  return sha ? `${pkg}+${sha}` : `${pkg}-local`;
}

// The Shamela proxy exists only for the web phase.
//
// shamela.ws sends no CORS headers, so a browser fetch() to it fails. Every
// scraper request therefore goes to a same-origin path (/shamela/...) which the
// Vite dev server forwards to https://shamela.ws/... server-side, where CORS
// does not apply.
//
// When the app is packaged with Capacitor, NativeHttpClient talks to shamela.ws
// directly (native HTTP is not subject to CORS) and this proxy is dropped.
export default defineConfig({
  base,
  define: {
    // Read by src/catalog/catalogService.ts. Serialised rather than passed
    // through an .env file so there is one place the deployment identity is
    // derived, next to `base`.
    'import.meta.env.VITE_CATALOG_URL': JSON.stringify(resolveCatalogUrl()),
    // Read by src/share/shareLink.ts.
    'import.meta.env.VITE_SHARE_BASE_URL': JSON.stringify(resolveShareBaseUrl()),
    // Read by src/platform/http/proxyUrl.ts.
    'import.meta.env.VITE_PROXY_URL': JSON.stringify(resolveProxyUrl()),
    // What build is this? Shown in Settings and copied into a bug report, so a
    // tester's "it does X" can be pinned to an actual build rather than to
    // whatever happened to be deployed that week.
    __APP_VERSION__: JSON.stringify(resolveVersion()),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  plugins: [
    react(),
    tailwindcss(),
    // Dev server only; see selectionLogSink above for why it cannot reach a
    // build or the preview server.
    selectionLogSink(),
    // Offline shell.
    //
    // Everything the reader needs is precached: the JS and CSS, the Arabic
    // webfonts, and the bundled muṣḥaf with its translation. Nothing is
    // fetched from a CDN at runtime — a remote font in particular does not fail
    // loudly, it silently falls back to a face that clips harakāt.
    //
    // Note this only takes effect in a production build served over HTTPS (or
    // localhost). Service workers do not register over plain HTTP, which is
    // also why the LAN dev-server address is a development convenience and not
    // the way to run this on the tablet long-term.
    VitePWA({
      // 'prompt', not 'autoUpdate'. autoUpdate calls skipWaiting, activating a
      // new worker while the previous build's page is still running — and that
      // page will 404 on any code-split chunk it has not loaded yet, because
      // the new precache no longer holds its old hashed filename. Waiting until
      // the reader accepts keeps each page on one consistent build.
      // The prompt itself lives in src/app/pwaUpdate.ts.
      registerType: 'prompt',
      // These three must agree with Vite's `base`, and the failure when they
      // do not is quiet: a service worker whose scope does not cover the page
      // registers successfully and then controls nothing, so the app looks
      // installed and simply never works offline, with no error anywhere.
      base,
      scope: base,
      includeAssets: ['fonts/*.woff2', 'quran/*.json'],
      workbox: {
        // The muṣḥaf and its translation are ~2.2 MB together and must be
        // precached, so the default 2 MB per-file cap is lifted.
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        // wasm is on the list because sql.js reads an imported QUL resource.
        // A user who imports a tafsīr on the tablet and then loses the network
        // must not find that the import step itself needed one.
        globPatterns: ['**/*.{js,css,html,woff2,json,svg,png,wasm}'],
        // …but not the ONNX runtime, which is 23 MB and is fetched only when
        // the user chooses to download an on-device translation model. Putting
        // that in the precache would make every cold install pay for a feature
        // most installs never turn on.
        //
        // Nor the bundled QUL resources. Those are fetched once on first boot
        // and copied into IndexedDB, so a precached copy would be a second
        // 3.5 MB of the same data that nothing ever reads again — and would
        // make a resource the user deleted in Settings reappear from cache.
        // See src/qul/seed.ts.
        globIgnores: ['**/ort-wasm*', 'qul/*.json'],
        // A cold launch with no network renders the library, not the browser's
        // error page. Base-prefixed for the same reason as `scope` above.
        navigateFallback: `${base}index.html`,
        cleanupOutdatedCaches: true,
        // Catches a tablet transfer file shared to the installed app; see
        // share_target below. Relative to the service worker, which lives at
        // `base`.
        importScripts: ['share-target.js'],
        // No runtimeCaching rule for the translation model's files. There was
        // one (CacheFirst for huggingface.co into `offline-models`), and it kept
        // a second copy of every weight file beside the one Transformers.js
        // stores itself in `transformers-cache`, doubling the storage for a
        // ~112 MB download. Worse, it answered the library's requests from a
        // worker, so what the page saw was not what the network did. The library
        // already caches and serves its own files, offline included; that is the
        // only copy. See README, "Which ONNX weights actually run".
      },
      manifest: {
        name: 'Ḥāshiya — Shamela Reader',
        short_name: 'Ḥāshiya',
        description:
          'Read Arabic texts from the Shamela library, with on-demand translation and offline reference works.',
        theme_color: '#fbf9f4',
        background_color: '#fbf9f4',
        display: 'standalone',
        orientation: 'any',
        // Relative to the manifest, which is itself served from `base` — so
        // installing from a project page opens the app rather than the user's
        // github.io root.
        id: base,
        scope: base,
        start_url: base,
        // Puts the installed app in Android's share sheet for a tablet transfer
        // file, so one sent by Quick Share or saved from Drive opens straight
        // into the receive screen. Gzip is what the file is; octet-stream is
        // what it often becomes once a sharing app has handled it.
        share_target: {
          action: `${base}receive-transfer`,
          method: 'POST',
          enctype: 'multipart/form-data',
          params: {
            files: [
              {
                name: 'transfer',
                // gzip for a tablet file or a starter pack, JSON for the work
                // backup, which since lane C can be shared here too; the
                // receive screen tells the three apart.
                accept: [
                  'application/gzip',
                  'application/x-gzip',
                  'application/octet-stream',
                  '.gz',
                  'application/json',
                  '.json',
                ],
              },
            ],
          },
        },
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
    }),
  ],
  server: {
    fs: {
      // The dev server serves any file under the project root that this list
      // does not name, and `npm run dev` is `vite --host`: the whole LAN can
      // ask. local-data/ holds what the reproduction harness reads on the
      // owner's PC, keys.json with his real provider keys among it, so
      // without the last entry http://<this PC>:5173/local-data/keys.json
      // answered anyone on the network (FOUND_ISSUES 111; measured with a
      // probe file, by the review of the harness). Setting `deny` replaces
      // Vite's own list rather than adding to it, so the first four entries
      // are that list, as Vite 7.3.6 has it; keep them when Vite is upgraded.
      deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/local-data/**'],
    },
    proxy: {
      // Shamela's hosted MCP server, for Explain. Listed BEFORE '/shamela':
      // Vite takes the first key the path starts with, and '/shamela' would
      // otherwise swallow '/shamela-mcp/' and send it to shamela.ws. The
      // server refuses any request carrying an Origin header with 403 (MCP's
      // DNS-rebinding guard; measured by the source spike), so the browser's
      // Origin and Referer are removed on the way out, as the Worker never
      // forwards them in the first place.
      '/shamela-mcp': {
        target: 'https://mcp.shamela.ws',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/shamela-mcp/, ''),
        configure: (proxy) => {
          proxy.on('proxyReq', (outgoing) => {
            outgoing.removeHeader('origin');
            outgoing.removeHeader('referer');
          });
        },
      },
      // turath.io's search API, for Explain. Used without its maker's say-so
      // (its CORS answers only app.turath.io; DECISIONS, "Explain with
      // turath"), so, as the Worker's route does: the app named in the
      // User-Agent, and the browser's Origin, Referer and Cookie removed.
      '/turath-api': {
        target: 'https://api.turath.io',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/turath-api/, ''),
        headers: { 'User-Agent': 'Hashiya/1.0 (Arabic study app; +https://github.com/khacha329/Torjuman)' },
        configure: (proxy) => {
          proxy.on('proxyReq', (outgoing) => {
            outgoing.removeHeader('origin');
            outgoing.removeHeader('referer');
            outgoing.removeHeader('cookie');
          });
        },
      },
      '/shamela': {
        target: 'https://shamela.ws',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/shamela/, ''),
        headers: {
          // Shamela serves a lighter response to unknown agents; identify as a
          // normal browser so the markup matches what the parser was written
          // against.
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
        },
      },
      // api.sunnah.com does not advertise CORS, so hadith lookups are proxied
      // the same way. quran.com does send CORS headers but is proxied too so
      // that a browser extension or strict privacy setting cannot break it.
      '/sunnah': {
        target: 'https://api.sunnah.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/sunnah/, ''),
      },
      // Deliberately NOT "/quran": that path serves the bundled muṣḥaf from
      // public/quran/, and a proxy there would swallow the static asset and
      // forward it to api.quran.com.
      '/quran-api': {
        target: 'https://api.quran.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/quran-api/, ''),
      },
      // dorar.net answers with JSONP rather than CORS headers, so the body is
      // unreadable from a browser fetch. Proxying it server-side sidesteps that
      // entirely, exactly as it does for Shamela. It also identifies as a
      // browser: the service refuses unknown agents outright.
      '/dorar': {
        target: 'https://dorar.net',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/dorar/, ''),
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
          Referer: 'https://dorar.net/',
        },
      },
    },
  },
});
