// Put a downloaded share bundle where it belongs, under the right name.
//
//   npm run share:add -- ~/Downloads/whatever-the-browser-called-it.bin
//   npm run share:add -- ~/Downloads            # every bundle in a folder
//   npm run share:add -- --replace ~/Downloads/<id>.bin   # an update
//
// `--replace` is a flag, before or after the paths, and applies to every
// bundle the command files: a named file, or each bundle found in a folder.
//
// ---------------------------------------------------------------------------
// Why this exists
//
// The loader fetches `<share id>.bin`, so the filename is not decoration — it
// is the address. Browsers do not always honour the download attribute, and a
// bundle saved under a blob UUID is unreachable: the link points at an id that
// no file in the repository has. That failure surfaces much later as "this
// shared chapter could not be found", which blames the link.
//
// The id is in the file's header, in clear and authenticated (see
// src/share/crypto.ts), precisely so this is recoverable with no key and no
// access to the device that made it. This script reads it and does the rename.
//
// No dependencies, no network, and it never overwrites a different file
// without being told to.
//
// ---------------------------------------------------------------------------
// Updates (docs/plans/share-updates.md, D7 and Q8)
//
// An update keeps the id, so its file has the same name as the published one.
// A file identical to the one in public/shares/ is skipped. A different one
// replaces it only with --replace; without it, nothing is written, both files'
// sizes and modification times are printed with the command to run again,
// and the exit code is 1. The script cannot say which file is newer: the
// revision is inside the encrypted body, and this script has no key (putting
// it in the clear header would change the layout every installed build
// reads). So the times are printed for the owner to judge, and the flag is
// the owner saying "this one".
//
// In a folder the same holds per file. That includes a misnamed copy already
// inside public/shares/, which is renamed in place: if a different file
// already has its id's name, it is left where it is, misnamed, until the
// owner runs the command again with --replace or deletes it.
// ---------------------------------------------------------------------------

import {
  readFileSync,
  writeFileSync,
  unlinkSync,
  readdirSync,
  statSync,
  existsSync,
  mkdirSync,
} from 'node:fs';
import { join, basename, resolve } from 'node:path';

// Mirrors the header in src/share/crypto.ts. Duplicated rather than imported
// because that file is TypeScript and this runs under plain node; the magic
// changes if the layout does, so a stale copy fails loudly instead of
// misreading.
const MAGIC = Buffer.from('HSH2', 'ascii');
const LEGACY_MAGIC = Buffer.from('HSH1', 'ascii');
const IV_BYTES = 12;

const SHARES_DIR = resolve(process.cwd(), 'public', 'shares');

/** The share id in a bundle's header, or null if this is not a bundle. */
function readShareId(buffer) {
  if (buffer.length < MAGIC.length + 2) return null;
  if (!buffer.subarray(0, MAGIC.length).equals(MAGIC)) {
    if (buffer.subarray(0, LEGACY_MAGIC.length).equals(LEGACY_MAGIC)) {
      return { legacy: true };
    }
    return null;
  }
  const idLength = buffer[MAGIC.length + 1];
  const start = MAGIC.length + 2;
  if (idLength === 0 || buffer.length < start + idLength + IV_BYTES) return null;
  return { id: buffer.subarray(start, start + idLength).toString('ascii') };
}

function candidates(target) {
  const path = resolve(target);
  if (!existsSync(path)) {
    console.error(`  not found: ${path}`);
    process.exitCode = 1;
    return [];
  }
  if (!statSync(path).isDirectory()) return [path];

  // A folder: take anything that actually is a bundle and ignore the rest, so
  // pointing this at a Downloads directory is safe.
  return readdirSync(path)
    .map((name) => join(path, name))
    .filter((file) => statSync(file).isFile());
}

const args = process.argv.slice(2);
// A flag, wherever it stands. It used to be read as a path ("not found"),
// which the app's own instructions would have hit.
const replace = args.includes('--replace');
// A bare `--` is npm's separator, if it reaches here at all.
const unknown = args.filter((arg) => arg.startsWith('--') && arg !== '--replace' && arg !== '--');
const targets = args.filter((arg) => !arg.startsWith('--'));
if (targets.length === 0 || unknown.length > 0) {
  if (unknown.length > 0) console.error(`Unknown option: ${unknown.join(' ')}`);
  console.error('Usage: npm run share:add -- [--replace] <file-or-folder> [...]');
  console.error('Reads each share bundle\'s id from its header and files it under public/shares/.');
  console.error('--replace: replace a published file with the same id that differs (an update).');
  process.exit(1);
}

/** "1,234 bytes, modified 2026-12-12 09:41:07" */
function describe(path, length) {
  const modified = statSync(path).mtime;
  const pad = (n) => String(n).padStart(2, '0');
  const local =
    `${modified.getFullYear()}-${pad(modified.getMonth() + 1)}-${pad(modified.getDate())} ` +
    `${pad(modified.getHours())}:${pad(modified.getMinutes())}:${pad(modified.getSeconds())}`;
  return `${length.toLocaleString('en-US')} bytes, modified ${local}`;
}

if (!existsSync(SHARES_DIR)) mkdirSync(SHARES_DIR, { recursive: true });

let added = 0;
let skipped = 0;
let refused = 0;

for (const target of targets) {
  for (const file of candidates(target)) {
    let buffer;
    try {
      buffer = readFileSync(file);
    } catch (error) {
      console.error(`  unreadable: ${basename(file)} — ${error.message}`);
      skipped += 1;
      continue;
    }

    const found = readShareId(buffer);
    if (!found) {
      // Silent for a folder scan — most files in Downloads are not bundles —
      // but explicit when a file was named directly.
      if (statSync(resolve(target)).isFile()) {
        console.error(`  not a share bundle: ${basename(file)}`);
        skipped += 1;
      }
      continue;
    }
    if (found.legacy) {
      console.error(`  ${basename(file)}: made by an older build. Publish the chapter again.`);
      skipped += 1;
      continue;
    }

    const destination = join(SHARES_DIR, `${found.id}.bin`);
    if (existsSync(destination)) {
      const existing = readFileSync(destination);
      if (existing.equals(buffer)) {
        console.log(`  already present, identical: ${found.id}.bin`);
        continue;
      }
      // An update, or a stale download of the same share: this script cannot
      // tell which (see Updates above), and this is the one case where the
      // command changes a chapter people already hold a link to. So it is
      // done only when asked, and said either way.
      if (!replace) {
        console.error(
          `  refused: ${basename(file)} has the id ${found.id}, and public/shares/${found.id}.bin differs.\n` +
            `    public/shares/${found.id}.bin: ${describe(destination, existing.length)}\n` +
            `    ${basename(file)}: ${describe(file, buffer.length)}\n` +
            `    Which is newer cannot be read without the key. If ${basename(file)} is the update to publish:\n` +
            `      npm run share:add -- --replace "${file}"`,
        );
        refused += 1;
        continue;
      }
      console.log(`  replacing ${found.id}.bin (${existing.length} → ${buffer.length} bytes)`);
    }

    writeFileSync(destination, buffer);

    // A file that was already inside public/shares/ under the wrong name is
    // being RENAMED, not copied. Leaving the original behind would publish the
    // same chapter twice and quietly double what the repository carries — which
    // is exactly what happened the first time this ran over a folder of
    // misnamed downloads.
    if (resolve(file) !== destination && resolve(file).startsWith(SHARES_DIR)) {
      unlinkSync(file);
      console.log(`  ${basename(file)}  ->  ${found.id}.bin  (renamed in place)`);
    } else {
      console.log(`  ${basename(file)}  ->  public/shares/${found.id}.bin`);
    }
    added += 1;
  }
}

console.log(
  `\n${added} bundle(s) filed${skipped > 0 ? `, ${skipped} skipped` : ''}` +
    `${refused > 0 ? `, ${refused} refused (different from the published file; see above)` : ''}.` +
    (added > 0 ? '\nCommit and push to main — no release needed.' : ''),
);
if (refused > 0) process.exitCode = 1;
