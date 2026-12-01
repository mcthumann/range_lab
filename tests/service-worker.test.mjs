import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const script = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
const scope = 'https://example.test/range_lab/';

function worker({ addAll = async () => {}, match = async () => undefined } = {}) {
  const events = new Map();
  let activated = false;
  const self = {
    registration: { scope },
    location: new URL(scope),
    addEventListener: (type, handler) => events.set(type, handler),
    skipWaiting: () => { activated = true; },
  };
  runInNewContext(script, {
    self, URL, Request, Response,
    caches: { open: async () => ({ addAll, match }) },
    fetch: async () => { throw new Error('Offline'); },
  });
  return { events, activated: () => activated };
}

test('a release precaches fresh assets before replacing the active worker', async () => {
  const failed = worker({ addAll: async (requests) => {
    assert.ok(requests.every((request) => request.cache === 'reload' && request.url.startsWith(scope)));
    throw new Error('Missing asset');
  } });
  let installation;
  failed.events.get('install')({ waitUntil: (result) => { installation = result; } });
  await assert.rejects(installation, /Missing asset/);
  assert.equal(failed.activated(), false);

  const ready = worker();
  ready.events.get('install')({ waitUntil: (result) => { installation = result; } });
  await installation;
  assert.equal(ready.activated(), true);
});

test('offline navigation uses the cached shell and missing modules receive a fetch error', async () => {
  const { events } = worker({ match: async (url) => url === './index.html' ? new Response('RangeLab shell') : undefined });
  let result;
  const request = (path, mode) => events.get('fetch')({
    request: { method: 'GET', url: scope + path, mode },
    respondWith: (promise) => { result = promise; },
  });
  request('?room=preflop', 'navigate');
  assert.equal(await (await result).text(), 'RangeLab shell');
  request('src/app.js', 'cors');
  assert.equal((await result).type, 'error');
});
