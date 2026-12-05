// Pre-act questions: range read and equity vs the price. Owned by Claude.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newHand, advance, applyHeroAction, heroToAct, toSpot, createRng } from '../src/simulation.js';
import { resetConceptHistory } from '../src/concept-questions.js';
import {
  QUESTION_TYPES, allAnswered, answerQuestion, buildPreActQuestions, equityBucket, equityPrice, headsUpOpponent,
  rangeDistance, renderAsk, renderRangeFeedback, renderReview,
} from '../src/pre-act-questions.js';

// Collects heads-up hero decisions from passive hands (call or check every time).
function headsUpSpots(limit) {
  const out = [];
  for (let seed = 1; seed <= 120 && out.length < limit; seed += 1) {
    const hand = newHand({ players: 6, seed, heroPosition: 'BB' });
    advance(hand);
    let guard = 0;
    while (!hand.complete && guard++ < 20 && out.length < limit) {
      if (!heroToAct(hand)) { advance(hand); continue; }
      const spot = toSpot(hand);
      if (headsUpOpponent(hand)) out.push({ hand, questions: buildPreActQuestions(hand), toCall: spot.toCall });
      applyHeroAction(hand, { id: spot.toCall > 0 ? 'call' : 'check' });
      advance(hand);
    }
  }
  return out;
}

const spots = headsUpSpots(20);

test('question types: opponent range, the occasional perceived range, equity, and strategy concepts', () => {
  assert.deepEqual(QUESTION_TYPES.map((t) => t.id), ['rangeQuestions', 'perceivedQuestions', 'equityQuestions', 'bluffQuestions']);
});

test('the perceived-range question reads the hero line and never stacks with the equity question', async () => {
  const { perceivedRange } = await import('../src/pre-act-questions.js');
  let asked = null;
  for (let seed = 1; seed <= 80 && !asked; seed += 1) {
    const hand = newHand({ players: 6, seed, heroPosition: 'BTN' });
    advance(hand);
    let guard = 0;
    while (!hand.complete && guard++ < 20 && !asked) {
      if (!heroToAct(hand)) { advance(hand); continue; }
      if (hand.heroLine?.length && hand.board.length >= 3 && headsUpOpponent(hand)) {
        // Empty when a balanced player would never take the hero's line (e.g. an open limp).
        const range = perceivedRange(hand) ?? [];
        // The opponent can't see the hero's cards, so they are not removed from the range.
        const hero = hand.seats.find((s) => s.isHero);
        if (range.length) assert.ok(range.every((x) => !x.cards.some((c) => hand.board.includes(c))));
        assert.ok(hero);
        const qs = buildPreActQuestions(hand);
        const perceived = qs.find((q) => q.type === 'perceivedQuestions');
        if (perceived) {
          assert.equal(qs.some((q) => q.type === 'equityQuestions'), false);
          assert.equal(perceived.options.length, 3);
          assert.match(perceived.prompt, /put you on/);
          asked = perceived;
        }
      }
      const spot = toSpot(hand);
      // Open-raise preflop (a line a balanced player takes), then check or call.
      if (hand.street === 'preflop' && spot.toCall <= 1) applyHeroAction(hand, { id: 'raise', size: 2.5 });
      else applyHeroAction(hand, { id: spot.toCall > 0 ? 'call' : 'check' });
      advance(hand);
    }
  }
  assert.ok(asked, 'a perceived-range question comes up now and then');
});

test('players get at most one question at a decision', () => {
  assert.ok(spots.some(({ questions }) => questions.length === 1));
  assert.ok(spots.every(({ questions }) => questions.length <= 1));
});

test('no questions with two or more opponents left', () => {
  const hand = newHand({ players: 6, seed: 5, heroPosition: 'BB' });
  advance(hand);
  if (hand.seats.filter((s) => !s.isHero && !s.folded).length >= 2) assert.deepEqual(buildPreActQuestions(hand), []);
  assert.equal(headsUpOpponent({ seats: [{ isHero: true }, { position: 'CO' }, { position: 'BTN' }], decisions: [] }), null);
});

test('range question: three distinct ranges, exactly one correct', () => {
  const asked = spots.map((s) => s.questions.find((q) => q.type === 'rangeQuestions')).filter(Boolean);
  assert.ok(asked.length >= 5, `enough heads-up spots got a range question (${asked.length})`);
  for (const q of asked) {
    assert.equal(q.options.length, 3);
    assert.deepEqual(q.options.map((o) => o.id), ['A', 'B', 'C']);
    assert.equal(renderAsk([{ ...q, answerId: null }]).match(/role="radio"/g)?.length, 3);
    assert.equal(q.options.filter((o) => o.kind === 'correct').length, 1);
    assert.equal(q.options.find((o) => o.id === q.correctId).kind, 'correct');
    const kinds = q.options.map((o) => o.kind).sort();
    assert.ok(kinds.includes('tight') && kinds.includes('loose'), `has a tighter and a looser option: ${kinds}`);
    for (const o of q.options) assert.ok(o.combos > 0);
  }
  // The correct letter moves around.
  assert.ok(new Set(asked.map((q) => q.correctId)).size > 1);
});

test('equity question only when facing a bet, graded by the price', () => {
  for (const s of spots) {
    const q = s.questions.find((x) => x.type === 'equityQuestions');
    if (s.toCall <= 0) { assert.equal(q, undefined); continue; }
    if (!q) continue;
    assert.equal(q.options.length, 3);
    assert.ok(q.equity >= 0 && q.equity <= 100 && q.needed > 0 && q.needed < 100);
    assert.equal(q.options.find((o) => o.id === q.correctId).bucket, equityBucket(q.equity, q.needed));
    assert.doesNotMatch(q.prompt, /should/i, 'asked as a fact, not as advice');
  }
  assert.ok(spots.some((s) => s.questions.some((q) => q.type === 'equityQuestions')), 'some spot faces a bet');
});

test('equity buckets compare showdown equity to the selected price', () => {
  assert.equal(equityBucket(20, 30), 'below');
  assert.equal(equityBucket(28, 30), 'about');
  assert.equal(equityBucket(40, 30), 'above');
});

test('a covering all-in excludes chips the hero cannot win', () => {
  const hero = { stack: 5, committed: 0 };
  const villain = { stack: 0, committed: 20 };
  const hand = { street: 'turn', currentBet: 20, pot: 10, seats: [hero, villain] };
  assert.deepEqual(equityPrice(hand, hero, villain), { toCall: 5, pot: 15, needed: 25, closesHand: true });
});

test('settings switch question types off', () => {
  const s = spots.find((x) => x.questions.length);
  assert.ok(s);
  assert.deepEqual(buildPreActQuestions(s.hand, { rangeQuestions: false, perceivedQuestions: false, equityQuestions: false, bluffQuestions: false }), []);
  assert.ok(buildPreActQuestions(s.hand, { rangeQuestions: false }).every((q) => q.type !== 'rangeQuestions'));
});

test('2-step equity question asks for pot odds first, then equity vs range', () => {
  const eqSpot = spots.find((x) => x.questions.some((q) => q.type === 'equityQuestions'));
  assert.ok(eqSpot, 'found an equity question spot');
  const q = structuredClone(eqSpot.questions.find((x) => x.type === 'equityQuestions'));
  assert.match(q.prompt, /Equity needed to call/);
  const step1Html = renderAsk([q]);
  assert.match(step1Html, /1 of 2/);
  assert.equal(allAnswered([q]), false);

  // Answer Step 1 (pot odds) -> advances to Step 2 without finishing the question yet
  assert.equal(answerQuestion([q], `equityQuestions:P${q.priceCorrectId}`), true);
  assert.equal(q.priceAnswerId, q.priceCorrectId);
  assert.equal(allAnswered([q]), false);
  assert.match(q.prompt, /Your equity vs /);
  const step2Html = renderAsk([q]);
  assert.match(step2Html, /2 of 2/);

  // Answer Step 2 (equity vs price) -> question is now fully answered
  assert.equal(answerQuestion([q], `equityQuestions:${q.correctId}`), true);
  assert.equal(allAnswered([q]), true);
  const reviewHtml = renderReview([q]);
  assert.match(reviewHtml, /is-correct/);
  assert.match(reviewHtml, /[\d.]+ ÷ [\d.]+ BB = [\d.]+%/);
  assert.doesNotMatch(reviewHtml, /You need [\d.]+%, not/);
});

test('concept questions vary by spot, never repeat back to back, and grade from the hand', () => {
  resetConceptHistory();
  const seen = [];
  const rng = createRng(5);
  for (let seed = 1; seed <= 80; seed += 1) {
    const hand = newHand({ players: 6, seed, heroPosition: ['BB', 'BTN', 'CO'][seed % 3] });
    advance(hand);
    let guard = 0;
    while (!hand.complete && guard++ < 25) {
      if (!heroToAct(hand)) { advance(hand); continue; }
      for (const q of buildPreActQuestions(hand, { rangeQuestions: false, perceivedQuestions: false, equityQuestions: false }, { rng })) seen.push(q);
      const spot = toSpot(hand);
      applyHeroAction(hand, { id: spot.toCall > 0 ? 'call' : 'check' });
      advance(hand);
    }
  }
  const kinds = seen.map((q) => q.kind);
  assert.ok(new Set(kinds).size >= 6, `only ${[...new Set(kinds)].join(', ')}`);
  kinds.slice(1).forEach((k, i) => assert.notEqual(k, kinds[i], 'same concept twice in a row'));
  assert.ok(new Set(seen.map((q) => q.correctId)).size === 3, 'the right answer is not always the same letter');
  for (const q of seen) {
    assert.equal(q.type, 'bluffQuestions');
    assert.equal(q.options.length, 3);
    assert.equal(q.options.filter((o) => o.correct).length, 1);
    const askHtml = renderAsk([q]);
    assert.equal((askHtml.match(/class="pq-bluff-title"/g) ?? []).length, 3);
    const wrong = q.options.find((o) => o.id !== q.correctId);
    const missed = structuredClone(q);
    answerQuestion([missed], `bluffQuestions:${wrong.id}`);
    assert.match(renderReview([missed]), /is-wrong/);
    assert.match(renderRangeFeedback(missed), new RegExp(`Answer: ${q.options.find((o) => o.id === q.correctId).label.replace(/[()]/g, '.')}`));
    assert.equal(answerQuestion([q], `bluffQuestions:${q.correctId}`), true);
    assert.match(renderReview([q]), /is-correct/);
  }
  // Blockers are measured from the opponent's combos that hold the hero's cards.
  const blockers = seen.find((q) => q.kind === 'blockers');
  assert.ok(blockers, 'a blockers question came up');
  assert.match(renderReview([blockers]), /Your cards remove about \d+ of/);
});
test('asking shows no grading; the review grades every answer', () => {
  const s = spots.find((x) => x.questions.length === 2) ?? spots.find((x) => x.questions.length);
  const qs = s.questions.map((q) => ({ ...q, answerId: null }));
  const ask = renderAsk(qs);
  assert.doesNotMatch(ask, /Correct|Too tight|Too loose|is-right|equity was/);
  assert.equal(allAnswered(qs), false);
  assert.equal(answerQuestion(qs, 'rangeQuestions:Z'), false);
  for (const q of qs) assert.ok(answerQuestion(qs, `${q.type}:${q.correctId}`));
  assert.equal(allAnswered(qs), true);
  const review = renderReview(qs, { bestId: 'call' });
  assert.match(review, /is-correct/);
  assert.doesNotMatch(review, /is-wrong/);
  assert.doesNotMatch(review, /reverse implied odds|still works here/);
});

test('range answer review names the action and the hand classes the wider choice overweights', () => {
  const question = {
    type: 'rangeQuestions', position: 'BTN', street: 'turn', move: 'call', answerId: 'C', correctId: 'A',
    options: [
      { id: 'A', kind: 'correct', combos: 25, weights: { KQs: 0.7, QJs: 0.5, T8o: 0.01 }, examples: ['KQs'] },
      { id: 'B', kind: 'tight', combos: 12, weights: { KQs: 0.25, QJs: 0 }, examples: ['AA'] },
      { id: 'C', kind: 'loose', combos: 40, weights: { T8o: 0.65, J9o: 0.4 }, examples: ['T8o'] },
    ],
  };
  const missed = renderReview([question]);
  // The hand classes are drawn as suitless rank tiles with an offsuit marker (card-tiles.js).
  assert.match(missed, /After BTN’s turn call, the simulator discounts hands such as <span[^>]*aria-label="ten-eight offsuit"[\s\S]*?and <span[^>]*aria-label="jack-nine offsuit"/);
  const immediate = renderRangeFeedback(question);
  assert.match(immediate, /Correct range A/);
  assert.match(immediate, /Missed/);
  assert.match(immediate, /After BTN’s turn call/);
  assert.match(immediate, /own estimate of the opponent’s range/);
  assert.match(immediate, /data-command="continue-preact"/);
  const right = renderReview([{ ...question, answerId: 'A' }]);
  assert.match(right, /the modeled range still includes hands such as <span[^>]*aria-label="queen-jack suited"[\s\S]*?and <span[^>]*aria-label="king-queen suited"/);
  assert.match(renderRangeFeedback({ ...question, type: 'perceivedQuestions', answerId: 'A' }), /own estimate of your range/);
});

test('equity answer review distinguishes a closing call from a turn call with betting left', () => {
  const question = {
    type: 'equityQuestions', position: 'CO', street: 'turn', answerId: 'C', correctId: 'A',
    equity: 20, needed: 30, closesHand: false,
    options: [{ id: 'A', bucket: 'below' }, { id: 'B', bucket: 'about' }, { id: 'C', bucket: 'above' }],
  };
  const turn = renderReview([question]);
  assert.match(turn, /below the 30% you need\. More betting can follow/);
  assert.doesNotMatch(turn, /Folding saves chips/);
  const river = renderReview([{ ...question, street: 'river', closesHand: true }]);
  assert.match(river, /below the 30% you need\. Folding saves chips/);
});

test('range distance', () => {
  const a = [{ cards: ['As', 'Ah'], weight: 1 }];
  assert.equal(rangeDistance(a, a), 0);
  assert.equal(rangeDistance(a, [{ cards: ['Ks', 'Kh'], weight: 1 }]), 1);
});

test('equity bands name the numbers around the price', async () => {
  const { equityBands } = await import('../src/pre-act-questions.js');
  assert.deepEqual(equityBands(30), { below: 'Under 26%', about: '26–34%', above: 'Over 34%' });
});

test('the line strip shows each street with the hero and the opponent only', async () => {
  const { renderLineStrip } = await import('../src/pre-act-questions.js');
  const hand = {
    log: [
      { street: 'preflop', position: 'UTG', type: 'fold', label: 'Fold' },
      { street: 'preflop', position: 'CO', type: 'raise', label: 'Raise 2.5', amount: 2.5 },
      { street: 'preflop', position: 'BB', isHero: true, type: 'call', label: 'Call' },
      { street: 'flop', type: 'deal', label: 'Flop', cards: ['As', '7d', '2c'] },
      { street: 'flop', position: 'BB', isHero: true, type: 'check', label: 'Check' },
      { street: 'flop', position: 'CO', type: 'bet', label: 'Bet 1.8', amount: 1.8 },
    ],
  };
  const html = renderLineStrip(hand, 'CO');
  assert.match(html, /Preflop[\s\S]*Raise 2\.5/);
  assert.match(html, /Flop[\s\S]*Bet 1\.8/);
  assert.match(html, /1 other player folded/);
  // One tile per action: the seat (or YOU), a symbol and the amount, coloured by kind.
  assert.match(html, /ls-tile is-bet[^>]*><i>CO<\/i><b>↑<small>2\.5/);
  assert.match(html, /ls-tile is-call is-hero[^>]*><i>YOU<\/i><b>=/);
  assert.match(html, /ls-tile is-check is-hero/);
  assert.doesNotMatch(html, /UTG/);
  // Newest street first in the markup (laid out reversed by CSS).
  assert.ok(html.indexOf('Flop') < html.indexOf('Preflop'));
});

test('the action trail shows every street as tiles, with runs of folds collapsed', async () => {
  const { renderActionTrail } = await import('../src/pre-act-questions.js');
  const html = renderActionTrail([
    { street: 'preflop', position: 'UTG', type: 'fold', label: 'Fold' },
    { street: 'preflop', position: 'HJ', type: 'fold', label: 'Fold' },
    { street: 'preflop', position: 'CO', type: 'raise', label: 'Raise 2.5', amount: 2.5 },
    { street: 'preflop', position: 'BB', isHero: true, type: 'call', label: 'Call', amount: 1.5 },
    { street: 'flop', type: 'deal', label: 'Flop', cards: ['As', '7d', '2c'] },
  ], '3 BB to call');
  assert.match(html, /at-street">Pre</);
  assert.match(html, /title="UTG, HJ fold"><b class="ls-fold-label">2 folds<\/b>/);
  assert.match(html, /ls-tile is-bet[^>]*><i>CO<\/i><b>↑<small>2\.5/);
  assert.match(html, /<i>YOU<\/i><b>=<small>1\.5/);
  assert.match(html, /at-street">Flop<\/span><span class="at-cards">/);
  assert.match(html, /at-status">3 BB to call/);
});

test('a range question is not asked again while that range has barely changed', () => {
  let checked = 0;
  for (let seed = 1; seed <= 60 && checked < 5; seed += 1) {
    const hand = newHand({ players: 6, seed, heroPosition: 'BB' });
    advance(hand);
    let guard = 0;
    while (!hand.complete && guard++ < 20) {
      if (!heroToAct(hand)) { advance(hand); continue; }
      const first = buildPreActQuestions(hand, { equityQuestions: false });
      if (first.length && first[0].type === 'rangeQuestions') {
        // Same decision, same range: asking again would only repeat the answer.
        const again = buildPreActQuestions(hand, { equityQuestions: false });
        assert.ok(!again.some((q) => q.type === 'rangeQuestions'));
        checked += 1;
      }
      const spot = toSpot(hand);
      applyHeroAction(hand, { id: spot.toCall > 0 ? 'call' : 'check' });
      advance(hand);
    }
  }
  assert.ok(checked >= 3);
});

test('the history shows the pot at the start of each street and bets as a share of it', async () => {
  const { renderActionTrail, renderLineStrip } = await import('../src/pre-act-questions.js');
  const log = [
    { street: 'preflop', position: 'CO', type: 'raise', label: 'Raise 2.5', amount: 2.5, pot: 4 },
    { street: 'preflop', position: 'BB', isHero: true, type: 'call', label: 'Call', amount: 1.5, pot: 5.5 },
    { street: 'flop', type: 'deal', label: 'Flop', cards: ['As', '7d', '2c'], pot: 6 },
    { street: 'flop', position: 'BB', isHero: true, type: 'check', label: 'Check', pot: 6 },
    { street: 'flop', position: 'CO', type: 'bet', label: 'Bet 4', amount: 4, pot: 10 },
  ];
  for (const html of [renderActionTrail(log), renderLineStrip({ log }, 'CO')]) {
    assert.match(html, /Pot 6</);
    assert.match(html, /67% pot/);
  }
  assert.doesNotMatch(renderActionTrail(log, 'Unopened pot'), /Pot 1\.5|Unopened pot/);
  assert.match(renderLineStrip({ log }, 'CO'), /Pot 1\.5/);
});

test('a wrong equity answer is marked wrong on each step, with the formula and the actual equity before acting', () => {
  const eqSpot = spots.find((x) => x.questions.some((q) => q.type === 'equityQuestions'));
  const q = structuredClone(eqSpot.questions.find((x) => x.type === 'equityQuestions'));
  // Step 1 options carry no value colouring that could make a wrong price look right.
  assert.doesNotMatch(renderAsk([q]), /pq-band is-(below|about|above)/);
  const wrongPrice = q.priceOptions.find((o) => o.id !== q.priceCorrectId);
  answerQuestion([q], `equityQuestions:P${wrongPrice.id}`);
  const step2 = renderAsk([q]);
  assert.match(step2, /✗ Wrong/);
  assert.match(step2, new RegExp(`Not ~${wrongPrice.pct}%`));
  assert.match(step2, /[\d.]+ ÷ [\d.]+ BB = [\d.]+%/);
  const wrongBand = q.options.find((o) => o.id !== q.correctId);
  answerQuestion([q], `equityQuestions:${wrongBand.id}`);
  const shown = renderRangeFeedback(q);
  assert.match(shown, /✗ Missed/);
  assert.match(shown, new RegExp(`You need ${q.needed}%, not ~${wrongPrice.pct}%`));
  assert.match(shown, /You have [\d.]+% vs \w+ \(not /);
  assert.match(shown, /data-command="continue-preact"/);
});

test('nothing asked before acting names the player\'s hand or its strength', () => {
  // The hand is named only in the analysis after the action (insight.js, lesson.js).
  const named = /\b(pairs?|two pair|sets?|trips|flush(es)?|straights?|full house|high card|overpair|underpair|kicker|nuts|bluff-catcher you hold|your (strong|weak|medium))\b|-high\b/i;
  let asked = 0;
  for (const { questions } of spots) {
    for (const q of questions) {
      asked += 1;
      const html = renderAsk([q]) + (q.priceOptions ? renderAsk([{ ...q, priceAnswerId: q.priceCorrectId }]) : '');
      const ask = `${q.prompt} ${q.pricePrompt ?? ''} ${q.equityPrompt ?? ''} ${html.replace(/<[^>]+>/g, ' ')}`;
      assert.doesNotMatch(ask.replace(/\b(AA|KK|QQ|JJ|TT|\d\d|[AKQJT2-9]{2}[so]?)\b/g, ''), named, ask);
    }
  }
  assert.ok(asked > 0);
});

test('a concept answer gets the same result card before acting, without naming what the hero holds', () => {
  const q = {
    type: 'bluffQuestions', kind: 'bluffCandidates', vp: 'BB', draw: 'a flush draw', answerId: 'B', correctId: 'A',
    options: [{ id: 'A', label: 'Ones that can still improve on the river' }, { id: 'B', label: 'Ones that might win at showdown' }],
  };
  const before = renderRangeFeedback(q);
  assert.match(before, /pq-immediate-feedback/);
  assert.match(before, /✗ Missed/);
  assert.match(before, /data-command="continue-preact"/);
  assert.doesNotMatch(before, /This hand has/);
  assert.match(renderReview([q]), /This hand has a flush draw/);
});
