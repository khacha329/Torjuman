import { PROXY_URL } from '../platform/http/proxyUrl';
import type { StorageAdapter } from '../platform/storage/StorageAdapter';
import type { ShareRecord } from '../types';
import { SHARE_MAX_BYTES } from './bundle';

// Publishing a shared chapter through the proxy, from the tablet.
//
// The Worker's /shares/<id> route (proxy/worker.js, handleShares) stores the
// sealed file under its id; the visitor's app tries it first (shareLink.ts,
// shareUrls). This is the owner's half: a PUT to publish or update, a DELETE
// to withdraw, both carrying the publishing token. docs/plans/share-updates.md,
// part 3 (P3-D2, P3-D4), has the whole design.
//
// Like the relay (library/relayTransfer.ts), this is a bare fetch to the
// Worker, not a route in the three forwarding tables of trap 11: nothing is
// forwarded anywhere, and the dev server has no KV to stand in for it. A
// build without a proxy has no proxy publishing, and the download path
// remains.
//
// The token is passed in by the caller, which reads it from
// services/secrets.ts; this module does not import services (P3-D8). It goes
// into one place only: the X-Publish-Token header of a request to the
// Worker's /shares/. It is never in a URL, a log line or an error message:
// every message below is a fixed string or the Worker's own fixed JSON
// `error`, and the token is never interpolated into either.

/** Tried three times on a 5xx or a dropped connection, as the relay is; a 4xx is final. */
const ATTEMPTS = 3;

/** The header the Worker reads the token from (worker.js, PUBLISH_TOKEN_HEADER). */
const PUBLISH_TOKEN_HEADER = 'X-Publish-Token';

/** True when this build was given a proxy, so publishing through it can be offered. */
export const PROXY_SHARES_AVAILABLE = PROXY_URL !== '';

/** The parts of the environment this needs, so it can be tested without a network. */
export interface ProxyShareOptions {
  /** The publishing token, read by the caller through services/secrets.ts. */
  token: string;
  base?: string;
  fetch?: typeof fetch;
}

/**
 * What went wrong, as a kind the share sheet can act on and a sentence it can
 * show. Each sentence names the proxy as the one that answered, where it did
 * (DECISIONS 9: the Worker's own answers are named as the Worker's).
 */
export type ProxyShareFailure =
  | 'no-proxy'
  | 'no-token'
  | 'too-large'
  | 'refused-token'
  | 'not-set-up'
  | 'unreachable'
  | 'refused'
  | 'server';

export class ProxyShareError extends Error {
  readonly kind: ProxyShareFailure;

  constructor(kind: ProxyShareFailure, message: string) {
    super(message);
    this.name = 'ProxyShareError';
    this.kind = kind;
  }
}

/** The Worker's URL for a share: where the PUT and DELETE go, and the visitor's first GET. */
export function proxyShareUrl(id: string, base: string = PROXY_URL): string {
  return `${base.replace(/\/+$/, '')}/shares/${id}`;
}

/**
 * Publish or update a share: PUT its sealed bytes under its id.
 *
 * The same call does both, since the Worker overwrites and keeps no versions.
 * It resolves only on the Worker's 204, so a caller that writes the share's
 * record afterwards never records a share that is not stored.
 */
export async function putShare(id: string, bytes: Uint8Array, options: ProxyShareOptions): Promise<void> {
  // Refused here before anything is sent, with the Worker's own cap: the
  // Worker would refuse it too (413), after an upload of up to a megabyte.
  if (bytes.byteLength > SHARE_MAX_BYTES) {
    throw new ProxyShareError('too-large', 'Too large to publish through the proxy.');
  }
  await send(options, 'PUT', id, bytes);
}

/**
 * Withdraw a share from the Worker: DELETE its id.
 *
 * Resolves on the Worker's 204, which it gives whether or not the id was
 * there, so a withdraw repeated after a lost answer is harmless. The caller
 * forgets its record only after this resolves, so a failure leaves the key in
 * place for a retry.
 */
export async function deleteShare(id: string, options: ProxyShareOptions): Promise<void> {
  await send(options, 'DELETE', id);
}

async function send(
  options: ProxyShareOptions,
  method: 'PUT' | 'DELETE',
  id: string,
  body?: Uint8Array,
): Promise<void> {
  const base = options.base ?? PROXY_URL;
  if (!base) {
    throw new ProxyShareError('no-proxy', 'This build has no proxy, so it cannot publish through one.');
  }
  // Checked here so that no request ever carries an empty token header: the
  // Worker would answer 401, but the sheet can say what to do instead.
  if (options.token.trim() === '') {
    throw new ProxyShareError('no-token', 'Add a publishing token in Settings → Publishing chapters.');
  }
  const doFetch = options.fetch ?? fetch;
  const headers: Record<string, string> = { [PUBLISH_TOKEN_HEADER]: options.token };
  if (body) headers['Content-Type'] = 'application/octet-stream';

  let last: ProxyShareError | null = null;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    let response: Response;
    try {
      response = await doFetch(proxyShareUrl(id, base), {
        method,
        headers,
        body: body as BodyInit | undefined,
      });
    } catch {
      // The browser says nothing useful here, and its own text is not ours
      // to repeat. A Worker without this route lands here too: its preflight
      // does not allow PUT or DELETE, so the browser refuses before sending,
      // and fetch throws exactly as it does for a dropped connection.
      last = new ProxyShareError(
        'unreachable',
        'Could not reach the proxy. If this keeps happening while you are online, the proxy cannot store shares yet and needs redeploying.',
      );
      if (attempt < ATTEMPTS) await wait(attempt);
      continue;
    }
    if (response.ok) return;
    const failure = await mapped(response);
    // A 4xx will not change on a retry; a 5xx might, except 501, which is a
    // Worker with no share storage and stays so until the owner sets it up.
    if (response.status < 500 || response.status === 501) throw failure;
    last = failure;
    if (attempt < ATTEMPTS) await wait(attempt);
  }
  throw last ?? new ProxyShareError('server', 'The proxy did not answer.');
}

function wait(attempt: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
}

/** The Worker's answer as a failure: the statuses the sheet acts on, then its own words. */
async function mapped(response: Response): Promise<ProxyShareError> {
  switch (response.status) {
    case 401:
      return new ProxyShareError('refused-token', 'The proxy refused the publishing token.');
    case 413:
      return new ProxyShareError('too-large', 'Too large to publish through the proxy.');
    case 501:
      return new ProxyShareError('not-set-up', 'This proxy has no share storage yet.');
  }
  const said = await workerError(response);
  const words = said ? `The proxy said: ${said}` : `The proxy answered ${response.status}.`;
  return new ProxyShareError(response.status < 500 ? 'refused' : 'server', words);
}

/** The Worker's fixed JSON `error`, or null when the answer is not the Worker's JSON. */
async function workerError(response: Response): Promise<string | null> {
  try {
    const body = (await response.json()) as { error?: unknown };
    return typeof body.error === 'string' && body.error !== '' ? body.error : null;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------ the records
//
// The share sheet and Settings' Update both publish a sealed file either way,
// and both must leave the record saying where visitors are served it from
// (ShareRecord.host). These two are that rule, once.

/**
 * The record to store after a file was downloaded to be committed.
 *
 * A record the file updates keeps its `host`: when the link already has a
 * copy on the proxy, visitors are served that copy before any file in git
 * (shareLink.ts, shareUrls), so the record must still say 'proxy', for the
 * warning on the next update and for Withdraw to delete it there. A new link
 * has no host, which reads as 'repo'.
 */
export function recordAfterDownload(record: ShareRecord, target: ShareRecord | null): ShareRecord {
  return target?.host ? { ...record, host: target.host } : record;
}

/**
 * The file is on the proxy, but this device could not record it, after one
 * retry (the owner's answer of 2026-12-14, question 6). The caller shows the
 * message and the link: on a first publish the link is then the only place
 * the key exists, and on an update the record still describes the version
 * before. Its message holds no key and no token.
 */
export class ShareNotRecordedError extends Error {
  readonly isUpdate: boolean;

  constructor(isUpdate: boolean) {
    super(
      isUpdate
        ? 'The update is published on the proxy, and visitors get it, but this device could not save its record, so Published chapters still describes the version before. Until the record is saved, Withdraw in Settings may not remove this copy from the proxy; publishing the update again saves it. The link is unchanged; it is below.'
        : 'The chapter is published on the proxy, and the link below works, but this device has no record of it: it is not in Published chapters, and cannot be updated or withdrawn from here. Keep the link. It holds the only copy of the key.',
    );
    this.name = 'ShareNotRecordedError';
    this.isUpdate = isUpdate;
  }
}

/**
 * Put a sealed file on the proxy, then store its record as hosted there.
 *
 * The record is written only after the Worker's 204, so a record never names
 * a proxy copy that is not stored. A failed write is tried once more; if that
 * fails too, ShareNotRecordedError says so and the caller shows the link (the
 * owner's answer of 2026-12-14, question 6). A first publish is not deleted
 * from the proxy again, as step 14 did: the owner asked for the link to be
 * shown, and a link shown for a file just deleted would be a dead one. The
 * cost is a file on the proxy that only the link reaches, which the owner
 * can withdraw by hand (proxy/README.md) if the link is lost.
 */
export async function publishThroughProxy(
  storage: StorageAdapter,
  sealed: { bytes: Uint8Array; record: ShareRecord },
  isUpdate: boolean,
  options: ProxyShareOptions,
): Promise<ShareRecord> {
  await putShare(sealed.record.id, sealed.bytes, options);
  const stored: ShareRecord = { ...sealed.record, host: 'proxy' };
  try {
    await storage.putShareRecord(stored);
  } catch {
    try {
      await storage.putShareRecord(stored);
    } catch {
      throw new ShareNotRecordedError(isUpdate);
    }
  }
  return stored;
}

/**
 * Why publishing a file through the proxy cannot be offered now, as the
 * sentence to show beside the disabled choice, or null when it can. Checked
 * before the owner presses anything, in the order the owner can act on: a
 * build with no proxy offers no choice at all (null here is not reached for
 * it: callers test PROXY_SHARES_AVAILABLE first).
 */
export function proxyPublishBlocker(state: { tokenSaved: boolean; online: boolean; bytes: number }): string | null {
  if (!state.tokenSaved) return 'Add a publishing token in Settings → Publishing chapters.';
  if (!state.online) return 'Offline: publishing through the proxy needs a connection.';
  if (state.bytes > SHARE_MAX_BYTES) return 'Too large to publish through the proxy (over 1 MiB). Download it instead, or choose a narrower range.';
  return null;
}

/** What a visitor sees after a publish or update through the proxy (P3-D5's propagation figure). */
export const PROXY_LIVE_TEXT =
  'Live now. Visitors who already have it open see the new version when they reload. Some places may see the old one for about a minute, sometimes more.';

/**
 * The plain warning for downloading an update of a link that has a copy on
 * the proxy: visitors are served the proxy's copy first, so a file committed
 * to git is not what they see.
 */
export const PROXY_COPY_WINS_TEXT =
  'This link has a copy on the proxy, and visitors are served that copy before any file in git, so a file you download and commit will not be what they see. Publish this update through the proxy instead.';
