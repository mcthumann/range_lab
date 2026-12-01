// RangeLab Service Worker — enables standalone installable app + offline training.
// Uses network-first so live updates appear immediately, falling back to cache offline.
const scopePath = new URL(self.registration.scope).pathname;
const CACHE_NAME = `rangelab-v33:${scopePath}`;
const ownsCache = (key) => key.startsWith('rangelab-v')
  && (key.endsWith(`:${scopePath}`) || (scopePath === '/' && /^rangelab-v\d+$/.test(key)));
const PRECACHE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './favicon.svg',
  './icon-maskable.svg',
  './styles.css',
  './explorer.css',
  './table.css',
  './training.css',
  './app-shell.css',
  './polish.css',
  './src/app.js',
  './src/ui.js',
  './src/verdict.js',
  './src/game.js',
  './src/ranges.js',
  './src/spots.js',
  './src/preflop-gto.js',
  './src/preflop-shove.js',
  './src/cfr-solver.js',
  './src/real-solver.js',
  './src/solver-routing.js',
  './src/range-recap.js',
  './src/pre-act-questions.js',
  './src/hand-read.js',
  './src/insight.js',
  './src/reasoning.js',
  './src/solver-worker.js',
  './src/sizing-stops.js',
  './src/strategy.js',
  './src/practice.js',
  './src/simulation.js',
  './src/table.js',
  './src/sound.js',
  './src/explorer.js',
  './src/graph.js',
  './src/knowledge-graph.js',
  './src/hand-history.js',
  './src/profile-ui.js',
  './src/account.js',
  './src/account-config.js',
  './src/supabase-account.js',
  './src/onboarding.js',
  './src/basics-course.js',
  './src/profile-practice.js',
  './src/profile-summary.js',
  './src/pwa.js',
  './src/privacy.js',
  './solver/rangelab_solver.wasm',
  './data/spot-template.json',
  './data/solver-examples/example-dataset.json',
  './data/solver-drills/river-100bb.json',
  './data/sample-hands/sample-6max-session.txt',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS).catch(() => {}))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME && ownsCache(key)).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (['code', 'error', 'error_code', 'error_description'].some((name) => url.searchParams.has(name))) return;
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')
    || ['/signin-with-chatgpt', '/signout-with-chatgpt', '/callback'].includes(url.pathname)) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok && response.type === 'basic'
          && !/\b(?:private|no-store)\b/i.test(response.headers.get('Cache-Control') || '')) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      })
      .catch(() => caches.open(CACHE_NAME).then(async (cache) => (await cache.match(request)) || cache.match('./index.html'))),
  );
});
