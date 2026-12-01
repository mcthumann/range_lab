// Built-in NLHE cash training charts. The weights are authored approximations for common
// raked games, with stack and price adjustments. They are not imported solver outputs.
import { isInPosition, legalActions, positionsFor, RANGE_HANDS } from './game.js';
import { estimatePreflopShove } from './preflop-shove.js';

const RANKS = 'AKQJT98765432';

export function canonicalHand(cards) {
  if (!Array.isArray(cards) || cards.length < 2) return '72o';
  const r1 = cards[0][0];
  const r2 = cards[1][0];
  const s1 = cards[0][1];
  const s2 = cards[1][1];
  if (r1 === r2) return r1 + r2;
  const i1 = RANKS.indexOf(r1);
  const i2 = RANKS.indexOf(r2);
  const [hi, lo] = i1 < i2 ? [r1, r2] : [r2, r1];
  return `${hi}${lo}${s1 === s2 ? 's' : 'o'}`;
}

/**
 * Expands compact solver range notation (e.g. "22+, A2s+, K9s+, Q9s+, J9s+, T8s+, 98s, 87s, ATo+, KJo+, QJo")
 * into a Map<handClass, weight>. Supports "hand:0.5" mixed frequencies.
 */
function parseRangeSpec(spec) {
  const map = new Map();
  if (!spec) return map;
  for (const rawToken of spec.split(',')) {
    const token = rawToken.trim();
    if (!token) continue;
    const [expr, wStr] = token.split(':');
    const weight = wStr != null ? Math.max(0, Math.min(1, Number(wStr))) : 1;
    const clean = expr.trim();

    if (/^[AKQJT98765432]{2}\+$/.test(clean) && clean[0] === clean[1]) {
      // Pocket pair plus: e.g. 66+
      const start = RANKS.indexOf(clean[0]);
      for (let i = 0; i <= start; i += 1) map.set(RANKS[i] + RANKS[i], weight);
    } else if (/^[AKQJT98765432]{2}-[AKQJT98765432]{2}$/.test(clean) && clean[0] === clean[1]) {
      // Pocket pair range: e.g. 77-22
      const a = RANKS.indexOf(clean[0]);
      const b = RANKS.indexOf(clean[3]);
      for (let i = Math.min(a, b); i <= Math.max(a, b); i += 1) map.set(RANKS[i] + RANKS[i], weight);
    } else if (/^[AKQJT98765432]{2}[so]\+$/.test(clean)) {
      // Suited/offsuit plus: e.g. K9s+ -> K9s..KQs
      const hi = RANKS.indexOf(clean[0]);
      const lo = RANKS.indexOf(clean[1]);
      const suit = clean[2];
      for (let j = hi + 1; j <= lo; j += 1) map.set(`${RANKS[hi]}${RANKS[j]}${suit}`, weight);
    } else if (/^[AKQJT98765432]{2}[so]-[AKQJT98765432]{2}[so]$/.test(clean)) {
      // Suited/offsuit range with same high card: e.g. A5s-A2s
      const hi = RANKS.indexOf(clean[0]);
      const a = RANKS.indexOf(clean[1]);
      const b = RANKS.indexOf(clean[5]);
      const suit = clean[2];
      for (let j = Math.min(a, b); j <= Math.max(a, b); j += 1) map.set(`${RANKS[hi]}${RANKS[j]}${suit}`, weight);
    } else {
      map.set(clean, weight);
    }
  }
  return map;
}

// ---------- 100 BB Cash-Game Opening Estimates (Raked 6-Max & Full-Ring) ----------
const RFI_CHARTS = {
  // 8–10 handed early (~12–15%)
  early9: parseRangeSpec(
    '66+, 55:0.5, ATs+, A5s:0.75, A4s:0.45, KTs+, QTs+, JTs, T9s:0.65, 98s:0.35, AJo+, ATo:0.35, KQo',
  ),
  // 6-max UTG / 9-max LJ (~17–19%)
  utg6: parseRangeSpec(
    '55+, 44:0.6, 33:0.4, 22:0.3, A8s+, A7s:0.8, A6s:0.65, A5s-A4s, A3s:0.6, A2s:0.4, KTs+, K9s:0.6, K8s:0.2, QTs+, Q9s:0.35, J9s+, T9s, 98s:0.7, 87s:0.45, 76s:0.25, ATo+, KQo, KJo:0.6, QJo:0.2',
  ),
  // 6-max HJ (~22% at 100 BB).
  hj: parseRangeSpec(
    '33+, 22:0.6, A2s+, K8s+, K7s:0.6, K6s:0.3, Q9s+, Q8s:0.55, J9s+, J8s:0.35, T8s+, 98s, 97s:0.4, 87s, 76s:0.75, 65s:0.45, 54s:0.25, A9o:0.75, ATo+, KTo:0.5, KJo+, QJo:0.75, QTo:0.2',
  ),
  // CO (~29% at 100 BB).
  co: parseRangeSpec(
    '22+, A2s+, K5s+, K4s:0.4, K3s:0.25, Q8s+, Q7s:0.4, J8s+, J7s:0.3, T8s+, T7s:0.3, 97s+, 86s:0.6, 87s, 76s, 75s:0.4, 65s, 64s:0.3, 54s:0.75, A8o+, A7o:0.35, A5o:0.35, KTo+, K9o:0.3, QTo+, JTo',
  ),
  // BTN (~44–46%)
  btn: parseRangeSpec(
    '22+, A2s+, K2s+, Q3s+, Q2s:0.5, J5s+, J4s:0.4, T6s+, 96s+, 85s+, 75s+, 64s+, 54s, 53s:0.4, 43s:0.35, A4o+, A3o:0.6, A2o:0.45, K8o+, K7o:0.45, Q9o+, Q8o:0.4, J8o+, T8o+, 98o:0.75, 87o:0.35',
  ),
  // SB vs BB (~42% open raise 3 BB)
  sb: parseRangeSpec(
    '22+, A2s+, K2s+, Q4s+, Q3s:0.5, J6s+, T6s+, 96s+, 86s+, 75s+, 65s, 54s, 43s:0.35, A5o+, A4o:0.5, A3o:0.3, K8o+, Q9o+, J9o+, T9o, 98o:0.6',
  ),
  // Heads-up button (also the small blind) opening 2.5 BB: about 80% of hands.
  hu: parseRangeSpec(
    '22+, A2s+, K2s+, Q2s+, J2s+, T2s+, 92s+, 82s+, 72s+, 62s+, 52s+, 42s+, 32s, A2o+, K2o+, Q2o+, J3o+, T5o+, 95o+, 85o+, 74o+, 64o+, 53o+, 43o:0.5, J2o:0.5, T4o:0.4, 94o:0.3, 84o:0.3',
  ),
  // SB BvB optional small-frequency limp/complete hands (low rake)
  sbLimp: parseRangeSpec(
    'K4o-K7o:0.35, Q7o-Q8o:0.35, J7o-J8o:0.3, T7o-T8o:0.3, 97o:0.25, 87o:0.35, 76o:0.3, A2o-A4o:0.3, 64s:0.3, 53s:0.3, Q2s-Q3s:0.3',
  ),
};

// ---------- 100 BB Facing-Open Estimates ----------
// IP vs CO/HJ Open (BTN/CO facing single raise — raked cash 3-bet-or-fold heavy)
const IP_3BET_VS_OPEN = parseRangeSpec(
  'QQ+, JJ:0.85, TT:0.45, AKs, AQs, AJs:0.8, ATs:0.45, A5s:0.85, A4s:0.75, A3s:0.35, KQs, KJs:0.65, KTs:0.4, K9s:0.3, QJs:0.55, QTs:0.35, JTs:0.4, T9s:0.35, 98s:0.3, 87s:0.25, 76s:0.25, AKo, AQo:0.85, AJo:0.45, KQo:0.6',
);
const IP_CALL_VS_OPEN = parseRangeSpec(
  'JJ:0.15, TT:0.55, 99-55, 44:0.9, 33:0.8, 22:0.7, AJs:0.2, ATs:0.55, A9s:0.5, A8s:0.25, KJs:0.35, KTs:0.6, K9s:0.3, QJs:0.45, QTs:0.65, JTs:0.6, J9s:0.4, T9s:0.65, 98s:0.7, 87s:0.65, 76s:0.55, 65s:0.5, 54s:0.35, AQo:0.15, AJo:0.3, KQo:0.25',
);
// IP (HJ/CO/BTN) vs an early-position open: tighter, more flatting, premiums never fold.
const IP_3BET_VS_EARLY = parseRangeSpec(
  'KK+, QQ:0.8, JJ:0.45, TT:0.2, 99:0.1, AKs, AQs:0.65, AJs:0.3, A5s:0.55, A4s:0.35, KQs:0.5, KJs:0.15, QJs:0.1, AKo:0.9, AQo:0.4',
);
const IP_CALL_VS_EARLY = parseRangeSpec(
  'QQ:0.2, JJ:0.55, TT:0.8, 99:0.9, 88-66, 55:0.85, 44:0.7, 33:0.6, 22:0.5, AQs:0.35, AJs:0.7, ATs:0.8, A9s:0.3, A5s:0.2, A4s:0.2, KQs:0.5, KJs:0.75, KTs:0.6, QJs:0.8, QTs:0.5, JTs:0.8, T9s:0.6, 98s:0.45, 87s:0.35, 76s:0.25, AKo:0.1, AQo:0.5, AJo:0.15, KQo:0.25',
);

// SB facing a single open (out of position, mostly 3-bet-or-fold, some flats with pairs and suited broadways).
// Re-raises are sized from the open (about 4x), see reraiseTo() in game.js.
const SB_3BET_VS_EARLY = parseRangeSpec(
  'QQ+, JJ:0.9, TT:0.75, 99:0.6, 88:0.3, 77:0.15, AKs, AQs, AJs:0.8, ATs:0.55, A9s:0.2, A5s:0.65, A4s:0.45, A3s:0.2, KQs:0.85, KJs:0.5, KTs:0.3, QJs:0.35, QTs:0.15, JTs:0.25, T9s:0.1, AKo, AQo:0.7, AJo:0.15, KQo:0.2',
);
const SB_CALL_VS_EARLY = parseRangeSpec(
  'JJ:0.1, TT:0.25, 99:0.35, 88:0.5, 77:0.5, 66:0.45, 55:0.3, 44:0.2, 33:0.1, AJs:0.2, ATs:0.3, A9s:0.2, KQs:0.15, KJs:0.35, KTs:0.3, QJs:0.4, QTs:0.3, JTs:0.45, T9s:0.3, 98s:0.15, AQo:0.2',
);
const SB_3BET_VS_LATE = parseRangeSpec(
  'TT+, 99:0.85, 88:0.7, 77:0.6, 66:0.45, 55:0.4, 44:0.4, 33:0.35, 22:0.3, A9s+, A8s:0.8, A7s:0.6, A6s:0.5, A5s, A4s:0.9, A3s:0.7, A2s:0.55, KTs+, K9s:0.8, K8s:0.45, K7s:0.3, K6s:0.3, K5s:0.25, QTs+, Q9s:0.6, Q8s:0.25, JTs, J9s:0.6, T9s:0.7, T8s:0.35, 98s:0.5, 87s:0.4, 76s:0.35, 65s:0.3, 54s:0.25, AJo+, ATo:0.75, A9o:0.35, A8o:0.15, KQo, KJo:0.8, KTo:0.45, QJo:0.55, QTo:0.2, JTo:0.25',
);
const SB_CALL_VS_LATE = parseRangeSpec(
  '99:0.15, 88:0.3, 77:0.4, 66:0.5, 55:0.5, 44:0.5, 33:0.5, 22:0.5, A8s:0.2, A7s:0.3, A6s:0.3, A3s:0.2, A2s:0.25, K9s:0.2, K8s:0.3, Q9s:0.35, Q8s:0.2, J9s:0.4, J8s:0.2, T9s:0.3, T8s:0.35, 98s:0.4, 97s:0.2, 87s:0.4, 76s:0.35, 65s:0.35, 54s:0.3, ATo:0.15, A9o:0.2, KTo:0.2, QJo:0.25, JTo:0.2',
);

// BB Defense vs Late-Position Open (BTN/CO 2.5 BB open — wide call + polarized 3-bet)
const BB_3BET_VS_LATE = parseRangeSpec(
  'TT+, 99:0.45, AKs, AQs, AJs, ATs:0.7, A5s:0.75, A4s:0.65, A3s:0.45, A2s:0.3, KQs, KJs:0.7, KTs:0.45, K6s:0.35, K5s:0.4, K4s:0.3, QJs:0.55, QTs:0.35, JTs:0.4, T8s:0.3, 97s:0.35, 86s:0.35, 75s:0.4, 64s:0.3, 54s:0.35, AKo, AQo, AJo:0.6, KQo:0.7, KJo:0.25',
);
const BB_CALL_VS_LATE = parseRangeSpec(
  '99:0.55, 88-22, ATs:0.3, A9s-A6s, A5s:0.25, A4s:0.35, A3s:0.55, A2s:0.7, KJs:0.3, KTs:0.55, K9s-K2s, QJs:0.45, QTs:0.65, Q9s-Q4s, Q3s:0.6, Q2s:0.4, JTs:0.6, J9s-J6s, J5s:0.5, T9s-T6s, 98s-96s, 87s-85s, 76s-74s, 65s-64s, 54s:0.65, 53s:0.65, 43s:0.6, AJo:0.4, ATo-A7o, A6o:0.55, A5o:0.65, A4o:0.5, A3o:0.35, KQo:0.3, KJo:0.75, KTo-K9o, K8o:0.45, QJo-Q9o, Q8o:0.35, JTo-J9o, T9o, 98o:0.55, 87o:0.35',
);

// BB Defense vs Early-Position Open (UTG/HJ — tighter!)
const BB_3BET_VS_EARLY = parseRangeSpec(
  'QQ+, JJ:0.45, AKs, AQs:0.75, A5s:0.65, A4s:0.45, KQs:0.55, K5s:0.25, QJs:0.25, JTs:0.25, 76s:0.25, 65s:0.25, AKo, AQo:0.35',
);
const BB_CALL_VS_EARLY = parseRangeSpec(
  'JJ:0.55, TT-22, AQs:0.25, AJs-A6s, A5s:0.35, A4s:0.55, A3s-A2s, KQs:0.45, KJs-K8s, K7s:0.45, QJs:0.75, QTs-Q9s, Q8s:0.35, JTs:0.75, J9s, T9s, T8s:0.5, 98s, 87s, 76s:0.75, 65s:0.75, 54s:0.7, AQo:0.65, AJo, ATo:0.55, KQo, KJo:0.45',
);

// 3-Way Squeeze / Overcall (facing open + flat)
const SQUEEZE_3BET = parseRangeSpec(
  'JJ+, TT:0.5, AKs, AQs, AJs, ATs:0.55, A5s:0.7, A4s:0.5, KQs, KJs:0.6, QJs:0.45, JTs:0.35, AKo, AQo, AJo:0.35, KQo:0.45',
);
const SQUEEZE_CALL = parseRangeSpec(
  'TT:0.5, 99-22, ATs:0.45, A9s-A6s, A5s:0.3, A4s:0.5, A3s-A2s, KJs:0.4, KTs-K8s, QJs:0.55, QTs-Q9s, JTs:0.65, J9s, T9s, T8s:0.55, 98s, 87s, 76s, 65s, 54s, AJo:0.35, KQo:0.3',
);

// Heads-up big blind facing the button's 2.5 BB open: defends about three hands in four.
const BB_3BET_VS_HU = parseRangeSpec(
  '88+, 77:0.6, A9s+, A8s:0.6, A5s-A2s:0.7, KTs+, K9s:0.5, K5s:0.4, QTs+, Q9s:0.4, JTs, J9s:0.4, T9s:0.4, 98s:0.3, 87s:0.3, 76s:0.3, 65s:0.3, ATo+, A9o:0.4, KJo+, KTo:0.3, QJo:0.4',
);
const BB_CALL_VS_HU = parseRangeSpec(
  '77:0.4, 66-22, A8s:0.4, A7s-A6s, A5s-A2s:0.3, K9s:0.5, K8s-K6s, K5s:0.6, K4s-K2s, Q9s:0.6, Q8s-Q2s, J9s:0.6, J8s-J2s, T9s:0.6, T8s-T3s, 98s:0.7, 97s-94s, 87s:0.7, 86s-84s, 76s:0.7, 75s-73s, 65s:0.7, 64s-63s, 54s, 53s, 43s, 42s:0.5, 32s:0.5, A9o:0.6, A8o-A2o, KTo:0.7, K9o-K4o, K3o:0.6, K2o:0.5, QJo:0.6, QTo-Q5o, Q4o:0.5, JTo-J6o, J5o:0.4, T9o-T6o, 98o-96o, 87o-85o, 76o-75o, 65o, 64o:0.5, 54o',
);
// Heads-up button facing the big blind's 3-bet: continues much wider than a ring-game opener.
const FOUR_BET_VS_HU = parseRangeSpec('TT+, 99:0.5, AJs+, A5s:0.6, A4s:0.5, KQs:0.6, AQo+, AJo:0.4, K9s:0.25, Q9s:0.2');
const CALL_VS_3BET_HU = parseRangeSpec(
  '99:0.5, 88-22, ATs, A9s-A6s, A5s:0.4, A4s:0.5, A3s-A2s, KQs:0.4, KJs-K5s, QJs-Q7s, Q9s:0.8, JTs-J7s, T9s-T7s, 98s-96s, 87s-85s, 76s-75s, 65s-64s, 54s, 43s:0.5, AJo:0.6, ATo-A5o, A4o:0.6, A3o:0.4, KQo-K9o, QJo-Q9o, JTo-J9o, T9o, 98o:0.6',
);

// ---------- Exact 100bb Facing 3-Bet (4-Bet / Call / Fold) ----------
const FOUR_BET_VALUE_BLUFF = parseRangeSpec(
  'KK+, QQ:0.75, JJ:0.25, AKs, AQs:0.45, A5s:0.75, A4s:0.55, KQs:0.3, KJs:0.2, AKo:0.85, AQo:0.35, KQo:0.25',
);
const CALL_VS_3BET = parseRangeSpec(
  'QQ:0.25, JJ:0.75, TT-77, 66:0.5, 55:0.3, AQs:0.55, AJs, ATs:0.75, A9s:0.25, A5s:0.25, KQs:0.7, KJs:0.75, KTs:0.55, QJs:0.8, QTs:0.5, JTs:0.8, T9s:0.65, 98s:0.55, 87s:0.45, 76s:0.3, AKo:0.15, AQo:0.55, KQo:0.35',
);

// ---------- Exact 100bb Facing 4-Bet (5-Bet Jam / Call / Fold) ----------
const FIVE_BET_JAM = parseRangeSpec(
  'KK+, QQ:0.55, JJ:0.2, AKs:0.8, AKo:0.65, A5s:0.45, A4s:0.25',
);
const CALL_VS_4BET = parseRangeSpec(
  'QQ:0.45, JJ:0.7, TT:0.55, 99:0.25, AKs:0.2, AQs:0.75, AJs:0.35, KQs:0.45, AKo:0.35',
);

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function rfiChartForSeat(heroPosition, players = 6) {
  if (players === 2 && heroPosition === 'BTN') return RFI_CHARTS.hu;
  if (heroPosition === 'SB') return RFI_CHARTS.sb;
  if (heroPosition === 'BTN') return RFI_CHARTS.btn;
  if (heroPosition === 'CO') return RFI_CHARTS.co;
  if (heroPosition === 'HJ') return RFI_CHARTS.hj;
  const seats = positionsFor(players);
  const idx = seats.indexOf(heroPosition);
  const behind = idx >= 0 ? seats.length - 1 - idx : 5;
  if (behind <= 1) return RFI_CHARTS.btn;
  if (behind === 2) return RFI_CHARTS.btn;
  if (behind === 3) return RFI_CHARTS.co;
  if (behind === 4) return RFI_CHARTS.hj;
  if (behind === 5) return RFI_CHARTS.utg6;
  return RFI_CHARTS.early9;
}

// How late an opener sits, 0 (early position) to 1 (button / small blind): blends the early and late charts.
function openerLateness(pos, players = 6) {
  if (pos === 'BTN' || pos === 'SB') return 1;
  if (pos === 'CO') return 0.8;
  if (pos === 'HJ') return players >= 7 ? 0.3 : 0.5;
  return 0;
}

function blendChart(early, late, lateness, hand) {
  return (early.get(hand) ?? 0) * (1 - lateness) + (late.get(hand) ?? 0) * lateness;
}

/** First-in action weights used by the strategy, table simulation and opening chart. */
export function preflopOpeningMix(hand, position, players = 6, stackDepth = 100) {
  let raise = rfiChartForSeat(position, players).get(hand) ?? 0;
  const high = RANKS.indexOf(hand[0]);
  const suitedConnector = hand.endsWith('s') && Math.abs(high - RANKS.indexOf(hand[1])) <= 2 && high >= 4;
  if (stackDepth <= 50 && suitedConnector) raise = clamp(raise - 0.15, 0, 1);
  if (stackDepth >= 160 && (suitedConnector || (hand.length === 2 && high >= 7))) raise = clamp(raise + 0.12, 0, 1);
  const limp = position === 'SB' ? RFI_CHARTS.sbLimp.get(hand) ?? 0 : 0;
  const call = Math.min(limp, 1 - raise);
  return { raise, call, fold: Math.max(0, 1 - raise - call) };
}

/** Class weights and unblocked range width; live hand counts account for card removal separately. */
export function preflopOpeningRange(position, players = 6, stackDepth = 100) {
  const weights = Object.fromEntries(RANGE_HANDS.map((hand) => [hand, preflopOpeningMix(hand, position, players, stackDepth).raise]));
  const combos = RANGE_HANDS.reduce((sum, hand) => sum + weights[hand] * (hand.length === 2 ? 6 : hand.endsWith('s') ? 4 : 12), 0);
  return { weights, combos, percent: combos / 1326 * 100 };
}

/** BB response to a single open. The price is based on chips owed after posting the blind. */
export function preflopBbDefenseMix(hand, position, players, toCall, pot) {
  if (players === 2) {
    const raise = BB_3BET_VS_HU.get(hand) ?? 0;
    return { raise, call: Math.min(BB_CALL_VS_HU.get(hand) ?? 0, 1 - raise) };
  }
  const late = openerLateness(position, players);
  const raise = blendChart(BB_3BET_VS_EARLY, BB_3BET_VS_LATE, late, hand);
  let call = blendChart(BB_CALL_VS_EARLY, BB_CALL_VS_LATE, late, hand);
  if (toCall / Math.max(0.5, pot + toCall) < 0.22) call *= 1.12;
  return { raise, call: Math.min(call, 1 - raise) };
}

/** Matchup charts for the balanced preflop model in the range explorer. */
export function preflopRangeChart(state, side) {
  if (state.street !== 'preflop' || state[`${side}Range`] !== 'balanced') return null;
  const { players = 6, heroPosition, opponentPosition, stackDepth = 100, spotType, toCall = 0, pot = 1.5 } = state;
  if (side === 'hero' && spotType === 'rfi') {
    const chart = preflopOpeningRange(heroPosition, players, stackDepth);
    return { ...chart, label: `First-in raises · ≈${Math.round(chart.percent)}% of starting combos` };
  }
  if (spotType !== 'blind-defense' || heroPosition !== 'BB' || (state.playersInPot ?? 2) > 2) return null;
  if (side === 'opponent') {
    if (state.opponentProfile && state.opponentProfile !== 'gto') return null;
    const chart = preflopOpeningRange(opponentPosition, players, stackDepth);
    return { ...chart, label: `First-in raises · ≈${Math.round(chart.percent)}% of starting combos` };
  }
  const openSize = Math.round((toCall + (state.heroCommitted ?? 1)) * 100) / 100;
  // Above the reference price, the individual decision applies an additional
  // equity adjustment. A baseline chart cannot represent that custom solve.
  const oversized = toCall / (pot + toCall) > 0.34;
  const weights = Object.fromEntries(RANGE_HANDS.map((hand) => {
    const { raise, call } = preflopBbDefenseMix(hand, opponentPosition, players, toCall, pot);
    return [hand, raise + call];
  }));
  const label = oversized
    ? `Baseline defense vs ${opponentPosition} · standard open`
    : `Continue vs ${opponentPosition} ${openSize} BB open`;
  return { weights, label };
}

function isEarlySeat(pos, players = 6) {
  if (['UTG', 'UTG+1', 'UTG+2', 'MP', 'LJ'].includes(pos)) return true;
  if (pos === 'HJ' && players >= 7) return true;
  return false;
}

/**
 * Returns modeled preflop frequencies and estimated EVs for a legal preflop action set.
 */
export function solvePreflopGto(state, actions = legalActions(state), heroEquity = 0.5) {
  if (!actions.length) return null;
  const hand = canonicalHand(state.heroCards);
  const pot = Math.max(1, state.pot ?? 1.5);
  const toCall = Math.min(state.toCall ?? 0, state.effectiveStack ?? 100);
  const spr = (state.effectiveStack ?? 100) / pot;
  const stackDepth = state.stackDepth ?? 100;
  const players = state.players ?? 6;
  const heroPos = state.heroPosition;
  const oppPos = state.opponentPosition;
  const inPos = isInPosition(state);
  const spotType = String(state.spotType || '').toLowerCase();
  const isRfi = spotType === 'rfi' || (toCall <= 1 && !['three-bet', 'four-bet', 'five-bet', 'blind-defense', 'squeeze'].includes(spotType));
  const is3Way = (state.playersInPot ?? 2) >= 3 || spotType === 'squeeze';
  // The spot type says how many raises came before; only guess from the price when it is missing,
  // so a big single open (e.g. 6 BB) is still treated as facing an open, not a 3-bet.
  const facingOneRaise = ['three-bet', 'blind-defense', 'squeeze'].includes(spotType);
  const is5BetSpot = spotType === 'five-bet' || (!isRfi && !facingOneRaise && spotType !== 'four-bet' && toCall >= 14);
  const is4BetSpot = !is5BetSpot && (spotType === 'four-bet' || (!isRfi && !facingOneRaise && toCall >= 4.5));

  // Target frequencies over canonical buckets: fold, call/check, raise, all-in
  let fFold = 0;
  let fPassive = 0;
  let fRaise = 0;
  let fJam = 0;
  let scenarioTag = 'Preflop';

  if (isRfi) {
    scenarioTag = heroPos === 'SB' ? 'SB vs BB' : players === 2 ? 'Heads-up BTN' : `${heroPos} first in`;
    ({ raise: fRaise, call: fPassive, fold: fFold } = preflopOpeningMix(hand, heroPos, players, stackDepth));

    // If short-stacked (< 14bb), opens become all-in shoves
    if (state.effectiveStack <= 14 && fRaise > 0) {
      fJam = fRaise;
      fRaise = 0;
    }
  } else if (is5BetSpot) {
    scenarioTag = 'Facing a 4-bet';
    let jamW = FIVE_BET_JAM.get(hand) ?? 0;
    let callW = CALL_VS_4BET.get(hand) ?? 0;
    if (stackDepth <= 55) {
      jamW = clamp(jamW + callW * 0.55, 0, 1);
      callW = Math.max(0, callW * 0.45);
    }
    if (jamW + callW > 1) callW = Math.max(0, 1 - jamW);
    fJam = jamW;
    fPassive = callW;
    fFold = Math.max(0, 1 - fJam - fPassive);
  } else if (is4BetSpot) {
    scenarioTag = 'Facing a 3-bet';
    const hu3bet = players === 2;
    let fourBetW = (hu3bet ? FOUR_BET_VS_HU : FOUR_BET_VALUE_BLUFF).get(hand) ?? 0;
    let callW = (hu3bet ? CALL_VS_3BET_HU : CALL_VS_3BET).get(hand) ?? 0;
    // Adjust for price & position: IP calls slightly wider vs 3-bet; OOP 4-bets slightly more polarized
    if (inPos) callW = clamp(callW * 1.12, 0, 1 - fourBetW);
    if (toCall > 9) {
      callW = clamp(callW * 0.8, 0, 1);
    }
    if (stackDepth <= 50) {
      // At 40bb effective, 4-bets are mostly jams
      fJam = fourBetW;
      fRaise = 0;
    } else {
      fRaise = fourBetW;
    }
    if (fRaise + fJam + callW > 1) callW = Math.max(0, 1 - fRaise - fJam);
    fPassive = callW;
    fFold = Math.max(0, 1 - fRaise - fJam - fPassive);
  } else {
    // Facing an open raise (IP 3-bet, BB defense, or 3-way squeeze)
    let r3 = 0;
    let callW = 0;
    if (is3Way) {
      scenarioTag = 'Facing an open and a call';
      r3 = SQUEEZE_3BET.get(hand) ?? 0;
      callW = SQUEEZE_CALL.get(hand) ?? 0;
    } else if (heroPos === 'BB') {
      scenarioTag = players === 2 ? 'Heads-up BB defense' : `BB defense vs ${oppPos}`;
      ({ raise: r3, call: callW } = preflopBbDefenseMix(hand, oppPos, players, toCall, pot));
    } else if (heroPos === 'SB') {
      // Out of position against the opener and the BB still to act: mostly 3-bet or fold.
      scenarioTag = `SB vs ${oppPos} open`;
      const late = openerLateness(oppPos, players);
      r3 = blendChart(SB_3BET_VS_EARLY, SB_3BET_VS_LATE, late, hand);
      callW = blendChart(SB_CALL_VS_EARLY, SB_CALL_VS_LATE, late, hand);
    } else {
      scenarioTag = `${heroPos} vs ${oppPos} open`;
      const late = openerLateness(oppPos, players);
      r3 = blendChart(IP_3BET_VS_EARLY, IP_3BET_VS_OPEN, late, hand);
      callW = blendChart(IP_CALL_VS_EARLY, IP_CALL_VS_OPEN, late, hand);
    }
    // Oversized opens (price worse than about 2:1): hands without the equity to call at that price
    // stop flatting. Standard 2–3 BB opens are below this threshold and use the charts as written.
    const facingPotOdds = toCall / Math.max(0.5, pot + toCall);
    if (!is3Way && facingPotOdds > 0.34) {
      const needed = facingPotOdds / (inPos ? 1 : 0.85);
      if (heroEquity < needed) callW = clamp(callW * (1 - (needed - heroEquity) * 10), 0, 1);
    }
    if (r3 + callW > 1) callW = Math.max(0, 1 - r3);
    if (stackDepth <= 35 && r3 > 0 && hand.length === 2 && RANKS.indexOf(hand[0]) <= 3) {
      fJam = r3;
      fRaise = 0;
    } else {
      fRaise = r3;
    }
    fPassive = callW;
    fFold = Math.max(0, 1 - fRaise - fJam - fPassive);
  }

  // Map bucket weights strictly onto available legal actions
  const rawFreqs = actions.map((a) => {
    if (a.id === 'fold') return fFold;
    if (a.id === 'check' || a.id === 'call') return fPassive;
    if (a.id === 'all-in') return fJam;
    return fRaise; // 'raise' / 'bet-small' / 'bet-large'
  });

  // If check is free (toCall === 0), fold isn't legal anyway; if no raise action exists, push raise mass to jam
  const sumRaw = rawFreqs.reduce((s, v) => s + v, 0);
  if (sumRaw < 1e-6) {
    // Fallback: if all mass was in an unavailable action (e.g., raise unavailable when short-stacked), move to all-in or call
    const jamIdx = actions.findIndex((a) => a.id === 'all-in');
    const passIdx = actions.findIndex((a) => a.id === 'call' || a.id === 'check');
    const foldIdx = actions.findIndex((a) => a.id === 'fold');
    if (fRaise > 0 && jamIdx >= 0) rawFreqs[jamIdx] = fRaise;
    else if (passIdx >= 0) rawFreqs[passIdx] = 1;
    else if (foldIdx >= 0) rawFreqs[foldIdx] = 1;
    else rawFreqs[0] = 1;
  }

  const totalW = rawFreqs.reduce((s, v) => s + v, 0) || 1;
  const pctList = rawFreqs.map((w) => (w / totalW) * 100);
  // Exact rounding to 0.1% summing to 100.0%
  const tenths = pctList.map((p) => Math.floor(p * 10));
  let rem = 1000 - tenths.reduce((s, v) => s + v, 0);
  const order = pctList.map((p, idx) => ({ idx, frac: p * 10 - tenths[idx] })).sort((a, b) => b.frac - a.frac);
  for (let k = 0; k < rem; k += 1) tenths[order[k % order.length].idx] += 1;
  const freqs = tenths.map((t) => round1(t / 10));

  // These reference EVs approximate the chart's ordinary actions. The jam has
  // a separate fold-or-call calculation with its own calling-range assumptions.
  const realization = inPos ? 1.04 : 0.91;
  const potOdds = toCall > 0 ? toCall / (pot + toCall) : 0;
  const edge = heroEquity * realization - (isRfi ? 0.5 : potOdds);
  const bestEv = fFold >= 0.999
    ? 0
    : round2(Math.max(0.02, edge * (pot + Math.max(toCall, 1.5)) * (isRfi ? 1.45 : 1.15)));

  const solvedActions = actions.map((a, idx) => {
    const f = freqs[idx];
    let ev = bestEv;
    if (a.id === 'fold') {
      ev = 0;
    } else if (a.id === 'all-in') {
      const jam = estimatePreflopShove(state, a.size);
      if (jam) return { ...a, frequency: f, ev: round2(jam.ev), evModel: 'preflop-shove', shoveEstimate: jam };
    } else if (f > 0) {
      // Nash indifference: mixed strategies share the equilibrium EV (fold is 0 -> bestEv ~ 0 on threshold mixes)
      ev = fFold > 0 && fFold < 1 ? 0 : bestEv;
    } else {
      // Strictly dominated (0% freq): EV is strictly below equilibrium EV
      const eqGap = Math.max(0.05, Math.abs(edge));
      if (a.id === 'call' && isRfi) {
        // Open-limping sacrifices fold equity & invites squeezes
        ev = round2(bestEv - Math.max(0.18, pot * 0.22));
      } else if (a.id === 'call' || a.id === 'check') {
        ev = round2(Math.min(bestEv - 0.12, heroEquity * realization * (pot + toCall) - toCall));
      } else {
        // 0% raise/3-bet with trash or dominated hand
        ev = round2(bestEv - Math.max(0.22, (a.size ?? pot) * (0.25 + eqGap * 0.5)));
      }
    }
    return { ...a, frequency: f, ev };
  });

  // Put the chart's estimated mixed actions on its reference baseline.
  const hasFoldActive = solvedActions.some((a) => a.id === 'fold' && a.frequency > 0);
  const rawMaxActive = Math.max(...solvedActions.filter((a) => a.frequency > 0 && !a.evModel).map((a) => a.ev), 0);
  const eqEv = hasFoldActive ? 0 : Math.max(0.05, rawMaxActive);
  for (const a of solvedActions) {
    if (a.evModel) continue;
    if (a.id === 'fold') {
      a.ev = 0;
    } else if (a.frequency > 0) {
      a.ev = round2(eqEv);
    } else if (a.ev >= eqEv) {
      a.ev = round2(eqEv - 0.14);
    }
  }

  return {
    actions: solvedActions,
    source: `${scenarioTag} · 169-hand chart estimate`,
    solverMeta: {
      algorithm: 'GTO-169-Chart',
      handClass: hand,
      scenarioTag,
      exploitabilityPct: null,
      iterations: 0,
    },
  };
}
