import { rebuildMatches } from './matnMatches';

// The matcher, off the page's own thread. It runs to the end in one go: on the
// tablet 0.25 s and 0.65 s for the two measured pairs (2026-12-24), and an
// estimated 2.4 s at its size limit, during which the screen would take no
// touch. With it here the page never waited more than 41 ms. One call, one worker:
// matnLinking.ts starts it and ends it.

self.onmessage = (event: MessageEvent<Parameters<typeof rebuildMatches>>) => {
  self.postMessage(rebuildMatches(...event.data));
};
