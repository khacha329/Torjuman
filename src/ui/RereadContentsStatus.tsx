import { Spinner } from './kit';
import { rereadProgressLabel, type RereadResult, type RereadRunning } from './useRereadContents';

/**
 * Under a book's "Re-read contents": its progress with Cancel while it
 * runs, then what came of it. The Library's book menu and Settings →
 * Reference works show the same line.
 */
export function RereadContentsStatus({
  running,
  result,
  onCancel,
}: {
  running: RereadRunning | null;
  result: RereadResult | null;
  onCancel: () => void;
}) {
  if (running) {
    return (
      <div className="flex w-full flex-wrap items-center gap-2 text-[11px] text-muted">
        <Spinner label={rereadProgressLabel(running)} />
        <button type="button" onClick={onCancel} className="rounded-md px-2 py-1 underline hover:bg-parchment">
          Cancel
        </button>
      </div>
    );
  }
  if (!result) return null;
  if (result.tone === 'done') {
    return <p className="w-full text-[11px] text-muted">{result.message}</p>;
  }
  // Refused is a notice, as a refused name index is: the book is as it was.
  // An error is the section's own error style.
  const tone =
    result.tone === 'refused'
      ? 'border-notice-edge bg-notice text-notice-ink'
      : 'border-danger-edge bg-danger text-danger-text';
  return <p className={`w-full rounded-md border px-2 py-1.5 text-[11px] ${tone}`}>{result.message}</p>;
}
