# Fetch a page with no text again, from shamela.ws

Status: draft — awaiting the owner's approval
Base commit: e97fb41 (main after PR #48)   Branch: claude/fetch-page-again

All `file:line` references are at e97fb41. The decision this plan carries out
is DECISIONS, "Fix batch 3", 152, option 1 (`docs/refactor/DECISIONS.md:1481`);
the finding is FOUND_ISSUES 152 (`docs/refactor/FOUND_ISSUES.md:5987`).

## Goal

The owner's decision: he reports 9260's empty pages (2442–2444, ج٤ ص٥٨٤–٥٨٦)
to Shamela himself. The app gets a small **"Fetch this page again"** action on
a page with no blocks:

- one request per tap, to shamela.ws only — the book's own page URL
  (`pageUrl`, `src/shamela/urls.ts:7`) through the app's `HttpClient` and the
  proxy, exactly as the crawler asks for it;
- no turath.io fill, no background or batch fetching;
- once Shamela serves the text, the owner takes it in **without deleting the
  book**, so his cards, marks and everything else per book stay.

**Done when:**

- in the reader of a Shamela book with stored pages that have no blocks, the
  owner can find those pages (ج/ص and page number) and tap "Fetch again" on
  one, on the tablet at 960×600 and 600×960;
- a tap sends exactly one GET for that page, and nothing else;
- when the answer has text: its blocks are stored with the ids and `order`
  the importer would have given them, the page row is the one a crawl would
  have written, the book's verses and ḥadīth are detected again, the reader
  shows the new text without a reload, and no other page's blocks, no card,
  mark, quick translation or confirmation changes;
- when the answer still has no text (today's case for 2442–2444), the owner is
  told so and nothing is stored;
- offline, in a build without a proxy, while an import runs, and on an error
  answer, nothing is stored and the reason is said;
- T, B, L, S, R, U and the new check pass here; the owner has run V and tried
  2442 on the tablet (expected today: "still no text").

## Not doing

- No turath.io text, no fill from any other source (option 2 was not chosen).
- No "fetch every empty page" button, no fetch during or after a crawl, no
  retry loop: one tap, one request (the owner's words).
- No change to the crawler: Resume import and Retry failed still never fetch a
  stored page (`ingest/crawler.ts:12-18`, `:266-268`).
- Never rewrites a page that already has blocks: that would shift block ids
  under cards and marks (`importer.ts:278-291`). The action exists only for a
  page with none, and the core refuses any other.
- Not for a book imported from turath.io (`Book.source === 'turath'`): its
  pages must all be turath's text (README "Fast import from turath.io").
- Not in a shared view (read-only).
- No schema change, no new store, no new `StorageAdapter` method, `DB_VERSION`
  untouched (Design D6).
- No proxy or Worker change: `/shamela` is already in all three route lists
  (trap 11) and is what the crawl uses.
- Taqrīb's narrator profiles are read from its body once
  (`biography/narratorService.ts:40-66`) and are not rebuilt by a fill; a
  Taqrīb page filled later stays out of them until those profiles are rebuilt
  (not a case today).
- Another tablet holding the same book keeps its empty pages until the
  action is run there too, or the book is moved across again.
- The silent no-op when a Contents entry or ج/ص Go points at an empty page is
  recorded, not fixed here unless the owner says so (Q5).

## Current state (at e97fb41)

**How a page with no blocks is stored.** The crawl's stage 2 calls
`parseDownloadedPage` (`ingest/importer.ts:218-226`), which returns `null` only
when the markup has no `div.nass` with a page id (`shamela/parsePage.ts:62-71`);
a `div.nass` whose paragraphs have no text gives a page row and `blocks: []`
(`importer.ts:299`, `parsePage.ts:126`). The crawler writes that page row
(`crawler.ts:423-424`), so the page counts as stored and is never fetched
again: every start fetches only page indices not in `listFetchedPageIndices`
(`crawler.ts:262-268`), and Retry failed asks only for `failedPages`
(`crawler.ts:249-254`). That is 9260's 2442–2444: three page rows with their
ج/ص, no blocks (FOUND_ISSUES 152).

**How the reader shows such a page: it does not.**

- The reader loads the book's blocks, contents and page meta
  (`ui/reader/ReaderScreen.tsx:323-344`); the list's rows are blocks only
  (`BlockList.tsx:420-459`), so a page with no blocks has no row.
- The ج/ص margin is drawn on the first block of each page
  (`BlockList.tsx:426-439`, `BlockRow.tsx:94-104`), so an empty page has no
  ج/ص either — after ص٥٨٣ the next one shown is ص٥٨٧. The margin is
  `hidden sm:block`, so it is not shown at all at 600 wide.
- Contents (the bāb «باب استحباب طلب الرفقة…» at 2442) and the header's ج/ص Go
  both call `jumpToPage` (`ReaderSheets.tsx:314-321`,
  `ReaderHeader.tsx:236-257`), which looks for a block on that page and does
  nothing when there is none (`useReaderNavigation.ts:36-44`). The owner taps
  the bāb and nothing happens, with no word why (Q5).
- The data needed to list empty pages is already in memory in the reader:
  `pageMeta` holds every stored page (`listPageMeta`,
  `StorageAdapter.ts:209-213`) and `blocks` every block, sorted by `order`
  (`platform/storage/idbLibrary.ts:391-392`).

**Ids and order.** `blockIdFor` gives `${bookId}:p${pageIndex}:${index}`
(`importer.ts:330-333`) and `order` is `pageIndex * 1000 + offset`
(`importer.ts:317`): each page owns its own range of `order`, so blocks put
into a page in the middle of the book need no renumbering and collide with
nothing (the turath import forms both the same way, README "Fast import").
Nothing reads `order` as contiguous: `markableByBlock`, `entityText`,
`blocksInRange` and the reading position compare or search by it
(`quran/entityService.ts:147-163, 181-195`, `ui/reader/selection.ts:329-340`,
`BlockList.tsx:318-321`).

**What is derived from blocks, and what a fill must re-run.**

- Entities: `regenerateEntities` (`quran/entityService.ts:40-76`) detects over
  the whole book and replaces its entities; detection reads each block with a
  lookahead into the next (`detectEntities.ts:352-363`), so a verse running
  from 2441 into 2442, or from 2444 into 2445, is only found with both sides
  present. It also stamps `nameIndexSize` on the book row, which
  `ensureEntities` compares (`entityService.ts:84-107`). Entity ids are
  `newId('ent')` (`detectEntities.ts:382`), fresh on every detection; nothing
  stored keys on them (ḥadīth confirmations key on block id and quote,
  `types/entities.ts:162-174`).
- The name index (`listBiographyEntries`) is built from biographical works'
  contents, not blocks (`biography/service.ts:30-40`): nothing to re-run.
- A dictionary's root index is built from its contents and page meta
  (`dictionary/dictionaryService.ts:46-76`), not blocks: nothing to re-run.
- Search reads `Block.normalized`, made per block in `buildBlocks`
  (`importer.ts:320`): a new block is searchable once stored.

**What the crawler does around a page request**: through `getForImport`
(`importer.ts:68-74`, the import's own wording for a build without the proxy,
FOUND_ISSUES 147), a 30 s timeout (`crawler.ts:48`, `:322-334`), 429/5xx with
Retry-After read by `retryAfterMs` (`rateLimiter.ts:201-207`), 404 as "does not
exist" (`crawler.ts:348-353`). One import at a time, claimed in `exclusive`
(`crawler.ts:194-239`); `crawler.isRunning` says whether one runs
(`crawler.ts:147`).

**Extension points checked.** No provider, retrieval source, route, setting or
IndexedDB store is involved. The proxy's `/shamela` route exists in
`PROXIED_ORIGINS`, `vite.config.ts` and `proxy/worker.js`. The UI knows a build
has no proxy from `PROXY_AVAILABLE` (`platform/http/WebHttpClient.ts`, read by
`ui/ImportScreen.tsx:9, 175`) and offline from `useOnline` (`app/useOnline.ts`).

## Design

### D1. Where the action appears: a "Pages with no text" section in Contents

At the top of the reader's Contents drawer (`ui/reader/TocDrawer.tsx`), above
the tree, and only when the book has stored pages with no blocks: a header row
**"Pages with no text (3)"**, collapsed by default (Q9), which opens to one row
per page:

```
ج٤ ص٥٨٤ · page 2442                     [Fetch again]
  shamela.ws still sends this page with no text (14:02). Nothing was changed.
```

- The list is computed in the reader from what it already holds:
  page indices in `pageMeta` that no block's `pageId` names. No storage read.
- Each row's button is a real button at least 44 px high (the drawer is
  `min(26rem, 85vw)` wide, 416 px at both tablet sizes; a row is ج/ص, the page
  number and the button, one line). The drawer is a fixed overlay
  (`TocDrawer.tsx:100-117`), so nothing in the reading column moves while it is
  open, and it is reachable in both orientations from the header's Contents
  button.
- With no empty pages the drawer renders exactly as today (check U's
  `reader-toc` capture stays identical).

**Rejected:**

- *A row in the reading column where the empty page would be* — the list's
  items are blocks (`BlockList.tsx:420-459`); a synthetic row changes the index
  every scroll, selection, reading-position and `TYPE_CHROME` estimate relies
  on (trap 7). Too much risk for three pages.
- *A bar under the reader's header* — the existing bars are in the page's flow
  (`ReaderScreen.tsx:776-819`) and scroll away with the top of the book, so a
  bar shown next to page 2442 would be off screen; a bar inside the sticky
  header changes the header's height while reading and moves the text.
- *The Library's book menu* — the Library holds no blocks; finding empty pages
  there means reading every block of the book or a new keys-only
  `StorageAdapter` method (and with it `ShareStorageAdapter` and check D), and
  the owner then opens the reader anyway to read the text. It is the better
  place only if the owner wants to see "3 pages with no text" without opening
  the book (Q1).

### D2. What one tap does — `fetchPageAgain` in `ingest/refetchPage.ts`

A new domain function, no UI, no React:

```ts
export type RefetchOutcome =
  | { kind: 'filled'; page: Page; blocks: Block[]; book: Book }
  | { kind: 'still-empty' }
  | { kind: 'refused'; reason: 'not-stored' | 'has-text' | 'turath' | 'not-a-page' | 'other-page'; detail?: string }
  | { kind: 'failed'; message: string; retryAfterMs: number | null };

export async function fetchPageAgain(
  http: HttpClient, storage: StorageAdapter, bookId: string, pageIndex: number,
): Promise<RefetchOutcome>
```

In order, stopping at the first that applies:

1. Read the book; refuse a turath book (`refused: turath`).
2. Read the page row (`getPage`); none → `not-stored` (a gap is the crawl's
   job: Resume import).
3. `listBlocksForPage(page.id)` not empty → `has-text`, **no request sent**.
4. One GET of `pageUrl(book.shamelaId, pageIndex)` with a 30 s timeout (the
   crawler's `REQUEST_TIMEOUT_MS`, exported rather than repeated). No retry.
   - `isProxyUnavailable(error)` → `failed` in this action's own words
     ("shamela.ws can only be reached through the proxy, and this build has
     none.") — not `withImportAdvice`, whose advice is about importing
     (FOUND_ISSUES 147).
   - another throw or the timeout → `failed`, "shamela.ws could not be
     reached (…)".
   - 404 → `failed`, "shamela.ws says page N does not exist (404)".
   - 429 / 5xx → `failed` with `retryAfterMs(headers['retry-after'])`.
   - any other non-OK → `failed`, "HTTP n".
5. `parseDownloadedPage(book, body, new TocIndex(listTocNodes))` — the
   crawler's own stage 2, so the page row and blocks are byte-for-byte what a
   crawl would have made. `null` (no text container: an error page, changed
   markup) → `not-a-page`. A page whose `div.nass` page id is not the one
   asked for → `other-page`.
6. No blocks → `still-empty`. **Nothing is written** — not even `fetchedAt`.
7. Blocks: `listBlocksForPage` once more (nothing may have landed meanwhile),
   then `putBlocks(blocks)` and `putPage(page)` — blocks before the page, the
   crawler's order (`crawler.ts:33-37`). `storePage` (`importer.ts:246-256`) is
   not reused: it writes the page first and deletes the page's blocks, and
   this path must never delete a block.
8. Unless `book.role === 'dictionary'`, `regenerateEntities(storage, book)`
   (D3). Return `filled` with the book row read again (it carries the new
   `nameIndexSize`).

The book row's `fetchedPages`, `importStatus`, `totalPages` and the crawl state
are not touched: the page was already stored and counted.

The page row written is the parsed one, as a crawl writes it: new `rawHtml`
(the `div.nass` that now has text, which `reparsePage` reads later), `fetchedAt`
now, and ج/ص as Shamela serves them today (Q8).

### D3. Entities: the whole book again, as the crawl does at its end

`regenerateEntities` over the whole book, not a detection of the new page
alone. It is what the crawl does once every page is stored, and what Settings'
Re-detect does; it is "a supported operation, not a migration"
(`types/entities.ts:5-9`); it finds a verse straddling 2441→2442 or 2444→2445,
which a per-page detection would miss; and it stamps `nameIndexSize`, so the
reader's `ensureEntities` does not run it a second time.

What follows from it, said in the UI and the README: the whole book's verses,
ḥadīth and names are found with **today's** detection, exactly as Re-detect
would (STATUS already asks the owner to Re-detect every book after fix
batch 3). Entity ids change; nothing stored refers to them.

**Rejected:** detecting only the blocks from the last block of the page
before to the first of the page after and swapping the entities that touch
them. It is faster but is new code that must agree with `detectEntities`'
lookahead and dedup, and it would leave the rest of the book on older
detection while the owner believes it current. Q3 asks in case the tablet
measurement says the whole book is too slow.

### D4. In the reader: `useEmptyPages` and `EmptyPagesSection`

A hook in `ui/reader/useEmptyPages.ts` (ReaderScreen stays at its size, as
Phase 5 left it: `ReaderScreen.tsx:84-93`) and a component in
`ui/reader/EmptyPagesSection.tsx`. TocDrawer gets one optional slot prop
(`above?: ReactNode`) rendered before the `<nav>`; ReaderSheets passes the
section in.

The hook takes `storage`, `http`, `crawler`, `book`, `blocks`, `pageMeta`,
`readOnly`, `entitiesReady` (`entitiesLoaded || entityLoadError !== null`),
`visibleBlock`, `listRef` and the setters for book, blocks, page meta and
entities, and returns the empty pages, each page's status for this session,
the reason the buttons are disabled (or none), and `fetchAgain(pageIndex)`.

**When it is offered**: a Shamela book (`source !== 'turath'`), not a shared
view, with at least one empty page. **Disabled, with the reason shown under
the header row**, when:

- the build has no proxy (`PROXY_AVAILABLE` false);
- offline (`useOnline()`);
- an import is running (`crawler.isRunning`, re-read through
  `crawler.subscribe`) — one import at a time, and two detections of the same
  book must not interleave (`clearEntities` then `putEntities`, R3) (Q2);
- the book's entities are still loading — `ensureEntities` may be running a
  detection of its own (R3);
- one fetch is already in flight (every button, not just that page's: one
  request at a time);
- shamela.ws asked to wait (a Retry-After on the last answer, up to five
  minutes, the rate limiter's cap) — "shamela.ws asked to wait until 14:07".

**Statuses**, per page, kept for the session (never stored, Q10):

| Outcome | Row says | Stored |
| --- | --- | --- |
| in flight | "Asking shamela.ws…", then "Finding verses and ḥadīth again…" | — |
| `filled` | "Stored: 5 paragraphs. Verses and ḥadīth were found again over the book." `[Go to it]` | blocks, page row, entities |
| `still-empty` | "shamela.ws still sends this page with no text (14:02). Nothing was changed." | nothing |
| `refused` / `failed` | the reason, ending "Nothing was changed." | nothing |

**Applying a fill without a reload.** In one React batch after the awaits:
`setBook(outcome.book)`, `setBlocks` with the new blocks inserted at their
`order` (the array stays sorted), the page's entry in `pageMeta` replaced, and
`setEntities(await storage.listEntities(bookId))` read before the batch. The
virtualizer keys rows by block id (`BlockList.tsx:304`), so measured rows keep
their sizes. The view is held: the block at the top of the screen before the
fill is scrolled back to (`scrollToOrder(order, 'start')`) once the new rows
are rendered, so text inserted above does not push the page the owner is on.
"Go to it" closes the drawer and jumps to the first new block
(`jumpToBlock`, which flashes it). The page leaves the list on the next render;
its status line stays until the drawer closes.

**Cards and marks that run across the page** — a card or mark that starts
before page 2442 and ends after 2444 now covers the new text by `order`,
though it was made without it. Nothing is changed; after a fill the row adds
"2 cards and 1 mark run across this page." (counted from the reader's cards
and marks in memory) (Q4).

### D5. Offline and without a proxy

Said before the tap (D4's disabled reasons) and again by the core if it gets
that far (D2 step 4). No request is attempted offline. The action does not
report to `useOnline`'s failure signal: only cloud translations do, by the
owner's decision (`app/useOnline.ts:11-18`).

### D6. Storage: no change

Every call is an existing `StorageAdapter` method: `getBook`, `getPage`,
`listBlocksForPage`, `listTocNodes`, `putBlocks`, `putPage`, and
`regenerateEntities`' own (`listBlocks`, `listBiographyEntries`,
`clearEntities`, `putEntities`, `putBook`), then `listEntities` in the reader.
No store, index or key path changes, so `DB_VERSION` (14) and the `STORES`
table stay as they are, and the whole-tablet transfer between this version and
the last still works. Nothing in `platform/storage/` changes.

### D7. Layers

`node scripts/check-layers.mjs` at e97fb41: no cycle, all eleven rules hold.
The change adds:

- `ui/reader → ingest` (new directory edge: `fetchPageAgain`). Allowed: the UI
  may import domain code.
- `ui/reader → platform/http` becomes a value import (`PROXY_AVAILABLE`); the
  edge already exists as type-only. Allowed.
- `ingest/refetchPage.ts` imports `platform/http`, `platform/storage` (types),
  `shamela`, `quran` (`regenerateEntities`), `types` and `./importer`,
  `./crawler` (the timeout), `./rateLimiter` (`retryAfterMs`): all edges
  `ingest` already has. No rule broken; no new cycle (ingest imports nothing
  from the UI).

`docs/ARCHITECTURE.md`'s layer map changes (one new edge): `npm run docs:map`.

## Steps

| Step | Files | What changes | Checks | Risk |
| --- | --- | --- | --- | --- |
| 1 | `src/ingest/refetchPage.ts` (new), `src/ingest/crawler.ts` (export `REQUEST_TIMEOUT_MS`), `scripts/verify-parsers.ts` | `fetchPageAgain` (D2, D3); V section "Fetch a page again" on synthetic pages | T B L X; V by the owner | low: no caller yet |
| 2 | `src/ui/reader/useEmptyPages.ts`, `EmptyPagesSection.tsx` (new), `TocDrawer.tsx`, `ReaderSheets.tsx`, `ReaderScreen.tsx`; `scripts/verify-refetch.mjs` (new), `package.json` | the section in Contents and its wiring (D1, D4, D5); the new check F (Q7) with screenshots at both tablet sizes | T B L S R U F X | medium: reader state |
| 3 | `README.md`, `docs/STATUS.md`, `docs/ARCHITECTURE.md`, `docs/refactor/DECISIONS.md`, `docs/refactor/FOUND_ISSUES.md`, `CLAUDE.md` | the design record, the status row, flow 3, 152 updated, the map and the commands table | `docs:map -- --check`, X | none |
| 4 | — | the owner: V on the PC; on the tablet (`npm run stage`), Contents in 9260, Fetch again on 2442 | V M | — |

## Per step

### Step 1 — the core

**Changes.** New `src/ingest/refetchPage.ts` with `RefetchOutcome` and
`fetchPageAgain` as D2, a header comment saying why it exists (FOUND_ISSUES
152, DECISIONS "Fix batch 3", 152), why it never deletes a block, why the whole
book is detected again, and why it writes blocks before the page.
`crawler.ts:48`'s `REQUEST_TIMEOUT_MS` is exported (one word; its value and
use unchanged).

**Callers.** None yet; the UI comes in step 2.

**Checks.** T, B (nothing imports the function yet, so the bundle should be
unchanged: compare `dist/assets` with `compare-bundles.mjs` and say so), L (no new
edge yet: ingest's edges are all existing ones), X. **V**, new section
"Fetch a page again", after "Crawl: two stages…" (`verify-parsers.ts:9327`),
with that section's synthetic-page builder and a fake `HttpClient` that
records each request:

- a stored page with no blocks, answered with text → one GET to
  `https://shamela.ws/book/<id>/5`; blocks `…:p5:0…`, `order` 5000…, the
  contents node resolved; the page row's `rawHtml` is the new `div.nass`;
  every other page's blocks unchanged (ids, text, `order`); entities cleared
  and put once, `nameIndexSize` stamped; `fetchedPages`, `importStatus` and
  the crawl state unchanged;
- answered still empty (a `<p>` holding only an empty button element, the
  shape fix batch 3 described — synthetic, no copied markup) → `still-empty`,
  and no write of any kind;
- a page that has blocks → `has-text`, **no request**; a turath book →
  `turath`, no request; a page not stored → `not-stored`, no request;
- an answer whose `div.nass` names another page → `other-page`, no write;
  an answer with no `div.nass` → `not-a-page`, no write;
- 404, 503 with `Retry-After: 120`, a thrown network error, a thrown
  `ProxyUnavailableError`-named error → `failed` with the right message (the
  proxy one not the import's advice) and `retryAfterMs` 120000 for the 503;
  no write;
- a dictionary-role book answered with text → blocks stored, no entity
  detection.

The existing V line «the pages turath has and the import left empty:
2442–2444» is untouched: it describes the owner's export, which only a fetch
on the tablet and a new export change.

**Gaps.** V runs only on the owner's PC (`npm run verify` stops at once here
on the missing `fixtures/`); step 2's check F covers the same core through the
real reader and real IndexedDB, here.

### Step 2 — the reader

**Changes.** `useEmptyPages.ts` and `EmptyPagesSection.tsx` as D4;
`TocDrawer.tsx` takes `above?: ReactNode` and renders it before the `<nav>`
(nothing rendered when absent, so its markup is unchanged); `ReaderSheets.tsx`
passes the section; `ReaderScreen.tsx` takes `http` and `crawler` from
`useApp()` (`:98`) and calls the hook with the state it already owns — a few
lines, no new state of its own. Comments say why the section lives in
Contents (D1's rejected places) and why a fill re-anchors the view.

**Callers to update.** `ReaderSheets`' props list (`:32-120`) and its
TocDrawer call (`:314-321`). No other TocDrawer user.

**Checks.** T, B (main chunk up by a few KB: the section, the hook and the
core; said in the commit), L (the one new edge, D7), **S** and **R** (CLAUDE.md:
both after any reader change; the list's code is untouched, so both should be
unchanged), **U** (the `reader-toc` capture uses a book with no empty page,
`verify-markup.mjs:320-351`, so it must stay identical), X, and the new
**F** — `npm run verify:refetch` (`scripts/verify-refetch.mjs`, Q7), Playwright
in Chromium at 960×600 and 600×960 touch, ~30 s, two `vite build`s as
`verify-markup.mjs` makes them (no proxy, and `VITE_PROXY_URL=https://proxy.invalid`
with `/shamela/book/…` answered by `page.route` from canned synthetic pages),
a synthetic book seeded straight into IndexedDB (pages 1–12, 5–7 with no
blocks, a card and a mark on page 3, a card from page 4 to page 8):

1. Contents shows "Pages with no text (3)", collapsed; opened, three rows with
   ج/ص; buttons at least 44 px high; screenshot at each size into
   `.verify/refetch/`.
2. Fetch again on page 5 answered with text → exactly one request, to
   `/shamela/book/<id>/5`; the new blocks in IndexedDB with `…:p5:0…` and
   `order` 5000…; every other block, card, mark and quick row byte-identical
   to before; entities rebuilt; the top block on screen unchanged; the row
   says how many paragraphs and "1 card runs across this page"; Go to it
   lands on and flashes the first new block; page 5 has left the list.
3. Page 6 answered still empty → the message; IndexedDB identical to before.
4. Page 7 answered 503 with Retry-After → the message, every button disabled
   with the wait.
5. Offline (`context.setOffline(true)`) → disabled, "Offline", no request.
6. The build without a proxy → disabled with the proxy reason, no request.
7. A crawl running (a second book's Resume held on a route that never
   answers) → disabled, "An import is running".
8. A turath book and a shared view → no section.
9. A book with no empty pages → the drawer's DOM identical to the build
   before this step (the same assertion U makes, here for a second book).

**Gaps.** Only the tablet shows touch scrolling and the drawer under a real
finger; the regeneration's time on 9260 is measured only by the owner (R4).

### Step 3 — docs

README: a subsection "Fetching one page again" under "Importing a book"
(why, what one tap does, what it never does, the whole-book detection, the
turath and shared-view exclusions, and that today 9260's three pages are
expected to come back empty). STATUS: a row in Merged, next release
("Fetch a page with no text again (152, option 1)"). ARCHITECTURE: a line and
one node under flow 3 ("Contents → Fetch again: fetchPageAgain, one GET, then
regenerateEntities"), and `npm run docs:map` for the new edge. DECISIONS
"Fix batch 3", 152: "Option 1's action built (PR #…)". FOUND_ISSUES 152:
"the action is built; the text still waits on Shamela", and a new entry for the
silent jump to an empty page unless Q5 says to fix it here. CLAUDE.md: the map
names `ingest/refetchPage.ts` and the two reader files; the commands table
gets `npm run verify:refetch`.

**Checks.** `npm run docs:map -- --check`, `npm run docs:map -- --issues`
for STATUS's count, X.

### Step 4 — the owner

- **V** on the PC: the new section and the existing count.
- **M** on the tablet, from `npm run stage` (staging proxy): open 9260,
  Contents → Pages with no text → 2442, 2443, 2444 with ج٤ ص٥٨٤–٥٨٦; Fetch
  again on 2442 → today "still sends this page with no text", nothing
  changed; both orientations; offline shows the reason. The filled path can
  only be seen on real data once Shamela fixes the pages; until then F is its
  check.

## Checks

| When | Here | Only the owner |
| --- | --- | --- |
| step 1 | T B L X | V (PC) |
| step 2 | T B L S R U F X | — |
| step 3 | docs:map `--check`, X | — |
| before the PR | T B L S R U F, D once (expected identical: no storage code changed), `layers -- --check`, `docs:map -- --check` | V (PC); M (tablet, staging build) |

Q (`verify:requests`) and P (`verify:translate`) are not affected: no provider
call site changes. D is run once only as a guard, since nothing in
`platform/storage/` changes and no `StorageAdapter` method is added.

## Risks

- **R1. A fill shifts ids under someone's anchor.** Caught by construction
  (the core refuses a page with any block, twice — before the request and
  before the write — and never calls `deleteBlocksForPage`) and by V and F,
  which compare every other block, card and mark before and after.
- **R2. Shamela serves another page, an error page or a login page with 200.**
  The page id in `div.nass` must be the one asked for, and a missing
  `div.nass` is refused (D2 step 5); V and F cover both.
- **R3. Two detections of one book interleave** (`clearEntities` then
  `putEntities` from two runs leaves duplicates). The action is disabled while
  an import runs and until the reader's own `ensureEntities` has finished;
  the reader's entity effect sees the stamped `nameIndexSize` after a fill and
  does not detect again (D4). F's scenario 2 asserts one detection's worth of
  entities.
- **R4. Detecting the whole of 9260 again takes long on the tablet and holds
  the page** (detection runs on the main thread). Not measured. The owner can
  measure it today: Settings → Re-detect on 9260 is the same work. If it is
  more than a few seconds, the status line says so while it runs; a
  windowed detection is Q3's alternative.
- **R5. The view jumps when blocks are put above the screen.** The hook
  scrolls back to the block that was on top (D4); F asserts it at both sizes;
  the tablet confirms with a finger (M).
- **R6. A card or mark made across the empty pages now spans their text.**
  Not changed; said after the fill (Q4); F's scenario 2 covers the count.
- **R7. U or R change.** U's reader-toc book has no empty page and TocDrawer
  renders nothing new without one; R's seeded book stores a block on every
  page (`verify-reader-scroll.mjs:118-163`, `:540-574`, `:1809-1825`). Both run in step 2.
- **R8. Public repository.** V and F use made-up Arabic in synthetic pages, as
  the existing crawl section does; screenshots are of the synthetic book.
- **R9. The detection run by a fill brings today's detection to the whole
  book**, so verses or ḥadīth elsewhere may appear or go as after Re-detect.
  Said in the row's message and the README; it is what the owner was asked to
  do after fix batch 3 anyway.

## Questions

**Q1. Where does the action live?** Recommended: the reader's Contents drawer,
a collapsed "Pages with no text (n)" section (D1) — the data is in memory
there, it is a fixed overlay so the reading column never moves, and it is
reachable from both orientations. The alternative is the Library's book menu,
which needs a new storage method to count empty pages without reading every
block.

**Q2. When is it offered and enabled?** Recommended: on any book imported
from Shamela (complete or not), never on a turath book or in a shared view;
disabled while any import runs, while the book's entities load, offline, and
in a build without a proxy, each with its reason.

**Q3. Detect the whole book again after a fill, or only around the page?**
Recommended: the whole book (`regenerateEntities`), as the crawl and Re-detect
do (D3); revisit only if R4's measurement on the tablet is too slow.

**Q4. Cards, marks and quick translations that run across the filled page.**
Recommended: change nothing and say how many after the fill. (Alternative:
also mark such cards stale — that touches the card logic and is out of
scope.)

**Q5. Jumping to an empty page (Contents entry, ج/ص Go) does nothing and says
nothing.** Recommended: record it as a new FOUND_ISSUES entry in step 3 and
leave it, to keep this change to the one action. If the owner wants it here: a
fifth step making `jumpToPage` land on the next page with text and open the
section with that page shown, checked by R and F.

**Q6. Should a Contents entry whose page has no text be marked** (e.g. a muted
"no text" after «باب استحباب طلب الرفقة…»)? Recommended: no for now; it
belongs with Q5's fix if that is wanted.

**Q7. How is the UI checked?** Recommended: a new Playwright script,
`npm run verify:refetch` (check F, step 2), with its own two builds like
`verify-markup.mjs`. The alternative — scenarios added to R — would add a
proxy build to R and change its 55/55 count. No new dependency either way
(Playwright and jsdom are already devDependencies).

**Q8. The page row written by a fill.** Recommended: the row a crawl would
write — new `rawHtml`, `fetchedAt`, and ج/ص as Shamela serves them now
(D2). The alternative keeps the stored ج/ص and only replaces `rawHtml`.

**Q9. Collapsed or open by default?** Recommended: collapsed, so Contents
opens on the contents; the header row shows the count.

**Q10. Remember "still no text, last tried at …" across reloads?**
Recommended: no, the session only — storing it would need a field or store,
and the owner retries by hand when Shamela answers his report.

## Owner's answers

