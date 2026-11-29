import test from 'node:test';
import assert from 'node:assert/strict';
import { createSpot, legalActions, validateSpot } from '../src/game.js';
import { buildSpotFromGraphNode } from '../src/knowledge-graph.js';
import { createPracticeMix, nextMixedSpot, repeatSpot } from '../src/practice.js';
import { createDatasetProvider, decisionBenchmark, leadingAction, strategyMatch } from '../src/strategy.js';

test('a repeat keeps the anchor and deals fresh hole cards', () => {
  const anchor = createSpot('turn-draw-probe');
  const next = repeatSpot(anchor, anchor, () => 0.6);
  const { heroCards: before, ...context } = strategyMatch(anchor);
  const { heroCards: after, ...repeated } = strategyMatch(next);
  assert.deepEqual(repeated, context);
  assert.notDeepEqual(after, before);
  assert.doesNotThrow(() => validateSpot(next));
  assert.notDeepEqual(repeatSpot(anchor, next, () => 0.6).heroCards, next.heroCards);
});

test('each four mixed decisions contains two repeats and two strategic contrasts', () => {
  const anchor = createSpot('preflop-co-open');
  const mix = createPracticeMix(anchor);
  assert.ok(mix);
  const reference = leadingAction(decisionBenchmark(anchor).actions).id;
  let previous = anchor;
  let seed = 89;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let block = 0; block < 3; block += 1) {
    const rounds = Array.from({ length: 4 }, () => {
      const round = nextMixedSpot(mix, previous, random);
      previous = round.spot;
      return round;
    });
    assert.equal(rounds.filter(({ kind }) => kind === 'same').length, 2);
    assert.equal(rounds.filter(({ kind }) => kind === 'contrast').length, 2);
    for (const { spot, kind } of rounds) {
      assert.doesNotThrow(() => validateSpot(spot));
      assert.equal(spot.street, anchor.street);
      assert.deepEqual(legalActions(spot).map(({ id }) => id), legalActions(anchor).map(({ id }) => id));
      const best = leadingAction(decisionBenchmark(spot).actions).id;
      assert.equal(best === reference, kind === 'same');
    }
  }
});

test('thin datasets use one consistent estimate for the entire mix', () => {
  const anchor = buildSpotFromGraphNode('pf-bvb-open');
  const actions = decisionBenchmark(anchor).actions;
  const provider = createDatasetProvider({ name: 'Single-node solver',
    spots: [{ match: strategyMatch(anchor), actions }] });
  const mix = createPracticeMix(anchor, null, provider);
  assert.ok(mix);
  assert.equal(mix.provider, undefined);
  assert.ok(mix.pool.same.length >= 2);
  assert.ok(mix.pool.contrast.length >= 2);
});
