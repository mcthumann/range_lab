// The App Store app keeps every hand on the device. These checks fail the build if a change to the
// iOS wrapper or the iOS build could let the app load remote code or send data anywhere.
// What each check proves is explained in docs/PRIVACY.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import { iosAccountConfig } from '../scripts/ios-config.mjs';
import { contentSecurityPolicy } from '../src/privacy.js';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('the app loads only the files bundled inside it, never a website', async () => {
  const config = JSON.parse(await read('capacitor.config.json'));
  assert.equal(config.webDir, 'dist-ios');
  assert.equal(config.server?.url, undefined, 'server.url would load live code from the internet');
  assert.equal(config.server?.allowNavigation, undefined, 'the web view may not navigate to other sites');
  // CapacitorHttp would route fetch() through native code, around the page's Content-Security-Policy.
  assert.equal(config.plugins?.CapacitorHttp?.enabled, false);
  assert.equal(config.plugins?.CapacitorCookies?.enabled, false);
});

test('the iOS app installs no native plugins that could reach the network', async () => {
  const pkg = JSON.parse(await read('package.json'));
  const all = { ...pkg.dependencies, ...pkg.devDependencies };
  assert.deepEqual(Object.keys(all).filter((name) => name.startsWith('@capacitor/')).sort(),
    ['@capacitor/cli', '@capacitor/core', '@capacitor/ios']);
  assert.equal(Object.keys(pkg.dependencies ?? {}).length, 0, 'the app itself has no runtime dependencies');
  const spm = await read('ios/App/CapApp-SPM/Package.swift');
  assert.deepEqual([...spm.matchAll(/\.package\(name: "([^"]+)"/g)].map((m) => m[1]), ['capacitor-ios']);
});

test('the iOS build has no account service unless in-app deletion exists', () => {
  assert.deepEqual(iosAccountConfig({}), { provider: 'guest' });
  const supabase = {
    RANGELAB_IOS_ACCOUNTS: 'true',
    RANGELAB_SUPABASE_URL: 'https://abc.supabase.co',
    RANGELAB_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
  };
  assert.throws(() => iosAccountConfig(supabase), /delete them in the app/);
  assert.throws(() => iosAccountConfig({ ...supabase, RANGELAB_IOS_ACCOUNT_DELETION: 'true', RANGELAB_GOOGLE_SIGN_IN: 'true' }), /Sign in with Apple/);
});

test('the App Store build can only connect to itself', async () => {
  execFileSync(process.execPath, ['scripts/build.mjs', '--ios'], { cwd: new URL('.', root), stdio: 'pipe', env: { ...process.env, RANGELAB_IOS_ACCOUNTS: '' } });
  const html = await read('dist-ios/index.html');
  const policy = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)?.[1];
  assert.equal(policy, contentSecurityPolicy({ provider: 'guest' }));
  assert.match(policy, /connect-src 'self';/);
  assert.match(policy, /default-src 'self';/);
  assert.match(await read('dist-ios/src/account-config.js'), /"provider":"guest"/);
  // No file the app ships pulls code or styles from another site.
  const files = [];
  const walk = async (dir) => {
    for (const entry of await readdir(new URL(dir, root), { withFileTypes: true })) {
      const path = `${dir}${entry.name}`;
      if (entry.isDirectory()) await walk(`${path}/`);
      else if (/\.(html|js|css)$/.test(entry.name)) files.push(path);
    }
  };
  // The AGPL postflop-solver stays out of the App Store app: no binary, no wrapper source, switched off.
  await assert.rejects(readFile(new URL('dist-ios/solver/rangelab_solver.wasm', root)), { code: 'ENOENT' });
  assert.match(await read('dist-ios/src/build-features.js'), /"liveSolver":false/);
  const archived = execFileSync('tar', ['-tzf', 'dist-ios/rangelab-source.tar.gz'], { cwd: new URL('.', root), encoding: 'utf8' });
  assert.doesNotMatch(archived, /^solver\//m);
  await walk('dist-ios/');
  for (const file of files) {
    const text = await read(file);
    assert.doesNotMatch(text, /<script[^>]+src=["']https?:|@import\s+(url\()?["']?https?:|import\s[^;]*from\s+["']https?:/, `${file} loads remote code`);
  }
});

test('Apple privacy files declare no tracking and no collected data', async () => {
  const manifest = await read('ios/App/App/PrivacyInfo.xcprivacy');
  assert.match(manifest, /<key>NSPrivacyTracking<\/key>\s*<false\/>/);
  assert.match(manifest, /<key>NSPrivacyCollectedDataTypes<\/key>\s*<array\/>/);
  assert.match(manifest, /<key>NSPrivacyTrackingDomains<\/key>\s*<array\/>/);
  const project = await read('ios/App/App.xcodeproj/project.pbxproj');
  assert.match(project, /PrivacyInfo\.xcprivacy in Resources/, 'the privacy manifest must ship in the app');
  const plist = await read('ios/App/App/Info.plist');
  assert.doesNotMatch(plist, /NSAppTransportSecurity|NSAllowsArbitraryLoads/, 'no exceptions to iOS network security');
  assert.match(plist, /<key>ITSAppUsesNonExemptEncryption<\/key>\s*<false\/>/);
  assert.doesNotMatch(plist, /UsageDescription/, 'the app asks for no camera, location, contacts or other permissions');
});
