// The layer map in docs/ARCHITECTURE.md, written from the code.
//
//   node scripts/docs-map.mjs            rewrite the map between the markers
//   node scripts/docs-map.mjs --check    fail (exit 1) if the map in the file
//                                        is not what the code gives now
//   node scripts/docs-map.mjs --issues   print which docs/refactor/FOUND_ISSUES.md
//                                        entries read as open (changes nothing)
//
// The diagram is drawn from the same import graph `npm run layers` checks
// (importGraph.mjs), so the picture and the rules cannot disagree. A map drawn
// by hand goes stale with the first import nobody redraws; this one is
// regenerated, and the deploy workflow runs `--check` beside the layer check,
// so a tag whose map is out of date is not released.
//
// What is drawn is which directory imports which, and whether only for types:
// no counts. A count changes with almost every feature (one more import from
// retrieval in the reader), and with several sessions working in parallel the
// map would then conflict on every merge and fail the check on every PR. A new
// or vanished dependency between two directories is what a reader of the map
// needs to see, and that is what makes the map stale.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readImportGraph } from './importGraph.mjs';

const DOC = resolve(process.cwd(), 'docs/ARCHITECTURE.md');
const START = '<!-- docs:map:start (written by `npm run docs:map`; do not edit by hand) -->';
const END = '<!-- docs:map:end -->';

/**
 * The layers, top to bottom, as CLAUDE.md's map and docs/refactor/layers.json
 * describe them. A directory matches the first layer whose pattern fits; one
 * that fits none is drawn apart as "not placed", which is the cue to add it
 * here (and, if it is a new top-level `src/` directory, to the deploy
 * workflow's source-tree list and to layers.json).
 */
const LAYERS = [
  { id: 'L4', name: '4 · ui', pattern: /^(\(root\)|ui(\/.*)?)$/ },
  { id: 'L3', name: '3 · app', pattern: /^app$/ },
  {
    id: 'L2',
    name: '2 · domain',
    pattern: /^(shamela|ingest|dictionary|quran|biography|retrieval|qul|translation(\/.*)?|library|share|catalog)$/,
  },
  { id: 'L1', name: '1 · platform, services, components (UI only)', pattern: /^(platform\/.*|services|components)$/ },
  { id: 'L0', name: '0 · types, lib', pattern: /^(types|lib)$/ },
];
const UNPLACED = { id: 'LX', name: 'not placed (add to LAYERS in scripts/docs-map.mjs)' };

/** Everything imports these, so their edges are listed in the table, not drawn. */
const UNDRAWN_TARGETS = new Set(['types', 'lib']);

const layerOf = (unit) => LAYERS.find((layer) => layer.pattern.test(unit)) ?? UNPLACED;
const nodeId = (unit) => (unit === '(root)' ? 'root' : unit.replace(/[^a-zA-Z0-9]/g, '_'));
const nodeLabel = (unit) => (unit === '(root)' ? '(root): main.tsx, App.tsx' : unit);

function render() {
  const { units, unitEdges } = readImportGraph();
  const edges = [...unitEdges.entries()]
    .map(([key, entry]) => {
      const [from, to] = key.split(' → ');
      return { from, to, typeOnly: entry.value === 0 };
    })
    .sort((a, b) => (a.from === b.from ? a.to.localeCompare(b.to) : a.from.localeCompare(b.from)));
  const layers = [...LAYERS, UNPLACED].filter((layer) => units.some((unit) => layerOf(unit) === layer));

  const out = [START, ''];
  out.push(
    `${units.length} directories under \`src/\`, ${edges.length} directory-to-directory imports. ` +
      'Solid arrows import code; dotted arrows import only types.',
  );
  out.push('');

  // Layer to layer: the shape at a glance.
  out.push('### Layers');
  out.push('');
  out.push('```mermaid');
  out.push('flowchart TB');
  for (const layer of layers) out.push(`  ${layer.id}["${layer.name}"]`);
  const layerEdges = new Map();
  for (const edge of edges) {
    const a = layerOf(edge.from).id;
    const b = layerOf(edge.to).id;
    if (a === b) continue;
    const key = `${a}>${b}`;
    layerEdges.set(key, (layerEdges.get(key) ?? true) && edge.typeOnly);
  }
  for (const [key, typeOnly] of [...layerEdges.entries()].sort()) {
    const [a, b] = key.split('>');
    out.push(`  ${a} ${typeOnly ? '-.->' : '-->'} ${b}`);
  }
  out.push('```');
  out.push('');

  // Directory to directory, grouped by layer.
  out.push('### Directories');
  out.push('');
  out.push(
    'Arrows into `types` and `lib` are left out of the drawing (nearly every directory has one); ' +
      'the table below lists every import.',
  );
  out.push('');
  out.push('```mermaid');
  out.push('flowchart TB');
  for (const layer of layers) {
    out.push(`  subgraph ${layer.id}["${layer.name}"]`);
    for (const unit of units.filter((entry) => layerOf(entry) === layer)) {
      out.push(`    ${nodeId(unit)}["${nodeLabel(unit)}"]`);
    }
    out.push('  end');
  }
  for (const edge of edges) {
    if (UNDRAWN_TARGETS.has(edge.to)) continue;
    out.push(`  ${nodeId(edge.from)} ${edge.typeOnly ? '-.->' : '-->'} ${nodeId(edge.to)}`);
  }
  out.push('```');
  out.push('');

  out.push('| Directory | Layer | Imports (_t_: types only) |');
  out.push('| --- | --- | --- |');
  for (const unit of units) {
    const targets = edges.filter((edge) => edge.from === unit).map((edge) => (edge.typeOnly ? `${edge.to} _t_` : edge.to));
    out.push(`| \`${unit}\` | ${layerOf(unit).name.split(' · ')[0]} | ${targets.length ? targets.join(', ') : 'nothing'} |`);
  }
  out.push('');
  out.push(END);
  return out.join('\n');
}

/** The file with its map replaced, or an error saying why it cannot be. */
function withMap(text, map) {
  const start = text.indexOf(START);
  const end = text.indexOf(END);
  if (start < 0 || end < start) {
    return { error: `${DOC} has no map markers. Put these two lines where the map goes:\n${START}\n${END}` };
  }
  return { text: text.slice(0, start) + map + text.slice(end + END.length) };
}

// ---------------------------------------------------------------------------
// --issues: which FOUND_ISSUES entries read as open. A reading of the entries'
// own words, the convention they are written in: an entry is closed when its
// heading says "fixed", "by design" or "corrected", or its text carries a
// bold "**Fixed …**" / "**Corrected …**" verdict or "fixed in <where>"; parked
// when its heading says "parked". Everything else is open. It is a count for
// docs/STATUS.md's header, not a ruling: an entry that reads wrongly here is
// corrected by wording the entry, not this pattern.

function issues() {
  const file = resolve(process.cwd(), 'docs/refactor/FOUND_ISSUES.md');
  const text = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const entries = text.split(/\n(?=## \d+\. )/).slice(1);
  const open = [];
  const parked = [];
  let closed = 0;
  for (const entry of entries) {
    const heading = entry.split('\n')[0];
    const number = Number(heading.match(/^## (\d+)/)[1]);
    if (/parked/i.test(heading)) parked.push(number);
    else if (
      /\bfixed\b|by design|corrected in/i.test(heading) ||
      /\*\*(Fixed|Corrected|Not a bug|Not to fix|Superseded|Withdrawn|Resolved|Answered|Closed)/i.test(entry) ||
      /\b[Ff]ixed in (fix batch|Phase|lane|PR|the|step|v0)/.test(entry)
    ) {
      closed += 1;
    } else open.push({ number, title: heading.replace(/^## \d+\. /, '') });
  }
  console.log(`${entries.length} entries: ${open.length} open, ${parked.length} parked, ${closed} closed.`);
  console.log(`parked: ${parked.join(', ') || 'none'}`);
  console.log('open:');
  for (const { number, title } of open) console.log(`  ${number}. ${title}`);
}

// ---------------------------------------------------------------------------

if (process.argv.includes('--issues')) {
  issues();
} else {
  if (!existsSync(DOC)) {
    console.error(`${DOC} is missing.`);
    process.exit(1);
  }
  // LF throughout (.gitattributes), but an old Windows checkout may still
  // hold the file with CRLF; compare and write in LF.
  const current = readFileSync(DOC, 'utf8').replace(/\r\n/g, '\n');
  const result = withMap(current, render());
  if (result.error) {
    console.error(result.error);
    process.exit(1);
  }
  if (process.argv.includes('--check')) {
    if (result.text !== current) {
      console.error('docs/ARCHITECTURE.md: the layer map is out of date with the imports. Run `npm run docs:map` and commit the file.');
      process.exit(1);
    }
    console.log('docs/ARCHITECTURE.md: the layer map matches the imports.');
  } else if (result.text === current) {
    console.log('docs/ARCHITECTURE.md: the layer map was already current.');
  } else {
    writeFileSync(DOC, result.text);
    console.log('docs/ARCHITECTURE.md: the layer map was rewritten.');
  }
}
