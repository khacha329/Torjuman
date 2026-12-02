# Import sunnah.com's own dump as the ḥadīth dataset

Status: **approved by the owner on 2026-12-02 ("Accept all eleven"): every recommendation below is the answer.** Step 1 done (its results under Design 6); step 2 next, after the owner reads them.
Base commit: c1ac832 (main, after PR #40)   Branch: claude/sunnah-dump-import

This plan follows the Part 1 report of the sunnah.com order (`local-data/results/sunnah.md`, 2026-12-01; not committed) and builds on `docs/plans/hadith-text-matching.md` and `docs/plans/hadith-short-quote.md`. Nothing here is started.

## Goal

The owner has sunnah.com's data dump (`HadithTable.sql.gz`, downloaded in the browser; the site's Cloudflare check refuses scripts). Use it in place of hadith-json for every collection it carries. That gives three things:

1. **Citable numbers.** Bukhārī, Muslim, Tirmidhī, Abū Dāwūd, Nasāʾī and Ibn Mājah are shown and linked as books and sunnah.com cite them. Today only Riyāḍ and the Forty are; the others carry hadith-json positions and FOUND_ISSUES 135's measured mapping.
2. **sunnah.com's grades** next to dorar's, attributed to sunnah.com.
3. **One source with a refresh rhythm.** sunnah.com's terms ask that an offline copy be refreshed at least monthly.

Rules that do not change:
- The dump and everything made from it stay out of the repository.
- Nothing is fetched in the background.
- The app never reads the SQL itself: a script on the PC converts it, and Settings imports the result as it imports hadith-json today.

**Done when:**
- `node scripts/sunnah-dump-convert.mjs <dump.sql.gz> <outDir>` writes one file per collection. Settings → Ḥadīth English imports each one with no new code path for the files themselves.
- A card citing «Ṣaḥīḥ Muslim 8» whose quotation agrees shows the English under «Ṣaḥīḥ Muslim 8a» and links `https://sunnah.com/muslim:8a`. A card citing «Ṣaḥīḥ al-Bukhārī 6116» shows that number. Today both are a collection name with no number.
- Riyāḍ and the Forty behave exactly as now: same numbers, same references in stored cards.
- Mālik (and ad-Dārimī if imported) keep working from hadith-json, beside the dump's collections.
- The owner's earlier confirmations (`hadithConfirmations`) still point at the same ḥadīth after the re-import.
- Settings shows each collection's source and the dump's age, and says when it is over 30 days old.

## Not doing

- Reading the SQL in the browser, or a converter in the app. The dump is 98 MB of SQL with sunnah.com's markup; the PC is where it arrives.
- Collections hadith-json does not have today: Mishkāt, al-Adab al-Mufrad, ash-Shamāʾil, Bulūgh al-Marām, Ḥiṣn al-Muslim, the other two forties. Unless the owner asks (Q1).
- Using the marked matn (`[matn]…[/matn]`) for identification. It is stored (Design 4) so a later change for FOUND_ISSUES 116's `isnadEnd` route needs no re-import.
- Narrator ids from the dump.
- The Worker routing of `api.sunnah.com` (FOUND_ISSUES 149 and the report's §4). That is a separate decision.
- Fetching the dump automatically. The owner downloads it; the converter refuses anything that is not that file's shape.

## Current state (at c1ac832)

### The dump (measured 2026-12-01; the report has the tables)

- One table, `HadithTable`: 44,896 rows, 17 columns.
- **Number:** `hadithNumber` is the number as sunnah.com cites it. Most are plain (`"6116"`). Muslim's narrations carry a letter after a space (`"8 a"`–`"8 e"`; 6,341 of 7,459 rows). Some rows carry two numbers (`"5208, 5209"`). Muslim's introduction is `"Introduction 92"`.
- **Text:** `arabicText` carries markup to strip: `[prematn]`, `[matn]`, `[postmatn]`, `[narrator id=… tooltip=…]`, `[quran]`, `[poem]`, `[place]`, `[name]`. `englishText` is HTML.
- **English honorifics** are raw tokens: «(PBUH)», «(saws)», «(saw)», «(SAW)», «(may peace be upon him)», «Allah's Apostle». hadith-json and the API carry the site's rendering, «Allah's Messenger (ﷺ)». Apart from that, the English of 21 sampled ḥadīth is the same translation: 9 identical, 12 at 96–99% shared words.
- **Grades:** `englishgrade1`, e.g. "Sahih", "Hasan", "Da'if", "Darussalam: Sahih". All of Bukhārī and Muslim are "Sahih". There are none for Riyāḍ or the Forty.
- **Books:** `bookNumber` only. There are **no book names**, only chapter (bāb) names.
- **Coverage against hadith-json:** the same ḥadīth for Bukhārī (7,277), Muslim (7,459), Tirmidhī (4,053), Abū Dāwūd (5,276), Nasāʾī (5,768), Ibn Mājah (4,345), Riyāḍ (1,896), Aḥmad (1,359 against hadith-json's 1,374) and the Forty. The Forty is `collection = 'forty'`, `bookNumber = '1'`, 42 rows; books 2 and 3 are other forties.
  - **Mālik and ad-Dārimī are absent.**
  - Text pairing of every hadith-json entry to a dump row: 100%, except Aḥmad 1,359 of 1,374, Nasāʾī 5,767 and Tirmidhī 4,052.
- **Repeated numbers within a collection:** Tirmidhī 55, Ibn Mājah 8, Nasāʾī 3.
- **Order:** sorted by sunnah.com's number, Riyāḍ and the Forty run 1…n, the same numbers hadith-json gives them. The dump's URN order is not number order (Bukhārī's last row by URN is 875).
- **Numbers hold:** checked against 56 citations in the harness cards and distinctive phrases, the dump's numbers are the cited ones wherever the model's number was right. One model error was found (Tirmidhī 3315 for 2315).

### The app

- **Import:** `retrieval/hadithJsonImport.ts`. `inspectHadithJsonFile` → `readHadithJson` (`retrieval/hadithJson.ts`), then `commitHadithJsonImport`, which writes rows, then the text index, then the resource row, and replaces an earlier import of the same collection.
- **Rows:** `QulEntry` keyed `slug:position`. The position comes from sorting by `chapterId`, then `idInBook`.
- **Validation:** the collection is recognised from the file's metadata titles (`detectCollection`). The count must equal the registry's `length`.
- **Numbering:** `HADITH_JSON_COLLECTIONS` says per collection whether positions are citable (`citableNumbers`: Riyāḍ and the Forty). For Bukhārī, Muslim and Tirmidhī it holds 135's measured relation between cited numbers and positions (`citedNumberWindow`, `citedPositions`, `numbersLineUp`, `numberBreaksTies`). **28 places in 8 files** read these: enrich.ts 12, hadithShortQuote.ts 5, HadithSource.ts 4, hadithChoices.ts 2, translationSteps.ts 2, hadithText.ts, modelWording.ts, HadithSheet.tsx.
- **Positions stored outside the dataset:**
  - `hadithConfirmations` rows (DB 13) keep `name` and, for non-citable collections, `position`.
  - Verified excerpts are stored inside card segments, and keyed for reuse as `collection:number|quote` (`excerptKey`).
  - Cards' offers keep `position` too, for display ("position N in the file").
- **Links:** `https://sunnah.com/${slug}:${number}` (HadithSource.ts, `withLocalEnglish`; retrieval/sunnah.ts), built only where `citable`.

## Design

### 1. A converter on the PC, writing hadith-json's shape

`scripts/sunnah-dump-convert.mjs`, Node, no dependency. It uses `zlib` and the streaming `INSERT` parser already tested in `local-data/sunnah/tools/profile-dump.mjs`, moved into the script. It parses and never executes. It writes `<outDir>/<slug>.json` per collection in the hadith-json shape `readHadithJson` reads:
- `metadata` with the titles `detectCollection` matches, plus `source: "sunnah.com HadithTable dump"`, `dumpUpdated` (the newest `last_updated` of that collection) and `convertedAt`;
- `chapters`: one per book;
- `hadiths`: one per row.

Per row:
- **`arabic`:** markup removed. The text inside the tags is kept, and narrators' tooltips are dropped.
- **`english.narrator` / `english.text`:** HTML removed. The first paragraph is the narrator line where it ends in «:» (as hadith-json splits it); otherwise the narrator is empty.
- **Honorifics:** rendered as the site renders them: the tokens above → «(ﷺ)», «Allah's Apostle» → «Allah's Messenger», «Apostle of Allah» → «Messenger of Allah» (Q7). The rule is checked against hadith-json, which carries the site's rendering (Design 6).
- **Order:** `chapterId` and `idInBook` are written so that the reader's sort gives **sunnah.com's number order**: the leading number, then the letter, with «Introduction n» first. So Riyāḍ's and the Forty's positions stay their numbers.
- **New optional fields** (Design 4): `sunnahNumber` (the string as cited), `urn` (`arabicURN`, stable across dumps), `grade` (`englishgrade1`, as given), `matnSpan` (character offsets of the marked matn in `arabic`, where marked).

**Book names.** The dump has none. Options (Q6):
- (a) ask the API once per collection (`/collections/{slug}/books`: 9 requests, with the key, from this script only);
- (b) take them from the hadith-json file of the same collection when present;
- (c) "Book n".

Recommended: (a), saved beside the converter's output so later dumps reuse it.

**What it refuses**, with the reason:
- a file that is not gzip, or has no `HadithTable`;
- a collection whose row count is not the expected one;
- rows with an empty `hadithNumber`. There are 3 today: 2 in Nasāʾī, 1 in Mishkāt (not converted). Each is named, and how they are written follows Q11.

### 2. The import knows a sunnah.com file

`readHadithJson` accepts the four optional fields, and reads `metadata.source`.
- **Count:** for a dump file it is checked against the registry's new `sunnahLength`; Aḥmad is 1,359 there, not 1,374.
- **Resource row:** the `QulResource` gets `numbering: 'sunnah' | 'position'` and `sourceUpdatedAt`. Both are optional fields on a stored object with no index, so **no DB_VERSION change** (CLAUDE.md trap 6). To be confirmed by `torjuman-storage` before step 3.
- **Inspection screen:** says which it is («sunnah.com dump of 2026-06-17» or «hadith-json»).

### 3. A cited number resolves through sunnah.com's numbers

At import, a sunnah.com file also writes one row per collection, keyed `num:<slug>`. It maps each cited number to its positions (`8` → the positions of `8 a`…`8 e`; `5209` → the row of `"5208, 5209"`). It sits under the same resource, so purging the resource removes it, as with the text index's `idx:` rows.

Where the imported resource says `numbering: 'sunnah'`:
- `findLocalHadith(slug:n)` reads the positions for `n` and its neighbours `n±NEIGHBOUR_WINDOW` (in sunnah.com's numbers) through `num:`. It confirms by text exactly as it does for Riyāḍ today: the cited number first, then the best-agreeing neighbour. It never accepts by number alone.
- **Citable** becomes a property of the import, not the collection: a helper `numbersCitable(resource)` replaces the 28 registry reads (Q3).
- **135's mapping** (`citedPositions`, `citedNumberWindow`, `numberBreaksTies`) stays for position-numbered imports only: Mālik, or a collection still on hadith-json.
- **The short-quotation window** (`citedWindowFor`) becomes ±NEIGHBOUR_WINDOW around the cited number's positions for sunnah-numbered imports. The rule that a short quotation must lie in one ḥadīth family of the whole collection is unchanged.

### 4. Names, links and grades

**Name and link.** An entry with `sunnahNumber` is named and linked by it:
- «Ṣaḥīḥ Muslim 8a», `https://sunnah.com/muslim:8a`;
- «Ṣaḥīḥ al-Bukhārī 5208» for `"5208, 5209"`, linked to `bukhari:5208`.

The URL form for a lettered number, `muslim:8a` without the space, is to be checked on sunnah.com in a browser in step 4, by opening one link.

**Grade.** sunnah.com's `grade`, where present, is shown on the card and the sheet as «Grade (sunnah.com): Sahih». It sits beside dorar's gradings, never replacing them, and is never judged by the app (Q5).

`matnSpan` is stored and unused by this plan.

### 5. Re-import keeps the owner's confirmations

Replacing a hadith-json import with a dump file reorders Bukhārī, Muslim, Tirmidhī, Abū Dāwūd, Nasāʾī, Ibn Mājah and Aḥmad. Riyāḍ and the Forty keep their numbers. A `hadithConfirmations` row's `position` would then name another ḥadīth.

`commitHadithJsonImport` already writes the new rows before deleting the old. In that window, for each confirmation of that collection carrying a `position`:
- it pairs the old row's Arabic to a new row, by the four-word vote measured at 100% for most collections in Part 1;
- it rewrites the row's `position` and `name`, and adds the entry's `urn`.

A confirmation that does not pair is dropped and counted: the owner taps again; it never points at a guess. The import screen says how many were kept and dropped.

Going forward:
- a confirmation of a sunnah-numbered collection stores `urn`;
- `confirmedChoice` matches by `urn` where present;
- a restored older backup's rows, which carry a position but no `urn`, are treated as unconfirmed for a sunnah-numbered collection.

`excerptKey` gains the import's numbering (`sunnah` or `position`), so an excerpt chosen under hadith-json's positions is never reused for a sunnah.com number.

Owner choice (Q8): migrate as above, or drop the old confirmations.

### 6. Measured before it is used

Step 1 ends with a comparison of the converter's output against the hadith-json files on this PC, paired by text as in Part 1:
- the share of English **identical after rendering** (target: every difference explained; listed);
- the narrator split;
- counts;
- Riyāḍ and the Forty position = number for every row.

The harness then runs on a profile with the converted files imported (`repro.mjs --hadith-dir <dir>`, new). The before/after lists which segments gain or lose verified English, and which now show a number.

#### Step 1's results (2026-12-02; changes to this design)

`npm run measure:sunnah-dump -- <converted> <hadith-json> --api local-data/sunnah/api` on the dump of 2026-06-17 (report in `local-data/sunnah/converted/measure-report.md`, not committed):

- **All eight files are accepted by today's `readHadithJson`**, with their expected counts. The four new fields are ignored until step 2.
- **Riyāḍ and the Forty:** position = number for every row (1,896 and 42).
- **Number order elsewhere.** The reader's order goes back in sunnah.com's numbers only where sunnah.com files a narration in another book (Muslim 36 times, Tirmidhī 2, Ibn Mājah 2). Lookups go by `sunnahNumber` (Design 3), so this affects only listing order.
- **Markup left:** none, in either language, after stripping sunnah.com's tags, HTML and entities. The Forty's Arabic carried `<a href>` links to its takhrīj. Square brackets that are not sunnah.com's tags («[صحيح]», «[هي]») are the editors' own text and stay.
- **Marked matn** (`matnSpan`): Bukhārī 7,023, Muslim 5,351, Tirmidhī 3,836, Abū Dāwūd 4,598, Nasāʾī 5,659, Ibn Mājah 4,328; none in Riyāḍ or the Forty. All in range.
- **Grades:** Bukhārī 7,277, Muslim 7,459, Tirmidhī 3,905, Abū Dāwūd 4,896, Nasāʾī 5,405, Ibn Mājah 4,184; none for Riyāḍ or the Forty.
- **Honorifics: hadith-json is not the yardstick, sunnah.com's API is** (CHANGED from Q7's "checked against hadith-json"). hadith-json is an older scrape with edits of its own: Muslim and Tirmidhī keep raw «(may peace be upon him)» and «(pbuh)»; it drops Riyāḍ's takhrīj «[Al-Bukhari and Muslim]» and the Forty's bracketed words «[truly]», «[pillars]», which the dump and the live site have.
  - Against the 9 API answers saved on the PC, the converted English is identical for 5.
  - The other 4 differ only by an «(ﷺ)» the live site adds after «the Prophet» or «Messenger of Allah» where the dump has none.
  - Copying that insertion was tried and dropped. It fixed those 4 but broke 3, because the site leaves it out in a vocative, in the shahāda and beside Tirmidhī's own «(s.a.w)», a rule not visible from outside.
  - So the converter renders only the tokens the dump holds («(PBUH)», «(saws)», «(may peace be upon him)» … → «(ﷺ)»; «Allah's Apostle» → «Allah's Messenger (ﷺ)») and leaves Nasāʾī's «[SAW]» and Tirmidhī's «(s.a.w)» as the site does.
- **English against hadith-json**, for information, paired by text, identical or identical but for spacing: Abū Dāwūd 5,209 of 5,276, Ibn Mājah 4,191 of 4,345, Muslim 6,172 of 7,459, Nasāʾī 4,820 of 5,767, Tirmidhī 3,232 of 4,053, Bukhārī 2,972 of 7,277 (hadith-json adds the site's «(ﷺ)» after «the Prophet»), Riyāḍ 7 of 1,896 (hadith-json drops the takhrīj and doubles the final stop), the Forty 4 of 42 (the bracketed words).
- **The narrator line** (NEW). The dump does not split it from the text, except where the English has a separate first paragraph ending in «:» (Bukhārī 7,103, Tirmidhī 427). hadith-json splits it for most entries, from the site's layout. A rule on «reported:» / «narrated:» / «said:» does not reproduce that: Muslim's «It is narrated on the authority of X that …» runs on into the text. So the converter writes the narrator only where the dump separates it.
  - The English shown is the same either way (`composeEnglish` joins them).
  - What changes is the verified excerpt (FOUND_ISSUES 138): `excerptUnits` counts a narrator line as unit 0, which the model is told is not the quotation's. Without the split, the opening line is an ordinary sentence. Step 3 checks this on the harness cases.

### 7. Settings

Ḥadīth English lists each collection with its source and date: «sunnah.com dump, 2026-06-17» or «hadith-json». Past 30 days it says that sunnah.com's terms ask for a fresh copy monthly, and how to make one: download in the browser, run the converter on the PC, import here. Nothing is fetched. The tablet gets the files as it does today: file import, or the whole-tablet transfer.

### Layer edges

None new. The converter is a script. The `num:` rows and `numbersCitable` stay in `retrieval/`. Settings reads resources as it does. Checked with `npm run layers -- --check` per step.

## Steps

| Step | What | Files |
|---|---|---|
| 1 | The converter, and the measurement against hadith-json (Design 1, 6). No app change. | `scripts/sunnah-dump-convert.mjs`, `scripts/measure-sunnah-dump.mjs` |
| 2 | The reader and import accept a dump file; `numbering` and `sourceUpdatedAt` on the resource; the `num:` rows (Design 2, 3's index). | `retrieval/hadithJson.ts`, `retrieval/hadithJsonImport.ts`, `types/qul.ts` |
| 3 | Cited numbers through `num:`; `numbersCitable(resource)` at the 28 sites; 135's mapping kept for position imports (Design 3). | enrich.ts, hadithShortQuote.ts, HadithSource.ts, hadithChoices.ts, translationSteps.ts, hadithText.ts, modelWording.ts, HadithSheet.tsx |
| 4 | Names, links, grades (Design 4). | hadithChoices.ts, HadithSource.ts, enrich.ts, HadithSheet.tsx, the card's note |
| 5 | Confirmations across a re-import; `urn`; `excerptKey` (Design 5). | hadithJsonImport.ts, hadithChoices.ts, excerptUnits.ts, idbWork.ts if a helper is needed |
| 6 | Settings: source and age (Design 7). | `ui/settings/HadithJsonResources.tsx` |
| 7 | The harness on converted files; before/after; README, DECISIONS, FOUND_ISSUES. | `scripts/repro.mjs`, docs |

One commit per step, `torjuman-reviewer` on each before the next. `torjuman-storage` reviews steps 2 and 5's plan before they are written.

## Checks

Per step: **T**, **B**, **L**, and the reviewer (**X**).

| Step | Checks |
|---|---|
| 1 | The measurement script's report, read by the owner. No app check applies. |
| 2 | **V**: new section, a synthetic dump-shaped file (no real text) imported, inspected and refused for the right reasons. **D**: the resource row's new fields, re-baselined if a scenario writes them; DB version unchanged. |
| 3 | **V** and **H**: cited numbers resolved through `num:` (lettered, paired, «Introduction n»), the neighbour window in sunnah.com numbers, and 135's path unchanged for a position import. Existing H cases unchanged in what they assert. |
| 4 | **V**: names and links; **P**, identical (no sunnah.com English in its canned responses, so expected unchanged; re-recorded only if the sheet's markup moves); **U**: the sheet capture's `.html` line if the grade line shows there. |
| 5 | **D**: a scenario with confirmations before and after a re-import, kept and dropped; **V**: `confirmedChoice` by `urn`, an old row unconfirmed. |
| 6 | **U**: the Settings captures' `.html` lines (PNG lines need a container `--write-manifest`, as before). |
| 7 | The harness before/after on the owner's cards; **V** on the owner's PC with fixtures. |

The tablet (**M**): import the converted files, open a Muslim and a Bukhārī ḥadīth, and check a confirmation made before the re-import.

## Risks

- **The honorific rule is inferred.** sunnah.com does not document it. The measurement in step 1 bounds it against hadith-json's rendered text; a token the rule misses shows raw, which is wrong but not misleading.
- **Positions change for seven collections.** Old cards keep their own English and notes, but an old card's offer that says "position N in the file" now names another position. That is display only, and it is said in the README. Confirmations are migrated (Design 5); a backup restored from before the re-import is not.
- **A collection imported from the dump and its hadith-json file imported again later.** The later import replaces it, as today, and the numbering follows the import. Settings shows which one is live.
- **Repeated numbers** (Tirmidhī 55, Ibn Mājah 8, Nasāʾī 3) give a cited number two rows. Both are candidates, and text decides, as it does for Muslim's letters.
- **The tablet's storage:** about the size of today's hadith-json import, plus `matnSpan` and `grade`. Not measured on the tablet.
- **sunnah.com's terms:** the copy is the owner's own cache, refreshed monthly by hand. Settings reminds; nothing enforces it.

## Questions

1. **Collections.** Convert the ones hadith-json covers today and the dump has (Bukhārī, Muslim, Tirmidhī, Abū Dāwūd, Nasāʾī, Ibn Mājah, Riyāḍ, the Forty, and Aḥmad subject to Q10), and no others? *Recommended: yes; the extras later if wanted.*
2. **Mālik** (and ad-Dārimī) stay on hadith-json, position-numbered and not citable, as today? *Recommended: yes.*
3. **The cited number becomes first, as for Riyāḍ**, for the six main books from the dump: the number tried first, then its neighbours, always confirmed by text. This replaces 135's rule that the number only breaks ties for Bukhārī, Muslim and Tirmidhī, which reflected hadith-json's positions, not the citation. *Recommended: yes.*
4. **Muslim's letters.** A citation of «Muslim 8» takes all of `8 a`–`8 e` as candidates and lets the text choose. It is shown and linked as sunnah.com does: «Ṣaḥīḥ Muslim 8a», `muslim:8a`. *Recommended: yes.*
5. **sunnah.com's grade** on the card and the sheet, attributed, beside dorar's? *Recommended: yes. Riyāḍ and the Forty have none, and none is shown.*
6. **Book names:** (a) the API once per collection, (b) the hadith-json files, or (c) "Book n"? *Recommended: (a), 9 requests, key read by the script only.*
7. **Honorifics** rendered as the site renders them («(ﷺ)», «Messenger»), checked against hadith-json? *Recommended: yes. The raw tokens are what the dump holds, but not what sunnah.com shows.*
8. **Old confirmations:** migrated by text at the re-import (Design 5), or dropped? *Recommended: migrated; unpaired ones dropped and counted.*
9. **`matnSpan`** stored now, unused, so a later 116 change needs no re-import? *Recommended: yes.*
10. **Aḥmad:** the dump has 1,359 where hadith-json has 1,374 (15 with no dump row). Replace anyway, or keep Aḥmad on hadith-json? *Recommended: keep on hadith-json until the 15 are looked at; it is not cited by number.*
11. **Nasāʾī's 2 rows with no number:** leave them out and say so, or keep them as unnumbered entries? *Recommended: keep them, with no `sunnahNumber`; they are found by text and named without a number.*

## Owner's answers

2026-12-02, "Accept all eleven": every recommendation stands.

1. Convert Bukhārī, Muslim, Tirmidhī, Abū Dāwūd, Nasāʾī, Ibn Mājah, Riyāḍ and the Forty; no extra collections for now.
2. Mālik and ad-Dārimī stay on hadith-json, position-numbered, not citable.
3. For the six main books from the dump, the cited number comes first (then its neighbours), always confirmed by text; 135's tie-break rule stays only for position-numbered imports.
4. «Muslim 8» takes 8 a–e as candidates; shown and linked as «Ṣaḥīḥ Muslim 8a», `muslim:8a`.
5. sunnah.com's grade is shown on the card and the sheet, attributed, beside dorar's.
6. Book names from the API, once per collection, by the converter only.
7. Honorifics rendered as the site renders them, checked against hadith-json.
8. Old confirmations migrated by text at the re-import; unpaired ones dropped and counted.
9. `matnSpan` stored now, unused.
10. Aḥmad stays on hadith-json until its 15 unmatched entries are looked at.
11. Nasāʾī's 2 rows with no number are kept, with no `sunnahNumber`.
