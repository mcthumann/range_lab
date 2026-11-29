import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSpot, positionsFor } from '../src/game.js';
import { _internal, renderGraph } from '../src/graph.js';

const { NODES, nodePairs, buildSpot, G } = _internal;

test('every map link points at a real situation', () => {
  for (const [id, node] of Object.entries(NODES)) for (const next of node.next) assert.ok(NODES[next], `${id} -> ${next}`);
});

test('every situation builds a valid spot at 2, 6 and 9 handed', () => {
  for (const players of [2, 6, 9]) {
    for (const ways of [2, 3, 4]) {
      for (const pot of ['limped', 'srp', '3bet', '4bet']) {
        Object.assign(G, { ways, pot, turn: 't-barrel' });
        for (const [id, node] of Object.entries(NODES)) {
          if (!node.ways.includes(ways) || (node.pots && !node.pots.includes(pot))) continue;
          const pairs = nodePairs(id, positionsFor(players));
          for (const [hero, villain] of pairs.slice(0, 4)) {
            const spot = buildSpot(id, hero, villain, players);
            assert.doesNotThrow(() => validateSpot(spot), `${id} ${hero} vs ${villain} at ${players}-handed`);
          }
        }
      }
    }
  }
});

test('positions respect the betting order', () => {
  Object.assign(G, { ways: 2, pot: 'srp' });
  const seats = positionsFor(9);
  // In position as the preflop raiser in a single-raised pot means the caller is a blind.
  for (const [, villain] of nodePairs('f-cbet-ip', seats)) assert.ok(['SB', 'BB'].includes(villain));
  // Facing an open: you act after the opener.
  for (const [hero, villain] of nodePairs('vs-open', seats)) assert.ok(seats.indexOf(hero) > seats.indexOf(villain));
});

test('the map renders for every table size', () => {
  for (let players = 2; players <= 10; players += 1) assert.match(renderGraph(null, null, { players }), /situation-map/);
});

test('the map passes the selected multiway field to postflop practice', () => {
  const seats = positionsFor(6);
  for (const ways of [2, 3, 4]) {
    Object.assign(G, { ways, pot: 'srp' });
    const [hero, opponent] = nodePairs('f-cbet-ip', seats)[0];
    const spot = buildSpot('f-cbet-ip', hero, opponent, seats.length);
    assert.equal(spot.playersInPot, ways);
    assert.equal(new Set(spot.activePositions).size, ways);
  }
  assert.deepEqual(nodePairs('f-cbet-ip', positionsFor(2)), []);
});
