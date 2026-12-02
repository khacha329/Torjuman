import { BidiText } from '../../components/BidiText';
import { toArabicNumerals } from '../../lib/arabic';
import type { ExplanationCard, ExplainPassage, TranslatedSegment } from '../../types';
import { Spinner } from '../kit';
import { useReadOnly } from '../../app/readOnly';

// An answer to "what does this phrase mean as a concept", attached beneath the
// translation it hangs from.
//
// It never modifies that translation. Deleting it leaves the parent untouched.
//
// What a card made since Explain moved to library sources shows: the
// explanation, then each passage it rests on — the Arabic as the page has it,
// its reference from the source's own fields, a footnote labelled as the
// editor's, and its English segment by segment (a verse's from the muṣḥaf, a
// ḥadīth's note, prose the model's). Then what happened at the sources, and
// any printed citation in the selection with the page it resolves to. A card
// made before keeps its own-library excerpts and web sources and shows them as
// it always did.

export function ExplanationCardView({
  card,
  isActive,
  stage,
  onFocus,
  onToggleCollapse,
  onRetry,
  onDelete,
}: {
  card: ExplanationCard;
  isActive: boolean;
  /** What a card in progress is doing ("Searching the library…"). */
  stage?: string;
  onFocus: () => void;
  onToggleCollapse: () => void;
  /** Absent in a shared, read-only view. */
  onRetry?: () => void;
  onDelete: () => void;
}) {
  const readOnly = useReadOnly();
  const frame = `ltr-isolate rounded-lg border border-l-4 transition ${
    isActive
      ? 'border-accent border-l-accent shadow-md'
      : 'border-rule border-l-verse/60 shadow-sm hover:border-accent/40'
  }`;

  const badge = (
    <span className="shrink-0 rounded-full bg-verse/10 px-1.5 py-0.5 text-[9px] font-medium text-verse">
      Explanation
    </span>
  );

  if (card.collapsed) {
    return (
      <article dir="ltr" className={`${frame} bg-white px-3 py-2`}>
        <div className="flex items-center gap-2">
          <button
            onClick={onToggleCollapse}
            className="shrink-0 rounded px-1 text-xs text-muted hover:bg-rule"
            aria-label="Expand explanation"
          >
            ▸
          </button>
          <button onClick={onFocus} className="min-w-0 flex-1 truncate text-left text-[12px]">
            <BidiText>{card.query}</BidiText>
          </button>
          {badge}
        </div>
      </article>
    );
  }

  const passages = card.passages ?? [];

  return (
    <article dir="ltr" onClick={onFocus} className={`${frame} bg-white p-3`}>
      <div className="mb-2 flex items-center gap-2">
        <button
          onClick={(event) => {
            event.stopPropagation();
            onToggleCollapse();
          }}
          className="shrink-0 rounded px-1 text-xs text-muted hover:bg-rule"
          aria-label="Collapse explanation"
        >
          ▾
        </button>
        {badge}
        {card.profileName && <span className="truncate text-[10px] text-muted">{card.profileName}</span>}
      </div>

      <p
        dir="rtl"
        lang="ar"
        className="arabic mb-3 text-[16px] leading-loose"
        style={{ ['--reader-line-height' as string]: '1.9' }}
      >
        {card.query}
      </p>

      {card.status === 'loading' && <Spinner label={stage ?? 'Researching…'} />}

      {card.status === 'error' && (
        <div className="space-y-2">
          <p className="rounded-md border border-red-200 bg-red-50 p-2 text-[12px] text-red-900">
            {card.error}
          </p>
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
      {/* Paid output from before the failure (FOUND_ISSUES 54): the search
          terms, an explanation that could not be read, a translation that
          came back wrong. Closed, since it is background, not the answer. */}
      {card.rawResponse && card.rawResponse.trim() !== '' && (
        <details className="mt-2 text-[12px]">
          <summary className="cursor-pointer text-xs text-muted">
            {card.status === 'error'
              ? 'What the model wrote before it stopped — kept so it is not wasted'
              : 'The model’s reply that could not be used — kept so it is not wasted'}
          </summary>
          <p dir="ltr" className="ltr-isolate mt-1 max-h-56 overflow-auto whitespace-pre-wrap">
            <BidiText>{card.rawResponse}</BidiText>
          </p>
        </details>
      )}

      {card.status === 'complete' && (
        <>
          {card.explanation !== '' && (
            <p dir="ltr" className="ltr-isolate text-[13px] leading-relaxed">
              <BidiText>{card.explanation}</BidiText>
            </p>
          )}
          {card.status === 'complete' && card.error && (
            <p className="rounded-md border border-amber-200 bg-amber-50 p-2 text-[12px] text-amber-900">{card.error}</p>
          )}

          {passages.length > 0 && (
            <section className="mt-3">
              <h4 className="mb-1.5 text-[10px] font-medium tracking-wide text-muted uppercase">Passages</h4>
              <ol className="space-y-1.5">
                {/* The model's own number for each, so the explanation's [n]
                    always points here; a dropped pick leaves its number out. */}
                {passages.map((passage, index) => (
                  <PassageView key={index} number={passage.number ?? index + 1} passage={passage} />
                ))}
              </ol>
            </section>
          )}

          {(card.droppedQuotes ?? 0) > 0 && (
            <p className="mt-2 text-[11px] text-muted">
              {missingNumbers(card).length > 0 &&
                `${missingNumbers(card).map((n) => `[${n}]`).join(', ')} ${missingNumbers(card).length === 1 ? 'has' : 'have'} no passage: `}
              {card.droppedQuotes === 1
                ? 'one passage the model chose did not match its page word for word and was left off, so the statement it marks is unsupported.'
                : `${card.droppedQuotes} passages the model chose did not match their pages word for word and were left off, so the statements they mark are unsupported.`}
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
                      <a
                        href={citation.ref.url}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(event) => event.stopPropagation()}
                        className="text-accent underline"
                      >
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

          {/* The cards made before library sources. */}
          {card.localSources.length > 0 && (
            <section className="mt-3">
              <h4 className="mb-1.5 text-[10px] font-medium tracking-wide text-muted uppercase">
                From your library
              </h4>
              <ul className="space-y-1.5">
                {card.localSources.map((source, index) => (
                  <li key={index} className="rounded-md border border-rule bg-parchment px-2 py-1.5">
                    <div className="mb-1 flex flex-wrap items-baseline gap-2 text-[10px] text-muted">
                      <span className="arabic" dir="rtl">
                        {source.bookTitle}
                      </span>
                      <span className="arabic" dir="rtl">
                        {source.volume !== null && `ج${toArabicNumerals(source.volume)} `}
                        {source.printPage !== null && `ص${toArabicNumerals(source.printPage)}`}
                      </span>
                    </div>
                    <p
                      dir="rtl"
                      lang="ar"
                      className="arabic text-[14px] leading-relaxed"
                      style={{ ['--reader-line-height' as string]: '1.8' }}
                    >
                      {source.excerpt}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {card.webSources.length > 0 && (
            <section className="mt-3">
              <h4 className="mb-1.5 flex items-center gap-2 text-[10px] font-medium tracking-wide text-muted uppercase">
                From the web
                <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] normal-case text-amber-900">
                  unverified
                </span>
              </h4>
              <ul className="space-y-1.5">
                {card.webSources.map((source, index) => (
                  <li key={index} className="rounded-md border border-amber-200/70 px-2 py-1.5">
                    <a
                      href={source.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[12px] font-medium text-accent underline"
                    >
                      {source.title}
                    </a>
                    <span className="ml-1.5 text-[10px] text-muted">{source.siteName}</span>
                    <p dir="ltr" className="ltr-isolate mt-1 text-[12px] leading-relaxed text-muted">
                      <BidiText>{source.excerpt}</BidiText>
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {(card.sourceNotes ?? []).length > 0 && card.status !== 'loading' && (
        <ul className="mt-3 space-y-0.5 text-[11px] text-amber-900">
          {card.sourceNotes!.map((note, index) => (
            <li key={index}>{note}</li>
          ))}
        </ul>
      )}

      {card.searchTerms && card.searchTerms.length > 0 && card.status !== 'loading' && (
        <p className="mt-2 text-[10px] text-muted">
          Searched for{' '}
          {card.searchTerms.map((term, index) => (
            <span key={index}>
              {index > 0 && ' · '}
              <span className="arabic" dir="rtl">
                {term}
              </span>
            </span>
          ))}
        </p>
      )}

      <footer className="mt-3 flex items-center gap-2 border-t border-rule pt-2 text-[11px]">
        <span className="text-[10px] text-muted">
          {card.model}
          {/* Cost is hidden in a shared view — see CostLabel in
              TranslationCardView. The model is not: it says the answer was
              generated, which a reader needs. */}
          {!readOnly && card.costUsd ? ` · $${card.costUsd.toFixed(4)}` : ''}
        </span>
        {!readOnly && (
          <button
            onClick={onDelete}
            className="ml-auto rounded px-2 py-1 text-red-700 hover:bg-red-50"
          >
            Delete
          </button>
        )}
      </footer>
    </article>
  );
}

/** The [n] markers whose passage was dropped: the numbers up to the last kept one, or past it, that no kept passage has. */
function missingNumbers(card: ExplanationCard): number[] {
  const kept = new Set((card.passages ?? []).map((passage) => passage.number));
  const total = kept.size + (card.droppedQuotes ?? 0);
  const missing: number[] = [];
  for (let n = 1; n <= total; n++) if (!kept.has(n)) missing.push(n);
  return missing;
}

/** «ج١ ص٣٥». */
function place(volume: number | null, printPage: number | null): string {
  return [volume !== null ? `ج${toArabicNumerals(volume)}` : '', printPage !== null ? `ص${toArabicNumerals(printPage)}` : '']
    .filter(Boolean)
    .join(' ');
}

const SOURCE_NAMES: Record<ExplainPassage['ref']['sourceId'], string> = {
  'own-books': 'your library',
  // Credited as where the passage came from; its link is still shamela.ws,
  // since turath numbers books and pages as Shamela does.
  turath: 'turath.io',
  'shamela-mcp': 'Shamela',
};

function PassageView({ number, passage }: { number: number; passage: ExplainPassage }) {
  const { ref } = passage;
  const footnote = passage.speaker === 'editor';
  return (
    <li className={`rounded-md border px-2 py-1.5 ${footnote ? 'border-amber-200 bg-amber-50/40' : 'border-rule bg-parchment'}`}>
      <div className="mb-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[10px] text-muted">
        <span className="font-medium text-ink">[{number}]</span>
        <span className="arabic" dir="rtl">
          {ref.bookTitle}
        </span>
        <span className="arabic" dir="rtl">
          {place(ref.volume, ref.printPage)}
        </span>
        {footnote ? (
          <span className="rounded-full bg-amber-100 px-1.5 text-amber-900">footnote — the editor’s or a commentator’s, not the author’s</span>
        ) : (
          ref.author && (
            <span className="arabic" dir="rtl">
              {ref.author}
            </span>
          )
        )}
        <a
          href={ref.url}
          target="_blank"
          rel="noreferrer"
          onClick={(event) => event.stopPropagation()}
          className="ml-auto text-accent underline"
        >
          {SOURCE_NAMES[ref.sourceId]} · page {ref.pageId}
        </a>
      </div>
      <p
        dir="rtl"
        lang="ar"
        className="arabic text-[14px] leading-relaxed"
        style={{ ['--reader-line-height' as string]: '1.8' }}
      >
        {passage.arabic}
      </p>
      {passage.segments.some((segment) => segment.english !== '' || segment.note) && (
        <div className="mt-1 space-y-1">
          {passage.segments.map((segment, index) => (
            <SegmentEnglish key={index} segment={segment} />
          ))}
        </div>
      )}
      {passage.translationNote && <p className="mt-1 text-[11px] text-amber-900">{passage.translationNote}</p>}
      {passage.sourceCheck && (
        <p className="mt-1 text-[10px] text-muted">
          {SOURCE_NAMES[passage.sourceCheck.sourceId]}’s own check: {passage.sourceCheck.verdict}
        </p>
      )}
    </li>
  );
}

/** One segment's English, with where it came from: scripture is never the model's. */
function SegmentEnglish({ segment }: { segment: TranslatedSegment }) {
  if (segment.type === 'prose') {
    if (segment.english === '') return null;
    return (
      <p dir="ltr" className="ltr-isolate text-[12px] leading-relaxed">
        <BidiText>{segment.english}</BidiText>
        {segment.source === 'model' && <span className="ml-1 text-[10px] text-muted">(model)</span>}
      </p>
    );
  }
  return (
    <div className="rounded border border-verse/20 bg-verse/5 px-1.5 py-1 text-[12px]">
      {segment.english !== '' ? (
        <p dir="ltr" className="ltr-isolate leading-relaxed">
          <BidiText>{segment.english}</BidiText>
          {segment.reference && <span className="ml-1 text-[10px] text-muted">({segment.reference})</span>}
        </p>
      ) : (
        <p className="text-[11px] text-muted">
          <span className="arabic" dir="rtl">
            {segment.arabic}
          </span>
          {' — '}
          {segment.note ?? 'Translation unavailable.'}
        </p>
      )}
      {segment.english !== '' && segment.note && <p className="text-[10px] text-muted">{segment.note}</p>}
    </div>
  );
}
