// Turns Yunus Blum's attribute cards into the file the app imports.
//
//   npm run attributes
//
// Reads local-data/attributes/source.json, the data behind
// https://ilmpath.xyz/apps/attributes-of-allah (its data.json), and the book
// files its quotes come from, local-data/attributes/books/<shamela id>.json
// (turath.io's, as the app imports them). Writes
// local-data/attributes/attributes.json, and quotes-to-settle.json beside it.
// The folder is gitignored: the content is his, the book text is the books'
// (docs/plans/attributes.md, "The file").
//
// Three things are settled here, once, so the reader never has to:
//
// - Where the proving words stand. The source brackets them in the verse;
//   the file gives them as word numbers in the muṣḥaf the app bundles, counted
//   by `mushafWords`, the same words the reader compares a quotation by. The
//   verse itself is not copied, as the app has it.
// - Whether each quote is on the page it cites. A quote with a Shamela link is
//   looked for there, letter for letter once vowels, punctuation and spacing
//   are off. One that begins or ends on the page beside it is linked to the
//   page it begins on; one not found is left out and listed, never shown.
// - What is not his to give. The source's English verses and ḥadīth are other
//   people's published translations, and are dropped.
//
// attributes.json is not written if a mark cannot be placed or a book file is
// missing, and the one from an earlier run is gone by then, so a failed run
// leaves nothing that could be imported by mistake.

import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeTurathBook, type TurathBookFile } from '../src/ingest/turathBook';
import { expandHonorifics, letterFold, mushafWords } from '../src/lib/arabic';

interface SourceText {
  kind: 'q' | 'h';
  ref: string;
  title: string;
  url: string;
  who: string | null;
  ar: string;
}

interface SourceQuote {
  who: string;
  d: string | null;
  work: string;
  ref: string | null;
  ar: string;
  en: string;
  url: string | null;
  note?: string | null;
  cav?: string | null;
  /** On a tafsīr note: the verse it explains. */
  on?: string;
}

interface SourceCard {
  key: string;
  title: string;
  translit: string;
  term: string;
  cat: string;
  line: string;
  they: string;
  why: string | null;
  /** Where its quotes also speak of other attributes: his notice saying so. */
  shared: string | null;
  texts: SourceText[];
  groups: { cat: string; title: string; quotes: SourceQuote[] }[];
  commentary: SourceQuote[];
}

const ROOT = join(process.cwd(), 'local-data', 'attributes');
const source = JSON.parse(readFileSync(join(ROOT, 'source.json'), 'utf8')) as { cards: SourceCard[] };
const quran = JSON.parse(readFileSync(join(process.cwd(), 'public', 'quran', 'uthmani.json'), 'utf8')) as {
  edition: string;
  counts: number[];
  ayat: string[];
};

const OUT = join(ROOT, 'attributes.json');
rmSync(OUT, { force: true });

const problems: string[] = [];

// ------------------------------------------------------------------ verses

function verseText(surah: number, ayah: number): string {
  const before = quran.counts.slice(0, surah - 1).reduce((sum, count) => sum + count, 0);
  return quran.ayat[before + ayah - 1];
}

/** «5:64», «67:16–17» or «86:15-16», as its āyāt. */
function ayahsOf(ref: string): { surah: number; ayah: number }[] {
  const match = /^(\d+):(\d+)(?:[-–](\d+))?$/.exec(ref);
  if (!match) throw new Error(`Unreadable verse reference ${ref}`);
  const [surah, from, to] = [Number(match[1]), Number(match[2]), Number(match[3] ?? match[2])];
  return Array.from({ length: to - from + 1 }, (_, index) => ({ surah, ayah: from + index }));
}

/**
 * A word by its consonants alone. The source and the bundled muṣḥaf encode the
 * same spelling differently: the seat of a hamza, the dots of a final yāʾ, a
 * stop mark set as a word of its own. A word with nothing left is passed over;
 * the whole run of words has to agree, and in one place only.
 */
const consonants = (folded: string) => folded.replace(/[اويىئؤءأإآٱ]/g, '');

interface PlacedVerse {
  /** «5:64», the key the app's verse finder gives. */
  ayah: string;
  /** Proving words, first and last, both counted from 0 by `mushafWords`. */
  words: [first: number, last: number][];
}

/**
 * The bracketed words of a source verse, as word numbers in the app's muṣḥaf.
 * The source prints whole āyāt or an unbroken part of them, so its words are
 * found as one run; a run found nowhere or twice is a problem to look at, not
 * a guess to make.
 */
function placeMarks(card: string, text: SourceText): PlacedVerse[] {
  const corpus = ayahsOf(text.ref).flatMap(({ surah, ayah }) =>
    mushafWords(verseText(surah, ayah))
      .map((word, index) => ({ key: consonants(word.folded), ayah: `${surah}:${ayah}`, index }))
      .filter((word) => word.key !== ''),
  );
  // The brackets go before the words are folded: `quranFold` reads a word by
  // the letters around it, so a bracket against a word can change its fold.
  let bare = '';
  let marksOpen: number | null = null;
  const marks: [number, number][] = [];
  for (const char of text.ar) {
    if (char === '⟦') marksOpen = bare.length;
    else if (char === '⟧') {
      if (marksOpen !== null) marks.push([marksOpen, bare.length]);
      marksOpen = null;
    } else bare += char;
  }
  let words = mushafWords(bare)
    .map((word) => ({ ...word, key: consonants(word.folded) }))
    .filter((word) => word.key !== '');
  // Some first āyāt are printed with the basmala, which is no word of theirs.
  const basmala = mushafWords(verseText(1, 1)).map((word) => consonants(word.folded));
  if (!text.ref.startsWith('1:') && basmala.every((key, index) => words[index]?.key === key)) {
    words = words.slice(basmala.length);
  }
  const starts = corpus
    .map((_, start) => start)
    .filter((start) => words.every((word, index) => corpus[start + index]?.key === word.key));
  if (marks.length === 0 || starts.length !== 1) {
    problems.push(`${card} ${text.ref}: ${marks.length} marks, its words found ${starts.length} times`);
    return [];
  }

  const placed = new Map<string, PlacedVerse>();
  for (const [from, to] of marks) {
    const touched = words.flatMap((word, index) =>
      word.start < to && word.end > from ? [corpus[starts[0] + index]] : [],
    );
    const [first, last] = [touched[0], touched[touched.length - 1]];
    if (!first || first.ayah !== last.ayah) {
      problems.push(`${card} ${text.ref}: a mark on no word, or across two āyāt`);
      continue;
    }
    const verse = placed.get(first.ayah) ?? { ayah: first.ayah, words: [] };
    verse.words.push([first.index, last.index]);
    placed.set(first.ayah, verse);
  }
  return [...placed.values()];
}

// ------------------------------------------------------------------ quotes

const books = new Map<number, TurathBookFile | null>();

function bookFile(id: number): TurathBookFile | null {
  if (!books.has(id)) {
    const path = join(ROOT, 'books', `${id}.json`);
    const book = existsSync(path) ? decodeTurathBook(JSON.parse(readFileSync(path, 'utf8'))) : null;
    if (!book) problems.push(`book ${id}: no readable books/${id}.json (https://files.turath.io/books-v3/${id}.json)`);
    books.set(id, book);
  }
  return books.get(id) ?? null;
}

const letters = (text: string) => letterFold(expandHonorifics(text.replace(/<[^>]*>/g, ''))).replace(/\s/g, '');

/** The pieces of a quote that its author's ellipses separate, letters only. */
const piecesOf = (quote: string) => quote.split(/…|\.{3}/).map(letters).filter(Boolean);

interface PageLink {
  id: number;
  page: number;
}

const linksOf = (quote: SourceQuote): PageLink[] =>
  [...(quote.url ?? '').matchAll(/shamela\.ws\/book\/(\d+)\/(\d+)/g)].map(([, id, page]) => ({
    id: Number(id),
    page: Number(page),
  }));

/** The letters of some pages. turath's page ids are Shamela's, counted from 1. */
const lettersOn = (pages: PageLink[]) =>
  pages.map(({ id, page }) => letters(bookFile(id)?.pages[page - 1]?.text ?? '')).join('');

type Checked = 'on-page' | 'beside-page' | 'not-found' | 'no-shamela-link';

/**
 * Looks for every piece of a quote on the pages it cites, then with the page on
 * either side: a quote can run over a page's end, and a link can be one page
 * off. One found that way is given the first page it is really on.
 */
function check(quote: SourceQuote): { result: Checked; url: string | null } {
  const links = linksOf(quote);
  if (links.length === 0) return { result: 'no-shamela-link', url: quote.url };
  const pieces = piecesOf(quote.ar);
  const holds = (pages: PageLink[]) => {
    const text = lettersOn(pages);
    return pieces.length > 0 && pieces.every((piece) => text.includes(piece));
  };
  if (holds(links)) return { result: 'on-page', url: quote.url };
  const [first, last] = [links[0], links[links.length - 1]];
  const before = { id: first.id, page: first.page - 1 };
  const after = { id: last.id, page: last.page + 1 };
  // A page that is nearly all footnotes can hold a few words of the text.
  const third = { id: last.id, page: last.page + 2 };
  // A neighbour alone comes first, so a link one page off is corrected.
  for (const pages of [[before], [after], [...links, after], [before, ...links], [...links, after, third]]) {
    if (holds(pages)) {
      const url = pages[0] === first ? quote.url : `https://shamela.ws/book/${pages[0].id}/${pages[0].page}`;
      return { result: 'beside-page', url };
    }
  }
  return { result: 'not-found', url: quote.url };
}

const counts: Record<Checked, number> = { 'on-page': 0, 'beside-page': 0, 'not-found': 0, 'no-shamela-link': 0 };
const toSettle: { card: string; who: string; url: string | null; ref: string | null; arabic: string; missing: string[] }[] = [];

function quotesOf(card: string, quotes: SourceQuote[]) {
  return quotes.flatMap((quote) => {
    const { result, url } = check(quote);
    counts[result]++;
    if (result === 'not-found') {
      const text = lettersOn(linksOf(quote));
      toSettle.push({
        card,
        who: quote.who,
        url: quote.url,
        ref: quote.ref,
        arabic: quote.ar,
        missing: quote.ar.split(/…|\.{3}/).filter((piece) => !text.includes(letters(piece))),
      });
      return [];
    }
    if (result === 'beside-page') {
      console.log(`  beside the page it cites: ${card}, ${quote.who}, ${quote.ref ?? ''}: ${quote.url} -> ${url}`);
    }
    return [
      {
        who: quote.who,
        died: quote.d,
        work: quote.work,
        place: quote.ref,
        arabic: quote.ar,
        english: quote.en,
        url,
        note: quote.note ?? quote.cav ?? undefined,
        explains: quote.on,
        checked: result === 'on-page' || result === 'beside-page',
      },
    ];
  });
}

// ---------------------------------------------------------------- the file

let marked = 0;
const attributes = source.cards.map((card) => ({
  key: card.key,
  name: card.title,
  translit: card.translit,
  arabic: card.term,
  category: card.cat,
  meaning: card.line,
  verses: card.texts
    .filter((text) => text.kind === 'q')
    .map((text) => {
      const words = placeMarks(card.title, text);
      if (words.length > 0) marked++;
      return { ref: text.ref, words };
    }),
  hadith: card.texts
    .filter((text) => text.kind === 'h')
    .map((text) => ({ ref: text.ref, narrator: text.who, arabic: text.ar, url: text.url })),
  groups: card.groups
    .map((group) => ({ school: group.cat, name: group.title, quotes: quotesOf(card.title, group.quotes) }))
    .filter((group) => group.quotes.length > 0),
  tafsir: quotesOf(card.title, card.commentary),
  sharedQuotes: card.shared ?? undefined,
  // Both are his own words, and the reader labels them so.
  otherReadings: card.they,
  reply: card.why ?? undefined,
}));

const verses = attributes.reduce((sum, card) => sum + card.verses.length, 0);
console.log(`${attributes.length} attributes`);
console.log(`proving words placed: ${marked} of ${verses} verses`);
console.log(
  `quotes: ${counts['on-page']} found on their page, ${counts['beside-page']} beside it, ${counts['not-found']} not found, ` +
    `${counts['no-shamela-link']} with no Shamela link`,
);
for (const card of attributes) {
  if (!card.groups.some((group) => group.school === 'salaf' || group.school === 'athari')) {
    console.log(`  no quote of the Salaf or Ahl al-Ḥadīth left: ${card.name}`);
  }
}
writeFileSync(join(ROOT, 'quotes-to-settle.json'), JSON.stringify(toSettle, null, 2));

if (problems.length > 0) {
  console.error(`\nattributes.json not written. ${problems.length} to settle:\n${problems.join('\n')}`);
  process.exitCode = 1;
} else {
  const out = JSON.stringify({
    format: 'torjuman-attributes',
    version: 1,
    credit: { name: 'Yunus Blum', site: 'ilmpath.xyz', url: 'https://ilmpath.xyz/apps/attributes-of-allah' },
    // The app says which copy it holds; a newer one replaces it.
    made: new Date().toISOString().slice(0, 10),
    mushaf: quran.edition,
    attributes,
  });
  writeFileSync(OUT, out);
  console.log(`written: local-data/attributes/attributes.json, ${Math.round(Buffer.byteLength(out) / 1000)} KB`);
}
