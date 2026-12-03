import { accountLink } from './account.js';
import { SITE_GUIDES } from './hand-history.js';
import { icon, safe } from './ui.js';
import { privacyNoteHtml } from './privacy.js';

export const SKILL_LEVELS = Object.freeze([
  { id: 'new', label: 'New to Hold’em' },
  { id: 'learning', label: 'I know the rules' },
  { id: 'regular', label: 'I play regularly' },
]);

const SOURCE_CHOICES = [...SITE_GUIDES.map(({ id, name }) => [id, name]), ['live', 'Casino or home game'], ['none', 'I haven’t played yet']];

export function onboardingSources({ sources, source }) {
  return Array.isArray(sources) ? sources : (typeof source === 'string' && source ? [source] : []);
}

export function toggleOnboardingSource(preferences, id, checked) {
  const sources = onboardingSources(preferences);
  if (!checked) return sources.filter((source) => source !== id);
  if (id === 'none') return ['none'];
  return [...new Set([...sources.filter((source) => source !== 'none'), id])];
}

export function renderExportGuide(guide) {
  return `<div class="site-guide-body">
    <ol class="site-steps">${guide.steps.map((step) => `<li>${safe(step)}</li>`).join('')}</ol>
    ${guide.tip ? `<p class="site-tip">${safe(guide.tip)}</p>` : ''}
    <a class="export-help" href="${safe(guide.help)}" target="_blank" rel="noopener noreferrer">${safe(guide.name)} help ${icon('chevron', 13)}</a>
  </div>`;
}

export function renderUploadInput({ importing = false, label = 'Choose hand history files', heroName = '', needsName = false } = {}) {
  return `${needsName ? `<label class="upload-hero-filter">
    <span class="sr-only">PokerNow display name</span>
    <input type="text" data-profile-hero-filter value="${safe(heroName)}" placeholder="PokerNow display name">
  </label>` : ''}
  <label class="upload-dropzone" data-dropzone for="hand-history-input">
    <input class="upload-file-input" id="hand-history-input" type="file" accept=".txt,.log,.csv,text/plain,text/csv" multiple ${importing ? 'disabled' : ''}>
    <span class="upload-drop-icon">${icon('upload', 20)}</span>
    <strong>${importing ? 'Importing…' : safe(label)}</strong>
    <span>.txt, .log, .csv</span>
  </label>
  ${privacyNoteHtml()}`;
}

export function renderPasteHistory({ importing = false, pasteText = '' } = {}) {
  return `<details class="paste-history" ${pasteText ? 'open' : ''}>
    <summary>Paste hand history</summary>
    <form data-hand-history-paste>
      <label><span>Hand history text</span><textarea name="history" rows="5" required spellcheck="false" ${importing ? 'disabled' : ''}>${safe(pasteText)}</textarea></label>
      <button type="submit" class="button button-muted" ${importing ? 'disabled' : ''}>Import pasted hands</button>
    </form>
  </details>`;
}

export function renderAccountPanel({ account, preferencesPending = false, idPrefix = '' } = {}) {
  if (!account) return '';
  const { user, status, provider, authBusy, authNotice } = account;
  if (status === 'loading') return '<p class="account-note" role="status">Loading your profile…</p>';
  if (status === 'unavailable' || account.provider === 'guest') return '<p class="account-note">Guest mode · settings and hands stay on this browser</p>';
  if (!user && provider === 'supabase') return renderAccountForms(account, idPrefix);
  if (!user) return `<div class="account-strip"><span>Sign in to sync your settings across devices. Hand histories always stay on this device.</span><a class="button button-muted" href="${accountLink('signin')}" target="_top">Sign in with ChatGPT</a></div>`;
  const supabase = provider === 'supabase';
  return `<div class="account-strip account-signed-in">
    <div>
      <span class="account-label">${supabase ? 'Your RangeLab account' : 'Your account'}</span>
      <strong>${safe(user.name || 'Your account')}</strong>
      <p class="account-note" role="status">${preferencesPending ? 'Some setup choices still need to be saved.' : `${supabase ? 'Signed in' : 'Signed in with ChatGPT'} · settings and Daily scores are saved to this account · hand histories stay on this device`}</p>
      ${authNotice ? `<p class="account-note" role="${authNotice.error ? 'alert' : 'status'}">${safe(authNotice.text)}</p>` : ''}
    </div>
    <div class="setup-actions">
      ${preferencesPending ? '<button type="button" class="button button-muted" data-command="retry-account-save">Retry saving</button>' : ''}
      ${supabase ? `<button type="button" class="button button-ghost" data-command="account-password-toggle" aria-expanded="${Boolean(account.passwordOpen)}">${user.username ? 'Change password' : 'Set a password'}</button>` : ''}
      ${supabase ? `<button type="button" class="button button-ghost" data-command="account-signout" ${authBusy ? 'disabled' : ''}>Sign out</button>` : `<a class="button button-ghost" href="${accountLink('signout')}" target="_top">Sign out</a>`}
    </div>
    ${supabase && account.passwordOpen ? `<form class="account-form account-password-form" data-account-form="password">
      <label for="${idPrefix}new-password">New password</label>
      <input id="${idPrefix}new-password" name="password" type="password" autocomplete="new-password" minlength="8" required ${authBusy ? 'disabled' : ''}>
      <button type="submit" class="button button-primary" ${authBusy ? 'disabled' : ''}>Save password</button>
    </form>` : ''}
  </div>`;
}

function renderAccountForms(account, idPrefix) {
  const { authBusy, authNotice } = account;
  const signup = account.authMode !== 'signin';
  const tab = (mode, label) => `<button type="button" role="tab" class="account-tab ${account.authMode === mode || (mode === 'signup' && signup && account.authMode !== 'signin') ? 'active' : ''}" data-command="account-mode" data-auth-mode="${mode}" aria-selected="${mode === 'signup' ? signup : !signup}">${label}</button>`;
  return `<div class="account-strip account-signed-out">
    <div class="account-intro">
      <strong>${signup ? 'Create your RangeLab account' : 'Sign in to RangeLab'}</strong>
      <span class="account-note">One username and password keeps your settings and Daily leaderboard scores on any device. Hand histories always stay on this device.</span>
    </div>
    <div class="account-tabs" role="tablist" aria-label="Account">${tab('signup', 'Create account')}${tab('signin', 'Sign in')}</div>
    <form class="account-form" data-account-form="${signup ? 'signup' : 'signin'}">
      <label for="${idPrefix}account-login">${signup ? 'Username' : 'Username or email'}</label>
      <input id="${idPrefix}account-login" name="login" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" required
        ${signup ? 'minlength="3" maxlength="20" pattern="[A-Za-z0-9_\\-]{3,20}" title="3–20 letters, numbers, hyphens or underscores"' : ''}
        value="${safe(account.login || '')}" ${authBusy ? 'disabled' : ''}>
      <label for="${idPrefix}account-password">Password</label>
      <input id="${idPrefix}account-password" name="password" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" ${signup ? 'minlength="8"' : ''} required ${authBusy ? 'disabled' : ''}>
      ${signup ? '<span class="account-hint">3–20 letters, numbers, hyphens or underscores. Your username is also your name on the Daily leaderboard. Password: at least 8 characters.</span>' : ''}
      <button type="submit" class="button button-primary" ${authBusy ? 'disabled' : ''}>${authBusy ? 'One moment…' : signup ? 'Create account' : 'Sign in'}</button>
    </form>
    ${account.google ? `<button type="button" class="button button-muted" data-command="account-google" ${authBusy ? 'disabled' : ''}>Continue with Google</button>` : ''}
    ${authNotice ? `<p class="account-note account-notice${authNotice.error ? ' is-error' : ''}" role="${authNotice.error ? 'alert' : 'status'}">${safe(authNotice.text)}</p>` : ''}
  </div>`;
}

export function renderOnboarding({ stage, preferences, account, preferencesPending, hands, activeGuide, heroName, importing, notice, pasteText }) {
  const count = hands.length;
  const level = SKILL_LEVELS.find((item) => item.id === preferences.skillLevel);
  const accountPanel = renderAccountPanel({ account, preferencesPending });
  const practice = '<button type="button" class="button button-ghost" data-command="onboarding-practice">Practice first</button>';
  if (stage === 'level') {
    return `<section class="panel setup-panel" aria-labelledby="setup-heading">
      <div class="setup-intro">
        <h1 id="setup-heading" tabindex="-1">Train with your own hands</h1>
        <p>Your hand history shows which decisions keep coming up in your play. Import it to find patterns and practice the spots where you may be leaking chips.</p>
      </div>
      ${accountPanel}
      <h2>How much Hold’em have you played?</h2>
      <div class="setup-levels">${SKILL_LEVELS.map((item) => `<button type="button" class="setup-level" data-onboarding-level="${item.id}">${safe(item.label)} ${icon('chevron', 15)}</button>`).join('')}</div>
      <div class="setup-actions">${practice}</div>
    </section>`;
  }

  const sources = onboardingSources(preferences);
  const guides = SITE_GUIDES.filter(({ id }) => sources.includes(id));
  const openGuide = guides.find(({ id }) => id === activeGuide) ?? guides[0];
  const live = sources.includes('live');
  const newPlayer = sources.includes('none');
  const basics = level?.id === 'new' && !preferences.basicsCompleted
    ? '<button type="button" class="button button-muted" data-command="basics-start">Learn the basics</button>' : '';
  const errors = notice?.type !== 'ok' && notice ? `<div class="upload-notice" role="alert">${safe(notice.text)}${notice.issues?.length ? `<ul>${notice.issues.map(({ name, text }) => `<li><strong>${safe(name)}</strong> ${safe(text)}</li>`).join('')}</ul>` : ''}</div>` : '';
  const roomCounts = new Map();
  for (const { site } of hands) roomCounts.set(site, (roomCounts.get(site) ?? 0) + 1);

  return `<section class="panel setup-panel" aria-labelledby="setup-heading">
    <div class="setup-intro">
      <h1 id="setup-heading" tabindex="-1">Find your hand histories</h1>
      <p>Bring in hands from every room you play. A larger sample helps recurring patterns stand out.</p>
    </div>
    ${accountPanel}
    ${!newPlayer || count ? `<div class="setup-upload">
      ${count ? `<div class="setup-import-count" id="setup-import-count" tabindex="-1" role="status">
        <strong>${count.toLocaleString()} ${count === 1 ? 'hand' : 'hands'} imported</strong>
        <ul aria-label="Hands by poker room">${[...roomCounts].map(([site, total]) => `<li>${safe(site)} · ${total.toLocaleString()}</li>`).join('')}</ul>
      </div>` : ''}
      ${renderUploadInput({ importing, heroName, label: count ? 'Add more hand history files' : 'Choose hand history files', needsName: sources.includes('pokernow') || notice?.issues?.some(({ text }) => text.includes('display name')) })}
      ${renderPasteHistory({ importing, pasteText })}
      ${errors}
      ${count ? `<button type="button" class="button button-primary setup-finish" data-command="onboarding-finish">View my profile ${icon('chevron', 14)}</button>` : ''}
    </div>` : ''}
    <fieldset class="setup-sources">
      <legend>Where have you played?</legend>
      <div class="setup-room-choices">${SOURCE_CHOICES.map(([id, label]) => `<label class="setup-room-choice">
        <input type="checkbox" data-onboarding-source="${id}" ${sources.includes(id) ? 'checked' : ''}>${safe(label)}
      </label>`).join('')}</div>
    </fieldset>
    ${guides.length ? `<div class="setup-guides">${guides.map((guide) => `<details class="setup-guide" name="setup-guides" data-setup-guide="${guide.id}" ${guide === openGuide ? 'open' : ''}>
      <summary>${safe(guide.name)} export steps</summary>
      ${renderExportGuide(guide)}
    </details>`).join('')}</div>` : ''}
    ${live ? '<p class="setup-context">Casino and home games rarely provide downloadable hand histories. If you have a hand-by-hand export, you can add it here.</p>' : ''}
    ${newPlayer ? '<p class="setup-context">Your first practice decisions will give you a starting point.</p>' : ''}
    <div class="setup-actions">
      ${count ? '' : practice}
      ${(live && !guides.length) || newPlayer || count ? basics : ''}
      <button type="button" class="button button-ghost" data-command="onboarding-back">Back</button>
    </div>
  </section>`;
}
