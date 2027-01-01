import { useEffect, useState } from 'react';
import { useApp } from '../../app/AppContext';
import type { ProvenAttribute } from '../../qul/attributes';
import { loadQuranEnglish, loadQuranIndex, type QuranEnglish, type QuranIndex } from '../../quran/quranIndex';
import { attributesOfHadith } from '../../qul/hadithAttributes';
import { AttributesTab } from './AttributesTab';

// Under a ḥadīth in its sheet: the attributes its words prove, folded with
// their names on the fold, since the ḥadīth sheet has no tabs
// (docs/plans/attributes.md, PR 4). Absent when there are none.
//
// Read on its own, not with the sheet's look-up: that one waits for the
// network, and this needs none. A shared view lists no attributes file, so
// nothing shows there.

export function HadithAttributes({ text }: { text: string }) {
  const { storage } = useApp();
  const [found, setFound] = useState<{ attributes: ProvenAttribute[]; quran: QuranIndex; english: QuranEnglish } | null>(null);

  useEffect(() => {
    let live = true;
    setFound(null);
    void (async () => {
      const attributes = await attributesOfHadith(storage, await storage.listQulResources(), text);
      if (attributes.length === 0) return;
      const [quran, english] = await Promise.all([loadQuranIndex(), loadQuranEnglish()]);
      if (live) setFound({ attributes, quran, english });
    })().catch((cause: unknown) => console.warn('The attributes of a ḥadīth could not be read', cause));
    return () => {
      live = false;
    };
  }, [storage, text]);

  if (!found) return null;
  return (
    <details data-hadith-attributes className="mt-3 rounded-md border border-rule">
      <summary className="flex min-h-11 cursor-pointer items-center px-3 text-[13px] font-medium">
        Attributes: {found.attributes.map(({ card }) => card.name).join(' · ')}
      </summary>
      <div className="border-t border-rule px-3 pt-3 pb-3">
        <AttributesTab {...found} />
      </div>
    </details>
  );
}
