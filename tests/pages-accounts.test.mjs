import assert from 'node:assert/strict';
import test from 'node:test';
import { pagesAccountConfig } from '../scripts/pages-accounts.mjs';
import { createSupabaseAccountClient } from '../src/supabase-account.js';
import { renderAccountPanel } from '../src/onboarding.js';

const url = 'https://rangelab-example.supabase.co';
const key = 'sb_publishable_example';
const env = { RANGELAB_SUPABASE_URL: url, RANGELAB_SUPABASE_PUBLISHABLE_KEY: key };

test('Pages builds as a standalone guest site and only embeds publishable Supabase keys', () => {
  assert.deepEqual(pagesAccountConfig({}), { provider: 'guest' });
  assert.deepEqual(pagesAccountConfig({ ...env, RANGELAB_ACCOUNTS_ENABLED: 'false' }), { provider: 'guest' });
  assert.deepEqual(pagesAccountConfig(env), { provider: 'supabase', url, key, email: true, google: false });
  assert.throws(() => pagesAccountConfig({ RANGELAB_SUPABASE_URL: url }), /sb_publishable_/);
  assert.throws(() => pagesAccountConfig({ ...env, RANGELAB_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_example' }), /sb_publishable_/);
  assert.throws(() => pagesAccountConfig({ ...env, RANGELAB_SUPABASE_URL: `${url}/extra` }), /HTTPS project URL/);
  assert.throws(() => pagesAccountConfig({ ...env, RANGELAB_EMAIL_SIGN_IN: 'false' }), /sign-in method/);
});

test('standalone sign-in uses the Pages project path for email and Google callbacks', async () => {
  const calls = [];
  const db = { auth: {
    getSession: async () => ({ data: { session: null } }),
    signInWithOtp: async (options) => { calls.push(['email', options]); return {}; },
    signInWithOAuth: async (options) => { calls.push(['google', options]); return {}; },
  } };
  const config = pagesAccountConfig({ ...env, RANGELAB_GOOGLE_SIGN_IN: 'true' });
  const client = createSupabaseAccountClient(config, async () => (project, publishableKey, options) => {
    assert.equal(project, url);
    assert.equal(publishableKey, key);
    assert.equal(options.auth.flowType, 'pkce');
    return db;
  });
  const origin = 'https://mcthumann.github.io/range_lab/';
  assert.deepEqual(await client.getAccount(), { user: null, preferences: {} });
  await client.signInEmail('reader@example.com', `${origin}?room=hand`);
  await client.signInGoogle(`${origin}index.html?room=preflop`);
  assert.deepEqual(calls, [
    ['email', { email: 'reader@example.com', options: { emailRedirectTo: `${origin}?room=profile` } }],
    ['google', { provider: 'google', options: { redirectTo: `${origin}?room=profile` } }],
  ]);
});

test('an old tab cannot send another account its pending preference updates', async () => {
  let accountId = 'alice';
  const profile = {
    select: () => profile,
    eq: (column, id) => { assert.equal(column, 'account_id'); assert.equal(id, 'alice'); return profile; },
    maybeSingle: async () => ({ data: { preferences: { skillLevel: 'new' } } }),
  };
  const db = {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: accountId } } } }),
      getUser: async () => ({ data: { user: { id: accountId, email: 'reader@example.com' } } }),
    },
    from: () => profile,
    rpc: async (method, body) => {
      assert.equal(method, 'rangelab_save_preferences');
      assert.equal(body.expected_account, 'alice');
      return { data: body.changes };
    },
  };
  const client = createSupabaseAccountClient(pagesAccountConfig(env), async () => () => db);
  assert.equal((await client.getAccount()).user.id, 'alice');
  assert.deepEqual(await client.savePreferences({ skillLevel: 'regular' }), { preferences: { skillLevel: 'regular' } });
  accountId = 'bob';
  await assert.rejects(client.savePreferences({ skillLevel: 'regular' }), /active account changed/);
});

test('public sign-in offers only the enabled methods', () => {
  const base = { status: 'ready', user: null, provider: 'supabase', authOpen: true };
  const email = renderAccountPanel({ account: { ...base, email: true } });
  assert.match(email, /Send sign-in link/);
  assert.doesNotMatch(email, /Continue with Google|ChatGPT/);
  const google = renderAccountPanel({ account: { ...base, google: true } });
  assert.match(google, /Continue with Google/);
  assert.doesNotMatch(google, /Send sign-in link|ChatGPT/);
});
