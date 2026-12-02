import type { Book } from '../../types';
import { letterFold, parseArabicNumber } from '../../lib/arabic';

// "book vol/page" citations in the text a user looks up Sources for.
//
// A sharḥ cites another work by its printed volume and page: «فتح الباري
// (١/ ٩)», «انظر: شرح النووي على مسلم ١٣/ ٥٣». A Sources search resolves such a
// citation to the page it names, opens it, and offers it on the card, so
// the user can check the cited place rather than trust the citation (the
// spike's own second test citation turned out wrong: that page was about
// something else).
//
// Two things in the same typography are not citations and must not be read
// as one (both measured in 9260 by the spike, which found no real
// vol/page citation in that book at all): a verse range «(التوبة: ١٢٠/١٢١)»,
// whose brackets hold a sūra name and a colon, and a ḥadīth's double
// numbering «٢/٢٤١», which stands bare. So a citation is a title followed by
// a volume and page, never a bare pair of numbers.

export interface FoundCitation {
  /** The citation as written. */
  text: string;
  bookTitle: string;
  /** The imported book it names, when it names one. */
  bookId: number | null;
  volume: number | null;
  printPage: number;
}

const DIGITS = '[0-9٠-٩]+';
/** After a title: «(١/ ٩)», «١/٩», «ج١ ص٩», «ج ١، ص ٩», «(١٣/ ٥٣)», «ص ٩٠». */
const AFTER_TITLE = new RegExp(
  `^[\\s،,:]*\\(?\\s*(?:(?:ج\\s*)?(${DIGITS})\\s*[/،,]\\s*(?:ص\\s*)?(${DIGITS})|ص\\s*(${DIGITS}))\\s*\\)?`,
);
/** A bracketed «(١/ ٩)» with only numbers inside, after any words. */
const BRACKETED = new RegExp(`\\(\\s*(${DIGITS})\\s*/\\s*(${DIGITS})\\s*\\)`, 'g');

/**
 * The names a sharḥ writes a book by: its full title, the title before an
 * edition note («فتح الباري بشرح البخاري - ط السلفية» → «فتح الباري بشرح
 * البخاري»), and that title's first two words («فتح الباري»).
 */
function namesOf(title: string): string[] {
  const base = title.split(/\s+-\s+|\s+\(|\s+ط\s/)[0].trim();
  const words = base.split(/\s+/);
  const names = new Set([title.trim(), base]);
  if (words.length > 2) names.add(words.slice(0, 2).join(' '));
  return [...names].filter((name) => letterFold(name).split(' ').length >= 2);
}

/**
 * Citations in `text` of the books in `books` (the user's imported books),
 * then any other bracketed «(vol/ page)» after words, whose book the app
 * cannot name.
 */
export function findPrintedCitations(text: string, books: readonly Book[]): FoundCitation[] {
  const found: FoundCitation[] = [];
  const taken: [number, number][] = [];

  for (const book of books) {
    for (const name of namesOf(book.title).sort((a, b) => b.length - a.length)) {
      let from = 0;
      for (;;) {
        const at = text.indexOf(name, from);
        if (at === -1) break;
        from = at + name.length;
        const tail = AFTER_TITLE.exec(text.slice(from));
        if (!tail) continue;
        const end = from + tail[0].length;
        if (taken.some(([s, e]) => at < e && s < end)) continue;
        const volume = tail[1] !== undefined ? parseArabicNumber(tail[1]) : null;
        const printPage = parseArabicNumber(tail[2] ?? tail[3] ?? '');
        if (printPage === null) continue;
        taken.push([at, end]);
        found.push({ text: text.slice(at, end).trim(), bookTitle: book.title, bookId: book.shamelaId, volume, printPage });
      }
    }
  }

  for (const match of text.matchAll(BRACKETED)) {
    const at = match.index ?? 0;
    const end = at + match[0].length;
    if (taken.some(([s, e]) => at < e && s < end)) continue;
    // The words before it, up to four, back to a stop: the title as written.
    const before = text.slice(Math.max(0, at - 60), at).split(/[.؟!:\n«»()]/).pop() ?? '';
    const title = before.trim().split(/\s+/).slice(-4).join(' ').replace(/[،,]$/, '').trim();
    const volume = parseArabicNumber(match[1]);
    const printPage = parseArabicNumber(match[2]);
    if (title === '' || printPage === null) continue;
    taken.push([at, end]);
    found.push({ text: `${title} ${match[0]}`.trim(), bookTitle: title, bookId: null, volume, printPage });
  }

  return found;
}
