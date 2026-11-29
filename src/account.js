import { accountConfig } from './account-config.js';
import { createSupabaseAccountClient } from './supabase-account.js';

const BATCH_SIZE = 50;

export function accountLink(action, returnTo = '/?room=profile') {
  return `/${action}-with-chatgpt?return_to=${encodeURIComponent(returnTo)}`;
}

export function createAccountClient(fetcher = globalThis.fetch) {
  if (accountConfig.provider === 'supabase') return createSupabaseAccountClient(accountConfig);
  if (accountConfig.provider === 'guest') {
    return { provider: 'guest', getAccount: async () => ({ user: null, preferences: {} }) };
  }
  let accountId;

  async function request(path, { method = 'POST', data, identify = false } = {}) {
    const response = await fetcher(`/api/${path}`, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        ...(accountId && !identify ? { 'X-RangeLab-Account': accountId } : {}),
        ...(data === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(data === undefined ? {} : { body: JSON.stringify(data) }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
      throw new Error(`Account request failed (${response.status})`);
    }
    return response.json();
  }

  return {
    provider: 'sites',
    async getAccount() {
      // Older installed service workers can still intercept and cache GETs during an upgrade.
      const account = await request('account', { identify: true });
      accountId = account.user?.id;
      return account;
    },
    savePreferences: (preferences) => request('account', { method: 'PUT', data: { preferences } }),
    async loadHands() {
      const hands = [];
      let files = [];
      let cursor;
      do {
        const page = await request(cursor ? `hands/list?cursor=${encodeURIComponent(cursor)}` : 'hands/list');
        hands.push(...page.hands);
        if (!cursor) files = page.files ?? [];
        if (cursor && cursor === page.nextCursor) throw new Error('Could not advance hand history');
        cursor = page.nextCursor;
      } while (cursor);
      return { hands, files };
    },
    async saveHands(hands, files) {
      for (let start = 0; start < hands.length; start += BATCH_SIZE) {
        await request('hands', { method: 'POST', data: { hands: hands.slice(start, start + BATCH_SIZE) } });
      }
      // Write file labels only after their records are stored. Repeating either operation is safe.
      for (let start = 0; start < files.length; start += BATCH_SIZE) {
        await request('hands', { method: 'POST', data: { hands: [], files: files.slice(start, start + BATCH_SIZE) } });
      }
    },
    clearHands: () => request('hands', { method: 'DELETE' }),
  };
}
