// Settings for the App Store build (node scripts/build.mjs --ios). See docs/IOS.md and docs/PRIVACY.md.
import { execFileSync } from 'node:child_process';
import { pagesAccountConfig } from './pages-accounts.mjs';

// The iOS app is a guest build: it has no account service, so its Content-Security-Policy is
// connect-src 'self' and the app can only read its own bundled files. Accounts stay off until
// RangeLab can delete an account from inside the app, which App Store Review Guideline
// 5.1.1(v) requires of any app that lets people create one.
export function iosAccountConfig(env) {
  if (env.RANGELAB_IOS_ACCOUNTS !== 'true') return { provider: 'guest' };
  if (env.RANGELAB_IOS_ACCOUNT_DELETION !== 'true') {
    throw new Error('App Store apps that create accounts must let people delete them in the app. '
      + 'Add in-app account deletion, then set RANGELAB_IOS_ACCOUNT_DELETION=true.');
  }
  const config = pagesAccountConfig(env);
  if (config.provider !== 'supabase') throw new Error('Set the Supabase URL and publishable key to turn on iOS accounts.');
  // Guideline 4.8: an app offering Google sign-in must also offer Sign in with Apple.
  if (config.google) throw new Error('Google sign-in needs Sign in with Apple on iOS. Leave RANGELAB_GOOGLE_SIGN_IN off.');
  return config;
}

// The iOS app ships without the AGPL-3.0 postflop-solver, whose license terms conflict with
// App Store distribution. Heads-up turn and river spots use precomputed packs and estimates.
export function iosBuildFeatures() {
  return `// Written by scripts/build.mjs --ios. See src/build-features.js.\nexport const buildFeatures = ${JSON.stringify({ liveSolver: false })};\n`;
}

// The commit the app was built from. It is written into index.html (meta rangelab-build), so anyone
// can unpack the App Store app and compare its files with a build of that exact commit.
export function iosRelease(cwd) {
  try {
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim();
    const dirty = execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd, encoding: 'utf8' }).trim();
    return dirty ? `${head}-modified` : head;
  } catch {
    return 'development';
  }
}
