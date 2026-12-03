# Import sunnah.com's own dump as the ḥadīth dataset

Status: **approved by the owner on 2026-12-02 ("Accept all eleven"); Q7 answered again after step 1 ("normalize").** Steps 1–7 done (2026-12-03).
Base commit: c1ac832 (main, after PR #40)   Branch: claude/sunnah-dump-import

This plan follows the Part 1 report of the sunnah.com order (`local-data/results/sunnah.md`, 2026-12-01; not committed) and builds on `docs/plans/hadith-text-matching.md` and `docs/plans/hadith-short-quote.md`. Step 1 is done; its results, under Design 6, reopen Q7.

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


**Superseded in part by step 2's decisions** (under Design 6): there is no `sunnahLength` (the counts are equal), `numbering` is `'sunnah'` or absent, the storage review is done, and six collections are refused until step 5.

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

Measured with `npm run measure:sunnah-dump -- <converted> <hadith-json> --api local-data/sunnah/api`, on the dump of 2026-06-17, once per `--honorifics` mode. The reports, `measure-report.md` in each output folder under `local-data/sunnah/converted-{keep,normalize}/`, are not committed, nor are the converter's printouts (`convert-log.txt` beside them). Every figure below is printed by one of the two; where the modes differ, the mode is named.

- **Accepted.** Today's `readHadithJson` accepts all eight files with their expected counts. The four new fields are ignored until step 2.
- **Number order.** Riyāḍ and the Forty have position = number for every row (1,896 and 42). In every collection the reader's order never steps back in sunnah.com's numbers.
  - This is CHANGED from the first converter. Each run of consecutive rows from one sunnah.com book is now its own chapter, so where sunnah.com files a narration in another book, that book appears as more than one chapter with the same name.
  - Muslim has 57 books in 204 such runs, Tirmidhī 49 in 55, Ibn Mājah 38 in 46. The others have one run per book. (These come from the converter's printout, not the report.)
- **Rows with no number:** 2, both in Nasāʾī (URN 1105131 and 1105722). The converter names them, and keeps them without `sunnahNumber` (Q11).
- **No English:** 1 row, in Muslim.
- **Markup left:** none in either language. The count covers sunnah.com's tags, HTML and entities.
  - The Forty's Arabic carried `<a href>` links to its takhrīj, now stripped.
  - Plain square brackets in the Arabic («[صحيح]», «[هي]») are the editors' own text, so they stay and are not counted.
- **Marked matn** (`matnSpan`): Bukhārī 7,023, Muslim 5,351, Tirmidhī 3,836, Abū Dāwūd 4,598, Nasāʾī 5,659, Ibn Mājah 4,328; none in Riyāḍ or the Forty. All are in range.
  - The 30,795 rows with a span were checked once by a throwaway script, not committed: every span's text equals what the dump marks `[matn]`.
  - The dump's matn can include an editor's remark: Ibn Mājah 1695 carries «[قال أبو إسحاق: …]» inside it.
- **Grades:** Bukhārī 7,277, Muslim 7,459, Tirmidhī 3,905, Abū Dāwūd 4,896, Nasāʾī 5,405, Ibn Mājah 4,184; none for Riyāḍ or the Forty.
- **Narrator line separate** (a first paragraph of its own, ending in «:», holding no quotation mark, at most 200 characters), the same in both modes: Bukhārī 7,053, Abū Dāwūd 2,430, Tirmidhī 427, the Forty 40, Riyāḍ 2, Muslim 2, Ibn Mājah 1, Nasāʾī 0. The quotation-mark test came in b495157: without it, a first paragraph that is the ḥadīth itself, ending «… then he recited:» (Riyāḍ 1712), counted as a narrator line under `normalize` alone, because «(ﷺ)» is shorter than «(PBUH)».
  - hadith-json splits it for most entries, from the site's page layout, which the dump does not carry. No rule on «reported:» or «said:» reproduces that: Muslim's «It is narrated on the authority of X that …» runs on into the text. So the narrator stays in the text where the dump has it there.
  - The English shown is the same either way. What differs is the verified excerpt (FOUND_ISSUES 138): `excerptUnits` counts a narrator line as unit 0, and without the split the opening line is an ordinary sentence. Step 3 checks this on the harness cases.
- **Honorifics: Q7 rested on a wrong premise.**
  - The first version assumed the site *renders* the dump's tokens by a rule. It does not. The API returns the same rows **edited one by one since the dump**. For example, Muslim 8 c, 8 e and 10 turn «(may peace be upon him)» into «(ﷺ)», while 8 a keeps «(peace be upon him)» raw; 11 b and 12 a add an «(ﷺ)» where the dump has none; 11 b–13 a drop «Holy» from «Holy Prophet»; 10 drops the bracketed «[slave]», «[one]».
  - hadith-json is an older scrape with edits of its own (it drops Riyāḍ's takhrīj and the Forty's bracketed words), so it is no yardstick either.
  - What the dump holds, counted by the script with the converter's own pattern, in `keep` mode: honorific tokens in many spellings («(PBUH)», «(p.b.u.h)», «(saws)», «(SAW)», «(s.a.w)», «[SAW]», «(may peace be upon him)»): Muslim 8,223, Abū Dāwūd 6,522, Ibn Mājah 4,072, Nasāʾī 3,582, Tirmidhī 3,535, Riyāḍ 3,015, Bukhārī 377, the Forty 18. «Allah's Apostle», in all four spellings the dump uses («Allah's», «Allah’s», «Allah 's», «Allah s»): Bukhārī 5,919, Muslim 1,007, Abū Dāwūd 6, Riyāḍ 1. Some tokens are broken across a line in the dump.
  - Against the 21 API answers saved on the PC (single ḥadīth and Muslim's first book page; 3 saved 404 bodies and 3 listings skipped), compared word by word:
    - `keep` is identical for **4 of 21**.
    - `normalize` is identical for **9 of 21**. In 5 of the remaining 12 the only difference is an «(ﷺ)» the live text adds (Bukhārī 6116 and 9, Muslim 8 e and 11 a, Riyāḍ 60). The others carry sunnah.com's later edits: «Holy» or bracketed words dropped, one raw «(peace be upon him)» (Muslim 8 a), «(s.a.w)» and «[SAW]» kept by the live text.
  - **`normalize` turns a token into «(ﷺ)» only directly after a title of the Prophet** («the Prophet», «Messenger», «Apostle», «Muhammad», «Messenger of Allah», at most two punctuation marks between). This is CHANGED after the review of 00bf3b4. The dump writes «(peace be upon him)» after Moses, Gabriel, Jesus and the other prophets too, and the first `normalize` had given about 116 of them «(ﷺ)», which is the Prophet's alone.
  - Tokens after another name or a pronoun («he (PBUH) said») stay as the dump writes them: Riyāḍ 371, Muslim 202, Tirmidhī 176, Abū Dāwūd 83, Nasāʾī 67, Ibn Mājah 35, Bukhārī 7, the Forty 3. Nor does a title in apposition to another prophet take «(ﷺ)»: three rows, Muslim «David, the Messenger of Allah», Abū Dāwūd «Harun the Prophet» (the one extra token left in each) and Bukhārī «Moses, Allah's Messenger», where the converter had added the «(ﷺ)» itself (the review of b495157 found the first and last).
  - The script counts «(ﷺ)» after another prophet or an angel, directly or after a title in apposition to him: **0 in every collection, in both modes.** Under `normalize` it finds no «Allah's Apostle» in any spelling and no double «(ﷺ)». Line breaks inside a token no longer hide it, because the text is collapsed first.
  - The first converter left 372 «Allah's Apostle» behind line breaks, about 545 case variants and 2 doubles, as the review of 64cdb52 found.
- **English against hadith-json**, for information only, with `normalize`; identical or identical but for spacing, of the entries paired by text:

  | Collection | Matching |
  |---|---|
  | Abū Dāwūd | 4,855 of 5,276 |
  | Ibn Mājah | 4,154 of 4,345 |
  | Muslim | 6,106 of 7,459 |
  | Nasāʾī | 4,739 of 5,767 |
  | Tirmidhī | 2,709 of 4,053 |
  | Bukhārī | 2,708 of 7,277 |
  | Riyāḍ | 6 of 1,896 |
  | the Forty | 4 of 42 |

  The differences were not all explained one by one. The kinds seen:
  - hadith-json adds «(ﷺ)» after «the Prophet» in Bukhārī;
  - it drops Riyāḍ's takhrīj and doubles its final stop;
  - it drops the Forty's bracketed words;
  - «Holy Prophet» (Muslim);
  - «[Abu 'Eisa said:]» (Tirmidhī);
  - Qurʾān references such as «[2:125]» (Ibn Mājah).
- **API requests in step 1:** 8 for book names (`--fetch-books`), and 2 more on 2026-12-02 by hand from this session (Bukhārī 9, Nasāʾī 3966), to see the live text. All were sent with the key, to api.sunnah.com only.

#### Step 2's decisions (2026-12-02, after the `torjuman-storage` review of its design)

- **No DB_VERSION change.** New optional fields on stored objects and a new value kind in the existing `qulEntries` store touch no key path or index (trap 6). Check D came out identical to its record, version 13, no re-baseline.
- **The `num:` row** (`HadithNumbers`, `v: 1`, key `num:<slug>`) is written beside the rows and the index, before the resource row, and **outside `entries`**. So `entryCount` stays the number of ḥadīth rows, which the readers that build `slug:1` … `slug:N` need. It is built from the positions the reader gives the entries, never read from the file.
  - It is derived data. Step 3 must treat a missing row, or one of another `v`, by rebuilding it from the entries' `sunnahNumber` or falling back to position numbering, and never fail.
- **Refused until step 5 (NEW):** a converted file for Bukhārī, Muslim, Tirmidhī, Abū Dāwūd, Nasāʾī or Ibn Mājah. Importing one reorders the positions that the owner's `hadithConfirmations` and reused excerpts name, and carrying them across is step 5. The refusal says so. Riyāḍ and the Forty are accepted, since their positions are their numbers in both datasets. Step 5 removes the refusal. (Corrected at step 5's review, by scripts/measure-sunnah-carry.ts: Riyāḍ's position is its number in both datasets for 1,894 of 1,896 rows; hadith-json has 123 and 132 in each other's place. The Forty: all 42.)
- **The newest import of a collection is used** (`hadithResourceFor`, by `importedAt`), at the five places that picked one: hadithJson.ts, excerptUnits.ts, hadithShortQuote.ts, hadithTextIndex.ts and Settings. Before this they took the first by name. A sunnah.com import («… — sunnah.com (dump of …)») sorts after the hadith-json one it replaces, so a tab killed during the replacement would have left the old copy in use for good.
- **The reader refuses** a converted file whose sunnah.com fields are of the wrong kind, whose `urn` is missing or shared by two rows (step 5 matches confirmations by it), or whose `matnSpan` runs past the text.
  - The map's values cannot fall outside 1…N, because they are the positions themselves.
  - A row with no number (Nasāʾī's 2) is allowed (Q11) and counted in the inspection's details.
- **No `sunnahLength` field.** The dump's counts equal the registry's `length` for every converted collection. The converter checks its own expected counts.
- **Between builds:** an older build (main) given a tablet with a sunnah.com Riyāḍ or Forty reads it as hadith-json by position, which is the same numbering for those two. The whole-tablet transfer does not refuse it, since the schema version is unchanged. The work backup, the per-book transfer and shared chapters do not carry `qulResources`/`qulEntries`.
- **B:** the main chunk grows 3.0 KB (1,016,600 → 1,019,630 bytes), over the ±2 KB line. It is the reader's checks and messages; there is no new chunk.
- **The measurement still reads all eight files:** `readHadithJson` takes `{ measureOnly: true }`, which only scripts/measure-sunnah-dump.ts passes, so a new dump can be measured before step 5. Design 6's "accepted by today's reader" now means "accepted by the import" only for Riyāḍ and the Forty.
- **For later steps** (the review of 301817e):
  - A sunnah.com import is still labelled as hadith-json where it is shown: choices carry `source: 'hadith-json'`, and the sheet says «sunnah.com (via hadith-json)». **Step 4** changes that label for a sunnah-numbered resource.
  - `sourceUpdatedAt` is '' when a file has no `dumpUpdated`. **Step 6** treats '' as an unknown age, not as old.
  - The refusal rests on `metadata.source` alone. A converted file whose marker was removed by hand reads as hadith-json, by position.

#### Step 3's decisions (2026-12-02)

- **How an import numbers** (`HadithNumbering` in hadithJson.ts): `kind` 'position' for a hadith-json import (the cited number is the position, and 135's mapping applies on top), 'sunnah' for a dump import (the cited number goes through `num:`). Two questions are asked of it:
  - `positionsOf(n)`: the positions a cited number names, ascending («8» → «8 a» … «8 e»).
  - `landing(n)`: where the number lands (`at`, its first position) and the stretch of positions for the numbers n−10 … n+10. It is one stretch because the converter writes positions in sunnah.com's number order.
- **The number path** (`findLocalHadith`) reads the cited number's chains and its neighbours' in sunnah.com's numbers. It chooses with `chooseAmong`, of which `chooseCandidate` is now the one-entry-per-number case. That it behaves as before rests on `chooseCandidate`'s earlier V checks still passing and on the review's reading, not on a check of its own. Among the rows of one number, the best-agreeing is taken, the first on a tie. `offset` is then counted in sunnah.com's numbers.
  - **A short quotation** must be in no neighbouring number, and a row the cited number itself names is not its neighbour: «100, 101» is named by 100 and 101, so it is in both. Of the rows of the cited number, lettered chains («8 a», «8 b») are one ḥadīth, and the first that holds the phrase stands for it. Two rows with the same number (sunnah.com repeats some: the plan's Risks) are two ḥadīth, and a phrase both hold proves neither. Both are in H (review of a2b94a5).
- **The text search's hint** (`numberHintFor`, hadithText.ts) carries the landing for a dump import. The hint is `inDatasetNumbering`, so a family is proved by a member within the stretch, as Riyāḍ's are, and copies are ordered from `at`. A number none of whose ±10 is in the import gives no hint. One that is absent itself but has neighbours lands in the middle of their stretch. A hadith-json import's hint is unchanged: the registry's citability, and 135's window with `tiebreak`.
- **The short quotation's window** is drawn by `findShortQuote` around the landing for a dump import, and returned as `ShortQuoteSearch.window`. `distance` is counted from `at`, and the card's "confirmed" test uses the returned window. `citedWindowFor` itself is unchanged. For a dump import its answer is replaced by the landing's, and is left in place only on answers that read no window.
- **`numberBreaksTies(slug, numbering)`** is false for a dump import: its numbers line up by construction, so Q3 of the short-quote plan stands for it.
- **Citable, per import and per entry.**
  - `numbersCitable(slug, resource)` is the plan's helper. It answers for a sunnah.com import of any collection, and otherwise from the registry. It is used where only the import is known: `citedElsewhere`, `numberHintFor` for a hadith-json import, and the default of `hadithNameForPart`.
  - Where the entry is in hand, `entryCitable(slug, entry)` is asked instead. An unnumbered row of a dump import (Nasāʾī's 2, Q11) has nothing to cite, and an entry carries `sunnahNumber` only from a dump import. This covers `findLocalHadith`, the text, short-quotation and context paths' references and names, `describeCandidate`, `hadithChoiceFor` and the sheet's `LocalEnglish`.
- **Missing or old `num:` row.** A missing row, or one of another `v`, is rebuilt in memory from the entries' `sunnahNumber` and never written back. If rows are lost too, the import resolves no number (`UNRESOLVED_NUMBERING`). That is not remembered, so the next lookup tries again, and it never throws. It is not position numbering, which in six of the eight collections would send a number to another ḥadīth. This replaces step 2's "or falling back to position numbering".
- **Left on the registry** (corrected after the review of a2b94a5):
  - **On purpose:** enrich's `isNonCitable` and HadithSheet's `scopedMiss`. Both concern how the book's own printed numbers are routed to sunnah.com (a sharḥ of one of the six books sends none), not what the import can cite. Changing that routing is not in this plan. The same holds for `sharhCollectionFor` in hadithJson.ts, which the 28 did not count.
  - **Until step 4:** modelWording's `hadithName`. It names a stored segment, which carries no entry to ask. Names are step 4.
  - **Until step 5:** translationSteps.ts's `hadithInPassage` reads `numbersLineUp`. A dump import lines up by construction, but the registry says Muslim's and Bukhārī's do not, so in a sharḥ of either the passage's ḥadīth would silently not be looked up. Unreachable while the refusal stands; **step 5 must make it ask the import.**
  - **Until step 5, outside the 28:** hadithJsonReport.ts (`matchBookAgainstCollection`, `classifyMiss`, from Settings) compares the book's printed numbers with positions. That is right only for a position import, or for Riyāḍ and the Forty. **Step 5 must resolve them through the numbering.**
- **The printed number is still the position.** `${collection}:${entry.number}`, `hadithNameForPart(…, entry.number, …)`, `describeCandidate`, `hadithChoiceFor`'s name, and the sheet's number and link all print `entry.number`. That equals sunnah.com's number for Riyāḍ and the Forty, the only dump files the import accepts. **Step 4 must switch every one of them to `sunnahNumber` before step 5 lifts the refusal.** Check H's step 3 section notes where its names show positions.
  - Step 4 must also change excerptUnits.ts's `choiceEntry`, which reads «Name N» back as position N. It is listed only under step 5 in the Steps table.
  - Step 4 must also decide how to print an entry whose `sunnahNumber` has a form `citedNumberKeys` does not read. `entryCitable` calls it citable, but no citation can resolve to it. (Step 4 found 27 such rows and now reads them all: see its decisions.)
- **B:** the main chunk grows 3.0 KB (1,019,630 → 1,022,631 bytes, after the review's fixes), over the ±2 KB line. It is the numbering helpers, `chooseAmong` and the hint's landing; there is no new chunk.
- **Checks:** V 1463/1463 (8 new); H 407/407 (25 new, «sunnah step 3»: a synthetic Muslim laid out as the converter writes it, with an introduction, chains, a paired row and a repeated number, so no cited number is its position); D and P identical to their records; L holds.

#### Step 4's decisions (2026-12-02)

- **How an entry is cited** (`hadithCitation`). The forms were checked on sunnah.com in the browser on 2026-12-02:
  - «8 a» is cited «8a» and linked `muslim:8a`; the page is «Sahih Muslim 8a».
  - «5208, 5209» is cited **«5208, 5209»** and linked `bukhari:5208`. That is how the page names and links it. **This departs from Design 4**, which had «5208» alone: a reader who cited 5209 should find it in the name.
  - «Introduction 9» is named and **not linked**. The site addresses its introduction by narration count (`muslim/introduction/8` is «Introduction 9»), which the dump does not give.
  - **The dump's other forms** (corrected after the review of c3066df). "None in the 2026-06 dump", said in steps 2 to 4, was not measured, and it was false. The step 2 reader read no number at all for 27 rows of Bukhārī and Muslim, so a citation of, for example, Bukhārī 5710 could not reach its row. `readSunnahNumber` now reads every form in the eight files (measured: 0 unread), and `HADITH_NUMBERS_VERSION` is 2, so a `num:` row of 1 is rebuilt in memory. Each form was checked on sunnah.com:
    - «546 b-d», «715 aa», «884 b, c», «1206 b,c»: named as the site names them («546b-d», «884b, c»), and linked by the first number and letter (`muslim:546b`, `muslim:884b`), which opens them. «402b», a letter with no space (Muslim 119 rows, Tirmidhī 31, Bukhārī 26, Nasāʾī 8, Ibn Mājah 2), is the form of «8a» and was not opened itself.
    - «5709-5712», «3006-3014»: every number of the range is cited to the row. **Not linked**: `bukhari:5709` opens its row, but `muslim:3006` is not found and `muslim:3006-3014` opens an unrelated page (598a-b), so no range link is trusted.
    - «1697/1698 a», «2934/2935»: both numbers cited to the row. **Not linked**: no URL form was found (`muslim:2934` is the row «2934 a», another ḥadīth).
    - Unlinked, then: Bukhārī 4 rows, and Muslim 89 rows (83 introduction rows, 1 range, 5 with a slash). Every other row of the eight collections has a link.
    - A form not read at all (none now) is printed as given and not linked. This settles step 3's open note.
  - A hadith-json Riyāḍ or Forty entry is cited by its position, as before. `entryCitable` is now `hadithCitation(…) !== null`.
- **Every printed number switched**, as step 3 listed them:
  - the card's reference (`muslim:8a`), part names, `describeCandidate`, and `hadithChoiceFor`'s name;
  - the sheet's `sourceUrl` and the device's names (`localEnglish` in HadithSource.ts).
  - The sheet's record keeps the book's own number where the query had one (a parsed reference wins, as before), and the sheet shows neither that number nor the link today.
- **`HadithChoice.at`** holds the position of a candidate whose name carries a number other than its position («Ṣaḥīḥ Muslim 8a» is one of several positions under 8). `choiceEntry` reads it, so the excerpt still finds its entry. `position` keeps its meaning: the shown position of an entry that is not citable.
- **Attribution.** English from the dump is attributed «sunnah.com (data dump)» (`SUNNAH_DUMP_ATTRIBUTION`, `importedAttribution`). An optional `fromDump` on the segment, its `wholeHadith`, a choice, the sheet's record and the device's `VerifiedHadith` carries it.
  - It is set where an entry's English is taken: `identified()` (every card path that shows imported English passes through it), `hadithChoiceFor`, and `localEnglish`. `fromSunnahDump(entry)` is `urn` present, which every dump entry has and no hadith-json entry does.
  - It is an optional field on stored shapes, with no schema change (D identical). A card made before this, an older build, or a copy that drops unknown fields shows «via hadith-json».
- **Grade** (Q5):
  - The card's note gains «Grade (sunnah.com): Sahih.», added in `identified()`.
  - The sheet shows the same line from `HadithRecord.sunnahGrade`. That is not `grade`, which holds dorar's grading when there is exactly one.
  - Neither offered candidates nor the on-device cut show it.
- **modelWording's `hadithName`** reads every form `hadithCitation` prints («muslim:8a», «…:715aa», «…:546b-d», «…:884b, c», «…:5208, 5209», «…:5709-5712», «…:1697/1698a», «…:Introduction 9»), and shows the number for a `fromDump` segment. The slug pattern is unchanged (`[a-z-]`), so a Forty reference still shows as it stands, as before.
- **Left for step 6:** the Settings texts that name the hadith-json attribution: HadithJsonResources.tsx, and the source's note in HadithSource.ts (`HADITH_SOURCES`, «hadith-json (local)»).
- **No link is shown today.** The card's reference is plain text, and the sheet renders neither the record's number nor `sourceUrl`. So Design 4's «linked to `muslim:8a`» is met only in the record that the sheet holds. Showing a link is not in this plan.
- **For step 5** (the review of c3066df):
  - Some numbers are each given to two rows: 55 numbers in Tirmidhī (for example 391 and 945), 8 in Ibn Mājah (for example 1928 and 2464) and 3 in Nasāʾī (Part 1 report, the table of repeated numbers). The two candidates of such a number now get the same name, with no `position`. `confirmedChoice` matches on name and position, so it would take the first of the two. Step 5 must put `urn` on `HadithChoice` and match by it.
  - An older build ignores `at`. Its `choiceEntry` would read «Ṣaḥīḥ Muslim 8a» as nothing, and «Ṣaḥīḥ Muslim 50» as position 50. `excerptForChoice`'s check that the excerpt lies in that English keeps a wrong entry's excerpt from showing.
- **Left for step 5:** `excerptKey`.
- **B:** the main chunk grows 1.8 KB (1,022,631 → 1,024,490 bytes, after the reviews' fixes).
- **Checks:**
  - V 1474/1474 (11 new, the dump's other forms included) and H 416/416 (9 new, «sunnah step 4», on step 3's synthetic Muslim, with a grade on «8 b»).
  - D and P identical to their records; L holds.
  - U: every DOM capture matches its record. The PNGs fail as always on this PC, which is the known renderer difference.

#### Step 5's design (2026-12-02; revised after the `torjuman-storage` review, before any code)

Design 5, made concrete, with what steps 3 and 4 left for it. The storage review found the first draft "sound with changes": two rules could have pointed a confirmation at another ḥadīth, and the rewrite was not atomic. This is the revised design.

**Stored shapes.** Optional `urn?: number` on `HadithConfirmation` and on `HadithChoice`, set from a dump entry.
- These are new optional fields on stored objects, with no key path or index, so no DB_VERSION change (trap 6).
- The work backup, the whole-tablet transfer and shared cards keep them: each copies rows raw, as the review found, citing file and line.

**Matching** (`confirmedChoice`; the review's cross-line rule was refuted by measurement, below):
- **Both the row and the choice carry `urn`:** they match when the `urn`s are equal. That tells apart the two rows of a repeated number (Tirmidhī's 55 numbers and the others).
- **Exactly one carries `urn`:** no match. The storage review proposed matching Riyāḍ and the Forty by name across this line. Step 5's measurement refuted it: hadith-json has Riyāḍ 123 and 132 in each other's place, so «Riyāḍ aṣ-Ṣāliḥīn 132» on a card made before is the dump's 123. So a confirmation carried into a dump import does not show on a card made before the re-import, in any collection; that card keeps its own pick, and a new or retranslated card shows it. It may lose a confirmation on an old card, never mis-point one.
- **Neither carries `urn`:** name and position, as today.
- So a migrated row of an unnumbered Nasāʾī entry («a ḥadīth of …» at a dump position) never confirms an old card's choice at the same hadith-json position, and a restored older backup's rows (no `urn`) never confirm a dump card.
- The writer (useTranslator's pick) copies `urn` from the choice.

**Carrying rows across a re-import.** For each confirmation whose name names this collection («X …» or «a ḥadīth of X»):
1. **Find what it confirmed:**
   - **A row with `urn`:** the new import's entry with that `urn`, which needs no text, since the urn is stable across dumps. Otherwise the old entry with that `urn`, found by scanning the newest other import of the collection.
   - **A row without `urn`:** the old entry at its `position`, or at the number in its name for Riyāḍ and the Forty only. It is read only against a position-numbered (hadith-json) import of the collection that is still present, the newest such.
   - **Anything else is left as it is** and counted «left unchanged». It is never read against another numbering: a hadith-json position read in a dump import names another ḥadīth. Under the matching rule it can confirm only the old cards it came from.
2. **Pair the old entry by text** into the new import with Part 1's four-word vote:
   - Every four-word run of the `letterFold`ed Arabic votes for the new entries that hold it.
   - The top entry must hold ≥ 60% of the old entry's runs.
   - On a tie at the top (verbatim repeats), the one with the same English is taken, else the one at the old entry's position.
   - Measured on the real files with the rule as shipped (`npm run measure:sunnah-carry -- hadith-json local-data/sunnah/converted-normalize`, which runs the app's `pairByText`, 2026-12-02). Every entry pairs except:
     - hadith-json → dump: Nasāʾī 1 (position 5623);
     - dump → hadith-json: Muslim 1, Tirmidhī 3 and Nasāʾī 1.
   - Paired to the same position: Bukhārī all 7,277, so its order is the same in both. Riyāḍ 1,894 of 1,896, Abū Dāwūd 5,273, Nasāʾī 5,765, Ibn Mājah 3,869, Tirmidhī 3,539, Muslim 65.
   - Where those near-same-order collections pair elsewhere, the measurement shows mutual swaps: Riyāḍ 123↔132, Abū Dāwūd 3649↔3650 (and 3034→3035), Nasāʾī 3730↔3731.
   - The earlier figures (100 ties at the top, 48 settled by English) came from a throwaway probe and are superseded by these.
   - The runs are built for the few rows being carried, and the new entries are scanned once. No index of the whole collection is held.
3. **Rewrite** the row's `name`, `position` and `urn` as `hadithChoiceFor` would name the new entry, using one shared helper. A new entry with no `urn` removes the field. The row keeps its key, book, block, quote and `confirmedAt`.
4. **Drop** a row whose old entry was found but did not pair (Q8). It is deleted and counted, never pointed at a guess.

**Order and atomicity:**
1. The carry plan (the vote and the new rows) is computed inside the import's `try`, before the resource row. A failure there takes the existing rollback, and nothing else is touched.
2. Then `putQulResource`.
3. Then one `readwrite` transaction (`rewriteHadithConfirmations`) applies each change only if the row still equals what was read: same `confirmedAt`, `name`, `position` and `urn`. A row a second tab changed, deleted, or whose book was deleted is skipped and counted, never brought back. If the transaction fails, nothing was written: the new resource is deleted and the error shown, so the old import stays in use.
4. Only then are the old imports deleted.

The rewrite is all or nothing. Two windows remain:
- If the tab dies **between the resource row and the rewrite**, the new import is in use, the rows are not carried, and the old import remains. That is safe under the matching rule, and the next import of the collection carries them, while the old import is still the one replaced.
- If it dies **after the rewrite and before the old imports are deleted**, both imports remain, the newest is used, and the rows already match it.

A work backup taken meanwhile is one readonly transaction, so it holds either all of the change or none.

**Adapter:**
- `listHadithConfirmations()`: all books, a `getAll`. Rows of books not on this device are kept by a work restore and carried too.
- `rewriteHadithConfirmations(changes)`: one transaction, compare-and-set, returning `{ written, skipped }`.
- Both live in idbWork.ts, with `IdbStorageAdapter` delegates. ShareStorageAdapter answers `[]` and ignores the rewrite.
- No store, index or key path changes.

**The import screen:**
- When the collection has confirmations, the inspection says how many will be carried and suggests a work backup first, since a drop cannot be undone otherwise.
- After the import, the status says how many were carried, dropped and left unchanged.

**Limits, said in the plan and the PR:**
- **Remove, then import, carries nothing.** With no old import present, Muslim's rows keep hadith-json positions and stay unconfirmed. Replace a collection by importing over it.
- **Restoring an older backup after the migration** puts the pre-migration rows back. They confirm only old cards (no row without a `urn` confirms a dump card, Riyāḍ included). They are carried again only if a hadith-json import of that collection is present: import the hadith-json file, then the dump.
- **Between builds:** with the refusal lifted, a whole-tablet transfer to an older build (schema 13 = 13) is not refused. That build reads a dump Muslim or Bukhārī by position, with 135's mapping. Its confirmations stay safe: it ignores `urn`, «Ṣaḥīḥ Muslim 8a» never matches its choices, and Nasāʾī's unnumbered rows refer to the same dump positions. One narrow path is not safe: a confirmation made **on** the older build of a dump Muslim is a row with no `urn` at a dump position. Back on this build it is left, and it can then match an old hadith-json card's choice of the same name and position.

**What steps 3 and 4 left for this step:**
- `excerptKey` keys a dump entry by `u<urn>`.
- `hadithInPassage` takes the import's numbering.
- hadithJsonReport.ts resolves the book's numbers through `hadithNumberingOf` and `chooseAmong`, and `classifyMiss` takes the numbering.
- **The refusal is lifted:** `SUNNAH_DUMP_ALLOWED` goes, and with it `measureOnly`.

**Checks:**
- **D:** a new scenario with synthetic text, built from an inspection made directly:
  - a hadith-json Tirmidhī and Riyāḍ;
  - rows that pair, rows that drop, a row of another collection, and a row of a book not on the device;
  - a dump re-import that reorders, with a repeated number;
  - a row with no `urn` left untouched before a dump-to-dump re-import with altered text, carried by `urn`;
  - a work backup round trip;
  - a keyed assertion that no carried row names an entry whose Arabic differs.

  `before-init`, `family/hadith-confirmations` and `share-adapter` gain the two methods. The re-baseline changes exactly those three and the new scenario; `syntheticRows` is unchanged.
- **V:**
  - the in-memory import fake gains the methods;
  - `confirmedChoice`'s three cases, including the unnumbered-Nasāʾī collision and Riyāḍ across the `urn` line;
  - `excerptKey`;
  - the refusal gone.
- **H:** the report and `hadithInPassage` on the synthetic Muslim.

#### Step 5's results (2026-12-02)

Built as the revised design says. Where the code settled a detail:
- **The carry** is `planConfirmationCarry` in a new retrieval/hadithCarry.ts. `commitHadithJsonImport` runs it inside its `try` and writes it with `rewriteHadithConfirmations` after the resource row.
  - The import now returns `HadithJsonCommit`: the resource plus `confirmations: { carried, dropped, left, skipped }`.
  - The stored resource row is unchanged.
  - Settings shows the counts (`confirmationsCarriedNote`), and before import says how many confirmations the collection has, suggesting a work backup.
- **One naming helper**, `choiceIdentity` (hadithChoices.ts), names a card's choice and a carried row, so they cannot differ. `namedCollection` reads the collection from a name. `confirmationNames` is the matching rule, and `confirmedChoice` uses it.
- **Lifted:** `SUNNAH_DUMP_ALLOWED` and `measureOnly` are gone. The measurement script reads every file as the app does.
- **D** was re-baselined with `--write`. The record changed in exactly `family/before-init` (methods covered 94 → 96), `family/hadith-confirmations`, `share-adapter` and the new `hadith-carry`; every other scenario and every bundle schema came out identical. A second run is identical to the new record.
  - `hadith-carry` records:
    - hadith-json to dump: carried 2 (one of a book not on the device), dropped 1, left 1;
    - another collection's row untouched;
    - every carried row naming the very text its old row confirmed (`carriedTextsAgree`);
    - dump to newer dump with every text altered: carried by `urn`, with the old card's position row left;
    - the work backup restoring the `urn`s.
  - The family shows the compare-and-set on the real store: a stale row skipped, and a row deleted with its book not brought back.
- **V** 1483/1483 (9 new; the last added at the review): the carry on a synthetic Tirmidhī and Riyāḍ, both tie rules, the matching rule's cases (the unnumbered-Nasāʾī collision among them), a repeated number picked by `urn`, `excerptKey`, and the refusal lifted. **H** 418/418 (2 new): `hadithInPassage` for a dump import, and the Settings report reading Muslim through `num:` (by number, a neighbour, and a drift of −11 in sunnah.com numbers).
- **B:** the main chunk grows 4.9 KB (1,024,490 → 1,029,502 bytes after the review's fixes), over the ±2 KB line: the carry, the two adapter methods and the Settings notes. There is no new chunk.
- **Unchanged:** P is identical; U's DOM captures all match (PNGs as always on this PC); L holds; T ok.
- **For the PR:**
  - the between-builds note, including the narrow path above;
  - "remove, then import, carries nothing";
  - after a hadith-json-to-dump re-import, cards made before it no longer show carried confirmations, in any collection: each keeps its own pick, and new or retranslated cards show them;
  - the owner's tablet check M before tagging.
- **The review of 6173594** (PASS WITH NOTES), and what was done:
  - An entry under four words now pairs by identical folded text; before, it was dropped even on re-importing the same file.
  - Only the old entries wanted are kept when an old dump is read for `urn`s, not the whole import.
  - `pairByText` is exported and measured by the new script, in both directions.
  - The tie fallback looks among the English matches first.
  - The cross-line matching rule was removed after the measurement (above).
  - The counts' overlap (a skipped row is also counted in `carried` or `dropped`) is documented on `HadithJsonCommit`.
  - Comments corrected.
  - For step 7: scripts/repro.mjs calls `hadithInPassage` without the numbering, so the harness differs from the app for a dump import until step 7 passes it.
- **Builds of steps 2 to 4:** a confirmation made on one with a dump Riyāḍ or Forty imported has no `urn` and names the dump's number. For Riyāḍ 123 and 132 that is the other ḥadīth's hadith-json position, so it can be read at the wrong position on a later carry, or match the wrong old card. Only if such a build was used with a dump imported (the owner to say), and only for those 2 of 1,896.
- **Not measured:** the carry's memory and time on the tablet (Bukhārī: about 7,500 entries' four-word runs, built after the index build with no progress shown), and that `urn` is stable between dumps (sunnah.com's id; assumed).

#### Step 6's decisions (2026-12-03)

- **The age is the copy's, counted from the conversion** (`sourceConvertedAt`), not from `sourceUpdatedAt`. **This departs from Design 7 and the Goal**, which say "the dump's age". The dump's dates are sunnah.com's last edits to each collection, measured in the 2026-06 dump: the Forty 2020-12-10, Riyāḍ 2025-04-27, Ibn Mājah 2025-11-28, Tirmidhī 2026-02-07, Muslim 2026-05-21, Abū Dāwūd 2026-05-27, Nasāʾī 2026-06-01, Bukhārī 2026-06-17. Counted from them, every collection would be "over 30 days old" on the day of download, and the Forty for good. sunnah.com's terms ask that the offline copy be refreshed, so the copy's date is the one to count from.
  - The file states when the converter ran (`metadata.convertedAt`, written since step 1), which is the nearest date to the download that a file carries. It is not the download itself: converting an old download gives a fresh date.
  - The gzip header of the owner's `HadithTable.sql.gz` says sunnah.com built the dump on 2026-06-19; the owner downloaded it on 2026-12-01. So a fresh download can be the same dump; the copy is refreshed all the same. The converter does not record the gzip date (that would change step 1's file); the source line shows the newest change instead.
- **Stored:** `QulResource.sourceConvertedAt`, optional, absent where the file does not state a date (or states one that does not parse). No index, so no DB_VERSION change (trap 6); D is identical to its record.
  - An import made with an earlier build of this branch has no `sourceConvertedAt`: its age shows as unknown until it is imported again. Nothing of this branch was deployed.
- **The rule** (`hadithImportSource`, hadithJson.ts):
  - whole days from the conversion to now, never below 0;
  - over `SUNNAH_REFRESH_DAYS` (30) is old, so day 30 is not and day 31 is;
  - an unknown date is an unknown age, never old (step 2's note on `sourceUpdatedAt` '' applied to the date now counted from);
  - a hadith-json import has a source and no age.
- **Settings → Ḥadīth English** (the heading drops «(hadith-json)», the button reads «Import ḥadīth file»):
  - the intro names both kinds of file, each with its attribution, says the dump has no Mālik and that Aḥmad stays on hadith-json (Q10), and that importing a collection again replaces it whichever kind each file is;
  - each import gets a source line: «Source: hadith-json.», or «Source: sunnah.com data dump, newest change 2026-06-17. Converted 2026-12-02 (1 day ago).», with «: over 30 days old.» in amber past the line;
  - when any import is past the line, one note says what sunnah.com's terms ask and how to refresh: download in the browser, `node scripts/sunnah-dump-convert.mjs <dump.sql.gz> <folder>` on the PC, import each file here; confirmations are carried; nothing is fetched;
  - the inspection names the conversion date, or says the file states none.
- **The ḥadīth source picker** (`HADITH_SOURCES`): «hadith-json (local)» is now «Imported files (local)», and its note names both kinds and both attributions. The id is unchanged, so a saved choice holds.
- **Left as they are:** the sheet's two prompts that say «import … the hadith-json file» (HadithSheet.tsx). They are still true, and a dump file is one more way; the sheet is not in this step's files.
- **scripts/repro.mjs** finds the section and the button by their new names (three strings). Step 7 runs it.
- **B:** the main chunk grows 2.7 KB (1,029,502 → 1,032,310 bytes), over the ±2 KB line. It is the section's text and the age rule; there is no new chunk.
- **Checks:**
  - V 1491/1491 (8 new): the rule's cases, including the Forty's 2020 date with yesterday's conversion, and the reader and import keeping or refusing the date.
  - H 418/418; D and P identical to their records; L holds; T ok.
  - **U:** the seed now holds a fresh dump Forty (converted 2 days before the pinned clock) and a dump Bukhārī converted 40 days before, so the amber line and the note are captured. The capture waits for the note.
    - 14 `.html` lines of the manifest were rewritten by hand from this run: the section's capture, the source picker's, and the four whole-tab captures that hold them, at both sizes. The heading's new name renames `settings--hadith-english-hadith-json` to `settings--hadith-english`.
    - Every `.html` matches on a second run. The PNGs fail as always on this PC. Of the changed captures only `settings--hadith-source` has PNG lines (both sizes), and they still hold the old picture; the others had none before. **Owed:** a container `--write-manifest` to record them.
- **The review of b2c26f0** (PASS WITH NOTES), and what was done:
  - The date and the age are both local calendar days now, so «Converted 2026-12-02 (1 day ago)» cannot read «(today)» beside yesterday's date. A check covers it.
  - The refresh note gives `--books <books.json>`: without it a new folder gets «Book n» chapter names.
  - The texts no longer overstate: a grade «where sunnah.com gives one» (Riyāḍ and the Forty have none); confirmations carried «where their text is found»; the picker's note says the dump covers all but Mālik and Aḥmad.
  - A dead fallback removed, a typographic apostrophe, and this list's PNG sentence corrected.
- **For the PR:** the age departs from Design 7's wording (above), for the owner's OK; the U PNG lines are owed.

#### Main merged in, and FOUND_ISSUES 149–151 (2026-12-03, the owner's order with step 7)

- **Main merged** (fix batches 3 and 4, the faster import, Settings in tabs; DB_VERSION 14 is main's, and this branch adds no store or index). Both sides kept wherever they met. The branch's import numbering now reaches main's moved `cloudTranslation.ts` (Reading mode's quick translations too), and main's vowelling on cards cites a dump entry by sunnah.com's number and labels it «sunnah.com (data dump)» (`SegmentVowelling.fromDump`). D re-baselined (methods covered 99 + 2); P identical.
- **149** (Muslim's numbers without their letter, and the Forty): **fixed for a collection imported from the dump.** The import answers both by sunnah.com's numbers, offline. The card asked sunnah.com by the cited number before reading the import (found by the review of 30cd2f8), and the sheet asked it whenever the import found nothing (found by the review of 3390d8f), so both still spent requests on 404s. Neither now asks sunnah.com for a collection whose newest import is the dump, as for Mālik and Aḥmad; the card no longer sends the reader for a key there. The sheet still asks when sunnah.com is the chosen preferred source. A refresh of a cached record is unaffected. Left: a collection on hadith-json's file or not imported.
  - What this gives up for the dump's collections: sunnah.com's later edits to the English (step 1 measured them in 7 of 21 saved answers; Settings shows the import's age), and sunnah.com's full Arabic, so a segment keeps the book's. A dump import whose `num:` row was lost gets neither the import's answer by number nor sunnah.com's.
- **150** (a ḥadīth tapped before the key was set): **moot with the dump imported**, by reading: the sheet lays the import's English over the cached record.
- **151** (sunnah.com English outside the ḥadīth cache): two of three parts fixed. A share visitor's refetch is kept in memory for the visit (`ShareStorageAdapter.putHadith`). A record whose date the old dorar merge reset (before 2026-12-03) is refreshed once. **Left for the owner:** the English copied into cards, backups and shared chapters (DECISIONS, "sunnah.com dump import, 2026-12-03", item 3).

#### Step 7's results (2026-12-03)

- **scripts/repro.mjs:**
  - `--hadith-dir <dir>`, repeatable; each folder imported in turn, so a later folder's file replaces the earlier import of its collection, as Settings does.
  - It waits for a new resource id, not a higher count, because a replacement leaves the count unchanged.
  - It opens main's Settings tabs (Data for books and the backup, Library for the ḥadīth files).
  - It passes the import's numbering to `hadithInPassage`, as the reader does (step 5's note).
- **Before/after**, measured on the PC, `--no-paid`, the 34 ḥadīth cases of local-data/cases.json:
  - before: hadith-json's files only;
  - after: hadith-json's, then the eight converted files (`--hadith-dir ../hadith-json --hadith-dir local-data/sunnah/converted-normalize`).
  - The results stay in local-data/results/sunnah-before and sunnah-after.
  - **Outcomes:** the same. 21 pass and 13 fail before and after, every failure explained by its case.
  - **English:** 79 ḥadīth segments; none gained English, none lost it.
  - **50 segments changed** in reference, source, note or English text (46 without the text). Counted by a script over the result files, and recounted after the review of 3390d8f found the first count (33, from notes cut at 110 characters) short:
    - 20 now show a number where they showed only the collection's name: Bukhārī, Muslim and Tirmidhī, e.g. «Ṣaḥīḥ Muslim 8a» for the owner's Jibrīl card, which read «Ṣaḥīḥ Muslim» before.
    - 12 no longer carry «sunnah.com's … was fetched by its cited number, but its Arabic does not agree»: the card no longer asks sunnah.com for these collections (149's fix). None of the 12 had English before.
    - Eight take their English from the dump. Four show sunnah.com's grade («Grade (sunnah.com): …»); the four Riyāḍ ones have none, as the dump gives none. Two of the eight took it from sunnah.com's API before (older-07e2tr, segments 11 and 13 as the harness numbers them, the same English byte for byte); they now show the book's Arabic where they showed sunnah.com's. The other six took it from hadith-json's file.
    - Three ambiguity notes and four «closest» notes now name the numbers.
    - Five model references now read as the import's number (three of them takhrīj lists).
    - The four Riyāḍ segments show the dump's wording of the English.
  - **Requests:** the before run logged 11 failed loads (404) in the page; the after run logged none. The harness does not log their addresses; that they were sunnah.com's answers for numbers it does not serve is inferred, since the after run asks sunnah.com nothing for the eight collections. Both runs had the key from local-data/keys.json, injected as always; the before run's two API answers show it in use.
  - The after run had the card's fix, not yet the sheet's (below); the cases exercise the card only.
- **Checks on the final tree:**
  - V 1785/1785 (3 new: 149's card, twice, and sheet).
  - H 429/429.
  - D and P identical to their records; L holds; T ok.
  - U: only the branch's 14 intended `.html` files differ from main's capture on this PC, and their manifest lines match. The PNG lines are owed (a container `--write-manifest`).
  - B 1,116,401 bytes against main's 1,099,871, about +16.5 KB for the whole branch.
- **Main merged again** (7a35682: #52 the whole ḥadīth's Arabic, #53, #54 selection P1). #52's short-quotation route now takes the newest import (`hadithResourceFor`). A part on a card made before its collection was re-imported from the dump loses that Arabic, because its stored English is hadith-json's wording (README; the review of 7a35682). The checks at 7a35682:
  - T ok; L holds; V 1793/1793; H 429/429; D and P identical to their records.
  - U: every `.html` line of the manifest matches on this PC (194/386 files, as on main; the rest are the PNGs), and only the branch's 14 files differ from main's own capture here.
  - B 1,118,279 bytes against main's 1,101,769 at 1d5d57a (+16.5 KB).

### 7. Settings

Ḥadīth English lists each collection with its source and date: «sunnah.com dump, 2026-06-17» or «hadith-json». Past 30 days it says that sunnah.com's terms ask for a fresh copy monthly, and how to make one: download in the browser, run the converter on the PC, import here. Nothing is fetched. The tablet gets the files as it does today: file import, or the whole-tablet transfer.

### Layer edges

None new. The converter is a script. The `num:` rows and `numbersCitable` stay in `retrieval/`. Settings reads resources as it does. Checked with `npm run layers -- --check` per step.

## Steps

| Step | What | Files |
|---|---|---|
| 1 | The converter, and the measurement against hadith-json and the API (Design 1, 6). No app change. | `scripts/sunnah-dump-convert.mjs`, `scripts/sunnah-dump-text.mjs` (its text functions, shared with the measurement), `scripts/measure-sunnah-dump.ts` (`npm run measure:sunnah-dump`) |
| 2 | The reader and import accept a dump file; `numbering` and `sourceUpdatedAt` on the resource; the `num:` rows (Design 2, 3's index); the newest import of a collection is used. | `retrieval/hadithJson.ts`, `retrieval/hadithJsonImport.ts`, `types/qul.ts`; `hadithResourceFor` at excerptUnits.ts, hadithShortQuote.ts, hadithTextIndex.ts and `ui/settings/HadithJsonResources.tsx` |
| 3 | Cited numbers through `num:`; `numbersCitable(resource)` and, where the entry is in hand, `entryCitable` at 24 of the 28 sites (the rest stay on the registry, two of them until steps 4 and 5: step 3's decisions); 135's mapping kept for position imports (Design 3). | hadithJson.ts, enrich.ts, hadithShortQuote.ts, HadithSource.ts, hadithChoices.ts, hadithText.ts |
| 4 | Names, links, grades (Design 4). | hadithJson.ts, hadithChoices.ts, HadithSource.ts, enrich.ts, HadithSheet.tsx, TranslationCardView.tsx, modelWording.ts, excerptUnits.ts (`choiceEntry`, `shownExcerpt`), useTranslator.ts, segmentSelection.ts, types (entities, retrieval) |
| 5 | Confirmations across a re-import; `urn`; `excerptKey` (Design 5); `hadithInPassage` and hadithJsonReport.ts through the numbering (step 3's decisions); the refusal lifted. | hadithCarry.ts (new), hadithJsonImport.ts, hadithChoices.ts, hadithJson.ts, excerptUnits.ts, hadithExcerpt.ts, translationSteps.ts, useTranslator.ts, hadithJsonReport.ts, idbWork.ts, StorageAdapter.ts, IdbStorageAdapter.ts, ShareStorageAdapter.ts, types/entities.ts, ui/settings/HadithJsonResources.tsx; D harness and record |
| 6 | Settings: source and age (Design 7; the age counted from the conversion, step 6's decisions). | `ui/settings/HadithJsonResources.tsx`; `sourceConvertedAt` in hadithJson.ts, hadithJsonImport.ts, types/qul.ts; `HADITH_SOURCES` in HadithSource.ts; repro.mjs's two selectors; U's seed and manifest |
| 7 | The harness on converted files; before/after; README, DECISIONS, FOUND_ISSUES. | `scripts/repro.mjs`, docs |

One commit per step, `torjuman-reviewer` on each before the next. `torjuman-storage` reviews steps 2 and 5's plan before they are written.

## Checks

Per step: **T**, **B**, **L**, and the reviewer (**X**).

| Step | Checks |
|---|---|
| 1 | The measurement script's report, read by the owner. No app check applies. |
| 2 | **V**: new section, a synthetic dump-shaped file (no real text) imported, inspected and refused for the right reasons. **D**: unchanged, version 13, no re-baseline (no scenario writes the new fields; storage review). |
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
7. **Honorifics** rendered as the site renders them («(ﷺ)», «Messenger»), checked against hadith-json? *Recommended: yes. The raw tokens are what the dump holds, but not what sunnah.com shows.* — **Reopened after step 1** (its results, under Design 6): the site has no rendering rule to copy. The choice is now between:
   - `keep`: sunnah.com's text exactly as the dump has it, honorifics in its many spellings;
   - `normalize`: an edit by this app, recorded in the file's metadata. An honorific token becomes «(ﷺ)» only directly after a title of the Prophet; after another prophet, an angel or a pronoun it stays as the dump writes it (0 «(ﷺ)» after another prophet or an angel, counted). «Allah's Apostle», in any spelling, becomes «Allah's Messenger (ﷺ)».

   *Recommended: `normalize`.* It is closer to sunnah.com as it reads now (9 of 21 sampled identical, against 4). It changes only the honorific after a title of the Prophet and the title «Apostle», which sunnah.com itself has been changing to «Messenger». It leaves every other prophet's salutation and every pronoun's as written, so some tokens remain (Riyāḍ 371 … Bukhārī 7). The edit is recorded as the app's in the file's metadata (`honorifics: "normalize"`), so the source of the wording stays clear.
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
7. Honorifics rendered as the site renders them, checked against hadith-json. **Reopened 2026-12-02 by step 1's results, and answered the same day: `normalize`** (an honorific token as «(ﷺ)» only after a title of the Prophet, «Allah's Apostle» as «Allah's Messenger (ﷺ)»; recorded in each file's metadata). The converter's default; `--honorifics keep` stays available.
8. Old confirmations migrated by text at the re-import; unpaired ones dropped and counted.
9. `matnSpan` stored now, unused.
10. Aḥmad stays on hadith-json until its 15 unmatched entries are looked at.
11. Nasāʾī's 2 rows with no number are kept, with no `sunnahNumber`.
