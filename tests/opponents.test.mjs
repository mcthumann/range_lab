import test from 'node:test';
import assert from 'node:assert/strict';
import { newHand, advance, applyHeroAction, heroToAct } from '../src/simulation.js';

// Balanced opponents should play like a real table, not like nits: at 6-max about a fifth of the
// hands voluntarily, most of them raised, with a meaningful 3-bet frequency.
function preflopStats(players, hands = 300, profile = 'gto') {
  let seats = 0; let vpip = 0; let pfr = 0;
  for (let seed = 1; seed <= hands; seed += 1) {
    const profiles = {};
    const hand = newHand({ players, seed, profiles: new Proxy(profiles, { get: () => profile }) });
    advance(hand);
    let guard = 0;
    while (!hand.complete && hand.street === 'preflop' && guard++ < 10) {
      if (heroToAct(hand)) applyHeroAction(hand, { id: 'fold' });
      advance(hand);
    }
    for (const seat of hand.seats.filter((s) => !s.isHero)) {
      seats += 1;
      const acts = hand.log.filter((e) => e.street === 'preflop' && e.position === seat.position && e.type !== 'blind');
      if (acts.some((e) => e.type === 'call' || e.type === 'raise')) vpip += 1;
      if (acts.some((e) => e.type === 'raise')) pfr += 1;
    }
  }
  return { vpip: vpip / seats, pfr: pfr / seats };
}

test('balanced 6-max opponents play a realistic share of hands', () => {
  const { vpip, pfr } = preflopStats(6);
  assert.ok(vpip > 0.13 && vpip < 0.32, `VPIP ${vpip}`);
  assert.ok(pfr > 0.09 && pfr <= vpip, `PFR ${pfr}`);
});

test('a nit plays far fewer hands than a loose-aggressive player', () => {
  const nit = preflopStats(6, 200, 'nit');
  const lag = preflopStats(6, 200, 'lag');
  assert.ok(lag.vpip > nit.vpip * 1.6, `nit ${nit.vpip} lag ${lag.vpip}`);
});
