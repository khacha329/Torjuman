import { useMemo } from 'react';
import { BidiText } from '../../components/BidiText';
import { searchTerms, termsInOrder } from '../../qul/terms';
import type { TermGlossary } from '../../qul/termsFile';
import type { TermCard } from '../../types';

// Every term of the imported glossary, to study without a book
// (docs/plans/terms.md, PR 3): shown in the term sheet, from a card or from
// Settings. What was typed and chosen is the sheet's, so that Back from a card
// finds the list as it was.

export interface TermsFilter {
  query: string;
  /** One science only, by the file's own name for it. */
  field: string | null;
}

export function TermsList({
  glossary,
  filter: { query, field },
  onFilter,
  onOpen,
}: {
  glossary: TermGlossary;
  filter: TermsFilter;
  onFilter: (filter: TermsFilter) => void;
  onOpen: (card: TermCard) => void;
}) {
  const all = useMemo(() => termsInOrder(glossary.cards.values()), [glossary]);
  const fields = useMemo(() => [...new Set(all.map((card) => card.field))].sort(), [all]);
  const found = searchTerms(all, query);
  const shown = field === null ? found : found.filter((card) => card.field === field);

  return (
    // As tall with few results as with many: the sheet stands on the bottom of
    // the screen, and would sink behind the keyboard as the list got shorter.
    <div data-all-terms className="min-h-[70vh]">
      <input
        type="search"
        value={query}
        onChange={(event) => onFilter({ query: event.target.value, field })}
        placeholder="Search: a name, a meaning, or Arabic"
        aria-label="Search the terms"
        dir="auto"
        className="min-h-11 w-full rounded-md border border-rule bg-surface px-3 text-[14px]"
      />
      <div role="group" aria-label="Field" className="mt-3 flex flex-wrap gap-2">
        {fields.map((name) => (
          <button
            key={name}
            aria-pressed={name === field}
            onClick={() => onFilter({ query, field: name === field ? null : name })}
            className={`min-h-11 rounded-full border px-4 text-[13px] ${name === field ? 'border-accent bg-accent/10 font-medium' : 'border-rule text-muted'}`}
          >
            {name}
          </button>
        ))}
      </div>
      <p role="status" className="mt-3 text-[11px] text-muted">
        {shown.length} of {all.length} terms
      </p>
      <ul className="mt-1 divide-y divide-rule">
        {shown.map((card) => (
          <li key={card.key}>
            <button data-term-row={card.key} onClick={() => onOpen(card)} className="flex min-h-11 w-full items-center gap-3 py-2 text-left">
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-medium">{card.translit}</span>
                <span className="block truncate text-[12px] text-muted">
                  <BidiText>{card.literal}</BidiText>
                </span>
              </span>
              <span dir="rtl" lang="ar" className="arabic max-w-[45%] text-[17px]">
                {card.arabic}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
