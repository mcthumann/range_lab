// Overhead poker table renderer. Pure functions from a simulation snapshot to HTML.
// Seats sit around an oval in clockwise seating order with the hero at the bottom.
//
// Animation model: the table is re-rendered as a whole on every frame, so motion is driven by
// diffing the new snapshot against the previous one (`opts.prev`). Only things that changed get
// an animation class: newly dealt hole cards, new board cards, new bets (chips slide out from the
// seat), bets collected into the pot at the end of a street, mucked cards, and the pot pushed to
// the winner. Positions are expressed in container-query units so the motion scales with the table.
import { PROFILES, PROFILE_IDS } from './simulation.js';

const SUITS = { s: '♠', h: '♥', d: '♦', c: '♣' };
const SEATING = ['SB', 'BB', 'UTG', 'UTG+1', 'UTG+2', 'MP', 'LJ', 'HJ', 'CO', 'BTN'];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n) => (Number.isFinite(n) ? Number(n.toFixed(2)).toString() : '—');
const pct = (n) => n.toFixed(2);

export function card(code, { size = 'md', hidden = false, extra = '', style = '' } = {}) {
  const st = style ? ` style="${style}"` : '';
  if (hidden) return `<span class="pc pc-${size} pc-back ${extra}"${st} aria-label="Face-down card"></span>`;
  if (!code) return `<span class="pc pc-${size} pc-slot ${extra}"${st} aria-hidden="true"></span>`;
  const rank = code[0] === 'T' ? '10' : code[0];
  const suit = SUITS[code[1]];
  const red = code[1] === 'h' || code[1] === 'd';
  // Board cards are compact: the rank over one large suit, no corner index.
  const face = size === 'xs' || size === 'sm'
    ? `<b>${esc(rank)}</b><i>${suit}</i>`
    : size === 'board'
      ? `<b class="pc-rank">${esc(rank)}</b><i class="pc-suit">${suit}</i>`
      : `<span class="pc-index"><b>${esc(rank)}</b><i>${suit}</i></span><span class="pc-pip">${suit}</span>`;
  return `<span class="pc pc-${size} ${red ? 'pc-red' : 'pc-black'} pc-suit-${code[1]} ${extra}"${st} aria-label="${esc(rank + suit)}">${face}</span>`;
}

/** Breaks an amount in BB into up to four chip colours, largest first. */
function chipStack(amount, max = 4) {
  const denoms = [[100, 'violet'], [25, 'black'], [5, 'green'], [1, 'red'], [0.5, 'white']];
  const chips = [];
  let left = amount;
  for (const [value, tone] of denoms) {
    while (left >= value - 1e-9 && chips.length < max) { chips.push(tone); left -= value; }
  }
  if (!chips.length) chips.push('white');
  return `<span class="chips">${chips.reverse().map((tone, i) => `<span class="chip chip-${tone}" style="--i:${i}"></span>`).join('')}</span>`;
}

function seatGeometry(seats, heroPosition) {
  const order = SEATING.filter((p) => seats.some((s) => s.position === p));
  const start = Math.max(0, order.indexOf(heroPosition));
  const rotated = [...order.slice(start), ...order.slice(0, start)];
  const n = rotated.length;
  return new Map(rotated.map((position, i) => {
    const angle = Math.PI / 2 + (i * 2 * Math.PI) / n;
    const x = 50 + 42 * Math.cos(angle);
    const y = 50 + 38.5 * Math.sin(angle);
    return [position, { x, y, angle, bx: 50 + (x - 50) * 0.6, by: 50 + (y - 50) * 0.58, order: i }];
  }));
}

// Offsets between two points on the table, in table-percent units (CSS turns them into cqw).
const delta = (from, to) => `--dx:${pct(from.x - to.x)};--dy:${pct(from.y - to.y)}`;

function actionTone(type) {
  return { fold: 'fold', check: 'check', call: 'call', bet: 'raise', raise: 'raise', blind: 'blind' }[type] ?? 'check';
}

function profileMenu(position, current) {
  return `<div class="profile-menu" role="menu" aria-label="Player type for ${esc(position)}">
    <p>${esc(position)} plays as</p>
    ${PROFILE_IDS.map((id) => `<button type="button" role="menuitemradio" aria-checked="${id === current}" class="${id === current ? 'is-current' : ''}" data-set-profile="${esc(position)}" data-profile="${id}">
      <strong>${esc(PROFILES[id].label)}</strong><span>${esc(PROFILES[id].blurb)}</span></button>`).join('')}
  </div>`;
}

const sameAction = (a, b) => (a?.type ?? null) === (b?.type ?? null) && (a?.label ?? null) === (b?.label ?? null);

function seatActionLabel({ type, label, amount }) {
  if (type === 'call' && amount > 0) return `${label === 'All-in' ? 'Call' : label} ${fmt(amount)} BB`;
  if (type === 'bet' || type === 'raise') return `${label} BB`;
  return label;
}

// The action word, then the amount in its own span (hidden on phones, where the bet chip beside the
// seat already shows it and the plate is too narrow for both).
function badgeText(text) {
  const [word, ...rest] = String(text).split(" ");
  return `<span class="sb-word">${esc(word)}</span>${rest.length ? `<span class="sb-amt"> ${esc(rest.join(" "))}</span>` : ""}`;
}

function seatHtml(seat, geo, snap, ctx) {
  const { openSeat, revealAll, prev, fresh, dealOrder, n, playbackPosition } = ctx;
  const before = prev?.seats.find((s) => s.position === seat.position);
  const { x, y } = geo;
  const toAct = snap.toAct === seat.position && !snap.complete;
  const winner = snap.complete && snap.winners.includes(seat.position);
  const show = seat.isHero || (revealAll && !seat.folded) || ((snap.showdown || snap.complete) && !seat.folded);
  const shownBefore = before && (before.isHero || ((prev.showdown || prev.complete) && !before.folded));
  let cards = '';
  if (!seat.folded) {
    cards = `<div class="seat-cards">${seat.cards.map((c, i) => {
      let extra = '';
      let style = '';
      if (fresh) {
        extra = 'pc-dealt';
        style = `--delay:${(i * n + dealOrder) * 55}ms`;
      } else if (show && !shownBefore) {
        extra = 'pc-flip';
        style = `--delay:${i * 90}ms`;
      }
      return card(c, { size: seat.isHero ? 'lg' : show ? 'md' : 'sm', hidden: !show, extra, style });
    }).join('')}${showdownTag(seat, snap, prev)}</div>`;
  }
  const preview = ctx.preview;
  const profileKey = seat.profile || 'gto';
  const profileInfo = PROFILES[profileKey] ?? PROFILES.gto;
  const isCustomProfile = profileKey !== 'gto';
  const chevron = '<svg class="seat-chevron" width="10" height="10" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.5"/></svg>';
  const positionLabel = `<span class="seat-pos">${esc(seat.position)}</span>`;
  const profile = seat.isHero
    ? '<span class="seat-tag seat-tag-hero">YOU</span>'
    : preview
      ? `<span class="seat-tag">${esc(profileInfo.short)}</span>`
      : `<button type="button" class="seat-tag seat-tag-trigger ${isCustomProfile ? 'is-custom' : ''}" data-seat-menu="${esc(seat.position)}" aria-haspopup="menu" aria-expanded="${openSeat === seat.position}" aria-label="${esc(seat.position)} opponent style (${esc(profileInfo.label)})" title="${esc(profileInfo.label)} — click to change ${esc(seat.position)}’s play style"><span>${esc(profileInfo.short)}</span>${chevron}</button>`;
  const changed = fresh || !sameAction(seat.lastAction, before?.lastAction);
  const justActed = playbackPosition === seat.position;
  const badge = seat.lastAction && seat.lastAction.type !== 'blind'
    ? `<span class="seat-badge badge-${actionTone(seat.lastAction.type)} ${changed ? 'is-new' : ''}">${badgeText(seatActionLabel(seat.lastAction))}</span>` : '';
  const gain = winner && Number.isFinite(ctx.startStack) ? seat.stack - ctx.startStack : 0;
  const justWon = winner && prev && prev.id === snap.id && !prev.complete;
  const dealer = seat.position === 'BTN' ? `<span class="dealer-btn seat-dealer ${x > 50 ? 'seat-dealer-left' : ''}" aria-label="Dealer button" title="Dealer button">D</span>` : '';
  const menuSide = y < 50 ? 'below' : 'above';
  const plateAttrs = !seat.isHero && !preview
    ? ` data-seat-menu="${esc(seat.position)}" title="${esc(seat.position)} (${esc(profileInfo.label)}) — click to change opponent play style"`
    : '';
  return `<div class="seat ${!seat.isHero && !preview ? 'is-opponent' : ''} ${openSeat === seat.position ? 'menu-open' : ''} ${seat.isHero ? 'is-hero' : ''} ${seat.folded ? 'is-folded' : ''} ${toAct ? 'is-acting' : ''} ${justActed ? 'just-acted' : ''} ${winner ? 'is-winner' : ''} ${snap.showdown?.some((r) => r.position === seat.position) ? 'has-sd' : ''} ${y < 30 ? 'seat-top' : ''}" style="left:${x.toFixed(2)}%;top:${y.toFixed(2)}%;--sx:${pct(x)};--sy:${pct(y)}" data-position="${esc(seat.position)}">
    ${cards}
    <div class="seat-plate"${plateAttrs}>
      <div class="seat-row">${positionLabel}${profile}</div>
      <span class="seat-stack">${seat.allIn ? 'ALL-IN' : `${fmt(seat.stack)} <small>BB</small>`}</span>
      ${badge}
      ${dealer}
    </div>
    ${gain > 0.001 ? `<span class="win-float ${justWon ? 'is-new' : ''}">+${fmt(gain)} BB</span>` : ''}
    ${openSeat === seat.position ? `<div class="profile-pop pop-${menuSide} ${x < 30 ? 'pop-left-seat' : x > 70 ? 'pop-right-seat' : ''}">${profileMenu(seat.position, seat.profile)}</div>` : ''}
  </div>`;
}

/** Under each shown hand at showdown: what it made, gold for the winner. */
function showdownTag(seat, snap, prev) {
  const row = snap.showdown?.find((x) => x.position === seat.position);
  if (!row) return '';
  const name = row.name.replace(/^an? /, '');
  const isNew = prev && prev.id === snap.id && !prev.showdown;
  return `<span class="sd-tag ${row.won ? 'is-won' : ''} ${isNew ? 'is-new' : ''}">${esc(name[0].toUpperCase() + name.slice(1))}</span>`;
}

function betHtml(seat, geo, before, fresh) {
  if (!(seat.committed > 0)) return '';
  const grew = fresh || !before || seat.committed > (before.committed ?? 0) + 1e-9;
  return `<div class="bet-stack ${grew ? 'is-new' : ''}" style="left:${geo.bx.toFixed(2)}%;top:${geo.by.toFixed(2)}%;${delta({ x: geo.x, y: geo.y }, { x: geo.bx, y: geo.by })}">${chipStack(seat.committed, 3)}<span>${fmt(seat.committed)}</span></div>`;
}

/** Chips that were in front of a seat last frame and have just been swept into the pot. */
function sweepHtml(snap, prev, geometry) {
  if (!prev || prev.id !== snap.id) return '';
  return prev.seats.map((before) => {
    const now = snap.seats.find((s) => s.position === before.position);
    if (!(before.committed > 0) || (now && now.committed > 0)) return '';
    const g = geometry.get(before.position);
    if (!g) return '';
    return `<div class="chip-fly to-pot" style="left:${g.bx.toFixed(2)}%;top:${g.by.toFixed(2)}%;${delta({ x: 50, y: 50 }, { x: g.bx, y: g.by })}">${chipStack(before.committed, 3)}</div>`;
  }).join('');
}

/** Hole cards of players who folded this frame, tossed toward the muck. */
function muckHtml(snap, prev, geometry) {
  if (!prev || prev.id !== snap.id) return '';
  return snap.seats.filter((s) => s.folded && !prev.seats.find((p) => p.position === s.position)?.folded).map((s) => {
    const g = geometry.get(s.position);
    return `<div class="muck" style="left:${g.x.toFixed(2)}%;top:${(g.y - 4).toFixed(2)}%;${delta({ x: 50, y: 50 }, { x: g.x, y: g.y - 4 })}">${card(null, { size: 'sm', hidden: true })}${card(null, { size: 'sm', hidden: true })}</div>`;
  }).join('');
}

/** Replaces the pot in the middle of the felt once the hand is over: who won, how much, and with what. */
function resultBanner(snap, prev) {
  if (!snap.complete || !snap.winners.length) return '';
  const name = (position) => (snap.seats.find((s) => s.position === position)?.isHero ? 'You' : position);
  const heroWon = snap.winners.some((p) => snap.seats.find((s) => s.position === p)?.isHero);
  const names = snap.winners.map(name);
  const split = names.length > 1;
  const who = split ? `${names.join(' & ')} split` : names[0] === 'You' ? 'You win' : `${names[0]} wins`;
  const top = snap.showdown?.find((x) => x.won);
  const how = snap.showdown ? `with ${top ? top.name : 'the best hand'}` : 'Everyone else folded';
  const isNew = prev && prev.id === snap.id && !prev.complete;
  return `<div class="result-banner ${heroWon ? 'is-hero' : 'is-villain'} ${isNew ? 'is-new' : ''}" role="status"><strong>${esc(who)} ${fmt(snap.pot)} BB</strong><span>${esc(how)}</span></div>`;
}

/** The pot sliding to each winner when the hand ends. */
function payoutHtml(snap, prev, geometry) {
  if (!snap.complete || !prev || prev.id !== snap.id || prev.complete) return '';
  const start = snap.showdown ? 900 : 350;
  return snap.winners.flatMap((position, i) => {
    const g = geometry.get(position);
    if (!g) return [];
    const share = Math.max(prev.potTotal / snap.winners.length, 1);
    // Three stacks leave the pot one after another, so the pot visibly slides across the felt.
    return [0, 1, 2].map((k) => `<div class="chip-fly to-winner" style="left:${50 + (k - 1) * 3}%;top:50%;${delta({ x: g.x, y: g.y }, { x: 50 + (k - 1) * 3, y: 50 })};--delay:${start + i * 160 + k * 90}ms">${chipStack(share, 4)}</div>`);
  }).join('');
}


/** One-shot verdict shown over the felt after a decision. The app mounts it outside the table so re-renders don't cut it short. */
export function verdictBurst(burst) {
  if (!burst) return '';
  return `<div class="verdict-burst verdict-${esc(burst.tone)}" aria-hidden="true"><strong>${esc(burst.verdict)}</strong>${burst.streak > 1 ? `<span>${burst.streak} in a row</span>` : burst.sub ? `<span>${esc(burst.sub)}</span>` : ''}</div>`;
}

// Wordmark printed into the felt: an arc of small caps under the board, with a spade.
const FELT_MARK = `<svg class="felt-mark" viewBox="0 0 400 120" aria-hidden="true">
  <defs><path id="felt-arc" d="M70 62 Q200 120 330 62"/></defs>
  <text><textPath href="#felt-arc" startOffset="50%" text-anchor="middle">RANGELAB</textPath></text>
  <path class="felt-spade" d="M200 22c-6 9-17 14-17 23 0 5 4 9 9 9 3 0 5-1 6-3-1 5-3 8-6 10h16c-3-2-5-5-6-10 1 2 3 3 6 3 5 0 9-4 9-9 0-9-11-14-17-23Z"/>
</svg>`;

const SPARK_ANGLES = [0, 36, 72, 108, 144, 180, 216, 252, 288, 324];

/** Gold sparks for a won pot. The app mounts them outside the table so re-renders don't cut them short. */
export function winSparks() {
  return `<span class="win-sparks" aria-hidden="true">${SPARK_ANGLES.map((a, i) => `<i style="--a:${a}deg;--d:${(i % 3) * 60}ms"></i>`).join('')}</span>`;
}

/**
 * Renders the felt, seats, bets, board and pot.
 * @param snap  snapshot() from simulation.js
 * @param opts  { openSeat, revealAll, caption, prev, hud, startStack, showSeatTags }
 *   showSeatTags  show the profile tag on GTO seats too (custom profiles always show)
 *   preview       What-if preview: no seat menus
 *   startStack  starting stack, so winners can show their net result
 *   prev   the snapshot shown last frame; what changed since then is animated
 *   hud    HTML for the table's corner overlay (streak, accuracy)
 */
export function renderTable(snap, opts = {}) {
  const hero = snap.seats.find((s) => s.isHero);
  const geometry = seatGeometry(snap.seats, hero?.position);
  const prev = opts.prev ?? null;
  const fresh = !prev || prev.id !== snap.id;
  const n = snap.seats.length;
  // Deal starts left of the button (the SB) and goes clockwise.
  const sbIndex = SEATING.filter((p) => snap.seats.some((s) => s.position === p));
  const board = Array.from({ length: 5 }, (_, i) => {
    const code = snap.board[i];
    const isNew = code && (fresh || !prev.board.includes(code));
    const firstNew = prev && !fresh ? prev.board.length : 0;
    return card(code, { size: 'board', extra: isNew ? 'pc-deal' : '', style: isNew ? `--delay:${(i - firstNew) * 110}ms` : '' });
  });
  const potGrew = !fresh && prev && snap.pot > prev.pot + 1e-9;
  const ctx = { openSeat: opts.openSeat, revealAll: opts.revealAll, showSeatTags: opts.showSeatTags, preview: opts.preview, prev, fresh, n, startStack: opts.startStack, playbackPosition: opts.playbackPosition };
  const heroTurn = hero && snap.toAct === hero.position && !snap.complete;
  const heroWon = hero && snap.complete && snap.winners.includes(hero.position) && prev && prev.id === snap.id && !prev.complete;
  return `<div class="poker-table seats-${n} ${fresh ? 'is-fresh' : ''} ${heroTurn ? 'hero-turn' : ''} ${heroWon ? 'hero-won' : ''} ${hero && snap.complete && snap.winners.includes(hero.position) ? 'hero-won-rest' : ''}" role="group" aria-label="${n}-handed table, overhead view">
    <div class="rail"><div class="felt"><div class="felt-light"></div><div class="felt-ring"></div>${FELT_MARK}</div></div>
    <div class="table-center">
      <div class="pot-slot"><div class="pot-pill ${potGrew ? 'is-bump' : ''} ${snap.potTotal > 0 ? '' : 'is-empty'} ${snap.complete ? 'is-paid' : ''} ${snap.complete && snap.winners.length ? 'is-gone' : ''}">${snap.potTotal > 0 && !snap.complete ? chipStack(snap.potTotal, 4) : ''}<span>Pot:</span><strong>${fmt(snap.potTotal)} BB</strong></div>${resultBanner(snap, prev)}</div>
      <div class="board-row"><span class="board-flop">${board.slice(0, 3).join('')}</span><span class="board-late">${board.slice(3).join('')}</span></div>
      <div class="table-caption">${esc(opts.caption ?? '')}</div>
    </div>
    ${snap.seats.map((s) => betHtml(s, geometry.get(s.position), prev?.seats.find((p) => p.position === s.position), fresh)).join('')}
    ${sweepHtml(snap, prev, geometry)}
    ${muckHtml(snap, prev, geometry)}
    ${snap.seats.map((s) => seatHtml(s, geometry.get(s.position), snap, { ...ctx, dealOrder: sbIndex.indexOf(s.position) })).join('')}
    ${payoutHtml(snap, prev, geometry)}
    ${opts.hud ? `<div class="table-hud">${opts.hud}</div>` : ''}
  </div>`;
}

/** Street-by-street action log for the hand. */
export function renderHandLog(log) {
  const streets = [];
  for (const entry of log) {
    if (entry.type === 'deal') { streets.push({ street: entry.street, cards: entry.cards, rows: [] }); continue; }
    if (!streets.length) streets.push({ street: 'preflop', cards: [], rows: [] });
    streets.at(-1).rows.push(entry);
  }
  if (!streets.length) return '<p class="log-empty">Actions appear here as the hand plays out.</p>';
  return streets.map((block) => `<div class="log-street">
    <div class="log-street-head"><strong>${esc(block.street[0].toUpperCase() + block.street.slice(1))}</strong>${block.cards?.length ? `<span class="log-board">${block.cards.map((c) => card(c, { size: 'xs' })).join('')}</span>` : ''}</div>
    ${block.rows.map((row) => row.type === 'result'
      ? `<div class="log-row log-result">${esc(row.label)}</div>`
      : `<div class="log-row ${row.isHero ? 'log-hero' : ''} ${row.type === 'fold' ? 'log-fold' : ''}"><span>${esc(row.isHero ? `You (${row.position})` : row.position)}</span><span class="badge-${actionTone(row.type)}">${esc(row.label)}${row.auto ? ' <em>optimal</em>' : ''}</span><span class="log-pot">${fmt(row.pot)} BB</span></div>`).join('')}
  </div>`).join('');
}
