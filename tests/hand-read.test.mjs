// After-action read: what the hero beats and what beats them. Owned by Claude.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newHand, advance, applyHeroAction, heroToAct, toSpot } from '../src/simulation.js';
import { opponentLine } from '../src/pre-act-questions.js';
import { decidingFactor, handKind, rangeRead } from '../src/hand-read.js';

test('hand kinds on a board and preflop', () => {
  const board = ['Ks', '7d', '2c'];
  assert.equal(handKind(['Kh', 'Qd'], board), 'top pair');
  assert.equal(handKind(['7h', '7c'], board), 'sets');
  assert.equal(handKind(['As', 'Ah'], board), 'overpairs');
  assert.equal(handKind(['Kh', '7c'], board), 'two pair');
  assert.equal(handKind(['Qh', 'Jh'], ['Kh', '7h', '2c']), 'draws');
  assert.equal(handKind(['Ah', 'Kh'], []), 'suited aces');
  assert.equal(handKind(['9c', '9d'], []), 'small pairs');
});

test('the nuts is ahead of everything; shares add up to one', () => {
  const board = ['Ks', '7d', '2c', '9h', '4s'];
  const range = [{ cards: ['Qh', 'Qd'], weight: 1 }, { cards: ['Ah', 'Jc'], weight: 0.5 }, { cards: ['8h', '6h'], weight: 1 }];
  const read = rangeRead(['Kh', 'Kd'], board, range);
  assert.equal(read.ahead.share, 1);
  assert.equal(read.behind.share, 0);
  const weak = rangeRead(['3h', '3c'], board, [{ cards: ['Kh', 'Kd'], weight: 1 }, { cards: ['Ah', 'Ad'], weight: 1 }]);
  assert.equal(weak.behind.share, 1);
  assert.deepEqual([...weak.behind.kinds].sort(), ['overpairs', 'sets']);
});

test('a read against a real heads-up line', () => {
  let read = null;
  for (let seed = 1; seed <= 60 && !read; seed += 1) {
    const hand = newHand({ players: 6, seed, heroPosition: 'BB' });
    advance(hand);
    let guard = 0;
    while (!hand.complete && guard++ < 20 && !read) {
      if (!heroToAct(hand)) { advance(hand); continue; }
      const line = opponentLine(hand);
      if (line && hand.board.length >= 3) read = rangeRead(line.hero.cards, hand.board, line.range);
      const spot = toSpot(hand);
      applyHeroAction(hand, { id: spot.toCall > 0 ? 'call' : 'check' });
      advance(hand);
    }
  }
  assert.ok(read, 'some postflop heads-up spot');
  const sum = read.ahead.share + read.close.share + read.behind.share;
  assert.ok(Math.abs(sum - 1) < 1e-9);
});

test('a deciding factor only when a tested change moved the leading action a lot', () => {
  const factors = [
    { label: 'Blockers', value: 'x', lean: { strength: 1, actionId: 'call', delta: 8, reference: 'Swap a card' } },
    { label: 'Pot odds & MDF', value: 'y', lean: { strength: 3, actionId: 'call', delta: 40, reference: 'Double the bet' } },
    { label: 'Position', value: 'z', lean: { strength: 3, actionId: 'fold', delta: 50, reference: 'Move seats' } },
  ];
  assert.equal(decidingFactor(factors, 'call').label, 'Pot odds & MDF');
  assert.equal(decidingFactor(factors.slice(0, 1), 'call'), null);
});

test('explain mixed, counterintuitive and range-driven spots; stay quiet in obvious ones', async () => {
  const { explanationNeed, handLook } = await import('../src/hand-read.js');
  const act = (id, frequency) => ({ id, frequency });
  assert.equal(handLook(['As', 'Ad'], []), 'strong');
  assert.equal(handLook(['7c', '2d'], []), 'weak');
  // Aces raise: obvious.
  assert.deepEqual(explanationNeed({ actions: [act('raise', 98), act('call', 2)], heroCards: ['As', 'Ad'], board: [] }), { show: false, reason: '' });
  // A real mix.
  assert.equal(explanationNeed({ actions: [act('call', 60), act('fold', 40)], heroCards: ['Kd', 'Qd'], board: [] }).reason, 'mixed');
  // Folding an overpair is counterintuitive.
  assert.equal(explanationNeed({ actions: [act('fold', 95), act('call', 5)], heroCards: ['Kh', 'Kc'], board: ['9s', '8s', '7s'] }).reason, 'counterintuitive');
  // A strong-looking hand that is behind most of their range.
  const read = { ahead: { share: 0.3 }, close: { share: 0.1 }, behind: { share: 0.6 } };
  assert.equal(explanationNeed({ actions: [act('call', 95), act('fold', 5)], heroCards: ['Ah', 'Kd'], board: ['Ac', '8h', '3d'], read }).reason, 'range');
});
