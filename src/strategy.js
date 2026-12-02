/**
 * @module strategy
 * Core strategy evaluation, continuous bet-sizing translation, and coaching explanation engine.
 *
 * A shared decision benchmark serves live training, study and the scenario editor.
 * Matched solver records supply their solved tree. Other decisions use authored
 * preflop charts or a sampled postflop tree, with distinct strategy source labels.
 */
import { getBoardTexture, isInPosition, legalActions, minimumRaiseSize, preflopCommitted, reraiseTo, positionsFor, rangeMatrix } from './game.js';
import { solvePostflopCfr } from './cfr-solver.js';
import { solvePreflopGto } from './preflop-gto.js';
import { matchesSolverActions, solverConfidence, validSolverActions } from './solver-routing.js';
import { potSizedWager } from './sizing-stops.js';
import { heroMadeHand, MADE_HAND_WORDS } from './simulation.js';

// Extra equity an open needs, by how many players are still to act behind the opener.
// Five behind (6-max UTG) keeps the original 0.11; each extra player behind tightens it.
const OPEN_BEHIND = { 1: -0.08, 2: -0.05, 3: 0.02, 4: 0.07, 5: 0.11, 6: 0.135, 7: 0.155, 8: 0.17, 9: 0.18 };
function openAdjustment(position, players = 9) {
  if (position === 'SB') return players === 2 ? -0.08 : 0.035;
  if (position === 'BB') return 0.02;
  const seats = positionsFor(players);
  const index = seats.indexOf(position);
  return index < 0 ? 0 : OPEN_BEHIND[seats.length - 1 - index] ?? 0;
}

const ranks = '23456789TJQKA';
const suits = 'cdhs';
const suitSymbols = { c: '♣', d: '♦', h: '♥', s: '♠' };
// The hero's own made hand, named by what the hole cards add (A-2 on K-K-7-7 is high card, not two
// pair; A-K on 7-7-7 is high card, not three of a kind).
function ownHandName(heroCards, board) {
  const { kind, category } = heroMadeHand(heroCards, board);
  if (kind === 'no pair') return 'high card';
  if (category === 8) return 'a straight flush';
  if (category === 7) return 'four of a kind';
  return MADE_HAND_WORDS[kind];
}
const handRankUnit = 15 ** 5;
const equityCache = new Map();
const deck = Array.from({ length: 52 }, (_, index) => index);

const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
const percent = (n) => `${(n * 100).toFixed(1)}%`;
const chips = (n) => `${Number(n.toFixed(2))} bb`;
const rankOf = (card) => Math.floor(card / 4) + 2;
const suitOf = (card) => card % 4;
const toCard = (code) => ranks.indexOf(code[0]) * 4 + suits.indexOf(code[1]);
const cardCode = (card) => `${ranks[rankOf(card) - 2]}${suits[suitOf(card)]}`;
const displayCard = (code) => `${code[0]}${suitSymbols[code[1]]}`;

function handClass(first, second) {
  const high = Math.max(rankOf(first), rankOf(second)) - 2;
  const low = Math.min(rankOf(first), rankOf(second)) - 2;
  const suffix = high === low ? '' : suitOf(first) === suitOf(second) ? 's' : 'o';
  return `${ranks[high]}${ranks[low]}${suffix}`;
}

function encodeHand(category, values) {
  let result = category * handRankUnit;
  for (let index = 0; index < values.length; index += 1) {
    result += values[index] * 15 ** (4 - index);
  }
  return result;
}

function straightHigh(mask) {
  if (mask & (1 << 14)) mask |= 1 << 1;
  for (let high = 14; high >= 5; high -= 1) {
    const run = 31 << (high - 4);
    if ((mask & run) === run) return high;
  }
  return 0;
}

function evaluate(cards) {
  const counts = new Uint8Array(15);
  const suitCounts = [0, 0, 0, 0];
  const suitMasks = [0, 0, 0, 0];
  let mask = 0;
  for (const card of cards) {
    const rank = rankOf(card);
    const suit = suitOf(card);
    counts[rank] += 1;
    suitCounts[suit] += 1;
    suitMasks[suit] |= 1 << rank;
    mask |= 1 << rank;
  }

  const flushSuit = suitCounts.findIndex((count) => count >= 5);
  if (flushSuit >= 0) {
    const high = straightHigh(suitMasks[flushSuit]);
    if (high) return encodeHand(8, [high]);
  }

  const ordered = [];
  const pairs = [];
  const trips = [];
  let quads = 0;
  for (let rank = 14; rank >= 2; rank -= 1) {
    if (counts[rank]) ordered.push(rank);
    if (counts[rank] >= 2) pairs.push(rank);
    if (counts[rank] >= 3) trips.push(rank);
    if (counts[rank] === 4) quads = rank;
  }
  if (quads) return encodeHand(7, [quads, ordered.find((rank) => rank !== quads)]);
  const fullHousePair = pairs.find((rank) => rank !== trips[0]);
  if (trips.length && fullHousePair) return encodeHand(6, [trips[0], fullHousePair]);
  if (flushSuit >= 0) return encodeHand(5, ordered.filter((rank) => suitMasks[flushSuit] & (1 << rank)).slice(0, 5));
  const straight = straightHigh(mask);
  if (straight) return encodeHand(4, [straight]);
  if (trips.length) return encodeHand(3, [trips[0], ...ordered.filter((rank) => rank !== trips[0]).slice(0, 2)]);
  if (pairs.length >= 2) return encodeHand(2, [...pairs.slice(0, 2), ordered.find((rank) => !pairs.slice(0, 2).includes(rank))]);
  if (pairs.length) return encodeHand(1, [pairs[0], ...ordered.filter((rank) => rank !== pairs[0]).slice(0, 3)]);
  return encodeHand(0, ordered.slice(0, 5));
}

function preflopValue(a, b) {
  const high = Math.max(rankOf(a), rankOf(b));
  const low = Math.min(rankOf(a), rankOf(b));
  if (high === low) return 37 + high * 3.3;
  const suited = suitOf(a) === suitOf(b);
  return high * 4 + low * 2 + (suited ? 6 : 0) - Math.max(0, high - low - 1) * 1.8;
}

function comboList(board, heroWeights, villainWeights) {
  const available = deck.filter((card) => !board.includes(card));
  const combos = [];
  for (let i = 0; i < available.length; i += 1) {
    for (let j = i + 1; j < available.length; j += 1) {
      const a = available[i];
      const b = available[j];
      const hand = handClass(a, b);
      const value = board.length ? evaluate([a, b, ...board]) : preflopValue(a, b);
      combos.push({ a, b, hero: heroWeights.get(hand) ?? 0, villain: villainWeights.get(hand) ?? 0, value });
    }
  }
  return combos;
}

function randomFrom(key) {
  let seed = 2166136261;
  for (let i = 0; i < key.length; i += 1) seed = Math.imul(seed ^ key.charCodeAt(i), 16777619);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), seed | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function sampler(combos, side, exclude = []) {
  const pool = combos.filter(({ a, b }) => !exclude.includes(a) && !exclude.includes(b));
  const active = pool.filter((combo) => combo[side] > 0);
  const choices = active.length ? active : pool;
  const cumulative = [];
  let total = 0;
  for (const combo of choices) {
    total += active.length ? combo[side] : 1;
    cumulative.push(total);
  }
  return (random) => {
    const target = random() * total;
    let start = 0;
    let end = cumulative.length - 1;
    while (start < end) {
      const middle = Math.floor((start + end) / 2);
      if (cumulative[middle] <= target) start = middle + 1;
      else end = middle;
    }
    return choices[start];
  };
}

function overlaps(first, second) {
  return first.a === second.a || first.a === second.b || first.b === second.a || first.b === second.b;
}

function showdown(board, hero, villain, random) {
  const fullBoard = [...board];
  while (fullBoard.length < 5) {
    const card = Math.floor(random() * 52);
    if (!fullBoard.includes(card) && ![hero.a, hero.b, villain.a, villain.b].includes(card)) fullBoard.push(card);
  }
  const heroResult = evaluate([hero.a, hero.b, ...fullBoard]);
  const opponentResult = evaluate([villain.a, villain.b, ...fullBoard]);
  return heroResult === opponentResult ? 0.5 : Number(heroResult > opponentResult);
}

function weightsFor(profile, position, overrides, players) {
  return new Map(rangeMatrix(profile, position, overrides, players).flat().map(({ hand, weight }) => [hand, weight]));
}

function equityKey(state) {
  return JSON.stringify([
    [...state.heroCards].sort(), state.board, state.heroPosition, state.opponentPosition,
    state.players,
    stableRange(state.heroRange), stableRange(state.opponentRange),
    stableRange(state.heroRangeWeights), stableRange(state.opponentRangeWeights),
  ]);
}

function equityData(state) {
  const key = equityKey(state);
  if (equityCache.has(key)) return equityCache.get(key);
  const board = state.board.map(toCard);
  const [a, b] = state.heroCards.map(toCard);
  const river = board.length === 5;
  const hero = { a, b };
  const combos = comboList(
    board,
    weightsFor(state.heroRange, state.heroPosition, state.heroRangeWeights, state.players),
    weightsFor(state.opponentRange, state.opponentPosition, state.opponentRangeWeights, state.players),
  );
  const sorted = [...combos].sort((first, second) => second.value - first.value);
  const topValue = sorted[Math.floor(sorted.length * 0.08)].value;
  const heroSampler = sampler(combos, 'hero');
  const villainSampler = sampler(combos, 'villain');
  const liveVillain = sampler(combos, 'villain', [a, b]);
  const handRandom = randomFrom(JSON.stringify([[...state.heroCards].sort(), state.board]));
  const rangeRandom = randomFrom(JSON.stringify(state.board));
  const samples = 560;
  let handEquity = 0;
  let rangeEquity = 0;
  let compatibleRanges = 0;
  for (let draw = 0; draw < samples; draw += 1) {
    if (!river) handEquity += showdown(board, hero, liveVillain(handRandom), handRandom);
    const rangeHand = heroSampler(rangeRandom);
    let opponentHand = villainSampler(rangeRandom);
    for (let attempt = 0; attempt < 12 && overlaps(rangeHand, opponentHand); attempt += 1) opponentHand = villainSampler(rangeRandom);
    if (!overlaps(rangeHand, opponentHand)) {
      rangeEquity += showdown(board, rangeHand, opponentHand, rangeRandom);
      compatibleRanges += 1;
    }
  }

  let heroWeight = 0;
  let villainWeight = 0;
  let heroTopWeight = 0;
  let villainTopWeight = 0;
  let allBlocked = 0;
  let topBlocked = 0;
  const madeValue = board.length ? evaluate([a, b, ...board]) : preflopValue(a, b);
  const riverHands = { worse: new Map(), better: new Map() };
  let riverPotShare = 0;
  for (const combo of combos) {
    const top = combo.value >= topValue;
    heroWeight += combo.hero;
    villainWeight += combo.villain;
    if (top) {
      heroTopWeight += combo.hero;
      villainTopWeight += combo.villain;
    }
    if (overlaps(combo, hero)) {
      allBlocked += combo.villain;
      if (top) topBlocked += combo.villain;
    } else if (river && combo.villain > 0) {
      riverPotShare += combo.villain * (combo.value === madeValue ? 0.5 : Number(combo.value < madeValue));
      if (combo.value === madeValue) continue;
      const hands = combo.value < madeValue ? riverHands.worse : riverHands.better;
      const name = handClass(combo.a, combo.b);
      const prior = hands.get(name);
      hands.set(name, { weight: (prior?.weight ?? 0) + combo.villain, value: combo.value });
    }
  }
  const examples = (hands, order) => [...hands].filter(([, hand]) => hand.weight >= 0.1)
    .sort(([, first], [, second]) => (first.value - second.value) * order)
    .slice(0, 2).map(([name]) => name);
  const result = {
    equity: river && villainWeight > allBlocked ? riverPotShare / (villainWeight - allBlocked)
      : river ? 0.5 : handEquity / samples,
    rangeEquity: compatibleRanges ? rangeEquity / compatibleRanges : 0.5,
    nutEdge: (heroTopWeight / heroWeight || 0) - (villainTopWeight / villainWeight || 0),
    blockedPremium: topBlocked / villainTopWeight || 0,
    blockedOverall: allBlocked / villainWeight || 0,
    uniformFallback: villainWeight === allBlocked,
    heroNut: madeValue >= topValue,
    handName: board.length ? ownHandName(state.heroCards, state.board) : handClass(a, b),
    riverExamples: river ? { worse: examples(riverHands.worse, -1), better: examples(riverHands.better, 1) } : null,
    strongHand: [cardCode(sorted[0].a), cardCode(sorted[0].b)],
    weakHand: [cardCode(sorted.at(-1).a), cardCode(sorted.at(-1).b)],
  };
  if (equityCache.size >= 96) equityCache.delete(equityCache.keys().next().value);
  equityCache.set(key, result);
  return result;
}

function isFirstIn(state) {
  return state.street === 'preflop' && state.spotType === 'rfi';
}

function decisionContext(state, data) {
  const firstIn = isFirstIn(state);
  const toCall = Math.min(state.toCall, state.effectiveStack);
  const inPosition = isInPosition(state);
  const lastStreet = state.street === 'river';
  const preflop = state.street === 'preflop';
  const spr = state.effectiveStack / Math.max(state.pot, 0.1);
  const texture = (getBoardTexture(state.board) || 'dry').toLowerCase();
  const boardPressure = { dry: 0, paired: -0.02, wet: 0.08, monotone: 0.13 }[texture] ?? 0;
  const blockerEdge = data.blockedPremium - data.blockedOverall;
  const realization = lastStreet ? 1 : clamp(0.93 + (inPosition ? 0.07 : -0.06) + (data.equity - 0.5) * 0.2 - boardPressure * 0.45 - Math.min(0.1, spr * (preflop ? 0.0015 : 0.012)), 0.62, 1);
  // An unopened pot has no price to call: completing the blind is not "pot odds".
  const potOdds = toCall > 0 && !firstIn ? toCall / (state.pot + toCall) : null;
  const opponentWager = state.lastWagerSize ?? state.toCall;
  const singleBet = ['flop', 'turn', 'river'].includes(state.street) && !state.heroCommitted
    && toCall === state.toCall && toCall === opponentWager && (state.playersInPot ?? 2) === 2;
  const mdf = potOdds !== null && singleBet ? clamp((state.pot - opponentWager) / state.pot, 0, 1) : null;
  return { ...data, firstIn, toCall, inPosition, lastStreet, preflop, spr, texture, boardPressure, blockerEdge, realization, potOdds, mdf };
}

function riverWagerForces(action, context, state, evidence) {
  const response = evidence?.responses?.[action.id]?.byStrength;
  const worseCalls = response?.call?.worse;
  const betterCalls = response?.call?.better;
  const betterFolds = response?.fold?.better;
  const raiseMass = evidence?.responses?.[action.id]?.raise ?? 0;
  const list = (names) => new Intl.ListFormat('en').format(names);
  const worse = worseCalls?.examples?.length ? list(worseCalls.examples) : '';
  const folds = betterFolds?.examples?.length ? list(betterFolds.examples) : '';
  const sampleWorse = list(context.riverExamples?.worse ?? []);
  const sampleBetter = list(context.riverExamples?.better ?? []);
  const phrase = state.toCall > 0 ? 'Raising' : 'Betting';
  if (worse && worseCalls.mass > (betterCalls?.mass ?? 0) && worseCalls.mass >= (betterFolds?.mass ?? 0)) {
    return {
      pro: `${phrase} earns value from worse calls such as ${worse} in this model.`,
      con: betterCalls?.examples?.length
        ? `${list(betterCalls.examples)} continue and beat you.${raiseMass > 0.03 ? ' The opponent can also raise and put you to another decision.' : ''}`
        : 'A larger price can lose calls from the weaker hands that make this size worthwhile.',
    };
  }
  if (folds && betterFolds.mass > 0.01) {
    return {
      pro: `${phrase} can bluff better hands such as ${folds} out of the pot in this model.`,
      con: worse ? `Worse calls such as ${worse} help, while stronger hands can also continue.`
        : 'Your wager loses when the opponent continues with a better hand.',
    };
  }
  if (response) {
    return {
      pro: worse ? `This size draws some worse calls such as ${worse} in the model.`
        : !context.inPosition && state.toCall === 0
          ? 'A small bet can set the showdown price when the opponent calls.'
          : 'This wager needs worse calls or better folds to add value.',
      con: betterCalls?.examples?.length ? `${list(betterCalls.examples)} can call and beat you. A weak hand folding does not add value if you already beat it.`
        : 'A fold from a hand you already beat adds little if checking can reach showdown.',
    };
  }
  const likelyValue = context.equity >= 0.5 && sampleWorse;
  return {
    pro: likelyValue ? `${phrase} can earn value if weaker hands such as ${sampleWorse} call at this price.`
      : sampleBetter ? `${phrase} as a bluff depends on whether better hands such as ${sampleBetter} will fold.`
        : `${phrase} gains when a worse hand calls or a better hand folds.`,
    con: likelyValue && sampleBetter ? `Better hands in the range, including ${sampleBetter}, still beat you. Higher prices make it harder for worse hands to call.`
      : 'Folding weaker hands gives up the chance to win against them at showdown.',
  };
}

function describeForces(action, context, state, evidence, foldEv = 0) {
  const { equity, handName, potOdds, toCall, inPosition, firstIn, lastStreet, preflop, texture, boardPressure, rangeEquity, nutEdge, spr } = context;
  const price = potOdds === null ? 'the current price' : `the ${percent(potOdds)} break-even price`;
  const madeHand = handName.replace(/^an? /, '');
  const handDescription = ['high card', 'one pair', 'two pair'].includes(madeHand) ? `${madeHand.replace(' ', '-')} hand` : madeHand;
  const hand = preflop ? handName : `Your ${handDescription}`;
  const opponent = state.opponentPosition;
  const position = inPosition ? 'Acting last helps you see how the opponent plays the next card.' : 'Acting first gives the opponent control over the next price.';
  const size = chips(action.size);
  const sizeable = action.size > state.pot * 0.65;
  const response = evidence?.responses?.[action.id];
  const responseHint = response?.fold > 0.05
    ? ` In the solved tree, ${opponent} folds about ${Math.round(response.fold * 100)}% against this size, accounting for your cards.`
    : '';
  const callEdge = action.ev - foldEv;
  const callWorth = callEdge > 0.02
    ? 'The evaluated call earns more than surrendering the pot.'
    : callEdge < -0.02 ? 'The evaluated call gives up value against a fold.' : 'Calling and folding have nearly the same evaluated value.';
  const closesHand = lastStreet || toCall >= state.effectiveStack;
  if (action.offTree) return {
    pro: 'A lead changes the action before the preflop raiser has a chance to bet.',
    con: 'The range-check reference teaches checking to the raiser on this high monotone flop. Leads are outside this training tree.',
  };
  if (lastStreet && !['fold', 'check', 'call'].includes(action.id)) return riverWagerForces(action, context, state, evidence);
  switch (action.id) {
    case 'fold':
      return {
        pro: firstIn
          ? `Folding avoids opening ${handName} into the players behind ${state.heroPosition}. A raise has to withstand both calls and reraises.`
          : `Folding preserves the chips needed to continue against ${opponent}. A call has to recover its price against the range taking this line.`,
        con: firstIn
          ? 'Opening gives you a chance to win the blinds immediately and preserves your upside when called.'
          : `Folding gives up the chance to beat bluffs or improve when there are cards to come. The decision depends on ${price} and which hands bet.`,
      };
    case 'check':
      return {
        pro: lastStreet
          ? `${hand} can reach showdown without putting more chips in. ${inPosition ? 'Checking back also closes the action.' : 'Checking leaves the opponent free to set the price.'}`
          : evidence?.rangeCheckOnly
            ? 'Check to the preflop raiser on this high monotone board. Keeping strong hands in the checking range leaves room to call or check-raise.'
          : `Checking keeps ${hand.toLowerCase()} in a smaller pot. ${texture === 'dry' ? 'The dry board gives fewer draws a free chance to catch up.' : position}`,
        con: lastStreet
          ? 'A bet can collect from worse hands or make better hands fold. Checking gives up both opportunities.'
          : boardPressure > 0.04
            ? `On this ${texture} board, checking lets draws see the next card without paying. A bet can charge those hands.`
            : rangeEquity > 0.52
              ? 'Your range is stronger across its holdings. A bet can use that edge to win the pot or get called by worse.'
              : 'Checking leaves the opponent’s range intact. A bet can deny equity to weaker hands that would otherwise see another card.',
      };
    case 'call':
      return {
        pro: firstIn
          ? `Limping costs ${size} and keeps weaker hands in the pot, leaving ${handName} a chance to improve without building a large pot.`
          : closesHand
            ? `Calling ${size} wins at showdown when ${opponent} is bluffing or betting a worse hand. ${callWorth}`
          : `Calling ${size} keeps ${opponent}’s bluffs and weaker hands in. ${callWorth}`,
        con: firstIn
          ? 'Limping gives up the chance to win the blinds immediately and lets players behind enter cheaply or raise.'
          : closesHand
            ? `Calling settles the hand at ${price}. Raising can win more with value or make some better hands fold.`
            : `Paying ${price} buys another street, where future bets can change how much equity the hand converts to profit. ${position}`,
      };
    case 'all-in':
      if (action.shoveEstimate) return {
        pro: 'A shove wins the current pot when every remaining player folds. Your cards remove some possible calls.',
        con: `This estimate assumes at least one call ${percent(1 - action.shoveEstimate.folds)} of the time and ${percent(action.shoveEstimate.equity)} equity against one caller. Different calling ranges change the payoff.`,
      };
      return {
        pro: spr <= 1.15
          ? `The remaining stack is close to the size of the pot. Shoving puts the full price on ${opponent} now and removes any later betting decision.`
          : `Shoving gives ${opponent} the largest price and can win the pot immediately.${responseHint}`,
        con: `Risking ${size} into ${chips(state.pot)} filters out weaker hands. ${spr > 1.15 ? 'With this much behind, a smaller wager can keep more hands in and leave room to respond.' : 'When called, your hand faces a stronger range.'}`,
      };
    default: {
      const wager = firstIn ? 'Opening' : toCall > 0 ? 'Raising' : 'Betting';
      const reward = firstIn
        ? `the chance to win the blinds before ${handName} sees a flop`
        : nutEdge > 0.02 && sizeable
          ? 'leverage from having more of the strongest hands in your range'
          : equity >= 0.65
            ? 'value from worse hands that can still continue'
            : toCall > 0 || lastStreet ? 'a chance to make better hands fold' : 'a chance to win now or charge hands that can outdraw you';
      const sizeRisk = sizeable
        ? `A larger raise or bet pushes more weaker hands out, leaving a stronger range when ${opponent} continues.`
        : boardPressure > 0.04
          ? `A small price on this ${texture} board still lets many draws continue.`
          : 'A small size collects less from hands willing to pay more.';
      return {
        pro: `${wager}${action.id === 'raise' ? '' : ` ${size}`} offers ${reward}.${responseHint}`,
        con: `${sizeRisk}${response?.raise > 0.05 ? ` The solved response also includes reraises.` : ''}`,
      };
    }
  }
}

function describeFactors(state, context, comparisons = {}, evidence) {
  const { equity, rangeEquity, nutEdge, blockedPremium, blockedOverall, inPosition, spr, mdf, potOdds, texture, firstIn, preflop, handName, uniformFallback } = context;
  const signed = (value) => `${value > 0 ? '+' : ''}${(value * 100).toFixed(1)} pp`;
  const profileName = (value, overrides) => typeof value === 'string' ? `${value}${Object.keys(overrides ?? {}).length ? ' + edits' : ''}` : 'Custom';
  const heroProfile = profileName(state.heroRange, state.heroRangeWeights);
  const villainProfile = profileName(state.opponentRange, state.opponentRangeWeights);
  const positionValue = firstIn ? `${state.heroPosition} first in` : `${state.heroPosition} vs ${state.opponentPosition}`;
  const positionDetail = firstIn
    ? 'Players still to act affect the value of an open. A later seat can open more hands.'
    : context.lastStreet
      ? inPosition ? 'Acting last lets you see the opponent’s final action and check back to close the hand.' : 'Acting first means a check leaves the opponent free to bet before showdown.'
      : inPosition ? 'Acting last gives you more information and helps you realize equity on the remaining streets.' : 'Acting first makes medium-strength holdings harder to navigate on later streets.';
  const textureDescriptions = {
    dry: 'Few immediate draws reduce the cost of giving a free card.',
    wet: 'Connected ranks or multiple suits create draws that change the value of protection and larger bets.',
    paired: 'Trips and full houses concentrate strength in a narrower part of each range.',
    monotone: 'Flushes and single-suit blockers affect which hands can bet big or call a large bet.',
  };

  const showdownEquity = evidence?.showdownEquity ?? (Number.isFinite(evidence?.equity) ? evidence.equity / 100 : null);
  const equityDetail = showdownEquity == null
    ? `${percent(equity)} estimated showdown equity against the input range.${uniformFallback ? ' Card removal leaves the selected range empty, so the estimate uses all live combinations.' : ''}`
    : `${percent(showdownEquity)} showdown equity against the compatible combinations used in this subgame.`;
  const realizationValue = context.lastStreet ? 'River betting' : context.toCall >= state.effectiveStack ? 'All-in price' : 'Future betting';
  const realizationDetail = context.lastStreet
    ? 'There are no future cards. At a closing call, showdown equity and price determine the result. Bets can still win through folds or gain value from calls.'
    : context.toCall >= state.effectiveStack
      ? 'Calling all-in locks in the chance to win or split the pot through the remaining cards.'
      : `Raw equity assumes a showdown. ${inPosition ? 'Acting last gives you more control over when to see the next card and when to add money.' : 'Later bets can force you to give up a hand that still has a chance to win.'} Implied odds and the risk of paying off stronger hands matter with chips behind.`;
  return [
    { label: 'Position', value: positionValue, detail: positionDetail },
    { label: 'Stack & SPR', value: `${chips(state.effectiveStack)} · ${spr.toFixed(1)} SPR`, detail: `${spr <= 1.15 ? 'The effective stack is near the size of the pot, so one sizable wager can commit both players.' : 'There is room for smaller wagers now. Committing the full stack risks a large amount relative to the pot.'}${!preflop && !context.lastStreet && spr > 3 ? ' Future bets also reduce the equity a marginal hand can realize.' : ''}` },
    { label: 'Hero hand', value: `${state.heroCards.map(displayCard).join(' ')} · ${handName}`, detail: equityDetail },
    { label: 'Range advantage', value: `${percent(rangeEquity)} input-range equity`, detail: `Your ${heroProfile} range faces a ${villainProfile} range. ${rangeEquity > 0.52 ? 'Your range has the average equity edge. That can support frequent small bets if the opponent has enough hands to pressure.' : rangeEquity < 0.48 ? 'The opponent has the average equity edge. Your strongest hands and well-chosen bluffs can still bet.' : 'The ranges are close in average equity. Look at the strongest hands, the price, and the specific combo.'}` },
    { label: 'Nut advantage', value: `${signed(nutEdge)} top-end share`, detail: `${Math.abs(nutEdge) <= 0.02 ? 'The ranges have similar estimated shares of' : nutEdge > 0 ? 'Your range has a larger estimated share of' : 'The opponent has a larger estimated share of'} ${preflop ? 'premium starting hands' : 'top-end board-compatible hands'}. Large bets work when there is enough strong value and the opponent has hands that face a tough decision at that price.` },
    { label: 'Board texture', value: preflop ? 'Preflop' : texture[0].toUpperCase() + texture.slice(1), detail: preflop ? 'Pairs, suitedness, and connectivity shape how often hands retain equity after the flop.' : textureDescriptions[texture] ?? 'Pairs, suits, and connectivity affect how draws and strong made hands are distributed.' },
    { label: 'Equity realization', value: realizationValue, detail: realizationDetail },
    { label: 'Blockers', value: `${percent(blockedPremium)} of top-end weight removed`, detail: `Your cards also remove ${percent(blockedOverall)} of the opponent’s overall input range weight. A bluff benefits from blocking hands that call and leaving folds available. A bluff-catcher benefits from blocking value and leaving bluffs available. Which hands are removed matters more than the total removed.` },
    { label: 'Pot odds & MDF', value: firstIn ? 'Unopened pot' : potOdds === null ? 'No current price' : `${percent(potOdds)} pot odds${mdf === null ? '' : ` · ${percent(mdf)} MDF`}`, detail: firstIn ? 'An open risks chips to win the blinds and has to deal with calls and reraises from players still to act.' : potOdds === null ? 'Checking is free. A bet sets the price for the opponent to continue.' : `${chips(context.toCall)} to call into ${chips(state.pot)}. Pot odds give the break-even equity for a call that closes the hand.${mdf === null ? '' : ' MDF is a range-wide benchmark based on the price offered to a zero-equity bluff.'}` },
  ].map((factor) => {
    const inactive = (factor.label === 'Board texture' && preflop) || (factor.label === 'Pot odds & MDF' && potOdds === null);
    return { ...factor, lean: comparisons[factor.label] ?? { applies: !inactive, strength: 0 } };
  });
}

export function leadingAction(actions) {
  return actions.reduce((leader, action) => !leader || action.frequency > leader.frequency ? action : leader, null);
}

function decisionTakeaway(actions, factors) {
  const comparable = actions.filter(({ offTree, evModel }) => !offTree && !evModel);
  const leader = leadingAction(actions);
  if (!leader) return '';
  const bestEv = Math.max(...comparable.map(({ ev }) => ev));
  const close = comparable.filter(({ ev }) => bestEv - ev <= 0.025);
  const used = comparable.filter(({ frequency }) => frequency >= 5);
  const mixed = close.filter(({ frequency }) => frequency > 0);
  let tradeoff = '';
  if (mixed.length > 1) {
    const names = new Intl.ListFormat('en').format(mixed.map(({ label }) => label));
    tradeoff = `${names} earn nearly the same EV here. The strategy can mix between them while keeping the ranges balanced.`;
  } else if (!leader.evModel && leader.ev < bestEv - 0.025) {
    const best = comparable.find(({ ev }) => ev === bestEv);
    tradeoff = `${leader.label} is the most-used line, and ${best.label} returns more in this estimate. The EV column shows the trade-off.`;
  } else if (used.length > 1) {
    tradeoff = `The estimate uses ${new Intl.ListFormat('en').format(used.map(({ label }) => label))} and gives ${leader.label.toLowerCase()} an EV edge. A true equilibrium mix has equal EV for the same hand, so treat this split as approximate.`;
  } else if (close.length > 1) {
    const alternative = close.find(({ id }) => id !== leader.id);
    if (alternative) tradeoff = `${alternative.label} earns nearly as much here. Small changes to the spot or tree can move the mix between close actions.`;
  }
  const shifts = factors.filter(({ lean }) => lean.strength > 0).sort((a, b) => b.lean.delta - a.lean.delta);
  const supports = shifts.find(({ lean }) => lean.actionId === leader.id);
  const competes = shifts.find(({ lean }) => lean.actionId !== leader.id);
  const shiftText = supports && competes
    ? `The ${supports.label.toLowerCase()} comparison supports ${leader.label.toLowerCase()}, while the ${competes.label.toLowerCase()} comparison pulls toward ${competes.lean.actionLabel.toLowerCase()}.`
    : supports
      ? `The ${supports.label.toLowerCase()} comparison is the strongest tested support for ${leader.label.toLowerCase()}.`
      : competes
        ? `The ${competes.label.toLowerCase()} comparison pulls toward ${competes.lean.actionLabel.toLowerCase()}. The full spot still favors ${leader.label.toLowerCase()} by frequency.`
        : '';
  return [tradeoff, shiftText].filter(Boolean).join(' ');
}

function solveTrusted(state, context, actionsOverride = null) {
  const legal = actionsOverride ?? legalActions(state);
  if (!legal.length) return { actions: [], source: 'DCFR Nash solver · estimate', solverMeta: null };
  if (state.street === 'preflop' || !state.board?.length) {
    return solvePreflopGto(state, legal, context.equity);
  }
  return solvePostflopCfr(state, legal);
}

function pivotCandidates(state, context) {
  const basePot = Math.max(0.5, state.pot - state.toCall);
  const candidates = [];
  if (!context.firstIn && context.toCall > 0) {
    for (const multiplier of [0.67, 1.5, 0.33, 2.5, 4]) {
      const toCall = Number(clamp(state.toCall * multiplier, 0.25, state.effectiveStack).toFixed(2));
      if (toCall === state.toCall) continue;
      candidates.push({ state: { ...state, pot: basePot + toCall, toCall, lastWagerSize: toCall }, description: `Change the amount to call to ${chips(toCall)}`, factor: 'Pot odds & MDF' });
    }
  }
  for (const stackDepth of [40, 100, 200]) {
    if (stackDepth === state.stackDepth) continue;
    const effectiveStack = Math.max(0.5, state.effectiveStack + stackDepth - state.stackDepth);
    if (effectiveStack <= state.toCall || effectiveStack > stackDepth) continue;
    candidates.push({ state: { ...state, effectiveStack, stackDepth }, description: `Change the starting stacks to ${chips(stackDepth)}`, factor: 'Stack & SPR' });
  }
  const otherHands = context.equity > 0.5 ? [context.weakHand, context.strongHand] : [context.strongHand, context.weakHand];
  for (const heroCards of otherHands) {
    if (heroCards.every((card) => state.heroCards.includes(card))) continue;
    candidates.push({ state: { ...state, heroCards }, description: `Change the hero hand to ${heroCards.map(displayCard).join(' ')}`, factor: 'Hero hand' });
  }
  if (!context.preflop) {
    const last = state.board.at(-1);
    const used = new Set([...state.board, ...state.heroCards]);
    for (const suit of suits) {
      const card = last[0] + suit;
      if (used.has(card)) continue;
      const board = [...state.board.slice(0, -1), card];
      const texture = getBoardTexture(board);
      if (texture === context.texture) continue;
      candidates.push({ state: { ...state, board, texture }, description: `Change ${displayCard(last)} to ${displayCard(card)}`, factor: 'Board texture' });
      break;
    }
  }
  if (!context.toCall && !context.preflop) {
    const configurations = [[25, 55], [50, 100], [33, 125], [20, 50]];
    for (const betSizes of configurations) {
      candidates.push({ state: { ...state, betSizes }, description: `Set the available bet sizes to ${betSizes[0]}% and ${betSizes[1]}% pot` });
    }
  }
  if (!context.firstIn && context.toCall === 0) {
    const toCall = Number(clamp(state.pot * 0.75, 0.25, state.effectiveStack).toFixed(2));
    candidates.push({ state: { ...state, pot: state.pot + toCall, toCall, lastWagerSize: toCall }, description: `Face an opponent bet of ${chips(toCall)}` });
  }
  return candidates;
}

function analyzeComparisons(state, context, actions, provider, exact, group) {
  const current = leadingAction(actions);
  const factors = {};
  if (!current) return { text: '', change: null, factors };
  const candidates = pivotCandidates(state, context);
  const possibleFactors = new Set(candidates.map(({ factor }) => factor).filter(Boolean));
  let change = null;
  let text = `${current.label} remains the most-used action in the comparable changes tested.`;
  let tested = false;
  for (const candidate of candidates) {
    if (change && (!candidate.factor || factors[candidate.factor])) continue;
    if (group === 'bet' && candidate.state.toCall > 0) continue;
    const legal = legalActions(candidate.state);
    const imported = readExact(candidate.state, provider, legal);
    if (!legal.length || Boolean(imported) !== Boolean(exact) || (exact && imported.source !== exact.source)) continue;
    const data = context.preflop && candidate.state.heroCards !== state.heroCards ? equityData(candidate.state) : context;
    const comparison = studyActions(imported?.actions ?? solveTrusted(candidate.state, data, legal).actions, context, group);
    const next = leadingAction(comparison);
    if (!next) continue;
    tested = true;
    if (!change && next.id !== current.id) {
      change = { state: { ...candidate.state, spr: candidate.state.effectiveStack / candidate.state.pot }, description: candidate.description };
      text = `${candidate.description} and ${next.id === 'call' && context.firstIn ? 'limp' : next.label.toLowerCase()} becomes the most-used action.`;
    }
    if (candidate.factor && !factors[candidate.factor] && actions.length === comparison.length) {
      const byId = new Map(comparison.map((action) => [action.id, action.frequency]));
      if (actions.every(({ id }) => byId.has(id))) {
        const gains = actions.map((action) => ({ action, delta: roundBB(action.frequency - byId.get(action.id)) }));
        const { action, delta } = gains.reduce((best, entry) => entry.delta > best.delta ? entry : best);
        const strength = delta < 2 ? 0 : delta < 10 ? 1 : delta < 30 ? 2 : 3;
        factors[candidate.factor] = { actionId: strength ? action.id : null, actionLabel: action.label, strength, delta,
          reference: candidate.description, comparisonState: { ...candidate.state, spr: candidate.state.effectiveStack / candidate.state.pot } };
      }
    }
    if (change && Object.keys(factors).length === possibleFactors.size) break;
  }
  if (!tested) text = 'A matching comparison is unavailable for this spot.';
  return { text, change, factors };
}

function stableRange(range) {
  if (!range || typeof range === 'string') return range ?? null;
  return Object.fromEntries(Object.entries(range).sort(([first], [second]) => first.localeCompare(second)));
}

export function strategyMatch(state) {
  return {
    street: state.street,
    players: state.players ?? 6,
    playersInPot: state.playersInPot ?? state.activePositions?.length ?? 2,
    spotType: state.spotType,
    heroPosition: state.heroPosition,
    opponentPosition: state.opponentPosition,
    stackDepth: state.stackDepth,
    rakeRate: state.rakeRate ?? 0,
    rakeCapBB: state.rakeCapBB ?? 0,
    effectiveStack: state.effectiveStack,
    pot: state.pot,
    toCall: state.toCall,
    lastWagerSize: state.lastWagerSize ?? state.toCall,
    heroCards: [...state.heroCards].sort(),
    board: [...state.board],
    texture: state.texture ?? null,
    heroRange: stableRange(state.heroRange),
    opponentRange: stableRange(state.opponentRange),
    heroRangeWeights: stableRange(state.heroRangeWeights),
    opponentRangeWeights: stableRange(state.opponentRangeWeights),
    betSizes: [...state.betSizes],
    history: (state.history ?? []).map(({ street, actor, action, size }) => ({ street, actor, action, size })),
  };
}

export function createDatasetProvider(dataset, { verified = false } = {}) {
  if (!Array.isArray(dataset?.spots)) throw new TypeError('A solver dataset needs a spots array.');
  const positions = new Map();
  for (const spot of dataset.spots) {
    if (!spot.match || !validSolverActions(spot.actions)) throw new TypeError('Each solver record needs a match and action frequencies that total 100%.');
    const key = JSON.stringify(strategyMatch(spot.match));
    if (positions.has(key)) throw new TypeError('Solver records must identify distinct decision nodes.');
    const source = spot.source ?? dataset.name ?? 'Imported solver';
    const solverOrigin = /illustrative/i.test(source) ? 'illustrative' : verified ? 'verified' : 'imported';
    positions.set(key, { ...spot, source, solverOrigin });
  }
  return (state) => positions.get(JSON.stringify(strategyMatch(state))) ?? null;
}

function readExact(state, provider, legal) {
  const result = provider?.(state);
  if (!matchesSolverActions(result, legal)) return null;
  const foldOffset = result.actions.find(({ id }) => id === 'fold')?.ev ?? 0;
  const actions = legal.map((action) => {
    const match = result.actions.find(({ id }) => id === action.id);
    return { ...action, frequency: match.frequency, ev: match.ev - foldOffset, pro: match.pro, con: match.con,
      offTree: match.offTree, evModel: match.evModel };
  });
  const sizeCurve = foldOffset && result.sizeCurve ? result.sizeCurve.map((point) => ({ ...point, ev: point.ev - foldOffset })) : result.sizeCurve;
  const solverMeta = result.actions.some(({ size }) => size === undefined)
    ? { ...result.solverMeta, estimatedTree: true }
    : result.solverMeta;
  return { ...result, actions, sizeCurve, solverMeta };
}

function studyActions(actions, context, group) {
  const labeled = context.firstIn ? actions.map((action) => action.id === 'call' ? { ...action, label: 'Limp' } : action) : actions;
  if (!group) return labeled;
  const passive = labeled.filter(({ id }) => ['fold', 'check', 'call'].includes(id));
  const wagers = labeled.filter(({ id }) => !['fold', 'check', 'call'].includes(id));
  if (!wagers.length) return passive;
  const comparable = wagers.filter((action) => !action.evModel && !action.offTree);
  const top = comparable.length ? comparable.reduce((best, action) => action.ev > best.ev ? action : best) : leadingAction(wagers);
  return [...passive, {
    id: group === 'raise' ? 'raise' : 'bet-small', label: group === 'raise' ? 'Raise' : 'Bet',
    size: top.size, ev: top.ev, offTree: top.offTree, evModel: top.evModel,
    frequency: Math.round(wagers.reduce((total, action) => total + action.frequency, 0) * 10) / 10,
  }];
}

export function decisionBenchmark(state, solverProvider) {
  const legal = legalActions(state);
  const exact = readExact(state, solverProvider, legal);
  if (exact) return { ...exact, exact: true };
  const data = state.street === 'preflop' || !state.board.length ? equityData(state) : null;
  return { ...solveTrusted(state, data, legal), exact: false };
}

const EXPLOIT_META = Object.freeze({
  nit: { label: 'Nit', trait: 'over-folds to aggression and rarely bluffs without premium holdings' },
  tag: { label: 'TAG', trait: 'plays tight-aggressive value lines with slightly fewer multi-street bluffs' },
  lag: { label: 'LAG', trait: 'opens, 3-bets, and barrels wide with high bluff frequency' },
  station: { label: 'Calling Station', trait: 'calls down far too wide with any pair and rarely bluffs' },
  maniac: { label: 'Maniac', trait: 'raises and bluffs relentlessly across all streets' },
});

/**
 * Computes an exploitative action distribution and EV shift against a specific opponent archetype
 * (`nit`, `tag`, `lag`, `station`, `maniac`) relative to a baseline/GTO strategy result.
 */
export function calculateExploitStrategy(state, baseResult, profileId = state?.opponentProfile) {
  const meta = profileId && EXPLOIT_META[profileId];
  if (!meta || !baseResult?.actions?.length || baseResult.solverMeta?.rangeCheckOnly) return null;

  const pot = Math.max(0.5, state?.pot ?? 1.5);
  const toCall = Math.max(0, state?.toCall ?? 0);
  const facing = toCall > 0;
  // An exact solve's equity is against the hands that reach this decision (a bet's range), which is
  // what a call or raise is up against; the engine's equity is against the whole range.
  const solvedEquity = baseResult.exact && Number.isFinite(baseResult.solverMeta?.equity) ? baseResult.solverMeta.equity : null;
  const equity = solvedEquity ?? (Number.isFinite(baseResult.equity) ? baseResult.equity : 50);
  const potOdds = Number.isFinite(baseResult.potOdds) ? baseResult.potOdds : (facing ? (toCall / (pot + toCall)) * 100 : 0);
  const isWager = (id) => !['fold', 'check', 'call'].includes(id);

  let note = '';
  const evDeltas = new Map();

  for (const a of baseResult.actions) {
    let dEv = 0;
    if (profileId === 'station') {
      if (facing) {
        if (a.id === 'call') dEv = equity >= potOdds + 10 ? 0.02 * pot : -0.08 * pot;
        else if (isWager(a.id)) dEv = equity >= 65 ? 0.09 * pot : -0.12 * pot;
      } else if (isWager(a.id)) {
        if (equity >= 58) dEv = (a.id === 'bet-large' || a.id === 'raise' || a.id === 'all-in' ? 0.09 : 0.04) * pot;
        else if (equity < 44) dEv = -0.11 * pot;
        else dEv = -0.03 * pot;
      }
    } else if (profileId === 'nit') {
      if (facing) {
        // A nit's bet is mostly value: their real range is stronger than the modeled one, so calls
        // need a big cushion and raises get called mainly by better hands. Only near-nuts raise.
        if (a.id === 'call') dEv = equity >= potOdds + 40 ? 0 : equity >= potOdds + 20 ? -0.04 * pot : -0.10 * pot;
        else if (isWager(a.id)) dEv = equity >= 95 ? 0.03 * pot : -0.12 * pot;
      } else if (isWager(a.id)) {
        if (equity < 55) dEv = (a.id === 'bet-small' || a.id === 'raise' ? 0.08 : 0.03) * pot;
        else dEv = (a.id === 'bet-small' ? 0.04 : -0.03) * pot;
      }
    } else if (profileId === 'maniac') {
      if (facing) {
        if (a.id === 'call') dEv = equity >= Math.max(20, potOdds - 6) ? 0.10 * pot : -0.03 * pot;
        else if (isWager(a.id)) dEv = equity >= 58 ? 0.11 * pot : -0.06 * pot;
      } else if (isWager(a.id)) {
        dEv = equity >= 55 ? 0.08 * pot : -0.07 * pot;
      }
    } else if (profileId === 'lag') {
      if (facing) {
        if (a.id === 'call') dEv = equity >= Math.max(22, potOdds - 3) ? 0.06 * pot : -0.02 * pot;
        else if (isWager(a.id)) dEv = equity >= 56 ? 0.07 * pot : -0.03 * pot;
      } else if (isWager(a.id)) {
        dEv = equity >= 52 ? 0.05 * pot : 0.02 * pot;
      }
    } else if (profileId === 'tag') {
      if (facing) {
        if (a.id === 'call') dEv = equity >= potOdds + 5 ? 0.02 * pot : -0.04 * pot;
        else if (isWager(a.id)) dEv = equity >= 64 ? 0.04 * pot : -0.05 * pot;
      } else if (isWager(a.id)) {
        dEv = a.id === 'bet-small' || a.id === 'raise' ? 0.03 * pot : -0.01 * pot;
      }
    }
    evDeltas.set(a.id, dEv);
  }

  if (profileId === 'station') {
    note = facing
      ? 'Calling Stations rarely bluff; fold marginal bluff-catchers and raise only strong value.'
      : equity >= 58
        ? 'Calling Stations call down too wide with weak pairs — size up and bet relentlessly for value.'
        : 'Calling Stations almost never fold a pair — cut pure bluffs and check back low-equity hands.';
  } else if (profileId === 'nit') {
    note = facing
      ? 'Nits bet and raise an under-bluffed, top-heavy range — over-fold medium hands.'
      : 'Nits over-fold without a strong hand — steal and c-bet small at high frequency.';
  } else if (profileId === 'maniac') {
    note = facing
      ? 'Maniacs barrel and raise with far too much air — bluff-catch wider and trap/reraise strong value.'
      : 'Maniacs rarely fold to bluffs but attack checks — value-bet strong hands and avoid air bluffs.';
  } else if (profileId === 'lag') {
    note = facing
      ? 'LAGs apply wide barrel pressure — defend and bluff-catch slightly wider than GTO.'
      : 'Attack a LAG’s capped check-back lines and value-bet thinner.';
  } else {
    note = facing
      ? 'TAGs are slightly value-heavy on large bets — trim bottom-of-range bluff-catches.'
      : 'Apply disciplined small-bet pressure against a TAG’s capped checks.';
  }

  const shifted = baseResult.actions.map((a) => ({
    ...a,
    ev: roundBB(a.ev + (evDeltas.get(a.id) ?? 0)),
  }));
  const maxEv = Math.max(...shifted.map((a) => a.ev));
  const scale = Math.max(0.08, pot * 0.03);
  // Frequencies follow the shifted EVs; the baseline mix only breaks near-ties. A lower-EV play
  // never gets more weight than a higher-EV one (so the best exploit size is also the most played).
  const prior = (a) => 0.75 + Math.min(100, Math.max(0, a.frequency)) / 200;
  const rawWeights = shifted.map((a) => Math.exp((a.ev - maxEv) / scale) * prior(a));
  const byEv = shifted.map((a, i) => i).sort((i, j) => shifted[j].ev - shifted[i].ev);
  for (let k = 1; k < byEv.length; k += 1) {
    const [hi, lo] = [byEv[k - 1], byEv[k]];
    if (shifted[lo].ev < shifted[hi].ev && rawWeights[lo] >= rawWeights[hi]) rawWeights[lo] = rawWeights[hi] * 0.9;
  }
  const wSum = rawWeights.reduce((s, w) => s + w, 0) || 1;
  const actions = shifted.map((a, i) => ({
    ...a,
    frequency: Math.round((rawWeights[i] / wSum) * 1000) / 10,
  }));
  const drift = Math.round((100 - actions.reduce((s, a) => s + a.frequency, 0)) * 10) / 10;
  const top = actions.reduce((a, b) => (b.frequency > a.frequency || (b.frequency === a.frequency && b.ev > a.ev) ? b : a));
  top.frequency = Math.round((top.frequency + drift) * 10) / 10;

  const gtoBest = leadingAction(baseResult.actions);
  const exploitBest = leadingAction(actions);
  const flipped = Boolean(gtoBest && exploitBest && gtoBest.id !== exploitBest.id);
  const headline = flipped
    ? `Exploit vs ${meta.label}: shift from ${gtoBest.label} to ${exploitBest.label} (${exploitBest.frequency}%)`
    : `Exploit vs ${meta.label}: ${exploitBest.label} (${exploitBest.frequency}% vs ${gtoBest.frequency}% GTO)`;

  return {
    profileId,
    profileLabel: meta.label,
    trait: meta.trait,
    actions,
    gtoBest,
    exploitBest,
    flipped,
    headline,
    note,
  };
}

export function calculateStrategy(state, solverProvider, { group, exploit = false } = {}) {
  const context = decisionContext(state, equityData(state));
  const solved = decisionBenchmark(state, solverProvider);
  const exact = solved.exact ? solved : null;
  const evidence = solved.solverMeta;
  const baseline = studyActions(solved.actions, context, group);
  const foldEv = baseline.find(({ id }) => id === 'fold')?.ev;
  const actions = baseline.map((action) => {
    const { pro, con } = describeForces(action, context, state, group ? null : evidence, foldEv);
    return { ...action, pro: action.pro ?? pro, con: action.con ?? con };
  });
  const pivot = analyzeComparisons(state, context, actions, solverProvider, exact, group);
  const factors = describeFactors(state, context, pivot.factors, evidence);
  const takeaway = decisionTakeaway(actions, factors);
  const baseResult = {
    actions,
    factors,
    summary: exact?.summary ?? (takeaway || leadingAction(actions)?.pro || 'The hand is complete.'),
    takeaway,
    pivot: exact?.pivot ?? pivot.text,
    pivotChange: pivot.change,
    source: exact?.source ?? solved.source,
    solverOrigin: exact?.solverOrigin,
    solverMeta: exact ? (exact.solverMeta ?? { algorithm: 'Imported-Solver' }) : evidence,
    exact: Boolean(exact),
    grouped: group ?? null,
    multiwayEstimate: !exact && !context.preflop && (state.playersInPot ?? state.activePositions?.length ?? 2) > 2,
    equity: context.equity * 100,
    potOdds: context.potOdds === null ? null : context.potOdds * 100,
    mdf: context.mdf === null ? null : context.mdf * 100,
  };
  baseResult.confidence = solverConfidence(baseResult);
  const exploitInfo = calculateExploitStrategy(state, baseResult);
  if (exploit && exploitInfo) {
    return {
      ...baseResult,
      actions: exploitInfo.actions,
      gtoActions: baseResult.actions,
      summary: exploitInfo.note,
      takeaway: exploitInfo.note,
      source: `${baseResult.source} · Exploit vs ${exploitInfo.profileLabel}`,
      exploit: exploitInfo,
      exploitActive: true,
      confidence: solverConfidence({ ...baseResult, exploitActive: true }),
    };
  }
  return {
    ...baseResult,
    exploit: exploitInfo,
    exploitActive: false,
  };
}

export function createCoachingProvider(endpoint, fetcher = globalThis.fetch) {
  if (!endpoint || typeof fetcher !== 'function') throw new TypeError('A coaching endpoint is required.');
  return async (state, strategy, { signal } = {}) => {
    const response = await fetcher(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ spot: strategyMatch(state), strategy }),
      signal,
    });
    if (!response.ok) throw new Error(`Coaching endpoint returned ${response.status}.`);
    const result = await response.json();
    if (typeof result?.summary !== 'string' || typeof result?.pivot !== 'string') throw new TypeError('The coaching response needs summary and pivot text.');
    const actions = Array.isArray(result.actions) ? result.actions.filter((action) => typeof action?.id === 'string' && typeof action.pro === 'string' && typeof action.con === 'string') : [];
    return { summary: result.summary, pivot: result.pivot, actions };
  };
}

// ---------- Continuous bet sizing & Ganzfried–Sandholm action translation ----------
const roundBB = (n) => Math.round(n * 100) / 100;

/**
 * Pseudo-harmonic action translation weight (Ganzfried & Sandholm, 2013).
 * Maps an off-tree wager `targetSize` between discrete solver sizes `sizeA < sizeB`
 * while preserving pot-odds geometry. Returns weight wA in [0, 1] for sizeA (wB = 1 - wA).
 */
export function pseudoHarmonicWeight(sizeA, sizeB, targetSize, pot) {
  const safePot = Math.max(0.1, Number(pot) || 1);
  const a = Math.max(0, sizeA) / safePot;
  const b = Math.max(a, sizeB) / safePot;
  const x = Math.max(0, targetSize) / safePot;
  if (b - a < 1e-9 || x <= a) return 1;
  if (x >= b) return 0;
  return clamp(((b - x) * (1 + a)) / ((b - a) * (1 + x)), 0, 1);
}

/**
 * Returns legal wager bounds and candidates for the sizing benchmark,
 * or null when no bet/raise is legally available (e.g., facing an all-in).
 */
export function betSizeBounds(state) {
  if (!state || state.complete || state.effectiveStack <= 0) return null;
  const toCall = Math.min(state.toCall ?? 0, state.effectiveStack);
  const maxSize = roundBB(state.effectiveStack);
  if (maxSize <= toCall + 0.01) return null;

  const pot = Math.max(0.5, state.pot ?? 1);
  const preflop = state.street === 'preflop';
  const isRaise = preflop || toCall > 0;
  let minSize;
  if (isRaise) {
    minSize = Math.min(maxSize, minimumRaiseSize(state));
  } else {
    minSize = Math.min(maxSize, roundBB(Math.max(1, pot * 0.2)));
  }

  const rawPresets = [];
  if (preflop && state.spotType === 'rfi') {
    for (const bbSize of [2, 2.5, 3, 4]) rawPresets.push({ label: `${bbSize} BB`, size: bbSize });
  } else if (preflop) {
    const committed = state.heroCommitted ?? preflopCommitted(state);
    const facedBet = Math.max(2, roundBB(committed + toCall));
    for (const mult of [2.5, 3, 4]) rawPresets.push({ label: `${mult}×`, size: roundBB(facedBet * mult - committed) });
  } else if (toCall > 0) {
    rawPresets.push({ label: 'Min', size: minSize });
    rawPresets.push({ label: '2.5×', size: roundBB(toCall * 2.5) });
    rawPresets.push({ label: 'Pot', size: potSizedWager(pot, toCall, 1) });
  } else {
    for (const pct of [33, 50, 75, 125]) rawPresets.push({ label: `${pct}%`, size: roundBB(Math.max(1, (pot * pct) / 100)) });
  }
  rawPresets.push({ label: 'All-in', size: maxSize });

  const presets = [];
  for (const item of rawPresets) {
    const s = roundBB(clamp(item.size, minSize, maxSize));
    if (presets.every((p) => Math.abs(p.size - s) >= 0.15)) {
      presets.push({ label: s >= maxSize - 0.05 ? 'All-in' : item.label, size: s });
    }
  }

  return { minSize, maxSize, isRaise, presets };
}

function scoreContinuousWager(state, context, size) {
  const pot = Math.max(state.pot, 0.1);
  const { equity, rangeEquity, nutEdge, realization, toCall, firstIn, inPosition, preflop, heroNut, blockerEdge, boardPressure, spr } = context;
  const stackCommitment = Math.max(state.effectiveStack, 0.1);
  const relativeSize = size / pot;
  const stackShare = clamp(size / stackCommitment, 0, 1);
  const isAllIn = size >= roundBB(state.effectiveStack);

  const pressure = Math.log1p(relativeSize) * 0.27;
  const rangeEdge = rangeEquity - 0.5;
  const foldRate = clamp(
    (firstIn ? 0.46 : toCall ? 0.16 : 0.23) + pressure + rangeEdge * 0.67 + blockerEdge * 0.56 + nutEdge * 0.34 - boardPressure * 0.45 + (inPosition ? 0.045 : -0.025),
    0.06,
    0.92,
  );
  const selectionPressure = (0.06 + Math.min(0.28, relativeSize * 0.095) + boardPressure * 0.28) * (1 - equity);
  const callEquity = clamp(equity - selectionPressure, 0.015, 0.995) * realization;
  const opponentContribution = firstIn ? size : Math.max(0, size - toCall);
  let ev = foldRate * pot + (1 - foldRate) * (callEquity * (pot + size + opponentContribution) - size);

  let preference;
  if (preflop) {
    const positionAdjustment = openAdjustment(state.heroPosition, state.players);
    const openThreshold = 0.57 + positionAdjustment;
    const idealRel = firstIn ? 2.5 / pot : (reraiseTo(state) - preflopCommitted(state)) / pot;
    const oversizeRatio = Math.max(0, relativeSize - Math.max(idealRel, 1.8));
    preference = firstIn ? (equity - openThreshold) * 2.1 : (equity - 0.62) * 1.05 + blockerEdge * 0.28;
    // Penalize gratuitous preflop oversizing smoothly so 2.5x–3.5x stays preferred over random 15x opens
    preference -= Math.min(1.6, oversizeRatio * 0.18) * (1 - equity * 0.35);
  } else {
    // Smooth interpolation between small-bet range regime (alpha=0) and large-bet polarized regime (alpha=1)
    const alpha = clamp((relativeSize - 0.33) / 0.42, 0, 1);
    const equitySlope = 0.19 + alpha * 0.36;
    const smallBonus = (1 - alpha) * (0.06 - boardPressure * 0.22);
    const largeBonus = alpha * (boardPressure * 0.19);
    const nutBonus = heroNut ? clamp((relativeSize - 0.5) / 0.35, 0, 1) * 0.11 : 0;
    preference = rangeEdge * 0.45 + nutEdge * 0.63 + blockerEdge * 0.27 + (equity - 0.62) * equitySlope + smallBonus + largeBonus + nutBonus;
  }

  // Smooth overbet / deep-commitment discipline (continuous into All-In, no step jump)
  const overbetThreshold = pot * (preflop ? 2.3 : 1.5);
  const excess = Math.max(0, size - overbetThreshold);
  if (excess > 0) {
    const ramp = clamp(excess / Math.max(pot * 1.2, 1), 0, 1);
    ev -= excess * (1 - equity * 0.46) * (preflop ? 0.91 : 0.7) * (0.45 + 0.55 * ramp);
  }
  const commitRamp = clamp((stackShare - 0.45) / 0.55, 0, 1);
  if (commitRamp > 0) {
    const deepPenalty = (0.57 + Math.min(1.5, spr * 0.21) + (1 - equity) * 0.21) * (commitRamp ** 1.4);
    preference -= deepPenalty;
    if (spr <= 1.15 && equity > 0.68) preference += 0.43 * commitRamp;
  }

  const potPct = Math.round((size / pot) * 100);
  const isRaise = preflop || toCall > 0;
  const id = isAllIn ? 'all-in' : isRaise ? 'raise' : potPct <= 50 ? 'bet-small' : 'bet-large';
  const label = isAllIn ? 'All-in' : isRaise ? `Raise to ${roundBB(size + (state.heroCommitted ?? 0))} BB` : `Bet ${potPct}%`;
  return { id, label, size: roundBB(size), ev, foldRate, score: ev / pot + preference, potPct };
}

// ---------- Size curves shared by evaluateCustomSizing() and sizingGuide() ----------

/**
 * Preflop raise sizes: the 169-hand chart decides how often to raise; this scores the size.
 * The standard size is the engine's default raise (2–2.5 BB opens, re-raises ~3x the bet faced
 * in position and ~4x out of position, see reraiseTo()). EV falls off with the squared log-distance
 * from it, so a size 20% away costs little and a min-raise 3-bet or a deep jam costs a lot.
 */
function preflopSizeModel(state, context, bounds, passiveLegal) {
  const pot = Math.max(state.pot, 0.1);
  const legalRaise = legalActions(state).find((a) => a.id === 'raise');
  let ideal = clamp(legalRaise?.size ?? bounds.minSize, bounds.minSize, bounds.maxSize);
  // With little behind, the standard re-raise is a jam.
  if (ideal >= state.effectiveStack * 0.45) ideal = bounds.maxSize;
  const jamIdeal = ideal >= bounds.maxSize - 0.05;
  const idealAction = { id: jamIdeal ? 'all-in' : 'raise', label: jamIdeal ? 'All-in' : `Raise to ${roundBB(ideal + preflopCommitted(state))} BB`, size: ideal };
  const base = solvePreflopGto(state, [...passiveLegal, idealAction], context.equity);
  const baseEv = base.actions.at(-1).ev;
  const scale = 0.5 * Math.max(pot, 3);
  const penalty = (size) => {
    if (jamIdeal && size >= bounds.maxSize - 0.05) return 0;
    const ratio = Math.log(Math.max(0.01, size) / ideal);
    return roundBB(Math.min(30, scale * ratio * ratio));
  };
  return { ideal, base, penalty, evAt: (size) => roundBB(baseEv - penalty(size)) };
}

/** Postflop sizes tested with the DCFR solver: the presets plus a geometric spread of legal sizes. */
function postflopSizeGrid(bounds) {
  const { minSize, maxSize } = bounds;
  const spread = Array.from({ length: 7 }, (_, i) => roundBB(minSize * (maxSize / minSize) ** (i / 6)));
  return [...new Set([...bounds.presets.map((p) => p.size), ...spread].map((x) => roundBB(clamp(x, minSize, maxSize))))].sort((a, b) => a - b);
}

/**
 * Size discipline on top of the DCFR solve. The in-browser tree is small, so its wager EV is nearly flat
 * across sizes (a 33x-pot flop jam can score like a min-raise). Measure the squared log-distance from a
 * standard size (bets ~2/3 pot, raises ~3x the bet, the engine's default) and charge for it: solver
 * differences still decide between nearby sizes, but ties go to the standard size and absurd sizes cost.
 * No charge for jamming when the stack is already small next to the pot.
 */
function postflopSizePenalty(state, bounds, size) {
  const pot = Math.max(state.pot, 0.1);
  const toCall = Math.min(state.toCall ?? 0, state.effectiveStack);
  const standard = clamp(toCall > 0 ? toCall + (pot + toCall) * 0.65 : pot * 0.66, bounds.minSize, bounds.maxSize);
  if (size >= bounds.maxSize - 0.05 && bounds.maxSize <= pot * 1.5) return 0;
  const ratio = Math.log(Math.max(0.01, size) / standard);
  return roundBB(Math.min(30, 0.15 * pot * ratio * ratio));
}

function postflopSizeCurve(state, bounds, passiveLegal) {
  const pot = Math.max(state.pot, 0.1);
  return postflopSizeGrid(bounds).map((size) => {
    const potPct = Math.round((size / pot) * 100);
    const allIn = size >= bounds.maxSize - 0.05;
    const id = allIn ? 'all-in' : bounds.isRaise ? 'raise' : potPct <= 50 ? 'bet-small' : 'bet-large';
    const solved = solvePostflopCfr(state, [...passiveLegal, { id, label: `${size} BB`, size, potPct }]);
    return { size, potPct, ev: roundBB(solved.actions.at(-1).ev - postflopSizePenalty(state, bounds, size)) };
  });
}

/**
 * Evaluates a player's arbitrary continuous bet/raise size robustly and defensibly:
 * - Evaluates a 1-sizing constrained equilibrium (passive options vs the exact chosen wager)
 *   to avoid duplicate-action frequency dilution ("Red Bus / Blue Bus").
 * - When an imported solver dataset matches the node, translates off-tree sizes using
 *   Ganzfried & Sandholm's (2013) pseudo-harmonic action translation.
 * - Sweeps the legal sizing curve to report how the chosen size's EV compares to the best sizing.
 */
export function evaluateCustomSizing(state, customSizeBB, solverProvider) {
  const bounds = betSizeBounds(state);
  if (!bounds || !Number.isFinite(customSizeBB) || customSizeBB <= 0) return calculateStrategy(state, solverProvider);

  const size = roundBB(clamp(customSizeBB, bounds.minSize, bounds.maxSize));
  const pot = Math.max(state.pot, 0.1);
  const potPct = Math.round((size / pot) * 100);
  const context = decisionContext(state, equityData(state));
  const legal = legalActions(state);

  // Passive baseline actions at this decision point
  const passiveLegal = legal.filter((a) => a.id === 'fold' || a.id === 'check' || a.id === 'call');
  const exact = readExact(state, solverProvider, legal);

  let finalActions;
  let bestSized;
  let method = 'constrained-equilibrium';
  let methodNote = '1-sizing constrained distribution — evaluates passive lines against your chosen wager to prevent multi-size frequency dilution.';
  let source = 'Training estimate · Custom sizing';
  let isExact = false;

  if (exact) {
    const exactPassive = exact.actions.filter((a) => a.id === 'fold' || a.id === 'check' || a.id === 'call');
    // A real solver can return extra solved sizes (sizeCurve) beyond the legal buttons.
    const exactAgg = (exact.sizeCurve?.length ? exact.sizeCurve.map((p) => ({ ...p, id: 'curve', label: `${p.size} BB` })) : exact.actions)
      .filter((a) => !['fold', 'check', 'call'].includes(a.id))
      .filter((a) => a.size >= bounds.minSize && a.size <= bounds.maxSize)
      .sort((a, b) => a.size - b.size);

    if (exactAgg.length) {
      const lower = [...exactAgg].reverse().find((a) => a.size <= size) ?? exactAgg[0];
      const upper = exactAgg.find((a) => a.size >= size) ?? exactAgg.at(-1);
      const solvedWager = exactAgg.find((wager) => wager.size === size);
      const wA = pseudoHarmonicWeight(lower.size, upper.size, size, pot);
      const wB = 1 - wA;
      const translatedEv = solvedWager?.ev ?? lower.ev * wA + upper.ev * wB;
      const totalAggFreq = exactAgg.reduce((s, a) => s + a.frequency, 0);
      const passiveSum = exactPassive.reduce((s, a) => s + a.frequency, 0);
      const completeMix = Boolean(solvedWager) && !exact.solverMeta?.projectedWagers
        && Math.abs(passiveSum + solvedWager.frequency - 100) < 0.001
        && exactAgg.every((wager) => wager === solvedWager || wager.frequency === 0);
      // Scale aggressive share smoothly toward the translated branch's EV vs best solver EV
      bestSized = exactAgg.reduce((best, action) => action.ev > best.ev ? action : best);
      const evPenalty = Math.max(0, bestSized.ev - translatedEv);
      const retain = clamp(Math.exp(-evPenalty / Math.max(0.25, pot * 0.18)), 0.1, 1);
      const aggFreq = roundBB(totalAggFreq * retain);
      const passiveTarget = Math.max(0, 100 - aggFreq);
      const scaledPassive = completeMix ? exactPassive : exactPassive.map((a, i) => {
        const freq = passiveSum > 0 ? roundBB((a.frequency / passiveSum) * passiveTarget) : (i === 0 ? passiveTarget : 0);
        return { ...a, frequency: freq };
      });
      const fixedPassiveSum = scaledPassive.reduce((s, a) => s + a.frequency, 0);
      const finalAggFreq = completeMix ? solvedWager.frequency : Math.max(0, Math.round((100 - fixedPassiveSum) * 10) / 10);
      const isAllIn = size >= bounds.maxSize;
      const customId = isAllIn ? 'all-in' : bounds.isRaise ? 'raise' : potPct <= 50 ? 'bet-small' : 'bet-large';
      const customLabel = isAllIn ? 'All-in' : bounds.isRaise ? `Raise to ${roundBB(size + (state.heroCommitted ?? 0))} BB` : `Bet ${potPct}%`;
      finalActions = [
        ...scaledPassive,
        { id: customId, label: customLabel, size, frequency: finalAggFreq, ev: translatedEv, potPct },
      ];
      isExact = completeMix;
      if (completeMix) {
        method = 'solver-exact';
        source = exact.source;
        methodNote = 'Wager EV and frequencies came directly from the same tree.';
      } else if (solvedWager) {
        method = 'solver-size-reference';
        source = `${exact.source} · Matched wager EV, estimated mix`;
        methodNote = 'The solver supplied this wager’s EV. The one-size frequencies are estimated from the wider tree.';
      } else {
        method = 'pseudo-harmonic';
        source = `${exact.source} · Pseudo-harmonic translation`;
        methodNote = `Ganzfried–Sandholm pseudo-harmonic translation between ${lower.label} (${lower.size} BB) and ${upper.label} (${upper.size} BB) solver nodes.`;
      }
    }
  }

  let solverMeta = null;

  if (!finalActions) {
    const isAllIn = size >= bounds.maxSize - 0.05;
    const customId = isAllIn ? 'all-in' : bounds.isRaise ? 'raise' : potPct <= 50 ? 'bet-small' : 'bet-large';
    const customLabel = isAllIn ? 'All-in' : bounds.isRaise ? `Raise to ${roundBB(size + (state.heroCommitted ?? 0))} BB` : `Bet ${potPct}%`;
    const customAction = { id: customId, label: customLabel, size, potPct };

    if (state.street !== 'preflop' && state.board?.length >= 3) {
      // Solve exact 1-sizing constrained Nash Equilibrium DCFR subgame for this exact slider wager!
      const solved = solvePostflopCfr(state, [...passiveLegal, customAction]);
      const sizeCost = postflopSizePenalty(state, bounds, size);
      finalActions = solved.actions.map((a, i) => (i === solved.actions.length - 1 ? { ...a, ev: roundBB(a.ev - sizeCost) } : a));
      solverMeta = solved.solverMeta;
      method = 'dcfr-constrained';
      source = `DCFR Nash · Custom sizing (${solved.solverMeta.exploitabilityPct}% exploitability estimate)`;
      methodNote = `1-sizing constrained Discounted CFR Nash equilibrium (${solved.solverMeta.iterations} iters, ${solved.solverMeta.exploitabilityPct}% pot exploitability) for your exact ${size} BB (${potPct}% pot) wager.`;

      // Compare the chosen wager with DCFR solves on the same size grid sizingGuide() draws (cached).
      bestSized = { ...finalActions.at(-1), potPct };
      for (const point of postflopSizeCurve(state, bounds, passiveLegal)) {
        if (point.ev > bestSized.ev) bestSized = point;
      }
    } else {
      // Preflop custom sizing: the chart decides how often to raise; the size is scored against the
      // standard size for the spot (2–2.5 BB opens, ~3x/4x re-raises from the bet faced, see reraiseTo()).
      const model = preflopSizeModel(state, context, bounds, passiveLegal);
      const penalty = model.penalty(size);
      const gtoAgg = model.base.actions.at(-1);
      const retain = clamp(Math.exp(-penalty / Math.max(0.5, pot * 0.3)), 0.02, 1);
      const newAggFreq = Math.round(gtoAgg.frequency * retain * 10) / 10;
      const drop = Math.round((gtoAgg.frequency - newAggFreq) * 10) / 10;
      // Raises given up at an off size go to the best passive line (call with AA, fold or call with a mixed hand).
      const sink = model.base.actions.slice(0, -1)
        .reduce((a, b) => (!a || b.ev > a.ev + 0.005 || (Math.abs(b.ev - a.ev) <= 0.005 && b.frequency > a.frequency) ? b : a), null)?.id;
      finalActions = [
        ...model.base.actions.slice(0, -1).map((a) => (a.id === sink ? { ...a, frequency: Math.round((a.frequency + drop) * 10) / 10 } : a)),
        { ...customAction, frequency: newAggFreq, ev: model.evAt(size) },
      ];
      // Re-normalize to exact 100.0%
      const fSum = finalActions.reduce((s, a) => s + a.frequency, 0);
      if (Math.abs(fSum - 100) > 0.01 && finalActions.length) {
        finalActions[0].frequency = Math.max(0, Math.round((finalActions[0].frequency + (100 - fSum)) * 10) / 10);
      }
      solverMeta = model.base.solverMeta;
      source = `${model.base.source} · Custom sizing`;
      bestSized = { size: model.ideal, potPct: Math.round((model.ideal / pot) * 100), ev: model.evAt(model.ideal) };
    }
  }

  if (!bestSized) {
    const legalGrid = Array.from({ length: 101 }, (_, i) =>
      roundBB(bounds.minSize + (bounds.maxSize - bounds.minSize) * (i / 100) ** 2));
    const candidates = new Set([size, ...legalGrid, ...bounds.presets.map((preset) => preset.size)]);
    bestSized = [...candidates].map((candidate) => scoreContinuousWager(state, context, candidate))
      .reduce((best, scored) => scored.ev > best.ev ? scored : best);
  }
  const chosenAction = finalActions.at(-1);
  const chosenEv = chosenAction.ev;
  const bestOverallEv = Math.max(bestSized.ev, ...finalActions.map((a) => a.ev));
  const evDiffVsOptimal = roundBB(chosenEv - bestSized.ev);
  const sizingQuality = evDiffVsOptimal >= -0.08 ? 'optimal' : evDiffVsOptimal >= -0.3 ? 'viable' : 'suboptimal';

  const foldEv = finalActions.find(({ id }) => id === 'fold')?.ev;
  const enrichedActions = studyActions(finalActions, context).map((action) => {
    const { pro, con } = describeForces(action, context, state, solverMeta, foldEv);
    return { ...action, pro: action.pro ?? pro, con: action.con ?? con };
  });

  // Use the same full tree for the action grade and its explanation.
  const actionLevel = calculateStrategy(state, solverProvider, { group: bounds.isRaise ? 'raise' : 'bet' });
  const factors = describeFactors(state, context, {}, solverMeta);
  const takeaway = decisionTakeaway(enrichedActions, factors);
  const fromReference = method === 'solver-exact' || method === 'solver-size-reference';
  const sizingConfidence = fromReference
    ? { bars: actionLevel.confidence.bars, reason: 'The reference supplies EV for the wager you chose.' }
    : { bars: 1, reason: method === 'pseudo-harmonic'
      ? 'The wager was outside the solved sizes. Its EV is estimated from the size curve.'
      : 'The sizing grade uses a training estimate.' };

  return {
    actions: enrichedActions,
    actionLevel,
    factors,
    summary: takeaway || leadingAction(enrichedActions)?.pro,
    takeaway,
    pivot: actionLevel.pivot,
    pivotChange: null,
    source,
    solverMeta,
    exact: isExact,
    equity: context.equity * 100,
    potOdds: context.potOdds === null ? null : context.potOdds * 100,
    mdf: context.mdf === null ? null : context.mdf * 100,
    sizingMeta: {
      size,
      potPct,
      minSize: bounds.minSize,
      maxSize: bounds.maxSize,
      optimalSize: bestSized.size,
      optimalPotPct: bestSized.potPct,
      bestOverallEv: roundBB(bestOverallEv),
      evDiffVsOptimal,
      quality: sizingQuality,
      method,
      methodNote,
      confidence: sizingConfidence,
    },
  };
}

/**
 * The sizing picture for a bet/raise decision, for drawing on a slider or a verdict:
 * the best size, the sizes within 0.08 BB of it ("best zone", graded optimal) and within
 * 0.3 BB ("fine zone", graded viable), plus every solved size when an imported solver
 * tree matches. Reads the same size curves as evaluateCustomSizing (preflop size model,
 * DCFR size grid postflop, pseudo-harmonic translation for imported trees), so a size it
 * shows as best grades optimal there, and a real solver provider drops in without changing callers.
 * Returns null when no bet or raise is legal.
 */
export function sizingGuide(state, solverProvider) {
  const bounds = betSizeBounds(state);
  if (!bounds || bounds.maxSize <= bounds.minSize) return null;
  const pot = Math.max(state.pot, 0.1);
  const context = decisionContext(state, equityData(state));
  const legal = legalActions(state);
  const passiveLegal = legal.filter((a) => a.id === 'fold' || a.id === 'check' || a.id === 'call');
  const exact = readExact(state, solverProvider, legal);
  const solved = (exact?.sizeCurve?.length ? exact.sizeCurve.map((p) => ({ ...p, label: `${p.size} BB` })) : exact?.actions ?? [])
    .filter((a) => !['fold', 'check', 'call'].includes(a.id) && a.size >= bounds.minSize && a.size <= bounds.maxSize)
    .sort((a, b) => a.size - b.size);
  const fineGrid = () => [...new Set([
    ...Array.from({ length: 121 }, (_, i) => roundBB(bounds.minSize + (bounds.maxSize - bounds.minSize) * (i / 120) ** 2)),
    ...bounds.presets.map((p) => p.size),
  ])].sort((a, b) => a - b);

  let curve;
  let anchor = null;
  if (solved.length) {
    const evAt = (size) => {
      const lower = [...solved].reverse().find((a) => a.size <= size) ?? solved[0];
      const upper = solved.find((a) => a.size >= size) ?? solved.at(-1);
      const w = pseudoHarmonicWeight(lower.size, upper.size, size, pot);
      return lower.ev * w + upper.ev * (1 - w);
    };
    // With a solver tree, only sizes between its solved sizes can be judged, and the best is a solved one.
    curve = [...new Set([...fineGrid(), ...solved.map((a) => a.size)])].sort((a, b) => a - b)
      .filter((size) => size >= solved[0].size && size <= solved.at(-1).size)
      .map((size) => ({ size, ev: evAt(size) }));
  } else if (state.street === 'preflop' || !state.board?.length) {
    const model = preflopSizeModel(state, context, bounds, passiveLegal);
    curve = [...new Set([...fineGrid(), model.ideal])].sort((a, b) => a - b).map((size) => ({ size, ev: model.evAt(size) }));
    anchor = model.ideal;
  } else {
    curve = postflopSizeCurve(state, bounds, passiveLegal);
  }
  const top = solved.length ? solved.reduce((a, b) => (b.ev > a.ev ? b : a)) : null;
  if (top) anchor = top.size;
  const best = anchor !== null ? curve.find((point) => point.size === anchor) : curve.reduce((a, b) => (b.ev > a.ev ? b : a));
  const zone = (slack) => {
    // The contiguous run of sizes around the best one whose EV is within `slack`.
    const i = curve.indexOf(best);
    let lo = i; let hi = i;
    while (lo > 0 && best.ev - curve[lo - 1].ev <= slack) lo -= 1;
    while (hi < curve.length - 1 && best.ev - curve[hi + 1].ev <= slack) hi += 1;
    return { min: curve[lo].size, max: curve[hi].size };
  };
  return {
    minSize: bounds.minSize,
    maxSize: bounds.maxSize,
    isRaise: bounds.isRaise,
    committed: state.heroCommitted ?? 0,
    bestSize: best.size,
    bestPotPct: Math.round((best.size / pot) * 100),
    best: zone(0.08),
    fine: zone(0.3),
    solved: solved.map((a) => ({ size: a.size, frequency: a.frequency, label: a.label })),
    source: solved.length ? exact.source : 'Training estimate',
    exact: Boolean(solved.length),
  };
}

// ---------- Verdict data: the action grade and the separate size grade (used by app.js) ----------

/** Action grade: 'good' (Correct), 'mixed' (Defensible) or 'miss' (Poor choice). */
export function actionTone(action, actions, evBenchmark = null) {
  const best = leadingAction(actions);
  if (action.offTree || action.evModel) {
    const tone = action.offTree ? 'mixed' : action.id === best.id || action.frequency >= 40 ? 'good' : action.frequency >= 10 ? 'mixed' : 'miss';
    return { tone, loss: 0, best, evComparable: false };
  }
  const bestEv = Math.max(evBenchmark ?? -Infinity, ...actions.filter((a) => !a.offTree && !a.evModel).map((a) => a.ev));
  const loss = Math.max(0, roundBB(bestEv - action.ev));
  const tone = action.id === best.id || action.frequency >= 40 || loss <= 0.04 ? 'good' : action.frequency >= 10 || loss <= 0.15 ? 'mixed' : 'miss';
  return { tone, loss, best };
}

/** Size grade for a sized bet/raise: Best size / Fine size / Too big / Too small, and what the size alone cost. */
export function sizeGrade(meta, guide) {
  if (!meta) return null;
  const bestSize = guide?.bestSize ?? meta.optimalSize;
  const inBest = guide ? meta.size >= guide.best.min - 0.01 && meta.size <= guide.best.max + 0.01 : meta.quality === 'optimal';
  const inFine = guide ? meta.size >= guide.fine.min - 0.01 && meta.size <= guide.fine.max + 0.01 : meta.quality !== 'suboptimal';
  const tone = inBest ? 'good' : inFine ? 'mixed' : 'miss';
  const word = inBest ? 'Best size' : inFine ? 'Fine size' : meta.size > bestSize ? 'Too big' : 'Too small';
  const cost = roundBB(Math.abs(Math.min(0, meta.evDiffVsOptimal)));
  return { tone, word, bestSize, size: meta.size, loss: inBest ? 0 : cost };
}

/**
 * Everything the verdict card shows after a sized bet/raise: the action is graded with the strategy's
 * frequencies (every size merged into one Bet/Raise), and the size gets its own grade, but only when
 * betting/raising was not the wrong action. A missed size never changes the action grade.
 */
export function raiseVerdict(state, size, solverProvider) {
  const evaluated = evaluateCustomSizing(state, size, solverProvider);
  if (!evaluated.sizingMeta) return null;
  const actions = evaluated.actionLevel.actions;
  const action = actions.at(-1);
  const { tone, loss, best } = actionTone(action, actions);
  const guide = sizingGuide(state, solverProvider);
  const size_ = tone === 'miss' ? null : sizeGrade(evaluated.sizingMeta, guide);
  return { evaluated, guide, actions, action, best, tone, loss, sizeGrade: size_ };
}
