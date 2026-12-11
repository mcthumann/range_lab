/**
 * @module ui
 * Pure HTML string renderers, SVG icon registry, and display formatters for the trainer shell.
 *
 * Key exports:
 * - Primitives: `icon`, `safe` (HTML escaper), `titleCase`, `number`, `percentage`, `bb`, `potShare`
 * - Action formatting: `actionTones`, `actionLabel`, `actionDetail`
 * - Shell & coaching views: `sidebar`, `roomHeader`, `roomData`, `distributionPanel`,
 *   `coachingPanel`, `decisionFactors`, `strategyStudy`, `strategyStudyContent`
 */
import { calculateStrategy, leadingAction } from './strategy.js';
import { decidingFactor, relativeKinds } from './hand-read.js';

const paths = {
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 20a8 8 0 0 1 16 0"/>',
  upload: '<path d="M12 16V4m0 0-4 4m4-4 4 4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  alert: '<path d="M12 9v4m0 4h.01M10.3 3.9 1.8 18.2A2 2 0 0 0 3.5 21h17a2 2 0 0 0 1.7-2.8L13.7 3.9a2 2 0 0 0-3.4 0Z"/>',
  award: '<circle cx="12" cy="8" r="5"/><path d="M8.5 13 7 21l5-2.5L17 21l-1.5-8"/>',
  layers: '<rect x="3" y="3" width="7" height="7" rx="1.2"/><rect x="14" y="3" width="7" height="7" rx="1.2"/><rect x="3" y="14" width="7" height="7" rx="1.2"/><rect x="14" y="14" width="7" height="7" rx="1.2"/>',
  cards: '<rect x="4" y="3" width="12" height="16" rx="2"/><path d="m17 6 3 .8a2 2 0 0 1 1.4 2.5l-3.2 11.2a2 2 0 0 1-2.5 1.4L9 20M8 7h4m-4 4h4"/>',
  chart: '<path d="M4 4v16h16M8 15v-4m4 4V7m4 8V5m4 10v-6"/>',
  hand: '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="2" fill="currentColor"/><circle cx="15" cy="12" r="2" fill="currentColor"/><circle cx="10" cy="18" r="2" fill="currentColor"/>',
  coach: '<path d="M4 5h16v11H9l-5 4V5Z"/><path d="M8 9h8M8 12h5"/>',
  flame: '<path d="M12 21c-3.9 0-7-2.8-7-6.6 0-3.1 2-5.2 3.6-7 .3 1.8 1.3 3 2.6 3.6C11 7.6 12.4 5 15 3c-.3 2.6.8 4.4 2 6 1.2 1.6 2 3.3 2 5.4 0 3.8-3.1 6.6-7 6.6Z"/>',
  send: '<path d="M4 12 20 4l-4 16-4-7-8-1Z"/><path d="m12 13 8-9"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  graph: '<circle cx="5" cy="12" r="2"/><circle cx="19" cy="5" r="2"/><circle cx="19" cy="19" r="2"/><path d="m7 11 10-5M7 13l10 5"/>',
  sliders: '<path d="M4 7h4m4 0h8M4 17h8m4 0h4"/><circle cx="10" cy="7" r="2"/><circle cx="14" cy="17" r="2"/>',
  shuffle: '<path d="M4 7h2c4 0 6 10 10 10h4m-3 3 3-3-3-3M4 17h2c1.2 0 2.1-.8 3-2m5-6c.7-1.1 1.5-2 2-2h4m-3 3 3-3-3-3"/>',
  reset: '<path d="M4 11a8 8 0 1 1 2 6m-2-11v5h5"/>',
  spark: '<path d="m12 3 1.9 6.1L20 11l-6.1 1.9L12 19l-1.9-6.1L4 11l6.1-1.9L12 3Zm7 12v6m-3-3h6"/>',
  pulse: '<path d="M3 12h5l2.5-6 3 12 2.5-6H21"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8v.1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M9 3h6l.7 2.5 2.5 1.4 2.5-.7 2 3.6-1.8 1.8v2.8l1.8 1.8-2 3.6-2.5-.7-2.5 1.4L15 23H9l-.7-2.5-2.5-1.4-2.5.7-2-3.6 1.8-1.8v-2.8L1.3 9.8l2-3.6 2.5.7 2.5-1.4L9 3Z" transform="translate(1 0) scale(.92)"/>',
  book: '<path d="M5 4h13a2 2 0 0 1 2 2v14H6a2 2 0 0 1 0-4h14M5 4a2 2 0 0 0-2 2v12m5-9h8"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  split: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M12 3v18"/>',
  history: '<path d="M4 12a8 8 0 1 1 2 5.3M4 6v6h6m2-5v5l3 2"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1"/>',
  trophy: '<path d="M8 21h8m-4-4v4M6 4h12v4a6 6 0 0 1-12 0V4Zm0 2H4a2 2 0 0 0 0 4h2m12-4h2a2 2 0 0 1 0 4h-2"/>',
};

export const icon = (name, size = 18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ''}</svg>`;
export const safe = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]));
export const titleCase = value => String(value ?? '').replace(/(^|\s|-)\w/g, char => char.toUpperCase());
export const number = value => Number.isFinite(Number(value)) ? Number(Number(value).toFixed(2)).toString() : '—';
export const percentage = value => value == null || !Number.isFinite(Number(value)) ? '—' : `${Math.round(Number(value) * 10) / 10}%`;
export const signed = value => {
  if (!Number.isFinite(Number(value))) return '—';
  const rounded = Number(Number(value).toFixed(2));
  return `${rounded > 0 ? '+' : rounded < 0 ? '−' : ''}${Math.abs(rounded)}`;
};
/** EVs always to two decimals ("+9.00", not "+9"), so equal values read as equal and the mix note holds. */
export const signedEv = value => {
  if (!Number.isFinite(Number(value))) return '—';
  const rounded = Number(Number(value).toFixed(2));
  return `${rounded > 0 ? '+' : rounded < 0 ? '−' : ''}${Math.abs(rounded).toFixed(2)}`;
};
export const actionTones = { check:'violet', call:'sky', fold:'slate', 'bet-small':'sky', 'bet-large':'gold', raise:'gold', 'all-in':'rose' };
export const actionIds = ['fold', 'check', 'call', 'bet-small', 'bet-large', 'raise', 'all-in'];
export function actionLabel(action) {
  return `<span class="action-label tone-${actionTones[action.id] || 'violet'}"><i class="action-dot" aria-hidden="true"></i>${safe(action.label)}</span>`;
}

export function actionReasons(action, takeaway) {
  return `<div class="action-reasons">
    <strong>${actionLabel(action)}</strong>
    <p><b>For</b> ${safe(action.pro)}</p>
    <p><b>Against</b> ${safe(action.con)}</p>
    ${takeaway ? `<p class="decision-takeaway">${safe(takeaway)}</p>` : ''}
  </div>`;
}

// The factors that drove this decision: only those a tested comparison shows moved the play toward
// the leading action by a moderate or strong amount (at most three, biggest first), each as one plain
// line. Untested, weak and context-only factors are left out; with none, nothing is shown, since the
// write-up above already says why. The hero's own cards are never a "factor".
export function decisionFactors(factors, leaderId) {
  const drivers = (factors ?? [])
    .filter(({ label, lean }) => label !== 'Hero hand' && lean?.reference && lean.strength >= 2 && (!leaderId || lean.actionId === leaderId))
    .sort((a, b) => b.lean.delta - a.lean.delta)
    .slice(0, 3);
  if (!drivers.length) return '';
  return `<ul class="factor-drivers">${drivers.map(({ label, value, lean }) => {
    const ref = lean.reference[0].toLowerCase() + lean.reference.slice(1);
    // A price change names the equity the new price needs, so a big swing at a small price change is
    // read against the right number: direct equity plus what the hand wins later when it improves.
    const cs = lean.comparisonState;
    const priced = label === 'Pot odds & MDF' && cs?.toCall > 0 && cs?.pot > 0
      ? ` A call at that price needs about ${Math.round((cs.toCall / (cs.pot + cs.toCall)) * 100)}% equity. The solver also counts what the hand wins on later streets when it improves (implied odds), so the swing can be larger than the direct price change suggests.` : '';
    return `<li><b>${safe(label)}</b> <span class="factor-value">${safe(value)}</span><p>If we ${safe(ref)}, ${safe(String(lean.actionLabel).toLowerCase())} drops by ${Math.round(lean.delta)} points.${safe(priced)}</p></li>`;
  }).join('')}</ul>`;
}
export const roomData = {
  preflop: { nav:'Preflop', name:'Preflop Room', title:'Preflop', icon:'cards' },
  postflop: { nav:'Postflop', name:'Postflop Room', title:'Postflop', icon:'chart' },
  hand: { nav:'Full hand', name:'Full-Hand Room', title:'Full Hand', icon:'hand' },
  daily: { nav:'Daily', short:'Daily', name:'Daily Challenge', title:'Daily Challenge', icon:'trophy' },
  profile: { nav:'Player profile', short:'Profile', name:'Player Profile', title:'Player Profile', icon:'user' },
  coach: { nav:'Coach', short:'Coach', name:'Coach', title:'Coach', icon:'coach' },
  fifty: { nav:'50/50', short:'50/50', name:'50/50', title:'50/50', icon:'split' },
  // Reached from the Coach ("Open the full map"); the Coach replaced its tab.
  graph: { nav:'Decision graph', short:'Graph', name:'Decision Graph', title:'Decision Graph', icon:'graph' },
};

const suits = {s:'♠', h:'♥', d:'♦', c:'♣'};
function playingCard(card, field, large = false) {
  if (!card) return `<button class="playing-card card-empty ${large ? 'card-large' : ''}" data-command="next-card" aria-label="Reveal next card">${icon('plus', 15)}</button>`;
  const rank = card[0] === 'T' ? '10' : card[0];
  const suit = suits[card[1]];
  return `<button class="playing-card ${large ? 'card-large' : ''} ${'hd'.includes(card[1]) ? 'card-red' : 'card-black'}" data-card-edit="${safe(field)}" aria-label="Edit ${safe(rank + suit)}"><span>${safe(rank)}</span><span class="suit">${suit}</span></button>`;
}

function accountLinkButton(account) {
  if (!account || account.provider !== 'supabase' || account.status === 'unavailable') return '';
  if (account.status === 'loading') return '';
  const name = account.user?.name;
  return name
    ? `<button class="nav-link nav-account is-signed-in" data-command="account-open" aria-label="Your account: ${safe(name)}" title="Signed in as ${safe(name)}">${icon('user', 17)}<span class="nav-account-name">${safe(name)}</span></button>`
    : `<button class="nav-link nav-account" data-command="account-open" data-auth-mode="signin" aria-label="Sign in or create an account">${icon('user', 17)}<span>Sign in</span></button>`;
}

export function sidebar(mode, players = 9, account = null) {
  // On phones the account button has no room in the table rooms' header, so the Profile tab carries
  // the signed-in player's name instead of the word "Profile".
  const signedInName = account?.status !== 'loading' ? account?.user?.name : '';
  const shortLabel = key => (key === 'profile' && signedInName ? safe(signedInName) : roomData[key].short);
  const roomLink = key => `<button class="nav-link ${mode === key ? 'selected' : ''}" data-mode="${key}" aria-label="${roomData[key].nav}" ${mode === key ? 'aria-current="page"' : ''}>${icon(roomData[key].icon, 17)}<span>${roomData[key].nav}</span>${shortLabel(key) ? `<span class="nav-short${shortLabel(key) !== roomData[key].short ? ' nav-short-name' : ''}" aria-hidden="true">${shortLabel(key)}</span>` : ''}</button>`;
  return `<aside class="sidebar">
    <div class="sidebar-top">
      <button class="brand" data-mode="preflop" aria-label="RangeLab home"><span class="brand-mark">♠</span><span><strong>RangeLab</strong></span></button>
      <nav aria-label="Training navigation">
        ${roomLink('preflop')}${roomLink('hand')}
        ${roomLink('daily')}${roomLink('fifty')}${roomLink('coach')}${roomLink('profile')}
      </nav>
    </div>
    <div class="sidebar-bottom">
      ${accountLinkButton(account)}
      <button class="nav-link nav-settings" data-command="settings" aria-label="Settings">${icon('settings', 17)}<span>Settings</span></button>
    </div>
  </aside>`;
}

export function roomHeader(mode, extra = '') {
  const room = roomData[mode];
  return `<div class="room-header">
    <h1>${room.title}</h1>
    ${mode === 'graph' || mode === 'profile' ? '' : `<div class="heading-actions">${extra}<button class="button button-muted" data-command="settings" title="Table size, stack depth, opponent styles, replay speed and data sources">${icon('sliders', 16)} Settings</button><button class="button button-primary" data-command="next-spot" title="Deal a new random hand (N)">${icon('shuffle', 16)} New hand</button></div>`}
  </div>`;
}

const streetNames = ['preflop', 'flop', 'turn', 'river'];
const preflopTracks = [
  ['RFI', /rfi|open/i], ['3-Bet', /3.bet|three.bet/i], ['4-Bet', /4.bet|four.bet/i], ['Blind Defense', /defen/i],
];

export function drillBar(state, spots, activeId, mode) {
  const options = mode === 'preflop'
    ? preflopTracks.map(([label, matcher]) => [label, spots.find(spot => matcher.test(`${spot.id} ${spot.spotType} ${spot.title}`))])
    : streetNames.slice(mode === 'postflop' ? 1 : 0).map(street => [titleCase(street), spots.find(spot => spot.street === street)]);
  const activeSpot = spots.find(spot => spot.id === activeId);
  return `<div class="drill-bar">
    <div class="street-tabs" aria-label="Drill track">
      ${options.map(([label, spot], index) => {
        const active = mode === 'preflop' ? spot?.id === activeId || (spot?.spotType && spot.spotType === activeSpot?.spotType) : label.toLowerCase() === state.street;
        if (mode === 'hand') return `<span class="street-tab ${active ? 'active' : ''} ${index < streetNames.indexOf(state.street) ? 'done' : ''}" ${active ? 'aria-current="step"' : ''}>${label}</span>`;
        return `<button class="street-tab ${active ? 'active' : ''}" data-spot="${safe(spot?.id || '')}" ${!spot ? 'disabled' : ''} aria-pressed="${Boolean(active)}">${label}</button>`;
      }).join('')}
    </div>
    <label class="drill-select"><span class="sr-only">Choose scenario</span>${icon('target', 15)}<select data-spot-select>
      ${spots.map(spot => `<option value="${safe(spot.id)}" ${spot.id === activeId ? 'selected' : ''}>${safe(spot.shortTitle || spot.title)}</option>`).join('')}
    </select>${icon('down', 14)}</label>
  </div>`;
}

const seatOrder = ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
function seats(state) {
  const index = seatOrder.indexOf(state.heroPosition);
  const positions = seatOrder.map((_, offset) => seatOrder[(index + offset + seatOrder.length) % seatOrder.length]);
  return positions.map((position, i) => {
    const hero = i === 0;
    const opponent = position === state.opponentPosition;
    return `<div class="table-seat seat-${i} ${hero ? 'seat-hero' : opponent ? 'seat-opponent' : 'seat-inactive'}"><strong>${safe(position)}</strong>${hero ? '<span>YOU</span>' : opponent ? '<span>VILLAIN</span>' : ''}</div>`;
  }).join('');
}

export function tablePanel(state, result, chosen, feedback) {
  const spr = state.pot > 0 ? state.effectiveStack / state.pot : null;
  const nextAllowed = state.mode === 'postflop' && state.board.length < 5 && !state.complete;
  return `<section class="panel table-panel" aria-labelledby="table-title">
    <div class="panel-heading"><div class="panel-heading-label"><span class="panel-icon">${icon('layers', 17)}</span><div><h2 id="table-title">Training Table</h2><p>${safe(state.heroPosition)} vs ${safe(state.opponentPosition)} <span class="dot-divider">·</span> ${titleCase(state.street)}</p></div></div><button class="icon-button reset-button" data-command="reset" aria-label="Reset scenario" title="Reset scenario">${icon('reset', 17)}</button></div>
    <div class="table-stage">
      <div class="felt"><div class="felt-line"></div></div>
      ${seats(state)}
      <div class="table-center"><div class="pot-badge"><span class="chip-icon">◉</span> Pot <strong>${number(state.pot)} BB</strong></div>
        <div class="board-cards">${state.board.length ? state.board.map((card, i) => playingCard(card, `board.${i}`, true)).join('') : '<span class="preflop-board">Preflop</span>'}${nextAllowed ? playingCard(null, '', true) : ''}${nextAllowed && state.board.length === 3 ? '<span class="playing-card card-empty card-large card-future" aria-hidden="true"></span>' : ''}</div>
        <span class="board-caption">${state.toCall > 0 ? `Facing ${number(state.toCall)} BB` : state.texture === 'preflop' || !state.board.length ? 'Blinds 0.5 / 1 BB' : `${safe(titleCase(state.texture || ''))} board`}</span>
      </div>
      <div class="hero-cards">${state.heroCards.map((card, i) => playingCard(card, `heroCards.${i}`)).join('')}</div>
    </div>
    <div class="table-metrics"><div><span>Effective stack</span><strong>${number(state.effectiveStack)} <small>BB</small></strong></div><div><span>SPR</span><strong>${spr == null ? '—' : number(spr)}${spr == null ? '' : '<small>×</small>'}</strong></div><div><span>Pot odds</span><strong>${result.potOdds == null ? '—' : percentage(result.potOdds)}</strong></div></div>
    <div class="decision-actions" aria-label="Make a decision">
      ${state.complete ? '<span class="decision-prompt">Hand complete</span><button class="decision-button tone-violet" data-command="reset">Replay hand</button>' : `<span class="decision-prompt">Your action</span>${result.actions.map(action => `<button class="decision-button tone-${actionTones[action.id] || 'violet'} ${chosen === action.id ? 'picked' : ''}" data-play="${safe(action.id)}" aria-pressed="${chosen === action.id}">${safe(action.label)}</button>`).join('')}`}
    </div>
    ${feedback ? `<div class="decision-feedback" role="status">${icon('info', 14)} ${safe(feedback)}</div>` : ''}
  </section>`;
}

export function scenarioButton({ editorOpen = false, canEdit = true } = {}) {
  return `<button type="button" class="btn btn-ghost scenario-trigger" data-command="scenario" aria-expanded="${editorOpen}" ${editorOpen ? 'aria-controls="scenario-editor"' : ''} ${canEdit ? '' : 'disabled'}>${icon('sliders', 15)} Edit spot</button>`;
}

export function actionMixTable(result, { prior = new Map(), chosenId = null } = {}) {
  if (!result?.actions?.length) return '';
  const showTrack = chosenId === null;
  const recommended = showTrack ? leadingAction(result.actions) : null;
  const graded = result.actions.filter((action) => !action.offTree && !action.evModel && Number.isFinite(action.ev));
  const maxEV = Math.max(...graded.map((action) => action.ev));
  const mixedEVs = graded.filter((action) => action.frequency > 0).map((action) => signedEv(action.ev));
  const roundedTie = new Set(mixedEVs).size < mixedEVs.length;
  return `<div class="action-table" role="table" aria-label="Action mix and expected values">
    <div class="action-table-head" role="row"><span role="columnheader">Action</span><span role="columnheader" title="How often the strategy takes this action here">Frequency</span><span role="columnheader" title="Expected value in big blinds at this decision. Chips already invested are sunk.">EV (BB)</span></div>
    ${result.actions.map((action) => {
      const chosen = action.id === chosenId;
      const highlight = chosen ? ' action-chosen' : action === recommended ? ' action-recommended' : '';
      const frequency = action.offTree ? '—' : result.exact ? `${action.frequency}%` : percentage(action.frequency);
      const ev = action.offTree ? '—' : `${action.evModel ? '≈' : ''}${signedEv(action.ev)}`;
      const bestEV = !action.offTree && !action.evModel && action.ev === maxEV && action.ev > 0;
      const note = action.offTree ? 'Outside the modeled tree' : action.evModel ? 'Separate shove EV estimate using possible calls and folds' : '';
      return `<div class="action-row tone-${actionTones[action.id] || 'violet'}${highlight}" ${showTrack ? `data-distribution-action="${safe(action.id)}" data-frequency="${action.frequency}" data-prior-frequency="${prior.get(action.id)?.frequency ?? (prior.size ? 0 : action.frequency)}"` : ''} role="row">
        <span class="action-name" role="rowheader">${actionLabel(action)}${chosen ? '<small class="action-you">You</small>' : ''}</span>
        <span class="action-frequency" role="cell"><span>${frequency}</span>${showTrack ? '<i class="action-frequency-track" aria-hidden="true"></i>' : ''}</span>
        <span class="action-ev${bestEV ? ' best-ev' : ''}" role="cell" ${note ? `title="${note}"` : ''}>${ev}</span>
      </div>`;
    }).join('')}
  </div>${roundedTie ? '<p class="mix-ev-note">Some mixed actions have the same EV to two decimals. The strategy can still use them at different rates.</p>' : ''}`;
}

export function distributionPanel(result, previous, deltaReason, { editorOpen = false, canEdit = true, showEditor = true } = {}) {
  const current = new Map(result.actions.map(action => [action.id, action]));
  const prior = new Map(previous?.actions.map(action => [action.id, action]) || []);
  const deltas = [...current.values()].map(action => {
    return { label: action.label, change: Math.round((action.frequency - (prior.get(action.id)?.frequency ?? 0)) * 100) / 100 };
  }).filter(item => item.change).sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
  const meaning = deltas.length ? deltas.slice(0, 3) : [];
  const ordered = [...new Set([...actionIds, ...current.keys(), ...prior.keys()])];
  const complete = !result.actions.length;
  return `<section class="panel distribution-panel" aria-labelledby="distribution-title">
    <div class="panel-heading"><div class="panel-heading-label"><div><h2 id="distribution-title">Action mix</h2></div></div>${showEditor ? scenarioButton({ editorOpen, canEdit }) : ''}</div>
    <div class="distribution-content">
      <div class="distribution-meter" aria-hidden="true">${ordered.map(id => {
        const width = current.get(id)?.frequency || 0;
        const start = previous ? prior.get(id)?.frequency || 0 : width;
        return `<span class="meter-segment tone-${actionTones[id] || 'violet'}" style="width:${start}%" data-width="${width}"></span>`;
      }).join('')}${complete && !previous ? '<span class="meter-empty"></span>' : ''}</div>
      ${complete ? '<p class="empty-distribution">This hand has reached its final decision.</p>' : actionMixTable(result, { prior })}
      <div class="shift-panel ${deltaReason && previous ? '' : 'is-empty'}" role="status">${deltaReason && previous ? `<span class="shift-reason">${safe(deltaReason)}</span>${meaning.length ? meaning.map(item => `<span class="delta ${item.change > 0 ? 'positive' : 'negative'}">${signed(item.change)} pp ${safe(item.label)}</span>`).join('') : '<span class="shift-reason">Frequencies unchanged</span>'}` : ''}</div>
    </div>
  </section>`;
}

const pct = (share) => `${Math.round(share * 100)}%`;
const kindsText = (kinds) => (kinds.length ? `mostly ${new Intl.ListFormat('en').format(kinds)}` : '');

/** Ahead / close / behind against the opponent's range, with the kinds of hands in each group. */
function readBlock(read) {
  const rows = [
    ['ahead', `Ahead of ${pct(read.ahead.share)}`, read.ahead],
    ['close', `Close with ${pct(read.close.share)}`, read.close],
    ['behind', `Behind ${pct(read.behind.share)}`, read.behind],
  ].filter(([key, , part]) => part.share >= (key === 'close' ? 0.05 : 0.005));
  return `<div class="hand-read">
    <div class="hand-read-head">Your hand against ${safe(read.position)}’s range</div>
    <div class="hand-read-bar" aria-hidden="true">${['ahead', 'close', 'behind'].map((k) => `<i class="is-${k}" style="flex-grow:${(read[k].share * 1000).toFixed(0)}"></i>`).join('')}</div>
    <ul class="hand-read-rows">${rows.map(([key, title, part]) => `<li class="is-${key}"><b>${title}</b>${part.share > 0 && part.kinds.length ? `<span>${safe(kindsText(relativeKinds(part.kinds, key, read.heroKind)))}</span>` : ''}</li>`).join('')}</ul>
    ${read.perceived ? `<p class="hand-read-seen"><b>How ${safe(read.position)} sees you</b> ≈${read.perceived.combos} combos${read.perceived.kinds.length ? `, ${safe(kindsText(read.perceived.kinds))}` : ''}</p>` : ''}
  </div>`;
}

/** The one tested factor that moved the strategy most toward its leading action, if any did. */
function deciderBlock(factor, leader) {
  const ref = factor.lean.reference;
  const change = ref ? ref[0].toLowerCase() + ref.slice(1) : '';
  return `<div class="decider">
    <div class="decider-head">What decided it</div>
    <p><b>${safe(factor.label)}</b> <span class="decider-value">${safe(factor.value)}</span></p>
    <p>If we ${safe(change)}, ${safe(leader.label.toLowerCase())} is used ${safe(Math.round(factor.lean.delta))} points less often.</p>
  </div>`;
}

/**
 * The explanation under the verdict: the leading action, then what the hero's hand is up against
 * (when the opponent's range is known) and the one factor that decided it (when one did). These
 * replace generic pros and cons; an AI coach's own text, when configured, is still shown as-is.
 */
/** Exploitative adjustment card shown when facing a non-GTO opponent archetype (Nit, TAG, LAG, Station, Maniac). */
function exploitBlock(exploit, exploitActive = false) {
  if (!exploit) return '';
  return `<div class="exploit-callout ${exploit.flipped ? 'is-flipped' : ''} ${exploitActive ? 'is-active' : ''}">
    <div class="exploit-head">
      <strong>${safe(exploit.headline)}</strong>
      <button type="button" class="btn btn-ghost exploit-toggle-btn" data-command="toggle-exploit-mode" title="Switch between GTO baseline and Exploitative grading against ${safe(exploit.profileLabel)}">
        ${exploitActive ? 'Viewing Exploit · Switch to GTO' : `Grade vs ${safe(exploit.profileLabel)}`}
      </button>
    </div>
    <p>${safe(exploit.note)}</p>
  </div>`;
}

const REASON_TAG = { mixed: 'Mixed strategy', counterintuitive: 'Counterintuitive', range: 'Depends on their range' };

export function coachingPanel(result, status, { read = null, compact = false, reason = '', reasonFactor = '', insight = null } = {}) {
  const recommendation = leadingAction(result.actions);
  if (!recommendation) return '';
  // compact: a clear-cut spot (one action at 90%+). Only the range read; no counterfactuals or mix talk.
  const factor = compact ? null : decidingFactor(result.factors, recommendation.id);
  // With a deciding factor shown, drop the takeaway's sentences about the same comparisons.
  const takeaway = compact ? '' : factor
    ? (result.takeaway ?? '').split(/(?<=\.)\s+/).filter((s) => !/comparison/i.test(s)).join(' ')
    : result.takeaway;
  const exploitHtml = exploitBlock(result.exploit, result.exploitActive);
  const drivers = decisionFactors(result.factors, recommendation.id);
  // insight (insight.js): the plain-English write-up replaces the deciding-factor card and takeaway;
  // the range read bar stays under it as the picture of the same numbers.
  // With a write-up, its key line stays visible. The range bar, what drove it, and an exploit note
  // that did not change the play go behind its "Why?" with the rest of the reasons.
  const extra = `${result.exploit?.flipped ? '' : exploitHtml}${read ? readBlock(read) : ''}${drivers ? `<div class="coach-factors is-drivers"><div class="factor-heading">What drove it</div>${drivers}</div>` : ''}`;
  const insightBody = insight
    ? insight.html.replace('<!--more-->', extra).replace(/<details class="insight-more"><summary>Why\?<\/summary><div class="insight-more-body"><\/div><\/details>/, '')
    : '';
  const body = insight
    ? `<div class="action-reasons has-insight">${result.exploit?.flipped ? exploitHtml : ''}${insightBody}</div>`
    : status === 'ready' ? actionReasons(recommendation, result.takeaway) + exploitHtml
    : `<div class="action-reasons">
      <strong>${actionLabel(recommendation)}</strong>
      ${exploitHtml}
      ${read ? readBlock(read) : ''}
      ${factor ? deciderBlock(factor, recommendation) : ''}
      ${!read && !factor && !compact && recommendation.pro ? `<p>${safe(recommendation.pro)}</p>` : ''}
      ${compact && !read ? `<p>${safe(recommendation.label)} is the clear play here (${safe(recommendation.frequency)}%).</p>` : ''}
      ${takeaway ? `<p class="decision-takeaway">${safe(takeaway)}</p>` : ''}
    </div>`;
  return `<section class="panel coaching-panel" aria-labelledby="coach-title">
    <div class="panel-heading"><div class="panel-heading-label"><div><h2 id="coach-title">${safe(insight?.heading ?? 'Why this strategy')}</h2></div></div>${REASON_TAG[reason] || reasonFactor ? `<span class="coach-reason is-${reason}">${safe(REASON_TAG[reason] ?? `Key factor: ${reasonFactor}`)}</span>` : ''}${!insight && (status === 'ready' || status === 'loading') ? `<span class="coach-tag">${status === 'ready' ? 'AI coach' : 'Coaching…'}</span>` : ''}</div>
    <div class="coaching-body">
      ${status === 'error' ? '<p class="coach-error" role="status">Live coaching is unavailable. Showing the built-in analysis.</p>' : ''}
      ${body}
      ${insight && status === 'ready' && result.summary ? `<details class="coach-factors"><summary class="factor-heading">AI coach note</summary><p>${safe(result.summary)}</p></details>` : ''}
      ${drivers && !insight ? `<div class="coach-factors is-drivers"><div class="factor-heading">What drove it</div>${drivers}</div>` : ''}
    </div>
  </section>`;
}

function strategySource(result) {
  const meta = result.solverMeta;
  if (result.exploitActive) return `Exploit estimate vs ${result.exploit?.profileLabel ?? 'opponent profile'}`;
  if (result.solverOrigin === 'illustrative') return 'Illustrative strategy';
  const source = result.exact ? (meta?.algorithm === 'postflop-solver DCFR' && !meta.precomputed ? 'Live heads-up solve' : result.source)
    : meta?.algorithm === 'DCFR' ? (result.multiwayEstimate ? 'Multiway approximation' : 'DCFR subgame estimate')
      : meta?.algorithm === 'GTO-169-Chart' ? 'Preflop chart estimate' : result.source || 'Training estimate';
  return result.grouped || meta?.projectedWagers ? `${source} · Sizes grouped` : source;
}

export function solverConfidenceBadge(result, { includeSizing = false } = {}) {
  if (!result?.actions?.length || !result.confidence) return '';
  const decision = result.confidence;
  const sizing = includeSizing ? result.sizingMeta?.confidence : null;
  const bars = Math.min(decision.bars, sizing?.bars ?? decision.bars);
  return `<details class="solver-confidence" data-confidence="${bars}">
    <summary aria-label="Solver confidence, ${bars} of 3 bars">
      <span class="solver-confidence-bars" aria-hidden="true">${[1, 2, 3].map((level) => `<i class="${level <= bars ? 'filled' : ''}"></i>`).join('')}</span>
      <span>Solver confidence</span>
    </summary>
    <div class="solver-confidence-detail"><strong>${safe(strategySource(result))}</strong>
      <p>${safe(decision.reason)}</p>
      ${sizing ? `<p>${safe(sizing.reason)}</p>` : ''}
    </div>
  </details>`;
}

export function strategyStudy(spot, solver) {
  const hand = spot.heroCards.map((card) => `${card[0]}${suits[card[1]]}`).join(' ');
  return `<details class="strategy-study" data-study-spot="${safe(spot.id)}">
    <summary>Study ${safe(hand)} · ${safe(spot.stackDepth)} BB</summary>
    <div class="strategy-study-body">${strategyStudyContent(spot, solver)}</div>
  </details>`;
}

export function strategyStudyContent(spot, solver) {
  const result = calculateStrategy(spot, solver);
  return solverConfidenceBadge(result) + distributionPanel(result, null, '', { showEditor: false }) + coachingPanel(result, 'idle');
}

export function historyPanel(state) {
  return `<section class="panel history-panel"><div class="panel-heading"><div class="panel-heading-label"><span class="panel-icon">${icon('history', 17)}</span><div><h2>Hand History</h2><p>Action by street</p></div></div></div>
    <div class="history-list">${state.history?.length ? state.history.slice().reverse().map(item => `<div class="history-row"><span>${safe(titleCase(item.street))}</span><strong>${item.actor === 'dealer' ? 'Board' : item.actor === 'hero' ? 'Hero' : 'Villain'}</strong><span>${safe(item.label || titleCase(item.action))} ${item.size > 0 ? `· ${number(item.size)} BB` : ''}</span></div>`).join('') : '<p>Play an action to start the hand history.</p>'}</div>
  </section>`;
}
