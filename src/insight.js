// The plain-English write-up after a decision: why the leading play is right in this exact spot
// (the hand, what it faces, what the opponent's range holds, the price), then, when you picked
// something else, why your play was worse. Poker terms become tappable glossary links.
// Pure text from the spot, the strategy result and the range read (hand-read.js rangeRead).
import { safe } from './ui.js';
import { decidingFactor, handKind } from './hand-read.js';

const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };
const cardText = (c) => `${c[0] === 'T' ? '10' : c[0]}${SUIT[c[1]] ?? ''}`;
const list = (items) => new Intl.ListFormat('en').format(items);
const pct = (share) => `${Math.round(share * 100)}%`;

export const kindOf = (id = '') => (id === 'fold' ? 'fold' : id === 'check' ? 'check' : id === 'call' ? 'call'
  : id === 'all-in' ? 'shove' : id === 'raise' ? 'raise' : 'bet');
const AGGRESSIVE = new Set(['bet', 'raise', 'shove']);
const GERUND = { fold: 'folding', check: 'checking', call: 'calling', raise: 'raising', bet: 'betting', shove: 'going all-in' };
const NOUN = { fold: 'fold', check: 'check', call: 'call', raise: 'raise', bet: 'bet', shove: 'shove' };
const cap = (s) => s[0].toUpperCase() + s.slice(1);

const ONE = {
  overpairs: 'an overpair', underpairs: 'an underpair', 'top pair': 'top pair', 'weaker pairs': 'a pair below top pair',
  pairs: 'a pair', 'two pair': 'two pair', sets: 'a set', trips: 'trips', straights: 'a straight', flushes: 'a flush',
  'full houses': 'a full house', 'quads or better': 'quads', draws: 'a draw', 'no pair': 'no pair',
};

function gerund(action) {
  const kind = kindOf(action.id);
  if (action.id === 'bet-small') return 'a small bet';
  if (action.id === 'bet-large') return 'a big bet';
  return GERUND[kind];
}

/**
 * Hero equity and the break-even price, as whole percents. Equity only when it was measured: the
 * answered equity question, or on the river the range read (with no cards to come, ahead / close /
 * behind are wins, ties and losses). Earlier, the read's groups are shares of combos, not showdown
 * equity, so no number is claimed from them.
 */
function numbers(spot, read, questions) {
  const toCall = spot?.toCall ?? 0;
  const pot = spot?.pot ?? 0;
  const asked = (questions ?? []).find((q) => q.type === 'equityQuestions' && Number.isFinite(q.equity));
  const need = toCall > 0 && pot > 0 ? Math.round((toCall / (pot + toCall)) * 100) : null;
  const river = spot?.street === 'river';
  const equity = asked ? Math.round(asked.equity)
    : river && read ? Math.round((read.ahead.share + read.close.share / 2) * 100) : null;
  return { need, equity, river, closes: Boolean(asked?.closesHand) };
}

function situation(spot, opp) {
  const street = spot.street ?? 'preflop';
  const toCall = spot.toCall ?? 0;
  if (street === 'preflop') {
    if (spot.spotType === 'rfi') return `first in${spot.heroPosition ? ` from the ${spot.heroPosition}` : ''} in an unopened pot`;
    if (toCall > 0 && opp) return `facing ${opp}'s raise preflop`;
    return spot.heroPosition ? `preflop in the ${spot.heroPosition}` : 'preflop';
  }
  const texture = spot.texture && spot.texture !== 'preflop' ? `${spot.texture} ` : '';
  if (toCall > 0) {
    const before = (spot.pot ?? 0) - toCall;
    const size = before > 0 ? Math.round((toCall / before) * 100) : null;
    return `facing ${opp ? `${opp}'s ` : 'a '}${size ? `${size}% pot ` : ''}bet on this ${texture}${street}`;
  }
  return `on this ${texture}${street} with the action on you`;
}

function handPhrase(spot) {
  const cards = (spot.heroCards ?? []).map(cardText).join('');
  const board = spot.board ?? [];
  if (board.length < 3 || (spot.heroCards ?? []).length !== 2) return cards;
  return `${cards}, ${ONE[handKind(spot.heroCards, board)] ?? 'your hand'},`;
}

const kinds = (part, fallback) => (part?.kinds?.length ? list(part.kinds) : fallback);

/** The equity-versus-price sentence, when equity was measured. Before the river it is a benchmark. */
function priceLine({ need, equity, river }) {
  if (need == null || equity == null) return '';
  const later = river ? '' : ' Betting is not over, so treat this as a benchmark: later streets can add to it or take it away.';
  return `You have about ${equity}% equity against the ${need}% the pot odds ask for.${later}`;
}

/**
 * Why the leading action is right here. Claims stay to what is known: the hand, the spot, the
 * opponent's range as it reached this decision, the measured price, and the tested factor.
 * Nothing about which hands would call or fold to a raise (there is no response data for that).
 */
function whyBest(best, second, { spot, result, read, nums, opp }) {
  const kind = kindOf(best.id);
  const clear = best.frequency >= 90 ? 'a clear' : best.frequency >= 60 ? 'mostly a' : 'a close';
  const out = [`${handPhrase(spot)} ${situation(spot, opp)} is ${clear} ${NOUN[kind]}.`];
  const who = opp ? `${opp}'s range` : 'their range';
  if (read) {
    const parts = [];
    if (read.ahead.share >= 0.05) parts.push(`ahead of ${pct(read.ahead.share)} of ${who}${read.ahead.kinds.length ? ` (mostly ${list(read.ahead.kinds)})` : ''}`);
    if (read.behind.share >= 0.05) parts.push(`behind ${pct(read.behind.share)}${read.behind.kinds.length ? ` (mostly ${list(read.behind.kinds)})` : ''}`);
    if (parts.length) out.push(`Right now you are ${parts.join(' and ')}.`);
  }
  const price = priceLine(nums);
  if ((kind === 'call' || kind === 'fold') && price) {
    out.push(price);
    if (kind === 'fold' && nums.equity >= nums.need) out.push('The fold still wins: what is left to bet costs more than that equity is worth.');
    // A call below the price is not explained away: when the call closes the action, the price is
    // the whole story, so the gap is named and the spot called close.
    if (kind === 'call' && nums.equity < nums.need) out.push(nums.river || nums.closes
      ? 'That is under the price on its own, so this is a close call that rests on the strategy’s wider model of their range rather than the raw pot odds.'
      : 'That is a little under the price today; the call only works if you win more on later streets when you improve (implied odds).');
  } else if (AGGRESSIVE.has(kind)) {
    const draw = (spot.board ?? []).length >= 3 && handKind(spot.heroCards ?? [], spot.board) === 'draws';
    if (read && read.ahead.share >= 0.5) out.push(`You are ahead of most of their range as it reached this spot, which is what a ${NOUN[kind]} for value needs.`);
    else if (draw) out.push('Your hand is a draw, so this is a semi-bluff: it can win now or improve later.');
    else if (read && read.behind.share >= 0.5) out.push(`You are behind most of their range, so this ${NOUN[kind]} is a bluff.`);
  } else if (kind === 'check' && read && read.behind.share >= 0.4) {
    out.push('Much of their range beats you, so checking keeps the pot small on the way to showdown (pot control).');
  }
  const factor = decidingFactor(result.factors, best.id);
  if (factor?.lean?.reference) {
    const ref = factor.lean.reference;
    out.push(`What tips it is ${factor.label.toLowerCase()}: if we ${ref[0].toLowerCase()}${ref.slice(1)}, ${GERUND[kind]} is used ${Math.round(factor.lean.delta)} points less often.`);
  }
  if (second && best.frequency < 90 && second.frequency >= 10) {
    out.push(`It is a mix, so ${gerund(second)} is fine some of the time too.`);
  }
  return out.join(' ');
}

/** The one trade-off worth naming: why your play was worse than the leading one. */
function whyNot(alt, best, { read, nums }) {
  const a = kindOf(alt.id);
  const b = kindOf(best.id);
  const name = cap(gerund(alt));
  const ahead = kinds(read?.ahead, 'weaker hands');
  const behind = kinds(read?.behind, 'stronger hands');
  const { need, equity } = nums;
  if (AGGRESSIVE.has(a) && AGGRESSIVE.has(b)) return `${name} is close; the strategy prefers ${gerund(best)} in this spot.`;
  if (AGGRESSIVE.has(a)) {
    return read && read.behind.share >= 0.15
      ? `${name} puts more money in while ${pct(read.behind.share)} of their range (${behind}) already beats you; ${GERUND[b]} keeps the pot in line with your hand.`
      : `${name} is worth less here than ${GERUND[b]}, by the strategy's numbers.`;
  }
  if (a === 'fold') {
    if (b === 'check') return 'Folding when you can check for free is never right.';
    if (need != null && equity != null && equity >= need) return `Folding is too weak: about ${equity}% equity is more than the ${need}% you need.`;
    if (read) return `Folding is too weak: you are ahead of ${pct(read.ahead.share)} of their range, mostly ${ahead}.`;
    return 'Folding gives up a hand that is strong enough to continue.';
  }
  if (a === 'call' && b === 'fold') {
    if (need != null && equity != null) return `Calling pays ${need}% of the pot for about ${equity}% equity.`;
    return read ? `Calling puts more in when ${pct(read.behind.share)} of their range (${behind}) beats you.` : 'Calling costs more than the hand wins back.';
  }
  if (a === 'call') {
    return read && read.ahead.share >= 0.5
      ? `Calling is too passive: you are ahead of ${pct(read.ahead.share)} of their range, and a ${NOUN[b]} builds the pot while you are ahead.`
      : `Calling is worth less here than ${GERUND[b]}, by the strategy's numbers.`;
  }
  if (a === 'check') {
    return read && read.ahead.share >= 0.5
      ? `Checking keeps the pot small when you are ahead of ${pct(read.ahead.share)} of their range (${ahead}).`
      : `Checking is worth less here than ${GERUND[b]}, by the strategy's numbers.`;
  }
  return `${name} is worse here.`;
}

/**
 * The write-up: { heading, paragraphs } with paragraphs already glossary-marked HTML, or null.
 * The leading play, then one trade-off: your own pick, when it was not the leading play. `chosen`
 * is the hero's action, when graded. Frequencies and EV are left to the action graphic.
 */
export function decisionInsight({ spot, result, read = null, chosen = null, questions = null, full = true, brief = false, tone = null }) {
  const actions = [...(result?.actions ?? [])].sort((x, y) => y.frequency - x.frequency);
  const best = actions[0];
  if (!best || !spot) return null;
  const opp = read?.position ?? spot.opponentPosition ?? '';
  const ctx = { spot, result, read, nums: numbers(spot, read, questions), opp };
  const mine = chosen && actions.find((x) => x.id === chosen.id);
  const other = mine && kindOf(mine.id) !== kindOf(best.id) ? mine : null;
  // Your pick counts as part of a mix (not a mistake) when the verdict accepted it, or the
  // strategy plays it a real share of the time.
  const accepted = other && (tone ? tone !== 'miss' : other.frequency >= 10);
  const paragraphs = [];
  // brief: an obvious spot played right gets just what it is and where you stand.
  if (brief && !other) return { heading: `Why ${GERUND[kindOf(best.id)]}`, paragraphs: glossify([whyBest(best, null, ctx).split(/(?<=\.)\s+/).slice(0, 2).join(' ')]) };
  if (full) paragraphs.push(whyBest(best, accepted ? null : actions[1], ctx));
  if (accepted) paragraphs.push(alsoFine(other, best));
  else if (other) paragraphs.push(whyNot(other, best, ctx));
  if (!paragraphs.length) return null;
  const B = GERUND[kindOf(best.id)];
  const heading = accepted ? `Why ${B} or ${GERUND[kindOf(other.id)]}`
    : other ? `Why ${B}, not ${GERUND[kindOf(other.id)]}` : `Why ${B}`;
  return { heading, paragraphs: glossify(paragraphs) };
}

/** Your pick was the other half of a mix: the trade-off between the two, with no blame. */
function alsoFine(mine, best) {
  const a = kindOf(mine.id);
  const b = kindOf(best.id);
  const name = cap(gerund(mine));
  const lead = `${name} is part of the strategy here too; the two plays are close.`;
  if (AGGRESSIVE.has(a) !== AGGRESSIVE.has(b)) {
    const [hard, soft] = AGGRESSIVE.has(a) ? [a, b] : [b, a];
    return `${lead} ${cap(GERUND[hard])} puts the decision on them now; ${GERUND[soft]} keeps the pot smaller and lets you see what comes next. Mixing both keeps your play hard to read.`;
  }
  return `${lead} Mixing both keeps your play hard to read.`;
}

// ---------- glossary ----------
export const GLOSSARY = [
  ['pot odds', 'pot odds', 'The share of the final pot you have to put in to call. If your chance of winning is higher, the call makes money.'],
  ['implied odds', 'implied odds', 'Chips you expect to win on later streets when you hit, on top of what is in the pot now.'],
  ['equity', 'equity', 'Your share of the pot if all the cards were dealt out: how often you win, counting ties as half.'],
  ['range', 'range', 'All the hands a player could have here, given how they played so far.'],
  ['semi-bluff', 'semi-bluff', 'A bet with a hand that is behind now but can improve: it wins when they fold, and sometimes when called.'],
  ['bluff', 'bluff', 'A bet with a hand that rarely wins at showdown, made to get better hands to fold.'],
  ['value', 'value', 'Betting or raising to get called by worse hands.'],
  ['pot control', 'pot control', 'Checking or calling to keep the pot small with a hand that wants a showdown but cannot stand big bets.'],
  ['showdown', 'showdown', 'When the betting ends and the remaining hands are shown to see who wins.'],
  ['free card', 'free card', 'A turn or river card the opponent sees without paying, because nobody bet.'],
  ['overpair', 'overpair', 'A pocket pair higher than every card on the board.'],
  ['underpair', 'underpair', 'A pocket pair lower than the highest card on the board.'],
  ['top pair', 'top pair', 'A pair made with the highest card on the board.'],
  ['two pair', 'two pair', 'Two different pairs, using at least one of your cards.'],
  ['sets?', 'set', 'Three of a kind made with a pocket pair and one matching board card. Well hidden and very strong.'],
  ['trips', 'trips', 'Three of a kind made with one of your cards and a pair on the board.'],
  ['draws?', 'draw', 'A hand that is not made yet but can become a straight or a flush on a later card.'],
  ['EV', 'EV', 'Expected value: what an action wins or loses on average, in big blinds.'],
  ['dry', 'dry', 'A board with few straight or flush draws, so hands change little on later cards.'],
  ['wet', 'wet', 'A board with many straight and flush draws, so the best hand often changes on later cards.'],
  ['monotone', 'monotone', 'A flop with all three cards of one suit.'],
  ['paired', 'paired', 'A board with two cards of the same rank.'],
  ['blockers', 'blockers', 'Cards in your hand that make some of the opponent’s hands impossible.'],
  ['SPR', 'SPR', 'Stack-to-pot ratio: the effective stack divided by the pot. Low SPR means stacks go in easily.'],
];

const TERM_RE = new RegExp(`\\b(${GLOSSARY.map(([p]) => p).join('|')})\\b`, 'gi');
const DEF = new Map();
for (const [pattern, key, def] of GLOSSARY) DEF.set(key, def);
function keyFor(word) {
  const lower = word.toLowerCase();
  for (const [pattern, key] of GLOSSARY) if (new RegExp(`^(?:${pattern})$`, 'i').test(lower)) return key;
  return null;
}

/** Escapes each paragraph and links the first use of each glossary term across them all. */
export function glossify(paragraphs) {
  const used = new Set();
  return paragraphs.map((text) => safe(text).replace(TERM_RE, (word) => {
    const key = keyFor(word);
    // Case matters for EV and SPR (they are abbreviations).
    if (!key || used.has(key) || ((key === 'EV' || key === 'SPR') && word !== key)) return word;
    used.add(key);
    return `<button type="button" class="gl-term" data-gloss="${safe(key)}">${word}</button>`;
  }));
}

export function glossaryDefinition(key) { return DEF.get(key) ?? ''; }

/** One delegated listener: tapping a term shows its definition under it; any other tap closes it. */
export function installGlossary(doc = globalThis.document) {
  if (!doc || doc.__glossary) return;
  doc.__glossary = true;
  let pop = null;
  const close = () => { pop?.remove(); pop = null; };
  doc.addEventListener('click', (event) => {
    const term = event.target.closest?.('.gl-term');
    if (!term) { if (!event.target.closest?.('.gl-pop')) close(); return; }
    event.preventDefault();
    event.stopPropagation();
    const same = pop && pop.dataset.for === term.dataset.gloss;
    close();
    if (same) return;
    pop = doc.createElement('div');
    pop.className = 'gl-pop';
    pop.dataset.for = term.dataset.gloss;
    pop.setAttribute('role', 'tooltip');
    pop.innerHTML = `<b>${safe(term.dataset.gloss)}</b><p>${safe(glossaryDefinition(term.dataset.gloss))}</p>`;
    doc.body.append(pop);
    const r = term.getBoundingClientRect();
    const w = Math.min(280, doc.documentElement.clientWidth - 24);
    pop.style.width = `${w}px`;
    pop.style.left = `${Math.max(12, Math.min(r.left + r.width / 2 - w / 2, doc.documentElement.clientWidth - w - 12))}px`;
    const below = r.bottom + 8;
    const h = pop.offsetHeight;
    pop.style.top = `${below + h > doc.documentElement.clientHeight - 8 ? r.top - h - 8 : below}px`;
  }, true);
  doc.addEventListener('keydown', (event) => { if (event.key === 'Escape') close(); });
  doc.addEventListener('scroll', close, true);
}

/** The write-up as HTML for the explanation column. */
export function insightHtml(insight) {
  if (!insight) return '';
  return `<div class="decision-insight">
    ${insight.paragraphs.map((p) => `<p>${p}</p>`).join('')}
  </div>`;
}
