const BATCH_SIZE = 50;
const PAGE_SIZE = 200;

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
    async loadHands() {
      const db = await accountDatabase();
      const hands = [];
      const files = [];
      let cursor = 0;
      let page;
      do {
        page = dataFrom(await db.from('rangelab_hands').select('sequence, record').eq('account_id', accountId)
          .gt('sequence', cursor).order('sequence').limit(PAGE_SIZE));
        hands.push(...page.map(({ record }) => record));
        cursor = page.at(-1)?.sequence ?? cursor;
      } while (page.length === PAGE_SIZE);
      do {
        page = dataFrom(await db.from('rangelab_import_files').select('name, count, site').eq('account_id', accountId)
          .order('name').order('site').range(files.length, files.length + PAGE_SIZE - 1));
        files.push(...page);
      } while (page.length === PAGE_SIZE);
      return { hands, files };
    },
    async saveHands(hands, files) {
      const db = await accountDatabase();
      for (let start = 0; start < hands.length; start += BATCH_SIZE) {
        dataFrom(await db.rpc('rangelab_save_imports', { expected_account: accountId, hands: hands.slice(start, start + BATCH_SIZE), files: [] }));
      }
      for (let start = 0; start < files.length; start += BATCH_SIZE) {
        dataFrom(await db.rpc('rangelab_save_imports', { expected_account: accountId, hands: [], files: files.slice(start, start + BATCH_SIZE) }));
      }
    },
    async clearHands() {
      const db = await accountDatabase();
      dataFrom(await db.rpc('rangelab_clear_history', { expected_account: accountId }));
    },
  };
}
