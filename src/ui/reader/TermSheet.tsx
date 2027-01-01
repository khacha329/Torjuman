import { useEffect, useRef, useState } from 'react';
import { useApp } from '../../app/AppContext';
import { BidiText } from '../../components/BidiText';
import type { TermGlossary } from '../../qul/termsFile';
import type { TermCard, TermQuote } from '../../types';
import { AnchoredPanel } from './AnchoredPanel';
import { TermsList, type TermsFilter } from './TermsList';

// A technical term's card: in a sheet of its own for a clear term, and folded
// under the dictionary for that and for an everyday word (docs/plans/terms.md). Everything in
// it is the imported file's, in its author's words. Where he gives several
// senses all are shown, since which one is meant here is not known.

export interface TermLookup {
  /** The clear terms in the selection, in the text's order. None: the list of all terms. */
  cards: TermCard[];
  anchor: HTMLElement;
}

export function TermSheet({ lookup, glossary, onClose }: { lookup: TermLookup; glossary: TermGlossary; onClose: () => void }) {
  return (
    <AnchoredPanel
      anchor={lookup.anchor}
      onClose={onClose}
      preferSheet
      title={<span className="rounded-full bg-ink/5 px-2 py-0.5 text-[10px] font-medium">Term</span>}
    >
      <TermView cards={lookup.cards} glossary={glossary} withList />
    </AnchoredPanel>
  );
}

/** "Also a term: ʿilla", closed, for each term an everyday word can be. */
export function AlsoTerms({ cards, glossary }: { cards: TermCard[]; glossary: TermGlossary }) {
  return cards.map((card) => (
    <details key={card.key} data-also-term className="mt-4 rounded-md border border-rule">
      <summary className="flex min-h-11 cursor-pointer items-center px-3 text-[13px] font-medium">
        <span>
          Also a term: <BidiText>{card.translit}</BidiText>
        </span>
      </summary>
      <div className="border-t border-rule px-3 py-3">
        <TermView cards={[card]} glossary={glossary} />
      </div>
    </details>
  ));
}

const CHOICE = 'min-h-11 rounded-full border px-4 text-[13px]';

/** The list of all terms, as a step among the cards. */
const LIST = 'list';
const nameOf = (step: TermCard | typeof LIST) => (step === LIST ? 'all terms' : step.translit);

function TermView({ cards, glossary, withList = false }: { cards: TermCard[]; glossary: TermGlossary; withList?: boolean }) {
  // What was opened one from another, cards and the list, the one shown last.
  const [trail, setTrail] = useState<(TermCard | typeof LIST)[]>([cards[0] ?? LIST]);
  const [filter, setFilter] = useState<TermsFilter>({ query: '', field: null });
  const shown = trail[trail.length - 1];
  const top = useRef<HTMLDivElement>(null);
  const before = useRef(trail);

  // A related term is tapped at the foot of a card, and the next one starts at
  // its head. Back in the list, the term just read is in front again.
  useEffect(() => {
    const was = before.current;
    if (was === trail) return;
    before.current = trail;
    top.current?.scrollIntoView({ block: 'nearest' });
    const left = was[was.length - 1];
    if (shown !== LIST || left === LIST || was.length < trail.length) return;
    top.current?.parentElement?.querySelector(`[data-term-row="${CSS.escape(left.key)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [trail, shown]);

  return (
    <div data-term={shown === LIST ? undefined : shown.key}>
      <div ref={top} />
      {cards.length > 1 && trail.length === 1 && (
        <div role="group" aria-label="Terms in the selected words" className="mb-3 flex flex-wrap gap-2">
          {cards.map((card) => (
            <button
              key={card.key}
              aria-pressed={card === shown}
              onClick={() => setTrail([card])}
              className={`${CHOICE} ${card === shown ? 'border-accent bg-accent/10 font-medium' : 'border-rule text-muted'}`}
            >
              {card.translit}
            </button>
          ))}
        </div>
      )}
      {trail.length > 1 && (
        <button onClick={() => setTrail(trail.slice(0, -1))} className={`${CHOICE} mb-3 border-rule`}>
          ← Back to {nameOf(trail[trail.length - 2])}
        </button>
      )}
      {shown === LIST ? (
        <TermsList glossary={glossary} filter={filter} onFilter={setFilter} onOpen={(card) => setTrail([...trail, card])} />
      ) : (
        <Card key={shown.key} card={shown} glossary={glossary} onOpen={(card) => setTrail([...trail, card])} />
      )}
      {/* Once: a card opened from the list has Back to it. */}
      {withList && !trail.includes(LIST) && (
        <button onClick={() => setTrail([...trail, LIST])} className={`${CHOICE} mt-1 border-rule`}>
          All terms
        </button>
      )}
    </div>
  );
}

function Card({ card, glossary, onOpen }: { card: TermCard; glossary: TermGlossary; onOpen: (card: TermCard) => void }) {
  const { credit, cards } = glossary;
  return (
    <article>
      <h3 className="flex flex-wrap items-baseline gap-x-3">
        <span dir="rtl" lang="ar" className="arabic text-[20px]">
          {card.arabic}
        </span>
        <span className="text-[16px] font-semibold">{card.translit}</span>
        <span className="text-[11px] text-muted">{card.field}</span>
      </h3>
      <Label>Literally</Label>
      <Words>{card.literal}</Words>
      <Label>As a term</Label>
      <Words>{card.meaning}</Words>
      <Label>Definition</Label>
      <Quote quote={card.definition} />
      {card.more.length > 0 && (
        <details className="mt-3 rounded-md border border-rule">
          <summary className="flex min-h-11 cursor-pointer items-center px-3 text-[13px] font-medium">More quotes ({card.more.length})</summary>
          <div className="space-y-3 border-t border-rule p-3">
            {card.more.map((quote, index) => (
              <Quote key={index} quote={quote} />
            ))}
          </div>
        </details>
      )}
      <Links label="Opposite" keys={card.opposite} cards={cards} onOpen={onOpen} />
      <Links label="Related terms" keys={card.related.filter((key) => !card.opposite.includes(key))} cards={cards} onOpen={onOpen} />
      <p className="mt-2 text-[11px] text-muted">
        <a href={credit.url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center underline">
          {credit.name}, {credit.site}
        </a>
      </p>
    </article>
  );
}

function Label({ children }: { children: string }) {
  return <h4 className="mt-3 mb-1 text-[10px] font-medium tracking-wide text-muted uppercase">{children}</h4>;
}

function Words({ children }: { children: string }) {
  return (
    <p dir="ltr" className="ltr-isolate text-[14px] leading-relaxed">
      <BidiText>{children}</BidiText>
    </p>
  );
}

function Quote({ quote }: { quote: TermQuote }) {
  const { settings } = useApp();
  return (
    <blockquote className="border-l-2 border-rule pl-3">
      <p
        dir="rtl"
        lang="ar"
        className="arabic text-[18px]"
        style={{ fontFamily: `'${settings.fontFamily}', 'Amiri', serif`, ['--reader-line-height' as string]: '1.9' }}
      >
        {quote.arabic}
      </p>
      <p dir="ltr" className="ltr-isolate mt-1 text-[13px] leading-relaxed">
        <BidiText>{quote.english}</BidiText>
      </p>
      <p dir="ltr" className="ltr-isolate mt-1 text-[11px] text-muted">
        <BidiText>{quote.source}</BidiText>
        {/* Only a web link: the file is imported, and an address of another kind could run as script. */}
        {/^https?:\/\//.test(quote.url) && (
          <a href={quote.url} target="_blank" rel="noreferrer" className="ml-1 inline-flex min-h-11 items-center px-2 text-[12px] text-accent underline">
            source
          </a>
        )}
      </p>
    </blockquote>
  );
}

function Links({ label, keys, cards, onOpen }: { label: string; keys: string[]; cards: TermGlossary['cards']; onOpen: (card: TermCard) => void }) {
  const found = keys.flatMap((key) => cards.get(key) ?? []);
  if (found.length === 0) return null;
  return (
    <>
      <Label>{label}</Label>
      <div className="flex flex-wrap gap-2">
        {found.map((card) => (
          <button key={card.key} onClick={() => onOpen(card)} className={`${CHOICE} border-rule`}>
            {card.translit}
          </button>
        ))}
      </div>
    </>
  );
}
