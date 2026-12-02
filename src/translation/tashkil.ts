import { harakatByLetter, vowelsIn, withoutHarakat } from '../lib/arabic';
import type { Block, BlockType, Entity, TranslationUsage } from '../types';
import { TASHKIL_MODEL, tashkilMaxOutputTokens } from './models';
import {
  GEMINI_FINISH_REASONS,
  geminiHttpError,
  geminiModelUrl,
  postGemini,
  readRetryAfter,
  unknownFinishReason,
} from './gemini';
import { TranslationError } from './TranslationProvider';

// Reading mode's machine vowelling (tashkīl): a paragraph shown again with
// the harakāt a model added, under the label "machine vowelling", behind
// Settings' Experimental features switch (docs/plans/lecture-mode.md,
// Design 11, D12).
//
// What it may do, and what it may not:
//
//   * Display only. `Block.text` is never changed; the vowelled text is kept
//     on the paragraph's quick row (`QuickTranslation.vowelling`) and checked
//     against the paragraph again before it is shown.
//   * Commentary prose only. A block that is a verse or a ḥadīth matn is not
//     vowelled at all, and inside any other block the verses and ḥadīth are
//     cut out before anything is sent: the reader's marked ones (their entity
//     ranges, once the book's entities have loaded — not before), and the
//     verse text and quoted prophetic speech the book's own markup prints
//     (`spans` of kind 'quran' and 'quote'). The model sees only the prose
//     around them, and the scripture pieces come back into the paragraph
//     exactly as the book prints them; a stored vowelling is shown only while
//     every one of them is still in it as printed. Names are not cut: a name
//     is prose.
//   * Letters untouched. The result is accepted only if, with its harakāt
//     taken away (HARAKAT in lib/arabic.ts: tanwīn, fatḥa, ḍamma, kasra,
//     shadda, sukūn, the dagger alif — no other mark), its letters are the
//     paragraph's own letters (NFC, nothing folded — `withoutHarakat`); every
//     haraka the paragraph already had is still on its letter (the owner's
//     Q4, run as recommended); and no letter the model wrote on carries two
//     vowels (a typo the book prints is the book's). Anything
//     else — a letter changed, a hamza or an honorific sign added, a
//     tatweel, a word lost, a reply cut off — and the whole vowelling is
//     discarded and the paragraph shown plain, with the reason (D12: all or
//     nothing).

/**
 * The verses and ḥadīth in a block, by their offsets in its text: the
 * reader's marked verse and ḥadīth entities over it (once they have loaded)
 * and the book's own printed verse text and quoted prophetic speech (`spans`
 * of kind 'quran' and 'quote'). What Reading mode's vowelling cuts out of a
 * paragraph, and a card's vowelling out of its prose
 * (docs/plans/reading-vowels.md D5). `orderOf` maps every block id of the
 * book to its order.
 */
export function blockScriptureRanges(
  block: Block,
  orderOf: ReadonlyMap<string, number>,
  entities: readonly Entity[],
): { start: number; end: number }[] {
  const ranges: { start: number; end: number }[] = block.spans
    .filter((span) => span.kind === 'quran' || span.kind === 'quote')
    .map((span) => ({ start: span.start, end: span.end }));
  for (const entity of entities) {
    if (entity.type !== 'quran' && entity.type !== 'hadith') continue;
    const first = orderOf.get(entity.startBlockId);
    const last = orderOf.get(entity.endBlockId);
    if (first === undefined || last === undefined || block.order < first || block.order > last) continue;
    ranges.push({
      start: entity.startBlockId === block.id ? entity.startOffset : 0,
      end: entity.endBlockId === block.id ? entity.endOffset : block.text.length,
    });
  }
  return ranges;
}

/** A block that is scripture is never vowelled. */
export function tashkilEligible(type: BlockType): boolean {
  return type !== 'quran' && type !== 'hadith_matn';
}

export interface TashkilPiece {
  text: string;
  /** A verse or ḥadīth: kept as printed, never sent. */
  scripture: boolean;
}

/**
 * The paragraph cut at its verses and ḥadīth (`ranges`: their offsets in
 * `text`, overlapping or unordered allowed), into pieces that join back to
 * `text` exactly.
 */
export function tashkilPieces(text: string, ranges: readonly { start: number; end: number }[]): TashkilPiece[] {
  const cuts = ranges
    .map((range) => ({ start: Math.max(0, range.start), end: Math.min(text.length, range.end) }))
    .filter((range) => range.end > range.start)
    .sort((a, b) => a.start - b.start);
  const pieces: TashkilPiece[] = [];
  let at = 0;
  for (const cut of cuts) {
    if (cut.end <= at) continue;
    const start = Math.max(cut.start, at);
    if (start > at) pieces.push({ text: text.slice(at, start), scripture: false });
    pieces.push({ text: text.slice(start, cut.end), scripture: true });
    at = cut.end;
  }
  if (at < text.length) pieces.push({ text: text.slice(at), scripture: false });
  return pieces;
}

/** A prose piece as sent: its words, without the whitespace at either end. */
function core(text: string): { lead: string; body: string; trail: string } {
  const lead = /^\s*/.exec(text)![0];
  const trail = /\s*$/.exec(text.slice(lead.length))![0];
  return { lead, body: text.slice(lead.length, text.length - trail.length), trail };
}

/** The prose pieces' words, in order: what the model is given. */
export function tashkilRequestTexts(pieces: readonly TashkilPiece[]): string[] {
  return pieces.filter((piece) => !piece.scripture && core(piece.text).body !== '').map((piece) => core(piece.text).body);
}

/**
 * The paragraph again with the model's vowelled prose in place of its prose
 * pieces (each keeping the whitespace around it), the scripture pieces as
 * printed. Null when the model gave back another number of pieces.
 */
export function tashkilAssemble(pieces: readonly TashkilPiece[], vowelled: readonly string[]): string | null {
  const sent = tashkilRequestTexts(pieces).length;
  if (vowelled.length !== sent) return null;
  let next = 0;
  return pieces
    .map((piece) => {
      if (piece.scripture) return piece.text;
      const { lead, body, trail } = core(piece.text);
      if (body === '') return piece.text;
      return lead + vowelled[next++] + trail;
    })
    .join('');
}

export type TashkilCheck = { ok: true } | { ok: false; reason: string };

/**
 * Whether `vowelled` is `original` with harakāt added and nothing else: the
 * same letters with every haraka taken away, and every haraka `original`
 * already has still on its letter.
 */
export function checkTashkil(original: string, vowelled: string): TashkilCheck {
  if (withoutHarakat(vowelled) !== withoutHarakat(original)) {
    return { ok: false, reason: 'its letters are not the paragraph’s own' };
  }
  const before = harakatByLetter(original);
  const after = harakatByLetter(vowelled);
  // Same letters, so the same units in the same order; checked, not assumed.
  if (before.length !== after.length) return { ok: false, reason: 'its letters are not the paragraph’s own' };
  for (let index = 0; index < before.length; index++) {
    for (const mark of before[index]!.marks) {
      if (!after[index]!.marks.includes(mark)) {
        return { ok: false, reason: 'it removes or changes harakāt the paragraph already has' };
      }
    }
    // Judged only where the model wrote: a letter the book itself prints with
    // two vowels (a typo) is the book's, and would otherwise refuse every
    // vowelling of its paragraph (the step 8 review).
    if (after[index]!.marks !== before[index]!.marks && vowelsIn(after[index]!.marks) > 1) {
      return { ok: false, reason: 'it gives a letter two vowels' };
    }
  }
  return { ok: true };
}

/**
 * Whether a vowelling still holds each scripture piece of the paragraph as
 * it now stands exactly as printed: checked before a stored vowelling is
 * shown, so one made before a verse was marked in the paragraph (or with a
 * verse the model vowelled) is not.
 */
export function scriptureKept(vowelled: string, pieces: readonly TashkilPiece[]): boolean {
  return pieces.every((piece) => !piece.scripture || vowelled.includes(piece.text));
}

const SYSTEM = `You add full Arabic vowel marks (tashkīl) to classical Arabic prose.

You are given a JSON array of strings. Return a JSON array with exactly as many strings, in the same order, each the input string with harakāt added: fatḥa, ḍamma, kasra, sukūn, shadda and tanwīn.

Change nothing else. Every letter, hamza, alif, tāʾ marbūṭa, space, digit and punctuation mark stays exactly as given. Do not correct spelling, do not add or remove words, do not add tatweel, and keep every mark the input already has. If you are unsure of a word's vowels, give your best reading; never rewrite the word.`;

export interface TashkilResult {
  /** The vowelled prose pieces, in order. */
  texts: string[];
  usage: TranslationUsage;
  model: string;
}

/**
 * Ask Gemini to vowel the prose pieces: one non-streamed `generateContent`
 * through the one Gemini POST (gemini.ts), its JSON shape enforced by a
 * schema. No retry and no fallback model. Errors come back as
 * TranslationError: an HTTP error mapped by gemini.ts's `geminiHttpError`, a
 * stopped reply (RECITATION, SAFETY, a token limit …) named from its
 * GEMINI_FINISH_REASONS table and carrying the usage billed for it, and a
 * reply that is not the list asked for as a parse error — so the paragraph is
 * shown plain with the reason.
 */
export async function requestTashkil({
  apiKey,
  texts,
  model = TASHKIL_MODEL,
}: {
  apiKey: string;
  texts: readonly string[];
  model?: string;
}): Promise<TashkilResult> {
  const chars = texts.reduce((sum, text) => sum + text.length, 0);
  let response: Response;
  try {
    response = await postGemini(geminiModelUrl(model, 'generateContent'), apiKey, {
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: 'user', parts: [{ text: JSON.stringify(texts) }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: { type: 'ARRAY', items: { type: 'STRING' } },
        maxOutputTokens: tashkilMaxOutputTokens(chars),
      },
    });
  } catch {
    throw new TranslationError('network', 'Could not reach the Gemini API.');
  }
  if (response.status === 429) {
    const wait = readRetryAfter(response);
    throw new TranslationError(
      'rate-limit',
      wait !== null ? `Gemini asked to wait ${wait} s before the next request.` : 'Gemini is rate-limiting requests.',
      { retryAfterSeconds: wait },
    );
  }
  if (!response.ok) throw await geminiHttpError(response, model);

  let payload: {
    candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; cachedContentTokenCount?: number };
  };
  try {
    payload = await response.json();
  } catch {
    throw new TranslationError('parse', 'Gemini’s reply could not be read.');
  }
  const candidate = payload.candidates?.[0];
  const finish = candidate?.finishReason ?? 'none';
  const billed = payload.usageMetadata;
  const usageOf = (): TranslationUsage => ({
    inputTokens: billed?.promptTokenCount ?? 0,
    outputTokens: billed?.candidatesTokenCount ?? 0,
    cacheReadTokens: billed?.cachedContentTokenCount ?? 0,
    cacheWriteTokens: 0,
  });
  if (finish !== 'STOP') {
    // Named as every Gemini reply's finish reason is (gemini.ts), and with
    // the usage Gemini billed for the stopped reply, so it is counted.
    const named =
      finish === 'MAX_TOKENS'
        ? { kind: 'truncated' as const, message: 'Gemini stopped at its token limit (MAX_TOKENS).' }
        : (GEMINI_FINISH_REASONS[finish] ?? unknownFinishReason(finish));
    throw new TranslationError(named.kind, named.message, { stopReason: finish, ...(billed ? { usage: usageOf() } : {}) });
  }
  const text = (candidate?.content?.parts ?? []).map((part) => part.text ?? '').join('');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new TranslationError('parse', 'Gemini’s reply is not the list of pieces asked for.');
  }
  if (!Array.isArray(parsed) || !parsed.every((entry) => typeof entry === 'string')) {
    throw new TranslationError('parse', 'Gemini’s reply is not the list of pieces asked for.');
  }
  return { texts: parsed, usage: usageOf(), model };
}
