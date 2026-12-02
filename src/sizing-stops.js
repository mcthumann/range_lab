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

export function sizingTrack(stops, marks) {
  const last = stops.length - 1;
  const pot = stops.indexOf(marks.find(({ multiple }) => multiple === 1)?.size);
  return stops.map((_, i) => {
    if (last <= 0) return 0;
    if (pot <= 0 || pot === last) return Math.round(i / last * SIZING_TRACK_MAX);
    const fraction = i <= pot ? (i / pot) * POT_TRACK_FRACTION
      : POT_TRACK_FRACTION + (i - pot) / (last - pot) * (1 - POT_TRACK_FRACTION);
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
