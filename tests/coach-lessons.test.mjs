import test from 'node:test';
import assert from 'node:assert/strict';
import { GRAPH_NODES, buildSpotFromGraphNode } from '../src/knowledge-graph.js';
import { calculateStrategy } from '../src/strategy.js';
import { updateSpot } from '../src/game.js';
import { CURRICULUM, CONCEPTS } from '../src/coach-curriculum.js';
import { buildCoachProfile } from '../src/coach-profile.js';
import {
  lessonStage, matchTyped, TEACHABLE, advanceLesson, contrastSpots, findTeachingHand, handClass, lessonLogEntry, pickNextLesson,
  rangeWidth, readIntent, spotFacts, startLesson, bestContrast, spotInterest, leadFamily, teachingCandidates,
} from '../src/coach-lessons.js';
import { SCRIPTED_VOICE, isGrounded, numbersIn, speak } from '../src/coach-voice.js';

const solve = (spot) => calculateStrategy(spot);
const ctx = (profile, extra = {}) => ({ profile, solve, random: () => 0.4, now: 10_000, ...extra });

test('every curriculum spot has teaching content with known concepts', () => {
  assert.equal(TEACHABLE.length, GRAPH_NODES.length);
  for (const node of GRAPH_NODES) {
    const entry = CURRICULUM[node.id];
    assert.ok(entry.idea.length > 40, node.id);
    assert.equal(entry.thoughts.length, 3, node.id);
    for (const t of entry.thoughts) assert.ok(CONCEPTS.includes(t.concept), `${node.id}: ${t.concept}`);
    // Curriculum words carry no numbers: numbers come from the solver at lesson time.
    assert.deepEqual(numbersIn([entry.idea, ...entry.thoughts.map((t) => t.reply)].join(' ').replace(/\d-bet/g, '')), [], node.id);
  }
});

test('the next lesson is the strongest leak, else a played spot, else the course order', () => {
  const empty = buildCoachProfile({});
  assert.deepEqual(pickNextLesson(empty), { nodeId: 'pf-rfi', kind: 'new', reason: '' });
  const spot = buildSpotFromGraphNode('rv-bluff-catch');
  const leaky = buildCoachProfile({ mistakes: [{ key: 'r', spot, loss: 3 }] });
  const pick = pickNextLesson(leaky);
  assert.equal(pick.nodeId, 'rv-bluff-catch');
  assert.equal(pick.kind, 'leak');
  assert.match(pick.reason, /1 saved mistake here, 3 BB lost/);
  // Taught a moment ago: another leak or spot comes first when there is one.
  const taught = buildCoachProfile({ mistakes: [{ key: 'r', spot, loss: 3 }], log: [{ nodeId: 'rv-bluff-catch', ts: 9_000 }] });
  assert.equal(pickNextLesson(taught, { now: 10_000, exclude: ['rv-bluff-catch'] }).nodeId, 'pf-rfi');
});

test('the teaching hand comes from the player when they have one, with what they did', () => {
  const hand = {
    id: 'h1', site: 'RangeLab Training', source: 'training', ts: 5, players: 6, heroPosition: 'BB', opponentPosition: 'BTN',
    heroCards: ['Jh', '9h'], board: [], bbDefendOpp: true, threeBetOpp: true, bbFolded: true, potBB: 2.5,
  };
  const profile = buildCoachProfile({ simulated: [hand] });
  const teach = findTeachingHand(profile, 'pf-bb-defend', solve);
  assert.equal(teach.origin, 'trainer');
  assert.deepEqual(teach.spot.heroCards, ['Jh', '9h']);
  assert.equal(teach.did, 'folded');
  const fallback = findTeachingHand(buildCoachProfile({}), 'pf-bb-defend', solve, { random: () => 0.4 });
  assert.equal(fallback.origin, 'example');
});

test('a hand with nothing to learn is not taught: no always-fold hands, no dead contrasts', () => {
  // Folding 7-3 offsuit in the CO is what the strategy always does: nothing to teach.
  const trash = { id: 't', source: 'imported', site: 'PokerStars', ts: 9, players: 6, heroPosition: 'CO', heroCards: ['7c', '3d'], board: [], rfiOpp: true, rfiAttempt: false };
  const teach = findTeachingHand(buildCoachProfile({ imported: [trash] }), 'pf-rfi', solve, { random: () => 0.4 });
  assert.equal(teach.origin, 'example');
  // An example is a hand on the edge of the range: a clear play that a one-card change flips.
  for (const r of [0.05, 0.3, 0.6, 0.9]) {
    const ex = findTeachingHand(buildCoachProfile({}), 'pf-rfi', solve, { random: () => r });
    const c = bestContrast(ex.spot, ex.result, solve);
    assert.ok(ex.edge || spotInterest(ex.result) >= 10);
    if (ex.edge) assert.ok(spotInterest(ex.result) <= 30 && c && leadFamily(c.result) !== c.family, ex.spot.heroCards.join());
  }
  // No contrast when no nearby hand moves the strategy.
  const spot = updateSpot(buildSpotFromGraphNode('pf-rfi'), { heroCards: ['7c', '3d'] });
  const pure = solve(spot);
  assert.equal(spotInterest(pure), 0);
  const c = bestContrast(spot, pure, solve);
  assert.ok(!c || Math.abs(c.rate - c.base) >= 10 || leadFamily(c.result) !== leadFamily(pure));
  // A contrast that is offered always changes something.
  const close = updateSpot(buildSpotFromGraphNode('pf-rfi'), { heroCards: ['7s', '5s'] });
  const shown = bestContrast(close, solve(close), solve);
  assert.ok(shown && (Math.abs(shown.rate - shown.base) >= 10 || leadFamily(shown.result) !== shown.family));
});

test('a hand from the player keeps its seats preflop', () => {
  const open = { id: 'u', source: 'imported', site: 'PokerStars', ts: 9, players: 6, heroPosition: 'UTG', heroCards: ['Ah', '5h'], board: [], rfiOpp: true, rfiAttempt: false };
  const [first] = teachingCandidates(buildCoachProfile({ imported: [open] }), 'pf-rfi');
  assert.equal(first.origin, 'imported');
  assert.equal(first.spot.heroPosition, 'UTG');
});

test('facts are the engine numbers: price, equity, range width and the mix', () => {
  const spot = updateSpot(buildSpotFromGraphNode('pf-bb-defend'), { heroCards: ['Jh', '9h'] });
  const result = solve(spot);
  const f = spotFacts(spot, result);
  assert.equal(f.needed, Math.round((1.5 / 5.5) * 100));
  assert.equal(f.equity, Math.round(result.equity));
  assert.equal(f.handClass, 'J9s');
  assert.ok(f.width > 20 && f.width < 80);
  assert.equal(rangeWidth({ ...spot, opponentRangeWeights: { AA: 1 } }), 0);
  assert.equal(f.mix.reduce((t, a) => t + a.frequency, 0) >= 99, true);
  assert.equal(handClass(['7d', 'Kc']), 'K7o');
});

test('contrasts change one card and keep the rest of the spot', () => {
  const spot = updateSpot(buildSpotFromGraphNode('pf-bb-defend'), { heroCards: ['Kc', '7d'] });
  const contrasts = contrastSpots(spot);
  assert.ok(contrasts.some((c) => c.change.kind === 'suit' && c.change.to === 'K7s'));
  assert.ok(contrasts.some((c) => c.change.kind === 'kicker' && c.change.to === 'K9o'));
  for (const c of contrasts) {
    assert.equal(c.spot.pot, spot.pot);
    assert.equal(c.spot.heroCards[0], 'Kc');
  }
});

test('a lesson asks before it tells and walks to a takeaway the player can log', () => {
  const profile = buildCoachProfile({});
  let lesson = startLesson('pf-bb-defend', ctx(profile));
  assert.equal(lesson.step, 'open');
  assert.equal(lesson.messages.at(-1).text.startsWith('First, your read.'), true);
  assert.ok(lesson.choices.some((c) => c.id === 'tell'));
  // No strategy numbers before the player has answered.
  assert.ok(!lesson.messages.some((m) => m.card?.type === 'mix'));

  lesson = advanceLesson(lesson, { choice: 'thought:2' }, ctx(profile));
  assert.equal(lesson.step, 'concept');
  assert.equal(lesson.concept, 'price');
  const hinted = advanceLesson(lesson, { choice: 'hint' }, ctx(profile));
  assert.match(hinted.messages.at(-1).text, /^Hint: .*1\.5 ÷ 5\.5/);
  assert.ok(!hinted.choices.some((c) => c.id === 'hint') && hinted.step === 'concept');
  lesson = advanceLesson(hinted, { choice: 'low' }, ctx(profile));
  assert.match(lesson.messages.at(-2).text, /^Right\. 1\.5 ÷ \(4 \+ 1\.5\) is about 27%/);
  assert.equal(lesson.step, 'show-ask');
  // The player commits to a play before the strategy is shown.
  assert.ok(lesson.choices.some((c) => c.id.startsWith('act:')) && !lesson.messages.some((m) => m.card?.type === 'mix'));
  lesson = advanceLesson(lesson, { choice: 'act:call' }, ctx(profile));
  assert.ok(lesson.messages.some((m) => /^You went with call\./.test(m.text)));
  assert.ok(lesson.messages.some((m) => m.card?.type === 'mix'));
  assert.ok(lesson.messages.some((m) => m.card?.type === 'range'));
  assert.equal(lesson.step, 'contrast');
  lesson = advanceLesson(lesson, { choice: 'less' }, ctx(profile));
  assert.ok(lesson.messages.some((m) => m.card?.type === 'compare'));
  assert.equal(lesson.step, 'transfer');
  lesson = advanceLesson(lesson, { choice: lesson.choices[0].id }, ctx(profile));
  // One big-picture question after the hands, then the takeaway.
  assert.equal(lesson.step, 'idea');
  assert.match(lesson.messages.at(-1).text, /^Big-picture question\./);
  const rightAt = lesson.idea.options.findIndex((o) => o.right);
  lesson = advanceLesson(lesson, { choice: `idea:${rightAt}` }, ctx(profile));
  assert.match(lesson.messages.at(-3).text, /^Yes\. .*\(More on this in /);
  assert.equal(lesson.step, 'done');
  assert.match(lesson.messages.at(-2).text, /^The takeaway: /);
  assert.equal(lesson.messages.at(-2).card.type, 'summary');
  assert.ok(lesson.reads.total >= 3 && lesson.reads.right >= 1);
  const entry = lessonLogEntry(lesson, 123);
  assert.deepEqual(Object.keys(entry).sort(), ['hand', 'ideas', 'nodeId', 'origin', 'takeaway', 'ts']);
  assert.equal(entry.ideas.length, 1);
  assert.equal(entry.nodeId, 'pf-bb-defend');
  const done = advanceLesson(lesson, { choice: 'next' }, ctx(profile));
  assert.deepEqual(done.request, { next: true });
});

test('every number a coach message states is one of its facts or the engine sentence', () => {
  const profile = buildCoachProfile({});
  for (const nodeId of ['pf-rfi', 'fl-srp-hu-xr', 'rv-bluff-catch']) {
    let lesson = startLesson(nodeId, ctx(profile));
    for (let i = 0; i < 8 && lesson.step !== 'done'; i += 1) lesson = advanceLesson(lesson, { choice: lesson.choices[0].id }, ctx(profile));
    assert.equal(lesson.step, 'done', nodeId);
    // Checked against the message's own facts only, not against its own sentence.
    for (const m of lesson.messages.filter((x) => x.from === 'coach')) {
      assert.ok(isGrounded(m.text, m.facts ?? {}), m.text);
    }
  }
});

test('typed text without a model: plain intents only, never a guess', () => {
  assert.equal(readIntent('just tell me').intent, 'tell');
  assert.deepEqual(readIntent('teach me 3-bet pots'), { intent: 'topic', nodeId: 'pf-3bet-ip' });
  assert.equal(readIntent('why?').intent, 'why');
  assert.equal(readIntent('next lesson').intent, 'next');
  assert.equal(readIntent('hmm what about my aunt').intent, 'unknown');
  const profile = buildCoachProfile({});
  const lesson = startLesson('pf-rfi', ctx(profile));
  const replied = advanceLesson(lesson, { text: 'hmm what about my aunt' }, ctx(profile));
  assert.equal(replied.step, 'open');
  assert.match(replied.messages.at(-1).text, /didn't catch that/);
  assert.deepEqual(advanceLesson(lesson, { text: 'teach me river bluff catching' }, ctx(profile)).request, { topic: 'rv-bluff-catch', said: 'teach me river bluff catching' });
});

test('a voice may rephrase but not add numbers', async () => {
  const message = { from: 'coach', text: 'A call needs about 27% equity.', facts: { needed: 27, equity: 50 } };
  assert.equal(await speak(SCRIPTED_VOICE, message), message.text);
  const honest = { id: 'test', phrase: async () => 'You need to win 27% of the time, and you win 50%.' };
  assert.equal(await speak(honest, message), 'You need to win 27% of the time, and you win 50%.');
  const inventive = { id: 'test', phrase: async () => 'You need 27%, and solvers defend 64% here.' };
  assert.equal(await speak(inventive, message), message.text);
  const broken = { id: 'test', phrase: async () => { throw new Error('offline'); } };
  assert.equal(await speak(broken, message), message.text);
  assert.ok(isGrounded('Your 10♠ blocks two of their flushes', {}));
});

test('typed answers map onto the replies on offer', () => {
  const pct = [{ id: 'low' }, { id: 'mid' }, { id: 'high' }, { id: 'hint', text: 'Give me a hint' }, { id: 'walk', text: 'Work it out for me' }].map((c) => ({ text: c.id, ...c }));
  assert.equal(matchTyped('27%', pct), 'low');
  assert.equal(matchTyped('about 40', pct), 'mid');
  assert.equal(matchTyped('1/3', pct), 'mid');
  assert.equal(matchTyped('more than half', pct), 'mid');
  assert.equal(matchTyped('70 percent', pct), 'high');
  assert.equal(matchTyped('hint please', pct), 'hint');
  const acts = [{ id: 'act:fold', text: 'Fold' }, { id: 'act:call', text: 'Call' }, { id: 'act:raise', text: 'Raise to 11 BB' }];
  assert.equal(matchTyped("I'd just call", acts), 'act:call');
  assert.equal(matchTyped('3-bet him', acts), 'act:raise');
  assert.equal(matchTyped('muck it', acts), 'act:fold');
  const bets = [{ id: 'act:check', text: 'Check' }, { id: 'act:bet33', text: 'Bet 33%' }, { id: 'act:bet75', text: 'Bet 75%' }];
  assert.equal(matchTyped('bet 75', bets), 'act:bet75');
  assert.equal(matchTyped('c-bet', bets), 'act:bet33');
  assert.equal(matchTyped('check it back', bets), 'act:check');
  const more = [{ id: 'more', text: 'More often' }, { id: 'less', text: 'Less often' }, { id: 'same', text: 'About the same' }];
  assert.equal(matchTyped('less', more), 'less');
  assert.equal(matchTyped('probably the same', more), 'same');
  assert.equal(matchTyped('higher', more), 'more');
  const thoughts = [{ id: 'thought:0', text: 'My hand is too weak to call' }, { id: 'thought:1', text: "I'll be out of position after the flop" }, { id: 'thought:2', text: 'The price is good, so I play' }, { id: 'unsure', text: "I'm not sure" }];
  assert.equal(matchTyped('position', thoughts), 'thought:1');
  assert.equal(matchTyped('good price', thoughts), 'thought:2');
  assert.equal(matchTyped('idk', thoughts), 'unsure');
  assert.equal(matchTyped('purple', thoughts), null);
  // Typed into a live lesson: a number answers the question, a study request switches topic.
  const profile = buildCoachProfile({});
  let lesson = advanceLesson(startLesson('pf-bb-defend', ctx(profile)), { text: 'the price' }, ctx(profile));
  assert.equal(lesson.step, 'concept');
  lesson = advanceLesson(lesson, { text: '25%' }, ctx(profile));
  assert.equal(lesson.step, 'show-ask');
  assert.deepEqual(advanceLesson(lesson, { text: 'teach me 3-bet pots' }, ctx(profile)).request, { topic: 'pf-3bet-ip', said: 'teach me 3-bet pots' });
  assert.equal(advanceLesson(lesson, { text: 'call' }, ctx(profile)).step, 'contrast');
  assert.equal(lessonStage(lesson), 2);
});

test('big-picture questions: fitting, fresh, honest numbers, and on request after a lesson', async () => {
  const { IDEAS, ideasFor, pickIdea } = await import('../src/coach-ideas.js');
  for (const idea of IDEAS) {
    for (const r of [0.1, 0.5, 0.9]) {
      const q = pickIdea('any', { random: () => r, recent: IDEAS.filter((x) => x.id !== idea.id).map((x) => x.id) });
      assert.equal(q.id, idea.id);
      assert.equal(q.options.filter((o) => o.right).length, 1, idea.id);
      assert.ok(q.options.length >= 2 && q.options.every((o) => o.text.length <= 50), idea.id);
      assert.equal(new Set(q.options.map((o) => o.text)).size, q.options.length, idea.id);
    }
  }
  // The numbers are the standard formulas: MDF 100/(100+b), bluff share b/(100+2b).
  const mdf = IDEAS.find((x) => x.id === 'mdf').make(() => 0.5);
  assert.match(mdf.ask, /75% of the pot/);
  assert.ok(mdf.options.some((o) => o.right && o.text === 'About 57%'));
  const ratio = IDEAS.find((x) => x.id === 'bluff-ratio').make(() => 0.7);
  assert.ok(ratio.options.some((o) => o.right && o.text === 'About 33%'));
  // River ideas only for river spots, never a river idea in a preflop lesson.
  assert.ok(!ideasFor('pf-rfi').some((x) => x.id === 'blockers'));
  assert.ok(ideasFor('rv-bluff-catch').some((x) => x.id === 'blockers'));
  // Recent ideas are not repeated.
  const q = pickIdea('rv-bluff-catch', { random: () => 0, recent: ['mdf'] });
  assert.notEqual(q.id, 'mdf');
  // After a lesson, "Big-picture question" asks another and returns to the end of the lesson.
  const profile = buildCoachProfile({});
  let lesson = startLesson('pf-rfi', ctx(profile));
  for (let i = 0; i < 9 && lesson.step !== 'done'; i += 1) lesson = advanceLesson(lesson, { choice: lesson.choices[0].id }, ctx(profile));
  assert.equal(lesson.step, 'done');
  const asked = advanceLesson(lesson, { text: 'ask me a theory question' }, ctx(profile));
  assert.equal(asked.step, 'idea');
  assert.notEqual(asked.idea.id, lesson.ideasAsked[0]);
  const back = advanceLesson(asked, { choice: 'tell' }, ctx(profile));
  assert.equal(back.step, 'done');
  assert.ok(!back.messages.slice(lesson.messages.length).some((m) => /^The takeaway/.test(m.text)));
  for (const m of back.messages.filter((x) => x.from === 'coach')) assert.ok(isGrounded(m.text, m.facts ?? {}), m.text);
});

test('the Coach shows one page at a time: the question shares its page, no hand cards, one chart per page', async () => {
  const { coachPages } = await import('../src/coach-ui.js');
  const profile = buildCoachProfile({});
  let lesson = startLesson('pf-rfi', ctx(profile));
  for (let i = 0; i < 12 && lesson.step !== 'done'; i += 1) {
    const { you, pages } = coachPages(lesson.messages);
    assert.ok(pages.length >= 1);
    if (i > 0) assert.equal(you.from, 'you');
    // The last page carries the question the replies answer.
    assert.equal(pages.at(-1).at(-1).i, lesson.messages.length - 1);
    for (const page of pages) {
      assert.ok(page.filter((x) => x.m.card && x.m.card.type !== 'hand').length <= 1);
      if (page.length > 1) assert.ok(page.reduce((n, x) => n + x.m.text.length, 0) <= 300);
    }
    lesson = advanceLesson(lesson, { choice: lesson.choices[0].id }, ctx(profile));
  }
  assert.equal(lesson.step, 'done');
});
