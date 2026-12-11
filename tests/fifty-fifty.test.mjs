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

test('every 50/50 pair is two solver-backed spots one detail apart with clear plays, same or different', () => {
  const seen = [];
  const kinds = { same: 0, different: 0 };
  for (const [stackDepth, same] of [[100, true], [100, false], [100, true], [100, false], [40, true], [40, false]]) {
    const deal = dealFiftyFifty({ solve, random, stackDepth, avoid: seen, same });
    assert.ok(deal, `a ${same ? 'same' : 'different'} pair at ${stackDepth} BB`);
    seen.push(deal.key);
    const [a, b] = deal.tables;
    assert.equal(deal.same, same);
    assert.equal(a.family === b.family, same);
    kinds[same ? 'same' : 'different'] += 1;
    assert.equal(new Set(deal.plays).size, 2, 'two plays to choose from');
    for (const t of deal.tables) {
      assert.ok(deal.plays.includes(t.family), 'the right play is offered');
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
  assert.deepEqual(kinds, { same: 3, different: 3 });
  assert.equal(new Set(seen).size, seen.length, 'no pair repeats');
});

test('about half of 50/50 pairs share the right play', () => {
  const deals = Array.from({ length: 24 }, () => dealFiftyFifty({ solve, random, stackDepth: 100 })).filter(Boolean);
  assert.ok(deals.length >= 22);
  const same = deals.filter((d) => d.same).length;
  assert.ok(same >= 6 && same <= deals.length - 6, `${same} of ${deals.length}`);
  for (const d of deals) assert.equal(d.tables[0].family === d.tables[1].family, d.same);
});

test('a 50/50 pick is graded for both tables at once', () => {
  const deal = dealFiftyFifty({ solve, random, stackDepth: 100 });
  const truth = deal.tables.map((t) => t.family);
  assert.deepEqual(gradeFiftyFifty(deal, truth), { right: [true, true], correct: true });
  const wrong = (fam) => deal.plays.find((p) => p !== fam);
  assert.deepEqual(gradeFiftyFifty(deal, truth.map(wrong)), { right: [false, false], correct: false });
  assert.deepEqual(gradeFiftyFifty(deal, [truth[0], wrong(truth[1])]), { right: [true, false], correct: false });
  assert.equal(pairKey(deal.tables[0].spot, deal.tables[1].spot), pairKey(deal.tables[1].spot, deal.tables[0].spot));
});

test('the 50/50 tab shows two tables with both plays under each, then the answer', () => {
  const deal = dealFiftyFifty({ solve, random, stackDepth: 100 });
  const before = renderFifty({ deal, picks: null, score: { right: 0, played: 0 } });
  assert.equal((before.match(/class="ff-table"/g) ?? []).length, 2);
  assert.equal((before.match(/data-fifty-pick=/g) ?? []).length, 4);
  assert.doesNotMatch(before, / is-answer|ff-next/);
  const half = renderFifty({ deal, picks: [deal.tables[0].family, null] });
  assert.equal((half.match(/ is-picked/g) ?? []).length, 1, 'one table picked, nothing revealed');
  assert.doesNotMatch(half, / is-answer(?!ed)|ff-next/);
  const after = renderFifty({ deal, picks: deal.tables.map((t) => t.family), score: { right: 1, played: 1, streak: 1 } });
  assert.equal((after.match(/ is-answer(?!ed)/g) ?? []).length, 2);
  assert.match(after, /data-command="fifty-next"/);
  assert.match(renderFifty({ deal: null, loading: true }), /ff-spinner/);
});
