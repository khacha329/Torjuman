# Shared chapters: updated, by āyah range, and published from the tablet
Status: parts 1–3 approved by the owner, 2026-12-11 (answers at the end);
parts 1–2 built (steps 1–8 and 10; step 9 skipped by the owner, 2026-12-13).
Before step 11, the owner gets the exact commands for the KV namespaces and
the token. Part 4 (readers translating with the owner's Gemini key) is
approved, 2026-12-12 (answers at the end). Order since 2026-12-13: part 3
next, on a new branch from main; part 4 held until the owner says so. This
replaces Q44's answer (Owner's answers, "Order after step 8").
Base commit: e40db45   Branch: claude/share-updates

The owner's request of 2026-12-11. Line numbers are at e40db45. The storage
facts were checked by `torjuman-storage` and the ones this plan leans on
were read again for this plan. Part 3 (publishing from the tablet through the
proxy) was added by the owner the same day; its Worker facts are also
`torjuman-storage`'s, read again where this plan leans on them. Part 4 was
added on 2026-12-12; its line numbers are at b2b0e39.

## Goal

In the owner's words: "shared chapters for a tafsir book, updated as I
progress."

1. **"Update this share"**: publish a share again keeping its id and its key,
   so the link already handed out shows the new version. Covers what the
   visitor sees after an update, caching of the raw.githubusercontent file,
   and the `share:add` flow.
2. **"Share a rubʿ / ḥizb / sūrah"** by āyah range, for tafsir books whose
   contents do not mark them, with the boundaries taken from the muṣḥaf.
3. Keep the chapter-sized unit and the licensing reasoning in
   `src/share/bundle.ts`.
4. Test with a synthetic tafsir book, not a real one.
5. **Publish from the tablet** (Part 3, the owner's addition): a `/shares/`
   route on the proxy Worker, so a share is published, updated and withdrawn
   with no PC. See "Part 3" below; its own Goal, Design, Steps, Checks and
   Risks are there, and its questions are Q17–Q31.
6. **Readers translate** (Part 4, the owner's addition of 2026-12-12): a share
   can carry the owner's Gemini key, so whoever opens it reads it in Reading
   mode, with tap-to-translate and machine vowelling. See "Part 4" below; its
   questions are Q32–Q45. Approved 2026-12-12 (answers at the end).

**Done when (parts 1 and 2):**

- Settings → Published chapters has Update on each row it can rebuild; the
  share sheet can publish a picked range as an update of an existing link.
  An update writes `<same id>.bin`, sealed with the same key, and the
  record shows the revision and when it was updated.
- The link opened after the new file is on `main` (and the raw CDN has let go
  of the old one) shows the new cards and marks; nothing the visitor holds
  changes otherwise.
- `npm run share:add` says plainly when it replaces a published file and does
  so only when told (Q8).
- In a book whose verses are identified, the share sheet offers "By āyāt":
  a sūrah, a ḥizb or a rubʿ, mapped onto the book's paragraphs, within the
  cap the owner picks (Q2).
- A new Playwright check, `npm run verify:share`, publishes, updates and opens
  the link as a visitor on a synthetic tafsir book at both tablet sizes, and
  checks `share:add`. T, B, L, D, U, C green; V on the owner's PC; M on the
  tablet.

## What the docs say today (the owner asked to check)

The owner remembers README "Shared chapters" and CLAUDE.md saying that
republishing mints a new id. Read at e40db45:

- **README has no "Shared chapters" section.** Shares appear in passing: the
  work backup paragraph (README.md:903-917, the share record and its key) and
  "Shares and the status bar" (:1929-1945, theme only).
- **CLAUDE.md says nothing about republishing**; it names `share/` in the map
  only.
- The one place that says it: **docs/STATUS.md:83**, the "Shared chapters"
  row, "Next step: Republishing mints a new link". That describes today's
  code: `buildBundle` always calls `generateShareId()`
  (`share/buildBundle.ts:193`) and the sheet always calls
  `generateShareKey()` (`ui/reader/ShareChapter.tsx:175`).
- Two more texts touch it. `scripts/share-add.mjs:120-124` already expects
  "a republished chapter keeping its link" and replaces the file with only
  a log line, while its header says it "never overwrites without being told
  to" (:19). `platform/storage/StorageAdapter.ts:68-74` says a backup without
  share records would force shares to "be republished under new ids,
  breaking links" — still true, and unchanged by this plan.
- `public/shares/README.md:35-36` says that after withdrawing, "the link stops
  working immediately". That is not quite true (Current state, Visitor), and
  is a FOUND_ISSUES entry (step 10).

Lines that change: STATUS.md:83; `scripts/share-add.mjs:19` and :113-124;
`public/shares/README.md` (a new "Updating one" section and :35-36 corrected
if Q5's answer allows it); a new README section "Shared chapters"; the
CLAUDE.md commands table (a `verify:share` row) and map (`quran/`, `share/`);
ARCHITECTURE.md flow 6's `share` box (:262). Part 3 adds its own (P3 step 15).

## Not doing

- No change to the file layout (`HSH2` header) or `SHARE_VERSION` (stays 1).
  New bundle fields are optional, and `isShareBundle` ignores fields it does
  not know (`share/bundle.ts:121-177`), so links already handed out keep
  working and older installed builds still open updated files.
- No IndexedDB schema change and no `DB_VERSION` bump (Design D6).
- No change to chapter mode's range picker (From = the chapter on screen,
  Through = up to 40 later nodes, `ShareChapter.tsx:137-167`), apart from
  the "Publish as" choice added to its preview.
- No juzʾ unit, unless Q13 asks for one.
- Parts 1 and 2 keep publishing deliberate. The app still downloads a file
  that the owner commits (`ShareChapter.tsx:30-38`). Part 3 adds a second,
  equally deliberate path through the proxy. Neither path publishes without
  a press.
- No real tafsir book in a check, a fixture or a screenshot. No QUL data
  shipped (`qul/` is gitignored, third-party).
- No fix to the fallback or to the ShareChapter comment mismatch without the
  owner's word (Q5, Q14). They are written up as FOUND_ISSUES.
- No tafsir `StructureProfile` and no genre folder. "By āyāt" depends on
  whether a book's verses are identified, not on its genre (Q10).

## Current state

**Id and key.** `generateShareId()` returns 16 random bytes as base64url
(`share/shareLink.ts:29-33`). `buildBundle` calls it at
`share/buildBundle.ts:193` and stamps `createdAt: Date.now()` at :202;
`BuildOptions` (:129-134) has no id input. The key is
`generateShareKey()`, 32 random bytes (`share/crypto.ts:126-129`), made in
`ShareChapter.tsx:175`. `sealBundle` (`crypto.ts:182-212`) does JSON, then
gzip, then AES-GCM with a fresh random 12-byte IV per call (:189) and the id
as AAD (:194). The file is `HSH2`, flags, id length, the id in clear, IV,
ciphertext. `openBundle` checks that the header id equals `bundle.id`
(:296). So sealing a new body under the same key and id is sound: AES-GCM
with random 96-bit IVs is safe for far more messages than a share will ever
have versions.

**Link.** `#/share/<id>/<key>`, all of it in the fragment
(`shareLink.ts:3-20`, :53-86).

**Publishing.** `ShareChapter.tsx:189-211` downloads `<id>.bin` through
`saveFile`, then `putShareRecord`. The comment at :194-195 says the record
is written "before the link is shown". It is written after the download and
before the link is shown, so the comment holds for the link, though a reader
takes it to mean before the file (FOUND_ISSUES, Q14). The Published panel
says the link works "as soon as GitHub has the file" (:415-416).

**Record.** `ShareRecord` (`types/share.ts:25-41`): id, key, title, bookId,
bookTitle, rangeLabel, createdAt, bytes, blocks, cards, marks. **No range
descriptor**, so nothing today can rebuild a share's range from its record.
Store `shareRecords` since v11 (`idbSchema.ts:58-60`, :141, :307,
`if-missing`). `putShareRecord` is a `put`, an upsert
(`idbWork.ts:244-249`). `listShareRecords` sorts by `createdAt`, newest
first (:251-254). The store is in `WORK_STORES` (`idbBackup.ts:33-34`), so it
goes in the work backup and the whole-tablet transfer. `types/share.ts:19-22`
calls the key "content, not a credential". `ShareStorageAdapter` ignores
`putShareRecord` (`ShareStorageAdapter.ts:464`). The Library's delete
confirmation reads the records (`ui/LibraryScreen.tsx:214-217`), and a record
outlives its book (FOUND_ISSUES 19).

**Settings.** `ui/settings/PublishedShares.tsx`: one row per record with
Copy link and Withdraw (:101-108). There is no Update.

**Where the files live, and how a visitor fetches them.** The files sit in
`public/shares/<id>.bin`. `.gitignore` (:75-97) denies everything in that
folder by default and lets `*.bin` back in. `shareUrls`
(`shareLink.ts:112-118`) lists the URLs in this order:

1. `VITE_SHARE_BASE_URL`, set at build time to
   `https://raw.githubusercontent.com/${GITHUB_REPOSITORY}/main/public/shares`
   (`vite.config.ts:274-283`);
2. the app's own copy, `BASE_URL/shares/<id>.bin` (:108-110). This is
   whatever the last `v*` deploy shipped, because the build copies `public/`
   into `dist/` and the deploy workflow does not leave it out.

`fetchBundle` uses `cache: 'no-cache'` (`loadShare.ts:60`) and moves to the
next URL on any non-OK status or network error (:58-69). The service worker
has no runtime caching rule (`vite.config.ts:409` onward) and leaves `.bin`
out of the precache (globPatterns :389). The bundle lives only in React
state (`ui/share/ShareScreen.tsx:54-107`). No visitor state is keyed by
share id: the reading position is ignored in a share
(`ShareStorageAdapter.ts:547-559`). A share goes live when its commit
reaches `main`; no tag is needed.

Two consequences for this plan:

- After an update, the visitor gets the new file once raw.githubusercontent
  serves it. The deployed copy is used only when raw fails (blocked network,
  rate limit, an error). Then it serves the version of the last release,
  which can be older.
- After a withdrawal, raw returns 404 and the loader falls through to the
  deployed copy. **The link keeps working until the next release**, contrary
  to `public/shares/README.md:35-36` and `PublishedShares.tsx:154` ("The link
  stops working then, not before"). This was found by reading, not measured.
  It is a FOUND_ISSUES entry and is not fixed here (Q5).

**The raw CDN's cache time is not known.** raw.githubusercontent is behind a
CDN. A `max-age` of a few minutes is commonly reported, but this plan has not
measured it. The owner runs one command (Checks, "Owner only") before step 3
fixes the wording the app shows.

**Format version.** `SHARE_VERSION = 1` (`bundle.ts:42-49`). `loadShare`
refuses any other version in either direction (`loadShare.ts:97-108`), so a
bump would break every link handed out. Optional fields need no bump.

**share:add.** `scripts/share-add.mjs` reads the id from the clear header
(:44-56) and writes `public/shares/<id>.bin` (:113). An identical file is
skipped (:116-119). A different file replaces the old one with a log line
(:120-124), contradicting the header (:19). The header holds only the id in
clear, so the script cannot say which file is newer without the key.

**Ranges.** `ShareRange = { blocks, label }` (`buildBundle.ts:27-33`), from
`chapterRange` (the TOC subtree, :64-74) or `orderRange` (:76-83). The
bundle carries the whole TOC (:185-189). Cards, marks and entities whose
start or end is outside the range are dropped (:12-18, :169-177).

**Āyah identity of a block,** three sources, none tafsir-specific:

- `InlineSpan` kinds `quran` and `quran_ref` with an optional
  `reference: "s:a"` (`types/book.ts:150-162`). The Shamela parser gives a
  verse the reference of the citation that follows it
  (`shamela/parsePage.ts:229-262`); turath imports do the same
  (`ingest/turathBook.ts:291-337`). A citation is a single āyah
  (`shamela/quranRefs.ts:73-90`).
- A block of type `quran` when the whole block is verse
  (`shamela/structure.ts:72-73`). The type carries no reference; its spans
  do.
- Entities `type: 'quran'`, reference `"s:a"` or `"s:a-s:a"`
  (`types/entities.ts:46-47`), detected over the whole book on first open
  (`quran/entityService.ts:235-263`), at least 4 words
  (`quranIndex.ts:71`).

There is no tafsir structure profile (`'generic' | 'hadith-commentary'`,
`types/reader.ts:4`). `Book.category` (`types/book.ts:16`) is the only genre
signal.

**The muṣḥaf.** `public/quran/uthmani.json` holds `{edition, source,
counts[114], ayat[6236]}` (`quranIndex.ts:154-161`, loaded at :750-765), built
by `scripts/build-quran-asset.mjs` from fawazahmed0/quran-api's Tanzil
Uthmānī edition. `QuranIndex` has `flatIndexOf`, `refAt` and `flatRangeOf`
(:272-307). **The bundled muṣḥaf index has no rubʿ, ḥizb or juzʾ
boundaries.** Sūrah boundaries follow from `counts`. Rubʿ and ḥizb need a new
table of the 240 rubʿ starts: every 4th is a ḥizb start and every 8th a juzʾ
start. As a TS constant that is about 1-2 KB. Sūrah names are in
`shamela/quranRefs.ts:10-60` (`surahName`). `quran` already imports
`shamela`.

**Tests.** Shares are tested only in `scripts/verify-parsers.ts:5313-~5857`
(check V, owner's PC): tocSubtree, chapterRange, buildBundle, seal and open,
`readShareId`. Check D covers `shareRecords`
(`verify-storage-harness.ts:215`, :256, :578-580, :978-982). Check U captures
the share dialog with no chapter on screen and Published chapters with three
seeded records (`verify-markup.mjs:156-158`, :188-192). It does not capture
the shared view (:225). No Playwright check publishes or opens a share. The
synthetic fixtures already carry a `quran_ref` span with `'20:114'`
(`scripts/selectionFixture.mjs:145`). The Playwright checks write rows
straight into IndexedDB with no test hook (`verify-library.mjs:9-10`).

**Layers.** `node scripts/check-layers.mjs` at e40db45: 272 files, 149
directory edges, no cycle, all 11 rules hold. `share` imports `lib`,
`platform/storage` (types only), `retrieval` and `types`.

## Design

### D1. Update keeps the id and the key and seals a new body

`BuildOptions` gains `previous?: { id: string; createdAt: number; revision:
number }`. With it, `buildBundle` uses `previous.id`, keeps `createdAt`, and
sets `updatedAt: Date.now()` and `revision: previous.revision + 1`. Without
it, nothing changes, except that `revision: 1` is written. `ShareBundle` gains
optional `updatedAt?: number` and `revision?: number`. A bundle without them
is revision 1. The caller seals with the record's key
(`fromBase64Url(record.key)`). `sealBundle` draws a fresh IV, as it does
today.

The core goes in a new `share/updateShare.ts`, used by both UIs:

- `rangeForRecord(storage, record)` returns the stored span's blocks.
- `rebuild(storage, record, range?)` builds with `previous` and seals with the
  stored key.
- `recordAfter(record, sealed, range)` returns the upserted record: same id,
  key and createdAt; new `updatedAt`, `revision`, counts, bytes, and the
  descriptor.

As built (steps 3 and 4): `rangeForRecord` is as above, with the checks in
D2's "As built" paragraph. `recordAfter` and `Rebuilt` are gone. Instead:

- `sealPick(storage, bookId, pick, target)` seals a picked range. With no
  target, it gets a new id and a fresh key. With one, it takes that record's
  id and key, with `previous` (createdAt, revision + 1).
- `recordFor(bundle, bytes, keyText, label, by)` is the one record builder
  for a first publish, "Publish as" and Settings' Update. It takes the
  range, `blocks`, counts, size, revision and `updatedAt` from the new file,
  so the next Update's count check holds.
- `preselect(records, bookId, pick)` follows D3.
- `droppedBy(storage, record, pick)` counts the published paragraphs a pick
  leaves out.
- `rebuild(storage, record)` is `rangeForRecord`, then `sealPick` with the
  record as target.

The rejected alternative is a new key per update under the same id. The link
carries the key, so a new key is a new link. That is "Publish as a new link",
which stays available as its own choice.

### D2. The range descriptor on `ShareRecord`

From now on every publish stores:

```ts
range?: {
  /** The exact span published, by immutable block id (Block.id). */
  firstBlockId: string;
  lastBlockId: string;
  /** How it was chosen, for the label and for re-picking. */
  by:
    | { kind: 'toc'; startTocId: string; endTocId: string | null }
    | { kind: 'ayah'; unit: 'surah' | 'hizb' | 'rub'; first: number; last: number;
        from: string; to: string };   // "s:a" of the first and last lemma
};
updatedAt?: number;
revision?: number;
```

**Update rebuilds the stored block span** (Q3). Block ids never change
(`types/book.ts`, `Block.id` "IMMUTABLE"). TOC ids can be renumbered by a
contents re-read (FOUND_ISSUES 230), and re-detection can move an āyah
boundary by a paragraph. A span the owner saw in the preview and published
is the one thing an update should not move without being asked. Changing
the range is done in the share sheet (D3).

As built (step 3 and its review): a span (`endTocId` set) is the order span
between the stored first and last blocks, as publish's `orderRange` cut it.
A single chapter is cut again from its heading with `chapterRange`, as
publish cut it, because its paragraphs need not be contiguous in order. For
either kind, the update is accepted only when the first block id, the last
block id and the paragraph count all equal what was published. Anything
else is refused as "contents changed", with directions to re-pick the range
under "Publish as". Ends plus count are not a proof that the set is the
same: a swap of paragraphs at an equal count would pass. But the causes of
drift (a page fetched again or re-parsed, a crawl filling a page, a
sub-heading moved by a contents re-read, FOUND_ISSUES 230) all add, drop or
move paragraphs, and so are caught.

**Records made before this change have no `range`** (Q4). Their Update in
Settings is disabled, with the text: "Open the book, choose the range in
Share, and pick this link under 'Publish as'." The rejected alternative is to
match `rangeLabel` against the TOC titles automatically. Titles repeat in a
tafsir ("قوله تعالى …"), and a wrong match silently publishes another passage
under the link.

### D3. Where Update lives (Q1)

- **Settings → Published chapters:** an Update button per row. It opens an
  inline panel, like Withdraw (`PublishedShares.tsx:111-121`). The panel shows
  the rebuilt counts against the published ones (paragraphs, cards, marks,
  size) and the warning in D5, then "Download the update". It is disabled
  with its reason when the book is gone (the record outlives it) or the record
  has no `range`.
- **The share sheet:** the preview gains a "Publish as" select. The choices are
  "A new link" and each record of this book: "Update «label» (rev n, date)".
  Default: the record whose `range` matches the chosen range exactly; else,
  for old records, one whose `rangeLabel` equals the chosen label (only a
  preselection the owner sees); else "A new link". This covers widening,
  narrowing, a re-picked range for an old record, and moving a TOC range to an
  āyah range. When the new range leaves out paragraphs that the published
  version had (known from `firstBlockId`/`lastBlockId`), the preview says how
  many: "anyone with the link loses them".
- After either, the Published panel says: "The link is unchanged. Put
  `<id>.bin` in public/shares/ with `npm run share:add -- --replace …`, commit
  and push to main. Visitors see the new version on their next load, after
  GitHub's cache lets go of the old file (minutes)." The wording is settled
  once the owner's curl result is in. "Save link as a file" is offered again,
  since the link is the same. (Part 3 adds the proxy path, P3-D4.)

The Settings Update repeats the preview's rows (about 20 lines of JSX)
instead of importing `ui/reader`'s `Preview`. `ui/settings → ui/reader` breaks
no rule (and `ui/share → ui/reader` already exists), but it would make
Settings depend on the reader sheet's internals for a few rows, and `ui/kit`
must not import `share`. The duplication is named in the step's commit.

### D4. "Updated as I progress": growth and the cap (Q2)

In practice the owner shares one passage and keeps adding cards and marks to
it. That is an update with the same span, and it does not grow the text. It
may also mean widening the range as the reading goes on. Widening grows the
book text published under one link, and that is what the unit in
`bundle.ts:16-26` exists to bound. So:

- Chapter mode keeps today's limits (40 nodes, the 700 KB warning
  `ShareChapter.tsx:48`).
- In āyah mode one link holds **at most one ḥizb, four rubʿ**: a whole
  ḥizb, any run of up to four consecutive rubʿ, or a whole sūrah whose āyāt
  fall within up to four consecutive rubʿ (the owner's ruling of
  2026-12-12; this line said "two rubʿ" until then). A longer sūrah is
  offered by ḥizb or rubʿ only. An update through the share sheet is held to
  the same cap.
  A widening that passes it is refused with "publish the next part as a new
  link".

`bundle.ts`'s header comment stays word for word. Two paragraphs are added
after it (owner to approve the wording in review):

> *A tafsir's chapter.* A tafsir is divided by the muṣḥaf, not by its own
> headings; Shamela's contents for one often give a sūrah or a run of āyāt
> per node, or nothing usable. The muṣḥaf's own reading divisions — the rubʿ
> and the ḥizb — are what a study circle covers in a sitting or a week, so
> for a tafsir they are the bāb: the unit of teaching, not of the work.
> A share by āyāt is capped at one ḥizb (four rubʿ) for the reason above —
> it is the circle's portion, never the volume.
>
> *Updates.* An update replaces the file under the same id and key, so the
> link shows the new version. What changes is the owner's work on the range —
> cards, marks, notes — and, within the cap, the range itself. A share that
> was ever committed keeps every earlier version in git history under the
> same key: anyone holding the link can read every version that was ever
> pushed, including notes later deleted. A version that must not be readable
> by link holders is a new link, not an update.

### D5. The visitor after an update (Q5, Q6, Q7)

- **Fetch:** unchanged. `no-cache` makes the browser revalidate, and the raw
  CDN may answer with the old file until its cache expires. An open tab keeps
  the version it loaded until reloaded, and a reload starts at the top (no
  position is kept for shares).
- **The deployed copy** (Q5, recommended: keep, and document it). raw always
  serves `main`, which is never older than a release, so comparing the two
  copies would only fetch twice. The deployed copy is reached only when raw
  fails, and is then honestly "the copy from the last release". The
  alternatives: drop the fallback for shares with `revision > 1`, so a
  failure is an error and not an old version; or note in the view when the
  copy came from the fallback (`fetchBundle` would return which URL
  answered).
- **"Updated on …"** (Q6, recommended yes). In a shared view, when the bundle
  has `updatedAt`, the contents drawer's header shows "Updated 11 Dec 2026"
  (or "Published …" for revision 1). It is carried by a small context beside
  `ReadOnlyContext` (`app/readOnly.ts`) that `ShareScreen` provides. No banner
  comes back (`ShareScreen.tsx:129-143` explains why it was removed).
- **History** (Q7): stated in the update panel and the README, as D4's
  paragraph says. "Publish as a new link" stays the way to cut off old link
  holders. Withdraw's text already says history keeps the ciphertext
  (`PublishedShares.tsx:158-165`). The update panel adds that with an update,
  the *link holders* can read the old versions too. Part 3 changes this for
  shares that live only on the proxy (P3-D4).

### D6. Storage: no schema change

Optional value fields in rows of an existing store. No store, index or key
path changes, so no `DB_VERSION` bump and no `STORES` edit (CLAUDE.md trap 6,
last paragraph). This confirms `torjuman-storage`'s reading. Old rows lack the
fields, and every reader treats them as optional. The work backup
(`WORK_STORES`) and the whole-tablet transfer copy rows whole, so the new
fields travel with no code change. `platform/storage/` is not touched:
`listShareRecords` keeps sorting by `createdAt` (Q15), so check D's record
does not move. A tablet on an older version that receives these records
ignores the fields.

Two tablets that each hold the record (after a transfer) can each update the
same share. The last one pushed wins, and their revision numbers can collide.
Accepted and stated in the README; the revision is a display, not a lock.

### D7. share:add (Q8)

Recommended: a file that differs from the one in `public/shares/` is **not**
replaced without `--replace`. Without it the script prints the id, both sizes
and both modification times, writes nothing, and exits 1. With it, it
replaces and says so. It cannot say which file is newer: the revision is
inside the ciphertext and the script has no key. The header comment (:19)
and the comment at :120-122 are rewritten to match. A browser's renamed
second download (`<id> (1).bin`) is already handled, since the id comes from
the header.

Rejected: putting the revision in the clear header. That changes the file
layout (a new magic), and every older build, including installed PWAs a
visitor never updates, would refuse updated files. It would also reveal how
often a share changes to anyone browsing the repository.

### D8. The rubʿ table (Q9)

`scripts/build-quran-divisions.mjs` fetches the 240 rubʿ starts from the
source the owner picks. It writes `src/quran/divisions.ts`, a generated
file (header says so, with the source URL and date, one `[surah, ayah]` per
line), and fails unless:

- there are 240 entries, strictly increasing in muṣḥaf order, each a real
  āyah by `counts`;
- the first is 1:1;
- it agrees entry for entry with a second source, which is fetched at build
  time only and not shipped.

Candidate sources, licences **not verified**:

- the Tanzil project's Qurʾān metadata;
- fawazahmed0/quran-api's info file (the current source of the muṣḥaf
  asset);
- the quran.com API v4 verse fields for ḥizb quarters.

The owner picks the source after reading its licence. A row is added to
`docs/RESOURCES.md` §3 (near :75), saying which muṣḥaf's divisions these are
(the Madanī muṣḥaf's, as given by the source). This plan names no boundary
value.

`src/quran/divisions.ts` exports `rubStarts` (generated), and in a
hand-written `src/quran/ayahUnits.ts`:

- `unitOf(kind, flatIndex)` and `unitBounds(kind, n)` → `[firstFlat,
  lastFlat]`, with sūrahs from `counts`;
- `unitLabel(kind, n)` in Arabic, for example «الحزب ٢، الربع ١ — البقرة
  ٧٥–٩١» or «الحزب ٢ — البقرة ٧٥–١٤١» (Q13), using `surahName` from
  `shamela/quranRefs.ts`.

### D9. From āyāt to paragraphs (Q11, Q12)

All of this lives in `src/quran/ayahUnits.ts` and is pure (blocks,
entities and the book's contents nodes in, orders out):

1. **Each block's āyah, if any** (Q12): the first `quran` span with a
   `reference` (verse text with the book's own citation); else the first
   `quran_ref` span with one; else the first `quran` entity starting in the
   block, exact before partial. A range reference counts by its first āyah.
2. **Lemmas, not citations:** a tafsir quotes other verses inside its
   commentary. The book's lemma sequence is the longest non-decreasing
   subsequence of those āyāt in reading order. Out-of-order quotations drop
   out, and the same āyah quoted again stays.
3. **A unit's span:** from the first lemma whose āyah is at or after the
   unit's first āyah, to the block before the first lemma at or after the
   next unit's first āyah. Commentary belongs to the lemma before it. **But a
   heading goes forward** (Q11). In the gap between two lemmas, the boundary
   moves back to the first block that opens a new heading. The owner's
   ruling of 2026-12-12: "A new contents entry moves the boundary only if it
   is not inside the previous verse's own entry." A sūrah's heading and
   introduction then open its unit and do not close the previous one, while
   a «مسألة» entry the contents file under the lemma's node stays the
   lemma's commentary.

   The session's reading (2026-12-12), not the owner's words: a block opens
   a new heading when it is under a node that is neither the earlier
   lemma's nor inside it; or when it is a `chapter_title`, unless its own
   node is strictly inside the lemma's (a titled sub-entry is still a
   sub-entry: real imports open one with a `chapter_title`,
   `ingest/turathBook.ts:276-277`, `shamela/parsePage.ts:129-134`). A
   `chapter_title` on the lemma's own node, outside it or on no node still
   opens one, so a sūrah heading still works in a book whose contents give
   the sūrahs no entries of their own, which the ruling does not address.
4. **Partial coverage:** a unit the book covers only in part is offered with
   "the book reaches 2:141 of it". A unit with no lemma is not offered. The
   owner's ruling of 2026-12-12: "The first unit starts at the nearest
   heading before the book's first verse (a chapter title or new contents
   entry), never reaching back into the book's preface." Text before that
   heading (the preface) is in no unit.

   The session's reading (2026-12-12), not the owner's words: the first
   unit starts at the first block of the run, back from the first lemma,
   under its *owning node*: the highest ancestor of the lemma's node that
   does not contain the book's *opening*, the first block before the lemma
   whose node the contents list (or the lemma's node itself, if even it
   does). The opening is not simply the book's first block: a title page
   before the first contents entry is on no node, or on one the contents do
   not list (`TocIndex.resolve` in `ingest/importer.ts` gives null there),
   and with that block as the test the climb reached the root, so a book
   whose contents have one root, or a volume entry holding the preface and
   the sūrahs, had its preface in the first unit (`67e00c9`). No block
   before the opening is inside a listed node, so the walk never reaches
   it. `chapter_title`s inside the owning node do not stop the walk, so a
   sūrah's heading and introduction open the first unit even when its
   lemmas sit under a titled sub-entry beside a titled «فضل السورة»; no
   block outside it is taken. With no listed block before the first lemma,
   the owning node is the lemma's own and the unit starts at the lemma (the
   no-contents walk below would take in a title page's title, and a
   preface with no title of its own). With no contents to go on (the lemma
   on no node, or no contents nodes passed), the walk stops at the nearest
   `chapter_title`, or after the nearest block under a node not inside the
   lemma's, else the unit starts at the first lemma. Two cases are still
   short. A book with no preface that opens with the sūrah's own heading,
   whose first lemma is under a sub-entry of that sūrah, gets only the
   sub-entry. And the preface is known only as the entry holding the
   opening: a book whose first listed entry is a title page at the top
   level, with its preface inside a volume entry beside the sūrahs, gets
   the volume as the owning node and the preface in its first unit.
5. **No identity:** with fewer than two lemmas, "By āyāt" is disabled and
   says why: "No verses with references were found in this book. Use
   chapters, or run Re-detect in Settings."

`src/share/buildBundle.ts` gains `ayahRange(blocks, entities, tocNodes,
unit, first, last)` → `ShareRange` (with its label), or null (step 7's As
built). It is a thin call into `quran/`,
next to `chapterRange`/`orderRange`. This adds the directory edge
**share → quran**. It breaks no rule in `docs/refactor/layers.json`: `share`
and `quran` are both domain, and the rule only forbids domain → app/ui/
components. It closes no cycle, since `quran` imports neither `share` nor
anything that does. No other new edge: `ui/reader → quran`, `ui/reader →
share`, `ui/settings → share` and `quran → shamela` exist already.

### D10. The picker (Q10, Q13)

In `ShareChapter`, above "From", a two-way switch: "By chapter" / "By
āyāt". "By āyāt" is shown for any book where D9 finds lemmas (Q10). It
offers:

- a unit kind select (Sūrah / Ḥizb / Rubʿ);
- a unit select listing only the units the book covers, defaulting to the
  unit whose span (D9, `unitSpan`) holds the block on screen, and to the
  unit of the last lemma at or before it when no span holds it (the
  preface, a closing chapter). The owner's answer of 2026-12-13 ("The unit
  on screen", Owner's answers); until then this said the lemma rule alone,
  which opened on the unit before when a unit's opening heading was on
  screen. (`ReaderSheets` already has `visibleBlock`, :105.)
- "Through", for a following unit within the cap.

The preview adds "Starts «first words…» / Ends «…last words»", so the owner
can check the boundaries on the tablet before downloading. Entities reach
the sheet from `ReaderScreen`'s loaded list as a new `ReaderSheets` prop. The
reader loads them for the whole book at open (`ReaderScreen.tsx:361`), so the
sheet does not read storage again. Native `<select>`s, as today, because
they work with touch on both browsers.

**Narrowing: "By paragraphs"**. The owner ruled two things here: the
control, "Switch to paragraphs" (2026-12-12, Owner's answers, "Step 8's
narrowing control"), and the cap it is held to, one ḥizb, "up to four
consecutive rubʿ in one link" (2026-12-12, "Step 7's review questions",
and D4). Everything else in this paragraph is this session's design, not
the owner's words.

The session's design (2026-12-12, corrected after step 8's review):

- Under Starts/Ends, "Adjust by paragraph" carries the by-āyāt pick's first
  and last block into a third mode, "By paragraphs", with two native
  selects, each listing paragraphs by their first words.
- Each select is a window around its own carried end: Starts lists the
  paragraphs within `ADJUST_WINDOW` of the carried start, Ends those within
  it of the carried end and never before the chosen start, so each lists at
  most 2 × `ADJUST_WINDOW` + 1 (a constant beside the chapter picker's
  `RANGE_CHOICES`, chosen so the select stays usable on the tablet).
- The windows do not bound the cap, and an earlier version of this
  paragraph was wrong to say "the cap needs no second rule": a pick already
  at four rubʿ, widened by one paragraph into the next rubʿ's first lemma,
  is five, which the cap ruling forbids and D4 refuses ("A widening that
  passes it is refused"). So a paragraph choice is held to the same cap:
  the rubʿ of the first lemma inside it to the rubʿ of the last lemma's
  last āyah, counted as an āyāt pick is (`rubsOfParagraphs`, `withinCap`).
  Past four it shows D4's sentence and Preview is disabled, so no file is
  sealed and "Publish as" (which reseals the previewed pick) cannot reach
  one either. A choice with no lemma inside it has no āyah to count and is
  refused with its own sentence.
- Only āyāt count toward the cap, so at the cap up to `ADJUST_WINDOW`
  paragraphs of a neighbouring rubʿ's commentary or heading may come in at
  each end, as long as none of that rubʿ's āyāt does. The owner's answer of
  2026-12-13: "Only āyāt count toward the cap. You can take in the
  commentary next to a unit, e.g. a quotation of the next sūrah's first
  verse, without being refused." (Owner's answers.)
- The range is recorded as a new `by` variant, `{ kind: 'blocks';
  fromLabel: string }`, `fromLabel` the carried unit's label, which becomes
  the share's label. An optional variant inside an optional field of
  `shareRecords` rows: not a schema change (trap 6). Update rebuilds it
  from the stored first and last block ids, as every kind (D2); re-picking
  a `blocks` record in the sheet is not offered (it is refreshed by Update,
  or re-picked by āyāt and adjusted again). The mode is reached only from a
  by-āyāt pick, so it never offers a span in a book without lemmas.

## Steps

Each step is one commit and ends with its checks and `torjuman-reviewer`
(X). The next step does not start before the review is in. Part 3's steps
(11–16) are under Part 3.

| Step | Files | What changes | Checks | Risk |
| --- | --- | --- | --- | --- |
| 1 | `scripts/tafsirFixture.mjs` (new), `scripts/verify-share.mjs` (new), `package.json`, CLAUDE.md commands row | check `verify:share` on **today's** code: publish, open as visitor, fallback, Published row, share:add as it is | the new check green; T B L C; X | low: no app code |
| 2 | `share/bundle.ts`, `share/buildBundle.ts`, `types/share.ts`, `ui/reader/ShareChapter.tsx` | optional `updatedAt`/`revision`/`previous`; every publish stores `range` and `revision: 1`; bundle.ts "Updates" paragraph | T B L D; verify:share (+ record fields); V (owner); X | low |
| 3 | `share/updateShare.ts` (new), `ui/settings/PublishedShares.tsx` | Update in Settings: rebuild the span, same id and key, record upserted | T B L D U (re-baseline Published chapters); verify:share (+ update, visitor sees v2, key unchanged); X | medium: a wrong range under a live link |
| 4 | `ui/reader/ShareChapter.tsx` | "Publish as" in the preview, matching record preselected, the dropped-paragraphs warning | T B L U (re-baseline reader-share if it moves); verify:share; S R (the sheet sits over the reader); X | medium |
| 5 | `scripts/share-add.mjs`, `public/shares/README.md` | `--replace`, header comment, "Updating one" | verify:share (Node part); X | low |
| 6 | `scripts/build-quran-divisions.mjs` (new), `src/quran/divisions.ts` (generated), `docs/RESOURCES.md` | the 240 rubʿ starts from the owner's source | the script's own checks; verify:share core (invariants); T B L; X | low; **blocked on Q9** |
| 7 | `src/quran/ayahUnits.ts` (new), `share/buildBundle.ts` (`ayahRange`) | units, lemma sequence, unit → span | verify:share core (the mapping on the fixture); T B; L (new edge share → quran, named); V (owner: `quran/` touched); X | medium: boundary rules |
| 8 | `ui/reader/ShareChapter.tsx`, `ui/reader/ReaderSheets.tsx`, `ui/reader/ReaderScreen.tsx` (one prop), `share/bundle.ts` (tafsir paragraph) | the picker, the cap, Starts/Ends | verify:share (both tablet sizes); U; S R; T B L C; M; X | medium: tablet UI |
| 9 | `app/readOnly.ts` (or `app/shareInfo.ts`), `ui/share/ShareScreen.tsx`, `ui/reader/TocDrawer.tsx` | "Updated on …" in a shared view (only if Q6 = yes). **Skipped by the owner, 2026-12-13** | verify:share; U (reader-toc unchanged); R; T B L C; X | low |
| 10 | README (new "Shared chapters"), `docs/STATUS.md:83`, `docs/ARCHITECTURE.md` flow 6, `npm run docs:map`, CLAUDE.md map, FOUND_ISSUES, DECISIONS | docs move with the code | `docs:map -- --check`, `layers -- --check`, C; X | none |

## Per step

**1. The check, on today's code.**
- `tafsirFixture.mjs` writes a synthetic book (`category: 'التفسير'`,
  `structureProfile: 'generic'`, `shamelaId` in the fixtures' 88xxxx range).
  - Its commentary is invented Arabic-like filler, as in
    `selectionFixture.mjs`. Short verse fragments are allowed, as already
    committed.
  - The TOC has one node per sūrah and nothing per rubʿ.
  - Lemmas are `quran` blocks and `quran` spans with references, plus
    `quran_ref` citations. One lemma is identified only by an entity row
    written into `entities`. Cross-references sit out of order inside the
    commentary, and a sūrah heading with an introduction sits between two
    sūrahs.
  - In step 7 its references are chosen around two consecutive rubʿ starts,
    read from `src/quran/divisions.ts` by its one-entry-per-line format, so no
    value is copied by hand. In step 1 it needs only a TOC range.
  - It sets `nameIndexSize: 0` and no ḥadīth stamp, so `ensureEntities` keeps
    the seeded entities. If it re-detects anyway, the step says so and seeds
    what detection keeps.
- `verify-share.mjs` builds the app itself with
  `VITE_SHARE_BASE_URL=https://raw.githubusercontent.com/example/share-check/main/public/shares`
  (a fake, never contacted). It calls Vite's `build()` with the env set in
  `process.env`, so it also runs under Windows' shell, into
  `.verify/share-dist`, and serves it with `preview`.
  - In each context, `context.route` answers `raw.githubusercontent.com/**`
    from an in-memory map (id → bytes, or 404) and the same-origin
    `/shares/*.bin` from a second map (the "deployed copy"). Every other
    external host is aborted.
  - The owner's side runs at 960×600 and 600×960 touch. It opens the book,
    goes to a chapter, Share, Preview, Download. The `.bin` is captured from
    Playwright's download event, and the `shareRecords` row is read with raw
    IndexedDB.
  - The visitor's side runs in a fresh context with an empty database. It
    opens `#/share/<id>/<key>` and asserts the title, paragraph count and a
    card's text. Raw 404 with the deployed copy present: it loads (today's
    fallback, recorded as behaviour). Both 404: the "could not be found"
    message.
  - A Node part runs `share-add.mjs` with `cwd` set to a temporary folder:
    a renamed file is filed under its id, an identical file is skipped, and a
    different file is replaced with a log line (today's behaviour, step 5
    changes the assertion).
  - Screenshots go to `.verify/share/`. The book is synthetic, so they may go
    in the PR. The check is assertions plus screenshots, like
    `verify:library`, with no record file.
- `package.json`: `"verify:share": "vite build --ssr scripts/verify-share-core.ts --outDir .verify/share-core --logLevel warn && node .verify/share-core/verify-share-core.js && node scripts/check-dev-only.mjs .verify/share-dist && node scripts/verify-share.mjs"`.
  The exact order is settled in the step, since check-dev-only must run after
  the build that `verify-share.mjs` does; the core file arrives in step 6
  (or step 11, whichever comes first).
  CLAUDE.md gets its commands row.
- Gap: the visitor's view on a real network (CDN timing) cannot be shown
  here. That is the owner's curl and M.

**2. Fields and build with a given id.**
- `ShareBundle.updatedAt?` and `.revision?`; `BuildOptions.previous?`;
  `ShareRecord.range?`, `.updatedAt?` and `.revision?`, each with a comment
  saying why it is optional.
- `ShareChapter.publish` stores `range` (TOC kind and block span) and
  `revision: 1`.
- Callers: `ShareChapter` only; `verify-parsers.ts:5546` and `:5727` call
  `buildBundle` without `previous` and are unchanged.
- Checks: D must stay identical (no storage code changes, and the fixture
  rows lack the fields). verify:share asserts the stored `range` matches the
  first and last block published. V on the owner's PC: the share section
  passes as before.

**3. Update in Settings.**
- `share/updateShare.ts` (D1). `PublishedShares` gets the Update panel and its
  disabled reasons (book gone; no `range`). The row line shows "rev n ·
  updated <date>" when present. The record stays in its place: the sort is
  unchanged (Q15).
- verify:share:
  - seed one more card in the shared range by writing a `cards` row;
  - Settings → Update → download;
  - assert the header id is equal, the bytes differ, the record keeps its key
    and createdAt, and has revision 2, updatedAt and counts + 1;
  - the visitor reloads with raw serving v2 and sees the new card; with raw
    still serving v1 (CDN delay) the visitor sees v1;
  - a record without `range` shows Update disabled with its text; a record
    whose book is deleted shows it disabled too.
- U re-baselined: the Published chapters capture gains the button. The
  commit lists each changed capture and why.

**4. "Publish as" in the share sheet.**
- In the preview: the select, the preselection rules (D3) and the warning.
  `publish` branches between a new id plus key and `rebuild`.
- verify:share:
  - the same range is preselected as an update;
  - a wider range has its update accepted;
  - a narrower one shows "N paragraphs" and is accepted after it;
  - an old record (no `range`) is updated by re-picking and gains a `range`.
- S and R run because the sheet is mounted from `ReaderSheets`. They are
  expected unchanged.

**5. share:add.**
- `--replace` (D7), the rewritten header and comment, and the message
  printed on refusal.
- `public/shares/README.md`: an "Updating one" section, and the withdrawal
  sentence corrected (Q5 allows the docs-only correction). The same
  correction is made to the UI copy at `ui/settings/PublishedShares.tsx:154`
  ("The link stops working then, not before"). It must say the copy shipped
  with the last release keeps answering until the next release. If step 3
  has already rewritten that panel, the correction goes there instead.
- The verify:share Node part's assertions change accordingly.

**6. The rubʿ table.** Unblocked: the owner confirmed Tanzil's terms on 2026-12-12.
- The script, its generated output, and the RESOURCES row.
- verify-share-core asserts the invariants again in the build:
  - 240 entries;
  - increasing;
  - every one a valid āyah;
  - ḥizb = every 4th entry, juzʾ = every 8th, so 30 juzʾ and 60 ḥizb;
  - the last unit ends at 114:6.
- B: the reader chunk grows by about 2 KB, said in the commit.

  As built: the sources disagreed on one start, rubʿ 106 (Tanzil 15:50,
  quran.com 15:49), so the script stopped and wrote nothing, as R3 asks. The
  owner ruled for 15:49 from the printed Madani muṣḥaf (Decisions, "Rubʿ
  106"). The script now holds that ruling in `RULINGS`: it applies only to
  exactly that pair of values, fails if either source changes or the two come
  to agree, still fails on any other difference, and runs the invariants
  again on the table it writes. The generated header says 239 of 240 agree
  and names the ruling, and verify-share-core pins rubʿ 106 at 15:49. B:
  nothing imports the table yet, so the bundle grows by 0 bytes in this step;
  the ~2 KB arrives with step 7's import.

**7. Āyah → paragraphs.**
- `ayahUnits.ts` (D8, D9) and `ayahRange`.
- verify-share-core runs the mapping on the fixture's rows:
  - each unit's first and last block id;
  - a cross-reference does not move a boundary;
  - the heading goes forward;
  - partial coverage gives its "reaches" āyah;
  - a book with no identity gives none;
  - a range-reference entity counts by its first āyah.
- L must list exactly one new directory edge, `share → quran`.
- V on the owner's PC, since `quran/` is touched (new files only; the
  existing quran sections must pass unchanged).

  As built: rules 1–5 as D9 writes them, with these choices where D8 and D9
  are silent.
  - The counts are `AYAH_COUNTS` in `retrieval/quran.ts`, the muṣḥaf's own
    `counts` already held equal to `uthmani.json` by check V. The asset is
    fetched at runtime and the units are needed synchronously, and a second
    copy would drift. `quran → retrieval` exists already, so no edge is
    added; verify-share-core now holds the two equal too.
  - Beside D8's three functions, `quran/ayahUnits.ts` exports `unitCount`,
    `flatIndexOf`, `ayahAt`, `ayahKey`, `parseAyahReference`, and for the
    mapping `identifyAyat` (rules 1, 2, 5), `unitSpan` (rules 3, 4),
    `coveredUnits` (what the picker offers) and `unitAtBlock` (D10's
    default: the unit of the last lemma at or before a block, or the first
    lemma's unit before it). `NO_AYAH_IDENTITY` holds rule 5's text.
  - `ayahRange` returns `ShareRange | null`: null when the book has no
    identity, or no lemma in the first or last unit asked for.
  - After the owner's rulings of 2026-12-12 (Owner's answers, "Step 7's
    review questions"), rules 3 and 4 read the book's contents nodes. The
    narrowest change: `identifyAyat(blocks, entities, tocNodes)` takes them
    and keeps only each node's `parentId` in the identified book
    (`parentOf`), so `unitSpan`, `coveredUnits` and `unitAtBlock` keep their
    signatures. `ayahRange(blocks, entities, tocNodes, unit, first, last)`
    passes them through. Step 8 passes `ShareChapter`'s `tocNodes`, the whole
    book's, already a prop.
  - Rule 3, as built (the session's reading of the ruling; D9 rule 3): a
    block opens what follows a lemma when it is under a node neither the
    lemma's nor inside it (a null node is inside only a null node), or when
    it is a `chapter_title` whose node is not strictly inside the lemma's. So
    a titled «مسألة» sub-entry stays in the lemma's commentary, and a title
    on the lemma's own node, outside it or on no node still moves the
    boundary. `a391bde` had every `chapter_title` move it, which made the
    ruling do nothing in most real books, whose sub-entries open with one;
    that came from the coordinating session's brief, not from the owner.
  - Rule 4, as built (the session's reading; D9 rule 4): the first unit
    starts at the first block of the run under the first lemma's owning
    node, the highest ancestor of its node that does not contain the
    book's opening, the first block before the lemma on a listed node.
    `chapter_title`s inside it do not stop the walk.
    That fixes two cases `a391bde` got wrong: a titled sub-entry above the
    first lemma (the unit opened there, leaving the sūrah's heading out),
    and the first lemma under a child of the sūrah's node beside «فضل
    السورة» (the walk stopped at the sibling). The plain top-level ancestor
    was not taken, since with one root it would take the preface in.
    `67e00c9` tested the book's first block instead of the opening, and a
    title page on no node or an unlisted one (the usual import) made the
    climb reach the root: with one root, or a volume entry holding the
    preface and the sūrahs, the preface was in the first unit. With no
    listed block before the first lemma, the unit starts at the lemma.
    Without contents, the walk is `a391bde`'s, unchanged. Its two short
    cases are in D9 rule 4.
  - After the book's last lemma there is no next lemma for rule 3. A heading
    there still goes forward, into no unit, so a closing chapter or an index
    is not carried with the last āyāt.
  - Rule 4 for a book that begins inside a unit (a later volume): the span
    gets `startsAt`, the first āyah the book has of it, as `reaches` gives the
    last. A unit's label in a share shows the āyāt the book holds: «الحزب
    ٦٠، الربع ٤ — العاديات ٩ – الفيل ٥» for a rubʿ the book stops inside.
  - A range lemma is placed by its first āyah (rule 1), but `reaches` and
    the record's `to` use its last, so a lemma 2:140–141 at a unit's end
    does not read as partial coverage.
  - Where two lemma sequences are equally long, the one through the later
    and smaller āyāt is kept. That covers a quotation of the next unit's
    first āyah made two or more lemmas before it: the run through the
    lemmas is as long, and wins. It does not cover the same quotation made
    in the commentary of the lemma just before it: that run is longer, the
    quotation is kept as the unit's first lemma, and the unit starts inside
    the previous unit's commentary. The owner's ruling (2026-12-12): no rule
    for it; shown in the preview, not guessed.
  - Labels (Q13): a sūrah alone is «سورة الهمزة», in part «سورة البقرة
    ١–١٤١»; two rubʿ of one ḥizb «الحزب ٣، الربع ١–٢ — …», across two
    aḥzāb «الحزب ٣، الربع ٤ – الحزب ٤، الربع ١ — …»; two sūrahs «سورة
    العصر – سورة الهمزة». (Q13's example numbers are illustrative: by the
    table, 2:75–91 is ḥizb 2's first rubʿ.)
  - The fixture now runs from al-Ḍuḥā (93) to al-Fīl (105) and a closing
    chapter, so the book holds rubʿ 239's start at 94:1 and rubʿ 240's at
    100:9, both read from `divisions.ts` by its line format
    (`RUB_STARTS_IN_BOOK`). It gains a range entity before 100:9, a
    quotation ahead of time, a re-quoted lemma, a heading that is not a
    `chapter_title`, a sūrah with no contents node of its own, and two
    precedence cases; and, for the rulings, titled child entries: in the
    first sūrah, «فضل السورة» (its introduction) beside «تفسير الآيات»
    (which holds its lemmas), and in sūrah 99 a «مسألة» closing its last
    lemma's commentary. The shared sūrah's rows are unchanged;
    verify-share's seeded-entity assertion now compares every seeded row.
    verify-share-core has 59 checks, some on variants of the rows (a title
    retyped, a node moved or emptied, contents with one root, a title page
    on no node or an unlisted one, none at all); 38 mutations of
    `ayahUnits.ts` and one of `ayahRange` each fail at least one, and two
    more survive as equivalent: with no listed block before the first
    lemma, no block before it is inside any listed node, so the owning node
    chosen there, and how far the search for the opening runs, change
    nothing.
  - No long sūrah (one past the four-rubʿ cap) is added: the shortest is
    al-Aḥzāb (73 āyāt, five rubʿ), and placing it in this book would make
    it begin at 33:1 with a gap to 93, moving most of the checks above and
    growing the Playwright book by about 220 paragraphs. Step 8 adds it, or
    a second synthetic book.
  - B: the main chunk grows by 2,043 bytes (gzip about 1.1 kB), though
    nothing calls `ayahRange` until step 8: Rollup keeps the module's
    top-level tables, which it cannot prove pure.

**8. The picker.**
- The switch, selects, cap, Starts/Ends and disabled reason (D10), and the
  `entities` prop through `ReaderSheets`. `ayahRange` and `identifyAyat` take
  the book's contents nodes too: `ShareChapter` already has them, its
  `tocNodes` prop (the whole book's, from `ReaderSheets`), so no new prop is
  needed for them.
- `bundle.ts` gets the tafsir paragraph (D4).
- verify:share at both sizes:
  - pick Rubʿ k: the preview's Starts/Ends match the core's ids;
  - publish; the visitor sees exactly those paragraphs;
  - a unit past the cap (one ḥizb: up to four consecutive rubʿ, owner's
    ruling of 2026-12-12) is refused with its text;
  - Ḥizb, a run of four rubʿ across a ḥizb's start, and a short sūrah, are
    offered;
  - a long sūrah, one spanning more than four rubʿ, is not. The fixture has
    none (step 7 left it): its sūrahs 93–105 each fall in one or two rubʿ.
    The shortest such sūrah is al-Aḥzāb (73 āyāt, five rubʿ), so this step
    adds one, or a second synthetic book;
  - a synthetic generic book has "By āyāt" disabled with its reason.
- U: reader-share is re-baselined if its default state shows the switch (the
  markup seed's book has no chapter on screen; the step reports what moved).
- C: any new colour uses existing tokens.

  As built:
  - The pickers are in a new file, `ui/reader/ShareByAyat.tsx`
    (`useAyahPick`, `ModeSwitch`, `AyahPicker`, `ParagraphPicker`,
    `Boundaries`); `ShareChapter` holds their state, so a pick survives
    Preview and "Change the range", and identifies the book once per open
    sheet (`useMemo` on its blocks, entities and contents; the entities
    finishing their load is the only other recompute). `ReaderSheets`
    passes `entities` (the one new `ReaderScreen` prop) and the visible
    block's order.
  - `share/buildBundle.ts` gains `rangeOfSpan` (the slice `ayahRange` made,
    on an identity built once), and the cap: `AYAH_SHARE_CAP_RUB = 4`,
    `PAST_THE_CAP` (D4's sentence: "One link holds at most one ḥizb (four
    rubʿ). Publish the next part as a new link."), `rubCount` and
    `withinCap`. The cap is counted in the muṣḥaf, from the rubʿ holding the
    units' first āyah to the rubʿ holding their last, not in the book: a
    book that begins or ends inside a unit still shares it under that
    unit's name. So a sūrah is within the cap when its āyāt fall within up
    to four consecutive rubʿ (the ruling's words), not when it is shorter
    than four.
  - The unit select lists the covered units of the kind; a sūrah past the
    cap is not listed, and a line says how many were left out and to use
    ḥizb or rubʿ. "Through" lists the following covered units within the
    cap and then the first past it, which shows D4's sentence and disables
    Preview, so the owner sees where the cap falls. With nothing following
    within the cap (always, for a ḥizb) "Through" is not shown, rather than
    a select whose only choice is refused.
  - The default unit: step 8 first used D10's lemma rule alone
    (`unitAtBlock`), which on a unit's opening heading opened on the unit
    before. The owner answered on 2026-12-13, "The unit on screen": the
    sheet now opens on the unit whose span holds the block on screen
    (`unitHoldingBlock` in `quran/ayahUnits.ts`, over the spans
    `coveredUnits` already gives), falling back to `unitAtBlock` for a block
    no span holds. `unitAtBlock` and its checks are unchanged; a core check
    sets the two side by side on the opening heading, and verify:share opens
    the reader on sūrah 94's heading and finds rubʿ 239 chosen.
  - The sheet opens on "By chapter", as before; "By āyāt" is a tap away.
    Starts/Ends show under the selects (so a boundary can be checked before
    sealing) and again in the preview, for every way of choosing.
  - "Adjust by paragraph" (D10 "Narrowing"): the window constant is
    `ADJUST_WINDOW = 20` in `ShareByAyat.tsx`. The plan said "beside
    `END_CHOICE_LIMIT`"; no constant has that name: the chapter picker's is
    `RANGE_CHOICES` in `ShareChapter.tsx`, which the comment names. Options
    are the paragraph's first eight words, so two paragraphs opening alike
    look alike in the list (the Starts/Ends lines below still show the
    choice); a start past the end moves the end with it.
  - Corrected after the review of `cf35298`, which failed it: that commit
    listed Starts from 20 before the carried start to the carried end
    (hundreds of options for a ḥizb) and held a paragraph choice to no cap,
    on this session's word that the windows made one needless, so a pick at
    four rubʿ could be widened into a fifth. Now each select is a window of
    20 either side of its own carried end (at most 41 options), and the
    choice is counted over its lemmas (`rubsOfParagraphs` in
    `share/buildBundle.ts`) and refused past the cap with D4's sentence, or
    with `NO_LEMMA_IN_PARAGRAPHS` when it holds no lemma; a refused choice
    makes no pick, so Preview is disabled and "Publish as" never sees one.
  - `types/share.ts` gains `{ kind: 'blocks'; fromLabel }`. `updateShare.ts`
    changes only in comments: `rangeForRecord` already rebuilt every kind
    but a single chapter as the order span between the stored ends, with
    the count check, which is what a pick by āyāt or by paragraphs is (both
    are cut from the identified book's blocks in reading order); `labelFor`
    keeps the stored label for both. The sheet never re-picks from a record:
    "Publish as" only targets one. `preselect` matches a record only on the
    same ends and the same `by`, so a paragraph pick preselects a paragraph
    record with the same ends and label, and nothing else. `share:add` and
    Published chapters do not read `by`.
  - The fixture is a second module, `scripts/ayahBooksFixture.mjs`, with two
    books: a tafsir of al-Sajda (within two rubʿ, offered) and al-Aḥzāb
    (five rubʿ, not), whose rubʿ 167–170 cross ḥizb 43's start and whose
    171 is past the cap, all read from `divisions.ts` and the shape checked;
    and a generic book with no verse marked. A second book rather than
    al-Aḥzāb in the first, for the reason step 7 gave: step 7's 59 core
    checks run unchanged.
  - verify-share-core: 74 checks (15 new: the cap on the table, the long
    book's offered units, the run, the past run, the ḥizb, `rangeOfSpan`
    against `ayahRange`, the generic book's reason, `rubsOfParagraphs`
    on the run, the run one paragraph wider, and a heading alone, and
    `unitHoldingBlock`). verify:share: 255 checks (64 new, 32 per size):
    the opening heading's own rubʿ as the default, and a later sūrah's inside it, its
    Starts/Ends the core's ids, the file and the record by āyāt, the
    visitor seeing exactly those paragraphs, a rubʿ adjusted one paragraph
    in at each end published and recorded as `blocks` with the unit's
    label, Settings' Update keeping exactly those paragraphs, the four-rubʿ
    run offered and the fifth refused, the ḥizb with no "Through",
    al-Sajda offered and al-Aḥzāb not, the generic book's disabled
    switch with its reason; and after the review, each paragraph select at
    most 41 options, the four-rubʿ run widened into the fifth refused with
    D4's sentence and Preview disabled, one rubʿ widened by a paragraph
    published as chosen, and Settings' Update of the āyāt record keeping
    exactly its paragraphs and range. Not checked: "Publish as" from an
    āyāt pick onto an older record (step 4's checks cover the path for
    chapter picks; the pick's kind does not enter it). Screenshots 19–28
    and 26a in `.verify/share/`.
  - B: the main chunk grows by 13,435 bytes (1,181,841 → 1,195,276; 641 of them the review's guard,
    162 the default unit; gzip 374.90 → 379.40 kB).
  - U: of the 394 DOM captures only `reader-share.html` moved, in all four
    profiles (one hash before and after, as before): the default sheet now
    opens with the "By chapter" / "By āyāt" switch, and the markup seed's
    book has no lemmas, so "By āyāt" is disabled with D9 rule 5's reason
    under it; nothing below it changed. Those four lines are re-baselined.
    PNG lines are not touched: on this PC 128 screenshots differ and 269 are
    not in the manifest, across screens this change cannot reach (catalog,
    Library, onboarding), the known machine difference step 3 recorded;
    they wait for the container.

**9. "Updated on …"** (only if Q6 is yes). **Skipped by the owner,
2026-12-13** ("Skip step 9.", Owner's answers, "Order after step 8"). Not
built: a shared view shows no update date.
- A context provided by `ShareScreen` from the bundle; `TocDrawer` reads it
  in a shared view.
- verify:share: the line on v2, "Published …" on v1.
- U: `reader-toc` (not a shared view) is unchanged.

**10. Docs.**
- README gets a new "### Shared chapters" section: the unit and its
  licensing, the link and the key, publishing, updates and what the visitor
  sees, CDN delay, the deployed-copy fallback, history under one key, āyah
  ranges and their boundary rules, the cap, two tablets updating one share.
  It links `public/shares/README.md`.
- STATUS.md:83: "Next step" rewritten. Update keeps the link; By āyāt; the
  tablet check M pending.
- ARCHITECTURE.md:262: "buildBundle, sealBundle → link; update reseals under
  the same id and key (share/updateShare.ts); āyah ranges from
  quran/ayahUnits.ts".
- `npm run docs:map`, because the `share` row gains `quran`.
- CLAUDE.md map: `quran/` gains "the muṣḥaf's divisions (rubʿ, ḥizb) and
  āyah units"; `share/` gains "updates".
- FOUND_ISSUES, numbered at merge (235 onward): the fallback keeps a
  withdrawn share alive until the next release; `PublishedShares.tsx:154`
  (corrected in step 3) and `public/shares/README.md:35-36` (corrected in
  step 5) said otherwise; a single-chapter publish rebuilt as an order span
  could widen where TOC pages are out of order (caught in step 3's review,
  fixed before step 4, related to 234); the `ShareChapter.tsx:194`
  comment (unless Q14 fixes it here); `share-add.mjs:19` (fixed in step 5,
  recorded); `rangeLabel` is read at Download from the live start and
  end, so a scroll between Preview and Download records the label of a
  chapter other than the one sealed (found in step 2's review; fixed in
  step 4, on the owner's word of 2026-12-12); the stale "banner" comments at
  `bundle.ts:88` and `:207` and `ShareScreen.tsx:20-21` (the banner was
  removed); the app gives Tanzil no in-app credit, for
  `public/quran/uthmani.json` or, from step 7, the rubʿ table, since
  minification drops the attribution comment from the shipped JS, so the
  credit lives only in the repository (found in step 6's review; an owner
  decision whether CC BY 3.0 wants one in the app). The two KV figures that
  disagreed are not listed: the owner's
  approval commit corrected proxy/README.md, and `worker.js:306` was right.
- DECISIONS: the owner's answers to Q2, Q5, Q7, Q9 and Part 3's Q17, Q21,
  Q23 and Q31.

As built (2026-12-13): README "Shared chapters" under "Moving between
devices"; the STATUS row; ARCHITECTURE flow 6 needed nothing (updated in
`738dedb` and step 8), nor `docs:map` (the `share → quran` edge was drawn in
step 7); CLAUDE.md's map lines for `quran/` and `share/`; FOUND_ISSUES
235–241 (main had nothing past 234); DECISIONS "Shared chapters: updates and
āyah ranges", with the new order. One correction on writing them: the app
does name Tanzil for the muṣḥaf text, by its edition in Settings
(`EntitySection.tsx:37`), with no licence line; the rubʿ table has no credit
in the app (241). The two `bundle.ts` banner comments are now at :98 and
:217 (240).

## Checks

- **Every step:** T, B, L (`-- --check`), C, and X. D on steps 2-4 (expected
  identical). verify:share from step 1 on. S and R on steps 4, 8 and 9. U on
  steps 3, 4, 8 and 9, re-baselined only where the step says why.
- **Before pushing the PR:** T, B, S, R, D, U, C, Q (if Part 3 is in the
  PR), verify:share, `npm run layers -- --check`,
  `npm run docs:map -- --check`, and the reviewer on the last commit.
- **The cloud container** cannot run V (`fixtures/` missing; expected).
- **Owner only:**
  - **Before step 3's wording:** run
    `curl -sI https://raw.githubusercontent.com/<owner>/<repo>/main/public/shares/<an existing id>.bin`
    and report `Cache-Control`, `Age`, `ETag` and `X-Cache`. Optionally, push
    a changed file and time how long until the raw URL serves it. The app's
    "minutes" wording follows the answer.
  - **V** (`npm run verify`) after steps 2 and 7, and at the end. It covers
    the share section of `verify-parsers.ts` (buildBundle, seal and open,
    `readShareId`) and the existing `quran/` sections.
  - **M on the tablet**, staged with `npm run stage`, in Chrome and
    DuckDuckGo, at both orientations:
    - on the owner's own tafsir: Share → By āyāt;
    - the units offered and the Starts/Ends of one rubʿ make sense against
      the printed muṣḥaf;
    - publish, then add a card, then Settings → Update;
    - the download lands as `<id>.bin` or `<id> (1).bin` (DuckDuckGo's
      downloads, trap 8);
    - `share:add -- --replace` on the PC, push to main;
    - the old link, on another device, shows the new card after a reload.

    Only the tablet can show whether the real book's verses are identified
    well enough for the boundaries, and whether the downloads work in
    DuckDuckGo.

## Risks

- **R1. A wrong span is published under a live link.** Update rebuilds the
  published span, checked by its first and last ids and its paragraph
  count, and refuses drift those checks can see (D2, "As built") (Q3). The sheet shows
  Starts/Ends and the dropped-paragraphs count before download. Caught by
  verify:share steps 3, 4 and 8, and by M.
- **R2. Āyah boundaries land a paragraph off** on a real tafsir: an
  unreferenced lemma, a lemma split across blocks, a rubʿ boundary inside a
  multi-āyah lemma. The rules in D9 are deterministic, and Starts/Ends make
  them visible. Caught by verify-share-core on the synthetic cases and by M
  on the real book. Not provable here.
- **R3. Division data from an unlicensed or wrong source.** The owner picks
  and checks the licence (Q9). The script cross-checks a second source and
  fails on any disagreement the owner has not ruled on (one ruled: rubʿ 106).
  Caught by step 6's script and invariants.
- **R4. Old ciphertexts readable by link holders.** Not a bug, a property of
  committed shares. Stated in the update panel, README and bundle.ts (Q7).
  Caught by review of the wording.
- **R5. The visitor sees the old version for a while** (CDN), or **a much
  older one when raw is unreachable** (the fallback). Documented, and Q5
  decides on the fallback. The owner's curl measures the first.
  verify:share asserts both behaviours as designed.
- **R6. `share:add --replace` overwrites a newer file with an older one.**
  It cannot tell which is newer (D7), so it prints sizes and times. Caught
  only by the owner reading the line; stated in the README.
- **R7. An older installed build opens an updated or āyah-range bundle.**
  It works: no version bump, extra fields ignored. Caught by verify:share
  opening a v2 bundle (the loader is the same code), and by reading
  `isShareBundle`.
- **R8. U re-baseline hides an unintended change.** Each re-baselined
  capture is listed with its reason in the commit and checked by the
  reviewer from the screenshots.
- **R9. Seeded entities replaced by detection in the check**, so the
  fixture's entity lemma vanishes. Step 1 confirms which seeded rows survive,
  and the check fails loudly if the entity lemma is missing.
- **R10. Two tablets update one share.** The last write wins; revisions may
  collide. Stated in the README. Not prevented.

# Part 3. Publishing from the tablet, through the proxy

The owner's addition, in their words: "publish a shared chapter straight from
the tablet, without the PC." Their proposal is a `/shares/` route on the
Worker, with KV storage like the `/transfer/` relay. PUT carries an
owner-only publish token. GET is public. The link keeps the key in the `#`
fragment, so the Worker only ever holds ciphertext. Update is a PUT to the
same id. Existing `public/shares` links must keep working.

This part builds on part 1's record fields (step 2) and Update core
(step 3).

## P3 Goal

- **Done when:**
  - On a build that has a proxy (`VITE_PROXY_URL`) and a publish token saved
    on the tablet, the share sheet's last step offers "Publish through the
    proxy". It seals the bundle as today, PUTs the ciphertext to
    `<proxy>/shares/<id>`, records the share as hosted on the proxy, and
    shows the link. No file and no PC are involved.
  - Update (Settings, or the sheet's "Publish as") PUTs to the same id.
  - Withdraw sends a DELETE for a proxy-hosted share.
  - A visitor opening any link finds the file wherever it lives: proxy, raw,
    or deployed copy. Every link handed out before keeps working unchanged.
  - The token lives only behind `services/secrets.ts`. It travels in the
    whole-tablet transfer only when "Include my API keys" is ticked. It is
    never in `AppSettings`, a backup, a log, a URL or an error message.
  - Staging is tried on the tablet (`npm run proxy:stage`, `npm run stage`)
    before the owner's `npm run proxy:deploy` and the tag.

## P3 Not doing

- **No commits through the GitHub API** (P3-D6).
- **No change to the link's shape.** `#/share/<id>/<key>` stays (P3-D3).
- **No migration of existing `public/shares/*.bin` into KV**, unless Q27
  asks for one.
- **No listing endpoint on the Worker.** Ids are never enumerable from it.
- **No logging on the Worker**, as everywhere in `worker.js` (:20-23).
- **No new dependency.** The Worker uses Web Crypto and KV; the app uses
  `fetch`.
- **No change to `/transfer/`** or to the forwarding routes.

## P3 Current state

**The Worker** (`proxy/worker.js`):

- **Dispatch.** It works out the allowed origin first (:171-172). Then
  `/transfer/` goes to `handleTransfer` before anything else (:184-186).
  Then OPTIONS gets the generic preflight (:188-190), which allows GET, POST
  and a fixed header list (:422-437). Any other method gets 405 (:192-194).
  An unknown prefix gets a JSON 404 "No route" (:200-213). `ROUTES` is at
  :65-90.
- **An old Worker meeting the new app.** A Worker without the new route
  answers `GET /shares/<id>` with that JSON 404. Its preflight does not
  allow PUT or DELETE, so a browser never sends them.
- **`handleTransfer`** (:309-369):
  - its path regex is :301, and the client derives the id
    (`relayTransfer.ts:106-113`);
  - its own preflight allows GET, PUT, DELETE and OPTIONS with
    `Content-Type` only, max-age 86400 (:371-382);
  - a refused origin gets 403 (:313), and a missing `TRANSFERS` binding
    gets 501 (:314-320);
  - PUT needs `Content-Length` (411) of at most 9 MiB (413, :305,
    :338-340), and the body is streamed into KV with
    `expirationTtl: 3600` (:304, :341-345);
  - GET streams the value back with `Cache-Control: no-store`, or 404s
    (:349-366);
  - DELETE lists the keys by prefix and deletes each one (:329-333);
  - errors are JSON `{error}` through `fail` (:439-448).
- **No authentication and no rate limit today.** `ALLOWED_ORIGINS`
  (:403-412) is "not a defence against curl" (proxy/README.md:121-124). The
  Worker reads no secret: its env holds `TRANSFERS` and `ALLOWED_ORIGINS`
  only. It promises never to forward a Cookie or Authorization header
  (:24-26), and never to log (:20-23; README :126-128).
- **It stores almost nothing.** "The one place this Worker stores anything"
  is `/transfer/`: ciphertext that expires within the hour (:282-295;
  proxy/README.md:149-161). **Permanent shares end that property.** The
  Worker's header comment, its relay comment and proxy/README "What it will
  and will not do" (:103-128) must say so.

**wrangler.toml.**

- `compatibility_date` is pinned on purpose (:15-17), and
  `keep_vars = true` (:22).
- `TRANSFERS` is bound for production (:64-68).
- `[env.staging]` is `hashiya-proxy-staging`, with its own
  `ALLOWED_ORIGINS` and its own namespace (:79-98).
- Environments do not inherit bindings or variables (:75-77). So a new
  namespace, binding or secret goes in both, and a secret is set per
  environment with `wrangler secret put`.

**Trap 11's three places.**

- The places are `PROXIED_ORIGINS` (`WebHttpClient.ts:16-42`), the dev proxy
  (`vite.config.ts:485-560`) and `ROUTES`. They list *forwarded upstreams*.
- `/transfer/` is in none of them. `relayTransfer.ts` sends a bare `fetch` to
  `PROXY_URL` (`proxyUrl.ts:8`; `relayTransfer.ts:29-30`, :175-202), with an
  injectable `base` and `fetch`. A dev build without `VITE_PROXY_URL` has no
  relay.
- `loadShare.ts:60` is also a bare `fetch`.

**Checks of the Worker today.**

- `verify-parsers.ts` (check V, owner's PC) runs the real `worker.js`
  against a stubbed upstream and compares the route tables (:5133 onward).
  It also runs the relay against the real Worker with KV faked (:6066
  onward).
- `proxy/check.ps1` probes a live Worker.
- Check Q (`verify-requests.ts`) does not cover the relay.
- Nothing that runs anywhere exercises the Worker.

**The token's home.**

- In `secrets.ts`, `PROVIDER_KEYS` (:25-28) and `SUNNAH_KEY` (:30) feed
  `API_KEY_STORAGE_KEYS` (:33). That list is read by the whole-tablet
  transfer and by the `storage` listener (:63).
- `deviceTransfer.ts` copies **every** `shamela-reader.`-prefixed
  localStorage entry (:159-165). It skips the names in
  `API_KEY_STORAGE_KEYS` only when the box is unticked (:162). **So the token
  must be added to that list, or it always travels.**
- The Settings field to copy is the Sunnah key's (`KeysSection.tsx:153-177`,
  `type=password`, `autoComplete=off`).

**KV figures in the repo (they disagreed until the owner's check; P3-D5 has the settled ones).**

- proxy/README.md:177-178: the free tier "allows 1,000 writes and 1 GB a
  day".
- `worker.js:306-307`: 1 GB is "the free KV tier's whole storage allowance".
- The repo does not give the largest value size, how long a write takes to
  reach every location, the read and delete allowances, or whether storage
  is per namespace or per account. The owner checked them in Cloudflare's
  docs on 2026-12-11; the figures are in P3-D5. The README line was wrong
  (1 GB is storage, not a daily allowance) and was corrected with the
  approval.

**The link and old builds.**

- `parseHash` (`router.ts:98-99`), `parseShareRoute` (`shareLink.ts:77`) and
  the pre-paint script (`index.html:56`) all match
  `^/share/<[A-Za-z0-9_-]+>/<[A-Za-z0-9_-]+>$`, and check C holds them equal.
- In an old build, a link with an extra segment, a prefix or a query falls to
  the Library with no message (`router.ts:101`).
- A link of today's shape whose file lives only on the Worker shows "could
  not be found" in an old build. Installed PWAs keep the old build until they
  update (`registerType: 'prompt'`, trap 10).

**Withdraw today.** It deletes only the local record
(`PublishedShares.tsx:115-118`, `idbWork.ts:256-268`). It tells the owner to
delete `public/shares/<id>.bin` and push (:147-155), and warns that git
history keeps the ciphertext (:161-165). DECISIONS.md:916-918: the Worker's
own answers are named as the Worker's.

## P3 Design

### P3-D1. The route, its own handler, outside the three lists

`/shares/<id>` is a Worker-own route, like `/transfer/`. `handleShares`
runs before the forwarding code, beside `handleTransfer`. The id must match
`^/shares/([A-Za-z0-9_-]{22})$`: 16 bytes in base64url are 22 characters,
which the four committed files' names confirm.

**Trap 11.** The route is **not** added to `PROXIED_ORIGINS`, the dev proxy
or `ROUTES`. Those three list upstream hosts that the Worker forwards to,
and that the dev server forwards to in its place. `/shares/` forwards
nothing, and the dev server has no KV. It follows the relay's pattern
instead:

- a bare `fetch` to `PROXY_URL`, with injectable `base` and `fetch`
  (`share/proxyShares.ts`);
- no proxy means no proxy publishing, and the download path remains.

One sentence goes beside each of the three lists, and in CLAUDE.md trap 11
and proxy/README "Keeping the two proxies in step": "Worker-own routes
(`/transfer/`, `/shares/`) are not forwards and are listed in none of
these." V's route-table comparison (`verify-parsers.ts:5133` onward) is
unaffected, since `ROUTES` does not change. It is run to confirm.

**GET.** Allowed only from `ALLOWED_ORIGINS` (Q18, recommended). The
visitor's page is the app's own origin, so the visitor always passes. The
response is the value streamed from KV, with:

- `Content-Type: application/octet-stream`;
- `Cache-Control: no-store`, so no browser or shared cache keeps a version;
- CORS headers and `Vary: Origin`.

A missing id gets a JSON 404.

**PUT** (P3-D2 for the token):

- `Content-Length` is required (411), and at most `SHARE_MAX_BYTES` (413).
- The body is **streamed** into KV, as the transfer route does
  (`worker.js:341-345`), and never read whole with `arrayBuffer()`: a Free
  Worker has 10 ms of CPU a request (the owner's figure). It passes through
  a `TransformStream` that counts bytes as they pass. Past
  `SHARE_MAX_BYTES` it errors the stream, so the `put` rejects and nothing
  is stored, and the Worker answers 413. So a body longer than its
  `Content-Length` is refused too.
- The same transform holds back the first chunk until it has the clear
  header (magic, flags, id length, id: at most a few dozen bytes), then
  checks it before anything reaches KV: the `HSH2` magic, an id length that
  fits, and **the header's id equal to the path's id** (400 otherwise). So
  the Worker stores only well-formed share files under their own name. It
  cannot check the ciphertext and does not try.
- `SHARES.put(id, bytes)` with **no expiration**, then 204.

**DELETE** (token): `SHARES.delete(id)`, then 204, also when the id is
absent, so a repeated withdraw is harmless.

**Preflight** for `/shares/`: GET, PUT, DELETE, OPTIONS; headers
`Content-Type` and the token header.

**Bindings.**

- A new KV namespace `SHARES`, and `SHARES_STAGING` for staging, both bound
  as `SHARES` (Q22).
- They are separate from `TRANSFERS`. That keeps the relay's
  "expires within the hour" true of `TRANSFERS`, keeps its prefix-delete
  away from shares, and lets the owner see shares apart in the dashboard.
- The namespace ids come from the owner's
  `npx wrangler kv namespace create SHARES --config proxy/wrangler.toml` (and
  the staging one). This plan names none.
- With no binding, or no secret, the route answers 501 "Publishing is not set
  up on this proxy", as `/transfer/` does.

### P3-D2. The publish token

**On the Worker.** A secret, `SHARE_PUBLISH_TOKEN`. It is set per
environment:

```
npx wrangler secret put SHARE_PUBLISH_TOKEN --config proxy/wrangler.toml
npx wrangler secret put SHARE_PUBLISH_TOKEN --config proxy/wrangler.toml --env staging
```

Recommended: two different tokens (Q20), so a staging token can never write
to production.

**The header.** Recommended: a custom `X-Publish-Token` header (Q19), not
`Authorization`.

- Check Q's rule is simple today: "no `Authorization`" on any request. A
  custom header keeps it, and Q then asserts the token appears in that header
  only, only towards `/shares/`.
- The Worker's promise never to forward `Authorization` is untouched.
  `/shares/` forwards nothing.
- The header is listed only in `/shares/`'s preflight.

**The comparison is constant-time.** The Worker computes SHA-256 of the
presented value and of the secret, then compares the two 32-byte digests
with an XOR-accumulate loop. Both inputs then have a fixed length, so
neither the length nor the content leaks through timing. Cloudflare also
documents a `timingSafeEqual` on its `crypto.subtle`. Whether it exists
under the pinned `compatibility_date` is **to check in Cloudflare's docs**.
The hash-then-XOR does not depend on it.

A missing or wrong token gets 401 "Not allowed", with no hint which. **No
KV operation happens before the check passes**, so an unauthenticated
request cannot spend the write allowance.

**Rate limit.** None beyond the token (Q25, recommended).

- Guessing 256 bits is hopeless, and refused requests touch no KV.
- GET floods spend KV reads, exactly as `/transfer/` GETs can today.
- If the dashboard ever shows abuse, Cloudflare's per-Worker rate limiting
  applies (proxy/README.md:121-124).

**What a leaked token allows:**

- writing any id: filling storage and spending writes;
- overwriting or deleting a proxy-hosted share **whose id it knows**. Ids are
  not listable from the Worker and appear only in links;
- writing garbage at the id of a **git-hosted** share, whose file names are
  public in the repository. With the Worker tried first (P3-D3), that would
  break the link. P3-D3's fall-through on a failed open closes this (Q29).

It **never** allows reading plaintext: the share keys are not on the Worker.

**Rotation.** Run `wrangler secret put` again with a new value; the old one
stops at once. Then paste the new one on each tablet.

**On the tablet** (Q20, Q21):

- `secrets.ts` gains `SHARE_PUBLISH_TOKEN_KEY =
  'shamela-reader.share-publish-token'`, **added to
  `API_KEY_STORAGE_KEYS`**, with `getPublishToken` and `setPublishToken`.
- It is never in `AppSettings`, so never in a work backup.
- The whole-tablet transfer carries it only when "Include my API keys" is
  ticked, through the existing filter (`deviceTransfer.ts:162`).
- It is never in a URL, a log, the retrieval log or an error message. The
  client's error text comes from the Worker's fixed JSON `error` strings,
  as in `relayTransfer.ts:204-213`, and the token is never interpolated.
- Settings → API keys gains a "Publishing token" password field, shown only
  when the build has a proxy, with a "Generate" button. It makes 32 random
  bytes in base64url and shows the value once, with Copy, for the owner to
  paste into `wrangler secret put` on the PC.

**The token is a credential, unlike the share key.**

- It writes to the owner's Cloudflare storage. It is treated as an API key
  under CLAUDE.md's Never rule. Recommended: the Never bullet names it
  (Q21, the owner's edit to CLAUDE.md).
- The share **key** stays what `types/share.ts:19-22` calls it: content,
  not a credential. It opens one chapter, travels in links by design, and is
  kept in `ShareRecord`, the backup and the transfer.
- The two are never stored together, and the token never enters a record.

### P3-D3. Where the visitor's file comes from (Q17)

Recommended: **the Worker first, for every id**, with no change to the link.
`shareUrls` becomes:

1. `${PROXY_URL}/shares/<id>` when the build has a proxy;
2. raw.githubusercontent;
3. the deployed copy.

`fetchBundle` already moves on after any non-OK answer (`loadShare.ts:58-69`).

- **Cost:** for a git-hosted share, one more request, a KV read that misses.
- **Old Worker:** an app deployed before the Worker gets the route sees the
  JSON 404 and moves on.

**One behaviour change** (Q29, recommended): `loadShare` also moves to the
next URL when a fetched file **fails to open** (wrong magic, failed
decryption, id mismatch), and reports the last error only when every
candidate fails. This protects git-hosted links from a Worker copy that is
garbage, whether written with a leaked token or by a bug. It is otherwise
invisible.

**Rejected: a marker in the link.**

- A marker outside the id's characters (an extra segment, a prefix, a query)
  drops an old build silently onto the Library (`router.ts:101`). That is
  worse than "could not be found".
- A marker inside the id's characters (say an id beginning `p-`) parses in
  old builds, but they still cannot fetch from the Worker.
- So a marker only saves the one missed KV read, and adds a second link
  grammar that the router, `parseShareRoute`, the pre-paint script and
  check C would all have to learn.

**Old builds and new shares.** An installed PWA still on an old build
answers a proxy-hosted link with "could not be found" until it takes the
update bar's reload. This is stated in the README. It is not fixable from
here.

### P3-D4. Publishing, updating and withdrawing from the app

**Where a share lives.** `ShareRecord` gains `host?: 'repo' | 'proxy'`;
absent means `'repo'`. This is an optional field: no schema change, the same
reasoning as D6.

**The share sheet.**

- The preview's "Download the file" step becomes a choice, defaulting to
  "Publish through the proxy" when the build has a proxy and a token is
  saved (Q30). The other choice is "Download the file (commit from the PC)".
- **The size cap applies before sealing ends in an upload**, at
  `SHARE_MAX_BYTES`, the same constant the Worker uses (P3-D5). Over it,
  the sheet says "Too large to publish through the proxy" and offers the
  download, or the cap, as Q24 decides.
- **Publish:** seal, PUT, and on 204 write the record with `host: 'proxy'`.
  The link is shown only after the PUT succeeded, so the record and the
  stored file agree.
- The Published panel says "Live now. Visitors who already have it open see
  the new version when they reload. Some places may see the old one for about
  a minute, sometimes more." Cloudflare says a write reaches every location in
  "up to 60 seconds or more" (P3-D5).
- **Update** is the same PUT to the same id, through `rebuild` from part 1
  (step 3), in Settings and in "Publish as".
- **Updating a repo-hosted share from the tablet** PUTs it to the Worker.
  The Worker is tried first, so the update wins. The record becomes
  `host: 'proxy'`, and the panel says the git copy is now an older fallback
  that the owner may delete from `public/shares/` (Q27).

**Errors.**

- No proxy in this build: no proxy option.
- No token: the option is disabled, saying "Add a publishing token in
  Settings → API keys".
- Offline: disabled.
- 401: "The proxy refused the publishing token."
- 501: "This proxy has no share storage yet." For a Worker without the
  route, the PUT preflight fails and `fetch` throws. That is mapped to
  "This proxy cannot store shares yet. It needs redeploying." Each is
  named as the Worker's, per DECISIONS 9.
- 413: "Too large."
- Retries follow the relay: 5xx and network errors up to three times, never
  a 4xx.

**Withdraw** (Q26). For a proxy-hosted share, Withdraw shows:

- "Delete it from the proxy": a DELETE with the token. **The record is
  forgotten only after a 204**, so a failure leaves the key in place for a
  retry.
- For a share that also has a git copy, today's instructions too.

What the visitor sees after a delete:

- the Worker's 404, then raw's and the deployed copy's 404s, then "could not
  be found", unless a git or deployed copy exists;
- for up to KV's propagation time ("up to 60 seconds or more", P3-D5),
  some locations may still serve the value;
- an open tab keeps what it loaded, and anyone who saved the file and the
  link keeps both.

Withdraw's text says this.

**Old versions.** A PUT overwrites, and KV keeps no versions. So for a share
that has only ever lived on the Worker, link holders can read only the
current version, plus whatever they saved. **This changes Q7's answer for
proxy-hosted shares.** The git-history exposure stays only for shares that
were ever committed. The update panel and README say which case a share is
in.

### P3-D5. Limits, the cap, propagation

**`SHARE_MAX_BYTES`.**

- Recommended: 1 MiB (Q24). The four committed bundles are 235–375 KB, and
  the sheet already warns at 700 KB (`ShareChapter.tsx:48`).
- It lives in `share/bundle.ts`, beside the unit comment, with a sentence
  tying it to the chapter-sized unit: "a link holds a bāb or the circle's
  portion of a tafsir, never a volume — and the proxy refuses anything larger
  than such a unit can come to".
- The Worker cannot import TypeScript, so it carries its own copy. A
  verify:share core check asserts that the two are equal, read the way
  `verify-reader-scroll.mjs:77-79` reads a constant from source.

**KV, from Cloudflare's docs (checked by the owner, 2026-12-11):**

| Figure | What it means here |
| --- | --- |
| largest value: 25 MiB | far above `SHARE_MAX_BYTES` (1 MiB) |
| Free plan: 1,000 writes a day to different keys, 1 write a second to the same key, 100,000 reads a day | a publish or update is one write, and a withdraw one delete. Two updates of one share inside a second fail the second; the app reports the Worker's error. 100,000 reads a day is far above a study circle's visits |
| storage: 1 GB per account and per namespace | shares are permanent, so they share that 1 GB with the transfer relay's hour-long pieces if both namespaces are on one account. At 1 MiB a share this is about a thousand shares. proxy/README.md:177-178 is corrected ("1 GB a day" was wrong) |
| propagation: "up to 60 seconds or more" | the app's wording says "about a minute, sometimes more" |
| Worker Free CPU: 10 ms a request | the PUT body is **streamed** into KV as the transfer route does (`worker.js:341-345`), never read with `arrayBuffer()`. So the id check against the file header reads only the first bytes, in the counting transform that holds back the first chunk (P3-D1). Whether an errored stream leaves KV untouched is Cloudflare's behaviour: the in-memory KV cannot prove it, so step 11's staging probe sends a body past its stated length and then a GET (step 11 says how) |
| `crypto.subtle.timingSafeEqual` under `compatibility_date = "2025-09-01"` | still to check; the hash-then-XOR comparison (P3-D2) does not depend on it |

**Propagation compared with raw's CDN.**

- KV: an update is visible where it was written at once, and elsewhere after
  the propagation time ("up to 60 seconds or more").
- raw: an update is visible once the CDN's cached copy expires (unmeasured;
  the owner's curl in part 1).
- Both are minutes at most. The proxy path removes the push, and the wait
  for the commit to reach `main`.

**Permanent ciphertext on Cloudflare** (Q23). Today the Worker holds nothing
for more than an hour. With this route it holds shares until they are
withdrawn: opaque bytes, with the id in clear (in the path, and in the file
header as on GitHub). Neither GitHub nor Cloudflare ever sees a key.
`worker.js`'s header comment, its relay comment ("the one place this Worker
stores anything") and proxy/README are rewritten to say both things.

### P3-D6. Why not the GitHub API

The alternative is to commit `public/shares/<id>.bin` from the tablet
through GitHub's contents API. That needs a fine-grained personal access
token with contents:write on this **public** repository, stored on the
tablet. Leaked, that token can rewrite the app's source, its workflows
and its deploys, not just shares. Its blast radius is the whole project,
where the proxy token's is a KV namespace of ciphertext.

The GitHub path has further costs:

- every update is a commit, so every version stays in history for good
  (part 1, Q7);
- visitors still wait for raw's CDN;
- the API has its own rate limits;
- the app would call `api.github.com` from the page with an
  `Authorization` header that check Q forbids today.

Recommended: not doing it (Q31).

### P3-D7. The PC path stays

`npm run share:add` and the download remain for:

- builds without a proxy (local and LAN dev);
- a tablet without a token;
- the owner wanting a share in git on purpose.

Part 1's `--replace` rule applies to those files. A share can be in both
places. The Worker wins for visitors, and the record says `host: 'proxy'`.

### P3-D8. Layers

- `share/proxyShares.ts` imports `PROXY_URL` from
  `platform/http/proxyUrl.ts`. This adds the directory edge
  **share → platform/http**, a domain importing platform, which the rules
  allow. `library → share` already exists through `relayTransfer.ts`'s use
  of `share/crypto`; no cycle.
- The token is read in the UI (`ui/reader`, `ui/settings` → `services`,
  edges that exist) and passed in, as the relay takes its options. So
  `share` does not import `services`.
- `loadShare.ts`'s `shareUrls` gains the proxy URL through the same import.

## P3 Steps

These come after part 1's step 5 (they need the record fields and
`updateShare`). They can run before or after part 2.

| Step | Files | What changes | Checks | Risk |
| --- | --- | --- | --- | --- |
| 11 | `proxy/worker.js`, `proxy/wrangler.toml` (SHARES bindings, with the ids the owner gives), `proxy/README.md`, `scripts/verify-share-core.ts` (Worker section) | `handleShares`: GET, PUT, DELETE, token, cap, header check, preflight, 501 | verify:share core (the real worker.js, KV in memory); T (`worker.d.ts`); V (owner: the Worker sections unchanged); X; then the owner's (or a told session's) `proxy:stage` | medium: a new writable route on a public Worker |
| 12 | `services/secrets.ts`, `ui/settings/KeysSection.tsx` | the token: storage key in `API_KEY_STORAGE_KEYS`, field, Generate | T B L; D (fake token in the transfer scenarios, re-baselined); U (the proxy build's API keys capture, re-baselined); C; X | high if missed: the token would travel in every transfer |
| 13 | `share/proxyShares.ts` (new), `share/shareLink.ts`, `share/loadShare.ts`, `scripts/verify-requests.ts`, `docs/refactor/phase3/requests.json` | PUT and DELETE client; Worker first in `shareUrls`; fall through on a failed open | Q (re-baselined with the new shapes); verify:share; T B L (new edge share → platform/http); V (owner: the share section); X | medium |
| 14 | `ui/reader/ShareChapter.tsx`, `ui/settings/PublishedShares.tsx`, `types/share.ts` (`host`) | publish, update and withdraw through the proxy; errors; panel texts | verify:share (proxy scenarios, both sizes); U; S R; T B L C; X | medium |
| 15 | `proxy/check.ps1`, README, ARCHITECTURE (the Worker diagram and flow 6), CLAUDE.md (trap 11, Never, map), STATUS | docs and the live probe | `docs:map -- --check`; layers; C; X | none |
| 16 | owner only | staging round on the tablet (M), then the release order | M; check.ps1 on staging, then production | the order |

## P3 Per step

**11. The route.**

- `handleShares` and its preflight, `SHARE_MAX_BYTES`, the hash-then-XOR
  compare, and 501s for a missing binding or secret.
- The header comments are rewritten: the Worker now stores permanent
  ciphertext and holds one secret.
- `wrangler.toml` gets `[[kv_namespaces]] SHARES` and
  `[[env.staging.kv_namespaces]] SHARES`. The ids come from the owner's
  `wrangler kv namespace create` (given 2026-12-12):
  - production, namespace `SHARES`: `784708168f2f4c4280dd0f8b7ea1c122`;
  - staging, namespace `SHARES_STAGING`: `bf67d573b5614fff9aa5d6147bb78ae0`.

  Both are bound under the name `SHARES`, the one name `worker.js` reads,
  like `TRANSFERS` today. The staging one goes under
  `[[env.staging.kv_namespaces]]`, not under the `binding = "SHARES_STAGING"`
  wrangler prints. The ids are not secrets (`proxy/wrangler.toml`'s
  comment).
- proxy/README gets a section "Shared chapters (optional)": the namespaces,
  `wrangler secret put` per environment, rotation, the token's reach, and
  the KV figures that matter to shares (P3-D5). The 1 GB line was already
  corrected with the approval.
- `verify-share-core.ts` imports `proxy/worker.js`, with an in-memory KV (the
  `makeKv` shape from `verify-parsers.ts:6086-6106`) and env
  `{ SHARES, SHARE_PUBLISH_TOKEN: 'fake-publish-token', ALLOWED_ORIGINS }`.
  It runs anywhere, with no fixtures. It asserts:
  - a GET of a missing id is a JSON 404;
  - a PUT with no token, or a wrong one, is 401 **with KV untouched**;
  - Content-Length missing gives 411, and over the cap 413: from the
    header, and from the counting stream when the body runs past what the
    header said, with KV untouched in both cases;
  - a wrong magic, or a header id that differs from the path, gives 400;
  - a good PUT is 204, and a GET returns the same bytes with `no-store`,
    CORS and `Vary`;
  - the preflight lists PUT, DELETE and `X-Publish-Token`;
  - DELETE is 204 twice, then GET 404s;
  - a refused origin is 403;
  - no binding or no secret gives 501;
  - the token appears in no response body or header;
  - `/transfer/` and a forwarded route still answer as before;
  - the Worker's cap equals `bundle.ts`'s.
- V on the owner's PC confirms the two existing Worker sections.
- Deploy to staging after the review: the owner sets the staging secret,
  then `npm run proxy:stage`.
- A staging probe, added to `proxy/check.ps1` and run against staging, proves
  what the in-memory KV cannot (P3-D5). With the right token, it sends a
  PUT whose forced `Content-Length` is within the cap and whose body is not
  (curl with the header set by hand). The body starts with a valid `HSH2`
  header carrying the path's id; without it the Worker answers 400 before
  anything is streamed, and the probe proves nothing. Cloudflare's own framing may refuse
  or cut the body before the Worker sees it; the probe records which
  happened. Either way, a GET of that id afterwards must be 404, or exactly
  the bytes the header allowed, and never more than `SHARE_MAX_BYTES`. The
  GET runs again after a minute, for propagation. If Cloudflare always
  refuses or cuts the mismatch, the counting transform is a second guard
  that the platform never exercises, and step 11's comment says so.

As built (step 11, on `claude/share-publish` from main at 666f705):

- `handleShares` in `proxy/worker.js`, dispatched on `/shares/` right after
  `/transfer/` and before the forwarding code; `ROUTES` is unchanged, with
  the Worker-own sentence beside it and in proxy/README "Keeping the two
  proxies in step". The sentence beside `PROXIED_ORIGINS` and the dev proxy,
  and CLAUDE.md trap 11, are left to step 15 (those files are not step 11's).
- Order of the checks: OPTIONS (the route's own preflight, or 403); a refused
  origin 403; no `SHARES` binding or no (or an empty) `SHARE_PUBLISH_TOKEN`
  501 for every method, GET included, as P3-D1 reads; a path that is not
  `/shares/<22 base64url>` 404; GET (stream from KV, `no-store`, CORS,
  `Vary`; JSON 404 when absent); any method but PUT and DELETE 405; then the
  token (401 "Not allowed.", the same for missing and wrong) before any KV
  call or any read of the body; DELETE 204 always; PUT needs a decimal
  `Content-Length` above 0 (411) and at most `SHARE_MAX_BYTES` (413).
- The counting transform errors on more bytes than `Content-Length` said
  (413; since the length was checked against the cap, this also holds the
  cap) and on fewer (400), which is stricter than P3-D1's "past
  `SHARE_MAX_BYTES`": a body may not run past its own stated length either.
  It holds back the first bytes until the 28-byte header (magic, flags, id
  length, 22-byte id) has arrived and answers 400 for a wrong magic (HSH1
  included), an id length other than the path id's, a different id, or a
  file that ends inside its header. A storage error that is not one of these
  refusals is a fixed 500 text. If a put ever succeeded although the
  transform refused, the id is deleted and the refusal answered (which
  would also drop the previous version of an update; reachable only if
  Cloudflare's KV swallowed the stream's error).
- On Cloudflare the checked stream also goes through
  `FixedLengthStream(declared)`, so KV receives a stream of known length, as
  the relay's `request.body` is; whether KV accepts one of unknown length is
  unchecked (R2 does not). Node has no `FixedLengthStream`, so the core check
  runs without it, and only staging exercises it: the staging round must
  include one good PUT and a GET of it.
- `tokenMatches`: SHA-256 of both, XOR-accumulate over the 32 bytes, no early
  exit; a missing header is hashed as the empty string. `timingSafeEqual` is
  not used and still unchecked.
- `SHARE_MAX_BYTES` (1 MiB) was added to `src/share/bundle.ts` in this step,
  with P3-D5's sentence, because the core check compares the two caps; it
  has no reader in the app until steps 13–14.
- `wrangler.toml`: `[[kv_namespaces]] SHARES` = 784708168f2f4c4280dd0f8b7ea1c122
  and `[[env.staging.kv_namespaces]] SHARES` = bf67d573b5614fff9aa5d6147bb78ae0,
  both bound as `SHARES`.
- `verify-share-core.ts` gains the Worker section: 76 checks on the real
  `worker.js` with an in-memory KV that counts its calls, every path in the
  list above, plus a refused update leaving the stored version, the
  forwarding preflight not inviting `X-Publish-Token`, a forwarded route
  never passing the header upstream, bodies sent in small chunks (so the
  header is held back across chunks), and a scan of every answer for the
  token. The core is now 87 checks. Whether a put whose stream errors
  leaves Cloudflare's KV untouched is stated as expected, not proved, in the
  comments: only the staging probe can show it.
- There are five committed bundles since 666f705 (45–375 KB), not the four
  (235–375 KB) that P3-D1 and P3-D5 cite; the new comments say five, and the
  22-character id holds for all five.
- Not built here: the staging probe in `proxy/check.ps1`. The steps table
  puts `check.ps1` in step 15, and the per-step text above puts this probe
  in step 11; left for the owner to say which. Built on 2026-12-14 as
  `check.ps1 -Shares`, by the owner's answer to question 2 (Owner's
  answers, "Part 3's six open questions").

**12. The token.**

- The storage key goes in `API_KEY_STORAGE_KEYS`, with the getter, setter and
  listener. `KeysSection` gets a field modelled on `SunnahKeyField`, shown
  when `PROXY_URL` is set, with Generate and Copy.
- D: the whole-tablet scenarios' fake keys gain a fake token. The token must
  be absent from the file written without keys and present only in the one
  written with them. `storage.json` is re-baselined with that diff named.
- U: the proxy build's API keys capture changes (the empty field). It is
  re-baselined and named.
- Gap: whether the browser offers to save the field as a password is a
  tablet question (M).

As built (step 12):

- `secrets.ts`: `SHARE_PUBLISH_TOKEN_KEY = 'shamela-reader.share-publish-token'`,
  listed in `API_KEY_STORAGE_KEYS` (so the `storage` listener and the
  transfer's filter both see it), with `getPublishToken` and
  `setPublishToken` (trimmed, cleared on empty, like the other keys).
- `KeysSection.tsx`: `PublishTokenField`, rendered only when `PROXY_URL` is
  set (a new edge ui/settings → platform/http; layers and docs:map hold).
  Generate makes 32 bytes from `crypto.getRandomValues` in base64url (no
  `crypto.subtle`, so it works on plain-HTTP LAN dev, trap 9), fills the
  field and shows the value in clear once, with Copy and the one
  `wrangler secret put` command for production, saying to add
  `--env staging` (with a different token) for staging. (This note said
  "the two commands" until step 13; the UI has always shown one.)
  **It does not save**: Save does. So a
  Generate pressed by mistake never replaces a token the Worker already
  has; the shown value disappears on Save or on typing. No confirm dialog,
  which DuckDuckGo's WebView may suppress. A clipboard refusal says to
  select the value by hand.
- D: `FAKE_KEYS` gains `publish-d-check-not-a-real-token`, so the existing
  assertions hold it too: absent from the work backup, every per-book file
  and the whole-tablet file without keys; present in the one with keys.
  `storage.json` moved by 8 lines added and 4 changed, all from that entry: the
  localStorage records of work-backup/export, book-transfer/export,
  device-transfer/export and device-transfer/restore-with-keys gain it
  (restore-without-keys does not), and the with-keys file gains its line
  (12,042 → 12,114 bytes uncompressed, its SHA-256 with it). The
  without-keys file is byte for byte unchanged.
- Q: `values.secrets` records `API_KEY_STORAGE_KEYS` with the new name and
  two steps for the token (saved trimmed, not a provider key; cleared).
  `requests.json` moved in those lines only.
- U: the two `settings-proxy-tab-translation.html` lines (both sizes) were
  re-baselined: the proxy build's API keys gain the empty Publishing token
  field. No other HTML file moved; the plain build's captures have no
  field. U's PNG lines do not match in this container whatever the change
  (the known Q13 gap), and none were rewritten.

**13. Client and visitor order.**

- `proxyShares.ts`: `putShare(id, bytes, { token, base?, fetch? })` and
  `deleteShare(id, …)`, retries as the relay, and errors from the Worker's
  JSON.
- `shareUrls` puts the Worker first. `loadShare` falls through on a failed
  open (Q29).
- Q: `verify-requests.ts` gains the PUT, the DELETE and the visitor's GET.
  Each records method, URL, headers and body length. The fake token appears
  only in `X-Publish-Token`, only towards `/shares/`; never in a URL, body or
  other header; no `Authorization`. `requests.json` is re-baselined with the
  new entries only.

As built (step 13):

- `share/proxyShares.ts`: `putShare(id, bytes, { token, base?, fetch? })`
  and `deleteShare(id, { token, base?, fetch? })`, `proxyShareUrl`,
  `PROXY_SHARES_AVAILABLE`, and `ProxyShareError` with a `kind` the sheet
  can act on (`no-proxy`, `no-token`, `too-large`, `refused-token`,
  `not-set-up`, `unreachable`, `refused`, `server`). Before any request it
  refuses a missing proxy, an empty token, and bytes over
  `SHARE_MAX_BYTES`. The token is passed in by the caller and goes only in
  `X-Publish-Token`; every message is a fixed string or "The proxy said:"
  with the Worker's JSON `error`.
- Retries as the relay (three attempts, waits of 1 s and 2 s) on a 5xx and on
  a thrown fetch, never on a 4xx, **and never on a 501**: a Worker without
  share storage stays so until the owner sets it up. A thrown fetch after
  the retries is one message for both causes, since the browser cannot tell
  a dropped connection from an old Worker's refused preflight: "Could not
  reach the proxy. If this keeps happening while you are online, the proxy
  cannot store shares yet and needs redeploying." P3-D4 gave the redeploy
  sentence alone.
- `shareUrls(id, proxyBase = PROXY_URL)` puts `<proxy>/shares/<id>` first.
  `loadShare(ref, { proxyBase?, fetch? })` tries each URL and moves on after
  a non-OK answer, a thrown fetch, or a file that will not open. The first
  file that opens wins, and only then is its version checked, so a newer
  format at the proxy is reported, not skipped for an older git copy. With
  nothing opening, the last open failure is the message if any file
  arrived; otherwise "could not be found" with every place tried, as
  before. An insecure context stops at once. The visitor's texts are
  otherwise unchanged (verify:share's 191 checks pass as before).
- The edge share → platform/http (P3-D8); `docs:map` rewritten.
- Q: 25 scenarios, `requests.json` grew by 761 lines, none changed. A
  binary body is recorded as `bodyBytes`. The fake token joins Q's fake keys,
  so the old containment checks cover it on every request to the model
  hosts and the library sources, and in every result, mapped error,
  progress string and warning. New: requests to the proxy's `/shares/` and
  the app's own `/shares/` carry it in exactly `x-publish-token` on a PUT or
  DELETE and nowhere on a GET; console.log, info and debug and the
  retrieval log are searched for it in every scenario. The sealed files'
  lengths (332 and 336 bytes) depend on gzip's output, which could differ
  on another Node's zlib; unchecked on the owner's PC.

**14. The UI.**

- The sheet's publish choice, the update PUT and Withdraw's DELETE, the
  `host` field, and the texts.
- `verify-share.mjs` builds with `VITE_PROXY_URL=https://proxy.example.test`
  and answers that host **with the real `worker.js` in-process**: the
  route handler calls `worker.fetch` with the in-memory KV and a fake token.
  The scenarios:
  - publish through the proxy at both sizes; the KV holds the sealed bytes
    and the record has `host: 'proxy'`;
  - a visitor in a fresh context sees it;
  - update, and the visitor reloads to v2;
  - withdraw: KV empty, record gone, visitor "could not be found";
  - no token: the option is disabled with its text;
  - a wrong token: 401 text, no record written;
  - a git-hosted share still loads, with the Worker 404 first;
  - garbage in KV at a git share's id: the visitor falls through to raw;
  - an old Worker (the route answering as today's Worker does): publish says
    it needs redeploying, and the visitor falls through;
  - the token never in the DOM, the console or IndexedDB.
- U: the reader-share capture changes only if the sheet's first state
  changes. The Published chapters capture gets the host line. Both are named.

As built (step 14, after merging PR #88's branch at 0f54ad7 into this one,
b2d1b58):

- `ShareRecord.host?: 'repo' | 'proxy'` (types/share.ts), an optional row
  field: no store, index or key path, so no `DB_VERSION` (trap 6); D is
  unchanged. Absent reads as `'repo'`.
- `share/proxyShares.ts` gains the rules both screens share:
  `publishThroughProxy` (the PUT, then the record with `host: 'proxy'`, only
  after the 204; a first publish whose record then fails to write is deleted
  from the proxy again, best effort, since nothing else holds its key;
  replaced on 2026-12-14 by question 6's answer: one retry, then the link,
  and no delete),
  `recordAfterDownload` (an update downloaded for git keeps the target's
  host), `proxyPublishBlocker` (no token, offline, over the cap: the
  sentence beside the disabled choice) and the texts `PROXY_LIVE_TEXT` and
  `PROXY_COPY_WINS_TEXT`.
- The share sheet's preview: on a build with a proxy, "How to publish" with
  "Publish through the proxy" (the default when usable, Q30) and "Download
  the file (commit from the PC)". The button reads Publish / Publish the
  update. The by-āyāt picker and "Publish as" are untouched; the choice
  survives a "Publish as" reseal. Published through the proxy, the panel
  says it is live (P3-D4's sentence), shows the link and no filing steps;
  a repo-hosted link updated this way says its git copy is now an older
  fallback. The Q7 notice under the proxy says KV keeps only the newest
  version, and git any committed ones.
- Settings → Published chapters: each row says "on the proxy" or "in
  public/shares/". Update offers the same choice. Withdraw of a
  proxy-hosted record is "Delete it from the proxy": DELETE with the token,
  the record forgotten only after the 204, a failure shown and both kept;
  it names the git file to delete too, in case the link was committed.
- The owner's stale-copy case (step 13's review): **a warning**, the
  smallest path that fits P3-D4. Downloading an update of a proxy-hosted
  link, in the sheet or in Settings, shows "This link has a copy on the
  proxy, and visitors are served that copy before any file in git, so a
  file you download and commit will not be what they see. Publish this
  update through the proxy instead." The record keeps `host: 'proxy'`, so
  Withdraw still deletes the proxy copy. Not done: deleting or updating the
  proxy copy automatically on a download, which would be a second network
  action hidden behind "Download".
- Error texts are `ProxyShareError`'s own (step 13): 401, 413, 501, and a
  thrown fetch's "needs redeploying". A record write failing after the
  204 says what is live and what the record still describes.
- verify:share (T): the build gets `VITE_PROXY_URL=https://proxy.example.test`;
  its `/shares/` route is answered by the real `proxy/worker.js` in-process
  (in-memory KV, a fake token), its preflight enforced as a browser would.
  The old Worker is `proxy/worker.js` at 666f705, read with `git show`.
  Every earlier visitor case now meets the Worker's 404 first; the "could
  not be found" detail lists three places. The scenarios are the ten
  listed above, at both sizes (79 new checks, 334 in all), screenshots
  30–38 in each profile's folder. Playwright does not list a routed
  request's Content-Length; the harness sets it from the body, as the
  browser sends it.
- The token checks found FOUND_ISSUES 242 wider than recorded: Settings
  keeps every tab mounted, so the API keys field holds the saved token in
  its `value` attribute on Settings → Data too. Recorded in 242, left for
  the owner; the check allows exactly that one field, on a Settings page.
- Q (step 13's review): a share body is no longer recorded as `bodyBytes`
  (gzip-dependent). It is opened with the scenario keys and recorded as
  `shareBody`: the header id, which key opens it, and the bundle's id,
  title, revision, JSON length and SHA-256. 15 entries changed, nothing
  else.

**15. Docs and the live probe.**

- `check.ps1` gains three probes:
  - `GET /shares/<22 random chars>` with the origin gives 404 JSON;
  - `PUT` with no token gives 401;
  - `OPTIONS` lists PUT, DELETE and `X-Publish-Token`.

  An optional `-PublishToken` parameter does a PUT, GET and DELETE round trip
  on a throwaway id.
- README "Shared chapters" gets "From the tablet".
- ARCHITECTURE: the Worker subgraph gains `r8["/shares/ (KV, kept until
  withdrawn)"]` and `shareLoad --> r8`; flow 6's share box names
  `proxyShares`.
- CLAUDE.md: trap 11's sentence, the Never bullet (Q21), and the map's
  `share/` line.
- STATUS: the row.
- `npm run docs:map`, because `share` gains `platform/http`.
- proxy/README, from step 11's review: the sentence on `wrangler tail` and
  `[observability]` should say that turning logging on while debugging may
  record request headers, `X-Publish-Token` among them, so it must be off
  again before the token is used, or the token rotated after.

As built (step 15, short by the owner's word of 2026-12-14): the probes
are `check.ps1 -Shares` (built with the answers, before this step); README
"Shared chapters" gains "From the tablet, through the proxy"; ARCHITECTURE's
Worker diagram gains `/shares/` and flow 6 names `proxyShares`; trap 11 says
the Worker's own routes are in none of the three lists; P3-R3 and
proxy/README record the rollback risk as accepted, rotation the fix; the
proxy/README logging sentence names `X-Publish-Token`. The CLAUDE.md Never
bullet already named the token (Q21); the map's `share/` line is unchanged.

**16. Staging, then release** (the owner):

1. Create the two namespaces and send their ids (before step 11 merges).
2. Set the staging secret, `npm run proxy:stage`,
   `check.ps1 -WorkerUrl <staging> -Origin <staging site>`, `npm run stage`.
3. M on the tablet: Chrome and DuckDuckGo, both orientations. Generate and
   save a token, publish, open the link on another device, update, reload
   there, withdraw.
4. At release, in proxy/README's order: set the production secret, then
   `npm run proxy:deploy`, then `check.ps1` against production with the
   Pages origin, then the tag.

The app tolerates a Worker without the route (P3-D3, P3-D4), so a build
that reaches users first does no harm. It only cannot publish through the
proxy yet.

## P3 Checks

- **Every step:** T, B, L, C and X. verify:share, whose core now includes
  the Worker.
- Q on steps 13-14; D on step 12; U on steps 12 and 14; S and R on step 14.
- **The cloud container** runs all of these. **V** stays the owner's (the
  existing Worker and relay sections).
- **Owner only:**
  - `crypto.subtle.timingSafeEqual` under the pinned `compatibility_date`
    (optional: the comparison does not depend on it). The other figures in
    P3-D5 were checked by the owner on 2026-12-11;
  - the namespaces and secrets;
  - check.ps1 on staging and production;
  - M as in step 16.
  - Only the tablet shows that DuckDuckGo's `fetch` PUT works here. The relay
    suggests it does. It also shows that the password field behaves on
    Android.

## P3 Risks

- **P3-R1. The token travels in a transfer without the box ticked.** It is in
  `API_KEY_STORAGE_KEYS` (step 12). Caught by D's transfer scenarios with a
  fake token.
- **P3-R2. The token leaks into a URL, log, error or the DOM.** A header
  only, fixed error strings. Caught by Q's header assertions and
  verify:share's DOM, console and IndexedDB scan.
- **P3-R3. A leaked token.** It can fill storage, overwrite or delete known
  ids, and break git links. It can never read plaintext. Mitigated by
  per-environment tokens, rotation, no listing, and fall-through on a failed
  open. Caught by verify:share's garbage-at-a-git-id scenario. It can also
  put back an older sealed copy it has seen (a rollback), which the app
  cannot tell from an update: **accepted** by the owner on 2026-12-14
  ("5 accept and document; rotation is the fix", Owner's answers).
- **P3-R4. A timing leak in the comparison.** Hash-then-XOR over fixed
  32-byte digests. Caught by reading (the reviewer). Timing cannot be
  measured here.
- **P3-R5. Quota exhaustion.** Writes happen only after the token check;
  shares are capped at 1 MiB; the figures are checked first. Caught by
  verify:share core (no KV touch on 401) and the owner's dashboard.
- **P3-R6. An oversized or malformed file stored.** The cap is checked twice,
  and the header id against the path. Caught by verify:share core.
- **P3-R7. A build calls a route production does not have yet.** Staging
  first, `proxy:deploy` before the tag, and an app tolerant of an old Worker.
  Caught by verify:share's old-Worker scenario and check.ps1.
- **P3-R8. Old installed builds** cannot open a proxy-only share. Stated, not
  fixable. Caught by nothing. The README says to reload for the update bar.
- **P3-R9. The Worker stops being "stores nothing for long".** A changed
  posture, stated in its comments and README (Q23). Caught by review.
- **P3-R10. Stale reads after an update or delete** while KV propagates.
  Stated with the checked figure. Caught by nothing here. M observes it.
- **P3-R11. The two caps drift** (`bundle.ts` and `worker.js`). Caught by the
  equality check in verify:share core.

# Part 4. Readers translate with the owner's Gemini key

The owner's request of 2026-12-12, in their words: "I would like to be able to
share the tafseer book in reading mode, meaning that whoever i give to them
can tap and translate + get tashkeel. with my own API gemini key. these will
be few and my students so i do not mind this."

Line numbers in this part are at b2b0e39. Part 4 needs part 1's record
fields, `sealPick`, `rebuild`, Settings' Update and "Publish as" (steps 2–4,
built). It needs nothing from part 2 or part 3. "P4 Steps" says what depends
on what.

## P4 Goal

- A share can carry the owner's Gemini key, when the owner ticks a box for
  that share. The box is off by default.
- Whoever opens such a link reads it in Reading mode. A tap on a paragraph
  gives its quick translation and the machine vowelling (tashkīl) of its
  prose, from Gemini, on the owner's key.
- **Done when:**
  - The share sheet's preview and Settings → Published chapters → Update
    each have the box "Let readers translate with my Gemini key", and its
    warning (P4-D3). With the box ticked, the sealed bundle carries the key,
    and the record says only `readerKey: true`.
  - A visitor with an empty browser opens the link and taps a paragraph.
    They see its English, then its vowelled Arabic with the machine label.
    Their requests go to Gemini with the share's key. No other request
    carries that key.
  - After the visit the key is in none of these: the `.bin`, the
    `shareRecords` row, the link, any URL, the visitor's localStorage or
    IndexedDB, the console, the DOM. P4-D2 lists where it may be.
  - A share without the box behaves exactly as today: Study, no switch, no
    request to Gemini.
  - verify:share covers all of this at both tablet sizes. verify:translate's
    record is unchanged, so the owner's own Reading mode is untouched. M on
    the tablet, in Chrome and DuckDuckGo.

## P4 Not doing

- **No Worker route.** This is the owner's decision (P4-D1). The visitor's
  browser calls Google directly, as the owner's own calls do.
- No key in the link, the fragment or a query string. The link keeps its
  shape.
- No Claude for visitors. No Sources, Explain, word gloss ("Meaning"), card
  Vowels or QUL compile for visitors. Each of these keeps reading the
  visitor's own `secrets.ts`, and stays hidden in a share as it is today
  (`readOnly`).
- No Quick tab and no "Keep as card" for visitors. Nothing a visitor
  translates is stored on their device (P4-D7).
- No `SHARE_VERSION` bump, no file layout change, no IndexedDB schema change,
  no `DB_VERSION` bump. The new fields are optional (trap 6, last
  paragraph).
- No change to `cacheKeyFor`, and no change to any input of the owner's cache
  keys (trap 5).
- No new model ID and no model fact in this plan. The models are the ones
  `translation/models.ts` already names.
- No new dependency.
- No key per student, no usage count per visitor, and no rate limit in the
  app beyond what Reading mode already does. The limits are Google's
  (P4-D9).
- No console steps and no numbers for Google's settings in this plan
  (P4-D9, Q42).

## P4 Current state

**Keys.** `services/secrets.ts` keeps one localStorage entry per cloud
provider (`PROVIDER_KEYS`, :25-28) and the sunnah.com key (:30).
`API_KEY_STORAGE_KEYS` (:33) is the list the whole-tablet transfer leaves out
unless its box is ticked (`library/deviceTransfer.ts:159-165`). Nothing else
holds a key. Part 3's publish token is not built yet (step 12).

**Where the reader reads the Gemini key.** From `secrets`, at the moment of
each request:

- Reading mode, `ui/reader/useQuickTranslations.ts`: :246 (a tap's
  translation), :409 (translate ahead stops without a key), :434 (the tap's
  own check), :535 (vowelling).
- `translateOnCloud` (`ui/reader/cloudTranslation.ts`), which a quick
  translation calls at `useQuickTranslations.ts:294`:
  - :126, the key of the *other* provider, for the cross-provider step;
  - :150, the sunnah.com key, for enrichment;
  - :196, both keys, for the verified ḥadīth excerpts.
- Elsewhere, and Part 4 touches none of these: `useTranslator.ts:530`, :866;
  `useCardVowels.ts:99`; `useSources.ts:179`, :336, :367;
  `useWordLookup.ts:41`; `useMeaningAvailable.ts:21`; `CompileTab.tsx:55`;
  `HadithSheet.tsx:134`, :397; `ReaderScreen.tsx:316-321`.

**How Gemini is called.**

- Every Gemini request is a bare `fetch` from the page to `GEMINI_BASE`,
  `https://generativelanguage.googleapis.com/v1beta` (`models.ts:335`). The
  key goes in the `x-goog-api-key` header, never in the URL
  (`translation/gemini.ts:22-34`). ARCHITECTURE.md:32 says the same: "Model
  APIs are called directly with the user's key."
- A quick translation streams (`GeminiProvider.ts:371`,
  `streamGenerateContent?alt=sse`). Vowelling is one `generateContent`
  (`tashkil.ts:205-217`), which takes the key as an argument.
- Google is **not** behind the proxy. It is not in `PROXIED_ORIGINS`
  (`platform/http/WebHttpClient.ts:16-42`). So the request leaves from the
  visitor's page, and its `Referer` is whatever the browser sends for that
  page. `index.html` sets no referrer policy, so the browser's default
  applies (P4-D9).

**Models.**

- Reading mode always asks Gemini on its default model:
  `QUICK_TRANSLATION_PROVIDER` and `QUICK_TRANSLATION_MODEL`
  (`models.ts:288-289`), which is `GEMINI_DEFAULT_MODEL` (:267).
- Vowelling is the same: `TASHKIL_PROVIDER` and `TASHKIL_MODEL` (:298-299).
- A busy model falls back along `GEMINI_MODELS` (:243), then to Claude
  Haiku. The Claude step needs the switch on and an Anthropic key
  (`providers/fallback.ts:64-84`, :83).
- The verified excerpt uses Claude when there is an Anthropic key, else
  Gemini on the card's model (`translation/hadithExcerpt.ts:110-120`).

**The visitor's view.** `ShareScreen` (`ui/share/ShareScreen.tsx`) loads the
bundle into React state (:54-107). It mounts the ordinary `ReaderScreen`
inside `ReadOnlyContext` (true) and a `StorageOverride` with a
`ShareStorageAdapter` (:143-151). `StorageOverride` replaces only `storage`.
The settings, profiles, glossary and http client stay the visitor's own
(`app/AppContext.tsx:109-124`).

What a visitor has who has never opened the app:

- **The provider registry** (`translation/providers/registry.ts`) is a
  module, so it is always there.
- **Settings** are `{ ...DEFAULT_SETTINGS, ...stored }`
  (`AppContext.tsx:146-148`). For a new visitor that means
  `crossProviderFallback: true` (:53), `experimentalFeatures: false` (:55),
  `translateAhead: 2` (:57), `machineVowelling: false` (:58) and
  `showVowelling: true` (:59). So machine vowelling is never asked for:
  `mayRequestVowels` (`translation/cardVowelling.ts:82-86`) needs
  Experimental features and Machine vowelling both on.
- **Profiles.** On first load the app writes the default profile into the
  visitor's own database if it has none (`AppContext.tsx:150-154`). So
  `activeProfile` always exists. It is the visitor's, not the owner's.
- **Glossary.** The visitor's own (`ShareStorageAdapter.ts:446-448`), empty
  for a new visitor.
- **No key.** `secrets` returns '' for every provider.

What the share view does with Reading mode today:

- `useReadingMode(bookId, readOnly)` returns Study in a share and ignores
  the setter (`readingMode.ts:74-92`). The comment at :31-32 says why: "a
  visitor has no key."
- The header's Study | Reading switch is hidden (`ReaderHeader.tsx:127`).
  So is the Quick tab (`ReaderScreen.tsx:641`).
- `ShareStorageAdapter` returns no quick rows and drops their writes
  (:523-543). Its cache lookup misses (`getCardByCacheKey`, :279-281). Its
  comment says Reading mode is forced to Study, "so nothing should ask".
- README "Reading mode" says the same (README.md:1482-1484).

`useQuickTranslations` already works on such an adapter. A row it makes is
put in React state (`upsert`, :164-173) whether or not the store keeps it.
`shownFor` (:182-192) shows it again from there, so a closed and reopened
paragraph asks for nothing. Only a reload loses it.

**The bundle and the record.**

- `isShareBundle` checks the required fields and ignores all others
  (`share/bundle.ts:149-204`). `SHARE_VERSION` is 1 (:59).
- `ShareRecord` (`types/share.ts:25`) holds the share key. The comment above
  it calls that key "content, not a credential", and says a provider API key
  "never enters any record" (:19-23).
- `shareRecords` is in `WORK_STORES` (`idbBackup.ts:34`). So the records,
  with their share keys, are in the work backup, and in the whole-tablet
  transfer whether its box is ticked or not.
- `messageWithoutKey` takes the share key out of an error message
  (`share/updateShare.ts:138-141`).
- `recordFor` (:216-247) writes the record from the bundle. `sealPick`
  (:255-272) builds and seals. `rebuild` (:325-336) is Update's path.

**The owner's UI.**

- The share sheet seals at Preview and again on each "Publish as" change
  (`ShareChapter.tsx:162` `sealFor`, called at :256 and :271). It downloads
  at :280-295.
- Settings' Update seals when its panel opens (`PublishedShares.tsx:270`).
- Withdraw's text (:195-237) speaks of the file, not of anything inside it.

**Error wording.** A rejected Gemini key reads "Your Gemini API key was
rejected. Check it in Settings — this is a key problem, not a rate limit."
(`gemini.ts:91-101`). A model closed to the key says "Pick another Gemini
model in Settings" (:82-89). Both are wrong for a visitor, who has no key of
their own in play and no reason to open Settings.

**Layers.** `node scripts/check-layers.mjs` at b2b0e39: 274 files, 149
directory edges, no cycle, all 11 rules hold. `ui/share` imports `app`,
`share`, `ui/kit` and `ui/reader`. `share` imports `lib`,
`platform/storage` (types only), `retrieval` and `types`.

## P4 Design

### P4-D1. The owner's decision, and the exception to the Never rule

The main session proposed holding the key on the Worker, behind a narrow
route with a cap. The owner turned that down on 2026-12-12, in their words:
"no lets skip the worker for this case, im fine with them having my key they
wont use it for anything else." This is the owner's decision. The plan
records it and does not reopen it. Step 23 enters it in DECISIONS with the
answers to this part's questions.

What it means:

- The key reaches every visitor's browser. Anyone with the link can read it:
  from the decrypted bundle, or from the request header in the browser's
  network panel.
- It is an exception the owner grants to CLAUDE.md's Never rule "Let an API
  key leave `localStorage`".

At approval the owner's edit adds this to the end of that Never bullet, as
Q21's sentence was added (Q45). The bracketed sentence goes in only if Q32
is answered "a dedicated key":

> The second exception is the owner's decision of 2026-12-12
> (`docs/plans/share-updates.md`, Part 4): a shared chapter sealed with
> "Let readers translate with my Gemini key" ticked carries that Gemini key
> inside its encrypted bundle, and nowhere else. [The key is the one saved
> as "Gemini key for shared chapters", which is in `API_KEY_STORAGE_KEYS`,
> not the owner's own Gemini key.] Never in clear: not in the repository,
> the link or any URL, `shareRecords` (which holds only `readerKey: true`),
> a log, an error message or `share:add`'s output. The visitor's app keeps
> it in memory for the share view only and never writes it to their
> `secrets.ts`, localStorage or IndexedDB. Anyone with the link can read it,
> and git history keeps every sealed copy, so withdrawing a share does not
> take it back: only rotating the key at Google does. A share record and
> its published file together open the key, so the work backup and the
> whole-tablet transfer reach it too.

### P4-D2. Where the key may be, and where it never is

It may be:

- in the owner's localStorage behind `secrets.ts`, as today (or in the
  dedicated entry, Q32);
- in memory on the owner's tablet while a bundle is sealed;
- inside the sealed bundle. That is JSON, then gzip, then AES-GCM under the
  share key (`share/crypto.ts:182-212`). So it is in the `.bin` in
  `public/shares/`, in git history, in the deployed copy and, with part 3,
  in KV, always as ciphertext;
- in memory in the visitor's page while the share view is open, and in the
  `x-goog-api-key` header of the requests that page sends to Google.

It is never:

- in clear in the repository, the link, any URL or any query string;
- in `shareRecords`. The record gets `readerKey?: true` and nothing more;
- in a log, the retrieval log, a console line, an error message, the DOM, or
  `share:add`'s output. `messageWithoutKey` is widened (P4-D3), and the
  visitor's error texts are the app's own (P4-D4);
- in the visitor's `secrets.ts`, localStorage or IndexedDB.

**The bundle field.**

```ts
// types/share.ts
export interface ShareReader {
  /** The owner's Gemini key, for Reading mode in this share only. */
  geminiKey: string;
  /** The owner's profile when sealed (Q34), allowExternalLookup forced false. */
  profile: TranslationProfile;
  /** The owner's glossary when sealed (Q34). */
  glossary: GlossaryEntry[];
}

// share/bundle.ts, on ShareBundle
reader?: ShareReader;
```

With Q34's alternative, `profile` and `glossary` drop out and only
`geminiKey` stays.

- The field is optional, so `SHARE_VERSION` stays 1 and `isShareBundle` does
  not change.
- A new `readerOf(bundle): ShareReader | null` sits beside `isShareBundle`.
  It checks the field's shape: a non-empty string key; a profile with a
  string `id`, a string `systemPrompt` and a number `version`; an array of
  entries with string `arabic` and `english`. Anything else gives null. A
  malformed field means a chapter without translation, never a refused
  chapter.
- An old build, such as an installed PWA, opens the file, ignores the field
  and shows Study as today. Part 1's R7 holds.
- The type lives in `types/` so that `app/` can name it without importing
  `share/` (P4-D10).

**The record.** `ShareRecord.readerKey?: true`, set by `recordFor` when the
bundle has `reader`. Absent means no key, which is true of every record made
so far. It is an optional value field, so there is no schema change (D6).

### P4-D3. The owner's side

**The box.** "Let readers translate with my Gemini key". While it is ticked,
this text shows under it, in the notice style (wording for the owner to
approve, Q33):

> Anyone with this link can read your Gemini key and use it. Each tap in
> Reading mode spends your Gemini quota. Withdrawing this share does not
> take the key back: earlier copies of the file stay in git history. To stop
> it, rotate the key at Google, then Update each share that should keep
> working.

- **Default.** Off on a new link. On "Publish as" an existing record, and in
  Settings' Update, it starts as the record says (`readerKey`). Unticking it
  in Update seals a file without the key; the text says older copies still
  hold it.
- **Reseal.** Changing the box seals again, as a "Publish as" change does,
  so the size shown is the size downloaded.
- **No key to send.** With nothing in the entry Q32 names, the box is
  disabled, with "Add a Gemini key in Settings → API keys first." This is
  the owner's own screen, so "disabled, with the reason" is right here;
  "hidden, not disabled" (`app/readOnly.ts`) is the rule for visitors.
- **Read at seal time.** The UI reads the key from `secrets` when it seals
  (`ui/reader → services` and `ui/settings → services` exist), and takes
  `activeProfile` and `glossary` from `useApp()`. It passes `reader` to
  `sealPick(storage, bookId, pick, target, reader)` and
  `rebuild(storage, record, reader)`, which hand it to `buildBundle` as
  `BuildOptions.reader`. `share/` does not import `services`, as in P3-D8.
  After a rotation at Google, the owner pastes the new key into Settings,
  and Update seals with it. Nothing stored has to change.
- **The frozen profile** has `allowExternalLookup: false`, whatever the
  owner's says. Today it is inert for visitors: GeminiProvider never reads
  it (the header of `scripts/verify-translate.mjs` says so), and the Claude
  step is off for visitors (P4-D6). It is forced false so that a later
  change to GeminiProvider cannot turn a visitor's tap into a paid search.
- **Errors.** `messageWithoutKey(cause, record, alsoHide?: string[])` takes
  out the Gemini key too, where the caller passes it. Every error on the
  seal path goes through it.
- **Published chapters.** A row with `readerKey` says "Readers translate
  with your key". Its Withdraw panel adds one sentence: "This share carried
  your Gemini key. Withdrawing does not take it back; rotate the key at
  Google."
- **Size.** The Preview's size includes the profile and glossary. The 700 KB
  warning, and part 3's 1 MiB cap, apply unchanged.

### P4-D4. The visitor's side: one context, read in three places

`app/shareReader.ts` (new) holds `ShareReaderContext =
createContext<ShareReader | null>(null)` and `useShareReader()`. It sits
beside `ReadOnlyContext`, for the reason `app/readOnly.ts` gives: a context
cannot be forgotten at an intermediate layer. `ShareScreen` provides
`readerOf(bundle)`, computed in the same `useMemo` as the adapter
(`ShareScreen.tsx:112-115`). The key lives only in React state and in this
context's value, so it goes when the share view unmounts or the page
closes.

It is read in three places:

1. **`useReadingMode(bookId, readOnly, shareReading)`.** With a reader, a
   share may be read in Reading mode. It opens in Reading mode (Q40). The
   switch changes the mode in memory only. It never writes
   `shamela-reader.reading-mode.<bookId>` (`readingMode.ts:85`): that entry
   is the visitor's device state, travels in their transfer, and would name
   a book they do not have. That is the reason `putReadingPosition` is
   ignored in a share (`ShareStorageAdapter.ts:547-555`).
2. **`ReaderHeader`.** The switch shows when `!readOnly || shareReading`
   (:127).
3. **`useQuickTranslations`.** With a reader:
   - the key is `reader.geminiKey` at :246, :409, :434 and :535, never
     `secrets`;
   - the profile and glossary are the reader's (Q34). `activeProfile` and
     `glossary` from `useApp()` (:98) are renamed, and the reader's are
     used when present. The cache key function is the same (P4-D7);
   - `crossProvider` is false (:305);
   - the `providerKeyFor` handed to `translateOnCloud` (step 17) returns the
     reader's key for Gemini and '' for anything else. So the Claude step
     (`fallback.ts:83`) and the excerpt's Claude path
     (`hadithExcerpt.ts:115`) cannot reach the visitor's own Anthropic key,
     and the excerpt's Gemini path uses the share's key (Q38);
   - translate ahead uses Q37's count, not the visitor's setting (:397);
   - vowelling is on whatever the visitor's Experimental features and
     Machine vowelling switches say (`vowellingOn`, :487). Their Show
     vowelling still decides whether anything is shown (Q36);
   - a failure's message is the visitor's wording (Q43), and every message
     has the key taken out before it becomes a row or a discard reason.

Everything else stays as `readOnly` makes it today: no selection actions, no
card Vowels, no Quick tab, no Meaning, no Sources.

**Sunnah.com.** `translateOnCloud` still reads the sunnah.com key from
`secrets` (:150). For a visitor that is their own key, spent by their own
request, as a share's ḥadīth sheet already does (`HadithSheet.tsx:134`).
Unchanged, and stated here.

**Rejected:**

- *Writing the key into the visitor's `secrets.ts`.* It would mix with their
  own keys, outlive the visit, show in their Settings, and leave in their
  whole-tablet transfer when "Include my API keys" is ticked. Every reader
  feature that reads `secrets` (gloss, Sources, card Vowels, Study
  translate) would spend it.
- *A module variable in `services/`, set by `ShareScreen`.* It outlives the
  share view until a reload, and every reader of `secrets` would have to
  learn of it, which is the same problem.
- *Replacing `settings`, `activeProfile` and `glossary` in
  `StorageOverride`'s value.* One place instead of three, but it changes the
  whole view. The owner's cards would be judged stale against another
  profile (`isStale`). `experimentalFeatures: true` would show experimental
  controls. Every hook that reads settings would see values the visitor did
  not choose. It is narrower to change the one hook that spends the key.

### P4-D5. A visitor who has nothing

The reader field gives a visitor what Reading mode needs and they lack: the
key, the profile and the glossary, plus the switch values above. What they
do have is used as theirs: the registry, the Qurʾān translation id for
enrichment (`settings.quranTranslationId`), Show vowelling.

With Q34's alternative (no profile or glossary in the bundle), a new visitor
gets the default profile (`createDefaultProfile`,
`translation/profiles.ts:66`) and no glossary. A visitor who uses the app
themselves gets their own active profile and glossary.

### P4-D6. Scope: Gemini only

- **Quick translation.** `QUICK_TRANSLATION_MODEL`, with Gemini's own
  fallback chain (the other `GEMINI_MODELS` when one is busy), and never the
  Claude step (Q35). Every step of that chain is still Gemini on the owner's
  key. What each model costs on a paid key is Google's figure, not this
  plan's.
- **Vowelling.** `TASHKIL_MODEL`, no chain (`tashkil.ts:192-200`).
- **Nothing about the model is frozen in the bundle.** When `models.ts`
  changes its default (a model retired), visitors follow it with the next
  deploy, as the owner does. A model id frozen in a file the owner may not
  update for months would go stale, and a retired one would fail every tap:
  `successorModel` migrates profiles, not bundles. The frozen profile
  (Q34) does carry `providerId` and `model`, because `TranslationProfile`
  has them; the quick and vowelling paths do not read them, and `readerOf`
  ignores them rather than validating them. Step 18 says so in a comment
  beside `readerOf`, so no later change starts trusting them.
- **Requests per visitor.** One per tap. One vowelling per opened
  paragraph. Translate ahead as Q37 says. A verified excerpt where a
  paragraph quotes a ḥadīth whose English the visitor's device holds (Q38);
  a new visitor has no ḥadīth data imported, so this is rare. Retry is a
  tap.

### P4-D7. Where the visitor's results live, and the cache keys

- **Memory only** (Q39). The adapter drops `putQuickTranslation`
  (`ShareStorageAdapter.ts:542`) and its lookups miss, so rows live in the
  hook's state for the visit. A reload asks again. The adapter's code does
  not change; its comment at :525-533 is rewritten, since something now
  asks.
- **Cache keys.** `cacheKeyFor` and `quickCacheKeyFor` do not change. A
  visitor's key is computed from the reader's profile id and version and the
  reader's glossary hash, and nothing stores it. Outside a share, the hook
  reads exactly the inputs it reads today, so the owner's cache keys do not
  move (trap 5). P and V pin it.
- **The owner's cards are not served as quick translations.**
  `getCardByCacheKey` still misses in a share. A card is the same
  translation only when it was made on the quick model over the whole
  paragraph, and serving one would need the adapter to answer the cache,
  which it refuses for the reason at :270-278. Not doing.

### P4-D8. Revocation, said honestly

- Git history keeps every committed `.bin` under the same share key (R4). So
  every link holder can read the key from every version that carried it:
  after Update unticks the box, and after Withdraw.
- A part 3 share that lived only in KV keeps no old version there. But
  anyone who opened it has had the key in their browser.
- So the only way to stop a key is to rotate it at Google. After that,
  every share sealed with the old key fails on a tap, with the visitor's
  "refused key" wording. Update seals again with the new key (P4-D3).
- This is said in the box's text, the Update panel and Withdraw (when
  `readerKey`), the README and this plan.

### P4-D9. Limits the owner sets at Google

The calls go from the visitor's page straight to Google (P4 Current state),
so Google sees the visitor's address and the page's `Referer`. The plan
recommends three settings. Each comes **from Google's docs, checked by the
owner**. This plan gives no console step, no field name and no number.

1. **Restrict the key to the Generative Language API.**
2. **An HTTP-referrer restriction to the app's Pages origin.** The page sets
   no referrer policy. A browser's usual default for a cross-origin request
   sends the origin only, without the path. So the pattern may have to name
   the origin, which also covers any other Pages site on that GitHub
   account. Two things are measured, not assumed: whether Google accepts an
   origin-only `Referer`, and what DuckDuckGo's Android browser sends (trap
   8: it is a WebView with its own privacy rules). Step 24 has one tap from
   the deployed site in each browser after the restriction is set.
3. **A quota** on the key's project.

A referrer restriction does not stop someone who copies the key into a
script and sets the header by hand. It stops casual use from another site.
The quota bounds the rest (Q42).

With Q32's dedicated key, a staging or LAN build cannot use that key unless
their origins are listed too. The owner's own key is not affected.

### P4-D10. Layers

No new directory edge:

- `app/shareReader.ts` imports React and `types` (`app → types` exists);
- `ui/share → app`, `ui/reader → app`, `ui/reader → services`,
  `ui/settings → services` and `ui/settings → share` exist;
- `share/` gains only a type from `types` (exists), and does not import
  `services`: the key is passed in.

`npm run layers -- --check` stays green. The layer map is by directory, so
`npm run docs:map` should not change; step 23 runs `-- --check` to confirm.

## P4 Steps

Each step is one commit, closed by its checks and X.

What depends on what:

- 17 depends on nothing.
- 18 depends on part 1's steps 2–4 (built).
- 19 is built only if Q32 is answered "a dedicated key", and before 20.
- 20 depends on 18 (and 19).
- 21 depends on 17 and 18.
- 22 depends on 21.
- 23 depends on 22, and on step 10, whose README section it extends.
- Part 3: no logic depends either way. If step 14 comes first, step 20
  places the box above its publish choice, and Withdraw's sentence covers
  the proxy's Delete too. If step 20 comes first, step 14 keeps both.
- Part 2: step 8 also edits `ShareChapter.tsx` (the picker). No logic
  depends either way (Q44).

| Step | Files | What changes | Checks | Risk |
| --- | --- | --- | --- | --- |
| 17 | `ui/reader/cloudTranslation.ts`, `ui/reader/useTranslator.ts`, `ui/reader/useQuickTranslations.ts` | `translateOnCloud` takes `providerKeyFor` instead of reading `secrets` at :126 and :196; both callers pass `secrets.getProviderKey` | T B L; P (identical); Q (identical); S R; V (owner); X | low: structure only, on the owner's translate path |
| 18 | `types/share.ts`, `share/bundle.ts`, `share/buildBundle.ts`, `share/updateShare.ts` | `ShareReader`, `reader?`, `readerOf`, `BuildOptions.reader`; `sealPick` and `rebuild` take it; `recordFor` sets `readerKey`; `messageWithoutKey` widened | verify:share core (`readerOf`, the seal and open round trip, a record without the key); verify:share (unchanged); T B L D; V (owner); X | low |
| 19 | `services/secrets.ts`, `ui/settings/KeysSection.tsx` (only if Q32 = a dedicated key) | the entry, in `API_KEY_STORAGE_KEYS`; a password field | T B L C; D (a fake reader key in the transfer scenarios, re-baselined); U (the API keys capture, re-baselined); X | high if missed: the key would travel in every transfer |
| 20 | `ui/reader/ShareChapter.tsx`, `ui/settings/PublishedShares.tsx` | the box, its text, the reseal, the disabled reason; Update's box; the row's line; Withdraw's sentence | verify:share (the owner's scenarios and the scan) at both sizes; U (named if a capture moves); S R; T B L C; X | medium: what goes into a public file |
| 21 | `app/shareReader.ts` (new), `ui/share/ShareScreen.tsx`, `ui/reader/readingMode.ts`, `ui/reader/ReaderScreen.tsx`, `ui/reader/ReaderHeader.tsx`, `ui/reader/useQuickTranslations.ts`, `share/ShareStorageAdapter.ts` (comment only) | the visitor's Reading mode on the share's key, profile and glossary; the mode in memory only; no Claude step; the visitor's wording | verify:share (the visitor's scenarios and the scan) at both sizes; P (identical); Q (identical); S R; U (unchanged); T B L C; V (owner); X | high: a key on somebody else's device |
| 22 | `ui/reader/useQuickTranslations.ts` | vowelling on with a reader (Q36); translate ahead by Q37 | verify:share (vowelled text and label, scripture not sent, the ahead count); P (identical); T B L; X | low |
| 23 | README, `public/shares/README.md`, `docs/STATUS.md`, `docs/ARCHITECTURE.md` flow 2, DECISIONS, CLAUDE.md map | the docs move with the code | `docs:map -- --check`, `layers -- --check`, C; X | none |
| 24 | owner only | the key's settings at Google; staging; M | M; Google's own pages | the order |

## P4 Per step

**17. The seam, structure only.**

- `CloudTranslationInput` gains
  `providerKeyFor: (id: CloudProviderId) => string`. At :126,
  `id === useProviderId ? apiKey : providerKeyFor(id)`. At :196,
  `{ anthropic: providerKeyFor('anthropic'), gemini: providerKeyFor('gemini') }`.
  :150 (the sunnah.com key) is unchanged, so the `secrets` import stays.
  Not `keyFor`: `useQuickTranslations` already has a local `keyFor`, the
  cache-key callback, and `translateWithFallback` takes a `keyFor` of its
  own; one name with two meanings in one hook is a trap.
- Callers: `useTranslator.ts:604` and `useQuickTranslations.ts:294` pass
  `secrets.getProviderKey`. `grep -rn "translateOnCloud("` finds no others
  at b2b0e39.
- Checks: P's record identical. P runs the Gemini and Claude groups, the
  busy Flash Lite answered by Flash 3.8, and the Reading mode groups. Q
  identical. B: the main chunk within noise.
- Gap: V on the owner's PC.

**18. The field, the record, the seal.**

- The fields as in P4-D2, each with a comment saying why it is optional and
  why the type is in `types/`.
- `readerOf` beside `isShareBundle`, with a comment saying the frozen
  profile's `providerId` and `model` are ignored, not validated: the quick
  and vowelling paths use the fixed models (P4-D6), and nothing may start
  trusting them.
- Comment rewritten: `types/share.ts:19-23` says a provider API key "never
  enters any record, and leaves the device only in a whole-tablet
  transfer"; it gains the reader-key share as the second way out, as the
  Never rule now says. Found in the review of the part 4 approval.
- `buildBundle` copies `options.reader` into the bundle, with the profile's
  `allowExternalLookup` set to false.
- `sealPick(…, reader: ShareReader | null = null)` and
  `rebuild(storage, record, reader = null)`. Their callers
  (`ShareChapter.tsx:162`, `PublishedShares.tsx:270`) pass nothing in this
  step, so nothing changes yet.
- `recordFor` adds `readerKey: true` when the bundle has `reader`.
- `messageWithoutKey(cause, record, alsoHide = [])`.
- verify-share-core:
  - `readerOf` on a good field, a missing one and five malformed ones (each
    null);
  - `sealBundle` then `openBundle` of a bundle with `reader` returns it
    whole;
  - `recordFor`'s JSON does not contain the fake key;
  - `messageWithoutKey` removes both keys.
- verify:share: every assertion so far passes. A normal publish's bundle has
  no `reader` and its record no `readerKey`.
- D identical: no storage code changes, and the fixture rows lack the field.
- V: the share section passes.

**19. The dedicated key** (only if Q32 is "a dedicated key").

- `SHARE_READER_KEY = 'shamela-reader.share-reader-gemini-key'`, in
  `API_KEY_STORAGE_KEYS`, with a getter and setter, and heard by the
  `storage` listener.
- Settings → API keys: a "Gemini key for shared chapters" password field,
  modelled on `SunnahKeyField` (`KeysSection.tsx:153-177`), with one line:
  "Readers of a share you tick for this can see this key. Use a separate
  key, with limits set at Google."
- D: the transfer scenarios gain a fake reader key. It must be absent from
  the file written without keys, and present only in the one written with
  them. `storage.json` is re-baselined with that diff named.
- U: the API keys capture is re-baselined and named.
- If part 3's step 12 comes first, the two entries sit side by side. Neither
  depends on the other.

**20. The owner's box.**

- `ShareChapter`: the box in the Preview, under "Publish as", with P4-D3's
  default and text. Toggling it reseals through `sealFor`. `useApp()` also
  gives `activeProfile` and `glossary`. The reader is built at seal time.
- `PublishedShares` Update: the same box, starting at
  `record.readerKey === true`. Toggling it runs `rebuild` again. A
  `readerKey` record with no key available now shows the box unticked and
  disabled, with its reason, and the panel says this update drops
  translation for readers.
- The row's line, and Withdraw's sentence.
- verify:share, the owner (a fake key planted in localStorage under the
  entry Q32 names, as `verify-translate.mjs:206-216` plants its keys):
  - the box is off by default, and the bundle has no `reader`;
  - ticked: the warning is on screen. After the download, the decrypted
    bundle carries `reader` with the fake key, the profile (with
    `allowExternalLookup: false`) and the glossary. The record has
    `readerKey: true`;
  - the fake key's string is in none of: the `.bin` bytes (searched as
    UTF-8, and as base64 and base64url of its bytes), the record's JSON, the
    link, the page URL, the DOM, the console, any localStorage entry other
    than its own, any IndexedDB store;
  - Settings' Update: the box starts ticked; kept, the next revision still
    carries the key; unticked, the next revision has no `reader` and the
    record loses `readerKey`; ticked again, it comes back. Rotation: a new
    fake key in localStorage, and the next Update carries the new one;
  - with no key saved, the box is disabled with its text;
  - `share:add`'s output (stdout and stderr) does not contain the key;
  - Withdraw's panel shows the sentence for a `readerKey` record.
- U: the Published chapters capture (its seeded rows have no `readerKey`)
  and the share dialog's first state should not move. If one does, it is
  named.
- S and R, because the sheet is mounted from `ReaderSheets`.

**21. The visitor's Reading mode.**

- `app/shareReader.ts`. `ShareScreen` provides it from
  `readerOf(state.bundle)`, memoised with the adapter.
- `readingMode.ts`: in a share with a reader, the mode starts as Q40 says,
  and the setter changes state only. Without one, as today. The pure
  functions do not change (V tests them with a fake `ModeStore`).
- `ReaderScreen` passes whether there is a reader. `ReaderHeader`'s
  condition changes.
- `useQuickTranslations` as in P4-D4, apart from vowelling and translate
  ahead (step 22).
- The visitor's wording: a small pure function beside the hook maps a
  failure by its kind (Q43). Every message has the key taken out.
- Comments rewritten: `readingMode.ts:31-32`,
  `ShareStorageAdapter.ts:525-533`, `ShareStorageAdapter.ts:270-278` ("A
  visitor cannot translate anything, so nothing should ever consult it":
  `useQuickTranslations` calls `getCardByCacheKey` in a reader-key share),
  `ShareScreen.tsx:16` ("No account, no key", which becomes "no key of
  their own"), `loadShare.ts:7` ("no account, no key") and
  `app/readOnly.ts:25` ("they have no key"). Found in the review of the
  part 4 approval.
- verify:share, the visitor, in a fresh context at both sizes, with the fake
  raw URL serving the reader-key file. The Gemini host is answered from
  canned replies in `verify-translate.mjs`'s shapes, each held until the
  scenario answers it. Every other off-origin request is aborted and
  counted.
  - The share opens in Reading mode, with the switch. Study shows the
    owner's cards, as today.
  - A tap on a commentary paragraph with no verse or ḥadīth in it sends one
    `streamGenerateContent` request whose `x-goog-api-key` is the share's
    fake key. The English shows under the paragraph. Closed and reopened, it
    sends nothing.
  - The visitor's own fake Gemini and Anthropic keys, planted beforehand,
    appear in no request. With every Gemini model answering 503, the chain
    ends in the visitor's "busy" wording, and nothing goes to
    `api.anthropic.com`.
  - A canned 400 naming the key gives the visitor's "refused key" wording,
    with no "Settings" in it.
  - After the visit: no localStorage value contains the share's key, and no
    `shamela-reader.reading-mode.*` entry was written. Every IndexedDB store
    is dumped: no row contains the key, and `quickTranslations` is empty.
    The console, the DOM, the page URL and its history are free of it, and
    so is `services/retrievalLog` (it is in memory, and
    `hadithExcerpt.ts:273` writes raw error messages to it). It is read
    after the visit by a hash navigation to `#/settings/about` (Settings →
    Retrieval) in the same page, which keeps the module's state, opening
    each record's request and response; a value past the log's 1,200
    character cut would not show. That route needs
    `shamela-reader.onboarded` and `shamela-reader.catalogOffered` set to
    '1' before the share link is first loaded, as the owner side does
    (`verify-share.mjs:305-306`): the setup gates in `App.tsx:66-87` read
    them once, and without them the navigation shows the catalog, not
    Settings. Planting them, with the visitor's own keys, is the one
    departure from "a fresh context", and the localStorage check after the
    visit expects those two flags.
  - The share's key appears in no request to any host but Gemini's, the
    aborted requests included, as the visitor's own keys appear in none.
  - A share without the box: Study, no switch, and a tap on a paragraph
    sends nothing.
- P identical: outside a share nothing has changed.
- U unchanged: no capture shows a shared view (`verify-markup.mjs:225`).

**22. The visitor's vowels and translate ahead.**

- `vowellingOn` is `settings.showVowelling` with a reader, and
  `mayRequestVowels(settings)` without one. The ahead count comes from Q37
  with a reader.
- verify:share:
  - the opened paragraph's vowelling is one `generateContent` request with
    the share's key;
  - for a paragraph with a `quran` span, the texts sent leave the verse
    out;
  - the vowelled text is shown with the machine label;
  - with Show vowelling off in the visitor's own settings (written into
    their IndexedDB beforehand), no vowelling is asked for;
  - after a tap, the number of requests ahead is Q37's.
- P identical.

**23. Docs.**

- README "Reading mode": :1482-1484 rewritten, since a shared chapter is
  read in Study unless its owner sealed a Gemini key into it. :1521 and
  :1539 gain "a visitor's quick translations are kept in memory only".
- README "Shared chapters" (from step 10) gets "Readers translating with
  your key": P4-D2, P4-D3, P4-D8 and P4-D9.
- `public/shares/README.md`: one paragraph. Some files carry a key inside,
  and rotation is the only way to stop it.
- `docs/STATUS.md`: the row.
- `docs/ARCHITECTURE.md` flow 2 ("Reading mode: tap a paragraph", :92) gains
  the share's path: the key from `app/shareReader.ts`, nothing stored.
  `:32` ("Model APIs are called directly with the user's key") gains "or,
  in a reader-key share, the key sealed in it", and flow 6's share node
  (:262) names the reader field.
- DECISIONS: the owner's decision of 2026-12-12, in their words, and the
  answers to Q32–Q45.
- CLAUDE.md: the map's `share/` line gains "a share may carry the owner's
  Gemini key for readers". The Never edit is made at approval (P4-D1), not
  in this step.

**24. Owner only.**

1. If Q32 is "a dedicated key": create it at Google, with the restrictions
   and the quota of Q42, from Google's docs. Paste it into Settings → API
   keys.
2. Only after the release that holds part 4 is live (P4-R7): publish a
   reader-key share of the owner's own tafsīr. Open the link on another
   device, in Chrome and in DuckDuckGo, in both orientations: tap, English,
   vowels; translate ahead as Q37 says; Study shows the cards.
3. With the referrer restriction set: the tap works from the Pages site in
   both browsers, and the owner's `curl` with no `Referer` is refused, which
   shows the restriction is on.
4. Rotate once: a tap on the old link says the key was refused. Update; the
   link works again once raw's cache lets go of the old file.

## P4 Checks

- **Every step:** T, B, L (`-- --check`), C and X. verify:share from step 18
  on.
- **P** on steps 17, 21 and 22, identical each time: the owner's cards and
  Reading mode. **Q** on steps 17 and 21, identical, since no provider call
  site changes (`gemini.ts`, `GeminiProvider.ts` and `tashkil.ts` are not
  touched).
- **S and R** on steps 20 and 21. **D** on step 18 (identical) and step 19
  (re-baselined, named). **U** on steps 19 and 20 (re-baselined only where
  named), and on 21 to show that nothing moved.
- **The cloud container** runs all of these except V and M.
- **Owner only:**
  - V after steps 17, 18 and 21: the reader's translation logic,
    `share/bundle.ts` and `readingMode.ts` (V's share and Reading mode
    sections);
  - Google's settings (P4-D9, Q42);
  - M (step 24). Only the tablet and a second device show whether
    DuckDuckGo's `Referer` satisfies Google's restriction, how the taps and
    vowels feel on the owner's real tafsīr, and how fast the quota goes.

## P4 Risks

- **P4-R1. The key in clear somewhere public or logged.** P4-D2's list.
  Caught by verify:share's scans (the `.bin` bytes, the record, the link,
  URLs, the DOM, the console, `share:add`'s output) in steps 20–22, and by
  the reviewer reading every new string.
- **P4-R2. The key written to the visitor's device.** Memory only, the mode
  not written, quick rows dropped by the adapter. Caught by verify:share's
  dump of localStorage and IndexedDB after the visit.
- **P4-R3. The visitor's own keys spent, or Claude reached.** `providerKeyFor` gives
  '' for anything but Gemini, and the Claude step is off. Caught by
  verify:share's planted visitor keys and the all-busy chain.
- **P4-R4. The owner's own path changes** (cache keys, cards, Reading mode).
  Step 17 is structure only, and outside a share the hook reads the same
  inputs. Caught by P (identical) and V (which pins `cacheKeyFor`).
- **P4-R5. A link holder, or someone they pass the key to, abuses it.** Not
  preventable in code, and accepted by the owner (P4-D1). Bounded by Google's
  restrictions and quota (Q42), and stopped by rotation. Caught by Google's
  usage pages, not here.
- **P4-R6. The owner believes Withdraw takes the key back.** The box, the
  Update panel, Withdraw and the README say otherwise (P4-D8). Caught by the
  reviewer reading the wording.
- **P4-R7. Visitors on an older deployed build.** The bundle opens in Study
  and nothing translates, which does no harm. A share with the box is
  published only after the release that holds part 4 is live (step 24).
  Caught by M.
- **P4-R8. Backups and transfers open the key.** A record holds the share
  key, and the `.bin` is public. So the owner's work backup, or a transfer
  file even without "Include my API keys", together with the repository,
  gives the Gemini key. Stated in the Never text and the README (Q41).
  Caught by nothing in code.
- **P4-R9. The referrer restriction refuses real visitors**, because of
  DuckDuckGo's `Referer` or an origin-only `Referer` the pattern does not
  match. Measured in step 24 before the circle gets the link. A refused
  visitor sees the "refused key" wording, not a blank.
- **P4-R10. A Gemini error message carries the key, or tells a visitor to
  open Settings.** Messages have the key taken out and are replaced by the
  visitor's wording. Caught by verify:share's canned errors and the DOM
  scan.
- **P4-R11. A malformed `reader` field breaks a link.** `readerOf` returns
  null, and the chapter opens without translation. Caught by
  verify-share-core's malformed cases.
- **P4-R12. A share without the box changes.** No `reader`, no `readerKey`,
  Study, no switch, no request. Caught by verify:share's existing assertions
  and the no-box visitor scenario.
- **P4-R13. The bundle grows by the glossary.** The Preview shows the size,
  and the 700 KB warning and part 3's cap apply. Caught by the Preview and
  verify:share's size line.
- **P4-R14. A model change in `models.ts`** reaches visitors at the next
  deploy. A retired model fails for them as it would for the owner. Nothing
  is frozen (P4-D6), so the fix is the same deploy. Caught by Q and P on
  that change.

## Questions

**Parts 1 and 2**

**Q1. Where does Update live?** Recommended: both. Settings for "same range,
more work"; the share sheet's "Publish as" for a re-picked, widened or
narrowed range, and for old records.

**Q2. The cap on one link in āyah mode, and on widening by update.**
- (a) at most one ḥizb's worth: a rubʿ, two consecutive rubʿ, a ḥizb, or a
  sūrah that fits in two consecutive rubʿ; a longer sūrah only by ḥizb or
  rubʿ (recommended);
- (b) one juzʾ;
- (c) no cap, only the existing 700 KB warning.

Chapter mode keeps its 40-node limit in all three.

**Q3. What does an Update rebuild?** Recommended: the exact block span
published (immutable block ids). The alternative is to recompute from the
TOC node or āyah unit, which picks up new sub-headings or re-detection but
can move the boundaries silently.

**Q4. Records made before this change (no range stored).** Recommended:
Update disabled in Settings with directions; re-pick the range in the share
sheet and choose the record under "Publish as" (a `rangeLabel` match is only
a preselection). The alternative is to match `rangeLabel` against TOC titles
and rebuild automatically.

**Q5. The deployed-copy fallback.** It serves the last release's copy when
raw fails, and keeps a withdrawn share alive until the next release.
- (a) keep it, document it, and correct the two texts that say withdrawal is
  immediate (recommended);
- (b) drop the fallback for shares with revision > 1;
- (c) keep it and show "copy from the last release" when it answered.

May the docs-only correction go in this change, or only the FOUND_ISSUES
entry?

**Q6. Show visitors when the share was updated?** Recommended: yes, one line
in the contents drawer of a shared view ("Updated 11 Dec 2026"), no banner.
Or nothing.

**Q7. History.** Every earlier version, including notes later deleted,
stays readable to link holders in git history. Recommended: accept it, say
it in the update panel and README, and keep "Publish as a new link" for
when that matters. Agreed?

With Part 3, this holds only for shares that were ever committed. A share
that lives only on the proxy is overwritten in place, and keeps no older
version anywhere (P3-D4).

**Q8. share:add replacing a file.** Recommended: refuse without `--replace`
(exit 1, printing both sizes and times), and fix the header comment. Or keep
replacing with a louder line. A revision in the clear header is not
recommended (it changes the file layout).

**Q9. Source of the rubʿ/ḥizb boundaries.** Tanzil's metadata,
fawazahmed0/quran-api's info file, or the quran.com API v4. Licences are not
verified by this plan. Recommended: whichever the owner accepts after reading
its licence, with a second one used only as a build-time cross-check. The
plan cannot proceed past step 5 without it.

**Q10. Which books get "By āyāt"?** Recommended: any book where at least two
lemmas are found, whatever its category. Or only books in Shamela's تفسير
category.

**Q11. Headings between two units.** Recommended: a sūrah heading or a new
contents node, and the text after it up to the next lemma, opens the next
unit. The alternative: everything after a lemma belongs to it, headings
included.

**Q12. Which reference identifies a paragraph's āyah?** Recommended: the
book's own citation (a verse span's reference, then a citation span), then
detection (exact before partial), keeping only the longest non-decreasing run
so quotations elsewhere in the commentary are ignored. Agreed?

**Q13. Units and labels.** Sūrah, ḥizb and rubʿ only (no juzʾ, given Q2)?
And labels in Arabic such as «الحزب ٣ — البقرة ٧٥–٩١» and «الحزب ٣، الربع ٢
— البقرة ٩٢–١٠٥» (recommended), or English ("Ḥizb 3, quarter 2 —
al-Baqarah 92–105")?

**Q14. The comment at `ShareChapter.tsx:194`** ("Recorded before the link is
shown", written after the download). Recommended: correct its wording in
step 4, which rewrites `publish` anyway, and record it in FOUND_ISSUES. Or
leave it with only the FOUND_ISSUES entry.

**Q15. Order of Published chapters.** Recommended: unchanged, newest first by
first publication (no storage change), with "rev n · updated …" on the row.
Or sort by last update, which changes `listShareRecords` and check D's
record.

**Q16. A check on a real tafsir.** Recommended: none in V; the synthetic book
in verify:share plus M on the owner's own tafsir on the tablet, nothing
committed. Or a V section over a tafsir in the owner's `fixtures/`, if there
is one.

**Part 3, publishing from the tablet**

**Q17. Where does the visitor's file come from?** Recommended: try the
Worker first for every id, then raw, then the deployed copy, with the link
unchanged. Or a marker in the link (rejected in P3-D3: old builds drop it on
the Library, or still cannot fetch).

**Q18. GET behind `ALLOWED_ORIGINS`, or open to any origin?** Recommended:
behind it. The visitor is always on the app's origin. Opening it gains
nothing.

**Q19. Which header carries the token?** Recommended: `X-Publish-Token`. It
keeps check Q's "no `Authorization`" rule whole, and the Worker's promise
about `Authorization` untouched. Or `Authorization: Bearer`, which needs Q's
rule changed and the preflight listing it.

**Q20. One token, or one per environment? Who makes it?** Recommended: one
for staging and another for production, made by the app's Generate button
and pasted into `wrangler secret put`. Or one shared token, or one the
owner makes on the PC.

**Q21. The token under the Never rule.** Recommended: treat it exactly as an
API key, and extend CLAUDE.md's Never bullet to name "the share publishing
token" (your edit). The share key stays "content, not a credential". Agreed?

**Q22. Where in KV?** Recommended: a new namespace `SHARES` (and
`SHARES_STAGING`). Or a `shares/` prefix inside `TRANSFERS`.

**Q23. Permanent storage on Cloudflare.** Shares are kept until withdrawn,
with no TTL. That ends the Worker's "nothing kept beyond an hour" posture
(ciphertext only; the id in clear, as on GitHub). Accept?

**Q24. The size cap.** Recommended: 1 MiB, enforced in the app and the
Worker, tied to the chapter-sized unit in `bundle.ts`. Should the same cap
also refuse the download path, or only warn there as today?

**Q25. A rate limit on PUT beyond the token?** Recommended: none in code.
Refused requests touch no KV. Use the dashboard's rate limiting if ever
needed. Or a limit in the Worker.

**Q26. What Withdraw does for a proxy share.** Recommended: one press
DELETEs from KV, and the local record is forgotten only after the Worker
confirms. The text says caches may serve it for up to the propagation time
and that saved copies remain. Or two separate buttons.

**Q27. Existing `public/shares` files.** Recommended: they stay in git. An
update from the tablet moves a share to the Worker (which then wins). The
panel suggests deleting the git file. Or migrate them all to KV in one go
(not planned), or never let a git share be updated through the proxy.

**Q28. The PC path.** Recommended: keep the download and `share:add` as the
fallback (no proxy, no token, or by choice). Agreed?

**Q29. Fall through when a fetched file fails to open.** Recommended: yes,
the next URL is tried when a file fails to decrypt or does not match its
id. It protects git links from bad Worker copies. Or keep today's "first OK
answer wins".

**Q30. The default in the share sheet** when the build has a proxy and a
token is saved. Recommended: "Publish through the proxy". Or the download.

**Q31. The GitHub contents API.** Recommended: not doing it (P3-D6: a
repository-wide token on the tablet, a commit per update kept forever,
raw's delay). Agreed?

**Part 4, readers translating with the owner's key**

**Q32. Which key travels in the bundle?** Recommended: a dedicated Gemini
key, made for shared chapters only and saved in its own field in Settings →
API keys (step 19). A quota used up by students then never stops the owner's
own lesson. Its referrer restriction does not break the owner's staging or
LAN builds. And rotating it after a leak leaves the owner's tablet working.
Or the owner's own Gemini key, as saved today: no new field, but the three
points above go the other way. Whether a quota belongs to a key or to its
project is from Google's docs, checked by the owner.

**Q33. The box and its text.** Off by default on a new link. On "Publish
as" an existing record and in Settings' Update, it starts as the record
says. The warning as written in P4-D3. Recommended: as written. Or other
wording.

**Q34. Whose profile and glossary does a visitor's tap use?** Recommended:
the owner's, frozen into the bundle when sealed, so students get what the
owner gets in Reading mode and every student gets the same. Before that:
the glossary may come from the supplied lists in `glossary-sources/`, which
CLAUDE.md's Never list keeps out of the repository. In a bundle it is
encrypted, but every student can read it. May it go to the students? If
not, freeze the profile only and send no glossary. Or the visitor's own
profile and glossary: for a new visitor, the default profile and none.

**Q35. Model and fallback.** Recommended: the fixed quick and vowelling
models in `models.ts`, Gemini's own fallback chain when a model is busy, and
never the Claude step. Nothing about the model is frozen in the bundle
(P4-D6). Or the default model only, with no chain: fewer requests, but a
busy model fails the tap.

**Q36. Vowels for visitors.** Recommended: on in every reader-key share,
whatever the visitor's Experimental features and Machine vowelling switches
say, with their Show vowelling still deciding the display. Or a second box
at publish ("and add vowels").

**Q37. Translate ahead for visitors.** Recommended: 0, so a request is only
ever a student's own tap, and the quota goes on what students read. Or the
app's default, 2 (three translation requests per tap). Or the owner's own
setting, frozen when sealed.

**Q38. Verified ḥadīth excerpts.** Recommended: allowed, on the share's
Gemini key, as part of the same pipeline (rare for a new visitor). Never the
visitor's own Anthropic key. Or off in a share.

**Q39. Where a visitor's translations live.** Recommended: in memory for the
visit. Nothing is written to their device, and a reload asks again. Or their
own `quickTranslations` store, which this plan rejects: the adapter's rule
is that a shared chapter never enters the visitor's database.

**Q40. How a reader-key share opens.** Recommended: in Reading mode, with
the Study | Reading switch shown, and the mode kept in memory only. Or in
Study, with the switch.

**Q41. Backups and transfers.** A share record holds the share key, and the
work backup and the whole-tablet transfer carry the records, the transfer
even with "Include my API keys" unticked. With the public `.bin`, either
file opens the Gemini key. Recommended: accept it, say it in the Never text
and the README, and rotate the key if such a file goes astray. Or leave the
share key out of the backup and transfer for records with `readerKey`, which
breaks Copy link and Update on the other tablet. Not recommended.

**Q42. Google's limits.** Recommended: the owner sets, from Google's docs,
an API restriction to the Generative Language API, an HTTP-referrer
restriction to the production Pages origin only, and a quota, then reports
what was set. Step 24 measures one tap in Chrome and one in DuckDuckGo from
the deployed site. Which origins go in the restriction: Pages only
(recommended), or Pages and staging?

**Q43. What a visitor reads when a tap fails.** Recommended:
- a refused key: "The key this chapter was shared with was refused. Whoever
  sent you the link can update it.";
- a rate limit: "Too many requests on the shared key just now. Try again in
  a minute.";
- busy, or anything else: "Gemini could not translate this paragraph just
  now. Tap Retry to ask again."

Never Gemini's own text with "Settings" in it. Or other wording.

**Q44. When to build part 4.** Recommended: after step 10, so part 2 is
finished and its README section is there to extend, and before part 3, so
step 14 builds its publish choice next to the box. Or now, before step 7.

**Q45. The CLAUDE.md Never text.** Recommended: added at approval exactly
as written in P4-D1, with the bracketed sentence only if Q32 is answered "a
dedicated key". Agreed?

## Owner's answers

Given in chat on 2026-12-11. "As recommended" means the recommendation
written under the question above, unchanged.

- **Q2:** (a). One ḥizb at most per link. Corrected by the owner on
  2026-12-12 (below): one ḥizb is four rubʿ, so a link holds a whole ḥizb,
  any run of up to four consecutive rubʿ, or a sūrah that fits within that.
  (Option (a) and this answer first said two consecutive rubʿ.) A longer
  sūrah is shared by ḥizb or rubʿ. Widening a share by an update is held to
  the same cap. Chapter mode keeps its 40-node limit.
- **Q9:** Tanzil's Qurʾān metadata (the ḥizb quarters), cross-checked at
  build time against the quran.com API v4. The owner reads the header of
  `quran-data.js` for its terms before step 6. **Step 6 does not start until
  the owner confirms.**
- **Q21:** yes, the publishing token is an API key. CLAUDE.md's Never
  bullet is extended to name "the share publishing token" (done with this
  approval, at the owner's request).
- **Q23:** accepted. Shares are kept on Cloudflare until they are withdrawn.
- **Q24:** 1 MiB, enforced in the app and in the Worker. The download path
  keeps only its warning.
- **Q1, Q3–Q8, Q10–Q20, Q22, Q25–Q31:** as recommended. In particular:
  - Q5 is (a), and the docs-only correction of the two texts that say
    withdrawal is immediate goes in this change.
  - Q6 is yes: step 9 is built.
  - Q14: the comment is corrected in step 4.
  - Q19: the header is `X-Publish-Token`.
  - Q22: new namespaces `SHARES` (production) and `SHARES_STAGING`.
- **KV figures** (Cloudflare's docs, checked by the owner on 2026-12-11):
  - the largest value is 25 MiB;
  - the Free plan allows 1,000 writes a day to different keys, 1 write a
    second to the same key, and 100,000 reads a day;
  - storage is 1 GB per account and per namespace, so proxy/README.md's
    "1 GB a day" is corrected;
  - propagation takes "up to 60 seconds or more";
  - a Worker on the Free plan gets 10 ms of CPU a request, so the PUT body
    is streamed into KV as the transfer route does.

  P3-D5 carries them. Only `timingSafeEqual` is still to check, and nothing
  depends on it.
- **Tanzil's terms** (2026-12-12, the owner's word: "i agree with tanzil
  terms lets proceed"). The owner has read the header of Tanzil's
  `quran-data.js` and accepts its terms, so step 6 may start. Its
  attribution goes in the generated file's header and in the RESOURCES
  row.
- **The `rangeLabel` fix** (2026-12-12, the owner's word: "i agree"). A new
  publish used to read its label from the live start and end at Download,
  so a scroll between Preview and Download recorded another chapter's name.
  The fix, built in step 4 (`316f8b3`), captures the label with the pick at
  Preview, and is kept. Step 10's FOUND_ISSUES entry records it as fixed.
- **Rubʿ 106** (2026-12-12, the owner's word: "15:49 (quran.com)", asked
  where the printed Madani muṣḥaf puts the rubʿ sign in al-Ḥijr, page 264).
  Tanzil gives 15:50, quran.com 15:49; all other 239 starts agree. The table
  uses 15:49, recorded as a ruling in `scripts/build-quran-divisions.mjs`.
- **KV namespaces** (2026-12-12): created by the owner. The ids are under
  step 11.
- **Order:** steps 1–5 now. Before step 11, the owner gets the exact
  commands for this repository: creating the `SHARES` and `SHARES_STAGING`
  namespaces, and setting the token on staging and on production.
- **Part 4 (Q32–Q45):** all as recommended (2026-12-12, the owner's word:
  "Yes, as recommended"), on top of the owner's decision in P4-D1 to skip
  the Worker. In particular:
  - Q32: a dedicated "Gemini key for shared chapters", in
    `API_KEY_STORAGE_KEYS`, not the owner's own Gemini key;
  - Q34: the owner's profile and glossary are frozen into the bundle. The
    glossary may go to the students: it is sealed with the chapter, as the
    book text is, and every student can read it;
  - Q35: the fixed quick and vowelling models in `models.ts`, Gemini's own
    fallback chain, never Claude;
  - Q41: accepted, and said in the Never text;
  - Q42: the owner sets Google's limits from Google's docs and reports them:
    the API restriction, a referrer restriction to the production Pages
    origin only (not staging), and a quota;
  - Q44: part 4 is built after step 10 and before part 3;
  - Q45: the Never text in P4-D1, with the bracketed sentence (Q32 chose
    the dedicated key), added to CLAUDE.md with this approval.
- **Step 7's review questions** (2026-12-12, asked in chat after step 7's
  review). Each quotes the question and the option the owner chose word for
  word.
  - *The size cap.* Asked: "Step 8 caps a share at "one ḥizb", but the plan
    also says "two rubʿ" — and a ḥizb is four rubʿ. What is the largest
    share by āyāt?" Chosen: "One ḥizb = 4 rubʿ (Recommended) — Up to four
    consecutive rubʿ in one link (a whole ḥizb, or any run of up to 4
    quarters), and a sūrah that fits in that. The plan's "two rubʿ" text is
    corrected."

    The session's note (2026-12-12), not the owner's words: D4, the Q2
    answer and step 8 are corrected; the cap is step 8's to build.
  - *The first sūrah's heading.* Asked: "The first sūrah in a book loses its
    heading and introduction (they go to no unit), while every later sūrah
    keeps its heading. Fix it?" Chosen: "Walk back to its heading
    (Recommended) — The first unit starts at the nearest heading before the
    book's first verse (a chapter title or new contents entry), never
    reaching back into the book's preface."

    The session's reading (2026-12-12), not the owner's words: the walk
    goes back through every block under the first lemma's owning node (the
    highest ancestor of its node that does not contain the book's opening,
    the first block before the lemma whose node the contents list),
    `chapter_title`s inside it included, and stops at its first block, so
    that the first sūrah keeps its heading and introduction as a later
    sūrah does. No block outside that node is taken, and none at or before
    the opening unless the lemma's own node holds it (a book with no
    preface that opens with the sūrah heading on that node, where the
    opening belongs in the unit), so a title page on no node or an unlisted
    one does not let the walk reach the preface (`67e00c9` tested the book's first block
    and did, with one root). The preface is known only as the entry holding
    the opening, so a preface inside a volume entry, after a title page
    listed at the top level, is still taken: D9 rule 4. With no listed
    block before the first lemma: the lemma. With no contents to go on (no
    node, or no contents nodes passed): the nearest `chapter_title`, or the
    block after the nearest block under a node not inside the lemma's, else
    the first lemma. D9 rule 4 says so.
  - *Sub-headings inside a lemma's commentary.* Asked: "A sub-heading inside
    a verse's commentary (e.g. «فصل», «مسألة» as its own contents entry)
    moves the unit boundary, so the rest of that commentary goes to the next
    unit. Change the rule?" Chosen: "Only same-level headings (Recommended)
    — A new contents entry moves the boundary only if it is not inside the
    previous verse's own entry. Needs the book's contents passed to the
    mapping; step 8 wires it in."

    The session's reading (2026-12-12), not the owner's words: a
    `chapter_title` whose own node is strictly inside the previous lemma's
    node does not move the boundary, since a titled sub-entry is still a
    sub-entry; a `chapter_title` on the lemma's own node, outside it or on
    no node still does, so a sūrah heading keeps working in books whose
    contents give the sūrahs no entries, which the ruling does not address.
    A null node is inside only a null node. The mapping takes the book's
    contents nodes (`identifyAyat`, `ayahRange`). D9 rule 3 says so.
    (`a391bde` had every `chapter_title` move the boundary, from the
    coordinating session's brief; the owner never said that.)
  - *A quotation of the next unit's first āyah in the preceding lemma's
    commentary.* Asked: "If the commentary just before a unit quotes that
    unit's first verse with a reference, the unit starts at the quotation,
    inside the previous commentary. How to handle it?" Chosen: "Show it, I
    adjust (Recommended) — No guessing rule: step 8's Starts/Ends preview
    shows the first and last paragraph, and you widen or narrow before
    downloading."

    The session's note (2026-12-12), not the owner's words: the code
    comment and step 7's As built say "shown in the preview, not guessed".
- **Step 8's narrowing control** (2026-12-12, asked in chat after step 7).
  Asked: "In step 8, how should you narrow a by-āyāt share whose start or
  end lands wrong?" Chosen: "Switch to paragraphs". The option as offered:
  from the by-āyāt preview, one tap carries the current start and end into a
  paragraph range, which is what the share is recorded as, so Update keeps
  the exact paragraphs; the label keeps the unit's name. (Rejected: "Trim
  buttons", one paragraph earlier/later inside the by-āyāt view, with the
  trims stored on the share.)

  The session's notes (2026-12-12), not the owner's words:
  - The offer called the paragraph picker "existing". It is not: the sheet
    picks by chapter (From / Through). Step 8 builds it (D10, "By
    paragraphs").
  - The offer said trims would have to be stored for Update to keep them.
    D2 already rebuilds every kind from the stored first and last block ids,
    so either option keeps the exact paragraphs on Update; what the choice
    settles is the control and the record's `by`.
- **Step 8's review questions** (2026-12-13, asked in chat after step 8's
  review).
  - *Slack at the cap.* Asked: "A share already at four rubʿ can still take
    up to 20 paragraphs of a neighbouring rubʿ's commentary or heading at
    each end, as long as no āyah of that rubʿ comes in. Is that slack
    acceptable?" Chosen: "Allow it (Recommended) — Only āyāt count toward
    the cap. You can take in the commentary next to a unit, e.g. a quotation
    of the next sūrah's first verse, without being refused."

    The session's note (2026-12-13), not the owner's words: D10's
    Narrowing paragraph and `rubsOfParagraphs`'s comment state it; the
    guard is unchanged.
  - *The default unit.* Asked: "When you open the share sheet with a
    sūrah's (or rubʿ's) opening heading on screen, it currently offers the
    unit before it. Which unit should it open on?" Chosen: "The unit on
    screen (Recommended) — Open on the unit whose span holds the paragraph
    on screen, so the heading you're looking at picks its own sūrah or
    rubʿ."

    The session's note (2026-12-13), not the owner's words: built as
    `unitHoldingBlock`, falling back to the lemma rule (`unitAtBlock`) for a
    block no unit's span holds (the preface, a closing chapter); D10 and
    step 8's As built say so.
- **Order after step 8** (2026-12-13, the owner's words in chat): "Skip
  step 9." and "start part 3 (steps 11–14) on a new branch from main. Hold
  part 4 until I say so." Step 10 (docs) is done on this branch in one
  commit.

  The session's note (2026-12-13), not the owner's words: this replaces
  Q44's answer ("part 4 is built after step 10 and before part 3"), so step
  14 builds its publish choice without part 4's box beside it, and step 23
  extends the README section when part 4 comes. Q6's "yes" stands as
  answered, but step 9 is not built.
- **Part 3's six open questions** (2026-12-14, the owner's words in chat):
  "Answers: 1 yes, staging only. 2 step 11. 3 yes, delete; check size and
  token before writing. 4 hide it under a closed "Publishing chapters"
  section. 5 accept and document; rotation is the fix. 6 retry once, then a
  plain error that shows the link. Merge #88 now. Then continue part 3; keep
  step 15's docs short."

  The questions, as the session put them: 1, may a session stage the
  Worker; 2, does the staging probe go in step 11 or step 15; 3, should the
  Worker delete a refused upload that Cloudflare stored anyway; 4, should
  the Publishing token field be hidden from students; 5, the leaked-token
  rollback (a leaked token can put an older sealed copy back); 6, a record
  write that fails after a good PUT.

  The session's notes (2026-12-14), not the owner's words:
  - 1: a session may run `npm run proxy:stage` only; `proxy:deploy` stays
    the owner's.
  - 2: the probe is `proxy/check.ps1 -Shares`, staging by default, the
    token from a prompt without echo (`HASHIYA_PUBLISH_TOKEN` only for a
    value set other than by typing it into a console, whose history file
    would keep it), handed to curl in a header file deleted at the end;
    curl's errors go to a file (`--stderr`), not through PowerShell. Run against the real
    `worker.js` behind a local Node server (not committed); not yet run
    against staging.
  - 3: already so in step 11: the token is checked before any KV call, and
    the Content-Length against the cap before the one `put`; the body is
    checked as it streams, and the delete after a refused put stays. A
    comment at the `put` now says so. No path wrote earlier.
  - 4: Settings → Publishing chapters, its own section after API keys,
    folded by default with the Settings sections' own fold (Collapsible),
    and absent on a build without a proxy. The "no token" sentence now
    names it.
  - 5: step 15 (P3-R3 and proxy/README "What a leaked token allows").
  - 6: `publishThroughProxy` writes the record, and once more on failure;
    then `ShareNotRecordedError`, whose fixed sentence says the chapter is
    live and this device has no record of it (or, on an update, that the
    record still describes the version before), shown with the link in the
    sheet and in Settings. A first publish is **no longer deleted** from
    the proxy after a failed record write, as step 14 did: a link shown
    for a file just deleted would be dead. The file stays, reachable by
    the link alone; proxy/README says how to delete one by hand.
