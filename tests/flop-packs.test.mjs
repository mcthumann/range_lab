import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createSpot, legalActions, updateSpot } from '../src/game.js';
import { createFlopPackProvider } from '../src/flop-packs.js';
import { rangeString } from '../src/real-solver.js';
import { createSolverRouter } from '../src/solver-routing.js';
import { calculateStrategy } from '../src/strategy.js';

const drill = updateSpot(createSpot('flop-wet-cbet'), { players: 6 });
const swap = { c: 'h', h: 'c', d: 's', s: 'd' };
const relabel = (card) => card[0] + swap[card[1]];
const key = (cards) => [...cards].sort().join('');

function syntheticPack() {
  const actions = legalActions(drill).map(({ id, size }) => (id === 'check' || id === 'all-in' ? { id } : { id: 'bet', size }));
  return {
    engine: 'postflop-solver test', game: { players: 6, stackDepth: 100, rakeRate: 0, tree: {} },
    spots: [{
      id: 'flop-wet-cbet', board: drill.board.map(relabel), oop: 'BB', ip: 'BTN', pot: drill.pot, effectiveStack: drill.effectiveStack,
      betSizes: drill.betSizes, exploitabilityPct: 0.2,
      ranges: [rangeString('balanced', 'BB', {}, 6), rangeString('balanced', 'BTN', {}, 6)],
      nodes: [{ actor: 'BTN', line: ['check'], actions,
        hands: { [key(drill.heroCards.map(relabel))]: { f: [40, 35, 25, 0], ev: [3, 3.1, 3.05, -2] } } }],
    }],
  };
}

test('a flop pack answers the drill through a suit relabelling', () => {
  const record = createFlopPackProvider(syntheticPack())(drill);
  assert.deepEqual(record.actions.map(({ id, frequency }) => [id, frequency]), [['check', 40], ['bet-small', 35], ['bet-large', 25], ['all-in', 0]]);
  assert.equal(record.solverMeta.exploitabilityPct, 0.2);
});

test('a flop pack declines other pots, ranges, sizes and streets', () => {
  const provider = createFlopPackProvider(syntheticPack());
  assert.equal(provider(updateSpot(drill, { pot: 7 })), null);
  assert.equal(provider(updateSpot(drill, { opponentRange: 'tight' })), null);
  assert.equal(provider({ ...drill, betSizes: [50, 100] }), null);
  assert.equal(provider({ ...drill, toCall: 2 }), null);
  assert.equal(provider({ ...drill, board: [...drill.board, '2c'], street: 'turn' }), null);
});

test('a matching flop solve grades at three bars', () => {
  const router = createSolverRouter([{ lookup: createFlopPackProvider(syntheticPack()) }]);
  const result = calculateStrategy(drill, router.provider);
  assert.equal(result.exact, true);
  assert.equal(result.confidence.bars, 3);
});

test('the shipped flop pack covers every flop drill for every hero combo in range', async () => {
  const pack = JSON.parse(await readFile(new URL('../data/solver-packs/flop-srp-6max-100bb.json', import.meta.url), 'utf8'));
  const provider = createFlopPackProvider(pack);
  for (const spot of pack.spots) {
    assert.ok(spot.exploitabilityPct <= 0.25, spot.id);
    const state = updateSpot(createSpot(spot.id), { players: 6 });
    const record = provider(state);
    assert.ok(record, `${spot.id} drill hand`);
    assert.ok(Math.abs(record.actions.reduce((sum, { frequency }) => sum + frequency, 0) - 100) < 1e-9);
  }
});
