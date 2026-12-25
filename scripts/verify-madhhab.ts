// The madhhab names (src/madhhab/): the rule that finds them, one case or more
// for each line of docs/plans/madhhab-colours.md, "Names"; which books are
// offered them; and how they are cut into the reader's text
// (ui/reader/annotations.ts).
//
//   npm run verify:madhhab
//
// Every text here is invented for the check: nothing is copied from a book.
// Needs no fixture and no network, so it runs anywhere. How they look, and
// that taps and selection are as before, is `npm run verify:madhhab-reader`.

import type { StorageAdapter } from '../src/platform/storage/StorageAdapter';
import type { EntityRange, InlineSpan, MarkRange } from '../src/types';

const { madhhabNames } = await import('../src/madhhab/names');
const { madhhabNamesOffer, readMadhhabNames, writeMadhhabNames } = await import('../src/madhhab/shownNames');
const { classesFor, flattenAnnotations, madhhabClassFor } = await import('../src/ui/reader/annotations');
const { exportDevice, restoreDevice } = await import('../src/library/deviceTransfer');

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

const M = 'maliki';
const H = 'hanafi';
const B = 'hanbali';
const S = 'shafii';

// --- Names ----------------------------------------------------------------------
const names = (text: string, spans: InlineSpan[] = []) => madhhabNames(text, spans).map(({ start, end, school }) => `${text.slice(start, end)} ${school}`);
check('the five names', names('الحنفية والمالكية، الشافعية. الحنابلة (الأحناف)'), [`الحنفية ${H}`, `والمالكية ${M}`, `الشافعية ${S}`, `الحنابلة ${B}`, `الأحناف ${H}`]);
check('joined forms, prefix included', names('وللمالكية رأي، للحنفية كالشافعية فالحنابلة'), [`وللمالكية ${M}`, `للحنفية ${H}`, `كالشافعية ${S}`, `فالحنابلة ${B}`]);
check('clear misprints', names('الماكية والخنابلة والشاقعية الحنفيةن'), [`الماكية ${M}`, `والخنابلة ${B}`, `والشاقعية ${S}`, `الحنفيةن ${H}`]);
check('vowels are part of the word', names('عِنْدَ الْحَنَفِيَّةِ رأي'), [`الْحَنَفِيَّةِ ${H}`]);
check('a dash drawn as a tatweel is not', names('الشافعيةـ قالوا'), [`الشافعية ${S}`]);
check('people, single forms and the bare word', names('مالك وأبو حنيفة والشافعي وأحمد، والحنبلي والمالكي، حنفية ومذهب شافعي'), []);
check('words one letter away', names('المالية والملكية والأصناف والكافية'), []);
check('a man called Ibn al-Ḥanafiyya, and the religion of Abraham', names('محمد بن الحنفية وابن الحنفية على الملة الحنيفية وبالملة الحنيفية للملة الحنيفية والشريعة الحنيفية، الحنيفية السمحة'), []);
const verse = 'قرأ (كلام فيه الحنفية) ثم سأل الحنفية';
check('a name inside a verse', names(verse, [{ start: 4, end: 22, kind: 'quran' }]), [`الحنفية ${H}`]);
check('and the one outside it is the one kept', madhhabNames(verse, [{ start: 4, end: 22, kind: 'quran' }]).map(({ start }) => start), [verse.lastIndexOf('الحنفية')]);

// --- Which books, and the switch ---------------------------------------------------
check('the tested book from turath is offered them', madhhabNamesOffer({ shamelaId: 9849, source: 'turath' }), 'offered');
check('  from Shamela, it is not', madhhabNamesOffer({ shamelaId: 9849, source: 'shamela' }), 'not-from-turath');
check('  nor imported before the source was recorded', madhhabNamesOffer({ shamelaId: 9849 }), 'not-from-turath');
check('another book is not, from turath either', madhhabNamesOffer({ shamelaId: 9850, source: 'turath' }), 'not-tested');

function fakeLocal(entries: Record<string, string> = {}) {
  const items = new Map(Object.entries(entries));
  return {
    items,
    keys: () => [...items.keys()],
    get: (key: string) => items.get(key) ?? null,
    set: (key: string, value: string) => void items.set(key, value),
    remove: (key: string) => void items.delete(key),
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}
const KEY = 'shamela-reader.madhhab-names.';
const local = fakeLocal();
check('off until it is turned on', readMadhhabNames('a', local), false);
writeMadhhabNames('a', true, local);
check('on, for that book only', [readMadhhabNames('a', local), readMadhhabNames('b', local), [...local.items]], [true, false, [[`${KEY}a`, 'on']]]);
writeMadhhabNames('a', false, local);
check('off again leaves no entry', [readMadhhabNames('a', local), local.items.size], [false, 0]);
const refuses = { getItem: () => { throw new Error('refused'); }, setItem: () => { throw new Error('refused'); }, removeItem: () => { throw new Error('refused'); } };
writeMadhhabNames('a', true, refuses);
check('storage that refuses is off, not an error', readMadhhabNames('a', refuses), false);

// A whole-tablet transfer makes the receiving tablet show each book as the sender did.
const emptyTablet = {
  schemaVersion: 1,
  listStoreNames: () => ['books'],
  countStoreRows: async () => 0,
  readStoreRows: async () => ({ rows: [], lastKey: undefined }),
  clearAllStores: async () => undefined,
  putStoreRows: async () => undefined,
} as unknown as StorageAdapter;
const sender = fakeLocal({ [`${KEY}sent`]: 'on', 'shamela-reader.reading-mode.sent': 'reading' });
const receiver = fakeLocal({ [`${KEY}only-here`]: 'on', 'shamela-reader.reading-mode.only-here': 'reading', 'shamela-reader.other': 'kept' });
await restoreDevice(await exportDevice(emptyTablet, { includeApiKeys: false, local: sender }), emptyTablet, { local: receiver });
check('a transfer brings the sender’s switches and clears this tablet’s own', [...receiver.items.keys()].sort(), [
  `${KEY}sent`, 'shamela-reader.other', 'shamela-reader.reading-mode.sent',
]);

// --- In the reader's text ----------------------------------------------------------
const cut = (text: string, layers: Partial<Parameters<typeof flattenAnnotations>[1]> = {}) =>
  flattenAnnotations(text.length, { spans: [], entities: [], marks: [], names: madhhabNames(text, layers.spans), ...layers });
const NAMED = 'عند الْمَالِكِيَّةِ والحنفية كلام';
const drawn = (text: string, segments: ReturnType<typeof cut>) =>
  segments.filter((segment) => segment.school).map((segment) => `${text.slice(segment.start, segment.end)} ${madhhabClassFor(segment)}`);
check('each name is one piece, vowels in it', drawn(NAMED, cut(NAMED)), [
  'الْمَالِكِيَّةِ madhhab-name madhhab-name-maliki', 'والحنفية madhhab-name madhhab-name-hanafi',
]);
check('the pieces are the text, unchanged', cut(NAMED).map((segment) => NAMED.slice(segment.start, segment.end)).join(''), NAMED);
check('without the switch there is no cut', flattenAnnotations(NAMED.length, { spans: [], entities: [], marks: [] }).length, 1);
const all = { start: 0, end: NAMED.length };
const read = [{ ...all, blockId: 'x', mark: { kind: 'read', scope: 'block' } }] as unknown as MarkRange[];
check('a read mark keeps its class, and the name has its own', cut(NAMED, { marks: read }).map((segment) => [classesFor(segment), madhhabClassFor(segment) !== null]), [
  ['mark-read', false], ['mark-read', true], ['mark-read', false], ['mark-read', true], ['mark-read', false],
]);
const middle = NAMED.indexOf('الْمَالِكِيَّةِ') + 5;
const halved = cut(NAMED, { highlight: [middle, middle + 4] });
check('a search hit inside a name splits it, and every piece is the name’s', halved.filter((segment) => segment.school === 'maliki').map((segment) => segment.highlighted), [false, true, false]);
const found = (type: string) => [{ ...all, blockId: 'x', entity: { id: 'e', type } }] as unknown as EntityRange[];
check('in a verse found by its words the name is plain', drawn(NAMED, cut(NAMED, { entities: found('quran') })), []);
check('in a ḥadīth it is coloured', drawn(NAMED, cut(NAMED, { entities: found('hadith') })).length, 2);

console.log(`${failed === 0 ? '✓' : '✗'} madhhab names: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
