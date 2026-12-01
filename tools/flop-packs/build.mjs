#!/usr/bin/env node
// Builds data/solver-packs/flop-srp-6max-100bb.json: full flop solves of RangeLab's flop drill
// boards with b-inary/postflop-solver (solver/examples/flop_pack.rs, AGPL-3.0-or-later).
// Ranges, pot, stack and the hero's bet sizes come from the app itself, so a drill decision
// matches a record exactly. Usage:
//   (cd solver && cargo build --release --features native --example flop_pack)
//   node tools/flop-packs/build.mjs solver/target/release/examples/flop_pack OUT.json [spot ids...]
// Each solve needs about 6 GB of memory and 10 to 20 minutes on four cores.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createSpot, isInPosition, legalActions, updateSpot } from '../../src/game.js';
import { rangeString } from '../../src/real-solver.js';

const TARGET_PCT = 0.2;
const TREE = { flop: ['33%, 75%', '65%'], turn: ['60%', '65%'], river: ['75%', '65%'] };
const DEFAULT_SPOTS = ['flop-dry-cbet', 'flop-wet-cbet', 'flop-paired-cbet', 'flop-monotone-cbet'];

const [engine, out, ...ids] = process.argv.slice(2);
if (!engine || !out) {
  console.error('usage: node tools/flop-packs/build.mjs FLOP_PACK_BINARY OUT.json [spot ids...]');
  process.exit(1);
}
const chips = (bb) => Math.round(bb * 100);
const comboKey = (key) => [key.slice(0, 2), key.slice(2, 4)].sort().join('');
const solverActions = (state) => legalActions(state).map((action) => (
  action.id === 'check' ? { a: 'check' } : action.id === 'all-in' ? { a: 'allin' } : { a: 'bet', to: chips(action.size) }));
const appAction = ([kind, to]) => (kind === 'check' ? { id: 'check' } : kind === 'allin' ? { id: 'all-in' } : { id: 'bet', size: to / 100 });

const spots = [];
for (const id of ids.length ? ids : DEFAULT_SPOTS) {
  const drill = updateSpot(createSpot(id), { players: 6 });
  // The pack is keyed by seats: out of position first, as the solver numbers players.
  const ipState = isInPosition(drill) ? drill : { ...drill, heroPosition: drill.opponentPosition, opponentPosition: drill.heroPosition };
  const oopState = { ...ipState, heroPosition: ipState.opponentPosition, opponentPosition: ipState.heroPosition,
    heroRange: ipState.opponentRange, opponentRange: ipState.heroRange,
    heroRangeWeights: ipState.opponentRangeWeights, opponentRangeWeights: ipState.heroRangeWeights };
  const ranges = [
    rangeString(oopState.heroRange, oopState.heroPosition, oopState.heroRangeWeights, drill.players),
    rangeString(ipState.heroRange, ipState.heroPosition, ipState.heroRangeWeights, drill.players),
  ];
  const request = {
    board: drill.board.join(''), ranges, pot: chips(drill.pot), stack: chips(drill.effectiveStack),
    sizes: [TREE.flop, TREE.turn, TREE.river],
    nodes: [{ line: [], actions: solverActions(oopState) }, { line: [{ a: 'check' }], actions: solverActions(ipState) }],
    max_iter: 1000, target_pct: TARGET_PCT,
  };
  console.error(`${id}: solving ${drill.board.join(' ')}, ${ipState.heroPosition} vs ${oopState.heroPosition}`);
  const result = JSON.parse(execFileSync(engine, { input: JSON.stringify(request), maxBuffer: 1 << 28, stdio: ['pipe', 'pipe', 'inherit'] }).toString());
  spots.push({
    id, board: drill.board, oop: oopState.heroPosition, ip: ipState.heroPosition,
    pot: drill.pot, effectiveStack: drill.effectiveStack, betSizes: drill.betSizes, ranges,
    exploitabilityPct: result.exploitabilityPct, iterations: result.iterations,
    nodes: result.nodes.map((node, i) => ({
      actor: i === 0 ? oopState.heroPosition : ipState.heroPosition,
      line: request.nodes[i].line.map(({ a }) => a),
      actions: node.actions.map(appAction),
      hands: Object.fromEntries(Object.entries(node.hands).map(([key, hand]) => [comboKey(key), hand])),
    })),
  });
  console.error(`${id}: ${result.exploitabilityPct}% of pot after ${result.iterations} iterations, ${result.seconds}s`);
}
writeFileSync(out, JSON.stringify({
  engine: 'postflop-solver (b-inary, DCFR) https://github.com/b-inary/postflop-solver',
  game: { players: 6, stackDepth: 100, rakeRate: 0, tree: TREE, targetExploitabilityPct: TARGET_PCT },
  spots,
}));
