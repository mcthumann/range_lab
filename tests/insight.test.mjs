import test from 'node:test';
import assert from 'node:assert/strict';
import { decisionInsight, glossify, insightHtml } from '../src/insight.js';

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
// Tags and the text-style selector after card-tile suits (card-tiles.js) are dropped.
const text = (html) => html.replace(/<[^>]+>/g, '').replace(/\uFE0E/g, '').replace(/&#39;/g, "'");

const all = (out) => [out.key, out.support ?? '', ...out.paragraphs].map(text).join(' ');

test('the key line is the lesson: hand, board, mechanism, and the pick that was made; specifics follow', () => {
  const out = decisionInsight({ spot, result, read, chosen: result.actions[2] });
  assert.equal(out.heading, 'Why calling');
  // Reason-first: it names the hand, the board and why raising is worse, not just the EV table.
  assert.match(text(out.key), /^Raising with an overpair folds out the worse hands you beat and gets called by the better ones/);
  assert.match(text(out.key), /An overpair on a dry J♦7♣2♥ flop is good enough to call/);
  assert.doesNotMatch(text(out.key), /BB worse than/);
  // The specific cost of the pick stays visible under it.
  assert.match(text(out.support), /^Raising puts more money in while 25% of their range \(sets\) already beats you\.$/);
  const more = out.paragraphs.map(text);
  assert.match(more.at(-1), /ahead of 70% of HJ's range \(mostly draws and weaker pairs\) and behind 25% \(mostly sets\)/);
  // No equity number from the combo shares before the river.
  assert.doesNotMatch(all(out), /% equity/);
  assert.match(out.key, /data-gloss="overpair"/);
});

test('a spot played right gets the same reason-first note as a miss; an obvious miss names the error', () => {
  const good = decisionInsight({ spot, result, read, chosen: result.actions[1], tone: 'good' });
  assert.match(text(good.key), /^An overpair on a dry J♦7♣2♥ flop is good enough to call/);
  assert.ok(good.rule);
  const out = decisionInsight({ spot, result, read, chosen: result.actions[0], full: false });
  assert.match(text(out.key), /^Folding gives up a profitable call/);
  assert.match(all(out), /Folding is too weak: you are ahead of 70%/);
});

test('uses measured equity from the equity question, as a benchmark before the river', () => {
  const out = decisionInsight({ spot, result, read, chosen: result.actions[0], questions: [{ type: 'equityQuestions', equity: 81.4 }] });
  assert.match(all(out), /a call needs about 25% equity \(4 BB into a final pot of 16 BB\) and you have about 81%/);
  // The range read is the whole starting range, not the hands that bet: no equity from it.
  const riverSpot = { ...spot, street: 'river', board: ['Jd', '7c', '2h', '4s', '9d'] };
  const river = decisionInsight({ spot: riverSpot, result, read, chosen: result.actions[0] });
  assert.doesNotMatch(all(river), /% equity/);
});

test('an exact solve gives the equity against the betting range, flags a thin call, and contrasts the whole-range read', () => {
  const riverSpot = { ...spot, street: 'river', board: ['Jd', '7c', '2h', '4s', '9d'], toCall: 17, pot: 39 };
  const solved = { ...result, exact: true, solverMeta: { equity: 31.2 },
    actions: [{ id: 'fold', frequency: 1.7, ev: 0 }, { id: 'call', frequency: 98.3, ev: 0.46 }, { id: 'raise', frequency: 0, ev: -0.94 }] };
  const out = decisionInsight({ spot: riverSpot, result: solved, read, tone: 'good' });
  assert.match(text(out.key), /a call needs about 30% equity .* and you have about 31%\. Thin call/);
  assert.match(all(out), /this bet comes mostly from the hands that beat you/);
});

test('a bet split across sizes is one clear bet, with percentages left to the distribution', () => {
  const river = { ...spot, street: 'river', board: ['Qd', '7s', '2c', '9s', '3c'], toCall: 0, pot: 22 };
  const split = { factors: [], actions: [{ id: 'check', frequency: 0, ev: 1.12 }, { id: 'bet-small', size: 7.26, frequency: 35.7, ev: 2.53 },
    { id: 'bet-large', size: 16.5, frequency: 58.8, ev: 2.61 }, { id: 'all-in', size: 87, frequency: 5.5, ev: 2.45 }] };
  const out = decisionInsight({ spot: river, result: split, read, chosen: split.actions[0], tone: 'miss' });
  assert.match(all(out), /^Checking gives up value .* so bet for value\./);
  assert.doesNotMatch(all(out), /deny equity/);
  assert.doesNotMatch(all(out), /59%|36%/);
});

test('the wrong size of the right play is named, with what the size cost', () => {
  const river = { ...spot, street: 'river', board: ['Qd', '7s', '2c', '9s', '3c'], toCall: 0, pot: 22 };
  const r = { exact: true, factors: [], actions: [{ id: 'check', frequency: 0, ev: 18.09 }, { id: 'bet-small', size: 7.26, frequency: 100, ev: 18.49 },
    { id: 'bet-large', size: 16.5, frequency: 0, ev: 18.21 }] };
  const out = decisionInsight({ spot: river, result: r, read, chosen: r.actions[2], tone: 'miss' });
  assert.match(text(out.key), /^Right play, wrong size: 75% pot is worth 18\.21 BB against 18\.49 BB for 33% pot\./);
});

test('glossary links each term once across the write-up and escapes text', () => {
  const [a, b] = glossify(['Your range <b> and range again', 'range and EV, not ev']);
  assert.equal((a.match(/gl-term/g) ?? []).length, 1);
  assert.match(a, /&lt;b&gt;/);
  assert.doesNotMatch(b, /data-gloss="range"/);
  assert.match(b, /data-gloss="EV" aria-expanded="false">EV</);
  assert.doesNotMatch(b, />ev</);
});

test('hands of your own kind are named higher or lower, and the board texture is filled in', () => {
  const s = { street: 'flop', heroCards: ['7d', '7s'], board: ['Qh', '6c', '5s'], toCall: 0, pot: 5.5, heroPosition: 'HJ', opponentPosition: 'BB' };
  const r = { actions: [{ id: 'check', frequency: 20, ev: 1 }, { id: 'bet-small', frequency: 80, ev: 1.2 }], factors: [] };
  const rd = { position: 'BB', ahead: { share: 0.68, kinds: ['no pair'] }, close: { share: 0.06, kinds: [] }, behind: { share: 0.26, kinds: ['underpairs', 'top pair'] } };
  const t = all(decisionInsight({ spot: s, result: r, read: rd, chosen: r.actions[0], tone: 'miss' }));
  assert.match(t, /on a (dry|wet|paired|monotone) Q♥6♣5♠ flop/);
  assert.match(t, /mostly higher underpairs and top pair/);
});

test('a limp into an unopened pot is called a limp', () => {
  const s = { street: 'preflop', spotType: 'rfi', heroCards: ['Kh', '4h'], board: [], toCall: 0.5, pot: 1.5, heroPosition: 'BTN' };
  const r = { actions: [{ id: 'fold', frequency: 0, ev: 0 }, { id: 'call', frequency: 0, ev: 0.1 }, { id: 'raise', frequency: 100, ev: 0.6 }], factors: [] };
  const out = decisionInsight({ spot: s, result: r, chosen: r.actions[1], tone: 'miss' });
  assert.match(text(out.key), /^Limping lets the blinds see a cheap flop/);
});

test('insightHtml shows the key line and puts the rest behind "Why?"', () => {
  const html = insightHtml({ key: 'Key.', paragraphs: ['More.'] });
  assert.match(html, /<p class="insight-key">Key\.<\/p>/);
  assert.match(html, /<details class="insight-more"><summary>Why\?<\/summary><div class="insight-more-body"><p>More\.<\/p><!--more--><\/div><\/details>/);
});

test('routine reviews put supporting detail behind Why without duplicating it', () => {
  const insight = { key: 'The main reason.', support: 'A supporting detail.', paragraphs: ['More.'] };
  const routine = insightHtml(insight, { showSupport: false });
  assert.match(routine, /insight-key">The main reason\.<\/p>/);
  assert.match(routine, /insight-more-body"><p>A supporting detail\.<\/p>/);
  assert.equal(routine.match(/A supporting detail\./g)?.length, 1);
  const close = insightHtml(insight);
  assert.match(close, /insight-support">A supporting detail\.<\/p>/);
  assert.equal(close.match(/A supporting detail\./g)?.length, 1);
});
