# Found issues

Bugs, inaccuracies and oddities found while restructuring. **Left as they
are** — a refactor step changes structure only. Each is fixed, if the owner
wants it fixed, in its own change, and the entry then says where.

Line references in entries 26–43 were written against Phase 5's plan base
(`9afb2c7`). Phase 5 moved most of the code they point at into new files, so
at its last step (5j) each reference was recomputed by content from the final
files and pointed at the file and lines where that code now is; the text of
each entry is otherwise as it was written. The old line numbers are in the
plan's Design §9 and in git history. References into files Phase 5 did not
touch are unchanged.

## 1. The deploy workflow's source-tree check omits `biography` and `share` (2026-11-15, measured)

`.github/workflows/deploy.yml`, step "Check the source tree arrived intact",
lists the `src/` directories that must exist: `app catalog components
dictionary ingest lib library platform qul quran retrieval shamela translation
ui`. `src/biography/` and `src/share/` exist and are imported, but are not on
the list, so a `.gitignore` accident that dropped either would surface as
cryptic compiler errors — exactly what the check was written to prevent. The
build itself is unaffected. Found by the Phase 0 survey. **Fixed in Phase 1
step 1c** (owner's answer to Q4), when the list gained `services`.

## 2. README "How it fits together" was stale (2026-11-15, fixed in Phase 0)

It named a `translate/` directory (the code is in `translation/`), omitted
ten directories (`app`, `biography`, `catalog`, `components`, `dictionary`,
`lib`, `library`, `qul`, `quran`, `share`) — the Phase 0 commit message says
nine — and said `platform/http/` is the only place that
calls `fetch` against an external host. That is not true: the Gemini provider
(`translation/providers/GeminiProvider.ts`, `qul/compile.ts`) calls the Gemini
API directly, and `library/relayTransfer.ts` calls the Worker directly with binary
`PUT`/`GET`/`DELETE`, which `HttpClient` (text `GET`s only) cannot send.
The optional remote catalog and shared-chapter bundles are fetched directly
too. `HttpClient.ts`'s own header makes the narrower, true claim (shamela.ws and
the retrieval APIs). Docs only, so corrected in Phase 0.

## 3. `npm run verify` cannot run on a fresh clone (2026-11-15, by design)

It needs the gitignored `fixtures/` and `qul/`, so it runs only on the owner's
PC, and the cloud container can never run it. This is documented and
deliberate (public repository), but it means every restructure step that moves
a module `scripts/verify-parsers.ts` imports is verified by reading until the
owner runs it. Not a bug; recorded so the gap stays visible.

## 4. Provider and model knowledge outside its home (2026-11-15, measured; fixed in fix batch 4, 2026-12-02)

Found by the Phase 0 review.

- `translation/registry.ts:10` (since Phase 1 step 1h
  `translation/providers/registry.ts:7`) says it is "The only place outside the
  settings screen that names a provider". Not so: `app/AppContext.tsx`,
  `translation/profiles.ts`, `qul/compile.ts`, `ui/OnboardingScreen.tsx`,
  `ui/reader/ReaderScreen.tsx`, `ui/reader/useExplanations.ts` and
  `ui/settings/OfflineTranslation.tsx` all do.
- A model ID outside `models.ts`: `ui/settings/OfflineTranslation.tsx:210`
  (`:206` by Phase 3)
  saves `model: 'gemini-3.7-flash'` inline. **Replaced in Phase 3 step 3p**
  (owner's Q6 (b)) by `GEMINI_DEFAULT_MODEL`, the same value; the provider
  literal `'gemini'` stays ("back to Gemini", not "back to the default").
- Call parameters outside `models.ts`: `translation/gloss.ts:111,114` set
  `max_tokens: 2000` and `output_config: { effort: 'low' }` inline (with
  comments saying why). **Moved in Phase 3 step 3j** (owner's Q6) to
  `models.ts` as `GLOSS_MAX_TOKENS` and `GLOSS_OUTPUT_CONFIG`, comments
  verbatim.

Left as is: Phase 3 (provider seams) is where these move, as structure. The
comment in `registry.ts` is corrected when the registry moves in Phase 1 step
1h only if the plan names it; otherwise in Phase 3. **Phase 3 status:** the
model id and gloss's parameters moved (3j, 3p); the names in `AppContext`,
`compile.ts`, `ReaderScreen.tsx` and `useExplanations.ts` became registry,
table or module constants (3l, 3m, 3q); the registry's and
`TranslationProvider.ts`'s comments were corrected in 3r. What still names a
provider, and why, is the plan's Design §5. The call parameters still inline
are in entry 11's last paragraph.

**Fixed (fix batch 4, 2026-12-02)**, the call parameters' part (the names of
providers outside the registry stay as Design §5 lists them, on purpose).
Reproduced by searching the call sites (`translation/`, `qul/`) for literal
`max_tokens`, `maxOutputTokens`, `max_uses` and retry counts: the five that
entry 11 lists were still there, and research's 8000 at one site only, since
Explain's research pass went with the Sources split. They are now named
constants in `models.ts`, a section "Call parameters": `COMPILE_MAX_TOKENS`
(4000, both of compile's branches), `RESEARCH_MAX_TOKENS` (8000),
`MAX_RESEARCH_TURNS` (4, moved from AnthropicProvider), `WEB_SEARCH_MAX_USES`
(5, read by `WEB_SEARCH_TOOL`) and `GEMINI_MAX_RETRIES` (3, GeminiProvider's
`MAX_RETRIES`). None had a comment where it was, so none was moved; each
has a line saying what it is. Values unchanged: check Q passed against its
record without re-recording, so every request is byte for byte the same,
and no call costs more or less. Found by the same search and still inline,
none of them on either entry's list: GeminiProvider's `SERVER_RETRIES` (2),
`MAX_RETRY_AFTER_SECONDS` (60) and `MAX_LIST_PAGES` (5), the Claude key
check's `max_tokens: 1`, Sources' `SUGGEST_MAX_OUTPUT_TOKENS` (2,000,
`translation/sources.ts`) and the verified excerpt's `maxRetries: 0` and
`EXCERPT_TIMEOUT_MS` (`translation/hadithExcerpt.ts`); each is a named
constant or a commented literal at its call site, except the key check's
`max_tokens: 1`, a bare literal (one token, the least a request may ask
for; the check reads only whether the key is accepted).

## 5. A detached and miscounted comment about the API keys (2026-11-15, measured)

`src/types.ts` (~824–828 at `16e16a3`): the comment "Everything except the two
API keys … (see app/secrets.ts)" belongs to `AppSettings`, but sits before the
next interface's doc comment (`BiographyEntry`), far from it — already so at
`810b059`, before the restructure. It also says "two API keys", and README
(~174) says "Both keys": `services/secrets.ts` holds three (Anthropic, Gemini,
sunnah.com). Found by the 1e review. **Placement fixed in Phase 1 step 1m**
by the owner's decision: the comment now sits directly above `AppSettings` in
`types/settings.ts`, word for word. The "two API keys" wording (and README's
"Both keys") is left for a later fix.

Related, not a defect: since Phase 1 step 1e the key store is in layer 1,
which every domain directory may import. "Only `secrets.ts` reads and writes
keys" still holds, but by convention; a `layers.json` rule could restrict
which files import `services/secrets.ts` (today: `App.tsx`,
`ui/OnboardingScreen.tsx`, `library/deviceTransfer.ts`, six reader and
settings files). For the owner to decide.

## 6. "Resume import" can open the import screen on its input form (2026-11-15, measured, fixed in lane C)

`LibraryScreen.tsx` (~180): "Resume import" navigates to `#/import` first and
starts the crawler second, and `ImportScreen` picks its stage once, on mount,
from `crawler.isRunning`. When the screen mounts before the crawler has
started, it shows the empty input form instead of the crawl panel, though the
import is running. Reproduced at both tablet sizes while building check U, which
therefore waits on the Library for "Importing…" before opening `#/import`. Not
seen on the owner's tablet yet, as far as is known. Left as is. Found in Phase 2
step 2a.

**Fixed in lane C.** `ImportScreen` also subscribes to the crawler: a crawl
that starts while the input form is showing takes the screen, as one already
running at mount does (only from the form, never from a preview). Check U's
capture now waits for the crawl panel on the screen Resume import opens, rather
than going back to the Library and reopening Add book; `import-crawling` is
unchanged at both sizes.

## 7. "N pending of 3 bundled resources" counts resources that are not bundled (2026-11-15, measured; first version withdrawn)

`qul/seed.ts` (~311) writes "N pending of 3 bundled resources" to the
Retrieval log, but of the three entries in `SEED_MANIFEST` only
`matching-ayah` is bundled; the other two are left out of the build by
licence and, in the deployed build, always come back absent. So a fully
seeded install there reads "2 pending of 3 bundled resources" (a first boot
legitimately reads 3; on the owner's PC, licensed files in `public/qul/`
would be installed). Cosmetic. Left as is.

The first version of this entry blamed timing in the app for the count
varying between 2 and 3. That was wrong: the variation came from check U
reloading the page while the first boot was still seeding (its wait did not
wait), which the app survives by design — the next boot redoes the seed.
Fixed in the check, not the app. Found in Phase 2 step 2a and its review.

## 8. Byte sizes are written five different ways (2026-11-15, measured)

**Fixed in lane UI-1** (commit "8." on `claude/lane-ui1-settings`; the
owner's answer of 2026-11-26 in DECISIONS: `formatBytes` for these places,
with a gigabyte step). All four places below now use it, and so does a fifth
found while fixing, the offline model's file list in Settings → Translation
→ Offline translation → diagnostics (`OfflineTranslation.tsx`, the same
megabytes-only code as Library transfer's), on screen and in the report
Settings → About → This build copies (`BuildSection.tsx`). The "not enough
space" message no longer rounds up. Other sizes the entry did not list are
106.

Only two of the app's byte formatters were the same; Phase 2 step 2c merged
those into `lib/format.ts` (`formatBytes`: "512 B", "300 KB", "2.5 MB",
whole kilobytes, one decimal for megabytes). The others differ, so merging
them would change text the owner sees (owner's answer to Phase 2 Q6: not now):

- `ui/settings/DeviceTransfer.tsx` `sizeOf` (~212): never shows bytes —
  anything under 1 MB is at least "1 KB", kilobytes rounded and with a
  thousands separator (just under 1 MB reads "1,000 KB" where `formatBytes`
  says "1000 KB", at most "1,024 KB"); megabytes as `formatBytes`.
- `library/deviceTransfer.ts` `mb` (~393), in the "not enough space" message:
  megabytes only, rounded **up**, with a separator ("1,024 MB").
- `ui/settings/LibraryTransfer.tsx` (~41), the export status: megabytes only,
  one decimal ("0.3 MB" for 300 KB).
- `ui/settings/OfflineTranslation.tsx` (~63, ~225), the storage-usage line:
  whole megabytes, no separator (`usageMB.toFixed(0)`).

Left as is. A later, visible change can pick one format. Found in Phase 2
planning, step 2c and its review.

## 9. Two progress bars look different from the other seven (2026-11-15, measured)

**Fixed in lane UI-1** (commit "9." on `claude/lane-ui1-settings`, by the
owner's brief: "Fix FOUND_ISSUES 8 and 9"). Both bars are `ui/kit/ProgressBar`
now, keeping only their margins (`mb-2` on the import screen, `mt-1.5` on
the batch bar): `h-1.5`, full width, `transition-all`. The batch bar's
percentage is `percentOf`, so a zero total gives 0, not `NaN%`.

Phase 2 step 2h put the seven identical progress bars (`h-1.5`, rule-coloured
track, accent fill) on `ui/kit/ProgressBar`. Two differ, and keep their own
markup (owner's answer to Phase 2 Q5):

- `ui/ImportScreen.tsx` (~287), the crawl panel: taller (`h-2`) with a bottom
  margin (`mb-2`).
- `ui/reader/BatchTranslateBar.tsx` (~99), the batch translation bar:
  thinner (`h-1`) with `mt-1.5`, no `w-full`, and a width-only, 300 ms
  transition (`transition-[width] duration-300`). Its percentage (~65) also
  has no zero-total guard: `(done + failed) / total` with `total` 0 gives
  `NaN%`, where the other bars write 0. A batch always has at least one
  block (`useBatchTranslate.ts` returns early on an empty range), so it is not
  known to show.

Left as is; making them match would change what the owner sees. Found in
Phase 2 planning.

## 10. Duplicates left for later (2026-11-15, by the owner's answer to Phase 2 Q10)

Found while planning Phase 2, real duplicates but deferred:

- `parseHtml` — `shamela/parsePage.ts` (~58) and `shamela/parseBook.ts` (~54),
  identical; in the parsers `npm run verify` covers most heavily, so moved
  only with V in hand.
- `pageIndexOf` — `ui/reader/BlockList.tsx` (~134; ~103 after Phase 5) and
  `share/buildBundle.ts` (~84), identical; it parses block ids and belongs
  with `blockIdFor` in `ingest/importer.ts`, a larger question.
- `toLine` — `library/transfer.ts` (~85) and `library/deviceTransfer.ts`
  (~398), the same body with different parameter types and comments.
- The plain card shell in `ui/ReceiveTransferScreen.tsx` (four places) and
  `ui/OnboardingScreen.tsx` (~54), like the settings shell but without
  `dir`/`ltr-isolate`.
- A third `delay`, in a different form, in `scripts/build-catalog.ts` (~212):
  a build script, outside `src/` (found by the Phase 2 end review).
- `title`/`description` props on `SettingsSection` (Phase 2 step 2j′, owner's
  Q3: not now).

Not duplicates: the nine red error boxes, which all differ.

## 11. Error handling differs between the Claude call sites (2026-11-16, measured; its last paragraph fixed in fix batch 4, 2026-12-02)

**Fixed in lane B** (commits starting "11." on `claude/lane-b-translation`; DECISIONS, "Delegated to lane B"), except the closing paragraph on inline call parameters, fixed in fix batch 4 (2026-12-02).

Found by the Phase 3 plan survey. Left as is (owner's answer to Phase 3 Q4:
unifying them is a behaviour change for its own PR):

- `translation/providers/AnthropicProvider.ts` (~359–363; since Phase 3 step
  3e `toTranslationError` in `translation/anthropic.ts` ~116–121) reads
  `retry-after` with `Number()`, so a date-form value gives `NaN` seconds (check Q records
  it: `anthropic.translate.429-retry-after-http-date`).
- Explain, gloss and compile map Anthropic errors more coarsely than
  translation: a 403 comes out as `api`, and a 429 carries no retry-after.
- Compile's Gemini branch does not retry a 429 or read the error body, so a
  bad key reported as a 400 comes out as `api`, not `auth`.
- The SDK retries twice by itself, so a rate-limited Claude call is three
  requests (check Q shows them).
- `ANTHROPIC_VERSION` (`translation/models.ts` ~117) is exported and unused.

More inline call parameters for FOUND_ISSUES 4's list, left where they are:
compile's `max_tokens` 4000 (both branches), research 8000 (both sites), the
research turn limit, the web-search `max_uses`, Gemini's `MAX_RETRIES`.
**Moved in fix batch 4 (2026-12-02)** to `translation/models.ts`, values
unchanged: `COMPILE_MAX_TOKENS`, `RESEARCH_MAX_TOKENS` (one site by then:
Explain's research pass went with the Sources split), `MAX_RESEARCH_TURNS`,
`WEB_SEARCH_MAX_USES` and `GEMINI_MAX_RETRIES`; check Q unchanged. What is
still inline is listed in entry 4's fix.

## 12. A network failure passes the Claude key check (2026-11-16, measured)

**Fixed in lane B** (commit "12." on `claude/lane-b-translation`; DECISIONS, "Delegated to lane B").

`AnthropicProvider.validateKey` (~62–80; ~51–69 by Phase 3) returns `true` for every `APIError`
that is not a 401 or 403, on the reasoning that a rate limit or a 400 still
proves the key authenticated. But the SDK's `APIConnectionError` is an
`APIError` with no status (`node_modules/@anthropic-ai/sdk/core/error.mjs`
~71), so with no network the key test reports the key as good — after three
attempts. Check Q records it (`anthropic.validateKey.connection-failure` →
`true`). Left as is; a fix would treat a status-less error as "could not
check". Found by the `torjuman-llm` plan read before Phase 3 step 3a.

## 13. The translation cache key depends on the device's locale (2026-11-16, measured)

**Fixed in lane B** (commits "13." on `claude/lane-b-translation`, per DECISIONS 13).

A consequence the owner will see, found by the whole-branch review: where
the glossary's code-point order differs from its old `en-US` order (likely
for Arabic: إ and أ against ا, and the ḥarakāt), the glossary hash changes,
so every card made with that glossary shows the amber "changed since this
was translated" note once after the update, until retranslated. The cards
themselves are unchanged. Not measured on the owner's glossary.

`glossaryHashOf` (`translation/prompt.ts` ~20) sorts glossary entries with
`localeCompare`, whose order depends on the browser's locale. Two devices with
different locales could compute different glossary hashes, and so different
cache keys (trap 5), for the same glossary — a cached card made on one would
not be found on the other after a tablet transfer. Not known to have happened;
the owner's tablets share a locale. Check Q pins `en-US`. Left as is. Found by
the `torjuman-llm` plan read before Phase 3 step 3a.

## 14. Five error paths check Q's added scenarios expose (2026-11-16, measured)

**Fixed in lane B** (commits "14." on `claude/lane-b-translation`; DECISIONS, "Delegated to lane B").

Found while closing the 3a review's coverage gaps; each is recorded by a
scenario in `docs/refactor/phase3/requests.json`. Left as is:

1. A connection that drops after the headers (`TypeError` reading the body)
   escapes unmapped from Gemini translate and Gemini compile — no
   `TranslationError` (`gemini.translate.body-drop`,
   `compile.gemini.body-drop`).
2. At every Anthropic site the same drop maps to kind `api` with the message
   "network error", not kind `network` (`anthropic.translate.body-drop`,
   `anthropic.validateKey.body-drop`, `explain.body-drop`, `gloss.body-drop`,
   `compile.anthropic.body-drop`).
3. An error event inside the Anthropic stream reads "Anthropic API error
   undefined: {…json…}" (`anthropic.translate.stream-error-event`).
4. Gemini's `promptFeedback.blockReason` is ignored, so a blocked prompt is
   reported as a parse failure, not a refusal
   (`gemini.translate.prompt-blocked`).
5. Research notes from successive turns are joined with no separator ("Turn
   1: searching.Turn 2: …"), in translate and Explain
   (`anthropic.translate.research-out-of-turns`,
   `explain.research-out-of-turns`).

## 15. Four more error paths (2026-11-16, measured)

**Fixed in lane B** (commits "15." on `claude/lane-b-translation`; DECISIONS, "Delegated to lane B"; 15.2 for translate only, Explain is 54).

Exposed by check Q's second-round scenarios, recorded in
`docs/refactor/phase3/requests.json` except where marked. Left as is:

1. A 200 from Gemini that is not JSON — an empty body, or an HTML page such
   as a captive portal — escapes compile as a raw `SyntaxError`, not a
   `TranslationError` (`compile.gemini.200-empty-body`,
   `compile.gemini.200-non-json`). Beside FOUND_ISSUES 14.1.
2. An overload error that arrives after the Claude reply has started loses the
   partial reply: `raw` is null in the research and the structuring pass, and
   the progress text already shown is dropped (the tokens are probably billed
   all the same; neither the code nor the record shows that)
   (`anthropic.translate.dig-deeper-stream-error-after-text`,
   `anthropic.translate.stream-error-after-tool-deltas`).
3. Live progress runs a reply's text blocks together ("…first.Passage …"),
   while the notes sent onward join the same blocks with a newline. Cosmetic.
   Recorded for Explain (`explain.research-multi-text-blocks`); for translate
   it is true by reading (`turnText += delta` in `research()`), as the record
   keeps only translate's progress count.
4. The app reads only `retry-after`, never `retry-after-ms`: with only the
   latter `retryAfterSeconds` is null though the SDK knew the wait
   (`anthropic.translate.429-retry-after-ms-only`); with no header it is null
   too, and the SDK used its own backoff (`…429-no-retry-headers`). Pinned;
   not clearly a bug.

## 16. README's work-backup list is short (2026-11-16, measured, fixed in lane C)

`README.md:380-381` says the work backup holds "cards, explanations, marks,
notes, glossary, profiles, positions, the gloss cache". It also carries sharḥ
cards, the Qurʾān-verse and ḥadīth caches, share records (with their
decryption keys) and settings (`IdbStorageAdapter.ts:996-1007`; check D's
`work-backup` → `export`, the `exportWork` value). Docs only. Phase 4 plan,
Design §6 A.

**Fixed in lane C.** README's list names every store the backup carries —
sharḥ cards, the verse and ḥadīth caches, share records with their keys,
settings, and the compiled QUL views 18 added — and points at `WORK_STORES`.

## 17. RESTRUCTURE §4 T-e says `ShareStorageAdapter` throws on write (2026-11-16, measured; fixed in fix batch 4, 2026-12-02)

T-e asks a reshuffle to keep the share adapter's "throw-on-write behaviour".
It has none: writes are ignored silently (`ShareStorageAdapter.ts:64-70`,
`:77-78`); `putSettings`, `putQuranVerse` and `putQulCompilation` write through
to the visitor's own database (`:330`, `:356`, `:397`); only the work backup and
the five whole-tablet calls throw (`:474-507`). Check D's `share-adapter`
scenario records all three kinds. Docs only. Design §6 B.

**Fixed (fix batch 4, 2026-12-02).** Checked again by reading
`ShareStorageAdapter.ts` at the batch's base: still the three kinds (the
line numbers above have moved). T-e now names them and the scenario that
records them.

## 18. Compiled QUL views are in no work backup (2026-11-16, measured, fixed in lane C)

`qulCompilations` — "the one generated thing in the QUL feature"
(`StorageAdapter.ts:195`), each made by a paid model call — is not in
`exportWork` (`IdbStorageAdapter.ts:984-1008`), so a work backup restored onto a
new device brings none of them; they travel only in the whole-tablet transfer.
Check D's `work-backup`: the export's source has one compilation, the restored
database none. For the owner to decide. Design §6 C.

**Fixed in lane C**, the owner having put 18 on the lane's list. `qulCompilations`
is a `WorkBundle` field (optional: absent on a backup from before) and the last
`WORK_STORES` entry, so every earlier field keeps its place in the file.
Settings counts them ("compiled verse views"). Check D's `work-backup`: the file
now carries the one compilation and the restored database has it; a new phase,
`import-without-qulCompilations`, restores a backup written before.

The limit, put to the owner after review and accepted (DECISIONS.md): a
compilation's cache key includes the ids of the resources installed when it
was made (`compileCacheKey`, `qul/compile.ts`), and a resource imported by hand
gets a random id (`importResource.ts`). So a restored compilation is found
again on the same tablet, after a whole-tablet transfer, or for a seeded
resource, and on a new tablet whose tafsīrs were imported afresh almost
never.

## 19. Share records outlive their book (2026-11-16, measured, fixed in lane C)

`ShareRecord` has a `bookId` (`types/share.ts:31`) but `deleteBook`
(`IdbStorageAdapter.ts:399-416`) leaves the record: check D's `delete-book`,
"listShareRecords (outlives its book)". Probably right — a published link still
works for others, and its key exists only in the link and this record — but
nothing says so. Design §6 D.

**Fixed in lane C** by saying so, the owner's choice (2026-11-26; DECISIONS.md):
the records stay. `deleteBook` (`idbLibrary.ts`) says why, README's work-backup
entry says it, and the Library's delete confirm adds, for a book with a
published chapter, that the chapter keeps working and stays under Settings →
Published chapters. No data change; check D's `delete-book` is unchanged.

## 20. Databases from before v7 cannot be checked (2026-11-16, by design)

The existing-DB branch never adds an index to a store that already exists, and
never creates the twelve stores it assumes (`books`, `tocNodes`, `pages`,
`blocks`, `cards`, `profiles`, `glossary`, `quranVerses`, `hadiths`,
`crawlStates`, `positions`, `settings`). Versions 1–6 predate the repository
(its first commit, `810b059`, is v7), so whether their base stores had today's
indexes is unknown. Every database from v7 on has them (the fresh branch at
`810b059` creates them as today). Check D upgrades a synthetic `v1base` with
today's indexes, and v7–v10; the owner named no device with an older database
(Phase 4 Q2). Design §6 E.

## 21. The three QUL stores share one upgrade guard (2026-11-16, measured, fixed in lane C)

`qulResources`, `qulEntries` and `qulCompilations` are created together when
`qulResources` is missing (`IdbStorageAdapter.ts:233-239`). So a database with
`qulResources` but no `qulEntries` opens and never gets `qulEntries`; and one
with `qulEntries` but no `qulResources` cannot open at all — the upgrade
throws a ConstraintError ("An object store with the specified name already
exists"), Chromium aborts the version change, `init` rejects with an
AbortError and the database stays at its old version, every row kept. Neither
database can arise from the app's own code. Check D pins both:
`harness/odd-v10-without-qulEntries`, `harness/odd-v10-without-qulResources`;
and, since the 4j follow-up, a third, `harness/odd-v10-without-qulCompilations`
(opens, never gets `qulCompilations`).
Design §6 F.

**Fixed in lane C.** Each `if-missing` store is guarded by its own name; the
`createdWith` field is gone from `STORES`. All three odd databases now open
and get the store they lack, every row kept. No `DB_VERSION` bump: no
database the app creates changes, since every one from v7 on has all three
stores. Check D's three `harness/odd-v10-without-*` scenarios are
re-recorded.

## 22. A work backup is not a snapshot (2026-11-16, by reading, fixed in lane C)

`exportWork` reads each store in its own transaction
(`IdbStorageAdapter.ts:996-1006`), so a card saved while the export runs can be
in one store's read and its sibling's not. Minor; check D cannot show a race.
Design §6 G.

**Fixed in lane C.** `exportWork` reads `books`, every `WORK_STORES` store and
`settings` in one read-only transaction (`idbBackup.ts`), so the file is one
moment's state. Settings are read inside it as `getSettings` reads them
(`SETTINGS_KEY` is now exported from `idbWork.ts` for that). Check D's
`work-backup` → `export` is unchanged: same rows, same file.

## 23. `importWork` ignores the backup's version (2026-11-16, by reading)

`WorkBundle.version` is written as `DB_VERSION` (`IdbStorageAdapter.ts:989`) and
never read by `importWork` (`:1011-1058`), so a backup from a newer app restores
the fields this one knows and drops the rest without a word. By design — block
ids are deterministic, so the rows bind wherever they land — but unstated.
Design §6 H.

## 24. Replacing a book from a Library transfer file deletes its cards and marks (2026-11-16, measured, fixed in lane C)

Found while building check D (Phase 4 step 4a). When a per-book file is
imported for a book already on the device, `ui/settings/LibraryTransfer.tsx:58-63`
asks: "Replace it with the contents of this file? Its translation cards and
marks are kept — they anchor to block IDs, which are the same either way."
They are not kept. On a yes, `importBookFile` calls
`storage.deleteBook(existing.id)` (`library/transfer.ts:248`), and `deleteBook`
purges every `BOOK_STORES` store — `marks`, `cards`, `explanationCards`,
`sharhCards` among them — and the book's reading position
(`IdbStorageAdapter.ts:399-416`); the per-book file carries none of them
(README "The transfer format"). Check D's `book-transfer` → `import-conflict`:
the snapshot "after onConflict false" has the book's mark, translation card,
explanation, sharḥ card and position; "after onConflict true" has none.

The same phase shows a second loss: a replacement that fails part way (a file
cut short) leaves **no** copy of the book, since the old one was deleted before
the new one was read and the rollback (`transfer.ts:353`) deletes the new one
(`… one block short, onConflict true`, then `getBook A` undefined). README
says "An import that fails partway rolls back to no book", which is true, but
on a replacement that means the original is gone too.

The dialog's wording has been the same since the first commit in git
(`810b059`), whose `deleteBook` already purged marks and cards. The work
survives only in a work backup or a whole-tablet file made beforehand.
**Possible data loss on the owner's tablet; left unfixed (structure-only
phase).** A fix — keep the user's work on a replacement, or say plainly that
it goes — is the owner's call, in its own change.

**Fixed in lane C**, as DECISIONS.md has it. The incoming copy is written
under staged ids (`stagedId`, `STAGING_PREFIX` in `StorageAdapter.ts`) and
becomes the book only once the whole file is in and its counts check out:
`adoptStagedBook` (`idbLibrary.ts`), one IndexedDB transaction, removes the old
text and what is derived from it and moves the staged rows to their real ids.
The marks, cards, explanation and sharḥ cards and the position are not in that
transaction. A failure before or in it removes only the staged rows. The
dialog now says the work is kept and that a file that cannot be read in full
leaves the book as it is. Rebuilding the derived index is the one step after
adoption; if it stops, the screen says the book was imported
(`BookIndexingError`), not that the import failed. Check D's `book-transfer` → `import-conflict`: "after onConflict true" keeps
the five work rows; after the cut-short replacement, `getBook A` is the book,
with its work, and no staged row remains. The costs: until it is adopted the
staged copy takes room beside the old one (and briefly more while the swap
commits); the swap is one readwrite transaction, so reads of those stores wait
for it and the progress line sits on its last message meanwhile; and an import
that never finishes leaves its staged rows (77).

## 25. A work restore's card count leaves out sharḥ cards (2026-11-16, measured, fixed in lane C)

`importWork` reports `restoredCards` as translation cards plus explanation
cards (`IdbStorageAdapter.ts:1054`); sharḥ cards are restored but not counted.
Check D's `work-backup` → `import-fresh`: `restoredCards` 3 for two translation
cards and one explanation, with the one sharḥ card restored beside them.
Cosmetic.

**Fixed in lane C.** `restoredCards` counts translation, explanation and sharḥ
cards (`idbBackup.ts`), so "Restored N card(s)" counts every card written.
Check D's `work-backup` restores now report one more card for the sharḥ card.

## 26. "Translate this entry" stores a card under the visible block's key (2026-11-16, by reading)

**Fixed in lane B** (commits "26." on `claude/lane-b-translation`; DECISIONS, "Delegated to lane B"; older cards: 53).

Found by the Phase 5 survey. The dictionary sheet's "Translate this entry"
(`ui/reader/DictionarySheet.tsx:79`) hands the entry's text (`:42`) to
`onTranslateEntry` (`ui/reader/ReaderSheets.tsx:190-203`), which anchors it
on the whole visible block: `startBlockId`/`endBlockId` the visible block,
offsets `0` and `block.text.length`, `sourceText` the entry. The cache key is
built from the anchor's ids and offsets, not its text
(`ui/reader/useTranslator.ts:233-243`), and is looked up before anything else
(`:245-251`). So translating that whole block later returns the dictionary
entry's card, and if the block was translated whole before, "Translate this
entry" returns the block's card instead of the entry's English. Either card
also sits on the visible block in the panel and the margin. And the request
itself is built from the anchor, not the text: with the entry's text as
`targetText` it sends the visible block's surrounding context, its
`blockTypes`, its `hadithNumbers` and the verses known in it
(`knownQuranRefs`) (`ui/reader/translationSteps.ts:35-43`, `:70-81`), so the
model is told the entry is that block. **Could put a wrong
translation in front of a lesson; left unfixed (structure-only phase).** Not
pinned by any check, so a fix needs no re-baseline. Phase 5 plan, Design §9 A.

## 27. The panel divider ignores `pointercancel` and has no `touch-action` (2026-11-16, by reading, fixed in lane A)

`ui/reader/usePanelControls.ts:39-56`: the divider sets `dragging` on
`pointerdown` (`ui/reader/ReaderScreen.tsx:726-729`) and the window listens for `pointermove` and
`pointerup` only. A finger drag that the browser takes over for panning ends
in `pointercancel` instead, which leaves `dragging` true and `body`
`user-select: none` until some later `pointerup` — after which the next
unrelated finger movement resizes the panel. The divider (`ReaderScreen.tsx:725-734`) has no
`touch-action`, so on a touch screen the browser is free to take the drag. And
every `pointermove` while dragging writes the whole settings row
(`updateSettings`, `app/AppContext.tsx:221-227`). Whether a finger drag resizes
the panel on the tablet at all is not known: check R's touch report (Phase 5
step 5b) shows what Chromium's emulation does, and the tablet run (M) is the
answer. **May make a feature unusable on the tablet.** Phase 5 plan, Design §9 B.

**Fixed in lane A:** the divider has `touch-none` (`touch-action: none`, on
the divider alone, so the page still pans elsewhere) and captures the pointer
on `pointerdown`; the captured events still bubble to the window listeners.
`usePanelControls` ends a drag on `pointercancel` exactly as on `pointerup`:
`dragging` off, `user-select` restored. A cancelled drag keeps the width it got
to, as a released one does. During the drag the width is the screen's own
state (`dragWidth`, shown in place of `settings.panelWidth`); `updateSettings`
runs once, when the drag ends, instead of on every `pointermove`. R judges it:
"a divider drag that ends in pointercancel" (three checks: nothing stored
during the drag; the cancel stores the width reached and restores
`user-select`; later moves leave the panel alone) and the finger drag's tail
(selection back on, a stray mouse move leaves the panel alone). On the old
code all four failed (stored during the drag, `user-select` "none", a stray
move to 300). Whether a real finger drag now resizes the panel is the tablet's
to show (plan item M3).

## 28. The sheet handle counts translations only (2026-11-16, by reading, fixed in lane A)

`ui/reader/ReaderScreen.tsx:779`: the portrait sheet's handle says
`▲ Cards (${translator.cards.length})`, while the collapsed edge tab in
landscape counts every card kind (`allCards.length`, `:763`), and the sheet,
once open, lists notes, explanations and sharḥ cards too. A reader with only
notes sees "Cards (0)" over a sheet that is not empty. Cosmetic. Phase 5 plan,
Design §9 C.

**Fixed in lane A:** the handle now counts `allCards.length`, the same memo
(translations, notes, explanations, sharḥ) that the edge tab counts and the
sheet lists. Its format is unchanged: it still shows "(0)" when there are no
cards, where the edge tab drops the count.

## 29. `busy` is one flag for every translation (2026-11-16, by reading)

**Fixed in lane B** (commit "29." on `claude/lane-b-translation`; DECISIONS, "Delegated to lane B").

`ui/reader/useTranslator.ts:100` holds one `busy`; each translation sets it
(`:269`) and clears it in its `finally` (`:337`). When two run at once — a
manual Translate during a batch, or a retranslate during either — the first to
finish clears it, and the rail's Translate and Explain
(`ui/reader/SelectionRail.tsx:128-139`, `disabled={busy}`) come back while the
other is still running. Minor. Phase 5 plan, Design §9 D.

## 30. A detached doc comment in the reader (2026-11-16, by reading, fixed in lane A)

`ui/reader/ReaderScreen.tsx:317-328` ("Track whether a selection exists…
`selectionchange` on `document`, not `pointerup`…") describes the
`selectionchange` effect at `:349-362`, but sits above the
biography-availability effect (`:332-347`), whose own comment follows it
(`:329-331`). Docs only. Phase 5 plan, Design §9 E.

**Fixed in lane A:** the comment was moved, verbatim, from above the
biography-availability effect to directly above the `selectionchange` effect
it describes. No code changed.

## 31. The reader is not keyed by book (2026-11-16, by reading, fixed in lane A)

`App.tsx:94` renders `<ReaderScreen bookId={route.bookId} />` and
`ui/share/ShareScreen.tsx:146` `<ReaderScreen bookId={…} />`, neither with a
`key`. A hash change straight from one book to another reuses the mounted
screen: `restoredRef` (`ui/reader/useReadingPosition.ts:26`) is still true, so the
restore effect returns early (`:30`) and the second book opens at the top, not
at its saved position; and `useTranslator`'s `listCards` effect
(`ui/reader/useTranslator.ts:104-106`) has no cancellation, so a slow first list
can land after the second. Only reachable by editing the URL (the Library is
always between two books). Phase 5 plan, Design §9 F.

**Fixed in lane A:** both call sites pass `key` = the book id, so a hash
change from one book to another mounts a fresh `ReaderScreen`. `restoredRef`
starts false, and the second book opens at its saved position. The first
screen's `listCards` resolves into an unmounted component, whose `setCards`
React drops, so `useTranslator.ts` (lane B's) needed no cancellation; the
same holds for `listMarks`, `listExplanationCards` and `listSharhCards`
(`useMarks.ts:25`, `useExplanations.ts:36`, `useSharh.ts:23`), which could
each have leaked the first book's list into the second. Keying
also stops a third problem, found by reading: the debounced position save
(`useReadingPosition.ts:41-51`) could write the first book's visible block
order under the second book's id. A remount resets only what going through
the Library already reset. R's "a second book opened by its URL restores its
own position" guards it: on the old code the second book opened at block 0.

## 32. A failed work export says "Preparing…" forever (2026-11-16, by reading, fixed in lane C)

`ui/settings/BackupSection.tsx:26-39`: `exportWork` sets "Preparing…" and
then awaits `storage.exportWork()` and `saveFile` with no `try`, so a failure
(a quota error, a refused download) leaves the message in place with nothing
said. Its success message counts translation cards, explanations, marks and
glossary entries, but not sharḥ cards or word glosses, which the backup does
carry (`WorkBundle`, `platform/storage/StorageAdapter.ts:48-60`) — like the
restore's count (FOUND_ISSUES 25). Phase 5 plan, Design §9 G.

**Fixed in lane C.** Making the file is in a `try`: a failure says "Export
failed, so no backup was made" and why; each route after it (save, proxy,
share sheet) has its own `try` and message ("Could not save the file: …").
Its message counts every kind of card and note the file carries, commentary
cards, word glosses and compiled verse views included (`describeWorkBundle`,
`library/workBackup.ts`).

## 33. When Meaning is offered (2026-11-16, by reading)

**Fixed in lane B** (commit "33." on `claude/lane-b-translation`, per DECISIONS 33).

`ui/reader/ReaderSheets.tsx:131`: the rail gets `meaningAvailable={navigator.onLine ||
secrets.getProviderKey(GLOSS_PROVIDER_ID) !== ''}`. Offline with a key, Meaning
is offered and fails unless the word is cached; offline without a key it is
disabled, though a cached gloss would work with neither:
`translation/gloss.ts:97-100` returns the cache before checking the network
(`:102-106`) or the key (`:108-110`). May be intended; unstated. Phase 5 plan, Design §9 H.

## 34. Anchored panels re-register their outside tap on every reader render (2026-11-16, by reading, fixed in lane A)

The reader passes inline `onClose` arrows to its sheets
(`ui/reader/ReaderSheets.tsx:177`, `:186`, `:256`, `:287`), new on every
render. `AnchoredPanel`'s effect depends on `onClose`
(`ui/reader/AnchoredPanel.tsx:131`), so each render removes its document
`pointerdown` listener and adds it back a tick later (`setTimeout(…, 0)`,
`:122`). The screen renders on each change of the top block while scrolling, so
with a sheet open a tap landing in that tick is not seen as an outside tap.
Minor. Phase 5 keeps it exactly (its plan, Design §6.4). Phase 5 plan, Design
§9 I.

**Fixed in lane A:** `AnchoredPanel` holds the latest `onClose` in a ref,
updated in a layout effect declared before the others, and its effects and
`reposition` call `onCloseRef.current()` instead of listing `onClose`.
`reposition` now depends on `[anchor, asSheet]` and the listener effect on
`[anchor, reposition]`, so neither the document listeners nor 37's size
observer are re-registered by a reader render. The call sites in
`ReaderSheets.tsx` keep their inline arrows. None of the six users
(`ShareChapter`, `QuranSheet`, `BiographySheet`, `HadithSheet`,
`CardPopover`, `DictionarySheet`) has an effect on `onClose`; they pass it on
or call it from a handler. The plan's Design §6.4 text records Phase 5 as it
was approved and is left as it is. R's "an open popover keeps its outside-tap
listener while the page scrolls" guards it: on the old code, eight 35 px
scrolls (top block 11 → 12) added the pointerdown listener 4 times. It also
requires the popover's own registration on opening, and then taps the text
outside the popover and expects it to close (the first outside tap in R or S).

## 35. Offline translation reads every ḥadīth's cache row, one at a time (2026-11-16, by reading)

**Fixed in lane B** (commits "35." on `claude/lane-b-translation`; DECISIONS, "Delegated to lane B").

`ui/reader/useTranslator.ts:126-132`: before each on-device translation, the
loop awaits `storage.getHadith` for every ḥadīth entity in the book, one read
after another, whatever the selection covers. On a large collection that is
thousands of sequential reads per translation. Performance. Phase 5 plan,
Design §9 J.

## 36. `digDeeper` is unreachable (2026-11-16, by reading)

**Fixed in lane B** (commits "36." on `claude/lane-b-translation`, per DECISIONS 36).

`TranslateRequest.digDeeper` (`ui/reader/useTranslator.ts:38`), its default
(`:211`), its two uses (`ui/reader/translationSteps.ts:129`, `:82`) and
`retranslate`'s option (`useTranslator.ts:359-365`) have no caller left in `src/`: the card's "Dig deeper" button was
replaced by Explain (`ui/reader/TranslationCardView.tsx:229-232`). A dead
option, kept by Phase 5. Phase 5 plan, Design §9 K.

## 37. An anchored popover is not re-placed when its content grows (2026-11-16, measured, fixed in lane A)

Found while baselining Phase 5 step 5a's U captures. `AnchoredPanel`
(`ui/reader/AnchoredPanel.tsx:59-95`) places a popover in `reposition`, a
`useCallback` on `[anchor, asSheet, onClose]` run by a layout effect, and
again on a window scroll or resize — never when its own content changes. It
measures the panel's height at that moment (`panelRef.current?.offsetHeight`,
280 only if the panel is not mounted — in the layout effect it is, so the height used is that of its short loading state) to choose above or below the anchor. A sheet whose
lookups fill in after it mounts (the ḥadīth sheet: dorar, sunnah.com, the
commentaries) keeps the place chosen for its short loading state. In check U's
landscape `reader-hadith` the popover came out at `top: 12px` on most runs and
at `top: 275.844px` on one: about 486 px tall, it ran off the bottom of the
600 px screen, with "Show dorar diagnostics" out of reach until the reader
scrolled. Whether it is re-placed after its content arrives depends on the
reader rendering again: every sheet's `onClose` is an inline arrow
(`ui/reader/ReaderSheets.tsx:177`, `:186`, `:256`, `:287`), so a reader
render makes a new `reposition` and re-runs the layout effect (the mechanism of
FOUND_ISSUES 34). It is right today only by that accident; a Phase 5 part that
rendered less often than the screen would change when — or whether — the
popover is re-placed. Check U now captures every sheet after a resize event so
its pixels do not depend on the race. On the tablet in landscape a ḥadīth sheet
can open partly off screen. Left unfixed (structure-only phase).

**Fixed in lane A:** `AnchoredPanel` observes its own panel with a
`ResizeObserver` and runs `reposition` whenever the panel's size changes,
disconnecting in the effect's cleanup; the scroll and resize listeners stay.
Placing moves only `top` and `left` (the width is fixed, the height is the
content's), so the observer does not answer its own placement. A sheet
(`asSheet`) is never placed, so it is not observed. R's "a popover is placed
again when its content grows" guards it: the bundled translation is held back
2.5 s, so the Qurʾān popover opens in its loading state below a verse low on
the screen with no reader render after. On the old code it stayed at top 433
as it grew from 138 to 297 px, ending at 730 on a 600 px screen. U's resize
step before each dialog capture stays. R's older "a popover follows its anchor
as the page scrolls" had measured that same stale placement (330 → 270, the
grown popover's bottom at 627); with the fix it raced the translation's arrival
(one run 12 → 270, see 47), so its setup now puts the verse at 120 px and waits
for the popover's content before measuring. Its assertion is unchanged.

## 38. The Qurʾān sheet's verse uses the device's font, not the bundled one (2026-11-16, measured in the container, fixed in lane A)

`ArabicVerse` (`ui/reader/QuranTabs.tsx:23-34`) sets the class `arabic`,
which gives leading and font features but no font family
(`src/index.css:106-112`), so the verse inherits the body's
`ui-sans-serif, system-ui, …` stack. The reader's blocks
(`BlockRow.tsx:127`) and the dictionary sheet (`DictionarySheet.tsx:181`)
set the bundled reader font inline, and `index.css:3-5` says the fonts are
bundled so the app does not depend on the device. In this container the
verse's Uthmani marks (ٱ and the small high signs) draw as empty boxes in
check U's Qurʾān sheet captures; whether the tablet's system Arabic font
covers them is unconfirmed. Found by Phase 5 step 5a's captures; left
unfixed (structure-only phase). Check U's Qurʾān PNGs depend on the
container's fonts, which is stable here.

**Fixed in lane A:** `ArabicVerse` sets `fontFamily` from
`settings.fontFamily` with Amiri behind it, the same stack as `BlockRow` and
`DictionarySheet`, so it follows the reader-font setting. Measured with
Chromium's `CSS.getPlatformFontsForNode`: Amiri and Scheherazade New each draw
all 68 distinct non-ASCII characters of `public/quran/uthmani.json` (ٱ, the
small high signs U+06D6–06ED, U+08F0–08F2 included) with no fallback; the old
system stack fell back to DejaVu Sans and FreeSerif. U's Qurʾān captures no
longer depend on the container's fonts for the Arabic (their English and
labels still do).

## 39. The read-mark ↓ does not move past a mark it has just centred (2026-11-17, measured, fixed in lane A)

Found while building check R's read-mark scenario (Phase 5 step 5b).
`ReadMarkNav` (`ui/reader/ReaderHeader.tsx:129-164`) picks "next" as the
first read mark after `currentOrder` (`:139`), which is the order of the
block at the **top** of the screen (`visibleBlock`, `:97`; `topIndex` in
`ui/reader/BlockList.tsx:289-298`). Its jump **centres** the mark
(`scrollToOrder(order, 'center')`, `:98`). A centred mark is below the top
block unless it is tall enough to reach behind the header, so the next ↓
finds the same mark and the page does not move. Measured in R, both
profiles: with read marks on blocks 400, 450 and 500, ↑ from block 450
centred and then ↓ leaves block 450 at the middle of the screen instead of
bringing 500 (R prints this as a report line every run, judged by nothing).
↑ is not affected: "previous" is before the top block, so a centred mark is
skipped correctly. By the same reading, ↓ from the top of the book reaches the
first mark and a second ↓ stays on it, so in a session ↓ never gets past the
first mark below the top of the screen. **May make the session navigation
look broken on the tablet.** Left unfixed (structure-only phase); R's judged
checks (↓ once from the top, ↑ twice from past the marks) do not depend on
it, so a fix changes only the report line.

**Fixed in lane A:** `BlockList` also reports the block at the middle of the
area below the header (`onMiddleBlockChange`), the point a centred jump puts
its block on since 40, and `ReadMarkNav` counts "previous" and "next" from it
(`ReaderHeader.tsx`), falling back to the top block only before it is known.
The mark just centred is then neither, so ↓ moves on from it, and ↑ still
skips it (strict `<`). A mark already on screen above the middle now counts as
behind: from the very top of the book, ↓ goes to the first mark below the
middle of the first screen, and one above it is behind (↑) and is
already on screen; see 52. R judges it:
"↓ ↓ ↓ from the top visits the read marks in order" in both layouts (on the
old code 400, 400, 400 and ↓ still on), and the `readMarkDown` report line now
reads `atMiddle` 500.

## 40. A centred jump lands one header height low, and `settleOn` retries it eight times (2026-11-17, measured, fixed in lane A)

Found while building check R's 5b scenarios. The virtualizer has
`scrollPaddingStart: topInset` (`ui/reader/BlockList.tsx:243`); for
`align: 'center'` TanStack Virtual subtracts the padding and then centres in
the whole viewport (`getOffsetForIndex`/`getOffsetForAlignment` in
`@tanstack/virtual-core`), so the item's middle lands at
`innerHeight / 2 + topInset`. `settleOn` (`ui/reader/blockLayout.ts:74-99`) tests a
centred landing against `innerHeight / 2` (`:93`), finds it `topInset` off
(51 px in landscape, 93 px in portrait — the header's height), more than its
4 px, and calls `scrollToIndex` again, which lands in the same place, until
`attempts >= 8` (`:88`). Measured in R: a card tap brings block 1000 to
295–405 px on a 600 px screen (middle 350 = 300 + 51 − 1), and every read-mark
jump is 51 or 93 px below the screen's middle. So every centred jump (a search
result, a card tap, the read-mark ↑ ↓) runs all eight passes over sixteen
frames, and its target sits half a header below the middle of the visible
area (about 25 px in landscape, 46 px in portrait). Cosmetic and a little
wasted work; left unfixed (structure-only phase). R's search and card checks
use a tolerance and its read-mark checks judge which block is at the middle
of the visible area, so a fix needs no re-baseline.

**Fixed in lane A:** `settleOn` (`ui/reader/blockLayout.ts`) computes a
centred landing itself: the block's top at
`topInset + (innerHeight - topInset - height) / 2`, so its middle is at the
middle of the area below the header, or at `topInset`, as a `start` jump, for
a block taller than that area. (TanStack's centring had put such a block's top
under the header, at `topInset + (innerHeight - height) / 2`: about 17 px under
it for block 1100's 633 px on a 600 px screen, only its text reaching the
header's edge.)
The first pass aims from the virtualizer's held heights through
`scrollToOffset` (`scrollToIndex` would have its reconciling pass re-aim at
TanStack's own centre); later passes correct from where the block actually
is, since a held height can still be an estimate. Its test uses the same
place. A centred landing found on target is looked at once more two frames
later, because a block still drawn at its content-visibility placeholder can
have grown to its real height by the next check (block 1100, in the column the
search panel narrows, measured 196 px at one check and 633 px at the next).
`start` jumps are unchanged. R's "a centred jump lands at the middle below the
header" guards it in both layouts: on the old code
the block's middle was 24 and 46 px low and the jump made 8 and 10 jump
writes; now 0–1 px, and 2 and 4. Portrait takes three passes, not two: its
taller visible area brings more estimated blocks above the target into view
and moves it once more.

## 41. A failed card is served from the translation cache (2026-11-17, measured)

**Fixed in lane B** (commit "41." on `claude/lane-b-translation`, per DECISIONS 41).

Found while building check P (Phase 5 step 5c). A failed translation is
stored like a finished one: the failed card (`ui/reader/translationSteps.ts:142-148`)
keeps the `cacheKey` the loading card was given (`:127`) and is written with
`putCard` (`ui/reader/useTranslator.ts:332`). The cache read before every
translation (`useTranslator.ts:245-250`) returns any
card under that key without looking at its `status`, and
`getCardByCacheKey` (`platform/storage/idbWork.ts:64-69`) does not filter
either. So selecting the same passage again and tapping Translate returns the
failure, with no request; Translate all… does the same for each block of its
range (`ui/reader/useBatchTranslate.ts:85-98`), counting the cached failure
as "did not complete" — the proposal bar's "Blocks already translated are
served from the cache" holds for failures too. A transient failure (`network`,
`rate-limit`, a 500) therefore sticks until the card's own Retry or
Retranslate, which pass `force`. Measured in P: `error-cached` (the HTTP 400
block selected again: no request, the same failed card) and `batch-again`
(the batch re-run: no request, "Finished — 2 of 3 blocks translated, 1 did not
complete."). **A tablet user who retries by translating the passage again sees
the same error indefinitely.** Left unfixed (structure-only phase); a fix
changes those two scenarios of P.

## 42. Retranslate deletes the card before the key check refuses (2026-11-17, measured)

**Fixed in lane B** (commits "42." on `claude/lane-b-translation`, per DECISIONS 42).

Found while building check P. `retranslate` (`ui/reader/useTranslator.ts:356-372`)
deletes the card from storage and from the list first (`:361-362`) and then
calls `translate`, whose key check returns `null` with a notice when the
chosen provider has no key (`:223-230`). So "Retranslate ▾ → a provider
whose key is not set" removes the card and translates nothing. For a Claude
card that throws away a paid response, against README.md:501 ("A paid
response is never discarded"). Measured in P, `retranslate-no-key`: the verse
block's Gemini card, Retranslate ▾ → a Claude model with no Claude key — the
cards store goes from 7 rows to 6 and the notice "No Claude API key is set.
Add one in Settings before translating." shows. Left unfixed; a fix changes
that scenario of P.

## 43. A Gemini card says "web search" though Gemini searches nothing (2026-11-17, by reading, recorded by P)

**Fixed in lane B** (commit "43." on `claude/lane-b-translation`; DECISIONS, "Delegated to lane B").

Found in the `torjuman-llm` agent's read of check P. The card's
`usedExternalLookup` is set from the profile (`digDeeper ||
activeProfile.allowExternalLookup`, `ui/reader/translationSteps.ts:129`)
whatever the provider, and the card's header shows "· web search" whenever it
is true (`ui/reader/TranslationCardView.tsx:313-315`). Only
`AnthropicProvider` reads `request.allowExternalLookup` (it runs a research
pass with the web-search tool, `translation/providers/AnthropicProvider.ts:86`);
`GeminiProvider` never does, so a Gemini card from a profile with external
lookup allowed claims a search that did not happen. P's `external-lookup`
scenario records exactly that (the request is the plain one, the card says
web search). Related, by reading: `SessionStats.cacheWriteTokens` is summed
(`ui/reader/useTranslator.ts:91`) and read nowhere in `src/ui` (the session line shows
cache reads only, `ui/reader/CardPanel.tsx:371-375`). Left unfixed.

## 44. The selection comment still names the bottom bar (2026-11-17, by reading, fixed in lane A2)

`ui/reader/ReaderScreen.tsx:338` ("Track whether a selection exists, so the
bottom bar can show.") names the bottom bar of Amendment 10. README "Selection
actions are a left rail" records that the bar was replaced by `SelectionRail`,
a vertical rail on the left. The debounce paragraph's last sentence ("Nothing
is resolved or stored — only whether a selection exists and whether it is one
word.") is out of date too: `peekSelection` (`ui/reader/selection.ts:172-177`)
also stores `shortSelection` and `centerY`. A fix corrects both sentences. The
rest of the comment (why `selectionchange` and not `pointerup`, why debounced)
still holds. Found while moving the comment for 30; the second sentence by the
review of 30. Docs only. Left unfixed.

**Fixed in lane A2:** the comment's first line names the selection rail, and
the debounce paragraph's last sentence lists everything `peekSelection` keeps
(whether a selection exists, one word, short enough for a name, its text, its
vertical centre). The rest of the comment is unchanged. No code changed.

## 45. A batch translation keeps running, unseen, after the reader closes (2026-11-17, by reading)

**Fixed in lane B2** (commit "45." on `claude/lane-b2-translation`; DECISIONS, lane B2: leaving the reader stops the batch).

`ui/reader/useBatchTranslate.ts:82-110` runs its loop to the end whatever
happens to the screen that started it. Leaving the reader (through the
Library, or by editing the URL to another book) unmounts the bar that shows
its progress and holds its Stop, but not the loop: it goes on translating
and saving cards for the first book, and it holds `beginActivity` until it
ends, so the PWA's update prompt waits for it. Before lane A's fix for 31,
editing the URL kept the reader mounted, so the bar stayed visible (in the
wrong book); the Library path has always behaved this way. Found by the
review of lane A's 31. Left unfixed.

## 46. A Similar āyah's high marks touch the label above it (2026-11-17, measured in the container, fixed in lane A2)

Once the verse draws in the reader font (38), a stacked high mark on the
first line of a `RelatedAyahView` (`ui/reader/QuranTabs.tsx`) reaches into its
label line ("… words · N% coverage", `mb-1` above an `ArabicVerse` at 17 px
with line height 2.1). In U's `reader-quran-similar` at 960×600, the pause
mark ۗ (U+06D7) over 42:53's ٱلۡأَرۡضِ overlaps the "c" of "coverage", and 34:1's
ۚ (U+06DA, after ٱلۡأٓخِرَةِ) touches the bottom of "53%". Overlap, not clipping: nothing is cut off. The
Translation tab's single verse has the tab bar's padding above it and is
clear. Before 38 these marks drew as empty boxes inside the line, so the collision
was hidden. Cosmetic. Left unfixed.

**Fixed in lane A2:** the label above a Similar āyah has `mb-3` (12 px) in
place of `mb-1` (4 px), which clears the stacked marks; a comment beside it
says why. U's `reader-quran-similar` at both sizes is the only capture whose
DOM or screenshot changes (the label's class, and the verses 8 px lower);
compared before and after on the owner's PC, where both marks touched the
label before and are clear after. Its baseline is re-recorded in lane A2's
last commit, after main is merged in.

## 47. A popover that fits neither below nor above covers its anchor (2026-11-17, measured, fixed in lane A2)

`AnchoredPanel`'s `reposition` (`ui/reader/AnchoredPanel.tsx`) puts the
popover below its anchor if it fits, and otherwise at
`Math.max(MARGIN, rect.top - 8 - panelHeight)`: when it fits on neither side,
that clamps it to the top of the screen, over the anchored text. In R's
landscape run, the Qurʾān popover (297 px) over a verse whose top was near
277 px sat at top 12 to 309, covering the verse; a 60 px scroll then let it fit
below and it jumped to 270. Found while fixing 37, which made the popover
measure its real height (before, it placed itself at its 138 px loading height
and ran off the bottom instead). The placement rule itself is unchanged by
37. A product choice (cover the anchor, run off the screen, or shrink the
panel to the larger side). Left unfixed.

**Fixed in lane A2, by the owner's decision (DECISIONS.md, 2026-11-26:
"larger side, scroll"):** `reposition` measures the popover's natural height
(header, footer, and the body's `scrollHeight` up to the 60vh its CSS
allows) and puts it below the anchor if it fits, above if it fits there, and
otherwise on the side with more room, with `maxHeight` capped to that room;
the body has `min-h-0`, so it shrinks and scrolls. It never covers the
anchor. The README's popover paragraph says so. R's new scenario "a popover
that fits on neither side of its anchor" (landscape; portrait shows sheets)
puts the verse at the middle of the screen with requests other than the
app's own blocked, so the bundled translation is shown and stays: on the old
code the popover sat at 12–286 over the verse at 270–315; with the fix it
sits at 323–588 below it, its body 175 px of 184 and scrolling.

The review of that fix found that, read literally, the rule left a popover
a few pixels tall beside an anchor nearly as tall as the screen (a long
ḥadīth in landscape). On the owner's follow-up decision (DECISIONS.md, the
same day), where the larger side cannot show half of the popover's
content (after its header and footer), the content opens as the bottom
sheet instead, and stays a sheet while it is
open. The placement now also observes the content inside the body: a
popover capped while its content was still loading did not change size as
the content grew, so nothing placed it again. The body's 60vh is read from
its computed style, as on Android vh and innerHeight differ. R's new
scenario "a popover with too little room on either side opens as the
sheet" makes the window 960×340 (the panel still beside the text) and
centres the verse: before this follow-up the popover was capped beside it;
now it opens as the sheet. In U at 960×600, measured on the final code
(the threshold on the content): `reader-hadith`, six of the seven
`reader-hadith-sharh-*` states and `reader-quran` now open as the sheet;
`reader-hadith-sharh-short-too-short` stays a popover, capped to 258 px, with
the content wrapper, and is now U's only landscape popover capture (R still
covers placement). Those captures are re-baselined in lane A2's U commit,
whose message describes an earlier threshold's result; this is the
correct one. Their screenshot hashes are left as recorded (every PNG
differs on the owner's PC) and need re-recording where PNGs are stable.

## 48. The margin menu re-registers its outside tap on every reader render (2026-11-17, by reading, fixed in lane A2)

The pattern of 34, in `ui/reader/MarginMenu.tsx:29-43`: its effect depends on
`[onClose]`, which `ui/reader/ReaderSheets.tsx:241` passes as an inline arrow
(`() => setMarginMenu(null)`), new on every reader render; the effect adds its
document `pointerdown` listener after a `setTimeout(…, 0)` and removes it in
its cleanup. So with the margin menu open, each reader render takes the
listener away and adds it back a tick later, and a tap in that tick is not
seen as an outside tap. MarginMenu is not `AnchoredPanel`, so 34's fix does not
reach it. Found by the review of 34. Minor. Left unfixed.

**Fixed in lane A2:** `MarginMenu` reads the latest `onClose` through a ref
updated in a layout effect, as `AnchoredPanel` does since 34, and its
listeners' effect has no dependencies: the outside-tap and Escape listeners
are added once, when the menu opens, and removed when it closes. R's new
scenario "the margin menu keeps its outside-tap listener while the reader
renders" opens the menu with a finger's long press (CDP touch events), scrolls
the page in eight small steps, and counts the document's pointerdown
registrations: on the old code 4 while scrolling, with the fix 0; a tap
outside it then closes it.

## 49. An open popover is not re-placed if its anchor moves without a scroll (2026-11-17, by reading, fixed in lane A2)

Since 34, `AnchoredPanel` places an open popover again only on a scroll, a
window resize, a change of its own size (37), or a new anchor or sheet mode —
no longer as a side effect of every reader render, which re-created
`reposition` and re-ran its layout effect. The one case none of these covers
is the anchor moving because layout above it changes inside the viewport with
no scroll and no change in the panel's size (a block above it growing or
shrinking, say). No concrete trigger was found: the virtualizer's own
corrections move the page by scrolling, which is seen. A possibility, not a
measured bug. Found by the review of 34. Left unfixed.

**Fixed in lane A2:** while a popover is open, `AnchoredPanel` reads its
anchor's rectangle once a frame and places the popover again when the
rectangle has moved; nothing else reports an element's position changing.
The loop runs only while a popover (not a sheet) is open, and places it only
on a change, so the size observer of 37 is not set off in a loop. Now
measured, not only read: R's new scenario "an open popover follows its anchor
when layout moves it without a scroll" opens the verse's popover, then gives
the verse's block 40 px of padding above its text by hand (the verse moves
down, the page does not scroll). On the old code, in a trial run with the
verse at 200 px, the popover stayed at top 245 over the moved verse (now
232–277) until a scroll event placed it at 285; with the fix, and the verse
at the scenario's 150 px, it moves from 203 to 243 at once, where a scroll
event also puts it.

## 50. The divider's handlers ignore `pointerId` (2026-11-17, by reading, fixed in lane A2)

`ui/reader/usePanelControls.ts`: while the divider is dragged, any
pointer's `pointermove` resizes the panel and any pointer's `pointerup` or
`pointercancel` ends the drag, so a second finger landing elsewhere during a
drag moves or ends it. Pre-existing; found by the review of lane A's 27.
Left unfixed.

**Fixed in lane A2:** the drag belongs to the pointer that started it.
`usePanelControls` keeps that pointer's `pointerId` (in place of the
`dragging` flag) and its window listeners ignore every other pointer's
`pointermove`, `pointerup` and `pointercancel`; the divider's
`onPointerDown` calls the hook's `beginDrag`, which refuses a second pointer
while a drag is under way, so it does not take the drag over or capture.
R's new scenario "a second pointer during a divider drag" dispatches another
pointer's pointerdown on the divider, pointermove far to the left and
pointerup in the middle of a mouse drag: on the old code the move resized
the panel back to 432 px and the pointerup ended the drag (the mouse's
later moves did nothing); with the fix the panel stays at 375 px, the drag
goes on to 335 px, and that width is stored on release.

## 51. Leaving the reader mid-drag leaves the page unselectable (2026-11-17, by reading, fixed in lane A2)

The divider's `onPointerDown` sets `body` `user-select: none`, and only the
drag's `pointerup` or `pointercancel` restores it; the window listeners'
effect (`ui/reader/usePanelControls.ts`) removes the listeners on unmount but
does not restore `user-select`. A navigation away while a drag is under way
leaves text unselectable on the next screen until a reload. Since lane A's 27
such an unmount also loses the width reached (it is stored on release).
Pre-existing; found by the review of lane A's 27. Left unfixed.

**Fixed in lane A2:** `usePanelControls` ends a drag still under way when the
reader unmounts, as a pointercancel does: `user-select` back on, and the width
reached stored (the settings live above the reader, so the write is safe
after it). The unmount effect has no dependencies and reads the latest
`updateSettings` through a ref, so a change of `updateSettings` mid-drag
does not end the drag. R's new scenario "leaving the reader in the middle of
a divider drag" changes the hash to the Library with the mouse button still
down: on the old code `user-select` stayed "none" and no width was stored;
with the fix it is "" and the 355 px reached is stored.

## 52. A read-mark arrow does nothing for a mark that cannot reach the middle (2026-11-17, by reading, fixed in lane A2)

`ReadMarkNav` (`ui/reader/ReaderHeader.tsx`) counts "previous" and "next" from
the block at the middle of the area below the header (39) and centres the mark
it jumps to. A mark in the first half-screen of the book cannot be centred:
the jump is clamped at the top of the page and nothing moves, so the middle
block stays after it and ↑ keeps offering the same mark, a tap that does
nothing; the same with ↓ for a mark in the last half-screen. The mark is on
screen all along. Before 39 the same happened from the top block (↓ to a mark
near the top of the book stayed on it). Whether such a mark should count as
reached, or the arrow be off, is a product choice. Found while fixing 39.
Minor. Left unfixed.

**Fixed in lane A2, by the owner's decision (DECISIONS.md, 2026-11-26:
"count as reached"):** a read mark whose block is wholly on screen below the
header counts as reached, and `ReadMarkNav` passes over it: ↑ and ↓ go on to
the next mark not on screen, or are off if there is none. `BlockList`
reports the first and last blocks wholly in view (`onWhollyInViewChange`).
Wholly, not merely showing, so a mark whose block shows only a sliver at an
edge is still offered. R's new scenario "read marks near the ends of the
book count as reached" seeds marks at blocks 1 and 1499: at the top ↓ goes
past block 1 to 400 and ↑ is off; ↑ from 400 brings block 1 back and is then
off; past the middle marks ↓ goes to 1499 and is then off. On the old code
the portrait run failed all three (↑ stayed on at the top and after the jump
to block 1, ↓ stayed on after the jump to 1499); in landscape the old code
passed, because at the top of the book at 960×600 block 1 is itself the
block at the middle, so it was never offered.

The review of that fix found that in portrait it counted a block under the
cards handle or the open cards sheet (sticky at the bottom of the screen) as
on screen, measuring to the bottom of the window, so ↓ passed over a mark the
reader could not see. `ReaderScreen` now measures that bar, and `BlockList`
leaves it out of "wholly in view" (`bottomInset`) and of nothing else. R's
portrait scenario "a read mark under the open cards sheet is not on screen"
opens the sheet and puts block 400 under it, below the middle: the first
version's ↓ went to 450, the fix's to 400.

Lane B's entries were numbered 44–64 on its branch; on the owner's word
(2026-11-18) they were renumbered 53–73, after lane A's 44–52, so the two
lanes can merge. Each old number is the new one less 9. Commit subjects
keep the old numbers: "52." is 61, "59." is 68, and the fix to 72 went in
as "52.". An issue's number in a lane B commit subject from 44 up is the
old one.

## 53. Dictionary-entry cards made before the fix to 26 keep the block's key (2026-11-17, by reading)

**Fixed in lane B2** (commit "53." on `claude/lane-b2-translation`; DECISIONS, lane B2: recognised on use).

Found by the review of lane B. A "Translate this entry" card stored before
FOUND_ISSUES 26 was fixed has no `standalone` flag and holds the visible
block's cache key, so a later Translate of that whole block, or Translate
all over it, still returns the entry's card. Nothing migrates such cards.
Retranslating such a card brings the old bug back each time: with no flag it
is treated as a block selection, so the request carries the visible block's
context, types, ḥadīth numbers and verses with the entry's text, and the new
card is stored under the block's key again. Left unfixed; a fix would need a
way to tell an old entry card from a block card (its `sourceText` differs
from the block's text).

## 54. Explain loses its research notes when the stream fails mid-reply (2026-11-17, by reading)

**Fixed in lane B2** (commit "54." on `claude/lane-b2-translation`; the lane B2 work order).

Found by the review of lane B. FOUND_ISSUES 15.2 was fixed for translate
(`withRaw` in `providers/AnthropicProvider.ts`); `translation/explain.ts`
still throws the mapped error without the notes written so far. Its scope
named translate only. Left unfixed.

## 55. A failure after a paid reply in translate keeps no raw text (2026-11-17, by reading)

**Fixed in lane B2** (commit "55." on `claude/lane-b2-translation`; the lane B2 work order).

Found by the review of lane B. In `ui/reader/useTranslator.ts`, if
`enrichSegments` or `storage.putCard(finished)` throws after the provider has
returned, the error is not a `TranslationError`, so `failedCard` sets no
`rawResponse` and the paid reply is not kept on the failed card. Left
unfixed.

## 56. README still names the per-card "dig deeper" toggle (2026-11-17, by reading; fixed in fix batch 4, 2026-12-02)

Found by the review of lane B: README.md ~1108 says "beyond the per-card 'dig
deeper' toggle", stale since Explain replaced it (FOUND_ISSUES 36). The name
also survives for the Claude research pass, which still exists (reached only
through a profile's `allowExternalLookup`): README.md ~483 ("Dig deeper runs
as two passes"), the comment in `translation/providers/AnthropicProvider.ts`
(`translate`), `translation/models.ts` ("(dig deeper, Explain)"), and check Q's `anthropic.translate.dig-deeper*` scenario ids
(which should keep their names; renaming means a re-record for no behaviour
change). Lane D material. Left unfixed.

**Fixed (fix batch 4, 2026-12-02).** Checked first whether it was already
gone: it was not. README's "What is deliberately not built" still said
"beyond the per-card 'dig deeper' toggle", and README's "Dig deeper runs as
two passes", `AnthropicProvider.translate`'s comment and `models.ts`'s
`costOf` comment still used the name. The non-goal now reads "beyond a
profile's external lookup and Sources and Explain"; the other three call it
translation with external lookup, whose first pass is the research pass
(`research()`), and say what reaches it (a profile with "Allow external
lookup on every request"). README's "Dig deeper used to re-translate…" at
the head of *Sources and Explain* is history and stays. Check Q's
`anthropic.translate.dig-deeper*` ids keep their names, as this entry
asked; the provider's comment says why.

## 57. Consequences of 41 and 42 as decided (2026-11-17, by reading)

**Fixed in lane B2** (commit "57." on `claude/lane-b2-translation`; DECISIONS, lane B2: all three change).

Found by the review of lane B, for the owner to know; each follows from
DECISIONS 41 and 42, none is a defect of the fix:

1. A passage that keeps failing gains one more failed card per attempt, and
   a later success leaves the failed cards beside it. Translate all the same.
2. If retranslating card A fails as F, and Retry on F then succeeds as B, A
   is not replaced (B replaces F): two complete cards for one range.
3. Two retranslations of one card started while the first is in flight both
   survive.

## 58. The Claude key check passes on a server error (2026-11-17, by reading)

**Fixed in lane B2** (commit "58." on `claude/lane-b2-translation`; the lane B2 work order).

Found by the review of lane B. `AnthropicProvider.validateKey` still returns
`true` for any 5xx (500, 529 overloaded) through the branch whose comment
says a rate limit or a 400 still proves the key authenticated, which does
not obviously hold for a server error. Check Q has no
`anthropic.validateKey.500` scenario. Outside 12 as decided. Left unfixed.

## 59. Two error messages repeat themselves (2026-11-17, by reading)

**Fixed in lane B2** (commit "59." on `claude/lane-b2-translation`; the lane B2 work order).

Found by the review of lane B. Cosmetic: the key screens read "Could not
reach Claude: Could not reach api.anthropic.com. …" (the screen's prefix
plus the mapped message; Gemini reads the same way), and an Anthropic 500 in
Explain, gloss and compile reads "Anthropic API error 500: 500 {…}" (the
status in the prefix and again in the SDK's message). Left unfixed.

## 60. `useSharh` keeps one busy flag (2026-11-17, by reading)

**Fixed in lane B2** (commit "60." on `claude/lane-b2-translation`; the lane B2 work order).

Found by the review of lane B. `ui/reader/useSharh.ts` has the single-flag
pattern FOUND_ISSUES 29 fixed in `useTranslator`; its busy bar is in
`CommentaryBars.tsx`. If two sharḥ lookups can run at once, the first to
finish hides the bar (inferred, not checked). Left unfixed.

## 61. On device, a marked name in the selection is treated as a ḥadīth (2026-11-17, by reading)

**Fixed in lane B** (commit "52." (lane B's old number for 61) on `claude/lane-b-translation`; DECISIONS, "Delegated to lane B"; checked by V).

Found by the review of lane B. `translation/offline/segmentSelection.ts`
`pushEntity` emits every entity that is not a verse as a `hadith` segment,
and the reader passes it every entity, `narrator` and `person` included. So
on the on-device path a marked name inside the selection is cut out of the
prose sent to the model and shown as an untranslated "ḥadīth" with the
no-offline-source note; a narrator inside a ḥadīth also overlaps the ḥadīth
piece, and `cursor = max(...)` does not drop the overlap, so that text
appears twice. Left unfixed.

Since the fix, a verse quoted inside a ḥadīth is read in the ḥadīth's Arabic
and no longer gets a segment of its own, so its bundled English and
reference no longer show (before, they showed as a duplicate after the
ḥadīth). Where a clipped piece is emitted, `pushEntity` still substitutes
the whole `textUthmani` or verified Arabic, so in that edge case the overlap
can still show twice. Offline cards made before the fix keep their old
segments until retranslated.

## 62. The online signal is never corrected by request outcomes (2026-11-17, by reading)

**Fixed in lane B2** (commit "62." on `claude/lane-b2-translation`; DECISIONS, lane B2: wired to request outcomes).

Found by the review of lane B. `app/useOnline.ts` exports
`reportNetworkFailure` and `reportNetworkSuccess`, and its header says the
signal is "corrected by real request outcomes", but nothing in `src/` calls
either, so `useOnline()` is a reactive `navigator.onLine`. Related, since
FOUND_ISSUES 33: `glossWord`'s "No API key is set" branch is now reachable
only if the key is removed while the rail is open; it stays as a guard.
Left unfixed.

Since the fix (lane B2), by the review of the lane: only the reader's cloud
translations report, as the owner decided. An assumption of offline is
cleared by a cloud translation that gets any response, the browser's
`online` event (reliable since 97, fixed with this one), or a reload. Until
then the catalog's Import and the on-device model's download stay disabled
and offer no way back of their own, and an on-device profile's Translate
reports nothing: a cloud Translate in the reader is the way back.

## 63. The structuring pass keeps less raw text than it could (2026-11-17, by reading)

**Fixed in lane B2** (commit "63." on `claude/lane-b2-translation`; the lane B2 work order).

Found by the review of lane B, beside 15.2. In
`translation/providers/AnthropicProvider.ts` `structure`:

1. A first attempt cut off at `max_tokens` has its streamed tool JSON
   (`partial`, paid) reset before the retry; if the retry fails, raw holds
   only the second attempt's.
2. Only tool `inputJson` deltas are collected while streaming; text the
   model writes instead is not in raw if the stream then fails.
3. A refusal keeps no raw, and the truncated and parse errors keep `partial`
   or the text but not the research notes, unlike `withRaw` on a stream
   error.

Left unfixed.

## 64. A failure after research loses the research pass's cost (2026-11-17, by reading)

**Fixed in lane B2** (commit "64." on `claude/lane-b2-translation`; the lane B2 work order).

Found by the review of lane B. When the structuring pass fails after a
research pass, the error carries no usage, so the research pass's tokens and
cost reach neither the failed card nor the session totals. Left unfixed.

## 65. Two finished cards under one key: the oldest id wins (2026-11-17, by reading)

**Fixed in lane B2** (commit "65." on `claude/lane-b2-translation`; the lane B2 work order).

Found by the review of lane B. Since 41, `getCardByCacheKey` walks
`byCacheKey` and returns the first complete row, which is the lowest primary
key, not necessarily the newest card. Two complete cards under one key
happen through 57.2, 57.3 or a failed `dropReplaced`. Left unfixed.

## 66. The "web search" badge names a provider (2026-11-17, by reading)

**Fixed in lane B2** (commit "66." on `claude/lane-b2-translation`; the lane B2 work order: a provider capability).

Found by the review of lane B. FOUND_ISSUES 43's fix shows the badge only
when `card.providerId === 'anthropic'` (`ui/reader/TranslationCardView.tsx`),
for cards stored before the fix. That is a new place in the UI that names a
provider, not in the Phase 3 plan's Design §5 list. Left as it is unless the
owner wants a provider capability instead.

## 67. Gemini's 429 wait has no cap (2026-11-17, by reading)

**Fixed in lane B2** (commit "67." on `claude/lane-b2-translation`; DECISIONS, lane B2: a 60 s cap).

Found by the review of lane B. Gemini translate waits whatever `retry-after`
asks, number or (since 11) date, before its next attempt, with no upper
bound, so a far-future value holds the card spinning. Request count is
unaffected. Left unfixed.

## 68. An unresolved ḥadīth reaches the on-device model (2026-11-17, by reading)

**Fixed in lane B** (commit "59." (lane B's old number for 68) on `claude/lane-b-translation`; DECISIONS, "Delegated to lane B"; checked by V).

Found by the review of lane B's fix to 61. **Against the ḥadīth invariant.**
`translation/offline/segmentSelection.ts` skips every entity whose
`matchQuality` is `'unresolved'`, and `quran/detectEntities.ts` (~311)
marks the ḥadīth entity of a `hadith_matn` block with no `hadithNumber` as
`unresolved`. Those entities are stored and passed to `useTranslator`
(`quran/entityService.ts` stores them all; only `markableByBlock` drops
them). So on device the whole text of an unnumbered matn goes into `prose`
and reaches the model, against "A ḥadīth with no offline source must never
reach the translation model" (README, "The invariant"; the header of
`segmentSelection.ts`). Present since 810b059 (2026-08-27); not caused by
lane B. The owner asked for it to be fixed in lane B (2026-11-18): an
unresolved ḥadīth is now cut out of the prose like a resolved one, with the
no-offline-source note.

Consequences of the fix the owner should know (from its reviews):
on-device cards made before it, over an unnumbered matn, keep a prose
segment holding the model's English for that ḥadīth. Their cache key is
unchanged (correctly: trap 5), so nothing marks them stale; they stay, in
backups and shares too, until retranslated. And a verse quoted inside an
unnumbered matn is now read in the ḥadīth's Arabic without its own bundled
English, as a numbered matn's already was (61). Also fixed by it: books
whose entities were detected under 810b059, which marked even a numbered
matn in an unmapped book `unresolved`.

## 69. A verse across two blocks shows twice in an offline card (2026-11-17, by reading)

**Fixed in lane B3** (commit "69." on `claude/lane-b3-offline-text`; checked
by H, which reproduced it first: two verse segments with the same muṣḥaf text
and English). A verse's later shares make no segment of their own: the first
share's segment already shows the whole muṣḥaf text and English. Where a verse
has no `textUthmani`, so its segment shows the book's words, each later share
carries that Arabic on, joined by a space across a page break and by a newline
between two paragraphs of one page (`blockJoin`, the join 70 uses; a page
break is not a paragraph's end in Shamela). That path does not arise with
today's detector, which always sets `textUthmani` and joins at most two
blocks; where it would and the verse's segment is no longer the last (a verse
over three blocks, the middle one inside a ḥadīth), the share is emitted as a
segment of its own, as before, rather than shown nowhere; that segment
repeats the verse's English and note (from the fix's review). Unchanged:
61's edge case, a verse whose first share lies inside a ḥadīth and is
skipped, is first emitted at its
next share, so that part still reads twice. Verses only: no ḥadīth entity has
a second share, since the detector's spans one block. On-device cards made
before the fix keep both segments until retranslated; cache keys are
unchanged (trap 5).

Found by the review of lane B's fix to 61. `segmentSelection` emits a verse
once per block's share, and each time `pushEntity` uses the whole
`textUthmani` and English, so a verse spanning two blocks appears twice in
an offline card. Pre-existing. Left unfixed. (Since 68, a verse that starts
inside an unnumbered matn is no longer emitted as two verse segments: its
first block's part lies inside the ḥadīth and is skipped, and the whole verse
follows once — the 61 edge case, as for a numbered matn, so that first part
is still read twice, once in the ḥadīth's Arabic. The exception is 72.)

## 70. On device, prose from consecutive blocks is joined with no separator (2026-11-17, by reading and a probe)

**Fixed in lane B3** (commit "70." on `claude/lane-b3-offline-text`; checked
by H, which reproduced it first: the two edge words fused into one). Weighed
as the entry asks, and answered by the page: `pushProse` joins with
`blockJoin`, a newline between two blocks of one page and a space across a
page break. A block is one paragraph of a Shamela page (`parsePage.ts`, one
per `<p>`), so two blocks of one page are two paragraphs, and the newline
keeps them two sentences for `splitSentences`; Shamela breaks pages
mid-sentence (`ingest/crawler.ts`), so across a page the space keeps a broken
sentence whole, and one that did end there is still cut at its terminator.
The cost: a paragraph that ends a page with no terminator (a heading, say)
runs into the next page's first sentence. 69 joins a verse's shares the same
way. Cache keys are unchanged (the key hashes the selection, not the cut), so
on-device cards made before keep their glued text until retranslated.

Found by the `torjuman-llm` review of lane B's fix to 61. `pushProse` in
`translation/offline/segmentSelection.ts` merges a prose span into the one
before it with `previous.arabic += text`, so the last word of one block and
the first word of the next reach the on-device model glued together ("one
twothree four" in the probe). Pre-existing; since 61 it is more common,
because a marked name at a block edge no longer cuts the prose there. A fix
would join with a newline, which `splitSentences` already treats as a
boundary (a space would only keep the words apart). But the merge exists so
a sentence broken only by whitespace is not translated as two fragments, and
it fires only across blocks: a newline would split every sentence that runs
over a page break, a space would not. The fixer should weigh that. Left
unfixed.

## 71. On device, the ḥadīth invariant holds only once the entities have loaded (2026-11-18, by reading)

**Fixed in lane B3** (commit "71." on `claude/lane-b3-offline-text`, at the
owner's word in the lane brief, 2026-11-26; checked by H, which reproduced it
first: with no entities the matn went to the model inside the one prose span,
merged with the commentary on both sides). The first of the two fixes below:
`segmentSelection` cuts a `hadith_matn` block by its type. Every part of the
block's selected share that no ḥadīth entity covers becomes a ḥadīth piece
with no reference: Arabic plus the no-offline-source note, nothing looked up.
With the detector's entity, which spans the whole block, nothing changes. Not
changed: `ReaderScreen`'s load still has no rejection handler (lane A2's
file; FOUND_ISSUES 85); it no longer matters to the ḥadīth invariant.

Consequences the owner should know. An on-device card made before the
entities load shows such a ḥadīth with the note even where a verified
English is cached, and it is made under the same cache key as one made after,
so the cache serves it until it is retranslated. That is the safe side of
the trade; refusing the translation until the entities are in would not have
covered a shared chapter that carries none. And, as for 68: an on-device card
made in that window before this fix holds a prose segment with the model's
English for the matn; its cache key is unchanged (correctly: trap 5), so
nothing marks it stale, and it stays, in backups and shares too, until
retranslated. Verses have the same gap and are not fixed by this: FOUND_ISSUES
86. The owner kept this fix over refusing until the entities load
(2026-11-26; DECISIONS, "Answered for lane B3").

Found by the review of lane B's fix to 68. **A risk to the ḥadīth
invariant.** `segmentSelection` cuts a ḥadīth out of the prose only where an
entity marks it, and the reader's `entities` start as `[]`
(`ui/reader/ReaderScreen.tsx` ~126) and are filled by an asynchronous load
(~302–312, `void load.then(...)`, no rejection handler). An on-device
translation run before the load finishes, after `ensureEntities` rejects, or
on a shared chapter that carries no entities, puts every `hadith_matn` block
into `prose`, where the model translates it. Not measured. Pre-existing; not
caused by lane B. A fix could cut by `block.type === 'hadith_matn'` as well
as by entity, or refuse an on-device translation until the entities are in.
Left unfixed.

## 72. A verse and a ḥadīth with the same span: the verse can win (2026-11-18, by reading; fixed in lane B)

Found by the re-review of lane B's records for 68 and 69. In
`translation/offline/segmentSelection.ts` the sort
`a.start - b.start || b.end - a.end` leaves a tie on both start and end to
the input order. That happens when a verse starts in a matn block and runs
into the next, and either the selection starts inside the verse or the
verse's start is the block's offset 0: both pieces are then the block's
share to its end. `detectEntities` pushes a block's verses before its
ḥadīth, and ids are time plus counter, so the verse comes first in stored
order. It is then emitted with its whole `textUthmani`, the ḥadīth piece is
skipped, and the verse is emitted again in the next block: the verse shows
twice and the ḥadīth segment, with its no-offline-source note, is missing
from the card. Nothing goes to `prose`, so the invariant holds. Not
measured.

Partly caused by lane B, as the whole-branch review found: before 61 each
piece was sliced from its own start, so the tied ḥadīth was still emitted
(the verse showing twice is 69's, older). The skip 61 added is what drops
it. **Fixed in lane B** (commit "52." (lane B's old number for 61) after the re-record): on an exact tie
the ḥadīth goes first; checked by V.

The commonest tie, which the paragraph above does not list: in one block, a
selection lying wholly inside a verse quoted inside a matn clips both pieces
to the selection. Between 36b6a8d and the fix the card showed the verse (its
whole muṣḥaf text and bundled English) and dropped the ḥadīth; it now shows a
ḥadīth segment (the selected Arabic with the no-offline-source note, or the
whole verified ḥadīth if cached) and no verse English, as DECISIONS 61 says
for a verse inside a ḥadīth.

## 73. On device, part of a verified ḥadīth shows the whole of it (2026-11-18, by reading)

**Fixed in lane B3** (commit "73." on `claude/lane-b3-offline-text`, as the
owner decided, 2026-11-26: DECISIONS, "Answered for lane B3"; checked by H,
which reproduced it first). `pushEntity` shows the verified Arabic only when
the selection holds the whole ḥadīth entity (`selectsWhole`: it starts at or
before the entity's first letter and ends at or after its last; a span with
no letter keeps its own bounds). For part of it the
segment keeps the book's selected words, carries the whole ḥadīth's English
and adds `HADITH_QUOTED_IN_PART`, the card path's note («Quoted in part; this
is the whole ḥadīth.»), imported from `retrieval/enrich.ts`: a new
`translation/offline → retrieval` edge, allowed by every layer rule. With
hadith-json, whose Arabic was already the book's words, a part now gains the
note. A ḥadīth clipped only by a verse before it, with the whole ḥadīth
selected, still counts as whole (61's edge case, unchanged). The test is on
the ḥadīth's words, from its first letter to its last: the entry number, a
closing «.» or «»» and spaces inside the entity's span do not count, so a
touch selection that leaves them out is the whole ḥadīth (the first version
counted them, and the review found that a selection short only of the full
stop read as "quoted in part"). Otherwise the test is exact, while the card
path calls a quotation partial only below `QUOTED_IN_PART_BELOW` (0.9 of the
matn, `retrieval/hadithText.ts`): a selection one word short of the matn
shows the selected words with the note. Translate the surrounding passage
and Translate all select whole blocks, so they are unaffected. On-device cards
made before keep the whole verified text until retranslated; cache keys are
unchanged.

**Changed again by 115** (2026-11-28, the owner's instruction): a part keeps
the selected words as above but shows no English, and its note names the
ḥadīth it is part of in place of `HADITH_QUOTED_IN_PART`. `selectsWhole` is
as described here.

Found by the re-review of lane B's fix to 72. `pushEntity` in
`translation/offline/segmentSelection.ts` emits `verified?.arabic ||
sourceText`, so a selection covering only part of a ḥadīth whose verified
translation is cached shows the whole verified Arabic and English, not the
selected slice. Not measured; pre-existing. Left unfixed.

## 74. `stripApparatus` cuts inside words (2026-11-20, by reading)

**Fixed in lane B3** (commit "74." on `claude/lane-b3-offline-text`, with
its review fixes; checked by H, which reproduced the fragments first).
`TAKHRIJ` starts at a word's edge and takes a written-on «و» or «ف» with
«رواه», «أخرجه» and «متفق عليه», so the cut falls one letter earlier, at the
conjunction. The closer «أنه قال» (or «أن قال») ends at a word's edge, so
«قالوا», «قالت», «قالا» or «قاله» no longer closes the isnād there and leaves
no «وا», «ت», «ا» or «ه». The edge is a lookaround over `\p{L}\p{M}`, since
`\b` sees no Arabic letters. What else changes, from the fix's review:

- A formula right after any other letter, a combining mark, a tatweel or ﷺ
  («كرواه», «المتفق عليه», a part-vowelled «وَرواه») no longer cuts there;
  the cut moves to the next formula at a word's start, if any, and
  `queryPasses` (`hadithText.ts`) then runs one pass, not two, unless
  something else was stripped (the isnād, the entry number, edge
  whitespace). The part-vowelled case is 75's, and its fix takes it.
- After «قالوا», with no «:» or «؛» in the window of 40 after the phrase that
  opened the isnād (a «.» also ends that window), the isnād search moves on:
  it closes at a later closer (possibly a «فقال:» inside the
  matn) or not at all, and then the chain stays in the shingles. Rare.
- Everything that read the fragment reads clean text: a «» ورواه مسلم» after a
  closing mark no longer folds to «و», so `quotationOverrun` no longer shows
  a false "words after the quotation" note; a three-word quotation followed
  by «ورواه…» can now match a short quotation, which leaves
  `SHORT_QUOTE_MAX_RAW_WORDS` the only guard against a cut-down long matn
  (its comment says so); `enrich.ts`'s `numberCompared` can flip for three
  words plus a fragment; `scripts/hadithMatch.ts` reports count fewer
  over-stripped.

Comments and checks that cite 74: `SHORT_QUOTE_MAX_RAW_WORDS`
(`hadithJson.ts`) and the report's `over-stripped` (`hadithJsonReport.ts`) are
rewritten; `enrich.ts` ~578 and H's raw-word guard (~798) are still true; V's
"over-stripped (agrees only unstripped)" case (`verify-parsers.ts` ~6126)
had come to pass by the word-count branch instead; it now has a longer
prefix and an entry that holds only the tail, and pins `wordsAfter` (5) and
`own` (0 of 2), so V itself checks that only the unstripped text agrees.
Still cut as before, as the review noted: a bare «أخرجه» (he took him out) or
«فأخرجه» in a matn's own
words, and a spaced «و رواه» still leaves «و».

Found by the review of 17ac63a (hadith text matching, step 0b).
`TAKHRIJ` and `ISNAD_CLOSER` in `retrieval/sharh.ts` are not word-anchored:
«رواه» and «أخرجه» match inside «ورواه», «فرواه», «وأخرجه» and «فأخرجه», and
`أنه?\s+قال` can stop at the start of «قالوا». The cut leaves a one- or
two-letter fragment («و», «ف», «وا») in the edge shingle, which then cannot
hit; on a short survivor that alone fails `agreement`. It affects the sharḥ
lookup and the hadith-json match alike. The step 0b report counts such misses
as "over-stripped". Not measured; pre-existing. Left unfixed.

## 75. `stripApparatus` never matches vowelled text (2026-11-20, by reading)

**Fixed in lane B3** (commit "75." on `claude/lane-b3-offline-text`, with
its review fixes; checked by H, which reproduced it first). Each formula is
written as before and widened by `markedPattern`, new in `lib/arabic.ts`:
every letter matches as written, followed by any marks of
`DISPLAY_MARK_CLASS` (ḥarakāt, superscript alef, Qurʾānic marks, tatweel),
and a space is any whitespace. No letter variant is folded. The first version
did fold them, through `findInDisplayText`'s pattern, and the review found
that «أن رسول الله» then matched the «ان» at the end of «كان رسول الله» and
cut the matn after the next «قال:»; it also took «إن رسول الله», «رواة» and a
bare «انه قال». H now checks that a narrative «كان رسول الله … قال:», bare or
vowelled, opens no isnād, and that a bare «ان رسول الله» is left as before.
The cut is still made in the raw text, which every caller expects back
(`queryPasses` in `hadithText.ts` compares the two, and now finds a
difference more often, so it runs its second, stripped pass more often:
local work, no requests). The isnād's windows (160 and 40) count letters
with their marks, not code points, so a vowelled chain is measured as a bare
one; a letter is one character outside the mark class and the marks after
it, so a run of marks is read one way only. (A window whose letter could
also be a mark ran past a minute on 400 vowelled letters with no closer,
measured in Node while writing the fix; H keeps a timing case.)

On text with no mark of the class the output is exactly 74's (the review
proved it by reading). Text otherwise bare can carry one: a tatweel, a
superscript alef («هٰذا»), a hamza mark (U+0653–U+0655) or a Qurʾānic pause
mark is now a mark, not a letter, so it no longer counts toward a window,
and «قـال» or «رواـه» match. A book printed without hamza or with alif
maqṣūra keeps its isnād where that spelling is its only opener or closer, as
on main (FOUND_ISSUES 96). A part-vowelled «وَرواه», which 74's edge stopped
cutting, cuts again at the «و». Not tolerated inside a
formula: the marks outside the class, U+0610–U+061A and U+08D3–U+08FF, which
`normalize` removes and `findInDisplayText` never allowed either
(FOUND_ISSUES 89). Whether book 9260's matn blocks carry ḥarakāt is still not
checked.

Found by the same review. The regexes run on the raw block text, before
`normalize`, so «رَوَاهُ» or «رَضِيَ اللَّهُ عَنْهُ» with ḥarakāt never match,
and a book printed vowelled keeps its takhrīj and isnād in the shingles.
Whether book 9260's matn blocks carry ḥarakāt was not checked. Pre-existing.
Left unfixed.

## 76. A failed fresh book import deleted work restored for that book (2026-11-26, by reading, fixed in lane C with 24)

Found while fixing 24. A work backup restores fine before its books are on the
device ("it will bind correctly once that book is imported", `idbBackup.ts`),
so cards and marks can be waiting for a book that is not there yet. A per-book
import that then failed part way rolled back with `deleteBook(bookId)`
(`library/transfer.ts`), which purges every `BOOK_STORES` store and the
position for that id — the waiting work among them. Not a replacement, so
not 24 as written. The fix to 24 covers it: every import is staged, and the
rollback removes only staged rows. Check D has no scenario with work waiting
for a book; `import-one-block-short` (no work) is unchanged.

## 77. An import that never finishes leaves its staged rows (2026-11-26, by reading; caused by the fix to 24; fixed 2026-12-01)

Found by the review of lane C's fix to 24. A per-book import writes its copy
under staged ids (`stagedId`) until it is adopted. If the tab is closed or the
tablet sleeps before then, the staged rows stay: no screen lists them, Library
→ Remove does not clear them (`deleteBook(id)` never touches `stagedId(id)`),
and only the next import of the same book removes them, at its start. The
whole-tablet transfer copies them raw and counts them among its "paragraphs
of text". Before the fix such an import left a visible in-progress book.
Harmless to the reader and to the user's work; it costs room, up to one
book's text. Left as is: clearing them on `deleteBook`, or on boot, is the
owner's call.

**Reproduced, not fixed: waiting for the owner (fix batch 2, 2026-11-30).**
On a copy of the harness's profile, an import of book 9260 through Settings
→ Library transfer, its page closed once staged blocks were being written,
left 357 table of contents rows, 3,500 pages and 2,500 blocks under
`staging:shamela-9260` after the app was opened again, and no book row lists
them, as above. The choice this entry leaves to the owner (on Remove, on
boot, or both) is set out in DECISIONS, "Questions from fix batch 2".

**Fixed (2026-12-01), as the owner chose: both** (DECISIONS, fix batch 2).
`deleteBook(id)` also removes the book's staged copy (only its text is ever
staged; not for a staged id itself, which is how an import clears its own
leftovers), and a new storage method, `deleteStagedImports`, removes every
staged row by a key range over `byBook`; the app runs it at boot, after the
database opens and before the library loads, so nothing can be importing in
this tab yet (a failure there is ignored and left for the next boot). The
same probe as above then found no staged rows after the app was opened again
(before: 357, 3,500 and 2,500), and the real 9260 beside them kept its
14,583 blocks. Check D's delete-book scenario now seeds unfinished imports
of A and B: Remove of A takes A's staged copy and leaves B's, and the sweep
then takes B's and nothing of B; the method is in D's before-init and
share-adapter lists (the share adapter ignores it). D re-recorded: those
three scenarios, nothing else.

**And the import checks what it adopts (2026-12-01, found by the review of
the fix).** The import's count check counts the lines it read from the file,
not the rows in the store, so staged rows removed while it ran were adopted
as a whole book marked complete. Measured with a probe on a copy of the
harness profile, the owner's export of book 12145 (already on the device)
being imported while a second tab opened the app: at 5d5a39f the second
tab's boot sweep left the book with 423 of its 7,423 blocks, marked complete
with 3,532 pages. The same hole was there before this fix, for a second tab
importing the same book (its start clears the staged rows), and would have
been for Library → Remove mid-import. `adoptStagedBook` now takes the counts
the import read — contents entries, pages and blocks; the contents are
staged first, so for a small book they are all there is until the end — and
checks the staged rows it moves against them inside its transaction; a
mismatch commits nothing and the import fails ("The imported copy changed
while it was being stored…"). The same probe then: the import failed (423 of
7,423 paragraphs, 32 of 3,532 pages and 0 of 3,528 contents entries were
left), and the book kept its 7,423 blocks. Check D's delete-book scenario
adds two refused adopts, one short of blocks and one short of its contents
only (B and the staged rows unchanged), and one with the right counts.

## 78. A per-book file saved uncompressed cannot be imported (2026-11-26, by reading; fixed in fix batch 2, 2026-11-30)

Found by the review of lane C. Where the browser cannot gzip, `exportBook`
(`library/transfer.ts`) returns NDJSON uncompressed (`application/x-ndjson`),
but `LibraryTransfer` saves every book file under `exportFilename`'s
`.hashiya.gz`, and `importBookFile` decides to gunzip from the name alone
(`file.name.endsWith('.gz')`), so that file fails to import on any device.
`deviceTransfer.ts` tells the two apart by content instead. Pre-existing;
left as is.

**Fixed (fix batch 2, 2026-11-30).** Reproduced first with a probe on a copy
of the harness's profile: the owner's export of book 12145 decompressed to
its NDJSON and named `….hashiya.gz`, as a browser without gzip would save
it, failed in Settings → Library transfer with "Import failed: The
compressed data was not valid: incorrect header check." `importBookFile` now
decides by the gzip magic bytes, as `deviceTransfer.ts` does, so the file
name no longer matters; the same probe then imported it (3,532 pages, 7,423
paragraphs). The export still names an uncompressed file `.hashiya.gz`; it
now imports anyway, so the name was left.

## 79. A quick second tap on Send through the proxy starts a second upload (2026-11-26, by reading; fixed in fix batch 2, 2026-11-30)

Found by the review of lane C. `DeviceTransfer.relay` disables its buttons
only once `sendViaRelay` reports its first piece, which comes after the code's
id and key are derived, so a second tap in that gap starts a second upload
under another code. The work backup's copy of the route (lane C) is busy from
the tap; the tablet transfer's is left as is: it is not one of lane C's issues
(LANES.md rule 1).

**Fixed (fix batch 2, 2026-11-30).** Reproduced first with a probe on the
dev server given a placeholder proxy that the browser answers itself,
uploads held in flight: a transfer file made, then Send through the proxy
tapped twice, the second tap in the task after the first (inside the gap
while the code's id and key are derived). Two uploads went, under two codes.
`DeviceTransfer.relay` now shows busy from the tap, as the work backup's
copy does, and a ref refuses a second tap that comes before that render. The
same probe then sent one. (A first version of the probe answered the relay
at once, so the first upload had ended before the second tap and two sends
were correct; it was replaced by the one above.)

## 80. A crawl whose start throws keeps saying it is running (2026-11-26, by reading; fixed in fix batch 2, 2026-11-30)

Found by the review of lane C. `Crawler.start` (`ingest/crawler.ts`) sets
`progress` with status `'running'` before its work, and if anything in it
throws (`saveState`, `putBook`, entity or root-index building) its `finally`
clears only `running`: `progress.status` stays `'running'`. The Library then
shows "Importing…" for that book and hides Resume import until a reload.
(`ImportScreen`'s listener from the fix to 6 checks `isRunning` too, so it is
not misled.) Pre-existing; left as is.

**Fixed (fix batch 2, 2026-11-30).** Reproduced first through the app's own
`Crawler` (the dev server's SSR loader, as repro:find loads modules) on book
12145 as its export holds it, every page stored, with the storage refusing
writes as a full disk would: `start` threw, `isRunning` was false and
`progress.status` stayed 'running', with no `lastError`. `start` now
catches, emits status 'failed' with the error as `lastError`, and throws it
on as before, so the Library offers Resume import. The same probe then read
'failed' and the error. A throw before the crawl's progress is set (an
unknown book) is unchanged: there is no progress to correct.

## 81. Adding a book while a catalog batch crawls never crawls it (2026-11-26, by reading; fixed in fix batch 2, 2026-11-30)

Found by the review of lane C. While a catalog batch import is crawling,
confirming a preview on Add book calls `crawler.start`, which returns at once
(`if (this.running) return`). The new book is created but never crawled, and
its panel says "Starting import…" for good. Pre-existing; left as is.

**Fixed (fix batch 2, 2026-11-30).** Reproduced first with a probe on the
dev server and an empty profile, shamela.ws answered in the browser from the
owner's saved pages (`fixtures/`), later pages held so a crawl stays
running, in the entry's order: the suggested library's batch started and
left running, Add book → a preview, the batch's book then created and
crawling, the preview's Import. The new book was created, its panel said
"Starting import…", and none of its pages was ever asked for. Add book now
follows the crawler: while another book is crawling, the preview's Import is
disabled with a line saying so (which page of how many), and `confirm`
refuses as well, so nothing is created; it comes back when that crawl
finishes or is paused. The same probe then: Import disabled with the reason,
no book created. Queuing the book to start after the running one instead is
an option for the owner (DECISIONS, fix batch 2). The mirror case — a
batch's next book started while a book added by hand is crawling — is 142.

## 82. Settings' work-backup description is still the short list (2026-11-26, by reading; fixed in fix batch 4, 2026-12-02)

Found by the review of lane C. 16 fixed README's list of what a work backup
carries; `BackupSection`'s own description still says "translation cards,
explanations, marks, notes, glossary and profiles". Not 16 as written (README
only); left as is.

**Fixed (fix batch 4, 2026-12-02).** Checked by reading `WORK_STORES`
(`platform/storage/idbBackup.ts`) against the description: it left out
commentary cards, reading positions, the library's arrangement, settings,
and since 16 the quick translations of Reading mode. The description now
names, in the user's words, everything the user made or set: "Your
translation cards and quick translations, Sources and Explain cards,
commentary cards, marks and notes, the ḥadīth you confirmed, the glossary,
profiles, reading positions, your published chapters and their keys, how
the library is arranged, and your settings." The caches (word glosses,
verses, ḥadīth, compiled verse views) are left to README, which lists every store; README's list
itself lacked the confirmed ḥadīth and the quick translations, added now.
Check U's `settings--work-backup` capture and the Data tab's capture change.

## 83. A popover whose anchor is unmounted without a scroll stays open (2026-11-26, by reading; fixed in fix batch 4, 2026-12-02)

`AnchoredPanel` closes when its anchor is no longer connected, but only from
`reposition`, which runs on a scroll, a resize, a change of the panel's size,
or (since lane A2's fix for 49) a move of the anchor's rectangle. The frame
loop added for 49 reads the rectangle only while the anchor is connected, so
an anchor taken out of the DOM with no scroll (the virtualizer dropping its
row after a re-measure, say) leaves the popover open over nothing until the
next scroll closes it. The same before 49. No concrete trigger was found.
Found by the review of lane A2's 49. Left unfixed.

**Fixed (fix batch 4, 2026-12-02).** Reproduced first with a probe page that
mounts `AnchoredPanel` as a popover at 960×600 and then takes its anchor out
of the DOM with no scroll: the popover stayed open and `onClose` was never
called. The frame loop that 49 added now closes the panel itself when it
finds the anchor disconnected, and asks for no further frame. The same probe
then saw `onClose` run and the popover go.

## 84. A popover that becomes the sheet remounts its content (2026-11-26, by reading; fixed in fix batch 4, 2026-12-02)

Since lane A2's fix for 47, `AnchoredPanel` can turn from a popover into the
bottom sheet while it is open: when content grows and the larger side of
the anchor can no longer show half of it. The two branches render different
trees, so the panel's children remount and lose their own state; the
owner's state (QuranSheet's tab, HadithSheet's record) survives. The one
child found with state that matters is `CompileTab`, whose `busy` and
`error` would reset, and its storage read run again, if the flip came in
the middle of a compile — showing "Compile" again while the paid call is
still in flight. Unlikely: the flip follows growth of the content, which a
compile's busy state alone barely changes. Found by the review of lane A2's
47. Left unfixed.

**Fixed (fix batch 4, 2026-12-02).** Reproduced first with a probe page: a
popover at 960×600 whose child keeps an id in its state, then grown until no
side of the anchor could show half of it. The probe's popover became the sheet and the child
unmounted and mounted again with a new id. The popover and the sheet are now
one tree, element for element, with different classes (the backdrop and the
drag handle are `false` in the popover, keeping their places), so the flip
keeps the children mounted; the same probe then kept the child's id. The
sheet's body gains the plain `<div>` the popover already wrapped its content
in (`contentRef`), so check U's captures of a sheet change in their DOM, not
their look.

The CompileTab case above cannot happen: the Qurʾān sheet sets `preferSheet`
on every tab but Translation, so CompileTab only ever mounts in a sheet. The
case that did happen is the card popover's card, whose whole-ḥadīth toggle
(128, kept in `CardPopover`) and candidate pick (125, stored on the card)
had already been kept out of the card for this reason.

Lane A2's two new entries were numbered 76 and 77 on its branch. Lane C,
merged first, took 76–82, so they were renumbered 83 and 84 when main was
merged into lane A2. Commit subjects keep the old numbers: "Record
FOUND_ISSUES 76" is 83, and "record FOUND_ISSUES 77" in a 47 commit is 84.

## 85. The reader's entity load has no rejection handler (2026-11-26, by reading; fixed in fix batch 4, 2026-12-02)

Found by the review of lane B3's fix to 71. `ui/reader/ReaderScreen.tsx`
(~312–315 since lane A2) runs `void load.then(...)` over `ensureEntities` (or
`listEntities` in a shared view) with no `catch`. A rejected load leaves the
reader's `entities` as they were, which on first open is `[]`, until the
effect runs again (a change of book, block count or read-only state), with no
notice and an unhandled rejection in the console: no verse or ḥadīth is
marked or tappable, and nothing says why. Since 71 the on-device cut no longer
depends on it for
ḥadīth; verses still do (86). Lane A2's file. Not measured. Left unfixed.

**Fixed (fix batch 4, 2026-12-02).** Reproduced first with a probe: a
synthetic book opened with the `entities` index's `getAll` made to throw.
The reader showed the text with nothing marked, no notice, and the console
an uncaught page error. The load now has a rejection handler: it logs a
warning and shows a bar below the "still importing" line and above the
Sources, Reading mode and translator notices, "Verses, ḥadīth
and names could not be marked in this book (…)", with Try again, which runs
the load once more, and Dismiss. `entitiesLoaded` stays false on a failure,
so machine vowelling still waits for the scripture to be known. The same
probe then showed the bar at 960×600 and 600×960 and no uncaught error, and
Try again with the read working cleared it.

## 86. On device, a verse without an entity reaches the model (2026-11-26, by reading; parked 2026-11-30)

Found by the review of lane B3's fix to 71. **Against "Scripture is never
added to the prose list"** (README, "The invariant"; the header of
`translation/offline/segmentSelection.ts`). `segmentSelection` cuts a verse
out of the prose only where a `quran` entity marks it. It reads a block's
type only for a matn (since 71) and never its spans, so verse text with no
entity goes into `prose`,
and the on-device model translates it, in three cases:

1. before the reader's entities load, after the load fails (85), or in a
   shared chapter whose bundle carries none (the gap 71 closed for ḥadīth);
2. a `quran` block (`shamela/structure.ts` ~66, `isEntirelyQuran`) whose
   verse the detector did not resolve;
3. an inline span of kind `quran` that the detector did not resolve. The
   detector leaves an unmatched verse unmarked (`segmentSelection`'s own
   comment says so: "an unmatched verse is left unmarked"); Settings → Verse
   and ḥadīth detection lists an unmatched bracketed span of 16 characters or
   more (`quran/detectEntities.ts` ~441–484), not `quran` spans as such.

The quoted ḥadīth invariant is unaffected. Not measured. Pre-existing; not
caused by lane B3. A fix could cut a `quran` block and every `quran` span
not covered by a verse entity as a verse piece with no reference, emitted
with the existing QURAN_UNRESOLVED_NOTE, as 71 does for a matn. That needs
the owner's word: the parser's `quran` span kind is a guess (a citation
follows, or the text is densely vowelled: `shamela/parsePage.ts` ~251), so an
unresolved one is not always a verse, and cutting it would keep commentary
from the model too. Left unfixed: the owner asked for it to be recorded only
(2026-11-26; DECISIONS, "Answered for lane B3").

**Parked, not fixed (2026-11-30, fix batch 2).** The owner parked the
on-device translator instead of fixing its gaps: it is hidden behind
Settings → About → Experimental features, off by default
(`AppSettings.experimentalFeatures`), and a profile set to it runs on the
default cloud provider while the switch is off (`runnableProvider`,
`translation/providers/registry.ts`; check P's `offline-parked`). The code
is kept. A fix needs the owner's word on what an unresolved `quran` span is
(above), so it waits for the translator to come back. With the switch on,
this entry holds exactly as written.

## 87. On device, a ḥadīth quoted in the commentary reaches the model (2026-11-26, by reading; parked 2026-11-30)

Found by the review of lane B3's records for 71, 85 and 86. **Against the
ḥadīth invariant** as README states it. The detector makes a ḥadīth entity
only for a `hadith_matn` block (`quran/detectEntities.ts` ~293, the one place
`type: 'hadith'` is set). Prophetic speech that a sharḥ quotes inside its own
paragraph, which the parser marks as an inline span of kind `quote` ("a
quoted lemma or prophetic speech in ((...))", `types/book.ts` ~139), is never
an entity, so on device `segmentSelection` leaves it in `prose` and the
model translates it, beside the verified segments of the same card. Since 71
this is the remaining way for prophetic speech that the parser marks as a
quotation. Speech it does not mark reaches the model too: in no styled run,
in a styled run without brackets (`emphasis`), in a single-bracket run taken
for a verse (86's case 3), or in a book whose matns are not typed
`hadith_matn`. Not measured. Pre-existing; not caused by lane B3. A fix
needs the owner's word, as 86's case 3 does: the `quote` kind also covers a
lemma the commentary explains, which is commentary and should be translated,
so cutting every `quote` span would keep that from the model too. Left
unfixed: the owner asked for it to be recorded only (2026-11-26; DECISIONS,
"Answered for lane B3").

**Parked, not fixed (2026-11-30, fix batch 2).** The owner parked the
on-device translator instead of fixing its gaps: it is hidden behind
Settings → About → Experimental features, off by default
(`AppSettings.experimentalFeatures`), and a profile set to it runs on the
default cloud provider while the switch is off (`runnableProvider`,
`translation/providers/registry.ts`; check P's `offline-parked`). The code
is kept. A fix needs the owner's word on the `quote` kind (above), so it
waits for the translator to come back. With the switch on, this entry holds
exactly as written.

## 88. The check scripts do not typecheck, and T does not see them (2026-11-26, measured; fixed in fix batch 4, 2026-12-02)

Found while adding lane B3's cases to check H. `tsc -b` covers `src/` and
`vite.config.ts` only (`tsconfig.app.json`, `tsconfig.node.json`), and
Vite's SSR build strips types without checking them, so `scripts/*.ts` are
never typechecked. Each typechecked on its own with a scratch tsconfig
extending `tsconfig.app.json` with `types: ["node"]`, on main (5e72107):
`scripts/verify-hadith-text.ts` has 3 errors (~963, ~1003, ~1013: calls to
`hadithImportedMissNote` without `ImportedMiss.numberCompared`, added after
the cases were written; their statuses, 'none-near' and 'common', never
read the field, so the cases still mean what they say) and
`scripts/verify-parsers.ts` has 27. Lane B3 adds none to either. Left unfixed.

**Fixed (fix batch 4, 2026-12-02).** Recounted first on main (57034c2) with
a scratch tsconfig extending `tsconfig.app.json` with `types: ["node"]` over
`scripts/*.ts` and `src/vite-env.d.ts`: 98 errors, 3 in
`verify-hadith-text.ts` (the same three), 43 in `verify-parsers.ts`, 51 in
`verify-storage-harness.ts` and 1 in `verify-requests.ts`; the other six
`scripts/*.ts` had none. A new `tsconfig.scripts.json` (that config, made
permanent) is the third reference in `tsconfig.json`, so T and `npm run
build` now typecheck every `scripts/*.ts` and the `src/` files they import;
`@types/node` was already in the lockfile (through `@types/jsdom` and
`@types/sql.js`), so no dependency was added. The errors were all in the
scripts' types, none in what they check: the three `ImportedMiss` literals
take `numberCompared: false`, which 'none-near' and 'common' never read; the
`ShareStorageAdapter` calls that pass arguments (60 of the 98) go through it
as a `StorageAdapter`, as the app holds it, since the class's own signatures
drop the arguments it ignores; a `boolean | undefined` given to `expect` is
compared `=== true` (undefined still fails); the stubbed-fetch capture
`sent` is declared through a cast so TypeScript does not narrow it to null;
`profile.laqab ?? profile.knownAs` reads `profile.knownAs` (a
`NarratorProfile` has no `laqab`: `convertItqanProfile` puts it in
`knownAs`); `proxy/worker.d.ts` types the Worker's default export as
`unknown`, which the two imports already cast; the fake KV's bytes and the
selection check's stored blocks are cast to the types they already are; and
`verify-requests.ts` loses its unused `SHAMELA_MCP`. Confirmed: T passes,
and fails on an error planted in a script; V gives the same 1,600 checks before and after with the
same labels and results (the diff is timings and random ids only); H's
output is byte-identical (382/382); Q and D pass against their records.

## 89. The display-text pattern does not allow every mark `normalize` removes (2026-11-26, by reading; fixed in fix batch 3, 2026-12-02)

Found while fixing 75. `normalize` (`lib/arabic.ts`) removes U+0610–U+061A
(the small high signs, honorific signs among them) and U+08D3–U+08FF (Arabic
Extended-A, where Ḥafṣ Uthmānī writes its open tanwīn) besides the ḥarakāt.
The pattern `findInDisplayText` builds, and since 75 `markedPattern`, which
shares its mark class, allows only U+064B–U+065F, U+0670, U+06D6–U+06ED and
tatweel after a letter.
So a search hit whose text carries one of the others is found in
`Block.normalized` but not located in the display text: `SearchPanel` gets a
null range for it. Since 75 the same marks inside a takhrīj or isnād formula
keep `stripApparatus` from matching it. Not measured, and not known to occur
in an imported book. Pre-existing for the search; 75 reuses the class without
changing it. Left unfixed.

**Fixed (fix batch 3, 2026-12-02).** `DISPLAY_MARK_CLASS` (`lib/arabic.ts`)
now holds every mark `normalize` removes: U+0610–U+061A and U+08D3–U+08FF
added. Reproduced first with `findInDisplayText` on a word followed by
U+0610 and on one carrying the muṣḥaf's open tanwīn U+08F0: null for both;
now located. Measured on the owner's seven book exports: none holds either
range, so nothing changes on his data (search, `stripApparatus` and with it
the sharḥ matching and ḥadīth identification, the glossary pass and
repro-compare's glossary counts read the class); the fix is for a
muṣḥaf text or another edition. Check V pins it (fails before); H
unchanged (384/384).

## 90. The on-device verse note credits Khattab, but Pickthall is bundled (2026-11-26, by reading; parked 2026-11-30)

Found while fixing 69 (check H prints the note). `QURAN_OFFLINE_NOTE` in
`translation/offline/segmentSelection.ts` reads "English: Dr. Mustafa
Khattab, The Clear Qurʾān (bundled)." and is the note on every verse segment
of an on-device card. The bundled English is Pickthall (1930): README, "The
bundled translation is Pickthall, and why", `quran/quranIndex.ts` ~417, and
V's licensing check on `public/quran/english.json`. So every offline card
names the wrong translator, and one README says is not shipped.
`ui/settings/OfflineCapabilities.tsx` ~21 says the same ("The muṣḥaf and
Khattab’s translation ship with the app"; lane UI-1's area). A fix changes
card text only, not cache keys; stored cards keep the old note. Left unfixed.

**Parked, not fixed (2026-11-30, fix batch 2).** The owner parked the
on-device translator instead of fixing its gaps: it is hidden behind
Settings → About → Experimental features, off by default
(`AppSettings.experimentalFeatures`), and a profile set to it runs on the
default cloud provider while the switch is off (`runnableProvider`,
`translation/providers/registry.ts`; check P's `offline-parked`). The code
is kept. Only on-device cards carry the note, so with the switch off no new
card names the wrong translator. `OfflineCapabilities`' line «The muṣḥaf and
Khattab’s translation ship with the app» is still wrong with the switch off
(Pickthall is what ships) and is left as it is with the rest of this entry.
With the switch on, this entry holds exactly as written.

## 91. A whitespace-only ḥadīth piece becomes a segment (2026-11-26, by reading; fixed in fix batch 3, 2026-12-02)

Found by the review of lane B3's fix to 71. `pushProse` drops a span that is
only whitespace; `pushEntity` does not. The parser trims a block and
collapses its whitespace (`parsePage.ts`, `TextBuilder`), so a piece of
whitespace alone seldom arises from an imported block (it can where a stored
entity ends before a space and the selection ends one character later); a
piece of punctuation alone is the usual case (a selection that starts after
a matn's last word but before its closing «.» or «»»). It shows as a ḥadīth
segment of one mark, with the no-offline-source note, or, where the ḥadīth's
English is cached, with the part note and no English (since 115; from 73
until then with that whole English and «Quoted in part»;
the lookup is by the entity's whole text). Display only; nothing
reaches the model. Left unfixed.

**Fixed (fix batch 3, 2026-12-02).** Reproduced first in check H: a matn
block printed with a closing «.» after an entity that stops before it, and
one with a trailing space, each selected whole, gave a ḥadīth segment of
that one mark or space (three new expectations fail on the parent).
`pushEntity` (`translation/offline/segmentSelection.ts`) now leaves out a
ḥadīth piece with no Arabic letter (`letterFold` empty), as `pushProse`
leaves out whitespace. Only the on-device path reaches it: `passageCut`
(Sources' quotes) builds 'body' blocks, which never carry a ḥadīth entity.
Two consequences, both display only: an entry number that is a piece of its
own (a selection ending before the first letter, or a stored entity that
starts after the number) is no longer shown; and where a whole letterless
matn block stands in the middle of a selection, the prose on either side of
it is joined into one segment. One
existing expectation changed with it, on purpose: H's «73: a span with no
letter, its last mark selected» asserted the one-mark part segment this
entry is about; its point (from the review of bcc4da6) was that such a
selection never shows the whole verified text, and it now asserts that,
with no ḥadīth segment. H 387/387, V 1613/1613.

## 92. On a Windows checkout with `core.autocrlf`, the recorded checks fail on line endings (2026-11-26, measured; fixed in fix batch 2, 2026-11-30)

Found while running lane B3's checks on a Windows PC (Git for Windows, which
sets `core.autocrlf=true` in its system gitconfig). The checkout's text files
are CRLF, the records the checks compare against with them, and the checks
write LF: Q reported "FAIL: 1 entry differs … (every entry is equal; the
header or the formatting differs)" on an unchanged tree, and passed once the
clone was set to `core.autocrlf=false` and its files converted back to LF.
The repository has no `.gitattributes`. On the same PC, U fails on unchanged
main too, 143 of 294 files matching: 127 screenshots and 6 DOM files differ
(`reader-retranslate`, `settings--offline-downloading` and
`settings--offline-translation` at both sizes), and 18 screenshots the run
took are not in the record, which lists those screens' DOM but not their
images (`reader-hadith-sharh-*`, `settings--hadith-english-*`; any image
absent from a record that claims images counts as differing). Those 18 were
left out on purpose when their screens were baselined (7c23fda, 064e11c and
677c4df: "PNGs are left out", "not added", "HTML only"), so they fail on
every machine, and the 6 DOM files are the captures 7c23fda already names as
stale on main. Only the 127 screenshots point to this machine's renderer.
Measured against the record at 5e72107; lanes C and A2 have re-recorded U
since, and merged main fails here the same way (143 of 294). A fix could add
a `.gitattributes` (`* text=auto eol=lf`) or make the comparisons ignore CR;
U's dependence on the renderer is a separate question. Left unfixed.

**Fixed (fix batch 2, 2026-11-30).** Reproduced first on the owner's PC in a
fresh clone of the branch, made with Git for Windows' system
`core.autocrlf=true` (306 files written CRLF): on an unchanged tree Q failed
with "every entry is equal; the header or the formatting differs" and P with
"every scenario is equal; the header or the formatting differs". A
`.gitattributes` (`* text=auto eol=lf`, binaries marked) now makes every
checkout LF whatever the machine's git says; the one file stored CRLF in the
index (`scripts/probe-offline.mjs`) was renormalized in the same commit. A
fresh clone with the same system setting then wrote every text file LF, and
Q and P both passed there, identical to their records. An existing CRLF
checkout keeps its files until they are written again; the file's header
says how to convert one. U's part is 98.

## 93. The overrun check strips apparatus from sharḥ prose (2026-11-26, by reading; fixed in fix batch 3, 2026-12-02)

Found by the review of lane B3's fix to 75. `hadithQuotationOverrun`
(`retrieval/quotationOverrun.ts` ~80) runs `stripApparatus` over the
commentary that follows a quotation's closing mark, before deciding whether
words run on past it. The plan says the stripper is applied only to a matn
block or a `hadith` segment, never to sharḥ prose
(`docs/plans/hadith-text-matching.md`, Design 1); here the input is the
commentary part of a `hadith` segment, after its quotation. The isnād half
removes the tail from its start through a closer and keeps what follows; the
takhrīj half cuts what follows. The check only asks whether anything is
left, and the words it shows come from the unstripped text. The takhrīj
half changes its answer only where nothing stands before the formula; the
isnād half also where words do, since its opener may come up to 160 letters
in: «… ». وفي الباب عن النبي قال: الحديث» folds, unstripped, to words that
are reported, and stripped leaves «الحديث», which is accepted, so the
overrun is missed. It can also report one: «متفق عليه من حديث أبي هريرة رضي
الله عنه، وقال النووي: …» starts with a tail the check accepts, but the
isnād rule strips it through «النووي:», so what is left is reported as words
run on, and the takhrīj is quoted as commentary. Pre-existing; 75 widens it
to the vowelled forms of the same phrases. Not measured. Left unfixed.

**Fixed (fix batch 3, 2026-12-02).** Reproduced first in check V with the
entry's two examples: «… ». وفي الباب عن النبي قال: الحديث» was not reported
(null), and «متفق عليه من حديث أبي هريرة …، وقال النووي: …» was reported as
commentary. `hadithQuotationOverrun` now folds the tail as printed, without
`stripApparatus`; `isQuotedTail` accepts a tail that opens with a takhrīj
or a closing formula, so every tail V's list accepted before is still
accepted. The review of the fix found takhrīj forms the strip used to clear
and `isQuotedTail` did not know («فرواه», «رواهما», «أخرجهما»): it now
accepts, after «و» or «ف», any word that opens with «روا» or «أخرج»
(`TAKHRIJ_VERB`), which also takes «أخرجاه» (never cleared before) and words
such as «رواية» or «فاخرج», a miss at worst. A first version stripped «ف»
from every tail and so reported «في رواية …»; «ف» is now stripped only
before such a verb. «فمتفق عليه», which the strip also cleared, is still
reported (rare). V pins all five forms. A takhrīj followed by commentary is
still accepted whole (a miss, never a false alarm, as before). V 1621/1621
at the review fix; H, which does not test this function, unchanged.

## 94. A stored matn entity short of its block, with a cached ḥadīth, shows the tail twice (2026-11-26, by reading; fixed in fix batch 3, 2026-12-02)

Found by the review of lane B3's fix to 73. Since 71, the part of a matn
block that a stored ḥadīth entity does not cover is a ḥadīth piece of its
own. When that entity stops short of its block (stored before a re-parse moved
the text) and its verified ḥadīth is cached, a selection of the whole block
holds the entity whole: the card shows the whole verified Arabic and English,
then the block's tail again as a ḥadīth segment with the no-offline-source
note, so the tail's words read twice. That is for a sunnah.com record, whose
Arabic is the whole ḥadīth; with hadith-json, whose cached Arabic is empty,
the entity's segment shows its own span, and the tail reads once, as a
segment with the note under an English that already covers it. Before 71 the
tail went to the model.
Nothing reaches the model; the detector's entities span their block, so only
stale entities do this. Not measured. Left unfixed.

**Fixed with 95 (fix batch 3, 2026-12-02).** Reproduced first in check H:
an entity short of its block, the block selected whole with a cached
sunnah.com ḥadīth, gave two ḥadīth segments (the whole verified Arabic,
then the tail); with the dataset's English, the tail again under a second
note. In a matn block, a ḥadīth entity's piece now takes in the rest of the
block's share (`spanMatn`, `translation/offline/segmentSelection.ts`), so
the block is one ḥadīth piece, as under the detector's entity; the
entity's own offsets still decide whether the selection holds it whole.
Only the on-device cut has pieces (Sources' quotes have no matn blocks).
H 391/391 (two new for 94, failing before), V passes.

## 95. A verse that starts with a stored ḥadīth entity and runs past it drops the ḥadīth (2026-11-26, by reading; fixed in fix batch 3, 2026-12-02)

Found by the review of lane B3's record for 71 (b1a0d20). In
`segmentSelection`, a verse whose share starts at the same offset as a ḥadīth
entity's piece and ends after it sorts first (the longer piece), and the
ḥadīth piece, lying wholly inside it, is skipped: its segment, with its
verified English or its no-offline-source note, is missing from the card.
This is the skip 72 fixed for an exact tie, here for a verse that outruns
the ḥadīth. With the detector's whole-block entity a verse's share can never
outrun the ḥadīth's, so it needs a stored entity short of its block (94's
precondition). Nothing reaches the model. Pre-existing (61's skip and the
sort). Not measured. Left unfixed.

**Fixed with 94 (fix batch 3, 2026-12-02)**, by the same change: the short
entity's piece now spans the matn block's share, so a verse inside the
block can no longer outrun it. Reproduced first in check H (a verse from
the short entity's start past its end: no ḥadīth segment); now the ḥadīth
is on the card, whole, and none of the matn is offered.

## 96. A book printed without hamza or with alif maqṣūra keeps its isnād in the shingles (2026-11-26, by reading; fixed in part in fix batch 3, 2026-12-02)

Found by the review of lane B3's fix to 75. `stripApparatus` matches its
formulae letter for letter (75 adds marks, deliberately no letter variants),
so in a book that prints «النبى» or «رضى» with alif maqṣūra, or «ان»/«انه»
without hamza, those phrases neither open nor close an isnād, as on main.
The chain stays in the shingles where such a phrase is its only opener, or a
colonless «انه قال» its only closer: «قال:» and a bare «:» still close one,
and «رضي الله عنه» or «أن رسول الله» still open one. Folding every variant was
tried in 75 and made «أن
رسول الله» match the «ان» of «كان». A narrower fold could not: ى→ي alone, or a
hamza fold only at a word's start. Not measured. Pre-existing. Left unfixed.

**Fixed in part (fix batch 3, 2026-12-02): alif maqṣūra only.** Measured
first on the owner's book exports: in 9260, 33 matn blocks print «رضى الله
عنه» with alif maqṣūra; no matn block of any of his seven books prints a
bare «ان رسول الله», «انه قال», «النبى» or «اخرجه». Reproduced in check H
(«رضى الله عنه قال:» and «عن النبى … قال:» kept their isnād). `maqsura`
(`retrieval/sharh.ts`) lets the last yāʾ of «رضي» and «النبي» be written ى
in `ISNAD_CLOSER`; nothing else is folded, so H's «a bare ان رسول الله is
left as before 75» stands. On the 9260 matn blocks that print «رضى» (41 by
the broader count used): the isnād now comes off (their stripped text
shorter by 11 to 223 characters), and each is identified as before, by
text (`searchHadithText`) and by number (`findLocalHadith`). Cards (181 +
180, enrichment replayed): no change. The hamza is left for the owner: it
would need an anchored form, and his books do not print it. H 393/393 (two
new, failing before), V 1616/1616.

Lane B3 wrote 85–96 as 76–87 on its branch and renumbered them after lanes C
and A2 merged their 76–84 (+9: 76→85 … 87→96). Its commit messages before the
renumbering use the old numbers.

Lane B2's entries were numbered 76–81 on its branch, then 83–88 and 85–90
as lanes C, A2 and B3 reached main first with 76–82, 83–84 and 85–96. They
are 97–102 now: 76 is 97, 77 is 98, and 78–81 are 99–102, whichever of the
earlier numbers a lane B2 commit or note uses (83–88 and 85–90 map the same
way, in order). Commit subjects and messages keep the number they were
written with; the PR lists the mapping.

## 97. The online signal's window listeners go with the first unsubscribe (2026-11-26, by reading)

**Fixed in lane B2** (commit "76." (lane B2's first number for 97) on `claude/lane-b2-translation`; DECISIONS, lane B2: fixed with 62, at the owner's word).

Found by lane B2 while wiring 62. `subscribe` in `app/useOnline.ts` adds the
same two functions (`handleOnline`, `emit`) to `window` for every subscriber,
and `addEventListener` registers a given function once, so there is one
listener of each, shared. The first subscriber to unsubscribe (any screen
that reads `useOnline()` and closes: a sheet, the catalog) removes both for
every other one, and from then until a new subscriber mounts nothing hears
the browser's `online` and `offline` events. The signal is still right when
something re-reads it (the next render reads `navigator.onLine`), but a
screen left open does not update by itself. Not caused by 62 (the shared
`emit` behaved the same). Left unfixed.

## 98. Check U's record does not reproduce on the owner's Windows PC (2026-11-26, measured; DOM part fixed in fix batch 2, 2026-11-30, screenshots waiting for the owner)

Found by lane B2, which ran the checks on the owner's PC (Windows 11, Node
22.23.1, Playwright 1.63's Chromium 153). On clean `main` (`5e72107`), U
matches 143 of 294 files: 127 screenshots differ, as font rendering differs
from the Linux container where the record was made, and six DOM captures
differ — `reader-retranslate.html`, `settings--offline-translation.html` and
`settings--offline-downloading.html` at both sizes — for a reason not found
(their text shows nothing platform-specific). Q, P and D reproduce their
records exactly there. Also on that PC, git's system config sets
`core.autocrlf=true`, so a checkout turns the LF records into CRLF and Q
fails on "the header or the formatting" until the clone is set to
`core.autocrlf=false` and checked out again. So U can be re-recorded only in
the Linux container; on the PC it can only be compared with a dump of `main`
made there (`VERIFY_OUT`, as the script's header describes). The line-ending
part is FOUND_ISSUES 92 too (lane B3), found the same day. Left as it is.

**Partly fixed (fix batch 2, 2026-11-30).** U was run on this PC on main (in
a clone with LF files) and on the branch. On main the six DOM captures
failed as above; the reason is now found, and it is not Windows: 89a124b
(2026-11-21) renamed NLLB-200 «— better» to «— larger» and changed its size
and note, which every one of the six shows (the two Offline translation
captures list the models, as does the Retranslate menu), and U was not
re-recorded then. Their `.html` lines, and those of the screens this batch
changes (onboarding and onboarding--claude without the on-device box, the
About tab with Experimental features, the Retranslate menu without the
on-device models, and the new section's own capture), were rewritten from
this PC's dump, each diff read against main's first. A second run then
matched all 181 DOM files. The screenshots are the part left: of the
record's 125 PNG lines, 2 match here and 123 differ, by the renderer; making
U pass on this PC means changing what U compares, which is the owner's call
(DECISIONS, "Questions from fix batch 2"). 56 more PNGs the run takes have
no line at all: 54 left out by earlier lanes on purpose (as 92 says) and the
new section's 2; U counts a missing image as differing, so it fails in the
container too until they are written. The PNG lines of the screens whose
text changed (onboarding, onboarding--claude, reader-retranslate, and, since
89a124b, settings--offline-translation and settings--offline-downloading)
also need a container `--write-manifest`.

**Faster import (2026-12-02).** The crawl panel's text changed, so
`import-crawling.html` was re-hashed at both sizes (the DOM reproduces on
this PC), and `import-crawling.png` at both sizes joins the screenshots owed
to a `--write-manifest` run in the container. So, for the Library card's new
Source row, do `library.html` (re-hashed; with the two Source rows taken out
it hashes to main's record) and `library.png`. On this PC, clean `main`
(`9980fd5`) matched 194 of 386 files and the branch matched the same files
but those two DOM captures.

## 99. "Same provider and model" retranslates on the profile's, not the card's (2026-11-26, by reading; fixed in fix batch 2, 2026-11-30)

Found by the review of lane B2. The Retranslate menu's "Same provider and
model" (`ui/reader/TranslationCardView.tsx`) calls `onRetranslate()` with
no options, and `translate` then uses `providerId ?? activeProfile.providerId`
and `model ?? activeProfile.model` (`ui/reader/useTranslator.ts`): the
active profile's provider and model, not the card's. A card made on another
model, or on another profile, is retranslated on the profile's. Older than
lane B2; more visible since, as a fallback card names a model the profile
does not use. Left unfixed.

**Fixed (fix batch 2, 2026-11-30).** Reproduced first on the owner's data
with a probe built on the reproduction harness (a copy of its kept profile,
every model request aborted): a Claude Sonnet 5.5 card in book 9260,
Retranslate ▾ → Same provider and model, sent its request to Gemini
Flash-Lite 3.5, the active profile's model. The menu now passes the card's
own provider and model (`RetranslateMenu` in
`ui/reader/TranslationCardView.tsx`) — for a card a fallback model answered,
the model it asked for, through the same chain, as Translate the rest does
(DECISIONS, lane B2), so a Gemini card Haiku answered is not sent to Haiku at
a cost — a retired model moved to its successor
as a saved profile is (`successorModel`), and an on-device card is parked
like any on-device run while Experimental features is off. The same probe
then sent the request to Claude Sonnet 5.5. The card is still retranslated
under the active profile's prompt and version, as before: the menu item
names a provider and model, not a profile. Retry on a failed card
(`ErrorPanel`) still takes the profile's, as it did. Check P's Retranslate
scenarios are unchanged (each card there was made on the profile's model).

## 100. The session's request count leaves out retries and the fallback (2026-11-26, by reading; fixed in fix batch 4, 2026-12-02)

Found by the review of lane B2. `withCloudRequest` (`ui/reader/useTranslator.ts`)
counts one request per translation, under the provider that answered. A
translation's HTTP requests can be more: Gemini's 429 retries, the 503/500
retries (lane B2), a RECITATION split's halves, and each model the fallback
asked. On the free tier, where requests are the budget, the session line
undercounts. Left unfixed.

**Fixed (fix batch 4, 2026-12-02).** Reproduced first from check Q's record,
which holds every request each translation sent: `fallback.gemini.busy-then-flash-3.8`
sends four Gemini requests, `fallback.gemini.all-busy-then-haiku` twelve to
Gemini and one to Claude, `fallback.anthropic.529-then-haiku` four to Claude
(the SDK's two retries of each 529 among them), `gemini.translate.second-half-429`
six, `gemini.translate.recitation-then-halves` three, and the session line
counted one for each; `gemini.translate.max-tokens-twice`, two requests, it
counted as none (155). A translation now counts its requests as they are
answered: `TranslationProvider.translate` takes an `onRequest`, which
GeminiProvider calls after every POST that got a response (each 429 and
503/500 retry, the MAX_TOKENS retry, each part of a split) and which
AnthropicProvider hands to `anthropicClient`, whose client then wraps the
SDK's `fetch` option, called once per attempt, so the SDK's own retries
(FOUND_ISSUES 11) are counted too. `translateWithFallback` passes it on for
each model it asks, under that model's provider, and `translateOnCloud`
(cards and Reading mode's quick translations alike) counts each one in the
session line as it comes; the finished or failed translation then adds only
its usage and cost (`withCloudRequest`'s new `requests` argument, 0 there). A
request that never reached the service (no network) is not counted. Since one
translation can now be several requests, the line says "N requests" where it
said "N translations" (DECISIONS, "Questions from fix batch 4"). Confirmed by
check Q, which now passes every provider and chain scenario an `onRequest`
and fails the run unless its count, by provider, is the number of responses
the stub gave each host (asserted, not recorded: the record is unchanged,
the client with the wrapped fetch sending the same requests byte for byte);
with Gemini's call taken out, 62 scenarios fail. Check P re-recorded: its
session lines, and nothing else, changed in 98 scenarios, all saying
"requests"; in 27 the count is higher (and every later line of its group by
as much): a failed translation's requests (an HTTP 400 or 401 is one, a
reply cut off twice two), a RECITATION split's three, the fallback's busy
503s, Reading mode's failures and retries, and the Claude research pass's
two (`claude-external-lookup`: "2 requests, Claude: 2"). Still counted one each, as before, because
each is one request: a verified excerpt (`maxRetries: 0`), a vowelling, a
quick row's vowelling. Explain's and Sources' requests come in with 159. Word
gloss and QUL compile are not in the session line at all.

## 101. A RECITATION split loses the first part's raw text if the second fails first (2026-11-26, by reading; fixed in fix batch 4, 2026-12-02)

Found by the review of lane B2. In `GeminiProvider.translate`, when a part
after a RECITATION split fails before any whole segment has come back, the
error is thrown without the raw text of the parts before it
(`translation/providers/GeminiProvider.ts`, the catch around `this.stream`).
Free tier, so nothing is billed; but the text is lost, and since lane B2 an
overload there lets another model answer instead. Older than lane B2. Left
unfixed.

**Fixed (fix batch 4, 2026-12-02).** Reproduced first with two new check Q
scenarios on the code before the fix: a RECITATION reply with no whole
segment (`[ {`), then the first half rate-limited four times
(`gemini.translate.recitation-then-first-half-429`): the error's raw was
null. And the same split with the first half busy (three 503s) through the
fallback chain (`fallback.gemini.recitation-then-first-half-busy`): the
chain went on to Flash 3.8, which answered. The catch now throws the error
with every earlier part's text joined as its raw, the connection-drop branch
as well (it kept only its own part's). The same scenarios then gave raw
`[ {` on the rate-limit error, and on the overload, which with raw text on
it no longer starts the fallback: the card fails with that text and Retry,
four requests instead of eight. Whether a Gemini reply's text should stop
the fallback, as Claude's paid text does, is the owner's to say (DECISIONS,
"Questions from fix batch 4"). Q re-recorded for the two new scenarios
only; every other entry is unchanged.

**Narrowed in the review of 101 (fix batch 4).** As first fixed, a busy
first half after the split ended in a failed card where, before, another
model translated the passage: a worse outcome for the reader, for a
fragment like `[ {`. And a model further down the chain that hit the same
case was no longer stepped over when busy, rate-limited, not offered or
refused the key. The earlier parts' text now goes on the error only when
the error is not one the chain acts on (`actsOnChain` in
`GeminiProvider.ts`, the same four conditions as `whyPassed` and the
chain's start in `providers/fallback.ts`). So the rate limit and the
overload above behave exactly as before 101 (no raw; the overload falls
back, and Flash 3.8 answers), and a failure the chain does not act on keeps
the text: a new scenario, `gemini.translate.recitation-then-first-half-400`
(a request refused as invalid after the split), gives raw `[ {` with its
usage (155). The connection-drop branch is unchanged from the fix: its
error already carried raw text, so the chain already stopped there. Q
re-recorded for these three entries only. The text of a busy or
rate-limited half is therefore still lost; keeping it without stopping the
chain is option 2 of the owner's question.

## 102. A profile moved off a retired model misses the cache for passages already translated (2026-11-26, by reading)

Found by the review of lane B2, as a consequence of its migration, for the
owner to know. The model is part of the cache key (`cacheKeyFor`), so once a
profile on Flash 3.7 moves to Flash 3.8, selecting a passage it already
translated is a cache miss: a new request, and a second complete card beside
the Flash 3.7 one. The old cards are not stale (their own model is compared)
and are kept. As intended, not a defect.

## 103. The Qurʾān sheet sends a missing QUL resource to Reference works (2026-11-26, by reading; fixed in fix batch 4, 2026-12-02)

Found by the review of lane UI-1's tabs. `MissingResource`
(`ui/reader/QuranTabs.tsx` ~228) tells the reader, under the Qurʾān sheet's
QUL tabs, to "Download one from QUL in a browser and import it in Settings →
Reference works" ("Settings → Library → Reference works" since lane UI-1
named the tabs). QUL files are imported in the QUL resources section
(`ui/settings/QulResources.tsx`); Reference works holds dictionaries and
commentaries and says nothing of QUL. Its only caller is `QuranSheet.tsx`,
for a QUL resource. Both sections are on Settings' Library tab, which its
"Open Settings" button opens since lane UI-1, so the button lands on the
right tab either way. Pre-existing. Left unfixed.

**Fixed (fix batch 4, 2026-12-02).** Checked by reading: `MissingResource`
has one caller, the Qurʾān sheet's Translation tab when no QUL resource is
installed (its docstring, which said "when a tab exists but the resource
behind it is not installed", now says so too), and QUL files are imported only
in `QulResources`, whose heading is "QUL resources". The text now says
"Settings → Library → QUL resources". Text only; the button is unchanged.

## 104. Check U's screenshots of a tall Settings section are cut off (2026-11-26, measured; fixed in fix batch 4, 2026-12-02)

Found by the same review as 103. A section taller than the visible part of
Settings' scrolling area comes out of an element screenshot clipped at that
area's bottom edge; the .html is whole. On main the cut is at about 542 CSS
px at 960×600 (`settings--translation-profiles`, the glossary). Lane UI-1's
tab bar, above the scrolling area, moves it up to about 496 px, so such
PNGs show about 46 px less. The "Not captured" list in
`scripts/verify-markup.mjs` already records the case for
`settings--translation-profiles--claude.png`. Left as it is.

**Fixed (fix batch 4, 2026-12-02).** Reproduced first with a U dump of main
made on this PC (`VERIFY_OUT=.verify/markup/before`): 960x600
`settings--translation-profiles.png` is 1536×1478 px, the section's whole
size, but its content stops under the system prompt, at the scrolling
area's bottom edge, and the rest is the page's background; the
`settings-proxy-tab-*` captures, each a whole tab panel, are cut the same
way at both sizes. U now gives an element screenshot whose element sits in
Settings' scrolling area and is taller than its visible height a
screenshot style (`SETTINGS_UNCLIPPED`, Playwright's `style` option) that
stops that area scrolling, so the element spills onto the page and the page
scrolls instead; the page itself and the `.html` are untouched. A first
version gave the style to every element screenshot, and changed 67 PNGs:
text inside a scrolling box is anti-aliased differently, so sections that
fit changed too; it is now given to the tall ones only. Confirmed with a
second dump (`--compare` of the two): 368 of 386 files identical, every
`.html` among them, and 18 PNGs changed, each now showing its section or
panel whole (read: the profile section ends with "This profile runs on
Gemini"; the Data panel at 600x960 down to Published chapters' last line) —
listed in DECISIONS, "Questions from fix batch 4". Their lines in
`markup.sha256` (six of the 18 have one) were not re-recorded: the record's
PNG lines are the container's, which this PC cannot reproduce (98), so they
wait for a container `--write-manifest`. U against the record fails here as
on main, 194/386, every `.html` matching.

**The container re-record (the owner's answer, 2026-12-03: option 1).**
No PNG hash is written on the Windows PC; the owner runs these steps in a
cloud session (the Linux container, where all but two of the record's PNG
lines were written). They also do the re-record that item 98, Reading mode and the
faster import left owed, since all of them wait for the same run.

What is known here, measured on the Windows PC on 2026-12-03:

- Every `.html` line of the record matches `main` (193 of 193; the 55 that
  fix batch 4 changed on purpose were re-recorded from this PC on the
  branch that answered the questions, since DOM reproduces across
  platforms). So in the container no `.html` line should differ.
- The record's 125 PNG lines were written at six commits between
  2026-11-15 and 2026-11-18: `3b15ef3` (76 lines), `23bc734` (17),
  `5a141b6` (16), `da5d0f0` (10), `61ee5f4` (4) and `2d30f84` (2), as
  `git blame` on the record shows. Nothing has written a PNG hash since.
  The first five wrote theirs in the container. `2d30f84` is a merge made on
  this PC, and its two lines (`reader-rail-offline-cached.png` at both
  sizes) are this PC's hashes, as its message says; both are on the list
  below whatever the comparison found, since the container draws them
  differently. U was dumped on this PC at each of the six commits and at
  `main` (`e97fb41`), and each line's capture compared between its own
  commit and `main`, both drawn by this PC's renderer: 96 of the 125 differ
  (every visual change merged since its line was written, whether it
  changed the DOM or only a style), and 29 are byte-identical, one of them
  960x600 `reader-rail-offline-cached.png`. With that one added, 97 lines
  may differ, and the other 28 should still match in the container. (Run
  again after main with #52 was merged into this branch, `66331ca`, whose
  only change from main is this record and the docs: the same 96, and
  every `.html` line matching.) A few of the 97 (960x600
  `settings--library-transfer`, `settings--published-chapters`, 600x960
  `settings--library-transfer-exporting`) differ here only by a few dozen
  anti-aliased pixels with the same DOM, so they may not differ in the
  container; that is fine.
- 68 PNGs that U takes have no line in the record (54 left out by earlier
  lanes, the rest new captures since); U reports them as "not in the
  manifest", and the re-record adds them, as item 98 decided. Whether each is
  byte-stable in the container is not known: they were left out because they
  differed on this PC, not shown unstable there. Step 5 shows it.

The steps, from a cloud session in a clone of the repository:

```
git fetch origin && git switch -c claude/u-png-rerecord origin/main
npm ci
export LC_ALL=C                                         # one sort order for comm
# The 97 PNG lines that may differ, listed at the end of this entry (the
# only lines of FOUND_ISSUES.md that start with a capture's path):
grep -E '^(600x960|960x600)/[^ ]+\.png$' docs/refactor/FOUND_ISSUES.md | sort > expected.txt
wc -l < expected.txt                                    # 97
npm run verify:markup 2>&1 | tee u-before.txt          # FAIL is expected
# 0. The run finished. This must print one line, "FAIL — <n>/386 files match …":
grep -E '^(PASS|FAIL) — [0-9]+/[0-9]+ files match' u-before.txt
# 1. No DOM line differs, none is missing, none is new, and no recorded
#    capture is missing. This must print nothing:
grep -E 'missing from this run|differs: .*\.html$|not in the manifest: .*\.html$' u-before.txt
# 2. Every PNG that differs is in expected.txt. This must print nothing:
grep -oE 'differs: [^ ]+\.png$' u-before.txt | cut -d' ' -f2 | sort > moved.txt
comm -23 moved.txt expected.txt
# 3. Only then, write the record from a fresh run:
npm run verify:markup -- --write-manifest
# 4. The rewrite touched PNG lines only, and only those in expected.txt or
#    new. Both must print nothing:
git diff -U0 docs/refactor/phase2/markup.sha256 | grep -E '^[-+][0-9a-f]{64}  .*\.html$'
git diff -U0 docs/refactor/phase2/markup.sha256 | grep -E '^-[0-9a-f]{64}' | awk '{print $2}' | sort | comm -23 - expected.txt
# 5. A second, independent run matches the record it just wrote:
npm run verify:markup                                   # PASS — 386/386
```

If step 0 prints nothing (the run stopped, "FAIL — a capture could not be
taken", or the build failed), or step 1 or 2 prints anything, stop: nothing
is written, and what was printed goes to the owner. A PNG at step 2 that is
not in the list is a change this PC could not see; it is not explained here.
If step 5 fails, the files it names are not byte-stable in the container
(most likely among the 68 written for the first time): do not commit, and
report them. Otherwise commit `docs/refactor/phase2/markup.sha256` alone
("U: PNG lines re-recorded in the container, FOUND_ISSUES 104 and 98"),
open a PR saying how many lines changed and how many were added, and say
in this entry where it was done.

An earlier version of this section (2026-12-03, first commit) said the PNG
lines were last written at `f495025` and listed 64 lines from a comparison
with that commit: wrong, as its review found (f495025 only removed four PNG
lines), and it said the other 61 should still match, though 33 of them had
changed since their lines were written or hold this PC's hash. The list below replaces it.

The 97 PNG lines that may differ (`expected.txt`):

```
600x960/catalog-proxy.png
600x960/catalog.png
600x960/device-transfer-relay.png
600x960/import-crawling.png
600x960/import.png
600x960/library.png
600x960/onboarding--claude.png
600x960/onboarding.png
600x960/reader-batch-proposal.png
600x960/reader-biography.png
600x960/reader-hadith.png
600x960/reader-header.png
600x960/reader-meaning.png
600x960/reader-page-cards.png
600x960/reader-page.png
600x960/reader-quran-similar.png
600x960/reader-rail-offline-cached.png
600x960/reader-rail.png
600x960/reader-retranslate.png
600x960/reader-toc.png
600x960/receive-proxy.png
600x960/receive.png
600x960/settings--add-from-catalog.png
600x960/settings--api-keys.png
600x960/settings--device-transfer-exporting.png
600x960/settings--display.png
600x960/settings--glossary-2-terms.png
600x960/settings--hadith-source.png
600x960/settings--library-transfer-exporting.png
600x960/settings--library-transfer.png
600x960/settings--move-to-another-tablet.png
600x960/settings--narrator-profiles.png
600x960/settings--offline-downloading.png
600x960/settings--offline-translation.png
600x960/settings--published-chapters.png
600x960/settings--qul-resources.png
600x960/settings--qur-an-translation.png
600x960/settings--reading.png
600x960/settings--reference-works.png
600x960/settings--retrieval.png
600x960/settings--this-build.png
600x960/settings--translation--claude.png
600x960/settings--translation-profiles--claude.png
600x960/settings--translation-profiles.png
600x960/settings--translation.png
600x960/settings--verse-and-hadith-detection.png
600x960/settings--what-works-offline.png
600x960/settings--work-backup.png
960x600/catalog.png
960x600/device-transfer-relay.png
960x600/import-crawling.png
960x600/import.png
960x600/library.png
960x600/onboarding--claude.png
960x600/onboarding.png
960x600/reader-batch-proposal.png
960x600/reader-biography.png
960x600/reader-hadith-diagnostics.png
960x600/reader-hadith.png
960x600/reader-header.png
960x600/reader-meaning.png
960x600/reader-page-cards.png
960x600/reader-page.png
960x600/reader-quran-similar.png
960x600/reader-quran.png
960x600/reader-rail-offline-cached.png
960x600/reader-rail.png
960x600/reader-retranslate.png
960x600/reader-toc.png
960x600/receive-proxy.png
960x600/receive.png
960x600/settings--add-from-catalog.png
960x600/settings--api-keys.png
960x600/settings--device-transfer-exporting.png
960x600/settings--display.png
960x600/settings--glossary-2-terms.png
960x600/settings--hadith-source.png
960x600/settings--library-transfer-exporting.png
960x600/settings--library-transfer.png
960x600/settings--move-to-another-tablet.png
960x600/settings--narrator-profiles.png
960x600/settings--offline-downloading.png
960x600/settings--offline-translation.png
960x600/settings--published-chapters.png
960x600/settings--qul-resources.png
960x600/settings--qur-an-translation.png
960x600/settings--reading.png
960x600/settings--reference-works.png
960x600/settings--retrieval.png
960x600/settings--this-build.png
960x600/settings--translation--claude.png
960x600/settings--translation-profiles--claude.png
960x600/settings--translation-profiles.png
960x600/settings--translation.png
960x600/settings--verse-and-hadith-detection.png
960x600/settings--what-works-offline.png
960x600/settings--work-backup.png
```

## 105. The "no key yet" badges do not notice a key being saved (2026-11-26, by reading; fixed in fix batch 2, 2026-11-30)

Found by the review of lane UI-1's tabs. Settings → Translation's provider
cards (`ui/settings/TranslationSection.tsx`, "no key yet") and Ḥadīth
source (`ui/settings/HadithSourceSection.tsx`) read the key store
(`services/secrets.ts`) while rendering, and the store has no subscription.
So saving a key in API keys leaves "no key yet" showing on the other two
until they render again for another reason (leaving and re-opening
Settings, or a change in the app's context). Pre-existing on main, where the
three sections sat in one column. In lane UI-1's first commit every tab tap
happened to re-render them, which hid it; the second builds the tabs' contents
once, as main's column was, and it shows as before. Left unfixed.

**Fixed (fix batch 2, 2026-11-30).** Reproduced first with a harness-based
probe on a copy of the kept profile: with no Gemini and no sunnah.com key,
both saved in API keys, the Gemini card and Ḥadīth source's sunnah.com still
said "no key yet" while the keys were in localStorage. `services/secrets.ts`
now counts every save or clear and tells its subscribers (and hears another
tab's change through the `storage` event, registered once as `useOnline`
does since 97), and `app/useKeyChanges.ts` re-renders the two sections on
it. The same probe then showed both badges gone. Other readers of the store
outside Settings (the reader's no-key banner, which polls; CompileTab; the
ḥadīth sheet) are unchanged.

## 106. QUL resources and Ḥadīth English write sizes their own way (2026-11-26, by reading; fixed in fix batch 4, 2026-12-02)

Found by the review of lane UI-1's fix to 8, which they were not part of.
Settings → Library → QUL resources (`ui/settings/QulResources.tsx` ~230,
~285, and the totals ~297–306) and Ḥadīth English
(`ui/settings/HadithJsonResources.tsx` ~266, ~295) write a file's size as
megabytes with two decimals ("0.36 MB", "3.00 MB"), where everything 8
named now uses `formatBytes` ("365 KB", "3.0 MB"). The QUL per-file lines
date from the first commit (810b059) and its totals from 1ed3b24; entry 8
(2026-11-15) missed them, and Ḥadīth English came later (4946d07). Making
them match changes text the owner sees, and check U's
`settings--qul-resources`, `settings--hadith-english--imported`,
`settings-tab-library` and `settings-proxy-tab-library`. Left as they
are, for the owner.
(The QUL section's seed size, ~321, is a fixed approximate figure and is
not one of them.)

Related, pre-existing: `formatBytes` rounds before it changes unit, so it
reads "1024 KB" from 1023.5 KB up to 1 MB, and since 8's gigabyte step
"1024.0 MB" from 1023.95 MB up to 1 GB.

**Fixed (fix batch 4, 2026-12-02), at the owner's word in the batch's
order.** Reproduced first by reading the two sections (every size there is
`(bytes / 1_048_576).toFixed(2)` and " MB") and by running `formatBytes` on
edge values: 1,048,166 and 1,048,575 bytes gave "1024 KB", 1,073,699,881 and
1,073,741,823 gave "1024.0 MB". Every size in QUL resources (the file being
imported, each resource's line, both totals) and in Ḥadīth English (the file
being imported, each collection's line) now goes through `formatBytes`, so
check U's synthetic 3 MiB resource reads "3.0 MB" and the 64 KiB one "64 KB"
where they read "3.00 MB" and "0.06 MB". The seed's approximate size is left
as it was. `formatBytes` now picks each unit after rounding: the same values
give "1.0 MB" and "1.0 GB", and every value it gave before away from those
edges is unchanged (1,023 B, 1 KB, 64 KB, 369 KB, 3.0 MB, 1.4 GB, run before
and after). Check U's captures of the two sections change, as the entry
said they would.

Lane UI-1's entries were numbered 76–79 on its branch, then 83–86 after it
merged lane C, 85–88 after lane A2, 97–100 after lane B3, and 103–106
after lane B2. Commit messages before those merges keep the old numbers:
76, 83, 85 and 97 are 103; 77, 84, 86 and 98 are 104; 78, 85, 87 and 99
are 105; 79, 86, 88 and 100 are 106.
## 107. Marked text cannot be selected, and a selection across it loses it (2026-11-27, measured)

**Fixed on `claude/repro-harness`** (commit "107."), checked by S, which
reproduced it first: three new cases, and its existing «dragged across ~180
blocks» case, which failed as soon as one of those blocks carried an entity.

Found by the reproduction harness (`npm run repro`) on the owner's own copy of
book 9260, with the starter case "a name with «رضي الله عنه» attached".
`BlockText` renders every detected verse, ḥadīth, narrator and name in a span
with `role="button"`, and `index.css` made every `[role='button']`
`user-select: none`. The paragraph around it is `user-select: text`, but the
property is not inherited past an element that sets it. Measured in Chromium at
960×600 touch on the real book: a paragraph of 254 characters with one marked
name gave a selection of 234, a paragraph with a verse 134 of 153, and a
numbered ḥadīth's matn, which is marked from end to end, 0 of 213.

What that did. `peekSelection` and, for a selection inside one block,
`readSelection` take the text from `Selection.toString()`, which leaves
unselectable text out:

- a marked name selected for Biography gave an empty text, so the rail never
  came up;
- «عمر بن الخطاب رضي الله عنه», the name marked, was looked up as «رضي الله
  عنه» alone ("No entry for رضي الله عنه");
- no word inside a numbered ḥadīth could be given to Dictionary or Meaning;
- a passage selected inside one paragraph around a verse would be stored, and
  sent to the provider, without the verse (`translationRequestFor` sends
  `anchor.sourceText`).

A selection over several blocks was never affected: its text comes from the
stored blocks. None of the owner's cards is short of its range: every card he
made by selecting spans several blocks, and his single-block cards are whole
blocks from Translate all and "Translate the surrounding passage", which never
read a selection.

The fix is one CSS rule, `[data-block-id] [data-entity-id] { user-select:
text }`. `BlockText`'s comment already said that selection over and across
entities has to keep working. Not checked, because only the tablet can show
it: that a long press on a marked name, a verse or a numbered ḥadīth now
starts a native selection (and whether Android's own action bar then appears
where it could not before), that a tap on one still opens its sheet, and what
a tap on one does while a selection is already up. In Chromium a touch tap
still opens the sheet (the harness's `hadith` case on the real book, and check
R's click on a verse). U was not run for this change.

## 108. The rail counts a name's honorific among its words (2026-11-27, measured)

**Fixed on `claude/repro-harness`** (commit "108."), checked by S, which
reproduced it first (four cases on a block that names a person).

Found by the reproduction harness once 107 let a marked name be selected at
all. The rail offers Biography for a selection of one to five words
(`NAME_MAX_WORDS`, `ui/reader/selection.ts`), counted on the raw selection.
This kind of book writes a name with its honorific after it, and a touch
selection usually takes both: «عمر بن الخطاب رضي الله عنه» is six words, so no
Biography was offered for it, while «رضي الله عنه» alone, three words and no
name, was offered one. The lookup itself already drops the honorific
(`foldName`, `retrieval/narrator.ts`).

The rail now counts the words `foldName` keeps, which are the words that will
be looked up. A selection that is only an honorific has none and is offered no
lookup. A phrase of more than five words with an honorific inside it can now
count as five; the lookup then finds nothing, as it does for any phrase.

## 109. No root candidate for a wāw assimilated into a yāʾ (2026-11-27, measured)

**Fixed on `claude/repro-harness`** (commit "109."), on the owner's word
(2026-11-28: «The dictionary misses an assimilated root»). Checked by V, which
reproduced it first: ten expectations on single words, of which the seven that
ask for the new roots failed on the old code (1023 of 1030) and the three that
pin what must not move passed on both.

Found by the reproduction harness, on «بالنيات» in the first ḥadīth of book
9260, once 107 let a word inside a ḥadīth be selected. The Dictionary sheet
opens on (ن ي ء) and offers ب ي ت, ب ن ي, ب ل ي and others; (ن و ي), which
al-Miṣbāḥ has, is not among them. `rootCandidates` (`dictionary/roots.ts`)
strips «ب» and «ال», reduces «نيات» to three letters by dropping an augment,
and makes weak variants only where a radical was written as alif
(`weakVariants`: ء in second or third place becomes و or ي). In نِيّة the wāw
of the root is assimilated into the yāʾ and the doubling is a mark that
`normalize` removes, so no letter of the word points to it. The same holds for
سيّد (س و د) and ميّت (م و ت). Pre-existing.

The rule (`assimilatedVariants`), applied to the stems the affix stripping
already produced:

- a stem that is one letter, a yāʾ and a feminine or plural ending («ه», which
  is how `normalize` leaves ة; «ات»; «ت», the ة opened before a pronoun) gets
  C-و-ي and C-ي-ي: نيه، نيات، نيت give ن و ي;
- a three-letter stem with yāʾ in the middle gets C-و-C: سيد gives س و د, ميت
  gives م و ت, and قيل gives ق و ل.

`stripOnce` refuses an ending that would leave fewer than three letters, which
is why «نيات» never became «ني». That floor is left as it is, since it keeps
every other rule off two-letter remainders; the new rule matches the ending
itself. A bare two-letter word (طيّ، حيّ) is not covered: book 9260 has sixteen
distinct two-letter words ending in yāʾ, occurring 16,560 times, and 16,323 of
those are seven particles and pronouns (في، لي، هي، بي، كي، أي، ني). قوّة is a
different case and is not covered either.

The new candidates rank below every candidate the function already produced:
their rank is one more than the lowest rank present, so this holds whatever
the other rules rank. A root an older rule already offers keeps its rank.

**Two things beyond the candidates, which are the owner's to accept or
refuse.** Neither is in DECISIONS.

1. `Dictionary.lookup` showed the twelve best hits. «بالنيات» has sixteen
   before (ن و ي), so ranking it last alone would have left it cut, and the
   case failing. The lookup now shows the same twelve and, after them, any
   root that only this rule offered. So a long word can show thirteen or
   fourteen roots where it showed twelve. Nothing in the code limits that
   number; the measurement below is what says it is small.
2. The full-text search runs only when the root index has nothing. A word
   whose only hit is from this rule therefore opens on the guessed root, with
   no «No root matched directly» notice, where it showed the full-text list
   or «No entry found». This is the one place a word shows something
   different from before: 269 words of book 9260, below. The alternative, if
   the owner prefers it, is to let a hit from this rule alone not count as a
   hit and show it beside the full-text list; that is a further change to
   `lookup` and to the sheet, and was not made.

Measured on the owner's exports (2026-11-28; a scratch script, not kept):
al-Miṣbāḥ's 2,926 distinct roots (19 of them C-و-ي, 3 C-ي-ي) against every
distinct word of book 9260, 53,846 of them, the old `rootCandidates` and the
new one side by side.

- Words with a hit in the root index: 49,582 before, 49,851 after.
- Words with a hit in the root index whose first hit changed: 0. Whose twelve
  shown hits changed in any place: 0. No candidate was removed and none
  changed rank.
- Words that had no hit in the index and now have one: 269; 62 open on a
  C-و-ي or C-ي-ي root and 207 on a hollow one. 144 of them said «No entry
  found» before. The other 125 showed entries from the full-text search, and
  now show the root's entry instead of those. The 269 occur 4,126 times, of
  which «فيه» alone is 1,684 (it now opens on ف و ه), so that figure is not a
  count of words put right; سيد، ميت and نيته are 19, 32 and 24.
- Candidates added: 4,816, to 3,686 words; 0.089 per word over all words.
- Words that already had a hit and are offered more: 2,198 (2,349 roots, at
  most three for one word). 51 words now show more than twelve, at most
  fourteen.

The harness's `word-assimilated-root` passes (the sheet opens on ن ي ء as
before, with ن و ي the thirteenth root offered) and is no longer an explained
failure, in `local-data/cases.json` and in the finder that writes it.

Not verified. Whether the 269 newly resolved words open on the right entry:
they were counted, not read, and for the 125 a wrong guess now stands where a
full-text list stood («فيه» opens on ف و ه). Any book but 9260 and any
dictionary but al-Miṣbāḥ. The sheet with thirteen or fourteen roots on the
tablet in portrait: the roots wrap, and the harness's screenshot at 960×600
shows thirteen on one line. A word that had one hit and gains a second now
shows the row of roots where it showed none («قيل»); that was not looked at
on any screen. The Playwright checks and `npm run build` were not run: the
only check that opens the Dictionary sheet is R, on a dictionary of one root
(ع م ل). V builds its dictionary without the book's text, so no kept check
sees the full-text search being replaced. The measured figures rest on the
scratch script, which was not kept.

Seen while fixing, pre-existing, left as they are:

- README's «every hit returned» and the same words above `Dictionary.lookup`
  were not true before this either: the lookup cut at twelve, and still cuts
  every hit that is not from this rule.
- `ENDINGS` in `roots.ts` lists «ة», which can never match: the word has been
  through `normalize`, which turns ة into ه, before any ending is tried. A
  tāʾ marbūṭa is only ever removed as the pronoun «ه».

## 110. One ḥadīth under two chains of narrators is called two (2026-11-27, measured)

**Fixed on `claude/repro-harness`** (commits "110."), checked by H, which
reproduced it first on synthetic text (nine expectations; before the fix the
two that say one matn under two chains is one family, and is found as one,
failed). **The owner approved it on 2026-11-27** (DECISIONS, "Answered for the
reproduction harness"), which it needed: it changes what counts
as one ḥadīth, which `docs/plans/hadith-text-matching.md` Design 3.4 and
`docs/plans/hadith-short-quote.md` Design 3 define, both approved, as
`agreement` of the whole texts either way. It does not touch the answer of
2026-11-22 that a number never chooses between two families.

Found by the reproduction harness's `enrich` cases: 32 of the owner's cards,
their stored ḥadīth segments put through `retrieval/enrich.ts` again against
the ten imported collections. Of 58 segments citing a book and a number, ten
came back «This text matches more than one ḥadīth (Riyāḍ aṣ-Ṣāliḥīn 53; Ṣaḥīḥ
Muslim), so none is shown». In seven of the ten the contenders are one ḥadīth
in two collections.

`sameFamily` (`retrieval/hadithText.ts`) asks `agreement` whether either
entry's Arabic is found in the other, and `agreement` samples ten shingles
evenly across the whole of the first text. A Riyāḍ entry and its copy in
Muslim or Bukhārī each open with their own chain (11 of 62 words, and 18 of
95, for Riyāḍ 53 and Muslim's copy), so the shingles that fall there can never
agree. Measured: Riyāḍ 53 with Muslim's copy, 5 of 10 as wholes and 8 of 10
with both chains left out (`isnadEnd`); Riyāḍ 189 with Bukhārī's, 4 and then
6. The header of `hadithText.ts` already says such copies are «the same
ḥadīth, not an ambiguity».

The fix adds that second test: where the whole texts do not agree, the matns
past each chain are compared, if each has at least thirteen words
(`FAMILY_MATN_WORDS`: the shortest text `agreement` draws its full ten windows
from). The first version used `MIN_MATN_WORDS`, six; the review pointed out
that `isnadEnd` errs long, so a long report can be left with its closing
sentence alone as matn, and at six to twelve words a closing sentence shared
with a different report would have joined the two. H has that case. The test
only joins families the first test kept apart, and where it does, the text
search and the short-quotation search show one ḥadīth where they showed none.

Re-measured on the real files with the rule as it now is (`npm run
measure:short-quote`, 2026-11-27), Bukhārī under a random citation: 3 wrong of
1,008 accepted three-word phrases, 6 of 1,813 at four words, 3 of 1,864 at
five. `hadithShortQuote.ts` records 4, 7 and 4 for the old rule. The
measurement judges "wrong" with `sameFamily` itself, so the lower counts are
partly the wider family; the accepted totals are unchanged. On the owner's data five of the ten
now resolve, each to the right ḥadīth (Riyāḍ 53 four times, Riyāḍ 189 once),
and no segment that resolved before stopped resolving. The short-quotation
search (`hadithShortQuote.ts`) uses the same function and so the same rule.

Five stay ambiguous, and should on the text alone: Riyāḍ 316 and 370 are two
ḥadīth sharing a phrase (3 of 10, then 2 of 9); Riyāḍ 587 and Bukhārī 52, and
Riyāḍ 42 and Bukhārī's copy, are one ḥadīth in wordings too far apart for
either test (4 of 10 both ways); «لتكون كلمة الله هي العليا» has five
contenders. In two of those the model cited the very position the dataset has
the ḥadīth at (Bukhārī 52, Bukhārī 123), which the matcher does not use for a
collection whose numbers are not citable (the owner's answer, 2026-11-22).
Left as it is.

## 111. The dev server serves `local-data/` to the network (2026-11-27, measured)

**Fixed on `claude/repro-harness`** (commit "111."), for `local-data/` only.
Found by the review of the reproduction harness, by reading Vite's static
middleware; then measured: a probe file under `local-data/` came back with
status 200 from the dev server, and 403 once the rule below was in.

`npm run dev` is `vite --host`, and Vite serves any file under the project root
that `server.fs.deny` does not name. Its own list is `.env`, `.env.*`,
`*.{crt,pem}` and `**/.git/**`. The harness keeps the owner's real provider
keys in `local-data/keys.json`, so with the dev server running anyone on the
network could read them, along with the work backup and the book exports.
`vite.config.ts` now sets `server.fs.deny` to Vite's four entries plus
`**/local-data/**`. The harness's own server binds 127.0.0.1 and now refuses
the folder as well.

Until this is on `main`, the main checkout's `vite.config.ts` does not have the
rule: with real keys in `local-data/keys.json`, do not run `npm run dev` there.
The harness reads another path from `REPRO_KEYS`, for a keys file kept outside
the repository.

Left as it was, pre-existing: `fixtures/`, `qul/` and `hadith-json/` are under
the root too and are served the same way whenever the dev server runs. They
hold book and dataset text, not secrets; whether to deny them is the owner's
call (the build does not read them through the server).

## 112. «رضي الله عنهن» folds to a stray «ن» (2026-11-27, by reading; fixed in fix batch 2, 2026-11-30)

Found by the review of 108. `HONORIFICS` in `retrieval/narrator.ts` matches
«رضي الله عنه» with an optional «ما», «م» or «ا» and no word end after it, so
the feminine plural «عنهن» loses «رضي الله عنه» and keeps «ن» as a word of the
name: in `foldName`, for the biography lookup, the narrator match and, since
108, the rail's count of a name's words. Not measured. Pre-existing. Left
unfixed.

**Fixed (fix batch 2, 2026-11-30).** Reproduced first with a probe that ran
the app's own `foldName` (the dev server's SSR loader, as repro:find loads
it) over the owner's book exports: three real blocks, in books 10906 and
9260, folded a name before «رضي الله عنهن» with a stray «ن» («نساؤه ـ رضي
الله عنهن» → «نساوه ن»). `HONORIFICS` now takes «ن» among «عنه»'s endings
and requires the word to end there; the same probe then folded all three
without it, and «عنه», «عنها», «عنهما», «عنهم» fold as before. Check V gains
two cases beside the bracket one. A rijāl work's name index built before
this (`biography/names.ts` folds each title) keeps the old fold for a title
that carries «رضي الله عنهن» until the book is imported again; no such title
was looked for. `CLOSERS`' own «رضي الله عنه» is an anchor, not a fold, and
is unchanged.

Besides the name index, `foldName` builds narrator profile keys
(`biography/itqan.ts`, `taqrib.ts`) and narrator entity references
(`quran/detectEntities.ts`). Those are stored and keep the old fold until
the book or the rijāl work is imported or detected again; only a name with
«رضي الله عنهن» attached is affected. (Added after the batch's review.)

## 113. Claude's token limit leaves no room for its thinking (2026-11-27, measured)

**Fixed 2026-11-28**, the limit and the retry; the effort is left as it was
(see "The fix" below). Found by the reproduction harness's paid cases, on the
code as merged with lane B2.

`AnthropicProvider.translate` sizes `max_tokens` from the passage alone
(`maxTokensFor(targetText, 4, model)`: four output tokens for each estimated
token of Arabic, floor 2,048) and sends no `thinking` field. Claude Sonnet 5.5
thinks when the field is omitted, and thinking counts against `max_tokens`.
Measured on three of the owner's passages, each run once through the reader:

| first limit | first reply | second limit | second reply |
| --- | --- | --- | --- |
| 2,980 | 2,980 tokens, all thinking, `max_tokens` | 5,960 | 4,629, the answer |
| 3,244 | 3,244, all thinking, `max_tokens` | 6,488 | 4,936, the answer |
| 2,580 | 2,580, all thinking, `max_tokens` | 5,160 | 5,160, all thinking, `max_tokens` |

Every first request was spent whole on thinking and produced no word of the
answer; the code's one retry at double the limit then succeeded twice and
failed once ("The answer was cut off at the 5,160-token limit, even after
retrying with a larger budget"), after 0.088 USD. The first request is paid
for each time: 0.031 to 0.037 USD of a card's 0.086 to 0.092.

The owner's cards show the same from the day the profile moved to Sonnet 5.5.
Output tokens for each estimated token of Arabic: median 3.7 on his Sonnet 5
cards, where 3 of 105 exceed the first limit, and median 11.4 on his Sonnet
5.5 cards, where 63 of 82 do. A card cost 0.051 USD on average on Sonnet 5 and
0.068 on Sonnet 5.5, at the same price per token.

Two remedies, not exclusive. Room for thinking in the limit, as
`GLOSS_MAX_TOKENS` and `EXPLAIN_STRUCTURE_FLOOR` in `translation/models.ts`
already give two other calls (output is billed as generated, so a higher limit
costs nothing unused): that stops the wasted first request and the failed
card. And a lower `output_config.effort` for translation, which is what
decides how much the model thinks at all: 2,500 to 5,000 tokens a card at the
default, more than the answer. The second changes what a card costs and
perhaps how it reads, so it is the owner's to choose, with the comparison the
harness can run.

### The fix (2026-11-28)

The owner's instruction: "Long cards cut off at the output limit even after
retry (rerun-failed-card). Split the passage into parts automatically, or
raise the ceiling where the model allows it, so a long selection still
produces a complete card."

**The first limit has room for thinking.** `translateMaxTokens` in
`translation/models.ts`: the answer's allowance (`maxTokensFor`, unchanged:
four tokens for each estimated token of Arabic, floor 2,048) plus 16,000
tokens, or plus twice the answer's allowance where that is more, within the
model's ceiling. On the Claude models that think when the request has no
`thinking` field, which the claude-api skill's table (read 2026-11-28) gives
as every model the app can call but Haiku 4.5; Haiku 4.5 and a model not
listed get the answer's allowance alone. The measurements the sizes rest on,
from the owner's work backup of 2026-11-27 (82 Sonnet 5.5 cards, 105 Sonnet 5
cards, none with web lookup):

- What a Sonnet 5.5 card generated in the request that completed it, beyond
  3.7 tokens for each estimated token of Arabic (the Sonnet 5 median, so
  roughly its thinking): median 1,700, 95th percentile 3,340, largest 4,210.
  It grows with the passage, by about 2.1 tokens for each estimated token of
  Arabic over a base of about 590 (r = 0.68). The count leaves out any card
  that failed: the one failed card in the backup carries no usage. And a
  card that went over its first limit could complete only within double
  it, so the largest figures are the largest that fitted.
- The passage that failed (1,612 characters, 645 estimated tokens) spent
  5,160 tokens on thinking and had not finished: eight for each estimated
  token. That is the only bound there is on the upper end.

16,000 is about three times that 5,160, and the figure
`EXPLAIN_STRUCTURE_FLOOR` already uses for Opus 5.5. "Twice the answer's allowance" is
eight for each estimated token, the failure's own rate and about four times
the growth measured; it decides only above 5,000 characters, and the owner's
longest card is 3,466, so above that the rule is inferred, not measured.
Measured on Sonnet 5.5 only: that Opus 5.5 (at `high`), Haiku 5.5 and Fable
5.1 think no more than this is not known.

**The retry goes to the model's ceiling** (128,000 tokens on the current
models, 64,000 on Haiku 4.5), not to double. It stays one retry: a request cut
off is paid for in full and yields nothing, so climbing by doublings would pay
for each step. The passage is not split into parts: at the rates measured
(3.7 tokens of answer and 2.1 of thinking for each estimated token of Arabic)
128,000 tokens is a passage of some 55,000 characters, about sixteen times
the longest card, so no selection the owner makes needs it. A selection whose
first limit is already the ceiling (over about 26,700 characters) has no
retry, and still reports "even after retrying with a larger budget", as a
selection over 80,000 characters did before; that wording is left.

**What it costs.** Output is billed as generated and the model is not told
its limit (the claude-api skill: `max_tokens` "is *not* surfaced to the
model"), so a card that already completed in one request costs what it did. A
card that went over its first limit, 63 of the 82, no longer pays for the
request that was cut off: 0.031 to 0.037 USD of 0.086 to 0.092 on the three
measured, so over a third less, if the thinking is the same length when it
is not cut off. That saving is inferred; the one live run below is the only
measurement of it. What grows is the bound on a reply that runs away, which
none of the 190 cards with usage did (the 82, the 105 and three on Gemini;
the most any generated is 12,608 tokens, over two requests): for a short passage the first request may now
generate 18,048 tokens where it was 2,048 (0.18 USD on Sonnet 5.5, 0.36 on
Opus 5.5, 0.90 on Fable 5.1, 0.009 on Haiku 5.5), and the retry 128,000
where it was 4,096 (1.28, 2.56, 6.40 and 0.064 USD). A lower retry limit
would bound that at the price of a card that can again fail twice.

**Not changed: effort.** `output_config.effort` for translation is as it was:
each model's own default, and `high` on Opus 5.5. A lower effort remains
open and is the owner's choice. On Sonnet 5.5 the thinking is about half of
what a card generates (median 1,700 of 3,560 output tokens in the request
that completed it), so at 10 USD per million output tokens it is about
0.017 USD of a card at the median and 0.05 or more on one like the passage
that failed. The skill's guidance for Sonnet 5.5 is that `low` "skips
thinking on most simple requests" and that it is the starting point for
content generation; how much of that 0.017 a lower level saves on these
passages, and what it does to the translation, is not measured. The
harness's comparison is how to measure it. Changing effort does not change a
cache key.

**Gemini: looked at, not changed.** `GeminiProvider` sizes with
`maxTokensFor(targetText)` and retries once at double (ceiling 32,000). The
harness's comparison run sent 290 passages of the owner's to
`gemini-3.5-flash-lite`: every reply ended `STOP`, none reported
`thoughtsTokenCount`, none needed the retry, and the fullest used 53% of its
limit (median 28%). Gemini does not echo the Arabic, so its answer is the
smaller one. No failure to fix. Not measured: the other three Gemini models
offered (3.8 Flash, 3.6 Flash, 3.1 Flash Lite), and whether any of them
thinks against `maxOutputTokens`; Google's documentation was not read for
this.

**The check.** Three scenarios in check Q (`npm run verify:requests`), with
a canned model that thinks for a given number of tokens before it answers
and replies according to the `max_tokens` of the request it is answering
(thinking alone, `stop_reason: max_tokens`, when the limit ends inside the
thinking). Each asserts that the card completes and in how many requests, so
the check fails on the outcome, not only on a changed record:

- `anthropic.translate.thinks-before-answering`: the failed passage's size
  (1,612 synthetic characters) and 5,200 tokens of thinking. One request.
- `anthropic.translate.thinks-past-the-first-limit`: the same, 40,000 tokens
  of thinking, which is more than double the first limit. The first request
  is cut off, the retry completes the card; a retry at double would not.
- `anthropic.translate.long-selection-thinks-before-answering`: 10,000
  characters, thinking and answer at the measured rates. One request.

On the code before the fix the second reproduced the measured failure to the
word ("The answer was cut off at the 5,160-token limit, even after retrying
with a larger budget") and the other two sent a second request. Check V
gained eight expectations on the new sizing, one of them that every Claude
model offered gets the room; `maxTokensFor`'s own are as they were.

**Re-recorded**, with `-- --write`, in the fix's commit (LANES rule 4):

- Q (`docs/refactor/phase3/requests.json`): the 42 scenarios that send a
  Claude structuring request, in `max_tokens` alone (2,048 becomes 18,048;
  a retry's 4,096 becomes 128,000): 33 `anthropic.translate.*`, which is
  every one already recorded but `dig-deeper-stream-error-after-text` (it
  ends in its research pass), and the nine `fallback.*` in which a Claude
  model is asked. One of the 42, `anthropic.translate.max-tokens-twice`,
  also in its error message, which names the limit (4,096 becomes 128,000).
  `values.budgets` gains `translateMaxTokens` for each model and length. The
  three scenarios above are new. 136 entries are byte-identical.
- P (`docs/refactor/phase5/translate.json`): the 11 scenarios with a Claude
  request (`claude-translate`, `claude-external-lookup` and the nine
  `sharh-anthropic-*`), in `max_tokens` alone (2,048 becomes 18,048). 40 are
  byte-identical.

No cache key changes: `max_tokens` is not in `cacheKeyFor`, and no prompt,
profile version, provider or model string was touched.

**Live, once** (2026-11-28, `node scripts/repro.mjs --reuse --only
rerun-failed-card --cap 1`, the passage that had failed twice): one request,
`max_tokens` 18,580, `stop_reason: tool_use`, 2,495 input and 5,799 output
tokens, 5,215 written to the cache, 0.0838 USD, 20 segments, the passage
covered to its end. The run was capped at one request, so a second would
have been refused. Before: two requests, 7,740 output tokens, 0.088 USD and
no card.

**Not verified.** Any Claude model but Sonnet 5.5, live. A passage longer
than 3,466 characters, live. The retry at the ceiling against the real API:
it is exercised only by the canned scenario, and whether a request's
`max_tokens` counts toward an account's output-tokens-per-minute limit
before anything is generated was not confirmed (the rate-limits page could
not be fetched from this PC); if it does, a 128,000-token retry could be
answered 429 on a low usage tier. The research pass of "dig deeper" and
Explain's research pass keep their fixed `max_tokens: 8000`, which holds
their thinking too; neither was measured, and a research pass cut off there
is not an error: the structuring pass runs on whatever notes it left.

The reproduction harness's branch wrote 107–113 first as 97–103 and then as
103–109: lane B2 merged its own 97–102 first, and then lanes UI-1 and UI-2
their 103–106. Its commit messages before each merge use the numbers of the
time (97→103→107 … 102→108→112; 109→113).

## 114. Explain's structuring pass has no room for thinking but on Opus 5.5 (2026-11-28, by reading; measured 2026-11-29)

**Fixed 2026-11-29** (commit "114." on `claude/repro-harness`): the limit
has translation's room for thinking, and a reply cut off at it is retried
once at the model's ceiling (see "The fix" below). Effort is as it was.

Found by the review of 113's fix. `explainPhrase` sizes its second pass with
`explainStructureMaxTokens`: six tokens for each estimated token of the
phrase, floor 2,048, and a floor of 16,000 for Opus 5.5 alone
(`EXPLAIN_STRUCTURE_FLOOR`). A phrase is short, so on Sonnet 5.5, Haiku 5.5
and Fable 5.1 the limit is 2,048, and those models think before they answer
as 113 measured for Sonnet 5.5 in translation. Explain does not read
`stop_reason` on that pass and does not retry: a reply cut off inside its
thinking has no tool call and no text, and ends as "No structured
explanation was returned", after the research pass has been paid for.
Sonnet 5.5 is the model Explain runs on for the default Claude profile and
for a Gemini profile (`ANTHROPIC_EXPLAIN_FALLBACK_MODEL`). Not measured: the
owner's four explanation cards are all from Sonnet 5, and no Explain was run
on Sonnet 5.5 here. Pre-existing. Left unfixed when found (fixed
2026-11-29, below).

### Measured (2026-11-27 and 2026-11-29)

The reproduction harness's case `explain-again`: Explain on «الملائكة لتضع
أجنحتها لطالب العلم رضي بما يطلب» (book 9260, p. 103), Claude Sonnet 5.5,
the same phrase and library each time. From each run's `explain-again.json`
and the raw streams beside it:

| run | research pass | structuring pass | card |
| --- | --- | --- | --- |
| 2026-11-27T21-28-34 | 2,260 out (643 thinking), `end_turn` | limit 2,048; 764 out, no thinking, `tool_use` | complete |
| 2026-11-29T05-34-11 | 5,099 out (2,009 thinking), `end_turn` | limit 2,048; 2,048 out (389 thinking), `max_tokens` | error, parse |
| 2026-11-29T05-41-19 | 4,970 out (1,837 thinking), `end_turn` | limit 2,048; 2,048 out (711 thinking), `max_tokens` | error, parse |

Both failures read "No structured explanation was returned". Each cut-off
reply was a thinking block and then an `emit_explanation` call begun with no
arguments: one empty `input_json_delta` and then `max_tokens`. The rest of the
2,048, 1,659 and 1,337 tokens, was the tool's arguments, which the API does not
stream until a parameter is whole (the claude-api skill: by default it
"buffers and validates each tool-input parameter"), so nothing of the answer
arrived and nothing could be recovered from it.

So the limit was spent on thinking and on an answer longer than it allowed,
not on thinking alone as this entry first said. The answer follows the
research notes (4,889 and 4,809 characters of text in the failed runs, 2,193
in the one that passed), and the limit is sized from the phrase. The room the
fix gives covers both.

### The fix (2026-11-29)

- **The limit.** `explainStructureMaxTokens` in `translation/models.ts` is now
  translation's rule (FOUND_ISSUES 113), the one helper for both
  (`withThinkingRoom`): the answer's allowance as before (six tokens for each
  estimated token of the phrase, floor 2,048), plus 16,000 tokens or twice the
  allowance where that is more, within the model's ceiling, on the models that
  think unasked (every Claude model the app offers; not Haiku 4.5). A short
  phrase now gets 18,048 on Sonnet 5.5, Haiku 5.5, Opus 5.5 and Fable 5.1.
  `EXPLAIN_STRUCTURE_FLOOR` (16,000 on Opus 5.5 alone) is gone: the rule gives
  Opus 5.5 more, so it no longer meant anything; its reasoning is in the
  comment.
- **The retry.** `explainPhrase` reads `stop_reason` on that pass. After
  `max_tokens` it retries once at the model's ceiling (128,000 on the current
  models), and a second cut-off is a `truncated` error ("The explanation was cut
  off at the 128,000-token limit, even after retrying with a larger budget."),
  never a parse failure. What a cut-off reply streamed is kept as raw with the
  notes. Every reply cut off is retried, as translation's are: one cut off
  after its `explanation` parameter had streamed whole used to become a card
  with its sources missing, and now pays for the retry instead (not seen in
  the runs above, where nothing of the arguments arrived).
- **Not changed:** `output_config.effort` (the owner's choice, open under 113);
  the research pass. Its fixed `max_tokens: 8000` holds its thinking too, and
  the four runs used 2,260 to 5,099 of it, all ending `end_turn`. It is not
  sized from an answer's allowance, and a research pass cut off is not an
  error (the structuring pass runs on the notes it left), so 113's rule does
  not apply to it, and it is left. The same goes for "dig deeper"'s research
  pass in translation.

The claude-api facts this rests on (the bundled skill, read 2026-11-29):
Sonnet 5.5, Opus 5.5 and Haiku 5.5 think when the request has no `thinking`
field; "Thinking counts toward `max_tokens` even when its text isn't
returned" (its Sonnet 5.5 section); `thinking: disabled` is a 400 on Sonnet 5.5
and Opus 5.5, and forced `tool_choice` is a 400 on both; 128K output on Sonnet
5.5, Opus 5.5 and Haiku 5.5; and `max_tokens` is a ceiling "the model is not
aware of", so a higher one does not make it write more.

**What it costs**, at `PRICES`. Output is billed as generated, so an
explanation that fitted costs what it did. One that was cut off no longer
fails after its research has been paid for: the two failures cost 0.097 and
0.098 USD by the harness's count, and 0.27 to 0.28 by the API's final counts
(FOUND_ISSUES 131), for no card. What grows is the bound on a reply that runs
away: a short phrase's structuring request may generate 18,048 tokens where
it was 2,048 (0.18 USD on Sonnet 5.5, 0.36 on Opus 5.5 where it was 0.32 at
16,000, 0.90 on Fable 5.1, 0.009 on Haiku 5.5), and the retry 128,000 (1.28,
2.56, 6.40 and 0.064 USD). No cache key changes: Explain cards have none, and
`max_tokens` is not in `cacheKeyFor`.

**The checks.**

- V (`npm run verify`): six expectations. Sonnet 5.5's and Opus 5.5's limit
  for a short phrase (18,048), every Claude model offered gets it, Haiku 4.5
  stays at 2,048, a long phrase gets twice its answer within the ceiling
  (128,000), and the ceiling is above the first limit on every model offered,
  so the retry has somewhere to go. Four fail on the code before the fix; the
  three expectations they replace (Opus 5.5 at 16,000, the others on the
  usual sizing, a long phrase on the usual sizing) said what the old rule did.
  V cannot see the retry; Q and P do.
- Q (`npm run verify:requests`): three scenarios with 113's canned model that
  thinks before it answers, here sending none of the tool's arguments when cut
  off, as the measured replies did: `explain.thinks-before-answering` (711
  tokens of thinking, a 2,000-token answer: one structuring request),
  `explain.thinks-past-the-first-limit` (40,000 of thinking: cut off, and the
  retry at 128,000 completes it), `explain.cut-off-twice` (200,000: the
  `truncated` error, three requests). Each is asserted, not only recorded. On
  the code before the fix all three fail, the first with the measured failure
  to the word ("parse: No structured explanation was returned.").
- P (`npm run verify:translate`): `claude-explain-cut-off`, in its own group
  ("Explain on a Claude profile", last, so no other group's canned message ids
  move): a phrase selected, the rail's Explain, the research pass, the
  structuring pass answered with thinking and a tool call cut off at
  `max_tokens`, then the retry answered with the explanation. It asserts the
  limits (18,048, then 128,000), a complete card, and the three replies'
  output tokens on it. On the code before the fix it fails: the limit is
  2,048 and no retry is sent.

**Re-recorded**, with `-- --write`, in this commit:

- Q (`docs/refactor/phase3/requests.json`): the eleven Explain scenarios that
  reach the structuring pass, in that request's `max_tokens` alone (2,048
  becomes 18,048; on `explain.opus` 16,000 becomes 18,048): `tool-call`,
  `opus`, `research-pause-turn`, `structure-in-text`, `neither`,
  `cache-usage`, `research-out-of-turns`, `research-multi-text-blocks`,
  `structure-multi-text-blocks-neither`, `cache-usage-null-then-numbers`,
  `cache-usage-numbers-then-absent` (all `explain.*`). `values.budgets` in
  `explainStructureMaxTokens` alone, twelve values: the short text on the six
  Claude models that think unasked (2,048 or 16,000 becomes 18,048) and the
  medium one (48,000 becomes 128,000). The three scenarios above are new. 170
  entries are byte-identical, the translation scenarios among them.
- P (`docs/refactor/phase5/translate.json`): `claude-explain-cut-off`, new.
  The other 58 scenarios are byte-identical.

**Live, once** (2026-11-29, `node scripts/repro.mjs --reuse --only
explain-again --cap 4`, run `2026-11-29T06-03-04`): PASS, two requests. The
research pass 4,457 output tokens (1,567 thinking), `end_turn`; the
structuring pass sent with `max_tokens` 18,048, 1,991 output tokens (838
thinking), `stop_reason: tool_use`, one request; a complete card, 2,556
characters of explanation. Cost: 0.0912 USD by the harness's summary, 0.218
by the API's final counts, which is what the card shows (FOUND_ISSUES 131).
This run's reply would have fitted in the old 2,048 too, by 57 tokens: it
shows the new limit sent and the card completing, not the failure averted;
the two failures above are the evidence that it was needed.

**Not verified.** The retry against the real API (canned in Q and P only);
any model but Sonnet 5.5, live; whether a 128,000-token request counts
against an account's output-tokens-per-minute limit before anything is
generated (open under 113 too). That a cut-off reply's streamed text is kept
as raw: no check pins it, since every canned cut-off sends none of the tool's
arguments, as the measured ones did. An explanation card that fails `truncated`
shows its message as any other error does; that was not looked at on the
tablet.

## 115. Part of a ḥadīth carries the whole ḥadīth's English (2026-11-28, measured)

**Fixed 2026-11-28** (commit "115." on `claude/repro-harness`), on the card
path and on device, as the owner instructed (DECISIONS, "Answered for the
reproduction harness, 2026-11-28"). Found by the reproduction harness on the
owner's cards.

The owner's report: "Quoted ḥadīth fragments show the whole ḥadīth's English
(e.g. 8 quoted words carrying 32 words of English). Happens on the cloud path
with both Claude and Gemini; B3 fixed only on-device."

**What happened.** In `retrieval/enrich.ts` a `hadith` segment found by its
text (`enrichHadithByText`) or as a short quotation
(`enrichHadithByShortQuote`) was given the whole imported ḥadīth's English,
and, where the quotation covered under `QUOTED_IN_PART_BELOW` (0.9) of the
matn, the note «Quoted in part; this is the whole ḥadīth.» That was Q5 of
`docs/plans/hadith-text-matching.md`. Measured by putting the stored segments
of three of the owner's Claude cards through the lookup again (the harness's
`enrich` cases, no provider call), Arabic words quoted against English words
shown:

| case | quoted | English | the ḥadīth |
| --- | --- | --- | --- |
| part-0082tt | 8 | 32 | Riyāḍ aṣ-Ṣāliḥīn 1428 |
| part-0082tt | 10 | 65 | Riyāḍ aṣ-Ṣāliḥīn 314 |
| part-0b106p | 11 | 361 | Riyāḍ aṣ-Ṣāliḥīn 60 |
| part-0b106p | 6 | 361 | Riyāḍ aṣ-Ṣāliḥīn 60, again |
| part-002w5q | 4 | 140 | a ḥadīth of Ṣaḥīḥ al-Bukhārī, by a short quotation |

It was not the cloud path alone. Lane B3's fix 73 had made the on-device cut
(`pushEntity` in `translation/offline/segmentSelection.ts`) do the same on
purpose: the selected words, the whole ḥadīth's English, the same note. And
two routes showed the whole English under a few words with no note at all:
three words confirmed at the cited number by the old exact-number rule
(`shortQuoteHolds`, reached when the short search is ambiguous), and on
device a marked quotation of a few words selected whole, since `selectsWhole`
asks about the selection and not about the entity.

**The rule now.** A segment that holds only part of a verified ḥadīth keeps
the Arabic as the book prints it, has no English and no `source`, keeps the
reference it would have had (the matched number where the collection's
numbers are citable; the model's citation where it stands; else the
collection's name), and ends its note with `hadithPartNote`:

- «Part of Riyāḍ aṣ-Ṣāliḥīn 60. The English of the whole ḥadīth is not shown
  under part of it.»
- «Part of a ḥadīth of Ṣaḥīḥ al-Bukhārī. The English of the whole ḥadīth is
  not shown under part of it.» where the number is not citable.

The segment also carries `partOf` (the name in that note), a new optional
field of `TranslatedSegment`. `TranslationCardView` worded every ḥadīth
segment without English as "Translation unavailable" in an amber box, which
reads as a lookup that failed; for a segment with `partOf` it now shows
nothing between the Arabic and the note. Every other segment renders as
before. The model's own note, the by-text note, the short-quotation note and
"The model cited …" stay in front of the part note. The retrieval log's
entries are kept and gain a «shown» line.

What a part is (`retrieval/hadithShortQuote.ts`; the threshold is the
existing `QUOTED_IN_PART_BELOW`, 0.9, throughout):

- **Card, by text** (`textMatchIsPart`): the match covers under 0.9 of the
  matn (`coverageOfMatn`, the test the old note used) **and** the quotation
  has under 0.9 of the matn's words (`shareOfMatnByCount`: its words, the
  apparatus stripped, over the entry's words between its isnād and its
  takhrīj). Not `coverageOfMatn` alone, which the task first named and the
  first version of this fix used: its review asked how often that takes a
  whole ḥadīth's English away, and the measurement below answered.
- **Card, short quotation** (`shortQuoteIsPart`): under 0.9 of the matn by
  that count. Until now every short quotation was called a part without
  measuring, which cost nothing while a part still showed the English; a
  matn can be four words, and such a quotation keeps its English.
- **Card, three words at the cited number** (`findLocalHadith` with
  `shortQuote`): the same count.
- **The sheet** uses the same two tests for its «Quoted in part; this is the
  whole ḥadīth.», so it says it less often than it did: not for a whole
  ḥadīth the dataset words differently or prints with a takhrīj, and not for
  a short quotation that is the whole matn.

**Measured on the owner's Riyāḍ sharḥ** (2026-11-28, in the harness's
browser, counts only): each of its 1,654 numbered matn blocks searched by
text in the imported Riyāḍ, as a card's whole-ḥadīth segment is. 1,563 were
matched, 90 found nothing and 1 was ambiguous. Of the 1,563:

| | blocks |
| --- | --- |
| `coverageOfMatn` at or above 0.9: whole by the old test | 1,105 |
| under 0.9, with at least 0.9 of the matn's words: whole now, a part by the old test alone | 316 |
| under 0.9 on both: a part | 142 |

So the old test alone would have taken the English from 458 of the owner's
matn blocks, 316 of them whole by their count of words (counted, not read:
no block was compared with its entry by eye). The 142 have fewer words than
the dataset's matn (57 under half of it, 85 between half and 0.9): a long
ḥadīth printed over several blocks, or one the book prints shorter. They
were counted, not read one by one, so how many of them a reader would call
the whole ḥadīth is not known; each now shows «Part of Riyāḍ aṣ-Ṣāliḥīn N»
and no English on a card. Of the 458, 445 are confirmed by the number path,
which is what an on-device translation and a tap try first for Riyāḍ and
which does not measure (116): there those blocks show the English. The
count leans the other way too: `isnadEnd` errs long, so a long matn it
mistakes for chain can make a few words count as the whole, and the whole
English is then shown, now with no note (before, it stood under «Quoted in
part; this is the whole ḥadīth.»). 116 lists the ways the count can be
wrong in either direction.
- **On device:** the selection does not hold the entity's words
  (`selectsWhole`, unchanged), or the entity's own words are a part of the
  ḥadīth found for them (`entityIsPart`, from the same searches and the
  same tests: `findShortByReference`, `lookupByText`, `findLocalHadith`).
  The whole verified Arabic is never shown above a part.

**Unchanged.** A segment that holds the whole ḥadīth, as the tests above
measure it: its verified English. That is asserted on synthetic entries and
counted on the owner's Riyāḍ, not read on real text. The sheet a tap opens
still shows the whole ḥadīth, with «Quoted in part; this is the whole
ḥadīth.» where the tests call the matn a part (`HADITH_QUOTED_IN_PART`, now
the sheet's alone). The ḥadīth
invariant: nothing here reaches a model. The cost of a card: enrichment calls
no provider. Cache keys: no prompt, profile version, provider or model string
changed, so a card made before is still a cache hit and keeps the whole
English until it is retranslated. No schema change: `partOf` is a field of a
stored card's segment, and an older build that reads such a card shows
"Translation unavailable" above the note. Smaller things that follow: the
card filter no longer finds a card by words of an English it does not show,
"Copy English" copies nothing for a part, and a card with less text may open
as a popover where it opened as a sheet.

**What the owner loses.** His first Bukhārī test, three words of «إنما
الأعمال بالنيات» cited by number, was the case the short-quotation search was
built to give English to. It is still found and named, and now shows no
English: three words are a part of that ḥadīth.

**The checks.**

- H (`npm run verify:hadith-text`), synthetic words: 282 expectations.
  Against the parent commit's `src` 27 of them fail (255/282), among them
  "eight quoted words of a 32-word ḥadīth: the quoted words and NO English",
  which failed holding `english riyadussalihin 60` under «Quoted in part;
  this is the whole ḥadīth.» (Measured by putting the parent's `src` files
  back in the working tree and appending the six functions the new check
  imports and the parent lacks, `hadithNameForPart`, `hadithPartNote`,
  `stripTakhrij`, `shareOfMatnByCount`, `shortQuoteIsPart` and
  `textMatchIsPart`, as exports nothing in the parent calls; the check
  cannot be built against the parent unmodified.) It covers the card path by
  text (a citable collection and one that is not, 28 and 29 of 32 words
  either side of the threshold, two parts of one ḥadīth in one card, a
  whole ḥadīth whose entry ends in a takhrīj and one worded differently in
  three places), short quotations (a part, and a four-word matn quoted
  whole), the exact-number route, and the on-device cut (a selection of
  part, an entity that is itself a part, the whole).
- P (`npm run verify:translate`): the sharḥ groups assert, on every run and
  for both providers, that a part's segment has no English and no source,
  that its note ends with the part note, and that its card shows the note
  and no "Translation unavailable".
- V: the "owner's tablet case" now expects no English and the part note.

**Re-recorded** with `-- --write` in the fix's commit (LANES rule 4), P only
(`docs/refactor/phase5/translate.json`); 43 scenarios are byte-identical and
no request changed:

- `sharh-gemini-short-quote`, `sharh-anthropic-short-quote`: the card's
  ḥadīth segment loses its English and `source` and gains `partOf` and the
  part note, and the screen shows that; the scenario's description is
  reworded.
- `sharh-*-short-quote-ambiguous`, `sharh-*-imported-miss`, `sharh-*-tap`
  (six): only because each records every card made so far, the one above
  among them. The tap scenarios also hold the new scenario's card.
- `sharh-gemini-part-by-text`, `sharh-anthropic-part-by-text`: new. Nine of
  an invented entry's eighteen words, found by text.

Q, D and U were not re-recorded; Q passes against its record as it stands.
U was run on the owner's PC, where its screenshots never match: of its 179
HTML captures 173 match the manifest, among them every ḥadīth sheet (the
short-quotation one, whose «quoted in part» is now measured, included). The
six that differ are the Retranslate menu and Settings' two Offline
translation captures, at both sizes, screens this change does not touch;
they were not compared with the parent commit's, and are the six that 98
measured as differing on clean `main` on this PC.

**On the owner's data** (2026-11-28). The three `enrich` cases pass their
`partNotWhole` expectation; two still fail `citedHasEnglish` on a segment
that is not a part (a two-word quotation, and a text two ḥadīth share), as
they did before, which is another matter. `rerun-part-claude` and
`rerun-part-gemini`, once, capped at three provider requests: both pass, two
requests sent (Claude 1, Gemini 1), 0.0536 USD of Claude; that run was made
before the count of words was added to the text test, and was not repeated
(the three free cases were, on the final code, with the same result).
Claude's card has
the same two quotations as the stored one (8 and 10 words) with no English
and the part notes for Riyāḍ 1428 and 314. Gemini's has the second likewise;
its first ḥadīth segment holds 28 words, the quotation with commentary before
and after it, cited as Muslim 482, and is not found (the card says so, with
the overrun note): not this issue. The harness's judge no longer counts a
part as a cited ḥadīth that should have English.

**Not verified.** The tablet: how the note reads there in both layouts, on
an on-device card above all, which no check can make (P has no model). The
note is the card's only explanation for a part and is set at 11 px, up to
four sentences long on the short-quotation route. Real text: no whole or
partial ḥadīth of the owner's was read against its dataset entry, only
counted. Any collection but Riyāḍ: the count was not run on the sharḥ of
Bukhārī or Muslim. The on-device hook's own part (`useTranslator`, where the searches' answers
become `entityIsPart`) is typechecked and read, not run; H runs the cut and
the searches it is built from.

## 116. A ḥadīth confirmed only by its number is not measured as whole or part (2026-11-28, by reading; the rest needs the owner, fix batch 3)

Found while fixing 115. Three routes still show a whole ḥadīth's verified
English whatever share of it the segment holds, because nothing on them
measures that share:

- The text search itself where `isnadEnd` errs long on the entry
  (`coverageOfMatn` and `shareOfMatnByCount` both divide by what it leaves):
  six words and more of a long matn it mistook for chain can count as the
  whole. How often is not measured.
- The count of words 115 added (`shareOfMatnByCount`), found by the review of
  115's final version, by reading. A text match under 0.9 by what matched
  that the count calls whole shows the whole English with no note, where
  before 115 it carried «Quoted in part; this is the whole ḥadīth.» That is
  right for a whole ḥadīth, and wrong for a part whose count is swollen: the
  quotation is counted after `stripApparatus` alone, so commentary inside a
  model's segment counts (the text search accepts a segment with up to 40%
  of other words) and so does a chain the stripper does not remove. Twenty
  words of a 32-word matn with ten of commentary are 0.63 by what matched
  and 0.94 by count: whole. The entry's side can be cut short too: the
  takhrīj pattern cuts at the first formula anywhere in the entry and has no
  word end, so a mid-text «وفي رواية», «فأخرجها» or «رواها» ends the measured
  matn there. And the other way: a whole ḥadīth the book introduces with
  «أخرجه …» or «رواه …» is stripped to nothing on the quotation's side, counts
  as 0, and with under 0.9 matched is called a part and loses its English.
- The exact-number route for three words, again. `shortQuoteHolds` does not
  look past the isnād, and where `isnadEnd` runs to within three words of an
  entry's end the smaller measure is no more than the quotation, the share
  is 1, and the three words show the whole English with no note. (115's
  first version fell back to the whole entry's length there; the final one
  does not. Falling back on the short routes alone would close it.)
- `enrichHadith`'s sunnah.com route (a key is set, and neither the text
  search nor the short-quotation search returned a segment): the record is
  fetched by the cited number alone, and its Arabic replaces the segment's,
  so a few quoted words become the whole ḥadīth in both languages with no
  note.
- `findLocalHadith` by shingles (`agrees`): it asks how much of the book's
  words the dataset's entry holds, not the reverse, so four or five quoted
  words that the short search found ambiguous, or a longer quotation the
  text search refused, agree fully with a ḥadīth they are a small part of.
- On device, a cached sunnah.com record, or that same shingle agreement, for
  an entity that is itself a quotation of part of the ḥadīth, selected
  whole.

Each needs the quotation measured against the matn it was matched to, as
`textMatchIsPart` does for the text search, and for sunnah.com a decision on
whether a record fetched by number alone should replace the book's Arabic at
all. The owner has no sunnah.com key, so the first of the number routes does
not arise for him.

It also makes the two paths disagree for Riyāḍ. A card looks by text first;
an on-device translation and a tap go by the printed number first, and that
route never calls a matn of four words or more a part. Measured with 115: of
the 458 matn blocks of the owner's Riyāḍ sharḥ under 0.9 by what matched,
445 are confirmed by the number route, so the 142 that a card now shows as
parts mostly show the whole English on device. Which is right for a block
that holds, say, two thirds of the ḥadīth the dataset prints is the owner's
to say. Pre-existing as routes; the disagreement is new with 115. Left
unfixed.

**Fixed 2026-12-01 for the sunnah.com route** (on `claude/sunnah`; the
owner now has a key). A sunnah.com record — fetched by number or read from
the cache — is shown only if its Arabic agrees with the book's matn by
`agreement`/`agrees`, the test `findLocalHadith` applies at a cited number
(`sunnahRecordAgrees` in retrieval/sunnah.ts), on the card, the sheet and
the on-device cut alike. One that does not is dropped, logged, and the card
or sheet names it; the card tries the next citation. Still open: an agreeing
record's Arabic still replaces the segment's on a card, so a quotation of
four words and more that agrees is shown as the whole ḥadīth in both
languages, as the hadith-json shingle route shows its whole English; the
other routes in the list above are unchanged.

**The rest needs the owner (fix batch 3, 2026-12-02).** Each remaining
route trades one error for another (the short-route fallback suggested
above is what 115's first version did and dropped: it takes the English
from a genuinely short matn with a long chain). Options and a
recommendation in DECISIONS, "Fix batch 3", 116. Nothing changed.

## 117. Two ḥadīth entities with one reference share one on-device lookup (2026-11-28, by reading; parked 2026-11-30)

Found by the review of 115. `runOffline` in `ui/reader/useTranslator.ts`
keeps the text it looks up in a map keyed by the entity's reference, so two
ḥadīth entities with the same reference in one selection's range (a ḥadīth
printed whole and three words of it quoted again in the commentary) are
looked up once, with the words of whichever came last, and the cut gives
both the same answer: the same English, and since 115 the same
`entityIsPart`. A quotation can so be shown as the whole ḥadīth, or the
whole ḥadīth as a part. Not measured. Pre-existing. Left unfixed.

**Parked, not fixed (2026-11-30, fix batch 2).** The owner parked the
on-device translator instead of fixing its gaps: it is hidden behind
Settings → About → Experimental features, off by default
(`AppSettings.experimentalFeatures`), and a profile set to it runs on the
default cloud provider while the switch is off (`runnableProvider`,
`translation/providers/registry.ts`; check P's `offline-parked`). The code
is kept. Only the on-device path keys its lookups by reference, so with the
switch off no card is made this way. With the switch on, this entry holds
exactly as written.

## 118. A kept term is left without its gloss, and a glossary term rendered otherwise goes unremarked (2026-11-28, measured)

**Fixed 2026-11-28** (commit "118." on `claude/repro-harness`), as the owner
instructed (DECISIONS, "Answered for the reproduction harness, 2026-11-28").
Found by the comparison of the owner's cards with Gemini Flash-Lite
(`scripts/repro-compare.mjs`).

The owner's instruction: "Glossary post-processing, for every provider: after
translation, where a glossary term's Arabic appears in the English without
its gloss, insert "(gloss)"; where the model used a different English
rendering of a glossary term, flag it on the card. The comparison found
Gemini left 427 Arabic terms bare vs 95 in my cards."

**What was measured.** The glossary and the profile's rule 5 are text in the
system prompt, and nothing in the app looked at what came back. The
comparison counts, in the segments a model wrote, every run of Arabic script
kept in the English and whether it is followed by a parenthesis, is itself
the parenthesis after an English word, or has neither; and every glossary
term found as whole words in a segment's Arabic, and whether that segment's
English has the glossary's rendering. On the 180 cards whole in both
versions, from the stored results (`npm run repro:compare -- glossary`, no
provider call):

| | your cards | Gemini Flash-Lite |
| --- | --- | --- |
| Arabic terms kept in the English | 1,087 | 744 |
| with neither a gloss nor an English word before them | 104 | 469 |
| glossary terms found | 2,104 | 2,039 |
| rendered as the glossary says | 1,832 | 1,640 |
| exactly as written | 1,583 | 1,157 |

The owner's 427 and 95 are not these: the stored `measures.json` of
2026-11-28 02:03, the report's own percentages (63% of 744, 10% of 1,087) and
today's run all give 469 and 104. Where 427 and 95 come from was not found;
they may be of the count before the review's corrections (commit e0a2e49),
which was not run again.

**The rule** (`translation/glossaryPass.ts`, README "The glossary is applied
by the app, not only asked of the model"). On the card `translate` is about to
store, for a `prose` or `poetry` segment whose `source` is `model` or
`offline` and no other:

- *Kept.* A glossary term stands in the English as its Arabic in Arabic
  script, the run being that term and nothing else, or as the part of its
  English before the parenthesis (`adab` of `adab (proper conduct)`), in a
  segment whose Arabic has the term's letters.
- *Glossed.* A parenthesis follows the term; or the term is itself the
  parenthesis after the English: the comparison's two forms, by its own two
  tests, with a straight quote or markdown emphasis also allowed between.
  And a third the comparison does not have: the gloss's words stand within
  sixty characters, parentheses not counted.
- *Bare.* Neither, and not inside a parenthesis. Where a term is bare at
  every place it stands on the card, the gloss is added after the first:
  the glossary's parenthesis, or for an entry without one its English. Once a
  card, from the profiles' wording ("the FIRST time the term appears in the
  passage" in the owner's Gemini profile; the seeded rule 5 does not say how
  often) and the glossary's own notes ("Gloss on first use").
- *Another rendering.* A term stands in a segment's Arabic as whole words
  and that segment's English has neither its rendering (the whole English,
  the part before the parenthesis, the part inside it, or one of two
  alternatives separated by a comma, each without a leading article) nor the
  term in Arabic script. Flagged: the term and what the glossary gives. The
  English is not changed.
- *The note.* "Gloss …: X" gives the gloss (how a `(leave in Arabic)` entry
  has one; that clause itself is not read for the condition words below); "do not gloss" and "no gloss" forbid one; "when", "sense",
  "context", "sometimes", "depends" leave the entry out of both, since the
  pass cannot tell a sense. Any other note is not read.

**After the pass**, the same stored answers, the same count:

| the 180 cards whole in both | your cards | after | Gemini | after |
| --- | --- | --- | --- | --- |
| kept terms followed by a gloss | 791 | 806 | 233 | 482 |
| in parentheses after the English | 192 | 192 | 42 | 42 |
| with neither | 104 | 89 | 469 | 220 |
| glossary terms rendered as the glossary says | 1,832 | 1,832 | 1,640 | 1,642 |
| exactly as written | 1,583 | 1,588 | 1,157 | 1,295 |
| glosses the pass adds | | 16 on 12 cards | | 285 on 116 cards |
| of them after Arabic script | | 15 | | 249 |
| flags the pass raises | | 209 on 97 cards | | 333 on 126 cards |

So retranslating cards like the owner's own would add a gloss to about one
card in fifteen and put a flag line on about half. All 181 cards: Gemini 472
bare before, 223 after, 335 flags on 127 cards; the owner's figures are the
same, the one card not whole in both being a Gemini failure.

**Where the app's rule and the comparison's count differ**, so that neither
number is read as the other:

- The count's "with neither" is every run of Arabic, glossary term or not;
  the pass adds only what the glossary gives. Of the 223 that Gemini's 181
  cards still have bare, 107 are the ṣalawāt («ﷺ», which the glossary says
  to leave as the glyph, or the formula written out, whose entry is
  conditional), 36 are «تعالى» alone or after «رحمه الله» (its entry has no
  gloss to add), about 55 are other formulae whose gloss is a free note or
  that are not entries («والعياذ بالله» 21, «نسأل الله العافية» 10, «سبحانه»
  6, «والله أعلم» 4), and the rest are single words and misspellings. To
  have a `(leave in Arabic)` formula glossed, its note must begin
  "Gloss …:".
- The count takes the best form of each distinct run on a card; the pass
  decides per glossary entry, so «العبادة» bare beside «عبادة (worship)» is
  one bare term to the count and a glossed entry to the pass.
- The count's "rendered as the glossary says" does not move, by design:
  nothing is rewritten. (It rises by 2 for Gemini where an added gloss is
  also the rendering of another term in the same segment.) "Exactly as
  written" rises where `īmān` becomes `īmān (faith)`, which is the entry's
  English, and where «عبادة (worship)» now holds the entry's word.
- The count calls `faith` alone a miss for `īmān (faith)`; the pass does
  not flag it, because the profile says to use the English alone after the
  first time. It also does not flag an entry with a conditional note, a
  rendering that differs only by its article, or one of two alternatives.
  The count's misses on these cards (found less rendered: 272 and 399) are
  therefore more than the flags (209 and 333).
- A flag is by whole words and not by sense: the most flagged terms on the
  owner's cards are «عليه الصلاة والسلام» (34, mostly "peace and blessings be
  upon him" for the glossary's "peace be upon him"), «ذكر» (25, largely the
  verb), «خلاف» (16), «آية» (15, "verse" for "āyah"), «ملك» (12), «صبر» (11)
  and «تعالى» (10, "the Exalted" for `(leave in Arabic)`). Some are the
  model's choice and some are another word of the same letters; the pass
  cannot tell which, so the line is worded as a place to look.

**The checks.**

- V (`scripts/verify-parsers.ts`, "The glossary pass"): 74 expectations on
  synthetic sentences. A bare kept term gets its gloss, in Arabic and in Latin
  script, once a card; the two recognised forms and a gloss nearby are left
  alone; another rendering is flagged and the segment is the same object; a
  verse, a ḥadīth with or without a source, and English from the takhrīj
  table or hadith-json are the same objects though each holds a bare term and
  another rendering; «بر» is not found in «برهان» nor «عباده» as «عبادة»; the
  three readings of a note; a second run changes nothing and adds nothing,
  and the order the glossary is listed in changes nothing. Twenty of them
  are from the two reviews. The first found by running it that a
  transliteration ending in ʿ or ʾ was glossed inside the word («rukū
  (bowing)ʿ», since the fold drops those letters), and that a gloss added for
  one term could push another term's nearby gloss words past the sixty
  characters, so that a second run added a second gloss. A second review
  found the same at the very edge of the distance (the added gloss's own
  space still counted), and a gloss put between a kept term and a possessive
  or an underscore joined to it («عبادة' (worship)s»); V has those too.
- P (`scripts/verify-translate.mjs`): two groups, "the glossary pass, Gemini"
  and "…, Claude", each one scenario (`glossary-gemini`,
  `glossary-anthropic`): three synthetic glossary entries, a canned reply with
  one kept term bare in Latin script, one bare in Arabic script and a third
  rendered otherwise. The record holds the stored card and the screen; four
  assertions run every time (the stored English, `glossesAdded`,
  `glossaryFlags`, and which words the card marks). On the code without the
  pass wired in, the same two scenarios failed all eight.
- Q is identical: no request changes. D is identical (run): a card is a
  row, and the two fields are optional.

**P's record, re-recorded** (LANES rule 4). New: `glossary-gemini`,
`glossary-anthropic`. Changed, each only by `glossaryFlags` on its cards and
the flag line on its screens, with every request identical: `stale`, `block`,
`error-400`, `error-auth`, `error-truncated`, `error-network`,
`error-cached`, `retranslate-no-key`, `batch`, `batch-again`,
`busy-fallback`. Why: `stale` writes the glossary entry «تجريبي» = "for
testing" into that group, and no canned English there says "for testing", so
from `stale` on every card made over a block that has the word is flagged
with it. The other 42 scenarios are byte for byte what they were.

**Left as they are, known.** A gloss in the model's own words with no
parenthesis is not recognised, so the glossary's is added beside it. A
shared chapter's file carries `glossaryFlags`, undrawn; `share/buildBundle.ts`
removes what a reader should not hold (the cost), and whether the flags are
such is the owner's to say. The decisions the rule needed were taken from the
owner's instruction and the profiles' wording, not asked one by one (LANES
rule 3): DECISIONS lists each so he can object.

**Not verified.** The tablet: the dotted underline and the two 11 px lines
were looked at in Chromium at 960×600 and 600×960 (P's screenshots), not on
the device, and not in DuckDuckGo's WebView. The on-device path: `runOffline`
is wired the same way and typechecked, but no check here runs a downloaded
model (P's on-device scenarios fail before a card is made), so a card the
device makes was not seen with a gloss or a flag; V runs the pass on a
segment whose source is `offline`. A shared chapter: the flags are hidden
there by reading, not by a check. Sense: no flag on the owner's cards was
read against its passage beyond a handful per term.

## 119. Detected verse references are handed to verse segments in order, not by place (2026-11-28, measured)

**Fixed on `claude/repro-harness`** (commit "119."), checked by V ("Verse
segments are given the verse under their words") and by `npm run
repro:compare -- verses` on the comparison's 181 cards. The owner's order of
2026-11-28: "References must be matched to segments by position in the
selection, not handed out in order; a segment whose quotation doesn't match
its reference's text gets no English, only the Arabic and a note."

How. `passageFor` now also places every verse detected in the selection by
its offsets in the selection's text (`versesInSelection`, quran/
entityService.ts; a verse outside the selection's offsets, in a block it
shares, is not placed). `enrichSegments` finds each segment's words in that
text (`placeSegments`, retrieval/verseFit.ts: by its folded words, for Claude's
echoed Arabic and Gemini's pieces alike) and gives a verse segment, as its
candidates, the detected verses under its words (most words first), then the
model's own reference; an ambiguous detection comes after the model's. Each
candidate is fetched and its text checked against the words (`verseFit`; the
rule and its thresholds are in that file and in DECISIONS, 2026-11-29). The
first that fits is shown. None fits and all were fetched: the Arabic, no
English, no reference above it, and the note «These words do not match the
text of X, the reference given for them…», under the card's amber
"Translation unavailable". A candidate that could not be fetched keeps the
old "could not be retrieved" note. The list of references sent to the model
is unchanged (Q identical), and `quranFold` moved unchanged into
lib/arabic.ts so retrieval/ can use it without a cycle with quran/.

Measured with the verse check (the stored replies through the app's own
GeminiProvider and enrichment, the muṣḥaf as quran.com; its own test of
"the words quote the verse"): of the 65 segments the list had wrong, 56 now
show the verse under them, 5 show the Arabic and the note (no verse is quoted
under them: two allusions woven into commentary, two lone citations
«(غافر: ٣٦، ٣٧)», and «وقال:»), 4 are unavailable (a
range at their place: 120). None of the 37 cards shows another verse's text.
Of the 148 segments that were right, 146 keep their verse; one is a
paraphrase of 29:65 (two of its three words in the verse, far apart), now
the Arabic and the note; one, whose place and model reference are both the
range 1:5-1:6, is unavailable until 120 fetches ranges. 120 is the next
commit; the gap could not be closed in this one without fetching ranges.
Of the 40 segments that were unavailable, 30 now show a verse the model named
that fits its words.

Cards stored before this fix keep their verses until retranslated: the
cache key is unchanged, so selecting the passage again serves the stored
card (DECISIONS, 2026-11-29).

Found by the comparison of the owner's 181 cards with Gemini Flash-Lite's
answers to the same ranges, while asking why 27 of his cards have a verse the
new card lacks. Not a regression: his own cards show it in the same amount.
Recorded, not fixed; the owner asked for a fix only if it was a regression.

`enrichSegments` (`retrieval/enrich.ts`) shifts one reference off the list of
locally detected verses for each segment the model typed `quran`, in order:
the first verse segment gets the first reference, the second the second. The
list is de-duplicated (`quran/entityService.ts`, `knownReferencesIn`), covers
the whole blocks of the range and not the selection's offsets
(`ui/reader/translationSteps.ts`, `passageFor`), and includes ambiguous
matches. So one verse the model skips, joins, splits or quotes twice moves
every later reference onto the wrong passage, and the reference the model
itself gave, often the right one, is overwritten.

Measured on the Gemini cards, where the recorded request and reply give the
source words under every segment exactly: 64 of 220 verified verse segments,
in 37 cards, show the verified text of a verse other than the one printed at
that place (the fetched verse shares under half its words with the segment's
source words). On the owner's cards, by position between the neighbouring
segments and so less exactly: about 61 of 233, in 35 cards; 11 of his cards'
notes say so themselves ("the pre-identified reference … does not appear in
this passage"). Among the 45 verse segments his cards have and the new cards
lack, 7 are this, and in 6 of them Gemini's own reference was right.

The text shown is a published translation of a real verse, so the letter of
the scripture invariant holds; but it stands under words that are another
verse, with a verified label. A fix would give each `quran` segment the
detected reference whose words it stands on, and none where no detected verse
matches its words.

## 120. A verse segment with a range reference is never fetched (2026-11-28, measured)

**Fixed on `claude/repro-harness`** (commit "120."), checked by V and by `npm
run repro:compare -- verses`. The owner's order: "Fetch multi-verse ranges
verse by verse."

How. `verseKeysOf` (retrieval/quran.ts) names every verse of a reference:
«2:255-2:257» as detection writes it, «72:21-23» as a model may, a range
across a sūrah's end, at most 10 verses (the largest set on the 181 cards
was five). The detected verses under a segment are now one candidate, all of
them in reading order, so a segment the model made of four verses stands on
all four. Each verse is fetched by itself with `fetchVerse`, under the cache
key a single verse has always used, so the sheet and later cards share it;
the words are checked against the verses together (119's `verseFit`), and a
verse is shown only when at least two of its words (all, for a shorter
verse) are in the quotation: a detected range that reaches the next āyah by
a letter of the citation after it (130) or a model's range wider than the
quotation names verses that are not on the page. The segment becomes one
verified segment per verse, in order, the model's note on the first. A
passage is shown only when every one of its verses was fetched; one that
fails leaves the segment as before, its Arabic and the "could not be
retrieved" note naming the range.

Measured with the verse check on the 181 cards: of the 40 segments that were
unavailable, 39 now show their verses verified; one, a paraphrase of 9:119,
is the Arabic and 119's note. With 119, of the 65 the list had wrong 60 show
the verse under them and 5 the Arabic and the note; none of the 37 cards
shows another verse's text. Of the 148 that were right, 147 keep verified
English: two now show 3:190 where an ambiguous 2:164 yielded to Gemini's
3:190-3:191 (the words go on «لأولي الألباب», 3:190's), four show the two
verses under their words where they showed one (98:7 and 98:8, 8:45 and 8:46,
10:96 and 10:97, 1:5 and 1:6, the last the one 119 had left unavailable); the
paraphrase of 29:65 is 119's. 26 verses of detected or model ranges, in 23
segments, are not shown because the words do not quote them.

Found with 119. Not a regression. Recorded, not fixed.

Local detection gives `a:b-c:d` for a quotation that runs over more than one
verse (`quran/quranIndex.ts`), `enrichSegments` puts that reference on the
segment, and `fetchVerse` (`retrieval/quran.ts`) refuses anything that is not
`n:n` before making a request. The segment shows its Arabic with the "could
not be retrieved" note, which is the invariant doing its work, but nothing
was tried, and the note reads as a failed retrieval.

Measured: all 40 unavailable verse segments of the 181 Gemini cards (29
cards) carry a range reference; 12 are Gemini's own range, 25 a single verse
Gemini named that 119's step replaced with a range from the list, 3 a range
replaced by another range. On the owner's cards, 40 of 41 (28 cards). None is
a network failure. Among the 45 lacking segments, 12 are this.

A fix would fetch each verse of a range and show them in order, or at least
say in the note that a passage of several verses is not looked up.

## 121. A verse the app detected but the model did not mark stays model-translated prose (2026-11-28, measured)

**Fixed on `claude/repro-harness`** (commit "121."), in part, as decided
(DECISIONS, 2026-11-29); checked by V and by `npm run repro:compare --
verses`.

How. `enrichSegments` now also looks at the verses detected in the selection
that no verse segment stands on. One that the book marks as a quotation
(bracketed at both ends, or vocalised, half its letters or more carrying a
mark: `markedAsQuotation`) and that lies in a segment of the model's prose
is shown: where the prose is the quotation and at most 4 other words (a
lead-in, a citation), the segment becomes a verse segment through 119's path
and the model's English goes; where it is woven into longer commentary, the
model's English cannot be cut at the verse's words, so the prose stays as it
is with a note («This passage quotes Qurʾān X; its verified English follows.
The English here is the model's, which renders the verse as part of the
sentence.») and the verse's verified segments follow it («Quoted in the
passage above…»). One that cannot be fetched adds nothing; the note says its
English could not be retrieved.

**Not fixed, on purpose: the unmarked phrases.** A detection that the book
does not mark stays the model's prose with no note. On the 181 cards they are
89 detections in prose, ḥadīth or poetry under no verse segment (phase 1
counted 80 in prose alone, 365 words), nearly all four or five words,
detection's floor, and many not quotations at all: «كلمة الله هي العليا»
eight times is a ḥadīth's wording; «رضي الله عنه- ما» matched 58:22.
Showing a verse's English beside them would label commentary as scripture.

Measured with the verse check: every marked detection under no verse
segment, 26 of them, is now shown verified on its card: 23 prose segments
carry the note with 32 verified verse segments after them (a range shown
verse by verse), and one prose segment became a verse segment.

Found with 119. Not a regression: the app has never supplied a verse segment
on its own on the cloud path. Recorded, not fixed.

On the cloud path nothing makes a `quran` segment except the model. The
detected references reach the model as one sentence ("have already been
identified as A, B, C") with no positions, and reach `enrichSegments` only
for segments the model typed `quran`; what is left of the list is dropped.
The one place a detected verse becomes a segment by its own position is the
on-device path (`translation/offline/segmentSelection.ts`).

Measured by searching the prose segments for runs of four or more words of
any verse either card fetched: 66 passages, 366 verse words, in 40 of the 181
Gemini cards; 40 passages, 187 words, in 31 of the owner's. In the Gemini run
112 cards had a detected list (296 references); in 46 Gemini marked fewer
verse segments than the list holds, and 66 detected references were used for
nothing. Among the 45 lacking segments, 20 are this (10 of them four words or
fewer, a phrase of a verse woven into the commentary).

This is verse text carrying the model's English, which the scripture
invariant forbids in a segment marked as scripture and which the card does
not mark at all. A fix would split the model's prose segment at a detected
verse's own offsets, as the on-device path does.

## 122. A verified verse replaces all the numbered pieces Gemini named, and the other words leave the card (2026-11-28, measured)

**Fixed on `claude/repro-harness`** (commit "122."), checked by V, by `npm
run repro:compare -- verses`, and by P's new scenario `verse-by-place`
(recorded with this commit; no other scenario changed), which also takes 119
through the real reader: a verse segment Gemini gave 14:3 shows 14:2, the
verse under its words, from a canned quran.com, and a segment over
commentary typed as 14:2 shows its Arabic and the note. As decided
(DECISIONS, 2026-11-29).

How. A verified verse segment now shows the book's own words it stands on,
from its place in the selection (Gemini's pieces exactly; Claude's echo
placed and widened to its brackets, citation numbers and full stop), not the
muṣḥaf's text, which the verse's sheet still shows a tap away. Several verses
under one segment share its words out at the first word of each. Words
beyond the verse, from 8 on (`SPLIT_OFF_WORDS`), are a segment of their own,
the Arabic and a note («These words were in the model's segment for X but
are not the verse…»); fewer, the lead-in and the citation, stay with the
verse. A verse segment with no English keeps the book's words too. The one
exception is 121's verse shown after the prose that quotes it, whose words
are already on the card: it shows the muṣḥaf's text. The card's coverage is
measured after enrichment (useTranslator), so a word that left the card
would now show. It is measured on the passage's words as the card holds them
(`arabicForCoverage`, from the review): a verse shown after its prose is
left out (its words are counted in the prose, and its muṣḥaf text could cut
the passage's closing words apart, which would read as a card that stopped
early), and a ḥadīth is measured as the model gave it, since sunnah.com's
whole text may replace its Arabic.

A word that folds to nothing (a lone «ى» a piece cut from «تعالى» leaves) is
kept in a segment's place: dropping it was the one word the first version
of this lost.

Measured with the verse check on the 181 cards: coverage after enrichment is
no lower than before on every card, and no card's closing words that were
found before are lost after (it fell on 89 before this commit, where
a verse's text replaced the words under it); 10 verse segments had a run of
8 or more words beyond the verse, 110 words, now split off with the note.

Found with 119. Particular to the Gemini path; the owner's cards were not made
on it. Recorded, not fixed.

A Gemini segment's Arabic is the numbered pieces it names. For a verified
verse `enrichQuran` replaces that Arabic with the verse. Where Gemini's piece
numbers take in more than the verse, the other source words are in no
segment of the card. Measured: 12 right-verse segments in 11 of the 181 cards
lose 134 source words this way (8 or more each). Coverage is measured before
enrichment, so these cards still say 100%.

## 123. One ḥadīth printed twice with a word changed here and there is called two (2026-11-28, measured)

**Fixed on `claude/repro-harness`** (commit "123."), checked by H. The owner's
instruction, 2026-11-28: "A ḥadīth appearing twice in Riyāḍ (e.g. 316 and 370)
is refused as ambiguous. When all candidates are the same ḥadīth, show it.
Only stay silent when the candidates genuinely differ."

**The example is not a case of it.** Riyāḍ 316 («من أحق الناس بحسن صحابتي»)
and 370 («المرء مع من أحب») are two ḥadīth. The card they come from quotes a
third, «لا تغضب», with an opening in the commentator's own words; the six
words it shares with each of the two are that opening, «جاء رجل إلى رسول الله
فقال». Silence is right there, and stays.

**What is real.** Measured over the owner's Riyāḍ sharḥ (book 9260) with the
app's own modules in Node, each of its 1,654 numbered matn blocks searched
three ways as a card's segment is (the book's collection, then all ten): the
whole block, twelve words from the middle of its matn where it has fourteen
(1,435 blocks), seven words from its first third where it has nine (1,579). 50 searches of 4,668 ended "matches more than one ḥadīth". Read
one by one, in 19 of them every contender is the same ḥadīth (two of the
three whole blocks: printed 600, which is Riyāḍ 599 and 608, and printed
1613, which is Bukhārī's file 1438 and 2881); in 31 the contenders are
different ḥadīth sharing a sentence (the shahāda, the tahlīl, «ثلاثة لا
يكلمهم الله», «ليلني منكم أولو الأحلام»).

`sameFamily` (`retrieval/hadithText.ts`) compares four-word windows, ten of
them sampled, as wholes and (110) as matns. One changed word spoils the four
windows that hold it, and a ḥadīth printed twice differs by a word every few
words: Riyāḍ 599 and 608 have 16 of the 20 words of the longer matn in common
in order and 5 of 10 windows; Bukhārī 1438 and 2881, 29 of 38 and 5 of 10.

**The fix** is a third test, asked last: the longest common subsequence of
the two matns' words is at least three quarters of the LONGER matn
(`FAMILY_ALIGNED_SHARE`, `alignedShare`), each matn having at least thirteen
words past its chain (the floor 110 set). Of the longer, so that a short
report lying whole inside a long one stays apart.

**Measured, the same 4,668 searches and the 75 ḥadīth segments of the
harness's 32 cards, before and after:**

| | before | after |
| --- | --- | --- |
| ambiguous, all contenders one ḥadīth | 19 | 12 |
| ambiguous, contenders differ | 31 | 31 |
| a different ḥadīth chosen, of the choices read (125; 37 were not read) | 10 | 10 |

Seven searches now resolve, each to the block's own ḥadīth (printed 147 twice,
600, 1185, 1613 three times). What else a join changes was not counted on
the searches that already chose a ḥadīth: a wider family lets a model's
citation stand as the reference when it is within ten of any member
(`enrich.ts`), and adds to the count the sheet shows as «the same matn
appears N more times in this collection». None of the 31 genuine ambiguities resolved and
no search that chose a ḥadīth chose another. No card segment changed: the
five of the owner's that are one ḥadīth refused as two are further apart than
the line (Riyāḍ 587 and Bukhārī 52 share 0.71 of the longer; Riyāḍ 42 and
Bukhārī 3021, 0.62; Riyāḍ 8 and Bukhārī 123, 0.33; Bukhārī 2928, 3036 and
4237, 0.53 to 0.59; Nasāʾī 1307 and 1308, 0.51). They stay silent.

Three quarters is a choice, not a derivation. Of 39 pairs labelled by reading
the contenders above, the closest two different ḥadīth with thirteen words
each share 0.50 (Riyāḍ 543 and 997). Across the ten files, a seeded sample of
4,000 entries gave 13,519 pairs sharing three rare windows of matn; 2,453 are
one family already, and of those kept apart 125 share 0.70 to 0.75, 97 share
0.75 to 0.80 and 87 more. Thirty were read, ten from each of those three
bands: all thirty are one ḥadīth. That is a sample. 0.70 would also resolve
the owner's card of Riyāḍ 587; the line was not set by it. Every share in
this entry is a full longest common subsequence computed by the measurement
script, not the shipped `alignedShare`, which stops at the ratio of the two
lengths when that is already under the line.

**What the test can join that the others could not.** It needs no run of four words in common: at the floor, two matns of
thirteen words agreeing on ten of them in order are one family, wherever the
three others fall. Families are unions, so a third entry within the line of
two others joins them whatever those two share. And one ḥadīth here means
the same words: two companions' reports of one sentence are one family, as
they already were for the window tests, and the one shown is the member the
matcher prefers (most of the quotation covered, then the book's own
collection). The sample of thirty was drawn from pairs sharing three rare
windows; two entries that meet only as holders of a three-to-five-word
quotation are outside it, and for that search the evidence is the unchanged
`measure:short-quote` counts alone. "Contenders that differ stay ambiguous"
is true of the 31 measured, not a guarantee.

**Not put to the owner.** He asked for the outcome. The rule, and three
quarters as its line, are this session's and are recorded for his answer in
DECISIONS ("Answered for the reproduction harness, 2026-11-28"), as 110's
rule was.

The short-quotation search uses the same function. `npm run
measure:short-quote` after the change: 3 wrong of 1,008 accepted three-word
phrases, 6 of 1,813 at four words, 3 of 1,864 at five, the counts 110
recorded.

**Rejected, measured.** Letting an ambiguity among the book's own and the
cited collections be settled by the wider search (a third entry that agrees
with both): of three book searches it resolved, two joined different ḥadīth
(Riyāḍ 349 with 350, and 793 with 1835). Ending an entry's chain at the
Prophet's first mention wherever it falls (`isnadEnd`), which finds dialogue
ḥadīth such as Riyāḍ 1357: it named the owner's «لا تغضب» quotation "Part of
Riyāḍ 316", and 24 searches that were right found nothing.

**The check.** H, 292 expectations (282 before): two printings of one
invented matn with six of thirty-two words changed are one family and a
quotation both hold is found with one repetition; nine changed words stay
apart; a shorter report whose words all lie in the longer one stays apart;
a different ḥadīth holding the same eleven-word run is still ambiguous. With
the new test switched off, two of them fail (290/292).

**Not verified.** The tablet's time for the comparison: it is quadratic, is
asked only of matns within a quarter of each other's length, and was not
timed there. Any book but the Riyāḍ sharḥ. V was not run on this commit alone;
it was run on the branch with 123 and 124 both in: 1138/1138.

## 124. A citation with words around it is not read, so its collection is not searched first (2026-11-28, measured)

**Fixed on `claude/repro-harness`** (commit "124."), checked by V. Found
while answering the owner's item 3 of 2026-11-28 ("Bukhārī/Muslim/Tirmidhī
references with no English … Find and fix the cause"). It is the one wiring
fault found; it is not why those segments have no English (the table under
"Why the segments have no English", below, says why).

**What happened.** `parseHadithReferences` (`retrieval/sunnah.ts`) splits a
reference on «;», «,» and "and" and reads each part only if the whole part is
a collection's name and a number. The model writes more than that: «Ṣaḥīḥ
al-Bukhārī 5671; Ṣaḥīḥ Muslim 2680 (narrated by Anas)» lost Muslim to the
parenthesis; «cf. al-Bukhārī 2966, Muslim 1742» lost Bukhārī to «cf.»;
«Ṣaḥīḥ Muslim 2144 (the ḥadīth of Anas …)» named nothing. Measured on the 75
ḥadīth segments of the harness's 32 cards: 44 carried a citation that was
not read, 10 of them none at all. What follows from an unread citation: its
collection is not among those searched first by text; no short quotation is
looked for near its number; and where nothing is read the card ends «sunnah.com
requires an API key, which is not set in Settings», which is not why (three
of the owner's segments, all three citing an imported collection).

**The fix.** A part that is not a bare citation is searched for a known
collection's name directly before a number (`NAME_THEN_NUMBER`). A range, a
volume and page, a thousands group and a lettered number still name nothing,
and a name that ends a person's («Anas ibn Mālik 12») is not a collection.
Its first version was not as strict as it said: the review found that
«Ṣaḥīḥ Muslim 32:6180» was read as Muslim 32 (the old parser read nothing
there), which with a sunnah.com key is fetched and shown unchecked. A
book-and-ḥadīth pair, two numbers in a row and a count now name nothing as
well, and a name after a hyphen («ʿAbd al-Malik») is a person's (commit
"124. Review"). Still read where the old parser read nothing: «Imām Mālik
12», as the Muwaṭṭaʾ. Only the first citation in a part is read.

Left as it was, and older than 124 (found by the review, by reading): a
reference is split at its commas before anything is read, so «Ṣaḥīḥ Muslim
45, ḥadīth 2680» names Muslim 45, a book number, in the bare form as in
prose. With a key that is fetched unchecked (116); without one the text must
still agree.

What else a newly read citation does, all of it after the text has agreed:
within ten of a member of the matched family it stands as the card's
reference in place of the collection's name; a Riyāḍ or Forty number may
settle an ambiguity (the owner's answer of 2026-11-22); and an ambiguity
beside a cited collection that is not imported goes on to the reference
path. `repro-find` proposes more cards as "cited".

**Measured, the same 75 segments, after 123 and then after this:**

- «لا تتمنوا لقاء العدو», four words, cited «cf. al-Bukhārī 2966, Muslim
  1742»: found as a short quotation in Bukhārī (the file's 2844, 122 below
  the cited number) and shown as «Part of a ḥadīth of Ṣaḥīḥ al-Bukhārī». It
  is that ḥadīth.
- Three segments that the judge did not count as cited now are, and their
  notes say which imported collection was searched and that nothing matched.
- One segment is worse off: eighteen words of
  «من حلف على يمين صبر», cited «Ṣaḥīḥ al-Bukhārī 2416; Ṣaḥīḥ Muslim 138
  (reference to be verified …)», were «Part of a ḥadīth of Ṣaḥīḥ al-Bukhārī»
  while Muslim went unread, and are now «This text matches more than one
  ḥadīth (Ṣaḥīḥ Muslim; Ṣaḥīḥ al-Bukhārī)». The two are one ḥadīth, 0.54 of
  the longer in common, too far apart for 123's line. No English either way.
- One segment keeps its ḥadīth under another name: Riyāḍ 54, cited with
  «al-Bukhārī 6094, Muslim 2607» as well, is now «Part of a ḥadīth of Ṣaḥīḥ
  Muslim», because Muslim's copy holds more of the quoted words and is now
  searched beside Riyāḍ's.
- No segment gained or lost English, none was given a different ḥadīth, and
  the 4,668 searches of book 9260 (123) are unchanged: they cite nothing.

With a sunnah.com key a citation that is now read is also fetched there by
its number alone (116). The owner has none.

**The check.** V: twenty expectations beside the parser's existing ones
(1149 in all, run with this commit). Six must name what they cite, four of
them the model's wordings from the owner's cards; the parser before 124
(68d97d2) gets all six wrong (run against it). Fourteen must name
nothing. Eight of the twenty came from the
review, and the first version of this fix (28a394c) fails 7 of those
eight (run against that commit's parser).

**Why the segments have no English.** The harness's test profile had all ten
collections imported (its run prints them), so none of this is missing data.
After 123 and 124, 29 segments of 20 cards cite one of the nine books by
number and show no English. Each was searched for in all ten files by loose
word overlap as well as with the app's matcher, and read:

| cause | segments |
| --- | --- |
| The book's words are not the files': a misprint, a slip, one word changed in six or eight, or the commentator's own retelling, abridgement or joining of two pieces | 11 |
| One ḥadīth in wordings too far apart to be called one, so "matches more than one" (123: 0.33 to 0.71 of the longer) | 6 |
| A short quotation whose cited number cannot be used: Muslim's file follows no offset, Tirmidhī's runs seventy ahead (127) | 4 |
| Not in any of the ten files in those words | 3 |
| Under three words or twelve letters | 2 |
| A dialogue ḥadīth («قال … قال») read as chain of narrators (125) | 2 |
| The book's verse references inside the quotation (126) | 1 |

None of the 26 that are in the files is a whole ḥadīth: each is a quotation
of part of one, and a part shows no English by the owner's rule (115), so
finding them would change the note and not the English. The "ḥadīth at and
around number N are different ones" note is true each time, and in none of
those is the number the obstacle: the quotation does not agree with the
entry at the ḥadīth's true position either, the two pieces of the dialogue
ḥadīth excepted. Case by case: `explained` in the owner's `cases.json`.

**Not verified.** P and Q were not run: no request and no card in their
scenarios carries such a reference (by reading their fixtures' references,
not by running). The tablet: nothing to see but the notes.

## 125. A quotation that opens with a narrative formula is given a different ḥadīth (2026-11-28, measured)

Found by 123's measurement. Older than this branch. **Fixed on
`claude/verse-fragments`** (commits "125."), as the owner ordered on
2026-11-29: "125, the matcher choosing the wrong ḥadīth (at least 10 of
3,459): list the cases you can find, and fix what's fixable. Where the choice
stays uncertain, show "Show the full ḥadīth" only when the match is
confident; otherwise show the candidates' numbers and let me pick, rather
than opening one that may be wrong." The fix is a test of confidence and a
picker. **What the search chooses does not change**: no rule was found that
makes a wrong choice right without loosening a floor (below). The rules
chosen for the owner are in DECISIONS ("Decided for 125, 2026-11-29").

**The cases.** Measured with the app's own modules in Node over the owner's
Riyāḍ sharḥ (book 9260), the 4,668 searches 123 describes (each numbered matn
block whole, twelve words from the middle of its matn, seven from its first
third; Riyāḍ first, then all ten collections), which make **3,466 choices**
(3,459 before 123), and over every ḥadīth segment of the owner's 193 stored
cards (the work backup of 2026-11-27): 210 segments, **110 choices**. The
right entry of a block is the Riyāḍ entry at its printed number, or within
ten of it, that agrees with its text (1,600 blocks); for the other 54, the
entry within fifteen holding most of its words in order (inferred). Every
choice outside the right entry's family was read, 31 in all (28 of blocks
whose entry is confirmed, 3 inferred): 21 are the same ḥadīth elsewhere (one
of them, printed 956, the report as Riyāḍ 21 quotes it, «وفي رواية»; this
entry counted it apart before, 32 in all) and **10 are a different ḥadīth**,
the ten this entry listed. On the cards no wrong choice was found: all 110 were read in short
form (the quotation beside the chosen entry's words, the citation, any
rival), 27 in full. A case-by-case table is in the owner's
`local-data/results/hadith-125.md`.

| printed / query | chosen | right | why |
| --- | --- | --- | --- |
| 581, whole block | Jāmiʿ at-Tirmidhī (file 1542) | Riyāḍ 580 | A |
| 1026, 12 words | Riyāḍ 128 | Riyāḍ 1026 | A |
| 1211, 7 words | Riyāḍ 1212 | Riyāḍ 1211 | C |
| 1438, 7 words | Riyāḍ 318 | Riyāḍ 1438 | A |
| 1439, 12 words | Jāmiʿ at-Tirmidhī (file 3552) | Riyāḍ 1439 | A |
| 1452, 7 words | Riyāḍ 716 | Riyāḍ 1452 | B |
| 1463, 12 words | Riyāḍ 1446 | Riyāḍ 1463 | C |
| 1494, 12 words | Riyāḍ 921 | Riyāḍ 1494 | A |
| 1891, 12 words | Riyāḍ 1881 | Riyāḍ 1891 | C |
| 1892, 7 words | Jāmiʿ at-Tirmidhī (file 2622) | Riyāḍ 1892 | A |

The whole block is the app's own input; the nine excerpts are the
measurement's (a slice can start inside «صلى الله عليه وسلم» or take in the
«قال رسول الله» before a matn), so the rate on cards is not measured by them.

**The causes.**

- **A, six.** The narrative formula («قال رسول الله», «سمعت رسول الله يقول»,
  «يا رسول الله») is chain in the right entry and matn in the rival.
  `isnadEnd` reads the right entry's chain to the end of the formula, so the
  quotation has five words of its matn and is refused (`MIN_MATN_WORDS`).
  The rival opens «وعنه», «وعنها» or with an ordinal («الثاني عشر: عنه»),
  which `CHAIN_OPENERS` does not hold, or the quoted words are a second
  report inside an entry («وبهذا الإسناد عن النبي قال»), or a name list
  with no link word ends its chain after one word; the formula then counts
  as its matn. In 581 the book's misprint (فزروها) also ends the run early.
- **B, one.** An excerpt of the formula alone, matched in an entry whose
  file text repeats the honorific damaged («وسلمي الله عليه وسلم»).
- **C, three.** A sentence two different ḥadīth hold, the right entry's file
  text a word off («لا» for the book's «ولا», a missing «إلى», a fused
  «مالا»), so the other holds more of the quotation.

None is a merged family picking a member by collection rank, a numbering
offset or a short quotation.

**Rules measured and rejected** (against the 3,466 and the 110):

| rule | wrong → nothing | newly wrong | right → nothing | cards |
| --- | --- | --- | --- | --- |
| a match needs 3 matched matn words that are not the formula | 2 | 0 | 5 excerpts, and 1 ambiguous | 0 |
| … 4 | 4 | 0 | 26, and 2 ambiguous | 0 |
| … 5 | 6 | 0 | 92, and 3 ambiguous | 0 |
| … 6 | 7 | 0 | 234, and 9 ambiguous | 4 parts lose their match |
| `isnadEnd` reads «وعنه», «وعنها» and an ordinal head as chain | 1 (1026 moves to Musnad Aḥmad file 116, not read) | 0 read | 13 | 0 |

Not one turns a wrong choice into the right one: in six the right entry is
refused by `MIN_MATN_WORDS`, and accepting it would loosen that floor; in
three it is never a candidate (one four-word window). The first rule at 3 is
safe, but it leaves block 581 with nothing where the picker below offers
Riyāḍ 580, so it was not committed either.

**The fix: confidence.** `findHadithByText` (`retrieval/hadithText.ts`) now
counts, for each candidate, the matched matn words that are not the
narrative formula (`proofWords`; the formula is the speech verbs, «يا»,
«النبي» and «رسول الله», not «أن» or «عن», which a matn uses as words), and
returns `confident` and `alternatives`. A choice is confident when the
chosen has at least `CONFIDENT_PROOF_WORDS` (8) such words and no candidate
of another family the search accepted matched within
`CONFIDENT_MARGIN_WORDS` (2) of it. On the card path a third test is asked
of a part (`citedElsewhere` in `retrieval/enrich.ts`): no Riyāḍ or Forty
citation whose own entry, confirmed by the quoted words at the cited number
(`findLocalHadith`), is another ḥadīth. A short quotation is confident where
its entry lies inside the cited collection's window, which `chooseShortQuote`
already requires of every match. Eight, not six: at six (`MIN_MATN_WORDS`)
two of the ten stayed confident (1211 and 1463, six and seven words), at
seven one (DECISIONS records the choice).

**The fix: the picker.** A part that is not confident keeps no whole ḥadīth
behind "Show the full ḥadīth". It carries `hadithChoices` (optional, on the
segment; `types/entities.ts`): the chosen, then the alternatives (a rival of
another family, or an entry refused for too few words past its chain,
`MIN_MATN_WORDS`, its other measures not asked, each within two
words) and the confirmed citation's entry, one per family, at most four,
each with its name as a part note gives it (the number only where it is
citable), its position in the file where it is not, six of its own Arabic
words from where the match ends there, and its dataset English
(`retrieval/hadithChoices.ts`). Its `partOf` is «a ḥadīth not identified with
confidence», its reference the model's as it came (the matched number is the
uncertain thing), and its note «Part of a ḥadīth the search could not
identify with confidence; the closest is … The English of a whole ḥadīth is
not shown under part of it.», which is all a build older than this shows.
The card (`TranslationCardView`) shows under the note one 44 px button per
candidate: the name, «position N in the file» in muted text where the number
is not citable, and the six words. A tap opens that ḥadīth's English under
«The whole of …: your choice», with the sentence that it was picked by hand
and is not a translation of the quoted words; a tap on it again closes it.
The pick is kept on that card alone (`hadithPicked`, through `putCard`: no
cache key, other card or stored ḥadīth changes), so it is there after a
reload and when a popover becomes the bottom sheet; a retranslation sets the
segment afresh and loses it. In a shared chapter the owner's pick is shown as
«the owner's choice», and what a visitor opens as not his. The sheet's search
(`lookupByText`) carries the same candidates and the on-device cut offers
them on a part. A whole ḥadīth found with a choice that is not confident
shows its English as before (46 of the 1,428 whole-block matches that show
English; none on the cards).

**Measured, before and after** (the same 3,466 choices and 110):

| | before | after |
| --- | --- | --- |
| wrong choices that open a ḥadīth's English directly (all ten are parts: one tap behind the toggle) | 10 | 0 |
| card parts with the toggle | 96 | 67 (60 by text, 7 short quotations) |
| card parts offering candidates | 0 | 29 (26 one candidate, 2 two, 1 three) |
| whole-block parts with the toggle | 154 | 137 |
| whole-block parts offering candidates | 0 | 17 (581 and 16 right) |
| twelve-word excerpt parts with the toggle / candidates | 1,126 / 0 | 810 / 316 |
| seven-word excerpt parts with the toggle / candidates | 695 / 0 | 0 / 695 |

Of the ten, seven pickers offer the right ḥadīth beside the wrong one; for
1211, 1452 and 1463 the right entry was never a candidate, so the picker
offers the wrong one alone, labelled as uncertain. A picker offering one
candidate is the reader's warning and choice, not a second opinion. On the
cards the 29 are all right choices by reading: the cost of eight words.

**The checks.**

- **H** (`npm run verify:hadith-text`): 330 expectations (307 before). The
  search: the formula shape gives the rival, not confident, the refused entry
  offered; eleven words one entry holds, confident; a rival of another
  family within two words, not an ambiguity and not confident; seven words
  past the formula not confident, eight confident; nothing chosen never
  confident. The card path: an uncertain part's candidates in order, names,
  positions (none for Riyāḍ, kept apart for Bukhārī), six of each entry's
  own words, the model's reference, the note word for word; a confident part
  as before; a Riyāḍ citation confirming another entry makes it uncertain
  and is offered, one confirming the chosen does not; enrichment drops a
  pick and stale candidates; `lookupByText` carries candidates for an
  uncertain part only; on device a part with candidates keeps no whole
  ḥadīth, the whole entity is as before, and nothing reaches the model.
  Two 115 expectations now expect the uncertain part for six quoted words.
  Against the parent's `hadithText.ts`, 7 of the first 8 new fail; against
  the parent's `enrich.ts`, `HadithSource.ts` and `segmentSelection.ts`, 11.
  The review of the series found that a cited entry already offered (the
  right entry as a near miss) was offered twice, past the cap of four
  (commit "125. Review"): the citation's case that shows it fails against
  the commit before (329/330), and no measured count changed.
- **V** (`npm run verify`): 1206/1206 (1204 before, by count: the parent was
  not run). The owner's three-word Bukhārī case is confident and offers no
  candidates; the card filter finds no card by a candidate's English.
- **P** (`npm run verify:translate`): `sharh-gemini-hadith-choices` and
  `sharh-anthropic-hadith-choices`, new: the shared wording and two words
  more of the third invented entry give two candidates (the third and fifth
  entries, «position 3/5 in the file»), no toggle, no English, the note; the
  buttons 44 px or more; a tap on the second shows its English under «…: your
  choice» and stores the pick on that card alone; after a reload it is still
  open; a tap again clears it and the stored card is the row it was made as;
  no request. Re-recorded with `-- --write` (LANES rule 4): 63 scenarios (61
  before), 63 requests; the 61 are byte-identical in the record, and only the
  two new ones were added.
- **R** (`npm run verify:reader`): one new scenario at 960×600, two checks:
  a card with one candidate opens from its margin marker as a popover (the
  marker a third of the way down: from the middle the closed card is already
  the sheet), and the tap that picks it, which makes it the sheet, leaves it
  open and stores the pick. With the popover's handler taken out (the pick
  kept inside the card) the second check fails.
- Q identical to its record (no request changed). U, run on this tip and on
  its parent (64330e5) with `VERIFY_OUT` and compared (`--compare`): 358 of
  358 files identical (each matches the manifest on 175, as U does on this
  PC, 98). Typecheck, build and `npm run layers -- --check` pass. `npm run
  repro:compare -- verses` passes. `node scripts/repro.mjs --reuse
  --no-paid`: 19 passed, 20 failed (all 20 explained), 8 skipped; no case
  changed status against the last full run (2026-11-29T05-34-11); 0
  provider requests.

**Not verified.**

- **The tablet.** How the buttons, the Arabic words in them and the opened
  English read in the 300 px side panel and the bottom sheet with the real
  fonts; whether a finger hits the right one; Chrome and the DuckDuckGo
  WebView; the pick after closing and reopening the app there.
- **A shared chapter showing a pick** («the owner's choice»): by reading
  only; no check draws one.
- **On device**: H runs the cut; no check draws an on-device card with
  candidates.
- **Two limits found by the review, left as they are.** `sameFamily` is not
  transitive, and a near miss is compared with the chosen and the rivals
  offered, not with every member of the chosen's family, so a copy of the
  chosen ḥadīth (a Bukhārī repetition) can be offered beside it. And
  `lookupByText` (the sheet, and on device) does not ask the citation test;
  on device it is reached only when the cited number did not confirm.
- **Any book but the Riyāḍ sharḥ**, and the cost of the citation test's extra
  read (21 rows per Riyāḍ or Forty citation on a part) on the tablet.

## 126. A verse reference printed inside a quoted ḥadīth keeps it from being found (2026-11-28, measured; fixed in fix batch 3, 2026-12-02)

Found with 124. **Recorded, not fixed**; a rule was measured and is ready.

A sharḥ prints the sūra and number after a verse quoted inside a ḥadīth,
«(الصافات: ٨٩)». The words are the book's, not the ḥadīth's, and each one
breaks four windows. One of the owner's segments (27 words of «لم يكذب
إبراهيم إلا ثلاث كذبات», two such references and a closing «الحديث») is not
found for that reason alone.

Measured (the rule in a copy of `src`, 2026-11-28): trying the quotation
again with every parenthesis that holds a name, a colon and a number of up
to three digits left out, after the passes `queryPasses` makes now and only
when they found no candidate, finds that segment in Bukhārī (the file's
3220; «Part of a ḥadīth of Ṣaḥīḥ al-Bukhārī»). It changed no other of the 75
card segments and none of the 4,668 searches of book 9260. Not committed:
one segment, and a pass more for every quotation that finds nothing.

**Fixed (fix batch 3, 2026-12-02).** The rule as measured, in `queryPasses`
(`retrieval/hadithText.ts`, `withoutVerseReferences`): after the quotation
as given and with its apparatus stripped, each of those again with every
«(name: number)» of up to three digits left out, tried only when the passes
before found no candidate. Reproduced first through the app's enrichment
over the owner's card `card_mwjub20o0081n2` (the work backup's segments,
the ten hadith-json files in memory): «No ḥadīth in the imported Ṣaḥīḥ
al-Bukhārī matched this text». After: the words are found, in Bukhārī and
Muslim, but the segment now reads «This text matches more than one ḥadīth
(Ṣaḥīḥ al-Bukhārī; Ṣaḥīḥ Muslim), so none is shown», not «Part of a ḥadīth
of Ṣaḥīḥ al-Bukhārī» as measured on 2026-11-28: 125's confidence rule,
merged since, does not join the two collections' copies. No English either
way; the note is now true. Of the comparison's 181 Gemini cards and the
backup's 180 cards of 9260 replayed the same way, this segment is the only
change. Of 9260's matn blocks, six print such a reference; each is found on
the first pass, as before. Check H pins it (a quotation broken by a
reference every three words; what is left out and what is kept).

## 127. Tirmidhī's file runs seventy ahead of the printed numbers, and a short quotation is looked for only ten either side (2026-11-28, measured)

**Fixed by 135** (2026-11-30): Tirmidhī's window is the one measured below,
and Muslim's is drawn where its number lands in the file.

Found with 124. **Recorded, not fixed: it needs the owner's answer.** Only
Bukhārī has a wider window (`citedNumberWindow` in `retrieval/hadithJson.ts`,
whose comment gives the reason: only its drift was measured; the owner's
answers Q1 and Q13 of `docs/plans/hadith-short-quote.md`).

Four of the owner's segments cite Jāmiʿ at-Tirmidhī by number and quote a
ḥadīth the file has. The cited numbers are 2396, 2403, 2518 and 2621; the
entries that hold those ḥadīth are 2466, 2473, 2588 and 2691. Seventy ahead each
time. The file has 4,053 entries against 3,956 printed numbers, so the gap
is 0 at the start and 97 at the end (the ends are inferred from the counts,
not measured). `citedWindowFor` gives Tirmidhī ten either side, so «العهد
الذي بيننا وبينهم الصلاة», cited 2621 and in the file's 2691 only, ends «No
ḥadīth of the imported Jāmiʿ at-Tirmidhī near number 2621 contains these
words».

Measured (a copy of `src` with `citedNumberWindow: { behind: 10, ahead: 100 }`
for Tirmidhī): that segment becomes «Part of a ḥadīth of Jāmiʿ at-Tirmidhī»;
nothing else changes on the 75 segments. The window only refuses: the words
must already lie in one family of the whole collection.

The other collections, from the same cards (cited number, then the file's):
Bukhārī 52→52, 283→282, 335→331, 2079→2004, 2966→2844, 3053→2928, 3346→3208,
3603→3451, 3653→3497, 5671→5457, 6114→5882, behind by more as the book goes
on, as `citedNumberWindow` already allows; Abū Dāwūd 4031→4032, 4950→4952;
Muslim 140→358, 1532→3820, 1599→4056, 1742→4501, 1767→4553, 1843→4733,
2132→5532, 2607→6567, 2680→6740: the file's position is about two and a half
times the printed number, which no window can follow. So a short quotation
cited from Muslim alone is confirmed by its number only among the first few
ḥadīth, where the two numberings are still within ten; past that such a
segment is found only if its words are also in a collection whose numbers
can be used. The numbers are the model's recollection of the printed ones, each
confirmed by the words being in that entry.

## 128. The whole ḥadīth's verified English is not reachable from a part of it (2026-11-28, the owner's request; built 2026-12-03 (1c), 2–4 decided: the routes question goes on under 116)

**Added 2026-11-28** (commit "128." on `claude/repro-harness`). Not a defect
found: a request that follows from 115, recorded here in 115's form because
it changes what a card stores and shows.

The owner's words: "For a quoted ḥadīth fragment you now show the Arabic plus
a note instead of English. Add the whole ḥadīth's English behind a "show the
full ḥadīth" toggle on that segment, so the verified translation is one tap
away."

**What is shown.** A segment that holds part of a verified ḥadīth is, closed,
exactly what 115 made it: the book's Arabic, its reference, the note «Part of
…», no English. Under the note there is now one button, **Show the full
ḥadīth**, the width of the segment and 44 px high (the selection rail's
button height; the card's own footer buttons are smaller), with nothing on
hover. Tapped, its label becomes **Hide the full ḥadīth** and under it
stand:

- a heading, «The whole of Riyāḍ aṣ-Ṣāliḥīn 60» or «The whole of a ḥadīth of
  Ṣaḥīḥ al-Bukhārī» (`wholeHadithLabel` over the segment's `partOf`, the
  name `hadithNameForPart` gave the note);
- whose English it is, as the chip on a whole ḥadīth says it: «sunnah.com
  (via hadith-json)» (`HADITH_JSON_ATTRIBUTION`), or «sunnah.com» for a
  record cached from there;
- the sentence «This is the ḥadīth the quoted words were found in, in its
  published English. It is not a translation of the quoted words alone.»
  (`WHOLE_HADITH_FOUND_IN`);
- the whole ḥadīth's English.

Only the English. The whole ḥadīth's Arabic is neither shown nor stored: the
Arabic above stays the words the book prints, the English reads as a whole
without it (narrator line and text, as `composeEnglish` joins them), a tap on
the ḥadīth in the page already shows the whole of it in both languages, and
the dataset's Arabic, chain included, would about double what each such
segment adds to a card. Open for the owner.

**The number.** The order for this work asked for the whole ḥadīth to be
labelled with its collection and number. The number is there where it may be
cited: Riyāḍ and the Forty, and a sunnah.com record's own. For the other
eight collections the heading names the collection alone, as the note does,
because the dataset's position is not the printed number and the app never
prints it as one (127: Tirmidhī's file runs seventy ahead, Muslim's position
is about two and a half times the printed number). Where the model's
citation stood, it is still in the segment's own heading above («Ṣaḥīḥ
al-Bukhārī 5»).

**The hazard, stated and not fixed: 125** (fixed since by 125's own commits: the toggle is drawn only for a confident choice, and the candidates are offered otherwise). The text search sometimes names a
part after a different ḥadīth: the owner's sharḥ block printed 581 comes back
«Part of a ḥadīth of Jāmiʿ at-Tirmidhī», another ḥadīth of the same companion
that opens with the same words. Until now that cost a wrong name in a note.
Behind the toggle it is that other ḥadīth's whole English, one tap away,
attributed to sunnah.com. This change does nothing to make the search right.
What it does is word the label so that it claims only what is true: which
ḥadīth is shown, that it is the ḥadīth the quoted words were found in, and
that it is not a translation of them. No warning that the ḥadīth may be the
wrong one was added; that is open for the owner, as is fixing 125 itself.
The 116 routes are the other side of the same uncertainty: a part is a part
by the measures 115 set, and where those call a part whole there is no
toggle because the English is already shown.

**What is stored.** One new optional field of `TranslatedSegment`
(`types/entities.ts`):

```ts
wholeHadith?: { english: string; source: 'hadith-json' | 'sunnah.com' };
```

Set beside `partOf` and nowhere else:

- **The card path** (`partOfHadith` in `retrieval/enrich.ts`), at its three
  places: a text match (`composeEnglish(entry)` of the matched entry), a
  short quotation (the same, of the entry found), three words at the cited
  number (`findLocalHadith`'s English). Always `source: 'hadith-json'`. The
  function sets the field outright, to that English or to nothing, so no
  value a segment arrived with survives.
- **On device** (`pushEntity` in `translation/offline/segmentSelection.ts`):
  the verified English of the whole ḥadīth is already in hand there (the
  `VerifiedHadith` the cut would have shown under the whole of it), so the
  part keeps it, with `verified.source`, or `'sunnah.com'` for a cached
  record. No lookup was added, and `useTranslator.ts` is unchanged.

**Only verified English.** Where the ḥadīth has no English nothing is
stored and no button is drawn. On the card path that case never becomes a
part at all: each of the three routes gives up before `partOfHadith` when
`composeEnglish` is empty, as before this change (H asserts all three). On
device the cut guards it itself. A model cannot supply the field: a model's
segment is built field by field by `coerceSegment` (`parseSegments.ts`),
which knows no such field, and the only caller of `enrichSegments`
(`useTranslator.ts`) passes it that output. The card draws the button only
on a segment with `partOf` and no English of its own. Nothing here reaches a
model and no provider request changed (Q unchanged).

**Read, not run** (the storage questions the order asked):

- **The translation cache key** does not change. `cacheKeyFor`
  (`translation/prompt.ts`) hashes the selection's block ids and offsets,
  the profile's id and version, the glossary hash, the provider and the
  model; no segment is in it, and no prompt, profile version, provider or
  model string changed. P's own assertion that importing a collection leaves
  a card's key alone still passes.
- **No schema change, no `DB_VERSION` bump.** It is a field of a stored
  card's segment, like `partOf`.
- **The work backup carries it.** `exportWork` (`idbBackup.ts`) reads each
  store's rows whole with `getAll` and `importWork` puts them back whole;
  neither names a segment's fields.
- **The whole-tablet transfer carries it**: it copies every store's rows
  raw (`idbTransfer.ts`).
- **The per-book transfer has no cards in it** (`library/transfer.ts`: "Book
  content only"), so there is nothing to carry or drop.
- **An encrypted shared chapter carries it.** `buildBundle` takes `costUsd`,
  `usage` and `rawResponse` off a card (`withoutTelemetry`) and nothing off
  its segments, and `isShareBundle` checks the lists' presence, not their
  fields. So a visitor to a shared chapter has the button too, and the
  bundle is larger by the whole ḥadīth's English for each part (as it
  already is by it for each whole ḥadīth).
- **No whitelist of segment fields** was found in `src/share`, `src/library`
  or `platform/storage` (searched for `segments`, `uncertainTerms`,
  `.english`: no match).
- **An older build** that reads such a card ignores the field: a build with
  115 shows the part as it did, without the button; one older than 115 shows
  "Translation unavailable" above the note, as 115 recorded. Either keeps
  the field when it writes the card back (a collapse, say: `{ ...card,
  collapsed }`).
- **Cards made before this have no button** until they are retranslated.
  Nothing rewrites stored cards.

**Decided here, not said by the owner** (also in DECISIONS, "Answered for the
reproduction harness, 2026-11-28"):

- **It is not the segment's English.** `english` stays empty. The panel's
  filter (`filterCards`) reads `english` alone, so a card is still not found
  by words it shows only when opened; "Copy English" copies the card's own
  English and leaves the whole ḥadīth out, open or closed. No reason was
  found to do otherwise: 115 took these words out of both by emptying
  `english`, and what the filter and the copy are for is the card's
  rendering of the passage.
- **Popover or sheet is chosen as before.** A card opened from a margin
  marker is a popover or the bottom sheet by the length of its own text
  (`CardPopover`), and the hidden English is not counted, so a card opens as
  it did.
- **Opening it in a popover.** The card grows, and a popover that can then
  show under half of its content becomes the bottom sheet (47), which draws
  the card afresh (84). So whether a segment's whole ḥadīth is open is kept
  by the card for a card in the panel, and by `CardPopover`, above its
  `AnchoredPanel`, for a card in a popover. Kept inside the card there, the
  sheet came up with the ḥadīth closed again at the tap that opened it
  (measured: R's new check fails that way with the state moved back).
- **Open or closed is not stored.** A card drawn afresh is closed: after a
  reload, and after turning the tablet (the panel beside the text and the
  bottom sheet are different trees; seen when the screenshots were taken,
  where the button had to be tapped again at each size).
- **The button's tap is not a tap on the card.** A tap anywhere else on a
  card in the panel brings its text to the middle of the screen; opening
  the whole ḥadīth does not move the reader (as "Translate the rest" does
  not).

**The checks.**

- **H** (`npm run verify:hadith-text`): 307 expectations (292 before), all
  synthetic. The field is present with the matched entry's English and
  `hadith-json` on each card route (by text, citable and not; a short
  quotation; three words at the cited number) and the segment's own English
  still empty; absent on a whole ḥadīth; absent, with no part made, where
  the entry has no English, on each of the three routes; on device, present
  from a sunnah.com record (attributed to sunnah.com) and from the dataset,
  for a part selected and for an entity that is itself a part, absent for
  the whole and where the English is empty, and never offered to the model;
  the heading for a citable and a non-citable collection (no digit in the
  second); the found-in sentence pinned word for word. Against the parent's
  `enrich.ts` and `segmentSelection.ts` (put back in the working tree, with
  the two new exports the check imports appended as functions nothing calls)
  6 of the 15 new ones fail, 301/307: the six that assert the field is
  there.
- **V** (`npm run verify`): 1141/1141 (1138 before). The "owner's tablet
  case" asserts the field with the entry's English and the segment's own
  English empty; the same three words where the entry has no English keep
  nothing; and `filterCards` does not find the card by the kept English.
- **P** (`npm run verify:translate`): one new scenario for each provider,
  `sharh-gemini-whole-hadith` and `sharh-anthropic-whole-hadith`, on the
  part-by-text card. Asserted on every run: the stored segment keeps the
  invented entry's English in `wholeHadith` and none in `english`; closed,
  the card shows none of it, the part note, no "Translation unavailable",
  and a button at least 44 px high that says it is closed; opened, the
  heading (the collection's name alone), the sentence, the attribution and
  that English; closed again, as before; the taps change no stored card and
  send no request. The record holds the screen closed, opened and closed.
- **R** (`npm run verify:reader`): one new scenario at 960×600, three
  checks, on a card with part of a ḥadīth and sixty placeholder sentences
  behind the toggle. In the panel, with the reader at the top of the book:
  the tap opens the ḥadīth there and leaves the reader where it was (a tap
  elsewhere on a card brings its text to the middle; with the button's
  `stopPropagation` taken out the reader went from 0 to 87,986 px and the
  check fails). Then from its margin marker with the panel hidden and the
  marker at the middle of the screen: it opens as a popover with the ḥadīth
  closed behind a 44 px button, and the tap that opens it, which makes the
  popover the bottom sheet, leaves it open (with the state kept inside the
  card the sheet comes up closed and the check fails).

**Re-recorded** with `-- --write` in this commit (LANES rule 4), P only
(`docs/refactor/phase5/translate.json`): 57 scenarios (55 before), 55
requests as before; 45 scenarios are byte-identical and no request changed.

- `sharh-gemini-short-quote`, `sharh-anthropic-short-quote`,
  `sharh-gemini-part-by-text`, `sharh-anthropic-part-by-text`: the card's
  part segment gains `wholeHadith`, and the screen gains the button's label
  under the part note.
- `sharh-*-short-quote-ambiguous`, `sharh-*-imported-miss`, `sharh-*-tap`
  (six): only because each records every card made so far and the panel
  that lists them, the cards above among them.
- `sharh-gemini-whole-hadith`, `sharh-anthropic-whole-hadith`: new.

Q, D and U were not re-recorded. Q passes against its record as it stands
(no request changed), and so does D (no store, row shape the check writes,
or storage method changed).

**The other gates, on the owner's PC** (2026-11-28/29): typecheck and build
exit 0; `npm run layers -- --check`: no cycle, the eleven rules hold; R
90/90 (the three new checks; 87 before is this entry's arithmetic, the
parent was not run); S 51/51, untouched. R's report: landscape 240,000 px
in 33.3 s, 1,905 nodes, 0 long tasks; portrait 175,722 px in 24.4 s, 1,904
nodes, 0 long tasks (PROGRESS's last, made in the container: 240,000 px in
33.4 s and 175,800 px in 24.5 s, the same node counts, 0 long tasks; that
run has no card in it).

**U, compared with the parent.** U never reports PASS on this PC (98). Run
twice, once with the parent's six `src` files in the working tree and once
with this change's, each dumped with `VERIFY_OUT`: both match the manifest
on 175 of 358 files, and the two lists of files that differ are the same
(the 123 screenshots; the six HTML captures 98 names, the Retranslate menu
and Settings' two Offline translation captures at both sizes; 54
screenshots the manifest does not hold). Compared with each other
(`--compare`), the two dumps are identical, 358 of 358 files, screenshots
included. So no capture changed because of this: U seeds no card with part
of a ḥadīth, and a card without one renders the markup it did.

**On the owner's data** (the harness's three free `enrich` cases, no
provider call, 0 requests; counted, not read): the five part segments of
his three cards each keep the whole ḥadīth's English now, of 32, 65, 361,
361 and 140 words, the counts in 115's table, all `hadith-json`; their own
English is empty; four are named with a number (Riyāḍ) and one without
(Bukhārī); no segment that is not a part carries the field. The cases pass
and fail as 115 recorded (one passes, two fail `citedHasEnglish` on a
segment that is not a part).

**Screenshots** (synthetic books only) are made by `P_SCREENSHOTS=<dir> npm
run verify:translate -- --out <file>`: the card closed and open, for each
provider, at 960×600 and 600×960 in each size's own layout and, with
Settings' panel position forced, in the other one (the bottom sheet at
960×600, the panel beside the text at 600×960, where it is 300 px wide);
and by `SCREENSHOT_DIR=<dir> npm run verify:reader`: the popover become the
sheet with the ḥadīth open.

**Not verified.**

- **The tablet, above all.** Nothing here ran on it. How the button and the
  opened English read there in both layouts with the real fonts; whether a
  finger finds the button and a real touch does not also move the reader
  (R asserts it for Playwright's tap); Chrome and the DuckDuckGo WebView; a
  long ḥadīth (361 words) inside the side panel and inside the bottom
  sheet, which scroll.
- **An on-device card.** P has no on-device model, so no on-device card is
  ever drawn in a check: H runs the cut that makes the segment, and the
  card component is the one P draws for a cloud card. The hook between them
  (`useTranslator`) is unchanged.
- **A cached sunnah.com record's attribution** («sunnah.com») is asserted
  on the segment (H) and never drawn in a check. The owner has no sunnah.com
  key, so the case does not arise for him.
- **A shared chapter, a work backup and a whole-tablet transfer** carrying
  the field: by reading only. D writes no such card.
- **A citable collection's heading on a card** («The whole of Riyāḍ
  aṣ-Ṣāliḥīn 60»): asserted as a string (H), drawn in no check (P's
  synthetic collection is Bukhārī).
- **Whether the ḥadīth shown is the right one.** Not measured here at all:
  125 stands.
- **R's count before this change** (87) was not measured, and R was not
  run in the container, where its record numbers were made.

**Answered and built (2026-12-03), the whole ḥadīth's Arabic: the owner's answer 1c
(DECISIONS, "Fix batch 3", 128).** Open, the toggle now shows the whole
ḥadīth's Arabic above its English, read from the imported collection and
never stored: `wholeHadithArabic` (`retrieval/wholeHadithArabic.ts`) finds
the entry again by the routes that found it (the part's reference through
`findLocalHadith` where it is `collection:number`; the text search over
every imported collection for six words and more; for a short quotation of
three to five words, which the text search refuses, the collection its note
names read whole, as the short-quotation search reads it: the review of the
first version found those parts never got the Arabic) and takes an entry
only when its English, composed as the card composes it
(`composeEnglish`), is exactly the part's `wholeHadith.english`. An entry
with other English is never shown under it (the search here has no tiers
or hints, so it may rank another collection's copy first, the trap the
review of 160 found). Two entries of one collection with the same English
(a repetition with another chain) are not told apart: the first found is
shown, under a heading that names no number. A sunnah.com `wholeHadith`
(on-device cards only), no match, or no imported collection: nothing,
silently. Reading mode's quick translations draw the same toggle and show
it too. Nothing is written but the text index's own self-heal, which any
text search may do for a collection imported before indexes existed.
`useWholeHadithArabic` reads it when the toggle opens and keeps it in the
component's memory; the card record, cache keys, backups, transfers and
shared chapters are unchanged. Checks: V (the entry's Arabic for the kept
English; for a four-word part by its reference and, with a reference in
words, by the collection its note names; none for another English, for
a sunnah.com one, for a collection not imported, or with nothing
imported); P's two whole-ḥadīth scenarios wait for the Arabic after the
tap, assert it is the invented entry's and is absent when closed, and were
re-recorded (only those two scenarios changed: their description and the
opened state). Not checked on the tablet: the first open in a session loads every
imported collection's index (kept for the session), and each open of a
short quotation's part reads its collection whole (Bukhārī's in 16 reads of
500 rows, not memoised); either may take a moment there before the Arabic
appears.

## 129. The muṣḥaf writes every seated hamza apart, and the verse fold reads it as a letter (2026-11-29, measured; fixed in fix batch 2, 2026-11-30)

Found while measuring 119–122. Recorded, not fixed.

`quranFold` (lib/arabic.ts, from quran/quranIndex.ts since 119) deletes the
seated letters ئ and ؤ and the combining hamza U+0654, so that the sharḥ's
«ٱلسَّيِّئَاتِ» and the muṣḥaf's tatweel-seated «ٱلسَّيِّـَٔاتِ» agree. But
the bundled muṣḥaf (public/quran/uthmani.json) has no precomposed ئ or ؤ at
all: it writes the seat as its own letter followed by U+0654 (ي, و or ى, often
with a vowel mark between), 642 times in 558 āyāt. The fold deletes the mark
and keeps the seat, while the sharḥ's ئ is deleted whole: «السرائر» folds to
«لسرر» in the book and «لسرير» in the muṣḥaf (86:9), «سيئة» to «سيه» against
«سييه». A quotation's run stops at such a word.

Measured over the selections of the comparison's 181 cards: with the
muṣḥaf's seats recomposed before the index is built, 52 of the 382 detected
verses there come out new or different (longer runs, two runs joined, a
verse found that was not: 42:40 «وجزاء سيئة سيئة مثلها», 16:60, 4:93).
119's check is not much hurt by it (a cluster survives one unmatched word),
but detection is. A fix would delete the seat letter with its U+0654 in the
fold, on both sides, and would change which verses every book has detected,
so stored entities would need rebuilding (Settings' Re-detect) to show it.

**Fixed (fix batch 2, 2026-11-30).** Reproduced first as it was measured: a
probe on the harness's library ran the app's `detectEntities` with the
bundled muṣḥaf over the selections of the comparison's 181 cards (book
9260): 382 verses, «السرائر» not found in the fold of 86:9, «وجزاء سيئة سيئة
مثلها» found nowhere. `quranFold` (lib/arabic.ts) now deletes the muṣḥaf's
seat letter (yāʾ, wāw, alif maqṣūra) with its U+0654 and any marks between
(`DECOMPOSED_SEAT`), before HAMZA_SEAT, so both spellings fold alike. The
same probe then: «السرائر» in 86:9, 42:40 found, and 52 of the detected
verses new or different (longer runs, runs joined: 368 in all), as measured
above. Check V gains two cases beside Hūd 11:114's. **Stored entities do not
change by themselves:** each book shows the new detection after Settings'
Re-detect. No cache key, schema or stored text depends on the fold.

The fold has other users besides detection, and they follow it for new
cards: `mushafWords`, so 119's verse check (`retrieval/verseFit.ts`),
`enrich.ts` and `modelWording.ts`. The decomposed seat as this fix deletes
it, vowel marks between included, matches 1,613 times in 1,288 āyāt; the 642
in 558 above count only a hamza directly after its seat. (Added after the
batch's review.)

## 130. A quotation followed by its citation is detected one āyah too long (2026-11-29, measured; fixed in fix batch 2, 2026-11-30)

Found while measuring 119–122. Recorded, not fixed; 120 keeps it off the
card.

Detection runs the folded quotation on into the folded corpus as far as the
letters agree, and the corpus runs one āyah into the next with no space.
When the next āyah begins with the letter that follows the quotation in the
book — usually the «ل» of the citation «(الإخلاص: …)» or «(الشورى: …)», the
article folded to «ل» — the run takes one letter of the next āyah, and the
entity is a range: «112:1-112:3» for 112:1–2 cited as «(الإخلاص: ١، ٢)» (check
V has it), «42:11-42:12» for 42:11. Of 50 detected ranges in the
comparison's selections, 26 reach their first or last āyah by three folded
letters or fewer.

The model is then told the range among «the references already identified»,
and the verse sheet a tap opens shows it. On a card, 120 shows only the
verses whose words are under the segment (at least two of them), which
dropped 26 verses in 23 segments of the 181 cards, these and a model's
ranges wider than its quotation together. A fix would round a
run's end down to a whole word of the muṣḥaf, as its start is.

**Fixed (fix batch 2, 2026-11-30).** Reproduced first with the same probe as
129 (the app's `detectEntities` over the comparison's selections, book
9260): «قل هو الله أحد الله الصمد (الإخلاص: ١، ٢)» detected as 112:1-112:3,
and, after 129's fix, 53 ranges among 368 verses. Two changes in `quran/`.
`detectEntities` reads the reference from the letters of the book words it
keeps, not from the whole run, so a letter its rounding drops no longer
reaches the reference. And the run's end is first rounded down to a whole
word of the muṣḥaf (`QuranIndex.wholeWordEnd`), as this entry proposed: «(آل
عمران» folds to «ل», a whole word of the book, and needed it. A word ends
both after its fold and after its last letter, because 820 āyāt of the
bundled muṣḥaf end with an invisible U+200F (after an open tanwīn) that the
fold keeps; without the second, a quotation ending on one of those āyāt's
last word lost that word.

Measured with the same probe after the fix: the Ikhlāṣ example is
112:1-112:2, «(آل عمران: ١٩٠)» after 3:190 is 3:190, ranges 53 → 31. Of the
368 verses, 333 are unchanged, 21 change only their reference (a stray āyah
gone), 8 end a word earlier, and 6 are no longer detected: four-word runs
whose last book word matched only the opening of a muṣḥaf word — «الحمد لله
الذي لا» («لا» against «لَمۡ»; the dhikr «الحمد لله الذي لا يحمد على مكروه
سواه», twice), «وفي سبيل الله ما» and «في نار جهنم خالداً» (ḥadīth wording),
but also «إذا غشيهم موج كالظل» (31:32's «كَٱلظُّلَلِ») and «الذين يقتلون في
سبيل» (61:4's «سَبِيلِهِۦ»), loose quotations of a verse. That trade is the
owner's to confirm (DECISIONS, fix batch 2). The start is not rounded the
same way: tried, it dropped quotations that leave off a word's prefix («كلمة
الله هي العليا» for 9:40's «وَكَلِمَةُ ٱللَّهِ»), so it was taken back; the
start case that remains is 139. Check V's
case, which pinned the wrong range, now pins 112:1-112:2, and gains the «(آل
عمران» case. As with 129, stored entities change only after Settings'
Re-detect.

V's «(آل عمران» case is on 3:185, detected whole; on 3:190, as first
written, detection also gave 2:164 for the quotation's opening, which the
two āyāt share. That split is the same on main (2:164 and 3:190-3:191, the
second taking «(آل» into its tint) and is recorded as 145; V checks 3:190
only for 130's part, that no reference reaches 3:191. (Added after the
batch's last review.)

## 131. The harness prices a Claude request from its first input count, not its last (2026-11-29, measured; fixed in fix batch 4, 2026-12-02)

Found while measuring 114. Recorded, not fixed.

`usageOf` in `scripts/repro.mjs` takes a Claude request's input and cache
counts from `message_start` and only the output count from `message_delta`.
On a reply that used the server's web search the input count in
`message_delta` is far larger: the search results the model read are input
too. In the four `explain-again` runs the research pass's `message_start`
says 8,283 input tokens each time and its `message_delta` 49,572, 101,261,
93,741 and 71,684. So the harness's per-request cost, its summary and the
"Cost of this run" line understate any request with a search in it: the live
run of 114 is 0.0912 USD by the harness and 0.218 by the final counts at
`PRICES`, which is what the app's own card shows (the SDK's `finalMessage`
carries the final usage, and `addUsage` reads that). A request with no
server tool reports the same count in both events (the structuring passes
here), so translation without web lookup is priced right, 113's live run
among them. That the final count is what the account is billed is inferred
from the API's usage fields, not checked against the Console. A fix would
read the input and cache counts from `message_delta` where it has them, as
the output count already is.

**Fixed (fix batch 4, 2026-12-02).** Reproduced first, with no live call,
by a probe that runs `usageOf` as `repro.mjs` has it over every recorded
Claude exchange under `local-data/results/` (102, in 385 `*.raw.json` files)
and sets what it prices beside the last `message_delta`'s counts: the 5 with
a web search (the `explain-again` runs of 2026-11-27 and 2026-11-29, 3 to 5
searches each) were priced from 8,283 input tokens each, against 49,572,
101,261, 93,741, 71,684 and 50,985 at the end; the other 97 had the same
counts in both events. `usageOf` now takes the input, cache-read and
cache-write counts from `message_delta` where it has them, as it already
took the output count. The same probe then found all 102 priced from
`message_delta`'s counts; the five searched requests went from 0.0392,
0.0676, 0.0663, 0.0611 and 0.0493 USD to 0.1217, 0.2535, 0.2372, 0.1879
and 0.1348, and the 97 others did not change. The searches' own fee is not
in `costOf`, in the harness or on the app's card; that is unchanged.

## 132. Part of a verse carries the whole verse's English (2026-11-29, the owner's order; measured)

**Fixed on `claude/verse-fragments`** (commit "132."), on the card path and
on device; checked by V, P (`verse-part`) and `npm run repro:compare --
verses`. Recorded open under 121 by #33 (DECISIONS, 2026-11-29, "Open for
the owner: part of a verse"). The owner's order of 2026-11-29: "Part of a
verse shows the whole verse's English … Treat it like ḥadīth fragments
(115/128): when the selection quotes only part of a verse, show the quoted
Arabic and a note naming the verse (sūrah:āyah), with the verse's full
verified English behind "Show the full verse". A quotation covering the
whole verse is unchanged. Reuse 115's part rule where it fits; if verses
need a different line, say so and why."

**What happened.** Since 122 a verified verse segment shows the book's own
words it stands on, and under them the English of the whole verse: on the
comparison's 181 cards, «وتوبوا إلى الله جميعا أيها المؤمنون لعلكم تفلحون»
(eight of 24:31's 78 words) under the English of all 78, «وهو العلي العظيم»
under the whole of 2:255. On device the cut showed the whole verse's muṣḥaf
text and bundled English for any selection that touched a detected verse.

**The rule** (`quotedShareOf` and `VERSE_PART_BELOW` in
retrieval/verseFit.ts). A verse is quoted in part when any of its words lies
outside the stretch of it the quotation quotes: from its first word the
alignment pairs with the book's to its last, the pairs cut where they jump
along the verse by more than four words (so up to three unpaired verse words
in a row inside the stretch still count as quoted: a seated hamza or a
re-spelled word, and also, the price of it, a quotation that leaves out up
to three middle words), each end carried on over words that agree without wāw and
yāʾ; the verse's words counted only where they have letters. 115's two tests
(coverage of the matn and the quotation's share by its count of words, each
under 0.9) do not fit verses as they stand, measured on the 280 verified
verse segments of the 181 cards (the verse shown after the prose that quotes
it, 121's, aside):

| | segments |
| --- | --- |
| 115's tests on the book's words: a part | 165 |
| of them quoted whole, every word read by hand | 9 (4:93 twice, 25:70, 72:21, 84:6, 80:42, 17:32, 10:96, 86:9) |
| 115's tests: whole, with a word of the verse not quoted | 3 (7:32, 11:65; 98:8, whose first word the cut puts in 98:7) |

The bundled muṣḥaf writes many a tanwīn alif apart («مُؤۡمِنࣰ ا»), as a word
that folds to nothing, which put 4:93 quoted whole at 0.70 of its words; a
hamza seat at an end (129) drops the last word; and the book's count takes in
the lead-in and the citation a verse segment keeps (122). So the share is
read on the verse's side. Then the line: at 0.9 one segment is wrong, 11:65
without «فعقروها», ten of eleven words, whose English begins "But they
hamstrung her"; at every word nothing is wrong on these cards. The 0.9 margin
in 115 is for a ḥadīth the dataset words otherwise than the book; a verse is
compared with its own text. So a verse is whole only when the quotation
runs from its first word to its last.

Measured after (`npm run repro:compare -- verses`, the stored replies, no
provider call): of the 280, **158 are now parts, 122 stay whole** (before:
280 whole, 0 parts). The check's own count (each word of the verse found
among the segment's, wāw and yāʾ aside, not the app's measure) finds 134 that
hold at most 0.7 of their verse: every one shows no English and keeps the
verse; 118 that hold all of it: every one shows the verse's English. Read by
hand, the book's words against the muṣḥaf: 20 parts and 20 wholes, every
eighth or so of each, and the 11 nearest the line (share 0.8 to 1): none
misclassified. The 32 verses shown after the prose that quotes them (121)
are unchanged: they show the whole verse in the muṣḥaf's text, so their
English is of the words above it; 20 of them are quoted in part in the prose.

**What a part shows** (`partOfVerse` in retrieval/enrich.ts). The book's
words, no English, no source, the verse's reference, and the note «Part of
9:40. The English of the whole verse is not shown under part of it.»
(`versePartNote`). Under the note, 128's button, **Show the full verse**:
tapped, «The whole of Qurʾān 9:40», the sentence «This is the whole verse the
quoted words are part of, in its published English. It is not a translation
of the quoted words alone. English: <translation>.», the verse's muṣḥaf text
and its English. The muṣḥaf text is shown, unlike 128's ḥadīth: a verse is
short, and with it the English reads as the translation of the whole verse
and not of the words above. A range (120) is measured verse by verse: «وبشر
الصابرين» then all of 2:156 is part of 2:155 and the whole of 2:156.

**Stored.** `partOf` (now also on a `quran` segment: the verse's reference)
and a new optional `wholeVerse: { arabic, english, translationName }` on
`TranslatedSegment`, set only by `partOfVerse` and the on-device cut, from
the fetched verse (quran.com's, or the bundled muṣḥaf's); a model's segment
is built field by field by `coerceSegment` and cannot carry it. As 128 read
for `wholeHadith`: the cache key does not change (no prompt, profile,
provider or model string changed), no schema change, the work backup, the
whole-tablet transfer and a shared chapter carry the field, the filter and
"Copy English" read `english` alone, and open or closed is not stored. Cards
made before keep the whole verse's English until retranslated.

**On device** (`versePartsOf` in translation/offline/segmentSelection.ts):
the entity's selected words, across a page break too, are fitted to each
verse of its reference. Where none is a part the segment is as before. Where
one is, one segment per verse the words quote: a whole verse its muṣḥaf text
and bundled English, a part the book's words, no English, the note, and the
verse in `wholeVerse`. Words too few to fit the verse at all (a touch
selection of a word or two of it) are a part too, as one segment naming the
detected reference, unless the selection holds the whole detected run (from
the review of the first version of this commit, where such a selection
still showed the whole verse's English on device).

**The checks.** V: 1,190 (1,176 before); four that asserted English under
part of a verse now assert the part (the on-device 39:53, «خذ العفو» of
7:199, a prose segment that is 2:286's opening, and 122's split segment of
2:286), and new ones for a part, a whole quotation with its lead-in and
citation, 4:93 and 9:65 whole, 11:65 without one word, 22:18's last five
words, a range part and whole, the verse after its prose unchanged, and a
whole verse on device, and (from the review) one word of a verse selected
on device; 1,191 with it. H 307/307: its 69 expectation for a selection
holding only the second share of a verse across a page break now asserts
the part (the share's words, no English, the verse behind the toggle) where
it asserted the whole muṣḥaf text. The verse check asserts 132 (both directions) and
fails on main's code (134 segments). P: a new scenario `verse-part`,
recorded with this commit (60 scenarios, 59 before; the other 59
byte-identical, no request changed): closed, opened and closed again, the
button at least 44 px high, the taps storing nothing. Q identical to its
record (no request changed). H 307/307, S 51/51, R 90/90, typecheck and
`npm run layers -- --check` clean. U, which never passes on this PC (98):
175 of 358 files match the manifest, as on the parent (128's count), and
the HTML captures that differ are 98's six; U seeds no card with part of a
verse, and the ḥadīth toggle's markup is unchanged by its move into the
shared `WholeBehindToggle`.

**Not verified.** The tablet: the note and the button in both layouts, the
opened verse (muṣḥaf text at 17 px over its English) in the side panel and
the bottom sheet, with the real fonts. An on-device card: V runs the cut,
no check draws one. The owner's own cards are not re-enriched by this
(cards keep what they stored); what a retranslation would show was measured
on the Gemini replays only.

## 133. The model's English for a verse or ḥadīth left in its prose is not marked as the model's (2026-11-29, the owner's order; measured)

**Fixed on `claude/verse-fragments`** (commit "133."), on the card path and
on device; checked by V, P (`model-wording`) and `npm run repro:compare --
verses`. The owner's order of 2026-11-29: "A verse woven into the commentary
(121): the model's own English rendering stays inside the prose. Mark it
visibly as the model's rendering: a distinct style on those words plus a
label such as "model's wording of 9:40; verified translation below", so it
can't be mistaken for the verse's translation. Apply the same to ḥadīth
wording woven into prose, if that case exists. Never present model text for
scripture without that marking."

**What happened.** Since 121 a marked verse woven into the model's prose
keeps the model's English, with a note on the segment, and the verse's
verified segments after it; nothing on the English itself said which words
were the model's rendering of the verse. And ḥadīth wording woven into prose
does exist, more often than verses: this sharḥ quotes the ḥadīth it explains
between ((…)) (and «…»), and those words stay in the model's prose.
Measured (four words in a row of a quoted run found in a matn block the book
prints): on the 181 Gemini replays, 52 such runs in 51 prose segments of 36
cards (115 quoted runs of four words or more in all; read by hand, nearly
all are ḥadīth or reports: «خير الأسماء ما حمد وعبد» and a condolence
formula are the exceptions seen); on the owner's own 181 Claude cards, 33
runs in 32 segments of 27 cards (72 in all). On device the cut takes verses
out of the prose but not a ḥadīth the commentary quotes, so the on-device
model translates those too.

**Where the rendering is** (retrieval/modelWording.ts). No prompt change
(Q is identical): measured on these cards, the model carries the book's
brackets and quotation marks into its English in order («(وَتُوبُوا إِلَى
اللَّهِ جَمِيعاً)» → «(And turn to Allah in repentance, all of you)»). So the
quotations of the Arabic and of the English are listed (three words or
more; not a citation with digits, not a gloss after an Arabic word, not
square brackets; Shamela's «) … )» read as a pair), and only where the two
lists are equally long, the target lies in one of the Arabic quotations and
the English one is within half to five times its words is the n-th English
quotation taken as the n-th Arabic one's rendering. Otherwise nothing is
guessed: the whole English of the segment is marked.

| on the 181 Gemini replays | exact span | whole segment |
| --- | --- | --- |
| prose segments with a woven verse (all 23) | 11 | 12 |
| prose segments quoting a ḥadīth of the book (51) | 35 | 16 |

Of the 12 whole-segment verse cases, 6 are prose whose English leaves the
verse out altogether (it ends «as Allah said:»), 3 render it with no
brackets, 3 have quotations the two sides do not count alike. On the owner's
cards (ḥadīth only: a stored card does not record which verses enrichment
wove): 32 segments, 25 exact, 7 whole. Every one of the 46 exact spans on
the Gemini replays was read by hand against its Arabic: each is the
rendering of the verse or ḥadīth it names; none is wrong. (Imām Aḥmad's
words on wiping over khuffs and a Companions' report are among the
"ḥadīth": the label says «a quoted ḥadīth or report».)

**What the card shows.** An exact span is in italics with a dashed
underline; a whole segment's English has a dashed line down its left side
and is in italics. Under the English, a label that names the style, so
neither colour nor hover is needed: «In italics, dashed underline: the
model's wording of 9:40; verified translation below.», or «Dashed line: this
English is the model's and may hold its own wording of 9:40; verified
translation below.» ("may": in six of the twelve the model left the verse
out). The marked words are `aria-describedby` the label. A ḥadīth quotation
whose words are a ḥadīth segment's of the same card with verified English
(its own or behind "Show the full ḥadīth") is named after it, «verified
translation above» or «below» by where that segment stands; any other is
«the model's wording of a quoted ḥadīth or report; no verified translation
is shown.» No search is made for it (no ḥadīth is looked up that was not
before), so the label does not claim one was. In the harness no ḥadīth
collection is imported, so all 54 ḥadīth marks there are of the second kind;
15 of the quoted runs are words of a ḥadīth segment of their own card, and
are named where that segment's English is verified (with Riyāḍ imported;
not run here).

**Stored.** `modelWording` on the prose segment (`ModelWording`: kind, name,
where, and the span in `english` where found), set by `markModelWording`
only, at the end of `enrichSegments` and in `applyProseTranslations` on
device; a model's segment is built field by field and cannot carry it, and
`markModelWording` drops one any segment arrived with. The glossary pass,
which writes into the English after enrichment, moves the spans with the
text and widens one it writes into (`shiftModelWording`). The card checks a
span still lies in the English, in order, before drawing it, and marks the
whole English otherwise, never nothing. As 128 and 132: no cache key,
prompt or schema change; cards made before have no marks until retranslated.

**From the review.** A woven detection whose text does not fit the words
(a wrong detection) is named in no label,
as 121's notes already name it nowhere; a gloss after «ﷺ» is not counted as a
quotation; a quotation found in two ḥadīth segments is named after a
verified one first. V 1,204. The counts on the replays are unchanged.

**Not fixed, on purpose.** The unmarked verse phrases 121 left alone (89 on
these cards, mostly four or five words and often not quotations) stay
unmarked, as 121 decided: marking them would label commentary as scripture.
A verse or ḥadīth quoted with no quotation marks at all and not detected is
not found.

**The harness.** The recorded Gemini replies are UTF-8 read as
windows-1252 (all 290 decode back cleanly): the verse check now decodes
them before replaying. Until now it read only the Arabic, which is rebuilt
from the passage's pieces; 119–132's counts are unchanged by it.

**The checks.** V: 1,202 (1,191 before): a bracketed woven verse marked by
its span and named, its label word for word; the same verse unbracketed
marked whole; a woven verse that could not be fetched; a ḥadīth quoted in
the prose named after a verified ḥadīth segment of the card, and one found
in none; marks a segment arrived with dropped; the quotation lists
(citations, glosses, square brackets, Shamela's «) … )»); counts that differ
locating nothing; the glossary shift; on device. The verse check asserts 133
(every prose segment with a woven verse, and every one quoting a matn of the
book, carries a mark; no other segment does) and prints the exact and whole
counts. P: a new scenario `model-wording`, recorded with this commit (61
scenarios; the other 60 byte-identical, no request changed): the stored
marks, the marked English in italics with a dashed line, described by its
label, and the verse's verified English after it. Q identical (no prompt or
request change). H 307/307, S 51/51, R 90/90, typecheck and layers clean.
U: 175 of 358 files match the manifest, the same six HTML captures differ
(98); U seeds no card with a mark, and an unmarked segment's markup is
unchanged.

**Not verified.** The tablet: the italic dashed span and the dashed line
beside a whole segment, and whether the label reads clearly at 11 px, in
both layouts. A card whose exact span is drawn (P draws a whole-segment
mark; an exact span is checked on the segment, V, and read on the replays,
not drawn in a check). A ḥadīth named after a verified segment on a real
card (the harness imports no collection). An on-device card (V runs
`applyProseTranslations`).

## 134. The harness records a Gemini reply as UTF-8 read as windows-1252, and "Copy English" copies the model's wording of scripture without its mark (2026-11-29, found in the review of 133; fixed in fix batch 4, 2026-12-02)

Recorded, not fixed (LANES rule 1).

- **The recording.** `scripts/repro.mjs` keeps each Gemini reply as the
  text Playwright's `response.text()` gives for an `text/event-stream` body
  with no charset: UTF-8 read as windows-1252 («â€”» for «—»). Measured: all
  290 replies of the comparison decode back cleanly. The verse check
  (`repro-verses.mjs`, since 133) decodes them before replaying; every other
  reader of the recordings (the comparison's report, the judge) reads them as
  stored. The app is not affected: its `fetch` decodes UTF-8 (by reading).
- **"Copy English"** (`TranslationCardView`) copies each segment's English,
  the model's wording of a woven verse or a quoted ḥadīth included, with no
  mark and no label: on the clipboard it reads as any other English. The
  card's loading preview, which shows the reply as it streams, shows the same
  English unmarked before enrichment. Both are older than 133; the owner's
  "Never present model text for scripture without that marking" reaches them,
  and neither is changed here.

**Fixed (fix batch 4, 2026-12-02).**

- **The recording.** Reproduced first with a probe: a local server sending
  a UTF-8 `text/event-stream` with no charset («قال — … ﷺ») to a Playwright
  page. `response.text()` gave «Ù‚Ø§Ù„ â€” … ï·º», and `response.body()`
  decoded as UTF-8 gave the same: Chromium has already read the body as
  windows-1252 and Playwright hands back that text, so the bytes cannot be
  had from either. The turning-back that `repro-verses.mjs` did on reading
  moved to `repro-lib.mjs` as `asSent`, and `repro.mjs` now applies it as it
  records and marks the exchange `decoded: true`; `repro-verses.mjs` turns
  back only a recording without that mark (all of those made before). The
  probe then gave the text as sent, and `asSent` leaves a text read right
  (one with Arabic, or ASCII) as it is. Only `repro-verses.mjs` reads the
  `.raw.json` replies; the comparison and the judge read the cards, whose
  English the app decoded itself. No live request was made.
- **"Copy English".** It now copies the model's wording of a verse or
  ḥadīth with a mark in text, the same words the card marks (`wordingOf`):
  each found rendering between asterisks and, after the segment's English, a
  line in brackets in the screen label's words, «[Between asterisks: the
  model's wording of 2:286; verified translation below.]»; where no span was
  found, «[This English is the model's and may hold its own wording of …]»
  (`copiedEnglish` in `retrieval/modelWording.ts`). An English with no marks
  is copied as before. Check V's 133 group has three new checks on it,
  which pass (1,605 of 1,605); `modelWordingLabel`'s own checks are
  unchanged. Asterisks are the batch's choice, not the owner's: they are what
  a plain-text reader takes for italics, the screen's mark. An English that
  already holds asterisks of its own (a model's markdown) would make them
  ambiguous; none was seen.
- **The loading preview.** It now says above the streaming reply: "The
  model's reply as it arrives, unchecked. Verses and ḥadīth are verified and
  marked when it is done." Check P drives the loading state; check U, if it
  captures one, changes.

## 135. A cited number is compared in a numbering the file does not have (2026-11-30, the owner's order; measured)

**Fixed 2026-11-30** (commit "135." on `claude/hadith-numbering`). The
owner's order, item 1: "For each of the ten collections, check how the file
numbers ḥadīth against how books cite them … Where they don't line up, don't
search by number: search the whole collection by text with the existing text
index (#25), and treat the cited number only as a tiebreaker. Report, per
collection, whether its numbers can be trusted." His case: «أخبرني عن
الإسلام», cited «Ṣaḥīḥ Muslim 8», ended «no ḥadīth of the imported Ṣaḥīḥ
Muslim near number 8 contains these words».

**What the file's number is.** `readHadithJson` numbers each file 1…N in
chapter order, each chapter in `idInBook` order (`number`). In every one of
the owner's ten files `idInBook` is unique over the whole file and runs in
file order (it does not restart per chapter, as the order's diagnosis
supposed); it differs from `number` only where a file lists its chapter 0
last (Riyāḍ, Muslim, Ibn Mājah, ad-Dārimī), which the importer puts first.
Every row also carries `id`, sunnah.com's running id across all books. No
file carries the number books cite. Ḥadīth Jibrīl is Muslim's chapter 1,
`idInBook` 1, and `number` 92 (the introduction's 91 entries come first).

**How books cite them, measured** (local-data/results/hadith-numbering.md
has the rows): the book's own numbers where a book in local-data/ prints
them, and the model's citations on the owner's 193 stored cards and the
comparison's 181 Gemini cards, each confirmed by finding the quoted words in
the file. Book 9260 prints its Riyāḍ numbers and no number of the nine books
(its takhrīj is «رواه مسلم», «متفق عليه»), so the other books' numbers came
from al-Minhāj (1711, ʿAbd al-Bāqī's numbers in brackets) and Fatḥ al-Bārī
(1673, 45 numbered ḥadīth).

| collection | file | books cite | the file against the citation | lines up | evidence |
| --- | --- | --- | --- | --- | --- |
| Riyāḍ | 1,896 in book order | the printed number | 0 for 1,271, −1 for 322, +1…+10 for 7 | yes | 1,600 of 9260's 1,654 numbers confirmed by their matn; 43 card citations |
| the Forty | 42 | 1–42 | 0 | yes | 1 card citation; 42 = 42 |
| Abū Dāwūd | 5,276 | 5,274 printed | +1 or +2 | yes | 7 card citations |
| an-Nasāʾī | 5,768 | 5,758 | +2 | yes (inferred from one) | 1 card citation |
| Ibn Mājah | 4,345 | 4,341 | +2 | yes (inferred from one) | 1 card citation |
| Bukhārī | 7,277 | Fatḥ al-Bārī's 7,563 | −15 at 627 … −163 at 3786 … −287 at 7558 | no | 40 of Fatḥ al-Bārī's 45; 30 card citations |
| Muslim | 7,459 (every chain an entry) | ʿAbd al-Bāqī's 3,033 | about 2.5 × the number, introduction first (8 → 92, 2680 → 6740) | no | 1,631 of al-Minhāj's 2,255; 38 card citations (25 of them found by the text search, the rest by a unique short phrase) |
| Tirmidhī | 4,053 | 3,956 | 0 at 96, +16 at 1421, +70 at 2396–2621 | no | 8 card citations |
| Mālik | 1,985 | not measured | — | not known | none |
| Aḥmad | 1,374 (the translated part) | the Musnad's ~27,000 | — | no (counts) | none |

**The fix.** Per collection, `numbersLineUp` records the table's verdict.
Where the numbers do not line up but the relation was measured
(`numberBreaksTies`: Bukhārī, Muslim, Tirmidhī), the cited number is used
only where it lands in the file, and only to break a tie:

- `citedWindowFor(slug, cited)`: Bukhārī's window as before (300 behind, 10
  ahead); Tirmidhī's 10 behind, 100 ahead (127's); Muslim's 75 either side
  of a line through thirteen measured pairs (`citedPositions`: the median of
  al-Minhāj's confirmed numbers in each stretch of 250; 95 % of them lie
  within 42 of the line, and the cards' 25 within 33 but one).
- A short quotation (`chooseShortQuote`, `tiebreak`): the whole collection
  is read as before; where the words are in more than one family and exactly
  one has a member in the window, that one is chosen and marked `tiebroken`,
  with the nearest member of each other family as `rivals`.
- The text search (`NumberHint.window`, `TextMatchResult.tiebroken`): where
  contending families are within the ambiguity margin and exactly one has a
  member in a cited number's window, it is chosen, `tiebroken`, never
  `confident`, and the others are its alternatives.
- On a card a broken tie is offered to pick from, the chosen and the nearest
  other (`HADITH_TIE_CHOICES`, 2), part or whole: nothing is opened on the
  strength of a number. A single family in the window is found as before.
- Only the card path is given the tiebreak. The sheet and on-device search
  get the new windows, not the tiebreak. For collections whose numbers line
  up, the owner's earlier answer stands: the number never chooses between
  two (Q3 of `docs/plans/hadith-short-quote.md`). Mālik and Aḥmad are as
  they were. `findLocalHadith`'s ±10 number check is unchanged (it compares
  text at the cited number, and for Muslim finds nothing there; the text
  search before it has already searched the whole collection).

**Measured, the owner's cards** (each stored card's ḥadīth segments through
`enrichSegments` again, no provider call; local-data/results/hadith-numbering.md):

| | segments | "Translation unavailable" before | newly identified | of which: the toggle / two to pick from | newly English inline |
| --- | --- | --- | --- | --- | --- |
| stored cards (193; 181 of book 9260) | 210 | 100 | 9 | 4 / 5 | 0 |
| the comparison's Gemini cards (181) | 147 | 87 | 12 | 2 / 10 | 0 |

All 21 were read against the entries offered: in every one the ḥadīth chosen
first holds the quoted words and is the cited ḥadīth (Muslim 223 twice, 1637, 1742,
1843; Tirmidhī 2621; Bukhārī 304, 1296 twice, 2810, 3043, 3150, 3477 three
times, 3792, 6048, 2416 with Muslim 138; Tirmidhī 96 with Riyāḍ 19; Riyāḍ 21,
1290), and the second offered is the same ḥadīth in another wording or
collection (Riyāḍ's copy beside Bukhārī's, mostly) or another ḥadīth holding
the same words. **Newly wrong: 0.** No segment that was identified before
(the toggle, English, or a picker) changed: a tie broken by a number ends the
search before sunnah.com and the exact-number rule, and on these cards it
never pre-empted a match they made. Book 9260's numbered matn blocks, searched
as 125 searched them (6,247 searches): no change, as none cites a number of
these three collections. The owner's case A: Muslim 8 now lands among the
file's 17–167 (item 2, FOUND_ISSUES 136, has the card).

**The checks.** H, 345 expectations (330 before): the verdicts and windows
per collection; three words cited as Muslim 8 found in the file's 92, and
cited as Tirmidhī 300 in its 370; a tie broken in the pure rule, refused
without the tiebreak and where neither family is in the window; on the card
the two offered, nothing opened; the sheet's search still ambiguous; Riyāḍ's
tie still refused; ten words two Bukhārī ḥadīth share, cited 700, offered
500 then 740, and cited 300, still ambiguous. S4's ambiguity case now puts
both ḥadīth in the window, and its old shape (one in it) is a 135 case.
Against the parent's four `src/retrieval` files (with a stub of
`numberBreaksTies` appended), 11 of the new expectations fail (334/345). V
1206/1206, P and Q identical to their records, unchanged.

**Not verified.** The tablet: the picker is 125's, drawn on more segments
now. Muslim's line between 116 and 626 rests on no pair (al-Minhāj's export
holds three numbers there); a citation there is looked for along the line.
Mālik: no citation of it on the owner's data, so not measured. Whether
Tirmidhī's gap keeps under 100 past 2621 is inferred from the counts.

## 136. A short quotation is looked for without the card's or the passage's own ḥadīth (2026-11-30, the owner's order; measured)

**Fixed 2026-11-30** (commit "136." on `claude/hadith-numbering`). The
owner's order, item 2: "Short quotes: use the card's context. If a
neighbouring segment of the same card or block resolved to a ḥadīth whose text
contains this quote, use it. Also try every collection the citation names
(here Muslim AND the Forty), and Riyāḍ itself." His card: «أخبرني عن
الإسلام» (case A) beside eleven words of Ḥadīth Jibrīl found as Riyāḍ 60
(case B).

**What happened.** `enrichSegments` looked each ḥadīth segment up alone. A
quotation of three to five words was found only by a cited number; on the
owner's Riyāḍ sharḥ most of them cite nothing, because they are the
commentary quoting the ḥadīth it explains. 55 of the 100 unidentified ḥadīth
segments on his stored cards had no citation the parser could read. And the
citation «Ṣaḥīḥ Muslim 8 (ḥadīth of Jibrīl; also Forty Hadith of an-Nawawī,
no. 2)» named Muslim alone: the reference was split at the comma before «no.
2», so the Forty was never searched.

**The fix.**

- After every ḥadīth segment of a card is looked up, one that is still
  unidentified, or only offered among candidates (125), is looked for in the
  ḥadīth its context names (`identifyFromContext`, retrieval/enrich.ts):
  another segment of the same card identified with confidence (by text, a
  short quotation, or the cited number; never one offered among candidates),
  and the numbered ḥadīth the passage holds or comments on
  (`EnrichDeps.knownHadith`: the numbered matn blocks in the selection and
  the last one before it, `hadithInPassage` in ui/reader/translationSteps.ts,
  only in a book whose collection's numbers line up with its file, each
  confirmed by the block's matn at its printed number with `findLocalHadith`).
  A ḥadīth in a collection the segment cites is tried first, then the
  passage's, then the card's nearest.
- The proof is the words: the quotation, prepared as a short quotation is,
  lies in that ḥadīth's matn as consecutive whole words (`containsShortQuote`),
  with at least three words, twelve letters and two words that are neither
  the narrative formula (`isNarrativeFormula`) nor one of the commonest
  words («الله», «تعالى», «عن», «أن» …, `CONTEXT_COMMON`). The context names
  where to look, as a cited number does; it is not itself a proof.
- The reference is given as the other paths give it: the number where it is
  citable; the model's citation only where it names that collection within
  ten of the entry; otherwise the collection's name and «The model cited …»
  (commit "136. Review": the first version printed the model's citation
  unchecked over a ḥadīth found in another collection).
- What is shown is the rule of 115 and 128: a part keeps the book's words, no
  English, «Part of Riyāḍ aṣ-Ṣāliḥīn 60» and the whole ḥadīth behind the
  toggle; the note says why, «Identified from the passage: these words are in
  Riyāḍ aṣ-Ṣāliḥīn 60, the ḥadīth this passage comments on.» or «Identified
  from the card: …, which another segment of this card was found to be.» A
  quotation that is the whole matn would show the English; none measured is.
- A comma before «no. N» or «number N» no longer splits a reference
  (`parseHadithReferences`), and `NAME_THEN_NUMBER` reads «Forty Hadith of
  an-Nawawī, no. 2» as the Forty's 2.

**Measured** (local-data/results/hadith-numbering.md; each count after 135):

| | "Translation unavailable" newly identified | candidates become the toggle | newly English inline |
| --- | --- | --- | --- |
| stored cards, 210 segments | 10 (91 → 81) | 14 | 0 |
| Gemini cards, 147 segments | 4 (75 → 71) | 5 | 0 |
| book 9260, 4,593 excerpts with their block as the passage | 99 (1,241 → 1,142) | 673 | 0 |

The 33 card changes were read against the ḥadīth named, each: the quoted
words are in it and it is the ḥadīth quoted (Riyāḍ 6 for Saʿd's «اللهم أمض
لأصحابي هجرتهم» and «ولا تردهم على أعقابهم», Riyāḍ 7, 19, 21, 25, 26, 31, 41,
45, 52, 53 four times, 54, 55, 57 twice, 60, 241; Bukhārī's Ḥunayn, Usayd, an-Nuʿmān, Usāma,
Sulaymān b. Ṣurad and Saʿd ḥadīth where a neighbour was found there). **Newly
wrong: 0.** The book's 779 were counted, not read: each excerpt is words of
its own block and the ḥadīth is that block's, confirmed by its matn, so they
are right by construction (a dozen were looked at). Book 9260's searches as
125 made them, with no context, are unchanged. The two-word floor took twelve
excerpts that were the formula or the commonest words and a word or two
(«قال سمعت رسول الله») back out of the book's count; no card changed with it,
and the citation rule changed four cards' reference to the collection's name
(three now named after the cited Muslim's copy of the same ḥadīth).

The owner's case, the card rebuilt from his selection in book 9260 (the
commentary block on Riyāḍ 60 that quotes both): A was «No ḥadīth of the
imported Ṣaḥīḥ Muslim near number 8 …» and is, since 135, «Part of a ḥadīth
of Ṣaḥīḥ Muslim» (Ḥadīth Jibrīl, the file's 92) with the toggle; B, eleven
words of the shahāda that four Riyāḍ ḥadīth hold, was offered among four
candidates in this rebuild and is now «Part of Riyāḍ aṣ-Ṣāliḥīn 60», named
from the passage. Both are Ḥadīth Jibrīl. The owner reported B as «Part of
Riyāḍ aṣ-Ṣāliḥīn 60» already; his card's segment is not in the backup, so the
difference is not explained.

**The checks.** H, 366 expectations (345 before): three words identified
from the card in either order, from the passage, printed one off; out of
order, two words, words the ḥadīth does not hold, a printed number whose matn
disagrees, the formula alone and «قال الله تعالى» identify nothing; a
quotation found from the card in Bukhārī and cited as Muslim is named
«Ṣaḥīḥ al-Bukhārī» with «The model cited …»; six words offered among
candidates become the toggle beside the eleven; a neighbour itself offered
among candidates is no context; `hadithInPassage` past «[الشرح]», reaching
the next matn, and none for Bukhārī or no collection. 115's two-parts case
now expects its six words named from the card. Against the parent's
`enrich.ts`, `sunnah.ts`, `translationSteps.ts` and `useTranslator.ts`, with
stubs of the two new exports, 8 fail (354/362, before the formula case),
and against 9ef2b04's `enrich.ts` and `hadithText.ts` the review's two fail
(364/366). V,
four parser expectations (1210): the owner's citation names Muslim 8 and the
Forty's 2 and «, number 13» is read; a book number before «, no. N» and a
comma before a name are as before. P and Q identical to their records.

**Not verified.** The tablet. A real card made through the reader with
`knownHadith` (H runs the cut and the helper; the harness's `enrich` cases
pass the helper's answer, not the reader's). Books other than the Riyāḍ
sharḥ; a sharḥ of Bukhārī or Muslim gets no passage context, as its printed
numbers do not line up.

## 137. Nothing is offered where the search cannot choose, and a pick is lost with its card (2026-11-30, the owner's order; measured)

**Fixed 2026-11-30** (commit "137." on `claude/hadith-numbering`). The
owner's order, item 4: "When nothing is certain, offer the best one or two
candidates for me to confirm with a tap; store my confirmation per passage."

**What happened.** 125's picker was drawn only on a part the text search
chose without confidence. A segment the search could not choose at all,
«This text matches more than one ḥadīth …» or «These few words occur in more
than one ḥadīth …», showed "Translation unavailable" and nothing to confirm.
And a pick was kept on its card alone (`hadithPicked`): a retranslation set
the segment afresh and lost it, and another card over the same words never had
it.

**The offer.** Where the text search ends ambiguous between two ḥadīth, each
matched on at least `MIN_MATN_WORDS` words that are not the narrative formula,
and each with an English, the two are offered to confirm (`ambiguousOffer`,
retrieval/enrich.ts), shaped as 125's uncertain part, so the card draws the
same picker: no English, no source, the ambiguity's note and «The 2 closest are
offered below to confirm; none is shown until you choose one.»
(`hadithOfferedNote`). Where a short quotation is in more than one family and
at least one lies where the cited number lands, and nothing else answers
(sunnah.com, the exact-number rule), and there are exactly two families, the
two, the one in the window first (`ShortQuoteChoice.offered`), with two words
past the formula (commit "137. Review": the first version offered the nearest
two of any number of families, against this entry and the README). Not
offered: an ambiguity among three or more, by text or as a short quotation (on book 9260 a sentence many ḥadīth
share, the shahāda or the tahlīl, whose two offered were most often both
others); one whose contenders matched on the formula («جاء رجل إلى رسول الله
فقال», 123's «لا تغضب»); one where an offered ḥadīth has no English.

**The confirmation, per passage.** A tap on a candidate is stored, as before,
on its card, and now also as the passage's confirmation (`HadithConfirmation`,
store `hadithConfirmations`, DB_VERSION 13, made by the storage specialist):
keyed by the book, the block that holds the quoted words and those words
folded (`hadithPassageKey`, retrieval/hadithChoices.ts). Not the card, nor
offsets: the model brackets and spells the quotation its own way and cuts its
segments differently each time, so two cards over the same words have
different offsets, while the folded words in one block are the same. A
quotation no one block holds keeps its pick on the card only. Every card of
the book is shown with the confirmations applied (`withHadithConfirmations`,
in `useTranslator`'s `cards`): a segment offering the confirmed candidate,
and not picked on its own card, shows it picked. Shown so, never written so:
collapsing or picking writes the card as stored. A tap that takes the pick
back removes the confirmation. The store is per book (taken with its book,
kept when the book is replaced), in the work backup (an older backup imports
as before) and in the whole-tablet transfer; a shared chapter's adapter has
none, so a visitor sees only the picks stored on the owner's cards, labelled
«the owner's choice» as before (125).

**Measured** (local-data/results/hadith-numbering.md; after 135 and 136):

| | "Translation unavailable" now offering candidates | segments offering 1 / 2 / 3+ candidates in all | newly English inline |
| --- | --- | --- | --- |
| stored cards, 210 segments | 6 (81 → 75) | 14 / 11 / 1 | 0 |
| Gemini cards, 147 segments | 4 (71 → 67) | 11 / 12 / 0 | 0 |
| book 9260, 6,247 searches as 125 made them | 20 (1,313 → 1,293) | 981 / 56 / 11 | 0 |
| book 9260, 4,593 excerpts with their block's context | 9 (1,142 → 1,133) | 306 / 31 / 10 | 0 |

The ten card offers were read: in each both candidates hold the quoted words;
in eight the first or second is the ḥadīth quoted (Saʿd's, the ʿĪd sermon,
the dead of Badr, Ḥāṭib's twice, Mūsā's patience, the false oath's, «ألا وإن
في الجسد مضغة»); in two (one card's segment, stored
and Gemini) «أحيني ما علمت الحياة خير لي» offers two copies of ʿAmmār's
duʿāʾ in an-Nasāʾī, whose words those are, and not the cited Bukhārī 5671 /
Muslim 2680 (Anas, «ما كانت الحياة»): the book's wording is ʿAmmār's. On book
9260, of the 20, 12 offer the block's own Riyāḍ entry, 6 the same ḥadīth in
another collection or printed twice, and 2 two other ḥadīth that share the
quoted sentence (printed 1377 «لا حسد إلا في اثنتين», 1588 «ثلاثة لا يكلمهم
الله»): **2 offers hold only other ḥadīth**, labelled as candidates and
opened only by a tap. Before the two floors above were added, 6 more card
segments and 23 more of the book's were offered, among them «لا تغضب» (123)
and the shahāda's excerpts, each with two wrong ḥadīth.

**The checks.** H, 378 expectations: S4's and 135's ambiguities now offer
their two, the nearer first, with the note word for word; a formula-only
ambiguity offers nothing; the passage key (two bracketings one passage,
another book or block another, across two blocks none) and the confirmation
shown (a retranslated card picked, the card's own pick winning, a card
without the confirmed candidate and another block left alone). P:
`sharh-*-hadith-choices` asserts, beyond 125's, one confirmation row for the
picked candidate keyed by book, block and words (block 5 given the invented
reply's words for the scenario and put back), the card stored again with no
pick showing it picked after a reload without the pick being written, and
the row gone when the pick is taken back. Re-recorded (LANES rule 4), with
the scenarios that changed listed in the commit. D: the store, an upgrade
from 12, the three methods, the backup round trip and an old backup
(re-baselined by the storage specialist: 47 scenarios, 44 before).

**Left as it is, found by the review.** Taking a confirmation back is
lopsided: cleared on card B, where it was only shown, it is gone from every
card but A, where the tap was made and which keeps its own stored pick; and a
different pick on B replaces the confirmation while A keeps its own. Two
cards over the same words can then show different picks, each labelled «your
choice», and nothing says a shown pick was made on another card. A card
whose range begins at the matn and one over the commentary alone may find
the quoted words in different blocks, and are then two passages.

**Not verified.** The tablet: the picker on more segments, and a pick
showing on another card. A shared chapter showing a confirmation (by reading:
the adapter returns none). A card over words that span two blocks (no
confirmation, by design and by H).

## 138. A part of a ḥadīth shows none of its verified English inline (2026-11-30, the owner's order; measured)

**Fixed 2026-11-30** (commit "138." on `claude/hadith-numbering`). The
owner's order of 2026-11-30, item 3: "Verified excerpt for parts, as asked
before: the model picks the sentence span of the verified English that
matches the quoted Arabic; accept it only as a verbatim substring; show it
inline labelled "excerpt from <collection> <number>"; the full ḥadīth stays
behind the toggle. The model selects, never writes. Test on B." The earlier
request was not found in FOUND_ISSUES, DECISIONS, docs/plans or the
harness's results. The rules are in DECISIONS, "Decided for 138".

**What happened.** Since 115 a part of a verified ḥadīth shows the book's
Arabic and the note «Part of Riyāḍ aṣ-Ṣāliḥīn 60 …», and since 128 the whole
ḥadīth's English behind "Show the full ḥadīth". Nothing of that English was
inline, though the sentence that renders the quoted words is in it: B
(«أن تشهد أن لا إله إلا الله وأن محمداً رسول الله», part of Riyāḍ 60, 361
words of English) showed none of it until the toggle was opened.

**The excerpt.** retrieval/excerptUnits.ts cuts the whole ḥadīth's English,
exactly as `composeEnglish` composed it, into numbered sentences: the
narrator's line, then each sentence (after . ! ? and any closing quotation
mark, before a capital; not after «i.e.» and the like or an initial).
translation/hadithExcerpt.ts sends the quotation, the entry's Arabic and
those numbered sentences and asks for the first and last of the fewest that
translate the quotation: a strict tool `choose_sentences` `{found, first,
last}`, tool_choice auto, a text fallback that reads only the numbers. The
excerpt is the app's slice of the stored English between them. It is kept
only if it is not the whole English, not the narrator's line alone, at most
2.5 English words for each quoted word plus its longest sentence, at least
half a word for each quoted word, and within 0.15 of where the quoted words
lie (`PLACE_SLACK`), measured as a share of the matn after its chain and of
the English after the narrator's line (the dataset gives neither text
sentence by sentence). Nothing is asked
where the English is one sentence after the narrator, or the quoted words
cannot be placed in the Arabic.

**When and of whom.** Right after enrichment (whose rule that nothing there
reaches a model stands), on its answer: the parts know their entries then
(`verifiedEntryOf`, enrich.ts; not stored). Claude Haiku 5.5 whenever a
Claude key is set, at effort low, max_tokens 16,256 (`excerptMaxTokens`:
the answer's 256 and the thinking room of 113), one try, 20 s at most;
otherwise the card's Gemini model with a responseSchema; never on device or
offline. A retranslation keeps the replaced card's excerpt for the same
ḥadīth and words. An uncertain part (125, 137) asks when a candidate is
picked, and keeps the excerpt on that candidate. The cost is the card's.

**Facts used** (the claude-api skill, read 2026-11-30): `claude-haiku-5-5`,
0.10 / 0.50 USD per million tokens in / out up to 100,000 tokens of prompt,
as `PRICES` has it; Haiku 5.5 thinks by default at effort `medium`, and
thinking counts against `max_tokens`; the skill advises a lower effort over
`thinking: disabled` for a short answer. It also says Haiku 5.5 accepts a
forced `tool_choice` and `disabled` thinking at `high` or below, unlike Sonnet
and Opus 5.5 (the order for this work said both were 400s); CLAUDE.md trap 4
is followed all the same. Gemini's request reuses the app's own shapes
(responseSchema from translation, `maxOutputTokens` 4000 from QUL compile);
its documentation was not read for this.

**Live, through the harness** (2026-11-30, `local-data/results/excerpt-*`;
cases `excerpt-b-claude`, `excerpt-b-gemini`, `excerpt-card-*` for each of
the 111 stored cards with a ḥadīth segment, and `excerpt-gemini-*`, 14 of
them on Gemini). 95 requests in all: 77 to Haiku 5.5, 0.0268 USD, and 18 to
Gemini Flash Lite 3.5 (B twice on each, 0.0010 USD a time on Haiku; the
first B run was under the place rule's first form, below).

- **B.** Both models chose sentence 6 of 22, «He (ﷺ) replied, "Islam is to
  testify that none has the right to be worshipped but Allah, and that
  Muhammad (ﷺ) is the Messenger of Allah; that you observe Salat …"», the
  sentence that holds the quoted shahāda and the four pillars after it: shown
  under «Excerpt from Riyāḍ aṣ-Ṣāliḥīn 60». The card's other part,
  «أخبرني عن الإسلام» in Muslim's file, both chose sentence 16 of 33 («…
  Muhammad, inform me about al-Islam.»), right; the place rule's first form
  refused it, measuring the place over the whole entry, whose chain is 44 of
  its 328 words. It now measures after the chain, with 0.15 of the text as
  slack, and shows it.
- **The owner's measure, on Haiku** (the final rules applied to the
  recorded answers; no request sent again). 123 part segments on the 112
  cards: 97 confident, 26 offered among candidates (no request at
  translation). Of the 97, 69 show an excerpt; 18 have an English of one
  sentence after the narrator, and 2 quotations could not be placed, so
  nothing was asked; 8 parts (6 requests) were refused: the whole English
  chosen (2, right but what the toggle shows), more than 2.5 words a quoted
  word (1, the right span of a duʿāʾ the dataset gives in transliteration
  and in English), under half a word a quoted word (1: 470 quoted words of a
  long story given three of its sentences), not near the place (1 request,
  three parts of one card: «واعلموا أن الجنة تحت ظلال السيوف», the right
  sentence, refused because the English's narrator line holds a preamble the
  Arabic has after its chain), and none found (1). 73 requests, a median of
  1,582 tokens in (at most 13,246) and 184 out (at most 489, thinking
  included), 0.00034 USD each.
- **Read against the Arabic, every accepted excerpt** (67 requests, 69
  parts): no excerpt is the wrong sentence. 68 parts hold the whole quoted
  passage; 1 holds its first half only (card 0o1atu, segment 4: the sentence
  on the opening in Gog and Magog's wall, without Zaynab's question and the
  answer that follow in the quotation), shown. Of the 6 refused requests, 4
  refused a right choice (the whole twice, the transliterated duʿāʾ, the
  place), 1 a true but partial one (three sentences of 470 quoted words) and
  1 had no choice: the rules caught no wrong sentence, because the models
  gave none.
- **Gemini** (14 cards and B): its choice was Haiku's on 15 of 16 requests.
  On the 470-word quotation it chose the story's last sentence, a true part
  of the quotation, refused as under half a word a quoted word; the rule was
  added for this and Haiku's three sentences of the same quotation.
- **Not measured live: book 9260's numbered blocks.** Offline, by where the
  quoted words lie (phase 1, the place rule's first form): of its 137
  confident whole-block parts, 103 would be neither the whole English nor
  too long; 17 more offer candidates.

**Cache keys and storage.** No prompt, profile, provider or model string of
the translation changed: cache keys are unchanged (Q's pinned values are
identical), and a card made before is still a cache hit and has no excerpt
until it is retranslated. A new optional field `hadithExcerpt` on a segment
and `excerpt` on a `HadithChoice`; no schema change. The popover counts a
shown excerpt in the length that chooses popover or sheet.

**The checks.** V (`npm run verify`) 1,244 (34 new): the cut (narrator,
quotation marks, «i.e.», the trailing « .»), every rejection (a sentence far shorter than a long quotation among them), the accepted
slice verbatim, a candidate's entry from its name, enrichment's part knowing
its entry and a copy of it not, a retranslation keeping an excerpt without a
request, what the card shows, copies and filters, the provider rule, and the
request answered by canned replies (a good span, a text reply, the whole,
out of range, found false, a refusal, an error, one sentence). Q: 15 new
scenarios (`excerpt.*`), the request for each provider and how each answer
ends; the other 174 identical. P: two new groups, the verified excerpt on
Claude and on Gemini, five scenarios each, on the sharḥ book with three of
its invented entries given an English of several sentences in B's shape: a
good span shown inline with its label, chip and line, the toggle unchanged;
a span not where the words are, numbers that are not sentences, and a
refusal, each leaving the part as before; an uncertain part asking nothing
until a candidate is picked, then its excerpt shown and stored, and nothing
asked when it is picked again. The other 63 scenarios byte-identical.

**The gates.** Typecheck and build clean; `npm run layers -- --check`: no
cycle, the eleven rules hold. H 381/381, R 92/92, S 51/51, D identical to its
record. U never passes on this PC (98); dumped for this commit and for its parent (312f30f, a worktree in scratch), the two are identical, 358 of 358 files, and 175 match the manifest, the same as the parent. `npm run repro:compare -- verses` passes (119–122, 132,
133). `node scripts/repro.mjs --reuse --no-paid`: 27 passed, 14 failed, all
14 explained; eight `explained` notes that 135–137 had made untrue were
rewritten in `local-data/cases.json` (part-002w5q, older-0d14l2, older-0k13s5,
older-1e1ddc, older-9m12o6, older-7a1d69 now pass; older-006yg0's and
older-0081n2's second segments are now offered, not silent).

**Re-recorded** (LANES rule 4), only by adding: Q's 15 `excerpt.*`
scenarios (the other 174 identical) and P's 10 `excerpt-*` scenarios (the
other 63 byte-identical, no request of theirs changed).

**Not verified.** The tablet: the excerpt above the note in both layouts,
and its length in the side panel. A shared chapter carrying it (by reading:
`buildBundle` keeps segment fields). The Gemini request's `maxOutputTokens`
for a thinking model. A confirmation shown on another card (137) has no
excerpt there unless picked on that card. Known from the review, left: a
Gemini request past the 20 s is abandoned, not aborted, and its late reply
is neither shown nor counted; two quick picks of different candidates can
lose one stored excerpt and its cost (asked again at the next pick), as the
card's other writers can; and a card with a confident part is stored up to
20 s later than before.

## 139. A verse quotation's start can reach back into the āyah before it (2026-11-30, measured; fixed in fix batch 3, 2026-12-02)

Found while fixing 130. `locate` extends a run letter by letter both ways
from its anchor, and the corpus runs one āyah into the next with no space,
so a book word before the quotation whose letters end the previous āyah is
taken in. In book 9260 «عقوبة عاد (إِرَمَ ذَاتِ الْعِمَادِ) …»: «عاد» folds to
«عد», the last two letters of 89:6's «بِعَادٍ», so the entity is 89:6-89:10
and its tint begins at «عاد». One of the 31 ranges left over the
comparison's 181 cards after 130. Rounding the start up to a whole word of
the muṣḥaf, as 130 rounds the end, fixes this one and loses quotations
that leave off a word's prefix («كلمة الله هي العليا» for 9:40's
«وَكَلِمَةُ ٱللَّهِ»), so it was not done (DECISIONS, fix batch 2). A fix
could accept a start inside a muṣḥaf word only when the letters before it
in that word are a prefix (و, ف, ب, ل). Left unfixed.

**Fixed (fix batch 3, 2026-12-02), by another rule than the one above.**
Reproduced with the detector: «عقوبة عاد (إِرَمَ ذَاتِ الْعِمَادِ …)» gave
89:6–89:8 with «عاد» tinted. The prefix rule suggested here would not have
caught it: «بِعَادٍ» opens with «ب», a prefix. What sets it apart is that the
start lies inside the last word of an āyah. `QuranIndex.ayahTailEnd`
returns the next āyah's start for such a run, and `scanWindow` moves the
start there; a start inside any other word is kept, so «كلمة الله هي
العليا» is still 9:40 (check V has both). Measured on book 9260 after 145:
seven entities change, each losing one book word the previous āyah's last
letters had taken in («عاد», «أحد؛», «أن» twice, «سعيد؟», «لا}», «إن»), the
reference moving with it (89:6–89:10 → 89:7–89:10, 72:22–72:23 → 72:23, …);
all better. Cards (181 + 180): no segment changes; the one card with this
passage places 89:7–89:10. Stored entities change only at Re-detect
(Settings) or a re-import, as for 129 and 130.

## 140. A quotation that runs across the end of an āyah closed by U+200F is split (2026-11-30, by reading; fixed in fix batch 3, 2026-12-02)

Found by the review of fix batch 2. 820 āyāt of the bundled muṣḥaf end with
an invisible U+200F after an open tanwīn, and `quranFold` keeps it; book
text never has one. So a run from the end of one of those āyāt into the
next stops at the mark, and the quotation is found, if at all, as two runs
that must each reach four words. Not measured. Pre-existing. A fix would
drop U+200F in the fold (on both sides, and the word ends 130 added after
a word's last letter would then be the only ones needed). Left unfixed.

**Fixed (fix batch 3, 2026-12-02).** Reproduced first with the detector
on synthetic quotations: «ولهم عذاب عظيم ومن الناس من يقول آمنا بالله»
across 2:7–2:8 came out as 2:8 alone, its first three words lost, and
«إن الله على كل شيء قدير يا أيها الناس اعبدوا …» as 2:20 (partial) and
2:21. `quranFold` (`lib/arabic.ts`) now deletes U+200F, on both sides; each
is now one entity. Dropping the mark alone made ties worse, which the same
change fixes: `locate` (`quran/quranIndex.ts`) now compares candidates by
the letters that stand in whole words on both sides (`keptLength`; the book's
word edges come from `scanWindow`), not by every letter that agrees. A
letter of the book's next or previous word that agrees with part of a
muṣḥaf word makes one of several equal quotations the only one, and the
mark had been hiding one such case: «وما للظالمين من أنصار» ends 2:270,
3:192 and 5:72, the last two with the mark, and without it a book's «ل»
after the phrase ran into 5:73's «لقد», so 5:72 came out alone, as exact.
Rounding only the end to a muṣḥaf word, tried first, did worse (the
basmala before «المقدمة» became 27:30 exact, as 27:31's «ألا» folds to «ل»;
«الحمد لله رب العالمين» after «قال» became 39:75 exact by the «ل» of
«وقيل»; both were ties before), so both ends and both sides' words are
counted. The run itself still keeps a start inside a word (139). The
four-word floor is unchanged; the eleven-letter floor is on the longest
raw run among those that tie, as it was on the longest run before (the
review of this fix found it on the first tie's run, which made «يا أيها
الذين آمنوا», ten letters, depend on which tied āyah comes first; check V
pins the order-free floor).

Measured on book 9260 (every block, the bundled muṣḥaf): 6,740 verse and
ḥadīth entities before, 6,626 after. 41 groups of adjacent āyāt split at
the mark are now one entity (83:7–83:11, 62:2–62:3, 81:19–81:20 where 69:40
was a tie, 79:13–79:14 for a quotation 37:19 had been named for); 123 stock
phrases called exact because the mark hid their other occurrences are now
ties (partial), e.g. «إن الله على كل شيء قدير», «كونوا قردة خاسئين» (2:65,
7:166); 47 entities were gone before the floor was made order-free, and
15 of them are back since, as ties («رضي الله عنها: ما» was 58:22 exact
and is now a partial; «{يا أيها الذين آمنوا}» likewise); the 32 still gone
were read one by one and are phrases that were never a quotation of the
āyah named («قال الحمد لله الذي» as 17:111, «لأن كثيرا من الناس» as
14:36, «ما عند الله خير» inside a ḥadīth as 3:198); the rest move between
partials. Over the comparison's 181 cards and the backup's 180
(enrichment replayed, the ten hadith-json files in memory) two cards show
something different, both better: 83:7–83:9 now shown verified where only
83:10–83:11 were, and «سحر مستمر» shown as part of 54:2 instead of under
54:3 (re-run after the floor was made order-free, below: two cards'
placements change, none of what a card shows). `npm run repro:compare --
verses` passes, with those two rows changed.
Check V pins it (six checks; three fail on the code before; the others
guard the ties and the floor).

**Found by the batch's own comparison against its base (2026-12-02).**
Comparing whole words let a function word of two folded letters or fewer
at a run's edge decide a tie, because it is a whole muṣḥaf word in one āyah
and part of one in the others: «في سبيل الله، وما» became 3:146 exact (three
were ties before the batch, two were not detected), «بالله واليوم الآخر أن»
9:44 exact (three new), «في سبيل الله فإن» 4:89, «من يشاء من عباده أن» 16:2,
«يوماً أو بعض يوم. قال» 2:259. Ties are now compared on the run's core,
without such words at either edge (`keptLength`); of runs whose cores tie,
the one that keeps most is reported, so the entity still takes the word
in. Against the batch's base on book 9260: no phrase of the commentary is
now named after one āyah as exact that was not before (one, «يقاتل … في
سبيل الله فيقتل», is 4:74's own wording and is exact by it); about thirty
that were exact are gone or ties. Thirteen stock phrases are newly detected
as ties («في سبيل الله أو», «بالله واليوم الآخر أن»): a partial tint where
there was none. And 18:46 quoted from a block's start, whose last word
«أملا» folds to two letters, is now a tie with 19:76, which differs only in
that word. Those two are worse than the base at the level of the reader's
tint; no card shows anything different for them (one comparison card's
placed verses gain a tie). Left for the owner: DECISIONS, "Fix batch 3",
140 (the short edge words). Check V pins the three phrases (fail before).

Stored entities change only when detection runs again: Settings' Re-detect,
a re-import, or `ensureEntities` after the biography index changes, as for
129 and 130. No translation cache key, no schema and no stored text depends
on the fold (`cacheKeyFor` hashes the selection, profile, glossary,
provider and model). One visible side effect, harmless by reading: the
muṣḥaf vowelling of a quotation (`vowelledQuote`, the Vowels control)
now carries the invisible U+200F of the muṣḥaf's word where it ends at one
of those 820 āyāt (before, `cutWordEnd` cut it off) or runs across one
(before, not found at all), as the muṣḥaf text the sheet shows already
does.

## 141. Settings names an on-device profile's provider as Gemini (2026-11-30, measured; fixed in fix batch 4, 2026-12-02)

Found while checking the fix that parked the on-device translator. With
Experimental features on and a profile set to on-device, Translation
profiles says "This profile runs on Gemini — opus-mt-ar-en" and the
Translation section's model list offers Gemini's models with none of them
chosen: `providerFor` and `modelsFor` fall back to the default provider for
any id that is not a cloud one. Pre-existing; with the switch off (the
default) the profile runs on Gemini and both say so correctly. Left
unfixed.

**Fixed (fix batch 4, 2026-12-02).** Reproduced first with a probe on the
dev server: Experimental features turned on in About and every profile
written with `providerId: 'offline'`, `model: 'opus-mt-ar-en'`. Translation
profiles said "This profile runs on Gemini — opus-mt-ar-en", and the
Translation section's Model list showed Gemini's models with Flash 3.8 drawn
as chosen (the browser's first option, since none matched). Both now ask
whether the profile runs on `OFFLINE_PROVIDER_ID` before the cloud lookups:
Translation profiles says "This profile runs on this device — OPUS-MT
Arabic→English — small", and the Translation section shows, in place of the
Model list, "This profile runs on this device, on OPUS-MT Arabic→English —
small, chosen in Offline translation below. Choose a service above to run it
in the cloud instead." The same probe then read both. With the switch off
nothing changes: the running profile is Gemini's, as before.

## 142. A catalog batch's book started while another crawl runs is reported done and never crawled (2026-11-30, by reading; fixed in faster import, 2026-12-02)

Found while fixing 81, its mirror. `CatalogImportBatch` creates each book and
then awaits `crawler.start(book.id)`, which returns at once if the crawler
is busy — with a book added by hand in the gap between two of the batch's
books, say, or one resumed from the Library. It then reads
`crawler.current`, finds another book's progress there, and marks the row
'done' (`finished.bookId === book.id` fails, so not 'partial'): a book
reported imported, created, never crawled, its entities never built. The
Library's Resume import and the crawl panel's Resume are no-ops in the same
way while another book crawls. Not measured. Pre-existing. A fix could have
the batch wait for the crawler to be free, or a crawl queue in `Crawler`
(DECISIONS, fix batch 2, 81). Left unfixed.

**Fixed (faster import, 2026-12-02).** `start` now resolves with how it
ended, `'busy'` when another crawl was running, and `whenIdle()` resolves
when none is. The batch waits for the crawler and starts again, saying so on
its row, and reads its outcome from `start` instead of `crawler.current`;
"Stop now" pauses only the batch's own book. The Library's Resume import says
another book is importing instead of opening a screen for it. Check V, "142".

## 143. Two crawls can start together in the gap before `Crawler.start` says it is running (2026-11-30, by reading; fixed in faster import, 2026-12-02)

Found by the review of fix batch 2. `Crawler.start` returns at once when
`running` is set, but sets it only after four IndexedDB reads (`getBook`,
`listTocNodes`, `listFetchedPageIndices`, `getCrawlState`,
`ingest/crawler.ts`). Two starts inside that gap — a catalog batch's next
book and a tap elsewhere — both run, share one `progress` and one `paused`
flag, and double the rate of requests to Shamela. It also narrows 81's fix:
while a batch's next book is in those reads, Add book sees nothing running
and its Import can start a second crawl. A few milliseconds; not measured.
Pre-existing. A fix would set `running` before the first await and clear it
if the reads fail. Left unfixed.

**Fixed (faster import, 2026-12-02)** as suggested: `running` is set before
the first await and cleared in `finally`. Check V, "143".

## 144. The work backup's Send through the proxy has no guard against a tap before its render (2026-11-30, by reading; fixed in fix batch 4, 2026-12-02)

Found by the review of 79. `BackupSection.relay` shows busy from the tap,
which 79's fix copied, but has no ref: a second tap that reaches the
handler before React has rendered the disabled buttons (two clicks
dispatched in one task) still starts a second upload under another code.
79 added the ref to the whole-tablet copy and was measured there; this copy
was not measured. Left unfixed: not one of the batch's issues.

**Fixed (fix batch 4, 2026-12-02).** Reproduced first with a probe on the
dev server given a placeholder proxy (`VITE_PROXY_URL`) whose requests the
browser holds unanswered: a work backup exported, then Send through the
proxy clicked twice in one task. Two uploads started, under two codes. (Two
clicks in consecutive tasks sent one: React renders the disabled button in
between.) `BackupSection.relay` now has the same ref as `DeviceTransfer`'s,
set at the tap and cleared when the upload ends; the same probe then started
one upload.

## 145. A whole quotation of an āyah whose opening another āyah shares is split between the two (2026-11-30, measured; fixed in fix batch 3, 2026-12-02)

Found by the last review of fix batch 2. «(إِنَّ فِي خَلْقِ السَّمَاوَاتِ
وَالْأَرْضِ وَاخْتِلافِ اللَّيْلِ وَالنَّهَارِ لَآياتٍ لِأُولِي
الْأَلْبَابِ)», all of 3:190, is detected as two entities: 2:164 for «إِنَّ
فِي خَلْقِ السَّمَاوَاتِ وَالْأَرْضِ وَاخْتِلافِ», which 2:164 also opens
with, and 3:190 for the rest. Measured on main (e2d305e) and after the
batch, with and without a citation after it; the comparison's cards show it
in book 9260 (2:164 and 3:190 in one block). `locate` keeps the longest run
from each anchor and reports the first of a tie, and the scan then takes the
remaining words from the next anchor, so the āyah the whole quotation
belongs to is never asked about. Not measured beyond this case.
Pre-existing. A fix could try, for a run that ends before the quotation
does, whether another occurrence of the same opening runs on further. Left
unfixed.

**Fixed (fix batch 3, 2026-12-02); the cause was not the tie alone.**
Reproduced with the detector, bracketed and vowelled, and bare: 2:164
(partial) and 3:190. The run stops at «اللَّيْلِ», which the book writes
with two lāms and the muṣḥaf («ٱلَّيۡلِ») with one; the fold does not join
the two, so the scan starts again after that word, and the opening before
it ties between 2:164 and 3:190 and takes the first. Quoting all of 2:164
split at the same word. Now `locate` reports every tied run (`ties`), and
`joinAcrossOneWord` (`quran/detectEntities.ts`) joins two runs one book word
apart when one place of the first (it, or an āyah it ties with) ends one
muṣḥaf word before a place of the second begins, and that muṣḥaf word is
within two letters of the book's word (`QuranIndex.oneWordBetween` finds
the word, `nearSpelling` compares); more
than one such pairing is still a tie. A book's own word between two
quotations joins them only when it is within two letters of the muṣḥaf's
word (`nearSpelling`; check V has «وهذا», three letters from «ليل»).
Letters are counted after the fold, which drops every alif and hamza: two
words of at most two such letters always join (check V: «في» for 2:255's
«من»); any other pair joins when one becomes the other by changing, adding
or removing at most two letters. The review of this fix asked about it and
it is the owner's call (DECISIONS, fix batch 3, 145). Measured on
book 9260 after 140: 68 groups change. 57 are one quotation
split at one word spelled otherwise, now one entity of the same āyah
(«امرئ», «إيتاء», «الليل», «الربا», «فقالت» for «قالت», «نفسه» for
«نفس»); in nine more the whole of 3:190 (or 3:190–3:191) was 2:164 for its
opening and is now 3:190; one 2:134 phrase joined and still a tie; one
already whole quotation (80:34–80:37) now also takes in its last words
across a page break. On
cards (181 + 180, enrichment replayed): no segment changes; three cards'
placed verses become the one quotation. The verse check passes, unchanged
from 140. Check V pins it (five checks; three fail on 140's code: the
book's long word in the gap passes on both, and the short word is the
rule's own case). Stored entities change only at Re-detect (Settings) or a
re-import, as for 139; the on-device and Explain passage cut
(`passageCut`), which detects as it goes, changes at once.

## 146. Explain skipped the author's other uses of the phrase as "the passage itself" (2026-12-01, measured)

Found while building check P's Explain scenario for the library sources. The
own-library search (`searchLibrary` in translation/explain.ts) left out every
block of the selected book whose text held the selected phrase, meant to
keep the passage from being cited as evidence about itself. That also threw
away every other place the same book uses the phrase: in P's synthetic book
the one other block with «بيان لما سبق» was never offered, and in a real
sharḥ it is the author's own other explanations of a term, which "Same
author first" exists to find. Pre-existing. Fixed in this change:
`OwnBooksSource` skips only the blocks the selection spans (DECISIONS,
"Explain via library sources", 8).

## 147. ProxyUnavailableError tells every caller about importing books (2026-12-01, by reading; fixed in fix batch 4, 2026-12-02)

Found while wiring Shamela's MCP server through `WebHttpClient`. The error's
message ends "import on a desktop with "npm run dev" and move the book
across with Library transfer", whatever the request was for. A retrieval
lookup (dorar.net, quran.com) refused in a build without a proxy would say
the same. Shamela's source gives its own wording for this case
(`retrieval/library/shamelaMcp.ts`); the others still pass the message on
where they show it. Pre-existing. Left unfixed.

**Fixed (fix batch 4, 2026-12-02)**, as the owner asked: "each caller gets a
message about its own request, not about importing books." Every place the
error can be thrown or shown was found first: `WebHttpClient` throws it for
the five proxy-only hosts (shamela.ws, api.sunnah.com, dorar.net,
mcp.shamela.ws, api.turath.io; quran.com works without the proxy and is
never refused). Shamela's import (`ingest/importer.ts`, the crawler and the
catalog's batch import through them) showed it as is, and so did dorar.net's
grading lookup (the ḥadīth sheet's "No grading found. …") and its Settings
test; sunnah.com's fetch swallows every failure, so nothing of it is shown;
Shamela's MCP source and turath.io's already had their own wording; the
relay (`library/relayTransfer.ts`) and the share links never reach it, the
relay having its own "This build has no proxy" message. Reproduced with a
probe (not committed) built as check Q is, a production build with no
`PROXY_URL`: the import, the dorar lookup and the dorar test all ended with
the import's advice ("The request did not complete: https://dorar.net
cannot be reached from this deployment. … move the book across with Library
transfer."). Now the error's own message names the host and the reason only;
the import wraps it with its advice (`withImportAdvice`, `getForImport`, used
by `fetchBookPreview` and the crawler), dorar.net's lookup and its Settings
test say "dorar.net can only be reached through the proxy (proxy/worker.js,
its /dorar route), and this build was made without one." (`DORAR_NEEDS_PROXY`),
and the MCP and turath sources keep their wording, telling the error by
`isProxyUnavailable` (`platform/http/HttpClient.ts`) instead of the name
inline. The same probe then gave the import its advice and the dorar lookup
its own sentence. Not seen on a deployed build: every deployed build has had
the proxy since it was set up, so only a build without `PROXY_URL` shows any
of this.

## 148. A passage's scripture cut misses a ḥadīth outside the book's marks for speech (2026-12-01, by reading; fixed in fix batch 3, 2026-12-02)

Found by the review of Explain via library sources. A passage Explain quotes
from another book has no ḥadīth entities, so `withoutQuotedSpeech`
(translation/offline/passageCut.ts) cuts out what stands between ((…)) or
«…» and leaves the rest as prose for the model. A ḥadīth written without
those marks (after «قال ﷺ:», say) reaches the model as prose, and so does a
quotation holding a digit, which `quotedSpeechIn` skips as a citation: a
footnote marker «(١)» inside a quoted ḥadīth is enough. Its English is then
the model's, marked "(model)" on the card but not as a ḥadīth. Not measured
on real passages. A fix could cut after the prophetic formulas too, and read
a digit inside a quotation as a marker rather than a citation. Left unfixed.

**Fixed (fix batch 3, 2026-12-02).** The passage cut now serves Sources'
quotes (Explain stopped quoting passages on 2026-12-02). Reproduced first
in check V with invented text: words after «قال ﷺ:», and after «قال صلى
الله عليه وسلم:», reached the model as prose; so did a quotation in «…»
or ((…)) holding a footnote marker «(١)». Both fixes are the entry's own:
`quotedSpeechIn` (`retrieval/modelWording.ts`) reads a parenthesised
marker of up to three digits as a marker, not a citation, and allows one
inside ((…)); `passageCut` also cuts out, as quoted speech, the words after
a prophetic honorific and a colon (optionally «قال» or «يقول» between) up
to the sentence's end, when they are three words or more. The second is in
the passage cut only. The first is shared with the cloud cards' "model's
wording" marks (133): the verse check and the card replays (181 + 180)
show no change. V 1626/1626 (five new, four failing before).

## 149. sunnah.com is asked for Muslim's numbers without their letter, and for a Forty it does not serve (2026-12-01, measured; fixed in sunnah-dump-import for a collection imported from sunnah.com's dump, 2026-12-03)

Measured with the owner's key on the day it arrived. `fetchHadith` asks
`/v1/collections/{slug}/hadiths/{n}` with the cited number as the model
wrote it. sunnah.com numbers each narration of a Ṣaḥīḥ Muslim ḥadīth with
a letter after a space: the Ḥadīth Jibrīl is `"8 a"` to `"8 e"`
(`/collections/muslim/books/1/hadiths` lists them so), and
`/hadiths/8` and `/hadiths/8a` are both 404 while `/hadiths/8%20a` answers.
`muslim:2144` is a 404 too; `muslim:140`, which has no variants, answers.
So with a key, every Muslim number that has narrations a, b, … gets nothing
from sunnah.com, and the card falls through to the imported dataset or
the "not retrieved" note. Bukhārī, Tirmidhī, Abū Dāwūd and Riyāḍ answered
by plain number.

`nawawi40` is listed by `/v1/collections` (42 ḥadīth) but `/hadiths/2` is a
404 and `/collections/nawawi40/books` lists none, so the Forty is never
answered by number either.

A fix would ask `"<n> a"` after a Muslim 404 (the first narration, whose
text the confirmation of 116 then checks), or list the book's numbers
once. Each costs requests under the daily cap. Left unfixed: not in the
order that found it.

**Fixed in sunnah-dump-import (2026-12-03), for a collection imported from
sunnah.com's dump** (docs/plans/sunnah-dump-import.md). Every collection a
reference can name (`COLLECTION_SLUGS`) is one of the eight the converter
writes from the dump, or Mālik or Aḥmad, which are never asked of
sunnah.com. The dump carries Muslim's letters and the Forty, and a cited
number resolves through them (step 3): «Muslim 8» finds «8 a» … «8 e», and
the Forty answers by number, offline. Where the import finds nothing,
sunnah.com's record at the same number holds the same Arabic, so its answer
could not be shown either. So the reader's outcome was moot once the dump
was imported, but not the request. The card (`enrich`) asked sunnah.com by
the cited number before it read the import by reference (found by the
review of 30cd2f8), and the sheet (`lookupHadith`) asked it whenever the
import found nothing (found by the review of 3390d8f, by reading). Both
still sent «Muslim 8» or a Forty number, one request under the daily cap for
a 404. Neither now asks sunnah.com for a collection whose newest import is
the dump, as neither asks for Mālik or Aḥmad, and the card's note no longer
sends the reader for a key there. Check V covers both: the dump's Muslim not
asked, hadith-json's still asked. On the owner's cards the page logged 11
failed loads (404) before and none after (the plan's step 7); the harness
does not log their addresses, so that they were sunnah.com's is inferred.
What it gives up for those
collections: sunnah.com's later edits to the English, and its full Arabic
(the plan's "Main merged in" section).

Left as they were: a collection still on hadith-json's file, or not
imported, still sends «8» and the Forty's numbers and gets nothing; and the
sheet with sunnah.com chosen as the preferred source still asks, by the
owner's choice of source. Not fixed, because the import answers both
offline and each fix costs requests.

## 150. A ḥadīth tapped before the key was set never gets sunnah.com's English (2026-12-01, by reading; moot with sunnah.com's dump imported, 2026-12-03)

Found by the review of the sunnah.com safety fixes. The sheet caches
dorar's answer (gradings, no English) under the entity's reference, e.g.
`riyadussalihin:412`, which is the key `fetchHadith` reads. `fetchHadith`
returns a cached record that has no English at once (before the fixes: any
cached record), so it never asks sunnah.com for it. Every Riyāḍ ḥadīth the
owner tapped while he had no key, about which dorar answered, keeps
sunnah.com unasked on the card and the sheet now that he has one.
Pre-existing; it only matters with a key. A fix could treat a record with no
English as a miss for sunnah.com (with a key, online, under the cap) and
keep its gradings, as the refresh does. Left unfixed: not in the order.

**Closed as moot with sunnah.com's dump imported** (sunnah-dump-import,
2026-12-03, by reading; confirmed by the review of 30cd2f8). The sheet reads the import before the cache, and lays the import's
English over the cached dorar record (`withLocalEnglish`), so a Riyāḍ ḥadīth
tapped before the key shows sunnah.com's English from the dump whatever the
cache holds. Where the import finds nothing, sunnah.com's record at that
number has the same Arabic the import refused, so asking it would not show
English either (149's note). Left as it was: for a collection not imported
from the dump. Not fixed: a record with no English treated as a miss would
ask sunnah.com again on every tap of a ḥadīth it does not have, unless a
"last asked" date were stored, and the dump makes that unnecessary.

## 151. sunnah.com English outside the ḥadīth cache is never refreshed (2026-12-01, by reading; two of three parts done in sunnah-dump-import, 2026-12-03; open for the cards' copies, the owner's question)

Found by the same review. The monthly refresh covers the `hadiths` store
only. A card segment keeps the English it was given (stored in `cards`), and
work backups and shared chapters carry copies; none is refreshed, while
sunnah.com's terms ask that any offline copy be refreshed at least monthly.
Also: `ShareStorageAdapter.putHadith` is ignored, so a visitor with a key
fetches a stale bundled record again on every tap, each counted; and records
cached before the fixes had `fetchedAt` reset by the dorar merge, so their
first refresh may come up to a month late (once). Left unfixed: the order
asked for the cache.

**Two of the three parts done in sunnah-dump-import (2026-12-03):**
- **The visitor's re-fetch.** `ShareStorageAdapter.putHadith` keeps the
  record in memory for the visit, and `getHadith` reads it before the
  bundle's. A visitor with a key fetches a stale bundled record once per
  visit, not on every tap. It is never written to the visitor's database,
  because it carries the author's gradings from the bundle. Check D's
  share-adapter scenario records the put and the read, and that the
  database is unchanged. A bundled record that is stale (over 30 days, or
  stamped before the cutoff below) is still fetched again once on each
  visit, by a visitor with a key, because the bundle's stamp never changes.
- **The reset dates.** A record holding sunnah.com's English and dorar's
  gradings, stamped before 2026-12-03 (v0.6.32, which stopped the merge
  resetting `fetchedAt`, was deployed on 2026-12-02), is due for refresh
  once, on its next use (`sunnahRecordIsStale`). The refresh stamps it
  truly. Check V covers the four cases.

**Not fixed: the copies in cards, work backups and shared chapters.** The
dump does not make this part moot. A card keeps the English it was given,
whether from the API or from the dump, and re-importing a fresher dump
refreshes the import, not the cards. Doing it means rewriting the owner's
stored cards (a segment's `english`, a part's `wholeHadith`, its excerpt,
which is cut from that English, and the choices' English), online or from
the import, and it cannot reach copies already sent as shared chapters or
kept in backups. Whether quotations in the owner's own cards count as the
"offline copy" sunnah.com's terms ask to refresh, and if so how, is the
owner's question: DECISIONS, "sunnah.com dump import, 2026-12-03".

## 152. The import of 9260 kept no blocks on pages 2442–2444 (2026-12-01, measured; cause found in fix batch 3: shamela.ws; needs the owner)

Found by check V's comparison of turath.io's book file of 9260 with the
owner's export of the same book (`local-data/9260 - شرح رياض الصالحين.hashiya
(1).gz`, exported 2026-11-27). All 3,784 pages match once turath's honorific
ligatures are written out, except three that turath has and the import left
empty: 2442, 2443 and 2444 (ج٤ ص٥٨٤–٥٨٦), the opening of «باب استحباب طلب
الرفقة وتأميرهم على أنفسهم واحدا يطيعونه», ḥadīth 958 to the start of its
sharḥ. Their page records are there, with the right ج/ص, and the table of
contents has the bāb at 2442; there are no blocks. The bāb's title, in the
import's table of contents and in turath's text alike, ends «يطيعونه/٠»,
which no other heading in the book does: a possible lead, not checked. The
cause was not looked for: whether the crawl, the parser or that export lost
them is open. Check V pins the three pages, so a fix shows there. Left unfixed.

**Cause found (fix batch 3, 2026-12-02): shamela.ws serves the three pages'
body empty.** Fetched again, `/book/9260/2442`–`2444` each have a
`div.nass` with one `<p>` holding only the paragraph's copy button; the
app's `parsePage` on those responses gives the right ids and ج/ص and no
blocks, which is what the import stored. Neither the parser nor the crawl
lost anything. The site's database has the text (each response's meta
description holds the page's opening words), as do turath.io's `/page` and
the desktop Shamela library, so it is the site's rendering that fails. No
re-import helps while the site serves them so, and afterwards only deleting
the book and importing it again does: the crawler never fetches a stored
page again, and these were stored, not failed. Options and a
recommendation in DECISIONS, "Fix batch 3", 152. **Not fixed; needs the
owner's decision.**

## 153. proxy/check.ps1 fails dorar and the Shamela page size against a working proxy (2026-12-02, measured; fixed in fix batch 4, 2026-12-02)

Found while smoke-testing the new staging proxy. `check.ps1` reports dorar
`403` and Shamela's book page "not a full page" (24,886 characters against its
40,000 threshold, "a real one is ~76,000") on **production and staging
alike**, so neither is the staging copy's doing. The same dorar request,
`check.ps1`'s own query, through the same Worker from curl answers `200` with
records, and a curl of `/shamela/book/9260/30` returns a real page. So the
script's dorar request is refused for something PowerShell sends (the Worker
forwards the caller's Accept and Accept-Language) or dorar is refusing it
unevenly, and its Shamela threshold no longer matches what shamela.ws serves
for `/book/9260`. Not looked into further: whether the app's own browser
requests to dorar are affected is untested. Left unfixed.

**Fixed (fix batch 4, 2026-12-02).** Reproduced first: `check.ps1` against
production failed 4 of 12, dorar `403` (three checks) and the page size
(24,887 characters). Then the same requests through the same Worker, only
read-only GETs, from other clients. **dorar:** the 403 is dorar.net's own
Cloudflare page ("You are unable to access dorar.net"), not the Worker's.
Every .NET client refuses alike (Invoke-WebRequest, `WebClient`,
`HttpClient`), and so does Node's `fetch`; curl (Git's and System32's) and
headless Chromium fetching from a page on the app's origin, as the app does,
get `200` with records, every time, on production and staging. The headers
that reach dorar are not the difference: the Worker builds them from
scratch and forwards only Accept and Accept-Language, and varying those, the
User-Agent, HTTP/1.1 and TLS 1.2 on either side changed nothing; no proxy is
configured on this PC, and there is no IPv6. So dorar's protection judges
something of the client that called the Worker, not the Worker, and the
app's browser requests are not affected (headless Chromium on this PC; the
tablet's Chrome not tried). **Shamela:** shamela.ws now sends `/book/9260`
at about 28 KB whoever asks — directly with the Worker's browser
User-Agent (29,518 B) or curl's (29,813 B), or through either Worker
(28,404 B) — with the top level of its contents (21 entries, 15 collapsed
branches the import fetches from `/ajax/titlechilds`), where
`fixtures/book-9260.html` (76,544 B) lists 357 inline. The page shrank; the
40,000 threshold was stale, and a size no longer tells a full page from a
lighter one. `check.ps1` now sends its requests through System32's
`curl.exe` (stopping with a message if it is missing), and checks that the
book page's `betaka-index` lists entries linking to the book's pages, as
`parseToc` reads them, in place of its size; its description says why, and
gives the staging example with its origin. Confirmed: 12/12 against
production and against staging (with the staging site's origin); 10 of 12
failed, exit 1, against staging with production's origin (the Worker
refuses it) and against a Worker that does not exist. Nothing deployed;
`proxy/worker.js` unchanged.

## 154. Check P's header names useTranslator.ts lines that moved long ago (2026-12-02, by reading; fixed in fix batch 4, 2026-12-02)

Found by the review of lecture mode's step 1. The comment at the top of
`scripts/verify-translate.mjs` that lists what no scenario can show points at
`useTranslator.ts:67-76`, `:91` and `:78-93` for `withOfflineRequest`,
`SessionStats.cacheWriteTokens` and `withCloudRequest`. They were already
wrong before lecture mode (those lines held `TranslateRequest` and
`SessionStats`), and lecture mode's step 1 moved the file's lines again.
Comment drift only; the check is unaffected. Left as it is: a fix names the
functions instead of lines.

**Fixed (fix batch 4, 2026-12-02).** Checked by reading on main: the three
are at useTranslator.ts ~101 (`withOfflineRequest`), ~86 and ~127
(`SessionStats.cacheWriteTokens`, declared and summed) and ~114
(`withCloudRequest`), and the same comment's `translationSteps.ts:152-159`
for `withoutStream` had moved too (~481). The comment now names each by its
function (or interface) and file, with no line numbers, and says why; its
record of where they were when the check was written (Phase 5 step 5c) is
kept. `cacheWriteTokens` is still read nowhere in `src/ui` (grep). Comment
only; nothing the check runs changed.

## 155. A Gemini reply cut off at its token limit is not counted in the session line (2026-12-02, by reading; fixed in fix batch 4, 2026-12-02)

Found by the review of lecture mode's step 5. A Gemini translation that stops
with MAX_TOKENS twice (the first limit and the doubled retry) becomes a failed
card or quick row with errorKind `truncated` and its raw text, but no `usage`,
so the two requests Gemini billed are not added to "This session": check P's
`error-truncated` (cards) and `lecture-truncated` (quick rows) both record a
session line that does not count them. Gemini's free tier counts requests,
not money, so nothing is mis-priced; the request count is low by two. Lecture
mode's machine vowelling, written after this was seen, counts the usage of a
stopped reply. Left unfixed: the card path's change.

**Fixed (fix batch 4, 2026-12-02).** Reproduced first in check Q's record:
`gemini.translate.max-tokens-twice` sent two requests and its error carried
no usage, and `gemini.translate.max-tokens-then-success` reported only the
second reply's tokens (300 in, 75 out), the first reply's 2,048 overwritten
when the retry's chunks came in. The requests are counted since 100 (check
P's `error-truncated` and `reading-truncated` lines went up by two then).
Now GeminiProvider's `stream` adds a reply cut off at MAX_TOKENS to the
retry's tokens instead of overwriting them, and every error `translate`
throws after a reply came back carries the tokens the replies used, as a
Claude failure carries what it billed (64): a reply cut off twice, a named
finish reason, a blocked prompt, a reply that could not be read, and a split
part that fails (101). Free tier, so no cost, only usage; the failed card
and quick row store it and the session totals add it (its cache-read tokens;
Gemini's costUsd stays null). Confirmed by the same scenarios: the cut-off
reply's error now carries 600 tokens in and 4,096 out, and the success after
one 600 and 2,123. Check Q re-recorded for 20 Gemini scenarios, each
differing in its `usage` alone (18 errors gaining one, two results whose
retry is now added); check P re-recorded, the failed cards' and quick rows'
stored `usage` only (listed in the batch's report).

*Review of 155 (same day):* as first committed, every error after a reply
gained usage, and usage means "paid" to the fallback, which then neither
starts on the error nor steps over it, and to `dropSuperseded`, which keeps
a failed card that has it when the passage is translated again. The review
found the case where that changed behaviour: a RECITATION reply with no
text, then a busy first half (101's branch) — no raw text, but usage, so the
fallback no longer asked another model; and a blocked prompt's failed card,
which a later success used to remove, would have stayed. Reproduced with a
new check Q scenario, `fallback.gemini.empty-recitation-then-first-half-busy`:
the next model's canned answer was never asked for. Now only an error that
keeps text of the replies carries their usage, which the fallback and
`dropSuperseded` already treated as kept; with that, the scenario falls back
to Flash 3.8 again (five requests, a card), and `gemini.translate.prompt-blocked`
lost the usage it had gained (Q re-recorded for those two). Not carried
still, besides those: a reply cut off at MAX_TOKENS whose retry then fails
(a 429, an HTTP error, a dropped connection) loses the first attempt's
tokens, which live in `stream`; and a part's own tokens when its connection
drops mid-reply. Their requests are counted (100); only their tokens are
not.

## 156. A Lecture-mode book stays in Lecture after a whole-tablet restore from a tablet that had it in Study, and its entry outlives the book (2026-12-02, by reading; restore half fixed in fix batch 4, 2026-12-02; delete half kept by the owner's answer, 2026-12-03: closed)

Found by the review of lecture mode's step 4. The reading mode is kept per
book in localStorage as `shamela-reader.reading-mode.<bookId>` = `lecture`,
and Study is the entry's absence (`ui/reader/readingMode.ts`). A whole-tablet
restore (`library/deviceTransfer.ts`) writes the sending tablet's
`shamela-reader.` entries over the receiving tablet's but removes none, so a
book in Lecture on the receiving tablet stays in Lecture though the sender had
it in Study. And deleting a book leaves its entry, the app's first per-book
localStorage entry: a book imported again under the same id opens in Lecture.
Harmless (the switch is one tap away, nothing is translated without a tap).
Left unfixed: a fix writes `study` explicitly, or clears the reading-mode
entries in the restore and in `deleteBook`.

**The restore half fixed (fix batch 4, 2026-12-02).** Reproduced first in
check V's whole-tablet scenario: the receiving tablet given
`shamela-reader.reading-mode.old-book` = `reading`, which the sender's file
does not carry, kept it after the restore (1 of 1,602 checks failed).
Writing `study` explicitly would not have been enough: a book the sender
never switched has no entry either way. `restoreDevice` now removes this
tablet's reading-mode entries when it clears the database, before the file's
are written; `LocalStore` gains `remove`. The prefix moved to
`lib/localKeys.ts` (re-exported by `ui/reader/readingMode.ts`), since the
library cannot import the UI. V then passed both new checks (the sender's
Reading mode comes across, a mode only on this tablet goes back to Study),
1,602 of 1,602. Check D's whole-tablet scenario holds no reading-mode
entry on either tablet, so the browser's `remove` is run by no check and its
record did not change. **The delete half is left for the owner**: the Library
keeps a deleted book's place on purpose, for a book imported again, and a
reading mode kept the same way may be what is wanted (DECISIONS, "Questions
from fix batch 4").

**Closed (2026-12-03).** The owner's answer to the delete half: keep the
reading mode when a book is deleted, as its place is kept (DECISIONS,
"Questions from fix batch 4", 156 (a)). A book deleted and imported again
under the same id opens as it was read. Nothing is built.

## 157. Explain's "needs an Anthropic key" notice was set and never shown (2026-12-02, by reading)

Found while moving `useExplanations` to `useSources`. The hook kept a
`notice` ("Explaining needs an Anthropic key. Your own books are still
searched.") and returned it, but nothing in the reader rendered it: only the
translator's notice had a bar. With no key the card simply came back with the
own-books passages and no explanation, with no word why. Fixed in the same
change, since the new notices (no Gemini key for Suggest terms, no Anthropic
key for Explain, offline) have nowhere else to go: `useSources`' notice now
has the translator's bar beside it in `ReaderScreen`.

## 158. The catalog's group "Reference for Explain" is out of date (2026-12-02, by reading; fixed in fix batch 4, 2026-12-02)

Since the split, reference works are what a Sources card quotes, and Explain
reads only those quotes. The catalog still names the group "Reference for
Explain" (`public/catalog.json`, written by `scripts/build-catalog.ts`). It is
a published file the app also fetches from GitHub, and the group name is the
key entries are grouped by, so renaming it was left to the owner rather than
made in passing. Left unfixed.

**Fixed (fix batch 4, 2026-12-02), at the owner's word in the batch's
order.** Checked by reading that the group is only a display label and the
key `groupEntries` groups by in the order the file declares: nothing stores
it or compares it to a fixed string, so a tablet that fetches the new file
from GitHub simply shows the new heading. The group is now "Reference for
Sources". In `public/catalog.json` the two entries' `group` (Fatḥ al-Bārī,
1673; an-Nawawī on Muslim, 1711), Fatḥ al-Bārī's description ("searched and
quoted by Sources, and read by Explain, rather than read through", where it
said "searched and cited by Explain") and `updatedAt` (2026-12-02); in
`scripts/build-catalog.ts` the same two `group` values and the same
description, so a rebuild writes the same file. Edited by hand, not by
`npm run catalog` (which reads every book's page from Shamela through the
dev server and would also move page counts). README's *The book catalog*
and `groupEntries`'s comment name the new group. Check V's catalog checks
pass.

## 159. A Sources card's requests are not in the session request line (2026-12-02, by reading; fixed in fix batch 4, 2026-12-02)

From the review of the Sources split. Lecture mode's quick translations and
vowelling count their requests in the translator's session line
(`translator.countRequest`, DECISIONS "Decided for Lecture mode", D11). A
Sources card's Suggest terms and Translate (Gemini) and its paid Explain
(Claude) do not. The old Explain did not either, so this is not new, but with
D11 in place the line is now inconsistent: it undercounts a session that used
Sources. Left unfixed: a fix passes `countRequest` into `useSources` and counts
each of the three where it sends.

**Fixed (fix batch 4, 2026-12-02).** Reproduced first in check P's record:
`claude-explain-cut-off` sends Explain's two Claude requests (the reply cut
off at its limit and the retry at the ceiling) and its session line is
absent, nothing counted. As the entry proposed, `useSources` now takes the
translator's `countRequest` from ReaderScreen and counts each of the three
where it sends, the way a translation is counted since 100: every request
as it is answered (`suggestTerms`, `translateQuote` and `explainQuotes` take
an `onRequest`; the two Gemini ones call it after their POST, Explain hands
it to `anthropicClient`, so the SDK's retries are counted), then what it
billed, a failed one's included (Explain's cost from `costOf`; Gemini's
none). Confirmed by the same scenario, re-recorded: its line now reads "2
requests, Claude: 2" with the two replies' cost. Check Q passes the
counter to its Suggest terms, Translate and Explain scenarios and asserts
the count is each host's responses (the three Explain retries of a 429 or
500 among them); its record is unchanged.

## 160. A ḥadīth identified by its text far from its cited number is never vowelled on its card (2026-12-02, by reading; fixed in fix batch 3, 2026-12-02)

Found while building vowelling on cards (docs/plans/reading-vowels.md D4).
The card does not store which imported hadith-json entry a ḥadīth segment
was identified as (`verifiedEntryOf` in retrieval/enrich.ts is kept only
while the answer is in hand), so the Vowels control finds the entry again
with `findLocalHadith`, which looks within NEIGHBOUR_WINDOW of the segment's
reference. A segment identified by the text search in a collection whose
numbers are not citable, where the model's or the book's number is far from
the dataset's position, is not found there and is shown as printed, with the
reason. Nothing wrong is shown. Left as it is: a fix stores the entry's
collection and position on the segment at enrichment (a change to every new
card's record, so check P's), or runs the text search again for vowelling.

**Fixed (fix batch 3, 2026-12-02), by the second way: the text search is
run again.** Measured first, with the app's own enrichment replayed over
the comparison's 181 Gemini cards and the backup's 180 cards of 9260 (the
ten hadith-json files in memory), then `hadithVowelSource` on every ḥadīth
segment whose English came from the imported collections: 35 and 54 had
no source found, against 11 and 26 vowelled. `hadithVowelSource`
(`translation/cardVowelling.ts`) now, when `findLocalHadith` finds nothing
near the reference, asks the text search over every imported collection
(`searchHadithText`, segment mode) and takes only a confident choice
(`confident`, not ambiguous); `hadithVowels` then requires the letters to
agree, as before. After: 11 and 22 not found, 13 and 29 vowelled, the rest
left plain because their letters differ from the entry's (the book or the
model words them otherwise), now with that reason instead of "not on this
device". Part of the gain is references the model wrote in words («Ṣaḥīḥ
al-Bukhārī 7»), which `findLocalHadith` cannot read at all, not only far
numbers. No card's record changes. The first Vowels press in a session
that reaches the search loads every imported collection's index (kept for
the session; one imported before indexes existed is built then, seconds on
the tablet, not measured there). Since the search has no tiers or hints,
where one ḥadīth is in several collections it may choose a copy other than
the one the English came from: the review of the fix caught that it was
then labelled with the segment's reference, and it is now labelled by the
collection it chose (`collection:number` where citable, else the
collection's name). Reproduced in check V with an invented entry at
position 400 of an in-memory Bukhārī, a segment citing `bukhari:7` and one
citing «Ṣaḥīḥ al-Bukhārī 7»: plain before, vowelled after, labelled
«Ṣaḥīḥ al-Bukhārī». V passes.

## 161. A translation card's printed Arabic is drawn in the system font stack (2026-12-02, by reading; fixed in fix batch 4, 2026-12-02)

Found by the review of vowelling on cards, step 2. A card segment's Arabic
paragraph (`SegmentView` in ui/reader/TranslationCardView.tsx) sets no font
family, so it is drawn in the body's system stack, which FOUND_ISSUES 38
measured drawing the muṣḥaf's Uthmānī marks as empty boxes; 38 was fixed for
ArabicVerse only. A card's vowelled segment now sets the reader's font with
Amiri behind it (the muṣḥaf's text is shown there), but the printed Arabic
of every card, as before, does not. Not new, and not seen to fail on the
tablet. Left as it is: a fix sets the same font on every segment's Arabic,
which changes every card capture in check U.

**Fixed (fix batch 4, 2026-12-02).** Confirmed first by reading: the
`arabic` class sets no family, and `SegmentView` set one only on a vowelled
segment. Every segment's Arabic now has the reader's font with Amiri behind
it (`'<settings.fontFamily>', 'Amiri', serif`), as the blocks, ArabicVerse
and the quick translations have; the vowelled segment keeps only its extra
room above. Check U's captures of a card change, in their DOM (the style
attribute) and their look, as the entry said; compared against main's dump
on the same PC (see the PR).

Fix batch 4 found the six entries below (162–167) while fixing and
reviewing its issues, and numbered them when it merged. Their branch commits
call them by what they are, not by number.

## 162. After a failed entity load, a card's Vowels note still says the verses are loading (2026-12-02, by reading)

Found by the review of fix batch 4's 85. Since 85 a failed load of the
book's verses, ḥadīth and names shows a bar with Try again, and
`entitiesLoaded` stays false. A card's Vowels control then says "the book's
verses and ḥadīth are still loading; press Vowels again in a moment"
(`translation/cardVowelling.ts`, the `why` for prose), which is no longer
true: pressing Vowels again does nothing until Try again succeeds. Nothing
wrong is vowelled. Left unfixed: a fix passes the load's failure down and
says "could not be loaded; Try again in the bar above".

## 163. A card's source Arabic above its segments is drawn in the system font stack (2026-12-02, by reading)

Found while fixing 161. The card's source text (`TranslationCardView`, the
muted paragraph above the loading state and the segments) sets the `arabic`
class and no family, as the segments did before 161, so it is drawn in the
body's system stack, which FOUND_ISSUES 38 measured drawing the muṣḥaf's
Uthmānī marks as empty boxes. The source text is the book's own, usually
not Uthmānī, and it is not seen to fail on the tablet. Left as it is: a fix
sets the reader's font there too, which changes every card capture in
check U again.

## 164. repro-verses throws on a recording whose reply was never read (2026-12-02, by reading)

Found by the review of fix batch 4's 134. `repro.mjs` gives a model reply
15 s to be read after its card settles; one still unread is stored with
`response: null`. `repro-verses.mjs` passes every recorded reply to `asSent`
(before 134, `asRecorded`), which iterates the text and throws on `null`.
Older than the batch. Not seen in the 290 recordings. Left unfixed: a fix
skips such a recording and says so.

## 165. An excerpt or vowelling request answered with an error is not counted in the session line (2026-12-02, by reading)

Found by the review of fix batch 4's 100. Since 100 every request a
translation sends is counted as it is answered. Three requests outside
`translate` still count only on success or when they carry usage: a
verified excerpt (`translation/hadithExcerpt.ts`, which returns
`request: null` on a failure), Reading mode's machine vowelling
(`useQuickTranslations`), and a card's Vowels (`useCardVowels`, counted when
`result.requested && result.usage`). A refused one is a request Gemini or
Claude counted, so the line is low by one for each. Older than the batch;
100's entry names what it counts. Left unfixed: a fix passes `onRequest` to
the three clients, as 100 did for the providers.

## 166. A Gemini error whose text is only whitespace keeps its failed card (2026-12-02, by reading)

Found by the review of fix batch 4's 155. Since 155 a Gemini error that
keeps reply text carries the tokens the replies used (`withSpent` in
`GeminiProvider.translate`), and a failed card with usage outlives a later
translation of the same passage (`dropSuperseded`), as a paid failure does.
`withSpent` tests the text for truth, so text made only of whitespace
counts, though `dropSuperseded` would drop the card for that text alone.
Gemini's JSON mode makes such a reply very unlikely. Left unfixed: a fix
tests `raw.trim()`.

## 167. The offline harness's TypeScript is still outside T (2026-12-02, by reading)

Found by the review of fix batch 4's 88. Since 88 `tsc -b` typechecks
`scripts/*.ts`; `scripts/offline-harness/*.ts`, which imports
`src/shamela/parsePage`, `src/shamela/urls` and `src/translation/offline/*`,
is one directory down and still not typechecked. And
`.claude/agents/torjuman-reviewer.md` still says the scripts "are not
covered by `tsc -b`", now true only of that directory; the agent file is the
owner's to change. Left as it is: the on-device translator is parked.

## 168. `Block.id`'s comment gives a shape the importer does not make (2026-12-02, by reading)

Found by the review of fix batch 3's 152. `src/types/book.ts` documents
`Block.id` as `` `${bookId}:b${monotonicCounter}` — IMMUTABLE ``, but
`blockIdFor` (`ingest/importer.ts`) makes `${bookId}:p${pageIndex}:${indexWithinPage}`,
which is what every stored block carries and what a restored work backup
binds to after a re-import. Comment drift only. Left as it is.

## 169. 126's rule leaves out the other forms of a printed verse reference (2026-12-02, by reading)

Found by the review of fix batch 3's 126. `withoutVerseReferences`
(`retrieval/hadithText.ts`) removes only «(name: n)» with up to three
digits. `shamela/quranRefs.ts` (`CITATION`) documents three more forms in
book 9260 itself: «[الزمر: ٥٣]» in square brackets, «(الحج: من الآية٣٧)», and
pairs or ranges «(الشعراء: ٢١٨/٢١٩)». A quotation broken by one of them still
fails as 126's did. Reusing `CITATION` would add a retrieval → shamela edge
retrieval does not have today. The number route (`matnShingles`/`agreement`)
and `hadithShortQuote.ts` do not get the rule at all. Not measured. Left
unfixed.

## 170. README places `quranFold` in the wrong file and lists an old fold (2026-12-02, by reading)

Found by the review of fix batch 3's 140. README (the section on verse
detection) says `quranFold` is in `src/quran/quranIndex.ts`; it has been in
`lib/arabic.ts` since 119 (quranIndex re-exports it). The same section lists
what the fold removes and was not updated for 129, 130, 139 or 140 (the
seated hamza written apart, U+200F). Docs only. Left as it is.

## 171. One pair of `ORTHOGRAPHIC_WAW` can never match (2026-12-02, by reading)

Found by the review of fix batch 3's 140. `quranFold` removes every alif
before it applies `ORTHOGRAPHIC_WAW` (`lib/arabic.ts`), so the pair
`['ربوا', 'ربو']` is looked for in text that no longer has the alif.
Harmless (the pair does nothing); whether «الربا» against «ٱلرِّبَوٰاْ» needs
it at all was not measured (fix batch 3's 145 measured «الربا» joined as a
one-word variant). Left as it is.

## 172. `vowelledQuote`'s comment names the wrong entry for a quotation that leaves off «وَ» (2026-12-02, by reading)

Found by the review of fix batch 3's 139. The comment on `vowelledQuote`
(`quran/quranIndex.ts`) calls a run that starts inside a word because the
book left off «وَ» "FOUND_ISSUES 139's case". 139 is the opposite case, a
start that reaches back into the previous āyah's last word; the «وَ» trade is
in DECISIONS, "Questions from fix batch 2". Comment only. Left as it is.

## 173. Three other rules read «رضي» and «النبي» with yāʾ only (2026-12-02, by reading)

Found by the review of fix batch 3's 96, which let `ISNAD_CLOSER` read ى for
the last yāʾ of «رضي» and «النبي». `COMPANION_FORMULA` and
`PROPHETIC_FORMULA` in `shamela/structure.ts` (which decide that an
unnumbered paragraph is a matn at import) and `CLOSERS` in
`retrieval/narrator.ts` (the narrator span the detector and the ḥadīth sheet
read) still require ي, on raw block text. 33 matn blocks of the owner's
9260 print «رضى الله عنه»; whether any unnumbered paragraph was typed
otherwise because of it, or any narrator left unmarked, was not measured.
Left unfixed.

## 174. A quotation with a footnote marker is speech to one rule and a citation to the other (2026-12-02, by reading)

Found by the review of fix batch 3's 148. Since 148, `quotedSpeechIn`
(`retrieval/modelWording.ts`) reads «(١)» inside «…» or ((…)) as a footnote
marker, so such a quotation becomes a target of `markModelWording`; but
`quotationGroups`, which finds the matching quotation in the English, still
refuses any quotation with a digit. `locateRenderings` then returns null and
every mark on that segment loses its span, a verse's exact mark included:
the whole English is drawn as the model's (the designed fallback, so
nothing is claimed that is not true). Not seen on the 181 + 180 replayed
cards. A fix reads the marker the same way in `quotationGroups`. Left
unfixed.

## 175. The passage cut's prophetic-speech rule misses common printings (2026-12-02, by reading)

Found by the review of fix batch 3's 148. `PROPHETIC_SPEECH`
(`translation/offline/passageCut.ts`) needs the honorific, an optional
«قال»/«يقول», then the colon. Shamela's common «- صلى الله عليه وسلم -:» and
«(صلى الله عليه وسلم):» put a dash or a bracket between, and «عليه السلام»
and «صلى الله عليه وعلى آله وسلم» are not covered; a footnote marker early in
the speech ends the span, often under three words. Each cuts less, never
more: such speech reaches the model as prose, as before 148. Not measured
on real Sources quotes. Left unfixed.

## 176. Two edges of 148's footnote marker (2026-12-02, by reading)

Found by the review of fix batch 3's 148. (a) `FOOTNOTE_MARKER` also takes a
parenthesised citation number inside «…» («رواه البخاري في صحيحه (٥٢)»), so
such a quotation is now speech: cut out of a Sources quote (safe), or marked
on a card as a quoted report. (b) A ((…)) that holds a marker, a citation
digit and an inner «…» of three words or more is matched whole and refused
for the digit, so the inner quotation goes to the model as prose; before
148 the outer match failed and the inner one was cut out. The same already
happened before 148 for a ((…)) with a citation digit and no marker. Rare;
not seen. Left unfixed.

## 177. The overrun check's tail starts still miss a few forms (2026-12-02, by reading)

Found by the reviews of fix batch 3's 93. `QUOTED_TAIL_STARTS`
(`retrieval/quotationOverrun.ts`) has no «روياه», no grading on its own
(«صحيح», «حسن»), no «فمتفق عليه» (which `stripApparatus` cleared before 93),
and no Tirmidhī's «وفي الباب عن …», which may be a true overrun as far as
the matcher goes. Each is reported as commentary after a quotation, on a
card that already failed to find the ḥadīth (the note says it may be why).
Left unfixed.

## 178. Deleting a book while it imports lets the crawl write it back (2026-12-02, found by the review of faster import step 1)

`StorageAdapter.deleteBook` does not stop a crawl of that book. The crawler
keeps writing pages, blocks, its crawl state and the book row, and the book
row it writes is the copy read at the start when the stored one is gone
(`putBookRow` in ingest/crawler.ts), so the deleted book comes back with
whatever pages arrive. Not new: the old crawler wrote `{...book}` every page.
Not measured. A fix would have the Library pause (or refuse to delete) a book
that is crawling, or the crawler stop when its book row is gone. The fast
import from turath has the same gap (its `putBookRow` too), noted by the
review of step 2.

## 179. Add book's Import and the crawl panel's Resume and Retry ignore a busy crawler (2026-12-02, found by the review of faster import step 1)

`ImportScreen`'s `confirm` checks `crawler.isRunning` and then starts, and
the crawl panel's Resume and Retry failed pages call `start` and
`retryFailed` without reading their outcome. Since step 1 both return
'busy' instead of doing nothing silently, but these callers still drop it,
so a tap in the narrow window after another crawl claims the crawler does
nothing visible (the shape of FOUND_ISSUES 81). Not new. Not measured.

## 180. Offline, three downloaders mark pages failed three times as fast (2026-12-02, found by the review of faster import step 1)

A request that gets no answer at all (offline) is neither clean nor a
throttle to the rate limiter, and is retried three times like any failure.
With three requests in flight, losing the connection now turns pages into
failed pages about three times as fast as the one-at-a-time crawl did, each
then needing "Retry failed pages". Not new in kind. A fix could pause the
crawl when the browser reports offline (app/ has an online state).

## 181. A progress listener that throws ends one downloader, and `start` returns while the rest still write (2026-12-02, found by the review of faster import step 1)

If a subscriber to the crawler's progress throws, the downloader that
emitted rejects, `Promise.all` in `Crawler.crawl` rejects early, and the
parser and the other downloaders go on writing after `start` has returned.
No listener in the app throws. Left as it is; a fix would call listeners
inside a try.

## 182. Outside the reader's text, a turath book's honorific signs are shown as the signs (2026-12-02, by reading)

The fast import keeps turath's honorific ligatures (﵀ ﷺ …) in `Block.text`
and writes them out as words only in the reader's blocks (`BlockText`), the
search snippets and the contents. Everything else that shows a passage's
Arabic copies it from the blocks unchanged: a translation card's segments,
a note card's and a quick translation's source text, the ḥadīth sheet's
fallback text, Explain's passages. Those show the signs themselves, which
the interface font on Windows draws as empty boxes (seen in the dev
server); whether the tablet's fonts have them is not known. Only books
imported from turath.io; a Shamela book has none. Left as it is: a fix
passes each of those through `expandHonorifics` for display (none of them
is offset-mapped), and changes check U's captures only where a turath book
is shown, which none is today.

Search has the same gap the other way (found by the review of step 2): a
search for «رضي الله عنه» finds a turath block through its index, but
`findInDisplayText(block.text, …)` looks for the words in text that holds
the sign, so neither the result nor the reader highlights anything.

## 183. Resuming a turath book rewrites every page from whatever turath serves then (2026-12-02, found by the review of faster import step 2)

A turath import paused or stopped part-way is resumed by downloading the
whole file again and writing all of its pages over the stored ones
(`Crawler.turathInto`). Nothing compares turath's build date or version with
the first download, and nothing deletes a page's old blocks first. If turath
rebuilt the book in between, pages already read and annotated get new text
under their cards, and a page that now has fewer paragraphs keeps the extra
old ones. Unlikely (9260's file was built in February), and a whole import
takes seconds, so a pause part-way is rare. A fix would keep the file's
`date_built` on the book and refuse a resume against a different build.

## 184. The turath converter calls any well-vowelled parenthesis a verse (2026-12-02, found by the review of faster import step 2)

`scriptureSpans` (ingest/turathBook.ts) marks a parenthesis as Qurʾān when a
sūra citation follows it or its harakāt density is above 0.12 — the Shamela
parser's test, but there applied only to runs Shamela had styled, and
written for 9260, where the Qurʾān is fully vowelled and the ḥadīth is not.
In a fully vowelled ḥadīth or matn book, a vowelled lemma («قوله:
(فَلْيَصْبِرْ)») would be styled as a verse. Entity detection does not read
spans, so verses and ḥadīth found are not affected; the styling and
`isEntirelyQuran` are. Measured on 9260 only (verse spans 2,527 crawled,
3,750 turath, which also marks its ﴿﴾ quotations). Also from that review:
a «…» around a ﴿…﴾ keeps only the quotation when spans are flattened, and
`isEntirelyQuran` (shamela/structure.ts) adds up overlapping spans' lengths.
Rare: 94 title runs inside a line in 9260.

## 185. The import reaches into Sources for one helper (2026-12-02, found by the review of faster import step 2)

`ingest/turathBook.ts` imports `splitFootnotes` from
`retrieval/library/turath.ts`, the Sources module, which adds an
ingest → retrieval edge to the layer graph for a four-line function. No rule
forbids it and there is no cycle. A later change could move the function
lower (lib/ or a turath parsing module) so both import it from there.

## 186. The isnād stripper and the ḥadīth text's honorifics do not read turath's ligatures (2026-12-02, found by the review of the faster import's second merge)

Structure detection and the narrator finder read «رضي الله عنه» and the
ṣalāh written as one sign (﵁ ﷺ …), as turath.io prints them. The isnād
closer in `retrieval/sharh.ts` and the `HONORIFICS` in
`retrieval/hadithText.ts` do not, so in a book imported from turath, cutting
the isnād off a matn excerpt («عن أبي هريرة ﵁ قال:») probably keeps it.
Inferred by reading, not run. Only turath books; a Shamela book has none.
A fix adds the ligatures beside the words in both, as structure.ts does.

**Fixed** (2026-12-03, step 0 of docs/plans/tester-bundle.md, the owner's
answer to its Q24) on `claude/fix-186`. Measured, not only inferred: the
app's own matn report (`matchBookAgainstCollection`) over turath's 9260
against Riyāḍ's hadith-json file confirmed 1,295 of 1,659 numbered matn
blocks before the fix (364 unmatched) where the crawled copy confirms 1,600
of 1,654 (54 unmatched); 316 numbers were missed only by the turath copy.
After it, the turath copy confirms 1,602 (57 unmatched); three numbers (6,
613, 1252) are still missed only by it, and the crawled copy's numbers did
not move (`npm run measure:turath-import`, which now prints this). What
changed:

- `ISNAD_CLOSER` reads ﵁ ﵂ ﵃ ﵄ ﵅ beside the spelled «رضي الله عنه…».
- `HONORIFICS` (`retrieval/hadithText.ts`) is derived from every entry of
  `HONORIFIC_LIGATURES`, not the six spelled forms of ﷺ ﵊ ﵄ ﵃ ﵂ ﵁ it
  named, so «عز وجل», «عليه السلام», «تبارك وتعالى» and the rest are deleted
  on both sides of the text search. Counted first over the owner's
  hadith-json files: every collection holds some of the twelve added phrases
  (an-Nasāʾī 454 of 5,768 entries), so `INDEX_VERSION` is 2 and each
  tablet rebuilds its index once, on first use.
- The book-side folds that compared a matn with the dataset's spelled text
  write the signs out first (`expandHonorifics`) rather than drop them:
  `matnFold` (so `matnShingles` and `agreement`), `shortQuoteHolds`,
  `shortQuotePhrase` and the miss report's `words`. A crawled book has no
  sign, so it folds as before. Writing out rather than deleting on both sides
  departs from the plan's step 0 (which said each fold gets the derived list
  or a reason): the dataset's text is left as it is, and a turath page folds
  exactly as its crawled copy. A side effect: the commentary lookup
  (`findSharh`, through `matnShingles`) now finds a turath matn's sharḥ
  across a sign, which it missed before.
- The owner's ḥadīth confirmations are keyed by the quotation's folded words
  (`hadithPassageKey`), so the wider `HONORIFICS` changed the key of any
  quotation holding one of the twelve added phrases (a ḥadīth qudsī's «إن
  الله تبارك وتعالى»). A confirmation saved before is still found: the key
  under the earlier six-phrase fold is tried after the new one
  (`earlierKey`, `foldForMatchBefore186`); a new confirmation is saved under
  the new key. Not covered: a confirmation saved before whose quotation,
  from a turath book, also held a ﵁-type sign followed by «قال:», where the
  new isnād closer now cuts the chain and so changes the words too. Turath
  imports shipped in v0.6.34, two days before; by reading, such a row is rare.

## 187. A one-paragraph selection's text is not Block.text at a harakah edge or across a run of spaces (2026-12-03, measured)

`readSelection` (`ui/reader/selection.ts:68-93` at 0a1ae43, before the fix) resolves both ends of a
selection to exact offsets in `Block.text`, but takes the text of a
selection inside one paragraph from `Selection.toString()` (`:85-89`), where
a selection over several paragraphs takes it from the stored blocks
(`storedText`, `:196-212`). The two differ in two cases, measured in
Chromium while planning selection (docs/plans/selection.md, M3) and pinned
by check S's "rendered text" section on all three profiles:

- **An end between a letter and its harakah.** The DOM's text runs on to
  the end of the letter's cluster: offsets 0–13 of «كَتَبَ طَالِبٌ …» give
  «كَتَبَ طَالِبٌ», the tanwīn included, one character more than the offsets
  hold. M3 found it in 47 of 1,012 sampled selections on a vowelled Shamela
  paragraph and 149 in turath-style vowelled ones; a lone harakah resolved
  to nothing.
- **Across a run of spaces.** turath does not collapse runs inside a
  paragraph (`turathParagraph`, `ingest/turathBook.ts:184-235`; Shamela's
  parser does, `shamela/parsePage.ts:146-171`), and the browser draws a run
  as one space. Each run comes back as one, and spaces at a run's edge can
  be dropped: offsets 12–31 of S's paragraph, «␣␣لطلابه:␣␣اقرؤوا␣␣», give
  «لطلابه: اقرؤوا ». 317 of 2,433 in M3.

The offsets are right in every case, so a card or a mark lands where it was
selected. What differs is `sourceText`: what a card shows and sends to the
model, and what Sources, Explain, the dictionary, Meaning and Biography are
asked about. A selection over an honorific sign agrees with `Block.text`
(the sign, not its drawn words; see 190). Whether a native touch selection
on the tablet ever ends inside a cluster is unmeasured (the plan's W2), and
whether real turath books have runs of spaces is not counted. The fix takes
one paragraph's text from `Block.text` as well; `cacheKeyFor` hashes the
offsets, not the text (`translation/prompt.ts:173-197`), so no cache key
changes.

**Fixed** (2026-12-03, the owner's answer to the plan's Q1) in the commit
"Selection P1: one paragraph's selected text is Block.text (FOUND_ISSUES
187)" on `claude/selection-guard`: `readSelection` takes one block's text
from `Block.text` between its offsets, and falls back to the DOM for a
block not in `blocks`, as the several-block path does. Two later commits on
the branch, "Selection P1: an element end keeps the browser's text
(FOUND_ISSUES 191)" and "Selection P1: any element end keeps the browser's
text (FOUND_ISSUES 191)", also fall back for 191's case: a selection with an
end on an element, or offsets that make no range inside the block. Check
S's four cases now expect the stored text; three of them also check that
the browser's own text differs, and the glued-sign case that it agrees. By
reading, a selection of a lone harakah now resolves to that harakah, where
the browser's text gave nothing and no action ran (M3). Cards stored before
keep the text they were made with: where
it is the browser's, "Translate the rest" cannot walk it back
(`remainderAnchor`), its verses are not placed (`versesInSelection`), a
failed card is not dropped when the same passage later succeeds
(`samePassage`), and a whole-paragraph card of a paragraph with a run of
spaces is taken for a dictionary-entry card (`isEntryCard`): it is not
served from the cache and is asked again, and Retranslate and "Translate the
rest" send it alone, without its context, under an entry key
(`useTranslator.ts:718`, `:743`; found by the review). Each of those was so
before the fix too; only cards made since are spared it.

## 188. `Block.contentHash` is never read, so drift under cards and marks is silent (2026-12-03, by reading)

The importer says `contentHash` exists to make a re-parse that shifts a
page's blocks "visible rather than silent" (`ingest/importer.ts:288-290`).
Nothing in `src/` compares it: it is only written (`ingest/importer.ts:321`,
`ingest/turathBook.ts:364`, `library/transfer.ts:328`), and set empty in
`translation/offline/passageCut.ts:54`. So when a page's paragraphs change,
every card and mark anchored on it moves to other text with no sign. Two
ways for that to happen arrived with the turath import: resuming one
rewrites every page from whatever turath serves then (183,
`Crawler.turathInto`, `ingest/crawler.ts:261`); and the same book can be a
Shamela crawl on one tablet and a turath import on the other, so a work
backup restored across them puts cards on the same block ids over different
paragraphs (turath keeps footnotes as `footnote` blocks, the crawl as
ordinary paragraphs; STATUS, "Footnotes on import"). By reading, not
measured. Found while planning selection (docs/plans/selection.md, M5).
Left: that plan's step P8 (quote anchors) answers it, by keeping each card's
and mark's quote and checking it against the text at its offsets.

## 189. Two word rules: marks snap at whitespace, Reading mode's double-tap also at punctuation (2026-12-03, by reading)

`snapToWords` (`ui/reader/markLogic.ts:28-37`), which widens a new mark to
whole words (`useMarks.ts:131-132`), ends a word at whitespace only.
`wordAt` (`ui/reader/selection.ts:117-125`), which cuts Reading mode's
double-tapped word out of `Block.text` (`wordAtPoint`), ends it at
whitespace or punctuation (`[\s\p{P}]`). So a mark over «المزيد،» takes the
comma, and a quotation's «((» or «»» with the word beside it, where the
double-tap takes the word alone. Study's double-tap is a third rule, the
browser's own word selection. An honorific sign glued to a name («هريرة﵁»)
is neither space nor punctuation (﵁ is a symbol, ﷺ and ﷻ are letters to
Unicode), so both rules take it with the name. Found while planning
selection (docs/plans/selection.md, "The selection today" and Design 5): its
step P7 (Grow, and snapping at action time) uses `wordAt`'s rule and
leaves `snapToWords` as it is, since changing it would move where new marks
end. Left for the owner.

Since selection step P5 (2026-12-05) the rules are by road, not by mode: a
double-tap in either mode takes the browser's word selection where it made
one and otherwise `wordAt`'s word under the point (`dictionaryWordFor`,
`ui/reader/useSelectionController.ts`).

## 190. The drawn honorific words cannot be highlighted, hit-tested or double-tapped (2026-12-03, measured; partly inferred)

A turath book's honorific sign (﵁ ﷺ …) stays in the paragraph as its one
character at `font-size: 0`, and its words are drawn by
`.honorific::before { content: attr(data-words) }` (`index.css:114-126`;
`withHonorifics`, `ui/reader/BlockText.tsx:96-108`, since reference-works
step 5 in `ui/reader/HonorificText.tsx`), so that a paragraph's
text content and offsets stay `Block.text` (check S). The words are
therefore not text, and measured in Chromium (docs/plans/selection.md, M3,
and check S on all three profiles):

- A range over the sign alone is 0 px wide, so nothing is highlighted where
  the words are drawn. Inferred from that, not seen: a selection across
  «أبا هريرة﵁» shows only the name highlighted while its text carries the
  sign (182 is how a sign then shows outside the reader).
- In Reading mode a double-tap on the words finds no word (`wordAtPoint`,
  `ui/reader/selection.ts:152-200`, measures only the characters' boxes),
  and nothing opens.
- In Study a double-tap on the drawn words of a sign standing between
  spaces makes the browser select the zero-size sign, and the dictionary is
  looked up for «ﷺ». M3 had recorded a desktop double-click there selecting
  nothing; S, aiming at the middle of the words' widest line box, finds the
  sign selected on all three profiles, and pins that. Those are mouse
  double-clicks, on the touch profiles too, so they say nothing of a
  finger's double-tap on the tablet.
- `innerText` does not contain the words (M3). A copy gives the sign:
  inferred, not run.

What Android draws for the handles and the highlight across a sign, and
what its selection's text is there, is unmeasured: the plan's W12, on the
tablet. Left: by the owner's answer to the plan's Q20 the drawing stays as
it is until W12 shows what Android does. Making the words real text would
need a mapping between the page's offsets and `Block.text`, which the plan
avoids.

**Seen on the PC, 2026-12-05** (the owner's M-PC check of P4c, by finger in
Chrome on the touchscreen PC, the device fixture's paragraph 5). The
inferred line above holds: a selection from «أبا هريرة﵁» to «ثم قال: الله»
highlights the words around the four drawn honorifics and leaves each of
them unhighlighted, a gap the width of its words; the end handle sits after
the drawn words. The selection's text (the selection log, `p1:5@11–87`)
carries ﵁ and ﵀ once each. A long-press on the drawn words «رضي الله عنه»
selects nothing. W12 has now run on the tablet too, so Q20's "decide after
W12" is the owner's to take up.

**Since selection step P5 (2026-12-05, `claude/reading-long-press`)** the two
double-tap bullets above hold by road, not by mode. A double-tap now takes
the browser's word selection where it made one and otherwise the word under
the point (`dictionaryWordFor`, `ui/reader/useSelectionController.ts`), in
Study and Reading mode alike, and Reading mode's text selects. So where the
double-tap selects (a mouse double-click in Chromium, all of check S's
profiles) the drawn words' sign is selected and «ﷺ» looked up in both modes;
where it selects no word (DuckDuckGo on the tablet, W8 by finger) the point
finds no character under the drawn words and nothing opens, in both modes,
as before P5 (Study then read the selection only, so there it opened
nothing at all). Check S pins both roads in both modes. The drawing itself
is unchanged.

Two more surfaces since reference-works step 5 (on `claude/sheet-honorifics`,
FOUND_ISSUES 223): the biography sheet (its header, candidate names, entry
blocks and the name it was asked for) and the sharḥ card (its matn and
passages) draw a sign's words through the same `withHonorifics`, so there
too the words cannot be highlighted, hit-tested or double-tapped, and a
copy would give the sign (inferred, as above). Neither has a
selection-to-card path (no rail, no offsets read from them), so nothing is
lost there today.

## 191. A selection end on an element, not a text node, is counted as the block's end (2026-12-03, measured)

`offsetWithin` (`ui/reader/selection.ts:37-50`) counts a position's
characters by finding its text node; a position on an element (the
paragraph itself, or one of its spans) is never found, and is clamped to the
block's end, whatever its offset. Its comment has a triple-click's end in
mind, but the clamp is right only for an end after the block's last child.
Measured in Chromium (desktop, 1280×800) on a synthetic two-paragraph book,
through the rail's Translate, on the code before and after 187's fix:

- **A desktop triple-click** on a paragraph selects from its first text node
  to (the next paragraph, 0). The end counts as the next paragraph's end, so
  the card covers both paragraphs whole, where the reader meant one.
- **A range set on the paragraph element** (`selectNodeContents`, or a start
  at (paragraph, 0)) puts the start at the block's end: anchors 58–58 with
  the whole paragraph as text, or an inverted 58–10, a card with broken
  anchors and the browser's text. 187's fix first took the stored slice
  between those offsets, which is empty, so every action (Translate,
  Dictionary, Meaning and its gloss, Biography, Study's double-tap) did
  nothing there.
- **An end on an element inside the paragraph** (a marked name's span, an
  honorific's span), with the start on text before it, counts as the
  text's end. The offsets then make a valid range, but one that runs on to
  the end of the paragraph, so 187's fix gave the actions the rest of the
  paragraph where the browser gave the words selected. Measured in check S
  (Chromium, ranges set in code), not on a device.

Two commits put the old behaviour back for every form of it: "Selection P1:
an element end keeps the browser's text (FOUND_ISSUES 191)" for offsets
that make no range, and "Selection P1: any element end keeps the browser's
text (FOUND_ISSUES 191)" for any end on an element. `readSelection` now
takes `Block.text` only when both ends of the range are on text nodes and
the offsets make a range inside the block; otherwise it takes the browser's
text, as before 187's fix, with the same broken offsets. Check S pins each
form: both ends on the paragraph (offsets at the text's end, the whole
text), a start on it (start after end, the browser's ten characters), and
an end on a marked name's span and on an honorific's span (end at the
text's end, the words selected). So 191 is unchanged in every form.

Whether a long-press or a handle drag on the tablet ever leaves an end on
an element is unmeasured, and a triple-tap is not a gesture there, so the
reach on the owner's device is unknown: the plan's W harness (P3) can show
it. Found while checking readSelection's callers for 187's fix. Left.
`offsetWithin`'s own comment says the clamp is right for a triple-click,
which this disputes; a fix counts an element position as the characters of
the children before its offset, and an end at (next block, 0) as the
previous block's end.

## 192. The ḥadīth sheet sends a reader with no key to add one where the key would not be used (2026-12-03, by reading)

With no sunnah.com key set, the sheet's amber note says that sunnah.com
carries the English and needs a key, and links to Settings
(`HadithSheet.tsx`, the `!secrets.getSunnahKey()` branch). For Mālik and
Aḥmad that was never true: they are never asked of sunnah.com
(`SUNNAH_COM_SKIPPED`). Since sunnah-dump-import (149's fix on the sheet)
it is not true either for a collection whose newest import is sunnah.com's
dump, unless sunnah.com is the preferred source. The card's note already
says so (`keyWouldHelp`, `HADITH_IMPORT_ONLY`). Found by the review of
573d8b6. A fix has `lookupHadith` say whether sunnah.com would have been
asked, and the sheet show the key prompt only then. It changes the note's
text in check U's reader captures. Left: outside the order, and harmless
beyond a misleading link.


## 193. Shamela's contents expander is now a `<button>`, so a crawled book gets only its top-level contents (2026-12-03, measured; found while rebuilding the catalog for the tester books)

`parseBookPage` (`shamela/parseBook.ts:170-175`) finds a collapsed contents
branch by its expander, `child.tagName === 'A' && classList.contains('exp_bu')`,
and the importer then fetches each branch from `/ajax/titlechilds/<book>/<id>`
(`ingest/importer.ts:105-114`). On 2026-12-03 shamela.ws writes the expander
as `<button type="button" data-id="20" data-book-id="1110" class="exp_bu">`.
The recorded fixtures (`fixtures/book-12145.html` and the others) have the old
`<a href="javascript:;" … class="… exp_bu">`, so check V still passes. With
the live page no branch is found, so no branch is fetched. Measured on 1110
(Usd al-Ghāba): the landing page parses to 38 contents entries where the
catalog records 8,148. The same for 8609 (42 against 249) and 10906 (26
against 6,162). The branch endpoint itself still answers: `titlechilds/1110/20`
returned its `<ul>` of entries. Whether 9260's contents are still all inline
was not checked.

Effect, by reading: every book crawled from Shamela from now on, Add book or
a catalog batch, gets only its top-level contents. The contents panel and
contents jumps are thinner, and a biography's name index, which is built from
its contents entries, finds almost nothing. Books already imported are not
affected, and neither is the fast import from turath, which builds the
contents from turath's own file. `npm run catalog` fails its edition
fingerprint on the four biographies for the same reason. This is why
`CATALOG_ONLY` exists (`scripts/build-catalog.ts`). A fix accepts the
expander as either element (`'A'` or `'BUTTON'`) in `parseBookPage` and
`parseTocBranch`, and needs a recorded landing page in the new markup for V.
`build-catalog.ts` counts only the landing page's contents, so its fingerprint
would also have to expand branches as the importer does. Left: outside step
1a of docs/plans/tester-bundle.md.

**Fixed on `claude/contents-depth`** (the reference-works plan's step 2,
with 221): `isExpander` in `shamela/parseBook.ts` takes the expander as
either element, on the landing page and inside a branch, and
`scripts/build-catalog.ts` counts the contents after opening every branch
the way the import does (`ingest/expandContents.ts`), printing the count.
Check V: the recorded 2026-12 landing pages of 1110 (38 collapsed branches)
and 9767 (8), and made-up markup in both forms read alike. Measured live on
the PC through the dev proxy (`CATALOG_ONLY=8609,10906,1110,9767 npm run
catalog`, 2026-12-06): 8,148, 249, 6,162 and 13,854 lines, each exactly
the recorded fingerprint, so a full catalog run can pass again.

## 194. The checks' tablet profiles are not the tablet's viewport (2026-12-03, measured)

CLAUDE.md and the Playwright profiles of checks S, R, U, P and the Library
take the tablet as 960×600 in landscape and 600×960 in portrait. The first
device run (check W, selection P3) measured the owner's tablet, a Samsung
SM-X130 at devicePixelRatio 1.5, in DuckDuckGo 5.300: the page is 893×391
CSS px in landscape (455 with the address bar hidden) and 533×751 in
portrait. Landscape has about two thirds of the height the checks give it,
and portrait is narrower. Layout, the card panel, popovers and every
scroll-dependent check run at sizes the tablet does not have; W found its
own landscape cases (a selection across three paragraphs, a target and a
handle on screen together) much tighter there than in Chromium. Found by
the review of 4b61aa5. A fix adds the measured sizes as profiles (or
replaces the old ones) and re-baselines what they record (S, R, U's
captures, the Library's screenshots); which, and whether CLAUDE.md's sizes
change too, is the owner's call. Left: outside P3's scope.

## 195. ARCHITECTURE flow 3 draws the catalog batch through turath's HEAD check, which the batch never made (2026-12-03, by reading; found by the review of the tester-bundle plan)

Flow 3 in `docs/ARCHITECTURE.md` draws "Add book or catalog batch" going
through "turath has it (HEAD), book not in the library?" and the fast
import. Only Add book did (`ui/ImportScreen.tsx`, `confirmTurath`).
`CatalogImportBatch.importOne` (`catalog/importBatch.ts`) read the Shamela
preview and crawled, always, so a catalog batch crawled even the books
turath.io has.

**Fixed** (2026-12-03, step 1b of docs/plans/tester-bundle.md, the owner's
answer to its Q6: every group, not only the testers') by making the code what
the diagram draws, not the other way round. `importOne` now asks
`turathHasBook` after the preview. For a book turath.io has that is not in the
library it calls `crawler.startTurath({ ...preview, role: entry.role })`,
waiting on 'busy' as the crawl does. The diagram is unchanged.

## 196. "Stop now" pressed during a catalog book's preview did not stop that book (2026-12-03, by reading; found by the review of step 1b of docs/plans/tester-bundle.md)

`CatalogImportBatch.stopNow` pauses the crawler only for the batch's own
book, `this.crawling`, which is set just before the import starts. While a
book was still in its first reads (Shamela's landing page and page 1, and
the book row written), "Stop now" set `cancelled`, and `importOne` then
started the import anyway. On the crawl road that meant a whole Shamela
crawl after the reader had pressed Stop. Step 1b added the turath HEAD (up to
15 s) to those reads, which made the window wider.

**Fixed** (2026-12-03, in step 1b itself, since that step widened it).
`importOne` looks once its reads are done, and on the crawl road again after
the book row is written, at a flag only "Stop now" sets. On the first look
the row is skipped with nothing written. On the second the book is in the
library with no page fetched, and the row says resume it from there.
"Finish this book, then stop" sets only `cancelled`, so a book in its preview
reads still imports, as that button says. A first fix tested `cancelled`
and broke this; the review of f29bab5 caught it. Checked by
`verify:catalog-batch`: "stopped in the preview" (fails with the look
removed) and "finish during the preview".

Since reference-works step 2 ([#80](https://github.com/khacha329/Torjuman/pull/80))
"Stop now" also aborts the preview's own reads (`previewCancel`), which end
in the catch as skipped, so the flag now covers only the reads after the
preview: the library lookup and turath's HEAD. That abort is checked by
reading only; no catalog-batch scenario holds a Shamela read open for it
(253).

## 197. "Finish this book, then stop" pressed while a catalog book waits its turn ends the wait, so that book is not imported (2026-12-03, by reading; found by the review of step 1b of docs/plans/tester-bundle.md)

A batch book whose import answers 'busy' (another import holds the crawler:
Add book, or a book resumed from the Library) waits in
`CatalogImportBatch.importOne`'s loop, `while (outcome === 'busy' &&
!this.cancelled)`. `finishCurrentThenStop` sets `cancelled`, so the wait ends
and the book in hand is never started. On the crawl road it is left
'partial' with an empty book row; on the turath road (step 1b) it is
'skipped'. The button says the book in progress will finish. The crawl road
behaved the same on main before step 1b. A fix waits on in that loop unless
`haltNow` (Stop now) is set. Left: it is older than step 1b and outside it.

## 198. Check P's "stalled" watchdog bounds the whole run, not a stall (2026-12-04, measured)

`scripts/verify-translate.mjs` sets one `setTimeout` of `STALL_MS` (10 min)
when it starts and never resets it, so it limits the whole run and names
whatever step happens to be running when the time is up. A healthy run takes
about 320 s on the owner's PC (321 s and 323 s on selection P4a and P4b).
With the machine loaded, two runs on P4b (1119d09) printed
`FAIL — stalled for 10 min at:` two different scenarios, which had not
stalled. The same commit then passed alone, identical to `translate.json`,
in 321 s. The message reads as a hang in the named scenario, and the margin
is only about 2×. Check R's is the same: one never-reset `setTimeout` in
`scripts/verify-reader-scroll.mjs` (found by the review of 0f478b6). A fix
resets the timer on every `step()`, so it measures time without progress as
its message says, keeping a larger cap on the whole run if one is wanted. Left: outside
selection P4b, which changes no check. The fix covers both P and R.

## 199. Tailwind builds CSS from words in `docs/` (2026-12-03, measured)

`src/index.css` has `@import 'tailwindcss'` and no `@source`, so Tailwind
v4's automatic source detection scans every file git does not ignore,
`docs/` included. A word in a plan that happens to be a utility's name
becomes CSS: dark mode's plan (038baa3) mentions "sepia", and the next
build's stylesheet grew by 216 B, one unused `.sepia` rule (the verifier's
build of 24403fa against 9249be5; no file in `src/` uses it). It is
harmless on screen, but it means a docs-only commit changes the CSS bundle,
so a CSS byte comparison must be against the parent on the same branch;
and once dark mode's step 2 moves the palette classes to tokens, the class
map it keeps in `docs/plans/` will hold every old class (`bg-amber-50`, …)
in the bundle. Found by the review of 24403fa. A fix is one line in
`src/index.css`, `@source not "../docs";` (or an explicit `source()`),
which drops those rules from the bundle and moves nothing on screen; check
U would show it. `scripts/` is scanned too: a comment in
`scripts/verify-markup.mjs` (`bg-[url(a/b)]`, the rename helper's example)
becomes a rule as well (the review of dark mode's 2a), so the fix needs
`@source not "../scripts";` beside it, or an explicit `source()`. Left: its
own change.

## 200. The jump flash may never show on a ḥadīth matn block (2026-12-03, inferred from the stylesheet)

A jump (search result, card, contents) marks the paragraph it lands on
with a brief tint, `bg-flash/70` (`ui/reader/BlockRow.tsx:131`, before dark
mode's 2b `bg-amber-100/70`). A numbered matn block already carries
`bg-matn` (`TYPE_CLASS` in `ui/reader/blockLayout.ts:20`), and Tailwind
orders utilities of one property by name, so `.bg-matn` comes after the
flash rule in the stylesheet and wins: the flash would not show on a matn.
The order was the same before the rename (amber sorts before matn), so
this is not new. Found by the review of dark mode's 2b–2e, from the built
CSS; not seen on a device. Check R's flash test reads the class name, not
the colour, so it cannot catch it. A fix puts the flash on an overlay or
gives it an `!important`-free higher-specificity rule in `index.css`. Left:
its own change.

## 201. The skip margin band is 2.14:1 on the page, below 3:1 (2026-12-03, measured)

The band that marks a skipped block in the margin (`ui/reader/BlockRow.tsx`,
`bg-skip`, `#d9a441` on `#fbf9f4`) measures 2.14:1, below WCAG 1.4.11's 3:1
for a mark a reader needs to see. README ("Reading marks") makes the band
the primary signal of a skip, so it is the one skip mark that should not be
faint. Measured by check C (`npm run verify:contrast`, pair 15) when dark
mode's step 3 added it. The owner's Q8 (docs/plans/dark-mode.md): give the
band its own light token, `#b07f22` (3.38:1, 12.5 ΔE00 from the read band),
in step 4b, leaving the skip highlight's colour as it is. Allowed in C until
then.

**Fixed in dark mode's step 4b** (branch `claude/dark-mode`): the skip
margin band is its own token, `--color-skip-band` (`#b07f22` in light, the
skip colour `#d9a441` in dark), in BlockRow.tsx and index.css; check C
measures 3.38 light and 7.72 dark (3:1 for a mark) and allows it no longer.
The marker group's closest light pair is now Mālikī/skip band, 10.9 ΔE00
against its floor of 10.

## 202. The ص page number is 2.63:1 (2026-12-03, measured)

The printed-page number in the reader's left margin
(`ui/reader/BlockRow.tsx`, `text-muted/70` at 11 px) measures 2.63:1 on the
page, against 4.5:1 for text; in the proposed dark palette 3.96:1. The ج
volume number beside it is full `text-muted`, 4.50:1 (4.501), which passes
by a thousandth: muted on the page is the palette's tightest text pair
(check C, pair 3). Measured by check C (pair 46). The owner's Q8: full
`text-muted` in step 4b (4.50 light, 6.71 dark). Allowed in C until then.

**Fixed in dark mode's step 4b** (branch `claude/dark-mode`): the ص page
number is full `text-muted`, in BlockRow.tsx; check C measures 4.50 (4.501)
light and 6.71 dark and allows it no longer.

## 203. The verse reference is 3.62:1 (2026-12-03, measured)

A verse reference inside the text (`quran_ref` in `ui/reader/annotations.ts`,
`text-verse/70` at 0.8em) measures 3.62:1 on the page, below 4.5:1 for small
text. Measured by check C (pair 47). The owner's Q8: full `text-verse` in
step 4b (7.39 light, 8.80 dark). Allowed in C until then.

**Fixed in dark mode's step 4b** (branch `claude/dark-mode`): the verse
reference is full `text-verse`, in annotations.ts; check C measures 7.39
light and 8.80 dark and allows it no longer.

## 204. The card-marker count is 2.75:1 (2026-12-03, measured)

When several cards start in one block, the margin marker shows their count
(`CardMarkerDot` in `ui/reader/BlockRow.tsx`, `text-accent/70` on
`bg-accent/15`, 10 px) at 2.75:1, below 4.5:1 for text; in the proposed
dark palette 3.89:1. Measured by check C (pair 48). The owner's Q8: full
`text-accent` in step 4b (4.73 light, 6.24 dark). Allowed in C until then.

**Fixed in dark mode's step 4b** (branch `claude/dark-mode`): the
card-marker count is full `text-accent`, in BlockRow.tsx; check C measures
4.73 light and 6.24 dark on the count's own accent/15 pill and allows it no
longer. The pill on the button's hover tint is a separate state, 205.

## 205. The card-marker count on its hover tint is 3.92:1 (2026-12-03, measured)

When several cards start in one block, CardMarkerDot (`ui/reader/BlockRow.tsx`)
draws the count in `text-accent` on its own `bg-accent/15` pill, and the
button adds `hover:bg-accent/15` behind it. Hovered, the count sits on
accent/15 twice over the page: 3.92:1 in light (4.63 in dark), below 4.5:1
for 10 px text. On Android a tap can leave the hover state on until the next
tap elsewhere. Not new: before dark mode's step 4b the hover text was
already full accent, so the hovered count was the same. Found by step 4b's
review; check C reports it as row q6, held to no floor. A fix would drop
the pill's own tint while the button is hovered, or the button's hover tint;
the owner's call.

## 206. A whole-tablet restore from a device that never chose a theme keeps this tablet's mirror for one load (2026-12-04, by reading)

Since dark mode's Light default (at merge), a device with no theme chosen
has no `shamela-reader.theme` entry: ThemeSync removes the mirror while
nothing is chosen, so that moving the default moves every such device.
`restoreDevice` (`src/library/deviceTransfer.ts`, the `local` branch) writes
the file's `shamela-reader.*` localStorage entries over this tablet's and
removes only the reading-mode entries, so this tablet's own mirror survives.
A tablet with Dark chosen (or System on a dark device) that restores a file
from a device that never chose therefore loads once in dark, from the old
mirror, and switches to light when ThemeSync removes it: a one-load flash,
no data lost. A file from a build before dark mode did the same before. Found
by the review of dark mode's merge commits. A fix removes
`shamela-reader.theme` in `restoreDevice` where the reading-mode entries are
removed, so the file's mirror, or none, applies from the first frame; it
changes the transfer and would be checked by D. Left for the owner.

2026-12-07, the default moved to System: the bug stands, since it depends
only on the default not being stored, not on which default it is. A
restored device with no choice now resolves to System, so a System mirror
no longer flashes; the one-load flash comes when the old mirror's theme
differs from the device's own (Dark kept on a light device, Light kept on a
dark one), and the switch is to the device's theme, not to light.

## 207. An uncertain mark found mid-text is searched for in the book's own collection only (2026-12-04, by reading)

The inline pass (`quran/entityService.ts`, step 3c) searches every imported
collection, the book's own first, then Bukhārī, Muslim and the rest
(`inlineHadithScope`). An uncertain mark (`partial`, reference '') is then
looked up by the sheet with `hadithScopeFor(book)`, the book's own
collection, as every other ḥadīth sheet is (`ui/reader/HadithSheet.tsx`).
So an uncertain mark the pass found in Bukhārī, in a sharḥ of Riyāḍ, gets a
sheet that searched Riyāḍ and says no match; and in a book with no
collection of its own (an Uṣūl book, 239, 11252) the sheet searches nothing.
Identified marks are not affected: their reference names the entry. Found
by the review of step 3b (b51d483). A fix passes the pass's scope, or the
collections the mark's candidates came from, to the sheet's text search;
it changes what an uncertain sheet lists and would be checked by H and the
tablet. Left for the owner.

## 208. regenerateEntities writes back the book row it was handed (2026-12-04, by reading)

`regenerateEntities` ends with `putBook({ ...book, nameIndexSize, … })`,
where `book` is the row the caller read before detection started. Detection
takes seconds on a large book, and a change to the row in that window (a
reading position or a rename saved meanwhile, an import's progress) is
overwritten with the old value. Not new: the `nameIndexSize` stamp has been
written that way since it existed; step 3c adds `hadithIndexStamp` to the
same write. Found by the review of step 3b (b51d483). A fix reads the row
again just before the write, or writes the two stamps alone. Left for the
owner.

## 209. The ḥadīth sheet offers a sunnah.com key where sunnah.com would not be asked (2026-12-04, by reading)

When a ḥadīth sheet has no English and the miss is not a scoped one, it
says sunnah.com carries one and offers to add a key
(`ui/reader/HadithSheet.tsx`, the paragraph after `!scopedMiss`). For a
collection sunnah.com is never asked by number (`SUNNAH_COM_SKIPPED`, or one
whose newest import is sunnah.com's own dump, FOUND_ISSUES 149) a key would
change nothing. Step 3b's review fixed this for marks found mid-text only
(`!entity.matchedBy`), which never ask sunnah.com (R6). Found by that
review. A fix asks `lookupHadith`'s `notAsked` reason in the sheet. Left for
the owner.

## 210. With Search open, the reader's text column can be 0 px wide (2026-12-05, measured)

The search column (its sticky wrapper in `ui/reader/ReaderScreen.tsx`,
`w-[min(24rem,80vw)]`, around `SearchPanel`) takes
384 px whatever is left beside it. At 960×600 with the card panel shown the
text column measured 0 px of text inside 160 px of gutter, so Arabic renders
one word per line; at 600×960 it is 68 px; at 1440×900 with the panel, 378
px. Found by the UI feedback plan's measurements (`docs/plans/ui-feedback.md`,
"Item 1", the `jump-search-digits--*` screenshots). The owner chose a fix in
that plan (Q11): its step 3d gives Search the card panel's place side by side
and a drawer in portrait.

**Fixed in the UI feedback plan's step 3d** (branch `claude/search-page-jump`):
beside the text, Search is drawn in the card panel's place, as wide as the
panel and divider, which with the panel and edge tab are not drawn while it
is open; in portrait, and with the cards hidden, it is a drawer over the
text. Check R measures the text
column at 960×600 with the panel shown: 518 px with Search open as without it
(at least `MIN_READING_WIDTH`), the top block unchanged; at 600×960, 548 px
under the drawer.

## 211. A whole-tablet file says "Your API keys" when the box was ticked, not when a key was written (2026-12-05, by reading)

**Move to another tablet** ticks **Include my API keys** by default
(`useState(true)` in `src/ui/settings/DeviceTransfer.tsx`), and the file's
header records the box, `includesApiKeys: options.includeApiKeys`
(`src/library/deviceTransfer.ts`), not whether any key was there to copy.
The receive screen reads the header and says **Your API keys**
(`src/ui/ReceiveTransferScreen.tsx`). So a file from a tablet with every key
field empty, sent with the box left ticked, promises keys it does not carry,
and a tester following the guide would skip making their own. Found by the
review of the tester guide (step 4), which now has the owner untick the box
and tell each tester whether a key is included, rather than trusting the
screen. A fix writes `includesApiKeys` from the keys actually copied; it
changes the transfer header and would be checked by D. Left for the owner.

## 212. Two comments say the reader pane is right to left (2026-12-05, by reading)

`src/ui/reader/TranslationCardView.tsx:185-186` says "the reader pane around
it is dir="rtl"", and `src/components/BidiText.tsx:8-10` says "The reader pane
is correctly RTL" and points to an `Ltr` helper below. The reader's root is
`dir="ltr"` with `ltr-isolate` (`ReaderScreen.tsx:654`), no wrapper in the
reader is right to left, and `Ltr` has no caller in `src/` or `scripts/`.
Found by the review of the UI feedback plan's step 1, which relies on the
real arrangement (README, "Direction and alignment"). A fix rewrites both
comments and asks the owner whether the unused `Ltr` should go.

## 213. Closing a book's menu leaves the keyboard's focus nowhere (2026-12-05, by reading)

`LibraryBookMenu` moves the focus into its panel when it opens
(`panel.current?.focus()` in its effect, `src/ui/LibraryBookMenu.tsx`), but
nothing gives it back when the menu closes — by Close, Escape, a tap on the
backdrop, or a pin or folder choice that closes it. The panel unmounts with
the focus inside it, so the focus falls to the document's body and a keyboard
user starts again from the top of the Library rather than from the card's ⋯.
Not new: it has been so since the menu came (v0.6.29, #32). It matters more
now: since the Library learned to drag (`docs/plans/ui-feedback.md`, steps
4a–4c), the menu's Move earlier / Move later are the only way to reorder
without a drag, so a keyboard user moving a book several places opens the
menu again each time from wherever the focus fell. Found by the review of
`claude/library-drag`. A fix remembers the element that had the focus when the
menu opened (the card's ⋯, or the card for a long press) and focuses it again
on close. Left for the owner.

## 214. A card press whose lift never arrives is never cleared (2026-12-05, by reading)

`useCardDrag` (`src/ui/useCardDrag.ts`) clears a press only on the window's
`pointerup` or `pointercancel` for that pointer, or on Escape followed by
one of them. If neither ever arrives — the tab hidden in the middle of a hold
or a drag, the app switched away on Android, a WebView that drops the event —
the press stays: `onPointerDown` returns early while `press.current` is set,
so that card takes no press, long press or drag again until the Library is
left and reopened; and if it was dragging, `useDropTargets`' animation-frame
loop (`tick`) keeps running with the last pointer position, so a pointer
left near the box's top or bottom edge keeps scrolling the Library. Pointer
capture makes a lost lift unlikely in Chrome, and it has not been seen; the
tablet's DuckDuckGo is the browser to watch (CLAUDE.md trap 8). Found by the
review of `claude/library-drag`. A fix ends the press, and cancels any drag
with nothing written, on `visibilitychange` to hidden and on the window's
`blur`. Left for the owner.

## 215. Two fingers dragging two cards share one drag, and the first lift drops the second book (2026-12-05, by reading)

Each card's `useCardDrag` keeps its own press, but the Library has one
`useDropTargets` with one session. A second card lifted and dragged by
another finger while the first is dragging calls `onDragStart`, which
replaces the session with the second book (the first's frame loop is
cancelled, its bar and copy now the second's). When the first finger lifts,
its card calls `onDragEnd` with its own point, and the session ends there —
so the second book is dropped where the first finger was, and the second
finger's own lift then finds no session and writes nothing. Two-handed
dragging is not something the owner does, and no check drives it. Found by
the review of `claude/library-drag`. A fix ignores `onDragStart` while a
session is running (or keys the session by the card that started it, and
ignores events from any other). Left for the owner.

## 216. The narrator card's source tag puts its gap on the wrong side (2026-12-05, by reading)

`src/ui/reader/NarratorCard.tsx:57`: the source tag is a `dir="ltr"` span with
`ms-2` inside a right-to-left `dd`. `ms-` is the span's own inline start,
its left, so the gap falls on the far side of the tag, not between it and the
Arabic value. Found by the review of the UI feedback plan's step 1; inferred
from the CSS, not seen (U has no rijāl work imported). A fix uses `me-2`, or a
gap on the parent.

The same card's field table has a second direction problem, which step 1 made
visible. Its `<dl className="grid grid-cols-[auto_1fr]">` has no `dir`, so it
is left to right: each Arabic label sits in the left column and its value in
the column to its right, a mirrored table for an Arabic reader. Before step 1
the value stood flush left beside its label; since `ltr-isolate` aligns by
`start`, the right-to-left `dd` carries it to the far right of its column,
the width of the card away from the label. `text-left` on the `dd` would only
bring back the mirrored order (and a ragged right edge on wrapped values).
The fix the review proposed is `dir="rtl"` on the `dl`: the labels move to
the right and each value, aligned by `start`, sits just to its label's left.
That is a design change for the owner to judge on the tablet, not part of
the alignment fix.

(Numbered 216 at the merge with main: 213–215 were taken by the Library
drag, [#72](https://github.com/khacha329/Torjuman/pull/72).)

## 217. A text search could answer after its query was cut below two characters (2026-12-05, by reading)

`SearchPanel.run` (`src/ui/reader/SearchPanel.tsx`) returned early for a
query shorter than two characters without moving `requestId`, so a search
already running for a longer query wrote its results under the box after the
query had been cut ("١٢" to "١") or cleared, and "Searching…" could stay. Old,
but easier to reach once a single digit became a query of its own (a page).
Numbered 217: 213–215 are the Library drag's (#72) and 216 the narrator
card's (step 1, #73). Found by the review of the UI feedback plan's steps
3a–3b.

**Fixed in the UI feedback plan's step 3b** (branch `claude/search-page-jump`):
the early return moves `requestId` and clears `searching`.

## 218. A "Go to" row can name a page with no blocks, and then does nothing (2026-12-05, by reading)

A "Go to ج… ص…" row in Search (`pagesNamed`, `src/ui/reader/SearchPanel.tsx`)
takes the first `PageMeta` with that printed page, as the header's old ج/ص
input did. If that page holds no blocks (a blank or image-only page in the
import), `jumpToPage` (`useReaderNavigation.ts`) finds no block and does
nothing, after Search has already closed. A fix would take the first block
at or after that page index. Found by the review of the UI feedback plan's
steps 3a–3b; not seen (no synthetic book has an empty page).

## 219. A width change leaves blocks measured at the old width until they mount again (2026-12-05, measured; cause inferred)

When the text column changes width (the search column opening, the panel
shown or hidden, rotation), `BlockList` re-estimates every block from the new
width, but the virtualizer keeps the heights it measured for blocks mounted
before the change; a block that is no longer mounted keeps its old height
until it mounts again. A long jump made soon after such a change can then be
aimed from stale heights. Seen in the UI feedback plan's step 3c, where check
R's jumps went through Search while Search still opened as a column beside
the panel: Search opened (the text 134 px at 960×600, 164 at 600×960), closed,
and two frames later the jump to ص 141 from far down the book landed at block
1391 in landscape and 1399 in portrait instead of 700, and in "the reading
position is restored once" a jump to ص 20 from block 700 stayed at 699. Step
3d removed the width change from Search altogether: it takes the panel's
width beside the text, and is a drawer over the text in portrait and with the
cards hidden (check R makes the two jumps above with the cards hidden, and
they land). The issue itself stays open for the other width changes followed
quickly by a long jump (Show or Hide cards, a divider drag, a rotation, then
a read-mark arrow or Contents), none of which this branch changes. The cause
is inferred from TanStack Virtual's size cache, not traced; a fix might call
the virtualizer's `measure()` when the column width changes. Numbered
219 after 217 and 218.

## 220. turath's rebuilt book files shift every key from `author_id` on, so a fast import stores no contents (2026-12-05, measured; found by the reference-works audit)

turath.io's book files name their keys by position: key U+064B + n is the
n-th name in `KEY_NAMES` (`ingest/turathBook.ts:53-57`), which
`decodeKeys` (`:59-70`) maps back. Files built by 2026-08-28 (al-Iṣāba's `date_built`; the recorded 9260
file, built 2026-02-03, has the old list) carry
one more name after `version`, so every key from `author_id` on is one code
point higher: `indexes` is U+0659, not U+0658, and inside it `headings` is
U+065B, not U+065A. `decodeTurathBook` (`:93-120`) then reads `indexes` as
another key, finds no `headings` array, and returns a book with pages and no
contents. Measured on turath's current files for 1110, 9767 and 10906: each
decodes to 0 contents lines; shifted back one, they decode to 8,148, 13,854
and 6,162, the catalog's fingerprints. `meta` (`id`, `name`, `info`) sits
before the inserted key and still reads. Check V passes because its
recorded 9260 file is in the old layout.

Effect, by reading: every book fast-imported from a rebuilt file since then
has no contents: no contents panel or jumps, and a biography's name index,
built from its contents, is refused (0 entries). `scripts/referenceWorks.ts`
shifted the keys back for measurement only. **Fixed on `claude/turath-keys`**
(the plan's step 1): `meta` is still read by position (its keys sit before
the inserted one), and the headings are found by their shape — the one
array of `{title, level, page}` objects in a top-level object — in either
layout; a file with none, or with two or more, is taken with no contents and a
retrieval-log line ("Import", lookup failed). Check V: both layouts as tiny
inline files, turath's rebuilt 1110 file (8,148 headings) and the recorded
9260 (357). Books already fast-imported without contents stay so until the
plan's step 3 ("Re-read contents").

## 221. Collapsed contents are expanded one level only (2026-12-05, measured on Siyar; al-Iṣāba inferred)

`fetchBookPreview` fetches each collapsed branch the landing page lists
(`ingest/importer.ts:104-114`), but `parseTocBranch` returns only nodes, not
the expanders inside a branch, so a branch whose children are themselves
collapsed stays collapsed. Independent of 193 (which element the expander
is): with the old `<a>` expander the depth is still one. The owner's Siyar
export (crawled 2026-09-10) has 106 contents lines, 26 top-level and 80 from
their branches, where the catalog records 6,162; its name index is refused.
al-Iṣāba's people sit at depth 4–7 (shamela.ws on 2026-12-04: 8 top-level
nodes, the first with 24 children, 11 of them collapsed), so a crawl of it
is expected to fail the same way. A full expansion needs about 109 branch
requests for Siyar, 1,376 for al-Iṣāba and 379 for Usd. When the landing
page stopped listing the whole tree is not settled (the plan's R4b). Plan:
step 2.

**Fixed on `claude/contents-depth`** (the plan's step 2): `parseTocBranch`
returns the expanders inside a branch too, and `expandContents`
(`ingest/expandContents.ts`) opens every level, breadth-first, a level at a
time, at the crawl's pace (`RateLimiter`), three tries a branch (a network
error too; one that persists fails the read and stops every branch still
waiting); nodes are appended in each level's order, so a one-level book
keeps its old numbering. Looking up a stored book again now rewrites all its
contents ids, not only the top level's: 230.
The import's preview shows "Reading contents: n of m branches" with Cancel,
the catalog batch's row the same count, and the preview's "Index entries"
names any branch that still could not be read. Check V: an al-Iṣāba branch
whose own lines are collapsed (11 queued), and a made-up three-level tree
against a fake server for the order, one-level numbering, 429 with
Retry-After, 503, 404, a branch failing every try, Cancel, a network
failure once (retried) and on every try (the rest of the level stops: 26
requests where reading on would make 36). Measured live on the PC (2026-12-06, the catalog script, which
uses the same code): Usd 8,148 lines from 379 branch requests in about
90 s, Siyar 6,162 from 109 in about 25 s, al-Iṣāba 13,854 from 1,376 in
about 6 minutes — each the catalog's fingerprint exactly. Books already
crawled keep their thin contents until the plan's step 3 ("Re-read
contents").

## 222. al-Iṣāba's lettered entries («N ز-», «N م-» …) read as unnumbered, and 2,013 are dropped (2026-12-05, measured)

`entryNumberOf` (`biography/buildIndex.ts:165-171`) takes a heading's
leading digits followed by a dash. al-Iṣāba numbers its additions «٤٨٠٠ ز-»,
«١٢٠١ أ-», «… م-», «… ب-» and «… [(١)]-»; those read as having no number,
and in a work that numbers its entries only numbered ones are indexed, so
2,013 of the 13,854 contents lines of turath's al-Iṣāba (read with its keys
shifted back, 220) are dropped: 1,998 «ز», 8 «م», 3 «أ», 3 «ب» and one
«[(١)]» (`npm run measure:reference-works -- bio`; the audit's summary said
2,008 from an earlier count with a narrower pattern). The number
alone is not unique either («١٢٠١ أ» and «١٢٠١ ب»), so the letter must be part
of the key. Plan: step 6.

## 223. The biography sheet and the sharḥ card print honorific signs raw, in the system font (2026-12-05, by reading; glyph coverage measured; the visible effect is tablet-only)

The reader draws «ﷺ», «﵁» and the other signs as words (`withHonorifics`,
`ui/reader/BlockText.tsx`). The biography sheet prints an entry's blocks as
`{block.text}` (`ui/reader/BiographySheet.tsx:284`) and the sharḥ card its
matn and passages as `{card.matnText}` and `{passage}`
(`ui/reader/SharhCardView.tsx:109`, `:119`), in the body's system font, since
`.arabic` sets no font family. Measured (`npm run measure:reference-works --
glyphs`): the five works use 16 signs — U+FD40–FD45, FD47–FD4A, FD4C–FD4F,
FDFE, FDFF — that Amiri lacks and Scheherazade New has; what the tablet's
system font draws for them was not seen. Cross-reference 182, which lists
the other surfaces outside the reader's text. Plan: step 5.

**Fixed on `claude/sheet-honorifics`** (reference-works step 5): the
honorific renderer moved, verbatim, from `BlockText.tsx` to
`ui/reader/HonorificText.tsx` (`withHonorifics`, its own commit), and the
biography sheet (the header, the candidate names, the entry's blocks, and
the two lines that repeat the name asked for) and the sharḥ card (its matn
and passages) render through it, in the reader's font
(`'${settings.fontFamily}', 'Amiri', serif`, as the dictionary and Qurʾān
sheets do). The `.honorific` CSS draws the words, so Amiri's missing glyphs
no longer matter there. Check S gained three cases per profile (a name
entity whose printed form ends in ﵁ opens the sheet; a seeded sharḥ card
carries ﵁, ﷺ and ﵀): on the old code all nine failed (no drawn sign, the
system font), on the new code 192/192 passed. A fourth, from the review,
checks the sheet's "No entry for …" line: 195/195. Book titles in the sheet (the
work a candidate is from, the works not searched) are not drawn through it.
What the tablet's fonts show is only the tablet's to say (check M, Chrome
and DuckDuckGo). The other surfaces 182 lists are unchanged.

## 224. The comment on `HONORIFIC_LIGATURES` says Shamela's text has none (2026-12-05, measured)

`lib/arabic.ts:575` says the signs come from turath and "Shamela's own text
has none". The owner's crawled Usd (1110) and Fatḥ al-Bārī (1673) carry them:
U+FDFF 493 and 488 times, U+FDFE 9 and 206. Comment only. 182 says the same
of a Shamela book ("a Shamela book has none") and is wrong in the same way.
Plan: step 5.

**Fixed on `claude/sheet-honorifics`** (reference-works step 5): the
comment on `HONORIFIC_LIGATURES` now says Shamela's text writes most
honorifics out but not all, with the counts above, and so do two more
comments that made the same claim: `blockSearchText`'s (`lib/arabic.ts`)
and `withHonorifics`'s (`ui/reader/HonorificText.tsx`, corrected after its
move). Comments only. Left as they are: the comment over
`COMPANION_FORMULA` in `shamela/structure.ts`, which says Shamela's text
has none of ﵁–﵅, ﷺ and ﵌ (not measured here: the counts above are of
U+FDFE and U+FDFF only, so whether that comment is wrong is open); 182's
own wording above, the record of what was believed then; and, from the
step's review, two comments now incomplete: `ingest/turathBook.ts`'s
"written out only where text is shown (BlockText.tsx)", which the sheet
and the sharḥ card now also do, and `index.css`'s `.honorific` rule
called a turath book's, which crawled Usd and Fatḥ use too. None of these
changes what the code does. The rijāl profile chooser's names and
`NarratorCard` still print raw; their sources are not known to hold
ligatures (not checked).

## 225. The entry reader anchors only on a `chapter_title`, and caps an entry at 40 pages (2026-12-05, measured; the 40-page cap by reading)

`entryBlocks` (`biography/service.ts:186-286`) finds an entry's start with
`isHeadingFor` (`:296-305`), which accepts only a `chapter_title` block; when
none matches it shows the whole contents page under a notice, which opens a
lookup mid-page or in the previous person's entry. It ends an entry at the
next `chapter_title` that looks like a heading, or after `MAX_ENTRY_PAGES`
(40, `:160`). On 200 random entries per work, run through this code, the
entry opens on its own heading for Usd 200, al-Iṣāba 98 and Siyar 138; on the
audit's 30 names (those each work holds), Usd 28 of 28, al-Iṣāba 17 of 25,
Siyar 1 of 28. A prototype cutter that finds the entry by its own number
and ends at the next indexed entry's number gets 200, 200 and 199. Plan:
step 6.

## 226. A refused biography index's reason is dropped, and an index is never rebuilt when its derivation changes (2026-12-05, by reading)

`buildBiographyIndex` refuses a work whose contents are too few or too
little person-shaped (`biography/buildIndex.ts:86-104`) and says why in
`refusedBecause` (`:59`). `ensureBiographyIndexes` returns that too, per
book, in `results` beside `indexed` (`biography/service.ts:122-135`), but the
reader destructures only `{ indexed }` (`ui/reader/ReaderScreen.tsx:402-403`)
and nothing shows the reason: a refused work looks the same as one that
returns nothing. The owner saw "detected" works that never answer.
`ensureBiographyIndexes` (`biography/service.ts:122`) builds an index only
for a work that has none, so an index built by older rules, or from contents
since repaired, is never rebuilt. Plan: step 4 (the reason shown) and step 6
(a stored derivation).

**Partly fixed on `claude/bio-index-status`** (the plan's step 4): the
reason is shown. `biographyIndexStatus` / `listBiographyIndexStatuses`
(`biography/service.ts`) recompute it from the contents for a work with no
entries, storing nothing, and Settings → Library → Reference works gives
each biographical work its count or "No name index:" with the builder's
words; the biography sheet names the imported works it could not search
(`lookupName`'s `unindexed`, from the rows it reads already). Check V: the
status of a refused, an indexed and a not-yet-built work, and `unindexed`
against a fake storage. The second half, an index never rebuilt when its
derivation changes, stays open for step 6.

## 227. Sharḥ: a generic shingle keeps only its first 40 hits in book order (2026-12-05, measured)

`findSharh` searches each matn shingle with `searchBlocksLoose(…,
PER_SHINGLE_LIMIT)` (`retrieval/sharh.ts:65`, `:324`), which stops after 40
hits in book order. A shingle common in the commentary (a formula of the
isnād or of praise) fills its 40 from the book's first volumes, and two such
shingles can carry a wrong passage over the two-hit threshold. On 30 Riyāḍ
ḥadīth: Fatḥ al-Bārī returned 24 passages, 4 wrong; al-Minhāj 18, 5 wrong.
Dropping a shingle that matches more than 40 blocks measured Fatḥ 4 → 2
wrong (right 20 → 21) and al-Minhāj 5 → 2 (right 13), at the cost of three
ḥadīth present in the commentary that then return nothing (one in Fatḥ, two
in al-Minhāj); leaving the front matter out of the search as well changes
none of these numbers.
Plan: step 8.

**Fixed** in reference-works step 8 (`claude/sharh-generic`): `findSharh`
asks for 41 hits and drops a shingle that has them; it is not counted as
tried and the retrieval log names it. Measured with the app's own code
(`npm run measure:reference-works -- sharh`, 2026-12-07): exactly the
numbers above, with and without the front matter.

## 228. Sharḥ: every card is cut at 60 blocks, not at a unit of the commentary (2026-12-05, measured)

`followingBlocks` (`retrieval/sharh.ts:388-410`) takes the blocks after the
matched one up to `MAX_COMMENTARY_BLOCKS` (60, `:78`), stopping only at the
next `hadith_matn`. Fatḥ al-Bārī's and al-Minhāj's commentary blocks are
not typed `hadith_matn` (Fatḥ prints «N - حدثنا» as sharḥ; al-Minhāj opens
its lemmas «[N] قوله»), so every one of the 42 cards ran to 60 blocks. Of the
blocks shown, 301 of 1,440 in Fatḥ (21%) and 412 of 1,080 in al-Minhāj (38%)
quote the matn (three of its words in a row). Plan: step 9.

## 229. The biography sheet may keep its scroll when another candidate is chosen (2026-12-05, by reading; unconfirmed)

Choosing a candidate (`ui/reader/BiographySheet.tsx:206`, `setChosen`)
replaces the entry shown, but nothing scrolls the sheet's body back to the
top, so a second entry may open where the first was left. This is the one
cause found by reading for "a lookup opens in the middle of a biography" in
Usd, where the entry reader anchored 200 of 200. Not seen; the plan's Q1
asks the owner in which book it happened.

## 230. Looking up a stored book again writes a new numbering over its contents ids (2026-12-06, by reading; found by the review of the reference-works plan's step 2)

`createBookFromPreview` (`ingest/importer.ts`) gives every contents line of
the preview the id `${bookId}:toc${order}` and writes them with
`putTocNodes`, which adds or overwrites rows and deletes none
(`platform/storage/idbLibrary.ts:259-266`). A book already stored keeps its
blocks' `tocNodeId`s. When the stored contents were numbered another way,
the new rows land on ids that name other headings: a book crawled while
Shamela listed its whole tree inline was numbered depth-first by
`parseToc`'s walk (the owner's Usd export, crawled 2026-09-09, is one;
the plan's Design 5), and the preview now numbers the collapsed levels
breadth-first. The path is Add book on a book already in the library, then
Crawl from Shamela (or Resume), or a catalog batch that reaches it. A
Shamela book only: a turath book is returned untouched
(`createBookFromPreview`'s first guard). Before step 2 the same path
overwrote only the landing page's 38 top-level ids (Usd), since no branch
was found (193); step 2 makes it every id. Effect, by reading: the contents
panel and the name index of such a book show the new contents, while its
blocks still carry the old ids, so a heading's "current section", the
card panel's Section scope and contents jumps by block can name the wrong
heading, until step 3's mapped re-read (Design 5) rewrites them. Not seen on
a device. A fix leaves an existing book's contents as they are in
`createBookFromPreview` (step 3's "Re-read contents" is the road to new
ones), or maps them by title path as Design 5 does; the owner's choice,
asked in step 2's PR. Step 3's re-read (`ingest/rereadContents.ts`) does
not guard against it either: a catalog batch or Add book that reaches the
same book while its contents are being re-read writes through
`createBookFromPreview` meanwhile, and the re-read's swap then replaces
those rows (by reading; the re-read refuses only while the crawler runs
that book).

## 231. Nothing keeps the screen on while a preview reads a large book's contents (2026-12-06, by reading; found by the review of the reference-works plan's step 2)

Add book's preview now reads every collapsed contents branch before it
shows anything: about 6 minutes for al-Iṣāba (1,376 requests, measured on
the PC). The screen wake lock is held only by the crawl
(`platform/device/wakeLock.ts`, through the crawler), and `beginActivity`,
which holds back the update prompt, by the catalog batch
(`catalog/importBatch.ts`) and by the reader's batch translation, card
vowels and Reading mode's quick translations; not by Add book or the
crawl. On the tablet the screen may sleep during the read; whether Android
then throttles or freezes the tab, and so stalls or fails the read, was not
seen. The catalog batch holds `beginActivity` for its whole run but no wake
lock before its crawl starts either. The owner's check M (an al-Iṣāba
preview on the tablet, timed) is where it would show. A fix takes the wake
lock for the contents read as the crawl does, and `beginActivity` as the
catalog batch does. Step 3's Re-read contents from Shamela reads the same
branches (al-Iṣāba's ≈1,376, about 6 minutes) and holds neither either.

## 232. A contents read whose connection is gone looks frozen, not failed (2026-12-06, seen on the tablet in check M of the reference-works plan's step 2)

In check M, an al-Iṣāba preview in DuckDuckGo stopped at "985 of 1268
branches" and stayed there. The tablet reached the dev server through
`adb reverse`, whose rule had been dropped (Android clears it when the USB
link reconnects; not checked); the server and its proxy answered the PC at
once. With no route, a request neither answered nor failed (inferred: a
refused connection fails at once, and the read did not end with an error):
`expandContents` waits out its
30 s timeout, counts it as throttled (the `RateLimiter` halves its rate,
down to one request every 4 s) and tries again, and a branch that times out
three times is counted as unread while the read goes on. So a lost
connection shows as a count that stands still for a minute and a half and
then moves by ones and twos, with nothing saying why, and could end, long after, in a preview with hundreds of
"branches could not be read". Once the rule was restored the read
recovered and finished with all 13,854 lines. The same holds, by reading,
for any connection that stops answering without failing (Wi-Fi still
connected with no route, as on a train). A tablet that is plainly offline
fails the read after three tries with "Failed to fetch". A fix
shows that Shamela has not answered for a while (as the crawl shows its
waits), or fails the read when every request in flight has timed out in a
row.

## 233. A contents re-read never moves a block to another section (2026-12-07, parked: the owner's Q13 in the reference-works plan, "no for now")

"Re-read contents" (reference-works step 3, `ingest/rereadContents.ts`)
writes only `tocNodes` rows, never blocks. Two things follow. **A re-read
refuses** when a section some block points to (`Block.tocNodeId`) has no
match in the new contents — a line Shamela or turath no longer lists, one
moved to another page, or one of several same-title siblings on one page
whose count changed (`ingest/contentsMapping.ts`) — and the book keeps its
old contents. **A book that had no contents** (a fast import from a turath
file whose headings were lost, 220) gets them, with its contents panel,
jumps and name index, but its blocks keep `tocNodeId: null`: the card
panel's Section scope, a shared chapter's subtree and translate-ahead's
section bound find no section there. Likewise a block of a book whose
contents were one level deep keeps the coarse section it was given, not the
deeper one the re-read adds. Not seen on a device: the owner's books have
not been repaired yet (step 3's check M). The way past both is to give
every block its section again from the new contents (`TocIndex.resolve` on
its page, as the import does), which rewrites every block of the book; the
owner's answer was not for now, revisited if a refusal is ever seen on the
owner's books.

## 234. A fresh import numbers nested contents breadth-first, and two readers take that order as reading order (2026-12-07, by reading; found by the review of the reference-works plan's step 3)

Since step 2, `expandContents` gives each branch's lines `order =
toc.length` as it reads them, a level at a time, and `createBookFromPreview`
stores that `order` (and the id made from it). So in a book whose contents
nest, every line of one level sorts before every line of the next:
al-Iṣāba's people, four to seven levels deep, are not in reading order by
`order`. Two readers sort by `order` and take the result as reading order:
`buildBiographyIndex`'s next-entry bound (`biography/buildIndex.ts`,
`inOrder` and `endPageIndex: next.pageIndex`), so an entry may be bounded
by a line from elsewhere in the book, even one on an earlier page; and the
share sheet's "chapters after it" (`ui/reader/ShareChapter.tsx`, `ordered`).
The contents drawer builds a tree and is not affected. Not seen on a
device: the tablet's al-Iṣāba is a turath import (numbered in reading
order), and its Siyar was crawled one level deep. A book's `order` is put
in reading order by Re-read contents (step 3), which reassigns it; a fix
for new imports gives `order` in reading order in `createBookFromPreview`
while keeping the ids it makes today.


## 235. The deployed copy keeps a withdrawn share alive until the next release (2026-12-11, by reading; the shared-chapters plan, "Current state")

`share/loadShare.ts` fetches a share from raw.githubusercontent.com on
`main` and, when that fails, from the copy deployed with the last release,
`shares/<id>.bin` on GitHub Pages. Deleting the file and pushing stops raw
within minutes, but a file that was in the last release keeps answering the
link from Pages until a release is deployed without it, and after an update
that copy is the older version. Two texts said otherwise:
`ui/settings/PublishedShares.tsx` (then :154) and `public/shares/README.md`
(then :35-36, "the link stops working immediately"). The owner kept the
fallback (Q5 (a)). **Texts corrected** in step 3 (Settings' Withdraw) and
step 5 (the shares README), and README "Shared chapters" says it.

## 236. A single-chapter share rebuilt as an order span could widen (2026-12-11, by reading; found by the review of the shared-chapters plan's step 3)

Step 3's first Update rebuilt every share as the span in `Block.order`
between its stored first and last block. A single chapter was published by
`chapterRange`, which cuts the heading's subtree, and its paragraphs need
not be contiguous in order where the contents' pages are out of order
(related to 234). The order span between its ends could then take in
paragraphs of another chapter and still match both ends. **Fixed before
step 4** (`5a4cadf`, the paragraph count in `64506cc`): a single chapter is
cut again with `chapterRange`, and refused as "contents changed" when its
subtree no longer starts and ends at the stored blocks or the paragraph
count differs.

## 237. A comment says the share record is written before the link is shown, read as before the file (2026-12-11, by reading; the shared-chapters plan's Q14)

`ui/reader/ShareChapter.tsx` (then :194-195) said "Recorded before the link
is shown". The record was written after the download had started and before
the link was shown, so the comment held for the link, but a reader took it
to mean before the file. **Corrected in step 4** (Q14), where the comment
now says when it is written and why.

## 238. `share:add` replaced a different file while its header said it never overwrites (2026-12-11, by reading; the shared-chapters plan, "What the docs say today")

`scripts/share-add.mjs` (then :120-124) replaced a file already in
`public/shares/` with only a log line, expecting "a republished chapter
keeping its link", while its header (then :19) said it "never overwrites
without being told to". **Fixed in step 5** (`224f50f`): a different file is
refused, with both sizes and modification times, unless `--replace` is
given; an identical file is skipped.

## 239. A new share's label was read at Download, so a scroll after Preview recorded another chapter's name (2026-12-11, by reading; found by the review of the shared-chapters plan's step 2)

The share sheet read `rangeLabel` from the live start and end when Download
was pressed, while the file sealed the range picked at Preview. A scroll in
between moved the live start, and the record (and Settings' Published
chapters) named a chapter other than the one published. **Fixed in step 4**
(`316f8b3`, on the owner's word of 2026-12-12): the label is captured with
the pick at Preview.

## 240. Comments still speak of a share banner that was removed (2026-12-11, by reading; the shared-chapters plan)

`share/bundle.ts` says the title is "Shown in the banner" (:98) and that
`ShareStats` are "for the export preview and the share banner" (:217), and
`ui/share/ShareScreen.tsx:20-21` says "Everything below the banner is the
ordinary reader". The banner is gone: `ShareScreen.tsx:129-143` says why.
Comments only; nothing reads them. **Open.**

## 241. The app gives Tanzil no credit for the rubʿ table, and only a name for the muṣḥaf text (2026-12-12, by reading; found by the review of the shared-chapters plan's step 6)

The rubʿ table `src/quran/divisions.ts` (used from step 7) is generated from
Tanzil's Qurʾān metadata, under CC BY 3.0, whose terms the owner accepted
on 2026-12-12. Its attribution is in the generated file's header comment
and in `docs/RESOURCES.md`, but minification drops the comment from the
shipped JavaScript, so nothing in the app a reader sees credits it: the
credit lives only in the repository. The muṣḥaf text,
`public/quran/uthmani.json`, is named in Settings by its `edition` field
("Tanzil Uthmānī (Ḥafṣ)", `ui/settings/EntitySection.tsx:37`), with no
copyright or licence line. Corrected on writing this entry: the plan's step
10 said the app gives the text no credit at all. **Open: an owner
decision** whether CC BY 3.0 wants a credit in the app (in Settings, say).

## 242. React writes a saved key into its field's `value` attribute, so the key is in the page's HTML while Settings → API keys is open (2026-12-13, seen in Playwright; raised by the review of the shared-chapters plan's step 12)

Every key field in `ui/settings/KeysSection.tsx` (`ProviderKeyField`,
`SunnahKeyField`, and since step 12 `PublishTokenField`) is a controlled
`<input type="password" value={value}>`. React DOM keeps the `value`
attribute in step with the value it renders, so a saved key is not only
the input's `value` property but also an attribute in the DOM:
`document.documentElement.outerHTML` contains it, and so does anything that
serialises the page while the section is mounted. Seen on the production
build of 62a0840+ (React 19) with a fake Gemini key and a fake sunnah.com key
in localStorage, on `#/settings/translation`: `getAttribute('value')`
returned each key, `outerHTML` contained it, and a value typed into a field
was in the attribute at once. `type="password"` only hides the characters
on screen. Nothing in the app reads or sends the page's HTML, so the key
does not leave the device this way, and the property holds the same value
in any case; but a check that dumps the DOM (check U's captures, which is
why that check never seeds a key, `verify-markup.mjs`) or an extension
reading the page sees it. `defaultValue` would not help: it is the
attribute. A fix would render the fields with neither, set the saved key
into the input's `value` property through a ref, and read it back on Save,
which leaves the attribute empty (unchecked). Left as it is, for the owner
to decide.

Wider than the title says (2026-12-14, seen in check verify:share at step
14 of part 3): `SettingsScreen` keeps every tab mounted, the ones not shown
`hidden`, so the attribute holds the saved keys while *any* Settings tab is
open, Settings → Data's Published chapters included, not only API keys.
verify:share's token checks take that one field out and allow it on a
Settings page only; the token anywhere else in the page fails them.

## 243. A QUL compilation cut off at its limit is kept as if it were whole (2026-12-22, by reading; found by the review of `claude/new-models`)

`compileWithAnthropic` (`src/qul/compile.ts`) sends `max_tokens` 4,000
(`COMPILE_MAX_TOKENS`) with no room for the thinking the current Claude models
do unasked, which counts against it (113, 114), and never reads
`stop_reason`. A reply cut off inside its text would be returned, and cached,
as the compilation. Not reproduced. Older than the 5.6 models and not changed
with them.

## 244. Haiku 5.5 marks a story the author retells as ḥadīth, so it has no English (2026-12-22, by running)

Found by `npm run repro:compare -- --model claude-haiku-5-5` on the owner's 181
cards. Where the commentary retells a ḥadīth in the author's own words, with his
explanations woven in, Haiku 5.5 puts the whole retelling into a `hadith`
segment. The app finds no published English for it, so the card shows Arabic
only. Read by hand, about 420 words on 7 cards (vol. 1 pp. 82, 130, 149, 153,
236 and 247 among them); a clause or short phrase is lost on a handful of others, and
on about a dozen more only a lead-in ("the Prophet ﷺ said"). Sonnet 5 and 5.5
translated these passages. The script's own count, 1,071 words on 63 cards, is
higher because about a third of it is ḥadīth wording that Haiku was right to
leave in Arabic.

**Partly fixed on `claude/haiku-instructions`**: Haiku's request says what is
quoted and what is retold (`SEGMENT_RULES`). On 96 cards translated again with
and without it, the author's own commentary was left in Arabic on 4 cards
instead of 9, and lead-ins on none instead of about 9 (README, "Testing a model
against the owner's own cards"). It still happens now and then on a long
retelling, and differs from one run to the next: Retranslate can mend it.

## 245. Haiku 5.5 writes set phrases in English that the glossary leaves in Arabic (2026-12-22, by running)

Same run. Haiku 5.5 rendered 74% of the glossary's terms as the glossary says,
the owner's cards 87%. About a third of the terms it missed are formulae the glossary
marks `(leave in Arabic)` («عز وجل», «تعالى», «رضي الله عنه»), which it wrote as
"Mighty and Majestic" or "may Allah be pleased with him". The app's glossary
pass flags another rendering and does not rewrite it.

**Fixed on `claude/haiku-instructions`**, to the level of the owner's own
cards: the same rules tell Haiku to write those phrases in Arabic. 86% of terms
on 96 cards, against 74% without the rules and 88% on the owner's cards. The
phrases themselves were still missed 22 times, against 95.

## 246. A paragraph the model skips is not reported while 80% of the passage came back (2026-12-22, by running)

Found by the retest of 244. Haiku 5.5 returned a card (vol. 1 p. 314) without
a paragraph of 45 words from its middle: a well-formed answer, no error, and no
warning on the card, because `MIN_COVERAGE` (`translation/coverage.ts`) is 0.8
and 88% had come back. The same passage came back whole in three other runs.
Of the 405 Haiku translations made for the comparison it is the only one that
lost a paragraph of commentary. The check measures a share, so the longer the
passage, the longer the gap it lets through; a limit on the longest run of
missing words would see it. Not specific to Haiku. For the owner to decide.

**Fixed on `claude/skipped-paragraph`** (the owner's word, 2026-12-22), for new
cards: `coverageOf` also finds the longest stretch of the passage that is
nowhere in the answer, and from 15 words the card says how many are missing and
where they begin. The answer is aligned with the passage word by word, since a
formula repeated in every paragraph would otherwise hide the hole; a text the
book prints twice and the card gives once is not counted, and so neither is a
skipped second wording of a ḥadīth when half its phrases stand in the first. Over the 404 saved
Haiku cards it reports the one that lost the paragraph and no other. It does not
see less than 15 words: one card lost a clause of nine. Cards made before it say
nothing.

## 247. Haiku 5.5 writes English into a card's Arabic (2026-12-22, by running)

On the saved Haiku cards of 244. A card's Arabic is what the model copied, and
Haiku now and then adds a gloss to the copy: «رضي الله عنه (may Allah be pleased
with him)». 45 segments over the four runs, always prose and always in brackets.

**Fixed on `claude/haiku-card-fixes`** for new cards: `withoutAddedGlosses`
(`translation/parseSegments.ts`) takes out a bracket of Latin letters that the
passage itself does not have. Over the saved cards none is left.

## 248. An attribution inside a ḥadīth's segment has no English (2026-12-22, by running)

Same cards. A ḥadīth is never translated, so where the model leaves «(رواه مسلم)»
at the end of its segment nothing says in English who reports it.

**Fixed on `claude/haiku-card-fixes`**, old cards too, since it is read when a
card is shown: `closingTakhrij` (`lib/takhrij.ts`) reads what stands after the
quotation's closing mark, and the card shows the takhrīj table's English for it
under the ḥadīth as the book's attribution, copies it and is found by it. Only
when all of it is in the table, and not in a segment with two quotations or an
earlier attribution, where it could credit the wrong collector.

## 249. Gemini busy in the middle of a reply is called a broken connection (2026-12-22, by running)

Found by tapping paragraphs in Reading mode on Gemini 3.5 Flash-Lite
(`npm run repro`, a `tap` case). Gemini can answer 200, begin, and then send
`data: {"error": {"code": 503, … "high demand"}}` in the stream. The reader of
the stream (`GeminiProvider.ts`) looks only at `candidates`, so the error is
passed over and the reply is one that "ended without a finish reason": the
paragraph shows «Connection interrupted» or «Only part of this paragraph was
translated» and waits for Retry. A 503 sent as the status is retried. 7 of 61
replies kept by the run ended this way, and the longest paragraph (810 words)
failed so on two of three tries.

**Fixed on `claude/gemini-busy-mid-reply`**: a 503 or 500 inside the stream is
treated as one sent as the status: the same two retries, then the "busy" error,
on which the next model is asked. What had arrived is let go (the free tier's;
text on the error would stop the fallback, 101), so where every model stays
busy the card now says so and no longer shows the first part. It is kept where
no other model would be asked: in a passage sent in halves, after the first. Other errors
inside the stream still end as before: none has been seen.

## 250. A tapped divider is translated (2026-12-22, by running)

Same run. Tapping «* * *» in Reading mode sends it to Gemini, which called it
Bukhārī 2155, and "Translation unavailable" stood under it. Translate ahead
passes dividers over (`isDivider`, `translateAhead.ts`); a tap does not. The
owner's Riyāḍ commentary has about 230.

**Fixed on `claude/gemini-busy-mid-reply`**: a block with no letter in it (a
divider, a lone bracket, a page number) opens nothing when tapped, and is passed
over by translate ahead (`nothingToTranslate`). One already translated stays in
the Quick tab until it is deleted there.

## 251. Flash-Lite's overlapping piece numbers leave commentary beside the wrong Arabic (2026-12-22, by running)

Same run. On 4 of about 50 paragraphs, most of them long and quoting verses,
Flash-Lite gave two segments the same pieces of the passage. The card says so
("may sit beside the wrong Arabic"), but it prints the Arabic twice, and calls
long stretches of commentary words "not the verse" with no English although the
next segment translates them. In Reading mode the first of these reads as a
missing translation. Not fixed.

## 252. Turning the screen deep in a long book moves the reader to another page (2026-12-22, by running)

Found while testing 249, and not Reading mode's: Study does the same, with
nothing translated. In Chromium at the tablet's sizes, on the owner's
14,583-block commentary, 960×600 turned to 600×960 lands about 5 to 13 pages on,
and turned back up to 400 pages on (p. 2155 → 2168 → 2560; 973 → 978 → 1096;
50 → 56 → 53; 3392 → 3401 → 3391). The width changes every paragraph's
estimated height (`BlockList.tsx`, `estimateTextHeight`) and nothing brings the
page back to the block that was being read. Not seen on the tablet itself,
which is where to check it.

**Fixed on `claude/rotation-keeps-place`** (`ui/reader/useKeepPlace.ts`): when
the text column changes width, every height is estimated afresh and the block
being read is put back under the header, as far through as it was, until the
heights settle or the reader touches the page. The same for a resized window
and the card panel dragged, shown or hidden. `verify:reader` turns the screen
and turns it back in a book of 12,000 blocks, and narrows it in quick steps. A
paragraph drawn before the turn and now off screen keeps its old height until it
is drawn again, as before (219). To confirm on the tablet.

## 253. No check holds a catalog book's Shamela preview open for "Stop now" (2026-12-07, by reading; found by the review of #61's merge with main)

`verify:catalog-batch` stops a book in its preview by holding turath's HEAD,
which comes after `fetchBookPreview`. Since reference-works step 2, "Stop
now" during the Shamela reads themselves (the landing page, the contents
branches, page 1) aborts them through `previewCancel`, and the catch marks
the row skipped. That road is #80's code, unchanged by the merge, and no
scenario drives it: a scenario that answers one Shamela request late and
presses Stop now meanwhile would.

## 254. "Resume unfinished" shows an earlier turath attempt's label until the new road is chosen (2026-12-07, by reading; found by the review of #61's merge with main)

`importOne` resets only `status`, `error` and `note` when it starts a row
again. A row whose earlier attempt went by turath keeps `source: 'turath'`,
`step`, `stepPage`, `totalPages` and `pagesDone`, so while the new preview
and turath's HEAD run (and no contents are being read) the row reads
"downloading from turath.io" or a stale "turath.io · reading N / M pages",
with the old percentage on its bar. Choosing the road afterwards patches
only `bookId` and `source`, so the old stage (on the turath road) or the
old pages over turath's old total (on the crawl road) stay until the new
import's first progress. From step 1b, older than the merge. A fix resets
those fields with the others.

## 255. A selection end dragged over the page's empty margins jumps to the top of the page (2026-12-05, measured)

In Study, on the owner's touchscreen PC in Chrome (P4c's M-PC check, the
device fixture, 1592×834): a long-press selected «الكتاب» in paragraph 20
and the end handle was dragged down through paragraphs 21 and 22 (the
selection log: 51, then 127, then 200 characters, start `p1:20@11`). When the
finger went over the empty margin beside the text column, the selection
became `p1:0@147` to `p1:20@11`, 1,395 characters: the end jumped to the top
of the rendered rows and everything above the start was selected. The owner
reports it as the main selection bug they meet, on the tablet too (by their
account; the tablet case is not in a log yet).

Inferred, not measured: only `[data-block-id]` and the controls set
`user-select` (`index.css`, the rules after "The surfaces that are meant to
be selectable"); the containers around the column keep the default, so a
point over the margin resolves to a position in a container, not in text,
and Chromium places the focus at a child boundary of the virtualizer's rows,
here the first rendered row. 191 is the same family (an end on an element is
counted as the block's end). A likely fix is `user-select: none` on the
reader's containers, so only paragraph text can hold an end; whether the
browser then keeps the end at the nearest text, on Chromium and in
DuckDuckGo, is what a fix must measure (an S case dragging an end into the
margin; W on the tablet).

**The owner's decision (2026-12-05):** fixed in its own change after P5, on
branch `claude/selection-margin`.

(Numbered 255 at the merge with main of 2026-12-22: it was 217 on
`claude/reading-long-press`, and 217–254 were taken on main.)

## 256. Android's selection bar can cover the rail's Translate, and the tap goes to Google (2026-12-23, measured on the tablet)

Found by check W's W4 on `claude/reading-long-press` (f9bbcca), in Study, in
DuckDuckGo 5.300.0 on the SM-X130 (Android 16), portrait. A selection across
three paragraphs (`p1:1@42` to `p1:3@47`) is scrolled 400 blocks away and
back, then Translate on the rail is tapped. It failed in 3 runs of 3 with "no
Translate action recorded". In the last run, the one whose records were read:

- the rail's Translate was at x 6–72, y 521–587 in device px;
- the screencap, taken after the tap, shows Android's bar (Translate, Copy,
  Select all, Share) fading out from about x 24, at y 525–595: over the button;
- the page received no `pointerdown` for the tap, only the selection going;
- Google's `ImplicitTranslateSearchEntrypointInternal` was the window in
  front afterwards.

So the tap went to the bar's own Translate, the selected text to Google, and
no card was made. On one word (W1) the bar starts at x 240 and the rail is
clear. Inferred: any selection whose bar reaches the left edge at the height
of a rail button can do it, in Reading mode too since P5, as the rail is the
same there.

W4 passed in portrait in P3's and P4c's runs. What changed is not known: P5
does not move the rail; main has changed the text column's gutters since
(`useLayoutMode.ts`), and Android, Google's app or DuckDuckGo may have
changed the bar. Main itself was not run. The page cannot see the bar or
move it; what is left to it is where the rail stands.

W4 in landscape also failed, 2 runs of 2, before it reached Translate, each
time with an error of the harness's own (a gesture refused outside the page;
"Cannot read properties of null (reading 'end')"). Landscape's W4 was known
to be intermittent, so it says nothing about the bar there.

**The owner's decision (2026-12-23):** fixed in its own change; it does not
hold up P5 (#74).

**The cause** ([#99](https://github.com/khacha329/Torjuman/pull/99)): Android draws its bar just above the first selected
line, 48 px tall and sometimes right to the left edge. Two things put the
rail's Translate under it: the rail was centred on the whole selection,
whatever was above it, and it was placed only when the selection changed, so
after a scroll it stood where the text used to be. W4 scrolls away and back,
and comes back to a slightly different place.

**Fixed on `claude/rail-clear-of-system-bar`** (`ui/reader/railPlace.ts`): the
rail keeps out of the strip above the selection, right across the screen, and
is placed again when a scroll stops. Where the page is too short for the whole
rail to clear the strip (landscape in DuckDuckGo, 391 px), Translate is the
button kept clear, and for a passage it always is. Left, as before the fix:
with one to five words selected the rail is taller (320 px, or 425 for one
word), and in landscape Translate is still in the strip when the selection's
top is about 65 to 110 px down the page, so the bar can cover it if it reaches
the left edge there; other buttons can be covered in more places. When there is
no room above the selection Android puts its bar somewhere else, which has not
been measured.

W4 run again on the tablet on 2026-12-23, on that branch: portrait passes 3 of
3, with Android's bar drawn to x 24 as before. Two earlier runs there failed
because the harness aimed at the rail's place from before the scroll: the page
sent no new `layout` when only the rail moved, and now does
(`app/devHooks.ts`). Landscape W4 still never reaches the rail, so the fix is
not confirmed there: the harness refuses its own gestures, once at the end
handle, which hangs below the 391 px page, and once in the flings, which use
the page's old place after DuckDuckGo has hidden its address bar.

## 257. On one word in landscape, the rail's last button is off the screen (2026-12-23, by running; found by the review of 256's fix)

One word selected offers eight buttons, a rail 425 px tall. DuckDuckGo leaves
391 px of page in landscape on the tablet, so the rail, which starts 12 px down,
runs 46 px past the bottom: "Clear any marks" is out of reach. Measured in
Chromium at 893×391. Older than 256's fix, which leaves it as it was. A rail
that fits (two columns, or fewer buttons for a word) would settle this and what
is left of 256.

## 258. A malformed `%` in a reader address stops the app (2026-12-24, by reading; found by the review of the matn–sharḥ plan's PR 1)

`parseHash` (`app/router.ts`) decodes the book id, and since that PR the block
id, with `decodeURIComponent`, which throws on a broken escape such as `%E0%`.
It runs inside `useRoute`'s snapshot, so the throw reaches the first render.
Only an address edited or cut short by hand can hold one: the app encodes both
ids. Older than the block id for the book id. Opening the Library instead would
settle it.

## 259. A flick just after a Contents jump can be pulled back to the target (2026-12-24, measured on the tablet)

`settleOn` (`ui/reader/blockLayout.ts`) aims a jump to the top of the screen
with TanStack's `scrollToIndex`, which keeps the block as its own target for up
to 5 s (`scrollState`, `reconcileScroll` in virtual-core 3.17.8). If the reader
moves off before that has settled, the next height that changes above scrolls
the page back to the target. The matn–sharḥ plan's PR 1 made `settleOn` stop
its own re-aiming at a drag or wheel, but not the library's, so the comment on
`left` there promises more than it does. Go to page and restoring the saved
place use the same path; only Contents jumps and links to a block were flicked.

Measured with adb flicks 0.05 to 0.9 s after the tap: on that branch 4 of 80
Contents flicks were re-aimed, 1 of the 50 on the production build, three of
them visibly (97 to 545 px back, then the flick carried on). None of 40 flicks
after a link was. `main` before that branch: 1 of 15, re-aimed five times.

Tried once and reverted: `start` jumps through `scrollToOffset`, as centred
jumps go. Read from the library's own state on the tablet, it then held no
block after a flick, where the old build held block 800 after one. But a jump
landed 0.2 to 0.3 px low, where `scrollToIndex` lands 0.7 to 0.8 px high. That
leaves a hairline of the paragraph before it under the header, which check R
takes for the top one: 4 of its 217 checks failed (block 699 for 700, 94 for
95). `settleOn` accepts a landing up to 4 px off, so it does not correct this.
The next try needs a landing that is exact, or just past the header's edge.

## 260. A flick within 0.15 s of tapping a Contents entry can be ignored (2026-12-24, measured on the tablet)

The page lands on the entry and stays there, as if not touched. Measured in
portrait, in Chrome and DuckDuckGo, with adb: up to about 0.15 s after the tap on
the production build, up to about 0.45 s on the dev server, `main` the same.
Nothing scrolls the page back: the finger lands while the page is still busy
closing the drawer and drawing the new place, so the browser probably gives the
swipe to the old picture (inferred, not proven). A finger seldom follows a tap
that fast. Left alone by the owner's decision of 2026-12-24.

## 261. In DuckDuckGo the text can move by a line when the address bar hides (2026-12-24, measured on the tablet)

A flick in the open contents drawer makes DuckDuckGo hide its address bar, so
the page's view grows by 64 CSS px, and the text behind the drawer can move
down by about 55, one line of it. Synthetic book of 1,740 paragraphs:

- Opened at its saved place: moved in 4 of 5 runs in portrait (one flick or
  three) and 1 of 1 in landscape. `main`'s drawer does the same (portrait, 1 of
  1), so the drawer's scroll to the current heading is not the cause.
- Opened by a link in the middle of the book: did not move, 3 of 3.
- Opened by a link at its last page: moved in 3 of 3, by 54 to 73 px. There the page may simply
  have no more to scroll once the view has grown. Not run on `main`.

Chrome kept its bar and nothing moved. The cause was not looked into: a height
above that settles late, or how `useKeepPlace.ts` holds the place, is a guess.

## 262. Reopening a book can move the saved place back a paragraph, again and again (2026-12-24, by running)

Opened at its saved place, a book can stand right (the saved paragraph just
under the header) while the header's ج/ص and heading, the contents drawer and
the saved place all keep the paragraph before it. 900 ms later that one is
saved, so the next opening starts one paragraph higher. Nothing is touched.
Seen first in PR 103's 960×600 picture; PR 103 did not cause it.

Measured in Chromium on the synthetic contents book. `main` (d892604), six
openings in a row at 960×600: 300 became 296 in one run and 298 in another,
848 became 847. The branch of PR 103, the same: 300 became 295. One opening each
from 12 places on `main`, reloaded: 5 and 7 of 12 fell back at 960×600 (device
scale 1 and 1.5), 3 of 12 at 893×391, 1 of 12 at 533×751, 0 of 12 at 600×960.
Opened from the Library: 4, 5, 2, 0 and 0. It varies from run to run. Not
measured on the tablet itself, and links and Contents jumps were not measured.

Why, from a log inside `BlockList` and React: the restore lands, the paragraph
above it shrinks from its estimate, and `topIndex` goes from 847 to 848. React
renders `BlockList` twice before it commits that. The second render finds the
first one's `topIndex` already in the hook, not the committed one, so the effect
that calls `onVisibleBlockChange` counts as unchanged and never runs. Why React
renders twice there was not traced (react-dom 19.2.8; the virtualizer asking for
a render while the list renders is a guess). `ReaderScreen` keeps 847 until the
top paragraph changes again, which a scroll does. The effects beside it, for the middle paragraph
and the range on screen, are written the same way.

To try: report from an effect that runs on every commit and compares with the
last value sent (a ref), and a check in R that opens a book several times.

**Fixed on `claude/saved-place`** (`useReportChange`, `ui/reader/BlockList.tsx`):
the four reports to `ReaderScreen` (the top and middle paragraphs, those wholly
in view, the range on screen) look after every commit and compare with what was
last told. Measured again in Chromium, on the entry's book, 12 places at the
five sizes and scales, from a reload and from the Library: before, places fell
back at 960×600 (both scales, both ways), 893×391 and 533×751, and six openings
in a row took 300 to 295; after, two rounds, none of 240 openings moved, nor
any of 240 in rows of six. `verify:reader` opens the book at 12 places both
ways and six times in a row, then swipes; its landscape run fails on the old
build, not at the same places each run. On the tablet (Chrome, adb, 533×759 and
893×399) neither the old build nor the new one moved a place in 80 openings
each, so the fault was not seen there; a finger's swipe saves the paragraph it
ends at. DuckDuckGo was not measured. The double render is still not traced. A
lead from the review, by reading react-dom: a queued state update that turns
out to change nothing (`setScrollMargin`, `setColumnWidth`) makes React render
the list, then drop the effects and keep the new dependencies.

## 263. On a slow page, a reopened book saves the paragraph above for a second or two (2026-12-25, by running)

Opened at its saved place and not touched, a book first saves the paragraph
before it, then the right one 1 to 2.3 s later. Left in that gap, it reopens one
paragraph higher. Closely related to 262, whose fault left the wrong place for
good; here the last save was right in all 96 openings measured.

Measured in Chromium with the page slowed (CPU throttling), on check R's contents
book, opened from the Library at 12 places in both orientations. Slowed twice: 2
of 24 openings on `main` (7733453), 2 of 24 on PR 109's branch. Three times: 5
and 6 of 24. For example 555: 554 saved, then 555 1.1 s after. PR 109 did not
cause it. Not measured on the tablet.

Why, from the times of the timer and the saves: the restore puts the saved
paragraph under the header, and the ones above it are then measured, which moves
the page while the top paragraph reads as the one before. `useReadingPosition`
saves whatever has been on top for 900 ms. When that measuring takes longer than
900 ms, the paragraph above is saved, and the correction starts the 900 ms again.

To try: save nothing until the restore has settled (`settleOn`,
`ui/reader/blockLayout.ts`) or the reader has scrolled.

Check R looked for the save 1.5 s after the paragraph was on the page. The save
came 0.9 to 1.4 s after it, so on a busy computer the check now and then found
none, or found a late one written over the next place it had seeded (252 of 253,
on `main` too). It now waits, up to 10 s, for the saved place to be the right one,
so it does not catch this entry's passing wrong save.

## 264. In a shared chapter, the verse sheet can ask a model on the visitor's own key (2026-12-25, by reading)

`QuranSheet` offers its Compiled tab wherever Settings → Quran resources turns it
on, a shared chapter included, and `CompileTab` then uses the visitor's own key and
keeps the result in their own app. Off by default, and it takes a press on Compile.
The comment above the sheet's footer ("Only this footer spends a key") is untrue for
the same reason. A shared matn and sharḥ does not offer the tab. To close it here
too, ask `readOnly` where that line now asks `useSharedPair`.

## 265. The ḥadīth sheet shows an uncertain match as identified (2026-12-25, by reading)

Where the text search finds part of a ḥadīth but is not confident of it,
`lookupByText` returns the candidates in `choices`. A card offers them to pick
from; `HadithSheet` ignores them and shows the first one's English as "identified
by its text". The file of a shared matn and sharḥ leaves such an answer out.

## 266. Unlinking a sharḥ writes back the row the page was holding (2026-12-28, by reading; found by the review of sharh-layouts PR 2)

`unlinkSharh` (`retrieval/matnLinking.ts`) stores the link it was given with
`active` off, without reading the row again as `putChoice` does. If another
window answered a note or restored a backup meanwhile, those choices are
overwritten. To fix before the owner's approval of a sharḥ is stored
(`docs/plans/sharh-layouts.md`, PR 4), which would be lost the same way.
**Fixed in that PR 4**: the row is read again, and only turned off.

## 267. A book opened during its import shows no marks on the pages that come later (2026-12-28, by reading; found by the review of masala-cards PR 4)

Opening a book whose import has not finished runs `ensureEntities`, which stamps the
row with the marks of the pages there are. The importer keeps the stamps as it adds
pages, so the later ones show no verses or ḥadīth until the import completes and
looks through the whole book. For good, if it stays paused. `app/masalaQuestions.ts`
sends nothing of such a book; the reader still shows it so.

## 268. A strip of the text shows above the verse sheet's tabs when it is scrolled (2026-12-30, seen in screenshots; attributes PR 2)

`QuranSheet`'s tab bar is `sticky top-0` inside a panel body with 12 px of padding at
its top, so it stops 12 px below the panel's heading and what scrolls past shows in the
gap. Every tab has it; the longer ones show it more. `-top-3` in place of `top-0`
should close it.

## 269. ʿAbd al-Bāqī's Ṣaḥīḥ Muslim (1727): few of its ḥadīth are marked, and under the chapter's number (2027-01-01, attributes PR 4's measurement)

It prints «١٦ - (٢٣٣)», the number within the chapter and then the standard one. The
detection (`shamela/structure.ts`) takes 397 of them for ḥadīth where there are more than
3,000, and keeps the first number, so a marked ḥadīth can carry another's.

## 270. A tap just after a page opens in Reading mode can be lost (2026-12-28 and 2027-01-01, by running `verify:sharh`)

The check reloads a matn in Reading mode and taps a paragraph at once, while the link to
its sharḥ is still being looked for. Three times the sharḥ's note never came, in 15
seconds: twice in some twenty runs on 2026-12-28, and once on 2027-01-01 (600×960, dark,
main at 2c5c187), where the next two runs passed. 120 repeats of the tap alone on
2026-12-28 never showed it. The first two were before the glossary, so it did not bring
this in.

The third was the first with a log of what the page heard: `pointerdown`, `pointerup` and
`click`, all on the right paragraph, about 0.44 s after the page began to load, with no
selection left. So the tap arrived and the app lost it; the check did not miss. Cause not
known. Not tried: whether a second tap then works, and whether a tap for a translation is
lost the same way.
