# Ḥāshiya (Torjuman) — working rules for Claude

A personal Arabic study app: a React 19 + Vite + TypeScript PWA that reads
Shamela books, translates passages with an LLM into cards, and works offline.
Browser only; IndexedDB is the only store. GitHub Pages, deployed from `v*` tags.
The owner is the only user and developer. The main device is an **Android
tablet** (touch, Chrome or DuckDuckGo, 960×600 and 600×960): a change that
works on a desktop mouse and not on the tablet does not work.

`README.md` is the design record; `docs/STATUS.md` says where every feature
stands; `docs/ARCHITECTURE.md` draws the layers and main flows;
`docs/refactor/` holds the restructure plan.

## Token budget

The owner is on a small plan.

- A plan is at most ~150 lines, with at most 8 questions, each with a
  recommended answer. Ask before writing any plan of more than ~5 steps.
- Run only the checks a change can affect, with output through `tail`
  (`set -o pipefail; npm run verify:reader 2>&1 | tail -n 30`).
- Don't read README whole: `grep -n '^##' README.md`, then read that section.
- Reviewer once per PR, except the sensitive areas below.
  `torjuman-verifier` only when output would be long.

## Commands

| Command | Run when the change can affect |
| --- | --- |
| `npm run typecheck` | any TypeScript |
| `npm run build` | anything that ships (typecheck + bundle) |
| `npm run verify` | `shamela/`, `ingest/`, `lib/`, `components/`, `translation/`, `quran/`, `qul/`, card logic. **Owner's PC only** (gitignored `fixtures/`, `qul/`): in the cloud it fails at once; say so and ask the owner |
| `npm run verify:selection` | touch selection, the reader |
| `npm run verify:reader` | anything scroll-dependent in the reader |
| `npm run verify:translate` | the translate pipeline |
| `npm run verify:requests` | provider requests, retries, errors |
| `npm run verify:storage` | IndexedDB, backups, transfer |
| `npm run verify:library` | the Library's order, pins, folders |
| `npm run verify:sharh` | the Library's Sharh page, the sharḥ's notes in Reading mode, `retrieval/matn*.ts` (~1 min) |
| `npm run verify:catalog-batch` | the catalog's batch import, `catalog/`, the turath road (~1.5 min) |
| `npm run verify:share` | shared chapters, the shared matn and sharḥ, Reading mode's translations, `quran/divisions.ts` |
| `npm run verify:madhhab` | `madhhab/`: which words name a school, the switch |
| `npm run verify:masala` | `masala/`: when a saved masʾala is asked again, what a card is made of, what of it is sent to Gemini |
| `npm run verify:masala-review` | Review, its button in the Library, "Open in the book" and back, "Another question" (~1 min) |
| `npm run verify:masala-reader` | "Save masʾala" in Reading mode: the line, the sheet, delete, Gemini's question (~1 min) |
| `npm run verify:madhhab-reader` | the schools' names in the reader, their switch in the Library menu (~1.5 min) |
| `npm run verify:attributes` | the attributes file, `qul/attributes.ts`, the verse sheet's Attributes tab (~20 s) |
| `npm run verify:terms` | `qul/terms.ts`, `qul/termsFile.ts`, the rail's Term button, the term card and its line under the dictionary (~20 s) |
| `npm run verify:scholars` | `qul/scholars.ts`, `qul/scholarsFile.ts`, the scholar's card at the head of the Biography sheet (~30 s) |
| `npm run verify:markup` | shared UI pieces (~13 min) |
| `npm run verify:contrast` | colours, `index.css`, the theme (the deploy runs it) |
| `npm run layers -- --check` | imports (the deploy runs it) |
| `npm run docs:map` | imports; `-- --check` in the deploy |
| `node scripts/compare-bundles.mjs <a> <b>` | proving a refactor left the JS the same |
| `npm run stage` | owner's PC: try a build on the tablet |
| `npm run proxy:stage` | owner's PC: Worker to staging (or a session the owner tells to) |
| `npm run proxy:deploy` | **the owner only** |

## Skills

Loading these is mandatory, not optional:

- **Before adding or changing an IndexedDB store, load `new-store`.**
- **Before giving tag commands, load `release`.**
- **Before any adb step, load `tablet-testing`.**

For a feature request planned cheaply, use `brief`.

## Never

- **Commit book or third-party data.** The repository is public. No
  `fixtures/`, `qul/`, `glossary-sources/`, share links (`*.link.txt`), book
  text in tests or screenshots beyond what is already committed. A new
  `.gitignore` pattern that names a top-level directory gets a leading slash
  (see the comment at the top of `.gitignore` — `qul/` once excluded
  `src/qul/`); extension patterns like `*.pem` stay unanchored.
- **Let an API key leave `localStorage`.** Keys live only behind
  `services/secrets.ts`. Never in `AppSettings`, a backup, a log, the retrieval
  log, an error message or a URL. The one exception is the whole-tablet
  transfer, and only when its "Include my API keys" box is ticked. The
  share publishing token is an API key under this rule: its storage key
  belongs in `API_KEY_STORAGE_KEYS`, or the transfer carries it every time.
  A shared chapter's decryption key is not; it is content, in the link
  (`types/share.ts`). The second exception is the owner's decision of
  2026-12-12 (`docs/plans/share-updates.md`, Part 4): a shared chapter
  sealed with "Let readers translate with my Gemini key" ticked carries
  that Gemini key inside its encrypted bundle, and nowhere else. The key is
  the one saved as "Gemini key for shared chapters", which is in
  `API_KEY_STORAGE_KEYS`, not the owner's own Gemini key. The same holds for
  a shared matn and sharḥ (`docs/plans/share-matn-sharh.md`, the owner's
  decision of 2026-12-25), published only through the proxy. Never in clear:
  not in the repository, the link or any URL, `shareRecords` (which holds
  only `readerKey: true`), a log, an error message or `share:add`'s output.
  The visitor's app keeps it in memory for the share view only and never
  writes it to their `secrets.ts`, localStorage or IndexedDB. Anyone with
  the link can read it, and git history keeps every sealed copy, so
  withdrawing a share does not take it back: only rotating the key at
  Google does. A share record and its published file together open the
  key, so the work backup and the whole-tablet transfer reach it too.
- **Add a dependency** without the owner's OK. Name it, its size, and why the
  platform cannot do it.
- **Force-push, rebase a pushed branch, amend a pushed commit, or move a tag.**
  Merge `main` into a branch instead.
- **Push a tag or release.** Deploys happen when the owner pushes a `v*` tag
  (this container cannot push tags anyway). Tell the owner the exact commit
  hash to tag.
- **Merge a PR** without the owner's word in this conversation.
- **Delete** a file, store, setting or saved data path without the owner's OK.
- **Change the IndexedDB schema** without bumping `DB_VERSION` and changing
  the `STORES` table that both upgrade branches of `upgradeDatabase`
  (`platform/storage/idbSchema.ts`) read — and, for a change to a store that
  already exists, writing its migration in the upgrade branch. See trap 6.
- **Force a tool call** (`tool_choice: tool` or `any`) on current Claude
  models — they reject it with a 400. See trap 4.
- **Guess model facts.** Model IDs, prices, context windows and output limits
  come from the `claude-api` skill (or the provider's docs), never memory, and
  belong in `src/translation/models.ts` (since Phase 3 no cloud model ID is
  inline elsewhere; the on-device models are listed in
  `translation/offline/OfflineProvider.ts`; the call parameters still inline
  are in FOUND_ISSUES 4 and 11).
- **Skip, weaken or delete a check** to get green.

## Working pattern

- One branch and one PR per change, `claude/<topic>`. The PR lists every
  feature touched and how each was checked; a UI change carries screenshots at
  the tablet sizes.
- A restructure phase starts only after its plan in `docs/refactor/plans/` is
  approved, with the owner's answers recorded in it (`RESTRUCTURE.md`).
- **A refactor commit changes structure only.** A bug found while moving code
  goes to `docs/refactor/FOUND_ISSUES.md` and is left.
- **The project docs move with the code:** a feature added, changed, finished
  or parked moves its row in `docs/STATUS.md`; a changed flow updates its
  diagram in `docs/ARCHITECTURE.md`; changed imports need `npm run docs:map`.
- **Review.** A commit touching any of these gets `torjuman-reviewer` on
  **Opus** (`model: opus`), per commit, before the next step:
  `platform/storage/` (schema, migrations, backups, transfer);
  `services/secrets.ts` or anything key-related; proxy routes
  (`proxy/worker.js`, `WebHttpClient.ts`, the proxy in `vite.config.ts`);
  `segmentSelection` or the scripture invariant (Qurʾān and ḥadīth are never
  machine-translated). Everything else: once per PR, on the branch, on Sonnet.
- Before the PR: the checks the change can affect. Don't merge until every
  review due is in.
- Say what was verified by running, what by reading, and what was not checked
  (above all: what only the tablet can show).
- Specialists (`.claude/agents/`): `torjuman-llm`, `-reader`, `-storage`,
  `-planner`; `-reviewer` and `-verifier` default to Sonnet.

## Layer rules

`docs/refactor/layers.json`, checked by `npm run layers -- --check`; no cycles.
`types` imports nothing; `lib` only `types`; `platform`, `services`,
`components` only `lib` and `types`; domain directories import neither `app`
nor the UI (`components` included); `app` not the UI; top-level `ui` not a
screen folder except `ui/kit` (which imports only `app`'s router, `lib`,
`types`); the translation core not its providers; nothing but the root
imports `main.tsx` or `App.tsx`. Import `ui/kit` as the directory (`../kit`),
not its files. Where things are: README §How it fits together.

## Traps

Each went wrong once. "§" is a README heading.

1. `.gitignore` without a leading slash matches at every level. A new
   top-level `src/` directory goes on the deploy workflow's source-tree list.
2. API keys: see Never. `services/secrets.ts` is the only reader and writer.
3. Public repo: see Never. PR screenshots use the scripts' synthetic books.
4. Claude API: no forced `tool_choice`; use `auto` + an instruction +
   `strict: true` tools (`additionalProperties: false` on every object) + a text
   fallback; model facts in `models.ts`; one client, `anthropicClient`.
   §Structured output.
5. Any change to `cacheKeyFor`'s inputs or join silently drops every cached card.
6. IndexedDB: a schema change bumps `DB_VERSION` (an optional value field in
   existing rows is not one). Skill `new-store`.
7. The page scrolls, not a box; `TYPE_CHROME` must match block CSS margins.
   Selection ends are pinned and its text comes from stored blocks, not the
   DOM. Run `verify:selection` and `verify:reader`. §The page scrolls.
8. DuckDuckGo's WebView: `blob:` downloads are 0 B, big `data:` links crash,
   Web Share refuses gzip: save files through `lib/saveFile.ts`. §Moving a
   whole tablet.
9. Plain-HTTP LAN dev has no `crypto.subtle`/`randomUUID`: use `lib/hash.ts`,
   `lib/id.ts`.
10. PWA: keep `registerType: 'prompt'`; `public/share-target.js` comes in by workbox
    `importScripts`; the base path is from `GITHUB_REPOSITORY`.
11. Proxy routes live in three places that must agree: `WebHttpClient.ts`
    (`PROXIED_ORIGINS`), `vite.config.ts`, `proxy/worker.js` (`ROUTES`).
    The Worker's own routes, `/transfer/` and `/shares/`, are in none of the
    three: worker.js handles them before its forwarding table. proxy/README.md.
12. Pages deploys sometimes sit "queued": the owner force-cancels and re-runs.

## Style

- Comments explain *why*, in full sentences; moved code keeps them verbatim.
- Names are the reader's terms ("block", "card", "mark", "profile").
- Strict TypeScript, no `any` without a reason, no default exports. Tailwind.
- Every colour is a token in `src/index.css` with a light and a dark value; no
  palette class, `dark:` class or literal in a component.
- Arabic text goes through `lib/arabic.ts`, never an ad-hoc diacritics regex.
