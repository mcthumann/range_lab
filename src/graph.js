// Situation map ("Decision graph"): every common cash-game situation, organised by how the pot
// was built (who opened, who reraised), how many players are in it, and whose turn it is on
// each street. Each node links to the situations that can follow it, and any node can be dealt
// at the table with the positions you pick. Pot and SPR are typical values for 100 BB stacks with
// standard sizes (open 2.5 BB, 3-bet 3x in position / 4x out of position, 4-bet 22–25 BB).
import { DECK, POSTFLOP_ORDER, getSpots, positionsFor, registerSpot } from './game.js';
import { safe, strategyStudy } from './ui.js';

const COLUMNS = [
  { id: 'first', title: 'First in' },
  { id: 'facing', title: 'Facing a bet' },
  { id: 'reraise', title: 'Facing a reraise' },
  { id: 'pot', title: 'Pot type' },
  { id: 'flop', title: 'Flop' },
  { id: 'turn', title: 'Turn' },
  { id: 'river', title: 'River' },
];

const POTS = {
  limped: { label: 'Limped', short: 'Limped' },
  srp: { label: 'Single-raised', short: 'SRP' },
  '3bet': { label: '3-bet pot', short: '3-bet' },
  '4bet': { label: '4-bet pot', short: '4-bet' },
};

const ALL = [2, 3, 4];
const RAISED = ['srp', '3bet', '4bet'];

/*
 * Node fields:
 *   col, title, ways (players in the pot where it occurs),
 *   pots (pot types it occurs in, postflop), role ('raiser' | 'caller' | null), ip (true/false/null),
 *   facing (street bet you face, as a pot fraction), next (ids that can follow).
 */
const NODES = {
  open: { col: 'first', title: 'Open raise', ways: ALL, pre: 'open', next: ['vs-3bet', 'pot-srp'] },
  limp: { col: 'first', title: 'Small blind complete', ways: ALL, pre: 'limp', next: ['pot-limped', 'pot-srp'] },
  bvb: { col: 'first', title: 'Blind vs blind', ways: [2], pre: 'bvb', next: ['pot-srp', 'pot-limped', 'pot-3bet'] },
  'vs-open': { col: 'facing', title: 'Facing an open', ways: ALL, pre: 'vs-open', next: ['vs-4bet', 'pot-srp', 'pot-3bet'] },
  'vs-squeeze': { col: 'facing', title: 'Open and a call', ways: [3, 4], pre: 'vs-open-caller', next: ['pot-3bet', 'pot-srp'] },
  'vs-limp': { col: 'facing', title: 'Facing limpers', ways: ALL, pre: 'vs-limp', next: ['pot-srp', 'pot-limped'] },
  'vs-3bet': { col: 'reraise', title: 'Your open is 3-bet', ways: [2, 3], pre: 'vs-3bet', next: ['vs-4bet', 'pot-3bet', 'pot-4bet'] },
  'vs-4bet': { col: 'reraise', title: 'Your 3-bet is 4-bet', ways: [2], pre: 'vs-4bet', next: ['pot-4bet'] },

  'pot-limped': { col: 'pot', title: 'Limped pot', pot: 'limped', ways: ALL, next: ['f-limped', 'f-sandwich'] },
  'pot-srp': { col: 'pot', title: 'Single-raised pot', pot: 'srp', ways: ALL, next: ['f-cbet-ip', 'f-cbet-oop', 'f-vs-cbet-ip', 'f-vs-cbet-oop', 'f-donk', 'f-stab', 'f-sandwich'] },
  'pot-3bet': { col: 'pot', title: '3-bet pot', pot: '3bet', ways: [2, 3], next: ['f-cbet-ip', 'f-cbet-oop', 'f-vs-cbet-ip', 'f-vs-cbet-oop', 'f-donk', 'f-stab', 'f-sandwich'] },
  'pot-4bet': { col: 'pot', title: '4-bet pot', pot: '4bet', ways: [2], next: ['f-cbet-ip', 'f-cbet-oop', 'f-vs-cbet-ip', 'f-vs-cbet-oop'] },

  'f-cbet-ip': { col: 'flop', title: 'C-bet in position', ways: ALL, pots: RAISED, role: 'raiser', ip: true, next: ['t-barrel', 't-delayed'] },
  'f-cbet-oop': { col: 'flop', title: 'C-bet out of position', ways: ALL, pots: RAISED, role: 'raiser', ip: false, next: ['t-barrel', 't-vs-barrel'] },
  'f-vs-cbet-ip': { col: 'flop', title: 'Facing c-bet, in position', ways: ALL, pots: RAISED, role: 'caller', ip: true, facing: 0.33, next: ['t-vs-barrel', 't-delayed'] },
  'f-vs-cbet-oop': { col: 'flop', title: 'Check, facing c-bet', ways: ALL, pots: RAISED, role: 'caller', ip: false, facing: 0.33, next: ['t-vs-barrel', 't-probe'] },
  'f-donk': { col: 'flop', title: 'Lead into the raiser', ways: ALL, pots: ['srp', '3bet'], role: 'caller', ip: false, next: ['t-barrel', 't-vs-barrel'] },
  'f-stab': { col: 'flop', title: 'Raiser checks to you', ways: ALL, pots: ['srp', '3bet'], role: 'caller', ip: true, next: ['t-barrel', 't-probe'] },
  'f-limped': { col: 'flop', title: 'Limped pot flop', ways: ALL, pots: ['limped'], role: null, ip: null, next: ['t-barrel', 't-vs-barrel', 't-probe'] },
  'f-sandwich': { col: 'flop', title: 'Facing a bet with a player behind', ways: [3, 4], pots: ['limped', 'srp', '3bet'], role: null, ip: null, facing: 0.33, next: ['t-vs-barrel'] },

  't-barrel': { col: 'turn', title: 'Second barrel', ways: ALL, flopBet: true, next: ['r-value', 'r-thin', 'r-jam'] },
  't-vs-barrel': { col: 'turn', title: 'Facing 2nd barrel', ways: ALL, flopBet: true, facing: 0.66, next: ['r-catch', 'r-thin', 'r-jam'] },
  't-delayed': { col: 'turn', title: 'Delayed c-bet', ways: ALL, role: 'raiser', flopBet: false, next: ['r-value', 'r-catch'] },
  't-probe': { col: 'turn', title: 'Probe bet', ways: ALL, role: 'caller', ip: false, flopBet: false, next: ['r-value', 'r-catch'] },

  'r-value': { col: 'river', title: 'Value or bluff', ways: ALL, next: [] },
  'r-catch': { col: 'river', title: 'Facing river bet', ways: ALL, facing: 0.75, next: [] },
  'r-thin': { col: 'river', title: 'Checked to you', ways: ALL, ip: true, next: [] },
  'r-jam': { col: 'river', title: 'River shove decision', ways: [2, 3], pots: ['3bet', '4bet'], next: [] },
};

const G = { ways: 2, selected: 'pot-srp', pot: 'srp', turn: 't-barrel', hero: null, villain: null, spotId: null, spotKey: '', seq: 0 };

const pre = (players) => positionsFor(players);
const postIndex = (p) => POSTFLOP_ORDER.indexOf(p);
const isIP = (a, b) => postIndex(a) > postIndex(b);
const after = (seats, p) => seats.slice(seats.indexOf(p) + 1);
const blindsIn = (seats) => seats.filter((p) => p === 'SB' || p === 'BB');

/** All (you, main opponent) pairs that fit how this pot was built. */
function potPairs(potType, role, seats) {
  const pairs = [];
  if (potType === 'limped') {
    for (const limper of seats.filter((p) => p !== 'BB')) pairs.push(['raiser', limper, 'BB'], ['caller', 'BB', limper]);
  } else {
    for (const opener of seats.filter((p) => p !== 'BB')) {
      for (const other of after(seats, opener)) {
        // SRP: opener raised, other called. 3-bet: other 3-bet, opener called. 4-bet: opener 4-bet, other called.
        if (potType === 'srp' || potType === '4bet') pairs.push(['raiser', opener, other], ['caller', other, opener]);
        else pairs.push(['raiser', other, opener], ['caller', opener, other]);
      }
    }
  }
  return pairs.filter(([r]) => !role || r === role).map(([, hero, villain]) => [hero, villain]);
}

function preflopPairs(kind, seats) {
  const pairs = [];
  const sb = seats.length > 2 ? seats.at(-2) : seats[0];
  switch (kind) {
    case 'open': for (const h of seats.filter((p) => p !== 'BB')) pairs.push([h, 'BB']); break;
    case 'limp': pairs.push([sb, 'BB']); break;
    case 'bvb': if (seats.includes('SB')) pairs.push(['SB', 'BB'], ['BB', 'SB']); break;
    case 'vs-open': for (const o of seats.filter((p) => p !== 'BB')) for (const h of after(seats, o)) pairs.push([h, o]); break;
    case 'vs-open-caller': for (const o of seats.filter((p) => p !== 'BB')) for (const h of after(seats, o).slice(1)) pairs.push([h, o]); break;
    case 'vs-limp': for (const l of seats.filter((p) => p !== 'BB')) for (const h of after(seats, l)) pairs.push([h, l]); break;
    case 'vs-3bet': for (const o of seats.filter((p) => p !== 'BB')) for (const t of after(seats, o)) pairs.push([o, t]); break;
    case 'vs-4bet': for (const o of seats.filter((p) => p !== 'BB')) for (const t of after(seats, o)) pairs.push([t, o]); break;
    default: break;
  }
  return pairs;
}

function nodePairs(id, seats) {
  if (G.ways > seats.length) return [];
  const node = NODES[id];
  if (node.pre) return preflopPairs(node.pre, seats);
  const potType = node.pot ?? G.pot;
  return potPairs(potType, node.role ?? null, seats).filter(([h, v]) => node.ip == null || isIP(h, v) === node.ip);
}

/** Other players in a multiway pot: seats that could have called along, blinds first. */
function others(hero, villain, seats, ways) {
  const pool = [...blindsIn(seats).reverse(), ...[...seats].reverse()].filter((p, i, list) => list.indexOf(p) === i && p !== hero && p !== villain);
  return pool.slice(0, Math.max(0, ways - 2));
}

/** Typical pot (BB) and per-player investment when the flop is dealt. */
function potSize(potType, ways, members, seats) {
  const inPot = new Set(members);
  const dead = (inPot.has('SB') || !seats.includes('SB') ? 0 : 0.5) + (inPot.has('BB') ? 0 : 1);
  if (potType === 'limped') return { pot: ways + (inPot.has('SB') ? 0 : 0.5), invest: 1 };
  if (potType === 'srp') return { pot: 2.5 * ways + dead, invest: 2.5 };
  if (potType === '3bet') {
    const size = ways > 2 ? 12 : members.some((p) => p === 'SB' || p === 'BB') ? 10 : 7.5;
    return { pot: size * ways + dead + (ways > 2 ? 2.5 : 0), invest: size };
  }
  const size = 23;
  return { pot: size * 2 + dead, invest: size };
}

const round = (n) => Math.round(n * 10) / 10;

/** Pot, stack behind and SPR at the start of this node's street, following the chosen path. */
function nodeNumbers(id, hero, villain, seats) {
  const node = NODES[id];
  const ways = G.ways;
  const members = [hero, villain, ...others(hero, villain, seats, ways)];
  if (node.pre) return null;
  const { pot: base, invest } = potSize(node.pot ?? G.pot, ways, members, seats);
  let pot = base;
  if (node.col === 'turn') pot = base * (node.flopBet === false ? 1 : 1.66);
  if (node.col === 'river') {
    const turn = NODES[G.turn] ?? NODES['t-barrel'];
    pot = base * (turn.flopBet === false ? 1 : 1.66) * 2.32;
  }
  const stack = Math.max(0.5, 100 - invest - (pot - base) / ways);
  return { pot: round(pot), stack: round(stack), spr: round(stack / pot), base: round(base) };
}

function shuffled(cards) {
  const deck = [...cards];
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

const SPOT_TYPES = { open: 'rfi', limp: 'rfi', bvb: 'rfi', 'vs-open': 'three-bet', 'vs-open-caller': 'squeeze', 'vs-limp': 'isolate', 'vs-3bet': 'four-bet', 'vs-4bet': 'five-bet' };

/** Builds a playable spot for this node and the chosen seats, with fresh random cards. */
function buildSpot(id, hero, villain, players) {
  const node = NODES[id];
  const deck = shuffled(DECK);
  const heroCards = deck.slice(0, 2);
  const seats = pre(players);
  const base = { id: `map-${id}-${G.ways}-${hero}-${villain}-${(G.seq += 1)}`.toLowerCase().replace(/\+/g, 'p'), players, heroPosition: hero, opponentPosition: villain, heroCards, stackDepth: 100, betSizes: [33, 75], heroRange: 'balanced', opponentRange: 'balanced', description: '' };
  if (node.pre) {
    const sbHero = hero === 'SB' || (seats.length === 2 && hero === seats[0]);
    let pot = 1.5; let toCall = 1; let eff = 100; let spotType = SPOT_TYPES[node.pre];
    if (node.pre === 'open' || node.pre === 'limp' || (node.pre === 'bvb' && hero === 'SB')) { toCall = sbHero ? 0.5 : 1; }
    else if (node.pre === 'bvb') { pot = 4; toCall = 2; spotType = 'blind-defense'; }
    else if (node.pre === 'vs-open') { pot = 4; toCall = hero === 'BB' ? 1.5 : hero === 'SB' ? 2 : 2.5; if (hero === 'BB') spotType = 'blind-defense'; }
    else if (node.pre === 'vs-open-caller') { pot = 6.5; toCall = hero === 'BB' ? 1.5 : hero === 'SB' ? 2 : 2.5; }
    else if (node.pre === 'vs-limp') { pot = 2.5; toCall = hero === 'BB' ? 0 : hero === 'SB' ? 0.5 : 1; }
    else if (node.pre === 'vs-3bet') { const s = ['SB', 'BB'].includes(villain) ? 10 : 7.5; pot = 2.5 + s + (['SB', 'BB'].includes(villain) ? (villain === 'SB' ? 1 : 0.5) : 1.5); toCall = s - 2.5; eff = 100; }
    else if (node.pre === 'vs-4bet') { const s = ['SB', 'BB'].includes(hero) ? 10 : 7.5; pot = s + 23 + (['SB', 'BB'].includes(hero) ? (hero === 'SB' ? 1 : 0.5) : 1.5); toCall = 23 - s; }
    const activePositions = [hero, villain, ...others(hero, villain, seats, node.pre === 'vs-open-caller' ? 3 : 2)];
    return { ...base, mode: 'preflop', street: 'preflop', spotType, title: `${node.title} · ${hero} vs ${villain}`, board: [], pot: round(pot), toCall: round(toCall), effectiveStack: eff, activePositions, playersInPot: activePositions.length };
  }
  const street = node.col === 'pot' ? 'flop' : node.col;
  const count = { flop: 3, turn: 4, river: 5 }[street];
  const board = deck.slice(2, 2 + count);
  const nums = nodeNumbers(node.col === 'pot' ? 'f-cbet-ip' : id, hero, villain, seats);
  const bet = node.facing ? Math.min(round(nums.pot * node.facing), nums.stack) : 0;
  const tight = (node.pot ?? G.pot) !== 'srp' && (node.pot ?? G.pot) !== 'limped';
  const activePositions = [hero, villain, ...others(hero, villain, seats, G.ways)];
  return {
    ...base, mode: 'postflop', street, spotType: node.facing ? 'facing-bet' : 'continuation-bet',
    title: `${node.col === 'pot' ? NODES[`pot-${G.pot}`].title : node.title} · ${hero} vs ${villain}`,
    board, pot: round(nums.pot + bet), toCall: bet, effectiveStack: Math.max(0.5, nums.stack),
    activePositions, playersInPot: activePositions.length,
    heroRange: tight ? 'tight' : (G.pot === 'limped' ? 'wide' : 'balanced'), opponentRange: tight ? 'tight' : (G.pot === 'limped' ? 'wide' : 'balanced'),
  };
}

function visible(id) {
  const node = NODES[id];
  if (!node.ways.includes(G.ways)) return false;
  if (node.pots && !node.pots.includes(G.pot) && ['flop', 'turn', 'river'].includes(node.col)) return false;
  return true;
}

/** Nodes connected to the selection: everything upstream that can lead to it and downstream it leads to. */
function related(selected) {
  const down = new Set([selected]);
  const queue = [selected];
  while (queue.length) for (const n of NODES[queue.shift()].next) if (visible(n) && !down.has(n)) { down.add(n); queue.push(n); }
  const up = new Set([selected]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const [id, node] of Object.entries(NODES)) if (visible(id) && !up.has(id) && node.next.some((n) => up.has(n))) { up.add(id); grew = true; }
  }
  return new Set([...down, ...up]);
}

function ensureSeats(players) {
  const seats = pre(players);
  const pairs = nodePairs(G.selected, seats);
  if (!pairs.length) { G.hero = null; G.villain = null; return pairs; }
  if (!pairs.some(([h, v]) => h === G.hero && v === G.villain)) {
    const keepHero = pairs.find(([h]) => h === G.hero);
    [G.hero, G.villain] = keepHero ?? pairs[0];
  }
  return pairs;
}

function prepareSpot(players) {
  if (!G.hero) { G.spotId = null; return; }
  const key = `${G.selected}|${G.ways}|${G.pot}|${G.turn}|${G.hero}|${G.villain}|${players}`;
  if (key === G.spotKey && G.spotId && getSpots().some((s) => s.id === G.spotId)) return;
  try {
    const spot = registerSpot(buildSpot(G.selected, G.hero, G.villain, players));
    G.spotId = spot.id;
    G.spotKey = key;
  } catch (error) {
    G.spotId = null;
    G.spotKey = '';
    console.warn('Situation map: could not build spot', error);
  }
}

/** Handles clicks inside the map. Returns true when the click was for the map. */
export function graphClick(target) {
  const ways = target.closest('[data-map-ways]');
  if (ways) { G.ways = Number(ways.dataset.mapWays); if (!visible(G.selected)) G.selected = `pot-${G.pot}` in NODES && visible(`pot-${G.pot}`) ? `pot-${G.pot}` : 'pot-srp'; return true; }
  const node = target.closest('[data-map-node]');
  if (node) {
    const id = node.dataset.mapNode;
    if (NODES[id].pot) G.pot = NODES[id].pot;
    if (NODES[id].col === 'turn') G.turn = id;
    if (NODES[id].pots && !NODES[id].pots.includes(G.pot)) G.pot = NODES[id].pots[0];
    G.selected = id;
    return true;
  }
  const pot = target.closest('[data-map-pot]');
  if (pot) { G.pot = pot.dataset.mapPot; if (!visible(G.selected)) G.selected = `pot-${G.pot}`; return true; }
  const hero = target.closest('[data-map-hero]');
  if (hero) { G.hero = hero.dataset.mapHero; G.villain = null; return true; }
  const villain = target.closest('[data-map-villain]');
  if (villain) { G.villain = villain.dataset.mapVillain; return true; }
  return false;
}

const NODE_H = 62;
const GAP = 12;

function layout() {
  const cols = COLUMNS.map((c) => Object.keys(NODES).filter((id) => NODES[id].col === c.id && visible(id)));
  const tallest = Math.max(...cols.map((c) => c.length));
  const height = tallest * (NODE_H + GAP) - GAP + 8;
  const pos = new Map();
  cols.forEach((ids, ci) => {
    const top = (height - (ids.length * (NODE_H + GAP) - GAP)) / 2;
    ids.forEach((id, i) => pos.set(id, { ci, y: top + i * (NODE_H + GAP) + NODE_H / 2 }));
  });
  return { cols, height, pos };
}

function edgesSvg(pos, height, lit) {
  const n = COLUMNS.length;
  const colW = 1000 / n;
  const nodeW = colW * 0.84;
  const paths = [];
  for (const [id, node] of Object.entries(NODES)) {
    if (!pos.has(id)) continue;
    const a = pos.get(id);
    for (const to of node.next) {
      if (!pos.has(to)) continue;
      const b = pos.get(to);
      const x1 = a.ci * colW + colW / 2 + nodeW / 2;
      const x2 = b.ci * colW + colW / 2 - nodeW / 2;
      const mid = (x1 + x2) / 2;
      const on = lit.has(id) && lit.has(to) && (id === G.selected || to === G.selected || (lit.has(id) && lit.has(to)));
      paths.push(`<path class="map-edge ${on ? 'is-lit' : ''}" d="M${x1.toFixed(1)} ${a.y.toFixed(1)} C${mid.toFixed(1)} ${a.y.toFixed(1)} ${mid.toFixed(1)} ${b.y.toFixed(1)} ${x2.toFixed(1)} ${b.y.toFixed(1)}"/>`);
    }
  }
  return `<svg class="map-edges" viewBox="0 0 1000 ${height}" preserveAspectRatio="none" aria-hidden="true">${paths.join('')}</svg>`;
}

function chips(list, attr, current, label) {
  return `<div class="map-chips" role="group" aria-label="${safe(label)}">${list.map((p) => `<button type="button" class="map-chip ${p === current ? 'is-on' : ''}" data-${attr}="${safe(p)}" aria-pressed="${p === current}">${safe(p)}</button>`).join('')}</div>`;
}

function detail(players, solver) {
  const node = NODES[G.selected];
  const pairs = ensureSeats(players);
  prepareSpot(players);
  const study = getSpots().find((spot) => spot.id === G.spotId);
  const heroes = [...new Set(pairs.map(([h]) => h))];
  const villains = pairs.filter(([h]) => h === G.hero).map(([, v]) => v);
  const extra = study?.activePositions.slice(2) ?? [];
  const postflop = ['pot', 'flop', 'turn', 'river'].includes(node.col);
  const potChoices = postflop && node.col !== 'pot' ? Object.keys(POTS).filter((p) => (!node.pots || node.pots.includes(p)) && NODES[`pot-${p}`].ways.includes(G.ways)) : [];
  const leads = node.next.filter(visible);
  const where = G.hero && G.villain && postflop ? (isIP(G.hero, G.villain) ? 'IP' : 'OOP') : '';
  return `<aside class="map-detail" aria-live="polite">
    <p class="map-eyebrow">${safe(COLUMNS.find((c) => c.id === node.col).title)}${postflop && node.col !== 'pot' ? ` · ${safe(POTS[G.pot].label)}` : ''}</p>
    <h2>${safe(node.title)}</h2>
    ${potChoices.length > 1 ? `<div class="map-row"><span class="map-label">Pot</span>${chips(potChoices.map((p) => p), 'map-pot', G.pot, 'Pot type').replace(/>(limped|srp|3bet|4bet)</g, (m, p) => `>${POTS[p].short}<`)}</div>` : ''}
    ${G.hero ? `<div class="map-row"><span class="map-label">You</span>${chips(heroes, 'map-hero', G.hero, 'Your position')}</div>
    <div class="map-row"><span class="map-label">Against</span>${chips(villains, 'map-villain', G.villain, 'Main opponent')}</div>
    ${extra.length ? `<div class="map-row"><span class="map-label">Also in</span><span class="map-also">${extra.map(safe).join(' · ')}</span></div>` : ''}` : `<p class="map-none">Not possible at a ${players}-handed table.</p>`}
    ${study ? `<dl class="map-stats"><div><dt>Pot</dt><dd>${study.pot} BB</dd></div><div><dt>Effective</dt><dd>${study.effectiveStack} BB</dd></div>${where ? `<div><dt>Position</dt><dd>${where}</dd></div>` : ''}</dl>` : ''}
    ${study ? `<button type="button" class="button button-primary map-play" data-map-practice="${safe(study.id)}">Practice spot</button>` : ''}
    ${study ? strategyStudy(study, solver) : ''}
    ${leads.length ? `<div class="map-leads"><span class="map-label">Leads to</span>${leads.map((id) => `<button type="button" class="map-lead" data-map-node="${id}">${safe(NODES[id].title)} ›</button>`).join('')}</div>` : ''}
  </aside>`;
}

/** The whole map view. `players` is the table size from Settings. */
export function renderGraph(_state, _spots, { players = 6, solver } = {}) {
  if (!visible(G.selected)) G.selected = 'pot-srp';
  const { cols, height, pos } = layout();
  const lit = related(G.selected);
  const nodeHtml = cols.flatMap((ids, ci) => ids.map((id) => {
    const node = NODES[id];
    const p = pos.get(id);
    return `<button type="button" class="map-node col-${node.col} ${id === G.selected ? 'is-selected' : ''} ${lit.has(id) ? 'is-lit' : 'is-dim'}" data-map-node="${id}" style="left:${((ci + 0.08) / COLUMNS.length) * 100}%;top:${p.y - NODE_H / 2}px" aria-pressed="${id === G.selected}">
      <strong>${safe(node.title)}</strong></button>`;
  })).join('');
  return `<section class="situation-map" aria-label="Situation map">
    <header class="map-head">
      <div class="map-ways" role="group" aria-label="Players in the pot">
        ${[[2, 'Heads-up'], [3, '3-way'], [4, '4+ way']].map(([w, label]) => `<button type="button" class="map-way ${G.ways === w ? 'is-on' : ''}" data-map-ways="${w}" aria-pressed="${G.ways === w}">${label}</button>`).join('')}
      </div>
    </header>
    <div class="map-body">
      <div class="map-scroll">
        <div class="map-columns">${COLUMNS.map((c) => `<span>${safe(c.title)}</span>`).join('')}</div>
        <div class="map-canvas" style="height:${height}px">
          ${edgesSvg(pos, height, lit)}
          ${nodeHtml}
        </div>
      </div>
      ${detail(players, solver)}
    </div>
  </section>`;
}

// Exposed for tests.
export const _internal = { NODES, nodePairs, potSize, buildSpot, G, potPairs, preflopPairs };
