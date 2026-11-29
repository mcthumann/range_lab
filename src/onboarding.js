import { accountLink } from './account.js';
import { SITE_GUIDES } from './hand-history.js';
import { icon, safe } from './ui.js';

export const SKILL_LEVELS = Object.freeze([
  { id: 'new', label: 'New to Hold’em' },
  { id: 'learning', label: 'I know the rules' },
  { id: 'regular', label: 'I play regularly' },
]);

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
  </label>`;
}

export function renderAccountPanel({ account, guestHands = 0, savedHandCount = 0, hasPending = false, preferencesPending = false } = {}) {
  if (!account) return '';
  const { user, status, saving, loadError } = account;
  if (status === 'loading') return '<p class="account-note" role="status">Loading your profile…</p>';
  if (status === 'unavailable') return '<p class="account-note">Guest mode · imports stay on this browser</p>';
  if (!user) return `<div class="account-strip"><span>Save your hands across devices</span><a class="button button-muted" href="${accountLink('signin')}" target="_top">Sign in with ChatGPT</a></div>`;
  return `<div class="account-strip">
    <div>
      <strong>${safe(user.name || 'Your account')}</strong>
      <p class="account-note" role="status">${loadError ? 'Your saved hands could not load.' : saving ? 'Saving to your account…' : hasPending ? 'Some imports still need to be saved.' : preferencesPending ? 'Some setup choices still need to be saved.' : savedHandCount ? 'Hand history saved to your account' : 'Signed in with ChatGPT'}</p>
    </div>
    <div class="setup-actions">
      ${loadError ? '<button type="button" class="button button-muted" data-command="retry-account-load">Try again</button>' : ''}
      ${!loadError && guestHands ? `<button type="button" class="button button-muted" data-command="save-guest-hands" ${saving || hasPending ? 'disabled' : ''}>Save ${guestHands} browser hand${guestHands === 1 ? '' : 's'}</button>` : ''}
      ${!saving && (hasPending || preferencesPending) ? '<button type="button" class="button button-muted" data-command="retry-account-save">Retry saving</button>' : ''}
      ${saving ? '' : `<a class="button button-ghost" href="${accountLink('signout')}" target="_top">Sign out</a>`}
    </div>
  </div>`;
}

export function renderOnboarding({ stage, preferences, account, guestHands, hasPending, preferencesPending, count, heroName, importing, notice }) {
  const { skillLevel, source, basicsCompleted } = preferences;
  const level = SKILL_LEVELS.find((item) => item.id === skillLevel);
  const guide = SITE_GUIDES.find((site) => site.id === source);
  const choices = [...SITE_GUIDES.map(({ id, name }) => [id, name]), ['live', 'Casino or home game'], ['none', 'I haven’t played yet']];
  const accountPanel = renderAccountPanel({ account, guestHands, savedHandCount: count, hasPending, preferencesPending });
  const practice = '<button type="button" class="button button-ghost" data-command="onboarding-practice">Practice first</button>';
  const basics = level?.id === 'new' && !basicsCompleted
    ? '<button type="button" class="button button-primary" data-command="basics-start">Learn the basics</button>' : '';
  const errors = notice?.type !== 'ok' && notice ? `<div class="upload-notice" role="alert">${safe(notice.text)}${notice.issues?.length ? `<ul>${notice.issues.map(({ name, text }) => `<li><strong>${safe(name)}</strong> ${safe(text)}</li>`).join('')}</ul>` : ''}</div>` : '';

  return `<section class="panel setup-panel" aria-labelledby="setup-heading">
    ${stage === 'level' ? `<div class="setup-intro">
      <h1 id="setup-heading" tabindex="-1">Train with your own hands</h1>
      <p>Your hand history shows which decisions keep coming up in your play. Import it to find patterns and practice the spots where you may be leaking chips.</p>
    </div>
    ${accountPanel}
    <h2>How much Hold’em have you played?</h2>
    <div class="setup-levels">${SKILL_LEVELS.map((item) => `<button type="button" class="setup-level" data-onboarding-level="${item.id}">${safe(item.label)} ${icon('chevron', 15)}</button>`).join('')}</div>
    <div class="setup-actions">${practice}</div>` : `<div class="setup-intro">
      <h1 id="setup-heading" tabindex="-1">${count ? 'Your hands are ready' : 'Find your hand history'}</h1>
      ${count ? `<p>${count.toLocaleString()} ${count === 1 ? 'hand' : 'hands'} imported. Your profile uses them to find spots worth practicing.</p>` : ''}
    </div>
    ${accountPanel}
    ${count ? `${errors}<div class="setup-actions">${basics}<button type="button" class="button ${basics ? 'button-muted' : 'button-primary'}" data-command="onboarding-finish">View my profile ${icon('chevron', 14)}</button></div>` : `
      <label class="setup-field"><span>Where have you played?</span><select data-onboarding-source>
        <option value="" disabled ${source ? '' : 'selected'}>Choose a poker room</option>
        ${choices.map(([id, label]) => `<option value="${id}" ${source === id ? 'selected' : ''}>${safe(label)}</option>`).join('')}
      </select></label>
      ${guide ? `<section class="setup-guide" aria-label="${safe(guide.name)} export guide">
        ${renderExportGuide(guide)}
      </section>` : ''}
      ${source === 'live' ? '<p class="setup-context">Casino and home games rarely provide a downloadable record of every hand. If you have a hand-by-hand export, you can try it below. For future review, jot down positions, stacks, cards, and bet sizes after play.</p>' : ''}
      ${source === 'none' ? '<p class="setup-context">Your first practice decisions will give you a starting point.</p>' : ''}
      ${source !== 'none' ? `<div class="setup-upload">
        ${renderUploadInput({ importing, heroName, needsName: guide?.id === 'pokernow' || notice?.issues?.some(({ text }) => text.includes('display name')) })}
        ${errors}
      </div>` : ''}
      <div class="setup-actions">
        ${(source === 'none' || source === 'live') && basics ? basics : ''}
        ${practice}
        <button type="button" class="button button-ghost" data-command="onboarding-back">Back</button>
      </div>`}
    `}
  </section>`;
}
