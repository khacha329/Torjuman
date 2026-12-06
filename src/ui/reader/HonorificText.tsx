import { Fragment, type ReactNode } from 'react';
import { honorificPieces } from '../../lib/arabic';

/**
 * A run of text with each honorific ligature (﵀ ﷺ …, in a book imported from
 * turath.io) shown as its words. The ligature itself stays in the page, drawn
 * at no size, so the text content is still Block.text exactly; the words are
 * CSS generated content (`.honorific` in index.css). A Shamela book has none,
 * and renders exactly as before.
 */
export function withHonorifics(text: string, around: { before?: string; after?: string }): ReactNode {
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
