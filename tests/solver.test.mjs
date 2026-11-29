// Mathematical verification tests for RangeLab's Trusted Solver:
// - Real in-browser Discounted CFR (DCFR) Nash Equilibrium Postflop Solver
// - Real 169-Hand GTO Preflop Equilibrium Charts
// Verifies Nash EV-vs-frequency consistency, low exploitability, zero open-limp bugs,
// exact river card-removal blockers, and multiway middle-seat accuracy.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSpot, getSpots, updateSpot } from '../src/game.js';
import { calculateStrategy, evaluateCustomSizing } from '../src/strategy.js';
import { solvePostflopCfr } from '../src/cfr-solver.js';
import { canonicalHand, solvePreflopGto } from '../src/preflop-gto.js';
import { GRAPH_NODES, buildSpotFromGraphNode } from '../src/knowledge-graph.js';

const freq = (res, id) => res.actions.find((a) => a.id === id)?.frequency ?? 0;
const evOf = (res, id) => res.actions.find((a) => a.id === id)?.ev ?? 0;

test('Nash EV-vs-frequency consistency holds across EVERY built-in and knowledge-graph spot', () => {
  const spots = [...getSpots(), ...GRAPH_NODES.map((n) => buildSpotFromGraphNode(n.id, 100))];
  for (const spot of spots) {
    const res = calculateStrategy(spot);
    const maxEv = Math.max(...res.actions.map((a) => a.ev));
    const totalFreq = res.actions.reduce((s, a) => s + a.frequency, 0);
    assert.ok(Math.abs(totalFreq - 100) <= 0.25, `${spot.id} freq sum ${totalFreq}`);

    for (const action of res.actions) {
      if (action.frequency >= 5) {
        // Every non-trivial equilibrium action must be within tight Nash tolerance of max EV!
        const gap = maxEv - action.ev;
        const tol = Math.max(0.2, spot.pot * 0.025);
        assert.ok(gap <= tol, `${spot.id}: ${action.id} played ${action.frequency}% has EV ${action.ev} vs max ${maxEv} (gap ${gap.toFixed(2)})`);
      }
    }
  }
});

test('DCFR postflop solver converges below 1% pot exploitability (< 0.5% on exact river)', () => {
  for (const id of ['flop-dry-cbet', 'flop-wet-cbet', 'turn-overcard-barrel', 'turn-draw-probe', 'river-bluff-catch', 'river-thin-value']) {
    const spot = createSpot(id);
    const solved = solvePostflopCfr(spot);
    assert.equal(solved.solverMeta.algorithm, 'DCFR');
    const limit = spot.street === 'river' ? 0.5 : 1.0;
    assert.ok(
      solved.solverMeta.exploitabilityPct <= limit,
      `${id} exploitability ${solved.solverMeta.exploitabilityPct}% exceeded ${limit}%`,
    );
  }
});

test('169-hand GTO preflop charts eliminate open-limp bugs and respect position & hand class', () => {
  const coOpen = createSpot('preflop-co-open');
  // AA raises 100%, never limps, never folds
  const aa = calculateStrategy(updateSpot(coOpen, { heroCards: ['As', 'Ah'] }));
  assert.equal(freq(aa, 'raise'), 100);
  assert.equal(freq(aa, 'call'), 0);
  assert.equal(freq(aa, 'fold'), 0);

  // 72o folds 100% from CO, never limps, never raises
  const trash = calculateStrategy(updateSpot(coOpen, { heroCards: ['7c', '2d'] }));
  assert.equal(freq(trash, 'fold'), 100);
  assert.equal(freq(trash, 'call'), 0);
  assert.equal(freq(trash, 'raise'), 0);

  // K9o folds 100% UTG, opens 100% on BTN
  const k9Utg = calculateStrategy(updateSpot(coOpen, { heroPosition: 'UTG', heroCards: ['Kc', '9d'] }));
  const k9Btn = calculateStrategy(updateSpot(coOpen, { heroPosition: 'BTN', heroCards: ['Kc', '9d'] }));
  assert.equal(freq(k9Utg, 'fold'), 100);
  assert.equal(freq(k9Btn, 'raise'), 100);

  // A5s on BTN vs CO open mixes 3-bet high-frequency (blocker bluff), never open-limps
  const a5s = calculateStrategy(createSpot('preflop-btn-three-bet'));
  assert.ok(freq(a5s, 'raise') >= 60, `Expected A5s BTN vs CO to 3-bet often, got ${freq(a5s, 'raise')}%`);
  assert.equal(canonicalHand(['Ah', '5h']), 'A5s');
  assert.ok(solvePreflopGto(coOpen).solverMeta.algorithm === 'GTO-169-Chart');
});

test('real poker spot sanity: river bluff-catch calls, 3-way middle pair calls, and custom slider uses DCFR', () => {
  // River bluff-catch (As Qh on Qd 7s 2c 9s 3c facing polarized 17 BB into 39 BB): pure Call, never folds +EV call!
  const river = calculateStrategy(createSpot('river-bluff-catch'));
  assert.ok(freq(river, 'call') >= 80, `Expected AQ to call river bluff-catch, got ${JSON.stringify(river.actions)}`);
  assert.equal(freq(river, 'fold'), 0);

  // 3-Way Middle Seat Defense (Qh 9h on Kc 9d 5s facing 3 BB): calls, higher EV than raise!
  const mid3 = calculateStrategy(buildSpotFromGraphNode('fl-srp-3way-middle', 100));
  assert.ok(freq(mid3, 'call') >= 80, `Expected 3-way middle pair to call, got ${JSON.stringify(mid3.actions)}`);
  assert.ok(evOf(mid3, 'call') >= evOf(mid3, 'raise'), 'Call EV should beat Raise EV for middle pair 3-way');

  // Custom slider on postflop solves 1-sizing constrained DCFR Nash equilibrium
  const custom = evaluateCustomSizing(createSpot('flop-dry-cbet'), 4.5);
  assert.equal(custom.sizingMeta.method, 'dcfr-constrained');
  assert.equal(custom.solverMeta.algorithm, 'DCFR');
  assert.ok(custom.solverMeta.exploitabilityPct <= 1.0);
});

test('exact river card removal (blockers) shifts EV between unblocking and blocking missed flushes', () => {
  // Board has two spades (7s, 9s) and missed river (3c); Ah Qh vs As Qs have identical hand rank (top pair top kicker)
  // but As blocks Villain's missed nut-flush bluffs and spade combos!
  const base = createSpot('river-bluff-catch');
  const ahQh = calculateStrategy(updateSpot(base, { heroCards: ['Ah', 'Qh'] }));
  const asQs = calculateStrategy(updateSpot(base, { heroCards: ['As', 'Qs'] }));
  assert.notEqual(evOf(ahQh, 'call'), evOf(asQs, 'call'), 'Card removal of spade blockers should alter exact river call EV');
});
