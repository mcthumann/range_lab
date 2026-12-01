import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evaluateCards } from '../src/cfr-solver.js';
import { createSpot, defaultSpot, updateSpot } from '../src/game.js';
import { decisionInsight } from '../src/insight.js';
import { estimatePreflopShove } from '../src/preflop-shove.js';
import { decisionKey, solveWith, wasmRunner } from '../src/real-solver.js';
import { actionTone, calculateStrategy } from '../src/strategy.js';

const { instance } = await WebAssembly.instantiate(readFileSync(new URL('../solver/rangelab_solver.wasm', import.meta.url)));
const solve = (spot) => solveWith(wasmRunner(instance), spot);
const action = (result, id) => result.actions.find((entry) => entry.id === id);
const plain = (insight) => [insight.key, ...insight.paragraphs].join(' ').replace(/<[^>]+>/g, '');

test('a live spot and faithfully rebuilt editor spot share the high monotone range-check reference', () => {
  const live = {
    ...updateSpot(defaultSpot(), { heroPosition: 'BB', opponentPosition: 'BTN',
      heroCards: ['Qs', '7s'], board: ['Kh', 'Qh', 'Jh'], pot: 5, toCall: 0, effectiveStack: 97.5 }),
    spotType: 'defense', playersInPot: 2, preflopRaises: 1, opponentRangeWeights: { AA: 1, AKs: 1, '97s': 0 },
  };
  const rebuilt = updateSpot(live, { heroCards: [...live.heroCards], board: [...live.board] });
  const baseline = calculateStrategy(live);
  const edited = calculateStrategy(rebuilt);
  assert.equal(decisionKey(rebuilt), decisionKey(live));
  assert.deepEqual(edited.actions, baseline.actions);
  assert.equal(action(baseline, 'check').frequency, 100);
  assert.equal(action(baseline, 'bet-small').offTree, true);
  assert.equal(actionTone(action(baseline, 'bet-small'), baseline.actions).evComparable, false);
  assert.equal(calculateStrategy(updateSpot(live, { board: ['8h', '7h', '6h'] })).solverMeta.rangeCheckOnly, undefined);
});

test('river thin value names worse hands that can call and river calling resolves the bet now', () => {
  const thin = createSpot('river-thin-value');
  const result = calculateStrategy(thin, solve);
  assert.equal(result.exact, true);
  const small = action(result, 'bet-small');
  const check = action(result, 'check');
  assert.ok(small.ev >= check.ev);
  assert.ok(check.ev <= thin.pot, 'an IP river check can win at most the current pot');
  assert.match(small.pro, /weaker hands such as QJ[so]/);
  assert.doesNotMatch(small.pro, /better hands fold/);
  assert.match(plain(decisionInsight({ spot: thin, result })), /weaker hands such as QJ[so]/);

  const catchSpot = createSpot('river-bluff-catch');
  const catchResult = calculateStrategy(catchSpot, solve);
  assert.match(action(catchResult, 'call').pro, /wins at showdown when/);
  assert.doesNotMatch(action(catchResult, 'call').pro, /keeps.*in/);
});

test('checking is defensible with weak two pair against a strong representative turn-raise range', () => {
  const state = {
    ...updateSpot(defaultSpot(), { street: 'river', heroCards: ['Qs', '7s'],
      board: ['Kh', 'Qh', 'Jh', 'Js', 'Ks'], pot: 16.42, toCall: 0, effectiveStack: 90,
      heroPosition: 'BB', opponentPosition: 'BTN' }),
    heroRange: { Q7s: 1, KJs: 1, KTs: 1, ATs: 1, JTs: 1 },
    opponentRange: { KQo: 1, KJo: 1, KTo: 0.75, ATo: 0.55, A2o: 0.3, QTo: 0.25, T9s: 0.35 },
  };
  const result = calculateStrategy(state, solve);
  assert.ok(result.exact);
  assert.equal(actionTone(action(result, 'check'), result.actions).tone, 'good');
  const score = (cards) => evaluateCards(cards.map(([rank, suit]) => '23456789TJQKA'.indexOf(rank) * 4 + 'cdhs'.indexOf(suit)));
  assert.ok(score([...state.board, ...state.heroCards]) > score([...state.board, 'As', '2h']));
});

test('an uneven but equal-EV river mix gets an indifference explanation without repeating the graph', () => {
  const spot = createSpot('river-thin-value');
  const result = calculateStrategy(spot, () => ({ actions: [
    { id: 'check', frequency: 2.1, ev: 17.02 }, { id: 'bet-small', frequency: 96.7, ev: 17.02 },
    { id: 'bet-large', frequency: 1.2, ev: 16.79 }, { id: 'all-in', frequency: 0, ev: 12.99 },
  ] }));
  assert.match(result.takeaway, /nearly the same EV/);
  const insight = plain(decisionInsight({ spot, result }));
  assert.match(insight, /nearly equal EV/);
  assert.doesNotMatch(insight, /2\.1%|96\.7%/);
});

test('the engine compares the same explicit inputs across training, study and the editor', () => {
  for (const id of ['flop-dry-cbet', 'flop-wet-cbet', 'flop-paired-cbet', 'turn-overcard-barrel', 'river-bluff-catch', 'river-thin-value']) {
    const base = createSpot(id);
    const live = { ...base, mode: 'hand' };
    const study = base;
    const edited = updateSpot(base, { board: [...base.board], heroCards: [...base.heroCards] });
    const baseline = calculateStrategy(live).actions;
    assert.deepEqual(calculateStrategy(study).actions, baseline, id);
    assert.deepEqual(calculateStrategy(edited).actions, baseline, id);
  }
});

test('an imported result with prior investment is normalized against its fold action', () => {
  const spot = createSpot('river-bluff-catch');
  const result = calculateStrategy(spot, () => ({ actions: [
    { id: 'fold', frequency: 0, ev: -7 }, { id: 'call', frequency: 100, ev: 1 },
    { id: 'raise', frequency: 0, ev: -4 }, { id: 'all-in', frequency: 0, ev: -12 },
  ] }));
  assert.equal(result.exact, true);
  assert.deepEqual(result.actions.map(({ ev }) => ev), [0, 8, 3, -5]);
});

test('preflop shove prices calls, folds, blockers and the stack separately from chart grading', () => {
  const co = createSpot('preflop-co-open');
  const wheel = { ...co, heroCards: ['Ad', '5d'] };
  const unblocked = { ...co, heroCards: ['7d', '2c'] };
  const jam = estimatePreflopShove(wheel, 100);
  assert.ok(jam.folds > 0.9 && jam.folds < 1);
  assert.ok(jam.folds > estimatePreflopShove(unblocked, 100).folds);
  assert.ok(jam.ev > -8 && jam.ev < 1.5);
  assert.ok(estimatePreflopShove(wheel, 200).ev < jam.ev);
  const result = calculateStrategy(wheel);
  const allIn = action(result, 'all-in');
  assert.equal(allIn.evModel, 'preflop-shove');
  assert.equal(actionTone(allIn, result.actions).evComparable, false);
});
