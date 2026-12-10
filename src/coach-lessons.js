/**
 * @module coach-lessons
 * The Coach's lesson engine: plain code that decides what to teach, finds the hand from the
 * player's own play that shows it best, and runs a short Socratic conversation about it.
 *
 * The engine owns every fact. Frequencies, EVs, equities and prices come from the strategy engine
 * (`solve(spot)`, the same solver router the trainer grades with); the words come from
 * `coach-curriculum.js`. A language model (step 4, `coach-voice.js`) may later rephrase a message,
 * but only from the `facts` the engine attached to it.
 *
 * A lesson is a plain object. `startLesson()` opens one and `advanceLesson()` takes the player's
 * reply (a tapped choice id or typed text) and returns the next lesson object, with the new
 * messages appended to `messages` and the replies on offer in `choices`.
 */
import { isInPosition, rangeMatrix, updateSpot } from './game.js';
import { GRAPH_NODES, buildSpotFromGraphNode, connectedPath, getGraphNode } from './knowledge-graph.js';
import { lessonFor } from './lesson.js';
import { GLOSSARY } from './insight.js';
import { CURRICULUM, curriculumFor } from './coach-curriculum.js';
import { pickIdea } from './coach-ideas.js';

const RANKS = '23456789TJQKA';
const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };
const DAY = 24 * 60 * 60 * 1000;
const round = (x, d = 0) => (Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : null);
const cardText = (c) => `${c[0] === 'T' ? '10' : c[0]}${SUIT[c[1]] ?? ''}`;
const cardsText = (cards = []) => cards.map(cardText).join(' ');
const rankWord = (r) => ({ A: 'ace', K: 'king', Q: 'queen', J: 'jack', T: '10' }[r] ?? r);
const rankShown = (r) => (r === 'T' ? '10' : r);

/** "K7o", "QJs", "88": the hand class of two hole cards. */
export function handClass(cards = []) {
  if (cards.length !== 2) return '';
  const [a, b] = [...cards].sort((x, y) => RANKS.indexOf(y[0]) - RANKS.indexOf(x[0]));
  if (a[0] === b[0]) return a[0] + b[0];
  return `${a[0]}${b[0]}${a[1] === b[1] ? 's' : 'o'}`;
}

// ---------------------------------------------------------------------------------------------
// Facts: every number a message may use, computed from the spot and the engine's result.
// ---------------------------------------------------------------------------------------------

const COMBOS = (hand) => (hand.length === 2 ? 6 : hand.endsWith('s') ? 4 : 12);

/** Share of all 1,326 starting hands in a range (weights or a preset), in percent. */
export function rangeWidth(spot) {
  const weights = spot.opponentRangeWeights && Object.keys(spot.opponentRangeWeights).length ? spot.opponentRangeWeights : null;
  const rows = rangeMatrix(weights ?? spot.opponentRange ?? 'balanced', spot.opponentPosition, {}, spot.players ?? 6).flat();
  const combos = rows.reduce((total, { hand, weight }) => total + COMBOS(hand) * (weights ? (weights[hand] ?? 0) : weight), 0);
  return round((combos / 1326) * 100);
}

const actionFamily = (id) => (id.startsWith('bet') ? 'bet' : id);
const AGGRESSIVE = new Set(['bet', 'raise', 'all-in']);

/** The strategy's mix for a spot as rounded, labelled rows, largest first. */
export function mixOf(result) {
  return (result?.actions ?? [])
    .map((a) => ({ id: a.id, label: a.label, frequency: round(a.frequency), ev: round(a.ev, 2), size: a.size }))
    .sort((a, b) => b.frequency - a.frequency);
}

/** How often the strategy takes one family of play ('fold', 'check', 'call', 'bet', 'raise', 'all-in'). */
export function familyRate(result, family) {
  return round((result?.actions ?? []).filter((a) => actionFamily(a.id) === family).reduce((t, a) => t + a.frequency, 0));
}

/** The family of the strategy's most frequent play. */
export function leadFamily(result) {
  const totals = new Map();
  for (const a of result?.actions ?? []) totals.set(actionFamily(a.id), (totals.get(actionFamily(a.id)) ?? 0) + a.frequency);
  return [...totals].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
const VERB = { fold: ['fold', 'folds'], check: ['check', 'checks'], call: ['call', 'calls'], bet: ['bet', 'bets'], raise: ['raise', 'raises'], 'all-in': ['go all-in', 'goes all-in'] };

export function spotFacts(spot, result) {
  const mix = mixOf(result);
  const best = mix[0] ?? null;
  const aggressive = mix.filter((a) => AGGRESSIVE.has(actionFamily(a.id)) && a.id !== 'all-in')
    .sort((a, b) => b.frequency - a.frequency)[0] ?? mix.find((a) => a.id === 'all-in') ?? null;
  const invested = Math.max(0, (spot.stackDepth ?? 0) - (spot.effectiveStack ?? spot.stackDepth ?? 0));
  const risk = aggressive ? round(Math.max(0, aggressive.size - (spot.street === 'preflop' ? invested : 0)), 2) : null;
  // First in preflop nobody has bet yet: the "call" amount is the open's cost, not a price.
  const firstIn = spot.street === 'preflop' && spot.spotType === 'rfi';
  const facing = (spot.toCall ?? 0) > 0 && !firstIn;
  return {
    firstIn,
    facing,
    foldPlural: firstIn && spot.heroPosition !== 'SB',
    foldWho: firstIn ? (spot.heroPosition === 'SB' ? 'the big blind' : 'the players behind you') : spot.opponentPosition,
    hand: cardsText(spot.heroCards),
    handClass: handClass(spot.heroCards),
    board: cardsText(spot.board),
    street: spot.street,
    hero: spot.heroPosition,
    opponent: spot.opponentPosition,
    pot: round(spot.pot, 2),
    toCall: round(spot.toCall ?? 0, 2),
    final: facing ? round(spot.pot + spot.toCall, 2) : null,
    needed: facing ? round((spot.toCall / (spot.pot + spot.toCall)) * 100) : null,
    equity: round(result?.equity),
    width: rangeWidth(spot),
    inPosition: isInPosition(spot),
    mix,
    best,
    bet: aggressive && risk > 0 ? { label: aggressive.label, risk, breakEven: round((risk / (risk + spot.pot)) * 100) } : null,
    source: result?.source ?? 'Training estimate',
    exact: Boolean(result?.exact),
    bars: result?.confidence?.bars ?? null,
  };
}

// ---------------------------------------------------------------------------------------------
// What to teach next
// ---------------------------------------------------------------------------------------------

const ORDER = GRAPH_NODES.map((n) => n.id);

/**
 * The next lesson: the strongest leak the player has not just been taught, else the next spot
 * they have played but not studied, else the next spot in curriculum order.
 * @returns {{ nodeId, kind: 'leak'|'played'|'new', reason }}
 */
export function pickNextLesson(profile, { now = Date.now(), exclude = [] } = {}) {
  const skip = new Set(exclude);
  const node = (id) => profile.nodes.find((n) => n.id === id);
  const fixed = (id) => {
    const entry = profile.taught.find((t) => t.nodeId === id);
    return entry && entry.after.n >= 4 && entry.after.accuracy >= 75;
  };
  const leaks = profile.leaks
    .filter((leak) => !skip.has(leak.nodeId) && !fixed(leak.nodeId))
    .map((leak) => {
      const taught = node(leak.nodeId)?.lastTaught;
      const recent = taught && now - taught < 2 * DAY;
      return { ...leak, rank: recent ? leak.score * 0.3 : leak.score };
    })
    .sort((a, b) => b.rank - a.rank);
  if (leaks[0]) {
    const top = leaks[0].reasons[0];
    return { nodeId: leaks[0].nodeId, kind: 'leak', reason: top.text };
  }
  const untaught = profile.nodes.filter((n) => !n.lastTaught && !skip.has(n.id));
  const played = untaught.filter((n) => n.seen > 0).sort((a, b) => b.seen - a.seen)[0];
  if (played) return { nodeId: played.id, kind: 'played', reason: `You have played this ${played.seen} ${played.seen === 1 ? 'time' : 'times'} and we have not studied it yet` };
  const next = ORDER.find((id) => untaught.some((n) => n.id === id)) ?? ORDER.filter((id) => !skip.has(id))
    .sort((a, b) => (node(a)?.lastTaught ?? 0) - (node(b)?.lastTaught ?? 0))[0] ?? ORDER[0];
  return { nodeId: next, kind: 'new', reason: '' };
}

// ---------------------------------------------------------------------------------------------
// The teaching hand
// ---------------------------------------------------------------------------------------------

const BUCKET_WORDS = {
  open: { agg: 'raised', passive: 'limped', fold: 'folded' },
  facing: { agg: 'raised', passive: 'called', fold: 'folded' },
  first: { agg: 'bet', passive: 'checked', fold: 'folded' },
};
const BUCKET_OF = (id) => (id === 'fold' ? 'fold' : AGGRESSIVE.has(actionFamily(id)) ? 'agg' : 'passive');

function handSpot(template, hand) {
  if (hand.heroCards?.length !== 2) return null;
  try {
    const patch = { heroCards: hand.heroCards };
    const need = template.board.length;
    if (need && hand.board?.length >= need) patch.board = hand.board.slice(0, need);
    // Preflop, the seats are part of the hand: a UTG open is taught as UTG, not as the template's CO.
    if (template.street === 'preflop' && (template.playersInPot ?? 2) <= 2) {
      if (hand.heroPosition) patch.heroPosition = hand.heroPosition;
      if (hand.opponentPosition) patch.opponentPosition = hand.opponentPosition;
    }
    let spot = updateSpot(template, patch);
    if (spot.heroCards.join() !== hand.heroCards.join()) return null;
    if (spot.heroPosition !== template.heroPosition || spot.opponentPosition !== template.opponentPosition) {
      spot = { ...spot, activePositions: [spot.heroPosition, spot.opponentPosition] };
    }
    return spot;
  } catch {
    return null;
  }
}

/**
 * How much there is to learn from a strategy: 100 minus its leading play's share. A hand the
 * strategy always folds (or always raises) scores 0; a 50/50 mix scores 50.
 */
export function spotInterest(result) {
  const totals = new Map();
  for (const a of result?.actions ?? []) totals.set(actionFamily(a.id), (totals.get(actionFamily(a.id)) ?? 0) + a.frequency);
  const top = Math.max(0, ...totals.values());
  return totals.size ? round(100 - top) : 0;
}

/**
 * Example hands for a spot when the player has none worth teaching from: random hands preflop
 * (cheap to solve), the template's neighbours postflop (likely in range). The caller keeps the
 * ones whose decision is close.
 */
function exampleSpots(template, random) {
  if (template.street !== 'preflop') {
    return [{ spot: template }, ...contrastSpots(template).slice(0, 3).map((c) => ({ spot: c.spot }))];
  }
  // Every hand class once, walked from a random start with a stride that visits them all.
  const classes = [];
  for (let i = 0; i < RANKS.length; i += 1) {
    for (let j = i; j < RANKS.length; j += 1) {
      classes.push([RANKS[j] + 's', RANKS[i] + 'h']);
      if (i !== j) classes.push([RANKS[j] + 's', RANKS[i] + 's']);
    }
  }
  const taken = new Set(template.board);
  const out = [{ spot: template }];
  let at = Math.floor(random() * classes.length);
  for (let n = 0; n < classes.length && out.length < 40; n += 1, at = (at + 37) % classes.length) {
    const cards = classes[at];
    if (cards.some((c) => taken.has(c))) continue;
    const v = variant(template, cards, null);
    if (v) out.push({ spot: v.spot });
  }
  return out;
}

/**
 * Candidate teaching hands for a spot from the player's own records, best first: saved mistakes
 * (full spots), then played hands with their cards, then the curriculum's own example.
 */
export function teachingCandidates(profile, nodeId, { stackDepth = 100, limit = 6 } = {}) {
  const template = buildSpotFromGraphNode(nodeId, stackDepth);
  const mistakes = [...(profile.examples?.mistakesByNode?.get(nodeId) ?? [])]
    .sort((a, b) => (b.loss || 0) - (a.loss || 0))
    .map((entry) => ({ spot: entry.spot, origin: 'mistake', loss: entry.loss || 0, ts: entry.ts ?? null }));
  const played = [...(profile.examples?.handsByNode?.get(nodeId) ?? [])]
    .filter(({ hand }) => hand.heroCards?.length === 2)
    .sort((a, b) => (b.hand.ts ?? 0) - (a.hand.ts ?? 0))
    .map(({ hand, bucket }) => ({ spot: handSpot(template, hand), origin: hand.source === 'training' ? 'trainer' : 'imported', bucket, ts: hand.ts ?? null, site: hand.site }))
    .filter((c) => c.spot);
  const seen = new Set();
  const unique = [...mistakes, ...played].filter((c) => {
    const key = handClass(c.spot.heroCards) + c.spot.board.join('');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return [...unique.slice(0, limit), { spot: template, origin: 'example', ts: null }];
}

/**
 * The hand to teach from. The player's own hands come first: a saved mistake by its loss, then a
 * played hand by how far what they did was from the strategy and how close the decision is. A
 * hand with nothing to learn (they folded 7-3 offsuit and the strategy always folds it) is
 * skipped. With none left, an example hand whose decision is close, not an obvious one.
 */
export function findTeachingHand(profile, nodeId, solve, options = {}) {
  const random = options.random ?? Math.random;
  const street = getGraphNode(nodeId)?.street;
  const candidates = teachingCandidates(profile, nodeId, { ...options, limit: street === 'preflop' ? 12 : 4 });
  let best = null;
  for (const candidate of candidates.filter((c) => c.origin !== 'example')) {
    const result = solve(candidate.spot);
    if (!result?.actions?.length) continue;
    const interest = spotInterest(result);
    let gap = 0;
    let score;
    if (candidate.origin === 'mistake') score = 1000 + candidate.loss;
    else {
      if (candidate.bucket) gap = 100 - (result.actions).filter((a) => BUCKET_OF(a.id) === candidate.bucket).reduce((t, a) => t + a.frequency, 0);
      if (gap < 10 && interest < 10) continue;
      score = 200 + gap * 2 + interest;
    }
    if (!best || score > best.score) best = { ...candidate, result, gap, interest, score };
  }
  if (!best) {
    const template = candidates.find((c) => c.origin === 'example');
    const pool = exampleSpots(template.spot, random)
      .map(({ spot }) => ({ spot, result: solve(spot) }))
      .filter((c) => c.result?.actions?.length)
      .map((c) => ({ ...c, interest: spotInterest(c.result) }))
      .sort((a, b) => b.interest - a.interest);
    // Best teacher: a clear decision on the edge of the range, where a one-card change flips the
    // play (A-5 suited raises, A-5 offsuit folds). That gives a rule to keep. A coin-flip mix only
    // says "either is fine", so it is the fallback.
    const clear = pool.filter((c) => c.interest <= 30);
    const tries = [];
    const budget = template.spot.street === 'preflop' ? 10 : 2;
    for (let i = 0; i < clear.length && tries.length < budget; i += 1) tries.push(clear[(i * 7 + Math.floor(random() * clear.length)) % clear.length]);
    const edges = [...new Set(tries)].map((c) => ({ ...c, contrast: bestContrast(c.spot, c.result, solve) }))
      .filter((c) => c.contrast && leadFamily(c.contrast.result) !== c.contrast.family);
    const close = pool.filter((c) => c.interest >= Math.max(10, (pool[0]?.interest ?? 0) - 15)).slice(0, 4);
    const pick = edges.length ? edges[Math.floor(random() * edges.length)]
      : close.length ? close[Math.floor(random() * close.length)] : pool[0] ?? { spot: template.spot, result: solve(template.spot), interest: 0 };
    best = { ...template, spot: pick.spot, result: pick.result, interest: pick.interest, gap: 0, score: pick.interest, edge: Boolean(pick.contrast) };
  }
  const kind = spotFacts(best.spot, best.result);
  const words = kind.firstIn ? BUCKET_WORDS.open : kind.facing ? BUCKET_WORDS.facing : BUCKET_WORDS.first;
  return { ...best, did: best.bucket ? words[best.bucket] : null };
}

// ---------------------------------------------------------------------------------------------
// Contrasts: one card changed, solved, so the player can see what moves the decision.
// ---------------------------------------------------------------------------------------------

function variant(spot, cards, change) {
  const used = new Set(spot.board);
  if (cards.some((c) => !c || used.has(c)) || cards[0] === cards[1]) return null;
  try {
    const next = updateSpot(spot, { heroCards: cards });
    return next.heroCards.join() === cards.join() ? { spot: next, change } : null;
  } catch {
    return null;
  }
}

/** Nearby hands: the other suitedness, and the lower card a little higher or lower. */
export function contrastSpots(spot) {
  const [a, b] = [...spot.heroCards].sort((x, y) => RANKS.indexOf(y[0]) - RANKS.indexOf(x[0]));
  const taken = new Set([...spot.board, a, b]);
  const out = [];
  const pair = a[0] === b[0];
  if (!pair) {
    const suited = a[1] === b[1];
    const suit = suited ? 'shdc'.split('').find((s) => s !== a[1] && !taken.has(b[0] + s)) : (!taken.has(b[0] + a[1]) ? a[1] : null);
    if (suit) out.push(variant(spot, [a, b[0] + suit], { kind: 'suit', words: suited ? 'offsuit instead of suited' : 'suited instead of offsuit', to: handClass([a, b[0] + suit]) }));
  }
  for (const step of [2, -2, 3, -3]) {
    const r = RANKS[RANKS.indexOf(b[0]) + step];
    if (!r) continue;
    if (pair) {
      const cards = [r + a[1], r + b[1]];
      if (cards.some((c) => taken.has(c))) continue;
      out.push(variant(spot, cards, { kind: 'pair', words: `${rankShown(r)}s instead of ${rankShown(a[0])}s`, from: rankShown(a[0]), to: handClass(cards) }));
      continue;
    }
    if (r === a[0] || RANKS.indexOf(r) > RANKS.indexOf(a[0])) continue;
    const card = r + b[1];
    if (taken.has(card)) continue;
    out.push(variant(spot, [a, card], { kind: 'kicker', words: `a ${rankWord(r)} instead of the ${rankWord(b[0])}`, from: rankShown(b[0]), to: handClass([a, card]) }));
  }
  return out.filter(Boolean);
}

/** A contrast is worth asking about only when the answer changes something. */
export const CONTRAST_MIN_SHIFT = 10;

/**
 * The most instructive contrast: one that changes the leading play, else the biggest shift. None
 * when no nearby hand moves the strategy by at least CONTRAST_MIN_SHIFT points, so the Coach never
 * asks "would it fold 7-3 suited more or less?" when both always fold.
 */
export function bestContrast(spot, result, solve) {
  const family = leadFamily(result);
  if (!family) return null;
  const base = familyRate(result, family);
  let pick = null;
  for (const candidate of contrastSpots(spot).slice(0, 5)) {
    const r = solve(candidate.spot);
    if (!r?.actions?.length) continue;
    const rate = familyRate(r, family);
    const flips = leadFamily(r) !== family;
    if (!flips && Math.abs(rate - base) < CONTRAST_MIN_SHIFT) continue;
    const score = (flips ? 1000 : 0) + Math.abs(rate - base);
    if (!pick || score > pick.score) pick = { ...candidate, result: r, family, rate, base, score };
  }
  return pick;
}

// ---------------------------------------------------------------------------------------------
// The conversation
// ---------------------------------------------------------------------------------------------

// A few ways to say the scripted lines, so twenty lessons in a row don't read like one. The choice
// is fixed per lesson (from its spot and start time), so undo and re-renders never change a line.
const REVEAL_LEADS = ['Here is what the strategy does with', 'Here is the strategy with', 'The numbers for', 'What the strategy does with'];
const TRANSFER_LEADS = ['One more, so it sticks. Same spot, but now you hold', 'Your turn. Same spot, now with', 'Try this one: same spot, but you hold', 'One more hand. Same spot with'];
const CLOSE_LINES = [
  "I've added this to your lesson plan. I'll watch this spot in your next hands and tell you if it improves.",
  "That's on your lesson plan now. Play a few hands and I'll tell you if this spot gets better.",
  "Logged. Next time this spot comes up in your hands, I'll check how it went.",
];
function vary(lesson, lines) {
  const key = `${lesson.nodeId}:${lesson.startedAt ?? 0}:${lines[0]}`;
  let h = 0;
  for (let i = 0; i < key.length; i += 1) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return lines[h % lines.length];
}

const say = (text, facts = null, card = null) => ({ from: 'coach', text, ...(facts ? { facts } : {}), ...(card ? { card } : {}) });
const you = (text, meant = '') => ({ from: 'you', text, ...(meant ? { meant } : {}) });
const choice = (id, text) => ({ id, text });
const TELL = choice('tell', 'Just tell me');
const MORE = (play) => [choice('more', `More often`), choice('less', `Less often`), choice('same', `About the same`), TELL];

function bucketOfPercent(p) {
  return p < 33 ? 'low' : p <= 50 ? 'mid' : 'high';
}
const BUCKETS = [choice('low', 'Under 33%'), choice('mid', '33% to 50%'), choice('high', 'Over 50%')];
const HINT = choice('hint', 'Give me a hint');
const WALK = choice('walk', 'Work it out for me');
const PERCENT_CHOICES = [...BUCKETS, HINT, WALK];

/** How a picked action sits in a strategy mix: its main play, part of the mix, or rare. */
function actionVerdict(f, id, who = 'That') {
  const mine = f.mix.find((a) => a.id === id && a.frequency >= 1);
  // A one-bar estimate is a chart or tree guess, so the Coach says so instead of "never".
  const rough = !f.exact && (f.bars ?? 3) <= 1;
  if (!mine) {
    const label = f.mix.find((a) => a.id === id)?.label ?? choiceLabel(f, id);
    return { text: `${rough ? 'By this estimate, the strategy almost never' : 'The strategy never'} ${playVerb(id, label)} here.`, right: false };
  }
  if (mine.id === f.best?.id) return { text: `${who} is its main play.`, right: true };
  if (mine.frequency >= 10) return { text: `${mine.label} is part of the mix (${mine.frequency}%), not its main play.`, right: mine.frequency >= 30 };
  return { text: `${mine.label} is rare here (${mine.frequency}%).`, right: false };
}
/** "folds", "limps", "bets 75%", "goes all-in": what the strategy does, from a play's id and label. */
function playVerb(id, label = '') {
  const family = actionFamily(id);
  if (/^limp/i.test(label)) return 'limps';
  if (family === 'all-in') return 'goes all-in';
  const size = label.match(/\d+(?:\.\d+)?%|\d+(?:\.\d+)?\s?BB|\d+(?:\.\d+)?x/i)?.[0];
  return `${VERB[family]?.[1] ?? 'takes that line'}${size ? ` ${size}` : ''}`;
}
function choiceLabel(f, id) {
  return actionChoices(f).find((c) => c.id === `act:${id}`)?.text ?? id;
}
/** A strategy mix in words, frequency first so sizes and frequencies don't run together: "78% bet 75% pot". */
export function mixWords(mix) {
  return mix.filter((a) => a.frequency >= 1)
    .map((a) => `${a.frequency}% ${a.label.toLowerCase().replace(/(\d+(?:\.\d+)?)%/, '$1% pot')}`).join(', ');
}
const tally = (lesson, right) => ({ ...lesson, reads: { right: (lesson.reads?.right ?? 0) + (right ? 1 : 0), total: (lesson.reads?.total ?? 0) + 1 } });
// Every play the spot allows, in table order, so neither the list nor its order gives the answer away.
const TABLE_ORDER = ['fold', 'check', 'call', 'bet', 'raise', 'all-in'];
function actionChoices(f) {
  const plays = [...f.mix];
  if ((f.facing || f.firstIn) && !plays.some((a) => a.id === 'fold')) plays.push({ id: 'fold', label: 'Fold', frequency: 0 });
  if (!f.facing && !f.firstIn && !plays.some((a) => a.id === 'check')) plays.push({ id: 'check', label: 'Check', frequency: 0 });
  return plays
    .sort((a, b) => TABLE_ORDER.indexOf(actionFamily(a.id)) - TABLE_ORDER.indexOf(actionFamily(b.id)) || (a.size ?? 0) - (b.size ?? 0))
    .map((a) => choice(`act:${a.id}`, a.label));
}

function mapCard(nodeId, profile) {
  const path = connectedPath(nodeId);
  const status = (id) => profile?.nodes?.find((n) => n.id === id)?.status ?? 'unseen';
  const leak = new Set(profile?.leaks?.map((l) => l.nodeId) ?? []);
  const item = (n) => ({ id: n.id, title: n.title, status: leak.has(n.id) ? 'leak' : status(n.id) });
  return {
    type: 'map',
    focus: item(getGraphNode(nodeId)),
    before: (path.parents ?? []).map((p) => item(p.node)).slice(0, 3),
    after: (path.children ?? []).map((c) => item(c.node)).slice(0, 3),
  };
}

function lineWords(node) {
  return node.actionHistory.join(', ').replace(/, ([^,]*)$/, ' and $1').toLowerCase();
}

/** Opens a lesson on a curriculum spot. `ctx = { profile, solve, now, stackDepth, reason }`. */
export function startLesson(nodeId, ctx) {
  const node = getGraphNode(nodeId) ?? GRAPH_NODES[0];
  const course = curriculumFor(node.id);
  const teach = findTeachingHand(ctx.profile, node.id, ctx.solve, { stackDepth: ctx.stackDepth, random: ctx.random });
  const facts = spotFacts(teach.spot, teach.result);
  const lesson = {
    nodeId: node.id, title: node.title, step: 'open', startedAt: ctx.now ?? Date.now(),
    spot: teach.spot, origin: teach.origin, facts, messages: [], choices: [],
  };
  const evidence = ctx.reason ? `${ctx.reason.replace(/\.$/, '')}. ` : '';
  const where = node.street === 'preflop' ? `${facts.hero} with ${facts.hand}` : `${facts.hand} on ${facts.board}`;
  const opener = {
    mistake: `${evidence}Let's look at a spot you missed in the trainer: ${where}. It cost about ${round(teach.loss, 1)} BB against the strategy.`,
    trainer: `${evidence}Let's look at one of your hands from the trainer: ${where}.${teach.did ? ` You ${teach.did}.` : ''}`,
    imported: `${evidence}Let's look at one of your own hands${teach.site ? ` from ${teach.site}` : ''}: ${where}.${teach.did ? ` You ${teach.did}.` : ''}`,
    example: `${evidence}${evidence ? 'Let\'s work through' : 'Let\'s start with'} ${teach.edge ? 'a hand right on the edge of the range' : teach.interest >= 10 ? 'a close one' : 'a standard spot'}: ${where}.`,
  }[teach.origin];
  const handCard = { type: 'hand', heroCards: teach.spot.heroCards, board: teach.spot.board, line: lineWords(node), hero: facts.hero, opponent: facts.opponent, pot: facts.pot, toCall: facts.facing ? facts.toCall : 0 };
  const ask = teach.did
    ? `First, your read. Which of these is closest to what you were thinking when you ${teach.did}?`
    : 'First, your read. Which of these is closest to what you are thinking?';
  const intro = ctx.profile?.taught?.length ? [] : [say('How this works: you give your read, we check one number, then you see what the strategy does. Nothing is graded; a wrong read is how you learn.')];
  lesson.messages = [
    ...intro,
    say(opener, { pot: facts.pot, toCall: facts.toCall, loss: round(teach.loss, 1), reason: ctx.reason ?? '' }, handCard),
    say(ask),
  ];
  lesson.choices = [...course.thoughts.map((t, i) => choice(`thought:${i}`, t.text)), choice('unsure', "I'm not sure"), TELL];
  return lesson;
}

const MEASURE_LEADS = ["Let's check that with a number.", "Let's put a number on it.", 'Worth testing.'];
/** The statements in a curriculum reply, without its own question: the concept question asks it once. */
function statements(reply = '') {
  return (reply.match(/[^.?!]+[.?!]+/g) ?? [reply]).map((x) => x.trim()).filter((x) => !x.endsWith('?')).join(' ');
}
/** The play a line of thought names ("…so I call" → call), or null. */
export function playInText(text = '') {
  const t = text.toLowerCase();
  if (/\btoo weak\b|\bso i fold\b/.test(t)) return 'fold';
  const named = t.match(/\bso i ([\w-]+)/)?.[1] ?? t.match(/^(?:a |i )?((?:[34]-?)?bet\w*|c-?bet\w*|rais\w+|call\w*|check-?raise|check\w*|fold\w*|jam\w*|shov\w+)\b/)?.[1];
  if (!named) return null;
  return ACTION_WORDS.find(([, re]) => re.test(named))?.[0] ?? null;
}

function conceptQuestion(concept, f) {
  if (concept === 'price' && f.needed != null) {
    return { text: `You put in ${f.toCall} BB to win a pot of ${round(f.pot + f.toCall, 2)} BB. How often does that call need to win?`, choices: PERCENT_CHOICES };
  }
  if (concept === 'foldEquity' && f.bet) {
    return { text: `Say you ${f.bet.label.toLowerCase()}, risking ${f.bet.risk} BB to win the ${f.pot} BB pot. How often ${f.foldPlural ? 'do' : 'does'} ${f.foldWho} need to fold for that to profit with no help from your cards?`, choices: PERCENT_CHOICES };
  }
  if (concept === 'position') {
    return { text: `So on the next streets, who acts last: you or ${f.opponent}?`, choices: [choice('me', 'I do'), choice('them', `${f.opponent} does`), TELL] };
  }
  if (f.street !== 'preflop') {
    return { text: `Against everything ${f.opponent} can have here, how often do you think ${f.hand} wins at showdown?`, choices: PERCENT_CHOICES };
  }
  return { text: `How wide do you think ${f.opponent}'s range is here?`, choices: [choice('narrow', 'Mostly strong hands'), choice('wide', 'A wide mix'), choice('unsure', 'Not sure')] };
}

/** A nudge toward the concept question's answer that does not give it away. */
function conceptHint(concept, f) {
  if (concept === 'price' && f.needed != null) {
    return say(`Hint: divide what you put in by the pot you would win. That is ${f.toCall} ÷ ${f.final}.`, { toCall: f.toCall, final: f.final });
  }
  if (concept === 'foldEquity' && f.bet) {
    return say(`Hint: divide what you risk by what you risk plus the pot. That is ${f.bet.risk} ÷ (${f.bet.risk} + ${f.pot}).`, { risk: f.bet.risk, pot: f.pot });
  }
  return say(`Hint: think about which of ${f.opponent}'s hands you beat right now. If you beat most of them, you are over half; if you mostly need to improve, you are well under it.`);
}

/** Whether a concept answer matched the engine's number; null when the question has no right answer. */
function conceptRight(concept, f, picked) {
  if (!['low', 'mid', 'high', 'me', 'them', 'narrow', 'wide'].includes(picked)) return null;
  if (concept === 'price' && f.needed != null) return picked === bucketOfPercent(f.needed);
  if (concept === 'foldEquity' && f.bet) return picked === bucketOfPercent(f.bet.breakEven);
  if (concept === 'position') return (picked === 'me') === f.inPosition;
  if (f.street !== 'preflop') return picked === bucketOfPercent(f.equity);
  return picked === 'narrow' ? f.width <= 25 : picked === 'wide' ? f.width > 25 : null;
}

function conceptAnswer(concept, f, picked) {
  if (concept === 'price' && f.needed != null) {
    const right = bucketOfPercent(f.needed);
    const lead = picked === 'walk' ? '' : picked === right ? 'Right. ' : `${picked === 'high' || (picked === 'mid' && right === 'low') ? 'Lower' : 'Higher'} than that. `;
    const facingBet = f.facing && f.street !== 'preflop';
    const verdict = f.equity == null ? ''
      : facingBet
        ? ` Against everything ${f.opponent} can have here you win about ${f.equity}% at showdown, but ${f.opponent} bets the stronger part of that range, so against the hands that bet you win less. What decides it is whether enough of those bets are bluffs.`
        : f.equity >= f.needed
          ? ` Your hand wins about ${f.equity}% at showdown against ${f.opponent}'s range, so the raw price is covered. What is left is whether you can realize that equity.`
          : ` Your hand wins about ${f.equity}% at showdown against ${f.opponent}'s range, short of the price before anything else counts.`;
    return say(`${lead}${f.toCall} ÷ (${f.pot} + ${f.toCall}) is about ${f.needed}%. That is the share of the time a call has to win.${verdict}`, { toCall: f.toCall, pot: f.pot, final: f.final, needed: f.needed, equity: f.equity });
  }
  if (concept === 'foldEquity' && f.bet) {
    const right = bucketOfPercent(f.bet.breakEven);
    const lead = picked === 'walk' ? '' : picked === right ? 'Right. ' : `${picked === 'high' || (picked === 'mid' && right === 'low') ? 'Lower' : 'Higher'} than that. `;
    return say(`${lead}${f.bet.risk} ÷ (${f.bet.risk} + ${f.pot}) is about ${f.bet.breakEven}%. If ${f.foldWho} ${f.foldPlural ? 'fold' : 'folds'} more often than that, the bet profits even when you never win at showdown, and your hand's equity is a bonus on top.`, { risk: f.bet.risk, pot: f.pot, breakEven: f.bet.breakEven });
  }
  if (concept === 'position') {
    const lead = (picked === 'me') === f.inPosition ? 'Yes. ' : picked === 'tell' ? '' : 'Other way round. ';
    return say(f.inPosition
      ? `${lead}You act last, so you see what ${f.opponent} does before you decide. Hands realize more of their equity in position.`
      : `${lead}${f.opponent} acts last, so you decide first on every later street. That costs you some of your equity, and the strategy plays fewer marginal hands because of it.`);
  }
  if (f.street !== 'preflop') {
    const right = bucketOfPercent(f.equity);
    const lead = picked === 'walk' ? '' : picked === right ? 'About right. ' : `${picked === 'high' || (picked === 'mid' && right === 'low') ? 'Lower' : 'Higher'} than that. `;
    return say(`${lead}Against the range the strategy gives ${f.opponent} here, ${f.hand} wins about ${f.equity}% at showdown.${f.facing ? ` That counts every hand they can have; the hands that bet are stronger than that.` : ' That counts every hand they can have, not only the ones that will call a bet.'}`, { equity: f.equity });
  }
  const lead = picked === 'narrow' && f.width > 25 ? 'Wider than that. ' : picked === 'wide' && f.width <= 25 ? 'Narrower than that. ' : '';
  return say(`${lead}${f.opponent} plays about ${f.width}% of all hands here, and ${f.hand} wins about ${f.equity}% at showdown against that range.`, { width: f.width, equity: f.equity });
}

function showStep(lesson, ctx) {
  const f = lesson.facts;
  const result = ctx.solve(lesson.spot);
  const best = result?.actions?.length ? [...result.actions].sort((a, b) => b.frequency - a.frequency)[0] : null;
  const why = best ? lessonFor({ spot: lesson.spot, result, best })?.text : null;
  const guess = lesson.guess ? actionVerdict(f, lesson.guess, 'That') : null;
  if (guess) lesson = tally(lesson, guess.right);
  // A first read that already names a play ("top pair, so I call") gets its credit at the reveal.
  const readPlay = !guess && lesson.readPlay ? f.mix.find((a) => actionFamily(a.id) === lesson.readPlay) : null;
  const readRight = lesson.readPlay && !guess ? actionFamily(f.best?.id ?? '') === lesson.readPlay : null;
  if (readRight != null) lesson = tally(lesson, readRight);
  const readLine = readRight == null ? null
    : readRight ? `Your first read said ${VERB[lesson.readPlay][0]}, and that is the strategy's main play here.`
      : readPlay?.frequency >= 1 ? `Your first read said ${VERB[lesson.readPlay][0]}. That is part of the mix (${readPlay.frequency}%), not the main play.`
        : `Your first read said ${VERB[lesson.readPlay][0]}, but the strategy doesn't ${VERB[lesson.readPlay][0]} here.`;
  const messages = [
    ...(guess ? [say(`You went with ${(f.mix.find((a) => a.id === lesson.guess)?.label ?? choiceLabel(f, lesson.guess)).toLowerCase()}. ${guess.text}`, f)] : []),
    ...(readLine ? [say(readLine, f)] : []),
    // `why` is lesson.js's own sentence from the same result, so its numbers are engine facts too.
    say(`${vary(lesson, REVEAL_LEADS)} ${f.hand}: ${mixWords(f.mix)}.${why ? ` ${why}` : ''}`, { ...f, why }, {
      type: 'mix', mix: f.mix, source: f.source, exact: f.exact, bars: f.bars, hand: f.hand,
    }),
  ];
  if (f.street === 'preflop' && f.facing) {
    messages.push(say(`Want to see what ${f.opponent} is raising here? Open the range below; your hand is outlined.`, null, { type: 'range', spot: lesson.spot, title: `${f.opponent} range`, mark: f.handClass }));
  }
  const contrast = bestContrast(lesson.spot, result, ctx.solve);
  if (!contrast) return { ...lesson, step: 'transfer-ask', messages: [...lesson.messages, ...messages], choices: [choice('go', 'Keep going')] };
  messages.push(say(`Now a question about what drives it. If you had ${contrast.change.to}, ${contrast.change.words}, would the strategy ${VERB[contrast.family][0]} more often, less often, or about the same?`, { change: contrast.change }));
  return { ...lesson, step: 'contrast', contrast, messages: [...lesson.messages, ...messages], choices: MORE() };
}

function contrastActual(c) {
  const diff = c.rate - c.base;
  return Math.abs(diff) < 5 ? 'same' : diff > 0 ? 'more' : 'less';
}

function contrastReply(lesson, picked) {
  const c = lesson.contrast;
  const verb = VERB[c.family][1];
  const actual = contrastActual(c);
  const lead = picked === 'tell' ? '' : picked === actual ? 'Yes. ' : 'Not quite. ';
  const cf = spotFacts(c.spot, c.result);
  const why = {
    suit: 'Suited hands make flushes and so win bigger pots when they hit; that extra playability is often what moves a borderline hand.',
    kicker: 'A higher second card wins more often when you pair, and is dominated by fewer of the hands that continue.',
    pair: 'Bigger pairs are ahead of more of the range and face fewer overcards later.',
  }[c.change.kind] ?? '';
  const other = leadFamily(c.result);
  const instead = other && other !== c.family ? ` and ${VERB[other][1]} ${familyRate(c.result, other)}% instead` : '';
  return say(`${lead}With ${lesson.facts.hand} the strategy ${verb} ${c.base}% of the time; with ${c.change.to} it ${verb} ${c.rate}%${instead}. Equity against the range goes from ${lesson.facts.equity}% to ${cf.equity}%. ${lesson.spot.street === 'preflop' ? why : ''}`.trim(), {
    change: c.change, hand: lesson.facts.handClass, base: c.base, rate: c.rate, insteadRate: other && other !== c.family ? familyRate(c.result, other) : null, equity: lesson.facts.equity, contrastEquity: cf.equity,
  }, { type: 'compare', rows: [
    { hand: lesson.facts.hand, handClass: lesson.facts.handClass, rate: c.base, best: lesson.facts.best?.label },
    { hand: cardsText(c.spot.heroCards), handClass: c.change.to, rate: c.rate, best: cf.best?.label },
  ], verb });
}

function transferAsk(lesson, ctx) {
  const random = ctx.random ?? Math.random;
  const lead = actionFamily(lesson.facts.best?.id ?? '');
  // A new hand whose answer takes thought: a close decision, or a different play from the lesson's
  // hand. A hand that always folds, like the one before it, teaches nothing.
  const options = contrastSpots(lesson.spot)
    .filter((c) => !lesson.contrast || c.spot.heroCards.join() !== lesson.contrast.spot.heroCards.join())
    .slice(0, 4)
    .map((c) => ({ ...c, result: ctx.solve(c.spot) }))
    .filter((c) => c.result?.actions?.length)
    .map((c) => ({ ...c, interest: spotInterest(c.result), differs: leadFamily(c.result) !== lead }));
  const good = options.filter((c) => c.differs || c.interest >= 10);
  const pick = good.length ? good[Math.floor(random() * good.length)] : null;
  if (!pick) return ideaAsk(lesson, ctx);
  const result = pick.result;
  const facts = spotFacts(pick.spot, result);
  const actions = actionChoices(facts);
  return {
    ...lesson,
    step: 'transfer',
    transfer: { spot: pick.spot, facts },
    messages: [...lesson.messages, say(`${vary(lesson, TRANSFER_LEADS)} ${facts.hand}. What do you do?`, facts, {
      type: 'hand', heroCards: pick.spot.heroCards, board: pick.spot.board, hero: facts.hero, opponent: facts.opponent, pot: facts.pot, toCall: facts.facing ? facts.toCall : 0,
    })],
    choices: [...actions, TELL],
  };
}

function transferReply(lesson, picked) {
  const f = lesson.transfer.facts;
  const id = picked?.startsWith('act:') ? picked.slice(4) : null;
  const verdict = id ? ` ${actionVerdict(f, id).text}` : '';
  return say(`The strategy with ${f.hand}: ${mixWords(f.mix)}.${verdict}`, f, { type: 'mix', mix: f.mix, source: f.source, exact: f.exact, bars: f.bars, hand: f.hand });
}

function closeLesson(lesson) {
  const course = curriculumFor(lesson.nodeId);
  // When the idea was already said in full (the player asked why), the close keeps to its first line.
  const idea = lesson.ideaShown ? course.idea.split(/(?<=[.:;])\s/)[0].replace(/[:;]$/, '.') : course.idea;
  return {
    ...lesson,
    step: 'done',
    takeaway: course.idea,
    messages: [...lesson.messages,
      say(`The takeaway: ${idea}`, null, { type: 'summary', title: lesson.title, reads: lesson.reads ?? { right: 0, total: 0 }, hand: lesson.facts.hand }),
      say(vary(lesson, CLOSE_LINES))],
    choices: DONE_CHOICES,
  };
}

const DONE_CHOICES = Object.freeze([choice('next', 'Next lesson'), choice('idea', 'Big-picture question'), choice('practice', 'Practice this spot'), choice('map', 'Show me where this fits'), choice('topics', 'Pick a topic')]);

// ---------------------------------------------------------------------------------------------
// Big-picture questions (coach-ideas.js): one general idea after the hands, away from any card.
// ---------------------------------------------------------------------------------------------

/** Asks one big-picture question that fits the spot and was not asked lately. */
function ideaAsk(lesson, ctx) {
  const recent = [...(ctx.recentIdeas ?? []), ...(lesson.ideasAsked ?? [])];
  const idea = pickIdea(lesson.nodeId, { random: ctx.random ?? Math.random, recent });
  return {
    ...lesson,
    step: 'idea',
    idea,
    ideasAsked: [...(lesson.ideasAsked ?? []), idea.id],
    messages: [...lesson.messages, say(idea.ask, { figures: idea.ask })],
    choices: [...idea.options.map((o, i) => choice(`idea:${i}`, o.text)), TELL],
  };
}

function ideaReply(lesson, picked) {
  const idea = lesson.idea;
  const at = picked?.startsWith('idea:') ? Number(picked.slice(5)) : null;
  const chosen = at != null ? idea.options[at] : null;
  const right = idea.options.find((o) => o.right);
  if (chosen) lesson = tally(lesson, chosen.right);
  const lead = !chosen ? `${right.text}.` : chosen.right ? 'Yes.' : `Not quite: ${right.text[0].toLowerCase()}${right.text.slice(1)}.`;
  const text = `${lead} ${idea.explain} (More on this in ${idea.source}.)`;
  return { ...lesson, messages: [...lesson.messages, say(text, { figures: `${idea.ask} ${idea.explain}` })] };
}

/** Typed text without a language model: a few plain intents, nothing guessed. */
export function readIntent(text = '') {
  const t = text.toLowerCase().trim();
  if (!t) return { intent: 'empty' };
  if (/\b(just tell|tell me|skip|answer|show me)\b/.test(t)) return { intent: 'tell' };
  if (/\b(big.?picture|theory|general|abstract|concept) (question|one|idea)|\bquiz me\b|\bask me (a|something)/.test(t)) return { intent: 'idea' };
  if (/\b(next|another|new) (lesson|one|topic)\b/.test(t)) return { intent: 'next' };
  if (/^(undo|go back|back|take (?:that|it) back|oops|wait,? no)\b/.test(t)) return { intent: 'undo' };
  const term = /^(what(?:'?s| is| are| does)|define|meaning of|explain)\b/.test(t) ? findTerm(t) : null;
  if (term) return { intent: 'define', term };
  if (/\b(how (much|big)|what size|which size|sizing)\b/.test(t)) return { intent: 'size' };
  const topic = findTopic(t);
  if (topic && STUDY_WORDS.test(t)) return { intent: 'topic', nodeId: topic };
  if (/\bwhy\b/.test(t)) return { intent: 'why' };
  if (topic) return { intent: 'topic', nodeId: topic };
  if (UNSURE.test(t)) return { intent: 'unsure' };
  if (/\b(hint|clue|nudge)\b/.test(t)) return { intent: 'hint' };
  return { intent: 'unknown' };
}

const UNSURE = /\b(idk|i ?d(?:o|u)n'?t know|dont know|not sure|no idea|no clue|unsure|confused|lost|help|don'?t (?:get|understand)|dont (?:get|understand)|what\?*$)/;
// Terms the Coach can define in a line: the trainer's glossary plus the words lessons lean on.
const TERMS = [
  ...GLOSSARY.map(([pattern, key, def]) => [new RegExp(`\\b(?:${pattern})\\b`, 'i'), key, def]),
  [/\bc-?bet|continuation bet/i, 'c-bet', 'A continuation bet: the preflop raiser bets again on the flop.'],
  [/\b3-?bet|three.?bet/i, '3-bet', 'The first re-raise before the flop (the blinds count as the first bet and the open as the second).'],
  [/\b4-?bet|four.?bet/i, '4-bet', 'A re-raise of a 3-bet.'],
  [/fold equity/i, 'fold equity', 'The extra value a bet gets from the times the opponent folds.'],
  [/out of position|\boop\b/i, 'out of position', 'Acting first on each street after the flop, before you see what the opponent does.'],
  [/in position|\bip\b/i, 'in position', 'Acting last on each street after the flop, so you see what the opponent does first.'],
  [/check.?raise/i, 'check-raise', 'Checking, then raising after the opponent bets.'],
  [/\bbluff.?catch/i, 'bluff-catcher', 'A hand that beats only bluffs: it calls to catch them, not to beat value bets.'],
  [/\bmix(ed)?\b|\bfrequenc/i, 'mixed strategy', 'Playing the same hand more than one way at set frequencies, so the opponent cannot exploit one fixed line.'],
  [/\bgto\b|game theory/i, 'GTO', 'Game-theory optimal: a strategy that cannot be exploited. The Coach compares your plays with it.'],
];
function findTerm(t) {
  // Longest match first, so "pot odds" beats "pot" and "fold equity" beats "equity".
  const hits = TERMS.map(([re, key, def]) => ({ key, def, at: t.match(re) })).filter((x) => x.at);
  hits.sort((a, b) => b.at[0].length - a.at[0].length);
  return hits[0] ? { key: hits[0].key, def: hits[0].def } : null;
}
const STUDY_WORDS = /\b(teach|study|learn|lesson|switch|topic|work on|practi[cs]e|go over|let'?s do)\b/;
const TOPIC_WORDS = [
  [/big blind|bb defen|defend/, 'pf-bb-defend'],
  [/small blind|blind vs blind|bvb/, 'pf-bvb-open'],
  [/4-?bet|four.?bet/, 'pf-4bet-oop'],
  [/3-?bet|three.?bet|squeeze/, 'pf-3bet-ip'],
  [/open|rfi|steal/, 'pf-rfi'],
  [/check.?raise/, 'fl-srp-hu-xr'],
  [/c-?bet|continuation/, 'fl-srp-hu-dry'],
  [/probe/, 'tn-probe-oop'],
  [/barrel|turn/, 'tn-double-barrel'],
  [/bluff.?catch|hero call|river call/, 'rv-bluff-catch'],
  [/thin value|value bet/, 'rv-thin-value'],
  [/jam|shove|all.?in/, 'rv-3bp-jam'],
  [/multiway|three.?way|3.?way/, 'fl-srp-3way-cbet'],
];
function findTopic(t) {
  return TOPIC_WORDS.find(([re]) => re.test(t))?.[1] ?? null;
}

// Typed answers mapped onto the replies on offer, so a player can type instead of tapping.
const ACTION_WORDS = [
  ['all-in', /\b(jam|jams|shove|shoves|all.?in)\b/],
  ['raise', /\b(raise|raises|raising|re-?raise|check.?raise|[34]-?bet|open|opens|iso|squeeze)\b/],
  ['bet', /\b(bet|bets|betting|c-?bet|lead|barrel|donk|stab)\b/],
  ['call', /\b(call|calls|calling|flat|defend|complete|limp)\b/],
  ['check', /\b(check|checks|checking)\b/],
  ['fold', /\b(fold|folds|folding|muck)\b/],
];
const REPLY_WORDS = [
  [/\b(not sure|unsure|no idea|idk|dunno|don'?t know|no clue|just a feeling|feeling)\b/, ['unsure']],
  [/\b(hint|help|clue|nudge)\b/, ['hint']],
  [/\b(work it out|walk me|explain|show the math|show working)\b/, ['walk']],
  [/\b(the same|same|similar|no change|unchanged|equal)\b/, ['same']],
  [/\b(more|higher|up|increase|increases)\b/, ['more']],
  [/\b(less|fewer|lower|down|decrease|decreases)\b/, ['less']],
  [/\b(i do|me|myself|i act last|i am|i'm|hero|mine)\b/, ['me']],
  [/\b(they|them|they do|villain|opponent)\b/, ['them']],
  [/\b(strong|tight|narrow|premium|good hands)\b/, ['narrow']],
  [/\b(wide|loose|lots|many|anything|any two|wide mix)\b/, ['wide']],
  [/\bwhy\b/, ['why']],
  [/\b(show|yes|yep|yeah|ok|okay|sure|go|continue|keep going|reveal|ready)\b/, ['show', 'go']],
  [/\b(next|another|new)\b/, ['next']],
  [/\b(practi[cs]e|drill|train)\b/, ['practice']],
  [/\b(map|where|fits?)\b/, ['map']],
  [/\b(topics?|pick|choose|menu)\b/, ['topics']],
];
const STOP = new Set('the and you your my to is too it of for this that with so just me do have are was would will can but in on at be its im i a an what think thinking'.split(' '));
const stems = (text) => text.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)).map((w) => w.slice(0, 5));

function typedPercent(t) {
  const fraction = t.match(/(\d+)\s*\/\s*(\d+)/);
  if (fraction && Number(fraction[2]) > 0) return (Number(fraction[1]) / Number(fraction[2])) * 100;
  const number = t.match(/(\d+(?:\.\d+)?)/);
  if (number) return Number(number[1]);
  if (/\bquarter\b/.test(t)) return 25;
  if (/\bthird\b/.test(t)) return 33;
  if (/\bhalf\b/.test(t)) return 50;
  if (/\b(most|majority|usually)\b/.test(t)) return 70;
  if (/\b(rarely|seldom|almost never)\b/.test(t)) return 15;
  return null;
}

/** The reply on offer that typed text means, or null. Never a guess between two readings. */
export function matchTyped(text = '', choices = []) {
  const t = text.toLowerCase().trim();
  if (!t) return null;
  const has = (id) => choices.some((c) => c.id === id);
  if (has('low') && !/\b(hint|help|walk|explain|not sure|idk)\b/.test(t)) {
    const p = typedPercent(t);
    if (p != null && p >= 0 && p <= 100) return bucketOfPercent(p);
  }
  const acts = choices.filter((c) => c.id.startsWith('act:'));
  if (acts.length) {
    // Nothing to call or fold against means the free option: "fold" or "call" there reads as check.
    const offered = (family) => acts.some((c) => actionFamily(c.id.slice(4)) === family);
    const free = (family) => (['fold', 'call'].includes(family) && !offered(family) && offered('check') ? acts.find((c) => c.id === 'act:check').id : null);
    if (/\b(too weak|give up|not good enough|nothing)\b/.test(t)) return offered('fold') ? acts.find((c) => actionFamily(c.id.slice(4)) === 'fold').id : free('fold');
    for (const [family, re] of ACTION_WORDS) {
      if (!re.test(t)) continue;
      if (free(family)) return free(family);
      const matches = acts.filter((c) => actionFamily(c.id.slice(4)) === family
        || (family === 'raise' && actionFamily(c.id.slice(4)) === 'bet' && !acts.some((a) => a.id.slice(4) === 'raise'))
        || (family === 'bet' && c.id.slice(4) === 'raise' && !acts.some((a) => actionFamily(a.id.slice(4)) === 'bet')));
      if (!matches.length) continue;
      const size = t.match(/(\d+(?:\.\d+)?)/)?.[1];
      return (size && matches.find((c) => c.text.includes(size))?.id) ?? matches[0].id;
    }
  }
  for (const [re, ids] of REPLY_WORDS) {
    if (!re.test(t)) continue;
    const id = ids.find(has);
    if (id) return id;
  }
  const typedStems = new Set(stems(t));
  const scored = choices.map((c) => ({ id: c.id, score: stems(c.text).filter((w) => typedStems.has(w)).length }))
    .filter((c) => c.score > 0).sort((a, b) => b.score - a.score);
  if (scored[0] && scored[0].score > (scored[1]?.score ?? 0)) return scored[0].id;
  return null;
}

function typingHelp(choices) {
  const ids = choices.map((c) => c.id);
  const acts = [...new Set(choices.filter((c) => c.id.startsWith('act:')).map((c) => c.text.split(' ')[0].toLowerCase()))];
  const example = ids.includes('low') ? 'a percentage'
    : acts.length ? acts.map((a) => `"${a}"`).join(' or ')
      : ids.includes('more') ? '"more", "less" or "same"'
        : ids.includes('me') ? '"me" or "them"'
          : ids.includes('narrow') ? '"strong" or "wide"' : '';
  return `I didn't catch that one. Tap a reply${example ? `, or type ${example}` : ''}. You can also type "idk", "just tell me", "undo", "what is equity?" or a topic like "teach me 3-bet pots".`;
}

/** The five parts of a lesson, for the progress strip. */
export const LESSON_STAGES = Object.freeze(['Your read', 'The numbers', 'Your call', 'What changes it', 'Your turn', 'Big picture']);
/** How many parts of the lesson are done (0 to 6). */
export function lessonStage(lesson) {
  return { open: 0, concept: 1, 'show-ask': 2, contrast: 3, 'transfer-ask': 3, transfer: 4, idea: 5, done: 6 }[lesson?.step] ?? 0;
}

function commitQuestion(lesson, f) {
  return {
    text: `Knowing that, what do you play with ${f.hand}?`,
    choices: [...actionChoices(f), choice('show', 'Just show me'), ...(lesson.askedWhy ? [] : [choice('why', 'Why does that matter?')])],
  };
}

/**
 * The player's reply: `{ choice: id, label }` for a tapped reply or `{ text }` for typed text.
 * Returns the next lesson object. `ctx` as in `startLesson`.
 */
export function advanceLesson(lesson, input, ctx) {
  const typed = typeof input?.text === 'string';
  const intent = typed ? readIntent(input.text) : null;
  const has = (id) => lesson.choices.some((c) => c.id === id);
  let picked = input?.choice;
  if (typed && intent.intent === 'undo') return { ...lesson, request: { undo: true } };
  if (typed && !picked) {
    const study = intent.intent === 'topic' && STUDY_WORDS.test(input.text.toLowerCase());
    const aside = ['define', 'size', 'idea'].includes(intent.intent);
    picked = study || aside ? null
      : intent.intent === 'tell' ? (['tell', 'show', 'walk', 'go'].find(has) ?? matchTyped(input.text, lesson.choices))
        : matchTyped(input.text, lesson.choices);
    // "idk", "help", "hint": whatever on offer helps most at this step, so these words always work.
    if (!picked && intent.intent === 'unsure') picked = ['unsure', 'hint', 'walk', 'why', 'tell', 'show', 'go'].find(has) ?? null;
    if (!picked && intent.intent === 'hint') picked = ['hint', 'unsure', 'why', 'walk', 'tell', 'show', 'go'].find(has) ?? null;
  }
  const label = lesson.choices.find((c) => c.id === picked)?.text ?? '';
  const echo = typed ? input.text.trim() : (input?.label ?? label);
  // A typed reply that was read as one of the replies shows which one, so a misreading is visible.
  const meant = typed && picked && label && label.toLowerCase() !== echo.toLowerCase() ? label : '';
  let next = { ...lesson, messages: [...lesson.messages, ...(echo ? [you(echo, meant)] : [])] };

  if (typed && !picked) {
    if (intent.intent === 'idea') {
      if (lesson.step === 'done') return ideaAsk({ ...next, ideaAgain: true }, ctx);
      return { ...next, messages: [...next.messages, say(lesson.step === 'idea' ? 'This is one. Tap the answer you think fits, or "Just tell me".' : 'Good plan. One comes at the end of this hand, after your turn.')] };
    }
    if (intent.intent === 'why') {
      return { ...next, ideaShown: true, messages: [...next.messages, say(lesson.ideaShown ? `As I said: ${curriculumFor(lesson.nodeId).idea}` : curriculumFor(lesson.nodeId).idea)] };
    }
    if (intent.intent === 'define') {
      return { ...next, messages: [...next.messages, say(`${intent.term.key[0].toUpperCase()}${intent.term.key.slice(1)}: ${intent.term.def}`)] };
    }
    if (intent.intent === 'size') {
      const sized = lesson.facts.mix.filter((a) => /\d/.test(a.label) && a.frequency >= 1);
      const shown = ['contrast', 'transfer-ask', 'transfer', 'done'].includes(lesson.step);
      return { ...next, messages: [...next.messages, say(shown && sized.length
        ? `The sizes the strategy uses here: ${mixWords(sized)}.`
        : shown ? 'The strategy uses one size here, so sizing is not the question in this spot.'
          : 'We will see the sizes the strategy uses when it is revealed. First, the question above.', lesson.facts)] };
    }
    // A topic word alone ("raising steals the blinds") is an answer, not a request to switch:
    // switching mid-lesson takes a study word ("teach me…") or a finished lesson.
    const switching = intent.intent === 'next' || (intent.intent === 'topic'
      && (STUDY_WORDS.test(input.text.toLowerCase()) || lesson.step === 'done') && intent.nodeId !== lesson.nodeId);
    if (switching) {
      return { ...next, request: intent.intent === 'topic' ? { topic: intent.nodeId, said: echo } : { next: true } };
    }
    return { ...next, unmatched: true, messages: [...next.messages, say(typingHelp(lesson.choices))] };
  }

  const f = lesson.facts;
  switch (lesson.step) {
    case 'open': {
      if (picked === 'tell') return showStep(next, ctx);
      const thought = picked?.startsWith('thought:') ? curriculumFor(lesson.nodeId).thoughts[Number(picked.split(':')[1])] : null;
      const concept = thought?.concept ?? (f.toCall > 0 ? 'price' : 'strength');
      // First in there is no price and no single opponent range yet: every line of thought leads to fold equity.
      const usable = f.firstIn && f.bet ? 'foldEquity'
        : (concept !== 'price' || f.needed != null) && (concept !== 'foldEquity' || f.bet) ? concept : 'strength';
      const q = conceptQuestion(usable, f);
      const lead = thought ? `${statements(thought.reply) || vary(lesson, MEASURE_LEADS)} ` : 'That is fine, it is what we are here for. Let\'s start from one thing we can measure. ';
      const readPlay = thought ? playInText(thought.text) : null;
      return { ...next, step: 'concept', concept: usable, ...(readPlay ? { readPlay } : {}), messages: [...next.messages, say(`${lead}${q.text}`, f)], choices: q.choices };
    }
    case 'concept': {
      if (picked === 'hint') {
        return { ...next, hinted: true, messages: [...next.messages, conceptHint(lesson.concept, f)], choices: lesson.choices.filter((c) => c.id !== 'hint') };
      }
      const right = conceptRight(lesson.concept, f, picked);
      if (right != null) next = tally(next, right);
      next = { ...next, messages: [...next.messages, conceptAnswer(lesson.concept, f, picked)] };
      const q = commitQuestion(next, f);
      return { ...next, step: 'show-ask', messages: [...next.messages, say(q.text, { hand: f.hand })], choices: q.choices };
    }
    case 'show-ask': {
      if (picked === 'why') {
        next = { ...next, askedWhy: true, ideaShown: true, messages: [...next.messages, say(curriculumFor(lesson.nodeId).idea)] };
        return { ...next, choices: commitQuestion(next, f).choices };
      }
      if (picked?.startsWith('act:')) next = { ...next, guess: picked.slice(4) };
      return showStep(next, ctx);
    }
    case 'contrast': {
      if (['more', 'less', 'same'].includes(picked)) next = tally(next, picked === contrastActual(lesson.contrast));
      next = { ...next, messages: [...next.messages, contrastReply(lesson, picked)] };
      return transferAsk(next, ctx);
    }
    case 'transfer-ask':
      return transferAsk(next, ctx);
    case 'transfer': {
      const id = picked?.startsWith('act:') ? picked.slice(4) : null;
      if (id) next = tally(next, actionVerdict(lesson.transfer.facts, id).right);
      next = { ...next, messages: [...next.messages, transferReply(lesson, id ? picked : null)] };
      return ideaAsk(next, ctx);
    }
    case 'idea': {
      next = ideaReply(next, picked);
      return lesson.ideaAgain ? { ...next, step: 'done', ideaAgain: false, choices: DONE_CHOICES } : closeLesson(next);
    }
    case 'done': {
      if (picked === 'idea') return ideaAsk({ ...next, ideaAgain: true }, ctx);
      if (picked === 'map') return { ...next, messages: [...next.messages, say(`This is where ${lesson.title.toLowerCase()} sits among the spots around it. Tap one to study it next.`, null, mapCard(lesson.nodeId, ctx.profile))] };
      return { ...next, request: picked === 'next' ? { next: true } : picked === 'practice' ? { practice: lesson.nodeId } : picked === 'topics' ? { topics: true } : null };
    }
    default:
      return next;
  }
}

/** The lesson log entry for a finished lesson. */
export function lessonLogEntry(lesson, now = Date.now()) {
  return {
    nodeId: lesson.nodeId, ts: now, takeaway: lesson.takeaway ?? curriculumFor(lesson.nodeId).idea, hand: lesson.facts.hand, origin: lesson.origin,
    ...(lesson.ideasAsked?.length ? { ideas: lesson.ideasAsked } : {}),
  };
}

/** A map card for any spot, for the Coach's opening view. */
export { mapCard };

/** Every curriculum spot has teaching content. */
export const TEACHABLE = Object.freeze(GRAPH_NODES.filter((n) => CURRICULUM[n.id]).map((n) => n.id));
