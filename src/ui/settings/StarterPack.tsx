import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../app/AppContext';
import type { PackLicence, StarterPackProgress } from '../../library/starterPack';
import { formatBytes, percentOf } from '../../lib/format';
import { needsDataUrl, saveFile } from '../../lib/saveFile';
import {
  formatRelayCode,
  RELAY_AVAILABLE,
  sendViaRelay,
  type RelayProgress,
} from '../../library/relayTransfer';
import type { QulResource } from '../../types';
import { Button, ProgressBar, SettingsSection } from '../kit';

// Settings → Data → Starter pack for testers: the owner's QUL resources,
// ḥadīth collections, glossary and profiles, chosen and packed into one file
// a friend opens on a fresh install (docs/plans/tester-bundle.md, Design 2.5).
// The receiving half is ReceiveTransferScreen, which tells a pack from a
// tablet file by its first line.
//
// Shown only while Experimental features is on (the owner's answer to Q26):
// it is the owner's tool, not the testers'.
//
// What may be ticked is the pack module's rule, `packLicence`, applied here
// as the plan's Design 2.6 says: a resource "in copyright" or for "personal
// use" cannot be ticked at all (and `exportStarterPack` refuses it whatever
// is sent); one "not confirmed" starts unticked, and the owner's answers to
// Q8 and Q9 keep it that way until the owner has confirmed its terms; one
// "not needed" every install already has, so it is not offered.
//
// The module itself is loaded only when this section mounts (a dynamic
// import), so the main bundle does not carry it for everyone who never turns
// Experimental features on.
//
// The file leaves by the routes the tablet transfer has, built the same way
// (DeviceTransfer.tsx): Save to Downloads, Send through the proxy, and Send…
// where the browser's share sheet takes a gzip file. In DuckDuckGo the proxy
// comes first (CLAUDE.md trap 8): a pack is tens of megabytes, and a `data:`
// link that size can crash the tab. The owner's answer to Q14: the owner
// sends the file privately, with a relay code as the fallback.

/** As DeviceTransfer.tsx: in a WebView browser a saved file comes out empty. */
const SAVING_IS_UNRELIABLE = needsDataUrl(navigator.userAgent);

/**
 * What each status adds beside its tick, after the licence note itself. The
 * "not needed" note already says why (every install seeds it), so it adds
 * nothing.
 */
const STATUS_LINE: Record<PackLicence['status'], string> = {
  'not-needed': '',
  'not-confirmed': 'Not confirmed: tick it only once you have confirmed its terms allow giving it to others.',
  'in-copyright': 'May not go in a pack.',
  'personal-use': 'May not go in a pack.',
};

type Row = { resource: QulResource; licence: PackLicence };

export function StarterPack() {
  const { storage, glossary, profiles } = useApp();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Never pre-filled: no resource is ticked until the owner ticks it.
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [progress, setProgress] = useState<StarterPackProgress | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [relayProgress, setRelayProgress] = useState<RelayProgress | null>(null);
  const [relayCode, setRelayCode] = useState<string | null>(null);
  /** True from a tap on Send through the proxy until its upload ends (FOUND_ISSUES 79, 144). */
  const relaying = useRef(false);

  const load = useCallback(async () => {
    try {
      const { packLicence } = await import('../../library/starterPack');
      const resources = await storage.listQulResources();
      setRows(resources.map((resource) => ({ resource, licence: packLicence(resource) })));
      // A tick on a resource that is gone, or no longer allowed, is dropped.
      setTicked((before) => {
        const allowed = new Set(
          resources
            .filter((resource) => packLicence(resource).status === 'not-confirmed')
            .map((resource) => resource.id),
        );
        return new Set([...before].filter((id) => allowed.has(id)));
      });
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : String(error));
    }
  }, [storage]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggle = (id: string, on: boolean) => {
    setTicked((before) => {
      const next = new Set(before);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const create = async () => {
    setFile(null);
    setStatus(null);
    setRelayCode(null);
    setProgress({ phase: 'writing', done: 0, message: 'Starting…' });
    try {
      const { exportStarterPack } = await import('../../library/starterPack');
      const made = await exportStarterPack(storage, {
        resourceIds: [...ticked],
        // The version the build stamps, as This build shows it; the pack's
        // header carries it for the receiving screen to show, never to compare.
        appVersion: __APP_VERSION__,
        onProgress: setProgress,
      });
      setFile(made);
      setStatus(`Ready: ${formatBytes(made.size)}.`);
    } catch (error) {
      setStatus(`Could not create the pack: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setProgress(null);
    }
  };

  // Its own tap, as in DeviceTransfer.tsx: the share sheet opens only in
  // direct response to one, and packing takes long enough that the tap on
  // Create no longer counts. Chrome refuses gzip files today, so the button
  // appears only where a browser accepts it.
  const canShare =
    file !== null && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });

  const send = async () => {
    if (!file) return;
    try {
      await navigator.share({ files: [file], title: 'Ḥāshiya — starter pack' });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setStatus(`Could not open the share sheet: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const relay = async () => {
    if (!file || relaying.current) return;
    relaying.current = true;
    setStatus(null);
    setRelayCode(null);
    setRelayProgress({ done: 0, total: 1, message: 'Preparing to send…' });
    try {
      setRelayCode(await sendViaRelay(file, { onProgress: setRelayProgress }));
    } catch (error) {
      setStatus(`Could not send it: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      relaying.current = false;
      setRelayProgress(null);
    }
  };

  const save = async () => {
    if (!file) return;
    try {
      await saveFile(file, file.name);
    } catch (error) {
      setStatus(`Could not save the file: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const busy = progress !== null || relayProgress !== null;

  return (
    <SettingsSection>
      <h2 className="text-base font-semibold">Starter pack for testers</h2>
      <p className="mt-0.5 mb-4 text-sm text-muted">
        A file for a friend testing the app: the resources you tick below, your glossary and
        your translation profiles. Nothing else — no books, no cards or marks, no settings and
        never an API key. On their tablet it is <strong>added</strong>, not a replacement: a
        collection they already have is kept, glossary terms are merged by their Arabic, and
        a profile with the same id as one of yours is replaced by yours.
      </p>

      <h3 className="mb-1 text-sm font-medium">QUL resources and ḥadīth collections</h3>
      {loadError && <p className="mb-2 text-xs text-red-700">Could not read them: {loadError}</p>}
      {rows !== null && rows.length === 0 && (
        <p className="mb-2 text-sm text-muted">None on this tablet.</p>
      )}
      {rows !== null && rows.length > 0 && (
        <ul className="mb-2 space-y-2">
          {rows.map(({ resource, licence }) => {
            const offered = licence.status === 'not-confirmed';
            return (
              <li key={resource.id}>
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={offered && ticked.has(resource.id)}
                    disabled={!offered || busy}
                    onChange={(event) => toggle(resource.id, event.target.checked)}
                  />
                  <span>
                    {resource.name}{' '}
                    <span className="text-xs text-muted">
                      ({resource.entryCount.toLocaleString()}{' '}
                      {resource.entryCount === 1 ? 'entry' : 'entries'})
                    </span>
                    <span className="mt-0.5 block text-xs text-muted">
                      {licence.note}
                      {STATUS_LINE[licence.status] && ` ${STATUS_LINE[licence.status]}`}
                    </span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      <Button variant="ghost" onClick={() => void load()} disabled={busy}>
        Read the list again
      </Button>

      <ul className="mt-4 mb-4 list-disc space-y-1 pl-5 text-sm">
        <li>
          {glossary.length.toLocaleString()} glossary {glossary.length === 1 ? 'term' : 'terms'}
        </li>
        <li>
          {profiles.length.toLocaleString()} translation {profiles.length === 1 ? 'profile' : 'profiles'},
          as they are
        </li>
      </ul>
      <p className="mb-2 text-xs text-muted">
        A friend has only a Gemini key, so make a “Tester (Gemini)” profile before you create
        the pack.
      </p>
      <p className="mb-4 text-xs text-muted">
        On a tablet that already has cards, the merged glossary and any profile replaced make
        those cards show as stale, as editing them here does. A fresh install has none.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={() => void create()} disabled={busy || rows === null}>
          {file ? 'Create it again' : 'Create the starter pack'}
        </Button>
        {file && RELAY_AVAILABLE && (
          <Button
            variant={SAVING_IS_UNRELIABLE ? 'primary' : 'default'}
            onClick={() => void relay()}
            disabled={busy}
          >
            Send through the proxy
          </Button>
        )}
        {file && canShare && (
          <Button variant="primary" onClick={() => void send()} disabled={busy}>
            Send…
          </Button>
        )}
        {file && (
          <Button
            variant={canShare || SAVING_IS_UNRELIABLE ? 'default' : 'primary'}
            onClick={() => void save()}
            disabled={busy}
          >
            Save to Downloads
          </Button>
        )}
      </div>

      {/* The export knows no total until it has read every row, so its
          progress is the message alone. */}
      {progress && (
        <p className="mt-4 rounded-md border border-rule bg-parchment p-3 text-xs text-muted">
          {progress.message}
        </p>
      )}

      {relayProgress && (
        <div className="mt-4 rounded-md border border-rule bg-parchment p-3">
          <p className="mb-2 text-xs text-muted">{relayProgress.message}</p>
          <ProgressBar percent={percentOf(relayProgress.done, relayProgress.total)} />
        </div>
      )}

      {relayCode && (
        <div className="mt-4 rounded-md border border-accent/40 bg-parchment p-4">
          <p className="mb-2 text-sm">
            On your friend’s tablet, open <strong>Have a starter pack? Open it</strong> (or
            Receive on this tablet) and enter:
          </p>
          <p className="mb-2 font-mono text-2xl tracking-wider" data-testid="relay-code">
            {formatRelayCode(relayCode)}
          </p>
          <p className="text-xs text-muted">
            Kept on your proxy for an hour, encrypted with this code, then deleted. Nobody
            without the code can read it.
          </p>
        </div>
      )}

      {file && SAVING_IS_UNRELIABLE && !relayCode && (
        <p className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          This browser cannot save a file this size to Downloads — it comes out empty.{' '}
          {RELAY_AVAILABLE
            ? 'Use Send through the proxy instead.'
            : 'This build has no proxy configured, so open the app in Chrome to create it.'}
        </p>
      )}

      {status && <p className="mt-3 text-xs text-muted">{status}</p>}

      <p className="mt-3 text-xs text-muted">
        Send it privately — Signal, WhatsApp, or a Drive link shared with that person only —
        and ask them not to pass it on. Giving a copy to a few friends is still giving it
        away, which is why each resource’s terms decide what may be ticked. Never commit the
        file to the repository.
      </p>
    </SettingsSection>
  );
}
