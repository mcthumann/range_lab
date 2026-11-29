import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CURRICULUM_CHAPTERS,
  GRAPH_EDGES,
  GRAPH_NODES,
  GRAPH_STREETS,
  buildPersonalGraph,
  buildSpotFromGraphNode,
  classifyDrillToGraphNode,
  classifyHandToGraphEvents,
  connectedPath,
  filterGraph,
  getNextPatternId,
  getPrevPatternId,
} from '../src/knowledge-graph.js';
import { readFile } from 'node:fs/promises';
import { parseHandHistory } from '../src/hand-history.js';
import { validateSpot } from '../src/game.js';
import { calculateStrategy } from '../src/strategy.js';
import { renderPatternLesson } from '../src/explorer.js';

test('knowledge graph covers heads-up, 3-way, all pot types, positions, and 4 streets', () => {
  const ids = new Set(GRAPH_NODES.map((n) => n.id));
  assert.equal(ids.size, GRAPH_NODES.length, 'Node IDs must be unique');

  const streets = new Set(GRAPH_NODES.map((n) => n.street));
  for (const s of GRAPH_STREETS) {
    assert.ok(streets.has(s.id), `Missing street ${s.id}`);
  }

  const playersSet = new Set(GRAPH_NODES.map((n) => n.playersInPot));
  assert.ok(playersSet.has(2), 'Must include heads-up spots');
  assert.ok(playersSet.has(3), 'Must include 3-way spots');

  for (const potType of ['srp', '3bp', '4bp', 'bvb']) {
    assert.ok(GRAPH_NODES.some((n) => n.potType === potType), `Missing pot type ${potType}`);
  }

  for (const role of ['ip', 'oop', 'middle', 'blinds']) {
    assert.ok(GRAPH_NODES.some((n) => n.positionRole === role), `Missing position role ${role}`);
  }
});

test('knowledge graph edges are valid and form an acyclic DAG with connected traversal', () => {
  const ids = new Set(GRAPH_NODES.map((n) => n.id));
  const adj = new Map([...ids].map((id) => [id, []]));

  for (const edge of GRAPH_EDGES) {
    assert.ok(ids.has(edge.from), `Unknown edge source ${edge.from}`);
    assert.ok(ids.has(edge.to), `Unknown edge target ${edge.to}`);
    assert.notEqual(edge.from, edge.to, `Self-loop on ${edge.from}`);
    adj.get(edge.from).push(edge.to);
  }

  // Cycle detection via 3-color DFS
  const color = new Map();
  function dfs(node) {
    color.set(node, 1);
    for (const next of adj.get(node) ?? []) {
      assert.notEqual(color.get(next), 1, `Cycle detected involving ${node} -> ${next}`);
      if (!color.has(next)) dfs(next);
    }
    color.set(node, 2);
  }
  for (const id of ids) {
    if (!color.has(id)) dfs(id);
  }

  // Verify connected path traversal from a 3-way flop spot reaches both preflop origin and river
  const path = connectedPath('fl-srp-3way-cbet');
  assert.ok(path.ancestors.has('pf-3way-coldcall'), '3-way flop should connect upstream to 3-way preflop');
  assert.ok(path.ancestors.has('pf-rfi'), '3-way flop should trace back to RFI');
  assert.ok(path.descendants.has('tn-3way-barrel'), '3-way flop should branch into 3-way turn');
  assert.ok(path.descendants.has('rv-3way-showdown'), '3-way flop should reach 3-way river');
});

test('filtering narrows nodes and edges cleanly across dimensions', () => {
  const threeWay = filterGraph({ players: '3', potType: 'all', position: 'all' });
  assert.ok(threeWay.nodes.length >= 4, 'Should have multiple 3-way nodes across streets');
  assert.ok(threeWay.nodes.every((n) => n.playersInPot === 3));
  assert.ok(threeWay.edges.length >= 3, '3-way nodes should stay connected across streets');

  const bvb = filterGraph({ players: 'all', potType: 'bvb', position: 'all' });
  assert.ok(bvb.nodes.length >= 2);
  assert.ok(bvb.nodes.every((n) => n.potType === 'bvb'));
});

test('every knowledge graph node builds a valid playable spot across 40/100/200 BB and computes 100% strategy', () => {
  for (const depth of [40, 100, 200]) {
    for (const node of GRAPH_NODES) {
      const spot = buildSpotFromGraphNode(node.id, depth);
      validateSpot(spot);
      const strategy = calculateStrategy(spot);
      assert.ok(strategy.actions.length >= 2, `${node.id} at ${depth}bb should yield >=2 legal actions`);
      const sum = strategy.actions.reduce((acc, a) => acc + a.frequency, 0);
      assert.ok(Math.abs(sum - 100) <= 0.25, `${node.id} at ${depth}bb frequencies sum to ${sum}`);
      if (node.playersInPot === 3) {
        assert.equal(spot.activePositions.length, 3, `${node.id} should expose 3 active table seats`);
      }
    }
  }
});

test('every spot uses a distinct decision title and has a cue, street, and cyclic stepping', () => {
  const titles = new Set(GRAPH_NODES.map((node) => node.title));
  assert.equal(titles.size, GRAPH_NODES.length);
  const chapterIds = new Set(CURRICULUM_CHAPTERS.map((c) => c.id));
  for (const node of GRAPH_NODES) {
    assert.equal(buildSpotFromGraphNode(node.id).title, node.title);
    assert.ok(node.cue.length >= 20 && node.cue.length <= 180, `Use one concise cue on ${node.id}`);
    assert.ok(chapterIds.has(node.chapter), `Invalid chapter ${node.chapter} on ${node.id}`);
  }
  const first = GRAPH_NODES[0].id;
  const second = getNextPatternId(first);
  assert.equal(getPrevPatternId(second), first);
  assert.equal(getPrevPatternId(first), GRAPH_NODES.at(-1).id);
});

test('graph study shows the spot and actual price without a pattern-wide benchmark', () => {
  const panel = renderPatternLesson({ nodeId: 'rv-bluff-catch' });
  assert.match(panel, /River bluff-catching/);
  assert.match(panel, /17 BB to call/);
  assert.match(panel, /<details class="strategy-study"/);
  assert.doesNotMatch(panel, /Illustrative benchmark|Pattern benchmark|Pattern cue/);
});

test('personal decision graph withholds claims below minSample and unlocks statistically significant deltas via Wilson CI', async () => {
  const sampleText = await readFile(new URL('../data/sample-hands/sample-6max-session.txt', import.meta.url), 'utf8');
  const parsed = parseHandHistory(sampleText);
  assert.ok(parsed.hands.length >= 15);

  // Only 3 folds on 3-Way Middle Seat Defense (minSample = 8) -> MUST stay collecting, NOT leak!
  const tinyDrills = Array.from({ length: 3 }, (_, i) => ({
    graphNodeId: 'fl-srp-3way-middle', actionId: 'fold', actionFreq: 5, grade: 'off', evLoss: -0.7, ts: Date.now() - (3 - i) * 1000,
  }));
  const earlyGraph = buildPersonalGraph(tinyDrills, []);
  const earlyMid = earlyGraph.nodeStats['fl-srp-3way-middle'];
  assert.equal(earlyMid.status, 'collecting');
  assert.equal(earlyMid.significant, false);
  assert.equal(earlyMid.heroMix, null, 'Must not display misleading hero tendency bar below minSample');
  assert.equal(earlyMid.remaining, 5);
  assert.equal(earlyGraph.leakCount, 0);
  assert.equal(earlyGraph.closestToUnlock.id, 'fl-srp-3way-middle');

  // Now reach minSample = 8 with 8/8 folds vs 52% GTO (90% Wilson CI > 52%) -> statistically significant leak!
  const fullDrills = [
    ...Array.from({ length: 8 }, (_, i) => ({
      graphNodeId: 'fl-srp-3way-middle', actionId: 'fold', actionFreq: 5, grade: 'off', evLoss: -0.7, ts: Date.now() - (8 - i) * 1000,
    })),
    { street: 'flop', spotType: 'continuation-bet', position: 'CO', opponentPosition: 'BB', toCall: 0, texture: 'dry', actionId: 'bet-small', actionFreq: 75, grade: 'strong', evLoss: 0, ts: Date.now() - 500 },
  ];

  assert.equal(classifyDrillToGraphNode(fullDrills.at(-1)), 'fl-srp-hu-dry');
  assert.ok(classifyHandToGraphEvents(parsed.hands[0]).length >= 1);

  const personal = buildPersonalGraph(fullDrills, parsed.hands);
  assert.ok(personal.analyzedCount >= 2, 'Should have statistically analyzed nodes at >= minSample');
  assert.ok(personal.collectingCount >= 1, 'Low-sample nodes should remain honestly in collecting state');
  assert.equal(personal.nodeStats['fl-srp-3way-middle'].status, 'leak');
  assert.equal(personal.nodeStats['fl-srp-3way-middle'].significant, true);
  assert.ok(personal.nodeStats['fl-srp-3way-middle'].deltaPp > 30, 'Should report confirmed fold delta');
  assert.ok(personal.topLeaks.some((l) => l.id === 'fl-srp-3way-middle'), 'Top leaks should surface statistically confirmed delta');
  assert.ok(personal.recommendedNodeId, 'Should always pick a next recommended pattern');
});
