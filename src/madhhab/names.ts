// The names part of the madhhab colours: which words of a paragraph name a
// school, and which one. Whether a paragraph's names are shown at all is not
// decided here: the reader colours them only where there is no strip
// (docs/plans/madhhab-colours.md, "Names").

import type { InlineSpan } from '../types';
import { bareText, schoolWords, type SchoolWord } from './schools';

/**
 * The school names in a paragraph's display text, as offsets into that text:
 * the whole written word, joined letters and vowels included. A name inside a
 * verse is left out, because the verse keeps its own styling.
 */
export function madhhabNames(text: string, spans: readonly InlineSpan[] = []): SchoolWord[] {
  const { bare, at } = bareText(text);
  const verses = spans.filter((span) => span.kind === 'quran' || span.kind === 'quran_ref');
  return schoolWords(bare)
    .map(({ start, end, school }) => {
      // The marks on the last letter belong to the word; a tatweel after it is
      // the book's dash.
      const after = text.slice(at[end - 1] + 1, at[end]);
      return { start: at[start], end: at[end - 1] + 1 + after.replace(/\u0640.*$/s, '').length, school };
    })
    .filter(({ start, end }) => !verses.some((span) => start < span.end && end > span.start));
}
