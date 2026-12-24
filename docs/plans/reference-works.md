# Reference works: biographies that find the person, sharḥ that finds the commentary, and a Companion profile
Status: approved by the owner on 2026-12-05 (answers below; Q1 open, Q2 skipped)
Base commit: e5f5d57 (main, PR #67 merged)   Branch: claude/reference-audit (this plan and step 0); one `claude/<topic>` branch and PR per step below

All `file:line` references are at e5f5d57. "The audit" is
`local-data/results/reference-audit.md` (gitignored, owner's PC), with its
raw outputs in `local-data/results/reference-audit/`. Every number below
comes from it, produced by `npm run measure:reference-works -- bio|sharh|glyphs`
(`scripts/measure-reference-works.ts`, `scripts/referenceWorks.ts`,
`scripts/fontCoverage.ts`), which run the app's own code over the owner's
exports and turath's files. Where a number was found *by reading* rather
than by running, the audit says so and this plan repeats it. Nothing here
was seen on the tablet.

## Goal

The owner's request, in substance: **investigate, then plan; no fixes yet.**

1. **Biographies** (Siyar 10906, Usd al-Ghāba 1110, al-Iṣāba 9767): some
   characters do not show; a lookup sometimes opens in the middle of a
   biography; several books show as detected but only one returns results.
2. **Sharḥ lookups** (Fatḥ al-Bārī 1673, al-Minhāj 1711) are never
   promising.
3. Then **a cutter** that finds each entry's exact start and end — Usd
   first, then al-Iṣāba, then Siyar (not only Companions).
4. Then **a Companion profile** on top: name and lineage, birth, Islam,
   battles, narrations and achievements, distinctions, death. Each field is
   a sentence sliced **verbatim** from the entry, with its page, chosen by
   Gemini Flash-Lite or by fixed phrases where those are reliable («توفي
   سنة», «شهد بدراً», «أسلم»), shown with a translation; a field the entry
   does not answer says so. **Never a model's own wording of a fact.** Long
   entries keep the same fields plus "Read the full entry" at its first
   line.

**Done when:**

- A biography fast-imported from turath, crawled from Shamela, or repaired
  in place has its full contents (Usd 8,148, al-Iṣāba 13,854, Siyar 6,162
  lines — the catalog's fingerprints) and a name index; a work that is
  refused says so, and why, where the owner can see it.
- The biography sheet and the sharḥ card show «رضي الله عنه» and the other
  honorifics as words, in the reader's font (checked on the tablet, M).
- An entry opens on its own heading and stops before the next one: on 200
  random entries, Usd 200/200 (as now), al-Iṣāba 200/200 (98 now), Siyar
  199/200 (138 now); al-Iṣāba indexes its «N ز-» additions (≈2,013 more
  entries).
- A sharḥ card is one unit of the commentary (Fatḥ's bāb and its «قوله»
  run, al-Minhāj's «[N]» paragraph), never cut at a block count, and wrong
  passages fall from 4 to 2 (Fatḥ) and 5 to 2 (al-Minhāj) or better.
- The Companion profile shows each field as one verbatim sentence with its
  ج/ص, the way it was chosen, and its translation, or "Not in this entry";
  the coverage was measured on 30 names × 3 works and the owner accepted it
  before the profile shipped.
- No new dependency, no forced `tool_choice`, no change to `cacheKeyFor`,
  and a `DB_VERSION` bump only in step 10c, with every item of trap 6.

## Not doing

- **No fix in this branch.** Step 0 commits the audit's scripts, the
  FOUND_ISSUES entries and this plan; nothing in `src/`.
- **Not resolving ambiguity for the reader.** The lookup's rule — every
  candidate shown, none picked (`biography/lookup.ts:7-16`) — stands. Ranking
  changes (step 7) reorder; they never choose.
- **No model wording anywhere.** The profile's model returns sentence
  numbers only. No summary, no paraphrase, no "about" line.
- **Not the sharḥ number route** (Riyāḍ → al-Bukhārī/Muslim number → «[N]» /
  «N -»): it needs a number source the owner trusts (Q8). Parked, not
  planned.
- **Not explaining turath's missing al-Iṣāba entries** (Ibn ʿUmar, Ibn
  ʿAbbās, al-Nuʿmān b. Bashīr, Ibn ʿAmr: numbers run to 12,308 with 9,974
  present, and no body line opens with those names). Step 6 compares them
  with Shamela's pages if the owner allows the requests (Q17); a fix, if
  any, is its own change.
- **Not re-resolving `Block.tocNodeId`** on a repaired book (Q13).
- **Not the Siyar caliphs' sīra entries** before step 11.
- **Not changing the tablet sizes the checks use** (FOUND_ISSUES 194 is its
  own question).

## Current state

### Biographies

- **The index is built from the contents, lazily, and refusals are dropped.**
  `ensureBiographyIndexes` (`biography/service.ts:122-136`) indexes a
  biographical work with no entries and returns each refusal's reason;
  the reader keeps only `indexed` (`ui/reader/ReaderScreen.tsx:389-391`),
  true as soon as any one work has entries. `buildBiographyIndex`
  (`biography/buildIndex.ts:67-155`) refuses under 100 person-like lines or
  under half (`:86-104`). A refusal is "remembered by absence"
  (`service.ts:117-120`): nothing rebuilds a work that *has* entries, so a
  change to the derivation never reaches an existing index.
- **Cause A — contents are expanded one level only.**
  `fetchBookPreview` fetches each collapsed branch the landing page lists
  (`ingest/importer.ts:103-115`); `parseTocBranch`
  (`shamela/parseBook.ts:187-221`) reads the branch's `<li>`s and drops the
  expanders inside them, so a branch of a branch is never fetched. Usd keeps
  its people at depth 2 under inline bāb headings, so one level reaches
  them; Siyar keeps them under collapsed ṭabaqāt (the owner's export: **106**
  contents lines, 81 read as people → refused → **0 entries**); al-Iṣāba
  keeps them at depth 4–7 (inferred: section headings only → refused; the
  owner's tablet copy was not seen).
- **Cause B — since 2026-12-03 no branch is expanded at all**
  (FOUND_ISSUES 193): the expander is a `<button>`, and both parsers look
  for `A.exp_bu` (`parseBook.ts:146-148`, `:170-175`, `:204-206`). A crawl
  today gets 38 lines of Usd, 26 of Siyar, 8 of al-Iṣāba.
  `scripts/build-catalog.ts` counts only the landing page, which is why
  `CATALOG_ONLY` exists.
- **Cause C (new) — the turath fast import loses every book's contents.**
  `decodeKeys` (`ingest/turathBook.ts:47-69`) maps single-diacritic keys
  through a fixed list. turath's rebuilt files carry one more key after
  `version`, so every key from `author_id` on moved up one code point
  (`indexes` is U+0659, not U+0658). The decoder finds no `indexes` and
  returns zero headings (`:93-120`). All three files fetched on 2026-12-04
  have the new layout; the recorded 9260 fixture has the old one, so check V
  passes. **Every book fast-imported from a rebuilt file has no contents**,
  not only biographies — including the tester books checked on turath on
  2026-12-03. Read by shape, the three files give 13,854 / 8,148 / 6,162
  lines.
- **The entry reader anchors only on a `chapter_title` block.**
  `isHeadingFor` (`service.ts:296-306`) returns false for any other type,
  and `entryBlocks` (`:186-286`) then shows the whole page under a notice.
  A heading carrying a footnote marker (al-Iṣāba) or Siyar's «*» and sigla
  is parsed as `body`. Opens on the right heading, 200 random entries: Usd
  200, al-Iṣāba 98, Siyar (turath) 138; the 30 names: 28/28, 17/25, **1/28**.
  `MAX_ENTRY_PAGES` is 40 (`:160`); Siyar's longest measured lives run to 61.
- **al-Iṣāba's lettered numbers drop 2,013 people.** `entryNumberOf`
  (`buildIndex.ts:165-170`) reads «N -» only; «٤٨٠٠ ز-» (1,998 lines) and
  «N م-», «N أ-», «N ب-», «N [(١)]-» (15) read as unnumbered and, because
  the work numbers, are left out as subsections (`:122-125`): 13,172 lines
  read as people, 9,971 indexed. The number alone is not unique («١٢٠١ أ»,
  «١٢٠١ ب»).
- **Names printed in another form are missed.** Usd heads two of the 30
  under another form; the entry's own name line has the right one (and a
  «وهو …» clause). Name-line aliases plus an article-insensitive match took
  Usd from 26 to 28 of 28 lookups found. Ranking ties are broken
  alphabetically (`lookup.ts:127-132`); by entry length in pages instead,
  the right person is in the first three for 22/26 (19 now) in Usd, 20/25
  (17) in al-Iṣāba, 20/26 (17) in Siyar. Bare short names stay buried
  («أنس» #46 of 53 in Usd, #28 by length).
- **The sheets print honorific signs raw, in the system font.**
  `BiographySheet.tsx:283-285` and `SharhCardView.tsx:109`, `:118-120` print
  `block.text` as is; their `arabic` class sets no `font-family`
  (`index.css:286-292`), so they take the body's `ui-sans-serif, system-ui`.
  Amiri lacks all 16 signs the books use — U+FD40–FD45, FD47–FD4A, FD4C–FD4F, FDFE, FDFF (FD46 and FD4B occur in none) (Scheherazade New has
  them); the reader draws them as words (`BlockText.tsx`, `withHonorifics`
  over `honorificPieces`, `lib/arabic.ts:563`). Usd has 478 ﵁ and 493 ﷿,
  al-Iṣāba 4,201 ﵌, Fatḥ 2,470 ﵁. Whether the tablet's font draws them is
  tablet-only. The comment on `HONORIFIC_LIGATURES` (`lib/arabic.ts:513`,
  "Shamela's own text has none") is wrong: the crawled Usd and Fatḥ have
  them.
- **The sheet's own rule:** "no model is called at any point" and "Nothing
  on this panel is summarised or model-generated"
  (`BiographySheet.tsx:17-20`, `:305-306`). The profile changes the first
  half of that (Design 10, Q11). The design record for biographies lives
  only in these code comments; the README has no section for it.

### Sharḥ

- `findSharh` (`retrieval/sharh.ts:289-365`) shingles the matn into ten
  four-word runs, takes the first 40 hits per run **in book order**
  (`PER_SHINGLE_LIMIT`, `:65`, `:324`) and accepts a block two runs reach.
  40 of Fatḥ's 280 shingles (26 of al-Minhāj's) match more than 40 blocks,
  so two generic runs meet in an early block: the wrong hits sit in Hady
  al-Sārī and Nawawī's introduction.
- `followingBlocks` (`:388-419`) shows the 60 blocks after the match
  (`MAX_COMMENTARY_BLOCKS`, `:78`) and stops early only at a `hadith_matn`
  block; Fatḥ has 4 in 79,000 and al-Minhāj none, so **every** card runs to
  the cap (24/24, 18/18). Of the blocks shown, 21% (Fatḥ) and 38%
  (al-Minhāj) quote three words of the matn.
- On 30 Riyāḍ ḥadīth: Fatḥ right 20, wrong 4; al-Minhāj right 13, wrong 5;
  7 of 30 are in neither book in a form a text search can see.
- The card stores its passages as text (`useSharh.ts:50-67`,
  `types/cards.ts:447-460`), so it reads after the commentary is deleted.
  It has no link back into the book; the router's `reader` route carries a
  book id only (`app/router.ts:11`).

### Measured, but not by the app

The cutter and the field coverage were measured by a prototype in the
script (`cutEntry`, `nameLine`, `FIELDS` in
`scripts/measure-reference-works.ts:306-369`), not by app code. One gap the
plan closes: the prototype's opening-number pattern does not read «N ز-»
lines, so its al-Iṣāba "no stray numbered line inside 200/200" could not see
them, and an entry followed by an unindexed «ز» entry was cut through it.
Step 6 re-measures with the letter kept.

## Design

### 1. Order, and the one change to the owner's order

The owner's order is kept, with one swap: **step 4 (show a refusal) lands
before step 3 (repair).** Both are on the same Settings → Reference works
row; step 4 is small, makes the problem visible on the tablet at once, and
tells the owner which books step 3 has to repair. Steps 5 and 8 depend on
nothing above them and can land in any gap (while a tablet run is pending,
say). Landing order: **0, 1, 2, 4, 3, 5, 6, 7, 8, 9, 10a–10d, 11.**

Step 1 stays first: it breaks every fast import, not only biographies, and
the tester bundle sends friends to the fast import.

### 2. turath keys by shape (step 1)

`decodeKeys` keeps the old list for `meta` (its `id`, `name` and `info` sit
before the inserted key and did not move) and finds `indexes` **by shape**:
the top-level object value holding an array of objects with a string
`title` and a `page` field (whether each page and level is usable is left
to the per-heading filter, so one bad heading drops only itself — as built
in step 1); `headings` is that array. The keys *inside* `indexes` moved too (`headings` is U+065B, not
U+065A), so the search is by shape at both levels. In Usd's rebuilt file
`indexes` holds exactly one such array (8,148 objects; its other arrays are
strings or empty), checked on that file only; check V's new-layout fixture
pins it, and a file with two candidate arrays is refused with a log line
rather than guessed. Rejected: carrying
both key lists and choosing by which code point is present (what the
measurement script does, `scripts/referenceWorks.ts:113-127`) — it fixes
this shift and breaks on the next one. By shape survives any renumbering
that keeps the heading objects as they are. A file with pages and no
headings found is still accepted (a book may have none), but the import
writes a retrieval-log line saying so, so the next layout change is not
silent.

### 3. Contents to any depth (step 2)

- **The expander is `A` or `BUTTON`** with class `exp_bu` and a `data-id`,
  in `parseToc` and `parseTocBranch` (FOUND_ISSUES 193's own proposal).
- **`parseTocBranch` returns the expanders it finds** with its nodes:
  `{ nodes, collapsedBranches }`. Callers: `importer.ts:112` and check V
  (`scripts/verify-parsers.ts:1336`).
- **A breadth-first queue** in one new function, `expandContents(http,
  shamelaId, landing, { onProgress, signal })` in `ingest/`, used by
  `fetchBookPreview` and by the repair (step 3). Breadth-first, appending
  each fetched branch's nodes with `order = toc.length` as today, numbers
  a new import the way today's one-level expansion does, and keeps the
  order — so the id `${bookId}:toc${order}` (`importer.ts:178-181`) — of
  every node in a book **stored by the one-level expansion** (Siyar's
  export has that shape: 26 top-level nodes at orders 0–25, branch
  children from 26). **It does not keep the ids of a book crawled while
  Shamela listed the whole tree inline**, which were numbered depth-first:
  the owner's Usd export (crawled 2026-09-09) has its 38 top-level nodes
  at orders 0, 19, 36, 414, 579, 610 … 8064, and a breadth-first re-read
  would number them 0–37 and renumber nearly all 8,148. So the repair
  never trusts the order to carry ids over; it maps them (Design 5).
  Rejected: depth-first for new imports, which would renumber everything
  after the first nested branch of a one-level book.
- **Paced by the crawl's `RateLimiter`** (`ingest/rateLimiter.ts`,
  `SHAMELA_PACE`: three in flight, four a second, halving on a 429, 5xx or
  timeout, honouring Retry-After) instead of the fixed 350 ms after each
  request. Branch counts from the audit: Usd ≈379, Siyar ≈109, al-Iṣāba
  ≈1,376 (≈8–10 min at the old pace; at most four a second, ≈6 min at
  best). The preview screen and the catalog batch (`catalog/importBatch.ts:234`)
  show "Reading contents: n of m branches" with Cancel. Where this runs —
  before the confirmation screen or as the crawl's first stage — is Q5.
- `scripts/build-catalog.ts`'s fingerprint uses the same expansion, so
  `npm run catalog` passes again without `CATALOG_ONLY` (a script change
  only; it makes the same requests an import does).

### 4. A refusal is shown (step 4)

A pure `biographyIndexStatus(book, nodes)` in `biography/service.ts` (or
reuse of `buildBiographyIndex`'s result, which already carries
`refusedBecause`, `examined`, `personCount`) feeds:

- **Settings → Reference works** (`ui/settings/ReferenceWorks.tsx`): each
  biographical work's row says "Name index: 7,713 entries" or "No name
  index: <reason>" (the reason as `buildIndex.ts:87-103` words it).
- **The biography sheet**: when a lookup finds nothing, or finds hits in
  fewer works than are imported, one line names the works with no index and
  links to that row. The sheet already reads every book and entry
  (`service.ts:54-61`), so this costs no extra read and `ReaderScreen` is
  untouched.

Nothing is stored: a refusal is recomputed from the contents (a regex over
13,854 lines at most), as it is today.

### 5. Re-read contents (step 3)

"Re-read contents" on a book's row fetches its contents only, from **the
book's own source** by default (Shamela's landing page and branches through
`expandContents`, or turath's file decoded by step 1), replaces the book's
contents rows, and rebuilds its name index. Pages, blocks, and the owner's
cards, marks and translations are not touched; block ids do not change, so
nothing anchored to them moves.

- **Storage:** `putTocNodes` is an upsert (`platform/storage/idbLibrary.ts:259-266`),
  so stale rows would survive. A new `StorageAdapter.replaceTocNodes(bookId,
  nodes)` clears the book's `tocNodes` by its `byBook` index and writes the
  new rows in one transaction (`idbLibrary.ts`, a delegate in
  `IdbStorageAdapter`, `ignored` in `ShareStorageAdapter` like
  `putTocNodes` at `share/ShareStorageAdapter.ts:150`). **Not a schema
  change**: no store, index or key path changes.
- **`tocNodeId` on blocks — ids are mapped, not assumed.** Before writing,
  the repair matches each new node to an existing one by its path of
  titles (folded) from the root plus its page, and a matched node keeps
  the existing id; an unmatched new node gets `toc${n}` with `n` above the
  highest number in any of the book's existing ids (not its highest order:
  after a repair the two differ), so no new id can collide with an old one.
  **`order` is reassigned in reading order** for every node, matched or
  new, and is independent of the id from then on (the id came from the
  order only when the book was created): `listTocNodes`
  (`idbLibrary.ts:273`), the share adapter's `listTocNodes` and
  `buildBiographyIndex`'s next-entry bound (`buildIndex.ts:122`) all sort
  on it, so a node nested into the middle of the book must sort there,
  not at the end. **An ambiguous match is no match:** two new or two old
  nodes with the same title path and page (siblings with one title on one
  page) are matched in sibling position only if both sides hold the same
  number of them; otherwise none of them is matched, which feeds the
  refusal below.
  Then it counts the existing nodes that some block's `tocNodeId` names and
  that found no match. **If that count is above zero the repair stops and
  says so** ("n sections your blocks point to are not in the new
  contents"), writing nothing, unless Q13 says blocks are written again.
  This covers both shapes the audit found (Design 3): a one-level book
  matches every old node; a depth-first-numbered book (Usd's export)
  matches by path, not order. For a turath book with no contents,
  its blocks have `tocNodeId: null` and keep it; the contents panel, jumps
  and the name index work, the card panel's Section scope does not. Writing
  every block again to fill it is Q13.
- **Then** `rebuildBiographyIndex` (`service.ts:30-44`) for a biographical
  work, and the result shown on the row (step 4).
- Mixing turath's contents into a Shamela-crawled book is possible (page
  ids agree; Usd measured equal: 8,148 = 8,148 lines, 7,713 = 7,713
  entries, the 30 lookups identical) but goes against the README's "one
  text per book" and `createBookFromPreview`'s guard (`importer.ts:145-151`).
  Q4.

### 6. The sheets (step 5)

`withHonorifics` moves from `BlockText.tsx` to its own file in
`ui/reader/` (verbatim, with its comment), and the biography sheet's entry
blocks, its candidate names and header, and the sharḥ card's matn and
passages render through it. Their Arabic gets the reader's font the way
`DictionarySheet.tsx:181` and `QuranTabs.tsx:40` do:
`'${settings.fontFamily}', 'Amiri', serif`. The `.honorific` CSS draws the
words, so Amiri's missing glyphs do not matter. The sheet's own
selection is not offset-mapped, so plain `expandHonorifics` would also do;
the shared renderer is chosen so the two surfaces look like the reader.
If the owner confirms the mid-biography opening was in Usd (Q1), the
sheet's scroll is reset to the top when another candidate is chosen — the
one candidate cause found by reading (the panel body keeps its scroll
across `setChosen`); otherwise that is left.

### 7. The entry cutter (step 6)

A pure `biography/entryCut.ts`, the script's measured rule made app code:

- **Start:** the first block, of any type but `footnote`, on the entry's
  contents page or the next, that **opens with the entry's own number**
  («N -», «N-», «[N -», and the lettered forms below) and contains the first
  word of its contents name (folded, «ابو», «ام», «بن» skipped).
- **End:** just before the block that opens with the **next indexed
  entry's** number. Footnotes in range are kept apart and shown after the
  entry under a rule.
- **Lettered numbers:** `entryNumberOf` reads «N ز-», «N م-», «N أ-», «N ب-»
  and «N [(١)]-», and the key keeps the letter («٤٨٠٠ز», «١٢٠١أ»), so
  al-Iṣāba's additions are entries and «١٢٠١ أ» and «١٢٠١ ب» stay apart.
  `isHeadingFor`'s digit-bounded pattern (`service.ts:302`) moves into the
  cutter with the letter.
- **The next entry's number** is stored on each entry as an optional
  `nextEntryNumber` when the index is built. An optional value field in rows
  of an existing store — **not a schema change** (trap 6, the owner's
  ruling in `docs/plans/selection.md` Q13).
- **A derivation version**, `BIOGRAPHY_INDEX_VERSION`, stored on each entry
  as an optional `derivation` field: `ensureBiographyIndexes` rebuilds a
  work whose entries are older. Without it no existing tablet would ever
  see this step (`service.ts:130-131` skips any work with entries).
- **Bounds:** read from the contents page to the next entry's contents page
  plus one, not a fixed 40; a safety cap of 100 pages, logged when hit
  (Siyar's measured maximum is 61; the prototype's 60-page bound missed two
  of the 30 names).
- **Fallbacks kept:** a work that does not number its entries uses today's
  heading-by-name rule; a start not found keeps `anchored: false` and its
  notice. The retrieval log records the start block, the end block and why
  it stopped.

Rejected: cutting at index time and storing block ids (`blockIds` exists
and is unused, `types/biography.ts:43-44`). Siyar on the tablet is still
being crawled (6,957 of 14,211 pages in the export), so an index-time cut
would be missing for half the work and need rebuilding as pages arrive; an
open-time cut reads two to seven pages and costs nothing extra.

### 8. Names and ranking (step 7)

- **Name-line aliases:** the entry's name line (Usd: after the sigla «ب د
  ع» etc. and the colon, to the first «،» or «.»; al-Iṣāba and Siyar: the
  heading plus the next line) and its «وهو …» clause, indexed as `full` and
  `ism-nasab` aliases. These need the entry's first blocks, so they are
  built in a **body pass**: one read of each entry's start page, run from
  Settings → Reference works ("Rebuild name index", with progress) and after
  a repair, never on reader open. The contents pass stays what the reader
  runs lazily.
- **Article-insensitive:** a token with «ال» on one side only matches
  («العرباض» / «عرباض»), at the ism and the father's name.
- **Length tie-break:** within a match kind, longer entries first
  (`endPageIndex − pageIndex`), alphabetical after that.
- **Short names** («أنس», «جابر», «ابن عمر»): Q6. Whatever is chosen only
  reorders; nothing is auto-picked.

### 9. Sharḥ (steps 8 and 9)

- **Step 8, generic shingles:** ask `searchBlocksLoose` for
  `PER_SHINGLE_LIMIT + 1`; a shingle that returns more than the limit is
  dropped instead of contributing its first 40 blocks. A dropped shingle is
  not counted in "N of M passages matched" and is named in the retrieval
  log. Measured *together with* leaving the front matter out
  (`SHARH_DROP_GENERIC=1 SHARH_BODY_ONLY=1`): Fatḥ right 20 → 21, wrong 4 →
  2; al-Minhāj right 13 → 13, wrong 5 → 2; 3 ḥadīth present in a book now
  return nothing. Dropping alone was **not** measured; it is measured first
  (Q9), and front-matter exclusion is added only if it adds to it.
- **Step 9, the book's own unit,** chosen by the shapes the book prints, not
  by its Shamela id, so the recorded "Nothing here names a work"
  (`sharh.ts:37-43`) stands:
  - a book whose commentary paragraphs open «[N]» (al-Minhāj): the unit is
    «[N]» to the next «[N]»;
  - a book that prints «N - حدثنا …» ḥadīth followed by «قوله» lemmas (Fatḥ):
    the unit runs from the matched ḥadīth through its bāb's «قوله» run to the
    next bāb's first ḥadīth; within it, the lemma paragraphs that quote three
    or more words of this matn come first (Q7);
  - anything else: today's rule.
  - No block cap; a page bound (20 pages, logged when hit), and **"Open in
    the book"** at the unit's start.
- **Opening a book at a block** (step 9a): the `reader` route gains an
  optional block id (`app/router.ts` `Route`, `hrefFor`, `parseHash`;
  `App.tsx`), and `ReaderScreen` jumps there once after loading through the
  existing jump (`useReaderNavigation`), without saving a reading position
  until the reader scrolls. The sharḥ card keeps the commentary's start
  block as an optional `sourceStartBlockId` on `SharhCard` — an optional
  value field in an existing store, not a schema change; old cards lack it
  and show no link.

### 10. The Companion profile (step 10)

**What it is.** Above the verbatim entry in the biography sheet, seven
fields in a fixed order: name and lineage, birth, Islam, battles, narrations
and achievements, distinctions, death. Each is either **one sentence of the
entry, verbatim**, with its ج/ص and how it was chosen ("fixed phrase" or
"chosen by Gemini Flash-Lite"), and its English below it; or **"Not in this
entry."** Then **"Read the full entry"**, which shows the cut entry (step 6)
from its first line, its heading — never mid-page. A long entry (ʿUmar runs
32 pages in Usd; the 30 names run to 61 in Siyar) shows the same fields;
the full entry is rendered only when asked for.

**Inputs.** The cut entry's non-footnote blocks, split into sentences at
«.», «؟», «!» followed by space, each kept as `{ n, blockId, start, end,
pageIndex }` with offsets into `Block.text` itself (ligatures and all), so
the slice shown is the book's characters and the translation range is a
real range in the book. Numbered from 1; sentence 1 is the heading. A
splitting version, `SENTENCE_SPLIT_VERSION`, goes into the stored key.

**Fixed phrases first, where the audit shows them reliable.**

| Field | Rule | Evidence | Use |
| --- | --- | --- | --- |
| name and lineage | the name line (Design 8) | found in 28/28, 25/25, 28/28 cut entries | always, no model |
| death | strict «توفي/مات … سنة» | Usd 10 of 28 entries, **10/10 about the subject** by hand (often with «وقيل…» variants, which verbatim shows); al-Iṣāba 4/25 and Siyar 22/28 matched but **not hand-checked** | taken without the model once 10a has hand-checked al-Iṣāba's and Siyar's matches too (Q15) |
| Islam | «أسلم» | 11/13 on Usd: one is a name («… بن أسلم»), one another man's Islam | a candidate only; the model chooses |
| battles | «شهد بدراً» | 5/5 checked on Usd, one a negation («لم يشهد بدرا … وقيل شهد») | a candidate only, with a negation guard |
| birth, narrations, distinctions | none common and safe | broad patterns hit 4–28 entries, and the first broad «مات» was the subject's in only 2 of 8 (Usd), 4 of 7, 3 of 8 | the model chooses |

**The model call** (`translation/entryProfile.ts`, modelled on
`translation/hadithExcerpt.ts`, which already asks a model for sentence
numbers and shows the app's own slice): Gemini, model
`ENTRY_PROFILE_MODEL = GEMINI_DEFAULT_MODEL` in `translation/models.ts`
(today `GEMINI_3_5_FLASH_LITE`, `models.ts:230`, `:267`), one POST through
`postGemini` (`translation/gemini.ts:25`). The prompt gives the person's name
and the numbered sentences, and asks, per field, for the number of the one
sentence that states it **about this person**, or 0. `responseMimeType:
application/json` and a `responseSchema` of one integer per field (Gemini's
schema takes no `additionalProperties`; the precedent is
`hadithExcerpt.ts:78-80`). No Claude path is planned; if one is added, it is
a `strict: true` tool with `tool_choice: auto`, a prompt instruction and a
text fallback (trap 4), never a forced tool.

**Validation**, in pure code in `biography/` (not in the call):
each answer is an integer, 0 or 1…N; a non-name field may not be sentence 1;
for death, a fixed-phrase match wins and a different model choice is only
logged. Anything else makes that field "Not chosen (the answer failed a
check)", logged with the reason. A reply that does not parse, no key,
offline, or a 429 after `GEMINI_MAX_RETRIES` leaves the fixed-phrase fields
and says why the rest are empty; the verbatim entry is never held back.

**Translation** goes through the existing pipeline, not a new prompt: each
shown sentence is a range in the biography book (`startBlockId`,
`startOffset`, `endBlockId`, `endOffset` in one block), translated by
`translateOnCloud` (`ui/reader/cloudTranslation.ts:87`) on the quick
translation model (`QUICK_TRANSLATION_MODEL`), cached by the unchanged
`cacheKeyFor` (`translation/prompt.ts:173-197`) and stored as a
`QuickTranslation` row of the biography book (existing store, no schema
change), on one press of "Translate the fields" (Q12). Whether Reading mode
in that book ignores sentence-sized rows is checked in 10d before the
choice is final.

**Where results live** (Q10). Recommended: a new per-book store,
`entryProfiles`, keyed by `sha256(bookId | entryId | start block | end
block | hash of the cut's text | SENTENCE_SPLIT_VERSION | prompt version |
model)`, holding per field the chosen range, a copy of the sentence's text
(checked against the block before display, as vowelling is), how it was
chosen, and the call's usage. A different text, split, prompt or model is a
different key, so nothing stale is shown. **This is a schema change**
(trap 6; version 15 was since taken by `matnSharhLinks`, so this is 16, from
v15): `DB_VERSION` 14 → 15 with its history line; the `Schema` type and
a `STORES` entry with `onUpgrade: 'if-missing'`, `perBook: true` and a
`byBook` index; `getEntryProfile` / `putEntryProfile` in `idbReference.ts`
with delegates in `IdbStorageAdapter` and `ignored`/`undefined` in
`ShareStorageAdapter`; the `SameUnion` under `BOOK_STORES`; a place in
`idbLibrary.ts`'s `BOOK_DERIVED_STORES` (`:101`), so a replaced book drops
it; check D's `EXPECTED_BOOK_STORES`, `TODAY`, an `OLD_DATABASES` v14 entry
a scenario names, the expected version moved, a re-baseline; a label in
`ReceiveTransferScreen.tsx:48`'s list. Not in `WORK_STORES` unless the
owner says so. Rejected: an optional field on `biographyEntries` rows —
every index rebuild clears them (`service.ts:37`), and step 6 makes rebuilds
routine; session memory only — every reopen would pay again.

**Cost.** One call per entry, made when the owner opens the profile and
none is stored. Usage is recorded; `costOf` (`models.ts:389`) prices only
Claude models — `PRICES` has no Gemini entry — so the cost is shown as
tokens until the owner adds a Gemini price from Google's pricing page to
`models.ts` (Q3). No price is written in this plan.

**The API key** is read with `secrets.getProviderKey('gemini')`
(`services/secrets.ts:79-80`) at call time by the hook in `ui/reader/` and
handed to `postGemini`, which puts it in the `x-goog-api-key` header only.
It is not in the stored row, the retrieval log, an error message or a URL.
Check Q gains the call with a fake key. With no Gemini key the profile
shows the fixed-phrase fields and one line pointing to Settings → Keys →
Gemini (the key this call uses; FOUND_ISSUES 192 is the mistake to avoid).

**The recorded rule changes** (Q11): the sheet's "no model is called at any
point" becomes "no model writes a word; a model may choose which sentence
is shown, and the field says so". The footer at `BiographySheet.tsx:305-306`
changes with it. A new README section, "Biographies and commentaries",
becomes the design record (Design 13).

### 11. The Siyar variant (step 11)

Siyar's 5,889 entries cover every ṭabaqa, so its fields differ: name and
lineage, the sigla in its heading («(ع)», «(خ، م)»: adh-Dhahabī's own
record of who narrates in the Six), teachers («حدث عن», «سمع»), students
(«حدث عنه», «روى عنه»), grading words (the verdicts as printed, attributed
as printed), death (strict phrase: 22 of the 28 sampled names). Same call
shape, same store, its own field list and prompt version, measured as 10a
measures before anything ships. The four caliphs, in the sīra volumes and
unnumbered, need their own entries (a small table of their page ranges in
`biography/`, which is data about the book's structure, not its text) —
part of this step if the owner wants it.

### 12. Schema and cache keys, step by step

| Step | Schema (trap 6) | Cache keys (trap 5) |
| --- | --- | --- |
| 1, 2 | none | none: block ids and text unchanged; `tocNodeId` is not in `cacheKeyFor` |
| 3 | none: a new `StorageAdapter` method over the existing `tocNodes` store and index | none |
| 4, 5 | none | none (display only) |
| 6 | optional value fields `nextEntryNumber`, `derivation` on `biographyEntries` rows — not a schema change | none |
| 7 | aliases are an existing field's values | none |
| 8 | none | none (sharḥ cards are not translation-cached) |
| 9 | optional `sourceStartBlockId` on `sharhCards` rows — not a schema change; a route parameter | none |
| 10c | **new store `entryProfiles`: `DB_VERSION` 15**, every trap-6 item | the profile's own key is new and separate; `cacheKeyFor` untouched |
| 10d | none (existing `quickTranslations`) | translations keyed by the unchanged `cacheKeyFor` over each sentence's range |
| 11 | none (same store, own prompt version) | none |

### 13. Layers

`node scripts/check-layers.mjs` at e5f5d57: no cycle, all eleven rules hold.
Edges the steps add:

- step 1: **`ingest → services`** (the retrieval-log line for a turath file
  with no headings, `services/retrievalLog.ts`). Allowed; `services` imports
  only `lib` and `types`, so no cycle.
- step 3: **`ui/settings → ingest`** (the repair button calls `ingest`'s
  re-read). Allowed; `ingest` imports no UI, so no cycle. As built, also
  **`ui → ingest`, `ui → biography`, `ui → dictionary`** (the shared hook
  `ui/useRereadContents.ts`, which rebuilds the name or root index after
  the write, since `ingest` imports neither). Allowed; no cycle.
- step 6: **`biography → lib`** if the cutter folds with `lib/arabic`
  directly (today it folds through `retrieval/narrator`'s `foldName`).
  Allowed (domain may import `lib`).
- step 9a: none (`ui/reader → app` exists).
- step 10: none, **provided `biography` never imports `translation`**:
  `translation → quran` (type-only) and `quran → biography` already exist,
  and check L counts type-only imports, so `biography → translation` would
  be a directory cycle. The call takes plain numbered sentences and lives in
  `translation/`; the checks live in `biography/`; the hook in `ui/reader/`
  (which imports both already) joins them.

No step breaks a rule in `docs/refactor/layers.json`.

## Steps

| Step | Branch | Files | What changes | Checks | Risk |
| --- | --- | --- | --- | --- | --- |
| 0 | `claude/reference-audit` | `scripts/measure-reference-works.ts`, `referenceWorks.ts`, `fontCoverage.ts`, `package.json`, `docs/refactor/FOUND_ISSUES.md`, `docs/STATUS.md`, this plan | the audit's scripts (if kept, Q16) and its npm script; FOUND_ISSUES entries for every bug found; STATUS rows | T B L, docs:map --check, C, X | low |
| 1 | `claude/turath-keys` | `ingest/turathBook.ts`, `ingest/turathImport.ts`, `scripts/verify-parsers.ts`, `scripts/referenceWorks.ts` | keys by shape; a log line for a file with no headings; a new-layout fixture; the script's shift removed | T B L, **V** (owner's PC), measure `bio`, docs:map, C, X; M: fast import a biography | low |
| 2 | `claude/contents-depth` | `shamela/parseBook.ts`, `ingest/importer.ts` (+ `expandContents`), `ui/ImportScreen.tsx`, `catalog/importBatch.ts`, `scripts/build-catalog.ts`, `scripts/verify-parsers.ts` | expander `A`/`BUTTON`; branches to any depth, breadth-first, rate-limited, with progress; catalog fingerprint | T B L, **V** with recorded fixtures, a live preview count on the PC, `npm run catalog` (owner), C, X; M: preview on the tablet | medium: request volume against Shamela |
| 4 | `claude/bio-index-status` | `biography/service.ts`, `ui/settings/ReferenceWorks.tsx`, `ui/reader/BiographySheet.tsx` | each work's index count or refusal and reason, in Settings and in the sheet | T B L, V, U (if a captured screen changes), C, X; M | low |
| 3 | `claude/reread-contents` | `ingest/` (re-read), `platform/storage/{StorageAdapter,IdbStorageAdapter,idbLibrary}.ts`, `share/ShareStorageAdapter.ts`, `ui/settings/ReferenceWorks.tsx` (and the Library menu, Q14), `scripts/verify-storage*.{mjs,ts}`, `docs/refactor/phase4/storage.json` | "Re-read contents": fetch contents only, `replaceTocNodes`, rebuild the name index | T B L, **D** (new method's rows, other stores untouched; re-baseline), V, `verify:library` if the menu changes, C, X; M: repair the tablet's Siyar and al-Iṣāba | medium: writes to a book with the owner's work on it |
| 5 | `claude/sheet-honorifics` | `ui/reader/BlockText.tsx` → `ui/reader/HonorificText.tsx` (move), `BiographySheet.tsx`, `SharhCardView.tsx` | honorifics as words; the reader's font; scroll reset if Q1 says Usd | T B L, **U** (re-baseline only the captures that show these), R, C, `measure glyphs`, X; **M: the glyphs on the tablet, Chrome and DuckDuckGo** | low |
| 6 | `claude/entry-cutter` | `biography/{entryCut,buildIndex,service}.ts`, `types/biography.ts`, `ui/reader/BiographySheet.tsx`, `scripts/verify-parsers.ts`, the measurement script | the cutter at open time; lettered numbers with the letter in the key; `nextEntryNumber`, `derivation`; bounds | T B L, **V** (synthetic cases), measure `bio`, C, X; M: the 30 names on the tablet | medium |
| 7 | `claude/bio-aliases` | `biography/{names,buildIndex,lookup,service}.ts`, `ui/settings/ReferenceWorks.tsx` | name-line aliases (body pass), article-insensitive match, length tie-break | T B L, V, measure `bio`, C, X; M: body-pass time on the tablet | medium: index build time |
| 8 | `claude/sharh-generic` | `retrieval/sharh.ts`, `scripts/verify-parsers.ts` | drop a shingle that matches more than the limit | T B L, V, measure `sharh` (both variants), X | low |
| 9 | `claude/sharh-units` | 9a: `app/router.ts`, `App.tsx`, `ui/reader/ReaderScreen.tsx`, `useReaderNavigation.ts`; 9b: `retrieval/sharh.ts`, `types/cards.ts`, `ui/reader/{useSharh.ts,SharhCardView.tsx}` | 9a open a book at a block; 9b the unit cut, lemma order, "Open in the book" | T B L, **R S** (9a), V, measure `sharh`, D (unchanged), U, C, X; M | medium–high |
| 10a | `claude/profile-measure` | the measurement script only | the Flash-Lite coverage run on 30 names × 3 works, after the owner's approval | the measurement; the owner's hand check | low (cost, Q3) |
| 10b | `claude/companion-profile` | `biography/{entrySentences,profileFields}.ts`, `ui/reader/BiographySheet.tsx` (+ a profile view) | sentences, fixed phrases, the layout, "Not in this entry", "Read the full entry" — no model | T B L, V, U, C, X; M | low |
| 10c | same branch | `translation/{entryProfile,models}.ts`, `ui/reader/useEntryProfile.ts`, the storage files, `ReceiveTransferScreen.tsx`, `scripts/verify-requests.ts`, `scripts/verify-storage*`, both record files | the Gemini chooser, validation, the `entryProfiles` store (`DB_VERSION` 15) | T B L, **Q** (new call, fake key), **D** (new store; re-baseline), V, C, X; M | high: schema |
| 10d | same branch | `ui/reader/useEntryProfile.ts`, `cloudTranslation.ts` (caller only) | translation of the shown sentences | T B L, **P**, Q, C, X; M | medium |
| 11 | `claude/siyar-profile` | `biography/profileFields.ts`, prompt version | the Siyar fields; the caliphs (if wanted) | as 10a–10c, no schema change | medium |

## Per step

### Step 0 — record the audit

- Commit the three scripts and `measure:reference-works` (Q16). Correct the
  shift comment in `referenceWorks.ts:104-112`, which says "symptom B" for
  what the audit calls cause C. The scripts print to
  `local-data/results/` and read only gitignored data; the sample list
  holds the 30 names as Riyāḍ prints them and no book text.
- **FOUND_ISSUES**, numbered from the next free number on `main` when the
  PR is opened (207 at e5f5d57; 195–197 are absent here, presumably reserved
  on another branch — check first). The five the owner named, then the
  rest the audit found:
  1. turath's rebuilt files shift every key from `author_id` on; the fast
     import stores no contents (measured).
  2. Collapsed contents are expanded one level only (measured; Siyar 106
     lines, al-Iṣāba inferred).
  3. al-Iṣāba's «N ز-», «N م-», «N أ-», «N ب-», «N [(١)]-» entries read as
     unnumbered; 2,013 dropped; the number alone is not unique (measured).
  4. The biography sheet and the sharḥ card print honorific signs raw, in
     the system font (by reading; the glyph coverage measured; the visible
     effect tablet-only). Cross-referenced to 182, which lists the other
     surfaces.
  5. The comment on `HONORIFIC_LIGATURES` says Shamela's text has none;
     the crawled Usd and Fatḥ do (measured).
  6. The entry reader anchors only on `chapter_title`, and caps an entry at
     40 pages (measured).
  7. A refused index's reason is computed and dropped
     (`ReaderScreen.tsx:389`), and an existing index is never rebuilt when
     the derivation changes (by reading).
  8. Sharḥ: generic shingles keep their first 40 hits in book order
     (measured).
  9. Sharḥ: every card is cut at 60 blocks, not at a unit (measured).
  10. (By reading, unconfirmed) the biography sheet keeps its scroll when
      another candidate is chosen.
- STATUS: the "Narrator and Companion biographies" row (now empty in its
  last column, `docs/STATUS.md:86`) gets "plan `docs/plans/reference-works.md`
  (draft)"; the "Fast import" row (`:73`) gets the new issue; "Open found
  issues" moves.
- Checks: T B L, `docs:map -- --check` and `-- --issues`, C, X.

### Step 1 — turath keys by shape

- `decodeKeys` / `decodeTurathBook` (`turathBook.ts:47-120`) as Design 2.
  `KEY_NAMES` keeps the names `meta` needs, with a comment saying why the
  rest are found by shape and when the shift was seen.
- `turathImport.ts`: the retrieval-log line for "pages but no headings".
- Check V: the recorded 9260 file still gives 357 headings (`verify-parsers.ts:10056-10062`);
  a **new-layout file recorded on the owner's PC** — turath's 1110 file
  from `local-data/turath/1110.json` (11.2 MB) copied to
  `fixtures/sources/turath/file-books-v3-1110.json`, or a smaller book in
  the new layout if one exists — gives 8,148 headings; two tiny inline
  objects, one per layout, with no book text, give the same headings.
- `scripts/referenceWorks.ts`: `shiftedKeys` removed, so the measurement
  runs the app's decoding. Expected from `measure -- bio`: 1110 turath 8,148
  lines / 7,713 entries, 9767 turath 13,854 / 9,971, 10906 turath 6,162 /
  5,889 — what the audit got with the shift.
- README, "Fast import from turath.io", the "Conversion" bullet ("keys
  decoded (single diacritics U+064B–U+065F …)") says how keys are read
  now. STATUS "Fast import" row. FOUND_ISSUES entry 1 marked fixed.
- **Owner:** V on the PC; on the tablet, fast-import a short book whose
  file has the new layout and see its contents panel (M). Books already
  fast-imported stay without contents until step 3.

### Step 2 — contents to any depth

- 2a `parseBook.ts`: the expander as `A` or `BUTTON`; `parseTocBranch`
  returns `{ nodes, collapsedBranches }`. Callers: `importer.ts:112`,
  `verify-parsers.ts:1331-1339`.
- 2b `ingest/`: `expandContents` (Design 3), used by `fetchBookPreview`;
  progress and Cancel on `ImportScreen` and in the catalog batch's row.
- 2c `scripts/build-catalog.ts`: the fingerprint expands branches the same
  way.
- Check V: **recorded on the owner's PC through the dev proxy** — 1110's
  landing page in the new markup and one al-Iṣāba branch whose children are
  themselves collapsed (two to five requests); cases: the button is found,
  a nested branch is queued, breadth-first order keeps the first level's
  order numbers, 12145's existing branch fixture still parses. Synthetic
  inline HTML for both expander forms.
- A live preview on the PC (dev proxy): Usd 8,148 lines in ≈379 branch
  requests, Siyar 6,162 in ≈109, al-Iṣāba 13,854 in ≈1,376, and the time
  each took — the catalog's fingerprints, now reached by the importer.
- README "Notes on the Shamela markup" (the collapsed-contents bullet,
  `README.md:117-119`) and the catalog paragraph on `CATALOG_ONLY`
  (`README.md:2439-2444`); ARCHITECTURE flow 3's `preview` box (contents expanded,
  paced); STATUS "Shamela import" row; FOUND_ISSUES 193 and entry 2 fixed.
- **Owner:** V; `npm run catalog`; a preview of al-Iṣāba on the tablet,
  timed (M).

### Step 4 — show a refusal

- Design 4. Callers of `ensureBiographyIndexes` unchanged.
- Check U captures `reader-biography` (the sheet with no work imported,
  `scripts/verify-markup.mjs:137-138`); if the new line shows there, its
  capture is re-baselined with the owner's OK, and nothing else may change.
- The new README section "Biographies and commentaries" starts here (what
  the index is built from, the refusal and where it is shown), and grows
  with each later step.
- **Owner:** on the tablet before step 3, Settings → Reference works should
  name Siyar's refusal ("Only 81 of 106 …") and, if the inference holds,
  al-Iṣāba's.

### Step 3 — re-read contents

- Design 5. The re-read lives in `ingest/` beside `expandContents` and
  `downloadTurathBook`; the button on the Reference works row (and the
  Library menu, Q14) calls it, then `rebuildBiographyIndex`.
- Check D: a scenario for `replaceTocNodes` (the book's rows replaced, other
  books' and every other store's rows untouched, the share adapter
  ignoring it); re-baseline `storage.json` for the new scenario only.
  *As built:* `family/before-init` and `share-adapter` were re-baselined
  too, as both list every adapter method; the two contents shapes (R4) are
  tested in check V on `mapContents`, and on the owner's exports of Siyar
  and Usd, rather than as D scenarios, since D stores rows and the mapping
  is a pure function.
- The id mapping (Design 5) tested on synthetic contents in both shapes
  (one-level, and depth-first-numbered like Usd's export) and on a book
  where a referenced node disappears, which must refuse and write nothing;
  they assert that `order` follows reading order after the repair, and that
  same-title siblings on one page with unequal counts are left unmatched.
- FOUND_ISSUES: a new entry for Q13's "no for now": a repair refuses when
  a section some block points to has no match, and a turath book that had
  no contents keeps `tocNodeId: null` on its blocks (the Section scope does
  not work there); fixed only if the owner later wants blocks written again.
- ARCHITECTURE flow 3 gains the repair as a second entry to "contents";
  STATUS row; README section.
- **Owner:** repair the tablet's Siyar (expected 106 → 6,162 lines, 0 →
  5,889 entries) and al-Iṣāba (→ 13,854 lines; 9,971 entries, ≈11,984 after
  step 6), timed; check that a card or mark in a repaired book still opens
  where it did (M).

### Step 5 — the sheets

- Design 6. The move of `withHonorifics` is its own commit (structure
  only, comment verbatim), then the two callers.
- Check U: re-baseline only captures that show these surfaces, with the
  owner's OK; R for the sheet's handle. `measure -- glyphs` is unchanged
  (it measures fonts, not the app); it is the record of which signs need
  the words.
- FOUND_ISSUES entries 4 and 5 fixed (5 is the comment, corrected here).
- Rendering through `withHonorifics` brings FOUND_ISSUES 190 to the sheets:
  the drawn words cannot be highlighted, hit-tested or double-tapped. The
  sheets have no selection-to-card path today, so nothing is lost there,
  but the PR says so and 190's entry names the two new surfaces.
- **Owner — tablet only:** a turath-imported Usd entry and a Fatḥ card in
  Chrome and in DuckDuckGo show «رضي الله عنه» as words, in the reader's
  font. Nothing else can show this.

### Step 6 — the entry cutter

- Design 7. Callers of `entryBlocks`: `BiographySheet.tsx:90`, check V
  (`scripts/verify-parsers.ts:3728` and `:3857`) and the measurement
  script. `looksLikeEntryHeading` (`buildIndex.ts:173-175`) is
  used by the end loop it replaces; removed only if nothing else calls it.
- Check V: synthetic pages (no book text) for a heading typed `body` with a
  footnote marker, a «*» and sigla heading, a lettered «ز» entry between two
  numbered ones, «١٢٠١ أ» and «١٢٠١ ب», an entry longer than 40 pages, a
  work with no numbers; the existing «٣٨٣٠» cases (`verify-parsers.ts:3627-3677`)
  still pass.
- The measurement script's `cutEntry` is replaced by the app's, so it
  measures what ships. **Expected:** 200 random — Usd 200/200, al-Iṣāba
  200/200, Siyar 199/200 (start found), next entry found 200/200/197; the
  30 names — start 28/28, 25/25, 28/28, end 28/28, 25/25, 26/28; al-Iṣāba
  indexed 9,971 → ≈11,984. Because the prototype could not see «ز» lines,
  al-Iṣāba's "no stray numbered line" must be re-read with them; a drop
  there is a finding, not a pass.
- If Q17 allows, the four missing al-Iṣāba entries are compared with
  Shamela's pages (a handful of requests).
- FOUND_ISSUES entries 3 and 6 fixed.
- **Owner:** V; on the tablet, the names that opened mid-page (Q1) (M).

### Step 7 — names and ranking

- Design 8. The body pass's progress and time are shown on the Reference
  works row.
- **Expected** (`measure -- bio`): lookups found Usd 26 → 28 of 28,
  al-Iṣāba 25 → 25, Siyar 26 → 26; right person in the first three, by
  length, 19 → 22, 17 → 20, 17 → 20.
- Short names per Q6, as its own commit or deferred.
- **Owner:** the body pass's time for the three works on the tablet (M).

### Step 8 — drop generic shingles

- Design 9. Check V (`verify-parsers.ts:4019-4167`): a shingle that matches
  more than the limit is dropped and does not count as tried.
- Measure `sharh` with `SHARH_DROP_GENERIC=1` alone and with
  `SHARH_BODY_ONLY=1` too; the PR shows both against the audit's table.
- FOUND_ISSUES entry 8 fixed.

### Step 9 — the commentary's own unit

- 9a (its own commit): the route and the jump. Checks R and S (trap 7); a
  jump from a link lands on the block on both tablet profiles.
- 9b: Design 9. Check V with synthetic Fatḥ-shaped and Minhāj-shaped pages.
  Measure `sharh`: no card cut by a block cap; the share of shown blocks
  quoting the matn, against 21% / 38% now; for each right hit, whether the
  first paragraph shown quotes the matn.
- README section; STATUS; FOUND_ISSUES entry 9 fixed.
- **Owner:** V; cards for a few Riyāḍ ḥadīth on the tablet, and "Open in the
  book" (M).

### Step 10a — measure the profile's coverage (owner-approved)

- Only after Q3's yes. The key is loaded only through
  `scripts/repro-lib.mjs` (`loadKeys`), which the owner's rule makes the one
  reader of `local-data/keys.json`, after `assertDataIgnored`; every line
  the script prints or writes goes through `redactor`, and `assertNoKeyIn`
  reads `local-data/results/` back at the end. No environment variable. Node
  sends the key to Google's Gemini endpoint only, a host the script names
  itself — the second exception to "nowhere else", after `repro-compare.mjs`'
  judge, and it exists only if Q3 says yes. The script sends the cut entries of the 30 names in the
  three works (Usd 28, al-Iṣāba 25, Siyar 28) through the same request body
  10c will send. Output per field per work: answered, "none", invalid;
  each chosen sentence listed for the owner's hand check (subject right?
  field right?); tokens per entry, and the longest entries' prompt sizes,
  which decide the long-entry bound (Q15).
  Results stay in `local-data/results/`.
- Ships nothing. The owner reads the list and says which fields go to the
  model, which to phrases, and which are dropped.

### Step 10b — the profile without a model

- Sentences, the name line, the strict death phrase (if Q15 allows), the
  layout, "Not in this entry", "Read the full entry". Every field the model
  would fill says "Not chosen yet" until 10c.
- Check U for the sheet with a synthetic biographical book (the Playwright
  scripts build one; no real entry in a screenshot). STATUS, README.

### Step 10c — the chooser and its store

- Design 10. Check Q gains the request (fake key in `x-goog-api-key` only;
  a 429 retried; a reply that fails validation); `requests.json` gains
  entries and nothing else changes. Check D: the new store end to end
  (trap 6's whole list) and a re-baseline.
- `docs/STATUS.md` notes **both tablets on this version before a whole-tablet
  transfer** (the transfer refuses a different schema version).
- ARCHITECTURE: a short flow, "Biography: lookup, cut, profile".

### Step 10d — the fields' translations

- Design 10, Translation. Check P must stay identical (this adds a caller,
  not a pipeline change); Q for the requests. Reading mode in the
  biography book is opened in the PR's screenshots to show sentence rows do
  not appear as paragraph translations, or the row kind is changed per
  Q12's alternative.

### Step 11 — Siyar

- Design 11, measured as 10a first.

## Checks

| Check | When | Where |
| --- | --- | --- |
| T `npm run typecheck`, B `npm run build` | every commit | here |
| L `npm run layers -- --check`; `npm run docs:map -- --check` | every commit; steps 3, 6, 10 add edges (Design 13) | here |
| C `npm run verify:contrast` | every PR (the deploy runs it) | here |
| X `torjuman-reviewer` | every commit, before the next step | here |
| **V** `npm run verify` | steps 1, 2, 4, 6, 7, 8, 9, 10b — anything in `shamela/`, `ingest/`, `biography/`, `retrieval/`, `lib/` | **owner's PC** (this PC has `fixtures/`; a cloud session fails at once on its absence) |
| D `npm run verify:storage` | steps 3, 9 (unchanged), 10c | here |
| U `npm run verify:markup` | steps 4, 5, 9, 10b (~13 min) | here |
| R `npm run verify:reader`, S `npm run verify:selection` | steps 5 (R), 9a (both) | here |
| Q `npm run verify:requests` | steps 10c, 10d | here |
| P `npm run verify:translate` | step 10d | here |
| `npm run verify:library` | step 3, if the Library menu changes | here |
| `npm run measure:reference-works -- bio / sharh / glyphs` | steps 1, 6, 7 (`bio`), 8, 9 (`sharh`), 5 (`glyphs`); 10a | **owner's PC** (reads `local-data/`) |
| `npm run catalog` | step 2 | owner's PC (live Shamela) |
| M the staged build on the tablet | steps 1, 2, 3, 4, 5, 6, 7, 9, 10 | **tablet**, Chrome and DuckDuckGo |

Only the tablet can show: whether the honorific signs draw (step 5), the
time of a deep contents expansion and of the body pass, the repair on the
owner's real copies, and where an entry opens on the tablet's own data.

## Risks

- **R1 Shamela changes its markup again.** Caught by check V's recorded
  pages (step 2), the catalog fingerprint (2c), and the preview's progress
  count against the catalog's line count.
- **R2 turath changes its layout again.** By-shape decoding survives a
  renumbering; a file with pages and no headings is logged (step 1); V
  carries both layouts.
- **R3 Request volume against Shamela.** ≈1,376 requests for al-Iṣāba.
  The crawl's rate limiter and Retry-After apply; Q5 decides when it runs.
  Caught by the preview's own counts and any 429 in the log.
- **R4 The repair writes to a book carrying the owner's work.** Only
  `tocNodes` rows change; check D asserts every other store is untouched;
  existing node ids are kept by matching (title path and page), never by
  order, and the repair refuses when a node some block points to has no
  match (Design 5); check D gets both shapes — a one-level book and a
  depth-first-numbered one — as scenarios; the owner checks a card and a
  mark after repairing (M).
- **R4b When Shamela's contents markup changed is not settled.** The
  catalog runs of 2026-08-29 and 2026-09-03 recorded Siyar 6,162 and
  al-Iṣāba 13,854 lines from the landing page alone (`build-catalog.ts`
  counts no branches and writes nothing on a drift over 5%), so both landing
  pages listed their whole trees then; yet the owner's Siyar crawl of
  2026-09-10 has the one-level shape. Either the page differed by request
  (direct or through the proxy) or something else changed. Cause A and
  FOUND_ISSUES 193's account rest on this; Q2's exports and step 2's
  recorded landing pages should settle it before step 3 relies on either
  shape.
- **R5 Index builds take time on the tablet.** The contents pass stays
  cheap (13,854 lines at most); the body pass runs only on demand, with
  progress; its time is an owner measurement (step 7).
- **R6 The cutter meets shapes the audit never saw.** No usable crawled
  al-Iṣāba or Siyar existed; Shamela's HTML may type headings differently
  (the cutter ignores type, so it should not matter). Caught by Q2's
  exports, the retrieval log's start/end lines, and `anchored: false`'s
  notice, which stays.
- **R7 Lettered keys break a comparison** (the heading pattern, `#N` on the
  candidate row). V's synthetic cases.
- **R8 Dropping generic shingles loses three ḥadīth** that a book does
  contain. Measured; the owner accepts it or not (Q9); the notice already
  says nothing was found rather than showing a wrong passage.
- **R9 A unit's end is misread** (Fatḥ's bāb boundary). The page bound, the
  log, and "Open in the book".
- **R10 The model picks a sentence about someone else** (another man's
  death or Islam — the audit's broad phrases did, often). Every field shows
  its sentence verbatim with its page and "chosen by Gemini"; validation
  rejects impossible answers; 10a's hand check measures the rate before
  anything ships.
- **R11 An API key leaks.** Read at call time only; check Q asserts it is
  only in its header; the reviewer reads the row, the log and every error
  path.
- **R12 A new store and the whole-tablet transfer.** Different versions are
  refused; STATUS says both tablets update first; check D covers the
  upgrade from v14.
- **R13 Book text in the public repository.** Fixtures stay in the
  gitignored `fixtures/`; V's inline cases and every screenshot use
  synthetic text; measurement outputs stay in `local-data/`.
- **R14 A directory cycle** through `biography → translation`. Check L
  fails on it; Design 13 places the call so it cannot arise.
- **R15 A U re-baseline hides an unintended change.** Only the named
  captures are re-recorded, and the reviewer compares them.
- **R16 The Gemini cost is unknown to the app** (`PRICES` has no Gemini
  entry). Tokens are recorded and shown; Q3.

## Questions

1. **Q1. Which book did the mid-biography opening happen in, and for which
   name?** Usd anchored 200/200 in measurement, so an Usd case points at
   the one candidate found by reading: the sheet keeps its scroll when
   another candidate is chosen. *Recommended:* tell us the book and name;
   if it was Usd, the scroll reset goes into step 5; if al-Iṣāba or Siyar,
   step 6 is the fix and nothing else is added.
2. **Q2. Will you send exports of the tablet's 9767 and 10906** (Library →
   Export book, into `local-data/`)? They would confirm causes A and B on
   the copies you actually have (the al-Iṣāba cause is inferred; neither
   copy's source is known). *Recommended:* yes, before step 3.
3. **Q3. May step 10a run Gemini Flash-Lite on the 30 names × 3 works**
   (81 cut entries, one call each) with your key from
   `local-data/keys.json`, loaded through `repro-lib.mjs`'s `loadKeys` and
   redaction — a second exception, beside `repro-compare.mjs`' judge, to
   that file's "read here and nowhere else" rule? `models.ts` holds no Gemini price, so the run can
   report tokens, not money; a price would come from Google's pricing page
   into `models.ts`. *Recommended:* yes; report tokens; add the price to
   `models.ts` only if you want the profile to show a cost.
4. **Q4. Does "Re-read contents" read from Shamela or from turath?**
   Shamela for a crawled book is its own source but ≈1,376 requests for
   al-Iṣāba; turath is one download (al-Iṣāba 14.8 MB, Siyar 45.6 MB,
   Usd 11.2 MB uncompressed) and matched Shamela exactly on Usd, but mixes
   sources against "one text per book". *Recommended:* the book's own
   source; turath for a Shamela book only as a second, labelled button on
   reference works, if you want speed.
5. **Q5. How many requests and minutes may al-Iṣāba's expansion take on the
   tablet, and where does it run?** ≈1,376 branch requests, ≈6 min at the
   crawl's best pace (8–10 min at the old fixed delay). In the preview it
   blocks the confirmation screen and restarts if the app closes; as the
   crawl's first stage it is resumable but needs the crawl state to know
   the contents are incomplete. *Recommended:* in the preview, with
   progress and Cancel, paced by the rate limiter — only three books need
   it, and turath's fast import (after step 1) gives the same contents in
   one request.
6. **Q6. Short names («أنس», «جابر», «ابن عمر»): a resolver from the reader
   book's own fuller mentions, or a list you keep?** *Recommended:* the
   resolver — a fuller form earlier in the same chapter of the reader's
   book ranks that person first, never picks him — measured on 9260 first;
   a kept list only if the resolver misses often. Deferred out of step 7
   if you prefer.
7. **Q7. The sharḥ card's layout: the lemma paragraphs that quote this
   matn first, then the rest of the unit?** *Recommended:* yes; the rest
   under "The rest of the bāb", collapsed, with "Open in the book".
8. **Q8. Unit cutting now, and the number route parked?** The number route
   needs a Riyāḍ → al-Bukhārī/Muslim number table you trust. *Recommended:*
   units now (step 9); the number route only when such a table exists.
9. **Q9. Step 8: drop generic shingles alone, or with the front matter left
   out of the search?** Only the combination was measured (3 present ḥadīth
   then return nothing). (Since measured in step 0's re-run: dropping alone
   gives the same numbers as the combination — Fatḥ 21 right, 2 wrong;
   al-Minhāj 13 right, 2 wrong; the same 3 lost — so the front-matter rule
   adds nothing.) *Recommended:* measure dropping alone first; add
   the front-matter rule only if it improves on it.
10. **Q10. Where is the profile stored?** A new per-book store (`DB_VERSION`
    15, every trap-6 item, check D re-baselined), session memory, or a
    field on `biographyEntries` (lost on every rebuild). And in the work
    backup or not. *Recommended:* the new store, derived (dropped with the
    book), not in the work backup.
11. **Q11. The sheet's rule "no model is called" changes to "no model writes
    a word; a model may choose a sentence, and the field says so."
    Agreed?** *Recommended:* yes, with "fixed phrase" / "chosen by Gemini
    Flash-Lite" on each field and the footer reworded.
12. **Q12. The fields' translations: on one press, or automatically; stored
    as quick translations of the biography book, or as cards in it?** Cards
    would appear in that book's card panel. *Recommended:* one press;
    quick-translation rows, if 10d shows Reading mode ignores sentence-sized
    rows; otherwise cards.
13. **Q13. After a repair, write every block again to fill `tocNodeId`?**
    It matters for the card panel's Section scope in a turath book that had
    no contents, and it is the only way past the repair's refusal when a
    section some block points to has no match in the new contents (Design
    5). *Recommended:* no for now: refuse, and record it in FOUND_ISSUES;
    revisit if a refusal is ever seen on the owner's books.
14. **Q14. Where does "Re-read contents" live?** Every book fast-imported
    from a rebuilt turath file since v0.6.34 has no contents, not only the
    biographies. *Recommended:* the Library book menu for any book (check
    `verify:library` runs), and on the Reference works row beside the
    refusal — safe for books crawled before Shamela's markup change only
    because the repair maps ids by title path and page and refuses rather
    than strand a block (Design 5).
15. **Q15. Which fixed phrases ship without the model, and how long an entry
    goes to it in one call?** The strict death phrase was 10/10 on Usd,
    unchecked on al-Iṣāba and Siyar. *Recommended:* death by phrase in all
    three only after 10a's hand check of those matches; Islam and battles
    as candidates only; the one-call bound set from 10a's longest entries,
    with longer ones sent in windows.
16. **Q16. Do the measurement scripts and `measure:reference-works` stay in
    the repository?** They read only gitignored data and hold the 30 names,
    no book text. *Recommended:* yes, like `measure:turath-import`, with the
    prototypes replaced by app code as steps 6 and 10 land, and with
    `repro-lib.mjs`'s `assertDataIgnored` added so they refuse to start
    unless git ignores `local-data/`. If no, this plan's citations of
    `scripts/referenceWorks.ts` and `scripts/measure-reference-works.ts`
    lines point at files that exist only on the owner's PC.
17. **Q17. May step 6 fetch al-Iṣāba's pages for the four entries turath's
    file lacks** (Ibn ʿUmar, Ibn ʿAbbās, al-Nuʿmān b. Bashīr, Ibn ʿAmr), a
    few requests through the dev proxy? *Recommended:* yes; the comparison
    is recorded, any fix is separate.
18. **Q18. Siyar's four caliphs** (sīra volumes, unnumbered): give them
    entries in step 11 from a small page-range table, or leave them?
    *Recommended:* in step 11.

## Owner's answers

Given on 2026-12-05. The owner's reply took every recommendation from Q3 to
Q18 and spelled out several; it left Q1 and Q2 as unfilled template
placeholders, so those two are recorded as open.

1. **Q1 — open.** The book and name were not given; asked again before
   step 5. Until they are, this session's default (not the owner's word)
   is that step 5 adds no scroll reset.
2. **Q2 — skipped (2026-12-07).** Asked again before step 3; the owner,
   on a poor connection, put the tablet tests off and said to do as many
   steps as possible now. By then the tablet's al-Iṣāba was a turath import
   with its full contents, so only a crawled Siyar could have been
   exported. Step 3 is written against the shapes the audit measured; the
   owner's repair of a real book (step 3's M) is what checks it.
3. **Q3 — yes.** Step 10a may run Gemini Flash-Lite on the 81 cut entries
   with the key loaded through `repro-lib.mjs`; it reports tokens only; no
   Gemini price goes into `models.ts`.
4. **Q4 — the book's own source.** turath for a Shamela book is a second,
   labelled button on the Reference works row.
5. **Q5 — in the preview**, with progress and Cancel, paced by the rate
   limiter.
6. **Q6 — the resolver**, measured on 9260 first; a kept list only if it
   misses often.
7. **Q7 — yes:** the lemma paragraphs that quote this matn first; the rest
   under "The rest of the bāb", collapsed, with "Open in the book".
8. **Q8 — units now** (step 9); the number route parked until a trusted
   number table exists.
9. **Q9 — measure dropping generic shingles alone first**; the front-matter
   rule only if it improves on it.
10. **Q10 — the new per-book store** (`DB_VERSION` 15, every trap-6 item),
    derived and dropped with the book, **not in the work backup**.
11. **Q11 — agreed:** "no model writes a word; a model may choose a
    sentence, and the field says so", with each field's way of choosing
    shown and the footer reworded.
12. **Q12 — one press;** quick-translation rows if step 10d shows Reading
    mode ignores sentence-sized rows, otherwise cards.
13. **Q13 — no for now:** the repair refuses; recorded in FOUND_ISSUES.
14. **Q14 — the Library book menu for any book**, and the Reference works
    row beside the refusal.
15. **Q15 — death by phrase in all three works only after 10a's hand
    check;** Islam and battles as candidates only; the one-call bound from
    10a's longest entries, longer ones in windows.
16. **Q16 — keep the scripts** and `measure:reference-works`, with
    `assertDataIgnored` added.
17. **Q17 — yes:** step 6 may fetch al-Iṣāba's pages for the four missing
    entries through the dev proxy; the comparison is recorded, any fix is
    separate.
18. **Q18 — the caliphs in step 11**, from a small page-range table.

**Order.** Step 0 lands first, then step 1 (turath keys) as its own PR,
because the tester baseline waits on it; then the plan's order (2, 4, 3,
5, 6, 7, 8, 9, 10a–10d, 11).
