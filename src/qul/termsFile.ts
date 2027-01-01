import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import type { QulResource, ResourceCredit, TermCard } from '../types';
import { PrivateFileError, commitPrivate, isCredit, isRecord, isText, privateResource } from './privateFile';
import { buildTermIndex, type TermIndex } from './terms';

// The private file of technical terms: its import, and the glossary as the
// reader holds it (docs/plans/terms.md). Made on the PC by `npm run terms`,
// never in the repository.

interface TermsFile {
  format: 'torjuman-terms';
  version: 1;
  credit: ResourceCredit;
  made: string;
  terms: TermCard[];
}

export interface TermsInspection {
  file: TermsFile;
  fileName: string;
  byteSize: number;
}

const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText);

const isQuote = (value: unknown): boolean =>
  isRecord(value) && [value.arabic, value.english, value.source, value.url].every(isText);

const isCard = (value: unknown): value is TermCard =>
  isRecord(value) &&
  [value.key, value.arabic, value.translit, value.literal, value.meaning, value.field].every(isText) &&
  isQuote(value.definition) && Array.isArray(value.more) && value.more.every(isQuote) &&
  isTexts(value.related) && isTexts(value.opposite) &&
  isRecord(value.spellings) && isTexts(value.spellings.clear) && isTexts(value.spellings.everyday) &&
  (value.spellings.unless === undefined || isTexts(value.spellings.unless));

/** Read a file and say what it holds. Nothing is written. */
export function inspectTerms(text: string, fileName: string, byteSize: number): TermsInspection {
  let root: unknown;
  try {
    root = JSON.parse(text);
  } catch {
    throw new PrivateFileError('That file is not JSON.');
  }
  if (!isRecord(root) || root.format !== 'torjuman-terms') {
    throw new PrivateFileError('That is not a terms file. The one to choose is made by "npm run terms".');
  }
  if (root.version !== 1) {
    throw new PrivateFileError('That terms file is of another version than this app reads.');
  }
  if (!isCredit(root.credit) || !isText(root.made) || !Array.isArray(root.terms) || root.terms.length === 0 || !root.terms.every(isCard)) {
    throw new PrivateFileError('That terms file is damaged: a part of it is missing.');
  }
  return { file: root as unknown as TermsFile, fileName, byteSize };
}

/** All the cards in one row: the reader needs every spelling to know a selected word. */
const TERMS_KEY = 'terms';

export async function commitTerms(storage: StorageAdapter, { file, fileName, byteSize }: TermsInspection): Promise<QulResource> {
  return commitPrivate(
    storage,
    { kind: 'terms', name: `Technical terms (${file.credit.name})`, fileName, byteSize, entryCount: file.terms.length, credit: file.credit, madeAt: file.made },
    [{ key: TERMS_KEY, value: { t: 'terms', cards: file.terms } }],
  );
}

/** The glossary in memory. */
export interface TermGlossary {
  cards: Map<string, TermCard>;
  index: TermIndex;
  credit: ResourceCredit;
}

/** The imported glossary, or null where there is none. */
export async function loadTermGlossary(storage: StorageAdapter): Promise<TermGlossary | null> {
  const resource = privateResource(await storage.listQulResources(), 'terms');
  if (!resource?.credit) return null;
  const row = await storage.getQulEntry(resource.id, TERMS_KEY);
  if (row?.value.t !== 'terms') return null;
  const { cards } = row.value;
  return { cards: new Map(cards.map((card) => [card.key, card])), index: buildTermIndex(cards), credit: resource.credit };
}
