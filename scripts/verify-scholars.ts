// Which scholar a name in a paragraph means (src/qul/scholars.ts,
// docs/plans/scholars.md), and the import of their file (src/qul/scholarsFile.ts). Every sentence and every man here is invented; only
// the names of three caliphs are real, for the rule about the caliphs in a row.
//
// What the reader shows is driven by scripts/verify-scholars.mjs, which the same
// command runs after this.
//
//   npm run verify:scholars

import type { Scholar, ScholarName } from '../src/types';
import { memory } from './memoryQul';
import { buildScholarIndex, ownName, scholarsIn, scholarsOfSelection } from '../src/qul/scholars';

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

const man = (id: string, arabic: string, ...tags: string[]): Scholar => ({
  id, arabic, name: id, died: { ah: 300, ce: 912 }, school: { labels: [] }, creed: { labels: [] }, tags, note: '', teachers: [], works: [], sources: [],
});
const men = [
  man('mountain', 'صخر بن جبل الوادي (الكبير)'), man('reed', 'أبو قصب البستاني'), man('bird', 'ابن العصفور'), man('eagle', 'أنسر'),
  man('ali', 'علي بن نخلة', 'companion'), man('umar', 'عمر بن نخلة', 'companion'), man('bakr', 'أبو بكر بن نخلة', 'companion'), man('late bakr', 'أبو بكر المتأخر الجبلي'),
  man('river', 'نهر بن بحر'), man('sea', 'بحر بن نهر'), man('hasan', 'الحسن بن زهر'), man('lamp', 'المصباحي الكبير'), man('palm', 'أبو نخيل'), man('dove', 'حمامة بنت ورد'),
];
const names: ScholarName[] = [
  { text: 'الوادي', level: 'clear', men: ['mountain'] },
  { text: 'الجبلي', level: 'shared', men: ['late bakr', 'mountain'], others: true },
  { text: 'نهر', level: 'bare', men: ['river'] },
  { text: 'برهان', level: 'bare', men: ['river'] },
  { text: 'بحر', level: 'bare', men: ['sea'], after: ['رأي'], beside: ['ابن العصفور'] },
  { text: 'أنسر', level: 'clear', men: ['eagle'] },
  { text: 'المصباحي', level: 'clear', men: ['lamp'], unless: ['الزيت'] },
  { text: 'علي', level: 'bare', men: ['ali'], after: [], beside: [], then: ['أبو بكر'] },
  { text: 'عمر', level: 'bare', men: ['umar'], then: ['أبو بكر', 'علي'] },
  { text: 'أبو بكر', level: 'bare', men: ['bakr', 'late bakr'], after: [], beside: [], then: ['عمر', 'علي'] },
  { text: 'أبو قصب', level: 'clear', men: ['reed'], followed: 'him' },
  { text: 'أبو نخيل', level: 'clear', men: ['palm'] },
  { text: 'الحسن بن زهر', level: 'clear', men: ['hasan'], followed: 'another' },
  { text: 'حمامة', level: 'clear', men: ['dove'], followed: 'him' },
];
const index = buildScholarIndex(men, names);

/** What is found: the words, then the man, or «?» and everyone it may be, with «+» for others too. */
const found = (text: string) =>
  scholarsIn(text, index).map((hit) => `${text.slice(hit.start, hit.end)} = ${hit.sure ? '' : '? '}${hit.men.join(', ')}${hit.others ? ' +' : ''}`);

// Names of one man.
check('a short name', found('هذا كتاب الوادي في الطب'), ['الوادي = mountain']);
check('his full name, not listed, without the brackets of the file', found('ولد صخر بن جبل الوادي هنا'), ['صخر بن جبل الوادي = mountain']);
check('the brackets', ownName('صخر (الكبير) الوادي'), 'صخر الوادي');
check('vowels are inside the word', found('كتابُ الوَادِيِّ.'), ['الوَادِيِّ = mountain']);
check('joined letters', ['والوادي', 'للوادي', 'وللوادي', 'كالوادي', 'فبالوادي'].map((word) => found(word).length), [1, 1, 1, 1, 1]);
check('part of a longer word is not the name', found('الواديان'), []);
check('the cases of a kunya', [found('كتاب أبي قصب'), found('سألت أبا قصب')], [['أبي قصب = reed'], ['أبا قصب = reed']]);
check('«بن» for «ابن» after a word of saying, as old books print it', [found('قال بن العصفور'), found('وبن العصفور')], [['بن العصفور = bird'], ['وبن العصفور = bird']]);
check('… and not where it is somebody’s son', found('صالح بن العصفور'), []);
check('«إ» is another word than «أ», and a bare alif is either', [found('كتاب إنسر'), found('كتاب انسر')], [[], ['انسر = eagle']]);
check('a publisher', found('ط. دار ابن العصفور'), []);
check('a word that makes it unclear in the whole paragraph', [found('المصباحي يضيء'), found('المصباحي يضيء بالزيت')], [['المصباحي = lamp'], ['المصباحي = ? lamp +']]);

// Names of several.
check('several men', found('كتاب الجبلي'), ['الجبلي = ? late bakr, mountain +']);

// Another man of the same name.
check('with his own father behind it', found('قال نهر بن صالح'), []);
check('a woman’s, where the list says she stays herself', found('عن حمامة بنت ورد وعن حمامة بنت الشيخ'), ['حمامة بنت ورد = dove', 'حمامة = dove']);
check('with a first name before it', found('كتاب أحمد الوادي'), ['الوادي = ? mountain +']);
check('… but not across a comma', found('قال أحمد، الوادي'), ['الوادي = mountain']);
check('with another place before it, unless that is a title', [found('الصحراوي الوادي'), found('الإمام الوادي')], [['الوادي = ? mountain +'], ['الوادي = mountain']]);
check('a kunya with a place behind it, unless the list says he stays himself', [found('أبو نخيل الصحراوي'), found('أبو قصب الصحراوي')], [['أبو نخيل = ? palm +'], ['أبو قصب = reed']]);
check('«فلان بن فلان» with a place behind it', found('الحسن بن زهر الصحراوي'), ['الحسن بن زهر = ? hasan +']);
check('a bare name with a place behind it', [found('قال نهر الصحراوي'), found('قال نهر الذي هنا'), found('قال نهر إلى هنا')], [['نهر = ? river +'], ['نهر = river'], ['نهر = river']]);

// Names that are also words.
check('a bare name by itself is unclear', found('عبرنا نهر كبير'), ['نهر = ? river +']);
check('after a word of saying', [found('قال نهر'), found('فقال نهر'), found('خلافا لبرهان')], [['نهر = river'], ['نهر = river'], ['لبرهان = river']]);
check('… but not across a full stop', found('هكذا قال. نهر كبير'), ['نهر = ? river +']);
check('only after its own words, when it has them', [found('قال بحر'), found('رأي بحر')], [['بحر = ? sea +'], ['بحر = sea']]);
check('in a row with a settled man, both ways and on through it', found('الوادي ونهر، وعمر'), ['الوادي = mountain', 'ونهر = river', 'وعمر = umar']);
check('… only beside the names it has for that', [found('الوادي وبحر'), found('ابن العصفور وبحر')], [['الوادي = mountain', 'وبحر = ? sea +'], ['ابن العصفور = bird', 'وبحر = sea']]);
check('… and not with a word between', found('الوادي عبر نهر'), ['الوادي = mountain', 'نهر = ? river +']);
check('in a chain of narrators they are unclear', found('حدثنا الوادي قال نهر'), ['الوادي = mountain', 'نهر = ? river +']);
check('«على» is not a man', [found('سلم على عمر'), found('قال على')], [['عمر = ? umar +'], []]);
check('«لا» before it, or ﷺ behind it: no name at all', [found('لا نهر هنا'), found('نهر ﷺ'), found('نهر صلى الله عليه وسلم')], [[], [], []]);
check('﵇ behind it: a prophet, unless he is a Companion', [found('نهر ﵇'), found('علي عليه السلام')], [[], ['علي = ? ali +']]);

// Companions.
check('﵁ settles a Companion', [found('رأيت عمر ﵁'), found('رأيت عمر رضي الله عنه')], [['عمر = umar'], ['عمر = umar']]);
check('… also of two men of one name', found('بايعوا أبا بكر ﵁'), ['أبا بكر = bakr']);
check('﵀ rules the Companion out, and does not settle the other', found('كتاب أبي بكر ﵀'), ['أبي بكر = ? late bakr +']);
check('﵁ after a later man: someone else', found('نهر ﵁'), ['نهر = ? river +']);
check('a place behind the honour is the next man’s name, not his', found('عن عمر ﵁ الوادي')[0], 'عمر = umar');
check('the caliphs in a row settle each other', found('ولي أبو بكر وعمر'), ['أبو بكر = bakr', 'وعمر = umar']);
check('… but «علي وعمر» may be anyone', found('جاء علي وعمر'), ['علي = ? ali +', 'وعمر = ? umar +']);
check('… nor one with a further name behind him, or who is called a later man', [found('ولي عمر وأبو بكر الصحراوي'), found('ولي عمر وأبو بكر رحمه الله')], [
  ['عمر = umar', 'وأبو بكر = ? bakr, late bakr +'], ['عمر = umar', 'وأبو بكر = ? late bakr +'],
]);
check('two men of one name are never called settled', found('قال أبو بكر'), ['أبو بكر = ? bakr, late bakr +']);

// A selection.
const text = 'وقد نقل الوادي عن ابن العصفور ونقل ذلك الجبلي في كتاب له عن الوادي في الطب القديم';
const asked = (words: string) => {
  const start = text.indexOf(words);
  return scholarsOfSelection(text, start, start + words.length, index).map((hit) => hit.men[0]);
};
check('one word of a name, or part of it, is enough', [asked('العصفور'), asked('عصف')], [['bird'], ['bird']]);
check('a word beside a name is not the name', asked('الطب'), []);
check('the sure man first', asked('الجبلي في كتاب له عن الوادي'), ['mountain', 'late bakr']);
check('a man named twice is given once', asked('ابن العصفور ونقل ذلك الجبلي في كتاب له عن').length, 2);
check('a longer selection is a passage', asked(text), []);
check('nothing in a space or an empty text', [scholarsOfSelection(text, 3, 4, index), scholarsIn('', index)], [[], []]);

// The file.
const { bornText, commitScholars, diedText, inspectScholars, labelsText, loadScholars, teachersOf, whoText, worksOf } = await import('../src/qul/scholarsFile');
const { commitPrivate, privateResource, removePrivate } = await import('../src/qul/privateFile');
const { ShareStorageAdapter } = await import('../src/share/ShareStorageAdapter');
const work = (title: string, mark?: number) => ({ title, arabic: 'كتاب', english: '', about: '', source: 'invented', ...(mark ? { mark } : {}) });
const teacher: Scholar = { ...man('teacher', 'معلم بن كاتب'), died: { ah: 250, ce: 864 } };
const late: Scholar = { ...man('late', 'متأخر بن كاتب'), died: { ah: 400, ce: 1009, circa: true }, teachers: [{ id: 'teacher' }], school: { labels: ['First', 'Second'], how: 'changed' } };
const early: Scholar = { ...man('early', 'مبكر بن كاتب'), teachers: [{ id: 'teacher' }, { id: 'late', mark: '^' }], works: [work('sound'), work('doubted', 2), work('known', 1)] };
const file = (changes: Record<string, unknown> = {}) => JSON.stringify({
  format: 'torjuman-scholars', version: 1, credit: { name: 'Invented author', site: 'example.org', url: 'https://example.org/' }, made: '2026-01-02',
  sources: { invented: { citation: 'Invented book', url: 'https://example.org/1', covers: '' } }, scholars: [teacher, late, early],
  names: [{ text: 'المعلم', level: 'clear', men: ['teacher'] }], ...changes,
});
const inspect = (content: string) => inspectScholars(content, 'invented.json', content.length);
const refused = (content: string) => {
  try {
    inspect(content);
    return 'taken';
  } catch (error) {
    return (error as Error).message;
  }
};
check('not JSON', refused('{'), 'That file is not JSON.');
check('another file', refused(file({ format: 'torjuman-terms' })), 'That is not a scholars file. The one to choose is made by "npm run scholars".');
check('a later version', refused(file({ version: 2 })), 'That scholars file is of another version than this app reads.');
check('damaged files', [
  file({ scholars: [] }), file({ scholars: [{ ...teacher, died: undefined }] }), file({ scholars: [{ ...teacher, teachers: ['late'] }] }), file({ sources: { invented: 1 } }),
  file({ names: [{ text: 'المعلم', level: 'sure', men: ['teacher'] }] }), file({ credit: { name: 'Invented author', site: 'example.org', url: 'javascript:alert(1)' } }),
].map(refused), Array(6).fill('That scholars file is damaged: a part of it is missing.'));

const { storage, rows, resources } = memory();
check('no file: no scholars', await loadScholars(storage), null);
await commitScholars(storage, inspect(file()));
await commitScholars(storage, inspect(file({ made: '2026-02-03' })));
const loaded = await loadScholars(storage);
check('imported twice: one copy, the later', [resources.size, rows.size, [...resources.values()][0].madeAt], [1, 1, '2026-02-03']);
check('read back: the author, and a listed name', [loaded?.credit.name, loaded && scholarsIn('كتاب المعلم', loaded.index).map((hit) => hit.men[0])], ['Invented author', ['teacher']]);
check('students, the earliest first', loaded?.students.get('teacher')?.map(({ id }) => id), ['early', 'late']);
check('a teacher with an unexplained mark is not named, nor is he given a student', [teachersOf(early), loaded?.students.has('late')], [['teacher'], false]);
check('a doubted work is left out', worksOf(early).map(({ title }) => title), ['sound', 'known']);
await commitPrivate(storage, { kind: 'terms', name: '', fileName: '', byteSize: 0, entryCount: 0 }, []);
const shared = new ShareStorageAdapter({ blocks: [], pageMeta: [], sourceBook: {}, resolved: { narrators: [], hadiths: [] } } as unknown as ConstructorParameters<typeof ShareStorageAdapter>[0], storage);
check('a shared view on a device that has the file: no scholars', [await shared.listQulResources(), await loadScholars(shared)], [[], null]);
await removePrivate(storage, 'scholars');
const left = await storage.listQulResources();
check('removed: none of it is left, and the other private file stays', [privateResource(left, 'scholars'), rows.size, left.map(({ kind }) => kind)], [null, 0, ['terms']]);

// What is said of a man.
check('school and death', [whoText(teacher), whoText(late)], ['School not stated · died 250 AH / 864', 'First, then Second · died about 400 AH / 1009']);
check('a disputed label', labelsText({ labels: ['One', 'Other'], how: 'disputed' }), 'Disputed: One or Other');
const known = { ...teacher, died: { ah: 250, ce: 864, flourished: true as const } };
check('a year he was alive in is not his death, and no birth is made up', [diedText(known), bornText(known), bornText({ ...known, born: { ah: 200, ce: 815 } })], ['alive in 250 AH / 864', null, 'Born 200 AH / 815']);

console.log(`${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
