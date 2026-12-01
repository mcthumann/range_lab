// Game/Spot Schema checks. Owned by the docs/tests/QA workstream.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  SPOTS, getSpots, createSpot, defaultSpot, validateSpot, registerSpot, updateSpot,
  legalActions, getBoardTexture, applyAction, advanceStreet,
} from '../src/game.js';

test('every built-in spot passes validation', () => {
  assert.ok(SPOTS.length > 0);
  for (const spot of SPOTS) assert.doesNotThrow(() => validateSpot(spot), spot.id);
});

test('spot ids are unique and every mode has spots and a default', () => {
  assert.equal(new Set(SPOTS.map((s) => s.id)).size, SPOTS.length);
  for (const mode of ['preflop', 'postflop', 'hand']) {
    assert.ok(getSpots(mode).length > 0, mode);
    assert.equal(defaultSpot(mode).mode, mode);
  }
});

test('createSpot rejects unknown ids', () => {
  assert.throws(() => createSpot('does-not-exist'), RangeError);
});

test('validateSpot rejects broken spots', () => {
  const base = { ...SPOTS.find((s) => s.street === 'flop') };
  assert.throws(() => validateSpot({ ...base, id: 'Bad Id' }));
  assert.throws(() => validateSpot({ ...base, heroCards: ['As', 'As'] }));
  assert.throws(() => validateSpot({ ...base, board: [base.heroCards[0], ...base.board.slice(1)] }));
  assert.throws(() => validateSpot({ ...base, board: base.board.slice(0, 2) }));
  assert.throws(() => validateSpot({ ...base, heroPosition: 'BB', opponentPosition: 'BB' }));
  assert.throws(() => validateSpot({ ...base, betSizes: [75, 33] }));
  assert.throws(() => validateSpot({ ...base, heroRange: { ZZ: 1 } }));
});

test('board texture classification', () => {
  assert.equal(getBoardTexture([]), '');
  assert.equal(getBoardTexture(['Qd', '7s', '2c']), 'dry');
  assert.equal(getBoardTexture(['Jd', 'Td', '9c']), 'wet');
  assert.equal(getBoardTexture(['8s', '8d', '3c']), 'paired');
  assert.equal(getBoardTexture(['Js', '8s', '3s']), 'monotone');
});

test('legal actions: unopened pot offers check and bets, facing a bet offers fold/call/raise', () => {
  const cbet = createSpot('flop-dry-cbet');
  const ids = legalActions(cbet).map((a) => a.id);
  assert.ok(ids.includes('check') && !ids.includes('fold') && !ids.includes('call'));
  assert.ok(ids.includes('bet-small') && ids.includes('bet-large') && ids.includes('all-in'));

  const facing = SPOTS.find((s) => s.toCall > 0 && s.street !== 'preflop');
  const facingIds = legalActions(createSpot(facing.id)).map((a) => a.id);
  assert.ok(facingIds.includes('fold') && facingIds.includes('call') && !facingIds.includes('check'));
});

test('no action ever commits more than the effective stack', () => {
  for (const spot of getSpots()) {
    for (const action of legalActions(spot)) {
      assert.ok(action.size <= spot.effectiveStack + 1e-9, `${spot.id} ${action.id} ${action.size}`);
      assert.ok(action.size >= 0);
    }
  }
});

test('updateSpot recomputes SPR and texture and keeps cards distinct', () => {
  const spot = createSpot('flop-dry-cbet');
  const deeper = updateSpot(spot, { effectiveStack: 40 });
  assert.equal(deeper.effectiveStack, 40);
  assert.equal(deeper.spr, Number((40 / deeper.pot).toFixed(2)));

  const wet = updateSpot(spot, { texture: 'monotone' });
  assert.equal(wet.texture, 'monotone');
  const clash = updateSpot(spot, { heroCards: [spot.board[0], 'Ac'] });
  const all = [...clash.heroCards, ...clash.board];
  assert.equal(new Set(all).size, all.length);
});

test('cash first-in training removes non-blind limps and preserves blind completes and overlimps', () => {
  const base = createSpot('preflop-co-open');
  const canCall = (spot) => legalActions(spot).some((action) => action.id === 'call');
  assert.equal(canCall(base), false);
  assert.equal(canCall({ ...base, heroPosition: 'SB', toCall: 0.5 }), true);
  assert.equal(canCall({ ...base, players: 2, heroPosition: 'BTN', toCall: 0.5 }), true);
  assert.equal(canCall({ ...base, spotType: 'iso-raise' }), true);
});

test('editing one range preset drops only that side’s inherited line weights and labels', () => {
  const base = { ...createSpot('flop-dry-cbet'), heroRangeWeights: { AA: 0.4 }, opponentRangeWeights: { KK: 0.5 },
    opponentRangeLabel: 'Modeled line', opponentRangeConditioned: true, streetStartOpponentRangeWeights: { KK: 1 } };
  const next = updateSpot(base, { opponentRange: 'tight' });
  assert.equal(next.opponentRangeWeights, undefined);
  assert.equal(next.opponentRangeLabel, undefined);
  assert.equal(next.opponentRangeConditioned, undefined);
  assert.equal(next.streetStartOpponentRangeWeights, undefined);
  assert.deepEqual(next.heroRangeWeights, base.heroRangeWeights);
});

test('a full hand can be played to completion without illegal states', () => {
  for (const spot of getSpots('hand')) {
    let state = spot;
    for (let step = 0; step < 30 && !state.complete; step += 1) {
      const actions = legalActions(state);
      if (!actions.length) break;
      const passive = actions.find((a) => a.id === 'check' || a.id === 'call') ?? actions[0];
      state = applyAction(state, passive.id);
      if (state.roundComplete && !state.complete) state = advanceStreet(state);
      const cards = [...state.heroCards, ...state.board];
      assert.equal(new Set(cards).size, cards.length, `${spot.id} duplicate cards`);
      assert.ok(state.pot > 0 && state.effectiveStack >= 0, `${spot.id} chips`);
    }
    assert.ok(state.complete, `${spot.id} never finished`);
  }
});

test('the JSON spot template, if present, validates and registers', async (t) => {
  let template;
  try { template = JSON.parse(await readFile(new URL('../data/spot-template.json', import.meta.url), 'utf8')); }
  catch { t.skip('data/spot-template.json not written yet'); return; }
  const spot = template.spot ?? template;
  const copy = { ...spot, id: `${spot.id}-test-copy` };
  assert.doesNotThrow(() => validateSpot(copy));
  assert.equal(registerSpot(copy).id, copy.id);
  assert.throws(() => registerSpot(copy), RangeError, 'duplicate ids are refused');
});
