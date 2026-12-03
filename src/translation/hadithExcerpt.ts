import type Anthropic from '@anthropic-ai/sdk';
import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import type { CloudProviderId, HadithExcerpt, HadithJsonEntry, TranslatedSegment, TranslationUsage } from '../types';
import { recordRetrieval } from '../services/retrievalLog';
import { composeEnglish } from '../retrieval/hadithJson';
import { verifiedEntryOf } from '../retrieval/enrich';
import {
  EXCERPT_REJECTIONS,
  checkExcerpt,
  choiceEntry,
  excerptKey,
  excerptUnits,
  quotationPlace,
  readHadithEntry,
  type ExcerptUnits,
} from '../retrieval/excerptUnits';
import { addUsage, anthropicClient, textOf, toTranslationError } from './anthropic';
import { geminiHttpError, geminiModelUrl, postGemini } from './gemini';
import {
  ANTHROPIC_EXCERPT_MODEL,
  EXCERPT_OUTPUT_CONFIG,
  GEMINI_EXCERPT_MAX_OUTPUT_TOKENS,
  costOf,
  excerptMaxTokens,
  isClaudeModel,
} from './models';
import { parseJsonObject } from './parseSegments';
import { answerWithTool } from './schema';
import { TranslationError } from './TranslationProvider';

// The verified excerpt of a part (FOUND_ISSUES 138): the one request that
// asks a model which sentences of a ḥadīth's published English render the
// words a part quotes. retrieval/excerptUnits.ts cuts the English and checks
// the answer; this sends the question and reads the two numbers back.
//
// It runs after enrichment, never inside it: enrichment's rule is that nothing
// there reaches a model, and that stands. What the model is shown is the
// quotation (the book's words), the ḥadīth's imported Arabic and its imported
// English in numbered sentences; what it may answer is two of those numbers.
// It writes no English, so a reply that tried would have nowhere to go.
//
// A failure of any kind (no key, offline, a refusal, an error, a timeout, an
// answer that is not two numbers, a choice that fails a check) leaves the part
// exactly as it was: the book's words, the part note and the toggle.

/** The tool the answer comes in. */
export const EXCERPT_TOOL_NAME = 'choose_sentences';

const ANSWER_PROPERTIES = {
  found: {
    type: 'boolean',
    description: 'True if some of the numbered sentences translate the quoted Arabic.',
  },
  first: {
    type: 'integer',
    description: 'The number of the first sentence that translates the quoted Arabic (0 if found is false).',
  },
  last: {
    type: 'integer',
    description: 'The number of the last such sentence: the same as first for one sentence (0 if found is false).',
  },
} as const;

// Strict, so a call's input always matches this schema (CLAUDE.md trap 4:
// `auto`, a prompt instruction and `strict`, with a text fallback below).
const EXCERPT_TOOL = {
  name: EXCERPT_TOOL_NAME,
  description: 'Give the numbers of the first and last sentences of the English that translate the quoted Arabic.',
  strict: true,
  input_schema: {
    type: 'object' as const,
    properties: ANSWER_PROPERTIES,
    required: ['found', 'first', 'last'],
    additionalProperties: false,
  },
};

/** The same answer as Gemini's responseSchema, which takes no `additionalProperties`. */
const GEMINI_EXCERPT_SCHEMA = {
  type: 'object',
  properties: ANSWER_PROPERTIES,
  required: ['found', 'first', 'last'],
  propertyOrdering: ['found', 'first', 'last'],
};

const SYSTEM = `You are given a quotation in Arabic from a ḥadīth, the whole ḥadīth in Arabic, and the ḥadīth's published English translation cut into numbered sentences.

Find the sentences of the English that translate the quoted Arabic words. Answer with the numbers of the first and the last of them: the fewest consecutive sentences that hold the translation of the quoted words. Answer with numbers only. You choose sentences; you never write, change or quote any English.

If no sentence translates the quotation, set found to false.`;

/** The question, the quotation first and the English last, its sentences numbered from 1. */
export function excerptQuestion(quotation: string, arabic: string, cut: ExcerptUnits): string {
  const numbered = cut.units.map((unit, index) => `[${index + 1}] ${cut.english.slice(unit.start, unit.end)}`).join('\n');
  return `Quotation:\n${quotation.trim()}\n\nThe whole ḥadīth in Arabic:\n${arabic.trim()}\n\nThe English, sentence by sentence:\n${numbered}`;
}

/** Who answers: the provider, model and key. */
export interface ExcerptProvider {
  providerId: CloudProviderId;
  model: string;
  apiKey: string;
}

/**
 * Haiku 5.5 whenever a Claude key is set; otherwise the card's own Gemini
 * model on its key; otherwise none (DECISIONS, "Decided for 138"). An
 * on-device card asks nothing: it is made to work without the network.
 */
export function excerptProviderFor(
  keys: { anthropic: string; gemini: string },
  card: { providerId: string; model: string },
): ExcerptProvider | null {
  if (card.providerId === 'offline') return null;
  if (keys.anthropic) return { providerId: 'anthropic', model: ANTHROPIC_EXCERPT_MODEL, apiKey: keys.anthropic };
  if (keys.gemini && card.providerId === 'gemini' && !isClaudeModel(card.model)) {
    return { providerId: 'gemini', model: card.model, apiKey: keys.gemini };
  }
  return null;
}

/** One request sent, for the card's cost and the session's count. */
export interface ExcerptRequest {
  providerId: CloudProviderId;
  usage: TranslationUsage;
  /** Null on Gemini, whose free tier is counted in requests. */
  costUsd: number | null;
}

type Answer = { kind: 'chosen'; first: number; last: number } | { kind: 'none' } | { kind: 'refused' } | { kind: 'unreadable' };

/** The two numbers out of a reply's fields, 1-based in, as asked. */
function readAnswer(fields: Record<string, unknown> | null): Answer {
  if (!fields) return { kind: 'unreadable' };
  if (fields.found === false) return { kind: 'none' };
  const first = fields.first;
  const last = fields.last;
  if (fields.found !== true || typeof first !== 'number' || typeof last !== 'number') return { kind: 'unreadable' };
  return { kind: 'chosen', first: first - 1, last: last - 1 };
}

const emptyUsage = (): TranslationUsage => ({ inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 });

/** An excerpt request takes at most this long; the card does not wait longer for it. */
export const EXCERPT_TIMEOUT_MS = 20_000;

async function askClaude(provider: ExcerptProvider, question: string): Promise<{ answer: Answer; request: ExcerptRequest }> {
  const client = anthropicClient(provider.apiKey);
  let message: Anthropic.Message;
  try {
    message = await client.messages.create(
      {
        model: provider.model,
        max_tokens: excerptMaxTokens(provider.model),
        output_config: EXCERPT_OUTPUT_CONFIG,
        system: answerWithTool(SYSTEM, EXCERPT_TOOL_NAME),
        messages: [{ role: 'user', content: question }],
        tools: [EXCERPT_TOOL],
        // The current models reject a forced tool_choice; the prompt asks for it.
        tool_choice: { type: 'auto' },
      },
      // One try: an excerpt is not worth the SDK's retries, each of which the
      // owner pays for, and the card is waiting.
      { maxRetries: 0, timeout: EXCERPT_TIMEOUT_MS },
    );
  } catch (error) {
    throw toTranslationError(error);
  }
  const usage = emptyUsage();
  addUsage(usage, message.usage);
  const request: ExcerptRequest = { providerId: 'anthropic', usage, costUsd: costOf(provider.model, usage) };
  if (message.stop_reason === 'refusal') return { answer: { kind: 'refused' }, request };
  const call = message.content.find(
    (block): block is Anthropic.ToolUseBlock => block.type === 'tool_use' && block.name === EXCERPT_TOOL_NAME,
  );
  // Without a forced call the model can answer in text, usually with the same
  // JSON written out; only its numbers are read, never its words.
  const fields = (call?.input ?? parseJsonObject(textOf(message))) as Record<string, unknown> | null;
  return { answer: readAnswer(fields), request };
}

/** Gemini finish reasons that are a content filter's stop. */
const GEMINI_REFUSALS = new Set(['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'RECITATION']);

async function askGemini(provider: ExcerptProvider, question: string): Promise<{ answer: Answer; request: ExcerptRequest }> {
  let response: Response;
  try {
    // The key in the header, never the URL (translation/gemini.ts).
    response = await postGemini(geminiModelUrl(provider.model, 'generateContent'), provider.apiKey, {
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: 'user', parts: [{ text: question }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: GEMINI_EXCERPT_SCHEMA,
        maxOutputTokens: GEMINI_EXCERPT_MAX_OUTPUT_TOKENS,
      },
    });
  } catch {
    throw new TranslationError('network', 'Could not reach the Gemini API.');
  }
  if (!response.ok) throw await geminiHttpError(response, provider.model);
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
  const request: ExcerptRequest = { providerId: 'gemini', usage, costUsd: null };
  const candidate = payload.candidates?.[0];
  if (candidate?.finishReason && GEMINI_REFUSALS.has(candidate.finishReason)) return { answer: { kind: 'refused' }, request };
  const text = (candidate?.content?.parts ?? []).map((part) => part.text ?? '').join('');
  return { answer: readAnswer(parseJsonObject(text)), request };
}

/** What one excerpt came to: the excerpt or why none, and the request it took, if any. */
export interface ExcerptRun {
  excerpt: HadithExcerpt | null;
  /** For the retrieval log and the harness: «shown», or why nothing is. */
  outcome: string;
  request: ExcerptRequest | null;
}

/**
 * The excerpt of one ḥadīth for one quotation: cut, asked, checked. Asks
 * nothing where the English is a single sentence after the narrator's line
 * (there is nothing to choose: the toggle shows it whole) or the quoted
 * words cannot be placed in the Arabic (no answer could pass the check).
 */
export async function excerptFor(
  input: { quotation: string; collection: string; entry: HadithJsonEntry; name: string },
  provider: ExcerptProvider,
): Promise<ExcerptRun> {
  const cut = excerptUnits(input.entry);
  const log = (outcome: string, shown: boolean, extra: [string, string][] = []) =>
    recordRetrieval({
      kind: 'hadith',
      outcome: shown ? 'hit' : 'no-match',
      query: input.quotation.slice(0, 80),
      summary: shown ? `An excerpt of ${input.name}’s English is shown under the quoted words.` : `No excerpt of ${input.name}: ${outcome}.`,
      detail: [['ḥadīth', input.name], ['sentences', String(cut.units.length)], ...extra, ['shown', shown ? 'the excerpt' : 'nothing inline; the whole ḥadīth behind its toggle']],
    });
  if (cut.units.length - cut.narratorUnits < 2) {
    log('its English is one sentence', false);
    return { excerpt: null, outcome: 'one sentence', request: null };
  }
  if (!quotationPlace(input.quotation, input.entry.arabic)) {
    log(EXCERPT_REJECTIONS['not-placed'], false);
    return { excerpt: null, outcome: 'not-placed', request: null };
  }
  const question = excerptQuestion(input.quotation, input.entry.arabic, cut);
  let asked: { answer: Answer; request: ExcerptRequest };
  try {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new TranslationError('network', 'The excerpt took too long.')), EXCERPT_TIMEOUT_MS);
    });
    try {
      asked = await Promise.race([provider.providerId === 'anthropic' ? askClaude(provider, question) : askGemini(provider, question), timeout]);
    } finally {
      clearTimeout(timer);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log('the request failed', false, [['error', message]]);
    return { excerpt: null, outcome: `failed: ${error instanceof TranslationError ? error.kind : 'error'}`, request: null };
  }
  const { answer, request } = asked;
  const model = ['model', provider.model] as [string, string];
  if (answer.kind !== 'chosen') {
    const why = answer.kind === 'none' ? 'the model found no sentence' : answer.kind === 'refused' ? 'the model declined' : 'the reply held no two numbers';
    log(why, false, [model]);
    return { excerpt: null, outcome: answer.kind, request };
  }
  const chosen = ['chosen', `${answer.first + 1}–${answer.last + 1}`] as [string, string];
  const checked = checkExcerpt(cut, input.quotation, input.entry.arabic, answer.first, answer.last);
  if (!checked.ok) {
    log(EXCERPT_REJECTIONS[checked.reason], false, [model, chosen]);
    return { excerpt: null, outcome: checked.reason, request };
  }
  log('shown', true, [model, chosen]);
  return {
    excerpt: {
      english: checked.english,
      first: answer.first,
      last: answer.last,
      units: cut.units.length,
      key: excerptKey(input.collection, input.entry.number, input.quotation, input.entry.urn),
      model: provider.model,
    },
    outcome: 'shown',
    request,
  };
}

/**
 * A card's segments with each confident part's excerpt chosen
 * (`hadithExcerpt`), right after enrichment, on its answer: the part's entry
 * is the one enrichment identified (`verifiedEntryOf`), and its English is
 * checked to be the very `wholeHadith` the part keeps. An excerpt the card
 * being replaced already had for the same ḥadīth and words is kept rather
 * than asked again (a retranslation); two parts of one card quoting the same
 * words ask once. The parts are asked together.
 */
export async function withHadithExcerpts(
  segments: TranslatedSegment[],
  provider: ExcerptProvider | null,
  previous: readonly TranslatedSegment[] = [],
): Promise<{ segments: TranslatedSegment[]; requests: ExcerptRequest[]; outcomes: string[] }> {
  const kept = new Map<string, HadithExcerpt>();
  for (const segment of previous) if (segment.hadithExcerpt) kept.set(segment.hadithExcerpt.key, segment.hadithExcerpt);
  const asking = new Map<string, Promise<ExcerptRun>>();
  const requests: ExcerptRequest[] = [];
  const outcomes: string[] = [];
  const out = await Promise.all(
    segments.map(async (segment) => {
      const whole = segment.wholeHadith;
      if (segment.type !== 'hadith' || segment.partOf === undefined || !whole || whole.source !== 'hadith-json') return segment;
      const found = verifiedEntryOf(segment);
      if (!found || composeEnglish(found.entry) !== whole.english) return segment;
      const key = excerptKey(found.collection, found.entry.number, segment.arabic, found.entry.urn);
      const reused = kept.get(key);
      if (reused && whole.english.includes(reused.english)) {
        outcomes.push('kept');
        return { ...segment, hadithExcerpt: reused };
      }
      if (!provider || !navigator.onLine) return segment;
      let run = asking.get(key);
      const first = run === undefined;
      if (!run) {
        run = excerptFor({ quotation: segment.arabic, collection: found.collection, entry: found.entry, name: segment.partOf }, provider);
        asking.set(key, run);
      }
      const done = await run;
      if (first) {
        if (done.request) requests.push(done.request);
        outcomes.push(done.outcome);
      }
      return done.excerpt ? { ...segment, hadithExcerpt: done.excerpt } : segment;
    }),
  );
  return { segments: out, requests, outcomes };
}

/**
 * The excerpt of a candidate the reader picked (FOUND_ISSUES 138, on the
 * owner's decision 3 of "Decided for 138"): asked for when the pick is made,
 * not before, since the search could not tell which ḥadīth the words are.
 * Null where the candidate names no imported entry, the entry's English is
 * not the candidate's (a collection imported again since), or no provider.
 */
export async function excerptForChoice(
  storage: StorageAdapter,
  segment: TranslatedSegment,
  pick: number,
  provider: ExcerptProvider | null,
): Promise<ExcerptRun | null> {
  const choice = segment.hadithChoices?.[pick];
  if (!choice || choice.excerpt || !provider || !navigator.onLine) return null;
  const at = choiceEntry(choice);
  if (!at) return null;
  const entry = await readHadithEntry(storage, at.collection, at.number).catch(() => null);
  if (!entry || composeEnglish(entry) !== choice.english) return null;
  return excerptFor({ quotation: segment.arabic, collection: at.collection, entry, name: choice.name }, provider);
}
