import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { contentSecurityPolicy } from '../src/privacy.js';

const sdkUrl = 'https://registry.npmjs.org/@supabase/supabase-js/-/supabase-js-2.119.2.tgz';
const sdkIntegrity = '4HvF4G2DwdqjmwPBpz9RHnXWfdK0wSkw4yBhxe64CdeF8gdxsTF9WZuHFuNWtQnHllq71ZDyAghr4Q8nC0m/NA==';

export function pagesAccountConfig(env) {
  if (env.RANGELAB_ACCOUNTS_ENABLED === 'false') return { provider: 'guest' };
  const url = env.RANGELAB_SUPABASE_URL?.trim();
  const key = env.RANGELAB_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url && !key) return { provider: 'guest' };
  const origin = URL.canParse(url) ? new URL(url) : null;
  if (!origin || origin.protocol !== 'https:' || origin.username || origin.password
    || origin.pathname !== '/' || origin.search || origin.hash || !/^sb_publishable_[\w-]+$/.test(key || '')) {
    throw new Error('Set the Supabase HTTPS project URL and its sb_publishable_ key in the Pages variables.');
  }
  const email = env.RANGELAB_EMAIL_SIGN_IN !== 'false';
  const google = env.RANGELAB_GOOGLE_SIGN_IN === 'true';
  if (!email && !google) throw new Error('Enable an account sign-in method for this Pages build.');
  return { provider: 'supabase', url: origin.origin, key, email, google };
}

export async function writePagesAccounts(dist, config) {
  if (config.provider === 'supabase') {
    const response = await fetch(sdkUrl, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`Supabase client download failed (${response.status}).`);
    const archive = Buffer.from(await response.arrayBuffer());
    if (createHash('sha512').update(archive).digest('base64') !== sdkIntegrity) {
      throw new Error('Supabase client failed its npm integrity check.');
    }
    const vendor = new URL('src/vendor/', dist);
    await mkdir(vendor, { recursive: true });
    for (const [entry, filename] of [['dist/umd/supabase.js', 'supabase.js'], ['LICENSE', 'supabase-LICENSE']]) {
      const content = execFileSync('tar', ['-xOzf', '-', `package/${entry}`], { input: archive });
      await writeFile(new URL(filename, vendor), content);
    }
  }
  await writeFile(new URL('src/account-config.js', dist), `export const accountConfig = ${JSON.stringify(config)};\n`);
  // Keep the page's Content-Security-Policy in step with the account service this build uses.
  const indexUrl = new URL('index.html', dist);
  const index = await readFile(indexUrl, 'utf8');
  const policy = /(<meta http-equiv="Content-Security-Policy" content=")[^"]*(")/;
  if (!policy.test(index)) throw new Error('index.html is missing its Content-Security-Policy.');
  await writeFile(indexUrl, index.replace(policy, `$1${contentSecurityPolicy(config)}$2`));
}
