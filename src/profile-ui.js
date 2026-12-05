// Pure HTML renderer for the Player Profile & Leak Finder page.
// Designed for calm visual hierarchy, progressive disclosure, and subtle sub-navigation.
import { keyPots, PROFILE_MIN_SAMPLES, SITE_GUIDES } from './hand-history.js';
import { icon, number, safe, signed, titleCase } from './ui.js';
import { renderAccountPanel, renderExportGuide, renderPasteHistory, renderUploadInput, SKILL_LEVELS } from './onboarding.js';

const SUIT_SYMBOLS = { s: '♠', h: '♥', d: '♦', c: '♣' };

function miniCard(code) {
  if (!code) return '';
  const rank = code[0] === 'T' ? '10' : code[0];
  const suit = SUIT_SYMBOLS[code[1]] || '';
  const red = code[1] === 'h' || code[1] === 'd';
  return `<span class="mini-card ${red ? 'card-red' : ''}">${safe(rank)}${suit}</span>`;
}

function statStatusLabel(stat) {
  const status = typeof stat === 'string' ? stat : stat?.status;
  if (status === 'strong') return 'On target';
  if (status === 'high') return 'High';
  if (status === 'low') return 'Low';
  if (status === 'inconclusive') return 'Within noise';
  if (stat?.minCalls && stat.calls < stat.minCalls) return `${stat.calls}/${stat.minCalls} calls`;
  if (typeof stat === 'object' && stat?.minSample != null) {
    const need = Math.max(0, stat.minSample - (stat.sample || 0));
    return `${stat.sample || 0}/${stat.minSample} · ${need} more`;
  }
  return 'Collecting';
}

function renderSiteGuides(activeSiteId) {
  const guide = SITE_GUIDES.find((s) => s.id === activeSiteId) || SITE_GUIDES[0];
  return `<div class="site-guide-block">
    <div class="site-guide-header-row">
      <div class="site-guide-tabs" role="tablist" aria-label="Poker site hand history guides">
        ${SITE_GUIDES.map((site) => `<button type="button" role="tab" class="site-tab ${site.id === guide.id ? 'active' : ''}" data-profile-site="${safe(site.id)}" aria-selected="${site.id === guide.id}">${safe(site.name)}</button>`).join('')}
      </div>
    </div>
    ${renderExportGuide(guide)}
  </div>`;
}

function renderUploadNotice(notice) {
  if (!notice || notice.type === 'ok') return '';
  return `<div class="upload-notice is-error" role="alert">
    <p>${safe(notice.text)}</p>
    ${notice.issues?.length ? `<ul>${notice.issues.map(issue => `<li><strong>${safe(issue.name)}</strong> ${safe(issue.text)}</li>`).join('')}</ul>` : ''}
  </div>`;
}

function renderImportArea(uiState) {
  const { uploadedFiles = [], uploadedCount = 0, heroFilter = '', uploadNotice = null, activeSiteGuide = 'pokerstars', siteGuideOpen = false, importOpen = false, sampleLoaded = false, importing = false, account } = uiState;
  const hasUploaded = uploadedCount > 0;
  const uploadBlocked = importing;

  const uploaderContent = `<div class="import-grid">
    <div class="import-drop-col">
      ${renderUploadInput({ importing: uploadBlocked, label: hasUploaded ? 'Choose more files' : 'Choose hand history files' })}
      ${renderPasteHistory({ importing: uploadBlocked, pasteText: uiState.pasteText })}
      <div class="upload-controls">
        <label class="upload-hero-filter">
          <span class="sr-only">PokerNow display name</span>
          <input type="text" data-profile-hero-filter value="${safe(heroFilter)}" placeholder="PokerNow display name (optional)">
        </label>
        ${hasUploaded ? '' : `<button type="button" class="button button-ghost" data-command="load-sample-hands" ${sampleLoaded ? 'disabled' : ''}>Sample session</button>`}
        ${hasUploaded ? `<button type="button" class="button button-ghost" data-command="clear-profile-hands" ${uploadBlocked ? 'disabled' : ''}>Clear uploads</button>` : ''}
      </div>
      ${uploadedFiles.length ? `<div class="upload-files-list">
        ${uploadedFiles.map((file) => `<span class="upload-file-pill">${safe(file.site)} · ${safe(file.name)} · ${file.count} ${file.count === 1 ? 'hand' : 'hands'}</span>`).join('')}
      </div>` : ''}
      ${hasUploaded ? '' : renderUploadNotice(uploadNotice)}
    </div>

    <details class="guide-disclosure" ${siteGuideOpen ? 'open' : ''}>
      <summary>Find hand history files</summary>
      ${renderSiteGuides(activeSiteGuide)}
    </details>
  </div>`;

  if (!hasUploaded) {
    return `<section class="panel import-panel profile-onboarding" aria-labelledby="import-heading">
      <div class="profile-import-heading">
        <h2 id="import-heading">Import your hand history</h2>
        <p>Find recurring spots in your own play.</p>
      </div>
      ${uploaderContent}
      <button type="button" class="button button-ghost" data-mode="preflop">Practice first ${icon('chevron', 14)}</button>
    </section>`;
  }

  return `<details class="panel import-drawer" ${importOpen ? 'open' : ''}>
    <summary class="import-drawer-summary">
      <span>${icon('upload', 15)} <strong>Add hand histories</strong></span>
      <span class="drawer-hint" aria-hidden="true"></span>
    </summary>
    <div class="import-drawer-body">${uploaderContent}</div>
  </details>`;
}

function renderNextDrill({ recommendation, uploadedCount = 0, practiceLoading, practiceNotice, uploadNotice, olderImports } = {}) {
  if (!uploadedCount) return '';
  const imported = `${uploadedCount} personal hand${uploadedCount === 1 ? '' : 's'} imported`;
  return `<section class="panel profile-next-drill" aria-labelledby="profile-drill-heading">
    <div class="profile-drill-top">
      <div>
        <p class="profile-imported" role="status">${safe(uploadNotice?.type === 'ok' ? uploadNotice.text : imported)}</p>
        <h2 id="profile-drill-heading" tabindex="-1">${recommendation ? safe(recommendation.title) : 'Hand history ready'}</h2>
        ${recommendation
          ? `<p>${recommendation.count} matching ${recommendation.count === 1 ? 'spot' : 'spots'} in your history</p>`
          : '<p>Add more hands to find a practice spot.</p>'}
      </div>
      ${recommendation ? `<button type="button" class="button button-primary" data-profile-drill="${safe(recommendation.id)}" ${practiceLoading ? 'disabled' : ''}>
        ${practiceLoading ? 'Finding spots…' : recommendation.attempts >= 4 ? 'Retest 50/50' : 'Practice 50/50'} ${icon('chevron', 14)}
      </button>` : ''}
    </div>
    ${renderUploadNotice(uploadNotice)}
    ${olderImports ? '<p class="upload-notice" role="status">Re-import older hand histories to refresh their stats.</p>' : ''}
    ${recommendation ? `<div class="profile-drill-examples" aria-label="Example hands from your import">
      ${recommendation.examples.map((hand) => `<div class="profile-drill-example">
        <span class="pos-badge">${safe(hand.heroPosition)}</span>
        <span class="hand-cards-mini">${(hand.heroCards ?? []).map(miniCard).join('')}</span>
        <span class="notable-site-tag">#${safe(hand.id)}</span>
      </div>`).join('')}
    </div>` : ''}
    ${practiceNotice ? `<p class="upload-notice is-error" role="status">${safe(practiceNotice)}</p>` : ''}
  </section>`;
}

function profileSampleSettings(sample, stackLabel) {
  const seats = sample.tableSizes.length ? `${sample.tableSizes.join(' / ')} seats` : 'Seat counts unavailable';
  const stack = sample.stackRange;
  const depths = stack ? `${stack[0] === stack[1] ? stack[0] : stack.join('–')} BB ${stackLabel}` : 'Stack depths unavailable';
  const partial = (count) => count > 0 && count < sample.count ? ` (${count} recorded)` : '';
  return `${seats}${partial(sample.tableSizeSamples)} · ${depths}${partial(sample.stackSamples)}`;
}

function renderAiDownloadConfirm() {
  return `<div class="ai-download-confirm" role="alertdialog" aria-labelledby="ai-download-title" aria-describedby="ai-download-body">
    <strong id="ai-download-title">Download Chrome's on-device AI?</strong>
    <div id="ai-download-body">
      <p>To write this summary, Chrome needs to download Gemini Nano, Google's built-in AI model. It is a large, one-time download of several gigabytes, and Chrome only allows it with at least 22 GB of free disk space. Use Wi-Fi or another connection without data limits.</p>
      <p>Chrome downloads the model from Google. Nothing about your hands goes with it, and the summary is written on this device. You can check its exact size at <code>chrome://on-device-internals</code>.</p>
    </div>
    <div class="setup-actions">
      <button type="button" class="button button-primary" data-command="confirm-profile-ai-download">Download and write summary</button>
      <button type="button" class="button button-ghost" data-command="cancel-profile-ai">Not now</button>
    </div>
  </div>`;
}

function renderPlayerSummary(summary, ai = {}) {
  if (!summary) return '';
  const { imports, simulation, training } = summary.sample;
  const missingReference = training.count - training.solver - training.estimate;
  const references = [
    training.solver ? `${training.solver} solver-backed` : '',
    training.estimate ? `${training.estimate} estimated` : '',
    missingReference ? `${missingReference} reference not recorded` : '',
  ].filter(Boolean).join(' · ');
  const evidence = (group) => {
    const rows = summary.highlights.filter((item) => item.group === group);
    return `<div class="profile-summary-findings">
      <h3>${group === 'leaks' ? 'Leaks to review' : 'Strengths in this sample'}</h3>
      ${rows.length ? rows.map((item) => `<article class="profile-summary-finding">
        <strong>${safe(item.title)}</strong>
        <p>${safe(item.observed)} · benchmark ${safe(item.benchmark)}</p>
        <small>${item.source === 'imported' ? 'Imported' : 'Trainer'} · ${item.sample.count} ${safe(item.sample.unit)}</small>
        ${item.drill ? `<button type="button" class="button button-subtle" data-map-practice="${safe(item.drill.id)}">${safe(item.drill.label)} ${icon('chevron', 13)}</button>` : ''}
      </article>`).join('') : `<p class="profile-empty-note">This sample gives limited evidence for ${group === 'leaks' ? 'a recurring leak' : 'a consistent strength'}.</p>`}
    </div>`;
  };
  return `<section class="panel profile-summary" aria-labelledby="profile-summary-heading">
    <div class="profile-drill-top">
      <h2 id="profile-summary-heading">Player summary</h2>
      ${ai.task
        ? '<button type="button" class="button button-ghost" data-command="cancel-profile-ai">Cancel</button>'
        : ai.provider && !ai.confirmDownload ? `<button type="button" class="button button-muted" data-command="generate-profile-ai">
          ${icon('spark', 14)} ${ai.saved ? 'Refresh AI summary' : 'Generate AI summary'}
        </button>` : ''}
    </div>
    <div class="profile-summary-samples">
      ${imports.count ? `<div><strong>${imports.count} imported ${imports.count === 1 ? 'hand' : 'hands'}</strong>
        <p>${safe(profileSampleSettings(imports, 'starting stacks'))} · rake rules unavailable</p></div>` : `<div><strong>${ai.sampleCount ? `Viewing ${ai.sampleCount}-hand sample session (0 personal imports)` : '0 imported cash hands in summary'}</strong></div>`}
      ${imports.excludedTournaments ? `<div><strong>${imports.excludedTournaments} tournament ${imports.excludedTournaments === 1 ? 'hand' : 'hands'} excluded</strong></div>` : ''}
      ${training.count ? `<div><strong>${training.count} trainer ${training.count === 1 ? 'decision' : 'decisions'}</strong>
        <p>${safe(profileSampleSettings(training, 'starting depth'))} · ${safe(references)}</p></div>` : ''}
      ${simulation.count ? `<div><strong>${simulation.count} simulated ${simulation.count === 1 ? 'hand' : 'hands'}</strong>
        <p>${safe(profileSampleSettings(simulation, 'starting depth'))}</p></div>` : ''}
    </div>
    ${ai.confirmDownload ? renderAiDownloadConfirm() : ai.task
      ? `<p class="profile-summary-note" role="status">${ai.task.download === null || ai.task.download >= 100 ? 'Writing summary…' : `Downloading on-device AI · ${ai.task.download}%`}</p>`
      : ai.notice ? `<p class="profile-summary-note" role="status">${safe(ai.notice)}</p>`
        : ai.saved ? `<div class="profile-summary-ai"><small>${ai.saved.provider === 'on-device' ? 'On-device AI' : 'AI coaching summary'}</small><p>${safe(ai.saved.text)}</p></div>`
          : !ai.provider ? '<p class="profile-summary-note">AI summaries run on your device and need a browser with built-in AI.</p>' : ''}
    <div class="profile-summary-grid">${evidence('leaks')}${evidence('strengths')}</div>
    ${imports.count ? '<p class="profile-summary-note">Imported stats use broad six-max cash benchmarks. Small samples and mixed table settings can shift these tendencies.</p>' : ''}
  </section>`;
}

function renderKpis(profile, { uploadedCount = 0, completedHands = 0, sampleLoaded = false }) {
  const { totals, leaks, strengths, drillSummary, unlockProgress } = profile;
  const trendChip = totals.ratingTrend === 'up'
    ? `<span class="rating-trend trend-up">↑ +${totals.ratingDelta}</span>`
    : totals.ratingTrend === 'down'
      ? `<span class="rating-trend trend-down">↓ ${totals.ratingDelta}</span>`
      : '';
  const hasAnyUnlocked = (unlockProgress?.unlockedCategories ?? 0) > 0;
  return `<section class="profile-kpis" aria-label="Profile overview">
    <div class="kpi-card">
      <span class="kpi-label">Rating</span>
      <strong class="kpi-value">${totals.rating != null
        ? `${totals.rating}<small>/100</small> ${trendChip}`
        : `<span class="kpi-locked">Locked</span><small>${unlockProgress?.totalActivity ?? 0}/${unlockProgress?.ratingTarget ?? PROFILE_MIN_SAMPLES.playstyleRating}</small>`}</strong>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">${sampleLoaded ? 'Demo hands' : 'Imported hands'}</span>
      <strong class="kpi-value">${sampleLoaded ? totals.hands : uploadedCount}</strong>
      ${completedHands ? `<small>${completedHands} completed training hands</small>` : ''}
    </div>
    <div class="kpi-card">
      <span class="kpi-label">Leaks / Strengths</span>
      <strong class="kpi-value">${hasAnyUnlocked
        ? `${leaks.length} <small>/ ${strengths.length}</small>`
        : '<span class="kpi-locked">Collecting</span>'}</strong>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">Graded decisions</span>
      <strong class="kpi-value">${drillSummary.total}</strong>
      <small>${drillSummary.accuracy != null ? `${drillSummary.accuracy}% in strategy` : `Accuracy after ${PROFILE_MIN_SAMPLES.drillOverall} decisions`}</small>
    </div>
  </section>`;
}

function renderUnlockTracker(profile) {
  const up = profile.unlockProgress;
  if (!up || (up.ratingUnlocked && up.unlockedCategories >= up.totalCategories)) return '';
  const next = up.nextMilestone;
  return `<section class="panel unlock-panel" aria-labelledby="unlock-heading">
    <div class="unlock-head">
      <div>
        <h2 id="unlock-heading">${up.ratingUnlocked ? 'Category samples' : `Rating opens at ${up.ratingTarget} hands or decisions`}</h2>
        <p>${up.ratingUnlocked
          ? `${up.unlockedCategories} of ${up.totalCategories} categories ready`
          : `${up.ratingHands}/${up.ratingTarget} hands · ${up.ratingDecisions}/${up.ratingTarget} decisions`}</p>
      </div>
      ${next ? `<button type="button" class="button button-primary unlock-cta" data-mode="${safe(next.mode)}">${safe(next.cta)} →</button>` : ''}
    </div>

    <div class="unlock-grid">
      ${up.categories.map((cat) => `<div class="unlock-row ${cat.unlocked ? 'is-unlocked' : ''}">
        <div class="unlock-row-top">
          <span>${safe(cat.label)}</span>
          <strong class="${cat.unlocked ? 'is-ready' : ''}">${cat.unlocked ? 'Ready ✓' : `${cat.current}/${cat.target}`}</strong>
        </div>
        <div class="unlock-track slim" aria-hidden="true">
          <span class="unlock-fill ${cat.unlocked ? 'is-ready' : ''}" style="width:${cat.pct}%"></span>
        </div>
      </div>`).join('')}
    </div>
  </section>`;
}

function renderLeaksAndStrengthsTab(profile, uiState) {
  const { leaks, strengths, totals, drillSummary } = profile;
  const showAll = Boolean(uiState.showAllLeaks);
  const visibleLeaks = showAll ? leaks : leaks.slice(0, 4);
  const hiddenCount = Math.max(0, leaks.length - visibleLeaks.length);
  const severityLabels = { high: 'High', medium: 'Medium', watch: 'Watch' };

  const leaksHtml = leaks.length
    ? `<div class="leak-list">
        ${visibleLeaks.map((leak) => `<article class="leak-card severity-${safe(leak.severity)}">
          <div class="leak-top">
            <div class="leak-title-wrap">
              <span class="severity-dot severity-${safe(leak.severity)}" title="${severityLabels[leak.severity]} priority"></span>
              <h3>${safe(leak.title)}</h3>
              ${leak.statusBadge ? `<span class="status-badge-improving">${safe(leak.statusBadge)}</span>` : ''}
            </div>
            <div class="leak-comparison">
              <span class="leak-actual">${safe(leak.actual)}</span>
              <span class="leak-vs">target ${safe(leak.target)}</span>
            </div>
          </div>
          <p class="leak-summary-line">${safe(leak.fix)}</p>
          <div class="leak-actions-row">
            <button type="button" class="button button-subtle train-leak-btn" data-spot="${safe(leak.spotId)}" data-spot-mode="${safe(leak.mode)}">
              ${safe(leak.spotLabel)} ${icon('chevron', 13)}
            </button>
          </div>
        </article>`).join('')}
      </div>
      ${hiddenCount > 0 ? `<button type="button" class="text-toggle-btn" data-command="toggle-all-leaks">Show ${hiddenCount} more leak${hiddenCount === 1 ? '' : 's'}</button>` : showAll && leaks.length > 4 ? `<button type="button" class="text-toggle-btn" data-command="toggle-all-leaks">Show top 4 only</button>` : ''}`
    : `<p class="profile-empty-note">${(profile.unlockProgress?.unlockedCategories ?? 0) > 0
      ? 'Your unlocked categories are within their benchmarks.'
      : 'Import hands or practice to start tracking recurring leaks.'}</p>`;

  const strengthsHtml = strengths.length
    ? `<div class="strength-list">
        ${strengths.map((item) => `<article class="strength-card ${item.badge === 'Fixed' ? 'is-fixed' : ''}">
          <div class="strength-top">
            <div class="leak-title-wrap">
              ${item.badge ? `<span class="status-badge-fixed">${safe(item.badge)}</span>` : ''}
              <h3>${safe(item.title)}</h3>
            </div>
            <span class="strength-actual">${safe(item.actual)}</span>
          </div>
        </article>`).join('')}
      </div>`
    : `<p class="profile-empty-note">${(profile.unlockProgress?.unlockedCategories ?? 0) > 0
      ? 'Keep playing to confirm consistent strengths.'
      : 'Strengths unlock once each hand type hits its minimum sample size.'}</p>`;

  const roomLabels = { preflop: 'Preflop', postflop: 'Postflop', hand: 'Full Hand' };

  return `<div class="profile-insights-grid">
    <section class="panel leaks-panel" aria-labelledby="leaks-heading">
      <div class="panel-heading compact-heading">
        <h2 id="leaks-heading">Recurring leaks</h2>
        <span class="heading-count">${leaks.length}</span>
      </div>
      ${leaksHtml}
      ${uiState.savedLeakCount ? `<button type="button" class="button button-muted" data-command="drill-mistakes">Saved leak drills (${uiState.savedLeakCount})</button>` : ''}
    </section>

    <div class="profile-side-stack">
      <section class="panel strengths-panel" aria-labelledby="strengths-heading">
        <div class="panel-heading compact-heading">
          <h2 id="strengths-heading">Strengths</h2>
          <span class="heading-count">${strengths.length}</span>
        </div>
        ${strengthsHtml}
      </section>

      <section class="panel drill-strip-panel" aria-labelledby="drill-strip-heading">
        <div class="panel-heading compact-heading">
          <h2 id="drill-strip-heading">Drill results</h2>
          ${drillSummary.total ? `<button type="button" class="text-toggle-btn" data-command="clear-drill-stats">Reset</button>` : ''}
        </div>
        <div class="drill-mini-list">
          ${drillSummary.byRoom.map((room) => `<button type="button" class="drill-mini-row" data-mode="${safe(room.mode)}">
            <span>${roomLabels[room.mode]}</span>
            <span class="drill-mini-stats">${room.count ? `${room.accuracy}% · ${room.count} decision${room.count === 1 ? '' : 's'}` : 'Start drills'}</span>
          </button>`).join('')}
        </div>
      </section>
    </div>
  </div>`;
}

function renderStatsAndSeatsTab(profile) {
  if (!profile.totals.hands) {
    return '<section class="panel"><p class="profile-empty-note">No stats yet.</p></section>';
  }
  return `<div class="profile-tab-stack">
    <section class="panel" aria-labelledby="benchmarks-heading">
      <div class="panel-heading compact-heading">
        <h2 id="benchmarks-heading">6-Max Benchmarks</h2>
      </div>
      <div class="stats-bench-grid">
        ${profile.stats.map((stat) => {
          const isInsufficient = stat.status === 'insufficient';
          const minPct = Math.max(0, Math.min(100, (stat.min / stat.scaleMax) * 100));
          const maxPct = Math.max(minPct, Math.min(100, (stat.max / stat.scaleMax) * 100));
          const markerPct = isInsufficient || stat.value == null ? null : Math.max(2, Math.min(98, (stat.value / stat.scaleMax) * 100));
          const progressPct = Math.min(100, Math.round(((stat.sample || 0) / Math.max(1, stat.minSample)) * 100));
          const displayVal = isInsufficient || stat.value == null ? '—' : `${stat.value}${stat.unit}`;
          return `<div class="stat-meter-card status-${safe(stat.status)}">
            <div class="stat-meter-top">
              <h3>${safe(stat.label)}</h3>
              <div class="stat-meter-val">
                <strong>${safe(displayVal)}</strong>
                <span class="stat-status-pill status-${safe(stat.status)}">${safe(statStatusLabel(stat))}</span>
              </div>
            </div>
            ${isInsufficient
              ? `<div class="unlock-track slim" aria-label="Sample progress ${stat.sample} of ${stat.minSample}"><span class="unlock-fill" style="width:${progressPct}%"></span></div>`
              : `<div class="stat-bar-track" aria-hidden="true">
                  <span class="stat-target-band" style="left:${minPct}%;width:${Math.max(4, maxPct - minPct)}%"></span>
                  ${markerPct != null ? `<span class="stat-marker status-${safe(stat.status)}" style="left:${markerPct}%"></span>` : ''}
                </div>`}
            <div class="stat-meter-foot">
              <span>Target ${stat.min}–${stat.max}${stat.unit}</span>
              <span>${isInsufficient ? `${stat.sample}/${stat.minSample}${stat.minCalls ? ` actions · ${stat.calls}/${stat.minCalls} calls` : ' needed'}` : `n=${stat.sample}`}</span>
            </div>
          </div>`;
        }).join('')}
      </div>
    </section>

    <section class="panel" aria-labelledby="positions-heading">
      <div class="panel-heading compact-heading">
        <h2 id="positions-heading">By Position</h2>
      </div>
      <div class="position-table-wrap">
        <table class="position-table">
          <thead>
            <tr>
              <th>Seat</th>
              <th>Hands</th>
              <th>VPIP</th>
              <th>PFR</th>
              <th>RFI</th>
              <th>Net BB</th>
              <th title="At least ${PROFILE_MIN_SAMPLES.positionWinRate} hands in this seat">BB / 100</th>
            </tr>
          </thead>
          <tbody>
            ${profile.positions.map((row) => `<tr>
              <td><span class="pos-badge">${safe(row.position)}</span></td>
              <td>${row.hands}</td>
              <td>${row.vpip == null ? '—' : `${row.vpip}%`}</td>
              <td>${row.pfr == null ? '—' : `${row.pfr}%`}</td>
              <td>${row.rfi == null ? '—' : `${row.rfi}%`}</td>
              <td class="pos-net ${row.netBB > 0 ? 'positive' : row.netBB < 0 ? 'negative' : ''}">${row.hands ? `${signed(row.netBB)}` : '—'}</td>
              <td class="pos-net ${row.bbPer100 > 0 ? 'positive' : row.bbPer100 < 0 ? 'negative' : ''}">${row.bbPer100 == null ? '—' : signed(row.bbPer100)}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </section>
  </div>`;
}

function renderHandReviewTab({ reviewHands = [], profileReviewPage = 0, sampleLoaded = false, uploadedCount = 0 }) {
  if (!reviewHands.length) {
    return '<section class="panel"><p class="profile-empty-note">No hands to review.</p></section>';
  }
  const pageSize = 20;
  const page = Math.max(0, Math.min(profileReviewPage, Math.ceil(reviewHands.length / pageSize) - 1));
  const start = page * pageSize;
  const end = Math.min(start + pageSize, reviewHands.length);
  const featured = keyPots(reviewHands);
  const handRows = (hands) => hands.map((hand) => `<div class="notable-hand-row">
    <div class="notable-hand-left">
      <span class="pos-badge">${safe(hand.heroPosition)}</span>
      <div class="hand-cards-mini">${hand.heroCards.map(miniCard).join('')}</div>
      <div class="notable-hand-meta">
        <strong>vs ${safe(hand.opponentPosition)} · ${safe(titleCase(hand.streetReached))} · ${number(hand.potBB)} BB pot</strong>
        <div class="notable-board-row">
          ${hand.board.map(miniCard).join('')}
          <span class="notable-site-tag">${safe(hand.site)} #${safe(hand.id)}</span>
        </div>
      </div>
    </div>
    <div class="notable-hand-right">
      <span class="notable-hand-net ${hand.netBB > 0 ? 'positive' : hand.netBB < 0 ? 'negative' : ''}">${signed(hand.netBB)} BB</span>
      <button type="button" class="button button-subtle" data-replay-hand="${safe(hand.id)}" data-replay-site="${safe(hand.site)}">Study spot ${icon('chevron', 13)}</button>
    </div>
  </div>`).join('');
  return `<section class="panel" aria-labelledby="notable-heading">
    <div class="panel-heading compact-heading">
      <h2 id="notable-heading" tabindex="-1">${sampleLoaded ? 'Demo hands' : uploadedCount ? 'All imported hands' : 'Training hands'}</h2>
      <span class="heading-count">${number(reviewHands.length)}</span>
    </div>
    ${featured.length ? `<details class="key-pots"><summary>Key pots (${featured.length} of ${reviewHands.length})</summary>
      <p>Up to five losses over 2 BB and three wins over 3 BB.</p>
      <div class="notable-hands-list">${handRows(featured)}</div></details>` : ''}
    <div class="notable-hands-list">${handRows(reviewHands.slice(start, end))}</div>
    ${reviewHands.length > pageSize ? `<nav class="profile-hand-pages" aria-label="Hand review pages">
      <button type="button" class="button button-muted" data-profile-review-page="${page - 1}" ${page === 0 ? 'disabled' : ''}>Previous</button>
      <span role="status">${number(start + 1)}–${number(end)} of ${number(reviewHands.length)}</span>
      <button type="button" class="button button-muted" data-profile-review-page="${page + 1}" ${end === reviewHands.length ? 'disabled' : ''}>Next</button>
    </nav>` : ''}
  </section>`;
}

export function renderProfile(profile, uiState = {}) {
  const activeTab = uiState.profileTab || 'overview';
  const tabs = [
    { id: 'overview', label: 'Leaks & Strengths' },
    { id: 'stats', label: 'Stats & Seats' },
    { id: 'hands', label: 'Hand Review' },
  ];
  const hasActivity = profile.totals.hands > 0 || profile.drillSummary.total > 0 || uiState.reviewHands?.length > 0;

  return `<div class="profile-page">
    <div class="room-header">
      <h1>Player Profile</h1>
      <div class="heading-actions">
        <button type="button" class="button button-ghost challenge-btn" data-command="share-challenge">${icon('share', 15)} Challenge a friend</button>
      </div>
    </div>

    ${renderAccountPanel(uiState)}
    ${renderPlayerSummary(uiState.summary, { ...uiState.summaryAi, sampleCount: uiState.sampleLoaded && !uiState.uploadedCount ? profile.totals.hands : 0 })}
    ${renderNextDrill(uiState)}
    ${renderImportArea(uiState)}
    ${uiState.preferences ? `<div class="profile-learning setup-actions">
      <label class="setup-field"><span>Experience</span><select data-profile-skill>
        <option value="" disabled ${uiState.preferences.skillLevel ? '' : 'selected'}>Choose your level</option>
        ${SKILL_LEVELS.map(({ id, label }) => `<option value="${id}" ${id === uiState.preferences.skillLevel ? 'selected' : ''}>${safe(label)}</option>`).join('')}
      </select></label>
      <button type="button" class="button button-muted" data-command="basics-start">${uiState.preferences.basicsCompleted ? 'Review Hold’em basics' : 'Hold’em basics'}</button>
    </div>` : ''}
    ${uiState.sampleLoaded && !uiState.uploadedCount ? '<p class="profile-empty-note">Sample session · demo hands</p>' : ''}
    ${hasActivity ? `
    ${renderKpis(profile, uiState)}
    ${renderUnlockTracker(profile)}

    <div class="subtle-tabs" role="tablist" aria-label="Profile sections">
      ${tabs.map((tab) => `<button type="button" role="tab" class="subtle-tab ${activeTab === tab.id ? 'active' : ''}" data-profile-tab="${tab.id}" aria-selected="${activeTab === tab.id}">${tab.label}</button>`).join('')}
    </div>

    ${activeTab === 'stats'
      ? renderStatsAndSeatsTab(profile)
      : activeTab === 'hands'
        ? renderHandReviewTab(uiState)
        : renderLeaksAndStrengthsTab(profile, uiState)}` : ''}
  </div>`;
}
