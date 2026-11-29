// Sample solver data + import tool checks. Owned by the docs/tests/QA workstream.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createSpot } from '../src/game.js';
import { calculateStrategy, createDatasetProvider } from '../src/strategy.js';
import { convertNode } from '../tools/solver-import.mjs';

const dir = new URL('../data/solver-examples/', import.meta.url);
const readJson = async (name) => JSON.parse(await readFile(new URL(name, dir), 'utf8'));

test('the bundled example dataset loads and overrides its spots', async () => {
  const dataset = await readJson('example-dataset.json');
  const provider = createDatasetProvider(dataset);
  assert.ok(dataset.spots.length >= 3);
  for (const id of ['flop-dry-cbet', 'flop-wet-cbet', 'preflop-bb-defense']) {
    const result = calculateStrategy(createSpot(id), provider);
    assert.equal(result.exact, true, id);
    assert.match(result.source, /illustrative/i, 'example data must say it is illustrative');
  }
});

test('every node export converts to a record the engine accepts', async () => {
  const files = (await readdir(dir)).filter((f) => f.startsWith('node-') && f.endsWith('.json'));
  assert.ok(files.length >= 3);
  const records = await Promise.all(files.map(async (f) => convertNode(await readJson(f))));
  const provider = createDatasetProvider({ name: 'converted', spots: records });
  for (const f of files) {
    const { spotId } = await readJson(f);
    assert.equal(calculateStrategy(createSpot(spotId), provider).exact, true, f);
  }
});

test('the converter scales chips to bb and fractions to percent', () => {
  const record = convertNode({
    spotId: 'flop-dry-cbet', bigBlind: 10, frequencyUnits: 'fraction',
    actions: [{ name: 'CHECK', freq: 0.5, ev: 30 }, { name: 'BET 21.5', freq: 0.5, ev: 40 }],
  });
  const byId = Object.fromEntries(record.actions.map((a) => [a.id, a]));
  assert.equal(byId.check.frequency, 50);
  assert.equal(byId.check.ev, 3);
  assert.equal(byId['bet-small'].ev, 4);
  assert.equal(record.actions.reduce((s, a) => s + a.frequency, 0), 100);
});

test('the converter refuses actions that the spot cannot take', () => {
  assert.throws(() => convertNode({ spotId: 'flop-dry-cbet', actions: [{ name: 'CALL', freq: 1, ev: 0 }] }));
  assert.throws(() => convertNode({ spotId: 'flop-dry-cbet', actions: [{ name: 'DANCE', freq: 1, ev: 0 }] }));
});
