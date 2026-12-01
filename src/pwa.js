// Lightweight PWA registration & subtle install prompt wiring (zero dependencies).
let deferredPrompt = null;
const build = document.querySelector('meta[name="rangelab-build"]')?.content;

function isStandalone() {
  return window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

function mountInstallButton() {
  if (!deferredPrompt || isStandalone()) return;
  const bottom = document.querySelector('.sidebar-bottom');
  if (!bottom || bottom.querySelector('[data-pwa-install]')) return;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'nav-link nav-install';
  btn.dataset.pwaInstall = '1';
  btn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg><span>Install app</span>';
  btn.addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    try { await deferredPrompt.userChoice; } catch { /* dismissed */ }
    deferredPrompt = null;
    btn.remove();
  });
  bottom.prepend(btn);
}

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferredPrompt = event;
  mountInstallButton();
});

window.addEventListener('appinstalled', () => {
  deferredPrompt = null;
  document.querySelector('[data-pwa-install]')?.remove();
});

// Re-attach subtle install button whenever the app shell re-renders
const observer = new MutationObserver(() => {
  if (deferredPrompt) mountInstallButton();
});

function showUpdate() {
  if (document.querySelector('.pwa-update')) return;
  const notice = document.createElement('aside');
  notice.className = 'pwa-update';
  notice.innerHTML = '<span role="status">RangeLab update ready</span><button type="button" class="button button-muted">Reload</button>'
    + '<button type="button" class="pwa-update-dismiss" aria-label="Dismiss update notice">×</button>';
  notice.querySelector('button').addEventListener('click', () => window.location.reload());
  notice.querySelector('.pwa-update-dismiss').addEventListener('click', () => notice.remove());
  document.body.append(notice);
}

function checkActiveBuild() {
  const worker = navigator.serviceWorker.controller;
  if (!worker || !build) return;
  const channel = new MessageChannel();
  const timeout = setTimeout(() => channel.port1.close(), 1500);
  channel.port1.onmessage = ({ data }) => {
    clearTimeout(timeout);
    channel.port1.close();
    if (typeof data === 'string' && data !== build) showUpdate();
  };
  try { worker.postMessage('rangelab-build', [channel.port2]); }
  catch { clearTimeout(timeout); channel.port1.close(); }
}

function watchForUpdates(registration) {
  let lastCheck = Date.now();
  const check = (event) => {
    if (document.hidden || (event?.type !== 'online' && Date.now() - lastCheck < 30000)) return;
    lastCheck = Date.now();
    registration.update().catch(() => {});
  };
  document.addEventListener('visibilitychange', check);
  window.addEventListener('online', check);
  window.addEventListener('pageshow', check);
  setInterval(check, 120000);
  checkActiveBuild();
}

function initPwa() {
  const appEl = document.getElementById('app');
  if (appEl) observer.observe(appEl, { childList: true, subtree: true });

  if ('serviceWorker' in navigator && /^https?:$/.test(window.location.protocol)) {
    navigator.serviceWorker.addEventListener('controllerchange', checkActiveBuild);
    navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' }).then(watchForUpdates).catch(() => {});
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initPwa, { once: true });
} else {
  initPwa();
}
