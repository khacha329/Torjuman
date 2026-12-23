# Lecture mode: tap a paragraph, read its quick translation under it
Status: built, steps 1–9, each reviewed (docs/refactor/DECISIONS.md, "Decided for Lecture mode", has every
choice made for the owner). The feature and its checks are the owner's own request of 2026-12-01 (the spec quoted in
the Goal), which also asked for the work to go ahead and merge to main when green, untagged. Q1–Q4 below were
not put to the owner before starting: each is taken as recommended, recorded in DECISIONS.md as awaiting the
owner's word, and can be reversed in its own change.
Base commit: 238c7cf (main merged)   Branch: claude/lecture-mode

All `file:line` references are at 238c7cf.

## Goal

The owner's words: "a second way to read, for following along live in a
lesson. Tap a paragraph, get a quick translation under it, keep reading.
Study mode stays exactly as it is." The spec (verbatim in the request) has
five parts: a per-book Study / Lecture toggle hidden in share mode; tap to
show / collapse an inline translation with marking and selection handles off
and double-tap still opening the dictionary; translate ahead N (default 2,
0–5) inside the current chapter, never offline or while failing; the card's
pipeline on Gemini Flash-Lite with a failure keeping what was paid for; a
separate quick cache in the work backup with a "Quick" tab and "Keep as card";
and tashkīl behind Experimental features, letter-checked, prose only,
display only.

Done when: T, B, L, S, R, D, P, Q, U are green here (D, P, Q, U re-baselined
with only the additions this plan names), V is green on the owner's PC with the
new sections, the README has a "Lecture mode" section, and the owner has tried
it on the tablet (M) in both orientations.

## Not doing

- No change to Study mode's behaviour, cards, cache keys or `cacheKeyFor`
  (trap 5). The header gains one button; the card panel gains a tab only
  where quick translations exist or Lecture mode is on (Design 8).
- No quick translation, toggle or Quick tab in a shared chapter; quick rows are
  not put in share bundles (`share/bundle.ts`).
- No on-device quick translation; no per-paragraph model choice; no streaming
  text inline (a "Translating…" line only).
- No tashkīl on cards, on verses or on matn. (The Quick tab does offer Delete:
  Q2, run as recommended.)
- No new dependency, no forced `tool_choice` (Gemini only), no new proxy route.

## Current state

**The card pipeline.** `useTranslator.translate` (`ui/reader/useTranslator.ts:449-718`):
provider and model from the profile or an override, parked on-device rerouted
(`runnableProvider`, :464); key check (:482-491); `cacheKeyFor` over the anchor,
profile id and version, glossary hash, provider, model (:493-500;
`translation/prompt.ts:172-196`); cache read `getCardByCacheKey`, which serves
only complete, non-partial cards, newest first (:502-512;
`platform/storage/idbWork.ts:69-104`); the passage and known scripture
(`passageFor`, `translationSteps.ts:128-146`); a loading card
(`loadingCard`, :219-268). Cloud path: `translateWithFallback`
(`translation/providers/fallback.ts:116-198`) walks `fallbackChain` (:64-84) —
the profile's model, the other Gemini models, then Claude Haiku 5.5 when
`settings.crossProviderFallback` is on and the key is there; then
`enrichSegments` (`retrieval/enrich.ts:491`) replaces each verse and ḥadīth
segment with verified text or `QURAN_UNAVAILABLE` / `HADITH_UNAVAILABLE`
(:119, :133), marking model English woven into prose as the model's
(`quranInProseNote`, :472; FOUND_ISSUES 133); coverage (:619); verified
excerpts `withHadithExcerpts` (:629-645); the glossary pass `withGlossaryPass`
(:650-676; `translationSteps.ts:282`); `putCard`, `upsert`, `dropSuperseded`
(:420-447), stats. A failure becomes `failedCard` (:689-712;
`translationSteps.ts:300-344`), which keeps the raw reply, usage, cost and the
answering model, stored and shown with Retry (`TranslationCardView.tsx:196`,
`ErrorPanel` :491-582).

**segmentSelection runs only on device.** `translation/offline/segmentSelection.ts:95`
is called from `runOffline` (`useTranslator.ts:331`) alone; the cloud path
sends the whole passage and cuts scripture *after* the answer, in
`enrichSegments` (README "The invariant", :567-591, and "Takhrīj comes from a
table", :1413-1425). The spec's "segmentSelection cuts scripture before
translation" describes the on-device path; see Decision D1 and Q1.

**Profiles and models.** A profile pins provider and model
(`types/translation.ts:63-73`); the seeded one is Gemini on
`GEMINI_DEFAULT_MODEL` = `GEMINI_3_5_FLASH_LITE` ("Flash Lite 3.5 —
recommended", `translation/models.ts:201,226-238`; `profiles.ts:66-77`).
"Retranslate with…" already runs a profile's prompt on another provider and
model (`TranslateRequest.providerId/model`, `useTranslator.ts:60-62`).

**Storage.** `DB_VERSION = 13` with its history (`idbSchema.ts:43-69`); the
one `STORES` table (:177-321) that both branches of `upgradeDatabase`
(:395-429) read — the spec's "both upgrade paths of IdbStorageAdapter" are this
table since Phase 4; a new store is one `onUpgrade: 'if-missing'` entry
(:419). `cards` is keyed by id with non-unique `byCacheKey` (:233-241).
Per-book stores: `perBook: true`, the `SameUnion` list (:352-365), and
`BOOK_WORK_STORES` in `idbLibrary.ts:102-115` (kept on a replacement). Backup:
`WORK_STORES` (`idbBackup.ts:22-46`, append last), `WorkBundle`
(`StorageAdapter.ts:51-112`, optional field), `COUNTED`
(`library/workBackup.ts:65-73`). The share adapter answers cards with empty
lists and ignored writes (`share/ShareStorageAdapter.ts:250-268`). The
whole-tablet transfer copies every store raw (`idbTransfer.ts:24`). Check D:
`TODAY`, `V13`, `OLD_DATABASES`, scenarios and `EXPECTED_BOOK_STORES`
(`scripts/verify-storage.mjs:158-212, 332-380, 576-578`). The v13 store's
commit c2eb9fc is the template.

**Per-book reader state.** `ReadingPosition` is `{bookId, blockOrder,
updatedAt}` (`types/persistence.ts:13-17`), overwritten whole on scroll. Device
facts live in localStorage with the `shamela-reader.` prefix and travel in a
tablet transfer (`SettingsScreen.tsx:55-80`, `deviceTransfer.ts:30`).

**The reader.** `BlockList`'s `handleBlockPointer` (`BlockList.tsx:195-215`)
answers a click on an entity when no selection is left; rows get stable
handlers (:363-377). The virtualizer measures each row's real height
(`measureElement`, :275) and estimates unmeasured ones from `TYPE_CHROME`
(`blockLayout.ts:36-44`), which describes the `<p>`'s margins only. The row is
`BlockRow` (`BlockRow.tsx:70-152`): margin target (`MarginTarget`, :163-259),
then the `<p data-block-id>` with `content-visibility: auto` (:116-149).
Selection is opt-in CSS on `[data-block-id]` and its entities
(`index.css:125-171`). Double-tap is a `dblclick` listener that reads the
native word selection (`ReaderScreen.tsx:401-435`). Marking is
`onMarginTap`/`onMarginHold`, undefined in share mode (:729-733). The rail is
in `ReaderSheets.tsx:125`. The current chapter is `Block.tocNodeId`
(`types/book.ts:152`; `sectionNodeId`, `ReaderScreen.tsx:177`). `useReadOnly`
(`app/readOnly.ts:33-44`). Online state: `useOnline`, `isOnlineNow`,
`reportNetworkFailure/Success` (`app/useOnline.ts:65-86`).

**The panel.** Tabs are the three `PanelScope`s, persisted
(`CardPanel.tsx:107-116, 296-317`); `ReaderCardPanel.tsx:19-98` wires it.

**Settings.** `AppSettings` (`types/settings.ts:14-91`) — its
`experimentalFeatures` comment already says lecture-mode tashkīl will sit
behind it (:77-90; README :543; `ExperimentalSection.tsx:12-20`, with
`ExperimentalOnly` :53-57). Defaults merge over stored settings
(`AppContext.tsx:31-55, 140`). Reading section: `ReadingSection.tsx`.

**Arabic.** `DIACRITICS` (U+0610–061A, 064B–065F, 0670, 06D6–06ED, 08D3–08FF)
and `TATWEEL` (`lib/arabic.ts:23-33`); `normalize` also folds alif, yāʾ,
tāʾ marbūṭa and hamza seats (:59-70), so it is wrong for the letter check.
Block types `quran` and `hadith_matn` (`types/book.ts:103-110`); entities
`quran | hadith | narrator | person` with per-block ranges
(`types/entities.ts:46, 59-64`). Gemini's one POST: `geminiModelUrl`,
`postGemini`, `geminiHttpError` (`translation/gemini.ts:17-66`), used by
QUL compile for a non-streamed `generateContent` (`qul/compile.ts:196`).

**Layers.** `node scripts/check-layers.mjs`: 222 files, 137 edges, no cycle,
all 11 rules hold. Every import this plan adds is an edge that exists
(`ui/reader` → `app`, `translation`, `translation/providers`, `retrieval`,
`lib`, `services`; `translation` → `lib`; `ui/settings` → `app`). No rule is
touched and no new directory appears (trap 1's workflow list unchanged).

## Design

1. **One cloud translation function, two destinations.** Step 1 moves
   `translate`'s cloud body (`useTranslator.ts:556-676`: fallback → network
   report → scope → enrichment → coverage → excerpts → glossary pass → the
   finished card) verbatim into `translateOnCloud(deps)` in a new
   `ui/reader/cloudTranslation.ts`. It returns `{finished, outcome,
   excerptRequests}` and reports the provider's answer through
   `onAnswered(outcome)` so `translate` keeps its `answered` and its `catch`
   unchanged. `translate` and the new `useQuickTranslations` both call it; the
   quick one differs only in `providerId: 'gemini'`, `model:
   QUICK_TRANSLATION_MODEL` and the store it reads and writes. Rejected:
   a `destination` flag on `translate` — it would put a second card list,
   second dedupe rule and the ahead queue into a 270-line callback.
2. **A quick translation is a `TranslationCard` row in its own store.**
   `QuickTranslation = TranslationCard & { vowelling?: Vowelling }` in
   `types/cards.ts`; store `quickTranslations` (id; `byBook`, `byCacheKey`),
   `perBook`, DB 14. The key is `cacheKeyFor` unchanged, with the active
   profile's id, version and prompt and the overridden provider and model —
   exactly how "Retranslate with…" keys a card. So a kept card (Design 9) is
   a normal card, not stale under `isStale`. Rejected: a seeded "Lecture"
   profile — a new profile id, editor entry and migration for one model choice.
3. **Anchor** is the batch's per-block anchor (`useBatchTranslate.ts:96-104`):
   offset 0 to `block.text.length`, `sourceText = block.text`.
4. **Reading mode per book in localStorage**, `shamela-reader.reading-mode.<bookId>`
   = `lecture` (absent = study), read and written by `ui/reader/readingMode.ts`
   behind a small storage interface so V can test it. Forced to Study when
   `useReadOnly()`.
5. **Lecture gestures.** A class `reader-lecture` on the reading surface turns
   `user-select` off for blocks and their entities (`index.css`, after
   :171), so no selection and no handles can start; `onMarginTap/Hold` are
   passed undefined (marks still render), and the rail is not rendered. A
   paragraph tap (`onParagraphTap`: not on an entity, not on a card marker)
   toggles its inline translation after `LECTURE_TAP_DELAY_MS = 300`; a second
   click on the same block within it cancels the toggle, so a double-tap never
   toggles. Entity taps still open their sheets, through the same wait in
   Lecture (as built: without it a double-tap on a verse opened its sheet
   twice under the dictionary, the step 4 review). Double-tap in Lecture finds
   the word under the point with `wordAtPoint(blocks, x, y)` in `selection.ts`:
   as built, a walk of the block's text nodes measuring character ranges'
   rects only — no `caretRangeFromPoint`, whose answer under `user-select:
   none` was not measured — taking the character within the point's width and
   half a line of it whose box is vertically nearest (the gap between lines,
   overlapping tall-font boxes; the step 4 review); then `lookUpWord` as
   today.
6. **Inline view under the paragraph.** `QuickTranslationView.tsx` renders
   inside `BlockRow`'s row div, after the `<p>` and outside it (so its text is
   never part of a block offset), without `content-visibility`. It uses
   `SegmentView` and `ErrorPanel`, exported unchanged from
   `TranslationCardView.tsx` (:1126, :491). Expanded state is in memory only;
   after a reload every paragraph is collapsed, so `TYPE_CHROME` estimates stay
   exact and the virtualizer only ever re-measures a mounted, tapped row.
7. **Translate ahead.** Pure `aheadBlocks(blocks, fromId, n, cached)` in
   `ui/reader/translateAhead.ts`: n clamped 0–5; the following blocks with the
   same `tocNodeId` (where it is null, up to the next `chapter_title`),
   skipping empty and divider blocks and those already cached. Run by the
   quick hook after each tap's translation finishes, one request at a time; a
   new tap drops the queue (not the request in flight). Nothing ahead when
   `isOnlineNow()` is false, or after any quick failure until the next quick
   success. Ahead requests count in the session line and hold `beginActivity`.
8. **Quick tab.** A fourth button after Visible / Section / All, not a
   `PanelScope` (nothing persisted, Study's scope untouched). Shown only when
   the book has quick rows or Lecture is on, never in share mode. Lists the
   book's rows in position order: Arabic opening, English, status, stale
   (`translator.isStale`), "Keep as card" or "Kept".
9. **Keep as card** copies the row to `cards` with a new id, `collapsed:
   false` and no `vowelling`, through a new `translator.keep(card)` (put +
   upsert). The quick row stays (the inline view and its cache keep working).
10. **Cache lookup** for a quick translation: the quick store's
    `getQuickTranslationByCacheKey` (the same complete-and-newest rule,
    generalised over the store), then `cards` by the same key — a card of the
    same paragraph, profile and model is shown for free and never copied.
11. **Tashkīl** (`translation/tashkil.ts`). Eligible only when Experimental
    features and Settings → Reading → "Machine vowelling" are on, and the block
    type is neither `quran` nor `hadith_matn`. The paragraph is cut at its
    `quran` and `hadith` entity ranges (names do not cut); only the prose pieces
    are sent, as a JSON array, in one `generateContent` call through
    `gemini.ts` (`TASHKIL_MODEL`, `tashkilMaxOutputTokens` in `models.ts`, no
    fallback chain). The reassembled paragraph — vowelled prose pieces,
    original scripture pieces — is accepted only if `withoutHarakat(result) ===
    withoutHarakat(block.text)`, where `withoutHarakat` (new, `lib/arabic.ts`)
    is NFC, then the `DIACRITICS` class removed, then runs of whitespace made
    one space; tatweel, hamza forms, alif variants and tāʾ marbūṭa are compared
    as written. Accepted: stored as `vowelling {text, model, createdAt}` on the
    quick row and re-checked against the block's text before display, shown
    above the English under the label "machine vowelling". Rejected or failed:
    nothing stored, plain text shown with the reason. `Block.text` is never
    written.

Decisions taken (to record in DECISIONS.md, "Decided for lecture mode"):

| # | Taken | Alternative |
| --- | --- | --- |
| D1 | Quick translations run the card's **cloud** pipeline as it is: scripture is cut after the answer by `enrichSegments` (verified text or "unavailable"; model wording woven in prose kept and marked, FOUND_ISSUES 133). | Pre-cut with `segmentSelection` and send only prose: a pipeline no card uses, losing the context the cloud prompt relies on, built on the parked on-device path with open FOUND_ISSUES 86, 87, 90, 117. See Q1. |
| D2 | Own store, `TranslationCard` shape, `cacheKeyFor` unchanged, active profile with provider/model overridden. | A seeded Lecture profile; a `kind` inside `cards`. |
| D3 | Mode per book in localStorage (device fact, travels in a tablet transfer, not in the work backup). | A field on the `positions` row: in the backup, but every scroll write would have to merge it. |
| D4 | Inline expanded state in memory only. | Persisted per row: reload would leave unmeasured tall rows and jumps off target (trap 7). |
| D5 | 300 ms single-tap delay so a double-tap never toggles; entity taps keep their sheets. *Changed 2026-12-05 by selection step P5: in Reading mode an entity tap is the paragraph's, its sheet opens from a chip (DECISIONS).* | `event.detail` (tap count unreliable in WebViews). |
| D6 | Selection off by CSS; dictionary by `wordAtPoint`. *Reversed 2026-12-05 by selection step P5: Reading mode's text selects; `wordAtPoint` is every double-tap's fallback (DECISIONS).* | Keep selection, clear it on `selectionchange`: handles would flash. |
| D7 | Ahead anchored on the last tapped paragraph, sequential, chapter by `tocNodeId`. | Follow the scroll position: scrolling back to look would spend requests. |
| D8 | Quick lookup falls through to a matching card. | Quick store only. |
| D9 | Keep as card copies; the quick row stays. | Move (delete the quick row). |
| D10 | Quick tab is a fourth button, not a `PanelScope`; hidden where unused. | A persisted scope value. |
| D11 | Quick requests count in the session line (`translator.countRequest`). | Their own line. |
| D12 | Tashkīl all-or-nothing per paragraph; stored only when accepted, on the quick row. | Per-piece acceptance; a store of its own (another schema change). |
| D13 | `translateAhead` (0–5, default 2) and `machineVowelling` (inside `ExperimentalOnly`) in Settings → Reading; a line in the Experimental list. | A Lecture section of its own. |
| D14 | DB 14; quick rows per book, kept on a book replacement, deleted with the book, in the work backup (last field) and the tablet transfer, not in share bundles; not counted in "Restored N card(s)". | Not backed up (the spec asks for it). |
| D15 | No Gemini key: the notice says Lecture mode translates on Gemini; nothing falls to the profile's provider. | Use the profile's provider. |

## Steps

| # | Step | Files | Checks | Risk |
| --- | --- | --- | --- | --- |
| 1 | Extract `translateOnCloud` (structure only) | `ui/reader/cloudTranslation.ts` (new), `useTranslator.ts` | T B L P Q X | side-effect order |
| 2 | Store `quickTranslations`, DB 14 | `types/cards.ts`, `idbSchema.ts`, `idbWork.ts`, `IdbStorageAdapter.ts`, `StorageAdapter.ts`, `ShareStorageAdapter.ts`, `idbLibrary.ts`, `idbBackup.ts`, `workBackup.ts`, `verify-storage.mjs`, `verify-storage-harness.ts`, `phase4/storage.json` | T B L D P X | upgrade, transfer |
| 3 | Settings: translate ahead, machine vowelling | `types/settings.ts`, `AppContext.tsx`, `ReadingSection.tsx`, `ExperimentalSection.tsx`, `markup.sha256` | T B U X | settings captures |
| 4 | Study / Lecture toggle and Lecture gestures | `readingMode.ts`, `ReaderHeader.tsx`, `ReaderScreen.tsx`, `BlockList.tsx`, `ReaderSheets.tsx`, `selection.ts`, `index.css`, `verify-parsers.ts`, `verify-reader-scroll.mjs`, `markup.sha256` | T B L S R U V X | double-tap, handles |
| 5 | Quick translation on tap, inline | `models.ts`, `useQuickTranslations.ts`, `QuickTranslationView.tsx`, `BlockRow.tsx`, `BlockList.tsx`, `ReaderScreen.tsx`, `TranslationCardView.tsx` (exports), `useTranslator.ts` (`countRequest`), `verify-translate.mjs`, `phase5/translate.json`, `verify-reader-scroll.mjs`, `verify-markup.mjs`, `verify-parsers.ts` | T B L S R P Q U V X | row height, cost |
| 6 | Translate ahead | `translateAhead.ts`, `useQuickTranslations.ts`, P, V | T B L P V X | runaway requests |
| 7 | Quick tab and Keep as card | `CardPanel.tsx`, `QuickList.tsx`, `ReaderCardPanel.tsx`, `useTranslator.ts` (`keep`), `translationSteps.ts` (`cardFromQuick`), P, U, V | T B L P U V X | duplicate cards |
| 8 | Tashkīl | `lib/arabic.ts`, `translation/tashkil.ts`, `models.ts`, `useQuickTranslations.ts`, `QuickTranslationView.tsx`, `verify-requests.ts`, `phase3/requests.json`, P, U, V | T B L P Q U V X | letter check |
| 9 | README, DECISIONS, comments | `README.md`, `docs/refactor/DECISIONS.md` | T X | — |

## Per step

**1 — extraction.** Move `useTranslator.ts:556-676` into
`translateOnCloud({ anchor, standalone, card, blocks, entities, bookId,
activeProfile, glossary, useProviderId, useModel, apiKey, crossProvider,
quran: {translationId, translationName}, http, storage, replacesSegments,
before, after, selected, known, onChunk, onAnswered })`, comments verbatim.
`translate` keeps the key check, cache, loading card, `put`/`upsert`/
`dropSuperseded`, stats (in the same order: put → upsert → drop → card stats →
excerpt stats) and its `catch`. Callers: `translate` only. Checks: T, B (main
chunk ±2 KB), L (no new edge, no file cycle: the new file imports
`translationSteps`, never `useTranslator`), P and Q identical to their records.
Gap: none beyond the reviewer reading the move as verbatim.

**2 — the store (delegate to `torjuman-storage`).** Per trap 6:
`Schema.quickTranslations {key: string; value: QuickTranslation; indexes:
{byBook; byCacheKey}}`; `TABLE` entry after `hadithConfirmations`, `onUpgrade:
'if-missing'`, `perBook: true`; the `SameUnion` list (twelve); history line
"14 adds quickTranslations…"; `DB_VERSION = 14`. `idbWork.ts`: put, list by
book, `getQuickTranslationByCacheKey` (the `getCardByCacheKey` walk gains a
store parameter, default `'cards'`, so the rule is one function), delete;
`IdbStorageAdapter` delegates; `StorageAdapter` methods; share adapter `[]`,
`undefined`, `ignored`. `BOOK_WORK_STORES` gains it; `WORK_STORES` last;
`WorkBundle.quickTranslations?` with a comment; `COUNTED` line "quick
translation(s)". Check D: `TODAY` row, `V14`, `v13` = without V14, `v14` =
TODAY, `upgrade-v13` and `reopen-v14` in both scenario lists, every older
entry also without V14, `EXPECTED_BOOK_STORES` (after
`hadithConfirmations`), a `quick-translations` method family, a quick row in
the backup seed and an `import-without-quickTranslations` phase; then
`--write` and read the diff: only the new store, the new rows and scenarios,
version 14. P identical (it dumps `cards` only). Gap: the tablet transfer now
refuses a v13 file (by design); the owner must update both tablets together.

**3 — settings.** `translateAhead: number` (comment: 0–5, clamped where read)
and `machineVowelling: boolean`; defaults 2 and false; Reading gets a range
input "Translate ahead in Lecture mode — N paragraphs" and, under
`ExperimentalOnly`, a checkbox "Machine vowelling in Lecture mode"; the
Experimental list gains its line and its header comment loses "is to". U:
re-record the Settings captures that show Reading and Experimental, read their
HTML diffs. Gap: none.

**4 — the toggle and gestures (delegate to `torjuman-reader`).** Header
segmented "Study | Lecture" (`aria-pressed`), `{!readOnly && …}`. Lecture:
`reader-lecture` class, margin handlers undefined, rail not rendered,
`onBlockTap` from `handleBlockPointer` when no entity was hit (no-op until step
5), dblclick branch through `wordAtPoint`. V section "Reading mode per book":
default study, set/read per book, two books independent, junk value is study.
R scenarios: toggle survives a reload per book and not across books; in
Lecture a long press leaves no selection and no rail; the margin is not a
control; double-tap opens the dictionary; Study's 55 unchanged. U: every
reader capture's header changes — re-record, read that only the header lines
differ; S 30/30. Gap: native handles and DuckDuckGo's double-tap are tablet
only (M).

**5 — quick translation (delegate to `torjuman-llm`, then `torjuman-reader`).**
`models.ts`: `QUICK_TRANSLATION_PROVIDER = 'gemini'`,
`QUICK_TRANSLATION_MODEL = GEMINI_DEFAULT_MODEL` with a comment. Hook: key →
notice (D15); key; quick store then cards (D8); loading row in memory;
`translateOnCloud`; put; drop earlier failed quick rows of the same passage
with nothing paid on them (the `dropSuperseded` rule); failure →
`failedCard`, stored; Retry = force with `replaces`. Inline: "Translating…",
segments, `ErrorPanel` with raw reply, reason and Retry. P group "lecture"
(new scenarios only, Lecture set through localStorage, `translateAhead` 0):
tap → one held Flash-Lite request, the inline translation, the quick row,
no `cards` row; tap again collapses; tap again opens with no request;
**scripture**: the verse-and-matn block answered with canned English under the
verse and the ḥadīth → the inline shows the muṣḥaf's verse / the unavailable
note, never the canned English; HTTP 400 and a truncated reply → raw text,
reason, Retry; Retry answered → complete; no key → notice, no request; a
503×3 → Flash 3.8 answers, the note shown. P's `screen()` gets a
`quick` field read only by these scenarios, so every old record is
byte-identical. R: an expanded paragraph is re-measured and a jump to a block
below it lands on target. U: `reader-lecture` (one inline open) at 960×600
and 600×960. V: the quick key equals `cacheKeyFor` with gemini and
`GEMINI_DEFAULT_MODEL`. Q identical (no new call site). Gap: the tap delay's
feel (M).

**6 — translate ahead.** V section "Translate ahead limits": n clamped (−1→0,
9→5), stops at the chapter's end (`tocNodeId`, and `chapter_title` where
null), skips cached, empty and divider blocks, none when offline or failing. P:
`translateAhead` 2, tap block k → requests for k, k+1, k+2 in order, none
more; at the chapter's last block none; offline (`context.setOffline`) none;
after a 400 none until a tap succeeds; 0 none. Gap: real rate limits on a free
key (M).

**7 — Quick tab and Keep as card.** V: `cardFromQuick` (new id, collapsed
false, no `vowelling`, everything else equal). P: Quick tab lists the rows;
Keep as card → one `cards` row equal but for those fields, "Kept" shown; with a
Flash-Lite profile the same paragraph selected in Study is served from the
cache, no request. U: `reader-quick-tab` at both sizes. Study captures without
quick rows show no tab (unchanged).

**8 — tashkīl (delegate to `torjuman-llm`).** V section "Tashkīl letter
check": accept (harakāt added only); reject (a letter changed, an alif
hamza added or dropped, tatweel added, a word dropped); NFC-equivalent input
accepted; skip-scripture (a `quran` or `hadith_matn` block asks nothing; a verse
entity inside a sharḥ block is not in the pieces sent and is unchanged in the
result). Q: the tashkīl request (URL, headers, body), a 429 and a 400 mapped,
re-recorded with additions only. P: accept → "machine vowelling" text shown,
`vowelling` on the row; reject → plain text and the reason, nothing stored; a
verse block → no tashkīl request; Experimental off → none. U: `reader-lecture-vowelled`.

**9 — docs.** README "Lecture mode" (after "Selection actions"): the gestures,
the pipeline (D1), the quick store and v14, translate ahead, tashkīl and its
check; the card panel section names the Quick tab; README :543 and the
`experimentalFeatures` comment say tashkīl is there now; DECISIONS gets
D1–D15 and the owner's answers. PR: screenshots from U's synthetic book only
(trap 3).

## Checks

Every step: T, B, L (`-- --check`), X before the next step. D, P, Q, U are
compared with their records; where a step re-records, the commit message lists
which scenarios changed and why, as c2eb9fc did. R and S after steps 4–5. V
(`npm run verify`) fails here on the missing `fixtures/`; the owner runs it
after steps 4–8 (this plan's V sections are pure, but V stops before them).
U's PNG lines cannot pass on the owner's PC (DECISIONS, "Questions from fix
batch 2"); they are written here in the container. M (owner, `npm run stage`
on the tablet, Chrome and DuckDuckGo, both orientations): tap, double-tap,
long press shows no handles, the inline view while scrolling, the portrait
sheet's Quick tab, translate ahead on a free key, vowelling on a real sharḥ.

## Risks

- R1 Step 1 reorders an await or a state update → P and Q byte-identical.
- R2 v14: a tablet transfer between v13 and v14 is refused; an upgrade loses
  nothing → D's `upgrade-v13` with rows; README and PR tell the owner to update
  both tablets.
- R3 An inline view shifts the page or a jump lands off target (trap 7) → R
  scenario; expanded state never persisted.
- R4 `user-select: none` stops `dblclick` or `caretRangeFromPoint` on Android →
  R in Chromium, the rect-walk fallback, M on both browsers.
- R5 Ahead spends more than asked (a fallback to Flash 3.8 or Haiku is paid) →
  P counts requests exactly; n ≤ 5; pause on failure; see Q3.
- R6 Many tashkīl rejections (the model touches punctuation or spacing) →
  the reason is shown; whitespace runs are collapsed; the owner reports the
  rate (M) before anything is loosened.
- R7 A stale quick row (glossary changed) served → the key changes with the
  glossary, as for cards; the Quick tab marks stale rows.
- R8 Keep as card twice → two cards under one key; `getCardByCacheKey` serves
  the newest (FOUND_ISSUES 65); "Kept" hides the button.
- R9 An API key in a quick row, log or backup → keys only through `secrets`;
  P and D's fake-key assertions cover the new rows.

## Questions

- Q1 The spec says "segmentSelection cuts scripture before translation"; on the
  cloud path a card is cut after the answer (Current state). Same pipeline as
  a card, including the marked model wording of a verse woven into prose
  (FOUND_ISSUES 133)? *Recommended*: yes, D1 — a quick translation is then
  exactly a card's rule on a cheaper model.
- Q2 Should the Quick tab offer Delete (same rule as a card: a row with paid
  raw output is kept until deleted by hand)? *Recommended*: yes, in step 7.
- Q3 Should background (ahead) requests be allowed to fall back to paid
  models, or stop at the Gemini chain? *Recommended*: same chain as a tap, as
  the spec says; the session line shows any cost.
- Q4 Tashkīl on a paragraph that already has some harakāt: accept a result
  that changes the author's own marks? *Recommended*: no — also require every
  existing mark to be kept; one more V case.

## Owner's answers

None yet. Until the owner answers, Q1–Q4 run as recommended (see the Status line).

