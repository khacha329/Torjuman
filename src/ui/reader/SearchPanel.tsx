import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../app/AppContext';
import {
  expandHonorifics,
  findInDisplayText,
  normalize,
  readPageQuery,
  toArabicNumerals,
} from '../../lib/arabic';
import type { PageMeta } from '../../platform/storage/StorageAdapter';
import type { Block } from '../../types';
import { inputClass } from '../kit';

export interface SearchResult {
  block: Block;
  range: [number, number] | null;
  context: string;
}

/** A page the query names by number: one "Go to ج… ص…" row. */
interface PageRow {
  pageIndex: number;
  volume: number | null;
  printPage: number;
}

/** "ج٢ ص١٢", or "ص١٢" where the book has no parts, as the header's chip writes it. */
function citationOf(volume: number | null, printPage: number): string {
  return `${volume !== null ? `ج${toArabicNumerals(volume)} ` : ''}ص${toArabicNumerals(printPage)}`;
}

/**
 * The pages a page query names, one row per part that has that printed page.
 *
 * Printed pages start again in every part of a multi-part book, so "ص١٢" is
 * a page in each part; the part the reader is in comes first, because that is
 * the one meant almost every time, then the others in order. Within a part a
 * printed number can stand on more than one Shamela page (a page split in
 * two); the first is the page, as the header's old ج/ص input took it. A page
 * with no printed number (`printPage` null) cannot be named, as before (the
 * owner's answer to Q8 of docs/plans/ui-feedback.md).
 */
function pagesNamed(
  pageMeta: Map<number, PageMeta>,
  wanted: { volume: number | null; page: number },
  currentVolume: number | null,
): PageRow[] {
  const firstInPart = new Map<number | null, PageRow>();
  for (const meta of pageMeta.values()) {
    if (meta.printPage !== wanted.page) continue;
    if (wanted.volume !== null && meta.volume !== wanted.volume) continue;
    const held = firstInPart.get(meta.volume);
    if (!held || meta.pageIndex < held.pageIndex) {
      firstInPart.set(meta.volume, { pageIndex: meta.pageIndex, volume: meta.volume, printPage: wanted.page });
    }
  }
  const rank = (row: PageRow) => (row.volume === currentVolume ? -1 : (row.volume ?? 0));
  return [...firstInPart.values()].sort((a, b) => rank(a) - rank(b));
}

/**
 * Search over the current book, and the way to a printed page.
 *
 * The query goes through exactly the same normalization as the text did at
 * ingest, so a word typed without harakāt finds the vocalised occurrences —
 * which is how anyone actually types Arabic.
 *
 * A query that is a page number (`readPageQuery`: "١٢", "ص١٢", "ج٢ ص١٢",
 * "٢/١٢") also offers a "Go to ج٢ ص١٢" row for each page it names, above the
 * text results, and Enter takes the first. The header's own ج/ص boxes were
 * folded into this (docs/plans/ui-feedback.md, item 2): the same number is
 * both a page and a term a Shamela book prints (a footnote marker, a cited
 * page), so both are offered, the page first (the owner's answer to Q6).
 */
export function SearchPanel({
  bookId,
  pageMeta,
  currentVolume,
  inShare,
  focusRequest,
  onJump,
  onJumpToPage,
  onClose,
}: {
  bookId: string;
  pageMeta: Map<number, PageMeta>;
  /** The part (ج) of the block at the top of the reader, whose page comes first. */
  currentVolume: number | null;
  /** A shared chapter holds only its own pages, and the "no page" row says so. */
  inShare: boolean;
  /** Changes when the header's ج/ص asks for Search: the box takes the focus again. */
  focusRequest: number;
  onJump: (result: SearchResult) => void;
  onJumpToPage: (pageIndex: number) => void;
  onClose: () => void;
}) {
  const { storage } = useApp();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const requestId = useRef(0);
  const box = useRef<HTMLInputElement>(null);

  // autoFocus gives the box the focus when Search opens; a tap on the
  // header's ج/ص with Search already open must give it back, with what was
  // typed selected, so that a new number replaces the old one.
  useEffect(() => {
    if (focusRequest === 0) return;
    box.current?.focus();
    box.current?.select();
  }, [focusRequest]);

  // Not debounced, unlike the text search: it reads the page list in memory,
  // and the row must be there for an Enter typed straight after the number.
  const pageQuery = useMemo(() => readPageQuery(query), [query]);
  const pageRows = useMemo(
    () => (pageQuery ? pagesNamed(pageMeta, pageQuery, currentVolume) : null),
    [pageQuery, pageMeta, currentVolume],
  );

  const run = useCallback(
    async (raw: string) => {
      const normalized = normalize(raw);
      if (normalized.length < 2) {
        // A search still running for a longer query must not answer after
        // this: cut from "١٢" to "١" (now a query of its own, a page), the
        // box showed the old results under the new page row.
        ++requestId.current;
        setSearching(false);
        setResults(null);
        return;
      }

      const id = ++requestId.current;
      setSearching(true);
      const hits = await storage.searchBlocks(bookId, normalized, 200);
      if (id !== requestId.current) return;

      setResults(
        hits.map((hit) => ({
          block: hit.block,
          range: findInDisplayText(hit.block.text, normalized),
          context: hit.block.text,
        })),
      );
      setSearching(false);
    },
    [storage, bookId],
  );

  useEffect(() => {
    const timer = setTimeout(() => void run(query), 250);
    return () => clearTimeout(timer);
  }, [query, run]);

  return (
    // LTR chrome holding RTL snippets; each snippet declares its own direction.
    <div dir="ltr" className="ltr-isolate flex h-full flex-col border-l border-rule bg-surface">
      <div className="flex shrink-0 items-center gap-2 border-b border-rule p-3">
        <input
          ref={box}
          className={inputClass}
          dir="rtl"
          autoFocus
          placeholder="بحث في هذا الكتاب…"
          enterKeyHint="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            // Enter goes to the first page row, the one in the reader's own
            // part; with no row it does nothing, as before. Not while an
            // input method is still composing, where Enter accepts a word.
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            const first = pageRows?.[0];
            if (first) onJumpToPage(first.pageIndex);
          }}
        />
        <button onClick={onClose} className="rounded px-2 py-1 text-sm text-muted hover:bg-rule">
          Close
        </button>
      </div>

      <div className="shrink-0 border-b border-rule px-3 py-1.5 text-[11px] text-muted">
        {searching && 'Searching…'}
        {!searching && results && `${results.length} result${results.length === 1 ? '' : 's'}`}
        {/* Each example isolated: plain in this left-to-right line, the
            Arabic-Indic digits and letters would run together right to left
            and show the two examples swapped around the comma. */}
        {!searching && !results && (
          <>
            Type a word, or a page number (<bdi dir="rtl">١٢</bdi>, <bdi dir="rtl">ج٢ ص١٢</bdi>).
            Diacritics are ignored.
          </>
        )}
      </div>

      <div className="flex-1 overflow-auto">
        {pageQuery && pageRows && (
          <div className="border-b border-rule">
            {pageRows.map((row) => (
              <button
                key={row.pageIndex}
                onClick={() => onJumpToPage(row.pageIndex)}
                className="block w-full border-b border-rule/60 px-3 py-2.5 text-left text-sm font-medium text-accent last:border-b-0 hover:bg-parchment"
              >
                Go to <bdi dir="rtl" className="arabic-inline">{citationOf(row.volume, row.printPage)}</bdi>
              </button>
            ))}
            {pageRows.length === 0 && (
              // Said rather than left blank: the old ج/ص input did nothing at
              // all for a page the book does not have, which read as broken.
              <button disabled className="block w-full px-3 py-2.5 text-left text-sm text-muted">
                No page{' '}
                <bdi dir="rtl" className="arabic-inline">
                  {pageQuery.volume === null
                    ? toArabicNumerals(pageQuery.page)
                    : citationOf(pageQuery.volume, pageQuery.page)}
                </bdi>{' '}
                in this {inShare ? 'chapter' : 'book'}
              </button>
            )}
          </div>
        )}

        {results?.map((result) => {
          const pageIndex = Number(result.block.pageId.split(':p')[1] ?? 0);
          const meta = pageMeta.get(pageIndex);

          return (
            <button
              key={result.block.id}
              onClick={() => onJump(result)}
              className="block w-full border-b border-rule/60 px-3 py-2.5 text-right hover:bg-parchment"
            >
              <p
                dir="rtl"
                lang="ar"
                className="arabic text-[15px] leading-relaxed"
                style={{ ['--reader-line-height' as string]: '1.9' }}
              >
                {renderExcerpt(result)}
              </p>
              {/* Right to left, under a snippet set flush right: set left to
                  right it sat at the left edge, apart from the text it
                  cites (docs/plans/ui-feedback.md, item 4, candidate D). */}
              <p dir="rtl" className="mt-1 text-[11px] text-muted">
                {meta?.volume !== null && meta?.volume !== undefined && (
                  <bdi className="arabic-inline">ج{toArabicNumerals(meta.volume)}</bdi>
                )}{' '}
                {meta?.printPage !== null && meta?.printPage !== undefined && (
                  <bdi className="arabic-inline">ص{toArabicNumerals(meta.printPage)}</bdi>
                )}
              </p>
            </button>
          );
        })}

        {results?.length === 0 && (
          <p className="p-4 text-center text-sm text-muted">No matches.</p>
        )}
      </div>
    </div>
  );
}

/** A window of surrounding text with the match marked. */
function renderExcerpt(result: SearchResult) {
  const { context, range } = result;
  // A snippet is shown, never selected, so a turath book's honorific
  // ligatures are written out in it directly.
  if (!range) return expandHonorifics(context.slice(0, 160)) + (context.length > 160 ? '…' : '');

  const [start, end] = range;
  const from = Math.max(0, start - 70);
  const to = Math.min(context.length, end + 70);

  return (
    <>
      {from > 0 && '…'}
      {expandHonorifics(context.slice(from, start))}
      <mark className="rounded-sm bg-find/70 text-ink">{expandHonorifics(context.slice(start, end))}</mark>
      {expandHonorifics(context.slice(end, to))}
      {to < context.length && '…'}
    </>
  );
}
