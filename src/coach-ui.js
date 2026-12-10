/**
 * @module coach-ui
 * The Coach tab: the lesson's hand dealt on a poker table, with the Coach popping up over it in a
 * chat window. The player's game slides in from the side, and the chat folds down to a bubble.
 *
 * Pure HTML from the Coach profile (`coach-profile.js`) and the current lesson
 * (`coach-lessons.js`). Cards the lesson attaches to a message (a hand, the strategy mix, a range,
 * two hands compared, a slice of the decision map) are drawn inline in the chat. Controls use
 * `data-coach-*` attributes that `app.js` routes.
 */
import { GRAPH_NODES, GRAPH_STREETS } from './knowledge-graph.js';
import { positionsFor, rangeMatrix } from './game.js';
import { card as tableCard } from './table.js';
import { cardTiles } from './card-tiles.js';
import { LESSON_STAGES, lessonStage } from './coach-lessons.js';
import { actionTones, icon, safe } from './ui.js';

const plain = (text = '') => String(text).replace(/\s+/g, ' ').trim();
const typing = (i) => `<div class="coach-msg is-coach is-typing" data-msg="${i}" aria-label="The Coach is thinking"><span></span><span></span><span></span></div>`;
const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };
const cardText = (c) => `${c[0] === 'T' ? '10' : c[0]}${SUIT[c[1]] ?? ''}`;
const tiles = (text) => cardTiles(safe(text));
const date = (ts) => (ts ? new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '');
const toneOf = (id) => actionTones[id] ?? (id.startsWith('bet') ? 'sky' : 'slate');

function handCard(card) {
  const hand = (card.heroCards ?? []).map(cardText).join(' ');
  const board = (card.board ?? []).map(cardText).join(' ');
  const price = card.toCall > 0 ? `${card.toCall} BB to call into ${card.pot} BB` : `Pot ${card.pot} BB`;
  return `<div class="coach-card coach-hand">
    <div class="coach-hand-row"><span class="coach-label">${safe(card.hero)}</span><span class="coach-cards">${tiles(hand)}</span></div>
    ${board ? `<div class="coach-hand-row"><span class="coach-label">Board</span><span class="coach-cards">${tiles(board)}</span></div>` : ''}
    <div class="coach-hand-meta">${card.line ? `${safe(card.line[0].toUpperCase() + card.line.slice(1))} · ` : ''}${safe(price)}</div>
  </div>`;
}

function sourceLine(card) {
  const bars = card.bars ? ` · confidence ${'●'.repeat(card.bars)}${'○'.repeat(Math.max(0, 3 - card.bars))}` : '';
  return `<div class="coach-source">${safe(card.exact ? `Solver: ${card.source}` : card.source)}${bars}</div>`;
}

function mixCard(card) {
  const shown = card.mix.filter((a) => a.frequency >= 1);
  return `<div class="coach-card coach-mix" role="img" aria-label="${safe(shown.map((a) => `${a.label} ${a.frequency}%`).join(', '))}">
    <div class="coach-mix-bar">${shown.map((a) => `<span class="tone-${toneOf(a.id)}" style="flex:${a.frequency}"></span>`).join('')}</div>
    <ul class="coach-mix-legend">${shown.map((a) => `<li><i class="tone-${toneOf(a.id)}"></i>${safe(a.label)} <b>${a.frequency}%</b>${Number.isFinite(a.ev) ? ` <small>EV ${a.ev > 0 ? '+' : ''}${a.ev}</small>` : ''}</li>`).join('')}</ul>
    ${sourceLine(card)}
  </div>`;
}

function rangeCard(card) {
  const spot = card.spot;
  const weights = spot.opponentRangeWeights && Object.keys(spot.opponentRangeWeights).length ? spot.opponentRangeWeights : null;
  const rows = rangeMatrix(weights ?? spot.opponentRange ?? 'balanced', spot.opponentPosition, {}, spot.players ?? 6);
  const cells = rows.flat().map(({ hand, weight }) => {
    const w = weights ? (weights[hand] ?? 0) : weight;
    return `<span class="${hand === card.mark ? 'is-mark' : ''}" style="--w:${Math.round(w * 100) / 100}" title="${safe(hand)}">${safe(hand)}</span>`;
  }).join('');
  return `<details class="coach-card coach-range"><summary class="coach-range-title">Show ${safe(card.title)} <small>your hand outlined</small></summary><div class="coach-grid13">${cells}</div></details>`;
}

function compareCard(card) {
  return `<div class="coach-card coach-compare">${card.rows.map((row) => `<div class="coach-compare-row">
    <span class="coach-cards">${tiles(row.hand)}</span>
    <span class="coach-compare-bar"><span style="width:${row.rate}%"></span></span>
    <b>${row.rate}%</b>
  </div>`).join('')}<div class="coach-source">How often the strategy ${safe(card.verb)}</div></div>`;
}

function mapCard(card) {
  const node = (n, focus = false) => `<button type="button" class="coach-map-node is-${safe(n.status)}${focus ? ' is-focus' : ''}" data-coach-topic="${safe(n.id)}">${safe(n.title)}</button>`;
  const col = (list) => (list.length ? `<div class="coach-map-col">${list.map((n) => node(n)).join('')}</div>` : '');
  return `<div class="coach-card coach-map">
    ${col(card.before)}${card.before.length ? '<span class="coach-map-arrow" aria-hidden="true">→</span>' : ''}
    <div class="coach-map-col">${node(card.focus, true)}</div>
    ${card.after.length ? '<span class="coach-map-arrow" aria-hidden="true">→</span>' : ''}${col(card.after)}
    <button type="button" class="coach-link" data-coach-command="full-map">Open the full map</button>
  </div>`;
}

function summaryCard(card) {
  const { right = 0, total = 0 } = card.reads ?? {};
  const dots = total ? `<span class="coach-reads" aria-label="${right} of ${total} reads matched the strategy">${'<i class="is-hit"></i>'.repeat(right)}${'<i></i>'.repeat(total - right)}</span>` : '';
  const line = !total ? 'Answers shown, no reads this time' : right === total ? 'Every read matched the strategy' : right ? `${right} of ${total} reads matched the strategy` : 'Tough one. Worth another pass soon';
  return `<div class="coach-card coach-summary"><div class="coach-summary-head"><b>${safe(card.title)}</b>${dots}</div><div class="coach-summary-line">${safe(line)}</div></div>`;
}

const CARDS = { hand: handCard, mix: mixCard, range: rangeCard, compare: compareCard, map: mapCard, summary: summaryCard };

function message(m, i) {
  if (m.from === 'you') return `<div class="coach-msg is-you" data-msg="${i}"><p>${safe(m.text)}</p>${m.meant ? `<small class="coach-meant">Read as: ${tiles(m.meant)}</small>` : ''}</div>`;
  return `<div class="coach-msg is-coach" data-msg="${i}"><p>${tiles(m.text)}</p>${m.card && CARDS[m.card.type] ? CARDS[m.card.type](m.card) : ''}</div>`;
}

// ---------------------------------------------------------------------------------------------
// One message at a time. The Coach's reply to each answer is split into short pages, shown one
// after another, so nothing ever needs scrolling. The hand itself is on the table, so a hand card
// in a message is left off the page.
// ---------------------------------------------------------------------------------------------
const PAGE_TEXT = 260;
const textLength = (page) => page.reduce((n, x) => n + plain(x.m.text).length, 0);
const cardOf = (m) => (m.card && m.card.type !== 'hand' && CARDS[m.card.type] ? m.card : null);

/** The player's last words and the Coach's reply to them, in pages of at most one card. */
export function coachPages(messages = []) {
  let start = 0;
  for (let i = messages.length - 1; i >= 0; i -= 1) if (messages[i].from === 'you') { start = i + 1; break; }
  // Grouped from the end, so the question the player answers next shares its page with what
  // leads up to it, and leftovers come first.
  const pages = [];
  for (let i = messages.length - 1; i >= start; i -= 1) {
    const m = messages[i];
    const page = pages[0];
    const carded = page && page.some((x) => cardOf(x.m));
    const joins = page && !(cardOf(m) && carded)
      && textLength(page) + plain(m.text).length <= (cardOf(m) || carded ? PAGE_TEXT * 0.75 : PAGE_TEXT);
    if (joins) page.unshift({ m, i });
    else pages.unshift([{ m, i }]);
  }
  return { you: start > 0 ? messages[start - 1] : null, pages };
}

function pageMessage({ m, i }) {
  const card = cardOf(m);
  return `<div class="coach-msg is-coach" data-msg="${i}"><p>${tiles(m.text)}</p>${card ? CARDS[card.type](card) : ''}</div>`;
}

function progress(lesson) {
  const done = lessonStage(lesson);
  return `<ol class="coach-progress" aria-label="Lesson progress: ${done} of ${LESSON_STAGES.length} parts done">${LESSON_STAGES.map((label, i) => `<li class="${i < done ? 'is-done' : i === done ? 'is-now' : ''}"><span>${safe(label)}</span></li>`).join('')}</ol>`;
}

/** What the text box suggests for the question on screen. */
function placeholder(choices) {
  const ids = choices.map((c) => c.id);
  if (ids.includes('low')) return 'Type a percentage, or "hint"';
  if (ids.some((id) => id.startsWith('act:'))) return 'Type your play: fold, call, raise…';
  if (ids.includes('more')) return 'Type more, less or same';
  if (ids.includes('me')) return 'Type me or them';
  if (ids.some((id) => id.startsWith('thought:'))) return 'Or say it in a few words';
  return 'Type a reply, or ask for a topic';
}

function streakLine(streak) {
  if (!streak?.total) return '';
  const parts = [
    streak.days > 1 ? `${streak.days}-day streak` : streak.today ? 'Studied today' : '',
    `${streak.week} ${streak.week === 1 ? 'lesson' : 'lessons'} this week`,
  ].filter(Boolean);
  return `<p class="coach-streak">${icon('flame', 14)}${safe(parts.join(' · '))}</p>`;
}

function topics(profile, open) {
  const status = new Map(profile.nodes.map((n) => [n.id, n]));
  const leak = new Set(profile.leaks.map((l) => l.nodeId));
  return `<details class="coach-topics"${open ? ' open' : ''}>
    <summary>All topics</summary>
    ${GRAPH_STREETS.map((street) => `<div class="coach-topic-group"><h4>${safe(street.label)}</h4>${GRAPH_NODES.filter((n) => n.street === street.id).map((n) => {
      const s = status.get(n.id);
      const tag = leak.has(n.id) ? '<i class="coach-dot is-leak" title="Leak"></i>' : s?.lastTaught ? '<i class="coach-dot is-taught" title="Studied"></i>' : '';
      return `<button type="button" class="coach-topic" data-coach-topic="${safe(n.id)}">${tag}${safe(n.title)}</button>`;
    }).join('')}</div>`).join('')}
  </details>`;
}

function rateText(r) {
  return `${r.accuracy}% of ${r.n}`;
}

/** The Coach's voice picker: the scripted words, or Chrome's on-device model when it is there. */
function voicePicker(voice) {
  if (!voice || voice.status === 'unavailable') return '';
  const ai = voice.id === 'chrome';
  const note = voice.status === 'downloading' ? `Downloading the on-device model${voice.progress != null ? ` (${voice.progress}%)` : ''}…`
    : voice.status === 'downloadable' && !ai ? 'Chrome downloads its model (a few GB) the first time.'
      : ai ? 'Typed replies the Coach can\'t match go to the model on this device. It can answer and pick replies, never grade or add numbers.'
        : 'The Coach answers from its script.';
  return `<h3>Coach voice</h3>
    <div class="coach-voice" role="radiogroup" aria-label="Coach voice">
      <button type="button" role="radio" aria-checked="${!ai}" class="coach-voice-option${ai ? '' : ' is-on'}" data-coach-voice="scripted">Scripted</button>
      <button type="button" role="radio" aria-checked="${ai}" class="coach-voice-option${ai ? ' is-on' : ''}" data-coach-voice="chrome">${icon('spark', 14)} On-device AI</button>
    </div>
    <p class="coach-voice-note">${safe(note)}</p>`;
}

function gamePanel(profile, { topicsOpen = false, streak = null, voice = null } = {}) {
  const s = profile.sample;
  const counts = [
    s.imported ? `${s.imported} imported ${s.imported === 1 ? 'hand' : 'hands'}` : '',
    s.simulated ? `${s.simulated} trainer ${s.simulated === 1 ? 'hand' : 'hands'}` : '',
    s.drills ? `${s.drills} graded ${s.drills === 1 ? 'decision' : 'decisions'}` : '',
  ].filter(Boolean);
  const leaks = profile.leaks.slice(0, 3);
  return `<aside class="coach-game" id="coach-game" aria-label="Your game">
    <div class="coach-game-head"><h2>Your game</h2><button type="button" class="coach-icon-button" data-coach-command="game" aria-label="Close your game" title="Close">${icon('close', 16)}</button></div>
    ${streakLine(streak)}
    <p class="coach-sample">${counts.length ? safe(counts.join(' · ')) : 'Nothing played yet. Play a few hands or import your history in Profile, and I will start from your own spots.'}</p>
    ${leaks.length ? `<h3>Working on</h3><ul class="coach-list coach-leaks">${leaks.map((l) => `<li><button type="button" class="coach-row" data-coach-topic="${safe(l.nodeId)}"><b>${safe(l.title)}</b><span>${safe(l.reasons[0].text)}</span></button></li>`).join('')}</ul>` : ''}
    ${profile.strengths.length ? `<h3>Doing well</h3><ul class="coach-list">${profile.strengths.slice(0, 3).map((st) => `<li class="coach-strength"><b>${safe(st.title)}</b>${st.text ? `<span>${safe(st.text)}</span>` : ''}</li>`).join('')}</ul>` : ''}
    ${profile.taught.length ? `<h3>Lesson plan</h3><ul class="coach-list coach-plan">${profile.taught.slice(0, 5).map((t) => `<li><button type="button" class="coach-row" data-coach-topic="${safe(t.nodeId)}"><b>${safe(t.title)}</b><span>${safe(date(t.ts))} · ${safe(t.after.n ? `in the strategy since: ${rateText(t.after)}${t.before.n ? ` (before: ${rateText(t.before)})` : ''}` : 'not played since')}</span></button></li>`).join('')}</ul>` : ''}
    ${!leaks.length && !profile.taught.length ? `<h3>Start here</h3><ul class="coach-list coach-plan">${GRAPH_NODES.filter((n) => n.street === 'preflop').slice(0, 3).map((n) => `<li><button type="button" class="coach-row" data-coach-topic="${safe(n.id)}"><b>${safe(n.title)}</b><span>A good first lesson</span></button></li>`).join('')}</ul>` : ''}
    ${topics(profile, topicsOpen)}
    ${voicePicker(voice)}
    <button type="button" class="coach-link" data-coach-command="full-map">${icon('graph', 15)} Open the full decision map</button>
    <p class="coach-privacy">Your hands stay on this device. The Coach's numbers come from RangeLab's solver and strategy engine.</p>
  </aside>`;
}

/** The Coach: a purple poker chip with gold inserts, a dealer's visor and a knowing smirk. */
export function coachAvatar(size = 48, { mood = '' } = {}) {
  return `<span class="coach-avatar${mood ? ` is-${mood}` : ''}" style="--size:${size}px" aria-hidden="true"><svg viewBox="0 0 64 64" width="${size}" height="${size}">
    <defs>
      <linearGradient id="coach-chip" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a77bff"/><stop offset=".55" stop-color="#7140e0"/><stop offset="1" stop-color="#4a23a6"/></linearGradient>
      <radialGradient id="coach-face" cx=".4" cy=".35" r=".75"><stop offset="0" stop-color="#fbf8ff"/><stop offset="1" stop-color="#e4dafb"/></radialGradient>
    </defs>
    <circle cx="33.5" cy="36" r="27" fill="#2c1460"/>
    <circle cx="32" cy="34" r="27" fill="url(#coach-chip)"/>
    <circle cx="32" cy="34" r="23.2" fill="none" stroke="#f3cf6b" stroke-width="5.6" stroke-dasharray="6.6 8.97" transform="rotate(-8 32 34)"/>
    <circle cx="32" cy="34" r="27" fill="none" stroke="#ffffff" stroke-opacity=".22" stroke-width="1"/>
    <circle cx="32" cy="34" r="17.6" fill="url(#coach-face)"/>
    <circle cx="32" cy="34" r="15.6" fill="none" stroke="#b79cff" stroke-width="1.2" stroke-dasharray="2.2 2.2"/>
    <path d="M22.4 29.6q3.4-2.6 6.6-.6" fill="none" stroke="#24123f" stroke-width="2" stroke-linecap="round"/>
    <path d="M35.6 30.2q3.2-1 6 .8" fill="none" stroke="#24123f" stroke-width="2" stroke-linecap="round"/>
    <g class="coach-eyes">
      <path d="M23 35.2q2.8-2.4 5.6 0q-2.8 2.6-5.6 0Z" fill="#24123f"/>
      <path d="M36 35.2q2.8-2.4 5.6 0q-2.8 2.6-5.6 0Z" fill="#24123f"/>
      <circle cx="26.6" cy="34.6" r=".8" fill="#fff"/><circle cx="39.6" cy="34.6" r=".8" fill="#fff"/>
    </g>
    <path class="coach-mouth" d="M26.5 42.2q5.5 2.6 11-1.6" fill="none" stroke="#24123f" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M6.5 22.5q24-19 50.5-1.2l-2.6 4.6q-22-13.4-45 .8Z" fill="#1d7a52" transform="rotate(-9 32 20)"/>
    <path d="M9 26.3q22-14 45-.6" fill="none" stroke="#0c3f2a" stroke-width="2.2" transform="rotate(-9 32 20)"/>
    <path d="M8 22.6q23-17 48.4-1.4" fill="none" stroke="#f3cf6b" stroke-width="1.1" transform="rotate(-9 32 20)"/>
    <path class="coach-glint" d="M52 8l1.2 3 3 1.2-3 1.2-1.2 3-1.2-3-3-1.2 3-1.2Z" fill="#f3cf6b"/>
  </svg></span>`;
}

const SEAT = (i, n) => {
  const angle = Math.PI / 2 + (i * 2 * Math.PI) / n;
  return { x: 50 + 43 * Math.cos(angle), y: 50 + 41 * Math.sin(angle) };
};

/** The newest hand the lesson is talking about, dealt on a felt behind the chat. */
function tableScene(lesson, upto = Infinity) {
  const hand = [...(lesson?.messages ?? [])].slice(0, upto + 1).reverse().find((m) => m.card?.type === 'hand')?.card;
  const spot = lesson?.spot ?? {};
  const heroCards = hand?.heroCards ?? spot.heroCards ?? [];
  const board = hand?.board ?? spot.board ?? [];
  const hero = hand?.hero ?? spot.heroPosition;
  const villain = hand?.opponent ?? spot.opponentPosition;
  const order = positionsFor(spot.players ?? 6);
  const from = Math.max(0, order.indexOf(hero));
  const seats = [...order.slice(from), ...order.slice(0, from)];
  const pot = hand?.pot ?? lesson?.facts?.pot;
  return `<div class="coach-table">
    <div class="rail"><div class="felt"><div class="felt-ring"></div></div></div>
    ${seats.map((pos, i) => {
      const { x, y } = SEAT(i, seats.length);
      const role = pos === hero ? 'is-hero' : pos === villain ? 'is-villain' : '';
      return `<div class="coach-seat ${role}" style="left:${x.toFixed(1)}%;top:${y.toFixed(1)}%">
        ${pos === hero ? `<span class="coach-seat-cards">${heroCards.map((c) => tableCard(c, { size: 'md' })).join('')}</span>` : pos === villain ? `<span class="coach-seat-cards">${tableCard(null, { size: 'sm', hidden: true })}${tableCard(null, { size: 'sm', hidden: true })}</span>` : ''}
        <span class="coach-seat-plate">${safe(pos)}${pos === hero ? ' <small>You</small>' : ''}</span>
      </div>`;
    }).join('')}
    <div class="coach-table-center">
      ${Number.isFinite(pot) ? `<span class="coach-pot">Pot <b>${safe(String(pot))} BB</b></span>` : ''}
      <span class="coach-board">${Array.from({ length: 5 }, (_, i) => tableCard(board[i], { size: 'board' })).join('')}</span>
    </div>
  </div>`;
}


/** The folded-down Coach: its face and the last thing it said, to tap back into the lesson. */
function coachBubble(lesson) {
  const last = [...(lesson?.messages ?? [])].reverse().find((m) => m.from !== 'you');
  const text = plain(last?.text);
  const short = text.length > 90 ? `${text.slice(0, 88).replace(/\s+\S*$/, '')}…` : text;
  return `<button type="button" class="coach-fab" data-coach-command="open" aria-label="Open the Coach">
    ${coachAvatar(58)}
    <span class="coach-fab-bubble"><b>Coach</b><span>${safe(short || 'Ready when you are.')}</span></span>
  </button>`;
}

/**
 * The Coach tab.
 * @param {{ profile: object, lesson: object|null, topicsOpen?: boolean, gameOpen?: boolean, minimized?: boolean }} view
 */
export function renderCoach({ profile, lesson, topicsOpen = false, streak = null, canUndo = false, gameOpen = false, minimized = false, thinking = false, mood = '', voice = null, page = 0, transcript = false }) {
  const msgs = lesson?.messages ?? [];
  const { you, pages } = coachPages(msgs);
  const at = Math.max(0, Math.min(page, pages.length - 1));
  const more = !transcript && !thinking && at < pages.length - 1;
  const choices = more ? [] : lesson?.choices ?? [];
  const shown = pages[at] ?? [];
  const upto = transcript || !shown.length ? Infinity : shown.at(-1).i;
  const keys = choices.length <= 9;
  const leaks = profile.leaks.length;
  const done = lesson?.step === 'done';
  return `<div class="coach-scene${gameOpen ? ' is-game-open' : ''}${minimized ? ' is-minimized' : ''}">
    <div class="coach-stage" aria-hidden="true">${tableScene(lesson, upto)}</div>
    <h1 class="coach-scene-title">Coach</h1>
    ${gamePanel(profile, { topicsOpen, streak, voice })}
    ${minimized ? coachBubble(lesson) : `<section class="coach-pop" aria-label="Coach lesson">
      <header class="coach-pop-head">
        ${coachAvatar(52, { mood: thinking ? 'thinking' : mood || (done ? 'happy' : '') })}
        <div class="coach-pop-id"><b>Coach</b><span class="coach-pop-status"><i aria-hidden="true"></i>${thinking ? 'Thinking…' : safe(lesson?.title ?? 'Your poker coach')}${voice?.id === 'chrome' && !thinking ? ' <em class="coach-ai-tag">AI</em>' : ''}</span></div>
        <div class="coach-pop-actions">
          <button type="button" class="coach-icon-button${gameOpen ? ' is-on' : ''}" data-coach-command="game" aria-expanded="${gameOpen}" aria-controls="coach-game" title="Your game">${icon('user', 17)}${leaks ? `<span class="coach-badge" aria-label="${leaks} ${leaks === 1 ? 'leak' : 'leaks'}">${leaks}</span>` : ''}<span class="sr-only">Your game</span></button>
          ${lesson ? `<button type="button" class="coach-icon-button${transcript ? ' is-on' : ''}" data-coach-command="transcript" aria-pressed="${transcript}" title="${transcript ? 'Back to one message at a time' : 'Whole conversation'}" aria-label="Whole conversation">${icon('history', 17)}</button>` : ''}
          ${lesson ? `<button type="button" class="coach-icon-button" data-coach-command="next" title="Different lesson" aria-label="Different lesson">${icon('shuffle', 17)}</button>` : ''}
          <button type="button" class="coach-icon-button" data-coach-command="minimize" title="Fold the Coach down" aria-label="Fold the Coach down">${icon('down', 17)}</button>
        </div>
      </header>
      ${lesson ? progress(lesson) : ''}
      ${transcript
    ? `<div class="coach-thread" aria-live="polite" aria-busy="${thinking}">${msgs.map(message).join('')}${thinking ? typing(msgs.length) : ''}</div>`
    : `<div class="coach-thread is-single" aria-live="polite" aria-busy="${thinking}">
        ${you || at > 0 ? `<div class="coach-page-top">
          ${at > 0 && !thinking ? `<button type="button" class="coach-page-back is-inline" data-coach-command="page-prev" aria-label="Previous message">${icon('chevron', 14)} Back</button>` : '<span></span>'}
          ${you ? `<div class="coach-echo"><span>You</span> ${safe(you.text)}${you.meant ? ` <small class="coach-meant">Read as: ${tiles(you.meant)}</small>` : ''}</div>` : ''}
        </div>` : ''}
        ${thinking ? typing(msgs.length) : `<div class="coach-page" data-page="${at}">${shown.map(pageMessage).join('')}</div>`}
      </div>`}
      ${more ? `<div class="coach-dock coach-pager">
        <span class="coach-dots" aria-label="Message ${at + 1} of ${pages.length}">${pages.map((_, i) => `<i class="${i === at ? 'is-now' : i < at ? 'is-done' : ''}"></i>`).join('')}</span>
        <button type="button" class="coach-next" data-coach-command="page-next">Next <kbd aria-hidden="true">↵</kbd></button>
      </div>` : `<div class="coach-dock${thinking ? ' is-busy' : ''}">
        ${choices.length ? `<div class="coach-replies" role="group" aria-label="Replies">${choices.map((c, i) => `<button type="button" class="coach-reply${c.id === 'tell' || c.id === 'walk' || c.id === 'hint' || c.id === 'why' || c.id === 'show' ? ' is-quiet' : ''}" data-coach-choice="${safe(c.id)}">${keys ? `<kbd aria-hidden="true">${i + 1}</kbd>` : ''}${tiles(c.text)}</button>`).join('')}</div>` : ''}
        <form class="coach-input" data-coach-form autocomplete="off">
          ${canUndo ? `<button type="button" class="coach-undo" data-coach-command="undo" title="Take back your last answer" aria-label="Take back your last answer">${icon('undo', 16)}</button>` : ''}
          <input type="text" name="coach-text" maxlength="200" enterkeyhint="send" placeholder="${safe(placeholder(choices))}" aria-label="Message the Coach">
          <button type="submit" class="coach-send" data-coach-send aria-label="Send">${icon('send', 18)}</button>
        </form>
      </div>`}
    </section>`}
  </div>`;
}
