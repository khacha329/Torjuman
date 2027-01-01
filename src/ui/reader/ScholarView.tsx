import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useApp } from '../../app/AppContext';
import { BidiText } from '../../components/BidiText';
import { bornText, labelsText, teachersOf, whoText, worksOf, type Scholarship } from '../../qul/scholarsFile';
import type { Scholar, ScholarWork } from '../../types';
import type { NamedHit, NamedScholars } from './useScholars';

// Who the selected name is, at the head of the Biography sheet
// (docs/plans/scholars.md). One man where the page settles it; else everyone it
// may be, each with what tells him apart, and none chosen. Everything in a card
// is the imported file's, in its author's words.

const CHOICE = 'min-h-11 rounded-full border px-4 text-[13px]';

/** A card, or the list of the men a name may be. */
type Step = Scholar | NamedHit;
const isList = (step: Step): step is NamedHit => 'men' in step;

const firstStep = (hit: NamedHit, { men }: Scholarship): Step => (hit.sure && men.get(hit.men[0])) || hit;

export function ScholarView({ named: { hits, scholarship } }: { named: NamedScholars }) {
  const readerFont = useReaderFont();
  const [chosen, setChosen] = useState(hits[0]);
  // What was opened one from another, the one shown last.
  const [trail, setTrail] = useState<Step[]>([firstStep(hits[0], scholarship)]);
  const shown = trail[trail.length - 1];
  const top = useRef<HTMLDivElement>(null);
  const before = useRef(trail);

  // A student is tapped at the foot of a card, and the next one starts at its head.
  useEffect(() => {
    if (before.current === trail) return;
    before.current = trail;
    top.current?.scrollIntoView({ block: 'nearest' });
  }, [trail]);

  const open = (scholar: Scholar) => setTrail([...trail, scholar]);
  return (
    <div data-scholars className="mb-4 rounded-md border border-rule p-3">
      <div ref={top} />
      {hits.length > 1 && trail.length === 1 && (
        <div role="group" aria-label="Names in the selected words" className="mb-3 flex flex-wrap gap-2">
          {hits.map((hit) => (
            <button
              key={hit.start}
              dir="rtl"
              lang="ar"
              aria-pressed={hit === chosen}
              onClick={() => {
                setChosen(hit);
                setTrail([firstStep(hit, scholarship)]);
              }}
              style={readerFont}
              className={`arabic ${CHOICE} ${hit === chosen ? 'border-accent bg-accent/10' : 'border-rule text-muted'}`}
            >
              {hit.written}
            </button>
          ))}
        </div>
      )}
      {trail.length > 1 && (
        <button onClick={() => setTrail(trail.slice(0, -1))} className={`${CHOICE} mb-3 border-rule`}>
          ← Back to {backTo(trail[trail.length - 2])}
        </button>
      )}
      {isList(shown) ? (
        <Candidates hit={shown} scholarship={scholarship} onOpen={open} />
      ) : (
        <Card key={shown.id} scholar={shown} scholarship={scholarship} onOpen={open} />
      )}
    </div>
  );
}

const backTo = (step: Step): string => (isList(step) ? 'the list' : step.name);

/** The reader's own Arabic font, with Amiri behind it, as in the rest of the sheet. */
function useReaderFont() {
  const { settings } = useApp();
  return { fontFamily: `'${settings.fontFamily}', 'Amiri', serif` };
}

function Candidates({ hit, scholarship, onOpen }: { hit: NamedHit; scholarship: Scholarship; onOpen: (scholar: Scholar) => void }) {
  const readerFont = useReaderFont();
  const men = hit.men.flatMap((id) => scholarship.men.get(id) ?? []);
  return (
    <div data-scholar-list>
      <p className="text-[13px]">
        {men.length > 1 ? 'This name is used for several people.' : 'The words around this name do not settle who it is. It may be:'}
      </p>
      <ul className="mt-2 divide-y divide-rule/60 rounded-md border border-rule">
        {men.map((scholar) => (
          <li key={scholar.id}>
            <button onClick={() => onOpen(scholar)} className="min-h-11 w-full px-3 py-2 text-start">
              <span className="flex flex-wrap items-baseline gap-x-3">
                <span dir="rtl" lang="ar" className="arabic text-[16px]" style={readerFont}>
                  {scholar.arabic}
                </span>
                <span className="text-[13px] font-medium">{scholar.name}</span>
              </span>
              <span className="block text-[12px] text-muted">{whoText(scholar)}</span>
            </button>
          </li>
        ))}
      </ul>
      {hit.others && <p className="mt-2 text-[12px] text-muted">It may also be someone who is not in this list, or no name at all.</p>}
      <Credit scholarship={scholarship} />
    </div>
  );
}

const SHOWN_WORKS = 3;

function Card({ scholar, scholarship, onOpen }: { scholar: Scholar; scholarship: Scholarship; onOpen: (scholar: Scholar) => void }) {
  const readerFont = useReaderFont();
  const works = worksOf(scholar);
  const creed = labelsText(scholar.creed);
  const born = bornText(scholar);
  return (
    <article data-scholar={scholar.id}>
      <h3 className="flex flex-wrap items-baseline gap-x-3">
        <span dir="rtl" lang="ar" className="arabic text-[20px]" style={readerFont}>
          {scholar.arabic}
        </span>
        <span className="text-[16px] font-semibold">{scholar.name}</span>
      </h3>
      <p className="mt-1 text-[14px] font-medium">{whoText(scholar)}</p>
      {scholar.founded && <p className="text-[13px] text-muted">Founder: {scholar.founded}</p>}
      {scholar.note && <Words>{scholar.note}</Words>}

      {(works.length > 0 || scholar.worksNote) && <Label>Works</Label>}
      {scholar.worksNote && <Words>{scholar.worksNote}</Words>}
      <Works works={works.slice(0, SHOWN_WORKS)} />
      {works.length > SHOWN_WORKS && (
        <Fold label={`More works (${works.length - SHOWN_WORKS})`}>
          <Works works={works.slice(SHOWN_WORKS)} />
        </Fold>
      )}

      <People label="Teachers" people={teachersOf(scholar).flatMap((id) => scholarship.men.get(id) ?? [])} onOpen={onOpen} />
      <People label="Students" people={scholarship.students.get(scholar.id) ?? []} onOpen={onOpen} />

      <Fold label="More">
        {born && <Words>{born}</Words>}
        <Label>Creed, as the author labels it</Label>
        <Words>{creed || 'Not stated'}</Words>
        {scholar.dispute && (
          <>
            <Label>{scholar.dispute.topic}</Label>
            {scholar.dispute.sides.map((side) => (
              <div key={side.label} className="mb-3 border-l-2 border-rule pl-3">
                <p className="text-[13px] font-medium">{side.label}</p>
                <Words>{side.claim}</Words>
                <p className="mt-1 text-[11px] text-muted">
                  <BidiText>{side.citation}</BidiText>
                </p>
              </div>
            ))}
            {scholar.dispute.note && <Words>{scholar.dispute.note}</Words>}
          </>
        )}
        {/* Not "sources for the label": the file names none for it. */}
        <Label>Sources for this entry</Label>
        <ul className="space-y-1">
          {scholar.sources.map((key) => (
            <li key={key} className="text-[12px] text-muted">
              <SourceName source={key} scholarship={scholarship} />
            </li>
          ))}
        </ul>
      </Fold>
      <Credit scholarship={scholarship} />
    </article>
  );
}

/** A source of the file by its key, or a bare link. Only a web address is ever a link: the file is imported. */
function SourceName({ source, scholarship }: { source: string; scholarship: Scholarship }) {
  const known = Object.hasOwn(scholarship.sources, source) ? scholarship.sources[source] : null;
  const url = known?.url ?? source;
  const name = known?.citation ?? source;
  if (!/^https?:\/\//.test(url)) return <BidiText>{name}</BidiText>;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center break-words underline [overflow-wrap:anywhere]">
      <span>
        <BidiText>{name}</BidiText>
      </span>
    </a>
  );
}

function Works({ works }: { works: ScholarWork[] }) {
  const readerFont = useReaderFont();
  return (
    <ul className="space-y-2">
      {works.map((work, index) => (
        <li key={index}>
          <p className="flex flex-wrap items-baseline gap-x-3 text-[14px]">
            <span dir="rtl" lang="ar" className="arabic text-[16px]" style={readerFont}>
              {work.arabic}
            </span>
            <span>{work.title}</span>
          </p>
          <p dir="ltr" className="ltr-isolate text-[12px] leading-relaxed text-muted">
            <BidiText>{[work.english, work.about].filter(Boolean).join('. ')}</BidiText>
          </p>
        </li>
      ))}
    </ul>
  );
}

const SHOWN_PEOPLE = 8;

function People({ label, people, onOpen }: { label: string; people: Scholar[]; onOpen: (scholar: Scholar) => void }) {
  const [all, setAll] = useState(false);
  if (people.length === 0) return null;
  return (
    <div role="group" aria-label={label}>
      <Label>{label}</Label>
      <div className="flex flex-wrap gap-2">
        {(all ? people : people.slice(0, SHOWN_PEOPLE)).map((person) => (
          <button key={person.id} onClick={() => onOpen(person)} className={`${CHOICE} border-rule`}>
            {person.name}
          </button>
        ))}
        {!all && people.length > SHOWN_PEOPLE && (
          <button onClick={() => setAll(true)} className={`${CHOICE} border-rule text-muted`}>
            All {people.length}
          </button>
        )}
      </div>
    </div>
  );
}

function Fold({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="mt-3 rounded-md border border-rule">
      <summary className="flex min-h-11 cursor-pointer items-center px-3 text-[13px] font-medium">{label}</summary>
      <div className="border-t border-rule p-3">{children}</div>
    </details>
  );
}

function Label({ children }: { children: string }) {
  return <h4 className="mt-3 mb-1 text-[10px] font-medium tracking-wide text-muted uppercase">{children}</h4>;
}

function Words({ children }: { children: string }) {
  return (
    <p dir="ltr" className="ltr-isolate mt-1 text-[13px] leading-relaxed">
      <BidiText>{children}</BidiText>
    </p>
  );
}

function Credit({ scholarship: { credit } }: { scholarship: Scholarship }) {
  return (
    <p className="mt-2 text-[11px] text-muted">
      <a href={credit.url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center underline">
        {credit.name}, {credit.site}
      </a>
    </p>
  );
}
