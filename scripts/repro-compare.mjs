// Gemini Flash-Lite against the owner's existing translation cards: the cases,
// the measurements, the judge's notes and the page that shows them.
//
//   npm run repro:compare -- cases     write the two cases files from the work
//                                      backup, and say what they will cost
//   npm run repro:compare -- judge     ask Claude about the cards that differ
//                                      most (--limit <n>, default 20; --dry
//                                      to see which cards, and send nothing)
//   npm run repro:compare              measure what has been run so far and
//                                      write local-data/results/comparison.html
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
//   1. `cases` writes local-data/comparison-cases.json (one case per card:
//      the passage, as one request) and comparison-paragraph-cases.json (a
//      sample of longer cards, one case per block of the range, which is what
//      the reader's Translate all sends). It prints how many requests each
//      file is, and which cards are left out because their book is not here.
//   2. repro.mjs runs them into one folder, over as many runs as the provider's
//      rate limit takes:
//        npm run repro -- --reuse --cases comparison-cases.json --out comparison --resume --cap 250 --pace 6
//        npm run repro -- --reuse --cases comparison-paragraph-cases.json --out comparison --resume --cap 250 --pace 6
//   3. `judge`, then the report. Both read results/comparison/ and can be run
//      at any point: the report covers the cards that have a result so far.
//
// What is measured, per card and for both versions (see `measure`):
//   failures        an error card, an answer that came back in part, a prose
//                   segment with no English, and the app's own coverage
//                   measure (translation/coverage.ts) below its threshold
//   glossary        each glossary term found in a segment the model wrote,
//                   and whether that segment's English renders it as the
//                   glossary says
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
// Claude Sonnet 5.5 which better preserves the meaning. Its answer is shown as
// an opinion beside the texts. It is never turned into a score: one model's
// preference between two others is a reason to read a card, not a measurement.
//
// The rules of local-data/ are repro-lib.mjs': nothing here is committed, the
// keys are read only by Node, and every line written is redacted and read
// back. The judge is the one place in the harness that calls a provider from
// Node, with the official SDK and the Anthropic key from keys.json; the owner
// allowed that for this step (2026-11-27). The work backup is only ever read.

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import {
  assertDataIgnored, assertNoKeyIn, listData, loadKeys, readBackup, readBookFile, redactor,
  sharedFolder, startVite,
} from './repro-lib.mjs';

const args = process.argv.slice(2);
const command = args[0] && !args[0].startsWith('--') ? args[0] : 'report';
const valueOf = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
if (!['cases', 'judge', 'report'].includes(command)) {
  console.log(`Unknown command '${command}'. Use cases, judge or nothing (the report).`);
  process.exit(2);
}

/** The folder repro.mjs is given with --out, under local-data/results/. */
const OUT = 'comparison';
/** How many of the longer cards are also translated block by block. */
const SAMPLE_SIZE = 10;
/** A card counts as "longer" from this many Arabic words. */
const SAMPLE_MIN_WORDS = 300;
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
const passageCasesPath = join(dataDir, 'comparison-cases.json');
const paragraphCasesPath = join(dataDir, 'comparison-paragraph-cases.json');

// The app's own modules, as repro.mjs loads them: Arabic folding, the coverage
// measure and the model table are the app's, never a second copy here.
const server = await startVite({ listen: false });
const arabic = await server.ssrLoadModule('/src/lib/arabic.ts');
const coverage = await server.ssrLoadModule('/src/translation/coverage.ts');
const models = await server.ssrLoadModule('/src/translation/models.ts');

const shamelaIdOf = (bookId) => Number(/(\d+)$/.exec(bookId)?.[1] ?? NaN);
const bookPathOf = (shamelaId) => data.books.find((path) => basename(path).startsWith(`${shamelaId} `)) ?? null;
const arabicWords = (text) => arabic.letterFold(text ?? '').split(' ').filter(Boolean);
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

// ------------------------------------------------------------- the cases

async function writeCases() {
  const model = models.GEMINI_3_5_FLASH_LITE;
  const here = [];
  const skipped = [];
  for (const card of backup.cards) {
    if (card.kind && card.kind !== 'translation') continue;
    (bookPathOf(shamelaIdOf(card.bookId)) ? here : skipped).push(card);
  }

  const passageCases = here.map((card) => ({
    id: `cmp-${card.id}`,
    kind: 'translate',
    book: shamelaIdOf(card.bookId),
    card: card.id,
    provider: 'gemini',
    model,
    why: `The range of the card made ${new Date(card.createdAt).toISOString().slice(0, 10)} with ${card.model}, again with ${model}.`,
  }));

  // The sample: longer cards that came back whole, spread evenly over their
  // lengths rather than the ten longest, which are all of one kind.
  const files = new Map();
  const longer = here
    .filter((card) => card.status === 'complete' && card.startBlockId !== card.endBlockId && arabicWords(card.sourceText).length >= SAMPLE_MIN_WORDS)
    .sort((a, b) => arabicWords(b.sourceText).length - arabicWords(a.sourceText).length || a.id.localeCompare(b.id));
  const step = Math.max(1, Math.floor(longer.length / SAMPLE_SIZE));
  const sample = longer.filter((card, index) => index % step === 0).slice(0, SAMPLE_SIZE);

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
      provider: 'gemini',
      model,
      of: card.id,
      part: index + 1,
      parts: parts.length,
      why: `Block ${index + 1} of ${parts.length} of that card's range, as its own request.`,
    }));
  }

  const note = 'Written by `npm run repro:compare -- cases` from the work backup. Run with scripts/repro.mjs --cases <this file> --out comparison --resume.';
  writeFileSync(passageCasesPath, JSON.stringify({ note, skipped: skipped.map((card) => ({ id: card.id, bookId: card.bookId })), cases: passageCases }, null, 2));
  writeFileSync(paragraphCasesPath, JSON.stringify({ note, sample: sample.map((card) => card.id), cases: paragraphCases }, null, 2));

  console.log(`${backup.cards.length} cards in ${basename(data.backup)}.`);
  console.log(`  ${passageCases.length} have their book here: ${passageCases.length} cases, one request each (more if the app retries or splits a passage)`);
  const byBook = new Map();
  for (const card of skipped) byBook.set(card.bookId, (byBook.get(card.bookId) ?? 0) + 1);
  console.log(`  ${skipped.length} skipped, their book's export is not in local-data/: ${[...byBook].map(([book, count]) => `${book} (${count})`).join(', ') || 'none'}`);
  console.log(`  -> ${basename(passageCasesPath)}`);
  console.log(`Paragraph by paragraph: ${sample.length} cards of ${SAMPLE_MIN_WORDS}+ words (of ${longer.length} such), ${paragraphCases.length} blocks, so ${paragraphCases.length} more requests`);
  for (const card of sample) {
    console.log(`  ${card.id}  ${arabicWords(card.sourceText).length} words, ${paragraphCases.filter((entry) => entry.of === card.id).length} blocks`);
  }
  console.log(`  -> ${basename(paragraphCasesPath)}`);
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

function geminiCost(usage) {
  return ((usage?.inputTokens ?? 0) * GEMINI_NOTIONAL.inputPerMillion + (usage?.outputTokens ?? 0) * GEMINI_NOTIONAL.outputPerMillion) / 1e6;
}

const sumUsage = (requests) => requests.reduce((sum, request) => ({
  inputTokens: sum.inputTokens + (request.usage?.inputTokens ?? 0),
  outputTokens: sum.outputTokens + (request.usage?.outputTokens ?? 0),
}), { inputTokens: 0, outputTokens: 0 });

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
  const timing = { requests: requests.length, usage, modelSeconds: requests.reduce((sum, request) => sum + (request.ms ?? 0), 0) / 1000, costUsd: geminiCost(usage) };
  if (!result.card) {
    return { model: result.profile?.model ?? null, providerId: 'gemini', status: 'error', error: result.notice ?? 'no card was made', errorKind: null, partial: null, fallback: null, segments: [], ...timing };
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
    providerId: 'gemini',
    status: failed.length ? 'error' : 'complete',
    error: failed.length ? `${failed.length} of ${parts.length} blocks failed or came back in part: ${failed.map((part) => part.error ?? part.partial).filter(Boolean).join(' | ').slice(0, 300)}` : null,
    errorKind: null,
    partial: null,
    fallback: parts.map((part) => part.fallback).filter(Boolean).join(' ') || null,
    segments: parts.flatMap((part) => part.segments),
    requests: parts.reduce((sum, part) => sum + part.requests, 0),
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

/** Latin text for comparing: lower case, no macrons or dots, no ʿ ʾ or apostrophes. */
const foldLatin = (text) => (text ?? '').normalize('NFD').replace(/\p{M}/gu, '').replace(/[ʿʾʼ'’‘`]/g, '').toLowerCase();
const englishTokens = (text) => foldLatin(text).match(/[\p{L}\p{N}]+/gu) ?? [];
/**
 * Runs of Arabic script inside English text, each with how it is presented:
 * 'glossed' is rule 5's own form, the Arabic and then its English in
 * parentheses, «عبادة (worship)»; 'aside' is the other way round, the Arabic
 * as the parenthesis after an English word, «worship (عبادة)»; 'bare' has
 * neither.
 */
function arabicRuns(english) {
  const runs = [];
  const pattern = /[\p{Script=Arabic}\p{M}]+(?:\s+[\p{Script=Arabic}\p{M}]+)*/gu;
  for (const match of english.matchAll(pattern)) {
    const term = arabic.letterFold(match[0]);
    if (!term) continue;
    const end = match.index + match[0].length;
    const glossed = /^\s*\(/.test(english.slice(end, end + 3));
    const aside = /\(\s*$/.test(english.slice(Math.max(0, match.index - 3), match.index));
    runs.push({ term, form: glossed ? 'glossed' : aside ? 'aside' : 'bare' });
  }
  return runs;
}

/** The better of two forms a term was given in one card: a gloss anywhere counts. */
const FORM_ORDER = ['bare', 'aside', 'glossed'];
const betterForm = (a, b) => (FORM_ORDER.indexOf(a) >= FORM_ORDER.indexOf(b) ? a : b);

/** What may stand before a word in the text and still leave it the glossary's word. */
const PROCLITICS = ['', 'و', 'ف', 'ب', 'ل', 'ك', 'ال', 'وال', 'فال', 'بال', 'كال', 'لل', 'ولل', 'فلل', 'وب', 'ول'];

/**
 * Whether a glossary term stands in a segment's Arabic, as whole words.
 *
 * Whole words on purpose: a substring search finds «بر» in «برهان». The first
 * word may carry a conjunction, a preposition or the article, and the last an
 * accusative alif; a plural or a pronoun suffix is not matched, so this
 * under-counts occurrences and does not invent them.
 */
function termOccurs(tokens, termTokens) {
  if (termTokens.length === 0) return false;
  const [head] = termTokens;
  const bare = head.startsWith('ال') && head.length > 3 ? head.slice(2) : head;
  const heads = new Set([...PROCLITICS.map((prefix) => prefix + head), ...PROCLITICS.map((prefix) => prefix + bare)]);
  const lastIndex = termTokens.length - 1;
  for (let at = 0; at + termTokens.length <= tokens.length; at++) {
    let all = true;
    for (let offset = 0; offset < termTokens.length && all; offset++) {
      const word = tokens[at + offset];
      const stem = offset === lastIndex && word.length > 3 && word.endsWith('ا') ? word.slice(0, -1) : null;
      const matches = (candidate) => (offset === 0 ? heads.has(candidate) : candidate === termTokens[offset] || candidate === `ال${termTokens[offset]}`);
      all = matches(word) || (stem !== null && matches(stem));
    }
    if (all) return true;
  }
  return false;
}

/**
 * How a segment's English renders a glossary entry: 'exact' (the glossary's
 * English, letter for letter but for case), 'close' (its main word without the
 * parenthesis, diacritics aside, or the term kept in Arabic script), or
 * 'missed'. An entry whose English is "(leave in Arabic)" asks for the Arabic.
 */
function renderingOf(entry, english, runs) {
  const keptArabic = runs.some((run) => run.term.includes(arabic.letterFold(entry.arabic)));
  if (/leave in arabic/i.test(entry.english)) return keptArabic ? 'exact' : 'missed';
  if (english.toLowerCase().includes(entry.english.toLowerCase())) return 'exact';
  const head = entry.english.split('(')[0].trim();
  if (head && foldLatin(english).includes(foldLatin(head))) return 'close';
  return keptArabic ? 'close' : 'missed';
}

const glossary = (backup.glossary ?? []).map((entry) => ({ ...entry, tokens: arabicWords(entry.arabic) }));

function countSentences(text, isArabic) {
  const pieces = (text ?? '').split(isArabic ? /[.!?؟]+|\n+/u : /[.!?]+(?=[\s"”’)\]]|$)|\n+/u);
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
    failures.push(`covers ${Math.round(covered.ratio * 100)}% of the Arabic${covered.reachedEnd ? '' : ', and not its closing words'}`);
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
    const tokens = arabicWords(segment.arabic);
    for (const entry of glossary) {
      if (!termOccurs(tokens, entry.tokens)) continue;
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
function compareLength(mine, other, name, otherName) {
  const notes = [];
  if (mine.englishPerArabic !== null && other.englishPerArabic !== null && other.englishPerArabic > 0) {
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

/** Every card in scope with its versions and measures, worst difference first. */
function measureAll() {
  const cards = backup.cards.filter((card) => (!card.kind || card.kind === 'translation'));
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
    row.scripture = compareScripture(row.oldMeasures, row.freshMeasures, 'your card', 'Gemini');
    row.lengthNotes = [
      ...compareLength(row.freshMeasures, row.oldMeasures, 'Gemini', 'your card'),
      ...compareLength(row.oldMeasures, row.freshMeasures, 'your card', 'Gemini'),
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
  // Worst first: a Gemini card that failed, then by how far the wording is
  // from the owner's card.
  rows.sort((a, b) => Number(b.freshMeasures.failed) - Number(a.freshMeasures.failed) || b.difference - a.difference);
  return { rows, skipped, notRun, inScope: cards.length - skipped.length };
}

// --------------------------------------------------------------- the judge

/** A version's English as a reader of the card sees it, with what the app fetched marked. */
function englishForJudge(version) {
  return version.segments.map((segment) => {
    const english = (segment.english ?? '').trim();
    if (isScripture(segment)) {
      const what = segment.type === 'quran' ? `verse ${segment.reference ?? ''}`.trim() : `ḥadīth${segment.reference ? ` ${segment.reference}` : ''}`;
      return english ? `⟦${what}, published translation: ${english}⟧` : `⟦${what}: identified, no published translation found, left in Arabic⟧`;
    }
    return english || '⟦a passage left with no English⟧';
  }).join('\n\n');
}

const JUDGE_SYSTEM = `You compare two English translations of a passage of classical Islamic scholarship in Arabic, made for a study circle that prepares lessons from them. Accuracy of meaning matters most; plain English second.

House conventions, which are not faults: iconic Arabic terms and formulae are kept in Arabic script with a short English gloss in parentheses; the translator never translates a Qurʾānic verse or a ḥadīth. Text inside ⟦ ⟧ was fetched by the application from published translations, not written by the translator, so do not judge its wording. You may say where a translator failed to recognise a verse or a ḥadīth, or left part of the passage without English.

Answer in one short paragraph of at most 90 words. Begin with exactly "Translation 1", "Translation 2" or "Neither", meaning which better preserves the meaning of the Arabic, then say why, pointing at the specific phrase or sentence where they differ in meaning. Do not comment on style where the meaning is the same.`;

async function runJudge() {
  const keys = loadKeys(process.env.REPRO_KEYS || data.keys);
  if (!keys.values.anthropic) {
    console.log(`No usable Anthropic key (${keys.why}). Nothing was sent.`);
    process.exitCode = 2;
    return;
  }
  const redact = redactor(keys);
  const limit = Number(valueOf('--limit') ?? 20);
  if (!Number.isInteger(limit) || limit < 1 || limit > JUDGE_CEILING) {
    console.log(`--limit takes a whole number from 1 to ${JUDGE_CEILING}. Nothing was sent.`);
    process.exitCode = 2;
    return;
  }
  mkdirSync(judgeDir, { recursive: true });
  const { rows, notRun } = measureAll();
  if (notRun) console.log(`Note: ${notRun} card(s) have no Gemini result yet; the cards that differ most are chosen from the ${rows.length} that do.`);

  // Both versions whole, and enough text for "differ" to mean something.
  const candidates = rows
    .filter((row) => !row.oldMeasures.failed && !row.freshMeasures.failed && row.oldMeasures.writtenEnglishWords >= 40 && row.freshMeasures.writtenEnglishWords >= 40)
    .sort((a, b) => b.difference - a.difference)
    .slice(0, limit);
  const done = new Set(readdirSync(judgeDir).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5)));
  const todo = candidates.filter((row) => !done.has(row.card.id));
  const room = JUDGE_CEILING - done.size;
  console.log(`${candidates.length} cards chosen, ${candidates.length - todo.length} already judged, ${Math.min(todo.length, room)} to ask (${done.size} of at most ${JUDGE_CEILING} calls made so far).`);

  if (args.includes('--dry')) {
    for (const row of candidates) {
      console.log(`  ${done.has(row.card.id) ? 'judged ' : 'to ask '} ${row.card.id}  differs ${Math.round(row.difference * 100)}%, ${row.oldMeasures.sourceWords} Arabic words`);
    }
    console.log('--dry: nothing was sent.');
    return;
  }

  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey: keys.values.anthropic });
  const model = models.CLAUDE_SONNET_5_5;
  let spent = 0;
  let asked = 0;
  for (const row of todo.slice(0, Math.max(0, room))) {
    // Which version is shown first is decided by chance, and recorded.
    const order = Math.random() < 0.5 ? ['old', 'fresh'] : ['fresh', 'old'];
    const shown = order.map((which) => englishForJudge(row[which]));
    const prompt = `<arabic>\n${row.card.sourceText}\n</arabic>\n\n<translation_1>\n${shown[0]}\n</translation_1>\n\n<translation_2>\n${shown[1]}\n</translation_2>\n\nWhich translation better preserves the meaning of the Arabic, and why?`;
    let message;
    try {
      // No temperature (this model rejects it), thinking left adaptive, and a
      // limit far above the paragraph asked for, so that the thinking has room
      // (FOUND_ISSUES 113 is what too little room looks like).
      message = await client.messages.create({
        model,
        max_tokens: 16000,
        thinking: { type: 'adaptive' },
        system: JUDGE_SYSTEM,
        messages: [{ role: 'user', content: prompt }],
      });
    } catch (error) {
      if (error instanceof Anthropic.RateLimitError) {
        console.log('Claude answered 429 (rate limit). Stopped; give the same command again later to go on.');
        break;
      }
      if (error instanceof Anthropic.AuthenticationError) {
        console.log('Claude refused the key in keys.json (401). Stopped.');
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

function chips(row) {
  const out = [];
  const add = (kind, text) => out.push(`<span class="chip ${kind}">${escapeHtml(text)}</span>`);
  for (const failure of row.freshMeasures.failures) add('bad', `Gemini: ${failure}`);
  for (const failure of row.oldMeasures.failures) add('warn', `Your card: ${failure}`);
  if (row.fresh.fallback) add('bad', `Not Flash-Lite: ${row.fresh.fallback}`);
  if (row.fresh.model && row.fresh.model !== models.GEMINI_3_5_FLASH_LITE) add('bad', `Answered by ${row.fresh.model}`);
  for (const note of row.scripture.notes) add('warn', note);
  for (const note of row.lengthNotes) add('warn', note);
  if (row.freshMeasures.glossary.missed.length > row.oldMeasures.glossary.missed.length) add('warn', `Gemini misses ${row.freshMeasures.glossary.missed.length} glossary term(s), your card ${row.oldMeasures.glossary.missed.length}`);
  if (row.scripture.any && row.scripture.identical) add('ok', 'verses and ḥadīth identical');
  return out.join(' ');
}

function rowHtml(row, index, note, pageLabel) {
  const { card, old, fresh, oldMeasures, freshMeasures } = row;
  const facts = [
    `${oldMeasures.sourceWords} Arabic words`,
    `wording differs ${Math.round(row.difference * 100)}%`,
    `Gemini ${fresh.requests} request(s), ${fresh.modelSeconds.toFixed(1)} s, ${(fresh.usage.inputTokens + fresh.usage.outputTokens).toLocaleString('en-US')} tokens (${dollars(fresh.costUsd)} at the paid tier)`,
    `your card ${dollars(old.costUsd)}`,
  ];
  const prefers = note ? (note.prefers === 'old' ? 'prefers your card' : note.prefers === 'fresh' ? 'prefers Gemini' : note.prefers === 'neither' ? 'prefers neither' : 'gave no clear preference') : null;
  const labelled = note ? note.text
    .replace(/Translation\s*1/gi, `Translation 1 [${note.shownFirst === 'old' ? 'your card' : 'Gemini'}]`)
    .replace(/Translation\s*2/gi, `Translation 2 [${note.shownFirst === 'old' ? 'Gemini' : 'your card'}]`) : '';
  const paragraphs = row.paragraphs ? `<details><summary>The same range, block by block: ${row.paragraphs.blocks} requests, ${row.paragraphs.modelSeconds.toFixed(1)} s, ${(row.paragraphs.usage.inputTokens + row.paragraphs.usage.outputTokens).toLocaleString('en-US')} tokens; wording differs ${Math.round(row.paragraphDifference * 100)}% from the passage version</summary>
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
    <section><h4>Gemini · ${escapeHtml(fresh.model ?? '')}</h4><div class="english">${segmentsHtml(fresh)}</div></section>
  </div>
  <p class="measure">${escapeHtml(glossaryLine('Your card', oldMeasures))}.<br>${escapeHtml(glossaryLine('Gemini', freshMeasures))}.<br>
    Arabic terms kept in the English (rule 5): your card ${keptLine(oldMeasures)}; Gemini ${keptLine(freshMeasures)}.
    Arabic left with no English: your card ${Math.round(oldMeasures.shareWithoutEnglish * 100)}%, Gemini ${Math.round(freshMeasures.shareWithoutEnglish * 100)}%.
    English words per Arabic word in the prose: your card ${oldMeasures.englishPerArabic?.toFixed(2) ?? 'n/a'}, Gemini ${freshMeasures.englishPerArabic?.toFixed(2) ?? 'n/a'}.
    Sentences (Arabic / English): your card ${oldMeasures.arabicSentences} / ${oldMeasures.englishSentences}, Gemini ${freshMeasures.arabicSentences} / ${freshMeasures.englishSentences}.</p>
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

async function writeReport() {
  const { rows, skipped, notRun, inScope } = measureAll();
  if (rows.length === 0) {
    console.log(`No results in ${outDir} yet. Run \`npm run repro:compare -- cases\`, then repro.mjs with --out ${OUT} (see the top of this file).`);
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
  // Everything the comparison asked of Gemini, the block-by-block sample included.
  const allCost = geminiCost(sumUsage(sent));
  const runRequests = Math.max(onFiles, sum(runs.map((run) => run.byProvider?.gemini ?? 0)));

  // Both versions whole: the cards on which the two can be compared at all.
  const both = rows.filter((row) => !row.oldMeasures.failed && !row.freshMeasures.failed);
  const geminiFailed = rows.filter((row) => row.freshMeasures.failed);
  const geminiFlagged = rows.filter((row) => !row.freshMeasures.failed && row.freshMeasures.failures.length > 0);
  const oldFailed = rows.filter((row) => row.oldMeasures.failed);
  const oldFlagged = rows.filter((row) => !row.oldMeasures.failed && row.oldMeasures.failures.length > 0);
  const notFlashLite = rows.filter((row) => row.fresh.fallback || (row.fresh.model && row.fresh.model !== models.GEMINI_3_5_FLASH_LITE));
  const withScripture = both.filter((row) => row.scripture.any);
  const currentHash = rows.find((row) => row.result.card?.glossaryHash)?.result.card.glossaryHash ?? null;
  const olderGlossary = rows.filter((row) => currentHash && row.card.glossaryHash !== currentHash).length;
  const geminiUsage = { inputTokens: sum(rows.map((row) => row.fresh.usage.inputTokens)), outputTokens: sum(rows.map((row) => row.fresh.usage.outputTokens)) };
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

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Gemini Flash-Lite against your cards</title>
<style>
  :root { --ink:#1d1b16; --soft:#6a6458; --line:#ddd6c8; --paper:#fbf9f4; --card:#fff; --bad:#a3271c; --warn:#8a5a00; --ok:#2e6b3a; --tint:#f3efe4; }
  @media (prefers-color-scheme: dark) { :root { --ink:#ece7da; --soft:#a49d8d; --line:#3a362d; --paper:#17150f; --card:#1f1c15; --bad:#ff8f84; --warn:#e3b35c; --ok:#8fd09c; --tint:#27231a; } }
  * { box-sizing: border-box; }
  body { margin:0; padding:1.5rem; background:var(--paper); color:var(--ink); font:15px/1.55 system-ui, "Segoe UI", sans-serif; }
  main { max-width:1500px; margin:0 auto; }
  h1 { font-size:1.6rem; margin:0 0 .3rem; } h2 { font-size:1.15rem; margin:2rem 0 .5rem; } h3 { font-size:1rem; margin:0; } h4 { font-size:.78rem; text-transform:uppercase; letter-spacing:.04em; color:var(--soft); margin:0 0 .4rem; }
  p { margin:.4rem 0; } .lead { color:var(--soft); max-width:75ch; }
  table { border-collapse:collapse; margin:.6rem 0; } th, td { text-align:left; padding:.3rem .9rem .3rem 0; border-bottom:1px solid var(--line); vertical-align:top; } thead th { font-size:.78rem; text-transform:uppercase; letter-spacing:.04em; color:var(--soft); } tbody th { font-weight:500; } td { font-variant-numeric:tabular-nums; }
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
<h1>Gemini Flash-Lite against your cards</h1>
<p class="lead">${rows.length} of your translation cards, each translated again by ${escapeHtml(models.GEMINI_3_5_FLASH_LITE)}: the same range, the card's own profile, today's glossary, through the reader. Written ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC from ${escapeHtml(basename(data.backup))}. Your cards were not changed.</p>

<h2>Summary</h2>
<table><thead><tr><th></th><th>Your cards</th><th>Gemini Flash-Lite</th></tr></thead><tbody>
  <tr><th>Cards</th><td>${rows.length}</td><td>${rows.length}${notRun ? ` (${notRun} more not run yet)` : ''}</td></tr>
  <tr><th>Failed or came back in part</th><td>${oldFailed.length} (${percent(oldFailed.length, rows.length)})</td><td>${geminiFailed.length} (${percent(geminiFailed.length, rows.length)})</td></tr>
  <tr><th>Whole, but flagged (the app's own "incomplete" test: under ${Math.round(coverage.MIN_COVERAGE * 100)}% of the Arabic returned, or its closing words not found; prose with no English; English for a selection with no Arabic)</th><td>${oldFlagged.length}</td><td>${geminiFlagged.length}</td></tr>
  <tr><th>Glossary terms rendered as the glossary says, on the ${both.length} cards whole in both</th><td>${glossaryTotals(both, 'oldMeasures').text}</td><td>${glossaryTotals(both, 'freshMeasures').text}</td></tr>
  <tr><th>Arabic terms kept in the English (rule 5)</th><td>${keptTotals(both, 'oldMeasures')}</td><td>${keptTotals(both, 'freshMeasures')}</td></tr>
  <tr><th>Verse segments (rule 1: marked, never translated by the model)</th><td>${scriptureCount('oldMeasures', 'quran')}</td><td>${scriptureCount('freshMeasures', 'quran')}</td></tr>
  <tr><th>Ḥadīth segments (rule 2: the same)</th><td>${scriptureCount('oldMeasures', 'hadith')}</td><td>${scriptureCount('freshMeasures', 'hadith')}</td></tr>
  <tr><th>Arabic words left with no English</th><td>${percent(sum(both.map((row) => row.oldMeasures.wordsWithoutEnglish)), sum(both.map((row) => row.oldMeasures.sourceWords)))}</td><td>${percent(sum(both.map((row) => row.freshMeasures.wordsWithoutEnglish)), sum(both.map((row) => row.freshMeasures.sourceWords)))}</td></tr>
  <tr><th>English words per Arabic word in the prose (median)</th><td>${median(both.map((row) => row.oldMeasures.englishPerArabic ?? 0)).toFixed(2)}</td><td>${median(both.map((row) => row.freshMeasures.englishPerArabic ?? 0)).toFixed(2)}</td></tr>
  <tr><th>Cost</th><td>${dollars(oldCost)} recorded on the cards</td><td>$0 on the free tier; ${dollars(geminiCost(geminiUsage))} at the paid tier</td></tr>
  <tr><th>Tokens</th><td>n/a</td><td>${geminiUsage.inputTokens.toLocaleString('en-US')} in, ${geminiUsage.outputTokens.toLocaleString('en-US')} out</td></tr>
  <tr><th>Time waiting for the model, per card (median)</th><td>not recorded on a card</td><td>${median(rows.map((row) => row.fresh.modelSeconds)).toFixed(1)} s</td></tr>
</tbody></table>
<ul>
  <li><strong>Verses and ḥadīth.</strong> ${withScripture.length} of the ${both.length} cards whole in both have a verse or ḥadīth segment in either version. In ${withScripture.filter((row) => row.scripture.identical).length} of them the two versions have the same ones with the same English; in ${withScripture.filter((row) => !row.scripture.identical).length} they differ (a verse or ḥadīth one model marked and the other translated as prose, or a ḥadīth only one of them resolved). The English of these segments comes from quran.com and your imported collections, so a difference is about what each model recognised, and about what was imported when your card was made: a ḥadīth segment on an older card mostly carries no English (its note says none was retrieved then), where today's run finds it in the imported collections. The rows "Ḥadīth segments" and "Arabic words left with no English" above therefore compare two dates' lookups as much as two models.</li>
  <li><strong>The runs.</strong> ${runs.length} finished run(s), ${runRequests} Gemini requests in all (the block-by-block sample, retries and cases run twice included), ${Math.round(runSeconds / 60)} minutes of running. All of it together is ${dollars(allCost)} at the paid tier's price, and $0 on your free key. ${notFlashLite.length ? `${notFlashLite.length} card(s) were answered by another model because Flash-Lite was busy; they are marked.` : 'Every card was answered by Flash-Lite itself.'}</li>
  <li><strong>The judge.</strong> ${judged.length ? `${judged.length} of the cards that differ most were put to ${escapeHtml(judged[0].model)} (${dollars(sum(judged.map((note) => note.costUsd ?? 0)))}). It preferred your card on ${tally('old')}, Gemini on ${tally('fresh')}, neither on ${tally('neither')}${judged.length - tally('old') - tally('fresh') - tally('neither') ? `, and gave no clear answer on ${judged.length - tally('old') - tally('fresh') - tally('neither')}` : ''}. These are one model's opinions on the cards chosen for differing most, not a rate for all cards, and the judge is of the same family as the model that wrote your cards, which may lean it towards them.` : 'Not run yet.'}</li>
  <li><strong>Left out.</strong> ${skipped.length} card(s) whose book's export is not in local-data/: ${escapeHtml([...new Set(skipped.map((card) => card.bookId))].map((bookId) => `${bookId} (${skipped.filter((card) => card.bookId === bookId).length})`).join(', ') || 'none')}. ${notRun ? `${notRun} of the ${inScope} in scope have no Gemini result yet.` : ''}</li>
  <li><strong>The glossary.</strong> ${olderGlossary} of your ${rows.length} cards were made under an earlier state of the glossary than today's (their glossary hash differs; ${new Set(rows.map((row) => row.card.glossaryHash)).size} states in all), so a term your card "misses" may not have been in the glossary, or not with that rendering, when it was made. Gemini was given today's.</li>
</ul>

<h2>The passage at once, or block by block</h2>
${paragraphTable}${sampleOwed ? `<p>${sampleOwed} sampled card(s) are not fully run yet.</p>` : ''}

<h2>What these numbers are, and are not</h2>
<ul>
  <li><strong>Wording differs N%</strong> is the share of words the two versions' prose does not have in common (1 − Dice overlap, diacritics and case aside). It orders the page and chose the cards for the judge. On the ${both.length} cards whole in both it runs from ${Math.round(Math.min(...both.map((row) => row.difference)) * 100)}% to ${Math.round(Math.max(...both.map((row) => row.difference)) * 100)}%, median ${Math.round(median(both.map((row) => row.difference)) * 100)}%: two translations of one passage never share all their words. It says where to look, not which is right.</li>
  <li><strong>Glossary.</strong> A term is looked for as whole words in the Arabic of each segment the model wrote (plurals and suffixed forms are not matched), and the rendering in that segment's English. A term that means something else in context (حسن as "good", not the grading) counts as missed for both models alike.</li>
  <li><strong>Sentences</strong> are counted by full stops, question marks and line breaks in the prose segments. It is a rough check for a dropped sentence, flagged only when the English has well under the Arabic's count.</li>
  <li><strong>Not measured:</strong> whether a sentence means what the Arabic means. No count here can tell; read the cards, starting from the top and from the judge's notes.</li>
  <li>Gemini's dollar figures are notional: the tokens used, at the paid tier's price as Google's pricing page gave it on ${GEMINI_NOTIONAL.read} ($${GEMINI_NOTIONAL.inputPerMillion.toFixed(2)} per million input tokens, $${GEMINI_NOTIONAL.outputPerMillion.toFixed(2)} per million output tokens). On your free key these requests cost nothing.</li>
</ul>

<h2>The cards, worst difference first</h2>
${rows.map((row, index) => rowHtml(row, index, notes.get(row.card.id), pageLabels.get(row.card.id))).join('\n')}
</main></body></html>`;

  const reportPath = join(dataDir, 'results', 'comparison.html');
  writeFileSync(reportPath, redact(html));
  const measuresPath = join(outDir, 'measures.json');
  writeFileSync(measuresPath, redact(JSON.stringify(rows.map((row) => ({
    cardId: row.card.id, difference: row.difference, scripture: row.scripture, lengthNotes: row.lengthNotes,
    yourCard: { ...row.oldMeasures, writtenTokens: undefined, scripture: undefined },
    gemini: { ...row.freshMeasures, writtenTokens: undefined, scripture: undefined, requests: row.fresh.requests, usage: row.fresh.usage, modelSeconds: row.fresh.modelSeconds, costUsd: row.fresh.costUsd },
    blockByBlock: row.paragraphMeasures ? { ...row.paragraphMeasures, writtenTokens: undefined, scripture: undefined, requests: row.paragraphs.requests, usage: row.paragraphs.usage, modelSeconds: row.paragraphs.modelSeconds } : undefined,
  })), null, 2)));
  assertNoKeyIn(outDir, keys);
  for (const value of Object.values(keys.values)) {
    if (readFileSync(reportPath, 'utf8').includes(value)) throw new Error(`an API key is in ${reportPath}. Delete that file; this is a harness bug.`);
  }

  console.log(`${rows.length} cards compared${notRun ? `, ${notRun} not run yet` : ''}, ${skipped.length} skipped (book not here).`);
  console.log(`  Gemini failed or partial: ${geminiFailed.length}; flagged: ${geminiFlagged.length}. Your cards failed: ${oldFailed.length}; flagged: ${oldFlagged.length}.`);
  console.log(`  Glossary: your cards ${glossaryTotals(both, 'oldMeasures').text}; Gemini ${glossaryTotals(both, 'freshMeasures').text}.`);
  console.log(`  Block by block: ${sampled.length} sampled card(s) complete${sampleOwed ? `, ${sampleOwed} owed` : ''}. Judge notes: ${judged.length}.`);
  console.log(`  Gemini: ${runRequests} requests over ${runs.length} finished run(s), ${dollars(allCost)} at the paid tier (the ${rows.length} passage cards ${dollars(geminiCost(geminiUsage))}), $0 on the free one.`);
  if (judged.length) console.log(`  Judge: ${judged.length} calls, ${dollars(sum(judged.map((note) => note.costUsd ?? 0)))}.`);
  console.log(`Report: ${reportPath}`);
}

// ----------------------------------------------------------------- the run

// Last in the file: the functions above read constants declared between them.
try {
  if (command === 'cases') await writeCases();
  else if (command === 'judge') await runJudge();
  else await writeReport();
} finally {
  await server.close();
}
