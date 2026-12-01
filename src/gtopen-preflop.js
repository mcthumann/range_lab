// GTOpen preflop reference (Apache-2.0, https://github.com/MatthewPDingle/GTOpen).
// Precomputed packs of heads-up raising lines from 6-max preflop solves, built by
// tools/gtopen/ and served from data/solver-packs/. There is one pack per stack depth, and at
// 100 BB a second pack from a solve where the small blind may complete answers the small
// blind's unopened pots, since RangeLab lets the small blind limp. Each node lists the actor's actions and,
// for every one of the 169 hand classes, the solved frequency and EV (bb) of each action.
// GTOpen solves the preflop tree with CFR; pots that reach the flop are valued by its
// equity-realization model, so a match is a strong reference but not a full solve.
import { legalActions, preflopCommitted } from './game.js';
import { canonicalHand } from './preflop-gto.js';

export const GTOPEN_PACK_URL = './data/solver-packs/gtopen-preflop-6max-100bb.json';
/** Packs by starting stack, in lookup order: a stack's small-blind pack comes first. */
export const GTOPEN_PACKS = [
  { stack: 40, url: './data/solver-packs/gtopen-preflop-6max-40bb.json' },
  { stack: 100, url: GTOPEN_PACK_URL },
  { stack: 200, url: './data/solver-packs/gtopen-preflop-6max-200bb.json' },
];

const close = (a, b, tolerance = 0.011) => Math.abs(a - b) <= tolerance;

function validatePack(pack) {
  if (!pack || !Array.isArray(pack.nodes) || !pack.game) throw new TypeError('A GTOpen pack needs a game and nodes.');
  for (const node of pack.nodes) {
    if (!node.actor || !Array.isArray(node.actions) || !node.hands) throw new TypeError('Each GTOpen node needs an actor, actions and hands.');
  }
}

/** The pack's action for one of the engine's legal actions, or undefined. */
function solverAction(action, nodeActions, invested) {
  if (action.id === 'all-in') return nodeActions.findIndex(({ kind }) => kind === 'jam');
  if (action.id === 'raise') return nodeActions.findIndex(({ kind, to }) => kind === 'raise' && close(to - invested, action.size));
  return nodeActions.findIndex(({ kind }) => kind === action.id);
}

/** Frequencies in tenths of a percent that total exactly 100. */
function roundedFrequencies(values) {
  const total = values.reduce((sum, value) => sum + value, 0);
  if (!(total > 0)) return null;
  const scaled = values.map((value) => (value / total) * 1000);
  const tenths = scaled.map(Math.floor);
  let left = 1000 - tenths.reduce((sum, value) => sum + value, 0);
  const order = scaled.map((value, index) => [value - Math.floor(value), index]).sort((a, b) => b[0] - a[0]);
  for (const [, index] of order) {
    if (left <= 0) break;
    tenths[index] += 1;
    left -= 1;
  }
  return tenths.map((value) => value / 10);
}

/**
 * A solver provider for RangeLab's router: `(state) => record | null`. It answers preflop
 * decisions at the pack's table size, stack and rake when only the hero and the last raiser
 * have put chips in voluntarily, and the legal actions match the solved node one for one.
 */
export function createGtopenPreflopProvider(packs) {
  const providers = (Array.isArray(packs) ? packs : [packs]).map(packProvider);
  return (state) => {
    for (const provider of providers) {
      const record = provider(state);
      if (record) return record;
    }
    return null;
  };
}

function packProvider(pack) {
  validatePack(pack);
  const { game } = pack;
  const byActor = new Map();
  for (const node of pack.nodes) {
    if (!byActor.has(node.actor)) byActor.set(node.actor, []);
    byActor.get(node.actor).push(node);
  }
  return (state) => {
    if (!state || state.street !== 'preflop' || state.complete || !state.heroCards?.length) return null;
    if ((state.players ?? 6) !== game.players || !close(state.stackDepth ?? 100, game.stack)) return null;
    if ((state.rakeRate ?? 0) !== game.rakeRate) return null;
    if ((state.playersInPot ?? state.activePositions?.length ?? 2) > 2) return null;
    const invested = preflopCommitted(state);
    const toCall = state.toCall ?? 0;
    const node = (byActor.get(state.heroPosition) ?? []).find((candidate) => {
      const last = candidate.raisers.at(-1);
      if (last && last.position !== state.opponentPosition) return false;
      return close(candidate.pot, state.pot) && close(candidate.toCall, toCall) && close(candidate.invested, invested);
    });
    if (!node) return null;
    const hand = node.hands[canonicalHand(state.heroCards)];
    if (!hand) return null;

    const legal = legalActions(state);
    if (legal.length !== node.actions.length) return null;
    const picks = legal.map((action) => solverAction(action, node.actions, node.invested));
    if (picks.some((index) => index < 0) || new Set(picks).size !== picks.length) return null;
    const frequencies = roundedFrequencies(picks.map((index) => hand.f[index]));
    if (!frequencies) return null;

    return {
      actions: legal.map((action, i) => ({
        id: action.id,
        size: action.size,
        frequency: frequencies[i],
        ev: hand.ev[picks[i]],
      })),
      source: `GTOpen preflop solve · ${game.players}-max ${game.stack} BB${game.limp === 'SB' ? ', small blind may complete' : ''}`,
      solverOrigin: 'verified',
      solverMeta: {
        algorithm: 'GTOpen preflop CFR',
        engine: pack.engine,
        revision: pack.revision,
        iterations: pack.iterations,
        bestResponseGapBB: pack.bestResponseGapBB,
        modeledContinuation: true,
        street: 'preflop',
      },
    };
  };
}
