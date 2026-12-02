// The hero's hand is named by what the hole cards add to the board, everywhere it is named:
// a hand that only plays the board (A-2 on K-K-7-7, A-K on 7-7-7) has no pair of its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { heroMadeHand, postflopStrength } from '../src/simulation.js';
import { handKind, handLook } from '../src/hand-read.js';
import { handWords } from '../src/lesson.js';
import { boardChangeLine } from '../src/reasoning.js';
import { createSpot } from '../src/game.js';
import { calculateStrategy } from '../src/strategy.js';

const kind = (hole, board) => heroMadeHand(hole, board).kind;

test('a hand that only plays the board has no pair of its own', () => {
  assert.equal(kind(['As', '2d'], ['Kh', 'Kc', '7s', '7d']), 'no pair');
  assert.equal(kind(['Ah', 'Kd'], ['7s', '7h', '7c']), 'no pair');
  assert.equal(kind(['Ah', 'Kd'], ['7s', '7h', '7c', '7d']), 'no pair');
  assert.equal(kind(['Ah', 'Kd'], ['5s', '6h', '7c', '8d', '9s']), 'no pair');
  assert.equal(kind(['2c', '3d'], ['Ah', 'Kh', 'Qh', 'Jh', '9h']), 'no pair');
  assert.equal(kind(['Ac', '2d'], ['Kh', 'Kd', 'Ks', '7h', '7d']), 'no pair');
  // The board's pair is not the player's pair either.
  assert.equal(kind(['Ac', 'Qd'], ['9h', '9d', '4s']), 'no pair');
});

test('a hand that improves on the board is named for what it adds', () => {
  assert.equal(kind(['Th', '2d'], ['5s', '6h', '7c', '8d', '9s']), 'straights');
  assert.equal(kind(['4h', '3d'], ['Ah', 'Kh', 'Qh', 'Jh', '2h']), 'flushes');
  assert.equal(kind(['Ac', 'Ad'], ['Kh', 'Kd', 'Ks', '7h', '7d']), 'full houses');
  assert.equal(kind(['Ac', 'Kd'], ['Kh', 'Kc', '7s', '7d']), 'full houses');
  assert.equal(kind(['Ks', 'Kd'], ['Kh', 'Kc', '7s']), 'quads or better');
  assert.equal(kind(['Ac', 'Kd'], ['Kh', 'Kc', '7s']), 'trips');
  assert.equal(kind(['7c', '7d'], ['Kh', '7s', '2c']), 'sets');
  assert.equal(kind(['9h', '7d'], ['Ks', 'Kh', '9c', '7c']), 'two pair');
  assert.equal(kind(['Kh', '7d'], ['Ks', '7h', '2c']), 'two pair');
});

test('one pair is named by where it sits on a paired board, not as two pair', () => {
  assert.equal(kind(['Kh', 'Qd'], ['Ks', '7h', '7c']), 'top pair');
  assert.equal(kind(['Ah', '7d'], ['Ks', 'Kh', '7c']), 'weaker pairs');
  assert.equal(kind(['Ac', 'Ad'], ['Ks', 'Kh', '7c']), 'overpairs');
  assert.equal(kind(['Qc', 'Qd'], ['Ks', 'Kh', '7c']), 'underpairs');
  assert.equal(kind(['9c', '9d'], ['Ks', '7h', '3c']), 'underpairs');
  assert.equal(kind(['Ah', '7d'], ['Ks', '7h', '2c']), 'weaker pairs');
  assert.equal(kind(['Ah', 'Kd'], ['Ks', '7h', '2c']), 'top pair');
});

test('strength follows the hand the player holds, not the board', () => {
  // Board trips, board two pair and a board straight on the river rate as no pair.
  assert.ok(postflopStrength(['Ah', 'Kd'], ['7s', '7h', '7c']).strength < 0.3);
  assert.ok(postflopStrength(['As', '2d'], ['Kh', 'Kc', '7s', '7d']).strength < 0.3);
  assert.ok(postflopStrength(['Ah', 'Kd'], ['5s', '6h', '7c', '8d', '9s']).strength < 0.3);
  // A pocket pair below a paired board's top card is an underpair, not two pair.
  assert.ok(postflopStrength(['Qc', 'Qd'], ['Ks', 'Kh', '7c']).strength < 0.6);
  assert.ok(postflopStrength(['Kh', 'Qd'], ['Ks', '7h', '7c']).strength >= 0.6);
  assert.equal(handLook(['Ah', 'Kd'], ['7s', '7h', '7c']), 'weak');
  assert.equal(handLook(['Ac', 'Kd'], ['Kh', 'Kc', '7s']), 'strong');
});

test('a straight draw needs one of the player\'s cards', () => {
  // Four to a straight on the board is not the player's draw.
  assert.equal(postflopStrength(['Ah', 'Kd'], ['5s', '6h', '7c', '8d']).draw, false);
  assert.equal(postflopStrength(['9h', '2d'], ['5s', '6h', '7c', 'Kd']).draw, true);
  assert.equal(handKind(['Ah', 'Kd'], ['5s', '6h', '7c', '8d']), 'no pair');
});

test('the lesson names what the player holds', () => {
  assert.equal(handWords(['Ah', 'Kd'], ['7s', '7h', '7c']), 'ace-high with no draw');
  assert.equal(handWords(['Qc', 'Qd'], ['Ks', 'Kh', '7c']), 'an underpair');
  assert.equal(handWords(['3c', '2d'], ['Ah', 'Kh', '7c']), 'no pair and no draw');
});

test('a river that completes the board\'s flush is not called your flush', () => {
  const line = boardChangeLine({ heroCards: ['As', 'Kd'], board: ['2h', '7h', '9h', 'Jh', 'Qh'] });
  assert.doesNotMatch(line, /your flush/);
  assert.match(boardChangeLine({ heroCards: ['Ah', 'Kd'], board: ['2h', '7h', '9c', 'Jh', 'Qh'] }), /completes your flush/);
  assert.doesNotMatch(boardChangeLine({ heroCards: ['As', 'Kd'], board: ['5s', '6h', '7c', '8d', '9s'] }), /gives you a straight/);
});

test('the strategy engine names the hero hand by what the hole cards add', () => {
  const base = createSpot('flop-paired-cbet');
  const name = (heroCards, board) => calculateStrategy({ ...base, heroCards, board }).factors.find((f) => f.label === 'Hero hand').value;
  assert.match(name(['As', 'Kd'], ['8s', '8d', '3c']), /· high card$/);
  assert.match(name(['Ac', '3d'], ['8s', '8d', '3c']), /· a pair below top pair$/);
  assert.match(name(['Ac', 'Ad'], ['8s', '8d', '3c']), /· an overpair$/);
  assert.match(name(['Ac', '8h'], ['8s', '8d', '3c']), /· trips$/);
});
