import { canGunzip, gunzipStream } from '../lib/gzip';

// Reading the NDJSON files the app moves data in, gzipped or plain, and
// formatting their lines (the writer gzips): one JSON value per line, each
// with a `kind`. Moved out of deviceTransfer.ts
// (step 2a of docs/plans/tester-bundle.md) so the starter pack reads and writes
// its file the same way. What a line may be, and what the header must say, stay
// each file's own rules: the caller names its line type and its messages.

/** What the reader says when a file is not one, or arrives broken, in the caller's words. */
export interface NdjsonMessages {
  /** A line that is not a JSON value with a `kind`. */
  notThisFormat: string;
  /** A file that stops mid-line, or a gzip stream cut off mid-member. */
  cutShort: string;
  /** A gzipped file in a browser that cannot decompress. */
  noDecompression: string;
}

export function toLine<L extends { kind: string }>(value: L): string {
  // JSON.stringify leaves Arabic as raw UTF-8 rather than \uXXXX escapes,
  // which would triple a file that is mostly Arabic.
  return `${JSON.stringify(value)}\n`;
}

/**
 * The file's lines, decompressed if it is gzip.
 *
 * Decided by the gzip magic bytes, not the filename: sharing apps rename files
 * and change their extensions, and the content does not lie.
 */
export async function* readLines<L extends { kind: string }>(
  file: Blob,
  messages: NdjsonMessages,
  size = { bytes: 0 },
): AsyncGenerator<L> {
  const magic = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  const gzipped = magic[0] === 0x1f && magic[1] === 0x8b;

  let stream: ReadableStream = file.stream();
  if (gzipped) {
    if (!canGunzip()) {
      throw new Error(messages.noDecompression);
    }
    stream = gunzipStream(stream);
  }

  const reader = (stream as ReadableStream<Uint8Array>).getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    for (;;) {
      let done: boolean;
      let value: Uint8Array | undefined;
      try {
        ({ done, value } = await reader.read());
      } catch {
        // A gzip stream cut off mid-member fails here rather than ending.
        throw new Error(messages.cutShort);
      }
      if (done) break;
      size.bytes += value?.byteLength ?? 0;
      buffer += decoder.decode(value, { stream: true });

      let newline = buffer.indexOf('\n');
      while (newline !== -1) {
        const text = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        if (text.trim() !== '') yield parseLine<L>(text, messages);
        newline = buffer.indexOf('\n');
      }
    }

    buffer += decoder.decode();
    // Every line the writer emits ends in a newline, so anything left over is
    // a final line that was cut off.
    if (buffer.trim() !== '') {
      throw new Error(messages.cutShort);
    }
  } finally {
    reader.releaseLock();
  }
}

function parseLine<L extends { kind: string }>(text: string, messages: NdjsonMessages): L {
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value === 'object' && value !== null && 'kind' in value) return value as L;
  } catch {
    // Falls through to the same message.
  }
  throw new Error(messages.notThisFormat);
}
