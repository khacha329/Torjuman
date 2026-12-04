// What the reader saw of a selection, kept where the owner can copy it out.
//
// ---------------------------------------------------------------------------
// Why it exists
//
// Selection goes wrong on the tablet, in DuckDuckGo's WebView, and nowhere
// else: the native handles, the system action bar and the order in which
// Android sends `selectionchange`, `pointerup` and `click` are the browser's,
// and none of them can be inspected there (no remote debugging). A report that
// says "the selection jumped" cannot be acted on; one that lists the touches,
// the selection changes and the passage each action resolved to can. This is
// that list (docs/plans/selection.md, Design 2 and step P2).
//
// ---------------------------------------------------------------------------
// A ring buffer, not storage
//
// A module singleton in the manner of `retrievalLog`, in memory only, for the
// same reasons: nothing to migrate, clear or keep out of a backup, and the
// question it answers is about the current session. It survives a navigation,
// so the report can be copied from Settings after reading; not a reload. It
// keeps the last CAPACITY records.
//
// It records only while the reader says so (`setRecording`, which the reader
// calls with Experimental features). The module reads no settings: `services`
// sits below `app`, and the flag is the reader's to pass. While recording is
// off every entry point returns after one boolean test, so the hot paths that
// call it (each raw `selectionchange`, each debounced peek) cost nothing more.
// The listeners that only feed it (pointer, click, viewport) are not attached
// at all while it is off (BlockList).
//
// ---------------------------------------------------------------------------
// What must never appear here
//
// The retrieval log's rules, verbatim:
//
// No API keys, in any field, ever — not in a URL, not in a header dump, not in
// an error message. Call sites pass event facts (a pointer type, a rounded
// position, a block id and an offset, an action's name); nothing here reads a
// setting, a header or `localStorage`, so the rule holds by construction
// rather than by vigilance.
//
// Book text is different: an excerpt is often the only way to see that the
// wrong passage was resolved, so short quotations are allowed and capped. Here
// the cap is the owner's answer to the plan's Q5: a selection is recorded as
// its length and its first and last EXCERPT characters (`excerpt`), never
// whole. Reports go into a PR only from the synthetic books the checks build.
// ---------------------------------------------------------------------------

/**
 * What a record is about.
 *
 * `state` is the selection controller's: each transition between `idle`,
 * `selecting`, `settled` and `acting` with its cause, and each tap it refused
 * with the reason (P4c). `restore` and `loss` are kept for the step that
 * produces them, so the report's vocabulary is fixed now: a selection
 * restored after the WebView dropped it, or lost for good, in P6. Nothing
 * records those two yet.
 */
export type SelectionLogKind =
  /** Once per session, when recording first starts: which browser this is. */
  | 'session'
  /** The debounced peek, with the raw events counted since the last one. */
  | 'selectionchange'
  | 'pointerdown'
  | 'pointerup'
  | 'pointercancel'
  | 'click'
  | 'dblclick'
  | 'contextmenu'
  /** An action tapped, with the anchor it resolved at that moment. */
  | 'action'
  /** The viewport's size or orientation changed. */
  | 'viewport'
  /** P4: the selection controller's state transitions. */
  | 'state'
  /** P6: a selection restored, or lost. */
  | 'restore'
  | 'loss';

export type SelectionLogValue = string | number | boolean | null;

export type SelectionLogFields = Readonly<Record<string, SelectionLogValue>>;

export interface SelectionRecord {
  /** Monotonic, so the order of two events in the same millisecond is kept. */
  id: number;
  at: number;
  kind: SelectionLogKind;
  /** Flat, so a record is one line in the report and one JSON object on a wire. */
  fields: SelectionLogFields;
}

/**
 * How many records to keep.
 *
 * A long-press, a handle drag and an action make a dozen or so: four pointer
 * events, a click, two or three debounced peeks, the action. Raw
 * `selectionchange` events are counted, not kept, so a drag does not flood it.
 * 500 is a reading session's worth of selections.
 */
export const CAPACITY = 500;

/** Characters kept from each end of a selection's text (Q5). */
export const EXCERPT = 12;

/**
 * Receives each new record, and `null` when the log is cleared.
 *
 * One record at a time rather than the whole buffer, because the dev hook
 * (P3) sends each record to the dev server as it is made.
 */
export type SelectionLogListener = (record: SelectionRecord | null) => void;

const listeners = new Set<SelectionLogListener>();
/** Oldest first, at most CAPACITY. */
let records: SelectionRecord[] = [];
let nextId = 1;
let recording = false;
/** Raw `selectionchange` events since the last recorded peek. */
let rawSelectionChanges = 0;
let sessionRecorded = false;

/** Start or stop recording. The reader passes Experimental features. */
export function setRecording(on: boolean): void {
  recording = on;
  if (on && !sessionRecorded) {
    sessionRecorded = true;
    record('session', {
      agent: typeof navigator === 'undefined' ? null : navigator.userAgent,
      touchPoints: typeof navigator === 'undefined' ? null : navigator.maxTouchPoints,
    });
  }
}

export function isRecording(): boolean {
  return recording;
}

/** Count one raw `selectionchange`. The next peek's record carries the count. */
export function noteSelectionChange(): void {
  if (!recording) return;
  rawSelectionChanges++;
}

/** Record one event. Never throws — diagnostics must not break the thing they
 *  are diagnosing. */
export function record(kind: SelectionLogKind, fields: SelectionLogFields = {}): void {
  if (!recording) return;
  try {
    const entry: SelectionRecord = {
      id: nextId++,
      at: Date.now(),
      kind,
      fields:
        kind === 'selectionchange'
          ? { raw: rawSelectionChanges, ...fields }
          : fields,
    };
    if (kind === 'selectionchange') rawSelectionChanges = 0;
    records.push(entry);
    if (records.length > CAPACITY) records.splice(0, records.length - CAPACITY);
    for (const listener of listeners) listener(entry);
  } catch {
    // Deliberately swallowed.
  }
}

/** The records kept, oldest first. */
export function selectionRecords(): readonly SelectionRecord[] {
  return records;
}

export function clearSelectionLog(): void {
  records = [];
  rawSelectionChanges = 0;
  for (const listener of listeners) listener(null);
  // A cleared log starts again with the browser it was made in: at once if
  // the reader is recording, otherwise when it next starts.
  sessionRecorded = false;
  if (recording) setRecording(true);
}

export function subscribe(listener: SelectionLogListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * A text as its length and its two ends: never the whole of it (Q5).
 *
 * Counted in code points, so an end never splits a surrogate pair. A text of
 * 2 × EXCERPT characters or fewer is wholly visible in its two ends, which is
 * the cap the owner agreed: no more than 2 × EXCERPT characters of any one
 * selection.
 */
export function excerpt(text: string): { length: number; first: string; last: string } {
  const characters = Array.from(text);
  return {
    length: characters.length,
    first: characters.slice(0, EXCERPT).join(''),
    last: characters.slice(-EXCERPT).join(''),
  };
}

/** What `describeAnchor` reads: the reader's SelectionAnchor, by shape. */
export interface LoggedAnchor {
  startBlockId: string;
  startOffset: number;
  endBlockId: string;
  endOffset: number;
  sourceText: string;
}

/** An anchor's fields for a record: where it starts and ends, and its excerpt. */
export function describeAnchor(anchor: LoggedAnchor | null): SelectionLogFields {
  if (!anchor) return { anchor: 'none' };
  const { length, first, last } = excerpt(anchor.sourceText);
  return {
    start: `${anchor.startBlockId}@${anchor.startOffset}`,
    end: `${anchor.endBlockId}@${anchor.endOffset}`,
    length,
    first,
    last,
  };
}

function formatValue(value: SelectionLogValue): string {
  // Strings quoted, so a space in an excerpt or a user agent does not read as
  // the start of the next field. JSON keeps Arabic as it is.
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

/** One record as one line of the report. */
export function formatRecord(entry: SelectionRecord): string {
  const time = new Date(entry.at).toISOString().slice(11, 23);
  const fields = Object.entries(entry.fields)
    .map(([key, value]) => `${key}=${formatValue(value)}`)
    .join(' ');
  return `${time}  #${entry.id}  ${entry.kind}${fields ? `  ${fields}` : ''}`;
}

/**
 * The report "Copy selection report" copies: the version and the browser
 * first, then every record kept, oldest first. The version is passed in
 * (`__APP_VERSION__`, from the Settings section) rather than read here, so
 * this module stays free of the build's globals.
 */
export function formatSelectionLog(version: string): string {
  const header = [
    'Ḥāshiya selection report',
    `version   ${version}`,
    `copied    ${new Date().toISOString()}`,
    `agent     ${typeof navigator === 'undefined' ? 'unknown' : navigator.userAgent}`,
    `records   ${records.length} (the last ${CAPACITY} are kept; cleared on reload)`,
    '',
  ];
  const body = records.length === 0 ? ['no selection recorded this session'] : records.map(formatRecord);
  return [...header, ...body].join('\n');
}
