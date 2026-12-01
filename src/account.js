import { accountConfig } from './account-config.js';
import { createSupabaseAccountClient } from './supabase-account.js';

// Accounts sync settings only. Hand histories never leave the device (see privacy.js),
// so this client has no way to send or read them.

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
  };
}
