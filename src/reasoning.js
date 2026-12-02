// Reasoned explanations from the solver itself: how nearby hands in your range play the same spot,
// and what your cards remove from the opponent's range. A coach explains a solver line by comparing
// it with hands that are almost the same (K♥Q♥ raises the turn, K♠Q♠ without the heart draw only
// calls), so this module picks those neighbors, solves them at the same decision, finds the one
// feature that differs (a draw, the kicker, showdown value, blockers) and says it in plain words.
//
//   neighborCombos(spot)                    -> the nearby hands worth solving (same class, other suits;
//                                              same kind of hand, slightly stronger and weaker)
//   comboFeatures(cards, board)             -> draws, flush blockers, made-hand strength
//   blockerEffect(cards, board, oppCombos)  -> on the river, the share of the hands that beat you and of
//                                              the hands you beat that your cards make impossible
//   contrastLines({ spot, result, neighbors }) -> one to three sentences, only claims the solves support
//   createReasoner({ solve })               -> cached async runner for the app (solve = real solver)
import { evaluateHand, heroMadeHand } from './simulation.js';
import { handKind } from './hand-read.js';
import { rangeMatrix } from './ranges.js';
import { preflopOpeningRange } from './preflop-gto.js';

const RANKS = '23456789TJQKA';
const SUITS = ['s', 'h', 'd', 'c'];
const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };
const rv = (c) => RANKS.indexOf(c[0]) + 2;
const cardText = (c) => `${c[0] === 'T' ? '10' : c[0]}${SUIT[c[1]] ?? ''}`;
const comboText = (cards) => [...cards].sort((a, b) => rv(b) - rv(a)).map(cardText).join('');
const AGGRESSIVE_IDS = (id) => !['fold', 'check', 'call'].includes(id);
const round = (x) => Math.round(x);

/** The 13x13 class of two cards ("AKs", "QJo", "77"). */
export function classOf(cards) {
  const [a, b] = [...cards].sort((x, y) => rv(y) - rv(x));
  if (a[0] === b[0]) return a[0] + b[0];
  return a[0] + b[0] + (a[1] === b[1] ? 's' : 'o');
}

function combosOf(hand) {
  const [a, b, t] = hand;
  const out = [];
  if (a === b) { for (let i = 0; i < 4; i += 1) for (let j = i + 1; j < 4; j += 1) out.push([a + SUITS[i], b + SUITS[j]]); }
  else if (t === 's') for (const s of SUITS) out.push([a + s, b + s]);
  else for (const s of SUITS) for (const u of SUITS) if (s !== u) out.push([a + s, b + u]);
  return out;
}

/** Every combo of a seat's range as { cards, weight, hand }, minus those that use a dead card. */
export function rangeCombos(profile, position, overrides, players, dead = []) {
  const out = [];
  for (const row of rangeMatrix(profile ?? 'balanced', position, overrides ?? {}, players)) {
    for (const { hand, weight } of row) {
      if (weight <= 0) continue;
      for (const cards of combosOf(hand)) if (!cards.some((c) => dead.includes(c))) out.push({ cards, weight, hand });
    }
  }
  return out;
}

/** Straight outs by rank: how many ranks would give these cards a straight they do not have yet. */
function straightOuts(cards, board) {
  const all = [...cards, ...board];
  if (evaluateHand(all).category >= 4) return 0;
  let outs = 0;
  for (const r of RANKS) {
    const probe = `${r}x`;
    const ranks = new Set([...all.map(rv), rv(probe)]);
    if (ranks.has(14)) ranks.add(1);
    for (let low = 1; low <= 10; low += 1) {
      if ([0, 1, 2, 3, 4].every((i) => ranks.has(low + i))) {
        // The straight has to use at least one of the hole cards, or the board alone makes it.
        const boardRanks = new Set([...board.map(rv), rv(probe)]);
        if (boardRanks.has(14)) boardRanks.add(1);
        if (![0, 1, 2, 3, 4].every((i) => boardRanks.has(low + i))) { outs += 1; break; }
      }
    }
  }
  return outs;
}

/**
 * What a combo has on this board: its kind of hand, made-hand score, flush draw (four to a suit with
 * cards to come), straight draw (open-ended or gutshot), and whether it holds a card of a suit the
 * board shows three or more of (a flush blocker), with that card's rank.
 */
export function comboFeatures(cards, board) {
  const toCome = board.length < 5;
  const suitCount = (suit) => [...cards, ...board].filter((c) => c[1] === suit).length;
  const flushSuit = SUITS.find((s) => board.filter((c) => c[1] === s).length >= 3) ?? null;
  const made = evaluateHand([...cards, ...board]);
  const drawSuit = toCome ? SUITS.find((s) => suitCount(s) === 4 && cards.some((c) => c[1] === s)) ?? null : null;
  const outs = toCome ? straightOuts(cards, board) : 0;
  const blocker = flushSuit && made.category !== 5 ? cards.filter((c) => c[1] === flushSuit).sort((a, b) => rv(b) - rv(a))[0] ?? null : null;
  return {
    kind: handKind(cards, board),
    // The rank that makes your pair (a pocket pair, or the hole card that pairs the board): two hands
    // with the same pair rank differ only by kicker or suits, so a comparison changes one thing.
    pairRank: cards[0][0] === cards[1][0] ? cards[0][0]
      : cards.filter((c) => board.some((b) => b[0] === c[0])).map((c) => c[0]).sort((a, b) => RANKS.indexOf(b) - RANKS.indexOf(a))[0] ?? null,
    score: made.score,
    category: made.category,
    flushDraw: Boolean(drawSuit) && made.category < 5,
    drawSuit,
    straight: outs >= 2 ? 'open-ended' : outs === 1 ? 'gutshot' : null,
    blocker,
    flushSuit,
  };
}

function drawName(f) {
  const parts = [];
  if (f.flushDraw) parts.push(`${SUIT[f.drawSuit] === '♥' ? 'heart' : SUIT[f.drawSuit] === '♠' ? 'spade' : SUIT[f.drawSuit] === '♦' ? 'diamond' : 'club'} flush draw`);
  if (f.straight === 'open-ended') parts.push('open-ended straight draw');
  else if (f.straight === 'gutshot') parts.push('gutshot');
  return parts.join(' and ');
}
const signature = (f) => `${f.flushDraw ? 'F' : ''}${f.straight ?? ''}${f.blocker ? `B${f.blocker[0]}` : ''}`;

/**
 * The nearby hands worth solving: up to two combos of your own class with other suits that change
 * a draw or a blocker, and the closest hands of the same kind just above and below yours (a better
 * and a worse kicker, the next pair up and down), with the same suit features as yours where
 * possible so the comparison changes one thing at a time.
 */
export function neighborCombos(spot, { max = 6 } = {}) {
  const board = spot.board ?? [];
  if (board.length < 3 || (spot.heroCards ?? []).length !== 2) return [];
  const heroKey = [...spot.heroCards].sort().join('');
  const mine = comboFeatures(spot.heroCards, board);
  const myClass = classOf(spot.heroCards);
  const pool = rangeCombos(spot.heroRange, spot.heroPosition, spot.heroRangeWeights, spot.players, board)
    .filter(({ cards }) => [...cards].sort().join('') !== heroKey)
    .map((c) => ({ ...c, features: comboFeatures(c.cards, board) }));
  const picks = [];
  const take = (c, why) => { if (c && !picks.some((p) => p.cards.join() === c.cards.join())) picks.push({ cards: c.cards, hand: c.hand, why }); };

  // Same class, other suits: one without your draw or blocker, one with a draw or blocker you lack.
  const sameClass = pool.filter((c) => c.hand === myClass && signature(c.features) !== signature(mine));
  const differs = sameClass.filter((c) => signature(c.features) !== signature(mine));
  take(differs.find((c) => (mine.flushDraw && !c.features.flushDraw) || (mine.blocker && !c.features.blocker)), 'suits');
  take(differs.find((c) => (!mine.flushDraw && c.features.flushDraw) || (!mine.blocker && c.features.blocker)), 'suits');

  // Same kind of hand, the closest classes above and below by made-hand score.
  const sameKind = pool.filter((c) => c.features.kind === mine.kind && c.hand !== myClass);
  const byClass = new Map();
  for (const c of sameKind) {
    const best = byClass.get(c.hand);
    const better = signature(c.features) === signature(mine) && (!best || signature(best.features) !== signature(mine));
    if (!best || better) byClass.set(c.hand, c);
  }
  const ranked = [...byClass.values()].sort((a, b) => a.features.score - b.features.score);
  const above = ranked.filter((c) => c.features.score > mine.score);
  const below = ranked.filter((c) => c.features.score < mine.score).reverse();
  // Spread along each side (the next hand, then a few steps further) so that the point where the
  // play changes is likely to fall between two of them.
  const room = Math.max(0, max - picks.length);
  const side = Math.max(1, Math.ceil(room / 2));
  const spread = (list) => [...new Set([0, 0.15, 0.35, 0.6].slice(0, side).map((q) => Math.floor(q * list.length)))].map((i) => list[i]).filter(Boolean);
  for (const c of spread(below)) take(c, 'weaker');
  for (const c of spread(above)) take(c, 'stronger');
  return picks.slice(0, max);
}

/**
 * On the river: how your cards change the opponent's range. Each opponent combo either beats you or
 * loses to you (ties count as neither). Returns the share of each group that your cards remove,
 * plus the classes removed most, or null before the river.
 */
export function blockerEffect(heroCards, board, oppCombos) {
  if ((board ?? []).length !== 5) return null;
  const me = evaluateHand([...heroCards, ...board]).score;
  const group = { beats: { total: 0, removed: 0, hands: new Map() }, loses: { total: 0, removed: 0, hands: new Map() } };
  for (const { cards, weight, hand } of oppCombos) {
    if (cards.some((c) => board.includes(c))) continue;
    const them = evaluateHand([...cards, ...board]).score;
    if (them === me) continue;
    const g = them > me ? group.beats : group.loses;
    g.total += weight;
    if (cards.some((c) => heroCards.includes(c))) {
      g.removed += weight;
      const name = hand ?? classOf(cards);
      g.hands.set(name, (g.hands.get(name) ?? 0) + weight);
    }
  }
  const out = (g) => ({ share: g.total ? g.removed / g.total : 0, hands: [...g.hands].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([h]) => h) });
  return { beats: out(group.beats), loses: out(group.loses) };
}

// ---------- how a solved hand plays, in words ----------
const KIND = (id) => (id === 'fold' ? 'fold' : id === 'check' ? 'check' : id === 'call' ? 'call' : 'aggressive');
function shares(actions) {
  const out = { fold: 0, check: 0, call: 0, aggressive: 0 };
  for (const a of actions ?? []) out[KIND(a.id)] += a.frequency ?? 0;
  return out;
}
const VERB = { fold: 'folds', check: 'checks', call: 'calls' };
function aggressiveVerb(spot) { return (spot.toCall ?? 0) > 0 ? 'raises' : 'bets'; }

/** "calls 71% and raises 29%", "bets every time", "checks 100%": the two biggest kinds of play. */
export function playsText(actions, spot) {
  const s = shares(actions);
  const parts = Object.entries(s).filter(([, v]) => v >= 3).sort((a, b) => b[1] - a[1]).slice(0, 2);
  if (!parts.length) return '';
  const verb = (k) => (k === 'aggressive' ? aggressiveVerb(spot) : VERB[k]);
  if (parts[0][1] >= 97) return `${verb(parts[0][0])} every time`;
  return parts.map(([k, v]) => `${verb(k)} ${round(v)}%`).join(' and ');
}
const distance = (a, b) => {
  const x = shares(a); const y = shares(b);
  return Object.keys(x).reduce((n, k) => n + Math.abs(x[k] - y[k]), 0) / 2;
};
const lead = (actions) => { const s = shares(actions); return Object.entries(s).sort((a, b) => b[1] - a[1])[0][0]; };

/**
 * The comparison sentences. `neighbors` are solved neighbors: { cards, why, actions, equity }. Only a
 * neighbor that plays clearly differently (25+ points of strategy) is worth a sentence, and each
 * sentence names the one feature that differs and what the solve shows it does.
 */
export function contrastLines({ spot, result, neighbors, oppCombos = null }) {
  const board = spot.board ?? [];
  // Neighbors are baseline solves, so compare them with your baseline play, not an exploit mix.
  const heroActions = (result?.exploitActive ? result.gtoActions : result?.actions) ?? [];
  const mine = { cards: spot.heroCards, actions: heroActions, equity: result?.solverMeta?.equity, features: comboFeatures(spot.heroCards, board) };
  const solved = (neighbors ?? []).filter((n) => n?.actions?.length);
  if (!solved.length) return [];
  const myName = comboText(mine.cards);
  const facing = (spot.toCall ?? 0) > 0;
  const lines = [];
  const used = new Set();
  const said = new Set();
  // At most two comparisons, and one sentence of each type (the closest neighbor of that type wins).
  const say = (n, text, type) => {
    if (used.has(n) || said.has(type) || lines.length >= 2) return;
    used.add(n); said.add(type); lines.push(text);
  };
  const myAgg = shares(mine.actions).aggressive;
  // Closest first (by made-hand score), so each type of sentence uses the nearest hand that differs.
  const scored = solved.map((n) => ({ ...n, features: comboFeatures(n.cards, board), gap: distance(mine.actions, n.actions) }))
    .sort((a, b) => Math.abs(a.features.score - mine.features.score) - Math.abs(b.features.score - mine.features.score));

  for (const n of scored) {
    if (n.gap < 25) continue;
    const name = comboText(n.cards);
    const theirs = playsText(n.actions, spot);
    const f = n.features;
    const m = mine.features;
    const eq = Number.isFinite(n.equity) ? ` (${round(n.equity)}% equity)` : '';
    const nAgg = shares(n.actions).aggressive;
    // 1. A draw one has and the other lacks.
    if (m.flushDraw !== f.flushDraw || m.straight !== f.straight) {
      const withDraw = (m.flushDraw && !f.flushDraw) || (m.straight && !f.straight) ? 'mine' : 'theirs';
      const [has, lacks] = withDraw === 'mine' ? [m, f] : [f, m];
      // Name only the draw that differs (both may share a gutshot).
      const draw = drawName({ ...has, flushDraw: has.flushDraw && !lacks.flushDraw, straight: has.straight !== lacks.straight ? has.straight : null }) || 'draw';
      // Only a like-for-like hand isolates the draw: the same class, or the same pair with another kicker.
      const sameClass = classOf(n.cards) === classOf(mine.cards);
      if (!sameClass && !(f.kind === m.kind && f.pairRank && f.pairRank === m.pairRank)) continue;
      const same = sameClass ? 'the same hand' : `the same ${m.kind === 'top pair' ? 'top pair' : m.kind === 'overpairs' ? 'overpair' : 'pair'}`;
      if (withDraw === 'mine') {
        say(n, `${name}, ${same} without the ${draw}, ${theirs}. The ${draw} is what ${myAgg > nAgg ? `lets ${myName} ${aggressiveVerb(spot) === 'raises' ? 'raise' : 'bet'}: it still has outs when called` : `changes the play`}.`, 'draw');
      } else {
        say(n, `${name}, ${same} with ${/^[aeiou]/.test(draw) ? 'an' : 'a'} ${draw}, ${theirs}. Without that draw, ${myName} ${nAgg > myAgg ? `has less to gain from ${facing ? 'raising' : 'betting'}` : 'plays differently'}.`, 'draw');
      }
      continue;
    }
    // 2. Flush blockers on a board with three of a suit.
    if (Boolean(m.blocker) !== Boolean(f.blocker)) {
      const holder = m.blocker ? myName : name;
      const card = cardText(m.blocker ?? f.blocker);
      say(n, `${name}${f.blocker ? `, holding the ${card},` : ', without a card of the flush suit,'} ${theirs}. The ${card} in ${holder} removes some of their flushes, which changes how ${holder} plays.`, 'blocker');
      continue;
    }
    // 3. Same kind of hand, stronger or weaker: the kicker or showdown value decides it.
    if (f.kind === m.kind) {
      const weaker = f.score < m.score;
      const myLead = lead(mine.actions);
      const nLead = lead(n.actions);
      if (facing && board.length === 5 && myLead === 'call' && weaker && shares(n.actions).fold >= 30) {
        say(n, `${myName} is near the bottom of the hands that call: ${name}${eq}, a little weaker, already ${theirs}.`, 'threshold');
      } else if (!facing && m.kind === 'no pair' && myLead === 'aggressive' && nLead === 'check') {
        say(n, `${name}${eq} has more showdown value and ${theirs}: it wins often enough without betting. ${myName} almost never wins at showdown, so betting is how it wins the pot.`, 'showdown');
      } else if (!facing && myLead === 'aggressive' && nLead === 'check' && weaker && f.pairRank && f.pairRank === m.pairRank) {
        say(n, `${name}${eq}, the same kind of hand with a weaker kicker, ${theirs}. Your kicker is what makes the bet: it still beats enough of the hands that call.`, 'kicker');
      } else if (!facing && myLead === 'check' && nLead === 'aggressive' && !weaker && f.pairRank && f.pairRank === m.pairRank) {
        say(n, `${name}${eq}, the same pair with a better kicker, ${theirs}. ${myName} is just below the hands that can bet for value here.`, 'kicker');
      }
      continue;
    }
  }

  // 4. Blockers among hands of the same kind, on the river facing a bet: a hand that removes more of
  // the hands you beat (their bluffs) is a worse bluff-catcher.
  if (facing && board.length === 5 && oppCombos) {
    const myBlock = blockerEffect(mine.cards, board, oppCombos);
    for (const n of scored) {
      if (n.features.kind !== mine.features.kind || n.gap < 25) continue;
      const theirBlock = blockerEffect(n.cards, board, oppCombos);
      if (!myBlock || !theirBlock) break;
      const diff = theirBlock.loses.share - myBlock.loses.share;
      if (Math.abs(diff) < 0.03) continue;
      const name = comboText(n.cards);
      const worse = diff > 0;
      // Only when it points the same way as the play: the hand that blocks more bluffs folds more.
      const foldsMore = shares(n.actions).fold > shares(mine.actions).fold;
      if (worse !== foldsMore) continue;
      const hands = (worse ? theirBlock : myBlock).loses.hands.join(', ');
      lines.length = Math.min(lines.length, 2);
      if (said.has('blockers')) break;
      said.add('blockers');
      lines.push(`Blockers matter here too: ${worse ? name : myName} removes more of the hands it beats${hands ? ` (${hands})` : ''}, which are the bluffs a bluff-catcher wants them to have. ${worse ? `That is part of why ${name} ${playsText(n.actions, spot)}.` : `That is part of why ${myName} gives up more often.`}`);
    }
  }
  return lines;
}

/** One blocker sentence for your own hand on the river, when your cards remove a real share. */
export function blockerLine(spot, oppCombos) {
  const board = spot.board ?? [];
  const facing = (spot.toCall ?? 0) > 0;
  const fx = blockerEffect(spot.heroCards, board, oppCombos);
  if (!fx) return '';
  const beat = round(fx.beats.share * 100);
  const lose = round(fx.loses.share * 100);
  if (Math.max(beat, lose) < 8 || Math.abs(beat - lose) < 5) return '';
  const name = comboText(spot.heroCards);
  const list = (hands) => (hands.length ? ` (${hands.join(', ')})` : '');
  if (facing) {
    return beat > lose
      ? `${name} removes ${beat}% of the hands that beat you${list(fx.beats.hands)} and only ${lose}% of the hands you beat, so their value bets are a little rarer and their bluffs keep their share. That helps a bluff-catcher.`
      : `${name} removes ${lose}% of the hands you beat${list(fx.loses.hands)} but only ${beat}% of the hands that beat you, so more of what is left is value. That hurts a bluff-catcher.`;
  }
  return beat > lose
    ? `${name} removes ${beat}% of the hands that beat you${list(fx.beats.hands)}, so when you bet, fewer of the hands that would call you down are there.`
    : '';
}

/**
 * Cached runner for the app: get(spot, result) returns { lines } when the neighbors are solved,
 * null while they are not (and starts the solves). `solve(state)` resolves to a solver record.
 */
export function createReasoner({ solve, max = { river: 6, turn: 3 }, onReady = null } = {}) {
  const cache = new Map();
  const pending = new Set();
  const keyOf = (spot) => JSON.stringify([spot.street, spot.board, [...spot.heroCards].sort(), spot.pot, spot.toCall, spot.heroCommitted ?? 0, spot.heroPosition, spot.opponentPosition, spot.opponentRange, spot.heroRange]);
  function get(spot, result) {
    if (!spot || !result?.exact || !['turn', 'river'].includes(spot.street)) return null;
    const key = keyOf(spot);
    if (cache.has(key)) return cache.get(key);
    if (pending.has(key)) return null;
    pending.add(key);
    const picks = neighborCombos(spot, { max: max[spot.street] ?? 3 });
    // One at a time, so a slow turn solve never blocks the hero's own decision for long.
    (async () => {
      const neighbors = [];
      for (const p of picks) {
        try {
          const record = await solve({ ...spot, heroCards: p.cards });
          if (record?.actions) neighbors.push({ ...p, actions: record.actions, equity: record.solverMeta?.equity });
        } catch { /* skip that neighbor */ }
      }
      const board = spot.board ?? [];
      const opp = rangeCombos(spot.opponentRange, spot.opponentPosition, spot.opponentRangeWeights, spot.players, board);
      const lines = contrastLines({ spot, result, neighbors, oppCombos: opp });
      const own = blockerLine(spot, opp);
      cache.set(key, { lines, blocker: own, neighbors });
      pending.delete(key);
      onReady?.(spot);
    })();
    return null;
  }
  return { get, cache };
}

/**
 * What the last card changed, in one sentence, when it changed something that matters: a third card
 * of a suit (flushes now possible), a card that makes straights possible, a card that pairs the
 * board, or an overcard to your pair. Says whether it helped or hurt you. '' on the flop or when
 * the card changed nothing worth naming.
 */
export function boardChangeLine(spot) {
  const board = spot.board ?? [];
  const hero = spot.heroCards ?? [];
  if (board.length < 4 || hero.length !== 2) return '';
  const card = board[board.length - 1];
  const before = board.slice(0, -1);
  const name = cardText(card);
  const suitOf = (cards, s) => cards.filter((c) => c[1] === s).length;
  // What the hole cards make, not the board: a river that puts a fifth heart out completes the
  // board's flush, not "your flush", when you hold no heart.
  const ownCategory = (cards) => {
    const mine = heroMadeHand(hero, cards);
    return mine.kind === 'no pair' ? 0 : mine.category;
  };
  const madeBefore = ownCategory(before);
  const madeNow = ownCategory(board);
  // A third (or fourth) card of a suit.
  const s = card[1];
  if (suitOf(board, s) >= 3 && suitOf(before, s) === suitOf(board, s) - 1) {
    const suitWord = { s: 'spade', h: 'heart', d: 'diamond', c: 'club' }[s];
    if (madeNow === 5 && madeBefore < 5) return `The ${name} completes your flush.`;
    const mine = hero.filter((c) => c[1] === s);
    const note = madeNow >= 5 ? '' : mine.length
      ? ` You hold the ${cardText(mine.sort((a, b) => rv(b) - rv(a))[0])}, so some of their flushes are blocked.`
      : ' You have no card of that suit.';
    return `The ${name} puts ${suitOf(board, s) === 3 ? 'a third' : 'a fourth'} ${suitWord} on the board, so flushes are now possible.${note}`;
  }
  // Straights that two cards can make, before and after.
  const straightPairs = (b) => {
    let n = 0;
    for (let i = 0; i < 13; i += 1) for (let j = i; j < 13; j += 1) {
      const probe = [`${RANKS[i]}x`, `${RANKS[j]}y`];
      const ranks = new Set([...b.map(rv), ...probe.map(rv)]);
      if (ranks.has(14)) ranks.add(1);
      for (let low = 1; low <= 10; low += 1) if ([0, 1, 2, 3, 4].every((k) => ranks.has(low + k))) { n += 1; break; }
    }
    return n;
  };
  if (madeNow === 4 && madeBefore < 4) return `The ${name} gives you a straight.`;
  if (madeNow < 4 && straightPairs(board) > straightPairs(before) + 1 && straightPairs(before) <= 1) {
    return `The ${name} makes straights possible for the first time.`;
  }
  // A pair on the board.
  if (before.some((c) => c[0] === card[0])) {
    if (madeNow >= 6 && madeBefore < 6) return `The ${name} pairs the board and gives you a full house.`;
    if (hero.some((c) => c[0] === card[0])) return `The ${name} pairs the board and gives you trips.`;
    return `The ${name} pairs the board: trips and full houses are now possible, and two pair is worth less.`;
  }
  // An overcard to your pair.
  const mine = comboFeatures(hero, before);
  if (mine.pairRank && rv(card) > rv(`${mine.pairRank}x`) && ['top pair', 'overpairs'].includes(mine.kind)) {
    return `The ${name} is an overcard to your ${mine.kind === 'overpairs' ? 'overpair' : 'pair'}: hands with a ${card[0] === 'T' ? '10' : card[0]} now beat you.`;
  }
  return '';
}

/**
 * Preflop, first in: is the hand inside this position's opening range, and how wide is that range?
 * Uses the same first-in chart as the strategy and balanced training opponents.
 */
export function openRangeLine(spot) {
  const hero = spot.heroCards ?? [];
  if (hero.length !== 2) return '';
  const mine = classOf(hero);
  const { weights, percent } = preflopOpeningRange(spot.heroPosition, spot.players, spot.stackDepth);
  const weight = weights[mine] ?? 0;
  const width = Math.round(percent);
  const name = comboText(hero);
  const pos = spot.heroPosition ? `the ${spot.heroPosition}` : 'this seat';
  if (weight >= 0.9) return `${name} is a standard open. The training chart raises about ${width}% of starting combos from ${pos}, and this hand is well inside that range.`;
  if (weight > 0) return `${name} is at the edge of ${pos}'s opening range. The training chart raises about ${width}% of starting combos from this seat and mixes with this hand.`;
  return `${name} is outside ${pos}'s opening range. The training chart raises about ${width}% of starting combos from this seat.`;
}
