// Concept questions: one strategy idea per hand, chosen to fit the spot, asked before the hero acts
// and graded with the verdict. Most answers are worked out from the hand itself (the modeled
// ranges, the board, the bet size), so the same idea can have a different answer next time.
//
// Each concept is { id, title, fits(s), make(s, rng), explain(q) }:
//   fits(s)        whether the idea applies to this spot (cheap checks first)
//   make(s, rng)   { prompt, options: [{ label, correct }], ...facts } or null when the hand's own
//                  numbers make the question unclear (too close to call between two answers)
//   explain(q)     the review text, shown after the answer
// The same concept is never asked twice in a row, and recently asked ones wait their turn.
import { evaluateHand, heroDraws, postflopStrength } from './simulation.js';
import { equityVsRange } from './range-recap.js';

const LETTERS = ['A', 'B', 'C'];
const RANK_ORDER = '23456789TJQKA';
const pct = (x) => Math.round(x * 100);
const total = (range) => range.reduce((n, x) => n + x.weight, 0);

function shuffle(list, rng) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Three percentages, ascending, with the right one in a random slot (spaced so only one is close). */
function numberOptions(correct, rng, step = 15) {
  const c = Math.round(correct);
  const layouts = [[0, step, 2 * step], [-step, 0, step], [-2 * step, -step, 0]]
    .filter((offs) => offs.every((o) => c + o >= 3 && c + o <= 97));
  const offs = layouts[Math.floor(rng() * layouts.length)] ?? [-step, 0, step];
  return offs.map((o) => ({ label: `${c + o}%`, correct: o === 0 }));
}

/** Weighted mean of fn over a range. */
function meanOver(range, fn) {
  const w = total(range);
  return w ? range.reduce((n, x) => n + fn(x.cards) * x.weight, 0) / w : 0;
}

const strengthOn = (board) => (cards) => postflopStrength(cards, board).strength;
const isDrawing = (board) => (cards) => {
  if (board.length >= 5) return 0;
  if (postflopStrength(cards, board).strength >= 0.6) return 0;
  const d = heroDraws(cards, board);
  return d.flush || d.straight ? 1 : 0;
};
const isStrongest = (board) => (cards) => (postflopStrength(cards, board).strength >= 0.78 ? 1 : 0);

/** The hero's draw, in words, for the review (the hand is only named after acting). */
function drawWords(s) {
  const d = heroDraws(s.hero.cards, s.board);
  if (d.flush && d.straight) return 'a flush draw and a straight draw';
  if (d.flush) return 'a flush draw';
  if (d.straight === 'open-ended') return 'an open-ended straight draw';
  if (d.straight === 'gutshot') return 'a gutshot';
  return '';
}

const SIZES = [
  { b: 0.5, words: 'half-pot' },
  { b: 0.75, words: '¾-pot' },
  { b: 1, words: 'pot-size' },
  { b: 1.5, words: '1.5× pot' },
];

export const CONCEPTS = [
  {
    // Card removal, measured: which of the opponent's combos the hero's two cards take away.
    id: 'blockers',
    title: 'Blockers',
    fits: (s) => s.street !== 'flop',
    make(s) {
      const full = s.villainRangeBoardOnly();
      const heroScore = evaluateHand([...s.hero.cards, ...s.board]).score;
      let blockedBeat = 0;
      let blocked = 0;
      let restBeat = 0;
      let rest = 0;
      for (const { cards, weight } of full) {
        const beats = evaluateHand([...cards, ...s.board]).score > heroScore ? 1 : 0;
        if (cards.some((c) => s.hero.cards.includes(c))) { blocked += weight; blockedBeat += weight * beats; } else { rest += weight; restBeat += weight * beats; }
      }
      if (blocked < 1 || rest < 1) return null;
      const removedShare = blockedBeat / blocked;
      const rangeShare = restBeat / rest;
      const diff = removedShare - rangeShare;
      if (Math.abs(Math.abs(diff) - 0.08) < 0.03) return null; // too close to the line to grade
      const answer = diff > 0.08 ? 'beat' : diff < -0.08 ? 'lose' : 'even';
      return {
        prompt: `Your two cards remove some of ${s.vp}’s combos. Which do they remove more of?`,
        options: [
          { label: s.street === 'river' ? 'Hands that beat you' : 'Hands ahead of you now', correct: answer === 'beat' },
          { label: s.street === 'river' ? 'Hands you beat' : 'Hands behind you now', correct: answer === 'lose' },
          { label: 'About the same mix as their range', correct: answer === 'even' },
        ],
        facing: Boolean(s.price),
        removed: Math.round(blocked),
        removedShare: pct(removedShare),
        rangeShare: pct(rangeShare),
        answer,
      };
    },
    explain(q) {
      const fact = `Your cards remove about ${q.removed} of ${q.vp}’s combos; ${q.removedShare}% of those ${q.street === 'river' ? 'beat you' : 'are ahead of you now'}, against ${q.rangeShare}% of the rest of their range.`;
      const use = q.facing
        ? 'Facing a bet, removing hands that beat you makes a call better, and removing their bluffs makes it worse.'
        : 'When bluffing, you want to remove the hands that would call and leave the ones that fold.';
      return `${fact} ${use}`;
    },
  },
  {
    // Why the river bluff share follows from the bet size: b / (1 + 2b) of the bets.
    id: 'bluffShare',
    title: 'Value-to-bluff ratio',
    fits: (s) => s.street === 'river' && !s.price,
    make(s, rng) {
      const size = SIZES[Math.floor(rng() * SIZES.length)];
      const share = (size.b / (1 + 2 * size.b)) * 100;
      return {
        prompt: `A balanced ${size.words} river bet: about what share of it can be bluffs?`,
        options: numberOptions(share, rng, 12),
        size: size.words,
        share: Math.round(share),
      };
    },
    explain(q) {
      return `A ${q.size} bet offers the caller ${q.share}% pot odds, so up to ${q.share}% of a balanced betting range can be bluffs (bet ÷ (pot + 2 × bet)). Bigger bets carry more bluffs, but each one risks more, so they need a range with more of the strongest hands.`;
    },
  },
  {
    // Minimum defense: how much must continue so any two cards can't bluff at a profit.
    id: 'mdf',
    title: 'Minimum defense',
    fits: (s) => Boolean(s.price) && s.hero.committed === 0 && s.price.pot > s.price.toCall,
    make(s, rng) {
      const before = s.price.pot - s.price.toCall;
      const mdf = (before / s.price.pot) * 100;
      return {
        prompt: `${s.vp} bets ${s.price.toCall} BB into ${Math.round(before * 10) / 10} BB. How much of your range must keep going so their bluffs can’t auto-profit?`,
        options: numberOptions(mdf, rng, 15),
        bet: s.price.toCall,
        before: Math.round(before * 10) / 10,
        mdf: Math.round(mdf),
      };
    },
    explain(q) {
      return `Minimum defense = pot ÷ (pot + bet) = ${q.before} ÷ ${Math.round((q.before + q.bet) * 10) / 10} = ${q.mdf}%. Fold more than that and ${q.vp} profits by betting any two cards. It is a guide for the whole range: your own hand still decides whether it is part of the defending share.`;
    },
  },
  {
    // Range advantage: whose whole range the board favors, from the modeled lines.
    id: 'rangeAdvantage',
    title: 'Range advantage',
    fits: (s) => s.street !== 'river' && Boolean(s.heroRange()),
    make(s) {
      const fn = strengthOn(s.board);
      const mine = meanOver(s.heroRange(), fn);
      const theirs = meanOver(s.villainRangeBoardOnly(), fn);
      const diff = mine - theirs;
      if (Math.abs(Math.abs(diff) - 0.03) < 0.01) return null;
      const answer = diff > 0.03 ? 'hero' : diff < -0.03 ? 'villain' : 'even';
      return {
        prompt: 'Whose range does this board favor overall?',
        options: [
          { label: 'Yours', correct: answer === 'hero' },
          { label: `${s.vp}’s`, correct: answer === 'villain' },
          { label: 'About even', correct: answer === 'even' },
        ],
        mine: Math.round(mine * 100),
        theirs: Math.round(theirs * 100),
        answer,
      };
    },
    explain(q) {
      const who = q.answer === 'hero' ? 'Your range hits this board harder' : q.answer === 'villain' ? `${q.vp}’s range hits this board harder` : 'Neither range clearly leads on this board';
      return `${who} (average hand strength ${q.mine} for you, ${q.theirs} for ${q.vp}, on a 0–100 scale, from both lines so far). The range that leads can bet often and small; the one behind checks more and defends selectively.`;
    },
  },
  {
    // Nut advantage: who has more of the very top of the range, which is what allows big bets.
    id: 'nutAdvantage',
    title: 'Nut advantage',
    fits: (s) => Boolean(s.heroRange()),
    make(s) {
      const fn = isStrongest(s.board);
      const mine = meanOver(s.heroRange(), fn);
      const theirs = meanOver(s.villainRangeBoardOnly(), fn);
      if (mine + theirs < 0.04) return null;
      const ratio = (mine + 0.005) / (theirs + 0.005);
      if ((ratio > 1.3 && ratio < 1.6) || (ratio < 1 / 1.3 && ratio > 1 / 1.6)) return null;
      const answer = ratio >= 1.6 ? 'hero' : ratio <= 1 / 1.6 ? 'villain' : 'even';
      return {
        prompt: 'Who holds more of the very strongest hands here?',
        options: [
          { label: 'You', correct: answer === 'hero' },
          { label: s.vp, correct: answer === 'villain' },
          { label: 'About even', correct: answer === 'even' },
        ],
        mine: pct(mine),
        theirs: pct(theirs),
        answer,
      };
    },
    explain(q) {
      const lead = q.answer === 'hero' ? 'You have the nut advantage' : q.answer === 'villain' ? `${q.vp} has the nut advantage` : 'Neither side has a clear nut advantage';
      return `${lead}: two pair or better is ${q.mine}% of your range and ${q.theirs}% of ${q.vp}’s. The side with more of the top hands can use big bets and raises, because the other side can’t have enough strong hands to push back.`;
    },
  },
  {
    // Board texture, measured as how much of the opponent's range is still drawing.
    id: 'drawShare',
    title: 'Board texture',
    fits: (s) => s.street !== 'river',
    make(s) {
      const share = meanOver(s.villainRangeBoardOnly(), isDrawing(s.board)) * 100;
      if ([10, 25].some((edge) => Math.abs(share - edge) < 2)) return null;
      const answer = share < 10 ? 'low' : share <= 25 ? 'mid' : 'high';
      return {
        prompt: `How much of ${s.vp}’s range is drawing on this board?`,
        options: [
          { label: 'Under 10%', correct: answer === 'low' },
          { label: '10–25%', correct: answer === 'mid' },
          { label: 'Over 25%', correct: answer === 'high' },
        ],
        share: Math.round(share),
        answer,
      };
    },
    explain(q) {
      const read = q.answer === 'high' ? 'A wet board: many later cards change who is ahead, so strong hands bet bigger to charge draws, and calls get worse when the draws get there.'
        : q.answer === 'mid' ? 'A middling board: some draws to charge, but most of the range is set already.'
          : 'A dry board: few cards change much, so small bets and slow play cost little.';
      return `About ${q.share}% of ${q.vp}’s range is drawing (to a flush or a straight) without a good made hand. ${read}`;
    },
  },
  {
    // Thin value: is the hero ahead of the hands that would call a bet?
    id: 'thinValue',
    title: 'Thin value',
    fits: (s) => s.street === 'river' && !s.price && s.equity >= 45 && s.equity <= 85,
    make(s) {
      const callers = s.topOfRange(0.5);
      if (!callers.length) return null;
      const eq = (equityVsRange(s.hero.cards, s.board, callers) ?? 0) * 100;
      if ([42, 58].some((edge) => Math.abs(eq - edge) < 2)) return null;
      const answer = eq < 42 ? 'less' : eq <= 58 ? 'about' : 'more';
      return {
        prompt: `If only the top half of ${s.vp}’s range calls a bet, how often do you win when called?`,
        options: [
          { label: 'Less than half the time', correct: answer === 'less' },
          { label: 'About half', correct: answer === 'about' },
          { label: 'More than half', correct: answer === 'more' },
        ],
        called: Math.round(eq),
        answer,
      };
    },
    explain(q) {
      const verdict = q.answer === 'more' ? 'so a value bet earns' : q.answer === 'about' ? 'so a bet is close to break-even and checking loses little' : 'so a bet mostly gets called by better and checking is better';
      return `Against the stronger half of ${q.vp}’s range you win about ${q.called}% of the time, ${verdict}. A value bet needs to win more than half the time when it is called; equity against the whole range doesn’t matter, because the worst hands fold.`;
    },
  },
  {
    // Semi-bluffs: the turn bluff that can still win when called.
    id: 'bluffCandidates',
    title: 'Choosing bluffs',
    fits: (s) => s.street === 'turn' && !s.price && s.equity <= 40,
    make(s, rng) {
      return {
        prompt: 'Which weak hands make the best turn bluffs?',
        options: shuffle([
          { label: 'Ones that can still improve on the river', correct: true },
          { label: 'Ones that might win at showdown', correct: false },
          { label: 'Ones with no way to improve', correct: false },
        ], rng),
        draw: drawWords(s),
      };
    },
    explain(q, { beforeAct = false } = {}) {
      const mine = beforeAct ? '' : q.draw ? ` This hand has ${q.draw}, so it can win either way.` : ' This hand has no clean draw, so a bluff here wins only when they fold.';
      return `Semi-bluffs win when they fold and sometimes when they call and you hit. Hands with showdown value would rather check, and hopeless hands give up the river.${mine}`;
    },
  },
  {
    // Protection: betting so hands with outs pay or fold now.
    id: 'protection',
    title: 'Protection',
    fits: (s) => s.street !== 'river' && !s.price && s.strength >= 0.55 && s.strength < 0.88,
    make(s, rng) {
      const top = Math.max(...s.board.map((b) => RANK_ORDER.indexOf(b[0])));
      const share = meanOver(s.villainRange(), (cards) => {
        if (postflopStrength(cards, s.board).strength >= 0.55) return 0;
        const d = heroDraws(cards, s.board);
        return d.flush || d.straight || cards.some((c) => RANK_ORDER.indexOf(c[0]) > top) ? 1 : 0;
      }) * 100;
      if (share < 20) return null;
      return {
        prompt: 'What does a bet here gain most?',
        options: shuffle([
          { label: 'Makes hands with outs pay or fold', correct: true },
          { label: 'Gets called by better hands', correct: false },
          { label: 'Shows you where you stand', correct: false },
        ], rng),
        share: Math.round(share),
      };
    },
    explain(q) {
      return `About ${q.share}% of ${q.vp}’s range is behind now but has outs (draws or overcards). Checking gives those hands a free card; betting makes them pay to draw or fold their equity. Betting “for information” rarely helps: better hands just continue.`;
    },
  },
  {
    // Pot control: checking medium-strength hands back.
    id: 'potControl',
    title: 'Pot control',
    fits: (s) => s.street === 'turn' && !s.price && s.equity >= 45 && s.equity <= 68 && s.strength >= 0.35 && s.strength < 0.62,
    make(s, rng) {
      return {
        prompt: 'What does checking back gain here?',
        options: shuffle([
          { label: 'A cheap showdown, with their bluffs kept in', correct: true },
          { label: 'More value when you’re ahead', correct: false },
          { label: 'Folds from better hands', correct: false },
        ], rng),
      };
    },
    explain(q) {
      return `A medium hand is ahead of ${q.vp}’s weak hands, which fold to a bet, and behind the strong ones, which call. Checking keeps the pot small, reaches showdown cheaply and lets their bluffs bet the river into you.`;
    },
  },
  {
    // Check-raise bluff selection on the flop.
    id: 'checkRaise',
    title: 'Check-raise candidates',
    fits: (s) => s.street === 'flop' && Boolean(s.price) && s.checkedThisStreet,
    make(s, rng) {
      return {
        prompt: 'Which hands make the best check-raise bluffs?',
        options: shuffle([
          { label: 'Draws with plenty of outs', correct: true },
          { label: 'The weakest hands with no outs', correct: false },
          { label: 'Hands good enough to call', correct: false },
        ], rng),
        draw: drawWords(s),
      };
    },
    explain(q, { beforeAct = false } = {}) {
      const mine = beforeAct ? '' : q.draw ? ` This hand has ${q.draw}.` : ' This hand has no strong draw, so it is not a natural check-raise bluff.';
      return `Strong draws win when ${q.vp} folds and still have outs when called, so they are the best check-raise bluffs. Hands good enough to call lose value by raising, and hopeless hands have nothing when called.${mine}`;
    },
  },
  {
    // Bluff-catching against a polarized river bet.
    id: 'bluffCatch',
    title: 'Bluff-catching',
    fits: (s) => s.street === 'river' && Boolean(s.price) && s.price.needed >= 26 && s.equity >= 14 && s.equity <= 48,
    make(s, rng) {
      return {
        prompt: `If ${s.vp}’s big river bet is all strong hands or bluffs, what separates a good call from a fold?`,
        options: shuffle([
          { label: 'Blocking their strong hands, not their bluffs', correct: true },
          { label: 'The pot odds alone', correct: false },
          { label: 'How strong the hand looks', correct: false },
        ], rng),
      };
    },
    explain(q) {
      return `Against a polarized bet, every bluff-catcher beats the bluffs and loses to value, so raw strength barely matters. What matters is card removal: holding cards from ${q.vp}’s strong hands makes them less likely, and holding cards from their missed draws makes their bluffs less likely.`;
    },
  },
];

// The last few concepts asked, newest last, so the next hand picks something else.
const recent = [];
const RECENT = 4;
export function resetConceptHistory() { recent.length = 0; }
export const conceptHistory = () => [...recent];

/** A concept question for the spot, or null when none fits. */
export function buildConceptQuestion(s, { rng = Math.random } = {}) {
  const fitting = CONCEPTS.filter((c) => c.fits(s));
  if (!fitting.length) return null;
  const last = recent.at(-1);
  const fresh = fitting.filter((c) => !recent.includes(c.id));
  const notLast = fitting.filter((c) => c.id !== last && recent.includes(c.id));
  for (const pool of [fresh, notLast]) {
    for (const concept of shuffle(pool, rng)) {
      const made = concept.make(s, rng);
      if (!made) continue;
      recent.push(concept.id);
      while (recent.length > RECENT) recent.shift();
      const options = made.options.map((o, i) => ({ id: LETTERS[i], label: o.label, correct: o.correct }));
      return {
        ...made,
        type: 'bluffQuestions',
        kind: concept.id,
        title: concept.title,
        position: s.vp,
        vp: s.vp,
        street: s.street,
        options,
        correctId: options.find((o) => o.correct).id,
        answerId: null,
      };
    }
  }
  return null;
}

export const conceptById = (id) => CONCEPTS.find((c) => c.id === id);
