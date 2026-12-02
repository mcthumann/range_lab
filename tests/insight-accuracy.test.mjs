import test from 'node:test';
import assert from 'node:assert/strict';
import { createSpot } from '../src/game.js';
import { decisionInsight } from '../src/insight.js';
import { coachingPanel } from '../src/ui.js';

const prose = insight => [insight.key, ...insight.paragraphs].join(' ').replace(/<[^>]+>/g, '');
const action = (id, frequency, ev) => ({ id, label: id, frequency, ev });

test('post-play insight describes an unopened pot as an open', () => {
  const spot = createSpot('preflop-co-open');
  const result = { actions: [action('raise', 94, 0.3), action('fold', 6, 0)] };
  const insight = decisionInsight({ spot, result, chosen: result.actions[1], tone: 'miss' });
  assert.match(prose(insight), /unopened|first in|open.raise/i);
  assert.doesNotMatch(prose(insight), /facing.*raise/i);
});

test('post-play insight avoids claiming a below-price closing call is profitable', () => {
  const spot = createSpot('river-bluff-catch');
  const result = { actions: [action('call', 98, 0.8), action('fold', 2, 0)] };
  const questions = [{ type: 'equityQuestions', equity: 20, needed: 30.4, closesHand: true, answerId: 'A' }];
  const insight = decisionInsight({ spot, result, questions, chosen: result.actions[0], tone: 'good' });
  assert.match(prose(insight), /available equity estimate \(20%\) falls below the 30% break-even price/);
  assert.doesNotMatch(prose(insight), /the call pays|enough of their bets are bluffs|call is profitable|clears the .*price/i);
});

test('a defensible alternate in a mix is discussed without calling it a mistake', () => {
  const spot = { ...createSpot('turn-draw-probe'), street: 'turn' };
  const result = { actions: [action('all-in', 52, 2.4), action('call', 48, 2.39), action('fold', 0, 0)] };
  const insight = decisionInsight({ spot, result, chosen: result.actions[1], tone: 'good' });
  // A fine pick with nothing specific to explain gets no note at all; when there is one, no blame.
  const text = insight ? prose(insight) : '';
  assert.doesNotMatch(text, /too passive|worth less|\b48%|\b52%|gives up/i);
});

test('a live coach response stays optional without replacing the decision write-up', () => {
  const result = {
    actions: [action('call', 100, 1)],
    summary: 'Consider the price before you call <test>.',
  };
  const html = coachingPanel(result, 'ready', { insight: { heading: 'Why calling fits here', html: '<p>The bet is small.</p>' } });
  assert.match(html, /The bet is small/);
  assert.match(html, /<details[^>]*>\s*<summary[^>]*>AI coach note/);
  assert.match(html, /&lt;test&gt;/);
});
