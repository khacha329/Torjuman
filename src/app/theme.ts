import { useEffect, useLayoutEffect, useSyncExternalStore } from 'react';
import type { ThemeChoice } from '../types';
import { useApp } from './AppContext';
import { useRoute } from './router';

// The theme: which palette the page is drawn in (docs/plans/dark-mode.md, D1,
// D4 and D6). `src/index.css` keeps the light values in `@theme` and
// overrides the same custom properties under `<html data-theme="dark">`, so
// the theme is one attribute on the root and no component knows which one is
// showing.
//
// The choice lives in `AppSettings.theme`, in IndexedDB, which cannot be read
// before React mounts: settings load asynchronously after `storage.init()`.
// Waiting for them would paint the page light first and then switch, the
// white flash at night the owner asked not to see. So the choice is mirrored
// in localStorage under THEME_KEY, which the inline script in `index.html`
// reads synchronously before the first paint. IndexedDB stays the source of
// truth: ThemeSync rewrites the mirror whenever the setting differs from it
// (a change in Settings, a work-backup import, a whole-tablet restore).

/**
 * The localStorage entry the pre-paint script in `index.html` reads. The
 * script holds its own copy of this string, since it runs before any module;
 * keep the two equal.
 */
export const THEME_KEY = 'shamela-reader.theme';

/** The palette actually drawn: the choice with System resolved. */
export type ResolvedTheme = 'light' | 'dark';

const DARK_QUERY = '(prefers-color-scheme: dark)';

/**
 * Which palette to draw. A shared chapter follows only the visitor's system
 * setting, whatever this device has chosen (D6, the owner's rule): the
 * pre-paint script applies the same rule by testing the hash against the
 * pattern `parseHash` in router.ts gives a share (index.html keeps a copy).
 */
export function resolveTheme(
  choice: ThemeChoice,
  systemDark: boolean,
  onShareRoute: boolean,
): ResolvedTheme {
  const effective = onShareRoute ? 'system' : choice;
  if (effective === 'dark') return 'dark';
  if (effective === 'light') return 'light';
  return systemDark ? 'dark' : 'light';
}

/**
 * Puts the resolved theme on `<html>`, where index.css looks for it, and
 * gives the status bar its colour, the page's (D5). With System each
 * theme-color meta has its own colour and its media query picks one; an
 * explicit choice, which a media query cannot express, writes the chosen
 * theme's page colour into both. No colour is written here: the chosen one
 * is read back from index.css once the attribute is set, and each meta's
 * own is the one index.html gave it, which the pre-paint script keeps in
 * `data-own` before it overwrites anything (check C holds index.html's to
 * index.css's).
 */
export function applyTheme(resolved: ResolvedTheme, choice: ThemeChoice): void {
  const root = document.documentElement;
  root.setAttribute('data-theme', resolved);
  const page = getComputedStyle(root).getPropertyValue('--color-parchment').trim();
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.dataset.own ??= meta.content;
    const colour = choice === 'system' ? meta.dataset.own : page;
    if (colour && meta.content !== colour) meta.content = colour;
  }
}

function subscribeSystem(onChange: () => void): () => void {
  // `matchMedia` is missing only in environments that are not a browser; the
  // app then simply draws light.
  if (typeof window.matchMedia !== 'function') return () => {};
  const query = window.matchMedia(DARK_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

function systemIsDark(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches;
}

/** Whether the device asks for a dark page right now, kept current. */
export function useSystemDark(): boolean {
  return useSyncExternalStore(subscribeSystem, systemIsDark);
}

function writeMirror(choice: ThemeChoice): void {
  try {
    if (localStorage.getItem(THEME_KEY) !== choice) localStorage.setItem(THEME_KEY, choice);
  } catch {
    // Non-fatal: the next opening paints its first frame from the system
    // setting, and this component corrects it as soon as settings load.
  }
}

/**
 * Keeps `<html data-theme>` and the localStorage mirror in step with the
 * setting, the route and the system. Renders nothing; App renders it first
 * inside AppProvider, which shows its children only once settings have
 * loaded, so until then the pre-paint script's attribute stands.
 */
export function ThemeSync(): null {
  const { settings } = useApp();
  const route = useRoute();
  const systemDark = useSystemDark();
  const onShareRoute = route.name === 'share';
  const choice = settings.theme;

  // A layout effect, so a stale mirror (cleared storage, a restore from a
  // tablet on an older build) is corrected before the first screen is
  // painted, not one frame after it ("Opening library…", painted earlier,
  // stands under the pre-paint script's attribute). ThemeSync is
  // AppProvider's first child, so this runs before the screens' own layout
  // effects; colour moves nothing they measure, so the order is for the
  // painted frame only.
  useLayoutEffect(() => {
    // In a share the choice is ignored for the metas as for the palette.
    applyTheme(resolveTheme(choice, systemDark, onShareRoute), onShareRoute ? 'system' : choice);
  }, [choice, systemDark, onShareRoute]);

  useEffect(() => {
    // Never from a share: a share follows the system whatever is chosen
    // (D6), and the visitor's view of someone else's chapter has nothing to
    // say about this device's choice. The settings in context there are this
    // device's own (StorageOverride passes them through), so a write would be
    // correct, but keeping the share out of it leaves the mirror one writer:
    // the visitor's own app, on its own screens.
    if (!onShareRoute) writeMirror(choice);
  }, [choice, onShareRoute]);

  return null;
}
