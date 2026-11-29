// The verse check over the comparison's stored Gemini cards: `npm run
// repro:compare -- verses`. No provider is called and nothing is written but
// local-data/results/verse-check.json.
//
// Why it exists. FOUND_ISSUES 119–122 were measured on the 181 cards of the
// comparison (local-data/results/verse-cards.md, verse-fixes.md): verse
// segments given another verse's text by an in-order list (119), ranges never
// fetched (120), marked verses left in the model's prose (121), and source
// words dropped when a verse's text replaced them (122). Each fix has a
// synthetic check in V, which may hold only Qurʾān text and a short passage;
// this one holds them to the owner's own cards, which are book text and so
// stay in local-data/.
//
// How. For each card: the stored reply is fed back through the app's own
// GeminiProvider (`fetch` answers with the recorded reply and refuses any
// other address), giving the model's segments as they came back; the book's
// entities are detected again over the selected blocks with the bundled
// muṣḥaf, as the app does on import; and the app's `enrichSegments` runs
// with a quran.com that is the bundled muṣḥaf (its English a marker naming
// the verse), so every verse can be fetched and nothing reaches a network.
//
// What is asserted (each fails on the code before its fix):
//   119  each verse segment, enriched alone over the exact words Gemini's
//        pieces put under it, shows only verses those words quote (a run of
//        three words in common, or the whole of a short verse, or two words
//        in a segment of six or fewer; this file's own test, not the app's);
//        and none of the 148 segments that showed the verse under them before
//        the fix is left without verified English.
//   120  no verse segment is left with a range reference and no English.
//   121  every verse detected in the selection that is marked as a quotation
//        (bracketed or vocalised), and that no verse segment stands on, is
//        shown verified on the card.
//   122  the card's coverage measured after enrichment is no lower than the
//        coverage of the segments the model returned.
//   132  a verse segment whose words hold at most PART_AT_MOST of its verse's
//        words (this file's own count: each word of the verse found among
//        them, wāw and yāʾ aside) shows no English, and keeps that verse's
//        verified text and English behind its toggle (`partOf`,
//        `wholeVerse`); one whose words hold every word of its verse still
//        shows the verse's English, as before. The whole and part counts
//        are printed (before 132 every verse segment was whole).
//   133  every prose segment that holds a verse woven into it (121's note),
//        and every one whose Arabic quotes a ḥadīth between ((…)) or «…»
//        (this file's own test: four words in a row of a matn the book
//        prints), carries a mark of the model's wording of it; and no
//        segment that is not the model's prose carries one. How many are
//        marked by an exact span and how many as a whole is printed.
//
// The record of the verse segments before the fixes (which were right, wrong
// or unavailable) is local-data/results/verse-baseline.json, written from the
// replay of phase 1 at a2d247b; it holds references and indices, no text.

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readBookFile } from './repro-lib.mjs';

/**
 * The issues whose assertions hold on this commit: each is added by the
 * commit that fixes it, so each fails on the commit before. The others are
 * measured and printed, not asserted.
 */
const ASSERTED = new Set(['119', '120', '121', '122', '132', '133']);

/**
 * Segments that showed the verse under them before 119, by phase 1's measure,
 * and rightly have no English now: the reason for each, read by hand.
 */
const EXPLAINED = new Map([
  ['card_mvqwyjvm00u9jb#5', 'a paraphrase of 29:65, not a quotation: phase 1 counted it right because two of its three words are in the verse, far apart'],
]);

/** This file's own part: a verse of which the words hold at most this share. */
const PART_AT_MOST = 0.7;

/** A text that was UTF-8 read as windows-1252, as it was sent; the text unchanged where it is not one. */
const CP1252 = new TextDecoder('windows-1252');
const BYTE_OF = new Map(Array.from({ length: 256 }, (_, byte) => [CP1252.decode(new Uint8Array([byte])), byte]));
function asRecorded(text) {
  const bytes = [];
  for (const c of text) {
    if (!BYTE_OF.has(c)) return text;
    bytes.push(BYTE_OF.get(c));
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes));
  } catch {
    return text;
  }
}

const WORD = /[\u0621-\u064A\u0640\u064B-\u065F\u0670\u06D6-\u06ED\u08D3-\u08FF\u0671]+/g;

export async function checkVerses({ server, dataDir, data, outDir }) {
  const load = (path) => server.ssrLoadModule(path);
  const { GeminiProvider } = await load('/src/translation/providers/GeminiProvider.ts');
  const { splitUnits } = await load('/src/translation/sourceUnits.ts');
  const { buildQuranIndex, quranFold } = await load('/src/quran/quranIndex.ts');
  const { detectEntities } = await load('/src/quran/detectEntities.ts');
  const entityService = await load('/src/quran/entityService.ts');
  const enrich = await load('/src/retrieval/enrich.ts');
  const { blocksInRange } = await load('/src/ui/reader/selection.ts');
  const { coverageOf } = await load('/src/translation/coverage.ts');
  const { letterFold } = await load('/src/lib/arabic.ts');
  /** The source's words (as coverage folds them) that no segment returned. */
  const missingWords = (text, segments) => {
    const left = new Map();
    for (const w of letterFold(segments.map((s) => s.arabic).join(' ')).split(' ').filter(Boolean)) left.set(w, (left.get(w) ?? 0) + 1);
    const missing = [];
    for (const w of letterFold(text).split(' ').filter(Boolean)) {
      if ((left.get(w) ?? 0) > 0) left.set(w, left.get(w) - 1);
      else missing.push(w);
    }
    return missing;
  };

  const baselinePath = join(dataDir, 'results', 'verse-baseline.json');
  if (!existsSync(baselinePath)) {
    console.log(`There is no ${baselinePath}: the record of the verse segments before the fixes. Nothing to check against.`);
    return 2;
  }
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const bundle = JSON.parse(readFileSync(join(server.config.root, 'public/quran/uthmani.json'), 'utf8'));
  const quran = buildQuranIndex(bundle);

  // quran.com, answered from the bundled muṣḥaf. A reference it does not
  // have is a 404, as the real API's would be.
  const http = {
    async get(url) {
      const m = /verses\/by_key\/(\d+):(\d+)/.exec(url);
      const text = m ? quran.textOf(Number(m[1]), Number(m[2])) : null;
      if (!text) return { ok: false, status: 404, body: '' };
      return { ok: true, status: 200, body: JSON.stringify({ verse: { text_uthmani: text, translations: [{ text: `EN(${m[1]}:${m[2]})` }] } }) };
    },
  };
  const verseCache = new Map();
  const storage = {
    getQuranVerse: async (key) => verseCache.get(key) ?? null,
    putQuranVerse: async (verse) => { verseCache.set(verse.reference, verse); },
    listQulResources: async () => [],
    getHadith: async () => null,
    putHadith: async () => {},
  };
  globalThis.navigator ??= { onLine: true };
  const quranOptions = { translationId: 1, translationName: 'the bundled muṣḥaf' };

  const fold = (text) => [...text.matchAll(WORD)].map((m) => quranFold(m[0]).replace(/[^ء-ي]/g, '')).filter(Boolean);
  const verseWordsOf = (key) => {
    const [s, a] = key.split(':').map(Number);
    const text = quran.textOf(s, a);
    return text ? fold(text) : null;
  };
  /** The longest run of consecutive words two lists share. */
  const longestRun = (a, b) => {
    let best = 0;
    for (let i = 0; i < a.length; i++) {
      for (let j = 0; j < b.length; j++) {
        let n = 0;
        while (i + n < a.length && j + n < b.length && a[i + n] === b[j + n]) n++;
        if (n > best) best = n;
      }
    }
    return best;
  };
  /** This file's own test that `words` quote verse `key`. */
  /** The longest run of words `words` shares with verse `key`, «يا أيها» joined as the muṣḥaf writes it. */
  const runWith = (words, key) => {
    const verse = verseWordsOf(key);
    if (!verse) return { run: 0, length: 0 };
    const joined = [];
    for (const w of words) {
      if (joined.length && joined[joined.length - 1] === 'ي') joined[joined.length - 1] += w;
      else joined.push(w);
    }
    return { run: Math.max(longestRun(words, verse), longestRun(joined, verse)), length: verse.length };
  };
  /**
   * This file's own test that `words` quote verse `key`: three words in a
   * row, or the whole of a short verse, or two words in a segment of six or
   * fewer. `beside`: another verse shown from the same segment shares three
   * words in a row with it, so two words of this one at the edge of that
   * quotation («وبشر الصابرين», the end of 2:155, before 2:156) are its words.
   */
  const quotes = (words, key, beside = false) => {
    const { run, length } = runWith(words, key);
    return run >= 3 || (length > 0 && run === length) || (run >= 2 && (words.length <= 6 || beside));
  };
  /** Whether verse `key` («3:200») is in `reference` («3:200» or «3:199-3:200»). */
  const inReference = (key, reference) => {
    const [s, a] = key.split(':').map(Number);
    const [from, to = from] = reference.split('-');
    const [s1, a1] = from.split(':').map(Number);
    const [s2, a2] = to.split(':').map(Number);
    return (s > s1 || (s === s1 && a >= a1)) && (s < s2 || (s === s2 && a <= a2));
  };
  /**
   * This file's own test that a detected verse is marked as a quotation:
   * bracketed at both ends, or vocalised (half its letters or more carry a
   * mark) as this edition prints a verse and not its commentary.
   */
  const markedAt = (text, start, end) => {
    const head = text.slice(Math.max(0, start - 3), start + 2);
    const tail = text.slice(Math.max(start, end - 2), end + 3);
    if (/[(﴿«{[]/.test(head) && /[)﴾»}\]]/.test(tail)) return true;
    const quoted = text.slice(start, end);
    const letters = (quoted.match(/[\u0621-\u064A]/g) ?? []).length;
    const marks = (quoted.match(/[\u064B-\u0652]/g) ?? []).length;
    return letters > 0 && marks / letters >= 0.5;
  };
  /**
   * This file's own count, not the app's (retrieval/verseFit.ts): the share
   * of verse `key`'s words found among `words`, each used once, wāw and yāʾ
   * left out of both (the hamza seats the spellings disagree on).
   */
  const shareOfVerse = (words, key) => {
    const verse = verseWordsOf(key);
    if (!verse || verse.length === 0) return null;
    const bare = (w) => w.replace(/[وي]/g, '');
    const left = new Map();
    for (const w of words) left.set(bare(w), (left.get(bare(w)) ?? 0) + 1);
    let found = 0;
    for (const w of verse) if ((left.get(bare(w)) ?? 0) > 0) { left.set(bare(w), left.get(bare(w)) - 1); found++; }
    return found / verse.length;
  };
  /** Shown as a verse: verified English, or (132) part of a verse with the verse behind its toggle. */
  const shownAsVerse = (s) => s.source === 'quran.com' || (s.partOf !== undefined && s.wholeVerse !== undefined);
  const keysOf = (reference) => {
    const r = (reference ?? '').trim();
    if (/^\d+:\d+$/.test(r)) return [r];
    return null;
  };

  const bookFile = data.books.find((path) => /[\\/]9260 /.test(path));
  if (!bookFile) { console.log('Book 9260 (the comparison\'s) is not in local-data/.'); return 2; }
  const book = await readBookFile(bookFile);
  const indexOf = new Map(book.blocks.map((block, i) => [block.id, i]));
  const provider = new GeminiProvider();
  const files = readdirSync(outDir).filter((f) => /^cmp-.*\.json$/.test(f) && !f.endsWith('.raw.json')).sort();

  const failures = { 119: [], 120: [], 121: [], 122: [], 132: [], 133: [] };
  const parts = { whole: 0, part: 0, ownPart: 0, ownWhole: 0 };
  const wording = { verses: { span: 0, whole: 0 }, hadith: { span: 0, whole: 0 }, hadithNamed: { onTheCard: 0, unidentified: 0 } };
  const wovenRows = [];
  // The book's matn blocks, as runs of four folded words (133's own test).
  const matnRuns = new Set();
  for (const block of book.blocks) {
    if (block.type !== 'hadith_matn') continue;
    const w = letterFold(block.text).split(' ').filter(Boolean);
    for (let k = 0; k + 4 <= w.length; k++) matnRuns.add(w.slice(k, k + 4).join(' '));
  }
  const tally = { right: {}, wrong: {}, wrongFromList: {}, unavailable: {} };
  const rows = [];
  const count = (group, outcome) => { tally[group][outcome] = (tally[group][outcome] ?? 0) + 1; };
  const cards37 = new Map(baseline.cards37.map((id) => [id, { wrongVerse: 0, arabicOnly: 0 }]));
  let insertedAfterProse = 0, proseNoted = 0, proseBecameVerse = 0, splitOff = 0, splitOffWords = 0;
  let coverageBelowOne = { before: 0, after: 0 };
  let referenceChanged = 0, versesAdded = 0, markedLeft = 0, markedShown = 0, unmarkedLeft = 0;

  for (const file of files) {
    const saved = JSON.parse(readFileSync(join(outDir, file), 'utf8'));
    const raw = JSON.parse(readFileSync(join(outDir, file.replace('.json', '.raw.json')), 'utf8'))[0];
    // The recorded reply is UTF-8 read as windows-1252 (every one of the 290
    // files decodes back cleanly): the model's English came back as «â€”»
    // for «—». Only its Arabic was read until 133, which is rebuilt from the
    // passage's pieces; 133 reads its English and its quotation marks.
    raw.response = asRecorded(raw.response);
    const card = saved.result.card;
    const cardId = saved.case.card;
    const text = card.sourceText;
    const user = JSON.parse(raw.request).contents[0].parts[0].text;
    const listed = /have already been identified as (.*?)\. Use exactly/.exec(user)?.[1].split(', ') ?? [];

    // The model's segments, as the provider read them from the recorded reply.
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      if (!String(url).includes(':streamGenerateContent')) throw new Error(`the verse check refuses ${url}`);
      return new Response(raw.response, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    };
    let result;
    try {
      result = await provider.translate({ targetText: text, contextBefore: '', contextAfter: '', blockTypes: [], systemPrompt: 'x', glossary: [], model: card.model, hadithNumbers: [], knownQuranRefs: listed, allowExternalLookup: false }, 'not-a-key');
    } finally {
      globalThis.fetch = realFetch;
    }
    const segments = result.segments;
    // Each segment's exact place: its pieces' span in the passage.
    let reply = '';
    for (const line of raw.response.split('\n')) if (line.startsWith('data: ')) for (const part of JSON.parse(line.slice(6)).candidates?.[0]?.content?.parts ?? []) reply += part.text ?? '';
    const records = JSON.parse(reply);
    const units = splitUnits(text);
    const spanOf = (record) => {
      const clamp = (v) => Math.min(Math.max(Math.round(v), 1), units.length);
      const a = clamp(Math.min(record.from, record.to)), b = clamp(Math.max(record.from, record.to));
      return [units[a - 1].start, units[b - 1].end];
    };

    // The verses detected in the selection, as the app places them.
    const selected = blocksInRange(book.blocks, card.startBlockId, card.endBlockId);
    const i0 = indexOf.get(selected[0].id), i1 = indexOf.get(selected[selected.length - 1].id);
    const entities = detectEntities(card.bookId, book.blocks.slice(Math.max(0, i0 - 1), i1 + 2), { quran, hadithCollection: null });
    const placed = entityService.versesInSelection ? entityService.versesInSelection(entities, selected, card) : [];
    const known = entityService.knownReferencesIn(entities, new Set(selected.map((b) => b.id))).quran;
    const deps = { http, storage, quran: quranOptions, sunnahApiKey: '', hadithScope: null };

    // ---- 119 and 120: each verse segment alone, over its exact words.
    let k = 0;
    for (let i = 0; i < segments.length; i++) {
      if (segments[i].type !== 'quran') continue;
      const before = baseline.segments.find((s) => s.card === cardId && s.segment === i);
      const [a, b] = spanOf(records[i]);
      const words = fold(text.slice(a, b));
      const own = placed.filter((v) => v.end > a && v.start < b).map((v) => ({ ...v, start: Math.max(0, v.start - a), end: Math.min(b, v.end) - a }));
      // The in-order list's reference for this segment, for the code before 119.
      const fromList = known[k++];
      const out = await enrich.enrichSegments([segments[i]], { ...deps, sourceText: text.slice(a, b), knownVerses: own, knownQuranRefs: fromList ? [fromList] : [] });
      const verses = out.filter((s) => s.type === 'quran');
      const verified = verses.filter(shownAsVerse);
      const where = `${cardId} segment ${i}`;
      const strongly = verified.filter((s) => keysOf(s.reference) && runWith(words, s.reference).run >= 3);
      let wrong = false;
      for (const s of verified) {
        const keys = keysOf(s.reference);
        const beside = strongly.some((other) => other !== s);
        if (!keys || !keys.every((key) => quotes(words, key, beside))) {
          wrong = true;
          failures[119].push(`${where}: shows ${s.reference}, which the words under it do not quote`);
        }
      }
      for (const s of verses) if (s.source !== 'quran.com' && /-/.test(s.reference ?? '') && s.note?.includes(enrich.QURAN_UNAVAILABLE)) failures[120].push(`${where}: ${s.reference} not fetched`);
      if (before?.before === 'right' && verified.length === 0) {
        const range = verses.find((s) => /-/.test(s.reference ?? '') && s.note?.includes(enrich.QURAN_UNAVAILABLE));
        // Until 120, a segment whose place was detected as a range, and
        // whose model named the same range, is unavailable as it was before
        // 119: the range is not fetched. 119 cannot help it.
        if (range && !ASSERTED.has('120')) console.log(`note 119  ${where}: showed ${before.shownBefore}, unavailable until 120 (${range.reference})`);
        else if (EXPLAINED.has(`${cardId}#${i}`)) console.log(`note 119  ${where}: ${EXPLAINED.get(`${cardId}#${i}`)}`);
        else failures[119].push(`${where}: showed ${before.shownBefore} rightly before, has no verified English now`);
      }
      const outcome = verified.length ? (wrong ? 'wrong verse' : 'right verse') : verses.some((s) => s.note?.includes(enrich.QURAN_UNAVAILABLE)) ? 'unavailable' : 'Arabic + note';
      rows.push({ card: cardId, segment: i, before: before?.before ?? null, shownBefore: before?.shownBefore ?? null, outcome, shown: verified.map((s) => s.reference) });
      if (before) {
        count(before.before, outcome);
        if (before.before === 'wrong' && before.fromList) count('wrongFromList', outcome);
        if (before.before === 'right' && verified.length && !verified.some((s) => s.reference === before.shownBefore)) referenceChanged++;
        if (before.before === 'right' && verified.length > 1) versesAdded++;
      }
      const c37 = cards37.get(cardId);
      if (c37 && outcome === 'wrong verse') c37.wrongVerse++;
      if (c37 && outcome === 'Arabic + note' && before?.before === 'wrong' && before.fromList) c37.arabicOnly++;
    }

    // ---- 121 and 122: the whole card.
    const whole = await enrich.enrichSegments(segments, { ...deps, sourceText: text, knownVerses: placed, knownQuranRefs: known });
    // As the card measures it: through `arabicForCoverage` where it exists
    // (from the review of 122), the enriched segments as they are before.
    const measured = enrich.arabicForCoverage ? enrich.arabicForCoverage(segments, whole) : whole;
    const coverageBefore = coverageOf(text, segments);
    const coverageAfter = coverageOf(text, measured);
    const before = coverageBefore.ratio;
    const after = coverageAfter.ratio;
    if (coverageBefore.reachedEnd && !coverageAfter.reachedEnd) failures[122].push(`${cardId}: the passage's closing words are found before enrichment and not after`);
    if (before < 1) coverageBelowOne.before++;
    if (after < 1) coverageBelowOne.after++;
    if (after + 1e-9 < before) failures[122].push(`${cardId}: coverage ${before.toFixed(3)} before enrichment, ${after.toFixed(3)} after; ${missingWords(text, measured).length} words of the passage are on no segment`);
    if (enrich.QURAN_QUOTED_ABOVE) {
      insertedAfterProse += whole.filter((s) => s.note?.startsWith(enrich.QURAN_QUOTED_ABOVE)).length;
      proseNoted += whole.filter((s) => s.type === 'prose' && /This passage quotes Qurʾān/.test(s.note ?? '')).length;
      const split = whole.filter((s) => s.type === 'prose' && /but are not the verse/.test(s.note ?? ''));
      splitOff += split.length;
      splitOffWords += split.reduce((sum, s) => sum + fold(s.arabic).length, 0);
      proseBecameVerse += segments.filter((s) => s.type === 'prose').length - (whole.filter((s) => s.type === 'prose').length - split.length);
    }
    // A prose note names exactly the verses shown after it (review of 571b69f).
    whole.forEach((s, i) => {
      const named = /This passage quotes Qurʾān ([^;]+); its verified English follows/.exec(s.note ?? '')?.[1];
      if (!named) return;
      const after = [];
      for (let j = i + 1; j < whole.length && whole[j].note?.startsWith(enrich.QURAN_QUOTED_ABOVE); j++) after.push(whole[j].reference);
      if (named !== after.join(', ')) failures[121].push(`${cardId}: the prose note names ${named}, the verses after it are ${after.join(', ') || 'none'}`);
    });
    const shownKeys = new Set(whole.filter((s) => s.type === 'quran' && shownAsVerse(s)).map((s) => s.reference));
    // ---- 132: part of a verse, on the whole card. A verse shown after the
    // prose that quotes it (121) is the whole verse in the muṣḥaf's text and
    // is not measured here.
    for (const s of whole) {
      if (s.type !== 'quran' || !shownAsVerse(s) || s.note?.startsWith(enrich.QURAN_QUOTED_ABOVE) || !keysOf(s.reference)) continue;
      const share = shareOfVerse(fold(s.arabic), s.reference);
      const isPart = s.partOf !== undefined;
      parts[isPart ? 'part' : 'whole']++;
      const where = `${cardId}: ${s.reference}`;
      if (share !== null && share <= PART_AT_MOST) {
        parts.ownPart++;
        if ((s.english ?? '').trim() !== '') failures[132].push(`${where}, ${Math.round(share * 100)}% of its words quoted, shows the whole verse's English`);
        else if (s.partOf !== s.reference || s.wholeVerse?.english !== `EN(${s.reference})` || s.wholeVerse?.arabic !== quran.textOf(...s.reference.split(':').map(Number))) failures[132].push(`${where}: a part without its verse behind the toggle (${JSON.stringify({ partOf: s.partOf, wholeVerse: s.wholeVerse?.english })})`);
      }
      if (share === 1) {
        parts.ownWhole++;
        if (s.english !== `EN(${s.reference})` || s.partOf !== undefined) failures[132].push(`${where}: quoted whole, and does not show the verse's English`);
      }
    }
    // ---- 133: the model's English for scripture left in its prose is marked.
    whole.forEach((s, i) => {
      const where = `${cardId} segment ${i}`;
      const marks = s.modelWording ?? [];
      if (marks.length > 0 && s.type !== 'prose') failures[133].push(`${where}: a ${s.type} segment carries model-wording marks`);
      if (s.type !== 'prose' || !(s.english ?? '').trim()) return;
      const spanned = marks.length > 0 && marks.every((mark) => mark.span);
      const tally133 = (key) => { wording[key][spanned ? 'span' : 'whole']++; };
      if (/This passage quotes Qurʾān/.test(s.note ?? '')) {
        tally133('verses');
        if (!marks.some((mark) => mark.kind === 'quran')) failures[133].push(`${where}: a verse woven into the model's prose, its English not marked as the model's`);
        else wovenRows.push({ card: cardId, segment: i, spanned, marks, english: s.english, spans: spanned ? marks.map((mark) => s.english.slice(mark.span.start, mark.span.end)) : [] });
      }
      // This file's own test of a ḥadīth quoted in the prose: four words in a
      // row of a run between ((…)) or «…» are words of a matn the book prints.
      const quoted = [...s.arabic.matchAll(/\(\(([^()]+)\)\)|«([^«»]+)»/g)].map((m) => m[1] ?? m[2]).filter((q) => {
        const w = letterFold(q).split(' ').filter(Boolean);
        for (let k = 0; k + 4 <= w.length; k++) if (matnRuns.has(w.slice(k, k + 4).join(' '))) return true;
        return false;
      });
      if (quoted.length > 0) {
        tally133('hadith');
        if (!marks.some((mark) => mark.kind === 'hadith')) failures[133].push(`${where}: a ḥadīth quoted in the model's prose, its English not marked as the model's`);
        else {
          for (const mark of marks.filter((m) => m.kind === 'hadith')) wording.hadithNamed[mark.where === 'none' ? 'unidentified' : 'onTheCard']++;
          wovenRows.push({ card: cardId, segment: i, spanned, marks, english: s.english, spans: spanned ? marks.map((mark) => s.english.slice(mark.span.start, mark.span.end)) : [] });
        }
      }
    });
    for (const verse of placed) {
      const standsOn = segments.some((s, i) => s.type === 'quran' && spanOf(records[i])[0] < verse.end && spanOf(records[i])[1] > verse.start);
      if (standsOn) continue;
      if (!markedAt(text, verse.start, verse.end)) { unmarkedLeft++; continue; }
      if ([...shownKeys].some((key) => inReference(key, verse.reference))) markedShown++;
      else { markedLeft++; failures[121].push(`${cardId}: ${verse.reference}, marked as a quotation, is in the model's prose and not shown verified`); }
    }
  }

  const all37 = [...cards37.values()];
  const summary = {
    before: { right: 148, wrong: 72, wrongFromList: 65, unavailable: 40 },
    after: tally,
    rightWithReferenceChanged: referenceChanged,
    rightNowSeveralVerses: versesAdded,
    cards37: { cards: all37.length, withAWrongVerse: all37.filter((c) => c.wrongVerse).length, withASegmentLeftArabicOnly: all37.filter((c) => c.arabicOnly).length },
    wordsBeyondTheVerseSplitOff: { segments: splitOff, words: splitOffWords },
    cardsWithCoverageUnderOne: coverageBelowOne,
    versesShown: parts,
    modelWordingMarked: wording,
    markedVersesInProse: { shown: markedShown, left: markedLeft, proseSegmentsNoted: proseNoted, versesInsertedAfterThem: insertedAfterProse, proseSegmentsThatBecameVerses: proseBecameVerse }, unmarkedPhrasesLeft: unmarkedLeft,
    failures: Object.fromEntries(Object.entries(failures).map(([issue, list]) => [issue, list.length])),
  };
  writeFileSync(join(dataDir, 'results', 'verse-check.json'), JSON.stringify({ summary, failures, rows, wovenRows }, null, 1));
  console.log(JSON.stringify(summary, null, 1));
  for (const [issue, list] of Object.entries(failures)) {
    for (const line of list.slice(0, 8)) console.log(`${ASSERTED.has(issue) ? 'FAIL' : 'open'} ${issue}  ${line}`);
  }
  console.log(`Asserted on this commit: ${[...ASSERTED].join(', ')}; the others are counted only.`);
  const failed = Object.entries(failures).some(([issue, list]) => ASSERTED.has(issue) && list.length > 0);
  console.log(failed ? '\nThe verse check FAILED. Details: local-data/results/verse-check.json' : '\nThe verse check passed.');
  return failed ? 1 : 0;
}
