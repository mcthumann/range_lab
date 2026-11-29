/**
 * @module profile-practice
 * Personal leak-targeted drill selector for the 50/50 Practice Mode split.
 *
 * Maps imported hand-history spots (`PROFILE_DRILLS`: Button opens, BB vs. BTN defense,
 * HU flop c-bets, HU river bluff-catches) to curriculum nodes and prioritizes categories
 * with the lowest user accuracy (`nextProfileDrill`).
 */
import { updateSpot } from './game.js';
import { buildSpotFromGraphNode } from './knowledge-graph.js';

export const PROFILE_DRILLS = {
  'btn-open': { title: 'Button opens', nodeId: 'pf-rfi' },
  'bb-v-btn': { title: 'Big blind vs. button open', nodeId: 'pf-bb-defend' },
  'flop-cbet': { title: 'Heads-up flop c-bets', nodeId: 'fl-srp-hu-dry' },
  'river-bet': { title: 'Facing a river bet heads-up', nodeId: 'rv-bluff-catch' },
};

export function isSampleHand(hand) {
  // Older builds stored the bundled PokerStars session with regular imports.
  return hand.source === 'sample' || (hand.site === 'PokerStars' && hand.heroName === 'Hero'
    && /^25190010(?:0[1-9]|1[0-9]|2[0-4])$/.test(String(hand.id)));
}

export function profileDrillSpot(id) {
  const drill = PROFILE_DRILLS[id];
  if (!drill) return null;
  const spot = buildSpotFromGraphNode(drill.nodeId, 100);
  if (id !== 'btn-open') return spot;
  // Use a boundary hand for the button rather than the cutoff example's clear open.
  return {
    ...updateSpot(spot, { heroPosition: 'BTN', heroCards: ['Kc', '6d'] }),
    activePositions: ['BTN', 'BB'],
    title: 'Button first in',
  };
}

export function nextProfileDrill(hands, drillHistory) {
  const imports = hands.filter((hand) => hand.source !== 'training' && !isSampleHand(hand));
  if (!imports.length) return null;
  const candidates = Object.entries(PROFILE_DRILLS).map(([id, drill]) => {
    const examples = imports.filter((hand) => hand.practiceSpots?.includes(id)
      || (!hand.practiceSpots && id === 'btn-open' && hand.heroPosition === 'BTN' && hand.rfiOpp));
    const attempts = drillHistory.filter((attempt) => attempt.profileDrill === id);
    const loss = attempts.length >= 2
      ? attempts.slice(-4).reduce((total, attempt) => total + Math.max(0, -attempt.evLoss || 0), 0)
      : 0;
    return { id, ...drill, count: examples.length, examples: examples.slice(-2).reverse(), loss, attempts: attempts.length };
  });
  return candidates.filter(({ count }) => count > 0)
    .sort((a, b) => Number(b.loss >= 0.5) - Number(a.loss >= 0.5) || b.count - a.count || b.loss - a.loss)[0] ?? null;
}
