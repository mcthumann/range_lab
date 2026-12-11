/**
 * @module fifty-fifty
 * The 50/50 tab's dealer: two spots that differ in one detail (a card, the hero's seat, or the
 * opener's seat). Half the time the solver's leading play differs between them, half the time it
 * is the same. The player answers each table.
 *
 * Every answer comes from `solve(spot)`, the same solver router the trainer grades with. A pair is
 * only dealt when both spots are solver-backed (`result.exact`) and both plays are clear, so the
 * right answer is never a coin flip.
 */
import { updateSpot } from './game.js';
import { buildSpotFromGraphNode } from './knowledge-graph.js';
import { contrastSpots, familyRate, handClass, leadFamily } from './coach-lessons.js';

const RANKS = '23456789TJQKA';

/** A play counts as clear when its family takes at least this share of the strategy. */
export const FIFTY_CLEAR = 70;

/**
 * Templates: the curriculum's preflop heads-up spots, plus the seats each can move between
 * without changing the price (so a seat change keeps the rest of the spot identical).
 */
export const FIFTY_TEMPLATES = Object.freeze([
  { nodeId: 'pf-rfi', heroSeats: ['UTG', 'HJ', 'CO', 'BTN'] },
  { nodeId: 'pf-bb-defend', openerSeats: ['UTG', 'HJ', 'CO', 'BTN'] },
  { nodeId: 'pf-bvb-open' },
  { nodeId: 'pf-3bet-ip', pairs: [['HJ', 'UTG'], ['CO', 'UTG'], ['CO', 'HJ'], ['BTN', 'UTG'], ['BTN', 'HJ'], ['BTN', 'CO']] },
  { nodeId: 'pf-4bet-oop' },
]);

const FAMILY_LABEL = { fold: 'Fold', check: 'Check', call: 'Call', raise: 'Raise', bet: 'Bet', 'all-in': 'All-in' };
const family = (id) => (id.startsWith('bet') ? 'bet' : id);

/** "Raise 2.5", "Call", "Fold": the button for a family of play, sized from the spot's own action. */
export function playLabel(result, fam) {
  const action = (result?.actions ?? []).filter((a) => family(a.id) === fam).sort((a, b) => b.frequency - a.frequency)[0];
  const base = fam === 'raise' && action?.size ? `Raise ${Math.round(action.size * 10) / 10}` : FAMILY_LABEL[fam] ?? fam;
  return base;
}

function withSeats(spot, { hero = spot.heroPosition, opener = spot.opponentPosition }) {
  if (hero === opener) return null;
  const next = { ...spot, heroPosition: hero, opponentPosition: opener, activePositions: [hero, opener] };
  return next;
}

/** One random hand of each class, from a random start. */
function handPool(random, board = []) {
  const taken = new Set(board);
  const suits = 'shdc';
  const out = [];
  for (let i = 0; i < RANKS.length; i += 1) {
    for (let j = i; j < RANKS.length; j += 1) {
      const s1 = suits[Math.floor(random() * 4)];
      let s2 = suits[Math.floor(random() * 4)];
      if (i === j && s2 === s1) s2 = suits[(suits.indexOf(s1) + 1) % 4];
      const off = i === j ? [RANKS[j] + s1, RANKS[i] + s2] : [RANKS[j] + s1, RANKS[i] + (s2 === s1 ? suits[(suits.indexOf(s1) + 1) % 4] : s2)];
      const suited = [RANKS[j] + s1, RANKS[i] + s1];
      for (const cards of i === j ? [off] : [off, suited]) if (!cards.some((c) => taken.has(c))) out.push(cards);
    }
  }
  for (let i = out.length - 1; i > 0; i -= 1) {
    const k = Math.floor(random() * (i + 1));
    [out[i], out[k]] = [out[k], out[i]];
  }
  return out;
}

/** The detail that differs between two spots, for the tables to point at. */
function changeOf(a, b) {
  if (a.heroPosition !== b.heroPosition) return { kind: 'hero-seat' };
  if (a.opponentPosition !== b.opponentPosition) return { kind: 'opener-seat' };
  const cards = [0, 1].filter((i) => a.heroCards[i] !== b.heroCards[i]);
  if (handClass(a.heroCards) !== handClass(b.heroCards)) return { kind: 'hand', cards };
  return null;
}

/** Neighbours of a spot that change one detail: the hand (one card), or a seat. */
function neighbours(spot, template, random) {
  const out = contrastSpots(spot).map((c) => c.spot);
  if (template.heroSeats) for (const hero of template.heroSeats) if (hero !== spot.heroPosition) out.push(withSeats(spot, { hero }));
  if (template.openerSeats) for (const opener of template.openerSeats) if (opener !== spot.opponentPosition) out.push(withSeats(spot, { opener }));
  if (template.pairs) {
    for (const [hero, opener] of template.pairs) {
      if (hero === spot.heroPosition && opener !== spot.opponentPosition) out.push(withSeats(spot, { hero, opener }));
    }
  }
  return out.filter(Boolean).sort(() => random() - 0.5);
}

function clearRead(result) {
  if (!result?.exact || !result.actions?.length) return null;
  const fam = leadFamily(result);
  const rate = familyRate(result, fam);
  return rate >= FIFTY_CLEAR ? { family: fam, rate } : null;
}

function templateSpot(template, stackDepth, random) {
  let spot = buildSpotFromGraphNode(template.nodeId, stackDepth);
  if (template.heroSeats) spot = withSeats(spot, { hero: template.heroSeats[Math.floor(random() * template.heroSeats.length)] });
  if (template.openerSeats) spot = withSeats(spot, { opener: template.openerSeats[Math.floor(random() * template.openerSeats.length)] });
  if (template.pairs) {
    const [hero, opener] = template.pairs[Math.floor(random() * template.pairs.length)];
    spot = withSeats(spot, { hero, opener });
  }
  return spot;
}

/**
 * Deal one 50/50: `{ same, tables: [left, right], plays: [famA, famB], labels, change }`. Each
 * table is `{ spot, result, family, rate }`; `change` names the one detail that differs.
 *
 * Half the pairs (`sameChance`) have the same right play at both tables, so the player can't
 * reason "the later seat is always the aggressive one". Those are dealt from hands on the edge:
 * hands where some other one-detail change does flip the play, just not this one. The two plays
 * on offer are the same at both tables: the right play(s) and the closest alternative.
 *
 * Null when no pair can be found with the solver data on hand (a pack still loading, an unsolved
 * stack depth).
 */
export function dealFiftyFifty({ solve, random = Math.random, stackDepth = 100, avoid = [], budget = 260, sameChance = 0.5, same = random() < sameChance } = {}) {
  const templates = [...FIFTY_TEMPLATES].sort(() => random() - 0.5);
  const seen = new Set(avoid);
  let solves = 0;
  const solveCount = (spot) => { solves += 1; return solve(spot); };
  for (let round = 0; round < 3; round += 1) {
    for (const template of templates) {
      let base;
      try { base = templateSpot(template, stackDepth, random); } catch { continue; }
      if (!solveCount(base)?.exact) continue;
      for (const cards of handPool(random, base.board).slice(0, 18)) {
        if (solves > budget) return null;
        let a;
        try { a = updateSpot(base, { heroCards: cards }); } catch { continue; }
        const resultA = solveCount(a);
        const readA = clearRead(resultA);
        if (!readA) continue;
        const flips = [];
        const sames = [];
        for (const b of neighbours(a, template, random).slice(0, 6)) {
          if (solves > budget) return null;
          const resultB = solveCount(b);
          const readB = clearRead(resultB);
          if (!readB || !changeOf(a, b) || seen.has(pairKey(a, b))) continue;
          (readB.family === readA.family ? sames : flips).push({ spot: b, result: resultB, ...readB });
        }
        // A "same" pair needs a hand on the edge (something nearby flips it); a "different" pair needs a flip.
        if (!flips.length || (same && !sames.length)) continue;
        const other = (same ? sames : flips)[0];
        const left = { spot: a, result: resultA, ...readA };
        const tables = random() < 0.5 ? [left, other] : [other, left];
        const alt = same ? alternative(tables, readA.family, flips[0].family) : other.family;
        const fams = [readA.family, alt];
        const plays = random() < 0.5 ? fams : [...fams].reverse();
        const labels = Object.fromEntries(plays.map((fam) => [fam, playLabel(tables.find((t) => t.result.actions.some((x) => family(x.id) === fam))?.result ?? resultA, fam)]));
        return { key: pairKey(a, other.spot), nodeId: template.nodeId, same, tables, plays, labels, change: changeOf(a, other.spot) };
      }
    }
  }
  return null;
}

/** The wrong play to offer beside a shared right play: the one a nearby hand takes, if both tables can. */
function alternative(tables, right, nearby) {
  const legal = (fam) => tables.every((t) => t.result.actions.some((x) => family(x.id) === fam));
  if (nearby !== right && legal(nearby)) return nearby;
  const totals = new Map();
  for (const t of tables) for (const x of t.result.actions) if (family(x.id) !== right) totals.set(family(x.id), (totals.get(family(x.id)) ?? 0) + x.frequency);
  return [...totals].filter(([fam]) => legal(fam)).sort((x, y) => y[1] - x[1])[0]?.[0] ?? (right === 'fold' ? 'raise' : 'fold');
}

/** The same pair in either order has one key, so a session doesn't repeat it. */
export function pairKey(a, b) {
  const one = (s) => `${s.heroPosition}>${s.opponentPosition}:${handClass(s.heroCards)}:${s.stackDepth}`;
  return [one(a), one(b)].sort().join('|');
}

/** Grade an answer: `picks[i]` is the play the player chose at table i. */
export function gradeFiftyFifty(deal, picks) {
  const right = deal.tables.map((t, i) => picks[i] === t.family);
  return { right, correct: right.every(Boolean) };
}
