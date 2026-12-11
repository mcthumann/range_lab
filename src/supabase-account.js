// Accounts sync settings only. Hand histories never leave the device (see privacy.js).

export function accountReturnUrl(href) {
  return new URL('./?room=profile', href).href;
}

function loadSupabaseSdk() {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = new URL('./vendor/supabase.js', import.meta.url).href;
    script.onload = () => {
      const createClient = globalThis.supabase?.createClient;
      if (createClient) resolve(createClient);
      else reject(new Error('Account sign-in could not load.'));
    };
    script.onerror = () => reject(new Error('Account sign-in could not load.'));
    document.head.append(script);
  });
}

// RangeLab accounts are a username and a password. Supabase password sign-in needs an email-shaped
// login, so each username maps to a private address that never receives mail.
export const USERNAME_PATTERN = /^[A-Za-z0-9_-]{3,20}$/;
// A reserved .invalid domain, so no real mailbox can ever receive these addresses.
const USERNAME_DOMAIN = 'players.rangelab.invalid';

export function loginEmailFor(login) {
  const value = String(login || '').trim();
  if (value.includes('@')) return value.toLowerCase();
  return `${value.toLowerCase()}@${USERNAME_DOMAIN}`;
}

export function accountErrorMessage(error, action = 'signin') {
  const text = `${error?.code || ''} ${error?.message || ''}`.toLowerCase();
  if (/already.*registered|already exists|user_already_exists/.test(text)) return 'That username is taken. Try another one.';
  if (/invalid.*credentials|invalid login/.test(text)) return 'That username and password don’t match.';
  if (/email.*not.*confirmed/.test(text)) return 'This account still needs its email confirmed before it can sign in.';
  if (/weak|password.*(short|least|characters)/.test(text)) return 'Use a password with at least 8 characters.';
  if (/rate|too many/.test(text)) return 'Too many attempts. Wait a minute and try again.';
  if (/signups? not allowed|signup.*disabled/.test(text)) return 'New accounts are switched off right now.';
  if (action === 'signup') return 'Your account could not be created. Try again.';
  if (action === 'password') return 'Your password could not be changed. Try again.';
  return 'Could not sign in. Try again.';
}

function dataFrom({ data, error }) {
  if (error) throw error;
  return data;
}

export function createSupabaseAccountClient(config, makeClient = loadSupabaseSdk) {
  let loadingClient;
  let accountId;

  function loadClient() {
    loadingClient ??= makeClient().then((createClient) => createClient(config.url, config.key, {
      auth: { flowType: 'pkce' },
      global: {
        fetch: (input, init = {}) => fetch(input, {
          ...init, cache: 'no-store', signal: init.signal ?? AbortSignal.timeout(10000),
        }),
      },
    })).catch((error) => { loadingClient = undefined; throw error; });
    return loadingClient;
  }

  async function accountDatabase() {
    const db = await loadClient();
    const { session } = dataFrom(await db.auth.getSession());
    if (!accountId || session?.user.id !== accountId) throw new Error('Your active account changed. Reload to continue.');
    return db;
  }

  return {
    provider: 'supabase',
    email: config.email,
    google: config.google,
    async getAccount() {
      const db = await loadClient();
      const { session } = dataFrom(await db.auth.getSession());
      if (!session) return { user: null, preferences: {} };
      const { user } = dataFrom(await db.auth.getUser());
      accountId = user.id;
      const row = dataFrom(await db.from('rangelab_profiles').select('preferences').eq('account_id', accountId).maybeSingle());
      const username = user.user_metadata?.username || '';
      return {
        user: { id: accountId, name: username || user.user_metadata?.full_name || user.email, username, email: username ? '' : user.email },
        preferences: row?.preferences ?? {},
      };
    },
    async signUp(username, password) {
      const name = String(username || '').trim();
      if (!USERNAME_PATTERN.test(name)) throw new Error('Use 3–20 letters, numbers, hyphens or underscores.');
      const db = await loadClient();
      const result = dataFrom(await db.auth.signUp({ email: loginEmailFor(name), password, options: { data: { username: name } } }));
      // Supabase hides a taken address behind a user with no identities when confirmation is on.
      if (result.user && Array.isArray(result.user.identities) && !result.user.identities.length) {
        throw new Error('User already registered');
      }
      if (!result.session) throw new Error('Email not confirmed');
      // Use the username as the Daily leaderboard name from the start. A failure here is not fatal.
      try { await db.rpc('rangelab_save_daily_handle', { expected_account: result.user.id, next_handle: name }); } catch { /* keep going */ }
    },
    async signInPassword(login, password) {
      const { auth } = await loadClient();
      dataFrom(await auth.signInWithPassword({ email: loginEmailFor(login), password }));
    },
    async changePassword(password) {
      const db = await accountDatabase();
      dataFrom(await db.auth.updateUser({ password }));
    },
    async signInGoogle(href) {
      const { auth } = await loadClient();
      dataFrom(await auth.signInWithOAuth({ provider: 'google', options: { redirectTo: accountReturnUrl(href) } }));
    },
    async signOut() {
      const { auth } = await loadClient();
      dataFrom(await auth.signOut({ scope: 'local' }));
    },
    async savePreferences(preferences) {
      const db = await accountDatabase();
      const saved = dataFrom(await db.rpc('rangelab_save_preferences', { expected_account: accountId, changes: preferences }));
      return { preferences: saved };
    },
    async submitDailyRun(run) {
      const db = await accountDatabase();
      dataFrom(await db.rpc('rangelab_submit_daily', {
        expected_account: accountId,
        p_date: run.date,
        p_points: run.totalPoints,
        p_ev_loss: run.totalEvLoss,
        p_sizing_best: run.sizingBest,
        p_sizing_count: run.sizingCount,
        p_elapsed_ms: run.elapsedMs,
        p_emojis: run.emojis,
      }));
    },
    async loadDailyLeaderboard(date) {
      const db = await accountDatabase();
      return dataFrom(await db.rpc('rangelab_daily_leaderboard', { p_date: date }));
    },
    async submitStreak(kind, best) {
      const db = await accountDatabase();
      return dataFrom(await db.rpc('rangelab_submit_streak', { expected_account: accountId, p_kind: kind, p_best: best }));
    },
    async loadStreakLeaderboard(kind) {
      const db = await accountDatabase();
      return dataFrom(await db.rpc('rangelab_streak_leaderboard', { p_kind: kind }));
    },
    async saveDailyHandle(handle) {
      const db = await accountDatabase();
      return dataFrom(await db.rpc('rangelab_save_daily_handle', { expected_account: accountId, next_handle: handle }));
    },
  };
}
