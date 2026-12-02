// Snap points for the bet/raise slider (Claude). Pure functions, no DOM.
// Snap sizes are fine near the minimum and coarser toward all-in. An interior pot marker anchors
// the track just left of center without changing the available sizes.
// Sizes are in the same units as betSizeBounds(): chips the hero adds now (raise-to minus committed).

const round = (n, step) => Math.round(n / step) * step;
const round2 = (n) => Math.round(n * 100) / 100;

// Bets into an unopened pot: percent-of-pot stops, dense where real sizes live (20–150%).
export const BET_POT_PCTS = [10, 15, 20, 25, 30, 33, 35, 40, 45, 50, 55, 60, 66, 70, 75, 80, 85, 90, 100,
  110, 125, 133, 150, 175, 200, 250, 300, 400, 500];

// Raises: "raise to" amounts in BB, stepping about 6% of the current size, on round steps.
const RAISE_STEPS = [0.25, 0.5, 1, 2, 2.5, 5, 10];
function raiseStep(raiseTo) {
  const target = Math.max(0.25, raiseTo * 0.06);
  return RAISE_STEPS.filter((step) => step <= target).at(-1);
}

/** Nice BB value for a bet: tenths while small, then halves, then whole BB. */
export function niceBet(size) {
  if (size < 10) return round2(round(size, 0.1));
  if (size < 40) return round2(round(size, 0.5));
  return Math.round(size);
}

// The current pot includes the wager faced. Call first, then raise by a share of the enlarged pot.
export function potSizedWager(pot, toCall, multiple) {
  return round2(toCall + (pot + toCall) * multiple);
}

export function potSizingMarks(bounds, { pot, toCall = 0 }) {
  if (!(pot > 0)) return [];
  return [0.5, 1, 2].map((multiple) => ({ multiple, size: potSizedWager(pot, toCall, multiple) }))
    .filter(({ size }) => size >= bounds.minSize && size <= bounds.maxSize);
}

// Visual ruler ticks strictly in reference to pot percentage (33%, 50%, 75%, 100%, 200%).
const RULER_POT_PCTS = [33, 50, 75, 100, 200];
const RULER_PRIORITY = [100, 50, 200, 33, 75];

export function potRulerMarks(bounds, { pot, toCall = 0 }, stops, track) {
  if (!(pot > 0) || !bounds) return [];
  const raw = RULER_POT_PCTS.map((pct) => {
    const multiple = pct / 100;
    const size = potSizedWager(pot, toCall, multiple);
    return { pct, multiple, size, position: stopPercent(stops, size, track) };
  }).filter(({ size }) => size >= bounds.minSize && size <= bounds.maxSize);
  // Keep labels spaced apart cleanly (always prioritizing 100%, then 50%, 200%, 33%, 75%).
  const labeled = new Set();
  const keptPos = [];
  for (const pct of RULER_PRIORITY) {
    const m = raw.find((item) => item.pct === pct);
    if (!m) continue;
    if (keptPos.every((p) => Math.abs(p - m.position) >= 10)) {
      labeled.add(pct);
      keptPos.push(m.position);
    }
  }
  return raw.map((m) => ({ ...m, showLabel: labeled.has(m.pct) }));
}

/**
 * The slider's stops for a decision.
 * bounds: { minSize, maxSize, isRaise, presets? }  state: { pot, heroCommitted }
 * Returns ascending sizes, always starting at the legal minimum and ending at all-in.
 */
export function sizingStops(bounds, state = {}) {
  if (!bounds || !(bounds.maxSize > bounds.minSize)) return bounds ? [bounds.minSize] : [];
  const { minSize, maxSize } = bounds;
  const committed = state.heroCommitted ?? 0;
  const pot = Math.max(0.1, state.pot ?? 1);
  const raw = [minSize, maxSize];
  if (bounds.isRaise) {
    let to = committed + minSize;
    for (let guard = 0; guard < 400 && to < committed + maxSize; guard += 1) {
      const step = raiseStep(to);
      to = round2(Math.floor(to / step + 1e-9) * step + step);
      raw.push(to - committed);
    }
  } else {
    for (const pct of BET_POT_PCTS) raw.push(niceBet((pot * pct) / 100));
    // Past 5x pot (deep stacks on early streets), whole-pot steps up to all-in.
    for (let x = pot * 6; x < maxSize; x += pot * 2) raw.push(niceBet(x));
  }
  const inside = raw.map(round2).filter((s) => s >= minSize - 1e-9 && s <= maxSize + 1e-9).sort((a, b) => a - b);
  const stops = [];
  // Drop stops crowded too close together (keeps min and all-in).
  for (const s of inside) {
    const last = stops.at(-1);
    if (last === undefined || s - last >= Math.max(0.05, last * 0.02)) stops.push(s);
    else if (s === maxSize) stops[stops.length - 1] = s;
  }
  if (stops[0] !== minSize) stops.unshift(minSize);
  if (stops.at(-1) !== maxSize) stops.push(maxSize);
  const anchors = [minSize, maxSize, ...potSizingMarks(bounds, state).map(({ size }) => size)];
  const otherStops = stops.filter((size) => anchors.every((anchor) => Math.abs(anchor - size) >= Math.max(0.05, anchor * 0.02)));
  return [...new Set([...anchors, ...otherStops])].sort((a, b) => a - b);
}

/** Index of the stop nearest a size. */
export function nearestStop(stops, size) {
  let best = 0;
  for (let i = 1; i < stops.length; i += 1) if (Math.abs(stops[i] - size) < Math.abs(stops[best] - size)) best = i;
  return best;
}

export const SIZING_TRACK_MAX = 1000;
const POT_TRACK_FRACTION = 0.45;
const HALF_POT_GAP = 0.15;

export function sizingTrack(stops, marks) {
  const last = stops.length - 1;
  if (last <= 0) return stops.map(() => 0);
  const pot = stops.indexOf(marks.find(({ multiple }) => multiple === 1)?.size);
  const half = stops.indexOf(marks.find(({ multiple }) => multiple === 0.5)?.size);
  const anchors = [{ index: 0, fraction: 0 }];
  if (pot > 0) {
    const fraction = pot === last ? 1 : POT_TRACK_FRACTION;
    if (half > 0 && half < pot) {
      anchors.push({ index: half, fraction: Math.max(half / pot * fraction, fraction - HALF_POT_GAP) });
    }
    if (pot < last) anchors.push({ index: pot, fraction });
  }
  anchors.push({ index: last, fraction: 1 });
  let segment = 0;
  return stops.map((_, i) => {
    if (i > anchors[segment + 1].index) segment += 1;
    const [left, right] = [anchors[segment], anchors[segment + 1]];
    const progress = (i - left.index) / (right.index - left.index);
    const fraction = left.fraction + (right.fraction - left.fraction) * progress;
    return Math.round(fraction * SIZING_TRACK_MAX);
  });
}

/** Where a size sits on the slider, 0–100 (interpolates between stops, so zones and the ruler line up). */
export function stopPercent(stops, size, track) {
  if (stops.length < 2) return 0;
  if (size <= stops[0]) return 0;
  if (size >= stops.at(-1)) return 100;
  let i = 0;
  while (i < stops.length - 2 && stops[i + 1] < size) i += 1;
  const frac = (size - stops[i]) / Math.max(1e-9, stops[i + 1] - stops[i]);
  if (track) return (track[i] + frac * (track[i + 1] - track[i])) / SIZING_TRACK_MAX * 100;
  return ((i + frac) / (stops.length - 1)) * 100;
}

function tickAmounts(minimum, maximum, divisions) {
  const rough = Math.max(0.01, (maximum - minimum) / divisions);
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const multiple = [1, 2, 2.5, 5, 10].find((option) => option * magnitude >= rough) ?? 10;
  const step = round2(multiple * magnitude);
  const first = Math.ceil(minimum / step);
  const last = Math.floor(maximum / step);
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => round2((first + i) * step));
}

/** Round BB ticks on the same scale as the thumb. Small wagers get finer intervals. */
export function sizingTicks({ stops, track, marks, committed }) {
  const minimum = committed + stops[0];
  const maximum = committed + stops.at(-1);
  const boundaries = marks.filter(({ multiple, size }) => multiple <= 1 && size > stops[0] && size < stops.at(-1))
    .map(({ size }) => round2(committed + size));
  boundaries.unshift(minimum);
  boundaries.push(maximum);
  const amounts = boundaries.slice(1).flatMap((end, i) => tickAmounts(boundaries[i], end, i === boundaries.length - 2 ? 12 : 5));
  const landmarks = [0, 100, ...marks.map(({ size }) => stopPercent(stops, size, track))];
  const ticks = [];
  let lastLabel = 0;
  for (const amount of amounts) {
    const position = stopPercent(stops, round2(amount - committed), track);
    if (landmarks.some((mark) => Math.abs(mark - position) < 2.5) || position - (ticks.at(-1)?.position ?? 0) < 3) continue;
    const labeled = position >= 9 && position <= 91 && position - lastLabel >= (lastLabel ? 18 : 9);
    if (labeled) lastLabel = position;
    ticks.push({ amount, position, labeled });
  }
  return ticks;
}

/** Smooth continuous inverse of stopPercent: maps slider position (0..SIZING_TRACK_MAX) to a clean legal size. */
export function trackSize(stops, track, pos, bounds = {}) {
  if (!stops?.length) return bounds.minSize ?? 0;
  if (stops.length < 2 || pos <= 0) return stops[0];
  if (pos >= SIZING_TRACK_MAX) return stops.at(-1);
  let i = 0;
  while (i < track.length - 2 && track[i + 1] < pos) i += 1;
  const span = Math.max(1e-9, track[i + 1] - track[i]);
  const frac = Math.max(0, Math.min(1, (pos - track[i]) / span));
  const raw = stops[i] + frac * (stops[i + 1] - stops[i]);
  const committed = bounds.committed ?? 0;
  const roundedTotal = niceBet(committed + raw);
  return Math.max(stops[0], Math.min(stops.at(-1), round2(roundedTotal - committed)));
}
