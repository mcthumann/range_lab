/**
 * @module practice
 * Lookalike drill generator and mixed-practice queue builder.
 *
 * Perturbs an anchor spot by changing one hero/board card, position pair, stack depth, or
 * bet size (`buildPracticeQueue`, `createPracticeMix`, `nextMixedSpot`, `repeatSpot`) so
 * the user can practice what flips a decision boundary vs. what keeps the leading action intact.
 */
import { RANKS, SUITS, legalActions, positionsFor, updateSpot } from './game.js';
import { decisionBenchmark, strategyMatch } from './strategy.js';

const TARGET_PER_GROUP = 4;
const roundBB = (value) => Math.round(value * 100) / 100;
const cardKey = (cards) => [...cards].sort().join('');
const suits = { c: '♣', d: '♦', h: '♥', s: '♠' };
const cardLabel = (card) => `${card[0]}${suits[card[1]]}`;

function shuffled(items, random) {
  const deck = [...items];
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export function repeatSpot(anchor, previous, random = Math.random) {
  return similarSpot(anchor, previous, random).spot;
}

/** The same situation with a nearby hand, and what changed ("Hole card 2♦ → 3♦"): a similar spot. */
export function similarSpot(anchor, previous, random = Math.random) {
  const key = cardKey(previous.heroCards);
  const choices = handCandidates(anchor).filter(({ spot }) => cardKey(spot.heroCards) !== key);
  const pick = choices[Math.floor(random() * choices.length)];
  return { spot: pick.spot, change: pick.change };
}

// Change one visible card at a time, starting with blocker and nearby rank changes.
function nearbyCards(card, occupied) {
  const rank = RANKS.indexOf(card[0]);
  return [
    ...SUITS.map((suit) => card[0] + suit),
    ...[1, -1, 2, -2, 3, -3, 5, -5, 7, -7, 12, -12]
      .filter((offset) => RANKS[rank + offset])
      .map((offset) => RANKS[rank + offset] + card[1]),
  ].filter((candidate) => !occupied.includes(candidate));
}

function handCandidates(anchor) {
  const nearby = anchor.heroCards.flatMap((previous, index) => (
    nearbyCards(previous, [...anchor.heroCards, ...anchor.board]).map((card) => {
      const heroCards = [...anchor.heroCards];
      heroCards[index] = card;
      return { spot: updateSpot(anchor, { heroCards }), change: `Hole card ${cardLabel(previous)} → ${cardLabel(card)}`, handOnly: true };
    })
  ));
  // Also test the same hand shape a few ranks higher or lower.
  const sameShape = [1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7].flatMap((offset) => {
    const ranks = anchor.heroCards.map((card) => RANKS[RANKS.indexOf(card[0]) + offset]);
    if (ranks.some((rank) => !rank)) return [];
    const heroCards = ranks.map((rank, i) => rank + anchor.heroCards[i][1]);
    if (heroCards.some((card) => anchor.board.includes(card))) return [];
    const change = `Hole cards ${anchor.heroCards.map(cardLabel).join(' ')} → ${heroCards.map(cardLabel).join(' ')}`;
    return [{ spot: updateSpot(anchor, { heroCards }), change, handOnly: true }];
  });
  return [...nearby, ...sameShape];
}

function contextCandidates(anchor) {
  const candidates = [];
  if (anchor.board.length) {
    const previous = anchor.board.at(-1);
    for (const card of nearbyCards(previous, [...anchor.board, ...anchor.heroCards]).slice(0, 7)) {
      const board = [...anchor.board.slice(0, -1), card];
      candidates.push({ spot: updateSpot(anchor, { board }), change: `Board card ${cardLabel(previous)} → ${cardLabel(card)}` });
    }
  }
  if (anchor.toCall > 0 && anchor.spotType !== 'rfi') {
    for (const multiplier of [0.75, 1.25, 0.5, 1.5]) {
      const toCall = roundBB(anchor.toCall * multiplier);
      const pot = roundBB(anchor.pot + toCall - anchor.toCall);
      if (toCall < 0.25 || toCall >= anchor.effectiveStack || toCall === anchor.toCall || pot < 0.5) continue;
      const lastWagerSize = roundBB((anchor.lastWagerSize ?? anchor.toCall) + toCall - anchor.toCall);
      const spot = updateSpot(anchor, { pot, toCall });
      const minRaiseIncrement = Math.max(1, roundBB((anchor.minRaiseIncrement ?? anchor.toCall) + toCall - anchor.toCall));
      candidates.push({ spot: { ...spot, lastWagerSize, minRaiseIncrement },
        change: `Call price ${anchor.toCall} → ${toCall} BB` });
    }
  }
  if (anchor.street === 'preflop' && anchor.spotType === 'rfi') {
    const seats = positionsFor(anchor.players);
    const index = seats.indexOf(anchor.heroPosition);
    const betweenBlinds = anchor.heroPosition === 'SB' || (anchor.players === 2 && anchor.heroPosition === 'BTN');
    if (!betweenBlinds) {
      for (const heroPosition of [seats[index - 1], seats[index + 1]]) {
        if (!heroPosition || ['SB', 'BB', anchor.opponentPosition].includes(heroPosition)) continue;
        const activePositions = anchor.activePositions?.map((position) => position === anchor.heroPosition ? heroPosition : position);
        candidates.push({ spot: { ...updateSpot(anchor, { heroPosition }), activePositions }, change: `Seat ${anchor.heroPosition} → ${heroPosition}` });
      }
    }
  }
  return candidates;
}

function actionFamilies(actions) {
  const groups = new Map();
  for (const action of actions) {
    const id = action.id.startsWith('bet-') ? 'bet' : action.id;
    const group = groups.get(id) ?? { id, frequency: 0, ev: -Infinity };
    group.frequency += action.frequency;
    group.ev = Math.max(group.ev, action.ev);
    groups.set(id, group);
  }
  return groups;
}

function favorite(groups) {
  return [...groups.values()].reduce((best, action) => !best || action.frequency > best.frequency ? action : best, null);
}

function favoriteBet(actions) {
  return actions.reduce((best, action) => action.id.startsWith('bet-') && (!best || action.frequency > best.frequency) ? action : best, null);
}

function pivotCandidate(anchor, pivot) {
  if (!pivot || pivot.state.street !== anchor.street) return null;
  const changedCards = anchor.heroCards.filter((card) => !pivot.state.heroCards.includes(card)).length;
  if (changedCards > 1 || pivot.state.stackDepth !== anchor.stackDepth) return null;
  if (pivot.state.betSizes.some((size, i) => size !== anchor.betSizes[i])) return null;
  if (Math.abs(pivot.state.toCall - anchor.toCall) > anchor.toCall * 0.5) return null;
  const handOnly = changedCards === 1;
  return { spot: pivot.state, change: pivot.description, handOnly };
}

function findPools(anchor, candidates, provider) {
  const base = decisionBenchmark(anchor, provider);
  if (provider && !base.exact) return null;
  const families = actionFamilies(base.actions);
  const top = favorite(families);
  if (!top) return null;
  const legal = base.actions.map(({ id }) => id).join('|');
  const seen = new Set([JSON.stringify(strategyMatch(anchor))]);
  const pool = { same: [], contrast: [] };
  const sizingContrasts = [];
  const topSize = favoriteBet(base.actions);
  for (const candidate of candidates) {
    const { spot, handOnly } = candidate;
    const key = JSON.stringify(strategyMatch(spot));
    if (seen.has(key) || legalActions(spot).map(({ id }) => id).join('|') !== legal) continue;
    seen.add(key);
    if (base.exact && !provider(spot)) continue;
    const result = decisionBenchmark(spot, provider);
    if (result.exact !== base.exact || (base.exact && result.source !== base.source)) continue;
    const other = actionFamilies(result.actions);
    const next = favorite(other);
    const oldLine = other.get(top.id);
    if (next.id === top.id && handOnly) {
      if (pool.same.length < TARGET_PER_GROUP) pool.same.push(candidate);
    } else if (next.id !== top.id && (top.frequency - oldLine.frequency >= 20
      || next.ev - oldLine.ev >= Math.max(0.08, spot.pot * 0.01))) {
      if (pool.contrast.length < TARGET_PER_GROUP) pool.contrast.push(candidate);
    }
    if (top.id === 'bet' && next.id === 'bet' && topSize && sizingContrasts.length < TARGET_PER_GROUP) {
      const nextSize = favoriteBet(result.actions);
      const originalSize = result.actions.find((action) => action.id === topSize.id);
      if (originalSize && nextSize.id !== originalSize.id && topSize.frequency - originalSize.frequency >= 30) {
        sizingContrasts.push(candidate);
      }
    }
    if (pool.same.length >= TARGET_PER_GROUP && pool.contrast.length >= TARGET_PER_GROUP) break;
  }
  if (!pool.contrast.length && sizingContrasts.length) {
    pool.contrast = sizingContrasts;
    pool.same = pool.same.filter((candidate) => !pool.contrast.includes(candidate));
  }
  return pool.same.length && pool.contrast.length ? { pool, provider, order: [], remaining: { same: [], contrast: [] } } : null;
}

export function createPracticeMix(anchor, pivot, provider) {
  const hands = handCandidates(anchor);
  const compare = pivotCandidate(anchor, pivot);
  const candidates = [...hands.slice(0, 5), ...contextCandidates(anchor), ...hands.slice(5), ...(compare ? [compare] : [])];
  return (provider && findPools(anchor, candidates, provider)) || findPools(anchor, candidates);
}

export function practiceSpotKey(spot) {
  return [cardKey(spot.heroCards), spot.board.join(''), spot.heroPosition, spot.toCall].join('|');
}

export function nextMixedSpot(mix, previous, random = Math.random, seen = new Set()) {
  if (!mix.order.length) mix.order = shuffled(['same', 'same', 'contrast', 'contrast'], random);
  const kind = mix.order.shift();
  if (!mix.remaining[kind].length) mix.remaining[kind] = shuffled(mix.pool[kind], random);
  const previousKey = practiceSpotKey(previous);
  const fresh = mix.remaining[kind].findIndex(({ spot }) => !seen.has(practiceSpotKey(spot)) && practiceSpotKey(spot) !== previousKey);
  const index = fresh >= 0 ? fresh : mix.remaining[kind].findIndex(({ spot }) => practiceSpotKey(spot) !== previousKey);
  const [round] = mix.remaining[kind].splice(Math.max(0, index), 1);
  const spot = kind === 'contrast' && !round.handOnly ? { ...round.spot, graphNodeId: undefined } : { ...round.spot };
  return { kind, spot, change: round.change };
}
