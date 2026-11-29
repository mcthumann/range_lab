import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseHandHistory } from '../src/hand-history.js';
import { PROFILE_DRILLS, nextProfileDrill, profileDrillSpot } from '../src/profile-practice.js';
import { createPracticeMix, nextMixedSpot, practiceSpotKey } from '../src/practice.js';
import { analyzeProfile } from '../src/hand-history.js';
import { renderProfile } from '../src/profile-ui.js';
import { createDatasetProvider } from '../src/strategy.js';
import { buildSolveRequest, solveWith, wasmRunner } from '../src/real-solver.js';

const sample = readFileSync(new URL('../data/sample-hands/sample-6max-session.txt', import.meta.url), 'utf8');
const hands = parseHandHistory(sample.replaceAll('25190010', '12190010')).hands;
const dataset = JSON.parse(readFileSync(new URL('../data/solver-drills/river-100bb.json', import.meta.url), 'utf8'));

test('the import prompt stays primary and demo hands cannot unlock a personal drill', () => {
  const demo = parseHandHistory(sample).hands;
  assert.equal(nextProfileDrill(demo, []), null);
  assert.equal(nextProfileDrill(hands.map((hand) => ({ ...hand, source: 'training' })), []), null);
  const fresh = renderProfile(analyzeProfile([], []));
  assert.match(fresh, /Import your hand history/);
  assert.match(fresh, /Practice first/);
  assert.doesNotMatch(fresh, /Practice 50\/50/);
});

test('profile practice cites real decisions and can prioritize a costly repeated training pattern', () => {
  const focus = nextProfileDrill(hands, []);
  assert.equal(focus.id, 'flop-cbet');
  assert.ok(focus.examples.every((hand) => hand.practiceSpots.includes(focus.id)));
  assert.ok(hands.find((hand) => hand.id === '1219001005').practiceSpots.includes('bb-v-btn'));
  assert.ok(hands.find((hand) => hand.id === '1219001003').practiceSpots.includes('river-bet'));
  const drills = Array.from({ length: 4 }, () => ({ profileDrill: 'bb-v-btn', evLoss: -0.4 }));
  const retest = nextProfileDrill(hands, drills);
  assert.equal(retest.id, 'bb-v-btn');
  assert.match(renderProfile(analyzeProfile(hands, []), { uploadedCount: hands.length, recommendation: retest }), /Retest 50\/50/);
});

test('each profile focus supports a balanced round and a fresh retest', () => {
  for (const key of Object.keys(PROFILE_DRILLS)) {
    const anchor = profileDrillSpot(key);
    const provider = key === 'river-bet' ? createDatasetProvider(dataset) : undefined;
    const seen = new Set();
    let previous = anchor;
    for (let batch = 0; batch < 2; batch += 1) {
      const mix = createPracticeMix(anchor, null, provider);
      assert.ok(mix);
      const types = [];
      for (let round = 0; round < 4; round += 1) {
        const draw = nextMixedSpot(mix, previous, () => 0.5, seen);
        const id = practiceSpotKey(draw.spot);
        assert.ok(!seen.has(id), `repeat in fresh ${key} batch`);
        if (provider) assert.ok(mix.provider(draw.spot).solverMeta.precomputed);
        seen.add(id);
        types.push(draw.kind);
        previous = draw.spot;
      }
      assert.deepEqual(types.sort(), ['contrast', 'contrast', 'same', 'same']);
    }
  }
});

test('the bundled river reference reproduces its frequencies and EV with the shipping solver', async () => {
  const wasm = readFileSync(new URL('../solver/rangelab_solver.wasm', import.meta.url));
  const { instance } = await WebAssembly.instantiate(wasm, {});
  const run = wasmRunner(instance);
  const anchor = profileDrillSpot('river-bet');
  for (const record of dataset.spots) {
    const spot = { ...anchor, ...record.match };
    const raw = buildSolveRequest(spot).request;
    assert.ok(raw.ranges.every(Boolean));
    const solved = solveWith(run, spot);
    assert.deepEqual(solved.actions, record.actions);
    assert.equal(record.solverMeta.projectedWagers, false);
    assert.ok(solved.solverMeta.exploitabilityPct <= dataset.provenance.maxExploitabilityPct);
  }
});
