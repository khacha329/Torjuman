import { useCallback, useEffect, useState } from 'react';
import * as selectionLog from '../../services/selectionLog';
import { Button } from '../kit';
import { Section } from './Section';

// Settings → About → Selection log: the reader's selection log, copied out as
// plain text (docs/plans/selection.md, Design 2 and step P2).
//
// Selection fails on the tablet and is diagnosed on the PC; this is the
// bridge, as "This build" is for a bug report. Shown only while Experimental
// features is on (the owner's answer to the plan's Q4), because that is when
// the reader records: with it off the log stays empty and the section would
// only say so. Nothing is added to the reader itself.

export function SelectionLogSection() {
  const [count, setCount] = useState(() => selectionLog.selectionRecords().length);
  const [copied, setCopied] = useState(false);

  useEffect(
    () => selectionLog.subscribe(() => setCount(selectionLog.selectionRecords().length)),
    [],
  );

  const copy = useCallback(async () => {
    const text = selectionLog.formatSelectionLog(__APP_VERSION__);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // As in "This build": clipboard access can be refused, and on a tablet
      // that is common enough that failing silently would be the wrong
      // answer. Fall back to a selectable prompt the report can be copied
      // out of by hand.
      window.prompt('Copy this into the bug report:', text);
    }
  }, []);

  return (
    <Section
      title="Selection log"
      description="What the reader saw of each selection this session: touches, taps, selection changes, and the passage each action resolved to. Recorded only while Experimental features is on. Cleared on reload."
    >
      <p className="text-sm">
        {count === 1 ? '1 record' : `${count} records`} kept (the last{' '}
        {selectionLog.CAPACITY}).
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button onClick={() => void copy()}>Copy selection report</Button>
        <Button onClick={selectionLog.clearSelectionLog}>Clear</Button>
        {copied && <span className="text-xs text-muted">Copied to the clipboard.</span>}
      </div>

      <p className="mt-3 text-[11px] text-muted">
        Contains no API keys and never a whole selection: each one is its length
        and its first and last {selectionLog.EXCERPT} characters.
      </p>
    </Section>
  );
}
