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
      return { user: { id: accountId, name: user.user_metadata?.full_name || user.email }, preferences: row?.preferences ?? {} };
    },
    async signInEmail(email, href) {
      const { auth } = await loadClient();
      dataFrom(await auth.signInWithOtp({ email, options: { emailRedirectTo: accountReturnUrl(href) } }));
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
    async saveDailyHandle(handle) {
      const db = await accountDatabase();
      return dataFrom(await db.rpc('rangelab_save_daily_handle', { expected_account: accountId, next_handle: handle }));
    },
  };
}
