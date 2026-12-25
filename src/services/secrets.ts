import { isCloudProvider } from '../lib/providers';
import type { CloudProviderId, ProviderId } from '../types';

// API keys, kept apart from the rest of the settings.
//
// Every provider's key is stored independently, so the user can hold a Gemini
// key and an Anthropic key at once and switch between them without re-entering
// either.
//
// Three deliberate properties:
//
//   1. No key is embedded in the app. A key shipped inside a distributed client
//      is trivially extractable and the resulting bill is unbounded. Every key
//      here is the user's own.
//   2. Keys are NOT part of AppSettings, so they never reach the work backup —
//      which is a file the user will copy between devices. The one exception
//      is the whole-device transfer (src/library/deviceTransfer.ts), and only
//      when the user ticks the box that says the file will carry them.
//   3. A key is never logged and never interpolated into an error message.
//
// The spec allows localStorage for the web phase. Under Capacitor these move to
// encrypted preferences; only this file changes.

// The offline path has no key, which is the point of it.
const PROVIDER_KEYS: Record<CloudProviderId, string> = {
  anthropic: 'shamela-reader.anthropic-api-key',
  gemini: 'shamela-reader.gemini-api-key',
};

const SUNNAH_KEY = 'shamela-reader.sunnah-api-key';

// The token that lets this tablet publish shared chapters through the proxy
// (PUT and DELETE on the Worker's /shares/, docs/plans/share-updates.md
// P3-D2). It is not a provider key, but it writes to the owner's Cloudflare
// storage, so it is an API key under CLAUDE.md's Never rule, and it is listed
// below for that reason above all: the whole-tablet transfer copies every
// `shamela-reader.` entry and skips only the names in API_KEY_STORAGE_KEYS
// when "Include my API keys" is unticked, so a token missing from that list
// would travel in every transfer. Unlike a share's key, which is content and
// travels in links, this is a credential.
const SHARE_PUBLISH_TOKEN_KEY = 'shamela-reader.share-publish-token';

// The dedicated "Gemini key for shared chapters" (docs/plans/share-updates.md
// Q32, docs/plans/share-matn-sharh.md). It is the one key that may leave this
// device by design, sealed inside a share's encrypted file, so it is never the
// owner's own Gemini key and nothing on this device translates with it:
// `getProviderKey` and `hasAnyProviderKey` do not know it. Listed below for the
// same reason as the token above.
const SHARE_READER_KEY = 'shamela-reader.share-reader-gemini-key';

/** Every localStorage entry that holds a key, for the device transfer to recognise. */
export const API_KEY_STORAGE_KEYS: readonly string[] = [
  ...Object.values(PROVIDER_KEYS),
  SUNNAH_KEY,
  SHARE_PUBLISH_TOKEN_KEY,
  SHARE_READER_KEY,
];

function read(key: string): string {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    // Private browsing, or a browser configured to block site data.
    return '';
  }
}

// Who to tell when a key changes. A badge that says whether a key is set
// ("no key yet" on Settings → Translation's provider cards and on Ḥadīth
// source) reads the store while it renders; with no way to hear of a save in
// API keys, it kept saying "no key yet" until something else re-rendered it
// (FOUND_ISSUES 105). `version` counts the changes, so React's
// useSyncExternalStore (app/useKeyChanges.ts) has a value to compare.
let version = 0;
const listeners = new Set<() => void>();

function changed(): void {
  version++;
  for (const listener of listeners) listener();
}

// A key written by another tab of the app. Registered once and never removed,
// as app/useOnline.ts does its window listeners (FOUND_ISSUES 97); guarded for
// the scripts that import this module in Node.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === null || API_KEY_STORAGE_KEYS.includes(event.key)) changed();
  });
}

function write(key: string, value: string): void {
  try {
    if (value.trim() === '') localStorage.removeItem(key);
    else localStorage.setItem(key, value.trim());
  } catch {
    // Nothing useful to do; the settings screen shows the value as unsaved.
    return;
  }
  changed();
}

export const secrets = {
  getProviderKey: (id: ProviderId) =>
    isCloudProvider(id) ? read(PROVIDER_KEYS[id]) : '',
  setProviderKey: (id: CloudProviderId, value: string) => write(PROVIDER_KEYS[id], value),
  hasProviderKey: (id: ProviderId) =>
    isCloudProvider(id) && read(PROVIDER_KEYS[id]) !== '',
  /** True once the user can translate with a cloud provider. */
  hasAnyProviderKey: () =>
    (Object.keys(PROVIDER_KEYS) as CloudProviderId[]).some(
      (id) => read(PROVIDER_KEYS[id]) !== '',
    ),
  getSunnahKey: () => read(SUNNAH_KEY),
  setSunnahKey: (value: string) => write(SUNNAH_KEY, value),
  /** The proxy publishing token, or '' when none is saved. */
  getPublishToken: () => read(SHARE_PUBLISH_TOKEN_KEY),
  setPublishToken: (value: string) => write(SHARE_PUBLISH_TOKEN_KEY, value),
  /** The Gemini key sealed into a share for its readers, or '' when none is saved. */
  getShareReaderKey: () => read(SHARE_READER_KEY),
  setShareReaderKey: (value: string) => write(SHARE_READER_KEY, value),
  /** Call `onChange` after any key is saved or cleared; returns the unsubscribe. */
  subscribe: (onChange: () => void): (() => void) => {
    listeners.add(onChange);
    return () => {
      listeners.delete(onChange);
    };
  },
  /** How many times a key has changed in this page's life. */
  version: (): number => version,
};
