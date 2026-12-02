// Real solver bridge: b-inary/postflop-solver (AGPL-3.0-or-later) compiled to WebAssembly.
// Copyright (C) 2026 RangeLab contributors. Licensed under the GNU AGPL v3 or later (see LICENSE).
//
// What it does
//   buildSolveRequest(state)  -> a JSON request for solver/rangelab_solver.wasm, or { skip: reason }
//   readSolveResponse(...)    -> a solverProvider record ({ actions, source, solverMeta, sizeCurve })
//   createRealSolver(...)     -> { provider, solve, status, ... }. `provider` is a plain synchronous
//                                solverProvider for strategy.js: it returns a cached solve for the
//                                exact decision, else null so the built-in engine answers.
//
// Scope: heads-up turn and river decisions are solved live (river in milliseconds, turn in a few
// seconds). Flops are too big to solve live in a browser (about a minute and 350 MB even with one
// bet size), so they stay on the built-in DCFR estimate. Preflop stays on the 169-hand charts.
// The subgame starts at the beginning of the current street, so the line already played on this
// street (check, bet, raise) is replayed exactly in the solver tree. Ranges at the start of the
// street are the app's position/profile ranges (they are not narrowed by earlier streets' actions).
import { isInPosition, legalActions } from './game.js';
import { rangeMatrix } from './ranges.js';
import { strategyMatch } from './strategy.js';
import { REVIEW_EXPLOITABILITY_TARGET } from './solver-routing.js';

export const SOLVER_NAME = 'postflop-solver';
// Shown to players in source labels and tooltips. The author's handle (b-inary) read as a typo there;
// the credit and link stay in Settings and the license.
export const SOLVER_SOURCE = 'postflop-solver (DCFR)';
export const CHIPS_PER_BB = 100;

const chips = (bb) => Math.round(bb * CHIPS_PER_BB);
const toBB = (c) => Math.round((c / CHIPS_PER_BB) * 1000) / 1000;
const SUIT = { c: 'c', d: 'd', h: 'h', s: 's' };

/** Solver settings per street. Later-street trees are kept lean so a turn solve stays a few seconds. */
export const STREET_SETTINGS = {
  // Turn trees: the hero's own sizes are added exactly; other turn nodes get one bet size, rivers one bet and no raises.
  turn: { sizes: { flop: ['50%', ''], turn: ['60%', ''], river: ['75%', ''] }, maxIter: 200, targetPct: REVIEW_EXPLOITABILITY_TARGET, curve: false },
  river: { sizes: { flop: ['50%', '3x'], turn: ['75%', '3x'], river: ['33%,75%,150%', '3x'] }, maxIter: 1000, targetPct: 0.2, curve: true },
};

/** Extra hero sizes (in % of pot for bets, x of the bet faced for raises) solved for the size curve. */
export const CURVE_BETS = [25, 50, 100, 150];
export const CURVE_RAISES = [2.2, 3.5, 5];

function card(c) {
  const rank = c[0].toUpperCase();
  const suit = SUIT[c[1]?.toLowerCase()];
  if (!'23456789TJQKA'.includes(rank) || !suit) throw new Error(`Bad card ${c}`);
  return rank + suit;
}

function classOf(cards) {
  const order = 'AKQJT98765432';
  const [a, b] = cards.map(card).sort((x, y) => order.indexOf(x[0]) - order.indexOf(y[0]));
  if (a[0] === b[0]) return a[0] + b[0];
  return a[0] + b[0] + (a[1] === b[1] ? 's' : 'o');
}

/** A range string ("AA:1,AKs:0.75,...") from the app's 13x13 range for a seat. */
export function rangeString(profile, position, overrides, players, mustInclude = null) {
  const parts = [];
  let found = false;
  for (const row of rangeMatrix(profile ?? 'balanced', position, overrides ?? {}, players)) {
    for (const { hand, weight } of row) {
      let w = Math.round(weight * 1000) / 1000;
      if (hand === mustInclude) { found = true; w = Math.max(w, 0.01); }
      if (w > 0) parts.push(w >= 1 ? hand : `${hand}:${w}`);
    }
  }
  if (mustInclude && !found) parts.push(`${mustInclude}:0.01`);
  return parts.join(',');
}

function isMultiway(state) {
  return Boolean(state.streetStartedMultiway) || (state.playersInPot ?? 2) > 2
    || (Array.isArray(state.activePositions) && state.activePositions.length > 2);
}

function replayStreet(state, heroStreet, toCall, startStack) {
  const recorded = state.liveStreetLine;
  if (!recorded || recorded.street !== state.street || recorded.hero !== state.heroPosition
    || recorded.opponent !== state.opponentPosition || recorded.toCall !== toCall
    || recorded.heroCommitted !== heroStreet) return null;

  const committed = new Map([[recorded.hero, 0], [recorded.opponent, 0]]);
  return recorded.actions.map(({ type, position, amount }) => {
    if (type === 'check') return { a: 'check' };
    const to = committed.get(position) + chips(amount);
    committed.set(position, to);
    if (type === 'call') return { a: 'call' };
    return to >= startStack ? { a: 'allin' } : { a: type, to };
  });
}

/**
 * Turns an engine decision into a solver request. The subgame is the current street:
 * pot and stack at the start of the street, then the street's line up to the hero.
 */
export function buildSolveRequest(state, { curve = false, settings = STREET_SETTINGS } = {}) {
  if (!state || state.complete) return { skip: 'No decision' };
  if (!['turn', 'river'].includes(state.street)) return { skip: state.street === 'flop' ? 'Flop solves are too large to run live' : 'Preflop uses the charts' };
  if (isMultiway(state)) return { skip: 'Multiway pots are not supported by the solver' };
  if (state.rakeRate > 0) return { skip: 'The bundled live solver uses zero rake' };
  const legal = legalActions(state);
  if (!legal.length) return { skip: 'No legal actions' };

  const heroIP = isInPosition(state);
  const heroPlayer = heroIP ? 1 : 0;
  const heroStreet = Math.max(0, state.heroCommitted ?? 0);
  const toCall = Math.max(0, state.toCall ?? 0);
  const villainStreet = heroStreet + toCall;
  const startPot = chips(state.pot - heroStreet - villainStreet);
  const startStack = chips(state.effectiveStack + heroStreet);
  if (startPot <= 0 || startStack <= 0) return { skip: 'No chips behind' };

  let line = replayStreet(state, heroStreet, toCall, startStack);
  const wager = (to, raise) => (to >= startStack ? { a: 'allin' } : { a: raise ? 'raise' : 'bet', to });
  if (!line) {
    line = [];
    if (toCall === 0) {
      if (heroStreet > 0) return { skip: 'Unexpected line' };
      if (heroIP) line.push({ a: 'check' });
    } else if (heroStreet === 0) {
      if (!heroIP) line.push({ a: 'check' });
      line.push(wager(chips(villainStreet), false));
    } else {
      if (heroIP) line.push({ a: 'check' });
      line.push(wager(chips(heroStreet), false), wager(chips(villainStreet), true));
    }
  }

  // Hero's node offers exactly the app's actions (plus extra sizes when a size curve is wanted).
  const heroActions = [];
  const seen = new Set();
  const push = (act) => {
    const key = `${act.a}:${act.to ?? 0}`;
    if (!seen.has(key)) { seen.add(key); heroActions.push(act); }
  };
  const facing = toCall > 0;
  for (const action of legal) {
    if (action.id === 'fold' || action.id === 'check' || action.id === 'call') push({ a: action.id });
    else if (action.id === 'all-in') push({ a: 'allin' });
    else {
      const to = chips(heroStreet + action.size);
      push(to >= startStack ? { a: 'allin' } : { a: facing ? 'raise' : 'bet', to });
    }
  }
  if (curve && settings[state.street].curve) {
    const pot = chips(state.pot);
    const extra = facing
      ? CURVE_RAISES.map((x) => Math.round(chips(villainStreet) * x))
      : CURVE_BETS.map((pct) => Math.round(pot * pct / 100));
    for (const to of extra) {
      const minTo = facing ? chips(villainStreet) * 2 - chips(heroStreet) : CHIPS_PER_BB;
      if (to >= minTo && to < startStack * 0.97) push({ a: facing ? 'raise' : 'bet', to });
    }
  }

  const hero = classOf(state.heroCards);
  const villainProfile = state.opponentRange ?? 'balanced';
  const conf = settings[state.street];
  const request = {
    board: state.board.map(card).join(''),
    ranges: ['', ''],
    pot: startPot,
    stack: startStack,
    sizes: conf.sizes,
    line,
    hero_player: heroPlayer,
    hero_hand: state.heroCards.map(card).join(''),
    hero_actions: heroActions,
    max_iter: conf.maxIter,
    target_pct: conf.targetPct,
    compress: false,
    max_memory_mb: 900,
  };
  const heroRange = rangeString(state.heroRange, state.heroPosition, state.heroRangeWeights, state.players, hero);
  const villainRange = rangeString(villainProfile, state.opponentPosition,
    state.streetStartOpponentRangeWeights ?? state.opponentRangeWeights, state.players);
  request.ranges[heroPlayer] = heroRange;
  request.ranges[1 - heroPlayer] = villainRange;
  return { request, legal };
}

function solverKey([kind, to], startStack) {
  if (kind === 'allin' || to >= startStack) return 'allin';
  return kind === 'bet' || kind === 'raise' ? `${kind}:${to}` : kind;
}

/**
 * Maps a solver response back onto the engine's legal actions. Frequencies of extra curve sizes
 * go to the nearest legal size (log distance), so the bar always shows the app's own buttons.
 * EVs are additional BB from this decision for the hero's exact hand. The native solver
 * already sets fold to zero, including when Hero put chips in earlier on this street.
 */
export function readSolveResponse(state, request, legal, response) {
  if (!response?.ok) return null;
  const startStack = request.stack;
  const heroStreet = chips(Math.max(0, state.heroCommitted ?? 0));
  const solved = response.actions.map((act, i) => ({
    key: solverKey(act, startStack), kind: act[0], to: act[1],
    frequency: response.strategy[i] * 100, ev: toBB(response.ev[i]), rangeFrequency: response.range_strategy[i] * 100,
  }));
  const keyOf = (action) => {
    if (['fold', 'check', 'call'].includes(action.id)) return action.id;
    if (action.id === 'all-in') return 'allin';
    const to = chips(state.heroCommitted ?? 0) + chips(action.size);
    return to >= startStack ? 'allin' : `${(state.toCall ?? 0) > 0 ? 'raise' : 'bet'}:${to}`;
  };
  const byKey = new Map(solved.map((s) => [s.key, s]));
  const mapped = legal.map((action) => ({ action, hit: byKey.get(keyOf(action)) }));
  if (mapped.some(({ hit }) => !hit)) return null;

  // Fold extra sizes into the nearest legal wager.
  const legalWagers = mapped.filter(({ action }) => !['fold', 'check', 'call'].includes(action.id));
  const used = new Set(mapped.map(({ hit }) => hit.key));
  const freq = new Map(mapped.map(({ action, hit }) => [action.id, hit.frequency]));
  const extraSizes = solved.filter((s) => !used.has(s.key));
  for (const extra of extraSizes) {
    if (!legalWagers.length) continue;
    const near = legalWagers.reduce((best, w) => {
      const d = Math.abs(Math.log(chips(w.action.size) + heroStreet) - Math.log(extra.to));
      return !best || d < best.d ? { w, d } : best;
    }, null).w;
    freq.set(near.action.id, freq.get(near.action.id) + extra.frequency);
  }

  // Round to one decimal, totalling exactly 100.
  const total = [...freq.values()].reduce((a, b) => a + b, 0) || 1;
  const actions = mapped.map(({ action, hit }) => ({
    id: action.id, size: action.size,
    frequency: Math.round((freq.get(action.id) / total) * 1000) / 10,
    ev: Math.round(hit.ev * 100) / 100,
  }));
  const drift = Math.round((100 - actions.reduce((s, a) => s + a.frequency, 0)) * 10) / 10;
  const top = actions.reduce((a, b) => (b.frequency > a.frequency ? b : a));
  top.frequency = Math.round((top.frequency + drift) * 10) / 10;

  const sizeCurve = solved.filter((s) => s.kind === 'bet' || s.kind === 'raise' || s.kind === 'allin')
    .map((s) => ({ size: toBB(Math.min(s.to, startStack) - heroStreet), ev: Math.round(s.ev * 100) / 100, frequency: Math.round(s.frequency * 10) / 10 }))
    .sort((a, b) => a.size - b.size);

  return {
    actions,
    sizeCurve,
    source: SOLVER_SOURCE,
    solverOrigin: 'verified',
    solverMeta: {
      algorithm: 'postflop-solver DCFR',
      exploitabilityPct: Math.round(response.exploitability_pct * 100) / 100,
      converged: response.exploitability_pct <= REVIEW_EXPLOITABILITY_TARGET,
      iterations: response.iterations,
      memoryMB: Math.round(response.memory_mb),
      equity: Math.round(response.equity * 1000) / 10,
      modeledRanges: Boolean(state.narrowedRanges || state.opponentRangeConditioned),
      projectedWagers: extraSizes.some(({ frequency }) => frequency >= 0.05),
      narrowedRanges: Boolean(state.narrowedRanges || Object.keys(state.heroRangeWeights || {}).length || Object.keys(state.opponentRangeWeights || {}).length),
      street: state.street,
    },
  };
}

/** Key for one decision node (same fields strategy.js matches imported records on). */
export function decisionKey(state) {
  const streetStart = Object.entries(state.streetStartOpponentRangeWeights ?? {}).sort(([a], [b]) => a.localeCompare(b));
  const line = replayStreet(state, state.heroCommitted ?? 0, state.toCall ?? 0,
    chips(state.effectiveStack + (state.heroCommitted ?? 0)));
  return JSON.stringify([strategyMatch(state), state.heroCommitted ?? 0, Boolean(state.streetStartedMultiway), line,
    (state.activePositions ?? []).length, Object.hasOwn(state, 'streetStartOpponentRangeWeights') ? streetStart : null]);
}

/**
 * Low-level runner over the WebAssembly exports (rl_alloc, rl_free, rl_solve, rl_out_len, memory).
 * Used directly in Node tests and inside the worker in the browser.
 */
export function wasmRunner(instance) {
  const x = instance.exports;
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  return (request) => {
    const bytes = enc.encode(JSON.stringify(request));
    const ptr = x.rl_alloc(bytes.length);
    new Uint8Array(x.memory.buffer, ptr, bytes.length).set(bytes);
    const out = x.rl_solve(ptr, bytes.length);
    x.rl_free(ptr, bytes.length);
    return JSON.parse(dec.decode(new Uint8Array(x.memory.buffer, out, x.rl_out_len()).slice()));
  };
}

/** Solves one decision synchronously with a runner (tests, tools). Returns a provider record or { skip }. */
export function solveWith(run, state, options = {}) {
  const built = buildSolveRequest(state, options);
  if (built.skip) return built;
  const response = run(built.request);
  if (!response.ok) return { skip: response.error ?? 'Solver error' };
  return readSolveResponse(state, built.request, built.legal, response) ?? { skip: 'Solver tree did not match the legal actions' };
}

/**
 * The app-facing solver. `runAsync(request)` must return a Promise of the raw response; in the
 * browser it posts to src/solver-worker.js. Results are cached per decision; `provider(state)` is
 * synchronous and returns null until a solve has finished.
 *
 *   const real = createRealSolver({ runAsync: workerRunner(new URL('./solver-worker.js', import.meta.url)) });
 *   await real.solve(spot);              // or real.solve(spot, { timeoutMs: 4000 })
 *   calculateStrategy(spot, real.provider);
 */
export function createRealSolver({ runAsync, cacheSize = 200, onUpdate = null } = {}) {
  const cache = new Map();
  const pending = new Map();
  const skipped = new Map();
  const remember = (key, value) => {
    cache.set(key, value);
    if (cache.size > cacheSize) cache.delete(cache.keys().next().value);
  };
  function status(state) {
    const key = decisionKey(state);
    if (cache.has(key)) return { state: 'solved', result: cache.get(key) };
    if (pending.has(key)) return { state: 'solving' };
    if (skipped.has(key)) return { state: 'skipped', reason: skipped.get(key) };
    const built = buildSolveRequest(state);
    return built.skip ? { state: 'skipped', reason: built.skip } : { state: 'idle' };
  }
  function solve(state, { timeoutMs = Infinity, curve = true } = {}) {
    // A tree with extra wager sizes can legitimately change the strategy. Reasoning
    // solves on compact trees must never replace the review's reference solution.
    const key = curve ? decisionKey(state) : `${decisionKey(state)}|compact`;
    if (cache.has(key)) return Promise.resolve(cache.get(key));
    let job = pending.get(key);
    if (!job) {
      const built = buildSolveRequest(state, { curve });
      if (built.skip) { skipped.set(key, built.skip); return Promise.resolve(null); }
      job = Promise.resolve(runAsync(built.request)).then((response) => {
        pending.delete(key);
        // If these ranges cannot be solved, let the caller use its approximation.
        // An exact result for a different range belongs to a different decision.
        const record = response?.ok ? readSolveResponse(state, built.request, built.legal, response) : null;
        if (record) remember(key, record);
        else skipped.set(key, response?.error ?? 'Solver tree did not match the legal actions');
        onUpdate?.(state, record);
        return record;
      }, (error) => { pending.delete(key); skipped.set(key, String(error?.message ?? error)); return null; });
      pending.set(key, job);
    }
    if (!Number.isFinite(timeoutMs)) return job;
    return Promise.race([job, new Promise((resolve) => setTimeout(() => resolve(null), timeoutMs))]);
  }
  const provider = (state) => cache.get(decisionKey(state)) ?? null;
  return { provider, solve, status, cache };
}

/** Promise-based runner over a module Worker that hosts the WebAssembly solver. */
export function workerRunner(url, { wasmUrl } = {}) {
  let worker = null;
  let seq = 0;
  const waiting = new Map();
  const start = () => {
    worker = new Worker(url, { type: 'module' });
    worker.onmessage = ({ data }) => {
      const done = waiting.get(data.id);
      if (done) { waiting.delete(data.id); done(data.response); }
    };
    worker.onerror = () => {
      for (const done of waiting.values()) done({ ok: false, error: 'Solver worker failed' });
      waiting.clear();
      worker = null;
    };
    if (wasmUrl) worker.postMessage({ type: 'init', wasmUrl: String(wasmUrl) });
  };
  return (request) => new Promise((resolve) => {
    if (!worker) start();
    seq += 1;
    waiting.set(seq, resolve);
    worker.postMessage({ type: 'solve', id: seq, request });
  });
}
