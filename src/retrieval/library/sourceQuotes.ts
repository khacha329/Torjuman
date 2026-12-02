import type { ResearchCard, SourceQuote } from '../../types';
import { searchLetters } from '../../lib/arabic';
import type { OpenedPage } from './LibrarySource';
import { checkQuote, pageUnits, quoteWords, type PageUnit } from './quoteCheck';

// What a Sources card quotes, and the search phrases it starts from.
//
// A Sources card is the free half of what Explain was (the owner's order
// "Split Explain into a free Sources and a paid Explain", 2026-12-02): the
// user confirms the search phrases, the app searches the research profile's
// sources (research.ts, unchanged), and every quote on the card is cut here,
// by the app, from a page a source returned. No model picks a passage any
// more. A quote is the sentence that holds a search phrase's words, with a
// neighbouring sentence when that one is short, sliced from the page exactly
// as fetched and put through the same check every quoted passage has passed
// since Explain moved to library sources (quoteCheck.ts `checkQuote`).
//
// A page on which no phrase stands word for word gets no quote. turath.io
// stems and Shamela ranks pages by meaning, so a page can come back for a
// phrase it does not contain; quoting the nearest sentence at a guess would
// put words on the card that were never found. The card counts those pages
// instead.

/**
 * The prefill's length: the first six words of the selection's first
 * sentence, as plain letters.
 *
 * Why six. turath.io searches every word of a phrase (AND, with stemming), so
 * each word narrows the search, and a selected paragraph searched whole finds
 * nothing but the selected page itself. Two or three words is usually the
 * term the user is asking about, but the app cannot tell which two or three,
 * and the box is there to be edited: six keeps a short selection whole (most
 * Sources selections are a phrase) and gives a long one a start that still
 * finds pages, from which the user deletes what is not the term. And
 * research.ts treats a phrase of three words or more that stands in the
 * selection as one the selection quotes, which an online source must find or
 * hand over; six words of the selection's own first sentence keeps that test
 * meaningful.
 *
 * Why the first sentence. A selection that runs over a sentence end joins two
 * statements, and the words either side of the stop rarely make a phrase any
 * book contains.
 */
export const QUERY_MAX_WORDS = 6;

/** At most this many phrases are searched: as many as "Suggest terms" writes. */
export const MAX_TERMS = 4;

/** A sentence ends at an Arabic or Latin stop, question or exclamation mark, a colon or semicolon, or a line break. */
const SENTENCE_END = /[.؟?!:؛]|\n/;

/** The search box's first contents for a selection (QUERY_MAX_WORDS says why). */
export function queryFromSelection(selection: string): string {
  const firstSentence = selection.split(SENTENCE_END).find((part) => searchLetters(part) !== '') ?? '';
  return searchLetters(firstSentence).split(' ').filter(Boolean).slice(0, QUERY_MAX_WORDS).join(' ');
}

/**
 * The phrases a query box holds: one per line, as plain letters, empty lines
 * and repeats dropped, at most MAX_TERMS. What is searched is exactly this, and
 * the card shows it.
 */
export function termsFromQuery(query: string): string[] {
  const terms: string[] = [];
  for (const line of query.split('\n')) {
    const term = searchLetters(line);
    if (term !== '' && !terms.includes(term)) terms.push(term);
  }
  return terms.slice(0, MAX_TERMS);
}

/**
 * A quote under this many words takes in the sentence before it and the one
 * after, one each at most: a short sentence on its own («قال: نعم.») says
 * nothing about the term.
 */
const QUOTE_MIN_WORDS = 12;
/** At most this many quotes from one page's body, or one page's footnotes. */
const QUOTES_PER_TEXT = 2;

export interface QuotesOutcome {
  /** Numbered from 1, in page order, a page's body before its footnotes. */
  quotes: SourceQuote[];
  /** Pages opened on which no phrase stands word for word. */
  pagesWithoutQuote: number;
}

/** Each page's quotes for the phrases, sliced and checked. */
export function quotesFromPages(pages: OpenedPage[], terms: string[]): QuotesOutcome {
  const phrases = terms.map((term) => ({ term, words: quoteWords(term) })).filter((phrase) => phrase.words.length > 0);
  const quotes: SourceQuote[] = [];
  let pagesWithoutQuote = 0;
  for (const page of pages) {
    let found = 0;
    for (const field of ['body', 'footnotes'] as const) {
      const text = field === 'body' ? page.body : (page.footnotes ?? '');
      if (text.trim() === '') continue;
      for (const quote of quotesInText(text, phrases)) {
        quotes.push({
          number: quotes.length + 1,
          // Every field from the source; `field` from which of the page's texts it is.
          ref: { ...page.ref, field },
          arabic: quote.arabic,
          speaker: field === 'footnotes' ? 'editor' : 'author',
          term: quote.term,
        });
        found++;
      }
    }
    if (found === 0) pagesWithoutQuote++;
  }
  return { quotes, pagesWithoutQuote };
}

/** One text's quotes: for each phrase in order, its first place, unless an earlier quote already holds it. */
function quotesInText(text: string, phrases: { term: string; words: string[] }[]): { arabic: string; term: string }[] {
  const units = pageUnits(text);
  const unitWords = units.map((unit) => quoteWords(text.slice(unit.start, unit.end)));
  const taken: { first: number; last: number; term: string; arabic: string }[] = [];
  for (const phrase of phrases) {
    if (taken.length >= QUOTES_PER_TEXT) break;
    const match = findPhrase(unitWords, phrase.words);
    if (!match) continue;
    if (taken.some((quote) => match.first <= quote.last && match.last >= quote.first)) continue;
    const { first, last } = widen(unitWords, match);
    // The same check every quoted passage passes: the units exist, there are
    // not too many, the sentences that hold the phrase stand inside the slice,
    // and the slice is, folded, a run of the page's own words. Here the
    // words checked are cut from the same page, so in practice it can only
    // refuse on its range and length limits (more than twelve sentences,
    // under three words): the word-for-word guarantee is the slicing itself,
    // and the check is kept so a quote meets the one rule every quoted
    // passage has met.
    const checked = checkQuote(text, units, {
      first: first + 1,
      last: last + 1,
      words: sliceOf(text, units, match.first, match.last),
    });
    if (!checked.ok) continue;
    taken.push({ first, last, term: phrase.term, arabic: checked.arabic });
  }
  return taken.sort((a, b) => a.first - b.first).map(({ arabic, term }) => ({ arabic, term }));
}

/**
 * The letters Arabic writes joined to the front of a word: wa-, fa-, bi-,
 * ka-, li-, and wa- or fa- before bi-, ka- or li-. A page writes «وحبس
 * النفس» where the phrase is «حبس النفس», and «للنفس» where it is «النفس»
 * (li- over the article's alif), so a page's word may carry one of these
 * that the phrase's word does not. Nothing else is folded: a page's «الحبس»
 * is not the phrase's «حبس».
 */
const PROCLITICS = ['و', 'ف', 'ب', 'ك', 'ل', 'وب', 'فب', 'وك', 'فك', 'ول', 'فل'];

/** Whether a page's folded word is the phrase's, or the phrase's with a proclitic. */
function sameWord(page: string, phrase: string): boolean {
  if (page === phrase) return true;
  for (const clitic of PROCLITICS) {
    if (page.length <= clitic.length || !page.startsWith(clitic)) continue;
    const rest = page.slice(clitic.length);
    if (rest === phrase) return true;
    // li- before the article: ل + النفس is written للنفس.
    if (clitic.endsWith('ل') && phrase.startsWith('ال') && `ا${rest}` === phrase) return true;
  }
  return false;
}

/**
 * Where a phrase stands: its words in order and unbroken across the text,
 * as units first to last; else the first unit holding all its words in any
 * order (a phrase the source matched with its words apart). Null when neither.
 */
function findPhrase(unitWords: string[][], phrase: string[]): { first: number; last: number } | null {
  const flat: { word: string; unit: number }[] = unitWords.flatMap((words, unit) => words.map((word) => ({ word, unit })));
  outer: for (let at = 0; at + phrase.length <= flat.length; at++) {
    for (let k = 0; k < phrase.length; k++) {
      if (!sameWord(flat[at + k].word, phrase[k])) continue outer;
    }
    return { first: flat[at].unit, last: flat[at + phrase.length - 1].unit };
  }
  const index = unitWords.findIndex((words) => phrase.every((word) => words.some((candidate) => sameWord(candidate, word))));
  return index === -1 ? null : { first: index, last: index };
}

/** The match with the sentence before and the one after, while it is under QUOTE_MIN_WORDS. */
function widen(unitWords: string[][], match: { first: number; last: number }): { first: number; last: number } {
  let { first, last } = match;
  const words = () => unitWords.slice(first, last + 1).reduce((sum, unit) => sum + unit.length, 0);
  if (words() < QUOTE_MIN_WORDS && first > 0) first--;
  if (words() < QUOTE_MIN_WORDS && last < unitWords.length - 1) last++;
  return { first, last };
}

function sliceOf(text: string, units: PageUnit[], first: number, last: number): string {
  return text.slice(units[first].start, units[last].end);
}

// ---------------------------------------------------------------------------
// A card stored mid-request
// ---------------------------------------------------------------------------

/** What a search, a translation or an explanation cut off by a closed tab says. */
export const INTERRUPTED =
  'This was cut off before it finished (the tab was closed or reloaded). Nothing from it was kept.';

/**
 * The card as it should read after a reload. A Sources card stores its
 * search, each quote's translation and each explanation as 'loading' while
 * the request is out, so a closed tab leaves them so; read back unchanged,
 * the card would spin for good and its Translate, Explain and Retry would
 * stay hidden behind it (the review of 6cc893c; useTranslator keeps its
 * 'loading' in memory for the same reason). Here the search becomes an
 * error with Search again, the quote's Translate comes back, and the
 * explanation an error with Retry. A paid reply that was still streaming is
 * lost either way: nothing of it reached storage. Applied where cards are
 * read (useSources) and where a share is built (buildBundle). Every other
 * card, and every part not left loading, is returned as it was.
 */
export function settleInterrupted<T extends ResearchCard>(card: T): T {
  if (card.kind !== 'sources') return card;
  const loading =
    card.status === 'loading' ||
    card.quotes.some((quote) => quote.translation?.status === 'loading') ||
    (card.explanations ?? []).some((explanation) => explanation.status === 'loading');
  if (!loading) return card;
  return {
    ...card,
    ...(card.status === 'loading' ? { status: 'error' as const, error: INTERRUPTED, errorKind: 'interrupted' as const } : {}),
    quotes: card.quotes.map((quote) => {
      if (quote.translation?.status !== 'loading') return quote;
      const { translation: _cut, ...rest } = quote;
      return rest;
    }),
    ...(card.explanations
      ? {
          explanations: card.explanations.map((explanation) =>
            explanation.status === 'loading'
              ? { ...explanation, status: 'error' as const, error: INTERRUPTED, errorKind: 'interrupted' as const }
              : explanation,
          ),
        }
      : {}),
  };
}
