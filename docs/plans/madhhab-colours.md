# Madhhab colours in comparative fiqh books

Status: **approved by the owner, 2026-12-25**, labels checked and frozen.
Steps 2 to 4 done: **names passed; strips failed one mark** (see Result).
**The owner, 2026-12-25: names ship alone, strips wait for a second attempt.** The
names, in the reader, are on `claude/madhhab-names`. The strips' rules
(`strips.ts`) and the measuring script stay on `claude/madhhab-colours`, which is
kept and has no PR.
Base commit: aeff5fa (rules), 443f5dc (names in the reader)

## Goal

See at a glance which school says what in a comparative fiqh book, first *al-Fiqh
ʿalā al-Madhāhib al-Arbaʿa* (al-Jazīrī, Shamela 9849). Mālikī yellow, Ḥanafī green,
Ḥanbalī red, Shāfiʿī blue. When the end of an opinion is unclear, the colour stops
early. Two parts, each tested and shipped on its own: **strips** and **names**.

## Strips (not shipped: for the second attempt)

- One school's opinion, or one opinion shared by several, gets a 4 px strip to
  the right of the text. No tint: footnote text is already at 4.50:1.
- Whole paragraphs only. Only a label that **opens** a paragraph starts a
  strip, with or without «قالوا», in footnotes and in the main text. A passing
  mention, or an opening «أما» plus a school, never does.
- A paragraph with no label carries the strip on, also across pages. It stops
  at: a new label, a new footnote number, the bracket that closes the note, a
  heading, a general opening («اتفق الفقهاء»), a paragraph comparing schools,
  or missing text marked «؟؟». If it might be one of these, it stops.
- «اهـ» ("end of quotation") stops it too: its own paragraph keeps the strip, the
  next one without a label has none. Also written «اه»; a mid-sentence «أه» or
  «اه» that is a misprint of «أنه» does not count.
- «واختلف في … فقيل» names no jurists: a disagreement inside the school, so it
  carries on. (Added while building, from four places outside the locked pages.)
- A paragraph that names one other school only after its eighth word also
  carries on: that is taken for a passing mention. (The owner kept both
  exceptions, 2026-12-25, before the locked measurement.)
- A paragraph that opens with «قالوا» and names no school carries on like any
  other; it never restarts a strip that a heading or general agreement stopped
  ("they" is then often all the imams).
- «؟؟» inside an editor's bracketed spelling note is not missing text and does
  not stop it.
- Shared: one strip of the same width, the colours alternating; a one-line
  paragraph still shows every colour. Other jurists get no colour. "The three
  imams" is coloured only if the same paragraph names the three.
- **No strip**: general talk, headings and comparisons ("None"); a paragraph
  whose school really changes midway ("Mixed"), the next one taking the new
  school; anything unclear. If a real change cannot be told from a stray label,
  no strip until the next label.

## Names

- In **every** paragraph: main text, headings and footnotes. (Until 2026-12-25:
  only where there is no strip. With no strips shipped, that left nothing out;
  whether strips take names away again is for the second attempt.)
- Coloured: الحنفية، المالكية، الشافعية، الحنابلة، الأحناف, with joined forms
  (وللمالكية) and clear misprints; the whole written word, prefix included.
- Not coloured: people (مالك، أبو حنيفة), single forms (الشافعي is usually the
  Imam), حنفية without «ال» (it can be a misprint for Abū Ḥanīfa). A name
  inside a verse keeps the verse styling.
- **Dark** (the owner's main theme): a coloured underline, the word in its
  normal colour. **Light**: the word coloured, no underline. A setting: later.
- This reverses "markers and tints, never text" (`src/index.css`), so light
  needs word shades of its own. Measured on the page (words need 4.5,
  underlines 3); strips keep the reserved colours:

| | Light, word | on page / on a skip mark | Dark, underline | on page |
|---|---|---|---|---|
| Mālikī | `#746600` (new) | 5.48 / 4.68 | `#e8d44d` | 11.54 |
| Ḥanafī | `#28752c` (new) | 5.44 / 4.65 | `#7ccf84` | 9.19 |
| Ḥanbalī | `#b3261e` | 6.21 / 5.31 | `#f08079` | 6.67 |
| Shāfiʿī | `#1f5fbf` | 5.79 / 4.95 | `#86aef0` | 7.71 |

## The switch and taps

- "Colour madhhab names" in the book's Library menu (`ui/LibraryBookMenu.tsx`),
  off by default, remembered per book on this tablet in localStorage like
  `readingMode.ts`. No database change.
- Offered only for tested books (9849). Unless the copy is the turath import
  (`Book.source === 'turath'`), it is greyed out, with the reason.
- A name takes no taps: a tap on it is a tap on its paragraph.
- With strips only: in Reading mode a tap in the 44 px margin beside a strip shows
  the school's name; with no strip it shows nothing. In Study a tap there still
  marks skip, and holding opens today's menu with the school's name added on top.

## Left out of version 1

Other books and Shamela imports; shared chapters; part of a paragraph; tints; other
jurists; people's names; filtering or jumping by school; hand corrections; any LLM.

## Golden standard

All in the gitignored `local-data/madhhab-colours/`. No book text in the repo.

- 60 pages, 12 a volume (8 random, 4 difficult), half of each group **locked**. 517
  paragraphs labelled by meaning before any rule: 361 with a school (20 shared),
  153 None, 3 Mixed. The owner checked 15 random pages (**128 of 128 right**) and
  settled the 8 unclear paragraphs.
- Names key: all 181 school names on those pages, judged by reading before any
  rule. 120 are locked, 36 of those in paragraphs without a strip.
- Frozen in `SHA256SUMS`: `locked/labels.json` 3d553b8c35101e14…,
  `locked/names.json` 773ba347bd3c5c0d….
- The rules are written in a **fresh session** that reads only `open/`, never
  `locked/`. `open/locked-page-numbers.txt` lists the 30 pages it must also leave
  out when it reads the book file itself.

## What came from locked pages

Two rules, found by going through this session's record. The labels are unchanged.

- The «؟؟» exception for spelling notes: 1/5, paragraph 4. Outside the locked pages
  it has one case.
- The «قالوا» rule: prompted by 5/148, paragraphs 2 and 3, but decided on 163 cases
  outside the locked pages.

No example here comes from a locked page. The whole-book counts below, except
«اهـ», were made before the draw, so they include pages locked later. The final
score is reported **with and without** these three paragraphs, and the strip
marks must pass **both ways** (the owner, 2026-12-25).

## Pass marks

Measured **once**, on the locked half, the rules run over the whole book. The
strip marks must pass both with and without the three paragraphs above.

| Part | Mark |
|---|---|
| Strips: wrong colour, general talk included | at most 2% of coloured paragraphs |
| Strips: exactly right | at least 85% of paragraphs with a school |
| Strips: the same, worst volume | at least 70% |
| Names: found | at least 98% (of 120: at most 2 missed) |
| Names: wrong colour | none |
| Names: other words coloured | none |

- Names are scored on all 120, as if there were no strips. What the reader would
  see, strips applied, is reported with no mark.
- The owner decides every paragraph and name where rule and label disagree. The
  score is reported before and after; the one after decides, and the rules do not
  change in between. Random and difficult pages are also reported apart.
- After the test, the owner sees every spelling the names rule colours, counted.
- A part that fails does not ship, and a new attempt needs 30 new locked pages.
- Limit: with 163 locked paragraphs that have a school, passing at 2% could still
  mean about 5% wrong over the whole book.

## Result (2026-12-25, commit e17fd7a)

The owner decided all 23 disagreements for the label, so the score before and
after is the same. "Without" leaves out the three paragraphs above.

| Mark | With | Without | |
|---|---|---|---|
| Strips: wrong colour | 2 of 142 (1.4%) | the same | pass |
| Strips: exactly right | 140 of 163 (85.9%) | 140 of 161 (87.0%) | pass |
| Strips: worst volume | 66.7% (volumes 4, 5) | 66.7% (volume 4) | **fail** |
| Names: found | 120 of 120 | | pass |
| Names: wrong colour, other words | 0, 0 | | pass |

- Right by volume: 31 of 31, 38 of 38, 49 of 61, 18 of 27, 4 of 6 (without: 4 of
  4). Random pages 94 of 103, difficult 46 of 60.
- 21 of the 23 are missing strips; 2 are one shared label printed over two
  paragraphs, each half coloured alone. The 21 come from four stops, and every
  paragraph after a stop is lost until the next label.
- `measure:madhhab --locked-once` printed totals for all 60 pages, because the
  frozen `locked/` files hold both halves. The numbers here are the 30 locked
  pages alone, from the outcomes that run recorded. The script is not yet fixed.
- These 30 pages are spent: a new attempt may learn from them, not be tested on them.

## What the book looks like (counts, not rules)

- About 3,400 paragraphs open with a label, about 250 of them shared. Forms vary:
  a dash or none, a colon only, another verb, a leading number, «=» or bracket.
- 38 real changes midway with «قالوا:», 18 of them in volume 5; about 20 stray
  labels in volumes 1–2 inside one opinion. «؟؟» is on 19 pages.
- «اهـ», locked pages left out: 57, 1 in the open half and 56 outside the 60 pages.
  53 end a paragraph. After 40 of them something else stops the strip anyway; after
  13 comes unlabelled text, sometimes the same opinion, often the author's own
  comment: unclear, so it stops. 5 more were misprints of «أنه».
- Traps: text printed out of place, after another school's label; main text that
  argues for a school with no opening label. Such misses still count.

## Steps

Step 1, freezing the labels and splitting the halves, is done.

**The rules** (`claude/madhhab-colours`; done, no PR)

2. Fresh session: the rules as pure functions over the book's blocks in a new
   domain directory, `src/madhhab/` (add it to the deploy workflow's list of
   source directories; `layers.json`). Tuned on the open half only.
3. A check on invented text, `verify:madhhab`: every rule above.
4. The one measurement on the locked half; the owner decides disagreements.

**Names in the reader** (`claude/madhhab-names`, from `main`; one PR, one review)

5. `names.ts` and `schools.ts` brought over with their checks, the rules unchanged;
   names as one more layer in `annotations.ts` and `BlockText.tsx`; tokens and the
   changed comment in `index.css`; rows in `verify-contrast.mjs`; the switch
   (`madhhab/shownNames.ts`), its key in `lib/localKeys.ts`.
   - The moved rules were run against those of e17fd7a: the same 181 names on the
     60 pages, and the same in all 17,854 paragraphs of the book (6,463 names).

**Strips, a second attempt** (not planned yet): needs 30 new locked pages.

## Risks and checks

- **Names in the reader**: `verify:madhhab`, `typecheck`, `build`,
  `layers -- --check`, `verify:selection`, `verify:reader`, `verify:contrast`,
  `verify:markup`, and `verify:madhhab-reader`, written for this step.
- **Text, selection, vowels, search**: names add elements, never characters. Check
  a selection that starts inside a name, and a name with vowels.
- **Read marks** underline the same element: the name's line needs an inner element
  of its own, or one replaces the other. **Search hits** set the normal text
  colour: in light a name loses its own.
- Only the tablet can show: the dark underline at reading size, and that underline
  over a read mark; for strips, margin taps by finger and the strip beside the skip
  band.
