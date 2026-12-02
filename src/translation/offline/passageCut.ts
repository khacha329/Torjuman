import type { Block, TranslatedSegment } from '../../types';
import { letterFold, markedPattern, normalize } from '../../lib/arabic';
import { detectEntities } from '../../quran/detectEntities';
import { loadQuranEnglish, loadQuranIndex } from '../../quran/quranIndex';
import { MIN_QUOTED_WORDS, quotedSpeechIn } from '../../retrieval/modelWording';
import { segmentSelection } from './segmentSelection';

// The scripture rule, applied to a quote on a Sources card before its
// English is asked for (and, until 2026-12-02, to a passage Explain quoted).
//
// Here, beside segmentSelection, rather than with the quote's translation in
// translation/: the translation core may not import this directory, which
// imports it back (`npm run layers` reports the pair as a cycle).
// translation/sources.ts is handed `cutPassage` by the reader and knows only
// the shape it returns.
//
// A quoted passage is cut by `segmentSelection` before anything is
// translated, exactly as a selection is on the on-device path: a verse comes
// out with the bundled muṣḥaf's English, a ḥadīth with the "no verified
// translation" note, and only the prose between them is ever handed to a
// model. The passage is not a block of an imported book, so it is made one
// here, and verses are found in it by the same detector the importer runs.
//
// One step further than a selection: a passage from another book has no
// ḥadīth entities (no numbering, no matn blocks), so a ḥadīth it quotes
// inside the commentary's own marks for speech, ((…)) or «…», would reach
// the model as prose. Every such quotation of three words or more is cut out
// too and shown in Arabic with a note, never translated. It may be a
// scholar's words rather than a ḥadīth; it is treated as one, since a
// ḥadīth translated by the model is the failure the rule exists to prevent
// (DECISIONS, "Explain via library sources").

export const QUOTED_SPEECH_NOTE =
  'Quoted speech, possibly a ḥadīth: no verified translation is available for it here, so none is given.';

/** A passage cut for translation: finished segments, and the prose slots a model may translate. */
export interface PassagePieces {
  segments: TranslatedSegment[];
  /** Index into `segments` and the Arabic of each prose piece awaiting English. */
  prose: { slot: number; text: string }[];
}

/** Cut a quoted passage: verses and ḥadīth finished, prose left for the model. */
export async function cutPassage(arabic: string): Promise<PassagePieces> {
  const [quran, english] = await Promise.all([loadQuranIndex(), loadQuranEnglish()]);
  const block: Block = {
    id: 'explain:b0',
    bookId: 'explain',
    pageId: 'explain:p0',
    order: 0,
    type: 'body',
    text: arabic,
    normalized: normalize(arabic),
    contentHash: '',
    hadithNumber: null,
    tocNodeId: null,
    spans: [],
    anchor: null,
  };
  const entities = detectEntities('explain', [block], { quran, hadithCollection: null });
  const cut = segmentSelection({
    blocks: [block],
    entities,
    startBlockId: block.id,
    startOffset: 0,
    endBlockId: block.id,
    endOffset: arabic.length,
    quran,
    english,
    // A passage from another book names no ḥadīth reference the app could
    // look up, so every ḥadīth in it carries the no-offline-source note.
    hadithLookup: () => null,
  });
  return withoutQuotedSpeech(cut);
}

/**
 * The quotations in the prose cut out as ḥadīth pieces with
 * QUOTED_SPEECH_NOTE, and the prose slots renumbered. Exported for check V.
 */
export function withoutQuotedSpeech(cut: PassagePieces): PassagePieces {
  const proseSlots = new Set(cut.prose.map((piece) => piece.slot));
  const segments: TranslatedSegment[] = [];
  const prose: PassagePieces['prose'] = [];
  cut.segments.forEach((segment, index) => {
    if (!proseSlots.has(index)) {
      segments.push(segment);
      return;
    }
    let at = 0;
    const pushProse = (text: string) => {
      if (text.trim() === '') return;
      prose.push({ slot: segments.length, text });
      segments.push({ ...segment, arabic: text, english: '' });
    };
    for (const quote of speechIn(segment.arabic)) {
      pushProse(segment.arabic.slice(at, quote.start));
      segments.push({ type: 'hadith', arabic: segment.arabic.slice(quote.start, quote.end), english: '', note: QUOTED_SPEECH_NOTE });
      at = quote.end;
    }
    pushProse(segment.arabic.slice(at));
  });
  return { segments, prose };
}

/**
 * After a prophetic honorific and a colon, «قال ﷺ:», «قال رسول الله صلى الله
 * عليه وسلم:», «… ﷺ يقول:», the words to the sentence's end. A passage from
 * another book marks no ḥadīth, and an editor does not always put one
 * between ((…)) or «…»: such speech reached the model as prose (FOUND_ISSUES
 * 148). It may be a scholar's words introduced the same way; it is cut out
 * all the same, for the reason quoted speech is.
 */
const PROPHETIC_SPEECH = new RegExp(
  `(?:ﷺ|${markedPattern('صلى الله عليه وسلم')}|${markedPattern('صلى الله عليه وآله وسلم')})` +
    `\\s*(?:${markedPattern('قال')}|${markedPattern('يقول')})?\\s*:\\s*([^.؟!\\n«»()]+)`,
  'gu',
);

/**
 * The quoted speech in a prose piece: between the marks for speech
 * (`quotedSpeechIn`), and after a prophetic formula (`PROPHETIC_SPEECH`)
 * where it does not overlap one, in order.
 */
function speechIn(arabic: string): { start: number; end: number }[] {
  const marked = quotedSpeechIn(arabic);
  const spans = [...marked];
  for (const match of arabic.matchAll(PROPHETIC_SPEECH)) {
    const words = match[1];
    if (letterFold(words).split(' ').filter(Boolean).length < MIN_QUOTED_WORDS) continue;
    const start = (match.index ?? 0) + match[0].length - words.length;
    const end = start + words.trimEnd().length;
    if (marked.some((quote) => quote.start < end && quote.end > start)) continue;
    spans.push({ start, end });
  }
  return spans.sort((a, b) => a.start - b.start);
}
