#!/usr/bin/env node
// Convert per-node solver exports into a RangeLab solver dataset.
//
//   node tools/solver-import.mjs <export.json> [more.json ...] > data/solver/my-dataset.json
//
// Input: one "aggregate node" per file (see docs/SOLVER_DATA.md). This is the shape
// you get by copying the aggregate strategy of one decision node out of PioSolver's
// or GTO+'s node viewer: action names, frequencies and EVs for the whole range or
// for the hero's exact hand.
//
// Output: { name, spots: [{ match, actions, summary?, pivot?, source }] }, which is
// what src/strategy.js createDatasetProvider() expects. Each record is keyed by
// strategyMatch(createSpot(spotId)), so it overrides the training estimate at that
// exact node only.
//
// Owned by the docs/tests/QA workstream. It only reads the engine's public exports.
import { readFile } from 'node:fs/promises';
import { createSpot, legalActions } from '../src/game.js';
import { strategyMatch } from '../src/strategy.js';

const warn = (msg) => process.stderr.write(`warning: ${msg}\n`);

function parseAction(raw) {
  const [verb, amount] = String(raw.name ?? raw.action ?? '').trim().toUpperCase().split(/\s+/);
  const size = amount === undefined ? undefined : Number(amount);
  const map = { CHECK: 'check', X: 'check', FOLD: 'fold', F: 'fold', CALL: 'call', C: 'call', BET: 'bet', B: 'bet', RAISE: 'raise', R: 'raise', ALLIN: 'all-in', 'ALL-IN': 'all-in', JAM: 'all-in' };
  if (!map[verb]) throw new Error(`Unknown solver action "${raw.name ?? raw.action}"`);
  return { kind: map[verb], size, frequency: Number(raw.freq ?? raw.frequency), ev: Number(raw.ev) };
}

export function convertNode(node) {
  const spot = createSpot(node.spotId);
  const legal = legalActions(spot);
  const chipsPerBb = Number(node.bigBlind ?? 1);
  const freqScale = node.frequencyUnits === 'percent' ? 1 : 100;
  const parsed = node.actions.map(parseAction).map((a) => ({
    ...a,
    size: a.size === undefined ? undefined : a.size / chipsPerBb,
    frequency: a.frequency * freqScale,
    ev: a.ev / chipsPerBb,
  }));

  const used = new Set();
  const matched = parsed.map((a) => {
    let candidates = legal.filter((l) => !used.has(l.id));
    if (a.kind === 'bet') candidates = candidates.filter((l) => l.id.startsWith('bet-') || l.id === 'all-in');
    else candidates = candidates.filter((l) => l.id === a.kind || (a.kind === 'raise' && l.id === 'all-in'));
    if (a.size !== undefined && candidates.length > 1) {
      candidates.sort((x, y) => Math.abs(x.size - a.size) - Math.abs(y.size - a.size));
    }
    const target = candidates[0];
    if (!target) throw new Error(`${node.spotId}: solver action ${a.kind} ${a.size ?? ''} has no matching legal action (${legal.map((l) => `${l.id}:${l.size}`).join(', ')})`);
    if (a.size !== undefined && Math.abs(target.size - a.size) > Math.max(0.5, target.size * 0.1)) {
      warn(`${node.spotId}: solver size ${a.size.toFixed(2)} bb snapped to ${target.id} (${target.size} bb). Change the spot's betSizes to match the solver tree.`);
    }
    used.add(target.id);
    return { id: target.id, size: target.size, frequency: a.frequency, ev: a.ev };
  });

  for (const l of legal) {
    if (!used.has(l.id)) {
      warn(`${node.spotId}: legal action ${l.id} is not in the solver tree, so it gets 0%.`);
      matched.push({ id: l.id, size: l.size, frequency: 0, ev: Math.min(...matched.map((m) => m.ev)) });
    }
  }

  // Normalise to exactly 100 with one decimal, pushing rounding error onto the largest action.
  const total = matched.reduce((s, a) => s + a.frequency, 0);
  for (const a of matched) a.frequency = Math.round((a.frequency / total) * 1000) / 10;
  const drift = Math.round((100 - matched.reduce((s, a) => s + a.frequency, 0)) * 10) / 10;
  matched.sort((x, y) => y.frequency - x.frequency)[0].frequency = Math.round((matched[0].frequency + drift) * 10) / 10;

  const order = legal.map((l) => l.id);
  matched.sort((x, y) => order.indexOf(x.id) - order.indexOf(y.id));
  return {
    match: strategyMatch(spot),
    actions: matched,
    ...(node.summary ? { summary: node.summary } : {}),
    ...(node.pivot ? { pivot: node.pivot } : {}),
    source: node.source ?? node.solver ?? 'Imported solver',
  };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('solver-import.mjs')) {
  const files = process.argv.slice(2);
  if (!files.length) {
    process.stderr.write('usage: node tools/solver-import.mjs <node-export.json> [...]\n');
    process.exit(1);
  }
  const nodes = (await Promise.all(files.map(async (f) => JSON.parse(await readFile(f, 'utf8'))))).flat();
  const dataset = { name: nodes[0].datasetName ?? 'Imported solver dataset', spots: nodes.map(convertNode) };
  process.stdout.write(`${JSON.stringify(dataset, null, 2)}\n`);
}
