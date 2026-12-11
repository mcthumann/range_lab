/**
 * @module leaderboards-ui
 * The Leaderboards dialog (Daily, Preflop streak, Postflop streak) and the ranked list it shares
 * with the Daily results page.
 */
import { icon, safe } from './ui.js';

export const BOARD_TABS = [
  { id: 'daily', label: 'Daily', icon: 'trophy' },
  { id: 'preflop', label: 'Preflop', icon: 'cards' },
  { id: 'postflop', label: 'Postflop', icon: 'chart' },
];

function rowHtml(row, detached = false) {
  return `<li class="daily-lb-row board-row${row.me ? ' is-me' : ''}${detached ? ' is-detached' : ''}${row.rank <= 3 ? ` is-top is-top-${row.rank}` : ''}">
    <span class="daily-lb-rank">${row.rank}</span>
    <span class="daily-lb-name">${safe(row.name || 'Player')}${row.me ? ' <em>you</em>' : ''}</span>
    <span class="daily-lb-score">${row.score}</span>
  </li>`;
}

/** The ranked list, or a short state line when there is nothing to list. */
export function boardListHtml(board, { canSignIn = false, mine = null, playDaily = false } = {}) {
  if (!board || board.status === 'loading') {
    return `<ol class="daily-lb-list board-list is-loading" aria-busy="true">${'<li class="daily-lb-row board-row is-ghost"><span></span><span></span><span></span></li>'.repeat(5)}</ol>`;
  }
  if (board.status !== 'ready') {
    return canSignIn
      ? `<div class="board-empty"><button type="button" class="btn btn-primary" data-command="account-open" data-auth-mode="signup">${icon('user', 15)} Join the leaderboard</button></div>`
      : `<div class="board-empty board-offline" role="status">${icon('trophy', 22)}<span>Offline</span></div>`;
  }
  const rows = board.rows ?? [];
  // A local score not yet on the board (another player's copy may be loading) still shows as "you".
  const me = board.mine ?? (mine > 0 ? { rank: '–', name: 'You', score: mine, me: true } : null);
  const meShown = rows.some((row) => row.me);
  if (!rows.length && !me) {
    return playDaily
      ? `<div class="board-empty">${icon('trophy', 22)}<button type="button" class="btn btn-primary" data-mode="daily">Play today’s Daily</button></div>`
      : `<div class="board-empty" role="status">${icon('trophy', 22)}</div>`;
  }
  return `<ol class="daily-lb-list board-list">${rows.map((row) => rowHtml(row)).join('')}${me && !meShown ? rowHtml({ ...me, me: true }, true) : ''}</ol>`;
}

/** The dialog: three tabs, your best on top of each streak board. */
export function boardsDialogHtml({ tab, boards, streaks, canSignIn }) {
  const board = boards[tab];
  const mineBest = tab === 'daily' ? null : streaks[tab]?.best ?? 0;
  const run = tab === 'daily' ? 0 : streaks[tab]?.run ?? 0;
  const tabs = BOARD_TABS.map((t) => `<button type="button" role="tab" class="board-tab${t.id === tab ? ' is-active' : ''}" data-command="board-tab" data-board-tab="${t.id}" aria-selected="${t.id === tab}">${icon(t.icon, 15)}<span>${t.label}</span></button>`).join('');
  const head = tab === 'daily' ? '' : `<div class="board-mine" aria-label="Your ${tab} streak">
      <span class="board-mine-stat${run > 0 ? ' is-live' : ''}" title="Current streak">${flameSvg(16)}<strong>${run}</strong></span>
      <span class="board-mine-stat" title="Your best">${icon('trophy', 16)}<strong>${mineBest}</strong></span>
    </div>`;
  return `<dialog class="explorer-dialog boards-dialog" id="boards-dialog" aria-labelledby="boards-title">
    <header class="explorer-dialog-header">
      <h2 id="boards-title">${icon('trophy', 18)} Leaderboards</h2>
      <button class="explorer-close" type="button" data-command="close-boards" aria-label="Close leaderboards">×</button>
    </header>
    <div class="explorer-dialog-content board-content">
      <div class="board-tabs" role="tablist">${tabs}</div>
      ${head}
      ${boardListHtml(board, { canSignIn, mine: mineBest, playDaily: tab === 'daily' })}
    </div>
  </dialog>`;
}

export function flameSvg(size = 13) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2c1 3.5-1.5 5.2-1.5 8 0 1.4 1 2.5 2.3 2.5 1.5 0 2.4-1.2 2.2-3 2.2 1.6 3.5 4.1 3.5 6.6A6.5 6.5 0 0 1 12 22.6 6.5 6.5 0 0 1 5.5 16c0-5.2 5.2-7.4 6.5-14Z"/></svg>`;
}
