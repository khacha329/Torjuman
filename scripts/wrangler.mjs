// Finding wrangler, shared by scripts/stage.mjs (the staging site) and
// scripts/proxy.mjs (the proxy Worker, staging and production).
//
// wrangler is installed globally, and %APPDATA%\npm is not always on PATH —
// which is the failure that cost an evening the first time. Try PATH, then the
// place npm actually put it, and say so rather than emitting "not recognized".

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export function wranglerCommand() {
  const probe = spawnSync('wrangler', ['--version'], { shell: true, stdio: 'ignore' });
  if (probe.status === 0) return 'wrangler';

  const appdata = process.env.APPDATA;
  const fallback = appdata ? join(appdata, 'npm', 'wrangler.cmd') : null;
  if (fallback && existsSync(fallback)) return fallback;

  console.error(
    'wrangler was not found on PATH or in %APPDATA%\npm.\n' +
      'Install it with:  npm install --global wrangler\n' +
      'then:             wrangler login',
  );
  process.exit(1);
}
