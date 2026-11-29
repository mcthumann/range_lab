import test from 'node:test';
import assert from 'node:assert/strict';
import { decisionInsight, glossify } from '../src/insight.js';

const spot = { street: 'flop', heroCards: ['Ks', 'Kc'], board: ['Jd', '7c', '2h'], toCall: 4, pot: 12, texture: 'dry', heroPosition: 'BB', opponentPosition: 'HJ' };
const result = {
  actions: [
    { id: 'fold', label: 'Fold', frequency: 0, ev: 0 },
    { id: 'call', label: 'Call 4', frequency: 92, ev: 3.1 },
    { id: 'raise', label: 'Raise to 14', frequency: 8, ev: 2.4 },
  ],
  factors: [],
};
const read = {
  position: 'HJ',
  ahead: { share: 0.7, kinds: ['draws', 'weaker pairs'] },
  close: { share: 0.05, kinds: [] },
  behind: { share: 0.25, kinds: ['sets'] },
};
const text = (html) => html.replace(/<[^>]+>/g, '').replace(/&#39;/g, "'");

test('explains the leading play with the hand, the spot and the range, then why your pick was worse', () => {
  const out = decisionInsight({ spot, result, read, chosen: result.actions[2] });
  assert.equal(out.heading, 'Why calling fits here');
  assert.equal(out.paragraphs.length, 2);
  const [why, notMine] = out.paragraphs.map(text);
  assert.match(why, /^K♠K♣, an overpair, facing HJ's 50% pot bet on this dry flop is a clear call\./);
  assert.match(why, /ahead of 70% of HJ's range \(mostly draws and weaker pairs\) and behind 25% \(mostly sets\)/);
  // No equity number from the combo shares before the river.
  assert.doesNotMatch(why, /% equity/);
  assert.match(notMine, /^Raising puts more money in while 25% of their range \(sets\) already beats you/);
  assert.doesNotMatch(notMine, /BB/);
  assert.match(out.paragraphs[0], /data-gloss="overpair"/);
});

test('a played-right spot gets only the leading play; an obvious miss gets only the why-not part', () => {
  assert.equal(decisionInsight({ spot, result, read, chosen: result.actions[1] }).paragraphs.length, 1);
  const out = decisionInsight({ spot, result, read, chosen: result.actions[0], full: false });
  assert.equal(out.paragraphs.length, 1);
  assert.match(text(out.paragraphs[0]), /^Folding is too weak: you are ahead of 70%/);
});

test('uses measured equity from the equity question, as a benchmark before the river', () => {
  const out = decisionInsight({ spot, result, read, questions: [{ type: 'equityQuestions', equity: 81.4 }] });
  assert.match(text(out.paragraphs[0]), /about 81% equity against the 25% the pot odds ask for\. More betting can follow/);
  const river = decisionInsight({ spot: { ...spot, street: 'river', board: ['Jd', '7c', '2h', '4s', '9d'] }, result, read });
  assert.match(text(river.paragraphs[0]), /about 73% equity against the 25%/);
  assert.doesNotMatch(text(river.paragraphs[0]), /More betting can follow/);
});

test('glossary links each term once across the write-up and escapes text', () => {
  const [a, b] = glossify(['Your range <b> and range again', 'range and EV, not ev']);
  assert.equal((a.match(/gl-term/g) ?? []).length, 1);
  assert.match(a, /&lt;b&gt;/);
  assert.doesNotMatch(b, /data-gloss="range"/);
  assert.match(b, /data-gloss="EV" aria-expanded="false">EV</);
  assert.doesNotMatch(b, />ev</);
});

test('a brief write-up for an obvious spot played right is the play and where you stand', () => {
  const out = decisionInsight({ spot, result, read, chosen: result.actions[1], brief: true, tone: 'good' });
  assert.equal(out.paragraphs.length, 1);
  const t = text(out.paragraphs[0]);
  assert.match(t, /is a clear call\. Right now you are ahead of 70%/);
  assert.equal(t.split(/(?<=\.)\s+/).length, 2);
});

test('hands of your own kind are named higher or lower, and the board texture is filled in', () => {
  const s = { street: 'flop', heroCards: ['7d', '7s'], board: ['Qh', '6c', '5s'], toCall: 0, pot: 5.5, heroPosition: 'HJ', opponentPosition: 'BB' };
  const r = { actions: [{ id: 'check', frequency: 20, ev: 1 }, { id: 'bet-small', frequency: 80, ev: 1.2 }], factors: [] };
  const rd = { position: 'BB', ahead: { share: 0.68, kinds: ['no pair'] }, close: { share: 0.06, kinds: [] }, behind: { share: 0.26, kinds: ['underpairs', 'top pair'] } };
  const t = text(decisionInsight({ spot: s, result: r, read: rd }).paragraphs[0]);
  assert.match(t, /on this (dry|wet|paired|monotone) flop/);
  assert.match(t, /mostly higher underpairs and top pair/);
});

test('a limp into an unopened pot is called a limp', () => {
  const s = { street: 'preflop', spotType: 'rfi', heroCards: ['Kh', '4h'], board: [], toCall: 0.5, pot: 1.5, heroPosition: 'BTN' };
  const r = { actions: [{ id: 'fold', frequency: 0, ev: 0 }, { id: 'call', frequency: 0, ev: 0.1 }, { id: 'raise', frequency: 100, ev: 0.6 }], factors: [] };
  const out = decisionInsight({ spot: s, result: r, chosen: r.actions[1], tone: 'miss' });
  assert.match(text(out.paragraphs.at(-1)), /^Limping into an unopened pot/);
});
