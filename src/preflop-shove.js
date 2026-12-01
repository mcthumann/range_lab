import { evaluateCards } from './cfr-solver.js';
import { positionsFor } from './ranges.js';

const RANKS = '23456789TJQKA';
const SUITS = 'cdhs';
const DECK = Array.from({ length: 52 }, (_, index) => index);
const CACHE = new Map();
const cardIndex = (card) => RANKS.indexOf(card[0]) * 4 + SUITS.indexOf(card[1]);

// Deliberately coarse cash-game calling assumptions. These are scenario inputs,
// rather than equilibrium outputs. Late aggression and a shallower jam widen them.
const TIGHT = new Set(['JJ', 'QQ', 'KK', 'AA', 'AKs', 'AKo']);
const STANDARD = new Set([...TIGHT, 'TT', 'AQs']);
const SHORT = new Set([...STANDARD, '88', '99', 'AJs', 'ATs', 'AQo', 'KQs']);

function classOf(first, second) {
  const high = Math.max(first >> 2, second >> 2);
  const low = Math.min(first >> 2, second >> 2);
  return RANKS[high] + RANKS[low] + (high === low ? '' : first % 4 === second % 4 ? 's' : 'o');
}

function callingRanges(size, pot, firstIn) {
  if (size <= 25 || size <= 2.2 * pot) return SHORT;
  return firstIn ? TIGHT : STANDARD;
}

function showdownEquity(hero, callers) {
  // Fix the sample across the editor and trainer so identical inputs behave identically.
  let seed = 137;
  const next = (limit) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor((seed / 4294967296) * limit);
  };
  let equity = 0;
  for (let sample = 0; sample < 800; sample += 1) {
    const villain = callers[next(callers.length)];
    const board = [];
    while (board.length < 5) {
      const card = next(52);
      if (!hero.includes(card) && !villain.includes(card) && !board.includes(card)) board.push(card);
    }
    const ours = evaluateCards([...hero, ...board]);
    const theirs = evaluateCards([...villain, ...board]);
    equity += ours === theirs ? 0.5 : Number(ours > theirs);
  }
  return equity / 800;
}

/**
 * Illustrative fold-or-call payoff in additional BB from this decision. Count
 * eligible callers after removing hero's cards and approximate the chance that
 * nobody calls. A called jam is priced as heads-up, so this isn't a multiway
 * preflop solve or a grading reference for jam-heavy short-stack charts.
 */
export function estimatePreflopShove(state, size) {
  const hero = (state.heroCards ?? []).map(cardIndex).sort((a, b) => a - b);
  if (hero.length !== 2 || hero.some((card) => card < 0) || size <= 0) return null;
  const firstIn = state.spotType === 'rfi';
  const seats = positionsFor(state.players);
  const behind = seats.slice(seats.indexOf(state.heroPosition) + 1);
  const opponents = firstIn ? Math.max(1, behind.length) : 1;
  const toCall = Math.max(0, state.toCall ?? 0);
  const posted = (seat) => seat === 'BB' ? 1 : seat === 'SB' || (seats.length === 2 && seat === 'BTN') ? 0.5 : 0;
  const heroCommitted = state.heroCommitted ?? (firstIn ? posted(state.heroPosition) : 0);
  const opponentCommitted = firstIn
    ? behind.reduce((total, seat) => total + posted(seat), 0) / opponents
    : heroCommitted + toCall;
  const allInCall = !firstIn && size <= toCall;
  const ranges = callingRanges(size, state.pot, firstIn);
  const key = JSON.stringify([hero, size, state.pot, toCall, heroCommitted, opponentCommitted, opponents, state.spotType]);
  if (CACHE.has(key)) return CACHE.get(key);

  const deck = DECK.filter((card) => !hero.includes(card));
  const callers = [];
  for (let first = 0; first < deck.length; first += 1) {
    for (let second = first + 1; second < deck.length; second += 1) {
      if (ranges.has(classOf(deck[first], deck[second]))) callers.push([deck[first], deck[second]]);
    }
  }
  // When facing a raise, that player's prior action conditions their range. A
  // generic unopened-deck call rate would greatly overstate our fold equity.
  const totalCombos = firstIn ? (deck.length * (deck.length - 1)) / 2
    : Math.max(callers.length, state.spotType === 'four-bet' ? 65 : 160);
  const folds = allInCall ? 0 : (1 - callers.length / totalCombos) ** opponents;
  const equity = showdownEquity(hero, callers);
  const callExtra = Math.max(0, size + heroCommitted - opponentCommitted);
  const calledEv = equity * (state.pot + size + callExtra) - size;
  const result = { ev: folds * state.pot + (1 - folds) * calledEv, folds, equity };
  if (CACHE.size >= 256) CACHE.delete(CACHE.keys().next().value);
  CACHE.set(key, result);
  return result;
}
