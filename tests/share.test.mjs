import test from 'node:test';
import assert from 'node:assert/strict';
import { APP_URL, challengeMessage, shareChallenge, shareLinks } from '../src/share.js';

test('the default challenge is the taunt plus the app link', () => {
  const text = challengeMessage();
  assert.match(text, /^You gotta work on your game\./);
  assert.ok(text.endsWith(APP_URL));
});

test('the Daily challenge carries only the day number and score', () => {
  const text = challengeMessage({ daily: { number: 42, points: 31, maxPoints: 50, hands: ['AsKs'] } });
  assert.match(text, /31\/50 on RangeLab Daily #42/);
  assert.match(text, /\?room=daily$/);
  assert.doesNotMatch(text, /AsKs|♠|♥|♦|♣/);
});

test('fallback links put the message in Messages, WhatsApp and email', () => {
  const links = shareLinks('hi there');
  assert.deepEqual(links.map((l) => l.id), ['sms', 'whatsapp', 'email']);
  assert.equal(links[0].href, 'sms:?&body=hi%20there');
  assert.equal(links[1].href, 'https://wa.me/?text=hi%20there');
});

test('phones use the native share sheet with the message text', async () => {
  let shared = null;
  const doc = { defaultView: { navigator: { share: async (data) => { shared = data; } }, matchMedia: () => ({ matches: true }) } };
  assert.equal(await shareChallenge({}, doc), 'shared');
  assert.equal(shared.text, challengeMessage());
});

test('closing the share sheet does not open the fallback panel', async () => {
  const doc = { defaultView: { navigator: { share: async () => { throw Object.assign(new Error('x'), { name: 'AbortError' }); } }, matchMedia: () => ({ matches: true }) } };
  assert.equal(await shareChallenge({}, doc), 'dismissed');
});
