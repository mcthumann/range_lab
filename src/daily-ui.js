/**
 * @module daily-ui
 * HTML renderers for the Daily puzzle tab (`?room=daily`).
 * Play view: the normal table with a compact header (progress, date arrows, sound).
 * Results view: today's player leaderboard first, then your score and each puzzle's answer.
 */
import { icon, safe } from './ui.js';
import {
  DAILY_COUNT,
  DAILY_EPOCH,
  MAX_DAILY_POINTS,
  MAX_PUZZLE_POINTS,
  shiftUtcDate,
} from './daily-puzzles.js';

const round2 = (n) => Math.round(n * 100) / 100;
const toneClass = (score) => (!score ? 'is-pending'
  : score.grade === 'perfect' ? 'is-perfect'
    : score.grade === 'size-miss' ? 'is-size-miss'
      : score.grade === 'close' ? 'is-close' : 'is-miss');

function formatDatePretty(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function sizedLabel(size, spot) {
  const total = round2((spot?.heroCommitted ?? 0) + size);
  const verb = spot?.street === 'preflop' || (spot?.toCall ?? 0) > 0 ? 'Raise' : 'Bet';
  return `${verb} ${total} BB`;
}

function formatActionChoice(choice, spot) {
  if (!choice) return '—';
  if (choice.sizeGraded && choice.chosenSize != null) return sizedLabel(choice.chosenSize, spot);
  return choice.actionLabel || choice.actionId || '—';
}

function formatBestChoice(choice, spot) {
  if (!choice) return '—';
  if (['raise', 'bet-small', 'bet-large'].includes(choice.bestActionId) && choice.bestSize != null) return sizedLabel(choice.bestSize, spot);
  return choice.bestActionLabel || choice.bestActionId || '—';
}

/** Header for the Daily tab: progress pips and score, then date arrows and sound, in the normal header slot. */
export function renderDailyHeader({ dailySet, today, run, activeIndex, view, soundToggleHtml = '' }) {
  const isToday = dailySet.date === today;
  const entries = run?.entries ?? [];
  const totalPts = entries.reduce((sum, e) => sum + (e?.score?.points ?? 0), 0);
  const isComplete = entries.filter(Boolean).length >= DAILY_COUNT;

  const pips = dailySet.puzzles.map((puzzle, idx) => {
    const entry = entries[idx];
    const isCurrent = view === 'play' && idx === activeIndex;
    const tone = entry ? toneClass(entry.score) : isCurrent ? 'is-current' : 'is-pending';
    const clickable = Boolean(entry) || idx === activeIndex;
    const label = `Puzzle ${idx + 1}${entry ? `: ${entry.score.points} pts` : isCurrent ? ', current' : ''}`;
    return `<button type="button" class="daily-pip ${tone}" ${clickable ? `data-daily-jump="${idx}"` : 'disabled'} title="${safe(label)}" aria-label="${safe(label)}">${idx + 1}</button>`;
  }).join('');

  const dateLabel = isToday ? `Daily #${dailySet.number}` : `#${dailySet.number} · ${formatDatePretty(dailySet.date)}`;
  return `<header class="room-header daily-header">
    <h1>Daily #${dailySet.number}</h1>
    <div class="heading-actions">
      <div class="daily-progress" role="group" aria-label="Puzzle progress">
        ${view === 'summary' && isToday ? '' : `<span class="daily-day ${isToday ? '' : 'is-archive'}" title="${isToday ? 'Today’s ranked puzzles' : 'Past puzzles: practice only, not ranked'}">${safe(dateLabel)}${isToday ? '' : ' <em>practice</em>'}</span>`}
        ${pips}
        <span class="daily-live-score" title="Points so far"><strong>${totalPts}</strong><small>/${MAX_DAILY_POINTS}</small></span>
      </div>
      <button type="button" class="button button-muted icon-only daily-nav-btn is-prev" data-daily-date="${safe(shiftUtcDate(dailySet.date, -1))}" ${dailySet.date > DAILY_EPOCH ? '' : 'disabled'} title="Previous day" aria-label="Previous day">${icon('chevron', 16)}</button>
      <button type="button" class="button button-muted icon-only daily-nav-btn" data-daily-date="${safe(isToday ? shiftUtcDate(dailySet.date, 1) : today)}" ${isToday ? 'disabled' : ''} title="${isToday ? 'Next day' : 'Back to today'}" aria-label="${isToday ? 'Next day' : 'Back to today'}">${icon('chevron', 16)}</button>
      ${isComplete && view !== 'summary' ? '<button type="button" class="button button-primary daily-results-btn" data-command="daily-show-summary">Results</button>' : ''}
      ${soundToggleHtml}
    </div>
  </header>`;
}

/** One-line score shown at the top of the analysis popup after a Daily answer. */
export function renderDailyReviewBanner({ puzzle, index, entry }) {
  if (!entry) return '';
  const { score } = entry;
  const spot = puzzle.spot;
  const chosen = formatActionChoice(entry, spot);
  const best = formatBestChoice(entry, spot);
  return `<span class="daily-review-banner ${toneClass(score)}" aria-label="Puzzle ${index + 1} score">
    <strong class="daily-rev-pts">+${score.points}<small>/${MAX_PUZZLE_POINTS}</small></strong>
    ${chosen !== best ? `<span class="daily-rev-best">Best: <b>${safe(best)}</b></span>` : ''}
  </span>`;
}

function leaderboardHtml({ leaderboard, account, isToday, myScore, handleDraft, handleSaving, handleNotice }) {
  const signedIn = Boolean(account?.user);
  const canSignIn = Boolean(account?.provider && account.provider !== 'guest' && (account.email || account.google));
  if (!signedIn) {
    return canSignIn
      ? '<p class="daily-board-note">Create a free RangeLab account to rank against other players. <button type="button" class="btn btn-primary" data-command="account-open" data-auth-mode="signup">Create account</button> <button type="button" class="btn btn-ghost" data-command="account-open" data-auth-mode="signin">Sign in</button></p>'
      : '<p class="daily-board-note">The player leaderboard needs an account, and sign-in isn’t available on this copy of RangeLab.</p>';
  }
  if (leaderboard?.status === 'loading') return '<p class="daily-board-note" role="status">Loading the leaderboard…</p>';
  if (leaderboard?.status !== 'ready' || !Array.isArray(leaderboard.rows)) {
    return '<p class="daily-board-note">The leaderboard couldn’t load. Try again later.</p>';
  }
  const meId = account.user.id;
  const field = leaderboard.totalPlayers ?? leaderboard.rows.length;
  const nameForm = `<form class="daily-handle-form" data-daily-handle-form>
      <input type="text" name="handle" maxlength="20" minlength="2" pattern="[A-Za-z0-9_ -]{2,20}" value="${safe(handleDraft)}" placeholder="Your name on the board" aria-label="Your name on the leaderboard" required>
      <button type="submit" class="btn btn-ghost" ${handleSaving ? 'disabled' : ''}>${handleSaving ? 'Saving…' : 'Save name'}</button>
      ${handleNotice ? `<span class="daily-handle-note" role="status">${safe(handleNotice)}</span>` : ''}
    </form>`;
  const rows = leaderboard.rows.map((row, idx) => `
      <li class="daily-lb-row ${row.account_id === meId ? 'is-me' : ''}">
        <span class="daily-lb-rank">${row.rank ?? idx + 1}</span>
        <span class="daily-lb-name">${safe(row.handle || 'Player')}${row.account_id === meId ? ' <em>you</em>' : ''}</span>
        <span class="daily-lb-score">${row.total_points}</span>
      </li>`).join('');
  const meShown = leaderboard.rows.some((row) => row.account_id === meId);
  const myRow = leaderboard.myRank && !meShown
    ? `<li class="daily-lb-row is-me is-detached"><span class="daily-lb-rank">${leaderboard.myRank}</span><span class="daily-lb-name">${safe(handleDraft || 'You')} <em>you</em></span><span class="daily-lb-score">${myScore}</span></li>`
    : '';
  return `${leaderboard.myRank ? `<p class="daily-board-rank">You’re <strong>#${leaderboard.myRank}</strong> of ${field}</p>` : isToday ? '' : '<p class="daily-board-note">Past days are practice: your run here isn’t ranked.</p>'}
    ${leaderboard.rows.length ? `<ol class="daily-lb-list">${rows}${myRow}</ol>` : '<p class="daily-board-note">No one has finished this day yet.</p>'}
    ${leaderboard.handle ? '' : nameForm}`;
}

/** Results page: the leaderboard, your score, and each puzzle's answer. */
export function renderDailyScorecard({
  dailySet,
  today,
  run,
  summary,
  shareCopied = false,
  leaderboard = null,
  account = null,
  handleDraft = '',
  handleSaving = false,
  handleNotice = '',
}) {
  const isToday = dailySet.date === today;
  const rows = dailySet.puzzles.map((puzzle, idx) => {
    const entry = run?.entries?.[idx];
    const score = entry?.score;
    const chosen = formatActionChoice(entry, puzzle.spot);
    const best = formatBestChoice(entry, puzzle.spot);
    return `<li class="daily-row ${toneClass(score)}">
      <span class="daily-row-mark" aria-hidden="true">${score?.emoji || '⬜'}</span>
      <span class="daily-row-name">${safe(puzzle.slotLabel)}</span>
      <span class="daily-row-play">${safe(chosen)}${entry && chosen !== best ? ` <small>Best: ${safe(best)}</small>` : ''}</span>
      <strong class="daily-row-pts">${score ? score.points : 0}</strong>
      <button type="button" class="btn btn-ghost daily-review-btn" data-daily-review="${idx}">Review</button>
    </li>`;
  }).join('');

  return `<div class="daily-summary-page">
    <section class="panel daily-board-panel" aria-labelledby="daily-board-heading">
      <h2 id="daily-board-heading">${isToday ? 'Today’s leaderboard' : `Leaderboard · ${safe(formatDatePretty(dailySet.date))}`}</h2>
      ${leaderboardHtml({ leaderboard, account, isToday, myScore: summary.totalPoints, handleDraft, handleSaving, handleNotice })}
    </section>

    <section class="panel daily-result-panel" aria-labelledby="daily-result-heading">
      <div class="daily-result-head">
        <h2 id="daily-result-heading">Your score <strong>${summary.totalPoints}</strong><small>/${MAX_DAILY_POINTS}</small></h2>
        <div class="daily-share-actions">
          <button type="button" class="btn btn-ghost daily-share-btn" data-command="daily-copy-share">${icon('copy', 15)} ${shareCopied ? 'Copied ✓' : 'Copy result'}</button>
          <button type="button" class="btn btn-ghost challenge-btn" data-command="share-challenge">${icon('share', 15)} Challenge a friend</button>
        </div>
      </div>
      <ol class="daily-rows">${rows}</ol>
    </section>
  </div>`;
}
