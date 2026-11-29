// The plain-English write-up after a decision: why the leading play is right in this exact spot
// (the hand, what it faces, what the opponent's range holds, the price), then, when you picked
// something else, why your play was worse. Poker terms become tappable glossary links.
// Pure text from the spot, the strategy result and the range read (hand-read.js rangeRead).
import { safe } from './ui.js';
import { decidingFactor, handKind, relativeKinds } from './hand-read.js';
import { getBoardTexture } from './game.js';
import { boardChangeLine, openRangeLine } from './reasoning.js';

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


/**
 * The reasons for a decision as tagged sentences, each with a weight: how much it explains this
 * spot rather than any spot. The heaviest one becomes the key line shown under the verdict; the
 * others go behind "Why?". Generic filler ("a bigger pot helps", "betting puts the decision on
 * them") is not written at all: every sentence names something about this hand, board or price.
 */
function reasonPool(best, ctx, { reasoning = null, other = null, accepted = false, sized = null, tone = null } = {}) {
  const { spot, result, read, nums, opp } = ctx;
  const pool = [];
  const add = (text, weight, tag) => { if (text) pool.push({ text, weight, tag }); };
  const kind = kindOf(best.id);
  const priced = nums.equity != null && nums.need != null;
  const conflicts = priced && nums.closes && ((kind === 'call' && nums.equity < nums.need) || (kind === 'fold' && nums.equity > nums.need));
  // What the play is: first behind "Why?", and the key line only when nothing else explains it.
  const share = kindShares(result.actions ?? [best]).get(kindKey(best.id)) ?? best.frequency;
  const clear = share >= 90 ? 'a clear' : share >= 60 ? 'mostly a' : 'a close';
  const hand = `${handPhrase(spot)} ${situation(spot, opp)}`;
  add(conflicts ? `The strategy favors ${GERUND[kind]} with ${hand}, even though the equity is just short of the price.` : `${hand} is ${clear} ${NOUN[kind]}.`, 1, 'what');

  // Where you stand against their range (the bar under the text shows the same split).
  if (read) {
    const who = opp ? `${opp}'s range` : 'their range';
    const mineKind = (spot.board ?? []).length >= 3 && (spot.heroCards ?? []).length === 2 ? handKind(spot.heroCards, spot.board) : '';
    const parts = [];
    if (read.ahead.share >= 0.05) parts.push(`ahead of ${pct(read.ahead.share)} of ${who}${read.ahead.kinds.length ? ` (mostly ${kinds(read.ahead, '', 'ahead', mineKind)})` : ''}`);
    if (read.behind.share >= 0.05) parts.push(`behind ${pct(read.behind.share)}${read.behind.kinds.length ? ` (mostly ${kinds(read.behind, '', 'behind', mineKind)})` : ''}`);
    if (parts.length) add(`You are ${parts.join(' and ')}.`, 5, 'read');
    if (nums.solved && nums.rangeEquity != null && (spot.toCall ?? 0) > 0 && nums.rangeEquity - nums.equity >= 15) {
      add(`That is their whole range; this bet comes mostly from the hands that beat you, so you win only about ${nums.equity}% against it.`, 58, 'narrow');
    }
  }

  // The price, for calls and folds.
  if ((kind === 'call' || kind === 'fold') && priced) {
    const margin = nums.equity - nums.need;
    const against = nums.solved ? ' against the hands that bet' : '';
    if (nums.closes && !conflicts && Math.abs(margin) <= 3) {
      add(kind === 'call'
        ? `Thin call: you need ${nums.need}% and have about ${nums.equity}%${against}, so a little less bluffing from them would make it a fold.`
        : `Thin fold: you need ${nums.need}% and have about ${nums.equity}%${against}.`, 80, 'thin');
    } else if (nums.closes) {
      add(`You need ${nums.need}% equity to call and have about ${nums.equity}%${against}.`, kind === 'fold' ? 52 : 40, 'price');
    } else {
      add(`You need ${nums.need}% equity at this price and have about ${nums.equity}%${against}, with more betting still to come.`, 30, 'price');
    }
  }

  // Bets: a semi-bluff, thin value, or a bluff that needs folds.
  const exact = Boolean(result?.exact);
  if (AGGRESSIVE.has(kind)) {
    const draw = (spot.board ?? []).length >= 3 && handKind(spot.heroCards ?? [], spot.board) === 'draws';
    const small = (result.actions ?? []).find((a) => a.id === 'bet-small');
    const large = (result.actions ?? []).find((a) => a.id === 'bet-large');
    if (draw) add('A bet with this draw wins the pot when they fold and can still improve when called (a semi-bluff).', 30, 'semi');
    else if (exact && read && read.ahead.share >= 0.5 && small && large && best.id === 'bet-small' && small.ev > large.ev) {
      add('Thin value: a small bet still gets called by enough worse hands, while a big one would fold most of them.', 50, 'thin-value');
    }
    if (spot.street === 'river' && !(spot.toCall > 0) && exact && Number.isFinite(result.solverMeta?.equity) && result.solverMeta.equity <= 15 && best.size > 0) {
      const need = Math.round((best.size / ((spot.pot ?? 0) + best.size)) * 100);
      const bet = best.id === 'all-in' ? 'going all-in' : `a ${sizeName(best, spot)} bet`;
      add(`Pure bluff: you almost never win at showdown, and ${bet} only has to make them fold ${need}% of the time to break even (${BB(best.size)} to win ${BB(spot.pot)}).`, 62, 'bluff');
    }
  } else if (kind === 'check' && read && read.behind.share >= 0.4) {
    add('Much of their range beats you, so checking keeps the pot small on the way to showdown (pot control).', 22, 'control');
  }

  // A real mix: the two most-played kinds of play are worth the same.
  if (exact && !result.exploitActive) {
    const byKind = new Map();
    for (const a of result.actions ?? []) {
      const k = kindKey(a.id);
      const prev = byKind.get(k);
      if (!prev || a.frequency > prev.frequency) byKind.set(k, { ...a, share: (prev?.share ?? 0) + a.frequency });
      else prev.share += a.frequency;
    }
    const played = [...byKind.values()].filter((a) => a.share >= 10).sort((a, b) => b.share - a.share);
    if (played.length >= 2 && Math.abs(played[0].ev - played[1].ev) <= Math.max(0.15, (spot.pot ?? 0) * 0.01)) {
      const [x, y] = played;
      add(`${cap(gerundFor(x.id, spot))} and ${gerundFor(y.id, spot)} are worth the same here (${BB(x.ev)} and ${BB(y.ev)}), so the solver mixes them and either is fine.`, accepted ? 72 : 45, 'mix');
    }
  }
  // The split between sizes, or the other play in the mix.
  const second = [...(result.actions ?? [])].sort((a, b) => b.frequency - a.frequency).find((a) => a.id !== best.id);
  if (second && best.frequency < 90 && second.frequency >= 10 && !pool.some((x) => x.tag === 'mix')) {
    add(kindKey(second.id) === kindKey(best.id)
      ? `The ${NOUN[kind]} is split between sizes: ${sizeName(best, spot)} ${Math.round(best.frequency)}% of the time and ${sizeName(second, spot)} ${Math.round(second.frequency)}%.`
      : `It is a mix: ${gerund(second, spot)} ${Math.round(second.frequency)}% of the time is fine too.`, 12, 'split');
  }

  // A board card that decides it (a tested comparison from the strategy engine).
  const factor = decidingFactor(result.factors, best.id);
  const swap = /^Change (\S+) to (\S+)$/.exec(factor?.lean?.reference ?? '');
  if (swap) add(`Suits matter here: with the ${swap[2]} instead of the ${swap[1]}, the strategy would play this hand differently.`, 18, 'factor');

  // Preflop facing a raise: your equity against the raiser's range, and what that supports.
  if (spot.street === 'preflop' && (spot.toCall ?? 0) > 0 && spot.spotType !== 'rfi' && Number.isFinite(result?.equity)) {
    const eq = Math.round(result.equity);
    const name = (spot.heroCards ?? []).map(cardText).join('');
    const pair = (spot.heroCards ?? [])[0]?.[0] === (spot.heroCards ?? [])[1]?.[0];
    const what = kind === 'raise' || kind === 'shove'
      ? (eq >= 58 ? 'strong enough to reraise for value' : 'short of a value reraise, but it plays well when called and gets folds from better hands, so it reraises as a bluff')
      : kind === 'call' ? (pair && eq < 55 ? 'enough to call and try to flop a set, not enough to reraise' : 'enough to continue, not enough to reraise for value')
      : 'not enough to continue at this price';
    add(`${name} has about ${eq}% equity against ${opp ? `${opp}'s` : 'their'} raising range: ${what}.`, other && !accepted ? 60 : 24, 'pre');
  }

  // Preflop first in: where the hand sits against the position's opening range.
  if (spot.street === 'preflop' && spot.spotType === 'rfi') add(openRangeLine(spot), other && !accepted ? 60 : 25, 'open');

  // What the last card changed, and how nearby hands in your range play (reasoning.js).
  const change = boardChangeLine(spot);
  if (change) add(change, kind === 'check' || kind === 'fold' ? 48 : 34, 'board');
  (reasoning?.lines ?? []).forEach((line, i) => add(result?.exploitActive ? `In the baseline solve, ${line}` : line, 70 - i * 6, 'neighbor'));
  if (reasoning?.blocker) add(reasoning.blocker, 36, 'blocker');

  // The opponent-type adjustment: what it changed against the baseline.
  if (result?.exploitActive && result.exploit) {
    const base = [...(result.gtoActions ?? [])].sort((a, b) => b.frequency - a.frequency)[0];
    const ex = result.exploit;
    const playName = (a) => (kindKey(a.id) === 'aggressive' && a.id !== 'all-in' && a.size > 0 && !(spot.toCall > 0) ? `a ${sizeName(a, spot)} bet` : gerundFor(a.id, spot));
    const moved = base && base.id !== best.id ? ` The baseline plays ${playName(base)} most; against this player it moves to ${playName(best)} (${Math.round(best.frequency)}%).` : '';
    add(`Against a ${ex.profileLabel}: ${ex.note}${moved}`, moved ? 85 : 30, 'exploit');
  }

  // The right play at the wrong size: what the size cost, and the usual reason for the better one.
  if (sized && exact && Number.isFinite(sized.ev) && best.ev - sized.ev >= 0.05) {
    const better = (result.actions ?? []).filter((a) => kindKey(a.id) === kindKey(best.id)).reduce((m, a) => (a.ev > m.ev ? a : m), best);
    const smaller = better.size < sized.size;
    const why = smaller
      ? (read && read.ahead.share >= 0.5 ? ' The smaller size keeps in the weaker hands that would fold to a big bet.' : ' The smaller size risks less for the same fold equity here.')
      : ' The bigger size gets more from the hands that call and charges draws more.';
    add(`Right play, wrong size: ${sizeName(sized, spot)} is worth ${BB(sized.ev)} against ${BB(better.ev)} for ${sizeName(better, spot)}.${why}`, 88, 'size');
  }

  // Your own pick.
  if (other && accepted && other.frequency >= 5) {
    for (let i = pool.length - 1; i >= 0; i -= 1) if (pool[i].tag === 'split') pool.splice(i, 1);
    add(`${cap(gerund(other, spot))} is part of the strategy here too.`, 20, 'also');
  }
  else if (other) {
    const why = whyNot(other, best, ctx);
    add(why.text, why.specific ? 90 : why.costOnly ? 55 : 15, why.costOnly ? 'cost' : 'whynot');
  }
  return pool;
}

/** Why your play was worse than the leading one: { text, specific } (generic lines rank low). */
function whyNot(alt, best, ctx) {
  const { result, spot } = ctx;
  const { text, specific } = whyNotText(alt, best, ctx);
  const top = (result?.actions ?? []).reduce((m, a) => (!m || a.ev > m.ev ? a : m), null);
  const real = (result?.actions ?? []).some((a) => a.id !== 'all-in' && Math.abs(a.ev) > 0.001);
  if (!real || !top || !Number.isFinite(alt.ev) || top.id === alt.id) return { text, specific };
  const lost = Math.round((top.ev - alt.ev) * 100) / 100;
  if (lost < 0.05) return { text, specific };
  const cost = `${cap(gerund(alt, spot))} is worth ${BB(alt.ev)} against ${BB(top.ev)} for ${gerund(top, spot)}.`;
  // The verdict already shows what the pick cost; the EVs are only the reason when nothing else is.
  return text ? { text, specific } : { text: cost, specific: false, costOnly: true };
}

function whyNotText(alt, best, { spot, read, nums }) {
  const a = kindOf(alt.id);
  const b = kindOf(best.id);
  const name = cap(gerund(alt, spot));
  const mineKind = (spot.board ?? []).length >= 3 && (spot.heroCards ?? []).length === 2 ? handKind(spot.heroCards, spot.board) : '';
  const ahead = kinds(read?.ahead, '', 'ahead', mineKind);
  const behind = kinds(read?.behind, '', 'behind', mineKind);
  const yes = (text) => ({ text, specific: true });
  const no = (text) => ({ text, specific: false });
  if (isLimp(alt.id, spot) && AGGRESSIVE.has(b)) {
    return yes('Limping lets the blinds see a cheap flop; raising first in wins the blinds when everyone folds and takes the initiative when someone calls.');
  }
  const { need, equity } = nums;
  if (AGGRESSIVE.has(a) && AGGRESSIVE.has(b)) return no(`${name} is close; the strategy prefers ${gerund(best, spot)} here.`);
  if (AGGRESSIVE.has(a)) {
    return read && read.behind.share >= 0.15 && behind
      ? yes(`${name} puts more money in while ${pct(read.behind.share)} of their range (${behind}) already beats you.`)
      : no('');
  }
  if (a === 'fold') {
    if (b === 'check') return yes('Folding when you can check for free is never right.');
    if (nums.closes && need != null && equity != null && equity > need) return yes(`Folding gives up a profitable call: you need ${need}% and have about ${equity}%.`);
    if (read && ahead) return yes(`Folding is too weak: you are ahead of ${pct(read.ahead.share)} of their range, mostly ${ahead}.`);
    if (mineKind === 'draws') return yes('Folding throws away a draw that can still improve, at a price the strategy is happy to pay.');
    return no('');
  }
  if (a === 'call' && b === 'fold') {
    if (need != null && equity != null) return yes(`Calling needs ${need}% equity and you have about ${equity}%.`);
    return read && behind ? yes(`Calling puts more in when ${pct(read.behind.share)} of their range (${behind}) has the edge.`) : no('');
  }
  if (a === 'call' || a === 'check') {
    return read && read.ahead.share >= 0.5 && ahead
      ? yes(`${name} is too passive: you are ahead of ${pct(read.ahead.share)} of their range (${ahead}), and a ${NOUN[b]} gets value from them.`)
      : no('');
  }
  return no('');
}

/**
 * The write-up: { heading, key, paragraphs } (HTML, glossary-marked), or null. `key` is the one line
 * that explains this spot best; `paragraphs` are the rest, shown behind "Why?". `full: false` (an
 * obvious spot played wrong) keeps only why your pick was worse plus the basics. `brief` returns
 * the key line alone, and nothing when no reason is specific enough to be worth a line.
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
  const accepted = Boolean(other && (tone ? tone !== 'miss' : other.frequency >= 10));
  const sized = mine && !other && mine.id !== best.id && tone === 'miss' ? mine : null;
  let pool = reasonPool(best, ctx, { reasoning: full ? reasoning : null, other, accepted, sized, tone });
  if (!full) pool = pool.filter((x) => ['what', 'read', 'price', 'thin', 'whynot', 'cost', 'size', 'open', 'pre'].includes(x.tag));
  if (tone === 'miss') for (const x of pool) if (['split', 'mix', 'also'].includes(x.tag)) x.weight = Math.min(x.weight, 3);
  const ranked = [...pool].sort((x, y) => y.weight - x.weight);
  const key = ranked[0];
  // A pick that was fine gets a note only when something specific explains the spot.
  const fine = tone ? tone !== 'miss' : !other || accepted;
  if (!key || (brief && key.weight < 75) || (fine && key.weight < 30)) return null;
  // Behind "Why?": what the play is, then the reasons by weight, then where you stand.
  const order = ['what', ...ranked.filter((x) => !['what', 'read'].includes(x.tag)).map((x) => x.tag), 'read'];
  // The verdict already shows what a pick cost, so a bare EV line only appears as the key line.
  const rest = brief ? [] : pool.filter((x) => x !== key && x.tag !== 'cost').sort((x, y) => order.indexOf(x.tag) - order.indexOf(y.tag));
  const [keyHtml, ...more] = glossify([key.text, ...rest.map((x) => x.text)]);
  const B = gerundFor(best.id, spot);
  const heading = accepted ? `Why ${B} or ${gerundFor(other.id, spot)}` : `Why ${B}`;
  return { heading, key: keyHtml, paragraphs: more };
}

const BB = (x) => `${Math.round(x * 100) / 100} BB`;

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
  // <!--more--> is where the panel adds the range bar and the tested factors (ui.js coachingPanel).
  return `<div class="decision-insight">
    <p class="insight-key">${insight.key}</p>
    <details class="insight-more"><summary>Why?</summary><div class="insight-more-body">${insight.paragraphs.map((p) => `<p>${p}</p>`).join('')}<!--more--></div></details>
  </div>`;
}
