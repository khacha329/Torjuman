# Dark mode

Status: approved by the owner on 2026-12-03, every question as recommended
Base commit: 9249be5 (main after PR #56)   Branch: claude/dark-mode

All `file:line` references are at 9249be5. Every contrast ratio and colour
distance in this plan was **computed** (WCAG 2.x relative luminance; alpha
composited in sRGB over the stated background, as the browser does; Tailwind's
`oklch()` palette converted through OKLab; CIEDE2000 checked against Sharma's
published test pairs) with a scratch script run during planning, not
estimated. What is not measured is said where it appears: how the palette
*feels* at night, and what Android and DuckDuckGo do with the status bar and
splash, only the tablet shows.

## Goal

The owner's words: "a dark theme that is comfortable for long Arabic reading
at night on the tablet, and still right in daylight."

- A setting **System / Light / Dark** (default System) in Settings' Display
  section, applied **before the first paint** (read before React mounts), so
  no white flash on opening.
- **All colours through the tokens in `src/index.css`**, each with a dark
  value; no colour written directly in a component — listed and fixed.
- **Measured contrast** (WCAG AA, 4.5:1 for text) for Arabic body text; the
  verse, ḥadīth and name tints; the reading-mark colours (highlight,
  underline); the selection highlight; cards; Sources and Explain; sheets and
  popovers; the rail; Settings — each pair reported with its ratio.
- The **four madhhab colours and every tint** distinguishable from one another
  in both themes.
- **The status bar**: `theme-color` for both themes.
- **Shared views follow the visitor's system setting.**

Checks the owner named: T, B, L, R, S; U in both themes, re-recorded in the
container (DECISIONS item 98, FOUND_ISSUES 104), with the list of captures
that changed; screenshots at 960×600 and 600×960, light and dark; the tablet
in DuckDuckGo, daylight and night. Merge when green with the owner's word per
step; no tag.

**Done when:**

- `npm run verify:contrast` (new check C, Design D7) passes: every listed pair
  at or above its floor in both themes, every distinguishability group above
  its ΔE floor, no colour literal outside `src/index.css`;
- U passes in both themes against a container-recorded manifest, the light
  PNGs that changed are exactly the ones this plan names, and the dark
  captures' DOM is identical to the light ones';
- with Dark chosen, a reload paints dark from the first frame (U's first-frame
  assertion, D5); with System, flipping the system theme while the app is
  open switches it; a shared link follows the system whatever is chosen;
- T, B, L, S, R pass at main's counts; the owner has tried the staged build
  in DuckDuckGo on the tablet by day and at night (M).

## Not doing

- No `dark:` variant classes in components (Design D1: rejected).
- No separate "night reading"/sepia page theme, no per-book theme, no
  schedule (sunset) switching (Q2).
- No toggle in a shared view (Q6).
- No change to the PWA manifest's `theme_color` / `background_color`
  (`vite.config.ts:220-221`): the manifest has one value each, and the
  splash screen Android draws from it cannot follow a theme (R5, Q9).
- `public/404.html` (a redirect page shown for a frame on a mistyped path)
  is left white.
- No new dependency: contrast and ΔE are ~60 lines of arithmetic (D7).
- No schema change: `DB_VERSION` stays 14 (D4).
- The madhhab colour code itself is not built (it is an Ideas row,
  `docs/STATUS.md:115`); this plan only reserves and measures its four
  colours (Q3).
- Today's light-theme contrast shortfalls (D8) are not fixed inside the
  token steps, which must not change light; whether they are fixed at all is
  Q8.

## Current state (at 9249be5)

**Tailwind and tokens.** Tailwind **v4** (`tailwindcss` 4.3.3 installed,
`@tailwindcss/vite` ^4.1.13, `package.json`); there is **no
`tailwind.config.*`**. Tokens are a CSS-first `@theme` block,
`src/index.css:77-88`: `--color-parchment #fbf9f4` (page), `--color-ink
#23201b`, `--color-muted #7a7268`, `--color-rule #e5ded1`, `--color-accent
#7c5c2e`, `--color-verse #1c5c52`, `--color-name #4d3a75`, `--color-matn
#f4efe3`. Components consume them as utilities (`text-muted` 368 times,
`border-rule` 160, `bg-parchment` 55, `bg-rule` 53, `bg-accent` 50,
`border-accent` 47, `text-ink` 38, `text-accent` 33, `text-verse` 13, …) and
`index.css` reads them with `var()` and `color-mix()`. A built stylesheet
(another worktree's `dist/`) confirms utilities compile to
`var(--color-…)`, and opacity modifiers to `color-mix(in oklab,
var(--color-accent) 50%, transparent)` inside `@supports`, with a literal
light-value fallback before it (R6). So **overriding the custom properties
under an attribute on `<html>` re-colours every token utility**; nothing
else is needed for the tokens already in use.

`body` takes `--color-parchment` and `--color-ink` (`index.css:96-102`). The
reading-surface colours are CSS: `::selection` is accent at 24%
(`:131-133`); skip mark `#d9a441` at 22% — **a literal** (`:328-333`); read
mark an accent underline (`:340-346`); verse tint verse 9%/16% hover
(`:348-353`); ḥadīth tint accent 8%/15% (`:355-360`); narrator a dotted ink
45% underline (`:366-374`); names `--color-name` text (`:388-399`).

**Colours written directly** (Appendix A lists each by meaning, Appendix B
gives the token for each): **384**:

- **372 Tailwind palette classes** in 53 files (`bg-white` 54, `text-amber-900`
  54, `bg-amber-50` 43, `border-amber-200` 42, `bg-red-50` 20, …): white 76,
  black 2, amber 165, red 63, rose 6, emerald 37, slate 23. No
  `gray`/`zinc`/`blue`/… classes. Heaviest: `ui/reader/TranslationCardView.tsx`
  49, `ui/ImportScreen.tsx` 28, `ui/reader/ReaderScreen.tsx` 26,
  `ui/reader/SourcesCardView.tsx` 18, `ui/reader/ExplanationCardView.tsx` 17.
- **7 arbitrary hex values**: the skip colour `#d9a441` six times
  (`BlockRow.tsx:259`, `MarginMenu.tsx:79`, `NoteCardView.tsx:31` twice and
  `:42`, the SVG `fill` at `SelectionRail.tsx:371`) and `#7a5a12`
  (`NoteCardView.tsx:42`).
- **2 arbitrary `rgba()` shadows**: `blockLayout.ts:20` (the matn block),
  `SelectionRail.tsx:111` (the rail).
- **1 literal in CSS**: `#d9a441` at `index.css:329`.
- **2 in config**: the manifest's `theme_color` and `background_color`
  (`vite.config.ts:220-221`).

Not counted, and left as they are (D3): Tailwind's own `shadow-sm/md/lg/xl/2xl`
utilities (about 23 uses; black at 10–25% alpha, still a shadow on a dark
page), `border-current/30`, and `currentColor` SVGs. There is **no inline
`style={{ color }}`, no canvas, no `<img>`** in `src/`; the muṣḥaf is text in
fonts; the only images are the PWA icons.

**No `theme-color` and no `color-scheme`** in `index.html` (`:9-14`); no
`matchMedia('(prefers-color-scheme…')` anywhere.

**Settings.** `AppSettings` (`types/settings.ts:15-135`) is one row in the
IndexedDB `settings` store (`idbSchema.ts:348`), loaded asynchronously in
`AppProvider` after `storage.init()` (`AppContext.tsx:144-146, 179-203`),
merged over `DEFAULT_SETTINGS` (`:32-60`) — so a field added later reaches old
rows from the defaults, as `crossProviderFallback` and `showVowelling` did.
`updateSettings` writes the whole row (`:252-261`). Until settings load,
`AppProvider` renders "Opening library…" or the database error box
(`:296-317`, the box in red palette classes). The Display section is
`ui/settings/DisplaySection.tsx:20-48` (Panel position only), on the Reading
tab (`SettingsScreen.tsx:128-130`). Settings travel in the work backup
(`idbBackup.ts:90-95, 123`) and, as a store, in the whole-tablet transfer,
which also copies every `shamela-reader.*` localStorage entry
(`library/deviceTransfer.ts:31-32`).

**Mount order.** `main.tsx:9-15`: CSS import, `initPwaUpdates()`, then
`createRoot().render(<App/>)`. `App.tsx:108-117`: `AppProvider` → `Routes` +
`UpdateBar`. Nothing runs before the module script; the first paint is
parchment because `body` is.

**Shared views.** `#/share/<id>/<key>` (`router.ts:99-100`) renders
`ShareScreen` from `Routes` (`App.tsx:54-56`), which wraps the ordinary
`ReaderScreen` in `ReadOnlyContext` and `StorageOverride`
(`ShareScreen.tsx:143-152`). `StorageOverride` passes the **visitor's own
settings** through (`AppContext.tsx:98-122`), so today a share is drawn with
the visitor's font and size; it would equally pick up a stored theme, which
the owner does not want (D6).

**The reader and colour (trap 7).** Colour lives in classes and CSS only; no
colour value is read by layout code. `TYPE_CLASS` / `TYPE_CHROME`
(`blockLayout.ts:16-47`) hold margins and padding; the matn block's
`shadow-[0_1px_0_rgba(0,0,0,0.02)]` does not take space. A theme change must
alter no border width, margin or padding, or every jump lands off target.
`content-visibility: auto` on block text and the selection pins are
unaffected by colour. The margin bands (`BlockRow.tsx:259, 265`), the
translated-range strip (`:110`), the jump flash (`:131`), the ج/ص numbers
(`:96-102`), the card marker (`:297-304`), the search mark
(`BlockText.tsx:49`, `SearchPanel.tsx:145`) and the rail (`SelectionRail.tsx`)
are all class-coloured.

**Checks today.** RESTRUCTURE §5 (`docs/refactor/RESTRUCTURE.md:208-227`):
**T** `npm run typecheck`; **B** `npm run build` and the sizes of
`dist/assets/*` (main chunk ±2 KB unless explained); **L** `npm run layers`
(and `-- --check`): no directory edge the plan does not name, all eleven
rules; **S** `npm run verify:selection`; **R** `npm run verify:reader`
(28 scroll checks and the control scenarios, and the performance report; RESTRUCTURE §5 counted 55, and step 1 measured 116 at 9249be5: 28 scroll + 88 controls);
**U** `npm run verify:markup`: normalized DOM and screenshots of 193 captures
at 960×600 and 600×960 touch, in a build without and a build with a proxy,
against `docs/refactor/phase2/markup.sha256` (322 lines: 195 `.html`, 125
`.png`). Selection P1 and P2 touched check S after RESTRUCTURE's 30/30 was
written; step 1 reads S's and R's current counts from main before starting.

**U's PNG lines** are the Linux container's (DECISIONS item 98,
`DECISIONS.md:999-1031`): on the owner's PC 123 of 125 differ by font
rendering. The owner's answer to FOUND_ISSUES 104 (`FOUND_ISSUES.md:2450`,
"The container re-record") is a container `--write-manifest` by a fixed
procedure, and **STATUS's release row (`docs/STATUS.md:43`) still owes that
re-record** (97 lines that may differ, 68 PNGs with no line).

**Layers.** `node scripts/check-layers.mjs` at 9249be5: 260 files, 144
directory edges, no cycle, all 11 rules hold.

## Design

### D1. Mechanism: token overrides under `data-theme` on `<html>`

`<html data-theme="light|dark">`, set by a pre-paint script (D5) and kept by
a `ThemeSync` component (D4). `src/index.css` keeps the light values in
`@theme` and adds one block:

```css
:root { color-scheme: light; }
:root[data-theme='dark'] {
  color-scheme: dark;
  --color-parchment: #1c1a17;
  --color-ink: #e8e1d4;
  /* … one line per token, Appendix C */
}
```

No attribute means light, so if the script ever fails the app looks as it
does today. `color-scheme: dark` makes native controls (`<select>`,
checkboxes, scrollbars) dark too.

**Rejected:**

- *`@custom-variant dark` and `dark:` classes in components* — every
  coloured class twice, colours back in components, against the owner's
  "all colours through the tokens".
- *`@media (prefers-color-scheme: dark)` alone* — cannot honour an explicit
  Light or Dark that differs from the system.
- *A duplicated dark block under `@media (prefers-color-scheme: dark)
  :root:not([data-theme])`* as a no-script fallback — doubles the palette for
  a case (script failed) that already falls back safely to light.

### D2. Tokens by meaning, light values exactly today's

Every direct colour becomes a token named by what it means (Appendix B):
`surface` (today's white: cards, sheets, popovers, inputs, sections, bars),
`on-solid` (text on an accent or ink fill), `scrim`, `notice*` (amber),
`danger*` (red), `failed*` (rose), `ok*` (emerald), `neutral*` (slate),
`find`, `flash`, `skip`, `skip-ink`, and four reserved `madhhab-*`. Each
light value is the **exact** value it replaces — the palette's `oklch()`
literal copied from `node_modules/tailwindcss/theme.css` (e.g.
`--color-notice-ink: oklch(41.4% 0.112 45.904)` for `amber-900`) — so light
renders byte-identically, and step 2 can prove it.

Shades stay one-to-one (`red-700`, `red-800`, `red-900` → three tokens)
because merging them would change light. Merging near-duplicates is a later,
visible change (Q10).

The reading-surface derived colours become named custom properties in a
plain `:root` block (not `@theme`, since no utility uses them):
`--tint-verse` (9%), `--tint-verse-hover` (16%), `--tint-hadith` (8%),
`--tint-hadith-hover` (15%), `--tint-skip` (22%), `--selection`. Light
values are today's `color-mix()` expressions verbatim; dark overrides change
strength or hue where the measurements need it (D8: verse 12%, ḥadīth 9%,
selection a cool slate, because accent-on-dark sat 3.2 ΔE00 from the skip
highlight).

### D3. Shadows

`rgba(0,0,0,…)` shadows (2 arbitrary, ~23 Tailwind utilities) stay black in
both themes: a shadow is darkness on either page, and in dark cards are
separated by `--color-rule` borders (1.50:1 on the page) and the surface step
(1.10:1). Check C lists them as the only allowed literals. (Q10 if the owner
wants a `--color-shadow` token anyway.)

### D4. The setting: `AppSettings.theme`, mirrored for the first paint

- `types/settings.ts`: `export type ThemeChoice = 'system' | 'light' |
  'dark'` and `theme: ThemeChoice` in `AppSettings`, with a doc comment;
  `DEFAULT_SETTINGS.theme = 'system'` (`AppContext.tsx:32-60`). Old rows get
  it from the defaults, as `showVowelling` did. **Not a schema change**: no
  store, index or key path changes; trap 6's ruling (an optional value field
  in rows of an existing store, `docs/plans/selection.md` Q13). `DB_VERSION`
  stays 14; `STORES` and check D's record are untouched.
- **Mirror**: `localStorage['shamela-reader.theme']` holds the *choice*
  (`system|light|dark`), written by `ThemeSync` whenever `settings.theme`
  differs from it — after a change in Settings, after a work-backup import
  (`reload()`), after a whole-tablet restore. IndexedDB stays the source of
  truth; the mirror only exists because IndexedDB cannot be read
  synchronously. It is not a secret (CLAUDE.md's localStorage rule is about
  API keys), and the whole-tablet transfer carries it with every other
  `shamela-reader.*` entry, consistent with the settings row it carries.
- **`src/app/theme.ts`** (new): `THEME_KEY`, `resolveTheme(choice,
  systemDark, onShareRoute)` (pure), `applyTheme(resolved, choice)` (sets
  `data-theme` and the `theme-color` metas, D5), and `ThemeSync`, a component
  rendered first inside `AppProvider` in `App.tsx` that reads
  `useApp().settings.theme` and `useRoute()`, listens to
  `matchMedia('(prefers-color-scheme: dark)')` changes, applies, and writes
  the mirror. It renders nothing.
- **Settings**: `DisplaySection.tsx` gains a "Theme" `Field` with a
  `<select>` (System / Light / Dark), same shell as Panel position, and a
  hint: "Follows this device's setting. Right now: dark." / "Always light on
  this device." (Q11 for the wording). No new section, so the Settings list
  in `SettingsScreen.tsx` is unchanged.

**Rejected:** *localStorage only* (no `AppSettings` field) — one source of
truth and per-device, but the only setting outside `AppSettings`, invisible
to the work backup, and Settings would need its own subscribe store. Q5.

### D5. Before the first paint, and the status bar

`index.html` `<head>`, before Vite's injected stylesheet and module script:

```html
<meta name="color-scheme" content="light dark" />
<meta name="theme-color" media="(prefers-color-scheme: light)" content="#fbf9f4" />
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#1c1a17" />
<script>
  // Pre-paint theme (src/app/theme.ts holds the same rules; check C compares
  // the key and the two colours). A shared chapter follows the system only.
  (function () {
    var choice = 'system';
    try { choice = localStorage.getItem('shamela-reader.theme') || 'system'; } catch (e) {}
    if (/^#\/share\//.test(location.hash)) choice = 'system';
    var dark = choice === 'dark' ||
      (choice !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    if (choice !== 'system') {
      var metas = document.querySelectorAll('meta[name="theme-color"]');
      for (var i = 0; i < metas.length; i++) metas[i].setAttribute('content', dark ? '#1c1a17' : '#fbf9f4');
    }
  })();
</script>
```

- The stylesheet is render-blocking, so the attribute is set before any
  paint; U's first-frame assertion (step 5) proves it in Chromium.
- **Status bar**: with System, the two `media` metas give Android the right
  colour with no script. An explicit choice overrides the system, which
  `media` cannot express, so the script (and `applyTheme` later) writes the
  chosen theme's colour into **both** metas; on System it restores each
  meta's own colour. The value is the page colour (`--color-parchment` in
  each theme), as the manifest's is today.
- `color-scheme` meta `light dark` also stops a browser that darkens pages
  on its own (Chrome's auto-dark, a WebView's algorithmic darkening) from
  darkening this one a second time (R4; the tablet confirms).
- The PWA manifest keeps `#fbf9f4` (Not doing; R5, Q9).

### D6. Shared views follow the visitor's system only

`resolveTheme` ignores the choice when the route is `share` — in the
pre-paint script (hash test) and in `ThemeSync` (`useRoute()`). The mirror is
never written from a share. Leaving the share by "← Library" re-resolves
with the stored choice. This also covers the owner opening a shared link on
his own tablet with Dark chosen and the system light: the share is light
(Q6 confirms).

### D7. Check C: `npm run verify:contrast`

`scripts/verify-contrast.mjs`, plain Node, no build, no browser, no
dependency, < 1 s, anywhere. Letter **C** is free (used today: T B L S R V D
U Q P M X, and plans' F H N W).

1. **Reads the tokens** from `src/index.css`: the `@theme` block (light), the
   `:root` tint block, and the `:root[data-theme='dark']` block (dark
   overrides); resolves `var()`, `oklch()`, hex, and `color-mix(in srgb|oklab,
   X p%, transparent)` as X at alpha p.
2. **Contrast pairs** (D8's table is its list): each has a label, the
   component it stands for (file:line), fg, bg (alpha composited over a named
   base), and a floor: **4.5:1 for text**; **3:1 for non-text marks a reader
   needs** (WCAG 1.4.11: the read underline, the skip and read margin bands,
   madhhab markers). A highlight background is judged by **the text on it**
   (ink on skip-tint-over-page ≥ 4.5), not by the highlight against the page.
   Decorative "quiet by design" pairs (README "Reading marks"; the
   translated-range strip, the narrator underline, borders) are reported, not
   gated, each named in the script.
3. **Distinguishability**, CIEDE2000 between composited colours, three groups
   per theme: *text colours in the column* (ink, verse, name, accent, muted)
   ΔE00 ≥ 10; *markers* (four madhhab, skip band, read band, verse, name)
   ΔE00 ≥ 10; *tints on the page* (page, matn, verse, ḥadīth, skip,
   selection, find, flash, four madhhab tints at 14%) ΔE00 ≥ 3 (clearly
   visible side by side; 2.3 is the usual just-noticeable difference), except
   pairs that mean the same thing (matn ↔ ḥadīth tint), which are listed as
   exempt. ΔE00 rather than OKLab distance because OKLab understates the
   difference between near-white tints (verse/ḥadīth in light: 1.4 OKLab×100,
   4.3 ΔE00).
4. **No literal colours outside `index.css`**: scans `src/**/*.{ts,tsx}` for
   palette classes (`(bg|text|border|…)-(white|black|<hue>-<n>)`), arbitrary
   `[#…]`/`[rgb…]` values, hex/`rgb(`/`hsl(` literals and SVG
   `fill`/`stroke` other than `none`/`currentColor`; the two `rgba` shadows
   are the allow list.
5. **index.html agrees**: the two `theme-color` contents equal
   `--color-parchment` light and dark; the pre-paint key equals `THEME_KEY`
   in `app/theme.ts`.
6. **Known shortfalls**: an `ALLOWED` table (pair, theme, today's ratio,
   FOUND_ISSUES number, the owner's ruling). C fails on any shortfall not in
   it, and on a listed one that gets worse.

Prints every pair with both themes' ratios (the PR's contrast table is its
output), then PASS/FAIL. Gating it in the deploy workflow beside `layers`
and `docs:map` is Q4.

### D8. The dark palette, and every measured pair

**Character**: a warm dark grey, not black — page `#1c1a17`, cards
`#25221e`; text an off-white with the parchment's warmth, `#e8e1d4`. Body
text 13.35:1 (light is 15.43:1): inside the 12–15:1 band that keeps
harakāt crisp without the glare and halation of white on black, which on a
dimmed tablet at night smears thin strokes. Pure black was rejected: the
tablet's screen is not known to be OLED, and maximum contrast is the
night-reading failure, not the goal. Verse teal, name indigo and accent brown
keep their hues, lightened until each reads at 7–9:1. Tints are slightly
stronger than in light (verse 12%, ḥadīth 9%) because a 9% tint on a dark
page is weaker to the eye. Selection turns from accent-brown to a cool slate
(`#7f9cc0` at 30%) in dark, because the brown sat 3.2 ΔE00 from the skip
highlight. Q1 asks the character; the values are a starting point for the
tablet, not a ruling.

**Contrast, computed** (light today → dark proposed). "/" means composited.

| # | Pair (where) | Floor | Light | Dark |
| --- | --- | --- | --- | --- |
| 1 | Arabic body: ink / page | 4.5 | 15.43 | 13.35 |
| 2 | Arabic in a matn block: ink / matn | 4.5 | 14.15 | 12.01 |
| 3 | takhrīj, footnotes, ج: muted / page | 4.5 | **4.50** (4.501) | 6.71 |
| 4 | Verse block text: verse / page | 4.5 | 7.39 | 8.80 |
| 5 | Verse inline: ink / verse tint | 4.5 | 13.45 | 10.60 |
| 6 | … hovered: ink / verse tint hover | 4.5 | 12.03 | 9.02 |
| 7 | Ḥadīth inline: ink / ḥadīth tint | 4.5 | 13.84 | 11.34 |
| 8 | Ḥadīth inside a matn: ink / tint over matn | 4.5 | 12.74 | 10.08 |
| 9 | Name: name / page | 4.5 | 9.17 | 8.37 |
| 10 | Name inside a ḥadīth tint | 4.5 | 8.22 | 7.11 |
| 11 | Name inside a verse tint | 4.5 | 7.99 | 6.65 |
| 12 | Name in a matn | 4.5 | 8.40 | 7.53 |
| 13 | Skip highlight: ink / skip 22% | 4.5 | 13.18 | 8.73 |
| 14 | Read underline: accent / page (non-text) | 3 | 5.82 | 8.35 |
| 15 | Skip margin band (non-text) | 3 | **2.14 fails** | 7.72 |
| 16 | Read margin band: accent 70% (non-text) | 3 | 3.10 | 4.74 |
| 17 | Selection: ink / selection | 4.5 | 10.98 | 7.95 |
| 18 | Search hit: ink / find 70% over surface | 4.5 | 13.88 | 5.14 |
| 19 | Jump flash: ink / flash 70% | 4.5 | 14.82 | 9.57 |
| 20 | Card text: ink / surface | 4.5 | 16.23 | 12.18 |
| 21 | Card secondary: muted / surface | 4.5 | 4.74 | 6.12 |
| 22 | Card links, labels: accent / surface | 4.5 | 6.13 | 7.61 |
| 23 | Primary buttons: on-solid / accent | 4.5 | 6.13 | 8.35 |
| 24 | Sources quote: ink / page (quote box) | 4.5 | 15.43 | 13.35 |
| 25 | Sources footnote quote: ink / notice 40% | 4.5 | 16.00 | 11.82 |
| 26 | Sources/Explain notes: notice-ink / surface | 4.5 | 9.09 | 11.44 |
| 27 | Explain section: notice-ink / notice 30% | 4.5 | 8.99 | 11.18 |
| 28 | Card error: danger-ink / danger | 4.5 | 9.21 | 9.83 |
| 29 | Card notice: notice-ink / notice | 4.5 | 8.77 | 10.57 |
| 30 | Sheets, popovers: ink / surface | 4.5 | 16.23 | 12.18 |
| 31 | Verse in a sheet: verse / surface | 4.5 | 7.77 | 8.03 |
| 32 | Ḥadīth sheet diagnostics: neutral-ink / neutral | 4.5 | 7.23 | 7.84 |
| 33 | Rail: ink / surface 95% | 4.5 | 16.19 | 12.24 |
| 34 | Rail label: on-solid / ink | 4.5 | 16.23 | 13.35 |
| 35 | Header secondary: muted / surface 85% | 4.5 | 4.70 | 6.21 |
| 36 | Settings: ink / surface | 4.5 | 16.23 | 12.18 |
| 37 | Settings hints: muted / surface | 4.5 | 4.74 | 6.12 |
| 38 | Settings "free"/"ready" chip: ok-ink / ok-strong | 4.5 | 8.53 | 8.82 |
| 39 | Settings neutral chip: neutral-ink-strong / neutral-strong | 4.5 | 8.40 | 7.77 |
| 40 | Retrieval log failed row: failed-ink / failed | 4.5 | 8.75 | 9.49 |
| 41 | Error line: danger-text / surface | 4.5 | 6.42 | 7.54 |
| 42 | Success line: ok-text / surface | 4.5 | 5.37 | 8.69 |
| 43 | Stale note: notice-ink-mid / surface | 4.5 | 7.13 | 10.09 |
| 44 | URL mismatch: notice-ink-soft / surface | 4.5 | 5.05 | 8.58 |
| 45 | Note card "Skip" badge: skip-ink / skip 25% | 4.5 | 5.27 | 5.94 |
| 46 | ص page number: muted 70% / page (`BlockRow.tsx:101`) | 4.5 | **2.63 fails** | **3.96 fails** |
| 47 | Verse reference: verse 70% at 0.8em (`annotations.ts:177`) | 4.5 | **3.62 fails** | 4.95 |
| 48 | Card-marker count: accent 70% / accent 15% (`BlockRow.tsx:297-302`) | 4.5 | **2.75 fails** | **3.89 fails** |
| 49 | Quoted speech: ink 90% / page (`annotations.ts:178`) | 4.5 | 11.49 | 11.00 |
| 50–53 | Madhhab markers (non-text) / page: Mālikī, Ḥanafī, Ḥanbalī, Shāfiʿī | 3 | 3.30, 4.87, 6.21, 5.79 | 11.54, 9.19, 6.67, 7.71 |

Reported, not gated (quiet by design): translated-range strip accent 40%
1.81 / 2.34; narrator underline ink 45% on the ḥadīth tint 2.69 / 3.52; name
hover underline 2.85 / 3.44; matn edge accent 50% on matn 2.08 / 2.83;
`--color-rule` on page 1.27 / 1.50.

**Distinguishability, computed** (CIEDE2000; the closest pairs per group):

| Group (floor) | Light — closest | Dark — closest |
| --- | --- | --- |
| Column text colours (10) | accent/muted 15.2, verse/muted 25.2, ink/verse 25.9 | accent/muted 15.5, ink/muted 16.7, ink/accent 18.8 |
| Markers: madhhab + marks (10) | Mālikī/skip band 15.0, Mālikī/read band 15.6, skip/read band 16.0, Shāfiʿī/name 19.6, Ḥanafī/verse 20.2 | Ḥanafī/verse 14.8, Mālikī/skip band 15.3, Shāfiʿī/name 15.4, skip/read band 16.2 |
| Tints on the page (3) | matn/ḥadīth 1.9 (exempt: same meaning), page/ḥadīth 3.1, page/matn 3.7, flash/Mālikī 4.0, skip/Mālikī 4.0, verse/ḥadīth 4.3 | matn/ḥadīth 2.3 (exempt), page/matn 3.3, skip/flash 3.4, flash/Mālikī 3.5, verse/Ḥanafī 4.7 |

The madhhab colours are **markers and tints, not text colours**: yellow as
text on parchment must be darkened until it is the accent's brown (a first
try, `#8a6500`, sat 4.9 ΔE OKLab from the accent). As markers, Mālikī is an
olive-yellow `#9c8a00` in light (3.30:1) and a lemon `#e8d44d` in dark —
chosen to sit ≥ 15 ΔE00 from the skip mark, which is already amber. Q3.

**Light shortfalls found** (rows 3, 15, 46, 47, 48): they exist today and
are not this plan's to change silently. Step 3 writes each as a FOUND_ISSUES
entry and lists it in C's `ALLOWED`; Q8 asks whether to fix them (candidate
fixes measured: ص at full `text-muted` 4.50 / 6.71; the verse reference at
full `text-verse` 7.39 / 8.80; the marker count at full `text-accent` 4.73 /
6.24; a separate `--color-skip-band` `#b07f22` in light, 3.38:1, 12.5 ΔE00
from the read band). Rows 46 and 48 fail in **dark** too as proposed, so
without Q8's fix they are allowed in dark as well.

### D9. Layers

`app/theme.ts` imports `app/AppContext`, `app/router` and `types` (type);
`App.tsx` imports `app/theme`; `DisplaySection.tsx` imports `types` (type).
**No new directory edge** (root → app, ui/settings → app and types exist),
so no rule in `docs/refactor/layers.json` is touched. The mirror key lives in
`app/theme.ts`, not `lib/localKeys.ts`: `app` imports only types from `lib`'s
layer today (`L3 -.-> L0` in the layer map), and nothing below `app` needs
the key (the tablet transfer copies all `shamela-reader.*` entries by
prefix). Import *counts* in `docs/ARCHITECTURE.md`'s table change, so step 1
runs `npm run docs:map`. Scripts are not in the graph.

## Steps

| Step | Files | What changes | Checks | Risk |
| --- | --- | --- | --- | --- |
| 1 | `types/settings.ts`, `app/AppContext.tsx`, `app/theme.ts` (new), `App.tsx`, `index.html` | `theme` setting (no UI yet), `ThemeSync`, mirror, pre-paint script setting `data-theme`; no CSS reacts yet | T B L S R U; docs:map | low |
| 1b | `scripts/verify-markup.mjs`, `markup.sha256` (`.html` lines only) | U pins `colorScheme: 'light'`; dark profiles; dark `.html` must equal light; `--compare … --rename <map>` | U; dark PNGs = light PNGs (dump compare) | low |
| 2a–2f | ~53 `ui/**` files, `app/AppContext.tsx`, `index.css`, `docs/plans/dark-mode-class-map.json` | direct colours → tokens, one meaning group per commit; light values identical | T B L S R U (PNG identical to parent, `.html` identical after `--rename`); P once after 2f | medium |
| 3 | `scripts/verify-contrast.mjs` (new), `package.json`, FOUND_ISSUES | check C, light only, baseline; light shortfalls filed and allowed | C, T | low |
| 4 | `index.css`, `index.html`, `app/theme.ts`, `ui/settings/DisplaySection.tsx` | dark values, `color-scheme`, theme-color metas, Theme select, share rule | T B L S R U C; R's theme-switch scenario (Q12) | medium |
| 4b | per Q8 | light shortfall fixes, if the owner wants them | C T U | low |
| 5 | `scripts/verify-markup.mjs`, `markup.sha256` | override captures, first-frame assertion; **container** re-record; list of changed captures; PR screenshots | U (container), C | medium |
| 6 | README, STATUS, CLAUDE.md, RESTRUCTURE §5, ARCHITECTURE (map only), workflow per Q4 | docs | docs:map --check, C, X | none |
| 7 | — | the owner on the tablet | M | — |

Every commit ends with the `torjuman-reviewer` (X); the next does not start
until it is in. The owner's word comes before each step merges.

## Per step

### Step 1 — the mechanism, nothing visible

- `ThemeChoice` and `AppSettings.theme`; `DEFAULT_SETTINGS.theme = 'system'`.
- `src/app/theme.ts` with `THEME_KEY`, `resolveTheme`, `applyTheme`,
  `ThemeSync` (D4). `App.tsx:110` renders `<ThemeSync />` first inside
  `AppProvider`.
- `index.html`: the pre-paint script only (no metas yet: a `color-scheme`
  meta would turn native controls dark on a dark system while the page is
  still light). `data-theme` can now be `dark`, and nothing reads it.
- Callers: none; `settings.theme` is read only by `ThemeSync`.
- **Checks**: T; B (main chunk grows by `theme.ts`, well under 2 KB; the
  inline script is in `index.html`); L (no new edge); `npm run docs:map`
  then `-- --check`; S and R at main's counts; U against the manifest:
  every `.html` line matches; PNGs compared dump-to-dump with the parent on
  the same machine (`VERIFY_OUT=.verify/markup/parent` on 9249be5,
  `--compare`): all identical.
- **Gap**: whether the script runs before the first frame is shown only in
  step 5 (Chromium) and on the tablet (M).

### Step 1b — U learns to see two themes

- Each `newContext` gets `colorScheme: 'light'` (Playwright's default, made
  explicit so a later default change cannot move the record).
- Two more profiles, `960x600-dark` and `600x960-dark`, with `colorScheme:
  'dark'` and default settings (System), run for the **plain build** (Q7).
  An in-run assertion: every dark `.html` byte-equals the light one of the
  same capture (the theme must live only in CSS and on `<html>`, which U
  does not capture). The dark `.html` lines go into the manifest (they
  reproduce on any machine); dark PNG lines wait for step 5's container run,
  so until then U reports them "not in the manifest" alongside the 68
  already owed — the step's acceptance names both lists. (Measured at
  68d7612: 70 owed, not 68 — selection P2's `settings--selection-log.png` at
  both sizes, which the STATUS release row already names — plus the 171 dark
  PNGs; the 124 light PNGs that differ are main's set on this PC.)
- `--compare <A> <B> --rename <map.json>`: rewrites each class token in A's
  `.html` through the map before comparing; PNGs stay byte-for-byte. Used by
  step 2.
- **Checks**: U; a dump-compare of `960x600/` against `960x600-dark/` (and
  600) — every PNG identical, since no dark CSS exists yet. That equality is
  the baseline the dark captures depart from in step 4.

### Steps 2a–2f — direct colours to tokens, light unchanged

One meaning group per commit (Appendix A's groups), each adding its tokens to
`@theme` with today's exact values and renaming the classes (Appendix B).
The class map grows in `docs/plans/dark-mode-class-map.json`, one entry per
rename, the record the reviewer and `--rename` both read.

| Commit | Group | Occurrences |
| --- | --- | --- |
| 2a | surfaces, on-solid, scrim (white, black) | 78 |
| 2b | notices, find, flash (amber) | 165 |
| 2c | danger (red), failed (rose) | 69 |
| 2d | ok (emerald) | 37 |
| 2e | neutral (slate) | 23 |
| 2f | the skip colour and skip-ink literals (7 + `index.css:329`), the tint/selection custom properties in `index.css` (D2) | 8 + CSS |

- **Callers**: none outside `src/ui`, `src/app/AppContext.tsx:299`. Two
  scripts name a palette class, and the commit that renames it changes them
  too: U's `div.border-amber-200` locator for the batch proposal
  (`scripts/verify-markup.mjs:1607`) and R's flash test
  `classList.contains('bg-amber-100/70')` (`scripts/verify-reader-scroll.mjs:632`),
  both in 2b. Grep `scripts/` for each class before each commit.
- **The manifest**: each commit rewrites the `.html` lines of
  `docs/refactor/phase2/markup.sha256` whose classes it renamed, to the
  run's hashes (an `.html` line reproduces on any machine); no PNG line is
  touched. Otherwise U would report every renamed capture at every later
  step, hiding an accidental change among them, and step 5's container
  procedure (FOUND_ISSUES 104) stops if any `.html` line differs. Found by
  the review of 2a.
- **As built**: 2a was checked on its own. After the owner's "continue all
  the following steps", 2b–2e were typechecked per commit and checked once
  as a range at e23ab9a (U against 59861eb's dump through `--rename`: SAME,
  732/732; S; R; B; L), their `.html` manifest lines rewritten together in
  99e8c4a and reviewed as one range. So U at 0758026–355e104 reports their
  renamed captures against the manifest; bisect with `--compare` instead.
- **The class map's keys** are utilities, except `path|class`
  (`src/ui/reader/BlockRow.tsx|bg-amber-100` → `bg-flash`): a rename that
  applies to one file only, recorded for the reviewer. U's `--rename` never
  matches such a key, so it renames the flash as `bg-notice-strong`, and a
  capture holding the flash would show as a difference, never hide one.
- **Checks per commit**: T; B (JS ± a few hundred bytes from longer class
  names; CSS changes: say by how much); L; S; R; U — `.html` identical to
  the parent's dump after `--rename`, every PNG identical (dump-to-dump,
  same machine). After 2f, P once (`npm run verify:translate`): its record is
  requests and screen text, so it must be identical.
- **Gap**: two conflicting utilities on one element are ordered by Tailwind
  in the stylesheet; a rename can flip which wins (R2). The PNG compare
  catches it.

### Step 3 — check C, on the light palette

- `scripts/verify-contrast.mjs` and `"verify:contrast"` in `package.json`.
  Built on step 2's code, light only (no dark block yet), so its first run is
  the baseline of today's palette (RESTRUCTURE rule 7's spirit: a check
  before the step it guards — here, step 4).
- The five light shortfalls (rows 3 at the edge but passing; 15, 46, 47, 48
  failing) become FOUND_ISSUES entries at the next free numbers, each with
  its ratio, and C's `ALLOWED` names them.
- **As built** (d5755c3 and its review notes): four entries, 195–198, for
  the failing rows 15, 46, 47 and 48; row 3 (4.501, passing) is recorded in
  196 beside the ص number, which uses the same colour. Pair 45 is measured
  on its real background, skip/25 over skip/[0.06] over the page (the note
  card has no surface): 4.90 in light, not D8's 5.27 (5.06 on an active
  card, 45a). C also measures 18p (a search hit in the page) and the error
  and success notes D8 left out (54–56). The tints group's page/ḥadīth
  distance is 3.0 by C's unrounded arithmetic, at its floor (D8: 3.1).
- Its source scan must already pass: step 2 removed every literal.
- **Checks**: C (PASS with the listed allowances); T (unaffected); the
  reviewer reads C's pair list against D8.

### Step 4 — dark

- `index.css`: `:root { color-scheme: light }` and the
  `:root[data-theme='dark']` block, every token of Appendix C, including the
  tint/selection properties and the reserved madhhab tokens.
- `index.html`: the `color-scheme` meta and the two `theme-color` metas;
  the script's meta lines.
- `app/theme.ts`: `applyTheme` writes the metas (D5).
- `DisplaySection.tsx`: the Theme select and hint.
- **Checks**: T B L; C passes in both themes (dark has no allowance except
  rows 46 and 48 if Q8 says leave them); S and R (R gains, if Q12 says yes,
  one scenario: scrolled to a block, switch Light → Dark → Light, the top
  block and `scrollY` unchanged); U: `.html` changes only in the captures
  showing the Display section (`settings--display`, `settings-tab-reading`,
  `settings-proxy-tab-reading`, and `settings-tab-reading--bar` only if it
  shows the section; both sizes, and their dark twins); light PNGs: the same captures and no others
  (dump-to-dump on this machine); dark PNGs: now differ from light — every
  one, as expected.
- **Gap**: what Android's status bar and DuckDuckGo do (M).

- **As built** (7b4588f, 74f83c0 and the review notes after them):
  - **U's .html**: changed in settings--display and settings-tab-reading,
    light and dark, and settings-proxy-tab-reading, light, at both sizes —
    ten lines, rewritten in the manifest. Every dark `.html` equals its light
    twin with one text let through, the Theme hint's "Right now: dark."
    (`asLightTwin` in verify-markup.mjs; Q11 asked for the hint).
  - **U's light PNGs, dump to dump on the owner's PC against step 2f's**:
    settings--display and settings-proxy-tab-reading, by design (the Theme
    field), and three more, at both sizes, that the plan did not foresee:
    settings--qur-an-translation, settings--hadith-source and
    settings--verse-and-hadith-detection, the three sections below Display,
    which now sit lower. Measured: 2 to 98 pixels each, at most 15/255 in a
    channel, all at text edges (anti-aliasing at a new vertical offset).
    Step 5's expected list takes all five, both sizes. settings-tab-reading
    shows the section too but its PNG did not change: U's screenshots are the
    viewport only, and the field lies outside that capture's view.
  - **Dark PNGs**: all 171 differ from their light twins, as expected.
  - **C**: passes in both themes. ALLOWED still holds light 15, 46, 47, 48
    and dark 46 (3.96) and 48 (3.89), D8's measured figures; all six go in
    4b. The dark block repeats the tints because its strengths differ; a
    browser without `color-mix()` gets the light colour at those strengths
    (the build's static fallback), not a dark tint.
  - **Review notes fixed**: the pre-paint script reads an unknown mirror
    value as System, and tests the hash with parseHash's own share pattern
    (a malformed share link is drawn in the chosen theme); C checks that
    the script writes each meta's colour in its own theme's place.
  - **For step 7 (R4)**: `:root { color-scheme: light }` narrows the meta's
    "light dark" while light is drawn. With Theme: Light on a dark device, a
    browser that darkens pages itself may then darken this one; only the
    tablet can show whether DuckDuckGo does.
  - **Not a problem yet**: Tailwind emits an `@theme` variable only when a
    utility uses it, so the light `--color-madhhab-*` tokens are absent
    from the built CSS until the madhhab feature uses them (the dark block,
    plain CSS, emits all four). C reads the source and is unaffected.

### Step 4b — light fixes (only if Q8 says so)

One commit per fix, each a single class or token change, its light PNGs
listed; C's `ALLOWED` row removed and its FOUND_ISSUES entry closed.

- **As built**: 7a0a912 (196, ص in full `text-muted`), 55bf541 (197, the
  verse reference in full `text-verse`), 1cb2636 (198, the marker count in
  full `text-accent`; its `hover:text-accent`, now the base class, went with
  it), c99f937 (195, `--color-skip-band`: `#b07f22` light, `#d9a441`
  dark), then 7021f34 (C compares the share pattern with parseHash's) and
  the manifest's .html lines. C: `ALLOWED` is empty; pairs 15, 46, 47, 48
  measure 3.38/7.72, 4.50/6.71, 7.39/8.80, 4.73/6.24 (light/dark). The
  marker group's closest light pair is now Mālikī/skip band, 10.9 ΔE00
  against the floor of 10.
  - **U, dump to dump against step 4's on the owner's PC**: the .html of
    reader-page, reader-page-cards, reader-quick-tab, reader-reading-mode
    and reader-reading-mode-vowelled changed, light and dark, both sizes
    (20 lines), each only by ص's class (196) and, in reader-page-cards, the
    marker's (198). Light PNGs changed only at 960×600, for those five and
    reader-toc (whose screenshot shows the page behind it), all in one
    region, the ص number: at 600×960 the page numbers are `hidden sm:block`
    and not drawn. **197, 198 and 195 change no PNG**: U's synthetic book
    has no verse reference and no skip band in view, and its card markers
    are all single dots, which take no text colour. Those three are shown by
    C's measurements and by the built CSS (`.bg-skip-band` and both
    `--color-skip-band` values present), and are for the tablet to see.
  - S 171/171, R 117/117.
  - **From the review**: the count's hovered state (its pill on the
    button's hover tint) is 3.92 light, 4.63 dark; C reports it as q6, with
    no floor, and FOUND_ISSUES 199 leaves it to the owner (it predates 4b).
    **For the madhhab feature**: Q3 chose Mālikī at ≥ 15 ΔE00 from the skip
    mark; the light skip band is now 10.9 from it (above C's floor of 10,
    and the skip colour itself is still 15.0). That feature's plan should
    measure Mālikī beside the band before drawing them together.

### Step 5 — U in both themes, recorded in the container

- Override captures (plain build, both sizes): `theme-dark-chosen`
  (light system, Dark chosen: `reader-page`), `theme-light-chosen` (dark
  system, Light chosen: `reader-page`), `share-error-dark-system`
  (`#/share/x/y` with Light chosen on a dark system: stays dark, D6),
  `settings--display` in each theme. Settings are seeded in IndexedDB as U
  does today, and the mirror through `context.addInitScript`, as the real app
  holds both.
- **First-frame assertion** in each override and dark capture: an init
  script records `getComputedStyle(document.body).backgroundColor` on the
  first `requestAnimationFrame`; it must equal the resolved theme's page
  colour (no flash). An assertion, not a capture.
- **The container re-record.** PNG lines are written only in the Linux
  container (item 98; FOUND_ISSUES 104's answer). Order (Q13): the release
  re-record STATUS owes lands on main first, by FOUND_ISSUES 104's steps;
  main is merged into this branch; then, in a cloud session, the same
  procedure with this change's expected list: `expected.txt` = every
  `*-dark/*.png` (new), the override captures (new), and the light PNGs step
  4 (and 4b) named. Steps 0–2 of that procedure must print nothing outside
  that list; `--write-manifest`; a second run PASS. If the release re-record
  has not happened, the branch does it in a separate first commit by the
  104 procedure, so the two lists stay apart.
- **The PR lists** every capture whose line changed or was added, by
  profile, from `git diff -U0` of the manifest.
- **Screenshots for the PR**: from U's dumps (synthetic books, trap 3):
  `reader-page`, `reader-page-cards`, `reader-quran`, `reader-hadith`,
  `reader-rail`, `reader-sources`, `settings-tab-reading` at 960×600 and
  600×960, light and dark.
- **Checks**: U PASS in the container; C; T.
- **As built** (on the owner's PC; the container part is still owed):
  - **Captures**: five new ones in each of the four plain profiles, light
    and dark alike so the twin rule holds: `theme-dark-chosen`,
    `theme-light-chosen`, `share-error-light-chosen` (the plan's
    `share-error-dark-system`, renamed because it is taken in light
    profiles too, where it is light) and `theme-dark-chosen--display`,
    `theme-light-chosen--display` (for "settings--display in each theme":
    the plain `settings--display` was already captured in both). 20 .html
    lines added to the manifest; every other .html line still matches.
  - **Chosen against system**: the run asserts byte for byte that Dark
    chosen in a light profile draws the dark profile's `reader-page`, Light
    chosen in a dark one the light profile's, and that the share draws each
    profile's own `share-error`. All eight hold.
  - **The first frame**: headless Chromium on this PC paints only for a
    screenshot (measured: no `requestAnimationFrame` callback and no paint
    timing entry), so the plan's rAF assertion could not see anything. U
    instead logs `<html data-theme>` from an init script when `<body>` is
    inserted and every value after it, and requires the resolved theme at
    `<body>`, no other value since, and that theme's page colour at the end:
    nothing paints before `<body>`, and the colours follow the attribute.
    186 loads checked, each in its theme. Probed: with the script's
    `setAttribute` taken out, U fails at its first page ("data-theme null
    at <body>, then [light]").
  - **What its first run found**: U wrote the mirror before the first boot's
    ThemeSync put "system" back over it, so the reload drew light under
    Dark. A test artefact: the app writes both together, and a restore or
    transfer, which writes the settings row alone, calls `reload()` in the
    same page. U now writes the mirror just before the reload.
  - **The container**: main has not had the release re-record yet (STATUS),
    so Q13's order holds: that first, on main, then main merged here and
    this branch's re-record by FOUND_ISSUES 104's procedure in a cloud
    session, with `expected.txt` taken from this plan:
    `grep -E '^(600x960|960x600)/[^ ]+.png

- README: a **"Dark mode"** design section — the mechanism and why not
  `dark:` classes, the mirror and why, the share rule, the palette's
  character and the measured table's summary, check C, what the manifest
  cannot do. "Reading marks → The rendering problem" names the tokens
  instead of colour words.
- `docs/STATUS.md`: a row "Dark mode (System / Light / Dark)" moving through
  In progress → Merged; the release row notes this change's U lines.
- `CLAUDE.md` (the owner's file; proposed in the PR, Q14): Commands gains
  `npm run verify:contrast`; Style gains "every colour is a token in
  `src/index.css` with a light and a dark value; no palette class or literal
  in components (check C)"; U's row says it runs two themes and its time.
- `docs/refactor/RESTRUCTURE.md` §5: row **C**; U's row (dark profiles).
- `docs/ARCHITECTURE.md`: no drawn flow changes (boot is not a drawn flow);
  `npm run docs:map` and `-- --check`.
- `.github/workflows/deploy.yml`: `npm run verify:contrast` beside the layer
  and map checks (`:79`, `:87`) if Q4 says gate it.
- **Checks**: docs:map `--check`; C; X.

### Step 7 — the tablet (owner only)

`npm run stage`, then in **DuckDuckGo** and **Chrome**, at 960×600 and
600×960:

1. With Android in light, then dark: open the app cold (from the home-screen
   icon and from a tab). Any white or dark flash before the page? The
   status/toolbar colour?
2. Settings → Reading → Display → Theme: Light on a dark system and Dark on a
   light system; reload; close and reopen.
3. At night, a long page of vocalised Arabic at your usual size: harakāt
   legible, the page not glaring; verses, ḥadīth, names, skip and read marks,
   a selection with its handles, a search hit, the jump flash.
4. Cards, Sources, Explain, a verse sheet, a ḥadīth sheet, the rail, a
   popover, Settings.
5. In daylight, the same pages in light: unchanged from today.
6. A shared link with Dark chosen: follows the system.
7. In DuckDuckGo with its own theme set the other way from Android: which
   does System follow? (R4.)

## Checks

| When | Here (this container or the PC) | Owner only |
| --- | --- | --- |
| Step 1 | T, B, L, docs:map, S, R, U (`.html` vs manifest; PNG dump-compare) | — |
| Step 1b | U; dark = light dump compare | — |
| Steps 2a–2f | T, B, L, S, R, U (PNG dump-compare, `.html` via `--rename`); P after 2f | — |
| Step 3 | C, T | rule on Q8 |
| Step 4 | T, B, L, S, R (+1 scenario if Q12), U (as described), C | — |
| Step 5 | U in the container (`--write-manifest`, then PASS), C | starts the cloud session if this one is not in the container |
| Step 6 | docs:map `--check`, C, X | — |
| Step 7 | — | M: staged build on the tablet, DuckDuckGo and Chrome, day and night |

D (storage), Q (requests) and V are not affected: no storage code, provider
call or domain module changes (the `settings` row gains a value field the app
writes, which D's seeded rows do not include). V is not required for this
change; run it at release as usual. X (the reviewer) on every commit.

**U's time**: about 2 min today for 386 files; dark profiles for the plain
build add about 170 captures (~+1.5–2 min, about 4 min in all). Q7.

## Risks

- **R1. Light changes when it must not (steps 1–2).** Caught by U's PNG
  dump-compare against the parent on the same machine, every commit, and the
  `--rename` `.html` compare.
- **R2. A rename flips which of two conflicting utilities wins** (Tailwind
  orders utilities in the stylesheet, and the new names sort differently).
  Caught by the same PNG compare; fixed by removing the losing class (a
  behaviour-neutral cleanup, said in the commit).
- **R3. A layout change slips in with a colour change (trap 7).** Only
  colour properties change; any `border-*` width, margin or padding in a
  diff is a review failure. R and S each step; R's theme-switch scenario
  (Q12) proves a switch moves nothing.
- **R4. A browser darkens the page itself.** Chrome's auto-dark and Android
  WebView's algorithmic darkening skip pages that declare dark support; the
  `color-scheme` meta and property declare it. DuckDuckGo's WebView may
  report `prefers-color-scheme` from DuckDuckGo's own theme rather than
  Android's. Neither can be shown here: tablet item 7.
- **R5. The splash screen and the installed app's bar.** Android draws the
  installed app's splash from the manifest's single `background_color`; a
  dark-system owner sees a light splash for a moment before a dark page.
  Whether the installed app's status bar follows the meta rather than the
  manifest is Android's to show. Tablet items 1 and Q9.
- **R6. Old engines without `color-mix()`** get Tailwind's literal fallback,
  which is the light value, for every `/NN` opacity class. Chrome and
  Android WebView have had `color-mix()` since 111; the tablet is far past
  it. Noted in the README, not handled.
- **R7. Mirror and settings disagree** (localStorage cleared, or a restore).
  One first paint in the wrong theme, corrected when settings load (in the
  same second); `ThemeSync` rewrites the mirror. Not checkable except by
  hand; low cost.
- **R8. The pre-paint script and `app/theme.ts` drift** (two copies of the
  key, the share test and two colours). C compares the key and the colours;
  the share test is one regex mirrored from `router.ts:99`, named in both
  comments; U's `share-error-dark-system` capture fails if they disagree.
- **R9. The U record mixes this change's PNGs with the owed re-record.**
  Avoided by ordering (Q13); if not possible, two commits with two
  expected lists.
- **R10. Public repository.** Screenshots come from U's synthetic books;
  the class map and C hold no book text.
- **R11. The palette is wrong at night** although every number passes. Only
  the tablet shows; tokens make a value change a one-line commit and C
  re-measures it.

## Questions

**Q1. The dark palette's character.** Recommended: warm dark grey — page
`#1c1a17`, cards `#25221e`, text `#e8e1d4` (13.35:1 body, 12.18:1 on cards),
not pure black. Alternatives: neutral grey (`#1e1f21` / `#e4e4e2`), or
darker (`#121110`, ~15.5:1) for a dimmer room. Say which, or "try it on the
tablet first".

**Q2. Should the reader page differ from the chrome** (a sepia or "night
reading" page inside a dark app)? Recommended: no, out of scope; the tokens
make it a later, separate theme if the tablet shows a need.

**Q3. The madhhab colours.** They are not in the code (STATUS Ideas row:
Mālikī yellow, Ḥanafī green, Ḥanbalī red, Shāfiʿī blue). Recommended:
reserve four tokens now as **markers and tints, not text colours** —
light `#9c8a00` / `#2e7d32` / `#b3261e` / `#1f5fbf`, dark `#e8d44d` /
`#7ccf84` / `#f08079` / `#86aef0` — measured in C (≥ 3:1 on the page, ≥ 10
ΔE00 from one another and from the skip and read marks, verse and name).
Mālikī is olive-yellow in light because the skip mark is already amber.
Alternative: leave them out until the madhhab feature is planned.

**Q4. Gate check C in the deploy workflow?** Recommended: yes, beside
`layers --check` and `docs:map --check` — no browser, under a second, and it
is what keeps "no colour in a component" true after this PR.

**Q5. Where the theme choice lives.** Recommended: `AppSettings.theme`
(IndexedDB; travels in the work backup and the tablet transfer) plus the
`shamela-reader.theme` localStorage mirror for the first paint. Alternative:
localStorage only, per device, not in the work backup.

**Q6. A toggle in the shared view?** Recommended: none; a share follows only
the visitor's system, including on your own tablet with Dark chosen.

**Q7. U's dark captures.** Recommended: every capture of the plain build in
dark (+~170 captures, U from ~2 to ~4 min). Alternative: the reader
captures, `library`, `onboarding`, `share-error` and one per Settings tab
(~+60, ~3 min).

**Q8. Today's light shortfalls.** Ratio of the ص page number 2.63 (dark
3.96), the verse reference 3.62, the card-marker count 2.75 (dark 3.89), the
skip margin band 2.14 (non-text); body `muted` sits at 4.501. Recommended:
file them in step 3, and fix ص, the verse reference and the marker count in
step 4b (one class each: full `text-muted`, `text-verse`, `text-accent` —
4.50 / 7.39 / 4.73 in light), and give the skip band its own light token
`#b07f22` (3.38:1). Each is a small, visible change in light, listed in the
PR. Alternative: keep them as they are and allowed in C, as "quiet by
design".

**Q9. The manifest's colours** (splash, installed-app bar). Recommended:
leave `#fbf9f4`; see what the tablet does in step 7, then decide.

**Q10. Merge near-duplicate shades** (red-700/800/900, the three amber
texts, two slate borders) **and add a `--color-shadow`**? Recommended: not
in this change — step 2 must keep light identical; a follow-up if wanted.

**Q11. The Theme field's words.** Recommended: label "Theme"; options
"System", "Light", "Dark"; hint "Follows this device's setting. Right now:
dark." / "Always dark on this device." Say if you want other words.

**Q12. Add R's theme-switch scenario** (scrolled mid-book, Light → Dark →
Light, nothing moves)? Recommended: yes, in step 4; R becomes 117 (116 at
9249be5, measured in step 1; 56 was RESTRUCTURE's old count) and the count
is recorded.

**Q13. Order with the owed U re-record.** Recommended: the release
re-record (FOUND_ISSUES 104) is done on main first, from a cloud session, and
merged before step 5, so this PR's list of changed captures is only dark
mode's. If you prefer one cloud session for both, it does the 104 re-record
as a separate first commit with its own list.

**Q14. CLAUDE.md's Style rule and Commands row** (step 6) — may the PR
propose them? Recommended: yes; they are yours to accept in review.

## Owner's answers

Given 2026-12-03 in the planning session: "Approve as recommended". Each
question takes its recommended answer:

1. Q1: warm dark grey — page `#1c1a17`, cards `#25221e`, text `#e8e1d4`; the
   values are a starting point the tablet check (step 7) may move.
2. Q2: no separate sepia or night page; out of scope.
3. Q3: reserve the four madhhab tokens now as markers and tints (not text),
   with the values in Q3, measured in check C.
4. Q4: yes, gate check C in the deploy workflow beside `layers --check` and
   `docs:map --check` (step 6).
5. Q5: `AppSettings.theme` plus the `shamela-reader.theme` localStorage
   mirror for the first paint.
6. Q6: no toggle in a shared view; it follows the visitor's system.
7. Q7: every plain-build capture in dark (U to about 4 min).
8. Q8: file the light shortfalls in step 3; fix ص, the verse reference and
   the marker count with one class each, and give the skip band its own
   light token `#b07f22`, in step 4b.
9. Q9: leave the manifest's colours; decide after the tablet.
10. Q10: no merging of shades and no shadow token in this change.
11. Q11: "Theme" with System / Light / Dark and the hint as proposed.
12. Q12: yes, R gains the theme-switch scenario in step 4 (R becomes 117:
    116 at 9249be5, measured in step 1).
13. Q13: the owed release re-record (FOUND_ISSUES 104) lands on main first;
    if not, it is a separate first commit with its own list.
14. Q14: yes, the PR may propose the CLAUDE.md Style rule and Commands row.

## Appendix A — direct colours by meaning (at 9249be5)

Paths under `src/`. Counts are occurrences of the literal (a `hover:` form
counts once).

**A1. Surfaces — `bg-white` (54), `/80` (4), `/70` (4), `/95`, `/85`; 64.**
`ui/kit/index.tsx:32, 35, 61, 85(/80), 114`; `ui/kit/SettingsSection.tsx:64,
81`; `ui/LibraryBookCard.tsx:55`; `ui/LibraryBookMenu.tsx:64, 105`;
`ui/ImportScreen.tsx:148, 252, 445, 455`; `ui/OnboardingScreen.tsx:56`;
`ui/ReceiveTransferScreen.tsx:202, 257, 273, 311, 335, 344`;
`ui/share/ShareScreen.tsx:159`; `ui/UpdateBar.tsx:41`;
`ui/settings/SettingsScreen.tsx:248(/80)`;
`ui/settings/HadithJsonResources.tsx:327, 396`;
`ui/settings/QulResources.tsx:244`; `ui/reader/AnchoredPanel.tsx:284, 315,
316`; `ui/reader/CardPanel.tsx:363(/70), 373, 385, 416, 444(/80)`;
`ui/reader/ExplanationCardView.tsx:57, 78`;
`ui/reader/SourcesCardView.tsx:62, 83`;
`ui/reader/TranslationCardView.tsx:144, 277(/70 + hover), 610(/70 + hover),
622(/70), 664, 986, 992, 1073, 1089, 1129, 1274`;
`ui/reader/MarginMenu.tsx:69`; `ui/reader/QuickList.tsx:70`;
`ui/reader/QuickTranslationView.tsx:45(/80)`; `ui/reader/QuranSheet.tsx:185`;
`ui/reader/ReaderHeader.tsx:68(/85), 166`; `ui/reader/ReaderScreen.tsx:1053,
1126`; `ui/reader/SearchPanel.tsx:70`; `ui/reader/SelectionRail.tsx:111(/95)`;
`ui/reader/ShareChapter.tsx:275`; `ui/reader/TocDrawer.tsx:106`.

**A2. Text and lines on a solid fill — `text-white` (10), `border-white/40`,
`border-t-white`; 12.** `ui/kit/index.tsx:33, 62`;
`ui/OnboardingScreen.tsx:74, 95`; `ui/reader/CardPanel.tsx:373, 385`;
`ui/reader/ReaderHeader.tsx:166`; `ui/reader/SelectionRail.tsx:265, 290
(the label on ink), 388 (spinner)`; `ui/reader/SourcesCardView.tsx:251`.

**A3. Scrim — `bg-black/10`, `/20`; 2.** `ui/reader/AnchoredPanel.tsx:304`;
`ui/reader/TocDrawer.tsx:102`.

**A4. Notices — amber 50/100/200/300 and 700/800/900; 162.**
`ui/CatalogScreen.tsx:104, 112, 115, 116`; `ui/ImportScreen.tsx:176, 180,
181, 183, 331, 361, 481, 493, 499, 500`; `ui/OnboardingScreen.tsx:139`;
`ui/reader/BatchTranslateBar.tsx:34`; `ui/reader/BiographySheet.tsx:269`;
`ui/reader/CompileTab.tsx:132`; `ui/reader/DictionarySheet.tsx:102, 169`;
`ui/reader/ExplanationCardView.tsx:136, 225, 231, 253, 307, 324`;
`ui/reader/HadithSheet.tsx:339, 382`; `ui/reader/QuickList.tsx:86, 122`;
`ui/reader/QuickTranslationView.tsx:89, 97`; `ui/reader/ReaderScreen.tsx:828,
835, 842, 846, 853, 855, 862, 874, 878` (the bars under the header);
`ui/reader/ShareChapter.tsx:364`; `ui/reader/sourceRefView.tsx:37`;
`ui/reader/SourcesCardView.tsx:158, 302, 315, 351, 352`;
`ui/reader/TranslationCardView.tsx:251, 265, 346, 485(800), 564, 1329`;
`ui/settings/BackupSection.tsx:226`; `ui/settings/DeviceTransfer.tsx:203`;
`ui/settings/EntitySection.tsx:95`; `ui/settings/GlossaryTable.tsx:171`;
`ui/settings/HadithJsonResources.tsx:362(800), 374`;
`ui/settings/HadithSourceSection.tsx:100`; `ui/settings/KeysSection.tsx:26,
133, 141`; `ui/settings/OfflineCapabilities.tsx:99`;
`ui/settings/OfflineTranslation.tsx:309(700)`;
`ui/settings/PublishedShares.tsx:146, 151`; `ui/settings/QulResources.tsx:186`;
`ui/settings/QuranSection.tsx:76`; `ui/settings/TranslationSection.tsx:86`.

**A5. Highlights in the text — amber; 3.** Search hit `bg-amber-200/70`:
`ui/reader/BlockText.tsx:49`, `ui/reader/SearchPanel.tsx:145`. Jump flash
`bg-amber-100/70`: `ui/reader/BlockRow.tsx:131`.

**A6. Danger — red 50/100/200/700/800/900; 63.** `app/AppContext.tsx:299`;
`ui/CatalogScreen.tsx:98, 315, 329`; `ui/ImportScreen.tsx:167`;
`ui/kit/index.tsx:35`; `ui/LibraryScreen.tsx:290`;
`ui/OnboardingScreen.tsx:133`; `ui/ReceiveTransferScreen.tsx:250, 345`;
`ui/reader/CompileTab.tsx:165`; `ui/reader/ExplanationCardView.tsx:107, 285`;
`ui/reader/NoteCardView.tsx:118`; `ui/reader/ShareChapter.tsx:297`;
`ui/reader/SourcesCardView.tsx:104, 197, 376`;
`ui/reader/TranslationCardView.tsx:405, 565`;
`ui/settings/GlossaryTable.tsx:254`; `ui/settings/HadithJsonResources.tsx:309`;
`ui/settings/KeysSection.tsx:125`; `ui/settings/OfflineCapabilities.tsx:98`;
`ui/settings/OfflineTranslation.tsx:271`; `ui/settings/QulResources.tsx:220`;
`ui/settings/QuranSection.tsx:53`; `ui/settings/ReferenceWorks.tsx:83`.

**A7. Failed — rose 50/200/900; 6.** `ui/settings/BuildSection.tsx:169`;
`ui/settings/RetrievalSection.tsx:41`.

**A8. Success and "free" — emerald 50/100/200/300/700/800/900; 37.**
`ui/CatalogScreen.tsx:268, 317`; `ui/OnboardingScreen.tsx:61`;
`ui/reader/CardPanel.tsx:464`; `ui/reader/QuickList.tsx:129`;
`ui/reader/ReaderScreen.tsx:1118, 1126`; `ui/reader/TranslationCardView.tsx:429,
455, 522`; `ui/settings/HadithSourceSection.tsx:84`;
`ui/settings/KeysSection.tsx:86, 120`; `ui/settings/OfflineCapabilities.tsx:79,
96`; `ui/settings/RetrievalSection.tsx:38`;
`ui/settings/TranslationSection.tsx:76`.

**A9. Neutral — slate 50/100/200/300/400/600/700; 23.**
`ui/OnboardingScreen.tsx:153, 155`; `ui/reader/HadithSheet.tsx:239, 240, 252,
258` (dorar diagnostics); `ui/reader/TranslationCardView.tsx:427, 453, 465`;
`ui/settings/HadithSourceSection.tsx:85`; `ui/settings/OfflineCapabilities.tsx:80`;
`ui/settings/RetrievalSection.tsx:39`.

**A10. Reading marks, literals; 8.** Skip `#d9a441`: `index.css:329`;
`ui/reader/BlockRow.tsx:259` (band); `ui/reader/MarginMenu.tsx:79`;
`ui/reader/NoteCardView.tsx:31` (border, background), `:42` (badge);
`ui/reader/SelectionRail.tsx:371` (SVG `fill`). Skip ink `#7a5a12`:
`ui/reader/NoteCardView.tsx:42`.

**A11. Shadows, `rgba`; 2 (allowed, D3).** `ui/reader/blockLayout.ts:20`;
`ui/reader/SelectionRail.tsx:111`.

**A12. Config; 2.** `vite.config.ts:220-221` (manifest, unchanged).

**A13. Already token-based, becoming named tints (D2).** `index.css:132`
(selection), `:349, 352` (verse), `:356, 359` (ḥadīth), `:369, 373`
(narrator), `:397` (name hover).

## Appendix B — palette class → token class (step 2)

| Today | Token class | Light value (unchanged) |
| --- | --- | --- |
| `bg-white` (and `/70 /80 /85 /95`) | `bg-surface` (same modifier) | `#fff` |
| `text-white`, `border-white/40`, `border-t-white` | `text-on-solid`, `border-on-solid/40`, `border-t-on-solid` | `#fff` |
| `bg-black/10`, `/20` | `bg-scrim/10`, `/20` | `#000` |
| `bg-amber-50` (`/30 /40`) | `bg-notice` | amber-50 |
| `bg-amber-100`, `hover:bg-amber-100` | `bg-notice-strong` | amber-100 |
| `border-amber-200` (`/70`) | `border-notice-edge` | amber-200 |
| `border-amber-300` | `border-notice-edge-strong` | amber-300 |
| `text-amber-900` | `text-notice-ink` | amber-900 |
| `text-amber-800` | `text-notice-ink-mid` | amber-800 |
| `text-amber-700` | `text-notice-ink-soft` | amber-700 |
| `bg-amber-200/70` | `bg-find/70` | amber-200 |
| `bg-amber-100/70` | `bg-flash/70` | amber-100 |
| `bg-red-50`, `bg-red-100`, `border-red-200` | `bg-danger`, `bg-danger-strong`, `border-danger-edge` | red-50, -100, -200 |
| `text-red-700`, `-800`, `-900` | `text-danger-text`, `text-danger-ink-mid`, `text-danger-ink` | red-700, -800, -900 |
| `bg-rose-50`, `border-rose-200`, `text-rose-900` | `bg-failed`, `border-failed-edge`, `text-failed-ink` | rose-50, -200, -900 |
| `bg-emerald-50`, `-100` | `bg-ok`, `bg-ok-strong` | emerald-50, -100 |
| `border-emerald-200`, `-300` | `border-ok-edge`, `border-ok-edge-strong` | emerald-200, -300 |
| `text-emerald-700`, `-800`, `-900` | `text-ok-text`, `text-ok-ink-mid`, `text-ok-ink` | emerald-700, -800, -900 |
| `bg-slate-50`, `-100`, `-200` | `bg-neutral`, `bg-neutral-mid`, `bg-neutral-strong` | slate-50, -100, -200 |
| `border-slate-200`, `divide-slate-200`, `-300`, `-400` | `border-neutral-edge`, `divide-neutral-edge`, `border-neutral-edge-mid`, `border-neutral-edge-strong` | slate-200, -300, -400 |
| `text-slate-600`, `-700` | `text-neutral-ink`, `text-neutral-ink-strong` | slate-600, -700 |
| `[#d9a441]` (all forms), SVG `fill="#d9a441"` | `skip` (`bg-skip`, `border-skip/50`, `fill-skip` or `className="text-skip" fill="currentColor"`) | `#d9a441` |
| `text-[#7a5a12]` | `text-skip-ink` | `#7a5a12` |

The exact `oklch()` literals are copied from
`node_modules/tailwindcss/theme.css` (4.3.3) into `@theme`; check C's source
scan then forbids the palette classes.

## Appendix C — proposed dark values

| Token | Meaning | Light | Dark |
| --- | --- | --- | --- |
| `parchment` | page | `#fbf9f4` | `#1c1a17` |
| `surface` | cards, sheets, popovers, inputs, bars | `#fff` | `#25221e` |
| `ink` | body text | `#23201b` | `#e8e1d4` |
| `muted` | secondary text | `#7a7268` | `#a8a093` |
| `rule` | borders, dividers | `#e5ded1` | `#3d3831` |
| `accent` | links, primary, read mark | `#7c5c2e` | `#d4ae72` |
| `on-solid` | text on accent/ink fills | `#fff` | `#1c1a17` |
| `verse` | Qurʾān | `#1c5c52` | `#7fc6b5` |
| `name` | personal names | `#4d3a75` | `#bcabe8` |
| `matn` | numbered ḥadīth block | `#f4efe3` | `#27231e` |
| `scrim` | behind drawers | `#000` | `#000` |
| `skip` | skip highlight and band | `#d9a441` | `#d9a441` |
| `skip-ink` | "Skip" badge text | `#7a5a12` | `#e9c77f` |
| `find` | search hit (at 70%) | amber-200 | `#8f7124` |
| `flash` | jump flash (at 70%) | amber-100 | `#4b3e18` |
| `notice`, `-strong`, `-edge`, `-edge-strong` | notice fills and borders | amber-50/100/200/300 | `#2f2815`, `#3b3219`, `#5c4b22`, `#6e5a28` |
| `notice-ink`, `-mid`, `-soft` | notice text | amber-900/800/700 | `#f2d99a`, `#ebcb7e`, `#e0ba66` |
| `danger`, `-strong`, `-edge` | error fills, borders | red-50/100/200 | `#36211e`, `#472720`, `#6a3a32` |
| `danger-text`, `-ink-mid`, `-ink` | error text | red-700/800/900 | `#f29d8f`, `#f5b0a4`, `#f8c5bb` |
| `failed`, `-edge`, `-ink` | retrieval failed row | rose-50/200/900 | `#352022`, `#6a3a3e`, `#f6bec7` |
| `ok`, `-strong`, `-edge`, `-edge-strong` | success fills, borders | emerald-50/100/200/300 | `#182c24`, `#1e3b2f`, `#2d5a47`, `#3c7059` |
| `ok-text`, `-ink-mid`, `-ink` | success text | emerald-700/800/900 | `#74d2a8`, `#92ddba`, `#b1e7cd` |
| `neutral`, `-mid`, `-strong` | neutral fills | slate-50/100/200 | `#24262b`, `#2b2e34`, `#34373e` |
| `neutral-edge`, `-mid`, `-strong` | neutral borders | slate-200/300/400 | `#3a3d44`, `#4a4e56`, `#5d626b` |
| `neutral-ink`, `-strong` | neutral text | slate-600/700 | `#b5bbc5`, `#ccd1d9` |
| `madhhab-maliki`, `-hanafi`, `-hanbali`, `-shafii` | reserved (Q3) | `#9c8a00`, `#2e7d32`, `#b3261e`, `#1f5fbf` | `#e8d44d`, `#7ccf84`, `#f08079`, `#86aef0` |
| `--tint-verse` / `-hover` | verse background | verse 9% / 16% | verse 12% / 19% |
| `--tint-hadith` / `-hover` | ḥadīth background | accent 8% / 15% | accent 9% / 16% |
| `--tint-skip` | skip background | skip 22% | skip 22% |
| `--selection` | `::selection` | accent 24% | `#7f9cc0` 30% |

Every text pair in D8 was computed with these values; the border and edge
values (`*-edge*`, `rule`) carry no text and were chosen by eye, not
measured — C reports them, the tablet judges them.
 docs/plans/dark-mode.md`. The
    list holds only the light PNG lines that already exist and that this
    change moves (steps 4 and 4b, measured dump to dump here); every dark
    PNG and the override captures' PNGs have no line yet, so U reports them
    "not in the manifest" and `--write-manifest` adds them. So do five light
    PNGs this change moves that were never recorded (both
    `settings-proxy-tab-reading`, and at 960×600 `reader-quick-tab`,
    `reader-reading-mode` and `reader-reading-mode-vowelled`). Three of the
    eleven below moved here only by anti-aliasing and may not move there.

```
600x960/settings--display.png
600x960/settings--hadith-source.png
600x960/settings--qur-an-translation.png
600x960/settings--verse-and-hadith-detection.png
960x600/reader-page-cards.png
960x600/reader-page.png
960x600/reader-toc.png
960x600/settings--display.png
960x600/settings--hadith-source.png
960x600/settings--qur-an-translation.png
960x600/settings--verse-and-hadith-detection.png
```

### Step 6 — docs

- README: a **"Dark mode"** design section — the mechanism and why not
  `dark:` classes, the mirror and why, the share rule, the palette's
  character and the measured table's summary, check C, what the manifest
  cannot do. "Reading marks → The rendering problem" names the tokens
  instead of colour words.
- `docs/STATUS.md`: a row "Dark mode (System / Light / Dark)" moving through
  In progress → Merged; the release row notes this change's U lines.
- `CLAUDE.md` (the owner's file; proposed in the PR, Q14): Commands gains
  `npm run verify:contrast`; Style gains "every colour is a token in
  `src/index.css` with a light and a dark value; no palette class or literal
  in components (check C)"; U's row says it runs two themes and its time.
- `docs/refactor/RESTRUCTURE.md` §5: row **C**; U's row (dark profiles).
- `docs/ARCHITECTURE.md`: no drawn flow changes (boot is not a drawn flow);
  `npm run docs:map` and `-- --check`.
- `.github/workflows/deploy.yml`: `npm run verify:contrast` beside the layer
  and map checks (`:79`, `:87`) if Q4 says gate it.
- **Checks**: docs:map `--check`; C; X.

### Step 7 — the tablet (owner only)

`npm run stage`, then in **DuckDuckGo** and **Chrome**, at 960×600 and
600×960:

1. With Android in light, then dark: open the app cold (from the home-screen
   icon and from a tab). Any white or dark flash before the page? The
   status/toolbar colour?
2. Settings → Reading → Display → Theme: Light on a dark system and Dark on a
   light system; reload; close and reopen.
3. At night, a long page of vocalised Arabic at your usual size: harakāt
   legible, the page not glaring; verses, ḥadīth, names, skip and read marks,
   a selection with its handles, a search hit, the jump flash.
4. Cards, Sources, Explain, a verse sheet, a ḥadīth sheet, the rail, a
   popover, Settings.
5. In daylight, the same pages in light: unchanged from today.
6. A shared link with Dark chosen: follows the system.
7. In DuckDuckGo with its own theme set the other way from Android: which
   does System follow? (R4.)

## Checks

| When | Here (this container or the PC) | Owner only |
| --- | --- | --- |
| Step 1 | T, B, L, docs:map, S, R, U (`.html` vs manifest; PNG dump-compare) | — |
| Step 1b | U; dark = light dump compare | — |
| Steps 2a–2f | T, B, L, S, R, U (PNG dump-compare, `.html` via `--rename`); P after 2f | — |
| Step 3 | C, T | rule on Q8 |
| Step 4 | T, B, L, S, R (+1 scenario if Q12), U (as described), C | — |
| Step 5 | U in the container (`--write-manifest`, then PASS), C | starts the cloud session if this one is not in the container |
| Step 6 | docs:map `--check`, C, X | — |
| Step 7 | — | M: staged build on the tablet, DuckDuckGo and Chrome, day and night |

D (storage), Q (requests) and V are not affected: no storage code, provider
call or domain module changes (the `settings` row gains a value field the app
writes, which D's seeded rows do not include). V is not required for this
change; run it at release as usual. X (the reviewer) on every commit.

**U's time**: about 2 min today for 386 files; dark profiles for the plain
build add about 170 captures (~+1.5–2 min, about 4 min in all). Q7.

## Risks

- **R1. Light changes when it must not (steps 1–2).** Caught by U's PNG
  dump-compare against the parent on the same machine, every commit, and the
  `--rename` `.html` compare.
- **R2. A rename flips which of two conflicting utilities wins** (Tailwind
  orders utilities in the stylesheet, and the new names sort differently).
  Caught by the same PNG compare; fixed by removing the losing class (a
  behaviour-neutral cleanup, said in the commit).
- **R3. A layout change slips in with a colour change (trap 7).** Only
  colour properties change; any `border-*` width, margin or padding in a
  diff is a review failure. R and S each step; R's theme-switch scenario
  (Q12) proves a switch moves nothing.
- **R4. A browser darkens the page itself.** Chrome's auto-dark and Android
  WebView's algorithmic darkening skip pages that declare dark support; the
  `color-scheme` meta and property declare it. DuckDuckGo's WebView may
  report `prefers-color-scheme` from DuckDuckGo's own theme rather than
  Android's. Neither can be shown here: tablet item 7.
- **R5. The splash screen and the installed app's bar.** Android draws the
  installed app's splash from the manifest's single `background_color`; a
  dark-system owner sees a light splash for a moment before a dark page.
  Whether the installed app's status bar follows the meta rather than the
  manifest is Android's to show. Tablet items 1 and Q9.
- **R6. Old engines without `color-mix()`** get Tailwind's literal fallback,
  which is the light value, for every `/NN` opacity class. Chrome and
  Android WebView have had `color-mix()` since 111; the tablet is far past
  it. Noted in the README, not handled.
- **R7. Mirror and settings disagree** (localStorage cleared, or a restore).
  One first paint in the wrong theme, corrected when settings load (in the
  same second); `ThemeSync` rewrites the mirror. Not checkable except by
  hand; low cost.
- **R8. The pre-paint script and `app/theme.ts` drift** (two copies of the
  key, the share test and two colours). C compares the key and the colours;
  the share test is one regex mirrored from `router.ts:99`, named in both
  comments; U's `share-error-dark-system` capture fails if they disagree.
- **R9. The U record mixes this change's PNGs with the owed re-record.**
  Avoided by ordering (Q13); if not possible, two commits with two
  expected lists.
- **R10. Public repository.** Screenshots come from U's synthetic books;
  the class map and C hold no book text.
- **R11. The palette is wrong at night** although every number passes. Only
  the tablet shows; tokens make a value change a one-line commit and C
  re-measures it.

## Questions

**Q1. The dark palette's character.** Recommended: warm dark grey — page
`#1c1a17`, cards `#25221e`, text `#e8e1d4` (13.35:1 body, 12.18:1 on cards),
not pure black. Alternatives: neutral grey (`#1e1f21` / `#e4e4e2`), or
darker (`#121110`, ~15.5:1) for a dimmer room. Say which, or "try it on the
tablet first".

**Q2. Should the reader page differ from the chrome** (a sepia or "night
reading" page inside a dark app)? Recommended: no, out of scope; the tokens
make it a later, separate theme if the tablet shows a need.

**Q3. The madhhab colours.** They are not in the code (STATUS Ideas row:
Mālikī yellow, Ḥanafī green, Ḥanbalī red, Shāfiʿī blue). Recommended:
reserve four tokens now as **markers and tints, not text colours** —
light `#9c8a00` / `#2e7d32` / `#b3261e` / `#1f5fbf`, dark `#e8d44d` /
`#7ccf84` / `#f08079` / `#86aef0` — measured in C (≥ 3:1 on the page, ≥ 10
ΔE00 from one another and from the skip and read marks, verse and name).
Mālikī is olive-yellow in light because the skip mark is already amber.
Alternative: leave them out until the madhhab feature is planned.

**Q4. Gate check C in the deploy workflow?** Recommended: yes, beside
`layers --check` and `docs:map --check` — no browser, under a second, and it
is what keeps "no colour in a component" true after this PR.

**Q5. Where the theme choice lives.** Recommended: `AppSettings.theme`
(IndexedDB; travels in the work backup and the tablet transfer) plus the
`shamela-reader.theme` localStorage mirror for the first paint. Alternative:
localStorage only, per device, not in the work backup.

**Q6. A toggle in the shared view?** Recommended: none; a share follows only
the visitor's system, including on your own tablet with Dark chosen.

**Q7. U's dark captures.** Recommended: every capture of the plain build in
dark (+~170 captures, U from ~2 to ~4 min). Alternative: the reader
captures, `library`, `onboarding`, `share-error` and one per Settings tab
(~+60, ~3 min).

**Q8. Today's light shortfalls.** Ratio of the ص page number 2.63 (dark
3.96), the verse reference 3.62, the card-marker count 2.75 (dark 3.89), the
skip margin band 2.14 (non-text); body `muted` sits at 4.501. Recommended:
file them in step 3, and fix ص, the verse reference and the marker count in
step 4b (one class each: full `text-muted`, `text-verse`, `text-accent` —
4.50 / 7.39 / 4.73 in light), and give the skip band its own light token
`#b07f22` (3.38:1). Each is a small, visible change in light, listed in the
PR. Alternative: keep them as they are and allowed in C, as "quiet by
design".

**Q9. The manifest's colours** (splash, installed-app bar). Recommended:
leave `#fbf9f4`; see what the tablet does in step 7, then decide.

**Q10. Merge near-duplicate shades** (red-700/800/900, the three amber
texts, two slate borders) **and add a `--color-shadow`**? Recommended: not
in this change — step 2 must keep light identical; a follow-up if wanted.

**Q11. The Theme field's words.** Recommended: label "Theme"; options
"System", "Light", "Dark"; hint "Follows this device's setting. Right now:
dark." / "Always dark on this device." Say if you want other words.

**Q12. Add R's theme-switch scenario** (scrolled mid-book, Light → Dark →
Light, nothing moves)? Recommended: yes, in step 4; R becomes 117 (116 at
9249be5, measured in step 1; 56 was RESTRUCTURE's old count) and the count
is recorded.

**Q13. Order with the owed U re-record.** Recommended: the release
re-record (FOUND_ISSUES 104) is done on main first, from a cloud session, and
merged before step 5, so this PR's list of changed captures is only dark
mode's. If you prefer one cloud session for both, it does the 104 re-record
as a separate first commit with its own list.

**Q14. CLAUDE.md's Style rule and Commands row** (step 6) — may the PR
propose them? Recommended: yes; they are yours to accept in review.

## Owner's answers

Given 2026-12-03 in the planning session: "Approve as recommended". Each
question takes its recommended answer:

1. Q1: warm dark grey — page `#1c1a17`, cards `#25221e`, text `#e8e1d4`; the
   values are a starting point the tablet check (step 7) may move.
2. Q2: no separate sepia or night page; out of scope.
3. Q3: reserve the four madhhab tokens now as markers and tints (not text),
   with the values in Q3, measured in check C.
4. Q4: yes, gate check C in the deploy workflow beside `layers --check` and
   `docs:map --check` (step 6).
5. Q5: `AppSettings.theme` plus the `shamela-reader.theme` localStorage
   mirror for the first paint.
6. Q6: no toggle in a shared view; it follows the visitor's system.
7. Q7: every plain-build capture in dark (U to about 4 min).
8. Q8: file the light shortfalls in step 3; fix ص, the verse reference and
   the marker count with one class each, and give the skip band its own
   light token `#b07f22`, in step 4b.
9. Q9: leave the manifest's colours; decide after the tablet.
10. Q10: no merging of shades and no shadow token in this change.
11. Q11: "Theme" with System / Light / Dark and the hint as proposed.
12. Q12: yes, R gains the theme-switch scenario in step 4 (R becomes 117:
    116 at 9249be5, measured in step 1).
13. Q13: the owed release re-record (FOUND_ISSUES 104) lands on main first;
    if not, it is a separate first commit with its own list.
14. Q14: yes, the PR may propose the CLAUDE.md Style rule and Commands row.

## Appendix A — direct colours by meaning (at 9249be5)

Paths under `src/`. Counts are occurrences of the literal (a `hover:` form
counts once).

**A1. Surfaces — `bg-white` (54), `/80` (4), `/70` (4), `/95`, `/85`; 64.**
`ui/kit/index.tsx:32, 35, 61, 85(/80), 114`; `ui/kit/SettingsSection.tsx:64,
81`; `ui/LibraryBookCard.tsx:55`; `ui/LibraryBookMenu.tsx:64, 105`;
`ui/ImportScreen.tsx:148, 252, 445, 455`; `ui/OnboardingScreen.tsx:56`;
`ui/ReceiveTransferScreen.tsx:202, 257, 273, 311, 335, 344`;
`ui/share/ShareScreen.tsx:159`; `ui/UpdateBar.tsx:41`;
`ui/settings/SettingsScreen.tsx:248(/80)`;
`ui/settings/HadithJsonResources.tsx:327, 396`;
`ui/settings/QulResources.tsx:244`; `ui/reader/AnchoredPanel.tsx:284, 315,
316`; `ui/reader/CardPanel.tsx:363(/70), 373, 385, 416, 444(/80)`;
`ui/reader/ExplanationCardView.tsx:57, 78`;
`ui/reader/SourcesCardView.tsx:62, 83`;
`ui/reader/TranslationCardView.tsx:144, 277(/70 + hover), 610(/70 + hover),
622(/70), 664, 986, 992, 1073, 1089, 1129, 1274`;
`ui/reader/MarginMenu.tsx:69`; `ui/reader/QuickList.tsx:70`;
`ui/reader/QuickTranslationView.tsx:45(/80)`; `ui/reader/QuranSheet.tsx:185`;
`ui/reader/ReaderHeader.tsx:68(/85), 166`; `ui/reader/ReaderScreen.tsx:1053,
1126`; `ui/reader/SearchPanel.tsx:70`; `ui/reader/SelectionRail.tsx:111(/95)`;
`ui/reader/ShareChapter.tsx:275`; `ui/reader/TocDrawer.tsx:106`.

**A2. Text and lines on a solid fill — `text-white` (10), `border-white/40`,
`border-t-white`; 12.** `ui/kit/index.tsx:33, 62`;
`ui/OnboardingScreen.tsx:74, 95`; `ui/reader/CardPanel.tsx:373, 385`;
`ui/reader/ReaderHeader.tsx:166`; `ui/reader/SelectionRail.tsx:265, 290
(the label on ink), 388 (spinner)`; `ui/reader/SourcesCardView.tsx:251`.

**A3. Scrim — `bg-black/10`, `/20`; 2.** `ui/reader/AnchoredPanel.tsx:304`;
`ui/reader/TocDrawer.tsx:102`.

**A4. Notices — amber 50/100/200/300 and 700/800/900; 162.**
`ui/CatalogScreen.tsx:104, 112, 115, 116`; `ui/ImportScreen.tsx:176, 180,
181, 183, 331, 361, 481, 493, 499, 500`; `ui/OnboardingScreen.tsx:139`;
`ui/reader/BatchTranslateBar.tsx:34`; `ui/reader/BiographySheet.tsx:269`;
`ui/reader/CompileTab.tsx:132`; `ui/reader/DictionarySheet.tsx:102, 169`;
`ui/reader/ExplanationCardView.tsx:136, 225, 231, 253, 307, 324`;
`ui/reader/HadithSheet.tsx:339, 382`; `ui/reader/QuickList.tsx:86, 122`;
`ui/reader/QuickTranslationView.tsx:89, 97`; `ui/reader/ReaderScreen.tsx:828,
835, 842, 846, 853, 855, 862, 874, 878` (the bars under the header);
`ui/reader/ShareChapter.tsx:364`; `ui/reader/sourceRefView.tsx:37`;
`ui/reader/SourcesCardView.tsx:158, 302, 315, 351, 352`;
`ui/reader/TranslationCardView.tsx:251, 265, 346, 485(800), 564, 1329`;
`ui/settings/BackupSection.tsx:226`; `ui/settings/DeviceTransfer.tsx:203`;
`ui/settings/EntitySection.tsx:95`; `ui/settings/GlossaryTable.tsx:171`;
`ui/settings/HadithJsonResources.tsx:362(800), 374`;
`ui/settings/HadithSourceSection.tsx:100`; `ui/settings/KeysSection.tsx:26,
133, 141`; `ui/settings/OfflineCapabilities.tsx:99`;
`ui/settings/OfflineTranslation.tsx:309(700)`;
`ui/settings/PublishedShares.tsx:146, 151`; `ui/settings/QulResources.tsx:186`;
`ui/settings/QuranSection.tsx:76`; `ui/settings/TranslationSection.tsx:86`.

**A5. Highlights in the text — amber; 3.** Search hit `bg-amber-200/70`:
`ui/reader/BlockText.tsx:49`, `ui/reader/SearchPanel.tsx:145`. Jump flash
`bg-amber-100/70`: `ui/reader/BlockRow.tsx:131`.

**A6. Danger — red 50/100/200/700/800/900; 63.** `app/AppContext.tsx:299`;
`ui/CatalogScreen.tsx:98, 315, 329`; `ui/ImportScreen.tsx:167`;
`ui/kit/index.tsx:35`; `ui/LibraryScreen.tsx:290`;
`ui/OnboardingScreen.tsx:133`; `ui/ReceiveTransferScreen.tsx:250, 345`;
`ui/reader/CompileTab.tsx:165`; `ui/reader/ExplanationCardView.tsx:107, 285`;
`ui/reader/NoteCardView.tsx:118`; `ui/reader/ShareChapter.tsx:297`;
`ui/reader/SourcesCardView.tsx:104, 197, 376`;
`ui/reader/TranslationCardView.tsx:405, 565`;
`ui/settings/GlossaryTable.tsx:254`; `ui/settings/HadithJsonResources.tsx:309`;
`ui/settings/KeysSection.tsx:125`; `ui/settings/OfflineCapabilities.tsx:98`;
`ui/settings/OfflineTranslation.tsx:271`; `ui/settings/QulResources.tsx:220`;
`ui/settings/QuranSection.tsx:53`; `ui/settings/ReferenceWorks.tsx:83`.

**A7. Failed — rose 50/200/900; 6.** `ui/settings/BuildSection.tsx:169`;
`ui/settings/RetrievalSection.tsx:41`.

**A8. Success and "free" — emerald 50/100/200/300/700/800/900; 37.**
`ui/CatalogScreen.tsx:268, 317`; `ui/OnboardingScreen.tsx:61`;
`ui/reader/CardPanel.tsx:464`; `ui/reader/QuickList.tsx:129`;
`ui/reader/ReaderScreen.tsx:1118, 1126`; `ui/reader/TranslationCardView.tsx:429,
455, 522`; `ui/settings/HadithSourceSection.tsx:84`;
`ui/settings/KeysSection.tsx:86, 120`; `ui/settings/OfflineCapabilities.tsx:79,
96`; `ui/settings/RetrievalSection.tsx:38`;
`ui/settings/TranslationSection.tsx:76`.

**A9. Neutral — slate 50/100/200/300/400/600/700; 23.**
`ui/OnboardingScreen.tsx:153, 155`; `ui/reader/HadithSheet.tsx:239, 240, 252,
258` (dorar diagnostics); `ui/reader/TranslationCardView.tsx:427, 453, 465`;
`ui/settings/HadithSourceSection.tsx:85`; `ui/settings/OfflineCapabilities.tsx:80`;
`ui/settings/RetrievalSection.tsx:39`.

**A10. Reading marks, literals; 8.** Skip `#d9a441`: `index.css:329`;
`ui/reader/BlockRow.tsx:259` (band); `ui/reader/MarginMenu.tsx:79`;
`ui/reader/NoteCardView.tsx:31` (border, background), `:42` (badge);
`ui/reader/SelectionRail.tsx:371` (SVG `fill`). Skip ink `#7a5a12`:
`ui/reader/NoteCardView.tsx:42`.

**A11. Shadows, `rgba`; 2 (allowed, D3).** `ui/reader/blockLayout.ts:20`;
`ui/reader/SelectionRail.tsx:111`.

**A12. Config; 2.** `vite.config.ts:220-221` (manifest, unchanged).

**A13. Already token-based, becoming named tints (D2).** `index.css:132`
(selection), `:349, 352` (verse), `:356, 359` (ḥadīth), `:369, 373`
(narrator), `:397` (name hover).

## Appendix B — palette class → token class (step 2)

| Today | Token class | Light value (unchanged) |
| --- | --- | --- |
| `bg-white` (and `/70 /80 /85 /95`) | `bg-surface` (same modifier) | `#fff` |
| `text-white`, `border-white/40`, `border-t-white` | `text-on-solid`, `border-on-solid/40`, `border-t-on-solid` | `#fff` |
| `bg-black/10`, `/20` | `bg-scrim/10`, `/20` | `#000` |
| `bg-amber-50` (`/30 /40`) | `bg-notice` | amber-50 |
| `bg-amber-100`, `hover:bg-amber-100` | `bg-notice-strong` | amber-100 |
| `border-amber-200` (`/70`) | `border-notice-edge` | amber-200 |
| `border-amber-300` | `border-notice-edge-strong` | amber-300 |
| `text-amber-900` | `text-notice-ink` | amber-900 |
| `text-amber-800` | `text-notice-ink-mid` | amber-800 |
| `text-amber-700` | `text-notice-ink-soft` | amber-700 |
| `bg-amber-200/70` | `bg-find/70` | amber-200 |
| `bg-amber-100/70` | `bg-flash/70` | amber-100 |
| `bg-red-50`, `bg-red-100`, `border-red-200` | `bg-danger`, `bg-danger-strong`, `border-danger-edge` | red-50, -100, -200 |
| `text-red-700`, `-800`, `-900` | `text-danger-text`, `text-danger-ink-mid`, `text-danger-ink` | red-700, -800, -900 |
| `bg-rose-50`, `border-rose-200`, `text-rose-900` | `bg-failed`, `border-failed-edge`, `text-failed-ink` | rose-50, -200, -900 |
| `bg-emerald-50`, `-100` | `bg-ok`, `bg-ok-strong` | emerald-50, -100 |
| `border-emerald-200`, `-300` | `border-ok-edge`, `border-ok-edge-strong` | emerald-200, -300 |
| `text-emerald-700`, `-800`, `-900` | `text-ok-text`, `text-ok-ink-mid`, `text-ok-ink` | emerald-700, -800, -900 |
| `bg-slate-50`, `-100`, `-200` | `bg-neutral`, `bg-neutral-mid`, `bg-neutral-strong` | slate-50, -100, -200 |
| `border-slate-200`, `divide-slate-200`, `-300`, `-400` | `border-neutral-edge`, `divide-neutral-edge`, `border-neutral-edge-mid`, `border-neutral-edge-strong` | slate-200, -300, -400 |
| `text-slate-600`, `-700` | `text-neutral-ink`, `text-neutral-ink-strong` | slate-600, -700 |
| `[#d9a441]` (all forms), SVG `fill="#d9a441"` | `skip` (`bg-skip`, `border-skip/50`, `fill-skip` or `className="text-skip" fill="currentColor"`) | `#d9a441` |
| `text-[#7a5a12]` | `text-skip-ink` | `#7a5a12` |

The exact `oklch()` literals are copied from
`node_modules/tailwindcss/theme.css` (4.3.3) into `@theme`; check C's source
scan then forbids the palette classes.

## Appendix C — proposed dark values

| Token | Meaning | Light | Dark |
| --- | --- | --- | --- |
| `parchment` | page | `#fbf9f4` | `#1c1a17` |
| `surface` | cards, sheets, popovers, inputs, bars | `#fff` | `#25221e` |
| `ink` | body text | `#23201b` | `#e8e1d4` |
| `muted` | secondary text | `#7a7268` | `#a8a093` |
| `rule` | borders, dividers | `#e5ded1` | `#3d3831` |
| `accent` | links, primary, read mark | `#7c5c2e` | `#d4ae72` |
| `on-solid` | text on accent/ink fills | `#fff` | `#1c1a17` |
| `verse` | Qurʾān | `#1c5c52` | `#7fc6b5` |
| `name` | personal names | `#4d3a75` | `#bcabe8` |
| `matn` | numbered ḥadīth block | `#f4efe3` | `#27231e` |
| `scrim` | behind drawers | `#000` | `#000` |
| `skip` | skip highlight and band | `#d9a441` | `#d9a441` |
| `skip-ink` | "Skip" badge text | `#7a5a12` | `#e9c77f` |
| `find` | search hit (at 70%) | amber-200 | `#8f7124` |
| `flash` | jump flash (at 70%) | amber-100 | `#4b3e18` |
| `notice`, `-strong`, `-edge`, `-edge-strong` | notice fills and borders | amber-50/100/200/300 | `#2f2815`, `#3b3219`, `#5c4b22`, `#6e5a28` |
| `notice-ink`, `-mid`, `-soft` | notice text | amber-900/800/700 | `#f2d99a`, `#ebcb7e`, `#e0ba66` |
| `danger`, `-strong`, `-edge` | error fills, borders | red-50/100/200 | `#36211e`, `#472720`, `#6a3a32` |
| `danger-text`, `-ink-mid`, `-ink` | error text | red-700/800/900 | `#f29d8f`, `#f5b0a4`, `#f8c5bb` |
| `failed`, `-edge`, `-ink` | retrieval failed row | rose-50/200/900 | `#352022`, `#6a3a3e`, `#f6bec7` |
| `ok`, `-strong`, `-edge`, `-edge-strong` | success fills, borders | emerald-50/100/200/300 | `#182c24`, `#1e3b2f`, `#2d5a47`, `#3c7059` |
| `ok-text`, `-ink-mid`, `-ink` | success text | emerald-700/800/900 | `#74d2a8`, `#92ddba`, `#b1e7cd` |
| `neutral`, `-mid`, `-strong` | neutral fills | slate-50/100/200 | `#24262b`, `#2b2e34`, `#34373e` |
| `neutral-edge`, `-mid`, `-strong` | neutral borders | slate-200/300/400 | `#3a3d44`, `#4a4e56`, `#5d626b` |
| `neutral-ink`, `-strong` | neutral text | slate-600/700 | `#b5bbc5`, `#ccd1d9` |
| `madhhab-maliki`, `-hanafi`, `-hanbali`, `-shafii` | reserved (Q3) | `#9c8a00`, `#2e7d32`, `#b3261e`, `#1f5fbf` | `#e8d44d`, `#7ccf84`, `#f08079`, `#86aef0` |
| `--tint-verse` / `-hover` | verse background | verse 9% / 16% | verse 12% / 19% |
| `--tint-hadith` / `-hover` | ḥadīth background | accent 8% / 15% | accent 9% / 16% |
| `--tint-skip` | skip background | skip 22% | skip 22% |
| `--selection` | `::selection` | accent 24% | `#7f9cc0` 30% |

Every text pair in D8 was computed with these values; the border and edge
values (`*-edge*`, `rule`) carry no text and were chosen by eye, not
measured — C reports them, the tablet judges them.
