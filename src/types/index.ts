// Domain types for the Shamela reader.
//
// IDs are assigned once at ingest and never regenerated. Translation cards
// (and, in v2, highlights and notes) anchor to block IDs, so a re-import that
// renumbered blocks would orphan every annotation the user has made.
//
// This file declares nothing: the types are in the group files beside it, one
// per area, and it re-exports all of them, so every module imports `types`.

export * from './reader';
export * from './translation';
export * from './retrieval';
export * from './entities';
export * from './book';
export * from './library';
export * from './matnSharh';
export * from './masala';
export * from './catalog';
export * from './cards';
export * from './qul';
export * from './attributes';
export * from './terms';
export * from './scholars';
export * from './persistence';
export * from './share';
export * from './biography';
export * from './settings';
export * from './research';
