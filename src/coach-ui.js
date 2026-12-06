/**
 * @module coach-ui
 * The Coach tab: a conversation first, with the player's game beside it.
 *
 * Pure HTML from the Coach profile (`coach-profile.js`) and the current lesson
 * (`coach-lessons.js`). Cards the lesson attaches to a message (a hand, the strategy mix, a range,
 * two hands compared, a slice of the decision map) are drawn inline in the chat. Controls use
 * `data-coach-*` attributes that `app.js` routes.
 */
import { GRAPH_NODES, GRAPH_STREETS } from './knowledge-graph.js';
import { rangeMatrix } from './game.js';
import { cardTiles } from './card-tiles.js';
import { LESSON_STAGES, lessonStage } from './coach-lessons.js';
import { actionTones, icon, safe } from './ui.js';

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
  const line = !total ? 'Lesson complete' : right === total ? 'Every read matched the strategy' : right ? `${right} of ${total} reads matched the strategy` : 'Tough one. Worth another pass soon';
  return `<div class="coach-card coach-summary"><div class="coach-summary-head"><b>${safe(card.title)}</b>${dots}</div><div class="coach-summary-line">${safe(line)}</div></div>`;
}

const CARDS = { hand: handCard, mix: mixCard, range: rangeCard, compare: compareCard, map: mapCard, summary: summaryCard };

function message(m, i) {
  if (m.from === 'you') return `<div class="coach-msg is-you" data-msg="${i}"><p>${safe(m.text)}</p></div>`;
  return `<div class="coach-msg is-coach" data-msg="${i}"><p>${tiles(m.text)}</p>${m.card && CARDS[m.card.type] ? CARDS[m.card.type](m.card) : ''}</div>`;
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

function gamePanel(profile, { topicsOpen = false, streak = null } = {}) {
  const s = profile.sample;
  const counts = [
    s.imported ? `${s.imported} imported ${s.imported === 1 ? 'hand' : 'hands'}` : '',
    s.simulated ? `${s.simulated} trainer ${s.simulated === 1 ? 'hand' : 'hands'}` : '',
    s.drills ? `${s.drills} graded ${s.drills === 1 ? 'decision' : 'decisions'}` : '',
  ].filter(Boolean);
  const leaks = profile.leaks.slice(0, 3);
  return `<aside class="coach-game" aria-label="Your game">
    <h2>Your game</h2>
    ${streakLine(streak)}
    <p class="coach-sample">${counts.length ? safe(counts.join(' · ')) : 'Nothing played yet. Play a few hands or import your history in Profile, and I will start from your own spots.'}</p>
    ${leaks.length ? `<h3>Working on</h3><ul class="coach-list coach-leaks">${leaks.map((l) => `<li><button type="button" class="coach-row" data-coach-topic="${safe(l.nodeId)}"><b>${safe(l.title)}</b><span>${safe(l.reasons[0].text)}</span></button></li>`).join('')}</ul>` : ''}
    ${profile.strengths.length ? `<h3>Doing well</h3><ul class="coach-list">${profile.strengths.slice(0, 3).map((st) => `<li class="coach-strength"><b>${safe(st.title)}</b>${st.text ? `<span>${safe(st.text)}</span>` : ''}</li>`).join('')}</ul>` : ''}
    ${profile.taught.length ? `<h3>Lesson plan</h3><ul class="coach-list coach-plan">${profile.taught.slice(0, 5).map((t) => `<li><button type="button" class="coach-row" data-coach-topic="${safe(t.nodeId)}"><b>${safe(t.title)}</b><span>${safe(date(t.ts))} · ${safe(t.after.n ? `in the strategy since: ${rateText(t.after)}${t.before.n ? ` (before: ${rateText(t.before)})` : ''}` : 'not played since')}</span></button></li>`).join('')}</ul>` : ''}
    ${topics(profile, topicsOpen)}
    <button type="button" class="coach-link" data-coach-command="full-map">${icon('graph', 15)} Open the full decision map</button>
    <p class="coach-privacy">Your hands stay on this device. The Coach's numbers come from RangeLab's solver and strategy engine.</p>
  </aside>`;
}

/**
 * The Coach tab.
 * @param {{ profile: object, lesson: object|null, topicsOpen?: boolean }} view
 */
export function renderCoach({ profile, lesson, topicsOpen = false, streak = null, canUndo = false }) {
  const msgs = lesson?.messages ?? [];
  const choices = lesson?.choices ?? [];
  const keys = choices.length <= 9;
  return `<div class="coach-page">
    <div class="room-header"><h1>Coach</h1>${lesson ? `<div class="heading-actions"><button type="button" class="button button-muted" data-coach-command="next">${icon('shuffle', 16)} Different lesson</button></div>` : ''}</div>
    <div class="coach-layout">
      <section class="coach-chat" aria-label="Lesson">
        ${lesson ? `<div class="coach-lesson-head"><div class="coach-lesson-title">${safe(lesson.title)}</div>${progress(lesson)}</div>` : ''}
        <div class="coach-thread" aria-live="polite">${msgs.map(message).join('')}</div>
        <div class="coach-dock">
          ${choices.length ? `<div class="coach-replies" role="group" aria-label="Replies">${choices.map((c, i) => `<button type="button" class="coach-reply${c.id === 'tell' || c.id === 'walk' || c.id === 'hint' || c.id === 'why' || c.id === 'show' ? ' is-quiet' : ''}" data-coach-choice="${safe(c.id)}">${keys ? `<kbd aria-hidden="true">${i + 1}</kbd>` : ''}${tiles(c.text)}</button>`).join('')}</div>` : ''}
          <form class="coach-input" data-coach-form autocomplete="off">
            ${canUndo ? `<button type="button" class="coach-undo" data-coach-command="undo" title="Take back your last answer" aria-label="Take back your last answer">${icon('undo', 16)}</button>` : ''}
            <input type="text" name="coach-text" maxlength="200" enterkeyhint="send" placeholder="${safe(placeholder(choices))}" aria-label="Message the Coach">
            <button type="submit" class="button button-primary">Send</button>
          </form>
        </div>
      </section>
      ${gamePanel(profile, { topicsOpen, streak })}
    </div>
  </div>`;
}
