// Fails if the device harness's dev-only code reached a build.
//
//   node scripts/check-dev-only.mjs [dist]
//
// Run after every client build: `npm run build` (which the deploy workflow and
// `npm run stage` both use) and the `vite build` of the five client verify
// scripts. The dev server's selection-log sink lives in a Vite plugin that
// only `vite dev` runs, and the app's side of it (src/app/devHooks.ts) is
// imported behind `import.meta.env.DEV`, which a build replaces with `false`
// (docs/plans/selection.md, Design 1). That the branch and its dynamic import
// are then dropped is how Vite and Rollup work, not a promise either makes;
// this is what proves it, every build.
//
// It looks in every file under dist/ (scripts, the service worker, the
// precache manifest, HTML) for the sink's path prefix and for the dev hook's
// marker, and fails if a file is named after the hook (an emitted chunk).

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const DIST = process.argv[2] ?? 'dist';
/** The sink's path prefix (vite.config.ts) and DEV_HOOKS_MARKER (src/app/devHooks.ts). */
const FORBIDDEN = ['__hashiya', 'hashiya-dev-hooks'];

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else yield path;
  }
}

let scanned = 0;
const found = [];
try {
  for (const path of files(DIST)) {
    scanned++;
    const name = relative(DIST, path);
    if (/devHooks/i.test(name)) found.push(`${name}: a chunk named after the dev hook`);
    const bytes = readFileSync(path);
    for (const needle of FORBIDDEN) {
      if (bytes.includes(needle)) found.push(`${name}: contains "${needle}"`);
    }
  }
} catch (error) {
  console.error(`check-dev-only: cannot read ${DIST}/ (${error.message}). Build first.`);
  process.exit(1);
}

if (scanned === 0) {
  console.error(`check-dev-only: ${DIST}/ is empty. Build first.`);
  process.exit(1);
}
if (found.length > 0) {
  console.error('check-dev-only: FAIL: dev-only code reached the build');
  for (const line of found) console.error(`  ${line}`);
  console.error('  See src/app/devHooks.ts and the selection-log sink in vite.config.ts.');
  process.exit(1);
}
console.log(`check-dev-only: ok, ${scanned} files in ${DIST}/, no dev hook and no sink path`);
