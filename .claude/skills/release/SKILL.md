---
name: release
description: Prepare a Torjuman release — what is going out since the last tag, the proxy diff, the checks, and the exact commit and tag commands for the owner. Use when the owner asks to release, ship, deploy or tag.
---

# Release

Claude prepares; **the owner** deploys the proxy and pushes the tag. Never push
a tag or move one (CLAUDE.md, Never).

1. **What is going out.**

   ```bash
   git fetch --tags origin
   git tag -l 'v*' --sort=-version:refname | head -1      # <last>
   git log --merges --first-parent --oneline <last>..origin/main
   ```

2. **Proxy diff.**

   ```bash
   git diff <last> origin/main -- proxy/worker.js proxy/wrangler.toml
   ```

   Empty: no proxy step. Otherwise list what changed, including any secret or
   KV namespace the owner must create first, and check the three route lists
   agree (trap 11).

3. **Checks** on that commit: `npm run build`, `npm run layers -- --check`,
   `npm run docs:map -- --check`, `npm run verify:contrast` (the deploy runs
   these and stops on a failure), plus the Playwright checks for what changed
   since `<last>`. Ask the owner for `npm run verify` and, for a UI or proxy
   change, `npm run stage` and a look on the tablet (skill `tablet-testing`).

4. **Status.** `docs/STATUS.md` says where each row in this release stands;
   the status sync moves them to Live once the tag exists.

5. **Hand over, in this order** (proxy/README.md, "At release"). The owner
   runs these; give each command in its own block.

   If `proxy/` changed: staging first (`npm run proxy:stage`, tried with
   `npm run stage`), then `npm run proxy:deploy`, then check it, and one
   request through each changed route with the Pages origin:

   ```powershell
   .\proxy\check.ps1 -WorkerUrl https://hashiya-proxy.khacha329.workers.dev
   ```

   Then the tag, naming the full commit hash and the next version after
   `<last>`. Annotated: the message becomes the release's line in STATUS.

   ```powershell
   git tag -a vX.Y.Z <hash> -m "<one line>"
   ```

   ```powershell
   git push origin vX.Y.Z
   ```

A tag pushed before its Worker is deployed reaches routes that are not there.
A deploy stuck on "queued" is GitHub's (trap 12): cancel and re-run it, never
re-tag. Proxy rollback: `wrangler rollback --name hashiya-proxy`.
