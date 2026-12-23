# Selection as reliable as it can be
Status: approved by the owner on 2026-12-03 (answers below); P1 in progress
Base commit: a21d267 (main e97fb41 merged into the plan's first commit a89028c)   Branch: claude/selection-plan (this plan); one `claude/<topic>` branch per step below

All `file:line` references are at a21d267.

**Measured first (the owner's item 6), on main's code: selection positions
are not wrong today, but the paragraph does not always *show* `Block.text`,
and a one-paragraph selection's *text* is not always `Block.text`.**

- **Offsets.** `readSelection` returned exactly the offsets selected in every
  case tried, including across turath's honorific ligatures.
- **What is shown.** A turath book's honorific ligature (﵁ ﷺ …) stays in the
  page as a zero-size character. Its words are drawn by CSS `::before`, so
  `textContent` still equals `Block.text`. But those drawn words cannot be
  highlighted, hit-tested or double-tapped.
- **The selected text.** A one-paragraph selection takes its text from
  `Selection.toString()`. That text differs from `Block.text` at the same
  offsets where an end splits a letter from its harakah, and across turath's
  uncollapsed runs of spaces.

This was measured by reading the code and then by two runs in Chromium:
first on c509596, then on main with honorifics and space runs added. See
"Current state", M1–M5. The proposed FOUND_ISSUES entries take the next free
numbers at filing: **187, 188, 189 and 190** today.

## Goal

The owner's words: "selection as reliable as it can be." The main device is a
Samsung Android tablet with an S Pen, 960×600 and 600×960, in DuckDuckGo
(Android System WebView). Most other users will be on Chrome. In Reading
mode, **tap = translate the paragraph, long-press = select text** (the rail
then offers Sources/Explain, highlight, underline, Translate as card, Root).
In Reading mode a tap always translates the whole paragraph, even on a verse,
ḥadīth or name, and their details open from inside the quick translation. **A
tap while text is selected only clears the selection.**

The nine items asked for, in the owner's numbering:

1. real-device testing in DuckDuckGo through adb, plus the Windows
   touchscreen PC in Chrome, plus WebKit in Playwright as an early warning
   for iPad;
2. a selection event log behind Experimental features, with "Copy selection
   report";
3. one selection controller (idle / selecting / settled / acting) that the
   rail, the pins, the dictionary double-tap and Reading-mode taps all ask,
   and that does not assume where the actions are shown;
4. the selection kept as block positions and restored after a re-render
   loses it;
5. rail controls to grow the selection to word / sentence / paragraph, and
   snapping to whole words;
6. displayed text versus `Block.text`, measured first;
7. long-press selection in Reading mode, with the tap rules above;
8. cards and marks anchored by quote as well as position (W3C
   TextQuoteSelector beside TextPositionSelector), or an argument against;
9. optionally, an S Pen drag that selects without a long-press.

**Done when:**

- P1–P8 below are merged, each green on the checks it names.
- Check W (new, the tablet over adb) passes on the owner's PC for P5–P7.
- The owner has tried Reading mode's tap / long-press / tap-to-clear on the
  tablet in both orientations (M).
- P9 is built or set aside on the measurement P3 makes.

## Not doing

- **No custom selection engine.** Native selection stays, as
  `selection.ts:6-9` and the README ("Selection actions") decide. The
  controller only reads it, remembers it as positions, and in P6/P7 sets it
  with `setBaseAndExtent`.
- **No Capacitor build and no native selection menu.** P4 only keeps the
  actions separate from the rail, so that a native menu could list them
  later.
- **No change to `cacheKeyFor` or to its inputs' join** (trap 5). Snapping
  (P7) changes the offsets that a *new* card is keyed on. Existing cards keep
  their keys.
- **No in-paragraph vowelling.** Machine vowelling stays in the quick
  translation under the paragraph (`BlockRow.tsx:158-161`,
  `QuickTranslationView.tsx:57-80`). If it ever moves into the paragraph,
  that is a new plan with the mapping work that P1 describes.
- **No change to how honorific ligatures are drawn.** That is main's
  turath-import design (`BlockText.tsx:89-108`, `index.css:114-126`). This
  plan measures it, files what it found (190), and asks Q20.
- **No new npm dependency.** The tools named for the owner's OK are in Q3
  and the step tables.
- **No Chrome on the tablet.** The owner does not use it there. Chrome is
  covered by S/R in the cloud (Chromium) and by the Windows touchscreen PC.
- No change to Study mode's gestures beyond the tap-while-selected rule,
  which Study already mostly follows (`BlockList.tsx:220-221`).

## Current state

### Measurements for item 6

**M1. How a DOM selection becomes block offsets.** Read in the code.

- `readSelection` (`ui/reader/selection.ts:68-90`) takes `getRangeAt(0)`.
  It finds each end's `[data-block-id]` element (`blockElementFor`,
  `:21-30`). It counts characters with `offsetWithin` (`:37-50`), a
  TreeWalker over the block's text nodes.
- The text for a single-block selection is `selection.toString()` (`:84`).
  A multi-block selection takes its text from the stored blocks
  (`storedText`, `:193-209`).
- The endpoint pins (`selectionPins.ts:20-59`) record the anchor and focus
  block ids on every raw `selectionchange`. `BlockList`'s `rangeExtractor`
  keeps those two blocks mounted (`BlockList.tsx:248-263`).

**M2. What a paragraph renders.** Read in the code on main.

- `BlockRow` renders one `<p data-block-id>` (`BlockRow.tsx:123-156`). Its
  only child is `BlockText`.
- `BlockText` (`BlockText.tsx:32-86`) gets segments from
  `flattenAnnotations`. Each segment is `block.text.slice(start, end)`,
  passed through `withHonorifics` (`:96-108`). Some segments are wrapped in a
  `<span>`, and the search match in a `<mark>`.
- `flattenAnnotations` (`annotations.ts:68-97`) cuts the range `0..length`
  at every layer boundary. The segments are contiguous and add nothing.
- **Honorific ligatures (new on main).** `withHonorifics` cuts the slice at
  each ligature (`honorificPieces`, `lib/arabic.ts`).
  - The ligature stays in the page as its own character, inside
    `<span class="honorific" data-words="…"><span class="honorific-sign">`.
  - `.honorific-sign` is `font-size: 0`, and `.honorific::before { content:
    attr(data-words) }` draws the words (`index.css:114-126`).
  - So **`textContent` is still `Block.text`**, and the offsets count the
    same characters. **What is displayed is not**: the reader sees «رضي الله
    عنه» where the text holds one zero-size ﵁, plus a space the CSS adds.
  - A Shamela-crawled book has no ligatures and renders exactly as before.
- Everything else sits outside the `<p>`: the ج/ص citation, the
  translated-range bar, the card dot, the margin target
  (`BlockRow.tsx:90-121`), and Reading mode's quick translation with its
  machine vowelling (`:161`). The ج/ص numerals (`toArabicNumerals`, `:99-101`)
  are in that margin.
- **Whitespace.**
  - `white-space` is normal, except `poetry` blocks, which use
    `whitespace-pre-line` (`blockLayout.ts:23`). That is harmless:
    neither source puts a newline in `Block.text`.
    - Shamela ingest collapses every whitespace run to one space
      (`shamela/parsePage.ts:146-171`).
    - turath splits its text into paragraphs at newlines
      (`ingest/turathBook.ts:313-314`).
  - turath does **not** collapse runs *inside* a paragraph. It only trims
    the ends (`turathParagraph`, `turathBook.ts:184-235`). A turath block
    can hold runs of spaces that the browser draws as one. Their offsets in
    the DOM are unchanged.
- Entity spans, marks, inline spans, tashkīl, BidiText and number rewriting
  add, drop or reorder no character inside a block. BidiText is not used in
  `BlockText`.
- One display layer *did* change the selected text: `user-select: none` on
  entity spans. That was FOUND_ISSUES 107, fixed by `index.css:164-185`.

**M3. Two runs** (Chromium 1243, through Playwright, against this
worktree's dev server; scratch scripts outside the repo; desktop 1280×800,
and 960×600 and 600×960 touch; identical in all three profiles).

*Run 1, at c509596 (before main's merge):*

- **Setup.** A synthetic book with:
  - a paragraph carrying all four inline span kinds, a verse entity, a name
    entity, a span "read" mark across both, and a block "skip" mark;
  - a paragraph mixing Arabic-Indic and Western digits, Latin, tatweel and
    harakāt;
  - a ḥadīth entity across two paragraphs, and a span mark across three.
- **Results.**
  - Every mounted paragraph's `textContent` equalled `Block.text`,
    including in Reading mode with a quick translation open.
  - 1,012 single-block selections, made with `setBaseAndExtent` and read
    back with the real `readSelection` imported from the dev server, gave
    exact offsets in 1,012 of 1,012. So did 4 cross-block selections and 1
    backwards.
  - The text differed in 47 of 1,012. In each, an end fell between a letter
    and its tanwīn.
  - One selection of a lone harakah resolved to nothing.

*Run 2, on main (e97fb41), with turath material added:*

- **Setup.**
  - A paragraph with ﵁ glued to a name inside a name entity, ﷺ opening a
    new segment right after a span mark, ﵀ and ﷻ.
  - A turath-style paragraph with runs of two and three spaces.
  - A fully vowelled paragraph with ﷺ and ﵁.
  - A vowelled paragraph with no ligature.
  - 26 more paragraphs, each with ﵀ (32 `.honorific` spans in the page).
- **What held:**
  - Every paragraph's `textContent` equalled `Block.text`.
  - **2,433 of 2,433** single-block selections, sampled at every ligature
    and space edge, resolved to exactly the offsets selected.
- **The text differed in 466 of 2,433, in three groups:**
  - **317 in the space-run paragraph.** `toString()` collapses a run to one
    space, and drops a space at a run's edge. For example, offsets 0–5 over
    «قال  » gave «قال ».
  - **149 in the two vowelled paragraphs**: the cluster fault from run 1.
  - **0 in the ligature paragraph without harakāt.** `toString()` includes
    the ligature character, not the drawn words, and agrees with
    `Block.text`.
  - Two selections resolved to nothing: a lone damma, and a damma plus
    space.
- **What a reader sees:**
  - A selection of exactly ﷺ: `toString()` and `readSelection` give «ﷺ»,
    but its client rects are **0 px wide**, so nothing is highlighted.
  - The honorific's drawn words occupy a 119 px box. **`wordAtPoint` at its
    centre finds no word** (null).
  - A desktop **double-click on the drawn words selected nothing** and
    opened no dictionary.
  - `innerText` does not contain the words.
  - So a selection across «أبو هريرة﵁» would show only the name
    highlighted, while its text carries the sign. That last point is
    inferred from the 0-width rects; on Android it is W12's to show.

**M4. What M3 means.**

- **Positions are sound** on both sources.
- **The selected text.** `sourceText` for one paragraph is not always
  `Block.text` sliced at its offsets.
  - On a Shamela book it differs only where an end splits a cluster. A
    native touch selection probably never does that; it is measured in P3,
    W2.
  - On a turath book it can differ wherever the selection touches a space
    run. That depends on whether real turath text has runs. Run 2 used
    synthetic text, and a real book has not been measured.
  - **FOUND_ISSUES 187.** The fix is the same for both:
    `readSelection` takes one paragraph's text from `Block.text`, as it
    already does for several paragraphs. `cacheKeyFor` hashes offsets, not
    `sourceText` (`translation/prompt.ts:173-197`), so no cache key changes.
- **Any *programmatic* selection** must land on word or cluster edges.
  P6 restores selections and P7 grows them, and both would otherwise hit
  187.
- **The drawn honorific words are not part of the selection or of
  hit-testing.**
  - Selected, they show no highlight. A selected ﵁ still sends the sign,
    not the words, in `sourceText`; FOUND_ISSUES 182 covers how signs show
    outside the reader.
  - A double-tap on them finds no word, in Study or in Reading mode
    (`wordAtPoint`).
  - What Android draws for the handles and highlight across a zero-size
    character under generated content, and what `toString()` gives there,
    is unmeasured. That is W12.
  - **FOUND_ISSUES 190**, filed in P1; Q20.

**M5. A related finding** (by reading): `Block.contentHash` is never read.

- The importer says it "exists to make [re-parse drift] visible rather than
  silent" (`ingest/importer.ts:288-290`).
- But nothing in `src/` compares it. `grep contentHash` finds only where it
  is written: `importer.ts:321`, `ingest/turathBook.ts:364` and
  `library/transfer.ts:328`, plus an empty value in
  `translation/offline/passageCut.ts:54`.
- So a page whose paragraphs shift moves every card and mark on it in
  silence. Main adds two ways for that to happen:
  - Resuming a turath import rewrites every page from whatever turath
    serves then (FOUND_ISSUES 183, `Crawler.turathInto`, `crawler.ts:261`).
  - The same book can now exist as a Shamela crawl on one tablet and a
    turath import on the other. A work backup restored across them lands on
    the same block ids over different paragraphs: turath keeps footnotes as
    `footnote` blocks, and the crawl keeps them as ordinary paragraphs
    (STATUS, "Footnotes on import"). This is by reading, not measured.
- That is what P8 answers. **FOUND_ISSUES 188**, filed in P1.

### The selection today

**Signals.**

- `selectionchange` is debounced by 150 ms into `peekSelection`
  (`ReaderScreen.tsx:427-440`; `selection.ts:275-297`). The rail shows
  while it is `active` (`ReaderSheets.tsx:124-169`).
- `withSelection` (`ReaderScreen.tsx:443-458`) resolves with
  `readSelection` at the moment of the action, runs it, then calls
  `removeAllRanges`.
- The README records "nothing about the selection is stored in the meantime"
  ("Selection actions"). P6 changes this rule (Design 4).

**Taps.**

- `handleBlockPointer` (`BlockList.tsx:218-246`) does nothing while the
  selection is not collapsed *at click time*.
- On a click it opens the tapped entity. In Reading mode, a click on text
  outside an entity calls `onParagraphTap`.
- In Reading mode an entity tap still opens its sheet, after the 300 ms
  wait (`ReaderScreen.tsx:868-891`; `readingTap.ts:30-61`). The owner's rule
  changes that (P5).

**Double-tap.**

- In Study, `dblclick` reads the native word selection.
- In Reading mode it uses `wordAtPoint`. Both then clear the selection
  (`ReaderScreen.tsx:471-505`; `selection.ts:135-183`).

**Reading mode.**

- `.reader-reading-mode` turns selection off on blocks, entities and the
  quick translation, and turns off the iOS callout (`index.css:187-205`).
  That is decision D6 of `docs/plans/lecture-mode.md`.
- The rail is forced off (`ReaderScreen.tsx:1013-1016`), and the margin
  marking is off (`:900-910`).
- Switching to Reading mode clears the selection and cancels a waiting tap
  (`:511-534`).

**Marks** snap outward to whole words with `snapToWords`, using whitespace
only (`markLogic.ts:28-37`; `useMarks.ts:131-132`). `wordAt`
(`selection.ts:102-110`) uses whitespace *and* punctuation. These are two
word rules, and P7 has to pick one (Design 5).

**Stored anchors.**

- `CardBase` and `Mark` hold `startBlockId/startOffset/endBlockId/endOffset`
  (`types/cards.ts:32-50, 242-261`). `TranslationCard.sourceText` is the
  exact Arabic (`:86`). A card made with `standalone` holds text that is not
  the book's (`:161`; `ReaderSheets.tsx:190-205`).
- Stores: `marks` is indexed by `byBook` and `byStartBlock`, and `cards` by
  `byBook` and `byCacheKey` (`platform/storage/idbSchema.ts:239-256`).
  `DB_VERSION = 14` (`:75`), unchanged by main's merge.
- Rows travel whole in the work backup, the whole-tablet transfer and share
  bundles.

**Checks.**

- S (`scripts/verify-selection.mjs`) selects with `setBaseAndExtent` /
  `extend`, scrolls, taps the rail's Translate, and reads the anchors back
  from the failed card it stores.
- S runs on a desktop and two touch profiles, in Chromium only
  (`:134-174, 285-330, 442-455`). It has no turath text.
- R's Reading-mode cases pin `user-select: none` and the double-tap
  (`verify-reader-scroll.mjs:956-966, 995-1050`).
- Nothing runs on the tablet except by hand (M).
- FOUND_ISSUES 107 left "a long press on a marked name … on the tablet"
  unchecked.

**Layers.** `node scripts/check-layers.mjs` at a21d267 reports 255 files,
144 directory edges, no cycle, and all 11 rules holding. Each step below
adds files only inside directories that already import what they need, so
**no step adds a directory edge**. Details are under Design 7.

## Design

### 1. Device testing (item 1): what adb can really do

**DuckDuckGo over USB.**

- `adb reverse tcp:5181 tcp:5181` lets the tablet reach the PC's dev server
  as `http://localhost:5181`.
- That origin is a secure context, so `crypto.subtle` and the clipboard work
  (trap 9 does not apply).
- It is also a different origin from the deployed app, so the test data
  never touches the owner's library.
- The app is opened with
  `adb shell am start -a android.intent.action.VIEW -d "http://localhost:5181/#/…" com.duckduckgo.mobile.android`.

**Gestures that `adb shell input` can make** (AOSP's `input` command; each
call starts a process, roughly 100–300 ms):

| Gesture | Command | Realistic? |
| --- | --- | --- |
| tap | `input tap x y` | yes |
| long-press | `input swipe x y x y <ms>`, `<ms>` = 2 × `settings get secure long_press_timeout` | yes |
| long-press then drag without lifting | `input draganddrop x1 y1 x2 y2 <ms>` (newer Android; the harness checks `input` help for it) or `input motionevent DOWN/MOVE/UP` | yes, if present; MOVE steps are slow, which handles tolerate |
| drag a selection handle | `input swipe hx hy tx ty 700`, starting on the handle | yes. The handle sits just below the selection's end rect, which the app logs (calibration below) |
| autoscroll by holding a handle at the edge | `input swipe hx hy hx <bottom-edge> <long ms>` | yes, coarse |
| double-tap | two `input tap` in one `adb shell` | **timing not guaranteed** under 300 ms; measured in P3. Otherwise by hand |
| pen | `input stylus tap / swipe` (pointerType is logged to see what arrives) | partly. **The S Pen side button cannot be injected**, so the button-drag is by hand |
| rotation | `settings put system accelerometer_rotation 0` and `user_rotation 0..3`, restored afterwards | yes |
| screenshot | `adb exec-out screencap -p > .verify/device/<case>.png` | yes (`/.verify/` is gitignored) |

`sendevent` to `/dev/input` would give exact timing, but usually needs
permissions the shell user lacks. It is not planned. The harness only
reports whether it is available.

**Calibration.** The app does not know where the WebView sits on the
screen.

1. The harness taps a known device pixel.
2. The app logs the pointerdown's `clientX/Y` and `devicePixelRatio`.
3. The harness computes `device = offset + client × dpr`.

That converts any rect the app logs (the selection's end, a word) into a
point for `input`.

**Asserting without remote debugging.** DuckDuckGo cannot be inspected, so
the app reports what it did:

- In a **dev build only**, every selection-log record (P2) is also POSTed
  to the dev server at `/__hashiya/selection-log`.
- The harness reads the records back with a GET from the PC and asserts on
  them: the resolved anchor, its block ids and offsets, the controller's
  states, and whether a tap was taken as a tap.
- The same dev-only module seeds the synthetic book. On `#/dev/seed/<fixture>`
  it fetches the rows from `/__hashiya/fixture/<name>`, puts them through
  `StorageAdapter`, and replaces the hash with the reader's.
- The fixture rows are built by a script module shared with S, so the
  device and Chromium select the same text.
  - It is `scripts/selectionFixture.mjs`, with a `selectionFixture.d.mts`
    beside it.
  - The declaration file is needed because `tsconfig.node.json` is strict,
    has no `allowJs`, and includes only `vite.config.ts`. Importing an
    untyped `.mjs` from the config would fail `tsc -b` with TS7016.
  - Plain Node scripts (S, the harness) import the `.mjs` itself.

**How the endpoint is kept out of production:**

- **The server side** is a Vite plugin with `apply: 'serve'` whose only
  hook is `configureServer`, which registers the middleware.
  - `vite build` resolves config with command `build`, so the plugin is not
    loaded at all.
  - `vite preview`, which S/R/U/P use, resolves config with command
    `serve`, so the plugin **is** loaded there. What keeps the sink out of
    preview is that preview runs only `configurePreviewServer` hooks.
  - So the plugin must define **no other hook**: no
    `configurePreviewServer`, `transform`, `config` or `resolveId`. The
    reviewer checks this.
  - It accepts a request only from a loopback address: `127.0.0.1`, `::1`
    or `::ffff:127.0.0.1`. `adb reverse` arrives on loopback, while
    `npm run dev` binds `--host`, so this check is what keeps the sink off
    the LAN.
  - It sets no CORS header, permissive or otherwise. The app calls it
    same-origin.
  - It holds records in memory and caps a body at 64 KB.
- **The client side** is `app/devHooks.ts`, reached only through
  `if (import.meta.env.DEV) void import('./app/devHooks')` in `main.tsx`.
  - Vite replaces `import.meta.env.DEV` with `false` in a build. The branch
    and its dynamic import should then be removed and no chunk emitted.
    That is inferred from how Vite works; the dist check below is what
    proves it.
  - The path string `__hashiya` appears only in that file and in
    `vite.config.ts`.
- **The check** is a new `scripts/check-dev-only.mjs`. It fails if any file
  in `dist/` contains `__hashiya` or the dev hook's marker string.
  - **Production is covered.** It is appended to `npm run build`
    (`tsc -b && vite build && node scripts/check-dev-only.mjs`). The deploy
    workflow builds with `npm run build` (`deploy.yml:97`), and so does
    `npm run stage` (`scripts/stage.mjs:82`).
  - **The `verify:*` scripts call `vite build` directly**, not
    `npm run build`. So P3 also appends `&& node scripts/check-dev-only.mjs`
    to the client builds of `verify:selection`, `verify:reader`,
    `verify:library`, `verify:storage` and `verify:translate`.
  - `verify:markup` builds inside its script, and the SSR builds
    (`verify`, `verify:requests`, …) never include `main.tsx`. Neither is
    covered, and neither needs to be for production.
  - Rejected: a separate workflow step only. `npm run stage` builds without
    the workflow and would not be covered.

**The Windows touchscreen PC in Chrome.** Playwright cannot make real touch
on Windows. The owner runs `npm run dev -- --port 5181 --strictPort` and
opens `localhost:5181` in Chrome. They then work through the M-PC list
(Checks) by finger and paste "Copy selection report" into the PR.

**WebKit in Playwright** (an early warning for iPad, not iPad itself):

- S, and the Reading-mode subset of R, get a `VERIFY_BROWSER=webkit`
  switch.
- They report on WebKit and never gate on it.
- It needs `npx playwright install webkit`: a browser download through the
  existing `playwright` devDependency, not an npm change. See Q3.

**Rejected:** remote-debugging DuckDuckGo. It is not possible (the owner's
premise). Chrome on the tablet would be a different shell, with no
DuckDuckGo menus and a different WebView update channel, and the owner does
not use it.

### 2. The selection log (item 2)

- **Where.** `services/selectionLog.ts` is a module singleton, an in-memory
  ring buffer of 500 records, in the manner of `services/retrievalLog.ts`.
  `services` imports only `types` and `lib`. The reader writes to it, and
  Settings reads it, both through edges that exist.
- **When.** It records only while `settings.experimentalFeatures` is on.
  The reader passes the flag, so the module reads no settings.
- **What a record holds:**
  - a timestamp and a monotonic id;
  - the kind: `selectionchange` (raw count and debounced peek),
    `pointerdown/up/cancel` (pointerType, rounded client x/y, duration,
    movement), `click`, `dblclick`, `contextmenu`, the controller's state
    transitions (P4), the resolved anchor (block ids, offsets, text length,
    the first and last 12 characters), the action id, restores and losses
    (P6), viewport and orientation changes;
  - the `navigator.userAgent` once per session, which tells DuckDuckGo from
    Chrome.
- **What never goes in:** no key, and no full selection text. Short
  excerpts only (Q5). The retrieval log's rules apply verbatim.
- **"Copy selection report"** is a section in Settings → About, under
  Experimental features and shown only while it is on (Q4). It formats the
  buffer as plain text with the version (`__APP_VERSION__`). If the
  clipboard refuses, it falls back to `window.prompt`, as `BuildSection`
  does (`BuildSection.tsx:136-146`).
- It survives navigation but not a reload, as the retrieval log does.

### 3. One selection controller (item 3)

**`ui/reader/useSelectionController.ts`** holds the state machine. It is
the only owner of the debounced peek, the pointer memory and the actions. It
reads the DOM selection, so it belongs in `ui/reader`, where `selection.ts`
already lives.

**The states:**

- `idle`: no selection.
- `selecting`: a selection exists and is changing. Either a pointer is down
  on the reader, or the last `selectionchange` came within 150 ms. Native
  handles send no pointer events (README), so the time is the only signal.
- `settled`: a selection exists and has been still for 150 ms with no
  pointer down. The actions are offered only in this state.
- `acting`: an action is resolving and running. `selectionchange` is
  ignored until it finishes, then the state goes to `idle`.

**The tap rule** is decided at **pointerdown**, not at click. Today's test
looks at the selection when the click arrives (`BlockList.tsx:220-221`). On
Android a tap on the page may collapse the selection *before* the click
arrives. That order is H2 below, measured in P3. The controller remembers
the state when each pointer went down.

`tapAllowed(event)` is true only when all of these hold:

- the gesture began in `idle`;
- it lasted less than the long-press time;
- it moved less than 8 px;
- no selection appeared during it.

A gesture that began in `selecting` or `settled` clears the selection and
does nothing else. That is the owner's rule, in both modes.

**Who asks it:**

- `handleBlockPointer` asks `tapAllowed`.
- Reading mode's `singleTap.tap` runs only if the tap was allowed.
- The double-tap handler asks `dictionaryWordFor(event)`. That returns the
  native word selection if there is one, otherwise `wordAtPoint`.
- The pins stay a module (`selectionPins.ts`). The controller starts and
  stops them in place of `BlockList`'s effect, so their life matches the
  selection's.
- Mode switching calls `controller.reset()`.

**Kept apart from where actions are shown:**

- The controller exposes `actions: SelectionActionId[]` and
  `run(id): Promise<void>`.
- `SelectionActionId` is in `types/reader.ts`: `'translate' | 'sources' |
  'biography' | 'meaning' | 'dictionary' | 'markRead' | 'markSkip' |
  'clearMarks' | 'grow'`.
- `actionsFor(peek, context)` is a pure function that decides which are
  offered. It takes over the conditions now spread through
  `SelectionRail.tsx:127-219`.
- `SelectionRail` becomes one *presenter*: it renders the list it is given
  and calls `run`.
- A later native menu (Capacitor's `startActionMode`) would be another
  presenter. It needs only the type from `types` (which `platform` may
  import), never `ui/reader`.

**Rejected:**

- A context-wide store in `app/` (an `app` → DOM selection dependency, for
  one screen).
- Keeping the rules spread through `ReaderScreen`, `BlockList`, `ReaderSheets`
  and `readingTap`. The tap-while-selected rule needs the pointerdown state
  in every one of them.

**Split into commits:**

- **4a** extracts the existing selection effects from `ReaderScreen`
  (`:412-458`, `:460-505`, the clearing in `:507-534`) into the hook,
  verbatim. Structure only.
- **4b** moves the rail's action wiring (`ReaderSheets.tsx:124-169`) and
  `SelectionRail`'s conditions into `run` / `actionsFor`. Structure only:
  same buttons, same order, same DOM.
- **4c** adds the states, the pointer memory and `tapAllowed`. This one
  changes behaviour.

### 4. Positions kept, and restored (item 4)

**The README rule changes.** Today the README says nothing is stored between
the selection and the action. Its reason was a `Range` dangling across a
virtualized scroll. P6 keeps *block positions* (`{startBlockId,
startOffset, endBlockId, endOffset, backward}`), which cannot dangle.
Actions still resolve fresh with `readSelection`. The positions are used
only to put a lost selection back. The README section is amended to say so.

**Prevention first: freeze annotation layers.** While the controller is
`selecting` or `settled`, `BlockList` hands each *pinned endpoint block* the
entity and mark ranges it had when the selection began.

- Entities arriving, or a mark change, then re-segment those two blocks
  only after the selection ends.
- Re-segmenting replaces text nodes, and a boundary inside a removed node
  moves to its parent. That is how a selection gets lost, as
  `selectionPins.ts:5-10` describes for unmounting.
- Since main's merge, re-segmenting also rebuilds the honorific spans
  inside a segment (`withHonorifics`). They are replaced the same way and
  are frozen with the rest.

**Restore second.** The controller restores only when the selection
collapses or moves away from its positions while all of these hold:

- no pointerdown or keydown has come since it settled;
- no `removeAllRanges` of its own is in progress;
- it is not `acting`.

It then calls `setBaseAndExtent` from the positions, keeping the direction.
Boundaries are moved to grapheme-cluster edges with `Intl.Segmenter`
(Chromium WebView and Safari 14.1+), so 187's cluster fault cannot be
caused.

**Which re-renders lose a selection on the tablet is measured in P3**
before any of this is built: rotation, the panel opening, entities loading,
a quick translation opening under a paragraph. Only the triggers seen to
lose it get restore cases.

**Rejected:**

- Restoring always. It would fight a user who tapped away to clear.
- A custom highlight drawn instead of the native selection. It is against
  the README's native-selection decision, and loses the handles for good.

### 5. Grow and snap (item 5)

**The text units** live in a pure `lib/textUnits.ts`:

- `wordRange(text, offset)` uses `wordAt`'s rule: whitespace and
  punctuation end a word, and harakāt stay inside.
  - That rule is moved from `selection.ts` to `lib` first, as a
    structure-only commit.
  - `snapToWords` for marks (whitespace only) is left as it is. Changing it
    would change existing behaviour. It is recorded as **FOUND_ISSUES 189**
    for the owner.
  - An honorific ligature is a symbol, not a letter, and not punctuation
    (`\p{P}`). So under `wordAt`'s rule a ligature glued to a name
    («هريرة﵁») is part of that word. N pins which way Grow treats it, and
    Q20 asks whether it should stand alone.
- `sentenceRange(text, offset)` is cut at `.` `؟` `?` `!` `؛` and the block
  ends (Q11).
- A paragraph is the whole block. For a selection over several blocks, it
  is every block it touches.

**The rail control is one "Grow" button** that steps word → sentence →
paragraph → word (Q10).

- A tall rail does not fit 600 px of landscape height. Today's eight
  buttons and dividers are about 420 px, and three more would be over 570.
- It sets the selection with P6's `setBaseAndExtent` path, which is
  word-edged and so cluster-safe.

**Snap at action time.** Every action resolves its anchor snapped outward
to whole words (marks already do this).

- The visible selection is not snapped when it settles. Native handles send
  no pointer events, so the app cannot tell a finger resting on a handle
  from a finished drag. Snapping on settle would fight the drag.
- A *new* mid-word selection therefore gets a word-edged cache key (Q12).

**Rejected:** a three-button row, or a long-press menu on the rail. The
first is too tall; the second is undiscoverable on touch.

### 6. Quote anchors (item 8)

**Recommended.** A change in how a page splits into blocks moves every card
and mark after the change, in silence (M5). That can happen in several
ways:

- a re-import after a parser fix, or after Shamela edits the book;
- a backup restored onto a book imported elsewhere;
- since main's merge, a turath resume against a rebuilt file
  (FOUND_ISSUES 183);
- a work backup moved between a crawled copy and a turath copy of the same
  book, whose footnotes split differently.

Book replacement deliberately keeps cards and marks (`BOOK_WORK_STORES`),
which is exactly when it matters. The first plan called drift rare. With
two import sources for the same book ids, it no longer is.

**The shape** follows W3C's RangeSelector of two TextQuoteSelectors, so the
size is fixed whatever the selection's length:

```ts
// types/cards.ts
export interface TextQuote {
  start: { prefix: string; exact: string }; // ≤ 32 chars each, word-edged
  end: { exact: string; suffix: string };
  /** Block.text was this long when captured (detects most drift cheaply). */
  startBlockLength: number;
  endBlockLength: number;
}
// CardBase and Mark gain:  quote?: TextQuote
```

The position stays the primary selector, and the quote verifies it, as W3C
advises.

**Comparing across sources.** Quotes are compared after
`expandHonorifics` and `tidyWhitespace` on both sides. Otherwise a
crawled «رضي الله عنه» and a turath ﵁ of the same passage would never
match. These are existing helpers in `lib/arabic.ts`; `normalize` is not
used, because it folds letters the quote should keep. A match found in the
tidied text has to be mapped back to offsets in the raw `Block.text`:
`lib/anchor.ts` builds, for each block it searches, a table from tidied
index to raw index while it tidies, and converts both ends of the match
through it. An end that falls inside the words an honorific was expanded
to maps to the edge of the one ligature character: a start to its raw
index, an end to its raw index + 1. N covers a quote captured on one
source and found on the other, and asserts the raw offsets it maps to,
not only that a match was found; one N case begins and one ends inside
an expanded honorific.

**Capture** happens when a card or mark is made, from `Block.text`.

- It is done for translation, sources, explanation, sharḥ and span or block
  marks (Q15), but not for `standalone` cards, whose text is not the book's.
- **A mark that changes extent re-captures its quote.** `applyMark` merges
  overlapping marks of the same kind and replaces the other kind
  (`markLogic.ts:69-135`, called from `useMarks`). Every mark it puts gets
  its quote from its new range, never one copied from a mark it absorbed.
  `applyMark` is pure and takes no block text, so the capture is done in
  `useMarks` on the marks `applyMark` returns, before they are put. It does
  not pass the texts into `applyMark`.

**Verify and re-anchor** are pure, in `lib/anchor.ts`:

1. If the text at the stored position matches the quote, nothing changes.
2. Otherwise search the stored blocks near the old position (the same
   block, then ±20 blocks in order, then the whole book).
3. Exactly one match is the new position, held **in memory**, and the
   card says "moved". The owner's tap writes it (Q14).
4. No match or several matches: the card says "its text is no longer
   here". Nothing is deleted.

**Storage.** The new field is an optional property inside existing rows.

- **The TypeScript `Schema` changes, the IndexedDB schema does not.**
  `Schema`'s `cards.value` and `marks.value` (`idbSchema.ts`) are
  `TranslationCard` and `Mark`, so they gain `quote?` through
  `types/cards.ts`.
- No store, index or key path changes, so neither the `STORES` table nor
  `upgradeDatabase` is touched.
- CLAUDE.md's Never line ("Change the IndexedDB schema without bumping
  `DB_VERSION` and changing the `STORES` table…") and trap 6 are both about
  stores, indexes and key paths. I read neither as asking for a bump for a
  value field. That reading is **Q13** for the owner to confirm.
- **Old rows** get a quote the first time their book is opened, captured
  from the current text. This "backfill on open" writes through the existing
  `putMark` / `putCard` methods.
  - It is no worse than today if the text had already drifted.
  - It is skipped for a book whose `importStatus` is not `complete`.
  - It is **skipped in a read-only or shared view** (`useReadOnly()`).
    `ShareStorageAdapter` ignores `putCard` and `putMarks`, so a backfill
    there would quietly write nothing and retry on every open.
- The work backup, the whole-tablet transfer and share bundles copy rows
  raw. The field travels with no code. An older app reading a newer backup
  keeps the unknown field.
- Check D's harness writes rows through `StorageAdapter`, which does not
  compute quotes, so D should not change. Any row the harness gives a quote
  re-baselines with only that field. P's `cards` rows gain `quote` and are
  re-baselined.

**Alternative: DB 15** with an upgrade branch that backfills every card and
mark from `blocks` inside the version-change transaction. It is one pass
instead of one per book, but it needs migration code, an `OLD_DATABASES`
v14 entry in D, and a tablet upgrade that reads every book's blocks at
once. Rejected unless the owner prefers it (Q13).

**Against doing it at all.** It touches stored rows, the only step that
does. That keeps P8 last among the required steps. Q17 still lets the owner
park it, though the turath sources make that less advisable than before.

### 7. Layer placement

| New file | Directory | Imports | Edge new? |
| --- | --- | --- | --- |
| `services/selectionLog.ts` | services | types | no (services → types exists) |
| `app/devHooks.ts` (dev only) | app | services, platform/storage, lib, types | **yes, app → lib** (found building P3: `READING_MODE_PREFIX` from `lib/localKeys.ts`, rather than a second copy of the key's name; the rules allow it) |
| `ui/reader/useSelectionController.ts` | ui/reader | ui/reader, app, services, lib, types | no |
| `ui/settings/SelectionLogSection.tsx` | ui/settings | services, ui/kit, app | no |
| `lib/textUnits.ts`, `lib/anchor.ts` | lib | types | no |
| `scripts/check-dev-only.mjs`, `scripts/verify-device.mjs`, `scripts/selectionFixture.mjs` + `.d.mts`, `scripts/verify-units.ts` | scripts (not in the graph) | — | — |

No new top-level `src/` directory, so trap 1's list in `deploy.yml:54-70`
is unchanged. `npm run layers -- --check` and `npm run docs:map -- --check`
are expected unchanged at every step but P3, whose one new edge (app → lib) moves the map's edge count from 144 to 145. Each step still runs both.

## Steps

The owner's items are in brackets. The order and the reason for each place
follow the table.

| Step | Files | What changes | Checks | Risk |
| --- | --- | --- | --- | --- |
| **P1** display-text guard [6] | `scripts/verify-selection.mjs`, `selection.ts` (comment), `FOUND_ISSUES.md` (the next free numbers at filing: 187–190 today) | S asserts `textContent` = `Block.text` under every layer, honorific ligatures and a space run included, and adds M3's offset cases. FOUND_ISSUES 187 (selection text: clusters and space runs), 188 (`contentHash` unread), 189 (two word rules), 190 (drawn honorific words not selectable or hit). Then, in its own commit if Q1 says so: `readSelection` takes single-block text from `Block.text` | T B L S R | low |
| **P2** selection log [2] | `services/selectionLog.ts`, `ReaderScreen.tsx`, `BlockList.tsx`, `ui/settings/SelectionLogSection.tsx`, `SettingsScreen.tsx`, `ExperimentalSection.tsx` (list line), `markup.sha256` | the ring buffer and its hooks; "Copy selection report" | T B L S R U | U re-baseline (a new settings section) |
| **P3** device harness and baseline [1] | `vite.config.ts` (plugin), `main.tsx` (DEV import), `app/devHooks.ts`, `ReaderScreen.tsx` (the peek record's anchor), `scripts/selectionFixture.mjs` + `.d.mts` (shared with S), `scripts/verify-device.mjs`, `scripts/check-dev-only.mjs`, `package.json` (`build`, the five client `verify:*` builds, `verify:device`), S and R (`VERIFY_BROWSER`) | the adb harness (W); the dev-only sink and seed; the dist check; WebKit switch; **a baseline W run of today's behaviour, H1–H10** | T B (incl. dist check) L S R; W on the owner's PC; S/WebKit report | the dev code reaching a build (caught by the check) |
| **P4** controller [3] | 4a `useSelectionController.ts`, `ReaderScreen.tsx`; 4b `ReaderSheets.tsx`, `SelectionRail.tsx`, `types/reader.ts`; 4c the hook, `BlockList.tsx`, `readingTap.ts` use | 4a, 4b structure only; 4c states and the tap rule | 4a/4b: T B L S R U P unchanged; 4c: T B L S R (+ new cases) W | 4c changes when a tap counts |
| **P5** Reading mode long-press [7] | `index.css`, `BlockList.tsx`, `ReaderScreen.tsx`, `QuickTranslationView.tsx`, `BlockRow.tsx`, R, U, README, DECISIONS, STATUS, ARCHITECTURE flow 2 | selection on in Reading mode; tap = whole paragraph even on entities; entity details inside the quick translation; rail (and its marks) in Reading mode | T B L S R U P W M | reverses D6; entity taps change |
| **P6** positions and restore [4] | the hook, `BlockList.tsx` (freeze), `selection.ts`, README | positions kept; endpoint blocks' layers frozen; restore on loss | T B L S R W | restore fighting the user; no handles after restore (H3) |
| **P7** grow and snap [5] | 7a `lib/textUnits.ts` (move `wordAt`, structure only); 7b `sentenceRange`, Grow, snap at action time; `scripts/verify-units.ts`, `package.json`, U | Grow on the rail; anchors word-snapped | 7a: T B L S R; 7b: T B L S R U P N W | new cards keyed on snapped offsets |
| **P8** quote anchors [8] | `types/cards.ts`, `lib/anchor.ts`, `useMarks.ts` (capture and re-capture on merge, on what `applyMark` returns), `useTranslator.ts`, `useSources.ts`, `useSharh.ts`, card views, `verify-units.ts`, P's `translate.json` | capture, re-capture on merge, backfill on open (not in read-only or share views), verify, re-anchor in memory, "moved" / "not here" | T B L S R P D N V | wrong re-anchor; backfill cost on a big book |
| **P9** S Pen drag [9], optional | `BlockList.tsx` or the hook | only if P3 shows the side-button drag does not select natively | T B L R (performance) W(by hand) M | a non-passive `touchstart` slowing finger scrolling |

**Why this order:**

- **P1 first.** Every later step relies on "offsets mean `Block.text`".
  Pinning that in S is cheap and runs here. The runs already found 187 and
  190.
- **P2 before P3.** The device harness asserts by reading the log, and the
  log is useful on the tablet even without adb.
- **P3 before any behaviour change.** A baseline of *today's* build in
  DuckDuckGo answers H1–H10, and those answers decide P4c's transitions,
  P5's mechanism and whether P6 and P9 are needed:
  - H1: after a long-press that selected, does `click` fire?
  - H2: on a tap while selected, does `selectionchange` collapse it before
    `click`?
  - H3: does `setBaseAndExtent` show native handles?
  - H4: does a selection survive rotation?
  - H5: do handles autoscroll the document?
  - H6: does it survive entities loading?
  - H7: does the S Pen button-drag select?
  - H8: is `selectionchange` sent during handle drags?
  - H9: where does the system action bar sit, and what does DuckDuckGo add?
  - H10: across an honorific, what is highlighted, where do the handles
    land, and what does `toString()` give (W12)?
- **P4 before P5.** The tap-while-selected rule needs the pointerdown
  memory.
- **P5 before P6 and P7.** It is the owner's daily use in lessons, and it
  does not need restore.
- **P6 before P7.** Grow sets the selection through P6's cluster-safe path.
- **P8 is last of the required steps.** It is independent of the gesture
  work and the only one touching stored rows.
- **P9 last and optional.**

## Per step

### P1 — display-text guard (owner's 6). Branch `claude/selection-guard`

**Changes:**

- S gets a "rendered text" section. A second synthetic book has:
  - the four inline span kinds;
  - a verse entity with a name entity inside a span mark;
  - a cross-block ḥadīth entity;
  - a block mark;
  - digits, Latin and tatweel;
  - a search highlight, opened through the search panel;
  - turath material: ﵁ glued to a name inside a name entity, ﷺ opening a
    segment right after a mark's end, a fully vowelled paragraph with
    ligatures, and a paragraph with runs of two and three spaces.
- For every mounted paragraph S asserts `textContent === Block.text`, in
  Study and in Reading mode with a quick translation open (the network is
  aborted, so it shows the error panel). It also asserts that each
  `.honorific` holds exactly its one ligature character.
- Through the rail's Translate (S's existing method), a dozen selections at
  offsets across entity, mark and ligature seams must store exactly those
  offsets. That includes one backwards and one across blocks.
- Three cases record what `sourceText` came back with, marked as
  FOUND_ISSUES 187:
  - across a letter and its tanwīn: today one character long;
  - over a space run: today collapsed;
  - over a ligature: today agreeing with `Block.text`, which pins that it
    stays so.
  - They expect today's values until Q1's fix, which changes those
    expectations in the same commit.
- One case records 190: a selection of only ﷺ has 0-width client rects,
  and `wordAtPoint` inside the drawn words is null. It is pinned as today's
  behaviour, to change only on Q20's answer.
- **The fix (Q1)** is its own commit: `readSelection` takes a single
  block's text from `Block.text.slice(start, end)`, falling back to the DOM
  only when the block is not in `blocks`. It sits under
  `selection.ts:82-86`. The cache key is unaffected (M4). The comment
  `selection.ts:63-67` is extended.
- FOUND_ISSUES 188 (`contentHash` unread, now with 183 and the
  crawl/turath backup as sources), 189 (two word rules) and 190 (drawn
  honorific words) are written and left. Each takes the next free number
  when filed. If another branch files first, the plan's references move
  with it.

**Callers:** none change.

**Checks:**

- T, B (main chunk ±0 for the S-only commit).
- L, and S with the new count.
- R, unchanged.
- V is not affected: no domain code changes.

**Gaps.**

- Whether a native touch selection ever splits a cluster is W2's to show
  (P3). Until then, 187's reach on the tablet is unknown.
- Whether real turath books have space runs is unmeasured. A count over an
  imported turath book (V, the owner's PC, which holds the recorded 9260
  file) would tell.
- 190 on Android is W12.

### P2 — selection log (owner's 2). Branch `claude/selection-log`

**Changes:**

- `services/selectionLog.ts`: `record(kind, fields)`, `formatSelectionLog()`,
  `clearSelectionLog()`, `subscribe(listener)`, and a doc comment in the
  retrieval log's form saying what may and may not be recorded.
- `ReaderScreen` and `BlockList` call `record` beside the existing handlers.
  It is a no-op when the flag is off, so the hot path is one boolean test
  on `selectionchange`.
- `SelectionLogSection` shows the record count, "Copy selection report" and
  "Clear". It sits in Settings → About after Experimental features, inside
  `ExperimentalOnly`, and gets a line in `EXPERIMENTAL_FEATURES`.

**Checks:**

- T B L.
- S and R, unchanged with the flag off, which is the default.
- One new S case turns Experimental on, makes a selection, presses Copy,
  and asserts the text has the resolved anchor and no `test-key`. Playwright
  grants clipboard permissions in Chromium.
- U re-baselined for the Settings → About captures only.

**Docs:**

- A STATUS row: "Selection log (Experimental)".
- README: a short "Selection log" subsection under "Selection actions".

**Gaps:** none on device; the report is what the owner pastes from there.

### P3 — device harness and baseline (owner's 1). Branch `claude/device-harness`

**Changes:**

- **Peek records carry the anchor** (found reviewing P2): P2's peek records
  hold only an excerpt, so W1 could not assert offsets from a peek. P3 adds
  the resolved anchor to the peek record while recording, through a ref to
  `blocks` in `ReaderScreen.tsx`'s `selectionchange` effect (its deps are
  `[]`). `ReaderScreen.tsx` joins P3's files.

- **`vite.config.ts`** gets the `selection-log-sink` plugin (Design 1):
  - `apply: 'serve'`, `configureServer` as its only hook;
  - loopback only (`127.0.0.1`, `::1`, `::ffff:127.0.0.1`), no CORS
    header;
  - `POST /__hashiya/selection-log` appends;
  - `GET` returns the records as JSON lines;
  - `DELETE` clears;
  - `GET /__hashiya/fixture/<name>` serves rows built by
    `scripts/selectionFixture.mjs`, typed by its `.d.mts`;
  - `/__hashiya/go` (added during the tablet run) holds one seed route for
    the harness tab to follow, taken once: DuckDuckGo opens every intent in
    a new tab, and a full run opened about fifty.
- **`main.tsx`**: `if (import.meta.env.DEV) void import('./app/devHooks')`.
- **`app/devHooks.ts`**:
  - subscribes to `selectionLog` and POSTs each record with `fetch`
    (`keepalive`);
  - handles `#/dev/seed/<fixture>`: writes the rows through
    `StorageAdapter`, turns `experimentalFeatures` on, then goes to the
    reader route;
  - logs a `calibrate` record on the first pointerdown.
  - **Only the seed route touches settings.** A dev session that never
    opens `#/dev/seed/…` keeps whatever Experimental setting it had. One
    that did keeps it on for that origin until it is switched off, as any
    setting does. The README's note on the harness says so.
- **`scripts/check-dev-only.mjs`** is appended to `npm run build` and to
  the client builds of the five `verify:*` scripts that build (Design 1).
- **`scripts/verify-device.mjs`** (`npm run verify:device`, owner's PC):
  1. Check `adb devices` and print the model, the Android version, the
     DuckDuckGo version (`dumpsys package com.duckduckgo.mobile.android`),
     the WebView version (`dumpsys package com.google.android.webview`),
     `long_press_timeout`, whether `input draganddrop` / `motionevent` /
     `stylus` exist, and whether `sendevent` is permitted.
  2. Run `adb reverse tcp:5181 tcp:5181`, check that the dev server
     answers, then `DELETE` the log.
  3. `am start` the seed URL, then calibrate.
  4. Run cases W1–W12 in landscape, then portrait, each ending with a
     screencap into `.verify/device/` and an assertion on the log.
  5. Restore rotation settings and print a PASS / FAIL / NOT-REALISTIC line
     per case.
- **S and R** read `VERIFY_BROWSER` (default `chromium`). `webkit` runs the
  same cases and prints "report only".
- S takes its fixture from `scripts/selectionFixture.mjs`. That move is
  structure only: same rows, same S count.

**The W cases** (device, DuckDuckGo; each lists the S/R case it mirrors):

| W | Gesture | Asserts (from the log) | Mirrors |
| --- | --- | --- | --- |
| W1 | long-press a word | anchor = that word's offsets; rail shown (`settled`) | S "inside one block" |
| W2 | long-press, drag the end handle to a later word, same paragraph | offsets; text = `Block.text` slice (187's reach) | S "inside one block" |
| W3 | long-press, drag the end handle to the bottom edge and hold 3 s | end in a later block; both pins | S "~180 blocks" (shorter) |
| W4 | W2 across 3 paragraphs, swipe-scroll 400 blocks away and back, tap Translate | the resolved anchor at action time | S "5→8, scrolled away" |
| W5 | long-press inside a verse, a name, a numbered ḥadīth (Study) | a selection exists, its text includes the marked words | S marked-text cases; FOUND_ISSUES 107's unchecked tablet line |
| W6 | select, then tap elsewhere on text (Study, then Reading after P5) | selection cleared, **no** sheet, **no** quick translation | new rule |
| W7 | Reading mode: tap a paragraph; tap a verse in it; long-press a word | quick translation toggled for both taps (after P5); selection + rail on long-press | R Reading-mode cases |
| W8 | double-tap a word | dictionary opened, no selection left; or NOT-REALISTIC if adb timing > 300 ms | R double-tap |
| W9 | select, rotate, rotate back; select, open the panel | selection kept or restored (after P6) | new |
| W10 | select mid-word, Grow ×3 (after P7) | word, sentence, paragraph offsets | new |
| W11 | `input stylus swipe` over text | pointerType logged; what it did | new |
| W12 | in the fixture's turath paragraph: long-press on the name before ﵁, drag the end handle past the drawn words; then long-press on the drawn words themselves; then a W2-style drag across a space run | offsets and `toString()` from the log; screenshots show what is highlighted and where the handles sit (H10, 190); the space-run text (187) | S's ligature and space-run cases |

**Checks:**

- T, and B including the dist check. The check is itself tested once by
  hand: a temporary `__hashiya` string must make the build fail, then it is
  removed. The PR notes this.
- L, S, R unchanged.
- **W on the owner's PC with the tablet**, the baseline run on today's
  behaviour. Its report (pass, fail and not realistic, per case and
  orientation) is pasted into the PR and decides H1–H10.
- S/WebKit and R/WebKit reports, if Q3 is yes.
- U is unchanged. The DEV branch is absent from the preview build.

**Owner, by hand:**

- Connect the tablet and allow USB debugging.
- The first time DuckDuckGo opens localhost, dismiss anything it shows.
- Run `npm run dev -- --port 5181 --strictPort`, then
  `npm run verify:device`.
- W8 and the S Pen button-drag (H7) are done by finger if adb cannot.
- M-PC on the Windows touchscreen PC: see Checks.

**Gaps:**

- The harness cannot see the native action bar except in screenshots.
- It cannot press the S Pen button.
- Its double-tap timing may be unrealistic.

**Baseline, the owner's tablet, 2026-12-03.** Samsung SM-X130, Android 16,
DuckDuckGo 5.300.0, `long_press_timeout` 500 ms, devicePixelRatio 1.5. In
DuckDuckGo the page is **893×391 CSS px in landscape** (455 with the address
bar hidden) and 533×751 in portrait, not the 960×600 and 600×960 the
project's docs assume for the tablet. The last full run: 13 PASS, 3 FAIL,
8 BASELINE.

- PASS in both orientations: W1, W2, W4, W5, W6, W12; W3 in portrait.
- FAIL: W3 in landscape (H5: the held handle scrolled the page 1 px, and
  in landscape's 391 px the next paragraph was not on screen for the end to
  reach; the run before, 7 px was enough and it passed). W8 in both, the
  double-tap: two injected taps 166–207 ms apart in that run (164–217 ms
  over the later runs) open no dictionary. Whether
  a finger's double-tap does is the owner's check.
- BASELINE (later steps): W7, W9, W10, W11.
- **Intermittent in landscape: W3 and W4.** Over the later runs each passed
  about half the time. W3 depends on how far a held handle happens to scroll
  (H5); W4 on how far DuckDuckGo carries the flings back up a 391 px page,
  which sometimes leaves `w4-start` out of reach of the slow drags. Their
  assertions are unchanged; a landscape FAIL of either is read with the run's
  detail line, and a later step that needs them (P6) makes them dependable
  or replaces the fling with a jump.

What it answers:

- **H1** A long-press that selects is followed by no click: in Study on
  plain and on marked text (0 of 3), and in Reading mode.
- **H2** A tap while text is selected collapses the selection before the
  click arrives ("range" at pointerdown, "caret" at click).
- **H3** A selection set with `setBaseAndExtent` gets no draggable native
  handle (no grab point moved its end): P6's restore cannot rely on handles
  appearing.
- **H4** A selection survives rotating and rotating back.
- **H5** A handle held at the bottom edge barely scrolls the page (1–7 px in
  landscape over the runs, none in portrait). A selection past the screen is made by
  dragging, scrolling and dragging again.
- **H6** Not measurable on cue on the device (as planned).
- **H7** An injected stylus swipe arrives as `pen` and selects nothing; the
  side button is the owner's check.
- **H8** `selectionchange` arrives during a handle drag: 20 in a portrait
  drag, 2 in landscape's shorter one.
- **H9** The system action bar (Translate, Copy, Select all, Share, Web
  search, Manage apps; "⋮" in portrait) floats just above the selection, over
  the reader's header when the selection is near the top. No item in it is
  DuckDuckGo's own, in the screenshots.
- **H10** Across ﵁ the browser's text equals `Block.text`'s
  (`p1:5@15–29`). A long-press on the drawn words of ﷺ selects nothing
  (190). Across a space run the browser gives 27 characters where
  `Block.text` has 32: the runs collapse (187's reach, which P1 already
  reads from `Block.text`).

What the tablet runs changed in the harness: the page's place is read from
the WebView's bounds (`uiautomator dump`) and every gesture is fenced inside
them, after guessed taps landed on Samsung's taskbar and opened two apps;
calibration follows DuckDuckGo's address bar both ways; a harness tab is sent
on through `/__hashiya/go` instead of a new tab per case, and goes to
`about:blank` when hidden, so no old tab saves a reading position over the
seed's; scrolling waits for flings to settle and stops short of
pull-to-refresh; a selection is stretched by drag, scroll, drag; and a
long-press that lands more than 20 px off and selects nothing recalibrates
from where it landed and is tried once more.

### P4 — the controller (owner's 3). Branch `claude/selection-controller`

**4a. Extraction, structure only.**

- Moves the `selectionchange` effect, `withSelection`, the `dblclick`
  effect and the selection-clearing in `setReadingMode` out of
  `ReaderScreen` into `useSelectionController`. They move verbatim, comments
  included.
- `ReaderScreen` calls the hook and passes the same values on.
- Callers: `ReaderSheets` (`withSelection`, `selection`).
- Checks: T, B (main chunk within ±2 KB), L, S, R, U and P unchanged, X.

**4b. Actions apart from the rail, structure only.**

- Adds `SelectionActionId` to `types/reader.ts`, plus the pure `actionsFor`
  and `run`.
- `SelectionRail` takes `actions` and `run`. It renders the same buttons in
  the same order with the same labels and DOM.
- Checks: T B L S R; **U unchanged**, which is the proof; P unchanged; X.
- *As built (2026-12-04).* `SelectionActionId` and `SelectionAction` (the
  id, its group and its state: ready, busy, unavailable) are in
  `types/reader.ts`. Grow joins the type in P7, with the action. `actionsFor`
  is in `ui/reader/selectionActions.ts`, with the rail's comments on each
  condition. `run` is built in `ReaderSheets`, from a table of what each id
  does: it is `withSelection(id, …)`, so the controller's `withSelection`
  stays the one place an action resolves and runs. That is where 4c's
  `acting` goes. The hook does not take the handlers, because they need
  `runTranslate`, which `ReaderScreen` defines after the hook's call.
  Calling the hook later would move its effects past others.

**4c. States and the tap rule (behaviour).**

- Adds `idle / selecting / settled / acting` and records pointerdown state
  (capture-phase listeners on the reader surface).
- `tapAllowed` is used by `handleBlockPointer`, and through it by Reading
  mode's `singleTap`.
- The rail renders only in `settled`. Today it renders on any debounced
  active peek, which is nearly the same.
- The log records transitions.
- Callers: `BlockList` (`handleBlockPointer`, the pins' effect),
  `ReaderScreen` (Reading mode's taps).
- Checks: T B L S R, plus new S cases:
  - a tap on text while selected clears and opens nothing (Study, an
    entity under the tap);
  - a held press then release is not a tap;
  - `acting` ignores a `selectionchange` from `removeAllRanges`.
- W6 on the owner's PC.
- *As built (2026-12-04).*
  - **Where it lives.** The states, the pointer memory and `tapAllowed` are
    in `useSelectionController`.
  - **What the listeners hear.** A pointerdown counts only on the text
    (`[data-block-id]`). A down on the rail must not move a settled selection
    back to `selecting`, which would take the rail away under the finger.
    The ups and cancels are heard on the window.
  - **The rail.** It reads `selection.active` as before. The hook returns the
    peek as inactive unless the state is `settled`.
  - **The thresholds.** A tap must be under 500 ms (the tablet's
    `long_press_timeout`) and move under 8 px. A pointer with no up for
    10 s is forgotten, and while one is down on a selection the peek looks
    again every second. A lost pointerup therefore holds the rail back for
    about 10 s at most, not for good.
    `acting` gives its clearing 500 ms to arrive.
  - **A click with no gesture of its own.** If no pointerup came in the
    1 s before it (a keyboard or scripted click), only the old rule decides:
    the selection as it stands.
  - **The clearing is the browser's.** By H2 the tap has already collapsed
    the selection; `tapAllowed` only keeps its click from doing anything
    more.
  - **The pins.** They stay in BlockList's effect, unchanged. Moving them
    into the hook would change nothing that can be seen; P6, which ties
    positions to the selection's life, is where their start and stop
    belong.
  - **W6.** It gains the case where the rule changes the outcome, on the
    tablet: a long-press on a plain word, then a tap on a marked name
    (nothing must open). A control follows, the same tap with nothing
    selected, which must open the name's sheet so that a miss cannot pass.
  - **S.** It gains the tap rule in each profile, and the states around
    Translate in the selection report (183 checks).

**Docs:**

- ARCHITECTURE flow 1's first node names the controller.
- README "Selection actions" gets a paragraph on the states and the
  pointerdown rule.

**Gaps.** The real event order on DuckDuckGo (H1, H2) comes from P3's
baseline. If it differs from Chromium's, 4c's rule is written to the
measured order, and S emulates it.

### P5 — Reading mode: tap translates, long-press selects (owner's 7). Branch `claude/reading-long-press`

**Changes:**

- **`index.css:199-205`**: Reading mode no longer turns off selection on
  `[data-block-id]` and its entities. The quick translation stays
  unselectable. `-webkit-touch-callout: none` stays, for iOS. A long-press
  then selects natively, exactly as in Study. That gives the same handles
  and the same system bar.
- This **reverses D6** of `docs/plans/lecture-mode.md` ("Selection off by
  CSS"), at the owner's request. D6 had rejected *clearing* a selection on
  `selectionchange` because the handles would flash. Nothing here clears a
  selection a tap did not make, and a plain tap makes none. DECISIONS
  records the reversal.
- **The rejected alternative:** keep `user-select: none` and start a
  selection from our own long-press timer with `setBaseAndExtent`.
  - It re-implements the platform gesture.
  - It may show no native handles (H3).
  - It would race Android's own long-press.
  - It is kept as the fallback if P3 shows that native long-press
    misbehaves in DuckDuckGo.
- **Tap = whole paragraph.** In Reading mode `handleBlockPointer` sends a
  tap anywhere on the paragraph, an entity included, to `onParagraphTap`,
  provided `tapAllowed`.
  - This **changes lecture-mode D5's** "entity taps keep their sheets" for
    Reading mode only. Study is unchanged.
  - `onEntityTap`'s Reading-mode branch (`ReaderScreen.tsx:889`) goes.
- **Details from inside the quick translation.**
  - `QuickTranslationView` gains a line, "In this paragraph:", with one
    chip per entity in the block (verse label, ḥadīth reference, name).
  - The entities come from `entitiesByBlock` through `BlockRow`. A chip
    opens the same `EntitySheet` or `BiographySheet` as Study, anchored to
    the chip.
  - The chips show whatever the translation's status (Q8).
- **The rail in Reading mode.** The override at `ReaderScreen.tsx:1016`
  goes. `actionsFor` gets a mode (Q6, Q7). Highlight and underline are the
  existing Skip and Read marks. The margin stays inert.
- **Double-tap.** `dictionaryWordFor` uses a native word selection if the
  double-tap made one (desktop Chrome), and otherwise `wordAtPoint`. Either
  way it clears. In Study as well as Reading mode: on the tablet a
  double-tap makes no word selection (W8 by finger, 2026-12-05), so Study's
  double-tap, which reads only the selection, opens nothing there.
- **Switching to Reading mode** still clears the selection
  (`controller.reset()`).

**Checks:**

- T B L.
- S, plus Reading-mode cases: a long-press-equivalent selection (in
  Chromium, `setBaseAndExtent` on a touch profile) shows the rail; Translate
  makes a card; a tap while selected clears it and opens nothing.
- R. The case that pins `user-select: none` in Reading mode is **changed,
  not dropped**. It now pins `text` on blocks and `none` on the quick
  translation. Its reason is updated, and R's count stays the same.
  - Another R case is new: a tap on a verse in Reading mode opens the
    paragraph's quick translation, not the sheet. Its chip opens the sheet.
- U re-baselined for the Reading-mode captures (the chips).
- P unchanged. Quick translations are keyed as before, and the tap targets
  only change *which* paragraph.
- W5–W8 and W12 in both orientations.
- M: the owner in a lesson-like read on the tablet. Do the 300 ms tap and
  the long-press feel right, and does the system bar cover anything?

**Docs:**

- README "Reading mode" (both rules).
- STATUS: the Reading mode row's next step.
- ARCHITECTURE flow 2 gets the long-press branch.
- DECISIONS records "D5/D6 changed".

**Risks:** the R2 and R3 entries below.

*As built (2026-12-05), on `claude/reading-long-press`:*

- **CSS.** `.reader-reading-mode` now sets only `-webkit-touch-callout:
  none` on the paragraphs and their marked words, which keep Study's
  `user-select: text`; the quick translation keeps `user-select: none`.
- **Taps.** `handleBlockPointer` sends every tap `tapAllowed` lets through
  to `onParagraphTap` in Reading mode, before it looks for an entity.
  `onEntityTap` lost its Reading-mode branch and serves Study's taps and
  the chips.
- **Chips.** `QuickTranslationView` takes the block's `entities` (from
  `entitiesByBlock`, through `BlockRow`) and `onOpenEntity` (BlockList's
  stable callback onto `onEntityTap`). One chip per entity, in text order,
  labelled `label ?? reference` as the sheets' headers are, styled with the
  marked words' own classes, after everything else in the box and whatever
  the status. A ḥadīth with no label shows its raw reference
  (`riyadussalihin:1`), as `HadithSheet`'s header does.
- **The rail.** The Reading-mode override in `ReaderScreen` is gone.
  `actionsFor` takes **no mode**: with Q6 (Study's full rail) and Q7 (marks
  yes) both answered "as in Study", a mode would change nothing, and a
  parameter that changes nothing is a rule nobody can see. It goes in if
  Reading mode ever offers a different list.
- **Double-tap.** `dictionaryWordFor` (module-private in
  `useSelectionController.ts`) takes `readSelection` when it is a single
  word and `wordAtPoint` otherwise; the controller no longer takes
  `inReadingMode`. One thing the plan did not foresee: where a double-tap
  selects a word (Chromium), its second click made a selection, so the tap
  rule refuses it and it never reached the waiting single tap, which then
  opened the paragraph 300 ms later under the dictionary. The `dblclick`
  handler now cancels the waiting tap itself (`cancelWaitingTap`, which is
  `useSingleTap().cancel`). R's "neither opened the paragraph" check is the
  one that guards it.
- **190.** On the native road a double-tap on an honorific's drawn words
  selects the sign and asks the dictionary for it, now in Reading mode as
  in Study; on the point road (the tablet) it finds nothing, as before. S
  pins both.
- **Checks.** Each new case was run on the old code first and failed
  there (S 183/201, R's Reading-mode scenarios 22/28). On the code merged
  with main: T, B, L, docs:map and C pass; S 201/201 (18 new, six per
  profile: the Reading-mode long press, rail with Study's list, Translate,
  tap while selected, its control, and Study's double-tap with no word
  selected, plus Reading mode's); R 122/122 (the user-select case changed,
  not dropped; four new, the verse tap and its chip in each orientation);
  V 1769/1769. **P was not unchanged**, as the plan expected: eleven of its
  Reading-mode captures (reading-scripture, the eight ahead-* scenarios,
  vowel-matn-block, vowel-verse-cut) read the quick translation's text,
  which now ends with the chips line. The record was re-baselined; the run
  equals the old record with exactly the suffix "In this paragraph:" and
  one chip removed from those eleven values, and nothing else differs. U:
  every `.html` line matches the manifest unchanged (394; on the owner's
  PC the PNG lines always differ, FOUND_ISSUES 104's container re-record).
  U's Reading-mode captures tap block 0, which has no marked entity, so
  none of them shows the chips line; a capture of it would need its PNG
  lines recorded in the container, so the chips are pinned by R and P and
  shown in the PR's screenshots instead.
- **W.** W6's Reading half and W7 now judge P5 (they were baselines).
  W7's chip step is not automated: the harness's origin has no key, so a
  tap shows the no-key notice, not a quick translation.
- **W's run on the tablet, 2026-12-23** (f9bbcca, main merged in): 16 PASS,
  2 FAIL, 6 BASELINE. W1–W3, W5–W8 and W12 pass in both orientations; W8's
  injected double-tap (179 and 188 ms apart) opens the dictionary for the
  first time. W4 fails in both. Portrait, 3 runs of 3: Android's selection
  bar lay over the rail's Translate and took the tap (FOUND_ISSUES 256).
  Landscape, 2 of 2: the harness stopped before Translate. Q18 asks for W to
  pass before P5 merges; the owner's ruling (2026-12-23): W4 does not hold
  up P5, and 256 is fixed separately.
- **W again with 256 fixed (#99), 2026-12-23** (632d0da), W1 and W4–W7: 9
  PASS, 1 FAIL. W4 portrait passes (one run). W4 landscape stops in the
  harness, refusing a gesture outside the page, before Translate. In W7's
  Reading-mode long press the portrait screencap shows Android's bar at the
  left edge and the rail wholly above it.

### P6 — positions kept, restored (owner's 4). Branch `claude/selection-positions`

**Changes:**

- The controller keeps positions, computed with `offsetWithin` (exported
  from `selection.ts`), on each settled peek.
- `BlockList` passes frozen layers to pinned endpoint blocks while the
  selection lives.
- Restore runs under the rules in Design 4, with cluster-edge boundaries.
- Restores and losses are logged.

**Checks:**

- T B L.
- S, with new cases for each trigger P3 found to lose a selection. S can
  emulate:
  - rotation, with `setViewportSize` 960×600 ↔ 600×960;
  - the panel, with Ctrl+\;
  - a mark change in another block, which must not disturb it;
  - entities arriving mid-selection: S writes an `entities` row and makes
    the reader re-read entities. That trigger is to be found while building
    (for example the `nameIndexSize` path that U and P use). If none
    exists, this case is W-only, and the PR says so.
- S also asserts the restored text has no split cluster, including a
  selection that ends on a ligature.
- R, unchanged.
- W9.

**Docs:** README "Selection actions": the stored-positions amendment and
why it does not bring back the old dangling-`Range` problem.

**Gaps.** If H3 shows no handles after a programmatic restore, the restored
selection has a highlight and the rail but no handles (Q9).

### P7 — grow and snap (owner's 5). Branch `claude/selection-grow`

**7a, structure only.** Moves `wordAt` from `selection.ts` to
`lib/textUnits.ts` (and its callers' imports). Checks: T B L S R; X.

**7b changes:**

- `sentenceRange`, `paragraphRange` and the cluster-edge helper.
- A "Grow" action in `actionsFor`, with a rail icon and a flyout label.
- `run` snaps the anchor outward to words before every action.
- A new **check N** (`npm run verify:units`): `scripts/verify-units.ts` in
  `verify:requests`' pattern (`vite build --ssr … && node …`, about 1 s,
  anywhere). It covers the text units on Arabic with harakāt, tatweel,
  punctuation, digits, space runs and honorific ligatures, and later (P8)
  the anchors.

**Checks:**

- T B L.
- S: Grow steps and the snapped anchor of a mid-word Translate.
- R. U re-baselined for the rail captures (one new button).
- P: unchanged. Its selections are whole paragraphs.
- N, and W10.

**Docs:** README "Selection actions are a left rail" (the Grow button, and
snapping at action time).

### P8 — quote anchors (owner's 8). Branch `claude/quote-anchors`

**Changes:**

- `TextQuote` in `types/cards.ts`. Through it `Schema`'s value types gain
  `quote?`, and nothing else in `idbSchema.ts` changes.
- `captureQuote`, `verifyQuote` and `reanchor` in `lib/anchor.ts`, comparing
  across sources (Design 6).
- Capture in:
  - `useMarks` (`markSelection`, block marks), with **re-capture for every
    mark `applyMark` puts** after a merge or replacement. The capture runs
    in `useMarks` on `applyMark`'s returned `put` list; `applyMark`
    itself does not change;
  - `useTranslator`/`translationSteps` (`loadingCard`);
  - `useSources`;
  - `useSharh`.
- Backfill on open in the reader's card and mark loading. It is skipped
  when `useReadOnly()` is true (shared chapter, read-only view) and for
  incomplete imports.
- The verify step runs where `markRangesByBlock` and `buildMarkers` take
  their positions. A moved row uses its in-memory position.
- "Moved — keep the new place" and "Its text is no longer here" on cards
  and the margin menu (Q14). In a read-only view only the note shows,
  never the button.

**Callers:** `markLogic.ts` (`markRangesByBlock`; `applyMark` unchanged),
`cardLayout.ts` (`buildMarkers`, scoping), `noteCardsFrom`.

**Checks:**

- T B L.
- N: re-anchor cases:
  - an exact match;
  - a block inserted before (the same paragraph's quote found one block
    later);
  - a quote twice (ambiguous, so not moved);
  - text gone;
  - a crawl quote («رضي الله عنه») found in turath text (﵁), and the
    reverse;
  - a merged mark's quote taken from its merged range.
- S: a selection's card carries a quote that equals its text's edges, and
  a shared view opens without writing.
- P re-baselined. The `cards` rows gain `quote`, and nothing else moves.
- D. Expected unchanged. If the harness's rows gain the field, it is
  re-baselined with that field only, and the diff is shown in the PR.
- V on the owner's PC: `lib/` is touched, and CLAUDE.md asks for V on a
  `lib/` change.
- M: open a book with many marks and confirm the backfill is not felt.

**Docs:**

- README: a new subsection "Anchors survive a re-import" under "Reading
  marks".
- STATUS row.
- FOUND_ISSUES 188 answered.

### P9 — S Pen drag (owner's 9), optional. Branch `claude/pen-select`

*Not built (2026-12-05): the owner's tablet, the SM-X130, takes no S Pen,
so H7 cannot be measured and nothing asks for this step.*

**Built only if P3 shows that the S Pen side-button drag (H7) does not
select natively in DuckDuckGo.** Chromium has stylus text selection on
Android; whether DuckDuckGo's WebView honours it is the measurement.

**If built:**

- A `touchstart` listener on the reader surface, non-passive, calls
  `preventDefault()` only for `touchType === 'stylus'`. A pen drag then does
  not scroll.
- The `pointermove` events with `pointerType === 'pen'` build the
  selection with the same hit-test as `wordAtPoint`, word-edged, through
  P6's `setBaseAndExtent` path.
- `touch-action` cannot tell pen from finger in CSS, so it is not used.
  `touch-action: none` on text would stop finger scrolling.

**Is it worth it?**

- If the button-drag works, no: the owner learns one gesture and the app
  adds nothing.
- If it does not, it is worth it only if R's performance report shows no
  scroll regression.
  - A non-passive `touchstart` makes the compositor wait for the main thread
    on every finger touch on the text.

**Checks:** T B L R (performance report within noise), W11, and the owner's
pen by hand (M).

## Checks

| Id | What | Where | Steps |
| --- | --- | --- | --- |
| T | typecheck | here | all |
| B | build, plus (from P3) `check-dev-only` on `dist/` in `npm run build` (deploy, stage) and the five client `verify:*` builds | here | all |
| L | `npm run layers -- --check`, `npm run docs:map -- --check` | here | all |
| S | `npm run verify:selection` (Chromium; count grows per step) | here | all |
| S/WebKit, R/WebKit | `VERIFY_BROWSER=webkit`, report only | here if WebKit installs in the container (Q3), else the owner's PC | from P3 |
| R | `npm run verify:reader` | here | all |
| U | `npm run verify:markup` | here | P2, P4a/b (unchanged), P5, P7 |
| P | `npm run verify:translate` | here | P4a/b, P5, P7, P8 |
| Q | `npm run verify:requests` | here | not affected (no request changes); run once at P8 |
| D | `npm run verify:storage` | here | P8 |
| N (new) | `npm run verify:units`, pure, about 1 s | here | P7, P8 |
| V | `npm run verify` | **owner's PC** | P8 (`lib/`), and P7a (`lib/` move) |
| W (new) | `npm run verify:device`: DuckDuckGo on the tablet over adb, both orientations | **owner's PC + tablet** | baseline at P3; required before merging P4c, P5, P6, P7 (Q18); P9 |
| M-PC | by finger on the Windows touchscreen PC in Chrome, against `npm run dev -- --port 5181 --strictPort`: long-press, handle drag, tap while selected, Reading-mode tap and long-press, Grow, a selection across an honorific; then paste "Copy selection report" | **owner's PC** | P4c, P5, P7 |
| M | the staged build on the tablet | **tablet** | P5, P6, P7, P8, P9 |
| X | `torjuman-reviewer` on each commit | here | all |

What only the tablet can show:

- the system action bar's place, and what DuckDuckGo adds to it;
- whether handles come back after a programmatic selection;
- how a selection across a zero-size honorific is drawn;
- the S Pen;
- how the 300 ms tap and the long-press feel in a lesson;
- double-tap timing, if adb cannot make it.

## Risks

- **R1. Dev-only code reaches production.**
  - What could leak: the sink path or the seed hook.
  - Caught by:
    - `check-dev-only` in every `npm run build`, which deploy and stage
      both use, and in the five client `verify:*` builds;
    - the hand test in P3, which proves the check fails when it should;
    - the reviewer, who reads `main.tsx`'s guard and the plugin's single
      hook.
- **R2. Native long-press in Reading mode misbehaves in DuckDuckGo.**
  - What could go wrong: a click after a long-press translates the
    paragraph, or DuckDuckGo's own menu appears.
  - Caught by: P3's baseline (H1, H9) before P5 is built, then W7.
  - Fallback: P5's rejected alternative (our own long-press timer).
- **R3. Tap-while-selected decided wrongly on Android.**
  - What could go wrong: the selection collapses before the click, and the
    tap translates.
  - Caught by: P4c deciding at pointerdown, from the measured H2 order,
    then W6.
- **R4. Restore fights the user.**
  - What could go wrong: a selection the user cleared comes back.
  - Caught by: restore only with no gesture since settling. S has a case
    "tap away, it stays cleared", and W9.
- **R5. Programmatic selection splits a cluster.**
  - What could go wrong: FOUND_ISSUES 187 again, from P6 or P7.
  - Caught by: cluster or word edges by construction, P1's S case, and N.
- **R6. Snapping changes cache keys.**
  - What could go wrong: a re-selected mid-word phrase misses its old card.
  - Caught by: Q12, decided up front. Only new mid-word selections are
    affected, and P shows no change for whole-paragraph cards.
- **R7. Re-anchoring picks the wrong place.**
  - Caught by: unique matches only, held in memory until the owner's tap,
    and N's ambiguity case.
- **R8. Backfill on open is slow on a book with thousands of marks.**
  - Caught by: one batched write per book, once only. M on the owner's
    heaviest book. The log records the time it took.
- **R9. The rail grows past 600 px of landscape height.**
  - Caught by: one Grow button (Q10). U's 960×600 capture.
- **R10. The pen listener slows scrolling.**
  - Caught by: R's performance report. P9 is not built unless needed.
- **R11. Freezing endpoint blocks' layers hides a new entity or mark for a
  moment.**
  - Accepted: it shows when the selection ends. S asserts it appears after
    clearing.
- **R12. Public repo.**
  - What could leak: device screenshots or reports with book text.
  - Caught by: the screenshots go to gitignored `.verify/device/` and use
    the synthetic fixture only. Reports are pasted into PRs only from the
    fixture, never from a real book.
- **R13. A selection over an honorific looks shorter than it is.**
  - What could go wrong: the drawn words are never highlighted, and the
    text carries the sign.
  - Caught by: measured (M3) and pinned in S (P1). Shown on the tablet by
    W12. Any change waits for Q20.

## Questions

**Q1.** Fix FOUND_ISSUES 187 in P1, as its own commit after the guard?
That makes `readSelection` take a single paragraph's text from
`Block.text`, which removes both the cluster fault and the space-run
collapse. **Recommended: yes.** No cache key changes, and the
multi-paragraph path already works this way.

**Q2.** May the app's source hold dev-only code? That is the
`/__hashiya/selection-log` sink (a Vite plugin whose only hook is
`configureServer`) and `app/devHooks.ts` (seed, POST). It is kept out of
builds by `import.meta.env.DEV` and the plugin's single hook, and
`check-dev-only` proves it in `npm run build` and the client `verify:*`
builds. **Recommended: yes.**

**Q3.** Install Playwright's WebKit browser (`npx playwright install
webkit`) on your PC, and in the container if it installs there?
- What it is: a download through the existing `playwright` devDependency.
  No npm dependency is added.
- Size: roughly 60–100 MB in Playwright's browser cache; the exact size is
  reported at install.
- Why: the platform has no WebKit on Windows.

**Recommended: yes, report-only.** It is a warning sign for iPad, not proof.
Also confirm that **adb** (Android platform-tools, already on your PC) and
**DuckDuckGo** are the only device tools.

**Q4.** Where does "Copy selection report" live? **Recommended:** Settings
→ About, under Experimental features, shown only while it is on. Nothing is
added in the reader. The log survives moving to Settings.

**Q5.** May the log keep short excerpts: the selection's length plus its
first and last 12 characters? **Recommended: yes.** Without them a report
cannot show *which* words were selected. No key ever, and reports go into
PRs only from the synthetic fixture.

**Q6.** The rail in Reading mode: exactly your five (Sources/Explain,
highlight, underline, Translate as card, Root), or Study's full rail (those
plus Meaning, Biography, Clear marks)? **Recommended: Study's full rail.**
It is one action list, a name is often what is long-pressed in a ḥadīth
lesson, and Clear undoes a mistaken mark.

**Q7.** Marks from the rail in Reading mode: yes, while the margin stays
inert? **Recommended: yes**, as your list implies.

**Q8.** Entity details inside the quick translation, as one line of chips
under it ("In this paragraph: Fāṭir 28 · Bukhārī 1 · ʿUmar b. al-Khaṭṭāb"),
shown even while it is loading or failed? **Recommended: yes.**

**Q9.** If DuckDuckGo shows no handles after a programmatic restore (H3):
is a restored selection with a highlight and the rail but no handles
acceptable, with a long-press to adjust it again? Or should restore be
dropped, keeping only the freeze? **Recommended:** keep both. The freeze
prevents most losses, and a restore without handles still lets you act on
what you had selected.

**Q10.** Grow as one button stepping word → sentence → paragraph → word,
or three buttons? **Recommended: one.** Three do not fit 600 px of
landscape height.

**Q11.** Sentence ends for Grow: `.` `؟` `?` `!` `؛` and the paragraph's
ends, but not `،` or `:`. **Recommended: as stated.** In this text `،`
joins clauses and `:` introduces speech.

**Q12.** Snap every action's anchor outward to whole words, at action
time? This changes the cache key of *new* mid-word selections only.
**Recommended: yes.** The visible selection is not snapped on settle; that
would fight a handle drag.

**Q13.** Quote anchors as an optional field in existing `cards` and `marks`
rows, **with no `DB_VERSION` bump**?
- CLAUDE.md's Never list says: "Change the IndexedDB schema without bumping
  `DB_VERSION` and changing the `STORES` table…". Trap 6 explains it in
  terms of stores, indexes and key paths.
- This changes none of those. It does change the TypeScript `Schema`'s
  value types, through `types/cards.ts`.
- Old rows would be backfilled when their book is opened, never in a
  read-only or shared view.
- Or bump to DB 15 with an upgrade-time backfill?

**Recommended: no bump**, if you agree the Never line and trap 6 do not
cover a value field. If you read the Never line as covering it, DB 15 is
the plan instead (Design 6's alternative).

**Q14.** When a card or mark is found at a new place: show it there with
"moved" and write the new position only when you tap "Keep the new place",
or write it automatically? **Recommended: on your tap.**

**Q15.** Which rows get quotes: translation, sources, explanation and sharḥ
cards, and span and block marks, but not `standalone` dictionary-entry
cards? **Recommended: yes.**

**Q16.** P9 (S Pen drag) only if the S Pen side-button drag does not
select natively in DuckDuckGo? **Recommended: yes.** It is probably not
needed, and its listener costs finger scrolling.

**Q17.** The order: P1 guard → P2 log → P3 harness and baseline → P4
controller → P5 Reading mode long-press → P6 positions/restore → P7 grow
and snap → P8 quote anchors → P9 pen. Should P8 be done now, or parked
until a re-import actually moves something? **Recommended: this order, with
P8 done.** FOUND_ISSUES 188 shows drift is silent today, and main's turath
import adds two ways for it to happen (183, and a backup moved between a
crawled and a turath copy).

**Q18.** Must check W pass on your PC before P4c, P5, P6 and P7 merge,
with a merge without it only on your word? **Recommended: yes.** It is the
only check that runs in DuckDuckGo.

**Q19.** File these in P1, at the next free numbers (187–190 today), and
leave them?
- 188: `contentHash` is never read, so drift is silent.
- 189: two word rules, `snapToWords` and `wordAt`.
- 190: the drawn honorific words cannot be highlighted, hit or
  double-tapped.

**Recommended: yes.** P8 answers 188. 189 and 190 wait for your word.

**Q20.** A turath book's honorific is one zero-size character with its
words drawn by CSS (main's design, `index.css:114-126`). Three things
follow:
- the drawn words are never highlighted;
- a double-tap on them finds nothing;
- a selection carries the sign, not the words.

Should the words stay out of selection? **Recommended:** leave the drawing
as it is for now, and decide after W12 shows what Android does. Making the
words real text would need the offset mapping this plan avoids. Two other
changes could come in their own change if you want them: a selection's
text could expand the sign (`expandHonorifics`) where it is sent, and Grow
could treat the sign as its own word.

## Owner's answers

Given on 2026-12-03: **Q1–Q20 as recommended.** Stated in particular:

- **Q6.** Study's full rail in Reading mode.
- **Q8.** The chips line.
- **Q10.** One Grow button.
- **Q12.** Snap at action time.
- **Q13.** No `DB_VERSION` bump: "an optional value field is not a schema
  change in the Never rule's sense (no store, index or key path changes)."
  Written into CLAUDE.md's trap 6 at the owner's request, so it is settled.
- **Q14.** "Moved", with the owner's tap to keep the new place.
- **Q17.** This order, P8 included.
- **Q18.** Yes: W must pass on the owner's PC before P4c, P5, P6 and P7
  merge.
  For P4c (2026-12-04) the owner ruled that W passes when it is no worse
  than P3's baseline: the run had P3's counts (13 pass, 3 fail, 8 baseline),
  with W8's injected double-tap failing in both orientations and W4 in
  landscape, and W6's new case passing. Merged on that word, before the
  owner's M-PC, W8-by-finger and H7 checks.
  *Those checks, 2026-12-05* (by finger, read against the dev server's
  selection log):
  - M-PC, in Chrome on the touchscreen PC: passes. The long-press's rail
    comes after the lift; a handle drag holds it back until the lift; a tap
    on a name while selected is refused and opens nothing, and the same tap
    with nothing selected opens the sheet (seen; not in the log); in
    Reading mode a tap goes through and a long-press selects nothing; a
    selection across «أبا هريرة﵁» carries the sign once. Two findings: the
    drawn honorific words are not highlighted (FOUND_ISSUES 190, now seen),
    and a drag over the page's empty margin selects from the top of the
    page (FOUND_ISSUES 255). Grow waits for P7.
  - W8 by finger, on the tablet: fails as the injected run did, and the
    cause is measured: DuckDuckGo sends both taps (44–77 ms) and a
    `dblclick`, but a double-tap makes no word selection (a caret), and
    Study's double-tap reads the word from the selection only. Not timing.
    P5's `dictionaryWordFor` is the fix, in Study as in Reading mode.
  - H7 and W8 by S Pen: not checkable. The owner's SM-X130 takes no S Pen,
    so P9 is not built unless another device asks for it.
- **Q20.** Leave the drawing for now; decide after W12.

The rest (Q1–Q5, Q7, Q9, Q11, Q15, Q16, Q19) as recommended in Questions.

Also from the owner: one branch per step as planned; the owner's word to
merge each step when its checks are green (W included where Q18 requires
it); do not tag. For P3 the tablet is connected by USB with adb, and the
owner is to be told when the dev server must be running and `adb reverse`
set.
