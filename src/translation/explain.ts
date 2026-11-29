import type Anthropic from '@anthropic-ai/sdk';
import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import type { LocalSourceRef, TranslationUsage, WebSourceRef } from '../types';
import { normalize } from '../lib/arabic';
import {
  explainStructureMaxTokens,
  outputCeilingFor,
  outputConfigFor,
  ANTHROPIC_EXPLAIN_FALLBACK_MODEL,
  isClaudeModel,
} from './models';
import { parseJsonObject } from './parseSegments';
import { answerWithTool } from './schema';
import { TranslationError } from './TranslationProvider';
import {
  addUsage,
  anthropicClient,
  joinNotes,
  textOf,
  toTranslationError,
  WEB_SEARCH_TOOL,
  withRaw,
} from './anthropic';

// "What does this phrase mean?" — a research question, not a translation one.
//
// The user understands the words; what is unclear is the concept. So this
// searches his own library first, then the web, and returns an explanation with
// citations. It never touches the translation card it hangs from.

/**
 * Explain runs on Claude whatever the active profile's provider: its research
 * pass is Anthropic's server-side web search. Exported so the reader names no
 * provider (restructure Phase 3 step 3q, the owner's Q10).
 */
export const EXPLAIN_PROVIDER_ID = 'anthropic' as const;

/**
 * The model an Explain card runs on: the profile's own when it is a Claude
 * model, otherwise ANTHROPIC_EXPLAIN_FALLBACK_MODEL. Moved from
 * ui/reader/useExplanations.ts in step 3q, verbatim but for the parameter's
 * name.
 */
export function explainModelFor(profileModel: string): string {
  return isClaudeModel(profileModel)
    ? profileModel
    : ANTHROPIC_EXPLAIN_FALLBACK_MODEL;
}

export interface ExplainResult {
  explanation: string;
  localSources: LocalSourceRef[];
  webSources: WebSourceRef[];
  usage: TranslationUsage;
  costUsd: number | null;
}

const EXPLAIN_TOOL_NAME = 'emit_explanation';

// Strict, so a call's input always matches this schema; that requires
// `additionalProperties: false` on every object, the nested source included.
const EXPLAIN_TOOL = {
  name: EXPLAIN_TOOL_NAME,
  description: 'Return the explanation and the sources it rests on.',
  strict: true,
  input_schema: {
    type: 'object' as const,
    properties: {
      explanation: {
        type: 'string',
        description:
          'What the phrase means as a concept, in plain English for a non-native speaker. Grounded in the supplied sources.',
      },
      localSourceIds: {
        type: 'array',
        items: { type: 'string' },
        description: 'IDs of the supplied library passages actually relied on.',
      },
      webSources: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            url: { type: 'string' },
            title: { type: 'string' },
            siteName: { type: 'string' },
            excerpt: {
              type: 'string',
              description:
                'One or two sentences showing relevance. Never a reproduction of the article.',
            },
          },
          required: ['url', 'title', 'excerpt'],
          additionalProperties: false,
        },
      },
    },
    required: ['explanation'],
    additionalProperties: false,
  },
};

const SYSTEM = `You are helping someone prepare a study circle on classical Islamic
Arabic scholarship. He reads Arabic fluently and already understands the words
of the phrase he is asking about. His question is what the phrase means as a
CONCEPT — how the scholars use it, what it covers, where they draw its limits.

Answer that question, not the translation.

RULES

1. Passages from the user's own library are supplied below. They are the better
   source: cite them in preference to anything from the web.
2. Every claim from the web must carry its link. Make no uncited assertions.
3. Web excerpts are one or two sentences, enough to show relevance. Never
   reproduce a section of an article, and never assemble a paraphrase dense
   enough to substitute for reading the source.
4. Prefer scholarly and institutional sources. Treat forum and Q&A material as
   weak, and say so if you rely on it.
5. Plain, clear English suited to a non-native speaker. Keep Arabic technical
   terms in Arabic script with a brief gloss.
6. If the sources do not settle the question, say so rather than filling the
   gap.`;

/**
 * Search the user's own imported books for the phrase's key terms.
 *
 * This runs before any web call, and is the higher-quality path: offline, free,
 * and citable to a ج/ص the user can turn to directly.
 */
export async function searchLibrary(
  storage: StorageAdapter,
  phrase: string,
  excludeBookId: string,
  limit = 8,
): Promise<LocalSourceRef[]> {
  // Reference works — Fatḥ al-Bārī, an-Nawawī's sharḥ — are exactly what this
  // should be searching, alongside the reading library. Only dictionaries are
  // excluded, being keyed by root rather than passage.
  const books = (await storage.listBooks()).filter(
    (book) => book.role !== 'dictionary' && book.importStatus !== 'pending',
  );
  if (books.length === 0) return [];

  // Key terms: the longest words carry the most signal, and stopwords carry
  // none. Searching the whole phrase verbatim almost never hits.
  const terms = normalize(phrase)
    .split(' ')
    .filter((word) => word.length >= 4)
    .sort((a, b) => b.length - a.length)
    .slice(0, 3);
  if (terms.length === 0) return [];

  const found: LocalSourceRef[] = [];

  for (const book of books) {
    const meta = new Map(
      (await storage.listPageMeta(book.id)).map((entry) => [entry.pageIndex, entry]),
    );

    for (const term of terms) {
      const hits = await storage.searchBlocks(book.id, term, 4);
      for (const hit of hits) {
        // The passage being asked about is not evidence about itself.
        if (book.id === excludeBookId && hit.block.normalized.includes(normalize(phrase))) {
          continue;
        }
        if (found.some((existing) => existing.blockId === hit.block.id)) continue;

        const pageIndex = Number(hit.block.pageId.split(':p')[1] ?? 0);
        const page = meta.get(pageIndex);

        found.push({
          bookId: book.id,
          blockId: hit.block.id,
          bookTitle: book.title,
          volume: page?.volume ?? null,
          printPage: page?.printPage ?? null,
          excerpt: hit.block.text.slice(0, 400),
        });
        if (found.length >= limit) return found;
      }
    }
  }

  return found;
}

/**
 * Two passes: research freely first, then structure the result. The split
 * dates from forced tool_choice, which prevented the model from calling the
 * web-search tool at all; it is kept as it is through the model upgrade.
 */
export async function explainPhrase(options: {
  apiKey: string;
  model: string;
  phrase: string;
  context: string;
  localSources: LocalSourceRef[];
  onProgress?: (partial: string) => void;
}): Promise<ExplainResult> {
  const client = anthropicClient(options.apiKey);

  const usage: TranslationUsage = {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  };

  const library = options.localSources
    .map(
      (source, index) =>
        `<passage id="L${index}" book="${source.bookTitle}">\n${source.excerpt}\n</passage>`,
    )
    .join('\n\n');

  const question =
    `<phrase>\n${options.phrase}\n</phrase>\n\n` +
    `<surrounding_text>\n${options.context}\n</surrounding_text>\n\n` +
    (library
      ? `<library_passages>\n${library}\n</library_passages>\n\n`
      : '<library_passages>(nothing in the library matched)</library_passages>\n\n') +
    'Explain what this phrase means as a concept. Search the web only for what the ' +
    'library passages do not settle.';

  // Pass 1 — research, free-form, web search on.
  let notes = '';
  const messages: Anthropic.MessageParam[] = [{ role: 'user', content: question }];
  // What the reply in flight has written so far: the research turn's text,
  // or the structuring pass's tool arguments and text. With the notes, it is
  // the raw a failure keeps (FOUND_ISSUES 54), as translate keeps its own
  // (withRaw, FOUND_ISSUES 15.2); Explain threw the mapped error without it.
  let inFlight = '';
  // What a structuring reply cut off at its limit had streamed: paid for, so
  // kept as raw with the notes if the retry fails too.
  let earlier = '';

  try {
    for (let turn = 0; turn < 4; turn++) {
      const stream = client.messages.stream({
        model: options.model,
        max_tokens: 8000,
        system: SYSTEM,
        messages,
        tools: [WEB_SEARCH_TOOL],
        output_config: outputConfigFor(options.model),
      });

      let turnText = '';
      // Text blocks are joined with a newline, as textOf joins them in the
      // notes; progress ran them together until FOUND_ISSUES 15.3.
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
        inFlight = turnText;
        options.onProgress?.(joinNotes(notes, turnText));
      });

      const message = await stream.finalMessage();
      addUsage(usage, message.usage);
      notes = joinNotes(notes, textOf(message));
      inFlight = '';

      if (message.stop_reason === 'pause_turn') {
        messages.push({ role: 'assistant', content: message.content });
        continue;
      }
      break;
    }

    // Pass 2 — structure it. No search; the prompt asks for the tool, since the
    // current models reject a forced tool_choice.
    //
    // The limit has room for the model's thinking, which counts against it
    // (explainStructureMaxTokens, FOUND_ISSUES 114). The two replies measured
    // cut off at the limit carried none of the tool's arguments (each began
    // the call and sent nothing of it), and were reported as "No structured
    // explanation was returned", a parse failure, after the research had been
    // paid for. A reply cut off after its `explanation` parameter had streamed
    // whole would carry that parameter; it used to become a card with its
    // sources missing, and is now retried like any reply cut off, as
    // translation's are.
    // It is retried once at the model's ceiling instead, as translation's is
    // (AnthropicProvider, FOUND_ISSUES 113), and only then reported, as cut
    // off. One retry: a request cut off is paid for in full and yields
    // nothing, so climbing by steps would pay for each. The model is not told
    // its limit, so the higher one does not make it write more; the cost is
    // the bound on a reply that runs away, 128,000 tokens on the current
    // models: 1.28 USD on Sonnet 5.5, 2.56 on Opus 5.5, 6.40 on Fable 5.1 and
    // 0.064 on Haiku 5.5 at PRICES.
    const ceiling = outputCeilingFor(options.model);
    let budget = explainStructureMaxTokens(options.phrase, options.model);
    let final: Anthropic.Message;
    for (let attempt = 0; ; attempt++) {
      inFlight = '';
      const structured = client.messages.stream({
        model: options.model,
        max_tokens: budget,
        system: answerWithTool(SYSTEM, EXPLAIN_TOOL_NAME),
        messages: [
          {
            role: 'user',
            content: `${question}\n\n<research_notes>\n${notes}\n</research_notes>\n\nNow return the structured explanation.`,
          },
        ],
        tools: [EXPLAIN_TOOL],
        tool_choice: { type: 'auto' },
        output_config: outputConfigFor(options.model),
      });
      structured.on('inputJson', (delta) => {
        inFlight += delta;
      });
      structured.on('text', (delta) => {
        inFlight += delta;
      });

      final = await structured.finalMessage();
      addUsage(usage, final.usage);
      if (final.stop_reason !== 'max_tokens') break;

      earlier = joinNotes(earlier, inFlight);
      inFlight = '';
      if (attempt === 0 && budget < ceiling) {
        budget = ceiling;
        continue;
      }
      throw new TranslationError(
        'truncated',
        attempt === 0
          ? `The explanation was cut off at the ${budget.toLocaleString()}-token limit.`
          : `The explanation was cut off at the ${budget.toLocaleString()}-token limit, even after retrying with a larger budget.`,
        { raw: joinNotes(notes, earlier) || null },
      );
    }

    const call = final.content.find(
      (block): block is Anthropic.ToolUseBlock =>
        block.type === 'tool_use' && block.name === EXPLAIN_TOOL_NAME,
    );

    // tool_choice auto cannot make the model call the tool. When it answers in
    // text instead, it has usually written the same JSON there, and a reply
    // that has been paid for is recovered rather than thrown away.
    const text = textOf(final);
    const recovered = call ? null : parseJsonObject(text);
    const fields = (call?.input ?? recovered) as Record<string, unknown> | null;

    if (!fields || typeof fields.explanation !== 'string') {
      throw new TranslationError('parse', 'No structured explanation was returned.', {
        raw: text || notes,
      });
    }

    const input = {
      explanation: fields.explanation,
      localSourceIds: Array.isArray(fields.localSourceIds)
        ? fields.localSourceIds.filter((id): id is string => typeof id === 'string')
        : undefined,
      webSources: Array.isArray(fields.webSources)
        ? (fields.webSources as unknown[]).filter(
            (source): source is WebSourceRef =>
              typeof source === 'object' &&
              source !== null &&
              typeof (source as WebSourceRef).url === 'string',
          )
        : undefined,
    };

    const usedIds = new Set(input.localSourceIds ?? []);
    const usedLocal = options.localSources.filter((_, index) => usedIds.has(`L${index}`));

    return {
      explanation: input.explanation ?? '',
      // If nothing was cited explicitly, keep what was offered — the passages
      // are the user's own and are worth showing either way.
      localSources: usedLocal.length > 0 ? usedLocal : options.localSources,
      webSources: (input.webSources ?? []).filter((source) => Boolean(source.url)),
      usage,
      costUsd: null,
    };
  } catch (error) {
    // The notes and the reply in flight, unless the error has raw of its own
    // (the parse error above keeps the unreadable reply, or the notes).
    throw withRaw(toTranslationError(error), [notes, earlier, inFlight].reduce(joinNotes, ''));
  }
}
