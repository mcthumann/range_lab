import test from 'node:test';
import assert from 'node:assert/strict';
import { handTakeaway, selectHandTakeaways } from '../src/hand-takeaways.js';

test('routine decisions yield one note and a hand with two misses recalls both in order', () => {
  const routine = { street: 'preflop', priority: 0, loss: 0, text: 'Routine decision.' };
  const flop = { street: 'flop', priority: 2, loss: 0.8, text: 'Revisit the flop.' };
  const river = { street: 'river', priority: 2, loss: 2.3, text: 'Revisit the river size.' };
  assert.deepEqual(selectHandTakeaways([routine]), [routine]);
  assert.deepEqual(selectHandTakeaways([routine, flop, river]), [flop, river]);
  assert.deepEqual(selectHandTakeaways([routine, flop, { ...flop, street: 'turn' }]).map(({ street }) => street), ['turn']);
});

test('a sizing takeaway preserves the original size, confidence and continuation', () => {
  const note = handTakeaway({
    spot: { street: 'turn', heroCommitted: 2 },
    result: { sizingMeta: { size: 20, confidence: { bars: 1 } } },
    tone: 'good', sizeTone: 'miss', bestSize: 12, sizeLoss: 1.25,
  }, 'raise to 14 BB');
  assert.equal(note.priority, 2);
  assert.equal(note.estimate, true);
  assert.equal(note.continuation, 'raise to 14 BB');
  assert.match(note.text, /22 BB.*larger.*14 BB/);
});
