// Bet/raise slider snap stops (Claude, per Cole: "click into specific places ... not a linear scale ... a lot of options").
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSpot, getSpots } from '../src/game.js';
import { betSizeBounds, evaluateCustomSizing, sizingGuide } from '../src/strategy.js';
import { BET_POT_PCTS, SIZING_TRACK_MAX, nearestStop, potRulerMarks, potSizingMarks, sizingStops, sizingTicks, sizingTrack, stopPercent, trackSize } from '../src/sizing-stops.js';

const withStops = (spot) => { const bounds = betSizeBounds(spot); return bounds && { spot, bounds, stops: sizingStops(bounds, spot) }; };

test('every spot gets many ascending stops from the legal minimum to all-in', () => {
  for (const spot of getSpots()) {
    const s = withStops(spot);
    if (!s || s.bounds.maxSize <= s.bounds.minSize) continue;
    const { bounds, stops } = s;
    assert.equal(stops[0], bounds.minSize, spot.id);
    assert.equal(stops.at(-1), bounds.maxSize, spot.id);
    assert.ok(stops.every((x, i) => i === 0 || x > stops[i - 1]), `${spot.id} ascending`);
    assert.ok(stops.length >= 20, `${spot.id}: only ${stops.length} stops`);
  }
});

test('stops are rounded and the scale is non-linear (fine at small sizes, coarse near all-in)', () => {
  const open = withStops(createSpot('preflop-co-open'));
  const raiseTo = open.stops.map((x) => x + (open.spot.heroCommitted ?? 0));
  for (const to of raiseTo.slice(1, -1)) assert.equal(Math.round(to * 4), to * 4, `raise to ${to} is not on a quarter-BB`);
  const gaps = open.stops.slice(1).map((x, i) => x - open.stops[i]);
  assert.ok(gaps[0] <= 0.25 && gaps.at(-2) >= 5, `gaps ${gaps[0]} … ${gaps.at(-2)}`);
  assert.ok(raiseTo.includes(2.5) && raiseTo.includes(3), 'standard opens are stops');

  const flop = withStops(createSpot('flop-dry-cbet'));
  const pots = flop.stops.map((x) => Math.round((x / flop.spot.pot) * 100));
  for (const pct of [25, 33, 50, 66, 75, 100, 150]) {
    assert.ok(pots.some((p) => Math.abs(p - pct) <= 2), `flop bet stops miss ${pct}% pot`);
  }
  assert.ok(BET_POT_PCTS.length >= 25);
});

test('slider positions and the ruler agree: nearest stop and percent are consistent', () => {
  const { stops } = withStops(createSpot('turn-draw-probe'));
  assert.equal(stopPercent(stops, stops[0]), 0);
  assert.equal(stopPercent(stops, stops.at(-1)), 100);
  for (let i = 0; i < stops.length; i += 1) {
    assert.equal(nearestStop(stops, stops[i]), i);
    assert.ok(Math.abs(stopPercent(stops, stops[i]) - (i / (stops.length - 1)) * 100) < 1e-9);
  }
});

test('pot markers snap to exact legal wagers for bets and raises', () => {
  const flop = createSpot('flop-dry-cbet');
  const bet = withStops(flop);
  assert.deepEqual(potSizingMarks(bet.bounds, flop).map(({ size }) => size), [3.25, 6.5, 13]);

  const raise = { ...createSpot('turn-draw-probe'), pot: 10, toCall: 4, heroCommitted: 2, minRaiseIncrement: 4 };
  const { bounds, stops } = withStops(raise);
  const marks = potSizingMarks(bounds, raise);
  assert.deepEqual(marks.map(({ size }) => size), [11, 18, 32]);
  for (const { size } of marks) assert.equal(stops[nearestStop(stops, size)], size);
  assert.equal(raise.heroCommitted + marks.find(({ multiple }) => multiple === 1).size, 20);

  const shortStack = { ...raise, effectiveStack: 14 };
  assert.deepEqual(potSizingMarks(betSizeBounds(shortStack), shortStack).map(({ multiple }) => multiple), [0.5]);
});

test('the track positions half pot close to full pot while preserving every legal stop', () => {
  for (const id of ['preflop-co-open', 'flop-dry-cbet', 'turn-draw-probe', 'river-bluff-catch']) {
    const { spot, bounds, stops } = withStops(createSpot(id));
    const marks = potSizingMarks(bounds, spot);
    const pot = marks.find(({ multiple }) => multiple === 1).size;
    const half = marks.find(({ multiple }) => multiple === 0.5).size;
    const track = sizingTrack(stops, marks);
    assert.equal(track[0], 0);
    assert.equal(track.at(-1), SIZING_TRACK_MAX);
    assert.ok(track.every((value, i) => i === 0 || value > track[i - 1]));
    assert.equal(stopPercent(stops, pot, track), 45, id);
    assert.equal(stopPercent(stops, half, track), 30, id);
    for (const { size } of marks) {
      const position = track[stops.indexOf(size)];
      assert.equal(stops[nearestStop(track, position)], size);
      assert.equal(stopPercent(stops, size, track), position / SIZING_TRACK_MAX * 100);
    }
  }
  assert.deepEqual(sizingTrack([2, 3, 4], [{ multiple: 1, size: 4 }]), [0, 500, 1000]);
  assert.deepEqual(sizingTrack([2, 3, 4], [{ multiple: 0.5, size: 3 }, { multiple: 1, size: 4 }]), [0, 850, 1000]);
});

test('BB ruler ticks show the actual raise-to amounts on the nonlinear track', () => {
  const raise = { ...createSpot('turn-draw-probe'), pot: 10, toCall: 4, heroCommitted: 2, minRaiseIncrement: 4 };
  const { bounds, stops } = withStops(raise);
  const marks = potSizingMarks(bounds, raise);
  const track = sizingTrack(stops, marks);
  const ticks = sizingTicks({ stops, marks, track, committed: raise.heroCommitted });
  assert.ok(ticks.some(({ labeled, position }) => labeled && position < 30));
  assert.ok(ticks.some(({ labeled, position }) => labeled && position > 45));
  for (const [i, { amount, position }] of ticks.entries()) {
    assert.equal(position, stopPercent(stops, amount - raise.heroCommitted, track));
    assert.ok(position > 0 && position < 100);
    assert.ok(i === 0 || position > ticks[i - 1].position);
  }
});

test('unopened postflop pots can be bet with the slider and graded by size', () => {
  const spot = createSpot('flop-dry-cbet');
  const { bounds, stops } = withStops(spot);
  assert.equal(bounds.isRaise, false);
  const guide = sizingGuide(spot);
  assert.ok(guide && guide.bestSize >= bounds.minSize && guide.bestSize <= bounds.maxSize);
  for (const size of [stops[0], stops[Math.floor(stops.length / 2)], stops.at(-1)]) {
    const evaluated = evaluateCustomSizing(spot, size);
    assert.ok(evaluated.sizingMeta, `no size grade at ${size}`);
    assert.equal(evaluated.sizingMeta.size, size);
  }
  assert.equal(evaluateCustomSizing(spot, stops.at(-1)).sizingMeta.quality, 'suboptimal', 'a 15x-pot flop jam is not a fine size');
});

test('trackSize smoothly maps every slider position monotonically from min to all-in', () => {
  for (const id of ['preflop-co-open', 'flop-dry-cbet', 'turn-draw-probe', 'river-bluff-catch']) {
    const { spot, bounds, stops } = withStops(createSpot(id));
    const marks = potSizingMarks(bounds, spot);
    const track = sizingTrack(stops, marks);
    const rulerMarks = potRulerMarks(bounds, spot, stops, track);
    const meta = { ...bounds, committed: spot.heroCommitted ?? 0, marks, rulerMarks };
    assert.equal(trackSize(stops, track, 0, meta), bounds.minSize, `${id} min`);
    assert.equal(trackSize(stops, track, SIZING_TRACK_MAX, meta), bounds.maxSize, `${id} max`);
    let prev = bounds.minSize;
    for (let pos = 0; pos <= SIZING_TRACK_MAX; pos += 5) {
      const size = trackSize(stops, track, pos, meta);
      assert.ok(size >= prev - 1e-9 && size <= bounds.maxSize + 1e-9, `${id} monotonic at ${pos}: ${prev} -> ${size}`);
      prev = size;
    }
    assert.ok(rulerMarks.every((m) => [33, 50, 75, 100, 200].includes(m.pct)), `${id} pot-% marks only`);
    const potMark = rulerMarks.find((m) => m.pct === 100);
    if (potMark) assert.equal(potMark.showLabel, true, `${id} always labels 100% pot`);
  }
});
