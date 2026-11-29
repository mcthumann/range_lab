// Hand simulator, opponent profiles and full-ring positions. Owned by Claude.
import test from 'node:test';
import assert from 'node:assert/strict';
import { legalActions, positionsFor, validateSpot, rangeMatrix, isInPosition } from '../src/game.js';
import { calculateStrategy } from '../src/strategy.js';
import {
  PROFILES, PROFILE_IDS, newHand, advance, advanceFrames, toSpot, applyHeroAction, applyHeroActionFrames, heroToAct, chenScore, evaluateHand, villainDecision, createRng, act,
} from '../src/simulation.js';

const chips = (hand) => hand.seats.reduce((sum, s) => sum + s.stack + s.committed, 0) + hand.pot;

test('table sizes 2–10 have the right seats, blinds last', () => {
  for (let n = 2; n <= 10; n += 1) {
    const seats = positionsFor(n);
    assert.equal(seats.length, n);
    assert.equal(seats.at(-1), 'BB');
    assert.ok(seats.includes('BTN'));
  }
  assert.deepEqual(positionsFor(9), ['UTG', 'UTG+1', 'MP', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB']);
  assert.equal(positionsFor(), positionsFor(9), 'nine-handed is the default');
});

test('full-ring UTG opens tighter than 6-max UTG; button is in position', () => {
  const width = (pos, players) => rangeMatrix('balanced', pos, {}, players).flat().reduce((s, c) => s + c.weight, 0);
  assert.ok(width('UTG', 9) < width('UTG', 6));
  assert.ok(width('UTG+1', 9) < width('LJ', 9));
  assert.ok(isInPosition({ heroPosition: 'BTN', opponentPosition: 'BB' }));
  assert.ok(!isInPosition({ heroPosition: 'MP', opponentPosition: 'LJ' }));
});

test('Chen scores and the hand evaluator rank hands sensibly', () => {
  assert.equal(chenScore(['As', 'Ad']), 20);
  assert.ok(chenScore(['Ks', 'Qs']) > chenScore(['7c', '2d']));
  const flush = evaluateHand(['As', 'Ks', '9s', '4s', '2s', 'Qd', 'Jc']);
  const straight = evaluateHand(['Ts', '9d', '8c', '7h', '6s', '2d', '2c']);
  const wheel = evaluateHand(['As', '2d', '3c', '4h', '5s', 'Kd', 'Kc']);
  assert.equal(flush.category, 5);
  assert.equal(straight.category, 4);
  assert.equal(wheel.category, 4);
  assert.ok(flush.score > straight.score && straight.score > wheel.score);
});

test('1,000 random hands always finish with every chip accounted for', () => {
  for (let i = 0; i < 1000; i += 1) {
    const players = 2 + (i % 9);
    const profiles = Object.fromEntries(positionsFor(players).map((p, j) => [p, PROFILE_IDS[(i + j) % PROFILE_IDS.length]]));
    const hand = newHand({ players, seed: i + 1, profiles });
    const start = chips(hand);
    let guard = 0;
    while (!hand.complete && guard++ < 60) {
      advance(hand);
      if (hand.complete) break;
      assert.ok(heroToAct(hand), `hand ${i} stalled`);
      const actions = legalActions(toSpot(hand));
      assert.ok(actions.length, `hand ${i} has no hero actions`);
      applyHeroAction(hand, actions[(i + guard) % actions.length]);
    }
    assert.ok(hand.complete, `hand ${i} never finished`);
    const end = hand.seats.reduce((sum, s) => sum + s.stack, 0);
    assert.ok(Math.abs(end - start) < 0.05, `hand ${i} chips ${start} -> ${end}`);
    const cards = [...hand.board, ...hand.seats.flatMap((s) => s.cards)];
    assert.equal(new Set(cards).size, cards.length, `hand ${i} dealt a duplicate card`);
  }
});

test('every hero decision converts to a valid engine spot with a 100% distribution', () => {
  for (let i = 0; i < 60; i += 1) {
    const hand = newHand({ players: 9, seed: 500 + i });
    advance(hand);
    if (!heroToAct(hand)) continue;
    const spot = toSpot(hand);
    assert.doesNotThrow(() => validateSpot(spot));
    const total = calculateStrategy(spot).actions.reduce((s, a) => s + a.frequency, 0);
    assert.ok(Math.abs(total - 100) < 0.25);
  }
});

test('profiles change behaviour in the expected direction', () => {
  const rate = (profile, type) => {
    let hits = 0;
    let n = 0;
    for (let i = 0; i < 1500; i += 1) {
      const hand = newHand({ players: 9, heroPosition: 'BB', seed: 9000 + i, profiles: { UTG: profile } });
      const decision = villainDecision(hand, hand.seats[0]);
      n += 1;
      if (decision.type === type) hits += 1;
    }
    return hits / n;
  };
  const fold = Object.fromEntries(PROFILE_IDS.map((id) => [id, rate(id, 'fold')]));
  assert.ok(fold.nit > fold.gto && fold.gto > fold.lag && fold.lag > fold.maniac, JSON.stringify(fold));
  assert.ok(rate('station', 'call') > 0.1, 'calling stations limp');
  assert.equal(rate('gto', 'call'), 0, 'baseline never open-limps');
  for (const id of PROFILE_IDS) assert.ok(PROFILES[id].label && PROFILES[id].blurb);
});

test('stopAfter preflop ends the drill when preflop betting closes', () => {
  for (let i = 0; i < 40; i += 1) {
    const hand = newHand({ players: 9, seed: 70 + i, stopAfter: 'preflop' });
    let guard = 0;
    while (!hand.complete && guard++ < 10) {
      advanceFrames(hand);
      if (hand.complete) break;
      applyHeroAction(hand, legalActions(toSpot(hand)).find((a) => a.id === 'call' || a.id === 'check') ?? { id: 'fold' });
    }
    assert.ok(hand.complete);
    assert.equal(hand.board.length, 0, 'no flop is dealt in the preflop room');
  }
});

test('a hero closing the street gets an action frame before the board changes', () => {
  const hand = newHand({ players: 2, heroPosition: 'BB', seed: 7 });
  act(hand, 'BTN', 'call');
  const frames = applyHeroActionFrames(hand, { id: 'check' });
  assert.deepEqual(frames.map(({ entries }) => entries.map(({ type }) => type)), [['check'], ['deal']]);
  assert.equal(frames[0].snap.seats.find(({ isHero }) => isHero).lastAction.label, 'Check');
  assert.equal(frames[0].snap.pot, 0);
  assert.equal(frames[0].snap.board.length, 0);
  assert.equal(frames[1].snap.pot, 2);
  assert.equal(frames[1].snap.board.length, 3);
});

test('an opponent all-in call holds its chips before each runout street and the result', () => {
  const hand = newHand({ players: 2, heroPosition: 'BTN', stackDepth: 4, seed: 4 });
  applyHeroActionFrames(hand, { id: 'all-in' });
  const frames = advanceFrames(hand);
  assert.deepEqual(frames.map(({ entries }) => entries.map(({ type }) => type)), [['call'], ['deal'], ['deal'], ['deal'], ['result']]);
  assert.deepEqual(frames.map(({ snap }) => snap.board.length), [0, 3, 4, 5, 5]);
  assert.deepEqual(frames[0].snap.seats.map(({ committed }) => committed), [4, 4]);
  assert.equal(frames[0].snap.seats[1].lastAction.label, 'All-in');
  assert.equal(frames[0].snap.complete, false);
  assert.equal(frames[3].snap.showdown, null);
  assert.equal(frames[4].snap.complete, true);
});

test('an opponent who folds to end the hand is visible before the payout', () => {
  const hand = newHand({ players: 2, heroPosition: 'BTN', stackDepth: 4, seed: 1 });
  applyHeroActionFrames(hand, { id: 'all-in' });
  const [fold, result] = advanceFrames(hand);
  assert.equal(fold.entries[0].type, 'fold');
  assert.equal(fold.snap.seats[1].lastAction.label, 'Fold');
  assert.equal(fold.snap.complete, false);
  assert.equal(result.entries[0].type, 'result');
  assert.equal(result.snap.complete, true);
});

test('the rng is deterministic for a seed', () => {
  const a = createRng(7);
  const b = createRng(7);
  assert.deepEqual([a(), a(), a()], [b(), b(), b()]);
  assert.deepEqual(newHand({ seed: 3 }).seats.map((s) => s.cards), newHand({ seed: 3 }).seats.map((s) => s.cards));
});

test('side pots: a short all-in can only win what it covered, and ties split to the cent', async () => {
  const { splitPots, newHand, evaluateHand } = await import('../src/simulation.js');
  const hand = newHand({ players: 3, seed: 7 });
  hand.board = ['2c', '7d', '9h', 'Js', 'Kd'];
  const [a, b, c] = hand.seats; // BTN, SB, BB
  a.cards = ['As', 'Ah']; a.invested = 10; // best hand, short
  b.cards = ['Qs', 'Qh']; b.invested = 50; // second best
  c.cards = ['3c', '4c']; c.invested = 50; // worst
  const scored = [a, b, c].map((seat) => ({ seat, ...evaluateHand([...seat.cards, ...hand.board]) }));
  const won = Object.fromEntries(splitPots(hand, scored).map((x) => [x.position, x.amount]));
  assert.equal(won[a.position], 30, 'main pot: 10 from each of three players');
  assert.equal(won[b.position], 80, 'side pot: the other 40 from each of the two bigger stacks');
  assert.equal(won[c.position], undefined);

  // Three-way tie on the board: 10 BB splits into 3.34 + 3.33 + 3.33, nothing lost.
  hand.board = ['Ac', 'Kc', 'Qc', 'Jc', 'Tc'];
  for (const seat of [a, b, c]) seat.invested = 10 / 3;
  a.invested = 3.34; b.invested = 3.33; c.invested = 3.33;
  const tie = splitPots(hand, [a, b, c].map((seat) => ({ seat, ...evaluateHand([...seat.cards, ...hand.board]) })));
  assert.equal(Math.round(tie.reduce((s, x) => s + x.amount, 0) * 100), 1000);
});
