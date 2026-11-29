// Generalized NLHE Cash Game Knowledge Graph + Guided Pattern Curriculum + Personal Delta Engine.
// Maps preflop -> flop -> turn -> river decision trees across Heads-Up and 3-Way pots,
// SRP / 3-Bet / 4-Bet / Blind-vs-Blind structures, positions (IP, OOP, Middle, Blinds),
// short decision cues, and personal comparisons from played and uploaded hands.
import { getBoardTexture, isInPosition, validateSpot } from './game.js';

export const GRAPH_STREETS = Object.freeze([
  { id: 'preflop', label: 'Preflop' },
  { id: 'flop', label: 'Flop' },
  { id: 'turn', label: 'Turn' },
  { id: 'river', label: 'River' },
]);

export const CURRICULUM_CHAPTERS = Object.freeze([
  { id: 'preflop', title: 'Preflop' },
  { id: 'flop', title: 'Flop' },
  { id: 'turn', title: 'Turn' },
  { id: 'river', title: 'River' },
]);

export const GRAPH_FILTERS = Object.freeze({
  players: [
    { id: 'all', label: 'All pots' },
    { id: '2', label: 'Heads-Up' },
    { id: '3', label: '3-Way' },
  ],
  potType: [
    { id: 'all', label: 'All structures' },
    { id: 'srp', label: 'SRP' },
    { id: '3bp', label: '3-Bet Pot' },
    { id: '4bp', label: '4-Bet Pot' },
    { id: 'bvb', label: 'Blind vs Blind' },
  ],
  position: [
    { id: 'all', label: 'All roles' },
    { id: 'ip', label: 'IP' },
    { id: 'oop', label: 'OOP' },
    { id: 'middle', label: 'Middle (3-Way)' },
    { id: 'blinds', label: 'Blinds' },
  ],
});

export const POT_TYPE_LABELS = Object.freeze({
  srp: 'SRP',
  '3bp': '3-Bet Pot',
  '4bp': '4-Bet Pot',
  bvb: 'BvB',
});

export const POSITION_ROLE_LABELS = Object.freeze({
  ip: 'IP',
  oop: 'OOP',
  middle: 'Middle',
  blinds: 'Blinds',
});

// Minimum sample sizes required per street / rarity before claiming a statistically meaningful delta.
export const NODE_MIN_SAMPLES = Object.freeze({
  'pf-rfi': 10,
  'pf-bb-defend': 10,
  'pf-bvb-open': 10,
  'pf-3bet-ip': 10,
  'pf-3way-coldcall': 8,
  'pf-4bet-oop': 8,
  flop: 8,
  turn: 6,
  river: 6,
});

export function minSampleForNode(node) {
  if (!node) return 8;
  return NODE_MIN_SAMPLES[node.id] ?? NODE_MIN_SAMPLES[node.street] ?? 8;
}

/**
 * Exact Wilson Score confidence interval for a binomial proportion (default z = 1.645 -> 90% two-sided / 95% one-sided).
 * Accurate even at small n and boundary proportions (0% or 100%). Returns percentages [low, high] in [0, 100].
 */
export function wilsonInterval(pct, n, z = 1.645) {
  if (!n || n <= 0 || pct == null) return { low: 0, high: 100 };
  const p = Math.max(0, Math.min(1, pct / 100));
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return {
    low: Math.round(Math.max(0, center - margin) * 1000) / 10,
    high: Math.round(Math.min(1, center + margin) * 1000) / 10,
  };
}

export const GRAPH_NODES = Object.freeze([
  // ---------------- CHAPTER 1: PREFLOP ----------------
  {
    id: 'pf-rfi',
    chapter: 'preflop',
    street: 'preflop',
    title: "Opening first in",
    cue: "With fewer players left to act, more hands can profitably open.",
    playersInPot: 2,
    potType: 'srp',
    positionRole: 'ip',
    matchup: 'Cutoff',
    actionHistory: ["Folds to cutoff"],
    typicalMix: [
      { label: 'Raise 2.5 BB', pct: 28, tone: 'bet' },
      { label: 'Fold', pct: 72, tone: 'fold' },
    ],
    spot: {
      mode: 'preflop', street: 'preflop', spotType: 'rfi', players: 6,
      heroPosition: 'CO', opponentPosition: 'BB', heroCards: ['Ad', '5d'],
      board: [], pot: 1.5, toCall: 1, invested: 0, betSizes: [33, 75],
      heroRange: 'balanced', opponentRange: 'balanced',
    },
  },
  {
    id: 'pf-bb-defend',
    chapter: 'preflop',
    street: 'preflop',
    title: "Big blind facing a button open",
    cue: "The posted blind improves your price. Playing out of position still makes some weak hands lose money.",
    playersInPot: 2,
    potType: 'srp',
    positionRole: 'blinds',
    matchup: 'BB vs BTN',
    actionHistory: ["Button opens","Small blind folds"],
    typicalMix: [
      { label: 'Call', pct: 44, tone: 'call' },
      { label: '3-Bet 11 BB', pct: 13, tone: 'raise' },
      { label: 'Fold', pct: 43, tone: 'fold' },
    ],
    spot: {
      mode: 'preflop', street: 'preflop', spotType: 'blind-defense', players: 6,
      heroPosition: 'BB', opponentPosition: 'BTN', heroCards: ['Jh', '9h'],
      board: [], pot: 4, toCall: 1.5, invested: 1, betSizes: [33, 75],
      heroRange: 'wide', opponentRange: 'wide',
    },
  },
  {
    id: 'pf-bvb-open',
    chapter: 'preflop',
    street: 'preflop',
    title: "Small blind first in",
    cue: "Only the big blind is left to act. The cost of playing out of position still matters when choosing whether to raise or complete.",
    playersInPot: 2,
    potType: 'bvb',
    positionRole: 'blinds',
    matchup: 'SB vs BB',
    actionHistory: ["Folds to small blind"],
    typicalMix: [
      { label: 'Raise 3 BB', pct: 46, tone: 'bet' },
      { label: 'Limp', pct: 12, tone: 'call' },
      { label: 'Fold', pct: 42, tone: 'fold' },
    ],
    spot: {
      mode: 'preflop', street: 'preflop', spotType: 'rfi', players: 6,
      heroPosition: 'SB', opponentPosition: 'BB', heroCards: ['Ks', '9s'],
      board: [], pot: 1.5, toCall: 0.5, invested: 0.5, betSizes: [33, 75],
      heroRange: 'wide', opponentRange: 'wide',
    },
  },
  {
    id: 'pf-3bet-ip',
    chapter: 'preflop',
    street: 'preflop',
    title: "Button facing a cutoff open",
    cue: "A 3-bet can win the pot now or build it in position. Calling leaves both blinds free to enter or squeeze.",
    playersInPot: 2,
    potType: '3bp',
    positionRole: 'ip',
    matchup: 'BTN vs CO',
    actionHistory: ["Cutoff opens"],
    typicalMix: [
      { label: '3-Bet 7.5 BB', pct: 14, tone: 'raise' },
      { label: 'Call', pct: 9, tone: 'call' },
      { label: 'Fold', pct: 77, tone: 'fold' },
    ],
    spot: {
      mode: 'preflop', street: 'preflop', spotType: 'three-bet', players: 6,
      heroPosition: 'BTN', opponentPosition: 'CO', heroCards: ['Ah', '5h'],
      board: [], pot: 4, toCall: 2.5, invested: 0, betSizes: [33, 75],
      heroRange: 'polarized', opponentRange: 'balanced',
    },
  },
  {
    id: 'pf-3way-coldcall',
    chapter: 'preflop',
    street: 'preflop',
    title: "Big blind facing a raise and a call",
    cue: "The extra caller improves your price and gives you another range to beat. That changes which hands can call or squeeze.",
    playersInPot: 3,
    potType: 'srp',
    positionRole: 'blinds',
    matchup: 'BB vs CO + BTN',
    actionHistory: ["Cutoff opens","Button calls","Small blind folds"],
    typicalMix: [
      { label: 'Call (3-Way)', pct: 34, tone: 'call' },
      { label: 'Squeeze 13 BB', pct: 11, tone: 'raise' },
      { label: 'Fold', pct: 55, tone: 'fold' },
    ],
    spot: {
      mode: 'preflop', street: 'preflop', spotType: 'blind-defense', players: 6,
      heroPosition: 'BB', opponentPosition: 'CO', activePositions: ['CO', 'BTN', 'BB'],
      heroCards: ['8h', '7h'], board: [], pot: 6.5, toCall: 1.5, invested: 1, betSizes: [33, 75],
      heroRange: 'balanced', opponentRange: 'balanced',
    },
  },
  {
    id: 'pf-4bet-oop',
    chapter: 'preflop',
    street: 'preflop',
    title: "Cutoff facing a button 3-bet",
    cue: "A 4-bet leaves less money behind relative to the pot. Compare what can continue against a raise with what stays in when you call.",
    playersInPot: 2,
    potType: '4bp',
    positionRole: 'oop',
    matchup: 'CO vs BTN',
    actionHistory: ["Cutoff opens","Button 3-bets"],
    typicalMix: [
      { label: '4-Bet 22 BB', pct: 18, tone: 'raise' },
      { label: 'Call', pct: 36, tone: 'call' },
      { label: 'Fold', pct: 46, tone: 'fold' },
    ],
    spot: {
      mode: 'preflop', street: 'preflop', spotType: 'four-bet', players: 6,
      heroPosition: 'CO', opponentPosition: 'BTN', heroCards: ['As', 'Kd'],
      board: [], pot: 12, toCall: 5.5, invested: 2.5, betSizes: [25, 50],
      heroRange: 'tight', opponentRange: 'polarized',
    },
  },

  // ---------------- CHAPTER 2: FLOP ----------------
  {
    id: 'fl-srp-hu-dry',
    chapter: 'flop',
    street: 'flop',
    title: "C-betting a dry flop",
    cue: "Fewer draws make checking less costly. A small bet can still get value or deny equity to some weaker hands.",
    playersInPot: 2,
    potType: 'srp',
    positionRole: 'ip',
    matchup: 'CO vs BB',
    actionHistory: ["Cutoff opens","Big blind calls","Big blind checks flop"],
    typicalMix: [
      { label: 'Bet 33%', pct: 64, tone: 'bet' },
      { label: 'Bet 75%', pct: 14, tone: 'bet-lg' },
      { label: 'Check', pct: 22, tone: 'check' },
    ],
    spot: {
      mode: 'postflop', street: 'flop', spotType: 'continuation-bet', players: 6,
      heroPosition: 'CO', opponentPosition: 'BB', heroCards: ['As', 'Qs'],
      board: ['Qd', '7s', '2c'], pot: 6.5, toCall: 0, invested: 2.5, betSizes: [33, 75],
      heroRange: 'balanced', opponentRange: 'balanced',
    },
  },
  {
    id: 'fl-srp-hu-wet',
    chapter: 'flop',
    street: 'flop',
    title: "C-betting a connected flop",
    cue: "Both ranges can have strong hands and draws. Look at which hands will call a bet and which can check-raise.",
    playersInPot: 2,
    potType: 'srp',
    positionRole: 'ip',
    matchup: 'BTN vs BB',
    actionHistory: ["Button opens","Big blind calls","Big blind checks flop"],
    typicalMix: [
      { label: 'Check', pct: 56, tone: 'check' },
      { label: 'Bet 75%', pct: 32, tone: 'bet-lg' },
      { label: 'Bet 33%', pct: 12, tone: 'bet' },
    ],
    spot: {
      mode: 'postflop', street: 'flop', spotType: 'continuation-bet', players: 6,
      heroPosition: 'BTN', opponentPosition: 'BB', heroCards: ['As', 'Jh'],
      board: ['Jd', 'Td', '9c'], pot: 5.5, toCall: 0, invested: 2.5, betSizes: [33, 75],
      heroRange: 'wide', opponentRange: 'wide',
    },
  },
  {
    id: 'fl-srp-hu-xr',
    chapter: 'flop',
    street: 'flop',
    title: "Big blind facing a flop c-bet",
    cue: "Compare the value of calling a draw with what a check-raise gains from folds or calls by worse draws.",
    playersInPot: 2,
    potType: 'srp',
    positionRole: 'oop',
    matchup: 'BB vs BTN',
    actionHistory: ["Button opens","Big blind calls","Big blind checks flop","Button bets"],
    typicalMix: [
      { label: 'Call', pct: 54, tone: 'call' },
      { label: 'Check-Raise', pct: 22, tone: 'raise' },
      { label: 'Fold', pct: 24, tone: 'fold' },
    ],
    spot: {
      mode: 'postflop', street: 'flop', spotType: 'facing-cbet', players: 6,
      heroPosition: 'BB', opponentPosition: 'BTN', heroCards: ['7h', '4h'],
      board: ['8h', '6s', '5h'], pot: 7.5, toCall: 2, invested: 2.5, betSizes: [33, 75],
      heroRange: 'wide', opponentRange: 'wide',
    },
  },
  {
    id: 'fl-srp-3way-cbet',
    chapter: 'flop',
    street: 'flop',
    title: "C-betting three-way",
    cue: "A bluff has to get through both opponents, and a value bet needs worse hands that can call.",
    playersInPot: 3,
    potType: 'srp',
    positionRole: 'oop',
    matchup: 'CO vs BTN + BB',
    actionHistory: ["Cutoff opens","Button and big blind call","Big blind checks flop"],
    typicalMix: [
      { label: 'Check', pct: 64, tone: 'check' },
      { label: 'Bet 33%', pct: 28, tone: 'bet' },
      { label: 'Bet 75%', pct: 8, tone: 'bet-lg' },
    ],
    spot: {
      mode: 'postflop', street: 'flop', spotType: 'continuation-bet', players: 6,
      heroPosition: 'CO', opponentPosition: 'BTN', activePositions: ['CO', 'BTN', 'BB'],
      heroCards: ['Ks', 'Jd'], board: ['Kd', '8s', '4c'], pot: 8, toCall: 0, invested: 2.5, betSizes: [33, 66],
      heroRange: 'balanced', opponentRange: 'balanced',
    },
  },
  {
    id: 'fl-srp-3way-middle',
    chapter: 'flop',
    street: 'flop',
    title: "Facing a bet with a player behind",
    cue: "Calling leaves the big blind free to call or raise. That changes the value of continuing with a marginal hand.",
    playersInPot: 3,
    potType: 'srp',
    positionRole: 'middle',
    matchup: 'BTN vs CO and BB',
    actionHistory: ["Cutoff opens","Button and big blind call","Big blind checks flop","Cutoff bets"],
    typicalMix: [
      { label: 'Fold', pct: 52, tone: 'fold' },
      { label: 'Call', pct: 39, tone: 'call' },
      { label: 'Raise', pct: 9, tone: 'raise' },
    ],
    spot: {
      mode: 'postflop', street: 'flop', spotType: 'facing-cbet', players: 6,
      heroPosition: 'BTN', opponentPosition: 'CO', activePositions: ['CO', 'BTN', 'BB'],
      heroCards: ['Qh', '9h'], board: ['Kc', '9d', '5s'], pot: 11, toCall: 3, invested: 2.5, betSizes: [33, 75],
      heroRange: 'balanced', opponentRange: 'tight',
    },
  },
  {
    id: 'fl-bvb-donk',
    chapter: 'flop',
    street: 'flop',
    title: "Flop play from the small blind",
    cue: "On a low board, think about which blind has more strong combinations and what a lead would accomplish.",
    playersInPot: 2,
    potType: 'bvb',
    positionRole: 'blinds',
    matchup: 'SB vs BB',
    actionHistory: ["Small blind raises","Big blind calls"],
    typicalMix: [
      { label: 'Check', pct: 74, tone: 'check' },
      { label: 'Bet 33%', pct: 18, tone: 'bet' },
      { label: 'Bet 75%', pct: 8, tone: 'bet-lg' },
    ],
    spot: {
      mode: 'postflop', street: 'flop', spotType: 'continuation-bet', players: 6,
      heroPosition: 'SB', opponentPosition: 'BB', heroCards: ['Ah', '7h'],
      board: ['7d', '6c', '4s'], pot: 6, toCall: 0, invested: 3, betSizes: [33, 75],
      heroRange: 'wide', opponentRange: 'wide',
    },
  },
  {
    id: 'fl-3bp-ip-cbet',
    chapter: 'flop',
    street: 'flop',
    title: "C-betting a 3-bet pot",
    cue: "On an ace-high flop, compare how many strong ace-high hands each preflop range brings to the board.",
    playersInPot: 2,
    potType: '3bp',
    positionRole: 'ip',
    matchup: 'BTN vs CO',
    actionHistory: ["Cutoff opens","Button 3-bets","Cutoff calls","Cutoff checks flop"],
    typicalMix: [
      { label: 'Bet 33%', pct: 78, tone: 'bet' },
      { label: 'Check', pct: 17, tone: 'check' },
      { label: 'Bet 66%', pct: 5, tone: 'bet-lg' },
    ],
    spot: {
      mode: 'postflop', street: 'flop', spotType: 'continuation-bet', players: 6,
      heroPosition: 'BTN', opponentPosition: 'CO', heroCards: ['Kd', 'Qd'],
      board: ['As', '9d', '4c'], pot: 17.5, toCall: 0, invested: 8, betSizes: [33, 66],
      heroRange: 'polarized', opponentRange: 'tight',
    },
  },
  {
    id: 'fl-4bp-oop-cbet',
    chapter: 'flop',
    street: 'flop',
    title: "C-betting a 4-bet pot",
    cue: "The pot is already large relative to the stack. Even a small bet can set up a large commitment on a later street.",
    playersInPot: 2,
    potType: '4bp',
    positionRole: 'oop',
    matchup: 'CO vs BTN',
    actionHistory: ["Cutoff 4-bets","Button calls"],
    typicalMix: [
      { label: 'Bet 25%', pct: 68, tone: 'bet' },
      { label: 'Check', pct: 28, tone: 'check' },
      { label: 'All-in', pct: 4, tone: 'raise' },
    ],
    spot: {
      mode: 'postflop', street: 'flop', spotType: 'continuation-bet', players: 6,
      heroPosition: 'CO', opponentPosition: 'BTN', heroCards: ['As', 'Qh'],
      board: ['Ks', '8d', '3c'], pot: 45.5, toCall: 0, invested: 22, betSizes: [25, 50],
      heroRange: 'tight', opponentRange: 'tight',
    },
  },

  // ---------------- CHAPTER 3: TURN ----------------
  {
    id: 'tn-double-barrel',
    chapter: 'turn',
    street: 'turn',
    title: "Betting again on the turn",
    cue: "A turn overcard changes which hands value bet and which can still call. Its effect depends on the ranges after the flop.",
    playersInPot: 2,
    potType: 'srp',
    positionRole: 'ip',
    matchup: 'CO vs BB',
    actionHistory: ["Cutoff opens","Big blind calls","Big blind checks flop","Cutoff bets","Big blind calls","Big blind checks turn"],
    typicalMix: [
      { label: 'Bet 75%', pct: 52, tone: 'bet-lg' },
      { label: 'Check', pct: 34, tone: 'check' },
      { label: 'Bet 33%', pct: 14, tone: 'bet' },
    ],
    spot: {
      mode: 'postflop', street: 'turn', spotType: 'barrel', players: 6,
      heroPosition: 'CO', opponentPosition: 'BB', heroCards: ['As', 'Qs'],
      board: ['Qd', '7s', '2c', 'Ah'], pot: 10.8, toCall: 0, invested: 4.65, betSizes: [33, 75],
      heroRange: 'balanced', opponentRange: 'balanced',
    },
  },
  {
    id: 'tn-delayed-cbet',
    chapter: 'turn',
    street: 'turn',
    title: "Delayed turn c-bet",
    cue: "After the flop checks through, ask which strong hands both players still hold and what the turn changes.",
    playersInPot: 2,
    potType: 'srp',
    positionRole: 'ip',
    matchup: 'BTN vs BB',
    actionHistory: ["Button opens","Big blind calls","Flop checks through","Big blind checks turn"],
    typicalMix: [
      { label: 'Bet 66%', pct: 48, tone: 'bet-lg' },
      { label: 'Check', pct: 38, tone: 'check' },
      { label: 'Bet 33%', pct: 14, tone: 'bet' },
    ],
    spot: {
      mode: 'postflop', street: 'turn', spotType: 'barrel', players: 6,
      heroPosition: 'BTN', opponentPosition: 'BB', heroCards: ['As', 'Jh'],
      board: ['Jd', 'Td', '9c', '2s'], pot: 5.5, toCall: 0, invested: 2.5, betSizes: [33, 75],
      heroRange: 'wide', opponentRange: 'wide',
    },
  },
  {
    id: 'tn-probe-oop',
    chapter: 'turn',
    street: 'turn',
    title: "Turn probe after a checked flop",
    cue: "Lead when the turn gives your range hands that can gain from betting. The preflop raiser can still have strong hands after checking back.",
    playersInPot: 2,
    potType: 'srp',
    positionRole: 'oop',
    matchup: 'BB vs CO',
    actionHistory: ["Cutoff opens","Big blind calls","Flop checks through"],
    typicalMix: [
      { label: 'Bet 66%', pct: 42, tone: 'bet-lg' },
      { label: 'Check', pct: 44, tone: 'check' },
      { label: 'Bet 33%', pct: 14, tone: 'bet' },
    ],
    spot: {
      mode: 'postflop', street: 'turn', spotType: 'barrel', players: 6,
      heroPosition: 'BB', opponentPosition: 'CO', heroCards: ['Jh', '8h'],
      board: ['Qc', '9h', '4s', 'Th'], pot: 6.5, toCall: 0, invested: 2.5, betSizes: [33, 75],
      heroRange: 'wide', opponentRange: 'balanced',
    },
  },
  {
    id: 'tn-xr-barrel',
    chapter: 'turn',
    street: 'turn',
    title: "Turn play after a flop check-raise",
    cue: "Start with the hands that check-raised and the hands that called. The turn can preserve or change their relative strength.",
    playersInPot: 2,
    potType: 'srp',
    positionRole: 'oop',
    matchup: 'BB vs BTN',
    actionHistory: ["Button opens","Big blind calls","Big blind checks flop","Button bets","Big blind raises","Button calls"],
    typicalMix: [
      { label: 'Bet 75%', pct: 54, tone: 'bet-lg' },
      { label: 'Check', pct: 34, tone: 'check' },
      { label: 'Bet 33%', pct: 12, tone: 'bet' },
    ],
    spot: {
      mode: 'postflop', street: 'turn', spotType: 'barrel', players: 6,
      heroPosition: 'BB', opponentPosition: 'BTN', heroCards: ['7h', '4h'],
      board: ['8h', '6s', '5h', '2c'], pot: 21.5, toCall: 0, invested: 10.5, betSizes: [50, 75],
      heroRange: 'polarized', opponentRange: 'balanced',
    },
  },
  {
    id: 'tn-3way-barrel',
    chapter: 'turn',
    street: 'turn',
    title: "Turn play after two flop calls",
    cue: "Two flop calls strengthen the ranges you face. A second bet needs a clear value target or enough fold equity.",
    playersInPot: 3,
    potType: 'srp',
    positionRole: 'oop',
    matchup: 'CO vs BTN + BB',
    actionHistory: ["Cutoff opens","Button and big blind call","Big blind checks flop","Cutoff bets","Both call","Big blind checks turn"],
    typicalMix: [
      { label: 'Check', pct: 58, tone: 'check' },
      { label: 'Bet 66%', pct: 32, tone: 'bet-lg' },
      { label: 'Bet 33%', pct: 10, tone: 'bet' },
    ],
    spot: {
      mode: 'postflop', street: 'turn', spotType: 'barrel', players: 6,
      heroPosition: 'CO', opponentPosition: 'BTN', activePositions: ['CO', 'BTN', 'BB'],
      heroCards: ['As', 'Kc'], board: ['Kd', '8s', '4c', '2h'], pot: 17, toCall: 0, invested: 5.5, betSizes: [33, 66],
      heroRange: 'tight', opponentRange: 'tight',
    },
  },
  {
    id: 'tn-3bp-geo',
    chapter: 'turn',
    street: 'turn',
    title: "Bet sizing across turn and river",
    cue: "Choose a turn size with the remaining river stack in mind. Which hands can pay both bets?",
    playersInPot: 2,
    potType: '3bp',
    positionRole: 'ip',
    matchup: 'BTN vs CO',
    actionHistory: ["Cutoff opens","Button 3-bets","Cutoff calls","Cutoff checks flop","Button bets","Cutoff calls","Cutoff checks turn"],
    typicalMix: [
      { label: 'Bet 66%', pct: 56, tone: 'bet-lg' },
      { label: 'Check', pct: 32, tone: 'check' },
      { label: 'Bet 33%', pct: 12, tone: 'bet' },
    ],
    spot: {
      mode: 'postflop', street: 'turn', spotType: 'barrel', players: 6,
      heroPosition: 'BTN', opponentPosition: 'CO', heroCards: ['Ah', 'Kh'],
      board: ['As', '9d', '4c', '7s'], pot: 29, toCall: 0, invested: 14, betSizes: [33, 75],
      heroRange: 'polarized', opponentRange: 'tight',
    },
  },

  // ---------------- CHAPTER 4: RIVER ----------------
  {
    id: 'rv-bluff-catch',
    chapter: 'river',
    street: 'river',
    title: "River bluff-catching",
    cue: "Compare the price with the value hands and bluffs you face. A useful bluff-catcher blocks value and leaves bluffs available.",
    playersInPot: 2,
    potType: 'srp',
    positionRole: 'ip',
    matchup: 'CO vs BB',
    actionHistory: ["Cutoff opens","Big blind calls","Cutoff bets flop","Big blind calls","Turn checks through","Big blind bets river"],
    typicalMix: [
      { label: 'Call', pct: 58, tone: 'call' },
      { label: 'Fold', pct: 42, tone: 'fold' },
    ],
    spot: {
      mode: 'postflop', street: 'river', spotType: 'bluff-catch', players: 6,
      heroPosition: 'CO', opponentPosition: 'BB', heroCards: ['Ah', 'Qh'],
      board: ['Qd', '7s', '2c', '9s', '3c'], pot: 39, toCall: 17, invested: 13, betSizes: [33, 75],
      heroRange: 'balanced', opponentRange: 'polarized',
    },
  },
  {
    id: 'rv-thin-value',
    chapter: 'river',
    street: 'river',
    title: "River thin value",
    cue: "Name the worse hands that can call before choosing to bet. A larger price can fold out the hands you want to pay.",
    playersInPot: 2,
    potType: 'srp',
    positionRole: 'ip',
    matchup: 'BTN vs BB',
    actionHistory: ["Button opens","Big blind calls","Button bets flop","Big blind calls","Turn checks through","Big blind checks river"],
    typicalMix: [
      { label: 'Check', pct: 52, tone: 'check' },
      { label: 'Bet 33%', pct: 34, tone: 'bet' },
      { label: 'Bet 75%', pct: 14, tone: 'bet-lg' },
    ],
    spot: {
      mode: 'postflop', street: 'river', spotType: 'thin-value', players: 6,
      heroPosition: 'BTN', opponentPosition: 'BB', heroCards: ['As', 'Qh'],
      board: ['Qd', '7s', '2c', '9s', 'Kh'], pot: 22, toCall: 0, invested: 13, betSizes: [33, 75],
      heroRange: 'balanced', opponentRange: 'balanced',
    },
  },
  {
    id: 'rv-3bp-jam',
    chapter: 'river',
    street: 'river',
    title: "River bet sizing in a 3-bet pot",
    cue: "Look at what can call the remaining stack. A bluff benefits from removing calls and leaving folds available.",
    playersInPot: 2,
    potType: '3bp',
    positionRole: 'ip',
    matchup: 'BTN vs CO',
    actionHistory: ["Cutoff opens","Button 3-bets","Cutoff calls","Button bets flop and turn","Cutoff calls both","Cutoff checks river"],
    typicalMix: [
      { label: 'All-in (~95%)', pct: 58, tone: 'raise' },
      { label: 'Check', pct: 42, tone: 'check' },
    ],
    spot: {
      mode: 'postflop', street: 'river', spotType: 'thin-value', players: 6,
      heroPosition: 'BTN', opponentPosition: 'CO', heroCards: ['Ks', 'Qs'],
      board: ['As', '9d', '4c', '7s', '2d'], pot: 68, toCall: 0, invested: 36, betSizes: [50, 100],
      heroRange: 'polarized', opponentRange: 'tight',
    },
  },
  {
    id: 'rv-3way-showdown',
    chapter: 'river',
    street: 'river',
    title: "River value betting three-way",
    cue: "To bet for value, identify the worse hands that can call. Checking can preserve showdown value against two ranges.",
    playersInPot: 3,
    potType: 'srp',
    positionRole: 'ip',
    matchup: 'BTN vs CO + BB',
    actionHistory: ["Cutoff opens","Button and big blind call","Cutoff bets flop","Both call","Turn checks through","Big blind and cutoff check river"],
    typicalMix: [
      { label: 'Check', pct: 48, tone: 'check' },
      { label: 'Bet 50%', pct: 44, tone: 'bet' },
      { label: 'Bet 75%', pct: 8, tone: 'bet-lg' },
    ],
    spot: {
      mode: 'postflop', street: 'river', spotType: 'thin-value', players: 6,
      heroPosition: 'BTN', opponentPosition: 'CO', activePositions: ['CO', 'BTN', 'BB'],
      heroCards: ['Kh', 'Qh'], board: ['Kd', '8s', '4c', '2h', '5s'], pot: 17, toCall: 0, invested: 5.5, betSizes: [33, 66],
      heroRange: 'balanced', opponentRange: 'balanced',
    },
  },
]);

export const GRAPH_EDGES = Object.freeze([
  // Preflop escalations
  { from: 'pf-rfi', to: 'pf-bb-defend', label: 'Folds to BB' },
  { from: 'pf-rfi', to: 'pf-3bet-ip', label: 'BTN faces open' },
  { from: 'pf-rfi', to: 'pf-3way-coldcall', label: 'BTN flats -> BB' },
  { from: 'pf-3bet-ip', to: 'pf-4bet-oop', label: 'CO faces 3-bet' },

  // Preflop -> Flop
  { from: 'pf-rfi', to: 'fl-srp-hu-dry', label: 'BB calls · Dry' },
  { from: 'pf-rfi', to: 'fl-srp-hu-wet', label: 'BB calls · Wet' },
  { from: 'pf-bb-defend', to: 'fl-srp-hu-dry', label: 'BB checks dry' },
  { from: 'pf-bb-defend', to: 'fl-srp-hu-xr', label: 'Low board vs c-bet' },
  { from: 'pf-bvb-open', to: 'fl-bvb-donk', label: 'BB calls · Low flop' },
  { from: 'pf-3way-coldcall', to: 'fl-srp-3way-cbet', label: '3-way · BB checks' },
  { from: 'pf-3way-coldcall', to: 'fl-srp-3way-middle', label: '3-way · CO c-bets' },
  { from: 'pf-3bet-ip', to: 'fl-3bp-ip-cbet', label: 'CO calls 3-bet' },
  { from: 'pf-4bet-oop', to: 'fl-4bp-oop-cbet', label: 'BTN calls 4-bet' },

  // Flop -> Turn
  { from: 'fl-srp-hu-dry', to: 'tn-double-barrel', label: 'C-bet called · A turn' },
  { from: 'fl-srp-hu-dry', to: 'tn-probe-oop', label: 'Flop X -> X' },
  { from: 'fl-srp-hu-wet', to: 'tn-delayed-cbet', label: 'Flop X -> X · BB X' },
  { from: 'fl-srp-hu-wet', to: 'tn-probe-oop', label: 'Flop X -> X · BB leads' },
  { from: 'fl-srp-hu-xr', to: 'tn-xr-barrel', label: 'BTN calls XR' },
  { from: 'fl-bvb-donk', to: 'tn-probe-oop', label: 'Flop X -> X · Lead' },
  { from: 'fl-srp-3way-cbet', to: 'tn-3way-barrel', label: 'BTN + BB call' },
  { from: 'fl-srp-3way-middle', to: 'tn-3way-barrel', label: 'Both defend flop' },
  { from: 'fl-3bp-ip-cbet', to: 'tn-3bp-geo', label: 'CO calls 33%' },
  { from: 'fl-4bp-oop-cbet', to: 'tn-3bp-geo', label: 'Low-SPR turn' },

  // Turn -> River
  { from: 'tn-double-barrel', to: 'rv-bluff-catch', label: 'Check-back · BB leads' },
  { from: 'tn-double-barrel', to: 'rv-thin-value', label: 'BB checks river' },
  { from: 'tn-delayed-cbet', to: 'rv-thin-value', label: 'BB calls · Checks river' },
  { from: 'tn-probe-oop', to: 'rv-bluff-catch', label: 'BB fires river polar' },
  { from: 'tn-xr-barrel', to: 'rv-3bp-jam', label: 'Low-SPR river jam' },
  { from: 'tn-3bp-geo', to: 'rv-3bp-jam', label: 'CO calls 66%' },
  { from: 'tn-3way-barrel', to: 'rv-3way-showdown', label: 'Turn X -> X 3-way' },
]);

const NODE_MAP = new Map(GRAPH_NODES.map((n) => [n.id, n]));
const ORDERED_IDS = GRAPH_NODES.map((n) => n.id);

export function getGraphNode(nodeId) {
  return NODE_MAP.get(nodeId) ?? null;
}

export function getNextPatternId(nodeId) {
  const idx = ORDERED_IDS.indexOf(nodeId);
  return ORDERED_IDS[(idx + 1) % ORDERED_IDS.length];
}

export function getPrevPatternId(nodeId) {
  const idx = ORDERED_IDS.indexOf(nodeId);
  return ORDERED_IDS[(idx - 1 + ORDERED_IDS.length) % ORDERED_IDS.length];
}

export function filterGraph(filters = {}) {
  const players = filters.players ?? 'all';
  const potType = filters.potType ?? 'all';
  const position = filters.position ?? 'all';

  const nodes = GRAPH_NODES.filter((node) => {
    if (players !== 'all' && String(node.playersInPot) !== String(players)) return false;
    if (potType !== 'all' && node.potType !== potType) return false;
    if (position !== 'all' && node.positionRole !== position) return false;
    return true;
  });

  const visibleIds = new Set(nodes.map((n) => n.id));
  const edges = GRAPH_EDGES.filter((edge) => visibleIds.has(edge.from) && visibleIds.has(edge.to));
  return { nodes, edges, visibleIds };
}

export function connectedPath(nodeId, edges = GRAPH_EDGES) {
  const ancestors = new Set();
  const descendants = new Set();
  const activeEdges = new Set();
  if (!nodeId || !NODE_MAP.has(nodeId)) {
    return { ancestors, descendants, activeEdges, parents: [], children: [] };
  }

  const edgeKey = (e) => `${e.from}->${e.to}`;

  const upQueue = [nodeId];
  const visitedUp = new Set([nodeId]);
  while (upQueue.length) {
    const cur = upQueue.shift();
    for (const edge of edges) {
      if (edge.to === cur) {
        activeEdges.add(edgeKey(edge));
        if (!visitedUp.has(edge.from)) {
          visitedUp.add(edge.from);
          ancestors.add(edge.from);
          upQueue.push(edge.from);
        }
      }
    }
  }

  const downQueue = [nodeId];
  const visitedDown = new Set([nodeId]);
  while (downQueue.length) {
    const cur = downQueue.shift();
    for (const edge of edges) {
      if (edge.from === cur) {
        activeEdges.add(edgeKey(edge));
        if (!visitedDown.has(edge.to)) {
          visitedDown.add(edge.to);
          descendants.add(edge.to);
          downQueue.push(edge.to);
        }
      }
    }
  }

  const parents = edges
    .filter((e) => e.to === nodeId)
    .map((e) => ({ node: NODE_MAP.get(e.from), label: e.label }))
    .filter((x) => x.node);

  const children = edges
    .filter((e) => e.from === nodeId)
    .map((e) => ({ node: NODE_MAP.get(e.to), label: e.label }))
    .filter((x) => x.node);

  return { ancestors, descendants, activeEdges, parents, children };
}

// ---------- Personal Decision Graph & Delta Analytics ----------

function gtoBucketsFor(node) {
  let agg = 0;
  let passive = 0;
  let fold = 0;
  for (const item of node.typicalMix) {
    if (item.tone === 'fold') fold += item.pct;
    else if (item.tone === 'call' || item.tone === 'check') passive += item.pct;
    else agg += item.pct;
  }
  const total = agg + passive + fold || 100;
  return {
    agg: Math.round((agg / total) * 100),
    passive: Math.round((passive / total) * 100),
    fold: Math.round((fold / total) * 100),
  };
}

function actionIdToBucket(actionId = '') {
  const id = String(actionId).toLowerCase();
  if (id === 'fold') return 'fold';
  if (id === 'check' || id === 'call' || id === 'limp') return 'passive';
  return 'agg';
}

/** Maps a training-room drill entry (or live spot) to its canonical Knowledge Graph node ID. */
export function classifyDrillToGraphNode(entry = {}) {
  if (entry.graphNodeId && NODE_MAP.has(entry.graphNodeId)) return entry.graphNodeId;
  if (typeof entry.spotId === 'string' && entry.spotId.startsWith('kg-')) {
    const stripped = entry.spotId.slice(3);
    if (NODE_MAP.has(stripped)) return stripped;
  }

  const street = entry.street || 'preflop';
  const pos = entry.position || entry.heroPosition || '';
  const opp = entry.opponentPosition || '';
  const spotType = String(entry.spotType || entry.spotId || '').toLowerCase();
  const toCall = Number(entry.toCall || 0);
  const playersInPot = Number(entry.playersInPot || 2);
  const pot = Number(entry.pot || 0);
  const texture = entry.texture || (Array.isArray(entry.board) && entry.board.length >= 3 ? getBoardTexture(entry.board) : '');
  const isBvb = (pos === 'SB' && opp === 'BB') || (pos === 'BB' && opp === 'SB');
  const heroIp = pos && opp ? isInPosition({ heroPosition: pos, opponentPosition: opp }) : false;

  if (street === 'preflop') {
    if (spotType.includes('four-bet') || spotType.includes('five-bet') || toCall >= 4.5) return 'pf-4bet-oop';
    if (spotType.includes('squeeze') || playersInPot >= 3) return 'pf-3way-coldcall';
    if (isBvb && (spotType === 'rfi' || pos === 'SB')) return 'pf-bvb-open';
    if (spotType.includes('blind-defense') || (pos === 'BB' && toCall > 0)) return 'pf-bb-defend';
    if (spotType.includes('three-bet') || toCall > 1) return 'pf-3bet-ip';
    return 'pf-rfi';
  }

  if (street === 'flop') {
    if (playersInPot >= 3) return toCall > 0 ? 'fl-srp-3way-middle' : 'fl-srp-3way-cbet';
    if (pot >= 34) return 'fl-4bp-oop-cbet';
    if (pot >= 14 && toCall === 0) return 'fl-3bp-ip-cbet';
    if (isBvb && !heroIp && toCall === 0) return 'fl-bvb-donk';
    if (toCall > 0 || spotType.includes('facing')) return 'fl-srp-hu-xr';
    if (texture === 'wet' || texture === 'monotone') return 'fl-srp-hu-wet';
    return 'fl-srp-hu-dry';
  }

  if (street === 'turn') {
    if (playersInPot >= 3) return 'tn-3way-barrel';
    if (pot >= 24) return 'tn-3bp-geo';
    if (spotType.includes('probe') || (!heroIp && toCall === 0 && pot <= 9)) return 'tn-probe-oop';
    if (!heroIp && pot >= 16) return 'tn-xr-barrel';
    if (heroIp && pot <= 7 && toCall === 0) return 'tn-delayed-cbet';
    return 'tn-double-barrel';
  }

  // River
  if (playersInPot >= 3) return 'rv-3way-showdown';
  if (toCall > 0 || spotType.includes('bluff-catch') || spotType.includes('facing')) return 'rv-bluff-catch';
  if (pot >= 42) return 'rv-3bp-jam';
  return 'rv-thin-value';
}

/**
 * Extracts node-level decision observations from a parsed uploaded or simulated hand record.
 * One hand can illuminate multiple connected nodes across Preflop -> Flop -> Turn -> River.
 */
export function classifyHandToGraphEvents(hand = {}) {
  const events = [];
  const pos = hand.heroPosition || '';
  const opp = hand.opponentPosition || '';
  const isBvb = (pos === 'SB' && opp === 'BB') || (pos === 'BB' && opp === 'SB');
  const potBB = Number(hand.potBB || 0);
  const board = Array.isArray(hand.board) ? hand.board : [];
  const texture = board.length >= 3 ? getBoardTexture(board.slice(0, 3)) : '';
  const multiway = Boolean(hand.playersInPot >= 3 || (hand.potBB >= 7.5 && hand.sawFlop && !hand.threeBetAttempt && !hand.foldTo3BetOpp && pos !== 'BB' && potBB < 12));
  const ts = hand.ts || Date.now();

  if (hand.rfiOpp) {
    events.push({
      nodeId: pos === 'SB' ? 'pf-bvb-open' : 'pf-rfi',
      bucket: hand.rfiAttempt ? 'agg' : hand.limp ? 'passive' : 'fold',
      source: 'hand',
      ts,
    });
  }
  if (hand.bbDefendOpp) {
    events.push({
      nodeId: multiway ? 'pf-3way-coldcall' : 'pf-bb-defend',
      bucket: hand.threeBetAttempt ? 'agg' : hand.bbFolded ? 'fold' : 'passive',
      source: 'hand',
      ts,
    });
  } else if (hand.threeBetOpp) {
    events.push({
      nodeId: 'pf-3bet-ip',
      bucket: hand.threeBetAttempt ? 'agg' : hand.vpip ? 'passive' : 'fold',
      source: 'hand',
      ts,
    });
  }
  if (hand.foldTo3BetOpp) {
    events.push({
      nodeId: 'pf-4bet-oop',
      bucket: hand.foldTo3Bet ? 'fold' : 'passive',
      source: 'hand',
      ts,
    });
  }

  if (hand.sawFlop) {
    if (hand.cbetOpp) {
      let flopNode = 'fl-srp-hu-dry';
      if (multiway) flopNode = 'fl-srp-3way-cbet';
      else if (potBB >= 34) flopNode = 'fl-4bp-oop-cbet';
      else if (potBB >= 14) flopNode = 'fl-3bp-ip-cbet';
      else if (isBvb && pos === 'SB') flopNode = 'fl-bvb-donk';
      else if (texture === 'wet' || texture === 'monotone') flopNode = 'fl-srp-hu-wet';
      events.push({
        nodeId: flopNode,
        bucket: hand.cbetAttempt ? 'agg' : 'passive',
        source: 'hand',
        ts,
      });
    } else if (hand.foldToCbetOpp) {
      const flopDefNode = multiway && pos !== 'BB' ? 'fl-srp-3way-middle' : 'fl-srp-hu-xr';
      events.push({
        nodeId: flopDefNode,
        bucket: hand.foldToCbet ? 'fold' : (hand.postflopBetsRaises > 0 ? 'agg' : 'passive'),
        source: 'hand',
        ts,
      });
    }
  }

  if (hand.turnBarrelOpp) {
    const turnNode = multiway ? 'tn-3way-barrel' : potBB >= 24 ? 'tn-3bp-geo' : 'tn-double-barrel';
    events.push({
      nodeId: turnNode,
      bucket: hand.turnBarrelAttempt ? 'agg' : 'passive',
      source: 'hand',
      ts,
    });
  } else if (hand.streetReached === 'turn' && hand.sawFlop && !hand.cbetAttempt && !hand.foldToCbet) {
    const turnNode = pos === 'BB' || pos === 'SB' ? 'tn-probe-oop' : 'tn-delayed-cbet';
    events.push({
      nodeId: turnNode,
      bucket: hand.postflopBetsRaises > 0 ? 'agg' : 'passive',
      source: 'hand',
      ts,
    });
  }

  if (hand.streetReached === 'river') {
    const riverNode = multiway
      ? 'rv-3way-showdown'
      : potBB >= 42
        ? 'rv-3bp-jam'
        : hand.postflopBetsRaises > 0
          ? 'rv-thin-value'
          : 'rv-bluff-catch';
    events.push({
      nodeId: riverNode,
      bucket: hand.postflopBetsRaises > 0 ? 'agg' : hand.wtsd ? 'passive' : 'fold',
      source: 'hand',
      ts,
    });
  }

  return events;
}

function recencyDecayWeight(indexFromOldest, total) {
  const age = Math.max(0, total - 1 - indexFromOldest);
  return Math.max(0.25, Math.pow(0.5, age / 24));
}

function describeDelta(node, heroMix, gtoMix, seen, avgEvLoss, drillCount, minSample) {
  const aggDelta = heroMix.agg - gtoMix.agg;
  const foldDelta = heroMix.fold - gtoMix.fold;
  const passiveDelta = heroMix.passive - gtoMix.passive;

  const canFold = gtoMix.fold > 0 || heroMix.fold > 0;
  const useFold = canFold && Math.abs(foldDelta) >= Math.abs(aggDelta);
  const deltaPp = useFold ? foldDelta : aggDelta;
  const axis = useFold ? 'Fold' : (node.street === 'preflop' ? 'Raise' : 'Bet/Raise');
  const heroVal = heroMix[useFold ? 'fold' : 'agg'];
  const gtoVal = gtoMix[useFold ? 'fold' : 'agg'];

  const ci = wilsonInterval(heroVal, seen, 1.645);
  const ciExcludesGto = gtoVal < ci.low || gtoVal > ci.high;
  const evSignificant = drillCount >= minSample && avgEvLoss >= 0.3;
  const sign = deltaPp > 0 ? '+' : '';
  const absDelta = Math.abs(deltaPp);

  if (ciExcludesGto && absDelta >= 12 || evSignificant) {
    const direction = deltaPp > 0
      ? (useFold ? 'over-folding' : 'over-betting / over-raising')
      : (useFold ? 'over-calling / under-folding' : 'playing too passively');
    const deltaLabel = `${sign}${deltaPp}% ${axis}`;
    const deltaSummary = `Statistically significant (${seen} spots, 90% CI ${Math.round(ci.low)}–${Math.round(ci.high)}% vs ${gtoVal}% GTO): you're ${direction}${drillCount && avgEvLoss >= 0.15 ? ` (−${avgEvLoss.toFixed(2)} BB/spot)` : ''}.`;
    const severity = absDelta + (drillCount ? avgEvLoss * 25 : 0);
    return { axis, deltaPp, deltaLabel, deltaSummary, severity, ci, significant: true, aligned: false, passiveDelta };
  }

  if (absDelta <= 12 && (!drillCount || avgEvLoss < 0.25)) {
    return {
      axis,
      deltaPp,
      deltaLabel: 'Aligned',
      deltaSummary: `Statistically aligned across ${seen} spots (${heroVal}% vs ${gtoVal}% GTO ${axis.toLowerCase()}).`,
      severity: 0,
      ci,
      significant: true,
      aligned: true,
      passiveDelta,
    };
  }

  return {
    axis,
    deltaPp,
    deltaLabel: 'Within noise',
    deltaSummary: `The pattern benchmark is ${gtoVal}%. Your ${seen} spots give a range of ${Math.round(ci.low)}–${Math.round(ci.high)}% at 90% confidence.`,
    severity: 0,
    ci,
    significant: false,
    aligned: false,
    passiveDelta,
  };
}

/**
 * Aggregates live training-room drills + played/uploaded hands into the user's Personal Decision Graph.
 * Enforces per-situation minimum sample sizes and 90% Wilson confidence intervals so we never claim
 * leaks or alignments without statistically significant evidence, while showing exact unlock progress.
 */
export function buildPersonalGraph(drillHistory = [], hands = []) {
  const bucketsByNode = new Map(GRAPH_NODES.map((n) => [n.id, []]));

  for (const hand of hands || []) {
    for (const ev of classifyHandToGraphEvents(hand)) {
      bucketsByNode.get(ev.nodeId)?.push(ev);
    }
  }

  for (const drill of drillHistory || []) {
    const nodeId = classifyDrillToGraphNode(drill);
    bucketsByNode.get(nodeId)?.push({
      nodeId,
      bucket: actionIdToBucket(drill.actionId),
      source: 'drill',
      isGood: drill.grade === 'strong' || drill.actionFreq >= 25,
      evLoss: Math.max(0, Math.abs(Number(drill.evLoss || 0))),
      ts: drill.ts || Date.now(),
    });
  }

  const nodeStats = {};
  let unlockedCount = 0; // seen > 0 (encountered)
  let analyzedCount = 0; // seen >= minSample (statistically ready)
  let collectingCount = 0; // 0 < seen < minSample
  let alignedCount = 0;
  let leakCount = 0;
  let totalObservations = 0;
  const activeLeaks = [];
  const collectingNodes = [];

  for (const node of GRAPH_NODES) {
    const events = bucketsByNode.get(node.id) ?? [];
    const gtoMix = gtoBucketsFor(node);
    const minSample = minSampleForNode(node);
    const seen = events.length;
    const remaining = Math.max(0, minSample - seen);
    const progressPct = Math.min(100, Math.round((seen / minSample) * 100));
    totalObservations += seen;

    if (seen === 0) {
      nodeStats[node.id] = {
        id: node.id,
        seen: 0,
        minSample,
        remaining,
        progressPct: 0,
        drillCount: 0,
        handCount: 0,
        status: 'unseen',
        significant: false,
        gtoMix,
        heroMix: null,
        ci: null,
        deltaPp: 0,
        deltaLabel: `0/${minSample}`,
        deltaSummary: `Unexplored — play ${minSample} spots in this situation to unlock statistically reliable delta analysis.`,
        avgEvLoss: 0,
        accuracy: null,
        severity: 0,
      };
      continue;
    }

    unlockedCount += 1;
    let wAgg = 0;
    let wPassive = 0;
    let wFold = 0;
    let wTotal = 0;
    let drillCount = 0;
    let handCount = 0;
    let wGood = 0;
    let wEvLoss = 0;
    let wDrill = 0;

    events.forEach((ev, idx) => {
      const w = recencyDecayWeight(idx, seen);
      wTotal += w;
      if (ev.bucket === 'agg') wAgg += w;
      else if (ev.bucket === 'fold') wFold += w;
      else wPassive += w;

      if (ev.source === 'drill') {
        drillCount += 1;
        wDrill += w;
        if (ev.isGood) wGood += w;
        wEvLoss += w * (ev.evLoss || 0);
      } else {
        handCount += 1;
      }
    });

    const aggPct = Math.round((wAgg / wTotal) * 100);
    const foldPct = Math.round((wFold / wTotal) * 100);
    const passivePct = Math.max(0, 100 - aggPct - foldPct);
    const heroMix = { agg: aggPct, passive: passivePct, fold: foldPct };
    const accuracy = wDrill > 0 ? Math.round((wGood / wDrill) * 100) : null;
    const avgEvLoss = wDrill > 0 ? Math.round((wEvLoss / wDrill) * 100) / 100 : 0;

    // Gate 1: Insufficient sample -> withhold delta claims honestly and show progress to unlock!
    if (seen < minSample) {
      collectingCount += 1;
      collectingNodes.push({ id: node.id, node, seen, minSample, remaining, progressPct });
      nodeStats[node.id] = {
        id: node.id,
        seen,
        minSample,
        remaining,
        progressPct,
        drillCount,
        handCount,
        status: 'collecting',
        significant: false,
        gtoMix,
        heroMix: null, // Intentionally withheld from verdict claims until statistically significant
        ci: null,
        deltaPp: 0,
        deltaLabel: `${seen}/${minSample} spots`,
        deltaSummary: `Collecting data (${seen} of ${minSample}) — play ${remaining} more ${remaining === 1 ? 'spot' : 'spots'} to unlock reliable delta analysis.`,
        avgEvLoss,
        accuracy,
        severity: 0,
      };
      continue;
    }

    // Gate 2: Sample meets minSample -> evaluate Wilson 90% CI separation from GTO
    analyzedCount += 1;
    const delta = describeDelta(node, heroMix, gtoMix, seen, avgEvLoss, drillCount, minSample);
    const status = delta.significant ? (delta.aligned ? 'mastered' : 'leak') : 'inconclusive';

    if (status === 'leak') {
      leakCount += 1;
      activeLeaks.push({ id: node.id, node, severity: delta.severity, deltaLabel: delta.deltaLabel, deltaSummary: delta.deltaSummary, seen, minSample });
    } else if (status === 'mastered') {
      alignedCount += 1;
    }

    nodeStats[node.id] = {
      id: node.id,
      seen,
      minSample,
      remaining: 0,
      progressPct: 100,
      drillCount,
      handCount,
      status,
      significant: delta.significant,
      gtoMix,
      heroMix,
      ci: delta.ci,
      deltaPp: delta.deltaPp,
      deltaLabel: delta.deltaLabel,
      deltaSummary: delta.deltaSummary,
      avgEvLoss,
      accuracy,
      severity: delta.severity,
    };
  }

  activeLeaks.sort((a, b) => b.severity - a.severity);
  collectingNodes.sort((a, b) => (b.progressPct - a.progressPct) || (a.remaining - b.remaining));
  const closestToUnlock = collectingNodes[0] ?? null;

  const firstUnseen = GRAPH_NODES.find((n) => nodeStats[n.id].status === 'unseen')?.id ?? GRAPH_NODES[0].id;
  const recommendedNodeId = activeLeaks[0]?.id ?? closestToUnlock?.id ?? firstUnseen;
  const recommendedReason = activeLeaks[0]
    ? `Review priority (${activeLeaks[0].seen} spots) · ${activeLeaks[0].deltaLabel}`
    : closestToUnlock
      ? `Closest to unlock: ${closestToUnlock.remaining} more ${closestToUnlock.remaining === 1 ? 'spot' : 'spots'} (${closestToUnlock.seen}/${closestToUnlock.minSample})`
      : 'Start here · Pattern 1 of 24';

  return {
    nodeStats,
    unlockedCount,
    analyzedCount,
    collectingCount,
    alignedCount,
    leakCount,
    totalNodes: GRAPH_NODES.length,
    totalObservations,
    topLeaks: activeLeaks.slice(0, 3),
    closestToUnlock,
    recommendedNodeId,
    recommendedReason,
  };
}

/**
 * Builds a fully validated RangeLab spot object from any Knowledge Graph node,
 * scaled safely to the user's configured stack depth (40 / 100 / 200 BB).
 */
export function buildSpotFromGraphNode(nodeId, stackDepth = 100) {
  const node = NODE_MAP.get(nodeId);
  if (!node) throw new RangeError(`Unknown knowledge graph node: ${nodeId}`);

  const depth = Math.max(20, Math.min(500, Number(stackDepth) || 100));
  const spec = node.spot;
  const scale = depth < 60 ? Math.max(0.45, depth / 100) : 1;
  const invested = Math.min(depth - 1, Math.round((spec.invested ?? 0) * scale * 100) / 100);
  const pot = Math.max(1.5, Math.round(spec.pot * (spec.pot > 20 ? scale : 1) * 100) / 100);
  const effectiveStack = Math.max(1, Math.min(depth, Math.round((depth - invested) * 100) / 100));
  const toCall = Math.min(pot, Math.min(effectiveStack, Math.round((spec.toCall ?? 0) * (spec.toCall > 10 ? scale : 1) * 100) / 100));

  const spot = {
    id: `kg-${node.id}`,
    mode: spec.mode,
    street: spec.street,
    spotType: spec.spotType,
    title: node.title,
    shortLabel: node.title,
    group: `${node.playersInPot === 3 ? '3-Way' : 'Heads-Up'} · ${POT_TYPE_LABELS[node.potType] ?? node.potType}`,
    description: node.actionHistory.join(' · '),
    players: spec.players ?? 6,
    playersInPot: node.playersInPot,
    potType: node.potType,
    activePositions: spec.activePositions ? [...spec.activePositions] : [spec.heroPosition, spec.opponentPosition],
    heroPosition: spec.heroPosition,
    opponentPosition: spec.opponentPosition,
    stackDepth: depth,
    effectiveStack,
    pot,
    toCall,
    betSizes: [...spec.betSizes],
    heroCards: [...spec.heroCards],
    board: [...spec.board],
    heroRange: spec.heroRange ?? 'balanced',
    opponentRange: spec.opponentRange ?? 'balanced',
    heroRangeWeights: {},
    opponentRangeWeights: {},
    texture: getBoardTexture(spec.board),
    spr: effectiveStack / pot,
    history: [],
    complete: false,
    roundComplete: false,
    graphNodeId: node.id,
  };

  validateSpot(spot);
  return spot;
}
