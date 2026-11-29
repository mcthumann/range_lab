const sourceChoices = new Set(['pokerstars', 'ggpoker', 'acr', 'ignition', '888poker', 'partypoker', 'pokernow', 'live', 'none']);
const preferencesSchema = {
  skillLevel: new Set(['new', 'learning', 'regular']),
  source: sourceChoices,
  sources: sourceChoices,
  onboardingCompleted: null,
  basicsCompleted: null,
};

const importSites = new Set(['PokerStars', 'GGPoker', 'ACR / WPN', 'Ignition / Bovada', '888poker', 'PartyPoker', 'PokerNow', 'Standard']);
const positions = new Set(['UTG', 'UTG+1', 'UTG+2', 'MP', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB', null]);
const streets = new Set(['preflop', 'flop', 'turn', 'river']);
const practiceSpots = new Set(['btn-open', 'bb-v-btn', 'flop-cbet', 'river-bet']);
const statKeys = new Set([
  'tournament', 'vpip', 'pfr', 'limp', 'rfiOpp', 'rfiAttempt', 'threeBetOpp', 'threeBetAttempt',
  'foldTo3BetOpp', 'foldTo3Bet', 'bbDefendOpp', 'bbFolded', 'sawFlop', 'cbetOpp', 'cbetAttempt',
  'foldToCbetOpp', 'foldToCbet', 'turnBarrelOpp', 'turnBarrelAttempt', 'wtsd', 'wsdWon',
]);
const amountKeys = new Set(['potBB', 'heroStartStackBB', 'effectiveStackBB', 'netBB']);
const countKeys = new Set(['postflopBetsRaises', 'postflopCalls', 'importVersion']);
const fields = new Set([
  'id', 'site', 'source', 'heroName', 'players', 'bb', 'heroPosition', 'opponentPosition',
  'heroCards', 'board', 'streetReached', 'practiceSpots', ...statKeys, ...amountKeys, ...countKeys,
]);
const maxBatch = 75;
const maxBodyBytes = 256 * 1024;
const handPageSize = 200;
const privateHeaders = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function objectLike(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function boundedText(value, maxLength) {
  return typeof value === 'string' && value.trim().length > 0
    && value.length <= maxLength && !/[\u0000-\u001f\u007f]/.test(value);
}

function validatePreferences(value) {
  if (!objectLike(value) || Object.keys(value).some(key => !Object.hasOwn(preferencesSchema, key))) {
    throw new ApiError(400, 'Invalid account preferences.');
  }
  for (const [key, setting] of Object.entries(value)) {
    const choices = preferencesSchema[key];
    const valid = key === 'sources'
      ? Array.isArray(setting) && setting.length < sourceChoices.size && new Set(setting).size === setting.length
        && setting.every(source => sourceChoices.has(source)) && (!setting.includes('none') || setting.length === 1)
      : choices ? choices.has(setting) : typeof setting === 'boolean';
    if (!valid) {
      throw new ApiError(400, 'Invalid account preference.');
    }
  }
  return value;
}

function validateHand(hand) {
  if (!objectLike(hand) || Object.keys(hand).some(key => !fields.has(key))) return false;
  const { id, site, source, heroName, players, bb, heroPosition, opponentPosition, heroCards, board, streetReached, netBB } = hand;
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id) || !importSites.has(site)
    || (source !== undefined && source !== 'import') || !boundedText(heroName, 128)
    || !Number.isInteger(players) || players < 2 || players > 10 || !Number.isFinite(bb) || bb <= 0
    || !positions.has(heroPosition) || !positions.has(opponentPosition) || !streets.has(streetReached)
    || !Number.isFinite(netBB)) return false;
  if (!Array.isArray(heroCards) || (site === 'PokerNow' ? heroCards.length > 2 : heroCards.length !== 2)
    || !Array.isArray(board) || board.length > 5) return false;
  const cards = [...heroCards, ...board];
  if (cards.some(card => typeof card !== 'string' || !/^[AKQJT98765432][shdc]$/.test(card))
    || new Set(cards).size !== cards.length) return false;
  if (hand.practiceSpots !== undefined && (!Array.isArray(hand.practiceSpots)
    || hand.practiceSpots.length > practiceSpots.size || hand.practiceSpots.some(spot => !practiceSpots.has(spot)))) return false;
  for (const [key, value] of Object.entries(hand)) {
    if (statKeys.has(key) && typeof value !== 'boolean') return false;
    if (amountKeys.has(key) && !(Number.isFinite(value) && (key === 'netBB' || value >= 0))) return false;
    if (countKeys.has(key) && !(Number.isSafeInteger(value) && value >= 0)) return false;
  }
  return true;
}

function validateFile(file) {
  return objectLike(file) && Object.keys(file).length === 3
    && boundedText(file.name, 255) && !file.name.includes('/') && !file.name.includes('\\')
    && Number.isSafeInteger(file.count) && file.count > 0 && importSites.has(file.site);
}

function identity(request) {
  const id = request.headers.get('oai-authenticated-user-id');
  if (!boundedText(id, 256)) return null;
  let name = request.headers.get('oai-authenticated-user-full-name');
  if (name && request.headers.get('oai-authenticated-user-full-name-encoding') === 'percent-encoded-utf-8') {
    try { name = decodeURIComponent(name); } catch { name = null; }
  }
  const email = request.headers.get('oai-authenticated-user-email');
  return { id, name: name || email || 'RangeLab player' };
}

async function readJson(request) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new ApiError(415, 'Expected parsed data as application/json.');
  }
  if (Number(request.headers.get('Content-Length')) > maxBodyBytes) {
    throw new ApiError(413, 'Import batch is too large.');
  }
  if (!request.body) throw new ApiError(400, 'Missing request data.');
  const reader = request.body.getReader();
  const body = new Uint8Array(maxBodyBytes);
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.byteLength > maxBodyBytes) {
      await reader.cancel();
      throw new ApiError(413, 'Import batch is too large.');
    }
    body.set(value, size);
    size += value.byteLength;
  }
  try {
    const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body.subarray(0, size)));
    if (objectLike(parsed)) return parsed;
  } catch {
    // Invalid text and invalid JSON are both invalid request data.
  }
  throw new ApiError(400, 'Invalid request data.');
}

function json(data, status = 200, headers = {}) {
  return Response.json(data, { status, headers: { ...privateHeaders, ...headers } });
}

function methodNotAllowed(methods) {
  return json({ error: 'Method not allowed.' }, 405, { Allow: methods });
}

async function handleAccount(request, db, user) {
  if (request.method !== 'PUT') {
    if (!user) return json({ user: null, preferences: {} });
    const row = await db.prepare('SELECT preferences FROM profile_accounts WHERE account_id = ?')
      .bind(user.id).first();
    return json({ user, preferences: row ? JSON.parse(row.preferences) : {} });
  }
  const body = await readJson(request);
  if (Object.keys(body).length !== 1) throw new ApiError(400, 'Expected account preferences.');
  const preferences = validatePreferences(body.preferences);
  const row = await db.prepare(`
    INSERT INTO profile_accounts (account_id, preferences)
    VALUES (?, ?)
    ON CONFLICT (account_id) DO UPDATE SET preferences = json_patch(profile_accounts.preferences, excluded.preferences)
    RETURNING preferences
  `).bind(user.id, JSON.stringify(preferences)).first();
  return json({ preferences: JSON.parse(row.preferences) });
}

async function listHands(db, id, url) {
  const cursor = url.searchParams.get('cursor');
  if (cursor !== null && (!/^\d+$/.test(cursor) || !Number.isSafeInteger(Number(cursor)))) {
    throw new ApiError(400, 'Invalid hand history cursor.');
  }
  const { results } = await db.prepare(`
    SELECT sequence, record
    FROM profile_hands
    WHERE account_id = ? AND sequence > ?
    ORDER BY sequence
    LIMIT ?
  `).bind(id, Number(cursor), handPageSize + 1).all();
  const page = results.slice(0, handPageSize);
  const response = {
    hands: page.map(row => JSON.parse(row.record)),
    nextCursor: results.length > handPageSize ? String(page.at(-1).sequence) : null,
  };
  if (cursor === null) {
    const files = await db.prepare(`
      SELECT name, count, site
      FROM profile_import_files
      WHERE account_id = ?
      ORDER BY name, site
    `).bind(id).all();
    response.files = files.results;
  }
  return json(response);
}

async function saveHands(request, db, id) {
  const { hands, files = [], ...unknown } = await readJson(request);
  if (Object.keys(unknown).length || !Array.isArray(hands) || !Array.isArray(files)
    || (!hands.length && !files.length)) throw new ApiError(400, 'Expected a batch of parsed hands or import files.');
  if (hands.length > maxBatch || files.length > maxBatch) throw new ApiError(413, 'Import batch is too large.');
  if (!hands.every(validateHand) || !files.every(validateFile)) {
    throw new ApiError(400, 'Invalid parsed hand or import file.');
  }

  // Each JSON input expands into rows in a single SQLite statement. A D1 batch
  // commits both sets of records together without a query per imported hand.
  const statements = [];
  if (hands.length) statements.push(db.prepare(`
    INSERT INTO profile_hands (account_id, sequence, site, hand_id, import_version, record)
    SELECT ?, coalesce((SELECT max(sequence) FROM profile_hands WHERE account_id = ?), 0) + key + 1,
      value ->> 'site', value ->> 'id', coalesce(value ->> 'importVersion', 0), json(value)
    FROM json_each(?)
    WHERE true
    ON CONFLICT (account_id, site, hand_id) DO UPDATE SET
      import_version = excluded.import_version,
      record = excluded.record
    WHERE excluded.import_version >= profile_hands.import_version AND excluded.record <> profile_hands.record
  `).bind(id, id, JSON.stringify(hands)));
  if (files.length) statements.push(db.prepare(`
    INSERT INTO profile_import_files (account_id, name, count, site)
    SELECT ?, value ->> 'name', value ->> 'count', value ->> 'site'
    FROM json_each(?)
    WHERE true
    ON CONFLICT (account_id, site, name) DO UPDATE SET count = excluded.count
  `).bind(id, JSON.stringify(files)));

  const changes = await db.batch(statements);
  return json({ count: hands.length ? changes[0].meta.changes : 0 });
}

async function handleHands(request, db, user, url) {
  if (request.method === 'GET') return listHands(db, user.id, url);
  if (request.method === 'POST') return saveHands(request, db, user.id);
  const [deleted] = await db.batch([
    db.prepare('DELETE FROM profile_hands WHERE account_id = ?').bind(user.id),
    db.prepare('DELETE FROM profile_import_files WHERE account_id = ?').bind(user.id),
  ]);
  return json({ count: deleted.meta.changes });
}

async function handleApi(request, env, url) {
  const account = url.pathname === '/api/account';
  const hands = url.pathname === '/api/hands';
  const handList = url.pathname === '/api/hands/list';
  if (!account && !hands && !handList) return json({ error: 'Endpoint not found.' }, 404);
  const methods = account ? ['GET', 'POST', 'PUT'] : handList ? ['POST'] : ['GET', 'POST', 'DELETE'];
  if (!methods.includes(request.method)) return methodNotAllowed(methods.join(', '));

  const user = identity(request);
  const identify = account && request.method !== 'PUT';
  if (!user && identify) return handleAccount(request, env.DB, user);
  if (!user) return json({ error: 'Sign in to access your saved hand history.' }, 401);
  const expectedAccount = request.headers.get('X-RangeLab-Account');
  if (!identify && expectedAccount !== null && expectedAccount !== user.id) {
    return json({ error: 'The active account changed. Reload to continue.' }, 409);
  }
  if (!env.DB) return json({ error: 'Account storage is unavailable.' }, 503);
  if (request.method !== 'GET' && (request.headers.get('Origin') !== url.origin
    || request.headers.get('Sec-Fetch-Site') === 'cross-site')) {
    return json({ error: 'Request must come from this site.' }, 403);
  }
  try {
    if (handList) return await listHands(env.DB, user.id, url);
    return await (account ? handleAccount(request, env.DB, user) : handleHands(request, env.DB, user, url));
  } catch (error) {
    if (error instanceof ApiError) return json({ error: error.message }, error.status);
    return json({ error: 'Account storage is temporarily unavailable.' }, 503);
  }
}

function serveAsset(request, path, assets) {
  if (!['GET', 'HEAD'].includes(request.method)) return methodNotAllowed('GET, HEAD');
  const asset = assets[path === '/' ? '/index.html' : path];
  if (!asset) return new Response('Not found', { status: 404 });
  const [contentType, encoded] = asset;
  let body;
  if (request.method === 'GET') {
    const decoded = atob(encoded);
    body = new Uint8Array(decoded.length);
    for (let i = 0; i < decoded.length; i += 1) body[i] = decoded.charCodeAt(i);
  }
  return new Response(body, {
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export function createWorker(assets = Object.create(null)) {
  return {
    fetch(request, env = {}) {
      const url = new URL(request.url);
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return handleApi(request, env, url);
      return serveAsset(request, url.pathname, assets);
    },
  };
}
