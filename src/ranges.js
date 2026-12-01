/**
 * @module ranges
 * Deck primitives, 2-to-10-handed table position sequences, and 13×13 preflop hand grids.
 *
 * Key exports:
 * - `RANKS`, `SUITS`, `DECK`: Canonical 52-card codes (`"As"`, `"Td"`, etc.).
 * - `POSITIONS`, `positionsFor(players)`: Seat labels in preflop action order for 2..10 seats.
 * - `HAND_MATRIX`, `RANGE_HANDS`: 13×13 grid of 169 canonical hand classes (pairs on diagonal,
 *   suited above diagonal, offsuit below diagonal).
 * - `RANGE_PROFILES`, `rangeMatrix(profile, customWeights, position, players)`: Builds a 13×13
 *   grid of `{ hand, type, weight, source }` cells adjusted for preset, custom overrides, and
 *   how many seats remain to act behind `position`.
 */
export const RANKS = Object.freeze([..."AKQJT98765432"]);
export const SUITS = Object.freeze(["s", "h", "d", "c"]);
// Every seat label a 2–10 handed table can use, in preflop action order.
export const POSITIONS = Object.freeze(["UTG", "UTG+1", "UTG+2", "MP", "LJ", "HJ", "CO", "BTN", "SB", "BB"]);
export const DEFAULT_PLAYERS = 9;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 10;
const TABLE_POSITIONS = {
  2: ["BTN", "BB"],
  3: ["BTN", "SB", "BB"],
  4: ["CO", "BTN", "SB", "BB"],
  5: ["HJ", "CO", "BTN", "SB", "BB"],
  6: ["UTG", "HJ", "CO", "BTN", "SB", "BB"],
  7: ["UTG", "LJ", "HJ", "CO", "BTN", "SB", "BB"],
  8: ["UTG", "UTG+1", "LJ", "HJ", "CO", "BTN", "SB", "BB"],
  9: ["UTG", "UTG+1", "MP", "LJ", "HJ", "CO", "BTN", "SB", "BB"],
  10: ["UTG", "UTG+1", "UTG+2", "MP", "LJ", "HJ", "CO", "BTN", "SB", "BB"],
};

/** Seat labels for a table of `players`, in preflop action order (first to act first). */
export function positionsFor(players = DEFAULT_PLAYERS) {
  const count = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Math.round(Number(players) || DEFAULT_PLAYERS)));
  return TABLE_POSITIONS[count];
}

export const RANGE_PROFILES = Object.freeze({
  balanced: "Balanced",
  tight: "Tight",
  wide: "Wide",
  polarized: "Polarized",
});

export const DECK = Object.freeze(RANKS.flatMap((rank) => SUITS.map((suit) => rank + suit)));

const HAND_MATRIX = RANKS.map((rank, row) => RANKS.map((columnRank, column) => {
  if (row === column) return rank + columnRank;
  if (row < column) return `${rank}${columnRank}s`;
  return `${columnRank}${rank}o`;
}));

export const RANGE_HANDS = Object.freeze(HAND_MATRIX.flat());

// Opening width shrinks with the number of players still to act behind the seat.
// Five behind (UTG at a 6-max table) is the 0 reference point.
const BEHIND_WIDTH = { 1: 2.6, 2: 2.05, 3: 1.1, 4: 0.45, 5: 0, 6: -0.3, 7: -0.55, 8: -0.75, 9: -0.9 };
const BLIND_WIDTH = { SB: 1.55, BB: 1.65 };

function positionWidth(position, players) {
  if (BLIND_WIDTH[position] !== undefined && players > 2) return BLIND_WIDTH[position];
  const seats = positionsFor(players);
  const index = seats.indexOf(position);
  if (index < 0) return 1;
  return BEHIND_WIDTH[seats.length - 1 - index] ?? 1;
}
const PROFILE_WIDTH = { balanced: 0, tight: -1.15, wide: 1.4, polarized: 0 };

function clampWeight(weight) {
  return Math.max(0, Math.min(1, Number(weight) || 0));
}

function presetWeight(hand, profile, position, players) {
  const [high, low, type] = hand;
  const highValue = 14 - RANKS.indexOf(high);
  const lowValue = 14 - RANKS.indexOf(low);
  const gap = highValue - lowValue;
  const width = positionWidth(position, players) + (PROFILE_WIDTH[profile] ?? 0);
  let strength;

  if (gap === 0) {
    strength = 7.5 + highValue * 0.54;
  } else {
    strength = highValue * 0.62 + lowValue * 0.3 - gap * 0.23;
    if (type === "s") strength += 1.65 + (gap <= 2 ? 0.65 : 0);
    if (highValue === 14 && type === "s") strength += 1.25;
    if (highValue >= 11 && lowValue >= 10) strength += 0.5;
  }

  if (profile === "polarized") {
    const bluff = type === "s" && ((highValue === 14 && lowValue <= 5) || (gap === 1 && highValue <= 10));
    return clampWeight(bluff ? 0.63 + width * 0.13 : (strength + width * 0.5 - 10.85) / 2.4);
  }
  return clampWeight((strength + width - 9.05) / 2.6);
}

export function rangeMatrix(profile = "balanced", position, overrides = {}, players = DEFAULT_PLAYERS) {
  return HAND_MATRIX.map((row) => row.map((hand) => {
    const weight = typeof profile === "object" && profile !== null
      ? profile[hand] ?? 0
      : Math.round(presetWeight(hand, profile, position, players) * 100) / 100;
    return { hand, weight: clampWeight(overrides?.[hand] ?? weight) };
  }));
}

/** One fixed intensity scale across the explorer and range quizzes. */
export function rangeWeightBand(weight) {
  return Math.ceil(clampWeight(weight) * 4);
}

/** Show replay estimates without false precision and keep small positive weights visible. */
export function rangeWeightText(weight, basis) {
  const percentage = clampWeight(weight) * 100;
  if (basis !== 'modeled') return percentage > 0 && percentage < 0.1 ? '<0.1%' : `${Math.round(percentage * 10) / 10}%`;
  if (percentage === 0 || percentage === 100) return `${percentage}%`;
  if (percentage < 10) return '<10%';
  if (percentage > 90) return '>90%';
  return `≈${Math.round(percentage / 10) * 10}%`;
}
