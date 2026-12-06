import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateStrategy } from '../src/strategy.js';
import { buildCoachProfile } from '../src/coach-profile.js';
import { advanceLesson, mixWords, playInText, readIntent, startLesson } from '../src/coach-lessons.js';
import { acceptVoiceReply, chromeVoice, voicePrompt } from '../src/coach-voice.js';

const ctx = { profile: buildCoachProfile({}), solve: (spot) => calculateStrategy(spot), random: () => 0.4, now: 10_000 };
const last = (lesson) => lesson.messages.at(-1);

test('the words a stuck player types always do something', () => {
  assert.equal(readIntent('idk').intent, 'unsure');
  assert.equal(readIntent("I don't understand").intent, 'unsure');
  assert.equal(readIntent('hint').intent, 'hint');
  assert.equal(readIntent('undo').intent, 'undo');
  assert.equal(readIntent('go back').intent, 'undo');
  assert.deepEqual(readIntent('what is pot odds?').term?.key, 'pot odds');
  assert.equal(readIntent('what is fold equity').term?.key, 'fold equity');
  assert.equal(readIntent('how much should I raise').intent, 'size');

  let lesson = startLesson('rv-bluff-catch', ctx);
  // "hint" at the opening question means "I'm not sure", the reply that helps there.
  const open = advanceLesson(lesson, { text: 'hint' }, ctx);
  assert.equal(open.step, 'concept');
  assert.equal(open.messages.at(-2).meant, "I'm not sure");
  // "idk" at a number question gives the hint, then the walkthrough.
  lesson = advanceLesson(lesson, { choice: 'thought:0' }, ctx);
  const hinted = advanceLesson(lesson, { text: 'idk' }, ctx);
  assert.match(last(hinted).text, /^Hint:/);
  const walked = advanceLesson(hinted, { text: 'no idea' }, ctx);
  assert.equal(walked.step, 'show-ask');
  // Definitions and sizing questions answer and stay on the question.
  const defined = advanceLesson(lesson, { text: 'what are pot odds?' }, ctx);
  assert.match(last(defined).text, /^Pot odds:/);
  assert.equal(defined.step, 'concept');
  assert.deepEqual(defined.choices, lesson.choices);
  assert.match(last(advanceLesson(lesson, { text: 'how much should I bet' }, ctx)).text, /sizes/);
  // Undo is a request for the app, not a message.
  assert.deepEqual(advanceLesson(lesson, { text: 'undo' }, ctx).request, { undo: true });
  // Text nothing understands is marked, so an AI voice can try it.
  assert.equal(advanceLesson(lesson, { text: 'asdfgh' }, ctx).unmatched, true);
  // A reply chosen for typed text (by the AI voice) advances with the player's own words shown.
  const chosen = advanceLesson(lesson, { text: 'pretty cheap call I reckon', choice: 'low' }, ctx);
  assert.equal(chosen.step, 'show-ask');
  assert.equal(chosen.messages.find((m) => m.from === 'you' && m.text === 'pretty cheap call I reckon')?.meant, 'Under 33%');
});

test('a first read that names a play is credited at the reveal', () => {
  assert.equal(playInText('I have top pair, so I call'), 'call');
  assert.equal(playInText('My hand is too weak to open'), 'fold');
  assert.equal(playInText('A check-raise could take it down'), 'raise');
  assert.equal(playInText("I'll be out of position after the flop"), null);
  let lesson = startLesson('rv-bluff-catch', ctx);
  for (const choice of ['thought:0', 'low', 'show']) lesson = advanceLesson(lesson, { choice }, ctx);
  assert.ok(lesson.messages.some((m) => /Your first read said call/.test(m.text)));
  assert.equal(lesson.reads.total, 2);
});

test('the reveal reads frequency first, and the concept question is asked once', () => {
  assert.equal(mixWords([{ label: 'Bet 75%', frequency: 78 }, { label: 'Check', frequency: 22 }, { label: 'Fold', frequency: 0 }]), '78% bet 75% pot, 22% check');
  const lesson = advanceLesson(startLesson('pf-rfi', ctx), { choice: 'thought:2' }, ctx);
  assert.equal((last(lesson).text.match(/\?/g) ?? []).length, 1);
});

test('an AI voice picks a reply on offer or answers with numbers already shown', async () => {
  const lesson = advanceLesson(startLesson('rv-bluff-catch', ctx), { choice: 'thought:0' }, ctx);
  assert.deepEqual(acceptVoiceReply({ kind: 'choice', choice: 'low', answer: '' }, lesson), { choice: 'low' });
  assert.equal(acceptVoiceReply({ kind: 'choice', choice: 'act:raise', answer: '' }, lesson), null);
  assert.deepEqual(acceptVoiceReply({ kind: 'answer', choice: '', answer: 'You put in 17 BB. Compare it with the 56 BB pot.' }, lesson),
    { text: 'You put in 17 BB. Compare it with the 56 BB pot.' });
  // A number the player has not been shown (the answer, 30%) is refused.
  assert.equal(acceptVoiceReply({ kind: 'answer', choice: '', answer: 'You need about 30%.' }, lesson), null);
  assert.equal(acceptVoiceReply('not json', lesson), null);
  assert.doesNotMatch(voicePrompt('hm', lesson), /30%/);

  const prompts = [];
  const fake = {
    availability: async () => 'available',
    create: async ({ initialPrompts }) => ({
      initialPrompts,
      clone: async () => ({ prompt: async (text, { responseConstraint }) => { prompts.push({ text, responseConstraint }); return JSON.stringify({ kind: 'choice', choice: 'low', answer: '' }); }, destroy() {} }),
    }),
  };
  const voice = chromeVoice(fake);
  assert.equal(await voice.availability(), 'available');
  assert.deepEqual(await voice.reply('cheap, I think', { lesson }), { choice: 'low' });
  assert.ok(prompts[0].responseConstraint.properties.choice.enum.includes('low'));
  assert.match(prompts[0].text, /Player typed: cheap, I think/);
  assert.equal(await chromeVoice({ availability: async () => { throw new Error('no'); } }).availability(), 'unavailable');
});

test('with nothing to call, "fold" and "call" read as the free check', async () => {
  const { matchTyped } = await import('../src/coach-lessons.js');
  const unbet = [{ id: 'act:check', text: 'Check' }, { id: 'act:bet-small', text: 'Bet 33%' }, { id: 'act:all-in', text: 'All-in' }];
  assert.equal(matchTyped('fold', unbet), 'act:check');
  assert.equal(matchTyped('call', unbet), 'act:check');
  assert.equal(matchTyped('my hand is too weak', unbet), 'act:check');
  const facing = [{ id: 'act:fold', text: 'Fold' }, { id: 'act:call', text: 'Call' }, { id: 'act:raise', text: 'Raise' }];
  assert.equal(matchTyped('too weak', facing), 'act:fold');
  assert.equal(matchTyped('call', facing), 'act:call');
});
