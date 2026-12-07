// Arabic text handling.
//
// The one rule that matters here: display text is never mutated. `normalize`
// produces a *parallel* string used only as a search index. If you ever find
// yourself assigning the result of normalize() to Block.text, stop.

/**
 * Harakāt and Qurʾānic annotation marks.
 *
 * The spec names three ranges: U+064B–U+065F, U+0670, and U+06D6–U+06ED. Two
 * more are added here, found by matching the bundled Uthmānī muṣḥaf against
 * verses as this edition quotes them.
 *
 * U+08D3–U+08FF is the one that actually bites. Ḥafṣ Uthmānī orthography
 * writes the "open" tanwīn used for iqlāb and ikhfāʾ as U+08F0–U+08F2, so
 * سِنَةٌ carries U+08F1 in the muṣḥaf where the sharḥ writes a plain U+064C.
 * Without folding those, a quoted āyah never matches the muṣḥaf and verse
 * resolution silently returns nothing at all.
 *
 * Built from escapes rather than a literal character class: a class made of
 * invisible combining marks cannot be reviewed by eye or edited safely.
 */
const DIACRITICS = new RegExp(
  '[' +
    '\\u0610-\\u061A' + // Arabic signs, incl. small high fatha/damma/kasra
    '\\u064B-\\u065F' + // fathatan through wavy hamza below
    '\\u0670' + // superscript alef
    '\\u06D6-\\u06ED' + // Qur'anic stop marks, small waw/yeh, sajdah
    '\\u08D3-\\u08FF' + // Arabic Extended-A combining marks
    ']',
  'g',
);
const TATWEEL = /ـ/g;

/**
 * Fold a string for search. Applied identically at ingest (to build
 * Block.normalized) and to the user's query, so a query typed without harakāt
 * matches text that has them.
 *
 * Order matters and follows the spec exactly.
 */
/**
 * `normalize`, and then nothing but letters and single spaces.
 *
 * `normalize` keeps punctuation on purpose: block search is a substring search
 * over what a reader typed, and a reader types punctuation. Matching one book's
 * passage against another's is the opposite case — «قال: كنا» in one edition is
 * «قال كنا» in the next, and the doubled brackets a collection uses to mark
 * quoted speech are its own typesetting. Comparing on letters alone is what
 * makes a cross-book match possible at all.
 */
export function letterFold(input: string): string {
  return normalize(input)
    .replace(/[^ء-ي\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The letters of a text as a person would type them into a search box:
 * harakāt and tatwīl removed, waṣla written as alif, and everything that is
 * not an Arabic letter (punctuation, brackets, digits, honorific ligatures)
 * turned to a space. Unlike `letterFold` it does not fold hamza, alif maqṣūra
 * or tāʾ marbūṭa: the result is shown in an editable box and sent to the
 * sources as written, and each source folds by its own rules (turath.io
 * stems; Shamela matched توكل against تؤكل in the source spike). The
 * honorific ligatures are expanded first, so ﷺ becomes its words.
 */
export function searchLetters(input: string): string {
  return expandHonorifics(input)
    .replace(DIACRITICS, '')
    .replace(TATWEEL, '')
    .replace(/ٱ/g, 'ا')
    .replace(/[^ء-ي\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalize(input: string): string {
  return input
    .replace(DIACRITICS, '')
    .replace(TATWEEL, '')
    .replace(/[أإآٱ]/g, 'ا') // أ إ آ ٱ → ا
    .replace(/ى/g, 'ي') // ى → ي
    .replace(/ة/g, 'ه') // ة → ه
    .replace(/ؤ/g, 'و') // ؤ → و
    .replace(/ئ/g, 'ي') // ئ → ي
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The fold used for matching a quotation against the muṣḥaf.
 *
 * The amendment asks for the block-search `normalize` to be used unchanged, on
 * the reasoning that folding both sides removes the orthographic differences
 * between the sharḥ and the muṣḥaf. Measured against the real text, it does not
 * — two systematic differences survive it, and each one alone is enough to make
 * a verse fail to resolve:
 *
 *   1. Dagger alef. The muṣḥaf writes a long ā as a superscript alef
 *      (U+0670) over the preceding letter: ٱلسَّمَٰوَٰتِ, يَرَىٰكَ. The sharḥ
 *      writes it plene: السماوات, يراك. `normalize` strips U+0670 as a
 *      diacritic, leaving السموت against السماوات.
 *   2. Plene vs defective alef. Where the muṣḥaf writes إِلَٰهَ the sharḥ
 *      writes إِلَهَ — the alef is simply absent on one side.
 *
 * Converting U+0670 to alef fixes (1) and breaks (2); stripping it does the
 * reverse. The fold that survives both is to stop treating alef as
 * information: fold alef-maqṣūra to alef, then drop every alef, on both sides.
 * Two spellings that differ only in where alefs are written then agree.
 *
 * This is only ever used for muṣḥaf lookup. `normalize` is untouched and
 * remains the single fold behind block search, exactly as specified.
 */

/**
 * Hamza seats, deleted before `normalize` sees them.
 *
 * The same problem as alef, one letter over. The muṣḥaf writes the hamza of
 * ٱلسَّيِّـَٔاتِ as a combining U+0654 sitting on a tatweel; the sharḥ writes
 * ٱلسَّيِّئَاتِ with a yāʾ-seated ئ. `normalize` strips the combining mark as a
 * diacritic — leaving nothing — but folds ئ to ي, leaving a letter. So the same
 * word came out as لسيت from the muṣḥaf and لسييت from the sharḥ, and a
 * quotation containing it broke mid-word.
 *
 * That is precisely the Hūd 11:114 failure: agreement ran fourteen characters
 * and then stopped inside the fourth word, so whole-word rounding discarded
 * that word and the quotation fell to three words, under the floor. It looked
 * like a length bug and was an orthography bug.
 *
 * Deleting the seat on both sides makes them agree, and follows the rule the
 * fold already applies to alef: where two orthographies disagree about how to
 * write something, the fold stops treating it as information. U+0654/U+0655 are
 * the combining marks; ؤ and ئ are the seated letters. Bare ء is already
 * removed below.
 */
// Written as escapes deliberately. U+0654/U+0655 are combining marks: a
// literal one inside a character class renders on top of the bracket and is
// silently corrupted by the next tool that touches the line.
//   U+0624 waw-seated, U+0626 ya-seated, U+0654 hamza above, U+0655 below.
const HAMZA_SEAT = /[\u0624\u0626\u0654\u0655]/g;

/**
 * The muṣḥaf's own spelling of a seated hamza: the seat written as a letter
 * (yāʾ, wāw or alif maqṣūra) with the combining hamza after it, often a vowel
 * mark between. The bundled muṣḥaf (public/quran/uthmani.json) has no
 * precomposed ئ or ؤ at all; it writes every one of them this way: this
 * pattern matches 1,613 times in 1,288 āyāt (642 times in 558 āyāt with the
 * hamza directly after its seat, the count FOUND_ISSUES 129 first gave).
 * HAMZA_SEAT alone deleted the mark and kept the seat, while the sharḥ's ئ
 * went whole, so «السرائر» folded to لسرر in the book and لسرير in the muṣḥaf
 * (86:9), and a quotation's run stopped at the word (FOUND_ISSUES 129).
 * Deleted with its seat, before HAMZA_SEAT and before ى becomes alef, the two
 * spellings agree; on the sharḥ's side, which writes the letter precomposed,
 * it finds nothing.
 *   U+064A yāʾ, U+0648 wāw, U+0649 alif maqṣūra; between: the ḥarakāt and
 *   small marks except the hamzas themselves; then U+0654 hamza above.
 */
const DECOMPOSED_SEAT =
  /[\u064A\u0648\u0649][\u064B-\u0653\u0656-\u065F\u0670\u06D6-\u06ED]*\u0654/g;

/**
 * The right-to-left mark, deleted on both sides. 820 āyāt of the bundled
 * muṣḥaf end with an invisible U+200F after an open tanwīn; book text never
 * has one. Kept by the fold, it stood in the corpus between those āyāt and
 * the next, so a quotation running across such an āyah's end stopped at it
 * and was found, if at all, as two runs that must each reach four words
 * (FOUND_ISSUES 140): «ولهم عذاب عظيم ومن الناس …» across 2:7–2:8 lost its
 * first three words.
 */
const RTL_MARK = /\u200F/g;

export function quranFold(input: string): string {
  let folded = normalize(
    input.replace(RTL_MARK, '').replace(DECOMPOSED_SEAT, '').replace(/ى/g, 'ا').replace(HAMZA_SEAT, ''),
  )
    // Alef and the standalone hamza carry no information that survives the
    // difference between the two orthographies, so both go. ءَامَنُوا in the
    // muṣḥaf and آمَنُوا in the sharḥ then agree.
    .replace(/[اء]/g, '')
    // Word boundaries differ too: the muṣḥaf joins يَٰٓأَيُّهَا where the sharḥ
    // writes يَا أَيُّهَا as two words. Dropping spaces entirely removes that
    // whole class of mismatch, and substring search does not need them.
    .replace(/\s+/g, '');

  for (const [uthmani, common] of ORTHOGRAPHIC_WAW) {
    folded = folded.split(uthmani).join(common);
  }
  return folded;
}

/**
 * The closed set of words the muṣḥaf spells with an orthographic wāw that the
 * sharḥ writes with an alef: ٱلصَّلَوٰة against الصلاة, ٱلزَّكَوٰة against
 * الزكاة, ٱلۡحَيَوٰة against الحياة.
 *
 * This cannot be done by pattern. In ٱلصَّلَوٰة the wāw is silent, but in
 * ٱلسَّمَٰوَٰت it is a real consonant the sharḥ also writes — both are "wāw
 * followed by dagger alef", so only the word tells them apart. The list is
 * short, closed, and covers the words that actually recur.
 *
 * Applied to both sides. It is one-directional and idempotent, so running it
 * over ordinary sharḥ text changes nothing.
 */
const ORTHOGRAPHIC_WAW: [uthmani: string, common: string][] = [
  ['صلوه', 'صله'], // صلوه -> صله
  ['زكوه', 'زكه'], // زكوه -> زكه
  ['حيوه', 'حيه'], // حيوه -> حيه
  ['مشكوه', 'مشكه'], // مشكوه -> مشكه
  ['نجوه', 'نجه'], // نجوه -> نجه
  ['غدوه', 'غده'], // غدوه -> غده
  ['ربوا', 'ربو'], // ربوا -> ربو
];

/** A word of a text, folded by `quranFold`, with its offsets in the text. */
export interface MushafWord {
  folded: string;
  start: number;
  end: number;
}

// A word for `mushafWords`: a run of Arabic letters (ٱ included), their marks
// and tatweel. Anything else, punctuation, a digit or a bracket, ends a word,
// so «سبحانه:)» and «الآية٤٠» give their letters alone. Escapes, as above.
const MUSHAF_WORD =
  /[\u0621-\u064A\u0671\u0640\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u08D3-\u08FF]+/g;

/**
 * The words of a text as `quranFold` folds each, with their offsets: what a
 * quotation and a verse are compared by, word for word (retrieval/verseFit.ts,
 * FOUND_ISSUES 119). `quranFold` itself drops every space, which suits a
 * substring search over the whole muṣḥaf but cannot say which words two texts
 * share.
 *
 * One word boundary is mended here, the one `quranFold` names: the muṣḥaf
 * writes the vocative يَٰٓأَيُّهَا as one word where the sharḥ writes يا أيها as
 * two. A «يا» standing alone is joined to the word after it, on both sides, so
 * the two agree; «أي» («that is»), which folds to the same letter, is not.
 * A word that folds to nothing (a lone alef or alef maqṣūra, as a piece cut
 * from «تعالى» leaves one) is kept with an empty fold, so the words around
 * it are placed as they stand and it is not left out of a segment's place
 * (FOUND_ISSUES 122).
 */
export function mushafWords(text: string): MushafWord[] {
  const words: MushafWord[] = [];
  let vocative = false;
  for (const match of text.matchAll(MUSHAF_WORD)) {
    const folded = quranFold(match[0]);
    const start = match.index ?? 0;
    const end = start + match[0].length;
    const previous = words[words.length - 1];
    if (vocative && previous && folded !== '') {
      previous.folded += folded;
      previous.end = end;
    } else {
      words.push({ folded, start, end });
    }
    vocative = !vocative && normalize(match[0]) === 'يا';
  }
  return words;
}

/**
 * The share of a text's letters that carry a vowel mark (fatḥa to sukūn,
 * tanwīn included), from 0 to 1. A sharḥ printed with its verses vocalised
 * and its commentary bare tells the two apart by this: in the owner's Riyāḍ
 * sharḥ a quoted verse runs at 0.7–0.9 and the commentary under 0.1
 * (FOUND_ISSUES 121).
 */
export function vocalisation(text: string): number {
  const letters = text.match(/[\u0621-\u064A\u0671]/g)?.length ?? 0;
  if (letters === 0) return 0;
  return (text.match(/[\u064B-\u0652]/g)?.length ?? 0) / letters;
}

/**
 * The harakāt, and only them: tanwīn (U+064B–U+064D), fatḥa, ḍamma, kasra
 * (U+064E–U+0650), shadda (U+0651), sukūn (U+0652), and the dagger alif
 * (U+0670), which vowelled print writes in هٰذا and ذٰلك. What Reading mode's
 * machine vowelling may add. Narrower than DIACRITICS on purpose (the step 8
 * review): that class also holds the honorific signs (ؑ ؓ), the Qurʾānic
 * pause marks and ۞ ۩, the small wāw and yāʾ, and the combining hamza and
 * madda, and a vowelling that adds any of those has written something.
 */
const HARAKAT = /[\u064B-\u0652\u0670]/g;
/** One haraka (no `g` flag), for testing a single character. */
const HARAKA = /[\u064B-\u0652\u0670]/;
/** The short vowels and sukūn: a letter carries one of them at most. */
const VOWEL = /[\u064B-\u0650\u0652]/;

/**
 * A text's letters with its harakāt taken away, for Reading mode's machine
 * vowelling check (translation/tashkil.ts): Unicode NFC first, so a hamza or
 * madda written as a combining mark becomes the letter it composes (ا +
 * U+0654 is أ; where nothing composes, as on ى, the mark stays and counts as
 * a letter); then HARAKAT removed, and only those; then each run of
 * whitespace made one space. Nothing else is folded — unlike `normalize`,
 * tatweel, hamza seats, alif forms, alif maqṣūra and tāʾ marbūṭa stay as
 * written, and every mark that is not a haraka is compared as a letter,
 * because a vowelling that changes or adds any of them has changed the text,
 * not vowelled it.
 */
export function withoutHarakat(text: string): string {
  return text.normalize('NFC').replace(HARAKAT, '').replace(/\s+/g, ' ').trim();
}

/**
 * A text as its letters, each with the harakāt written on it: NFC, whitespace
 * runs as one space, each character that is not a haraka a unit and the
 * harakāt after it its marks (a haraka with no letter before it is dropped, as
 * `withoutHarakat` drops it, so the two count the same letters). What machine
 * vowelling's second check compares: the marks the paragraph already has.
 */
export function harakatByLetter(text: string): { letter: string; marks: string }[] {
  const units: { letter: string; marks: string }[] = [];
  for (const char of text.normalize('NFC').replace(/\s+/g, ' ').trim()) {
    const last = units[units.length - 1];
    if (HARAKA.test(char)) {
      if (last) last.marks += char;
    } else {
      units.push({ letter: char, marks: '' });
    }
  }
  return units;
}

/** How many short vowels or sukūns a letter's marks hold: more than one is two readings at once. */
export function vowelsIn(marks: string): number {
  return [...marks].filter((mark) => VOWEL.test(mark)).length;
}

/**
 * An Arabic letter, for comparing two copies of a text letter by letter: the
 * hamza and the letters (U+0621–U+063A, U+0641–U+064A) and the extended
 * letters (U+0671–U+06D3, ٱ among them). Not tatweel, not a digit, a space or
 * punctuation, and not a mark: two copies of a ḥadīth punctuate and space it
 * differently, and that is not a difference in its words.
 */
const ARABIC_LETTER = /[ء-غف-يٱ-ۓ]/;

/** A text cut into units: a character and the harakāt written after it. */
function harakatUnits(text: string): { char: string; marks: string }[] {
  const units: { char: string; marks: string }[] = [];
  for (const char of text.normalize('NFC')) {
    const last = units[units.length - 1];
    if (HARAKA.test(char) && last) last.marks += char;
    else units.push({ char, marks: '' });
  }
  return units;
}

export type HarakatTransfer = { ok: true; text: string } | { ok: false; reason: string };

/**
 * `target` with the harakāt `source` writes on the same letters: a card's
 * ḥadīth matn vowelled from the collection it was found in
 * (translation/cardVowelling.ts, docs/plans/reading-vowels.md D4), a card's
 * prose from its paragraph's machine vowelling (D7).
 *
 * Only when `target`'s letters (ARABIC_LETTER: no spaces, punctuation,
 * digits, tatweel or marks) are one unbroken run of `source`'s, each the same
 * letter — the comparison the owner asked for, "with harakāt stripped,
 * identical" — and every haraka `target` already has is on the same letter
 * in `source`. The result is `target` as it is written — its own spacing,
 * punctuation and letters — with each letter's harakāt taken from `source`;
 * nothing but harakāt (HARAKAT) is added. When the run occurs more than once
 * in `source` and the occurrences are vowelled differently, nothing is
 * chosen.
 */
export function transferHarakat(target: string, source: string): HarakatTransfer {
  const into = harakatUnits(target);
  const from = harakatUnits(source).filter((unit) => ARABIC_LETTER.test(unit.char));
  const wanted = into.filter((unit) => ARABIC_LETTER.test(unit.char)).map((unit) => unit.char).join('');
  if (wanted === '') return { ok: false, reason: 'it has no Arabic letters' };
  const letters = from.map((unit) => unit.char).join('');
  const at = letters.indexOf(wanted);
  if (at === -1) return { ok: false, reason: 'its letters are not the source’s' };
  // Another occurrence of the same letters that the source vowels otherwise:
  // which one the card quotes cannot be told.
  for (let again = letters.indexOf(wanted, at + 1); again !== -1; again = letters.indexOf(wanted, again + 1)) {
    for (let k = 0; k < wanted.length; k++) {
      if (from[at + k]!.marks !== from[again + k]!.marks) {
        return { ok: false, reason: 'its letters stand more than once in the source, vowelled differently' };
      }
    }
  }
  let next = at;
  let text = '';
  for (const unit of into) {
    if (!ARABIC_LETTER.test(unit.char)) {
      text += unit.char + unit.marks;
      continue;
    }
    const marks = from[next++]!.marks;
    for (const mark of unit.marks) {
      if (!marks.includes(mark)) return { ok: false, reason: 'it has harakāt the source does not' };
    }
    text += unit.char + marks;
  }
  return { ok: true, text };
}

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';

/** "٦٨١" → 681. Returns null if the string holds no digits. */
export function parseArabicNumber(input: string): number | null {
  let out = '';
  for (const ch of input) {
    const idx = ARABIC_INDIC.indexOf(ch);
    if (idx >= 0) out += String(idx);
    else if (ch >= '0' && ch <= '9') out += ch;
  }
  return out.length ? Number(out) : null;
}

/**
 * The Extended Arabic-Indic digits (U+06F0–06F9), which a Persian or Urdu
 * keyboard types where an Arabic one types ٠–٩. Most of them look the same as
 * ٠–٩ (four, five and six are drawn differently), but every one is a different
 * code point, so a number typed on one keyboard does not equal the same number
 * typed on the other.
 */
const EXTENDED_ARABIC_INDIC = '۰۱۲۳۴۵۶۷۸۹';

/**
 * Every digit written in Western 0–9: Arabic-Indic (٠–٩) and Extended
 * Arabic-Indic (۰–۹) digits are replaced one for one; everything else is left
 * as it was. A tablet's keyboards type any of the three, mixed within one
 * number when the user switches keyboard halfway, and a page number must mean
 * the same thing whichever was used.
 *
 * Kept apart from `parseArabicNumber` on purpose (the UI feedback plan, Q9):
 * that one feeds the Shamela parsers, and teaching it the Extended digits is a
 * parsing change to judge on real pages, not a side effect of the page query.
 */
export function foldDigits(input: string): string {
  let out = '';
  for (const ch of input) {
    let digit = ARABIC_INDIC.indexOf(ch);
    if (digit < 0) digit = EXTENDED_ARABIC_INDIC.indexOf(ch);
    out += digit >= 0 ? String(digit) : ch;
  }
  return out;
}

/**
 * A page asked for by number in the reader's Search box, or null when the
 * query is not one.
 *
 * Only the **whole** query counts, in one of these forms (the owner's answer
 * to Q7 of docs/plans/ui-feedback.md): `N`; `ص N` or `صN`; `ج V ص N` in
 * either order, with or without spaces; and `V/N`. Digits may come from any
 * of the three sets, mixed (`foldDigits`). `page` is the printed page (ص),
 * `volume` the part (ج) when one was typed.
 *
 * A number inside a phrase is not a page: "باب 12" or "12 حديث" is a search
 * for words that a Shamela book really holds, and so is anything this does
 * not recognise ("ج2" alone names a part, not a page; "1.5" is not a page
 * number). Search still runs the text search for a page query too, because
 * "١٢" is also a footnote marker and a cited page in the text; the page rows
 * come first and the text results under them (Q6).
 */
export function readPageQuery(input: string): { volume: number | null; page: number } | null {
  const query = foldDigits(input).trim();
  let match = /^(\d+)$/.exec(query);
  if (match) return { volume: null, page: Number(match[1]) };
  match = /^ص\s*(\d+)$/.exec(query);
  if (match) return { volume: null, page: Number(match[1]) };
  match = /^ج\s*(\d+)\s*ص\s*(\d+)$/.exec(query);
  if (match) return { volume: Number(match[1]), page: Number(match[2]) };
  match = /^ص\s*(\d+)\s*ج\s*(\d+)$/.exec(query);
  if (match) return { volume: Number(match[2]), page: Number(match[1]) };
  match = /^(\d+)\s*\/\s*(\d+)$/.exec(query);
  if (match) return { volume: Number(match[1]), page: Number(match[2]) };
  return null;
}

/** 681 → "٦٨١". Used for the ج/ص margin so the reader stays in Arabic numerals. */
export function toArabicNumerals(value: number): string {
  return String(value).replace(/[0-9]/g, (d) => ARABIC_INDIC[Number(d)]);
}

/** The variants that `normalize` folds together, inverted. */
const VARIANTS: Record<string, string> = {
  ا: 'اأإآٱ',
  ي: 'يىئ',
  ه: 'هة',
  و: 'وؤ',
};

/**
 * The marks a letter may carry in display text, as the body of a character
 * class (`[${DISPLAY_MARK_CLASS}]`, or `[^${DISPLAY_MARK_CLASS}]` for anything
 * else). Exported with `markedPattern` for a rule that counts printed letters,
 * so that a vowelled text is measured as a bare one is: a letter is one
 * character outside the class followed by any marks in it, which can be read
 * only one way, so a failing match does not backtrack over the ways of
 * dividing a run of marks.
 *
 * Every mark `normalize` removes, and tatweel. Until FOUND_ISSUES 89 this left
 * out U+0610–U+061A (the small high signs, the honorific signs among them)
 * and U+08D3–U+08FF (Arabic Extended-A, where Ḥafṣ Uthmānī writes its open
 * tanwīn), so a search hit whose text carried one was found in
 * `Block.normalized` and not located in the display text, and such a mark
 * inside a takhrīj or isnād formula kept `stripApparatus` from matching it.
 * None of the owner's seven imported books holds one (measured 2026-12-02);
 * a muṣḥaf text or another edition may.
 */
export const DISPLAY_MARK_CLASS = '\\u0610-\\u061A\\u064B-\\u065F\\u0670\\u06D6-\\u06ED\\u08D3-\\u08FF\\u0640';
const MARKS = `[${DISPLAY_MARK_CLASS}]*`;

/**
 * Regular-expression source (for a `u` RegExp) that finds `written` in display
 * text with any marks on its letters: each letter matches as written, followed
 * by whatever marks of `DISPLAY_MARK_CLASS` it carries, and a space is any run
 * of whitespace. Unlike `findInDisplayText`'s pattern it folds no letter
 * variants: a rule that names «أن» keeps meaning «أن», not also the «ان» at the
 * end of «كان».
 *
 * For a rule written in bare letters that must also match printed, vowelled
 * text, so it is never a regex over diacritics: `stripApparatus`
 * (retrieval/sharh.ts) missed «رَوَاهُ» because its patterns were literal bare
 * letters (FOUND_ISSUES 75).
 */
export function markedPattern(written: string): string {
  return [...written].map((char) => (char === ' ' ? '\\s+' : escapeRegex(char) + MARKS)).join('');
}

/**
 * Locate a normalized query inside *display* text, returning offsets into the
 * display string.
 *
 * Search matches against Block.normalized, but the reader has to highlight the
 * match in Block.text, which still carries every harakah. Rather than keeping a
 * position map between the two, this rebuilds the query as a pattern that
 * tolerates the marks and letter variants normalization removed.
 */
export function findInDisplayText(
  text: string,
  normalizedQuery: string,
): [start: number, end: number] | null {
  if (!normalizedQuery) return null;

  const pattern = [...normalizedQuery]
    .map((char) => {
      if (char === ' ') return '\\s+';
      const set = VARIANTS[char];
      const atom = set ? `[${set}]` : escapeRegex(char);
      return atom + MARKS;
    })
    .join('');

  const match = new RegExp(MARKS + pattern, 'u').exec(text);
  return match ? [match.index, match.index + match[0].length] : null;
}

function escapeRegex(char: string): string {
  return char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Collapse whitespace without touching any letter or mark. Safe on display text. */
export function tidyWhitespace(input: string): string {
  return input.replace(/[ \t ]+/g, ' ').replace(/ ?\n ?/g, '\n').trim();
}

/**
 * The honorifics a source writes as one presentation-form character where
 * another edition writes the words: ﷺ for «صلى الله عليه وسلم».
 *
 * Built from turath.io's book file of 9260 (fixtures/sources/turath/
 * file-books-v3-9260.json): these are every honorific ligature its 3,784
 * pages use, eighteen of them, by Unicode name. Expanded, its pages match the
 * import of the same book from shamela.ws, which writes the words (check V,
 * "turath"). Shamela's own text writes most honorifics out, but not all:
 * the crawled Usd al-Ghāba (1110) and Fatḥ al-Bārī (1673) carry ﷿ 493 and
 * 488 times and ﷾ 9 and 206 times (FOUND_ISSUES 224); turath's has the
 * ligatures on most pages.
 * The ornate parentheses ﴾﴿ it puts round Qurʾān are not here: they are
 * brackets, and the letter folds drop them like any other.
 *
 * A ligature missing from this list makes a quotation that crosses it fail
 * the word-for-word check and be left off a card; it never makes one match
 * wrongly.
 */
export const HONORIFIC_LIGATURES: readonly (readonly [string, string])[] = [
  ['ﷺ', 'صلى الله عليه وسلم'], // SALLALLAHOU ALAYHE WASALLAM
  ['﵌', 'صلى الله عليه وآله وسلم'], // SALLALLAAHU ALAYHI WAAALIHEE WA-SALLAM
  ['ﷻ', 'جل جلاله'], // JALLAJALALOUHOU
  ['﷿', 'عز وجل'], // AZZA WA JALL
  ['﷾', 'سبحانه وتعالى'], // SUBHAANAHU WA TAAALAA
  ['﵎', 'تبارك وتعالى'], // TABAARAKA WA-TAAALAA
  ['﵀', 'رحمه الله'], // RAHIMAHU ALLAAH
  ['﵏', 'رحمهم الله'], // RAHIMAHUM ALLAAH
  ['﵁', 'رضي الله عنه'], // RADI ALLAAHU ANH
  ['﵂', 'رضي الله عنها'], // RADI ALLAAHU ANHAA
  ['﵃', 'رضي الله عنهم'], // RADI ALLAAHU ANHUM
  ['﵄', 'رضي الله عنهما'], // RADI ALLAAHU ANHUMAA
  ['﵅', 'رضي الله عنهن'], // RADI ALLAAHU ANHUNNA
  ['﵇', 'عليه السلام'], // ALAYHI AS-SALAAM
  ['﵈', 'عليهم السلام'], // ALAYHIM AS-SALAAM
  ['﵉', 'عليهما السلام'], // ALAYHIMAA AS-SALAAM
  ['﵊', 'عليه الصلاة والسلام'], // ALAYHI AS-SALAATU WAS-SALAAM
  ['﵍', 'عليها السلام'], // ALAYHAA AS-SALAAM
];

const HONORIFIC_WORDS = new Map(HONORIFIC_LIGATURES);
const HONORIFIC_CHARS = new RegExp(`[${HONORIFIC_LIGATURES.map(([ligature]) => ligature).join('')}]`, 'g');

/**
 * A block's search index (Block.normalized): `normalize` over the text with
 * its honorific ligatures written out, so «رضي الله عنه» typed into search
 * finds a book imported from turath.io, which writes ﵁. Shamela's text writes
 * most of them out, so for most crawled blocks this is `normalize` exactly;
 * one holding ﷿ or ﷾ is expanded too (FOUND_ISSUES 224).
 */
export function blockSearchText(text: string): string {
  return normalize(expandHonorifics(text));
}

/**
 * `text` cut where it holds an honorific ligature: each piece is either plain
 * text, or one ligature character with the words to show in its place (with
 * the spaces `expandHonorifics` would put round them). For a display that
 * must keep the text's own characters in the page — the reader's blocks,
 * whose selection offsets count characters (ui/reader/BlockText.tsx) — while
 * showing the words.
 */
export function honorificPieces(
  text: string,
  /**
   * The characters either side of `text` in the whole, when `text` is one
   * piece of a longer run (BlockText draws a block in segments): a ligature
   * at a piece's edge is spaced by its real neighbour, so «هريرة» ending one
   * segment and «﵁» opening the next still read «هريرة رضي الله عنه».
   */
  around: { before?: string; after?: string } = {},
): { text: string; words?: string }[] {
  const pieces: { text: string; words?: string }[] = [];
  let last = 0;
  for (const match of text.matchAll(HONORIFIC_CHARS)) {
    const offset = match.index;
    if (offset > last) pieces.push({ text: text.slice(last, offset) });
    const previous = offset > 0 ? text[offset - 1] : around.before;
    const before = previous !== undefined && !/\s/.test(previous) ? ' ' : '';
    const next = text[offset + match[0].length] ?? around.after;
    const after = next !== undefined && /[\p{L}\p{N}]/u.test(next) ? ' ' : '';
    pieces.push({ text: match[0], words: before + (HONORIFIC_WORDS.get(match[0]) ?? match[0]) + after });
    last = offset + match[0].length;
  }
  if (last < text.length) pieces.push({ text: text.slice(last) });
  return pieces;
}

/**
 * `text` with every honorific ligature written out as its words, a space put
 * between them and a neighbouring letter where the source had none, so «النبي ﷺ قال»
 * and «النبيﷺقال» both read «النبي صلى الله عليه وسلم قال». Safe on display
 * text: nothing else is touched.
 */
export function expandHonorifics(text: string): string {
  return text.replace(HONORIFIC_CHARS, (ligature, offset: number) => {
    const words = HONORIFIC_WORDS.get(ligature) ?? ligature;
    const before = offset > 0 && !/\s/.test(text[offset - 1]) ? ' ' : '';
    const next = text[offset + ligature.length];
    const after = next !== undefined && /[\p{L}\p{N}]/u.test(next) ? ' ' : '';
    return before + words + after;
  });
}
