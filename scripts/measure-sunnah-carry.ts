// How the confirmations carry would pair the owner's rows on the real files
// (docs/plans/sunnah-dump-import.md, step 5): every entry of one import paired
// into the other by the app's own `pairByText` (retrieval/hadithCarry.ts), the
// rule a re-import runs, in both directions.
//
//   npm run measure:sunnah-carry -- <hadith-json dir> <converted dir>
//
// The files are the owner's (hadith-json's db/by_book files, and the
// converter's output under local-data/), never committed; this prints counts
// only. Unpaired entries are listed by position, at most five a collection.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readHadithJson } from '../src/retrieval/hadithJson';
import { pairByText } from '../src/retrieval/hadithCarry';
import type { HadithJsonEntry } from '../src/types';

const [hadithJsonDir, convertedDir] = process.argv.slice(2);
if (!hadithJsonDir || !convertedDir) {
  console.error('Usage: npm run measure:sunnah-carry -- <hadith-json dir> <converted dir>');
  process.exit(2);
}

/** hadith-json's file name where it is not the slug. */
const HADITH_JSON_FILE: Record<string, string> = { riyadussalihin: 'riyad_assalihin', ahmad: 'ahmed' };
const SLUGS = ['bukhari', 'muslim', 'abudawud', 'tirmidhi', 'nasai', 'ibnmajah', 'riyadussalihin', 'nawawi40'];

const read = (file: string): HadithJsonEntry[] =>
  readHadithJson(JSON.parse(readFileSync(file, 'utf8')), file).entries.map((entry) => entry.value);

function measure(label: string, olds: HadithJsonEntry[], news: HadithJsonEntry[]): string {
  const pairs = pairByText(olds, news);
  let paired = 0;
  let samePosition = 0;
  const unpaired: number[] = [];
  const moved: string[] = [];
  for (const old of olds) {
    const match = pairs.get(old);
    if (!match) {
      unpaired.push(old.number);
      continue;
    }
    paired++;
    if (match.number === old.number) samePosition++;
    else if (moved.length < 5) moved.push(`${old.number}→${match.number}${match.arabic === news[old.number - 1]?.arabic ? ' (the same Arabic is at the old position too)' : ''}`);
  }
  return `${label}: ${paired} of ${olds.length} paired (${samePosition} at the same position), ${unpaired.length} not` +
    (unpaired.length ? ` (positions ${unpaired.slice(0, 5).join(', ')}${unpaired.length > 5 ? ', …' : ''})` : '') +
    (samePosition < paired && samePosition > paired * 0.9 ? `; elsewhere: ${moved.join(', ')}` : '');
}

console.log(`Measured ${new Date().toISOString()} with the app's pairByText.`);
for (const slug of SLUGS) {
  let hadithJson: HadithJsonEntry[];
  let dump: HadithJsonEntry[];
  try {
    hadithJson = read(join(hadithJsonDir, `${HADITH_JSON_FILE[slug] ?? slug}.json`));
    dump = read(join(convertedDir, `${slug}.json`));
  } catch (error) {
    console.log(`${slug}: skipped (${error instanceof Error ? error.message.slice(0, 80) : String(error)})`);
    continue;
  }
  console.log(measure(`${slug} hadith-json → dump`, hadithJson, dump));
  console.log(measure(`${slug} dump → hadith-json`, dump, hadithJson));
}
