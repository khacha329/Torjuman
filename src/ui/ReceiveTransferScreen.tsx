import { useEffect, useRef, useState } from 'react';
import { useApp } from '../app/AppContext';
import { navigate } from '../app/router';
import {
  inspectDeviceFile,
  restoreDevice,
  roomFor,
  type DeviceTransferProgress,
  type DeviceTransferSummary,
} from '../library/deviceTransfer';
import { discardIncomingTransfer, takeIncomingTransfer } from '../library/incomingTransfer';
import {
  forgetRelay,
  parseRelayCode,
  RELAY_AVAILABLE,
  receiveViaRelay,
  type RelayProgress,
} from '../library/relayTransfer';
import { describeRestore, describeWorkBundle, readWorkBackup } from '../library/workBackup';
import type { StarterPackSummary } from '../library/starterPack';
import type { WorkBundle, WorkRestoreReport } from '../platform/storage/StorageAdapter';
import { Button, inputClass, TopBar, ProgressBar } from './kit';
import { formatBytes, percentOf } from '../lib/format';

// The receiving half of moving to another tablet.
//
// Three steps, and the order is the safety: read the whole file and prove it
// is complete (nothing written), show what it holds and what it will replace,
// and only on an explicit yes empty this tablet and restore. See
// src/library/deviceTransfer.ts.
//
// A work backup arrives here too, since lane C gave it the proxy and the share
// sheet (Settings → Work backup). It is told apart by its bytes
// (library/workBackup.ts), shown with what it holds, and on a yes restored as
// Settings restores one: added to this tablet's work, nothing here emptied.
//
// A starter pack arrives here too (docs/plans/tester-bundle.md, Design 2.9):
// from onboarding's "Have a starter pack? Open it", the share sheet or a relay
// code. It is told apart from a tablet file by its first line, read through
// the pack's own two passes (library/starterPack.ts), shown with what it adds
// and what it keeps, and on a yes merged: nothing here is emptied. The pack
// module is imported only when a file arrives, so the main bundle does not
// carry it. After it, Continue goes to the Library, where the key and
// catalog gates run if this is a fresh install: a pack brings no setup flags.

/** The stores worth naming in the summary, in the order a reader thinks of them. */
const LABELS: [store: string, one: string, many: string][] = [
  ['books', 'book', 'books'],
  ['blocks', 'paragraph of text', 'paragraphs of text'],
  ['cards', 'translation card', 'translation cards'],
  ['explanationCards', 'sources or explanation card', 'sources and explanation cards'],
  ['sharhCards', 'commentary card', 'commentary cards'],
  ['marks', 'mark or note', 'marks and notes'],
  ['glossary', 'glossary entry', 'glossary entries'],
  ['qulResources', 'QUL resource', 'QUL resources'],
  ['qulEntries', 'QUL entry', 'QUL entries'],
  ['narratorProfiles', 'narrator profile', 'narrator profiles'],
  ['biographyEntries', 'biography entry', 'biography entries'],
  ['dictionaryEntries', 'dictionary entry', 'dictionary entries'],
  ['positions', 'reading position', 'reading positions'],
];

/** `relayCode` when the file came through the proxy, so the copy there can be removed. */
type State =
  | { step: 'choose' }
  | { step: 'fetching'; progress: RelayProgress | null }
  | { step: 'checking'; progress: DeviceTransferProgress | null }
  | { step: 'confirm'; file: File; summary: DeviceTransferSummary; relayCode?: string }
  | { step: 'confirm-work'; bundle: WorkBundle; relayCode?: string }
  | { step: 'restoring'; progress: DeviceTransferProgress | null }
  | { step: 'restored-work'; message: string }
  | { step: 'confirm-pack'; file: File; summary: StarterPackSummary; cardsHere: number; relayCode?: string }
  | { step: 'importing-pack'; progress: DeviceTransferProgress | null }
  | { step: 'imported-pack'; summary: StarterPackSummary; note: string }
  | { step: 'failed'; message: string };

export function ReceiveTransferScreen({ shared }: { shared: boolean }) {
  const { storage, reload } = useApp();
  const [state, setState] = useState<State>(
    shared ? { step: 'checking', progress: null } : { step: 'choose' },
  );
  const [booksHere, setBooksHere] = useState<number | null>(null);
  const [typedCode, setTypedCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void storage.listBooks().then((books) => setBooksHere(books.length));
  }, [storage]);

  const check = async (file: File, relayCode?: string) => {
    setState({ step: 'checking', progress: null });
    try {
      const bundle = await readWorkBackup(file);
      if (bundle) {
        setState({ step: 'confirm-work', bundle, relayCode });
        return;
      }
      const pack = await import('../library/starterPack');
      if (await pack.isStarterPack(file)) {
        // Its progress has no total until the end marker is read, so the bar
        // stays empty and the message moves.
        const summary = await pack.inspectStarterPack(file, storage, (progress) =>
          setState({ step: 'checking', progress: { phase: 'checking', done: progress.done, total: 0, message: progress.message } }),
        );
        if (summary.room) throw new Error(summary.room);
        // Cards and quick translations are the rows whose cache keys a merged
        // glossary or a replaced profile changes (R9; trap 5).
        const cardsHere = (await storage.countStoreRows('cards')) + (await storage.countStoreRows('quickTranslations'));
        setState({ step: 'confirm-pack', file, summary, cardsHere, relayCode });
        return;
      }
      const summary = await inspectDeviceFile(file, storage, (progress) =>
        setState({ step: 'checking', progress }),
      );
      const noRoom = await roomFor(summary);
      if (noRoom) throw new Error(noRoom);
      setState({ step: 'confirm', file, summary, relayCode });
    } catch (error) {
      setState({ step: 'failed', message: error instanceof Error ? error.message : String(error) });
    }
  };

  // A file shared into the app is waiting in the cache; pick it up once.
  const sharedTaken = useRef(false);
  useEffect(() => {
    if (!shared || sharedTaken.current) return;
    sharedTaken.current = true;
    void takeIncomingTransfer().then((file) => {
      if (file) void check(file);
      else
        setState({
          step: 'failed',
          message: 'The shared file did not reach the app. Open it from here instead.',
        });
    });
  }, [shared]);

  const fetchByCode = async () => {
    const code = parseRelayCode(typedCode);
    if (!code) {
      setCodeError('A code is 16 letters and digits, like 7KQ2-9XMD-4TPA-RW3H.');
      return;
    }
    setCodeError(null);
    setState({ step: 'fetching', progress: null });
    try {
      const file = await receiveViaRelay(code, {
        onProgress: (progress) => setState({ step: 'fetching', progress }),
      });
      await check(file, code);
    } catch (error) {
      setState({ step: 'failed', message: error instanceof Error ? error.message : String(error) });
    }
  };

  const restore = async (file: File, relayCode?: string) => {
    setState({ step: 'restoring', progress: null });
    try {
      await restoreDevice(file, storage, {
        onProgress: (progress) => setState({ step: 'restoring', progress }),
      });
      await discardIncomingTransfer();
      // The relayed copy has done its job; it would expire within the hour,
      // but there is no reason to leave it that long.
      if (relayCode) await forgetRelay(relayCode);
      // A full reload, not a re-render: every screen holds state read from the
      // database that was just replaced, and the setup flags have changed.
      window.location.replace(import.meta.env.BASE_URL);
    } catch (error) {
      setState({
        step: 'failed',
        message:
          `The restore stopped part way: ${error instanceof Error ? error.message : String(error)} ` +
          'This tablet is now incomplete. The other tablet still has everything — try again with the same file.',
      });
    }
  };

  const restoreWork = async (bundle: WorkBundle, relayCode?: string) => {
    setState({ step: 'restoring', progress: null });
    let report: WorkRestoreReport;
    try {
      report = await storage.importWork(bundle);
    } catch (error) {
      setState({
        step: 'failed',
        message:
          `The restore stopped part way: ${error instanceof Error ? error.message : String(error)} ` +
          'Nothing on this tablet was removed. Restoring the same backup again is safe.',
      });
      return;
    }
    // The work is in. What follows only tidies up, so a failure here is said
    // beside the result, not as a restore that stopped.
    let note = '';
    try {
      await reload();
      await discardIncomingTransfer();
      if (relayCode) await forgetRelay(relayCode);
    } catch (error) {
      note = ` The app could not refresh afterwards (${error instanceof Error ? error.message : String(error)}); reopen it to see the work.`;
    }
    setState({ step: 'restored-work', message: describeRestore(report) + note });
  };

  const importPack = async (file: File, total: number, relayCode?: string) => {
    setState({ step: 'importing-pack', progress: null });
    let summary: StarterPackSummary;
    try {
      const { importStarterPack } = await import('../library/starterPack');
      summary = await importStarterPack(file, storage, (progress) =>
        setState({ step: 'importing-pack', progress: { phase: 'restoring', done: progress.done, total, message: progress.message } }),
      );
    } catch (error) {
      setState({
        step: 'failed',
        message:
          `The starter pack stopped part way: ${error instanceof Error ? error.message : String(error)} ` +
          'Nothing on this tablet was removed. Opening the same pack again is safe: a resource already added is kept, ' +
          'one left unfinished starts again, and the glossary terms already merged stay as they are.',
      });
      return;
    }
    // Reloaded, not re-rendered, so the app's state holds the new glossary and
    // profiles, and `loadAll`'s profile migration runs on the pack's profiles
    // (a missing provider filled, a retired model moved on). What follows only
    // tidies up, so a failure is said beside the result.
    let note = '';
    try {
      await reload();
      await discardIncomingTransfer();
      if (relayCode) await forgetRelay(relayCode);
    } catch (error) {
      note = ` The app could not refresh afterwards (${error instanceof Error ? error.message : String(error)}); reopen it to see the glossary and profiles.`;
    }
    setState({ step: 'imported-pack', summary, note });
  };

  const cancel = async () => {
    await discardIncomingTransfer();
    navigate({ name: 'library' });
  };

  const progress =
    state.step === 'checking' || state.step === 'restoring' || state.step === 'fetching' || state.step === 'importing-pack'
      ? state.progress
      : null;

  return (
    <div dir="ltr" className="ltr-isolate flex h-full flex-col">
      <TopBar title="Receive from another tablet">
        {/* Nothing to cancel once a pack is in: Continue is the way on. */}
        {state.step !== 'restoring' && state.step !== 'importing-pack' && state.step !== 'imported-pack' && (
          <Button variant="ghost" onClick={() => void cancel()}>
            Cancel
          </Button>
        )}
      </TopBar>

      <main className="mx-auto w-full max-w-lg flex-1 overflow-auto p-6">
        {state.step === 'choose' && (
          <section className="rounded-lg border border-rule bg-white p-5">
            <p className="mb-4 text-sm text-muted">
              On the other tablet, open <strong>Settings → Data → Move to another tablet</strong>,
              create the transfer file and send it here — with Quick Share, a cable or
              Drive. Then open it below, or share it straight to this app.
            </p>
            <p className="mb-4 text-sm text-muted">
              A work backup from <strong>Settings → Data → Work backup</strong> is received the
              same way. It is added to this tablet's work rather than replacing it.
            </p>
            <p className="mb-4 text-sm text-muted">
              So is a <strong>starter pack</strong> someone made for you: resources, a glossary
              and translation profiles, added to this tablet.
            </p>
            <Button variant="primary" onClick={() => fileRef.current?.click()}>
              Open the transfer file
            </Button>
            <input
              ref={fileRef}
              type="file"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void check(file);
                event.target.value = '';
              }}
            />

            {RELAY_AVAILABLE && (
              <form
                className="mt-5 border-t border-rule pt-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  void fetchByCode();
                }}
              >
                <label className="mb-1 block text-sm font-medium" htmlFor="relay-code">
                  Sent through the proxy? Enter the code
                </label>
                <div className="flex flex-wrap gap-2">
                  <input
                    id="relay-code"
                    className={`${inputClass} flex-1 font-mono uppercase tracking-wider`}
                    value={typedCode}
                    onChange={(event) => setTypedCode(event.target.value)}
                    placeholder="XXXX-XXXX-XXXX-XXXX"
                    autoCapitalize="characters"
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <Button type="submit">Fetch it</Button>
                </div>
                {codeError && <p className="mt-2 text-xs text-red-700">{codeError}</p>}
              </form>
            )}
          </section>
        )}

        {(state.step === 'fetching' ||
          state.step === 'checking' ||
          state.step === 'restoring' ||
          state.step === 'importing-pack') && (
          <section className="rounded-lg border border-rule bg-white p-5">
            <p className="mb-2 text-sm">
              {state.step === 'fetching'
                ? 'Fetching the transfer from your proxy. Nothing on this tablet is changed yet.'
                : state.step === 'checking'
                  ? 'Checking the file is complete. Nothing on this tablet is changed yet.'
                  : state.step === 'importing-pack'
                    ? 'Adding the starter pack. Keep the app open until it finishes.'
                    : 'Restoring. Keep the app open until it finishes.'}
            </p>
            <p className="mb-2 text-xs text-muted">{progress?.message ?? 'Starting…'}</p>
            <ProgressBar
              percent={progress ? percentOf(progress.done, progress.total) : 0}
            />
          </section>
        )}

        {state.step === 'confirm' && (
          <section className="rounded-lg border border-rule bg-white p-5">
            <h2 className="mb-1 font-medium">The file is complete</h2>
            <p className="mb-3 text-xs text-muted">
              Made {new Date(state.summary.exportedAt).toLocaleString()}
            </p>
            <ul className="mb-4 space-y-0.5 text-sm">
              {LABELS.filter(([store]) => (state.summary.counts[store] ?? 0) > 0).map(
                ([store, one, many]) => (
                  <li key={store}>
                    {state.summary.counts[store].toLocaleString()}{' '}
                    {state.summary.counts[store] === 1 ? one : many}
                  </li>
                ),
              )}
              <li>
                {state.summary.includesApiKeys
                  ? 'Your API keys'
                  : 'No API keys — you will enter them again here'}
              </li>
            </ul>

            <p className="mb-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              {booksHere
                ? `Everything on this tablet — its ${booksHere.toLocaleString()} book(s) and all its work — will be replaced by the contents of this file.`
                : 'Everything on this tablet will be replaced by the contents of this file.'}{' '}
              This cannot be undone here.
            </p>

            <div className="flex flex-wrap gap-2">
              <Button variant="danger" onClick={() => void restore(state.file, state.relayCode)}>
                Replace this tablet
              </Button>
              <Button onClick={() => void cancel()}>Cancel</Button>
            </div>
          </section>
        )}

        {state.step === 'confirm-work' && (
          <section className="rounded-lg border border-rule bg-white p-5">
            <h2 className="mb-1 font-medium">A work backup</h2>
            <p className="mb-3 text-xs text-muted">
              Made {new Date(state.bundle.exportedAt).toLocaleString()}
            </p>
            <p className="mb-4 text-sm">{describeWorkBundle(state.bundle)}.</p>
            <p className="mb-4 rounded-md border border-rule bg-parchment p-3 text-sm">
              It is added to this tablet's work; nothing here is removed. Where both have the
              same card, mark or entry, the backup's copy is kept, and this tablet takes the
              backup's settings.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                onClick={() => void restoreWork(state.bundle, state.relayCode)}
              >
                Restore this work
              </Button>
              <Button onClick={() => void cancel()}>Cancel</Button>
            </div>
          </section>
        )}

        {state.step === 'confirm-pack' && (
          <PackConfirm
            summary={state.summary}
            cardsHere={state.cardsHere}
            onImport={() => void importPack(state.file, state.summary.totalRows, state.relayCode)}
            onCancel={() => void cancel()}
          />
        )}

        {state.step === 'imported-pack' && (
          <section className="rounded-lg border border-rule bg-white p-5">
            <h2 className="mb-2 font-medium">The starter pack is in</h2>
            <p className="mb-4 text-sm">
              {packOutcome(state.summary)}
              {state.note}
            </p>
            <p className="mb-4 text-sm text-muted">
              {/* Worded to hold either way: a new tablet opens the pack from
                  onboarding and still has its setup ahead, while one already
                  set up reaches this screen through Settings → Data → Receive
                  on this tablet and has none. The button goes to the Library
                  in both cases, and the App's gates decide what comes next. */}
              On a new tablet, setup goes on from here: your own API key, then books from the catalog. On one
              already set up, this goes back to the library.
            </p>
            <Button variant="primary" onClick={() => navigate({ name: 'library' })}>
              Continue
            </Button>
          </section>
        )}

        {state.step === 'restored-work' && (
          <section className="rounded-lg border border-rule bg-white p-5">
            <p className="mb-4 text-sm">{state.message}</p>
            <Button variant="primary" onClick={() => navigate({ name: 'library' })}>
              Back to the library
            </Button>
          </section>
        )}

        {state.step === 'failed' && (
          <section className="rounded-lg border border-rule bg-white p-5">
            <p className="mb-4 text-sm text-red-700">{state.message}</p>
            <Button onClick={() => setState({ step: 'choose' })}>Choose a file</Button>
          </section>
        )}
      </main>
    </div>
  );
}

/** "2 resources added, 1 kept …; 3 glossary terms added, 1 updated; translation profiles: 1 added, 1 replaced." */
function packOutcome(summary: StarterPackSummary): string {
  const added = summary.resources.filter((resource) => resource.action === 'add').length;
  const kept = summary.resources.length - added;
  return (
    `${added} ${added === 1 ? 'resource' : 'resources'} added` +
    (kept > 0 ? `, ${kept} kept as this tablet had ${kept === 1 ? 'it' : 'them'}` : '') +
    `; ${summary.glossary.added} glossary ${summary.glossary.added === 1 ? 'term' : 'terms'} added, ` +
    `${summary.glossary.updated} updated; translation profiles: ${summary.profiles.added.length} added, ` +
    `${summary.profiles.replaced.length} replaced.`
  );
}

/**
 * What a starter pack will do here, before anything is written: the plan's
 * confirm screen (Design 2.4, 2.9). Every replacement is named, since a
 * merge that changes something the friend made should not be a surprise.
 */
function PackConfirm({
  summary,
  cardsHere,
  onImport,
  onCancel,
}: {
  summary: StarterPackSummary;
  cardsHere: number;
  onImport: () => void;
  onCancel: () => void;
}) {
  const adds = summary.resources.filter((resource) => resource.action === 'add');
  const keeps = summary.resources.filter((resource) => resource.action === 'keep');
  const { glossary, profiles } = summary;
  // The glossary hash and the profile's id and version are inputs of every
  // card's cache key (trap 5), so either change makes this tablet's existing
  // cards show as stale (R9). Said only when both are true.
  const changesKeys = glossary.added + glossary.updated > 0 || profiles.replaced.length > 0;

  return (
    <section className="rounded-lg border border-rule bg-white p-5">
      <h2 className="mb-1 font-medium">A starter pack</h2>
      <p className="mb-3 text-xs text-muted">
        Made {new Date(summary.exportedAt).toLocaleString()}
        {summary.appVersion ? ` with version ${summary.appVersion}` : ''}
      </p>

      {adds.length > 0 && (
        <>
          <p className="mb-1 text-sm font-medium">Adds</p>
          <ul className="mb-3 list-disc space-y-0.5 pl-5 text-sm">
            {adds.map((resource) => (
              <li key={resource.id}>
                {resource.name}{' '}
                <span className="text-xs text-muted">
                  ({resource.entryCount.toLocaleString()} {resource.entryCount === 1 ? 'entry' : 'entries'})
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {keeps.length > 0 && (
        <>
          <p className="mb-1 text-sm font-medium">Keeps what this tablet already has</p>
          <ul className="mb-3 list-disc space-y-0.5 pl-5 text-sm">
            {keeps.map((resource) => (
              <li key={resource.id}>
                {resource.keeps?.name ?? resource.name}{' '}
                <span className="text-xs text-muted">(the pack’s copy is skipped)</span>
              </li>
            ))}
          </ul>
        </>
      )}

      <ul className="mb-3 list-disc space-y-0.5 pl-5 text-sm">
        <li>
          Glossary: {glossary.added.toLocaleString()} {glossary.added === 1 ? 'term' : 'terms'} added,{' '}
          {glossary.updated.toLocaleString()} updated
          {glossary.skipped > 0 ? `, ${glossary.skipped.toLocaleString()} skipped (no Arabic or English)` : ''}
        </li>
        {profiles.added.map((profile) => (
          <li key={profile.id}>Translation profile “{profile.name}” added</li>
        ))}
        {profiles.replaced.map((profile) => (
          <li key={profile.id}>
            Your translation profile “{profile.name}” is replaced by the pack’s “{profile.packName}”
          </li>
        ))}
      </ul>

      <p className="mb-3 text-xs text-muted">
        {formatBytes(summary.fileBytes)} file, about {formatBytes(summary.uncompressedBytes)} once
        added.
      </p>

      {changesKeys && cardsHere > 0 && (
        <p className="mb-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          This tablet has {cardsHere.toLocaleString()} saved{' '}
          {cardsHere === 1 ? 'translation' : 'translations'}. Once the glossary or a profile
          changes, those made before show as stale and offer to translate again.
        </p>
      )}

      <p className="mb-4 rounded-md border border-rule bg-parchment p-3 text-sm">
        It is added to this tablet; nothing here is removed. Books are not in it: add them from
        the catalog afterwards.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={onImport}>
          Add to this tablet
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </section>
  );
}
