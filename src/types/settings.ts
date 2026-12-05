// App settings.
// Re-exported by index.ts: outside types/, import them from `types`.

import type { PanelPosition, PanelScope } from './reader';
import type { HadithSourceId } from './retrieval';
import type { ResearchProfile } from './research';
import type { ProviderId } from './translation';

/**
 * Everything except the two API keys, which live in localStorage (see
 * services/secrets.ts). Keeping them out of this record keeps them out of
 * the backup file, which the user may well copy between devices or email
 * himself.
 */
export interface AppSettings {
  /**
   * The provider the settings screen is currently showing. The provider that
   * actually runs a translation comes from the active profile, which pins both
   * provider and model.
   */
  providerId: ProviderId;
  activeProfileId: string;
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  /**
   * px, persisted divider position. Drawn clamped to what this screen can
   * spare (clampPanelWidth), but stored as set, so a width chosen on a desktop
   * survives a visit to a narrower screen.
   */
  panelWidth: number;
  panelCollapsed: boolean;
  panelPosition: PanelPosition;
  /**
   * Which cards the panel shows.
   *
   * 'visible' follows the reader continuously, showing only cards anchored to
   * what is on screen; 'section' is the current chapter or bāb; 'all' is the
   * whole book, ordered by position. Persisted, so the choice survives a
   * restart — but 'visible' is the default and the working view.
   */
  panelScope: PanelScope;
  quranTranslationId: number;
  quranTranslationName: string;
  /**
   * Which ḥadīth service is consulted. sunnah.com takes precedence whenever its
   * key is present: it is the only one of the two that carries a verified
   * English translation. dorar.net is selected for its grading and takhrīj,
   * which sunnah.com's API does not expose — not as a translation source.
   */
  hadithSourceId: HadithSourceId;
  /**
   * Slugs of bundled QUL resources the user has deleted.
   *
   * Without this, seeding would reinstall on the next launch whatever was just
   * removed, and "Remove" would mean "remove until you close the app" — the
   * kind of thing that reads as a bug and cannot be worked around. Settings
   * offers a way to bring them back.
   */
  qulSeedRemoved?: string[];
  /**
   * The Compile action on a Qurʾān entity sheet. Off by default, and stays off:
   * the retrieved tabs are the primary interface and the compiled view is an
   * addition to them, never a replacement.
   */
  compileEnabled: boolean;
  /**
   * Whether a translation that no model of its own provider answered — the
   * profile's busy, the rest of its chain (every other Gemini model, or each
   * cheaper Claude one) busy, not offered, rate-limited or refusing the key —
   * may be answered by the other provider: Claude Haiku 5.5 for Gemini,
   * without the web lookup, and the Gemini models for Claude
   * (translation/providers/fallback.ts). On by default, the owner's choice
   * (2026-11-26). Within a provider the fallback always runs, and it never
   * reaches the on-device model. Settings saved before it existed get it from
   * AppContext's defaults.
   */
  crossProviderFallback: boolean;
  /**
   * Whether features that are not finished are offered. Off by default.
   *
   * The on-device translator is the first: its known gaps (FOUND_ISSUES 86,
   * 87, 90, 117) let scripture reach the model or mislabel it, so it was
   * parked behind this switch (2026-11-30) rather than deleted. While the
   * switch is off, Settings and the Retranslate menu do not offer it, and a
   * profile already set to on-device runs on the default cloud provider
   * (`runningProfileOf` in translation/providers/registry.ts). One general
   * switch, not one per feature: Reading mode's machine vowelling (tashkīl)
   * sits behind it too (`machineVowelling`). Settings saved before it existed
   * get it from AppContext's defaults.
   */
  experimentalFeatures: boolean;
  /**
   * How many paragraphs after the one tapped Reading mode translates in the
   * background, so the next ones are ready by the time the lesson reaches
   * them (docs/plans/lecture-mode.md, Design 7). 0–5, default 2, the owner's
   * numbers: each is a request on the free tier, and more than a few ahead
   * spends requests on paragraphs the lesson may skip. Clamped where it is
   * read (`aheadCount` in ui/reader/translateAhead.ts), so a stored value out
   * of range cannot run away. Only within the chapter, never offline, never
   * while a request is failing.
   */
  translateAhead: number;
  /**
   * Machine vowelling: Reading mode's tapped paragraph shown again with
   * harakāt a model added, accepted only when its letters are the
   * paragraph's own (translation/tashkil.ts), and a card's Vowels
   * (translation/cardVowelling.ts, docs/plans/reading-vowels.md). Display
   * only; Block.text and a card's segments are never changed. It decides
   * whether new vowelling is asked for; `showVowelling` decides what is
   * shown. Off by default, and offered only while
   * `experimentalFeatures` is on: a model's vowelling of a classical text is
   * a guess the reader must be able to tell from the printed text.
   */
  machineVowelling: boolean;
  /**
   * "Show vowelling (harakāt)", Settings → Reading (docs/plans/reading-vowels.md
   * D8): whether a card's vowelling and Reading mode's machine vowelling are
   * shown at all. Off, both show the plain text and nothing new is asked for;
   * nothing stored is touched. On by default, and outside Experimental
   * features: it hides what was already made, which exists only where the
   * feature was used. Settings saved before it read as on.
   */
  showVowelling: boolean;
  /**
   * Explain's research profiles (types/research.ts), and the one Explain runs
   * with. Kept in the settings record rather than a store of their own, so
   * they need no schema change and travel with the work backup as settings do.
   * Absent until the first save in Settings: until then `activeResearchProfile`
   * (retrieval/library/researchProfiles.ts) gives the four seeded profiles,
   * and AppContext's defaults leave the field out.
   */
  researchProfiles?: ResearchProfile[];
  activeResearchProfileId?: string;
  /**
   * The palette: follow the device's light/dark setting, or always one of
   * them (docs/plans/dark-mode.md). Unset until the reader chooses, and
   * AppContext's defaults leave it out: an unset choice draws
   * `DEFAULT_THEME` (app/theme.ts; Light for now, System after the owner's
   * tablet check), so moving the default moves every device that never
   * chose, which a stored default would not. Mirrored in localStorage by
   * app/theme.ts so `index.html` can apply it before the first paint; this
   * field stays the source of truth and travels in the work backup with the
   * rest of the settings. A shared chapter ignores it and takes the default.
   * An optional value in an existing row, not a schema change (trap 6).
   */
  theme?: ThemeChoice;
  /**
   * How wide the book text may run (Settings → Reading → Text width;
   * docs/plans/ui-feedback.md, item 1). A cap on the text, not the screen:
   * with the card panel beside the text on a tablet the panel already leaves
   * less than any cap, so it matters with the panel hidden and on a wide
   * screen. Unset until chosen and drawn as DEFAULT_READING_WIDTH
   * (ui/useLayoutMode.ts), like `theme`, so a later default reaches every
   * device that never chose. Travels in the work backup like the rest; a
   * shared chapter uses the visitor's own. An optional value in an existing
   * row, not a schema change (trap 6).
   */
  readingWidth?: ReadingWidth;
}

/** Settings → Display → Theme. */
export type ThemeChoice = 'system' | 'light' | 'dark';

/** Settings → Reading → Text width. */
export type ReadingWidth = 'narrow' | 'medium' | 'full';
