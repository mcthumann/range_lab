import { cp, lstat, mkdir, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pagesAccountConfig, writePagesAccounts } from './pages-accounts.mjs';
import { iosAccountConfig, iosBuildFeatures, iosRelease } from './ios-config.mjs';

const files = [
  'index.html',
  'manifest.webmanifest',
  'sw.js',
  'favicon.svg',
  'icon-maskable.svg',
  'styles.css',
  'explorer.css',
  'table.css',
  'training.css',
  'app-shell.css',
  'polish.css',
  'daily.css',
  'coach.css',
  'fifty.css',
  'src',
  'data',
  'LICENSE',
  'solver/rangelab_solver.wasm',
  'solver/LICENSE',
];
const root = new URL('../', import.meta.url);
const isSiteBuild = process.argv.includes('--site');
const isPagesBuild = process.argv.includes('--pages');
// --ios builds the files the App Store app bundles (see docs/IOS.md). They go to dist-ios/,
// which Capacitor copies into the Xcode project, so the app never loads code from a website.
const isIosBuild = process.argv.includes('--ios');
const outName = isIosBuild ? 'dist-ios' : 'dist';
const dist = new URL(`${outName}/`, root);
const pagesConfig = isPagesBuild ? pagesAccountConfig(process.env) : isIosBuild ? iosAccountConfig(process.env) : null;
const release = isIosBuild ? iosRelease(fileURLToPath(root))
  : /^[0-9a-f]{40}$/i.test(process.env.GITHUB_SHA ?? '') ? process.env.GITHUB_SHA.toLowerCase() : 'development';
const releaseAssets = {
  'index.html': '<meta name="rangelab-build" content="development">',
  'sw.js': "const BUILD_REVISION = 'development';",
};

async function readBuildAsset(name) {
  const url = new URL(name, root);
  const marker = releaseAssets[name];
  if (!marker) return readFile(url);
  const source = await readFile(url, 'utf8');
  if (!source.includes(marker)) throw new Error(`Missing release marker in ${name}`);
  return Buffer.from(source.replace(marker, marker.replace('development', release)));
}

// The App Store app leaves out the AGPL postflop-solver (binary and wrapper source); see docs/IOS.md.
const solverFiles = ['solver/rangelab_solver.wasm', 'solver/LICENSE'];
const shippedFiles = isIosBuild ? files.filter((file) => !solverFiles.includes(file)) : files;
const sources = [
  ...shippedFiles.filter((file) => !file.endsWith('.wasm')),
  'README.md', 'package.json', 'scripts', 'tools', 'tests', 'docs', 'worker', 'drizzle', 'supabase', '.github/workflows/pages.yml',
  ...(isIosBuild ? [] : ['solver/Cargo.toml', 'solver/Cargo.lock', 'solver/src', 'solver/examples']),
  // The iOS app's own source, so the archive is the complete source of the App Store build too.
  'capacitor.config.json', 'package-lock.json', 'ios',
];
// Leave out what Xcode and Capacitor generate inside ios/ (the copied web build, build products).
const generated = ['ios/App/App/public', 'ios/App/App/capacitor.config.json', 'ios/App/App/config.xml',
  'ios/App/build', 'ios/App/output', 'ios/App/Pods', 'ios/capacitor-cordova-ios-plugins',
  'ios/App/CapApp-SPM/.build', '*/xcuserdata', '*/DerivedData', '.DS_Store'];
const archive = execFileSync('tar', ['-czf', '-', ...generated.map((path) => `--exclude=${path}`), ...sources], {
  cwd: fileURLToPath(root),
  maxBuffer: 8 * 1024 * 1024,
});

const mimeTypes = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.txt': 'text/plain', '.wasm': 'application/wasm', '.gz': 'application/gzip',
};

async function addWorkerAsset(name, assets) {
  const source = new URL(name, root);
  const info = await lstat(source);
  if (info.isDirectory()) {
    for (const child of await readdir(source)) await addWorkerAsset(`${name}/${child}`, assets);
    return;
  }
  if (!info.isFile()) throw new Error(`Expected a regular web asset at ${name}`);
  const kind = mimeTypes[extname(name)] || 'text/plain';
  const contentType = kind.startsWith('text/') ? `${kind}; charset=utf-8` : kind;
  assets[`/${name}`] = [contentType, (await readBuildAsset(name)).toString('base64')];
}

async function clearBuildOutput() {
  const outputPath = resolve(fileURLToPath(dist));
  if (outputPath !== resolve(fileURLToPath(root), outName)) throw new Error('Invalid build output path.');
  const output = await lstat(outputPath).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (output && !output.isDirectory()) throw new Error('Build output must be a regular directory.');
  if (output && await realpath(outputPath) !== resolve(await realpath(root), outName)) {
    throw new Error('Build output must stay inside the workspace.');
  }
  await rm(outputPath, { recursive: true, force: true });
}

if (isSiteBuild) {
  const hostingPath = new URL('.openai/hosting.json', root);
  const hosting = JSON.parse(await readFile(hostingPath, 'utf8'));
  if (!hosting.project_id || hosting.static != null || hosting.d1 !== 'DB') {
    throw new Error('Configure .openai/hosting.json for a Worker with the existing project_id and d1 set to DB.');
  }
  const worker = await readFile(new URL('worker/index.js', root), 'utf8');
  const assets = Object.create(null);
  for (const name of files) await addWorkerAsset(name, assets);
  assets['/rangelab-source.tar.gz'] = [mimeTypes['.gz'], archive.toString('base64')];
  const bundle = `${worker}\nexport default createWorker(${JSON.stringify(assets)});\n`;
  await clearBuildOutput();
  await Promise.all([
    mkdir(new URL('server/', dist), { recursive: true }),
    mkdir(new URL('.openai/', dist), { recursive: true }),
  ]);
  await Promise.all([
    writeFile(new URL('server/index.js', dist), bundle),
    cp(hostingPath, new URL('.openai/hosting.json', dist)),
    cp(new URL('drizzle/', root), new URL('.openai/drizzle/', dist), { recursive: true }),
  ]);
  console.log('Sites Worker build is ready in dist/.');
} else {
  await clearBuildOutput();
  await mkdir(dist, { recursive: true });
  await Promise.all([
    ...shippedFiles.map(async (file) => {
      const destination = new URL(file, dist);
      if (releaseAssets[file]) await writeFile(destination, await readBuildAsset(file));
      else await cp(new URL(file, root), destination, { recursive: true });
    }),
    writeFile(new URL('rangelab-source.tar.gz', dist), archive),
  ]);
  if (pagesConfig) await writePagesAccounts(dist, pagesConfig);
  if (isIosBuild) await writeFile(new URL('src/build-features.js', dist), iosBuildFeatures());
  console.log(`Static build is ready in ${outName}/.`);
}
