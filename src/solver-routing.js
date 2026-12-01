import { legalActions } from './game.js';

export const REVIEW_EXPLOITABILITY_TARGET = 0.25;

export function validSolverActions(actions) {
  if (!Array.isArray(actions) || !actions.length) return false;
  const ids = new Set();
  let total = 0;
  for (const action of actions) {
    if (!action || typeof action.id !== 'string' || ids.has(action.id)
      || !Number.isFinite(action.frequency) || action.frequency < 0 || action.frequency > 100
      || !Number.isFinite(action.ev)) return false;
    ids.add(action.id);
    total += action.frequency;
  }
  return Math.abs(total - 100) < 0.001;
}

export function matchesSolverActions(record, legal) {
  if (!validSolverActions(record?.actions) || record.actions.length !== legal.length) return false;
  return legal.every(({ id, size }) => record.actions.some((a) => a.id === id && (a.size === undefined || a.size === size)));
}

/** Confidence describes the benchmark for this decision and its configured inputs. */
export function solverConfidence(result) {
  const meta = result.solverMeta;
  if (result.exploitActive) return { bars: 1, reason: 'Action values were adjusted using an opponent tendency model.' };
  if (result.solverOrigin === 'illustrative' || /illustrative/i.test(result.source ?? '')) {
    return { bars: 1, reason: 'Example strategy with made-up frequencies and EVs.' };
  }
  if (!result.exact) {
    if (meta?.rangeCheckOnly) return { bars: 1, reason: 'This check-only reference uses sampled ranges and estimated continuations.' };
    if (meta?.algorithm === 'GTO-169-Chart') return { bars: 1, reason: 'Frequencies and EVs come from an authored preflop chart.' };
    return { bars: 1, reason: 'This postflop model samples ranges and estimates future betting.' };
  }
  if (result.solverOrigin !== 'verified') {
    return { bars: 2, reason: 'The reference matches this decision. Solver provenance and convergence are unverified.' };
  }
  if (meta?.modeledContinuation) {
    return { bars: 2, reason: 'A GTOpen preflop solve matches this decision. Pots that reach the flop are valued by the GTOpen equity-realization model, not a full postflop solve.' };
  }
  if (meta?.projectedWagers) return { bars: 2, reason: 'The solver combined neighboring wager sizes for display.' };
  if (meta?.modeledRanges) return { bars: 2, reason: 'The solver used ranges estimated from the hand’s betting line.' };
  if (meta?.estimatedTree || result.actions?.some((action) => action.offTree || action.evModel || !Number.isFinite(action.size))) {
    return { bars: 2, reason: 'Part of the displayed action tree relies on an estimate or an incomplete match.' };
  }
  const exploitability = meta?.exploitabilityPct;
  if (!Number.isFinite(exploitability) || exploitability < 0) {
    return { bars: 2, reason: 'The solver matched this decision. Convergence data is unavailable.' };
  }
  if (exploitability > REVIEW_EXPLOITABILITY_TARGET) {
    return { bars: 2, reason: `The solve reached ${exploitability}% pot exploitability above the ${REVIEW_EXPLOITABILITY_TARGET}% review target.` };
  }
  if (meta.converged === false) return { bars: 2, reason: `The solve did not reach the ${REVIEW_EXPLOITABILITY_TARGET}% pot exploitability target.` };
  return { bars: 3, reason: `Matching solved tree at ${exploitability}% pot exploitability for the configured ranges and sizes.` };
}

/**
 * Adapters offer synchronous lookup and may prepare a result asynchronously. Registration order
 * breaks ties. Adapters with a lower ceiling cannot displace an already stronger reference.
 */
export function createSolverRouter(adapters) {
  const ordered = adapters.filter(Boolean);

  function bestReference(state) {
    const legal = legalActions(state);
    if (!legal.length) return null;
    let best = null;
    for (const [index, adapter] of ordered.entries()) {
      let record;
      try { record = adapter.lookup(state); } catch { continue; }
      if (!matchesSolverActions(record, legal)) continue;
      const bars = solverConfidence({ ...record, exact: true }).bars;
      if (!best || bars > best.bars) best = { record, index, bars };
      if (bars === 3) break;
    }
    return best;
  }

  const provider = (state) => bestReference(state)?.record ?? null;

  function available(state) {
    const best = bestReference(state);
    return ordered.filter((adapter, index) => {
      if (!adapter.solve) return false;
      try {
        if (!['idle', 'solving'].includes(adapter.status(state).state)) return false;
      } catch { return false; }
      const ceiling = adapter.ceiling ?? 3;
      return !best || ceiling > best.bars || (ceiling === best.bars && index < best.index);
    });
  }

  async function prepare(state, { timeoutMs = Infinity } = {}) {
    const start = Date.now();
    for (const adapter of available(state)) {
      const remaining = timeoutMs - (Date.now() - start);
      if (remaining <= 0) break;
      let timer;
      try {
        const job = adapter.solve(state, { timeoutMs: remaining });
        if (Number.isFinite(remaining)) {
          await Promise.race([job, new Promise((resolve) => { timer = setTimeout(resolve, remaining); })]);
        } else await job;
      } catch { continue; }
      finally { clearTimeout(timer); }
      if (bestReference(state)?.bars === 3) break;
    }
    return provider(state);
  }

  return { provider, prepare, canPrepare: (state) => available(state).length > 0 };
}
