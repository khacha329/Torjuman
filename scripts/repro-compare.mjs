// Gemini Flash-Lite against the owner's existing translation cards: the cases,
// the measurements, the judge's notes and the page that shows them.
//
// Two commands read the first comparison (Flash-Lite, November 2026), and
// take no --model:
//
//   npm run repro:compare -- glossary  the glossary and rule 5 counts before
//                                      and after the app's own glossary pass
//                                      (translation/glossaryPass.ts) is applied
//                                      to the stored cards of both versions;
//                                      no provider call, and it writes only
//                                      local-data/results/comparison-glossary.json
//   npm run repro:compare -- verses    the stored Gemini replies through the
//                                      app's verse enrichment again, no
//                                      provider call, asserting FOUND_ISSUES
//                                      119-122 on these cards (repro-verses.mjs)
//
// With --model, any current model of the app's against the same cards (the
// owner's request of 2026-12-22, for Haiku 5.5). A superseded one is moved
// forward by the app, so its requests are refused. `cases`, `judge`, `blind` and the
// report need it; everything goes to local-data/results/comparison-<model>/
// (--out <name> for another folder), and the first comparison's folder and
// comparison.html are never written again:
//
//   npm run repro:compare -- cases --model claude-haiku-5-5
//        cases.json (every card, one request each) and pilot.json (20 of
//        them, --pilot <n>, spread over the cards' lengths), with the rules
//        repro.mjs holds every run to: no other model may answer, and 2
//        dollars for all of it, the judge included (repro-spend.mjs)
//   npm run repro:compare -- judge --model … [--limit 22] [--dry]
//   npm run repro:compare -- blind --model … [--count 15] [--port <n>]
//        serve the blind page (repro-blind.mjs)
//   npm run repro:compare -- --model … [--worst 3]
//        the report; with --worst only that many cards are in it, and they are
//        left out of the blind page, since their models have been seen
//
// Why it exists. The owner's cards were made with Claude Sonnet, which is paid
// for; Gemini Flash-Lite is free. Whether the free model is good enough for
// lesson preparation is a question about the owner's own passages, glossary
// and conventions, so it is answered on them: every card whose book is in
// local-data/ is translated again, the same range, the card's own profile, the
// backup's glossary, through the real reader (repro.mjs does that part), and
// the two versions are set side by side with what can be measured about them.
//
// The three steps, in order:
//
//   1. `cases` writes cases.json in the comparison's folder (one case per card:
//      the passage, as one request) and, with --paragraphs, paragraph-cases.json
//      (a sample of longer cards, one case per block of the range, which is what
//      the reader's Translate all sends). It prints how many requests each
//      file is, and which cards are left out because their book is not here.
//   2. repro.mjs runs them into one folder, over as many runs as the provider's
//      rate limit takes:
//        npm run repro -- --cases results/comparison-haiku-5-5/cases.json --out comparison-haiku-5-5 --resume --cap 250
//   3. `judge`, then the report. Both read that folder and can be run
//      at any point: the report covers the cards that have a result so far.
//
// What is measured, per card and for both versions (see `measure`):
//   failures        an error card, an answer that came back in part, a prose
//                   segment with no English, and the app's own coverage
//                   measure (translation/coverage.ts) below its threshold
//   glossary        each glossary term found as whole words in a segment the
//                   model wrote, and whether that segment's English renders
//                   it as the glossary says (`placesOf`, `renderingOf`)
//   Arabic kept     the profile's rule 5: terms left in Arabic script, and
//                   whether each is followed by a gloss at least once, is
//                   itself the parenthesis after an English word, or has
//                   neither
//   scripture       the verse and ḥadīth segments of the two versions, which
//                   the app fills from quran.com and the imported collections,
//                   not from the model: the same passage should give the same
//                   ones
//   completeness    the share of the Arabic left with no English, English
//                   words per Arabic word, and sentence counts
//   time and cost   Gemini's from the requests repro.mjs recorded; the old
//                   card's cost from the card. No card records how long it took.
//
// What these cannot tell. Whether a sentence means what the Arabic means. The
// counts find a dropped sentence or an ignored glossary term; they do not find
// a mistranslation that is the right length. For that the page puts the two
// English texts beside the Arabic, and for the cards that differ most asks
// Claude Sonnet 5.6 which better preserves the meaning. Its answer is shown as
// an opinion beside the texts. It is never turned into a score: one model's
// preference between two others is a reason to read a card, not a measurement.
//
// The rules of local-data/ are repro-lib.mjs': nothing here is committed, the
// keys are read only by Node, and what `judge` and the report write is
// redacted and read back (`cases` loads no key at all). The judge is the one
// place in the harness that calls a provider from Node, with the official SDK
// and the Anthropic key from keys.json, sent to api.anthropic.com and to no
// address the environment names; the owner allowed that for this step
// (2026-11-27). The work backup is only ever read.
//
// Gemini's price is a constant here and not in translation/models.ts, where
// CLAUDE.md puts model facts, because the app's `costOf` reads that table: a
// Gemini price there would start putting dollars on free-tier cards. Whether
// it should live there under another name is the owner's to say.

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import {
  assertDataIgnored, assertNoKeyIn, listData, loadKeys, readBackup, readBookFile, redactor,
  sharedFolder, startVite,
} from './repro-lib.mjs';
import { blindPairs, serveBlind } from './repro-blind.mjs';
import { compareDropped } from './repro-dropped.mjs';
import { COMPARISON_CAP_USD, openLedger, worstCaseOf } from './repro-spend.mjs';
import { checkVerses } from './repro-verses.mjs';

const args = process.argv.slice(2);
const command = args[0] && !args[0].startsWith('--') ? args[0] : 'report';
const valueOf = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
if (!['cases', 'judge', 'blind', 'report', 'glossary', 'verses'].includes(command)) {
  console.log(`Unknown command '${command}'. Use cases, judge, blind, glossary, verses or nothing (the report).`);
  process.exit(2);
}

const MODEL = valueOf('--model');
if (['cases', 'judge', 'blind', 'report'].includes(command) && !/^(claude|gemini)-[\w.-]+$/.test(MODEL ?? '')) {
  console.log(`'${command}' needs --model <id>, for example --model claude-haiku-5-5. Nothing was read or written.`);
  process.exit(2);
}
if (MODEL && ['glossary', 'verses'].includes(command)) {
  console.log(`'${command}' reads the first comparison and writes over its result, so it takes no --model. Nothing was read or written.`);
  process.exit(2);
}
/**
 * The folder repro.mjs is given with --out, under local-data/results/. The
 * first comparison (Flash-Lite, 2026-11-27) is in `comparison`, which
 * `glossary` and `verses` still read and nothing here writes.
 */
const OUT = MODEL ? (valueOf('--out') ?? `comparison-${MODEL.replace(/^claude-/, '')}`) : 'comparison';
// Without regard to case, and with no dot at the end, since Windows takes
// 'Comparison' and 'comparison.' for the same folder.
if (!/^\w([\w.-]*[\w-])?$/.test(OUT) || (MODEL && OUT.toLowerCase() === 'comparison')) {
  console.log("--out takes a folder name of letters, digits, '.', '-' and '_', and not 'comparison', which holds the first comparison. Nothing was run.");
  process.exit(2);
}
/** Canned answers (repro.mjs --canned): the judge is canned too, and nothing is sent. */
const CANNED = OUT.endsWith('-canned');
/** How many of the longer cards are also translated block by block. */
const SAMPLE_SIZE = 10;
/** A card counts as "longer" from this many Arabic words. */
const SAMPLE_MIN_WORDS = 300;
/** How many cards the judge reads (the owner's choice of 2026-12-22). */
const JUDGE_LIMIT = 22;
/** The most judge calls this script will ever have made for one comparison. */
const JUDGE_CEILING = 25;
/**
 * Gemini Flash-Lite's paid-tier price, in dollars per million tokens.
 *
 * Notional. The owner's key is on the free tier, where a request costs
 * nothing and the budget is requests per day, and translation/models.ts
 * prices no Gemini model for that reason. This is what the same tokens would
 * cost on the paid tier, read from Google's Gemini API pricing page on
 * 2026-11-27, so that "free" can be weighed against the cards' real cost.
 */
const GEMINI_NOTIONAL = { inputPerMillion: 0.30, outputPerMillion: 2.50, read: '2026-11-27' };

const dataDir = sharedFolder('local-data');
if (!dataDir) {
  console.log('There is no local-data/ folder in this checkout or the main one. Nothing to do.');
  process.exit(2);
}
assertDataIgnored(dataDir);
const data = listData(dataDir);
if (!data.backup) {
  console.log('local-data/ holds no work backup (hashiya-work-*.json). Nothing to compare.');
  process.exit(2);
}
const backup = readBackup(data.backup);
const outDir = join(dataDir, 'results', OUT);
const judgeDir = join(outDir, 'judge');
const passageCasesPath = join(outDir, 'cases.json');
const pilotCasesPath = join(outDir, 'pilot.json');
/** The block-by-block sample: the first comparison's, or this one's with `cases --paragraphs`. */
const paragraphCasesPath = MODEL ? join(outDir, 'paragraph-cases.json') : join(dataDir, 'comparison-paragraph-cases.json');
/** Cards whose two versions the owner has seen with their models named. */
const shownPath = join(outDir, 'shown.json');

// The app's own modules, as repro.mjs loads them: Arabic folding, the coverage
// measure and the model table are the app's, never a second copy here.
const server = await startVite({ listen: false });
const arabic = await server.ssrLoadModule('/src/lib/arabic.ts');
const coverage = await server.ssrLoadModule('/src/translation/coverage.ts');
const models = await server.ssrLoadModule('/src/translation/models.ts');
// The pass the app runs on a finished card, for `glossary` below. The counts
// it is judged by (`measure`) stay this file's own code, not the pass's.
const glossaryPass = await server.ssrLoadModule('/src/translation/glossaryPass.ts');

/** The model under test, and its name on the page. */
const testModel = MODEL ?? models.GEMINI_3_5_FLASH_LITE;
const testProvider = testModel.startsWith('claude-') ? 'anthropic' : 'gemini';
const registry = await server.ssrLoadModule('/src/translation/providers/registry.ts');
const LABEL = MODEL ? registry.modelLabel(testProvider, testModel) : 'Gemini';
if (MODEL && testProvider === 'anthropic' && models.costOf(testModel, { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 }) === null) {
  console.log(`${testModel} has no price in translation/models.ts, so its spending could not be capped. Nothing was run.`);
  await server.close();
  process.exit(2);
}

const shamelaIdOf = (bookId) => Number(/(\d+)$/.exec(bookId)?.[1] ?? NaN);
const bookPathOf = (shamelaId) => data.books.find((path) => basename(path).startsWith(`${shamelaId} `)) ?? null;
const arabicWords = (text) => arabic.letterFold(text ?? '').split(' ').filter(Boolean);
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
/**
 * A translation card of a range of its book. Not a dictionary entry
 * translated as its own text (`standalone`): its anchor is the whole block,
 * so selecting it again would translate a different text.
 */
const isComparable = (card) => (!card.kind || card.kind === 'translation') && !card.standalone;

// ------------------------------------------------------------- the cases

async function writeCases() {
  const model = testModel;
  const here = [];
  const skipped = [];
  for (const card of backup.cards.filter(isComparable)) {
    (bookPathOf(shamelaIdOf(card.bookId)) ? here : skipped).push(card);
  }

  const passageCases = here.map((card) => ({
    id: `cmp-${card.id}`,
    kind: 'translate',
    book: shamelaIdOf(card.bookId),
    card: card.id,
    provider: testProvider,
    model,
    why: `The range of the card made ${new Date(card.createdAt).toISOString().slice(0, 10)} with ${card.model}, again with ${model}.`,
  }));

  // The sample: longer cards that came back whole, every `step`-th by length
  // so that it is spread over their lengths and not the ten longest, which
  // are all of one kind. (With fewer than twenty such cards the step is 1 and
  // it is the ten longest.)
  const files = new Map();
  const longer = here
    .filter((card) => card.status === 'complete' && card.startBlockId !== card.endBlockId && arabicWords(card.sourceText).length >= SAMPLE_MIN_WORDS)
    .sort((a, b) => arabicWords(b.sourceText).length - arabicWords(a.sourceText).length || a.id.localeCompare(b.id));
  const step = Math.max(1, Math.floor(longer.length / SAMPLE_SIZE));
  const sample = !args.includes('--paragraphs') ? [] : longer.filter((card, index) => index % step === 0).slice(0, SAMPLE_SIZE);

  const paragraphCases = [];
  for (const card of sample) {
    const shamelaId = shamelaIdOf(card.bookId);
    if (!files.has(shamelaId)) files.set(shamelaId, await readBookFile(bookPathOf(shamelaId)));
    const blocks = files.get(shamelaId).blocks;
    const first = blocks.findIndex((block) => block.id === card.startBlockId);
    const last = blocks.findIndex((block) => block.id === card.endBlockId);
    if (first < 0 || last < first) throw new Error(`card ${card.id}: its blocks are not in the export of book ${shamelaId}`);
    // Each block's share of the card's range: the whole block, but the first
    // from where the card starts and the last to where it ends.
    const parts = [];
    for (let index = first; index <= last; index++) {
      const block = blocks[index];
      const startOffset = index === first ? card.startOffset : 0;
      const endOffset = index === last ? card.endOffset : block.text.length;
      if (block.text.slice(startOffset, endOffset).trim() !== '') parts.push({ startBlockId: block.id, startOffset, endBlockId: block.id, endOffset });
    }
    parts.forEach((range, index) => paragraphCases.push({
      id: `par-${card.id}-${String(index + 1).padStart(2, '0')}`,
      kind: 'translate',
      book: shamelaId,
      range,
      profile: card.profileId,
      provider: testProvider,
      model,
      of: card.id,
      part: index + 1,
      parts: parts.length,
      why: `Block ${index + 1} of ${parts.length} of that card's range, as its own request.`,
    }));
  }

  // The pilot: spread over the cards' lengths, longest and shortest included,
  // so that a small run says something about all of them.
  const size = Number(valueOf('--pilot') ?? 20);
  const byLength = [...passageCases].sort((a, b) => arabicWords(here.find((card) => card.id === a.card).sourceText).length - arabicWords(here.find((card) => card.id === b.card).sourceText).length || a.id.localeCompare(b.id));
  const pilot = byLength.length <= size ? byLength
    : Array.from({ length: size }, (_, index) => byLength[Math.round((index * (byLength.length - 1)) / Math.max(1, size - 1))]);
  const note = `Written by \`npm run repro:compare -- cases --model ${model}\` from the work backup. Run with scripts/repro.mjs --cases <this file> --out ${OUT} --resume.`;
  const rules = {
    out: OUT.replace(/-canned$/, ''), onlyModel: model, books: [...new Set(here.map((card) => shamelaIdOf(card.bookId)))],
    ...(testProvider === 'anthropic' ? { usdCap: COMPARISON_CAP_USD } : {}),
  };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(passageCasesPath, JSON.stringify({ note, rules, skipped: skipped.map((card) => ({ id: card.id, bookId: card.bookId })), cases: passageCases }, null, 2));
  writeFileSync(pilotCasesPath, JSON.stringify({ note, rules, cases: pilot }, null, 2));
  if (sample.length) writeFileSync(paragraphCasesPath, JSON.stringify({ note, rules, sample: sample.map((card) => card.id), cases: paragraphCases }, null, 2));

  console.log(`${backup.cards.length} cards in ${basename(data.backup)}.`);
  console.log(`  ${passageCases.length} have their book here: ${passageCases.length} cases, one request each (more if the app retries or splits a passage)`);
  const byBook = new Map();
  for (const card of skipped) byBook.set(card.bookId, (byBook.get(card.bookId) ?? 0) + 1);
  console.log(`  ${skipped.length} skipped, their book's export is not in local-data/: ${[...byBook].map(([book, count]) => `${book} (${count})`).join(', ') || 'none'}`);
  console.log(`  -> ${passageCasesPath}`);
  console.log(`  -> ${pilotCasesPath} (${pilot.length} of them)`);
  if (testProvider === 'anthropic') printEstimate(here, pilot.map((entry) => here.find((card) => card.id === entry.card)));
  if (!sample.length) return;
  console.log(`Paragraph by paragraph: ${sample.length} cards of ${SAMPLE_MIN_WORDS}+ words (of ${longer.length} such), ${paragraphCases.length} blocks, so ${paragraphCases.length} more requests`);
  for (const card of sample) {
    console.log(`  ${card.id}  ${arabicWords(card.sourceText).length} words, ${paragraphCases.filter((entry) => entry.of === card.id).length} blocks`);
  }
  console.log(`  -> ${basename(paragraphCasesPath)}`);
}

/**
 * What the comparison should cost, before any of it is paid for: the tokens
 * the same cards took when they were made, at the test model's price.
 *
 * It assumes the test model writes and thinks about as much as Sonnet did,
 * which only the pilot can show, so the figure at twice the output is given
 * beside it.
 */
function printEstimate(all, pilot) {
  const cost = (cards, times) => {
    const used = cards.filter((card) => card.usage?.outputTokens);
    const mean = sum(used.map((card) => models.costOf(testModel, {
      // Cache reads are priced as input: a run starts with a cold cache.
      inputTokens: card.usage.inputTokens + card.usage.cacheReadTokens + card.usage.cacheWriteTokens,
      cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: card.usage.outputTokens * times,
    }))) / Math.max(1, used.length);
    return mean * cards.length;
  };
  const judge = models.costOf(models.CLAUDE_SONNET_5_6, { inputTokens: 2500, outputTokens: 1500, cacheReadTokens: 0, cacheWriteTokens: 0 }) * JUDGE_LIMIT;
  console.log(`Expected cost, from what the cards' own requests used:`);
  console.log(`  the pilot, ${pilot.length} cards     ${dollars(cost(pilot, 1))} (${dollars(cost(pilot, 2))} at twice the output)`);
  console.log(`  all ${all.length} cards           ${dollars(cost(all, 1))} (${dollars(cost(all, 2))} at twice the output)`);
  console.log(`  the judge, ${JUDGE_LIMIT} cards     about ${dollars(judge)} (${models.CLAUDE_SONNET_5_6}; 2,500 tokens in and 1,500 out a card, a guess)`);
  console.log(`  hard cap on all of it   ${dollars(COMPARISON_CAP_USD)}`);
}

// ------------------------------------------------------- reading the runs

/** A case's result from results/comparison/, or null when it has none yet. */
function resultOf(caseId) {
  const path = join(outDir, `${caseId}.json`);
  if (!existsSync(path)) return null;
  try {
    const { result } = readJson(path);
    // The same test as repro.mjs' --resume: only an answer counts.
    if (result.outcome !== 'pass' && result.outcome !== 'fail') return null;
    if (result.interrupted || result.ranToEnd === false || result.card?.errorKind === 'network') return null;
    return result;
  } catch {
    return null;
  }
}

/** What the test model's own requests cost: Claude's price table, or Flash-Lite's notional price. */
function testCost(usage) {
  if (testProvider === 'anthropic') return models.costOf(testModel, usage) ?? 0;
  if (testModel !== models.GEMINI_3_5_FLASH_LITE) return 0;
  return ((usage?.inputTokens ?? 0) * GEMINI_NOTIONAL.inputPerMillion + (usage?.outputTokens ?? 0) * GEMINI_NOTIONAL.outputPerMillion) / 1e6;
}

/** The price above is Flash-Lite's: a request another model answered (the app's fallback) is not priced with it. */
const isTestModel = (request) => request.provider === testProvider && String(request.model ?? '').startsWith(testModel);

const sumUsage = (requests) => requests.filter(isTestModel).reduce((sum, request) => ({
  inputTokens: sum.inputTokens + (request.usage?.inputTokens ?? 0),
  outputTokens: sum.outputTokens + (request.usage?.outputTokens ?? 0),
  cacheReadTokens: sum.cacheReadTokens + (request.usage?.cacheReadTokens ?? 0),
  cacheWriteTokens: sum.cacheWriteTokens + (request.usage?.cacheWriteTokens ?? 0),
}), { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 });

/** One translation of a card's range, in the shape `measure` reads. */
function versionFromCard(card, extra = {}) {
  return {
    model: card.model,
    providerId: card.providerId,
    status: card.status,
    error: card.error ?? null,
    errorKind: card.errorKind ?? null,
    partial: card.partial?.message ?? null,
    fallback: card.fallback?.note ?? null,
    segments: card.segments ?? [],
    ...extra,
  };
}

function versionFromResult(result) {
  const requests = result.requests ?? [];
  const usage = sumUsage(requests);
  const timing = { requests: requests.length, otherModels: requests.filter((request) => request.status < 400 && !isTestModel(request)).length, usage, modelSeconds: requests.reduce((sum, request) => sum + (request.ms ?? 0), 0) / 1000, costUsd: testProvider === 'anthropic' ? sum(requests.map((request) => request.costUsd ?? 0)) : testCost(usage) };
  if (!result.card) {
    return { model: result.profile?.model ?? null, providerId: testProvider, status: 'error', error: result.notice ?? 'no card was made', errorKind: null, partial: null, fallback: null, segments: [], ...timing };
  }
  return versionFromCard(result.card, timing);
}

/** The block-by-block cases of one sample card, joined in order into one version. */
function versionFromParagraphs(cases) {
  const results = cases.map((entry) => resultOf(entry.id));
  if (results.some((result) => result === null)) return null;
  const parts = results.map(versionFromResult);
  const failed = parts.filter((part) => part.status !== 'complete' || part.partial);
  return {
    model: parts[0]?.model ?? null,
    providerId: testProvider,
    status: failed.length ? 'error' : 'complete',
    error: failed.length ? `${failed.length} of ${parts.length} blocks failed or came back in part: ${failed.map((part) => part.error ?? part.partial).filter(Boolean).join(' | ').slice(0, 300)}` : null,
    errorKind: null,
    partial: null,
    fallback: parts.map((part) => part.fallback).filter(Boolean).join(' ') || null,
    segments: parts.flatMap((part) => part.segments),
    requests: parts.reduce((sum, part) => sum + part.requests, 0),
    otherModels: parts.reduce((sum, part) => sum + part.otherModels, 0),
    usage: { inputTokens: parts.reduce((sum, part) => sum + part.usage.inputTokens, 0), outputTokens: parts.reduce((sum, part) => sum + part.usage.outputTokens, 0) },
    modelSeconds: parts.reduce((sum, part) => sum + part.modelSeconds, 0),
    costUsd: parts.reduce((sum, part) => sum + part.costUsd, 0),
    blocks: parts.length,
  };
}

// ------------------------------------------------------------ measuring

/** English from a published source or the app's own table, not from the model. */
const VERIFIED_SOURCES = new Set(['quran.com', 'sunnah.com', 'hadith-json', 'dorar.net', 'takhrij-table']);
const isScripture = (segment) => segment.type === 'quran' || segment.type === 'hadith';
/** A segment whose English the model wrote: where the glossary and rule 5 apply. */
const isModelWritten = (segment) => !isScripture(segment) && !VERIFIED_SOURCES.has(segment.source);

/** A run of Arabic script, with the marks its letters carry and the spaces between its words. */
const ARABIC_RUN = /[\p{Script=Arabic}\p{M}]+(?:\s+[\p{Script=Arabic}\p{M}]+)*/gu;

/**
 * Latin text for comparing: lower case, no macrons or dots, no ʿ ʾ or
 * apostrophes. Arabic kept inside the English is folded first, by the app's
 * own letterFold, so that stripping the Latin marks is never a second way of
 * folding Arabic.
 */
const foldLatin = (text) => (text ?? '')
  .replace(ARABIC_RUN, (run) => ` ${arabic.letterFold(run.normalize('NFKC'))} `)
  .normalize('NFD').replace(/\p{M}/gu, '').replace(/[ʿʾʼ'’‘`]/g, '').toLowerCase();
const englishTokens = (text) => foldLatin(text).match(/[\p{L}\p{N}]+/gu) ?? [];

const DISPLAY_MARKS = new RegExp(`[${arabic.DISPLAY_MARK_CLASS}]`, 'gu');

/**
 * The words of Arabic as printed: each folded for comparing (lib/arabic.ts),
 * with the letter it ends on as printed. The fold makes ة and ه one letter,
 * which a search wants and a glossary does not: «عبادة» (worship) and «عباده»
 * (His servants) are different words, and only the printed ending tells them
 * apart.
 */
function arabicWordsAsPrinted(text) {
  const words = [];
  for (const printed of (text ?? '').normalize('NFKC').split(/\s+/u)) {
    const folded = arabic.letterFold(printed).split(' ').filter(Boolean);
    const letters = printed.replace(DISPLAY_MARKS, '').match(/\p{L}/gu) ?? [];
    folded.forEach((fold, index) => words.push({ fold, last: index === folded.length - 1 ? (letters.at(-1) ?? '') : '' }));
  }
  return words;
}

/** False only when one word ends in ة and the other in ه, as printed. */
const sameEnding = (a, b) => !(a !== b && 'ةه'.includes(a) && 'ةه'.includes(b) && a !== '' && b !== '');

/**
 * Runs of Arabic script inside English text, each with how it is presented:
 * 'glossed' is rule 5's own form, the Arabic and then its English in
 * parentheses, «عبادة (worship)»; 'aside' is the other way round, the Arabic
 * as the parenthesis after an English word, «worship (عبادة)»; 'bare' has
 * neither. A closing quote or a direction mark may stand between the two.
 * A ligature («ﷺ») is spelled out (NFKC) so that it counts as the formula.
 */
function arabicRuns(english) {
  const runs = [];
  for (const match of english.matchAll(ARABIC_RUN)) {
    const words = arabicWordsAsPrinted(match[0]);
    if (words.length === 0) continue;
    const end = match.index + match[0].length;
    const glossed = /^["”’»\s\p{Cf}]*\(/u.test(english.slice(end, end + 4));
    const aside = /\(["“‘«\s\p{Cf}]*$/u.test(english.slice(Math.max(0, match.index - 4), match.index));
    runs.push({ term: words.map((word) => word.fold).join(' '), words, form: glossed ? 'glossed' : aside ? 'aside' : 'bare' });
  }
  return runs;
}

/** The better of two forms a term was given in one card: a gloss anywhere counts. */
const FORM_ORDER = ['bare', 'aside', 'glossed'];
const betterForm = (a, b) => (FORM_ORDER.indexOf(a) >= FORM_ORDER.indexOf(b) ? a : b);

/** What may stand before a word with the article in it: these cannot be read as part of another word. */
const ARTICLE_FORMS = ['ال', 'وال', 'فال', 'بال', 'كال', 'لل', 'ولل', 'فلل'];
/** One-letter particles, allowed only before a word long enough not to be made by them: «كمال» is not ك + «مال». */
const PARTICLES = ['و', 'ف', 'ب', 'ل', 'ك', 'وب', 'ول'];

/** The forms a glossary word may take at the head of its term in running text. */
function headForms(word) {
  const forms = new Set([word, ...ARTICLE_FORMS.map((prefix) => prefix + word)]);
  if (word.length >= 4) for (const particle of PARTICLES) forms.add(particle + word);
  // A term written with its article («الآخرة») after ل: «للآخرة».
  if (word.startsWith('ال') && word.length >= 5) for (const prefix of ['لل', 'ولل', 'فلل']) forms.add(prefix + word.slice(2));
  return forms;
}

/**
 * Where a glossary term stands in Arabic, as whole words: the index of each
 * place, leaving out any place that overlaps a word in `taken`.
 *
 * Whole words on purpose: a substring search finds «بر» in «برهان». The first
 * word may carry the article or a particle (`headForms`), a later one the
 * article, and the last an accusative alif unless the term ends in ة. A word
 * must end as the term's word ends in print (`sameEnding`). A plural or a
 * pronoun suffix is not matched. What this cannot tell is sense: «ملك» the
 * king is found for «ملك» the angel, and counts against both models alike.
 */
function placesOf(words, term, taken) {
  const places = [];
  if (term.length === 0) return places;
  const heads = headForms(term[0].fold);
  for (let at = 0; at + term.length <= words.length; at++) {
    let all = true;
    for (let offset = 0; offset < term.length && all; offset++) {
      const word = words[at + offset];
      const wanted = term[offset];
      if (taken.has(at + offset)) { all = false; break; }
      const plain = offset === 0 ? heads.has(word.fold) : word.fold === wanted.fold || word.fold === `ال${wanted.fold}`;
      if (plain) { all = sameEnding(word.last, wanted.last); continue; }
      // The accusative alif: «إخلاصاً» for «إخلاص». Never after ة, where
      // «حكمها» (its ruling) would be read as «حكمة».
      const stem = offset === term.length - 1 && !wanted.fold.endsWith('ه') && word.fold.length > 3 && word.fold.endsWith('ا') ? word.fold.slice(0, -1) : null;
      all = stem !== null && (offset === 0 ? heads.has(stem) : stem === wanted.fold || stem === `ال${wanted.fold}`);
    }
    if (all) places.push(at);
  }
  return places;
}

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Whether `phrase` stands in `text` as whole words, a plural ending allowed. */
const hasPhrase = (text, phrase) => phrase !== '' && new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(phrase)}(?:e?s)?(?![\\p{L}\\p{N}])`, 'u').test(text);

/**
 * How a segment's English renders a glossary entry: 'exact' (the glossary's
 * English as whole words, case aside), 'close' (its main word without the
 * parenthesis, diacritics aside, or the term kept in Arabic script), or
 * 'missed'. An entry whose English is "(leave in Arabic)" asks for the Arabic.
 */
function renderingOf(entry, english, runs) {
  const keptArabic = runs.some((run) => placesOf(run.words, entry.tokens, new Set()).length > 0);
  if (/leave in arabic/i.test(entry.english)) return keptArabic ? 'exact' : 'missed';
  if (hasPhrase(english.toLowerCase(), entry.english.toLowerCase())) return 'exact';
  const head = entry.english.split('(')[0].trim();
  if (hasPhrase(foldLatin(english), foldLatin(head).trim())) return 'close';
  return keptArabic ? 'close' : 'missed';
}

// Longest first: a formula («عليه الصلاة والسلام») takes its words before a
// one-word entry inside it («صلاة») is looked for, so that the formula's
// rendering is not also judged as the word's.
const glossary = (backup.glossary ?? [])
  .map((entry) => ({ ...entry, tokens: arabicWordsAsPrinted(entry.arabic) }))
  .sort((a, b) => b.tokens.length - a.tokens.length);

/** Abbreviations whose full stop does not end a sentence: «b.», «d. 204», «vol. 2», «no. 23». */
const ABBREVIATIONS = /(?<![\p{L}])(b|d|r|no|nos|vol|vols|p|pp|cf|ed|ca|ch)\./giu;

function countSentences(text, isArabic) {
  const source = isArabic ? (text ?? '') : (text ?? '').replace(ABBREVIATIONS, '$1');
  const pieces = source.split(isArabic ? /[.!?؟]+|\n+/u : /[.!?]+(?=[\s"”’)\]]|$)|\n+/u);
  return pieces.filter((piece) => (isArabic ? arabicWords(piece).length : englishTokens(piece).length) >= 2).length;
}

/** Everything that is counted about one version of one card. */
function measure(version, sourceText) {
  const segments = version.segments;
  const written = segments.filter(isModelWritten);
  const sourceWordCount = arabicWords(sourceText).length;

  // Failures.
  const failures = [];
  if (version.status !== 'complete') failures.push(`${version.status}${version.errorKind ? ` (${version.errorKind})` : ''}: ${version.error ?? 'no reason given'}`);
  if (version.partial) failures.push(`came back in part: ${version.partial}`);
  if (version.status === 'complete' && segments.length === 0) failures.push('no segments');
  const emptyProse = written.filter((segment) => (segment.english ?? '').trim() === '');
  if (emptyProse.length) failures.push(`${emptyProse.length} prose segment(s) with no English`);
  const covered = segments.length ? coverage.coverageOf(sourceText, segments) : null;
  if (covered && coverage.isIncomplete(covered)) {
    failures.push(`covers ${Math.round(covered.ratio * 100)}% of the Arabic${covered.reachedEnd ? '' : ', and not its closing words'}${covered.skipped ? `, and skips ${covered.skipped.words} words in a row` : ''}`);
  }

  // The glossary, where the model wrote the English.
  const terms = { found: 0, exact: 0, close: 0, missed: [] };
  // Rule 5: Arabic kept in the English, and the best form each term is given
  // in anywhere in the card (the glossary itself says a formula needs no gloss
  // after its first use).
  const kept = new Map(); // folded term -> 'glossed' | 'aside' | 'bare'
  for (const segment of written) {
    const english = segment.english ?? '';
    if (english.trim() === '') continue;
    const runs = arabicRuns(english);
    for (const run of runs) kept.set(run.term, betterForm(run.form, kept.get(run.term) ?? 'bare'));
    const words = arabicWordsAsPrinted(segment.arabic);
    const taken = new Set(); // words a longer entry has already been found in
    for (const entry of glossary) {
      const places = placesOf(words, entry.tokens, taken);
      if (places.length === 0) continue;
      for (const at of places) for (let offset = 0; offset < entry.tokens.length; offset++) taken.add(at + offset);
      terms.found++;
      const how = renderingOf(entry, english, runs);
      if (how === 'missed') terms.missed.push(entry);
      else terms[how]++;
    }
  }
  const missedTerms = [...new Map(terms.missed.map((entry) => [entry.arabic, entry])).values()];

  // Completeness.
  const noEnglish = segments.filter((segment) => (segment.english ?? '').trim() === '');
  const wordsWithoutEnglish = noEnglish.reduce((sum, segment) => sum + arabicWords(segment.arabic).length, 0);
  const writtenArabicWords = written.reduce((sum, segment) => sum + arabicWords(segment.arabic).length, 0);
  const writtenEnglish = written.map((segment) => segment.english ?? '').join('\n');
  const writtenEnglishWords = englishTokens(writtenEnglish).length;

  // A selection that is only a separator («* * *») has nothing to translate.
  // English for it was taken from the context the request carries, which the
  // prompt says not to translate. Seen on the owner's cards, so it is counted.
  if (sourceWordCount === 0 && writtenEnglishWords > 3) {
    failures.push(`${writtenEnglishWords} words of English for a selection with no Arabic words in it`);
  }

  return {
    failed: version.status !== 'complete' || Boolean(version.partial) || segments.length === 0,
    failures,
    coverage: covered ? covered.ratio : null,
    reachedEnd: covered ? covered.reachedEnd : null,
    glossary: { found: terms.found, exact: terms.exact, close: terms.close, missed: missedTerms.map((entry) => ({ arabic: entry.arabic, english: entry.english })) },
    arabicKept: {
      terms: kept.size,
      glossed: [...kept.values()].filter((form) => form === 'glossed').length,
      aside: [...kept.values()].filter((form) => form === 'aside').length,
      bare: [...kept.values()].filter((form) => form === 'bare').length,
    },
    scripture: segments.filter(isScripture).map((segment) => ({
      type: segment.type, reference: segment.reference ?? null, source: segment.source ?? null,
      english: (segment.english ?? '').replace(/\s+/g, ' ').trim(), arabicTokens: arabicWords(segment.arabic),
    })),
    sourceWords: sourceWordCount,
    wordsWithoutEnglish,
    shareWithoutEnglish: sourceWordCount ? wordsWithoutEnglish / sourceWordCount : 0,
    writtenArabicWords,
    writtenEnglishWords,
    englishPerArabic: writtenArabicWords ? writtenEnglishWords / writtenArabicWords : null,
    englishSentences: countSentences(writtenEnglish, false),
    arabicSentences: countSentences(written.map((segment) => segment.arabic ?? '').join('\n'), true),
    writtenTokens: englishTokens(writtenEnglish),
  };
}

/** 1 − the Dice overlap of two bags of words: 0 the same words, 1 none shared. */
function wordDifference(a, b) {
  if (a.length === 0 && b.length === 0) return 0;
  const bag = new Map();
  for (const word of a) bag.set(word, (bag.get(word) ?? 0) + 1);
  let shared = 0;
  for (const word of b) {
    const left = bag.get(word) ?? 0;
    if (left > 0) { bag.set(word, left - 1); shared++; }
  }
  return 1 - (2 * shared) / (a.length + b.length);
}

/** Whether two ḥadīth segments are the same quotation: most words of the shorter are in the longer. */
function sameQuotation(a, b) {
  const [short, long] = a.arabicTokens.length <= b.arabicTokens.length ? [a, b] : [b, a];
  if (short.arabicTokens.length === 0) return false;
  const bag = new Set(long.arabicTokens);
  return short.arabicTokens.filter((word) => bag.has(word)).length / short.arabicTokens.length >= 0.7;
}

/** The verse and ḥadīth segments of two versions, compared. */
function compareScripture(a, b, nameA, nameB) {
  const notes = [];
  const versesA = a.scripture.filter((segment) => segment.type === 'quran');
  const versesB = b.scripture.filter((segment) => segment.type === 'quran');
  const refsB = versesB.map((segment) => segment.reference);
  const onlyA = [];
  let differentEnglish = 0;
  for (const verse of versesA) {
    const at = refsB.indexOf(verse.reference);
    if (at < 0) { onlyA.push(verse.reference ?? '(no reference)'); continue; }
    if (versesB[at].english !== verse.english) differentEnglish++;
    refsB[at] = Symbol('taken');
  }
  const onlyB = refsB.filter((reference) => typeof reference !== 'symbol').map((reference) => reference ?? '(no reference)');
  if (onlyA.length) notes.push(`verse segment only in ${nameA}: ${onlyA.join(', ')}`);
  if (onlyB.length) notes.push(`verse segment only in ${nameB}: ${onlyB.join(', ')}`);
  if (differentEnglish) notes.push(`${differentEnglish} verse(s) with different English`);

  const hadithA = a.scripture.filter((segment) => segment.type === 'hadith');
  const hadithB = b.scripture.filter((segment) => segment.type === 'hadith');
  const taken = new Set();
  let unmatchedA = 0;
  let differentHadith = 0;
  for (const hadith of hadithA) {
    const at = hadithB.findIndex((other, index) => !taken.has(index) && sameQuotation(hadith, other));
    if (at < 0) { unmatchedA++; continue; }
    taken.add(at);
    if (hadithB[at].english !== hadith.english) differentHadith++;
  }
  const unmatchedB = hadithB.length - taken.size;
  if (unmatchedA) notes.push(`${unmatchedA} ḥadīth segment(s) only in ${nameA}`);
  if (unmatchedB) notes.push(`${unmatchedB} ḥadīth segment(s) only in ${nameB}`);
  if (differentHadith) notes.push(`${differentHadith} ḥadīth with different English (one resolved, or a different ḥadīth found)`);
  return { identical: notes.length === 0, any: a.scripture.length + b.scripture.length > 0, notes };
}

/** Flags about one version against the other: length and sentences. */
function compareLength(mine, other, name, otherName, withRatio) {
  const notes = [];
  if (withRatio && mine.englishPerArabic !== null && other.englishPerArabic !== null && other.englishPerArabic > 0) {
    const ratio = mine.englishPerArabic / other.englishPerArabic;
    if (ratio < 0.75 || ratio > 1.5) notes.push(`${name} writes ${Math.round(ratio * 100)}% of ${otherName}'s English words per Arabic word`);
  }
  if (mine.arabicSentences >= 3 && mine.englishSentences < 0.6 * mine.arabicSentences) {
    notes.push(`${name}: ${mine.englishSentences} English sentences for ${mine.arabicSentences} Arabic ones`);
  }
  if (mine.shareWithoutEnglish - other.shareWithoutEnglish > 0.1) {
    notes.push(`${name} leaves ${Math.round(mine.shareWithoutEnglish * 100)}% of the Arabic with no English (${otherName}: ${Math.round(other.shareWithoutEnglish * 100)}%)`);
  }
  return notes;
}

/** The glossary's English, longest first, as one pattern over folded text. */
const GLOSSARY_ENGLISH = (() => {
  const phrases = [...new Set((backup.glossary ?? []).map((entry) => foldLatin(entry.english.split('(')[0]).trim()).filter((phrase) => phrase.length > 2))];
  phrases.sort((a, b) => b.length - a.length);
  return phrases.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${phrases.map(escapeRegex).join('|')})(?:e?s)?(?![\\p{L}\\p{N}])`, 'gu') : null;
})();

/**
 * The words of commentary, with what the glossary decides taken out of both
 * versions alike: Arabic terms kept in the English, the gloss in parentheses
 * beside one, and the glossary's own English for a term. The old cards were
 * made before today's glossary, so a difference there is the glossary's and is
 * reported with it, not as a difference in how the prose is written.
 */
function proseTokens(segments) {
  const text = segments.map((segment) => segment.english ?? '').join('\n')
    .replace(new RegExp(`(?:${ARABIC_RUN.source})["”’»\\s\\p{Cf}]*\\([^)]*\\)`, 'gu'), ' ')
    .replace(ARABIC_RUN, ' ');
  const folded = foldLatin(text);
  return (GLOSSARY_ENGLISH ? folded.replace(GLOSSARY_ENGLISH, ' ') : folded).match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** Every card in scope with its versions and measures, worst difference first. */
function measureAll() {
  const cards = backup.cards.filter(isComparable);
  const skipped = cards.filter((card) => !bookPathOf(shamelaIdOf(card.bookId)));
  const paragraphCases = existsSync(paragraphCasesPath) ? readJson(paragraphCasesPath).cases : [];
  const rows = [];
  let notRun = 0;
  for (const card of cards) {
    if (skipped.includes(card)) continue;
    const result = resultOf(`cmp-${card.id}`);
    if (!result) { notRun++; continue; }
    const old = versionFromCard(card, { costUsd: card.costUsd ?? null, usage: card.usage ?? null });
    const fresh = versionFromResult(result);
    const row = {
      card, result, old, fresh,
      oldMeasures: measure(old, card.sourceText),
      freshMeasures: measure(fresh, card.sourceText),
    };
    row.difference = wordDifference(row.oldMeasures.writtenTokens, row.freshMeasures.writtenTokens);
    row.dropped = compareDropped(arabic, card.sourceText, old.segments, fresh.segments);
    const [oldProse, freshProse] = [proseTokens(row.dropped.sharedOld), proseTokens(row.dropped.sharedFresh)];
    row.prose = { oldWords: oldProse.length, freshWords: freshProse.length, difference: wordDifference(oldProse, freshProse) };
    row.scripture = compareScripture(row.oldMeasures, row.freshMeasures, 'your card', LABEL);
    row.lengthNotes = [
      ...compareLength(row.freshMeasures, row.oldMeasures, LABEL, 'your card', true),
      ...compareLength(row.oldMeasures, row.freshMeasures, 'your card', LABEL, false),
    ];
    const ofCard = paragraphCases.filter((entry) => entry.of === card.id);
    if (ofCard.length) {
      row.paragraphCases = ofCard.length;
      row.paragraphs = versionFromParagraphs(ofCard);
      if (row.paragraphs) {
        row.paragraphMeasures = measure(row.paragraphs, card.sourceText);
        row.paragraphDifference = wordDifference(row.freshMeasures.writtenTokens, row.paragraphMeasures.writtenTokens);
        row.paragraphScripture = compareScripture(row.freshMeasures, row.paragraphMeasures, 'the passage', 'the paragraphs');
      }
    }
    rows.push(row);
  }
  // Last, a selection with no Arabic words («* * *»): there is nothing in it to
  // translate, so neither an answer nor a failure says anything about a model.
  // Worst first: a card the model failed on, then the commentary it dropped
  // (a run of words with no English at all), then how far the commentary's
  // wording is from the owner's card.
  rows.sort((a, b) => Number(a.oldMeasures.sourceWords === 0) - Number(b.oldMeasures.sourceWords === 0)
    || Number(b.freshMeasures.failed) - Number(a.freshMeasures.failed)
    || b.dropped.fresh.lostWords - a.dropped.fresh.lostWords || b.prose.difference - a.prose.difference);
  return { rows, skipped, notRun, inScope: cards.length - skipped.length };
}

// --------------------------------------------------------------- the judge

/**
 * A version as the judge and the blind page show it, made level first. Today's
 * glossary pass is applied to the old card too, since the new one had it; and
 * scripture is shown as its Arabic on both sides, without the published
 * English, which today's imports find more often than the old card's did. A
 * passage of commentary put into a scripture segment stands out this way: it
 * is there in Arabic, untranslated, as it is on the card.
 */
function levelledText(version, isOld) {
  const segments = isOld ? glossaryPass.applyGlossary(version.segments, backup.glossary ?? []).segments : version.segments;
  return segments.map((segment) => {
    if (isScripture(segment)) return `⟦${segment.type === 'quran' ? 'verse' : 'ḥadīth'}, left in Arabic: ${segment.arabic}⟧`;
    return (segment.english ?? '').trim() || `⟦no English for: ${segment.arabic}⟧`;
  }).join('\n\n');
}

/** Both versions whole, and enough commentary for a comparison to mean something. */
const isJudgeable = (row) => !row.oldMeasures.failed && !row.freshMeasures.failed && row.oldMeasures.writtenEnglishWords >= 40 && row.freshMeasures.writtenEnglishWords >= 40;

const JUDGE_SYSTEM = `You compare two English translations of a passage of classical Islamic scholarship in Arabic, made for a study circle that prepares lessons from them. Accuracy of meaning matters most; plain English second.

House conventions, which are not faults: iconic Arabic terms and formulae are kept in Arabic script with a short English gloss in parentheses; the translator never translates a Qurʾānic verse or a ḥadīth. Text inside ⟦ ⟧ is what a translation leaves in Arabic: that is right for a verse, a ḥadīth and its chain, and wrong for the author's own commentary. Commentary standing inside ⟦ ⟧ has no English in that translation, so count it as meaning lost.

Answer in one short paragraph of at most 90 words. Begin with exactly "Translation 1", "Translation 2" or "Neither", meaning which better preserves the meaning of the Arabic, then say why, pointing at the specific phrase or sentence where they differ in meaning. Do not comment on style where the meaning is the same.`;

const JUDGE_MAX_TOKENS = 16000;

/** The judge's answer in a canned comparison: nothing is sent. */
const cannedVerdict = (model) => ({
  model, stop_reason: 'end_turn', content: [{ type: 'text', text: 'Neither. A canned answer, for trying the script without a paid call.' }],
  usage: { input_tokens: 2500, output_tokens: 600 },
});

async function runJudge() {
  // Listing the cards (--dry) and canned answers need no key, and load none.
  const keys = CANNED || args.includes('--dry') ? { values: { anthropic: 'none' }, missing: [], why: null } : loadKeys(process.env.REPRO_KEYS || data.keys);
  if (!keys.values.anthropic) {
    console.log(`No usable Anthropic key (${keys.why}). Nothing was sent.`);
    process.exitCode = 2;
    return;
  }
  const redact = redactor(keys);
  const limit = Number(valueOf('--limit') ?? JUDGE_LIMIT);
  if (!Number.isInteger(limit) || limit < 1 || limit > JUDGE_CEILING) {
    console.log(`--limit takes a whole number from 1 to ${JUDGE_CEILING}. Nothing was sent.`);
    process.exitCode = 2;
    return;
  }
  const { rows, notRun } = measureAll();
  if (notRun) console.log(`Note: ${notRun} card(s) have no ${LABEL} result yet; the cards that differ most are chosen from the ${rows.length} that do.`);

  const candidates = rows
    .filter(isJudgeable)
    .sort((a, b) => b.prose.difference - a.prose.difference)
    .slice(0, limit);
  const done = new Set((existsSync(judgeDir) ? readdirSync(judgeDir) : []).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5)));
  const todo = candidates.filter((row) => !done.has(row.card.id));
  const room = JUDGE_CEILING - done.size;
  console.log(`${candidates.length} cards chosen, ${candidates.length - todo.length} already judged, ${Math.min(todo.length, room)} to ask (${done.size} of at most ${JUDGE_CEILING} calls made so far).`);

  if (args.includes('--dry')) {
    for (const row of candidates) {
      console.log(`  ${done.has(row.card.id) ? 'judged ' : 'to ask '} ${row.card.id}  commentary differs ${Math.round(row.prose.difference * 100)}%, ${row.oldMeasures.sourceWords} Arabic words`);
    }
    console.log('--dry: nothing was sent.');
    return;
  }

  // Where the key goes is named here and nowhere else. In Node the SDK would
  // otherwise take its address from ANTHROPIC_BASE_URL, and add a token or
  // headers from the environment: a shell that points at a gateway would send
  // the owner's key and the cards' text there. (In the browser, where the
  // app's own `anthropicClient` lives, there is no environment; that helper
  // sets a browser-only header, which is why it is not used here.)
  for (const name of ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_CUSTOM_HEADERS', 'ANTHROPIC_API_KEY']) delete process.env[name];
  mkdirSync(judgeDir, { recursive: true });
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey: keys.values.anthropic, baseURL: 'https://api.anthropic.com', maxRetries: 0 });
  const model = models.CLAUDE_SONNET_5_6;
  const ledger = openLedger(outDir);
  let spent = 0;
  let asked = 0;
  for (const row of todo.slice(0, Math.max(0, room))) {
    // Which version is shown first is decided by chance, and recorded.
    const order = Math.random() < 0.5 ? ['old', 'fresh'] : ['fresh', 'old'];
    const shown = order.map((which) => levelledText(row[which], which === 'old'));
    const prompt = `<arabic>\n${row.card.sourceText}\n</arabic>\n\n<translation_1>\n${shown[0]}\n</translation_1>\n\n<translation_2>\n${shown[1]}\n</translation_2>\n\nWhich translation better preserves the meaning of the Arabic, and why?`;
    // The judge is inside the same dollar cap as the translations.
    const worstUsd = worstCaseOf(models, model, Buffer.byteLength(JUDGE_SYSTEM + prompt, 'utf8') + 1000, JUDGE_MAX_TOKENS);
    const reserved = ledger.reserve({ what: `judge:${row.card.id}`, model, worstUsd });
    if (!reserved.ok) {
      console.log(`Stopped at the dollar cap: ${reserved.why}. ${row.card.id} was not sent.`);
      process.exitCode = 3;
      break;
    }
    let message;
    try {
      // No temperature (the Claude API reference: a non-default sampling
      // value is a 400 on Sonnet 5.6), thinking left adaptive, and a limit
      // far above the paragraph asked for, so that the thinking has room
      // (FOUND_ISSUES 113 is what too little room looks like).
      message = CANNED ? cannedVerdict(model) : await client.messages.create({
        model,
        max_tokens: JUDGE_MAX_TOKENS,
        thinking: { type: 'adaptive' },
        system: JUDGE_SYSTEM,
        messages: [{ role: 'user', content: prompt }],
      });
    } catch (error) {
      // An answer that is an HTTP error is not billed. A connection that
      // broke may have been, so its reservation stays at the worst case.
      if (error instanceof Anthropic.APIError && error.status >= 400) ledger.settle(reserved.id, 0);
      if (error instanceof Anthropic.RateLimitError) {
        console.log('Claude answered 429 (rate limit). Stopped; give the same command again later to go on.');
        process.exitCode = 3;
        break;
      }
      if (error instanceof Anthropic.AuthenticationError) {
        console.log('Claude refused the key in keys.json (401). Stopped.');
        process.exitCode = 3;
        break;
      }
      // The request itself, or the account (credit, permission): the next
      // card would be refused the same way.
      if (error instanceof Anthropic.BadRequestError || error instanceof Anthropic.PermissionDeniedError) {
        console.log(redact(`Claude answered ${error.status}: ${error.message}. Stopped; nothing was recorded for ${row.card.id}.`));
        process.exitCode = 3;
        break;
      }
      if (error instanceof Anthropic.APIError) {
        console.log(redact(`  ${row.card.id}: the API answered ${error.status}: ${error.message}. Not recorded; it will be asked again.`));
        continue;
      }
      throw error;
    }
    asked++;
    const text = message.content.filter((block) => block.type === 'text').map((block) => block.text).join('\n').trim();
    const usage = {
      inputTokens: message.usage.input_tokens ?? 0,
      outputTokens: message.usage.output_tokens ?? 0,
      cacheReadTokens: message.usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: message.usage.cache_creation_input_tokens ?? 0,
    };
    const costUsd = models.costOf(message.model ?? model, usage) ?? models.costOf(model, usage);
    ledger.settle(reserved.id, costUsd ?? NaN);
    spent += costUsd ?? 0;
    const said = /^\W*(translation\s*1|translation\s*2|neither)/i.exec(text)?.[1].toLowerCase().replace(/\s+/g, ' ') ?? null;
    const prefers = message.stop_reason !== 'end_turn' ? null : said === 'translation 1' ? order[0] : said === 'translation 2' ? order[1] : said === 'neither' ? 'neither' : null;
    writeFileSync(join(judgeDir, `${row.card.id}.json`), redact(JSON.stringify({
      cardId: row.card.id, at: new Date().toISOString(), model: message.model ?? model, shownFirst: order[0],
      stopReason: message.stop_reason, prefers, text, usage, costUsd, difference: row.difference,
    }, null, 2)));
    console.log(`  ${row.card.id}  ${message.stop_reason}  prefers ${prefers ?? '(unclear)'}  $${(costUsd ?? 0).toFixed(4)}`);
  }
  assertNoKeyIn(judgeDir, keys);
  console.log(`${asked} call(s) to ${model}, $${spent.toFixed(4)}. Notes: ${judgeDir}`);
}

function judgeNotes() {
  const notes = new Map();
  if (!existsSync(judgeDir)) return notes;
  for (const name of readdirSync(judgeDir)) {
    if (!name.endsWith('.json')) continue;
    try { const note = readJson(join(judgeDir, name)); notes.set(note.cardId, note); } catch { /* a file cut short */ }
  }
  return notes;
}

// --------------------------------------------------------------- the page

const escapeHtml = (text) => String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const percent = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}%` : 'n/a');
const dollars = (value) => (value === null || value === undefined ? 'n/a' : `$${value.toFixed(value < 1 ? 4 : 2)}`);
const median = (values) => { const sorted = [...values].sort((a, b) => a - b); return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0; };
const sum = (values) => values.reduce((total, value) => total + value, 0);

function segmentsHtml(version) {
  if (version.segments.length === 0) return `<p class="none">${escapeHtml(version.error ?? 'No segments.')}</p>`;
  return version.segments.map((segment) => {
    const english = (segment.english ?? '').trim();
    const tag = segment.type === 'quran' ? `verse ${segment.reference ?? '?'}` : segment.type === 'hadith' ? `ḥadīth${segment.reference ? ` · ${segment.reference}` : ''}` : segment.type === 'poetry' ? 'poetry' : null;
    const source = isScripture(segment) && segment.source ? ` · ${segment.source}` : '';
    return `<div class="seg ${segment.type}">${tag ? `<span class="tag">${escapeHtml(tag + source)}</span>` : ''}` +
      (english ? `<p>${escapeHtml(english)}</p>` : `<p class="none">No English${isScripture(segment) ? ' was found for this quotation' : ''}: <span dir="rtl" lang="ar">${escapeHtml((segment.arabic ?? '').slice(0, 160))}${(segment.arabic ?? '').length > 160 ? '…' : ''}</span></p>`) +
      (segment.note ? `<p class="note">${escapeHtml(segment.note)}</p>` : '') + '</div>';
  }).join('');
}

function glossaryLine(name, measures) {
  const { found, exact, close, missed } = measures.glossary;
  if (found === 0) return `${name}: no glossary term found in its prose`;
  return `${name}: ${exact + close} of ${found} glossary terms as the glossary says (${exact} exactly)` +
    (missed.length ? `; missed ${missed.map((entry) => `${entry.arabic} → ${entry.english}`).join(', ')}` : '');
}

/** «5: 3 followed by a gloss, 1 in parentheses after the English, 1 with neither». */
function keptLine(measures) {
  const { terms, glossed, aside, bare } = measures.arabicKept;
  if (terms === 0) return 'none';
  return `${terms}: ${glossed} followed by a gloss, ${aside} in parentheses after the English, ${bare} with neither`;
}

const totalTokens = (usage) => usage.inputTokens + usage.outputTokens + (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0);

/** What one version gives no English for though the other does, as text to read. */
function droppedHtml(name, dropped) {
  const how = { missing: 'in no segment', empty: 'in a segment with no English', swallowed: 'inside a scripture segment' };
  const items = [
    ...dropped.runs.map((run) => `${run.words} words ${how[run.how]}${run.into ? ` (${run.into}${run.published ? ', which shows a published English that may not cover them' : ', with no English'})` : ''}: <span dir="rtl" lang="ar">${escapeHtml(run.arabic)}</span>`),
    ...dropped.afterQuotation.map((run) => `${run.words} words after a ḥadīth's closing quotation mark, to be looked at: <span dir="rtl" lang="ar">${escapeHtml(run.arabic)}</span>`),
  ];
  return items.length ? `<div class="measure"><strong>${escapeHtml(name)}, text to check</strong><ul>${items.map((item) => `<li>${item}</li>`).join('')}</ul></div>` : '';
}

function chips(row) {
  const out = [];
  const add = (kind, text) => out.push(`<span class="chip ${kind}">${escapeHtml(text)}</span>`);
  for (const failure of row.freshMeasures.failures) add('bad', `${LABEL}: ${failure}`);
  for (const failure of row.oldMeasures.failures) add('warn', `Your card: ${failure}`);
  if (row.fresh.fallback) add('bad', `Not ${LABEL}: ${row.fresh.fallback}`);
  if (row.fresh.model && row.fresh.model !== testModel) add('bad', `Answered by ${row.fresh.model}`);
  for (const note of row.scripture.notes) add('warn', note);
  for (const note of row.lengthNotes) add('warn', note);
  if (row.freshMeasures.glossary.missed.length > row.oldMeasures.glossary.missed.length) add('warn', `${LABEL} misses ${row.freshMeasures.glossary.missed.length} glossary term(s), your card ${row.oldMeasures.glossary.missed.length}`);
  const dropped = row.dropped;
  if (dropped.fresh.lostWords) add('bad', `${LABEL} leaves ${dropped.fresh.lostWords} words of commentary with no English`);
  if (dropped.old.lostWords) add('warn', `Your card leaves ${dropped.old.lostWords} words of commentary with no English`);
  if (row.scripture.any && row.scripture.identical) add('ok', 'verses and ḥadīth identical');
  return out.join(' ');
}

function rowHtml(row, index, note, pageLabel) {
  const { card, old, fresh, oldMeasures, freshMeasures } = row;
  const facts = [
    `${oldMeasures.sourceWords} Arabic words`,
    `commentary differs ${Math.round(row.prose.difference * 100)}% (glossary terms and scripture left out)`,
    `${LABEL} ${fresh.requests} request(s), ${fresh.modelSeconds.toFixed(1)} s, ${(totalTokens(fresh.usage)).toLocaleString('en-US')} tokens (${dollars(fresh.costUsd)} ${testProvider === 'anthropic' ? 'paid' : 'at the paid tier'})`,
    `your card ${dollars(old.costUsd)}`,
  ];
  const prefers = note ? (note.prefers === 'old' ? 'prefers your card' : note.prefers === 'fresh' ? `prefers ${LABEL}` : note.prefers === 'neither' ? 'prefers neither' : 'gave no clear preference') : null;
  const labelled = note ? note.text
    .replace(/Translation\s*1/gi, `Translation 1 [${note.shownFirst === 'old' ? 'your card' : LABEL}]`)
    .replace(/Translation\s*2/gi, `Translation 2 [${note.shownFirst === 'old' ? LABEL : 'your card'}]`) : '';
  const paragraphs = row.paragraphs ? `<details><summary>The same range, block by block: ${row.paragraphs.blocks} blocks, ${row.paragraphs.requests} requests, ${row.paragraphs.modelSeconds.toFixed(1)} s, ${(row.paragraphs.usage.inputTokens + row.paragraphs.usage.outputTokens).toLocaleString('en-US')} tokens; wording differs ${Math.round(row.paragraphDifference * 100)}% from the passage version</summary>
      <p class="measure">${escapeHtml(glossaryLine('Block by block', row.paragraphMeasures))}. Arabic terms kept: ${keptLine(row.paragraphMeasures)}. ${escapeHtml([...row.paragraphMeasures.failures, ...row.paragraphScripture.notes].join('; '))}</p>
      <div class="english">${segmentsHtml(row.paragraphs)}</div></details>`
    : row.paragraphCases ? `<p class="measure">Block by block: ${row.paragraphCases} blocks, not all run yet.</p>` : '';
  return `<article id="c${index + 1}">
  <header><h3>${index + 1}. ${escapeHtml(pageLabel)} <span class="id">${escapeHtml(card.id)}</span></h3>
    <p class="facts">${facts.map(escapeHtml).join(' · ')}</p>
    <p class="chips">${chips(row)}</p></header>
  <div class="cols">
    <section><h4>Arabic</h4><div class="arabic" dir="rtl" lang="ar">${escapeHtml(card.sourceText)}</div></section>
    <section><h4>Your card · ${escapeHtml(old.model)} · ${new Date(card.createdAt).toISOString().slice(0, 10)}</h4><div class="english">${segmentsHtml(old)}</div></section>
    <section><h4>${LABEL} · ${escapeHtml(fresh.model ?? '')}</h4><div class="english">${segmentsHtml(fresh)}</div></section>
  </div>
  <p class="measure">${escapeHtml(glossaryLine('Your card', oldMeasures))}.<br>${escapeHtml(glossaryLine(LABEL, freshMeasures))}.<br>
    Arabic terms kept in the English (rule 5): your card ${keptLine(oldMeasures)}; ${LABEL} ${keptLine(freshMeasures)}.
    Arabic left with no English: your card ${Math.round(oldMeasures.shareWithoutEnglish * 100)}%, ${LABEL} ${Math.round(freshMeasures.shareWithoutEnglish * 100)}%.
    English words per Arabic word in the prose: your card ${oldMeasures.englishPerArabic?.toFixed(2) ?? 'n/a'}, ${LABEL} ${freshMeasures.englishPerArabic?.toFixed(2) ?? 'n/a'}.
    Sentences (Arabic / English): your card ${oldMeasures.arabicSentences} / ${oldMeasures.englishSentences}, ${LABEL} ${freshMeasures.arabicSentences} / ${freshMeasures.englishSentences}.</p>
  ${droppedHtml('Your card', row.dropped.old)}${droppedHtml(LABEL, row.dropped.fresh)}
  ${note ? `<aside class="judge"><strong>An opinion, not a score.</strong> ${escapeHtml(note.model)}, shown the two versions unnamed and in random order, ${escapeHtml(prefers)}:<br>${escapeHtml(labelled) || `<em>(no answer: it stopped with ${escapeHtml(note.stopReason)})</em>`}</aside>` : ''}
  ${paragraphs}
</article>`;
}

function glossaryTotals(rows, key) {
  const found = sum(rows.map((row) => row[key].glossary.found));
  const exact = sum(rows.map((row) => row[key].glossary.exact));
  const close = sum(rows.map((row) => row[key].glossary.close));
  return { found, exact, close, text: found ? `${percent(exact + close, found)} of ${found} (${percent(exact, found)} exactly as written)` : 'no terms found' };
}

function keptTotals(rows, key) {
  const total = (field) => sum(rows.map((row) => row[key].arabicKept[field]));
  const terms = total('terms');
  return `${(terms / Math.max(1, rows.length)).toFixed(1)} a card: ${percent(total('glossed'), terms)} followed by a gloss, ${percent(total('aside'), terms)} in parentheses after the English, ${percent(total('bare'), terms)} with neither`;
}

const droppedTotals = (rows, which) => `${sum(rows.map((row) => row.dropped[which].lostWords))} (${rows.filter((row) => row.dropped[which].lostWords > 0).length})`;

async function writeReport() {
  const { rows, skipped, notRun, inScope } = measureAll();
  if (rows.length === 0) {
    console.log(`No results in ${outDir} yet. Run \`npm run repro:compare -- cases --model ${testModel}\`, then repro.mjs with --out ${OUT} (see the top of this file).`);
    process.exitCode = 2;
    return;
  }
  const notes = judgeNotes();
  const keys = loadKeys(process.env.REPRO_KEYS || data.keys);
  const redact = redactor(keys);

  // Printed volume and page for each card, from its book's export.
  const files = new Map();
  const pageLabels = new Map();
  for (const row of rows) {
    const shamelaId = shamelaIdOf(row.card.bookId);
    if (!files.has(shamelaId)) files.set(shamelaId, await readBookFile(bookPathOf(shamelaId)));
    const file = files.get(shamelaId);
    const block = file.blocks.find((candidate) => candidate.id === row.card.startBlockId);
    const page = block ? file.pages.get(block.pageIndex) : null;
    pageLabels.set(row.card.id, `${file.book.title ?? shamelaId}${page ? `, vol. ${page.volume ?? '–'} p. ${page.printPage ?? '–'}` : ''}`);
  }

  // The runs that made the results: every request, a case run twice included.
  const runsPath = join(outDir, 'runs.ndjson');
  const runs = existsSync(runsPath) ? readFileSync(runsPath, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [];
  const runSeconds = sum(runs.map((run) => run.seconds ?? 0));
  // A run still going has written its cases and not yet its line, so the
  // requests on the result files are counted too and the larger number shown.
  const sent = readdirSync(outDir)
    .filter((name) => /^(cmp|par)-.*\.json$/.test(name) && !name.endsWith('.raw.json'))
    .flatMap((name) => { try { return readJson(join(outDir, name)).result.requests ?? []; } catch { return []; } });
  const onFiles = sent.length;
  // Everything the comparison asked of the model under test, the block-by-block sample included.
  const allCost = testProvider === 'anthropic' ? sum(sent.map((request) => request.costUsd ?? 0)) : testCost(sumUsage(sent));
  const spend = testProvider === 'anthropic' ? openLedger(outDir).totals() : null;
  const logged = sum(runs.map((run) => run.byProvider?.[testProvider] ?? 0));
  const runRequests = Math.max(onFiles, logged);
  // A case run twice keeps only its last result: its earlier requests are in
  // the runs' log and in no file, so they are in the count and not the cost.
  const unpriced = Math.max(0, logged - onFiles);

  // Both versions whole: the cards on which the two can be compared at all.
  const both = rows.filter((row) => !row.oldMeasures.failed && !row.freshMeasures.failed);
  const testFailed = rows.filter((row) => row.freshMeasures.failed);
  const testFlagged = rows.filter((row) => !row.freshMeasures.failed && row.freshMeasures.failures.length > 0);
  const oldFailed = rows.filter((row) => row.oldMeasures.failed);
  const oldFlagged = rows.filter((row) => !row.oldMeasures.failed && row.oldMeasures.failures.length > 0);
  const otherModel = rows.filter((row) => row.fresh.fallback || row.fresh.otherModels || (row.fresh.model && row.fresh.model !== testModel)
    || row.paragraphs?.fallback || row.paragraphs?.otherModels);
  const withScripture = both.filter((row) => row.scripture.any);
  const currentHash = rows.find((row) => row.result.card?.glossaryHash)?.result.card.glossaryHash ?? null;
  const olderGlossary = rows.filter((row) => currentHash && row.card.glossaryHash !== currentHash).length;
  const testUsage = Object.fromEntries(['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens'].map((key) => [key, sum(rows.map((row) => row.fresh.usage[key] ?? 0))]));
  const rowsCost = sum(rows.map((row) => row.fresh.costUsd ?? 0));
  const oldCost = sum(rows.map((row) => row.old.costUsd ?? 0));
  const judged = [...notes.values()];
  // Verse and hadith segments over the cards whole in both: «412 (380 with English)».
  const scriptureCount = (key, type) => {
    const all = both.flatMap((row) => row[key].scripture.filter((segment) => segment.type === type));
    return `${all.length} (${all.filter((segment) => segment.english).length} with English)`;
  };
  const tally = (who) => judged.filter((note) => note.prefers === who).length;

  // Passage against paragraphs, on the sample.
  const sampled = rows.filter((row) => row.paragraphs);
  const sampleOwed = rows.filter((row) => row.paragraphCases && !row.paragraphs).length;
  const paragraphTable = sampled.length ? (() => {
    const passage = (pick) => sum(sampled.map((row) => pick(row.fresh, row.freshMeasures)));
    const blocks = (pick) => sum(sampled.map((row) => pick(row.paragraphs, row.paragraphMeasures)));
    const line = (label, a, b) => `<tr><th>${label}</th><td>${a}</td><td>${b}</td></tr>`;
    const glossaryOf = (key) => glossaryTotals(sampled, key).text;
    return `<table><thead><tr><th>${sampled.length} longer cards</th><th>The passage, one request</th><th>Block by block (Translate all)</th></tr></thead><tbody>
      ${line('Requests', passage((v) => v.requests), blocks((v) => v.requests))}
      ${line('Input tokens', passage((v) => v.usage.inputTokens).toLocaleString('en-US'), blocks((v) => v.usage.inputTokens).toLocaleString('en-US'))}
      ${line('Output tokens', passage((v) => v.usage.outputTokens).toLocaleString('en-US'), blocks((v) => v.usage.outputTokens).toLocaleString('en-US'))}
      ${line('Cost at the paid tier', dollars(passage((v) => v.costUsd)), dollars(blocks((v) => v.costUsd)))}
      ${line('Time waiting for the model', `${passage((v) => v.modelSeconds).toFixed(0)} s`, `${blocks((v) => v.modelSeconds).toFixed(0)} s`)}
      ${line('Cards that failed or came back in part', sampled.filter((row) => row.freshMeasures.failed).length, sampled.filter((row) => row.paragraphMeasures.failed).length)}
      ${line('Cards with any flag (coverage, empty prose)', sampled.filter((row) => row.freshMeasures.failures.length).length, sampled.filter((row) => row.paragraphMeasures.failures.length).length)}
      ${line('Glossary terms as the glossary says', glossaryOf('freshMeasures'), glossaryOf('paragraphMeasures'))}
      ${line('Arabic terms kept (rule 5)', keptTotals(sampled, 'freshMeasures'), keptTotals(sampled, 'paragraphMeasures'))}
      ${line('Verse segments', passage((v, m) => m.scripture.filter((s) => s.type === 'quran').length), blocks((v, m) => m.scripture.filter((s) => s.type === 'quran').length))}
      ${line('Ḥadīth segments (with English)', `${passage((v, m) => m.scripture.filter((s) => s.type === 'hadith').length)} (${passage((v, m) => m.scripture.filter((s) => s.type === 'hadith' && s.english).length)})`, `${blocks((v, m) => m.scripture.filter((s) => s.type === 'hadith').length)} (${blocks((v, m) => m.scripture.filter((s) => s.type === 'hadith' && s.english).length)})`)}
      ${line('Arabic words left with no English', passage((v, m) => m.wordsWithoutEnglish), blocks((v, m) => m.wordsWithoutEnglish))}
      ${line('English words of prose', passage((v, m) => m.writtenEnglishWords).toLocaleString('en-US'), blocks((v, m) => m.writtenEnglishWords).toLocaleString('en-US'))}
    </tbody></table>
    <p>Cards whose verse and ḥadīth segments are the same either way: ${sampled.filter((row) => row.paragraphScripture.identical).length} of ${sampled.length}. Median difference in wording between the two ways: ${Math.round(median(sampled.map((row) => row.paragraphDifference)) * 100)}%. Each sampled card below has its block-by-block version under "The same range, block by block".</p>`;
  })() : '<p>Not run yet.</p>';

  const worst = args.includes('--worst') ? Number(valueOf('--worst')) : rows.length;
  const shownRows = rows.slice(0, worst);

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${LABEL} against your cards</title>
<style>
  :root { --ink:#1d1b16; --soft:#6a6458; --line:#ddd6c8; --paper:#fbf9f4; --card:#fff; --bad:#a3271c; --warn:#8a5a00; --ok:#2e6b3a; --tint:#f3efe4; }
  @media (prefers-color-scheme: dark) { :root { --ink:#ece7da; --soft:#a49d8d; --line:#3a362d; --paper:#17150f; --card:#1f1c15; --bad:#ff8f84; --warn:#e3b35c; --ok:#8fd09c; --tint:#27231a; } }
  * { box-sizing: border-box; }
  body { margin:0; padding:1.5rem; background:var(--paper); color:var(--ink); font:15px/1.55 system-ui, "Segoe UI", sans-serif; }
  main { max-width:1500px; margin:0 auto; }
  h1 { font-size:1.6rem; margin:0 0 .3rem; } h2 { font-size:1.15rem; margin:2rem 0 .5rem; } h3 { font-size:1rem; margin:0; } h4 { font-size:.78rem; text-transform:uppercase; letter-spacing:.04em; color:var(--soft); margin:0 0 .4rem; }
  p { margin:.4rem 0; } .lead { color:var(--soft); max-width:75ch; }
  table { border-collapse:collapse; margin:.6rem 0; } th, td { text-align:left; padding:.3rem .9rem .3rem 0; border-bottom:1px solid var(--line); vertical-align:top; } thead th { font-size:.78rem; text-transform:uppercase; letter-spacing:.04em; color:var(--soft); } tbody th { font-weight:500; } th.span { color:var(--soft); font-size:.8rem; padding-top:.8rem; } td { font-variant-numeric:tabular-nums; }
  article { background:var(--card); border:1px solid var(--line); border-radius:8px; padding:1rem 1.1rem; margin:1rem 0; }
  .id { color:var(--soft); font-weight:400; font-size:.8rem; font-family:ui-monospace, Consolas, monospace; }
  .facts, .measure { color:var(--soft); font-size:.85rem; }
  .cols { display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:1.1rem; margin-top:.7rem; }
  @media (max-width: 900px) { .cols { grid-template-columns:1fr; } }
  .arabic { font:1.2rem/2 "Amiri", "Scheherazade New", "Traditional Arabic", serif; white-space:pre-wrap; }
  .seg { margin:0 0 .7rem; } .seg.quran, .seg.hadith { background:var(--tint); border-radius:6px; padding:.35rem .6rem; }
  .tag { font-size:.72rem; text-transform:uppercase; letter-spacing:.04em; color:var(--soft); }
  .note { font-size:.82rem; color:var(--soft); font-style:italic; } .none { color:var(--warn); font-size:.88rem; }
  .chip { display:inline-block; font-size:.78rem; border:1px solid currentColor; border-radius:999px; padding:.05rem .6rem; margin:.15rem .2rem .15rem 0; }
  .chip.bad { color:var(--bad); } .chip.warn { color:var(--warn); } .chip.ok { color:var(--ok); }
  .judge { border-left:3px solid var(--soft); padding:.4rem .8rem; margin:.8rem 0 .2rem; background:var(--tint); font-size:.92rem; }
  details { margin-top:.7rem; } summary { cursor:pointer; color:var(--soft); font-size:.88rem; }
  ul { margin:.3rem 0; padding-left:1.2rem; } li { margin:.2rem 0; }
</style></head><body><main>
<h1>${LABEL} against your cards</h1>
<p class="lead">${rows.length} of your translation cards, each translated again by ${escapeHtml(testModel)}: the same range, the card's own profile as it stands today, today's glossary, through the reader. Written ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC from ${escapeHtml(basename(data.backup))}. Your cards were not changed.</p>

<h2>Summary</h2>
<table><thead><tr><th></th><th>Your cards</th><th>${LABEL}</th></tr></thead><tbody>
  <tr><th>Cards</th><td>${rows.length}</td><td>${rows.length}${notRun ? ` (${notRun} more not run yet)` : ''}</td></tr>
  <tr><th>Failed or came back in part</th><td>${oldFailed.length} (${percent(oldFailed.length, rows.length)})</td><td>${testFailed.length} (${percent(testFailed.length, rows.length)})</td></tr>
  <tr><th>Whole, but flagged (the app's own "incomplete" test: under ${Math.round(coverage.MIN_COVERAGE * 100)}% of the Arabic returned, or its closing words not found; prose with no English; English for a selection with no Arabic)</th><td>${oldFlagged.length}</td><td>${testFlagged.length}</td></tr>
  <tr><th colspan="3" class="span">From here down: the ${both.length} cards that are whole in both versions</th></tr>
  <tr><th>Commentary with no English though the other version has it: words (cards)</th><td>${droppedTotals(both, 'old')}</td><td>${droppedTotals(both, 'fresh')}</td></tr>
  <tr><th>Commentary under a scripture segment's published English, which may not cover it: words</th><td>${sum(both.map((row) => row.dropped.old.underPublished))}</td><td>${sum(both.map((row) => row.dropped.fresh.underPublished))}</td></tr>
  <tr><th>Words of commentary compared (glossary terms and scripture left out)</th><td>${sum(both.map((row) => row.prose.oldWords)).toLocaleString('en-US')}</td><td>${sum(both.map((row) => row.prose.freshWords)).toLocaleString('en-US')}, median difference in wording ${Math.round(median(both.map((row) => row.prose.difference)) * 100)}%</td></tr>
  <tr><th colspan="3" class="span">Reported apart: your cards predate today's glossary and ḥadīth imports, so these differ for that reason too</th></tr>
  <tr><th>Glossary terms rendered as the glossary says</th><td>${glossaryTotals(both, 'oldMeasures').text}</td><td>${glossaryTotals(both, 'freshMeasures').text}</td></tr>
  <tr><th>Arabic terms kept in the English (rule 5)</th><td>${keptTotals(both, 'oldMeasures')}</td><td>${keptTotals(both, 'freshMeasures')}</td></tr>
  <tr><th>Verse segments (rule 1: marked, never translated by the model)</th><td>${scriptureCount('oldMeasures', 'quran')}</td><td>${scriptureCount('freshMeasures', 'quran')}</td></tr>
  <tr><th>Ḥadīth segments (rule 2: the same)</th><td>${scriptureCount('oldMeasures', 'hadith')}</td><td>${scriptureCount('freshMeasures', 'hadith')}</td></tr>
  <tr><th>Arabic words left with no English</th><td>${percent(sum(both.map((row) => row.oldMeasures.wordsWithoutEnglish)), sum(both.map((row) => row.oldMeasures.sourceWords)))}</td><td>${percent(sum(both.map((row) => row.freshMeasures.wordsWithoutEnglish)), sum(both.map((row) => row.freshMeasures.sourceWords)))}</td></tr>
  <tr><th>English words per Arabic word in the prose (median)</th><td>${median(both.map((row) => row.oldMeasures.englishPerArabic).filter((value) => value !== null)).toFixed(2)}</td><td>${median(both.map((row) => row.freshMeasures.englishPerArabic).filter((value) => value !== null)).toFixed(2)}</td></tr>
  <tr><th colspan="3" class="span">All ${rows.length} cards</th></tr>
  <tr><th>Cost</th><td>${dollars(oldCost)} recorded on the cards</td><td>${testProvider === 'anthropic' ? dollars(rowsCost) : `$0 on the free tier; ${dollars(rowsCost)} at the paid tier`}</td></tr>
  <tr><th>Tokens</th><td>n/a</td><td>${(totalTokens(testUsage) - testUsage.outputTokens).toLocaleString('en-US')} in (${testUsage.cacheReadTokens.toLocaleString('en-US')} from the cache), ${testUsage.outputTokens.toLocaleString('en-US')} out</td></tr>
  <tr><th>Time waiting for the model, per card (median)</th><td>not recorded on a card</td><td>${median(rows.map((row) => row.fresh.modelSeconds)).toFixed(1)} s</td></tr>
</tbody></table>
<ul>
  <li><strong>Verses and ḥadīth.</strong> ${withScripture.length} of the ${both.length} cards whole in both have a verse or ḥadīth segment in either version. In ${withScripture.filter((row) => row.scripture.identical).length} of them the two versions have the same ones with the same English; in ${withScripture.filter((row) => !row.scripture.identical).length} they differ (a verse or ḥadīth one model marked and the other translated as prose, or a ḥadīth only one of them resolved). The English of these segments comes from quran.com and your imported collections, so a difference is about what each model recognised, and about what was imported when your card was made: a ḥadīth segment on an older card mostly carries no English (its note says none was retrieved then), where today's run finds it in the imported collections. The rows "Ḥadīth segments" and "Arabic words left with no English" above therefore compare two dates' lookups as much as two models.</li>
  <li><strong>The runs.</strong> ${runs.length} finished run(s), ${runRequests} ${LABEL} requests in all (the block-by-block sample, retries and cases run twice included), ${Math.round(runSeconds / 60)} minutes of running. All of it together is ${dollars(allCost)}${testProvider === 'anthropic' ? '' : ' at the paid tier\'s price, and $0 on your free key'}${unpriced ? ` (${unpriced} request(s) of cases that were run again are in the count and not in that figure)` : ''}. ${otherModel.length ? `${otherModel.length} card(s) were answered, as a passage or in one of their blocks, by another model because ${LABEL} was busy; the passages are marked, and their requests are not in the cost.` : `Every passage was answered by ${LABEL} itself.`}</li>
  <li><strong>The judge.</strong> ${judged.length ? `${judged.length} of the cards that differ most were put to ${escapeHtml(judged[0].model)} (${dollars(sum(judged.map((note) => note.costUsd ?? 0)))}). It preferred your card on ${tally('old')}, ${LABEL} on ${tally('fresh')}, neither on ${tally('neither')}${judged.length - tally('old') - tally('fresh') - tally('neither') ? `, and gave no clear answer on ${judged.length - tally('old') - tally('fresh') - tally('neither')}` : ''}. These are one model's opinions on the cards chosen for differing most, not a rate for all cards, and the judge is ${testProvider === 'anthropic' ? 'a Sonnet, as the model that wrote your cards is' : 'of the same family as the model that wrote your cards'}, which may lean it towards them.` : 'Not run yet.'}</li>
  <li><strong>Left out.</strong> ${skipped.length} card(s) whose book's export is not in local-data/: ${escapeHtml([...new Set(skipped.map((card) => card.bookId))].map((bookId) => `${bookId} (${skipped.filter((card) => card.bookId === bookId).length})`).join(', ') || 'none')}. ${notRun ? `${notRun} of the ${inScope} in scope have no ${LABEL} result yet.` : ''}</li>
  <li><strong>The glossary.</strong> ${olderGlossary} of your ${rows.length} cards were made under an earlier state of the glossary than today's (their glossary hash differs; ${new Set(rows.map((row) => row.card.glossaryHash)).size} states in all), so a term your card "misses" may not have been in the glossary, or not with that rendering, when it was made. ${LABEL} was given today's.</li>
</ul>

<h2>The passage at once, or block by block</h2>
${paragraphTable}${sampleOwed ? `<p>${sampleOwed} sampled card(s) are not fully run yet.</p>` : ''}

<h2>What these numbers are, and are not</h2>
<ul>
  <li><strong>Wording differs N%</strong> is the share of words the two versions' prose does not have in common (1 − Dice overlap, diacritics and case aside). It orders the page and chose the cards for the judge. ${both.length ? `On the ${both.length} cards whole in both it runs from ${Math.round(Math.min(...both.map((row) => row.difference)) * 100)}% to ${Math.round(Math.max(...both.map((row) => row.difference)) * 100)}%, median ${Math.round(median(both.map((row) => row.difference)) * 100)}%: two translations of one passage never share all their words.` : ''} It says where to look, not which is right. Arabic words kept in the English are counted as words of it, here and in "English words".</li>
  <li><strong>Glossary.</strong> A term is looked for as whole words in the Arabic of each segment the model wrote, with the article or a particle before it; plurals and suffixed forms are not looked for, and a word inside a longer glossary entry (صلاة inside عليه الصلاة والسلام) is counted with that entry only. The rendering is then looked for, as whole words, in that segment's English. What the count cannot tell is sense: a word that means something else where it stands (حسن as "good", not the grading; ملك the king, not the angel) is found all the same and counts as missed, for both models alike.</li>
  <li><strong>Sentences</strong> are counted by full stops, question marks and line breaks in the prose segments (a few abbreviations such as "b." and "vol." aside). It is a rough check for a dropped sentence, flagged only when the English has well under the Arabic's count.</li>
  <li><strong>Not measured:</strong> whether a sentence means what the Arabic means. No count here can tell; read the cards, starting from the top and from the judge's notes.</li>
  ${testProvider === 'anthropic' ? '' : `<li>${LABEL}'s dollar figures are notional: the tokens used, at the paid tier's price as Google's pricing page gave it on ${GEMINI_NOTIONAL.read} ($${GEMINI_NOTIONAL.inputPerMillion.toFixed(2)} per million input tokens, $${GEMINI_NOTIONAL.outputPerMillion.toFixed(2)} per million output tokens). On your free key these requests cost nothing.</li>`}
</ul>

<h2>The cards, worst difference first</h2>
${shownRows.map((row, index) => rowHtml(row, index, notes.get(row.card.id), pageLabels.get(row.card.id))).join('\n')}
</main></body></html>`;

  const reportPath = join(outDir, 'report.html');
  writeFileSync(reportPath, redact(html));
  if (shownRows.length < rows.length) {
    // Seen with their models named, so they cannot be in the blind page.
    const before = existsSync(shownPath) ? readJson(shownPath) : [];
    writeFileSync(shownPath, JSON.stringify([...new Set([...before, ...shownRows.map((row) => row.card.id)])], null, 2));
  }
  const measuresPath = join(outDir, 'measures.json');
  writeFileSync(measuresPath, redact(JSON.stringify(rows.map((row) => ({
    cardId: row.card.id, oldModel: row.card.model, difference: row.difference, prose: row.prose, dropped: { yourCard: row.dropped.old, underTest: row.dropped.fresh }, scripture: row.scripture, lengthNotes: row.lengthNotes,
    yourCard: { ...row.oldMeasures, writtenTokens: undefined, scripture: undefined },
    underTest: { ...row.freshMeasures, writtenTokens: undefined, scripture: undefined, requests: row.fresh.requests, usage: row.fresh.usage, modelSeconds: row.fresh.modelSeconds, costUsd: row.fresh.costUsd },
    blockByBlock: row.paragraphMeasures ? { ...row.paragraphMeasures, writtenTokens: undefined, scripture: undefined, requests: row.paragraphs.requests, usage: row.paragraphs.usage, modelSeconds: row.paragraphs.modelSeconds } : undefined,
  })), null, 2)));
  assertNoKeyIn(outDir, keys);
  for (const value of Object.values(keys.values)) {
    if (readFileSync(reportPath, 'utf8').includes(value)) throw new Error(`an API key is in ${reportPath}. Delete that file; this is a harness bug.`);
  }

  console.log(`${rows.length} cards compared${notRun ? `, ${notRun} not run yet` : ''}, ${skipped.length} skipped (book not here).`);
  console.log(`  ${LABEL} failed or partial: ${testFailed.length}; flagged: ${testFlagged.length}. Your cards failed: ${oldFailed.length}; flagged: ${oldFlagged.length}.`);
  console.log(`  Glossary: your cards ${glossaryTotals(both, 'oldMeasures').text}; ${LABEL} ${glossaryTotals(both, 'freshMeasures').text}.`);
  console.log(`  Block by block: ${sampled.length} sampled card(s) complete${sampleOwed ? `, ${sampleOwed} owed` : ''}. Judge notes: ${judged.length}.`);
  console.log(`  Commentary with no English though the other version has it, words (cards): your cards ${droppedTotals(both, 'old')}; ${LABEL} ${droppedTotals(both, 'fresh')}.`);
  console.log(`  ${LABEL}: ${runRequests} requests over ${runs.length} finished run(s), ${dollars(allCost)}; the ${rows.length} passage cards ${dollars(rowsCost)}, ${median(rows.map((row) => row.fresh.modelSeconds)).toFixed(1)} s each (median). The same cards cost ${dollars(oldCost)} when you made them.`);
  if (spend) console.log(`  Ledger: ${dollars(spend.usd)} of ${dollars(COMPARISON_CAP_USD)} counted${spend.unsettled ? `, ${spend.unsettled} request(s) at their worst case (${dollars(spend.unsettledUsd)})` : ''}.`);
  for (const row of rows.slice(0, args.includes('--worst') ? worst : 0)) {
    console.log(`  worst: ${row.card.id} (${pageLabels.get(row.card.id)}; ${row.card.model}, ${row.oldMeasures.sourceWords} words): ${row.freshMeasures.failures.join('; ') || 'whole'}; ${row.dropped.fresh.lostWords} words with no English; commentary differs ${Math.round(row.prose.difference * 100)}%`);
  }
  if (judged.length) console.log(`  Judge: ${judged.length} calls, ${dollars(sum(judged.map((note) => note.costUsd ?? 0)))}.`);
  console.log(`Report: ${reportPath}`);
  if (shownRows.length === rows.length && !existsSync(join(outDir, 'blind-answers.json'))) console.log('  It names the models on every card: do the blind page before opening it.');
}

// ---------------------------------------------------------- the blind page

/** Serve the pairs from the owner's Sonnet 5.5 cards until Ctrl+C (repro-blind.mjs). */
async function runBlind() {
  const count = Number(valueOf('--count') ?? 15);
  const { rows } = measureAll();
  const seen = new Set(existsSync(shownPath) ? readJson(shownPath) : []);
  const candidates = rows.filter((row) => row.card.model === models.CLAUDE_SONNET_5_5 && isJudgeable(row) && !seen.has(row.card.id)).map((row) => row.card.id);
  const drawn = existsSync(join(outDir, 'blind-pairs.json'));
  if (!drawn && candidates.length < count) {
    console.log(`Only ${candidates.length} cards made with ${models.CLAUDE_SONNET_5_5} can be shown, and ${count} are wanted. Nothing was drawn; run the rest of the cases first.`);
    process.exitCode = 2;
    return;
  }
  const pairs = blindPairs(outDir, candidates, count);
  const byId = new Map(rows.map((row) => [row.card.id, row]));
  const { server: blind, url, path } = await serveBlind({
    folder: outDir, pairs, port: Number(valueOf('--port') ?? 0),
    cardOf: (id) => { const row = byId.get(id); return { arabic: row.card.sourceText, old: levelledText(row.old, true), fresh: levelledText(row.fresh, false) }; },
    names: { old: registry.modelLabel('anthropic', models.CLAUDE_SONNET_5_5), fresh: LABEL },
  });
  console.log(`${pairs.length} pairs at ${url}\nYour answers go to ${path}. Ctrl+C when you are done.`);
  await new Promise((done) => { for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, done); });
  blind.closeAllConnections();
  blind.close();
}

// ------------------------------------------- the app's glossary pass, measured

/**
 * The glossary and rule 5 counts of both versions of every compared card,
 * before and after the app's glossary pass is applied to the stored segments.
 *
 * Nothing is sent anywhere and no stored result is changed: the pass is a
 * pure function, run here on a copy. It is what a card made today has done to
 * it (ui/reader/translationSteps.ts `withGlossaryPass`), so the "after"
 * columns are what the same answers would look like on a card made now, and
 * the owner's column is what the pass would do to answers like his cards'.
 */
function measureGlossaryPass() {
  const { rows, notRun, skipped } = measureAll();
  if (rows.length === 0) {
    console.log(`No results in ${outDir} yet.`);
    process.exitCode = 2;
    return;
  }
  const passed = (version) => {
    const result = glossaryPass.applyGlossary(version.segments, backup.glossary ?? []);
    return { version: { ...version, segments: result.segments }, added: result.added, flags: result.flags };
  };
  const cards = rows.map((row) => {
    const old = passed(row.old);
    const fresh = passed(row.fresh);
    return {
      row,
      whole: !row.oldMeasures.failed && !row.freshMeasures.failed,
      old: { before: row.oldMeasures, after: measure(old.version, row.card.sourceText), added: old.added, flags: old.flags, segments: old.version.segments },
      fresh: { before: row.freshMeasures, after: measure(fresh.version, row.card.sourceText), added: fresh.added, flags: fresh.flags, segments: fresh.version.segments },
    };
  });

  const totals = (list, who, when) => {
    const pick = (read) => sum(list.map((entry) => read(entry[who][when])));
    return {
      found: pick((m) => m.glossary.found),
      asGlossary: pick((m) => m.glossary.exact + m.glossary.close),
      exactly: pick((m) => m.glossary.exact),
      kept: pick((m) => m.arabicKept.terms),
      glossed: pick((m) => m.arabicKept.glossed),
      aside: pick((m) => m.arabicKept.aside),
      bare: pick((m) => m.arabicKept.bare),
    };
  };
  // Whether a gloss was added after Arabic script, which the rule 5 count
  // sees, or after a transliteration, which it does not.
  const afterArabic = (entry, who, gloss) => /\p{Script=Arabic}/u.test(entry[who].segments[gloss.segment].english.slice(Math.max(0, gloss.at - 3), gloss.at));
  const did = (list, who) => ({
    glossesAdded: sum(list.map((entry) => entry[who].added.length)),
    afterArabic: sum(list.map((entry) => entry[who].added.filter((gloss) => afterArabic(entry, who, gloss)).length)),
    cardsWithGloss: list.filter((entry) => entry[who].added.length > 0).length,
    flags: sum(list.map((entry) => entry[who].flags.length)),
    cardsWithFlag: list.filter((entry) => entry[who].flags.length > 0).length,
  });
  const tally = (list, who, what) => {
    const counts = new Map();
    for (const entry of list) for (const item of entry[who][what]) counts.set(item.arabic, (counts.get(item.arabic) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]).map(([arabic, count]) => ({ arabic, count }));
  };

  const whole = cards.filter((entry) => entry.whole);
  const summary = {};
  for (const [name, list] of [['all', cards], ['wholeInBoth', whole]]) {
    summary[name] = { cards: list.length };
    for (const [who, label] of [['old', 'yourCards'], ['fresh', 'gemini']]) {
      summary[name][label] = { before: totals(list, who, 'before'), after: totals(list, who, 'after'), pass: did(list, who) };
    }
  }

  const line = (label, values) => console.log(`  ${label.padEnd(40)}${values.map((value) => String(value).padStart(9)).join('')}`);
  for (const [name, title] of [['wholeInBoth', `the ${whole.length} cards whole in both versions (the report's rows)`], ['all', `all ${cards.length} cards`]]) {
    const yours = summary[name].yourCards;
    const gemini = summary[name].gemini;
    console.log(`\nGlossary pass, ${title}:`);
    line('', ['yours', 'after', 'Gemini', 'after']);
    const row = (label, read) => line(label, [read(yours.before), read(yours.after), read(gemini.before), read(gemini.after)]);
    row('glossary terms found', (t) => t.found);
    row('  rendered as the glossary says', (t) => t.asGlossary);
    row('  exactly as written', (t) => t.exactly);
    row('Arabic terms kept in the English', (t) => t.kept);
    row('  followed by a gloss', (t) => t.glossed);
    row('  in parentheses after the English', (t) => t.aside);
    row('  with neither', (t) => t.bare);
    line('glosses the pass added', ['', yours.pass.glossesAdded, '', gemini.pass.glossesAdded]);
    line('  after Arabic script', ['', yours.pass.afterArabic, '', gemini.pass.afterArabic]);
    line('  cards given one', ['', yours.pass.cardsWithGloss, '', gemini.pass.cardsWithGloss]);
    line('flags the pass raised', ['', yours.pass.flags, '', gemini.pass.flags]);
    line('  cards with one', ['', yours.pass.cardsWithFlag, '', gemini.pass.cardsWithFlag]);
  }

  const context = (entry, who, gloss) => {
    const english = entry[who].segments[gloss.segment].english;
    return english.slice(Math.max(0, gloss.at - 40), gloss.at + gloss.text.length + 20);
  };
  const path = join(dataDir, 'results', 'comparison-glossary.json');
  const keys = loadKeys(process.env.REPRO_KEYS || data.keys);
  writeFileSync(path, redactor(keys)(JSON.stringify({
    note: 'Written by `npm run repro:compare -- glossary`: the glossary and rule 5 counts of the comparison before and after translation/glossaryPass.ts is applied to the stored cards. No provider was called and no stored result was changed.',
    backup: basename(data.backup),
    notRun,
    skipped: skipped.length,
    summary,
    glossesByTerm: { yourCards: tally(cards, 'old', 'added'), gemini: tally(cards, 'fresh', 'added') },
    flagsByTerm: { yourCards: tally(cards, 'old', 'flags'), gemini: tally(cards, 'fresh', 'flags') },
    cards: cards.map((entry) => ({
      cardId: entry.row.card.id,
      wholeInBoth: entry.whole,
      yourCard: { added: entry.old.added.map((gloss) => ({ ...gloss, where: context(entry, 'old', gloss) })), flags: entry.old.flags },
      gemini: { added: entry.fresh.added.map((gloss) => ({ ...gloss, where: context(entry, 'fresh', gloss) })), flags: entry.fresh.flags },
    })),
  }, null, 2)));
  for (const value of Object.values(keys.values)) {
    if (readFileSync(path, 'utf8').includes(value)) throw new Error(`an API key is in ${path}. Delete that file; this is a harness bug.`);
  }
  console.log(`\nWritten: ${path}`);
}

// ----------------------------------------------------------------- the run

// Last in the file: the functions above read constants declared between them.
try {
  if (command === 'cases') await writeCases();
  else if (command === 'judge') await runJudge();
  else if (command === 'blind') await runBlind();
  else if (command === 'glossary') measureGlossaryPass();
  else if (command === 'verses') process.exitCode = await checkVerses({ server, dataDir, data, outDir });
  else await writeReport();
} finally {
  await server.close();
}
