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
 * Names after which «(ﷺ)» is wrong: the other prophets and the angels, as the
 * dump's English spells them. `normalize` uses it to leave a title in
 * apposition to one of them alone (`APPOSED`), and the measurement to count
 * «(ﷺ)» after one of them, which must be 0.
 */
export const NOT_THE_PROPHET = String.raw`\b(?:Moses|Musa|Ibrahim|Abraham|Gabriel|Jibril|Jibreel|Jesus|'Isa|Isa|son of Mary|David|Dawud|Dawood|Adam|Noah|Nuh|Joseph|Yusuf|Solomon|Sulaiman|Sulayman|Jonah|Yunus|Aaron|Harun|Lot|Lut|Ishmael|Isma'il|Ismail|Isaac|Ishaq|Jacob|Ya'qub|Yaqub|Zakariya|Zechariah|Yahya|John|Idris|Hud|Salih|Shu'aib|Shuaib|Ayyub|Job|Elias|Ilyas|Al-Khidr|Khidr|Michael|Mika'il)(?:['’]s)?`;

/**
 * A title of the Prophet a token may follow: «the Prophet», «Messenger»,
 * «Apostle», «Muhammad», «Messenger of Allah», «Apostle of Allaah», with or
 * without a possessive.
 */
const PROPHET_TITLE = String.raw`\b(?:Prophet|Messenger|Apostle|Muhammad|(?:Messenger|Apostle) of All(?:a|aa)h)(?:['’]s)?`;

/**
 * A title standing in apposition to another prophet: «David, the Messenger of
 * Allah», «Moses, Allah's Messenger», «Harun the Prophet». The title is his
 * there, not the Prophet's, so nothing after it becomes «(ﷺ)» (the review of
 * b495157 found the first two).
 */
const APPOSED = String.raw`${NOT_THE_PROPHET},?\s+(?:the\s+|Allah\s?['’]?\s?s\s+)?`;

/**
 * A token after a title of the Prophet, at most two punctuation marks between
 * («Allah's Apostle. (may peace…)», «Apostle' (PBUH)»), and not after a title
 * in apposition to another prophet (`APPOSED`): the only ones `normalize`
 * turns into «(ﷺ)».
 */
const TOKEN_AFTER_TITLE = new RegExp(
  String.raw`(?<!${APPOSED}${PROPHET_TITLE}\s*[^\w\s(]{0,2})(?<=${PROPHET_TITLE}\s*[^\w\s(]{0,2})` + HONORIFIC_TOKEN.source,
  'gi',
);

/** «Allah's», as the dump spells it: «Allah's», «Allah’s», «Allah 's», «Allah s». */
const ALLAHS = String.raw`\bAllah\s?['’]?\s?s`;

/**
 * --honorifics normalize (see the header).
 *
 * «(ﷺ)» is the Prophet's alone, and the dump writes «(peace be upon him)»
 * after Moses, Gabriel, Jesus and the other prophets too (the review of
 * 00bf3b4 counted about 116 such names a blind replacement had given «(ﷺ)»).
 * So a token becomes «(ﷺ)» only directly after a title of the Prophet
 * (`PROPHET_TITLE`); everywhere else, after another name or a pronoun, it
 * stays as the dump writes it. Then «Allah's Apostle» becomes «Allah's
 * Messenger», with «(ﷺ)» added only where none follows within two
 * punctuation marks («Allah's Apostle. (may peace…)» and «Allah's Apostle -
 * (may peace…)» become «Allah's Messenger. (ﷺ)», not two) and not inside a
 * possessive. Runs on text whose whitespace is already collapsed, so a line
 * break inside «Allah's\nApostle» cannot hide it.
 */
export function normalizeHonorifics(text) {
  return text
    .replace(TOKEN_AFTER_TITLE, ' (ﷺ)')
    .replace(/\(ﷺ\)(?:\s*\(ﷺ\))+/g, '(ﷺ)')
    .replace(new RegExp(String.raw`(?<!${NOT_THE_PROPHET},?\s+)${ALLAHS} Apostle\b(?!['’]s)(?!\s*[^\w\s(]{0,2}\s*\(ﷺ\))`, 'gi'), "Allah's Messenger (ﷺ)")
    .replace(new RegExp(`${ALLAHS} Apostle\\b`, 'gi'), "Allah's Messenger")
    .replace(/\bApostle of Allah\b/gi, 'Messenger of Allah')
    .replace(/^ /, '');
}


/**
 * The English as text, with the narrator line taken off where the dump itself
 * separates it: a first paragraph of its own, ending in «:» («Narrated Abu
 * Huraira:»). A first paragraph that is the ḥadīth itself, ending on a colon
 * before a quotation («… then he recited:»), stays in the text. Two tests
 * keep it there: a narrator line holds no quotation mark (one just before
 * its colon, «Narrated Hakim bin Hizam":», is allowed), and it is at most
 * 200 characters. Measured on the dump: real narrator lines are at most 196
 * (the Forty's «On the authority of …»), and before the quotation-mark test,
 * Riyāḍ 1712 became a narrator line under --honorifics normalize alone,
 * because «(ﷺ)» is three characters shorter than «(PBUH)». Where the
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
  const first = paragraphs[0] ?? '';
  if (paragraphs.length > 1 && first.endsWith(':') && first.length <= 200 && !/["“”]/.test(first.slice(0, -2))) {
    return { narrator: paragraphs[0], text: paragraphs.slice(1).join(' ') };
  }
  return { narrator: '', text: paragraphs.join(' ') };
}
