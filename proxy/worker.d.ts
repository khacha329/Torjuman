// The Worker's type as the check scripts see it (scripts/verify-parsers.ts
// and scripts/verify-share-core.ts import proxy/worker.js to exercise its
// routes). It is plain JavaScript that Cloudflare runs as is, so it has no
// types of its own, and the scripts cast its default export to the `fetch`
// shape they call. Without this file `tsc -b` refuses that import as an
// implicit `any` (FOUND_ISSUES 88).
// Wrangler deploys worker.js alone; this file never reaches the Worker.

declare const worker: unknown;
export default worker;
