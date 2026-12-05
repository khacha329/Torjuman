// Types for the parts of repro-lib.mjs that TypeScript scripts import.
//
// repro-lib.mjs stays plain JavaScript because the reproduction harness runs
// it with Node directly; the measurement scripts are TypeScript built by Vite,
// and under `strict` an import of an untyped .mjs is an error (TS7016). Only
// what a .ts script calls is declared here, so a change to the .mjs that a
// script depends on fails the typecheck instead of the run.

/** Throws unless git ignores local-data/ and tracks nothing under it. */
export function assertDataIgnored(dataDir: string): void;
