// After-hand opponent range recap. Owned by Claude.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newHand, advance, applyHeroAction, heroToAct, toSpot } from '../src/simulation.js';
import { classWeights, handRecap, lineRange, equityVsRange } from '../src/range-recap.js';

// Plays a hand where the hero just calls or checks every decision, so it reaches showdown often.
function playPassive(seed) {
  const hand = newHand({ players: 6, seed, heroPosition: 'BB' });
  advance(hand);
  let guard = 0;
  while (!hand.complete && guard++ < 20) {
    if (!heroToAct(hand)) { advance(hand); continue; }
    const spot = toSpot(hand);
    applyHeroAction(hand, { id: spot.toCall > 0 ? 'call' : 'check' });
    advance(hand);
  }
  return hand;
}

test('opponent decisions are recorded with the action they took', () => {
  const hand = playPassive(3);
  assert.ok(hand.decisions.length > 0);
  for (const d of hand.decisions) {
    assert.ok(['fold', 'check', 'call', 'raise'].includes(d.kind));
    const entry = hand.log.slice(d.logIndex).find((e) => e.position === d.position);
    assert.ok(entry, 'each decision points at its log entry');
  }
});

test('the line range always contains the cards the opponent really held', () => {
  let checked = 0;
  for (let seed = 1; seed <= 40 && checked < 8; seed += 1) {
    const hand = playPassive(seed);
    const hero = hand.seats.find((s) => s.isHero);
    for (const seat of hand.seats.filter((s) => !s.isHero && !s.folded)) {
      const range = lineRange(hand, seat.position, { dead: [...hero.cards, ...hand.board] });
      const own = range.find((x) => x.cards.every((c) => seat.cards.includes(c)));
      assert.ok(own && own.weight > 0, `seed ${seed}: ${seat.position}'s real hand is in its range`);
      assert.ok(range.length < 1326, 'the line narrows the range');
      checked += 1;
    }
  }
  assert.ok(checked >= 4, 'enough hands reached later streets');
});

test('recap reports the line, the range and the hero decision equity', () => {
  let found = null;
  for (let seed = 1; seed <= 60 && !found; seed += 1) {
    const hand = playPassive(seed);
    if (hand.showdown) found = { hand, recap: handRecap(hand) };
  }
  assert.ok(found, 'some passive hand reaches showdown');
  const { recap } = found;
  assert.ok(recap.line.length >= 1);
  assert.ok(recap.combos > 0);
  assert.ok(recap.weights.size > 0);
  assert.ok(recap.actual?.cards.length === 2, 'the opponent showed down');
  assert.ok(recap.decision.equity >= 0 && recap.decision.equity <= 100);
});

test('equity against a range is sensible', () => {
  const board = ['2c', '7d', '9h', 'Js', '3s'];
  const nuts = equityVsRange(['Ah', 'Ad'], board, [{ cards: ['Kc', 'Qc'], weight: 1 }]);
  assert.equal(nuts, 1);
  const tie = equityVsRange(['Ah', 'Kd'], board, [{ cards: ['As', 'Kc'], weight: 1 }]);
  assert.equal(tie, 0.5);
  assert.equal(equityVsRange(['Ah', 'Kd'], board, [{ cards: ['Js', 'Kc'], weight: 1 }]), null);
});

test('the range uses the observed bet size', () => {
  const decision = {
    position: 'BB', profile: 'gto', street: 'flop', board: ['Qd', '7s', '2c'],
    players: 6, positions: ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'], currentBet: 0, raises: 0,
    preflopAggressor: 'BB', limpers: 0, pot: 12, committed: 0, stack: 90, minRaise: 1, logIndex: 6, kind: 'raise',
  };
  const small = lineRange({ decisions: [{ ...decision, amount: 3.96 }] }, 'BB', { dead: decision.board });
  const large = lineRange({ decisions: [{ ...decision, amount: 9 }] }, 'BB', { dead: decision.board });
  assert.ok(small.some(({ cards }) => cards.includes('Ah') && cards.includes('Ad')));
  assert.ok(!large.some(({ cards }) => cards.includes('Ah') && cards.includes('Ad')));
  assert.ok(large.some(({ cards }) => cards.includes('7h') && cards.includes('7d')));
});

test('extending a range after removing new board cards matches rebuilding the whole line', () => {
  let hand;
  let position;
  for (let seed = 1; seed <= 20 && !position; seed += 1) {
    hand = playPassive(seed);
    position = hand.seats.find(({ isHero, position: seat }) => !isHero && hand.decisions.filter((d) => d.position === seat).length >= 2)?.position;
  }
  assert.ok(position);
  const [first, next] = hand.decisions.filter((d) => d.position === position);
  const hero = hand.seats.find((seat) => seat.isHero);
  const before = lineRange(hand, position, { dead: [...hero.cards, ...first.board], before: next.logIndex });
  const dead = [...hero.cards, ...hand.board];
  assert.deepEqual(lineRange(hand, position, { dead, prior: before, skip: 1 }), lineRange(hand, position, { dead }));
});

test('range tiles weight only live combinations of each hand class', () => {
  const weights = classWeights([{ cards: ['Ah', 'As'], weight: 1 }], ['Ac', 'Ad']);
  assert.equal(weights.get('AA'), 1);
});

test('narrowSpotRanges carries prior-street hero and opponent ranges into postflop spots', async () => {
  const { narrowSpotRanges } = await import('../src/range-recap.js');
  let target = null;
  for (let seed = 1; seed <= 40 && !target; seed += 1) {
    const hand = newHand({ players: 2, heroPosition: 'BB', seed });
    advance(hand);
    while (!hand.complete && hand.street === 'preflop') {
      if (!heroToAct(hand)) break;
      const spot = toSpot(hand);
      applyHeroAction(hand, { id: spot.toCall > 0 ? 'call' : 'check' });
      advance(hand);
    }
    if (!hand.complete && hand.street !== 'preflop' && heroToAct(hand)) {
      const spot = narrowSpotRanges(toSpot(hand), hand);
      if (spot.narrowedRanges) target = spot;
    }
  }
  assert.ok(target, 'found a postflop spot with narrowed prior-street ranges');
  assert.equal(target.narrowedRanges, true);
  assert.ok(Object.keys(target.opponentRangeWeights).length === 169 || Object.keys(target.heroRangeWeights).length === 169);
});
