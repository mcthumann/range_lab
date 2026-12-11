import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calculateStrategy } from '../src/strategy.js';
import { createGtopenPreflopProvider, GTOPEN_PACKS } from '../src/gtopen-preflop.js';
import { dealFiftyFifty, gradeFiftyFifty, pairKey, FIFTY_CLEAR } from '../src/fifty-fifty.js';
import { renderFifty } from '../src/fifty-ui.js';
import { handClass } from '../src/coach-lessons.js';

const pack = (stack) => JSON.parse(readFileSync(new URL(`../${GTOPEN_PACKS.find((p) => p.stack === stack).url.slice(2)}`, import.meta.url)));
const provider = createGtopenPreflopProvider([pack(100), pack(40)]);
const cache = new Map();
const solve = (spot) => {
  const key = JSON.stringify(spot);
  if (!cache.has(key)) cache.set(key, calculateStrategy(spot, provider));
  return cache.get(key);
};
let seed = 7;
const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

test('every 50/50 pair is two solver-backed spots one detail apart with different clear plays', () => {
  const seen = [];
  for (const stackDepth of [100, 100, 100, 100, 40, 40]) {
    const deal = dealFiftyFifty({ solve, random, stackDepth, avoid: seen });
    assert.ok(deal, `a pair at ${stackDepth} BB`);
    seen.push(deal.key);
    const [a, b] = deal.tables;
    assert.notEqual(a.family, b.family);
    assert.deepEqual([...deal.plays].sort(), [a.family, b.family].sort());
    for (const t of deal.tables) {
      assert.ok(t.result.exact, 'solver-backed');
      assert.ok(t.rate >= FIFTY_CLEAR, `${t.family} ${t.rate}`);
      assert.equal(t.spot.stackDepth, stackDepth);
      assert.ok(deal.labels[t.family]);
    }
    const differences = [a.spot.heroPosition !== b.spot.heroPosition, a.spot.opponentPosition !== b.spot.opponentPosition, handClass(a.spot.heroCards) !== handClass(b.spot.heroCards)];
    assert.equal(differences.filter(Boolean).length, 1, 'one detail differs');
    assert.equal(a.spot.pot, b.spot.pot);
    assert.equal(a.spot.toCall, b.spot.toCall);
  }
  assert.equal(new Set(seen).size, seen.length, 'no pair repeats');
});

test('a 50/50 pick is graded for both tables at once', () => {
  const deal = dealFiftyFifty({ solve, random, stackDepth: 100 });
  const truth = deal.tables.map((t) => t.family);
  assert.deepEqual(gradeFiftyFifty(deal, truth), { right: [true, true], correct: true });
  assert.deepEqual(gradeFiftyFifty(deal, [...truth].reverse()), { right: [false, false], correct: false });
  assert.equal(pairKey(deal.tables[0].spot, deal.tables[1].spot), pairKey(deal.tables[1].spot, deal.tables[0].spot));
});

test('the 50/50 tab shows two tables with both plays under each, then the answer', () => {
  const deal = dealFiftyFifty({ solve, random, stackDepth: 100 });
  const before = renderFifty({ deal, picks: null, score: { right: 0, played: 0 } });
  assert.equal((before.match(/class="ff-table"/g) ?? []).length, 2);
  assert.equal((before.match(/data-fifty-pick=/g) ?? []).length, 4);
  assert.doesNotMatch(before, / is-answer|ff-next/);
  const after = renderFifty({ deal, picks: deal.tables.map((t) => t.family), score: { right: 1, played: 1, streak: 1 } });
  assert.equal((after.match(/ is-answer(?!ed)/g) ?? []).length, 2);
  assert.match(after, /data-command="fifty-next"/);
  assert.match(renderFifty({ deal: null, loading: true }), /ff-spinner/);
});
