# UI feedback: text margins, page jump in search, drag to reorder, Arabic alignment

Status: approved 2026-12-05 (Q1 answered A; Q2–Q23 as recommended); built:
step 1 in #73, step 2 in #75, step 3 in #76, step 4 in #72; step 5 (U's PNG
lines in the container) still to do
Base commit: e5f5d57 (main after PR #67)   Branch: claude/ui-feedback (this plan);
one branch per step below

All `file:line` references are at e5f5d57. Every number in "Current state"
was **measured** in Chromium (Playwright 1.63) with `getBoundingClientRect`
and `getComputedStyle` on a production build, seeded with synthetic books
only; the numbers under "Design" are **computed** from those and the
proposed constants, not measured. The screenshots, the measurements and an
automated alignment survey come from one script, now
`scripts/capture-ui-feedback.mjs` (see "The capture script"), so the same
script takes the "after" shots.
What only the tablet can show is said where it comes up.

**After.** `docs/plans/ui-feedback/after/` holds the same 38 shots taken by
the same script on main at 68f8ca9, once steps 1–4 had merged, under the same
names as `before/`, so each pair compares directly: `align-*` (step 1, the
Arabic flush right), `margins*` (step 2, the gutters and the panel at most
40%; Medium is the default Text width), `jump-*` (step 3: no ج/ص boxes in the
header, "Go to ج… ص…" rows in Search, which takes the panel's place at
960×600 and is a drawer at 600×960), `library*` (step 4: no arrows, the drag
hint, Move earlier / Move later in the menu). Synthetic books only. What
only the tablet can show is listed in each step's PR.

## Goal

Four pieces of tester feedback, as the owner put them:

1. **Book text margins.** "Too much empty space on both sides of the Arabic
   book text." Measure it; propose a reading-width setting, better defaults,
   or both, and recommend one. The card panel beside the text in landscape
   must still fit.
2. **Page jump and search are redundant.** Merge them: the search box offers
   "Go to page N" when a number is typed (Arabic-Indic ٠–٩, Extended ۰–۹ and
   Western digits); the separate page input goes; the jump still lands
   exactly on the page.
3. **Library order.** The up/down arrows make no sense where the grid runs
   left to right (the PC). Replace them with drag to reorder — long press then
   drag on touch, drag with a mouse — keeping "Move earlier / Move later" in
   each book's menu and keeping pins and folders working. No new dependency
   if it can be helped.
4. **Alignment.** Tester's words: "the Arabic is right aligned while it should
   be left aligned." Right-aligned Arabic is correct and stays; find what the
   tester most likely saw, rank the candidates, and wait for the owner to say
   which one it was before anything changes.

**Done when:**

- Item 1: the text column is wider at every measured size by the amounts in
  D1's table (gutters trimmed by default), a **Text width** choice exists in
  Settings → Reading (Q2–Q4), the card panel still sits beside the text at
  960×600 landscape, and R passes at every width with jumps landing below the
  header.
- Item 2: the header has no ج/ص inputs and no Go button; typing a number in
  Search offers "Go to page …" rows above the text results (one per volume
  that has that page); choosing one lands the page's first block just below
  the header (R, at both tablet profiles, panel shown); all three digit sets
  work (R).
- Item 3: the cards carry Pin and ⋯ only; a book is reordered by long press
  and drag (touch, pen) or by dragging (mouse), across sections per Q13; a
  plain swipe over a card still scrolls the Library; the menu says Move
  earlier / Move later; `npm run verify:library` drives all of it with touch
  and with a mouse.
- Item 4: the owner has named the candidate (Q1); its fix is in, and every
  capture U shows changed is one this plan names or the PR explains.
- T, B, L, C, S, R, U, P and verify:library green at each step as listed;
  the owner has tried each step on the tablet (M, concrete list per step).

## Not doing

- No new dependency (D3 says why drag does not need one).
- No schema change: `DB_VERSION` stays 14. The width choice is an optional
  field in the existing settings row (trap 6, the owner's ruling in
  `docs/plans/selection.md` Q13); drag writes the same `bookPlacements` rows
  Move up/down write today.
- No change to the selection, the virtualizer's mechanism, `TYPE_CHROME`'s
  values or `settleOn` (item 1 changes horizontal gutters only; item 4's
  likeliest fix changes alignment only, which does not move a line break).
- No in-reader width control (Q4): the setting lives in Settings.
- No Ctrl+F or other keyboard shortcut for Search (it would take the
  browser's own find).
- No change to the reader's own direction model (`dir="rtl"` per Arabic
  island inside an LTR app) — item 4's fix, whichever it is, works inside it.
- No justified Arabic unless the owner asks (candidate E, Q21).
- The capture script was written outside the repository while planning (the
  owner's instruction: no code before approval); per Q22 it is committed in
  step 0 as `scripts/capture-ui-feedback.mjs`.

## Current state (at e5f5d57)

### The capture script

`scripts/capture-ui-feedback.mjs` (committed in step 0, Q22).
`node scripts/capture-ui-feedback.mjs before` or `after`: it runs `vite build`
into `.verify/ui-feedback/build` (`SKIP_BUILD=1` reuses it), serves it with `vite preview`,
and for each profile — **960×600** and **600×960** (touch, `isMobile`,
deviceScaleFactor 2, as U's profiles) and **1440×900** (mouse, no touch,
deviceScaleFactor 1) — opens fresh contexts, waits for the first boot's QUL
seed, writes synthetic rows straight into IndexedDB (verify-markup's
approach, copied), sets Theme to System in the settings row and its mirror,
and reloads. Light and dark come from the context's `colorScheme`. Every
request but the preview server's is aborted, except Gemini's host, which
answers one canned quick translation. It writes the PNGs into
`docs/plans/ui-feedback/<phase>/` and `measurements.json` and
`alignment-survey.json` into `.verify/ui-feedback/<phase>/`. `SIZES=960x600` and `ONLY=<prefix>`
narrow a run. About 4 minutes for all three sizes.

The seed: a two-volume book (ج١ and ج٢, printed pages 1–12 restarting in
each volume, three paragraphs a page, one ḥadīth matn), three translation
cards whose English opens with an Arabic word or carries brackets and both
digit sets, a Sources card with a translated footnote and an Explain text
that opens with Arabic, and a Library of six books (one pinned, two in an
Arabic-named folder). All text says it is a test text.

### Item 1 — the text column, measured

The column is `BlockList.tsx:546`: `mx-auto w-full max-w-[52rem] px-12 py-10
sm:px-20` — a box at most 832 px wide, with 48 px gutters below 640 px of
viewport and 80 px from 640 up, so the text itself is at most **672 px**
(42rem). It sits in `ReaderScreen.tsx:759` (`min-w-0 flex-1`) after a 52 px
spacer reserved for the selection rail (`ReaderScreen.tsx:752-757`,
`RAIL_WIDTH`), and before the divider and the card panel
(`ReaderScreen.tsx:847-877`, width `clampPanelWidth`, `useLayoutMode.ts:52-70`)
or the collapsed panel's 20 px edge tab (`:884-900`). The gutters hold the
margin furniture, drawn by absolute positioning in `BlockRow.tsx`: on the
right the 44 px margin tap target (`:220`, `-right-11 w-11`) and the card dot
(`:297`); on the left the ج/ص citation (`:96`, `-left-16 w-12`, shown only
from 640 px) and the translated-range bar (`:110`, `-left-3`).

Measured (font 26 px, the default; "empty left" counts from the screen's
left edge and includes the rail's 52 px; "empty right" runs to the divider,
the edge tab, the search column or the screen's edge; chars/line is the
estimate `textHeightFor` uses, width ÷ (0.43 × font size)):

| Size | State | Reading area | Text column | Empty left (rail) | Empty right | Panel | Text ÷ screen | ≈ chars/line |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 960×600 | panel shown | 470 | **310** (132–442) | 132 (52) | 80 | 432 | 32 % | 28 |
| 960×600 | panel hidden | 888 | 672 (160–832) | 160 (52) | 108 | — | 70 % | 60 |
| 960×600 | search open, panel shown | 86 | **0** | 132 (52) | 6 | 432 | 0 % | 0 |
| 600×960 | portrait (sheet) | 548 | 452 (100–552) | 100 (52) | 48 | — | 75 % | 40 |
| 600×960 | search open | 164 | **68** | 100 (52) | 48 | — | 11 % | 6 |
| 1440×900 | panel shown | 922 | 672 (177–849) | 177 (52) | 125 | 460 | 47 % | 60 |
| 1440×900 | panel hidden | 1368 | 672 (400–1072) | 400 (52) | 348 | — | 47 % | 60 |
| 1440×900 | search open, panel shown | 538 | 378 | 132 (52) | 80 | 460 | 26 % | 34 |

Computed styles agree at every size: `max-width: 832px`, padding 80/80 from
640 px, 48/48 below. The panel at 960 is 432 px because `clampPanelWidth`
caps the saved 460 at `PANEL_MAX_SHARE` (0.45 × 960).

What the numbers say: at **960×600 with the panel** — the tablet's working
layout — the text is 310 px, a third of the screen, and 160 px of that column
is gutter, 72 px more than the furniture needs (it needs 64 left, 44 right).
With the panel hidden or on the desktop the 672 px cap is what leaves the
space: 348–400 px either side at 1440. In portrait the column is wide but
off-centre (100 px left, 48 px right).

**Found while measuring (not this plan's items, but item 2 depends on the
first):** with Search open the search column (`ReaderScreen.tsx:833-845`,
`w-[min(24rem,80vw)]`) takes 384 px whatever is left: at 960×600 with the
panel shown the text column is 86 px of which 160 px is gutter, so the text
renders one word per line through the gutter
([jump-search-digits--960x600-light](ui-feedback/before/jump-search-digits--960x600-light.png));
in portrait it is 68 px
([jump-search-digits--600x960-light](ui-feedback/before/jump-search-digits--600x960-light.png)).
Step 0 files it in FOUND_ISSUES; Q11 asks whether step 3d fixes it.

Screenshots:
[margins-panel--960x600-light](ui-feedback/before/margins-panel--960x600-light.png),
[-dark](ui-feedback/before/margins-panel--960x600-dark.png),
[margins-nopanel--960x600-light](ui-feedback/before/margins-nopanel--960x600-light.png),
[margins--600x960-light](ui-feedback/before/margins--600x960-light.png),
[-dark](ui-feedback/before/margins--600x960-dark.png),
[margins-panel--1440x900-light](ui-feedback/before/margins-panel--1440x900-light.png),
[-dark](ui-feedback/before/margins-panel--1440x900-dark.png),
[margins-nopanel--1440x900-light](ui-feedback/before/margins-nopanel--1440x900-light.png).

How width reaches the virtualizer today (trap 7): `BlockList.tsx:391-406`
measures the list's width with a ResizeObserver into `columnWidth`;
`estimateTextHeight` (`:409-412`, `textHeightFor` in `blockLayout.ts:57-66`)
divides it into lines, and the virtualizer's `estimateSize` (`:414-431`) adds
`TYPE_CHROME`, which holds **vertical** margins and padding only
(`blockLayout.ts:39-48`).
So a different width already re-estimates every unmeasured block; the panel
toggle, rotation and the search column change the width today and R covers
the first two (`verify-reader-scroll.mjs:1211-1253`). The reading position is
saved as a **block order** (`useReadingPosition.ts:40-48`) and restored with
`scrollToOrder` (`:34`), so it does not depend on width. Selection pins are
block ids (`selectionPins.ts:20-29`) and `readSelection` reads stored text,
so neither does a selection.

### Item 2 — the page jump and Search today

- **The page input** is `JumpToPage`, `ReaderHeader.tsx:237-279`: a ج input
  (`aria-label="Volume"`), a ص input (`aria-label="Printed page"`) and a Go
  button; Enter in either input runs it (`:266`, `:274`). `go()` parses both
  with `parseArabicNumber` (`lib/arabic.ts:406-415`) and takes the **first**
  `PageMeta` (in `pageMeta`'s order, ascending page index) whose `printPage`
  matches and, if a ج was typed, whose `volume` matches; then
  `jumpToPage(meta.pageIndex)`. With no ج, page N of a multi-volume book
  always means volume 1's. A page not in the book does nothing, silently.
- `parseArabicNumber` keeps **every** Arabic-Indic (٠–٩) or Western digit in
  the string and drops everything else, so "ج2 ص12" reads as 212; it does
  not know the Extended Arabic-Indic digits (۰–۹, U+06F0–06F9) a Persian or
  Urdu keyboard types. It is also used by the Shamela parsers
  (`shamela/parseBook.ts:76`, `structure.ts:119`, `quranRefs.ts:86`) and
  `retrieval/library/printedCitation.ts`, `shamelaMcp.ts`.
- **`jumpToPage`**, `useReaderNavigation.ts:36-45`: the first block of that
  page index, `scrollToIndex(index, 'start')` → `settleOn`
  (`blockLayout.ts:96-157`), which re-aims until the block is within 4 px of
  just below the header. Its other caller is Contents
  (`ReaderSheets.tsx:320-325`, `TocDrawer`), which closes its drawer first.
- **The ج/ص chip** (`ReaderHeader.tsx:94-99`) only displays the visible
  block's volume and printed page; it is not a control.
- **Search** is a header button (`:117`) toggling `showSearch`
  (`ReaderScreen.tsx:114`), which renders `SearchPanel` as a sticky column
  (`:833-845`). `SearchPanel.tsx:38-61` normalizes the query, needs two
  characters, and runs `storage.searchBlocks` (200 hits, 250 ms debounce).
  `normalize` keeps digits, so "١٢" today is a **text** search: it found 66
  blocks in the synthetic book (every "(١٢)" and "ص ١٢" in the text) —
  [jump-search-digits--960x600-light](ui-feedback/before/jump-search-digits--960x600-light.png).
  A result tap sets the match and `jumpToBlock` (centred, flashed); the
  column stays open. There is no Enter handling.
- **Reading mode**: the header is the same in Study and Reading
  (`ReaderHeader.tsx:101-117` are not conditioned on `readingMode`), so both
  the page input and Search exist in both.
- **Shares** (`readOnly`): the page input and Search are both shown (only ←
  Library and Share are hidden); `pageMeta` holds only the shared pages.
- **Keyboard**: no shortcut for either; only Enter in the inputs.
- **Popovers**: none uses the page input.
- **The header's room**: in portrait the header wraps to two lines, **93 px**
  tall (51 px at 960 and 1440), and the book title shrinks to "كتا…"
  ([jump-header--600x960-light](ui-feedback/before/jump-header--600x960-light.png));
  the page input and Go are about a third of the first line. Every popover's
  room and `topInset` follow the header's height.
- **Checks that drive the input by selector**: R,
  `verify-reader-scroll.mjs:355-367` (jump to ص 120, the indicator follows),
  `:408-411` (block 700 before a reload), and the helper `jumpToPrinted`
  (`:743-748`), which twelve scenarios call (`:825`, `:898`, `:926`, `:1139`,
  `:1151`, `:1256`, `:1319`, `:1339`, `:1348`, `:1606`, `:1693`, `:2189`).
  S and U open Search by its button and placeholder
  (`verify-selection.mjs:455-456`, `verify-markup.mjs:1796-1797`,
  `verify-reader-scroll.mjs:381-382`); none uses the page input. U's
  `reader-header` capture shows it.

Screenshots: [jump-header--960x600-light](ui-feedback/before/jump-header--960x600-light.png),
[-dark](ui-feedback/before/jump-header--960x600-dark.png),
[jump-header--600x960-light](ui-feedback/before/jump-header--600x960-light.png),
[-dark](ui-feedback/before/jump-header--600x960-dark.png),
[jump-header--1440x900-light](ui-feedback/before/jump-header--1440x900-light.png),
[-dark](ui-feedback/before/jump-header--1440x900-dark.png);
Search with "١٢" typed:
[960x600](ui-feedback/before/jump-search-digits--960x600-light.png),
[600x960](ui-feedback/before/jump-search-digits--600x960-light.png),
[1440x900](ui-feedback/before/jump-search-digits--1440x900-light.png).

### Item 3 — the Library today

- **The grid** (`LibraryScreen.tsx:228-252`): `grid gap-4 sm:grid-cols-2
  lg:grid-cols-3` inside a `dir="ltr"` screen (`:256`), so books run left to
  right, then down: one column at 600, two at 960, three at 1440. The screen
  scrolls in its own box (`:266`, `flex-1 overflow-auto p-6`), not the page.
- **Each card** (`LibraryBookCard.tsx:59-76`) has four 44 px buttons: Pin,
  **Move up**, **Move down**, ⋯ (aria-labels exactly those). In a row of two
  or three, "up" moves a book one place **left** and "down" one place
  **right**, which is the tester's complaint
  ([library--1440x900-light](ui-feedback/before/library--1440x900-light.png):
  book ٤'s ↑ moves it left of book ٢).
- **The long press** (`useLongPress.ts`): a 500 ms timer (`HOLD_MS`, `:27`) on
  pointer events, dropped if the finger drifts more than 10 px (`SLOP_PX`,
  `:29`), lifts early, or the browser cancels; it **opens the book's menu** at
  500 ms, then swallows the click the lift produces at the window
  (`:45-75`). `contextmenu` (right-click, or Android's own long press) opens
  it too and is always cancelled (`:117-126`). The card is `select-none` and
  `-webkit-touch-callout: none` while arranging (`LibraryBookCard.tsx:52-58`).
- **The menu** (`LibraryBookMenu.tsx:70-79`): "Pin to top"/"Unpin",
  **"Move up"**, **"Move down"** (disabled at a section's ends; the menu stays
  open after a move), then a Folder radio group (Unfiled and each folder).
- **The rules** (`library/arrangement.ts`): sections Pinned, each folder (in
  creation order), Unfiled; `moveBook` (`:122-136`) swaps a book with its
  neighbour and renumbers the section 0, 1, 2…; `relocateBook` (`:146-170`)
  pins, unpins or refiles, putting the book at the **top** of the section it
  enters. Writes go one at a time through `arrange`/`writePlacements`
  (`LibraryScreen.tsx:89-129`), each computed from the stores as they are
  then.
- **The recorded decision**: README "Arranging the library" →
  **"Buttons and a long press, not drag."** (README.md:2231-2242), repeated in
  `LibraryBookCard.tsx:12-17`: a drag across a scrolling grid fights the
  page's scroll on the tablet, and a press-and-hold that starts a drag is the
  gesture that starts a text selection. **This plan reverses it** at the
  owner's request; D3 says how each of the two objections is met, and step 4
  rewrites the README section.
- **verify:library** (`scripts/verify-library.mjs`, three profiles: 960×600
  and 600×960 touch, 1280×800 mouse) checks: the unarranged order; Move up
  disabled on the first card and Move down on the last (`:198-199`); Pin by
  button (`:202-209`); **Move down by button** (`:210-220`); a long press on
  the title opens the menu, not the book, and the **menu's Move up** moves it
  (`:221-236`); New folder, filing from ⋯ and from a long press on the card
  body, Rename, collapse over a reload, open; a book deleted and imported
  again keeps its place; Delete folder; Unpin; and Pin plus **a card's Move
  down** pressed in one task (`:339-358`).

Screenshots: [library--960x600-light](ui-feedback/before/library--960x600-light.png),
[-dark](ui-feedback/before/library--960x600-dark.png),
[library--600x960-light](ui-feedback/before/library--600x960-light.png),
[-dark](ui-feedback/before/library--600x960-dark.png),
[library--1440x900-light](ui-feedback/before/library--1440x900-light.png),
[-dark](ui-feedback/before/library--1440x900-dark.png);
the menu: [960x600](ui-feedback/before/library-menu--960x600-light.png),
[600x960](ui-feedback/before/library-menu--600x960-light.png),
[1440x900](ui-feedback/before/library-menu--1440x900-light.png).

### Item 4 — alignment, the hunt

How it was hunted: a grep for `dir=` (51 files), `dir="auto"` (5 files:
`LibraryFolderHeader.tsx`, `HadithSheet.tsx`, `GlossaryTable.tsx`,
`QulResources.tsx`, `RetrievalSection.tsx`), `text-right/left/start/end`
(33 uses), `unicode-bidi` and `text-align` in `index.css`, `<BidiText>`
(`components/BidiText.tsx`) and `ltr-isolate` (62 uses); then an
**automated survey** in the capture script over every screen it opened
(reader with cards, the portrait sheet, Search with results, Reading mode
with a quick translation, Sources and Explain, the Library, Settings →
Reading), at all three sizes: for every element holding text, the computed
`direction` and `text-align` of its block, where its lines actually sit in
the box (flush left, flush right, centred, full), and where its **last
line** sits; flagged were Arabic paragraphs set flush left, English set
flush right, and English in an RTL paragraph. Then the screenshots were
looked at.

What it found, ranked by how likely it is what the tester meant:

**A. Every Arabic paragraph in the app is set flush LEFT (ragged on the
right). Likeliest.** `index.css:396-399`:

```css
.ltr-isolate {
  unicode-bidi: isolate;
  text-align: left;
}
```

`text-align` is inherited, and `left` is an absolute value, so every
`dir="rtl"` block inside an `ltr-isolate` container that does not set its
own alignment draws its lines from the left edge. The reader's root is one
(`ReaderScreen.tsx:654`, since the first commit), so **the book text
itself** is flush left: computed `text-align: left`, `direction: rtl`, last
line of every multi-line paragraph at the left edge, at all three sizes
([margins--600x960-light](ui-feedback/before/margins--600x960-light.png):
"هذا الكتاب." ends each paragraph at the left;
[margins-nopanel--1440x900-light](ui-feedback/before/margins-nopanel--1440x900-light.png)).
The same on every card: the source Arabic (`TranslationCardView.tsx:205-212`),
each segment's Arabic (`:1281-1300`; a one-line segment such as "الإخلاص" or
"(١٢) قال: هذا اختبار" sits at the card's left edge with the rest of the
line empty), Sources quotes (`SourcesCardView.tsx:92`, `:304`), Explain's
Arabic, the quick translation's vowelling (`QuickTranslationView.tsx:67-77`),
the header's book title (`ReaderHeader.tsx:84`), and Settings → Reading's
sample verse (`ReadingSection.tsx:111-122`).
[align-card-panel--960x600-light](ui-feedback/before/align-card-panel--960x600-light.png),
[-dark](ui-feedback/before/align-card-panel--960x600-dark.png),
[align-card-panel--1440x900-light](ui-feedback/before/align-card-panel--1440x900-light.png),
[align-card-sheet--600x960-light](ui-feedback/before/align-card-sheet--600x960-light.png),
[-dark](ui-feedback/before/align-card-sheet--600x960-dark.png),
[align-quick--960x600-light](ui-feedback/before/align-quick--960x600-light.png),
[align-quick--600x960-light](ui-feedback/before/align-quick--600x960-light.png),
[align-quick--1440x900-light](ui-feedback/before/align-quick--1440x900-light.png),
[align-settings-sample--960x600-light](ui-feedback/before/align-settings-sample--960x600-light.png).
*Why those words:* this is the one alignment fault visible on every screen
with Arabic on it, and it is exactly the tester's sentence with left and
right exchanged ("left aligned while it should be right aligned"), an easy
swap when feedback is passed on, or when describing which edge is ragged.
The owner's premise "the Arabic is right-aligned" is, measured, not true in
the reader or on the cards today. *Fix:* `text-align: start` in
`.ltr-isolate` (one line). `start` resolves per element: English containers
stay left, and an inherited `start` resolves to right in every `dir="rtl"`
block below them. No element combines `ltr-isolate` with a `text-*`
alignment utility (grep), and the rule is unlayered as it is today, so
nothing else changes precedence. Alignment does not move a line break, so no
block's height changes: trap 7 is untouched (R and S must report exactly
main's counts).

**B. The Library card's title and author are right-aligned inside a card
whose every other line is left-aligned. Possible; the words match
literally.** `LibraryBookCard.tsx:78-88`: a `text-right` button holding the
`dir="rtl"` title and author, under left-aligned Pin/arrows and above
left-aligned "Volumes / Pages / Source / Profile" labels and the Read button
([library--1440x900-light](ui-feedback/before/library--1440x900-light.png),
[library--960x600-light](ui-feedback/before/library--960x600-light.png)).
On the PC — where the same tester was looking at the Library for item 3 —
the Arabic title sits at the far right of a wide, otherwise left-to-right
card. *Fix if it is this one:* none to the Arabic (the owner's rule); either
explain it to the tester, or (alternative) give the title its own line
centred, or mirror the card's chrome. Recommended: no change.

**C. The text column sits right of centre.** The 52 px rail spacer is always
reserved on the left (`ReaderScreen.tsx:752-757`) and the gutters are equal,
so the text is 100 px from the left edge and 48 px from the right in
portrait, 160/108 at 960 without the panel, 400/348 at 1440
([margins--600x960-light](ui-feedback/before/margins--600x960-light.png)).
A tester could call the whole block "right aligned". *Fix:* item 1's gutters
(D1) bring portrait to 68/48; nothing more proposed.

**D. Search results: the ج/ص line under each snippet is set left-to-right and
flush left, under snippets set flush right.** `SearchPanel.tsx:110-117`
(`p dir="ltr" class="ltr-isolate"` inside a `text-right` button)
([jump-search-digits--960x600-light](ui-feedback/before/jump-search-digits--960x600-light.png)).
Unlikely on its own (it is small text). *Fix:* the line `dir="rtl"`,
inheriting the button's right alignment; folded into step 3b, which rewrites
the panel anyway.

**E. Ragged, not justified.** Printed Arabic is justified; the reader
(whichever edge it is flush to) is not. A tester used to print might say the
text is "aligned to one side". *Fix if wanted:* `text-align: justify` on
`.arabic` blocks in the reader (justification stretches spaces and moves no
line break, so heights stay). Q21; not recommended now.

**Looked for and not found** on the surveyed screens: English drawn
right-aligned or in an RTL paragraph (the survey flagged none); a mixed line
taking the wrong paragraph direction (an English line opening with
"الإخلاص" or "الفقرة ١" is laid out LTR, the Arabic word first on the
left, as `dir="ltr"` plus `<bdi>` intends —
[align-card-panel--1440x900-light](ui-feedback/before/align-card-panel--1440x900-light.png),
[align-quick--960x600-light](ui-feedback/before/align-quick--960x600-light.png));
brackets, digits or a trailing period mirrored ("(١٢)", "(12) … p. 12." and
"(١) حاشية" all render in order). `dir="auto"` in the folder heading's name
field and the four Settings lists did not show anything wrong.

**Not surveyed** (the capture script seeds no entities, so these were not
opened): the verse, ḥadīth, narrator and dictionary sheets, the TOC drawer,
note and sharḥ cards, popovers, the import and catalog screens. Candidate A's
fix reaches every `dir="rtl"` block in them too; U's dump-compare will show
which change (step 1).

### Layers

`node scripts/check-layers.mjs` at e5f5d57: no cycle, all eleven rules
hold. This plan adds **no new directory edge**: `ui/reader → ui`
(`useLayoutMode.ts`, already 4 imports), `ui/settings → ui` (already 2),
`ui/reader → lib` (already 21), `ui → library` (already 5), `ui → ui`
(a new hook beside `useLongPress.ts`). Nothing imports across a forbidden
rule; `docs:map --check` will still pass, and each step runs it.

## Design

### D1. Item 1: trim the gutters by default, and a Text width choice (recommended: both)

**Defaults (no setting).** The gutters become what the furniture needs:
**right 48 px** at every size (the 44 px tap target, +4) and **left 64 px**
from 640 px (the ج/ص citation's 64) or **16 px** below 640 (only the
translated bar, `-left-3`, is drawn there). Today: 80/80 and 48/48.

**The setting.** `AppSettings.readingWidth?: 'narrow' | 'medium' | 'full'`,
optional, unset meaning the default (as `theme` is: a later default reaches
every device that never chose). The value caps the **text**, not the box:

| Choice | Text cap | Note |
| --- | --- | --- |
| Narrow | 672 px (42rem) | today's cap |
| **Medium** (default) | 832 px (52rem) | ≈ 74 chars a line at 26 px |
| Full | none | fills the column |

Computed text widths and gaps (left / right) with the new gutters:

| Size, state | Today | Narrow | **Medium** | Full |
| --- | --- | --- | --- | --- |
| 960 panel shown (432) | 310 (132 / 80) | 358 (116 / 48) | 358 | 358 |
| 960 panel shown, `PANEL_MAX_SHARE` 0.40 (Q5) | — | 406 (116 / 48) | 406 | 406 |
| 960 panel hidden | 672 (160 / 108) | 672 (168 / 100) | 776 (116 / 48) | 776 |
| 600 portrait | 452 (100 / 48) | 484 (68 / 48) | 484 | 484 |
| 1440 panel shown (460) | 672 (177 / 125) | 672 (185 / 117) | 810 (116 / 48) | 810 |
| 1440 panel hidden | 672 (400 / 348) | 672 (408 / 340) | 832 (328 / 260) | 1256 (116 / 48) |

With the panel beside the text at 960 the cap never binds; only the gutters
and the panel's share do, which is why Q5 asks about 0.40 (the panel would
be 384 px, still above `PANEL_MIN_WIDTH` 300). *Corrected in step 2a's
review:* the share is a ceiling (`clampPanelWidth`, applied during the drag
too), so the divider drags the panel narrower than it, never wider; going back
to 432 px would take a code change. `MIN_READING_WIDTH` (420, gutters included) and
`SIDE_BY_SIDE_MIN_WIDTH` are **not** changed, so the panel switches between
beside and sheet at exactly the same screen sizes as today; the narrowest
side-by-side text grows from 260 to 308 px by the gutters alone.

**Where.** The cap map and gutter constants in `ui/useLayoutMode.ts` (beside
`MIN_READING_WIDTH`; both `ui/reader` and `ui/settings` already import it).
`BlockList.tsx:546` takes the cap as a prop from `ReaderScreen` and sets
`maxWidth` (cap + 112, or none) in its style, with padding classes `pl-4
pr-12 sm:pl-16`. The setting is a select in **Settings → Reading**
(`ReadingSection.tsx`, after Line height) labelled "Text width", with a hint
saying what it does beside the card panel ("with the cards beside the text
on a tablet the panel decides; this matters with the panel hidden and on a
wide screen"). Q4 asks Reading vs Display.

**Trap 7.** Width changes the line count of every block, therefore its
height. What carries that:

- *Estimates*: `columnWidth` is measured (`BlockList.tsx:395-406`), so
  `textHeightFor` follows any width; no constant there encodes 672 except the
  first-render default `useState(672)` (`:395`, replaced in the same
  layout effect before paint) and `textHeightFor`'s comment, which step 2b
  updates. A new width is the same event as a rotation or the panel toggle.
- *`TYPE_CHROME`*: vertical margins and padding only; the gutters are
  horizontal. Unchanged and still equal to `TYPE_CLASS`.
- *Reading position*: a block order, restored with `scrollToOrder`; the width
  is changed in Settings, so the reader remounts and restores by order on
  return. R gets a scenario for exactly that round trip (step 2b).
- *Selection pins*: block ids; unaffected. Offsets come from stored text.
- *Checks*: R runs all its scroll and jump checks at the new default width at
  both tablet profiles; step 2b adds one scenario per profile that sets
  Narrow and Full in the settings row, reloads, and checks a ص jump lands
  just below the header with blocks edge to edge, and that a Settings round
  trip keeps the top block (±1). S at the new defaults.

**Reading mode** uses the same `BlockList`, so its paragraphs and the quick
translations under them take the same width. **Shares**: `ShareStorageAdapter`
returns the visitor's own settings (`ShareStorageAdapter.ts:418-419`), so a
visitor reads at their own choice, Medium if they never chose. The settings
row travels in the work backup and the whole-tablet transfer, so a choice
made on the PC reaches the tablet with a restore; the caps are in px and
Medium is identical at 960 with the panel, so this is harmless (R9).

**Alternatives.** A slider (continuous px) instead of three steps: harder to
name, to test (R would need a value per run) and to describe on the tablet;
rejected unless the owner prefers it (Q3). Defaults only, no setting: the
desktop with the panel hidden stays at the cap someone has to pick for
everyone; rejected. A cap in `em` (characters a line constant as the font
grows): a larger font for the eyes would then widen the column; rejected,
noted in Q3.

### D2. Item 2: Search learns page numbers; the header input goes

**One pure parser.** `lib/arabic.ts` gains `foldDigits(input)` (٠–٩ and ۰–۹
to 0–9) and `readPageQuery(input): { volume: number | null; page: number } |
null`, which accepts the **whole** trimmed query in one of these forms and
nothing else (Q7): `N`, `ص N`/`صN`, `ج V ص N` (either order, with or without
spaces), `V/N`; any digit set, mixed allowed. Everything else — a word, a
number inside a phrase — is `null`. `parseArabicNumber` is **not** changed:
it feeds the Shamela parsers, and teaching it ۰–۹ is a parsing change V
must judge on real pages (Q9).

**SearchPanel.** When `readPageQuery(query)` is not null, the panel shows,
above the text results, one **"Go to ج٢ ص١٢"** row per `PageMeta` with that
printed page (and that volume, if one was typed): the volume the reader is in
first (`currentMeta.volume`), then the others in ascending order. A row is a
button named "Go to page …" (Q6 wording). If no page matches, one disabled
row: "No page ١٢ in this book" (in a share: "in this chapter"). The text
search still runs below them (Q6): "١٢" is a real term in a Shamela book
(footnote markers, "ص ١٢" in the text), so both are offered, page rows first.
A one-digit query has no text search (the existing two-character floor) and
only the rows. **Enter** goes to the first row; with no row it does nothing,
as today. The status line's idle hint becomes "Type a word, or a page number
(١٢, ج٢ ص١٢). Diacritics are ignored." The placeholder stays
`بحث في هذا الكتاب…` (S, R and U find the box by it).

**Choosing a row** closes Search and then jumps: `ReaderScreen` passes
`onJumpToPage(pageIndex)` which sets `showSearch` false and, two animation
frames later (after the column is gone and the text has its width back),
calls `jumpToPage`. Jumping first and closing after would aim from the
narrow column's heights and leave `settleOn` to chase a width change; closing
first means the jump is computed exactly as Contents' is today. The landing
is `jumpToPage` → `scrollToIndex(start)` → `settleOn`, unchanged.

**Volumes.** "Page N" is the **printed** page (ص), as the input meant. Where
printed pages repeat across parts, each part's page is its own row. A book
with no printed numbering on a page (`printPage` null) cannot be reached by
number today and still cannot; Q8 asks whether "page N" should then mean the
Nth page in Shamela's own numbering.

**The header.** `JumpToPage` and its import of `parseArabicNumber` go. The
ج/ص chip becomes a button that opens Search with the box focused (Q10), so
the jump is one tap from where it was. Expected effect: the portrait header
fits one line (not measured; the inputs and Go take about a third of today's
first line), which gives the text about 40 px more height and every popover
more room.

**Every path, and what happens to it:** the header inputs and Go — removed;
Enter in them — becomes Enter in Search; the ج/ص chip — opens Search (Q10);
Contents — unchanged (`jumpToPage`); Reading mode — the same header and
Search, so the same; shares — Search stays, rows only for shared pages;
popovers — none involved; R's three uses and `jumpToPrinted` — rewritten to
open Search, type the number, and press the "Go to page" row (`exact` page
label), which also closes Search, so the twelve scenarios that call
`jumpToPrinted` continue from the same state as today.

**The search column's width** (found while measuring, Q11). If Search keeps
its 384 px column whatever is left, a page row is fine (Search closes before
the jump) but text results at 960 with the panel still show the reader at 0
px. Recommended (step 3d): side by side, Search **takes the card panel's
place** while open (one side column at a time), and in the sheet layout it is
a **drawer over the text** like Contents, closing on a result or a page row.

**Alternatives.** A search field always visible in the header: more width the
portrait header does not have. Keeping a ص-only mini input: the redundancy the
owner asked to remove.

### D3. Item 3: drag to reorder with Pointer Events (no dependency)

**The gesture**, in one new hook `ui/useCardDrag.ts` that replaces
`useLongPress` on the card (the hook keeps `useLongPress`'s timer, slop,
click-swallowing and `contextmenu` handling, moved verbatim where unchanged):

- *Touch and pen*: press and hold 500 ms without moving more than 10 px →
  the card **lifts** (armed: a shadow and a slight scale; no haptic, Q20).
  Lift without moving → **the menu opens**, as a long press does today (Q14).
  Move after the lift → **drag**. Move before 500 ms → it was a scroll; the
  hook lets go and the browser scrolls as today.
- *Mouse*: button down and a move of more than 6 px → drag at once (no
  hold; a mouse does not scroll by dragging). A press without movement is a
  click, so the title still opens the book; a 500 ms hold without movement
  still opens the menu on lift; right-click still opens it (Q12).
- *Not hijacking the tablet's scroll*: the card keeps `touch-action: pan-y`,
  so a swipe that starts on a card scrolls the Library. Only once armed does
  a **non-passive `touchmove` listener on the card** call `preventDefault`,
  which stops the scroll the browser would otherwise begin; React's own
  touch handlers are passive and cannot do it, so the listener is attached in
  an effect. On arming the card takes **pointer capture**, so moves keep
  coming to it wherever the finger goes. This answers the README's first
  objection: the page only stops scrolling after a deliberate, still,
  half-second hold.
- *Not starting a text selection*: the card is already `select-none` and
  `-webkit-touch-callout: none` (since the folders work), and `contextmenu`
  is cancelled. That answers the second.
- *Cancel*: `pointercancel` (the system took the gesture), **Escape**, or a
  drop outside every grid and heading → nothing is written, the card goes
  back.
- *The drop indicator*: a 3 px bar in `--color-accent` (an existing token;
  check C has nothing new to measure) drawn between two cards — vertical in a
  row, horizontal in a single column — absolutely positioned in the grid.
  The dragged card stays in place at reduced opacity, and a fixed copy (title
  and author only) follows the pointer.
- *Where it lands — in the layout's direction*: the insertion index in a
  section's grid is the number of cards that come before the pointer in
  reading order: a card is before it if the pointer is below the card's
  bottom, or in the card's row and past its middle **in the grid's
  direction** — `getComputedStyle(grid).direction`: right of the middle in
  LTR, left of it in RTL. The Library is `dir="ltr"` today, so rows run left
  to right; if Q16 makes it RTL, the same code reverses.
- *Autoscroll*: within 48 px of the Library box's top or bottom edge (the box
  at `LibraryScreen.tsx:266`, not the page), a `requestAnimationFrame` loop
  scrolls the box at a speed growing toward the edge, and recomputes the
  drop target as the cards pass under the finger.
- *Across sections* (Q13, recommended yes): every visible section's grid is a
  drop zone, and so is each folder's heading (a collapsed or empty folder: the
  book goes to the folder's top, Q17). Dropped in another section, the book
  takes that section's placement (Pinned: pinned; a folder: filed there and
  unpinned; Unfiled: unfiled and unpinned) **at the drop index**. The Pinned
  section exists only while something is pinned, so a first pin is still the
  Pin button. A pinned book dragged out is unpinned and filed where it
  lands (today Unpin sends it back to its old folder; Q13).

**The rule** is one new pure function in `library/arrangement.ts`:
`placeBook(sections, placements, folders, book, target: { section:
SectionKey; index: number }, now)`, returning the rows to write: the target
section's books renumbered 0, 1, 2… with the book inserted at `index` and its
`pinned`/`folderId` set for that section; a drop at its own place returns no
rows. The source section is not renumbered (positions are relative; the gap
is harmless, as after a delete). `moveBook` stays for the menu's Move
earlier / Move later. The write goes through the existing `writePlacements`
queue, computed from the stores at its turn.

**The card and the menu.** The card keeps **Pin** and **⋯**; the two arrows
go. The menu's "Move up / Move down" become **"Move earlier / Move later"**
(Q15) — the keyboard and screen-reader path, and the fallback where a drag is
awkward. The Library hint (`LibraryScreen.tsx:329`) becomes "Drag a book to
move it (hold it first on a touchscreen), or tap its ⋯ to pin it or file it
in a folder."

**Why no library.** The platform has everything needed: Pointer Events with
capture, a non-passive `touchmove`, `getBoundingClientRect`, and
`requestAnimationFrame`. The candidate, `@dnd-kit/core` with
`@dnd-kit/sortable`, would give sensors, collision detection and keyboard
dragging, but this grid has at most a few dozen cards in at most a handful of
sections, the keyboard path is the menu, and the touch sensor would still
need the same delay-and-tolerance tuning on the tablet. Its size has not been
measured here; if the owner wants it considered, it is measured from a build
first (CLAUDE.md's rule) — not recommended.

**Alternatives.** Keep the arrows and make them direction-aware (← →
in a row, ↑ ↓ in one column): no new gesture, but still four buttons per
card and still two meanings for one arrow in a wrapped grid; rejected, it is
not what the owner asked. HTML5 drag and drop (`draggable`): no touch support
in Android Chrome's sense the owner needs; rejected.

### D4. Item 4: conditional on Q1

The step does nothing until the owner names a candidate. For **A** (the
recommendation): `index.css:398` `text-align: left` → `text-align: start`,
with the comment above it saying why (an inherited `left` set every Arabic
island flush left; `start` resolves per element). For **B**: no code (or the
owner's chosen alternative). **C** is item 1. **D** goes into step 3b. **E**
only if Q21 says so (`text-align: justify` on the reader's blocks, behind a
setting or not). Q1b asks whether A is fixed even if the tester meant
something else — it is a defect on its own.

## Steps

| Step | Files | What changes | Checks | Risk |
| --- | --- | --- | --- | --- |
| 0 | `docs/refactor/FOUND_ISSUES.md`, `docs/STATUS.md` | file: the search column leaves the text 0 px (960, panel) / 68 px (600); the Arabic is set flush left (if Q1b keeps it a separate issue); STATUS row "UI feedback (four items)" | docs:map `--check`, X | none |
| 1 | `src/index.css` (per Q1: A) | `.ltr-isolate { text-align: start }` | T B L C S R U (`.html` identical; PNG dump-compare, list) X; M | low |
| 2a | `src/ui/useLayoutMode.ts`, `src/ui/reader/BlockList.tsx`, `blockLayout.ts` (comment) | gutters 64(16)/48 by default; (Q5) `PANEL_MAX_SHARE` 0.40 | T B L C S R U X; M | medium |
| 2b | `src/types/settings.ts`, `src/ui/useLayoutMode.ts`, `ReaderScreen.tsx`, `BlockList.tsx`, `ui/settings/ReadingSection.tsx`, `scripts/verify-reader-scroll.mjs` | `readingWidth` (optional), Text width select, the cap; R's width scenarios | T B L C S R (+2 scenarios ×2 profiles) U D X; M | medium |
| 3a | `src/lib/arabic.ts`, `scripts/verify-parsers.ts` | `foldDigits`, `readPageQuery`, no caller; V's cases | T B L X; V (owner) | low |
| 3b | `src/ui/reader/SearchPanel.tsx`, `ReaderScreen.tsx`, `scripts/verify-reader-scroll.mjs` | "Go to page" rows, Enter, close-then-jump; candidate D's line; R's new scenarios (header input still there) | T B L C S R P U X | medium |
| 3c | `src/ui/reader/ReaderHeader.tsx`, `scripts/verify-reader-scroll.mjs` | header input and Go removed; ج/ص chip opens Search (Q10); `jumpToPrinted` and `:355-367`, `:408-411` through Search | T B L C S R P U X; M | medium |
| 3d (Q11) | `ReaderScreen.tsx`, `SearchPanel.tsx`, R | Search takes the panel's place side by side; a drawer in the sheet layout | T B L C S R P U X; M | medium |
| 4a | `src/library/arrangement.ts` | `placeBook`, no caller | T B L X | low |
| 4b | `src/ui/useCardDrag.ts` (new), `LibraryBookCard.tsx`, `LibraryScreen.tsx`, `useLongPress.ts` (if its pieces move), `scripts/verify-library.mjs` | drag on touch, pen and mouse, drop indicator, autoscroll, cancel; arrows still shown | T B L C Lib U X | medium |
| 4c | `LibraryBookCard.tsx`, `LibraryBookMenu.tsx`, `LibraryScreen.tsx`, `scripts/verify-library.mjs`, README | arrows removed, Move earlier / later, hint text; README section rewritten | T B L C Lib U X; M | low |
| 5 | `docs/refactor/phase2/markup.sha256` | U's PNG lines re-recorded **in the container** (Q18) | U (container) | low |

Item 3 (steps 4a–4c) touches nothing the reader steps touch and can run on
its own branch in parallel (Q19). Every commit ends with the
`torjuman-reviewer` (X); the next does not start until it is in; the owner's
word comes before each step merges.

## Per step

Every step: branch `claude/<topic>`, PR listing the features touched and how
each was checked, with "after" screenshots from the capture script (`node
scripts/capture-ui-feedback.mjs after`, copied into the PR, synthetic books only) at 960×600 and
600×960, light and dark where the step changes colour-bearing pixels.
`npm run layers -- --check`, `npm run docs:map -- --check` and
`npm run verify:contrast` before every push.

### Step 0 — record what was found (docs only)

- FOUND_ISSUES: (1) the search column's fixed 384 px leaves the reader 0 px
  at 960×600 with the panel and 68 px at 600×960 (this plan's table, the two
  screenshots); (2) unless Q1 names it as the tester's item, `.ltr-isolate`'s
  `text-align: left` sets every Arabic island flush left (candidate A's
  evidence) — if Q1 names A, it is fixed in step 1 and not filed.
- STATUS: one "In progress" row, "UI feedback: text width, page jump in
  Search, drag in the Library, Arabic alignment", plan link.
- Checks: `docs:map -- --check` (`--issues` count +1 or +2), X.

### Step 1 — item 4 (only after Q1). Branch `claude/arabic-alignment`

- Candidate A: `src/index.css:398` → `text-align: start;`, comment rewritten:
  an inherited `left` is absolute and set every `dir="rtl"` block below an
  English container flush left — the reader's own paragraphs included — while
  `start` resolves in each element's direction. Callers: none; it is CSS.
- Docs: README — the README has no section on direction (the reasoning is
  in `components/BidiText.tsx` and `index.css`), so a new subsection
  "Direction and alignment" under "Things you should know": every English
  container is `dir="ltr"` and isolated, every Arabic island `dir="rtl"`, and
  alignment is inherited as `start` so each resolves in its own direction; STATUS
  row; no ARCHITECTURE flow; imports unchanged (docs:map `--check` only).
- Checks: T; B (CSS only: the JS chunks identical, the CSS chunk by one
  declaration — `compare-bundles` on the JS); L; C (no colour); **S and R
  exactly main's counts and report lines** (alignment moves no line break; a
  difference is a finding, R1); U: every `.html` line identical (the DOM does
  not change); PNGs dump-compared with the parent on the same machine
  (`VERIFY_OUT=.verify/markup/parent` on the parent, `--compare`), and the
  PR lists every changed capture. **Expected to change** (every capture
  showing an Arabic block narrower than its box): `reader-page`,
  `reader-page-cards`, `reader-cards`, `reader-retranslate`,
  `reader-sources`, `reader-card-vowels`, `reader-popover`,
  `reader-sheet-open`, `reader-reading-mode`, `reader-reading-mode-vowelled`,
  `reader-quick-tab`, `reader-quran`, `reader-quran-compiled`,
  `reader-quran-similar`, `reader-hadith`, every `reader-hadith-sharh-*`,
  `reader-biography`, `reader-meaning`, `reader-meaning-cached`,
  `theme-default`, `theme-light-chosen`, `theme-dark-chosen`,
  `settings--reading`, `settings-tab-reading`, `settings-tab-reading--bar`,
  each at both sizes and, for the plain build, both themes. **Expected not
  to change**: `library` (titles carry `text-right`), `reader-toc`
  (`text-right`), `reader-search` (snippets in a `text-right` button),
  `import*`, `catalog*`. Anything else that changes is reviewed and named.
- M (tablet, staged build): open a book in Study — the **last line of each
  paragraph ends at the right edge**, and a short paragraph sits at the
  right; open the cards (beside, and the sheet in portrait) — each card's
  Arabic starts at the right; Reading mode, tap a paragraph — the English
  under it is still left-aligned; Settings → Reading — the sample verse sits
  at the right. Dark too.
- Gap: the sheets were not in the "before" survey; U's dump-compare shows them.

### Step 2a — item 1, the gutters. Branch `claude/text-width`

- `useLayoutMode.ts`: `GUTTER_RIGHT = 48` (the marker side),
  `GUTTER_LEFT = 64`, `GUTTER_LEFT_NARROW = 16` (below 640, where the ج/ص is
  hidden; named by side, not start/end, as the `pr-`/`pl-` classes are), each with a comment naming the furniture it holds; per Q5,
  `PANEL_MAX_SHARE` 0.45 → 0.40 with its comment.
- `BlockList.tsx:538-546`: the comment block rewritten (the "52rem − 2×5rem"
  arithmetic is history now); classes `px-12 sm:px-20` → `pl-4 pr-12
  sm:pl-16`; `max-w-[52rem]` → `max-w-[49rem]` (672 + 112 = 784 px: the
  text cap is unchanged in this step, only the gutters).
- Callers: none beyond `BlockList` in the app; `BlockRow`'s absolute offsets
  are unchanged and must still fit (the tap target is 44 inside 48; the ج/ص 64
  inside 64). Two checks encoded the 0.45 share and are updated here (found by
  step 2a's review): R's divider-drag scenario (it reads the share from the
  source, and its first drag is 60 px, not 120, so it stays above
  `PANEL_MIN_WIDTH` from a 384 px start) and V's 900 px clamp case (derived
  from the share).
- Checks: T, B, L, C; **R** both profiles (all scroll, jump, panel and
  divider checks at the new widths; this is the trap 7 check), **S** both
  profiles; U `.html` changes for every reader capture (the padding
  classes), PNGs dump-compared and listed — expected: every reader capture
  with text and `theme-*`; not expected: anything outside the reader; **V**
  on the owner's PC (the clamp case).
- M: 960×600 landscape with the panel — the text reaches closer to the panel
  (about 48 px more text, 96 with Q5), the card dot and the margin tap still
  work at the right edge of the text, the ج/ص citation still shows at the
  left; portrait — the text starts closer to the left edge (68 px), the right
  margin tap still works with the thumb.

### Step 2b — item 1, the Text width choice. Same branch

- `types/settings.ts`: `readingWidth?: ReadingWidth` with a comment (optional;
  unset reads as `DEFAULT_READING_WIDTH`; no `DB_VERSION` change by the
  owner's ruling on optional fields).
- `useLayoutMode.ts`: `READING_WIDTH_CAP: Record<ReadingWidth, number | null>`
  (672, 832, null), `DEFAULT_READING_WIDTH = 'medium'`.
- `ReaderScreen.tsx`: passes `textCap` to `BlockList`; `BlockList` sets
  `style.maxWidth` (cap + gutters, or none) instead of the `max-w` class.
- `ReadingSection.tsx`: the "Text width" select and hint (D1).
- `blockLayout.ts:50-56`: `textHeightFor`'s comment no longer names "the 42rem
  desktop column".
- `scripts/verify-reader-scroll.mjs`: one scenario per profile, "each text
  width: a ص jump lands below the header, blocks edge to edge" (Narrow, then
  Full, set in the settings row and reloaded), and "the text width changed
  in Settings and back: the top block is kept (±1)".
- Docs: README new section "## The text column" (gutters and what they hold,
  the three widths, why the cap and not the panel decides on a tablet, the
  trap 7 note); STATUS row; CLAUDE.md's map unchanged.
- Checks: T, B, L, C; R (with the new scenarios: counts +4); S; **D**
  (`verify:storage`: a new optional settings field must not move its record;
  if D's settings rows include the field set, the record moves — expected
  unchanged); U: `settings--reading`, `settings-tab-reading`,
  `settings-tab-reading--bar` change (`.html` and PNG); every reader capture
  at 600×960 unchanged from 2a (Medium = Narrow there); at 960×600 the
  reader captures with the panel hidden (`reader-collapsed` crop, `reader-page`
  if it is captured collapsed) change.
- M: Settings → Reading → Text width: Narrow, Medium, Full — back in the book
  each time, the same paragraph is at the top; with the cards hidden in
  landscape the three are visibly different; with them shown they are the
  same; a shared link opened on the tablet uses the tablet's own choice.

### Step 3a — the page-number parser. Branch `claude/search-page-jump`

- `lib/arabic.ts`: `foldDigits`, `readPageQuery` (D2), each with a comment
  saying which forms and why a number inside a phrase is not a page.
  `parseArabicNumber` untouched (Q9).
- `scripts/verify-parsers.ts`: cases — "12", "١٢", "۱۲", "ص١٢", "ص 12", "ج2
  ص12", "ص١٢ ج٢", "2/12", "٢/١٢", "۲/۱۲" → pages; "باب 12", "12 حديث", "",
  "ج2" alone, "1.5" → null.
- Checks: T, B (no caller, tree-shaken: JS identical), L, X; **V on the
  owner's PC** (the new cases; nothing else in V moves since no parser
  changed). Gap: V cannot run here (`fixtures/` missing; expected).

### Step 3b — "Go to page" in Search. Same branch

- `SearchPanel.tsx`: props `currentVolume`, `onJumpToPage`; the rows (D2), the
  disabled "No page" row, Enter; the idle hint; candidate D's ج/ص line
  `dir="rtl"`. `ReaderScreen.tsx:833-845`: `onJumpToPage` closes Search, waits
  two frames, calls `jumpToPage`.
- The header input stays this step, so nothing else moves.
- `scripts/verify-reader-scroll.mjs`: new scenarios per profile — "١٢",
  "۱۲" and "12" each offer one Go row first and text results under it;
  pressing it closes Search and puts the page's first block just below the
  header (the `:358-363` criterion), blocks edge to edge; Enter does the
  same; a page not in the book shows the disabled row. A two-volume synthetic
  book for "ص١٢" (two rows, the current volume first) and "ج٢ ص١٢" (one row).
- Checks: T, B, L, C, S, R (+scenarios), **P** (`verify:translate`; its
  record should not move — if it holds the header or search text, the PR
  names the lines), U: `reader-search` unchanged (its query is a word);
  nothing else, X. (*Corrected in step 3b:* `reader-search` does change —
  its `.html` holds the search column, now with `enterkeyhint="search"` on the
  box and every result's ج/ص line `dir="rtl"` (candidate D); its PNG moves
  with the ج/ص lines. R5's first aim is judged by counting the jump's writes.)
- M: none needed before 3c (the tablet sees it with 3c).

### Step 3c — the header input goes. Same branch

- `ReaderHeader.tsx`: `JumpToPage` and its `parseArabicNumber` import removed;
  `pageMeta` and `jumpToPage` props dropped if unused; the chip becomes a
  button ("Find a word or a page", opens Search with focus) per Q10; the file
  comment updated.
- `scripts/verify-reader-scroll.mjs:355-367`, `:408-411`, `jumpToPrinted`
  (`:743-748`): through Search and the Go row. The criteria are unchanged.
- Docs: README new subsection "### Search finds pages too" (where the old
  input went, the number forms, volumes, why rows come before text results,
  why close-then-jump); STATUS row; ARCHITECTURE unchanged (no drawn flow
  has the page jump); docs:map (`ReaderHeader` no longer imports
  `lib/arabic`; the directory edge `ui/reader → lib` stays). (*Corrected in
  step 3c:* `ReaderHeader` still imports `toArabicNumerals` from `lib/arabic`
  for the chip, so the layer map does not move.)
- Checks: T, B, L, C, S, R (counts as main + 3b's), P, U — **expected to
  change**: `reader-header` (both sizes, both themes), and every full-screen
  reader capture (the header is in it): `reader-page`, `reader-page-cards`,
  `reader-reading-mode`, `reader-reading-mode-vowelled`, `reader-quick-tab`,
  `theme-default`, `theme-light-chosen`, `theme-dark-chosen`; at 600×960
  also anything placed against the header (the popover and sheet captures,
  if the header is now one line) — listed from the dump-compare.
- M: the header on the tablet in both orientations — no ج/ص boxes; in
  portrait it is one line and the title is readable; tap the ج/ص chip →
  Search opens with the keyboard; type ١٢ on the Arabic keyboard → "Go to
  …" row first; tap it → Search closes and page 12 is at the top under the
  header; type a word → results as before; the same in Reading mode and in
  a shared link.

### Step 3d — the search column's place (only if Q11 says yes). Same branch

- `ReaderScreen.tsx`: side by side, while `showSearch` the card panel and
  divider are not rendered (the edge tab neither); in the sheet layout
  `SearchPanel` renders in a drawer like `TocDrawer` and a result or a page
  row closes it. The panel's collapsed state is not touched.
- R: a scenario at 960×600 with the panel shown — Search open, the text
  column at least `MIN_READING_WIDTH`; a result tap centres its block;
  portrait — the drawer covers the text, a result closes it and centres.
- Checks: T, B, L, C, S, R, P, U (`reader-search` at 600×960 becomes the
  drawer), X. M: search at 960 landscape with the cards shown and in
  portrait.

### Step 4a — the drop rule. Branch `claude/library-drag`

- `library/arrangement.ts`: `placeBook` (D3) with its comment.
- Checks: T, B (no caller), L, X. Its behaviour is checked through the screen
  in 4b (no unit runner here; V is not the place for a UI rule).

### Step 4b — drag. Same branch

- `ui/useCardDrag.ts` (new): the gesture of D3; the timer, slop, swallowed
  click and `contextmenu` from `useLongPress` (moved verbatim, comments kept;
  `useLongPress.ts` either re-exports them or is deleted in 4c with the
  owner's OK — CLAUDE.md's Never on deletions; Q23).
- `LibraryBookCard.tsx`: the hook instead of `useLongPress`; `data-` hooks for
  the indicator; the lifted style. `LibraryScreen.tsx`: drop zones per
  section grid and folder heading, the indicator, the fixed copy, autoscroll,
  and the write through `writePlacements` + `placeBook`.
- `scripts/verify-library.mjs`, per profile: **touch** (CDP
  `Input.dispatchTouchEvent`: start, 700 ms, moves in steps, end) and on the
  desktop **mouse**:
  - drag 880006 after 880005 in "Other books" → layout and stored rows;
  - at 960×600 and 1280×800 a drop on the **left half** of the second card
    of a row inserts before it, on the right half after it (the row
    direction);
  - a quick swipe (no hold) starting on a card scrolls the box and changes
    nothing (scrollTop grew, layout and rows unchanged, no menu);
  - long press and lift without moving → the menu (the existing check,
    kept);
  - drag then `touchCancel` (touch) / Escape (mouse) → nothing written;
  - drag to the box's bottom edge → it scrolls (autoscroll);
  - per Q13: into the folder (filed at the drop index), out of Pinned
    (unpinned), onto a collapsed folder's heading (its top);
  - a click on the title still opens the book (mouse), a tap on it (touch);
  - screenshots `05-dragging` (indicator shown) into `.verify/library/`.
  The arrows' checks stay this step (they still exist).
- Checks: T, B, L, C (the indicator uses `--color-accent`; no new colour),
  **verify:library** all three profiles, U: `library` unchanged (no drag in
  U), X. S and R are not affected (no reader code).
- M: deferred to 4c.

### Step 4c — arrows out, words in. Same branch

- `LibraryBookCard.tsx`: the Move up/Move down buttons and `ArrowIcon` go;
  `canMoveUp/Down`, `onMove` props go; the file comment says why drag now.
  `LibraryBookMenu.tsx:72-77`: "Move earlier" / "Move later". The hint at
  `LibraryScreen.tsx:329` and `:368`.
- `scripts/verify-library.mjs`: the arrow checks (`:198-199`, `:210-220`)
  replaced by the drag checks of 4b; the menu's `Move up` → `Move earlier`
  (`:229-235`), plus one `Move later`; the back-to-back check (`:339-358`) presses
  Pin and the menu's Move later of another book, or a drag, before the first
  write is read back.
- Docs: README "Arranging the library" — the paragraph "Buttons and a long
  press, not drag" rewritten as "Drag, armed by a long press": why the
  decision changed (the tester; the PC's rows), how each old objection is
  met (D3), what a long press now does; STATUS row "Library folders, pin and
  move books" updated; the README's verify:library sentence.
- Checks: T, B, L, C, verify:library, U: **`library`** (`.html` and PNG, both
  sizes, both themes) changes deliberately; nothing else. X.
- M (tablet, Chrome and DuckDuckGo): in the Library, **swipe** up and down
  starting on a card — it scrolls, nothing moves; **hold** a card half a
  second — it lifts; lift without moving → the menu, with "Move earlier /
  Move later"; hold and **drag** to another place in the same row and in the
  next row, watch the bar, let go — the order changes and survives a reload;
  drag to the bottom of the screen — the list scrolls; drag into a folder,
  out of Pinned; the S Pen the same as a finger; the PC with a mouse; on
  DuckDuckGo, that no browser menu or text selection appears during the hold.

### Step 5 — U's PNG lines in the container (Q18)

- After the last step merges: a cloud session runs `npm run verify:markup --
  --write-manifest` in the container (DECISIONS item 98) on main, commits the
  manifest's PNG lines with the list of captures that changed since e5f5d57
  and the steps that changed them. Before it, each step's U runs check the
  `.html` lines against the manifest and PNGs by dump-compare (as dark mode
  did).

## Checks

| When | Here (container or PC) | Owner only |
| --- | --- | --- |
| Step 0 | docs:map `--check`, X | answer Q1 |
| Step 1 | T, B, L, C, S, R (main's counts exactly), U (`.html` identical; PNG dump-compare, listed), X | M (step 1 list) |
| Step 2a | T, B, L, C, S, R, U (`.html` new for reader captures; PNG dump-compare), X | M |
| Step 2b | T, B, L, C, S, R (+4), D, U, X | M |
| Step 3a | T, B, L, X | **V** (the new cases) |
| Step 3b | T, B, L, C, S, R (+scenarios), P, U, X | — |
| Step 3c | T, B, L, C, S, R, P, U (header captures), X | M |
| Step 3d | T, B, L, C, S, R, P, U, X | M |
| Step 4a | T, B, L, X | — |
| Step 4b | T, B, L, C, verify:library (touch and mouse), U, X | — |
| Step 4c | T, B, L, C, verify:library, U (`library`), X | M (Chrome, DuckDuckGo, S Pen, PC) |
| Step 5 | U in the container (`--write-manifest`, then PASS) | starts the cloud session if needed |

Q (`verify:requests`) is not affected (no provider call changes). D only in
2b (a settings field). V only in 3a (a new lib function; no parser changes).
U takes about 13 min on the owner's PC; R about as today plus the new
scenarios. The "after" screenshots for each PR: `node scripts/capture-ui-feedback.mjs after`
(about 4 min).

## Risks

- **R1. Alignment moves a line after all** (step 1). It should not — line
  breaking is independent of `text-align` — but a block whose width is
  `fit-content` somewhere could change size. Caught by S and R reporting
  exactly main's counts and by U's `.html` being identical (the DOM) while
  only PNGs move.
- **R2. `start` exposes a block that relied on the inherited `left`** (an
  `dir="rtl"` element holding something meant to sit left). Caught by U's
  dump-compare listing every changed capture, each looked at in the PR; the
  sheets not in this plan's survey are in U.
- **R3. A wider column lands jumps off target** (trap 7). Caught by R's
  existing jump and contiguity checks at the new defaults, and 2b's
  per-width scenarios. The estimates read the measured width, so nothing
  hard-codes the old one except comments.
- **R4. The gutters no longer hold their furniture** (the 44 px tap target,
  the ج/ص). Caught by R (the margin marker and margin tap scenarios), U's
  pixels, and M (thumb on the right margin in portrait).
- **R5. Close-then-jump races** (3b): the jump aimed before the column is
  gone. Two frames after the state change; R's scenario at 960×600 with the
  panel shown checks the landing; `settleOn` would still converge, but the
  scenario must pass on its first aim within its usual tolerance.
- **R6. A number meant as a word, or a word meant as a page.** Both are
  offered, page rows first; R checks the order. A page missing from the book
  says so rather than doing nothing (today it does nothing).
- **R7. Drag steals the tablet's scroll, or the tablet steals the drag.**
  Chromium's emulated touch in verify:library checks the swipe and the
  armed drag; only the tablet shows Chrome's and DuckDuckGo's real
  scroll-start and long-press behaviour (M, step 4c). If DuckDuckGo shows its
  own long-press menu, the card is a `div` with no link, `touch-callout: none`
  and `contextmenu` cancelled; if it still does, the fallback is the ⋯ menu.
- **R8. A drop writes the wrong rows** (sections, pins). `placeBook` is pure;
  verify:library checks layout **and** stored rows after every drop, and
  the back-to-back case through the queue.
- **R9. A width chosen on the PC travels to the tablet** in a backup or
  transfer. Harmless (D1); said in the README.
- **R10. U's record mixes this plan's changes with something else**. Each
  step's dump-compare is against its own parent; step 5 records once.
- **R11. Public repository.** All screenshots here and in the PRs are from
  synthetic books; the "before" set is 38 PNGs, 4.9 MB, kept in the
  repository (Q22).

## Questions

**Q1. Item 4: which candidate did the tester mean?** A (Arabic flush left
everywhere — the words exchanged), B (the Library card's right-aligned title
in a left-to-right card), C (the column off-centre), D (search results' ج/ص
line), E (ragged, not justified), or something else. Recommended: show the
tester [margins--600x960-light](ui-feedback/before/margins--600x960-light.png)
and [library--1440x900-light](ui-feedback/before/library--1440x900-light.png)
and ask which; my expectation is **A**.

**Q1b. Fix A even if the tester meant something else?** Recommended: yes — it
is a defect on its own (the reader's Arabic paragraphs end at the left
edge), one CSS line, and no line moves.

**Q2. Item 1: defaults, a setting, or both?** Recommended: **both** —
gutters trimmed for everyone (step 2a) and a three-step Text width (2b).

**Q3. The widths and the default.** Recommended: Narrow 672 / **Medium 832
(default)** / Full, in px. Alternatives: a slider; the default left at Narrow
(today's cap; then only the gutters change for someone who never chooses); caps
in characters (`em`).

**Q4. Where the setting lives.** Recommended: **Settings → Reading**, after
Line height; no control in the reader. Alternative: Display, beside Panel
position.

**Q5. `PANEL_MAX_SHARE` 0.45 → 0.40** (the panel at 960 is 384 px instead of
432; the text 406 instead of 358)? Recommended: **yes, in step 2a**, and the
owner judges it on the tablet. (*Corrected in step 2a:* the divider can only
drag the panel narrower than the share, not wider; undoing this is a
one-constant change.)

**Q6. A number that is also a search term.** Recommended: **offer both**,
"Go to ج… ص…" rows first, text results under them; Enter takes the first
row. Wording of the row: "Go to ج٢ ص١٢" (recommended) or "Go to page 12
(part 2)".

**Q7. Which inputs count as a page.** Recommended: the whole query is `N`,
`ص N`, `ج V ص N` (either order) or `V/N`, in any of the three digit sets;
anything else is text only.

**Q8. Volumes, and books without printed pages.** Recommended: "page N" is
the printed page; one row per part that has it, the current part first. For a
page with no printed number: leave it unreachable by number as today
(recommended), or fall back to Shamela's page index, labelled so.

**Q9. Teach `parseArabicNumber` the Extended digits (۰–۹) too?** It feeds the
Shamela parsers. Recommended: **no** — the new `foldDigits` is used by the
page query only; extending the old function is its own change with V.

**Q10. The ج/ص chip opens Search.** Recommended: **yes**, focused, so the jump
is still one tap from where it was.

**Q11. The search column's width** (found: 0 px of text at 960 with the
panel, 68 px in portrait). Recommended: **step 3d** — Search takes the card
panel's place side by side and is a drawer in portrait. Alternative: only
file it (step 0) and fix later; then text results at 960 with the panel stay
unreadable beside the reader.

**Q12. Mouse drag without a hold.** Recommended: **yes** (6 px of movement
with the button down starts it); touch and pen need the 500 ms hold.

**Q13. Dragging across sections.** Recommended: **yes** — into another
folder or Unfiled (refiled at the drop place), into Pinned (pinned there) and
out of it (unpinned, filed where dropped). Alternative: within a section only
for now, the menu for the rest. And: should a pinned book dragged out go
where it is dropped (recommended) or back to its old folder as Unpin does?

**Q14. Long press without moving.** Recommended: still **opens the menu** (on
lift); a long press that moves is a drag. Alternative: the long press only
arms a drag, and the menu is ⋯ and right-click.

**Q15. The menu's words.** Recommended: **"Move earlier" / "Move later"**;
the card keeps Pin and ⋯ only.

**Q16. The Library's direction.** Recommended: **stays left to right** (the
app's chrome is English; the drag code reads the direction, so a later switch
needs no drag change). Alternative: the grid right to left, the first book at
the top right.

**Q17. A collapsed or empty folder as a drop target.** Recommended: its
heading accepts a drop, and the book goes to the **top** of the folder (as
filing does today).

**Q18. U's PNG lines.** Recommended: each step checks `.html` against the
manifest and PNGs by dump-compare with its parent; **one container
re-record at the end** (step 5).

**Q19. Order.** Recommended: step 0, then 1 (after Q1), 2, 3 on the reader;
4 in parallel on its own branch.

**Q20. A vibration when a card lifts** (`navigator.vibrate(10)`)?
Recommended: **no** — the card's lift is visible, and what DuckDuckGo's
WebView does with it is unknown.

**Q21. Justified Arabic in the reader (candidate E)?** Recommended: **not
now**; if wanted later, a Reading setting (it moves no line break).

**Q22. The capture script and the screenshots.** The script lives in the
scratchpad, which a reboot can clear. Recommended: copy it to
`scripts/capture-ui-feedback.mjs` in step 0 so the "after" shots are
reproducible, and keep the 38 "before" PNGs (4.9 MB) with the plan.
Alternative: keep only the 18 the Questions and Current state link most.

**Q23. `useLongPress.ts` after step 4.** Its only user is the book card. Once
`useCardDrag` holds its pieces, delete it (needs your OK) or keep it as the
long-press half that `useCardDrag` imports. Recommended: keep it and import
it — no deletion.

## Owner's answers

- **Q1 (2026-12-05): A** — the tester saw the Arabic set flush left (the
  inherited `text-align: left` from `.ltr-isolate`) and wrote the two words
  the other way round. Step 1 fixes A as D4 describes. Q1b is moot.
- **Q1b**: moot (A is the tester's item; fixed in step 1, not filed).
- **Q2–Q23 (2026-12-05): as recommended.** In short: both trimmed gutters and
  a Text width choice (Q2); Narrow 672 / Medium 832 (default) / Full (Q3), in
  Settings → Reading after Line height (Q4); `PANEL_MAX_SHARE` 0.40 in step 2a
  (Q5); page rows first, worded "Go to ج٢ ص١٢", Enter takes the first row
  (Q6); `N`, `ص N`, `ج V ص N` either order, `V/N`, three digit sets (Q7); the
  printed page, one row per part, current part first, unnumbered pages stay
  unreachable by number (Q8); `parseArabicNumber` untouched (Q9); the ج/ص chip
  opens Search, focused (Q10); step 3d is in (Q11); mouse drags after 6 px
  without a hold (Q12); drag across sections, a pinned book dragged out goes
  where it is dropped (Q13); a long press without moving still opens the menu
  (Q14); "Move earlier" / "Move later" (Q15); the Library stays left to right
  (Q16); a folder heading takes a drop to the folder's top (Q17); one
  container re-record of U's PNG lines at the end (Q18); steps 0–3 in order on
  the reader, step 4 in parallel (Q19); no vibration (Q20); no justified text
  now (Q21); the script copied to `scripts/capture-ui-feedback.mjs` and the 38
  "before" PNGs kept (Q22); `useLongPress.ts` kept and imported (Q23).
