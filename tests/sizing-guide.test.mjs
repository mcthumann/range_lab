import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateCustomSizing, sizingGuide } from '../src/strategy.js';
import { newHand, advanceFrames, toSpot, heroToAct, applyHeroAction } from '../src/simulation.js';
import { calculateStrategy } from '../src/strategy.js';

function raiseSpots(count) {
  const spots = [];
  for (let seed = 0; spots.length < count && seed < 400; seed += 1) {
    const hand = newHand({ players: 6, stackDepth: 100, profiles: {}, seed });
    advanceFrames(hand);
    let steps = 0;
    while (!hand.complete && heroToAct(hand) && steps < 6) {
      steps += 1;
      const spot = toSpot(hand, 'hand');
      if (sizingGuide(spot)) spots.push(spot);
      applyHeroAction(hand, calculateStrategy(spot).actions[0]);
      advanceFrames(hand);
    }
  }
  return spots;
}

test('sizingGuide: the best size grades optimal, the zones nest, and the zone edges grade as drawn', () => {
  const spots = raiseSpots(40);
  assert.ok(spots.length >= 40);
  for (const spot of spots) {
    const g = sizingGuide(spot);
    assert.ok(g.minSize <= g.fine.min && g.fine.min <= g.best.min && g.best.min <= g.bestSize);
    assert.ok(g.bestSize <= g.best.max && g.best.max <= g.fine.max && g.fine.max <= g.maxSize);
    assert.equal(evaluateCustomSizing(spot, g.bestSize).sizingMeta.quality, 'optimal');
    assert.notEqual(evaluateCustomSizing(spot, g.fine.max).sizingMeta.quality, 'suboptimal');
    assert.equal(g.source, 'Training estimate');
  }
});

test('sizingGuide: an imported solver tree sets the best size and is labeled with its source', () => {
  const spot = raiseSpots(1)[0];
  const base = calculateStrategy(spot);
  const raise = base.actions.find((a) => a.id === 'raise');
  assert.ok(raise, 'spot offers a raise');
  const provider = () => ({
    source: 'Test solver',
    actions: base.actions.map((a) => ({ id: a.id, size: a.size, frequency: a.frequency, ev: a.id === 'raise' ? 99 : 0 })),
  });
  const g = sizingGuide(spot, provider);
  assert.equal(g.exact, true);
  assert.equal(g.source, 'Test solver');
  assert.equal(g.bestSize, raise.size);
  assert.ok(g.solved.some((p) => p.size === raise.size));
});

test('sizingGuide returns null when no raise is legal', () => {
  assert.equal(sizingGuide(null), null);
});
