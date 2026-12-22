import { Fragment, type ReactNode } from 'react';
import { honorificPieces } from '../../lib/arabic';

/**
 * A run of text with each honorific ligature (﵀ ﷺ …) shown as its words. A
 * book imported from turath.io writes them on most pages; a Shamela book
 * writes most honorifics out, but not all (﷿ and ﷾ in the crawled Usd
 * al-Ghāba and Fatḥ al-Bārī, FOUND_ISSUES 224). The ligature itself stays in
 * the page, drawn at no size, so the text content is still Block.text
 * exactly; the words are CSS generated content (`.honorific` in index.css).
 * Text with none renders exactly as before.
 *
 * The reader's blocks draw through it, and so, since reference-works step 5,
 * do the biography sheet and the sharḥ card, which printed the signs raw in
 * the system font (FOUND_ISSUES 223). Their text is not offset-mapped, so
 * `expandHonorifics` would have done there; this is used so that they look
 * like the reader. Its cost comes with it: the drawn words cannot be
 * highlighted or hit-tested (FOUND_ISSUES 190).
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
