import type { Block, Book, InlineSpan, Page } from '../types';
import type { ParsedTocNode } from '../shamela/parseBook';
import type { ParsedBlock } from '../shamela/parsePage';
import { looksLikeCitation, parseCitation } from '../shamela/quranRefs';
import { diacriticDensity } from '../shamela/parsePage';
import { detectBlockType } from '../shamela/structure';
import { blockSearchText, expandHonorifics } from '../lib/arabic';
import { sha256 } from '../lib/hash';
import { splitFootnotes } from '../retrieval/library/turath';
import { blockIdFor, TocIndex } from './importer';

// A whole book from turath.io's book file, instead of a page-by-page crawl of
// shamela.ws.
//
// turath.io serves each book as one JSON file (files.turath.io/books-v3/<id>
// .json, 6.8 MB for the six volumes of 9260, brotli on the wire), with the
// same book ids and the same page ids as Shamela — all 3,784 pages of 9260
// agree (local-data/results/sources.md). It is open to any origin, so the app
// fetches it directly, with no Worker: one request instead of ~3,800.
//
// What this file does is turn that JSON into our own rows: pages, blocks and
// the table of contents. Pure — no network, no storage — so `npm run verify`
// runs it over the recorded 9260 file (check V, "turath converter"), and the
// owner's comparison with the crawled 9260 is in
// local-data/results/turath-import.md.
//
// Three decisions, the owner's (2026-12-02):
//
// - Block.text is turath's text exactly: its honorific ligatures (﵀ ﷺ …),
//   its «» where Shamela prints ((…)), its tanwīn order. Only the markup is
//   taken off (every tag, and the six HTML entities it was seen to use).
//   The ligatures are written out only where text is shown
//   (ui/reader/BlockText.tsx) and in the search index (`blockSearchText`
//   in lib/arabic.ts). So a book imported from
//   turath has different selection text, and different translation cache
//   keys, from the same book crawled from Shamela — which is why the fast
//   import is offered only for a book not already in the library.
// - Footnotes are kept, as `footnote` blocks after the page's text. The
//   Shamela crawl keeps whatever notes a page's text container holds as
//   ordinary paragraphs (measured on 11244), so only turath marks them.
// - The book records where its text came from (`Book.source`).

/** Where a book's file is. Fetched directly: files.turath.io sends `Access-Control-Allow-Origin: *`. */
export function turathBookFileUrl(shamelaId: number): string {
  return `https://files.turath.io/books-v3/${shamelaId}.json`;
}

/**
 * The file's own keys are single Arabic diacritics, U+064B to U+065F in
 * order, standing for these names. The list is in turath's app bundle, and
 * the spike checked every value against the API's `/book` (sources.md).
 */
const KEY_NAMES = [
  'meta', 'id', 'name', 'type', 'printed', 'pdf_links', 'info', 'info_long', 'version', 'author_id',
  'cat_id', 'date_built', 'author_page_start', 'indexes', 'volumes', 'headings', 'print_pg_to_pg',
  'volume_bounds', 'page_map', 'page_headings', 'non_author',
] as const;

function decodeKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
    const code = key.length === 1 ? key.charCodeAt(0) - 0x064b : -1;
    const name = code >= 0 && code < KEY_NAMES.length ? KEY_NAMES[code] : key;
    out[name] = name === 'meta' || name === 'indexes' ? decodeKeys(inner) : inner;
  }
  return out;
}

export interface TurathHeading {
  title: string;
  level: number;
  page: number;
}

export interface TurathPage {
  text: string;
  vol: string;
  page: number | null;
}

export interface TurathBookFile {
  id: number;
  name: string;
  /** Shamela's own «الكتاب: / المؤلف: / الناشر:» card. */
  info: string;
  headings: TurathHeading[];
  pages: TurathPage[];
}

/** The book file, its keys decoded; null when it is not a turath book file at all. */
export function decodeTurathBook(raw: unknown): TurathBookFile | null {
  const decoded = decodeKeys(raw) as Record<string, unknown>;
  if (!decoded || typeof decoded !== 'object') return null;
  const meta = decoded.meta as Record<string, unknown> | undefined;
  const indexes = decoded.indexes as Record<string, unknown> | undefined;
  const pages = decoded.pages;
  if (!meta || !Array.isArray(pages) || pages.length === 0) return null;
  const id = Number(meta.id);
  if (!Number.isInteger(id)) return null;
  const headings = Array.isArray(indexes?.headings) ? (indexes!.headings as unknown[]) : [];
  return {
    id,
    name: typeof meta.name === 'string' ? meta.name : '',
    info: typeof meta.info === 'string' ? meta.info : '',
    headings: headings.flatMap((h) => {
      const heading = h as Record<string, unknown>;
      const page = Number(heading.page);
      const level = Number(heading.level);
      return typeof heading.title === 'string' && Number.isInteger(page) && page >= 1
        ? [{ title: heading.title, level: Number.isInteger(level) && level >= 1 ? level : 1, page }]
        : [];
    }),
    pages: pages.map((p) => {
      const page = (p ?? {}) as Record<string, unknown>;
      const printed = Number(page.page);
      return {
        text: typeof page.text === 'string' ? page.text : '',
        vol: page.vol === undefined || page.vol === null ? '' : String(page.vol),
        page: Number.isInteger(printed) && printed > 0 ? printed : null,
      };
    }),
  };
}

/**
 * The table of contents from turath's headings, in the shape the Shamela
 * landing page parses into (`ParsedTocNode`), so `createBookFromPreview`
 * stores it the same way. A heading's parent is the nearest one before it at
 * a shallower level. Titles have their honorific ligatures written out: a
 * contents entry is only ever shown and searched, never selected or anchored.
 */
export function turathToc(file: TurathBookFile): ParsedTocNode[] {
  const nodes: ParsedTocNode[] = [];
  const open: { level: number; key: string }[] = [];
  file.headings.forEach((heading, order) => {
    while (open.length > 0 && open[open.length - 1].level >= heading.level) open.pop();
    const key = `t${order}`;
    nodes.push({
      key,
      parentKey: open.length > 0 ? open[open.length - 1].key : null,
      title: expandHonorifics(stripMarkup(heading.title)).trim(),
      pageIndex: Math.min(heading.page, file.pages.length),
      order,
      depth: open.length,
    });
    open.push({ level: heading.level, key });
  });
  return nodes;
}

/** First page of each volume, where the volume is a number; [] for a book of one. */
export function turathVolumeStarts(file: TurathBookFile): number[] {
  const starts: number[] = [];
  let last: string | null = null;
  file.pages.forEach((page, index) => {
    if (/^\d+$/.test(page.vol) && page.vol !== last) {
      starts.push(index + 1);
      last = page.vol;
    }
  });
  return starts.length > 1 ? starts : [];
}

const ENTITIES: Record<string, string> = { '&quot;': '"', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&#39;': "'", '&nbsp;': ' ' };

function decodeEntities(text: string): string {
  return text.replace(/&(?:quot|amp|lt|gt|#39|nbsp);/g, (entity) => ENTITIES[entity]);
}

function stripMarkup(text: string): string {
  return decodeEntities(text.replace(/<[^>]*>/g, ''));
}

const TITLE_OPEN = /<span\b[^>]*data-type="title"[^>]*>/y;

/**
 * One line of turath's page text as a paragraph: the markup taken off, the
 * text otherwise exactly as given, and the inline runs our reader styles —
 * Qurʾān in ﴿﴾ with the citation after it, quoted speech in «», and a title
 * <span> that covers only part of the line as emphasis.
 */
export function turathParagraph(line: string): ParsedBlock {
  let text = '';
  const spans: InlineSpan[] = [];
  let titleStart: number | null = null;
  const titles: [number, number][] = [];
  for (let i = 0; i < line.length; ) {
    TITLE_OPEN.lastIndex = i;
    const open = TITLE_OPEN.exec(line);
    if (open) {
      titleStart = text.length;
      i += open[0].length;
      continue;
    }
    if (line.startsWith('</span>', i)) {
      if (titleStart !== null) titles.push([titleStart, text.length]);
      titleStart = null;
      i += 7;
      continue;
    }
    if (line[i] === '<') {
      const close = line.indexOf('>', i);
      if (close > i) {
        i = close + 1;
        continue;
      }
    }
    if (line[i] === '&') {
      const match = /^&(?:quot|amp|lt|gt|#39|nbsp);/.exec(line.slice(i, i + 6));
      if (match) {
        text += ENTITIES[match[0]];
        i += match[0].length;
        continue;
      }
    }
    text += line[i];
    i++;
  }

  // Leading and trailing space off, the offsets moved with it.
  const lead = text.length - text.trimStart().length;
  const trimmed = text.trim();
  const shift = (offset: number) => Math.max(0, Math.min(trimmed.length, offset - lead));
  const titleRuns = titles.map(([start, end]) => [shift(start), shift(end)] as const).filter(([start, end]) => end > start);

  const wholeBlockIsHeading =
    trimmed.length > 0 && titleRuns.some(([start, end]) => start === 0 && end === trimmed.length);
  if (!wholeBlockIsHeading) {
    for (const [start, end] of titleRuns) spans.push({ start, end, kind: 'emphasis' });
  }
  spans.push(...scriptureSpans(trimmed));
  spans.sort((a, b) => a.start - b.start || a.end - b.end);
  return { text: trimmed, spans, anchor: null, wholeBlockIsHeading };
}

/**
 * The inline runs the Shamela parser finds in its styled spans
 * (shamela/parsePage.ts `classifySpans`), found here in the characters,
 * since turath's text has no styling:
 *
 *   - a citation «(البقرة: ٥)» or «[البقرة: ٥]»       → quran_ref
 *   - ﴿…﴾ (either way round: turath writes both)      → quran
 *   - (…) followed by a citation, or densely vocalised → quran, given the
 *                                                        citation's reference
 *   - ((…)), and the «…» turath prints instead          → quote (outermost
 *                                                        only: turath nests «»)
 *
 * 9260 measured: turath prints most verses the way Shamela does, in single
 * parentheses with the sūra after them; ﴿﴾ holds the short unvowelled
 * quotations of a verse inside the commentary.
 */
function scriptureSpans(text: string): InlineSpan[] {
  const spans: InlineSpan[] = [];
  const citationAt = (from: number): { start: number; end: number; reference?: string } | null => {
    const after = /^[\s\-–—ـ]{0,4}([[(][^\])]{2,40}[\])])/u.exec(text.slice(from));
    if (!after || !looksLikeCitation(after[1])) return null;
    const start = from + after[0].length - after[1].length;
    return { start, end: start + after[1].length, reference: parseCitation(after[1])?.reference };
  };
  const pushCitation = (citation: { start: number; end: number; reference?: string }) =>
    spans.push({ start: citation.start, end: citation.end, kind: 'quran_ref', ...(citation.reference ? { reference: citation.reference } : {}) });

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(' && text[i + 1] === '(') {
      const end = text.indexOf('))', i + 2);
      if (end < 0) continue;
      spans.push({ start: i, end: end + 2, kind: 'quote' });
      i = end + 1;
      continue;
    }
    if (ch === '(' || ch === '[') {
      const own = citationAt(i);
      if (own && own.start === i) {
        pushCitation(own);
        i = own.end - 1;
        continue;
      }
    }
    if (ch === '﴿' || ch === '﴾' || ch === '(') {
      const closer = ch === '﴿' ? '﴾' : ch === '﴾' ? '﴿' : ')';
      const end = text.indexOf(closer, i + 1);
      if (end < 0) continue;
      const citation = citationAt(end + 1);
      const ornate = ch !== '(';
      if (!ornate && !citation && diacriticDensity(text.slice(i, end + 1)) <= 0.12) continue;
      spans.push({ start: i, end: end + 1, kind: 'quran', ...(citation?.reference ? { reference: citation.reference } : {}) });
      if (citation) {
        pushCitation(citation);
        i = citation.end - 1;
      } else {
        i = end;
      }
    }
  }
  let depth = 0;
  let quoteStart = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '«') {
      if (depth === 0) quoteStart = i;
      depth++;
    } else if (text[i] === '»' && depth > 0) {
      depth--;
      if (depth === 0) spans.push({ start: quoteStart, end: i + 1, kind: 'quote' });
    }
  }
  return spans;
}

/** A page's lines, markup kept for `turathParagraph`; empty lines and the «* * *» dividers' blanks dropped. */
function lines(text: string): string[] {
  return text.split(/\n+/).map((line) => line.trim()).filter((line) => stripMarkup(line).trim() !== '');
}

/**
 * One turath page as our page row and blocks: the text's paragraphs, then
 * each footnote line (the notes after the «_________» rule) as a `footnote`
 * block. Block ids, order and the contents node are formed exactly as the
 * Shamela import forms them.
 */
export function turathPage(
  book: Pick<Book, 'id' | 'structureProfile'>,
  pageIndex: number,
  source: TurathPage,
  tocIndex: TocIndex,
): { page: Page; blocks: Block[] } {
  const page: Page = {
    id: `${book.id}:p${pageIndex}`,
    bookId: book.id,
    pageIndex,
    volume: /^\d+$/.test(source.vol) ? Number(source.vol) : null,
    printPage: source.page,
    // turath's own page text, markup and all, so a later converter can be
    // re-run over it the way reparsePage re-runs Shamela's.
    rawHtml: source.text,
    fetchedAt: Date.now(),
  };
  const { body, footnotes } = splitFootnotes(source.text);
  const paragraphs = lines(body).map((line) => ({ parsed: turathParagraph(line), footnote: false }));
  const notes = lines(footnotes).map((line) => ({ parsed: turathParagraph(line), footnote: true }));
  const tocNodeId = tocIndex.resolve(pageIndex);

  const blocks = [...paragraphs, ...notes]
    .filter(({ parsed }) => parsed.text !== '')
    .map(({ parsed, footnote }, offset): Block => {
      const detection = footnote
        ? { type: 'footnote' as const, hadithNumber: null }
        : detectBlockType({
            text: parsed.text,
            spans: parsed.spans,
            wholeBlockIsHeading: parsed.wholeBlockIsHeading,
            profile: book.structureProfile,
          });
      return {
        id: blockIdFor(book.id, pageIndex, offset),
        bookId: book.id,
        pageId: page.id,
        order: pageIndex * 1000 + offset,
        type: detection.type,
        text: parsed.text,
        normalized: blockSearchText(parsed.text),
        contentHash: sha256(parsed.text),
        hadithNumber: detection.hadithNumber,
        tocNodeId,
        spans: parsed.spans,
        anchor: null,
      };
    });
  return { page, blocks };
}
