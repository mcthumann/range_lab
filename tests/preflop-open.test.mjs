// Opening (first-in) charts and the split between the action grade and the size grade (Claude, per Cole).
// Cole's spot: 6-max 100 BB, folded to the HJ with A9s, opened to 73 BB. The card said Fold 95% / Raise 5%
// and "Poor choice −9.42 BB": the wild size was blamed on the action. Raising is right; the size is not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newHand, act, toSpot, heroSeat } from '../src/simulation.js';
import { calculateStrategy, evaluateCustomSizing, sizingGuide } from '../src/strategy.js';

const RANKS = 'AKQJT98765432';
const HANDS = [];
for (let i = 0; i < 13; i += 1) {
  for (let j = i; j < 13; j += 1) {
    if (i === j) HANDS.push([RANKS[i] + RANKS[i], [`${RANKS[i]}h`, `${RANKS[i]}c`], 6]);
    else {
      HANDS.push([`${RANKS[i]}${RANKS[j]}s`, [`${RANKS[i]}h`, `${RANKS[j]}h`], 4]);
      HANDS.push([`${RANKS[i]}${RANKS[j]}o`, [`${RANKS[i]}h`, `${RANKS[j]}c`], 12]);
    }
  }
}
const CARDS = Object.fromEntries(HANDS.map(([name, cards]) => [name, cards]));

/** 6-max, 100 BB, folded to the hero. */
function firstIn(hero, hand) {
  const h = newHand({ players: 6, stackDepth: 100, heroPosition: hero, seed: 1 });
  heroSeat(h).cards = [...CARDS[hand]];
  for (let guard = 0; h.queue[0] !== hero && guard < 20; guard += 1) act(h, h.queue[0], 'fold');
  return toSpot(h, 'hand');
}
const played = (result) => 100 - (result.actions.find((a) => a.id === 'fold')?.frequency ?? 0);

test('opening ranges per seat match standard 6-max 100 BB sizes', () => {
  const expected = { UTG: [15, 19], HJ: [19, 24], CO: [26, 32], BTN: [40, 50], SB: [38, 52] };
  for (const [seat, [lo, hi]] of Object.entries(expected)) {
    const combos = HANDS.reduce((sum, [name, , n]) => sum + (n * played(calculateStrategy(firstIn(seat, name)))) / 100, 0);
    const pct = (combos / 1326) * 100;
    assert.ok(pct >= lo && pct <= hi, `${seat} opens ${pct.toFixed(1)}% (expected ${lo}–${hi}%)`);
  }
});

test('standard opens are near-pure opens and trash folds, seat by seat', () => {
  const opens = {
    UTG: ['AA', '77', '66', 'AKo', 'AJo', 'ATo', 'A9s', 'A8s', 'A5s', 'KTs', 'KQo', 'QJs', 'JTs', 'T9s'],
    HJ: ['55', '44', 'A9s', 'A2s', 'ATo', 'KJo', 'K9s', 'Q9s', 'T9s', '98s'],
    CO: ['22', 'A2s', 'A9o', 'A8o', 'K9s', 'K6s', 'KTo', 'Q9s', 'QTo', 'JTo', '98s', '76s', '65s'],
    BTN: ['22', 'K2s', 'Q5s', 'A4o', 'K8o', 'Q9o', 'J8o', 'T8o', '96s', '85s', '64s'],
  };
  for (const [seat, hands] of Object.entries(opens)) {
    for (const hand of hands) {
      const result = calculateStrategy(firstIn(seat, hand));
      assert.ok(played(result) >= 90, `${seat} ${hand} opens only ${played(result)}%`);
      assert.equal(result.actions.find((a) => a.id === 'call')?.frequency ?? 0, 0, `${seat} ${hand} open-limps`);
    }
  }
  const folds = { UTG: ['K9o', 'A8o', 'J8s', '72o', 'Q9o'], HJ: ['K9o', 'A8o', 'J8o', '72o'], CO: ['K8o', 'Q9o', '72o', 'J7o'], BTN: ['72o', '93o', 'J4o'] };
  for (const [seat, hands] of Object.entries(folds)) {
    for (const hand of hands) assert.equal(played(calculateStrategy(firstIn(seat, hand))), 0, `${seat} ${hand}`);
  }
});

test("Cole's spot: A9s in the HJ is a raise, and a 73 BB open gets a size grade, not a bad action grade", () => {
  const spot = firstIn('HJ', 'A9s');
  const base = calculateStrategy(spot);
  assert.equal(base.actions.find((a) => a.id === 'raise').frequency, 100);
  assert.equal(base.potOdds, null, 'an unopened pot has no pot odds');

  const wild = evaluateCustomSizing(spot, 73 - spot.heroCommitted);
  // Action level: the raise at its best size is the play.
  const level = wild.actionLevel.actions;
  const raise = level.at(-1);
  assert.equal(raise.label, 'Raise');
  assert.ok(raise.frequency >= 90, `action-level raise ${raise.frequency}%`);
  assert.ok(raise.ev >= Math.max(...level.map((a) => a.ev)), 'raising is the best action');
  // Size level: 73 BB is far too big, and that is where the EV cost goes.
  assert.equal(wild.sizingMeta.quality, 'suboptimal');
  assert.ok(wild.sizingMeta.evDiffVsOptimal < -1);
  const guide = sizingGuide(spot);
  assert.ok(73 - spot.heroCommitted > guide.fine.max, '73 BB is outside the fine zone');
  const bestTo = guide.bestSize + guide.committed;
  assert.ok(bestTo >= 2 && bestTo <= 3, `best open ${bestTo} BB`);

  // A normal size grades as a normal raise.
  const normal = evaluateCustomSizing(spot, 2.5 - spot.heroCommitted);
  assert.notEqual(normal.sizingMeta.quality, 'suboptimal');
  assert.ok(normal.actionLevel.actions.at(-1).frequency >= 90);
});

test('a raise the chart does not want still grades as the wrong action at any size', () => {
  const spot = firstIn('UTG', '72o');
  const evaluated = evaluateCustomSizing(spot, 2.5);
  assert.equal(evaluated.actionLevel.actions.at(-1).frequency, 0);
  assert.ok(evaluated.actionLevel.actions.at(-1).ev < 0);
});

test('a missed size never changes the action grade: preflop, 3-bets, 4-bets and postflop bets/raises', async () => {
  const { getSpots } = await import('../src/game.js');
  const { betSizeBounds } = await import('../src/strategy.js');
  const spots = [...getSpots(), firstIn('HJ', 'A9s'), firstIn('SB', '99')];
  for (const spot of spots) {
    const bounds = betSizeBounds(spot);
    if (!bounds) continue;
    const panel = calculateStrategy(spot).actions;
    const passive = (actions) => actions.filter((a) => ['fold', 'check', 'call'].includes(a.id)).map((a) => `${a.id}:${a.frequency}`).join(' ');
    const aggressive = (actions) => Math.round(actions.filter((a) => !['fold', 'check', 'call'].includes(a.id)).reduce((t, a) => t + a.frequency, 0) * 10) / 10;
    for (const size of [bounds.minSize, ...bounds.presets.map((p) => p.size), bounds.maxSize]) {
      const level = evaluateCustomSizing(spot, size).actionLevel.actions;
      assert.equal(passive(level), passive(panel), `${spot.id ?? spot.heroPosition} at ${size}: fold/check/call moved`);
      assert.equal(level.at(-1).frequency, aggressive(panel), `${spot.id ?? spot.heroPosition} at ${size}`);
      assert.equal(level.at(-1).id, bounds.isRaise ? 'raise' : 'bet-small');
    }
  }
});
