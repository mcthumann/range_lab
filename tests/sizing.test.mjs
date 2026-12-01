// Continuous bet-sizing equilibrium & Ganzfried–Sandholm pseudo-harmonic translation checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createSpot, legalActions, updateSpot } from '../src/game.js';
import { betSizeBounds, calculateStrategy, createDatasetProvider, evaluateCustomSizing, pseudoHarmonicWeight } from '../src/strategy.js';
import { act, applyHeroAction, heroSeat, newHand, toSpot } from '../src/simulation.js';

test('pseudoHarmonicWeight satisfies exact boundaries and preserves pot-odds geometry', () => {
  const pot = 10;
  assert.equal(pseudoHarmonicWeight(3.3, 7.5, 3.3, pot), 1);
  assert.equal(pseudoHarmonicWeight(3.3, 7.5, 7.5, pot), 0);
  assert.equal(pseudoHarmonicWeight(3.3, 7.5, 1.0, pot), 1);
  assert.equal(pseudoHarmonicWeight(3.3, 7.5, 20.0, pot), 0);

  // Strictly decreasing as target moves from A to B
  const w4 = pseudoHarmonicWeight(3.3, 7.5, 4.0, pot);
  const w5 = pseudoHarmonicWeight(3.3, 7.5, 5.4, pot);
  const w6 = pseudoHarmonicWeight(3.3, 7.5, 6.8, pot);
  assert.ok(w4 > w5 && w5 > w6, `${w4} > ${w5} > ${w6}`);
  // At arithmetic midpoint (5.4), pseudo-harmonic gives slightly MORE weight to the smaller bet
  // because pot odds change nonlinearly (a/(1+a) is concave).
  assert.ok(w5 < 0.5, `expected pseudo-harmonic midpoint weight < 0.5, got ${w5}`);
});

test('betSizeBounds computes legal min/max/presets and returns null when facing an all-in', () => {
  const flop = createSpot('flop-dry-cbet');
  const bounds = betSizeBounds(flop);
  assert.ok(bounds);
  assert.equal(bounds.isRaise, false);
  assert.ok(bounds.minSize >= 1 && bounds.minSize < bounds.maxSize);
  assert.equal(bounds.maxSize, flop.effectiveStack);
  assert.ok(bounds.presets.some((p) => p.label === 'All-in'));

  const preflop = createSpot('preflop-co-open');
  const preBounds = betSizeBounds(preflop);
  assert.ok(preBounds && preBounds.isRaise);
  assert.equal(preBounds.minSize, 2);
  assert.equal(evaluateCustomSizing(preflop, null).sizingMeta, undefined);

  const facingAllIn = updateSpot(flop, { effectiveStack: 5, toCall: 5, pot: 15 });
  assert.equal(betSizeBounds(facingAllIn), null);
});

test('raise-to sizing respects the prior raise increment and chips already committed', () => {
  const hand = newHand({ players: 2, heroPosition: 'BB' });
  act(hand, 'BTN', 'raise', 2.5);
  const spot = toSpot(hand);
  const bounds = betSizeBounds(spot);
  assert.equal(spot.heroCommitted, 1);
  assert.equal(bounds.minSize + spot.heroCommitted, 4);
  const evaluated = evaluateCustomSizing(spot, bounds.minSize);
  const raise = evaluated.actions.at(-1);
  assert.equal(raise.label, 'Raise to 4 BB');
  assert.ok(evaluated.sizingMeta.evDiffVsOptimal <= 0);
  applyHeroAction(hand, raise);
  assert.equal(heroSeat(hand).committed, 4);
});

test('custom wager trees normalize across the slider without splitting or moving the action grade', () => {
  const spot = createSpot('flop-dry-cbet');
  const bounds = betSizeBounds(spot);
  const steps = 15;
  let actionLevel = null;
  for (let i = 0; i <= steps; i += 1) {
    const size = bounds.minSize + ((bounds.maxSize - bounds.minSize) * i) / steps;
    const result = evaluateCustomSizing(spot, size);
    // Constrained 1-sizing tree: Check + 1 chosen wager (no Red-Bus/Blue-Bus multi-size dilution)
    assert.equal(result.actions.length, 2, `expected 2 actions at size ${size}`);
    const total = result.actions.reduce((s, a) => s + a.frequency, 0);
    assert.ok(Math.abs(total - 100) < 0.25, `size ${size} summed to ${total}`);
    assert.ok(result.sizingMeta && Number.isFinite(result.sizingMeta.evDiffVsOptimal));
    const mix = result.actionLevel.actions.map(({ id, frequency }) => [id, frequency]);
    if (actionLevel) assert.deepEqual(mix, actionLevel);
    else actionLevel = mix;
  }
});

test('game-theoretic directional sanity: deep-stack all-in overbet reduces betting frequency vs standard sizing', () => {
  const spot = createSpot('flop-dry-cbet');
  const smallBet = evaluateCustomSizing(spot, 2.15); // 33% pot
  const hugeShove = evaluateCustomSizing(spot, spot.effectiveStack); // 97.5 BB at 15 SPR
  const smallFreq = smallBet.actions.at(-1).frequency;
  const shoveFreq = hugeShove.actions.at(-1).frequency;
  assert.ok(smallFreq > shoveFreq, `33% bet (${smallFreq}%) should be played far more often than 15-SPR jam (${shoveFreq}%)`);
  assert.equal(hugeShove.sizingMeta.quality, 'suboptimal');
});

test('imported solver dataset translates off-tree slider sizes via pseudo-harmonic mapping', async () => {
  const dataset = JSON.parse(await readFile(new URL('../data/solver-examples/example-dataset.json', import.meta.url), 'utf8'));
  const provider = createDatasetProvider(dataset);
  const spot = createSpot('flop-dry-cbet');

  // The example has multiple played sizes. A matching wager has a reference EV, but its
  // two-action distribution is reconstructed by the sizing tool.
  const atSmall = evaluateCustomSizing(spot, 2.15, provider);
  assert.equal(atSmall.sizingMeta.method, 'solver-size-reference');
  assert.equal(atSmall.exact, false);
  assert.equal(atSmall.actions.at(-1).ev, provider(spot).actions.find((action) => action.size === 2.15).ev);

  // Off-tree size (3.5 BB, between 2.15 BB and 4.88 BB) uses Ganzfried–Sandholm translation
  const mid = evaluateCustomSizing(spot, 3.5, provider);
  assert.equal(mid.sizingMeta.method, 'pseudo-harmonic');
  assert.match(mid.source, /Pseudo-harmonic/i);
  const total = mid.actions.reduce((s, a) => s + a.frequency, 0);
  assert.ok(Math.abs(total - 100) < 0.25);
  const bestSolvedWager = calculateStrategy(spot, provider).actions.filter((a) => a.size > 0)
    .reduce((best, action) => action.ev > best.ev ? action : best);
  assert.equal(mid.sizingMeta.optimalSize, bestSolvedWager.size);
  assert.equal(mid.sizingMeta.evDiffVsOptimal, Number((mid.actions.at(-1).ev - bestSolvedWager.ev).toFixed(2)));
});

test('a one-wager distribution can retain its source frequencies verbatim', () => {
  const spot = createSpot('flop-dry-cbet');
  const actions = legalActions(spot).map((action) => ({ ...action,
    frequency: action.id === 'check' ? 42.27 : action.id === 'bet-small' ? 57.73 : 0,
    ev: action.id === 'bet-small' ? 2 : 1,
  }));
  const chosen = actions.find((action) => action.id === 'bet-small');
  const result = evaluateCustomSizing(spot, chosen.size, () => ({ actions, source: 'One-wager test reference' }));
  assert.equal(result.exact, true);
  assert.equal(result.sizingMeta.method, 'solver-exact');
  assert.deepEqual(result.actions.map((action) => action.frequency), [42.27, 57.73]);
});
