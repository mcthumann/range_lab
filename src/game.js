/**
 * @module game
 * Immutable spot state model, validation, street transitions, and legal action generation.
 *
 * Key responsibilities:
 * - Spot normalization & registry (`validateSpot`, `createSpot`, `registerSpot`, `getSpot`, `getSpots`)
 * - Street & action transitions (`updateSpot`, `applyAction`, `advanceStreet`, `resetSpot`, `randomizeSpot`)
 * - NLHE betting rules (`legalActions`, `minimumRaiseSize`, `reraiseTo`, `preflopCommitted`, `isInPosition`)
 * - Board texture classification (`getBoardTexture`: `"dry" | "wet" | "paired" | "monotone"`)
 *
 * Pure module: zero DOM or storage dependencies; safe to import in Node tests and Web Workers.
 */
import { DECK, DEFAULT_PLAYERS, MAX_PLAYERS, MIN_PLAYERS, POSITIONS, RANGE_HANDS, RANGE_PROFILES, positionsFor } from "./ranges.js";
import { DEFAULT_SPOTS, SPOTS } from "./spots.js";

export { DECK, DEFAULT_PLAYERS, MAX_PLAYERS, MIN_PLAYERS, POSITIONS, RANKS, RANGE_HANDS, RANGE_PROFILES, SUITS, positionsFor, rangeMatrix } from "./ranges.js";

// Postflop action order: blinds first, button last.
export const POSTFLOP_ORDER = Object.freeze(["SB", "BB", ...POSITIONS.filter((p) => p !== "SB" && p !== "BB")]);
export { SPOTS } from "./spots.js";

export const STREETS = Object.freeze(["preflop", "flop", "turn", "river"]);
export const BOARD_TEXTURES = Object.freeze(["dry", "wet", "paired", "monotone"]);
const BOARD_LENGTHS = { preflop: 0, flop: 3, turn: 4, river: 5 };
const TEXTURE_BOARDS = {
  dry: ["Qd", "7s", "2c", "Ah", "9c"],
  wet: ["Jd", "Td", "9c", "8d", "7h"],
  paired: ["8s", "8d", "3c", "Kh", "2c"],
  monotone: ["Js", "8s", "3s", "Kh", "2c"],
};
const VALID_CARDS = new Set(DECK);
const VALID_RANGE_HANDS = new Set(RANGE_HANDS);

function bb(amount) {
  return Math.round(amount * 100) / 100;
}

function clampNumber(value, min, max, fallback) {
  if (value == null || !Number.isFinite(Number(value))) return fallback;
  return Math.max(min, Math.min(max, Number(value)));
}

function distinctCards(preferred, count, excluded = []) {
  const seen = new Set(excluded);
  const cards = [];
  for (const preferredCard of preferred) {
    if (cards.length === count) break;
    if (!VALID_CARDS.has(preferredCard)) continue;
    const card = seen.has(preferredCard)
      ? DECK.find((candidate) => candidate[0] === preferredCard[0] && !seen.has(candidate))
      : preferredCard;
    if (card) {
      seen.add(card);
      cards.push(card);
    }
  }
  for (const card of DECK) {
    if (cards.length === count) break;
    if (!seen.has(card)) {
      seen.add(card);
      cards.push(card);
    }
  }
  return cards;
}

export function getBoardTexture(board) {
  if (board.length < 3) return "";
  const ranks = [...new Set(board.map((card) => card[0]))];
  if (ranks.length < board.length) return "paired";
  if (board.slice(0, 3).every((card) => card[1] === board[0][1])) return "monotone";
  const rankOrder = "A23456789TJQKA";
  const connected = Array.from({ length: 10 }, (_, start) => rankOrder.slice(start, start + 5))
    .some((sequence) => ranks.filter((rank) => sequence.includes(rank)).length >= 3);
  const suits = board.map((card) => card[1]);
  const suited = suits.some((suit) => suits.filter((other) => other === suit).length >= (board.length === 3 ? 2 : 3));
  return connected || suited ? "wet" : "dry";
}

export function isInPosition(state) {
  return POSTFLOP_ORDER.indexOf(state.heroPosition) > POSTFLOP_ORDER.indexOf(state.opponentPosition);
}

function normalizeSpot(spot) {
  return {
    ...spot,
    players: spot.players ?? DEFAULT_PLAYERS,
    heroCards: [...spot.heroCards],
    board: [...spot.board],
    betSizes: [...spot.betSizes],
    heroRange: typeof spot.heroRange === "string" ? spot.heroRange : { ...spot.heroRange },
    opponentRange: typeof spot.opponentRange === "string" ? spot.opponentRange : { ...spot.opponentRange },
    heroRangeWeights: { ...spot.heroRangeWeights },
    opponentRangeWeights: { ...spot.opponentRangeWeights },
    texture: getBoardTexture(spot.board),
    spr: bb(spot.effectiveStack / spot.pot),
    history: [],
    complete: false,
    roundComplete: false,
    ...(spot.runout ? { runout: [...spot.runout] } : {}),
    ...(spot.opponentCards ? { opponentCards: [...spot.opponentCards] } : {}),
  };
}

export function createSpot(id) {
  const spot = SPOTS.find((candidate) => candidate.id === id);
  if (!spot) throw new RangeError(`Unknown spot: ${id}`);
  return normalizeSpot(spot);
}

export function getSpots(mode) {
  return SPOTS.filter((spot) => !mode || mode === spot.mode).map(normalizeSpot);
}

export function defaultSpot(mode = "postflop") {
  return createSpot(DEFAULT_SPOTS[mode] ?? DEFAULT_SPOTS.postflop);
}

function isRangeMap(value) {
  return value != null && typeof value === "object" && !Array.isArray(value)
    && Object.entries(value).every(([hand, weight]) => VALID_RANGE_HANDS.has(hand) && Number.isFinite(weight) && weight >= 0 && weight <= 1);
}

function isRange(value) {
  return Object.hasOwn(RANGE_PROFILES, value) || isRangeMap(value);
}

function validCardList(cards, count) {
  return Array.isArray(cards) && cards.length === count && cards.every((card) => VALID_CARDS.has(card));
}

export function validateSpot(spot) {
  if (!spot || typeof spot !== "object" || Array.isArray(spot)) throw new TypeError("A spot must be a JSON object.");
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(spot.id ?? "")) throw new TypeError("Spot id must be a lowercase hyphenated identifier.");
  for (const field of ["title", "spotType"]) {
    if (typeof spot[field] !== "string" || !spot[field].trim()) throw new TypeError(`Spot needs a ${field}.`);
  }
  if (!Object.hasOwn(DEFAULT_SPOTS, spot.mode) || !STREETS.includes(spot.street)) throw new TypeError("Spot has an invalid mode or street.");
  if (spot.mode === "preflop" && spot.street !== "preflop" || spot.mode === "postflop" && spot.street === "preflop") {
    throw new TypeError("Spot street and mode do not match.");
  }
  const players = spot.players ?? DEFAULT_PLAYERS;
  if (!Number.isInteger(players) || players < MIN_PLAYERS || players > MAX_PLAYERS) {
    throw new TypeError(`Players must be a whole number from ${MIN_PLAYERS} to ${MAX_PLAYERS}.`);
  }
  const seats = positionsFor(players);
  if (!seats.includes(spot.heroPosition) || !seats.includes(spot.opponentPosition) || spot.heroPosition === spot.opponentPosition) {
    throw new TypeError(`Pick two different positions that exist at a ${players}-handed table (${seats.join(", ")}).`);
  }
  if (!validCardList(spot.heroCards, 2) || !validCardList(spot.board, BOARD_LENGTHS[spot.street])) throw new TypeError("Card codes or board length do not match this spot.");
  if (spot.opponentCards !== undefined && !validCardList(spot.opponentCards, 2)) throw new TypeError("Opponent cards require two valid card codes.");
  if (spot.runout !== undefined && !validCardList(spot.runout, 5)) throw new TypeError("Runout requires five valid card codes.");
  if (spot.runout && spot.board.some((card, index) => card !== spot.runout[index])) throw new TypeError("The runout must start with the known board cards.");
  const cards = [...spot.heroCards, ...(spot.runout ?? spot.board), ...(spot.opponentCards ?? [])];
  if (new Set(cards).size !== cards.length) throw new TypeError("Known cards cannot appear more than once.");
  const within = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
  if (!within(spot.stackDepth, 1, 1000) || !within(spot.effectiveStack, 0.01, spot.stackDepth)
    || !within(spot.pot, 0.5, 2000) || !within(spot.toCall, 0, spot.pot)) throw new TypeError("Enter valid BB values for depth, stack, pot, and amount to call.");
  if (!Array.isArray(spot.betSizes) || spot.betSizes.length !== 2 || !spot.betSizes.every((size) => within(size, 1, 500)) || spot.betSizes[0] >= spot.betSizes[1]) {
    throw new TypeError("Bet sizes require two increasing pot percentages between 1 and 500.");
  }
  if (!isRange(spot.heroRange) || !isRange(spot.opponentRange)
    || spot.heroRangeWeights !== undefined && !isRangeMap(spot.heroRangeWeights)
    || spot.opponentRangeWeights !== undefined && !isRangeMap(spot.opponentRangeWeights)) throw new TypeError("Use a range preset or hand weights between 0 and 1.");
  return spot;
}

export function registerSpot(spot) {
  validateSpot(spot);
  if (SPOTS.some((candidate) => candidate.id === spot.id)) throw new RangeError(`Spot ${spot.id} is already registered.`);
  const { history, complete, roundComplete, ...registered } = normalizeSpot(spot);
  SPOTS.push(registered);
  return normalizeSpot(registered);
}

function changeBoardTexture(texture, street, heroCards) {
  const count = BOARD_LENGTHS[street];
  if (texture === "monotone") {
    const suit = ["s", "h", "d", "c"].find((candidate) => heroCards.every((card) => card[1] !== candidate));
    const board = TEXTURE_BOARDS.monotone.map((card, index) => index < 3 ? card[0] + suit : card);
    return distinctCards(board, count, heroCards);
  }
  return distinctCards(TEXTURE_BOARDS[texture], count, heroCards);
}

export function updateSpot(state, patch) {
  const street = STREETS.includes(patch.street) ? patch.street : state.street;
  const stackDepth = bb(clampNumber(patch.stackDepth, 1, 1000, state.stackDepth));
  const pot = bb(clampNumber(patch.pot, 0.5, 2000, state.pot));
  const invested = state.stackDepth - state.effectiveStack;
  const requestedStack = patch.spr == null ? patch.effectiveStack : Number(patch.spr) * pot;
  const effectiveStack = bb(clampNumber(requestedStack, 0.01, stackDepth, Math.max(0.01, stackDepth - invested)));
  const toCall = bb(clampNumber(patch.toCall, 0, pot, Math.min(pot, state.toCall)));
  const players = Number.isInteger(Number(patch.players)) && Number(patch.players) >= MIN_PLAYERS && Number(patch.players) <= MAX_PLAYERS
    ? Number(patch.players) : (state.players ?? DEFAULT_PLAYERS);
  const seats = positionsFor(players);
  let heroPosition = seats.includes(patch.heroPosition) ? patch.heroPosition : state.heroPosition;
  let opponentPosition = seats.includes(patch.opponentPosition) ? patch.opponentPosition : state.opponentPosition;
  if (!seats.includes(heroPosition)) heroPosition = seats.includes("CO") ? "CO" : "BTN";
  if (!seats.includes(opponentPosition)) opponentPosition = heroPosition === "BB" ? "BTN" : "BB";
  if (heroPosition === opponentPosition) {
    if (patch.heroPosition && seats.includes(state.heroPosition)) opponentPosition = state.heroPosition;
    else opponentPosition = heroPosition === "BB" ? "BTN" : "BB";
  }
  const heroCards = distinctCards(patch.heroCards ?? state.heroCards, 2);
  const board = BOARD_TEXTURES.includes(patch.texture)
    ? changeBoardTexture(patch.texture, street, heroCards)
    : distinctCards(patch.board ?? [...state.board, ...(state.runout ?? TEXTURE_BOARDS.dry)], BOARD_LENGTHS[street], heroCards);
  const betSizes = (Array.isArray(patch.betSizes) && patch.betSizes.length === 2)
    ? patch.betSizes.map((size, index) => clampNumber(size, 1, 500, state.betSizes[index])).sort((a, b) => a - b)
    : state.betSizes;
  const replaceHeroRange = Object.hasOwn(patch, 'heroRange') && isRange(patch.heroRange);
  const replaceOpponentRange = Object.hasOwn(patch, 'opponentRange') && isRange(patch.opponentRange);
  return {
    ...state,
    players, street, stackDepth, effectiveStack, pot, toCall, heroPosition, opponentPosition, heroCards, board,
    heroRange: isRange(patch.heroRange) ? patch.heroRange : state.heroRange,
    opponentRange: isRange(patch.opponentRange) ? patch.opponentRange : state.opponentRange,
    heroRangeWeights: isRangeMap(patch.heroRangeWeights) ? patch.heroRangeWeights : replaceHeroRange ? undefined : state.heroRangeWeights,
    opponentRangeWeights: isRangeMap(patch.opponentRangeWeights) ? patch.opponentRangeWeights : replaceOpponentRange ? undefined : state.opponentRangeWeights,
    heroRangeLabel: replaceHeroRange ? undefined : state.heroRangeLabel,
    heroRangeBasis: replaceHeroRange ? undefined : state.heroRangeBasis,
    heroRangeRetainedHand: replaceHeroRange ? undefined : state.heroRangeRetainedHand,
    opponentRangeLabel: replaceOpponentRange ? undefined : state.opponentRangeLabel,
    opponentRangeBasis: replaceOpponentRange ? undefined : state.opponentRangeBasis,
    opponentRangeConditioned: replaceOpponentRange ? undefined : state.opponentRangeConditioned,
    streetStartOpponentRangeWeights: replaceOpponentRange ? undefined : state.streetStartOpponentRangeWeights,
    betSizes: betSizes[0] !== betSizes[1] ? betSizes : state.betSizes,
    texture: getBoardTexture(board),
    spr: bb(effectiveStack / pot),
  };
}

export function minimumRaiseSize(state) {
  const toCall = Math.min(state.toCall ?? 0, state.effectiveStack);
  const increment = state.minRaiseIncrement ?? Math.max(1, toCall);
  return bb(toCall + increment);
}

/** Chips the hero already has in this preflop round: the live value, else the posted blind for a built-in spot. */
export function preflopCommitted(state) {
  if (Number.isFinite(state.heroCommitted)) return state.heroCommitted;
  if (state.street !== "preflop" || !["blind-defense", "rfi", "squeeze"].includes(state.spotType)) return 0;
  return state.heroPosition === "BB" ? 1 : state.heroPosition === "SB" ? 0.5 : 0;
}

/** Standard raise-to for a preflop re-raise: about 3x the bet in position, 4x out of position, smaller for 4-bets. */
export function reraiseTo(state) {
  const facing = (state.toCall ?? 0) + preflopCommitted(state);
  const fourBet = state.spotType === "four-bet" || state.spotType === "five-bet";
  const mult = fourBet ? (isInPosition(state) ? 2.25 : 2.5) : (isInPosition(state) ? 3 : 4);
  return bb(facing * mult);
}

export function legalActions(state) {
  if (state.complete || state.effectiveStack <= 0) return [];
  const { toCall, effectiveStack, pot, street, spotType } = state;
  const call = Math.min(toCall, effectiveStack);
  const actions = toCall > 0
    ? [{ id: "fold", label: "Fold", size: 0 }]
    : [{ id: "check", label: "Check", size: 0 }];
  // In an unopened cash pot, teach non-blind seats to open or fold. The small blind can
  // complete, including the button that posts the small blind heads up. Overlimps use another spot type.
  const firstInOpenOrFold = street === 'preflop' && spotType === 'rfi'
    && state.heroPosition !== 'SB' && !(state.players === 2 && state.heroPosition === 'BTN');
  if (toCall > 0 && !firstInOpenOrFold) actions.push({ id: 'call', label: 'Call', size: call });

  if (street === "preflop" || toCall > 0) {
    const minimum = minimumRaiseSize(state);
    let raise = minimum;
    if (street === "preflop") {
      if (spotType === "rfi") raise = Math.max(2.5, raise);
      // Re-raises are sized from the bet faced (raise-to), not from the chips still owed: from the SB
      // facing a 2.5 BB open, toCall is only 2 but a standard 3-bet is about 4x the open, to 10-11 BB.
      else raise = Math.max(reraiseTo(state) - preflopCommitted(state), raise);
    } else {
      raise = Math.max(raise, toCall + (pot + toCall) * 0.65);
    }
    if (minimum < effectiveStack) {
      actions.push({ id: "raise", label: "Raise", size: bb(Math.min(raise, effectiveStack - 0.01)) });
    }
  } else {
    for (const [index, percent] of state.betSizes.entries()) {
      const size = bb(Math.max(1, pot * percent / 100));
      if (size < effectiveStack && actions.every((action) => action.size !== size)) {
        actions.push({ id: index === 0 ? "bet-small" : "bet-large", label: `Bet ${percent}%`, size });
      }
    }
  }

  if (effectiveStack > call) actions.push({ id: "all-in", label: "All-in", size: effectiveStack });
  return actions;
}

function historyEntry(state, actor, action, label, size = 0) {
  return { street: state.street, actor, action, label, size: bb(size), board: [...state.board] };
}

function addToPot(state, amount, heroInvestment = 0) {
  const pot = bb(state.pot + amount);
  const effectiveStack = bb(state.effectiveStack - heroInvestment);
  return { ...state, pot, effectiveStack, spr: bb(effectiveStack / pot) };
}

export function applyOpponentAction(state, size) {
  if (state.complete || state.toCall) return state;
  const bet = clampNumber(size, 0, state.effectiveStack, 0);
  const action = bet ? "bet" : "check";
  return {
    ...addToPot(state, bet),
    toCall: bb(bet),
    history: [...state.history, historyEntry(state, "opponent", action, bet ? "Bet" : "Check", bet)],
  };
}

export function advanceStreet(state) {
  if (state.complete) return state;
  const nextStreet = STREETS[STREETS.indexOf(state.street) + 1];
  if (!nextStreet) return { ...state, complete: true, roundComplete: true, result: "Showdown" };

  const preferred = [...(state.runout ?? TEXTURE_BOARDS.dry).slice(state.board.length), ...DECK];
  const excluded = [...state.heroCards, ...state.board, ...(state.opponentCards ?? [])];
  const drawn = distinctCards(preferred, BOARD_LENGTHS[nextStreet] - state.board.length, excluded);
  const board = [...state.board, ...drawn];
  let next = {
    ...state,
    street: nextStreet,
    board,
    toCall: 0,
    roundComplete: false,
    texture: getBoardTexture(board),
  };
  next.history = [...next.history, { ...historyEntry(next, "dealer", nextStreet, `Deal ${nextStreet}`), type: "street" }];
  if (next.mode === "hand" && isInPosition(next) && next.effectiveStack > 0) {
    const size = nextStreet === "turn" ? Math.min(next.effectiveStack, Math.max(1, bb(next.pot * 0.5))) : 0;
    next = applyOpponentAction(next, size);
  }
  return next;
}

export function applyAction(state, id) {
  const action = legalActions(state).find((candidate) => candidate.id === id);
  if (!action) return state;
  const hero = historyEntry(state, "hero", action.id, action.label, action.size);
  const history = [...state.history, hero];
  if (state.mode !== "hand") return { ...state, history };
  if (action.id === "fold") return { ...state, history, toCall: 0, complete: true, result: "Hero folded" };

  if (action.id === "check" && !isInPosition(state)) {
    const opponentAlreadyActed = state.history.some((entry) => entry.street === state.street && entry.actor === "opponent");
    if (!opponentAlreadyActed && state.street === "flop") {
      return applyOpponentAction({ ...state, history }, Math.min(state.effectiveStack, Math.max(1, bb(state.pot * 0.5))));
    }
    history.push(historyEntry(state, "opponent", "check", "Check"));
  }

  const aggressive = ["bet-small", "bet-large", "raise", "all-in"].includes(action.id);
  const match = aggressive ? Math.max(0, bb(action.size - state.toCall)) : 0;
  if (aggressive) history.push(historyEntry(state, "opponent", "call", "Call", match));
  const uncalled = action.id === "call" ? Math.max(0, state.toCall - action.size) : 0;
  let next = {
    ...addToPot(state, action.size + match - uncalled, action.size),
    history,
    toCall: 0,
    roundComplete: true,
  };
  do {
    next = advanceStreet(next);
  } while (!next.complete && next.effectiveStack === 0);
  return next;
}
