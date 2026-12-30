import type { QuoteTranslation, ResearchProfile, TranslatedSegment, TranslationUsage } from '../types';
import { GEMINI_FINISH_REASONS, geminiHttpError, geminiModelUrl, postGemini, unknownFinishReason } from './gemini';
import { costOf, SOURCES_GEMINI_MODEL, translateMaxTokens } from './models';
import { parseJsonObject } from './parseSegments';
import { TranslationError } from './TranslationProvider';
import { hadithUncertainPartNote } from '../retrieval/hadithChoices';

// The two things a Sources card asks of a model besides Claude's explanation,
// each only when the user taps for it: "Suggest terms" writes search phrases,
// and "Translate" puts a quote's prose into English. Both on Gemini Flash-Lite
// (models.ts SOURCES_GEMINI_MODEL), one request each, no retries: a failure
// says why on the card and the user taps again.
//
// The scripture rule holds here the way it held for Explain's passages, and
// by the same structure: a quote is cut by `segmentSelection` before anything
// is sent (offline/passageCut.ts, handed in as `cut`, since the translation
// core may not import translation/offline), and only the prose pieces of the
// cut are ever put in the request. A verse comes out with the bundled
// muṣḥaf's English; a ḥadīth with the imported collection's verified English
// when the text search recognises it whole (`identifyHadith`, the card path's
// enrichment, handed in by the reader), else its Arabic with the ḥadīth it is
// part of named in English, or "unidentified ḥadīth". None of it is a model's.
//
// Reading mode's quick translation (ui/reader/cloudTranslation.ts `translateOnCloud`)
// runs the translation card's whole cloud pipeline on Gemini
// Flash-Lite. That pipeline sends the passage whole and lays verified English
// over the model's afterwards; for a quote the order said "segmentSelection
// first", so what is shared here is the model, the cut and the enrichment,
// and not the request.

/**
 * A passage cut for translation (translation/offline/passageCut.ts, which the
 * reader hands in as `cut`): finished segments, and the prose slots a model
 * may translate. Declared here by shape, since the translation core may not
 * import translation/offline (it imports the core back).
 */
export interface PassagePieces {
  segments: TranslatedSegment[];
  prose: { slot: number; text: string }[];
}

/** The model's English put into the prose slots; nothing else is touched. Exported for check V. */
export function withProseEnglish(cut: PassagePieces, english: string[]): TranslatedSegment[] {
  const segments = cut.segments.map((segment) => ({ ...segment }));
  cut.prose.forEach((piece, index) => {
    const text = english[index];
    if (typeof text !== 'string') return;
    segments[piece.slot] = { ...segments[piece.slot], english: text, source: 'model' };
  });
  return segments;
}

/** A quote with prose to translate and no Gemini key. */
export const NO_GEMINI_KEY = 'Translating a quote’s prose needs a Gemini API key (Settings → Translation). Its verses and ḥadīth are shown without one.';

/** A quote with prose to translate and no connection. */
export const NO_CONNECTION = 'Translating a quote’s prose needs a connection. Its verses and ḥadīth are shown without one.';

/** Under a ḥadīth piece the collections did not recognise: no English, and why. */
export const UNIDENTIFIED_HADITH_NOTE =
  'Unidentified ḥadīth: no imported ḥadīth collection matched these words, so no English is given. It may be a scholar’s quoted words rather than a ḥadīth.';

// ---------------------------------------------------------------------------
// Suggest terms
// ---------------------------------------------------------------------------

const SUGGEST_SYSTEM = `You prepare searches of classical Arabic books for someone studying
a phrase he already reads fluently. His question is what the phrase means as a
CONCEPT. Do not answer it.

Write one to four short Arabic search phrases that are likely to occur, as
written, in the books that discuss this concept: the key term itself, a phrase
it commonly stands in, a defining formula such as «معنى …» or «… هو». Each
phrase two to five words. No diacritics, no quotation marks, no Boolean syntax,
no English. Return them as JSON: {"terms": ["…", "…"]}.`;

/** Gemini's responseSchema, which takes no `additionalProperties`. */
const SUGGEST_SCHEMA = {
  type: 'object',
  properties: {
    terms: {
      type: 'array',
      items: { type: 'string' },
      description: 'One to four short Arabic phrases, as they would be written in the books.',
    },
  },
  required: ['terms'],
};

/** Room for four short phrases and the JSON around them, and for a thinking model's thoughts. */
const SUGGEST_MAX_OUTPUT_TOKENS = 2_000;

export interface SuggestRun {
  apiKey: string;
  /** The selected text. */
  selection: string;
  /** The paragraph around it. */
  context: string;
  profile: ResearchProfile;
  /** Told when Gemini answers the request, for the reader's session line (FOUND_ISSUES 159). */
  onRequest?: () => void;
}

export interface SuggestResult {
  terms: string[];
  model: string;
  usage: TranslationUsage;
}

/** One to four Arabic search phrases for the selection. Nothing else is written or kept. */
export async function suggestTerms(run: SuggestRun): Promise<SuggestResult> {
  const model = SOURCES_GEMINI_MODEL;
  const user =
    `<phrase>\n${run.selection}\n</phrase>\n\n<surrounding_text>\n${run.context}\n</surrounding_text>\n\n` +
    `<what_to_look_for>\n${run.profile.focus}\n</what_to_look_for>\n\nWrite the search phrases.`;
  const answer = await askGemini(run.apiKey, model, SUGGEST_SYSTEM, user, SUGGEST_SCHEMA, SUGGEST_MAX_OUTPUT_TOKENS, run.onRequest);
  const terms = (Array.isArray(answer.fields.terms) ? answer.fields.terms : [])
    .filter((term): term is string => typeof term === 'string' && term.trim() !== '')
    .map((term) => term.trim())
    .slice(0, 4);
  if (terms.length === 0) {
    throw new TranslationError('parse', 'Gemini suggested no search phrases.', { raw: answer.raw || null });
  }
  return { terms, model, usage: answer.usage };
}

// ---------------------------------------------------------------------------
// A quote's translation
// ---------------------------------------------------------------------------

const TRANSLATE_SYSTEM = `Translate each numbered piece of classical Arabic prose into plain,
faithful English for a non-native speaker. Translate only what is written: no
additions, no commentary, no transliteration of whole sentences. Keep Arabic
technical terms in Arabic script with a brief gloss in brackets. Return one
translation per piece, in the order given, as JSON: {"translations": ["…", "…"]}.`;

const TRANSLATE_SCHEMA = {
  type: 'object',
  properties: {
    translations: { type: 'array', items: { type: 'string' } },
  },
  required: ['translations'],
};

export interface TranslateQuoteRun {
  /** The Gemini key, or '' when none is set: a quote with no prose needs none. */
  apiKey: string;
  /** The quote, exactly as the card holds it. */
  arabic: string;
  /** offline/passageCut.ts `cutPassage`; a stub in check Q. */
  cut: (arabic: string) => Promise<PassagePieces>;
  /**
   * The ḥadīth pieces of the cut, looked for by their text in the imported
   * collections (the card path's `enrichSegments`), in order, one for one.
   * Absent: they keep the cut's own note.
   */
  identifyHadith?: (segments: TranslatedSegment[]) => Promise<TranslatedSegment[]>;
  /** No connection: a quote with prose says so and sends nothing. */
  offline?: boolean;
  /** Told when Gemini answers the request, for the reader's session line (FOUND_ISSUES 159). */
  onRequest?: () => void;
}

/**
 * A quote's English: verses and ḥadīth finished by the app, then the prose
 * pieces, and only they, sent to Gemini in one request. Never throws: a
 * failure is a QuoteTranslation with status 'error', the verified segments
 * still on it, and the reply kept when one came back.
 */
export async function translateQuote(run: TranslateQuoteRun): Promise<QuoteTranslation> {
  const cut = await run.cut(run.arabic);
  const segments = await withHadithIdentified(cut.segments, run.identifyHadith);
  const pieces: PassagePieces = { segments, prose: cut.prose };
  if (pieces.prose.length === 0) {
    return { status: 'complete', segments, model: '' };
  }
  const model = SOURCES_GEMINI_MODEL;
  // Verses and ḥadīth need no key, so a quote of scripture alone is finished
  // above; its prose needs Gemini's, and nothing is sent without one.
  if (run.offline) {
    return { status: 'error', segments, model, error: NO_CONNECTION, errorKind: 'network' };
  }
  if (run.apiKey === '') {
    return { status: 'error', segments, model, error: NO_GEMINI_KEY, errorKind: 'auth' };
  }
  const user = pieces.prose.map((piece, index) => `<piece n="${index + 1}">\n${piece.text}\n</piece>`).join('\n\n');
  try {
    const answer = await askGemini(
      run.apiKey,
      model,
      TRANSLATE_SYSTEM,
      user,
      TRANSLATE_SCHEMA,
      translateMaxTokens(pieces.prose.map((piece) => piece.text).join('\n'), model),
      run.onRequest,
    );
    const usage = answer.usage;
    const english = Array.isArray(answer.fields.translations)
      ? answer.fields.translations.map((text) => (typeof text === 'string' ? text : ''))
      : [];
    if (english.length !== pieces.prose.length) {
      return {
        status: 'error',
        segments,
        model,
        usage,
        costUsd: costOf(model, usage),
        error: `The translation came back with ${english.length} pieces for ${pieces.prose.length}, so none is shown.`,
        errorKind: 'parse',
        ...(answer.raw ? { rawResponse: answer.raw } : {}),
      };
    }
    return { status: 'complete', segments: withProseEnglish(pieces, english), model, usage, costUsd: costOf(model, usage) };
  } catch (caught) {
    const error = caught instanceof TranslationError ? caught : new TranslationError('api', caught instanceof Error ? caught.message : String(caught));
    return {
      status: 'error',
      segments,
      model,
      ...(error.usage ? { usage: error.usage, costUsd: costOf(model, error.usage) } : {}),
      error: error.message,
      errorKind: error.kind,
      ...(error.raw ? { rawResponse: error.raw } : {}),
    };
  }
}

/**
 * The cut's ḥadīth pieces run through `identifyHadith`, in place; a piece it
 * leaves without English and without naming a ḥadīth it is part of gets
 * UNIDENTIFIED_HADITH_NOTE. Prose and verses are untouched.
 */
async function withHadithIdentified(
  segments: TranslatedSegment[],
  identify: TranslateQuoteRun['identifyHadith'],
): Promise<TranslatedSegment[]> {
  const at = segments.flatMap((segment, index) => (segment.type === 'hadith' ? [index] : []));
  if (at.length === 0 || !identify) return segments;
  const found = await identify(at.map((index) => segments[index]));
  const out = segments.map((segment) => ({ ...segment }));
  at.forEach((index, k) => {
    const segment = found[k] ?? segments[index];
    const choices = segment.hadithChoices ?? [];
    const named = segment.english !== '' || segment.partOf !== undefined || choices.length > 0;
    // The Arabic stays the quote's own: the enrichment may carry a whole
    // ḥadīth's Arabic for a whole match, but a quote shows what the page says.
    out[index] = !named
      ? { ...segments[index], english: '', note: UNIDENTIFIED_HADITH_NOTE }
      : choices.length > 0
        ? // Candidates the search could not choose between: the card path
          // offers them to pick from, a Sources card draws no picker, so the
          // note names them without promising one (the review of 6cc893c).
          { ...segment, arabic: segments[index].arabic, english: '', hadithChoices: undefined, note: hadithUncertainPartNote(choices.map((choice) => choice.name)) }
        : { ...segment, arabic: segments[index].arabic };
  });
  return out;
}

// ---------------------------------------------------------------------------
// The one request shape both use, and a masʾala’s question (masala/question.ts)
// ---------------------------------------------------------------------------

/**
 * One generateContent request answered as JSON. A reply cut off at its limit
 * is `truncated`, a content stop `refusal` or `stopped`, and a reply that is
 * not the JSON asked for `parse`, each with what came back as `raw` and the
 * tokens it used, so the card keeps what was paid for.
 */
export async function askGemini(
  apiKey: string,
  model: string,
  system: string,
  user: string,
  schema: unknown,
  maxOutputTokens: number,
  onRequest?: () => void,
): Promise<{ fields: Record<string, unknown>; raw: string; usage: TranslationUsage }> {
  let response: Response;
  try {
    // The key in the header, never the URL (translation/gemini.ts).
    response = await postGemini(geminiModelUrl(model, 'generateContent'), apiKey, {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: { responseMimeType: 'application/json', responseSchema: schema, maxOutputTokens },
    });
  } catch {
    throw new TranslationError('network', 'Could not reach the Gemini API. Check the network connection.', { condition: 'unreachable' });
  }
  // Answered, whatever the status: a request Gemini received, counted in the
  // reader's session line as a translation's are (FOUND_ISSUES 100, 159).
  onRequest?.();
  if (!response.ok) throw await geminiHttpError(response, model);
  let payload: {
    candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; cachedContentTokenCount?: number };
  };
  try {
    payload = JSON.parse(await response.text()) as typeof payload;
  } catch {
    throw new TranslationError('api', 'Gemini returned a reply that is not JSON.');
  }
  const usage: TranslationUsage = {
    inputTokens: payload.usageMetadata?.promptTokenCount ?? 0,
    outputTokens: payload.usageMetadata?.candidatesTokenCount ?? 0,
    cacheReadTokens: payload.usageMetadata?.cachedContentTokenCount ?? 0,
    cacheWriteTokens: 0,
  };
  const candidate = payload.candidates?.[0];
  const raw = (candidate?.content?.parts ?? []).map((part) => part.text ?? '').join('');
  const reason = candidate?.finishReason;
  if (reason === 'MAX_TOKENS') {
    throw new TranslationError('truncated', `The reply was cut off at the ${maxOutputTokens.toLocaleString()}-token limit.`, {
      raw: raw || null,
      stopReason: reason,
      usage,
    });
  }
  if (reason && reason !== 'STOP') {
    const stop = GEMINI_FINISH_REASONS[reason] ?? unknownFinishReason(reason);
    throw new TranslationError(stop.kind, stop.message, { raw: raw || null, stopReason: reason, usage });
  }
  const fields = parseJsonObject(raw) as Record<string, unknown> | null;
  if (!fields || typeof fields !== 'object') {
    throw new TranslationError('parse', 'The reply could not be read.', { raw: raw || null, usage });
  }
  return { fields, raw, usage };
}
