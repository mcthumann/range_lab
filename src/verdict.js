// Verdict visuals shown after each graded decision: the burst over the felt and the compact
// result card under the action buttons. Pure functions from a grade() result to HTML.
import { actionIds, actionLabel, actionTones, safe } from './ui.js';

export const VERDICT_WORD = { good: 'Correct', mixed: 'Defensible', miss: 'Poor choice' };

const GLYPH = {
  good: '<path pathLength="1" d="M14 25.5 21.5 33 35 17"/>',
  mixed: '<path pathLength="1" d="M14 21c3.5-3 6.5-3 10 0s6.5 3 10 0M14 29c3.5-3 6.5-3 10 0s6.5 3 10 0"/>',
  miss: '<path pathLength="1" d="m16 16 16 16M32 16 16 32"/>',
};

/** Round emblem whose ring and glyph draw themselves in. */
export function emblem(tone, size = 48) {
  return `<svg class="v-emblem v-${tone}" width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true">
    <circle class="v-disc" cx="24" cy="24" r="21"/>
    <circle class="v-ring" cx="24" cy="24" r="21" pathLength="1"/>
    <g class="v-glyph">${GLYPH[tone] ?? GLYPH.mixed}</g>
  </svg>`;
}

const CONFETTI = ['#8ff0c0', '#a88cff', '#ffd27a', '#7cc8ff', '#ffffff', '#ff9fb4'];

/**
 * Burst over the felt. f is the grade() result.
 * Correct: emblem, confetti, combo count. Defensible: emblem and a softer pulse.
 * Poor: emblem shakes, and a streak you just lost is shown struck out.
 */
export function verdictBurst(f) {
  if (!f) return '';
  const { tone, streak = 0, lostStreak = 0, newBest = false } = f;
  const confetti = tone === 'good'
    ? `<span class="v-confetti">${Array.from({ length: 16 }, (_, i) => {
      const angle = (i / 16) * 360 + (i % 2 ? 9 : -9);
      const dist = 70 + (i % 4) * 22;
      return `<i style="--a:${angle}deg;--r:${dist}px;--c:${CONFETTI[i % CONFETTI.length]};--d:${(i % 5) * 25}ms;--s:${i % 3 ? 1 : 1.5}"></i>`;
    }).join('')}</span>` : '';
  let chip = '';
  if (tone !== 'miss' && newBest && streak >= 3) chip = `<span class="v-chip v-chip-best">Best ${streak}</span>`;
  else if (tone !== 'miss' && streak > 1) chip = `<span class="v-chip ${streak >= 5 ? 'v-chip-fire' : ''}">×${streak}</span>`;
  else if (tone === 'miss' && lostStreak > 1) chip = `<span class="v-chip v-chip-lost"><s>×${lostStreak}</s></span>`;
  return `<div class="v-burst v-burst-${tone} ${streak >= 5 && tone !== 'miss' ? 'is-fire' : ''}" aria-hidden="true">
    ${confetti}
    <span class="v-halo"></span>
    ${emblem(tone, 84)}
    <strong class="v-word">${VERDICT_WORD[tone]}</strong>
    ${chip}
  </div>`;
}

/** Last decisions as a row of coloured pips, newest on the right. */
export function trail(history = [], max = 12) {
  const recent = history.slice(-max);
  if (!recent.length) return '';
  return `<span class="v-trail" title="Your last ${recent.length} decisions">${recent.map((t, i) => `<i class="v-pip v-pip-${t} ${i === recent.length - 1 ? 'is-new' : ''}"></i>`).join('')}</span>`;
}

/**
 * Result card under the action buttons: one word, where your pick sits in the strategy,
 * the EV it cost, and the trail of recent results. Words are kept to labels.
 */
export function verdictCard(f, { history = [], review = '' } = {}) {
  if (!f) return '';
  const { tone, action, best, result, loss = 0 } = f;
  const actions = [...(result?.actions ?? [])].sort((a, b) => actionIds.indexOf(a.id) - actionIds.indexOf(b.id));
  const total = actions.reduce((sum, a) => sum + Math.max(0, a.frequency), 0) || 1;
  let offset = 0;
  const segments = actions.map((a) => {
    const width = (Math.max(0, a.frequency) / total) * 100;
    const seg = { a, left: offset, width };
    offset += width;
    return seg;
  });
  const mine = segments.find((s) => s.a.id === action.id);
  const markerAt = mine ? mine.left + mine.width / 2 : 100;
  const bar = `<div class="v-bar" aria-hidden="true">
      ${segments.map((s) => `<span class="v-seg tone-${actionTones[s.a.id] || 'violet'} ${s.a.id === action.id ? 'is-mine' : ''} ${s.a.id === best?.id ? 'is-best' : ''}" style="left:${s.left}%;width:${s.width}%"></span>`).join('')}
      ${mine?.width > 0 ? `<span class="v-marker v-marker-${tone}" style="left:${Math.min(98, Math.max(2, markerAt))}%"></span>` : ''}
    </div>`;
  const picks = `<div class="v-picks">
      ${actions.map(a => `<span class="v-pick ${a.id === action.id ? 'v-pick-mine' : a.id === best?.id ? 'v-pick-best' : ''}" ${a.id === action.id ? 'title="Your action"' : a.id === best?.id ? 'title="Most frequent action"' : ''}>${actionLabel(a)} <b>${a.frequency}%</b></span>`).join('')}
      ${loss > 0.005 ? `<span class="v-ev" title="EV given up versus the best action" aria-label="${safe(loss)} big blinds of expected value given up">−${safe(loss)} BB</span>` : ''}
    </div>`;
  return `<div class="feedback v-card v-card-${tone}">
    <div class="v-card-head">${emblem(tone, 30)}<strong class="v-card-word" role="status">${VERDICT_WORD[tone]}</strong>${trail(history)}</div>
    ${bar}
    ${picks}
    ${review}
  </div>`;
}
