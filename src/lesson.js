// The lesson line: the poker reason for a decision, in one or two sentences, for every grade.
// It names what you hold and what the board is, then the mechanism (who folds, who calls, what the
// price needs, what showdown value is worth), then the play and how often yours is acceptable.
// On a miss it speaks to the play you made, not only to the right one. EVs are evidence for the
// sentence, never the sentence (insight.js keeps them under it).
// Pure text from the spot, the strategy result and the measured numbers.
import { getBoardTexture, isInPosition, positionsFor } from './game.js';
import { handKind } from './hand-read.js';

const RANKS = '23456789TJQKA';
const rv = (card) => RANKS.indexOf(card[0]) + 2;
const RANK_WORD = { A: 'ace', K: 'king', Q: 'queen', J: 'jack', T: 'ten', 9: 'nine', 8: 'eight', 7: 'seven', 6: 'six', 5: 'five', 4: 'four', 3: 'three', 2: 'two' };
const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };
const cardText = (c) => `${c[0] === 'T' ? '10' : c[0]}${SUIT[c[1]] ?? ''}`;
const rankText = (c) => (c[0] === 'T' ? '10' : c[0]);
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const pctOf = (x) => `${Math.round(x)}%`;
const round1 = (x) => Math.round(x * 10) / 10;

export const kindOf = (id = '') => (id === 'fold' ? 'fold' : id === 'check' ? 'check' : id === 'call' ? 'call'
  : id === 'all-in' ? 'shove' : id === 'raise' ? 'raise' : 'bet');
const AGGRESSIVE = new Set(['bet', 'raise', 'shove']);

const MADE = {
  'quads or better': 'quads or better', 'full houses': 'a full house', flushes: 'a made flush', straights: 'a made straight',
  sets: 'a set', trips: 'trips', 'two pair': 'two pair', overpairs: 'an overpair', 'top pair': 'top pair',
  underpairs: 'an underpair', 'weaker pairs': 'a pair below top pair', pairs: 'one pair',
};
const STRONG = new Set(['quads or better', 'full houses', 'flushes', 'straights', 'sets', 'trips', 'two pair']);
const MEDIUM = new Set(['overpairs', 'top pair', 'underpairs', 'weaker pairs', 'pairs']);

/** Flush and straight draws the hero's cards take part in (none on the river, none once made). */
export function drawsOf(hero, board) {
  if (board.length < 3 || board.length >= 5 || hero.length !== 2) return { flush: false, straight: '' };
  const all = [...hero, ...board];
  const flush = hero.some((h) => all.filter((c) => c[1] === h[1]).length === 4);
  const values = new Set(all.map(rv));
  if (values.has(14)) values.add(1);
  const heroValues = new Set(hero.map(rv).flatMap((v) => (v === 14 ? [14, 1] : [v])));
  const straightWith = (set) => {
    for (let lo = 1; lo <= 10; lo += 1) {
      const run = [lo, lo + 1, lo + 2, lo + 3, lo + 4];
      if (run.every((v) => set.has(v)) && run.some((v) => heroValues.has(v))) return true;
    }
    return false;
  };
  if (straightWith(values)) return { flush, straight: '' };
  let outs = 0;
  for (let v = 2; v <= 14; v += 1) {
    if (values.has(v)) continue;
    const next = new Set(values);
    next.add(v);
    if (v === 14) next.add(1);
    if (straightWith(next)) outs += 1;
  }
  return { flush, straight: outs >= 2 ? 'open-ended' : outs === 1 ? 'gutshot' : '' };
}

/** "a made straight with a flush draw", "an underpair", "king-high with a gutshot". */
export function handWords(hero, board) {
  if (hero.length !== 2 || board.length < 3) return '';
  const kind = handKind(hero, board);
  const draws = drawsOf(hero, board);
  const drawText = draws.flush && draws.straight ? 'a flush draw and a straight draw'
    : draws.flush ? 'a flush draw' : draws.straight === 'open-ended' ? 'an open-ended straight draw'
      : draws.straight === 'gutshot' ? 'a gutshot' : '';
  // On a paired board a pocket pair reads as "two pair"/"pairs"; name it by where it sits.
  if (kind === 'pairs' && hero[0][0] === hero[1][0]) {
    const top = Math.max(...board.map(rv));
    return rv(hero[0]) > top ? 'an overpair' : 'an underpair';
  }
  if (MADE[kind]) {
    const strongFlush = kind === 'straights' && draws.flush ? 'a made straight with a flush redraw' : '';
    return strongFlush || (drawText && kind !== 'flushes' ? `${MADE[kind]} with ${drawText}` : MADE[kind]);
  }
  const high = [...hero].sort((a, b) => rv(b) - rv(a))[0];
  const base = `${RANK_WORD[high[0]]}-high`;
  return drawText ? `${base} with ${drawText}` : `${base} with no draw`;
}

/** "the paired 10-10-4 flop", "this dry Q-7-2 flop". */
export function boardWords(board, street) {
  if (board.length < 3) return '';
  const texture = getBoardTexture(board);
  const shown = board.map(rankText).join('-');
  const word = { paired: 'paired', monotone: 'monotone', wet: 'wet', dry: 'dry' }[texture] ?? '';
  return `${word ? `a ${word} ` : 'a '}${shown} ${street}`;
}

/** Hands like "7-7", "J-10 offsuit", "A-Q suited" for preflop text. */
export function holeWords(hero) {
  if (hero.length !== 2) return '';
  const [a, b] = [...hero].sort((x, y) => rv(y) - rv(x));
  if (a[0] === b[0]) return `${rankText(a)}-${rankText(b)}`;
  return `${rankText(a)}-${rankText(b)} ${a[1] === b[1] ? 'suited' : 'offsuit'}`;
}

/** Seats still to act behind the hero preflop (they can still raise). */
function playersBehindPreflop(spot) {
  const order = positionsFor(spot.players ?? 6);
  const i = order.indexOf(spot.heroPosition);
  if (i < 0) return [];
  return order.slice(i + 1);
}

const EARLY = new Set(['UTG', 'UTG+1', 'UTG+2', 'MP', 'LJ']);

/** Required equity for a call: what you put in over the final pot. */
export function priceOf(spot) {
  const toCall = spot?.toCall ?? 0;
  const pot = spot?.pot ?? 0;
  if (!(toCall > 0) || !(pot > 0)) return null;
  return { toCall, final: pot + toCall, need: (toCall / (pot + toCall)) * 100 };
}

/**
 * What bridges equity that beats the price to a fold (or equity under the price to a call): the
 * reasons raw equity is not what a hand realizes. Each one named only when it applies.
 */
function preflopBridges(spot, { kind, pair, small }) {
  const out = [];
  const behind = playersBehindPreflop(spot);
  const oop = spot.heroPosition === 'SB' || spot.heroPosition === 'BB' || !isInPosition(spot);
  if (oop) out.push('you play the rest of the hand out of position, so you realize well under your raw equity');
  if (behind.length && spot.heroPosition !== 'BB') out.push(`${behind.length === 1 ? `the ${behind[0]} is` : `${behind.join(' and ')} are`} still to act behind you and can raise`);
  if (EARLY.has(spot.opponentPosition) && !pair) out.push(`an early-position range like ${spot.opponentPosition}'s holds many hands that dominate yours`);
  if (pair && small) out.push('a small pair mostly wins by flopping a set (about 1 flop in 8), and the rest of the time it faces overcards and more bets');
  if (kind === 'fold' && !out.length) out.push('the equity figure is against their whole range, and the hands that continue against you are stronger');
  return out;
}

const list = (items) => new Intl.ListFormat('en').format(items);

/** How often the strategy uses the player's action, as words, for a pick graded fine. */
function acceptance(mine, best, actions) {
  const freq = mine?.frequency ?? 0;
  const close = Number.isFinite(mine?.ev) && Number.isFinite(best?.ev) && Math.abs(best.ev - mine.ev) <= Math.max(0.05, Math.abs(best.ev) * 0.02);
  if (freq >= 40) return 'is one of the strategy\'s main plays here';
  if (freq >= 10) return `is part of the mix here (${round1(freq)}%)`;
  if (close) return `has nearly the same EV, so it is not a mistake, but the strategy chooses it only ${round1(freq)}% of the time`;
  return `is used only ${round1(freq)}% of the time`;
}

/**
 * The lesson for a decision: { text, rule } or null. `text` is the line under the verdict; `rule`
 * is the short transferable version for the end-of-hand takeaway.
 */
export function lessonFor(args) {
  const out = lessonCore(args);
  return out ? { ...out, why: whyItMatters(out.rule), price: /needs about \d+% equity|break-even price/.test(out.text) } : null;
}

// Why each lesson matters: the mechanism behind the rule and what it costs over many hands. The
// end-of-hand takeaway leads with this, not with what to do differently (the rule).
const WHY = [
  [/^Call when (equity and position|your equity and position) beat the price/, 'Every call is a price: what you put in against what you win when you are best. When your equity clears that price, and position lets you realize it, folding gives away chips you were already winning on average. Over many hands those small edges are where a profit comes from.'],
  [/^Call when the price is lower than your equity/, 'Pot odds turn a call into arithmetic: when your equity against the hands that bet is above the share of the pot you pay, every call earns on average. Folding there is a quiet leak, because it hands over pots you were winning often enough to pay for.'],
  [/^Call when your equity beats the price; raise only/, 'A call keeps the pot the right size for a hand that wins often but not always. Raising makes worse hands fold and lets better hands put in more, so it trades a profitable call for a bigger pot against stronger hands.'],
  [/^Call, do not reraise/, 'A reraise only works when worse hands call it or better hands fold to it. A hand in the middle gets neither: the hands it beats fold, the hands that beat it continue, and you have turned a profitable call into a bigger pot you are behind in.'],
  [/^Compare the price with your equity/, 'Calling a bet is buying a share of the pot. When your equity is short of the price, each call loses a little on average, and with more bets still to come you will often pay again before showdown. These small calls add up to one of the most common leaks.'],
  [/^Do not jam medium hands/, 'An all-in is only called by hands that like it. A medium hand jammed into a raise gets called by the hands that crush it and folds out the ones it beats, so it risks the whole stack to win a small pot.'],
  [/^Do not raise weak hands into a betting range/, 'A raise has to win by folds or by getting called by worse. Against a range that has already bet, weak hands get neither often enough, so the raise costs much more than the fold you skipped.'],
  [/^Equity above the price is not enough/, 'Raw equity assumes you see every card for free. Out of position, or with players behind who can raise, you will often fold before showdown or pay more to get there, so you win far less than the equity number. This is why many hands that look priced in still lose money.'],
  [/^Fold when your equity (against their range )?is short of the price/, 'A call is only as good as the share of the pot you win. When your equity is below the price, every call loses a small amount on average. Avoiding those calls saves chips you would otherwise bleed in spots that feel close.'],
  [/^Medium hands call; raising them/, 'Raising a medium hand folds out the worse hands you beat and keeps in the better hands that beat you. You end up in a bigger pot only against the part of their range you are losing to.'],
  [/^Raise big draws as semi-bluffs/, 'A big draw wins two ways when it raises: they fold now, or you hit and win a bigger pot. Calling only wins one way. Raising turns the draw\'s outs into fold equity too, which is why strong draws are among the most profitable raises.'],
  [/^Raise first in rather than limp/, 'Raising first in can win the blinds right away and takes the lead into the flop. A limp invites the blinds in cheaply and gives up both, so the same hand earns less.'],
  [/^Raise strong made hands on draw-heavy boards/, 'On boards with many draws, every free card can cost you the pot. Raising charges draws to continue and builds the pot while worse made hands still pay, so the strong hand wins more when it holds and loses less when it is outdrawn.'],
  [/^Raise strong made hands for value; never fold/, 'Hands this strong are where most of your winnings come from: the hands that bet into you (worse made hands and draws) will pay. Folding one gives up one of the biggest pots you can win, which is why the cost of this mistake is so large.'],
  [/^Raise strong made hands for value/, 'Strong hands win the most when the pot is big. Raising gets more chips in from the worse hands that will call, so the same hand earns more than calling or checking.'],
  [/^Reraise strong hands for value/, 'Worse hands keep calling a reraise, so a strong hand earns more by building the pot before the flop. Flatting lets those hands in cheaply and leaves value behind.'],
  [/^Reraise (good blockers|hands that play well)/, 'A good bluff reraise wins the pot often when they fold, blocks some of their strongest hands, and still plays well when called. Mixing these in also gets your value reraises paid more.'],
  [/^Open (pairs|hands like this) from/, 'A first-in raise wins the blinds whenever everyone folds and takes the initiative into the flop when someone calls. Hands that profit here are the base of a winning preflop game, and folding them gives up an edge every orbit.'],
  [/^Fold hands outside/, 'Every player behind you can wake up with a better hand. Hands outside the opening range get called or raised by better ones too often, so opening them loses chips that a fold keeps.'],
  [/^With showdown value and no value target/, 'Betting a hand that wants a showdown turns it into a bluff: the worse hands fold, and the better hands call or raise. Checking keeps the pot small, lets their bluffs in, and wins the most against the hands it actually beats.'],
  [/^Strong hands sometimes check/, 'If you only check weak hands, opponents can attack every check. Checking some strong hands keeps their bluffs and weaker hands in, and protects the rest of your checks.'],
  [/^Without equity or enough fold equity/, 'A bet needs to win often enough by folds or by improving. Without either, it only gets called by better hands, so it costs chips that a free check would keep.'],
  [/^Bet strong hands for value when worse hands call/, 'Value bets are where most of the money comes from: every time a worse hand calls, you win more. Checking a strong hand lets those hands see a free card and wins a smaller pot.'],
  [/^Bet vulnerable medium hands/, 'A medium hand ahead of most of their range wins more by getting called by worse pairs and draws now, and a bet denies free cards to the overcards that would beat it.'],
  [/^Bet draws as semi-bluffs/, 'A draw that bets wins when they fold and can still win when called by hitting. Checking gives up the fold equity and leaves the draw to win only when it improves.'],
  [/^Bluff with hands that have little showdown value/, 'Hands that cannot win at showdown are the right bluffs: they lose nothing by giving up showdown, and a capped range folds often enough to make the bet profitable. Bluffing with them also gets your value bets paid.'],
];
export function whyItMatters(rule = '') {
  return WHY.find(([re]) => re.test(rule))?.[1] ?? '';
}

function lessonCore({ spot, result, best, mine = null, tone = null, nums = {} }) {
  if (!spot || !best) return null;
  const hero = spot.heroCards ?? [];
  const board = spot.board ?? [];
  const street = spot.street ?? (board.length >= 5 ? 'river' : board.length === 4 ? 'turn' : board.length === 3 ? 'flop' : 'preflop');
  const actions = result?.actions ?? [];
  const b = kindOf(best.id);
  const m = mine ? kindOf(mine.id) : null;
  const missed = Boolean(mine && tone === 'miss' && m !== b);
  const okOther = Boolean(mine && m !== b && tone && tone !== 'miss');
  const opp = spot.opponentPosition ? `${spot.opponentPosition}` : 'they';
  const oppRange = spot.opponentPosition ? `${spot.opponentPosition}'s range` : 'their range';
  const price = priceOf(spot);
  const cost = missed && Number.isFinite(mine?.ev) && Number.isFinite(best?.ev) && best.ev - mine.ev >= 0.05
    ? ` (${round1(best.ev - mine.ev)} BB worse than ${b === 'shove' ? 'going all-in' : b === 'bet' || b === 'raise' ? `${b === 'bet' ? 'betting' : 'raising'}` : `${b}ing`})` : '';
  const tail = (text) => (okOther ? `${text} Your ${m === 'shove' ? 'all-in' : m} ${acceptance(mine, best, actions)}.` : text);
  const play = { fold: 'fold', check: 'check', call: 'call', bet: 'bet', raise: 'raise', shove: 'go all-in' }[b];

  if (street === 'preflop' || board.length < 3) return preflopLesson({ spot, result, best, mine, b, m, missed, okOther, cost, price, tail, opp, actions });

  const kind = handKind(hero, board);
  const draws = drawsOf(hero, board);
  const hand = handWords(hero, board);
  const boardText = boardWords(board, street);
  const strong = STRONG.has(kind);
  const medium = MEDIUM.has(kind);
  const drawing = draws.flush || draws.straight === 'open-ended';
  const facing = (spot.toCall ?? 0) > 0;
  const betShare = facing && spot.pot > spot.toCall ? Math.round((spot.toCall / (spot.pot - spot.toCall)) * 100) : null;
  const rest = street === 'river' ? '' : ', with more betting still to come';
  // The price, always with the required equity next to the measured one, and what bridges any gap
  // between them and the play (FB-07): realization, implied odds, or a plain "this is close".
  const closes = street === 'river' || nums.closes;
  const need = price ? Math.round(price.need) : null;
  const margin = price && nums.equity != null ? nums.equity - need : null;
  const priceBase = price && nums.equity != null ? `a call needs about ${need}% equity (${round1(price.toCall)} BB into a final pot of ${round1(price.final)} BB) and you have about ${nums.equity}%` : '';
  let priceLine = priceBase;
  if (priceBase && b === 'call' && margin < 0) {
    priceLine = closes
      ? `the strategy still calls, but the available equity estimate (${nums.equity}%) falls below the ${need}% break-even price, so treat this as a close call that depends on how often they bluff`
      : `${priceBase}, short of the price now, but improving on later streets wins more (implied odds) and they will sometimes give up`;
  } else if (priceBase && b === 'call' && margin <= 3) {
    priceLine = `${priceBase}. Thin call: a little less bluffing from them would make it a fold`;
  } else if (priceBase && b === 'fold' && margin >= 0) {
    priceLine = closes
      ? `${priceBase}, so this fold is close: the strategy expects fewer bluffs than the price needs`
      : `${priceBase}, which beats the price now, but more betting is coming and you will often have to give up before showdown, so you realize much less than that`;
  }

  // Facing a bet.
  if (facing) {
    if ((b === 'raise' || b === 'shove') && strong) {
      const text = `${cap(hand)} on ${boardText} is near the top of your range: ${b === 'shove' ? 'get the stacks in' : 'raise'} to build the pot while worse made hands and draws will pay you, and to charge the cards that could beat you.`;
      if (missed && m === 'fold') return { text: `You folded ${hand} on ${boardText} to a ${betShare ? `${betShare}% pot ` : ''}bet${cost}. ${text} Never fold a hand this strong to a bet this size.`, rule: `Raise strong made hands for value; never fold them to a small bet.` };
      if (missed && m === 'call') return { text: `Calling with ${hand} lets ${opp} see the next card cheaply${cost}. ${text}`, rule: 'Raise strong made hands on draw-heavy boards: calling gives free cards and leaves value behind.' };
      return { text: tail(text), rule: 'Raise strong made hands for value.' };
    }
    if (b === 'fold') {
      const why = priceLine
        ? (margin >= 0 ? `${priceLine}.` : `${priceLine}${rest}, so the price does not cover it.`)
        : `too much of ${oppRange} beats ${hand} at this price${rest}.`;
      const text = `${cap(hand)} on ${boardText} facing a ${betShare ? `${betShare}% pot ` : ''}bet: ${why}`;
      if (missed && m === 'call') return { text: `Your call paid for a hand that is behind${cost}. ${text}`, rule: 'Compare the price with your equity: when equity is short and more bets are coming, fold.' };
      if (missed) return { text: `${text} Raising turns ${hand} into a bluff against a range that has already shown strength${cost}.`, rule: 'Do not raise weak hands into a betting range; fold them when the price is short.' };
      return { text: tail(text), rule: 'Fold when your equity is short of the price and more bets are coming.' };
    }
    if (b === 'call') {
      const why = priceLine ? `${priceLine}.` : drawing ? 'your draw has enough outs to continue at this price.' : `${oppRange} bets with plenty of worse hands here.`;
      const weak = !strong && !medium;
      const close = priceLine && margin < 0 && closes;
      const text = close ? `${cap(hand)} on ${boardText}: ${why}` : `${cap(hand)} on ${boardText} is good enough to call: ${why}${weak ? ` ${cap(oppRange)} is wider and weaker than it looks after this bet, so ${hand} has enough equity to continue.` : ''}`;
      if (missed && m === 'fold') return { text: `Folding gives up a profitable call${cost}. ${text}`, rule: 'Call when the price is lower than your equity against their betting range.' };
      if (missed && (m === 'raise' || m === 'shove')) return { text: `${m === 'shove' ? 'Going all-in' : 'Raising'} with ${hand} folds out the worse hands you beat and gets called by the better ones${cost}. ${text}`, rule: 'Medium hands call; raising them only isolates you against better hands.' };
      return { text: tail(text), rule: 'Call when your equity beats the price; raise only hands that want a bigger pot.' };
    }
    if ((b === 'raise' || b === 'shove') && drawing) {
      const text = `${cap(hand)} on ${boardText} is a strong semi-bluff: a raise wins the pot when ${opp} folds and your draw can still improve when called.`;
      if (missed) return { text: `${m === 'fold' ? 'Folding throws away a draw with plenty of equity' : 'Calling is fine but passive'}${cost}. ${text}`, rule: 'Raise big draws as semi-bluffs: fold equity plus outs.' };
      return { text: tail(text), rule: 'Raise big draws as semi-bluffs.' };
    }
  }

  // Not facing a bet.
  if (b === 'check') {
    const behind = (spot.playersInPot ?? 2) > 2 ? ', with another player still to act behind you' : '';
    let text;
    let rule;
    if (medium) {
      const them = opp === 'they' ? 'them' : opp;
      text = `${cap(hand)} on ${boardText} has showdown value${behind}: a bet folds out the worse hands and gets called or raised by better ones, so check and let ${them} ${street === 'river' ? 'bluff into you or check it down' : 'bluff or take a free card'}.`;
      rule = 'With showdown value and no value target, check and keep the pot small.';
    } else if (strong) {
      text = `${cap(hand)} on ${boardText} is strong, but checking here keeps ${oppRange}'s bluffs and weaker hands in and protects your checking range.`;
      rule = 'Strong hands sometimes check to keep weaker hands and bluffs in.';
    } else {
      text = `${cap(hand)} on ${boardText} has little equity, and a bet here does not fold out enough better hands to pay for itself, so check.`;
      rule = 'Without equity or enough fold equity, check rather than bluff.';
    }
    if (missed) {
      const betting = m === 'shove' ? 'Going all-in' : 'Betting';
      return { text: `${betting} turns ${hand} into a bet that only better hands call${cost}. ${text}`, rule };
    }
    return { text: tail(text), rule };
  }
  if (AGGRESSIVE.has(b)) {
    const size = best.size > 0 && spot.pot > 0 ? Math.round((best.size / spot.pot) * 100) : null;
    const foldNeed = best.size > 0 && spot.pot > 0 ? Math.round((100 * best.size) / (spot.pot + best.size)) : null;
    let text;
    let rule;
    const valueHand = strong || kind === 'overpairs' || (kind === 'top pair' && street !== 'river');
    if (valueHand) {
      text = `${cap(hand)} on ${boardText} is near the top of your range, and ${oppRange} has many worse hands that call${size ? ` a ${size}% pot bet` : ''}, so bet for value${street === 'river' ? '' : ' and to deny equity to overcards and draws'}.`;
      rule = 'Bet strong hands for value when worse hands call.';
    } else if (medium && street !== 'river') {
      text = `${cap(hand)} on ${boardText} is ahead of much of ${oppRange} but vulnerable: a ${size ? `${size}% pot ` : ''}bet gets called by worse pairs and draws and denies a free card to the overcards that beat you.`;
      rule = 'Bet vulnerable medium hands for thin value and protection when worse hands call.';
    } else if (drawing) {
      text = `${cap(hand)} on ${boardText} is a semi-bluff: the bet wins now when ${opp === 'they' ? 'they fold' : `${opp} folds`}, and your draw can still improve when called.`;
      rule = 'Bet draws as semi-bluffs: they win by folds or by improving.';
    } else if (street === 'river') {
      return null;
    } else {
      const blocker = hero.find((c) => board.some((x) => x[0] === c[0]) || c[0] === 'A' || c[0] === 'K');
      const blockerText = blocker ? ` Your ${cardText(blocker)} also makes some of their strongest hands less likely.` : '';
      text = `${cap(hand)} on ${boardText} has little showdown value, but ${oppRange} is capped after checking${foldNeed ? `: a bet this size needs ${opp === 'they' ? 'them' : opp} to fold about ${foldNeed}% of the time to break even, and it folds out better weak hands more often than that` : ' and folds often'}.${blockerText}`;
      rule = 'Bluff with hands that have little showdown value when their range is capped.';
    }
    if (missed) {
      const passive = m === 'check' ? 'Checking gives up' : m === 'fold' ? 'Folding gives up' : 'Your play gives up';
      return { text: `${passive} ${valueHand || medium ? 'value from the worse hands that would call' : drawing ? 'the fold equity your draw needs' : 'the pot to hands you can make fold'}${cost}. ${text}`, rule };
    }
    if (okOther && kindOf(mine.id) === 'check' && (mine.frequency ?? 0) < 10) {
      return { text: `${text.replace(/\.$/, '')}. Checking ${acceptance(mine, best, actions)}: bet your strong hands most of the time.`, rule };
    }
    return { text: tail(text), rule };
  }
  return null;
}

function preflopLesson({ spot, result, b, m, missed, cost, price, tail, opp }) {
  const hero = spot.heroCards ?? [];
  if (hero.length !== 2) return null;
  const name = holeWords(hero);
  const [hi, lo] = [...hero].sort((x, y) => rv(y) - rv(x));
  const pair = hi[0] === lo[0];
  const small = pair && rv(hi) <= 8;
  const pos = spot.heroPosition ? `the ${spot.heroPosition}` : 'this seat';
  if (spot.spotType === 'rfi') {
    const behind = playersBehindPreflop(spot).length;
    if (b === 'raise' || b === 'shove') {
      const why = pair ? 'Pairs win unimproved against overcards, flop sets, and play well against the hands that call'
        : hi[1] === lo[1] ? 'Suited hands make flushes and play well postflop'
          : rv(lo) >= 10 ? 'High cards make top pair with good kickers'
            : 'This hand has enough high-card and board coverage';
      const text = `${name} from ${pos} is a profitable open: ${why.toLowerCase()}, and raising first in wins the blinds outright when the ${behind} player${behind === 1 ? '' : 's'} behind fold${behind === 1 ? 's' : ''}.`;
      if (missed && m === 'fold') return { text: `Folding gives up a profitable open${cost}. ${text}`, rule: `Open ${pair ? 'pairs' : 'hands like this'} from ${pos}: first-in raises profit from the blinds and from position.` };
      if (missed && m === 'call') return { text: `Limping lets the blinds see a cheap flop and gives up the initiative${cost}. ${text}`, rule: 'Raise first in rather than limp.' };
      return { text: tail(text), rule: `Open ${pair ? 'pairs' : 'hands like this'} from ${pos}.` };
    }
    if (b === 'fold') {
      const text = `${name} from ${pos} is outside the opening range: with ${behind} player${behind === 1 ? '' : 's'} still to act, it gets called or raised by better hands too often to profit.`;
      if (missed) return { text: `${text} Opening it costs chips on average${cost}.`, rule: `Fold hands outside ${pos}'s opening range: the players behind you have better.` };
      return { text: tail(text), rule: `Fold hands outside ${pos}'s opening range.` };
    }
    return null;
  }
  // Facing a raise.
  const eq = Number.isFinite(result?.equity) ? Math.round(result.equity) : null;
  if (!price) return null;
  const need = Math.round(price.need);
  const priceText = `a call needs about ${need}% equity (${round1(price.toCall)} BB to win a final pot of ${round1(price.final)} BB)`;
  const eqText = eq != null ? `${name} has about ${eq}% equity against ${opp}'s raising range` : '';
  if (b === 'fold') {
    if (eq != null && eq >= need) {
      const bridges = preflopBridges(spot, { kind: b, pair, small });
      const text = `${eqText}, and ${priceText}. That raw edge does not survive: ${list(bridges)}. So the hand folds.`;
      const errorText = missed && m === 'call' ? `Your call looked priced in, but it is not${cost}. ` : missed ? `${m === 'shove' ? 'Going all-in' : 'Reraising'} gets called only by hands that beat you${cost}. ` : '';
      return { text: tail(`${errorText}${text}`), rule: 'Equity above the price is not enough out of position or with players behind: you realize less than your raw equity.' };
    }
    const text = `${eqText ? `${eqText}, short of the ${need}% the price needs` : `At this price ${priceText}, and ${name} is behind too much of ${opp}'s range`}. Fold.`;
    if (missed) return { text: `${m === 'call' ? 'Calling pays for a hand that is behind' : 'Reraising this hand gets called only by better hands'}${cost}. ${text}`, rule: 'Fold when your equity against their range is short of the price.' };
    return { text: tail(text), rule: 'Fold when your equity is short of the price.' };
  }
  if (b === 'call') {
    const realize = isInPosition(spot) ? 'you have position after the flop' : 'the price is good enough to make up for playing out of position';
    const setMine = pair ? ' A pair also flops a set about 1 time in 8 and wins big pots when it does.' : '';
    const text = `${eqText ? `${eqText} and ${priceText}` : cap(priceText)}, and ${realize}.${setMine} It is strong enough to continue but not to reraise for value.`;
    if (missed && m === 'shove') return { text: `Going all-in with ${name} gets called only by the hands that crush it (bigger pairs and the best aces), while the hands you beat fold${cost}. Calling keeps their weaker hands in. ${text}`, rule: 'Do not jam medium hands into a raise: only better hands call.' };
    if (missed && m === 'raise') return { text: `Reraising ${name} folds out the hands it beats and gets called or re-raised by better ones${cost}. ${text}`, rule: 'Call, do not reraise, hands that are strong enough to continue but not to get value.' };
    if (missed && m === 'fold') return { text: `Folding gives up a profitable call${cost}. ${text}`, rule: 'Call when your equity and position beat the price.' };
    return { text: tail(text), rule: 'Call when equity and position beat the price.' };
  }
  if (b === 'raise' || b === 'shove') {
    const value = eq != null && eq >= 58;
    const text = value
      ? `${eqText}: strong enough to reraise for value, because worse hands in ${opp}'s range keep calling.`
      : `${eqText ? `${eqText}. ` : ''}${name} reraises as a bluff: it folds out better hands often, blocks some of ${opp}'s strongest holdings, and plays well when called.`;
    if (missed) return { text: `${m === 'fold' ? 'Folding' : 'Just calling'} misses a profitable reraise${cost}. ${text}`, rule: value ? 'Reraise strong hands for value.' : 'Reraise hands that play well and block the strongest hands as bluffs.' };
    return { text: tail(text), rule: value ? 'Reraise strong hands for value.' : 'Reraise good blockers as bluffs.' };
  }
  return null;
}
