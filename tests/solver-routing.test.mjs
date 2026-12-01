import assert from 'node:assert/strict';
import test from 'node:test';
import { createSpot, legalActions } from '../src/game.js';
import { buildSolveRequest } from '../src/real-solver.js';
import { createSolverRouter } from '../src/solver-routing.js';
import { calculateStrategy, createDatasetProvider, evaluateCustomSizing, strategyMatch } from '../src/strategy.js';
import { solverConfidenceBadge, strategyStudyContent } from '../src/ui.js';

const spot = createSpot('river-bluff-catch');
const actions = legalActions(spot).map((action) => ({ ...action, ev: 0, frequency: action.id === 'call' ? 100 : 0 }));
const verified = { actions, solverOrigin: 'verified', source: 'Verified river reference', solverMeta: { exploitabilityPct: 0.2 } };
const imported = createDatasetProvider({ name: 'Imported reference', spots: [{ match: strategyMatch(spot), ...verified, source: undefined }] });

test('a sparse or incompatible import falls through to the strongest matching solver', () => {
  for (const lookup of [() => null, () => ({ ...verified, actions: actions.slice(1) }), imported]) {
    const router = createSolverRouter([{ lookup }, { lookup: () => verified }]);
    assert.equal(router.provider(spot), verified);
    assert.equal(calculateStrategy(spot, router.provider).confidence.bars, 3);
  }
});

test('an asynchronous solver can upgrade a partial reference without losing the fallback on failure', async () => {
  let result = null;
  let failed = false;
  const router = createSolverRouter([
    { lookup: () => null, status: () => ({ state: failed ? 'skipped' : 'idle' }),
      solve: async () => { failed = true; throw new Error('Unreachable'); } },
    { lookup: () => result, status: () => ({ state: result ? 'solved' : 'idle' }), solve: async () => { result = verified; } },
    { lookup: imported },
  ]);
  assert.equal(calculateStrategy(spot, router.provider).confidence.bars, 2);
  assert.equal(await router.prepare(spot), verified);
  assert.equal(router.canPrepare(spot), false);

  const timeout = createSolverRouter([
    { lookup: () => null, status: () => ({ state: 'solving' }), solve: () => new Promise(() => {}) },
    { lookup: imported },
  ]);
  assert.equal((await timeout.prepare(spot, { timeoutMs: 10 })).solverOrigin, 'imported');
});

test('confidence separates converged references, constrained results, and estimates', () => {
  const assertLevel = (record, bars) => assert.equal(calculateStrategy(spot, () => record).confidence.bars, bars);
  assertLevel(null, 1);
  assertLevel(imported(spot), 2);
  assertLevel({ ...verified, source: 'Example (illustrative)' }, 1);
  assertLevel({ ...verified, solverMeta: { exploitabilityPct: 0.9 } }, 2);
  assertLevel({ ...verified, solverMeta: { exploitabilityPct: 0.25, converged: false } }, 2);
  assertLevel({ ...verified, solverMeta: { exploitabilityPct: 0.2, projectedWagers: true } }, 2);
  assertLevel({ ...verified, solverMeta: { exploitabilityPct: 0.2, modeledRanges: true } }, 2);
  assertLevel(verified, 3);
  assert.equal(calculateStrategy({ ...spot, opponentProfile: 'nit' }, () => verified, { exploit: true }).confidence.bars, 1);
  assert.equal(imported({ ...spot, rakeRate: 0.05, rakeCapBB: 3 }), null);
  assert.match(buildSolveRequest({ ...spot, rakeRate: 0.05 }).skip, /zero rake/);
});

test('review and graph render the same rating and expose a sizing downgrade', () => {
  const provider = () => verified;
  const result = calculateStrategy(spot, provider);
  assert.match(solverConfidenceBadge(result), /Solver confidence, 3 of 3 bars/);
  assert.match(strategyStudyContent(spot, provider), /Solver confidence, 3 of 3 bars/);
  const raise = actions.find(({ id }) => id === 'raise');
  const { sizingMeta } = evaluateCustomSizing(spot, raise.size + 0.5, provider);
  assert.equal(sizingMeta.confidence.bars, 1);
  assert.match(solverConfidenceBadge({ ...result, sizingMeta }, { includeSizing: true }), /Solver confidence, 1 of 3 bars/);
});
