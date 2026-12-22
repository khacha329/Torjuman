import type Anthropic from '@anthropic-ai/sdk';
import type { ResearchProfile, SourceQuote, TranslationUsage } from '../types';
import { explainStructureMaxTokens, outputCeilingFor, outputConfigFor, ANTHROPIC_EXPLAIN_MODEL } from './models';
import { parseJsonObject } from './parseSegments';
import { answerWithTool } from './schema';
import { TranslationError } from './TranslationProvider';
import { addUsage, anthropicClient, joinNotes, schemaNotMet, textOf, toTranslationError, withRaw } from './anthropic';

// Explain: Claude's reading of a Sources card's quotes. The paid half of what
// Explain used to be (the owner's order "Split Explain into a free Sources and
// a paid Explain", 2026-12-02): "what is verified should be free, and what is
// the model's reading should be paid for on request and labelled as such."
//
// The quotes are already on the card, each sliced from its page by the app
// and checked (retrieval/library/sourceQuotes.ts), with its reference from the
// source. Explain is one request: the selection and those quotes, numbered as
// the card numbers them. Claude writes an explanation that cites them as [n],
// and that is all it writes. The tool's only field is the explanation, so
// there is nowhere to put a quotation or a reference of its own; a [n] that
// names no quote on the card is removed and counted (`limitCitations`), so
// every marker left points at a quote the user can read and check.
//
// Until 2026-12-02 Explain made three requests: Claude wrote the search terms,
// then the explanation with the passages it picked from whole pages, then the
// passages' prose was translated. The terms are now the user's (or Gemini's,
// when asked), the passages the app's, and a quote's English is asked for per
// quote on Gemini (translation/sources.ts). A paid reply is still never thrown
// away: a failure keeps what came back (FOUND_ISSUES 54).

/**
 * Explain runs on Claude whatever the active profile's provider. Exported so
 * the reader names no provider (restructure Phase 3 step 3q, the owner's
 * Q10). The request is written for Claude's tool use; a second provider would
 * be a change of its own.
 */
export const EXPLAIN_PROVIDER_ID = 'anthropic' as const;

/**
 * The model every explanation runs on, whatever the active profile's model
 * (the owner's order of 2026-12-22; the reason is at ANTHROPIC_EXPLAIN_MODEL).
 * Exported here for the same reason as the provider id above.
 */
export const EXPLAIN_MODEL = ANTHROPIC_EXPLAIN_MODEL;

// Strict, so a call's input always matches its schema; strict needs
// `additionalProperties: false` on every object.
const EXPLAIN_TOOL_NAME = 'emit_explanation';
const EXPLAIN_TOOL = {
  name: EXPLAIN_TOOL_NAME,
  description: 'Return the explanation.',
  strict: true,
  input_schema: {
    type: 'object' as const,
    properties: {
      explanation: {
        type: 'string',
        description:
          'What the phrase means as a concept, in plain English for a non-native speaker, citing the numbered quotes as [1], [2] … where they support a statement.',
      },
    },
    required: ['explanation'],
    additionalProperties: false,
  },
};

const EXPLAIN_SYSTEM = `You are helping someone prepare a study circle on classical Islamic
Arabic scholarship. He reads Arabic fluently and already understands the words
of the phrase he is asking about. His question is what the phrase means as a
CONCEPT — how the scholars use it, what it covers, where they draw its limits.

Numbered quotes from books are supplied below. The app found them and copied
them from the books; they are all you have.

RULES

1. Use only the supplied quotes. Add no fact, quotation, opinion or reference
   from memory.
2. Cite a quote as [n], with its number, after each statement it supports. One
   number in each pair of brackets: [2][5], not [2, 5]. Cite no number that is
   not supplied.
3. Never quote a book yourself and never write a book title, an author's name
   as a citation, a volume, a page or a link. The card shows each quote with
   its reference beside your explanation.
4. A quote marked as a footnote is the editor's or a commentator's note, not
   the book's author: attribute what it says to the editor, never to the
   author.
5. Do not translate a Qurʾānic verse or a ḥadīth; refer to it ("the verse in
   [2]"). The card gives its verified translation.
6. Plain, clear English suited to a non-native speaker. Keep Arabic technical
   terms in Arabic script with a brief gloss.
7. If the quotes do not settle the question, say so rather than filling the gap.`;

export interface ExplainRun {
  apiKey: string;
  model: string;
  /** The selected text. */
  selection: string;
  /** The card's quotes, as numbered there. */
  quotes: SourceQuote[];
  profile: ResearchProfile;
  /**
   * Told for each HTTP request the client sends that Claude answers, the
   * SDK's own retries and the retry at the model's ceiling included, for the
   * reader's session line (FOUND_ISSUES 159).
   */
  onRequest?: () => void;
}

export interface ExplainResult {
  /** The explanation, its [n] markers limited to the card's quotes. */
  text: string;
  /** Markers removed because no quote on the card had their number. */
  removedCitations: number;
  usage: TranslationUsage;
  /** The reply as it came, before the markers were limited. */
  raw: string;
}

/** A source's field as an attribute value: a title may hold a quotation mark. */
function attribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

/** A quote as the request gives it: its number, book, author, and whether it is a footnote. Exported for check V. */
export function describeQuote(quote: SourceQuote): string {
  const kind = quote.speaker === 'editor' ? ' kind="footnote (the editor’s or a commentator’s note, not the author’s)"' : '';
  return `<quote n="${quote.number}" book="${attribute(quote.ref.bookTitle)}" author="${attribute(quote.ref.author)}"${kind}>\n${quote.arabic}\n</quote>`;
}

/**
 * The explanation with every [n] that names no quote on the card taken out,
 * and how many were. A bracket of several numbers ([2, 9]) keeps the ones on
 * the card. A range ([2-4], [2–4]) stays only when every number in it is on
 * the card, and otherwise goes whole, counted once. Arabic-Indic digits
 * ([٣]) are read as numbers, so a citation written in them is checked too.
 * Exported for check V.
 */
export function limitCitations(text: string, numbers: ReadonlySet<number>): { text: string; removed: number } {
  let removed = 0;
  const digit = '[0-9٠-٩]';
  const item = `${digit}+(?:\\s*[-–]\\s*${digit}+)?`;
  const marker = new RegExp(` ?\\[\\s*(${item}(?:\\s*[,،]\\s*${item})*)\\s*\\]`, 'g');
  const toNumber = (written: string) => Number(written.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)));
  const limited = text.replace(marker, (whole, list: string) => {
    const items = list.split(/\s*[,،]\s*/);
    const kept = items.filter((entry) => {
      const [from, to = from] = entry.split(/\s*[-–]\s*/).map(toNumber);
      if (to < from) return false;
      for (let n = from; n <= to; n++) if (!numbers.has(n)) return false;
      return true;
    });
    removed += items.length - kept.length;
    if (kept.length === items.length) return whole;
    if (kept.length === 0) return '';
    return `${whole.startsWith(' ') ? ' ' : ''}[${kept.join(', ')}]`;
  });
  return { text: limited, removed };
}

export async function explainQuotes(run: ExplainRun): Promise<ExplainResult> {
  if (run.quotes.length === 0) {
    throw new TranslationError('api', 'This card has no quotes to explain.');
  }
  const client = anthropicClient(run.apiKey, run.onRequest);
  const usage: TranslationUsage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  const user =
    `<phrase>\n${run.selection}\n</phrase>\n\n` +
    `<what_to_look_for>\n${run.profile.focus}\n</what_to_look_for>\n\n` +
    `<answer_shape>\n${run.profile.output}\n</answer_shape>\n\n` +
    `<quotes>\n${run.quotes.map(describeQuote).join('\n\n')}\n</quotes>\n\n` +
    'Explain what this phrase means as a concept, from these quotes only.';
  const answer = await askWithTool(
    client,
    run.model,
    { system: answerWithTool(EXPLAIN_SYSTEM, EXPLAIN_TOOL_NAME), user, tool: EXPLAIN_TOOL, budget: explainStructureMaxTokens(run.selection, run.model) },
    usage,
  );
  if (typeof answer.fields.explanation !== 'string' || answer.fields.explanation.trim() === '') {
    throw new TranslationError('parse', 'No explanation was returned.', { raw: answer.raw || null, usage });
  }
  const limited = limitCitations(answer.fields.explanation, new Set(run.quotes.map((quote) => quote.number)));
  return { text: limited.text, removedCitations: limited.removed, usage, raw: answer.raw };
}

/**
 * One request that answers through a tool: streamed, retried once at the
 * model's ceiling when cut off at its limit (as translation's and the old
 * structuring pass's were: FOUND_ISSUES 113, 114), and read from the tool
 * call, or from JSON written as text when the model answered in prose
 * (tool_choice is auto: current models reject a forced one). `raw` is every
 * reply's text and tool arguments, joined. A failure carries the tokens
 * spent, so the card can price what was paid for.
 */
async function askWithTool(
  client: Anthropic,
  model: string,
  step: { system: string; user: string; tool: { name: string }; budget: number },
  usage: TranslationUsage,
): Promise<{ fields: Record<string, unknown>; raw: string }> {
  const ceiling = outputCeilingFor(model);
  let budget = step.budget;
  let earlier = '';
  let inFlight = '';
  try {
    for (let attempt = 0; ; attempt++) {
      inFlight = '';
      const stream = client.messages.stream({
        model,
        max_tokens: budget,
        system: step.system,
        messages: [{ role: 'user', content: step.user }],
        tools: [step.tool as Anthropic.Tool],
        tool_choice: { type: 'auto' },
        output_config: outputConfigFor(model),
      });
      stream.on('inputJson', (delta) => {
        inFlight += delta;
      });
      stream.on('text', (delta) => {
        inFlight += delta;
      });
      const message = await stream.finalMessage();
      addUsage(usage, message.usage);

      // Arguments that never matched the schema (Sonnet 5.6): the explanation
      // may stop part-way, so it is kept as raw and not shown as finished.
      if (schemaNotMet(message)) {
        throw new TranslationError(
          'parse',
          'Claude’s explanation did not come out in the form asked for, and may be incomplete. Trying again can work.',
          { raw: joinNotes(earlier, inFlight) || null },
        );
      }

      if (message.stop_reason === 'max_tokens') {
        earlier = joinNotes(earlier, inFlight);
        if (attempt === 0 && budget < ceiling) {
          budget = ceiling;
          continue;
        }
        throw new TranslationError(
          'truncated',
          attempt === 0
            ? `The reply was cut off at the ${budget.toLocaleString()}-token limit.`
            : `The reply was cut off at the ${budget.toLocaleString()}-token limit, even after retrying with a larger budget.`,
          { raw: earlier || null },
        );
      }

      const call = message.content.find(
        (block): block is Anthropic.ToolUseBlock => block.type === 'tool_use' && block.name === step.tool.name,
      );
      const text = textOf(message);
      const raw = joinNotes(earlier, call ? JSON.stringify(call.input) : text);
      const fields = (call?.input ?? parseJsonObject(text)) as Record<string, unknown> | null;
      if (!fields || typeof fields !== 'object') {
        throw new TranslationError('parse', 'The reply could not be read.', { raw: raw || null });
      }
      return { fields, raw };
    }
  } catch (error) {
    const failed = withRaw(toTranslationError(error), joinNotes(earlier, inFlight));
    throw failed.usage ? failed : failed.with({ usage: { ...usage } });
  }
}
