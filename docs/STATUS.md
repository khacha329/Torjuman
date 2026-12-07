# Status

**Updated 2026-12-07** · Live: **[v0.6.36](#releases)** · Next tag (v0.6.37): ḥadīth found mid-text (tester bundle 3b–3d) and the tester guide · Open found issues: **61** (+5 parked; `npm run docs:map -- --issues`)

Where every feature stands. A PR that adds, changes, finishes or parks a
feature moves its row here (CLAUDE.md, Working pattern); a sync PR (three
times a day, or on request) catches what a session missed ([the job](status-sync.md)). How the app is built: [ARCHITECTURE.md](ARCHITECTURE.md).
Records: [DECISIONS](refactor/DECISIONS.md) ·
[FOUND_ISSUES](refactor/FOUND_ISSUES.md) · [plans](plans/).

Sections: [In progress](#in-progress) · [Merged, next release](#merged-next-release) ·
[Waiting on the owner](#waiting-on-the-owner) · [Live](#live) ·
[Planned](#planned) · [Ideas](#ideas) · [Parked](#parked) · [Releases](#releases)

## In progress

| Feature | Area | Release / branch | Next step |
| --- | --- | --- | --- |
| Stronger selection; long-press selects in Reading mode (log, adb/DuckDuckGo harness, controller, restore, Grow, quote anchors) | Reading | [#66](https://github.com/khacha329/Torjuman/pull/66), `claude/selection-states` (P4c; plan `docs/plans/selection.md`, approved 2026-12-03) | P1 ([#54](https://github.com/khacha329/Torjuman/pull/54)) and P2 ([#56](https://github.com/khacha329/Torjuman/pull/56)) live in v0.6.35. P3 ([#63](https://github.com/khacha329/Torjuman/pull/63)): check W, the device harness; S and R in WebKit report only (S 149/171, R's Reading-mode scenarios 19/21); nothing in the app's behaviour changes outside the selection log. P4a and P4b ([#65](https://github.com/khacha329/Torjuman/pull/65)), structure only: `useSelectionController`, and `actionsFor` apart from the rail. P4c on `claude/selection-states`: the states idle / selecting / settled / acting, the rail only when settled, and a tap decided at pointerdown, so a tap that clears a selection opens nothing (H2). W on the owner's tablet, 2026-12-04: the full run 13 pass, 3 fail (W8's injected double-tap in both orientations, W4 landscape), 8 baseline: P3's counts, with W4 landscape failing where W3 did; W6's new name tap passes in both; then, with the lost-pointer fix, W1, W4, W5 and W6 all pass in both, W1 and W5 now asserting the rail is drawn (a selecting long-press ends with pointercancel). Next: the owner's ruling on what W must show (Q18), the M-PC check by finger, W8 by finger and the S Pen (H7); then P5 |
| Tester bundle: tester books in the catalog, ḥadīth found mid-text, a tester guide; the starter pack parked | Library, Ḥadīth | Plan `docs/plans/tester-bundle.md` (approved 2026-12-03). Merged: step 0 (FOUND_ISSUES 186) in [#58](https://github.com/khacha329/Torjuman/pull/58), 1a (the "Tester books" group) in [#60](https://github.com/khacha329/Torjuman/pull/60), 3a (the inline ḥadīth detector) in [#64](https://github.com/khacha329/Torjuman/pull/64). 3b–3d (tuned, wired into detection and Re-detect, the sheet kept local) in [#69](https://github.com/khacha329/Torjuman/pull/69). Step 4, the tester guide and the baseline checklist, in [#71](https://github.com/khacha329/Torjuman/pull/71). 1b in [#61](https://github.com/khacha329/Torjuman/pull/61). **Parked** on the owner's word, 2026-12-04: 2a–2c, the starter pack ([#62](https://github.com/khacha329/Torjuman/pull/62), draft), and the staging proxy's dev origins it needed ([#68](https://github.com/khacha329/Torjuman/pull/68), draft; DECISIONS, "Tester bundle: the starter pack parked") | 3b–3d: ḥadīth quoted mid-text are marked once a ḥadīth collection is imported; precision 0.97–1.00 per tester book on Claude's labels (Q23's floor is 0.95), recall low, 12 of 73 sampled quotations (README, "Ḥadīth quoted mid-text"); the tablet run is the owner's. 1b waits on the owner's tablet run. Testers get a "tester baseline" through the whole-tablet transfer instead of a pack: `docs/TESTER_GUIDE.md` is written around it, and `docs/TESTER_BASELINE.md` is the owner's checklist for building it on the live app once v0.6.37 is deployed. The starter pack is built and its gates passed, but neither its tablet run nor its PC run was done; it resumes only if testers need packs across DB versions or merged into an existing install |
| UI feedback: Arabic set to the right again, a wider text column with a Text width choice, Go to page in Search, drag to reorder in the Library | Reading, Library | Plan `docs/plans/ui-feedback.md` (approved 2026-12-05: Q1 A, the rest as recommended); step 0 merged in [#70](https://github.com/khacha329/Torjuman/pull/70); step 1 in [#73](https://github.com/khacha329/Torjuman/pull/73); step 2a (gutters 48/64, the panel at most 40%) and 2b (Settings → Reading → Text width: Narrow, Medium by default, Full; README "The text column") in [#75](https://github.com/khacha329/Torjuman/pull/75); step 4 (Library drag) in [#72](https://github.com/khacha329/Torjuman/pull/72); step 3a (`readPageQuery`, `foldDigits`), 3b ("Go to ج… ص…" rows in Search, Enter, "No page …"; FOUND_ISSUES 217 fixed, 218 filed), 3c (the header's ج/ص boxes and Go removed, the ج/ص chip opens Search; README "Search finds pages too") and 3d (Search takes the card panel's place beside the text, a drawer in portrait and with the cards hidden; FOUND_ISSUES 210 fixed, 219 filed) in [#76](https://github.com/khacha329/Torjuman/pull/76) | Steps 1–4 merged; the "after" screenshots in `docs/plans/ui-feedback/after/`. Next: U's PNG lines once in the container (step 5). The owner's tablet check after each: each PR's body has its list |
| Dark mode: Settings → Display → Theme (System / Light / Dark; System by default), applied before the first paint; every colour a token with a light and a dark value; contrast check C | Display | Live in v0.6.36 with a Light default ([#67](https://github.com/khacha329/Torjuman/pull/67), plan `docs/plans/dark-mode.md`); `claude/theme-system-default` moves the default to System (the owner, 2026-12-07) | The default to System: `DEFAULT_THEME` and the pre-paint script's copy, shares following the visitor's system again (D6), U's and R's default checks reading the constant (DECISIONS, "The default theme moves to System"). Next: the PR; U's PNG lines in the container (Q13), which this change moves again for unseeded pages and shares in the dark profiles; the owner's look at a device that never chose, light and dark |
| Reference works: biographies that find the person and open on the entry, sharḥ that finds its unit of commentary, a Companion profile of verbatim sentences | Reader | Step 0 [#78](https://github.com/khacha329/Torjuman/pull/78), `claude/reference-audit`; step 1 [#79](https://github.com/khacha329/Torjuman/pull/79); step 2 [#80](https://github.com/khacha329/Torjuman/pull/80); step 4 [#81](https://github.com/khacha329/Torjuman/pull/81); step 3 [#82](https://github.com/khacha329/Torjuman/pull/82); step 8 [#83](https://github.com/khacha329/Torjuman/pull/83); step 5 [#84](https://github.com/khacha329/Torjuman/pull/84) (plan `docs/plans/reference-works.md`, approved 2026-12-05; Q1 open, Q2 skipped) | Step 0 in [#78](https://github.com/khacha329/Torjuman/pull/78), step 1 (turath keys by shape) in [#79](https://github.com/khacha329/Torjuman/pull/79), both merged; step 2, contents to any depth (193 and 221 fixed), in [#80](https://github.com/khacha329/Torjuman/pull/80), merged (tablet check M passed for the count and Cancel; timing to redo on good wifi; the answer on 230 open); step 4, a refused name index shown with its reason in Settings → Reference works and named in the biography sheet (226 half fixed), in [#81](https://github.com/khacha329/Torjuman/pull/81), merged (the owner's tablet look at Siyar's and al-Iṣāba's rows put off); step 3, Re-read contents on the Library's book menu and each Reference works row (a turath.io button beside it for a Shamela book), ids mapped by title path and page, refused with nothing written when a block's section would go (233 parked), in [#82](https://github.com/khacha329/Torjuman/pull/82), merged; live on the PC through the dev proxy: a Siyar with no contents re-read 0 → 6,162 lines and a 5,889-entry name index, read again all 6,162 kept identical, refused for a block on a section Shamela does not list; on the owner's exports (local-data/), from live Shamela and from turath's file, Siyar keeps its 106 lines and gains 6,056, Usd keeps all 8,148, none refused; check M (repair the tablet's Siyar and al-Iṣāba, a card and a mark still open where they did) waits for the tablet; step 8, generic sharḥ shingles dropped (227 fixed), in [#83](https://github.com/khacha329/Torjuman/pull/83), merged: with the app's code on the owner's exports, Fatḥ right 21, wrong 2 (was 20 and 4), al-Minhāj right 13, wrong 2 (was 13 and 5), three present ḥadīth no longer found, the same with the front matter left out; step 5, the biography sheet and the sharḥ card draw honorific signs as words, in the reader's font (223 and 224 fixed), in [#84](https://github.com/khacha329/Torjuman/pull/84), merged, waiting on tablet check M (a turath-imported Usd entry and a Fatḥ card in Chrome and DuckDuckGo); then 6, 7, 9–11 |
| Open found issues | Maintenance | — | 61 open; notable 151, 152, 162, 165, 168–177, 178–185, 188–191, 192, 194, 198, 199, 200, 205, 206, 207–209, 211, 212, 213–215, 216, 218, 219, 222, 225, 226, 228, 229, 230–232, 234, 233 parked (168–177 from fix batch 3's reviews, 178–185 from the faster import's, 188–191 from selection P1, 192 from #55's review, 193 from rebuilding the catalog: Shamela's contents expander is now a button (fixed in [#80](https://github.com/khacha329/Torjuman/pull/80)); 194 from selection P3's tablet run: the checks' tablet sizes are not the tablet's viewport; 198 from selection P4b's gates: check P's watchdog bounds the whole run; 199 from dark mode's step 1, 200 from its 2b–2e review; 201–204, from its check C, fixed in its step 4b; 205 from its 4b review; 206 from its merge review: a whole-tablet restore from a device with no theme chosen keeps the old mirror for one load; 207–209 from 3b–3d's reviews, 211 from the tester guide's; 212 and 216 from the UI feedback plan's step 1 review: two comments that call the reader pane right to left, the narrator source tag's gap and its field table's direction, a design question for the owner; 213–215 from the Library drag's review, in [#72](https://github.com/khacha329/Torjuman/pull/72): the book menu leaves the focus nowhere when it closes, a card press whose lift never arrives is never cleared, two fingers share one drag; 218 and 219 from the UI feedback plan's step 3: a Go row to a page with no blocks does nothing, blocks measured at an old column width keep that height until they mount again; 220–229 from the reference-works audit (220 fixed in [#79](https://github.com/khacha329/Torjuman/pull/79), 221 in [#80](https://github.com/khacha329/Torjuman/pull/80)): turath's rebuilt files lost every fast import's contents, contents expanded one level only, al-Iṣāba's lettered entries dropped, honorific signs raw in the biography sheet and the sharḥ card, the wrong comment on `HONORIFIC_LIGATURES`, entries opened off their heading, a refused index's reason dropped, sharḥ's generic shingles and its 60-block cut, the biography sheet's scroll kept across candidates (unconfirmed); 230 and 231 from step 2's review: looking up a stored book again renumbers its contents ids, nothing keeps the screen on during a multi-minute contents read; 232 from its tablet check: a read whose connection is gone looks frozen, not failed; 233, parked by the owner's Q13: a contents re-read never moves a block to another section, so it refuses when one would lose its own, and a turath book that had no contents keeps blocks with no section; 234 from step 3's review: a fresh import numbers nested contents breadth-first, and the name index's entry bounds and the share sheet's chapter list read that order as reading order) |

## Merged, next release

| Feature | Area | Release / branch | Next step |
| --- | --- | --- | --- |
| Ḥadīth quoted mid-text marked once a ḥadīth collection is imported (tester bundle 3b–3d): tuned, wired into detection and Re-detect, the sheet kept local | Ḥadīth | [#69](https://github.com/khacha329/Torjuman/pull/69) | Tablet check M: tap a mark in 9260 and 12836, online and offline, both orientations; Re-detect's time on 9260; the Settings line at 600 px. FOUND_ISSUES 207–209 open. The detection section's PNG lines owed to the container re-record |
| The tester guide and the baseline checklist (tester bundle step 4) | Library | [#71](https://github.com/khacha329/Torjuman/pull/71) | The owner builds the baseline on the live app after v0.6.37 deploys, and checks one code in a new Chrome profile |

## Waiting on the owner

| Decision | Where it is written | What is asked |
| --- | --- | --- |
| Check U's PNG lines | [FOUND_ISSUES](refactor/FOUND_ISSUES.md) 104, "The container re-record"; [DECISIONS](refactor/DECISIONS.md): "sunnah.com dump import" item 4 | Run the re-record in a cloud session. It covers item 98's, Reading mode's, the faster import's, fix batch 4's, the sunnah.com dump's seven captures selection P2's `settings--selection-log.png` at both sizes, and tester bundle 3c's `settings--verse-and-hadith-detection.png` at both sizes (its intro gained a sentence; the .html lines were updated). v0.6.34 and v0.6.35 were tagged before it: no PNG line on `main` was written after 2026-11-18 |
| Reading mode and vowelling choices | [DECISIONS](refactor/DECISIONS.md): "Decided for Lecture mode…" and "Decided for Reading mode and vowelling on cards…" | Object or accept; e.g. refuse the dagger alif? the book's own letters vowelled from the muṣḥaf? Vowels behind Experimental alone? |
| Sources and Explain split | [DECISIONS](refactor/DECISIONS.md): "Sources and Explain, split" | Confirm the choices as built |
| Explain's sources: rate-limit readings, turath's own books | [DECISIONS](refactor/DECISIONS.md): "Explain via library sources" item 4; "Explain with turath" | Retry rule right? Filter turath books with no Shamela page? |
| Footnotes on import | [DECISIONS](refactor/DECISIONS.md): "Explain via library sources" item 11 | The turath import keeps them as `footnote` blocks ([#48](https://github.com/khacha329/Torjuman/pull/48)); the crawl keeps them as ordinary paragraphs (measured on 11244). Mark the crawl's too? |
| Shamela 4 desktop as an import source | `local-data/results/shamela-desktop.md` (owner's PC, not in the repo) | Where is the install? A Java runtime for a one-off export script? A third `source`? |
| Shamela's official API | Email to mail@shamela.ws (not sent) | Send it |
| sunnah.com dump import | [DECISIONS](refactor/DECISIONS.md): "sunnah.com dump import, 2026-12-03" ([#55](https://github.com/khacha329/Torjuman/pull/55)) | The age counted from the conversion (departs from the plan's Design 7)? 151: ask sunnah.com about the English in cards? The dump's collections no longer asked of the API (later edits, full Arabic) — object? Tablet check M; U's PNG lines in the container |
| 130's trade; parked-card tap; 81 queue | [DECISIONS](refactor/DECISIONS.md): "Questions from fix batch 2" | Six four-word runs lost for 130? Tap on the parked Gemini card? Queue imports instead of waiting? |
| Fix batch 3 | [DECISIONS](refactor/DECISIONS.md): "Fix batch 3 (scripture and detection)"; `local-data/results/116-sample.md` (owner's PC); [the plan](plans/fetch-page-again.md) | Answered 2026-12-03 (145, 140, 128 built). Still asked: 116, decide from the 20 of the 142 blocks option A would turn from whole to part; 152, approve the "Fetch this page again" plan and its questions Q1–Q10. 140 (b) stays open with 130's floor |
| Older ḥadīth decisions | [DECISIONS](refactor/DECISIONS.md): "Answered for the reproduction harness" (2026-11-28/29), "Decided for 125", "Decided for 138"; [FOUND_ISSUES 127](refactor/FOUND_ISSUES.md) | 116's part matn; 118's flags; 123's 0.70 line; 138's label wording; "three middle words" (verse fragments) |
| APK dependencies | Planned rows below | OK Capacitor and its plugins |

Two "Open for the owner: the staging Worker" items in DECISIONS ("Explain via
library sources", "Explain with turath") were settled by
[#41](https://github.com/khacha329/Torjuman/pull/41) (staging proxy from code).

## Live

| Feature | Area | Release / branch | Next step |
| --- | --- | --- | --- |
| Selection log (Experimental): the reader's touches, selection changes and each action's anchor (length and two 12-character ends, no key), copied from Settings → About → Selection log | Reading | v0.6.35 ([#56](https://github.com/khacha329/Torjuman/pull/56)) | The owner pastes a report from the tablet |
| Selection P1: check S guards the rendered text; one paragraph's selected text is `Block.text` (187 fixed) | Reading | v0.6.35 ([#54](https://github.com/khacha329/Torjuman/pull/54)) | 188–191 open |
| "Lecture" renamed "Reading" (a saved `lecture` still opens in Reading) | Reading | v0.6.34 ([#44](https://github.com/khacha329/Torjuman/pull/44)) | |
| Vowelling on cards, kept by Keep as card; Show vowelling switch | Reading | v0.6.34 ([#44](https://github.com/khacha329/Torjuman/pull/44)) | No DB change (still 14) |
| Reading mode: tap a paragraph, translate ahead, Quick tab, Keep as card | Reading | v0.6.33 ([#42](https://github.com/khacha329/Torjuman/pull/42)) | Built as "Lecture mode"; DB version 14 |
| Machine vowelling (tashkīl) in Reading mode | Reading | v0.6.33 ([#42](https://github.com/khacha329/Torjuman/pull/42)) | Experimental features → Machine vowelling; shown only when letters match |
| Free Sources card + paid Explain (one Claude request, labelled unverified) | Sources & Explain | v0.6.33 ([#43](https://github.com/khacha329/Torjuman/pull/43)) | 158, 159 fixed in fix batch 4 |
| Explain from library sources: your books → turath → Shamela | Sources & Explain | v0.6.32 ([#38](https://github.com/khacha329/Torjuman/pull/38), [#40](https://github.com/khacha329/Torjuman/pull/40)) | Replaced web search |
| Proxy deployed from code, with a staging copy; turath and Shamela MCP routes | Sources & Explain | v0.6.32 ([#41](https://github.com/khacha329/Torjuman/pull/41)) | 153 (check.ps1) fixed in fix batch 4 |
| sunnah.com's own data dump as the local ḥadīth dataset: converter on the PC, import, sunnah.com's numbers on cards, confirmations carried across a re-import, each import's source and age in Settings | Ḥadīth | v0.6.35 ([#55](https://github.com/khacha329/Torjuman/pull/55)) | Tablet check M; convert the dump on the PC (`scripts/sunnah-dump-convert.mjs`) and import the eight files, a work backup first; no DB change (still 14) |
| FOUND_ISSUES 149–151: 149 fixed for the dump's collections (card and sheet), 150 moot with the dump, 151's visitor refetch and reset dates fixed | Ḥadīth | v0.6.35 ([#55](https://github.com/khacha329/Torjuman/pull/55)) | 151's copies in cards wait on the owner |
| The whole ḥadīth's Arabic under "Show the full ḥadīth", read from the imported collection, never stored | Ḥadīth | v0.6.35 ([#52](https://github.com/khacha329/Torjuman/pull/52)) | No DB change |
| Fix batch 3: scripture and detection (126, 140, 145, 139, 89, 91, 93, 94, 95, 96, 148, 160 fixed; 152 cause found; 168–177 found) | Verse detection, Ḥadīth | v0.6.34 ([#50](https://github.com/khacha329/Torjuman/pull/50)) | Re-detect each book in Settings to get the new verse detection; no DB change |
| sunnah.com key: answers checked against the text, rate caps, monthly refresh | Ḥadīth | v0.6.32 ([#39](https://github.com/khacha329/Torjuman/pull/39)) | Key in Settings; the Worker's `/sunnah` route is off by default, so it answers through the dev proxy only; 149 fixed for the dump's collections, 150 moot with the dump, 151 open for the cards' copies ([#55](https://github.com/khacha329/Torjuman/pull/55)) |
| Ḥadīth numbering, verified excerpts, picker when unsure | Ḥadīth | v0.6.30 ([#35](https://github.com/khacha329/Torjuman/pull/35)) | |
| Verified ḥadīth English from hadith-json | Ḥadīth | v0.6.16 ([#16](https://github.com/khacha329/Torjuman/pull/16)) | Personal use; the files are never committed |
| dorar.net gradings and narrators | Ḥadīth | ≤ v0.4.0 | |
| Fast import from turath's book file (new books only; Shamela crawl as fallback; `Book.source`; footnote blocks) | Library | v0.6.34 ([#48](https://github.com/khacha329/Torjuman/pull/48)) | 9260 in 4.9 s on the PC; tablet check; both tablets on this version before moving a turath book; 178–185 open; 186 fixed on `claude/fix-186` (turath's 9260 now confirms 1,602 numbered matns, the crawled copy 1,600; was 1,295); 220 fixed on `claude/turath-keys`: turath's files rebuilt by 2026-08-28 shifted their keys, so a fast import stored no contents; headings are now found by shape; tablet check M passed 2026-12-05 in DuckDuckGo (Usd al-Ghāba 1110, a rebuilt file: full contents, a name jumps to its heading; Taqrīb 8609, an old-layout file: 249 lines; no Import line in Retrieval). Books already imported that way get their contents with Re-read contents (step 3, on `claude/reread-contents`); their blocks keep no section (233, parked) |
| Faster Shamela import: download and parse overlapped, batched writes, rate limiter (3 in flight, 4 pages/s, back-off), speed and time left; 142, 143 fixed | Library | v0.6.34 ([#48](https://github.com/khacha329/Torjuman/pull/48)) | 11244: 207 s → 38 s on the PC; tablet check; Retry-After on `/shamela` needs `npm run proxy:deploy` (not confirmed by the sync) |
| Screen wake lock during an import | Library | v0.6.34 ([#48](https://github.com/khacha329/Torjuman/pull/48)) | Tablet check in Chrome and DuckDuckGo |
| Shamela import (crawl through the proxy, resumable) | Library | ≤ v0.4.0 | ~40–50 min for 9260 until [#48](https://github.com/khacha329/Torjuman/pull/48); stops when the app closes; 152 open; 193 and 221 fixed in [#80](https://github.com/khacha329/Torjuman/pull/80) (reference-works step 2): every collapsed contents branch is opened, at any depth, at the crawl's pace, with progress and Cancel on the preview and in the catalog row; live on the PC: Usd 8,148 lines from 379 branch requests (~90 s), Siyar 6,162 from 109 (~25 s), al-Iṣāba 13,854 from 1,376 (~6 min), each the catalog's fingerprint; tablet check M 2026-12-06 in DuckDuckGo, on a train's wifi: al-Iṣāba's preview read all 13,854 lines with none unread (recovering after the USB link dropped, 232), and Cancel brought the form back with no error; the timing waits for good wifi (the train run took over 13 min). Books crawled before get their full contents with Re-read contents (step 3, on `claude/reread-contents`) |
| Book catalog and batch import | Library | ≤ v0.4.0 | 142, 143 fixed in [#48](https://github.com/khacha329/Torjuman/pull/48); since [#80](https://github.com/khacha329/Torjuman/pull/80) a book's row shows "reading contents: n / m branches" before its pages, Stop now cancels that read (the book is skipped, nothing created), and `npm run catalog` passes the biographies' fingerprints again |
| Library folders, pin and move books | Library | v0.6.29 ([#32](https://github.com/khacha329/Torjuman/pull/32)); drag to reorder in [#72](https://github.com/khacha329/Torjuman/pull/72) (UI feedback steps 4a–4c) | On the branch: the Move up / Move down arrows are gone; a card drags (held half a second on touch and pen, at once with a mouse) within and across sections, folder headings included; the menu says Move earlier / Move later; verify:library drives it with held touches and a mouse. Waits on the owner's tablet check (Chrome, DuckDuckGo, S Pen, the PC), then a PR |
| Work backup, book transfer | Library | ≤ v0.4.0 | 77–81 fixed in v0.6.31 |
| Whole-tablet transfer; Send through the proxy | Library | v0.6.6; relay v0.6.9 | Both tablets on the same version |
| Shared chapters (read-only links) | Library | v0.6.0 | Republishing mints a new link |
| Tablet layout, touch selection, selection rail | Reader | v0.6.13, v0.6.14, lanes A/A2 | |
| Reading marks; card panel (Visible / Section / All) | Reader | ≤ v0.6.15 | |
| Settings in tabs, collapsible glossary | Reader | v0.6.29 ([#30](https://github.com/khacha329/Torjuman/pull/30)) | |
| Dictionary: al-Miṣbāḥ al-Munīr, roots, Meaning | Reader | ≤ v0.4.0 | |
| Narrator and Companion biographies | Reader | v0.4.0 | 220 fixed in [#79](https://github.com/khacha329/Torjuman/pull/79), 221 in [#80](https://github.com/khacha329/Torjuman/pull/80); 226 half fixed in [#81](https://github.com/khacha329/Torjuman/pull/81) (a refused name index is shown with its reason; its rebuild half waits for step 6); 223 fixed in [#84](https://github.com/khacha329/Torjuman/pull/84) (reference-works step 5: the sheet draws honorific signs as words, in the reader's font; tablet check M to come); 222, 225 and 229 open; plan `docs/plans/reference-works.md` (approved 2026-12-05) |
| Tappable verses and ḥadīth; QUL resources and tafsīr tabs | Reader | v0.4.0 | |
| Cloud translation on Claude and Gemini, with fallback | Translation | v0.6.28 ([#29](https://github.com/khacha329/Torjuman/pull/29)) | |
| Current models: Sonnet 5.5 default; Gemini 3.5 Flash-Lite default | Translation | v0.6.6; v0.6.28 | `translation/models.ts` |
| Glossary applied after translation | Translation | v0.6.29 ([#33](https://github.com/khacha329/Torjuman/pull/33)) | |
| Verified verse English, verse ranges and parts | Translation | v0.6.30 ([#34](https://github.com/khacha329/Torjuman/pull/34)) | |
| Model's wording of scripture in prose is marked | Translation | v0.6.30 ([#34](https://github.com/khacha329/Torjuman/pull/34)) | |
| Translate all (batch) | Translation | v0.5.2 | Cleanup discussed |
| Fix batch 4: reader, counters, tools, docs (25 issues; 162–167 found) | Maintenance | v0.6.34 ([#49](https://github.com/khacha329/Torjuman/pull/49)) | The owner runs V and the tablet checks |
| Docs lane (found issues 4, 17, 56, 82) | Maintenance | v0.6.34 ([#49](https://github.com/khacha329/Torjuman/pull/49)) | |
| This status page, the architecture diagrams, `npm run docs:map` | Maintenance | v0.6.34 ([#45](https://github.com/khacha329/Torjuman/pull/45), [#47](https://github.com/khacha329/Torjuman/pull/47)) | Sync PRs at 07:00, 14:00, 19:00 and on request |
| Fix batch 2 and issue 77 | Maintenance | v0.6.31 ([#36](https://github.com/khacha329/Torjuman/pull/36), [#37](https://github.com/khacha329/Torjuman/pull/37)) | |
| Local reproduction harness (`npm run repro`) | Maintenance | dev tool ([#33](https://github.com/khacha329/Torjuman/pull/33)) | |

## Planned

| Feature | Area | Release / branch | Next step |
| --- | --- | --- | --- |
| Import from the Shamela 4 desktop install (PC) | Import & platform | — | Research first |
| Shamela's official API (whole-book downloads) | Import & platform | — | Waits on the email |
| APK step 1: Capacitor wrapper + native networking | Import & platform | — | Needs the OK on dependencies |
| APK step 2: signed APK on each tag, update check | Import & platform | — | After step 1 |
| APK step 3: background downloads (foreground service) | Import & platform | — | After step 2 |

## Ideas

| Feature | Area | Release / branch | Next step |
| --- | --- | --- | --- |
| Lesson composer (ṣalāh lessons) | Lessons & study | — | |
| Khutbah composer | Lessons & study | — | Deferred |
| Collections | Lessons & study | — | |
| Collapsible footnotes | Lessons & study | — | The turath import marks footnotes as `footnote` blocks ([#48](https://github.com/khacha329/Torjuman/pull/48)); the crawl keeps them as ordinary paragraphs |
| Jump from a mukhtaṣar to the full book | Lessons & study | — | |
| Feature profiles per book type | Lessons & study | — | |
| Madhhab colour code | Lessons & study | — | Mālikī yellow, Ḥanafī green, Ḥanbalī red, Shāfiʿī blue |
| Word-analysis panel | Lessons & study | — | |
| Open in Usul | Lessons & study | — | |
| Style reference, lesson records, Q&A over lessons, training the offline model | Lessons & study | — | Long-term |

## Parked

| Feature | Area | Release / branch | Next step |
| --- | --- | --- | --- |
| On-device translator | Translation | v0.6.31, behind Experimental features | FOUND_ISSUES 86, 87, 90, 117 parked |
| Tester starter pack (tester bundle 2a–2c): export a pack of books and resources, import it into a fresh install; and the staging proxy's dev origins for port 5183 | Library | [#62](https://github.com/khacha329/Torjuman/pull/62), `claude/starter-pack`, draft; [#68](https://github.com/khacha329/Torjuman/pull/68), `claude/staging-dev-origins`, draft (nothing merged needs it) | Parked on the owner's word, 2026-12-04 (DECISIONS, "Tester bundle: the starter pack parked"): built, gates passed, the tablet and PC runs not done. Resume only if testers need packs across DB versions or merged into an existing install |

## Releases

Each tag deploys to GitHub Pages. Newest first.

| Tag | Date | What it shipped |
| --- | --- | --- |
| v0.6.36 | 2026-12-04 | The "Tester books" catalog group; the inline ḥadīth detector, not wired; selection P3 and P4 (check W, the selection controller and its states); dark mode, Light by default ([#57](https://github.com/khacha329/Torjuman/pull/57)–[#60](https://github.com/khacha329/Torjuman/pull/60), [#63](https://github.com/khacha329/Torjuman/pull/63)–[#67](https://github.com/khacha329/Torjuman/pull/67)) |
| v0.6.35 | 2026-12-03 | The whole ḥadīth's Arabic (128); fix batch 4's answers; selection P1 and P2, the selection log; sunnah.com's dump as the local ḥadīth data ([#51](https://github.com/khacha329/Torjuman/pull/51)–[#56](https://github.com/khacha329/Torjuman/pull/56)) |
| v0.6.34 | 2026-12-03 | Fix batches 3 and 4; faster import with turath's fast import, a rate limiter and the screen wake lock; Reading mode renamed, vowelling on cards; status and architecture docs ([#44](https://github.com/khacha329/Torjuman/pull/44), [#45](https://github.com/khacha329/Torjuman/pull/45), [#47](https://github.com/khacha329/Torjuman/pull/47)–[#50](https://github.com/khacha329/Torjuman/pull/50)) |
| v0.6.33 | 2026-12-02 | Lecture (Reading) mode with machine vowelling; free Sources card, paid Explain ([#42](https://github.com/khacha329/Torjuman/pull/42), [#43](https://github.com/khacha329/Torjuman/pull/43)) |
| v0.6.32 | 2026-12-02 | Explain from your books, turath and Shamela; sunnah.com checked and rate-capped; proxy from code ([#38](https://github.com/khacha329/Torjuman/pull/38)–[#41](https://github.com/khacha329/Torjuman/pull/41)) |
| v0.6.31 | 2026-12-01 | Fix batch 2; on-device parked behind Experimental; import and transfer robustness, 77–81 ([#36](https://github.com/khacha329/Torjuman/pull/36), [#37](https://github.com/khacha329/Torjuman/pull/37)) |
| v0.6.30 | 2026-11-30 | Verse parts, ḥadīth numbering and excerpts ([#34](https://github.com/khacha329/Torjuman/pull/34), [#35](https://github.com/khacha329/Torjuman/pull/35)) |
| v0.6.29 | 2026-11-29 | Settings tabs, library folders, harness fixes, glossary pass ([#30](https://github.com/khacha329/Torjuman/pull/30), [#32](https://github.com/khacha329/Torjuman/pull/32), [#33](https://github.com/khacha329/Torjuman/pull/33)) |
| v0.6.28 | 2026-11-27 | Lane B2: Gemini models and fallback ([#29](https://github.com/khacha329/Torjuman/pull/29)) |
| v0.6.27 | 2026-11-27 | Lanes C (storage), A2 (reader), B3 (offline text) ([#27](https://github.com/khacha329/Torjuman/pull/27), [#28](https://github.com/khacha329/Torjuman/pull/28), [#31](https://github.com/khacha329/Torjuman/pull/31)) |
| v0.6.26 | 2026-11-23 | Short ḥadīth quotations found from their cited number ([#26](https://github.com/khacha329/Torjuman/pull/26)) |
| v0.6.25 | 2026-11-23 | Ḥadīth found by text ([#25](https://github.com/khacha329/Torjuman/pull/25)) |
| v0.6.24 | 2026-11-22 | Gemini piece cuts ([#24](https://github.com/khacha329/Torjuman/pull/24)) |
| v0.6.22 | 2026-11-22 | Gemini failures; hadith-json nine books ([#22](https://github.com/khacha329/Torjuman/pull/22), [#23](https://github.com/khacha329/Torjuman/pull/23)) |
| v0.6.21 | 2026-11-22 | Ḥadīth reference parsing ([#21](https://github.com/khacha329/Torjuman/pull/21)) |
| v0.6.20, v0.6.23 | 2026-11-22 | On-device model disposed after use ([#20](https://github.com/khacha329/Torjuman/pull/20)); same commit |
| v0.6.19 | 2026-11-21 | On-device NLLB ([#19](https://github.com/khacha329/Torjuman/pull/19)) |
| v0.6.18 | 2026-11-21 | Ḥadīth text matching ([#18](https://github.com/khacha329/Torjuman/pull/18)) |
| v0.6.17 | 2026-11-20 | On-device translator fix ([#17](https://github.com/khacha329/Torjuman/pull/17)) |
| v0.6.16 | 2026-11-20 | hadith-json as a ḥadīth source ([#16](https://github.com/khacha329/Torjuman/pull/16)) |
| v0.6.15 | 2026-11-18 | The restructure (phases 0–5) and lanes A, B ([#8](https://github.com/khacha329/Torjuman/pull/8)–[#15](https://github.com/khacha329/Torjuman/pull/15)) |
| v0.6.14 | 2026-11-04 | The page scrolls, so touch selections can span screens |
| v0.6.13 | 2026-11-03 | Card panel beside the text; selection survives scrolling |
| v0.6.9–v0.6.12 | 2026-11-02 | Tablet transfer through the proxy; all four tag the same commit |
| v0.6.8 | 2026-11-02 | 0-byte downloads in DuckDuckGo fixed |
| v0.6.6, v0.6.7 | 2026-11-02 | Whole-tablet transfer; Claude 5.5 models |
| v0.6.0–v0.6.5 | 2026-09-28/29 | Shared chapter links, and fixes to them |
| v0.5.0–v0.5.2 | 2026-09-03/09 | Amendment 17; narrator and delete fixes |
| v0.4.0, v0.4.1 | 2026-08-29 | Biographies, QUL seeding, update prompt |
