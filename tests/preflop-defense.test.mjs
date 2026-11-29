// Regression tests for facing a single preflop open (Claude, per Cole: "there is no way 9s here is not good?").
// Before the fix, 99 in the SB facing a UTG open folded 85%, AA folded 25% from every seat facing a UTG open,
// the best 3-bet size was reported as 3 BB (below the legal minimum) and the verdict said "EV gap 0 BB".
import test from 'node:test';
import assert from 'node:assert/strict';
import { newHand, act, toSpot, heroSeat } from '../src/simulation.js';
import { legalActions } from '../src/game.js';
import { calculateStrategy, evaluateCustomSizing, sizingGuide } from '../src/strategy.js';

const CARDS = {
  AA: ['As', 'Ad'], KK: ['Ks', 'Kd'], QQ: ['Qs', 'Qd'], JJ: ['Js', 'Jd'], TT: ['Ts', 'Td'], 99: ['9h', '9c'],
  88: ['8h', '8c'], 77: ['7h', '7c'], 66: ['6h', '6c'], 55: ['5h', '5c'], 44: ['4h', '4c'], 33: ['3h', '3c'], 22: ['2h', '2c'],
  AKs: ['As', 'Ks'], AKo: ['As', 'Kd'], AQs: ['Ah', 'Qh'], AQo: ['Ah', 'Qd'], AJs: ['Ac', 'Jc'], KQs: ['Kh', 'Qh'], J9s: ['Jh', '9h'],
};

/** 6-max, 100 BB: everyone folds to `opener`, who raises to `size`, then folds to the hero. */
function facingOpen(hero, opener, hand, size = 2.5) {
  const h = newHand({ players: 6, stackDepth: 100, heroPosition: hero, seed: 1 });
  heroSeat(h).cards = [...CARDS[hand]];
  for (let guard = 0; h.queue[0] !== hero && guard < 20; guard += 1) {
    const seat = h.queue[0];
    act(h, seat, seat === opener ? 'raise' : 'fold', size);
  }
  return toSpot(h, 'hand');
}

const freq = (result, id) => result.actions.find((a) => a.id === id)?.frequency ?? 0;
const OPENERS = { SB: ['UTG', 'HJ', 'CO', 'BTN'], BB: ['UTG', 'HJ', 'CO', 'BTN', 'SB'], BTN: ['UTG', 'HJ', 'CO'], CO: ['UTG', 'HJ'], HJ: ['UTG'] };

test("Cole's spot: 99 in the SB vs a UTG open continues, mostly by 3-betting, and a 3-bet to 8 BB is not Poor", () => {
  const spot = facingOpen('SB', 'UTG', '99');
  assert.equal(spot.heroCommitted, 0.5);
  const result = calculateStrategy(spot);
  assert.ok(freq(result, 'fold') <= 15, `99 folds ${freq(result, 'fold')}%`);
  assert.ok(freq(result, 'raise') >= 40, `99 3-bets ${freq(result, 'raise')}%`);
  assert.ok(freq(result, 'raise') > freq(result, 'call'));

  const raiseTo8 = evaluateCustomSizing(spot, 8 - spot.heroCommitted);
  const chosen = raiseTo8.actions.at(-1);
  const best = Math.max(raiseTo8.sizingMeta.bestOverallEv, ...raiseTo8.actions.map((a) => a.ev));
  // app.js grade(): "Poor choice" needs frequency < 10% and an EV loss above 0.15 BB.
  assert.ok(chosen.frequency >= 10 || best - chosen.ev <= 0.15, `raise to 8 BB: ${chosen.frequency}% and ${best - chosen.ev} BB behind`);
  assert.notEqual(raiseTo8.sizingMeta.quality, 'suboptimal');
  // The verdict's best size is a real 3-bet (raise-to), never below the legal minimum, and its EV gap matches the size gap.
  const bestTo = raiseTo8.sizingMeta.optimalSize + spot.heroCommitted;
  assert.ok(bestTo >= raiseTo8.sizingMeta.minSize + spot.heroCommitted && bestTo >= 8 && bestTo <= 13, `best 3-bet to ${bestTo} BB`);
  assert.ok(raiseTo8.sizingMeta.evDiffVsOptimal < 0, 'a smaller-than-best size shows its (small) EV cost');
});

test('the default re-raise is sized from the open, not from the chips still owed', () => {
  const sb = facingOpen('SB', 'UTG', 'AA');
  const bb = facingOpen('BB', 'BTN', 'AA');
  const btn = facingOpen('BTN', 'CO', 'AA');
  const raiseTo = (spot) => legalActions(spot).find((a) => a.id === 'raise').size + spot.heroCommitted;
  assert.equal(raiseTo(sb), 10); // 4x out of position
  assert.equal(raiseTo(bb), 10);
  assert.equal(raiseTo(btn), 7.5); // 3x in position
});

test('premiums never fold and mostly 3-bet, from every seat against every opener', () => {
  for (const [hero, openers] of Object.entries(OPENERS)) {
    for (const opener of openers) {
      for (const hand of ['AA', 'KK', 'QQ', 'AKs']) {
        const result = calculateStrategy(facingOpen(hero, opener, hand));
        assert.ok(freq(result, 'fold') <= 1, `${hero} vs ${opener} ${hand} folds ${freq(result, 'fold')}%`);
        assert.ok(freq(result, 'raise') >= 70, `${hero} vs ${opener} ${hand} raises ${freq(result, 'raise')}%`);
      }
    }
  }
});

test('strong pairs and broadways rarely fold, from every seat against every opener', () => {
  for (const [hero, openers] of Object.entries(OPENERS)) {
    for (const opener of openers) {
      for (const hand of ['JJ', 'TT', '99', 'AQs', 'AKo']) {
        const result = calculateStrategy(facingOpen(hero, opener, hand));
        assert.ok(freq(result, 'fold') <= 15, `${hero} vs ${opener} ${hand} folds ${freq(result, 'fold')}%`);
      }
    }
  }
});

test('middle pairs and suited broadways defend the blinds against late opens; small pairs mostly continue', () => {
  for (const hero of ['SB', 'BB']) {
    for (const opener of ['CO', 'BTN']) {
      for (const hand of ['88', '77', 'AJs', 'KQs']) {
        const result = calculateStrategy(facingOpen(hero, opener, hand));
        assert.ok(freq(result, 'fold') <= 15, `${hero} vs ${opener} ${hand} folds ${freq(result, 'fold')}%`);
      }
    }
    for (const hand of ['66', '55', '44', '33', '22']) {
      const result = calculateStrategy(facingOpen(hero, 'BTN', hand));
      assert.ok(freq(result, 'fold') <= 25, `${hero} vs BTN ${hand} folds ${freq(result, 'fold')}%`);
    }
  }
  for (const hand of ['22', '55', '88']) {
    assert.equal(freq(calculateStrategy(facingOpen('BB', 'UTG', hand)), 'fold'), 0, `BB vs UTG ${hand}`);
  }
});

test('the best 3-bet size for premiums is a standard raise-to (7–13 BB), never the minimum raise', () => {
  for (const [hero, openers] of Object.entries(OPENERS)) {
    for (const opener of openers) {
      const spot = facingOpen(hero, opener, 'QQ');
      const guide = sizingGuide(spot);
      const bestTo = guide.bestSize + guide.committed;
      assert.ok(guide.bestSize > guide.minSize, `${hero} vs ${opener}: best is the minimum raise`);
      assert.ok(bestTo >= 7 && bestTo <= 13, `${hero} vs ${opener}: best 3-bet to ${bestTo} BB`);
      assert.equal(evaluateCustomSizing(spot, guide.bestSize).sizingMeta.quality, 'optimal');
      assert.equal(evaluateCustomSizing(spot, guide.minSize).sizingMeta.quality, 'suboptimal', `${hero} vs ${opener}: min 3-bet`);
    }
  }
});

test('a big single open is still treated as an open (not a 3-bet): marginal hands fold, pairs continue', () => {
  const big = (hand) => calculateStrategy(facingOpen('BB', 'BTN', hand, 7));
  assert.ok(freq(big('J9s'), 'fold') >= 50, `J9s vs a 7 BB open folds ${freq(big('J9s'), 'fold')}%`);
  assert.ok(freq(big('99'), 'fold') <= 15, `99 vs a 7 BB open folds ${freq(big('99'), 'fold')}%`);
  assert.ok(freq(big('AA'), 'raise') >= 70);
});
