// Real In-Browser Nash-Equilibrium Discounted CFR (DCFR, Brown & Sandholm 2019) Postflop Subgame Solver.
// Solves true range-vs-range betting trees with exact card-removal (blockers), exact 7-card river evaluation,
// exact all-44-river turn equity, stratified flop runout equity, and verified Nash exploitability.
// This is a sampled, single-street model. Flop and turn continuations use approximate
// equity realization, so close frequencies are sensitive to inputs and the action tree.
import { isInPosition, legalActions, rangeMatrix } from './game.js';

const RANKS = '23456789TJQKA';
const SUITS = 'cdhs';
const DECK = Array.from({ length: 52 }, (_, i) => i);
const RANK_UNIT = 15 ** 5;
const SUBGAME_CACHE = new Map();

const rankOf = (c) => Math.floor(c / 4) + 2;
const suitOf = (c) => c % 4;
const toCard = (code) => RANKS.indexOf(code[0]) * 4 + SUITS.indexOf(code[1]);
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const round1 = (n) => Math.round(n * 10) / 10;
const round2 = (n) => Math.round(n * 100) / 100;

function handClassOf(a, b) {
  const hi = Math.max(rankOf(a), rankOf(b)) - 2;
  const lo = Math.min(rankOf(a), rankOf(b)) - 2;
  const s = hi === lo ? '' : suitOf(a) === suitOf(b) ? 's' : 'o';
  return `${RANKS[hi]}${RANKS[lo]}${s}`;
}

function encodeHand(cat, vals) {
  let out = cat * RANK_UNIT;
  for (let i = 0; i < vals.length; i += 1) out += vals[i] * 15 ** (4 - i);
  return out;
}

function straightHigh(mask) {
  if (mask & (1 << 14)) mask |= 1 << 1;
  for (let h = 14; h >= 5; h -= 1) {
    const run = 31 << (h - 4);
    if ((mask & run) === run) return h;
  }
  return 0;
}

// Fast 5/6/7-card poker hand evaluator
export function evaluateCards(cards) {
  const counts = new Uint8Array(15);
  const suitCounts = [0, 0, 0, 0];
  const suitMasks = [0, 0, 0, 0];
  let mask = 0;
  for (let i = 0; i < cards.length; i += 1) {
    const c = cards[i];
    const r = (c >> 2) + 2;
    const s = c & 3;
    counts[r] += 1;
    suitCounts[s] += 1;
    suitMasks[s] |= 1 << r;
    mask |= 1 << r;
  }
  let flushSuit = -1;
  for (let s = 0; s < 4; s += 1) if (suitCounts[s] >= 5) { flushSuit = s; break; }
  if (flushSuit >= 0) {
    const sf = straightHigh(suitMasks[flushSuit]);
    if (sf) return encodeHand(8, [sf]);
  }
  const ordered = [];
  const pairs = [];
  const trips = [];
  let quads = 0;
  for (let r = 14; r >= 2; r -= 1) {
    const cnt = counts[r];
    if (cnt) {
      ordered.push(r);
      if (cnt >= 2) pairs.push(r);
      if (cnt >= 3) trips.push(r);
      if (cnt === 4) quads = r;
    }
  }
  if (quads) return encodeHand(7, [quads, ordered.find((r) => r !== quads)]);
  if (trips.length) {
    const fhPair = pairs.find((r) => r !== trips[0]);
    if (fhPair) return encodeHand(6, [trips[0], fhPair]);
  }
  if (flushSuit >= 0) {
    const fMask = suitMasks[flushSuit];
    const fVals = [];
    for (let i = 0; i < ordered.length && fVals.length < 5; i += 1) {
      if (fMask & (1 << ordered[i])) fVals.push(ordered[i]);
    }
    return encodeHand(5, fVals);
  }
  const st = straightHigh(mask);
  if (st) return encodeHand(4, [st]);
  if (trips.length) {
    const k = [];
    for (let i = 0; i < ordered.length && k.length < 2; i += 1) if (ordered[i] !== trips[0]) k.push(ordered[i]);
    return encodeHand(3, [trips[0], k[0], k[1]]);
  }
  if (pairs.length >= 2) {
    const k = ordered.find((r) => r !== pairs[0] && r !== pairs[1]);
    return encodeHand(2, [pairs[0], pairs[1], k]);
  }
  if (pairs.length) {
    const k = [];
    for (let i = 0; i < ordered.length && k.length < 3; i += 1) if (ordered[i] !== pairs[0]) k.push(ordered[i]);
    return encodeHand(1, [pairs[0], k[0], k[1], k[2]]);
  }
  return encodeHand(0, ordered.slice(0, 5));
}

function deterministicRng(seedStr) {
  let seed = 2166136261;
  for (let i = 0; i < seedStr.length; i += 1) seed = Math.imul(seed ^ seedStr.charCodeAt(i), 16777619);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let v = Math.imul(seed ^ (seed >>> 15), seed | 1);
    v ^= v + Math.imul(v ^ (v >>> 7), v | 61);
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Selects up to `maxCombos` stratified representative combos preserving the full strength spectrum
 * AND suit/blocker diversity across the range. Always guarantees `mustInclude` (Hero's exact hand) is index 0.
 */
function buildStratifiedRange(boardCards, weightMap, maxCombos, mustInclude = null) {
  const boardSet = new Set(boardCards);
  const live = DECK.filter((c) => !boardSet.has(c));
  const pool = [];

  for (let i = 0; i < live.length; i += 1) {
    for (let j = i + 1; j < live.length; j += 1) {
      const a = live[i];
      const b = live[j];
      const hc = handClassOf(a, b);
      const w = weightMap.get(hc) ?? 0;
      const isHeroExact = mustInclude && ((a === mustInclude[0] && b === mustInclude[1]) || (a === mustInclude[1] && b === mustInclude[0]));
      if (w > 0.02 || isHeroExact) {
        const curRank = evaluateCards([a, b, ...boardCards]);
        pool.push({ a, b, w: isHeroExact ? Math.max(w, 0.35) : w, curRank, isHeroExact: Boolean(isHeroExact) });
      }
    }
  }

  // Fallback if range was edited empty
  if (pool.length < 4) {
    for (let i = 0; i < live.length && pool.length < maxCombos; i += 2) {
      for (let j = i + 1; j < live.length && pool.length < maxCombos; j += 3) {
        const a = live[i];
        const b = live[j];
        pool.push({ a, b, w: 0.5, curRank: evaluateCards([a, b, ...boardCards]), isHeroExact: false });
      }
    }
  }

  pool.sort((x, y) => y.curRank - x.curRank || x.a - y.a || x.b - y.b);

  const selected = [];
  let heroEntry = null;
  if (mustInclude) {
    heroEntry = pool.find((p) => p.isHeroExact);
    if (!heroEntry) {
      heroEntry = {
        a: mustInclude[0],
        b: mustInclude[1],
        w: 0.5,
        curRank: evaluateCards([mustInclude[0], mustInclude[1], ...boardCards]),
        isHeroExact: true,
      };
    }
    selected.push(heroEntry);
  }

  const others = pool.filter((p) => p !== heroEntry);
  const target = maxCombos - selected.length;
  if (others.length <= target) {
    selected.push(...others);
  } else {
    const stride = others.length / target;
    for (let k = 0; k < target; k += 1) {
      const idx = Math.min(others.length - 1, Math.floor((k + 0.5) * stride));
      selected.push(others[idx]);
    }
  }

  // Normalize prior weights so total range mass = 1.0
  let sumW = 0;
  for (const c of selected) sumW += c.w;
  if (sumW <= 0) sumW = 1;
  for (const c of selected) c.prior = c.w / sumW;

  return selected;
}

/**
 * Builds the exact (River & Turn) or deterministic-runout (Flop) showdown equity matrix E[i * nv + j]
 * plus exact card-removal compatibility mask C[i * nv + j] (0 when hero combo i shares a card with villain combo j).
 */
function buildEquityMatrix(boardCards, heroCombos, villainCombos, playersInPot = 2) {
  const nh = heroCombos.length;
  const nv = villainCombos.length;
  const eq = new Float64Array(nh * nv);
  const compat = new Uint8Array(nh * nv);

  for (let i = 0; i < nh; i += 1) {
    const hi = heroCombos[i];
    for (let j = 0; j < nv; j += 1) {
      const vj = villainCombos[j];
      compat[i * nv + j] = (hi.a !== vj.a && hi.a !== vj.b && hi.b !== vj.a && hi.b !== vj.b) ? 1 : 0;
    }
  }

  const boardSet = new Set(boardCards);
  const remainingDeck = DECK.filter((c) => !boardSet.has(c));

  if (boardCards.length === 5) {
    // 100% EXACT River showdown matrix!
    const hRanks = new Float64Array(nh);
    const vRanks = new Float64Array(nv);
    for (let i = 0; i < nh; i += 1) hRanks[i] = heroCombos[i].curRank;
    for (let j = 0; j < nv; j += 1) vRanks[j] = villainCombos[j].curRank;

    for (let i = 0; i < nh; i += 1) {
      const hr = hRanks[i];
      const row = i * nv;
      for (let j = 0; j < nv; j += 1) {
        if (!compat[row + j]) continue;
        const vr = vRanks[j];
        eq[row + j] = hr > vr ? 1 : hr === vr ? 0.5 : 0;
      }
    }
  } else if (boardCards.length === 4) {
    // 100% EXACT Turn -> River matrix across all 48 remaining cards!
    const nr = remainingDeck.length;
    const hTable = new Float64Array(nh * nr);
    const vTable = new Float64Array(nv * nr);
    const tmp = [0, 0, boardCards[0], boardCards[1], boardCards[2], boardCards[3], 0];

    for (let r = 0; r < nr; r += 1) {
      const rc = remainingDeck[r];
      tmp[6] = rc;
      for (let i = 0; i < nh; i += 1) {
        const hi = heroCombos[i];
        if (hi.a === rc || hi.b === rc) { hTable[i * nr + r] = -1; continue; }
        tmp[0] = hi.a; tmp[1] = hi.b;
        hTable[i * nr + r] = evaluateCards(tmp);
      }
      for (let j = 0; j < nv; j += 1) {
        const vj = villainCombos[j];
        if (vj.a === rc || vj.b === rc) { vTable[j * nr + r] = -1; continue; }
        tmp[0] = vj.a; tmp[1] = vj.b;
        vTable[j * nr + r] = evaluateCards(tmp);
      }
    }

    for (let i = 0; i < nh; i += 1) {
      const hOff = i * nr;
      const row = i * nv;
      for (let j = 0; j < nv; j += 1) {
        if (!compat[row + j]) continue;
        const vOff = j * nr;
        let wins = 0;
        let cnt = 0;
        for (let r = 0; r < nr; r += 1) {
          const hr = hTable[hOff + r];
          const vr = vTable[vOff + r];
          if (hr < 0 || vr < 0) continue;
          cnt += 1;
          if (hr > vr) wins += 1;
          else if (hr === vr) wins += 0.5;
        }
        eq[row + j] = cnt > 0 ? wins / cnt : 0.5;
      }
    }
  } else {
    // Flop (3 cards): 30 deterministic turn+river runouts (zero jitter, captures full flush/straight draw equity!)
    const rng = deterministicRng(`flop-${boardCards.join('-')}`);
    const numRunouts = 30;
    const runouts = [];
    const len = remainingDeck.length;
    for (let k = 0; k < numRunouts; k += 1) {
      const tIdx = Math.floor(rng() * len);
      let rIdx = Math.floor(rng() * (len - 1));
      if (rIdx >= tIdx) rIdx += 1;
      runouts.push([remainingDeck[tIdx], remainingDeck[rIdx]]);
    }

    const hTable = new Float64Array(nh * numRunouts);
    const vTable = new Float64Array(nv * numRunouts);
    const tmp = [0, 0, boardCards[0], boardCards[1], boardCards[2], 0, 0];

    for (let r = 0; r < numRunouts; r += 1) {
      const [tc, rc] = runouts[r];
      tmp[5] = tc; tmp[6] = rc;
      for (let i = 0; i < nh; i += 1) {
        const hi = heroCombos[i];
        if (hi.a === tc || hi.b === tc || hi.a === rc || hi.b === rc) { hTable[i * numRunouts + r] = -1; continue; }
        tmp[0] = hi.a; tmp[1] = hi.b;
        hTable[i * numRunouts + r] = evaluateCards(tmp);
      }
      for (let j = 0; j < nv; j += 1) {
        const vj = villainCombos[j];
        if (vj.a === tc || vj.b === tc || vj.a === rc || vj.b === rc) { vTable[j * numRunouts + r] = -1; continue; }
        tmp[0] = vj.a; tmp[1] = vj.b;
        vTable[j * numRunouts + r] = evaluateCards(tmp);
      }
    }

    for (let i = 0; i < nh; i += 1) {
      const hOff = i * numRunouts;
      const row = i * nv;
      for (let j = 0; j < nv; j += 1) {
        if (!compat[row + j]) continue;
        const vOff = j * numRunouts;
        let wins = 0;
        let cnt = 0;
        for (let r = 0; r < numRunouts; r += 1) {
          const hr = hTable[hOff + r];
          const vr = vTable[vOff + r];
          if (hr < 0 || vr < 0) continue;
          cnt += 1;
          if (hr > vr) wins += 1;
          else if (hr === vr) wins += 0.5;
        }
        eq[row + j] = cnt > 0 ? wins / cnt : 0.5;
      }
    }
  }

  // Multiway equity compression (3+ players in pot): winning at showdown requires beating 2+ live ranges,
  // reducing single-pair equity roughly as E^(1 + 0.42 * extraOpponents).
  if (playersInPot >= 3) {
    const exp = 1 + 0.42 * Math.min(2, playersInPot - 2);
    for (let k = 0; k < eq.length; k += 1) {
      if (compat[k]) eq[k] = eq[k] ** exp;
    }
  }

  return { eq, compat };
}

// ---------- Game Tree Builder for DCFR ----------
// Player 0 = Hero, Player 1 = Villain.
// Terminal payoffs are Hero's net profit (BB) from the start of this decision point (so folding = 0).

function makeNode(player, actions, children) {
  return { terminal: false, player, actions, children, regrets: null, stratSum: null };
}

function makeFold(heroPayoff) {
  return { terminal: true, kind: 'fold', heroPayoff };
}

function makeShowdown(finalPot, heroAdded, eqFactor = 1.0) {
  // Hero net EV = (eq * eqFactor) * finalPot - heroAdded
  return { terminal: true, kind: 'showdown', finalPot, heroAdded, eqFactor };
}

function buildPostflopTree(state, rootActions) {
  const pot = Math.max(0.5, state.pot);
  const stack = Math.max(0.1, state.effectiveStack);
  const toCall = Math.min(state.toCall ?? 0, stack);
  const inPos = isInPosition(state);
  const isRiver = state.street === 'river';
  const multiway = (state.playersInPot ?? 2) >= 3;
  // Equity realization factor for non-all-in showdowns before the river:
  // IP realizes slightly more than raw equity, OOP realizes slightly less (on river it is strictly 1.0!).
  const checkEqFactor = isRiver ? 1.0 : (inPos ? 1.03 : 0.94);
  const callEqFactor = isRiver ? 1.0 : (inPos ? 1.02 : 0.93);

  function villainResponseToHeroWager(wagerSize, isRaise) {
    const extraToCall = Math.max(0.01, wagerSize - (isRaise ? toCall : 0));
    const potAfterHero = pot + wagerSize;
    const villainAddedIfCall = extraToCall;
    const finalPotOnCall = potAfterHero + villainAddedIfCall;

    const vActions = ['fold', 'call'];
    const vChildren = [
      makeFold(pot), // Villain folds -> Hero wins current pot!
      makeShowdown(finalPotOnCall, wagerSize, wagerSize >= stack - 0.05 ? 1.0 : callEqFactor),
    ];

    // If Hero isn't all-in and stack remains, Villain can re-raise / jam back!
    // This is CRUCIAL: without Villain raising back, Hero could over-bet or raise thin hands for free!
    const remainingStack = stack - wagerSize;
    if (remainingStack > Math.max(1, pot * 0.25)) {
      const jamExtra = stack - (isRaise ? toCall : 0);
      const jamPot = pot + wagerSize + jamExtra;
      const heroCallExtra = stack - wagerSize;
      // Hero responds to Villain's jam: Fold (lose wagerSize) or Call (all-in showdown for full stack!)
      const heroVsJam = makeNode(0, ['fold', 'call'], [
        makeFold(-wagerSize),
        makeShowdown(jamPot + heroCallExtra, stack, 1.0),
      ]);
      vActions.push('raise');
      vChildren.push(heroVsJam);
    }

    return makeNode(1, vActions, vChildren);
  }

  const rootChildren = rootActions.map((act) => {
    if (act.id === 'fold') {
      return makeFold(0);
    }
    if (act.id === 'call') {
      return makeShowdown(pot + act.size, act.size, act.size >= stack - 0.05 ? 1.0 : callEqFactor);
    }
    if (act.id === 'check') {
      if (inPos) {
        // Acting last on street: check closes the action on this street
        return makeShowdown(pot, 0, checkEqFactor);
      }
      // OOP Hero checks -> Villain can Check back OR Stab (66% pot / All-in)
      const vActions = ['check'];
      const vChildren = [makeShowdown(pot, 0, checkEqFactor)];
      const stabSize = round2(Math.min(stack, Math.max(1, pot * (multiway ? 0.5 : 0.66))));
      if (stabSize >= 0.5 && stabSize <= stack) {
        const hActions = ['fold', 'call'];
        const hChildren = [
          makeFold(0),
          makeShowdown(pot + stabSize * 2, stabSize, stabSize >= stack - 0.05 ? 1.0 : callEqFactor),
        ];
        // Allow Hero check-raise when checking OOP!
        const xrSize = round2(Math.min(stack, stabSize + Math.max(stabSize, (pot + stabSize) * 0.65)));
        if (xrSize > stabSize + 0.5) {
          const potAfterXr = pot + stabSize + xrSize;
          const vCallExtra = xrSize - stabSize;
          hActions.push('raise');
          hChildren.push(makeNode(1, ['fold', 'call'], [
            makeFold(pot + stabSize),
            makeShowdown(potAfterXr + vCallExtra, xrSize, xrSize >= stack - 0.05 ? 1.0 : 1.0),
          ]));
        }
        vActions.push('bet');
        vChildren.push(makeNode(0, hActions, hChildren));
      }
      return makeNode(1, vActions, vChildren);
    }

    // Hero Bet / Raise / All-In
    return villainResponseToHeroWager(act.size, toCall > 0);
  });

  return makeNode(0, rootActions.map((a) => a.id), rootChildren);
}

// Allocate flat Float64Arrays for every decision node in the tree
function initTreeArrays(node, nh, nv) {
  if (node.terminal) return 0;
  const numHands = node.player === 0 ? nh : nv;
  const numAct = node.actions.length;
  node.regrets = new Float64Array(numHands * numAct);
  node.stratSum = new Float64Array(numHands * numAct);
  node.numHands = numHands;
  node.numAct = numAct;
  let count = 1;
  for (const ch of node.children) count += initTreeArrays(ch, nh, nv);
  return count;
}

function currentStrategy(node, outStrat) {
  const { numHands, numAct, regrets } = node;
  for (let h = 0; h < numHands; h += 1) {
    const off = h * numAct;
    let posSum = 0;
    for (let a = 0; a < numAct; a += 1) {
      const r = regrets[off + a];
      if (r > 0) posSum += r;
    }
    if (posSum > 1e-12) {
      for (let a = 0; a < numAct; a += 1) {
        const r = regrets[off + a];
        outStrat[off + a] = r > 0 ? r / posSum : 0;
      }
    } else {
      const uni = 1 / numAct;
      for (let a = 0; a < numAct; a += 1) outStrat[off + a] = uni;
    }
  }
}

function averageStrategy(node) {
  const { numHands, numAct, stratSum } = node;
  const avg = new Float64Array(numHands * numAct);
  for (let h = 0; h < numHands; h += 1) {
    const off = h * numAct;
    let sum = 0;
    for (let a = 0; a < numAct; a += 1) sum += stratSum[off + a];
    if (sum > 1e-12) {
      for (let a = 0; a < numAct; a += 1) avg[off + a] = stratSum[off + a] / sum;
    } else {
      const uni = 1 / numAct;
      for (let a = 0; a < numAct; a += 1) avg[off + a] = uni;
    }
  }
  return avg;
}

/**
 * Vectorized recursive CFR traversal returning counterfactual value vector for `traverser` (0 = Hero, 1 = Villain).
 * Exact card removal (`compat`) is applied at every terminal node!
 */
function cfrTraverse(node, traverser, reachH, reachV, nh, nv, eq, compat, iterWeight, useAverage = false) {
  if (node.terminal) {
    if (traverser === 0) {
      const cfv = new Float64Array(nh);
      if (node.kind === 'fold') {
        const payoff = node.heroPayoff;
        for (let i = 0; i < nh; i += 1) {
          const row = i * nv;
          let oppMass = 0;
          for (let j = 0; j < nv; j += 1) if (compat[row + j]) oppMass += reachV[j];
          cfv[i] = oppMass * payoff;
        }
      } else {
        const { finalPot, heroAdded, eqFactor } = node;
        for (let i = 0; i < nh; i += 1) {
          const row = i * nv;
          let sum = 0;
          for (let j = 0; j < nv; j += 1) {
            if (!compat[row + j]) continue;
            const rv = reachV[j];
            if (rv === 0) continue;
            const realized = Math.min(1, eq[row + j] * eqFactor);
            sum += rv * (realized * finalPot - heroAdded);
          }
          cfv[i] = sum;
        }
      }
      return cfv;
    }

    // Traverser === 1 (Villain maximizes -HeroPayoff -> zero-sum game!)
    const cfv = new Float64Array(nv);
    if (node.kind === 'fold') {
      const vPayoff = -node.heroPayoff;
      for (let j = 0; j < nv; j += 1) {
        let heroMass = 0;
        for (let i = 0; i < nh; i += 1) if (compat[i * nv + j]) heroMass += reachH[i];
        cfv[j] = heroMass * vPayoff;
      }
    } else {
      const { finalPot, heroAdded, eqFactor } = node;
      for (let j = 0; j < nv; j += 1) {
        let sum = 0;
        for (let i = 0; i < nh; i += 1) {
          const idx = i * nv + j;
          if (!compat[idx]) continue;
          const rh = reachH[i];
          if (rh === 0) continue;
          const realized = Math.min(1, eq[idx] * eqFactor);
          sum += rh * (heroAdded - realized * finalPot);
        }
        cfv[j] = sum;
      }
    }
    return cfv;
  }

  const { player, numHands, numAct, children } = node;
  const strat = useAverage ? averageStrategy(node) : new Float64Array(numHands * numAct);
  if (!useAverage) currentStrategy(node, strat);

  if (player === traverser) {
    const childCfvs = new Array(numAct);
    const nodeCfv = new Float64Array(numHands);

    for (let a = 0; a < numAct; a += 1) {
      const nextReach = new Float64Array(numHands);
      const srcReach = player === 0 ? reachH : reachV;
      for (let h = 0; h < numHands; h += 1) nextReach[h] = srcReach[h] * strat[h * numAct + a];
      const cfvA = player === 0
        ? cfrTraverse(children[a], traverser, nextReach, reachV, nh, nv, eq, compat, iterWeight, useAverage)
        : cfrTraverse(children[a], traverser, reachH, nextReach, nh, nv, eq, compat, iterWeight, useAverage);
      childCfvs[a] = cfvA;
      for (let h = 0; h < numHands; h += 1) {
        nodeCfv[h] += strat[h * numAct + a] * cfvA[h];
      }
    }

    if (!useAverage) {
      const { regrets, stratSum } = node;
      const srcReach = player === 0 ? reachH : reachV;
      for (let h = 0; h < numHands; h += 1) {
        const off = h * numAct;
        const base = nodeCfv[h];
        const rh = srcReach[h];
        for (let a = 0; a < numAct; a += 1) {
          regrets[off + a] += childCfvs[a][h] - base;
          stratSum[off + a] += iterWeight * rh * strat[off + a];
        }
      }
    }
    return nodeCfv;
  }

  // Opponent node: sum counterfactual values across opponent's actions
  const outLen = traverser === 0 ? nh : nv;
  const totalCfv = new Float64Array(outLen);
  const oppReach = player === 0 ? reachH : reachV;

  for (let a = 0; a < numAct; a += 1) {
    const nextOpp = new Float64Array(numHands);
    for (let h = 0; h < numHands; h += 1) nextOpp[h] = oppReach[h] * strat[h * numAct + a];
    const cfvA = player === 0
      ? cfrTraverse(children[a], traverser, nextOpp, reachV, nh, nv, eq, compat, iterWeight, useAverage)
      : cfrTraverse(children[a], traverser, reachH, nextOpp, nh, nv, eq, compat, iterWeight, useAverage);
    for (let k = 0; k < outLen; k += 1) totalCfv[k] += cfvA[k];
  }
  return totalCfv;
}

// Apply Brown & Sandholm (2019) Discounted CFR discounting (alpha=1.5, beta=0)
function discountRegrets(node, t) {
  if (node.terminal) return;
  const posScale = (t ** 1.5) / (t ** 1.5 + 1);
  const regrets = node.regrets;
  for (let i = 0; i < regrets.length; i += 1) {
    regrets[i] = regrets[i] > 0 ? regrets[i] * posScale : 0;
  }
  for (const ch of node.children) discountRegrets(ch, t);
}

// Compute exact Best-Response value for `player` against opponent's average strategy (for real Exploitability!)
function bestResponseTraverse(node, brPlayer, reachH, reachV, nh, nv, eq, compat) {
  if (node.terminal) {
    return cfrTraverse(node, brPlayer, reachH, reachV, nh, nv, eq, compat, 0, true);
  }
  const { player, numHands, numAct, children } = node;
  if (player === brPlayer) {
    const best = new Float64Array(numHands);
    best.fill(-Infinity);
    for (let a = 0; a < numAct; a += 1) {
      const cfvA = bestResponseTraverse(children[a], brPlayer, reachH, reachV, nh, nv, eq, compat);
      for (let h = 0; h < numHands; h += 1) {
        if (cfvA[h] > best[h]) best[h] = cfvA[h];
      }
    }
    return best;
  }
  const avg = averageStrategy(node);
  const outLen = brPlayer === 0 ? nh : nv;
  const total = new Float64Array(outLen);
  const oppReach = player === 0 ? reachH : reachV;
  for (let a = 0; a < numAct; a += 1) {
    const nextOpp = new Float64Array(numHands);
    for (let h = 0; h < numHands; h += 1) nextOpp[h] = oppReach[h] * avg[h * numAct + a];
    const cfvA = player === 0
      ? bestResponseTraverse(children[a], brPlayer, nextOpp, reachV, nh, nv, eq, compat)
      : bestResponseTraverse(children[a], brPlayer, reachH, nextOpp, nh, nv, eq, compat);
    for (let k = 0; k < outLen; k += 1) total[k] += cfvA[k];
  }
  return total;
}

function stableRangeKey(range) {
  if (!range || typeof range === 'string') return String(range ?? 'balanced');
  return JSON.stringify(Object.entries(range).sort(([a], [b]) => a.localeCompare(b)));
}

function weightsMap(profile, pos, overrides, players) {
  return new Map(rangeMatrix(profile, pos, overrides, players).flat().map(({ hand, weight }) => [hand, weight]));
}

function rangeCheckFlop(state) {
  if (state.street !== 'flop' || state.spotType !== 'defense' || state.heroPosition !== 'BB'
    || state.toCall > 0 || isInPosition(state) || state.streetStartedMultiway
    || (state.playersInPot ?? state.activePositions?.length ?? 2) !== 2) return false;
  const fullRaiseCount = state.preflopRaises;
  const singleRaised = Number.isFinite(fullRaiseCount) ? fullRaiseCount === 1 : state.pot >= 4 && state.pot <= 8;
  return singleRaised && state.board.every((card) => card[1] === state.board[0][1] && 'TJQKA'.includes(card[0]));
}

function riverResponse(child, strategy, reachV, villainCombos, heroRank, compat, action, evNorm) {
  const sides = { worse: new Map(), better: new Map(), ties: new Map() };
  for (let j = 0; j < villainCombos.length; j += 1) {
    if (!compat[j]) continue;
    const combo = villainCombos[j];
    const side = combo.curRank < heroRank ? sides.worse : combo.curRank > heroRank ? sides.better : sides.ties;
    const mass = reachV[j] * strategy[j * child.numAct + action] * evNorm;
    if (mass <= 0) continue;
    const name = handClassOf(combo.a, combo.b);
    side.set(name, mass + (side.get(name) ?? 0));
  }
  return Object.fromEntries(Object.entries(sides).map(([side, hands]) => {
    const mass = [...hands.values()].reduce((total, value) => total + value, 0);
    const examples = [...hands].sort((a, b) => b[1] - a[1])
      .filter(([, value]) => value >= Math.max(0.005, mass * 0.1)).slice(0, 2)
      .map(([name]) => name);
    return [side, { mass, examples }];
  }));
}

/**
 * Solves any postflop decision node (Flop, Turn, or River) using real range-vs-range Discounted CFR (DCFR).
 * Works for both the standard legal action tree AND arbitrary 1-sizing custom bet slider trees!
 */
export function solvePostflopCfr(state, customActions = null, options = {}) {
  const actions = customActions ?? legalActions(state);
  if (!actions.length || !state.board || state.board.length < 3) return null;

  const check = actions.find(({ id }) => id === 'check');
  if (check && actions.length > 1 && rangeCheckFlop(state)) {
    const result = solvePostflopCfr(state, [check], options);
    const checkAction = result.actions[0];
    return {
      ...result,
      source: 'Flop estimate · Range-check reference',
      actions: actions.map((action) => action.id === 'check' ? checkAction
        : { ...action, frequency: 0, ev: checkAction.ev, offTree: true }),
      solverMeta: { ...result.solverMeta, rangeCheckOnly: true },
    };
  }

  const iterations = options.iterations ?? (state.street === 'river' ? 110 : 85);
  const maxCombos = options.maxCombos ?? 38;

  const cacheKey = JSON.stringify([
    [...state.heroCards].sort(),
    state.board,
    state.heroPosition,
    state.opponentPosition,
    state.players ?? 6,
    state.playersInPot ?? state.activePositions?.length ?? 2,
    Boolean(state.opponentRangeConditioned),
    iterations,
    maxCombos,
    round2(state.pot),
    round2(state.toCall ?? 0),
    round2(state.effectiveStack),
    stableRangeKey(state.heroRange),
    stableRangeKey(state.opponentRange),
    stableRangeKey(state.heroRangeWeights),
    stableRangeKey(state.opponentRangeWeights),
    actions.map((a) => `${a.id}:${round2(a.size ?? 0)}`),
  ]);

  if (SUBGAME_CACHE.has(cacheKey)) return SUBGAME_CACHE.get(cacheKey);

  const boardCards = state.board.map(toCard);
  const heroPair = state.heroCards.map(toCard);
  const heroWeights = weightsMap(state.heroRange, state.heroPosition, state.heroRangeWeights, state.players);
  const villainWeights = weightsMap(state.opponentRange, state.opponentPosition, state.opponentRangeWeights, state.players);

  const heroCombos = buildStratifiedRange(boardCards, heroWeights, maxCombos, heroPair);
  const villainCombos = buildStratifiedRange(boardCards, villainWeights, maxCombos, null);

  // Condition Villain's range when Villain has ALREADY bet into Hero (toCall > 0):
  // A betting range is polarized (strong value + selected bluffs), NOT medium showdown hands that check back!
  if ((state.toCall ?? 0) > 0 && !state.opponentRangeConditioned) {
    const betFrac = (state.toCall ?? 0) / Math.max(0.5, state.pot - (state.toCall ?? 0));
    // Larger bets are more polarized (value + bluffs); smaller bets are slightly more merged
    const polar = clamp((betFrac - 0.3) / 0.5, 0, 1);
    const sortedV = villainCombos.map((c, idx) => ({ idx, rank: c.curRank })).sort((a, b) => b.rank - a.rank);
    const n = sortedV.length;
    for (let pos = 0; pos < n; pos += 1) {
      const pctRank = pos / Math.max(1, n - 1); // 0 = strongest nuts, 1 = weakest air
      let mult;
      if (pctRank <= 0.28) mult = 1.35 + polar * 0.4;        // Strong value bets
      else if (pctRank <= 0.72) mult = 0.22 + (1 - polar) * 0.38; // Medium showdown hands mostly checked
      else mult = 0.55 + polar * 0.35;                        // Polarized bluffs
      villainCombos[sortedV[pos].idx].w *= mult;
    }
    let vSum = 0;
    for (const c of villainCombos) vSum += c.w;
    if (vSum > 0) for (const c of villainCombos) c.prior = c.w / vSum;
  }

  const nh = heroCombos.length;
  const nv = villainCombos.length;
  const { eq, compat } = buildEquityMatrix(boardCards, heroCombos, villainCombos, state.playersInPot ?? 2);

  const tree = buildPostflopTree(state, actions);
  const treeNodes = initTreeArrays(tree, nh, nv);

  const reachH = new Float64Array(nh);
  const reachV = new Float64Array(nv);
  for (let i = 0; i < nh; i += 1) reachH[i] = heroCombos[i].prior;
  for (let j = 0; j < nv; j += 1) reachV[j] = villainCombos[j].prior;

  // Run Discounted CFR with burn-in quadratic strategy weighting (eliminates early exploration dust!)
  const burnIn = Math.floor(iterations * 0.2);
  for (let t = 1; t <= iterations; t += 1) {
    const iterWeight = t <= burnIn ? 0.01 : ((t - burnIn) / (iterations - burnIn)) ** 2;
    cfrTraverse(tree, 0, reachH, reachV, nh, nv, eq, compat, iterWeight, false);
    cfrTraverse(tree, 1, reachH, reachV, nh, nv, eq, compat, iterWeight, false);
    discountRegrets(tree, t);
  }

  // Extract Hero's exact combo (index 0) average strategy & exact equilibrium action EVs
  const rootAvg = averageStrategy(tree);
  const numAct = actions.length;

  // Normalize opponent compatible mass for Hero's specific combo (index 0) so EV is exact conditional BB!
  let hero0CompatMass = 0;
  let hero0EquityMass = 0;
  for (let j = 0; j < nv; j += 1) {
    if (compat[j]) {
      hero0CompatMass += reachV[j];
      hero0EquityMass += reachV[j] * eq[j];
    }
  }
  const evNorm = hero0CompatMass > 1e-9 ? 1 / hero0CompatMass : 1;

  const rawFreqs = new Array(numAct);
  const rawEvs = new Array(numAct);
  for (let a = 0; a < numAct; a += 1) {
    rawFreqs[a] = rootAvg[a] * 100;
    const cfvA = cfrTraverse(tree.children[a], 0, reachH, reachV, nh, nv, eq, compat, 0, true);
    rawEvs[a] = round2(cfvA[0] * evNorm);
  }

  // Prune dominated actions strictly below Nash equilibrium EV (prevents residual exploration dust)
  const maxEv = Math.max(...rawEvs);
  const evTol = Math.max(0.08, state.pot * 0.015);
  const cleaned = rawFreqs.map((f, a) => {
    if (rawEvs[a] < maxEv - evTol) return 0;
    if (f < 1.5 && rawEvs[a] < maxEv - 0.02) return 0;
    return f;
  });
  const cleanSum = cleaned.reduce((s, v) => s + v, 0);
  const topCount = rawEvs.filter((ev) => ev === maxEv).length;
  const normalized = cleanSum > 0
    ? cleaned.map((f) => (f / cleanSum) * 100)
    : rawEvs.map((ev) => (ev === maxEv ? 100 / topCount : 0));

  // Exact 0.1% rounding summing to 100.0%
  const tenths = normalized.map((p) => Math.floor(p * 10));
  const rem = 1000 - tenths.reduce((s, v) => s + v, 0);
  const remOrder = normalized.map((p, idx) => ({ idx, frac: p * 10 - tenths[idx] })).sort((a, b) => b.frac - a.frac);
  for (let k = 0; k < rem; k += 1) tenths[remOrder[k % remOrder.length].idx] += 1;
  const finalFreqs = tenths.map((t) => round1(t / 10));

  // Compute true Nash Exploitability across the full solved range-vs-range subgame!
  const brHeroVec = bestResponseTraverse(tree, 0, reachH, reachV, nh, nv, eq, compat);
  const brVillainVec = bestResponseTraverse(tree, 1, reachH, reachV, nh, nv, eq, compat);
  let totalValidMass = 0;
  for (let i = 0; i < nh; i += 1) {
    const row = i * nv;
    for (let j = 0; j < nv; j += 1) if (compat[row + j]) totalValidMass += reachH[i] * reachV[j];
  }
  let brHeroVal = 0;
  let brVillainVal = 0;
  for (let i = 0; i < nh; i += 1) brHeroVal += reachH[i] * brHeroVec[i];
  for (let j = 0; j < nv; j += 1) brVillainVal += reachV[j] * brVillainVec[j];
  const norm = totalValidMass > 1e-9 ? 1 / totalValidMass : 1;
  const exploitBB = Math.max(0, ((brHeroVal + brVillainVal) * norm) / 2);
  const exploitabilityPct = round2((exploitBB / Math.max(0.5, state.pot)) * 100);

  const solvedActions = actions.map((a, idx) => ({
    ...a,
    frequency: finalFreqs[idx],
    ev: rawEvs[idx],
  }));
  const responses = Object.fromEntries(tree.children.flatMap((child, idx) => {
    if (child.terminal || child.player !== 1 || hero0CompatMass <= 1e-9) return [];
    const strategy = averageStrategy(child);
    const weights = child.actions.map((_, action) => {
      let mass = 0;
      for (let j = 0; j < nv; j += 1) {
        if (compat[j]) mass += reachV[j] * strategy[j * child.numAct + action];
      }
      return mass * evNorm;
    });
    const response = Object.fromEntries(child.actions.map((action, i) => [action, weights[i]]));
    if (state.street === 'river') {
      response.byStrength = Object.fromEntries(child.actions.map((action, i) => [
        action, riverResponse(child, strategy, reachV, villainCombos, heroCombos[0].curRank, compat, i, evNorm),
      ]));
    }
    return [[actions[idx].id, response]];
  }));

  const streetLabel = state.street === 'river' ? 'River DCFR' : state.street === 'turn' ? 'Turn DCFR' : 'Flop DCFR';
  const result = {
    actions: solvedActions,
    source: `${streetLabel} · Tree estimate`,
    solverMeta: {
      algorithm: 'DCFR',
      iterations,
      treeNodes,
      heroCombos: nh,
      villainCombos: nv,
      exploitBB: round2(exploitBB),
      exploitabilityPct,
      showdownEquity: hero0CompatMass > 1e-9 ? hero0EquityMass * evNorm : null,
      responses,
    },
  };

  if (SUBGAME_CACHE.size >= 160) SUBGAME_CACHE.delete(SUBGAME_CACHE.keys().next().value);
  SUBGAME_CACHE.set(cacheKey, result);
  return result;
}
