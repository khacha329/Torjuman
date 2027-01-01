// Which attributes the ḥadīth of a whole book reach, by their words
// (src/qul/hadithAttributes.ts, docs/plans/attributes.md, PR 4). Measurement,
// not a check: it prints numbers and fails nothing.
//
//   npm run measure:hadith-attributes -- <shamela id> [Bukhari|Muslim] [cases] [seed]
//
// With a collection's name, the book is that collection by its standard
// numbers, and the ḥadīth the cards cite are looked for under them. Needs the
// private file and the book's turath file, both gitignored; the cases go to
// local-data/results/attributes/, never into the repository.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AttributeCard, HadithProof } from '../src/types';
import { loadTurath } from './referenceWorks';

const { proofsIn } = await import('../src/qul/hadithAttributes');

const id = Number(process.argv[2]);
const collection = process.argv[3] ?? '';
const wanted = Number(process.argv[4] ?? 60);
let state = Number(process.argv[5] ?? 1);
const OUT = join(process.cwd(), 'local-data', 'results', 'attributes');

const cards: AttributeCard[] = JSON.parse(readFileSync(join(process.cwd(), 'local-data', 'attributes', 'attributes.json'), 'utf8')).attributes;
const proofs: HadithProof[] = cards.flatMap((card) => card.hadith.map((hadith) => ({ ...hadith, key: card.key })));
const western = (digits: string) => Number(digits.replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660)));

const { blocks } = loadTurath(id, String(id), '', 'attributes/books', 'hadith-commentary');
/**
 * ʿAbd al-Bāqī's Muslim prints «١٦ - (٢٣٣)», the number within the chapter and
 * then the standard one, which the app does not read as a ḥadīth's. Here the
 * text is cut at the standard numbers instead, so what is measured is the words.
 */
const MUSLIM_NUMBER = /(?<![٠-٩])[٠-٩]+\s*-\s*\(([٠-٩]+)\)/gu;
function cutAtStandardNumbers(): { hadithNumber: string | null; text: string }[] {
  const text = blocks.map((block) => block.text).join('\n');
  const starts = [...text.matchAll(MUSLIM_NUMBER)];
  return starts.map((start, index) => ({ hadithNumber: start[1], text: text.slice(start.index, starts[index + 1]?.index) }));
}
const matn = collection === 'Muslim' ? cutAtStandardNumbers() : blocks.filter((block) => block.type === 'hadith_matn');
const byNumber = new Map<number, string>();
const pairs: { number: string | null; attribute: string; ref: string; text: string; proof: string }[] = [];
let slowest = 0;
let reached = 0;
for (const block of matn) {
  if (block.hadithNumber) {
    const number = western(block.hadithNumber);
    byNumber.set(number, `${byNumber.get(number) ?? ''} ${block.text}`);
  }
  const started = performance.now();
  const found = proofsIn(proofs, block.text);
  slowest = Math.max(slowest, performance.now() - started);
  if (found.length > 0) reached++;
  for (const key of new Set(found.map((proof) => proof.key))) {
    const proof = found.find((entry) => entry.key === key)!;
    pairs.push({ number: block.hadithNumber, attribute: cards.find((card) => card.key === key)!.name, ref: proof.ref, text: block.text, proof: proof.arabic });
  }
}
console.log(`${id}: ${matn.length} ḥadīth; ${reached} show an attribute, ${pairs.length} in all; slowest ${slowest.toFixed(1)} ms`);

const cited = proofs.flatMap((proof) => {
  const match = /^(\w+) (\d+)[a-z]?$/.exec(proof.ref);
  const text = match?.[1] === collection ? byNumber.get(Number(match[2])) : undefined;
  return text === undefined ? [] : [{ proof, found: proofsIn([proof], text).length > 0 }];
});
const missed = cited.filter(({ found }) => !found);
if (collection) console.log(`cited from ${collection} and in this book under that number: ${cited.length}; found by their words: ${cited.length - missed.length}`);

// mulberry32, so a seed gives the same cases again.
const random = () => {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
for (let i = pairs.length - 1; i > 0; i--) {
  const j = Math.floor(random() * (i + 1));
  [pairs[i], pairs[j]] = [pairs[j], pairs[i]];
}
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, `${id}-hadith.json`), JSON.stringify({ cases: pairs.slice(0, wanted), missed: missed.map(({ proof }) => ({ ...proof, text: byNumber.get(Number(/\d+/.exec(proof.ref)![0])) })) }, null, 1));
console.log(`${Math.min(wanted, pairs.length)} cases written`);
