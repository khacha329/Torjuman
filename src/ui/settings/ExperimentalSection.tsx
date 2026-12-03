import { type ReactNode } from 'react';
import { useApp } from '../../app/AppContext';
import { Section } from './Section';

// Settings → About → Experimental features: one switch for every feature that
// is in the app but not finished.
//
// Added 2026-11-30 to park the on-device translator. Its known gaps let
// scripture reach the model or name the wrong translator (FOUND_ISSUES 86, 87,
// 90 and 117), and fixing them needs decisions the owner has not made, so it is
// hidden rather than deleted: the code, the downloaded weights and a profile
// set to it all stay as they were. The switch is general on purpose: Reading
// mode's machine vowelling (tashkīl) sits behind it too. A feature joins by
// reading `settings.experimentalFeatures` (or wrapping its control in
// `ExperimentalOnly`) and adding a line to the list below.

/** What the switch shows today, one line each, as the section lists them. */
const EXPERIMENTAL_FEATURES: string[] = [
  'On-device translation: Settings → Translation → Offline translation, and the on-device models in a card’s Retranslate menu.',
  'Machine vowelling in Reading mode and on cards: Settings → Reading. A tapped paragraph is shown again with harakāt a model added, only when its letters are the paragraph’s own; a card’s Vowels button vowels its Arabic, verses from the muṣḥaf and ḥadīth from their source.',
  'Starter pack for testers: Settings → Data → Starter pack for testers. Packs the QUL resources and ḥadīth collections you tick, your glossary and your profiles into one file a friend opens on a fresh install.',
  'Selection log: Settings → About → Selection log. While this is on, the reader records its touches, selection changes and the passage each action resolved to, for “Copy selection report”.',
];

export function ExperimentalSection() {
  const { settings, updateSettings } = useApp();
  return (
    <Section
      title="Experimental features"
      description="Features that are in the app but not finished. They are hidden until you turn this on."
    >
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={settings.experimentalFeatures}
          onChange={(event) => void updateSettings({ experimentalFeatures: event.target.checked })}
        />
        <span className="text-sm">
          Show experimental features
          <span className="mt-0.5 block text-xs text-muted">
            While this is off, a profile set to on-device translation runs on Gemini instead,
            and says so in Settings → Translation. Nothing is deleted either way.
          </span>
        </span>
      </label>
      <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-muted">
        {EXPERIMENTAL_FEATURES.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </Section>
  );
}

/** Its children only while Experimental features is on. */
export function ExperimentalOnly({ children }: { children: ReactNode }) {
  const { settings } = useApp();
  return settings.experimentalFeatures ? <>{children}</> : null;
}
