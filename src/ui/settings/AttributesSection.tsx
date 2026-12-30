import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../app/AppContext';
import { AttributesFormatError, commitAttributes, inspectAttributes, type AttributesInspection } from '../../qul/attributes';
import { loadQuranIndex } from '../../quran/quranIndex';
import { formatBytes } from '../../lib/format';
import type { QulResource } from '../../types';
import { Button, Spinner, SettingsSection } from '../kit';

// Settings → Allah's attributes: the private file of Yunus Blum's cards
// (docs/plans/attributes.md). What the file holds is shown before anything is
// written, as in the QUL and ḥadīth sections beside it.

export function AttributesSection() {
  const { storage } = useApp();
  const [installed, setInstalled] = useState<QulResource | null>(null);
  const [pending, setPending] = useState<AttributesInspection | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    setInstalled((await storage.listQulResources()).find((resource) => resource.kind === 'attributes') ?? null);
  }, [storage]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : String(caught);
      setError(caught instanceof AttributesFormatError ? message : `That did not work: ${message}`);
    } finally {
      setBusy(false);
    }
  };

  const inspect = (file: File) =>
    run(async () => {
      setPending(null);
      setPending(inspectAttributes(await file.text(), file.name, file.size, await loadQuranIndex()));
    });

  const commit = (inspection: AttributesInspection) =>
    run(async () => {
      await commitAttributes(storage, inspection);
      setPending(null);
      await refresh();
    });

  const remove = (resource: QulResource) => {
    if (!window.confirm('Remove the attributes from this device? The file you imported them from is not touched.')) return;
    void run(async () => {
      await storage.deleteQulResource(resource.id);
      await refresh();
    });
  };

  return (
    <SettingsSection>
      <h2 className="text-base font-semibold">Allah’s attributes</h2>
      <p className="mt-0.5 mb-4 text-sm text-muted">
        When a book quotes a verse for one of Allah’s attributes, tapping the verse shows which one, what it means, and
        what the Salaf said about it, each quote with its book and page. The content is the author’s, named on every
        card. It is a private file: a shared book never carries it.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={() => fileRef.current?.click()} disabled={busy}>
          Import attributes file
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void inspect(file);
            event.target.value = '';
          }}
        />
        {busy && <Spinner label="Working…" />}
      </div>

      {error && (
        <div role="alert" className="mt-3 rounded-md border border-danger-edge bg-danger p-3 text-xs text-danger-ink">
          {error}
        </div>
      )}

      {pending && (
        <div className="mt-4 rounded-md border border-accent/40 bg-accent/5 p-3">
          <p className="text-sm font-medium">
            {pending.file.attributes.length} attributes, by {pending.file.credit.name}
          </p>
          <p className="mt-0.5 text-xs text-muted">
            {pending.fileName} · {formatBytes(pending.byteSize)} · made {pending.file.made}
          </p>
          <ul className="mt-2 list-disc pl-4 text-xs text-muted">
            <li>{pending.verses} verses, with the words that prove the attribute</li>
            <li>{pending.quotes} quotes from scholars</li>
          </ul>
          <p dir="ltr" className="mt-3 rounded border border-rule bg-surface p-2 text-[13px] leading-relaxed">
            <strong>{pending.file.attributes[0].name}.</strong> {pending.file.attributes[0].meaning}
          </p>
          {installed && <p className="mt-2 text-xs text-muted">It replaces the file imported before.</p>}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button variant="primary" onClick={() => void commit(pending)} disabled={busy}>
              Import this
            </Button>
            <Button onClick={() => setPending(null)}>Cancel</Button>
          </div>
        </div>
      )}

      {installed && (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-md border border-rule px-3 py-2">
          <span className="min-w-0 flex-1 text-sm">
            {installed.credit?.name}, {installed.credit?.site}
          </span>
          <span className="shrink-0 text-[11px] text-muted">
            {installed.entryCount} attributes · {formatBytes(installed.byteSize)} · made {installed.madeAt}
          </span>
          <Button variant="danger" onClick={() => remove(installed)} disabled={busy}>
            Remove
          </Button>
        </div>
      )}
    </SettingsSection>
  );
}
