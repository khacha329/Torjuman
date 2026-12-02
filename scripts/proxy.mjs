// Deploying the proxy Worker (proxy/worker.js), to staging or to production.
//
//   npm run proxy:stage    hashiya-proxy-staging: try a Worker change here first
//   npm run proxy:deploy   hashiya-proxy, production: prints the target and asks
//
// ---------------------------------------------------------------------------
// Why a script and not two lines in package.json
//
// Two Workers in this repository each have a wrangler.toml: the proxy
// (proxy/wrangler.toml) and the staging site (staging/wrangler.toml). A bare
// `wrangler deploy` picks whichever config the current folder holds, so a
// command run from the wrong place deploys the wrong Worker. Every command
// here names proxy/wrangler.toml and its environment explicitly — `--env
// staging`, or `--env=` (empty: the top level) for production, which wrangler otherwise warns is
// ambiguous when environments are defined.
//
// Production is the Worker the released app and its testers depend on, so its
// deploy stops and asks, naming the Worker and its URL, and refuses outright
// when there is no one at a terminal to answer. There is no flag to skip the
// question. The order at release is: proxy:deploy, check the routes the
// change touched, then tag (proxy/README.md).
//
// Rolling back is wrangler's own: `wrangler rollback --name hashiya-proxy`
// (or hashiya-proxy-staging) puts the previous version back.
// ---------------------------------------------------------------------------

import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { join } from 'node:path';
import { wranglerCommand } from './wrangler.mjs';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const CONFIG = join(ROOT, 'proxy', 'wrangler.toml');

const TARGETS = {
  stage: { name: 'hashiya-proxy-staging', env: '--env=staging', url: 'https://hashiya-proxy-staging.khacha329.workers.dev' },
  deploy: { name: 'hashiya-proxy', env: '--env=', url: 'https://hashiya-proxy.khacha329.workers.dev' },
};

const which = process.argv[2];
const target = TARGETS[which];
if (!target) {
  console.error('Usage: node scripts/proxy.mjs stage|deploy');
  process.exit(1);
}

console.log(`Proxy Worker:  ${target.name}  (${which === 'deploy' ? 'PRODUCTION' : 'staging'})`);
console.log(`URL:           ${target.url}`);
console.log(`Config:        proxy/wrangler.toml ${target.env}`);

if (which === 'deploy') {
  if (!process.stdin.isTTY) {
    console.error('\nRefusing: a production deploy asks for confirmation, and there is no terminal to ask at.');
    process.exit(1);
  }
  console.log('\nThe released app and its testers use this Worker. Try the change on staging first (npm run proxy:stage).');
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await prompt.question(`Type "${target.name}" to deploy to production: `);
  prompt.close();
  if (answer.trim() !== target.name) {
    console.log('Not deployed.');
    process.exit(1);
  }
}

const result = spawnSync(wranglerCommand(), ['deploy', '--config', `"${CONFIG}"`, target.env], {
  cwd: ROOT,
  stdio: 'inherit',
  shell: true,
});
if (result.status !== 0) process.exit(result.status ?? 1);
console.log(`\nDeployed ${target.name}. To undo: wrangler rollback --name ${target.name}`);
