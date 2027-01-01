// Which technical term a selected word is (src/qul/terms.ts), and the import of
// their file (src/qul/termsFile.ts, docs/plans/terms.md). Every term and
// sentence here is invented. What the reader shows is driven by
// scripts/verify-terms.mjs, which the same command runs after this.
//
//   npm run verify:terms

import type { TermCard, TermSpellings } from '../src/types';
import { memory } from './memoryQul';

const { buildTermIndex, searchTerms, termsIn, termsInOrder, termsOfSelection } = await import('../src/qul/terms');

let failed = 0;
let passed = 0;
function check(what: string, found: unknown, wanted: unknown) {
  if (JSON.stringify(found) === JSON.stringify(wanted)) {
    passed++;
    return;
  }
  failed++;
  console.log(`✗ ${what}\n    wanted ${JSON.stringify(wanted)}\n    found  ${JSON.stringify(found)}`);
}

const quote = { arabic: 'قول مخترع', english: 'An invented saying.', source: 'Invented book', url: 'https://example.org/', checked: true };
const card = (key: string, spellings: TermSpellings): TermCard => ({
  key, arabic: key, translit: key, literal: key, meaning: key, field: 'invented', definition: quote, more: [], related: [], opposite: [], spellings,
});
const index = buildTermIndex([
  card('pencil', { clear: ['القلم', 'قلم الرصاص'], everyday: ['قلم'] }),
  card('blue pencil', { clear: ['القلم الأزرق'], everyday: [] }),
  card('reason', { clear: [], everyday: ['علة', 'العلة'] }),
  card('tie', { clear: ['التقليد'], everyday: [], unless: ['الغنم'] }),
  card('house', { clear: ['بيت مسكون'], everyday: [] }),
]);

/** What is found, as [key, level, the words]. */
const found = (text: string) => termsIn(text, index).map((hit) => [hit.key, hit.level, text.slice(hit.start, hit.end)]);

check('a clear word', found('كتبت القلم هنا'), [['pencil', 'clear', 'القلم']]);
check('an everyday word', found('هذا قلم جديد'), [['pencil', 'everyday', 'قلم']]);
check('the longest spelling wins', found('رأيت القلم الأزرق اليوم'), [['blue pencil', 'clear', 'القلم الأزرق']]);
check('a clear phrase holds its everyday word', found('اشتريت قلم الرصاص'), [['pencil', 'clear', 'قلم الرصاص']]);
check('vowels, tatweel and hamza do not matter, and are inside the word', found('رَأَيْتُ القَـلَمَ الازرقَ.'), [['blue pencil', 'clear', 'القَـلَمَ الازرقَ']]);
check('joined letters', ['والقلم', 'بالقلم', 'فبالقلم', 'كالقلم', 'للقلم', 'وللقلم'].map((word) => found(word)[0]?.[2]), ['والقلم', 'بالقلم', 'فبالقلم', 'كالقلم', 'للقلم', 'وللقلم']);
check('too short once a letter is off: «فعلة» is not «علة»', found('وكل فعلة منه'), []);
check('the same word with its article and a joined letter', found('فالعلة واضحة'), [['reason', 'everyday', 'فالعلة']]);
check('part of a longer word is not the word', found('القلمان والأقلام'), []);
check('punctuation beside a word', found('«القلم»، (القلم)').length, 2);
check('a word that rules the clear sense out', found('التقليد في الغنم'), [['tie', 'everyday', 'التقليد']]);
check('… also with a joined letter', found('التقليد للغنم'), [['tie', 'everyday', 'التقليد']]);
check('… and not without it', found('التقليد في العلم'), [['tie', 'clear', 'التقليد']]);
check('nothing in an empty text', found(''), []);

const text = 'كتب بالقلم الأزرق علة القلم في بيت مسكون بعيد عن الناس';
const asked = (words: string) => {
  const start = text.indexOf(words);
  return termsOfSelection(text, start, start + words.length, index).map((hit) => hit.key);
};
check('one word of a phrase finds the phrase', asked('الأزرق'), ['blue pencil']);
check('part of a word is enough', asked('قلم الأز'), ['blue pencil']);
check('the clear term comes before the everyday one', asked('علة القلم'), ['pencil', 'reason']);
check('a word beside a term is not the term', asked('بعيد'), []);
check('a space alone asks nothing', termsOfSelection(text, 3, 4, index), []);
check('five words may ask', asked('القلم في بيت مسكون بعيد'), ['pencil', 'house']);
check('six words are a passage', asked('القلم في بيت مسكون بعيد عن'), []);
check('a term twice is given once', termsOfSelection('القلم والقلم', 0, 12, index).length, 1);

// The file.
const { commitTerms, inspectTerms, loadTermGlossary } = await import('../src/qul/termsFile');
const { commitPrivate, privateResource, removePrivate } = await import('../src/qul/privateFile');
const { ShareStorageAdapter } = await import('../src/share/ShareStorageAdapter');
const term = card('pencil', { clear: ['القلم'], everyday: ['قلم'] });
const file = (changes: Record<string, unknown> = {}) => JSON.stringify({
  format: 'torjuman-terms', version: 1, credit: { name: 'Invented author', site: 'example.org', url: 'https://example.org/' }, made: '2026-01-02', terms: [term], ...changes,
});
const inspect = (content: string) => inspectTerms(content, 'invented.json', content.length);
const refused = (content: string) => {
  try {
    inspect(content);
    return 'taken';
  } catch (error) {
    return (error as Error).message;
  }
};
const DAMAGED = 'That terms file is damaged: a part of it is missing.';
check('not JSON', refused('{'), 'That file is not JSON.');
check('another file', refused(file({ format: 'torjuman-attributes' })), 'That is not a terms file. The one to choose is made by "npm run terms".');
check('a later version', refused(file({ version: 2 })), 'That terms file is of another version than this app reads.');
check('damaged files', [
  file({ terms: [] }), file({ credit: { name: 'Invented author', site: 'example.org', url: 'javascript:alert(1)' } }),
  file({ terms: [{ ...term, meaning: undefined }] }), file({ terms: [{ ...term, spellings: { clear: ['القلم'] } }] }), file({ terms: [{ ...term, definition: { arabic: 'قول' } }] }),
].map(refused), Array(5).fill(DAMAGED));
check('a whole file', refused(file()), 'taken');

const { storage, rows, resources } = memory();
check('no file: no glossary', await loadTermGlossary(storage), null);
await commitTerms(storage, inspect(file()));
await commitTerms(storage, inspect(file({ made: '2026-02-03' })));
const loaded = await loadTermGlossary(storage);
check('imported twice: one copy, the later', [resources.size, rows.size, [...resources.values()][0].madeAt], [1, 1, '2026-02-03']);
check('the glossary read back: its author, and its spellings', [loaded?.credit.name, loaded && termsIn('هذا القلم', loaded.index).map((hit) => loaded.cards.get(hit.key)?.translit)], ['Invented author', ['pencil']]);
await commitPrivate(storage, { kind: 'attributes', name: '', fileName: '', byteSize: 0, entryCount: 0 }, []);
const shared = new ShareStorageAdapter({ blocks: [], pageMeta: [], sourceBook: {}, resolved: { narrators: [], hadiths: [] } } as unknown as ConstructorParameters<typeof ShareStorageAdapter>[0], storage);
check('a shared view on a device that has the file: no glossary', [await shared.listQulResources(), await loadTermGlossary(shared)], [[], null]);
await removePrivate(storage, 'terms');
const left = await storage.listQulResources();
check('removed: none of it is left, and the other private file stays', [privateResource(left, 'terms'), rows.size, left.map(({ kind }) => kind)], [null, 0, ['attributes']]);

// The list of all terms.
const listed = (translit: string, literal: string, arabic: string) => ({ ...card(translit, { clear: [arabic], everyday: [] }), literal });
const list = [listed('misṭara', 'a ruler, for lines', 'المسطرة'), listed('al-Qalam al-azraq', 'the blue pen', 'القلم الأزرق'), listed('ʿamal', 'work', 'العَمَل')];
const sought = (query: string) => searchTerms(list, query).map((term) => term.translit);
check('in order, the article and the ʿayn left out', termsInOrder(list).map((term) => term.translit), ['ʿamal', 'misṭara', 'al-Qalam al-azraq']);
check('nothing typed: all', sought('  ').length, 3);
check('a name without its dots, its ʿayn or its hyphen', [sought('mistara'), sought('AMAL'), sought('qalam al azraq')], [['misṭara'], ['ʿamal'], ['al-Qalam al-azraq']]);
check('words of the meaning, in any order', sought('pen blue'), ['al-Qalam al-azraq']);
check('Arabic, without its article, vowels or hamza', [sought('مسطره'), sought('عمل'), sought('الازرق')], [['misṭara'], ['ʿamal'], ['al-Qalam al-azraq']]);
check('not the explanation, and nothing for no match', [searchTerms([{ ...list[0], meaning: 'wood' }], 'wood').length, sought('blue ruler')], [0, []]);

// What the rail offers.
const { actionsFor } = await import('../src/ui/reader/selectionActions');
const offered = (singleWord: boolean, level: 'clear' | 'everyday' | null, dictionaryAvailable: boolean) =>
  actionsFor({ singleWord, shortSelection: true }, { readOnly: true, busy: false, dictionaryAvailable, meaningAvailable: false, biographyAvailable: true, term: level })
    .filter(({ group }) => group === 'word').map(({ id, state }) => `${id} ${state}`);
check('a word that is no term: as before', [offered(true, null, true), offered(true, null, false), offered(false, null, true)], [['dictionary ready'], ['dictionary unavailable'], []]);
check('a clear term: a button of its own', [offered(true, 'clear', true), offered(false, 'clear', true)], [['term ready', 'dictionary ready'], ['term ready']]);
check('an everyday word: under the dictionary, also with none imported, or of two words', [offered(true, 'everyday', false), offered(false, 'everyday', false)], [['dictionary ready'], ['dictionary ready']]);

console.log(`${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
