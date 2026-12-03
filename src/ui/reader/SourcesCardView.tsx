import { BidiText } from '../../components/BidiText';
import type { SourceQuote, SourcesCard, SourcesExplanation } from '../../types';
import { Spinner } from '../kit';
import { useReadOnly } from '../../app/readOnly';
import { geminiModelName } from '../../translation/gemini';
import { MAX_TERMS } from '../../retrieval/library/sourceQuotes';
import { RefLine, SegmentEnglish, SOURCE_NAMES } from './sourceRefView';

// A Sources card: what the books say about a selection (the owner's order
// "Split Explain into a free Sources and a paid Explain", 2026-12-02).
//
// Top to bottom: the selection; the search box until the search is confirmed;
// then the numbered quotes, each the page's own words with its reference from
// the source and a link to the page on shamela.ws, and its English only when
// asked for; what happened at the sources; and last, set apart and labelled,
// Claude's explanation of those quotes when the user paid for one.
//
// Every control that spends somebody's key — Suggest terms, Translate,
// Explain, Retry — is absent in a shared view, as every paid control is
// (app/readOnly.ts). So is everything that changes the card.

export interface SourcesCardActions {
  onQueryChange: (query: string) => void;
  onSearch: () => void;
  onSuggest: () => void;
  onSearchAgain: () => void;
  onTranslate: (number: number) => void;
  onExplain: () => void;
  onRetryExplanation: (explanation: SourcesExplanation) => void;
}

export function SourcesCardView({
  card,
  isActive,
  stage,
  actions,
  onFocus,
  onToggleCollapse,
  onDelete,
}: {
  card: SourcesCard;
  isActive: boolean;
  /** What the card is doing ("Searching the library…"). */
  stage?: string;
  /** Absent in a shared, read-only view. */
  actions?: SourcesCardActions;
  onFocus: () => void;
  onToggleCollapse: () => void;
  onDelete: () => void;
}) {
  const readOnly = useReadOnly();
  const controls = readOnly ? undefined : actions;
  const frame = `ltr-isolate rounded-lg border border-l-4 transition ${
    isActive ? 'border-accent border-l-accent shadow-md' : 'border-rule border-l-verse/60 shadow-sm hover:border-accent/40'
  }`;
  const badge = (
    <span className="shrink-0 rounded-full bg-verse/10 px-1.5 py-0.5 text-[9px] font-medium text-verse">Sources</span>
  );

  if (card.collapsed) {
    return (
      <article dir="ltr" className={`${frame} bg-surface px-3 py-2`}>
        <div className="flex items-center gap-2">
          <button onClick={onToggleCollapse} className="shrink-0 rounded px-1 text-xs text-muted hover:bg-rule" aria-label="Expand sources">
            ▸
          </button>
          <button onClick={onFocus} className="min-w-0 flex-1 truncate text-left text-[12px]">
            <BidiText>{card.selection}</BidiText>
          </button>
          {badge}
        </div>
      </article>
    );
  }

  const stop = (act: () => void) => (event: { stopPropagation: () => void }) => {
    event.stopPropagation();
    act();
  };
  const explaining = (card.explanations ?? []).some((explanation) => explanation.status === 'loading');

  return (
    <article dir="ltr" onClick={onFocus} className={`${frame} bg-surface p-3`}>
      <div className="mb-2 flex items-center gap-2">
        <button onClick={stop(onToggleCollapse)} className="shrink-0 rounded px-1 text-xs text-muted hover:bg-rule" aria-label="Collapse sources">
          ▾
        </button>
        {badge}
        {card.profileName && <span className="truncate text-[10px] text-muted">{card.profileName}</span>}
      </div>

      <p dir="rtl" lang="ar" className="arabic mb-3 text-[16px] leading-loose" style={{ ['--reader-line-height' as string]: '1.9' }}>
        {card.selection}
      </p>

      {card.status === 'draft' && (
        <QueryBox card={card} stage={stage} controls={controls} stop={stop} />
      )}

      {card.status === 'loading' && <Spinner label={stage ?? 'Searching…'} />}

      {card.status === 'error' && (
        <div className="space-y-2">
          <p className="rounded-md border border-danger-edge bg-danger p-2 text-[12px] text-danger-ink">{card.error}</p>
          {controls && (
            <button onClick={stop(controls.onSearch)} className="rounded-md border border-rule px-2 py-1 text-[12px] hover:bg-rule">
              Search again
            </button>
          )}
        </div>
      )}

      {card.status === 'complete' && (
        <>
          <SearchedFor card={card} />

          {card.quotes.length > 0 ? (
            <ol className="mt-2 space-y-1.5">
              {card.quotes.map((quote) => (
                <QuoteView key={quote.number} quote={quote} onTranslate={controls ? () => controls.onTranslate(quote.number) : undefined} />
              ))}
            </ol>
          ) : (
            <p className="mt-2 text-[12px] text-muted">No page the sources returned holds these phrases word for word, so there is nothing to quote.</p>
          )}

          {(card.pagesWithoutQuote ?? 0) > 0 && (
            <p className="mt-2 text-[11px] text-muted">
              {card.pagesWithoutQuote === 1
                ? 'One more page came back for these phrases without holding them word for word, so nothing was quoted from it.'
                : `${card.pagesWithoutQuote} more pages came back for these phrases without holding them word for word, so nothing was quoted from them.`}
            </p>
          )}

          {(card.printedCitations ?? []).length > 0 && (
            <section className="mt-3">
              <h4 className="mb-1.5 text-[10px] font-medium tracking-wide text-muted uppercase">Cited in the selection</h4>
              <ul className="space-y-1 text-[12px]">
                {card.printedCitations!.map((citation, index) => (
                  <li key={index}>
                    <span className="arabic" dir="rtl">
                      {citation.text}
                    </span>{' '}
                    {citation.ref ? (
                      <a href={citation.ref.url} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()} className="text-accent underline">
                        open that page
                      </a>
                    ) : (
                      <span className="text-muted">— {citation.note}</span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {(card.sourceNotes ?? []).length > 0 && (
            <ul className="mt-3 space-y-0.5 text-[11px] text-notice-ink">
              {card.sourceNotes!.map((note, index) => (
                <li key={index}>{note}</li>
              ))}
            </ul>
          )}

          {(card.explanations ?? []).map((explanation) => (
            <ExplanationView
              key={explanation.id}
              explanation={explanation}
              readOnly={readOnly}
              onRetry={controls && !explaining ? () => controls.onRetryExplanation(explanation) : undefined}
            />
          ))}

          {controls && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {card.quotes.length > 0 && (
                <button
                  onClick={stop(controls.onExplain)}
                  disabled={explaining}
                  className="rounded-md border border-accent/40 px-2 py-1 text-[12px] text-accent hover:bg-accent/5 disabled:opacity-50"
                  title="One request to Claude on your Anthropic key: an explanation that cites these quotes by number"
                >
                  {explaining ? 'Explaining…' : 'Explain (Claude, paid)'}
                </button>
              )}
              <button onClick={stop(controls.onSearchAgain)} className="rounded-md border border-rule px-2 py-1 text-[12px] hover:bg-rule">
                Search differently
              </button>
            </div>
          )}
        </>
      )}

      {!readOnly && (
        <footer className="mt-3 flex items-center gap-2 border-t border-rule pt-2 text-[11px]">
          <span className="text-[10px] text-muted">Quotes are the books’ own words, found and checked by the app.</span>
          <button onClick={stop(onDelete)} className="ml-auto rounded px-2 py-1 text-danger-text hover:bg-danger">
            Delete
          </button>
        </footer>
      )}
    </article>
  );
}

/** The search box: one phrase per line, prefilled from the selection, searched only on Search. */
function QueryBox({
  card,
  stage,
  controls,
  stop,
}: {
  card: SourcesCard;
  stage?: string;
  controls?: SourcesCardActions;
  stop: (act: () => void) => (event: { stopPropagation: () => void }) => void;
}) {
  if (!controls) {
    return (
      <p className="text-[12px] text-muted">
        Not searched. Search phrases:{' '}
        <span className="arabic" dir="rtl">
          {card.query}
        </span>
      </p>
    );
  }
  return (
    <div className="space-y-1.5" onClick={(event) => event.stopPropagation()}>
      <label className="block text-[10px] font-medium tracking-wide text-muted uppercase" htmlFor={`query-${card.id}`}>
        Search for (one phrase per line, up to {MAX_TERMS})
      </label>
      <textarea
        id={`query-${card.id}`}
        dir="rtl"
        lang="ar"
        rows={Math.min(MAX_TERMS, Math.max(2, card.query.split('\n').length))}
        value={card.query}
        onChange={(event) => controls.onQueryChange(event.target.value)}
        className="arabic w-full rounded-md border border-rule bg-parchment px-2 py-1 text-[15px] leading-relaxed"
      />
      {card.termsSuggestedBy && (
        <p className="text-[10px] text-muted">
          Suggested by Gemini {geminiModelName(card.termsSuggestedBy)}. Edit them before searching; what is searched is what the box holds.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={stop(controls.onSearch)}
          disabled={stage !== undefined}
          className="rounded-md bg-accent px-2.5 py-1 text-[12px] font-medium text-on-solid hover:bg-accent/90 disabled:opacity-50"
        >
          Search
        </button>
        <button
          onClick={stop(controls.onSuggest)}
          disabled={stage !== undefined}
          className="rounded-md border border-rule px-2 py-1 text-[12px] hover:bg-rule disabled:opacity-50"
          title="Gemini Flash-Lite writes one to four Arabic search phrases into the box. Nothing is searched until you tap Search."
        >
          Suggest terms
        </button>
        {stage && <Spinner label={stage} />}
      </div>
    </div>
  );
}

/** "Searched for …", each phrase with the total a source gave for it. */
function SearchedFor({ card }: { card: SourcesCard }) {
  const terms = card.terms ?? [];
  if (terms.length === 0) return null;
  return (
    <div className="text-[11px] text-muted">
      Searched for{' '}
      {terms.map((term, index) => {
        const totals = (card.totals ?? []).filter((total) => total.term === term);
        return (
          <span key={term}>
            {index > 0 && ' · '}
            <span className="arabic text-ink" dir="rtl">
              {term}
            </span>
            {totals.map((total) => (
              <span key={total.sourceId}>
                {' '}
                ({SOURCE_NAMES[total.sourceId]}: {total.count.toLocaleString()} {total.count === 1 ? 'page' : 'pages'})
              </span>
            ))}
          </span>
        );
      })}
      {card.quotes.length > 0 && <span> — {card.quotes.length === 1 ? 'one quote' : `${card.quotes.length} quotes`} below.</span>}
    </div>
  );
}

function QuoteView({ quote, onTranslate }: { quote: SourceQuote; onTranslate?: () => void }) {
  const footnote = quote.speaker === 'editor';
  const translation = quote.translation;
  return (
    <li className={`rounded-md border px-2 py-1.5 ${footnote ? 'border-notice-edge bg-notice/40' : 'border-rule bg-parchment'}`}>
      <RefLine number={quote.number} refOf={quote.ref} footnote={footnote} />
      <p dir="rtl" lang="ar" className="arabic text-[14px] leading-relaxed" style={{ ['--reader-line-height' as string]: '1.8' }}>
        {quote.arabic}
      </p>
      {translation?.status === 'loading' && <Spinner label="Translating…" />}
      {translation && translation.status !== 'loading' && translation.segments.some((segment) => segment.english !== '' || segment.note) && (
        <div className="mt-1 space-y-1">
          {translation.segments.map((segment, index) => (
            <SegmentEnglish key={index} segment={segment} />
          ))}
        </div>
      )}
      {translation?.status === 'error' && <p className="mt-1 text-[11px] text-notice-ink">{translation.error}</p>}
      {translation?.rawResponse && translation.rawResponse.trim() !== '' && (
        <details className="mt-1 text-[11px]" onClick={(event) => event.stopPropagation()}>
          <summary className="cursor-pointer text-muted">The model’s reply that could not be used — kept so it is not wasted</summary>
          <p dir="ltr" className="ltr-isolate mt-1 max-h-40 overflow-auto whitespace-pre-wrap">
            <BidiText>{translation.rawResponse}</BidiText>
          </p>
        </details>
      )}
      {onTranslate && translation?.status !== 'loading' && translation?.status !== 'complete' && (
        <button
          onClick={(event) => {
            event.stopPropagation();
            onTranslate();
          }}
          className="mt-1 rounded px-1.5 py-0.5 text-[11px] text-accent hover:bg-accent/5"
          title="The prose in English on Gemini Flash-Lite; verses and ḥadīth from their verified sources"
        >
          {translation?.status === 'error' ? 'Translate again' : 'Translate'}
        </button>
      )}
    </li>
  );
}

/** Claude's explanation, set apart and labelled as its reading. */
function ExplanationView({
  explanation,
  readOnly,
  onRetry,
}: {
  explanation: SourcesExplanation;
  readOnly: boolean;
  onRetry?: () => void;
}) {
  return (
    <section className="mt-3 rounded-md border border-dashed border-notice-edge-strong bg-notice/30 p-2">
      <h4 className="mb-1 flex flex-wrap items-center gap-2 text-[11px] font-medium text-notice-ink">
        Explanation (Claude’s reading, unverified)
        <span className="text-[10px] font-normal text-muted">
          {explanation.model}
          {/* Cost is hidden in a shared view, as on every card; the model is
              not: it says the text was generated, which a reader needs. */}
          {!readOnly && explanation.costUsd ? ` · $${explanation.costUsd.toFixed(4)}` : ''}
        </span>
      </h4>
      {explanation.status === 'loading' && <Spinner label="Explaining…" />}
      {explanation.status === 'complete' && (
        <p dir="ltr" className="ltr-isolate text-[13px] leading-relaxed">
          <BidiText>{explanation.text}</BidiText>
        </p>
      )}
      {(explanation.removedCitations ?? 0) > 0 && (
        <p className="mt-1 text-[11px] text-muted">
          {explanation.removedCitations === 1
            ? 'One citation named no quote on this card and was removed.'
            : `${explanation.removedCitations} citations named no quote on this card and were removed.`}
        </p>
      )}
      {explanation.status === 'error' && (
        <div className="space-y-1.5">
          <p className="rounded-md border border-danger-edge bg-danger p-2 text-[12px] text-danger-ink">{explanation.error}</p>
          {onRetry && (
            <button
              onClick={(event) => {
                event.stopPropagation();
                onRetry();
              }}
              className="rounded-md border border-rule px-2 py-1 text-[12px] hover:bg-rule"
            >
              Retry
            </button>
          )}
        </div>
      )}
      {/* Paid output kept (FOUND_ISSUES 54): a reply that failed or could not
          be read, or the reply as it came before citations were removed. */}
      {explanation.rawResponse && explanation.rawResponse.trim() !== '' && (
        <details className="mt-1.5 text-[11px]" onClick={(event) => event.stopPropagation()}>
          <summary className="cursor-pointer text-muted">
            {explanation.status === 'error'
              ? 'What the model wrote before it stopped — kept so it is not wasted'
              : 'The reply as it came, before citations were removed'}
          </summary>
          <p dir="ltr" className="ltr-isolate mt-1 max-h-56 overflow-auto whitespace-pre-wrap">
            <BidiText>{explanation.rawResponse}</BidiText>
          </p>
        </details>
      )}
    </section>
  );
}
