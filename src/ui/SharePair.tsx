import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../app/AppContext';
import { useKeyChanges } from '../app/useKeyChanges';
import { useOnline } from '../app/useOnline';
import { formatBytes } from '../lib/format';
import { secrets } from '../services/secrets';
import { SHARE_MAX_BYTES } from '../share/bundle';
import {
  PROXY_LIVE_TEXT,
  PROXY_SHARES_AVAILABLE,
  proxyPublishBlocker,
  ShareNotRecordedError,
} from '../share/proxyShares';
import { publishPair, recordOfPair, sealBooks, type PairIds, type SealedPair } from '../share/publishPair';
import { shareLinkFromKeyText } from '../share/shareLink';
import type { ShareRecord } from '../types';
import { Button, Spinner } from './kit';

// Publishing a matn and its sharḥ for the owner's students, and updating it
// (docs/plans/share-matn-sharh.md, PR 5). The same panel on the matn's Sharh
// page and under Update in Settings → Published chapters: which of the two it
// does depends only on whether this device has a link for the pair already.
//
// The file is sealed as soon as the panel opens, so the size is its own, and
// again whenever something in it changes while the panel is open: a note
// settled on the Sharh page, the key. Nothing leaves the device before Publish.
// What changes while a file is being sent is sealed once that is over, as an
// update of it (publishPair.ts keeps the two from crossing).

type State =
  | { status: 'sealing' }
  | { status: 'refused'; message: string }
  | { status: 'ready'; sealed: SealedPair }
  | { status: 'live'; updated: boolean; link: string };

const linkOf = (record: ShareRecord) => shareLinkFromKeyText(record.id, record.key);

/** Why nothing can be sealed at all, or null. */
function keyProblem(key: string): string | null {
  if (!PROXY_SHARES_AVAILABLE) return 'This build has no proxy, and these books are published only through one.';
  if (!key) return 'Students translate with a Gemini key of its own. Save one first, in Settings → Publishing chapters.';
  // Q32: anyone with the link can read it, and its quota would be the owner's.
  if (key === secrets.getProviderKey('gemini')) {
    return 'The Gemini key for shared chapters is the one you translate with yourself. Make a separate one, in a Google project of its own, and save it in Settings → Publishing chapters.';
  }
  return null;
}

export function SharePair({
  pair,
  stamp,
  onClose,
  onStored,
}: {
  pair: PairIds;
  /** Changes when the matches do, so that what is published is what the page shows. */
  stamp?: number;
  onClose: () => void;
  onStored?: () => void | Promise<void>;
}) {
  const { storage, activeProfile, glossary } = useApp();
  useKeyChanges();
  const online = useOnline();
  const [state, setState] = useState<State>({ status: 'sealing' });
  const [copied, setCopied] = useState(false);
  const { matnShamelaId, sharhShamelaId } = pair;
  const key = secrets.getShareReaderKey();
  const problem = keyProblem(key);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  /** All a sealed file depends on: a new object whenever any of it changes. */
  const inputs = useMemo(
    () => ({ storage, matnShamelaId, sharhShamelaId, stamp, key, profile: activeProfile, glossary, attempt }),
    [storage, matnShamelaId, sharhShamelaId, stamp, key, activeProfile, glossary, attempt],
  );
  const published = useRef<typeof inputs | null>(null);

  useEffect(() => {
    if (problem || sending || published.current === inputs) return;
    const abort = new AbortController();
    setState({ status: 'sealing' });
    const seal = async () => {
      const before = await recordOfPair(inputs.storage, inputs);
      const reader = { geminiKey: inputs.key, profile: inputs.profile, glossary: inputs.glossary };
      const sealed = await sealBooks(inputs.storage, inputs, reader, before, abort.signal);
      if (!abort.signal.aborted) setState({ status: 'ready', sealed });
    };
    seal().catch((cause: unknown) => {
      if (abort.signal.aborted) return;
      // No message here is known to hold the key; this is so that none ever can.
      const message = (cause instanceof Error ? cause.message : String(cause)).split(inputs.key).join('…');
      setState({ status: 'refused', message });
    });
    return () => abort.abort();
  }, [inputs, problem, sending]);

  const publish = async (sealed: SealedPair) => {
    setSending(true);
    setFailure(null);
    try {
      const stored = await publishPair(storage, sealed, { token: secrets.getPublishToken() });
      published.current = inputs;
      setState({ status: 'live', updated: sealed.before !== null, link: linkOf(stored) });
    } catch (cause) {
      // Fixed sentences or a storage error's: neither holds a key. Sealed again
      // then, from whatever record there is now.
      setFailure(
        cause instanceof ShareNotRecordedError
          ? 'The update is online under the same link, but this device could not record it. Publish the update again to record it.'
          : cause instanceof Error ? cause.message : 'Nothing was published.',
      );
      setAttempt((count) => count + 1);
    }
    setSending(false);
    await onStored?.();
  };

  const copy = (link: string) => {
    navigator.clipboard.writeText(link).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      },
      () => setCopied(false),
    );
  };

  const box = 'rounded-md border border-notice-edge bg-notice px-3 py-2 text-notice-ink';
  const body = () => {
    if (problem) return <p className={box}>{problem}</p>;
    if (state.status === 'sealing') return <Spinner label="Preparing both books…" />;
    if (state.status === 'refused') return <p className={box}>{state.message}</p>;
    if (state.status === 'live') {
      return (
        <>
          <p>
            {state.updated ? 'Updated. The link is the same as before. ' : 'Published. Send this link to your students. '}
            {PROXY_LIVE_TEXT}
          </p>
          <LinkText link={state.link} />
        </>
      );
    }
    const { sealed } = state;
    const { before } = sealed;
    const size = sealed.bytes.length;
    const blocker =
      size > SHARE_MAX_BYTES
        ? 'These two books are too large to publish: the limit is 1 MiB.'
        : proxyPublishBlocker({ tokenSaved: secrets.getPublishToken() !== '', online, bytes: size });
    return (
      <>
        <p>
          Both whole books, {sealed.record.blocks.toLocaleString()} paragraphs, {formatBytes(size)}. Your profile and
          glossary go with them, for the students&apos; translations. Your cards, marks and own translations do not.
        </p>
        {sealed.unsure > 0 && (
          <p>
            {sealed.unsure.toLocaleString()} {sealed.unsure === 1 ? 'note is' : 'notes are'} not sure. Students see{' '}
            {sealed.unsure === 1 ? 'it' : 'them'} marked “Place not certain”.
          </p>
        )}
        <p className={box}>
          The Gemini key for shared chapters is inside. Anyone who has the link can find it and use it, so keep a low
          limit on it at Google. Withdrawing the link does not take the key back: only deleting it at Google does.
        </p>
        {before && (
          <p>
            Published before (rev {before.revision ?? 1}, {new Date(before.updatedAt ?? before.createdAt).toLocaleDateString()}
            ). This replaces it under the same link.
          </p>
        )}
        {blocker && <p className="text-muted">{blocker}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" onClick={() => void publish(sealed)} disabled={sending || blocker !== null}>
            {before ? 'Publish the update' : 'Publish'}
          </Button>
          {before && <Button onClick={() => copy(linkOf(before))}>{copied ? 'Copied' : 'Copy link'}</Button>}
          {sending && <Spinner label="Publishing…" />}
        </div>
      </>
    );
  };

  return (
    <section aria-label="Share with students" className="mt-3 space-y-3 rounded-md border border-rule bg-parchment px-3 py-3 text-sm">
      {failure && (
        <p role="alert" className="rounded-md border border-danger-edge bg-danger px-3 py-2 text-danger-text">
          {failure}
        </p>
      )}
      {body()}
      <div className="flex gap-2">
        {state.status === 'live' && <Button onClick={() => copy(state.link)}>{copied ? 'Copied' : 'Copy link'}</Button>}
        <Button onClick={onClose} disabled={sending}>
          Close
        </Button>
      </div>
    </section>
  );
}

function LinkText({ link }: { link: string }) {
  return (
    <p dir="ltr" aria-label="The link" className="mt-1 rounded border border-rule bg-surface px-2 py-1.5 font-mono text-[11px] break-all text-ink select-all">
      {link}
    </p>
  );
}
