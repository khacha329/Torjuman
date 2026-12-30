import { normalize, searchLetters } from '../lib/arabic';
import { MASALA_QUESTION_MAX_OUTPUT_TOKENS, QUICK_TRANSLATION_MODEL } from '../translation/models';
import { askGemini } from '../translation/sources';
import { blockScriptureRanges, tashkilEligible, tashkilPieces, tashkilRequestTexts } from '../translation/tashkil';
import type { Block, Entity, MasalaCard, TranslationUsage } from '../types';
import { placesOf } from './draft';

// Gemini's question for a saved masʾala (docs/plans/masala-cards.md, "Where the
// question comes from"). Only the question is ever a model's: the answer is the
// book's own words. Nobody reads the question before it is asked, so what comes
// back is checked here, and one that fails is not used: the heading stays.
//
// The verses and ḥadīth are cut out before anything is sent, as machine
// vowelling cuts them (translation/tashkil.ts), and here every quotation too.

/** Where a verse or a ḥadīth was cut out of what is sent. */
const CUT = '[…]';

/** This many words of the passage in a row are the passage, not a question about it. */
const COPIED_WORDS = 4;

/** Far more than the twenty words asked for: past it, it is not a question to answer at a glance. */
const LONGEST = 240;

/** Every pair a verse, a ḥadīth or another quotation is printed in; parentheses only with a verse's sūra after them. */
const QUOTED =
  /﴿[^﴿﴾]*﴾|﴾[^﴿﴾]*﴿|\(\([^()]*\)\)|\{[^{}]*\}|«[^«»]*»|“[^“”]*”|⟨[^⟨⟩]*⟩|《[^《》]*》|「[^「」]*」|"[^"]*"|\([^()]*\)(?=\s*[[(][^\])]*[\d٠-٩]\s*[\])])/gu;
/** One of those marks left without its pair. */
const UNPAIRED = /[﴿﴾{}«»“”⟨⟩《》「」"]|\(\(|\)\)/u;

const quotations = (text: string) =>
  [...text.matchAll(QUOTED)].map((match) => ({ start: match.index, end: match.index + match[0].length }));

const unpaired = (text: string) => UNPAIRED.test(text.replace(QUOTED, ''));

/**
 * What to cut out of a paragraph beside the scripture that is marked: whatever
 * is in quotation marks. Many books print a ḥadīth so and with no other mark,
 * and one the reader has not marked would otherwise be sent; a question needs no
 * quotation. A mark without its pair, for a quotation can run on into the next
 * paragraph, does not say which side of it is quoted: then it is all of it.
 */
function quoted(blocks: readonly Block[], at: number): { start: number; end: number }[] {
  const { text } = blocks[at];
  return unpaired(text) || insideQuotation(blocks, at) ? [{ start: 0, end: text.length }] : quotations(text);
}

/** How many paragraphs a quotation is followed over. A stray mark must not silence the rest of a chapter. */
const RUNS_OVER = 6;

/** Whether a quotation opened in a paragraph above, under the same heading, is still open where this one begins. */
function insideQuotation(blocks: readonly Block[], at: number): boolean {
  const above: string[] = [];
  for (let before = at - 1; before >= 0 && above.length < RUNS_OVER && blocks[before].type !== 'chapter_title'; before--) {
    if (blocks[before].type !== 'footnote') above.unshift(blocks[before].text);
  }
  return unpaired(above.join('\n'));
}

/** Saying, a ḥadīth or the Prophet named, in a heading, with whatever is joined on in front: «وقال», «كقوله», «للحديث». */
const BRINGS_IN = /(^| )[وفبكل]{0,2}(قول|قوله|قولها|قولهم|قال|قالت|قالوا|يقول|تقول|(ال|ل)?حديث|(ال|ل)?احاديث|(ال|ل)?نبي|(ال|ل)?رسول)( |$)/u;

/**
 * The heading as it is sent, or null. It is a copy too, with no marks of its
 * own, so everything in parentheses goes as well; and one that brings in a verse
 * or a ḥadīth in plain words («باب قول الله تعالى …») is left out.
 */
export function headingToSend(chapter: string | null): string | null {
  if (chapter === null || unpaired(chapter)) return null;
  if (BRINGS_IN.test(normalize(searchLetters(chapter)))) return null;
  const heading = chapter.replace(QUOTED, CUT).replace(/\([^()]*\)/gu, CUT).replace(/\s+/g, ' ').trim();
  return /\p{L}/u.test(heading) ? heading : null;
}

export type Prose = { text: string } | { missing: string };

/**
 * What is sent of a card: its paragraphs' prose, each with its role. Only from
 * the book as it stands now, whose marks say where the scripture is: the card's
 * own copy of the words does not, so with the book gone or its words changed
 * there is nothing that may be sent.
 */
export function proseOf(card: MasalaCard, blocks: readonly Block[], entities: readonly Entity[]): Prose {
  const places = placesOf([card], blocks);
  const indexOf = new Map(blocks.map((block, index) => [block.id, index]));
  const orderOf = new Map(blocks.map((block) => [block.id, block.order]));
  const parts: string[] = [];
  for (const paragraph of card.paragraphs) {
    const place = places.get(paragraph);
    const at = place && !place.changed ? indexOf.get(place.blockId) : undefined;
    if (at === undefined) return { missing: 'the book’s words have changed since the card was saved' };
    const block = blocks[at];
    if (!tashkilEligible(block.type)) continue;
    const pieces = tashkilPieces(block.text, [...blockScriptureRanges(block, orderOf, entities), ...quoted(blocks, at)]);
    if (tashkilRequestTexts(pieces).every((text) => !/\p{L}/u.test(text))) continue;
    const prose = pieces.map((piece) => (piece.scripture ? ` ${CUT} ` : piece.text)).join('').replace(/\s+/g, ' ').trim();
    parts.push(`${paragraph.role === 'ruling' ? 'Ruling' : 'Evidence'}: ${prose}`);
  }
  return parts.length > 0 ? { text: parts.join('\n\n') } : { missing: 'its paragraphs are all verse, ḥadīth or quotation, which are not sent' };
}

/** The Arabic words of a text, folded, in the runs that other words or a cut leave whole. */
const arabicRuns = (text: string) =>
  text
    .split(/[\p{Script=Latin}\d…]+/u)
    .map((run) => normalize(searchLetters(run)).split(' ').filter(Boolean))
    .filter((run) => run.length > 0);

/** A folded word without what Arabic joins on in front of it, and without its case, number or gender ending. */
const core = (word: string) =>
  word.replace(/^[وف]?(?:[بك]?ال|لل)(?=..)/u, '').replace(/(?<=..)(ان|ين|ون|ات|تان|تين|ه|ا)$/u, '');
const cores = (word: string) => [core(word), core(word.replace(/^[وف](?=...)/u, '')), core(word.replace(/^[وفبكل](?=...)/u, ''))];

/**
 * The Arabic words of a question that are nowhere in its passage or heading. A
 * model misspells: «النجاة» came back for «النجاسة», another word altogether. A
 * word it chose rightly and the book does not have is refused with them, which
 * costs a second request, or at worst leaves the heading.
 */
function strangeWords(question: string, { paragraphs, chapter }: Pick<MasalaCard, 'chapter' | 'paragraphs'>): string[] {
  const known = new Set([chapter ?? '', ...paragraphs.map(({ text }) => text)].flatMap((text) => arabicRuns(text).flat()).flatMap((word) => {
    const forms = cores(word);
    // The noun of a verb the passage has: «سقي» where it says «يسقى».
    return [...forms, ...forms.map((form) => form.replace(/^[يتن](?=..)/u, ''))];
  }));
  // Two letters are a particle, «في» or «من», which a question may need of its own.
  return arabicRuns(question).flat().filter((word) => word.length > 2 && !cores(word).some((form) => known.has(form)));
}

/** Why a question may not be used, or null when it may. */
export function questionProblem(question: string, card: Pick<MasalaCard, 'chapter' | 'paragraphs'>, before?: string): string | null {
  if (!/\p{Script=Latin}/u.test(question)) return 'it is not in English';
  if (question.length > LONGEST) return 'it is too long';
  if (!/^[^?؟]+[?؟]$/u.test(question)) return 'it is not one question';
  if (/[﴿﴾]/u.test(question)) return 'it quotes a verse';
  if (before !== undefined && question.toLowerCase() === before.trim().toLowerCase()) return 'it is the same question again';
  const copied = new Set<string>();
  for (const paragraph of card.paragraphs) {
    const words = arabicRuns(paragraph.text).flat();
    for (let at = 0; at + COPIED_WORDS <= words.length; at++) copied.add(words.slice(at, at + COPIED_WORDS).join(' '));
  }
  for (const run of arabicRuns(question)) {
    for (let at = 0; at + COPIED_WORDS <= run.length; at++) {
      if (copied.has(run.slice(at, at + COPIED_WORDS).join(' '))) return 'it repeats the book’s own words';
    }
  }
  const strange = strangeWords(question, card);
  return strange.length > 0 ? `it has a word that is not in the book here (${strange.join('، ')})` : null;
}

const SYSTEM = `You write one study question about a masʾala: a point of law or belief in a classical Arabic book. A student saved the passage. Weeks later they are shown your question alone, try to recall what the book says, and then read the book's own words.

You are given the chapter's heading, when there is one, and the passage. ${CUT} stands where a verse, a ḥadīth or another quotation was taken out.

Write ONE short question in English that the passage answers:
- At most 20 words, one sentence, ending with a question mark.
- It must name its subject, so that it makes sense without the passage. Never write "the passage", "the text" or "the author".
- Ask for the exact point the passage settles, in the words that fit it: "Who …?", "How much …?", "How long …?", "When …?", "Which …?", "What are the conditions of …?", "What breaks …?". Write "What is the ruling on …?" only when the point is whether a thing is pure, valid, required, allowed or forbidden.
- It must not state the answer or give it away. If the passage says that the obligation in X is Y, ask what is obligatory in X and do not name Y. Not "Why is … forbidden?", and not a question whose answer is yes or no.
- When the ruling holds only in a certain case, name the case in plain English.
- Write the key terms in Arabic script, as single words or short phrases, never in Latin letters, and the rest in plain, correct English. Write no English article before an Arabic word that has ال. Never copy more than three words in a row from the passage: say part of it in English instead. Spell each Arabic word as the passage or the heading spells it.
- Do not quote, translate or refer to a verse or a ḥadīth, and add nothing from your own knowledge.
- When the passage holds several points, ask about the main one.`;

const SCHEMA = { type: 'OBJECT', properties: { question: { type: 'STRING' } }, required: ['question'] };

export interface AskedQuestion {
  /** As it came, trimmed. */
  text: string;
  /** Why it may not be used, or null. */
  problem: string | null;
  model: string;
  usage: TranslationUsage;
}

/**
 * Ask for a card's question: one small request, and a second where the first
 * question may not be used, told why. No other model, and no retry of a request
 * that failed. `before`: the question it is to replace. An error is a TranslationError, as
 * `askGemini` gives it.
 */
export async function askQuestion({
  apiKey,
  card,
  prose,
  before,
}: {
  apiKey: string;
  card: Pick<MasalaCard, 'chapter' | 'paragraphs'>;
  prose: string;
  before?: string;
}): Promise<AskedQuestion> {
  const heading = headingToSend(card.chapter);
  const passage = [
    heading && `Heading: ${heading}`,
    prose,
    before && `The student did not want this question. Ask a different one, not these words again: ${before}`,
  ]
    .filter(Boolean)
    .join('\n\n');
  const model = QUICK_TRANSLATION_MODEL;
  const ask = async (user: string): Promise<AskedQuestion> => {
    const { fields, usage } = await askGemini(apiKey, model, SYSTEM, user, SCHEMA, MASALA_QUESTION_MAX_OUTPUT_TOKENS);
    const text = typeof fields.question === 'string' ? fields.question.replace(/\s+/g, ' ').trim() : '';
    return { text, problem: questionProblem(text, card, before), model, usage };
  };
  const first = await ask(passage);
  if (first.problem === null) return first;
  const second = await ask(`${passage}\n\nYour first question could not be used: ${first.problem}. It was: ${first.text}\nWrite one that can be used.`);
  return {
    ...second,
    usage: {
      inputTokens: first.usage.inputTokens + second.usage.inputTokens,
      outputTokens: first.usage.outputTokens + second.usage.outputTokens,
      cacheReadTokens: first.usage.cacheReadTokens + second.usage.cacheReadTokens,
      cacheWriteTokens: first.usage.cacheWriteTokens + second.usage.cacheWriteTokens,
    },
  };
}
