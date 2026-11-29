import { cp, mkdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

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
  'src',
  'data',
  'LICENSE',
  'solver/rangelab_solver.wasm',
  'solver/LICENSE',
];
const dist = new URL('../dist/', import.meta.url);

await mkdir(dist, { recursive: true });
await Promise.all(files.map(file => cp(new URL(`../${file}`, import.meta.url), new URL(file, dist), { recursive: true })));
const sources = [
  ...files.filter((file) => !file.endsWith('.wasm')),
  'README.md', 'package.json', 'scripts', 'tools', 'tests', 'docs',
  'solver/Cargo.toml', 'solver/Cargo.lock', 'solver/src', 'solver/examples',
];
execFileSync('tar', ['-czf', fileURLToPath(new URL('rangelab-source.tar.gz', dist)), ...sources], {
  cwd: fileURLToPath(new URL('../', import.meta.url)),
  stdio: 'inherit',
});
console.log('Static build is ready in dist/.');
