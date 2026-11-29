// Range Matrix Engine (13×13) checks. Owned by the docs/tests/QA workstream.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RANGE_HANDS, RANKS, POSITIONS, DECK, rangeMatrix } from '../src/game.js';

const totalWeight = (matrix) => matrix.flat().reduce((sum, cell) => sum + cell.weight * (cell.hand.length === 2 ? 6 : cell.hand.endsWith('s') ? 4 : 12), 0);

test('deck has 52 unique cards', () => {
  assert.equal(DECK.length, 52);
  assert.equal(new Set(DECK).size, 52);
});

test('the matrix lists all 169 starting-hand classes once', () => {
  assert.equal(RANGE_HANDS.length, 169);
  assert.equal(new Set(RANGE_HANDS).size, 169);
  assert.equal(RANGE_HANDS.filter((h) => h.length === 2).length, 13);
  assert.equal(RANGE_HANDS.filter((h) => h.endsWith('s')).length, 78);
  assert.equal(RANGE_HANDS.filter((h) => h.endsWith('o')).length, 78);
});

test('layout: pairs on the diagonal, suited above, offsuit below', () => {
  const matrix = rangeMatrix('balanced', 'BTN');
  assert.equal(matrix.length, 13);
  matrix.forEach((row, r) => {
    assert.equal(row.length, 13);
    row.forEach((cell, c) => {
      if (r === c) assert.equal(cell.hand, RANKS[r] + RANKS[r]);
      else if (r < c) assert.ok(cell.hand.endsWith('s'), `${cell.hand} at ${r},${c} should be suited`);
      else assert.ok(cell.hand.endsWith('o'), `${cell.hand} at ${r},${c} should be offsuit`);
    });
  });
});

test('weights stay between 0 and 1 for every profile and seat', () => {
  for (const profile of ['balanced', 'tight', 'wide', 'polarized']) {
    for (const position of POSITIONS) {
      for (const cell of rangeMatrix(profile, position).flat()) {
        assert.ok(cell.weight >= 0 && cell.weight <= 1, `${profile}/${position}/${cell.hand}=${cell.weight}`);
      }
    }
  }
});

test('premium hands are always in, trash is out of an early-position range', () => {
  const utg = Object.fromEntries(rangeMatrix('balanced', 'UTG').flat().map((c) => [c.hand, c.weight]));
  for (const hand of ['AA', 'KK', 'QQ', 'AKs']) assert.equal(utg[hand], 1, hand);
  for (const hand of ['72o', '83o', '32o']) assert.equal(utg[hand], 0, hand);
});

test('later seats open wider than earlier seats', () => {
  const widths = ['UTG', 'HJ', 'CO', 'BTN'].map((p) => totalWeight(rangeMatrix('balanced', p)));
  for (let i = 1; i < widths.length; i += 1) assert.ok(widths[i] > widths[i - 1], `widths ${widths}`);
});

test('tight < balanced < wide', () => {
  const [tight, balanced, wide] = ['tight', 'balanced', 'wide'].map((p) => totalWeight(rangeMatrix(p, 'CO')));
  assert.ok(tight < balanced && balanced < wide, `${tight} ${balanced} ${wide}`);
});

test('overrides and custom weight maps are honoured and clamped', () => {
  const overridden = rangeMatrix('balanced', 'UTG', { '72o': 0.5, AA: 2 }).flat();
  assert.equal(overridden.find((c) => c.hand === '72o').weight, 0.5);
  assert.equal(overridden.find((c) => c.hand === 'AA').weight, 1);
  const custom = rangeMatrix({ AKs: 0.25 }).flat();
  assert.equal(custom.find((c) => c.hand === 'AKs').weight, 0.25);
  assert.equal(custom.find((c) => c.hand === 'AA').weight, 0);
});
