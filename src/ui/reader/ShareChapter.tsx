import { useMemo, useRef, useState } from 'react';
import { useApp } from '../../app/AppContext';
import { hrefFor } from '../../app/router';
import { useKeyChanges } from '../../app/useKeyChanges';
import { useOnline } from '../../app/useOnline';
import { secrets } from '../../services/secrets';
import type { StorageAdapter } from '../../platform/storage/StorageAdapter';
import type { Block, Entity, ShareRecord, TocNode } from '../../types';
import { statsFor } from '../../share/bundle';
import { chapterRange, orderRange, tocSubtree } from '../../share/buildBundle';
import { InsecureContextError } from '../../share/crypto';
import {
  PROXY_COPY_WINS_TEXT,
  PROXY_LIVE_TEXT,
  PROXY_SHARES_AVAILABLE,
  ProxyShareError,
  proxyPublishBlocker,
  publishThroughProxy,
  recordAfterDownload,
  ShareNotRecordedError,
} from '../../share/proxyShares';
import { shareFileName, shareLinkFor } from '../../share/shareLink';
import {
  droppedBy,
  messageWithoutKey,
  preselect,
  sealPick,
  type PickedRange,
  type SealedShare,
} from '../../share/updateShare';
import { saveFile } from '../../lib/saveFile';
import { formatBytes } from '../../lib/format';
import { identifyAyat } from '../../quran/ayahUnits';
import { AnchoredPanel } from './AnchoredPanel';
import { AyahPicker, Boundaries, ModeSwitch, ParagraphPicker, useAyahPick } from './ShareByAyat';
import { Button, Spinner } from '../kit';

// Export a chapter — or a run of them — as a link.
//
// ---------------------------------------------------------------------------
// Three steps, because the middle one is the point
//
//   choose   the range, defaulting to the chapter on screen
//   preview  the actual counts and the actual file size, and "Publish as":
//            a new link, or an update of one this book already has
//   publish  download the file, record the share, show the link
//
// The preview is not an estimate. It builds the bundle and seals it, and the
// bytes it measures are the bytes that get downloaded — resealing would produce
// a different file, since the key and the IV are fresh each time. A size that
// might be wrong would be worse than none: the whole premise of sharing a bāb
// rather than a volume is that the result is small, and that claim should be
// checkable before anything is committed.
//
// ---------------------------------------------------------------------------
// The app cannot publish, and says so
//
// A browser cannot commit to a git repository, so this downloads a file and
// says where to put it. That is not a gap to paper over: it is the step where a
// person decides to make a chapter fetchable, and Amendment 18 is explicit that
// this should be deliberate. The link is shown immediately and is dead until
// the file is pushed, which the panel states in as many words.
//
// ---------------------------------------------------------------------------
// Through the proxy (docs/plans/share-updates.md, part 3, P3-D4)
//
// On a build with a proxy the preview offers a second way, and defaults to it
// when a publishing token is saved (Q30): "Publish through the proxy" PUTs the
// same sealed bytes to the Worker's /shares/<id> (share/proxyShares.ts), and
// the record is written, as hosted on the proxy, only after the Worker
// stored it, so the link is shown only for a file that is live. The choice is
// disabled, with what to do, when there is no token, no connection, or the
// file is over the proxy's cap; the download stays. An update of a link that
// has a copy on the proxy, downloaded for git instead, is warned about
// plainly: visitors are served the proxy's copy first, so the committed file
// would not be what they see. The token is read from services/secrets.ts at
// the press and passed in; it is never shown, logged or put in a message.
//
// ---------------------------------------------------------------------------
// Publish as (docs/plans/share-updates.md, D3 and Q1, Q4)
//
// Settings' Update rebuilds the span a record stored. Everything else that
// changes a link's text is here: a widened or narrowed range, a re-picked one,
// and a record from before ranges were stored, which only re-picking can give
// a range. The preview lists this book's records under "Publish as" and
// preselects one whose stored range is the pick exactly, else one from before
// ranges whose label is the pick's; the owner can change it either way. On an
// update the file is sealed under that record's id and key (share/updateShare.ts,
// sealPick), so the bytes measured are still the bytes downloaded, and the
// record takes the new range and counts from the new file. When the new range
// leaves out paragraphs the published file had, the preview says how many.
// Chapter mode's limits are the same for an update as for a new link: the
// pick is made in the same picker, the chapter on screen and at most
// RANGE_CHOICES chapters after it (41 in all).
// ---------------------------------------------------------------------------
// By āyāt (docs/plans/share-updates.md, D10)
//
// Above the chapter picker, "By chapter" / "By āyāt": a tafsīr shared by the
// muṣḥaf's units, rubʿ, ḥizb or sūrah, within one ḥizb (D4), and from there
// narrowed by paragraph. The pickers are in ShareByAyat.tsx; their state is
// held here, so a pick survives Preview and "Change the range". The book is
// identified once per open sheet (identifyAyat over every block and entity),
// not on each select change. A book with no lemma sequence has "By āyāt"
// disabled with the reason (D9 rule 5).
// ---------------------------------------------------------------------------

/** How many following chapters to offer as the end of a range. */
const RANGE_CHOICES = 40;

/**
 * Bundles are expected to be "a few hundred kilobytes or less". Past this the
 * panel says so — not as a refusal, but because a share that turns out to be
 * multiple megabytes usually means the range is wider than intended.
 */
const LARGE_BUNDLE = 700 * 1024;

/**
 * Save the sealed bundle, under a name that MUST be exact.
 *
 * The filename is not cosmetic: the loader fetches `<share id>.bin`, and the id
 * is what the link carries. A file saved under any other name is unreachable,
 * and the failure surfaces much later as "this shared chapter could not be
 * found" — pointing at the link, which is fine, rather than at the download,
 * which is not.
 *
 * Which is exactly what happened. The anchor used to be clicked without being
 * added to the document, and Android Chrome ignores `download` on a detached
 * element: it fell back to naming the file after the blob's own UUID. saveFile
 * attaches it for the click — see src/lib/saveFile.ts.
 */
function download(bytes: Uint8Array, filename: string): void {
  void saveFile(new Blob([bytes as BlobPart], { type: 'application/octet-stream' }), filename);
}

/**
 * Save the link as a text file beside the bundle.
 *
 * The link is generated on the tablet and the file has to be committed from a
 * computer, so "read the link off the device and retype 22 characters" is a
 * real step in a real workflow, and a bad one. This puts the link in the
 * Downloads folder next to the bundle, to be carried across by the same means.
 *
 * Offered rather than automatic: two downloads fired back to back trip
 * Android's "allow multiple downloads?" prompt, and a share should not open
 * with a permission dialog.
 */
function downloadLink(id: string, link: string, title: string, via: 'proxy' | 'download'): void {
  // A share published through the proxy has no file to carry to the PC.
  const filing =
    via === 'proxy'
      ? `Published through the proxy: there is no file to commit.\n\n`
      : `File: ${shareFileName(id)}\n` +
        `Put that file in public/shares/ (npm run share:add does it for you), ` +
        `then commit and push to main.\n\n`;
  const text =
    `${title}\n\n${link}\n\n` +
    filing +
    `This link carries the only key to the chapter. Anyone who has it can read it.\n`;

  void saveFile(new Blob([text], { type: 'text/plain' }), `${id}.link.txt`);
}

interface Sealed extends SealedShare {
  /** The record this file updates, or null for a new link. */
  target: ShareRecord | null;
}

/** The preview: the pick, the records it may update, and the file as sealed now. */
interface Previewed {
  /**
   * The range chosen, with its label and how it was chosen, as they were when
   * the preview was built: the chapter on screen can change under the open
   * sheet, and the record must name the range that was sealed. The label used
   * to be read from the live chapter at Download, so scrolling between Preview
   * and Download recorded another chapter's title (step 2's review).
   */
  pick: PickedRange;
  /** This book's share records, newest first: the "Publish as" choices. */
  records: ShareRecord[];
  sealed: Sealed;
  /** Paragraphs of the target's published file this pick leaves out; null when unknown. */
  dropped: number | null;
  /** True while the file is sealed again for another "Publish as" choice. */
  resealing: boolean;
  /** True while the file goes up to the proxy. */
  uploading: boolean;
  /** Why the last publish through the proxy failed; the preview stays to retry or download. */
  failure: string | null;
  /** The link, shown with the failure when the file is live but unrecorded (ShareNotRecordedError). */
  failureLink: string | null;
}

type State =
  | { status: 'choosing' }
  | { status: 'working' }
  | ({ status: 'preview' } & Previewed)
  | { status: 'published'; sealed: Sealed; link: string; via: 'proxy' | 'download' }
  | { status: 'error'; message: string };

/**
 * An error for the sheet. On an update the file is sealed with a stored
 * record's key, so the message goes through messageWithoutKey, as Settings'
 * does: no path is known to put the key in one, and none ever can.
 */
const messageOf = (cause: unknown, target: ShareRecord | null) =>
  target
    ? messageWithoutKey(cause, target)
    : cause instanceof InsecureContextError || cause instanceof Error
      ? cause.message
      : String(cause);

/** The file for a pick and a "Publish as" choice, and what that choice drops. */
async function sealFor(
  storage: StorageAdapter,
  bookId: string,
  pick: PickedRange,
  target: ShareRecord | null,
): Promise<{ sealed: Sealed; dropped: number | null }> {
  const sealed = { ...(await sealPick(storage, bookId, pick, target)), target };
  const dropped = target ? await droppedBy(storage, target, pick) : 0;
  return { sealed, dropped };
}

export function ShareChapter({
  bookId,
  blocks,
  entities,
  tocNodes,
  tocNodeId,
  visibleOrder,
  anchor,
  onClose,
}: {
  bookId: string;
  blocks: Block[];
  /** The book's entities as the reader loaded them, for the lemmas a span alone does not mark. */
  entities: Entity[];
  tocNodes: TocNode[];
  /** The chapter currently on screen, or null when nothing is resolved yet. */
  tocNodeId: string | null;
  /** The order of the block on screen, for the unit "By āyāt" starts at; null when none is. */
  visibleOrder: number | null;
  anchor: HTMLElement;
  onClose: () => void;
}) {
  const { storage } = useApp();
  const [state, setState] = useState<State>({ status: 'choosing' });
  const [endNodeId, setEndNodeId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // Which seal is current. A preview or a "Publish as" reseal that finishes
  // after the owner has gone back, or started another, is dropped rather than
  // bringing an old preview back over the new state.
  const sealRun = useRef(0);

  const ordered = useMemo(() => [...tocNodes].sort((a, b) => a.order - b.order), [tocNodes]);
  // Once per open sheet: the props change only when the reader's book does
  // (or its entities finish loading), not when a select does.
  const identity = useMemo(() => identifyAyat(blocks, entities, tocNodes), [blocks, entities, tocNodes]);
  const byAyat = useAyahPick(identity.identified ? identity : null, visibleOrder);
  const start = tocNodeId ? ordered.find((node) => node.id === tocNodeId) : undefined;

  /**
   * Chapters offered as the end of the range.
   *
   * Only those at or above the starting chapter's level, and only those after
   * it — a range runs forwards through the book, and offering a sub-heading of
   * the chapter you already selected would mean "part of this chapter", which
   * is not what a range picker is for. Capped, because a six-volume commentary
   * has thousands of nodes and a select that long is unusable on a tablet.
   */
  const endChoices = useMemo(() => {
    if (!start) return [];
    return ordered
      .filter((node) => node.order > start.order && node.depth <= start.depth)
      .slice(0, RANGE_CHOICES);
  }, [ordered, start]);

  const end = endNodeId ? ordered.find((node) => node.id === endNodeId) : undefined;

  const buildRange = () => {
    if (!start) return null;
    // A single chapter is selected by its own subtree, which is exact. A span
    // is selected by block order between the two subtrees' bounds, which is the
    // only thing that can express "from here through there".
    if (!end) return chapterRange(blocks, ordered, start.id);

    const within = (nodeId: string) => {
      const subtree = tocSubtree(ordered, nodeId);
      return blocks.filter((block) => block.tocNodeId !== null && subtree.has(block.tocNodeId));
    };
    const first = within(start.id);
    const last = within(end.id);
    if (first.length === 0 || last.length === 0) return null;

    const range = orderRange(
      blocks,
      Math.min(...first.map((block) => block.order)),
      Math.max(...last.map((block) => block.order)),
    );
    return { ...range, label: `${start.title} — ${end.title}` };
  };

  const chapterPick = (): PickedRange | null => {
    const range = buildRange();
    if (!range || !start) return null;
    return {
      range,
      label: range.label ?? start.title,
      by: { kind: 'toc', startTocId: start.id, endTocId: end?.id ?? null },
    };
  };
  const canPreview = byAyat.mode === 'toc' ? Boolean(start) : byAyat.pick() !== null;

  const preview = async () => {
    const pick = byAyat.mode === 'toc' ? chapterPick() : byAyat.pick();
    if (!pick) return;
    const run = ++sealRun.current;
    setState({ status: 'working' });
    let target: ShareRecord | null = null;
    try {
      const records = (await storage.listShareRecords()).filter(
        // Never a link to this matn and its sharḥ: a chapter must not replace both books.
        (record) => record.bookId === bookId && !record.pair,
      );
      target = preselect(records, bookId, pick);
      const { sealed, dropped } = await sealFor(storage, bookId, pick, target);
      if (run !== sealRun.current) return;
      setState({ status: 'preview', pick, records, sealed, dropped, resealing: false, uploading: false, failure: null, failureLink: null });
    } catch (cause) {
      if (run !== sealRun.current) return;
      setState({ status: 'error', message: messageOf(cause, target) });
    }
  };

  /** Another "Publish as" choice: the file is sealed again for it. */
  const retarget = async (previewed: Previewed, targetId: string | null) => {
    const target = previewed.records.find((record) => record.id === targetId) ?? null;
    const run = ++sealRun.current;
    setState({ status: 'preview', ...previewed, resealing: true, failure: null, failureLink: null });
    try {
      const { sealed, dropped } = await sealFor(storage, bookId, previewed.pick, target);
      if (run !== sealRun.current) return;
      setState({ status: 'preview', ...previewed, sealed, dropped, resealing: false, failure: null, failureLink: null });
    } catch (cause) {
      if (run !== sealRun.current) return;
      setState({ status: 'error', message: messageOf(cause, target) });
    }
  };

  const publish = async (sealed: Sealed) => {
    const link = shareLinkFor({ id: sealed.bundle.id, key: sealed.key });
    download(sealed.bytes, shareFileName(sealed.bundle.id));

    // Recorded once the download has been started and before the link is
    // shown, so the link is never on screen without a local record of its
    // key. (This said "before the link is shown, so a share can never exist
    // in the world with no record", but the file is already in Downloads by
    // then, and a failed write here leaves it without one: Q14.) An update
    // replaces the record under the same id, with the new range and counts.
    try {
      // An update keeps the target's host: a link with a copy on the proxy
      // is still served from there (recordAfterDownload).
      await storage.putShareRecord(recordAfterDownload(sealed.record, sealed.target));
    } catch (cause) {
      // The file exists and its record does not: on a new link nothing here
      // keeps its key, and on an update the record still describes the
      // version before. Either way that file must not be published.
      setState({
        status: 'error',
        message:
          'The file was downloaded, but the share could not be recorded on this device, so do ' +
          `not publish that file: delete it and try again. (${messageOf(cause, sealed.target ?? sealed.record)})`,
      });
      return;
    }

    setState({ status: 'published', sealed, link, via: 'download' });
  };

  /** Publish through the proxy: the PUT, then the record as hosted there. */
  const publishThroughTheProxy = async (previewed: Previewed) => {
    const { sealed } = previewed;
    const run = ++sealRun.current;
    setState({ status: 'preview', ...previewed, uploading: true, failure: null, failureLink: null });
    try {
      const stored = await publishThroughProxy(storage, sealed, sealed.target !== null, {
        token: secrets.getPublishToken(),
      });
      if (run !== sealRun.current) return;
      setState({
        status: 'published',
        sealed: { ...sealed, record: stored },
        link: shareLinkFor({ id: sealed.bundle.id, key: sealed.key }),
        via: 'proxy',
      });
    } catch (cause) {
      if (run !== sealRun.current) return;
      // A ProxyShareError's and a ShareNotRecordedError's messages are fixed
      // sentences (or the Worker's own fixed JSON); anything else goes
      // through messageOf, which keeps a stored key out of it. The link is
      // shown only when the file is live and unrecorded: then it may be the
      // only copy of the key.
      const unrecorded = cause instanceof ShareNotRecordedError;
      const failure =
        cause instanceof ProxyShareError || unrecorded
          ? cause.message
          : `Nothing was published. (${messageOf(cause, sealed.target ?? sealed.record)})`;
      const failureLink = unrecorded ? shareLinkFor({ id: sealed.bundle.id, key: sealed.key }) : null;
      setState({ status: 'preview', ...previewed, uploading: false, failure, failureLink });
    }
  };

  return (
    <AnchoredPanel
      anchor={anchor}
      onClose={onClose}
      preferSheet
      title={
        <>
          <span className="rounded-full bg-verse/15 px-2 py-0.5 text-[10px] font-medium">
            Share
          </span>
          <span className="text-[12px] font-medium">
            {state.status === 'published' ? 'Published' : 'Publish a chapter'}
          </span>
        </>
      }
    >
      <div dir="ltr" className="ltr-isolate space-y-3 text-[12px]">
        {state.status === 'published' ? (
          <Published
            sealed={state.sealed}
            link={state.link}
            via={state.via}
            copied={copied}
            onCopy={() => {
              void navigator.clipboard.writeText(state.link).then(
                () => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                },
                () => setCopied(false),
              );
            }}
          />
        ) : state.status === 'preview' ? (
          <Preview
            previewed={state}
            onTarget={(targetId) => void retarget(state, targetId)}
            onBack={() => {
              sealRun.current++;
              setState({ status: 'choosing' });
            }}
            onPublish={() => void publish(state.sealed)}
            onPublishThroughProxy={() => void publishThroughTheProxy(state)}
          />
        ) : (
          <>
            <ModeSwitch pick={byAyat} noAyat={identity.identified ? null : identity.reason} />

            {byAyat.mode === 'ayah' && identity.identified ? (
              <AyahPicker pick={byAyat} identity={identity} />
            ) : byAyat.mode === 'blocks' && identity.identified ? (
              <ParagraphPicker pick={byAyat} identity={identity} />
            ) : start ? (
              <>
                <div>
                  <p className="mb-1 font-medium">From</p>
                  <p
                    dir="rtl"
                    lang="ar"
                    className="arabic rounded border border-rule bg-parchment px-2 py-1.5 text-[13px]"
                  >
                    {start.title}
                  </p>
                  <p className="mt-1 text-[11px] text-muted">
                    The chapter on screen, with its sub-headings.
                  </p>
                </div>

                {endChoices.length > 0 && (
                  <div>
                    <p className="mb-1 font-medium">Through</p>
                    <select
                      value={endNodeId ?? ''}
                      onChange={(event) => setEndNodeId(event.target.value || null)}
                      className="w-full rounded-md border border-rule bg-surface px-2 py-1.5 text-sm"
                    >
                      <option value="">Just this chapter</option>
                      {endChoices.map((node) => (
                        <option key={node.id} value={node.id}>
                          {node.title}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </>
            ) : (
              <p className="text-muted">
                Scroll to a chapter first. A share is one bāb or a run of them, not a whole
                work.
              </p>
            )}

            <Disclosure />

            {state.status === 'error' && (
              <p className="rounded-md border border-danger-edge bg-danger px-2.5 py-2 text-[11px] text-danger-text">
                {state.message}
              </p>
            )}

            {state.status === 'working' ? (
              <Spinner label="Building and sealing…" />
            ) : (
              <Button variant="primary" onClick={() => void preview()} disabled={!canPreview}>
                Preview what will be published
              </Button>
            )}
          </>
        )}
      </div>
    </AnchoredPanel>
  );
}

/** Said before anything is generated, not after. */
function Disclosure() {
  return (
    <p className="rounded-md border border-rule bg-parchment px-2.5 py-2 text-[11px] text-muted">
      The bundle carries the Arabic of this range, your translations, notes and marks in
      it, and the narrator and ḥadīth records it refers to. It is encrypted before it
      leaves this device, and the key travels only in the link — so the published file is
      unreadable, and anyone you give the link to can read the chapter.
    </p>
  );
}

function Preview({
  previewed,
  onTarget,
  onBack,
  onPublish,
  onPublishThroughProxy,
}: {
  previewed: Previewed;
  onTarget: (targetId: string | null) => void;
  onBack: () => void;
  onPublish: () => void;
  onPublishThroughProxy: () => void;
}) {
  const { sealed, records, dropped, resealing, uploading, failure, failureLink, pick } = previewed;
  const { target } = sealed;
  // Read while rendering, so a token saved in another tab enables the choice.
  useKeyChanges();
  const online = useOnline();
  const blocker = PROXY_SHARES_AVAILABLE
    ? proxyPublishBlocker({ tokenSaved: secrets.getPublishToken() !== '', online, bytes: sealed.bytes.length })
    : null;
  const proxyOffered = PROXY_SHARES_AVAILABLE && blocker === null;
  // Q30: the proxy by default when it can be used. The owner's choice is
  // kept across a "Publish as" reseal; a blocked proxy always falls back to
  // the download, which is never blocked.
  const [chosen, setChosen] = useState<'proxy' | 'download'>('proxy');
  const via = proxyOffered ? chosen : 'download';
  const busy = resealing || uploading;
  const picked = pick.range.blocks;
  const stats = statsFor(sealed.bundle);
  const rows: [string, string][] = [
    ['Paragraphs', stats.blocks.toLocaleString()],
    ['Cards', stats.cards.toLocaleString()],
    ['Marks', stats.marks.toLocaleString()],
    ['Marked references', stats.entities.toLocaleString()],
    ['Narrator profiles', stats.narrators.toLocaleString()],
    ['Ḥadīth records', stats.hadiths.toLocaleString()],
    ['File size', formatBytes(sealed.bytes.length)],
  ];

  return (
    <>
      <p dir="rtl" lang="ar" className="arabic text-[13px] font-medium">
        {sealed.bundle.title}
      </p>

      <dl className="grid grid-cols-2 gap-x-3 text-[11px]">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between border-b border-rule/60 py-0.5">
            <dt className="text-muted">{label}</dt>
            <dd className="tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>

      {/* D10: the first and last words, so the boundaries can be checked on
          the tablet before the file is downloaded, whichever way the range
          was chosen. */}
      <Boundaries first={picked[0]} last={picked[picked.length - 1]} />

      {sealed.bytes.length > LARGE_BUNDLE && (
        <p className="rounded-md border border-notice-edge bg-notice px-2.5 py-2 text-[11px] text-notice-ink">
          That is larger than a chapter usually comes to. Worth checking the range is what
          you meant before publishing it.
        </p>
      )}

      {/* Shown only when there is something to choose: with no record of
          this book, "A new link" is the only answer. */}
      {records.length > 0 && (
        <div>
          <label className="mb-1 block font-medium" htmlFor="share-publish-as">
            Publish as
          </label>
          <select
            id="share-publish-as"
            value={target?.id ?? ''}
            disabled={resealing}
            onChange={(event) => onTarget(event.target.value || null)}
            className="w-full rounded-md border border-rule bg-surface px-2 py-1.5 text-sm"
          >
            <option value="">A new link</option>
            {records.map((record) => (
              <option key={record.id} value={record.id}>
                Update «{record.rangeLabel || record.title}» (rev {record.revision ?? 1},{' '}
                {new Date(record.updatedAt ?? record.createdAt).toLocaleDateString()})
              </option>
            ))}
          </select>
        </div>
      )}

      {target && (
        <>
          <p className="text-[11px] text-muted">
            The link stays the same: this file replaces the published one as revision{' '}
            {sealed.bundle.revision}, and the record takes this range.
          </p>
          {dropped === null ? (
            <p className="rounded-md border border-notice-edge bg-notice px-2.5 py-2 text-[11px] text-notice-ink">
              The paragraphs this link published cannot be counted now (they were not recorded, or
              the book has changed since), so check this range covers what you mean to keep.
            </p>
          ) : (
            dropped > 0 && (
              <p className="rounded-md border border-notice-edge bg-notice px-2.5 py-2 text-[11px] text-notice-ink">
                {dropped.toLocaleString()} {dropped === 1 ? 'paragraph' : 'paragraphs'} of the
                published version {dropped === 1 ? 'is' : 'are'} not in this range: anyone with the
                link loses {dropped === 1 ? 'it' : 'them'}.
              </p>
            )
          )}
          {/* Q7, as in Settings' Update: the history is readable by anyone who
              holds the key. Through the proxy (P3-D4, "Old versions") a PUT
              overwrites and KV keeps no versions, so only a link that was
              ever committed has a history. */}
          <p className="rounded-md border border-notice-edge bg-notice px-2.5 py-2 text-[11px] text-notice-ink">
            {via === 'proxy' ? (
              <ProxyHistoryText host={target.host} />
            ) : (
              <>
                Git keeps every version you push, all under this one key, so anyone with the link
                can read the earlier ones too, notes you have since deleted included. If a version
                must not reach them, publish it as a new link instead.
              </>
            )}
          </p>
        </>
      )}

      {PROXY_SHARES_AVAILABLE && (
        <fieldset className="space-y-1">
          <legend className="mb-1 font-medium">How to publish</legend>
          <label className="flex items-start gap-2">
            <input
              type="radio"
              name="share-via"
              checked={via === 'proxy'}
              disabled={!proxyOffered || busy}
              onChange={() => setChosen('proxy')}
            />
            <span>
              Publish through the proxy
              {blocker && <span className="block text-[11px] text-muted">{blocker}</span>}
            </span>
          </label>
          <label className="flex items-start gap-2">
            <input
              type="radio"
              name="share-via"
              checked={via === 'download'}
              disabled={busy}
              onChange={() => setChosen('download')}
            />
            <span>Download the file (commit from the PC)</span>
          </label>
        </fieldset>
      )}

      {/* The owner's own stale-copy case: the proxy is tried before git, so
          an update committed to git does not reach visitors while a proxy
          copy exists. Shown on every build, a build without a proxy
          included, since the deployed app still tries the proxy first. */}
      {target?.host === 'proxy' && via === 'download' && (
        <p className="rounded-md border border-notice-edge bg-notice px-2.5 py-2 text-[11px] text-notice-ink">
          {PROXY_COPY_WINS_TEXT}
        </p>
      )}

      {failure && (
        <div className="rounded-md border border-danger-edge bg-danger px-2.5 py-2 text-[11px] text-danger-text">
          <p>{failure}</p>
          {failureLink && (
            <p className="mt-1 break-all font-mono select-all" aria-label="The link">
              {failureLink}
            </p>
          )}
        </div>
      )}

      <div className="flex gap-2">
        <Button onClick={onBack} disabled={busy}>
          Change the range
        </Button>
        {via === 'proxy' ? (
          <Button variant="primary" onClick={onPublishThroughProxy} disabled={busy}>
            {target ? 'Publish the update' : 'Publish'}
          </Button>
        ) : (
          <Button variant="primary" onClick={onPublish} disabled={busy}>
            {target ? 'Download the update' : 'Download the file'}
          </Button>
        )}
      </div>
      {resealing && <Spinner label="Sealing…" />}
      {uploading && <Spinner label="Publishing through the proxy…" />}
    </>
  );
}

/**
 * What link holders can read after an update through the proxy. A link only
 * ever on the proxy has no history: a PUT overwrites. One that was committed
 * keeps every committed version in git, and after this update its git copy is
 * an older fallback, served only when the proxy has none.
 */
function ProxyHistoryText({ host }: { host: ShareRecord['host'] }) {
  return host === 'proxy' ? (
    <>
      The proxy keeps only the newest version, so link holders can read this one and whatever they
      saved. If this link was ever committed to git as well, git still keeps those versions under
      this key.
    </>
  ) : (
    <>
      This link was committed to git, which keeps every version you pushed under this one key. From
      now on visitors get the proxy&apos;s copy, and the file in{' '}
      <code className="rounded bg-notice-strong px-1">public/shares/</code> is an older fallback you
      may delete. If a version must not reach link holders, publish it as a new link instead.
    </>
  );
}

function Published({
  sealed,
  link,
  via,
  copied,
  onCopy,
}: {
  sealed: Sealed;
  link: string;
  via: 'proxy' | 'download';
  copied: boolean;
  onCopy: () => void;
}) {
  if (via === 'proxy') {
    return (
      <>
        <p className="rounded-md border border-rule bg-parchment px-2.5 py-2 text-[11px]">
          {sealed.target ? 'Updated on the proxy. The link is unchanged. ' : 'Published on the proxy. '}
          {PROXY_LIVE_TEXT}
        </p>
        {sealed.target && sealed.target.host !== 'proxy' && (
          <p className="text-[11px] text-muted">
            The copy in <code className="rounded bg-rule/40 px-1">public/shares/</code> is now an
            older fallback, served only if the proxy has none. You may delete it from the repository.
          </p>
        )}
        <LinkBox sealed={sealed} link={link} via={via} copied={copied} onCopy={onCopy} />
      </>
    );
  }
  return (
    <>
      {/* The filename is load-bearing and browsers do rename downloads, so it
          is stated as a requirement rather than left as an incidental detail
          in step one. Getting it wrong produces a dead link whose error points
          at the link rather than at the file. */}
      {/* The same true thing Settings' Update says: share:add reads the id
          from the file's header and files it under this name, so a renamed
          download is fine through it; moved by hand, it must be renamed. */}
      <p className="rounded-md border border-rule bg-parchment px-2.5 py-2 text-[11px]">
        The file must be named exactly{' '}
        <code className="rounded bg-rule/40 px-1 break-all">
          {shareFileName(sealed.bundle.id)}
        </code>{' '}
        in <code className="rounded bg-rule/40 px-1">public/shares/</code>: the link looks the
        chapter up by that name. If your browser saved it under another name,{' '}
        <code className="rounded bg-rule/40 px-1">npm run share:add</code> files it under the
        right one, since it reads the id from the file; moved by hand, it must be renamed.
      </p>

      {sealed.target ? (
        <>
          {/* D3's wording. "Minutes" waits on the owner's curl measurement of
              raw.githubusercontent's cache (D5, "Checks → Owner only"), as
              Settings' Update does. */}
          <ol className="list-decimal space-y-1 pl-4 text-muted">
            <li>
              Downloaded ({formatBytes(sealed.bytes.length)}). The link is unchanged.
            </li>
            <li>
              Put it in <code className="rounded bg-rule/40 px-1">public/shares/</code> with{' '}
              <code className="rounded bg-rule/40 px-1 break-all">
                npm run share:add -- --replace &lt;the file&gt;
              </code>
              , replacing the published copy.
            </li>
            <li>
              Commit and push to <code className="rounded bg-rule/40 px-1">main</code>. Visitors
              see the new version on their next load, after GitHub&apos;s cache lets go of the old
              file (minutes).
            </li>
          </ol>
        </>
      ) : (
        <ol className="list-decimal space-y-1 pl-4 text-muted">
          <li>
            Downloaded ({formatBytes(sealed.bytes.length)}). Check the name matches above.
          </li>
          <li>
            Move it into <code className="rounded bg-rule/40 px-1">public/shares/</code> in the
            repository.
          </li>
          <li>
            Commit and push to <code className="rounded bg-rule/40 px-1">main</code>. No release is
            needed — the link works as soon as GitHub has the file.
          </li>
        </ol>
      )}

      <LinkBox sealed={sealed} link={link} via={via} copied={copied} onCopy={onCopy} />
    </>
  );
}

/** The link, Copy and Save, and where it is kept: the same after either way of publishing. */
function LinkBox({
  sealed,
  link,
  via,
  copied,
  onCopy,
}: {
  sealed: Sealed;
  link: string;
  via: 'proxy' | 'download';
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <>
      <div>
        <p className="mb-1 font-medium">The link</p>
        <p
          dir="ltr"
          className="mb-2 rounded border border-rule bg-parchment px-2 py-1.5 font-mono text-[10px] break-all"
        >
          {link}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={onCopy}>{copied ? 'Copied' : 'Copy link'}</Button>
          <Button
            onClick={() => downloadLink(sealed.bundle.id, link, sealed.bundle.title, via)}
          >
            Save link as a file
          </Button>
        </div>
      </div>

      <p className="text-[11px] text-muted">
        Saved under{' '}
        <a className="underline" href={hrefFor({ name: 'settings', tab: 'data' })}>
          Settings → Data → Published chapters
        </a>
        , where you can copy this link again or withdraw the share.
      </p>
    </>
  );
}
