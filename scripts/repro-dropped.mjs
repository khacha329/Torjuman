// Dropped text: commentary of the source that one version of a card gives no
// English for (the owner's request of 2026-12-22, for the Haiku comparison).
//
// Why the app's own coverage measure does not find it. coverage.ts asks
// whether the Arabic came back at all. The worse fault is Arabic that came
// back in the wrong segment: commentary placed inside a ḥadīth or a verse
// segment. The app never shows a model's English for scripture, so those words
// appear on the card in Arabic, count as covered, and are translated nowhere.
//
// How it is found. Each version's segments are laid along the words of the
// source, so every word of the source has a place in both versions: prose with
// English, prose without, a scripture segment, or nowhere. A run of words that
// the other version gives as prose with English, and this one does not, is
// text this version dropped. That needs the other version to have got it
// right, so there is a second sign that needs none: words after a ḥadīth
// segment's closing quotation mark, where commentary usually begins. It is
// reported apart, as a place to look, since a takhrīj stands there too.

/** Shorter runs are where two versions cut a sentence differently, not text lost. */
export const MIN_RUN = 4;

const isScripture = (segment) => segment.type === 'quran' || segment.type === 'hadith';

/**
 * For each word of the source, the index of the segment that holds it, or -1.
 *
 * The longest common subsequence of the two word lists, and then the gaps: the
 * app replaces a verse's Arabic with the published text, whose spelling
 * differs, so words standing between matched ones on both sides are taken as
 * the same place when there are about as many of them.
 */
export function placeWords(arabic, sourceText, segments) {
  const fold = (text) => arabic.letterFold(text ?? '').split(' ').filter(Boolean);
  const source = fold(sourceText);
  const returned = segments.flatMap((segment, index) => fold(segment.arabic).map((word) => ({ word, index })));
  const width = returned.length + 1;
  const table = new Uint16Array((source.length + 1) * width);
  for (let i = source.length - 1; i >= 0; i--) {
    for (let j = returned.length - 1; j >= 0; j--) {
      table[i * width + j] = source[i] === returned[j].word
        ? table[(i + 1) * width + j + 1] + 1
        : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
  }
  const place = new Array(source.length).fill(-1);
  let i = 0;
  let j = 0;
  let gapFrom = 0;
  let restFrom = 0;
  const closeGap = (gapTo, restTo) => {
    const missing = gapTo - gapFrom;
    const spare = returned.slice(restFrom, restTo);
    if (missing > 0 && spare.length >= missing * 0.6) {
      for (let at = 0; at < missing; at++) place[gapFrom + at] = spare[Math.min(spare.length - 1, Math.floor((at * spare.length) / missing))].index;
    }
  };
  while (i < source.length && j < returned.length) {
    if (source[i] === returned[j].word) {
      closeGap(i, j);
      place[i] = returned[j].index;
      i++; j++;
      gapFrom = i; restFrom = j;
    } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) i++;
    else j++;
  }
  closeGap(source.length, returned.length);
  return { source, place };
}

/** What a word of the source is given as, in one version. */
export function kindsOf(place, segments) {
  return place.map((index) => {
    if (index < 0) return 'missing';
    const segment = segments[index];
    if (isScripture(segment)) return 'scripture';
    return (segment.english ?? '').trim() === '' ? 'empty' : 'prose';
  });
}

/**
 * The runs of source words `mine` gives no English for though `other` does.
 *
 *   how        'missing'    in no segment
 *              'empty'      in a prose segment with no English
 *              'swallowed'  inside a ḥadīth or verse segment
 *   published  for 'swallowed': that segment shows a published English, which
 *              may or may not cover these words. Without it they have none.
 */
export function droppedRuns(mine, other) {
  const runs = [];
  let from = null;
  const lost = (at) => at < mine.kinds.length && other.kinds[at] === 'prose' && mine.kinds[at] !== 'prose';
  const sameRun = (a, b) => mine.kinds[a] === mine.kinds[b] && (mine.kinds[a] === 'missing' || mine.place[a] === mine.place[b]);
  for (let at = 0; at <= mine.kinds.length; at++) {
    if (from !== null && (!lost(at) || !sameRun(from, at))) {
      if (at - from >= MIN_RUN) {
        const kind = mine.kinds[from];
        const segment = kind === 'missing' ? null : mine.segments[mine.place[from]];
        runs.push({
          how: kind === 'scripture' ? 'swallowed' : kind,
          into: kind === 'scripture' ? segment.type : null,
          published: kind === 'scripture' && ((segment.english ?? '').trim() !== '' || Boolean(segment.wholeHadith) || Boolean(segment.wholeVerse)),
          words: at - from,
          arabic: mine.source.slice(from, at).join(' '),
        });
      }
      from = null;
    }
    if (from === null && lost(at)) from = at;
  }
  return runs;
}

/** Words after the last closing quotation mark of a ḥadīth segment: a place to look, not a fault. */
export function afterQuotation(arabic, segments) {
  const out = [];
  for (const segment of segments) {
    if (segment.type !== 'hadith') continue;
    const text = segment.arabic ?? '';
    const close = Math.max(text.lastIndexOf('»'), text.lastIndexOf('”'), text.lastIndexOf('))'));
    if (close < 0) continue;
    const words = arabic.letterFold(text.slice(close + 1)).split(' ').filter(Boolean);
    if (words.length >= MIN_RUN) out.push({ words: words.length, arabic: words.join(' ') });
  }
  return out;
}

/** Everything above for the two versions of one card. */
export function compareDropped(arabic, sourceText, oldSegments, freshSegments) {
  const lay = (segments) => {
    const { source, place } = placeWords(arabic, sourceText, segments);
    return { source, place, segments, kinds: kindsOf(place, segments) };
  };
  const old = lay(oldSegments);
  const fresh = lay(freshSegments);
  const report = (mine, other) => {
    const runs = droppedRuns(mine, other);
    const words = (keep) => runs.filter(keep).reduce((sum, run) => sum + run.words, 0);
    return {
      runs,
      /** Words with no English anywhere on the card. */
      lostWords: words((run) => !run.published),
      /** Words inside a scripture segment that shows a published English. */
      underPublished: words((run) => run.published),
      afterQuotation: afterQuotation(arabic, mine.segments),
    };
  };
  /**
   * The segments of `mine` that are commentary in both versions: at least
   * four fifths of their words are prose with English in `other` too. Only
   * these are compared as prose, so that a passage one version took for a
   * ḥadīth is counted as that difference and not as a difference in wording.
   */
  const shared = (mine, other) => mine.segments.filter((segment, index) => {
    if (isScripture(segment) || (segment.english ?? '').trim() === '') return false;
    let words = 0;
    let both = 0;
    mine.place.forEach((at, word) => {
      if (at !== index) return;
      words++;
      if (other.kinds[word] === 'prose') both++;
    });
    return words > 0 && both / words >= 0.8;
  });
  return { old: report(old, fresh), fresh: report(fresh, old), sharedOld: shared(old, fresh), sharedFresh: shared(fresh, old) };
}
