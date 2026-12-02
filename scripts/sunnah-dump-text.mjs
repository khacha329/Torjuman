// The text functions of scripts/sunnah-dump-convert.mjs, in a module of
// their own so scripts/measure-sunnah-dump.ts counts what is left with the
// same patterns (importing the converter would run a conversion). No
// dependency; no I/O.

/** sunnah.com's own Arabic tags, as the profile of the dump counted them. */
export const SUNNAH_TAGS = 'prematn|matn|postmatn|narrator|quran|poem|verse|place|name|commentary';

/**
 * sunnah.com's Arabic markup removed, the text inside the tags kept, and the
 * marked matn's place recorded. The narrators' tooltips (their full names)
 * are attributes, so they go with the tag. HTML goes too: the Forty links its
 * takhrīj («<a href="/bukhari/1/1">[رقم:1]</a>»), and an entity is decoded in
 * the same pass so the matn's offsets stay true. Square brackets that are not
 * one of sunnah.com's tags are the editors' own text («[صحيح]», «[هي]») and
 * stay.
 */
export function cleanArabic(raw) {
  let out = '';
  const spans = [];
  let open = null;
  const tag = new RegExp(`\\[(\\/?)(${SUNNAH_TAGS})(?:\\s[^\\]]*)?\\]|<[^>]+>|&#?[a-z0-9]+;`, 'gi');
  let last = 0;
  for (const match of raw.matchAll(tag)) {
    out += raw.slice(last, match.index);
    last = match.index + match[0].length;
    if (match[0].startsWith('&')) {
      out += decode(match[0]);
      continue;
    }
    if (match[2]?.toLowerCase() === 'matn') {
      if (!match[1]) open = out.length;
      else if (open !== null) { spans.push([open, out.length]); open = null; }
    }
  }
  out += raw.slice(last);
  // Whitespace collapsed after the spans were taken would move them, so the
  // spans are recomputed over the collapsed text.
  const collapsed = collapse(out, spans);
  return collapsed;
}

/** Collapse runs of whitespace and trim, carrying the spans' offsets along. */
function collapse(text, spans) {
  const map = [];
  let out = '';
  let space = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    map[i] = out.length;
    if (/\s/.test(c)) {
      if (!space && out.length > 0) { out += ' '; }
      space = true;
    } else {
      out += c;
      space = false;
    }
  }
  map[text.length] = out.length;
  const trimmed = out.replace(/\s+$/, '');
  const fit = (offset) => Math.min(map[offset], trimmed.length);
  const matnSpan = spans
    .map(([start, end]) => {
      let s = fit(start);
      if (trimmed[s] === ' ') s++;
      let e = fit(end);
      if (trimmed[e - 1] === ' ') e--;
      return [s, e];
    })
    .filter(([start, end]) => end > start);
  return { text: trimmed, matnSpan };
}

export const ENTITIES = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
export const decode = (text) =>
  text
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (whole, name) => ENTITIES[name.toLowerCase()] ?? whole);

/**
 * Every way the dump writes the honorific as a token, in any case: «(PBUH)»,
 * «(p.b.u.h)», «(saws)», «(SAW)», «(s.a.w)», «[SAW]», «(may peace be upon
 * him)», «(May peace and blessings be upon him)». Exported so the
 * measurement counts what is left with the same list.
 */
export const HONORIFIC_TOKEN =
  /\s*(?:\((?:may\s+)?peace(?:\s+and\s+blessings)?\s+be\s+upon\s+him\)|\(\s*p\.?\s*b\.?\s*u\.?\s*h\.?\s*\)|\(\s*s\.?\s*a\.?\s*w\.?\s*s?\.?\s*\)|\[\s*s\.?\s*a\.?\s*w\.?\s*s?\.?\s*\])/gi;

/**
 * --honorifics normalize (see the header): tokens as «(ﷺ)», then «Allah's
 * Apostle» as «Allah's Messenger», with «(ﷺ)» added only where none follows
 * within two punctuation marks («Allah's Apostle. (may peace…)», «Allah's Apostle - (may peace…)» become
 * «Allah's Messenger. (ﷺ)», not two) and not inside a possessive. Runs on
 * text whose whitespace is already collapsed, so a line break inside
 * «Allah's\nApostle» cannot hide it.
 */
export function normalizeHonorifics(text) {
  return text
    .replace(HONORIFIC_TOKEN, ' (ﷺ)')
    .replace(/\(ﷺ\)(?:\s*\(ﷺ\))+/g, '(ﷺ)')
    .replace(/\bAllah's Apostle\b(?!'s)(?!\s*[^\w\s(]{0,2}\s*\(ﷺ\))/gi, "Allah's Messenger (ﷺ)")
    .replace(/\bAllah's Apostle\b/gi, "Allah's Messenger")
    .replace(/\bApostle of Allah\b/gi, 'Messenger of Allah')
    .replace(/^ /, '');
}

/**
 * The English as text, with the narrator line taken off where the dump itself
 * separates it: a first paragraph of its own, ending in «:» («Narrated Abu
 * Huraira:»). The 200-character cap keeps a first paragraph that is the
 * ḥadīth itself, ending on a colon before a quotation, in the text. Where the
 * dump runs the narrator into the text (most of Muslim, Riyāḍ), it stays
 * there: hadith-json split those from the site's page layout, which the dump
 * does not carry, and no rule on «reported:» reproduces it.
 */
export function cleanEnglish(html, mode) {
  const paragraphs = html
    .replace(/<br\s*\/?>/gi, '\n')
    .split(/<p[^>]*>|<\/p>|\n\s*\n/i)
    .map((part) => decode(part.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim())
    .map((part) => (mode === 'normalize' ? normalizeHonorifics(part) : part))
    .filter(Boolean);
  if (paragraphs.length > 1 && paragraphs[0].endsWith(':') && paragraphs[0].length <= 200) {
    return { narrator: paragraphs[0], text: paragraphs.slice(1).join(' ') };
  }
  return { narrator: '', text: paragraphs.join(' ') };
}
