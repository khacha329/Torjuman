import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useApp } from '../../app/AppContext';
import { PrivateFileError, privateResource, removePrivate, type PrivateKind } from '../../qul/privateFile';
import { formatBytes } from '../../lib/format';
import type { StorageAdapter } from '../../platform/storage/StorageAdapter';
import type { QulResource, ResourceCredit } from '../../types';
import { Button, Spinner, SettingsSection } from '../kit';

// A Settings section for one private file (AttributesSection, TermsSection,
// ScholarsSection):
// what the file holds is shown before anything is written, as in the QUL and
// ḥadīth sections beside them.

interface Inspection {
  file: { credit: ResourceCredit; made: string };
  fileName: string;
  byteSize: number;
}

export function PrivateFileSection<T extends Inspection>({
  kind,
  title,
  importLabel,
  /** What it holds, in the plural: "attributes". */
  noun,
  children,
  inspect,
  commit,
  count,
  preview,
  actions,
}: {
  kind: PrivateKind;
  title: string;
  importLabel: string;
  noun: string;
  /** What the file is for. */
  children: ReactNode;
  inspect: (text: string, fileName: string, byteSize: number) => Promise<T>;
  commit: (storage: StorageAdapter, inspection: T) => Promise<unknown>;
  count: (inspection: T) => number;
  preview: (inspection: T) => ReactNode;
  /** Buttons for the imported file, before Remove. */
  actions?: ReactNode;
}) {
  const { storage } = useApp();
  const [installed, setInstalled] = useState<QulResource | null>(null);
  const [pending, setPending] = useState<T | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    setInstalled(privateResource(await storage.listQulResources(), kind));
  }, [storage, kind]);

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
      setError(caught instanceof PrivateFileError ? message : `That did not work: ${message}`);
    } finally {
      setBusy(false);
    }
  };

  const read = (file: File) =>
    run(async () => {
      setPending(null);
      setPending(await inspect(await file.text(), file.name, file.size));
    });

  const write = (inspection: T) =>
    run(async () => {
      await commit(storage, inspection);
      setPending(null);
      await refresh();
    });

  const remove = () => {
    if (!window.confirm(`Remove the ${noun} from this device? The file you imported them from is not touched.`)) return;
    void run(async () => {
      await removePrivate(storage, kind);
      await refresh();
    });
  };

  return (
    <SettingsSection>
      <h2 className="text-base font-semibold">{title}</h2>
      <p className="mt-0.5 mb-4 text-sm text-muted">{children}</p>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={() => fileRef.current?.click()} disabled={busy}>
          {importLabel}
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void read(file);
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
            {count(pending)} {noun}, by {pending.file.credit.name}
          </p>
          <p className="mt-0.5 text-xs text-muted">
            {pending.fileName} · {formatBytes(pending.byteSize)} · made {pending.file.made}
          </p>
          {preview(pending)}
          {installed && <p className="mt-2 text-xs text-muted">It replaces the file imported before.</p>}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button variant="primary" onClick={() => void write(pending)} disabled={busy}>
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
            {installed.entryCount} {noun} · {formatBytes(installed.byteSize)} · made {installed.madeAt}
          </span>
          {actions}
          <Button variant="danger" onClick={remove} disabled={busy}>
            Remove
          </Button>
        </div>
      )}
    </SettingsSection>
  );
}
