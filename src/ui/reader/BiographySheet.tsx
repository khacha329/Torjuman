import { useEffect, useState } from 'react';
import { useApp } from '../../app/AppContext';
import { useReadOnly } from '../../app/readOnly';
import { navigate } from '../../app/router';
import { entryBlocks, lookupName, type EntryReading, type NameLookup } from '../../biography/service';
import type { BiographyHit } from '../../biography/lookup';
import { lookupNarrator, type NarratorCandidate } from '../../biography/narratorService';
import { NarratorCard } from './NarratorCard';
import { ScholarView } from './ScholarView';
import type { NamedScholars } from './useScholars';
import { AnchoredPanel } from './AnchoredPanel';
import { withHonorifics } from './HonorificText';
import { Spinner } from '../kit';

// The sheet that opens when a selected name is looked up.
//
// ---------------------------------------------------------------------------
// Retrieval, and nothing else
//
// Every word of Arabic below comes verbatim out of a book the user imported,
// but for the scholar's card, which is the private file's (ScholarView.tsx).
// Nothing is summarised, nothing is generated, and no model is called at any
// point — not for the lookup, not for the ranking, not for the display. The
// ranking is a table lookup on how specific the matched alias was.
//
// Ambiguity is the normal case and is never resolved for the reader. Many
// scholars share a name; «عمر» is dozens of people. So every match is shown,
// grouped by the work it came from and labelled with its ج/ص, and the reader
// decides which is meant. Presenting one confident answer that happens to be
// the wrong Muḥammad is worse than presenting four and asking.
// ---------------------------------------------------------------------------

const MATCH_LABELS: Record<string, string> = {
  full: 'full name',
  'ism-nasab': 'name and father',
  kunya: 'kunya',
  nisba: 'nisba',
  ism: 'first name only',
};

export function BiographySheet({
  selection,
  scholars,
  anchor,
  onClose,
}: {
  selection: string;
  /** Who the selected name is, where the scholars file is imported and knows. */
  scholars: NamedScholars | null;
  anchor: HTMLElement;
  onClose: () => void;
}) {
  const { storage, settings } = useApp();
  const readOnly = useReadOnly();
  /**
   * The reader's own Arabic font, the one the blocks, the dictionary sheet and
   * the Qurʾān sheet use (Amiri behind it). The `arabic` class sets no family,
   * so without this an entry was drawn in the device's system font, unlike the
   * page it was looked up from (FOUND_ISSUES 223).
   */
  const readerFont = { fontFamily: `'${settings.fontFamily}', 'Amiri', serif` };
  const [result, setResult] = useState<NameLookup | null>(null);
  const [chosen, setChosen] = useState<BiographyHit | null>(null);
  const [reading, setReading] = useState<EntryReading | null>(null);
  /**
   * Structured profiles, from Taqrīb and any installed Itqan shard.
   *
   * A separate lookup from the prose entry above, and deliberately not merged
   * with it: these are field-by-field records keyed by name, while the entries
   * above are continuous prose located in a book. They answer different
   * questions and are shown as different things.
   */
  const [profiles, setProfiles] = useState<NarratorCandidate[]>([]);
  const [profileIndex, setProfileIndex] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setResult(null);
    setChosen(null);
    setProfiles([]);
    setProfileIndex(0);
    void lookupNarrator(storage, selection).then((found) => {
      if (!cancelled) setProfiles(found);
    });
    void lookupName(storage, selection).then((found) => {
      if (cancelled) return;
      setResult(found);
      // Pre-select only when there is exactly one candidate. With more than one
      // the reader picks, which is the whole point.
      setChosen(found.total === 1 ? found.groups[0].hits[0] : null);
    });
    return () => {
      cancelled = true;
    };
  }, [selection, storage]);

  useEffect(() => {
    if (!chosen) {
      setReading(null);
      return;
    }
    let cancelled = false;
    setReading(null);
    void entryBlocks(storage, chosen.entry).then((found) => {
      if (!cancelled) setReading(found);
    });
    return () => {
      cancelled = true;
    };
  }, [chosen, storage]);

  return (
    <AnchoredPanel
      anchor={anchor}
      onClose={onClose}
      preferSheet
      title={
        <>
          <span className="rounded-full bg-rule/60 px-2 py-0.5 text-[10px] font-medium">
            Biography
          </span>
          {/* Names and entries draw an honorific sign (﵁ ﷺ …) as its words,
              as the reader's blocks do (HonorificText.tsx): Amiri lacks 16
              of the signs the five reference works use, what Android's
              fonts draw has not been seen, and a turath-imported work writes
              them on most pages (FOUND_ISSUES 223). The sheet's text is not
              offset-mapped, so nothing here depends on the sign staying in
              the page; the shared renderer is chosen so the sheet looks like
              the reader. */}
          <span dir="rtl" lang="ar" className="arabic text-[13px] font-medium" style={readerFont}>
            {withHonorifics(chosen ? chosen.entry.name : selection, {})}
          </span>
          {chosen && reading?.printPage != null && (
            <span className="text-[10px] text-muted">
              ج{reading.volume ?? '?'} · ص{reading.printPage}
            </span>
          )}
        </>
      }
    >
      {/* First of all: it also covers the men after 700 AH, where Siyar ends. */}
      {scholars && <ScholarView key={selection} named={scholars} />}

      {!result && <Spinner label="Searching the imported works…" />}

      {/* The structured card first: it is the direct answer to "who is this",
          where the prose entry below is the reading. */}
      {profiles.length > 0 && (
        <div className="mb-4 rounded-md border border-rule p-3">
          {profiles.length > 1 && (
            <div dir="rtl" className="mb-2 flex flex-wrap gap-1">
              {profiles.map((candidate, index) => (
                <button
                  key={candidate.profile.key + index}
                  onClick={() => setProfileIndex(index)}
                  className={`arabic rounded px-2 py-0.5 text-[12px] transition ${
                    index === profileIndex ? 'bg-accent/15 text-ink' : 'text-muted hover:bg-rule/40'
                  }`}
                >
                  {candidate.profile.fullName.split(' ').slice(0, 4).join(' ')}
                </button>
              ))}
            </div>
          )}
          {profiles.length > 1 && (
            <p className="mb-2 text-[11px] text-muted">
              {profiles.length} people are recorded under this name. None is chosen
              for you.
            </p>
          )}
          <NarratorCard candidate={profiles[Math.min(profileIndex, profiles.length - 1)]} />
        </div>
      )}

      {result && result.total === 0 && profiles.length === 0 && (
        <div className="text-[12px] text-muted">
          <p>
            No entry for{' '}
            <span dir="rtl" lang="ar" className="arabic text-[14px] text-ink" style={readerFont}>
              {withHonorifics(selection, {})}
            </span>{' '}
            in the biographical works on this device.
          </p>
          {/* Nothing is guessed here. A nearest match would be a different
              person, which is worse than no answer. */}
          {!scholars && (
            <p className="mt-2">
              No nearest match is offered — a name that is close is a different
              person. Try a shorter form of the name
              {/* A visitor cannot usefully import a biographical work to improve
                  a chapter someone else prepared, so they are not sent to. The
                  substantive half — that nothing close is offered, and why —
                  stays, because it is about the lookup rather than the app. */}
              {readOnly ? (
                '.'
              ) : (
                <>
                  , or add another work in{' '}
                  <button
                    className="underline"
                    onClick={() => navigate({ name: 'settings', tab: 'library' })}
                  >
                    Settings → Library → Add from catalog
                  </button>
                  .
                </>
              )}
            </p>
          )}
        </div>
      )}

      {/* Works that were not searched at all, because they have no name
          index: refused (their contents are section headings, not people) or
          not built yet. Without this, "no entry" in Siyar read the same as
          Siyar not having him (FOUND_ISSUES 226). The reason is on the work's
          row in Settings; a visitor to a shared chapter is not sent there. */}
      {result && result.unindexed.length > 0 && !readOnly && (
        <p className="mt-3 mb-3 text-[11px] text-muted">
          Not searched, because {result.unindexed.length === 1 ? 'it has' : 'they have'} no
          name index:{' '}
          {result.unindexed.map((work, index) => (
            <span key={work.bookId}>
              {index > 0 && ' · '}
              <bdi dir="rtl" lang="ar" className="arabic text-[13px] text-ink">
                {work.title}
              </bdi>
            </span>
          ))}
          . The reason is in{' '}
          <button
            className="underline"
            onClick={() => navigate({ name: 'settings', tab: 'library' })}
          >
            Settings → Library → Reference works
          </button>
          .
        </p>
      )}

      {result && result.total > 0 && (
        <>
          {/* The selector. Grouped by work, because which book an entry is
              from is part of judging it — al-Iṣāba and Usd al-Ghāba cover
              Companions, Siyar covers scholars broadly. */}
          {result.total > 1 && (
            <div className="mb-3 max-h-52 overflow-y-auto rounded-md border border-rule">
              {result.groups.map((group) => (
                <div key={group.bookId}>
                  <p
                    dir="rtl"
                    lang="ar"
                    className="arabic sticky top-0 bg-parchment px-2.5 py-1 text-[11px] text-muted"
                  >
                    {group.bookTitle} · {group.hits.length}
                  </p>
                  <ul className="divide-y divide-rule/60">
                    {group.hits.map((hit) => (
                      <li key={hit.entry.id}>
                        <button
                          onClick={() => setChosen(hit)}
                          className={`flex w-full flex-wrap items-baseline gap-x-2 px-2.5 py-1.5 text-start transition ${
                            chosen?.entry.id === hit.entry.id
                              ? 'bg-accent/10'
                              : 'hover:bg-rule/30'
                          }`}
                        >
                          <span
                            dir="rtl"
                            lang="ar"
                            className="arabic flex-1 text-[14px]"
                            style={readerFont}
                          >
                            {withHonorifics(hit.entry.name, {})}
                          </span>
                          {/* The work's own entry number, not a page: the
                              contents give a sequential index, and printing
                              that as ص would be a number the book does not
                              have. The real ج/ص appears in the header once the
                              page has been read. */}
                          <span className="shrink-0 text-[10px] text-muted">
                            {hit.entry.entryNumber ? `#${hit.entry.entryNumber}` : ''}
                          </span>
                          {/* Why this row matched. A row that matched on the
                              first name alone is far weaker evidence than one
                              that matched the full name, and saying so is what
                              lets the reader discriminate. */}
                          <span className="shrink-0 text-[10px] text-muted">
                            {hit.exact ? 'exact' : MATCH_LABELS[hit.matchedAs] ?? hit.matchedAs}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}

          {result.total > 1 && !chosen && (
            <p className="text-[12px] text-muted">
              {result.total} people match{' '}
              <span dir="rtl" lang="ar" className="arabic text-[14px] text-ink" style={readerFont}>
                {withHonorifics(selection, {})}
              </span>
              . Choose one above — none is picked for you, because a name this
              short belongs to several.
            </p>
          )}

          {chosen && reading === null && <Spinner label="Reading the entry…" />}

          {chosen && reading !== null && reading.blocks.length === 0 && (
            <p className="text-[12px] text-muted">
              This entry is on page {chosen.entry.pageIndex} of{' '}
              <span dir="rtl" lang="ar" className="arabic">
                {result.groups.find((g) => g.bookId === chosen.entry.bookId)?.bookTitle}
              </span>
              , which has not been fetched yet. Finish importing that book and it
              will read offline.
            </p>
          )}

          {/* The entry could not be located inside the page, so what follows is
              the page — which in a work printing several entries to a page will
              include neighbouring lives. Better to say so than to let the reader
              assume the first paragraph is the right person. */}
          {chosen && reading?.anchored === false && reading.blocks.length > 0 && (
            <p className="mb-2 rounded-md border border-notice-edge bg-notice px-2 py-1.5 text-[11px] text-notice-ink">
              The heading for this entry was not found, so the whole page is shown.
              This work prints more than one life to a page, so some of what follows
              may belong to a neighbouring entry.
            </p>
          )}

          {chosen && reading !== null && reading.blocks.length > 0 && (
            <div
              dir="rtl"
              lang="ar"
              className="arabic space-y-2 text-[16px] leading-loose"
              style={{ ...readerFont, ['--reader-line-height' as string]: '2.0' }}
            >
              {reading.blocks.map((block) => (
                <p key={block.id}>{withHonorifics(block.text, {})}</p>
              ))}
            </div>
          )}

          {chosen && reading?.missingPages.length ? (
            <p className="mt-2 text-[11px] text-muted">
              This entry continues onto {reading.missingPages.length} page
              {reading.missingPages.length === 1 ? '' : 's'} not yet fetched. Resume
              the import from the Library to read the rest.
            </p>
          ) : null}

          {chosen && reading?.truncated && (
            <p className="mt-2 text-[11px] text-muted">
              A long entry, shown to the end of the pages read.
            </p>
          )}

          {chosen && (
            <p className="mt-3 border-t border-rule pt-2 text-[10px] text-muted">
              Shown verbatim from the imported work. Nothing on this panel is
              summarised or model-generated.
            </p>
          )}
        </>
      )}
    </AnchoredPanel>
  );
}
