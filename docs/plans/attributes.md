# Allah's attributes: what a verse proves, from inside the book

Status: **approved by the owner on 2026-12-30.** His answers of that day are at the end.
PR 1 of 4 is merged (#126), PR 2 is built.
Base commit: ac025d2 (main after PR 123)

While reading a sharḥ, the owner opens a paragraph that quotes a verse about one of Allah's
attributes. The app names the attribute, says in a line what it means, and shows what the Salaf
said about it, each quote with its book and page. No model and no network are used.

The content is Yunus Blum's work (ilmpath.xyz, "Every Attribute of Allah"): 68 attributes, 272
Quran proofs over 244 verses, 336 quotes grouped by school, 137 tafsīr notes. The owner says
Yunus approves reuse.

**Done when**, on the tablet with the network off: in Ibn ʿUthaymīn's sharḥ of al-Wāsiṭiyyah
(11250), a tap in Reading mode and a tap in Study both reach the right attribute, a quote shows
its source, and removing the file in Settings takes every trace of it out of the reader.

## What was measured (2026-12-30, the app's own verse finder on the turath files)

| Book | Quoted verses found | On an attribute's verse | The proving words are quoted too | Paragraphs |
| --- | --- | --- | --- | --- |
| 11250, Wāsiṭiyyah, Ibn ʿUthaymīn | 1,547 | 435 | 318 | 289 |
| 22934, Wāsiṭiyyah | 624 | 267 | 225 | 134 |
| 11257, Thalāthat al-Uṣūl | 486 | 73 | 54 | 45 |
| 9923, Thalāthat al-Uṣūl | 294 | 36 | 22 | 17 |

- **The verse found is nearly always right.** In 11250, 213 of the 318 have a printed reference
  right after them, and 206 agree. The other 7 are not settled: some look like misprints in the
  book, some are wording shared by two verses.
- **The proving words matter.** Yunus marks the words in each verse that prove the attribute. A
  book often quotes another part of the same verse, and then the attribute is not the subject.
- **18 of the 272 marks do not match the app's muṣḥaf letter for letter** (spelling marks and
  word joins). They must be settled when the file is made, not in the reader.
- **Not measured:** whether the author is really discussing the attribute there.

## The starting idea, challenged

| Starting idea | Changed to | Why |
| --- | --- | --- |
| Tap the verse | In Study, yes. In Reading mode, a line under the opened paragraph | In Reading mode a tap on a verse already belongs to its paragraph (selection step P5) |
| Show it for every verse on a card | Only when the proving words are quoted | 435 falls to 318 in 11250. The rest quote another part of the verse, or have a mark not placed yet, so 318 may rise a little |
| Mark these verses in the text | No new mark | Verses are already tinted, and the page carries enough marks |
| Copy everything from the site | Leave out its English verses and hadith | They are other people's translations, and the app has its own verse translation |
| A new database store | A new kind in the store that holds the tafsīr files | Same shape: a key and a row. No new database version |

## What the owner sees

**Reading mode.** (Not built: the fourth pass mark failed.) An opened paragraph has one quiet line, "Attributes: Hands · Face", with at
most three names, then "+2". A tap opens the verse sheet at its Attributes tab. No line when
there is nothing to show.

**Study.** The verse sheet gets an "Attributes" tab after Translation. As with Tafsīr, the tab is
absent when it would be empty.

**The tab**, for each attribute:

1. Its name in English and Arabic, and its meaning in one line.
2. The verse, with the proving words highlighted.
3. The quotes of the Salaf and Ahl al-Ḥadīth, Arabic then English, with author, book and page.
4. **"Other readings"**, folded: the Ashʿarīs, Muʿtazilah and others, each under its own name,
   with their quotes. Yunus's own reply, where he has one, is here and labelled as his.
5. **"More proofs"**, folded: the other verses, as references that open in place.
6. "Yunus Blum, ilmpath.xyz".

A verse the finder calls ambiguous keeps today's "ambiguous" label, and the Reading mode line
is not shown for it.

## The file

- `scripts/build-attributes-file.ts` (`npm run attributes`) turns the site's data into
  `attributes.json` (629 KB).
  It drops the English verses and hadith, and places every mark by word number in the app's
  own muṣḥaf. It stops with a list if any mark is unplaced.
- It is imported in Settings → Library, in a section of its own, with a preview before anything
  is written, a credit, and Remove.
- **The file is never committed**: it is made in `/local-data/`, already in `.gitignore`, and
  every check uses synthetic data. It stays in the project's private files and on the tablet.
- **Shared links do not carry it.** The students' page shows no Attributes line or tab.
- It goes with a whole-tablet transfer, not with a work backup: it can be imported again.

## Pass marks, set before the work

The four books above were looked at while planning, so they are for building. The test book is
**8352, Sharḥ al-Ṭaḥāwiyyah** (Ibn Abī al-ʿIzz), which prints its references. It is run once.

| What | Mark |
| --- | --- |
| Marks placed in the muṣḥaf | 272 of 272 |
| Quotes with a Shamela link (221 of 473) found on their page | all; one that fails is corrected or left out |
| 8352: the verse shown agrees with the printed reference | at least 97%, the owner deciding each disagreement |
| 8352: 60 random cases, the attribute fits what the paragraph discusses | at least 85% |
| 11250: opening a paragraph with the file installed | no more than 50 ms slower on the PC |

The owner checks 20 of the 60; the rest are labelled before the rules' answers are seen. If the
fourth mark fails, the Reading mode line does not ship and the Study tab still can.

The other 252 quotes link to sites other than Shamela, or to none. They are shown with the source Yunus gives,
and are not claimed as checked.

**PR 1's two marks, 2026-12-30: both met.** 272 of 272 verses are placed (304 marks); every
one was read back out of the muṣḥaf by a separate script and compared with the words Yunus
brackets. Of the 221 quotes, 210 are on the page they cite; the other 11 (6 different quotes)
run over a page's end, and are linked to the page they begin on. None is left out.

The file keeps the notice 19 cards carry, that some of their quotes speak of several attributes
together; PR 2 shows it with the quotes. It leaves out, besides the English verses and hadith:
the section on 19 cards that compares how each school reads one verse or hadith, with its own
quotes; a line of context on 25 hadith and the hadith's titles (PR 4 can take them); and the
names tied to an attribute. A quote's `url` can hold several links, joined by " ; ".

**PR 2, 2026-12-30.** With the real file and the app's own verse finder, 319 of 11250's quoted
verses reach an attribute (22934: 229), where planning counted 318 and 225 with some marks not
yet placed. The slowest look-up took 1 ms on the PC. Two things the plan did not settle: a
tafsīr note on the tapped verse is shown folded, under "Tafsīr of this verse", because the notes
are by scholars of several schools; and where a verse proves several attributes, their names are
buttons at the top and one is shown at a time.

**PR 3, the rule and the test, frozen 2027-01-01 before 8352 was opened.** The line shows the
attributes that the paragraph's own verses prove: every verse the finder is sure of whose quoted
words hold the words that prove the attribute, in the order of the paragraph
(`attributesOfVerses`, now in `scripts/measure-attributes.ts`). Ambiguous verses are passed over. The test is
`npm run measure:attributes -- 8352 60 1` and is run once:

- *Reference.* Of the verses that bring a line, those with a printed reference right after them
  are compared with it. Every disagreement is listed and goes to the owner.
- *Cases.* A case is one attribute under one paragraph: 60 at random, no paragraph twice. The
  paragraph is read with the two before it and the one after, without the line's answer, and the
  attributes of Allah it speaks of are written down from the file's 68 names. Then the two are
  compared. It fits when the paragraph, or the argument it is a step of, speaks of that
  attribute; it does not when the verse is quoted for something else.
- The labels are written by Claude. The owner judges 20 of the 60, the first 20 drawn, and
  his judgement replaces Claude's.

**The result, 2027-01-01: the fourth mark failed, and the Reading mode line does not ship.**

- *Cases: 40 of 60 fit, 67%; 51 were needed.* Claude wrote the labels before opening the
  answers, having written the rule as well. The owner's 20 were not asked for, because they could not change the outcome: 5 of
  the first 20 were labelled as not fitting, so at most the count becomes 45, 75%.
- *Why.* The verse does prove the attribute, but the author quotes it for something else. «Say:
  if you love Allah, follow me» (3:31) was drawn three times, each time for following the
  Messenger, and the line would have said "Love". Other verses name two attributes and the
  paragraph is about one of them.
- *Reference: 112 of 116 agree, 96.6%, so the third mark (97%) is not met either as it stands.*
  In the other four (2:257, 55:26-27, 76:2-3, 32:5) the finder places the quoted words in one
  passage only, the one the app names, so the printed reference looks like the book's slip. If the
  owner agrees on any one of them the mark is met. He was not asked: it changes nothing here.
- *The opening time on 11250* was not measured, as no line was built.
- No rule was changed after the run, and 8352 is spent. Another rule would need a new test book.

**What is there instead.** In Reading mode the verses of an opened paragraph are already buttons
under its translation, and a verse's button opens the sheet with the Attributes tab. That is the
reader asking about one verse, which the test does not speak against.

**PR 4, the rule and the test, frozen 2027-01-01 before the test book was opened.** The plan said
"collection and number". That would show almost nothing: a book numbers ḥadīth its own way
(Riyāḍ, a sharḥ), and only the two Ṣaḥīḥs have the numbers the cards cite. So it goes by words,
as for a verse: the attribute is shown when its proving words stand in the tapped ḥadīth together
with the words beside them on the card, five in all (`src/qul/hadithAttributes.ts`). Built on Sharḥ
Riyāḍ al-Ṣāliḥīn (9260: 41 of 1,712 ḥadīth show an attribute, 49 in all) and Ṣaḥīḥ al-Bukhārī
(1681: 35 of the 41 cited ḥadīth found; 4 of the other 6 run over a page's end, and the app's ḥadīth
ends with the page). The test is Ṣaḥīḥ Muslim (1727), run once with
`npm run measure:hadith-attributes -- 1727 Muslim 60 1`:

- *Found.* Of the ḥadīth the cards cite from Muslim that stand in the book under their number, not
  counting those cut by a page's end before the proving words: at least 85%.
- *Right.* Of up to 60 random cases, the words agreed on speak of that attribute of Allah in the
  ḥadīth tapped: at least 95%. Judged by Claude; here the question is what the words say, not what
  an author is discussing, since the reader has asked about this ḥadīth.
- *Quick.* The look-up takes no more than 50 ms on the PC.

If one of the first two fails, the ḥadīth sheet does not show attributes.

*The first run measured nothing.* This edition prints «١٦ - (٢٣٣)», the chapter's number and then the
standard one. The app read 397 of its ḥadīth, under the wrong number, and the rule was not put to
any cited ḥadīth. So the measuring script, not the rule, was changed to cut the book at its standard
numbers, and the run was made again. It measures the words; that the app itself marks few ḥadīth in
this edition is a limit that was there before.

*The result, 2027-01-01: all three marks met.* 46 of the 51 cited ḥadīth are found, 90%; the other
five are worded or spelled otherwise («قيام السماوات», «شئ», «يا ذا الجلال»). 59 of 60 cases are right, 98%
(the one counted wrong: «ما مثله آمن عليه البشر», which is about people believing); 111 ḥadīth show an
attribute, 131 in all. The slowest look-up took 32 ms. In four cases the words found stand in a chapter
heading the cut left at the end of a ḥadīth.

**In the sheet** it is a fold under the ḥadīth, "Attributes: Hands · Anger", closed until tapped, with the
same card as the verse's tab: the card's own wording of the ḥadīth with the proving words
highlighted, then the quotes. A file imported before this has no such row: import it again. In
Reading mode it is reached by the ḥadīth's button under the translation, as a verse is.

## PRs

1. **The file.** Build script, quote check, the plan. No app change.
2. **Import and the Study tab.** The new kind, its Settings section, the tab, `verify:attributes`.
   Usable from here.
3. **The Reading mode line**, after the one measured run on 8352. Measured and not built: see the
   result above.
4. **Hadith.** The hadith sheet shows the attribute when the hadith's collection and number are
   among the 153 on the cards (changed to the proving words, see above). Smaller than it sounds: a sharḥ's quoted hadith are not tappable
   today, so this serves hadith books first.

PR 2 starts after #124 is merged, since it touches the reader (#125 is in already); PR 1 touches no app code. One PR at a time, reviewer
once each. The owner sees screenshots of 2 and 3 at both tablet sizes before they merge, and the
tablet check runs over USB.

## Left out of version 1

The 129 names of Allah; the second site page (12 groups, objections and answers); search or a
browsing screen for attributes; attributes found by topic with no verse; "Open in my library"
from a quote; any mark in the text.

## Risks

- **Doctrine on screen.** The grouping and the wording are Yunus's. Every quote carries its
  author and source, and nothing is reworded.
- **One verse, several attributes.** 62 of the 318 cases in 11250 have two or three. They are
  listed in the site's order; which is meant is not guessed.
- **The added line changes a paragraph's height** in Reading mode (trap 7): `verify:reader` and
  the tablet.
- **Yunus may update his data.** The file carries its date; a new one replaces the old.

## Decided and assumed

**The owner, 2026-12-30:** the data stays in a private file with Yunus credited on every card;
attributes come first, then terms, scholar cards and colours; the Salaf's quotes are shown first
and other readings are folded. For later: a scholar's creed label sits under "More" with its
source, and followers of an imam get a dotted underline, not the school's full colour.

**Assumed by Claude,** easy to change:

1. The credit reads "Yunus Blum, ilmpath.xyz".
2. The Reading mode line appears only on an opened paragraph.
3. Students do not get this in version 1.
