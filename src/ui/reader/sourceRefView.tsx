import { BidiText } from '../../components/BidiText';
import { toArabicNumerals } from '../../lib/arabic';
import type { SourceRef, TranslatedSegment } from '../../types';

// What a Sources card's quotes and an older Explain card's passages show
// alike: the reference line, from the source's own fields, and a piece of
// English with where it came from. Moved out of ExplanationCardView when the
// Sources card came to need them too (2026-12-02), unchanged.

/** «ج١ ص٣٥». */
export function place(volume: number | null, printPage: number | null): string {
  return [volume !== null ? `ج${toArabicNumerals(volume)}` : '', printPage !== null ? `ص${toArabicNumerals(printPage)}` : '']
    .filter(Boolean)
    .join(' ');
}

export const SOURCE_NAMES: Record<SourceRef['sourceId'], string> = {
  'own-books': 'your library',
  // Credited as where the passage came from; its link is still shamela.ws,
  // since turath numbers books and pages as Shamela does.
  turath: 'turath.io',
  'shamela-mcp': 'Shamela',
};

/** The [n], book, ج/ص, author or the footnote's label, and the link to the page on shamela.ws. */
export function RefLine({ number, refOf, footnote }: { number: number; refOf: SourceRef; footnote: boolean }) {
  return (
    <div className="mb-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[10px] text-muted">
      <span className="font-medium text-ink">[{number}]</span>
      <span className="arabic" dir="rtl">
        {refOf.bookTitle}
      </span>
      <span className="arabic" dir="rtl">
        {place(refOf.volume, refOf.printPage)}
      </span>
      {footnote ? (
        <span className="rounded-full bg-notice-strong px-1.5 text-notice-ink">footnote — the editor’s or a commentator’s, not the author’s</span>
      ) : (
        refOf.author && (
          <span className="arabic" dir="rtl">
            {refOf.author}
          </span>
        )
      )}
      <a
        href={refOf.url}
        target="_blank"
        rel="noreferrer"
        onClick={(event) => event.stopPropagation()}
        className="ml-auto text-accent underline"
      >
        {SOURCE_NAMES[refOf.sourceId]} · page {refOf.pageId}
      </a>
    </div>
  );
}

/** One segment's English, with where it came from: scripture is never the model's. */
export function SegmentEnglish({ segment }: { segment: TranslatedSegment }) {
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
