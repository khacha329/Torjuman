// Types for the parts of repro-lib.mjs that TypeScript scripts import.
//
// repro-lib.mjs stays plain JavaScript because the reproduction harness runs
// it with Node directly; the measurement scripts are TypeScript built by Vite,
// and under `strict` an import of an untyped .mjs is an error (TS7016). Only
// what a .ts script calls is declared here, so a script that calls something
// not declared fails the typecheck. TypeScript never checks the .mjs against
// these lines: a renamed or re-signed function there still typechecks and
// fails only when the script runs, so change both together.

/** Throws unless git ignores local-data/ and tracks nothing under it. */
export function assertDataIgnored(dataDir: string): void;
