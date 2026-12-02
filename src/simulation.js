// Hand simulator: random deals, full betting rounds for 2–10 players, and opponent
// profiles (a balanced simulator default plus player stereotypes). Pure module with no DOM access.
//
// The training rooms use it like this:
//   const hand = newHand({ players, stackDepth, heroPosition, profiles, seed });
//   advance(hand);                 // opponents act until it is the hero's turn (or the hand ends)
//   const spot = toSpot(hand);     // engine spot for calculateStrategy()
//   applyHeroAction(hand, action); // action from legalActions(spot)
//   advance(hand);                 // ...and so on until hand.complete
//
// The balanced profile uses training charts for first-in and BB-defense spots. Other preflop
// lines and profiles use Chen thresholds. Postflop decisions use made-hand and draw strength.
import { DECK, positionsFor, POSTFLOP_ORDER } from './game.js';
import { canonicalHand, preflopBbDefenseMix, preflopOpeningMix } from './preflop-gto.js';

export const PROFILES = Object.freeze({
  gto: {
    label: 'Balanced', short: 'BAL', preset: 'balanced',
    blurb: 'Balanced default: standard opening ranges, sizings and bluff frequencies from the training model.',
    open: 0, call: 0, threeBet: 0, limp: false, aggression: 1, stickiness: 0, bluff: 1,
  },
  nit: {
    label: 'Nit', short: 'NIT', preset: 'tight',
    blurb: 'Plays very few hands, rarely bluffs, and folds to pressure without a strong hand.',
    open: 2, call: 2, threeBet: 2.5, limp: false, aggression: 0.7, stickiness: -0.08, bluff: 0.3,
  },
  tag: {
    label: 'TAG', short: 'TAG', preset: 'balanced',
    blurb: 'Tight-aggressive regular: slightly tighter than baseline, bets and raises its strong hands.',
    open: 0.5, call: 0.5, threeBet: -0.5, limp: false, aggression: 1.15, stickiness: -0.02, bluff: 0.9,
  },
  lag: {
    label: 'LAG', short: 'LAG', preset: 'wide',
    blurb: 'Loose-aggressive: opens and 3-bets wide, and barrels often.',
    open: -1.5, call: -1, threeBet: -1.5, limp: false, aggression: 1.4, stickiness: 0.03, bluff: 1.5,
  },
  station: {
    label: 'Calling Station', short: 'STN', preset: 'wide',
    blurb: 'Limps and calls far too often, rarely raises, and almost never folds a pair.',
    open: 1.5, call: -4, threeBet: 3, limp: true, aggression: 0.5, stickiness: 0.22, bluff: 0.3,
  },
  maniac: {
    label: 'Maniac', short: 'MAN', preset: 'wide',
    blurb: 'Raises and re-raises constantly with any two cards and bluffs relentlessly.',
    open: -3.5, call: -2, threeBet: -4, limp: false, aggression: 2, stickiness: 0.1, bluff: 2.3,
  },
});
export const PROFILE_IDS = Object.freeze(Object.keys(PROFILES));

const RANKS = '23456789TJQKA';
const rankValue = (card) => RANKS.indexOf(card[0]) + 2;
const round2 = (n) => Math.round(n * 100) / 100;
const STREETS = ['preflop', 'flop', 'turn', 'river'];
const BOARD_COUNT = { flop: 3, turn: 1, river: 1 };
const CATEGORY_NAMES = ['high card', 'one pair', 'two pair', 'three of a kind', 'a straight', 'a flush', 'a full house', 'four of a kind', 'a straight flush'];

// ---------- randomness ----------
export function createRng(seed = Date.now()) {
  let a = (Number(seed) >>> 0) || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(cards, rng) {
  const deck = [...cards];
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

// ---------- hand strength ----------
/** Chen formula score for two hole cards (about -1 for 72o up to 20 for AA). */
export function chenScore(cards) {
  const [a, b] = cards.map(rankValue).sort((x, y) => y - x);
  const points = (r) => (r === 14 ? 10 : r === 13 ? 8 : r === 12 ? 7 : r === 11 ? 6 : r / 2);
  if (a === b) return Math.max(5, points(a) * 2);
  let score = points(a);
  if (cards[0][1] === cards[1][1]) score += 2;
  const gap = a - b - 1;
  score -= gap === 0 ? 0 : gap === 1 ? 1 : gap === 2 ? 2 : gap === 3 ? 4 : 5;
  if (gap <= 1 && a < 12) score += 1;
  return Math.ceil(score);
}

function straightHigh(mask) {
  let m = mask;
  if (m & (1 << 14)) m |= 1 << 1;
  for (let high = 14; high >= 5; high -= 1) {
    const run = 31 << (high - 4);
    if ((m & run) === run) return high;
  }
  return 0;
}

/** Evaluates 5–7 cards. Returns { score, category, name } where a higher score wins. */
export function evaluateHand(cards) {
  const counts = new Array(15).fill(0);
  const suitCards = { s: [], h: [], d: [], c: [] };
  let mask = 0;
  for (const card of cards) {
    const r = rankValue(card);
    counts[r] += 1;
    suitCards[card[1]].push(r);
    mask |= 1 << r;
  }
  // Fewer than five cards (a flop or turn board on its own) can leave a kicker missing: it counts as 0.
  const encode = (category, values) => values.reduce((acc, v, i) => acc + (v ?? 0) * 15 ** (4 - i), category * 15 ** 5);
  const flushSuit = Object.keys(suitCards).find((s) => suitCards[s].length >= 5);
  if (flushSuit) {
    const sMask = suitCards[flushSuit].reduce((m, r) => m | (1 << r), 0);
    const high = straightHigh(sMask);
    if (high) return { score: encode(8, [high]), category: 8 };
  }
  const byCount = [];
  for (let r = 14; r >= 2; r -= 1) if (counts[r]) byCount.push([counts[r], r]);
  byCount.sort((x, y) => y[0] - x[0] || y[1] - x[1]);
  const ranksDesc = [];
  for (let r = 14; r >= 2; r -= 1) if (counts[r]) ranksDesc.push(r);
  if (byCount[0][0] === 4) return { score: encode(7, [byCount[0][1], ranksDesc.find((r) => r !== byCount[0][1])]), category: 7 };
  const trips = byCount.filter(([c]) => c >= 3).map(([, r]) => r);
  const pairs = byCount.filter(([c]) => c >= 2).map(([, r]) => r);
  if (trips.length) {
    const pair = pairs.find((r) => r !== trips[0]);
    if (pair) return { score: encode(6, [trips[0], pair]), category: 6 };
  }
  if (flushSuit) return { score: encode(5, suitCards[flushSuit].sort((x, y) => y - x).slice(0, 5)), category: 5 };
  const straight = straightHigh(mask);
  if (straight) return { score: encode(4, [straight]), category: 4 };
  if (trips.length) return { score: encode(3, [trips[0], ...ranksDesc.filter((r) => r !== trips[0]).slice(0, 2)]), category: 3 };
  if (pairs.length >= 2) return { score: encode(2, [pairs[0], pairs[1], ranksDesc.find((r) => r !== pairs[0] && r !== pairs[1])]), category: 2 };
  if (pairs.length) return { score: encode(1, [pairs[0], ...ranksDesc.filter((r) => r !== pairs[0]).slice(0, 3)]), category: 1 };
  return { score: encode(0, ranksDesc.slice(0, 5)), category: 0 };
}
const RANK_LABEL = { 14: 'A', 13: 'K', 12: 'Q', 11: 'J', 10: '10', 9: '9', 8: '8', 7: '7', 6: '6', 5: '5', 4: '4', 3: '3', 2: '2' };
export function handName(category, cards) {
  if (!cards?.length) return CATEGORY_NAMES[category] ?? 'a hand';
  const counts = new Array(15).fill(0);
  const suits = { s: [], h: [], d: [], c: [] };
  let mask = 0;
  for (const c of cards) { const r = rankValue(c); counts[r] += 1; suits[c[1]].push(r); mask |= 1 << r; }
  const byCount = [];
  for (let r = 14; r >= 2; r -= 1) if (counts[r]) byCount.push([counts[r], r]);
  byCount.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  const r0 = RANK_LABEL[byCount[0]?.[1]] ?? '';
  const r1 = RANK_LABEL[byCount[1]?.[1]] ?? '';
  const flushSuit = Object.keys(suits).find((s) => suits[s].length >= 5);
  switch (category) {
    case 8: {
      const high = flushSuit ? straightHigh(suits[flushSuit].reduce((m, r) => m | (1 << r), 0)) : straightHigh(mask);
      return high === 14 ? 'a royal flush' : `a ${RANK_LABEL[high] ?? r0}-high straight flush`;
    }
    case 7: return `four of a kind, ${r0}s`;
    case 6: return `a full house, ${r0}s full of ${r1}s`;
    case 5: {
      const topFlush = flushSuit ? Math.max(...suits[flushSuit]) : byCount[0]?.[1];
      return `a ${RANK_LABEL[topFlush] ?? r0}-high flush`;
    }
    case 4: return `a ${RANK_LABEL[straightHigh(mask)] ?? r0}-high straight`;
    case 3: return `three of a kind, ${r0}s`;
    case 2: return `two pair, ${r0}s & ${r1}s`;
    case 1: return `pair of ${r0}s`;
    case 0: return `${r0}-high`;
    default: return CATEGORY_NAMES[category] ?? 'a hand';
  }
}

// ---------- the hero's own made hand ----------
// evaluateHand names the best five cards, which can come from the board alone: A-2 on K-K-7-7
// "has two pair" and A-K on 7-7-7 "has three of a kind", but neither hand holds anything. These
// helpers name what the hole cards add, so labels and strength match what the player really has.

/** The values evaluateHand encoded in a score, highest first (pair ranks, then kickers). */
function scoreValues(score) {
  const out = [];
  let rest = score % 15 ** 5;
  for (let i = 4; i >= 0; i -= 1) {
    const unit = 15 ** i;
    out.push(Math.floor(rest / unit));
    rest %= unit;
  }
  return out;
}
// How many leading values define each category; the rest are kickers.
const CORE_VALUES = [0, 1, 2, 1, 5, 5, 2, 1, 5];

/**
 * Flush and straight draws the hole cards take part in (none once the board is complete, none
 * when four to a straight or a flush sit on the board alone). `straight` is 'open-ended' with two
 * or more ranks that complete it, 'gutshot' with one.
 */
export function heroDraws(hole, board) {
  if (hole.length !== 2 || board.length < 3 || board.length >= 5) return { flush: false, straight: '' };
  const all = [...hole, ...board];
  const flush = hole.some((h) => all.filter((c) => c[1] === h[1]).length === 4);
  const values = new Set(all.map(rankValue));
  if (values.has(14)) values.add(1);
  const heroValues = new Set(hole.map(rankValue).flatMap((v) => (v === 14 ? [14, 1] : [v])));
  const straightWith = (set) => {
    for (let lo = 1; lo <= 10; lo += 1) {
      const run = [lo, lo + 1, lo + 2, lo + 3, lo + 4];
      if (run.every((v) => set.has(v)) && run.some((v) => heroValues.has(v))) return true;
    }
    return false;
  };
  if (straightWith(values)) return { flush, straight: '' };
  let outs = 0;
  for (let v = 2; v <= 14; v += 1) {
    if (values.has(v)) continue;
    const next = new Set(values);
    next.add(v);
    if (v === 14) next.add(1);
    if (straightWith(next)) outs += 1;
  }
  return { flush, straight: outs >= 2 ? 'open-ended' : outs === 1 ? 'gutshot' : '' };
}

/**
 * What the hole cards make on this board (3–5 cards), as one of the kinds:
 * 'quads or better', 'full houses', 'flushes', 'straights', 'sets', 'trips', 'two pair',
 * 'overpairs', 'top pair', 'weaker pairs' (a board card paired below the top card), 'underpairs'
 * (a pocket pair below the top card), 'no pair'. A hand that only plays the board, or only adds a kicker to it, is
 * 'no pair'. Returns { kind, category, pairRank, playsBoard }.
 */
export function heroMadeHand(hole, board) {
  const made = evaluateHand([...hole, ...board]);
  const own = evaluateHand(board);
  const core = (e) => scoreValues(e.score).slice(0, CORE_VALUES[e.category]).join(',');
  const playsBoard = made.category === 0 || (made.category === own.category && core(made) === core(own));
  const heroRanks = hole.map(rankValue);
  const boardRanks = [...new Set(board.map(rankValue))].sort((a, b) => b - a);
  const result = (kind, pairRank = 0) => ({ kind, category: made.category, pairRank, playsBoard });
  if (playsBoard) return result('no pair');
  switch (made.category) {
    case 8: case 7: return result('quads or better');
    case 6: return result('full houses');
    case 5: return result('flushes');
    case 4: return result('straights');
    case 3: return result(heroRanks[0] === heroRanks[1] ? 'sets' : 'trips', scoreValues(made.score)[0]);
    default: break;
  }
  // One or two pair: only the pairs the hole cards take part in are the player's own (9-7 on
  // K-K-9-7 holds two pair of its own, though the best five cards are kings and nines).
  const allRanks = [...hole, ...board].map(rankValue);
  const pairs = [...new Set(heroRanks)].filter((r) => allRanks.filter((x) => x === r).length >= 2).sort((a, b) => b - a);
  if (pairs.length >= 2) return result('two pair', pairs[0]);
  const pair = pairs[0];
  if (pair === undefined) return result('no pair');
  // A pocket pair below the board's top card is an underpair (the glossary's meaning in insight.js).
  if (heroRanks[0] === heroRanks[1]) return result(pair > boardRanks[0] ? 'overpairs' : 'underpairs', pair);
  return result(pair === boardRanks[0] ? 'top pair' : 'weaker pairs', pair);
}

/** The made hand in a few words: "top pair", "an overpair", "a set", "no pair". */
export const MADE_HAND_WORDS = {
  'quads or better': 'quads or better', 'full houses': 'a full house', flushes: 'a flush', straights: 'a straight',
  sets: 'a set', trips: 'trips', 'two pair': 'two pair', overpairs: 'an overpair', 'top pair': 'top pair',
  'weaker pairs': 'a pair below top pair', underpairs: 'an underpair', 'no pair': 'no pair',
};

/**
 * Rough 0–1 postflop strength of hole cards on a board, including draws. Rated by what the hole
 * cards add (heroMadeHand): a hand that only plays the board rates as no pair.
 */
export function postflopStrength(hole, board) {
  const mine = heroMadeHand(hole, board);
  const boardRanks = [...new Set(board.map(rankValue))].sort((a, b) => b - a);
  const holeRanks = hole.map(rankValue);
  const STRENGTH = { 'quads or better': 0.97, 'full houses': 0.97, flushes: 0.9, straights: 0.9, sets: 0.88, trips: 0.8, 'two pair': 0.78, overpairs: 0.72, underpairs: 0.4 };
  let s;
  if (mine.kind === 'no pair') {
    s = board.length >= 5 && mine.category > 0 ? 0.1 : 0.12 + holeRanks.filter((r) => r > boardRanks[0]).length * 0.06;
  } else if (mine.kind === 'top pair') {
    s = 0.6 + (Math.max(...holeRanks.filter((r) => r !== mine.pairRank), 2) - 2) * 0.006;
  } else if (mine.kind === 'weaker pairs') {
    s = mine.pairRank === boardRanks[1] ? 0.45 : 0.35;
  } else s = STRENGTH[mine.kind];

  let draw = 0;
  if (mine.category < 4 || mine.playsBoard) {
    const draws = heroDraws(hole, board);
    draw = (draws.flush ? 0.2 : 0) + (draws.straight === 'open-ended' ? 0.15 : draws.straight === 'gutshot' ? 0.06 : 0);
  }
  return { strength: Math.min(0.99, s + draw * (s < 0.6 ? 1 : 0.4)), draw: draw > 0, category: mine.category, kind: mine.kind };
}

// ---------- table setup ----------
function seatOrderPostflop(positions) {
  return POSTFLOP_ORDER.filter((p) => positions.includes(p));
}

let handSeq = 0;

export function newHand({ players = 9, stackDepth = 100, heroPosition, profiles = {}, seed, rng: rngIn, stopAfter = null } = {}) {
  const rng = rngIn ?? createRng(seed);
  const positions = positionsFor(players);
  const hero = positions.includes(heroPosition) ? heroPosition : positions[Math.floor(rng() * positions.length)];
  const deck = shuffled(DECK, rng);
  const seats = positions.map((position) => ({
    position,
    isHero: position === hero,
    profile: position === hero ? null : (PROFILES[profiles[position]] ? profiles[position] : 'gto'),
    cards: [deck.pop(), deck.pop()],
    stack: stackDepth,
    committed: 0,
    invested: 0,
    folded: false,
    allIn: false,
    lastAction: null,
  }));
  const hand = {
    id: ++handSeq, rng, players: positions.length, stackDepth, positions, heroPosition: hero,
    seats, deck, board: [], street: 'preflop', pot: 0, currentBet: 0, minRaise: 1,
    raises: 0, limpers: 0, aggressor: null, preflopAggressor: null, queue: [],
    log: [], complete: false, result: null, winners: [], heroDecisions: 0, stopAfter,
  };
  const blinds = positions.length === 2 ? [['BTN', 0.5], ['BB', 1]] : [['SB', 0.5], ['BB', 1]];
  for (const [position, amount] of blinds) {
    const seat = seatAt(hand, position);
    commit(hand, seat, amount);
    seat.lastAction = { type: 'blind', label: position === 'BB' ? 'BB' : 'SB', amount };
  }
  hand.currentBet = 1;
  hand.minRaise = 1;
  hand.queue = [...positions];
  return hand;
}

export const seatAt = (hand, position) => hand.seats.find((s) => s.position === position);
export const heroSeat = (hand) => hand.seats.find((s) => s.isHero);
const active = (hand) => hand.seats.filter((s) => !s.folded);
const canAct = (seat) => !seat.folded && !seat.allIn;
export const potTotal = (hand) => round2(hand.pot + hand.seats.reduce((sum, s) => sum + s.committed, 0));

// An opponent's uncalled overage in a heads-up pot is returned when a shorter stack calls.
export function heroDecisionPrice(hand, hero = heroSeat(hand)) {
  const owed = round2(Math.max(0, hand.currentBet - hero.committed));
  const toCall = round2(Math.min(hero.stack, owed));
  const unmatched = active(hand).length === 2 ? owed - toCall : 0;
  return { toCall, pot: Math.max(0.5, round2(potTotal(hand) - unmatched)) };
}

function commit(hand, seat, amount) {
  const chips = round2(Math.min(seat.stack, amount));
  seat.stack = round2(seat.stack - chips);
  seat.committed = round2(seat.committed + chips);
  seat.invested = round2(seat.invested + chips);
  if (seat.stack <= 0.001) { seat.stack = 0; seat.allIn = true; }
  return chips;
}

// ---------- action application ----------
function record(hand, seat, type, label, amount = 0) {
  seat.lastAction = { type, label, amount: round2(amount) };
  hand.log.push({ street: hand.street, position: seat.position, isHero: seat.isHero, type, label, amount: round2(amount), pot: potTotal(hand) });
}

function rotateAfter(hand, position, list) {
  const order = hand.street === 'preflop' ? hand.positions : seatOrderPostflop(hand.positions);
  const index = order.indexOf(position);
  const rotated = [...order.slice(index + 1), ...order.slice(0, index)];
  return rotated.filter((p) => list.includes(p));
}

const raiseTarget = (to, currentBet, minRaise) => round2(Math.max(to, currentBet + minRaise));

/** Applies a seat's action. `type` is fold | check | call | raise; `to` is the total committed for a raise. */
export function act(hand, position, type, to = 0, onFrame) {
  const seat = seatAt(hand, position);
  hand.queue = hand.queue.filter((p) => p !== position);
  const toCall = round2(Math.max(0, hand.currentBet - seat.committed));
  if (type === 'fold' && toCall <= 0) type = 'check';
  if (type === 'check' && toCall > 0) type = 'fold';
  if (type === 'raise' && seat.stack + seat.committed <= hand.currentBet) type = 'call';
  if (type === 'fold') {
    seat.folded = true;
    record(hand, seat, 'fold', 'Fold');
  } else if (type === 'check') {
    record(hand, seat, 'check', 'Check');
  } else if (type === 'call') {
    const paid = commit(hand, seat, toCall);
    const limp = hand.street === 'preflop' && hand.raises === 0;
    if (limp) hand.limpers += 1;
    record(hand, seat, 'call', seat.allIn ? 'All-in' : limp ? 'Limp' : 'Call', paid);
  } else {
    const target = raiseTarget(to, hand.currentBet, hand.minRaise);
    const paid = commit(hand, seat, target - seat.committed);
    const newBet = seat.committed;
    if (newBet > hand.currentBet) {
      hand.minRaise = Math.max(hand.minRaise, round2(newBet - hand.currentBet));
      const opening = hand.currentBet === 0;
      hand.currentBet = newBet;
      hand.raises += 1;
      hand.aggressor = position;
      if (hand.street === 'preflop') hand.preflopAggressor = position;
      const others = hand.seats.filter((s) => s.position !== position && canAct(s)).map((s) => s.position);
      hand.queue = rotateAfter(hand, position, others);
      const label = seat.allIn ? `All-in ${newBet}` : opening ? `Bet ${newBet}` : hand.street === 'preflop' && hand.raises === 1 ? `Raise ${newBet}` : hand.street === 'preflop' ? `${hand.raises + 1}-bet ${newBet}` : `Raise ${newBet}`;
      record(hand, seat, opening ? 'bet' : 'raise', label, paid);
    } else {
      record(hand, seat, 'call', seat.allIn ? 'All-in' : 'Call', paid);
    }
  }
  onFrame?.();
  settle(hand, onFrame);
}

function settle(hand, onFrame) {
  if (active(hand).length === 1) {
    finish(hand);
    onFrame?.();
    return;
  }
  if (hand.queue.length) return;
  if (hand.stopAfter === hand.street) {
    stopAtStreetEnd(hand);
    onFrame?.();
    return;
  }
  // Betting round complete.
  hand.pot = potTotal(hand);
  for (const s of hand.seats) s.committed = 0;
  if (hand.street === 'river') {
    finish(hand);
    onFrame?.();
    return;
  }
  const next = STREETS[STREETS.indexOf(hand.street) + 1];
  hand.street = next;
  hand.board.push(...hand.deck.splice(-BOARD_COUNT[next]));
  hand.log.push({ street: next, type: 'deal', label: `${next[0].toUpperCase()}${next.slice(1)}`, cards: [...hand.board], pot: hand.pot });
  hand.currentBet = 0;
  hand.minRaise = 1;
  hand.raises = 0;
  hand.aggressor = null;
  for (const s of hand.seats) if (!s.folded) s.lastAction = null;
  const actors = hand.seats.filter(canAct).map((s) => s.position);
  hand.queue = actors.length >= 2 ? seatOrderPostflop(hand.positions).filter((p) => actors.includes(p)) : [];
  onFrame?.();
  if (!hand.queue.length) settle(hand, onFrame); // everyone all-in: run it out
}

// Used by the Preflop room: end the drill when the street's betting is over.
function stopAtStreetEnd(hand) {
  hand.pot = potTotal(hand);
  for (const s of hand.seats) s.committed = 0;
  const live = active(hand);
  const names = live.map((s) => (s.isHero ? 'you' : s.position));
  const list = names.length > 2 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names.join(' and ');
  hand.queue = [];
  hand.complete = true;
  hand.winners = [];
  const heroIn = live.some((s) => s.isHero);
  hand.result = `Preflop action is over. ${live.length} players see the flop (${list}) with ${hand.pot} BB in the pot.${heroIn ? '' : ' You folded.'}`;
  hand.log.push({ street: hand.street, type: 'result', label: hand.result, pot: hand.pot });
}

function finish(hand) {
  hand.pot = potTotal(hand);
  for (const s of hand.seats) s.committed = 0;
  const live = active(hand);
  if (live.length === 1) {
    const [winner] = live;
    winner.stack = round2(winner.stack + hand.pot);
    hand.winners = [winner.position];
    hand.result = `${winner.isHero ? 'You win' : `${winner.position} wins`} ${hand.pot} BB${hand.board.length ? '' : ' preflop'}. Everyone else folded.`;
  } else {
    while (hand.board.length < 5) hand.board.push(hand.deck.pop());
    const scored = live.map((s) => ({ seat: s, ...evaluateHand([...s.cards, ...hand.board]) }));
    const best = Math.max(...scored.map((x) => x.score));
    const winners = scored.filter((x) => x.score === best);
    // Main pot and side pots: each level is contested only by players who put in at least that much.
    const awarded = new Map();
    for (const { position, amount } of splitPots(hand, scored)) awarded.set(position, round2((awarded.get(position) ?? 0) + amount));
    for (const [position, amount] of awarded) { const seat = seatAt(hand, position); seat.stack = round2(seat.stack + amount); }
    hand.winners = winners.map((w) => w.seat.position);
    for (const [position] of awarded) if (!hand.winners.includes(position)) hand.winners.push(position);
    hand.showdown = scored.map((x) => ({ position: x.seat.position, cards: x.seat.cards, name: handName(x.category, [...x.seat.cards, ...hand.board]), won: awarded.has(x.seat.position) }));
    const names = winners.map((w) => (w.seat.isHero ? 'You' : w.seat.position));
    hand.result = `${names.join(' and ')} ${winners.length > 1 ? 'split' : names[0] === 'You' ? 'win' : 'wins'} ${hand.pot} BB at showdown with ${handName(winners[0].category, [...winners[0].seat.cards, ...hand.board])}.`;
  }
  hand.queue = [];
  hand.complete = true;
  hand.log.push({ street: hand.street, type: 'result', label: hand.result, pot: hand.pot });
}

/**
 * Splits the pot at showdown into a main pot and side pots by how much each player put in,
 * awards each to the best eligible hand, and splits ties to the cent (odd cents go to the
 * earliest seat after the button). Returns [{ position, amount }].
 */
export function splitPots(hand, scored) {
  const order = seatOrderPostflop(hand.positions);
  const cents = (x) => Math.round(x * 100);
  const levels = [...new Set(scored.map((x) => cents(x.seat.invested)))].sort((a, b) => a - b);
  const out = [];
  let floor = 0;
  for (const level of levels) {
    const amount = hand.seats.reduce((sum, s) => sum + Math.max(0, Math.min(cents(s.invested), level) - floor), 0);
    floor = level;
    if (amount <= 0) continue;
    const eligible = scored.filter((x) => cents(x.seat.invested) >= level);
    const top = Math.max(...eligible.map((x) => x.score));
    const takers = eligible.filter((x) => x.score === top).sort((a, b) => order.indexOf(a.seat.position) - order.indexOf(b.seat.position));
    const share = Math.floor(amount / takers.length);
    let odd = amount - share * takers.length;
    for (const t of takers) { out.push({ position: t.seat.position, amount: (share + (odd > 0 ? 1 : 0)) / 100 }); odd -= 1; }
  }
  // Chips from folded players above the highest live contribution (rare) go to the main winners.
  const leftover = hand.seats.reduce((sum, s) => sum + Math.max(0, cents(s.invested) - floor), 0);
  if (leftover > 0) out.push({ position: out[0]?.position ?? scored[0].seat.position, amount: leftover / 100 });
  return out;
}

// ---------- opponent decisions ----------
// Chen score needed to open, by players left to act. Calibrated to share of hands opened (Chen 4.3
// is about 47%, 5.8 about 27%, 6.5 about 21%, 7 about 18%, 7.7 about 13%), so a balanced table plays
// like a real one: BTN ~45%, CO ~27%, HJ ~21%, UTG ~17% at 6-max, and ~12% from early full-ring seats.
const OPEN_BY_BEHIND = { 0: 99, 1: 4.5, 2: 4.3, 3: 5.8, 4: 6.5, 5: 7, 6: 7.4, 7: 7.7, 8: 8, 9: 8 };
// How late an opener sits (0 early, 1 button or small blind): later opens get defended wider.
const openerLate = (hand, position) => (position === 'BTN' || position === 'SB' ? 1 : position === 'CO' ? 0.8
  : behindCount(hand, position) <= 3 ? 0.5 : 0);

function behindCount(hand, position) {
  const index = hand.positions.indexOf(position);
  return hand.positions.length - 1 - index;
}

/** Chart-backed branches shared by live decisions and the range replay. */
export function chartedVillainActions(hand, seat) {
  if (hand.street !== 'preflop' || seat.profile !== 'gto' || hand.limpers) return null;
  const stackTotal = seat.stack + seat.committed;
  const sizeTo = (to) => (to >= stackTotal * 0.4 ? stackTotal : round2(to));
  const handClass = canonicalHand(seat.cards);
  let mix;
  let target;
  if (hand.raises === 0 && seat.position !== 'BB') {
    mix = preflopOpeningMix(handClass, seat.position, hand.players, hand.stackDepth ?? stackTotal);
    target = sizeTo(seat.position === 'SB' ? 3 : 2.5);
  } else if (hand.raises === 1 && seat.position === 'BB' && hand.aggressor) {
    const pot = potTotal(hand);
    const toCall = Math.max(0, hand.currentBet - seat.committed);
    // An extra caller changes the decision, and large opens fall outside this base chart.
    if (pot > hand.currentBet + 1.51 || toCall / (pot + toCall) > 0.34) return null;
    mix = preflopBbDefenseMix(handClass, hand.aggressor, hand.players, toCall, pot);
    target = sizeTo(hand.currentBet * 3.8);
  } else {
    return null;
  }
  return [
    { type: 'raise', to: target, weight: mix.raise },
    { type: 'call', weight: mix.call },
    { type: 'fold', weight: Math.max(0, 1 - mix.raise - mix.call) },
  ];
}

/** Decides an opponent action: { type, to }. Exported so profiles can be unit-tested. */
export function villainDecision(hand, seat, madeHand = null) {
  const p = PROFILES[seat.profile] ?? PROFILES.gto;
  const rng = hand.rng;
  const firstDraw = rng();
  const chart = chartedVillainActions(hand, seat);
  if (chart) {
    if (firstDraw < chart[0].weight) return { type: 'raise', to: chart[0].to };
    return { type: firstDraw < chart[0].weight + chart[1].weight ? 'call' : 'fold' };
  }
  const jitter = (firstDraw - 0.5) * 1.6;
  const toCall = round2(Math.max(0, hand.currentBet - seat.committed));
  const stackTotal = seat.stack + seat.committed;
  const sizeTo = (to) => (to >= stackTotal * 0.4 ? stackTotal : round2(to));

  if (hand.street === 'preflop') {
    const chen = chenScore(seat.cards) - jitter;
    const isBB = seat.position === 'BB';
    const isSB = seat.position === 'SB' || (hand.players === 2 && seat.position === 'BTN');
    // Heads-up the button opens most hands and the big blind defends most of them (Chen 2+ is
    // about 80% of hands, 3+ about two thirds), so the thresholds drop well below the ring-game ones.
    const hu = hand.players === 2;
    if (hand.raises === 0) {
      if (isBB && toCall === 0) {
        return chen >= 11 + p.threeBet * 0.5 && rng() < 0.7 * p.aggression ? { type: 'raise', to: sizeTo(3 + hand.limpers) } : { type: 'check' };
      }
      const threshold = (hu ? 2 : isSB ? 4.8 : OPEN_BY_BEHIND[behindCount(hand, seat.position)] ?? 8) + p.open;
      if (chen >= threshold) return { type: 'raise', to: sizeTo((isSB ? 3 : hand.limpers ? 4 : 2.5) + hand.limpers) };
      if (p.limp && chen >= threshold - 5) return { type: 'call' };
      if (hand.limpers && chen >= threshold - 1.5 && rng() < 0.5) return { type: 'call' };
      return { type: 'fold' };
    }
    const lastRaiseTo = hand.currentBet;
    const inPosition = !isSB && !isBB;
    if (hand.raises === 1) {
      // About 7–9% 3-bets; the big blind defends about half its hands against a late open and a
      // third against an early one; other seats flat a tighter range in position.
      const late = hand.aggressor ? openerLate(hand, hand.aggressor) : 0.5;
      const threeBetAt = (hu ? 8 : 8.2 + (1 - late) * 1.2) + p.threeBet;
      const callAt = (hu ? 3 : isBB ? 5.6 - late * 1.4 : isSB ? 8.5 : 7.4 - late * 0.8) + p.call + Math.max(0, (toCall - 2.5) * 0.4);
      const bluff = chen >= 6 && chen < callAt && seat.cards[0][1] === seat.cards[1][1] && rng() < 0.12 * p.bluff;
      if (chen >= threeBetAt || bluff) return { type: 'raise', to: sizeTo(lastRaiseTo * (inPosition ? 3 : 3.8)) };
      if (chen >= callAt) return { type: 'call' };
      return { type: 'fold' };
    }
    if (hand.raises === 2) {
      if (chen >= (hu ? 12 : 13) + p.threeBet * 0.4) return { type: 'raise', to: sizeTo(lastRaiseTo * 2.3) };
      if (chen >= (hu ? 5 : 8.5) + p.call * 0.5) return { type: 'call' };
      return { type: 'fold' };
    }
    if (chen >= 16 + p.threeBet * 0.3) return { type: 'raise', to: stackTotal };
    if (chen >= 12 + p.call * 0.3) return { type: 'call' };
    return { type: 'fold' };
  }

  const { strength, draw } = madeHand ?? postflopStrength(seat.cards, hand.board);
  const s = strength + p.stickiness * 0.5 + (rng() - 0.5) * 0.08;
  const pot = potTotal(hand);
  if (toCall > 0) {
    const potOdds = toCall / (pot + toCall);
    const continueAt = 0.25 + potOdds * 0.9 - p.stickiness;
    if (s < continueAt && !(draw && hand.street !== 'river' && s > continueAt - 0.12)) {
      return rng() < 0.05 * p.bluff ? { type: 'raise', to: sizeTo(hand.currentBet * 3) } : { type: 'fold' };
    }
    // Strong hands raise for value and draws semi-bluff, so a c-bet meets a check-raise now and then.
    if ((s > 0.72 && rng() < 0.4 * p.aggression) || (draw && hand.street !== 'river' && rng() < 0.2 * p.bluff)) return { type: 'raise', to: sizeTo(hand.currentBet * 3) };
    return { type: 'call' };
  }
  const cbet = hand.preflopAggressor === seat.position ? 1.5 : 1;
  let pBet;
  if (s > 0.6) pBet = 0.7 * p.aggression;
  else if (s > 0.35) pBet = 0.22 * p.aggression;
  else pBet = (draw ? 0.4 : hand.street === 'river' ? 0.16 : 0.18) * p.bluff * cbet;
  if (rng() < Math.min(0.95, pBet)) {
    const big = s > 0.85 || s <= 0.35 || p.aggression > 1.5;
    return { type: 'raise', to: sizeTo(pot * (big ? 0.75 : 0.33)) };
  }
  return { type: 'check' };
}

// Everything villainDecision() reads about the table, captured before an opponent acts, so the
// opponent's range for the line they took can be rebuilt after the hand (see range-recap.js).
function decisionContext(hand, seat) {
  return {
    position: seat.position, profile: seat.profile, street: hand.street, board: [...hand.board],
    players: hand.players, positions: hand.positions, currentBet: hand.currentBet, raises: hand.raises, stackDepth: hand.stackDepth,
    limpers: hand.limpers, preflopAggressor: hand.preflopAggressor, aggressor: hand.aggressor, pot: potTotal(hand),
    committed: seat.committed, stack: seat.stack, minRaise: hand.minRaise, logIndex: hand.log.length,
  };
}

const ACTION_KIND = { bet: 'raise', raise: 'raise', call: 'call', check: 'check', fold: 'fold' };

function noteDecision(hand, context) {
  const entry = hand.log.slice(context.logIndex).find((e) => e.position === context.position && ACTION_KIND[e.type]);
  if (!entry) return;
  (hand.decisions ??= []).push({ ...context, kind: ACTION_KIND[entry.type], label: entry.label, amount: entry.amount });
}

/** The action kind (fold | check | call | raise) that act() turns a villainDecision() into. */
export function decisionKind(context, decision) {
  const toCall = Math.max(0, context.currentBet - context.committed);
  let type = decision.type;
  if (type === 'fold' && toCall <= 0) type = 'check';
  if (type === 'check' && toCall > 0) type = 'fold';
  if (type === 'raise' && context.stack + context.committed <= context.currentBet) type = 'call';
  return type;
}

/** Chips added by a raise after applying the table minimum and stack limit. */
export function decisionRaiseAmount(context, { to }) {
  const target = raiseTarget(to, context.currentBet, context.minRaise ?? 1);
  return round2(Math.min(context.stack, target - context.committed));
}

/** Lets opponents act until it is the hero's turn or the hand ends. Returns the new log entries. */
export function advance(hand) {
  const start = hand.log.length;
  let guard = 0;
  while (!hand.complete && hand.queue.length && guard < 200) {
    guard += 1;
    const seat = seatAt(hand, hand.queue[0]);
    if (!canAct(seat)) { hand.queue.shift(); settle(hand); continue; }
    if (seat.isHero) break;
    const context = decisionContext(hand, seat);
    const decision = villainDecision(hand, seat);
    act(hand, seat.position, decision.type, decision.to);
    noteDecision(hand, context);
  }
  return hand.log.slice(start);
}

function frameRecorder(hand, frames) {
  let from = hand.log.length;
  return () => {
    const entries = hand.log.slice(from);
    if (!entries.length) return;
    frames.push({ snap: snapshot(hand), entries });
    from = hand.log.length;
  };
}

/** Like advance(), with separate frames for actions, each new street, and the result. */
export function advanceFrames(hand) {
  const frames = [];
  const capture = frameRecorder(hand, frames);
  let guard = 0;
  while (!hand.complete && hand.queue.length && guard < 200) {
    guard += 1;
    const seat = seatAt(hand, hand.queue[0]);
    if (!canAct(seat)) { hand.queue.shift(); settle(hand, capture); continue; }
    if (seat.isHero) break;
    const context = decisionContext(hand, seat);
    const decision = villainDecision(hand, seat);
    act(hand, seat.position, decision.type, decision.to, capture);
    noteDecision(hand, context);
  }
  return frames;
}

export const heroToAct = (hand) => !hand.complete && hand.queue[0] === hand.heroPosition;

// ---------- bridge to the strategy engine ----------
function mainOpponent(hand) {
  const hero = heroSeat(hand);
  const live = hand.seats.filter((s) => !s.folded && !s.isHero);
  const byPos = (pos) => live.find((s) => s.position === pos);
  return byPos(hand.aggressor) ?? byPos(hand.preflopAggressor)
    ?? [...hand.log].reverse().map((e) => byPos(e.position)).find(Boolean)
    ?? byPos('BB') ?? live[0] ?? hand.seats.find((s) => s !== hero);
}

/** Builds an engine spot (see docs/SPOT_TEMPLATE.md) for the hero's current decision. */
export function toSpot(hand, mode = 'hand') {
  const hero = heroSeat(hand);
  const villain = mainOpponent(hand);
  const { toCall, pot } = heroDecisionPrice(hand, hero);
  const villainCover = villain.stack + villain.committed - hero.committed;
  const effectiveStack = round2(Math.max(0.01, Math.min(hero.stack, villainCover)));
  let spotType;
  if (hand.street === 'preflop') {
    if (hand.raises === 0) spotType = hand.limpers ? 'iso-raise' : hero.position === 'BB' ? 'limped-pot' : 'rfi';
    else if (hand.raises === 1) spotType = ['SB', 'BB'].includes(hero.position) ? 'blind-defense' : 'three-bet';
    else spotType = hand.raises === 2 ? 'four-bet' : 'five-bet';
  } else {
    spotType = hand.preflopAggressor === hero.position ? 'continuation-bet' : 'defense';
  }
  const postflopContext = hand.street === 'preflop' ? {} : {
    activePositions: active(hand).map((seat) => seat.position),
    playersInPot: active(hand).length,
    preflopRaises: hand.log.filter((entry) => entry.street === 'preflop' && ACTION_KIND[entry.type] === 'raise').length,
    streetStartedMultiway: active(hand).length > 2
      || hand.log.some((entry) => entry.street === hand.street && entry.type === 'fold'),
    liveStreetLine: {
      street: hand.street, hero: hero.position, opponent: villain.position, toCall, heroCommitted: hero.committed,
      actions: hand.log.filter((entry) => entry.street === hand.street && ACTION_KIND[entry.type])
        .map(({ type, position, amount }) => ({ type, position, amount })),
    },
  };
  return {
    id: `random-${hand.street}-${hand.log.length}`,
    mode,
    street: hand.street,
    spotType,
    title: 'Random hand',
    shortLabel: 'Random',
    group: 'Random hands',
    description: '',
    players: hand.players,
    ...postflopContext,
    heroPosition: hero.position,
    opponentPosition: villain.position,
    stackDepth: hand.stackDepth,
    effectiveStack,
    pot,
    toCall: Math.min(toCall, pot),
    lastWagerSize: toCall,
    heroCommitted: hero.committed,
    minRaiseIncrement: hand.minRaise,
    betSizes: [33, 75],
    heroCards: [...hero.cards],
    board: [...hand.board],
    heroRange: 'balanced',
    opponentRange: PROFILES[villain.profile]?.preset ?? 'balanced',
    opponentProfile: villain.profile || 'gto',
    heroRangeWeights: {},
    opponentRangeWeights: {},
    history: [],
    complete: hand.complete,
    roundComplete: false,
    spr: round2(effectiveStack / pot),
  };
}

/** Applies an engine action ({ id, size }) for the hero. */
export function applyHeroAction(hand, action, onFrame) {
  const hero = heroSeat(hand);
  hand.heroDecisions += 1;
  (hand.heroSpots ??= []).push({
    logIndex: hand.log.length, street: hand.street, board: [...hand.board],
    ...heroDecisionPrice(hand, hero), action: action.id,
  });
  // The hero's line in the same shape as hand.decisions, played as the balanced profile: what a
  // reasonable opponent would put the hero on (the "perceived range", pre-act-questions.js).
  const context = { ...decisionContext(hand, hero), profile: 'gto' };
  const result = action.id === 'fold' || action.id === 'check' || action.id === 'call'
    ? act(hand, hero.position, action.id, 0, onFrame)
    : act(hand, hero.position, 'raise', action.id === 'all-in' ? hero.stack + hero.committed : round2(hero.committed + action.size), onFrame);
  const entry = hand.log.slice(context.logIndex).find((e) => e.position === hero.position && ACTION_KIND[e.type]);
  if (entry) (hand.heroLine ??= []).push({ ...context, kind: ACTION_KIND[entry.type], label: entry.label, amount: entry.amount });
  return result;
}

export function applyHeroActionFrames(hand, action) {
  const frames = [];
  applyHeroAction(hand, action, frameRecorder(hand, frames));
  return frames;
}

/** Plain snapshot of the table for rendering and playback. */
export function snapshot(hand) {
  return {
    id: hand.id,
    players: hand.players,
    street: hand.street,
    board: [...hand.board],
    pot: hand.pot,
    potTotal: potTotal(hand),
    toAct: hand.queue[0] ?? null,
    complete: hand.complete,
    winners: [...hand.winners],
    showdown: hand.showdown ? hand.showdown.map((x) => ({ ...x })) : null,
    seats: hand.seats.map((s) => ({
      position: s.position, isHero: s.isHero, profile: s.profile, stack: s.stack, committed: s.committed,
      folded: s.folded, allIn: s.allIn, lastAction: s.lastAction ? { ...s.lastAction } : null, cards: [...s.cards],
    })),
  };
}
