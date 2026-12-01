import test from 'node:test';
import assert from 'node:assert/strict';
import { createSpot, updateSpot } from '../src/game.js';
import { createGtopenPreflopProvider } from '../src/gtopen-preflop.js';
import { createSolverRouter, solverConfidence } from '../src/solver-routing.js';
import { calculateStrategy } from '../src/strategy.js';
import { RANGE_HANDS } from '../src/ranges.js';

const hands = (f, ev) => Object.fromEntries(RANGE_HANDS.map((hand) => [hand, { f, ev }]));
const pack = {
  engine: 'GTOpen test', revision: 'test', iterations: 1, bestResponseGapBB: 0.01,
  game: { players: 6, stack: 100, rakeRate: 0 },
  nodes: [
    { actor: 'CO', raisers: [], pot: 1.5, invested: 0, toCall: 1,
      actions: [{ kind: 'fold', to: 0 }, { kind: 'raise', to: 2.5 }, { kind: 'jam', to: 100 }],
      hands: hands([30, 69.9, 0.1], [0, 0.42, -3]) },
    { actor: 'BTN', raisers: [{ position: 'CO', to: 2.5 }], pot: 4, invested: 0, toCall: 2.5,
      actions: [{ kind: 'fold', to: 0 }, { kind: 'call', to: 2.5 }, { kind: 'raise', to: 7.5 }, { kind: 'jam', to: 100 }],
      hands: hands([10, 50, 40, 0], [0, 0.6, 0.65, -5]) },
    { actor: 'BB', raisers: [{ position: 'BTN', to: 2.5 }], pot: 4, invested: 1, toCall: 1.5,
      actions: [{ kind: 'fold', to: 0 }, { kind: 'call', to: 2.5 }, { kind: 'raise', to: 10 }, { kind: 'jam', to: 100 }],
      hands: hands([20, 60, 20, 0], [-1, -0.4, -0.45, -6]) },
  ],
};
const at6 = (id) => updateSpot(createSpot(id), { players: 6 });

test('GTOpen pack answers first-in, facing-open and blind-defense decisions', () => {
  const provider = createGtopenPreflopProvider(pack);
  const open = provider(at6('preflop-co-open'));
  assert.deepEqual(open.actions.map(({ id, frequency }) => [id, frequency]), [['fold', 30], ['raise', 69.9], ['all-in', 0.1]]);
  assert.equal(open.solverOrigin, 'verified');
  assert.ok(provider(at6('preflop-btn-three-bet')));
  const defense = provider(at6('preflop-bb-defense'));
  assert.deepEqual(defense.actions.map(({ id }) => id), ['fold', 'call', 'raise', 'all-in']);
});

test('GTOpen pack declines other table sizes, rake and mismatched sizes', () => {
  const provider = createGtopenPreflopProvider(pack);
  assert.equal(provider(updateSpot(createSpot('preflop-co-open'), { players: 9 })), null);
  assert.equal(provider({ ...at6('preflop-co-open'), rakeRate: 0.05 }), null);
  assert.equal(provider({ ...at6('preflop-btn-three-bet'), toCall: 3, pot: 4.5 }), null);
  assert.equal(provider({ ...at6('preflop-co-open'), street: 'flop' }), null);
});

test('GTOpen preflop grades at two bars with fold as the zero-EV baseline', () => {
  const router = createSolverRouter([{ lookup: createGtopenPreflopProvider(pack) }]);
  const result = calculateStrategy(at6('preflop-bb-defense'), router.provider);
  assert.equal(result.exact, true);
  assert.equal(result.confidence.bars, 2);
  assert.match(result.confidence.reason, /flop/i);
  const ev = Object.fromEntries(result.actions.map(({ id, ev }) => [id, ev]));
  assert.equal(ev.fold, 0);
  assert.ok(Math.abs(ev.call - 0.6) < 1e-9);
  assert.equal(solverConfidence({ ...result, solverMeta: { ...result.solverMeta, modeledContinuation: false, exploitabilityPct: 0.1 } }).bars, 3);
});

for (const stack of [40, 100, 200]) {
  test(`the shipped ${stack} BB GTOpen pack covers 6-max first-in and blind-defense spots`, async () => {
    const { readFile } = await import('node:fs/promises');
    const shipped = JSON.parse(await readFile(new URL(`../data/solver-packs/gtopen-preflop-6max-${stack}bb.json`, import.meta.url), 'utf8'));
    assert.deepEqual(shipped.game, { ...shipped.game, players: 6, stack, rakeRate: 0 });
    const provider = createGtopenPreflopProvider(shipped);
    for (const id of ['preflop-co-open', 'preflop-btn-three-bet', 'preflop-bb-defense']) {
      const record = provider(updateSpot(at6(id), { stackDepth: stack }));
      assert.ok(record, id);
      assert.ok(Math.abs(record.actions.reduce((sum, { frequency }) => sum + frequency, 0) - 100) < 1e-9, id);
    }
  });
}

test('GTOpen packs are tried in order and matched by stack depth', () => {
  const sbPack = {
    ...pack, game: { ...pack.game, limp: 'SB' },
    nodes: [{ actor: 'SB', raisers: [], pot: 1.5, invested: 0.5, toCall: 0.5,
      actions: [{ kind: 'fold', to: 0 }, { kind: 'call', to: 1 }, { kind: 'raise', to: 3 }, { kind: 'jam', to: 100 }],
      hands: hands([40, 30, 29.9, 0.1], [0, 0.1, 0.12, -4]) }],
  };
  const deep = { ...pack, game: { ...pack.game, stack: 200 } };
  const provider = createGtopenPreflopProvider([sbPack, pack, deep]);
  const sb = provider({ ...at6('preflop-co-open'), heroPosition: 'SB', opponentPosition: 'BB', toCall: 0.5, invested: 0.5 });
  assert.deepEqual(sb.actions.map(({ id, frequency }) => [id, frequency]), [['fold', 40], ['call', 30], ['raise', 29.9], ['all-in', 0.1]]);
  assert.match(sb.source, /small blind may complete/);
  assert.equal(provider(at6('preflop-co-open')).source, 'GTOpen preflop solve · 6-max 100 BB');
  assert.equal(provider(updateSpot(at6('preflop-co-open'), { stackDepth: 200 })).source, 'GTOpen preflop solve · 6-max 200 BB');
  assert.equal(provider(updateSpot(at6('preflop-co-open'), { stackDepth: 40 })), null);
});
