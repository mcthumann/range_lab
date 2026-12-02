// Probability & Bidirectional Force Engine checks. Owned by the docs/tests/QA workstream.
import test from 'node:test';
import assert from 'node:assert/strict';
import { getSpots, createSpot, legalActions, updateSpot } from '../src/game.js';
import { calculateStrategy, createDatasetProvider, createCoachingProvider, leadingAction, strategyMatch } from '../src/strategy.js';
import { coachingPanel, distributionPanel, percentage, safe, signedEv } from '../src/ui.js';
import { verdictCard } from '../src/verdict.js';

const REQUIRED_FACTORS = ['Position', 'Stack', 'Hero hand', 'Range', 'Board texture', 'Equity realization', 'Blockers', 'Pot odds'];
const freq = (result, id) => result.actions.find((a) => a.id === id)?.frequency ?? 0;

test('coaching shows the recommendation and its factors while the graphics report all action frequencies', () => {
  const result = calculateStrategy(createSpot('turn-draw-probe'));
  const action = result.actions.find(({ id }) => id === 'call');
  const best = leadingAction(result.actions);
  const coach = coachingPanel(result, 'idle');
  // No generic For/Against: the deciding factor when one decided it, else the action's own reason.
  const decided = /class="decider"/.test(coach);
  assert.ok(decided || coach.includes(safe(best.pro)));
  assert.doesNotMatch(coach, /<b>For<\/b>|<b>Against<\/b>/);
  // Only factors a tested comparison shows moved the play toward the leading action, at most three.
  const drivers = result.factors.filter((f) => f.label !== 'Hero hand' && f.lean?.reference && f.lean.strength >= 2 && f.lean.actionId === best.id);
  assert.equal(coach.match(/<li><b>/g)?.length ?? 0, Math.min(3, drivers.length));
  assert.doesNotMatch(coach, /factor-row|Decision factors|No effect/);
  if (!decided) assert.match(coach, /decision-takeaway/);
  assert.equal(coach.match(/class="action-reasons"/g)?.length, 1);
  assert.doesNotMatch(coach, /Other actions|leads at \d|EV gap|is played \d/);
  assert.match(action.pro, /evaluated call earns more than surrendering the pot/);
  assert.match(distributionPanel(result, null, ''), /action-row tone-sky[^>]+data-distribution-action="call"/);
  assert.doesNotMatch(distributionPanel(result, null, ''), /data-inspect|Why Call/);
  const recap = verdictCard({ tone: 'mixed', action, best, result });
  assert.match(recap, /v-seg tone-sky is-mine/);
  assert.equal(recap.match(/role="table"/g)?.length, 1);
  assert.match(recap, /action-row tone-sky action-chosen[^>]*>[\s\S]*?<small class="action-you">You<\/small>/);
  assert.ok(recap.includes(`<span>${percentage(action.frequency)}</span>`));
  assert.ok(recap.includes(`>${signedEv(action.ev)}</span>`));
  assert.doesNotMatch(recap, /action-frequency-track|distribution-meter/);
});

test('live decision coaching classifies a paired board when the spot has no texture field', () => {
  const spot = createSpot('flop-paired-cbet');
  const { texture, ...liveSpot } = spot;
  assert.equal(texture, 'paired');
  const result = calculateStrategy(liveSpot);
  assert.equal(result.factors.find(({ label }) => label === 'Board texture').value, 'Paired');
  assert.deepEqual(result.actions, calculateStrategy(spot).actions);
});

test('the review comparison reproduces the tested change in leading action', () => {
  const spot = createSpot('preflop-bb-defense');
  const before = calculateStrategy(spot);
  assert.ok(before.pivotChange);
  const after = calculateStrategy(before.pivotChange.state);
  const lead = (result) => result.actions.reduce((a, b) => b.frequency > a.frequency ? b : a).id;
  assert.notEqual(lead(before), lead(after));
  assert.equal(before.pivotChange.state.street, spot.street);
  assert.deepEqual(before.pivotChange.state.heroCards, spot.heroCards);
  assert.deepEqual(before.pivotChange.state.board, spot.board);
});

test('colored factor bars reproduce changes in the displayed strategy', () => {
  const result = calculateStrategy(createSpot('turn-draw-probe'));
  const tested = result.factors.filter(({ lean }) => lean.strength);
  assert.ok(tested.length > 1);
  for (const { lean } of tested) {
    const alternate = calculateStrategy(lean.comparisonState);
    assert.equal(lean.delta, Number((freq(result, lean.actionId) - freq(alternate, lean.actionId)).toFixed(2)));
  }
  assert.equal(result.factors.find(({ label }) => label === 'Blockers').lean.reference, undefined);
});

test('every spot yields a valid distribution over exactly the legal actions', () => {
  for (const spot of getSpots()) {
    const result = calculateStrategy(spot);
    const legal = legalActions(spot).map((a) => a.id);
    assert.deepEqual(result.actions.map((a) => a.id), legal, spot.id);
    const total = result.actions.reduce((sum, a) => sum + a.frequency, 0);
    assert.ok(Math.abs(total - 100) < 0.25, `${spot.id} sums to ${total}`);
    for (const a of result.actions) {
      assert.ok(a.frequency >= 0 && a.frequency <= 100, `${spot.id} ${a.id} freq`);
      assert.ok(Number.isFinite(a.ev), `${spot.id} ${a.id} ev`);
    }
    assert.equal(result.exact, false);
    assert.ok(/estimate/i.test(result.source), 'heuristic output must be labelled as an estimate');
  }
});

test('explanations are bidirectional and cover every required factor', () => {
  for (const spot of getSpots()) {
    const result = calculateStrategy(spot);
    for (const a of result.actions) {
      assert.ok(typeof a.pro === 'string' && a.pro.length > 10, `${spot.id} ${a.id} pro`);
      assert.ok(typeof a.con === 'string' && a.con.length > 10, `${spot.id} ${a.id} con`);
    }
    const labels = result.factors.map((f) => f.label).join(' | ');
    for (const needed of REQUIRED_FACTORS) assert.ok(labels.includes(needed), `${spot.id} missing factor ${needed}: ${labels}`);
    assert.ok(result.summary.length > 0 && result.pivot.length > 0, `${spot.id} summary/pivot`);
  }
});

test('the engine is deterministic for the same input', () => {
  for (const spot of getSpots()) {
    assert.deepEqual(calculateStrategy(spot).actions, calculateStrategy(spot).actions, spot.id);
  }
});

test('directional sanity: a premium hand opens more than trash', () => {
  const open = createSpot('preflop-co-open');
  const aces = calculateStrategy(updateSpot(open, { heroCards: ['Ah', 'Ad'] }));
  const trash = calculateStrategy(updateSpot(open, { heroCards: ['7c', '2d'] }));
  assert.ok(freq(trash, 'fold') > freq(aces, 'fold'), `fold AA=${freq(aces, 'fold')} 72o=${freq(trash, 'fold')}`);
  assert.ok(freq(trash, 'fold') > 50, '72o should mostly fold first in');
  const lean = (result, label) => result.factors.find((factor) => factor.label === label).lean;
  assert.equal(lean(aces, 'Hero hand').actionId, 'raise');
  assert.equal(lean(trash, 'Hero hand').actionId, 'fold');
  assert.ok(lean(aces, 'Hero hand').strength > 0);
  assert.equal(lean(aces, 'Board texture').applies, false);
  assert.equal(lean(aces, 'Pot odds & MDF').applies, false);
});

test('directional sanity: the button opens a marginal hand more often than UTG', () => {
  const open = createSpot('preflop-co-open');
  const hand = ['Kc', '9d'];
  const utg = calculateStrategy(updateSpot(open, { heroPosition: 'UTG', heroCards: hand }));
  const btn = calculateStrategy(updateSpot(open, { heroPosition: 'BTN', heroCards: hand }));
  assert.ok(freq(btn, 'fold') < freq(utg, 'fold'), `K9o fold UTG=${freq(utg, 'fold')} BTN=${freq(btn, 'fold')}`);
});

test('changing information moves the distribution (the core visual mechanic)', () => {
  const spot = createSpot('flop-dry-cbet');
  const before = calculateStrategy(spot).actions.map((a) => a.frequency);
  for (const patch of [{ texture: 'wet' }, { effectiveStack: 20 }, { heroCards: ['5c', '4c'] }]) {
    const after = calculateStrategy(updateSpot(spot, patch)).actions.map((a) => a.frequency);
    assert.notDeepEqual(after, before, `patch ${JSON.stringify(patch)} did not move the distribution`);
  }
});

function datasetFor(spotId, name = 'Unit test solver') {
  const spot = createSpot(spotId);
  const legal = legalActions(spot);
  const share = Math.floor(100 / legal.length);
  const actions = legal.map((a, i) => ({ id: a.id, size: a.size, frequency: i === 0 ? 100 - share * (legal.length - 1) : share, ev: i * 0.1 }));
  return { spot, dataset: { name, spots: [{ match: strategyMatch(spot), actions, summary: 'From solver.', pivot: 'Solver pivot.' }] } };
}

test('an imported solver record overrides the heuristic exactly', () => {
  const { spot, dataset } = datasetFor('flop-wet-cbet');
  const provider = createDatasetProvider(dataset);
  const result = calculateStrategy(spot, provider);
  assert.equal(result.exact, true);
  assert.equal(result.source, 'Unit test solver');
  assert.deepEqual(result.actions.map((a) => a.frequency), dataset.spots[0].actions.map((a) => a.frequency));
  assert.equal(result.summary, 'From solver.');
  assert.ok(result.factors.every(({ lean }) => !lean.reference));
  assert.equal(result.pivotChange, null);
  // Other spots fall back to the heuristic.
  assert.equal(calculateStrategy(createSpot('flop-dry-cbet'), provider).exact, false);
});

test('a solver record whose sizes do not match the legal actions is ignored', () => {
  const { spot, dataset } = datasetFor('flop-wet-cbet');
  dataset.spots[0].actions[1].size += 1;
  assert.equal(calculateStrategy(spot, createDatasetProvider(dataset)).exact, false);
});

test('malformed solver datasets are refused', () => {
  assert.throws(() => createDatasetProvider({}), TypeError);
  const { dataset } = datasetFor('flop-wet-cbet');
  dataset.spots[0].actions[0].frequency += 5;
  assert.throws(() => createDatasetProvider(dataset), TypeError, 'frequencies must total 100');
  const { dataset: twice } = datasetFor('flop-wet-cbet');
  twice.spots.push(twice.spots[0]);
  assert.throws(() => createDatasetProvider(twice), TypeError, 'duplicate nodes');
});

test('the LLM coaching adapter posts the spot and validates the reply', async () => {
  const spot = createSpot('flop-dry-cbet');
  const strategy = calculateStrategy(spot);
  let sent;
  const ok = createCoachingProvider('https://coach.example/api', async (url, init) => {
    sent = { url, body: JSON.parse(init.body) };
    return { ok: true, json: async () => ({ summary: 'S', pivot: 'P', actions: [{ id: 'check', pro: 'a', con: 'b' }, { id: 1 }] }) };
  });
  const reply = await ok(spot, strategy);
  assert.equal(sent.url, 'https://coach.example/api');
  assert.deepEqual(sent.body.spot, strategyMatch(spot));
  assert.equal(reply.actions.length, 1, 'invalid action notes are dropped');

  const bad = createCoachingProvider('x', async () => ({ ok: true, json: async () => ({ summary: 1 }) }));
  await assert.rejects(bad(spot, strategy), TypeError);
  const down = createCoachingProvider('x', async () => ({ ok: false, status: 503 }));
  await assert.rejects(down(spot, strategy), /503/);
  assert.throws(() => createCoachingProvider(''), TypeError);
});

test('calculateExploitStrategy adjusts frequencies and EV directionally against Station, Nit, and Maniac', () => {
  // 1. River bluff-catch with middle pair facing a bet: Maniac bluffs far more than a Nit
  const riverCatch = updateSpot(createSpot('river-bluff-catch'), { heroCards: ['8h', '7d'] });
  const vsNit = calculateStrategy({ ...riverCatch, opponentProfile: 'nit' }, undefined, { exploit: true });
  const vsManiac = calculateStrategy({ ...riverCatch, opponentProfile: 'maniac' }, undefined, { exploit: true });
  assert.equal(vsNit.exploitActive, true);
  assert.equal(vsManiac.exploitActive, true);
  assert.ok(freq(vsManiac, 'call') > freq(vsNit, 'call'), `Call vs Maniac (${freq(vsManiac, 'call')}%) should exceed Call vs Nit (${freq(vsNit, 'call')}%)`);
  assert.ok(freq(vsNit, 'fold') > freq(vsManiac, 'fold'), `Fold vs Nit (${freq(vsNit, 'fold')}%) should exceed Fold vs Maniac (${freq(vsManiac, 'fold')}%)`);

  // 2. Weak air hand on dry flop: Calling Station never folds pairs, while Nit over-folds to c-bets
  const dryFlopAir = updateSpot(createSpot('flop-dry-cbet'), { heroCards: ['6c', '5d'] });
  const airVsStation = calculateStrategy({ ...dryFlopAir, opponentProfile: 'station' }, undefined, { exploit: true });
  const airVsNit = calculateStrategy({ ...dryFlopAir, opponentProfile: 'nit' }, undefined, { exploit: true });
  assert.ok(freq(airVsStation, 'check') > freq(airVsNit, 'check'), `Air checks more vs Calling Station (${freq(airVsStation, 'check')}%) than vs Nit (${freq(airVsNit, 'check')}%)`);
});
