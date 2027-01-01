import { mushafWords } from '../lib/arabic';
import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import type { QuranIndex } from '../quran/quranIndex';
import type {
  AttributeCard,
  AttributeQuote,
  AttributesForAyah,
  HadithProof,
  QulEntry,
  QulResource,
  ResourceCredit,
  WordRun,
} from '../types';
import { PrivateFileError, commitPrivate, isCredit, isRecord, isText, privateResource, removePrivate } from './privateFile';

// Allah's attributes: the private file's import, and what a quoted verse
// proves (docs/plans/attributes.md).
//
// The file is made on the PC by `npm run attributes` and is never in the
// repository. How it is kept is privateFile.ts's. Looking an āyah up is a keyed
// read, with no model and no network.

interface AttributesFile {
  format: 'torjuman-attributes';
  version: 1;
  credit: ResourceCredit;
  made: string;
  mushaf: string;
  attributes: AttributeCard[];
}

export interface AttributesInspection {
  file: AttributesFile;
  fileName: string;
  byteSize: number;
  verses: number;
  quotes: number;
}

const isOptionalText = (value: unknown) => value === undefined || isText(value);

const isQuote = (value: unknown): value is AttributeQuote =>
  isRecord(value) && isText(value.who) && isText(value.work) && isText(value.arabic) && isText(value.english) &&
  [value.url, value.place, value.died, value.note, value.explains].every(isOptionalText);

const isVerse = (value: unknown): boolean =>
  isRecord(value) && isText(value.ref) && Array.isArray(value.words) &&
  value.words.every((entry) => isRecord(entry) && isText(entry.ayah) && Array.isArray(entry.words) && entry.words.every((run) => Array.isArray(run) && run.length === 2 && run.every(Number.isInteger)));

const isHadith = (value: unknown): boolean =>
  isRecord(value) && [value.ref, value.arabic, value.url].every(isText) && (value.narrator === null || isText(value.narrator));

const isCard = (value: unknown): value is AttributeCard =>
  isRecord(value) && [value.key, value.name, value.arabic, value.meaning, value.otherReadings].every(isText) &&
  [value.reply, value.sharedQuotes].every(isOptionalText) &&
  Array.isArray(value.verses) && Array.isArray(value.hadith) &&
  value.verses.every(isVerse) && value.hadith.every(isHadith) &&
  Array.isArray(value.groups) &&
  value.groups.every((group) => isRecord(group) && isText(group.school) && isText(group.name) && Array.isArray(group.quotes) && group.quotes.every(isQuote)) &&
  Array.isArray(value.tafsir) && value.tafsir.every(isQuote);

/** Read a file and say what it holds. Nothing is written. */
export function inspectAttributes(text: string, fileName: string, byteSize: number, quran: QuranIndex): AttributesInspection {
  let root: unknown;
  try {
    root = JSON.parse(text);
  } catch {
    throw new PrivateFileError('That file is not JSON.');
  }
  if (!isRecord(root) || root.format !== 'torjuman-attributes') {
    throw new PrivateFileError('That is not an attributes file. The one to choose is made by "npm run attributes".');
  }
  if (root.version !== 1) {
    throw new PrivateFileError('That attributes file is of another version than this app reads.');
  }
  // The marks are word numbers in one text, so another edition would put them on other words.
  if (root.mushaf !== quran.edition) {
    throw new PrivateFileError('That attributes file was made for another edition of the muṣḥaf than the one in this app.');
  }
  const { credit, attributes } = root;
  if (!isCredit(credit) || !isText(root.made) || !Array.isArray(attributes) || attributes.length === 0 || !attributes.every(isCard)) {
    throw new PrivateFileError('That attributes file is damaged: a part of it is missing.');
  }
  const cards: AttributeCard[] = attributes;
  for (const card of cards) {
    for (const { ayah, words } of card.verses.flatMap((verse) => verse.words)) {
      const [surah, number] = ayah.split(':').map(Number);
      const count = mushafWords(quran.textOf(surah, number) ?? '').length;
      if (!words.every(([first, last]) => first >= 0 && first <= last && last < count)) {
        throw new PrivateFileError(`That attributes file marks words that verse ${ayah} does not have.`);
      }
    }
  }
  return {
    file: root as unknown as AttributesFile,
    fileName,
    byteSize,
    verses: cards.reduce((sum, card) => sum + card.verses.length, 0),
    quotes: cards.reduce((sum, card) => sum + card.tafsir.length + card.groups.reduce((inner, group) => inner + group.quotes.length, 0), 0),
  };
}

const cardKey = (key: string) => `attribute:${key}`;
const ayahEntryKey = (ayah: string) => `ayah:${ayah}`;

/** The row that holds every card's ḥadīth (hadithAttributes.ts). */
export const HADITH_PROOFS_KEY = 'hadith-proofs';

/** The cards, the āyah index over them, and their ḥadīth in one row. */
function rowsOf(cards: AttributeCard[]): Pick<QulEntry, 'key' | 'value'>[] {
  const byAyah = new Map<string, AttributesForAyah>();
  for (const card of cards) {
    for (const { ayah, words } of card.verses.flatMap((verse) => verse.words)) {
      const row = byAyah.get(ayah) ?? { t: 'attributes-for-ayah' as const, marks: [] };
      const same = row.marks.find((mark) => mark.key === card.key);
      if (same) same.words.push(...words);
      else row.marks.push({ key: card.key, words: [...words] });
      byAyah.set(ayah, row);
    }
  }
  return [
    ...cards.map((card) => ({ key: cardKey(card.key), value: { t: 'attribute' as const, card } })),
    { key: HADITH_PROOFS_KEY, value: { t: 'hadith-proofs', proofs: cards.flatMap((card) => card.hadith.map((hadith) => ({ ...hadith, key: card.key }))) } },
    ...[...byAyah].map(([ayah, value]) => ({ key: ayahEntryKey(ayah), value })),
  ];
}

export const attributesResource = (resources: QulResource[]) => privateResource(resources, 'attributes');

export const removeAttributes = (storage: StorageAdapter) => removePrivate(storage, 'attributes');

/** Write an inspected file, replacing an earlier one (privateFile.ts). */
export async function commitAttributes(storage: StorageAdapter, { file, fileName, byteSize }: AttributesInspection): Promise<QulResource> {
  return commitPrivate(
    storage,
    { kind: 'attributes', name: `Allah’s attributes (${file.credit.name})`, fileName, byteSize, entryCount: file.attributes.length, credit: file.credit, madeAt: file.made },
    rowsOf(file.attributes),
  );
}

// ------------------------------------------------------------------ lookup

/** An attribute that a quotation, or a ḥadīth, proves. */
export interface ProvenAttribute {
  card: AttributeCard;
  credit: ResourceCredit;
  /** The āyāt of the quotation that prove it, each with its proving words. */
  verses: { ayahKey: string; words: WordRun[] }[];
  /** For a ḥadīth, the card's own that prove it. */
  hadith?: HadithProof[];
}

/**
 * Which proving words a quotation holds.
 *
 * A book often quotes another part of the verse, and then the attribute is not
 * its subject. The quotation's letters are found in the āyāt it is from, and a
 * mark counts when all its words fall inside. Where they are not found in one
 * run (a word printed otherwise, a gap), the mark's own words are looked for in
 * the quotation, whole words and in order. A word the verse repeats counts at
 * every place it has: which one is quoted cannot be told from a few letters.
 */
function marksQuoted(ayat: { ayahKey: string; text: string }[], quoted: string): (ayahKey: string, run: WordRun) => boolean {
  const spans = new Map<string, { from: number; to: number; folded: string }[]>();
  let corpus = '';
  for (const { ayahKey, text } of ayat) {
    spans.set(ayahKey, mushafWords(text).map(({ folded }) => {
      const from = corpus.length;
      corpus += folded;
      return { from, to: corpus.length, folded };
    }));
  }
  const words = mushafWords(quoted).map((word) => word.folded).filter(Boolean);
  const letters = words.join('');
  const found: { from: number; to: number }[] = [];
  for (let at = letters === '' ? -1 : corpus.indexOf(letters); at !== -1; at = corpus.indexOf(letters, at + 1)) {
    found.push({ from: at, to: at + letters.length });
  }
  const spaced = ` ${words.join(' ')} `;
  return (ayahKey, [first, last]) => {
    const marked = spans.get(ayahKey)?.slice(first, last + 1) ?? [];
    if (marked.length === 0) return false;
    if (found.length > 0) return found.some(({ from, to }) => from <= marked[0].from && marked[marked.length - 1].to <= to);
    const run = marked.map((word) => word.folded).filter(Boolean).join(' ');
    return run !== '' && spaced.includes(` ${run} `);
  };
}

/**
 * The attributes a quotation proves, in the file's order: those whose proving
 * words are among the words quoted.
 */
export async function attributesFor(
  storage: StorageAdapter,
  resources: QulResource[],
  reference: string,
  quoted: string,
  quran: QuranIndex,
): Promise<ProvenAttribute[]> {
  const resource = attributesResource(resources);
  const range = quran.flatRangeOf(reference);
  if (!resource?.credit || !range) return [];

  const ayat = Array.from({ length: range[1] - range[0] + 1 }, (_, index) => {
    const { surah, ayah } = quran.refAt(range[0] + index);
    return { ayahKey: `${surah}:${ayah}`, text: quran.textOf(surah, ayah) ?? '' };
  });
  const rows = new Map((await storage.getQulEntries(resource.id, ayat.map(({ ayahKey }) => ayahEntryKey(ayahKey)))).map((row) => [row.key, row.value]));
  const isQuoted = marksQuoted(ayat, quoted);

  const proven = new Map<string, ProvenAttribute['verses']>();
  for (const { ayahKey } of ayat) {
    const row = rows.get(ayahEntryKey(ayahKey));
    if (row?.t !== 'attributes-for-ayah') continue;
    for (const { key, words } of row.marks) {
      if (!words.some((run) => isQuoted(ayahKey, run))) continue;
      proven.set(key, [...(proven.get(key) ?? []), { ayahKey, words }]);
    }
  }
  if (proven.size === 0) return [];

  const cards = new Map((await storage.getQulEntries(resource.id, [...proven.keys()].map(cardKey))).map((row) => [row.key, row.value]));
  return [...proven].flatMap(([key, verses]) => {
    const record = cards.get(cardKey(key));
    return record?.t === 'attribute' && resource.credit ? [{ card: record.card, credit: resource.credit, verses }] : [];
  });
}

/** The schools whose quotes come first; the rest are the other readings. */
const FIRST_SCHOOLS = ['salaf', 'athari'];

/** A card's quotes as they are shown: the Salaf and Ahl al-Ḥadīth, then the others. */
export function groupsInOrder(card: AttributeCard): { first: AttributeCard['groups']; others: AttributeCard['groups'] } {
  return {
    first: FIRST_SCHOOLS.flatMap((school) => card.groups.filter((group) => group.school === school)),
    others: card.groups.filter((group) => !FIRST_SCHOOLS.includes(group.school)),
  };
}

/** A text cut at its marked words, for highlighting them. */
export function markedPieces(text: string, runs: WordRun[]): { text: string; marked: boolean }[] {
  const words = mushafWords(text);
  const pieces: { text: string; marked: boolean }[] = [];
  let at = 0;
  for (const [first, last] of [...runs].sort((a, b) => a[0] - b[0])) {
    if (!words[first] || !words[last] || words[first].start < at) continue;
    if (words[first].start > at) pieces.push({ text: text.slice(at, words[first].start), marked: false });
    pieces.push({ text: text.slice(words[first].start, words[last].end), marked: true });
    at = words[last].end;
  }
  if (at < text.length) pieces.push({ text: text.slice(at), marked: false });
  return pieces;
}
