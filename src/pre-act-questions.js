// Questions asked before the hero may act ("pre-act questions"), graded only after the action,
// together with the verdict.
//
// Each question type is one entry in QUESTION_TYPES:
//   id            stable id, also the key of its on/off setting
//   label         name in Settings
//   build(hand, ctx)  a question for the hero's current decision, or null when it doesn't apply.
//                 ctx shares work between types (ctx.villain(), ctx.range() are computed once).
//                 A question is { type, prompt, options: [{ id, ... }], correctId, answerId: null }.
//   renderAsk(q)  HTML for the options (each option is a button with data-preact-answer)
//   review(q)     { correct, title, text, html } shown with the verdict once the hero has acted
// To add a question type, write those four and append it to QUESTION_TYPES.
import { DECK } from './game.js';
import { chenScore, heroDecisionPrice, postflopStrength } from './simulation.js';
import { equityVsRange, lineClassWeights, lineRange } from './range-recap.js';
import { preflopOpeningRange } from './preflop-gto.js';
import { rangeWeightBand, rangeWeightText } from './ranges.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const LETTERS = ['A', 'B', 'C'];
const GRID_RANKS = 'AKQJT98765432';

// ---------- range question ----------

const keyOf = (cards) => cards.join('');

/**
 * lineRange for `position` played as `profile` (its real profile when null), extended from the
 * range cached at the hero's previous decision, so each decision only replays the new actions.
 */
function cachedLine(hand, position, profile, dead) {
  const decisions = (hand.decisions ?? []).filter((d) => d.position === position);
  const src = profile ? { decisions: hand.decisions.map((d) => (d.position === position ? { ...d, profile } : d)) } : hand;
  const cache = (hand._pqLines ??= {});
  const key = `${position}|${profile ?? ''}`;
  const prev = cache[key];
  const deadKey = dead.join('');
  if (prev?.n === decisions.length && prev.deadKey === deadKey) return prev.range;
  const matchChartSizes = !hand._pqPlayerView;
  const range = prev && prev.n <= decisions.length
    ? lineRange(src, position, { dead, prior: prev.range, skip: prev.n, matchChartSizes })
    : lineRange(src, position, { dead, matchChartSizes });
  cache[key] = { n: decisions.length, range, deadKey };
  return range;
}
const total = (range) => range.reduce((n, x) => n + x.weight, 0);

/** 1 − overlap of two ranges as distributions over combos: 0 identical, 1 disjoint. */
export function rangeDistance(a, b) {
  const ta = total(a);
  const tb = total(b);
  if (!ta || !tb) return 1;
  const pb = new Map(b.map((x) => [keyOf(x.cards), x.weight / tb]));
  let overlap = 0;
  for (const x of a) overlap += Math.min(x.weight / ta, pb.get(keyOf(x.cards)) ?? 0);
  return 1 - overlap;
}

function strengthFn(board) {
  // Chen breaks ties between hands with the same postflop strength (and ranks hands preflop).
  return board.length >= 3
    ? (cards) => postflopStrength(cards, board).strength + chenScore(cards) / 2000
    : (cards) => chenScore(cards) / 20;
}

function universe(dead, strength) {
  const live = DECK.filter((c) => !dead.has(c));
  const out = [];
  for (let i = 0; i < live.length; i += 1) for (let j = i + 1; j < live.length; j += 1) {
    const cards = [live[i], live[j]];
    out.push({ cards, s: strength(cards) });
  }
  return out.sort((x, y) => y.s - x.s);
}

/** The strongest `share` of the range's weight. */
function tighten(range, strength, share) {
  const sorted = range.map((x) => ({ ...x, s: strength(x.cards) })).sort((a, b) => b.s - a.s);
  let left = total(range) * share;
  const out = [];
  for (const x of sorted) {
    if (left <= 0) break;
    const w = Math.min(x.weight, left);
    out.push({ cards: x.cards, weight: w });
    left -= w;
  }
  return out;
}

/** The range plus as much weight again, from the hands just weaker than its middle. */
function loosen(range, all, factor) {
  const w = new Map(range.map((x) => [keyOf(x.cards), x.weight]));
  const strengthOf = new Map(all.map((u) => [keyOf(u.cards), u.s]));
  const sorted = range.map((x) => strengthOf.get(keyOf(x.cards)) ?? 0).sort((a, b) => b - a);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 1;
  let left = total(range) * (factor - 1);
  const fill = (u) => {
    if (left <= 0) return;
    const k = keyOf(u.cards);
    const add = Math.min(1 - (w.get(k) ?? 0), left);
    if (add > 0) { w.set(k, (w.get(k) ?? 0) + add); left -= add; }
  };
  all.filter((u) => u.s <= median).forEach(fill);
  all.forEach(fill);
  return all.filter((u) => (w.get(keyOf(u.cards)) ?? 0) > 0).map((u) => ({ cards: u.cards, weight: w.get(keyOf(u.cards)) }));
}

const KIND_LABEL = { correct: 'Best match', tight: 'Narrower', loose: 'Wider' };

/** The heads-up opponent and their range for the line so far (shared cache with the questions). */
export function opponentLine(hand) {
  const villain = headsUpOpponent(hand);
  if (!villain) return null;
  const hero = hand.seats.find((s) => s.isHero);
  const dead = [...hero.cards, ...(hand.board ?? [])];
  const range = cachedLine(hand, villain.position, null, dead);
  return { villain, hero, range, weights: lineClassWeights(range, dead) };
}

/** The hero's only live opponent, when exactly one is left and they have made a decision. */
export function headsUpOpponent(hand) {
  const live = hand.seats.filter((s) => !s.isHero && !s.folded);
  if (live.length !== 1) return null;
  return (hand.decisions ?? []).some((d) => d.position === live[0].position) ? live[0] : null;
}

/**
 * The modeled range plus one narrower and one wider alternative.
 * Skip the question when either alternative is too similar to an existing choice.
 */
export function rangeOptions(hand, position, { rng = Math.random, correct } = {}) {
  const hero = hand.seats.find((s) => s.isHero);
  const board = hand.board ?? [];
  const deadList = [...hero.cards, ...board];
  correct ??= cachedLine(hand, position, null, deadList);
  const W = total(correct);
  if (!correct.length || W < 1) return null;
  const strength = strengthFn(board);
  const all = universe(new Set(deadList), strength);
  const villainProfile = hand.decisions.find((d) => d.position === position)?.profile ?? 'gto';
  const asProfile = (profile) => cachedLine(hand, position, profile, deadList);

  // Candidates per slot, best first. Engine ranges (how a tighter or looser player takes the same
  // line) are the most believable; the reshaped ranges are the fallback.
  const slots = [
    { kind: 'tight', fits: (r) => total(r) <= W * 0.8, make: [
      ...(villainProfile !== 'nit' ? [() => asProfile('nit')] : []),
      () => tighten(correct, strength, 0.45),
      () => tighten(correct, strength, 0.3),
    ] },
    { kind: 'loose', fits: (r) => total(r) >= W * 1.25, make: [
      ...['lag', 'maniac'].filter((p) => p !== villainProfile).map((p) => () => asProfile(p)),
      () => loosen(correct, all, 2.2),
    ] },
  ];
  const chosen = [{ kind: 'correct', range: correct }];
  for (const slot of slots) {
    for (const make of slot.make) {
      const range = make();
      if (!range.length || !slot.fits(range)) continue;
      if (chosen.some((x) => rangeDistance(x.range, range) < 0.22)) continue;
      chosen.push({ kind: slot.kind, range });
      break;
    }
  }
  if (chosen.length !== LETTERS.length) return null;
  // Shuffle so the correct answer's letter tells nothing.
  for (let i = chosen.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [chosen[i], chosen[j]] = [chosen[j], chosen[i]];
  }
  const options = chosen.map((c, i) => ({
    id: LETTERS[i], kind: c.kind, combos: Number(total(c.range).toPrecision(3)),
    weights: lineClassWeights(c.range, deadList),
  }));
  return options.map((option) => {
    const examples = Object.entries(option.weights).filter(([, weight]) => weight > 0).map(([key, weight]) => {
      const otherWeight = Math.max(...options.filter((other) => other !== option).map((other) => other.weights[key] ?? 0));
      return { key, difference: weight - otherWeight, weight };
    }).sort((a, b) => b.difference - a.difference || b.weight - a.weight).slice(0, 3).map(({ key }) => key);
    return { ...option, examples };
  });
}

function miniGrid(weights, { labels = true } = {}) {
  // The standard 13×13 chart with the hand written in every square (AKs above the diagonal, AKo
  // below), like the analysis tab's range grid. `labels: false` draws a plain thumbnail.
  let cells = '';
  for (let i = 0; i < 13; i += 1) {
    for (let j = 0; j < 13; j += 1) {
      const a = GRID_RANKS[i];
      const b = GRID_RANKS[j];
      const key = i === j ? a + b : i < j ? `${a}${b}s` : `${b}${a}o`;
      const weight = weights[key] ?? 0;
      const band = rangeWeightBand(weight);
      cells += `<i class="${band ? 'is-in' : ''}" style="--w:${band / 4}" title="${key} · ${esc(rangeWeightText(weight, 'modeled'))} estimated weight">${labels ? key : ''}</i>`;
    }
  }
  return `<span class="pq-grid ${labels ? 'is-labeled' : 'is-thumb'}" aria-hidden="true">${cells}</span>`;
}

function rangeAction(decision) {
  if (decision.kind === 'raise' && decision.street !== 'preflop' && !decision.currentBet) return 'bet';
  return decision.kind;
}

/** Name the hand classes that separate two offered ranges. Weights come from the displayed grids. */
function extraRangeHands(reference, comparison) {
  return Object.entries(reference.weights)
    .map(([hand, weight]) => ({ hand, difference: weight - (comparison.weights[hand] ?? 0) }))
    .filter(({ difference }) => difference >= 0.01)
    .sort((a, b) => b.difference - a.difference)
    .slice(0, 2)
    .map(({ hand }) => hand)
    .join(' and ');
}

function explainRangeAnswer(question, picked, modeled) {
  const player = question.type === 'perceivedQuestions' ? 'your' : question.position + '’s';
  const cue = question.street && question.move ? 'After ' + player + ' ' + question.street + ' ' + question.move : 'After this line';
  const opening = question.openingPercent == null ? '' : ` The first-in chart opens about ${Math.round(question.openingPercent)}% of starting combos. The grids account for your blockers.`;
  if (picked?.kind === 'loose') {
    const extra = extraRangeHands(picked, modeled);
    return extra
      ? cue + ', the simulator discounts hands such as ' + extra + '. The wider choice gives them more weight.' + opening
      : cue + ', the simulator keeps a narrower range. The wider choice carries more combinations through the line than the model does.' + opening;
  }

  const narrower = picked?.kind === 'tight' ? picked : question.options.find(option => option.kind === 'tight');
  const kept = narrower && extraRangeHands(modeled, narrower);
  if (kept) {
    return cue + ', the modeled range still includes hands such as ' + kept + '. The narrower choice gives those hands less room.' + opening;
  }
  return cue + ', some less obvious hands still take this line in the simulator. Compare the hand classes that remain across the range grids.' + opening;
}

const rangeQuestion = {
  id: 'rangeQuestions',
  label: 'Read the opponent’s range',
  when: 'After the opponent raises or calls and their range has changed since you were last asked.',
  build(hand, ctx) {
    const villain = ctx.villain();
    if (!villain) return null;
    const latest = hand.decisions.findLast((decision) => decision.position === villain.position);
    if (!latest || !['raise', 'call'].includes(latest.kind)) return null;
    // Not again while their range is about what it was the last time it was asked this hand.
    const change = changeSince(hand, 'rangeQuestions', ctx.range());
    if (change < RANGE_CHANGE) return null;
    const options = rangeOptions(hand, villain.position, { correct: ctx.range() });
    if (!options) return null;
    const openingPercent = latest.street === 'preflop' && latest.profile === 'gto' && latest.kind === 'raise'
      && latest.raises === 0 && !latest.limpers && villain.position !== 'BB'
      ? preflopOpeningRange(villain.position, latest.players, latest.stackDepth).percent
      : null;
    return {
      type: 'rangeQuestions',
      change,
      range: ctx.range(),
      position: villain.position,
      street: latest.street,
      move: rangeAction(latest),
      openingPercent,
      prompt: `Which range fits ${villain.position}’s line so far?`,
      options,
      correctId: options.find((o) => o.kind === 'correct').id,
      answerId: null,
    };
  },
  renderAsk(q) {
    return `<div class="pq-options pq-ranges" role="radiogroup" aria-label="${esc(q.prompt)}">${q.options.map((o) => `
      <button type="button" class="pq-option ${q.answerId === o.id ? 'is-picked' : ''}" role="radio" aria-checked="${q.answerId === o.id}" data-preact-answer="${esc(q.type)}:${o.id}" title="Range ${o.id} (key ${o.id}: ${esc(o.examples.join(', '))})">
        ${miniGrid(o.weights)}
        <span class="pq-caption"><b>${o.id}</b> ≈${Math.round(o.combos)} weighted combos</span>
      </button>`).join('')}</div>`;
  },
  review(q) {
    const picked = q.options.find((o) => o.id === q.answerId);
    const right = q.options.find((o) => o.id === q.correctId);
    const correct = q.answerId === q.correctId;
    const text = explainRangeAnswer(q, picked, right);
    const shown = [right, ...(picked && !correct ? [picked] : [])];
    const pair = `<div class="pq-pair">${shown.map((o) => `
      <figure class="pq-pair-item is-${o.kind === 'correct' ? 'right' : 'wrong'}">
        ${miniGrid(o.weights, { labels: o.kind === 'correct' })}
        <figcaption><b>${o.id}</b> ${o.kind === 'correct' ? (correct ? 'Correct · yours' : 'Correct') : `Yours · ${KIND_LABEL[o.kind]}`}<span>≈${Math.round(o.combos)} weighted combos</span></figcaption>
      </figure>`).join('')}</div>`;
    const legend = '<p class="pq-weight-legend">Darker cells are hands that take this line more often; pale cells take it only some of the time. Combos are weighted the same way, so a hand that continues half the time counts as half a combo.</p>';
    const html = `${pair}${legend}<details class="pq-compare"><summary>Compare ranges</summary><div class="pq-options pq-ranges is-review">${q.options.map((o) => `
      <div class="pq-option is-${o.kind === 'correct' ? 'right' : o.id === q.answerId ? 'wrong' : 'other'} ${o.id === q.answerId ? 'is-picked' : ''}">
        ${miniGrid(o.weights, { labels: false })}
        <span class="pq-caption"><b>${o.id}</b> ${KIND_LABEL[o.kind]}${o.id === q.answerId ? ' · yours' : ''}</span>
        <span class="pq-examples">${esc(o.examples.join(' · '))}</span>
      </div>`).join('')}</div></details>`;
    return { correct, title: `${q.position}’s range`, text, html };
  },
};

// ---------- perceived range: which range the opponent should put the hero on ----------

/**
 * The hero's line seen from the opponent's chair: the hero's decisions replayed as a balanced
 * player, with only the board as dead cards (the opponent can't see the hero's hand).
 */
function heroView(hand) {
  return {
    decisions: hand.heroLine ?? [],
    seats: hand.seats.map((s) => (s.isHero ? { ...s, cards: [] } : s)),
    board: hand.board ?? [],
    _pqPlayerView: true,
    _pqLines: (hand._pqPerceived ??= {}),
  };
}

export function perceivedRange(hand) {
  const hero = hand.seats.find((s) => s.isHero);
  if (!hand.heroLine?.length) return null;
  return cachedLine(heroView(hand), hero.position, null, [...(hand.board ?? [])]);
}

// How far a range has moved (rangeDistance, 0–1) since the same question was last asked in this
// hand; 1 when it hasn't been asked yet. Below RANGE_CHANGE the answer would just repeat.
const RANGE_CHANGE = 0.25;
function changeSince(hand, type, range) {
  const prev = hand._asked?.[type];
  return prev ? rangeDistance(prev, range) : 1;
}

const perceivedQuestion = {
  id: 'perceivedQuestions',
  label: 'Now and then, read your own range as the opponent sees it',
  when: 'When your own line has reshaped the range the opponent should put you on.',
  build(hand, ctx) {
    const villain = ctx.villain();
    const hero = hand.seats.find((s) => s.isHero);
    // A teaching moment: after the flop, once the hero has bet or raised (which tells the opponent
    // the most), when that last action reshaped what the hero can have, and the hero's range has
    // moved on since it was last asked about in this hand.
    if (!villain || !hand.heroLine?.length || (hand.board ?? []).length < 3) return null;
    if (equityPrice(hand, hero, villain)) return null;
    const line = hand.heroLine;
    if (line.at(-1).kind !== 'raise' && !line.some((d) => d.street !== 'preflop' && d.kind === 'raise')) return null;
    const correct = perceivedRange(hand);
    if (!correct?.length) return null;
    const before = line.length > 1 ? lineRange({ decisions: line.slice(0, -1) }, hero.position, { dead: hand.board ?? [] }) : null;
    const reshaped = before?.length ? rangeDistance(before, correct) : 1;
    const change = Math.min(reshaped, changeSince(hand, 'perceivedQuestions', correct));
    if (change < RANGE_CHANGE) return null;
    const options = rangeOptions(heroView(hand), hero.position, { correct });
    if (!options) return null;
    return {
      type: 'perceivedQuestions',
      change,
      range: correct,
      position: hero.position,
      villain: villain.position,
      street: line.at(-1).street,
      move: rangeAction(line.at(-1)),
      prompt: `Which range does ${villain.position} put you on, given your line?`,
      options,
      correctId: options.find((o) => o.kind === 'correct').id,
      answerId: null,
    };
  },
  renderAsk(q) { return rangeQuestion.renderAsk(q); },
  review(q) {
    const r = rangeQuestion.review(q);
    return { ...r, title: `How ${q.villain} sees you` };
  },
};

// ---------- equity question: 1) how much equity do you need to call? 2) where is your equity? ----------

/** Percentage points either side of the price that count as "about what the price needs". */
export const EQUITY_MARGIN = 4;

export function equityBucket(equity, needed) {
  if (equity < needed - EQUITY_MARGIN) return 'below';
  if (equity > needed + EQUITY_MARGIN) return 'above';
  return 'about';
}

const BUCKETS = [
  { id: 'below', label: 'Below the price', short: 'below' },
  { id: 'about', label: 'Near the price', short: 'about' },
  { id: 'above', label: 'Above the price', short: 'above' },
];

/** The three answer bands around the price, as text: "under 31%", "31–39%", "over 39%". */
export function equityBands(needed) {
  const lo = Math.max(0, Math.round(needed - EQUITY_MARGIN));
  const hi = Math.min(100, Math.round(needed + EQUITY_MARGIN));
  return { below: `Under ${lo}%`, about: `${lo}–${hi}%`, above: `Over ${hi}%` };
}

/** Three distinct pot-odds percentage choices around `needed` (Step 1 of the equity question). */
export function priceOptions(needed) {
  const n = Math.max(5, Math.min(49, Math.round(needed)));
  let vals;
  if (n <= 18) vals = [n, n + 10, n + 20];
  else if (n >= 40) vals = [n - 20, n - 10, n];
  else vals = [n - 11, n, n + 11];
  const buckets = ['below', 'about', 'above'];
  const options = vals.map((pct, i) => ({
    id: LETTERS[i],
    pct,
    bucket: buckets[i],
    label: pct === n ? 'Pot odds price' : pct < n ? 'Lower price' : 'Higher price',
    isCorrect: pct === n,
  }));
  return {
    options,
    correctId: options.find((o) => o.isCorrect).id,
  };
}

/** Price of a heads-up call, excluding any uncalled part of the opponent's wager. */
export function equityPrice(hand, hero, villain) {
  const { toCall, pot } = heroDecisionPrice(hand, hero);
  if (toCall <= 0) return null;
  return {
    toCall, pot, needed: Math.round((toCall / (pot + toCall)) * 1000) / 10,
    closesHand: hand.street === 'river' || toCall >= hero.stack || villain.stack === 0,
  };
}

/** "1.82 BB ÷ 9.14 BB = 19.9%": the pot-odds calculation, shown on both steps. */
export function potOddsFormula(q) {
  const final = Math.round(((q.pot ?? 0) + (q.toCall ?? 0)) * 100) / 100;
  return `${q.toCall} BB ÷ ${final} BB = ${q.needed}%`;
}

function explainEquityAnswer(q, bucket) {
  const relation = bucket === 'about' ? 'close to' : bucket;
  const modeled = q.position ? `${q.position}’s modeled range` : 'the modeled range';
  const priceStepNote = q.priceAnswerId && q.priceOptions
    ? `${q.priceAnswerId === q.priceCorrectId ? 'Step 1 right' : 'Step 1 wrong'}: required equity = call ÷ final pot = ${potOddsFormula(q)}. `
    : '';
  const picked = q.options.find((o) => o.id === q.answerId);
  const stepTwo = picked ? `Step 2 ${q.answerId === q.correctId ? 'right' : 'wrong'}: your equity is ${q.equity}%${q.answerId === q.correctId ? '' : ` (you picked ${equityBands(q.needed)[picked.bucket].toLowerCase()})`}. ` : '';
  const price = `${priceStepNote}${stepTwo}Against ${modeled}, your estimated showdown equity sits ${relation} the call price.`;
  if (q.closesHand) {
    const outcome = bucket === 'about' ? 'A small change to the modeled range could tip the decision.'
      : bucket === 'below' ? 'At this price, folding saves chips compared with calling.'
        : 'At this price, calling earns more than folding.';
    return `${price} The call ends the betting. ${outcome}`;
  }
  const future = q.street === 'turn' ? 'A river bet can change how often you get to showdown.'
    : 'Later bets can change how often you get to showdown.';
  return `${price} ${future} Improving can also win you an extra bet.`;
}

const equityQuestion = {
  id: 'equityQuestions',
  label: 'Compare equity with pot odds',
  when: 'Facing a bet whose price is close to your equity, or a call that ends the betting.',
  build(hand, ctx) {
    const villain = ctx.villain();
    if (!villain) return null;
    const hero = hand.seats.find((s) => s.isHero);
    const price = equityPrice(hand, hero, villain);
    if (!price) return null;
    const { toCall, pot, needed, closesHand } = price;
    if (hand.street === 'preflop' && !closesHand) return null;
    const range = ctx.range();
    const raw = range.length ? equityVsRange(hero.cards, hand.board ?? [], range) : null;
    if (raw == null) return null;
    const equity = Math.round(raw * 1000) / 10;
    if (!closesHand && Math.abs(equity - needed) > 10) return null;
    const step1 = priceOptions(needed);
    return {
      type: 'equityQuestions',
      position: villain.position,
      street: hand.street,
      // Step 1 asks for the break-even call price; Step 2 asks where hero's equity sits vs that price.
      pricePrompt: `How much equity do you need to call ${toCall} BB here?`,
      equityPrompt: `Now, where is your equity against ${villain.position}’s range?`,
      prompt: `How much equity do you need to call ${toCall} BB here?`,
      closesHand,
      toCall,
      pot,
      priceOptions: step1.options,
      priceCorrectId: step1.correctId,
      priceAnswerId: null,
      options: BUCKETS.map((b, i) => ({ id: LETTERS[i], bucket: b.id, label: b.label, short: b.short })),
      correctId: LETTERS[BUCKETS.findIndex((b) => b.id === equityBucket(equity, needed))],
      equity,
      needed,
      answerId: null,
    };
  },
  // Two-step flow when priceOptions is present:
  // Step 1 (priceAnswerId == null): ask how much equity is needed to call (pot odds).
  // Step 2 (priceAnswerId != null): reveal the exact pot-odds threshold and ask where hero's equity sits.
  renderAsk(q) {
    if (q.priceOptions && q.priceAnswerId == null) {
      const potBefore = Math.round(((q.pot ?? 0) - (q.toCall ?? 0)) * 10) / 10;
      const potHint = potBefore > 0
        ? `Calling <b>${esc(q.toCall)} BB</b> into a <b>${esc(q.pot)} BB</b> pot (total pot after call: <b>${Math.round((q.pot + q.toCall) * 10) / 10} BB</b>).`
        : `Calling <b>${esc(q.toCall)} BB</b>.`;
      return `<p class="pq-price"><span class="pq-substep">Step 1 of 2 · Pot odds</span> ${potHint}</p>
        <div class="pq-options pq-buckets" role="radiogroup" aria-label="${esc(q.pricePrompt ?? q.prompt)}">${q.priceOptions.map((o) => `
        <button type="button" class="pq-option pq-band is-neutral" role="radio" aria-checked="false" data-preact-answer="${esc(q.type)}:P${o.id}" title="~${o.pct}% equity needed (key ${o.id})">
          <span class="pq-band-range">~${o.pct}%</span>
          <span class="pq-caption"><b>${o.id}</b> Break-even call equity</span>
        </button>`).join('')}</div>`;
    }
    const bands = equityBands(q.needed);
    const lo = Math.max(0, q.needed - EQUITY_MARGIN);
    const hi = Math.min(100, q.needed + EQUITY_MARGIN);
    const zone = (o, from, to) => `<button type="button" class="pq-zone is-${o.bucket} ${q.answerId === o.id ? 'is-picked' : ''}" style="flex-grow:${Math.max(0.5, to - from).toFixed(1)}" data-preact-answer="${esc(q.type)}:${o.id}" tabindex="-1" aria-hidden="true"></button>`;
    const [below, about, above] = q.options;
    const scale = `<div class="pq-scale">
        <div class="pq-scale-bar">${zone(below, 0, lo)}${zone(about, lo, hi)}${zone(above, hi, 100)}<i class="pq-scale-need" style="left:${q.needed}%"><span>${q.needed}% needed</span></i></div>
        <div class="pq-scale-ends" aria-hidden="true"><span>0%</span><span>50%</span><span>100%</span></div>
      </div>`;
    const pickedPrice = q.priceOptions?.find((o) => o.id === q.priceAnswerId);
    const priceRight = q.priceAnswerId === q.priceCorrectId;
    // Step 1 is graded on the spot, with the formula, so the calculation is learned, not just the answer.
    const stepOne = pickedPrice
      ? `<p class="pq-step-result ${priceRight ? 'is-right' : 'is-wrong'}" role="status"><span class="pq-mark">${priceRight ? '✓ Right' : '✗ Wrong'}</span> ${priceRight ? '' : `You picked ~${pickedPrice.pct}%. `}Required equity = call ÷ final pot = ${potOddsFormula(q)}.</p>`
      : '';
    return `${stepOne}<p class="pq-price">${pickedPrice ? '<span class="pq-substep">Step 2 of 2 · Your equity</span> ' : ''}Calling ${esc(q.toCall)} BB needs <b>${q.needed}%</b> equity.</p>
      ${scale}
      <div class="pq-options pq-buckets" role="radiogroup" aria-label="${esc(q.equityPrompt ?? q.prompt)}">${q.options.map((o) => `
      <button type="button" class="pq-option pq-band is-${o.bucket} ${q.answerId === o.id ? 'is-picked' : ''}" role="radio" aria-checked="${q.answerId === o.id}" data-preact-answer="${esc(q.type)}:${o.id}" title="${esc(o.label)} (key ${o.id})">
        <span class="pq-band-range">${bands[o.bucket]}</span>
        <span class="pq-caption"><b>${o.id}</b> ${esc(o.label)}</span>
      </button>`).join('')}</div>`;
  },
  review(q) {
    const right = q.options.find((o) => o.id === q.correctId);
    const eqCorrect = q.answerId === q.correctId;
    const priceCorrect = !q.priceAnswerId || !q.priceCorrectId || q.priceAnswerId === q.priceCorrectId;
    const correct = eqCorrect && priceCorrect;
    const text = explainEquityAnswer(q, right.bucket);
    const pct = (n) => Math.max(0, Math.min(100, n));
    return {
      correct,
      title: 'Equity vs the price',
      text,
      html: `<div class="pq-eq">
        <div class="pq-eq-stats"><span><small>Your equity</small><strong>${q.equity}%</strong></span><span><small>Needed to call</small><strong>${q.needed}%</strong></span></div>
        <p class="pq-eq-formula">Required equity = call ÷ final pot = ${esc(potOddsFormula(q))}</p>
        <div class="pq-meter" aria-hidden="true">
          <i class="pq-meter-band" style="--a:${pct(q.needed - EQUITY_MARGIN)}%;--b:${pct(q.needed + EQUITY_MARGIN)}%"></i>
          <i class="pq-meter-eq is-${right.bucket}" style="--p:${pct(q.equity)}%"></i>
          <i class="pq-meter-need" style="--p:${pct(q.needed)}%"></i>
        </div>
        <div class="pq-meter-scale" aria-hidden="true"><span>0%</span><span>50%</span><span>100%</span></div>
      </div>`,
    };
  },
};

// ---------- bluff & blocker question: what makes a hand a good bluff or polarized bluff-catcher? ----------

const SUIT_NAME = { s: 'spade', h: 'heart', d: 'diamond', c: 'club' };
const cardShort = (c) => `${c[0] === 'T' ? '10' : c[0]}${{ s: '♠', h: '♥', d: '♦', c: '♣' }[c[1]] ?? ''}`;

function flushSuitOnBoard(board) {
  const counts = {};
  for (const c of board) counts[c[1]] = (counts[c[1]] ?? 0) + 1;
  for (const [s, n] of Object.entries(counts)) if (n >= 3) return s;
  return null;
}

const bluffQuestion = {
  id: 'bluffQuestions',
  label: 'Bluffing & blocker concepts on turn and river',
  when: 'Turn or river, checked to you with little showdown value, or facing a big river bet with a bluff-catcher. Once per hand.',
  build(hand, ctx) {
    const villain = ctx.villain();
    if (!villain) return null;
    const board = hand.board ?? [];
    if (board.length < 4) return null; // Turn or River only
    if ((hand._asked ?? {}).bluffQuestions) return null;
    const hero = hand.seats.find((s) => s.isHero);
    const price = equityPrice(hand, hero, villain);
    const range = ctx.range();
    if (!range?.length) return null;
    const raw = equityVsRange(hero.cards, board, range);
    if (raw == null) return null;
    const equity = Math.round(raw * 1000) / 10;
    const fSuit = flushSuitOnBoard(board);
    const heroFlushBlocker = fSuit && hero.cards.find((c) => c[1] === fSuit && 'AKQJ'.includes(c[0]));
    const heroHighCard = hero.cards.find((c) => 'AK'.includes(c[0]));

    // Case 1: Facing a large river bet (>= 55% pot) with a bluff-catcher (15%–48% equity)
    if (hand.street === 'river' && price && price.needed >= 26 && equity >= 14 && equity <= 48) {
      const blockerText = heroFlushBlocker
        ? `Your ${cardShort(heroFlushBlocker)} blocks ${villain.position}’s nut-${SUIT_NAME[fSuit]} flushes.`
        : heroHighCard
          ? `Your ${cardShort(heroHighCard)} removes top-pair/top-kicker combos from ${villain.position}’s value range.`
          : `Unblocking ${villain.position}’s missed draws while blocking value combos.`;
      return {
        type: 'bluffQuestions',
        kind: 'bluff-catch',
        position: villain.position,
        street: hand.street,
        blockerNote: blockerText,
        prompt: `If ${villain.position}’s river bet is polarized, what makes one bluff-catcher better than another?`,
        options: [
          { id: 'A', role: 'wrong-odds', label: 'The pot odds alone' },
          { id: 'B', role: 'correct', label: 'Cards that block value and leave bluffs available' },
          { id: 'C', role: 'wrong-tier', label: 'The hand’s rank within the bluff-catching range' },
        ],
        correctId: 'B',
        answerId: null,
      };
    }

    // Case 2: Checked to Hero on Turn or River with low showdown value (equity <= 40%) — bluff selection.
    // 40% rather than 32%: high-card hands like K-high on an ace board sit in the mid-30s against a
    // checking range, and those are exactly the bluff spots this prompt is for.
    if (!price && equity <= 40) {
      const blockerText = heroFlushBlocker
        ? `Holding ${cardShort(heroFlushBlocker)} removes flush combos that would snap-call your bluff.`
        : heroHighCard
          ? `Holding ${cardShort(heroHighCard)} blocks top-pair holdings that would call a barrel.`
          : 'The best bluffs block hands that call and avoid blocking the missed draws you want to fold.';
      return {
        type: 'bluffQuestions',
        kind: 'bluff-select',
        position: villain.position,
        street: hand.street,
        blockerNote: blockerText,
        prompt: `Which hands make the best bluffs against ${villain.position} here?`,
        options: [
          { id: 'A', role: 'correct', label: 'Hands that block calls and leave folds available' },
          { id: 'B', role: 'wrong-bluff-block', label: 'Hands that block the opponent’s missed draws' },
          { id: 'C', role: 'wrong-showdown', label: 'Hands with decent showdown value' },
        ],
        correctId: 'A',
        answerId: null,
      };
    }
    return null;
  },
  renderAsk(q) {
    return `<div class="pq-options pq-bluff-options" role="radiogroup" aria-label="${esc(q.prompt)}">${q.options.map((o) => `
      <button type="button" class="pq-option ${q.answerId === o.id ? 'is-picked' : ''}" role="radio" aria-checked="${q.answerId === o.id}" data-preact-answer="${esc(q.type)}:${o.id}">
        <span class="pq-bluff-key">${o.id}</span><span class="pq-bluff-title">${esc(o.label)}</span>
      </button>`).join('')}</div>`;
  },
  review(q) {
    const correct = q.answerId === q.correctId;
    const text = q.kind === 'bluff-catch'
      ? `Against a polarized river bet, every bluff-catcher in your range has similar raw equity (it beats bluffs and loses to value). What separates a call from a fold is card removal: ${q.blockerNote} Hands that block value combos and unblock missed draws make the highest-EV calls.`
      : `When your hand has too little showdown equity to win by checking, bluff selection comes down to card removal and fold equity. ${q.blockerNote} Medium-strength hands usually prefer checking to reach showdown cheaply.`;
    return {
      correct,
      title: q.kind === 'bluff-catch' ? 'River bluff-catching & blockers' : 'Bluff selection & blockers',
      text,
      html: '',
    };
  },
};

export const QUESTION_TYPES = [rangeQuestion, perceivedQuestion, equityQuestion, bluffQuestion];

/** Ask about a meaningful call price first, or about a range-shaping action. */
export function buildPreActQuestions(hand, enabled = {}) {
  let villain;
  let range;
  const ctx = {
    villain: () => (villain === undefined ? (villain = headsUpOpponent(hand)) : villain),
    range: () => {
      if (range === undefined) {
        const hero = hand.seats.find((s) => s.isHero);
        range = cachedLine(hand, ctx.villain().position, null, [...hero.cards, ...(hand.board ?? [])]);
      }
      return range;
    },
  };
  // One question per decision, the one that matters most:
  // 1) A polarized river bluff-catch question when facing a big river bet with a bluff-catcher
  // 2) The 2-step pot-odds & equity question when facing a bet
  // 3) A turn/river bluff-selection question when checked to with low showdown equity
  // 4) Otherwise whichever range moved more since it was last asked (opponent's, or perceived).
  const on = (type) => enabled[type.id] !== false;
  if (on(bluffQuestion)) {
    const bq = bluffQuestion.build(hand, ctx);
    if (bq && bq.kind === 'bluff-catch') {
      (hand._asked ??= {}).bluffQuestions = true;
      return [bq];
    }
    if (on(equityQuestion)) {
      const eq = equityQuestion.build(hand, ctx);
      if (eq) return [eq];
    }
    if (bq) {
      (hand._asked ??= {}).bluffQuestions = true;
      return [bq];
    }
  } else if (on(equityQuestion)) {
    const question = equityQuestion.build(hand, ctx);
    if (question) return [question];
  }
  const candidates = [perceivedQuestion, rangeQuestion].filter(on).map((type) => type.build(hand, ctx)).filter(Boolean);
  if (!candidates.length) return [];
  const pick = candidates.reduce((best, q) => (q.change > best.change ? q : best));
  (hand._asked ??= {})[pick.type] = pick.range;
  delete pick.range;
  return [pick];
}

export const questionType = (q) => QUESTION_TYPES.find((t) => t.id === q.type);
export const allAnswered = (questions) => (questions ?? []).every((q) => q.answerId != null);

/**
 * Records an answer ("type:optionId").
 * For 2-step equityQuestions, Step 1 answers use "equityQuestions:PA" / "PB" / "PC" (or plain "A"/"B"/"C"
 * on the first keyboard press before priceAnswerId is set, while direct tests calling answerQuestion
 * with `q.correctId` set `answerId` immediately).
 */
export function answerQuestion(questions, value) {
  const [type, rawId] = String(value).split(':');
  const q = (questions ?? []).find((x) => x.type === type);
  if (!q) return false;
  if (type === 'equityQuestions' && rawId?.startsWith('P') && q.priceOptions) {
    const pid = rawId.slice(1);
    if (!q.priceOptions.some((o) => o.id === pid)) return false;
    q.priceAnswerId = pid;
    if (q.equityPrompt) q.prompt = q.equityPrompt;
    return true;
  }
  if (!q.options.some((o) => o.id === rawId)) return false;
  if (type === 'equityQuestions' && q.priceOptions && q.priceAnswerId == null) {
    q.priceAnswerId = q.priceCorrectId;
    if (q.equityPrompt) q.prompt = q.equityPrompt;
  }
  q.answerId = rawId;
  return true;
}

/**
 * One question at a time: answered ones shrink to a row of letters (to change the answer), the
 * first open one shows its options, later ones wait their turn.
 */
export function renderAsk(questions) {
  const open = questions.findIndex((q) => q.answerId == null);
  const step = (i) => (questions.length > 1 ? `<span class="pq-step">${i + 1}/${questions.length}</span>` : '');
  return questions.map((q, i) => {
    if (open !== -1 && i > open) return '';
    if (q.answerId != null) {
      return `<section class="pq-question is-answered" aria-label="Answered question">
        <div class="pq-done">${step(i)}<span class="pq-done-text">${esc(q.prompt)}</span>
          <span class="pq-chips" role="radiogroup" aria-label="Change your answer">${q.options.map((o) => `<button type="button" class="pq-chip ${o.id === q.answerId ? 'is-picked' : ''}" role="radio" aria-checked="${o.id === q.answerId}" data-preact-answer="${esc(q.type)}:${o.id}" title="${esc(o.label ?? `Range ${o.id}`)}">${o.id}</button>`).join('')}</span>
        </div>
      </section>`;
    }
    return `<section class="pq-question" aria-label="Question before you act">
      <header class="pq-head">${step(i)}<strong>${esc(q.prompt)}</strong></header>
      ${questionType(q).renderAsk(q)}
    </section>`;
  }).join('');
}

/** Range feedback is shown before the player makes their poker decision. */
export function renderRangeFeedback(question) {
  const review = questionType(question).review(question);
  const equity = question.type === 'equityQuestions';
  const estimate = equity ? `Use these numbers for your decision: ${question.equity}% equity against a ${question.needed}% price.`
    : question.type === 'perceivedQuestions'
      ? 'Your answer is graded here; the decision that follows is graded against the trainer’s own estimate of your range.'
      : 'Your answer is graded here; the decision that follows is graded against the trainer’s own estimate of the opponent’s range.';
  const head = equity ? review.title : `Correct range ${esc(question.correctId)}`;
  return `<section class="panel pq-review-item pq-immediate-feedback ${review.correct ? 'is-correct' : 'is-wrong'}">
    <header class="pq-review-head" aria-live="polite"><strong>${head}</strong><span class="pq-mark">${review.correct ? '✓ Right' : '✗ Missed'}</span></header>
    <p>${esc(review.text)}</p>
    ${review.html}
    <p class="pq-feedback-estimate">${estimate}</p>
    <button type="button" class="btn btn-primary" data-command="continue-preact">Continue</button>
  </section>`;
}

/**
 * Review of the answered questions, shown after the action's verdict and explanation, one card per
 * question in the order they were asked.
 */
export function renderReview(questions, { compact = false } = {}) {
  if (!questions?.length) return '';
  return questions.map((q) => {
    const r = questionType(q).review(q);
    // compact (the end-of-hand list of every decision): one line each, the graphic folded away.
    if (compact) {
      return `<details class="panel pq-review-item is-compact ${r.correct ? 'is-correct' : 'is-wrong'}">
      <summary class="pq-review-head"><strong>${esc(r.title)}</strong><span class="pq-mark">${r.correct ? '✓ Right' : '✗ Missed'}</span></summary>
      <p>${esc(r.text)}</p>
      ${r.html}
    </details>`;
    }
    return `<section class="panel pq-review-item ${r.correct ? 'is-correct' : 'is-wrong'}" aria-label="${esc(r.title)}">
      <header class="pq-review-head"><strong>${esc(r.title)}</strong><span class="pq-mark">${r.correct ? '✓ Right' : '✗ Missed'}</span></header>
      <p>${esc(r.text)}</p>
      ${r.html}
    </section>`;
  }).join('');
}

// ---------- pot sizes for the history tiles ----------

const bb = (n) => String(Math.round(n * 10) / 10);
/** A bet as a share of the pot it went into ("67%"); empty for other actions. Log pots are after the action. */
function potShare(e) {
  if (e.type !== 'bet' || !(e.amount > 0) || !(e.pot > e.amount)) return '';
  return `${Math.round((e.amount / (e.pot - e.amount)) * 100)}%`;
}
const potTag = (pot) => (pot > 0 ? `<span class="ls-pot" title="Pot at the start of the street">Pot ${bb(pot)}</span>` : '');
const shareTag = (share) => (share ? `<em class="ls-share" title="Bet size as a share of the pot">${share} pot</em>` : '');

// ---------- the table's action trail (top-left of the table), as tiles ----------

const STREET_SHORT = { Preflop: 'Pre', Flop: 'Flop', Turn: 'Turn', River: 'River' };

/**
 * Every player's actions so far, one row per street (board cards first), as the same tiles as the
 * question strip. Runs of folds collapse into one "N folds" tile. `status` (e.g. "3 BB to call") ends
 * the trail as a highlighted pill.
 */
export function renderActionTrail(log, status = '') {
  const streets = [];
  for (const e of log ?? []) {
    if (e.type === 'deal') { streets.push({ name: e.label, cards: e.cards.slice(e.label === 'Flop' ? 0 : -1), items: [], pot: e.pot }); continue; }
    if (!streets.length) streets.push({ name: 'Preflop', cards: [], items: [], pot: 1.5 });
    if (e.type === 'result' || e.type === 'blind' || !e.position) continue;
    const items = streets.at(-1).items;
    const kind = MOVE_KIND[e.type] ?? 'check';
    const last = items.at(-1);
    if (kind === 'fold' && !e.isHero && last?.folds) { last.folds.push(e.position); continue; }
    items.push(kind === 'fold' && !e.isHero ? { folds: [e.position] } : { who: e.isHero ? 'YOU' : e.position, hero: e.isHero, kind, label: e.label, amount: e.amount, share: potShare(e) });
  }
  if (!streets.length && !status) return '';
  const tile = (m) => (m.folds
    ? `<span class="ls-tile is-fold is-others" title="${esc(m.folds.join(', '))} fold${m.folds.length > 1 ? '' : 's'}">${m.folds.length > 1 ? `<b class="ls-fold-label">${m.folds.length} folds</b>` : `<i>${esc(m.folds[0])}</i><b>${MOVE_GLYPH.fold}</b>`}</span>`
    : `<span class="ls-tile is-${m.kind} ${m.hero ? 'is-hero' : ''}" title="${esc(m.hero ? 'You' : m.who)}: ${esc(m.label)}"><i>${esc(m.who)}</i><b>${MOVE_GLYPH[m.kind] ?? ''}${(m.kind === 'bet' || m.kind === 'call') && m.amount > 0 ? `<small>${esc(m.amount)}</small>` : ''}</b>${shareTag(m.share)}</span>`);
  const showStatus = status && !/^(?:unopened pot|checked to you|first to act|option in the big blind|big blind option|your turn)$/i.test(status.trim());
  const rowPot = (st) => (st.name === 'Preflop' ? '' : potTag(st.pot));
  return `<div class="action-trail">${streets.map((st) => `
    <div class="at-row"><span class="at-street">${esc(STREET_SHORT[st.name] ?? st.name)}</span>${st.cards.length ? `<span class="at-cards">${st.cards.map(miniCard).join('')}</span>` : ''}${rowPot(st)}<span class="at-tiles">${st.items.map(tile).join('')}</span></div>`).join('')}
    ${showStatus ? `<div class="at-status">${esc(status)}</div>` : ''}
  </div>`;
}

// ---------- the hand so far, as a strip (to read the opponent's line without the text log) ----------

const SUIT_GLYPH = { s: '♠', h: '♥', d: '♦', c: '♣' };
const miniCard = (c) => `<span class="ls-card ls-${c[1]}">${c[0] === 'T' ? '10' : c[0]}${SUIT_GLYPH[c[1]] ?? ''}</span>`;
// One symbol per action on each tile: ↑ bet or raise, = call, ✓ check, ✕ fold. Colour repeats it.
const MOVE_GLYPH = { bet: '↑', call: '=', check: '✓', fold: '✕' };
const MOVE_KIND = { raise: 'bet', bet: 'bet', call: 'call', check: 'check', fold: 'fold', 'all-in': 'bet' };

/**
 * One column per street: the board cards that came, then the hero's and the opponent's actions in
 * order. Other players only appear as a fold count, since they are out of the hand.
 */
export function renderLineStrip(hand, villainPosition) {
  if (!hand?.log?.length) return '';
  const streets = [];
  for (const e of hand.log) {
    if (e.type === 'deal') { streets.push({ name: e.label, cards: e.cards.slice(e.label === 'Flop' ? 0 : -1), moves: [], folds: 0, pot: e.pot }); continue; }
    if (!streets.length) streets.push({ name: 'Preflop', cards: [], moves: [], folds: 0, pot: 1.5 });
    if (e.type === 'result' || e.type === 'blind') continue;
    const st = streets.at(-1);
    if (e.isHero || e.position === villainPosition) {
      st.moves.push({ who: e.isHero ? 'You' : e.position, hero: e.isHero, kind: MOVE_KIND[e.type] ?? 'check', label: e.label, amount: e.amount, share: potShare(e) });
    } else if (e.type === 'fold') st.folds += 1;
  }
  // Written newest first and laid out reversed (CSS row-reverse), so when the strip is too wide for
  // a phone it scrolls from the latest street, and the earlier ones are a swipe away.
  const legend = '<p class="ls-legend" aria-hidden="true"><span class="is-bet">↑ bet / raise</span><span class="is-call">= call</span><span class="is-check">✓ check</span><span class="is-fold">✕ fold</span></p>';
  return `<div class="ls-wrap"><ol class="line-strip" reversed aria-label="The hand so far, latest street first">${[...streets].reverse().map((st) => `
    <li class="ls-street">
      <div class="ls-head"><b>${esc(st.name)}</b>${st.cards.map(miniCard).join('')}${potTag(st.pot)}</div>
      <div class="ls-moves">${st.folds ? `<span class="ls-tile is-fold is-others" title="${st.folds} other player${st.folds > 1 ? 's' : ''} folded"><b class="ls-fold-label">${st.folds} fold${st.folds > 1 ? 's' : ''}</b></span>` : ''}${st.moves.map((m) => `<span class="ls-tile is-${m.kind} ${m.hero ? 'is-hero' : ''}" title="${esc(m.who)}: ${esc(m.label)}"><i>${esc(m.hero ? 'YOU' : m.who)}</i><b>${MOVE_GLYPH[m.kind] ?? ''}${(m.kind === 'bet' || m.kind === 'call') && m.amount > 0 ? `<small>${esc(m.amount)}</small>` : ''}</b>${shareTag(m.share)}</span>`).join('')}${st.moves.length || st.folds ? '' : '<span class="ls-wait">Your move</span>'}</div>
    </li>`).join('')}</ol>${legend}</div>`;
}
