import type Anthropic from '@anthropic-ai/sdk';
import type {
  ExplainPassage,
  LibrarySourceId,
  PrintedCitation,
  ResearchProfile,
  TranslatedSegment,
  TranslationUsage,
} from '../types';
import type { LibrarySource, OpenedPage } from '../retrieval/library/LibrarySource';
import type { FoundCitation } from '../retrieval/library/printedCitation';
import { gatherSources } from '../retrieval/library/research';
import { checkQuote, pageUnits, quoteWords, wordsWithin, type PageUnit } from '../retrieval/library/quoteCheck';
import {
  explainStructureMaxTokens,
  outputCeilingFor,
  outputConfigFor,
  translateMaxTokens,
  ANTHROPIC_EXPLAIN_FALLBACK_MODEL,
  isClaudeModel,
} from './models';
import { parseJsonObject } from './parseSegments';
import { answerWithTool } from './schema';
import { TranslationError } from './TranslationProvider';
import { addUsage, anthropicClient, joinNotes, textOf, toTranslationError, withRaw } from './anthropic';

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

// "What does this phrase mean?" — a research question, not a translation one.
//
// The user understands the words; what is unclear is the concept. Explain
// answers it from books: the user's own imported books first, then the
// library sources the selected research profile names, in its order
// (retrieval/library/). It never touches the translation card it hangs from.
//
// Until 2026-12-01 it answered from the web: a research pass with Anthropic's
// server-side web search, then a structuring pass, with the user's library
// only offered alongside as excerpts. The owner's order of that day replaced
// it: "Explain stops using web search." What runs now, in order:
//
//   1. The model writes Arabic search terms for the selection (one request).
//   2. The app runs the searches and opens every page it might quote from
//      (retrieval/library/research.ts). Search snippets are never quoted.
//   3. The model writes the explanation and picks the passages that support
//      it: a text, its first and last sentence, and the words it relies on
//      (one request). It writes no reference and no quotation the card shows.
//   4. The app slices each passage from the fetched page and checks it word
//      for word (retrieval/library/quoteCheck.ts); a passage that fails is
//      left off and counted. Each kept passage takes its reference from the
//      source's own fields.
//   5. Each passage is cut by segmentSelection (offline/passageCut.ts); only its
//      prose is translated by the model (one request, skipped when there is
//      no prose). Verses carry the muṣḥaf's English, ḥadīth the "no verified
//      translation" note.
//
// A paid reply is never thrown away: a failure keeps what came back in the
// error's `raw` (FOUND_ISSUES 54), and a failed translation in step 5 leaves
// the card complete with its Arabic passages and a note.

/**
 * Explain runs on Claude whatever the active profile's provider. Exported so
 * the reader names no provider (restructure Phase 3 step 3q, the owner's
 * Q10). The web search it was once kept on Claude for is gone; the three
 * requests above are written for Claude's tool use, and a second provider
 * would be a change of its own.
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

// ---------------------------------------------------------------------------
// The three requests' tools. Strict, so a call's input always matches its
// schema; strict needs `additionalProperties: false` on every object.
// ---------------------------------------------------------------------------

const TERMS_TOOL_NAME = 'emit_search_terms';
const TERMS_TOOL = {
  name: TERMS_TOOL_NAME,
  description: 'Return the Arabic search phrases.',
  strict: true,
  input_schema: {
    type: 'object' as const,
    properties: {
      terms: {
        type: 'array',
        items: { type: 'string' },
        description: 'One to four short Arabic phrases, as they would be written in the books.',
      },
    },
    required: ['terms'],
    additionalProperties: false,
  },
};

const EXPLAIN_TOOL_NAME = 'emit_explanation';
const EXPLAIN_TOOL = {
  name: EXPLAIN_TOOL_NAME,
  description: 'Return the explanation and the passages it rests on.',
  strict: true,
  input_schema: {
    type: 'object' as const,
    properties: {
      explanation: {
        type: 'string',
        description:
          'What the phrase means as a concept, in plain English for a non-native speaker, with [1], [2] … where a passage supports a statement.',
      },
      passages: {
        type: 'array',
        description: 'The passages, in the order the explanation numbers them.',
        items: {
          type: 'object',
          properties: {
            text: { type: 'string', description: 'The id of the supplied text, e.g. "T2".' },
            first: { type: 'integer', description: 'The number of the first sentence quoted.' },
            last: { type: 'integer', description: 'The number of the last sentence quoted.' },
            words: {
              type: 'string',
              description: 'The Arabic words relied on, copied exactly from those sentences. Checked, never shown.',
            },
          },
          required: ['text', 'first', 'last', 'words'],
          additionalProperties: false,
        },
      },
    },
    required: ['explanation', 'passages'],
    additionalProperties: false,
  },
};

const TRANSLATE_TOOL_NAME = 'emit_translations';
const TRANSLATE_TOOL = {
  name: TRANSLATE_TOOL_NAME,
  description: 'Return one English translation per numbered piece, in order.',
  strict: true,
  input_schema: {
    type: 'object' as const,
    properties: {
      translations: { type: 'array', items: { type: 'string' } },
    },
    required: ['translations'],
    additionalProperties: false,
  },
};

const TERMS_SYSTEM = `You prepare searches of classical Arabic books for someone studying
a phrase he already reads fluently. His question is what the phrase means as a
CONCEPT. Do not answer it.

Write one to four short Arabic search phrases that are likely to occur, as
written, in the books that discuss this concept: the key term itself, a phrase
it commonly stands in, a defining formula such as «معنى …» or «… هو». Each
phrase two to five words. No diacritics, no quotation marks, no Boolean syntax,
no English.`;

const EXPLAIN_SYSTEM = `You are helping someone prepare a study circle on classical Islamic
Arabic scholarship. He reads Arabic fluently and already understands the words
of the phrase he is asking about. His question is what the phrase means as a
CONCEPT — how the scholars use it, what it covers, where they draw its limits.

Numbered texts from books are supplied below, each cut into numbered sentences.

RULES

1. Use only the supplied texts. Add no fact, quotation, opinion or reference
   from memory.
2. Support each statement with a passage: the text's id, the numbers of its
   first and last sentence, and the Arabic words you rely on copied exactly
   from those sentences. The app quotes the sentences itself from the book;
   your copy of the words is only checked against them. Keep a passage short:
   the sentences that make the point.
3. Mark each supported statement with [1], [2] … in the order you list the
   passages.
4. Never write a book title, an author's name as a citation, a volume, a page
   or a link. The app attaches each passage's reference from the source.
5. A text marked "footnotes" is the editor's or a commentator's note, not the
   book's author: attribute what it says to the editor, never to the author.
6. Do not translate a Qurʾānic verse or a ḥadīth in the explanation; refer to
   it ("the verse in [2]"). The card shows its verified translation.
7. Plain, clear English suited to a non-native speaker. Keep Arabic technical
   terms in Arabic script with a brief gloss.
8. If the texts do not settle the question, say so rather than filling the gap.`;

const TRANSLATE_SYSTEM = `Translate each numbered piece of classical Arabic prose into plain,
faithful English for a non-native speaker. Translate only what is written: no
additions, no commentary, no transliteration of whole sentences. Keep Arabic
technical terms in Arabic script with a brief gloss in brackets. Return one
translation per piece, in the order given.`;

// ---------------------------------------------------------------------------
// The run.
// ---------------------------------------------------------------------------

export interface ExplainRun {
  apiKey: string;
  model: string;
  /** The selected phrase. */
  phrase: string;
  /** The paragraph around it. */
  context: string;
  profile: ResearchProfile;
  /** The sources, by id; the profile says which are consulted and in what order. */
  sources: ReadonlyMap<LibrarySourceId, LibrarySource>;
  /** The selected book's author, for a same-author profile. */
  author: string | null;
  /** The selected book's Shamela id: turath.io scopes an author by a book of his. */
  bookId?: number | null;
  /** "book vol/page" citations found in the selection. */
  citations: FoundCitation[];
  /** The selection's pages, by Shamela book/page key (research.ts `selectedPages`). */
  selectedPages?: string[];
  /** Cut a passage for translation (offline/passageCut.ts `cutPassage`; a stub in check Q). */
  cut: (arabic: string) => Promise<PassagePieces>;
  /** For a rate limit's one retry; replaced by checks. */
  wait?: (ms: number) => Promise<void>;
  /** "Searching…", "Writing the explanation…": what the card shows while it works. */
  onStage?: (stage: string) => void;
}

export interface ExplainResult {
  explanation: string;
  searchTerms: string[];
  passages: ExplainPassage[];
  droppedQuotes: number;
  sourceNotes: string[];
  printedCitations: PrintedCitation[];
  usage: TranslationUsage;
  /** A reply that was paid for and could not be used whole (a failed translation step). */
  rawResponse?: string;
}

/** One supplied text: a page's body or footnotes, cut into sentences. */
export interface ExplainText {
  id: string;
  page: OpenedPage;
  field: 'body' | 'footnotes';
  text: string;
  units: PageUnit[];
}

/** Longest a text may be in the request; a page beyond it is cut at a sentence. */
const TEXT_MAX_CHARS = 6_000;

/**
 * The texts the model sees: each page's body, then its footnotes when the
 * source returned any, numbered T1, T2 … Exported for check V.
 */
export function explainTexts(pages: OpenedPage[]): ExplainText[] {
  const texts: ExplainText[] = [];
  for (const page of pages) {
    for (const field of ['body', 'footnotes'] as const) {
      const text = field === 'body' ? page.body : (page.footnotes ?? '');
      if (text.trim() === '') continue;
      const units = pageUnits(text).filter((unit) => unit.end <= TEXT_MAX_CHARS || unit.start === 0);
      texts.push({ id: `T${texts.length + 1}`, page, field, text, units });
    }
  }
  return texts;
}

/** How a text is labelled for the model: its kind and book, no reference it could copy into the answer. */
function describeText(text: ExplainText): string {
  const sentences = text.units
    .map((unit, index) => `[${index + 1}] ${text.text.slice(unit.start, unit.end)}`)
    .join('\n');
  const kind = text.field === 'footnotes' ? 'footnotes (the editor’s or a commentator’s notes, not the author’s)' : 'body';
  return `<text id="${text.id}" book="${text.page.ref.bookTitle}" author="${text.page.ref.author}" kind="${kind}">\n${sentences}\n</text>`;
}

/**
 * The model's picks made into passages: each sliced from its page and
 * checked (quoteCheck.ts); its reference is the page's own, with the field
 * the text came from. A pick naming a text that was not supplied, or failing
 * the check, is dropped and counted. Each kept passage keeps its place in
 * the model's list as its `number`, the [n] the explanation marks it with:
 * renumbering the kept ones would point a marker at another passage once an
 * earlier pick was dropped (the review of ccb6f26). Exported for check V,
 * which feeds it picks that try to smuggle references.
 */
export function passagesFromPicks(
  texts: ExplainText[],
  picks: unknown[],
): { passages: Omit<ExplainPassage, 'segments'>[]; dropped: number } {
  const byId = new Map(texts.map((text) => [text.id, text]));
  const passages: Omit<ExplainPassage, 'segments'>[] = [];
  let dropped = 0;
  for (const [index, pick] of picks.entries()) {
    const fields = (pick ?? {}) as Record<string, unknown>;
    const text = typeof fields.text === 'string' ? byId.get(fields.text.trim()) : undefined;
    if (!text) {
      dropped++;
      continue;
    }
    const checked = checkQuote(text.text, text.units, {
      first: Number(fields.first),
      last: Number(fields.last),
      words: typeof fields.words === 'string' ? fields.words : '',
    });
    if (!checked.ok) {
      dropped++;
      continue;
    }
    passages.push({
      number: index + 1,
      // Every field from the source; `field` from which of the page's texts it is.
      ref: { ...text.page.ref, field: text.field },
      arabic: checked.arabic,
      speaker: text.field === 'footnotes' ? 'editor' : 'author',
    });
  }
  return { passages, dropped };
}

/**
 * Without a model (offline, or no Anthropic key): the sentence of each opened
 * own-book page that holds a search term, sliced as any passage is. No
 * explanation and no translation. Exported for check V.
 */
export function passagesWithoutModel(pages: OpenedPage[], terms: string[]): Omit<ExplainPassage, 'segments'>[] {
  const termWords = terms.map(quoteWords).filter((words) => words.length > 0);
  const passages: Omit<ExplainPassage, 'segments'>[] = [];
  for (const page of pages) {
    const units = pageUnits(page.body);
    const unit = units.find((candidate) => {
      const words = quoteWords(page.body.slice(candidate.start, candidate.end));
      return termWords.some((term) => wordsWithin(term, words));
    });
    if (!unit) continue;
    passages.push({ number: passages.length + 1, ref: page.ref, arabic: page.body.slice(unit.start, unit.end), speaker: 'author' });
  }
  return passages;
}

export async function explainPhrase(run: ExplainRun): Promise<ExplainResult> {
  const client = anthropicClient(run.apiKey);
  const usage: TranslationUsage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  /** Every reply so far, joined: the raw text a failure keeps. */
  let replies = '';

  /**
   * One request. A failure that ends the card carries every reply so far as
   * its raw text (`withEarlier`), since none of them reaches the card
   * otherwise; the translation step's failure does not end the card, so it
   * carries only its own reply.
   */
  const ask = async (
    step: { system: string; user: string; tool: typeof TERMS_TOOL | typeof EXPLAIN_TOOL | typeof TRANSLATE_TOOL; budget: number },
    withEarlier = true,
  ) => {
    try {
      const answer = await askWithTool(client, run.model, step, usage);
      replies = joinNotes(replies, answer.raw);
      return answer.fields;
    } catch (error) {
      const failed = toTranslationError(error);
      if (!withEarlier) throw failed;
      throw withRaw(failed.raw ? failed.with({ raw: joinNotes(replies, failed.raw) }) : failed, replies);
    }
  };

  // 1. Search terms.
  run.onStage?.('Writing search terms…');
  const question =
    `<phrase>\n${run.phrase}\n</phrase>\n\n<surrounding_text>\n${run.context}\n</surrounding_text>\n\n` +
    `<what_to_look_for>\n${run.profile.focus}\n</what_to_look_for>`;
  const termFields = await ask({
    system: answerWithTool(TERMS_SYSTEM, TERMS_TOOL_NAME),
    user: `${question}\n\nWrite the search phrases.`,
    tool: TERMS_TOOL,
    budget: explainStructureMaxTokens(run.phrase, run.model),
  });
  const searchTerms = (Array.isArray(termFields.terms) ? termFields.terms : [])
    .filter((term): term is string => typeof term === 'string' && term.trim() !== '')
    .map((term) => term.trim())
    .slice(0, 4);
  if (searchTerms.length === 0) {
    throw new TranslationError('parse', 'The model wrote no search terms.', { raw: replies || null });
  }

  // 2. The sources.
  run.onStage?.('Searching the library…');
  const gathered = await gatherSources({
    profile: run.profile,
    sources: run.sources,
    terms: searchTerms,
    author: run.author,
    bookId: run.bookId ?? null,
    // A search term found word for word here is a phrase the selection
    // quotes; an online source that finds nothing for one hands over.
    selection: `${run.phrase}\n${run.context}`,
    citations: run.citations,
    selectedPages: run.selectedPages,
    wait: run.wait,
  });
  const base = {
    searchTerms,
    sourceNotes: gathered.notes,
    printedCitations: gathered.citations,
    usage,
  };
  const texts = explainTexts(gathered.pages);
  if (texts.length === 0) {
    return { ...base, explanation: '', passages: [], droppedQuotes: 0 };
  }

  // 3. The explanation and its picks, then 4. the picks sliced and checked.
  run.onStage?.('Writing the explanation…');
  const explainFields = await ask({
    system: answerWithTool(EXPLAIN_SYSTEM, EXPLAIN_TOOL_NAME),
    user:
      `${question}\n\n<answer_shape>\n${run.profile.output}\n</answer_shape>\n\n` +
      `<texts>\n${texts.map(describeText).join('\n\n')}\n</texts>\n\n` +
      'Explain what this phrase means as a concept, from these texts only.',
    tool: EXPLAIN_TOOL,
    budget: explainStructureMaxTokens(run.phrase, run.model),
  });
  if (typeof explainFields.explanation !== 'string') {
    throw new TranslationError('parse', 'No structured explanation was returned.', { raw: replies || null });
  }
  const picked = passagesFromPicks(texts, Array.isArray(explainFields.passages) ? explainFields.passages : []);

  // 5. The passages' prose, translated; scripture never reaches the model.
  const cuts = await Promise.all(picked.passages.map((passage) => run.cut(passage.arabic)));
  const prose = cuts.flatMap((cut) => cut.prose.map((piece) => piece.text));
  let english: string[] = [];
  let translationNote: string | undefined;
  let rawResponse: string | undefined;
  if (prose.length > 0) {
    run.onStage?.('Translating the passages…');
    const before = replies;
    try {
      const fields = await ask({
        system: answerWithTool(TRANSLATE_SYSTEM, TRANSLATE_TOOL_NAME),
        user: prose.map((text, index) => `<piece n="${index + 1}">\n${text}\n</piece>`).join('\n\n'),
        tool: TRANSLATE_TOOL,
        budget: translateMaxTokens(prose.join('\n'), run.model),
      }, false);
      english = Array.isArray(fields.translations)
        ? fields.translations.map((text) => (typeof text === 'string' ? text : ''))
        : [];
      if (english.length !== prose.length) {
        translationNote = `The translation came back with ${english.length} pieces for ${prose.length}, so none is shown.`;
        rawResponse = replies.slice(before.length).trim() || undefined;
        english = [];
      }
    } catch (error) {
      // The explanation and the passages were paid for: the card keeps them,
      // in Arabic, and says why there is no English.
      const failed = error instanceof TranslationError ? error : toTranslationError(error);
      translationNote = `The passages could not be translated: ${failed.message}`;
      rawResponse = failed.raw ?? undefined;
    }
  }

  let at = 0;
  const passages: ExplainPassage[] = picked.passages.map((passage, index) => {
    const cut = cuts[index];
    const mine = english.slice(at, at + cut.prose.length);
    at += cut.prose.length;
    const untranslated = cut.prose.length > 0 && mine.length !== cut.prose.length;
    return {
      ...passage,
      segments: untranslated ? cut.segments : withProseEnglish(cut, mine),
      ...(untranslated && translationNote ? { translationNote } : {}),
    };
  });

  return {
    ...base,
    explanation: explainFields.explanation,
    passages,
    droppedQuotes: picked.dropped,
    ...(rawResponse ? { rawResponse } : {}),
  };
}

/**
 * One request that answers through a tool: streamed, retried once at the
 * model's ceiling when cut off at its limit (as translation's and the old
 * structuring pass's were: FOUND_ISSUES 113, 114), and read from the tool
 * call, or from JSON written as text when the model answered in prose
 * (tool_choice is auto: current models reject a forced one). `raw` is every
 * reply's text and tool arguments, joined.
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
    throw withRaw(toTranslationError(error), joinNotes(earlier, inFlight));
  }
}
