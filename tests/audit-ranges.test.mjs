import test from 'node:test';
import assert from 'node:assert/strict';
import { renderRanges } from '../src/explorer.js';
import { positionsFor } from '../src/game.js';
import { preflopOpeningRange, preflopRangeChart, solvePreflopGto } from '../src/preflop-gto.js';
import { buildPreActQuestions, opponentLine, rangeOptions, renderReview } from '../src/pre-act-questions.js';
import { openRangeLine } from '../src/reasoning.js';
import { narrowSpotRanges } from '../src/range-recap.js';
import { rangeWeightText } from '../src/ranges.js';

const btnOpen = {
  street: 'preflop',
  spotType: 'blind-defense',
  heroPosition: 'BB',
  opponentPosition: 'BTN',
  heroRange: 'balanced',
  opponentRange: 'balanced',
  players: 6,
  stackDepth: 100,
  effectiveStack: 99,
  heroCommitted: 1,
  toCall: 1.5,
  pot: 4,
  board: [],
};

test('BB vs a BTN 2.5 BB open shows the same continuing suited connectors as the action chart', () => {
  const chart = preflopRangeChart(btnOpen, 'hero');
  const hands = [ ['5h', '4h'], ['6h', '5h'], ['7h', '6h'], ['8h', '7h'], ['9h', '8h'] ];
  for (const heroCards of hands) {
    const spot = { ...btnOpen, heroCards };
    const handClass = heroCards.map((card) => card[0]).join('') + 's';
    const solution = solvePreflopGto(spot);
    const fold = solution.actions.find(({ id }) => id === 'fold');
    assert.ok(chart.weights[handClass] > 0);
    assert.equal(chart.weights[handClass], (100 - fold.frequency) / 100);
    assert.match(renderRanges(spot), /Continue vs BTN 2.5 BB open/);
    assert.match(renderRanges(spot), new RegExp(`aria-label="${handClass}, [1-9][0-9]*% training chart weight, dealt hand"`));
  }
});

function singleOpener(position) {
  const players = 6;
  const stackDepth = 100;
  return {
    street: 'preflop', players, stackDepth, board: [],
    seats: [
      { position: 'BB', isHero: true, cards: ['As', 'Kd'] },
      { position, profile: 'gto' },
    ],
    decisions: [{
      position, profile: 'gto', kind: 'raise', amount: 2.5, street: 'preflop', board: [],
      players, stackDepth, positions: positionsFor(players), currentBet: 1, raises: 0,
      limpers: 0, pot: 1.5, committed: 0, stack: stackDepth, minRaise: 1, logIndex: 1,
    }],
  };
}

test('HJ and CO widths, live quiz combos, analysis chart and explanation derive from one opening mix', () => {
  for (const [position, minimum, maximum] of [['HJ', 22, 25], ['CO', 28, 30]]) {
    const chart = preflopOpeningRange(position, 6, 100);
    assert.ok(chart.percent >= minimum && chart.percent <= maximum, `${position}: ${chart.percent}%`);
    const hand = singleOpener(position);
    const line = opponentLine(hand);
    const options = rangeOptions(hand, position, { rng: () => 0.5 });
    const correct = options.find(({ kind }) => kind === 'correct');
    const liveCombos = line.range.reduce((sum, combo) => sum + combo.weight, 0);
    assert.equal(correct.combos, Number(liveCombos.toPrecision(3)));
    assert.ok(liveCombos < chart.combos);
    assert.deepEqual(correct.weights, line.weights);
    for (const handClass of ['A5s', 'KJo', 'AA', '54s']) {
      assert.ok(Math.abs(line.weights[handClass] - chart.weights[handClass]) < 1e-9);
    }
    const width = Math.round(chart.percent);
    assert.match(openRangeLine({ ...btnOpen, heroPosition: position, heroCards: ['Kh', 'Jd'] }), new RegExp(`about ${width}%`));
    const [question] = buildPreActQuestions(hand, { bluffQuestions: false, equityQuestions: false, perceivedQuestions: false });
    question.answerId = question.correctId;
    assert.deepEqual(question.options.find(({ id }) => id === question.correctId).weights, line.weights);
    assert.match(JSON.stringify(renderReview([question])), new RegExp(`about ${width}%`));
  }
});

test('range review uses coarse estimated weights and identifies a dealt hand outside the range', () => {
  const spot = {
    ...btnOpen, street: 'flop', board: ['Qs', 'Qd', '5c'], heroCards: ['Qh', '9h'],
    heroRangeLabel: 'Your modeled line', heroRangeBasis: 'modeled',
    heroRangeWeights: { Q9s: 0, J9s: 0.037 },
  };
  const html = renderRanges(spot);
  assert.match(html, /aria-label="Q9s, dealt hand, outside this range"/);
  assert.match(html, /aria-label="J9s, &lt;10% estimated line weight"/);
  assert.equal(rangeWeightText(0.4173, 'modeled'), '≈40%');
});

test('a custom open keeps the hero line and explicitly retains a dealt hand outside the model', () => {
  const hand = singleOpener('CO');
  hand.heroLine = [{ ...hand.decisions[0], amount: 4.25 }];
  const spot = {
    ...btnOpen, street: 'flop', heroPosition: 'CO', board: ['Qs', 'Qd', '5c'],
    heroCards: ['7h', '2d'], heroRangeLabel: 'Modeled line',
  };
  const modeled = narrowSpotRanges(spot, hand);
  assert.equal(modeled.heroRangeWeights.AA, 1);
  assert.ok(modeled.heroRangeWeights['72o'] > 0);
  assert.match(renderRanges(modeled), /aria-label="72o, included for analysis, dealt hand"/);
});
