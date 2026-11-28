// Propose cases for the reproduction harness from the owner's real data.
//
//   npm run repro:find            print what was found; write the proposal
//
// Why it exists. `npm run repro` runs whatever local-data/cases.json lists,
// and a case is only worth running if it is a place the real data says
// something is wrong. This reads the work backup and the book exports (no
// browser, no provider, no network) and proposes cases for three questions the
// owner asked on 2026-11-27:
//
//   A. Cards whose ḥadīth segment shows the whole ḥadīth where only part of it
//      was selected. Lane B3 fixed that on the on-device path (FOUND_ISSUES
//      73); this looks at the cloud cards.
//   B. Ḥadīth segments that cite one of the nine books by number and still
//      carry no English, split at 22 November 2026, when reference parsing and
//      the nine books' import landed: a card made before that could not have
//      resolved, one made after should have.
//   C. Starter lookups: a name with «رضي الله عنه» attached, a kunya, and a
//      word with prefixes and a suffix, each found in the book as it is
//      written there.
//
// The proposal is written to local-data/cases.json when there is none, and to
// local-data/cases.proposed.json when there is: a cases file the owner has
// edited is never overwritten. The owner approves the list before any fix.
//
// What it cannot know. The work backup does not carry the list of imported
// hadith-json collections (they are reference data, and a backup is the
// owner's work), so "which collections were on the tablet, and since when" is
// inferred from the cards: the first segment whose English came from
// hadith-json dates the import from above, and nothing dates it from below.

import { existsSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import {
  assertDataIgnored, listData, readBackup, readBookFile, sharedFolder, startVite,
} from './repro-lib.mjs';

const dataDir = sharedFolder('local-data');
if (!dataDir) {
  console.log('There is no local-data/ folder in this checkout or the main one.');
  process.exit(2);
}
assertDataIgnored(dataDir);
const data = listData(dataDir);
if (!data.backup) {
  console.log('local-data/ holds no work backup (hashiya-work-….json).');
  process.exit(2);
}

// The app's own Arabic folding and reference parsing, not copies of them.
const server = await startVite({ listen: false });
const arabic = await server.ssrLoadModule('/src/lib/arabic.ts');
const sunnah = await server.ssrLoadModule('/src/retrieval/sunnah.ts');
const roots = await server.ssrLoadModule('/src/dictionary/roots.ts');

const backup = readBackup(data.backup);
const day = (time) => new Date(time).toISOString().slice(0, 10);
const words = (text) => (text ?? '').trim().split(/\s+/).filter(Boolean).length;
const opening = (card, count = 6) => card.sourceText.trim().split(/\s+/).slice(0, count).join(' ');
/** The nine books landed in the app on this day (PRs #21 and #22). */
const NINE_BOOKS_LANDED = Date.UTC(2026, 10, 22);

/** The fewest opening words that name this card and no other. */
function cardName(card) {
  for (let count = 5; count <= 30; count++) {
    const name = opening(card, count);
    const wanted = arabic.normalize(name);
    if (backup.cards.filter((other) => arabic.normalize(other.sourceText ?? '').startsWith(wanted)).length === 1) return name;
  }
  return card.id;
}

const cloudCards = backup.cards.filter((card) => card.providerId !== 'offline' && card.status === 'complete');
const cases = [];
const report = [];
const line = (text = '') => report.push(text);

// ------------------------------------------------- the imported collections

line('Ḥadīth collections');
const hadithDir = sharedFolder('hadith-json');
if (hadithDir) {
  for (const name of readdirSync(hadithDir).filter((file) => file.endsWith('.json')).sort()) {
    line(`  on this PC   ${name.padEnd(24)} downloaded ${day(statSync(join(hadithDir, name)).mtimeMs)}`);
  }
}
const resolved = cloudCards.flatMap((card) => card.segments.filter((segment) => segment.type === 'hadith' && segment.english).map((segment) => ({ card, segment })));
const firstResolved = resolved.sort((a, b) => a.card.createdAt - b.card.createdAt)[0];
line(`  on the tablet: not in the backup. The first ḥadīth segment with English is from ${firstResolved ? day(firstResolved.card.createdAt) : 'no card at all'}`);
line(`  (${resolved.length} of ${cloudCards.flatMap((card) => card.segments).filter((segment) => segment.type === 'hadith').length} ḥadīth segments in cloud cards carry English; sources: ${[...new Set(resolved.map((item) => item.segment.source))].join(', ') || 'none'}).`);
const unresolvedNotes = cloudCards.flatMap((card) => card.segments).filter((segment) => segment.type === 'hadith' && !segment.english).map((segment) => segment.note ?? '');
const sayNoKey = unresolvedNotes.filter((note) => note.includes('requires an API key')).length;
line(`  The backup's settings name the ḥadīth source '${backup.settings?.hadithSourceId}'. ${sayNoKey} of ${unresolvedNotes.length} ḥadīth segments without English say no sunnah.com key was set.`);

// ------------------------------------- A. the whole ḥadīth under a part of it

line('');
line('A. The whole ḥadīth where part of it was selected (cloud cards)');
const whole = [];
for (const card of cloudCards) {
  card.segments.forEach((segment, index) => {
    if (segment.type !== 'hadith' || !segment.english) return;
    if ((segment.note ?? '').includes('this is the whole ḥadīth')) whole.push({ card, segment, index });
  });
}
for (const { card, segment, index } of whole) {
  line(`  ${day(card.createdAt)} ${card.model}  «${opening(card)}…» segment ${index + 1}: ${words(segment.arabic)} Arabic word(s) quoted, ${words(segment.english)} English words shown (${segment.reference})`);
}
if (whole.length === 0) line('  none found');
for (const card of new Set(whole.map((item) => item.card))) {
  cases.push({
    id: `part-${card.id.slice(-6)}`,
    kind: 'enrich',
    book: Number(card.bookId.replace('shamela-', '')),
    card: cardName(card),
    why: `Made ${day(card.createdAt)} with ${card.model}. A few quoted words of a ḥadīth carry the whole ḥadīth's English. Free: re-runs the app's own lookup on the stored segments.`,
    expected: { everyHadith: { partNotWhole: true } },
  });
}
// The model's own Arabic for a ḥadīth going beyond the words selected: a
// different thing (the model stitched or corrected the quotation), listed so
// the owner can see it, with one case for the most recent.
const selectionOf = (card) => arabic.letterFold(arabic.normalize(card.sourceText)).replace(/\s+/g, '');
const beyond = [];
for (const card of cloudCards) {
  const selection = selectionOf(card);
  card.segments.forEach((segment, index) => {
    if (segment.type !== 'hadith') return;
    if (!selection.includes(arabic.letterFold(arabic.normalize(segment.arabic)).replace(/\s+/g, ''))) beyond.push({ card, segment, index });
  });
}
line(`  Also: ${beyond.length} ḥadīth segment(s) whose Arabic is not word-for-word the selection (the model rewrote or stitched the quotation):`);
for (const { card, segment, index } of beyond) line(`    ${day(card.createdAt)} ${card.model}  «${opening(card)}…» segment ${index + 1}, ${words(segment.arabic)} words`);

// ----------------------------- B. cited by number in the nine books, no English

line('');
line('B. Ḥadīth segments citing one of the nine books by number, without English');
const cited = (segment) => (segment.reference ? sunnah.parseHadithReferences(segment.reference) : []);
const unresolved = { before: [], after: [] };
for (const card of cloudCards) {
  card.segments.forEach((segment, index) => {
    if (segment.type !== 'hadith' || segment.english) return;
    const references = cited(segment);
    if (references.length === 0) return;
    (card.createdAt < NINE_BOOKS_LANDED ? unresolved.before : unresolved.after).push({ card, segment, index, references });
  });
}
const describe = ({ card, segment, index, references }) =>
  `    ${day(card.createdAt)} «${opening(card)}…» segment ${index + 1}: ${words(segment.arabic)} word(s), cites ${references.map((ref) => `${ref.collection} ${ref.number}`).join('; ')}`;
line(`  Made on or after 22 Nov (should have resolved): ${unresolved.after.length} segment(s) in ${new Set(unresolved.after.map((item) => item.card)).size} card(s)`);
for (const item of unresolved.after) line(describe(item));
line(`  Made before 22 Nov (could not have resolved then): ${unresolved.before.length} segment(s) in ${new Set(unresolved.before.map((item) => item.card)).size} card(s)`);
for (const [group, label] of [[unresolved.after, 'cited'], [unresolved.before, 'older']]) {
  for (const card of new Set(group.map((item) => item.card))) {
    if (cases.some((entry) => entry.card === cardName(card))) {
      cases.find((entry) => entry.card === cardName(card)).expected.everyHadith.citedHasEnglish = true;
      continue;
    }
    const count = group.filter((item) => item.card === card).length;
    cases.push({
      id: `${label}-${card.id.slice(-6)}`,
      kind: 'enrich',
      book: Number(card.bookId.replace('shamela-', '')),
      card: cardName(card),
      why: `Made ${day(card.createdAt)} with ${card.model}. ${count} ḥadīth segment(s) cite one of the nine books by number and show no English. Free: the stored segments through the app's lookup again.`,
      expected: { everyHadith: { citedHasEnglish: true } },
    });
  }
}

// --------------------------------------------------------- C. starter lookups

line('');
line('C. Starter lookups');
const riyad = data.books.find((path) => basename(path).startsWith('9260 '));
if (!riyad) {
  line('  no export of book 9260 in local-data/: none proposed');
} else {
  const file = await readBookFile(riyad);
  const find = (phrase, where = () => true) => {
    const wanted = arabic.normalize(phrase);
    for (const block of file.blocks) {
      if (!where(block)) continue;
      const hit = arabic.findInDisplayText(block.text, wanted);
      if (hit) return { block, written: block.text.slice(hit[0], hit[1]) };
    }
    return null;
  };
  const propose = (entry, hit, note) => {
    if (!hit) {
      line(`  not in the book: ${note}`);
      return;
    }
    cases.push({ ...entry, book: 9260, page: hit.block.pageIndex });
    line(`  ${entry.id.padEnd(22)} page ${String(hit.block.pageIndex).padEnd(5)} «${hit.written}»  ${note}`);
  };

  const withHonorific = find('أبي هريرة رضي الله عنه', (block) => block.type === 'hadith_matn');
  propose({ id: 'name-with-honorific', kind: 'biography', name: 'أبي هريرة رضي الله عنه', expected: { person: 'أبو هريرة', wholeSelection: true },
    why: 'A name selected with «رضي الله عنه» attached, as a touch selection usually takes it.' }, withHonorific, 'a name with رضي الله عنه attached');

  const kunya = find('أبو هريرة');
  propose({ id: 'kunya', kind: 'biography', name: 'أبو هريرة', expected: { person: 'أبو هريرة', wholeSelection: true },
    why: 'A kunya on its own.' }, kunya, 'a kunya');

  const longName = find('عمر بن الخطاب رضي الله عنه');
  propose({ id: 'name-full-honorific', kind: 'biography', name: 'عمر بن الخطاب رضي الله عنه', expected: { person: 'عمر بن الخطاب', wholeSelection: true },
    why: 'Five words, the most the rail offers Biography for: a full name and its honorific.' }, longName, 'a full name with its honorific (five words)');

  // «وبكتابهم» is و + ب + كتاب + هم: two prefixes, a noun, a pronoun. This
  // book does not have that word, so the first of these that it does have,
  // each the same shape, with the root a reader would look it up under.
  const AFFIXED = [
    ['وبكتابهم', 'ك ت ب'], ['وبكتبهم', 'ك ت ب'], ['وبكتابه', 'ك ت ب'], ['وبرسلهم', 'ر س ل'], ['وبرسوله', 'ر س ل'],
    ['وبقلوبهم', 'ق ل ب'], ['وبأعمالهم', 'ع م ل'], ['وبأموالهم', 'م و ل'], ['وبأنفسهم', 'ن ف س'], ['فبقلبه', 'ق ل ب'],
    ['وبقلبه', 'ق ل ب'], ['وبعمله', 'ع م ل'], ['ولرسوله', 'ر س ل'], ['ولكتابه', 'ك ت ب'], ['وبلسانه', 'ل س ن'],
  ];
  let affixed = null;
  let affixedWord = AFFIXED[0][0];
  let affixedRoot = AFFIXED[0][1];
  for (const [candidate, root] of AFFIXED) {
    // A whole word, not the start of a longer one.
    const hit = find(candidate);
    if (hit && arabic.normalize(hit.block.text).split(/\s+/).includes(arabic.normalize(candidate))) {
      [affixed, affixedWord, affixedRoot] = [hit, candidate, root];
      break;
    }
  }
  const derived = roots.rootCandidates(affixedWord).map((candidate) => candidate.root ?? candidate).slice(0, 4);
  propose({ id: 'word-affixed-dictionary', kind: 'dictionary', word: affixedWord, expected: { root: affixedRoot },
    why: `A word with two prefixes and a pronoun suffix. The app's root candidates for it, in order: ${JSON.stringify(derived)}.` }, affixed, `a word with prefixes and a suffix (root ${affixedRoot})`);
  propose({ id: 'word-affixed-meaning', kind: 'meaning', word: affixedWord, expected: { root: affixedRoot },
    why: 'The same word through Meaning (one Claude Haiku request).' }, affixed, 'the same word, Meaning (paid: one small request)');

  // Marked text. A verse, a ḥadīth and a marked name are each rendered in a
  // span of their own; a selection inside one paragraph takes its text from
  // the browser's selection, so these ask whether that text arrives whole.
  const matn = file.blocks.find((block) => block.type === 'hadith_matn' && block.hadithNumber !== null && arabic.findInDisplayText(block.text, arabic.normalize('الأعمال بالنيات')));
  propose({ id: 'word-in-matn-dictionary', kind: 'dictionary', word: 'الأعمال', expected: { root: 'ع م ل' },
    why: 'A word inside a numbered ḥadīth, which is marked text from its first word to its last.' },
  matn ? { block: matn, written: 'الأعمال' } : null, 'a word inside a ḥadīth’s matn');
  // The next word of the same ḥadīth: نيّات, whose root's wāw is assimilated
  // into the yāʾ (ن و ي). The app derives no such candidate (FOUND_ISSUES 109,
  // left for the owner), so the case is kept and explained rather than dropped.
  propose({ id: 'word-assimilated-root', kind: 'dictionary', word: 'بالنيات', expected: { root: 'ن و ي' },
    explained: 'FOUND_ISSUES 109: the root candidates have no rule for a wāw assimilated into a yāʾ (نيّة from ن و ي), so the sheet opens on ن ي ء. Recorded, not fixed: the owner decides.',
    why: 'A word whose root cannot be read off its letters.' },
  matn ? { block: matn, written: 'بالنيات' } : null, 'a word with an assimilated weak radical');

  const withVerse = file.blocks.find((block) => block.type === 'sharh' && block.text.length < 700
    && block.spans.some((span) => span.kind === 'quran' && span.start > 40 && span.end < block.text.length - 40));
  if (withVerse) {
    const verse = withVerse.spans.find((span) => span.kind === 'quran' && span.start > 40);
    const before = withVerse.text.slice(0, verse.start).trim().split(/\s+/);
    const after = withVerse.text.slice(verse.end).trim().split(/\s+/);
    const selection = `${before.slice(-6, -3).join(' ')} … ${after.slice(3, 6).join(' ')}`;
    propose({ id: 'paragraph-with-verse', kind: 'translate', selection, provider: 'gemini', model: 'gemini-3.5-flash-lite',
      expected: { wholeSelection: true, segment: { type: 'quran' }, minCoverage: 0.8 },
      why: 'A selection inside one paragraph, with a verse in the middle of it. The card must hold the verse’s words and give it its own segment.' },
    { block: withVerse, written: selection }, 'part of one paragraph, around a verse (paid: one Gemini request)');
  }

  const first = file.blocks.find((block) => block.hadithNumber !== null && arabic.parseArabicNumber(String(block.hadithNumber)) === 1);
  if (first) {
    cases.push({ id: 'hadith-tap-1', kind: 'hadith', book: 9260, number: 1, expected: { english: 'intention' },
      why: 'A tap on a numbered ḥadīth resolves to English from the imported Riyāḍ.' });
    line(`  hadith-tap-1           page ${first.pageIndex}   ḥadīth 1, a tap (expects its English)`);
  }
}

// ----------------------------------------- re-running cards against a provider

line('');
line('D. Cards run again through a provider (paid; old and new compared)');
const rerun = (card, id, provider, model, why, expected = {}) => {
  cases.push({ id, kind: 'translate', book: Number(card.bookId.replace('shamela-', '')), card: cardName(card), provider, model, why, expected });
  line(`  ${id.padEnd(22)} ${provider}/${model}  «${opening(card)}…» (${words(card.sourceText)} words)`);
};
const smallestWhole = [...new Set(whole.map((item) => item.card))].sort((a, b) => a.sourceText.length - b.sourceText.length)[0];
if (smallestWhole) {
  rerun(smallestWhole, 'rerun-part-claude', 'anthropic', smallestWhole.model,
    'A whole-ḥadīth-for-a-part card through Claude again, end to end, to see what today’s code makes of it.',
    { everyHadith: { partNotWhole: true }, minCoverage: 0.8 });
  rerun(smallestWhole, 'rerun-part-gemini', 'gemini', 'gemini-3.5-flash-lite',
    'The same selection through Gemini Flash-Lite: the ḥadīth lookup is the same code whichever provider answered.',
    { everyHadith: { partNotWhole: true }, minCoverage: 0.8 });
}
const recentUnresolved = [...new Set(unresolved.after.map((item) => item.card))].sort((a, b) => a.sourceText.length - b.sourceText.length)[0];
if (recentUnresolved && recentUnresolved !== smallestWhole) {
  rerun(recentUnresolved, 'rerun-cited-claude', 'anthropic', recentUnresolved.model,
    'A card made after 22 Nov whose cited ḥadīth showed no English, through Claude again.',
    { everyHadith: { citedHasEnglish: true }, minCoverage: 0.8 });
}
const haveBook = (card) => data.books.some((path) => basename(path).startsWith(`${card.bookId.replace('shamela-', '')} `));
const geminiCard = backup.cards.filter((card) => card.providerId === 'gemini' && card.status === 'complete' && haveBook(card)).sort((a, b) => b.sourceText.length - a.sourceText.length)[0];
if (geminiCard) {
  rerun(geminiCard, 'rerun-gemini-own', 'gemini', geminiCard.model, 'One of the Gemini cards, again on the same model, to see how far two runs of one model differ before two providers are compared.', { minCoverage: 0.8 });
}
const failed = backup.cards.find((card) => card.status === 'error');
if (failed) {
  line(`  (one card in the backup is a failed one: ${failed.providerId}/${failed.model}, ${day(failed.createdAt)}, ${failed.errorKind}: ${String(failed.error).slice(0, 90)})`);
  if (failed.providerId !== 'offline') {
    rerun(failed, 'rerun-failed-card', failed.providerId, failed.model, `This card failed on ${day(failed.createdAt)} (${failed.errorKind}). Run again to see whether it still does.`);
  }
}
// One Explain, the cheapest stored one that cited an imported work: the same
// phrase again, expected to cite the same works.
const explained = (backup.explanationCards ?? []).filter((card) => card.status === 'complete' && card.localSources.length > 0)
  .sort((a, b) => a.query.length - b.query.length)[0];
if (explained) {
  const titles = [...new Set(explained.localSources.map((source) => source.bookTitle))];
  cases.push({
    id: 'explain-again',
    kind: 'explain',
    book: Number(explained.bookId.replace('shamela-', '')),
    page: Number(/:p(\d+):/.exec(explained.startBlockId)?.[1] ?? NaN) || undefined,
    selection: explained.query,
    why: `Explain on a phrase explained on ${day(explained.createdAt)} (${explained.model}), which cited ${titles.join('، ')}. Claude with its search tools: the dearest single case here.`,
    expected: { cites: titles },
  });
  line(`  explain-again          anthropic  «${explained.query.slice(0, 50)}» (${words(explained.query)} words; cited ${titles.join('، ')})`);
}

await server.close();

// -------------------------------------------------------------- the proposal

const target = data.cases ? join(dataDir, 'cases.proposed.json') : join(dataDir, 'cases.json');
writeFileSync(target, `${JSON.stringify({
  note: 'Proposed by `npm run repro:find`. Edit freely: remove a case, change what it expects, or add your own. See the top of scripts/repro.mjs for the fields.',
  cases,
}, null, 2)}\n`);

for (const text of report) console.log(text);
const paidCases = cases.filter((entry) => ['translate', 'meaning', 'explain'].includes(entry.kind));
console.log('');
console.log(`${cases.length} case(s) proposed: ${cases.length - paidCases.length} free (lookups and re-enrichment), ${paidCases.length} that call a provider.`);
console.log(`Written to ${target}${data.cases ? ' (cases.json exists and was not touched)' : ''}.`);
