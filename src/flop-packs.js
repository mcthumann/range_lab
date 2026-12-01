// Precomputed flop solves (b-inary/postflop-solver, AGPL-3.0-or-later, solved offline by
// tools/flop-packs/). Flops are too large to solve live in a browser, so the flop boards that
// RangeLab drills are solved ahead of time with the same ranges the live turn and river solver
// uses. Each record holds every combo's strategy and EV at the first decision of the flop
// (out of position) and after a check (in position).
import { isInPosition, legalActions } from './game.js';
import { rangeString } from './real-solver.js';

export const FLOP_PACK_URL = './data/solver-packs/flop-srp-6max-100bb.json';

const SUITS = ['c', 'd', 'h', 's'];
const PERMUTATIONS = (() => {
  const out = [];
  const walk = (prefix, rest) => {
    if (!rest.length) { out.push(prefix); return; }
    rest.forEach((suit, i) => walk([...prefix, suit], [...rest.slice(0, i), ...rest.slice(i + 1)]));
  };
  walk([], SUITS);
  return out.map((to) => Object.fromEntries(SUITS.map((from, i) => [from, to[i]])));
})();
const close = (a, b) => Math.abs(a - b) <= 0.011;
const sameSet = (a, b) => a.length === b.length && a.every((card) => b.includes(card));
const comboKey = (cards) => [...cards].sort().join('');

/** A suit relabelling that turns this board into the pack's board, or null. */
function suitMap(board, packBoard) {
  return PERMUTATIONS.find((map) => sameSet(board.map((card) => card[0] + map[card[1]]), packBoard)) ?? null;
}

function legalPick(action, actions) {
  if (action.id === 'all-in') return actions.findIndex(({ id }) => id === 'all-in');
  if (action.id === 'check') return actions.findIndex(({ id }) => id === 'check');
  return actions.findIndex(({ id, size }) => id === 'bet' && close(size, action.size));
}

function rounded(values) {
  const total = values.reduce((sum, value) => sum + value, 0);
  if (!(total > 0)) return null;
  const tenths = values.map((value) => Math.round((value / total) * 1000));
  const drift = 1000 - tenths.reduce((sum, value) => sum + value, 0);
  tenths[tenths.indexOf(Math.max(...tenths))] += drift;
  return tenths.map((value) => value / 10);
}

/** A solver provider for the router: `(state) => record | null`. */
export function createFlopPackProvider(pack) {
  if (!Array.isArray(pack?.spots)) throw new TypeError('A flop pack needs spots.');
  return (state) => {
    if (!state || state.street !== 'flop' || state.complete || state.board?.length !== 3 || state.heroCards?.length !== 2) return null;
    if ((state.rakeRate ?? 0) !== 0 || (state.players ?? 6) !== pack.game.players) return null;
    if (state.streetStartedMultiway || (state.playersInPot ?? 2) > 2 || (state.activePositions?.length ?? 2) > 2) return null;
    if ((state.toCall ?? 0) !== 0 || (state.heroCommitted ?? 0) !== 0) return null;
    const heroIP = isInPosition(state);
    const oop = heroIP ? state.opponentPosition : state.heroPosition;
    const ip = heroIP ? state.heroPosition : state.opponentPosition;
    for (const spot of pack.spots) {
      if (spot.oop !== oop || spot.ip !== ip || !close(spot.pot, state.pot) || !close(spot.effectiveStack, state.effectiveStack)) continue;
      if (spot.betSizes.join() !== (state.betSizes ?? []).join()) continue;
      const map = suitMap(state.board, spot.board);
      if (!map) continue;
      const heroRange = rangeString(state.heroRange, state.heroPosition, state.heroRangeWeights, state.players);
      const villainRange = rangeString(state.opponentRange ?? 'balanced', state.opponentPosition,
        state.streetStartOpponentRangeWeights ?? state.opponentRangeWeights, state.players);
      if ((heroIP ? [villainRange, heroRange] : [heroRange, villainRange]).join('|') !== spot.ranges.join('|')) continue;
      const node = spot.nodes.find((candidate) => candidate.actor === state.heroPosition);
      const hand = node?.hands[comboKey(state.heroCards.map((card) => card[0] + map[card[1]]))];
      if (!hand) return null;
      const legal = legalActions(state);
      if (legal.length !== node.actions.length) return null;
      const picks = legal.map((action) => legalPick(action, node.actions));
      if (picks.some((index) => index < 0) || new Set(picks).size !== picks.length) return null;
      const frequencies = rounded(picks.map((index) => hand.f[index]));
      if (!frequencies) return null;
      return {
        actions: legal.map((action, i) => ({ id: action.id, size: action.size, frequency: frequencies[i], ev: hand.ev[picks[i]] })),
        source: `Flop solve · ${pack.engine.split(' ')[0]}`,
        solverOrigin: 'verified',
        solverMeta: {
          algorithm: 'DCFR flop solve, precomputed',
          engine: pack.engine,
          exploitabilityPct: spot.exploitabilityPct,
          street: 'flop',
          tree: pack.game.tree,
        },
      };
    }
    return null;
  };
}
