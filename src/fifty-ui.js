/**
 * @module fifty-ui
 * The 50/50 tab: two poker tables side by side (stacked on phones) that differ in one detail.
 * Each table offers the same two plays and is answered on its own: half the time the right play is
 * the same at both. Once both tables have a pick, both reveal the solver's answer. No instructions on screen: the two tables,
 * the one detail that glows, and the two buttons under each are the whole interface.
 */
import { positionsFor } from './ranges.js';
import { card as tableCard } from './table.js';
import { icon, safe } from './ui.js';

const SEAT = (i, n) => {
  const angle = Math.PI / 2 + (i * 2 * Math.PI) / n;
  return { x: 50 + 44 * Math.cos(angle), y: 50 + 40 * Math.sin(angle) };
};
const amount = (n) => String(Math.round(n * 100) / 100);
const TONE = { fold: 'fold', check: 'check', call: 'call', raise: 'raise', bet: 'raise', 'all-in': 'jam' };

/** Chips in front of each seat: the blinds, the opener's bet, any 3-bet and the hero's own chips. */
function seatChips(spot) {
  const chips = new Map();
  const hero = spot.heroPosition;
  const villain = spot.opponentPosition;
  const invested = Math.max(0, (spot.stackDepth ?? 100) - (spot.effectiveStack ?? spot.stackDepth ?? 100));
  if (spot.spotType === 'rfi') {
    chips.set('SB', 0.5);
    chips.set('BB', 1);
    return chips;
  }
  const facing = (spot.toCall ?? 0) + invested;
  if (spot.spotType === 'blind-defense' && hero !== 'SB' && villain !== 'SB') chips.set('SB', 0.5);
  if (hero === 'BB' || hero === 'SB') chips.set(hero, invested || (hero === 'BB' ? 1 : 0.5));
  else if (invested) chips.set(hero, invested);
  chips.set(villain, facing);
  if (spot.spotType === 'three-bet' && villain !== 'BB' && hero !== 'BB') { chips.set('SB', 0.5); chips.set('BB', 1); }
  return chips;
}

function table(t, i, deal, view) {
  const { spot } = t;
  const order = positionsFor(spot.players ?? 6);
  const from = Math.max(0, order.indexOf(spot.heroPosition));
  const seats = [...order.slice(from), ...order.slice(0, from)];
  const chips = seatChips(spot);
  const change = deal.change ?? {};
  const answered = isAnswered(view.picks);
  const picked = view.picks?.[i] ?? null;
  const right = answered && picked === t.family;
  const glowSeat = (pos) => (change.kind === 'hero-seat' && pos === spot.heroPosition) || (change.kind === 'opener-seat' && pos === spot.opponentPosition);
  const heroCards = spot.heroCards.map((c, k) => tableCard(c, { size: 'md', extra: change.kind === 'hand' && change.cards?.includes(k) ? 'ff-diff' : '' })).join('');
  const buttons = deal.plays.map((fam) => {
    const state = !answered ? '' : fam === t.family ? ' is-answer' : fam === picked ? ' is-wrong' : ' is-dim';
    const mine = fam === picked ? ' is-picked' : '';
    return `<button type="button" class="ff-play ff-tone-${TONE[fam] ?? 'call'}${state}${mine}" data-fifty-pick="${i}" data-fifty-play="${safe(fam)}" aria-pressed="${fam === picked}" ${answered ? 'disabled' : ''}
      aria-label="${safe(deal.labels[fam])} at table ${i + 1}">${safe(deal.labels[fam])}${answered && fam === t.family ? ` <small>${Math.round(t.rate)}%</small>` : ''}</button>`;
  }).join('');
  return `<section class="ff-side${answered ? (right ? ' is-right' : ' is-miss') : picked ? ' is-chosen' : ''}" aria-label="Table ${i + 1}">
    <div class="ff-table">
      <div class="rail"><div class="felt"><div class="felt-ring"></div></div></div>
      ${seats.map((pos, k) => {
        const { x, y } = SEAT(k, seats.length);
        const role = pos === spot.heroPosition ? 'is-hero' : pos === spot.opponentPosition ? 'is-villain' : '';
        const chip = chips.get(pos);
        return `<div class="ff-seat ${role}${glowSeat(pos) ? ' ff-diff' : ''}" style="left:${x.toFixed(1)}%;top:${y.toFixed(1)}%">
          ${pos === spot.heroPosition ? `<span class="ff-cards">${heroCards}</span>` : ''}
          <span class="ff-plate">${safe(pos)}</span>
          ${chip ? `<span class="ff-chip">${amount(chip)}</span>` : ''}
        </div>`;
      }).join('')}
      <div class="ff-center"><span class="ff-pot">${amount(spot.pot)}</span></div>
      ${answered ? `<span class="ff-mark" aria-label="${right ? 'Right' : 'Wrong'}">${icon(right ? 'check' : 'close', 22)}</span>` : ''}
    </div>
    <div class="ff-plays" role="group">${buttons}</div>
  </section>`;
}

const isAnswered = (picks) => Boolean(picks?.length === 2 && picks.every(Boolean));

/** The whole tab. `view`: { deal, picks, score: { right, played, streak, best }, stackDepth, loading }. */
export function renderFifty(view) {
  const { deal, score = {}, stackDepth = 100 } = view;
  const answered = isAnswered(view.picks);
  const head = `<header class="ff-head">
    <h1>50/50</h1>
    <div class="ff-score" aria-label="Score">
      <span class="ff-stack" title="Stack depth">${amount(stackDepth)} BB</span>
      <span class="ff-tally" title="Right / played">${icon('check', 14)} ${score.right ?? 0}<small>/${score.played ?? 0}</small></span>
      ${score.streak ? `<span class="ff-streak" title="Streak">🔥 ${score.streak}</span>` : ''}
    </div>
  </header>`;
  if (!deal) {
    return `<div class="ff-page">${head}<div class="ff-empty" role="status">${view.loading ? '<span class="ff-spinner" aria-label="Dealing"></span>'
      : `<button type="button" class="ff-next" data-command="fifty-next">${icon('shuffle', 16)} Deal</button>`}</div></div>`;
  }
  return `<div class="ff-page${answered ? ' is-answered' : ''}">
    ${head}
    <div class="ff-split">
      ${table(deal.tables[0], 0, deal, view)}
      <div class="ff-vs"${answered ? '' : ' aria-hidden="true"'}>${answered
        ? `<button type="button" class="ff-next" data-command="fifty-next" aria-label="Next pair">${icon('shuffle', 18)}</button>`
        : '<span>vs</span>'}</div>
      ${table(deal.tables[1], 1, deal, view)}
    </div>
  </div>`;
}
