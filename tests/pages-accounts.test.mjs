import assert from 'node:assert/strict';
import test from 'node:test';
import { pagesAccountConfig } from '../scripts/pages-accounts.mjs';
import { accountErrorMessage, createSupabaseAccountClient, loginEmailFor } from '../src/supabase-account.js';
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

test('accounts are a username and password, mapped to an address that never receives mail', async () => {
  assert.equal(loginEmailFor('RiverShark'), 'rivershark@players.rangelab.invalid');
  assert.equal(loginEmailFor(' Reader@Example.com '), 'reader@example.com');
  const calls = [];
  const db = {
    auth: {
      getSession: async () => ({ data: { session: null } }),
      signUp: async (options) => { calls.push(['signup', options]); return { data: { user: { id: 'u1', identities: [{}] }, session: {} } }; },
      signInWithPassword: async (options) => { calls.push(['signin', options]); return { data: {} }; },
      signInWithOAuth: async (options) => { calls.push(['google', options]); return {}; },
    },
    rpc: async (method, body) => { calls.push([method, body]); return { data: body.next_handle }; },
  };
  const config = pagesAccountConfig({ ...env, RANGELAB_GOOGLE_SIGN_IN: 'true' });
  const client = createSupabaseAccountClient(config, async () => (project, publishableKey, options) => {
    assert.equal(project, url);
    assert.equal(publishableKey, key);
    assert.equal(options.auth.flowType, 'pkce');
    return db;
  });
  const origin = 'https://mcthumann.github.io/range_lab/';
  assert.deepEqual(await client.getAccount(), { user: null, preferences: {} });
  await client.signUp('RiverShark', 'long-enough');
  await client.signInPassword('rivershark', 'long-enough');
  await client.signInGoogle(`${origin}index.html?room=preflop`);
  await assert.rejects(client.signUp('no', 'long-enough'), /3–20 letters/);
  assert.deepEqual(calls, [
    ['signup', { email: 'rivershark@players.rangelab.invalid', password: 'long-enough', options: { data: { username: 'RiverShark' } } }],
    ['rangelab_save_daily_handle', { expected_account: 'u1', next_handle: 'RiverShark' }],
    ['signin', { email: 'rivershark@players.rangelab.invalid', password: 'long-enough' }],
    ['google', { provider: 'google', options: { redirectTo: `${origin}?room=profile` } }],
  ]);
});

test('account errors read as plain advice', () => {
  assert.match(accountErrorMessage({ code: 'user_already_exists', message: 'User already registered' }, 'signup'), /username is taken/);
  assert.match(accountErrorMessage({ code: 'invalid_credentials', message: 'Invalid login credentials' }), /don’t match/);
  assert.match(accountErrorMessage({ message: 'Password should be at least 8 characters' }, 'signup'), /8 characters/);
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

test('signed-out players see create-account and sign-in forms, signed-in players see their name', () => {
  const base = { status: 'ready', user: null, provider: 'supabase', email: true };
  const signup = renderAccountPanel({ account: base });
  assert.match(signup, /Create your RangeLab account/);
  assert.match(signup, /autocomplete="new-password"/);
  assert.doesNotMatch(signup, /Continue with Google|ChatGPT|sign-in link/);
  const signin = renderAccountPanel({ account: { ...base, authMode: 'signin', google: true } });
  assert.match(signin, /Username or email/);
  assert.match(signin, /autocomplete="current-password"/);
  assert.match(signin, /Continue with Google/);
  const signedIn = renderAccountPanel({ account: { ...base, user: { id: 'u1', name: 'RiverShark', username: 'RiverShark' } } });
  assert.match(signedIn, /RiverShark/);
  assert.match(signedIn, /Change password/);
  assert.match(signedIn, /Sign out/);
});
