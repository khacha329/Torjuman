import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../app/AppContext';
import { isBiographicalWork, rebuildBiographyIndex } from '../biography/service';
import type { ContentsProgress } from '../ingest/expandContents';
import { rereadContents, type ContentsSource, type RereadOutcome } from '../ingest/rereadContents';
import type { Book } from '../types';

// "Re-read contents" as the Library's book menu and Settings → Reference
// works both run it (reference-works plan, step 3): the re-read itself is
// `ingest/rereadContents.ts`; this holds which book is being read, its
// progress, Cancel, and what came of it, and rebuilds a biographical work's
// name index once its contents are written — `ingest` does not import
// `biography`, and the name index is built from the contents alone.

export interface RereadRunning {
  bookId: string;
  source: ContentsSource;
  /** Shamela's branches read so far; null before the first count and for turath's single file. */
  progress: ContentsProgress | null;
}

export interface RereadResult {
  bookId: string;
  /** 'done' when the contents were written, 'refused' when nothing was, 'error' when it failed. */
  tone: 'done' | 'refused' | 'error';
  message: string;
}

const SOURCE_NAME: Record<ContentsSource, string> = { shamela: 'Shamela', turath: 'turath.io' };

function describe(outcome: Extract<RereadOutcome, { kind: 'replaced' }>): string {
  const parts = [`${outcome.kept.toLocaleString()} kept`, `${outcome.added.toLocaleString()} new`];
  if (outcome.dropped > 0) parts.push(`${outcome.dropped.toLocaleString()} dropped`);
  return (
    `Contents re-read from ${SOURCE_NAME[outcome.source]}: ${outcome.before.toLocaleString()} → ` +
    `${outcome.after.toLocaleString()} entries (${parts.join(', ')}).`
  );
}

export function useRereadContents(onWritten?: () => void) {
  const { http, storage, crawler } = useApp();
  const [running, setRunning] = useState<RereadRunning | null>(null);
  const [result, setResult] = useState<RereadResult | null>(null);
  const controller = useRef<AbortController | null>(null);

  // Leaving the screen cancels: nothing would show its progress or result.
  useEffect(() => () => controller.current?.abort(), []);

  const start = useCallback(
    async (book: Book, source: ContentsSource) => {
      if (controller.current) return;
      const abort = new AbortController();
      controller.current = abort;
      setResult(null);
      setRunning({ bookId: book.id, source, progress: null });
      try {
        const outcome = await rereadContents(http, storage, book, source, {
          signal: abort.signal,
          onProgress: (progress) => setRunning({ bookId: book.id, source, progress }),
          isCrawling: () => crawler.isRunning && crawler.current?.bookId === book.id,
        });
        if (outcome.kind === 'refused') {
          setResult({ bookId: book.id, tone: 'refused', message: outcome.reason });
          return;
        }
        let message = describe(outcome);
        if (isBiographicalWork(book)) {
          const index = await rebuildBiographyIndex(storage, book);
          message +=
            index.entries.length > 0
              ? ` Name index: ${index.entries.length.toLocaleString()} entries.`
              : ` Still no name index: ${index.refusedBecause ?? 'no entry was found'}.`;
        }
        setResult({ bookId: book.id, tone: 'done', message });
        onWritten?.();
      } catch (error) {
        if (abort.signal.aborted) {
          setResult({ bookId: book.id, tone: 'refused', message: 'Cancelled. Nothing was changed.' });
        } else {
          setResult({
            bookId: book.id,
            tone: 'error',
            message: `Could not re-read the contents: ${error instanceof Error ? error.message : String(error)}`,
          });
        }
      } finally {
        controller.current = null;
        setRunning(null);
      }
    },
    [http, storage, crawler, onWritten],
  );

  const cancel = useCallback(() => controller.current?.abort(), []);
  const dismiss = useCallback(() => setResult(null), []);

  return { running, result, start, cancel, dismiss };
}

/** "Reading contents: 40 of 109 branches" while Shamela's are read; turath's one file has no count. */
export function rereadProgressLabel(running: RereadRunning): string {
  if (running.source === 'turath') return 'Downloading turath.io’s file…';
  const progress = running.progress;
  if (!progress || progress.found === 0) return 'Reading the contents from Shamela…';
  return `Reading contents: ${progress.done.toLocaleString()} of ${progress.found.toLocaleString()} ${
    progress.found === 1 ? 'branch' : 'branches'
  }`;
}
