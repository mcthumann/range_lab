// After-hand recap: the opponent's range for the line they actually took, and how the hero's
// last decision stood up against it.
//
// Estimate the simulated player's range by weighting each live combo by the likelihood of its
// observed actions under villainDecision(), starting from a uniform deal prior. Charted actions
// have exact training-model likelihoods. Other actions use deterministic, stratified samples.
import { DECK, RANGE_HANDS } from './game.js';
import { chartedVillainActions, createRng, decisionKind, decisionRaiseAmount, evaluateHand, handName, postflopStrength, villainDecision } from './simulation.js';
import { canonicalHand } from './preflop-gto.js';

const SAMPLES = 24;
const RUNOUTS = 10;
const round1 = (n) => Math.round(n * 10) / 10;

function combos(dead) {
  const live = DECK.filter((c) => !dead.has(c));
  const out = [];
  for (let i = 0; i < live.length; i += 1) for (let j = i + 1; j < live.length; j += 1) out.push([live[i], live[j]]);
  return out;
}

function replaySamples(count, seed) {
  const rng = createRng(seed);
  const samples = Array.from({ length: count }, () => []);
  // Each random input gets a stratified sample, shared across all combos at this decision.
  for (let draw = 0; draw < 4; draw += 1) {
    const values = samples.map((_, i) => (i + rng()) / count);
    for (let i = values.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [values[i], values[j]] = [values[j], values[i]];
    }
    for (let i = 0; i < count; i += 1) samples[i].push(values[i]);
  }
  return samples;
}

/** Share of sampled policy runs that match the action and, for a wager, its size. */
function actionShare(d, cards, samples, matchChartSizes) {
  let draws;
  let index;
  const hand = {
    rng: () => draws[index++] ?? 0.5, street: d.street, players: d.players, positions: d.positions, currentBet: d.currentBet, raises: d.raises,
    limpers: d.limpers, preflopAggressor: d.preflopAggressor, aggressor: d.aggressor, board: d.board, pot: d.pot, seats: [], stackDepth: d.stackDepth,
  };
  const seat = { position: d.position, profile: d.profile, committed: d.committed, stack: d.stack, cards };
  const matches = (action, matchSize = true) => decisionKind(d, action) === d.kind
    && (!matchSize || d.kind !== 'raise' || !Number.isFinite(d.amount) || Math.abs(decisionRaiseAmount(d, action) - d.amount) <= 0.005);
  const chart = chartedVillainActions(hand, seat);
  if (chart) return chart.reduce((sum, action) => sum + (matches(action, matchChartSizes) ? action.weight : 0), 0);
  const madeHand = d.street === 'preflop' ? null : postflopStrength(cards, d.board);
  let hits = 0;
  for (draws of samples) {
    index = 0;
    if (matches(villainDecision(hand, seat, madeHand))) hits += 1;
  }
  return hits / samples.length;
}

/**
 * Range of `position` given its decisions (optionally only those before log index `before`).
 * `dead` holds the cards the hero can see. Returns [{ cards, weight }] with weight > 0.
 */
export function lineRange(hand, position, { dead = [], before = Infinity, seed = 7, prior = null, skip = 0, samples = SAMPLES, matchChartSizes = true } = {}) {
  // `prior` (a range already built from the first `skip` decisions) lets a caller extend a range
  // decision by decision instead of replaying the whole line every time.
  const decisions = (hand.decisions ?? []).filter((d) => d.position === position && d.logIndex < before).slice(skip);
  const trials = decisions.map((d, i) => replaySamples(samples, seed + (d.logIndex ?? skip + i) * 997));
  const out = [];
  const deadSet = new Set(dead);
  const start = prior ? prior.filter((x) => !x.cards.some((c) => deadSet.has(c))) : combos(deadSet).map((cards) => ({ cards, weight: 1 }));
  for (const { cards, weight: w0 } of start) {
    let weight = w0;
    for (const [index, d] of decisions.entries()) {
      if (d.board.some((c) => cards.includes(c))) { weight = 0; break; }
      weight *= actionShare(d, cards, trials[index], matchChartSizes);
      if (weight === 0) break;
    }
    if (weight > 0) out.push({ cards, weight });
  }
  return out;
}

/** Hero equity (0–1) against a weighted range on `board`, running out missing board cards. */
export function equityVsRange(heroCards, board, range, seed = 11) {
  const rng = createRng(seed);
  let won = 0;
  let total = 0;
  const blocked = new Set([...heroCards, ...board]);
  const riverHero = board.length === 5 ? evaluateHand([...heroCards, ...board]).score : null;
  for (const { cards, weight } of range) {
    if (cards.some((c) => blocked.has(c))) continue;
    const missing = 5 - board.length;
    const runs = missing ? RUNOUTS : 1;
    const deck = missing ? DECK.filter((c) => !board.includes(c) && !heroCards.includes(c) && !cards.includes(c)) : [];
    for (let r = 0; r < runs; r += 1) {
      const runout = [...board];
      const pool = [...deck];
      for (let k = 0; k < missing; k += 1) runout.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
      const h = riverHero ?? evaluateHand([...heroCards, ...runout]).score;
      const v = evaluateHand([...cards, ...runout]).score;
      won += (h > v ? 1 : h === v ? 0.5 : 0) * weight / runs;
    }
    total += weight;
  }
  return total ? won / total : null;
}

/** 169 hand classes → 0–1 weight (average over the class's live combos), for a 13×13 grid. */
export function classWeights(range, dead = []) {
  const sum = new Map();
  for (const { cards, weight } of range) {
    const key = canonicalHand(cards);
    sum.set(key, (sum.get(key) ?? 0) + weight);
  }
  const live = new Map();
  for (const cards of combos(new Set(dead))) {
    const key = canonicalHand(cards);
    live.set(key, (live.get(key) ?? 0) + 1);
  }
  const perClass = (key) => live.get(key) || 1;
  return new Map([...sum].map(([key, w]) => [key, Math.min(1, w / perClass(key))]));
}

/** Complete chart for a replayed line, including classes with no remaining model weight. */
export function lineClassWeights(range, dead = []) {
  const weights = classWeights(range, dead);
  return Object.fromEntries(RANGE_HANDS.map((hand) => [hand, weights.get(hand) ?? 0]));
}

const CATEGORY_LABELS = ['Air', 'One pair', 'Two pair', 'Trips', 'Straight', 'Flush', 'Full house', 'Quads', 'Straight flush'];

/** Share of the range by made hand on a board of 3+ cards, strongest first. */
export function rangeMakeup(range, board) {
  if (board.length < 3) return [];
  const by = new Array(9).fill(0);
  let total = 0;
  for (const { cards, weight } of range) {
    by[evaluateHand([...cards, ...board]).category] += weight;
    total += weight;
  }
  if (!total) return [];
  return by.map((w, category) => ({ label: CATEGORY_LABELS[category], share: w / total, category }))
    .filter((x) => x.share >= 0.005).reverse();
}

function pickOpponent(hand) {
  const others = hand.seats.filter((s) => !s.isHero);
  const winner = others.find((s) => hand.winners.includes(s.position) && !s.folded);
  if (winner) return winner;
  const live = others.filter((s) => !s.folded);
  if (live.length) return live.sort((a, b) => b.invested - a.invested)[0];
  const lastActor = (hand.decisions ?? []).at(-1);
  return lastActor ? hand.seats.find((s) => s.position === lastActor.position) : null;
}

function lineText(hand, position) {
  const streets = [];
  for (const d of (hand.decisions ?? []).filter((x) => x.position === position)) {
    const name = d.street[0].toUpperCase() + d.street.slice(1);
    const last = streets.at(-1);
    if (last && last.name === name) last.moves.push(d.label);
    else streets.push({ name, moves: [d.label] });
  }
  return streets;
}

const ACTION_WORD = { fold: 'folded', check: 'checked', call: 'called', raise: 'raised', 'all-in': 'went all-in' };

/**
 * The full recap for a finished hand, or null when there is nothing to show
 * (no opponent made a decision, or the hero never acted).
 */
export function handRecap(hand) {
  if (!hand?.complete) return null;
  if (hand._recap !== undefined) return hand._recap;
  hand._recap = null;
  const hero = hand.seats.find((s) => s.isHero);
  const villain = pickOpponent(hand);
  if (!hero || !villain || !(hand.decisions ?? []).some((d) => d.position === villain.position)) return null;
  const dead = [...hero.cards, ...hand.board];
  const range = lineRange(hand, villain.position, { dead });
  if (!range.length) return null;
  const totalCombos = range.reduce((n, x) => n + x.weight, 0);
  const shown = !villain.folded && (hand.showdown || hand.seats.some((s) => s.isHero && s.folded));

  // How the hero's last decision did against the hands the opponent could have had at that moment.
  const spot = (hand.heroSpots ?? []).at(-1);
  let decision = null;
  if (spot) {
    const before = lineRange(hand, villain.position, { dead: [...hero.cards, ...spot.board], before: spot.logIndex });
    const equity = equityVsRange(hero.cards, spot.board, before);
    const needed = spot.toCall > 0 ? spot.toCall / (spot.pot + spot.toCall) : null;
    if (equity != null) {
      const facing = spot.toCall > 0;
      const street = spot.street[0].toUpperCase() + spot.street.slice(1);
      const note = facing && spot.street !== 'river' ? 'Future betting can change what a call is worth.' : '';
      decision = {
        street, action: ACTION_WORD[spot.action] ?? spot.action, toCall: spot.toCall,
        equity: round1(equity * 100), needed: needed == null ? null : round1(needed * 100), note,
      };
    }
  }

  const villainShow = hand.showdown?.find((x) => x.position === villain.position);
  hand._recap = {
    position: villain.position,
    profile: villain.profile,
    line: lineText(hand, villain.position),
    combos: Math.round(totalCombos),
    weights: classWeights(range, dead),
    makeup: rangeMakeup(range, hand.board).slice(0, 5),
    actual: shown ? { cards: [...villain.cards], hand: villainShow ? villainShow.name : (hand.board.length >= 3 ? handName(evaluateHand([...villain.cards, ...hand.board]).category) : null) } : null,
    decision,
  };
  return hand._recap;
}

/**
 * Carries street-by-street narrowed 169-hand class weights from prior streets' actions into
 * a postflop spot (`heroRangeWeights` and `opponentRangeWeights`) so turn and river solves
 * (both live WebAssembly and in-browser DCFR) reflect how the hand was played on earlier streets.
 */
export function narrowSpotRanges(spot, hand) {
  if (!spot || !hand || spot.street === 'preflop' || (spot.board?.length ?? 0) < 3) return spot;
  const dead = spot.board;
  let heroRangeWeights = spot.heroRangeWeights ?? {};
  let heroRangeRetainedHand = spot.heroRangeRetainedHand;
  let opponentRangeWeights = spot.opponentRangeWeights ?? {};
  let narrowed = false;

  const vPrior = (hand.decisions ?? []).filter((d) => d.position === spot.opponentPosition && d.street !== spot.street);
  if (vPrior.length && !Object.keys(opponentRangeWeights).length) {
    // The start-of-street model is range-vs-range. The solver applies private
    // card removal for each possible hero hand instead of baking in one combo.
    const vRange = lineRange({ decisions: vPrior }, spot.opponentPosition, { dead });
    const vTotal = vRange.reduce((s, x) => s + x.weight, 0);
    if (vTotal >= 3) {
      opponentRangeWeights = lineClassWeights(vRange, dead);
      narrowed = true;
    }
  }

  const hPrior = (hand.heroLine ?? []).filter((d) => d.street !== spot.street);
  if (hPrior.length && !Object.keys(heroRangeWeights).length) {
    // A player can choose sizing outside the chart. Their first-in or defense
    // action still identifies a useful prior, without assuming the chart has that size.
    const hRange = lineRange({ decisions: hPrior }, spot.heroPosition, { dead, matchChartSizes: false });
    const hTotal = hRange.reduce((s, x) => s + x.weight, 0);
    if (hTotal >= 3) {
      heroRangeWeights = lineClassWeights(hRange, dead);
      const heroClass = spot.heroCards?.length === 2 ? canonicalHand(spot.heroCards) : null;
      if (heroClass && !heroRangeWeights[heroClass]) {
        heroRangeWeights[heroClass] = 0.05;
        heroRangeRetainedHand = heroClass;
      }
      narrowed = true;
    }
  }

  return narrowed ? { ...spot, heroRangeWeights, heroRangeRetainedHand, opponentRangeWeights, narrowedRanges: true } : spot;
}
