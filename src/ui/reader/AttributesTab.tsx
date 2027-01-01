import { useState, type ReactNode } from 'react';
import { useApp } from '../../app/AppContext';
import { BidiText } from '../../components/BidiText';
import { groupsInOrder, type ProvenAttribute } from '../../qul/attributes';
import { provingPieces } from '../../qul/hadithAttributes';
import { labelForAyah, renderAyah } from '../../qul/service';
import type { QuranEnglish, QuranIndex } from '../../quran/quranIndex';
import type { AttributeCard, AttributeQuote, AttributeVerse, HadithProof } from '../../types';
import { ArabicVerse, RelatedAyahView } from './QuranTabs';

// The verse sheet's Attributes tab, and the same under a ḥadīth in its sheet:
// which of Allah's attributes the words prove, and what was said of each
// (docs/plans/attributes.md).
//
// Everything here is the imported file's, in its author's words and order; the
// verses are the bundled muṣḥaf's. The Salaf and Ahl al-Ḥadīth stand open. The
// other schools, each under its own name, are folded, as the owner decided.

export function AttributesTab({
  attributes,
  quran,
  english,
}: {
  attributes: ProvenAttribute[];
  quran: QuranIndex;
  english: QuranEnglish;
}) {
  const [chosen, setChosen] = useState(attributes[0].card.key);
  const shown = attributes.find(({ card }) => card.key === chosen) ?? attributes[0];

  return (
    <div data-attributes>
      {attributes.length > 1 && (
        <div role="group" aria-label={`Attributes in this ${shown.hadith ? 'ḥadīth' : 'verse'}`} className="mb-3 flex flex-wrap gap-2">
          {attributes.map(({ card }) => (
            <button
              key={card.key}
              aria-pressed={card === shown.card}
              onClick={() => setChosen(card.key)}
              className={`min-h-11 rounded-full border px-4 text-[13px] ${
                card === shown.card ? 'border-accent bg-accent/10 font-medium' : 'border-rule text-muted'
              }`}
            >
              {card.name}
            </button>
          ))}
        </div>
      )}
      {/* Keyed, so that what was unfolded under one is folded under the next. */}
      <Attribute key={shown.card.key} shown={shown} quran={quran} english={english} />
    </div>
  );
}

function Attribute({ shown, quran, english }: { shown: ProvenAttribute; quran: QuranIndex; english: QuranEnglish }) {
  const { card, credit, verses, hadith = [] } = shown;
  const { first, others } = groupsInOrder(card);
  const here = new Set(verses.map(({ ayahKey }) => ayahKey));
  const isHere = (verse: AttributeVerse) => verse.words.some(({ ayah }) => here.has(ayah));
  const more = card.verses.filter((verse) => !isHere(verse));
  const tafsir = card.tafsir.filter(({ explains }) => hadith.some(({ ref }) => ref === explains) || card.verses.some((verse) => verse.ref === explains && isHere(verse)));

  return (
    <article>
      <h3 className="flex flex-wrap items-baseline gap-x-3 text-[16px] font-semibold">
        {card.name}
        <span dir="rtl" lang="ar" className="arabic text-[18px] font-normal">
          {card.arabic}
        </span>
      </h3>
      <p dir="ltr" className="ltr-isolate mt-1 mb-4 text-[14px] leading-relaxed">
        <BidiText>{card.meaning}</BidiText>
      </p>

      {verses.map(({ ayahKey, words }) => {
        const [surah, ayah] = ayahKey.split(':').map(Number);
        return (
          <div key={ayahKey} className="mb-3">
            <p className="mb-3 text-[10px] font-medium tracking-wide text-muted uppercase">{labelForAyah(ayahKey)}</p>
            <ArabicVerse text={quran.textOf(surah, ayah) ?? ''} marks={words} />
          </div>
        );
      })}

      {hadith.map((proof) => (
        <Proof key={proof.ref} proof={proof} />
      ))}

      {first.map((group) => (
        <Quotes key={group.school} name={group.name} quotes={group.quotes} />
      ))}
      {card.sharedQuotes && <Notice>{card.sharedQuotes}</Notice>}

      {tafsir.length > 0 && (
        <Folded title={`${shown.hadith ? 'On this ḥadīth' : 'Tafsīr of this verse'} (${tafsir.length})`}>
          <Quotes quotes={tafsir} />
        </Folded>
      )}
      <Folded title="Other readings">
        <OtherReadings card={card} others={others} author={credit.name} />
      </Folded>
      {more.length > 0 && (
        <Folded title={`More proofs (${more.length})`}>
          <MoreProofs verses={more} quran={quran} english={english} />
        </Folded>
      )}

      <p className="mt-4 text-[11px] text-muted">
        <a href={credit.url} target="_blank" rel="noreferrer" className="underline">
          {credit.name}, {credit.site}
        </a>
      </p>
    </article>
  );
}

/** The card's own wording of the ḥadīth, which can differ from the book's, with where it is cited from. */
function Proof({ proof }: { proof: HadithProof }) {
  const { settings } = useApp();
  return (
    <div className="mb-3">
      <p
        dir="rtl"
        lang="ar"
        className="arabic text-[18px]"
        style={{ fontFamily: `'${settings.fontFamily}', 'Amiri', serif`, ['--reader-line-height' as string]: '1.9' }}
      >
        {provingPieces(proof.arabic).map((piece, index) =>
          index % 2 === 1 ? (
            <mark key={index} className="rounded bg-accent/15 text-ink">
              {piece}
            </mark>
          ) : (
            piece
          ),
        )}
      </p>
      <p dir="ltr" className="ltr-isolate mt-1 text-[11px] text-muted">
        {proof.ref}, in the card’s wording
        {/^https?:\/\//.test(proof.url) && (
          <a href={proof.url} target="_blank" rel="noreferrer" className="ml-1 inline-flex min-h-11 items-center px-2 text-[12px] text-accent underline">
            source
          </a>
        )}
      </p>
    </div>
  );
}

function Notice({ children }: { children: string }) {
  return (
    <p dir="ltr" className="ltr-isolate mt-2 text-[11px] text-muted">
      <BidiText>{children}</BidiText>
    </p>
  );
}

function Folded({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="mt-3 rounded-md border border-rule">
      <summary className="flex min-h-11 cursor-pointer items-center px-3 text-[13px] font-medium">{title}</summary>
      <div className="border-t border-rule px-3 pt-2 pb-3">{children}</div>
    </details>
  );
}

function OtherReadings({ card, others, author }: { card: AttributeCard; others: AttributeCard['groups']; author: string }) {
  return (
    <>
      {/* His sentence about them, not theirs, so it says whose it is. */}
      <p className="mb-1 text-[11px] font-medium text-muted">{author}’s summary</p>
      <p dir="ltr" className="ltr-isolate text-[13px] leading-relaxed">
        <BidiText>{card.otherReadings}</BidiText>
      </p>
      {others.map((group) => (
        <Quotes key={group.school} name={group.name} quotes={group.quotes} />
      ))}
      {card.reply && (
        <div className="mt-3 rounded-md bg-rule/30 p-3">
          <p className="mb-1 text-[11px] font-medium text-muted">{author}’s answer</p>
          <p dir="ltr" className="ltr-isolate text-[13px] leading-relaxed">
            <BidiText>{card.reply}</BidiText>
          </p>
        </div>
      )}
    </>
  );
}

function Quotes({ name, quotes }: { name?: string; quotes: AttributeQuote[] }) {
  const { settings } = useApp();
  return (
    <section className="mt-3">
      {name && <h4 className="text-[11px] font-medium tracking-wide text-muted uppercase">{name}</h4>}
      {quotes.map((quote, index) => (
        <blockquote key={index} className="mt-2 border-l-2 border-rule pl-3">
          {/* In the reader's font, as ArabicVerse is and for its reason: a quote can hold a verse's own signs. */}
          <p
            dir="rtl"
            lang="ar"
            className="arabic text-[18px]"
            style={{ fontFamily: `'${settings.fontFamily}', 'Amiri', serif`, ['--reader-line-height' as string]: '1.9' }}
          >
            {quote.arabic}
          </p>
          <p dir="ltr" className="ltr-isolate mt-1 text-[13px] leading-relaxed">
            <BidiText>{quote.english}</BidiText>
          </p>
          <Source quote={quote} />
          {quote.note && <Notice>{quote.note}</Notice>}
        </blockquote>
      ))}
    </section>
  );
}

function Source({ quote }: { quote: AttributeQuote }) {
  // Only web links: the file is imported, and an address of another kind could run as script.
  const links = (quote.url ?? '').split(' ; ').filter((link) => /^https?:\/\//.test(link));
  return (
    <p dir="ltr" className="ltr-isolate mt-1 text-[11px] text-muted">
      <span className="font-medium text-ink">{quote.who}</span>
      {quote.died && ` (d. ${quote.died})`}, <BidiText>{quote.work}</BidiText>
      {quote.place && `, ${quote.place}`}
      {links.map((link, index) => (
        <a key={link} href={link} target="_blank" rel="noreferrer" className="ml-1 inline-flex min-h-9 items-center px-2 text-[12px] text-accent underline">
          {links.length > 1 ? `source ${index + 1}` : 'source'}
        </a>
      ))}
    </p>
  );
}

/** "الملك 16–17": the sūrah's name, and the āyāt as the source cites them. */
function verseLabel(ref: string, words: AttributeVerse['words']): string {
  const range = /^\d+:\d+[-–](\d+)$/.exec(ref);
  const start = ref.split(/[-–]/)[0];
  return words.length === 0 ? ref : `${labelForAyah(start)}${range ? `–${range[1]}` : ''}`;
}

/** The attribute's other verses, by reference; each opens in place. */
function MoreProofs({ verses, quran, english }: { verses: AttributeVerse[]; quran: QuranIndex; english: QuranEnglish }) {
  const [open, setOpen] = useState<string | null>(null);
  const opened = verses.find(({ ref }) => ref === open);
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {verses.map(({ ref, words }) => (
          <button
            key={ref}
            aria-expanded={ref === open}
            onClick={() => setOpen(ref === open ? null : ref)}
            className={`min-h-11 rounded-md border px-3 text-[12px] ${ref === open ? 'border-accent bg-accent/10' : 'border-rule'}`}
          >
            {verseLabel(ref, words)}
          </button>
        ))}
      </div>
      {opened && (
        <div className="mt-3 space-y-3">
          {opened.words.map(({ ayah, words }) => (
            <RelatedAyahView key={ayah} ayah={renderAyah(ayah, quran, english)} marks={words} />
          ))}
        </div>
      )}
    </>
  );
}
