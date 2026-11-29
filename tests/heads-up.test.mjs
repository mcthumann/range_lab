import test from 'node:test';
import assert from 'node:assert/strict';
import { solvePreflopGto } from '../src/preflop-gto.js';
import { villainDecision, createRng } from '../src/simulation.js';

const acts = (toCall) => [{ id: 'fold' }, { id: 'call' }, { id: 'raise', size: toCall > 1 ? 8 : 2.5 }, { id: 'all-in', size: 100 }];
const freq = (r, id) => r.actions.find((a) => a.id === id)?.frequency ?? 0;
const base = { street: 'preflop', effectiveStack: 100, stackDepth: 100 };

test('heads-up button opens a wide range; the same hand folds from a 6-max button', () => {
  const st = { ...base, heroPosition: 'BTN', opponentPosition: 'BB', spotType: 'rfi', pot: 1.5, heroCards: ['Qc', '5d'] };
  assert.ok(freq(solvePreflopGto({ ...st, players: 2, toCall: 0.5 }, acts(0.5)), 'raise') > 50);
  assert.equal(freq(solvePreflopGto({ ...st, players: 6, toCall: 1 }, acts(1)), 'raise'), 0);
});

test('heads-up big blind defends weak offsuit hands it would fold in a ring game', () => {
  const st = { ...base, heroPosition: 'BB', opponentPosition: 'BTN', spotType: 'blind-defense', pot: 3.5, toCall: 1.5, heroCards: ['Kc', '4d'] };
  assert.ok(freq(solvePreflopGto({ ...st, players: 2 }, acts(1.5)), 'fold') < 50);
});

test('simulated heads-up button opens most hands', () => {
  let opens = 0;
  const rng = createRng(5);
  const ranks = '23456789TJQKA';
  for (let i = 0; i < 400; i += 1) {
    const a = ranks[Math.floor(rng() * 13)] + 'shdc'[Math.floor(rng() * 4)];
    let b = a;
    while (b === a) b = ranks[Math.floor(rng() * 13)] + 'shdc'[Math.floor(rng() * 4)];
    const hand = { street: 'preflop', players: 2, positions: ['BTN', 'BB'], raises: 0, limpers: 0, currentBet: 1, rng, seats: [] };
    const seat = { position: 'BTN', profile: 'gto', committed: 0.5, stack: 99.5, cards: [a, b] };
    if (villainDecision(hand, seat).type === 'raise') opens += 1;
  }
  assert.ok(opens / 400 > 0.6, `opened ${opens}/400`);
});
