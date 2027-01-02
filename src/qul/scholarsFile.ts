import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import type { QulResource, ResourceCredit, Scholar, ScholarLabels, ScholarName, ScholarSource, ScholarWork, ScholarYear } from '../types';
import { PrivateFileError, commitPrivate, isCredit, isRecord, isText, privateResource } from './privateFile';
import { buildScholarIndex, type ScholarIndex } from './scholars';

// The private file of scholars: its import, and the scholars as the reader
// holds them (docs/plans/scholars.md). Made on the PC by `npm run scholars`,
// never in the repository.

interface ScholarsFile {
  format: 'torjuman-scholars';
  version: 1;
  credit: ResourceCredit;
  made: string;
  sources: Record<string, ScholarSource>;
  scholars: Scholar[];
  names: ScholarName[];
}

export interface ScholarsInspection {
  file: ScholarsFile;
  fileName: string;
  byteSize: number;
}

const isListOf = (value: unknown, each: (item: unknown) => boolean): boolean => Array.isArray(value) && value.every(each);
const isTexts = (value: unknown): boolean => isListOf(value, isText);
const isMissingOr = (value: unknown, each: (item: unknown) => boolean): boolean => value === undefined || each(value);

const isYear = (value: unknown): boolean => isRecord(value) && typeof value.ah === 'number' && typeof value.ce === 'number';
const isLabels = (value: unknown): boolean => isRecord(value) && isTexts(value.labels);
const isWork = (value: unknown): boolean => isRecord(value) && [value.title, value.arabic, value.english, value.about, value.source].every(isText);
const isSide = (value: unknown): boolean => isRecord(value) && [value.label, value.claim, value.citation].every(isText);
const isDispute = (value: unknown): boolean => isRecord(value) && isText(value.topic) && isText(value.note) && isListOf(value.sides, isSide);

const isScholar = (value: unknown): boolean =>
  isRecord(value) &&
  [value.id, value.name, value.arabic, value.note].every(isText) &&
  isMissingOr(value.born, isYear) && isYear(value.died) && isLabels(value.school) && isLabels(value.creed) &&
  isTexts(value.tags) && isTexts(value.sources) && isMissingOr(value.founded, isText) && isMissingOr(value.worksNote, isText) &&
  isListOf(value.teachers, (teacher) => isRecord(teacher) && isText(teacher.id)) &&
  isListOf(value.works, isWork) && isMissingOr(value.dispute, isDispute);

const isName = (value: unknown): boolean =>
  isRecord(value) && isText(value.text) && ['clear', 'bare', 'shared'].includes(String(value.level)) && isTexts(value.men) &&
  [value.after, value.beside, value.then, value.unless].every((words) => isMissingOr(words, isTexts));

const isSource = (value: unknown): boolean => isRecord(value) && [value.citation, value.url, value.covers].every(isText);

/** Read a file and say what it holds. Nothing is written. */
export function inspectScholars(text: string, fileName: string, byteSize: number): ScholarsInspection {
  let root: unknown;
  try {
    root = JSON.parse(text);
  } catch {
    throw new PrivateFileError('That file is not JSON.');
  }
  if (!isRecord(root) || root.format !== 'torjuman-scholars') {
    throw new PrivateFileError('That is not a scholars file. The one to choose is made by "npm run scholars".');
  }
  if (root.version !== 1) {
    throw new PrivateFileError('That scholars file is of another version than this app reads.');
  }
  if (
    !isCredit(root.credit) || !isText(root.made) || !isRecord(root.sources) || !Object.values(root.sources).every(isSource) ||
    !Array.isArray(root.scholars) || root.scholars.length === 0 || !root.scholars.every(isScholar) || !isListOf(root.names, isName)
  ) {
    throw new PrivateFileError('That scholars file is damaged: a part of it is missing.');
  }
  return { file: root as unknown as ScholarsFile, fileName, byteSize };
}

/** All of it in one row: the reader needs every name to know a selected one. */
const SCHOLARS_KEY = 'scholars';

export async function commitScholars(storage: StorageAdapter, { file, fileName, byteSize }: ScholarsInspection): Promise<QulResource> {
  const { scholars, names, sources, credit, made } = file;
  return commitPrivate(
    storage,
    { kind: 'scholars', name: `Scholars (${credit.name})`, fileName, byteSize, entryCount: scholars.length, credit, madeAt: made },
    [{ key: SCHOLARS_KEY, value: { t: 'scholars', scholars, names, sources } }],
  );
}

/** The scholars in memory. */
export interface Scholarship {
  men: Map<string, Scholar>;
  /** By teacher, the earliest to die first. */
  students: Map<string, Scholar[]>;
  sources: Record<string, ScholarSource>;
  index: ScholarIndex;
  credit: ResourceCredit;
}

/**
 * The teachers the card names. Those with one of the author's unexplained
 * marks are left out: among them is a teacher who died centuries before.
 */
export const teachersOf = (scholar: Scholar): string[] => scholar.teachers.flatMap(({ id, mark }) => (mark ? [] : [id]));

/** So are the works he marks 2, which all seem to be of doubted attribution, though only most of them say so. */
export const worksOf = (scholar: Scholar): ScholarWork[] => scholar.works.filter(({ mark }) => mark !== 2);

/** The imported scholars, or null where there are none. */
export async function loadScholars(storage: StorageAdapter): Promise<Scholarship | null> {
  const resource = privateResource(await storage.listQulResources(), 'scholars');
  if (!resource?.credit) return null;
  const row = await storage.getQulEntry(resource.id, SCHOLARS_KEY);
  if (row?.value.t !== 'scholars') return null;
  const { scholars, names, sources } = row.value;
  const students = new Map<string, Scholar[]>();
  for (const scholar of [...scholars].sort((a, b) => a.died.ah - b.died.ah)) {
    for (const id of teachersOf(scholar)) students.set(id, [...(students.get(id) ?? []), scholar]);
  }
  return { men: new Map(scholars.map((scholar) => [scholar.id, scholar])), students, sources, index: buildScholarIndex(scholars, names), credit: resource.credit };
}

// ------------------------------------------------------------- what is said

/** «Hanbali, then Shafi'i»; a disputed label names both sides. Empty where the file states none. */
export function labelsText({ labels, how }: ScholarLabels): string {
  if (how === 'disputed') return `Disputed: ${labels.join(' or ')}`;
  return labels.join(', then ');
}

const yearText = ({ ah, ce, circa }: ScholarYear): string => `${circa ? 'about ' : ''}${ah} AH / ${ce}`;

export const diedText = (scholar: Scholar): string =>
  scholar.died.flourished ? `alive in ${yearText(scholar.died)}` : `died ${yearText(scholar.died)}`;

export const bornText = ({ born }: Scholar): string | null => (born && !born.flourished ? `Born ${yearText(born)}` : null);

/** School and death: what tells two men of one name apart. */
export const whoText = (scholar: Scholar): string => `${labelsText(scholar.school) || 'School not stated'} · ${diedText(scholar)}`;
