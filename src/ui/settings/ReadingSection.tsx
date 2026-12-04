import { useApp } from '../../app/AppContext';
import { Field, inputClass } from '../kit';
import { DEFAULT_READING_WIDTH } from '../useLayoutMode';
import type { ReadingWidth } from '../../types';
import { Section } from './Section';
import { ExperimentalOnly } from './ExperimentalSection';

// Settings → reading: the reader's font, text size and line height. Moved
// verbatim from SettingsScreen.tsx in restructure Phase 5 step 5d5
// (docs/refactor/plans/phase5-big-ui-files.md). Reading mode's two settings
// (translate ahead; machine vowelling, behind Experimental features) are here
// too, since Reading mode is a way of reading a book, not of translating one
// (docs/plans/lecture-mode.md, D13); so is Show vowelling, which hides or
// shows every vowelling the app has made, on cards and in Reading mode, and
// is not experimental because it only hides (docs/plans/reading-vowels.md D8).

export function ReadingSection() {
  const { settings, updateSettings } = useApp();

  return (
    <Section title="Reading">
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Font">
          <select
            className={inputClass}
            value={settings.fontFamily}
            onChange={(event) => void updateSettings({ fontFamily: event.target.value })}
          >
            <option value="Amiri">Amiri</option>
            <option value="Scheherazade New">Scheherazade New</option>
          </select>
        </Field>

        <Field label={`Text size — ${settings.fontSize}px`}>
          <input
            type="range"
            min={18}
            max={44}
            value={settings.fontSize}
            onChange={(event) => void updateSettings({ fontSize: Number(event.target.value) })}
            className="w-full"
          />
        </Field>

        <Field
          label={`Line height — ${settings.lineHeight.toFixed(1)}`}
          hint="Harakāt need vertical room; below 2.0 the marks start to collide."
        >
          <input
            type="range"
            min={1.8}
            max={3}
            step={0.1}
            value={settings.lineHeight}
            onChange={(event) => void updateSettings({ lineHeight: Number(event.target.value) })}
            className="w-full"
          />
        </Field>

        <Field
          label="Text width"
          hint="How long a line of the book may run. With the cards beside the text on a tablet the panel decides; this matters with the cards hidden and on a wide screen."
        >
          <select
            className={inputClass}
            value={settings.readingWidth ?? DEFAULT_READING_WIDTH}
            onChange={(event) => void updateSettings({ readingWidth: event.target.value as ReadingWidth })}
          >
            <option value="narrow">Narrow</option>
            <option value="medium">Medium</option>
            <option value="full">Full</option>
          </select>
        </Field>

        <Field
          label={`Translate ahead in Reading mode — ${settings.translateAhead} paragraph${settings.translateAhead === 1 ? '' : 's'}`}
          hint="After a tap, the next paragraphs of the chapter are translated in the background. Each is a request; nothing ahead while offline or while a request is failing."
        >
          <input
            type="range"
            min={0}
            max={5}
            step={1}
            value={settings.translateAhead}
            onChange={(event) => void updateSettings({ translateAhead: Number(event.target.value) })}
            className="w-full"
          />
        </Field>

        <ExperimentalOnly>
          <label className="flex items-start gap-2 self-end">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={settings.machineVowelling}
              onChange={(event) => void updateSettings({ machineVowelling: event.target.checked })}
            />
            <span className="text-sm">
              Machine vowelling in Reading mode and on cards
              <span className="mt-0.5 block text-xs text-muted">
                A tapped paragraph is shown again with harakāt added by the model, labelled as
                such. Its marked verses and ḥadīth are left as printed, and a vowelling is kept
                only when its letters are the paragraph’s own. A card’s Vowels button shows its
                Arabic vowelled: verses from the muṣḥaf, ḥadīth from their source, prose by the
                model.
              </span>
            </span>
          </label>
        </ExperimentalOnly>

        <label className="flex items-start gap-2 self-end">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={settings.showVowelling}
            onChange={(event) => void updateSettings({ showVowelling: event.target.checked })}
          />
          <span className="text-sm">
            Show vowelling (harakāt)
            <span className="mt-0.5 block text-xs text-muted">
              Off, cards and Reading mode show the plain text and nothing new is vowelled.
              What was vowelled stays stored, and comes back when this is on.
            </span>
          </span>
        </label>
      </div>

      <p
        dir="rtl"
        lang="ar"
        className="arabic mt-5 rounded-md border border-rule bg-parchment p-4"
        style={{
          fontFamily: `'${settings.fontFamily}', serif`,
          fontSize: settings.fontSize,
          ['--reader-line-height' as string]: String(settings.lineHeight),
        }}
      >
        وَإِذْ تَأَذَّنَ رَبُّكُمْ لَئِنْ شَكَرْتُمْ لَأَزِيدَنَّكُمْ وَلَئِنْ كَفَرْتُمْ إِنَّ عَذَابِي لَشَدِيدٌ
      </p>
    </Section>
  );
}
