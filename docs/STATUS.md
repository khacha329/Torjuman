# Status

**Updated 2026-12-02** · Live: **[v0.6.33](#releases)** · Next tag (v0.6.34): Reading mode renamed, vowelling on cards ([#44](https://github.com/khacha329/Torjuman/pull/44)), project docs ([#45](https://github.com/khacha329/Torjuman/pull/45), [#47](https://github.com/khacha329/Torjuman/pull/47)) · Open found issues: **48** (+4 parked; `npm run docs:map -- --issues`)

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
| sunnah.com data dump as the local ḥadīth dataset | Ḥadīth | `claude/sunnah-dump-import` (local, not pushed) | Steps 1–3 done and reviewed, step 4 next: names, links and grades; every printed number on `sunnahNumber` before step 5 lifts the six-collection refusal (`docs/plans/sunnah-dump-import.md` on the branch); uncommitted work in its worktree; last commit 2 Dec 18:48 |
| Faster Shamela import: overlap, batched writes, rate limiter, back-off, screen wake lock; 142, 143 | Import & platform | `claude/faster-import` (local, nothing committed) | Uncommitted in its worktree (crawler, importer, storage, new `rateLimiter.ts`, `wakeLock.ts`); 3 in flight, 4 pages/s; last touched 2 Dec 18:42 |
| Fix batch 3 (scripture and detection) | Maintenance | `claude/fix-batch-3` (local, not pushed) | 126, 140, 145 fixed; 152's cause found (shamela.ws serves 9260's pages 2442–2444 empty), options for the owner in DECISIONS on the branch; more uncommitted work; last commit 2 Dec 19:02 |
| Fix batch 4: reader, Settings and backup wording, docs, harness, request counts | Maintenance | `claude/fix-batch-4`, with `claude/fix-batch-4-harness` and `claude/fix-batch-4-llm` (local, not pushed) | Fixed: 17, 56, 82–85, 103, 106, 134, 141, 144, 158, 161, 156's restore half; 88, 131, 153, 154 on `-harness`; 100, 101 on `-llm` (both with uncommitted work); three questions in DECISIONS on the branches; last commit 2 Dec 19:04 |
| Open found issues | Maintenance | — | 48 open; notable 147, 149–152, 156, 160; 23 fixed on the fix-batch-3 and fix-batch-4 branches (156 only in half), 142, 143 on `claude/faster-import` (none merged) |

## Merged, next release

| Feature | Area | Release / branch | Next step |
| --- | --- | --- | --- |
| "Lecture" renamed "Reading" (a saved `lecture` still opens in Reading) | Reading | [#44](https://github.com/khacha329/Torjuman/pull/44) | Tag v0.6.34 |
| Vowelling on cards, kept by Keep as card; Show vowelling switch | Reading | [#44](https://github.com/khacha329/Torjuman/pull/44) | Tag v0.6.34; no DB change (still 14) |
| This status page, the architecture diagrams, `npm run docs:map` | Maintenance | [#45](https://github.com/khacha329/Torjuman/pull/45), [#47](https://github.com/khacha329/Torjuman/pull/47) | Tag v0.6.34; sync PRs at 07:00, 14:00, 19:00 and on request |

## Waiting on the owner

| Decision | Where it is written | What is asked |
| --- | --- | --- |
| Release v0.6.34 | `main` at `472f79e` | Re-record check U's PNGs in the container first ([DECISIONS](refactor/DECISIONS.md), "Decided for Reading mode…", item 98), then tag |
| Reading mode and vowelling choices | [DECISIONS](refactor/DECISIONS.md): "Decided for Lecture mode…" and "Decided for Reading mode and vowelling on cards…" | Object or accept; e.g. refuse the dagger alif? the book's own letters vowelled from the muṣḥaf? Vowels behind Experimental alone? |
| Sources and Explain split | [DECISIONS](refactor/DECISIONS.md): "Sources and Explain, split" | Confirm the choices as built |
| Explain's sources: rate-limit readings, turath's own books | [DECISIONS](refactor/DECISIONS.md): "Explain via library sources" item 4; "Explain with turath" | Retry rule right? Filter turath books with no Shamela page? |
| Footnotes on import | [DECISIONS](refactor/DECISIONS.md): "Explain via library sources" item 11 | The crawl drops footnotes; keep them? |
| 152: three pages shamela.ws serves empty | DECISIONS on `claude/fix-batch-3` (not on main): "Fix batch 3", 152 | Report it to Shamela and wait (recommended; a "Fetch this page again" action optional), fill empty pages from turath.io (changes the turath terms), or leave it? |
| 156: a deleted book's reading mode | DECISIONS on `claude/fix-batch-4` (not on main): "Questions from fix batch 4" | Keep the entry, as the book's place is kept (recommended), or forget it on delete? |
| 100's wording; 101's fallback | DECISIONS on `claude/fix-batch-4-llm` (not on main): "Questions from fix batch 4" | Session line says "N requests" (recommended) or keep "translations"? Should Gemini's unpaid raw text stop the fallback (recommended: no)? |
| Shamela's official API | Email to mail@shamela.ws (not sent) | Send it |
| 130's trade; parked-card tap; 81 queue | [DECISIONS](refactor/DECISIONS.md): "Questions from fix batch 2" | Six four-word runs lost for 130? Tap on the parked Gemini card? Queue imports instead of waiting? |
| Older ḥadīth decisions | [DECISIONS](refactor/DECISIONS.md): "Answered for the reproduction harness" (2026-11-28/29), "Decided for 125", "Decided for 138"; [FOUND_ISSUES 127](refactor/FOUND_ISSUES.md) | 116's part matn; 118's flags; 123's 0.70 line; 138's label wording; "three middle words" (verse fragments) |
| APK dependencies | Planned rows below | OK Capacitor and its plugins |

Two "Open for the owner: the staging Worker" items in DECISIONS ("Explain via
library sources", "Explain with turath") were settled by
[#41](https://github.com/khacha329/Torjuman/pull/41) (staging proxy from code).

## Live

| Feature | Area | Release / branch | Next step |
| --- | --- | --- | --- |
| Reading mode: tap a paragraph, translate ahead, Quick tab, Keep as card | Reading | v0.6.33 ([#42](https://github.com/khacha329/Torjuman/pull/42)) | Built as "Lecture mode"; DB version 14 |
| Machine vowelling (tashkīl) in Reading mode | Reading | v0.6.33 ([#42](https://github.com/khacha329/Torjuman/pull/42)) | Experimental features → Machine vowelling; shown only when letters match |
| Free Sources card + paid Explain (one Claude request, labelled unverified) | Sources & Explain | v0.6.33 ([#43](https://github.com/khacha329/Torjuman/pull/43)) | FOUND_ISSUES 158, 159 open (157 fixed in it) |
| Explain from library sources: your books → turath → Shamela | Sources & Explain | v0.6.32 ([#38](https://github.com/khacha329/Torjuman/pull/38), [#40](https://github.com/khacha329/Torjuman/pull/40)) | Replaced web search |
| Proxy deployed from code, with a staging copy; turath and Shamela MCP routes | Sources & Explain | v0.6.32 ([#41](https://github.com/khacha329/Torjuman/pull/41)) | FOUND_ISSUES 153 |
| sunnah.com key: answers checked against the text, rate caps, monthly refresh | Ḥadīth | v0.6.32 ([#39](https://github.com/khacha329/Torjuman/pull/39)) | Key in Settings; the Worker's `/sunnah` route is off by default, so it answers through the dev proxy only; 149–151 open |
| Ḥadīth numbering, verified excerpts, picker when unsure | Ḥadīth | v0.6.30 ([#35](https://github.com/khacha329/Torjuman/pull/35)) | |
| Verified ḥadīth English from hadith-json | Ḥadīth | v0.6.16 ([#16](https://github.com/khacha329/Torjuman/pull/16)) | Personal use; the files are never committed |
| dorar.net gradings and narrators | Ḥadīth | ≤ v0.4.0 | |
| Shamela import (crawl through the proxy, resumable) | Library | ≤ v0.4.0 | ~40–50 min for 9260; stops when the app closes; 152 open |
| Book catalog and batch import | Library | ≤ v0.4.0 | 142, 143 open |
| Library folders, pin and move books | Library | v0.6.29 ([#32](https://github.com/khacha329/Torjuman/pull/32)) | |
| Work backup, book transfer | Library | ≤ v0.4.0 | 77–81 fixed in v0.6.31 |
| Whole-tablet transfer; Send through the proxy | Library | v0.6.6; relay v0.6.9 | Both tablets on the same version |
| Shared chapters (read-only links) | Library | v0.6.0 | Republishing mints a new link |
| Tablet layout, touch selection, selection rail | Reader | v0.6.13, v0.6.14, lanes A/A2 | |
| Reading marks; card panel (Visible / Section / All) | Reader | ≤ v0.6.15 | |
| Settings in tabs, collapsible glossary | Reader | v0.6.29 ([#30](https://github.com/khacha329/Torjuman/pull/30)) | |
| Dictionary: al-Miṣbāḥ al-Munīr, roots, Meaning | Reader | ≤ v0.4.0 | |
| Narrator and Companion biographies | Reader | v0.4.0 | |
| Tappable verses and ḥadīth; QUL resources and tafsīr tabs | Reader | v0.4.0 | |
| Cloud translation on Claude and Gemini, with fallback | Translation | v0.6.28 ([#29](https://github.com/khacha329/Torjuman/pull/29)) | |
| Current models: Sonnet 5.5 default; Gemini 3.5 Flash-Lite default | Translation | v0.6.6; v0.6.28 | `translation/models.ts` |
| Glossary applied after translation | Translation | v0.6.29 ([#33](https://github.com/khacha329/Torjuman/pull/33)) | |
| Verified verse English, verse ranges and parts | Translation | v0.6.30 ([#34](https://github.com/khacha329/Torjuman/pull/34)) | |
| Model's wording of scripture in prose is marked | Translation | v0.6.30 ([#34](https://github.com/khacha329/Torjuman/pull/34)) | |
| Translate all (batch) | Translation | v0.5.2 | Cleanup discussed |
| Fix batch 2 and issue 77 | Maintenance | v0.6.31 ([#36](https://github.com/khacha329/Torjuman/pull/36), [#37](https://github.com/khacha329/Torjuman/pull/37)) | |
| Local reproduction harness (`npm run repro`) | Maintenance | dev tool ([#33](https://github.com/khacha329/Torjuman/pull/33)) | |

## Planned

| Feature | Area | Release / branch | Next step |
| --- | --- | --- | --- |
| Fast import from turath's book file | Import & platform | — | New books only; measure against crawled 9260 first |
| Import from the Shamela 4 desktop install (PC) | Import & platform | — | Research first |
| Shamela's official API (whole-book downloads) | Import & platform | — | Waits on the email |
| APK step 1: Capacitor wrapper + native networking | Import & platform | — | Needs the OK on dependencies |
| APK step 2: signed APK on each tag, update check | Import & platform | — | After step 1 |
| APK step 3: background downloads (foreground service) | Import & platform | — | After step 2 |
| Docs lane (found issues 4, 17, 56, 82) | Maintenance | — | 17, 56, 82 fixed on `claude/fix-batch-4` (not merged); 4 left |

## Ideas

| Feature | Area | Release / branch | Next step |
| --- | --- | --- | --- |
| Lesson composer (ṣalāh lessons) | Lessons & study | — | |
| Khutbah composer | Lessons & study | — | Deferred |
| Collections | Lessons & study | — | |
| Collapsible footnotes | Lessons & study | — | The crawl drops footnotes today |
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

## Releases

Each tag deploys to GitHub Pages. Newest first.

| Tag | Date | What it shipped |
| --- | --- | --- |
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
