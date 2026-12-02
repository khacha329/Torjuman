// The import graph of src/, by directory, read the way check-layers.mjs has
// always read it. Moved here from that script unchanged so that
// scripts/docs-map.mjs draws the same graph the layer rules are checked
// against: two readers of the imports could disagree, and a diagram that
// disagreed with the check would be worse than none. How imports are found
// (by pattern, relative paths only, type-only imports counted) is said at the
// top of check-layers.mjs.

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

export const ROOT = resolve(process.cwd(), 'src');

/** Directories split one level deeper, because their halves are separate layers. */
const SPLIT = new Set(['platform', 'translation', 'ui']);

function walk(dir, out = []) {
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(ts|tsx)$/.test(name) && !name.endsWith('.d.ts')) out.push(path);
  }
  return out;
}

/**
 * `src/ui/reader/BlockList.tsx` → `ui/reader`; `src/App.tsx` → `(root)`.
 * The types are their own unit, `types`: everything imports them, so folding
 * them into `(root)` with App.tsx would put every directory in one cycle
 * through App. Since Phase 1 step 1i they live in `src/types/`, which maps to
 * `types` like any directory; the `types.ts` case below is for running this
 * script on commits from before that step.
 */
export function unitOf(file) {
  const parts = relative(ROOT, file).split(sep);
  if (parts.length === 1) return parts[0] === 'types.ts' ? 'types' : '(root)';
  if (SPLIT.has(parts[0]) && parts.length > 2) return `${parts[0]}/${parts[1]}`;
  return parts[0];
}

function resolveImport(from, spec) {
  const base = resolve(dirname(from), spec);
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

const IMPORT = /(?:^|\n)\s*(import|export)\s+(type\s+)?(?:[^'"]*?\sfrom\s+)?['"](\.{1,2}\/[^'"]+)['"]|import\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g;

/**
 * Every file under src/, its relative imports, and the directory edges they
 * make. `unitEdges` maps "a → b" to the import statements counted (value and
 * type-only) and the file pairs behind them.
 */
export function readImportGraph() {
  const files = walk(ROOT);
  /** file → [{ to, typeOnly }] */
  const fileEdges = new Map();
  const unresolved = [];

  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    const edges = [];
    for (const match of text.matchAll(IMPORT)) {
      const spec = match[3] ?? match[4];
      const typeOnly = Boolean(match[2]);
      const to = resolveImport(file, spec);
      if (!to) {
        unresolved.push(`${relative(ROOT, file)} → ${spec}`);
        continue;
      }
      // Stylesheets and declaration files are not modules in the layering.
      if (!to.startsWith(ROOT) || !/\.(ts|tsx)$/.test(to) || to.endsWith('.d.ts')) continue;
      edges.push({ to, typeOnly });
    }
    fileEdges.set(file, edges);
  }

  // Directory edges, counting files.
  /** "a → b" → { value: n, type: n } */
  const unitEdges = new Map();
  for (const [file, edges] of fileEdges) {
    const from = unitOf(file);
    for (const { to, typeOnly } of edges) {
      const target = unitOf(to);
      if (target === from) continue;
      const key = `${from} → ${target}`;
      const entry = unitEdges.get(key) ?? { value: 0, type: 0, files: new Set() };
      if (typeOnly) entry.type += 1;
      else entry.value += 1;
      entry.files.add(`${relative(ROOT, file)} → ${relative(ROOT, to)}`);
      unitEdges.set(key, entry);
    }
  }

  const units = [...new Set(files.map(unitOf))].sort();
  const adjacency = new Map(units.map((unit) => [unit, new Set()]));
  for (const key of unitEdges.keys()) {
    const [from, to] = key.split(' → ');
    adjacency.get(from).add(to);
  }

  return { files, fileEdges, unresolved, unitEdges, units, adjacency };
}
