import Anthropic from '@anthropic-ai/sdk';
import type { TranslatedSegment, TranslationUsage } from '../../types';
import {
  TranslationError,
  type KeyCheck,
  type ModelOption,
  type TranslationProvider,
  type TranslationRequest,
  type TranslationResult,
} from '../TranslationProvider';
import {
  ANTHROPIC_DEFAULT_MODEL,
  ANTHROPIC_KEY_CHECK_MODEL,
  ANTHROPIC_MODELS,
  MAX_RESEARCH_TURNS,
  needsSegmentRules,
  outputCeilingFor,
  outputConfigFor,
  costOf,
  RESEARCH_MAX_TOKENS,
  SUPERSEDED_ANTHROPIC_MODELS,
  translateMaxTokens,
} from '../models';
import { renderSystem, renderUser, SEGMENT_RULES } from '../prompt';
import {
  addUsage,
  anthropicClient,
  joinNotes,
  schemaNotMet,
  textOf,
  toTranslationError,
  WEB_SEARCH_TOOL,
  withRaw,
} from '../anthropic';
import { coerceSegments, parseSegments } from '../parseSegments';
import {
  answerWithTool,
  EMIT_TOOL_NAME,
  EMIT_TRANSLATION_TOOL,
  stripJsonInstruction,
} from '../schema';

// Anthropic, via the official SDK. The client is built in ../anthropic.ts.
//
// Output shape is enforced by a strict tool rather than requested in prose —
// see schema.ts for why, and for why the tool is not forced.

export class AnthropicProvider implements TranslationProvider {
  readonly id = 'anthropic' as const;
  readonly displayName = 'Claude';
  readonly availableModels: ModelOption[] = ANTHROPIC_MODELS;
  readonly knownModels: ModelOption[] = [...ANTHROPIC_MODELS, ...SUPERSEDED_ANTHROPIC_MODELS];
  readonly defaultModel = ANTHROPIC_DEFAULT_MODEL;
  readonly keyHelpUrl = 'https://console.anthropic.com/settings/keys';
  readonly keyPlaceholder = 'sk-ant-…';
  readonly isFree = false;
  readonly fitFor = 'Haiku for everyday reading, Sonnet for passages you intend to teach from.';
  /** The research pass offers the web-search tool (`research`). */
  readonly canSearch = true;

  private client(key: string, onRequest?: () => void): Anthropic {
    return anthropicClient(key, onRequest);
  }

  // No model list is read here (lane B2's model marking is Gemini's), so
  // `unusableModels` is always empty.
  async validateKey(key: string): Promise<KeyCheck> {
    const verdict = (valid: boolean): KeyCheck => ({ valid, unusableModels: [] });
    if (!key.trim()) return verdict(false);
    try {
      await this.client(key).messages.create({
        model: ANTHROPIC_KEY_CHECK_MODEL,
        max_tokens: 1,
        messages: [{ role: 'user', content: 'hi' }],
      });
      return verdict(true);
    } catch (error) {
      if (error instanceof Anthropic.AuthenticationError) return verdict(false);
      if (error instanceof Anthropic.PermissionDeniedError) return verdict(false);
      // A rate limit or a 400 still proves the key authenticated. An error
      // with no status proves nothing: the SDK's APIConnectionError is an
      // APIError without one, so with no network the key used to test as good
      // (FOUND_ISSUES 12). Nor does a server error (500, 529 overloaded): the
      // request may never have reached the key check, and it passed as good
      // until FOUND_ISSUES 58. Both are thrown instead, and the key screens
      // say the key was not checked rather than give a verdict on it.
      if (
        error instanceof Anthropic.APIError &&
        error.status !== undefined &&
        error.status < 500 &&
        error.status !== 401 &&
        error.status !== 403
      ) {
        return verdict(true);
      }
      throw toTranslationError(error);
    }
  }

  async translate(
    request: TranslationRequest,
    key: string,
    onChunk?: (partial: string) => void,
    onRequest?: () => void,
  ): Promise<TranslationResult> {
    // Every request the client sends, the SDK's own retries included, is
    // counted through it (FOUND_ISSUES 100).
    const client = this.client(key, onRequest);
    const usage = emptyUsage();

    // Translation with external lookup (a profile with it on; once the
    // per-card "dig deeper" toggle, whose name check Q's scenario ids keep:
    // FOUND_ISSUES 56) runs as two passes: the first, the research pass,
    // searches and reasons in prose, the second turns that into segments. Pass 2 is short input, short output,
    // no search. The split dates from forced tool_choice, which stopped the
    // model calling the search tool at all; tool_choice auto would now allow
    // one pass, but merging them is a separate change from the model upgrade.
    let research: string | null = null;
    let searched = false;
    try {
      if (request.allowExternalLookup) {
        ({ notes: research, searched } = await this.research(client, request, usage, onChunk));
      }

      const result = await this.structure(client, request, usage, research, onChunk);
      // Reported only when a search ran: the research pass may answer without
      // calling the tool, and the card's "web search" must not claim one
      // (FOUND_ISSUES 43).
      return searched ? { ...result, searched: true } : result;
    } catch (error) {
      // Tokens billed before the failure — a finished research pass, a
      // truncated first attempt — go with the error, so the failed card and
      // the session totals still show what was paid (FOUND_ISSUES 64). The
      // error carried no usage, so a failure after research lost its cost.
      throw withUsage(toTranslationError(error), request.model, usage);
    }
  }

  /** Pass 1: web search enabled, tool_choice auto, free-form prose. Not parsed. */
  private async research(
    client: Anthropic,
    request: TranslationRequest,
    usage: TranslationUsage,
    onChunk?: (partial: string) => void,
  ): Promise<{ notes: string; searched: boolean }> {
    let searched = false;
    const messages: Anthropic.MessageParam[] = [
      {
        role: 'user',
        content:
          renderUser(request) +
          '\n\nBefore translating, research anything in this passage you are unsure of — ' +
          'a narrator, an unusual term, a disputed reading. Write your findings in prose. ' +
          'Do not produce the translation yet.',
      },
    ];

    let notes = '';

    for (let turn = 0; turn < MAX_RESEARCH_TURNS; turn++) {
      const stream = client.messages.stream({
        model: request.model,
        max_tokens: RESEARCH_MAX_TOKENS,
        system: [
          {
            type: 'text',
            text: renderSystem(request),
            cache_control: { type: 'ephemeral', ttl: '1h' },
          },
        ],
        messages,
        tools: [WEB_SEARCH_TOOL],
        output_config: outputConfigFor(request.model),
      });

      let turnText = '';
      // A reply with search results holds several text blocks. The notes join
      // them with a newline (textOf); live progress ran them together
      // ("…first.Passage …") until FOUND_ISSUES 15.3.
      stream.on('streamEvent', (event) => {
        if (
          event.type === 'content_block_start' &&
          event.content_block.type === 'text' &&
          turnText !== ''
        ) {
          turnText += '\n';
        }
      });
      stream.on('text', (delta) => {
        turnText += delta;
        onChunk?.(`Researching…\n\n${joinNotes(notes, turnText)}`);
      });

      let message: Anthropic.Message;
      try {
        message = await stream.finalMessage();
      } catch (error) {
        // An error after the reply has started (an overload mid-stream) keeps
        // what was written so far as raw: the tokens are billed all the same,
        // and a paid response is never discarded (FOUND_ISSUES 15.2).
        throw withRaw(toTranslationError(error), joinNotes(notes, turnText));
      }

      addUsage(usage, message.usage);
      notes = joinNotes(notes, textOf(message));
      if (message.content.some((block) => block.type === 'server_tool_use')) searched = true;

      if (message.stop_reason === 'pause_turn') {
        messages.push({ role: 'assistant', content: message.content });
        continue;
      }
      break;
    }

    return { notes, searched };
  }

  /** Pass 2 (or the only pass): strict tool, no search, structured out. */
  private async structure(
    client: Anthropic,
    request: TranslationRequest,
    usage: TranslationUsage,
    research: string | null,
    onChunk?: (partial: string) => void,
  ): Promise<TranslationResult> {
    const userContent = research
      ? `${renderUser(request)}\n\n<research_notes>\n${research}\n</research_notes>\n\n` +
        'Now produce the translation, using the notes above where they help.'
      : renderUser(request);

    // Sized against THIS model's ceiling rather than the shared default: the
    // current Claude models accept 128K output tokens, and this call streams,
    // which is what the SDK requires for a budget that large. The first
    // limit is the answer's allowance and room for the model's thinking,
    // which counts against it (translateMaxTokens, FOUND_ISSUES 113).
    const ceiling = outputCeilingFor(request.model);
    const instructions = stripJsonInstruction(renderSystem(request));
    let budget = translateMaxTokens(request.targetText, request.model);

    // Every paid word a failure could otherwise lose (FOUND_ISSUES 63): the
    // research notes, an earlier attempt cut off at max_tokens (its tool
    // arguments were reset before the retry), and this attempt's tool
    // arguments and text — text a model writes instead of calling the tool
    // was not collected while streaming, so a stream that then failed lost it.
    let earlier = '';
    const paidSoFar = (...current: string[]) =>
      [research ?? '', earlier, ...current].reduce(joinNotes, '');

    for (let attempt = 0; attempt < 2; attempt++) {
      const stream = client.messages.stream({
        model: request.model,
        max_tokens: budget,
        system: [
          {
            type: 'text',
            // The JSON-only instruction is stripped here: with the shape
            // enforced by the tool, leaving it in encourages the model to write
            // the JSON out as text instead of calling the tool. In its place,
            // an instruction to answer through the tool, which tool_choice can
            // no longer force on the current models.
            text: answerWithTool(
              needsSegmentRules(request.model) ? `${instructions}\n\n${SEGMENT_RULES}` : instructions,
              EMIT_TOOL_NAME,
            ),
            cache_control: { type: 'ephemeral', ttl: '1h' },
          },
        ],
        messages: [{ role: 'user', content: userContent }],
        tools: [EMIT_TRANSLATION_TOOL],
        tool_choice: { type: 'auto' },
        output_config: outputConfigFor(request.model),
      });

      // The tool's arguments stream as input_json deltas rather than text, so
      // progress comes from those.
      let partial = '';
      stream.on('inputJson', (delta) => {
        partial += delta;
        onChunk?.(partial);
      });
      // Collected only, never shown as progress: the progress line stays the
      // tool's arguments, as before.
      let streamedText = '';
      stream.on('text', (delta) => {
        streamedText += delta;
      });

      let message: Anthropic.Message;
      try {
        message = await stream.finalMessage();
      } catch (error) {
        // As in the research pass (FOUND_ISSUES 15.2): the research notes and
        // what this pass streamed so far are kept as raw.
        throw withRaw(toTranslationError(error), paidSoFar(partial, streamedText));
      }

      addUsage(usage, message.usage);

      if (message.stop_reason === 'refusal') {
        throw new TranslationError(
          'refusal',
          'Claude declined to translate this passage.' +
            (message.stop_details && 'explanation' in message.stop_details
              ? ` ${message.stop_details.explanation}`
              : ''),
          { raw: paidSoFar(partial, textOf(message)) || null },
        );
      }

      // The arguments did not come to match the tool's schema (Sonnet 5.6,
      // Opus 5.6). Never read as a card, since the end may be missing; kept
      // as raw, since it was paid for. Not resent by itself: a second paid
      // request is the reader's to ask for, with Retry.
      if (schemaNotMet(message)) {
        throw new TranslationError(
          'parse',
          'Claude’s answer did not come out in the form a card needs, and may be incomplete. Trying again can work.',
          { raw: paidSoFar(partial, textOf(message)) || null },
        );
      }

      // Truncation is not a parse failure and needs a different remedy: retry
      // once with a bigger budget rather than telling the user the reply was
      // malformed.
      //
      // The retry goes to the model's ceiling, not to double (FOUND_ISSUES
      // 113). A request cut off is paid for in full and yields nothing, so
      // the one retry must not be cut off for want of room: at double, a
      // passage whose first 2,580 tokens went on thinking spent its next
      // 5,160 the same way and the card failed after 0.088 USD. The model is
      // not told its limit, so a higher one does not make it write more, and
      // only what is generated is billed. The cost is the bound on a reply
      // that runs away, which for the retry is now the ceiling: 128,000
      // tokens is 1.28 USD on Sonnet 5.6, 2.56 on Opus 5.6 and 5.12 on Fable
      // 5.2. No card of the owner's has done that. The passage is not split
      // into parts instead: at the rates measured on his cards (3.7 tokens of
      // answer and 2.1 of thinking for each estimated token of Arabic) 128,000
      // tokens is a passage of some 55,000 characters, about sixteen times
      // his longest card.
      if (message.stop_reason === 'max_tokens') {
        if (attempt === 0 && budget < ceiling) {
          budget = ceiling;
          earlier = joinNotes(earlier, partial || textOf(message));
          continue;
        }
        throw new TranslationError(
          'truncated',
          `The answer was cut off at the ${budget.toLocaleString()}-token limit, even after retrying with a larger budget. Try translating a shorter passage.`,
          { raw: paidSoFar(partial || textOf(message)) },
        );
      }

      const segments = segmentsFromToolUse(message);
      if (segments) {
        return {
          segments,
          usage,
          costUsd: costOf(request.model, usage),
          raw: partial,
        };
      }

      // The model was told to call the tool but tool_choice auto cannot make it,
      // and a paid response is never thrown away. Fall back to the tolerant
      // text parser.
      const text = textOf(message);
      const parsed = parseSegments(text || partial);
      if (parsed.ok) {
        return { segments: parsed.segments, usage, costUsd: costOf(request.model, usage), raw: text };
      }

      throw new TranslationError(
        'parse',
        `Claude returned no structured output: ${parsed.error}`,
        { raw: paidSoFar(text || partial) },
      );
    }

    throw new TranslationError('api', 'The translation request did not complete.');
  }
}

/** Read the tool call's arguments. */
function segmentsFromToolUse(message: Anthropic.Message): TranslatedSegment[] | null {
  for (const block of message.content) {
    if (block.type !== 'tool_use' || block.name !== EMIT_TOOL_NAME) continue;
    const input = block.input as { segments?: unknown };
    const segments = coerceSegments(input?.segments);
    if (segments.length > 0) return segments;
  }
  return null;
}

function emptyUsage(): TranslationUsage {
  return { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
}

/**
 * The error with what was billed before it, and that usage's cost, unless
 * nothing was. A copy of the running total: the caller's object is not kept.
 */
function withUsage(error: TranslationError, model: string, usage: TranslationUsage): TranslationError {
  const billed =
    usage.inputTokens + usage.outputTokens + usage.cacheReadTokens + usage.cacheWriteTokens > 0;
  if (!billed || error.usage) return error;
  return error.with({ usage: { ...usage }, costUsd: costOf(model, usage) });
}
