import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../app/AppContext';
import type { ShareRecord } from '../../types';
import { shareFileName, shareLinkFromKeyText } from '../../share/shareLink';
import { blockerText, messageWithoutKey, rebuild, updateBlocker, type SealedShare, type UpdateBlocker } from '../../share/updateShare';
import { Button, SettingsSection, Spinner } from '../kit';
import { formatBytes } from '../../lib/format';
import { saveFile } from '../../lib/saveFile';

// Chapters this device has published, and the honest limits of that list.
//
// ---------------------------------------------------------------------------
// This is a record, not a registry
//
// The files live in a git repository. Nothing here can read that repository, so
// this list says what this device published — not what is currently fetchable.
// A share published from another device is absent; one whose file was deleted
// by hand still shows. That gap is stated on screen rather than papered over,
// because a list that quietly implied otherwise would be worse than no list.
//
// What it does hold is the thing that exists nowhere else: each share's
// decryption key. A bundle's key lives in its link and in this record, so this
// is the only way to recover a link that was lost — and the only reason the
// record is worth keeping at all.
//
// ---------------------------------------------------------------------------
// Withdrawing
//
// "Withdraw" cannot unpublish. It removes the local record and tells you which
// file to delete and push. Saying "Delete" would claim an effect the app does
// not have, and the failure would be silent: the author would believe a chapter
// was withdrawn while its link kept working.
//
// ---------------------------------------------------------------------------
// Updating
//
// "Update" cuts the span the record stored again, the way the publish cut it,
// with the work added since, and seals it under the same id and key
// (share/updateShare.ts), so the link people already hold shows the new
// version once the file is pushed. It is offered only where that span can be
// rebuilt exactly: not for a record from before ranges were stored, nor when
// the book or the span's ends are gone; each says what to do instead. A span
// whose cut no longer has the published first paragraph, last paragraph and
// paragraph count is found only once the panel rebuilds, since that needs the
// whole book, and is refused there with the same kind of directions. The
// panel repeats the share sheet's preview rows rather than importing them from
// ui/reader/ShareChapter.tsx: Settings would then depend on the reader sheet's
// internals for four rows of a table (docs/plans/share-updates.md, D3). As at
// a first publish, the record is written once the download has been started.
// ---------------------------------------------------------------------------

export function PublishedShares() {
  const { storage } = useApp();
  const [records, setRecords] = useState<ShareRecord[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [withdrawing, setWithdrawing] = useState<ShareRecord | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  /** Why each record cannot be updated, by id; null where it can. */
  const [blockers, setBlockers] = useState<Map<string, UpdateBlocker | null>>(new Map());

  const refresh = useCallback(async () => {
    const list = await storage.listShareRecords();
    // updateBlocker never rejects (a row it cannot check says so), so one bad
    // row leaves Update disabled on that row and the list still renders.
    const reasons = await Promise.all(list.map((record) => updateBlocker(storage, record)));
    setBlockers(new Map(list.map((record, index) => [record.id, reasons[index]])));
    setRecords(list);
  }, [storage]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const copy = (record: ShareRecord) => {
    const link = shareLinkFromKeyText(record.id, record.key);
    void navigator.clipboard.writeText(link).then(
      () => {
        setCopiedId(record.id);
        setTimeout(() => setCopiedId(null), 1500);
      },
      () => setCopiedId(null),
    );
  };

  return (
    <SettingsSection>
      <h2 className="text-base font-semibold">Published chapters</h2>
      <p className="mt-0.5 mb-4 text-sm text-muted">
        Shared links made on this device. Each one carries its own key — the only copy, so
        a link that is lost cannot be rebuilt from anywhere else.
      </p>

      {records.length === 0 ? (
        <div className="rounded-md border border-dashed border-rule p-4 text-sm">
          <p className="mb-1 font-medium">Nothing published yet</p>
          <p className="text-muted">
            In the reader, open a chapter and use <strong>Share</strong>. It produces a file
            to commit to <code className="rounded bg-rule/50 px-1">public/shares/</code> and a
            link to hand out.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {records.map((record) => {
            const blocker = blockers.get(record.id);
            return (
              <div key={record.id} className="rounded-md border border-rule px-3 py-2">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                  <span
                    className="arabic min-w-0 flex-1 truncate text-right text-[13px]"
                    dir="rtl"
                    lang="ar"
                  >
                    {record.rangeLabel || record.title}
                  </span>
                  <span className="shrink-0 text-[11px] text-muted">
                    {new Date(record.createdAt).toLocaleDateString()} ·{' '}
                    {formatBytes(record.bytes)}
                    {/* Kept in its place, newest first publication first (Q15):
                        an update says so here rather than moving the row. */}
                    {record.updatedAt !== undefined &&
                      ` · rev ${record.revision ?? 1} · updated ${new Date(record.updatedAt).toLocaleDateString()}`}
                  </span>
                </div>

                <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="arabic min-w-0 truncate text-[11px] text-muted" dir="rtl" lang="ar">
                    {record.bookTitle}
                  </span>
                  <span className="shrink-0 text-[11px] text-muted">
                    {record.blocks.toLocaleString()} paragraphs · {record.cards.toLocaleString()}{' '}
                    cards · {record.marks.toLocaleString()} marks
                  </span>
                  <span className="ms-auto flex shrink-0 gap-2">
                    <Button
                      onClick={() => {
                        setWithdrawing(null);
                        setUpdatingId(record.id);
                      }}
                      disabled={blocker !== null}
                    >
                      Update
                    </Button>
                    <Button onClick={() => copy(record)}>
                      {copiedId === record.id ? 'Copied' : 'Copy link'}
                    </Button>
                    <Button
                      variant="danger"
                      onClick={() => {
                        setUpdatingId(null);
                        setWithdrawing(record);
                      }}
                    >
                      Withdraw
                    </Button>
                  </span>
                </div>

                {blocker && <p className="mt-1 text-[11px] text-muted">{blockerText(blocker)}</p>}

                {updatingId === record.id && (
                  <Update
                    record={record}
                    onClose={() => setUpdatingId(null)}
                    onStored={refresh}
                  />
                )}

                {withdrawing?.id === record.id && (
                  <Withdraw
                    record={record}
                    onCancel={() => setWithdrawing(null)}
                    onForget={async () => {
                      await storage.deleteShareRecord(record.id);
                      setWithdrawing(null);
                      await refresh();
                    }}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}

      <p className="mt-3 text-[11px] text-muted">
        This list is what this device published, not what is currently online. A chapter
        shared from another device will not appear here, and one whose file has been
        deleted from the repository will.
      </p>
    </SettingsSection>
  );
}

function Withdraw({
  record,
  onCancel,
  onForget,
}: {
  record: ShareRecord;
  onCancel: () => void;
  onForget: () => Promise<void>;
}) {
  return (
    <div className="mt-2 rounded-md border border-notice-edge bg-notice px-3 py-2 text-[11px] text-notice-ink">
      <p className="mb-1 font-medium">Withdrawing takes two steps, and only one is here.</p>
      <ol className="mb-2 list-decimal space-y-0.5 pl-4">
        <li>
          Delete{' '}
          <code className="rounded bg-notice-strong px-1">
            public/shares/{shareFileName(record.id)}
          </code>{' '}
          {/* "Within minutes" waits on the same curl measurement as the
              Update panel's "usually within a few minutes" (D5). */}
          and push. raw.githubusercontent stops serving it within minutes; but if the file was
          in the last release, the copy shipped with it on GitHub Pages keeps answering the
          link until the next release.
        </li>
        <li>Forget the local record here, so it leaves this list.</li>
      </ol>
      {/* Stated because "deleted and pushed" is not the same as "gone", and
          somebody withdrawing a chapter for a reason needs to know which one
          they got. */}
      <p className="mb-2">
        Git keeps history, so the encrypted file remains in earlier commits. It stays
        unreadable without the link — but if the link itself has gone somewhere you did not
        intend, removing the file is not enough.
      </p>
      <div className="flex gap-2">
        <Button onClick={onCancel}>Cancel</Button>
        <Button variant="danger" onClick={() => void onForget()}>
          Forget this record
        </Button>
      </div>
    </div>
  );
}

type UpdateState =
  | { status: 'working' }
  | { status: 'ready'; rebuilt: SealedShare }
  | { status: 'downloaded'; rebuilt: SealedShare }
  | { status: 'blocked'; blocker: UpdateBlocker }
  | { status: 'error'; message: string };

/**
 * The Update panel: the rebuilt file's counts against the published ones, what
 * a visitor will see, and the download. Built as soon as it opens, so the
 * numbers are the file's own, as the share sheet's preview is.
 */
function Update({
  record,
  onClose,
  onStored,
}: {
  record: ShareRecord;
  onClose: () => void;
  onStored: () => Promise<void>;
}) {
  const { storage } = useApp();
  const [state, setState] = useState<UpdateState>({ status: 'working' });
  // The record as it was when the panel opened. Storing the update refreshes
  // the list, which hands this panel the updated record while it is still
  // open; the comparison's "Published" column and the rebuild's input must
  // stay the version that is online now, not the one just downloaded.
  const [opened] = useState(record);

  useEffect(() => {
    let cancelled = false;
    rebuild(storage, opened).then(
      (result) => {
        if (cancelled) return;
        setState(result.ok ? { status: 'ready', rebuilt: result.rebuilt } : { status: 'blocked', blocker: result.blocker });
      },
      (cause: unknown) => {
        if (!cancelled) setState({ status: 'error', message: messageWithoutKey(cause, opened) });
      },
    );
    return () => {
      cancelled = true;
    };
    // Built once per opening, from the record as it was then: storing the
    // update changes the record, and rebuilding then would offer the same
    // file a second time.
  }, [storage, opened]);

  const download = async (rebuilt: SealedShare) => {
    // The same name as the first file: the link looks the chapter up by it.
    void saveFile(
      new Blob([rebuilt.bytes as BlobPart], { type: 'application/octet-stream' }),
      shareFileName(opened.id),
    );
    // Stored once the download has been started, as a first publish is.
    await storage.putShareRecord(rebuilt.record);
    setState({ status: 'downloaded', rebuilt });
    await onStored();
  };

  return (
    <div className="mt-2 space-y-2 rounded-md border border-rule bg-parchment px-3 py-2 text-[11px]">
      <p className="font-medium">Update this chapter under the same link</p>

      {state.status === 'working' && <Spinner label="Rebuilding and sealing…" />}

      {state.status === 'blocked' && <p className="text-muted">{blockerText(state.blocker)}</p>}

      {state.status === 'error' && (
        <p className="rounded-md border border-danger-edge bg-danger px-2.5 py-2 text-danger-text">
          {state.message}
        </p>
      )}

      {(state.status === 'ready' || state.status === 'downloaded') && (
        <>
          {/* As far as it can be checked: rebuild accepts a cut only when both
              ends and the paragraph count equal the published file's
              (share/updateShare.ts, rangeForRecord). */}
          <p className="text-muted">
            The same paragraphs as published, with the cards and marks they hold now.
          </p>
          <Comparison record={opened} rebuilt={state.rebuilt} />
        </>
      )}

      {state.status === 'ready' && (
        <>
          {/* "Usually within a few minutes" is not measured yet: the owner
              times raw.githubusercontent's cache with curl after a push
              (docs/plans/share-updates.md, D5 and "Checks → Owner only").
              Change this sentence to the measured figure once that is done. */}
          <p>
            The link stays the same. Once the new file is pushed, visitors get it on their next
            load, after GitHub&apos;s cache lets go of the old one, usually within a few minutes.
            A page already open keeps the version it loaded until it is reloaded.
          </p>
          {/* Q7: the history is readable by anyone who holds the key. */}
          <p className="rounded-md border border-notice-edge bg-notice px-2.5 py-2 text-notice-ink">
            Git keeps every version you push, all under this one key, so anyone with the link
            can read the earlier ones too, notes you have since deleted included. If a version
            must not reach them, publish it as a new link instead.
          </p>
        </>
      )}

      {state.status === 'downloaded' && (
        <ol className="list-decimal space-y-1 pl-4">
          <li>
            Downloaded as{' '}
            <code className="rounded bg-rule/40 px-1 break-all">{shareFileName(opened.id)}</code>{' '}
            ({formatBytes(state.rebuilt.bytes.length)}). If your browser saved it under a different
            name, that is fine: share:add reads the id from the file and files it under this name.
          </li>
          <li>
            On the computer, run{' '}
            <code className="rounded bg-rule/40 px-1 break-all">npm run share:add -- --replace &lt;the file&gt;</code>
            , which replaces the published copy in{' '}
            <code className="rounded bg-rule/40 px-1">public/shares/</code>.
          </li>
          <li>
            Commit and push to <code className="rounded bg-rule/40 px-1">main</code>. The link is
            unchanged; nothing needs sending again.
          </li>
        </ol>
      )}

      <div className="flex gap-2">
        {state.status === 'ready' ? (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" onClick={() => void download(state.rebuilt)}>
              Download the update
            </Button>
          </>
        ) : (
          <Button onClick={onClose}>{state.status === 'downloaded' ? 'Done' : 'Cancel'}</Button>
        )}
      </div>
    </div>
  );
}

/** Published against rebuilt: the share sheet's preview rows, before and after. */
function Comparison({ record, rebuilt }: { record: ShareRecord; rebuilt: SealedShare }) {
  const rows: [string, string, string][] = [
    ['Paragraphs', record.blocks.toLocaleString(), rebuilt.record.blocks.toLocaleString()],
    ['Cards', record.cards.toLocaleString(), rebuilt.record.cards.toLocaleString()],
    ['Marks', record.marks.toLocaleString(), rebuilt.record.marks.toLocaleString()],
    ['File size', formatBytes(record.bytes), formatBytes(rebuilt.bytes.length)],
  ];
  return (
    <table className="w-full text-[11px]">
      <thead>
        <tr className="text-muted">
          <th className="py-0.5 text-left font-normal" />
          <th className="py-0.5 text-right font-normal">
            Published{record.revision !== undefined ? ` (rev ${record.revision})` : ''}
          </th>
          <th className="py-0.5 text-right font-normal">Update (rev {rebuilt.record.revision})</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, before, after]) => (
          <tr key={label} className="border-t border-rule/60">
            <th scope="row" className="py-0.5 text-left font-normal text-muted">
              {label}
            </th>
            <td className="py-0.5 text-right tabular-nums">{before}</td>
            <td className="py-0.5 text-right tabular-nums">{after}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
