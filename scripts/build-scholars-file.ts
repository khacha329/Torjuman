// Turns Yunus Blum's tree of scholarship into the file the app imports.
//
//   npm run scholars
//
// Reads, in local-data/scholars/: source.json, the data behind his tree on
// ilmpath.xyz; and names.json, the hand-made list of the short names books use
// («الباجي» for his «أبو الوليد الباجي»). Writes torjuman-scholars.json beside
// them. The folder is gitignored: the content is his
// (docs/plans/scholars.md, "The file").
//
// The Prophet ﷺ stands at the root of his tree and is left out, with the links
// to him. So are the places, the men's refutations of each other, his working
// notes, and the gradings in `hd`, which the app has from Taqrīb itself.
//
// The file is not written if anything is unsettled, and the one from an earlier
// run is gone by then, so nothing old can be imported by mistake.

import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Scholar, ScholarDispute, ScholarLabels, ScholarName, ScholarSource, ScholarWork, ScholarYear } from '../src/types';
import { buildScholarIndex, nameKey, ownName, scholarsIn } from '../src/qul/scholars';

interface SourceYear {
  ah: number;
  ce: number;
  c: number;
  fl: number;
}

/** Title, English, about, mark, source. */
type SourceWork = [string, string, string, number, string];

interface SourceScholar {
  id: string;
  n: string;
  n_ar: string;
  b: SourceYear | null;
  d: SourceYear;
  f: string;
  a: string;
  fl: string[];
  t: { id: string; k: string }[];
  s: string[];
  no: string;
  wn?: string;
  wk?: SourceWork[];
  wk_ar: SourceWork[];
}

interface Source {
  scholars: SourceScholar[];
  sources: Record<string, { c: string; u: string; cov: string }>;
  disputes: Record<string, ScholarDispute>;
  fiqh: Record<string, string>;
  aq: Record<string, string>;
}

const PROPHET = 'prophet';
const ROOT = join(process.cwd(), 'local-data', 'scholars');
const read = (name: string): unknown => JSON.parse(readFileSync(join(ROOT, name), 'utf8'));
// Before the inputs are read: a slip in names.json stops the run there.
const OUT = join(ROOT, 'torjuman-scholars.json');
rmSync(OUT, { force: true });

const source = read('source.json') as Source;
const { names } = read('names.json') as { names: ScholarName[] };

const problems: string[] = [];

const year = ({ ah, ce, c, fl }: SourceYear): ScholarYear => ({ ah, ce, ...(c ? { circa: true } : {}), ...(fl ? { flourished: true } : {}) });

/** «hanbali>shafii» changed, «athari~ashari» is disputed, «-» is not stated. */
function labels(who: string, code: string, known: Record<string, string>): ScholarLabels {
  const codes = code.split(/[>~]/).filter((part) => part !== '-');
  for (const part of codes) if (!(part in known)) problems.push(`${who}: no label for ${part}`);
  return {
    labels: codes.map((part) => known[part]),
    ...(code.includes('>') ? { how: 'changed' } : code.includes('~') ? { how: 'disputed' } : {}),
  };
}

const kept = source.scholars.filter(({ id }) => id !== PROPHET);
const ids = new Set(kept.map(({ id }) => id));
if (ids.size !== kept.length) problems.push('two scholars have one id');

const scholars = kept.map((man): Scholar => {
  const sourced = (key: string) => {
    if (!(key in source.sources) && !/^https?:\/\//.test(key)) problems.push(`${man.id}: no source ${key}`);
    return key;
  };
  const english = man.wk ?? [];
  if (english.length !== man.wk_ar.length) problems.push(`${man.id}: his works differ between English and Arabic`);
  const dispute = source.disputes[man.id] as ScholarDispute | undefined;
  const founded = man.fl.find((flag) => flag.startsWith('founder='))?.slice('founder='.length);
  return {
    id: man.id,
    name: man.n,
    arabic: man.n_ar,
    ...(man.b ? { born: year(man.b) } : {}),
    died: year(man.d),
    school: labels(man.id, man.f, source.fiqh),
    creed: labels(man.id, man.a, source.aq),
    tags: man.fl.filter((flag) => !flag.includes('=')),
    ...(founded ? { founded } : {}),
    note: man.no,
    teachers: man.t.flatMap(({ id, k }) => {
      if (id !== PROPHET && !ids.has(id)) problems.push(`${man.id}: his teacher ${id} does not exist`);
      return id === PROPHET ? [] : [{ id, ...(k ? { mark: k } : {}) }];
    }),
    works: english.map(([title, meaning, about, mark, from], at): ScholarWork => ({
      title, arabic: man.wk_ar[at]?.[0] ?? '', english: meaning, about, ...(mark ? { mark } : {}), source: sourced(from),
    })),
    ...(man.wn ? { worksNote: man.wn } : {}),
    ...(dispute
      ? { dispute: { topic: dispute.topic, note: dispute.note, sides: dispute.sides.map(({ label, claim, citation }) => ({ label, claim, citation })) } }
      : {}),
    sources: man.s.map(sourced),
  };
});
for (const id of Object.keys(source.disputes)) if (!ids.has(id)) problems.push(`a dispute about ${id}, who does not exist`);

// One name for two men would show whichever came first.
const LEVELS: readonly string[] = ['clear', 'bare', 'shared'] satisfies ScholarName['level'][];
const listed = new Set(names.map(({ text }) => nameKey(text)));
const owner = new Map<string, string>();
for (const { text, level, men, others, after, beside, then } of names) {
  const key = nameKey(text);
  if (!LEVELS.includes(level)) problems.push(`«${text}» has no level ${level}`);
  for (const near of [...(beside ?? []), ...(then ?? [])]) if (!listed.has(nameKey(near))) problems.push(`«${text}» stands beside «${near}», which is not listed`);
  if (owner.has(key)) problems.push(`«${text}» is listed twice`);
  owner.set(key, men[0]);
  if (men.length === 0) problems.push(`«${text}» has no man`);
  for (const id of men) if (!ids.has(id)) problems.push(`«${text}» names ${id}, who does not exist`);
  if (level === 'clear' && (men.length !== 1 || others)) problems.push(`«${text}» is called clear and is not one man's`);
  if (level !== 'bare' && (after || beside || then)) problems.push(`«${text}» has signs that only a bare name uses`);
}
const full = new Map<string, string>();
for (const { id, arabic } of scholars) {
  const key = nameKey(ownName(arabic));
  const other = full.get(key);
  if (other && !owner.has(key)) problems.push(`«${arabic}» is the full name of both ${other} and ${id}`);
  full.set(key, id);
}

// A name nobody can be found by would never be missed.
const index = buildScholarIndex(scholars, names);
for (const { text, level, men } of names) {
  const hit = scholarsIn(text, index)[0] as ReturnType<typeof scholarsIn>[number] | undefined;
  if (!hit || hit.end - hit.start !== text.length || !men.every((id) => hit.men.includes(id)) || (level === 'clear') !== hit.sure) {
    if (!(level === 'shared' && men.length === 1 && hit?.sure)) problems.push(`«${text}» standing alone does not lead to its men`);
  }
}

const count = (level: ScholarName['level']) => names.filter((name) => name.level === level).length;
console.log(`${scholars.length} scholars, ${scholars.reduce((sum, man) => sum + man.teachers.length, 0)} teachers, ${scholars.reduce((sum, man) => sum + man.works.length, 0)} works`);
console.log(
  `${names.length} short names: ${count('clear')} of one man, ${count('bare')} that need a sign, ${count('shared')} of several; ` +
    `${[...index.names.values()].flat().length - names.length} full names besides`,
);

if (problems.length > 0) {
  console.error(`\ntorjuman-scholars.json not written. ${problems.length} to settle:\n${problems.join('\n')}`);
  process.exitCode = 1;
} else {
  const sources = Object.fromEntries(Object.entries(source.sources).map(([key, { c, u, cov }]): [string, ScholarSource] => [key, { citation: c, url: u, covers: cov }]));
  const out = JSON.stringify({
    format: 'torjuman-scholars',
    version: 1,
    credit: { name: 'Yunus Blum', site: 'ilmpath.xyz', url: 'https://ilmpath.xyz/' },
    // The app says which copy it holds; a newer one replaces it.
    made: new Date().toISOString().slice(0, 10),
    sources,
    scholars,
    names,
  });
  writeFileSync(OUT, out);
  console.log(`written: local-data/scholars/torjuman-scholars.json, ${Math.round(Buffer.byteLength(out) / 1000)} KB`);
}
