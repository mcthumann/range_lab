// Exports ~11 RangeLab decisions with full context: the spot, solver output, per-combo strategies
// across the hero's range (solver spots), both ranges by hand kind, the range read, and the
// app's current template explanation. Run with node from anywhere; imports the repo modules.
// Usage: node tools/ai-coach-eval/export-spots.mjs <out-dir>. See docs/AI_COACH_EVAL.md.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const ROOT = new URL('../../', import.meta.url).href;
const imp = (p) => import(new URL(p, ROOT).href);
const { createSpot, legalActions, getBoardTexture, isInPosition } = await imp('src/game.js');
const { rangeMatrix } = await imp('src/ranges.js');
const { wasmRunner, buildSolveRequest, readSolveResponse } = await imp('src/real-solver.js');
const { calculateStrategy, calculateExploitStrategy } = await imp('src/strategy.js');
const { rangeRead, handKind, rangeSummary } = await imp('src/hand-read.js');
const { decisionInsight } = await imp('src/insight.js');

const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });
const wasm = readFileSync(new URL('solver/rangelab_solver.wasm', ROOT));
const { instance } = await WebAssembly.instantiate(wasm, {});
const run = wasmRunner(instance);

const SUITS = ['s', 'h', 'd', 'c'];
function combosOf(hand) {
  const [a, b, t] = hand;
  const out = [];
  if (a === b) { for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) out.push([a + SUITS[i], b + SUITS[j]]); }
  else if (t === 's') for (const s of SUITS) out.push([a + s, b + s]);
  else for (const s of SUITS) for (const u of SUITS) if (s !== u) out.push([a + s, b + u]);
  return out;
}
function comboRange(profile, position, overrides, players, dead) {
  const rows = [];
  for (const row of rangeMatrix(profile, position, overrides ?? {}, players)) for (const { hand, weight } of row) {
    if (weight <= 0) continue;
    for (const cards of combosOf(hand)) if (!cards.some((c) => dead.includes(c))) rows.push({ hand, cards, weight });
  }
  return rows;
}
function byKind(range, board) {
  const m = new Map();
  let total = 0;
  for (const { cards, weight } of range) { const k = handKind(cards, board); m.set(k, (m.get(k) ?? 0) + weight); total += weight; }
  return { combos: Math.round(total * 10) / 10, byKind: Object.fromEntries([...m].sort((a, b) => b[1] - a[1]).map(([k, w]) => [k, `${Math.round((w / total) * 1000) / 10}%`])) };
}
const r1 = (x) => Math.round(x * 10) / 10;

// Strategy for many hero combos at the same solver node (only the hero hand changes).
function comboTable(state, maxCombos = 400) {
  const built = buildSolveRequest(state);
  if (built.skip) return null;
  const heroRange = comboRange(state.heroRange, state.heroPosition, state.heroRangeWeights, state.players, state.board);
  const seen = new Set();
  const picks = [];
  for (const c of heroRange) { const key = c.cards.join(''); if (!seen.has(key)) { seen.add(key); picks.push(c); } }
  // One combo per class plus suit variants on flush/blocker-relevant classes is too many; take every class's
  // first two combos, which keeps suit variety (e.g. AsXs vs AhXh).
  const perClass = new Map();
  for (const c of picks) { const l = perClass.get(c.hand) ?? []; if (l.length < 2) l.push(c); perClass.set(c.hand, l); }
  const chosen = [...perClass.values()].flat().slice(0, maxCombos);
  const rows = [];
  let rangeStrategy = null;
  for (const { hand, cards, weight } of chosen) {
    const req = { ...built.request, hero_hand: cards.join('') };
    const res = run(req);
    if (!res.ok) continue;
    rangeStrategy ??= Object.fromEntries(res.actions.map((a, i) => [`${a[0]}${a[1] ? ':' + r1(a[1] / 100) + 'bb' : ''}`, `${r1(res.range_strategy[i] * 100)}%`]));
    rows.push({ combo: cards.join(''), class: hand, weight, kind: handKind(cards, state.board), equity: r1(res.equity * 100),
      strategy: Object.fromEntries(res.actions.map((a, i) => [`${a[0]}${a[1] ? ':' + r1(a[1] / 100) + 'bb' : ''}`, r1(res.strategy[i] * 100)])) });
  }
  return { rows, rangeStrategy };
}

function provider(state) {
  const built = buildSolveRequest(state);
  if (built.skip) return null;
  const res = run(built.request);
  return readSolveResponse(state, built.request, built.legal, res);
}

const make = (id, patch = {}) => ({ ...createSpot(id), ...patch });
const SPECS = [
  { key: 'S01-river-bluffcatch-TPTK', why: 'River bluff-catch vs polarized bet, strong hand with a mixed raise', state: make('river-bluff-catch'), chosen: 'raise' },
  { key: 'S02-river-bluffcatch-underpair', why: 'River bluff-catch with a weak pair vs polarized bet', state: make('river-bluff-catch', { heroCards: ['Jc', 'Jh'] }), chosen: 'fold' },
  { key: 'S03-river-thin-value', why: 'River thin value after a check: second pair on a K river', state: make('river-thin-value'), chosen: 'check' },
  { key: 'S04-river-missed-draw-bluff', why: 'River missed flush draw, choose bluff/size or give up', state: make('river-thin-value', { heroCards: ['Js', 'Ts'], board: ['Qd', '7s', '2c', '9s', '3c'] }), chosen: 'check' },
  { key: 'S05-turn-probe-draw', why: 'Turn facing probe with top pair + flush draw + straight draw', state: make('turn-draw-probe'), chosen: 'call' },
  { key: 'S06-turn-ace-barrel-gutshot', why: 'Turn barrel decision on an ace with a gutshot', state: make('turn-overcard-barrel', { heroCards: ['Jh', 'Th'] }), chosen: null },
  { key: 'S07-flop-monotone-blocker', why: 'Monotone flop c-bet with the nut-flush blocker and no pair (engine estimate)', state: make('flop-monotone-cbet'), chosen: null },
  { key: 'S08-flop-multiway-wet', why: 'Three-way wet flop with top pair top kicker (multiway estimate)', state: make('flop-wet-cbet', { playersInPot: 3, activePositions: ['SB', 'BB', 'BTN'], pot: 8 }), chosen: 'bet-large' },
  { key: 'S09-preflop-3bet-A5s', why: 'Preflop 3-bet bluff candidate A5s on the button vs CO open', state: make('preflop-btn-three-bet'), chosen: 'call' },
  { key: 'S10-exploit-station-thin-value', why: 'Same thin-value river vs a Calling Station', state: make('river-thin-value', { opponentProfile: 'station' }), chosen: 'check', exploit: true },
  { key: 'S11-exploit-nit-bluffcatch', why: 'Same TPTK bluff-catch vs a Nit', state: make('river-bluff-catch', { opponentProfile: 'nit' }), chosen: 'call', exploit: true },
];

const index = [];
for (const spec of SPECS) {
  const t0 = Date.now();
  const state = spec.state;
  const solved = provider(state);
  const exact = Boolean(solved?.actions);
  const result = calculateStrategy(state, exact ? () => solved : undefined, { exploit: Boolean(spec.exploit) });
  const dead = [...state.heroCards, ...state.board];
  const villain = comboRange(state.opponentRange ?? 'balanced', state.opponentPosition, state.opponentRangeWeights, state.players, dead);
  const hero = comboRange(state.heroRange ?? 'balanced', state.heroPosition, state.heroRangeWeights, state.players, state.board);
  const read = state.board.length >= 3 ? rangeRead(state.heroCards, state.board, villain) : null;
  if (read) read.position = state.opponentPosition;
  const chosen = spec.chosen ? result.actions.find((a) => a.id === spec.chosen) : null;
  const insight = decisionInsight({ spot: state, result, read, chosen });
  const template = insight ? { heading: insight.heading, paragraphs: insight.paragraphs.map((p) => p.replace(/<[^>]+>/g, '').replace(/&#39;/g, "'").replace(/&amp;/g, '&')) } : null;
  const table = exact ? comboTable(state) : null;
  const legal = legalActions(state);
  const context = {
    id: spec.key,
    description: state.description,
    game: 'No-limit hold\'em cash, 100bb, no rake',
    tableSize: state.players,
    street: state.street,
    spotType: state.spotType,
    heroPosition: state.heroPosition,
    opponentPosition: state.opponentPosition,
    heroInPosition: state.board.length ? isInPosition(state) : null,
    playersInPot: state.playersInPot ?? 2,
    heroCards: state.heroCards,
    board: state.board,
    boardTexture: state.board.length ? getBoardTexture(state.board) : null,
    heroMadeHand: state.board.length ? handKind(state.heroCards, state.board) : null,
    potBB: state.pot,
    toCallBB: state.toCall,
    effectiveStackBB: state.effectiveStack,
    opponentRangeProfile: state.opponentRange,
    opponentPlayerType: spec.exploit ? result.exploit?.profileLabel : null,
    legalActions: legal.map((a) => ({ id: a.id, label: a.label, sizeBB: a.size })),
    strategySource: result.source,
    strategyIsExactSolve: exact,
    strategy: result.actions.map((a) => ({ id: a.id, sizeBB: a.size, frequencyPct: a.frequency, evBB: a.ev })),
    gtoStrategyBeforeExploit: spec.exploit ? result.gtoActions.map((a) => ({ id: a.id, frequencyPct: a.frequency, evBB: a.ev })) : undefined,
    exploitModel: spec.exploit ? { player: result.exploit.profileLabel, trait: result.exploit.trait, note: result.exploit.note, how: 'Heuristic EV shift applied to the solver EVs by player type; not a re-solve against a modeled range.' } : undefined,
    evNote: exact ? 'EVs in BB for the hero\'s exact hand, measured from the start of this street (fold = 0).' : 'Built-in DCFR estimate, not an exact solve; EVs are model estimates.',
    heroEquityVsRange: exact ? solved.solverMeta.equity : r1(result.equity),
    potOddsPct: result.potOdds == null ? null : r1(result.potOdds),
    mdfPct: result.mdf == null ? null : r1(result.mdf),
    solverMeta: exact ? solved.solverMeta : null,
    opponentRange: byKind(villain, state.board.length >= 3 ? state.board : []),
    heroRange: byKind(hero, state.board.length >= 3 ? state.board : []),
    rangeRead: read && { ahead: { share: r1(read.ahead.share * 100) + '%', kinds: read.ahead.kinds }, close: { share: r1(read.close.share * 100) + '%', kinds: read.close.kinds }, behind: { share: r1(read.behind.share * 100) + '%', kinds: read.behind.kinds } },
    heroRangeStrategyAtThisNode: table?.rangeStrategy ?? null,
    otherHeroCombosAtThisNode: table?.rows ?? null,
    factors: (result.factors ?? []).map((f) => ({ label: f.label, detail: f.detail ?? f.text ?? f.summary ?? null, lean: f.lean ? { actionId: f.lean.actionId, strength: f.lean.strength, delta: f.lean.delta, reference: f.lean.reference } : null })),
    heroChoseAction: chosen?.id ?? null,
    dataNotes: [
      "Ranges are the app's preflop position/profile ranges and are NOT narrowed by earlier streets; hand-kind shares and the hero range strategy reflect that.",
      exact ? "otherHeroCombosAtThisNode: the solver strategy for other combos in the hero range at this exact node (two combos per hand class), with each combo's equity vs the opponent range. Action keys like raise:53.4bb are raise-to amounts for this street."
        : "No exact solve: strategy is the app's built-in estimate; no per-combo data.",
      ...(spec.exploit ? ['The exploit strategy comes from a heuristic EV shift by player type; the opponent range used for equity is still the modeled range above, not a player-type range.'] : []),
    ],
  };
  writeFileSync(`${OUT}/${spec.key}.json`, JSON.stringify(context, null, 1));
  writeFileSync(`${OUT}/${spec.key}.template.json`, JSON.stringify(template, null, 1));
  index.push({ key: spec.key, why: spec.why, exact, combos: table?.rows.length ?? 0, ms: Date.now() - t0, lead: [...result.actions].sort((a, b) => b.frequency - a.frequency).map((a) => `${a.id} ${a.frequency}%`).join(', ') });
  console.log(index.at(-1));
}
writeFileSync(`${OUT}/index.json`, JSON.stringify(index, null, 1));
