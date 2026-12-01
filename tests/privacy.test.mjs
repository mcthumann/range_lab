import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { contentSecurityPolicy, enforcePrivacyPolicy, privacyNoteHtml } from '../src/privacy.js';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('index.html ships the same Content-Security-Policy as privacy.js, limited to its own site', async () => {
  const html = await read('index.html');
  const meta = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
  assert.ok(meta, 'index.html must carry a CSP meta tag');
  assert.equal(meta[1], contentSecurityPolicy({ provider: 'sites' }));
  assert.ok(html.indexOf('Content-Security-Policy') < html.indexOf('<script'), 'the policy must come before any script');
  assert.match(meta[1], /connect-src 'self';/);
  assert.match(meta[1], /form-action 'none'/);
});

test('a Supabase build only adds its own account origin to connect-src', () => {
  const policy = contentSecurityPolicy({ provider: 'supabase', url: 'https://abc.supabase.co' });
  assert.match(policy, /connect-src 'self' https:\/\/abc\.supabase\.co;/);
  assert.match(privacyNoteHtml({ provider: 'supabase', url: 'https://abc.supabase.co' }), /never your hands/);
});

test('the policy is added to <head> when a host wrapper dropped the static tag', () => {
  const added = [];
  const doc = {
    head: { querySelector: () => null, prepend: (node) => added.push(node) },
    createElement: () => ({}),
  };
  assert.equal(enforcePrivacyPolicy(doc, { provider: 'guest' }), true);
  assert.equal(added[0].httpEquiv, 'Content-Security-Policy');
  assert.match(added[0].content, /connect-src 'self'/);
});

test('the import note promises privacy and tells players how to check it', () => {
  const html = privacyNoteHtml({ provider: 'guest' });
  assert.match(html, /never leave this device/);
  assert.match(html, /airplane mode/);
  assert.match(html, /Network tab/);
  assert.doesNotMatch(html, /account service/);
});

test('no client code can send imported hands anywhere', async () => {
  const sources = await Promise.all((await readdir(new URL('src/', root))).filter((f) => f.endsWith('.js'))
    .map(async (f) => [f, await read(`src/${f}`)]));
  for (const [file, text] of sources) {
    assert.doesNotMatch(text, /\b(loadHands|saveHands|clearHands)\b/, `${file} still has an account hand-sync method`);
    assert.doesNotMatch(text, /sendBeacon|new WebSocket|XMLHttpRequest|EventSource/, `${file} opens an unexpected channel`);
  }
  const app = sources.find(([f]) => f === 'app.js')[1];
  assert.doesNotMatch(app, /createCoachingProvider|coachEndpoint/, 'app.js must not use a remote coaching endpoint');
  assert.match(app, /^import '\.\/privacy\.js';$/m, 'app.js must load the privacy policy');
});
