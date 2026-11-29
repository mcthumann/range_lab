// Lightweight PWA registration & subtle install prompt wiring (zero dependencies).
let deferredPrompt = null;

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

function initPwa() {
  const appEl = document.getElementById('app');
  if (appEl) observer.observe(appEl, { childList: true, subtree: true });

  if ('serviceWorker' in navigator && /^https?:$/.test(window.location.protocol)) {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initPwa, { once: true });
} else {
  initPwa();
}
