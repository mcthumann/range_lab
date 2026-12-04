/**
 * @module daily-puzzles
 * Deterministic Daily Poker Puzzle Competition ("The Daily 5") with EV-loss and exact bet-sizing
 * scoring, archive date helpers, and spoiler-free share text.
 *
 * Every UTC date (`YYYY-MM-DD`) produces the exact same 5 solver-verified spots worldwide across
 * five distinct strategic pillars:
 *   1. Preflop Pressure & Sizing (GTOpen 6-max solves + preflop sizing model)
 *   2. Flop Texture & C-Bet Sizing (Precomputed DCFR flop pack)
 *   3. Turn Sizing & Pressure (Live WASM postflop-solver)
 *   4. River Bet Sizing Lab (Live WASM postflop-solver with full 25%–150% size curve)
 *   5. Boss River Decision (Precomputed river drills + live WASM postflop-solver)
 */
import { createSpot, updateSpot } from './game.js';

export const DAILY_EPOCH = '2026-12-01';
export const DAILY_COUNT = 5;
export const MAX_PUZZLE_POINTS = 200;
export const MAX_DAILY_POINTS = DAILY_COUNT * MAX_PUZZLE_POINTS;

export const DAILY_SLOTS = [
  { id: 'preflop', label: 'Preflop', badge: 'Preflop Sizing', difficulty: 'Standard' },
  { id: 'flop', label: 'Flop', badge: 'Flop C-Bet Sizing', difficulty: 'Standard' },
  { id: 'turn', label: 'Turn', badge: 'Turn Pressure', difficulty: 'Hard' },
  { id: 'river-sizing', label: 'River', badge: 'Bet Sizing Lab', difficulty: 'Hard' },
  { id: 'river-boss', label: 'Final spot', badge: 'Boss River', difficulty: 'Boss' },
];

/**
 * Curated bank of 35 solver-verified spots (7 per slot).
 * Briefs intentionally describe the situation and betting line WITHOUT naming the hero's hand
 * strength or hinting at the optimal play.
 */
export const DAILY_PUZZLE_BANK = [
  // ==================== SLOT 1: PREFLOP PRESSURE & SIZING ====================
  {
    id: 'daily-pf-btn-3bet-a5s',
    slot: 'preflop',
    baseId: 'preflop-btn-three-bet',
    title: 'Button vs. Cutoff Open',
    concept: 'IP 3-Bet Sizing',
    difficulty: 'Standard',
    sizingFocus: true,
    brief: '6-max 100 BB. Cutoff opens to 2.5 BB and it folds to you on the Button. Choose your play and exact size.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 100,
      heroPosition: 'BTN', opponentPosition: 'CO', heroCards: ['Ah', '5h'],
      pot: 4, toCall: 2.5, heroCommitted: 0,
    },
  },
  {
    id: 'daily-pf-co-4bet-ako',
    slot: 'preflop',
    baseId: 'preflop-co-four-bet',
    title: 'Cutoff vs. Button 3-Bet',
    concept: 'OOP 4-Bet Sizing',
    difficulty: 'Hard',
    sizingFocus: true,
    brief: '6-max 100 BB. You opened to 2.5 BB from Cutoff and the Button 3-bets to 7.5 BB. Blinds fold.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 97.5,
      heroPosition: 'CO', opponentPosition: 'BTN', heroCards: ['As', 'Kd'],
      pot: 11.5, toCall: 5, heroCommitted: 2.5,
    },
  },
  {
    id: 'daily-pf-bb-def-j9s',
    slot: 'preflop',
    baseId: 'preflop-bb-defense',
    title: 'Big Blind vs. Button Open',
    concept: 'Blind Defense',
    difficulty: 'Standard',
    sizingFocus: false,
    brief: '6-max 100 BB. Button opens to 2.5 BB, Small Blind folds, action is on you in the Big Blind.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 99,
      heroPosition: 'BB', opponentPosition: 'BTN', heroCards: ['Jh', '9h'],
      pot: 4, toCall: 1.5, heroCommitted: 1,
    },
  },
  {
    id: 'daily-pf-sb-3bet-kqs',
    slot: 'preflop',
    baseId: 'preflop-btn-three-bet',
    title: 'Small Blind vs. Button Open',
    concept: 'OOP 3-Bet Sizing',
    difficulty: 'Hard',
    sizingFocus: true,
    brief: '6-max 100 BB. Button opens to 2.5 BB and action is on you in the Small Blind with Big Blind behind.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 99.5,
      heroPosition: 'SB', opponentPosition: 'BTN', heroCards: ['Ks', 'Qs'],
      pot: 4, toCall: 2, heroCommitted: 0.5,
    },
  },
  {
    id: 'daily-pf-hj-open-a9s',
    slot: 'preflop',
    baseId: 'preflop-co-open',
    title: 'Hijack First In',
    concept: 'RFI Sizing',
    difficulty: 'Standard',
    sizingFocus: true,
    brief: '6-max 100 BB. Under the Gun folds to you in the Hijack. Decide whether to open and pick your exact size.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 100,
      heroPosition: 'HJ', opponentPosition: 'BB', heroCards: ['Ad', '9d'],
      pot: 1.5, toCall: 1, heroCommitted: 0,
    },
  },
  {
    id: 'daily-pf-btn-3bet-kqo',
    slot: 'preflop',
    baseId: 'preflop-btn-three-bet',
    title: 'Button vs. Hijack Open',
    concept: '3-Bet or Call IP',
    difficulty: 'Standard',
    sizingFocus: true,
    brief: '6-max 100 BB. Hijack opens to 2.5 BB, Cutoff folds, action is on you on the Button.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 100,
      heroPosition: 'BTN', opponentPosition: 'HJ', heroCards: ['Kd', 'Qc'],
      pot: 4, toCall: 2.5, heroCommitted: 0,
    },
  },
  {
    id: 'daily-pf-co-4bet-qq',
    slot: 'preflop',
    baseId: 'preflop-co-four-bet',
    title: 'Cutoff vs. Button 3-Bet (Deep)',
    concept: '4-Bet Sizing',
    difficulty: 'Hard',
    sizingFocus: true,
    brief: '6-max 100 BB. You opened to 2.5 BB from Cutoff and the Button 3-bets to 7.5 BB. Action is back on you.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 97.5,
      heroPosition: 'CO', opponentPosition: 'BTN', heroCards: ['Qh', 'Qc'],
      pot: 11.5, toCall: 5, heroCommitted: 2.5,
    },
  },

  // ==================== SLOT 2: FLOP TEXTURE & C-BET SIZING ====================
  // All 7 match precomputed DCFR solves in data/solver-packs/flop-srp-6max-100bb.json.
  {
    id: 'daily-fl-dry-22-big',
    slot: 'flop',
    baseId: 'flop-dry-cbet',
    title: 'Dry Q-High Flop Sizing',
    concept: 'Flop Polarized Sizing',
    difficulty: 'Standard',
    sizingFocus: true,
    brief: '6-max 100 BB SRP. You opened Cutoff, Big Blind called, and Big Blind checks this dry flop to you.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 97.5, pot: 6.5, toCall: 0, heroCommitted: 0,
      heroPosition: 'CO', opponentPosition: 'BB', heroCards: ['2d', '2s'], board: ['Qd', '7s', '2c'],
      betSizes: [33, 75],
    },
  },
  {
    id: 'daily-fl-dry-q4s-chk',
    slot: 'flop',
    baseId: 'flop-dry-cbet',
    title: 'Dry Q-High Check-Back',
    concept: 'Pot Control IP',
    difficulty: 'Standard',
    sizingFocus: false,
    brief: '6-max 100 BB SRP. Cutoff vs. Big Blind. Big Blind checks to you on a rainbow queen-high texture.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 97.5, pot: 6.5, toCall: 0, heroCommitted: 0,
      heroPosition: 'CO', opponentPosition: 'BB', heroCards: ['Qh', '4h'], board: ['Qd', '7s', '2c'],
      betSizes: [33, 75],
    },
  },
  {
    id: 'daily-fl-wet-77-chk',
    slot: 'flop',
    baseId: 'flop-wet-cbet',
    title: 'Connected Flop Discipline',
    concept: 'Wet Board Check-Back',
    difficulty: 'Hard',
    sizingFocus: false,
    brief: '6-max 100 BB SRP. Button vs. Big Blind. Big Blind checks a highly connected board to you.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 97.5, pot: 5.5, toCall: 0, heroCommitted: 0,
      heroPosition: 'BTN', opponentPosition: 'BB', heroCards: ['7h', '7s'], board: ['Jd', 'Td', '9c'],
      betSizes: [33, 75],
    },
  },
  {
    id: 'daily-fl-wet-a3-big',
    slot: 'flop',
    baseId: 'flop-wet-cbet',
    title: 'Connected Flop Pressure',
    concept: 'Flop C-Bet Sizing',
    difficulty: 'Hard',
    sizingFocus: true,
    brief: '6-max 100 BB SRP. Button vs. Big Blind. Big Blind checks this draw-heavy flop to you.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 97.5, pot: 5.5, toCall: 0, heroCommitted: 0,
      heroPosition: 'BTN', opponentPosition: 'BB', heroCards: ['Ad', '3c'], board: ['Jd', 'Td', '9c'],
      betSizes: [33, 75],
    },
  },
  {
    id: 'daily-fl-paired-t3s-small',
    slot: 'flop',
    baseId: 'flop-paired-cbet',
    title: 'Paired Board Small C-Bet',
    concept: 'Small Range Sizing',
    difficulty: 'Standard',
    sizingFocus: true,
    brief: '6-max 100 BB SRP. Button vs. Big Blind. Big Blind checks a low paired flop to you.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 97.5, pot: 5.5, toCall: 0, heroCommitted: 0,
      heroPosition: 'BTN', opponentPosition: 'BB', heroCards: ['Th', '3h'], board: ['8s', '8d', '3c'],
      betSizes: [33, 75],
    },
  },
  {
    id: 'daily-fl-mono-as3c-small',
    slot: 'flop',
    baseId: 'flop-monotone-cbet',
    title: 'Monotone Flop Sizing',
    concept: 'Monotone Small Bet',
    difficulty: 'Hard',
    sizingFocus: true,
    brief: '6-max 100 BB SRP. Button vs. Big Blind. Big Blind checks a single-suit flop to you.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 97.5, pot: 5.5, toCall: 0, heroCommitted: 0,
      heroPosition: 'BTN', opponentPosition: 'BB', heroCards: ['As', '3c'], board: ['Js', '8s', '3s'],
      betSizes: [33, 75],
    },
  },
  {
    id: 'daily-fl-mono-ak-chk',
    slot: 'flop',
    baseId: 'flop-monotone-cbet',
    title: 'Monotone Board Without Suit',
    concept: 'Monotone Check-Back',
    difficulty: 'Standard',
    sizingFocus: false,
    brief: '6-max 100 BB SRP. Button vs. Big Blind. Big Blind checks this all-spade flop to you.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 97.5, pot: 5.5, toCall: 0, heroCommitted: 0,
      heroPosition: 'BTN', opponentPosition: 'BB', heroCards: ['Ac', 'Kd'], board: ['Js', '8s', '3s'],
      betSizes: [33, 75],
    },
  },

  // ==================== SLOT 3: TURN SIZING & PRESSURE ====================
  // Solved live by WASM postflop-solver (heads-up turn subgame).
  {
    id: 'daily-tn-overcard-aqs',
    slot: 'turn',
    baseId: 'turn-overcard-barrel',
    title: 'Ace Overcard Turn Barrel',
    concept: 'Turn Barrel Sizing',
    difficulty: 'Hard',
    sizingFocus: true,
    brief: '6-max 100 BB SRP. Big Blind called your flop c-bet and checks when an Ace arrives on the turn.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 95.35, pot: 10.8, toCall: 0, heroCommitted: 0,
      heroPosition: 'CO', opponentPosition: 'BB', heroCards: ['As', 'Qs'], board: ['Qd', '7s', '2c', 'Ah'],
      betSizes: [33, 75],
    },
  },
  {
    id: 'daily-tn-probe-kqh',
    slot: 'turn',
    baseId: 'turn-draw-probe',
    title: 'Facing a Turn Probe',
    concept: 'Turn Price & Equity',
    difficulty: 'Hard',
    sizingFocus: false,
    brief: '6-max 100 BB SRP. Flop checked through. Big Blind leads 5 BB into 6.5 BB on a coordinated turn.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 97.5, pot: 11.5, toCall: 5, heroCommitted: 0,
      heroPosition: 'CO', opponentPosition: 'BB', heroCards: ['Kh', 'Qh'], board: ['Qc', '9h', '4s', 'Th'],
      betSizes: [33, 75],
    },
  },
  {
    id: 'daily-tn-overcard-kjs',
    slot: 'turn',
    baseId: 'turn-overcard-barrel',
    title: 'Turn Overcard Second Barrel',
    concept: 'Turn Bluff or Give Up',
    difficulty: 'Hard',
    sizingFocus: true,
    brief: '6-max 100 BB SRP. Big Blind called your flop c-bet and checks the Ace turn to you.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 95.35, pot: 10.8, toCall: 0, heroCommitted: 0,
      heroPosition: 'CO', opponentPosition: 'BB', heroCards: ['Ks', 'Js'], board: ['Qd', '7s', '2c', 'Ah'],
      betSizes: [33, 75],
    },
  },
  {
    id: 'daily-tn-brick-set-btn',
    slot: 'turn',
    baseId: 'turn-overcard-barrel',
    title: 'Turn Value on Brick Runout',
    concept: 'Turn Polarized Sizing',
    difficulty: 'Hard',
    sizingFocus: true,
    brief: '6-max 100 BB SRP. Button vs. Big Blind. Big Blind called your flop bet and checks the low brick turn.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 92, pot: 14, toCall: 0, heroCommitted: 0,
      heroPosition: 'BTN', opponentPosition: 'BB', heroCards: ['9h', '9d'], board: ['Ks', '9c', '4d', '2h'],
      betSizes: [33, 75],
    },
  },
  {
    id: 'daily-tn-paired-turn-btn',
    slot: 'turn',
    baseId: 'turn-overcard-barrel',
    title: 'Board Pairs on the Turn',
    concept: 'Turn Sizing vs. Cap',
    difficulty: 'Hard',
    sizingFocus: true,
    brief: '6-max 100 BB SRP. Button vs. Big Blind. The middle card pairs on the turn and Big Blind checks.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 93, pot: 12, toCall: 0, heroCommitted: 0,
      heroPosition: 'BTN', opponentPosition: 'BB', heroCards: ['As', 'Kc'], board: ['Kh', '8d', '3c', '8s'],
      betSizes: [33, 75],
    },
  },
  {
    id: 'daily-tn-probe-flush-ip',
    slot: 'turn',
    baseId: 'turn-draw-probe',
    title: 'Turn Probe on Dynamic Board',
    concept: 'Facing Turn Lead',
    difficulty: 'Hard',
    sizingFocus: true,
    brief: '6-max 100 BB SRP. After a checked flop, Big Blind probes 6 BB into 7.5 BB on a connecting turn.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 96, pot: 13.5, toCall: 6, heroCommitted: 0,
      heroPosition: 'BTN', opponentPosition: 'BB', heroCards: ['Ad', 'Jd'], board: ['Jh', '8d', '3c', 'Td'],
      betSizes: [33, 75],
    },
  },
  {
    id: 'daily-tn-scare-card-co',
    slot: 'turn',
    baseId: 'turn-overcard-barrel',
    title: 'Scare Card Turn Decision',
    concept: 'Turn Pot Control',
    difficulty: 'Hard',
    sizingFocus: false,
    brief: '6-max 100 BB SRP. Cutoff vs. Big Blind. Big Blind called your flop bet and checks when the third spade lands.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 94, pot: 12, toCall: 0, heroCommitted: 0,
      heroPosition: 'CO', opponentPosition: 'BB', heroCards: ['Kc', 'Qd'], board: ['Kd', '9s', '4s', '2s'],
      betSizes: [33, 75],
    },
  },

  // ==================== SLOT 4: RIVER BET SIZING LAB ====================
  // Dedicated exact bet-sizing challenges solved live by WASM postflop-solver (full 25%-150% sizeCurve).
  {
    id: 'daily-rs-thin-aq',
    slot: 'river-sizing',
    baseId: 'river-thin-value',
    title: 'River Thin Value Block Bet',
    concept: 'River Block Sizing (33%)',
    difficulty: 'Hard',
    sizingFocus: true,
    brief: '6-max 100 BB. Cutoff vs. Big Blind. Big Blind checks the King river to you in a 22 BB pot. Dial in the exact size.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 87, pot: 22, toCall: 0, heroCommitted: 0,
      heroPosition: 'CO', opponentPosition: 'BB', heroCards: ['As', 'Qh'], board: ['Qd', '7s', '2c', '9s', 'Kh'],
      betSizes: [33, 75],
    },
  },
  {
    id: 'daily-rs-set-overbet',
    slot: 'river-sizing',
    baseId: 'river-thin-value',
    title: 'River Polarized Value Sizing',
    concept: 'River Pot / Overbet Sizing',
    difficulty: 'Hard',
    sizingFocus: true,
    brief: '6-max 100 BB. Cutoff vs. Big Blind. Big Blind checks a brick river to you in a 24 BB pot. Maximize EV with your sizing.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 76, pot: 24, toCall: 0, heroCommitted: 0,
      heroPosition: 'CO', opponentPosition: 'BB', heroCards: ['7h', '7d'], board: ['Qd', '7s', '2c', '9s', '4h'],
      betSizes: [33, 75],
    },
  },
  {
    id: 'daily-rs-nut-flush-sizing',
    slot: 'river-sizing',
    baseId: 'river-thin-value',
    title: 'Flush River Value Extraction',
    concept: 'River Sizing Geometry',
    difficulty: 'Hard',
    sizingFocus: true,
    brief: '6-max 100 BB. Button vs. Big Blind. The third spade arrives on the river and Big Blind checks an 18 BB pot.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 84, pot: 18, toCall: 0, heroCommitted: 0,
      heroPosition: 'BTN', opponentPosition: 'BB', heroCards: ['As', 'Qs'], board: ['Ks', '8s', '3d', '2c', '5s'],
      betSizes: [33, 75],
    },
  },
  {
    id: 'daily-rs-sdv-check-a4',
    slot: 'river-sizing',
    baseId: 'river-thin-value',
    title: 'Showdown Value vs. Bluff',
    concept: 'River Check Discipline',
    difficulty: 'Hard',
    sizingFocus: false,
    brief: '6-max 100 BB. Cutoff vs. Big Blind. Big Blind checks a dry brick river to you in a 20 BB pot.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 80, pot: 20, toCall: 0, heroCommitted: 0,
      heroPosition: 'CO', opponentPosition: 'BB', heroCards: ['Ah', '4h'], board: ['Kd', '9s', '3c', '2d', '7c'],
      betSizes: [33, 75],
    },
  },
  {
    id: 'daily-rs-thin-j9-btn',
    slot: 'river-sizing',
    baseId: 'river-thin-value',
    title: 'Medium Pair River Sizing',
    concept: 'Thin Value Sizing',
    difficulty: 'Hard',
    sizingFocus: true,
    brief: '6-max 100 BB. Button vs. Big Blind. Big Blind checks the low brick river to you in a 16 BB pot.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 85, pot: 16, toCall: 0, heroCommitted: 0,
      heroPosition: 'BTN', opponentPosition: 'BB', heroCards: ['Jd', '9d'], board: ['Kd', 'Jh', '4c', '2s', '6h'],
      betSizes: [33, 75],
    },
  },
  {
    id: 'daily-rs-as-blocker-bluff',
    slot: 'river-sizing',
    baseId: 'river-thin-value',
    title: 'Nut-Blocker River Pressure',
    concept: 'Blocker Bluff Sizing',
    difficulty: 'Hard',
    sizingFocus: true,
    brief: '6-max 100 BB. Button vs. Big Blind. The third spade lands on the river and Big Blind checks an 18 BB pot.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 84, pot: 18, toCall: 0, heroCommitted: 0,
      heroPosition: 'BTN', opponentPosition: 'BB', heroCards: ['As', '5d'], board: ['Ks', '8s', '3d', '2c', '5s'],
      betSizes: [33, 75],
    },
  },
  {
    id: 'daily-rs-twopair-btn',
    slot: 'river-sizing',
    baseId: 'river-thin-value',
    title: 'River Value Sizing on Safe Card',
    concept: 'River Value Sizing',
    difficulty: 'Hard',
    sizingFocus: true,
    brief: '6-max 100 BB. Button vs. Big Blind. Big Blind checks a clean river to you in a 20 BB pot. Pick your exact size.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 82, pot: 20, toCall: 0, heroCommitted: 0,
      heroPosition: 'BTN', opponentPosition: 'BB', heroCards: ['Kc', 'Jh'], board: ['Kd', 'Jc', '5s', '2h', '4d'],
      betSizes: [33, 75],
    },
  },

  // ==================== SLOT 5: BOSS RIVER DECISION ====================
  // High-EV-swing river spots verified by river-100bb.json & live WASM postflop-solver.
  {
    id: 'daily-boss-jt-fold',
    slot: 'river-boss',
    baseId: 'river-bluff-catch',
    title: 'Facing Polarized River Bet (Spade)',
    concept: 'Disciplined River Fold',
    difficulty: 'Boss',
    sizingFocus: false,
    brief: '6-max 100 BB. Cutoff vs. Big Blind. Big Blind fires 17 BB into 22 BB on a third-spade river.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 87, pot: 39, toCall: 17, heroCommitted: 0,
      heroPosition: 'CO', opponentPosition: 'BB', heroCards: ['Jh', 'Tc'], board: ['Qd', '7s', '2c', '9s', '3s'],
      opponentRange: 'polarized', betSizes: [33, 75],
    },
  },
  {
    id: 'daily-boss-77-raise',
    slot: 'river-boss',
    baseId: 'river-bluff-catch',
    title: 'River Value Raise vs. Polar Lead',
    concept: 'River Raise Sizing',
    difficulty: 'Boss',
    sizingFocus: true,
    brief: '6-max 100 BB. Cutoff vs. Big Blind. Big Blind leads 17 BB into 22 BB on a brick river. Find max EV.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 87, pot: 39, toCall: 17, heroCommitted: 0,
      heroPosition: 'CO', opponentPosition: 'BB', heroCards: ['7h', '7d'], board: ['Qd', '7s', '2c', '9s', '3c'],
      opponentRange: 'polarized', betSizes: [33, 75],
    },
  },
  {
    id: 'daily-boss-aq-vs-block',
    slot: 'river-boss',
    baseId: 'river-bluff-catch',
    title: 'Punishing a River Block Bet',
    concept: 'Raise vs. Block Bet',
    difficulty: 'Boss',
    sizingFocus: true,
    brief: '6-max 100 BB. Cutoff vs. Big Blind. Big Blind leads small (8.5 BB into 22 BB) on a brick river.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 87, pot: 30.5, toCall: 8.5, heroCommitted: 0,
      heroPosition: 'CO', opponentPosition: 'BB', heroCards: ['Ah', 'Qh'], board: ['Qd', '7s', '2c', '9s', '3c'],
      opponentRange: 'polarized', betSizes: [33, 75],
    },
  },
  {
    id: 'daily-boss-q9-jam',
    slot: 'river-boss',
    baseId: 'river-bluff-catch',
    title: 'Big River Raise for Value',
    concept: 'River Value Jam / Raise',
    difficulty: 'Boss',
    sizingFocus: true,
    brief: '6-max 100 BB. Cutoff vs. Big Blind. Big Blind fires 17 BB into 22 BB on a clean river.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 87, pot: 39, toCall: 17, heroCommitted: 0,
      heroPosition: 'CO', opponentPosition: 'BB', heroCards: ['9h', 'Qh'], board: ['Qd', '7s', '2c', '9s', '3c'],
      opponentRange: 'polarized', betSizes: [33, 75],
    },
  },
  {
    id: 'daily-boss-aq-vs-overbet',
    slot: 'river-boss',
    baseId: 'river-bluff-catch',
    title: 'Bluff-Catching a River Overbet',
    concept: 'Facing River Overbet',
    difficulty: 'Boss',
    sizingFocus: false,
    brief: '6-max 100 BB. Cutoff vs. Big Blind. Big Blind overbets 25.5 BB into 22 BB on a brick river.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 87, pot: 47.5, toCall: 25.5, heroCommitted: 0,
      heroPosition: 'CO', opponentPosition: 'BB', heroCards: ['Ah', 'Qh'], board: ['Qd', '7s', '2c', '9s', '3c'],
      opponentRange: 'polarized', betSizes: [33, 75],
    },
  },
  {
    id: 'daily-boss-kq-bluffcatch',
    slot: 'river-boss',
    baseId: 'river-bluff-catch',
    title: 'Top Pair Good Kicker vs. Polar Bet',
    concept: 'Bluff-Catch Discipline',
    difficulty: 'Boss',
    sizingFocus: false,
    brief: '6-max 100 BB. Cutoff vs. Big Blind. Big Blind bets 17 BB into 22 BB on a brick river.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 87, pot: 39, toCall: 17, heroCommitted: 0,
      heroPosition: 'CO', opponentPosition: 'BB', heroCards: ['Kh', 'Qh'], board: ['Qd', '7s', '2c', '9s', '3c'],
      opponentRange: 'polarized', betSizes: [33, 75],
    },
  },
  {
    id: 'daily-boss-aq-flush-card',
    slot: 'river-boss',
    baseId: 'river-bluff-catch',
    title: 'River Call on Flush-Completing Card',
    concept: 'Blocker & Runout Eval',
    difficulty: 'Boss',
    sizingFocus: false,
    brief: '6-max 100 BB. Cutoff vs. Big Blind. Big Blind leads 17 BB into 22 BB when the backdoor spade hits.',
    patch: {
      players: 6, stackDepth: 100, effectiveStack: 87, pot: 39, toCall: 17, heroCommitted: 0,
      heroPosition: 'CO', opponentPosition: 'BB', heroCards: ['Ah', 'Qh'], board: ['Qd', '7s', '2c', '9s', '3s'],
      opponentRange: 'polarized', betSizes: [33, 75],
    },
  },
];

const round2 = (n) => Math.round(n * 100) / 100;

// ---------- the action history that leads to each puzzle ----------
const PREFLOP_ORDER = ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
const POSTFLOP_ORDER = ['SB', 'BB', 'UTG', 'HJ', 'CO', 'BTN'];
const STREETS_AFTER_FLOP = ['flop', 'turn', 'river'];
const STREET_LABEL = { flop: 'Flop', turn: 'Turn', river: 'River' };
const BOARD_SIZE = { flop: 3, turn: 4, river: 5 };

/**
 * The hand so far for a Daily spot, as hand-log entries (the shape simulation.js writes), so the
 * normal History trail can draw it. Preflop follows the positions and the price. Later streets are
 * filled in from the pot: a checked flop when the turn is a probe; otherwise the preflop raiser bets
 * about a third of the pot on the flop and the rest of the pot's growth on the turn, and gets called.
 * The last entry is the opponent's action right before the hero's turn (a check or a bet).
 */
export function dailyActionLog(spot) {
  if (!spot) return [];
  const hero = spot.heroPosition;
  const opp = spot.opponentPosition;
  const log = [];
  const committed = { SB: 0.5, BB: 1 };
  let pot = 1.5;
  let bet = 1;
  let raises = 0;
  const order = (p) => PREFLOP_ORDER.indexOf(p);
  const push = (position, type, label, paid) => {
    pot = round2(pot + paid);
    log.push({ street: 'preflop', position, isHero: position === hero, type, label, amount: round2(paid), pot });
  };
  const fold = (position) => push(position, 'fold', 'Fold', 0);
  const raiseTo = (position, to) => {
    const paid = round2(to - (committed[position] ?? 0));
    committed[position] = to;
    bet = to;
    raises += 1;
    push(position, 'raise', raises === 1 ? `Raise ${to}` : `${raises + 1}-bet ${to}`, paid);
  };
  const call = (position) => {
    const paid = round2(bet - (committed[position] ?? 0));
    committed[position] = bet;
    push(position, 'call', 'Call', paid);
  };
  // Seats after `from` (and before `to`, if given) in preflop order.
  const between = (from, to) => PREFLOP_ORDER.slice(order(from) + 1, to ? order(to) : PREFLOP_ORDER.length);

  if (spot.street === 'preflop') {
    const heroIn = spot.heroCommitted ?? 0;
    if (heroIn > 1 && spot.toCall > 0) {
      // The hero opened and the opponent re-raised; everyone else folds.
      PREFLOP_ORDER.slice(0, order(hero)).forEach(fold);
      raiseTo(hero, heroIn);
      between(hero, opp).forEach(fold);
      raiseTo(opp, round2(heroIn + spot.toCall));
      between(opp).filter((p) => p !== hero).forEach(fold);
    } else if (spot.toCall > 0 && order(opp) < order(hero) && opp !== 'BB') {
      // Facing an open: folds to the raiser, then folds to the hero.
      PREFLOP_ORDER.slice(0, order(opp)).forEach(fold);
      raiseTo(opp, round2(heroIn + spot.toCall));
      between(opp, hero).forEach(fold);
    } else {
      PREFLOP_ORDER.slice(0, order(hero)).forEach(fold);
    }
    return log;
  }

  // Postflop: a single-raised pot, the preflop raiser in position against the caller.
  const ip = POSTFLOP_ORDER.indexOf(hero) > POSTFLOP_ORDER.indexOf(opp) ? hero : opp;
  const oop = ip === hero ? opp : hero;
  const raiser = ip === 'BB' || ip === 'SB' ? oop : ip;
  const caller = raiser === hero ? opp : hero;
  PREFLOP_ORDER.slice(0, order(raiser)).forEach(fold);
  raiseTo(raiser, 2.5);
  between(raiser).filter((p) => p !== caller).forEach(fold);
  call(caller);

  const streets = STREETS_AFTER_FLOP.slice(0, STREETS_AFTER_FLOP.indexOf(spot.street) + 1);
  const facing = spot.toCall > 0;
  const startPot = round2(spot.pot - (facing ? spot.toCall : 0));
  const probe = spot.street === 'turn' && facing;
  let streetPot = spot.street === 'flop' || probe ? startPot : raiser === 'CO' ? 6.5 : 5.5;
  const growth = round2(Math.max(0, startPot - streetPot));
  const earlier = streets.slice(0, -1);
  const flopBet = earlier.length === 2 ? Math.min(Math.round((streetPot / 3) * 20) / 20, round2(growth / 2)) : round2(growth / 2);
  const bets = earlier.length === 2 ? [flopBet, round2(growth / 2 - flopBet)] : earlier.map(() => flopBet);
  const street = (name, steps) => {
    log.push({ street: name, type: 'deal', label: STREET_LABEL[name], cards: spot.board.slice(0, BOARD_SIZE[name]), pot: streetPot });
    let live = streetPot;
    for (const [position, type, amount = 0] of steps) {
      live = round2(live + amount);
      const label = type === 'bet' ? `Bet ${amount}` : type === 'call' ? 'Call' : 'Check';
      log.push({ street: name, position, isHero: position === hero, type, label, amount: round2(amount), pot: live });
    }
    streetPot = live;
  };
  earlier.forEach((name, i) => street(name, bets[i] > 0
    ? [[oop, 'check'], [raiser, 'bet', bets[i]], [caller, 'call', bets[i]]]
    : [[oop, 'check'], [ip, 'check']]));
  street(streets.at(-1), oop === hero ? [] : [[opp, facing ? 'bet' : 'check', facing ? spot.toCall : 0]]);
  return log;
}

/** Today's UTC date formatted as YYYY-MM-DD. */
export function utcDateString(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isValidDateString(str) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(str ?? ''))) return false;
  const parsed = new Date(`${str}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && utcDateString(parsed) === str;
}

/** Shifts a YYYY-MM-DD string by `deltaDays` UTC days. */
export function shiftUtcDate(dateStr, deltaDays) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return utcDateString(d);
}

/** Sequential daily number starting at #1 on DAILY_EPOCH. */
export function dailyNumberForDate(dateStr) {
  const a = Date.UTC(
    Number(DAILY_EPOCH.slice(0, 4)),
    Number(DAILY_EPOCH.slice(5, 7)) - 1,
    Number(DAILY_EPOCH.slice(8, 10)),
  );
  const b = Date.UTC(
    Number(dateStr.slice(0, 4)),
    Number(dateStr.slice(5, 7)) - 1,
    Number(dateStr.slice(8, 10)),
  );
  return Math.max(1, Math.floor((b - a) / 86400000) + 1);
}

/** Deterministic unsigned 32-bit FNV-1a hash. */
function hashString(input) {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Builds a validated RangeLab spot object from a puzzle definition. */
export function buildDailySpot(puzzle) {
  const base = createSpot(puzzle.baseId);
  const spot = updateSpot(base, {
    ...puzzle.patch,
    title: puzzle.title,
    description: puzzle.brief,
  });
  return {
    ...spot,
    ...(Number.isFinite(puzzle.patch.heroCommitted) ? { heroCommitted: puzzle.patch.heroCommitted } : {}),
    dailyPuzzleId: puzzle.id,
    dailySlot: puzzle.slot,
    dailyConcept: puzzle.concept,
    dailyDifficulty: puzzle.difficulty,
    dailySizingFocus: Boolean(puzzle.sizingFocus),
  };
}

/**
 * Deterministic 5-puzzle set for a UTC date (`YYYY-MM-DD`).
 * Uses coprime rotation strides per slot + date-hash tie-breaking so consecutive days never
 * repeat the same slot puzzle back-to-back and combinations stay varied for months.
 */
export function dailySetForDate(dateStr = utcDateString()) {
  const safeDate = isValidDateString(dateStr) ? dateStr : utcDateString();
  const dayNum = dailyNumberForDate(safeDate);
  const dayIndex = dayNum - 1;
  const strides = [1, 2, 3, 4, 5];
  const usedBoards = new Set();

  const puzzles = DAILY_SLOTS.map((slotMeta, slotIdx) => {
    const pool = DAILY_PUZZLE_BANK.filter((p) => p.slot === slotMeta.id);
    const n = pool.length;
    // Rotate through the slot's pool with a per-slot stride + cycle offset so every puzzle appears
    // regularly without consecutive-day repeats, while avoiding duplicate boards in the same day.
    const cycle = Math.floor(dayIndex / n);
    const baseOffset = (dayIndex * strides[slotIdx] + hashString(`${slotMeta.id}:${cycle}`)) % n;
    let chosen = pool[baseOffset];
    for (let probe = 0; probe < n; probe += 1) {
      const candidate = pool[(baseOffset + probe) % n];
      const boardKey = (candidate.patch.board ?? []).join('');
      if (!boardKey || !usedBoards.has(boardKey)) {
        chosen = candidate;
        break;
      }
    }
    const boardKey = (chosen.patch.board ?? []).join('');
    if (boardKey) usedBoards.add(boardKey);
    return {
      ...chosen,
      index: slotIdx,
      slotLabel: slotMeta.label,
      slotBadge: slotMeta.badge,
      spot: buildDailySpot(chosen),
    };
  });

  return {
    date: safeDate,
    number: dayNum,
    puzzles,
  };
}

/**
 * Scores a single Daily puzzle decision (0–200 pts) from both action EV loss AND exact bet sizing.
 *
 * - Right action + best sizing (or right passive/all-in action within 0.04 BB) → 200 pts (🟩)
 * - Right action + fine sizing → 165–188 pts (🟨)
 * - Right action + wrong sizing (Too big / Too small) → capped at ≤ 140 pts (🟨/🟧)
 * - Defensible mix action → 130–185 pts (🟨)
 * - Poor action → capped at ≤ 100 pts (🟥)
 */
export function scoreDailyDecision({
  spot,
  tone,
  actionLoss = 0,
  sizeGraded = false,
  sizeTone = null,
  sizeWord = null,
  sizeLoss = 0,
  chosenSize = null,
  bestSize = null,
} = {}) {
  const pot = Math.max(2, Number(spot?.pot) || 6);
  const aLoss = Math.max(0, round2(Number(actionLoss) || 0));
  const sLoss = sizeGraded ? Math.max(0, round2(Number(sizeLoss) || 0)) : 0;
  const totalLoss = round2(aLoss + sLoss);
  const potScale = Math.max(2.2, pot * 0.14);

  const sizingHit = !sizeGraded || sizeTone === 'good';
  let points;
  if (tone === 'good' && sizingHit && totalLoss <= 0.04) {
    points = MAX_PUZZLE_POINTS;
  } else {
    let raw = Math.round(MAX_PUZZLE_POINTS * Math.exp(-totalLoss / potScale));
    if (tone === 'good' && sizeGraded && sizeTone === 'mixed') {
      raw = Math.min(raw, 186);
      raw = Math.max(raw, 155);
    } else if (tone === 'good' && sizeGraded && sizeTone === 'miss') {
      // Right action, wrong bet sizing: meaningful sizing penalty so sizing truly matters.
      const sizeRatioPenalty = chosenSize && bestSize
        ? Math.min(45, Math.round(Math.abs(Math.log(Math.max(0.5, chosenSize) / Math.max(0.5, bestSize))) * 38))
        : 25;
      raw = Math.min(raw, 145 - Math.round(sizeRatioPenalty * 0.5));
      raw = Math.max(85, raw);
    } else if (tone === 'mixed') {
      raw = Math.min(raw, sizeGraded && sizeTone === 'miss' ? 125 : 180);
      raw = Math.max(105, raw);
    } else if (tone === 'miss') {
      raw = Math.min(raw, 100);
      raw = Math.max(0, raw);
    }
    points = Math.max(0, Math.min(MAX_PUZZLE_POINTS, raw));
  }

  let grade;
  let emoji;
  let label;
  if (tone === 'good' && sizingHit && points >= 190) {
    grade = 'perfect';
    emoji = '🟩';
    label = sizeGraded ? 'Bullseye ★' : 'Spot On';
  } else if (tone === 'good' && sizeGraded && sizeTone === 'miss') {
    grade = 'size-miss';
    emoji = '🟧';
    label = `Right line · ${sizeWord || 'Off size'}`;
  } else if (tone !== 'miss' && points >= 140) {
    grade = 'close';
    emoji = '🟨';
    label = sizeGraded && sizeTone === 'mixed' ? 'Good · Fine size' : 'Close';
  } else {
    grade = 'miss';
    emoji = '🟥';
    label = 'Costly leak';
  }

  return {
    points,
    maxPoints: MAX_PUZZLE_POINTS,
    actionLoss: aLoss,
    sizeLoss: sLoss,
    totalLoss,
    grade,
    emoji,
    label,
    sizeGraded: Boolean(sizeGraded),
    sizeTone,
    sizeWord,
  };
}

/** Summarizes a completed (or partial) daily run. */
export function summarizeDailyRun(entries = []) {
  const list = entries.filter(Boolean);
  const totalPoints = list.reduce((sum, e) => sum + (e.score?.points ?? 0), 0);
  const totalEvLoss = round2(list.reduce((sum, e) => sum + (e.score?.totalLoss ?? 0), 0));
  const actionEvLoss = round2(list.reduce((sum, e) => sum + (e.score?.actionLoss ?? 0), 0));
  const sizingEvLoss = round2(list.reduce((sum, e) => sum + (e.score?.sizeLoss ?? 0), 0));
  const sized = list.filter((e) => e.score?.sizeGraded);
  const sizingBest = sized.filter((e) => e.score?.sizeTone === 'good').length;
  const sizingFine = sized.filter((e) => e.score?.sizeTone === 'mixed').length;
  const perfectCount = list.filter((e) => e.score?.grade === 'perfect').length;
  const emojis = list.map((e) => e.score?.emoji || '⬜').join('');
  return {
    completed: list.length,
    totalPoints,
    maxPoints: MAX_DAILY_POINTS,
    totalEvLoss,
    actionEvLoss,
    sizingEvLoss,
    sizingCount: sized.length,
    sizingBest,
    sizingFine,
    perfectCount,
    emojis,
  };
}

/** Spoiler-free share text for group chats (never reveals cards or answers). */
export function formatDailyShareText({
  number,
  summary,
  rank = null,
  players = null,
  url = 'https://mcthumann.github.io/range_lab/?room=daily',
}) {
  return [
    `♠ RangeLab Daily #${number}`,
    `${summary.emojis}  ${summary.totalPoints}/${summary.maxPoints}${rank ? ` · #${rank} of ${players}` : ''}`,
    url,
  ].join('\n');
}
