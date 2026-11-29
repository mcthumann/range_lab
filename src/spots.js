/**
 * @module spots
 * Bundled library of 14 canonical No-Limit Hold'em cash-game training scenarios (`SPOTS` /
 * `DEFAULT_SPOTS`).
 *
 * Covers preflop RFI, 3-bet, 4-bet, squeeze, blind defense, and postflop dry/wet/paired/monotone
 * flop, turn barrel, and river value/bluff decisions. Imported by `src/game.js` to seed the
 * mutable scenario registry.
 */
const DEFAULTS = Object.freeze({
  description: "",
  players: 9,
  heroPosition: "CO",
  opponentPosition: "BB",
  stackDepth: 100,
  effectiveStack: 100,
  heroRange: "balanced",
  opponentRange: "balanced",
  heroRangeWeights: {},
  opponentRangeWeights: {},
  betSizes: [33, 75],
  heroCards: ["As", "Qs"],
  board: [],
  pot: 1.5,
  toCall: 0,
});

export const SPOTS = [
  {
    id: "preflop-co-open", mode: "preflop", street: "preflop", spotType: "rfi",
    title: "Cutoff Open", shortLabel: "RFI", group: "Opening ranges",
    description: "It folds to the cutoff. Compare an open and a fold as the players behind and effective stack change.",
    heroCards: ["Ad", "5d"], toCall: 1,
  },
  {
    id: "preflop-btn-three-bet", mode: "preflop", street: "preflop", spotType: "three-bet",
    title: "Button vs. Cutoff Open", shortLabel: "3-bet", group: "Reraises",
    description: "The cutoff opens to 2.5 BB. Choose how to use position and an ace blocker on the button.",
    heroPosition: "BTN", opponentPosition: "CO", heroCards: ["Ah", "5h"], pot: 4, toCall: 2.5,
  },
  {
    id: "preflop-co-four-bet", mode: "preflop", street: "preflop", spotType: "four-bet",
    title: "Cutoff vs. Button 3-bet", shortLabel: "4-bet", group: "Reraises",
    description: "You open to 2.5 BB and the button reraises to 8 BB. Decide which hands profitably continue out of position.",
    opponentPosition: "BTN", heroCards: ["As", "Kd"], effectiveStack: 97.5, pot: 12, toCall: 5.5,
  },
  {
    id: "preflop-bb-defense", mode: "preflop", street: "preflop", spotType: "blind-defense",
    title: "Big Blind vs. Button Open", shortLabel: "Blind defense", group: "Blind defense",
    description: "The button raises to 2.5 BB. Compare the price of defending the big blind with playing out of position.",
    heroPosition: "BB", opponentPosition: "BTN", heroCards: ["Jh", "9h"], effectiveStack: 99, pot: 4, toCall: 1.5,
  },
  {
    id: "flop-dry-cbet", mode: "postflop", street: "flop", spotType: "continuation-bet",
    title: "Flop C-Bet", shortLabel: "Dry flop", group: "Flop textures",
    description: "Single-raised pot. The big blind checks to the cutoff on a dry queen-high flop.",
    board: ["Qd", "7s", "2c"], pot: 6.5, effectiveStack: 97.5,
  },
  {
    id: "flop-wet-cbet", mode: "postflop", street: "flop", spotType: "continuation-bet",
    title: "Connected Flop C-Bet", shortLabel: "Wet flop", group: "Flop textures",
    description: "The big blind checks a coordinated flop. Examine the tradeoff between value, protection, and equity realization.",
    heroPosition: "BTN", heroCards: ["As", "Jh"], board: ["Jd", "Td", "9c"], pot: 5.5, effectiveStack: 97.5,
  },
  {
    id: "flop-paired-cbet", mode: "postflop", street: "flop", spotType: "continuation-bet",
    title: "Paired Flop C-Bet", shortLabel: "Paired flop", group: "Flop textures",
    description: "The big blind checks a paired board. Compare betting a wide range with taking a free card.",
    heroPosition: "BTN", heroCards: ["Kh", "Jd"], board: ["8s", "8d", "3c"], pot: 5.5, effectiveStack: 97.5,
  },
  {
    id: "flop-monotone-cbet", mode: "postflop", street: "flop", spotType: "continuation-bet",
    title: "Monotone Flop C-Bet", shortLabel: "Monotone flop", group: "Flop textures",
    description: "A single suit covers the flop. Compare the effect of a high flush blocker on betting and checking.",
    heroPosition: "BTN", heroCards: ["As", "Qh"], board: ["Js", "8s", "3s"], pot: 5.5, effectiveStack: 97.5,
  },
  {
    id: "turn-overcard-barrel", mode: "postflop", street: "turn", spotType: "barrel",
    title: "Ace Turn Barrel", shortLabel: "Turn barrel", group: "Turn decisions",
    description: "An ace follows the flop c-bet and call. Reassess how the overcard changes value and bluff ranges.",
    board: ["Qd", "7s", "2c", "Ah"], pot: 10.8, effectiveStack: 95.35,
  },
  {
    id: "turn-draw-probe", mode: "postflop", street: "turn", spotType: "facing-probe",
    title: "Facing a Turn Probe", shortLabel: "Turn probe", group: "Turn decisions",
    description: "After the flop checks through, the big blind bets a draw-heavy turn. Weigh pot odds and realization.",
    heroCards: ["Kh", "Qh"], board: ["Qc", "9h", "4s", "Th"], pot: 11.5, toCall: 5, effectiveStack: 97.5,
  },
  {
    id: "river-bluff-catch", mode: "postflop", street: "river", spotType: "bluff-catch",
    title: "River Bluff Catch", shortLabel: "River bluff catch", group: "River decisions",
    description: "The big blind bets a polarized range. Examine how the price and card removal change the calling threshold.",
    heroCards: ["As", "Qh"], board: ["Qd", "7s", "2c", "9s", "3c"], pot: 39, toCall: 17, effectiveStack: 87,
    opponentRange: "polarized",
  },
  {
    id: "river-thin-value", mode: "postflop", street: "river", spotType: "thin-value",
    title: "Thin River Value", shortLabel: "River value", group: "River decisions",
    description: "The big blind checks the river. Compare extracting thin value with preserving showdown value.",
    heroCards: ["As", "Qh"], board: ["Qd", "7s", "2c", "9s", "Kh"], pot: 22, effectiveStack: 87,
  },
  {
    id: "hand-co-bb", mode: "hand", street: "preflop", spotType: "rfi",
    title: "Cutoff vs. Big Blind", shortLabel: "CO vs. BB", group: "Full hands",
    description: "Play a cutoff open against the big blind and watch your options evolve through all four streets.",
    toCall: 1, runout: ["Qd", "7s", "2c", "Ah", "9c"], opponentCards: ["Qh", "Jc"],
  },
  {
    id: "hand-btn-bb", mode: "hand", street: "preflop", spotType: "rfi",
    title: "Button vs. Big Blind", shortLabel: "BTN vs. BB", group: "Full hands",
    description: "Play a suited button hand and navigate a changing board against the big blind.",
    heroPosition: "BTN", heroCards: ["Jh", "Th"], toCall: 1,
    runout: ["Jd", "8h", "3c", "Qh", "2s"], opponentCards: ["Qd", "8d"],
  },
  {
    id: "hand-sb-btn", mode: "hand", street: "preflop", spotType: "three-bet",
    title: "Small Blind vs. Button", shortLabel: "SB vs. BTN", group: "Full hands",
    description: "Defend the small blind against a button open and play out of position through the hand.",
    heroPosition: "SB", opponentPosition: "BTN", heroCards: ["Ad", "Jh"], effectiveStack: 99.5, pot: 4, toCall: 2,
    runout: ["Jd", "8h", "3c", "Qh", "2s"], opponentCards: ["Qc", "Th"],
  },
].map((spot) => ({ ...DEFAULTS, ...spot }));

export const DEFAULT_SPOTS = Object.freeze({
  preflop: "preflop-co-open",
  postflop: "flop-dry-cbet",
  hand: "hand-co-bb",
});
