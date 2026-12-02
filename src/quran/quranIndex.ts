import { quranFold } from '../lib/arabic';
import { surahName } from '../shamela/quranRefs';
import { recordRetrieval } from '../services/retrievalLog';

// `quranFold`, the fold for matching a quotation against the muṣḥaf, is in
// lib/arabic.ts with its reasons, moved there unchanged with FOUND_ISSUES 119
// so that retrieval/ can fold a verse's text without importing quran/ (which
// imports retrieval/narrator; the layer check forbids the cycle). It is
// exported from here as well, for the callers that have always found it here.
export { quranFold };

// The bundled Qurʾān, indexed for substring matching.
//
// This is what makes verse identification deterministic, free, and offline: a
// quoted span is resolved by looking it up locally, not by asking a model what
// it thinks the reference is.
//
// The trick is the corpus string. All 6,236 āyāt are normalized with the *same*
// function block search uses, then joined with single spaces. A quotation is
// then just an indexOf into that string — and because consecutive āyāt are
// joined by a space, a quotation spanning several āyāt matches in exactly the
// same way as one inside a single āyah, with no special case.
//
// Normalization is what makes this work at all. The sharḥ's orthography differs
// from the muṣḥaf's — ٱ vs ا, different harakāt, sometimes ى for ي — and folding
// both sides removes every one of those differences.

export interface AyahRef {
  surah: number;
  ayah: number;
}

/** A run of agreement between a folded query and the corpus. */
export interface LocatedRun {
  queryFrom: number;
  queryTo: number;
  corpusFrom: number;
  corpusTo: number;
  ambiguous: boolean;
  /**
   * Every run whose core is as long as this one's (`keptLength`), this one,
   * the one that keeps most, first: the other places the words stand when
   * `ambiguous`. A tie may keep fewer of the book's words (it lacks a short
   * edge word this one has), so not every tie holds all of them; the caller
   * keeps only those that do. Read by detectEntities to join a quotation
   * split by one word of other spelling (FOUND_ISSUES 145).
   */
  ties: { queryFrom: number; queryTo: number; corpusFrom: number; corpusTo: number }[];
}

export interface QuranMatch {
  /** First āyah of the match. */
  start: AyahRef;
  /** Last āyah — equal to `start` for a quotation inside one āyah. */
  end: AyahRef;
  /** "2:255" or "2:255-2:257". */
  reference: string;
  /** Uthmānī text of the matched āyāt, joined. */
  textUthmani: string;
  quality: 'exact' | 'partial';
}

/**
 * Below this many normalized characters a quotation is not specific enough to
 * resolve. "الله" appears in over two thousand āyāt; marking it would produce an
 * affordance that means nothing.
 */
const MIN_MATCH_LENGTH = 11;

/** Shortest run of words accepted as a quotation. Below this it is noise. */
export const MIN_MATCH_WORDS = 4;

/**
 * Length of the anchor key used to find candidate positions in the corpus.
 *
 * The amendment specifies 4-word shingles. Word shingles do not survive this
 * text: the muṣḥaf joins يَٰٓأَيُّهَا into one word where the sharḥ writes
 * يَا أَيُّهَا as two, so the same phrase yields shingles of different arity on
 * the two sides and never matches. The key here is instead a fixed run of
 * *folded characters* taken at each word start. Word boundaries inside a run
 * stop mattering, while anchoring at word starts keeps the index small — one
 * entry per Qurʾānic word, about 78,000 in total.
 */
const ANCHOR_CHARS = 8;

/** A book word this short once folded is left out of a tie's comparison at a run's edge (`keptLength`). */
const SHORT_EDGE_WORD = 2;

/**
 * What follows a word's last letter in its fold. It was U+200F, at the end of
 * 820 āyāt, until the fold dropped that mark (FOUND_ISSUES 140); measured
 * then, nothing else in the bundled muṣḥaf leaves a non-letter in a fold, so
 * the word end this finds is now the fold's own. Kept as a guard for another
 * edition.
 */
const TRAILING_NON_LETTERS = /[^\u0621-\u064A]+$/;

/** Before a quoted verse's first letter: brackets, quotation marks, spaces (kept as the card has them). */
const QUOTE_LEAD = /^[^\u0621-\u063A\u0641-\u064A\u0671-\u06D3]*/;
/** After its last letter and that letter's marks: brackets, punctuation, spaces. */
const QUOTE_TRAIL = /[^\u0621-\u063A\u0641-\u065F\u0670-\u06D3\u06D6-\u06ED]*$/;
/** A mark that belongs to the letter before it: harakāt, the muṣḥaf's small letters and signs. */
const ATTACHED_MARK = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/;

/**
 * The start of a muṣḥaf word, as long as the fold of what is kept is
 * `wanted`: the most of the word that folds to it (so the marks of its last
 * letter stay on it). Null when no cut folds to it.
 */
function cutWordEnd(word: string, wanted: string): string | null {
  for (let k = word.length; k > 0; k--) {
    if (quranFold(word.slice(0, k)) === wanted) return word.slice(0, k);
  }
  return null;
}

/**
 * The end of a muṣḥaf word, as long as the fold of what is kept is
 * `wanted`, cut before a letter (never between a letter and its marks): the
 * most of the word that folds to it, so a silent alif the fold drops before
 * the first letter kept (ٱ in ٱلۡكِتَٰبِ) stays. Null when no cut folds to it.
 */
function cutWordStart(word: string, wanted: string): string | null {
  for (let k = 0; k < word.length; k++) {
    if (ATTACHED_MARK.test(word[k]!)) continue;
    if (quranFold(word.slice(k)) === wanted) return word.slice(k);
  }
  return null;
}

export class QuranIndex {
  readonly edition: string;
  private readonly ayat: string[];
  private readonly counts: number[];
  /** Flat index of the first āyah of each sūrah. */
  private readonly surahStart: number[];
  /** All āyāt, folded and run together. */
  private readonly corpus: string;
  /** Character offset of each āyah within `corpus`. */
  private readonly offsets: number[];
  /** Folded-character anchor at each word start -> corpus positions. */
  private readonly anchors = new Map<string, number[]>();
  /** 1 at each corpus position where a word of the muṣḥaf ends. */
  private readonly wordEnds: Uint8Array;
  /** 1 at each corpus position where a word of the muṣḥaf starts. */
  private readonly wordStarts: Uint8Array;
  /**
   * Every word of the muṣḥaf as written, with its folded span in `corpus`, in
   * order: what `vowelledQuote` maps a matched run back onto. A sign written
   * apart, whose fold is empty, has an empty span.
   */
  private readonly words: { from: number; to: number; text: string }[] = [];

  constructor(bundle: { edition: string; counts: number[]; ayat: string[] }) {
    this.edition = bundle.edition;
    this.ayat = bundle.ayat;
    this.counts = bundle.counts;

    this.surahStart = [];
    let running = 0;
    for (const count of bundle.counts) {
      this.surahStart.push(running);
      running += count;
    }

    this.offsets = new Array(this.ayat.length);
    const parts: string[] = new Array(this.ayat.length);
    let cursor = 0;
    for (let i = 0; i < this.ayat.length; i++) {
      const text = quranFold(this.ayat[i]);
      parts[i] = text;
      this.offsets[i] = cursor;
      cursor += text.length;
    }
    // Joined with nothing: the fold has already removed every space, so
    // consecutive āyāt run together and a quotation spanning several of them
    // matches exactly as one inside a single āyah does.
    this.corpus = parts.join('');

    // Anchor index. Each Qurʾānic word contributes the folded characters that
    // begin at it, so a quotation can be located from any word it starts on
    // without scanning the corpus.
    let position = 0;
    this.wordEnds = new Uint8Array(this.corpus.length + 1);
    this.wordStarts = new Uint8Array(this.corpus.length + 1);
    for (const ayah of this.ayat) {
      for (const word of ayah.split(/\s+/)) {
        const folded = quranFold(word);
        if (word !== '') this.words.push({ from: position, to: position + folded.length, text: word });
        if (folded.length === 0) continue;
        this.wordStarts[position] = 1;
        const key = this.corpus.slice(position, position + ANCHOR_CHARS);
        if (key.length === ANCHOR_CHARS) {
          const bucket = this.anchors.get(key);
          if (bucket) bucket.push(position);
          else this.anchors.set(key, [position]);
        }
        // A word ends after its last letter as well as after the fold: 820 āyāt
        // of the bundled muṣḥaf end with an invisible U+200F after an open
        // tanwīn, which the fold kept, and a quotation ends on the letters.
        // Since FOUND_ISSUES 140 the fold drops that mark, so the two ends are
        // one place; the first is kept for any other trailing non-letter.
        this.wordEnds[position + folded.replace(TRAILING_NON_LETTERS, '').length] = 1;
        position += folded.length;
        this.wordEnds[position] = 1;
      }
    }
  }

  /**
   * The last end of a muṣḥaf word at or before `corpusTo`.
   *
   * A run is found from an anchor, a word start of the muṣḥaf, and `locate`
   * extends it letter by letter both ways, so its end can stop inside a
   * word. The corpus runs one āyah into the next with no space, so a
   * quotation followed by a word that begins with the next āyah's first
   * letter — «(آل عمران: …)», whose «آل» folds to «ل», before «ٱلَّذِينَ» —
   * ran one letter into that āyah, and the reference took it in
   * (FOUND_ISSUES 130); a run whose last book word matched only the opening
   * of a muṣḥaf word («لا» against «لَمۡ») was a quotation that is not there.
   * detectEntities rounds the run's end down to here before it rounds to
   * the book's words.
   *
   * The start is not rounded the same way, on purpose: a book quoting a verse
   * routinely leaves off a word's prefix — «كلمة الله هي العليا» for 9:40's
   * «وَكَلِمَةُ ٱللَّهِ هِيَ ٱلۡعُلۡيَا» — and rounding the start up to a whole word
   * dropped such quotations under the four-word floor (measured over the
   * comparison's cards, 2026-11-30). A start that reaches back into the tail
   * of the previous āyah is a different case: it moves to the next āyah
   * (`ayahTailEnd`, FOUND_ISSUES 139).
   */
  wholeWordEnd(corpusTo: number): number {
    let end = Math.min(corpusTo, this.wordEnds.length - 1);
    while (end > 0 && this.wordEnds[end] === 0) end--;
    return end;
  }

  /**
   * The fold of the one muṣḥaf word that lies between `corpusTo` (the end of
   * a word) and `corpusFrom` (the start of the next), or null when they are
   * not the two edges of exactly one word.
   */
  oneWordBetween(corpusTo: number, corpusFrom: number): string | null {
    if (corpusFrom <= corpusTo || corpusFrom > this.corpus.length) return null;
    if (this.wordStarts[corpusTo] !== 1 || this.wordEnds[corpusFrom] !== 1) return null;
    for (let at = corpusTo + 1; at < corpusFrom; at++) if (this.wordStarts[at] === 1) return null;
    return this.corpus.slice(corpusTo, corpusFrom);
  }

  /**
   * Where the next āyah starts, when `corpusFrom` lies inside the last word
   * of an āyah rather than at a word's start; null otherwise.
   *
   * `locate` extends a run back letter by letter, and the corpus runs one
   * āyah into the next, so a book word before a quotation whose letters end
   * the previous āyah is taken in: «عقوبة عاد (إِرَمَ ذَاتِ الْعِمَادِ …)», where
   * «عاد» folds to «عد», the end of 89:6's «بِعَادٍ», came out as 89:6–89:8
   * with «عاد» tinted (FOUND_ISSUES 139). A start inside a word elsewhere is
   * kept: a book leaves off a word's prefix — «كلمة الله هي العليا» for
   * 9:40's «وَكَلِمَةُ ٱللَّهِ» — and that is how such a quotation is found.
   * Only the last word of an āyah is the tail of something the book did not
   * quote.
   */
  ayahTailEnd(corpusFrom: number): number | null {
    if (corpusFrom <= 0 || corpusFrom >= this.corpus.length || this.wordStarts[corpusFrom] === 1) return null;
    let next = corpusFrom + 1;
    while (next < this.corpus.length && this.wordStarts[next] !== 1) next++;
    if (next >= this.corpus.length) return null;
    return this.offsets[this.ayahAtCharOffset(next)] === next ? next : null;
  }

  get ayahCount(): number {
    return this.ayat.length;
  }

  /** Flat index -> surah:ayah. */
  refAt(flatIndex: number): AyahRef {
    let surah = 0;
    // 114 entries; a linear scan is faster than the branch cost of a binary
    // search and is called at most twice per match.
    while (surah + 1 < this.surahStart.length && this.surahStart[surah + 1] <= flatIndex) {
      surah++;
    }
    return { surah: surah + 1, ayah: flatIndex - this.surahStart[surah] + 1 };
  }

  /** Flat indices covered by a reference like "2:255" or "2:255-2:257". */
  flatRangeOf(reference: string): [start: number, end: number] | null {
    const parts = reference.split('-');
    const first = this.parseRef(parts[0]);
    if (first === -1) return null;
    const last = parts[1] ? this.parseRef(parts[1]) : first;
    return [first, last === -1 ? first : last];
  }

  private parseRef(text: string): number {
    const match = /^(\d+):(\d+)$/.exec(text.trim());
    if (!match) return -1;
    return this.flatIndexOf(Number(match[1]), Number(match[2]));
  }

  /** surah:ayah -> flat index, or -1 if out of range. */
  flatIndexOf(surah: number, ayah: number): number {
    if (surah < 1 || surah > 114) return -1;
    if (ayah < 1 || ayah > this.counts[surah - 1]) return -1;
    return this.surahStart[surah - 1] + ayah - 1;
  }

  textOf(surah: number, ayah: number): string | null {
    const index = this.flatIndexOf(surah, ayah);
    return index === -1 ? null : this.ayat[index];
  }

  private ayahAtCharOffset(charOffset: number): number {
    let low = 0;
    let high = this.offsets.length - 1;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (this.offsets[mid] <= charOffset) low = mid;
      else high = mid - 1;
    }
    return low;
  }

  /**
   * Resolve a quotation. `quoted` is raw display text; it is normalized here so
   * callers cannot accidentally use a different fold.
   *
   * Returns null when the quotation is too short to be specific, or when it
   * does not appear in the text at all — in which case the caller marks it
   * unresolved and leaves it unmarked rather than guessing.
   */
  match(quoted: string): QuranMatch | null {
    const needle = quranFold(quoted);
    if (needle.length < MIN_MATCH_LENGTH) return null;

    const first = this.corpus.indexOf(needle);
    if (first === -1) return null;

    // More than one occurrence means the quotation is real but ambiguous —
    // a formula repeated across sūrahs, for instance. Record the first and
    // mark it partial rather than asserting a reference that may be wrong.
    const second = this.corpus.indexOf(needle, first + 1);

    const startIndex = this.ayahAtCharOffset(first);
    const endIndex = this.ayahAtCharOffset(first + needle.length - 1);

    const start = this.refAt(startIndex);
    const end = this.refAt(endIndex);

    return {
      start,
      end,
      reference:
        startIndex === endIndex
          ? `${start.surah}:${start.ayah}`
          : `${start.surah}:${start.ayah}-${end.surah}:${end.ayah}`,
      textUthmani: this.ayat.slice(startIndex, endIndex + 1).join(' '),
      quality: second === -1 ? 'exact' : 'partial',
    };
  }

  /**
   * Locate a folded query in the corpus, anchored at one of its word starts,
   * and extend the agreement greedily in both directions.
   *
   * This is what makes detection independent of delimiters: the caller slides
   * over a block's words and asks this, so a verse woven into the commentary
   * with no delimiters at all is found on the strength of its content. A
   * citation like (التوبة: ١٢٣) is excluded with no special case, because it is
   * a reference rather than verse text and simply is not in the corpus.
   */
  locate(folded: string, anchorAt: number, bookWordEdges?: Uint8Array): LocatedRun | null {
    const key = folded.slice(anchorAt, anchorAt + ANCHOR_CHARS);
    if (key.length < ANCHOR_CHARS) return null;

    const candidates = this.anchors.get(key);
    if (!candidates) return null;

    let best: LocatedRun | null = null;
    let bestLength = 0;
    let tiedAtBest = 0;
    let bestRaw = 0;
    let bestKept = 0;

    for (const position of candidates) {
      let forwardQuery = anchorAt;
      let forwardCorpus = position;
      while (
        forwardQuery < folded.length &&
        forwardCorpus < this.corpus.length &&
        folded[forwardQuery] === this.corpus[forwardCorpus]
      ) {
        forwardQuery++;
        forwardCorpus++;
      }

      let backQuery = anchorAt;
      let backCorpus = position;
      while (
        backQuery > 0 &&
        backCorpus > 0 &&
        folded[backQuery - 1] === this.corpus[backCorpus - 1]
      ) {
        backQuery--;
        backCorpus--;
      }

      // Compared by what the caller will keep (`keptLength`), not by the
      // letters that agree, and by its core: what is left without a book word
      // of two letters or fewer at either edge. See there. Of runs whose cores
      // tie, the one that keeps most is reported, so the entity still takes
      // in that word, and the tie is still a tie.
      const { kept, core } = this.keptLength(backQuery, forwardQuery, backCorpus, forwardCorpus, bookWordEdges);
      const run = { queryFrom: backQuery, queryTo: forwardQuery, corpusFrom: backCorpus, corpusTo: forwardCorpus };
      if (core > bestLength) {
        bestLength = core;
        bestKept = kept;
        bestRaw = forwardQuery - backQuery;
        tiedAtBest = 1;
        best = { ...run, ambiguous: false, ties: [run] };
      } else if (core === bestLength && best) {
        tiedAtBest++;
        bestRaw = Math.max(bestRaw, forwardQuery - backQuery);
        if (kept > bestKept) {
          bestKept = kept;
          best = { ...run, ambiguous: false, ties: [run, ...best.ties] };
        } else {
          best.ties.push(run);
        }
      }
    }

    // The floor is on the longest run as found among those that tie, letters
    // inside a word included, as it was on the longest run before ties were
    // counted by whole words (FOUND_ISSUES 140): so it does not depend on
    // which tied āyah comes first in the muṣḥaf. What the caller then keeps
    // is rounded and counted in words (MIN_MATCH_WORDS).
    if (!best || bestRaw < MIN_MATCH_LENGTH) return null;
    // The same wording occurring in more than one place is real but ambiguous:
    // a formula repeated across sūrahs. Report the first and say so.
    best.ambiguous = tiedAtBest > 1;
    return best;
  }

  /**
   * The letters of a run that stand in whole words on both sides: its end
   * moved back, and its start forward, until each falls at the edge of a
   * muṣḥaf word and of a book word (`bookWordEdges`: 1 at each folded
   * position where a book word starts or ends; absent, only the muṣḥaf's
   * words count). Query and corpus move together, as they agree letter for
   * letter inside the run.
   *
   * What `locate` compares candidates by. The run as found can reach a
   * letter or two into a word on either side: the book's next word agreeing
   * with the opening of the muṣḥaf's next one, or its previous word with the
   * end of the muṣḥaf's previous one. The caller keeps neither (the end is
   * rounded to whole words, `wholeWordEnd`, FOUND_ISSUES 130, then to the
   * book's words), and such letters must not make one of several equal
   * quotations the longest. «وما للظالمين من أنصار» ends 2:270, 3:192 and
   * 5:72 alike; once the fold stopped keeping U+200F at the end of 3:192 and
   * 5:72 (FOUND_ISSUES 140), a book's «ل» after it ran into 5:73's «لقد», and
   * 5:72 was reported alone, as exact. Both ends are counted, and the book's
   * words as well as the muṣḥaf's, because rounding the end to a muṣḥaf word
   * alone (tried while fixing 140) did worse: a book's «قال» before «الحمد
   * لله رب العالمين» agrees with the «ل» of 39:75's «وَقِيلَ», and 27:31 opens
   * with «أَلَّا», which folds to the one letter «ل», so the «ل» of a book word
   * after a basmala («المقدمة») completes a whole muṣḥaf word; 39:75 and 27:30
   * then each came out alone, as exact, where the code before had a tie.
   *
   * The start is rounded here and nowhere else: the run itself keeps a start
   * inside a word, which is how a quotation that leaves off «و» is found.
   *
   * `core` is `kept` without a book word of two folded letters or fewer at
   * either edge. Such a word («وما», «أو ما», «فإن», «أن», «قال», which fold to
   * two letters or one) is a whole word of the muṣḥaf in one āyah and part of
   * a word in the others, so comparing whole words alone let it decide a
   * tie: «في سبيل الله، وما», a phrase of the commentary, became 3:146,
   * exact, where it had been a tie; «بالله واليوم الآخر أن» became 9:44 (the
   * comparison of fix batch 3 against its base, book 9260). The tie is
   * decided on the words that carry the quotation.
   */
  private keptLength(
    queryFrom: number,
    queryTo: number,
    corpusFrom: number,
    corpusTo: number,
    bookWordEdges: Uint8Array | undefined,
  ): { kept: number; core: number } {
    const atBookEdge = (q: number) => !bookWordEdges || bookWordEdges[q] === 1;
    let end = queryTo;
    let endCorpus = corpusTo;
    while (end > queryFrom && (!atBookEdge(end) || this.wordEnds[endCorpus] !== 1)) {
      end--;
      endCorpus--;
    }
    let start = queryFrom;
    let startCorpus = corpusFrom;
    while (start < end && (!atBookEdge(start) || this.wordStarts[startCorpus] !== 1)) {
      start++;
      startCorpus++;
    }
    if (!bookWordEdges || end <= start) return { kept: end - start, core: end - start };
    // Every such word at each edge, «أو ما» as well as «وما».
    let coreEnd = end;
    for (;;) {
      let lastWord = coreEnd - 1;
      while (lastWord > start && bookWordEdges[lastWord] !== 1) lastWord--;
      if (lastWord <= start || coreEnd - lastWord > SHORT_EDGE_WORD) break;
      coreEnd = lastWord;
    }
    let coreStart = start;
    for (;;) {
      let firstWord = coreStart + 1;
      while (firstWord < coreEnd && bookWordEdges[firstWord] !== 1) firstWord++;
      if (firstWord >= coreEnd || firstWord - coreStart > SHORT_EDGE_WORD) break;
      coreStart = firstWord;
    }
    return { kept: end - start, core: coreEnd - coreStart };
  }

  /** Turn a matched corpus span into a reference, label, and muṣḥaf text. */
  describeCorpusRange(corpusFrom: number, corpusTo: number): QuranMatch {
    const startIndex = this.ayahAtCharOffset(corpusFrom);
    const endIndex = this.ayahAtCharOffset(Math.max(corpusFrom, corpusTo - 1));
    const start = this.refAt(startIndex);
    const end = this.refAt(endIndex);

    return {
      start,
      end,
      reference:
        startIndex === endIndex
          ? `${start.surah}:${start.ayah}`
          : `${start.surah}:${start.ayah}-${end.surah}:${end.ayah}`,
      textUthmani: this.ayat.slice(startIndex, endIndex + 1).join(' '),
      quality: 'exact',
    };
  }

  /**
   * The muṣḥaf's own vowelled words for exactly the words a card quotes from
   * a verse (docs/plans/reading-vowels.md D3): what "Vowels" shows on a verse
   * segment, labelled "muṣḥaf".
   *
   * `quoted` is the card's segment as the book prints it. Brackets and
   * punctuation at either end are kept as they are and set around the
   * muṣḥaf's words; what lies between must fold (quranFold) to one run of the
   * corpus — inside `reference`'s āyāt when there is one ("2:255",
   * "9:40-9:41"), otherwise anywhere but only once, so a formula the muṣḥaf
   * repeats is not given one place's vowels at a guess. The run is mapped
   * back onto the muṣḥaf's words; a run that starts or ends inside a word (a
   * book leaving off «وَ», FOUND_ISSUES 139's case) takes only the part of
   * that word it covers, and when that part cannot be cut out cleanly
   * nothing is returned rather than a word the card does not quote.
   *
   * The text is the muṣḥaf's — its Uthmānī spelling, its small marks — not
   * the book's letters with vowels added: the two orthographies differ by
   * design (quranFold), and the fold's match is the proof that these are the
   * words.
   */
  vowelledQuote(quoted: string, reference?: string): { text: string; reference: string } | null {
    const lead = QUOTE_LEAD.exec(quoted)![0];
    const trail = QUOTE_TRAIL.exec(quoted.slice(lead.length))![0];
    const core = quoted.slice(lead.length, quoted.length - trail.length);
    const needle = quranFold(core);
    if (needle.length === 0) return null;

    let from = 0;
    let to = this.corpus.length;
    const range = reference ? this.flatRangeOf(reference) : null;
    if (range) {
      from = this.offsets[range[0]];
      to = range[1] + 1 < this.offsets.length ? this.offsets[range[1] + 1] : this.corpus.length;
    } else if (needle.length < MIN_MATCH_LENGTH) {
      // Too short to be placed without a reference.
      return null;
    }
    const at = this.corpus.indexOf(needle, from);
    if (at === -1 || at + needle.length > to) return null;
    const again = this.corpus.indexOf(needle, at + 1);
    if (again !== -1 && again + needle.length <= to) return null;
    const end = at + needle.length;

    const words: string[] = [];
    for (const word of this.wordsCovering(at, end)) {
      let text = word.text;
      // The word's end first, then its start, each measured on the fold of
      // what is left, so a run inside one word is cut at both ends.
      if (word.to > end) {
        const cut = cutWordEnd(text, this.corpus.slice(word.from, end));
        if (cut === null) return null;
        text = cut;
      }
      if (word.from < at) {
        const cut = cutWordStart(text, this.corpus.slice(at, Math.min(word.to, end)));
        if (cut === null) return null;
        text = cut;
      }
      words.push(text);
    }
    if (words.length === 0) return null;
    return { text: lead + words.join(' ') + trail, reference: this.describeCorpusRange(at, end).reference };
  }

  /**
   * The muṣḥaf's words a corpus run touches, in order, with their folded
   * spans. A word whose fold is empty (a sign the muṣḥaf writes apart) only
   * when it stands inside the run.
   */
  private wordsCovering(from: number, to: number): { from: number; to: number; text: string }[] {
    const covered: { from: number; to: number; text: string }[] = [];
    // The first word that ends after `from`, by binary search over the ends.
    let low = 0;
    let high = this.words.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (this.words[mid].to <= from) low = mid + 1;
      else high = mid;
    }
    for (let i = low; i < this.words.length && this.words[i].from < to; i++) {
      const word = this.words[i];
      if (word.from === word.to && (word.from <= from || word.to >= to)) continue;
      covered.push(word);
    }
    return covered;
  }

  /** "al-Baqarah 255" style label for the action sheet. */
  describe(match: QuranMatch): string {
    const name = surahName(match.start.surah) ?? `${match.start.surah}`;
    if (match.start.surah === match.end.surah) {
      return match.start.ayah === match.end.ayah
        ? `${name} ${match.start.ayah}`
        : `${name} ${match.start.ayah}–${match.end.ayah}`;
    }
    const endName = surahName(match.end.surah) ?? `${match.end.surah}`;
    return `${name} ${match.start.ayah} – ${endName} ${match.end.ayah}`;
  }
}

/**
 * The bundled English translation.
 *
 * Pickthall (1930), shipped with the app so a verse renders with no network at
 * all.
 *
 * ---------------------------------------------------------------------------
 * Why Pickthall and not Khattab
 *
 * The Clear Qurʾān is exclusively licensed. Shipping it inside a public
 * repository is redistribution, and that permission is not the maintainer's to
 * grant. Pickthall died in 1936, so this text is out of copyright and can be
 * bundled without asking. The archaic English is a real cost, borne hardest by
 * the readers a translation exists for.
 *
 * So this is the floor, not the ceiling: whenever there is a network, the sheet
 * shows whichever translation Settings points at — `data.verse?.english ||
 * data.bundledEnglish` in QuranSheet — and this only fills the gap. A reader
 * who wants Khattab selects it there, on their own device, and it is fetched
 * rather than redistributed.
 * ---------------------------------------------------------------------------
 */
export class QuranEnglish {
  readonly translation: string;
  private readonly ayat: string[];

  constructor(bundle: { translation: string; ayat: string[] }) {
    this.translation = bundle.translation;
    this.ayat = bundle.ayat;
  }

  /** English for a flat muṣḥaf index — the same ordering the Arabic uses. */
  at(flatIndex: number): string | null {
    return this.ayat[flatIndex] ?? null;
  }

  /** Joined English for an inclusive range of flat indices. */
  range(startFlat: number, endFlat: number): string {
    return this.ayat.slice(startFlat, endFlat + 1).join(' ');
  }
}

/**
 * Where the bundled muṣḥaf assets are served from.
 *
 * `BASE_URL` and not a root-absolute `/quran/...`: on GitHub Pages the app is
 * served from `/<repo>/`, and a leading slash resolves against the domain root
 * instead — so the fetch 404s and the whole verse pipeline fails with the app
 * otherwise looking healthy. Vite substitutes this at build time and it is
 * simply `/` in development, so both environments use one path.
 *
 * Vite rewrites asset URLs it can see — in `index.html`, in CSS, in `new
 * URL(..., import.meta.url)` — but a string handed to `fetch()` is opaque to
 * it. Anything under public/ fetched at runtime has to be prefixed here.
 */
const ASSETS = import.meta.env.BASE_URL;

/**
 * Record the outcome of loading a bundled asset, then let the caller throw.
 *
 * These two files are committed and precached, so a 404 on either is never a
 * licence decision and never a network condition — it is the base path being
 * wrong, or the file not having reached the build. That has happened twice, and
 * both times it surfaced as a verse panel that was simply empty. It is written
 * down now.
 */
function noteAssetLoad(file: string, ok: boolean, note: string): void {
  recordRetrieval({
    kind: 'quran',
    outcome: ok ? 'hit' : 'data-absent',
    query: file,
    summary: note,
    detail: [
      ['url', `${ASSETS}${file}`],
      ['base', ASSETS],
    ],
  });
}

let cachedEnglish: Promise<QuranEnglish> | null = null;

export function loadQuranEnglish(): Promise<QuranEnglish> {
  cachedEnglish ??= (async () => {
    const response = await fetch(`${ASSETS}quran/english.json`);
    if (!response.ok) {
      noteAssetLoad(
        'quran/english.json',
        false,
        `The bundled translation did not load (HTTP ${response.status}). It is ` +
          `committed and precached, so this is a build or base-path fault.`,
      );
      throw new Error(`Could not load the bundled translation (HTTP ${response.status}).`);
    }
    const loaded = new QuranEnglish(await response.json());
    noteAssetLoad('quran/english.json', true, `Bundled translation loaded: ${loaded.translation}.`);
    return loaded;
  })();
  return cachedEnglish;
}

let cached: Promise<QuranIndex> | null = null;

/**
 * Loads the bundled text and builds the index once per session.
 *
 * The asset is served from the app's own origin, so this works with no external
 * network. Building the corpus over 6,236 āyāt takes a few tens of milliseconds.
 */
export function loadQuranIndex(): Promise<QuranIndex> {
  cached ??= (async () => {
    const response = await fetch(`${ASSETS}quran/uthmani.json`);
    if (!response.ok) {
      noteAssetLoad(
        'quran/uthmani.json',
        false,
        `The bundled muṣḥaf did not load (HTTP ${response.status}). Verse detection ` +
          `cannot run at all without it, so every verse in every book goes unmarked.`,
      );
      throw new Error(`Could not load the bundled Qurʾān text (HTTP ${response.status}).`);
    }
    const loaded = new QuranIndex(await response.json());
    noteAssetLoad('quran/uthmani.json', true, 'Bundled muṣḥaf loaded.');
    return loaded;
  })();
  return cached;
}

/** Test seam: build an index from an already-loaded bundle. */
export function buildQuranIndex(bundle: {
  edition: string;
  counts: number[];
  ayat: string[];
}): QuranIndex {
  return new QuranIndex(bundle);
}
