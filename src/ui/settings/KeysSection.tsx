import { useState } from 'react';
import { useApp } from '../../app/AppContext';
import { PROXY_URL } from '../../platform/http/proxyUrl';
import { secrets } from '../../services/secrets';
import { allProviders, modelLabel, providerFor } from '../../translation/providers/registry';
import type { CloudProviderId } from '../../types';
import { Button, inputClass } from '../kit';
import { Section } from './Section';

// Settings → API keys: one field per cloud provider and the sunnah.com key.
// On a build with a proxy the publishing token has a section of its own,
// "Publishing chapters", folded by default (`PublishingSection`), so a
// student setting up their keys does not meet a field only the owner uses
// (the owner's answer of 2026-12-14, question 4). `TestState`,
// `ProviderKeyField` and `SunnahKeyField` are this section's own parts,
// moved verbatim from SettingsScreen.tsx in restructure Phase 5 step 5d4
// (docs/refactor/plans/phase5-big-ui-files.md); `PublishTokenField` was added
// by the shared-chapters plan's step 12 (docs/plans/share-updates.md, P3-D2),
// and `ShareReaderKeyField` by docs/plans/share-matn-sharh.md, PR 1.

export function KeysSection() {
  return (
    <Section
      title="API keys"
      description="Both providers are bring-your-own-key. Keys are stored per provider, so you can hold both and switch freely."
    >
      <div className="space-y-5">
        {allProviders().map((provider) => (
          <ProviderKeyField key={provider.id} providerId={provider.id} />
        ))}
        <SunnahKeyField />

        <div className="rounded-md border border-notice-edge bg-notice p-3 text-xs text-notice-ink">
          <strong>Where these are kept.</strong> Keys are stored in this browser's
          localStorage on this device. That is readable by anything with access to this
          browser profile, and it is deliberately excluded from the backup file so a backup
          you copy around never carries a billable key. No key is ever built into the app.
          When it is packaged for Android these move into encrypted preferences.
        </div>
      </div>
    </Section>
  );
}

/**
 * Settings → Publishing chapters: the publishing token, and the Gemini key a
 * share may carry for its readers. Only a build with a proxy can publish
 * through one; elsewhere the section would hold two values nothing reads, so it
 * is not there. SettingsScreen wraps it folded.
 */
export function PublishingSection() {
  if (!PROXY_URL) return null;
  return (
    <Section
      title="Publishing chapters"
      description="Only for publishing shared chapters from this tablet through the proxy. Reading a shared chapter needs nothing here."
    >
      <div className="space-y-5">
        <PublishTokenField />
        <ShareReaderKeyField />
      </div>
    </Section>
  );
}

type TestState = 'idle' | 'testing' | 'valid' | 'invalid' | 'error';

function ProviderKeyField({ providerId }: { providerId: CloudProviderId }) {
  const provider = providerFor(providerId);
  const { profiles } = useApp();
  const [value, setValue] = useState(() => secrets.getProviderKey(providerId));
  const [state, setState] = useState<TestState>('idle');
  const [message, setMessage] = useState<string | null>(null);
  // Of the models this app is set to use on this provider, those the key's
  // own model list leaves out (lane B2). Shown under "Key works".
  const [unusable, setUnusable] = useState<string[]>([]);
  // The configured models: every one offered (the fallback chain runs
  // through them) and any a profile is pinned to.
  const configuredModels = [
    ...provider.availableModels.map((model) => model.id),
    ...profiles.filter((profile) => profile.providerId === providerId).map((profile) => profile.model),
  ];

  const save = () => {
    secrets.setProviderKey(providerId, value);
    setState('idle');
    setMessage('Saved.');
    setTimeout(() => setMessage(null), 1800);
  };

  // Users mis-paste keys constantly, and a silent failure at translation time
  // is a bad first experience. This checks before it matters.
  const test = async () => {
    secrets.setProviderKey(providerId, value);
    setState('testing');
    setMessage(null);
    setUnusable([]);
    try {
      const check = await provider.validateKey(value, configuredModels);
      setState(check.valid ? 'valid' : 'invalid');
      setUnusable(check.unusableModels);
    } catch (error) {
      setState('error');
      setMessage(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <div className="rounded-md border border-rule p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">{provider.displayName}</span>
        <span
          className={`rounded-full px-1.5 py-0.5 text-[10px] ${
            provider.isFree ? 'bg-ok-strong text-ok-ink' : 'bg-accent/15 text-accent'
          }`}
        >
          {provider.isFree ? 'free' : 'paid'}
        </span>
        <a
          href={provider.keyHelpUrl}
          target="_blank"
          rel="noreferrer"
          className="ml-auto text-xs text-accent underline"
        >
          Get a key →
        </a>
      </div>

      <input
        className={inputClass}
        dir="ltr"
        type="password"
        autoComplete="off"
        placeholder={provider.keyPlaceholder}
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
          setState('idle');
        }}
      />

      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        <Button onClick={save}>Save</Button>
        <Button onClick={() => void test()} disabled={!value.trim() || state === 'testing'}>
          {state === 'testing' ? 'Testing…' : 'Test key'}
        </Button>
        {state === 'valid' && (
          <span className="rounded bg-ok px-2 py-1 text-ok-ink-mid">
            ✓ Key works
          </span>
        )}
        {state === 'invalid' && (
          <span className="rounded bg-danger px-2 py-1 text-danger-ink-mid">
            ✕ Rejected — check you copied the whole key
          </span>
        )}
        {/* The mapped message already says what happened ("Could not reach
            api.anthropic.com…", or a server error since FOUND_ISSUES 58), so
            it is not prefixed with "Could not reach Claude:" (FOUND_ISSUES 59). */}
        {state === 'error' && (
          <span className="rounded bg-notice px-2 py-1 text-notice-ink">
            Key not checked: {message}
          </span>
        )}
        {message && state === 'idle' && <span className="text-muted">{message}</span>}
      </div>

      {state === 'valid' && unusable.length > 0 && (
        <p className="mt-2 rounded bg-notice px-2 py-1 text-xs text-notice-ink">
          This key’s model list does not include{' '}
          {unusable.map((model) => `${modelLabel(providerId, model)} (${model})`).join(', ')}.
          {provider.displayName} is likely to refuse them: a profile on one fails with that reason, and
          the fallback moves past one that refuses.
        </p>
      )}
    </div>
  );
}

function SunnahKeyField() {
  const [value, setValue] = useState(() => secrets.getSunnahKey());
  const [saved, setSaved] = useState(false);

  return (
    <div className="rounded-md border border-rule p-3">
      <div className="mb-2 flex items-center gap-2">
        <span className="text-sm font-medium">sunnah.com</span>
        <span className="text-[10px] text-muted">optional</span>
      </div>
      <input
        className={inputClass}
        dir="ltr"
        type="password"
        autoComplete="off"
        value={value}
        onChange={(event) => setValue(event.target.value)}
      />
      <p className="mt-1 text-xs text-muted">
        Without it, hadith segments show the Arabic and an explicit note that no verified
        English translation was retrieved.
      </p>
      <div className="mt-2 flex items-center gap-2">
        <Button
          onClick={() => {
            secrets.setSunnahKey(value);
            setSaved(true);
            setTimeout(() => setSaved(false), 1800);
          }}
        >
          Save
        </Button>
        {saved && <span className="text-xs text-muted">Saved.</span>}
      </div>
    </div>
  );
}

/**
 * 32 random bytes in base64url: 256 bits, so guessing it is hopeless, and in
 * characters a shell, wrangler's prompt and a password field all take as they
 * are. crypto.getRandomValues exists outside a secure context too (plain-HTTP
 * LAN dev, trap 9), unlike crypto.subtle.
 */
function newPublishToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// The publishing token: what the Worker's SHARE_PUBLISH_TOKEN secret is set
// to, so this tablet can publish, update and withdraw shared chapters through
// the proxy. Generate fills the field and shows the value once, readable, for
// the owner to copy into `wrangler secret put` on the PC; it is saved only by
// Save, so pressing Generate by mistake never replaces a token the Worker
// already has. The token is read and written only through services/secrets.
function PublishTokenField() {
  const [value, setValue] = useState(() => secrets.getPublishToken());
  const [saved, setSaved] = useState(false);
  // The value Generate made, shown in clear until the field changes or is
  // saved. Nowhere else does the token appear on screen.
  const [generated, setGenerated] = useState<string | null>(null);
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle');

  const generate = () => {
    const token = newPublishToken();
    setValue(token);
    setGenerated(token);
    setCopy('idle');
    setSaved(false);
  };

  const copyGenerated = async () => {
    if (!generated) return;
    try {
      await navigator.clipboard.writeText(generated);
      setCopy('copied');
    } catch {
      // No clipboard outside a secure context, or the browser refused; the
      // value is on screen to select by hand.
      setCopy('failed');
    }
  };

  return (
    <div className="rounded-md border border-rule p-3">
      <div className="mb-2 flex items-center gap-2">
        <span className="text-sm font-medium">Publishing token</span>
        <span className="text-[10px] text-muted">optional</span>
      </div>
      <input
        className={inputClass}
        dir="ltr"
        type="password"
        autoComplete="off"
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
          setGenerated(null);
          setSaved(false);
        }}
      />
      <p className="mt-1 text-xs text-muted">
        Lets this tablet publish shared chapters through the proxy, without the PC. It must be
        the same value as the proxy's SHARE_PUBLISH_TOKEN secret. Like the keys above, it is
        never in a backup, and a whole-tablet transfer carries it only when you tick "Include my
        API keys".
      </p>
      {generated && (
        <div className="mt-2 rounded bg-notice p-2 text-xs text-notice-ink">
          <p>
            A new token, not saved yet. Copy it now: once saved it is shown only as dots. Set it on
            the proxy from the PC with{' '}
            <code dir="ltr">npx wrangler secret put SHARE_PUBLISH_TOKEN --config proxy/wrangler.toml</code>{' '}
            (and <code dir="ltr">--env staging</code> for staging, with a different token), then press
            Save here.
          </p>
          <code dir="ltr" className="mt-1 block select-all break-all">
            {generated}
          </code>
          <div className="mt-1 flex items-center gap-2">
            <Button onClick={() => void copyGenerated()}>Copy</Button>
            {copy === 'copied' && <span>Copied.</span>}
            {copy === 'failed' && <span>Could not copy. Select the token above instead.</span>}
          </div>
        </div>
      )}
      <div className="mt-2 flex items-center gap-2">
        <Button
          onClick={() => {
            secrets.setPublishToken(value);
            setGenerated(null);
            setSaved(true);
            setTimeout(() => setSaved(false), 1800);
          }}
        >
          Save
        </Button>
        <Button onClick={generate}>Generate</Button>
        {saved && <span className="text-xs text-muted">Saved.</span>}
      </div>
    </div>
  );
}

// The dedicated Gemini key sealed into a share so that its readers can
// translate (docs/plans/share-updates.md, Q32). Kept apart from the Gemini key
// above because anyone with the link can read it: this app never translates
// with it, and it can be limited or replaced at Google without touching the
// owner's own.
function ShareReaderKeyField() {
  const [value, setValue] = useState(() => secrets.getShareReaderKey());
  const [saved, setSaved] = useState(false);

  return (
    <div className="rounded-md border border-rule p-3">
      <div className="mb-2 flex items-center gap-2">
        <span className="text-sm font-medium">Gemini key for shared chapters</span>
        <span className="text-[10px] text-muted">optional</span>
      </div>
      <input
        className={inputClass}
        dir="ltr"
        type="password"
        autoComplete="off"
        aria-label="Gemini key for shared chapters"
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
          setSaved(false);
        }}
      />
      <p className="mt-1 text-xs text-muted">
        For letting readers of a share translate. Anyone with such a link can find this key, so do
        not use your own: make a separate one, in a Google project of its own, with a low limit set
        at Google. This app never translates with it. It is never in a backup, and a whole-tablet
        transfer carries it only when you tick "Include my API keys".
      </p>
      <div className="mt-2 flex items-center gap-2">
        <Button
          onClick={() => {
            secrets.setShareReaderKey(value);
            setSaved(true);
            setTimeout(() => setSaved(false), 1800);
          }}
        >
          Save
        </Button>
        {saved && <span className="text-xs text-muted">Saved.</span>}
      </div>
    </div>
  );
}
