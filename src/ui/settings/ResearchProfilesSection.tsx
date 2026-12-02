import { useEffect, useState } from 'react';
import { useApp } from '../../app/AppContext';
import { newId } from '../../lib/id';
import type { LibrarySourceId, ResearchProfile } from '../../types';
import { SHAMELA_CATEGORIES } from '../../retrieval/library/categories';
import {
  activeResearchProfile,
  LIBRARY_SOURCE_IDS,
  LIBRARY_SOURCE_LABELS,
  SEEDED_RESEARCH_PROFILES,
} from '../../retrieval/library/researchProfiles';
import { Button, Field, inputClass, SettingsSection } from '../kit';

// Settings → Translation → Research profiles: what a Sources search consults,
// in what order, and what Suggest terms and Explain are told to look for and
// how to shape the answer.
//
// The profiles live in AppSettings (`researchProfiles`), not in a store of
// their own, so this feature needs no schema change. Until the first save the
// setting is absent and the four seeds are shown; saving writes the whole
// list. A Sources card takes the active one when it is made and records its
// name; its Suggest terms and Explain read that profile.

/** "7, 14" → [7, 14]; anything that is not a known category id is dropped. */
function parseCategories(text: string): number[] {
  return [
    ...new Set(
      text
        .split(/[\s,،]+/)
        .map(Number)
        .filter((id) => Number.isInteger(id) && SHAMELA_CATEGORIES[id] !== undefined),
    ),
  ];
}

/**
 * The draft with the descriptive mark set, or removed rather than set false,
 * so unticking it on a profile saved before the mark existed leaves the draft
 * equal to that profile again (and Save, Revert see no change).
 */
function withDescriptive(draft: ResearchProfile, descriptive: boolean): ResearchProfile {
  const next = { ...draft };
  if (descriptive) next.descriptive = true;
  else delete next.descriptive;
  return next;
}

export function ResearchProfilesSection() {
  const { settings, updateSettings } = useApp();
  const profiles = settings.researchProfiles && settings.researchProfiles.length > 0
    ? settings.researchProfiles
    : [...SEEDED_RESEARCH_PROFILES];
  const active = activeResearchProfile(profiles, settings.activeResearchProfileId);

  const [draft, setDraft] = useState<ResearchProfile>(active);
  const [categoryText, setCategoryText] = useState(active.categoryIds.join(', '));
  const [saved, setSaved] = useState(false);

  // `active` is the stored object (or a seed), the same object until settings
  // change, so this resets the draft only when the profile or its saved
  // content does.
  useEffect(() => {
    setDraft(active);
    setCategoryText(active.categoryIds.join(', '));
  }, [active]);

  const dirty = JSON.stringify({ ...draft, categoryIds: parseCategories(categoryText) }) !== JSON.stringify(active);

  const writeList = (list: ResearchProfile[], activeId: string) =>
    updateSettings({ researchProfiles: list, activeResearchProfileId: activeId });

  const save = async () => {
    const next = { ...draft, categoryIds: parseCategories(categoryText) };
    await writeList(
      profiles.map((profile) => (profile.id === next.id ? next : profile)),
      next.id,
    );
    setSaved(true);
    setTimeout(() => setSaved(false), 1800);
  };

  const duplicate = async () => {
    const copy: ResearchProfile = {
      ...draft,
      categoryIds: parseCategories(categoryText),
      id: newId('research'),
      name: `${draft.name} (copy)`,
    };
    await writeList([...profiles, copy], copy.id);
  };

  const remove = async () => {
    const rest = profiles.filter((profile) => profile.id !== draft.id);
    await writeList(rest, rest[0].id);
  };

  const toggleSource = (id: LibrarySourceId, on: boolean) =>
    setDraft({
      ...draft,
      sources: on ? [...draft.sources, id] : draft.sources.filter((source) => source !== id),
    });

  const moveSource = (index: number, by: -1 | 1) => {
    const sources = [...draft.sources];
    const [moved] = sources.splice(index, 1);
    sources.splice(index + by, 0, moved);
    setDraft({ ...draft, sources });
  };

  const unknown = categoryText.trim() !== '' && parseCategories(categoryText).length === 0;

  return (
    <SettingsSection>
      <h2 className="text-base font-semibold">Research profiles</h2>
      <p className="mt-0.5 mb-4 text-sm text-muted">
        What Sources consults and how Explain answers. It always searches your own books. Of the online
        sources it asks the first, and the next only when that one fails, is busy, or finds nothing
        for a phrase the selection quotes. It opens every page it quotes and checks each quotation word
        for word against that page. It does not search the web.
      </p>

      <div className="mb-4 grid gap-4 sm:grid-cols-2">
        <Field label="Active research profile">
          <select
            className={inputClass}
            value={active.id}
            onChange={(event) => void writeList(profiles, event.target.value)}
          >
            {profiles.map((profile) => (
              <option key={profile.id} value={profile.id}>
                {profile.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Profile name">
          <input className={inputClass} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
        </Field>
      </div>

      <Field label="Sources, in order">
        <ul className="space-y-1">
          {draft.sources.map((id, index) => (
            <li key={id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked onChange={() => toggleSource(id, false)} aria-label={`Use ${LIBRARY_SOURCE_LABELS[id]}`} />
              <span className="flex-1">
                {index + 1}. {LIBRARY_SOURCE_LABELS[id]}
              </span>
              <Button onClick={() => moveSource(index, -1)} disabled={index === 0}>
                Up
              </Button>
              <Button onClick={() => moveSource(index, 1)} disabled={index === draft.sources.length - 1}>
                Down
              </Button>
            </li>
          ))}
          {LIBRARY_SOURCE_IDS.filter((id) => !draft.sources.includes(id)).map((id) => (
            <li key={id} className="flex items-center gap-2 text-sm text-muted">
              <input type="checkbox" checked={false} onChange={() => toggleSource(id, true)} aria-label={`Use ${LIBRARY_SOURCE_LABELS[id]}`} />
              <span>{LIBRARY_SOURCE_LABELS[id]} (not used)</span>
            </li>
          ))}
        </ul>
      </Field>

      <div className="mt-4">
        <Field
          label="Shamela categories"
          hint={
            unknown
              ? 'None of those is a Shamela category id.'
              : parseCategories(categoryText).map((id) => `${id} ${SHAMELA_CATEGORIES[id]}`).join(' · ') ||
                'None: the whole library. Ids as Shamela numbers them, e.g. 7 (شروح الحديث), 14 (الفقه الحنفي). On your own books and turath.io they are a strict filter; on Shamela, a priority.'
          }
        >
          <input className={inputClass} value={categoryText} onChange={(event) => setCategoryText(event.target.value)} />
        </Field>
      </div>

      <div className="mt-4 space-y-2">
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={draft.sameAuthor}
            onChange={(event) => setDraft({ ...draft, sameAuthor: event.target.checked })}
          />
          <span>
            Same author first
            <span className="block text-xs text-muted">
              Search the selected book’s author’s works before anything else, in your books and online.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={draft.descriptive === true}
            onChange={(event) => setDraft(withDescriptive(draft, event.target.checked))}
          />
          <span>
            Descriptive or conceptual questions
            <span className="block text-xs text-muted">
              Ask Shamela first, ahead of turath.io: its search ranks books on a concept from several angles, where turath
              finds a phrase as written.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={draft.includeDictionaries}
            onChange={(event) => setDraft({ ...draft, includeDictionaries: event.target.checked })}
          />
          <span>
            Search my dictionaries too
            <span className="block text-xs text-muted">Imported dictionaries are left out otherwise.</span>
          </span>
        </label>
      </div>

      <div className="mt-4 grid gap-4">
        <Field label="What to look for" hint="Given to the model with the selection, when it writes the search terms and the explanation.">
          <textarea className={`${inputClass} h-20 text-sm`} value={draft.focus} onChange={(event) => setDraft({ ...draft, focus: event.target.value })} />
        </Field>
        <Field label="Shape of the answer" hint="Given to the model as the explanation’s form.">
          <textarea className={`${inputClass} h-20 text-sm`} value={draft.output} onChange={(event) => setDraft({ ...draft, output: event.target.value })} />
        </Field>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={() => void save()} disabled={!dirty || draft.sources.length === 0 || draft.name.trim() === ''}>
          Save
        </Button>
        <Button onClick={() => void duplicate()}>Duplicate</Button>
        <Button
          onClick={() => {
            setDraft(active);
            setCategoryText(active.categoryIds.join(', '));
          }}
          disabled={!dirty}
        >
          Revert
        </Button>
        {profiles.length > 1 && (
          <div className="ml-auto">
            <Button
              variant="danger"
              onClick={() => {
                if (window.confirm(`Delete the research profile "${draft.name}"?`)) void remove();
              }}
            >
              Delete profile
            </Button>
          </div>
        )}
        {saved && <span className="text-xs text-muted">Saved.</span>}
      </div>
    </SettingsSection>
  );
}
