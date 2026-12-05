// Reasoned explanations (src/reasoning.js): neighbors in the hero's range solved at the same node,
// the feature that separates them (a draw, the kicker, showdown value), and river blockers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { wasmRunner, solveWith } from '../src/real-solver.js';
import { createSpot } from '../src/game.js';
import { calculateStrategy } from '../src/strategy.js';
import { decisionInsight } from '../src/insight.js';
import { blockerEffect, comboFeatures, createReasoner, neighborCombos, rangeCombos } from '../src/reasoning.js';

const wasm = readFileSync(new URL('../solver/rangelab_solver.wasm', import.meta.url));
const { instance } = await WebAssembly.instantiate(wasm, {});
const run = wasmRunner(instance);
// Tags and the text-style selector after card-tile suits (card-tiles.js) are dropped.
const text = (html) => html.replace(/<[^>]+>/g, '').replace(/\uFE0E/g, '').replace(/&#39;/g, "'");

async function reasoned(spot) {
  const record = solveWith(run, spot);
  const result = calculateStrategy(spot, () => record);
  let ready = null;
  const done = new Promise((resolve) => { ready = resolve; });
  const reasoner = createReasoner({ solve: async (s) => solveWith(run, s, { curve: false }), onReady: () => ready() });
  assert.equal(reasoner.get(spot, result), null, 'first call starts the neighbor solves');
  await done;
  return { result, reasoning: reasoner.get(spot, result) };
}

test('features: flush draw, straight draw and flush blockers', () => {
  const turn = ['Qc', '9h', '4s', 'Th'];
  assert.equal(comboFeatures(['Kh', 'Qh'], turn).flushDraw, true);
  assert.equal(comboFeatures(['Ks', 'Qs'], turn).flushDraw, false);
  assert.equal(comboFeatures(['Ks', 'Qs'], turn).straight, 'gutshot');
  assert.equal(comboFeatures(['Kd', 'Jd'], turn).straight, null, 'a made straight is not a draw');
  assert.equal(comboFeatures(['As', 'Qh'], ['Js', '8s', '3s']).flushDraw, true);
  assert.equal(comboFeatures(['Ah', 'Qh'], ['Js', '8s', '3s', '2s', '7d']).blocker, null);
  assert.equal(comboFeatures(['As', 'Qh'], ['Js', '8s', '3s', '2d', '7d']).blocker, 'As');
});

test('neighbors: same class with other suits and the same kind of hand above and below', () => {
  const spot = createSpot('turn-draw-probe');
  const picks = neighborCombos(spot, { max: 3 });
  assert.ok(picks.some((p) => p.why === 'suits' && !comboFeatures(p.cards, spot.board).flushDraw), 'a K-Q without the heart draw');
  assert.ok(picks.every((p) => p.cards.join('') !== 'KhQh'));
});

test('river blockers: the shares of the hands that beat you and that you beat that your cards remove', () => {
  const spot = createSpot('river-bluff-catch');
  const opp = rangeCombos(spot.opponentRange, spot.opponentPosition, {}, spot.players, spot.board);
  const fx = blockerEffect(['Jc', 'Jh'], spot.board, opp);
  assert.ok(fx.beats.share > 0 && fx.loses.share > 0);
  assert.equal(blockerEffect(['Jc', 'Jh'], spot.board.slice(0, 4), opp), null);
});

test('turn probe: K♥Q♥ raises because of the heart draw, K♠Q♠ only calls', async () => {
  const spot = createSpot('turn-draw-probe');
  const { result, reasoning } = await reasoned(spot);
  const line = reasoning.lines.find((l) => l.startsWith('K♠Q♠'));
  assert.match(line, /without the heart flush draw, calls every time/);
  assert.match(line, /heart flush draw is what lets K♥Q♥ raise/);
  const insight = decisionInsight({ spot, result, reasoning });
  assert.match(text(insight.support), /^K♠Q♠, the same hand without the heart flush draw/);
  assert.match(text(insight.key), /a call needs about 30% equity .* and you have about \d+%/);
  assert.ok(result.actions.find(({ id }) => id === 'raise').ev > result.actions.find(({ id }) => id === 'call').ev);
});

test('river: a missed draw bluffs because it has no showdown value, and the bluff break-even is given', async () => {
  const spot = { ...createSpot('river-thin-value'), heroCards: ['Js', 'Ts'], board: ['Qd', '7s', '2c', '9s', '3c'] };
  const { result, reasoning } = await reasoned(spot);
  const insight = decisionInsight({ spot, result, reasoning, chosen: result.actions.find((a) => a.id === 'check') });
  const out = [insight.key, ...insight.paragraphs].map(text).join(' ');
  assert.match(out, /has more showdown value and checks every time/);
  assert.match(out, /pure bluff of this size needs 43% folds to break even/i);
});

test('river bluff-catch: JJ is near the bottom of the hands that call', async () => {
  const spot = { ...createSpot('river-bluff-catch'), heroCards: ['Jc', 'Jh'] };
  const { reasoning } = await reasoned(spot);
  assert.ok(reasoning.lines.some((l) => /J♣J♥ is near the bottom of the hands that call: 10♠10♥/.test(l)), reasoning.lines.join(' | '));
});
