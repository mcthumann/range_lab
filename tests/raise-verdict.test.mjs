// The verdict card after a sized bet/raise (Claude, per Cole): grade the action first, then the size.
// Rule 1: if raising was the wrong action, there is no size grade at all; only the action is graded.
// Rule 2: if raising was right, the action grade ignores the size, and the size gets Best/Fine/Too big/Too small.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newHand, act, toSpot, heroSeat, advanceFrames, heroToAct, applyHeroAction } from '../src/simulation.js';
import { betSizeBounds, calculateStrategy, raiseVerdict } from '../src/strategy.js';

function seat(hero, cards, opener = null, size = 2.5) {
  const h = newHand({ players: 6, stackDepth: 100, heroPosition: hero, seed: 1 });
  heroSeat(h).cards = cards;
  for (let guard = 0; h.queue[0] !== hero && guard < 20; guard += 1) act(h, h.queue[0], h.queue[0] === opener ? 'raise' : 'fold', size);
  return toSpot(h, 'hand');
}
const to = (spot, raiseTo) => raiseTo - (spot.heroCommitted ?? 0);

test('wrong action: raising 72o or 74o gets "Poor choice" and no size grade at any size', () => {
  for (const spot of [seat('UTG', ['7h', '2c']), seat('SB', ['7h', '4c'], 'UTG')]) {
    const bounds = betSizeBounds(spot);
    for (const size of [bounds.minSize, bounds.presets[1].size, bounds.maxSize]) {
      const v = raiseVerdict(spot, size);
      assert.equal(v.tone, 'miss', `${spot.heroPosition} ${size}`);
      assert.equal(v.sizeGrade, null, 'no size grade when raising is wrong');
    }
  }
});

test('right action, wild sizes: A9s HJ open stays Correct; the size grade says Too big / Too small / Best', () => {
  const spot = seat('HJ', ['Ac', '9c']);
  const huge = raiseVerdict(spot, to(spot, 73));
  assert.equal(huge.tone, 'good');
  assert.equal(huge.action.frequency, 100);
  assert.equal(huge.loss, 0, 'the action itself lost nothing');
  assert.equal(huge.sizeGrade.word, 'Too big');
  assert.ok(huge.sizeGrade.loss > 1);
  const normal = raiseVerdict(spot, to(spot, 2.5));
  assert.equal(normal.tone, 'good');
  assert.equal(normal.sizeGrade.word, 'Best size');
  assert.equal(normal.sizeGrade.loss, 0, 'no EV cost shown inside the best zone');
  assert.ok(['Fine size', 'Too big'].includes(raiseVerdict(spot, to(spot, 4)).sizeGrade.word));
});

test('right action, wrong size on 3-bets: SB 99 vs UTG and AK in position', () => {
  const sb = seat('SB', ['9h', '9c'], 'UTG');
  const minThree = raiseVerdict(sb, betSizeBounds(sb).minSize);
  assert.notEqual(minThree.tone, 'miss');
  assert.equal(minThree.sizeGrade.word, 'Too small');
  assert.equal(raiseVerdict(sb, to(sb, 10)).sizeGrade.word, 'Best size');
  const ak = seat('BTN', ['As', 'Kd'], 'CO');
  const jam = raiseVerdict(ak, betSizeBounds(ak).maxSize);
  assert.equal(jam.tone, 'good');
  assert.equal(jam.sizeGrade.word, 'Too big');
});

test('postflop raises: the action grade is the same at every size, and a 30x-pot jam is Too big', () => {
  let checked = 0;
  for (let seed = 0; seed < 300 && checked < 4; seed += 1) {
    const h = newHand({ players: 6, stackDepth: 100, profiles: {}, seed });
    advanceFrames(h);
    for (let steps = 0; !h.complete && heroToAct(h) && steps < 8; steps += 1) {
      const spot = toSpot(h, 'hand');
      const bounds = betSizeBounds(spot);
      if (spot.street !== 'preflop' && spot.toCall > 0 && bounds && bounds.maxSize > spot.pot * 8) {
        const verdicts = [bounds.minSize, bounds.presets[1]?.size ?? bounds.minSize, bounds.maxSize].map((size) => raiseVerdict(spot, size));
        const sig = (v) => `${v.tone}|${v.actions.map((a) => `${a.id}:${a.frequency}`).join(' ')}`;
        assert.ok(verdicts.every((v) => sig(v) === sig(verdicts[0])), `seed ${seed}: action grade moved with size`);
        if (verdicts[0].tone !== 'miss') {
          assert.equal(verdicts[2].sizeGrade.word, 'Too big', `seed ${seed}: jam of ${bounds.maxSize} into ${spot.pot}`);
        } else {
          assert.ok(verdicts.every((v) => v.sizeGrade === null));
        }
        checked += 1;
      }
      const strategy = calculateStrategy(spot).actions;
      applyHeroAction(h, strategy.find((a) => a.id === 'call' || a.id === 'check') ?? strategy[0]);
      advanceFrames(h);
    }
  }
  assert.ok(checked >= 2, `only ${checked} postflop raise spots found`);
});
