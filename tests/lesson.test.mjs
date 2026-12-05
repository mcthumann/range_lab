// Reason-first lessons for the spots in the 2 December feedback report (D4, D6, D10, D15).
import test from 'node:test';
import assert from 'node:assert/strict';
import { drawsOf, handWords, lessonFor } from '../src/lesson.js';

const a = (id, frequency, ev, size) => ({ id, frequency, ev, ...(size ? { size } : {}) });

test('names a made straight with a flush redraw, and an underpair on a paired board', () => {
  assert.equal(handWords(['7h', '4h'], ['8h', '6s', '5h']), 'a made straight with a flush redraw');
  assert.deepEqual(drawsOf(['7h', '4h'], ['8h', '6s', '5h']), { flush: true, straight: '' });
  assert.equal(handWords(['7s', '7c'], ['4d', 'Ts', 'Td']), 'an underpair');
  assert.equal(handWords(['Kc', 'Th'], ['Ad', '2d', '5s']), 'no pair and no draw');
  assert.equal(handWords(['Kc', 'Th'], ['Jd', '2d', '5s']), 'king-high with no draw');
});

test('D15: folding a straight names the straight, the draw and the rule, not just the EV gap', () => {
  const spot = { street: 'flop', heroCards: ['7h', '4h'], board: ['8h', '6s', '5h'], pot: 7.5, toCall: 2, heroPosition: 'BB', opponentPosition: 'BTN' };
  const actions = [a('fold', 0, 0), a('call', 0, 6.15), a('raise', 59, 15.04, 8), a('all-in', 41, 15.08, 95)];
  const out = lessonFor({ spot, result: { actions }, best: actions[2], mine: actions[0], tone: 'miss' });
  assert.match(out.text, /^You folded a made straight with a flush redraw on a wet 8♥ 6♠ 5♥ flop to a 36% pot bet/);
  assert.match(out.text, /worse made hands and draws will pay you/);
  assert.match(out.text, /Never fold a hand this strong/);
  assert.match(out.rule, /never fold/i);
});

test('D4: betting an underpair on a paired flop is explained by showdown value', () => {
  const spot = { street: 'flop', heroCards: ['7s', '7c'], board: ['4d', 'Ts', 'Td'], pot: 23, toCall: 0, heroPosition: 'HJ', opponentPosition: 'BB' };
  const actions = [a('check', 100, 1.66), a('bet-small', 0, 0.11, 7.7)];
  const out = lessonFor({ spot, result: { actions }, best: actions[0], mine: actions[1], tone: 'miss' });
  assert.match(out.text, /^Betting turns an underpair into a bet that only better hands call/);
  assert.match(out.text, /paired 4♦ 10♠ 10♦ flop has showdown value/);
  assert.match(out.text, /check and let BB bluff or take a free card/);
});

test('D6: equity above the price comes with the required equity and what bridges the gap', () => {
  const spot = { street: 'preflop', board: [], heroCards: ['Js', 'Td'], players: 6, heroPosition: 'SB', opponentPosition: 'UTG', pot: 4, toCall: 2 };
  const actions = [a('fold', 94.9, 0), a('call', 5.1, -0.04), a('all-in', 0, -2.01)];
  const out = lessonFor({ spot, result: { actions, equity: 36 }, best: actions[0], mine: actions[2], tone: 'miss' });
  assert.match(out.text, /about 36% equity against UTG's raising range, and a call needs about 33% equity/);
  assert.match(out.text, /out of position/);
  assert.match(out.text, /BB is still to act/);
  assert.doesNotMatch(out.text, /not enough to continue at this price/);
});

test('D10: a rare but equal-EV check is accepted and told how often it belongs', () => {
  const spot = { street: 'flop', heroCards: ['As', 'Qs'], board: ['Qd', '7s', '2c'], pot: 6.5, toCall: 0, heroPosition: 'CO', opponentPosition: 'BB' };
  const actions = [a('check', 0.4, 9), a('bet-small', 65.7, 9, 2.15), a('bet-large', 33.9, 9, 4.88)];
  const out = lessonFor({ spot, result: { actions }, best: actions[1], mine: actions[0], tone: 'good' });
  assert.match(out.text, /^Top pair on a dry Q♦ 7♠ 2♣ flop is near the top of your range/);
  assert.match(out.text, /Checking has nearly the same EV, so it is not a mistake, but the strategy chooses it only 0.4% of the time/);
});
