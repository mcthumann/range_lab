import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { buildSolveRequest, solveWith, wasmRunner } from '../src/real-solver.js';
import { createPracticeMix } from '../src/practice.js';
import { profileDrillSpot } from '../src/profile-practice.js';
import { strategyMatch } from '../src/strategy.js';

const wasm = await readFile(new URL('../solver/rangelab_solver.wasm', import.meta.url));
const { instance } = await WebAssembly.instantiate(wasm, {});
const run = wasmRunner(instance);
const source = 'River solve · no rake';
const maxExploitabilityPct = 0.25;
const spots = new Map();
const anchor = profileDrillSpot('river-bet');
const provide = (spot) => {
  const match = strategyMatch(spot);
  const key = JSON.stringify(match);
  if (!spots.has(key)) {
    const record = solveWith(run, spot);
    const meta = record.solverMeta;
    spots.set(key, meta && meta.exploitabilityPct <= maxExploitabilityPct && !meta.projectedWagers
      ? { match, ...record, source, solverMeta: { ...meta, precomputed: true } }
      : null);
  }
  return spots.get(key);
};
const mix = createPracticeMix(anchor, null, provide);
if (!mix?.provider || mix.pool.same.length < 4 || mix.pool.contrast.length < 4) {
  throw new Error('Cannot build a river deck with four solved spots of each type.');
}

const target = new URL('../data/solver-drills/river-100bb.json', import.meta.url);
await mkdir(new URL('./', target), { recursive: true });
await writeFile(target, JSON.stringify({
  name: source,
  provenance: {
    engine: 'b-inary/postflop-solver (DCFR)',
    wasmSha256: createHash('sha256').update(wasm).digest('hex'),
    rakeRate: 0,
    seats: 6,
    playersAtNode: 2,
    stackDepthBB: 100,
    maxExploitabilityPct,
    rangeSource: 'RangeLab position and profile presets',
    tree: buildSolveRequest(anchor).request.sizes.river,
    chipUnitsPerBB: 100,
  },
  spots: [...spots.values()].filter(Boolean),
}, null, 2) + '\n');
console.log(`Built ${[...spots.values()].filter(Boolean).length} river reference nodes.`);
