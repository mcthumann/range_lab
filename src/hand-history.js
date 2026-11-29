// Hand History Parser & 6-Max Leak Analysis Engine (dependency-free ES module).
// Parses real hand history exports locally in the browser and maps player tendencies
// against 6-max NLHE cash benchmarks, recommending targeted RangeLab drills.

const SUIT_SET = new Set(['s', 'h', 'd', 'c']);
const RANK_SET = new Set([...'AKQJT98765432']);

export const HAND_HISTORY_IMPORT_VERSION = 2;

export function decodeHandHistory(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

export const SITE_GUIDES = Object.freeze([
  {
    id: 'pokerstars',
    name: 'PokerStars',
    format: '.txt',
    mode: 'Auto-saved locally',
    windowsPath: '%localappdata%\\PokerStars\\HandHistory\\<YourScreenName>\\',
    macPath: '~/Library/Containers/com.pokerstars.net/Data/Library/Application Support/PokerStars/HandHistory/<YourScreenName>/',
    steps: [
      'Open PokerStars → Settings → Playing History → Hand History.',
      'Check "Save My Hand History" (English language) and note the folder shown.',
      'Copy the folder path above (on Windows press Win + R; on macOS press Cmd + Shift + G in Finder).',
      'Select one or more .txt files and drop them into the uploader.',
    ],
    tip: 'Both Windows AppData and macOS Library are hidden by default — copy the path above to jump straight there.',
  },
  {
    id: 'ggpoker',
    name: 'GGPoker / Natural8',
    format: '.txt (from PokerCraft)',
    mode: 'Download via PokerCraft or local save',
    windowsPath: 'C:\\GGPokerData\\HandHistory\\<YourScreenName>\\',
    macPath: '~/Library/Containers/com.ggpoker.client/Data/Documents/HandHistory/<YourScreenName>/',
    steps: [
      'Open GGPoker desktop client and click PokerCraft (bottom bar or Settings menu).',
      'In PokerCraft (my.pokercraft.com), pick Hold’em or Rush & Cash and choose your date range.',
      'Select your sessions and click Download to export .txt hand history files (unzip first if bundled as .zip).',
      'Alternatively, enable Settings → Hand History → Save Hand History to save directly to C:\\GGPokerData\\HandHistory.',
    ],
    tip: 'PokerCraft keeps the last 90 days of sessions; Rush & Cash and regular 6-max .txt exports both work here.',
  },
  {
    id: 'acr',
    name: 'ACR Poker (WPN)',
    format: '.txt',
    mode: 'Auto-saved locally',
    windowsPath: 'C:\\AmericasCardroom\\handHistory\\<YourScreenName>\\',
    macPath: '~/AmericasCardroom/handHistory/<YourScreenName>/',
    steps: [
      'In ACR Poker, click the Settings gear (top right) or Game Info → View Hand History.',
      'Open Hand History options and check "Save Hand History".',
      'Browse to C:\\AmericasCardroom\\handHistory\\<YourScreenName>\\ and upload the .txt files.',
    ],
    tip: 'Works for Americas Cardroom, Black Chip Poker, and other WPN skins.',
  },
  {
    id: 'ignition',
    name: 'Ignition / Bovada',
    format: '.txt',
    mode: 'Manual download (24h–7d window)',
    windowsPath: 'C:\\Ignition\\Hand History\\<UserID>\\',
    macPath: '/Applications/IgnitionCasino.app/Contents/MacOS/Hand History/<UserID>/',
    steps: [
      'Log into the Ignition or Bovada desktop client and open My Account → Hand History → Game Transactions.',
      'Filter for Ring Games or Zone Poker (hands become downloadable 24 hours after play and remain for 7 days).',
      'Click Download All to save the .txt files locally, then upload them above.',
    ],
    tip: 'Ignition/Bovada exports mark your seat with [ME]; RangeLab detects [ME] automatically.',
  },
  {
    id: '888poker',
    name: '888poker',
    format: '.txt',
    mode: 'Auto-saved locally',
    windowsPath: 'C:\\Users\\<Username>\\Documents\\888poker\\HandHistory\\<YourScreenName>\\',
    macPath: '~/Library/Application Support/888poker/888poker/HandHistory/<YourScreenName>/',
    steps: [
      'Open 888poker lobby → Settings (gear icon) → Game Settings.',
      'Enable "Keep my hand history in" and check the displayed folder.',
      'Upload the .txt files from Documents\\888poker\\HandHistory\\<YourScreenName>\\.',
    ],
    tip: 'Make sure hand histories are saved in English so action lines parse cleanly.',
  },
  {
    id: 'partypoker',
    name: 'PartyPoker',
    format: '.txt',
    mode: 'MyGame export or local skin folder',
    windowsPath: 'C:\\Programs\\PartyGaming\\PartyPoker\\HandHistory\\',
    macPath: '~/Library/Application Support/PartyPoker/HandHistory/',
    steps: [
      'On global .com clients, open MyGame → Export Hands (or request your session export inside the client).',
      'On regional skins with local logs enabled, go to Options → Advanced → Store hand history logs.',
      'Unzip any downloaded archive and upload the .txt hand history files above.',
    ],
    tip: 'Anonymized PartyPoker exports still include your hole cards and actions for leak analysis.',
  },
  {
    id: 'pokernow',
    name: 'PokerNow',
    format: '.csv',
    mode: 'Browser log download',
    windowsPath: 'Downloads\\poker_now_log_<gameId>.csv',
    macPath: '~/Downloads/poker_now_log_<gameId>.csv',
    steps: [
      'Inside your PokerNow table, click the Log / Ledger button at the bottom left.',
      'Select "Download Full Log" to save the poker_now_log_*.csv file to your Downloads folder.',
      'Drop the .csv file directly into the uploader above.',
    ],
    tip: 'If the log cannot identify your seat, enter your PokerNow display name and select the file again.',
  },
]);

export const PROFILE_MIN_SAMPLES = Object.freeze({
  playstyleRating: 15, // Combined hands + graded decisions needed before displaying Player Rating
  drillOverall: 10,    // Graded decisions before declaring overall training-room strength/leak
  drillDomain: 6,      // Graded decisions in one domain before declaring domain-level leak/strength
  positionSeat: 8,     // Hands in a specific seat (UTG/BTN) before positional verdict
});

export const STAT_BENCHMARKS = Object.freeze({
  vpip: {
    id: 'vpip', label: 'VPIP', fullName: 'Voluntarily Put Money In Pot',
    min: 21, max: 27, scaleMax: 50, unit: '%', minSample: 15,
    description: 'Percentage of hands where you voluntarily invest chips preflop (calls, raises, 3-bets).',
  },
  pfr: {
    id: 'pfr', label: 'PFR', fullName: 'Preflop Raise',
    min: 17, max: 23, scaleMax: 45, unit: '%', minSample: 15,
    description: 'Percentage of hands where you enter the pot with a preflop raise.',
  },
  gap: {
    id: 'gap', label: 'VPIP − PFR', fullName: 'Cold-Call / Limp Gap',
    min: 0, max: 5, scaleMax: 22, unit: ' pp', minSample: 15,
    description: 'Spread between VPIP and PFR. A wide gap signals too much open-limping or passive cold-calling.',
  },
  threeBet: {
    id: 'threeBet', label: '3-Bet', fullName: 'Preflop 3-Bet %',
    min: 7, max: 11, scaleMax: 25, unit: '%', minSample: 10,
    description: 'How often you reraise when facing a single open raise preflop.',
  },
  foldTo3Bet: {
    id: 'foldTo3Bet', label: 'Fold to 3-Bet', fullName: 'Fold to Preflop 3-Bet',
    min: 48, max: 60, scaleMax: 100, unit: '%', minSample: 6,
    description: 'How often you fold after opening and facing a 3-bet.',
  },
  bbFold: {
    id: 'bbFold', label: 'BB Fold vs Open', fullName: 'Big Blind Fold vs. Single Open',
    min: 38, max: 54, scaleMax: 100, unit: '%', minSample: 6,
    description: 'How often you fold the Big Blind to a single raise. Too high lets late positions print profit.',
  },
  cbetFlop: {
    id: 'cbetFlop', label: 'Flop C-Bet', fullName: 'Flop Continuation Bet',
    min: 50, max: 68, scaleMax: 100, unit: '%', minSample: 7,
    description: 'How often you bet the flop as the preflop aggressor when checked to.',
  },
  foldToCbet: {
    id: 'foldToCbet', label: 'Fold to C-Bet', fullName: 'Fold to Flop C-Bet',
    min: 36, max: 50, scaleMax: 100, unit: '%', minSample: 8,
    description: 'How often you fold the flop when facing a continuation bet.',
  },
  wtsd: {
    id: 'wtsd', label: 'WTSD', fullName: 'Went to Showdown %',
    min: 25, max: 31, scaleMax: 55, unit: '%', minSample: 10,
    description: 'Percentage of seen flops that you take all the way to showdown.',
  },
  af: {
    id: 'af', label: 'Postflop AF', fullName: 'Postflop Aggression Factor',
    min: 2.0, max: 3.6, scaleMax: 7, unit: '×', minSample: 12,
    description: 'Ratio of postflop bets + raises to calls. Below 1.8 is passive; above 4.5 risks spewing.',
  },
});

const SEAT_NAMES_BY_COUNT = {
  2: ['BTN', 'BB'],
  3: ['BTN', 'SB', 'BB'],
  4: ['BTN', 'SB', 'BB', 'CO'],
  5: ['BTN', 'SB', 'BB', 'HJ', 'CO'],
  6: ['BTN', 'SB', 'BB', 'UTG', 'HJ', 'CO'],
  7: ['BTN', 'SB', 'BB', 'UTG', 'UTG', 'HJ', 'CO'],
  8: ['BTN', 'SB', 'BB', 'UTG', 'UTG', 'HJ', 'CO', 'CO'],
  9: ['BTN', 'SB', 'BB', 'UTG', 'UTG', 'HJ', 'HJ', 'CO', 'CO'],
};

const SIX_MAX_ORDER = ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'];

function normalizeCard(raw) {
  if (!raw) return null;
  let text = String(raw).trim().replace(/^\[|\]$/g, '');
  text = text.replace(/♠/g, 's').replace(/♥/g, 'h').replace(/♦/g, 'd').replace(/♣/g, 'c');
  if (text.startsWith('10')) text = `T${text.slice(2)}`;
  if (text.length !== 2) return null;
  const rank = text[0].toUpperCase();
  const suit = text[1].toLowerCase();
  if (!RANK_SET.has(rank) || !SUIT_SET.has(suit)) return null;
  return rank + suit;
}

function parseCardGroup(raw) {
  if (!raw) return [];
  return raw
    .replace(/[\[\],.]/g, ' ')
    .split(/\s+/)
    .map(normalizeCard)
    .filter(Boolean);
}

function parseMoney(raw) {
  if (raw == null) return 0;
  const cleaned = String(raw).replace(/[^0-9.,-]/g, '').replace(/,/g, '');
  const val = Number.parseFloat(cleaned);
  return Number.isFinite(val) ? val : 0;
}

function round(value, digits = 1) {
  if (!Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function detectSite(lines) {
  const first = lines[0] ?? '';
  if (/^PokerStars\s+(?:Zoom\s+)?Hand\s+#/i.test(first)) return 'PokerStars';
  if (/^Poker\s+Hand\s+#/i.test(first)) return 'GGPoker';
  if (/^(?:Ignition|Bovada|Bodog)\s+Hand\s+#/i.test(first)) return 'Ignition / Bovada';
  if (lines.slice(0, 2).some(line => /^\*{5}\s+(?:888poker\S*|Cassava|PacificPoker)\s+Hand\s+History/i.test(line))) return '888poker';
  if (lines.slice(0, 2).some(line => /^\*{5}\s+Hand\s+History\s+for\s+Game/i.test(line))) return 'PartyPoker';
  if (/^(?:(?:Game\s+)?Hand\s+#\d+\s*-|Game\s+ID:)/i.test(first)) return 'ACR / WPN';
  if (/^#Game\s+No\s*:/i.test(first)) return '888poker';
  return 'Standard';
}

function assignPositions(seats, buttonSeat, { sb, bb } = {}) {
  const sorted = [...seats].sort((a, b) => a.seatNum - b.seatNum);
  const count = sorted.length;
  const occupiedButton = sorted.findIndex(seat => seat.seatNum === buttonSeat);
  const bbIndex = sorted.findIndex(seat => seat.name === bb);
  const sbIndex = sorted.findIndex(seat => seat.name === sb);
  if (bbIndex < 0) {
    if (occupiedButton < 0) return new Map();
    const labels = SEAT_NAMES_BY_COUNT[Math.min(9, count)];
    return new Map(sorted.map((seat, index) => [seat.name, labels[(index - occupiedButton + count) % count] ?? 'UTG']));
  }

  // Anchor to posted blinds when a button or blind position is vacant.
  const positions = new Map([[bb, 'BB']]);
  if (occupiedButton >= 0 && occupiedButton !== bbIndex) positions.set(sorted[occupiedButton].name, 'BTN');
  if (count === 2) {
    positions.set(sorted[1 - bbIndex].name, 'BTN');
    return positions;
  }
  if (sbIndex >= 0 && sbIndex !== occupiedButton) positions.set(sb, 'SB');
  const others = count - positions.size;
  const unmarked = SEAT_NAMES_BY_COUNT[Math.min(9, others + 3)].slice(3);
  let next = 0;
  for (let offset = 1; offset < count; offset += 1) {
    const seat = sorted[(bbIndex + offset) % count];
    if (!positions.has(seat.name)) positions.set(seat.name, unmarked[next++] ?? 'UTG');
  }
  return positions;
}

function splitStandardHands(text) {
  const hands = [];
  let current = [];
  for (const raw of text.split(/\r\n?|\n/)) {
    const line = raw.trim();
    if (!line || /^(?:Game\s+#\d+\s+starts\.|Game\s+(?:started|ended)\s+at:)/i.test(line)) continue;
    const starred = /^\*{5}\s+(?:\S+\s+)?Hand\s+History\s+for\s+Game/i.test(line);
    const starts = /^(?:PokerStars(?:\s+Zoom)?\s+Hand\s+#|Poker\s+Hand\s+#|(?:Ignition|Bovada|Bodog)\s+Hand\s+#|(?:Game\s+)?Hand\s+#\d+\s*-|#Game\s+No\s*:|Game\s+ID:)/i.test(line);
    if (starts || (starred && !(current.length === 1 && /^#Game\s+No\s*:/i.test(current[0])))) {
      if (current.length) hands.push(current);
      current = [];
    }
    if (current.length || starts || starred) current.push(line);
  }
  if (current.length) hands.push(current);
  return hands;
}

function normalizePlayer(name) {
  return name.trim().replace(/\s+\[ME\]/i, ' [ME]');
}

function readPlayerAction(line, actorNames, site) {
  if (site === 'ACR / WPN' && /^Player\s+/i.test(line)) {
    const oldAction = line.match(/^Player (.+?) (folds|checks|calls|bets|raises|allin|has (?:small|big) blind|posts ante)\b(?:\s*\(([\d,.]+)\))?\.?$/i);
    if (oldAction && actorNames.includes(oldAction[1])) {
      const [, name, verb, amount] = oldAction;
      const action = verb.replace(/^has /i, '').replace(/^posts ante$/i, 'posts the ante');
      return [name, amount ? action + ' ' + amount : action];
    }
  }
  const spaceSeparated = site === 'ACR / WPN' || site === 'PartyPoker' || site === '888poker';
  for (const name of actorNames) {
    if (!line.startsWith(name)) continue;
    const tail = line.slice(name.length);
    if (/^\s*:/.test(tail)) return [name, tail.replace(/^\s*:\s*/, '')];
    if (spaceSeparated && /^\s+/.test(tail)) {
      return [name, tail.trim()
        .replace(/^(posts)\s+(?:the\s+)?(small|big)\s+blind\s+\[?\s*/i, '$1 $2 blind ')
        .replace(/^(calls?|bets?|raises?|posts (?:the )?ante)\s+\[\s*/i, '$1 ')
        .replace(/^posts ante\b/i, 'posts the ante')];
    }
  }
  return [];
}

function parseStandardHand(input, heroOverride, metadata = {}) {
  const lines = input.map(normalizePlayer);
  if (lines.length < 4) return null;

  const site = metadata.site || detectSite(lines);
  const header = lines.find(line => /^\*{5}\s+(?:\S+\s+)?Hand\s+History/i.test(line)) || lines[0];
  const gameType = /^\*{5}/.test(header) ? lines[lines.indexOf(header) + 1] || '' : header;
  if (/\b(?:Omaha|Short\s*Deck|Stud|Badugi|Razz|Draw Poker|Pot Limit Hold['’]?em|Fixed Limit Hold['’]?em)\b|6\+\s*Hold['’]?em/i.test(gameType)) return null;
  const idMatch = header.match(/#([A-Za-z0-9_-]+)/) || header.match(/Game\s+(?:No\s*:\s*|ID:\s*)?(\d+)/i);
  const handId = idMatch ? idMatch[1] : 'hand-' + Math.abs(hashText(lines.join('\n')));

  let bb = metadata.bb || 0;
  const stakesMatch = gameType.match(/(?:^|[\s(])[$€£¥]?(\d[\d,.]*)\s*\/\s*[$€£¥]?(\d[\d,.]*)(?=\s|\)|$)/);
  if (stakesMatch) {
    bb = parseMoney(stakesMatch[2]);
  }

  const buttonLine = lines.slice(0, 10).find(line => /(?:Seat\s+#?\d+\s+is\s+the\s+button|(?:Set dealer|Seat dealer)\s+\[\d+\])/i.test(line));
  const buttonSeat = Number(buttonLine?.match(/Seat\s+#?(\d+)\s+is\s+the\s+button|(?:Set dealer|Seat dealer)\s+\[(\d+)\]/i)?.slice(1).find(Boolean)) || null;

  const seats = [];
  for (const line of lines) {
    if (/^\*{2,}\s*(?:HOLE|FLOP|SUMMARY|Dealing down)|^------\s*Summary/i.test(line)) break;
    if (/\bis sitting out\b/i.test(line)) continue;
    const seatMatch = line.match(/^Seat\s+(\d+):\s+(.+?)\s+\(\s*[$€£¥]?([\d,.]+)(?:\s+(?:[A-Z]{3}|in\s+chips))?\s*\)/i);
    if (seatMatch) {
      seats.push({ seatNum: Number(seatMatch[1]), name: seatMatch[2].trim(), stack: parseMoney(seatMatch[3]) });
    }
  }
  if (seats.length < 2) return null;

  const requestedHero = normalizePlayer(heroOverride || '').toLowerCase();
  let heroName = metadata.heroName || '';
  let heroCards = metadata.heroCards ?? [];
  const received = new Map();
  for (const line of lines) {
    if (heroName) break;
    const dealt = line.match(/^Dealt\s+to\s+(.+?)\s+\[([^\]]+)\]/i);
    const ignition = line.match(/^(.+?\[ME\])\s*:\s*Card\s+dealt\s+to\s+a\s+spot\s+\[([^\]]+)\]/i);
    const cards = dealt || ignition;
    if (cards && (!requestedHero || cards[1].toLowerCase() === requestedHero || (ignition && ['hero', '[me]'].includes(requestedHero)))) {
      heroName = cards[1];
      heroCards = parseCardGroup(cards[2]);
      break;
    }
    const legacyCard = site === 'ACR / WPN' && line.match(/^Player (.+?) received card:\s*\[([^\]]+)\]/i);
    if (legacyCard) {
      const [, name, rawCards] = legacyCard;
      received.set(name, [...(received.get(name) || []), ...parseCardGroup(rawCards)]);
    }
  }
  if (!heroName && received.size) {
    const match = [...received].find(([name, cards]) => cards.length === 2 && (!requestedHero || name.toLowerCase() === requestedHero));
    if (match) [heroName, heroCards] = match;
  }
  const heroSeat = seats.find(seat => seat.name === heroName);
  if (!heroSeat || (heroCards.length !== 2 && !metadata.heroName)) return null;

  const actorNames = seats.map(seat => seat.name).sort((a, b) => b.length - a.length);
  const actions = lines.map(line => readPlayerAction(line, actorNames, site));
  const smallBlind = actions.find(([, action]) => /^(?:posts (?:the )?)?small blind\b/i.test(action))?.[0];
  const bigBlind = actions.find(([, action]) => /^(?:posts (?:the )?)?big blind\b/i.test(action))?.[0];
  const seatPosMap = assignPositions(seats, buttonSeat, { sb: smallBlind, bb: bigBlind });
  if (site === 'Ignition / Bovada') {
    const labels = { dealer: 'BTN', 'small blind': 'SB', 'big blind': 'BB', utg: 'UTG', 'utg+1': 'HJ', 'utg+2': 'CO' };
    for (const { name } of seats) {
      const label = labels[name.toLowerCase().replace(/ \[me\]$/, '')];
      if (label) seatPosMap.set(name, label);
    }
  }
  const heroPosition = seatPosMap.get(heroName) || null;

  let street = 'preflop';
  const board = [];
  const streetInvested = new Map();
  const totalInvested = new Map();
  const collected = new Map();
  const inferredReturns = new Map();
  const partyWins = new Set();
  const shown = new Set();

  let preflopRaises = 0;
  let preflopLimpers = 0;
  let preflopCalls = 0;
  let preflopAggressor = null;
  let heroPreflopRaised = false;
  let heroFaced3Bet = false;
  let heroFolded = false;
  let heroVpip = false;
  let heroPfr = false;
  let heroLimp = false;
  let rfiOpp = false;
  let rfiAttempt = false;
  let threeBetOpp = false;
  let threeBetAttempt = false;
  let foldTo3BetOpp = false;
  let foldTo3Bet = false;
  let bbDefendOpp = false;
  let bbFolded = false;

  let sawFlop = false;
  let flopBetSeen = false;
  let flopCbetByVillain = false;
  let heroCbetFlop = false;
  let cbetOpp = false;
  let cbetAttempt = false;
  let foldToCbetOpp = false;
  let foldToCbet = false;

  let sawTurn = false;
  let turnBetSeen = false;
  let turnBarrelOpp = false;
  let turnBarrelAttempt = false;

  let reachedShowdown = false;
  let postflopBetsRaises = 0;
  let postflopCalls = 0;
  let lastVillainName = null;
  let streetReached = 'preflop';
  const folded = new Set();
  const practiceSpots = new Set();
  const headsUp = () => seats.length - folded.size === 2;
  const cashHand = !/\b(?:Tournament|Sit\s*&\s*Go)\b/i.test(gameType);
  let riverWager = false;
  let declaredPot = null;

  const returnContribution = (player, delta) => {
    totalInvested.set(player, Math.max(0, (totalInvested.get(player) || 0) - delta));
    streetInvested.set(player, Math.max(0, (streetInvested.get(player) || 0) - delta));
  };
  const resetStreetContributions = () => {
    // These native formats can omit the explicit return of the last unmatched bet.
    if ((site === '888poker' || site === 'PartyPoker') && streetInvested.size) {
      const [[player, largest], [, second = 0] = []] = [...streetInvested].sort((a, b) => b[1] - a[1]);
      const uncalled = largest - second;
      if (uncalled > 1e-6) {
        returnContribution(player, uncalled);
        inferredReturns.set(player, (inferredReturns.get(player) || 0) + uncalled);
      }
    }
    streetInvested.clear();
  };
  const addContribution = (player, delta) => {
    if (!Number.isFinite(delta) || delta <= 0) return;
    streetInvested.set(player, (streetInvested.get(player) || 0) + delta);
    totalInvested.set(player, (totalInvested.get(player) || 0) + delta);
  };
  const setStreetTotal = (player, targetTotal) => {
    const prev = streetInvested.get(player) || 0;
    const delta = Math.max(0, targetTotal - prev);
    addContribution(player, delta);
  };

  for (const [index, line] of lines.entries()) {
    const deal = line.match(/^(?:\*{2,}\s*(?:Dealing\s+)?(flop|turn|river)\s*\*{2,}|---\s*(flop|turn|river)\b)/i)
      || (site === 'Ignition / Bovada' && line.match(/^(flop|turn|river)\s*:/i));
    if (deal) {
      const nextStreet = (deal[1] || deal[2]).toLowerCase();
      // Some exports list an alternate runout after the first board.
      if (['preflop', 'flop', 'turn', 'river'].indexOf(nextStreet) <= ['preflop', 'flop', 'turn', 'river'].indexOf(streetReached)) continue;
      resetStreetContributions();
      street = streetReached = nextStreet;
      if (!heroFolded && street === 'flop') sawFlop = true;
      if (!heroFolded && street === 'turn') sawTurn = true;
      const newCards = [...line.matchAll(/\[([^\]]+)\]/g)].flatMap(match => parseCardGroup(match[1]));
      if (newCards.length > board.length) {
        board.length = 0;
        board.push(...newCards);
      } else if (newCards.length === 1) {
        board.push(newCards[0]);
      }
      continue;
    }
    if (/^\*{2,}\s*SHOW\s*DOWN\s*\*{2,}/i.test(line)) {
      street = 'showdown';
      if (!heroFolded && sawFlop) reachedShowdown = true;
      continue;
    }
    if (/^(?:\*{2,}|-{3,})\s*SUMMARY\s*(?:\*{2,}|-{3,})/i.test(line)) {
      street = 'summary';
      continue;
    }

    const potResult = line.match(/^(?:Total\s+pot\s*[:(]?\s*|Pot:\s*)[$€£¥]?(\d[\d,]*(?:\.\d+)?)/i);
    if (potResult) {
      declaredPot = parseMoney(potResult[1]);
      continue;
    }

    const [actor, actionText] = actions[index];
    const uncalledMatch = line.match(/^Uncalled\s+bet\s+\(\s*[$€£¥]?([\d,.]+)\s*\)\s+returned\s+to\s+(.+)$/i);
    if (uncalledMatch) {
      returnContribution(uncalledMatch[2].trim(), parseMoney(uncalledMatch[1]));
      continue;
    }
    const ignitionReturn = actionText?.match(/^Return\s+uncalled\s+portion\s+of\s+bet\s+[$€£¥]?([\d,.]+)/i);
    if (ignitionReturn) {
      returnContribution(actor, parseMoney(ignitionReturn[1]));
      continue;
    }

    const payout = line.match(/^(.+?)\s+collected\s+[$€£¥]?([\d,.]+)\s+from/i)
      || line.match(/^(.+?)\s*:\s*Hand\s+result\s+[$€£¥]?([\d,.]+)/i)
      || (site === '888poker' && line.match(/^(.+?)\s+collected\s+\[\s*[$€£¥]?([\d,.]+)/i))
      || (site === 'PartyPoker' && line.match(/^(.+?)\s+wins\s+[$€£¥]?([\d,.]+)/i));
    if (payout) {
      const [, player, amount] = payout;
      collected.set(player, (collected.get(player) || 0) + parseMoney(amount));
      if (site === 'PartyPoker' && /\bwins\b/i.test(line)) partyWins.add(player);
      continue;
    }

    if (street === 'summary') {
      const sumWin = line.match(/^Seat\s+(\d+):.*?\s(?:won|collected)\s+\(?\s*[$€£¥]?(\d[\d,.]*)/i);
      if (sumWin) {
        const who = seats.find(seat => seat.seatNum === Number(sumWin[1]))?.name;
        if (who && !collected.has(who)) collected.set(who, parseMoney(sumWin[2]));
      }
      const legacyWin = site === 'ACR / WPN' && line.match(/^\*?Player (.+?) (?:does not show|shows|mucks).*?\bCollects:\s*([\d,.]+)/i);
      if (legacyWin && !collected.has(legacyWin[1])) collected.set(legacyWin[1], parseMoney(legacyWin[2]));
      continue;
    }

    if (!actor) continue;
    if (/^(?:shows|showed)\s+\[/i.test(actionText)) shown.add(actor);

    const blindMatch = actionText.match(/^(?:posts\s+(?:the\s+)?)?(small|big)\s+blind\s+[$€£¥]?([\d,.]+)/i);
    if (blindMatch) {
      const amt = parseMoney(blindMatch[2]);
      if (blindMatch[1].toLowerCase() === 'big' && !bb) bb = amt;
      addContribution(actor, amt);
      continue;
    }
    const straddle = actionText.match(/^posts\s+(?:the\s+)?straddle\s+[$€£¥]?([\d,.]+)/i);
    if (straddle) {
      addContribution(actor, parseMoney(straddle[1]));
      continue;
    }
    const forced = actionText.match(/^posts\s+(?:the\s+)?(?:ante|dead(?:\s+(?:blind|chip))?|bomb)\s+[$€£¥]?([\d,.]+)/i);
    if (forced) {
      const amount = parseMoney(forced[1]);
      const live = /^posts dead\b/i.test(actionText) && site === 'ACR / WPN' ? Math.min(amount, bb) : 0;
      addContribution(actor, live);
      totalInvested.set(actor, (totalInvested.get(actor) || 0) + amount - live);
      continue;
    }

    const isHero = actor === heroName;
    const isFold = /^folds?\b/i.test(actionText);
    const isCheck = /^checks?\b/i.test(actionText);
    const allIn = actionText.match(/^all-?in(?:\((raise|bet|call)(?:-timeout)?\))?\s+[$€£¥]?([\d,.]+)(?:\s+to\s+[$€£¥]?([\d,.]+))?/i);
    const allInTotal = (streetInvested.get(actor) || 0) + parseMoney(allIn?.[2]);
    const allInCall = allIn && (allIn[1]?.toLowerCase() === 'call'
      || (!allIn[1] && allInTotal <= Math.max(0, ...streetInvested.values()) + 1e-6));
    const callMatch = actionText.match(/^calls?(?:\s+to)?\s+[$€£¥]?([\d,.]+)/i) || (allInCall && ['', allIn[2]]);
    const betMatch = actionText.match(/^bets?\s+(?:[$€£¥]?)([\d,.]+)/i);
    const raiseToMatch = actionText.match(/^raises?\s+(?:[$€£¥]?)[\d,.]+\s+to\s+(?:[$€£¥]?)([\d,.]+)/i)
      || actionText.match(/^raises?\s+to\s+(?:[$€£¥]?)([\d,.]+)/i)
      || (!allInCall && allIn?.[3] && ['', allIn[3]]);
    const aggressive = raiseToMatch || betMatch || actionText.match(/^raises?\s+[$€£¥]?([\d,.]+)/i)
      || (allIn && !allInCall && ['', allIn[2]]);
    if (!isFold && !isCheck && !callMatch && !aggressive) continue;
    if (!isHero && !isFold) lastVillainName = actor;
    if (cashHand && !metadata.nonstandard && isHero && heroCards.length === 2 && !heroFolded) {
      if (street === 'preflop' && heroPosition === 'BTN' && seats.length >= 3 && !preflopRaises && !preflopLimpers) {
        practiceSpots.add('btn-open');
      } else if (street === 'preflop' && heroPosition === 'BB' && preflopRaises === 1
        && !preflopCalls && headsUp() && seatPosMap.get(preflopAggressor) === 'BTN') {
        practiceSpots.add('bb-v-btn');
      } else if (street === 'flop' && preflopAggressor === heroName && preflopRaises === 1
        && !flopBetSeen && headsUp()) {
        practiceSpots.add('flop-cbet');
      } else if (street === 'river' && riverWager && headsUp()
        && [...streetInvested.values()].some((amount) => amount > (streetInvested.get(heroName) || 0))) {
        practiceSpots.add('river-bet');
      }
    }
    if (isFold) folded.add(actor);
    if (street === 'preflop' && callMatch) preflopCalls += 1;
    if (street === 'river' && !isHero && aggressive) riverWager = true;

    const wager = callMatch || aggressive;
    if (wager) {
      const amount = parseMoney(wager[1]);
      if (raiseToMatch || /^calls?\s+to\b/i.test(actionText)) setStreetTotal(actor, amount);
      else addContribution(actor, amount);
    }

    if (street === 'preflop') {
      if (isHero) {
        // Check opportunities before applying Hero's action
        if (preflopRaises === 0 && preflopLimpers === 0 && heroPosition && heroPosition !== 'BB') {
          rfiOpp = true;
        }
        if (preflopRaises === 1 && !heroPreflopRaised) {
          threeBetOpp = true;
          if (heroPosition === 'BB') bbDefendOpp = true;
        }
        if (heroPreflopRaised && preflopRaises >= 2 && !heroFaced3Bet) {
          heroFaced3Bet = true;
          foldTo3BetOpp = true;
        }

        if (isFold) {
          heroFolded = true;
          if (foldTo3BetOpp) foldTo3Bet = true;
          if (bbDefendOpp) bbFolded = true;
        } else if (callMatch) {
          heroVpip = true;
          if (preflopRaises === 0) heroLimp = true;
        } else if (aggressive) {
          heroVpip = true;
          heroPfr = true;
          if (rfiOpp) rfiAttempt = true;
          if (threeBetOpp) threeBetAttempt = true;
          heroPreflopRaised = true;
          preflopRaises += 1;
          preflopAggressor = actor;
        }
      } else {
        if (callMatch) {
          if (preflopRaises === 0) preflopLimpers += 1;
        } else if (aggressive) {
          preflopRaises += 1;
          preflopAggressor = actor;
        }
      }
    } else if (street === 'flop' || street === 'turn' || street === 'river') {
      if (isHero) {
        if (street === 'flop' && preflopAggressor === heroName && !flopBetSeen) {
          cbetOpp = true;
        }
        if (street === 'flop' && flopCbetByVillain && preflopAggressor !== heroName) {
          foldToCbetOpp = true;
        }
        if (street === 'turn' && heroCbetFlop && !turnBetSeen) {
          turnBarrelOpp = true;
        }

        if (isFold) {
          heroFolded = true;
          if (foldToCbetOpp) foldToCbet = true;
        } else if (isCheck) {
          // Checked
        } else if (callMatch) {
          postflopCalls += 1;
        } else if (aggressive) {
          postflopBetsRaises += 1;
          if (street === 'flop') {
            flopBetSeen = true;
            if (cbetOpp) {
              cbetAttempt = true;
              heroCbetFlop = true;
            }
          } else if (street === 'turn') {
            turnBetSeen = true;
            if (turnBarrelOpp) turnBarrelAttempt = true;
          }
        }
      } else if (aggressive) {
        if (street === 'flop') {
          if (!flopBetSeen && actor === preflopAggressor) flopCbetByVillain = true;
          flopBetSeen = true;
        } else if (street === 'turn') {
          turnBetSeen = true;
        }
      }
    }
  }

  resetStreetContributions();
  if (!bb) return null;
  for (const player of partyWins) {
    collected.set(player, Math.max(0, collected.get(player) - (inferredReturns.get(player) || 0)));
  }
  if (!collected.size) return null;
  if (shown.size >= 2 && sawFlop && !heroFolded) reachedShowdown = true;
  const heroInvested = totalInvested.get(heroName) || 0;
  const heroCollected = collected.get(heroName) || 0;
  const netBB = (heroCollected - heroInvested) / bb;
  const totalPot = [...totalInvested.values()].reduce((sum, v) => sum + v, 0);
  if (metadata.site === 'PokerNow' && Math.abs(totalPot - [...collected.values()].reduce((sum, amount) => sum + amount, 0)) > 1e-6) return null;
  const potBB = (declaredPot ?? totalPot) / bb;
  const effectiveStackBB = heroSeat ? heroSeat.stack / bb : 100;
  const opponentPosition = (lastVillainName && seatPosMap.get(lastVillainName))
    || (heroPosition === 'BB' ? 'BTN' : 'BB');

  return {
    id: handId,
    site,
    bb,
    heroName,
    players: seats.length,
    heroPosition,
    opponentPosition: opponentPosition === heroPosition ? (heroPosition === 'BB' ? 'CO' : 'BB') : opponentPosition,
    heroCards,
    board: board.slice(0, 5),
    streetReached,
    potBB: round(potBB, 2) ?? 0,
    heroStartStackBB: round(heroSeat.stack / bb, 1),
    tournament: !cashHand,
    effectiveStackBB: round(effectiveStackBB, 1) ?? 100,
    netBB: round(netBB, 2) ?? 0,
    vpip: heroVpip,
    pfr: heroPfr,
    limp: heroLimp,
    rfiOpp,
    rfiAttempt,
    threeBetOpp,
    threeBetAttempt,
    foldTo3BetOpp,
    foldTo3Bet,
    bbDefendOpp,
    bbFolded,
    sawFlop,
    cbetOpp,
    cbetAttempt,
    foldToCbetOpp,
    foldToCbet,
    turnBarrelOpp,
    turnBarrelAttempt,
    wtsd: reachedShowdown,
    wsdWon: reachedShowdown && heroCollected > 0,
    postflopBetsRaises,
    postflopCalls,
    practiceSpots: [...practiceSpots],
  };
}

function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function pokerNowIdentity(name) {
  return name.match(/\s@\s(\S+)$/)?.[1] || name.toLowerCase();
}

function pokerNowGames(rows) {
  const header = rows[0].map(cell => cell.trim().toLowerCase());
  const entry = header.indexOf('entry');
  const order = header.indexOf('order');
  const at = header.indexOf('at');
  const entries = rows.slice(1).map(cols => ({
    line: (cols[entry] || '').trim(),
    order: order >= 0 && cols[order] ? Number(cols[order]) : NaN,
    time: at >= 0 ? Date.parse(cols[at]) : NaN,
  }));
  if (entries.length && entries.every(row => Number.isFinite(row.order))) {
    entries.sort((a, b) => a.order - b.order);
  } else if (entries.length && entries.every(row => Number.isFinite(row.time))) {
    entries.sort((a, b) => a.time - b.time);
  } else if (/^--\s*ending hand\b/i.test(entries.find(row => /^--\s*(?:starting|ending) hand\b/i.test(row.line))?.line)) {
    entries.reverse();
  }

  const aliases = new Map();
  const games = [];
  let game;
  for (const { line } of entries) {
    const changed = line.match(/\bchanged the ID from (\S+) to (\S+?)(?:\s|\.|$)/i);
    if (changed) aliases.set(changed[1], changed[2]);
    const start = line.match(/^--\s*starting hand\s+#(\d+)\b/i);
    if (start) {
      game = { start: line, number: start[1], entries: [], ended: false };
      games.push(game);
    } else if (game && /^--\s*ending hand\s+#/i.test(line)) {
      game.ended = true;
      game = undefined;
    } else if (game) {
      game.entries.push(line);
    }
  }

  const identity = (name) => {
    let id = pokerNowIdentity(name);
    for (let step = 0; step < aliases.size && aliases.has(id); step += 1) id = aliases.get(id);
    return id;
  };
  return { games, identity };
}

function pokerNowHandInfo(game, identity) {
  const stacks = game.entries.find(line => /^Player stacks:/i.test(line)) || '';
  const seats = [...stacks.matchAll(/#(\d+)\s+"([^"]+)"\s+\(([\d,.]+)\)/g)].map(([, number, name, stack]) => ({
    number, name, stack, id: identity(name),
  }));
  const events = game.entries.map(line => {
    const item = line.match(/^"([^"]+)"\s+(.+)$/);
    if (!item) return { line };
    const id = identity(item[1]);
    return { line, id, name: seats.find(seat => seat.id === id)?.name, action: item[2] };
  });
  const deal = game.entries.find(line => /^Your hand is\s+/i.test(line));
  const cards = parseCardGroup(deal?.replace(/^Your hand is\s+/i, ''));
  const revealed = new Map();
  for (const { name, id, action } of events) {
    const show = name && action.match(/^shows?\s+(?:a\s+)?(.+?)\.?$/i);
    if (show) revealed.set(id, parseCardGroup(show[1]));
  }
  const matching = [...revealed].filter(([, shown]) => cards.length === 2 && shown.length === 2
    && cards.every(card => shown.includes(card)));
  const heroId = matching.length === 1 ? matching[0][0] : null;
  const blind = events.find(event => /^posts a big blind of\s+/i.test(event.action));
  const bb = parseMoney(blind?.action.match(/^posts a big blind of\s+([\d,.]+)/i)?.[1]);
  return { ...game, seats, events, cards, heroId, revealed, bb };
}

function pokerNowAction(action) {
  const forced = action.match(/^(?:posts a bet of|calls)\s+([\d,.]+)\s+\(bomb pot bet\)|^posts\s+(?:an?\s+)?((?:small|big|missed big|missing small) blind|straddle|ante)\s+of\s+([\d,.]+)/i);
  if (forced) {
    const kind = forced[1] ? 'bomb' : forced[2].replace(/^(?:missed|missing)\b.*$/i, 'dead');
    return { action: 'posts ' + kind + ' ' + (forced[1] || forced[3]), nonstandard: /^(?:bomb|straddle)$/i.test(kind) };
  }
  const call = action.match(/^calls\s+([\d,.]+)/i);
  if (call) return { action: 'calls to ' + call[1] };
  if (/^(?:checks|folds|bets\s+[\d,.]+|raises\s+to\s+[\d,.]+)/i.test(action)) return { action };
  const shown = action.match(/^shows?\s+(?:a\s+)?(.+?)\.?$/i);
  if (shown) return { action: 'shows [' + parseCardGroup(shown[1]).join(' ') + ']' };
  return {};
}

function parsePokerNowCsv(rows, heroOverride) {
  const { games, identity } = pokerNowGames(rows);
  const detailed = games.map(game => pokerNowHandInfo(game, identity));
  const matched = new Set(detailed.map(game => game.heroId).filter(Boolean));
  const sessionHero = matched.size === 1 ? [...matched][0] : null;
  const requested = heroOverride?.trim().toLowerCase();
  let bb = detailed.find(game => game.bb)?.bb || 0;
  let skipped = 0;
  let needsHero = 0;
  const hands = [];

  for (const game of detailed) {
    if (game.bb) bb = game.bb;
    if (!game.ended || /\b(?:Omaha|Short Deck|(?:Fixed|Pot|Spread) Limit)\b/i.test(game.start)) {
      skipped += 1;
      continue;
    }
    const candidates = requested
      ? game.seats.filter(({ name, id }) => [name, name.replace(/\s@\s\S+$/, ''), id].some(value => value.toLowerCase() === requested))
      : game.seats.filter(seat => seat.id === (game.heroId || sessionHero));
    if (candidates.length !== 1) {
      if (game.cards.length === 2) needsHero += 1;
      skipped += 1;
      continue;
    }
    const [hero] = candidates;
    // "Your hand" belongs to the person who downloaded the log.
    const ownsCards = hero.id === game.heroId || hero.id === sessionHero || (requested && matched.size === 0);
    const heroCards = ownsCards && game.cards.length === 2 ? game.cards : game.revealed.get(hero.id) || [];
    const actualId = game.start.match(/\(id:\s*([A-Za-z0-9_-]+)\)/i)?.[1];
    const handId = 'PN-' + (actualId || (Math.abs(hashText([game.start, ...game.entries].join('\n'))) + '-' + game.number));
    const dealer = game.start.match(/dealer:\s*"([^"]+)"/i)?.[1];
    const button = dealer && game.seats.find(seat => seat.id === identity(dealer));
    const standardized = ["PokerStars Hand #" + handId + ": Hold'em No Limit - PokerNow"];
    if (button) standardized.push('Seat #' + button.number + ' is the button');
    for (const { number, name, stack } of game.seats) standardized.push('Seat ' + number + ': ' + name + ' (' + stack + ')');

    let nonstandard = false;
    for (const { line, name, action } of game.events) {
      const deal = line.match(/^(flop|turn|river):.*\[([^\]]+)\]\s*$/i);
      if (deal) {
        standardized.push('*** ' + deal[1].toUpperCase() + ' *** [' + deal[2] + ']');
        continue;
      }
      const returned = line.match(/^Uncalled bet of ([\d,.]+) returned to "([^"]+)"/i);
      if (returned) {
        const seat = game.seats.find(item => item.id === identity(returned[2]));
        if (seat) standardized.push('Uncalled bet (' + returned[1] + ') returned to ' + seat.name);
        continue;
      }
      if (!name) continue;
      const payout = action.match(/^collected\s+([\d,.]+)\s+from\s+(?:(?:main|side)\s+)?pot/i);
      if (payout) {
        standardized.push(name + ' collected ' + payout[1] + ' from pot');
      } else {
        const parsed = pokerNowAction(action);
        if (parsed.action) standardized.push(name + ': ' + parsed.action);
        nonstandard ||= Boolean(parsed.nonstandard);
      }
    }
    const parsed = parseStandardHand(standardized, undefined, {
      site: 'PokerNow', heroName: hero.name, heroCards, bb, nonstandard,
    });
    if (parsed) {
      parsed.legacyId = 'PN' + game.number;
      hands.push(parsed);
    } else {
      skipped += 1;
    }
  }
  return { hands, site: 'PokerNow', skipped, needsHero };
}

function hashText(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  }
  return h | 0;
}

export function parseHandHistory(text, options = {}) {
  const content = String(text ?? '').trim();
  if (!content) return { hands: [], site: 'Unknown', skipped: 0 };

  const firstLine = content.split(/\r\n?|\n/, 1)[0];
  if (/(?:^|,)\s*"?entry"?\s*(?:,|$)/i.test(firstLine) && /^--\s*(?:starting|ending) hand\s+#/im.test(content.replace(/^"/gm, ''))) {
    return parsePokerNowCsv(parseCsvRows(content), options.heroName);
  }

  const blocks = splitStandardHands(content);
  const hands = [];
  let skipped = 0;
  for (const block of blocks) {
    const parsed = parseStandardHand(block, options.heroName);
    if (parsed) hands.push(parsed);
    else skipped += 1;
  }
  const siteCounts = new Map();
  for (const hand of hands) {
    siteCounts.set(hand.site, (siteCounts.get(hand.site) || 0) + 1);
  }
  const primarySite = [...siteCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || (blocks.length ? detectSite(blocks[0]) : 'Unknown');
  return { hands, site: primarySite, skipped: blocks.length ? skipped : 1 };
}

const RECENCY_EVENT_HALFLIFE = 28;
const RECENCY_EVENT_FLOOR = 0.25;
const RECENCY_DAY_HALFLIFE = 21;
const RECENCY_DAY_FLOOR = 0.35;
const MS_PER_DAY = 86_400_000;

/**
 * Moderate recency weight in [~0.09, 1.0].
 * Newer decisions carry full weight (1.0), decaying smoothly with a 28-event half-life
 * down to a 0.25 floor (and a gentle 21-day time half-life down to 0.35) so old leaks
 * fade when fixed without letting 2–3 lucky hands wipe out history.
 */
export function recencyWeight(index, total, ts = null, nowMs = Date.now()) {
  const ageEvents = Math.max(0, (total - 1) - index);
  const seqWeight = RECENCY_EVENT_FLOOR + (1 - RECENCY_EVENT_FLOOR) * (0.5 ** (ageEvents / RECENCY_EVENT_HALFLIFE));
  if (!Number.isFinite(ts) || ts <= 0 || ts > nowMs) return seqWeight;
  const ageDays = Math.max(0, (nowMs - ts) / MS_PER_DAY);
  const timeWeight = RECENCY_DAY_FLOOR + (1 - RECENCY_DAY_FLOOR) * (0.5 ** (ageDays / RECENCY_DAY_HALFLIFE));
  return seqWeight * timeWeight;
}

export function classifyDrillDomain(spot = {}) {
  const street = spot.street || 'preflop';
  const spotType = spot.spotType || '';
  const pos = spot.heroPosition || '';
  const toCall = Number(spot.toCall) || 0;
  if (street === 'preflop') {
    if (spotType === 'blind-defense' || (pos === 'BB' && toCall > 0)) return 'bb-defense';
    if (spotType === 'four-bet') return 'fold-to-3bet';
    if (spotType === 'three-bet') return 'three-bet';
    return 'preflop-rfi';
  }
  if (street === 'flop') return toCall > 0 ? 'fold-to-cbet' : 'flop-cbet';
  if (street === 'river') return 'river-showdown';
  return 'postflop-aggression';
}

const DOMAIN_META = Object.freeze({
  'preflop-rfi': {
    label: 'Preflop Opening & RFI', category: 'Preflop', spotId: 'preflop-co-open', spotLabel: 'Train RFI', mode: 'preflop',
    fix: 'Keep early-position opens tight and widen CO/BTN opens with suited broadways and connectors.',
  },
  'three-bet': {
    label: 'Preflop 3-Betting', category: 'Preflop', spotId: 'preflop-btn-three-bet', spotLabel: 'Train 3-Betting', mode: 'preflop',
    fix: 'Mix value 3-bets with blocker suited aces on the BTN/CO instead of passively cold-calling.',
  },
  'fold-to-3bet': {
    label: 'Facing 3-Bets & 4-Betting', category: 'Preflop', spotId: 'preflop-co-four-bet', spotLabel: 'Train Facing 3-Bet', mode: 'preflop',
    fix: 'Defend suited broadways and medium pairs in position and include balanced 4-bet bluffs.',
  },
  'bb-defense': {
    label: 'Big Blind Defense', category: 'Blind Defense', spotId: 'preflop-bb-defense', spotLabel: 'Train BB Defense', mode: 'preflop',
    fix: 'Defend suited gappers and playable broadways vs late-position opens while folding dominated offsuit trash.',
  },
  'flop-cbet': {
    label: 'Flop C-Betting', category: 'Postflop', spotId: 'flop-wet-cbet', spotLabel: 'Train Flop C-Bet', mode: 'postflop',
    fix: 'Use small high-frequency c-bets on dry boards and check back medium hands on wet, connected textures.',
  },
  'fold-to-cbet': {
    label: 'Defending vs. Flop C-Bets', category: 'Postflop', spotId: 'turn-draw-probe', spotLabel: 'Train Flop Defense', mode: 'postflop',
    fix: 'Continue wider vs small bets with backdoor draws, pairs, and overcards to stay near MDF.',
  },
  'postflop-aggression': {
    label: 'Turn & Barrel Aggression', category: 'Postflop', spotId: 'turn-overcard-barrel', spotLabel: 'Train Turn Barrels', mode: 'postflop',
    fix: 'Barrel turns that improve your range advantage and avoid passive check-calling with strong equity.',
  },
  'river-showdown': {
    label: 'River Value & Bluff-Catching', category: 'Showdown', spotId: 'river-bluff-catch', spotLabel: 'Train River Decisions', mode: 'postflop',
    fix: 'Use pot odds and blockers to choose river bluff-catchers and value-bet thin when opponent checks.',
  },
});

const LEAK_TO_DOMAINS = Object.freeze({
  'leak-vpip-pfr-gap': ['preflop-rfi', 'three-bet'],
  'leak-vpip-high': ['preflop-rfi'],
  'leak-vpip-low': ['preflop-rfi', 'bb-defense'],
  'leak-3bet-low': ['three-bet'],
  'leak-3bet-high': ['three-bet', 'fold-to-3bet'],
  'leak-bb-overfold': ['bb-defense'],
  'leak-bb-overcall': ['bb-defense'],
  'leak-fold-3bet': ['fold-to-3bet'],
  'leak-cbet-high': ['flop-cbet'],
  'leak-cbet-low': ['flop-cbet'],
  'leak-fold-cbet': ['fold-to-cbet'],
  'leak-wtsd-high': ['river-showdown'],
  'leak-wtsd-low': ['river-showdown'],
  'leak-af-low': ['postflop-aggression', 'flop-cbet'],
  'leak-utg-wide': ['preflop-rfi'],
});

/**
 * Converts a completed simulation.js hand into the same record format as an uploaded hand
 * so live training-room play continuously feeds the Player Profile stats, positions, and rating.
 */
export function handToProfileRecord(hand, ts = Date.now()) {
  if (!hand?.seats?.length) return null;
  const hero = hand.seats.find((s) => s.isHero);
  if (!hero) return null;
  const heroPos = hero.position;
  const log = hand.log || [];

  let preflopRaises = 0;
  let preflopLimpers = 0;
  let preflopAggressor = null;
  let heroPreflopRaised = false;
  let heroFaced3Bet = false;
  let vpip = false;
  let pfr = false;
  let limp = false;
  let rfiOpp = false;
  let rfiAttempt = false;
  let threeBetOpp = false;
  let threeBetAttempt = false;
  let foldTo3BetOpp = false;
  let foldTo3Bet = false;
  let bbDefendOpp = false;
  let bbFolded = false;
  let sawFlop = false;
  let flopBetSeen = false;
  let flopCbetByVillain = false;
  let cbetOpp = false;
  let cbetAttempt = false;
  let foldToCbetOpp = false;
  let foldToCbet = false;
  let postflopBetsRaises = 0;
  let postflopCalls = 0;
  let lastVillainPos = null;
  let streetReached = 'preflop';

  for (const entry of log) {
    if (entry.type === 'deal') {
      streetReached = entry.street || streetReached;
      if (entry.street === 'flop' && !hero.folded) sawFlop = true;
      continue;
    }
    if (entry.type === 'blind' || entry.type === 'result') continue;
    const street = entry.street || 'preflop';
    const isHero = Boolean(entry.isHero);
    if (!isHero && entry.type !== 'fold') lastVillainPos = entry.position;

    if (street === 'preflop') {
      if (isHero) {
        if (preflopRaises === 0 && preflopLimpers === 0 && heroPos !== 'BB') rfiOpp = true;
        if (preflopRaises === 1 && !heroPreflopRaised) {
          threeBetOpp = true;
          if (heroPos === 'BB') bbDefendOpp = true;
        }
        if (heroPreflopRaised && preflopRaises >= 2 && !heroFaced3Bet) {
          heroFaced3Bet = true;
          foldTo3BetOpp = true;
        }
        if (entry.type === 'fold') {
          if (foldTo3BetOpp) foldTo3Bet = true;
          if (bbDefendOpp) bbFolded = true;
        } else if (entry.type === 'call') {
          vpip = true;
          if (preflopRaises === 0) limp = true;
        } else if (entry.type === 'raise' || entry.type === 'bet') {
          vpip = true;
          pfr = true;
          if (rfiOpp) rfiAttempt = true;
          if (threeBetOpp) threeBetAttempt = true;
          heroPreflopRaised = true;
          preflopRaises += 1;
          preflopAggressor = heroPos;
        }
      } else {
        if (entry.type === 'call' && preflopRaises === 0) preflopLimpers += 1;
        else if (entry.type === 'raise' || entry.type === 'bet') {
          preflopRaises += 1;
          preflopAggressor = entry.position;
        }
      }
    } else if (street === 'flop' || street === 'turn' || street === 'river') {
      if (street === 'flop') sawFlop = sawFlop || !hero.folded || isHero;
      if (isHero) {
        if (street === 'flop' && preflopAggressor === heroPos && !flopBetSeen) cbetOpp = true;
        if (street === 'flop' && flopCbetByVillain && preflopAggressor !== heroPos) foldToCbetOpp = true;
        if (entry.type === 'fold') {
          if (foldToCbetOpp) foldToCbet = true;
        } else if (entry.type === 'call') {
          postflopCalls += 1;
        } else if (entry.type === 'bet' || entry.type === 'raise') {
          postflopBetsRaises += 1;
          if (street === 'flop') {
            flopBetSeen = true;
            if (cbetOpp) cbetAttempt = true;
          }
        }
      } else if (entry.type === 'bet' || entry.type === 'raise') {
        if (street === 'flop') {
          if (!flopBetSeen && entry.position === preflopAggressor) flopCbetByVillain = true;
          flopBetSeen = true;
        }
      }
    }
  }

  const startStack = hand.stackDepth ?? 100;
  const netBB = round((hero.stack - startStack), 2) ?? 0;
  const wtsd = Boolean(hand.showdown && !hero.folded && sawFlop);
  const wsdWon = Boolean(wtsd && hand.winners?.includes(heroPos));
  const oppPos = lastVillainPos && lastVillainPos !== heroPos ? lastVillainPos : (heroPos === 'BB' ? 'BTN' : 'BB');

  return {
    id: `train-${ts}-${Math.floor(Math.random() * 10000)}`,
    site: 'RangeLab Training',
    source: 'training',
    ts,
    players: hand.players ?? hand.seats.length,
    bb: 1,
    heroName: 'You',
    heroPosition: SIX_MAX_ORDER.includes(heroPos) ? heroPos : 'UTG',
    rawPosition: heroPos,
    opponentPosition: oppPos,
    heroCards: [...(hero.cards || [])],
    board: [...(hand.board || [])],
    streetReached,
    potBB: round(hand.potTotal ?? hand.pot ?? 1.5, 2) ?? 1.5,
    effectiveStackBB: startStack,
    netBB,
    vpip, pfr, limp, rfiOpp, rfiAttempt,
    threeBetOpp, threeBetAttempt, foldTo3BetOpp, foldTo3Bet,
    bbDefendOpp, bbFolded, sawFlop, cbetOpp, cbetAttempt,
    foldToCbetOpp, foldToCbet,
    turnBarrelOpp: false, turnBarrelAttempt: false,
    wtsd, wsdWon, postflopBetsRaises, postflopCalls,
  };
}

function pctStat(numerator, denominator) {
  if (!denominator) return null;
  return round((numerator / denominator) * 100, 1);
}

function wilsonBounds(pct, n, z = 1.645) {
  if (!n || n <= 0 || pct == null) return { low: 0, high: 100 };
  const p = Math.max(0, Math.min(1, pct / 100));
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return {
    low: round(Math.max(0, center - margin) * 100, 1) ?? 0,
    high: round(Math.min(1, center + margin) * 100, 1) ?? 100,
  };
}

function classifyStat(value, sample, benchmark) {
  if (value == null || sample < benchmark.minSample) return 'insufficient';
  if (benchmark.unit === '%') {
    const ci = wilsonBounds(value, sample, 1.645);
    if (value < benchmark.min) return ci.high < benchmark.min ? 'low' : 'inconclusive';
    if (value > benchmark.max) return ci.low > benchmark.max ? 'high' : 'inconclusive';
    return 'strong';
  }
  if (value < benchmark.min) return 'low';
  if (value > benchmark.max) return 'high';
  return 'strong';
}

function downgradeSeverity(severity) {
  if (severity === 'high') return 'medium';
  if (severity === 'medium') return 'watch';
  return 'watch';
}

function statAlignmentScore(stat) {
  if (stat.value == null || stat.status === 'insufficient') return null;
  if (stat.value >= stat.min && stat.value <= stat.max) return 100;
  if (stat.status === 'inconclusive') return 88;
  const span = Math.max(stat.max - stat.min, stat.scaleMax * 0.15);
  const dist = stat.value < stat.min ? stat.min - stat.value : stat.value - stat.max;
  return Math.max(20, Math.round(100 - (dist / span) * 45));
}

export function analyzeProfile(hands = [], drillHistory = [], options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  const totalHands = hands.length;
  const netBB = round(hands.reduce((sum, h) => sum + (h.netBB || 0), 0), 2) ?? 0;
  const bbPer100 = totalHands ? round((netBB / totalHands) * 100, 1) : null;

  // Compute BOTH unweighted (all-time) and moderate recency-weighted hand metrics
  let wTotal = 0;
  let wVpip = 0; let rawVpip = 0;
  let wPfr = 0; let rawPfr = 0;
  let limpCount = 0;
  let wThreeBetOpp = 0; let wThreeBetAtt = 0; let threeBetOpp = 0; let threeBetAttempt = 0;
  let wFold3Opp = 0; let wFold3 = 0; let foldTo3BetOpp = 0; let foldTo3Bet = 0;
  let wBbOpp = 0; let wBbFold = 0; let bbDefendOpp = 0; let bbFolded = 0;
  let wSawFlop = 0; let sawFlopCount = 0;
  let wCbetOpp = 0; let wCbetAtt = 0; let cbetOpp = 0; let cbetAttempt = 0;
  let wFoldCbetOpp = 0; let wFoldCbet = 0; let foldToCbetOpp = 0; let foldToCbet = 0;
  let wWtsd = 0; let wtsdCount = 0;
  let wsdWonCount = 0;
  let wBetsRaises = 0; let wCalls = 0; let betsRaises = 0; let calls = 0;

  const siteMap = new Map();
  const posBuckets = Object.fromEntries(SIX_MAX_ORDER.map((pos) => [pos, {
    position: pos, hands: 0, vpip: 0, pfr: 0, rfiOpp: 0, rfiAtt: 0, wHands: 0, wVpip: 0, wPfr: 0, wRfiOpp: 0, wRfiAtt: 0, netBB: 0,
  }]));

  hands.forEach((h, idx) => {
    const w = recencyWeight(idx, totalHands, h.ts, nowMs);
    wTotal += w;
    if (h.vpip) { wVpip += w; rawVpip += 1; }
    if (h.pfr) { wPfr += w; rawPfr += 1; }
    if (h.limp) limpCount += 1;
    if (h.threeBetOpp) { wThreeBetOpp += w; threeBetOpp += 1; }
    if (h.threeBetAttempt) { wThreeBetAtt += w; threeBetAttempt += 1; }
    if (h.foldTo3BetOpp) { wFold3Opp += w; foldTo3BetOpp += 1; }
    if (h.foldTo3Bet) { wFold3 += w; foldTo3Bet += 1; }
    if (h.bbDefendOpp) { wBbOpp += w; bbDefendOpp += 1; }
    if (h.bbFolded) { wBbFold += w; bbFolded += 1; }
    if (h.sawFlop) { wSawFlop += w; sawFlopCount += 1; }
    if (h.cbetOpp) { wCbetOpp += w; cbetOpp += 1; }
    if (h.cbetAttempt) { wCbetAtt += w; cbetAttempt += 1; }
    if (h.foldToCbetOpp) { wFoldCbetOpp += w; foldToCbetOpp += 1; }
    if (h.foldToCbet) { wFoldCbet += w; foldToCbet += 1; }
    if (h.wtsd) { wWtsd += w; wtsdCount += 1; }
    if (h.wsdWon) wsdWonCount += 1;
    wBetsRaises += (h.postflopBetsRaises || 0) * w;
    wCalls += (h.postflopCalls || 0) * w;
    betsRaises += h.postflopBetsRaises || 0;
    calls += h.postflopCalls || 0;

    siteMap.set(h.site || 'Standard', (siteMap.get(h.site || 'Standard') || 0) + 1);
    const posKey = SIX_MAX_ORDER.includes(h.heroPosition) ? h.heroPosition : 'UTG';
    const bucket = posBuckets[posKey] || posBuckets.CO;
    bucket.hands += 1;
    bucket.wHands += w;
    if (h.vpip) { bucket.vpip += 1; bucket.wVpip += w; }
    if (h.pfr) { bucket.pfr += 1; bucket.wPfr += w; }
    if (h.rfiOpp) { bucket.rfiOpp += 1; bucket.wRfiOpp += w; }
    if (h.rfiAttempt) { bucket.rfiAtt += 1; bucket.wRfiAtt += w; }
    bucket.netBB += h.netBB || 0;
  });

  // Recency-weighted stats (primary display & active diagnosis)
  const vpip = pctStat(wVpip, wTotal);
  const pfr = pctStat(wPfr, wTotal);
  const gap = vpip != null && pfr != null ? round(Math.max(0, vpip - pfr), 1) : null;
  const threeBet = pctStat(wThreeBetAtt, wThreeBetOpp);
  const foldTo3BetPct = pctStat(wFold3, wFold3Opp);
  const bbFoldPct = pctStat(wBbFold, wBbOpp);
  const cbetFlop = pctStat(wCbetAtt, wCbetOpp);
  const foldToCbetPct = pctStat(wFoldCbet, wFoldCbetOpp);
  const wtsd = pctStat(wWtsd, wSawFlop);
  const wsd = pctStat(wsdWonCount, wtsdCount);
  const postflopActions = betsRaises + calls;
  const af = postflopActions > 0 ? round(wCalls > 0 ? wBetsRaises / wCalls : wBetsRaises, 2) : null;

  // Unweighted all-time baseline stats (to detect historical leaks that recent play fixed!)
  const rawStats = {
    vpip: pctStat(rawVpip, totalHands),
    pfr: pctStat(rawPfr, totalHands),
    gap: totalHands ? round(Math.max(0, (rawVpip - rawPfr) / totalHands * 100), 1) : null,
    threeBet: pctStat(threeBetAttempt, threeBetOpp),
    foldTo3Bet: pctStat(foldTo3Bet, foldTo3BetOpp),
    bbFold: pctStat(bbFolded, bbDefendOpp),
    cbetFlop: pctStat(cbetAttempt, cbetOpp),
    foldToCbet: pctStat(foldToCbet, foldToCbetOpp),
    wtsd: pctStat(wtsdCount, sawFlopCount),
    af: postflopActions > 0 ? round(calls > 0 ? betsRaises / calls : betsRaises, 2) : null,
  };

  const statList = [
    { ...STAT_BENCHMARKS.vpip, value: vpip, allTime: rawStats.vpip, sample: totalHands, status: classifyStat(vpip, totalHands, STAT_BENCHMARKS.vpip) },
    { ...STAT_BENCHMARKS.pfr, value: pfr, allTime: rawStats.pfr, sample: totalHands, status: classifyStat(pfr, totalHands, STAT_BENCHMARKS.pfr) },
    { ...STAT_BENCHMARKS.gap, value: gap, allTime: rawStats.gap, sample: totalHands, status: classifyStat(gap, totalHands, STAT_BENCHMARKS.gap) },
    { ...STAT_BENCHMARKS.threeBet, value: threeBet, allTime: rawStats.threeBet, sample: threeBetOpp, status: classifyStat(threeBet, threeBetOpp, STAT_BENCHMARKS.threeBet) },
    { ...STAT_BENCHMARKS.foldTo3Bet, value: foldTo3BetPct, allTime: rawStats.foldTo3Bet, sample: foldTo3BetOpp, status: classifyStat(foldTo3BetPct, foldTo3BetOpp, STAT_BENCHMARKS.foldTo3Bet) },
    { ...STAT_BENCHMARKS.bbFold, value: bbFoldPct, allTime: rawStats.bbFold, sample: bbDefendOpp, status: classifyStat(bbFoldPct, bbDefendOpp, STAT_BENCHMARKS.bbFold) },
    { ...STAT_BENCHMARKS.cbetFlop, value: cbetFlop, allTime: rawStats.cbetFlop, sample: cbetOpp, status: classifyStat(cbetFlop, cbetOpp, STAT_BENCHMARKS.cbetFlop) },
    { ...STAT_BENCHMARKS.foldToCbet, value: foldToCbetPct, allTime: rawStats.foldToCbet, sample: foldToCbetOpp, status: classifyStat(foldToCbetPct, foldToCbetOpp, STAT_BENCHMARKS.foldToCbet) },
    { ...STAT_BENCHMARKS.wtsd, value: wtsd, allTime: rawStats.wtsd, sample: sawFlopCount, status: classifyStat(wtsd, sawFlopCount, STAT_BENCHMARKS.wtsd) },
    { ...STAT_BENCHMARKS.af, value: af, allTime: rawStats.af, sample: postflopActions, status: classifyStat(af, postflopActions, STAT_BENCHMARKS.af) },
  ];

  const statsById = Object.fromEntries(statList.map((item) => [item.id, item]));

  const positions = SIX_MAX_ORDER.map((pos) => {
    const b = posBuckets[pos];
    return {
      position: pos,
      hands: b.hands,
      vpip: pctStat(b.vpip, b.hands),
      pfr: pctStat(b.pfr, b.hands),
      rfi: pctStat(b.rfiAtt, b.rfiOpp),
      netBB: round(b.netBB, 2) ?? 0,
      bbPer100: b.hands ? round((b.netBB / b.hands) * 100, 1) : null,
    };
  });

  // Analyze live training-room decisions with moderate recency weighting + per-domain tracking
  const totalDrills = drillHistory.length;
  let wDrillTotal = 0;
  let wDrillInRange = 0;
  let wDrillEvLoss = 0;
  let rawInRange = 0;
  let rawEvLoss = 0;
  let strongDrills = 0;
  let mixedDrills = 0;
  let offDrills = 0;

  const domainEvents = new Map();
  drillHistory.forEach((d, idx) => {
    const w = recencyWeight(idx, totalDrills, d.ts, nowMs);
    const inRange = d.grade !== 'off';
    const loss = Math.abs(d.evLoss || 0);
    wDrillTotal += w;
    if (inRange) { wDrillInRange += w; rawInRange += 1; }
    wDrillEvLoss += loss * w;
    rawEvLoss += loss;
    if (d.grade === 'strong') strongDrills += 1;
    else if (d.grade === 'mixed') mixedDrills += 1;
    else offDrills += 1;

    const domain = d.domain || (d.street ? classifyDrillDomain({ street: d.street, spotType: d.spotType || d.spotId, heroPosition: d.position, toCall: d.toCall }) : null);
    if (domain && DOMAIN_META[domain]) {
      if (!domainEvents.has(domain)) domainEvents.set(domain, []);
      domainEvents.get(domain).push({ ...d, inRange, loss });
    }
  });

  const drillAccuracy = totalDrills ? round((wDrillInRange / wDrillTotal) * 100, 1) : null;
  const allTimeDrillAccuracy = totalDrills ? round((rawInRange / totalDrills) * 100, 1) : null;
  const avgEvLoss = totalDrills ? round(wDrillEvLoss / wDrillTotal, 2) : null;
  const allTimeAvgEvLoss = totalDrills ? round(rawEvLoss / totalDrills, 2) : null;

  // Per-domain recent vs historical performance (drives leak recovery & training-only strengths/leaks)
  const domainStats = new Map();
  for (const [domain, events] of domainEvents.entries()) {
    const count = events.length;
    let wSum = 0;
    let wHit = 0;
    let wLoss = 0;
    events.forEach((e, i) => {
      const w = recencyWeight(i, count, e.ts, nowMs);
      wSum += w;
      if (e.inRange) wHit += w;
      wLoss += e.loss * w;
    });
    const recentSlice = events.slice(-6);
    const recentHits = recentSlice.filter((e) => e.inRange).length;
    const recentAcc = round((recentHits / recentSlice.length) * 100, 1);
    const recentLoss = round(recentSlice.reduce((s, e) => s + e.loss, 0) / recentSlice.length, 2);
    const earlySlice = count >= 8 ? events.slice(0, count - 4) : [];
    const earlyAcc = earlySlice.length ? round((earlySlice.filter((e) => e.inRange).length / earlySlice.length) * 100, 1) : null;
    domainStats.set(domain, {
      domain,
      count,
      weightedAcc: round((wHit / wSum) * 100, 1),
      weightedLoss: round(wLoss / wSum, 2),
      recentCount: recentSlice.length,
      recentHits,
      recentAcc,
      recentLoss,
      earlyAcc,
    });
  }

  // Build prioritized Leaks, Strengths, and Resolved (Fixed) Leaks
  const rawLeaks = [];
  const strengths = [];
  const resolvedLeaks = [];

  const pushLeak = (leak) => rawLeaks.push(leak);
  const pushStrength = (strength) => strengths.push(strength);

  // 1. VPIP − PFR Gap / Limping
  if (statsById.gap.status === 'high') {
    const severity = gap >= 10 || limpCount >= 3 ? 'high' : 'medium';
    pushLeak({
      id: 'leak-vpip-pfr-gap',
      category: 'Preflop',
      severity,
      title: limpCount >= 2 ? 'Too Much Open-Limping & Passive Cold-Calling' : 'Wide VPIP–PFR Gap (Cold-Calling Too Often)',
      actual: `${gap} pp`,
      target: '0–5 pp',
      metricDetail: `Recency-weighted VPIP ${vpip}% vs. PFR ${pfr}%${limpCount ? ` (${limpCount} open-limps)` : ''}`,
      impact: 'Entering pots passively forfeits fold equity, lets the blinds realize free equity, and caps your range on later streets.',
      fix: 'Replace open-limps with a 2.5 BB raise or fold, and convert marginal cold-calls (like A5s, KJo) into 3-bets or disciplined folds.',
      spotId: 'preflop-co-open',
      spotLabel: 'Train Cutoff RFI',
      mode: 'preflop',
    });
  } else if (statsById.gap.status === 'strong') {
    pushStrength({
      id: 'str-gap',
      category: 'Preflop',
      title: 'Disciplined Raise-or-Fold Preflop Entry',
      actual: `${gap} pp gap`,
      target: '0–5 pp',
      detail: `VPIP (${vpip}%) and PFR (${pfr}%) track tightly together, keeping your range uncapped and aggressive.`,
    });
  }

  // 2. VPIP overall looseness/tightness
  if (statsById.vpip.status === 'high') {
    pushLeak({
      id: 'leak-vpip-high',
      category: 'Preflop',
      severity: vpip >= 34 ? 'high' : 'medium',
      title: 'Playing Too Loose Preflop (High VPIP)',
      actual: `${vpip}%`,
      target: '21–27%',
      metricDetail: `${rawVpip} of ${totalHands} hands entered voluntarily (recency-weighted ${vpip}%)`,
      impact: 'Dominated offsuit broadways and weak suited hands bleed EV to rake and tougher postflop reverse implied odds.',
      fix: 'Tighten early-position opens (UTG/HJ) and fold dominated offsuit hands facing opens out of position.',
      spotId: 'preflop-co-open',
      spotLabel: 'Train RFI Ranges',
      mode: 'preflop',
    });
  } else if (statsById.vpip.status === 'low') {
    pushLeak({
      id: 'leak-vpip-low',
      category: 'Preflop',
      severity: vpip <= 15 ? 'medium' : 'watch',
      title: 'Playing Too Tight in 6-Max (Low VPIP)',
      actual: `${vpip}%`,
      target: '21–27%',
      metricDetail: `${rawVpip} of ${totalHands} hands entered voluntarily (recency-weighted ${vpip}%)`,
      impact: 'Passing up profitable late-position opens and BB defends surrenders blinds faster than premiums can recover them.',
      fix: 'Widen CO/BTN opens with suited connectors and suited aces, and defend more suited hands in the BB.',
      spotId: 'preflop-bb-defense',
      spotLabel: 'Train BB Defense',
      mode: 'preflop',
    });
  } else if (statsById.vpip.status === 'strong') {
    pushStrength({
      id: 'str-vpip',
      category: 'Preflop',
      title: 'Well-Calibrated Hand Selection',
      actual: `${vpip}% VPIP`,
      target: '21–27%',
      detail: 'Your recency-weighted preflop participation sits squarely in the winning cash-game range.',
    });
  }

  // 3. 3-Bet frequency
  if (statsById.threeBet.status === 'low') {
    pushLeak({
      id: 'leak-3bet-low',
      category: 'Preflop',
      severity: threeBet <= 4 ? 'high' : 'medium',
      title: 'Under-3-Betting Facing Opens',
      actual: `${threeBet}%`,
      target: '7–11%',
      metricDetail: `${threeBetAttempt} of ${threeBetOpp} opportunities`,
      impact: 'Rarely 3-betting makes your reraises face-up (QQ+/AK) and lets opponents open wide with zero fear of pressure.',
      fix: 'Add suited wheel aces (A5s–A4s) and suited broadways on the BTN/CO as linear and blocker 3-bets.',
      spotId: 'preflop-btn-three-bet',
      spotLabel: 'Train BTN 3-Bet',
      mode: 'preflop',
    });
  } else if (statsById.threeBet.status === 'high') {
    pushLeak({
      id: 'leak-3bet-high',
      category: 'Preflop',
      severity: 'watch',
      title: 'Over-3-Betting Preflop',
      actual: `${threeBet}%`,
      target: '7–11%',
      metricDetail: `${threeBetAttempt} of ${threeBetOpp} opportunities`,
      impact: 'Excessive 3-betting inflates pots with weak equity and exposes you to profitable 4-bets.',
      fix: 'Trim low-playability offsuit bluffs and prioritize hands with strong blockers or postflop nut potential.',
      spotId: 'preflop-co-four-bet',
      spotLabel: 'Train 3-Bet / 4-Bet Pots',
      mode: 'preflop',
    });
  } else if (statsById.threeBet.status === 'strong') {
    pushStrength({
      id: 'str-3bet',
      category: 'Preflop',
      title: 'Balanced 3-Bet Pressure',
      actual: `${threeBet}% 3-Bet`,
      target: '7–11%',
      detail: 'You apply healthy preflop pressure that punishes wide opens while staying protected against 4-bets.',
    });
  }

  // 4. Big Blind Defense
  if (statsById.bbFold.status === 'high') {
    pushLeak({
      id: 'leak-bb-overfold',
      category: 'Blind Defense',
      severity: bbFoldPct >= 66 ? 'high' : 'medium',
      title: 'Over-Folding the Big Blind vs. Opens',
      actual: `${bbFoldPct}%`,
      target: '38–54%',
      metricDetail: `Folded ${bbFolded} of ${bbDefendOpp} BB defense spots`,
      impact: 'You already have 1 BB invested; folding >55% lets CO/BTN open any two cards for automatic profit.',
      fix: 'Defend suited gappers, suited kings/queens, and connected broadways against 2.5 BB late-position opens.',
      spotId: 'preflop-bb-defense',
      spotLabel: 'Train BB Defense',
      mode: 'preflop',
    });
  } else if (statsById.bbFold.status === 'low') {
    pushLeak({
      id: 'leak-bb-overcall',
      category: 'Blind Defense',
      severity: 'watch',
      title: 'Over-Defending the Big Blind Out of Position',
      actual: `${bbFoldPct}% fold`,
      target: '38–54%',
      metricDetail: `Folded ${bbFolded} of ${bbDefendOpp} BB defense spots`,
      impact: 'Defending dominated offsuit trash out of position creates tough multi-street realization losses.',
      fix: 'Fold weak unsuited hands (like K4o, Q6o, J5o) and shift your best blockers into 3-bets.',
      spotId: 'preflop-bb-defense',
      spotLabel: 'Train BB Defense',
      mode: 'preflop',
    });
  } else if (statsById.bbFold.status === 'strong') {
    pushStrength({
      id: 'str-bb',
      category: 'Blind Defense',
      title: 'Solid Big Blind Defense Frequency',
      actual: `${bbFoldPct}% BB fold`,
      target: '38–54%',
      detail: 'You defend enough combos to deny auto-profit steals without leaking chips with trash OOP.',
    });
  }

  // 5. Fold to 3-Bet
  if (statsById.foldTo3Bet.status === 'high') {
    pushLeak({
      id: 'leak-fold-3bet',
      category: 'Preflop',
      severity: foldTo3BetPct >= 72 ? 'high' : 'medium',
      title: 'Over-Folding to 3-Bets',
      actual: `${foldTo3BetPct}%`,
      target: '48–60%',
      metricDetail: `Folded ${foldTo3Bet} of ${foldTo3BetOpp} times facing a 3-bet`,
      impact: 'Observant opponents can 3-bet you relentlessly with weak blockers and print immediate profit.',
      fix: 'Continue with more suited broadways, medium pocket pairs in position, and balanced 4-bet bluffs like A5s.',
      spotId: 'preflop-co-four-bet',
      spotLabel: 'Train Facing 3-Bet',
      mode: 'preflop',
    });
  }

  // 6. Flop C-Bet
  if (statsById.cbetFlop.status === 'high') {
    pushLeak({
      id: 'leak-cbet-high',
      category: 'Postflop',
      severity: cbetFlop >= 80 ? 'high' : 'medium',
      title: 'Auto-C-Betting Too Many Flops',
      actual: `${cbetFlop}%`,
      target: '50–68%',
      metricDetail: `C-bet ${cbetAttempt} of ${cbetOpp} flop opportunities`,
      impact: 'Firing every flop—especially wet, connected boards—leaves your checking range unprotected and burns chips into check-raises.',
      fix: 'Check back medium showdown value and low-equity air on coordinated textures (like J-T-9); reserve high-frequency small bets for dry boards.',
      spotId: 'flop-wet-cbet',
      spotLabel: 'Train Wet Flop C-Bet',
      mode: 'postflop',
    });
  } else if (statsById.cbetFlop.status === 'low') {
    pushLeak({
      id: 'leak-cbet-low',
      category: 'Postflop',
      severity: 'medium',
      title: 'Under-C-Betting Advantageous Flops',
      actual: `${cbetFlop}%`,
      target: '50–68%',
      metricDetail: `C-bet ${cbetAttempt} of ${cbetOpp} flop opportunities`,
      impact: 'Checking back too often on dry high-card boards lets the Big Blind realize free equity with weak overcards and gutshots.',
      fix: 'Use a 33% pot range c-bet more aggressively on dry, static textures like Q-7-2 rainbow.',
      spotId: 'flop-dry-cbet',
      spotLabel: 'Train Dry Flop C-Bet',
      mode: 'postflop',
    });
  } else if (statsById.cbetFlop.status === 'strong') {
    pushStrength({
      id: 'str-cbet',
      category: 'Postflop',
      title: 'Selective Flop C-Betting',
      actual: `${cbetFlop}% C-Bet`,
      target: '50–68%',
      detail: 'Your flop continuation frequency balances pressure on good boards with check-backs on tough textures.',
    });
  }

  // 7. Fold to Flop C-Bet
  if (statsById.foldToCbet.status === 'high') {
    pushLeak({
      id: 'leak-fold-cbet',
      category: 'Postflop',
      severity: foldToCbetPct >= 62 ? 'high' : 'medium',
      title: 'Over-Folding Against Flop C-Bets',
      actual: `${foldToCbetPct}%`,
      target: '36–50%',
      metricDetail: `Folded ${foldToCbet} of ${foldToCbetOpp} times facing a c-bet`,
      impact: 'Fit-or-fold flop defense falls well below Minimum Defense Frequency (MDF), making small opponent c-bets instantly profitable.',
      fix: 'Continue wider vs. 33% bets with backdoor flush/straight draws, overcards, and bottom pairs.',
      spotId: 'turn-draw-probe',
      spotLabel: 'Train Postflop Defense',
      mode: 'postflop',
    });
  }

  // 8. WTSD
  if (statsById.wtsd.status === 'high') {
    pushLeak({
      id: 'leak-wtsd-high',
      category: 'Showdown',
      severity: wtsd >= 38 ? 'high' : 'medium',
      title: 'Calling Down Too Light (High WTSD)',
      actual: `${wtsd}%`,
      target: '25–31%',
      metricDetail: `Took ${wtsdCount} of ${sawFlopCount} flops to showdown${wsd != null ? ` · Won ${wsd}%` : ''}`,
      impact: 'Hero-calling polarized river bets with weak bluff-catchers is one of the fastest ways to lose winrate in cash games.',
      fix: 'Use pot odds and card removal (blockers) to pick your best bluff-catchers and fold hands that block villain’s missed draws.',
      spotId: 'river-bluff-catch',
      spotLabel: 'Train River Bluff-Catch',
      mode: 'postflop',
    });
  } else if (statsById.wtsd.status === 'low') {
    pushLeak({
      id: 'leak-wtsd-low',
      category: 'Showdown',
      severity: 'watch',
      title: 'Folding Too Often Before Showdown (Low WTSD)',
      actual: `${wtsd}%`,
      target: '25–31%',
      metricDetail: `Took ${wtsdCount} of ${sawFlopCount} flops to showdown`,
      impact: 'Giving up medium-strength pairs against turn and river barrels makes you easy to bluff off the best hand.',
      fix: 'Identify your top bluff-catchers by river texture and defend closer to MDF against polarized lines.',
      spotId: 'river-bluff-catch',
      spotLabel: 'Train River Defense',
      mode: 'postflop',
    });
  } else if (statsById.wtsd.status === 'strong') {
    pushStrength({
      id: 'str-wtsd',
      category: 'Showdown',
      title: 'Healthy Showdown Discipline',
      actual: `${wtsd}% WTSD`,
      target: '25–31%',
      detail: `Reaching showdown at ${wtsd}%${wsd != null ? ` (winning ${wsd}% at showdown)` : ''} shows balanced river calling thresholds.`,
    });
  }

  // 9. Postflop Aggression
  if (statsById.af.status === 'low') {
    pushLeak({
      id: 'leak-af-low',
      category: 'Postflop',
      severity: 'medium',
      title: 'Passive Postflop Play (Low Aggression)',
      actual: `${af}× AF`,
      target: '2.0–3.6×',
      metricDetail: `${betsRaises} bets/raises vs. ${calls} calls postflop`,
      impact: 'Calling instead of value-betting or semi-bluffing misses thin value and hands opponents free cards.',
      fix: 'Barrel turns that improve your range advantage (like Ace overcards) and extract thin value on safe rivers.',
      spotId: 'turn-overcard-barrel',
      spotLabel: 'Train Turn Barrels',
      mode: 'postflop',
    });
  } else if (statsById.af.status === 'strong') {
    pushStrength({
      id: 'str-af',
      category: 'Postflop',
      title: 'Controlled Postflop Aggression',
      actual: `${af}× AF`,
      target: '2.0–3.6×',
      detail: 'Good balance of value bets, barrels, and disciplined calls across postflop streets.',
    });
  }

  // 10. Positional check: UTG looseness & BTN strength (requires >= PROFILE_MIN_SAMPLES.positionSeat hands in that seat)
  const utg = positions.find((p) => p.position === 'UTG');
  if (utg && utg.hands >= PROFILE_MIN_SAMPLES.positionSeat && utg.vpip != null && utg.vpip > 24) {
    const utgCi = wilsonBounds(utg.vpip, utg.hands, 1.645);
    if (utgCi.low > 19) {
      pushLeak({
        id: 'leak-utg-wide',
        category: 'Position',
        severity: 'medium',
        title: 'Opening Too Wide Under the Gun (UTG)',
        actual: `${utg.vpip}% VPIP`,
        target: '14–19%',
        metricDetail: `${utg.hands} UTG hands (${utg.netBB >= 0 ? '+' : ''}${utg.netBB} BB)`,
        impact: 'With multiple players behind, loose UTG opens face frequent 3-bets and play postflop out of position.',
        fix: 'Stick to strong pairs, suited broadways, and AQo+ from UTG; save suited connectors for CO and BTN.',
        spotId: 'preflop-co-open',
        spotLabel: 'Compare UTG vs. BTN',
        mode: 'preflop',
      });
    }
  }

  const btn = positions.find((p) => p.position === 'BTN');
  if (btn && btn.hands >= PROFILE_MIN_SAMPLES.positionSeat && btn.netBB > 2) {
    pushStrength({
      id: 'str-btn',
      category: 'Position',
      title: 'Profitable Button Pressure',
      actual: `+${btn.netBB} BB`,
      target: 'Positive EV',
      detail: `Winning ${btn.bbPer100} BB/100 across ${btn.hands} Button hands (VPIP ${btn.vpip ?? 0}%, PFR ${btn.pfr ?? 0}%).`,
    });
  }

  // 11. Re-evaluate historical leaks against recent training-room evidence (Leak Recovery!)
  const leaks = [];
  for (const leak of rawLeaks) {
    const domains = LEAK_TO_DOMAINS[leak.id] || [];
    const matching = domains.map((d) => domainStats.get(d)).filter(Boolean);
    const totalRecent = matching.reduce((s, m) => s + m.recentCount, 0);
    const totalRecentHits = matching.reduce((s, m) => s + m.recentHits, 0);
    const avgRecentLoss = matching.length
      ? round(matching.reduce((s, m) => s + m.recentLoss * m.recentCount, 0) / Math.max(1, totalRecent), 2)
      : null;
    const recentRate = totalRecent > 0 ? round((totalRecentHits / totalRecent) * 100, 1) : null;

    if (totalRecent >= 4 && recentRate >= 75 && (avgRecentLoss == null || avgRecentLoss <= 0.35)) {
      resolvedLeaks.push({
        id: `fixed-${leak.id}`,
        category: leak.category,
        title: leak.title,
        previousActual: leak.actual,
        target: leak.target,
        evidence: `Recent ${totalRecentHits}/${totalRecent} training decisions on target (${recentRate}% · ${avgRecentLoss} BB avg loss).`,
      });
      pushStrength({
        id: `resolved-${leak.id}`,
        category: leak.category,
        badge: 'Fixed',
        title: `Fixed: ${leak.title}`,
        actual: `${recentRate}% recent`,
        target: leak.target,
        detail: `Previously flagged at ${leak.actual}. Recent ${totalRecentHits}/${totalRecent} training decisions are in-range — leak cleared.`,
      });
    } else if (totalRecent >= 3 && recentRate >= 55) {
      leaks.push({
        ...leak,
        severity: downgradeSeverity(leak.severity),
        statusBadge: 'Improving',
        metricDetail: `${leak.metricDetail} · Improving (${totalRecentHits}/${totalRecent} recent training picks on target)`,
      });
    } else {
      leaks.push(leak);
    }
  }

  // Also detect stat-level recoveries where all-time stat was a leak but recency-weighted stat is now strong!
  for (const stat of statList) {
    if (stat.status === 'strong' && stat.allTime != null && stat.sample >= stat.minSample) {
      const wasOff = stat.allTime < stat.min || stat.allTime > stat.max;
      if (wasOff) {
        resolvedLeaks.push({
          id: `fixed-stat-${stat.id}`,
          category: 'Trend',
          title: `${stat.label} back in optimal band`,
          previousActual: `${stat.allTime}${stat.unit}`,
          target: `${stat.min}–${stat.max}${stat.unit}`,
          evidence: `Moved from ${stat.allTime}${stat.unit} all-time to ${stat.value}${stat.unit} recently.`,
        });
      }
    }
  }

  // 12. Continuous Training-Room Domain Strengths, Weaknesses & Fixed Early Leaks
  const activeLeakDomains = new Set(leaks.flatMap((l) => LEAK_TO_DOMAINS[l.id] || []));
  for (const [domain, ds] of domainStats.entries()) {
    const meta = DOMAIN_META[domain];
    if (!meta || ds.count < PROFILE_MIN_SAMPLES.drillDomain) continue;

    // Early training leak that has since been fixed in recent training decisions!
    if (ds.earlyAcc != null && ds.earlyAcc < 55 && ds.recentCount >= 4 && ds.recentAcc >= 75) {
      resolvedLeaks.push({
        id: `fixed-drill-${domain}`,
        category: meta.category,
        title: meta.label,
        previousActual: `${ds.earlyAcc}% early`,
        target: '75%+',
        evidence: `Improved from ${ds.earlyAcc}% early accuracy to ${ds.recentAcc}% across your last ${ds.recentCount} decisions.`,
      });
      pushStrength({
        id: `str-fixed-${domain}`,
        category: meta.category,
        badge: 'Fixed',
        title: `Improved: ${meta.label}`,
        actual: `${ds.recentAcc}% recent`,
        target: '75%+',
        detail: `Rebounded from ${ds.earlyAcc}% in earlier sessions to ${ds.recentHits}/${ds.recentCount} on target recently.`,
      });
    } else if (ds.weightedAcc >= 75) {
      pushStrength({
        id: `str-domain-${domain}`,
        category: meta.category,
        title: `Strong ${meta.label}`,
        actual: `${ds.weightedAcc}% in-range`,
        target: '75%+',
        detail: `${ds.count} training decisions (${ds.weightedLoss} BB recency-weighted EV loss).`,
      });
    } else if (ds.weightedAcc < 58 && !activeLeakDomains.has(domain)) {
      leaks.push({
        id: `leak-domain-${domain}`,
        category: meta.category,
        severity: ds.weightedAcc < 40 || ds.weightedLoss >= 0.8 ? 'high' : 'medium',
        title: `Training Leak: ${meta.label}`,
        actual: `${ds.weightedAcc}% in-range`,
        target: '75%+',
        metricDetail: `${ds.count} room decisions · ${ds.weightedLoss} BB avg EV loss (recency-weighted)`,
        impact: `Repeated off-strategy picks in ${meta.label.toLowerCase()} are costing ~${ds.weightedLoss} BB per decision.`,
        fix: meta.fix,
        spotId: meta.spotId,
        spotLabel: meta.spotLabel,
        mode: meta.mode,
      });
    }
  }

  const drillByRoom = ['preflop', 'postflop', 'hand'].map((room) => {
    const items = drillHistory.filter((d) => d.mode === room);
    let wS = 0; let wHit = 0; let wEv = 0;
    items.forEach((d, idx) => {
      const w = recencyWeight(idx, items.length, d.ts, nowMs);
      wS += w;
      if (d.grade !== 'off') wHit += w;
      wEv += Math.abs(d.evLoss || 0) * w;
    });
    return {
      mode: room,
      count: items.length,
      accuracy: items.length ? round((wHit / wS) * 100, 1) : null,
      avgEvLoss: items.length ? round(wEv / wS, 2) : null,
    };
  });

  if (totalDrills >= PROFILE_MIN_SAMPLES.drillOverall && !strengths.some((s) => s.id.startsWith('str-domain-'))) {
    if (drillAccuracy != null && drillAccuracy >= 75) {
      pushStrength({
        id: 'str-drills',
        category: 'Training Rooms',
        title: 'High RangeLab Drill Accuracy',
        actual: `${drillAccuracy}% in-range`,
        target: '75%+',
        detail: `${strongDrills} core and ${mixedDrills} mixed choices across ${totalDrills} decisions (recency-weighted EV loss ${avgEvLoss} BB).`,
      });
    } else if (offDrills >= 3 && drillAccuracy != null && drillAccuracy < 62 && !leaks.some((l) => l.id.startsWith('leak-domain-'))) {
      const worstRoom = [...drillByRoom].filter((r) => r.count > 0).sort((a, b) => (a.accuracy ?? 100) - (b.accuracy ?? 100))[0];
      leaks.push({
        id: 'leak-drills',
        category: 'Training Rooms',
        severity: 'medium',
        title: `Off-Strategy Picks in ${worstRoom ? worstRoom.mode.toUpperCase() : 'Training'} Room`,
        actual: `${drillAccuracy}% in-range`,
        target: '75%+',
        metricDetail: `${offDrills} off-strategy picks across ${totalDrills} decisions (${avgEvLoss} BB avg loss)`,
        impact: 'Picking 0% frequency lines indicates intuition is pulling opposite to equity realization, pot odds, or range advantage.',
        fix: 'Before acting, check the bidirectional forces (+ / −) and what flips the lead in the Why panel.',
        spotId: worstRoom?.mode === 'preflop' ? 'preflop-bb-defense' : 'flop-dry-cbet',
        spotLabel: 'Resume Targeted Drill',
        mode: worstRoom?.mode || 'postflop',
      });
    }
  }

  // Sort leaks by severity (high → medium → watch)
  const severityOrder = { high: 0, medium: 1, watch: 2 };
  leaks.sort((a, b) => (severityOrder[a.severity] ?? 3) - (severityOrder[b.severity] ?? 3));

  // Notable hands (biggest losses + biggest wins for review)
  const biggestLosses = [...hands].filter((h) => h.netBB < -2).sort((a, b) => a.netBB - b.netBB).slice(0, 5);
  const biggestWins = [...hands].filter((h) => h.netBB > 3).sort((a, b) => b.netBB - a.netBB).slice(0, 3);
  const notableHands = [...biggestLosses, ...biggestWins];

  // Unified Recency-Weighted Player Rating (0–100) + Trend vs All-Time Unweighted Rating
  const computeRating = (drillAcc, drillLoss, statScoreList) => {
    const parts = [];
    if (drillAcc != null && totalDrills >= 1) {
      const evScore = Math.max(20, Math.min(100, 100 - (drillLoss || 0) * 35));
      const drillScore = drillAcc * 0.65 + evScore * 0.35;
      parts.push({ score: drillScore, weight: Math.min(1, totalDrills / 8) * 1.15 });
    }
    if (statScoreList.length) {
      const avgStat = statScoreList.reduce((s, v) => s + v, 0) / statScoreList.length;
      parts.push({ score: avgStat, weight: Math.min(1, totalHands / 20) });
    }
    if (!parts.length) return null;
    const sumW = parts.reduce((s, p) => s + p.weight, 0);
    return Math.max(15, Math.min(99, Math.round(parts.reduce((s, p) => s + p.score * p.weight, 0) / sumW)));
  };

  // Playstyle Unlock Progress: explicitly gates ratings & shows exact remaining hands per category
  const totalActivity = totalHands + totalDrills;
  const ratingTarget = PROFILE_MIN_SAMPLES.playstyleRating;
  const ratingUnlocked = totalActivity >= ratingTarget;
  const unlockCategories = [
    { id: 'preflop', label: 'Preflop habits (VPIP / PFR)', current: totalHands, target: STAT_BENCHMARKS.vpip.minSample, unit: 'hands', mode: 'preflop', cta: 'Play Preflop' },
    { id: 'threebet', label: '3-Betting spots', current: threeBetOpp, target: STAT_BENCHMARKS.threeBet.minSample, unit: 'spots', mode: 'preflop', cta: 'Play Preflop' },
    { id: 'blind', label: 'Big Blind defense', current: bbDefendOpp, target: STAT_BENCHMARKS.bbFold.minSample, unit: 'BB spots', mode: 'preflop', cta: 'Play Preflop' },
    { id: 'cbet', label: 'Flop C-Bet & defense', current: Math.max(cbetOpp, foldToCbetOpp), target: STAT_BENCHMARKS.cbetFlop.minSample, unit: 'flop spots', mode: 'postflop', cta: 'Play Postflop' },
    { id: 'showdown', label: 'Showdown & aggression', current: sawFlopCount, target: STAT_BENCHMARKS.wtsd.minSample, unit: 'seen flops', mode: 'hand', cta: 'Play Full Hand' },
    { id: 'drills', label: 'Training decision accuracy', current: totalDrills, target: PROFILE_MIN_SAMPLES.drillOverall, unit: 'decisions', mode: 'postflop', cta: 'Start Drills' },
  ].map((cat) => ({
    ...cat,
    unlocked: cat.current >= cat.target,
    remaining: Math.max(0, cat.target - cat.current),
    pct: Math.min(100, Math.round((cat.current / cat.target) * 100)),
  }));
  const unlockedCategories = unlockCategories.filter((c) => c.unlocked).length;
  const nextMilestone = [...unlockCategories]
    .filter((c) => !c.unlocked)
    .sort((a, b) => (b.pct - a.pct) || (a.remaining - b.remaining))[0] ?? null;

  const recentStatScores = statList.map(statAlignmentScore).filter((v) => v != null);
  const allTimeStatScores = statList
    .map((s) => statAlignmentScore({ ...s, value: s.allTime, status: classifyStat(s.allTime, s.sample, s) }))
    .filter((v) => v != null);

  const rating = ratingUnlocked ? computeRating(drillAccuracy, avgEvLoss, recentStatScores) : null;
  const allTimeRating = ratingUnlocked ? computeRating(allTimeDrillAccuracy, allTimeAvgEvLoss, allTimeStatScores) : null;
  const ratingDelta = rating != null && allTimeRating != null ? rating - allTimeRating : 0;
  const ratingTrend = rating == null
    ? 'none'
    : ratingDelta >= 2
      ? 'up'
      : ratingDelta <= -2
        ? 'down'
        : 'steady';

  return {
    totals: {
      hands: totalHands,
      netBB,
      bbPer100,
      healthScore: rating,
      rating,
      allTimeRating,
      ratingDelta,
      ratingTrend,
      ratingUnlocked,
      fixedCount: resolvedLeaks.length,
      sites: [...siteMap.entries()].map(([name, count]) => ({ name, count })),
    },
    unlockProgress: {
      totalActivity,
      ratingTarget,
      ratingRemaining: Math.max(0, ratingTarget - totalActivity),
      ratingPct: Math.min(100, Math.round((totalActivity / ratingTarget) * 100)),
      ratingUnlocked,
      unlockedCategories,
      totalCategories: unlockCategories.length,
      categories: unlockCategories,
      nextMilestone,
    },
    stats: statList,
    positions,
    leaks,
    strengths,
    resolvedLeaks,
    notableHands,
    drillSummary: {
      total: totalDrills,
      strong: strongDrills,
      mixed: mixedDrills,
      off: offDrills,
      accuracy: totalDrills >= PROFILE_MIN_SAMPLES.drillOverall ? drillAccuracy : null,
      rawAccuracy: drillAccuracy,
      allTimeAccuracy: allTimeDrillAccuracy,
      avgEvLoss,
      byRoom: drillByRoom,
    },
  };
}
