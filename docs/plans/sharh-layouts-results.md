# PR 1 of `sharh-layouts.md`: what was measured (2026-12-27)

Both books passed every mark agreed in the plan. Claude made both counts and wrote
the matcher; nobody else has checked them.

| Mark | Agreed | Ibn ʿUthaymīn 11250 (tuned on) | Harrās 22934 (unseen) |
| --- | --- | --- | --- |
| Certain but wrong, in a random 60 | at most 1 | 0 | 0 |
| Right matn paragraph, of the notes found | at least 95% | 388 of 388 | 88 of 88 |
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
- **One certain note of 22934 is wrong,** of all 125: page 11, in the editor's
  introduction, names the book, and was matched to the matn's title page. Later
  mentions of the title hang from it as phrases: 4 of a random 60 phrases.
  To fix before PR 4.
- **22934 is an easy book:** every passage stands in the same brackets. It shows that
  the reader is not tied to 11250, not that every sharḥ of this kind will work.
- **The 14 passages of 11250 never found** are mostly one word, or have no quote marks.
- **Six pairs that do not quote each other** (the matn with itself, the older pairs,
  and mixed ones) were all refused as "not supported".

## Where the build differs from the plan

- The plan says a quote of one or two words is only ever a phrase. The reader lets it
  open a passage when it stands within 40 words after the last one («وحسن الجوار»).
  That is 20 of 409 certain passages in 11250, and 1 of 125 in 22934: the wrong one.
- The plan offers the other places of a note that fits two. The result does not carry
  them yet; PR 2 or 3 must add them.
- `matnAlign.ts` exports three helpers it kept to itself. Nothing else in it changed.
