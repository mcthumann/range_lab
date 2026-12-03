/**
 * @module daily-ui
 * Pure HTML renderers for the Daily Puzzle Competition tab (`?room=daily`).
 * Matches RangeLab's dark-studio aesthetic and reuses the shared felt poker table & analysis modal.
 */
import { icon, safe } from './ui.js';
import {
  DAILY_COUNT,
  DAILY_EPOCH,
  MAX_DAILY_POINTS,
  MAX_PUZZLE_POINTS,
  formatDurationMs,
  shiftUtcDate,
} from './daily-puzzles.js';

const SUITS = { s: '♠', h: '♥', d: '♦', c: '♣' };
const round2 = (n) => Math.round(n * 100) / 100;

function formatCardInline(card) {
  if (!card || card.length < 2) return '';
  const rank = card[0] === 'T' ? '10' : card[0];
  const suit = card[1];
  const cls = suit === 'h' ? 'is-h' : suit === 'd' ? 'is-d' : suit === 'c' ? 'is-c' : 'is-s';
  return `<span class="daily-card-chip ${cls}">${safe(rank)}${SUITS[suit] || ''}</span>`;
}

function formatDatePretty(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

function formatSignedEvLoss(loss) {
  const n = Math.max(0, round2(Number(loss) || 0));
  return n <= 0.005 ? '−0.00 BB' : `−${n.toFixed(2)} BB`;
}

function formatActionChoice(choice, spot) {
  if (!choice) return '—';
  const committed = spot?.heroCommitted ?? 0;
  if (choice.sizeGraded && choice.chosenSize != null) {
    const total = round2(committed + choice.chosenSize);
    const pct = spot?.pot > 0 && !(spot.street === 'preflop')
      ? ` (${Math.round(((choice.chosenSize - (spot.toCall ?? 0)) / (spot.pot + (spot.toCall ?? 0))) * 100)}%)`
      : '';
    const verb = spot?.street === 'preflop' || (spot?.toCall ?? 0) > 0 ? 'Raise' : 'Bet';
    return `${verb} ${total} BB${pct}`;
  }
  return choice.actionLabel || choice.actionId || '—';
}

function formatBestChoice(choice, spot) {
  if (!choice) return '—';
  const committed = spot?.heroCommitted ?? 0;
  const bestId = choice.bestActionId;
  if (['raise', 'bet-small', 'bet-large'].includes(bestId) && choice.bestSize != null) {
    const total = round2(committed + choice.bestSize);
    const pct = spot?.pot > 0 && !(spot.street === 'preflop')
      ? ` (${Math.round(((choice.bestSize - (spot.toCall ?? 0)) / (spot.pot + (spot.toCall ?? 0))) * 100)}%)`
      : '';
    const verb = spot?.street === 'preflop' || (spot?.toCall ?? 0) > 0 ? 'Raise' : 'Bet';
    return `${verb} ${total} BB${pct}`;
  }
  return choice.bestActionLabel || bestId || '—';
}

/** Top header for the Daily Challenge tab (both while playing and on the scorecard). */
export function renderDailyHeader({
  dailySet,
  today,
  run,
  activeIndex,
  view,
  streaks,
  soundToggleHtml = '',
}) {
  const isToday = dailySet.date === today;
  const canPrev = dailySet.date > DAILY_EPOCH;
  const canNext = dailySet.date < today;
  const entries = run?.entries ?? [];
  const totalPts = entries.reduce((sum, e) => sum + (e?.score?.points ?? 0), 0);
  const doneCount = entries.filter(Boolean).length;
  const isComplete = doneCount >= DAILY_COUNT;

  const pips = dailySet.puzzles.map((puzzle, idx) => {
    const entry = entries[idx];
    const isCurrent = view === 'play' && idx === activeIndex;
    const toneClass = entry
      ? entry.score.grade === 'perfect' ? 'is-perfect'
        : entry.score.grade === 'size-miss' ? 'is-size-miss'
          : entry.score.grade === 'close' ? 'is-close' : 'is-miss'
      : isCurrent ? 'is-current' : 'is-pending';
    const clickable = Boolean(entry) || idx === activeIndex;
    return `<button type="button" class="daily-pip ${toneClass}" ${clickable ? `data-daily-jump="${idx}"` : 'disabled'} title="Puzzle ${idx + 1}: ${safe(puzzle.slotLabel)}${entry ? ` · ${entry.score.points}/${MAX_PUZZLE_POINTS}` : ''}" aria-label="Puzzle ${idx + 1}: ${safe(puzzle.slotLabel)}${entry ? `, scored ${entry.score.points}` : isCurrent ? ', current' : ', upcoming'}">
      <span class="daily-pip-num">${idx + 1}</span>
    </button>`;
  }).join('');

  return `<header class="room-header daily-header">
    <div class="daily-header-left">
      <div class="daily-title-row">
        <h1>Daily #${dailySet.number}</h1>
        <span class="daily-date-badge ${isToday ? 'is-today' : 'is-archive'}">${isToday ? 'Ranked' : 'Archive'} · ${safe(formatDatePretty(dailySet.date))}</span>
      </div>
      <div class="daily-pips" role="group" aria-label="Daily puzzle progress (${doneCount} of ${DAILY_COUNT} complete)">
        ${pips}
        <span class="daily-live-score" title="Points earned so far out of ${MAX_DAILY_POINTS}"><strong>${totalPts}</strong><small>/${MAX_DAILY_POINTS}</small></span>
      </div>
    </div>
    <div class="heading-actions daily-header-actions">
      ${streaks.current > 0 ? `<span class="daily-streak-pill" title="Current daily streak (Best: ${streaks.best}d)">🔥 ${streaks.current}d</span>` : ''}
      <div class="daily-date-nav" role="group" aria-label="Browse daily dates">
        <button type="button" class="button button-muted daily-nav-btn" data-daily-date="${safe(shiftUtcDate(dailySet.date, -1))}" ${canPrev ? '' : 'disabled'} title="Previous day" aria-label="Previous day">‹</button>
        ${!isToday ? `<button type="button" class="button button-muted daily-today-btn" data-daily-date="${safe(today)}">Today</button>` : ''}
        <button type="button" class="button button-muted daily-nav-btn" data-daily-date="${safe(shiftUtcDate(dailySet.date, 1))}" ${canNext ? '' : 'disabled'} title="Next day" aria-label="Next day">›</button>
      </div>
      ${isComplete && view !== 'summary' ? `<button type="button" class="button button-primary" data-command="daily-show-summary">Scorecard</button>` : ''}
      ${soundToggleHtml}
    </div>
  </header>`;
}

/** Compact situation strip rendered just above the poker table during a Daily puzzle. */
export function renderDailyPromptStrip({ puzzle, index, solveReady }) {
  const diffClass = puzzle.difficulty === 'Boss' ? 'is-boss' : puzzle.difficulty === 'Hard' ? 'is-hard' : 'is-std';
  return `<div class="daily-prompt-strip" role="region" aria-label="Puzzle ${index + 1} brief">
    <div class="daily-prompt-tags">
      <span class="daily-tag-step">Puzzle ${index + 1}/${DAILY_COUNT}</span>
      <span class="daily-tag-concept">${safe(puzzle.concept)}</span>
      <span class="daily-tag-diff ${diffClass}">${safe(puzzle.difficulty)}</span>
      ${puzzle.sizingFocus ? '<span class="daily-tag-sizing" title="Exact bet or raise sizing is graded here">Bet Sizing</span>' : ''}
      ${!solveReady ? '<span class="daily-tag-solving" role="status">Solver warming…</span>' : ''}
    </div>
    <p class="daily-prompt-brief">${safe(puzzle.brief)}</p>
  </div>`;
}

/** Score banner shown inside the Hand Analysis modal right after locking in a Daily puzzle decision. */
export function renderDailyReviewBanner({ puzzle, index, entry }) {
  if (!entry) return '';
  const { score } = entry;
  const spot = puzzle.spot;
  const toneClass = score.grade === 'perfect' ? 'is-perfect'
    : score.grade === 'size-miss' ? 'is-size-miss'
      : score.grade === 'close' ? 'is-close' : 'is-miss';
  const chosenText = formatActionChoice(entry, spot);
  const bestText = formatBestChoice(entry, spot);
  const sizingPill = score.sizeGraded
    ? `<span class="daily-rev-chip is-size-${safe(score.sizeTone || 'mixed')}">Sizing: ${safe(score.sizeWord || 'Graded')}${score.sizeLoss >= 0.05 ? ` (−${score.sizeLoss.toFixed(2)} BB)` : ''}</span>`
    : '';
  return `<section class="daily-review-banner ${toneClass}" aria-label="Puzzle ${index + 1} score">
    <div class="daily-rev-score">
      <span class="daily-rev-emoji" aria-hidden="true">${score.emoji}</span>
      <div>
        <div class="daily-rev-pts"><strong>+${score.points}</strong><span>/${MAX_PUZZLE_POINTS} pts</span></div>
        <div class="daily-rev-label">${safe(score.label)}</div>
      </div>
    </div>
    <div class="daily-rev-meta">
      <span class="daily-rev-chip">You: <b>${safe(chosenText)}</b></span>
      <span class="daily-rev-chip is-best">Solver best: <b>${safe(bestText)}</b></span>
      ${sizingPill}
      <span class="daily-rev-chip">Total EV cost: <b>${formatSignedEvLoss(score.totalLoss)}</b></span>
    </div>
  </section>`;
}

/** Full-page Daily Scorecard, Share Card, Leaderboard, and Archive browser. */
export function renderDailyScorecard({
  dailySet,
  today,
  run,
  summary,
  streaks,
  shareCopied = false,
  leaderboard = null,
  account = null,
  handleDraft = '',
  handleSaving = false,
  handleNotice = '',
  recentRuns = [],
}) {
  const isToday = dailySet.date === today;
  const pctRing = Math.round((summary.totalPoints / MAX_DAILY_POINTS) * 100);
  const evText = formatSignedEvLoss(summary.totalEvLoss);
  const sizingSummary = summary.sizingCount > 0
    ? `${summary.sizingBest}/${summary.sizingCount} best`
    : 'No bets made';
  const duration = run?.elapsedMs ? formatDurationMs(run.elapsedMs) : '—';

  const rows = dailySet.puzzles.map((puzzle, idx) => {
    const entry = run?.entries?.[idx];
    const spot = puzzle.spot;
    const score = entry?.score;
    const toneClass = !score ? 'is-pending'
      : score.grade === 'perfect' ? 'is-perfect'
        : score.grade === 'size-miss' ? 'is-size-miss'
          : score.grade === 'close' ? 'is-close' : 'is-miss';
    const heroCards = (spot.heroCards ?? []).map(formatCardInline).join('');
    const boardCards = (spot.board ?? []).map(formatCardInline).join('');
    return `<tr class="daily-row ${toneClass}">
      <td class="daily-col-idx">
        <span class="daily-row-emoji" aria-hidden="true">${score?.emoji || '⬜'}</span>
        <div>
          <strong>#${idx + 1} ${safe(puzzle.slotLabel)}</strong>
          <small>${safe(puzzle.concept)}</small>
        </div>
      </td>
      <td class="daily-col-cards">
        <div class="daily-cards-line">${heroCards}${boardCards ? `<span class="daily-cards-sep">on</span>${boardCards}` : ''}</div>
      </td>
      <td class="daily-col-play">
        <div class="daily-play-mine"><span>You:</span> <b>${safe(formatActionChoice(entry, spot))}</b></div>
        <div class="daily-play-best"><span>Best:</span> ${safe(formatBestChoice(entry, spot))}</div>
        ${score?.sizeGraded ? `<div class="daily-play-size is-${safe(score.sizeTone || 'mixed')}">${safe(score.sizeWord || '')}</div>` : ''}
      </td>
      <td class="daily-col-ev">${score ? formatSignedEvLoss(score.totalLoss) : '—'}</td>
      <td class="daily-col-pts"><strong>${score ? score.points : 0}</strong><small>/${MAX_PUZZLE_POINTS}</small></td>
      <td class="daily-col-act">
        <button type="button" class="btn btn-ghost daily-review-btn" data-daily-review="${idx}">Study</button>
      </td>
    </tr>`;
  }).join('');

  // Leaderboard / community panel
  let boardHtml = '';
  const signedIn = Boolean(account?.user);
  const canSignIn = Boolean(account?.provider && account.provider !== 'guest' && (account.email || account.google));
  if (leaderboard?.status === 'loading') {
    boardHtml = '<p class="daily-board-note" role="status">Loading today’s leaderboard…</p>';
  } else if (leaderboard?.status === 'ready' && Array.isArray(leaderboard.rows)) {
    const meId = account?.user?.id;
    const myRank = leaderboard.myRank;
    const fieldSize = leaderboard.totalPlayers ?? leaderboard.rows.length;
    const percentile = myRank && fieldSize > 1 ? Math.round(((fieldSize - myRank) / (fieldSize - 1)) * 100) : null;
    boardHtml = `
      ${myRank ? `<p class="daily-board-rank">You ranked <strong>#${myRank}</strong> of ${fieldSize}${percentile != null ? ` · Top ${Math.max(1, 100 - percentile)}%` : ''}</p>` : ''}
      ${leaderboard.rows.length ? `<ol class="daily-lb-list">${leaderboard.rows.map((row, idx) => `
        <li class="daily-lb-row ${row.account_id === meId ? 'is-me' : ''}">
          <span class="daily-lb-rank">#${idx + 1}</span>
          <span class="daily-lb-name">${safe(row.handle || 'Player')}</span>
          <span class="daily-lb-ev">${formatSignedEvLoss(row.total_ev_loss)}</span>
          <span class="daily-lb-score"><strong>${row.total_points}</strong><small>/${MAX_DAILY_POINTS}</small></span>
        </li>`).join('')}</ol>` : '<p class="daily-board-note">Be the first on today’s board.</p>'}
    `;
  } else {
    // Graceful local personal history & personal bests when offline / guest / before SQL migration
    const rankedRuns = recentRuns.filter((r) => r.completed);
    const bestScore = rankedRuns.length ? Math.max(...rankedRuns.map((r) => r.summary.totalPoints)) : summary.totalPoints;
    const avgScore = rankedRuns.length
      ? Math.round(rankedRuns.reduce((sum, r) => sum + r.summary.totalPoints, 0) / rankedRuns.length)
      : summary.totalPoints;
    boardHtml = `
      <div class="daily-local-stats">
        <div><span>Personal Best</span><strong>${bestScore}</strong></div>
        <div><span>Average</span><strong>${avgScore}</strong></div>
        <div><span>Days Played</span><strong>${streaks.totalCompleted}</strong></div>
        <div><span>Best Streak</span><strong>${streaks.best}d</strong></div>
      </div>
      ${rankedRuns.length ? `<ul class="daily-history-list">${rankedRuns.slice(0, 7).map((item) => `
        <li class="daily-history-item ${item.date === dailySet.date ? 'is-active' : ''}">
          <button type="button" class="daily-history-btn" data-daily-date="${safe(item.date)}">
            <span class="daily-history-date">Daily #${item.number} · ${safe(formatDatePretty(item.date))}</span>
            <span class="daily-history-emojis">${item.summary.emojis}</span>
            <strong class="daily-history-pts">${item.summary.totalPoints}</strong>
          </button>
        </li>`).join('')}</ul>` : ''}
      ${!signedIn && canSignIn ? `<p class="daily-board-note">Sign in on <button type="button" class="daily-inline-link" data-mode="profile">Player Profile</button> to join the global Daily leaderboard.</p>` : ''}
    `;
  }

  const handleForm = signedIn && leaderboard?.status === 'ready'
    ? `<form class="daily-handle-form" data-daily-handle-form>
        <label><span>Leaderboard handle</span><input type="text" name="handle" maxlength="20" minlength="2" pattern="[A-Za-z0-9_ -]{2,20}" value="${safe(handleDraft)}" placeholder="e.g. RiverShark" required></label>
        <button type="submit" class="btn btn-ghost" ${handleSaving ? 'disabled' : ''}>${handleSaving ? 'Saving…' : 'Save handle'}</button>
        ${handleNotice ? `<span class="daily-handle-note" role="status">${safe(handleNotice)}</span>` : ''}
      </form>`
    : '';

  return `<div class="daily-summary-page">
    <section class="daily-hero-card">
      <div class="daily-hero-ring" style="--pct:${pctRing}" aria-label="${summary.totalPoints} out of ${MAX_DAILY_POINTS} points">
        <div class="daily-hero-ring-inner">
          <strong>${summary.totalPoints}</strong>
          <span>/ ${MAX_DAILY_POINTS}</span>
        </div>
      </div>
      <div class="daily-hero-info">
        <div class="daily-tier-pill tone-${safe(summary.tier.tone)}">${safe(summary.tier.label)}</div>
        <h2>Daily #${dailySet.number} Complete</h2>
        <div class="daily-hero-emojis" aria-label="Puzzle results">${summary.emojis}</div>
        <div class="daily-hero-kpis">
          <div><small>Total EV Lost</small><strong>${evText}</strong></div>
          <div><small>Bet Sizing</small><strong>${safe(sizingSummary)}</strong></div>
          <div><small>Time</small><strong>${safe(duration)}</strong></div>
          <div><small>Streak</small><strong>${streaks.current > 0 ? `🔥 ${streaks.current}d` : '0d'}</strong></div>
        </div>
        <div class="daily-hero-actions">
          <button type="button" class="btn btn-primary daily-share-btn" data-command="daily-copy-share">${icon('copy', 15)} ${shareCopied ? 'Copied to clipboard ✓' : 'Copy spoiler-free result'}</button>
          ${!isToday ? `<button type="button" class="btn btn-ghost" data-daily-date="${safe(today)}">Play Today’s Daily →</button>` : ''}
          ${dailySet.date > DAILY_EPOCH ? `<button type="button" class="btn btn-ghost" data-daily-date="${safe(shiftUtcDate(dailySet.date, -1))}">Try Yesterday’s Archive</button>` : ''}
        </div>
      </div>
    </section>

    <section class="panel daily-breakdown-panel" aria-labelledby="daily-breakdown-heading">
      <div class="daily-section-head">
        <h3 id="daily-breakdown-heading">Puzzle Breakdown &amp; Bet Sizing</h3>
        <span class="daily-section-sub">Click Study on any spot to inspect the solver tree, sizing ruler, and ranges.</span>
      </div>
      <div class="daily-table-scroll">
        <table class="daily-table">
          <thead>
            <tr>
              <th>Puzzle</th>
              <th>Cards &amp; Board</th>
              <th>Your Play vs. Best</th>
              <th>EV Cost</th>
              <th>Score</th>
              <th></th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </section>

    <section class="panel daily-board-panel" aria-labelledby="daily-board-heading">
      <div class="daily-section-head">
        <h3 id="daily-board-heading">${leaderboard?.status === 'ready' ? 'Daily Leaderboard' : 'Personal Daily Record'}</h3>
        <span class="daily-section-sub">${isToday ? 'One ranked attempt per UTC day · Scored by solver EV & exact bet sizing' : 'Archive practice run (unranked)'}</span>
      </div>
      ${handleForm}
      ${boardHtml}
    </section>
  </div>`;
}
