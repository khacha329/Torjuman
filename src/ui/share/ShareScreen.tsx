import { useCallback, useEffect, useMemo, useState } from 'react';
import { StorageOverride, useApp } from '../../app/AppContext';
import { ReadOnlyContext } from '../../app/readOnly';
import type { Route } from '../../app/router';
import { SharedPairContext, type SharedPair } from '../../app/sharedPair';
import { fromBase64Url } from '../../share/crypto';
import { loadShare, ShareLoadError } from '../../share/loadShare';
import { hadithIn, isPair, readerOf, type PairBundle } from '../../share/pairBundle';
import { PairStorageAdapter } from '../../share/PairStorageAdapter';
import { ShareStorageAdapter } from '../../share/ShareStorageAdapter';
import { visitKeyFor } from '../../share/visitKey';
import type { ShareBundle } from '../../share/bundle';
import { Button, Spinner } from '../kit';
import { ReaderScreen } from '../reader/ReaderScreen';

// A shared chapter, or a shared matn and its sharḥ, opened from a link.
//
// ---------------------------------------------------------------------------
// The visitor arriving here has nothing
//
// No account, no key, no imported books, and quite possibly no idea what this
// app is — they were sent a link by someone in a study circle. So this screen
// carries the whole burden of explaining itself: what they are looking at,
// which work it is from, that it is one chapter and not the book, and how to
// leave. Everything below the banner is the ordinary reader, which is the
// point; only the framing is new.
//
// And every failure must land as a sentence, never as a blank page. A link
// that has gone stale is the normal end state of a share — the file was
// removed, or the format moved on — and it has to read as that rather than as
// the app being broken.
// ---------------------------------------------------------------------------

/**
 * Keep shared chapters out of search results.
 *
 * `robots.txt` disallows the bundle files themselves, but the chapter is
 * *rendered* at the app's own URL, which must stay indexable — so the rule
 * cannot live in a static file and is applied to the document only while a
 * share is on screen. Removed on unmount, or leaving a share would leave the
 * whole app hidden from search for the rest of the session.
 *
 * This is politeness toward crawlers that read it, not a control. What actually
 * keeps a bundle private is that it is encrypted and the key is in the
 * fragment, which no crawler ever sees.
 */
function useNoIndex(): void {
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    return () => {
      meta.remove();
    };
  }, []);
}

type State =
  | { status: 'loading' }
  | { status: 'ready'; shared: ShareBundle | PairBundle }
  | { status: 'error'; message: string; detail: string | null };

export function ShareScreen({ id, keyText, bookId, blockId }: {
  id: string;
  keyText: string;
  /** Which of a shared pair's two books, and where in it. A chapter has neither. */
  bookId?: string;
  blockId?: string;
}) {
  const { storage } = useApp();
  const [state, setState] = useState<State>({ status: 'loading' });

  useNoIndex();

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });

    (async () => {
      // The key is decoded here rather than in the router: a link truncated by
      // a chat client is a broken link with a reason, not an unmatched route
      // that silently drops the visitor on an empty library.
      let key: Uint8Array;
      try {
        key = fromBase64Url(keyText);
      } catch {
        key = new Uint8Array();
      }
      if (key.length !== 32) {
        if (!cancelled) {
          setState({
            status: 'error',
            message: 'This link is incomplete.',
            detail:
              'The part after the last slash carries the key that unlocks the chapter, and it is missing or truncated. Messaging apps sometimes cut long links — ask for it again, as a plain link rather than a preview.',
          });
        }
        return;
      }

      try {
        const shared = await loadShare({ id, key });
        if (!cancelled) setState({ status: 'ready', shared });
      } catch (cause) {
        if (cancelled) return;
        setState({
          status: 'error',
          message: cause instanceof Error ? cause.message : String(cause),
          detail: cause instanceof ShareLoadError ? cause.detail : null,
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [id, keyText]);

  // Rebuilt only when the bundle changes, never on every render: the adapter
  // indexes the bundle's narrators and blocks in its constructor, and handing
  // the reader a new adapter identity would re-run every load effect it has.
  const shared = state.status === 'ready' ? state.shared : null;
  const shareStorage = useMemo(() => {
    if (!shared) return null;
    return isPair(shared) ? new PairStorageAdapter(shared, storage) : new ShareStorageAdapter(shared, storage);
  }, [shared, storage]);

  const routeTo = useCallback(
    (book: string, block?: string): Route => ({ name: 'share', id, key: keyText, bookId: book, blockId: block }),
    [id, keyText],
  );
  // Held in memory only: it carries the sealed Gemini key.
  const pair = useMemo<SharedPair | null>(() => {
    if (!shared || !isPair(shared)) return null;
    const hadith = new Map([shared.matn, shared.sharh].map((book) => [book.sourceBook.bookId, hadithIn(book)]));
    return {
      matnId: shared.matn.sourceBook.bookId,
      sharhId: shared.sharh.sourceBook.bookId,
      reader: readerOf(shared),
      routeTo,
      hadithOf: (book) => hadith.get(book),
      keyFor: (block) => visitKeyFor(shared.id, block),
    };
  }, [shared, routeTo]);

  if (state.status === 'loading') {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner label="Opening the shared chapter…" />
      </div>
    );
  }

  if (state.status === 'error') {
    return <ShareError message={state.message} detail={state.detail} />;
  }

  // No banner above the reader.
  //
  // There was one, naming the work and offering a way out. It is gone because
  // the reader's own header already does both jobs: it prints the book's title
  // in Arabic, and its "← Library" control leaves the share route exactly as a
  // dedicated exit would. A second bar restating that was a strip of vertical
  // space on a tablet spent telling the reader something the screen already
  // said.
  //
  // What is genuinely lost is the author and publisher line. That is a real
  // cost — attribution matters for material taken from someone's edition — and
  // it is accepted here rather than overlooked, because the work itself is
  // still named and a visitor is being handed one chapter by someone who will
  // be teaching it to them, not an anonymous extract.
  // A pair opens on its matn, and at the sharḥ only where the address says so.
  const open = isPair(state.shared)
    ? [state.shared.sharh, state.shared.matn].find((book) => book.sourceBook.bookId === bookId) ?? state.shared.matn
    : state.shared;
  const openId = open.sourceBook.bookId;
  return (
    <ReadOnlyContext.Provider value={true}>
      <SharedPairContext.Provider value={pair}>
        <StorageOverride storage={shareStorage!}>
          {/* Keyed by book for the reason App gives its reader a key: the two
              books of a pair follow each other in place. */}
          <ReaderScreen key={openId} bookId={openId} startBlockId={pair ? blockId : undefined} />
        </StorageOverride>
      </SharedPairContext.Provider>
    </ReadOnlyContext.Provider>
  );
}


function ShareError({ message, detail }: { message: string; detail: string | null }) {
  return (
    <div dir="ltr" className="ltr-isolate flex h-full items-center justify-center p-8">
      <div className="max-w-md rounded-lg border border-rule bg-surface p-6">
        <p className="mb-2 text-base font-semibold">{message}</p>
        {detail && <p className="mb-3 text-sm text-muted">{detail}</p>}
        <p className="mb-4 text-sm text-muted">
          Shared chapters are published one at a time and can be withdrawn, so a link
          that worked before may simply be gone. Whoever sent it can publish it again.
        </p>
        {/* Retry, and nothing else. "Go to the library" used to sit beside it
            and was the wrong offer twice over: the visitor has no library, so
            it led to an empty screen, and it turned a broken link into a door
            into an app they never asked for. A failed share is a dead end, and
            saying so plainly is better than inventing somewhere to send them. */}
        <Button onClick={() => window.location.reload()}>Try again</Button>
      </div>
    </div>
  );
}
