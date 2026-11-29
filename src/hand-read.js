// "What you beat and what beats you": the hero's hand against every hand in the opponent's range
// at the decision, grouped into ahead / close / behind, with the kinds of hands in each group.
// Shown after acting in place of generic pros and cons.
import { DECK } from './game.js';
import { createRng, evaluateHand, postflopStrength } from './simulation.js';

const RANK_ORDER = '23456789TJQKA';
const rv = (card) => RANK_ORDER.indexOf(card[0]) + 2;
const AHEAD = 0.6;
const BEHIND = 0.4;

/** Hero's share of the pot against one opponent hand, running out the missing board cards. */
function equityVsHand(hero, villain, board, rng) {
  const missing = 5 - board.length;
  if (!missing) {
    const h = evaluateHand([...hero, ...board]).score;
    const v = evaluateHand([...villain, ...board]).score;
    return h > v ? 1 : h === v ? 0.5 : 0;
  }
  const deck = DECK.filter((c) => !board.includes(c) && !hero.includes(c) && !villain.includes(c));
  // The turn is enumerated exactly; earlier streets are sampled (enough for three wide groups).
  const runouts = missing === 1 ? deck.map((c) => [c]) : Array.from({ length: missing === 2 ? 10 : 8 }, () => {
    const pool = [...deck];
    return Array.from({ length: missing }, () => pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  });
  let won = 0;
  for (const extra of runouts) {
    const full = [...board, ...extra];
    const h = evaluateHand([...hero, ...full]).score;
    const v = evaluateHand([...villain, ...full]).score;
    won += h > v ? 1 : h === v ? 0.5 : 0;
  }
  return won / runouts.length;
}

/**
 * Opponent hand kinds named against your own: when they hold the same kind of hand as you, the
 * ones that beat you are "higher" and the ones you beat are "lower" ("higher underpairs" with 77
 * on a Q-6-5 board, rather than just "underpairs", which is what you have too).
 */
export function relativeKinds(kinds, side, heroKind) {
  if (!heroKind || !side) return kinds;
  return kinds.map((k) => (k === heroKind ? `${side === 'behind' ? 'higher' : 'lower'} ${k}` : k));
}

/** A short plural name for the kind of hand an opponent combo is, on this board (or preflop). */
export function handKind(cards, board) {
  if (board.length < 3) {
    const [a, b] = [...cards].sort((x, y) => rv(y) - rv(x));
    const suited = a[1] === b[1];
    if (a[0] === b[0]) return rv(a) >= 10 ? 'big pairs' : 'small pairs';
    if (a[0] === 'A') return suited ? 'suited aces' : 'offsuit aces';
    if (rv(b) >= 10) return suited ? 'suited broadways' : 'offsuit broadways';
    if (suited && rv(a) - rv(b) <= 2) return 'suited connectors';
    return suited ? 'other suited hands' : 'other offsuit hands';
  }
  const made = evaluateHand([...cards, ...board]);
  const boardMade = new Set(board.map((c) => c[0])).size < board.length ? 1 : 0; // 1 when the board is paired
  switch (made.category) {
    case 8: case 7: return 'quads or better';
    case 6: return 'full houses';
    case 5: return 'flushes';
    case 4: return 'straights';
    case 3: return cards[0][0] === cards[1][0] ? 'sets' : 'trips';
    // On a paired board, "two pair" is really one pair of the player's own.
    case 2: return boardMade >= 1 ? 'pairs' : 'two pair';
    case 1: {
      if (boardMade >= 1 && !cards.some((c) => board.some((b) => b[0] === c[0])) && cards[0][0] !== cards[1][0]) {
        return postflopStrength(cards, board).draw ? 'draws' : 'no pair';
      }
      const top = Math.max(...board.map(rv));
      if (cards[0][0] === cards[1][0]) return rv(cards[0]) > top ? 'overpairs' : 'underpairs';
      return cards.some((c) => rv(c) === top) ? 'top pair' : 'weaker pairs';
    }
    default: return postflopStrength(cards, board).draw ? 'draws' : 'no pair';
  }
}

function topKinds(list) {
  const total = list.reduce((n, x) => n + x.weight, 0);
  if (!total) return [];
  const by = new Map();
  for (const x of list) by.set(x.kind, (by.get(x.kind) ?? 0) + x.weight);
  return [...by].sort((a, b) => b[1] - a[1]).filter(([, w]) => w / total >= 0.12).slice(0, 2).map(([kind]) => kind);
}

/**
 * The hero's hand against a weighted range: shares (0–1) of the range the hero is ahead of,
 * close with and behind, plus the main kinds of hands in each group. Null for an empty range.
 */
export function rangeRead(heroCards, board, range, { seed = 23 } = {}) {
  const rng = createRng(seed);
  const rows = [];
  for (const { cards, weight } of range) {
    if (cards.some((c) => heroCards.includes(c) || board.includes(c))) continue;
    const eq = equityVsHand(heroCards, cards, board, rng);
    rows.push({ weight, kind: handKind(cards, board), group: eq >= AHEAD ? 'ahead' : eq <= BEHIND ? 'behind' : 'close' });
  }
  const total = rows.reduce((n, x) => n + x.weight, 0);
  if (!total) return null;
  const part = (group) => {
    const list = rows.filter((x) => x.group === group);
    return { share: list.reduce((n, x) => n + x.weight, 0) / total, kinds: topKinds(list) };
  };
  return { ahead: part('ahead'), close: part('close'), behind: part('behind') };
}

/**
 * The one comparison that most supports the strategy's leading action, when it is a moderate or
 * strong shift (the decision factors already test "what if this were different?"). Null otherwise,
 * so the panel only names a deciding factor when one really decided it.
 */
export function decidingFactor(factors, leaderId) {
  // The hero's own cards are left out: "with 2-3 offsuit you would fold" explains nothing.
  const strong = (factors ?? []).filter(({ label, lean }) => label !== 'Hero hand' && lean?.strength >= 2 && lean.actionId === leaderId && lean.reference);
  if (!strong.length) return null;
  return strong.reduce((best, f) => (f.lean.delta > best.lean.delta ? f : best));
}

const RANGE_FACTORS = new Set(['Range advantage', 'Nut advantage', 'Blockers']);

/** A range in a few words: about how many combos, and the main kinds of hands in it on this board. */
export function rangeSummary(range, board) {
  const rows = (range ?? []).filter(({ cards }) => !cards.some((c) => board.includes(c))).map(({ cards, weight }) => ({ weight, kind: handKind(cards, board) }));
  const combos = rows.reduce((n, x) => n + x.weight, 0);
  return combos ? { combos: Math.round(combos), kinds: topKinds(rows) } : null;
}
const kindOf = (id = '') => (id.startsWith('fold') ? 'fold' : id.startsWith('check') ? 'check' : id.startsWith('call') ? 'call' : 'bet');

/**
 * How strong the hero's hand looks at face value: 'strong', 'weak' or 'medium'. Preflop by the
 * Chen-style score's rough bands, postflop by made-hand strength (draws count as medium).
 */
export function handLook(heroCards, board) {
  if (board.length < 3) {
    const [a, b] = heroCards.map(rv).sort((x, y) => y - x);
    const pair = a === b;
    if ((pair && a >= 9) || (a === 14 && b >= 11) || (a >= 13 && b >= 12)) return 'strong';
    if (!pair && a <= 9 && a - b >= 3 && heroCards[0][1] !== heroCards[1][1]) return 'weak';
    return 'medium';
  }
  const { strength, draw } = postflopStrength(heroCards, board);
  if (strength >= 0.6) return 'strong';
  if (strength < 0.3 && !draw) return 'weak';
  return 'medium';
}

/**
 * Whether a spot is worth explaining after the action, and why. Obvious spots stay silent; a full
 * explanation is due when the strategy mixes, when the right play goes against how the hand looks
 * (folding a strong-looking hand, betting or raising a weak one), or when it hinges on the
 * opponent's range (a strong hand that is behind much of their range, a weak one that is ahead, or
 * a range-type factor deciding it). Returns { show, reason } with reason '' | 'mixed' |
 * 'counterintuitive' | 'range'.
 */
export function explanationNeed({ actions = [], factors = [], heroCards = [], board = [], read = null }) {
  const leader = actions.reduce((best, a) => (!best || a.frequency > best.frequency ? a : best), null);
  if (!leader) return { show: false, reason: '' };
  if (leader.frequency < 90) return { show: true, reason: 'mixed' };
  const look = heroCards.length === 2 ? handLook(heroCards, board) : 'medium';
  const kind = kindOf(leader.id);
  if ((look === 'strong' && kind === 'fold') || (look === 'weak' && kind === 'bet')) return { show: true, reason: 'counterintuitive' };
  if (read && ((look === 'strong' && read.behind.share >= 0.45) || (look === 'weak' && read.ahead.share >= 0.6))) {
    return { show: true, reason: 'range' };
  }
  // Any other factor counts too (position, stack depth, board texture, the price, equity
  // realization…), when changing it alone would swing the play hard.
  const factor = decidingFactor(factors, leader.id);
  if (factor && RANGE_FACTORS.has(factor.label)) return { show: true, reason: 'range' };
  if (factor && factor.lean.strength >= 3) return { show: true, reason: 'factor', factor: factor.label };
  return { show: false, reason: '' };
}
