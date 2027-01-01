import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import { attributesResource, HADITH_PROOFS_KEY, type ProvenAttribute } from './attributes';
import type { HadithProof, QulResource } from '../types';
import { foldForMatch } from '../retrieval/hadithText';

// Which of Allah's attributes a ḥadīth proves (docs/plans/attributes.md, PR 4).
//
// By its words, as for a verse, and not by its number: a book numbers ḥadīth
// its own way (Riyāḍ, a sharḥ), and the cards cite al-Bukhārī and Muslim by the
// standard one. The file marks the proving words in each ḥadīth it has, and the
// attribute is shown when those words stand in the ḥadīth tapped, in the company
// they have on the card: a single marked word («ينزل») says nothing alone.

/** Words, honorifics left out, that must agree around or within the proving words. */
const COMPANY = 5;

/** The ḥadīth cut at its marks: every second piece is marked. */
export const provingPieces = (arabic: string): string[] => arabic.split(/[⟦⟧]/);

/** Whether the words that follow give the marked act to the Prophet: «فضحك رسول الله» in a ḥadīth on the fingers. */
const ofTheProphet = (after: string[]) => after[0] === 'النبي' || (after[0] === 'رسول' && after[1] === 'الله');

/** The runs of words any one of which is enough to prove it. */
function phrasesOf(arabic: string): string[] {
  const words: string[] = [];
  const runs: [first: number, end: number][] = [];
  provingPieces(arabic).forEach((piece, index) => {
    const first = words.length;
    words.push(...foldForMatch(piece).words);
    if (index % 2 === 1 && words.length > first) runs.push([first, words.length]);
  });
  const length = Math.min(COMPANY, words.length);
  const phrases: string[] = [];
  for (const [first, end] of runs) {
    if (ofTheProphet(words.slice(end, end + 2))) continue;
    for (let at = 0; at + length <= words.length; at++) {
      const holds = end - first <= length ? at <= first && end <= at + length : first <= at && at + length <= end;
      if (holds) phrases.push(` ${words.slice(at, at + length).join(' ')} `);
    }
  }
  return phrases;
}

/** The proofs whose words a ḥadīth holds, in the file's order. */
export function proofsIn(proofs: readonly HadithProof[], text: string): HadithProof[] {
  const spaced = ` ${foldForMatch(text).words.join(' ')} `;
  return proofs.filter(({ arabic }) => phrasesOf(arabic).some((phrase) => spaced.includes(phrase)));
}

/** The attributes a ḥadīth proves, in the file's order, each with the card's ḥadīth that says so. */
export async function attributesOfHadith(storage: StorageAdapter, resources: QulResource[], text: string): Promise<ProvenAttribute[]> {
  const resource = attributesResource(resources);
  const credit = resource?.credit;
  if (!resource || !credit) return [];
  const [row] = await storage.getQulEntries(resource.id, [HADITH_PROOFS_KEY]);
  if (row?.value.t !== 'hadith-proofs') return [];
  const byCard = new Map<string, HadithProof[]>();
  for (const proof of proofsIn(row.value.proofs, text)) byCard.set(proof.key, [...(byCard.get(proof.key) ?? []), proof]);
  if (byCard.size === 0) return [];
  const cards = new Map((await storage.getQulEntries(resource.id, [...byCard.keys()].map((key) => `attribute:${key}`))).map((entry) => [entry.key, entry.value]));
  return [...byCard].flatMap(([key, hadith]) => {
    const record = cards.get(`attribute:${key}`);
    return record?.t === 'attribute' ? [{ card: record.card, credit, verses: [], hadith }] : [];
  });
}
