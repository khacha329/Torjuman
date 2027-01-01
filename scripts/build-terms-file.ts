// Turns Yunus Blum's glossary into the file the app imports.
//
//   npm run terms
//
// Reads, in local-data/terms/: source.json, the data behind his glossary on
// ilmpath.xyz; spellings.json, the hand-made list of Arabic spellings (his own
// aliases are in Latin letters); and books/<shamela id>.json, turath.io's files
// of the books his definitions come from. Writes terms.json and
// quotes-to-settle.json beside them. The folder is gitignored: the content is
// his, the book text is the books' (docs/plans/terms.md, "The file").
//
// A definition or quote with a Shamela link is looked for on its page. One not
// found is listed in quotes-to-settle.json: a further quote is left out, a
// definition stops the run until its right link is in `links`, in
// spellings.json, or the term is in `leftOut`. What his cards say of the debate
// they were written for, and his working notes, are dropped.
//
// terms.json is not written if anything is unsettled, and the one from an
// earlier run is gone by then, so nothing old can be imported by mistake.

import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TermCard, TermQuote, TermSpellings } from '../src/types';
import { normalize } from '../src/lib/arabic';
import { quoteFinder, type Checked } from './quotesOnPage';

interface SourceTerm {
  id: string;
  ar: string;
  tr: string;
  lit: string;
  tech: string;
  def_ar: string;
  def_en: string;
  def_src: string;
  def_url: string;
  field: string;
  related: string[];
  opposite: string[];
  more?: { ar: string; en: string; src: string; url: string }[];
}

interface SpellingList {
  /** Terms left out of the file, with the reason. */
  leftOut: Record<string, string>;
  /** Definitions whose link leads to another page, with the page they are on. */
  links: Record<string, string>;
  terms: Record<string, TermSpellings>;
}

const ROOT = join(process.cwd(), 'local-data', 'terms');
const read = (name: string): unknown => JSON.parse(readFileSync(join(ROOT, name), 'utf8'));
const { terms: source } = read('source.json') as { terms: SourceTerm[] };
const list = read('spellings.json') as SpellingList;

const OUT = join(ROOT, 'terms.json');
rmSync(OUT, { force: true });

const problems: string[] = [];
const { check } = quoteFinder(join(ROOT, 'books'), problems);
const counts: Record<Checked, number> = { 'on-page': 0, 'beside-page': 0, 'not-found': 0, 'no-shamela-link': 0 };
const toSettle: { term: string; what: string; source: string; url: string; arabic: string }[] = [];

function quote(term: string, what: string, ar: string, en: string, src: string, link: string): TermQuote | null {
  if (![ar, en, src, link].every((part) => part?.trim())) problems.push(`${term}: its ${what} has no text or no source`);
  const { result, url } = check({ ar, url: link });
  counts[result]++;
  if (result === 'not-found') {
    toSettle.push({ term, what, source: src, url: link, arabic: ar });
    return null;
  }
  if (result === 'beside-page') console.log(`  beside the page it cites: ${term}, ${what}: ${link} -> ${url}`);
  return { arabic: ar, english: en, source: src, url: url ?? link, checked: result !== 'no-shamela-link' };
}

const kept = source.filter((term) => !(term.id in list.leftOut));
const keys = new Set(kept.map((term) => term.id));
for (const id of [...Object.keys(list.leftOut), ...Object.keys(list.links), ...Object.keys(list.terms)]) {
  if (!source.some((term) => term.id === id)) problems.push(`spellings.json names ${id}, which is no term`);
}

const terms = kept.flatMap((term): TermCard[] => {
  const spellings = list.terms[term.id];
  if (!spellings || spellings.clear.length + spellings.everyday.length === 0) {
    problems.push(`${term.id}: no Arabic spelling`);
    return [];
  }
  const links = (ids: string[], what: string) =>
    ids.filter((id) => {
      if (!keys.has(id) && !(id in list.leftOut)) problems.push(`${term.id}: ${what} ${id} does not exist`);
      return keys.has(id);
    });
  const definition = quote(term.id, 'definition', term.def_ar, term.def_en, term.def_src, list.links[term.id] ?? term.def_url);
  if (!definition) {
    problems.push(`${term.id}: its definition is not on the page it cites`);
    return [];
  }
  return [
    {
      key: term.id,
      arabic: term.ar,
      translit: term.tr,
      literal: term.lit,
      meaning: term.tech,
      field: term.field,
      definition,
      more: (term.more ?? []).flatMap((entry) => quote(term.id, 'further quote', entry.ar, entry.en, entry.src, entry.url) ?? []),
      related: links(term.related, 'related term'),
      opposite: links(term.opposite, 'opposite'),
      spellings,
    },
  ];
});

// One spelling for two terms would show whichever came first.
const owner = new Map<string, string>();
for (const { key, spellings } of terms) {
  for (const spelling of new Set([...spellings.clear, ...spellings.everyday].map(normalize))) {
    const other = owner.get(spelling);
    if (other) problems.push(`«${spelling}» leads to both ${other} and ${key}`);
    owner.set(spelling, key);
  }
}

console.log(`${terms.length} terms, ${owner.size} spellings; left out: ${Object.keys(list.leftOut).join(', ') || 'none'}`);
console.log(
  `definitions and quotes: ${counts['on-page']} found on their page, ${counts['beside-page']} beside it, ` +
    `${counts['not-found']} not found, ${counts['no-shamela-link']} with no Shamela link`,
);
writeFileSync(join(ROOT, 'quotes-to-settle.json'), JSON.stringify(toSettle, null, 2));

if (problems.length > 0) {
  console.error(`\nterms.json not written. ${problems.length} to settle:\n${problems.join('\n')}`);
  process.exitCode = 1;
} else {
  const out = JSON.stringify({
    format: 'torjuman-terms',
    version: 1,
    credit: { name: 'Yunus Blum', site: 'ilmpath.xyz', url: 'https://ilmpath.xyz/' },
    // The app says which copy it holds; a newer one replaces it.
    made: new Date().toISOString().slice(0, 10),
    terms,
  });
  writeFileSync(OUT, out);
  console.log(`written: local-data/terms/terms.json, ${Math.round(Buffer.byteLength(out) / 1000)} KB`);
}
