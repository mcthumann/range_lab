// Tests for the real solver (b-inary/postflop-solver compiled to solver/rangelab_solver.wasm).
// Known answers: textbook river toy games with closed-form equilibria, and the upstream crate's own
// example assertion. Run: node --test tests/real-solver.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { wasmRunner, buildSolveRequest, solveWith, createRealSolver, rangeString } from '../src/real-solver.js';
import { legalActions } from '../src/game.js';
import { calculateStrategy, sizingGuide } from '../src/strategy.js';

const wasm = readFileSync(new URL('../solver/rangelab_solver.wasm', import.meta.url));
const { instance } = await WebAssembly.instantiate(wasm, {});
const run = wasmRunner(instance);
const near = (actual, expected, tol, msg) => assert.ok(Math.abs(actual - expected) <= tol, `${msg}: ${actual} vs ${expected}`);

// Every hand plays the board's full house except the pocket pair, so KK = nuts, 33 = air, QQ = bluff catcher.
const toy = { board: 'AhAdAc2s2d', ranges: ['QQ', 'KK,33'], pot: 1000, stack: 1000,
  sizes: { flop: ['100%', ''], turn: ['100%', ''], river: ['100%', ''] }, max_iter: 3000, target_pct: 0.05 };

test('river toy game, pot-sized bet: value always bets, air bluffs half the time (1 bluff : 2 value)', () => {
  const air = run({ ...toy, line: [{ a: 'check' }], hero_player: 1, hero_hand: '3c3h' });
  const nuts = run({ ...toy, line: [{ a: 'check' }], hero_player: 1, hero_hand: 'KcKh' });
  assert.equal(air.ok, true);
  assert.deepEqual(air.actions.map(([a]) => a), ['check', 'allin']);
  near(air.strategy[1], 0.5, 0.01, 'air bluff frequency');
  near(nuts.strategy[1], 1, 0.01, 'nut value-bet frequency');
  near(nuts.hand_ev, 1500, 10, 'nuts win the pot plus a called bet half the time');
  assert.ok(air.exploitability_pct < 0.1);
});

test('river toy game: the bluff catcher calls a pot-sized bet at minimum defence frequency (50%)', () => {
  const r = run({ ...toy, line: [{ a: 'check' }, { a: 'allin' }], hero_player: 0, hero_hand: 'QcQh' });
  assert.deepEqual(r.actions.map(([a]) => a), ['fold', 'call']);
  near(r.strategy[1], 0.5, 0.01, 'call frequency');
  near(r.ev[0], 0, 0.5, 'folding is worth 0 from the start of the street');
  near(r.ev[1], 0, 2, 'calling is indifferent at equilibrium');
});

test('river toy game, half-pot bet: bluff ratio 1:3 (air bluffs a third), catcher calls two thirds', () => {
  const half = { ...toy, stack: 500, sizes: { ...toy.sizes, river: ['50%', ''] } };
  const air = run({ ...half, line: [{ a: 'check' }], hero_player: 1, hero_hand: '3c3h' });
  near(air.strategy[1], 1 / 3, 0.015, 'air bluff frequency');
  const qq = run({ ...half, line: [{ a: 'check' }, { a: 'allin' }], hero_player: 0, hero_hand: 'QcQh' });
  near(qq.strategy[1], 2 / 3, 0.015, 'call frequency');
});

test('upstream example (Td9d6h Qc): IP never folds KsJs (the nut straight) to a 60% bet', () => {
  const r = run({ board: 'Td9d6hQc',
    ranges: ['66+,A8s+,A5s-A4s,AJo+,K9s+,KQo,QTs+,JTs,96s+,85s+,75s+,65s,54s', 'QQ-22,AQs-A2s,ATo+,K5s+,KJo+,Q8s+,J8s+,T7s+,96s+,86s+,75s+,64s+,53s+'],
    pot: 200, stack: 900, sizes: { flop: ['60%,e,a', '2.5x'], turn: ['60%,e,a', '2.5x'], river: ['60%,e,a', '2.5x'] },
    line: [{ a: 'bet', to: 120 }], hero_player: 1, hero_hand: 'KsJs', max_iter: 1000, target_pct: 0.5 });
  assert.equal(r.ok, true);
  assert.deepEqual(r.actions, [['fold', 0], ['call', 0], ['raise', 300]]);
  assert.equal(r.strategy[0], 0);
  near(r.strategy.reduce((a, b) => a + b, 0), 1, 1e-4, 'strategy sums to 1');
  assert.ok(r.exploitability_pct <= 0.5);
});

test('bad requests come back as errors, not crashes', () => {
  assert.equal(run({ ...toy, board: 'Ah' }).ok, false);
  assert.equal(run({ ...toy, hero_player: 1, hero_hand: 'QcQh', line: [{ a: 'check' }] }).ok, false); // not in range
});

// ---------- app integration ----------
const riverSpot = (patch = {}) => ({
  id: 'test-river', mode: 'hand', street: 'river', spotType: 'continuation-bet', players: 6,
  heroPosition: 'BTN', opponentPosition: 'BB', stackDepth: 100, effectiveStack: 90, pot: 20, toCall: 0,
  lastWagerSize: 0, heroCommitted: 0, betSizes: [33, 75], heroCards: ['Ah', 'Kd'], board: ['Kc', '7d', '2s', '5h', '9c'],
  heroRange: 'balanced', opponentRange: 'balanced', heroRangeWeights: {}, opponentRangeWeights: {}, history: [],
  complete: false, roundComplete: false, texture: 'dry', spr: 4.5, ...patch,
});

test('range strings carry the app weights and always include the hero hand', () => {
  const s = rangeString('balanced', 'BTN', {}, 6, '72o');
  assert.match(s, /AA/);
  assert.match(s, /72o:/);
});

test('request: IP hero after a check, exact legal sizes at the hero node', () => {
  const state = riverSpot();
  const { request } = buildSolveRequest(state);
  assert.equal(request.hero_player, 1);
  assert.deepEqual(request.line, [{ a: 'check' }]);
  assert.equal(request.pot, 2000);
  assert.equal(request.stack, 9000);
  const wagers = legalActions(state).filter((a) => a.id.startsWith('bet'));
  for (const w of wagers) assert.ok(request.hero_actions.some((a) => a.a === 'bet' && a.to === Math.round(w.size * 100)));
});

test('request: OOP hero facing a bet replays check then the bet; facing a raise replays bet then raise', () => {
  const facing = buildSolveRequest(riverSpot({ heroPosition: 'BB', opponentPosition: 'BTN', pot: 32, toCall: 12, lastWagerSize: 12 })).request;
  assert.deepEqual(facing.line, [{ a: 'check' }, { a: 'bet', to: 1200 }]);
  assert.equal(facing.pot, 2000);
  const raised = buildSolveRequest(riverSpot({ heroPosition: 'BB', opponentPosition: 'BTN', pot: 54, toCall: 20, heroCommitted: 7, effectiveStack: 83 })).request;
  assert.deepEqual(raised.line, [{ a: 'bet', to: 700 }, { a: 'raise', to: 2700 }]);
  assert.equal(raised.pot, 2000);
  assert.equal(raised.stack, 9000);
});

test('flop, preflop and multiway spots are left to the built-in engine', () => {
  assert.ok(buildSolveRequest(riverSpot({ street: 'flop', board: ['Kc', '7d', '2s'] })).skip);
  assert.ok(buildSolveRequest(riverSpot({ street: 'preflop', board: [] })).skip);
  assert.ok(buildSolveRequest(riverSpot({ activePositions: ['BTN', 'BB', 'CO'] })).skip);
  assert.ok(buildSolveRequest(riverSpot({ activePositions: ['BTN', 'BB'], streetStartedMultiway: true })).skip);
});

test('a live river reraising line replays each prior action and price edits make the line synthetic', () => {
  const spot = riverSpot({ heroPosition: 'BB', opponentPosition: 'BTN', pot: 60, toCall: 24, heroCommitted: 8,
    effectiveStack: 82, liveStreetLine: { street: 'river', hero: 'BB', opponent: 'BTN', toCall: 24, heroCommitted: 8,
      actions: [{ type: 'check', position: 'BB', amount: 0 }, { type: 'bet', position: 'BTN', amount: 3 },
        { type: 'raise', position: 'BB', amount: 8 }, { type: 'raise', position: 'BTN', amount: 29 }] } });
  assert.deepEqual(buildSolveRequest(spot).request.line, [
    { a: 'check' }, { a: 'bet', to: 300 }, { a: 'raise', to: 800 }, { a: 'raise', to: 3200 },
  ]);
  assert.deepEqual(buildSolveRequest({ ...spot, toCall: 16 }).request.line, [
    { a: 'bet', to: 800 }, { a: 'raise', to: 2400 },
  ]);
});

test('a river solve maps 1:1 onto the legal actions and feeds strategy.js as an exact provider', () => {
  const state = riverSpot();
  const record = solveWith(run, state);
  assert.ok(record.actions, record.skip);
  assert.deepEqual(record.actions.map((a) => a.id), legalActions(state).map((a) => a.id));
  near(record.actions.reduce((s, a) => s + a.frequency, 0), 100, 1e-6, 'frequencies total 100');
  const strategy = calculateStrategy(state, () => record);
  assert.equal(strategy.exact, true);
  assert.equal(strategy.source, record.source);
});

test('river facing a raise uses the current decision EV with prior investment sunk', () => {
  const spot = riverSpot({ heroPosition: 'BB', opponentPosition: 'BTN', heroCards: ['As', 'Qh'],
    board: ['Qd', '7s', '2c', '9s', 'Kh'], pot: 54, toCall: 20, heroCommitted: 7, effectiveStack: 83 });
  const record = solveWith(run, spot);
  assert.ok(record.actions, record.skip);
  const { request } = buildSolveRequest(spot);
  const raw = run(request);
  assert.equal(record.actions.find(({ id }) => id === 'fold').ev, 0);
  near(record.actions.find(({ id }) => id === 'call').ev, raw.equity * (spot.pot + spot.toCall) - spot.toCall,
    0.011, 'river call only subtracts the amount due now');
});

test('native solver replays the street from prior-street ranges and never silently substitutes a preset', async () => {
  const spot = riverSpot({ opponentRangeWeights: { AA: 1 }, streetStartOpponentRangeWeights: { QQ: 1 } });
  const { request } = buildSolveRequest(spot);
  const villain = 1 - request.hero_player;
  const expected = rangeString(spot.opponentRange, spot.opponentPosition, { QQ: 1 }, spot.players);
  assert.equal(request.ranges[villain], expected);
  let calls = 0;
  const unavailable = () => { calls += 1; return { ok: false, error: 'Unsolvable input ranges' }; };
  assert.equal(solveWith(unavailable, spot).skip, 'Unsolvable input ranges');
  const provider = createRealSolver({ runAsync: unavailable });
  assert.equal(await provider.solve(spot), null);
  assert.equal(provider.provider(spot), null);
  assert.equal(calls, 2);
});

test('reasoning on a compact tree does not replace the review solution', async () => {
  const spot = riverSpot();
  const provider = createRealSolver({ runAsync: run });
  const compact = await provider.solve(spot, { curve: false });
  assert.ok(compact?.actions);
  assert.equal(provider.provider(spot), null);
  const review = await provider.solve(spot);
  assert.equal(provider.provider(spot), review);
  assert.ok(review.sizeCurve.length > compact.sizeCurve.length);
});

test('top pair top kicker value-bets the river when checked to, and the nuts never fold', () => {
  const value = solveWith(run, riverSpot());
  const check = value.actions.find((a) => a.id === 'check');
  assert.ok(check.frequency < 50, `AK on K7259 checks back ${check.frequency}%`);
  const nuts = solveWith(run, riverSpot({ heroPosition: 'BB', opponentPosition: 'BTN', heroCards: ['8h', '6d'], board: ['Kc', '7d', '2s', '5h', '9c'], pot: 35, toCall: 15, lastWagerSize: 15 }));
  assert.ok(nuts.actions, nuts.skip);
  assert.equal(nuts.actions.find((a) => a.id === 'fold').frequency, 0);
});

test('size curve: extra sizes are solved and drive the sizing guide', () => {
  const state = riverSpot();
  const record = solveWith(run, state, { curve: true });
  assert.ok(record.sizeCurve.length >= 4);
  const guide = sizingGuide(state, () => record);
  assert.equal(guide.exact, true);
  assert.ok(record.sizeCurve.some((p) => Math.abs(p.size - guide.bestSize) < 0.02));
});

test('createRealSolver caches per decision and the provider is synchronous', async () => {
  let calls = 0;
  const real = createRealSolver({ runAsync: async (req) => { calls += 1; return run(req); } });
  const state = riverSpot();
  assert.equal(real.provider(state), null);
  assert.equal(real.status(state).state, 'idle');
  const a = await real.solve(state);
  const b = await real.solve(state);
  assert.equal(calls, 1);
  assert.equal(a, b);
  assert.equal(real.provider(state), a);
  assert.equal((await real.solve(riverSpot({ street: 'flop', board: ['Kc', '7d', '2s'] }))), null);
  assert.equal(real.status(riverSpot({ street: 'flop', board: ['Kc', '7d', '2s'] })).state, 'skipped');
});
