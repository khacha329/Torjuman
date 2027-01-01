// The attributes file's import, and which attributes a quotation proves
// (src/qul/attributes.ts, docs/plans/attributes.md).
//
//   npm run verify:attributes
//
// Every card here is invented. The verses are read from the muṣḥaf the app
// bundles. The tab itself is driven by scripts/verify-attributes.mjs, which the
// same command runs after this.

import { readFileSync } from 'node:fs';
import type { AttributeCard, QulEntry, QulResource } from '../src/types';
import type { StorageAdapter } from '../src/platform/storage/StorageAdapter';

const { buildQuranIndex } = await import('../src/quran/quranIndex');
const { attributesFor, attributesResource, commitAttributes, groupsInOrder, inspectAttributes, markedPieces, removeAttributes } = await import('../src/qul/attributes');
const { mushafWords } = await import('../src/lib/arabic');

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

const quran = buildQuranIndex(JSON.parse(readFileSync('public/quran/uthmani.json', 'utf8')));
const verse = (surah: number, ayah: number) => quran.textOf(surah, ayah) ?? '';
/** Words `first` to `last` of a verse, as the muṣḥaf writes them. */
const part = (surah: number, ayah: number, first: number, last: number) => {
  const words = mushafWords(verse(surah, ayah));
  return verse(surah, ayah).slice(words[first].start, words[last].end);
};

const quote = { who: 'Invented scholar', work: 'Invented book', arabic: 'قول مخترع', english: 'An invented saying.', checked: true };
const card = (key: string, verses: AttributeCard['verses'], extra: Partial<AttributeCard> = {}): AttributeCard => ({
  key, name: key, translit: key, arabic: 'مخترع', category: 'invented', meaning: `The meaning of ${key}.`, verses, hadith: [],
  groups: [
    { school: 'later_ashari', name: 'Others', quotes: [quote] },
    { school: 'athari', name: 'Second', quotes: [quote] },
    { school: 'salaf', name: 'First', quotes: [quote] },
  ],
  tafsir: [], otherReadings: 'An invented reading.', ...extra,
});
const one = card('one', [{ ref: '2:255', words: [{ ayah: '2:255', words: [[3, 4]] }] }]);
const two = card('two', [
  { ref: '2:255', words: [{ ayah: '2:255', words: [[5, 6], [22, 22]] }] },
  { ref: '112:1–2', words: [{ ayah: '112:1', words: [[3, 3]] }, { ayah: '112:2', words: [[0, 1]] }] },
]);
const file = (changes: Record<string, unknown> = {}) =>
  JSON.stringify({
    format: 'torjuman-attributes', version: 1, credit: { name: 'Invented author', site: 'example.org', url: 'https://example.org/' },
    made: '2026-01-02', mushaf: quran.edition, attributes: [one, two], ...changes,
  });
const inspect = (text: string) => inspectAttributes(text, 'invented.json', text.length, quran);

/** The store's part this module uses, in memory. */
function memory() {
  const rows = new Map<string, QulEntry>();
  const resources = new Map<string, QulResource>();
  const state = { failResource: false };
  const storage = {
    async putQulEntries(entries: QulEntry[]) { for (const entry of entries) rows.set(entry.id, entry); if (state.failResource) throw new Error('full'); },
    async putQulResource(resource: QulResource) { resources.set(resource.id, resource); },
    async listQulResources() { return [...resources.values()]; },
    async deleteQulResource(id: string) { resources.delete(id); for (const [key, row] of rows) if (row.resourceId === id) rows.delete(key); },
    async getQulEntries(id: string, keys: string[]) { return keys.flatMap((key) => rows.get(`${id}|${key}`) ?? []); },
  } as unknown as StorageAdapter;
  return { storage, rows, resources, state };
}

// ------------------------------------------------------------------ reading

const refused = (text: string) => {
  try {
    inspect(text);
    return 'read';
  } catch (error) {
    return (error as Error).message;
  }
};
const read = inspect(file());
check('a good file: what it holds', [read.file.attributes.length, read.verses, read.quotes], [2, 3, 6]);
check('not JSON', refused('{'), 'That file is not JSON.');
check('another JSON file', refused('{"cards":[]}').startsWith('That is not an attributes file.'), true);
check('another version', refused(file({ version: 2 })).includes('another version'), true);
check('another muṣḥaf: the word numbers would be wrong', refused(file({ mushaf: 'other' })).includes('another edition'), true);
check('no cards', refused(file({ attributes: [] })).includes('damaged'), true);
check('a card without its meaning', refused(file({ attributes: [{ ...one, meaning: undefined }] })).includes('damaged'), true);
check('a quote without its author', refused(file({ attributes: [{ ...one, tafsir: [{ ...quote, who: undefined }] }] })).includes('damaged'), true);
check('a note that is no text, which the sheet could not draw', refused(file({ attributes: [{ ...one, reply: {} }] })).includes('damaged'), true);
check('an author’s address that is no web page', refused(file({ credit: { name: 'x', site: 'x', url: 'javascript:alert(1)' } })).includes('damaged'), true);
const badMark = (ayah: string, words: number[][]) => refused(file({ attributes: [{ ...one, verses: [{ ref: ayah, words: [{ ayah, words }] }] }] }));
check('a word the verse does not have', badMark('112:1', [[3, 4]]), 'That attributes file marks words that verse 112:1 does not have.');
check('a word number that is no whole number', badMark('112:1', [[0.5, 1]]).includes('damaged'), true);
check('a verse the muṣḥaf does not have', badMark('112:9', [[0, 0]]), 'That attributes file marks words that verse 112:9 does not have.');

// ----------------------------------------------------------------- importing

const store = memory();
const first = await commitAttributes(store.storage, read);
check('its row: whose it is, and when it was made', [first.kind, first.credit?.name, first.madeAt, first.entryCount], ['attributes', 'Invented author', '2026-01-02', 2]);
check('  two cards, three āyāt, and the row of ḥadīth', store.rows.size, 6);
const again = await commitAttributes(store.storage, inspect(file({ attributes: [one], made: '2026-02-03' })));
check('imported again: the new one replaces the old, rows and all', [[...store.resources.keys()], store.rows.size], [[again.id], 3]);
store.state.failResource = true;
await commitAttributes(store.storage, read).catch(() => null);
check('an import that fails leaves what was there', [[...store.resources.keys()], store.rows.size], [[again.id], 3]);
store.state.failResource = false;
// As an import closed before the old copy was gone leaves it.
await store.storage.putQulResource({ ...again, id: 'older', importedAt: again.importedAt - 1 });
check('two copies: the newer is read', attributesResource(await store.storage.listQulResources())?.id, again.id);
await removeAttributes(store.storage);
check('removed: nothing is left', [store.resources.size, store.rows.size], [0, 0]);

// ------------------------------------------------------- what a quotation proves

await commitAttributes(store.storage, read);
const proven = async (reference: string, quoted: string) =>
  (await attributesFor(store.storage, await store.storage.listQulResources(), reference, quoted, quran)).map(({ card: { key }, verses }) => [
    key, ...verses.map(({ ayahKey }) => ayahKey),
  ]);
check('the whole verse: both, in the file’s order', await proven('2:255', verse(2, 255)), [['one', '2:255'], ['two', '2:255']]);
check('a part with one’s words only', await proven('2:255', part(2, 255, 0, 4)), [['one', '2:255']]);
check('a part with the second place only', await proven('2:255', part(2, 255, 20, 26)), [['two', '2:255']]);
check('another part of the verse: none', await proven('2:255', part(2, 255, 30, 36)), []);
check('half of the proving words: none', await proven('2:255', part(2, 255, 4, 5)), []);
const bare = part(2, 255, 0, 4).replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '');
check('printed without its vowels, with a footnote mark', await proven('2:255', `${bare} (١)`), [['one', '2:255']]);
check('a word printed otherwise, the proving words whole', await proven('2:255', `كلمة ${part(2, 255, 3, 4)}`), [['one', '2:255']]);
check('  and the same without them', await proven('2:255', `كلمة ${part(2, 255, 3, 3)}`), []);
check('two āyāt quoted together', await proven('112:1-112:2', `${verse(112, 1)} ${verse(112, 2)}`), [['two', '112:1', '112:2']]);
check('the second of them alone', await proven('112:2', verse(112, 2)), [['two', '112:2']]);
check('an āyah with no attribute', await proven('112:3', verse(112, 3)), []);
check('a reference that is no verse, and no words', [await proven('x', 'كلمة'), await proven('2:255', '')], [[], []]);
check('no file imported', await attributesFor(memory().storage, [], '2:255', verse(2, 255), quran), []);

// ----------------------------------------------------------- what a ḥadīth proves

const { attributesOfHadith } = await import('../src/qul/hadithAttributes');
const cited = (ref: string, arabic: string) => ({ ref, narrator: null, arabic, url: 'https://example.org/' });
const withHadith = (hadith: unknown[]) => file({ attributes: [{ ...one, hadith }, two] });
check('a file whose ḥadīth has lost its words', (() => {
  try {
    return inspect(withHadith([{ ref: 'Invented 1', narrator: null, url: '' }]));
  } catch (error) {
    return (error as Error).message;
  }
})(), 'That attributes file is damaged: a part of it is missing.');
const sayings = memory();
await commitAttributes(sayings.storage, inspect(withHadith([
  cited('Invented 1', 'جلس النجار في الورشة ⟦يصنع⟧ كرسيا كبيرا من الخشب'),
  cited('Invented 2', 'ثم ⟦ضحك⟧ رسول الله صلى الله عليه وسلم من قوله هذا كله'),
  cited('Invented 3', 'بداية مخترعة ⟦هذه كلمات كثيرة مخترعة للتجربة فقط لا غير⟧ نهاية'),
  cited('Invented 4', '⟦كلمتان⟧ اثنتان'),
])));
const said = async (text: string) => (await attributesOfHadith(sayings.storage, await sayings.storage.listQulResources(), text)).flatMap(({ hadith = [] }) => hadith.map(({ ref }) => ref));
check('the proving word with the words beside it, vowelled and in a longer text', await said('قال: النجار في الوَرْشَةِ يَصْنَعُ كُرْسِيًّا، ثم خرج'), ['Invented 1']);
check('the word alone, or in other company: none', [await said('يصنع'), await said('كان الحداد يصنع كرسيا صغيرا')], [[], []]);
check('the company without the word: none', await said('جلس النجار في الورشة'), []);
check('an act the card gives to the Prophet proves nothing', await said('ثم ضحك رسول الله ﷺ من قوله هذا كله'), []);
check('a long mark: five of its words are enough', [await said('وقال كلمات كثيرة مخترعة للتجربة فقط'), await said('وقال كلمات كثيرة مخترعة للتجربة')], [['Invented 3'], []]);
check('a ḥadīth shorter than five words: all of it', await said('وفي الدرج كلمتان اثنتان لا غير'), ['Invented 4']);
check('no file imported, or one imported before this', [
  await attributesOfHadith(memory().storage, [], 'كلمتان اثنتان'),
  await (async () => {
    const old = memory();
    await commitAttributes(old.storage, read);
    for (const id of [...old.rows.keys()]) if (id.includes('hadith-proofs')) old.rows.delete(id);
    return attributesOfHadith(old.storage, await old.storage.listQulResources(), 'كلمتان اثنتان');
  })(),
], [[], []]);

// A shared view reads the device's own resources, and must not show these.
const { ShareStorageAdapter } = await import('../src/share/ShareStorageAdapter');
const visited = memory();
await commitAttributes(visited.storage, read);
await visited.storage.putQulResource({ ...first, id: 'a-tafsir', kind: 'tafsir' });
const shared = new ShareStorageAdapter({ blocks: [], pageMeta: [], sourceBook: {}, resolved: { narrators: [], hadiths: [] } } as unknown as ConstructorParameters<typeof ShareStorageAdapter>[0], visited.storage);
check('a shared view on a device that has the file: its tafsīr, not the attributes', (await shared.listQulResources()).map(({ kind }) => kind), ['tafsir']);

// ------------------------------------------------------------------ showing

const { first: open, others } = groupsInOrder(one);
check('the Salaf first, then Ahl al-Ḥadīth; the others apart', [open.map(({ school }) => school), others.map(({ school }) => school)], [['salaf', 'athari'], ['later_ashari']]);
const pieces = markedPieces(verse(2, 255), [[22, 22], [5, 6]]);
check('the marked words, in the verse’s order', pieces.filter(({ marked }) => marked).map(({ text }) => text), [part(2, 255, 5, 6), part(2, 255, 22, 22)]);
check('  and not a letter of the verse changed', pieces.map(({ text }) => text).join(''), verse(2, 255));

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'} — ${passed}/${passed + failed} checks passed (the file and the lookup)\n`);
process.exit(failed === 0 ? 0 : 1);
