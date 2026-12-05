import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseHandHistory } from '../src/hand-history.js';
import { buildSpotFromGraphNode } from '../src/knowledge-graph.js';
import { buildCoachProfile, drillNode, mistakeNode } from '../src/coach-profile.js';

const fixture = readFileSync(new URL('../data/sample-hands/sample-6max-session.txt', import.meta.url), 'utf8');
const imports = parseHandHistory(fixture.replaceAll('25190010', '12990010')).hands;
const demo = parseHandHistory(fixture).hands;

const bbDrill = (grade, ts) => ({
  mode: 'preflop', street: 'preflop', spotType: 'blind-defense', position: 'BB', opponentPosition: 'BTN',
  toCall: 1.5, pot: 4, playersInPot: 2, graphNodeId: 'pf-bb-defend', grade, actionFreq: grade === 'strong' ? 60 : 0,
  evLoss: grade === 'strong' ? 0 : -0.6, ts,
});

test('an empty profile says so and still lists every curriculum spot', () => {
  const profile = buildCoachProfile({ imported: demo });
  assert.equal(profile.empty, true);
  assert.equal(profile.sample.imported, 0);
  assert.equal(profile.nodes.length, 24);
  assert.deepEqual(profile.leaks, []);
});

test('weak trainer accuracy and saved mistakes become one ranked leak with samples', () => {
  const drills = [
    ...Array.from({ length: 6 }, (_, i) => bbDrill('off', 1000 + i)),
    ...Array.from({ length: 2 }, (_, i) => bbDrill('strong', 2000 + i)),
  ];
  const spot = buildSpotFromGraphNode('pf-bb-defend');
  const mistakes = [{ key: 'a', spot, loss: 1.2 }, { key: 'b', spot, loss: 0.8 }];
  const profile = buildCoachProfile({ drills, mistakes });
  const leak = profile.leaks[0];
  assert.equal(leak.nodeId, 'pf-bb-defend');
  const trainer = leak.reasons.find((r) => r.source === 'trainer');
  assert.equal(trainer.sample, 8);
  assert.equal(trainer.text, '25% of your 8 trainer decisions here were in the strategy');
  assert.equal(leak.reasons.find((r) => r.source === 'mistakes').text, '2 saved mistakes here, 2 BB lost');
  assert.equal(mistakeNode(mistakes[0]), 'pf-bb-defend');
  assert.equal(drillNode(drills[0]), 'pf-bb-defend');
  const node = profile.nodes.find((n) => n.id === 'pf-bb-defend');
  assert.deepEqual(node.drills, { n: 8, accuracy: 25 });
  assert.equal(node.trend.recent.n, 4);
});

test('imported hands give stat leaks, examples by spot and a dated history', () => {
  const profile = buildCoachProfile({ imported: [...imports, ...demo] });
  assert.equal(profile.sample.imported, imports.length);
  assert.equal(profile.empty, false);
  const examples = [...profile.examples.handsByNode.values()].flat();
  assert.ok(examples.length > 0);
  assert.ok(examples.every(({ hand }) => !String(hand.id).startsWith('25190010')));
  for (const leak of profile.leaks) for (const reason of leak.reasons) assert.ok(reason.sample > 0);
});

test('the lesson log shows what happened in a spot before and after it was taught', () => {
  const drills = [bbDrill('off', 100), bbDrill('off', 200), bbDrill('strong', 400), bbDrill('strong', 500), bbDrill('off', 600)];
  const profile = buildCoachProfile({ drills, log: [{ nodeId: 'pf-bb-defend', ts: 300, takeaway: 'Defend wide.' }] });
  const [entry] = profile.taught;
  assert.equal(entry.title, 'Big blind facing a button open');
  assert.deepEqual(entry.before, { n: 2, accuracy: 0 });
  assert.deepEqual(entry.after, { n: 3, accuracy: 67 });
  assert.equal(profile.nodes.find((n) => n.id === 'pf-bb-defend').lastTaught, 300);
});

test('strong accuracy over enough decisions is a strength, not a leak', () => {
  const drills = Array.from({ length: 8 }, (_, i) => bbDrill('strong', i));
  const profile = buildCoachProfile({ drills });
  assert.ok(profile.strengths.some((s) => s.nodeId === 'pf-bb-defend' && /100% in the strategy over 8/.test(s.text)));
  assert.ok(!profile.leaks.some((l) => l.nodeId === 'pf-bb-defend'));
});
