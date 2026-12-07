/**
 * @module coach-profile
 * The Coach's picture of the player: what they have played, where they leak, what they do well,
 * and what the Coach has already taught them and whether it stuck.
 *
 * Pure code over the records the app already keeps on the device (imported hands, trainer hands,
 * graded trainer decisions, the mistake bank and the Coach's own lesson log). Nothing here leaves
 * the device and no number is invented: every figure is a count or a rate over those records, with
 * its sample size beside it.
 */
import { analyzeProfile } from './hand-history.js';
import { isSampleHand } from './profile-practice.js';
import {
  GRAPH_NODES, buildPersonalGraph, classifyDrillToGraphNode, classifyHandToGraphEvents, getGraphNode,
} from './knowledge-graph.js';

const DAY = 24 * 60 * 60 * 1000;
// Trainer decisions per curriculum spot before an accuracy rate counts as evidence.
export const COACH_MIN_DRILLS = 4;
// Below this share of in-strategy decisions a spot is worth a lesson.
const WEAK_ACCURACY = 65;
const STRONG_ACCURACY = 85;

/** Hand-history leaks (`analyzeProfile`) and the curriculum spot that teaches each one. */
export const STAT_LEAK_NODES = Object.freeze({
  'leak-vpip-pfr-gap': 'pf-rfi',
  'leak-vpip-high': 'pf-rfi',
  'leak-vpip-low': 'pf-rfi',
  'leak-utg-wide': 'pf-rfi',
  'leak-3bet-low': 'pf-3bet-ip',
  'leak-3bet-high': 'pf-3bet-ip',
  'leak-fold-3bet': 'pf-4bet-oop',
  'leak-bb-overfold': 'pf-bb-defend',
  'leak-bb-overcall': 'pf-bb-defend',
  'leak-cbet-high': 'fl-srp-hu-dry',
  'leak-cbet-low': 'fl-srp-hu-dry',
  'leak-fold-cbet': 'fl-srp-hu-xr',
  'leak-af-low': 'tn-double-barrel',
  'leak-wtsd-high': 'rv-bluff-catch',
  'leak-wtsd-low': 'rv-thin-value',
});
const SEVERITY_SCORE = { high: 3, medium: 2, watch: 1 };

const inStrategy = (drill) => drill.grade === 'strong' || Number(drill.actionFreq) >= 25;
const pct = (part, whole) => (whole ? Math.round((part / whole) * 100) : null);

/** The curriculum spot a graded trainer decision belongs to. */
export function drillNode(drill = {}) {
  return drill.graphNodeId && getGraphNode(drill.graphNodeId) ? drill.graphNodeId : classifyDrillToGraphNode(drill);
}

/** The curriculum spot a saved mistake (a full engine spot) belongs to. */
export function mistakeNode(entry = {}) {
  const spot = entry.spot ?? {};
  if (spot.graphNodeId && getGraphNode(spot.graphNodeId)) return spot.graphNodeId;
  return classifyDrillToGraphNode({
    street: spot.street, spotType: spot.spotType, position: spot.heroPosition, opponentPosition: spot.opponentPosition,
    toCall: spot.toCall, pot: spot.pot, texture: spot.texture, playersInPot: spot.playersInPot ?? 2,
  });
}

function rate(drills) {
  const ok = drills.filter(inStrategy).length;
  return { n: drills.length, accuracy: pct(ok, drills.length) };
}

/** Accuracy over the latest decisions and the ones before them, so progress can be seen. */
function trend(drills) {
  const sorted = [...drills].sort((a, b) => (a.ts ?? 0) - (b.ts ?? 0));
  const half = Math.min(10, Math.floor(sorted.length / 2));
  if (half < 3) return null;
  return { earlier: rate(sorted.slice(0, sorted.length - half)), recent: rate(sorted.slice(-half)) };
}

/**
 * The Coach's player profile.
 * @param {object} sources
 * @param {object[]} sources.imported   Imported hand-history records (sample hands are ignored).
 * @param {object[]} sources.simulated  Hands played in the trainer (`handToProfileRecord`).
 * @param {object[]} sources.drills     Graded trainer decisions (`grade()` in app.js).
 * @param {object[]} sources.mistakes   The mistake bank: saved misses with their full spot.
 * @param {object[]} sources.log        The Coach's lesson log: `{ nodeId, ts, takeaway }`.
 */
export function buildCoachProfile({ imported = [], simulated = [], drills = [], mistakes = [], log = [], now = Date.now() } = {}) {
  const personal = imported.filter((hand) => hand && hand.source !== 'training' && !isSampleHand(hand));
  const cash = personal.filter((hand) => !hand.tournament);
  const played = simulated.filter(Boolean);
  const hands = [...personal, ...played];
  const graph = buildPersonalGraph(drills, hands);
  // Cash hands make the cleanest stats; a tournament-only history still beats no stats at all.
  const statsHands = cash.length ? cash : personal.length ? personal : played.filter((hand) => hand.fullHand);
  const stats = statsHands.length ? analyzeProfile(statsHands) : null;

  const drillsByNode = new Map(GRAPH_NODES.map((node) => [node.id, []]));
  for (const drill of drills) drillsByNode.get(drillNode(drill))?.push(drill);
  const mistakesByNode = new Map(GRAPH_NODES.map((node) => [node.id, []]));
  for (const entry of mistakes) if (entry?.spot) mistakesByNode.get(mistakeNode(entry))?.push(entry);
  const handsByNode = new Map(GRAPH_NODES.map((node) => [node.id, []]));
  for (const hand of hands) {
    for (const event of classifyHandToGraphEvents(hand)) handsByNode.get(event.nodeId)?.push({ hand, bucket: event.bucket });
  }

  const nodes = GRAPH_NODES.map((node) => {
    const stat = graph.nodeStats[node.id];
    const own = drillsByNode.get(node.id);
    const bank = mistakesByNode.get(node.id);
    const lastTaught = log.filter((entry) => entry.nodeId === node.id).reduce((t, entry) => Math.max(t, entry.ts ?? 0), 0) || null;
    return {
      id: node.id,
      title: node.title,
      street: node.street,
      status: stat.status,
      seen: stat.seen,
      hands: handsByNode.get(node.id).length,
      drills: rate(own),
      avgEvLoss: stat.avgEvLoss,
      deltaSummary: stat.status === 'leak' || stat.status === 'mastered' ? stat.deltaSummary : null,
      mistakes: { n: bank.length, loss: Math.round(bank.reduce((t, m) => t + (m.loss || 0), 0) * 10) / 10 },
      trend: trend(own),
      lastTaught,
    };
  });
  const byId = new Map(nodes.map((node) => [node.id, node]));

  // Leaks: every piece of evidence that points at a curriculum spot, with its sample.
  const leakMap = new Map();
  const addLeak = (nodeId, score, reason) => {
    if (!byId.has(nodeId)) return;
    const leak = leakMap.get(nodeId) ?? { nodeId, title: byId.get(nodeId).title, score: 0, reasons: [] };
    leak.score += score;
    leak.reasons.push(reason);
    leakMap.set(nodeId, leak);
  };
  for (const node of nodes) {
    if (node.status === 'leak') {
      addLeak(node.id, 3, { source: 'hands', text: node.deltaSummary, sample: node.seen, unit: 'spots' });
    }
    if (node.drills.n >= COACH_MIN_DRILLS && node.drills.accuracy < WEAK_ACCURACY) {
      addLeak(node.id, (WEAK_ACCURACY - node.drills.accuracy) / 15 + Math.min(2, node.avgEvLoss), {
        source: 'trainer',
        text: `${node.drills.accuracy}% of your ${node.drills.n} trainer decisions here were in the strategy`,
        sample: node.drills.n, unit: 'trainer decisions',
      });
    }
    if (node.mistakes.n) {
      addLeak(node.id, Math.min(2, node.mistakes.n * 0.5), {
        source: 'mistakes',
        text: `${node.mistakes.n} saved ${node.mistakes.n === 1 ? 'mistake' : 'mistakes'} here, ${node.mistakes.loss} BB lost`,
        sample: node.mistakes.n, unit: 'mistakes',
      });
    }
  }
  for (const leak of stats?.leaks ?? []) {
    const nodeId = STAT_LEAK_NODES[leak.id];
    if (!nodeId) continue;
    addLeak(nodeId, SEVERITY_SCORE[leak.severity] ?? 1, {
      source: personal.length ? 'imported' : 'trainer hands',
      text: `${leak.title}: ${leak.actual} over ${statsHands.length} hands (typical ${leak.target})`,
      sample: statsHands.length, unit: 'hands',
    });
  }
  const leaks = [...leakMap.values()]
    .map((leak) => ({ ...leak, score: Math.round(leak.score * 100) / 100 }))
    .sort((a, b) => b.score - a.score);

  const strengths = [
    ...nodes.filter((node) => !leakMap.has(node.id) && (node.status === 'mastered'
      || (node.drills.n >= 6 && node.drills.accuracy >= STRONG_ACCURACY)))
      .map((node) => ({
        nodeId: node.id, title: node.title,
        text: node.drills.n >= 6 ? `${node.drills.accuracy}% in the strategy over ${node.drills.n} decisions` : node.deltaSummary,
      })),
    ...(stats?.strengths ?? []).filter((s) => !s.id.startsWith('resolved-')).slice(0, 2)
      .map((s) => ({ nodeId: null, title: s.title, text: s.actual ? `${s.actual} (typical ${s.target})` : '' })),
  ].slice(0, 4);

  // What the Coach taught, and what the player did in that spot before and after.
  const taught = [...log].sort((a, b) => (b.ts ?? 0) - (a.ts ?? 0)).slice(0, 12).map((entry) => {
    const own = drillsByNode.get(entry.nodeId) ?? [];
    return {
      ...entry,
      title: byId.get(entry.nodeId)?.title ?? entry.nodeId,
      before: rate(own.filter((d) => (d.ts ?? 0) < entry.ts)),
      after: rate(own.filter((d) => (d.ts ?? 0) >= entry.ts)),
    };
  });

  const times = [...drills.map((d) => d.ts), ...hands.map((h) => h.ts)].filter(Number.isFinite);
  return {
    sample: {
      imported: personal.length,
      importedCash: cash.length,
      simulated: played.length,
      drills: drills.length,
      mistakes: mistakes.length,
      lastWeek: drills.filter((d) => (d.ts ?? 0) >= now - 7 * DAY).length,
      first: times.length ? Math.min(...times) : null,
      last: times.length ? Math.max(...times) : null,
    },
    empty: !hands.length && !drills.length && !mistakes.length,
    accuracy: rate(drills),
    nodes,
    leaks,
    strengths,
    taught,
    // Raw records the lesson engine reads to find a teaching hand. Never rendered as a whole.
    examples: { handsByNode, mistakesByNode },
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Study rhythm from the lesson log: the run of consecutive days with a finished lesson (ending
 * today or yesterday), lessons in the last seven days, and lessons overall.
 */
export function coachStreak(log = [], now = Date.now()) {
  const day = (ts) => Math.floor((ts - new Date(ts).getTimezoneOffset() * 60000) / DAY_MS);
  const days = new Set(log.filter((e) => Number.isFinite(e?.ts)).map((e) => day(e.ts)));
  let cursor = day(now);
  if (!days.has(cursor)) cursor -= 1;
  let run = 0;
  while (days.has(cursor)) { run += 1; cursor -= 1; }
  return { days: run, week: log.filter((e) => now - e.ts < 7 * DAY_MS).length, total: log.length, today: days.has(day(now)) };
}
