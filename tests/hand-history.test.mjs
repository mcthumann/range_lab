// Hand History Parser & Leak Analyzer checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createSpot } from '../src/game.js';
import { SITE_GUIDES, PROFILE_MIN_SAMPLES, analyzeProfile, classifyDrillDomain, decodeHandHistory, handToProfileRecord, parseHandHistory, recencyWeight } from '../src/hand-history.js';
import { renderProfile } from '../src/profile-ui.js';

const SAMPLE_PATH = new URL('../data/sample-hands/sample-6max-session.txt', import.meta.url);

test('site guides cover the supported rooms with export steps and official help', () => {
  const ids = SITE_GUIDES.map((g) => g.id);
  for (const needed of ['pokerstars', 'ggpoker', 'acr', 'ignition', '888poker', 'partypoker', 'pokernow']) {
    assert.ok(ids.includes(needed), `missing guide ${needed}`);
  }
  for (const guide of SITE_GUIDES) {
    assert.equal(new URL(guide.help).protocol, 'https:', guide.id);
    assert.ok(Array.isArray(guide.steps) && guide.steps.length >= 2, guide.id);
  }
});

test('sample 6-max PokerStars session parses all hands and detects actionable leaks & strengths', async () => {
  const raw = await readFile(SAMPLE_PATH, 'utf8');
  const { hands, site, skipped } = parseHandHistory(raw);
  assert.equal(site, 'PokerStars');
  assert.equal(skipped, 0);
  assert.equal(hands.length, 24);
  assert.ok(hands.every((h) => h.heroCards.length === 2));

  const profile = analyzeProfile(hands);
  assert.equal(profile.totals.hands, 24);
  assert.ok(profile.leaks.length >= 3, `expected at least 3 leaks, got ${profile.leaks.length}`);
  assert.ok(profile.strengths.length >= 1, `expected at least 1 strength, got ${profile.strengths.length}`);
  assert.ok(profile.notableHands.length >= 3);

  // Every recommended drill spotId must exist in the RangeLab spot library
  for (const leak of profile.leaks) {
    assert.doesNotThrow(() => createSpot(leak.spotId), `invalid spotId ${leak.spotId}`);
  }
});

test('parses GGPoker, Ignition [ME], and PokerNow CSV formats cleanly', () => {
  const ggHand = `Poker Hand #HD123456789: Hold'em No Limit ($0.25/$0.50) - 2026/11/10 12:00:00
Table 'RushAndCash1' 6-max Seat #1 is the button
Seat 1: Hero ($50 in chips)
Seat 2: Villain1 ($50 in chips)
Seat 3: Villain2 ($50 in chips)
Villain1: posts small blind $0.25
Villain2: posts big blind $0.50
*** HOLE CARDS ***
Dealt to Hero [Ah Kh]
Hero: raises $0.75 to $1.25
Villain1: folds
Villain2: calls $0.75
*** FLOP *** [As 8d 3c]
Villain2: checks
Hero: bets $1.00
Villain2: folds
Uncalled bet ($1.00) returned to Hero
Hero collected $2.60 from pot`;

  const gg = parseHandHistory(ggHand);
  assert.equal(gg.site, 'GGPoker');
  assert.equal(gg.hands.length, 1);
  assert.equal(gg.hands[0].heroPosition, 'BTN');
  assert.equal(gg.hands[0].pfr, true);
  assert.equal(gg.hands[0].cbetAttempt, true);
  assert.ok(gg.hands[0].netBB > 0);

  const ignHand = `Ignition Hand #4412009911 TBL#991 HOLDEM No Limit - 2026-11-12 18:10:00
Seat 1: Small Blind ($100 in chips)
Seat 2: Big Blind [ME] ($100 in chips)
Seat 3: Dealer ($100 in chips)
Small Blind : Small Blind $0.50
Big Blind [ME] : Big Blind $1.00
*** HOLE CARDS ***
Big Blind [ME] : Card dealt to a spot [Jh 9h]
Dealer : Raises $2.50 to $2.50
Small Blind : Folds
Big Blind [ME] : Folds
Dealer : Return uncalled portion of bet $1.50
Dealer : Hand result $2.50`;

  const ign = parseHandHistory(ignHand);
  assert.equal(ign.site, 'Ignition / Bovada');
  assert.equal(ign.hands.length, 1);
  assert.equal(ign.hands[0].heroPosition, 'BB');
  assert.equal(ign.hands[0].bbDefendOpp, true);
  assert.equal(ign.hands[0].bbFolded, true);

  const pnCsv = `entry,at,order
"-- starting hand #1  (dealer: ""Alice @ a1"") --",2026-11-20T10:00:00.000Z,1
"Player stacks: #1 ""Alice @ a1"" (100) | #2 ""Bob @ b2"" (100) | #3 ""Cara @ c3"" (100)",2026-11-20T10:00:01.000Z,2
"Your hand is As, Qd",2026-11-20T10:00:02.000Z,3
"""Bob @ b2"" posts a small blind of 0.5",2026-11-20T10:00:03.000Z,4
"""Cara @ c3"" posts a big blind of 1",2026-11-20T10:00:04.000Z,5
"""Alice @ a1"" raises to 2.5",2026-11-20T10:00:05.000Z,6
"""Bob @ b2"" folds",2026-11-20T10:00:06.000Z,7
"""Cara @ c3"" folds",2026-11-20T10:00:07.000Z,8
"Uncalled bet of 1.5 returned to ""Alice @ a1""",2026-11-20T10:00:08.000Z,9
"""Alice @ a1"" collected 2.5 from pot",2026-11-20T10:00:09.000Z,10
-- ending hand #1 --,2026-11-20T10:00:10.000Z,11`;

  const anonymous = parseHandHistory(pnCsv);
  assert.equal(anonymous.hands.length, 0);
  assert.equal(anonymous.needsHero, 1);
  const pn = parseHandHistory(pnCsv, { heroName: 'alice' });
  assert.equal(pn.site, 'PokerNow');
  assert.equal(pn.hands.length, 1);
  assert.equal(pn.hands[0].heroPosition, 'BTN');
  assert.equal(pn.hands[0].pfr, true);
});

test('imports native WPN colonless and UTF-16 histories with actual blinds and payouts', () => {
  const modern = `Hand #40001 - Holdem(No Limit) - $0.05/$0.10 - 2024/06/01 00:00:00 UTC
Table 3-max Seat #1 is the button
Seat 1: Opener ($10)
Seat 2: Small ($10)
Seat 3: Hero ($10)
Small posts the small blind $0.05
Hero posts the big blind $0.10
*** HOLE CARDS ***
Dealt to Hero [6s 3s]
Opener raises $0.25 to $0.25
Small folds
Hero folds
Uncalled bet ($0.15) returned to Opener
*** SUMMARY ***
Total pot $0.25
Seat 1: Opener did not show and won $0.25`;
  const legacy = `Game started at: 2016/8/2 10:50:44
Game ID: 40002 0.02/0.05 Table - 3 (Hold'em)
Seat 1 is the button
Seat 1: Dealer (5.00).
Seat 2: Small (5.00).
Seat 3: Hero (5.00).
Player Small has small blind (0.02)
Player Hero has big blind (0.05)
Player Hero received card: [5d]
Player Hero received card: [Ac]
Player Dealer folds
Player Small folds
Uncalled bet (0.03) returned to Hero
------ Summary ------
Pot: 0.04. Rake 0
*Player Hero mucks (does not show cards). Bets: 0.02. Collects: 0.04. Wins: 0.02.
Game ended at: 2016/8/2 10:51:04`;
  const [newHand] = parseHandHistory(modern).hands;
  assert.deepEqual([newHand.site, newHand.bb, newHand.heroPosition, newHand.potBB, newHand.netBB, newHand.bbFolded],
    ['ACR / WPN', 0.10, 'BB', 2.5, -1, true]);
  const decoded = decodeHandHistory(Buffer.from('\ufeff' + legacy, 'utf16le'));
  const [oldHand] = parseHandHistory(decoded).hands;
  assert.deepEqual([oldHand.id, oldHand.bb, oldHand.heroCards, oldHand.potBB, oldHand.netBB],
    ['40002', 0.05, ['5d', 'Ac'], 0.8, 0.4]);
});

test('retains the Ignition hero seat across spacing changes and reads an uncalled-bet return', () => {
  const raw = `Bovada Hand #41000000 HOLDEM No Limit
Seat 1: Dealer ($25 in chips)
Seat 2: Small Blind ($25 in chips)
Seat 3: Big Blind [ME] ($25 in chips)
Dealer : Set dealer [1]
Small Blind : Small blind $0.10
Big Blind  [ME] : Big blind $0.25
*** HOLE CARDS ***
Big Blind  [ME] : Card dealt to a spot [As Ac]
Dealer : Folds
Small Blind : Raises $0.65 to $0.75
Big Blind  [ME] : Raises $1.75 to $2.00
Small Blind : Folds
Big Blind  [ME] : Return uncalled portion of bet $1.25
Big Blind  [ME] : Hand result $1.50
*** SUMMARY ***
Total Pot($1.50)`;
  const { hands, skipped } = parseHandHistory(raw, { heroName: '[ME]' });
  assert.equal(skipped, 0);
  const [hand] = hands;
  assert.deepEqual([hand.heroPosition, hand.heroStartStackBB, hand.potBB, hand.netBB, hand.threeBetAttempt],
    ['BB', 100, 6, 3, true]);
});

test('imports native PartyPoker and 888 headers, bracketed actions, and uncalled wagers', () => {
  const play = `Table test 6 Max (Real Money)
Seat 1 is the button
Seat 1: Dealer ( $10.00 USD )
Seat 2: Small ( $10.00 USD )
Seat 3: Hero ( $10.00 USD )
Small posts small blind [$0.05 USD].
Hero posts big blind [$0.10 USD].
** Dealing down cards **
Dealt to Hero [ Ks, 5h ]
Dealer raises [$0.25 USD].
Small folds
Hero calls [$0.15 USD].
** Dealing Flop ** [ 3c, 2h, 8d ]
Hero checks
Dealer bets [$0.30 USD].
Hero calls [$0.30 USD].
** Dealing Turn ** [ 3d ]
Hero checks
Dealer checks
** Dealing River ** [ 3s ]
Hero bets [$0.60 USD].
Dealer folds`;
  const party = [`Game #50001 starts.`, '#Game No : 123', '***** Hand History for Game 50001 *****',
    "$10 USD NL Texas Hold'em", play, 'Hero wins $1.70 USD'].join('\n');
  const pacific = ['#Game No : 50002', '***** 888poker.ca-on Hand History for Game 50002 *****',
    '$0.05/$0.10 Blinds No Limit Holdem', play, '** Summary **', 'Hero collected [ $1.10 ]'].join('\n');
  const { hands, skipped } = parseHandHistory(party + '\n\n' + pacific);
  assert.equal(skipped, 0);
  assert.deepEqual(hands.map(({ id, site, netBB, board, potBB }) => [id, site, netBB, board, potBB]), [
    ['50001', 'PartyPoker', 5.5, ['3c', '2h', '8d', '3d', '3s'], 11.5],
    ['50002', '888poker', 5.5, ['3c', '2h', '8d', '3d', '3s'], 11.5],
  ]);
  assert.ok(hands.every(hand => hand.heroPosition === 'BB' && hand.bbDefendOpp && hand.sawFlop));
});

test('PokerNow accepts newest-first entry-only logs and counts calls as street totals', () => {
  const events = [
    '-- starting hand #1 (id: roomAhand1) (No Limit Texas Hold\'em) (dealer: "Bob @ b2") --',
    'Player stacks: #1 "Bob @ b2" (100) | #2 "Cara @ c3" (100) | #3 "Alice @ a1" (100)',
    'Your hand is A♠, K♦',
    '"Cara @ c3" posts a small blind of 0.5',
    '"Alice @ a1" posts a big blind of 1',
    '"Bob @ b2" raises to 3',
    '"Cara @ c3" folds',
    '"Alice @ a1" calls 3',
    'Flop: [K♣, 9♥, 2♠]',
    '"Alice @ a1" checks',
    '"Bob @ b2" bets 2',
    '"Alice @ a1" raises to 5',
    '"Bob @ b2" calls 5',
    'Turn: K♣, 9♥, 2♠ [8♥]',
    'River: K♣, 9♥, 2♠, 8♥ [5♦]',
    '"Alice @ a1" shows a K♦, A♠.',
    '"Bob @ b2" shows a K♥, Q♦.',
    '"Alice @ a1" collected 16.5 from pot',
    '-- ending hand #1 --',
  ];
  const csv = ['entry', ...events.slice().reverse().map(line => '"' + line.replaceAll('"', '""') + '"')].join('\r\n');
  const { hands, skipped } = parseHandHistory(csv);
  assert.equal(skipped, 0);
  const [hand] = hands;
  assert.deepEqual([hand.id, hand.heroPosition, hand.potBB, hand.netBB, hand.postflopBetsRaises, hand.wtsd],
    ['PN-roomAhand1', 'BB', 16.5, 8.5, 1, true]);
  const second = parseHandHistory(csv.replace('roomAhand1', 'roomBhand1')).hands[0];
  assert.notEqual(second.id, hand.id);
  const inconsistent = parseHandHistory(csv.replace('collected 16.5', 'collected 17.5'));
  assert.equal(inconsistent.hands.length, 0);
  assert.equal(inconsistent.skipped, 1);
});

test('small samples withhold claims and report unlock progress; statistically ready drills unlock strengths', () => {
  const tinyDrills = [
    { mode: 'postflop', spotId: 'flop-dry-cbet', grade: 'strong', evLoss: 0 },
    { mode: 'postflop', spotId: 'flop-wet-cbet', grade: 'mixed', evLoss: 0.05 },
    { mode: 'preflop', spotId: 'preflop-co-open', grade: 'strong', evLoss: 0 },
    { mode: 'preflop', spotId: 'preflop-bb-defense', grade: 'strong', evLoss: 0.02 },
  ];
  const early = analyzeProfile([], tinyDrills);
  assert.equal(early.drillSummary.total, 4);
  assert.equal(early.totals.rating, null);
  assert.equal(early.drillSummary.accuracy, null, 'Drill accuracy stays locked below 10 decisions');
  assert.equal(early.strengths.length, 0, 'Must not claim strengths from only 4 decisions');
  assert.equal(early.leaks.length, 0, 'Must not claim leaks from only 4 decisions');
  assert.equal(early.unlockProgress.ratingRemaining, PROFILE_MIN_SAMPLES.playstyleRating - 4);

  const readyDrills = Array.from({ length: PROFILE_MIN_SAMPLES.playstyleRating }, (_, i) => ({
    mode: i % 2 === 0 ? 'postflop' : 'preflop',
    spotId: i % 2 === 0 ? 'flop-dry-cbet' : 'preflop-co-open',
    grade: 'strong',
    evLoss: 0.01,
  }));
  const profile = analyzeProfile([], readyDrills);
  assert.equal(profile.drillSummary.total, PROFILE_MIN_SAMPLES.playstyleRating);
  assert.equal(profile.drillSummary.accuracy, 100);
  assert.ok(profile.totals.rating != null);
  assert.equal(analyzeProfile(Array(16).fill({ heroPosition: 'BTN' }), readyDrills.slice(-16)).totals.rating, null);
  assert.ok(profile.strengths.some((s) => s.id === 'str-drills'));
});

test('position win rate and postflop aggression require their own observed samples', () => {
  const hand = { heroPosition: 'BTN', netBB: 1, postflopBetsRaises: 4, postflopCalls: 0 };
  const tiny = analyzeProfile([hand]);
  assert.equal(tiny.totals.bbPer100, null);
  assert.equal(tiny.positions.find(({ position }) => position === 'BTN').bbPer100, null);
  const manyNoCalls = analyzeProfile(Array(30).fill(hand));
  assert.equal(manyNoCalls.stats.find(({ id }) => id === 'af').value, null);
  assert.equal(manyNoCalls.positions.find(({ position }) => position === 'BTN').bbPer100, 100);
  const actions = analyzeProfile(Array(12).fill({ ...hand, postflopCalls: 2 }));
  assert.equal(actions.stats.find(({ id }) => id === 'af').value, 2);
});

test('all-hand review includes records outside Key Pots and paginates an import', async () => {
  const { hands } = parseHandHistory(await readFile(SAMPLE_PATH, 'utf8'));
  const firstFive = hands.slice(0, 5).map((hand, i) => ({ ...hand, id: String(248100001 + i), netBB: [8, 0, 6, -2, -3][i] }));
  const review = renderProfile(analyzeProfile(firstFive), { profileTab: 'hands', reviewHands: firstFive, uploadedCount: 5 });
  assert.match(review, /All imported hands/);
  assert.match(review, /Key pots \(3 of 5\)/);
  assert.equal((review.match(/data-replay-hand="248100004"/g) ?? []).length, 1);
  const lastPage = renderProfile(analyzeProfile(hands), { profileTab: 'hands', reviewHands: hands, uploadedCount: 24, profileReviewPage: 1 });
  assert.match(lastPage, /21–24 of 24/);
});

test('recencyWeight applies moderate decay with a non-zero history floor', () => {
  const now = Date.now();
  const newest = recencyWeight(99, 100, now, now);
  const mid = recencyWeight(71, 100, now, now); // 28 events ago
  const oldest = recencyWeight(0, 100, now, now);
  assert.equal(newest, 1);
  assert.ok(mid > 0.6 && mid < 0.65, `expected ~0.625 at half-life, got ${mid}`);
  assert.ok(oldest >= 0.25 && oldest < 0.35, `older events should retain >= 0.25 floor weight, got ${oldest}`);

  const twoMonthsAgo = recencyWeight(99, 100, now - 60 * 86_400_000, now);
  assert.ok(twoMonthsAgo > 0.4 && twoMonthsAgo < 0.5, `60d decay should be moderate, got ${twoMonthsAgo}`);
});

test('old statistically significant leak downgrades to Improving and clears to Fixed with recent training evidence', async () => {
  const raw = await readFile(SAMPLE_PATH, 'utf8');
  const { hands } = parseHandHistory(raw);
  const now = Date.now();
  // Mark uploaded hands as 30 days old
  const oldHands = hands.map((h) => ({ ...h, ts: now - 30 * 86_400_000 }));

  const baseline = analyzeProfile(oldHands, [], { nowMs: now });
  // Only 4 BB defense opps in sample (< 6 minSample) -> must NOT falsely claim BB over-folding
  assert.ok(!baseline.leaks.some((l) => l.id === 'leak-bb-overfold'), '4 BB opps should not trigger a leak');
  // 7/7 = 100% flop c-bets (90% Wilson CI > 68% max) -> statistically significant leak!
  assert.ok(baseline.leaks.some((l) => l.id === 'leak-cbet-high'), 'sample should flag statistically significant over-c-betting');

  // Partial improvement: 3 recent flop c-bet decisions, 2 on target (66.7%) -> Improving & downgraded
  const partialDrills = [
    { mode: 'postflop', street: 'flop', spotType: 'continuation-bet', position: 'CO', toCall: 0, domain: 'flop-cbet', grade: 'strong', evLoss: 0.02, ts: now - 3000 },
    { mode: 'postflop', street: 'flop', spotType: 'continuation-bet', position: 'CO', toCall: 0, domain: 'flop-cbet', grade: 'off', evLoss: 0.4, ts: now - 2000 },
    { mode: 'postflop', street: 'flop', spotType: 'continuation-bet', position: 'CO', toCall: 0, domain: 'flop-cbet', grade: 'strong', evLoss: 0.0, ts: now - 1000 },
  ];
  const improving = analyzeProfile(oldHands, partialDrills, { nowMs: now });
  const cbetLeak = improving.leaks.find((l) => l.id === 'leak-cbet-high');
  assert.ok(cbetLeak, 'partial evidence should keep leak active');
  assert.equal(cbetLeak.statusBadge, 'Improving');

  // Strong recent evidence: 5/5 clean flop c-bet decisions -> leak cleared & promoted to Fixed!
  const fixedDrills = Array.from({ length: 5 }, (_, i) => ({
    mode: 'postflop', street: 'flop', spotType: 'continuation-bet', position: 'CO', toCall: 0,
    domain: 'flop-cbet', grade: 'strong', evLoss: 0.03, ts: now - (5 - i) * 1000,
  }));
  const resolved = analyzeProfile(oldHands, fixedDrills, { nowMs: now });
  assert.ok(!resolved.leaks.some((l) => l.id === 'leak-cbet-high'), 'fixed leak should leave active leaks');
  assert.ok(resolved.resolvedLeaks.some((r) => r.id === 'fixed-leak-cbet-high'), 'fixed leak should appear in resolvedLeaks');
  assert.ok(resolved.strengths.some((s) => s.id === 'resolved-leak-cbet-high' && s.badge === 'Fixed'));
});

test('Player Rating smooths the most recent 100 decisions and compares it with the all-time record', () => {
  const now = Date.now();
  const olderMisses = Array.from({ length: 110 }, (_, i) => ({
    mode: 'postflop', street: 'flop', toCall: 0, domain: 'flop-cbet', grade: 'off', evLoss: 1.1,
    ts: now - (120 - i) * 86_400_000,
  }));
  const recentHits = Array.from({ length: 40 }, (_, i) => ({
    mode: 'postflop', street: 'flop', toCall: 0, domain: 'flop-cbet', grade: 'strong', evLoss: 0.02,
    ts: now - (40 - i) * 60_000,
  }));
  const profile = analyzeProfile([], [...olderMisses, ...recentHits], { nowMs: now });
  assert.equal(profile.totals.ratingTrend, 'up');
  assert.ok(profile.totals.rating > profile.totals.allTimeRating, 'recency-weighted rating should exceed unweighted all-time rating');
  // Moderate recency check: rating shouldn't jump straight to 99 because older history still retains weight
  assert.ok(profile.totals.rating < 92, `recency bias should stay moderate, got ${profile.totals.rating}`);
  assert.ok(profile.strengths.some((s) => s.badge === 'Fixed' && s.id === 'str-fixed-flop-cbet'));

  // Verify classifyDrillDomain & handToProfileRecord work cleanly
  assert.equal(classifyDrillDomain({ street: 'preflop', heroPosition: 'BB', toCall: 1.5 }), 'bb-defense');
  const rec = handToProfileRecord({
    players: 9, stackDepth: 100, potTotal: 6.5, board: ['Qd', '7s', '2c'], showdown: false, winners: ['CO'],
    seats: [{ position: 'CO', isHero: true, stack: 104, folded: false, cards: ['As', 'Qs'] }, { position: 'BB', isHero: false, stack: 96, folded: true, cards: ['Jh', '9h'] }],
    log: [{ street: 'preflop', position: 'CO', isHero: true, type: 'raise' }, { street: 'preflop', position: 'BB', isHero: false, type: 'call' }, { type: 'deal', street: 'flop' }, { street: 'flop', position: 'CO', isHero: true, type: 'bet' }],
  }, now);
  assert.equal(rec.vpip, true);
  assert.equal(rec.pfr, true);
  assert.equal(rec.cbetAttempt, true);
  assert.equal(rec.netBB, 4);
});
