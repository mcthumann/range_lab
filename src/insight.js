// The plain-English write-up after a decision: why the leading play is right in this exact spot
// (the hand, what it faces, what the opponent's range holds, the price), then, when you picked
// something else, why your play was worse. Poker terms become tappable glossary links.
// Pure text from the spot, the strategy result and the range read (hand-read.js rangeRead).
import { safe } from './ui.js';
import { decidingFactor, handKind, relativeKinds } from './hand-read.js';
import { getBoardTexture } from './game.js';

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

// A call into an unopened pot preflop is a limp, and is named that way.
const isLimp = (id, spot) => id === 'call' && spot?.street === 'preflop' && spot?.spotType === 'rfi';
const gerundFor = (id, spot) => (isLimp(id, spot) ? 'limping' : GERUND[kindOf(id)]);

function gerund(action, spot = null) {
  if (isLimp(action.id, spot)) return 'limping';
  const kind = kindOf(action.id);
  if (action.id === 'bet-small') return 'a small bet';
  if (action.id === 'bet-large') return 'a big bet';
  return GERUND[kind];
}

/**
 * Hero equity and the break-even price, as whole percents. Equity only when it was measured: the
 * exact solve's showdown equity (against the hands that reach this decision, so a bet's range, not
 * the whole starting range), else the answered equity question. The range read's groups are shares
 * of the starting range: facing a river bet they overstate how often you win (JJ is ahead of 67% of
 * the range but wins 31% against the hands that bet), so no equity is claimed from them.
 * `rangeEquity` is the read's share, kept to contrast with the solver number when the two differ.
 */
function numbers(spot, read, questions, result = null) {
  const toCall = spot?.toCall ?? 0;
  const pot = spot?.pot ?? 0;
  const asked = (questions ?? []).find((q) => q.type === 'equityQuestions' && Number.isFinite(q.equity));
  const need = Number.isFinite(asked?.needed) ? Math.round(asked.needed)
    : toCall > 0 && pot > 0 ? Math.round((toCall / (pot + toCall)) * 100) : null;
  const river = spot?.street === 'river';
  const solved = result?.exact && Number.isFinite(result?.solverMeta?.equity) ? result.solverMeta.equity : null;
  const equity = solved != null ? Math.round(solved) : asked ? Math.round(asked.equity) : null;
  const rangeEquity = river && read ? Math.round((read.ahead.share + read.close.share / 2) * 100) : null;
  const closes = asked?.closesHand ?? (river && (solved != null || Boolean(read)));
  return { need, equity, closes, solved: solved != null, rangeEquity };
}

function situation(spot, opp) {
  const street = spot.street ?? 'preflop';
  const toCall = spot.toCall ?? 0;
  if (street === 'preflop') {
    if (spot.spotType === 'rfi') return `first in${spot.heroPosition ? ` from the ${spot.heroPosition}` : ''} in an unopened pot`;
    if (toCall > 0 && opp) return `facing ${opp}'s raise preflop`;
    return spot.heroPosition ? `preflop in the ${spot.heroPosition}` : 'preflop';
  }
  const tex = spot.texture && spot.texture !== 'preflop' ? spot.texture : getBoardTexture(spot.board ?? []);
  const texture = tex ? `${tex} ` : '';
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

const kinds = (part, fallback, side = '', heroKind = '') => (part?.kinds?.length ? list(relativeKinds(part.kinds, side, heroKind)) : fallback);

/** The equity-versus-price sentence, when equity was measured. Before the river it is a benchmark. */
function priceLine({ need, equity, closes, solved }) {
  if (need == null || equity == null) return '';
  const later = closes ? '' : ' More betting can follow, so the price is a benchmark for reaching showdown.';
  return solved
    ? `You have about ${equity}% equity against the hands that take this line; the pot odds ask for ${need}%.${later}`
    : `You have about ${equity}% equity against the ${need}% the pot odds ask for.${later}`;
}

/** Shares by kind of play: two bet sizes are one decision to bet, split across sizes. */
function kindShares(actions) {
  const out = new Map();
  for (const a of actions) {
    const k = AGGRESSIVE.has(kindOf(a.id)) ? 'aggressive' : kindOf(a.id);
    out.set(k, (out.get(k) ?? 0) + (a.frequency ?? 0));
  }
  return out;
}
/** "a 75% pot bet", "a raise to 15.7 BB", "all-in": one action's size in words. */
function sizeName(action, spot) {
  if (action.id === 'all-in') return 'all-in';
  const pot = spot.pot ?? 0;
  if ((spot.toCall ?? 0) > 0) return `a raise to ${Math.round(((spot.heroCommitted ?? 0) + action.size) * 10) / 10} BB`;
  return pot > 0 ? `${Math.round((action.size / pot) * 100)}% pot` : `${action.size} BB`;
}
const kindKey = (id) => (AGGRESSIVE.has(kindOf(id)) ? 'aggressive' : kindOf(id));

function actionTradeoff(kind, spot) {
  const [first, second] = spot.heroCards ?? [];
  const pocketPair = spot.street === 'preflop' && first && second && first[0] === second[0];
  const suitedAce = spot.street === 'preflop' && first && second && first[1] === second[1] && (first[0] === 'A' || second[0] === 'A');
  if (kind === 'call') {
    if (pocketPair) return 'Calling plays this pocket pair for the current price, with a chance to flop a set.';
    if (suitedAce) return 'Calling takes the suited ace to the flop at the current price. It can pick up a draw to the nut flush.';
    return 'Calling keeps the hands that made the wager in the pot at the current price.';
  }
  if (kind === 'fold') return 'Folding saves the chips needed to continue against the range taking this line.';
  if (kind === 'check') return spot.street === 'river'
    ? 'Checking gives you a chance to show down at the current pot size.'
    : 'Checking keeps the pot smaller while there are still cards to come.';
  if (kind === 'shove') return spot.effectiveStack <= spot.pot
    ? 'With at most a pot-sized stack left, moving all-in puts the whole decision on this street.'
    : 'Going all-in puts the decision on the opponent now and takes later betting out of play.';
  return 'A wager can win the pot immediately or build it when worse hands continue.';
}

/**
 * Why the leading action is right here. Claims stay to what is known: the hand, the spot, the
 * opponent's range as it reached this decision, the measured price, and the tested factor.
 * Nothing about which hands would call or fold to a raise (there is no response data for that).
 */
function whyBest(best, second, { spot, result, read, nums, opp }) {
  const kind = kindOf(best.id);
  const priced = nums.equity != null && nums.need != null;
  const conflicts = priced && nums.closes && ((kind === 'call' && nums.equity < nums.need) || (kind === 'fold' && nums.equity > nums.need));
  // How clear the play is counts every size of it: 59% big bet + 36% small bet is a 95% bet.
  const share = kindShares(result.actions ?? [best]).get(kindKey(best.id)) ?? best.frequency;
  const clear = share >= 90 ? 'a clear' : share >= 60 ? 'mostly a' : 'a close';
  const hand = `${handPhrase(spot)} ${situation(spot, opp)}`;
  const out = [conflicts ? `The strategy favors ${GERUND[kind]} with ${hand}.` : `${hand} is ${clear} ${NOUN[kind]}.`];
  if (conflicts) out.push('At this price, the equity estimate and the strategy recommendation point in different directions.');
  const who = opp ? `${opp}'s range` : 'their range';
  if (read) {
    const parts = [];
    const mineKind = (spot.board ?? []).length >= 3 && (spot.heroCards ?? []).length === 2 ? handKind(spot.heroCards, spot.board) : '';
    if (read.ahead.share >= 0.05) parts.push(`ahead of ${pct(read.ahead.share)} of ${who}${read.ahead.kinds.length ? ` (mostly ${kinds(read.ahead, '', 'ahead', mineKind)})` : ''}`);
    if (read.behind.share >= 0.05) parts.push(`behind ${pct(read.behind.share)}${read.behind.kinds.length ? ` (mostly ${kinds(read.behind, '', 'behind', mineKind)})` : ''}`);
    if (parts.length) out.push(`Right now you are ${parts.join(' and ')}.`);
    // The read covers their whole range; a bet narrows it. Say so when the solve shows it matters.
    if (nums.solved && nums.rangeEquity != null && (spot.toCall ?? 0) > 0 && nums.rangeEquity - nums.equity >= 15) {
      out.push('That counts their whole range, but this bet comes mostly from the hands that beat you.');
    }
  }
  const price = priceLine(nums);
  if ((kind === 'call' || kind === 'fold') && price) {
    out.push(price);
    const margin = nums.equity - nums.need;
    if (nums.closes && !conflicts && Math.abs(margin) <= 3) {
      out.push(kind === 'call'
        ? `It is a thin call: your equity clears the price by only ${Math.max(1, Math.round(margin))} point${Math.round(margin) > 1 ? 's' : ''}, so a little less bluffing from them would make it a fold.`
        : `It is a thin fold: your equity is only ${Math.max(1, Math.round(-margin))} point${Math.round(-margin) > 1 ? 's' : ''} short of the price.`);
    } else if (nums.closes && !conflicts) out.push(kind === 'call'
      ? 'The call ends the betting, so reaching that price is what matters against the modeled range.'
      : 'The call ends the betting. Folding saves the chips you would have paid for this showdown.');
  } else if (AGGRESSIVE.has(kind)) {
    const draw = (spot.board ?? []).length >= 3 && handKind(spot.heroCards ?? [], spot.board) === 'draws';
    if (draw) out.push('A bet with this draw can win the pot now if they fold and still has a way to improve when called.');
    else if (read && read.ahead.share >= 0.5) {
      const bets = (result.actions ?? []).filter((a) => a.id === 'bet-small' || a.id === 'bet-large');
      const small = bets.find((a) => a.id === 'bet-small');
      const large = bets.find((a) => a.id === 'bet-large');
      out.push(result.exact && small && large && best.id === 'bet-small' && small.ev > large.ev
        ? 'This is thin value: a small bet still gets called by enough worse hands, while a big one would fold most of them.'
        : 'A bigger pot helps here when enough worse hands continue.');
    }
    else if (read && read.behind.share >= 0.5) out.push('A bet can earn its keep if it makes enough better hands fold.');
  } else if (kind === 'check' && read && read.behind.share >= 0.4) {
    out.push('Much of their range beats you, so checking keeps the pot small on the way to showdown (pot control).');
  }
  const factor = decidingFactor(result.factors, best.id);
  if (factor?.lean?.reference) {
    const ref = factor.lean.reference;
    out.push(`${cap(GERUND[kind])} loses support in the tested comparison where we ${ref[0].toLowerCase()}${ref.slice(1)}.`);
  }
  if (out.length === 1 && spot.street === 'preflop' && spot.spotType === 'rfi') {
    out.push(kind === 'fold' ? 'You can pass for free here. An open would risk chips with players still to act.'
      : 'Opening gives you a chance to win the blinds immediately and takes the initiative if someone calls.');
  }
  if (out.length === 1) out.push(actionTradeoff(kind, spot));
  if (second && best.frequency < 90 && second.frequency >= 10) {
    out.push(kindKey(second.id) === kindKey(best.id) && second.id !== best.id
      ? `The ${NOUN[kind]} is split between sizes: ${sizeName(best, spot)} ${Math.round(best.frequency)}% of the time and ${sizeName(second, spot)} ${Math.round(second.frequency)}%.`
      : `It is a mix, so ${gerund(second)} is fine some of the time too.`);
  }
  return out.join(' ');
}

/** The one trade-off worth naming: why your play was worse than the leading one. */
function whyNot(alt, best, ctx) {
  const text = whyNotText(alt, best, ctx);
  const { result, spot } = ctx;
  const top = (result?.actions ?? []).reduce((m, a) => (!m || a.ev > m.ev ? a : m), null);
  if (!result?.exact || !top || !Number.isFinite(alt.ev)) return text;
  const lost = Math.round((top.ev - alt.ev) * 100) / 100;
  if (lost < 0.05) return text;
  return `${result.exploitActive ? 'With the adjustment' : 'By the solve'}, ${gerund(alt, spot)} is worth ${BB(alt.ev)} and ${gerund(top, spot)} ${BB(top.ev)}, so it gives up about ${BB(lost)}. ${text}`;
}

function whyNotText(alt, best, { spot, read, nums }) {
  const a = kindOf(alt.id);
  const b = kindOf(best.id);
  const name = cap(gerund(alt, spot));
  const mineKind = (spot.board ?? []).length >= 3 && (spot.heroCards ?? []).length === 2 ? handKind(spot.heroCards, spot.board) : '';
  const ahead = kinds(read?.ahead, 'weaker hands', 'ahead', mineKind);
  const behind = kinds(read?.behind, 'stronger hands', 'behind', mineKind);
  if (isLimp(alt.id, spot) && AGGRESSIVE.has(b)) {
    return 'Limping into an unopened pot lets the blinds see a cheap flop and gives up the chance to take the pot right away. Raising first in wins the blinds when everyone folds and gives you the initiative when someone calls.';
  }
  const { need, equity } = nums;
  if (AGGRESSIVE.has(a) && AGGRESSIVE.has(b)) return `${name} is close; the strategy prefers ${gerund(best)} in this spot.`;
  if (AGGRESSIVE.has(a)) {
    return read && read.behind.share >= 0.15
      ? `${name} puts more money in while ${pct(read.behind.share)} of their range (${behind}) already beats you; ${GERUND[b]} keeps the pot in line with your hand.`
      : `${name} commits more chips here. ${actionTradeoff(b, spot)}`;
  }
  if (a === 'fold') {
    if (b === 'check') return 'Folding when you can check for free is never right.';
    if (nums.closes && need != null && equity != null && equity > need) return 'The modeled equity clears this closing price, so folding gives up the chance to collect your share.';
    if (read) return `Folding is too weak: you are ahead of ${pct(read.ahead.share)} of their range, mostly ${ahead}.`;
    return `Folding gives up the pot with ${handPhrase(spot).replace(/,$/, '')}. ${actionTradeoff(b, spot)}`;
  }
  if (a === 'call' && b === 'fold') {
    if (need != null && equity != null) return `Calling pays ${need}% of the pot for about ${equity}% equity.`;
    return read ? `Calling puts more in when ${pct(read.behind.share)} of their range (${behind}) has the edge.`
      : `Calling would put in another ${spot.toCall} BB with ${handPhrase(spot).replace(/,$/, '')}. ${actionTradeoff(b, spot)}`;
  }
  if (a === 'call') {
    return read && read.ahead.share >= 0.5
      ? `Calling is too passive: you are ahead of ${pct(read.ahead.share)} of their range, and a ${NOUN[b]} builds the pot while you are ahead.`
      : `Calling is worth less here than ${GERUND[b]}, by the strategy's numbers.`;
  }
  if (a === 'check') {
    return read && read.ahead.share >= 0.5
      ? `Checking keeps the pot small when you are ahead of ${pct(read.ahead.share)} of their range (${ahead}).`
      : `Checking leaves the pot at its current size. ${actionTradeoff(b, spot)}`;
  }
  return `${name} is worse here.`;
}

/**
 * The write-up: { heading, paragraphs } with paragraphs already glossary-marked HTML, or null.
 * The leading play, then one trade-off: your own pick, when it was not the leading play. `chosen`
 * is the hero's action, when graded. Frequencies and EV are left to the action graphic.
 */
export function decisionInsight({ spot, result, read = null, chosen = null, questions = null, full = true, brief = false, tone = null, reasoning = null }) {
  const actions = [...(result?.actions ?? [])].sort((x, y) => y.frequency - x.frequency);
  const best = actions[0];
  if (!best || !spot) return null;
  const opp = read?.position ?? spot.opponentPosition ?? '';
  const ctx = { spot, result, read, nums: numbers(spot, read, questions, result), opp };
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
  if (full) {
    const deeper = reasonedParagraph(best, ctx, reasoning);
    if (deeper) paragraphs.push(deeper);
  }
  if (!paragraphs.length) return null;
  const B = gerundFor(best.id, spot);
  const heading = accepted ? `Why ${B} or ${gerundFor(other.id, spot)}` : `Why ${B} fits here`;
  return { heading, paragraphs: glossify(paragraphs) };
}

const BB = (x) => `${Math.round(x * 100) / 100} BB`;

/**
 * The deeper "why" from the solve itself: why a mix is a mix (the EVs are level), what a bluff has
 * to achieve, how nearby hands in your range play the same spot and what your cards block
 * (reasoning.js), and what the opponent-type adjustment changed. Exact solves only for EV claims.
 */
function reasonedParagraph(best, { spot, result }, reasoning) {
  const out = [];
  const acts = result?.actions ?? [];
  // A real mix: the best EV of each kind of play is within a fraction of a big blind.
  if (result?.exact && !result.exploitActive) {
    const byKind = new Map();
    for (const a of acts) {
      const k = kindKey(a.id);
      const prev = byKind.get(k);
      if (!prev || a.frequency > prev.frequency) byKind.set(k, { ...a, share: (prev?.share ?? 0) + a.frequency });
      else prev.share += a.frequency;
    }
    const played = [...byKind.values()].filter((a) => a.share >= 10).sort((a, b) => b.share - a.share);
    if (played.length >= 2 && Math.abs(played[0].ev - played[1].ev) <= Math.max(0.15, (spot.pot ?? 0) * 0.01)) {
      const [x, y] = played;
      out.push(`${cap(gerundFor(x.id, spot))} and ${gerundFor(y.id, spot)} are worth almost the same here (${BB(x.ev)} and ${BB(y.ev)}), which is why the solver mixes them: either is fine, and mixing keeps your range hard to read.`);
    }
  }
  // A river bluff: the fold rate the bet needs, from the price alone.
  if (spot.street === 'river' && !(spot.toCall > 0) && AGGRESSIVE.has(kindOf(best.id)) && result?.exact
    && Number.isFinite(result.solverMeta?.equity) && result.solverMeta.equity <= 15 && best.size > 0) {
    const need = Math.round((best.size / ((spot.pot ?? 0) + best.size)) * 100);
    const bet = best.id === 'all-in' ? 'going all-in' : `a ${sizeName(best, spot)} bet`;
    out.push(`As a bluff, ${bet} risks ${BB(best.size)} to win ${BB(spot.pot)}, so it only has to make them fold ${need}% of the time to break even.`);
  }
  const lines = reasoning?.lines ?? [];
  if (lines.length) out.push(result?.exploitActive ? `In the baseline solve, ${lines[0]}` : lines[0], ...lines.slice(1));
  if (reasoning?.blocker) out.push(reasoning.blocker);
  // The opponent-type adjustment: what it changed against the baseline.
  if (result?.exploitActive && result.exploit) {
    const base = [...(result.gtoActions ?? [])].sort((a, b) => b.frequency - a.frequency)[0];
    const ex = result.exploit;
    const playName = (a) => (kindKey(a.id) === 'aggressive' && a.id !== 'all-in' && a.size > 0 && !(spot.toCall > 0) ? `a ${sizeName(a, spot)} bet` : gerundFor(a.id, spot));
    const moved = base && base.id !== best.id
      ? ` The baseline plays ${playName(base)} most (${Math.round(base.frequency)}%); against this player the adjustment moves to ${playName(best)} (${Math.round(best.frequency)}%).`
      : base ? ` The baseline already prefers ${playName(base)}; the adjustment only shifts the mix.` : '';
    out.push(`Against a ${ex.profileLabel}: ${ex.note}${moved}`);
  }
  return out.join(' ');
}

/** Your pick was the other half of a mix: the trade-off between the two, with no blame. */
function alsoFine(mine, best) {
  const a = kindOf(mine.id);
  const b = kindOf(best.id);
  const name = cap(gerund(mine));
  const close = Math.abs(mine.ev - best.ev) <= 0.1;
  const lead = `${name} is part of the strategy here too.${close ? ' The two plays have similar expected value.' : ''}`;
  if (a === 'fold' || b === 'fold') return `${lead} Folding saves the call price. Continuing keeps your chance of winning the pot.`;
  if (AGGRESSIVE.has(a) !== AGGRESSIVE.has(b)) {
    const [hard, soft] = AGGRESSIVE.has(a) ? [a, b] : [b, a];
    return `${lead} ${cap(GERUND[hard])} puts the decision on them now. ${cap(GERUND[soft])} keeps the pot smaller.`;
  }
  return lead;
}

// ---------- glossary ----------
export const GLOSSARY = [
  ['pot odds', 'pot odds', 'The share of the final pot you put in to call. When the call ends the betting, this is the showdown equity needed to break even.'],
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
    return `<button type="button" class="gl-term" data-gloss="${safe(key)}" aria-expanded="false">${word}</button>`;
  }));
}

export function glossaryDefinition(key) { return DEF.get(key) ?? ''; }

/** One delegated listener: tapping a term shows its definition under it; any other tap closes it. */
export function installGlossary(doc = globalThis.document) {
  if (!doc || doc.__glossary) return;
  doc.__glossary = true;
  let pop = null;
  let trigger = null;
  const close = () => {
    trigger?.setAttribute('aria-expanded', 'false');
    trigger?.removeAttribute('aria-describedby');
    trigger = null;
    pop?.remove();
    pop = null;
  };
  doc.addEventListener('click', (event) => {
    const term = event.target.closest?.('.gl-term');
    if (!term) { if (!event.target.closest?.('.gl-pop')) close(); return; }
    event.preventDefault();
    event.stopPropagation();
    const same = trigger === term;
    close();
    if (same) return;
    pop = doc.createElement('div');
    trigger = term;
    pop.className = 'gl-pop';
    pop.id = 'active-glossary-definition';
    pop.setAttribute('role', 'tooltip');
    term.setAttribute('aria-expanded', 'true');
    term.setAttribute('aria-describedby', pop.id);
    pop.innerHTML = `<b>${safe(term.dataset.gloss)}</b><p>${safe(glossaryDefinition(term.dataset.gloss))}</p>`;
    (term.closest('[role="dialog"]') ?? doc.body).append(pop);
    const r = term.getBoundingClientRect();
    const w = Math.min(280, doc.documentElement.clientWidth - 24);
    pop.style.width = `${w}px`;
    pop.style.left = `${Math.max(12, Math.min(r.left + r.width / 2 - w / 2, doc.documentElement.clientWidth - w - 12))}px`;
    const below = r.bottom + 8;
    const h = pop.offsetHeight;
    pop.style.top = `${Math.max(8, below + h > doc.documentElement.clientHeight - 8 ? r.top - h - 8 : below)}px`;
  }, true);
  doc.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !pop?.isConnected) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    close();
  }, true);
  doc.addEventListener('scroll', close, true);
}

/** The write-up as HTML for the explanation column. */
export function insightHtml(insight) {
  if (!insight) return '';
  return `<div class="decision-insight">
    ${insight.paragraphs.map((p) => `<p>${p}</p>`).join('')}
  </div>`;
}
