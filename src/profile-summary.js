// Summarize measured tendencies separately for real hands and trainer decisions.
// Only this aggregate evidence goes to a language model.
import { analyzeProfile, classifyDrillDomain } from './hand-history.js';
import { isSampleHand } from './profile-practice.js';

const HAND_METRICS = {
  'leak-vpip-pfr-gap': 'gap', 'str-gap': 'gap',
  'leak-vpip-high': 'vpip', 'leak-vpip-low': 'vpip', 'str-vpip': 'vpip',
  'leak-3bet-low': 'threeBet', 'leak-3bet-high': 'threeBet', 'str-3bet': 'threeBet',
  'leak-fold-3bet': 'foldTo3Bet',
  'leak-bb-overfold': 'bbFold', 'leak-bb-overcall': 'bbFold', 'str-bb': 'bbFold',
  'leak-cbet-high': 'cbetFlop', 'leak-cbet-low': 'cbetFlop', 'str-cbet': 'cbetFlop',
  'leak-fold-cbet': 'foldToCbet',
  'leak-wtsd-high': 'wtsd', 'leak-wtsd-low': 'wtsd', 'str-wtsd': 'wtsd',
  'leak-af-low': 'af', 'str-af': 'af',
};
const SAMPLE_UNITS = { gap: 'hands', vpip: 'hands', wtsd: 'seen flops', af: 'postflop actions' };

function observedSettings(records, seatsKey, depthKey) {
  const seats = records.map((item) => item[seatsKey]).filter((n) => Number.isInteger(n) && n >= 2);
  const depths = records.map((item) => item[depthKey]).filter((n) => Number.isFinite(n) && n > 0);
  const range = depths.reduce(([min, max], depth) => [Math.min(min, depth), Math.max(max, depth)], [Infinity, -Infinity]);
  return {
    tableSizes: [...new Set(seats)].sort((a, b) => a - b),
    tableSizeSamples: seats.length,
    stackRange: depths.length ? range : null,
    stackSamples: depths.length,
  };
}

function findings(profile, source, sampleFor) {
  return ['leaks', 'strengths'].flatMap((group) => {
    const items = profile[group].flatMap((item) => {
      const sample = sampleFor(item.id);
      if (!sample?.count) return [];
      return [{
        id: item.id, group, source, title: item.title, observed: item.actual, benchmark: item.target,
        sample, drill: group === 'leaks' && item.spotId ? { id: item.spotId, label: item.spotLabel } : null,
      }];
    });
    return items.filter((item, index) => !item.drill
      || items.findIndex(({ drill }) => drill?.id === item.drill.id) === index).slice(0, 2);
  });
}

export function buildProfileSummary({ imported = [], simulated = [], drills = [] } = {}) {
  const personal = imported.filter((hand) => hand.source !== 'training' && !isSampleHand(hand));
  const hands = personal.filter((hand) => !hand.tournament);
  if (!personal.length && !simulated.length && !drills.length) return null;

  const importedStats = analyzeProfile(hands);
  const trainingStats = analyzeProfile([], drills);
  const importFindings = findings(importedStats, 'imported', (id) => {
    const metric = HAND_METRICS[id];
    const stat = importedStats.stats.find(({ id: key }) => key === metric);
    if (stat) return { count: stat.sample, unit: SAMPLE_UNITS[metric] ?? 'opportunities' };
    if (id === 'leak-utg-wide') return { count: importedStats.positions.find((seat) => seat.position === 'UTG')?.hands, unit: 'UTG hands' };
    return null;
  });
  const counts = new Map();
  for (const drill of drills) {
    const domain = drill.domain ?? classifyDrillDomain({
      street: drill.street, spotType: drill.spotType ?? drill.spotId, heroPosition: drill.position, toCall: drill.toCall,
    });
    counts.set(domain, (counts.get(domain) ?? 0) + 1);
  }
  const trainingFindings = findings(trainingStats, 'training', (id) => {
    const domain = /^(?:leak-domain-|str-domain-|str-fixed-)(.+)$/.exec(id)?.[1];
    const count = domain ? counts.get(domain) : drills.length;
    return id.startsWith('str-fixed-')
      ? { count: Math.min(6, count ?? 0), unit: 'recent trainer decisions' }
      : { count, unit: 'trainer decisions' };
  });

  const sample = {
    imports: {
      count: hands.length,
      excludedTournaments: personal.length - hands.length,
      ...observedSettings(hands, 'players', 'heroStartStackBB'),
      rake: 'not recorded',
      benchmark: 'Broad six-max cash tendencies',
    },
    simulation: { count: simulated.length, ...observedSettings(simulated, 'players', 'effectiveStackBB') },
    training: {
      count: drills.length,
      ...observedSettings(drills, 'tablePlayers', 'stackDepth'),
      solver: drills.filter(({ reference }) => reference === 'solver').length,
      estimate: drills.filter(({ reference }) => reference === 'estimate').length,
      benchmark: 'In-strategy decisions against the trainer reference',
    },
  };
  const highlights = ['leaks', 'strengths'].flatMap((group) => {
    const real = importFindings.filter((item) => item.group === group);
    const practice = trainingFindings.filter((item) => item.group === group);
    return [real[0], practice[0], real[1], practice[1]].filter(Boolean).slice(0, 2);
  });
  return { sample, highlights };
}

const instruction = `Write a short, plain-language NLHE Player Profile summary in no more than three sentences. Use only the supplied aggregate evidence. Describe a leak to review and a strength when supported, and say how the sample size or missing settings limit confidence. Distinguish observed play in imported hands from trainer performance. The cash benchmarks are broad tendencies. Avoid new numbers, claims of statistical significance, solver claims beyond the provided reference, links, or new drills. If there are no findings, say the sample has yet to establish one. Return JSON with one string field named summary.`;
const constraint = {
  type: 'object', properties: { summary: { type: 'string' } }, required: ['summary'], additionalProperties: false,
};
const language = { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] };

// 'available', 'downloading', 'downloadable' or 'unavailable'. 'downloadable' means Chrome would
// have to download its multi-gigabyte on-device model first, which needs the player's consent.
export async function onDeviceAiAvailability(model = globalThis.LanguageModel) {
  try { return (await model?.availability(language)) || 'unavailable'; } catch { return 'unavailable'; }
}

export async function generateProfileSummary(evidence, {
  endpoint, fetcher = globalThis.fetch, model = globalThis.LanguageModel, signal, onDownload, allowDownload = false,
} = {}) {
  let result;
  if (endpoint) {
    const response = await fetcher(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
      body: JSON.stringify({ task: 'profile-summary', instruction, evidence }),
    });
    if (!response.ok) throw new Error(`Coaching endpoint returned HTTP ${response.status}.`);
    result = await response.json();
  } else {
    const availability = await model?.availability(language);
    if (!availability || availability === 'unavailable') {
      throw new Error('On-device AI is unavailable here.');
    }
    if (availability === 'downloadable' && !allowDownload) {
      throw Object.assign(new Error('The on-device AI model needs to be downloaded first.'), { code: 'needs-download' });
    }
    const session = await model.create({
      ...language, signal,
      monitor(monitor) { monitor.addEventListener('downloadprogress', (event) => onDownload?.(event.loaded)); },
    });
    try {
      result = JSON.parse(await session.prompt(`${instruction}\n\n${JSON.stringify(evidence)}`, {
        responseConstraint: constraint, signal,
      }));
    } finally {
      session.destroy();
    }
  }
  const summary = typeof result?.summary === 'string' ? result.summary.trim() : '';
  if (!summary || summary.length > 650) {
    throw new Error('The AI did not return a usable summary.');
  }
  return summary;
}
