// Check C: the palette's contrast and distinctness, in both themes, and that
// no component writes a colour of its own (docs/plans/dark-mode.md, D7, D8).
//
//   npm run verify:contrast
//
// Why it exists. Dark mode put every colour on screen behind a token in
// src/index.css, with a light and a dark value. A value chosen by eye can
// read well on a laptop and fail on the tablet at night, and a later change
// to one token can quietly break a pair it was never looked at with. So
// this measures, from the CSS itself, every foreground/background pair the
// owner listed (Arabic body text, the verse, ḥadīth and name tints, the
// reading marks, the selection, cards, Sources and Explain, sheets and
// popovers, the rail, Settings), in each theme, against WCAG AA; and how far
// apart the colours that must be told apart are (the text colours of the
// Arabic column, the margin markers, the tints on the page, and the four
// madhhab colours the owner reserved, Q3).
//
// How. Plain Node, no build, no browser, no dependency: WCAG 2.x contrast is
// relative luminance, CIEDE2000 is a page of arithmetic. It reads three
// blocks of src/index.css — `@theme` (the light values), the `:root` block of
// named tints, and `:root[data-theme='dark']` (the dark overrides, from step
// 4) — and resolves `var()`, hex, `oklch()` (Tailwind's palette, through
// OKLab) and `color-mix(in srgb|oklab, X p%, transparent)`, which is X at
// alpha p. Tailwind's `/70` modifier is the same mix. A colour with alpha is
// composited over the background it sits on, in gamma-encoded sRGB, as the
// browser blends.
//
// Floors. 4.5:1 for text (WCAG 1.4.3 AA; the verse reference and the ص page
// number are small text, so no large-text allowance). 3:1 for marks a reader
// needs to see but that are not text (WCAG 1.4.11): the skip and read margin
// bands, the read underline, the madhhab markers. A highlight behind text is
// judged by the text on it — ink on the skip tint over the page — not by the
// highlight against the page. Marks that are quiet by design (README,
// "Reading marks": the translated-range strip, the narrator underline, rules)
// are measured and printed, not gated.
//
// Distinctness, CIEDE2000 (ΔE00) between the composited colours: 10 for the
// column's text colours and for the markers (plainly different hues at a
// glance), 3 for tints side by side on the page (visible next to each other;
// 2.3 is the usual just-noticeable difference). A pair that means the same
// thing (the matn block and the ḥadīth tint) is exempt and named.
//
// Also: no colour written in src/ outside index.css (palette classes,
// arbitrary colour values, quoted hex and colour functions, SVG fill or
// stroke; a named colour such as 'white' in a style object is not seen),
// except the two black shadows D3 keeps; no `dark:` variant; once there is
// a dark block, every colour token and tint has a value in it; and
// index.html agrees with app/theme.ts and router.ts (the pre-paint script's
// localStorage key, its default equal to DEFAULT_THEME, its share pattern
// equal to parseHash's, and once they exist the two theme-color metas'
// colours equal the page colour of each theme, written by the script each
// in its own theme's place).
//
// Known shortfalls are listed in ALLOWED with the FOUND_ISSUES entry that
// records each: C passes them as long as they do not get worse, and fails on
// any shortfall not listed. Prints every pair with both themes' ratios (the
// PR's contrast table is this output), then PASS or FAIL.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Comments out first: one that says ":root {" or holds a brace would
// otherwise be read as a block or end one.
const CSS = readFileSync(join(ROOT, 'src/index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const failures = [];

// ------------------------------------------------------------------ tokens

/** The declarations of the first block whose selector matches. */
function block(selector) {
  const at = CSS.search(selector);
  if (at === -1) return new Map();
  const open = CSS.indexOf('{', at);
  const close = CSS.indexOf('}', open);
  const body = CSS.slice(open + 1, close);
  const out = new Map();
  for (const declaration of body.split(';')) {
    const match = /^\s*(--[\w-]+)\s*:\s*([\s\S]+?)\s*$/.exec(declaration);
    if (match) out.set(match[1], match[2].replace(/\s+/g, ' '));
  }
  return out;
}

const LIGHT = new Map([...block(/@theme\s*\{/), ...block(/:root\s*\{/)]);
const DARK_OVERRIDES = block(/:root\[data-theme=['"]dark['"]\]\s*\{/);
const THEMES = { light: LIGHT, ...(DARK_OVERRIDES.size > 0 ? { dark: new Map([...LIGHT, ...DARK_OVERRIDES]) } : {}) };
// Every colour token has a dark value of its own once there is a dark
// block: one without would be drawn in dark with its light value, which C
// would measure and might pass, but which nobody chose.
if (THEMES.dark) {
  for (const name of LIGHT.keys()) {
    if (/^--(color-|tint-|selection$)/.test(name) && !DARK_OVERRIDES.has(name)) {
      failures.push(`index.css: ${name} has no value in the dark block`);
    }
  }
}
// A dark block written some other way (unquoted, on `html`) would leave C
// measuring light alone and passing; say so instead.
if (!THEMES.dark && /data-theme\s*=\s*['"]?dark/.test(CSS)) {
  failures.push("index.css mentions data-theme dark, but no :root[data-theme='dark'] { … } block was read");
}

// ------------------------------------------------------------------ colour

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const clamp01 = (x) => Math.min(1, Math.max(0, x));

function hex(text) {
  let h = text.slice(1);
  if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('');
  const n = (i) => parseInt(h.slice(i, i + 2), 16) / 255;
  return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) : 1 };
}

/** oklch(L% C H) to gamma sRGB, through OKLab (Björn Ottosson's matrices). */
function oklch(text) {
  const [l, c, h] = text
    .slice(6, -1)
    .trim()
    .split(/\s+/)
    .map((part) => (part.endsWith('%') ? parseFloat(part) / 100 : parseFloat(part)));
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const r = 4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_;
  const g = -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_;
  const bl = -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_;
  return { r: clamp01(toGamma(r)), g: clamp01(toGamma(g)), b: clamp01(toGamma(bl)), a: 1 };
}

/** A CSS value to { r, g, b, a } in gamma sRGB, resolving var() in `theme`. */
function parse(value, theme, seen = new Set()) {
  const text = value.trim();
  const variable = /^var\((--[\w-]+)\)$/.exec(text);
  if (variable) {
    const name = variable[1];
    if (seen.has(name) || !theme.has(name)) throw new Error(`cannot resolve ${name}`);
    return parse(theme.get(name), theme, new Set([...seen, name]));
  }
  if (text.startsWith('#')) return hex(text);
  if (text.startsWith('oklch(')) return oklch(text);
  const mix = /^color-mix\(in (?:srgb|oklab), (.+) ([\d.]+)%, transparent\)$/.exec(text);
  if (mix) {
    // Mixing with transparent keeps the colour and scales its alpha, in
    // either space (premultiplied interpolation).
    const colour = parse(mix[1], theme, seen);
    return { ...colour, a: colour.a * (parseFloat(mix[2]) / 100) };
  }
  throw new Error(`unsupported colour value: ${text}`);
}

/** A colour reference in the pair tables: a token or tint name, `name/NN`. */
function resolveRef(ref, theme) {
  const [name, percent] = ref.split('/');
  const property = name.startsWith('--') ? name : `--color-${name}`;
  if (!theme.has(property)) return null;
  const colour = parse(theme.get(property), theme);
  return percent === undefined ? colour : { ...colour, a: colour.a * (Number(percent) / 100) };
}

/** `top` over `bottom` (opaque), in gamma sRGB, as the browser blends. */
function over(top, bottom) {
  const mix = (t, b) => t * top.a + b * (1 - top.a);
  return { r: mix(top.r, bottom.r), g: mix(top.g, bottom.g), b: mix(top.b, bottom.b), a: 1 };
}

/** A stack of references, top first, composited down to an opaque colour. */
function stack(refs, theme) {
  const colours = refs.map((ref) => resolveRef(ref, theme));
  if (colours.some((colour) => colour === null)) return null;
  let result = colours[colours.length - 1];
  if (result.a < 1) throw new Error(`the base of ${refs.join(' over ')} is not opaque`);
  for (let i = colours.length - 2; i >= 0; i--) result = over(colours[i], result);
  return result;
}

const luminance = ({ r, g, b }) => 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function lab({ r, g, b }) {
  const [R, G, B] = [r, g, b].map(toLinear);
  const x = (0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / 0.95047;
  const y = 0.2126729 * R + 0.7151522 * G + 0.072175 * B;
  const z = (0.0193339 * R + 0.119192 * G + 0.9503041 * B) / 1.08883;
  const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  return { L: 116 * f(y) - 16, a: 500 * (f(x) - f(y)), b: 200 * (f(y) - f(z)) };
}

/** CIEDE2000 (Sharma, Wu and Dalal 2005), kL = kC = kH = 1. */
function deltaE00(c1, c2) {
  const p1 = lab(c1);
  const p2 = lab(c2);
  const rad = Math.PI / 180;
  const C1 = Math.hypot(p1.a, p1.b);
  const C2 = Math.hypot(p2.a, p2.b);
  const Cbar = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cbar ** 7 / (Cbar ** 7 + 25 ** 7)));
  const a1 = (1 + G) * p1.a;
  const a2 = (1 + G) * p2.a;
  const C1p = Math.hypot(a1, p1.b);
  const C2p = Math.hypot(a2, p2.b);
  const hue = (b, a) => {
    if (a === 0 && b === 0) return 0;
    const h = Math.atan2(b, a) / rad;
    return h < 0 ? h + 360 : h;
  };
  const h1 = hue(p1.b, a1);
  const h2 = hue(p2.b, a2);
  const dL = p2.L - p1.L;
  const dC = C2p - C1p;
  let dh = 0;
  if (C1p * C2p !== 0) {
    dh = h2 - h1;
    if (dh > 180) dh -= 360;
    else if (dh < -180) dh += 360;
  }
  const dH = 2 * Math.sqrt(C1p * C2p) * Math.sin((dh / 2) * rad);
  const Lbar = (p1.L + p2.L) / 2;
  const Cbarp = (C1p + C2p) / 2;
  let hbar = h1 + h2;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1 - h2) <= 180) hbar = (h1 + h2) / 2;
    else hbar = h1 + h2 < 360 ? (h1 + h2 + 360) / 2 : (h1 + h2 - 360) / 2;
  }
  const T =
    1 -
    0.17 * Math.cos((hbar - 30) * rad) +
    0.24 * Math.cos(2 * hbar * rad) +
    0.32 * Math.cos((3 * hbar + 6) * rad) -
    0.2 * Math.cos((4 * hbar - 63) * rad);
  const dTheta = 30 * Math.exp(-(((hbar - 275) / 25) ** 2));
  const Rc = 2 * Math.sqrt(Cbarp ** 7 / (Cbarp ** 7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lbar - 50) ** 2) / Math.sqrt(20 + (Lbar - 50) ** 2);
  const Sc = 1 + 0.045 * Cbarp;
  const Sh = 1 + 0.015 * Cbarp * T;
  const Rt = -Math.sin(2 * dTheta * rad) * Rc;
  return Math.sqrt((dL / Sl) ** 2 + (dC / Sc) ** 2 + (dH / Sh) ** 2 + Rt * (dC / Sc) * (dH / Sh));
}

// The formula, checked against two of Sharma's published test pairs before
// anything is measured with it: a wrong ΔE would pass anything.
{
  const fromLab = (L, a, b) => {
    // Back from Lab to sRGB for the self-test only.
    const fy = (L + 16) / 116;
    const fx = fy + a / 500;
    const fz = fy - b / 200;
    const inv = (t) => (t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) / (24389 / 27));
    const X = inv(fx) * 0.95047;
    const Y = inv(fy);
    const Z = inv(fz) * 1.08883;
    const R = 3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z;
    const G = -0.969266 * X + 1.8760108 * Y + 0.041556 * Z;
    const B = 0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z;
    return { r: toGamma(R), g: toGamma(G), b: toGamma(B), a: 1 };
  };
  const cases = [
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 2.5, 0], [73, 25, -18], 27.1492],
  ];
  for (const [one, two, expected] of cases) {
    const got = deltaE00(fromLab(...one), fromLab(...two));
    if (Math.abs(got - expected) > 0.01) {
      console.error(`CIEDE2000 self-test failed: ${got.toFixed(4)}, expected ${expected}`);
      process.exit(2);
    }
  }
}

// ------------------------------------------------------------------ pairs

const TEXT = 4.5;
const MARK = 3;

// [id, what and where, foreground stack, background stack, floor or null
// (reported, not gated), and the one theme it is drawn in when it is not
// both]. The numbers are the plan's D8 rows; its rows 24,
// 30, 36 and 37 are the same colours as 1, 20, 20 and 21 and are not
// repeated, and 18p, 45a and 54–56 were added when the code was read pair by
// pair (the review of step 3). A stack lists colours top first and ends on an
// opaque one; `--tint-…` and `--selection` are index.css's named tints.
const PAIRS = [
  ['1', 'Arabic body: ink on the page', ['ink'], ['parchment'], TEXT],
  ['2', 'Arabic in a matn block: ink on matn', ['ink'], ['matn'], TEXT],
  ['3', 'takhrīj, footnotes, ج: muted on the page', ['muted'], ['parchment'], TEXT],
  ['4', 'Verse block text: verse on the page', ['verse'], ['parchment'], TEXT],
  ['5', 'Verse inline: ink on the verse tint', ['ink'], ['--tint-verse', 'parchment'], TEXT],
  ['6', 'Verse inline, hovered', ['ink'], ['--tint-verse-hover', 'parchment'], TEXT],
  ['7', 'Ḥadīth inline: ink on the ḥadīth tint', ['ink'], ['--tint-hadith', 'parchment'], TEXT],
  ['8', 'Ḥadīth inside a matn block', ['ink'], ['--tint-hadith', 'matn'], TEXT],
  ['9', 'Name on the page', ['name'], ['parchment'], TEXT],
  ['10', 'Name inside a ḥadīth tint', ['name'], ['--tint-hadith', 'parchment'], TEXT],
  ['11', 'Name inside a verse tint', ['name'], ['--tint-verse', 'parchment'], TEXT],
  ['12', 'Name in a matn block', ['name'], ['matn'], TEXT],
  ['13', 'Skip highlight: ink on the skip tint', ['ink'], ['--tint-skip', 'parchment'], TEXT],
  ['14', 'Read underline: accent on the page (mark)', ['accent'], ['parchment'], MARK],
  ['15', 'Skip margin band: skip-band on the page (mark; BlockRow.tsx)', ['skip-band'], ['parchment'], MARK],
  ['16', 'Read margin band: accent/70 on the page (mark)', ['accent/70', 'parchment'], ['parchment'], MARK],
  ['17', 'Selection: ink on ::selection', ['ink'], ['--selection', 'parchment'], TEXT],
  ['18', 'Search hit: ink on find/70 (search column)', ['ink'], ['find/70', 'surface'], TEXT],
  ['18p', 'Search hit in the page: ink on find/70', ['ink'], ['find/70', 'parchment'], TEXT],
  ['19', 'Jump flash: ink on flash/70', ['ink'], ['flash/70', 'parchment'], TEXT],
  ['20', 'Card text: ink on surface', ['ink'], ['surface'], TEXT],
  ['21', 'Card secondary: muted on surface', ['muted'], ['surface'], TEXT],
  ['22', 'Card links, labels: accent on surface', ['accent'], ['surface'], TEXT],
  ['23', 'Primary buttons: on-solid on accent', ['on-solid'], ['accent'], TEXT],
  ['25', 'Sources footnote quote: ink on notice/40', ['ink'], ['notice/40', 'surface'], TEXT],
  ['26', 'Sources/Explain notes: notice-ink on surface', ['notice-ink'], ['surface'], TEXT],
  ['27', 'Explain section: notice-ink on notice/30', ['notice-ink'], ['notice/30', 'surface'], TEXT],
  ['28', 'Card error: danger-ink on danger', ['danger-ink'], ['danger'], TEXT],
  ['29', 'Card notice: notice-ink on notice', ['notice-ink'], ['notice'], TEXT],
  ['31', 'Verse in a sheet: verse on surface', ['verse'], ['surface'], TEXT],
  ['32', 'Ḥadīth sheet diagnostics: neutral-ink on neutral', ['neutral-ink'], ['neutral'], TEXT],
  ['33', 'Rail: ink on surface/95 over the page', ['ink'], ['surface/95', 'parchment'], TEXT],
  ['34', 'Rail label: on-solid on ink', ['on-solid'], ['ink'], TEXT],
  ['35', 'Header secondary: muted on surface/85 over the page', ['muted'], ['surface/85', 'parchment'], TEXT],
  ['38', 'Settings "free"/"ready" chip: ok-ink on ok-strong', ['ok-ink'], ['ok-strong'], TEXT],
  ['39', 'Settings neutral chip: neutral-ink-strong on neutral-strong', ['neutral-ink-strong'], ['neutral-strong'], TEXT],
  ['40', 'Retrieval log failed row: failed-ink on failed', ['failed-ink'], ['failed'], TEXT],
  ['41', 'Error line: danger-text on surface', ['danger-text'], ['surface'], TEXT],
  ['42', 'Success line: ok-text on surface', ['ok-text'], ['surface'], TEXT],
  ['43', 'Stale note: notice-ink-mid on surface', ['notice-ink-mid'], ['surface'], TEXT],
  ['44', 'URL mismatch: notice-ink-soft on surface', ['notice-ink-soft'], ['surface'], TEXT],
  // The note card has no surface: its skip tone is skip/[0.06] over the
  // card column's page colour, and an active card has no fill at all.
  ['45', 'Note card "Skip" badge: skip-ink on skip/25 (skip tone)', ['skip-ink'], ['skip/25', 'skip/6', 'parchment'], TEXT],
  ['45a', 'Note card "Skip" badge on an active card', ['skip-ink'], ['skip/25', 'parchment'], TEXT],
  ['54', 'Import and onboarding errors: danger-ink-mid on danger', ['danger-ink-mid'], ['danger'], TEXT],
  ['55', 'Library and share errors: danger-text on danger', ['danger-text'], ['danger'], TEXT],
  ['56', 'Card panel success note: ok-ink-mid on ok', ['ok-ink-mid'], ['ok'], TEXT],
  ['46', 'ص page number: muted on the page (BlockRow.tsx)', ['muted'], ['parchment'], TEXT],
  ['47', 'Verse reference: verse on the page (annotations.ts)', ['verse'], ['parchment'], TEXT],
  ['48', 'Card-marker count: accent on accent/15 (BlockRow.tsx)', ['accent'], ['accent/15', 'parchment'], TEXT],
  ['49', 'Quoted speech: ink/90 on the page', ['ink/90', 'parchment'], ['parchment'], TEXT],
  ['50', 'Madhhab marker, Mālikī (mark)', ['madhhab-maliki'], ['parchment'], MARK],
  ['51', 'Madhhab marker, Ḥanafī (mark)', ['madhhab-hanafi'], ['parchment'], MARK],
  ['52', 'Madhhab marker, Ḥanbalī (mark)', ['madhhab-hanbali'], ['parchment'], MARK],
  ['53', 'Madhhab marker, Shāfiʿī (mark)', ['madhhab-shafii'], ['parchment'], MARK],
  // The schools' names in light are coloured words; in dark they are ink with
  // an underline in the marker's colour (index.css, "Madhhab names"), which
  // rows 50 to 53 measure on the page. Both also on the skip highlight, the
  // words on a matn block and in a ḥadīth, the underlines on a search hit.
  // There Ḥanbalī's falls short of a mark's 3 and is reported, not held: the
  // hit is passing, and its word is ink. A row is measured only in the theme that draws
  // it, its last entry: light has no underline, dark no coloured word.
  ...[['Mālikī', 'maliki', 'maliki-word'], ['Ḥanafī', 'hanafi', 'hanafi-word'], ['Ḥanbalī', 'hanbali', 'hanbali'], ['Shāfiʿī', 'shafii', 'shafii']].flatMap(([name, line, word], n) => [
    [`n${n + 1}`, `${name} name on the page`, [`madhhab-${word}`], ['parchment'], TEXT, 'light'],
    [`n${n + 1}s`, `${name} name on the skip highlight`, [`madhhab-${word}`], ['--tint-skip', 'parchment'], TEXT, 'light'],
    [`n${n + 1}m`, `${name} name in a matn block`, [`madhhab-${word}`], ['matn'], TEXT, 'light'],
    [`n${n + 1}h`, `${name} name on the ḥadīth tint`, [`madhhab-${word}`], ['--tint-hadith', 'parchment'], TEXT, 'light'],
    [`n${n + 1}u`, `${name} underline on the skip highlight (mark)`, [`madhhab-${line}`], ['--tint-skip', 'parchment'], MARK, 'dark'],
    [`n${n + 1}f`, `${name} underline on a search hit${line === 'hanbali' ? ' (quiet)' : ' (mark)'}`, [`madhhab-${line}`], ['find/70', 'parchment'], line === 'hanbali' ? null : MARK, 'dark'],
  ]),
  ['q1', 'Translated-range strip: accent/40 (quiet)', ['accent/40', 'parchment'], ['parchment'], null],
  ['q2', 'Narrator underline: ink/45 on the ḥadīth tint (quiet)', ['ink/45', '--tint-hadith', 'parchment'], ['--tint-hadith', 'parchment'], null],
  ['q3', 'Name hover underline: name/55 (quiet)', ['name/55', 'parchment'], ['parchment'], null],
  ['q4', 'Matn edge: accent/50 on matn (quiet)', ['accent/50', 'matn'], ['matn'], null],
  ['q5', 'Rules and borders: rule on the page (quiet)', ['rule'], ['parchment'], null],
  // The count's pill on the button's own hover tint, which can stay after a
  // tap on Android: reported, not held to a floor (FOUND_ISSUES 205).
  ['q6', 'Card-marker count, hovered: accent on accent/15 twice', ['accent'], ['accent/15', 'accent/15', 'parchment'], null],
];

// Pairs that fall short, each recorded in FOUND_ISSUES, and the ratio they
// had then: C passes them while they are no worse, and fails on any
// shortfall not here. Empty since dark mode's step 4b fixed the four it held
// (15, 46, 47, 48: FOUND_ISSUES 201–204). A shortfall found later is filed
// first and listed here as `'<theme> <pair>': { ratio, issue }` only if the
// owner chooses to leave it.
const ALLOWED = {};

// The madhhab colours are reserved (the owner's Q3) before the feature that
// uses them is built; until index.css defines them their rows read "—".
const RESERVED = new Set(['50', '51', '52', '53']);

console.log('Contrast (WCAG 2.x), floor 4.5 for text, 3 for marks, "q" rows reported only\n');
const themeNames = Object.keys(THEMES);
console.log(`  ${'#'.padEnd(4)} ${'pair'.padEnd(62)} ${'floor'.padStart(5)} ${themeNames.map((t) => t.padStart(7)).join(' ')}`);
for (const [id, label, fg, bg, floor, only] of PAIRS) {
  const cells = [];
  for (const theme of themeNames) {
    if (only && only !== theme) {
      cells.push('·'.padStart(7));
      continue;
    }
    const top = stack(fg, THEMES[theme]);
    const bottom = stack(bg, THEMES[theme]);
    if (top === null || bottom === null) {
      // Reserved rows may be undefined only until the dark palette exists,
      // which is when step 4 defines them: a missing one then is a mistake.
      if (!RESERVED.has(id) || THEMES.dark) failures.push(`${theme} ${id}: a token is not defined (${[...fg, ...bg].join(', ')})`);
      cells.push('—'.padStart(7));
      continue;
    }
    const ratio = contrast(top, bottom);
    if (!Number.isFinite(ratio)) {
      failures.push(`${theme} ${id}: the ratio is not a number (a colour value C cannot read)`);
      cells.push('NaN'.padStart(7));
      continue;
    }
    let mark = ' ';
    if (floor !== null && ratio < floor) {
      const allowed = ALLOWED[`${theme} ${id}`];
      if (allowed && ratio >= allowed.ratio - 0.005) mark = '~';
      else {
        mark = '!';
        failures.push(
          `${theme} ${id} (${label}): ${ratio.toFixed(2)} below ${floor}` +
            (allowed ? `, and worse than the ${allowed.ratio} FOUND_ISSUES ${allowed.issue} allows` : ''),
        );
      }
    }
    cells.push(`${ratio.toFixed(2)}${mark}`.padStart(7));
  }
  console.log(`  ${id.padEnd(4)} ${label.padEnd(62)} ${(floor === null ? '' : String(floor)).padStart(5)} ${cells.join(' ')}`);
}
for (const key of Object.keys(ALLOWED)) {
  const [theme, id] = key.split(' ');
  if (!PAIRS.some((pair) => pair[0] === id) || !THEMES[theme]) failures.push(`ALLOWED names ${key}, which is not measured`);
}
console.log('  (~ below the floor, allowed: FOUND_ISSUES; ! fails)\n');

// ------------------------------------------------------------------ distinctness

// [group, floor, members as [label, stack]], and pairs exempt from it.
const GROUPS = [
  {
    name: 'Text colours in the Arabic column',
    floor: 10,
    members: [['ink', ['ink']], ['verse', ['verse']], ['name', ['name']], ['accent', ['accent']], ['muted', ['muted']]],
  },
  {
    // Light's coloured words. Dark's are ink, and its lines are the markers below.
    name: 'The schools’ names, as words',
    floor: 10,
    members: [
      ['Mālikī', ['madhhab-maliki-word']],
      ['Ḥanafī', ['madhhab-hanafi-word']],
      ['Ḥanbalī', ['madhhab-hanbali']],
      ['Shāfiʿī', ['madhhab-shafii']],
      ['ink', ['ink']],
      ['muted', ['muted']],
      ['accent', ['accent']],
      ['verse', ['verse']],
      ['name', ['name']],
    ],
  },
  {
    name: 'Markers: madhhab, the skip and read bands, verse, name',
    floor: 10,
    members: [
      ['Mālikī', ['madhhab-maliki']],
      ['Ḥanafī', ['madhhab-hanafi']],
      ['Ḥanbalī', ['madhhab-hanbali']],
      ['Shāfiʿī', ['madhhab-shafii']],
      ['skip band', ['skip-band']],
      ['read band', ['accent/70', 'parchment']],
      ['verse', ['verse']],
      ['name', ['name']],
    ],
  },
  {
    name: 'Tints on the page',
    floor: 3,
    exempt: [['matn', 'ḥadīth tint']],
    members: [
      ['page', ['parchment']],
      ['matn', ['matn']],
      ['verse tint', ['--tint-verse', 'parchment']],
      ['ḥadīth tint', ['--tint-hadith', 'parchment']],
      ['skip tint', ['--tint-skip', 'parchment']],
      ['selection', ['--selection', 'parchment']],
      ['search hit', ['find/70', 'parchment']],
      ['jump flash', ['flash/70', 'parchment']],
      ['Mālikī tint', ['madhhab-maliki/14', 'parchment']],
      ['Ḥanafī tint', ['madhhab-hanafi/14', 'parchment']],
      ['Ḥanbalī tint', ['madhhab-hanbali/14', 'parchment']],
      ['Shāfiʿī tint', ['madhhab-shafii/14', 'parchment']],
    ],
  },
];

console.log('Distinctness (CIEDE2000): the three closest pairs of each group\n');
for (const group of GROUPS) {
  for (const theme of themeNames) {
    const members = group.members
      .map(([label, refs]) => [label, stack(refs, THEMES[theme])])
      .filter(([, colour]) => colour !== null);
    const distances = [];
    for (let i = 0; i < members.length; i++) {
      for (let j = i + 1; j < members.length; j++) {
        const [a, ca] = members[i];
        const [b, cb] = members[j];
        const exempt = (group.exempt ?? []).some(([x, y]) => (x === a && y === b) || (x === b && y === a));
        const d = deltaE00(ca, cb);
        if (!Number.isFinite(d)) failures.push(`${theme}, ${group.name}: ${a} / ${b} ΔE00 is not a number`);
        distances.push({ a, b, d, exempt });
      }
    }
    distances.sort((x, y) => x.d - y.d);
    for (const { a, b, d, exempt } of distances) {
      if (!exempt && d < group.floor) failures.push(`${theme}, ${group.name}: ${a} / ${b} ΔE00 ${d.toFixed(1)} below ${group.floor}`);
    }
    const shown = distances
      .filter((x) => !x.exempt)
      .slice(0, 3)
      .map(({ a, b, d }) => `${a}/${b} ${d.toFixed(1)}${d < group.floor ? '!' : ''}`);
    const exempted = distances.filter((x) => x.exempt).map(({ a, b, d }) => `${a}/${b} ${d.toFixed(1)} exempt`);
    console.log(`  ${group.name} (floor ${group.floor}), ${theme}: ${[...shown, ...exempted].join(', ')}`);
  }
}
console.log('');

// ------------------------------------------------------------------ sources

// Every hue in Tailwind 4.3.3's theme.css, the four newer ones included.
const HUES =
  'slate|gray|zinc|neutral|stone|mauve|olive|mist|taupe|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';
const PALETTE = new RegExp(
  `(?<![\\w-])(?:[\\w-]+:)*(?:bg|text|border(?:-[trblxyse])?|ring|fill|stroke|from|via|to|outline|decoration|divide|placeholder|accent|caret|shadow|drop-shadow|inset-shadow|inset-ring)-(?:(?:white|black)(?![\\w-])|(?:${HUES})-\\d{2,3}(?![\\w-]))`,
  'g',
);
// An arbitrary value holding a colour anywhere inside its brackets
// (`bg-[#fff]`, `bg-[color:#fff]`, `shadow-[0_2px_4px_rgba(…)]`).
const ARBITRARY = /[\w:&>[\]-]*?-\[[^\]\s'"`]*\]/g;
const COLOUR_INSIDE = /#[0-9a-fA-F]{3,8}(?![\w])|(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb|color|color-mix)\(/;
// Outside brackets: a quoted hex string, or a colour function.
const LITERAL = /(['"`])#[0-9a-fA-F]{3,8}\1|(?<![\w-])(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb)\(/g;
const SVG_PAINT = /\b(?:fill|stroke)=["'](?!none["']|currentColor["'])[^"']*["']/g;
// A `dark:` variant on any utility, token or not: in Tailwind v4 it follows
// prefers-color-scheme, not <html data-theme>, so under Theme: Light on a
// dark device it would still apply. Themes are token values (README, "Dark
// mode"), so the variant has no use here.
const DARK_VARIANT = /(?<![\w-])dark:[\w[!-]+/g;
// D3: shadows stay black in both themes; these two are the only colour
// values a component may write. Each must be found, so a rename that drops
// one is seen too.
const ALLOWED_LITERALS = ['shadow-[0_1px_0_rgba(0,0,0,0.02)]', 'shadow-[2px_0_12px_rgba(0,0,0,0.10)]'];
const allowedSeen = new Set();

function sources(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sources(path));
    else if (/\.(tsx?|css)$/.test(name) && path !== join(ROOT, 'src/index.css')) out.push(path);
  }
  return out;
}

let literals = 0;
for (const path of sources(join(ROOT, 'src'))) {
  // Comments may name a colour (they say what a token replaced). Block
  // comments go first, newlines kept so line numbers stay true; a line
  // comment only where `//` starts a comment, not inside 'https://…'.
  const text = readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '));
  text.split('\n').forEach((raw, index) => {
    const line = raw.replace(/(^|[\s;{}()])\/\/.*$/, '$1');
    const where = `${relative(ROOT, path).split('\\').join('/')}:${index + 1}`;
    const found = [];
    // Arbitrary values first, then taken out, so a colour inside brackets
    // is reported once and the allowed shadows are matched whole.
    const rest = line.replace(ARBITRARY, (token) => {
      if (!COLOUR_INSIDE.test(token)) return token;
      const utility = token.replace(/^(?:[\w&>[\]-]+:)*/, '');
      if (ALLOWED_LITERALS.includes(utility)) allowedSeen.add(utility);
      else found.push(token);
      return ' ';
    });
    for (const pattern of [PALETTE, LITERAL, SVG_PAINT]) {
      for (const match of rest.matchAll(pattern)) found.push(match[0]);
    }
    for (const match of line.matchAll(DARK_VARIANT)) {
      failures.push(`${where}: a dark: variant, which follows the system and not the chosen theme: ${match[0]}`);
    }
    for (const colour of found) {
      literals++;
      failures.push(`${where}: a colour outside the tokens: ${colour}`);
    }
  });
}
for (const allowed of ALLOWED_LITERALS) {
  if (!allowedSeen.has(allowed)) failures.push(`the allowed shadow ${allowed} is no longer in src/: take it off ALLOWED_LITERALS`);
}
console.log(`Sources: ${literals === 0 ? 'no colour written outside src/index.css' : `${literals} colour(s) outside src/index.css`} (shadows allowed: ${ALLOWED_LITERALS.length})`);

// ------------------------------------------------------------------ index.html

const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
const themeSource = readFileSync(join(ROOT, 'src/app/theme.ts'), 'utf8');
const key = /export const THEME_KEY = '([^']+)'/.exec(themeSource)?.[1];
if (!key) failures.push('src/app/theme.ts: THEME_KEY not found');
else if (!html.includes(`localStorage.getItem('${key}')`)) failures.push(`index.html: the pre-paint script does not read '${key}' (THEME_KEY)`);
// The default a device with no choice is drawn in (System; Light in
// v0.6.36): the script's `fallback` is DEFAULT_THEME's copy,
// and a difference would paint the first frame in one theme and switch.
const fallback = /export const DEFAULT_THEME: ThemeChoice = '([a-z]+)'/.exec(themeSource)?.[1];
if (!fallback) failures.push('src/app/theme.ts: DEFAULT_THEME not found');
else if (!html.includes(`var fallback = '${fallback}';`)) failures.push(`index.html: the pre-paint script's fallback is not '${fallback}' (DEFAULT_THEME)`);
// A share takes the default, the visitor's system (D6): the script
// tests the hash with the pattern parseHash gives a share, written there
// without the '#' and with its two groups, so read it from router.ts and
// compare.
const routerSource = readFileSync(join(ROOT, 'src/app/router.ts'), 'utf8');
const sharePattern = /const share = (\/\^\\\/share.*\$\/)\.exec\(path\)/.exec(routerSource)?.[1];
if (!sharePattern) failures.push("src/app/router.ts: parseHash's share pattern not found");
else {
  const expected = sharePattern.replace(/[()]/g, '').replace('/^', '/^#');
  if (!html.includes(`${expected}.test(location.hash)`)) failures.push(`index.html: the pre-paint script does not test the hash with ${expected}, parseHash's share pattern`);
}
const metas = [...html.matchAll(/<meta name="theme-color" media="\(prefers-color-scheme: (light|dark)\)" content="([^"]+)"/g)];
// Once there is a dark palette the status bar needs one meta per theme
// (D5), written in this attribute order.
if (THEMES.dark && metas.length !== 2) failures.push(`index.html: ${metas.length} theme-color metas read, 2 expected (light and dark, name/media/content in that order)`);
const pageHex = (theme) => {
  const colour = parse('var(--color-parchment)', THEMES[theme]);
  return '#' + [colour.r, colour.g, colour.b].map((c) => Math.round(c * 255).toString(16).padStart(2, '0')).join('');
};
for (const [, theme, content] of metas) {
  if (!THEMES[theme]) failures.push(`index.html: a theme-color meta for ${theme}, which index.css does not define`);
  else if (content.toLowerCase() !== pageHex(theme)) failures.push(`index.html: theme-color for ${theme} is ${content}, the page is ${pageHex(theme)}`);
}
// The pre-paint script writes the same two colours when a choice overrides
// the system; they must be the metas' own, and each in its own theme's place
// (dark first in the script's `dark ? … : …`), which a count alone would
// pass with the two swapped.
const metaFor = Object.fromEntries(metas.map(([, theme, content]) => [theme, content.toLowerCase()]));
if (metaFor.light && metaFor.dark) {
  const written = /dark \? '(#[0-9a-fA-F]{6})' : '(#[0-9a-fA-F]{6})'/.exec(html);
  if (!written) failures.push("index.html: the pre-paint script's `dark ? '#…' : '#…'` colours not found");
  else if (written[1].toLowerCase() !== metaFor.dark || written[2].toLowerCase() !== metaFor.light)
    failures.push(`index.html: the pre-paint script writes ${written[1]} for dark and ${written[2]} for light; the metas say ${metaFor.dark} and ${metaFor.light}`);
}
console.log(`index.html: the pre-paint key, its default${metas.length ? ` and ${metas.length} theme-color metas` : ''} checked`);

console.log(
  failures.length === 0
    ? `\nPASS — ${PAIRS.length} pairs and ${GROUPS.length} groups in ${themeNames.join(' and ')}`
    : `\nFAIL — ${failures.length} problem(s):\n${failures.map((f) => `  ${f}`).join('\n')}`,
);
process.exit(failures.length === 0 ? 0 : 1);
