# Scholar cards: who is the man this book quotes

Status: **approved by the owner on 2027-01-01.** PR 1 is #134; PR 2 is on
`claude/scholars-card`, on top of it.
Base commit: 2c5c187. Third of four parts: attributes (done), terms (done), **scholar cards**, colours.

While reading, the owner selects «القرافي» or «ابن عبد البر» and presses **Biography**. The first
thing in the sheet is who he was: school and year of death, then a line about him, his books, his
teachers and students. When a name fits several men, the sheet says so and lists them. No model and
no network are used.

The content is Yunus Blum's (ilmpath.xyz), who the owner says approves reuse: 693 men and women,
from the Companions to the 15th century AH, with Arabic names, 1,773 teacher links and works for 499.

**Done when**, on the tablet with the network off: in Bidāyat al-Mujtahid (21739) a selected name
opens the right card, in Study and in Reading mode; «القاضي» gives a list and no answer; and removing
the file in Settings takes every trace out of the reader.

## The starting idea, challenged

| Starting idea | Changed to | Why |
| --- | --- | --- |
| A new "Scholar" button on the rail | The Biography button that is there | It asks the same question, and the rail is full at 600 px. It also works when no biography book is imported |
| Mark the names in the text | No new mark | In Bidāyat al-Mujtahid 44% of the paragraphs name one of these men. Colours are the next plan |
| Match the names as Yunus writes them | A hand-made list of 463 short names, besides his full ones | Books write «الباجي», his file «أبو الوليد الباجي» |
| Use the author's year of death to rule out later men | Left out | It settled 11 of 38,870 names, and the app does not store the year |
| Show the creed label "with its source" | Under "More", with the sources of the whole entry | **The data has no source for the label itself**, see Risks |

## How it fits with what the app has

The Biography sheet shows two things today: the narrator card (Taqrīb, Itqān) and the entry in the
owner's own Siyar, Usd or Iṣāba. Both stay, unchanged, under the new card. The three differ:

- **Scholar card:** who he is, in a few lines, and the men after 700 AH, where Siyar ends.
- **Narrator card:** how reliable he is in ḥadīth.
- **Entry:** his life, in the book's own words.

The old lookup knows only the selected words. The new one also reads the paragraph, so it can tell
«مالك» the imam from «مالك» "owner". When the card is sure of the man, the sheet also offers to look
up his **full** name in the owner's books, since «القرافي» or «ابن شهاب» alone finds little there. It
still lists every entry and picks none.

## The trial

The rule was built on four books: 11250 (creed), 10649 (fiqh), 1711 (ḥadīth), 282 (uṣūl). The marks
and the fingerprint of the rule were then committed and pushed (684c4bf; pushed a few minutes after the
run, committed before it), and four other books were run once: 11257 (creed), 21739 (fiqh of all
schools), 12010 (uṣūl), 1673 (Fatḥ al-Bārī). Main text only.

| | What | Mark | Result | |
| --- | --- | --- | --- | --- |
| A | The app names one man, and he is the man meant | 95 of 100, no book under 22 of 25 | 97 (24, 24, 24, 25) | pass |
| B | 21739: the one named is one of the four imams, rightly | 49 of 50 | 50 | pass |
| C | Names of men in the file, labelled before seeing the answer: named rightly or offered in a list | 85% | 85 of 91 (93%); 78 named outright, none wrongly | pass |
| D | Name called unclear: the man is in the list, or the card says he may not be | 36 of 40 | 38 | pass |

- *A, the three wrong:* «عثمان البتي», a jurist of Basra, was taken for the caliph. Twice «أبو بكر»
  came out as two men although the rule called it settled.
- *C, the six missed:* «زيد» for Zayd b. Thābit (twice), «هشام», «الإسماعيلي», «سليمان بن حرب» and
  "Muḥammad, meaning al-Bukhārī". Coverage rests on few paragraphs: many of the 60 name nobody.
- *D passes partly by its wording.* In 27 of the 40 the man is really in the list. In 11 the only right
  part is "he may be someone else": often the word was no name at all («الحربي», the enemy).
- Roughly three names in ten that the 60 paragraphs hold belong to people who are not in the file, such
  as minor narrators. For them the sheet is as it is today.
- **Claude made the rule and judged the cases**; the owner has not checked them. All eight books are
  now spent for this question.

Traps the building books showed: «إنس» (mankind) for Anas, «على» for ʿAlī, «بريدة» the town,
«العيني» (an individual duty), «وبن قتيبة» for Qutayba, and «ابن كثير» the Qurʾān reader.

## What the owner sees

**One man.** The card:

1. Name in Arabic and English. **School, and death in both calendars:** "Mālikī · died 684 AH / 1285".
   A man who changed school shows both. Where the file is silent: "School not stated".
2. Yunus's line about him, and up to three works, the rest folded.
3. Teachers and students as buttons that open in place, with Back.
4. **"More"**, closed: the creed label, both sides with their references where the file has a dispute
   about him (16 entries), and the sources.
5. "Yunus Blum, ilmpath.xyz".

**Several men.** "This name is used for several men", each with school and year of death, and "It may
also be someone who is not in this list". Nothing is chosen. A tap opens a card.

**"Always, in this book"** (PR 3). In the list, one more tap settles a name for this book. It matters:
al-Nawawī writes «القاضي» 1,734 times, in the passages read for al-Qāḍī ʿIyāḍ, and Ibn ʿUthaymīn «شيخ الإسلام» 305 times.
It is kept on the tablet and can be undone in the same place.

**A name that only looks like one** («محمد» before ﷺ, «لا شريك له»): no card, the sheet as today.

## The file

- `npm run scholars` makes `torjuman-scholars.json` from Yunus's data and the list of short names,
  877 KB. It stops if a teacher does not exist or a short name has no man. The Prophet ﷺ, who
  stands at the root of Yunus's tree, is left out.
- Inputs and result stay in `/local-data/` and the project's private files, **never in the
  repository**; checks use invented men.
- Imported in Settings → Library beside Attributes and Terms, with preview, credit and Remove. A new
  kind in the same store: no new database version. It goes with a whole-tablet transfer, not with a
  work backup, and not with shared links.

## PRs, one at a time

1. **The file and the matcher.** Build script, `src/qul/scholars.ts`, `verify:scholars`. Nothing in
   the app calls it yet.
2. **Import, the card and the list in the Biography sheet.** Usable from here. The owner sees
   screenshots at both tablet sizes before it merges.
3. **"Always, in this book".**
4. **All scholars:** a list with search, by school and century. Small, and can be dropped.

Marks for these, set now:

| What | Mark |
| --- | --- |
| The app's matcher agrees with the trial on the eight books | the same men, or each difference explained |
| Faults found in the test are repaired only by naming less | no new man named in the four test books, apart from the left-out year of death |
| Looking a selection up | at most 50 ms on the PC (the trial: 4 ms a paragraph) |
| 30 random men of the file who died before 700 AH: the full name finds his entry in Siyar or Usd among the first three | 24 of 30 when he is in the book; if not, the offer is left out |

**PR 1's marks, 2027-01-01: all met.** The app's matcher was run beside the trial's rule (without the
year of death) over all the main text of the eight books, 159,929 paragraphs and some 217,000 names:

- **No new man is named**, in any of the eight. In 156,755 places both name the same man.
- «أبو بكر»: the trial could call it settled and still give two men. Six times, beside ʿUmar or ʿAlī,
  it is now the caliph alone, rightly in all six; 410 times it is now unclear.
- 61 other names are now unclear: nearly all a bare name with a nisba behind it, as «عثمان البتي».
- 502 are no name any more: «محمد ﷺ», «لا شريك له», and the prophets before ﵇.
- Left as tested, though too careful, since mending it would name men untested: «أبي موسى إلى» and
  «أبي موسى الذي» are unclear, because «إلى» and «الذي» look like a nisba.
- The slowest paragraph takes 3 ms in the cloud, all of Fatḥ al-Bārī 4 s. Not measured on the PC.

Yunus marks some teachers (`^`, `*`, `~`) and works (1, 2) and explains the marks nowhere that was
found. The file keeps them; nothing shown explains them until he says what they mean.

**PR 2, as built, 2027-01-02.** As described above, with these differences:

- **The full name is not looked up in the owner's books: it missed its mark.** Of the first 25 random
  men who died before 700 AH, at least eight who are in Siyar were not among the first three: al-Tirmidhī,
  al-Bazzār, al-Ḥākim, Ibn ʿAdī, al-Jaṣṣāṣ, al-Qushayrī, al-Samʿānī and Muslim al-Zanjī. Siyar writes their
  names in another order. Six misses were allowed, so the rest were not counted.
- The 37 teachers with a mark and the 17 works marked 2 are left out of the card. One such teacher died
  centuries before his student, and most of the 17 are said to be wrongly attributed.
- A name the words do not settle, of one man only («مالك»), says so and offers him as one who it may be.
- Biography is offered whenever the file is imported, also with no biographical work on the device.

Checks: `typecheck`, `build`, `layers`, `verify:scholars`, `verify:selection`, `verify:terms`,
`verify:attributes`, `verify:storage`, `verify:share` (the new kind must stay out of shared links),
`verify:contrast`; `verify:markup` if a shared piece changes.

**Only the tablet can show:** whether a two-word name is easily selected by finger; whether card,
narrator card and entry together are too long a sheet at 600 px; the import in DuckDuckGo; the card
with the network off. By adb over USB, with a synthetic book.

## For the colours plan

The matcher says which man and where, so the colours can use it: 50 of 50 imams were right. But in
21739 it leaves «مالك» unclear 539 times and names him 1,743 times, and those would stay
uncoloured. The colours need their own mark for what is missed, and a new test book.

## Left out of version 1

Any mark in the text; the tree itself; places and maps; "who refuted whom"; names in headings and
footnotes offered by themselves (selecting one still works); a man chosen by Gemini; adding men.

## Risks

- **Creed labels.** 334 people have a label other than "Salaf", 11 of them marked as disputed. Yunus
  gives sources for each person, not for the label. The card says "Sources for this entry" and does not
  claim more. The wording is his.
- **A wrong man looks as sure as a right one.** About 3 in 100 by the trial. The card always shows the
  year of death, which gives most mistakes away.
- **Short names were listed by Claude**, for the men these books quote. Others are found by full name.

## Decided and assumed

**The owner, 2026-12-30:** private file, never in the repository; Yunus credited on every card; school
and death first, the creed label under "More" with its source; colours come later.

**Assumed by Claude,** easy to change: the Biography button, no new one; all 693 are kept, Shīʿī and
other scholars included, each with his label; students do not get it; PR 4 is last and optional.
