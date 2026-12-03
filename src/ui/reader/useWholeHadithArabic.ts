import { useEffect, useState } from 'react';
import { useApp } from '../../app/AppContext';
import type { TranslatedSegment } from '../../types';
import { wholeHadithArabic } from '../../retrieval/wholeHadithArabic';

/**
 * The whole ḥadīth's Arabic for an open "Show the full ḥadīth" (FOUND_ISSUES
 * 128, the owner's answer 1c of 2026-12-03): read from the imported
 * collection (`wholeHadithArabic`) the first time the toggle opens, kept in
 * memory while the card is drawn, never stored. Null while it is being read,
 * when the toggle is closed, and when there is none on this device: the
 * toggle then shows the English alone, as before, with nothing to say why.
 *
 * `segment` is null while the toggle is closed, so nothing is read for a card
 * nobody opens. A failed read is treated as "none": the toggle's English is
 * already there, and the Arabic is an addition to it.
 */
export function useWholeHadithArabic(
  segment: Pick<TranslatedSegment, 'arabic' | 'wholeHadith' | 'reference' | 'partOf'> | null,
): string | null {
  const { storage } = useApp();
  const key = segment?.wholeHadith
    ? [segment.arabic, segment.wholeHadith.english, segment.reference ?? '', segment.partOf ?? ''].join('\u0000')
    : null;
  const [read, setRead] = useState<{ key: string; arabic: string | null } | null>(null);

  useEffect(() => {
    if (key === null || segment === null || read?.key === key) return;
    let live = true;
    wholeHadithArabic(storage, segment)
      .catch(() => null)
      .then((arabic) => {
        if (live) setRead({ key, arabic });
      });
    return () => {
      live = false;
    };
    // `segment` is a new object on every render; `key` names what is read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, storage]);

  return key !== null && read?.key === key ? read.arabic : null;
}
