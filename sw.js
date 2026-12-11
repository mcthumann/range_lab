// RangeLab Service Worker — enables standalone installable app + offline training.
// Uses network-first so live updates appear immediately, falling back to cache offline.
const scopePath = new URL(self.registration.scope).pathname;
const BUILD_REVISION = 'development';
const CACHE_NAME = `rangelab-v41-${BUILD_REVISION}:${scopePath}`;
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
  './daily.css',
  './coach.css',
  './fifty.css',
  './src/app.js',
  './src/ui.js',
  './src/verdict.js',
  './src/daily-puzzles.js',
  './src/daily-ui.js',
  './src/leaderboards.js',
  './src/leaderboards-ui.js',
  './src/game.js',
  './src/ranges.js',
  './src/spots.js',
  './src/preflop-gto.js',
  './src/preflop-shove.js',
  './src/cfr-solver.js',
  './src/real-solver.js',
  './src/solver-routing.js',
  './src/gtopen-preflop.js',
  './src/flop-packs.js',
  './src/range-recap.js',
  './src/pre-act-questions.js',
  './src/concept-questions.js',
  './src/hand-read.js',
  './src/insight.js',
  './src/lesson.js',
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
  './src/coach-profile.js',
  './src/coach-curriculum.js',
  './src/coach-lessons.js',
  './src/coach-voice.js',
  './src/coach-ideas.js',
  './src/coach-ui.js',
  './src/fifty-fifty.js',
  './src/fifty-ui.js',
  './src/profile-summary.js',
  './src/pwa.js',
  './src/privacy.js',
  './src/share.js',
  './src/card-tiles.js',
  './src/build-features.js',
  './solver/rangelab_solver.wasm',
  './data/spot-template.json',
  './data/solver-examples/example-dataset.json',
  './data/solver-drills/river-100bb.json',
  './data/solver-packs/gtopen-preflop-6max-100bb.json',
  './data/sample-hands/sample-6max-session.txt',
];

self.addEventListener('install', (event) => {
  const assets = PRECACHE_ASSETS.map((name) => new Request(new URL(name, self.registration.scope), { cache: 'reload' }));
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(assets))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'rangelab-build') event.ports[0]?.postMessage(BUILD_REVISION);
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
  if (url.origin !== self.location.origin || !url.pathname.startsWith(scopePath)) return;
  if (['code', 'error', 'error_code', 'error_description'].some((name) => url.searchParams.has(name))) return;
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')
    || ['/signin-with-chatgpt', '/signout-with-chatgpt', '/callback'].includes(url.pathname)) return;

  event.respondWith(
    fetch(request, request.mode === 'navigate' ? { cache: 'no-cache' } : undefined)
      .then((response) => {
        if (response && response.ok && response.type === 'basic'
          && !/\b(?:private|no-store)\b/i.test(response.headers.get('Cache-Control') || '')) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {}));
        }
        return response;
      })
      .catch(async () => {
        const cache = await caches.open(CACHE_NAME);
        const asset = await cache.match(request);
        if (asset) return asset;
        if (request.mode === 'navigate') return (await cache.match('./index.html')) ?? Response.error();
        return Response.error();
      }),
  );
});
