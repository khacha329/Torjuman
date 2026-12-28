// Every model ID and price in the app, in one file so they are trivial to
// update when a provider ships a new model.
//
// Verified against the providers' own current documentation rather than
// recalled: Anthropic's model list (docs.claude.com) and ai.google.dev's model
// page. A stale ID returns an error whose message does not say "stale ID", so
// this is deliberately the only place they appear.

import type { ModelOption } from './TranslationProvider';
import type { TranslationUsage } from '../types';

// ---------------------------------------------------------------- Anthropic

// Constants rather than string literals at the call sites, so that a grep for
// "claude-" in src/ finds this file and nothing else.
export const CLAUDE_FABLE_5_2 = 'claude-fable-5-2';
export const CLAUDE_OPUS_5_6 = 'claude-opus-5-6';
export const CLAUDE_SONNET_5_6 = 'claude-sonnet-5-6';
export const CLAUDE_HAIKU_5_5 = 'claude-haiku-5-5';

// Earlier versions. Still served, and still named on cards made with
// them, so they keep a price and a label — but they are no longer offered.
export const CLAUDE_FABLE_5_1 = 'claude-fable-5-1';
export const CLAUDE_OPUS_5_5 = 'claude-opus-5-5';
export const CLAUDE_SONNET_5_5 = 'claude-sonnet-5-5';
export const CLAUDE_OPUS_5 = 'claude-opus-5';
export const CLAUDE_SONNET_5 = 'claude-sonnet-5';
export const CLAUDE_HAIKU_4_5 = 'claude-haiku-4-5';

export const ANTHROPIC_MODELS: ModelOption[] = [
  {
    id: CLAUDE_HAIKU_5_5,
    label: 'Haiku 5.5 — everyday reading',
    note: 'By far the cheapest; now and then takes the author’s retelling for ḥadīth, or a short ḥadīth for prose',
  },
  {
    id: CLAUDE_SONNET_5_6,
    label: 'Sonnet 5.6 — lessons and ḥadīth',
    note: 'Twenty times the price of Haiku; for passages full of ḥadīth and anything you will teach from',
  },
  {
    id: CLAUDE_OPUS_5_6,
    label: 'Opus 5.6 — highest quality',
    note: 'Twice the price of Sonnet; rarely necessary here',
  },
  {
    id: CLAUDE_FABLE_5_2,
    label: 'Fable 5.2 — hardest texts only',
    note: 'Four times the price of Sonnet and slower; for passages the others get wrong',
  },
];

/**
 * What a profile runs on when it is put on Claude and names no Claude model of
 * its own. Haiku by the owner's decision of 2026-12-22, after it was tried on
 * their own cards (README, "Testing a model against the owner's own cards").
 * A saved profile keeps the model it names.
 */
export const ANTHROPIC_DEFAULT_MODEL = CLAUDE_HAIKU_5_5;

/** Checking a key needs a model; the cheapest one will do. */
export const ANTHROPIC_KEY_CHECK_MODEL = CLAUDE_HAIKU_5_5;

/** The reader's "Meaning" lookup: a tiny request, so the cheapest model. */
export const ANTHROPIC_GLOSS_MODEL = CLAUDE_HAIKU_5_5;

// Small in, small out. The answer itself is a few hundred tokens, but
// Haiku 5.5 thinks by default and thinking counts against this limit,
// so it leaves room for some. Billing is on what is actually generated.
export const GLOSS_MAX_TOKENS = 2000;

// A glance, not an article: the least thinking that does the job. Haiku
// 5.5's own default is `medium`.
export const GLOSS_OUTPUT_CONFIG: { effort: Effort } = { effort: 'low' };

/**
 * The verified excerpt of a part (FOUND_ISSUES 138): a model picks which
 * numbered sentences of a ḥadīth's published English render the quoted
 * Arabic, and answers with two integers. A small choice over a short
 * request, so the cheapest Claude model, whenever a Claude key is set,
 * whatever the card's provider (DECISIONS, "Decided for 138"). Measured on
 * the owner's 73 live requests (FOUND_ISSUES 138): a median of 1,582 tokens
 * in (at most 13,246) and 184 out, thinking included: 0.00034 USD each at
 * `PRICES`, where Sonnet (5.5 or 5.6, one price) would be about 0.005.
 */
export const ANTHROPIC_EXCERPT_MODEL = CLAUDE_HAIKU_5_5;

// A choice of two numbers needs little thinking. Haiku 5.5 thinks by default
// at `medium` (the claude-api skill, read 2026-11-30), and the skill's advice
// for a short-output route is a lower effort rather than `disabled`, which it
// says can make the model skip a tool call it needs.
export const EXCERPT_OUTPUT_CONFIG: { effort: Effort } = { effort: 'low' };

/** The answer itself: a tool call of three fields. */
const EXCERPT_ANSWER_TOKENS = 256;

/**
 * max_tokens for the excerpt's request: its small answer and, on a model that
 * thinks unasked, the room translation and Explain have (`withThinkingRoom`),
 * since thinking counts against the limit (FOUND_ISSUES 113, 114). 16,256 on
 * Haiku 5.5; billing is on what is generated, and a reply that ran away to
 * the limit would cost 0.008 USD there.
 */
export function excerptMaxTokens(model: string): number {
  return withThinkingRoom(EXCERPT_ANSWER_TOKENS, model);
}

/**
 * Gemini's `maxOutputTokens` for the excerpt where no Claude key is set. The
 * figure QUL compile sends (qul/compile.ts); not measured for this request,
 * and not checked against Gemini's documentation of what its thinking
 * models count in it. A reply cut off there shows no excerpt.
 */
export const GEMINI_EXCERPT_MAX_OUTPUT_TOKENS = 4000;

/**
 * Gemini's `maxOutputTokens` for a saved masʾala's question
 * (masala/question.ts), which is one line. The excerpt's figure, for its
 * reason: what a thinking model spends before the line may count in it. A reply
 * cut off there leaves the card its heading.
 */
export const MASALA_QUESTION_MAX_OUTPUT_TOKENS = 4000;

/**
 * Explain runs on Claude even when the active profile is on Gemini: its one
 * request (translation/explain.ts) is written for Claude's tool use, and the
 * owner's order of 2026-12-02 keeps the paid reading on Claude. And it runs
 * on this one model whatever the profile's Claude model is (the owner's order
 * of 2026-12-22): it followed the profile until then, so a profile moved to
 * Haiku for cheaper translation would have moved Explain to Haiku with it,
 * and nothing would have said so.
 */
export const ANTHROPIC_EXPLAIN_MODEL = CLAUDE_SONNET_5_6;

/**
 * Labels for models no longer offered, so a card made with one still shows
 * which model wrote it rather than a bare ID.
 */
export const SUPERSEDED_ANTHROPIC_MODELS: ModelOption[] = [
  { id: CLAUDE_SONNET_5_5, label: 'Sonnet 5.5', note: 'Previous version' },
  { id: CLAUDE_OPUS_5_5, label: 'Opus 5.5', note: 'Previous version' },
  { id: CLAUDE_FABLE_5_1, label: 'Fable 5.1', note: 'Previous version' },
  { id: CLAUDE_SONNET_5, label: 'Sonnet 5', note: 'Previous generation' },
  { id: CLAUDE_HAIKU_4_5, label: 'Haiku 4.5', note: 'Previous generation' },
  { id: CLAUDE_OPUS_5, label: 'Opus 5', note: 'Previous generation' },
];

/**
 * What a saved profile pinned to a superseded model moves to on load.
 *
 * These are still served (see docs.claude.com's deprecations page), so this is
 * a choice rather than a forced repair: the profile follows its tier forward,
 * to the current version in one step (`successorModel` looks up once).
 * Cards keep the model that actually produced them.
 */
const ANTHROPIC_SUCCESSORS: Record<string, string> = {
  [CLAUDE_SONNET_5_5]: CLAUDE_SONNET_5_6,
  [CLAUDE_OPUS_5_5]: CLAUDE_OPUS_5_6,
  [CLAUDE_FABLE_5_1]: CLAUDE_FABLE_5_2,
  [CLAUDE_SONNET_5]: CLAUDE_SONNET_5_6,
  [CLAUDE_HAIKU_4_5]: CLAUDE_HAIKU_5_5,
  [CLAUDE_OPUS_5]: CLAUDE_OPUS_5_6,
};

/**
 * The model a profile should run on now, given the one it was saved with.
 * Claude's superseded models follow their tier forward; Gemini's retired ones
 * go where Google routes them (GEMINI_SUCCESSORS).
 */
export function successorModel(model: string): string {
  return ANTHROPIC_SUCCESSORS[model] ?? GEMINI_SUCCESSORS[model] ?? model;
}

/**
 * Where an overloaded Claude call goes next, in order (the owner's answer,
 * 2026-11-26: cheaper Claude models first, then Gemini). Most expensive
 * first, so the models after a profile's own are the cheaper ones: a
 * fallback never costs more per token than the model that failed. A model
 * not on this list (a superseded one) has no Claude step and goes straight
 * to Gemini.
 */
export const ANTHROPIC_FALLBACK_ORDER: string[] = [
  CLAUDE_FABLE_5_2,
  CLAUDE_OPUS_5_6,
  CLAUDE_SONNET_5_6,
  CLAUDE_HAIKU_5_5,
];

/**
 * The one Claude model an overloaded Gemini chain crosses to, when a Claude
 * key is set and Settings allows crossing providers: the cheapest.
 */
export const ANTHROPIC_CROSS_FALLBACK_MODEL = CLAUDE_HAIKU_5_5;

/** True for any Claude model ID, current or not. */
export function isClaudeModel(model: string | undefined): boolean {
  return Boolean(model?.startsWith('claude-'));
}

type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

/**
 * Effort, where a model's default is not what this app wants.
 *
 * Opus 5.6 defaults to `medium`, as Opus 5.5 did, one level below Opus 5.
 * Someone choosing Opus here has chosen it for quality, so it runs at `high` —
 * what Opus 5 did when the parameter was omitted. Every other model is left at
 * its own default. For Sonnet that default changed: `high` on 5.5, `medium` on
 * 5.6 (the claude-api skill and the model's page, read 2026-12-22), which also
 * says a level does not mean the same amount of thinking on both.
 */
const EFFORT: Record<string, Effort> = {
  [CLAUDE_OPUS_5_6]: 'high',
  // Superseded, kept so a request on it is the request it was.
  [CLAUDE_OPUS_5_5]: 'high',
};

/**
 * Models that get the app's own segment rules after the profile's
 * (`SEGMENT_RULES`, prompt.ts), because on the profile alone they put the
 * commentator's words into a ḥadīth segment, where they have no English, and
 * write the glossary's Arabic phrases in English (FOUND_ISSUES 244 and 245,
 * measured on the owner's cards). Only these: every other model's request
 * stays the request it was.
 */
const NEEDS_SEGMENT_RULES = new Set<string>([CLAUDE_HAIKU_5_5]);

export function needsSegmentRules(model: string): boolean {
  return NEEDS_SEGMENT_RULES.has(model);
}

/** The request's `output_config`, or undefined where the model's default stands. */
export function outputConfigFor(model: string): { effort: Effort } | undefined {
  const effort = EFFORT[model];
  return effort ? { effort } : undefined;
}

// ------------------------------------------------------- Call parameters
//
// The call parameters that were still written inline at their call sites
// (FOUND_ISSUES 4 and the last paragraph of 11), moved here with their values
// unchanged so every request is the request it was (check Q's record, not
// re-recorded). They carried no comment of their own where they were.

/** QUL compile's output limit, the same on both branches (qul/compile.ts: Claude's `max_tokens`, Gemini's `maxOutputTokens`). */
export const COMPILE_MAX_TOKENS = 4000;

/** The translation's research pass (translation with external lookup, providers/AnthropicProvider.ts): `max_tokens` of each turn. */
export const RESEARCH_MAX_TOKENS = 8000;

/** The most turns the research pass takes when Claude pauses (`pause_turn`) between searches. */
export const MAX_RESEARCH_TURNS = 4;

/** The web-search tool's `max_uses` (anthropic.ts WEB_SEARCH_TOOL): at most five searches per request. */
export const WEB_SEARCH_MAX_USES = 5;

/**
 * How many times a Gemini translation retries a 429 (providers/GeminiProvider.ts):
 * four requests at most, waiting 2 s, 4 s and 8 s, or what the API asked for.
 */
export const GEMINI_MAX_RETRIES = 3;

// ------------------------------------------------------------------- Gemini

// The four Gemini models the API's model page lists as stable for text
// (aistudio.google.com/docs/models, which ai.google.dev/gemini-api/docs/models
// now redirects to; read 2026-11-26). Until then the app offered
// gemini-3.7-flash, which the page no longer lists (its deprecations page says
// requests to it are routed to gemini-3.8-flash), and the two 2.5 models,
// which Google has closed to new keys: "Access to the 2.5 models is limited
// to users who have actively used them in the past."
export const GEMINI_3_8_FLASH = 'gemini-3.8-flash';
export const GEMINI_3_6_FLASH = 'gemini-3.6-flash';
export const GEMINI_3_5_FLASH_LITE = 'gemini-3.5-flash-lite';
export const GEMINI_3_1_FLASH_LITE = 'gemini-3.1-flash-lite';

// No longer offered, and still named on cards made with them.
export const GEMINI_3_7_FLASH = 'gemini-3.7-flash';
export const GEMINI_2_5_FLASH = 'gemini-2.5-flash';
export const GEMINI_2_5_PRO = 'gemini-2.5-pro';

/**
 * Offered, and in the order an overloaded Gemini call falls back through
 * (the owner's order, 2026-11-26): the profile's own model first, then every
 * other one in this order.
 */
export const GEMINI_MODELS: ModelOption[] = [
  {
    id: GEMINI_3_8_FLASH,
    label: 'Flash 3.8 — newest',
    note: 'The newest Flash model (September 2026)',
  },
  {
    id: GEMINI_3_6_FLASH,
    label: 'Flash 3.6',
    note: 'The previous Flash model (July 2026)',
  },
  {
    id: GEMINI_3_5_FLASH_LITE,
    label: 'Flash Lite 3.5 — recommended',
    note: 'Lowest latency and cost; weakest on dense commentary',
  },
  {
    id: GEMINI_3_1_FLASH_LITE,
    label: 'Flash Lite 3.1 — oldest',
    note: 'Google may shut it down from 7 May 2027',
  },
];

/** The owner's choice: the one that works on the owner's key (2026-11-26). */
export const GEMINI_DEFAULT_MODEL = GEMINI_3_5_FLASH_LITE;

/**
 * What a Sources card asks of a model, other than Claude's explanation:
 * "Suggest terms" (one to four Arabic search phrases) and a quote's prose
 * translated. Always Gemini Flash-Lite, the default above, whatever the
 * active profile (the owner's order "Split Explain into a free Sources and a
 * paid Explain", 2026-12-02): both are small, asked for one at a time, and
 * free on Gemini's free tier, which keeps Sources free.
 */
export const SOURCES_PROVIDER_ID = 'gemini' as const;
export const SOURCES_GEMINI_MODEL = GEMINI_DEFAULT_MODEL;

/**
 * Reading mode's quick translation of a tapped paragraph: always Gemini, on
 * its default model, whatever the active profile's provider (the owner's
 * spec, 2026-12-01: "Gemini Flash-Lite (the default from models.ts)"). A
 * quick translation is the card pipeline on a cheaper model, not a weaker
 * rule: the profile's prompt and glossary, the fallback chain and the
 * cross-provider switch all apply (ui/reader/useQuickTranslations.ts).
 */
export const QUICK_TRANSLATION_PROVIDER = 'gemini' as const;
export const QUICK_TRANSLATION_MODEL = GEMINI_DEFAULT_MODEL;

/**
 * Machine vowelling (translation/tashkil.ts): Gemini on its default model,
 * like a quick translation, one request per Reading mode paragraph or per
 * press of a card's Vowels (translation/cardVowelling.ts), no fallback
 * chain — a vowelling that does not come is plain text, not a failure worth
 * a paid model.
 */
export const TASHKIL_PROVIDER = 'gemini' as const;
export const TASHKIL_MODEL = GEMINI_DEFAULT_MODEL;

/**
 * The output allowance for vowelling `chars` characters of Arabic. Vowelled,
 * a word roughly doubles in characters, and Arabic runs at about one token
 * per two to three characters; four tokens per input character leaves room
 * for the JSON around the pieces. Floor 1,024, ceiling 8,192: a paragraph
 * longer than that is cut off (MAX_TOKENS), and a reply cut off is discarded,
 * never shown part-vowelled. An estimate, not measured on the owner's books,
 * and it does not allow for thinking tokens, if the model spends any.
 */
export function tashkilMaxOutputTokens(chars: number): number {
  return Math.min(8192, Math.max(1024, Math.ceil(chars * 4)));
}

/** Labels for Gemini models no longer offered, so their cards still name them. */
export const SUPERSEDED_GEMINI_MODELS: ModelOption[] = [
  { id: GEMINI_3_7_FLASH, label: 'Flash 3.7', note: 'No longer offered' },
  { id: GEMINI_2_5_FLASH, label: 'Flash 2.5', note: 'Closed to new keys' },
  { id: GEMINI_2_5_PRO, label: 'Pro 2.5', note: 'Closed to new keys' },
];

/**
 * What a saved profile on a retired Gemini model moves to on load: where
 * Google itself routes that model's requests, per its deprecations page
 * (read 2026-11-26). gemini-3.7-flash already goes to 3.8 Flash. From
 * 1 December 2026 gemini-2.5-pro goes to 3.8 Flash and gemini-2.5-flash to
 * 3.5 Flash Lite. A key that never used the 2.5 models is refused them today.
 * As with Claude, only the profile moves; cards keep the model that wrote them.
 */
const GEMINI_SUCCESSORS: Record<string, string> = {
  [GEMINI_3_7_FLASH]: GEMINI_3_8_FLASH,
  [GEMINI_2_5_PRO]: GEMINI_3_8_FLASH,
  [GEMINI_2_5_FLASH]: GEMINI_3_5_FLASH_LITE,
};

export const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';

// -------------------------------------------------------------------- Pricing

/**
 * USD per million tokens. Used only to show the user what a translation cost.
 *
 * Anthropic's published list rates (docs.claude.com/about-claude/pricing,
 * checked 2026-12-22). Cache writes bill at 2x input for the 1-hour TTL this
 * app uses, on every model listed. Cache reads are 0.1x input on most models
 * but not all, so a model that differs says so.
 *
 * Gemini is deliberately absent: the app's Gemini path is the free tier, where
 * the meaningful budget is requests rather than dollars, so the UI shows a
 * request count instead of a currency amount.
 */
export interface Price {
  inputPerMTok: number;
  outputPerMTok: number;
  /** Cache-read price as a fraction of input. Defaults to CACHE_READ_MULTIPLIER. */
  cacheReadMultiplier?: number;
  /**
   * Higher rates for a request whose prompt (input plus cache reads and writes)
   * exceeds `overPromptTokens`. Haiku 5.5 is the only model priced this way.
   */
  longContext?: { overPromptTokens: number; inputPerMTok: number; outputPerMTok: number };
}

export const PRICES: Record<string, Price> = {
  [CLAUDE_FABLE_5_2]: { inputPerMTok: 8, outputPerMTok: 40, cacheReadMultiplier: 0.025 },
  [CLAUDE_OPUS_5_6]: { inputPerMTok: 4, outputPerMTok: 20, cacheReadMultiplier: 0.05 },
  [CLAUDE_SONNET_5_6]: { inputPerMTok: 2, outputPerMTok: 10, cacheReadMultiplier: 0.05 },
  [CLAUDE_HAIKU_5_5]: {
    inputPerMTok: 0.1,
    outputPerMTok: 0.5,
    longContext: { overPromptTokens: 100_000, inputPerMTok: 0.5, outputPerMTok: 2.5 },
  },
  // Superseded, kept so cards made with them still cost correctly.
  [CLAUDE_FABLE_5_1]: { inputPerMTok: 10, outputPerMTok: 50, cacheReadMultiplier: 0.025 },
  [CLAUDE_OPUS_5_5]: { inputPerMTok: 4, outputPerMTok: 20, cacheReadMultiplier: 0.05 },
  [CLAUDE_SONNET_5_5]: { inputPerMTok: 2, outputPerMTok: 10, cacheReadMultiplier: 0.05 },
  [CLAUDE_OPUS_5]: { inputPerMTok: 5, outputPerMTok: 25 },
  [CLAUDE_SONNET_5]: { inputPerMTok: 2, outputPerMTok: 10 },
  [CLAUDE_HAIKU_4_5]: { inputPerMTok: 1, outputPerMTok: 5 },
};

export const CACHE_READ_MULTIPLIER = 0.1;
export const CACHE_WRITE_MULTIPLIER = 2.0;

/**
 * USD estimate from the token counts the API reported.
 *
 * `usage` can be the sum of several requests (translation with external lookup, Explain). A model
 * with long-context pricing is priced at the higher rate when the summed prompt
 * crosses its threshold, which is exact for one request and an upper bound for
 * several. Only Haiku 5.5 has such a tier, at 100,000 prompt tokens.
 */
export function costOf(model: string, usage: TranslationUsage): number | null {
  const price = PRICES[model];
  if (!price) return null;

  const promptTokens = usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
  const rates =
    price.longContext && promptTokens > price.longContext.overPromptTokens
      ? price.longContext
      : price;
  const cacheReadMultiplier = price.cacheReadMultiplier ?? CACHE_READ_MULTIPLIER;

  const input = usage.inputTokens * rates.inputPerMTok;
  const cacheRead = usage.cacheReadTokens * rates.inputPerMTok * cacheReadMultiplier;
  const cacheWrite = usage.cacheWriteTokens * rates.inputPerMTok * CACHE_WRITE_MULTIPLIER;
  const output = usage.outputTokens * rates.outputPerMTok;

  return (input + cacheRead + cacheWrite + output) / 1_000_000;
}

/**
 * Cap on generated tokens, sized from the passage rather than left at a fixed
 * large ceiling. Output is billed on actual tokens so this does not change the
 * normal bill; it stops a malformed response generating for thousands of tokens.
 *
 * Arabic runs roughly 2.5 characters per token. The translation plus its JSON
 * envelope is allowed 2.5x that, with a floor for very short selections.
 *
 * This is the answer's allowance only. A Claude translation adds room for the
 * model's thinking on top (`translateMaxTokens`, below).
 */
export function maxTokensFor(targetText: string, multiplier = 4, model?: string): number {
  const estimatedTargetTokens = Math.ceil(targetText.length / 2.5);
  return Math.min(
    Math.max(Math.round(estimatedTargetTokens * multiplier), 2048),
    model ? outputCeilingFor(model) : MAX_TOKENS_CEILING,
  );
}

/**
 * Room for thinking in a translation's limit, on the Claude models that think
 * when a request has no `thinking` field: every one this app can call but
 * Haiku 4.5 (the claude-api skill's table of what omitting the field does,
 * read 2026-11-28, and again for Sonnet 5.6, Opus 5.6 and Fable 5.2 on
 * 2026-12-22). The same skill, on Sonnet 5.5: "Thinking counts toward
 * `max_tokens` even when its text isn't returned", and `disabled` is a 400
 * there, on Opus 5.5 and on the three newer models, so the thinking cannot be
 * switched off instead.
 *
 * `maxTokensFor` sizes the answer alone, and that was the whole limit until
 * FOUND_ISSUES 113. Measured on Sonnet 5.5, the only model measured: three of
 * the owner's passages run through the reader each had the first request spent
 * whole on thinking, with no word of the answer, and for one the retry at
 * double the limit was spent the same way (5,160 tokens of thinking for a
 * passage estimated at 645 tokens of Arabic: eight for each, and how much
 * more it would have taken is not known). Of his 82 cards on that model 63
 * had gone over the first limit; of his 105 on Sonnet 5, 3. What those 82
 * cards generated beyond 3.7 tokens for each estimated token of Arabic (his
 * median on Sonnet 5, so roughly their thinking): median 1,700, largest
 * 4,200, growing with the passage by about 2.1 for each estimated token
 * (r = 0.68). That count leaves out every card that failed, the one above
 * included.
 *
 * So the room is 16,000 tokens, about three times the 5,160 that was not
 * enough and the figure Explain's structuring pass then had on Opus 5.5 alone
 * for the same reason, or twice the answer's allowance where that is more: eight for each
 * estimated token of Arabic, which is what the measured failure had spent,
 * and about four times the growth measured. The second rule decides only
 * above 5,000 characters, longer than any card he has (3,466), so there it is
 * inferred, not measured.
 *
 * Billing is on what is generated, so room that goes unused costs nothing. A
 * card that used to be cut off costs less: its wasted first request was 0.031
 * to 0.037 USD of 0.086 to 0.092. What the limit still bounds is a reply that
 * runs away, and that bound is higher: for a short passage the first request
 * may now generate 18,048 tokens where it was 2,048, which is 0.18 USD on
 * Sonnet 5.6, 0.36 on Opus 5.6 and 0.72 on Fable 5.2 at `PRICES`. None of his
 * 190 cards with usage ran away (the 82, the 105 and three on Gemini): the
 * most any generated was 12,608, over two requests.
 *
 * The same room is given to Explain's request (FOUND_ISSUES 114; its
 * structuring pass until 2026-12-02),
 * which is the one other request sized from an answer's allowance: see
 * `explainStructureMaxTokens`.
 *
 * A new Claude model needs a line here, or it gets no room.
 */
const THINKING_ROOM_FLOOR = 16_000;
const THINKING_ROOM_PER_ANSWER_TOKEN = 2;
const THINKS_UNASKED = new Set([
  CLAUDE_FABLE_5_2,
  CLAUDE_OPUS_5_6,
  CLAUDE_SONNET_5_6,
  CLAUDE_FABLE_5_1,
  CLAUDE_OPUS_5_5,
  CLAUDE_SONNET_5_5,
  CLAUDE_HAIKU_5_5,
  CLAUDE_OPUS_5,
  CLAUDE_SONNET_5,
]);

/**
 * An answer's allowance and, on a model that thinks unasked, room for the
 * thinking, within the model's ceiling: the one rule for both structuring
 * requests, translation's and Explain's.
 */
function withThinkingRoom(answer: number, model: string): number {
  if (!THINKS_UNASKED.has(model)) return answer;
  const thinking = Math.max(THINKING_ROOM_FLOOR, answer * THINKING_ROOM_PER_ANSWER_TOKEN);
  return Math.min(answer + thinking, outputCeilingFor(model));
}

/**
 * max_tokens for a translation's structuring request: the answer's allowance
 * (`maxTokensFor`, unchanged) and, on a model that thinks unasked, room for
 * the thinking, within the model's ceiling. A request cut off at this limit
 * is retried once at the ceiling itself (AnthropicProvider).
 */
export function translateMaxTokens(targetText: string, model: string): number {
  return withThinkingRoom(maxTokensFor(targetText, 4, model), model);
}

/**
 * max_tokens for Explain's one request: six tokens for each estimated token of
 * the selection (floor 2,048), and the room for thinking translation has. A
 * request cut off at this limit is retried once at the model's ceiling
 * (explain.ts). Until 2026-12-02 Explain made three requests and this sized
 * the second, the explanation with its picked passages; the explanation is
 * what the one request writes now, so the sizing and the history below carry
 * over.
 *
 * Until FOUND_ISSUES 114 this was the 2,048 floor on every model but Opus
 * 5.5, which alone had a floor of 16,000 (`EXPLAIN_STRUCTURE_FLOOR`, gone: the
 * rule gives it 18,048 now). That floor was set because Opus 5.5 runs at
 * `high` effort here (see EFFORT) and could spend 2,048 thinking before the
 * tool call was written. Sonnet 5.5 did the same, measured by the
 * reproduction harness on one phrase (Explain on a phrase of eight words,
 * 2026-11-29, twice): the structuring reply was cut off at exactly 2,048
 * tokens, 389 and 711 of them thinking and the rest the tool's arguments,
 * which the API does not stream until a parameter is whole (the claude-api
 * skill: by default it "buffers and validates each tool-input parameter"),
 * so nothing of the answer arrived; the card failed as "No
 * structured explanation was returned" after about 0.097 USD. The same phrase
 * had passed two days earlier with no thinking and a 764-token answer.
 *
 * So two things outgrew the 2,048: the thinking, and the answer, which
 * follows the research notes (twice as long in the failed runs) and not the
 * phrase it is sized from. The room covers both; the sizing from the phrase is
 * left, since a longer phrase still means a longer answer. Billing is on what
 * is generated, so room that goes unused costs nothing. The bound on a reply
 * that runs away rises for a short phrase from 2,048 to 18,048 tokens: 0.18
 * USD on Sonnet 5.6, the one model Explain runs on since 2026-12-22, at
 * `PRICES`.
 */
export function explainStructureMaxTokens(phrase: string, model: string): number {
  return withThinkingRoom(maxTokensFor(phrase, 6, model), model);
}

/**
 * Ceiling for the automatic retry after a truncated answer.
 *
 * The naive estimate was too tight: every segment carries *both* the Arabic and
 * its English, plus the JSON envelope, so the output routinely exceeds the
 * input rather than approximating it. Hence the 4x multiplier and a floor that
 * leaves room for short passages that still produce several segments.
 */
export const MAX_TOKENS_CEILING = 32000;

/**
 * Per-model output ceilings, where the model allows more than the default.
 *
 * The current Claude models all accept up to 128K output tokens, and the SDK
 * requires streaming for values that large — which this app already does, on
 * both providers. The shared 32,000 default would leave most of that unused:
 * `maxTokensFor` caps there, so any passage over roughly 20,000 characters got
 * the same budget as one of 20,000, and the retry after a truncation had
 * nowhere to grow.
 *
 * Only models whose limit has been checked against the model's own page on
 * docs.claude.com are listed. Gemini keeps the default because its limits were
 * not verified here.
 */
const OUTPUT_CEILINGS: Record<string, number> = {
  [CLAUDE_FABLE_5_2]: 128_000,
  [CLAUDE_OPUS_5_6]: 128_000,
  [CLAUDE_SONNET_5_6]: 128_000,
  [CLAUDE_FABLE_5_1]: 128_000,
  [CLAUDE_OPUS_5_5]: 128_000,
  [CLAUDE_SONNET_5_5]: 128_000,
  [CLAUDE_HAIKU_5_5]: 128_000,
  [CLAUDE_OPUS_5]: 128_000,
  [CLAUDE_SONNET_5]: 128_000,
  [CLAUDE_HAIKU_4_5]: 64_000,
};

export function outputCeilingFor(model: string): number {
  return OUTPUT_CEILINGS[model] ?? MAX_TOKENS_CEILING;
}

/** Rough token estimate for UI display. Mixed Arabic/English, so ~3 chars. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3);
}
