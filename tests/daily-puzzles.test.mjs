import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { legalActions } from '../src/game.js';
import { createFlopPackProvider } from '../src/flop-packs.js';
import { createGtopenPreflopProvider } from '../src/gtopen-preflop.js';
import { wasmRunner, createRealSolver } from '../src/real-solver.js';
import { actionTone, evaluateCustomSizing, sizeGrade, sizingGuide } from '../src/strategy.js';
import {
  DAILY_COUNT,
  DAILY_EPOCH,
  DAILY_PUZZLE_BANK,
  DAILY_SLOTS,
  MAX_DAILY_POINTS,
  MAX_PUZZLE_POINTS,
  buildDailySpot,
  dailyNumberForDate,
  dailySetForDate,
  formatDailyShareText,
  scoreDailyDecision,
  shiftUtcDate,
  summarizeDailyRun,
} from '../src/daily-puzzles.js';
import {
  renderDailyHeader,
  renderDailyReviewBanner,
  renderDailyScorecard,
} from '../src/daily-ui.js';

test('every puzzle in DAILY_PUZZLE_BANK builds a valid spot with unique cards and legal actions', () => {
  assert.ok(DAILY_PUZZLE_BANK.length >= 35, 'expected at least 35 curated daily puzzles');
  const ids = new Set();
  for (const puzzle of DAILY_PUZZLE_BANK) {
    assert.ok(!ids.has(puzzle.id), `duplicate puzzle id ${puzzle.id}`);
    ids.add(puzzle.id);
    const spot = buildDailySpot(puzzle);
    const cards = [...spot.heroCards, ...spot.board];
    assert.equal(new Set(cards).size, cards.length, `duplicate card in ${puzzle.id}: ${cards.join(' ')}`);
    const actions = legalActions(spot);
    assert.ok(actions.length >= 2, `${puzzle.id} should have at least 2 legal actions`);
    // Brief must stay spoiler-free (never name hero hand strength).
    assert.doesNotMatch(puzzle.brief, /\b(top pair|two pair|set|trips|flush|straight|full house|nut|bluff catch|air)\b/i,
      `brief for ${puzzle.id} leaked hand strength`);
  }
});

test('all flop daily puzzles match the shipped precomputed DCFR flop solver pack', async () => {
  const pack = JSON.parse(await readFile(new URL('../data/solver-packs/flop-srp-6max-100bb.json', import.meta.url), 'utf8'));
  const provider = createFlopPackProvider(pack);
  const flopPuzzles = DAILY_PUZZLE_BANK.filter((p) => p.slot === 'flop');
  assert.ok(flopPuzzles.length >= 5);
  for (const puzzle of flopPuzzles) {
    const spot = buildDailySpot(puzzle);
    const record = provider(spot);
    assert.ok(record, `flop puzzle ${puzzle.id} did not match flop-srp-6max-100bb.json`);
    assert.equal(record.solverOrigin, 'verified');
  }
});

test('all preflop daily puzzles match the shipped GTOpen 6-max 100 BB solver pack', async () => {
  const pack = JSON.parse(await readFile(new URL('../data/solver-packs/gtopen-preflop-6max-100bb.json', import.meta.url), 'utf8'));
  const provider = createGtopenPreflopProvider([pack]);
  const preflopPuzzles = DAILY_PUZZLE_BANK.filter((p) => p.slot === 'preflop');
  assert.ok(preflopPuzzles.length >= 5);
  for (const puzzle of preflopPuzzles) {
    const spot = buildDailySpot(puzzle);
    const record = provider(spot);
    assert.ok(record, `preflop puzzle ${puzzle.id} did not match gtopen-preflop-6max-100bb.json`);
  }
});

test('dailySetForDate is deterministic, covers all 5 slots, and avoids duplicate boards within a day', () => {
  const first = dailySetForDate('2026-12-03');
  const second = dailySetForDate('2026-12-03');
  assert.deepEqual(first.puzzles.map((p) => p.id), second.puzzles.map((p) => p.id));
  assert.equal(dailyNumberForDate(DAILY_EPOCH), 1);
  assert.equal(first.number, 3);

  for (let d = 0; d < 30; d += 1) {
    const date = shiftUtcDate(DAILY_EPOCH, d);
    const set = dailySetForDate(date);
    assert.equal(set.puzzles.length, DAILY_COUNT);
    assert.deepEqual(set.puzzles.map((p) => p.slot), DAILY_SLOTS.map((s) => s.id));
    const boards = set.puzzles.map((p) => (p.patch.board ?? []).join('')).filter(Boolean);
    assert.equal(new Set(boards).size, boards.length, `duplicate board on ${date}`);
  }
});

test('scoreDailyDecision rewards exact action + bet sizing and penalizes wrong bet sizes', () => {
  const spot = buildDailySpot(DAILY_PUZZLE_BANK.find((p) => p.id === 'daily-rs-thin-aq'));

  const bullseye = scoreDailyDecision({
    spot, tone: 'good', actionLoss: 0,
    sizeGraded: true, sizeTone: 'good', sizeWord: 'Best size', sizeLoss: 0,
    chosenSize: 7.26, bestSize: 7.26,
  });
  assert.equal(bullseye.points, MAX_PUZZLE_POINTS);
  assert.equal(bullseye.grade, 'perfect');
  assert.equal(bullseye.emoji, '🟩');

  const fineSize = scoreDailyDecision({
    spot, tone: 'good', actionLoss: 0,
    sizeGraded: true, sizeTone: 'mixed', sizeWord: 'Fine size', sizeLoss: 0.18,
    chosenSize: 11, bestSize: 7.26,
  });
  assert.ok(fineSize.points < bullseye.points && fineSize.points >= 155, `fine size points ${fineSize.points}`);
  assert.equal(fineSize.grade, 'close');

  const wrongSize = scoreDailyDecision({
    spot, tone: 'good', actionLoss: 0,
    sizeGraded: true, sizeTone: 'miss', sizeWord: 'Too big', sizeLoss: 1.5,
    chosenSize: 33, bestSize: 7.26,
  });
  assert.ok(wrongSize.points < fineSize.points && wrongSize.points <= 145, `wrong size points ${wrongSize.points}`);
  assert.equal(wrongSize.grade, 'size-miss');
  assert.equal(wrongSize.emoji, '🟧');

  const wrongAction = scoreDailyDecision({
    spot, tone: 'miss', actionLoss: 4.5,
    sizeGraded: false,
  });
  assert.ok(wrongAction.points <= 100, `wrong action points ${wrongAction.points}`);
  assert.equal(wrongAction.grade, 'miss');
  assert.equal(wrongAction.emoji, '🟥');
});

test('WASM-verified river bet-sizing puzzle awards Bullseye for optimal size and penalizes over-sizing', async () => {
  const wasm = await readFile(new URL('../solver/rangelab_solver.wasm', import.meta.url));
  const { instance } = await WebAssembly.instantiate(wasm, {});
  const run = wasmRunner(instance);
  const solver = createRealSolver({ runAsync: async (req) => run(req) });

  const puzzle = DAILY_PUZZLE_BANK.find((p) => p.id === 'daily-rs-thin-aq');
  const spot = buildDailySpot(puzzle);
  await solver.solve(spot);
  const guide = sizingGuide(spot, solver.provider);
  assert.ok(guide?.exact, 'river sizing puzzle must have an exact WASM sizing guide');

  const optimalEval = evaluateCustomSizing(spot, guide.bestSize, solver.provider);
  const optAct = actionTone(optimalEval.actionLevel.actions.at(-1), optimalEval.actionLevel.actions);
  const optSize = sizeGrade(optimalEval.sizingMeta, guide);
  const optScore = scoreDailyDecision({
    spot,
    tone: optAct.tone,
    actionLoss: optAct.loss,
    sizeGraded: true,
    sizeTone: optSize.tone,
    sizeWord: optSize.word,
    sizeLoss: optSize.loss,
    chosenSize: guide.bestSize,
    bestSize: guide.bestSize,
  });
  assert.equal(optScore.points, MAX_PUZZLE_POINTS);
  assert.equal(optScore.grade, 'perfect');

  const hugeSize = Math.min(spot.effectiveStack, spot.pot * 2.5);
  const overEval = evaluateCustomSizing(spot, hugeSize, solver.provider);
  const overAct = actionTone(overEval.actionLevel.actions.at(-1), overEval.actionLevel.actions);
  const overSize = sizeGrade(overEval.sizingMeta, guide);
  const overScore = scoreDailyDecision({
    spot,
    tone: overAct.tone,
    actionLoss: overAct.loss,
    sizeGraded: true,
    sizeTone: overSize.tone,
    sizeWord: overSize.word,
    sizeLoss: overSize.loss,
    chosenSize: hugeSize,
    bestSize: guide.bestSize,
  });
  assert.ok(overScore.points < optScore.points - 30, `expected strong penalty for over-sizing: ${overScore.points} vs ${optScore.points}`);
});

test('summaries, spoiler-free share text, and UI renderers work cleanly', () => {
  const set = dailySetForDate('2026-12-03');
  const entries = set.puzzles.map((p, i) => ({
    puzzleId: p.id,
    actionId: i === 0 ? 'raise' : 'call',
    actionLabel: i === 0 ? 'Raise' : 'Call',
    bestActionId: i === 0 ? 'raise' : 'call',
    bestActionLabel: i === 0 ? 'Raise' : 'Call',
    sizeGraded: i === 0,
    chosenSize: i === 0 ? 8 : null,
    bestSize: i === 0 ? 8 : null,
    score: scoreDailyDecision({ spot: p.spot, tone: 'good', actionLoss: 0, sizeGraded: i === 0, sizeTone: 'good', sizeWord: 'Best size', sizeLoss: 0 }),
  }));
  const summary = summarizeDailyRun(entries);
  assert.equal(summary.totalPoints, MAX_DAILY_POINTS);
  assert.equal(summary.sizingBest, 1);

  const share = formatDailyShareText({ number: set.number, summary, rank: 2, players: 9 });
  assert.match(share, /RangeLab Daily #3/);
  assert.match(share, /1000\/1000 · #2 of 9/);
  assert.doesNotMatch(share, /Qd7s2c|AsQh|Ah5h/);

  const headerHtml = renderDailyHeader({ dailySet: set, today: '2026-12-03', run: { entries }, activeIndex: 0, view: 'play' });
  const reviewHtml = renderDailyReviewBanner({ puzzle: set.puzzles[0], index: 0, entry: entries[0] });
  const run = { entries, elapsedMs: 95000, completed: true };
  const cardHtml = renderDailyScorecard({
    dailySet: set, today: '2026-12-03', run, summary,
    account: { user: null, provider: 'supabase', email: true }, leaderboard: { status: 'unavailable' },
  });
  const me = { id: 'me' };
  const boardHtml = renderDailyScorecard({
    dailySet: set, today: '2026-12-03', run, summary,
    account: { user: me, provider: 'supabase', email: true },
    leaderboard: { status: 'ready', total: 30, mine: { id: 'me', name: 'Hero', score: 1000, rank: 27, me: true }, rows: [
      { id: 'a', name: 'RiverShark', score: 990, rank: 1 },
      { id: 'b', name: 'Nit', score: 870, rank: 2 },
    ] },
  });
  // The leaderboard leads the results page, and a player outside the top rows still sees their own place.
  assert.ok(boardHtml.indexOf('daily-lb-list') < boardHtml.indexOf('daily-rows'));
  assert.match(boardHtml, /#27<\/strong> of 30/);
  assert.match(boardHtml, /is-me is-detached/);
  assert.match(cardHtml, /data-command="account-open"/);
  assert.match(headerHtml, /data-command="open-boards"/);
  for (const html of [headerHtml, reviewHtml, cardHtml, boardHtml]) {
    assert.ok(html.length > 50);
    assert.doesNotMatch(html, /\bNaN\b|\bundefined\b/);
  }
});

test('every Daily puzzle has a history that ends at the hero with the right pot and last action', async () => {
  const { dailyActionLog } = await import('../src/daily-puzzles.js');
  for (const puzzle of DAILY_PUZZLE_BANK) {
    const spot = buildDailySpot(puzzle);
    const log = dailyActionLog(spot);
    const deals = log.filter((e) => e.type === 'deal');
    assert.equal(deals.length, { preflop: 0, flop: 1, turn: 2, river: 3 }[spot.street], puzzle.id);
    if (spot.street === 'preflop') continue;
    assert.deepEqual(deals.at(-1).cards, spot.board, puzzle.id);
    const last = log.at(-1);
    assert.equal(last.position, spot.opponentPosition, puzzle.id);
    assert.equal(last.type, spot.toCall > 0 ? 'bet' : 'check', puzzle.id);
    assert.ok(Math.abs(last.pot - spot.pot) < 0.011, `${puzzle.id}: history pot ${last.pot} vs spot ${spot.pot}`);
  }
});
