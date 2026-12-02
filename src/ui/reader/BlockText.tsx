import { Fragment, type ReactNode } from 'react';
import type { Block, EntityRange, MarkRange } from '../../types';
import { classesFor, flattenAnnotations } from './annotations';
import { honorificPieces } from '../../lib/arabic';

// Renders a block's display text with every annotation layer applied.
//
// CRITICAL: the rendered text content must equal Block.text exactly, character
// for character. Selection offsets are resolved by walking the DOM text nodes
// and counting characters (see selection.ts), so injecting a separator, a
// marker, or even a stray space would silently shift every anchor in the block
// and mis-anchor the user's cards and marks.
//
// Layers overlap arbitrarily, so they are flattened into non-overlapping
// segments rather than nested — see annotations.ts for why nesting cannot work
// here. One element per segment, carrying the union of the styles over it.

export function BlockText({
  block,
  entities = [],
  marks = [],
  highlight,
}: {
  block: Block;
  /** This block's share of each resolved entity. */
  entities?: EntityRange[];
  /** This block's share of each reading mark. */
  marks?: MarkRange[];
  /** Display-text offsets of a search match to mark, if any. */
  highlight?: [start: number, end: number];
}) {
  const segments = flattenAnnotations(block.text.length, {
    spans: block.spans,
    entities,
    marks,
    highlight,
  });

  const parts: ReactNode[] = [];

  for (const segment of segments) {
    const slice = block.text.slice(segment.start, segment.end);
    const classes = classesFor(segment);

    // The neighbours outside the segment space a ligature at its edge.
    const around = { before: block.text[segment.start - 1], after: block.text[segment.end] };
    let content: ReactNode = withHonorifics(slice, around);
    if (segment.highlighted) {
      content = <mark className="rounded-sm bg-amber-200/70 text-ink">{withHonorifics(slice, around)}</mark>;
    }

    if (classes === '' && !segment.entity) {
      parts.push(<Fragment key={segment.start}>{content}</Fragment>);
      continue;
    }

    parts.push(
      <span
        key={segment.start}
        className={classes}
        // Plain spans, deliberately — not buttons. A button would swallow the
        // pointer events a long-press drag needs, and free selection over and
        // across entities and marks has to keep working. Taps are handled at
        // the block level, and only when the selection came back collapsed.
        {...(segment.entity
          ? {
              'data-entity-id': segment.entity.id,
              role: 'button',
              tabIndex: 0,
              'aria-label':
                segment.entity.type === 'quran'
                  ? `Qurʾān ${segment.entity.label ?? segment.entity.reference}`
                  : segment.entity.type === 'narrator'
                    ? `Narrator ${segment.entity.label ?? segment.entity.reference}`
                    : segment.entity.type === 'person'
                      ? `Look up ${segment.entity.label ?? segment.entity.reference}`
                      : `Ḥadīth ${segment.entity.reference}`,
            }
          : {})}
      >
        {content}
      </span>,
    );
  }

  return <>{parts}</>;
}

/**
 * A run of text with each honorific ligature (﵀ ﷺ …, in a book imported from
 * turath.io) shown as its words. The ligature itself stays in the page, drawn
 * at no size, so the text content is still Block.text exactly; the words are
 * CSS generated content (`.honorific` in index.css). A Shamela book has none,
 * and renders exactly as before.
 */
function withHonorifics(text: string, around: { before?: string; after?: string }): ReactNode {
  const pieces = honorificPieces(text, around);
  if (pieces.length === 1 && pieces[0].words === undefined) return text;
  return pieces.map((piece, index) =>
    piece.words === undefined ? (
      <Fragment key={index}>{piece.text}</Fragment>
    ) : (
      <span key={index} className="honorific" data-words={piece.words}>
        <span className="honorific-sign">{piece.text}</span>
      </span>
    ),
  );
}
