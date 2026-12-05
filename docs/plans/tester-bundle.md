# Tester bundle: tester books, a private starter pack, ḥadīth found mid-text, a tester guide
Status: approved through the owner's answers of 2026-12-03 (below); step 0 (FOUND_ISSUES 186) next
Base commit: 9249be5 (main, PR #56 merged)   Branch: claude/tester-plan (this plan); one `claude/<topic>` branch per step below

All `file:line` references are at 9249be5.

## Goal

The owner's words, in substance: **a few friends test the live tag.** Setup
must be easy: no hunting for QUL files or ḥadīth datasets, and a set of short
books in which verses **and** ḥadīth are tappable. Four parts:

1. **A "Tester books" catalog group**, pointers only, no book text in the
   repository: al-Uṣūl ath-Thalātha with Ibn ʿUthaymīn's sharḥ, al-Qawāʿid
   al-Arbaʿ with a sharḥ, al-Arbaʿūn an-Nawawiyya with Ibn ʿUthaymīn's sharḥ,
   9260, and al-Miṣbāḥ al-Munīr. Each Shamela ID resolved from Shamela and
   checked on turath for the fast import.
2. **A private starter pack**: an export built on the whole-tablet transfer,
   filtered, carrying the QUL resources, the ḥadīth dataset (sunnah.com's
   dump), the glossary and the profiles. Never cards, marks, positions,
   quick translations or keys. It imports on a fresh install, from
   onboarding too, and copes with app versions. Each QUL resource it would
   carry is listed with its licence, and the ones that must stay out are
   named.
3. **Ḥadīth detected mid-text by content**, as verses are: matched against
   the imported collections, gated by speech cues, with collection and
   number when matched; a decision on whether an unmatched cue becomes an
   "unidentified ḥadīth"; precision and recall measured on the tester books
   and 9260, with no regression to Riyāḍ's numbered matn; `segmentSelection`
   cutting the new entities. FOUND_ISSUES 186 first.
4. **A one-page tester guide** in the repository, with no keys in it:
   install, starter pack, own free Gemini key, fast import, what to test, how
   to report.

**Done when:**

- A friend on a fresh install, following `docs/TESTER_GUIDE.md` alone, ends
  with the tester books imported from turath, whatever the starter pack
  carries in Settings, a working Gemini key, and tappable verses in every
  tester book but al-Miṣbāḥ (a dictionary gets a root index, never
  entities: `ingest/crawler.ts:666-667`). The numbered matn of the Forty's
  sharḥ (21812) and of 9260 is tappable with no collection imported
  (`nawawi40:<n>` / `riyadussalihin:<n>`, `exact`:
  `quran/detectEntities.ts:424-445`, `:549-561`); with no collection imported
  its sheet asks, accurately, for a sunnah.com key (FOUND_ISSUES 192, Q27,
  matters only once a pack carries the dump). Ḥadīth quoted
  mid-text, the only kind al-Uṣūl ath-Thalātha's sharḥ has (inferred from
  its structure profile, not read), need ḥadīth collections in the pack,
  which waits on sunnah.com's answer (Q8). Checked by the owner on a tablet in Chrome and
  in DuckDuckGo (M).
- Check D proves that a starter pack carries no key, no localStorage entry
  and no row of any excluded store, and that its import leaves every other
  store untouched.
- The measurement harness (step 3a) has printed precision and recall for the
  tester books and 9260, the owner has read its list and filled the table in
  Design 3.6, and 9260's numbered matn entities are identical before and
  after.
- FOUND_ISSUES 186 is fixed and marked so.
- No new dependency, no `DB_VERSION` change, no change to `cacheKeyFor`.

## Not doing

- **No book text, pack, dataset or QUL file in the repository**, nor in a
  test, screenshot or the guide. The pack gets a `.gitignore` pattern
  (`*.hashiya-pack.gz`, an extension pattern, so unanchored, per the
  comment at the top of `.gitignore`).
- **No new npm dependency.** Everything reuses `lib/gzip`, the NDJSON
  format of the whole-tablet transfer and the existing relay.
- **No schema change.** The pack writes only into stores that exist since
  version 7 or earlier. The only new fields are optional values inside rows
  of existing stores (`Book.hadithIndexStamp`, `Entity.matchedBy`,
  `CatalogEntry.alsoIn`), which CLAUDE.md trap 6 says are not schema
  changes. Check D must come out identical on the schema.
- **No change to the whole-tablet transfer's behaviour.** It stays a full
  replace with the same-schema refusal. The pack is a separate format; step
  2a only moves the shared NDJSON helpers, with the two adaptations it names.
- **No key path at all in the pack.** The pack module does not import
  `services/secrets.ts` and writes no `local` line. There is no "include my
  keys" box.
- **No long-lived public relay link.** The relay keeps its one-hour,
  one-receiver behaviour (`proxy/worker.js:303`, `TRANSFER_TTL_SECONDS`).
  Q14 asks how friends get the file.
- **No change to how numbered `hadith_matn` blocks become entities**
  (`quran/detectEntities.ts:421-477`). Mid-text detection runs only outside
  them.
- **No unnumbered-matn rescue** (the old Q15 of
  `docs/plans/hadith-text-matching.md`) unless Q22 says otherwise.
- **No change to `cacheKeyFor`** (trap 5), to any prompt, or to
  `requests.json`. Detection is local and makes no model call.
- **No machine translation of a ḥadīth**, ever. An unidentified ḥadīth is
  shown in Arabic with the existing note.
- **No reuse of the passage cut's `PROPHETIC_SPEECH` regex**
  (`translation/offline/passageCut.ts`) for the cues; FOUND_ISSUES 175 lists
  the printings it misses. The cues are read on folded words instead
  (Design 3.2).

## Current state

### Part 1: the catalog

- **Shape.** `CatalogEntry` (`types/catalog.ts:27-43`) has one `group`
  string. `groupEntries` (`catalog/catalogService.ts:100-108`) groups by it
  in file order. The screen selects by `shamelaId`
  (`ui/CatalogScreen.tsx:38`, `:77-83`) and keys rows by it (`:130`), so the
  same ID in two groups would render two rows with one key, both ticked by
  one tap.
- **Already in the catalog** (`public/catalog.json`): 9260, 21812, 147927
  (the Forty with Ibn Rajab's additions), 12145, with 11244, 1673, 1711 and
  four biographies. **Not in it:** 239, 11257, 11252, 12836.
- **Where the list comes from.** `scripts/build-catalog.ts` holds the
  editorial seeds (`SEEDS`, `:61`) and reads title, author, category and
  page count off Shamela through the dev proxy (`npm run catalog`).
- **The live tag reads main's copy.** `vite.config.ts:41-58` points
  `VITE_CATALOG_URL` at `raw.githubusercontent.com/<repo>/main/public/catalog.json`
  on a tag build, and `loadCatalog` (`catalogService.ts:53-86`) prefers it
  online. So a catalog change merged to main reaches v0.6.33 at once,
  without a tag. `isCatalog` (`:28-43`) checks only `version`, `shamelaId`,
  `title` and `role`, so an extra optional field is ignored by old builds.
- **The batch crawls Shamela only.** `CatalogImportBatch.importOne`
  (`catalog/importBatch.ts:229-292`) calls `fetchBookPreview`,
  `createBookFromPreview` and `crawler.start`. The fast import from turath
  (`Crawler.startTurath`, `ingest/crawler.ts:189-191`) is reached only from
  Add book (`ui/ImportScreen.tsx:122-136`). Both need the proxy for the
  Shamela preview; turath's file itself is fetched directly.

**IDs, resolved by the main session and cited as checked on 2026-12-03.**
Each was confirmed on `shamela.ws/book/<id>` (HTTP 200, title matches) and on
`files.turath.io/books-v3/<id>.json` (HTTP 206 to a range request; an ID
that does not exist returns 404). **All are on turath; none needs the slow
crawl.** I did not re-fetch them.

| Book | Shamela ID | turath pages | In catalog today |
| --- | --- | --- | --- |
| ثلاثة الأصول وشروط الصلاة والقواعد الأربع (Ibn ʿAbd al-Wahhāb), both matns in one book | 239 | 46 | no |
| alternative matn: ثلاثة الأصول (in his Muʾallafāt) | 11126 | on turath | no |
| alternative matn: القواعد الأربع (in his Muʾallafāt) | 8524 | on turath | no |
| شرح ثلاثة الأصول — Ibn ʿUthaymīn | 11257 | 236 | no |
| شرح القواعد الأربع — Ṣāliḥ al-Fawzān | 11252 | 30 | no |
| alternative: شرح القواعد الأربع — al-Barrāk | 17775 | 25 | no |
| alternative: الأبدع في شرح القواعد الأربع — Aḥmad al-Qāḍī | 30154 | on turath | no |
| الأربعون النووية | 12836 | 81 | no |
| alternative: الأربعون النووية مع زيادات ابن رجب | 147927 | on turath | yes (Texts to study) |
| شرح الأربعين النووية — Ibn ʿUthaymīn | 21812 | 403 | yes (Texts to study) |
| شرح رياض الصالحين — Ibn ʿUthaymīn | 9260 | 3,784 (Shamela) | yes (Texts to study) |
| المصباح المنير — al-Fayyūmī | 12145 | 3,532 (Shamela) | yes (Dictionaries) |

**Ibn ʿUthaymīn has no sharḥ of al-Qawāʿid al-Arbaʿ in Shamela's
catalogue** (his author page, id 57, was searched). Q1 proposes Fawzān's.

### Part 2: the whole-tablet transfer, and what a pack would carry

- **Format.** Gzipped NDJSON: a header with per-store counts and
  `schemaVersion`, batches of rows, one `local` line of localStorage, an end
  marker (`library/deviceTransfer.ts:40-74`). Written streamed, store by
  store (`exportDevice`, `:145-250`).
- **Keys.** The `local` line takes every `shamela-reader.` entry, dropping
  the three API keys only when the box is unticked (`:159-165`). That is the
  one path in the app by which a key leaves `localStorage` (CLAUDE.md,
  Never).
- **Versions.** `parseHeader` refuses any file whose `schemaVersion`
  differs from this app's (`:424-440`), and a store this app does not have
  (`:281-288`).
- **Replace, not merge.** `restoreDevice` clears every store first
  (`:360-370`, `idbTransfer.ts:76-86`).
- **Reading and writing helpers** (`readLines`, `parseLine`, `toLine`,
  `:414-510`) are private to the module.
- **Receiving.** `ReceiveTransferScreen.check` (`ui/ReceiveTransferScreen.tsx:78-91`)
  tries a work backup first, then a tablet file. The route skips both setup
  gates (`App.tsx:58-64`). Onboarding links to it ("Moving from another
  tablet?", `ui/OnboardingScreen.tsx:202-204`). The share target and the
  relay code both land there.
- **Sending.** `ui/settings/DeviceTransfer.tsx` offers Save to Downloads,
  Send through the proxy (`sendViaRelay`) and Send… where
  `navigator.canShare` accepts the file. The relay keeps pieces one hour
  (`proxy/worker.js:303`), and the receiver deletes them after a restore
  (`ReceiveTransferScreen.tsx:137-139`).

**The stores** (`platform/storage/idbSchema.ts:192-349`, `DB_VERSION` 14 at
`:75`), and what the pack would do with each:

| Store | Pack | Why |
| --- | --- | --- |
| `qulResources`, `qulEntries` | **only the resources ticked at export** | QUL resources and the ḥadīth collections (kind `hadith-json`, `types/qul.ts:13-24`). A collection's text index (`idx:` rows) and its cited-number map (`num:` row) are rows of the same resource (`retrieval/hadithTextIndex.ts:17-26`, `types/qul.ts:199-217`), so they travel with it. |
| `glossary` | yes, merged | the owner's terms; Design 2.4 |
| `profiles` | yes | the owner's translation profiles; Q10 |
| `books`, `tocNodes`, `pages`, `blocks`, `entities`, `dictionaryEntries`, `biographyEntries`, `crawlStates` | **no** | book text and what is derived from it. Friends import books from the catalog |
| `marks`, `cards`, `explanationCards`, `sharhCards`, `hadithConfirmations`, `quickTranslations`, `positions` | **no** | the owner's work (the owner's list) |
| `bookPlacements`, `libraryFolders` | no | the owner's arrangement of books the friend does not have |
| `shareRecords` | **no, never** | each row holds a published chapter's decryption key (`idbSchema.ts:58-60`) |
| `quranVerses` | no | a cache of quran.com translations, possibly a licensed one (Khattab, `docs/RESOURCES.md`) |
| `hadiths` | no | sunnah.com API records fetched under the owner's key, and dorar records |
| `qulCompilations` | no | generated by the owner's model, bound to the owner's resource ids |
| `narratorProfiles` | no | Itqan's profiles; not asked for, licence not recorded |
| `wordGlosses` | no | model output cached on the owner's key |
| `settings` | no | the owner's preferences |
| localStorage | **no line at all** | keys, setup flags, counters, reading modes |

### Part 2: what the repository records about licences

- `docs/RESOURCES.md` ("Check the licence per resource, not once"): QUL's
  exported JSON carries no licence metadata; each resource's terms must be
  read on its own page by a person.
- `qul/seed.ts:80-122`: `matching-ayah` is "Computed matching data, no
  third-party text. Committed." al-Muyassar is "King Fahd Complex, modern.
  Redistribution terms not established." `surah-info-en` is "Mawdūdī,
  Tafhīm al-Qurʾān sūrah introductions — in copyright."
- `topics.db` is mentioned only as a manual import (`docs/RESOURCES.md`); no
  licence is recorded.
- sunnah.com: its terms came to the owner by email. The repository records
  only that an offline copy must be refreshed at least monthly
  (`retrieval/sunnah.ts:209-214`, README "Ḥadīth English from sunnah.com's
  own data dump"). Nothing records whether the dump may be given to others.
- hadith-json (Mālik and Aḥmad stay on it): "Personal use … A legitimate
  distribution method is a later decision" (`docs/RESOURCES.md`).
- **Checked today and not confirmed.** `qul.tarteel.ai` (`/resources`, `/`,
  `/faq`, `/terms`) answered **503, "QUL — Down for maintenance"** to curl
  on 2026-12-03. `sunnah.com/developers` and `/about` answered **403, a
  Cloudflare "Just a moment…" challenge**. So no licence in this plan is
  confirmed from the source; each is the repository's record or "not
  confirmed".

### Part 3: how ḥadīth are found today

- **Verses** are found by content: every block, with a 40-word lookahead
  into the next, is matched against the muṣḥaf index; delimiters only tidy
  the edges (`quran/detectEntities.ts:342-393`, README "Detection is driven
  by content, not delimiters").
- **Ḥadīth entities exist only for `hadith_matn` blocks**: one per block,
  the whole block, reference `collection:number` when the book's collection
  is known (Riyāḍ and the Forty, `hadithCollectionFor`, `:549-561`),
  `bookId#n` otherwise, `''` and `unresolved` when unnumbered
  (`:421-450`). Nothing scans prose for a ḥadīth.
- **The text matcher exists and has a scan mode.** `findHadithByText`
  (`retrieval/hadithText.ts:1013-1024`) with `mode: 'scan'` needs ≥ 6
  matched words (`MIN_RUN_WORDS`), ≥ 3 windows, ≥ 6 words past the entry's
  isnād (`MIN_MATN_WORDS`) and a chain density ≥ 0.7 (`MIN_DENSITY`). It
  returns `queryStart`/`queryEnd` in folded words, the family, `ambiguous`
  and `confident`. The caller reads the candidates' Arabic first
  (`candidateNumbers`, `:741-755`). Scan mode was built for "step 6" of
  `docs/plans/hadith-text-matching.md` (approved 2026-11-20, "Marks and
  offline"), which was never built. **Part 3 of this plan is that step 6,
  with the owner's new cue gate, and that plan's rule that an inline match
  asks neither sunnah.com nor dorar (its R6; `hadith-text-matching.md:86`;
  Q28).**
- **The index.** Per collection, sixteen `idx:` rows under the resource,
  base64 so the whole-tablet transfer's JSON keeps them, rebuilt when a part
  is missing or of another `INDEX_VERSION` (`hadithText.ts:78`,
  `hadithTextIndex.ts:17-41`). Loaded per collection and memoised by
  resource id and import time. Measured in that plan: 3.05 MB in memory for
  Bukhārī, 15.2 MB for all ten; 2.5–3.1 s to build all ten on the PC; the
  tablet is unmeasured.
- **Where detection runs.** `regenerateEntities` (`quran/entityService.ts:40-79`)
  at the end of an import (`ingest/crawler.ts:545`, `:667`), after a book
  transfer (`library/transfer.ts:393`), from Settings → Re-detect, and from
  `ensureEntities` on open when the book's `nameIndexSize` is stale
  (`:84-109`).
- **What the reader does with entities.** `markableByBlock` drops
  `unresolved` ones (`entityService.ts:117-171`). The sheet gets the
  entity's own words (`entityText`). On device, `runOffline` builds
  `reference → entityText` for every `hadith` entity in the selection
  (`ui/reader/useTranslator.ts:236-259`), and `segmentSelection` cuts every
  `quran` and `hadith` entity out of the prose, unresolved ones included,
  so the model never sees them (`translation/offline/segmentSelection.ts:98-200`).
- **dorar caches a fragment under a real reference.** `lookupHadith` writes
  `arabic: record?.arabic || query.arabicText` and `putHadith` under
  `query.reference` (`retrieval/HadithSource.ts:349`, `:364`). For a
  text-matched fragment that stores the fragment as that ḥadīth's Arabic.
  This is R6 of the old plan, still open; marks that open the sheet reach
  it.
- **FOUND_ISSUES 186** (filed 2026-12-02, inferred by reading): the isnād
  closer `ISNAD_CLOSER` (`retrieval/sharh.ts:169-177`) and the `HONORIFICS`
  of `retrieval/hadithText.ts:197-204` do not read turath's honorific
  ligatures. Structure detection already does
  (`shamela/structure.ts:30-31`). Read more closely for this plan:
  - `letterFold` turns every non-letter into a space (`lib/arabic.ts:52-57`),
    so a ligature is **dropped** from the folded words, never read as its
    words.
  - For ﷺ and ﵁…﵄ that is harmless in `foldForMatch`: the spelled forms are
    deleted on the other side (`HONORIFICS`), so both sides lose the same
    words.
  - For the ligatures whose spelled form is **not** in `HONORIFICS` —
    ﵇ «عليه السلام», ﷿ «عز وجل», ﷻ «جل جلاله», ﵀ «رحمه الله», ﵌ «صلى الله
    عليه وآله وسلم», ﵅ «رضي الله عنهن» and the rest of
    `HONORIFIC_LIGATURES` (`lib/arabic.ts:521-540`) — a turath book loses
    the words while the dataset keeps them. Each such phrase inside a quoted
    ḥadīth breaks the windows it falls in.
  - The same drop hides a divine honorific from anything reading folded
    words: in a turath book «قوله ﷿» folds to «قوله» alone. Design 3.2
    reads the cues on expanded text for that reason.
  - `ISNAD_CLOSER` needs «رضي الله عنه» spelled out. So in a turath book,
    «عن أبي هريرة ﵁ قال:» keeps its isnād, and `stripApparatus` hands the
    isnād to `matnShingles` and to `agreement`, the test that confirms
    Riyāḍ's and the Forty's numbered matns.

**Why 186 comes first.** Every tester book will be imported from turath
(Part 1), so every one of them carries the ligatures. The no-regression
guard for Riyāḍ's numbered matn (Part 3) must be measured on the turath copy
of 9260, where 186 already applies today. And the matcher that Part 3 reuses
folds with the same `HONORIFICS`. So 186 is step 0.

## Design

### 1. Tester books

**1.1 The entries.** Four new seeds in `scripts/build-catalog.ts`, group
"Tester books", `role: 'reading'`, `recommended: false`:

| ID | Work | Note |
| --- | --- | --- |
| 239 | ثلاثة الأصول وشروط الصلاة والقواعد الأربع | both matns in one import (Q2) |
| 11257 | شرح ثلاثة الأصول — Ibn ʿUthaymīn | |
| 11252 | شرح القواعد الأربع — al-Fawzān | Q1 |
| 12836 | الأربعون النووية | the plain matn (Q3) |

The three already in the catalog (21812, 9260, 12145) keep their own group
and are **also shown** under Tester books through a new optional field,
`alsoIn?: string[]`. `npm run catalog` rebuilds `public/catalog.json` from
Shamela, as today, so titles, authors, categories and page counts are read,
not typed.

- `groupEntries` puts an entry in its `group` and in each `alsoIn` group.
- The screen keys a row by group and ID. The selection stays one set of
  IDs, so ticking 9260 under Tester books ticks it under Texts to study
  too, and the batch receives each book once.
- A "Select the tester books" button on that group's heading ticks its
  entries (Q5). The `recommended` flags do not change, so the owner's own
  first run is as before.
- **Old builds.** v0.6.33 ignores `alsoIn` (`isCatalog` does not read it)
  and shows the three only in their own groups. The new IDs appear there at
  once from main. Nothing breaks; the tester group is just shorter there.

*Rejected:* listing 9260, 21812 and 12145 twice in the JSON. Old builds
would render two rows with one React key, both ticked by one tap, and
import the book twice in one batch.

**1.2 The batch takes the fast road.** `importOne` asks `turathHasBook`
(`ingest/turathImport.ts:38`) after the preview. When turath has the book
and it is not in the library (`turathRefusal` null), the batch calls
`crawler.startTurath({ ...preview, role: entry.role })` instead of
`createBookFromPreview` + `crawler.start`. The role is spread in on purpose,
as `importOne` already does for the crawl (`importBatch.ts:239-246`):
`turathInto` builds the book row from the preview it is given
(`crawler.ts:624`, `:637-640`), and a dictionary gets its root index only
from that role (`:666`). Passed the bare preview, 12145 could arrive with
the importer's guessed role and no root index. `turathInto` already falls back to the Shamela crawl, with
the reason in the progress, when turath cannot supply the file. A book
already in the library resumes as today. The 'busy' wait and the stop
buttons are unchanged. `estimateMinutes` stays the crawl's estimate, and
the screen says "seconds from turath.io" for the rows turath has.

*Rejected:* a separate tester-only import path. The catalog batch is
already the first-run path, and the owner wants friends on the fast road
there.

### 2. The starter pack

**2.1 A new format, not a filtered device file.** `hashiya-starter`, the
same gzipped NDJSON: a header, `rows` lines, an end marker carrying the
per-store counts. There is **no `local` line**, and the reader refuses a
file that has one. Its own extension, `.hashiya-pack.gz`.

*Rejected:* a filtered whole-tablet file. Its reader replaces the whole
tablet and refuses another schema version; both are right for moving a
tablet and wrong for a pack. Loosening them in `deviceTransfer.ts` would put
the pack's rules into the one path allowed to carry keys.

**2.2 The header.**
`{ kind: 'header', format: 'hashiya-starter', version: 1, schemaVersion,
appVersion, exportedAt, stores: ['qulResources', 'qulEntries', 'glossary',
'profiles'], resources: [{ id, kind, name, collection?, entryCount,
licenceNote }] }`

`schemaVersion` and `appVersion` are informational. They are shown, never
compared for equality.

**2.3 Versions.**
- **The pack's own `version`** is the only gate. A reader refuses a pack
  whose version is newer than it knows ("written by a newer version of the
  app; update this one").
- **Any app version reads any older pack** whose stores it has. All four
  stores exist since version 7, and their key paths have not changed.
  - Rows from an older app lack later optional fields. Readers already
    treat those as absent (`numbering`, `sourceConvertedAt`, `grade`, …).
  - `idx:` parts of another `INDEX_VERSION` are rebuilt and written back on
    first use by the stored self-heal (`hadithTextIndex.ts:28-33`).
  - A `num:` row that is missing or of another `v` is different: it is
    rebuilt **in memory** on each read and never written back
    (`types/qul.ts:205-209`). Correct either way, only repeated work.
- **A friend on an older tag than the pack**, with the same pack version,
  gets rows with fields that tag does not read. IndexedDB keeps them, and
  nothing breaks.
- A future change that makes old rows wrong bumps the pack version.

**2.4 Import is a merge, never a clear.**
- **Two passes**, as the tablet file has: inspect (completeness, counts,
  end marker, allowed stores only, room by `navigator.storage.estimate`),
  then confirm, then write.
- **QUL resources and ḥadīth collections.**
  - A resource is written rows first, its resource row last, in chunks of
    500, as `commitHadithJsonImport` does (`hadithJsonImport.ts:53-97`). A
    pack cut off mid-write leaves rows that nothing reads. Before writing,
    the import deletes any rows under the same resource id
    (`deleteQulResource`), so a retry starts clean.
  - **A collection the install already has is kept, not replaced** (Q12).
    "Already has" means a `hadith-json` resource with the same `collection`
    slug (as `hadithResourceFor` picks one), not the same resource id: ids
    are random per import (`newId('qul')`, `hadithJsonImport.ts:58`), so
    the owner's id never matches a friend's. Other QUL resources are
    matched by `seed.slug` where they have one, else by id. The pack's copy
    is skipped and the summary says so. Replacing would
    need the confirmation carry (`planConfirmationCarry`) and a new
    library → retrieval edge. A fresh install has nothing to keep.
- **Glossary.** Merged by normalized Arabic, as Settings → Glossary →
  Import JSON merges (`ui/settings/GlossaryTable.tsx:44-95`). That merge is
  moved first into a pure `mergeGlossary` in `lib/` (step 2a), so the pack
  and the Settings import share one rule.
- **Profiles.** Put by id: a pack profile replaces the install's profile
  with the same id, whatever was edited there. That always includes the
  default (`DEFAULT_PROFILE_ID`, `translation/profiles.ts:66-77`), which
  every install has. The confirm screen names each profile it replaces.
  - **This changes cache keys, as the glossary does.** The profile's id and
    version are inputs of `cacheKeyFor` (trap 5). A replaced profile at
    another version makes cards made with it show as stale (R9). A fresh
    install has no cards.
  - Q10 is about profiles pinned to Claude.
  - After the write the app reloads its state, so `loadAll`'s profile
    migration (`app/AppContext.tsx:144-176`) runs on them.
- **Nothing else is touched**, and D proves it (2.7).

**2.5 Export.** A Settings section, "Starter pack for testers", shown only
while Experimental features is on (Q26). It lists:
- every QUL resource and ḥadīth collection on the tablet, with a tick and
  its licence note (2.6);
- the glossary and profile counts.

Ticks for a resource whose licence is "in copyright" are disabled. Ticks
for one that is "not confirmed" start off. The file leaves by the same
three routes as the tablet file, the same component pieces as
`DeviceTransfer.tsx`. In DuckDuckGo that means **Send through the proxy**
(trap 8): a pack is tens of megabytes (2.8), and a `data:` link that size
can crash the tab.

**2.6 Licences: what the pack may carry.** None of these is confirmed from
the source today (Current state). This is the repository's record, and the
rule the export screen applies.

| Resource | What it is | Licence, as recorded | Pack |
| --- | --- | --- | --- |
| `matching-ayah` (QUL) | computed similarity data | "no third-party text", committed (`qul/seed.ts:88-92`) | **not needed**: committed in `public/qul/` and seeded on every install's first online boot |
| at-Tafsīr al-Muyassar (QUL) | King Fahd Complex, 2000s | "redistribution terms not established" (`seed.ts:94-106`) | **not confirmed**: off by default; Q9 |
| `surah-info-en` (QUL) | Mawdūdī's Tafhīm sūrah introductions | "in copyright" (`seed.ts:107-121`) | **must stay out**: the tick is disabled |
| topics (QUL `topics.db`) | QUL's editorial topic grouping | none recorded | **not confirmed**: off by default; Q9 |
| any other tafsīr the owner imported (Ibn Kathīr, as-Saʿdī, …) | varies | none recorded | **not confirmed**: off by default. A classical work's age does not settle the terms of QUL's edition of it |
| sunnah.com dump: Bukhārī, Muslim, Tirmidhī, Abū Dāwūd, Nasāʾī, Ibn Mājah, Riyāḍ, the Forty | Arabic, with English translations (publishers' editions) | terms by email, covering the whole dump: an offline copy refreshed monthly; giving it to others not recorded | **not confirmed**: off, Arabic included, until sunnah.com answers (Q8) |
| hadith-json: Mālik, Aḥmad | scraped from sunnah.com | "personal use; a legitimate distribution method is a later decision" (`docs/RESOURCES.md`) | **out** unless Q8 settles it with sunnah.com |

Giving a copy privately to a few friends is still distribution. "Private"
removes the public-repository question, not the licence question
(`docs/RESOURCES.md`: "Locally … you are reading files you downloaded
yourself, which is a different question from redistributing them").

**2.7 Never a key: enforced by a check.**
- **By construction.** `library/starterPack.ts` imports neither
  `services/secrets` nor `localStorage`. It writes only the four stores,
  read through the `StorageAdapter`. The reader refuses any other store, a
  `local` line, or a header that names one.
- **Check D, new scenarios** in `scripts/verify-storage-harness.ts`, with
  its existing `FAKE_KEYS` (`:68-72`):
  - `pack-export`: every store is seeded with one row, as `device-export`
    does, and `SOURCE_LOCAL` holds the fake keys. Asserted:
    - no fake key in the file;
    - no `local` line;
    - no row from any store but the four;
    - no `qulEntries` row of an unticked resource;
    - no `shareRecords` key text.
  - `pack-import-fresh` and `pack-import-merge`: into an empty database and
    into one holding books, cards, its own glossary and its own copy of one
    collection. Asserted: every other store's rows are byte-identical
    before and after; the glossary is merged by Arabic; the existing
    collection is kept; localStorage is untouched.
  - `pack-refusals`, each leaving the database untouched:
    - a newer pack version;
    - a `local` line;
    - a `cards` rows line;
    - a whole-tablet file;
    - a work backup;
    - a file cut short;
    - a line after the end marker.
- `verify-storage.mjs` already fails when a fake key appears where it
  should not (`:613`). The pack's files join that scan.

**2.8 Size.** Not measured. The old plan's measurement puts all ten
collections at about 54 MB of Arabic and English plus 20 MB of index in
IndexedDB. A pack with the eight dump collections will be tens of
megabytes gzipped. Step 2b prints the real size. Q11 asks whether to carry
the index parts or let each tablet rebuild them.

**2.9 Fresh install and onboarding.**
- The onboarding screen gets a second link beside "Moving from another
  tablet?": **"Have a starter pack? Open it"**. It goes to the same receive
  screen, which now tells three files apart by their first line: a pack's
  header, a tablet file's header, or a work backup.
- After a pack import the screen offers **Continue setup**. That goes to the
  Library, so the two gates run as on any fresh install (key, then
  catalog): a pack brings no flags.
- The share target and a relay code land on the same screen, so a pack sent
  either way works too.

**2.10 How friends get it.** Q14. Recommended: the owner sends the file
privately (Signal, WhatsApp or a Drive link to named people). The friend
opens it from the receive screen's file picker, which reads a file from
Downloads in Chrome and in DuckDuckGo's WebView alike: the trap-8 failures
are on the saving side. The relay code is the fallback for one friend at a
time, within the hour. The pack is never committed: `.gitignore` gets
`*.hashiya-pack.gz`.

### 3. Ḥadīth found mid-text

**3.1 Shape.** One pure module, `quran/inlineHadith.ts`, used identically by
the app and by the PC harness, in two phases, so detection stays synchronous
and testable:

1. **Windows.** For each block that is **not** a `hadith_matn` block, with
   the same 40-word lookahead as verses, find the cues (3.2). Each cue opens
   a window of up to `CUE_WINDOW_WORDS` folded words after it. The window
   ends earlier at the close of an enclosing quotation («», ((…)), "…") or
   at the next cue. Words inside a verse entity found in the same block are
   left out of the window, as the old step 6 design said.
2. **Candidates.** `candidateNumbers(indexes, windowText, 'scan')` per
   window, unioned. The caller reads the Arabic of every named candidate:
   `getQulEntries`, one read per collection per batch, in the app; a Map in
   the harness.
3. **Matches.** `findHadithByText(indexes, windowText, { mode: 'scan',
   arabicOf })` per window. A chain is kept only if it **starts within
   `CUE_GAP_WORDS` of the cue's end** (the gate). The chain's
   `queryStart`/`queryEnd` map back to original offsets through a per-word
   tokeniser like `tokenise` (`detectEntities.ts:77`). The tokeniser folds
   each word as `foldForMatch` does and keeps each kept word's offsets,
   harakāt intact. The end is extended over a closing delimiter, as
   `extendToDelimiter` does for verses.

The scope is every imported collection, in the order the owner chose for the
text search (Q3 of the old plan): the book's own collection, then Bukhārī,
Muslim, the rest.

**3.2 The cues.** Not read on `foldForMatch` output. After step 0 that
deletes every phrase of `HONORIFIC_LIGATURES`, «عز وجل», «جل جلاله»,
«سبحانه وتعالى» and «تبارك وتعالى» included. And `letterFold` alone drops
turath's ﷿ and ﷻ. Either way the verse exclusion below could no longer
see them, and «قوله عز وجل» would become a ḥadīth cue.

So the cues have their own fold, made from the same per-word tokens
(3.1), so both views map to the same offsets:

1. `expandHonorifics` first, so a ligature becomes its words;
2. then `letterFold` per word;
3. then the **honorifics of persons** are deleted: the ṣalāh, «رضي الله
   عنه» and its forms, «عليه السلام» and its forms, «رحمه الله» and
   «رحمهم الله»;
4. the **four divine honorifics** («عز وجل», «جل جلاله», «سبحانه وتعالى»,
   «تبارك وتعالى») are **kept**, for the exclusion to read.

The matcher itself still reads `foldForMatch` words, everything deleted.
Shamela's «صلى الله عليه وسلم», turath's ﷺ and a bare mention look the
same to both. Up to `CUE_SLACK_WORDS` (3) other words may sit inside a cue:
for a name, and for a form of the ṣalāh the table does not hold («صلى الله
عليه وعلى آله وسلم»).

*Rejected:* keeping the divine phrases out of step 0's derived
`HONORIFICS`. The cue fold would still see «قوله» alone wherever turath
writes ﷿, because `letterFold` drops it; and the matcher would again lose
those words on one side only, which is half of 186. Q24 asks.

Proposed list, tuned by the harness (Q17):

- **The Prophet's speech:** قال رسول الله · قال النبي · وقال/فقال رسول
  الله · يقول رسول الله · قول النبي · قول الرسول · سمعت رسول الله (يقول) ·
  سمعت النبي
- **Transmission:** عن النبي (أنه قال) · عن رسول الله · أن النبي · أن رسول
  الله · أنه قال (after a Companion's name within the slack)
- **His word, referred to:** قوله · لقوله · كقوله · ومنه قوله · في قوله —
  **but not** when «تعالى», «سبحانه», «عز وجل», «جل جلاله», «تبارك» or
  «الله» follows within two words of the cue fold (that is a verse cue, and
  verses are already found) — except «الله» preceded by «صلى», a blessing
  on the Prophet that the cue fold keeps when it is not in the table
  («قوله صلى الله عليه وعلى آله وسلم» stays a cue; check H, step 3a)
- **Reference to a report:** في الحديث · وفي الحديث · في حديث · كما في
  حديث · جاء في الحديث · ثبت عن النبي · صح عن النبي · وفي الصحيحين · في
  الصحيح

**3.3 The entity.**
- `type: 'hadith'`, and a new optional `matchedBy?: 'text'` on `Entity`,
  type only. The `entities` store is `recreate` and derived; the field is
  not indexed.
- **Matched, one family, `confident`:** `matchQuality: 'exact'`. The
  `reference` is the one `findLocalHadith` resolves back to the same entry:
  - for a dump collection (`numbering: 'sunnah'`), its sunnah.com number in
    the cited form (`citedNumberKeys`; Muslim's «8 a» as «8», the text
    choosing among the letters, as for a citation);
  - for a position-numbered import, the position. The label comes from
    `hadithNameForPart`, which never prints a position as a citation.
- **Matched but not confident, or `ambiguous`:** `matchQuality: 'partial'`,
  `reference: ''`. The sheet re-runs the text search on the span and shows
  the candidates (the scoped ambiguous state the T1 sheet already has),
  never one English chosen for the reader (Q20). It is a mark, so
  `markableByBlock` keeps it.
- **A cue whose quotation matched nothing:** Q19. Recommended:
  - an entity only when the cue is followed by a delimited quotation («…»,
    ((…)), or after a colon to the sentence's end) of at least
    `MIN_UNIDENTIFIED_WORDS` (4) words;
  - `matchQuality: 'unresolved'`, `reference: ''`, exactly what an
    unnumbered matn gets today;
  - **not marked** (`markableByBlock` drops it: "an affordance that leads
    nowhere is worse than none", `entityService.ts:133-134`);
  - **cut** by `segmentSelection`, so the on-device model never translates
    it;
  - **counted** in Settings → Verse and ḥadīth detection, beside the
    unmatched delimited spans.
- **Nesting.** A verse inside a ḥadīth and a narrator inside it nest as
  today (FOUND_ISSUES 61, 72).

**3.4 Feeding the existing UI.** No new UI for a matched entity:
- `markableByBlock` renders it as a ḥadīth mark;
- a tap opens `HadithSheet` with `entityText` as the matn;
- `runOffline` already uses the span (`useTranslator.ts:250-258`);
- `segmentSelection` cuts it like any `hadith` entity.

Two changes are needed:
- **No sunnah.com or dorar lookup for an inline match**, the approved old
  plan's own rule (`docs/plans/hadith-text-matching.md:86`, "No sunnah.com
  or dorar lookup *for* an inline match (R6)"). For an entity with
  `matchedBy: 'text'`, `lookupHadith` answers from the imported collection
  only: it asks neither sunnah.com nor dorar, and it writes nothing to
  `hadiths`. So a fragment's Arabic is never stored as a whole ḥadīth's
  (R6), and the sheet shows no grading for an inline mark. **The marks do
  not ship without this** (step 3d, in the same PR as the wiring).
  - *The alternative, a departure from that rule:* let the sheet ask dorar,
    for gradings, and cache its record under a key scoped to the span
    (`<bookId>#t:<hash of the span's folded words>`), never under the
    dataset reference. Q28 asks. *Recommended: keep the old rule.*
- **Two entities with one reference** in one on-device selection.
  `references` is a Map keyed by reference (`useTranslator.ts:236`), so the
  second span replaces the first as the matn the import is confirmed
  against. Keyed by entity id instead.

**3.5 When it runs, and its cost on the tablet.**
- In `regenerateEntities`. It loads the indexes of every imported
  collection (the memoised loader, self-heal included), runs phase 1,
  reads candidates in batches, runs phase 2, and stamps
  `Book.hadithIndexStamp` (an optional value field: the imported
  collections' ids and import times, joined).
- `ensureEntities` treats a different stamp as stale, as it does
  `nameIndexSize`. So a book imported before the pack gets its ḥadīth
  marks on its next open, re-detected in the background with the marks
  appearing when done (Q21).
- **Cost, unmeasured on the tablet.** Memory: about 12 MB of typed arrays
  with the eight dump collections loaded. Time: the harness prints
  milliseconds per hundred pages on the PC and the number of windows and
  candidate reads. The tablet number is the owner's (M). Settings → Verse
  and ḥadīth detection shows "detected in N s".

**3.6 Measurement.**
- **The harness.** `npm run measure:inline-hadith`, PC only, like the other
  `measure:` scripts.
- **Inputs, all gitignored:**
  - turath's files for the six tester IDs that get entities (239, 11257,
    11252, 12836, 21812, 9260) in
    `fixtures/sources/turath/file-books-v3-<id>.json` (9260's is already
    there). 12145 is not measured and not in the table below: a dictionary
    gets a root index, not entities (`crawler.ts:666-667`);
  - the sunnah dump converter's output folder (`--dump <folder>`);
  - a labels file `local-data/inline-hadith-labels.json`.
- **What it does.** It converts each book with `convertTurathBook`, builds
  the indexes with `buildHadithIndex`, and runs the same
  `quran/inlineHadith.ts` and verse detection the app runs.
- **What it writes** to `local-data/results/inline-hadith.md`, never to the
  repository:
  - every detection: book, page, the cue, the matched words with ten words
    of context, the ḥadīth chosen, confident or not;
  - every unidentified cue;
  - the same run without the cue gate (scan mode alone), so the owner sees
    what the gate costs and saves;
  - counts and timings.
- **Precision.** The owner marks each detection ✓ or ✗ in the labels file.
  Precision = ✓ / detected, per book.
- **Recall.** On a sample of pages per book (all of 239 and 11252, ten
  seeded-random pages of the others), the owner lists every ḥadīth
  quotation the owner sees, by block and first words. Recall = found / listed.
- **The Riyāḍ guard.** Over all of 9260's turath file and over the crawled
  fixture pages, the `hadith_matn` entities (block, offsets, reference,
  quality) with inline detection on are identical to those with it off.
  No inline entity starts inside a `hadith_matn` block. The same assertion
  goes into `npm run verify` (V) over the fixtures.

Filled in from the harness on 2026-12-04 (step 3b). **The labels are
Claude's, not the owner's**: four Claude agents labelled every mark of the five
smaller books and a seeded sample of 120 of 9260's 801 marks (its count before the
tuning below; 779 after), against each
mark's text and the dataset entry it named, and listed the quotations on the
sampled pages. They are in `local-data/inline-hadith-labels.json` (gitignored),
with a reason for every ✗ and every unsure ✓, for the owner to check. The
numbers are after step 3b's one tuning (`entryApparatus`, below).

| Book | Detected | Precision | Sampled pages | Recall | Unidentified cues | Ungated detections | ms / 100 pages (PC) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 239 | 4 (3 identified, 1 uncertain) | 1.00 (4/4) | all (46) | 0.10 (3/29) | 2 | 17 (13 overlap no gated mark) | 139 |
| 11257 | 22 (16, 6) | 1.00 (22/22) | 10 | 0.00 (0/2) | 12 | 66 (45) | 208 |
| 11252 | 1 (0, 1) | 1.00 (1/1) | all (30) | 0.09 (1/11) | 0 | 7 (6) | 80 |
| 12836 | 29 (28, 1) | 1.00 (29/29) | 10 | 0.75 (6/8) | 1 | 50 (20) | 482 |
| 21812 | 114 (62, 52) | 0.97 (111/114) | 10 | 0.06 (1/17) | 106 | 315 (209) | 321 |
| 9260 | 779 (398, 381) | 0.98 (117/119 of a 120-mark sample) | 10 | 0.17 (1/6) | 251 | 2399 (1709) | 236 |
| 9260 numbered matn unchanged | — | — | — | — | — | — | — |

- **Precision** clears Q23's 0.95 on every book. Before the tuning, 21812
  was 0.949 (112/118). The remaining ✗ are three wrong ḥadīth sharing a
  phrase with the one quoted (21812 p203, 9260 p1988 and p2850), a
  Companion's own statement after «عن رسول الله» (21812 p392), and a cue
  read on a bare «أن» in a numbered benefit (21812 p346).
- **Recall is low**: 12 of the 73 listed quotations are marked. Of the 61
  missed, 29 the ungated run marks (the cue gate costs them), 29 nothing
  marks (short pieces under scan mode's six-word floor, prayer formulas,
  wording woven into the author's sentence), and 3 a cue saw and nothing
  matched. The Forty itself (12836, every ḥadīth in a body block) is the
  exception at 0.75. Raising recall is its own change, with a new labelling
  round: the gate's cost is the 29.
- **The tuning (step 3b).** Riyāḍ and the Forty keep an-Nawawī's takhrīj,
  gradings and glosses inside each entry, and a sharḥ quotes them after
  «قوله» or after the «عن النبي» of an isnād it discusses. Five of the ten
  ✗ were that. A chain that starts in such a stretch (`entryApparatus`: from
  «رواه», «أخرجه», «متفق عليه», «حديث حسن/صحيح» or «رويناه» to the next
  «وعن …», «وفي رواية …» or «وفي لفظ …», in those two collections only) is
  refused. It cost one ✓ the labeller had marked unsure (21812 p200, a span
  that began on an-Nawawī's attribution). The four starting values below are
  unchanged.
- **The Riyāḍ guard.** No inline entity starts or ends in a matn block on
  any book; check V asserts the same over 9260's 50 fixture pages.
  The numbered matn entities are identical with the inline ḥadīth added by
  construction: `withInlineHadith`, the function `regenerateEntities` uses,
  only appends to `detectEntities`' own. V checks that too, to catch a later
  merge that edits them, but it is not where the guard can fail.
- **The harness, changed in step 3b:** every mark prints the dataset entry it
  named (its first 60 words), so a label can judge the identification; a
  listed quotation counts as found when a mark overlaps it anywhere, and is
  looked for as copied before the folded search, which cannot cross a ﷺ or a
  comma; every missed quotation is printed with why.

Starting values, to be tuned only by this measurement (Q23):
`CUE_WINDOW_WORDS` 80, `CUE_GAP_WORDS` 12, `CUE_SLACK_WORDS` 3,
`MIN_UNIDENTIFIED_WORDS` 4, and scan mode's own floors unchanged.

### 4. The tester guide

`docs/TESTER_GUIDE.md`, one page, linked from the README's top section. No
keys, no book text, no screenshots of real books (synthetic ones from the
Playwright scripts if any are needed). Outline:

1. **What this is**, in two sentences, and that the app is a personal
   study tool in testing.
2. **Install.** Open the live URL in Chrome on Android; Add to Home screen.
   DuckDuckGo works too; what differs there (send files through the proxy).
3. **The starter pack.** You were sent a file privately. On the first
   screen tap "Have a starter pack? Open it", choose the file, and confirm.
   Do not pass it on (the licence note in one sentence).
4. **Your own Gemini key.** Free, no payment method, from Google AI Studio
   (the link the onboarding screen already uses). Read Google's terms for
   the free tier there; the guide does not paraphrase them. The key stays on
   your tablet. **Never send it to anyone, the owner included**; no report
   needs it.
5. **The tester books.** Settings → Library → Add from catalog (the path
   the app itself names, `ui/reader/BiographySheet.tsx:177`) → Tester books
   → "Select the tester books" → Import. Seconds per book from turath; the
   Riyāḍ sharḥ and the dictionary take longer.
6. **What to test**, as a checklist: tap a verse; tap a numbered ḥadīth in
   the Forty's sharḥ or in 9260; **only if the pack carried collections**
   (Q8), tap a ḥadīth quoted mid-text in the Uṣūl sharḥ — the guide says
   which case the tester is in, so nobody hunts for marks that cannot be
   there; select a passage and translate;
   Reading mode (tap a paragraph, long-press to select); Sources on a
   selection; look a word up in al-Miṣbāḥ; both orientations.
7. **How to report** (Q25): what you did, what you expected, what happened,
   the app version (Settings → About), the browser, a screenshot. For a
   selection problem, turn on Experimental features, then Settings → About →
   Selection log → Copy selection report
   (`ui/settings/SelectionLogSection.tsx:41`, `:50`). It
   holds no key, but it does hold a few words of the book, so send it
   privately, never post it publicly.

## Steps

| Step | Branch / PR | Files | What changes | Checks | Risk |
| --- | --- | --- | --- | --- | --- |
| 0 | `claude/fix-186` | `retrieval/sharh.ts`, `retrieval/hadithText.ts`, `scripts/verify-hadith-text.ts`, FOUND_ISSUES | 186: the closer reads ﵁…﵅; `HONORIFICS` derived from `HONORIFIC_LIGATURES`; `INDEX_VERSION` 2 if the count says so | T B L H P Q, V + turath measurement (owner), X | R7, R12 |
| 1a | `claude/tester-catalog` | `types/catalog.ts`, `catalog/catalogService.ts`, `ui/CatalogScreen.tsx`, `scripts/build-catalog.ts`, `public/catalog.json`, README | four seeds, `alsoIn`, group button | T B L U, `npm run catalog`, V (owner), X | R11 |
| 1b | `claude/catalog-fast-import` | `catalog/importBatch.ts`, `ui/CatalogScreen.tsx` (row text) | batch takes turath when it can | T B L U, + a catalog scenario if feasible, M, X | R15 |
| 2a | `claude/starter-pack` (commits 1 and 2) | commit 1: new `library/ndjsonFile.ts`, `library/deviceTransfer.ts`; commit 2: new `lib/glossaryMerge.ts`, `ui/settings/GlossaryTable.tsx` | structure only, with the named adaptations: the NDJSON helpers, then the glossary merge | T B L D (identical), X, each commit | none |
| 2b | `claude/starter-pack` (commit 3) | new `library/starterPack.ts`, `scripts/verify-storage-harness.ts`, `scripts/verify-storage.mjs`, `docs/refactor/phase4/storage.json` | export, inspect, import; D scenarios | T B L D (re-baseline: new scenarios only), X | R1, R2, R3, R14 |
| 2c | `claude/starter-pack` (commit 4) | new `ui/settings/StarterPack.tsx`, `ui/settings/SettingsScreen.tsx`, `ui/ReceiveTransferScreen.tsx`, `ui/OnboardingScreen.tsx`, `.gitignore`, README, ARCHITECTURE | export section, third file kind, onboarding link | T B L U (re-baseline) D, M, X | R4, R9 |
| 3a | `claude/inline-hadith` (commit 1) | new `quran/inlineHadith.ts`, `scripts/verify-hadith-text.ts`, new `scripts/measure-inline-hadith.ts`, `package.json` | pure detector and harness; no caller in the app | T B L H, harness (owner), X | R5 |
| 3b | same branch (commit 2) | `quran/inlineHadith.ts` | thresholds and cue list as the owner's labels decide | T H, harness (owner), X | R5 |
| 3c | same branch (commit 3) | `types/entities.ts`, `types/book.ts`, `quran/entityService.ts`, `ui/settings/EntitySection.tsx`, `scripts/verify-parsers.ts` | wiring, stamp, staleness, Settings counts, V's Riyāḍ guard | T B L H S R U P D, V (owner), M, X | R7, R8, R13 |
| 3d | same branch (commit 4) | `retrieval/HadithSource.ts`, `ui/reader/ReaderSheets.tsx`, `ui/reader/useTranslator.ts`, `translation/offline/segmentSelection.ts` (comments only, if nothing else changes) | no sunnah.com or dorar lookup for an inline match (or Q28's scoped key); references by entity id | T B L U P, M, X | R6 |
| 4 | `claude/tester-guide` | new `docs/TESTER_GUIDE.md`, README, STATUS | the guide | `docs:map --check`, X; the owner follows it on a fresh install (M) | R10 |

**Order:** 0 → 1a → 1b → 2a → 2b → 2c → 3a → (owner labels) → 3b → 3c → 3d →
4. Steps 1 and 2 do not depend on 0 and may run beside it. 3a needs 0
(it measures on turath copies). 4 is written last, against the screens as
built. One commit per row; `torjuman-reviewer` on each before the next. A
re-baselined check goes in its own commit of the same step, as before.

## Per step

### Step 0 — FOUND_ISSUES 186

- **`ISNAD_CLOSER`.** Beside `maqsura('رضي')\s+printed('الله عنه')(…)?`, the
  alternatives `[﵁﵂﵃﵄﵅]`, as `shamela/structure.ts:30` reads them.
  «أن رسول الله ﷺ» already passes: the sign is a letter inside the
  40-letter run.
- **`HONORIFICS`** becomes the folded spelled form of **every** entry of
  `HONORIFIC_LIGATURES`. Its six entries today (`hadithText.ts:197-204`)
  are the spelled forms of ﷺ ﵊ ﵄ ﵃ ﵂ ﵁; the other twelve of the table's
  eighteen are added, «عز وجل», «جل جلاله», «سبحانه وتعالى» and «تبارك
  وتعالى» among them. Then a turath book, which drops the sign, and a
  dataset or Shamela book, which spells the words, lose the same words.
  Design 3.2 says why the cues use their own fold, which keeps the four
  divine phrases.
  - **Measured first**, on the owner's PC: how many entries of each
    imported collection contain any of the newly deleted phrases. If any
    do, the dataset side's windows change, so `INDEX_VERSION` goes to 2
    and every tablet rebuilds once, on first use (the self-heal).
  - The other folds that meet a ligature are read and listed in the commit:
    `matnShingles` (`sharh.ts:237`) and `hadithJson.ts:1014`. Each gets the
    same derived list, or the commit says why it needs none.
- **Callers:** none change.
- **Checks.**
  - H gains synthetic cases: a ligature isnād cut; a turath-style matn
    with ﵇ and «عز وجل» matching a spelled dataset entry.
  - P and Q must come out identical: their canned texts hold no ligature.
  - V by the owner.
  - The owner runs `npm run measure:turath-import`, extended to count, over
    9260, the numbered matn blocks whose `agreement` confirms: turath copy
    against crawled copy, before and after.
- **Gap:** "inferred by reading" stays true until that measurement runs.
- **As built** (`claude/fix-186`): the book-side folds that compare a matn
  with the dataset's spelled text write the signs out (`expandHonorifics`)
  instead of taking the derived list; the dataset side is unchanged. The
  owner's saved ḥadīth confirmations are also looked up under their key from
  before the wider list. FOUND_ISSUES 186's Fixed note has the detail and the
  measurement.
- **Docs:** FOUND_ISSUES 186 marked fixed; STATUS "Open found issues".

### Step 1a — the catalog group

- **Changes.** Seeds 239, 11257, 11252 and 12836 in `build-catalog.ts`.
  `alsoIn: ['Tester books']` on the seeds of 21812, 9260 and 12145.
  `CatalogEntry.alsoIn?: string[]`. `groupEntries` puts an entry in each of
  its groups. The row key becomes `${group}:${shamelaId}`. A "Select the
  tester books" button on that group.
- **`npm run catalog`** needs the dev server and shamela.ws. Run where
  shamela.ws is reachable: the owner's PC, or the cloud container if its
  network allows. Say which in the PR.
- **Checks.** U: the catalog and onboarding-catalog captures change;
  re-baseline. V by the owner: its built-output scan for commentary
  phrasing must still find only the two expected hits.
- **Docs.** README "The book catalog" table gains the four IDs. STATUS gets
  an In progress row, "Tester bundle", with this plan.

### Step 1b — the batch takes turath

- **Changes.** `importOne` after `fetchBookPreview`:
  1. `turathHasBook`;
  2. if true and the book is not in the library,
     `crawler.startTurath({ ...preview, role: entry.role })` inside the same
     busy-wait loop. The catalog's role must reach the book row (Design
     1.2); the scenario below asserts a dictionary entry arrives as
     `role: 'dictionary'` with its root index;
  3. otherwise as today.

  A `TurathRefusedError` cannot happen there (the book was checked), but is
  caught and shown on the row if it does.
- **Callers:** `useCatalogImport` is unchanged.
- **Checks.** T B L U (only the progress row's text).
  - A scenario in `scripts/verify-library.mjs` routes `files.turath.io` and
    `/shamela` to canned synthetic responses and runs a two-book batch: one
    from turath, one falling back to the crawl. If its harness cannot route
    them, the PR says so, and the step rests on M.
- **Owner (M):** a tester-group batch on the tablet in Chrome and
  DuckDuckGo.
- **Docs.** `docs/ARCHITECTURE.md` flow 3 is **already stale**. It draws
  the catalog batch (`ui/useCatalogImport.ts, catalog/`) going through the
  turath HEAD check, which `importOne` never makes. Step 1b makes the
  diagram true; the PR says so. Also README "Importing is sequential…".
- **Proposed FOUND_ISSUES note** (for the step's PR to file at the next
  free number, 193 today; this plan does not edit FOUND_ISSUES.md):
  "ARCHITECTURE flow 3 draws the catalog batch through turath's HEAD check
  and the fast import, but `CatalogImportBatch.importOne`
  (`catalog/importBatch.ts:229-292`) only crawls Shamela. Found by the
  review of the tester-bundle plan. Fixed by its step 1b, which makes the
  batch take the turath road."

### Step 2a — structure, with named adaptations (two commits)

Neither move can be verbatim, so this is not a pure move. Each commit
changes structure only, and the adaptations below are the only non-verbatim
lines. Behaviour, messages and D's record stay identical.

- **Commit 1, the NDJSON helpers.** `readLines`, `parseLine` and `toLine`
  move from `deviceTransfer.ts` to `library/ndjsonFile.ts`, comments with
  them.
  - `totalOf` and `parseHeader` **stay** in `deviceTransfer.ts`, although
    they sit inside `:414-510`. They are the tablet file's own rules.
  - **Adaptation 1, a type parameter.** `toLine` and `readLines` are typed
    with the device file's `Line` union (`:74`, `:414`, `:448`).
    `ndjsonFile.ts` must not import `Line` back from `deviceTransfer.ts`:
    the two files would import each other, a file-level cycle. So the
    helpers take a type parameter (`readLines<L extends { kind: string }>`,
    `toLine(value: { kind: string })`), and `deviceTransfer.ts` passes
    `Line`. The `Line` types stay where they are.
  - **Adaptation 2, a messages argument.** `parseLine` and `readLines`
    throw text that names the tablet transfer (`:473`, `:494`, `:509`).
    They take `{ notThisFormat, cutShort, noDecompression }` strings (the
    third for "This browser cannot read compressed transfer files.",
    `:455`), and `deviceTransfer.ts` passes today's sentences word for
    word.
- **Commit 2, the glossary merge.** The loop in `GlossaryTable.tsx:44-95`
  becomes a pure `mergeGlossary(existing, rows, { now, newId })` in
  `lib/glossaryMerge.ts`, returning the entries to put and the counts. The
  component writes them.
  - **Adaptation: a clock, not a time.** Today each new row gets its own
    `Date.now()` (`GlossaryTable.tsx:80`). So `now` is a function, called
    once per new row as today; passing one number would give every row one
    `addedAt`, a behaviour change.
  - `newId` is passed in the same way. `lib` → `types` only, so no new
    edge.
- **Checks, each commit.** D identical; B within ±2 KB; L: no new
  directory edge and no file-level cycle.

### Step 2b — the pack module

- **`library/starterPack.ts`:**
  - `exportStarterPack(storage, { resourceIds })`: streams the chosen
    resources' rows, filtered from `readStoreRows('qulEntries', …)` in key
    order, and the glossary and profiles;
  - `inspectStarterPack(file, storage)`;
  - `importStarterPack(file, storage, onProgress)`, as in Design 2.
- **Edges:** library → platform/storage (type), lib. Both exist. No
  library → services edge is added: the module imports nothing from
  services, and the reviewer checks that.
- **Checks.** D re-baselined. The old scenarios must be byte-identical; only
  the four new ones are added. B: a new chunk only if the module is loaded
  lazily (recommended: imported only by the Settings section and the
  receive screen).

### Step 2c — the screens

- **Changes.**
  - `StarterPack.tsx`: the export, with the licence column from Design 2.6
    and the three send routes.
  - The receive screen reads the first line and dispatches to the pack, the
    tablet file or the work backup.
  - The onboarding link.
  - `.gitignore`: `*.hashiya-pack.gz`.
- **Checks.**
  - U: onboarding, settings and receive captures; re-baseline.
  - D unchanged.
  - S and R are not affected (no reader file changes).
- **Owner (M):**
  - export on the tablet in DuckDuckGo through the proxy;
  - import on a fresh install (a new Chrome profile, and DuckDuckGo with
    site data cleared), from onboarding and from the share target;
  - the size and the time.
- **Docs.** README "Moving between devices" gains "A starter pack for
  testers". ARCHITECTURE flow 6 gains a pack node. STATUS row.

### Step 3a — the pure detector and the harness

- **Changes.**
  - `quran/inlineHadith.ts`: windows, cues, the mapping from chain to
    offsets, the entity builder, all pure.
  - H gains synthetic cases: a cue and a quotation found; a quotation with
    no cue not found; «قوله تعالى», and a turath-style «قوله ﷿», not a cue; a ḥadīth inside a matn block
    never scanned; the slack across «عليه السلام»; «قوله صلى الله عليه وعلى
    آله وسلم» still a cue (the «الله» exclusion must not fire on a
    blessing that is not in the table, which the cue fold keeps); an
    unidentified delimited quotation.
  - `measure-inline-hadith.ts`.
- **Edges:** quran → retrieval (exists, `quran: retrieval 1`).
  `retrieval` must not import `quran` (that would be a cycle).
- **Owner:** run the harness, label, and fill the table.

### Step 3b — tuning

Only constants and the cue list change, each with a comment naming the
measurement, in the project's style. H updated.

### Step 3c — wiring

- **`regenerateEntities`:** loads the indexes, runs both phases, merges
  the entities, and stamps the book **only when at least one ḥadīth
  collection is imported**. With none, the book row is written exactly as
  today.
- **What D expects of `books` rows.** `storage.json` records book rows,
  `nameIndexSize` included, written by `importBookFile` →
  `regenerateEntities`. That runs only in the `book-export` scenario
  (`verify-storage-harness.ts:1238-1306`), seeded from `syntheticRows`,
  whose only QUL resource is a tafsīr (`:261-264`); D's ḥadīth
  collections are imported only in `hadith-carry` (`:1418-1474`), in its
  own browser context and with no `regenerateEntities`. So with the stamp
  written only when a collection exists, those rows and D stay identical.
  If the step finds a `hadith-json` resource present when that scenario
  runs, the book rows change (and the self-heal may write `idx:` rows).
  Then D gets a new baseline in its own commit, with that reason.
- **`ensureEntities`:** compares the stamp, treating an absent stamp as
  equal to "no collections imported". Otherwise every book with no stamp
  would be re-detected on every open.
- **Types:** `DetectionDeps` is untouched; the inline pass runs after
  `detectEntities`, in `entityService`, so the verify scripts and the share
  adapter, which have no index, call `detectEntities` as before.
- **Settings → Verse and ḥadīth detection:** counts inline ḥadīth and
  unidentified cues, and shows the detection time.
- **V's Riyāḍ guard** (Design 3.6).
- **Checks.**
  - S and R, which must pass: marks are where offsets break.
  - U should be identical: the synthetic books have no collection
    imported. If it is not, that is the finding.
  - P identical, or a new scenario: an on-device card over an inline ḥadīth
    gets a `hadith` segment and no model call for it.
  - D identical on the schema.
  - V and M by the owner.

### Step 3d — the sheet and the offline map

- **The lookup rule** from Design 3.4: for `matchedBy: 'text'` no
  sunnah.com or dorar lookup and no `putHadith`; or, if the owner chooses
  Q28's alternative, dorar's record under the span-scoped key.
  `ReaderSheets` passes `matchedBy`.
- **`runOffline`'s map** keyed by entity id.
- **Checks.** U (the sheet), P, M (a tap on an inline mark, online and
  offline).
- **Docs.** README "Tappable verses and ḥadīth" gains "Ḥadīth quoted
  mid-text". ARCHITECTURE flows 3 (`ents`) and 5 (`ref`). STATUS row.

### Step 4 — the guide

As Design 4. The reviewer checks that it contains no key-shaped string,
no book text, no personal detail beyond the public URL, and that every
screen name in it matches the build.

## Checks

Letters are `docs/refactor/RESTRUCTURE.md` §5's. **H** is
`npm run verify:hadith-text`.

| Step | T | B | L | H | S | R | U | Q | P | D | V | M | X |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | here | here | here | here | | | | here (identical) | here (identical) | | owner | | here |
| 1a | here | here | here | | | | here (re-baseline) | | | | owner | | here |
| 1b | here | here | here | | | | here | | | | | owner | here |
| 2a | here | here (±2 KB) | here | | | | | | | here (identical) | | | here |
| 2b | here | here | here | | | | | | | here (new scenarios) | | | here |
| 2c | here | here | here | | | | here (re-baseline) | | | here | | owner | here |
| 3a | here | here | here | here | | | | | | | owner (harness) | | here |
| 3b | here | | | here | | | | | | | owner (harness) | | here |
| 3c | here | here | here | here | here | here | here | | here | here | owner | owner | here |
| 3d | here | here | here | | | | here | | here | | | owner | here |
| 4 | | | | | | | | | | | | owner | here |

Every PR also runs `npm run layers -- --check` and `npm run docs:map --
--check` (`npm run docs:map` where imports changed).

**Only the owner can run:**
- **V:** `fixtures/` and the turath files are on the owner's PC; it fails at once
  in the container, as expected.
- **The harnesses:** `measure:turath-import`, extended in step 0, and the
  new `measure:inline-hadith`.
- **On the tablet (M):**
  - the pack's export through the proxy in DuckDuckGo, and its import on a
    fresh install in Chrome and DuckDuckGo;
  - a tester-group batch;
  - detection time and memory after importing 9260 with the collections
    present;
  - a tap on a short inline mark in both orientations;
  - the guide followed end to end on a cleared install.

## Risks

- **R1. Licences.** The pack is distribution, and nothing is confirmed from
  QUL or sunnah.com today. *Caught by:*
  - Q8 and Q9, answered before step 2c merges;
  - the export screen's ticks (disabled for "in copyright", off for "not
    confirmed");
  - the guide's "do not pass it on".
- **R2. A key in a pack.** *Caught by:* construction (no secrets import, no
  `local` line, an allowlist of stores on both sides), D's fake-key scan,
  and the reviewer.
- **R3. Version skew** between the pack and a friend's tag. *Caught by:*
  the pack version gate, the self-heal of derived rows, and D's refusal
  scenarios.
- **R4. A large file in a WebView** (trap 8). *Caught by:* the proxy route
  offered first in DuckDuckGo, and M.
- **R5. False ḥadīth marks.** *Caught by:* the cue gate, the harness's ✓/✗
  list read by the owner, and precision reported per book before step 3c.
- **R6. A fragment cached as a ḥadīth's Arabic** in `hadiths`. *Caught
  by:* step 3d, in the same PR as the marks (no lookup for an inline match,
  or Q28's scoped key); P and U.
- **R7. Regression on Riyāḍ's numbered matn.** *Caught by:* the inline
  pass skips `hadith_matn` blocks; the harness and V assert identical matn
  entities; step 0's turath-versus-crawl confirmation count.
- **R8. Detection cost on the tablet** (first open after a pack, a
  six-volume book). *Caught by:* the harness's timings, Settings' "detected
  in N s", and M.
- **R9. The glossary and profiles change cache keys.** A merged glossary,
  or a replaced profile at another version, makes existing cards on a
  non-empty install stale (the glossary hash and the profile id and version
  are inputs of `cacheKeyFor`, trap 5). *Caught by:* the confirm screen
  saying so. A fresh install has no cards.
- **R10. The monthly refresh** sunnah.com's terms ask for. A friend's copy
  ages from the owner's conversion date (`sourceConvertedAt`). Settings'
  reminder tells the friend to download the dump and run the converter,
  which a friend cannot do. *Caught by:* Q15.
- **R11. The catalog reaches v0.6.33 from main at once.** Old builds show
  the new IDs, without `alsoIn`, and crawl them from Shamela. Harmless, and
  said in the PR.
- **R12. `INDEX_VERSION` 2** rebuilds every collection's index once on
  every tablet (2.5–3.1 s for all ten on the PC; the tablet unknown).
  *Caught by:* Settings' "built in N s", and M.
- **R13. Memory** with every collection's index loaded during a detection.
  *Caught by:* M; the memo can be dropped after a detection if the tablet
  shows pressure.
- **R14. An interrupted pack import.** *Caught by:* rows first and the
  resource row last, a delete by resource id before each write, and D's
  cut-short refusal.
- **R15. The batch's turath road** differs from Add book's in one place: it
  waits on 'busy'. *Caught by:* the 1b scenario if feasible, else M.
- **Related, not in this plan: FOUND_ISSUES 192.** 192 is the prompt for a
  sunnah.com key appearing where the key would not be used: Mālik and
  Aḥmad, or a collection whose newest import is sunnah.com's dump. A friend
  with no collection imported who opens a numbered matn of 21812 or 9260 is
  asked for a key accurately, since sunnah.com would be asked, and that
  stays after 192 is fixed. 192 matters to testers only once a pack carries
  the dump (Q8). Q27 asks whether to fix it before then.

## Questions

1. **The Qawāʿid sharḥ.** Ibn ʿUthaymīn has none in Shamela. Fawzān 11252
   (30 pages), al-Barrāk 17775 (25), or al-Qāḍī's al-Abdaʿ 30154?
   *Recommended: Fawzān 11252*, the most read of the three, and short.
2. **The matn.** 239, which carries both al-Uṣūl ath-Thalātha and al-Qawāʿid
   al-Arbaʿ (one import, 46 pages), or 11126 and 8524 separately?
   *Recommended: 239.*
3. **The Forty's matn.** 12836, the plain Forty (81 pages), new to the
   catalog, or 147927, which is already there and carries Ibn Rajab's
   additions? *Recommended: 12836 under Tester books; 147927 stays where it
   is.*
4. **Showing the three existing books under Tester books.** `alsoIn`, or
   leave them only in their own groups and say so in the guide?
   *Recommended: `alsoIn`.*
5. **Pre-selection.** A "Select the tester books" button on the group, or
   mark the tester books `recommended`, which changes everyone's first run?
   *Recommended: the button.*
6. **The catalog batch on the turath road** whenever turath has a new book,
   for every group, not only the testers'? *Recommended: yes.*
7. **The pack's stores.** `qulResources` and `qulEntries` (ticked
   resources only), `glossary`, `profiles`, and nothing else (Current
   state's table)? *Recommended: yes.*
8. **The ḥadīth collections in the pack.** Neither the repository nor
   today's fetch confirms that sunnah.com's dump may be given to others.
   - (a) Carry them as imported, Arabic and English, once sunnah.com says
     yes. Ask in your existing email thread with them.
   - (b) Carry the Arabic, the numbers and the index only, with the English
     emptied. Detection, numbers and taps work; the sheet and cards show
     Arabic and the honest note.
   - (c) Carry none.

   *Recommended: ask sunnah.com now, in your existing email thread with
   them, and carry no ḥadīth collection until they answer.* That agrees
   with 2.5 and 2.6: "not confirmed" means off. Their emailed terms cover
   the whole dump, Arabic included, so (b) is not a safe default either; it
   is an option only if their answer allows the Arabic and not the English.
   Until they answer, friends get no collections: verses are tappable, but
   ḥadīth found by text and inline ḥadīth marks are not, so Part 3's tablet
   check waits too. Mālik and Aḥmad (hadith-json) stay out either way.
9. **QUL resources.** al-Muyassar and topics are "not confirmed"; Mawdūdī's
   sūrah introductions must stay out; any other tafsīr you imported is "not
   confirmed". Will you read each one's QUL page (QUL was down for
   maintenance today) and tell me which are confirmed?
   *Recommended: until then the pack carries no QUL resource; the bundled
   muṣḥaf, Pickthall and `matching-ayah` already give every friend
   Translation and Similar.*
10. **Profiles pinned to Claude.** A friend has only a Gemini key. Carry
    profiles as they are, carry only Gemini-pinned ones, or carry them as
    they are and have you make a "Tester (Gemini)" profile before
    exporting? *Recommended: the last.*
11. **The text index in the pack.** Carry the `idx:` rows (larger file, no
    rebuild on the friend's tablet), or leave them out (smaller file, one
    rebuild per collection on first use)? *Recommended: carry them;
    detection at the first import needs them all at once.*
12. **Importing into a non-empty install.** Merge, keeping a collection the
    install already has (matched by `collection` slug), merging the
    glossary by Arabic, putting profiles by id (replacing the default and
    any same-id profile, which makes cards made with them stale); or refuse
    unless the install is fresh? *Recommended: merge, as described.*
13. **Version policy.** The pack's own version is the only gate, and any
    app with the four stores reads any older pack? *Recommended: yes.*
14. **How friends get the file.**
    - (a) You send it privately.
    - (b) A relay code per friend, within the hour.
    - (c) A longer-lived relay link: a Worker change, and a file anyone
      with the code can fetch.

    *Recommended: (a), with (b) as the fallback; not (c).*
15. **The monthly refresh on friends' copies.** A collection that arrived
    in a pack says in Settings "ask the person who sent your starter pack
    for a new one", not the converter steps; and you send a fresh pack each
    month while the test runs? *Recommended: yes.*
16. **The onboarding entry.** "Have a starter pack? Open it" beside "Moving
    from another tablet?", leading to the receive screen?
    *Recommended: yes.*
17. **The cue list** in Design 3.2, tuned by the harness?
    *Recommended: approve it as the starting list.*
18. **The gate.** Inline ḥadīth only after a cue, or also ungated scan
    matches above a higher bar? *Recommended: cue only; the harness prints
    what the gate costs, and you decide again after reading it.*
19. **An unmatched cue.**
    - (a) Nothing.
    - (b) An `unresolved` entity: not marked, cut from the on-device model's
      prose, counted in Settings.
    - (c) A visible "unidentified ḥadīth" mark whose sheet says "not found
      in your collections" and asks dorar.

    *Recommended: (b).*
20. **An ambiguous or not-confident match.** Marked `partial`, with the
    sheet listing the candidates; or treated as unidentified?
    *Recommended: marked, with candidates.*
21. **Books detected before the pack arrived.** Re-detected in the
    background on next open (the stamp), or only by Settings → Re-detect?
    *Recommended: on open.*
22. **Unnumbered `hadith_matn` blocks** (the old plan's Q15, segment mode
    over the block). In this change, or later? *Recommended: later; the
    harness counts them.*
23. **The bar for shipping step 3c.** *Recommended: precision ≥ 0.95 on
    your labels for every tester book, recall reported (no floor), and the
    Riyāḍ guard identical.*
24. **186's `HONORIFICS`, and the cues.** `HONORIFICS` derived from all
    of `HONORIFIC_LIGATURES`, so every phrase with a ligature is deleted on
    both sides of the match, with `INDEX_VERSION` 2 if the count finds any
    in the collections. The four divine phrases are then deleted from the
    matcher's words too, so the cues get their own fold: expanded first,
    persons' honorifics deleted, the divine ones kept for the verse
    exclusion (Design 3.2). The alternative is to keep the divine phrases
    out of the derived list; it fails on turath's ﷿ and ﷻ, which
    `letterFold` drops anyway. *Recommended: the derived list, and the
    separate cue fold.*
25. **Reports.** By email or a private message with the guide's template,
    not GitHub issues: the repository is public, and a report can hold book
    text. *Recommended: private message.*
26. **Where the pack export lives.** Settings, shown only while
    Experimental features is on? *Recommended: yes; it is your tool, not
    the testers'.*
27. **FOUND_ISSUES 192** (the sheet's misleading sunnah.com key prompt).
    Fix it as its own small change before a pack carries the dump (it
    does not affect testers until then)? *Recommended: yes.*
28. **dorar for an inline match.** The approved old plan says no
    sunnah.com or dorar lookup for an inline match
    (`docs/plans/hadith-text-matching.md:86`). Keep that, so an inline mark's
    sheet shows the collection's text and no grading; or depart from it and
    let the sheet ask dorar for gradings, caching its record only under a
    key scoped to the span? *Recommended: keep the old rule.*

## Owner's answers

Given on 2026-12-03, in the owner's words: "Q1 Fawzān, Q2 239, Q3 12836,
rest as recommended." So:

- **Q1.** al-Fawzān's sharḥ, 11252.
- **Q2.** 239, one import for both matns.
- **Q3.** 12836 under Tester books; 147927 stays where it is.
- **Q4–Q28** as recommended in Questions. Stated in particular, because
  they decide what is built and what waits:
  - **Q8.** The owner asks sunnah.com in the existing email thread; the
    pack carries no ḥadīth collection until they answer. Mālik and Aḥmad
    stay out either way. Part 3's tablet check waits on that answer; its
    PC harness does not (the plan's reading: it reads the owner's own
    converter output through `--dump`, Design 3.6).
  - **Q9.** The pack carries no QUL resource until the owner has read each
    one's page on QUL and said which are confirmed. Mawdūdī's sūrah
    introductions stay out.
  - **Q14.** The owner sends the pack privately; a relay code is the
    fallback; no long-lived link and no Worker change.
  - **Q19.** An unmatched cue becomes an `unresolved` entity: not marked,
    cut from the on-device model's prose, counted in Settings.
  - **Q23.** Step 3c ships at precision ≥ 0.95 on the owner's labels for
    every tester book, recall reported, the Riyāḍ guard identical.
  - **Q24.** `HONORIFICS` derived from `HONORIFIC_LIGATURES`, with the
    separate cue fold.
  - **Q27.** FOUND_ISSUES 192 is fixed as its own small change before a
    pack carries the dump.
  - **Q28.** The old rule stands: no sunnah.com or dorar lookup for an
    inline match.

Not stated, so the standing rules apply: one branch per step as planned,
the owner's word in the conversation to merge each one, and no tag.
