import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createWorker } from '../worker/index.js';
import { HAND_HISTORY_IMPORT_VERSION, parseHandHistory } from '../src/hand-history.js';

const worker = createWorker();
const origin = 'https://rangelab.example';
const migration = readFileSync(new URL('../drizzle/0000_accounts.sql', import.meta.url), 'utf8');
const roomMigration = readFileSync(new URL('../drizzle/0001_import_file_rooms.sql', import.meta.url), 'utf8');
const sample = readFileSync(new URL('../data/sample-hands/sample-6max-session.txt', import.meta.url), 'utf8');
const fixture = parseHandHistory(sample).hands[0];
const importedHand = (id, changes = {}) => ({ ...fixture, id, source: 'import', importVersion: 2, ...changes });
const file = { name: 'session.txt', count: 1, site: 'PokerStars' };

function requestWithDatabase(t, beforeRoomMigration = () => {}) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(migration);
  beforeRoomMigration(db);
  db.exec(roomMigration);
  const DB = {
    prepare(sql) {
      const statement = db.prepare(sql);
      return {
        bind(...params) {
          return {
            first: () => statement.get(...params),
            all: () => ({ results: statement.all(...params) }),
            run: () => ({ meta: statement.run(...params) }),
          };
        },
      };
    },
    async batch(statements) {
      db.exec('BEGIN');
      try {
        const results = statements.map(statement => statement.run());
        db.exec('COMMIT');
        return results;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
  return async (path, { user, method = 'GET', body, headers = {} } = {}) => {
    const response = await worker.fetch(new Request(origin + path, {
      method,
      headers: {
        ...(user && { 'oai-authenticated-user-id': user }),
        ...(method !== 'GET' && { Origin: origin }),
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...headers,
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    }), { DB });
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
    return [response.status, await response.json()];
  };
}

test('identifies only signed-in accounts and merges independent preference updates', async t => {
  const request = requestWithDatabase(t);
  const path = '/api/account';
  assert.deepEqual(await request(path), [200, { user: null, preferences: {} }]);
  assert.deepEqual(await request(path, { method: 'POST' }), [200, { user: null, preferences: {} }]);
  assert.equal((await request(path, { method: 'PUT', body: { preferences: {} } }))[0], 401);
  const alice = { user: 'alice' };
  const bob = { user: 'bob' };
  const initial = { skillLevel: 'new', source: 'pokernow' };
  const update = { basicsCompleted: true, onboardingCompleted: true };
  assert.deepEqual(await request(path, { ...alice, method: 'PUT', body: { preferences: initial } }), [200, { preferences: initial }]);
  assert.deepEqual(await request(path, { ...alice, method: 'PUT', body: { preferences: update } }), [200, { preferences: { ...initial, ...update } }]);
  assert.deepEqual(await request(path, { ...alice, headers: {
    'oai-authenticated-user-full-name': 'Pr%C3%A9nom',
    'oai-authenticated-user-full-name-encoding': 'percent-encoded-utf-8',
  } }), [200, { user: { id: 'alice', name: 'Prénom' }, preferences: { ...initial, ...update } }]);
  assert.deepEqual((await request(path, bob))[1].preferences, {});
  assert.equal((await request(path, { ...alice, method: 'PUT', body: { preferences: { skillLevel: 'alien' } } }))[0], 400);
  const sources = ['pokernow', 'ggpoker', 'live'];
  assert.deepEqual(await request(path, { ...alice, method: 'PUT', body: { preferences: { sources } } }), [200, { preferences: { ...initial, ...update, sources } }]);
  for (const invalid of [['none', 'live'], ['ggpoker', 'ggpoker'], ['unknown'], 'pokerstars']) {
    assert.equal((await request(path, { ...alice, method: 'PUT', body: { preferences: { sources: invalid } } }))[0], 400);
  }
});

test('keeps old file labels and deduplicates imports by room when names and hand IDs overlap', async t => {
  const request = requestWithDatabase(t, (db) => {
    db.prepare('INSERT INTO profile_import_files (account_id, name, count, site) VALUES (?, ?, ?, ?)')
      .run('alice', file.name, file.count, file.site);
  });
  const path = '/api/hands';
  const common = { user: 'alice' };
  const first = importedHand('same-id');
  const second = importedHand('same-id', { site: 'GGPoker', heroName: 'Another name' });
  const secondFile = { ...file, site: second.site };
  assert.deepEqual((await request(path, common))[1].files, [file]);
  const body = { hands: [first, second], files: [file, secondFile] };
  assert.deepEqual(await request(path, { ...common, method: 'POST', body }), [200, { count: 2 }]);
  assert.deepEqual(await request(path, { ...common, method: 'POST', body }), [200, { count: 0 }]);
  assert.deepEqual((await request(path, common))[1], { hands: [first, second], files: [secondFile, file], nextCursor: null });
});

test('saving and deleting imported hands are account-scoped even when site IDs match', async t => {
  const request = requestWithDatabase(t);
  const path = '/api/hands';
  const save = (user, body) => request(path, { user, method: 'POST', body });
  const hand = importedHand('hand-1');
  const otherHand = importedHand('hand-1', { netBB: 100 });
  const otherFile = { ...file, count: 2 };
  assert.equal((await request(path))[0], 401);
  assert.equal((await save(null, { hands: [hand] }))[0], 401);
  assert.deepEqual(await save('alice', { hands: [hand] }), [200, { count: 1 }]);
  assert.deepEqual(await save('alice', { hands: [], files: [file] }), [200, { count: 0 }]);
  assert.deepEqual(await save('alice', { hands: [hand], files: [file] }), [200, { count: 0 }]);
  assert.deepEqual(await save('alice', { hands: [{ ...hand, importVersion: 1, netBB: 1000 }] }), [200, { count: 0 }]);
  assert.deepEqual(await save('bob', { hands: [otherHand], files: [otherFile] }), [200, { count: 1 }]);
  assert.deepEqual((await request(path, { user: 'alice' }))[1], { hands: [hand], files: [file], nextCursor: null });
  assert.deepEqual((await request(path + '/list', { user: 'alice', method: 'POST' }))[1], { hands: [hand], files: [file], nextCursor: null });
  assert.deepEqual((await request(path, { user: 'bob' }))[1], { hands: [otherHand], files: [otherFile], nextCursor: null });
  const changed = { ...hand, importVersion: 3, netBB: -20 };
  assert.deepEqual(await save('alice', { hands: [changed] }), [200, { count: 1 }]);
  assert.deepEqual((await request(path, { user: 'alice' }))[1].hands, [changed]);
  assert.deepEqual(await request(path, { user: 'alice', method: 'DELETE' }), [200, { count: 1 }]);
  assert.deepEqual((await request(path, { user: 'alice' }))[1], { hands: [], files: [], nextCursor: null });
  assert.deepEqual((await request(path, { user: 'bob' }))[1], { hands: [otherHand], files: [otherFile], nextCursor: null });
});

test('paginates in account-local insertion order through retried upload batches', async t => {
  const request = requestWithDatabase(t);
  const path = '/api/hands';
  const hands = Array.from({ length: 205 }, (_, i) => importedHand('hand-' + i));
  const save = (user, records) => request(path, { user, method: 'POST', body: { hands: records } });
  for (let start = 0; start < hands.length; start += 50) {
    const batch = hands.slice(start, start + 50);
    assert.deepEqual(await save('bob', batch), [200, { count: batch.length }]);
    assert.deepEqual(await save('alice', batch), [200, { count: batch.length }]);
    assert.deepEqual(await save('alice', batch), [200, { count: 0 }]);
  }
  const first = (await request(path, { user: 'alice' }))[1];
  assert.equal(first.nextCursor, '200');
  assert.deepEqual(first.hands, hands.slice(0, 200));
  assert.deepEqual(first.files, []);
  const last = (await request(path + '?cursor=' + first.nextCursor, { user: 'alice' }))[1];
  assert.deepEqual(last, { hands: hands.slice(200), nextCursor: null });
  assert.equal((await request(path + '?cursor=bad', { user: 'alice' }))[0], 400);
});

test('preserves full-ring positions and PokerNow hands with hidden or partially revealed cards', async t => {
  const request = requestWithDatabase(t);
  const pokerNowEvents = [
    '-- starting hand #1 (id: fixture-cardless) (dealer: "Alice @ a1") --',
    'Player stacks: #1 "Alice @ a1" (100) | #2 "Bob @ b1" (100)',
    '"Alice @ a1" posts a small blind of 0.5',
    '"Bob @ b1" posts a big blind of 1',
    '"Alice @ a1" folds',
    'Uncalled bet of 0.5 returned to "Bob @ b1"',
    '"Bob @ b1" collected 1 from pot',
    '-- ending hand #1 --',
  ];
  function parsePokerNow(events) {
    const csv = ['entry', ...events.map(line => '"' + line.replaceAll('"', '""') + '"')].join('\r\n');
    const parsed = parseHandHistory(csv, { heroName: 'Alice' });
    assert.equal(parsed.skipped, 0);
    assert.equal(parsed.hands.length, 1);
    const { legacyId, ...hand } = parsed.hands[0];
    return { ...hand, source: 'import', importVersion: HAND_HISTORY_IMPORT_VERSION };
  }

  const cardless = parsePokerNow(pokerNowEvents);
  const revealedEvents = [...pokerNowEvents];
  revealedEvents[0] = revealedEvents[0].replace('fixture-cardless', 'fixture-reveal');
  revealedEvents.splice(5, 0, '"Alice @ a1" shows a Ah.');
  const partlyRevealed = parsePokerNow(revealedEvents);
  assert.deepEqual(cardless.heroCards, []);
  assert.deepEqual(partlyRevealed.heroCards, ['Ah']);
  const hands = [
    importedHand('full-ring-1', { players: 9, heroPosition: 'UTG+1', opponentPosition: 'LJ' }),
    importedHand('full-ring-2', { players: 10, heroPosition: 'MP', opponentPosition: 'UTG+2' }),
    cardless,
    partlyRevealed,
  ];
  assert.deepEqual(await request('/api/hands', { user: 'alice', method: 'POST', body: { hands } }), [200, { count: 4 }]);
  assert.deepEqual((await request('/api/hands', { user: 'alice' }))[1].hands, hands);
});

test('rejects raw logs, malformed or unsupported imports, cross-origin writes, and stale sessions', async t => {
  const request = requestWithDatabase(t);
  const path = '/api/hands';
  const hand = importedHand('valid-hand');
  const post = { user: 'alice', method: 'POST' };
  const save = (body, headers) => request(path, { ...post, body, headers });
  const invalid = [
    { hands: [], raw: 'Dealt to Player [As Ad]' },
    { hands: [hand, { ...hand, id: 'other', raw: 'Dealt to Player [As Ad]' }] },
    { hands: [hand, { ...hand, id: 'other', heroCards: ['As', 'As'] }] },
    { hands: [hand, { ...hand, id: 'other', heroCards: [] }] },
    { hands: [hand, { ...hand, id: 'other', site: 'Unsupported site' }] },
    { hands: [hand, { ...hand, id: 'other', source: 'sample' }] },
    { hands: [hand, { ...hand, id: 'train-0-1', site: 'RangeLab Training', source: 'training' }] },
    { hands: [hand], files: [{ ...file, text: 'Session contents' }] },
    { hands: [hand], files: [{ ...file, site: 'Unrecognized data' }] },
    { hands: [hand], files: [{ ...file, count: -1 }] },
    { hands: [] },
  ];
  for (const body of invalid) assert.equal((await save(body))[0], 400);
  assert.equal((await save('unparsed text', { 'Content-Type': 'text/plain' }))[0], 415);
  assert.equal((await save({ hands: [hand] }, { Origin: 'https://different.example' }))[0], 403);
  assert.equal((await save({ hands: [hand] }, { 'X-RangeLab-Account': 'bob' }))[0], 409);
  assert.equal((await request(path, { user: 'alice', method: 'DELETE', headers: { 'X-RangeLab-Account': 'bob' } }))[0], 409);
  assert.equal((await request(path, { user: 'alice', headers: { 'X-RangeLab-Account': 'bob' } }))[0], 409);
  assert.equal((await request('/api/account', { user: 'alice', headers: { 'X-RangeLab-Account': 'bob' } }))[0], 200);
  assert.equal((await save({ hands: Array.from({ length: 76 }, () => hand) }))[0], 413);
  assert.deepEqual((await request(path, { user: 'alice' }))[1], { hands: [], files: [], nextCursor: null });
  assert.deepEqual(await save({ hands: [hand] }, { 'X-RangeLab-Account': 'alice' }), [200, { count: 1 }]);
});
