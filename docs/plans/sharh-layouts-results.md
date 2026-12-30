# PR 1 of `sharh-layouts.md`: what was measured (2026-12-27)

Both books passed every mark agreed in the plan. Claude made both counts and wrote
the matcher; nobody else has checked them.

| Mark | Agreed | Ibn ʿUthaymīn 11250 (tuned on) | Harrās 22934 (unseen) |
| --- | --- | --- | --- |
| Certain but wrong, in a random 60 | at most 1 | 0 | 0 |
| Right matn paragraph, of the counted passages found | at least 95% | 388 of 388 | 88 of 88 |
| Certain and right, of the passages counted | at least 80% | 387 of 402 (96.3%) | 88 of 88 |
| Pairs 11126/11257 and 30850/9923 | the same notes | the result files are identical | – |

Again: `npm run measure:matn-sharh -- quotes` (owner's PC).

## What to know with these figures

- **The 11250 count was corrected after the first runs.** The frozen count has 406
  passages. Six ended too early, because the quotation runs on past what was read
  (549:2, 555:6, 618:4, 626:10, 744:6, 835:1), and four are phrases of the passage
  just quoted whole (555:8, 627:2, 629:5, 678:6). Against the uncorrected count:
  381 of 406 certain and right (93.8%), and those six counted as wrong. The 22934
  count was not touched after its run.
- **22934 was run once,** after the matcher was committed (c3f81fa) and the count
  frozen. Nothing was changed since.
- **The paragraph mark leaves out passages not in the count:** 23 of the 411 found in
  11250, and 37 of the 125 found in 22934. All were read. In 11250 they stand on the
  right words. In 22934 one is wrong; the rest are right, nearly all of them parts of
  a counted passage printed again after a page break.
- **That one certain passage of 22934 is wrong, and so are the phrases under it:**
  page 11, in the editor's introduction, names the book, and was matched to the matn's
  title page. Later mentions of the title hang from it: 4 of a random 60 phrases.
  To fix before PR 4.
- **22934 is an easy book:** every passage stands in the same brackets. It shows that
  the reader is not tied to 11250, not that every sharḥ of this kind will work.
- **The 14 passages of 11250 never found** are mostly one word, or have no quote marks.
- **Six pairs that do not quote each other** (the matn with itself, the older pairs,
  and mixed ones) were all refused as "not supported", by a local script.
- **"Right" is judged mostly by a passage's last word.** A passage that starts late is
  still counted as right. `-- quotes` uses the corrected 11250 count.

## Where the build differs from the plan

- The plan says a quote of one or two words is only ever a phrase. The reader lets a
  two-word quote open one anywhere («وحسن الجوار»); it is certain within 40 words of
  the last passage, else "Not sure". A one-word quote gets no place at all. Certain
  passages of one or two matn words are 20 of 409 certain passages in 11250, and 1 of 125 in 22934: the wrong one.
- The plan offers the other places of a note that fits two. The result does not carry
  them: the reader offers the matcher's place and up to two clauses between the certain
  passages either side, those sharing most words first, as for a numbered note. The
  second place the matcher saw may not be among them.
- A quotation of three words or more, alone in its paragraph, counts as having a sign.
- A phrase takes the certainty of its passage. One that fits twice in it is dropped.
- `matnAlign.ts` exports three helpers it kept to itself. Nothing else in it changed.

## Faults the review found, and what PR 4 did with them (2026-12-28)

Both books were measured again after each change. 11250: every note as before.
22934: the counts as before, and six notes went from certain to "Not sure": the one
known wrong passage (11:8) and five phrases at the same words of the matn. The older pairs are
identical, byte for byte. These are no longer figures of an unseen book.

| Fault | Now |
| --- | --- |
| Any word after "the ḥadīth" that starts with «ال» counted as a number | the numbers are named |
| «(رحمه الله)» before a quotation hid it | a prayer in brackets is passed over |
| A bracket closed at a footnote number or verse reference inside it | the same mark inside is counted, where the quotation closes in its own paragraph; one that runs on still closes at the inner mark |
| The comment said three agreeing words, the code wants four | the comment is right |
| No size limit | "too long" at ten times the work of the plan's books |
| A short quotation in an introduction was certain | the first passage needs three agreeing words |
| A straight closing mark with a space before it is read as an opening one | left: nothing tells the two apart |
| Two matching stretches on one line, far apart: only the first is followed | left: not seen in either book |

## Which reader a sharḥ gets (PR 4)

The numbered reader stands when at least half its notes are certain. Otherwise the
quoting one is tried. If that fails too, numbered notes are kept, with the page's
warning, only where there is one for every ten pages; so 11250's two stray numbers no
longer make a link with another matn. Tried on 12 pairs of real books, three matns by
four sharḥs: each sharḥ gets its own layout with its own matn, and no other matn is
matched by quotation.

