/**
 * @module app
 * RangeLab main application controller, state container (`S`), and unified event delegator.
 *
 * File Organization & Navigation Map:
 * 1. Storage & Settings Persistence (`readStoredJson`, `writeStoredJson`, `loadSettings`, `saveSettings`)
 * 2. Application State (`S`) & Active Spot Resolution (`currentSpot`, `activeStrategy`, `resetViewState`)
 * 3. Live Hand Simulator & Paced Opponent Playback (`startSimulatedHand`, `schedulePlayback`, `stepSimulation`)
 * 4. Practice Mode & 50/50 Profile Drill Queue (`startMixedDrill`, `loadPatternNode`, `startProfileSpotDrill`)
 * 5. Hero Action Execution & Verdict Grading (`chooseAction`, `selectAction`, `toggleRaiseControls`, `setSliderBb`)
 * 6. Pre-Decision Checks & Post-Hand Analysis Pop-Ups (`renderPreActFloatingModal`, `renderTrainingAnalysis`)
 * 7. Root Render Loop & Targeted Patchers (`render`, `renderTraining`, `patchCustomSizing`, `patchSolverResult`)
 * 8. Unified Document Event Delegation (`click`, `input`, `change`, `submit`, `keydown` listeners)
 *
 * Event Delegation Contract (`data-*` attributes on DOM elements):
 * - `[data-tab]`           : Switch top-level room (`training`, `profile`, `coach`, `ranges`, `study`)
 * - `[data-command]`       : Execute controller command (`deal-hand`, `repeat-spot`, `toggle-raise`,
 *                            `submit-raise`, `open-preact`, `open-analysis`, `open-settings`, etc.)
 * - `[data-action]`        : Choose a discrete hero table action (`Fold`, `Check`, `Call`, `Bet …`, `Raise …`)
 * - `[data-size-stop]`     : Snap bet slider to a pot-% stop or `"all-in"`
 * - `[data-seat-index]`    : Open or cycle opponent archetype popover on a table seat
 * - `[data-preact-id]`     : Answer an inline or pop-up pre-decision question
 * - `[data-graph-*]`       : Filter, select, or drill nodes in the Decision Graph (`Study` / `My play` / `Map`)
 * - `[data-profile-action]`: Import/clear/filter hand histories or launch personal profile drills
 * - `[data-coach-*]`      : Coach tab: reply in the lesson (`choice`), open a topic, next lesson, full map
 *
 * Multi-Device & iPhone / iOS Native Packaging Invariants:
 * - Touch-first delegation: All controls use standard `click`/`input`/`change` delegation with
 *   `touch-action: manipulation` and `focus({ preventScroll: true })` so iOS Safari / WKWebView
 *   never triggers double-tap zoom or unexpected viewport scroll jumps.
 * - Offline & WebView safe: training data and imported hand histories live in `localStorage`
 *   only. Imported hands are never sent to any server (see `src/privacy.js`).
 */
// First import: installs the page's privacy policy before any other module runs.
import './privacy.js';
import {
  MAX_PLAYERS, MIN_PLAYERS, createSpot, getSpots, legalActions, positionsFor, preflopCommitted, registerSpot, updateSpot,
} from './game.js';
import { betSizeBounds, calculateStrategy, createDatasetProvider, evaluateCustomSizing, leadingAction, sizeGrade, sizingGuide, actionTone } from './strategy.js';
import { createRealSolver, workerRunner } from './real-solver.js';
import { buildFeatures } from './build-features.js';
import { actionLabel, actionTones, coachingPanel, distributionPanel, icon, roomData, roomHeader, safe, scenarioButton, sidebar, solverConfidenceBadge, strategyStudyContent, titleCase } from './ui.js';
import { createSolverRouter } from './solver-routing.js';
import { createGtopenPreflopProvider, GTOPEN_PACKS } from './gtopen-preflop.js';
import { createFlopPackProvider, FLOP_PACK_URL } from './flop-packs.js';
import { drawGraphEdges, renderGraph as renderKnowledgeGraph, renderPatternLesson, renderRanges, renderScenarioEditor } from './explorer.js';
import { SIZING_TRACK_MAX, nearestStop, potRulerMarks, potSizingMarks, sizingStops, sizingTrack, stopPercent, trackSize } from './sizing-stops.js';
import { createPracticeMix, nextMixedSpot, practiceSpotKey, repeatSpot, similarSpot } from './practice.js';
import { graphClick, renderGraph } from './graph.js';
import {
  GRAPH_NODES,
  buildPersonalGraph,
  buildSpotFromGraphNode,
  classifyDrillToGraphNode,
  filterGraph,
  getGraphNode,
  getNextPatternId,
} from './knowledge-graph.js';
import {
  PROFILES, PROFILE_IDS, advance, advanceFrames, applyHeroAction, applyHeroActionFrames, chenScore, heroSeat, heroToAct, newHand, snapshot, toSpot,
} from './simulation.js';
import { card as cardHtml, renderHandLog, renderTable, winSparks } from './table.js';
import { handRecap, narrowSpotRanges } from './range-recap.js';
import { rangeRead, rangeSummary, decidingFactor, explanationNeed, handKind } from './hand-read.js';
import { decisionInsight, insightHtml, installGlossary } from './insight.js';
import { createReasoner } from './reasoning.js';
import { QUESTION_TYPES, allAnswered, answerQuestion, buildPreActQuestions, headsUpOpponent, opponentLine, perceivedRange, renderActionTrail, renderAsk as renderPreActAsk, renderLineStrip, renderRangeFeedback, renderReview as renderPreActReview } from './pre-act-questions.js';
import { VERDICT_WORD, verdictCard } from './verdict.js';
import { play as sfx, setSound, soundOn } from './sound.js';
import { analyzeProfile, classifyDrillDomain, decodeHandHistory, HAND_HISTORY_IMPORT_VERSION, handToProfileRecord, parseHandHistory, PROFILE_MIN_SAMPLES } from './hand-history.js';
import { renderProfile } from './profile-ui.js';
import { shareChallenge } from './share.js';
import { isSampleHand, nextProfileDrill, profileDrillSpot } from './profile-practice.js';
import { buildProfileSummary, generateProfileSummary, onDeviceAiAvailability } from './profile-summary.js';
import { createAccountClient } from './account.js';
import { createBasicsCourse, renderBasicsCourse, updateBasicsCourse } from './basics-course.js';
import { renderAccountPanel, renderOnboarding, SKILL_LEVELS, toggleOnboardingSource } from './onboarding.js';
import { accountErrorMessage } from './supabase-account.js';
import { buildCoachProfile, coachStreak } from './coach-profile.js';
import { advanceLesson, lessonLogEntry, pickNextLesson, startLesson } from './coach-lessons.js';
import { coachPages, renderCoach } from './coach-ui.js';
import { chromeVoice } from './coach-voice.js';
import { dealFiftyFifty, gradeFiftyFifty } from './fifty-fifty.js';
import { renderFifty } from './fifty-ui.js';
import {
  DAILY_COUNT, DAILY_EPOCH, dailyActionLog, dailySetForDate, formatDailyShareText,
  isValidDateString, scoreDailyDecision, summarizeDailyRun, utcDateString,
} from './daily-puzzles.js';
import {
  renderDailyHeader, renderDailyReviewBanner, renderDailyScorecard,
} from './daily-ui.js';
import { applyStreak, createBoards, normalizeStreaks, streakKind } from './leaderboards.js';
import { boardsDialogHtml, flameSvg } from './leaderboards-ui.js';

const STORAGE_KEY = 'rangelab.settings.v2';
const STORAGE_DRILLS_KEY = 'rangelab.drillHistory';
const STORAGE_HANDS_KEY = 'rangelab.uploadedHands';
const STORAGE_TRAINING_HANDS_KEY = 'rangelab.trainingHands';
const STORAGE_FILES_KEY = 'rangelab.uploadedFiles';
const STORAGE_PRACTICE_FIRST = 'rangelab.practiceFirst';
const STORAGE_PROFILE_AI = 'rangelab.profileAiSummary';
const STORAGE_MISTAKES_KEY = 'rangelab.mistakeBank';
const STORAGE_ONBOARDING_KEY = 'rangelab.onboarding';
const STORAGE_DAILY_RUNS_KEY = 'rangelab.dailyRuns.v1';
// The Coach's lesson log: what was taught and when, so it can follow up on the same spot.
const STORAGE_COACH_KEY = 'rangelab.coachLog';
// The Coach's voice the player picked: 'scripted' or 'chrome' (Chrome's on-device model).
const STORAGE_COACH_VOICE = 'rangelab.coachVoice';
// The 50/50 tab's running score: pairs matched right, pairs played, the streak and the best streak.
const STORAGE_FIFTY_KEY = 'rangelab.fifty.v1';
// The UTC puzzle date on which the "play today's Daily" prompt last opened, so it shows once a day.
const STORAGE_DAILY_PROMPT_KEY = 'rangelab.dailyPrompt.v1';

function readStoredJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    const value = raw ? JSON.parse(raw) : fallback;
    // Stored data can be stale or hand-edited: keep the fallback's shape (a list stays a list).
    if (Array.isArray(fallback)) return Array.isArray(value) ? value.filter((item) => item && typeof item === 'object') : fallback;
    return value ?? fallback;
  } catch { return fallback; }
}
function writeStoredJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
const SUITS = { s: '♠', h: '♥', d: '♦', c: '♣' };
const ROOMS = ['preflop', 'postflop', 'hand'];
const cardText = (c) => `${c[0] === 'T' ? '10' : c[0]}${SUITS[c[1]] ?? ''}`;
const round2 = (n) => Math.round(n * 100) / 100;

function readSettings() {
  try { const v = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
}
function saveSettings() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      players: S.players, stackDepth: S.stackDepth, profiles: S.profiles, speed: S.speed, showSeatTags: S.showSeatTags, fourColorDeck: S.fourColorDeck, exploitMode: S.exploitMode, dealMode: S.dealMode,
      ...S.questions,
    }));
  } catch { /* storage unavailable */ }
}

const saved = readSettings();
const storedHands = readStoredJson(STORAGE_HANDS_KEY, []);
const oldSampleHands = storedHands.filter(isSampleHand);
// Imported hands are kept only in this browser, signed in or not. They are never uploaded.
const localHands = storedHands.filter((hand) => !isSampleHand(hand));
const localFiles = readStoredJson(STORAGE_FILES_KEY, []).filter((file) => file.source !== 'sample'
  && !(oldSampleHands.length && file.name === 'sample-6max-session.txt'));
const accountClient = createAccountClient();
const boards = createBoards({ accountClient, currentUser: () => S.account.user });
const STORAGE_RANKED_STREAKS = 'rangelab.rankedStreaks';
let pendingPreferences = {};
let savingPreferences = false;
const S = {
  mode: 'preflop',
  room: 'preflop',
  players: Number.isInteger(saved.players) && saved.players >= MIN_PLAYERS && saved.players <= 9 ? saved.players : 6,
  stackDepth: [40, 100, 200].includes(saved.stackDepth) ? saved.stackDepth : 100,
  profiles: saved.profiles && typeof saved.profiles === 'object' ? saved.profiles : {},
  speed: Number.isFinite(saved.speed) ? Math.max(0, Math.min(3000, saved.speed)) : 480,
  replaySpeedOverride: null,
  showSeatTags: saved.showSeatTags ?? true,
  fourColorDeck: saved.fourColorDeck !== false,
  exploitMode: Boolean(saved.exploitMode),
  // Full-hand room deals: 'playable' (your first decision is not a fold) or 'random' (any deal).
  dealMode: saved.dealMode === 'random' ? 'random' : 'playable',
  mistakeBank: readStoredJson(STORAGE_MISTAKES_KEY, []),
  // Pre-act question types (pre-act-questions.js), each on unless switched off in Settings.
  questions: Object.fromEntries(QUESTION_TYPES.map((t) => [t.id, saved[t.id] !== false])),
  // Questions may be prepared during replay. The player opens them once the table reaches their turn.
  preAct: null,
  hand: null,
  view: null,
  ticker: '',
  realSpot: null,
  realResult: null,
  spot: null,
  result: null,
  previous: null,
  deltaReason: '',
  logOpen: null,
  rangesOpen: false,
  siteGuideOpen: false,
  editorOpen: false,
  scenarioInputTimer: null,
  renderedBoard: [],
  profileTab: 'overview',
  profileReviewPage: 0,
  pasteText: '',
  showAllLeaks: false,
  importOpen: false,
  whatIf: false,
  raiseOpen: false,
  raiseSize: null,
  sizeHint: false,
  sizeHintFor: null,
  graphView: 'learn',
  learnNodeId: null,
  activePatternId: null,
  graphShowAll: false,
  graphFilters: { players: 'all', potType: 'all', position: 'all' },
  graphSelected: null,
  feedback: null,
  analysisDismissed: false,
  preActDismissed: false,
  practice: null,
  reviewReplay: null,
  reviewOpen: false,
  openSeat: null,
  playing: false,
  decisionBeat: false,
  playbackPosition: null,
  frames: [],
  timer: null,
  onPlaybackDone: null,
  replaySkippable: false,
  // hands / net: full hands finished this session and your result in BB; bySpot: decisions and
  // in-strategy decisions by situation (leakOf), for the session panel.
  session: { decisions: 0, matched: 0, evLoss: 0, streak: 0, history: [], handsWithDecisions: 0, hands: 0, net: 0, bySpot: {}, rangeQuestions: { answered: 0, correct: 0 } },
  bestStreak: Number(readStoredJson('rangelab.bestStreak', 0)) || 0,
  // Ranked streaks for the all-time leaderboards (see leaderboards.js): run and best, per kind.
  streaks: normalizeStreaks(readStoredJson(STORAGE_RANKED_STREAKS, null)),
  streakKind: 'preflop',
  boards: { open: false, tab: 'preflop', data: { daily: null, preflop: null, postflop: null } },
  tablePrev: null,
  hudStreak: 0,
  solver: null,
  bundledReference: null,
  awaitingSolve: null,
  solveState: null,
  solverName: '',
  coach: null,
  coachStatus: 'idle',
  coachRequest: 0,
  settingsOpen: false,
  settingsNote: '',
  // Player Profile room (hand-history leak finder, built by the Antigravity workstream).
  profileHands: [...localHands],
  sampleHands: oldSampleHands,
  trainingHands: readStoredJson(STORAGE_TRAINING_HANDS_KEY, []),
  profileFiles: [...localFiles],
  account: {
    provider: accountClient.provider, email: accountClient.email, google: accountClient.google,
    status: 'loading', user: null,
    authMode: 'signup', login: '', passwordOpen: false, dialogOpen: false,
    authBusy: false, authNotice: null,
  },
  preferences: readStoredJson(STORAGE_ONBOARDING_KEY, {}),
  onboardingStage: null,
  basicsCourse: null,
  drillHistory: readStoredJson(STORAGE_DRILLS_KEY, []),
  // Coach tab: the open lesson and the lesson log (coach-lessons.js).
  tutor: { lesson: null, log: readStoredJson(STORAGE_COACH_KEY, []), topicsOpen: false, history: [], gameOpen: false, minimized: false },
  // 50/50 tab: the pair on screen, the player's picks once they answer, and the score.
  fifty: { deal: null, picks: null, loading: false, seen: [], score: readStoredJson(STORAGE_FIFTY_KEY, { right: 0, played: 0, streak: 0, best: 0 }) },
  activeSiteGuide: 'pokerstars',
  heroFilter: '',
  uploadNotice: null,
  importing: false,
  profilePracticeLoading: false,
  profilePracticeNotice: '',
  profileAiSaved: readStoredJson(STORAGE_PROFILE_AI, null),
  profileAiTask: null,
  profileAiNotice: null,
  profileAiConfirm: null,
  daily: {
    date: utcDateString(),
    set: null,
    index: 0,
    view: 'play',
    startedAt: null,
    runs: readStoredJson(STORAGE_DAILY_RUNS_KEY, {}),
    liveFeedback: null,
    shareCopied: false,
    shareTimer: null,
    leaderboard: null,
    handleDraft: '',
    handleSaving: false,
    handleNotice: '',
    promptOpen: false,
  },
};
// Imported hands must never leave the device, so no remote coaching endpoint is used.

const root = () => document.getElementById('app-root');
const handKey = (hand) => `${hand.site}:${hand.id}`;
const importFileKey = (file) => `${file.site}:${file.name}`;
const localProfileKey = (key) => S.account.user ? `${key}.${S.account.user.id}` : key;

function setupView() {
  return {
    account: S.account,
    preferences: S.preferences,
    preferencesPending: Object.keys(pendingPreferences).length > 0 && !savingPreferences,
  };
}

function refreshProfile() {
  if (S.mode === 'profile') render({ animate: false });
}

async function standaloneAuth(action, fields = {}) {
  const { account } = S;
  if (account.provider !== 'supabase' || account.authBusy) return;
  account.authBusy = true;
  account.authNotice = null;
  refreshAccountViews();
  try {
    if (action === 'signout') {
      await accountClient.signOut();
      window.location.reload();
      return;
    }
    if (action === 'google') {
      await accountClient.signInGoogle(window.location.href);
      return;
    }
    if (action === 'password') {
      await accountClient.changePassword(fields.password);
      account.passwordOpen = false;
      account.authNotice = { text: 'Password saved. Use it with your username or email to sign in.' };
      return;
    }
    if (action === 'signup') await accountClient.signUp(fields.login, fields.password);
    else await accountClient.signInPassword(fields.login, fields.password);
    // Reload so every room picks up this account's saved settings and scores.
    window.location.reload();
  } catch (error) {
    account.authNotice = { error: true, text: action === 'signout' ? 'Could not sign out. Try again.'
      : action === 'google' ? 'Sign-in could not start. Try again.'
      : error?.message?.startsWith('Use 3') ? error.message : accountErrorMessage(error, action) };
  } finally {
    account.authBusy = false;
    refreshAccountViews();
  }
}

function refreshAccountViews() {
  if (S.mode === 'profile' || S.account.dialogOpen) render({ animate: false });
}

// Show the signed-in name (or Sign in) without redrawing a table that is mid-hand.
function refreshSidebar() {
  const current = root()?.querySelector('.sidebar');
  if (current) current.outerHTML = sidebar(S.mode, S.players, S.account);
}

function openAccount(mode) {
  if (S.account.provider !== 'supabase') return setRoom('profile');
  S.account.dialogOpen = true;
  if (mode) S.account.authMode = mode;
  S.account.authNotice = null;
  render({ animate: false });
  document.querySelector('#account-dialog input:not([disabled])')?.focus();
}

async function syncPreferences() {
  if (!S.account.user || savingPreferences || !Object.keys(pendingPreferences).length) return;
  savingPreferences = true;
  try {
    while (Object.keys(pendingPreferences).length) {
      const sent = { ...pendingPreferences };
      await accountClient.savePreferences(sent);
      for (const [key, value] of Object.entries(sent)) {
        if (pendingPreferences[key] === value) delete pendingPreferences[key];
      }
    }
  } catch {
    // Choices made in this visit stay active and can be retried from the profile.
  } finally {
    savingPreferences = false;
    if (Object.keys(pendingPreferences).length) refreshProfile();
  }
}

function setPreferences(changes) {
  S.preferences = { ...S.preferences, ...changes };
  if (!S.account.user) {
    writeStoredJson(STORAGE_ONBOARDING_KEY, S.preferences);
    return;
  }
  Object.assign(pendingPreferences, changes);
  void syncPreferences();
}

async function initializeAccount(room) {
  const search = new URLSearchParams(window.location.search);
  const authReturn = S.account.provider === 'supabase' && ['code', 'error', 'error_code'].some((name) => search.has(name));
  try {
    const { user, preferences } = await accountClient.getAccount();
    S.account.user = user;
    S.account.status = 'ready';
    if (authReturn && !user) {
      S.account.authMode = 'signin';
      S.account.authNotice = { error: true, text: 'That sign-in link could not be used. Sign in with your username or email and password.' };
    }
    if (user) {
      S.preferences = preferences ?? {};
      S.trainingHands = readStoredJson(localProfileKey(STORAGE_TRAINING_HANDS_KEY), []);
      S.drillHistory = readStoredJson(localProfileKey(STORAGE_DRILLS_KEY), []);
      S.mistakeBank = readStoredJson(localProfileKey(STORAGE_MISTAKES_KEY), []);
      S.tutor = { lesson: null, log: readStoredJson(localProfileKey(STORAGE_COACH_KEY), []), topicsOpen: false, history: [], gameOpen: false, minimized: false };
      S.profileAiSaved = readStoredJson(localProfileKey(STORAGE_PROFILE_AI), null);
      if (S.mode === 'daily' && S.daily.view === 'summary') void loadDailyBoard(S.daily.date, dailyRunFor(S.daily.date));
    }
  } catch {
    S.account.status = 'unavailable';
  }
  refreshSidebar();

  if (S.mode !== 'profile') return;
  if ((!S.profileHands.length || S.preferences.skillLevel) && !S.preferences.onboardingCompleted
    && (S.account.user || !readStoredJson(STORAGE_PRACTICE_FIRST, false))) {
    S.onboardingStage = S.preferences.skillLevel ? 'source' : 'level';
  } else if (!room) {
    return setRoom('preflop', { initial: true });
  }
  refreshProfile();
}

function renderSetup(selector = '#setup-heading') {
  render({ animate: false });
  const target = root()?.querySelector(selector);
  if (target?.matches('h1, h2')) target.tabIndex = -1;
  target?.focus({ preventScroll: true });
  if (target?.matches('h1, h2')) target.scrollIntoView({ block: 'nearest' });
}

function finishOnboarding(practice = false) {
  setPreferences({ onboardingCompleted: true });
  S.onboardingStage = null;
  if (practice) return setRoom('preflop');
  syncUrl();
  renderSetup('#profile-drill-heading');
}

async function clearImportedHands() {
  if (S.importing) return;
  writeStoredJson(STORAGE_HANDS_KEY, []);
  writeStoredJson(STORAGE_FILES_KEY, []);
  S.profileHands = [];
  S.profileFiles = [];
  S.sampleHands = [];
  try { sessionStorage.removeItem('rangelab.sampleLoaded'); } catch { /* ignore */ }
  clearProfileAi();
  S.uploadNotice = { type: 'ok', text: 'Cleared imported hand history files.' };
  refreshProfile();
}

// ---------- real solver: b-inary/postflop-solver (AGPL-3.0) as WebAssembly in a worker ----------
// Work through the sources available for the actual decision, with the estimate as a final fallback.
export const SOURCE_CODE_URL = './rangelab-source.tar.gz';
const REAL = buildFeatures.liveSolver && typeof Worker === 'function' && typeof WebAssembly === 'object'
  ? createRealSolver({ runAsync: workerRunner(new URL('./solver-worker.js', import.meta.url)) })
  : null;
const SOLVERS = createSolverRouter([
  { lookup: (spot) => S.bundledReference?.(spot) },
  REAL && { lookup: REAL.provider, status: REAL.status, solve: REAL.solve },
  { lookup: (spot) => { loadGtopenPreflop(spot?.stackDepth).catch(() => {}); return S.gtopenPreflop?.(spot) ?? null; } },
  { lookup: (spot) => { if (spot?.street === 'flop') loadFlopPack(); return S.flopPack?.(spot) ?? null; } },
  { lookup: (spot) => S.solver?.(spot) },
]);
const isMixedPractice = (spot) => S.practice?.mode === 'mix' && S.practice.round.spot === spot;
const solverForSpot = (spot) => isMixedPractice(spot) ? S.practice.mix.provider : SOLVERS.provider;
// GTOpen packs load per stack depth: the first lookup at a new depth starts the download and
// falls through to the next solver until the pack arrives. A pack that fails to load is not
// requested again this session.
const gtopenPacks = new Map();
function loadGtopenPreflop(stackDepth = S.stackDepth) {
  const wanted = GTOPEN_PACKS.filter(({ stack }) => stack === stackDepth);
  return Promise.all(wanted.map(({ url }) => {
    if (!gtopenPacks.has(url)) {
      gtopenPacks.set(url, fetch(url).then(async (response) => {
        if (!response.ok) throw new Error(`GTOpen preflop pack unavailable: ${url}`);
        const pack = await response.json();
        gtopenPacks.set(url, pack);
        const loaded = GTOPEN_PACKS.map((entry) => gtopenPacks.get(entry.url)).filter((entry) => entry?.nodes);
        S.gtopenPreflop = createGtopenPreflopProvider(loaded);
        const spot = S.spot;
        if (spot && !isMixedPractice(spot) && S.gtopenPreflop(spot) && refreshSolvedSpot(spot)) render({ animate: false });
        else refreshGraphStudy();
        refreshCoachLesson();
        return pack;
      }).catch(() => { gtopenPacks.set(url, null); }));
    }
    return gtopenPacks.get(url);
  })).then(() => S.gtopenPreflop);
}
// The precomputed flop pack loads on the first flop decision.
let flopPackLoad;
function loadFlopPack() {
  flopPackLoad ??= fetch(FLOP_PACK_URL).then(async (response) => {
    if (!response.ok) throw new Error('Flop pack unavailable');
    S.flopPack = createFlopPackProvider(await response.json());
    const spot = S.spot;
    if (spot && !isMixedPractice(spot) && S.flopPack(spot) && refreshSolvedSpot(spot)) render({ animate: false });
    else refreshGraphStudy();
  }).catch(() => {});
  return flopPackLoad;
}
// The Decision graph's Study panels read the same solver router as the trainer. A pack that arrives
// after the graph was drawn must redraw it, or Study keeps showing the earlier estimate (a different
// mix and 1 confidence bar) for a spot the trainer grades from the solve (FB-03).
function refreshGraphStudy() {
  if (S.mode !== 'graph') return;
  const open = [...document.querySelectorAll('details.strategy-study[open]')].map((d) => d.dataset.studySpot);
  render({ animate: false });
  for (const id of open) document.querySelector(`details.strategy-study[data-study-spot="${CSS.escape(id)}"]`)?.setAttribute('open', '');
}
let referencePackLoad;
function loadBundledReference() {
  referencePackLoad ??= fetch('./data/solver-drills/river-100bb.json').then(async (response) => {
    if (!response.ok) throw new Error('River dataset unavailable');
    S.bundledReference = createDatasetProvider(await response.json(), { verified: true });
    return S.bundledReference;
  }).catch((error) => { referencePackLoad = null; throw error; });
  return referencePackLoad;
}
// Reasoned explanations (reasoning.js): nearby hands in your range solved at the same decision, in
// the background once the explanation is on screen; the explanation re-renders when they are in.
const REASON = REAL ? createReasoner({
  solve: (state) => REAL.solve(state, { curve: false }),
  onReady: (spot) => { if (!S.playing && (visibleReview()?.spot === spot || S.spot === spot)) render({ animate: false }); },
}) : null;
function refreshSolvedSpot(spot) {
  if (S.feedback?.spot === spot || S.practice?.feedback?.spot === spot || S.daily.liveFeedback?.feedback?.spot === spot) return false;
  const exploit = S.mode === 'daily' ? false : S.exploitMode;
  if (S.realSpot === spot) {
    const fresh = calculateStrategy(spot, SOLVERS.provider, { exploit });
    if (S.result === S.realResult) S.result = fresh;
    S.realResult = fresh;
  } else if (S.spot === spot) {
    S.result = calculateStrategy(spot, SOLVERS.provider, { group: S.result?.grouped, exploit });
    if (S.whatIf && !S.practice) requestCoaching();
  } else return false;
  S.sizeHintFor = null;
  return true;
}

// A live solve refines the first numbers shown for a spot. Until it lands they are marked
// provisional, and when it replaces them the dialog says so (FB-04): nothing changes silently.
function solveLive(spot) {
  if (isMixedPractice(spot) || !SOLVERS.canPrepare(spot)) { if (S.solveState?.spot === spot) S.solveState = null; return; }
  const previous = SOLVERS.provider(spot);
  const before = S.spot === spot ? S.result?.confidence?.bars ?? null : null;
  S.solveState = { spot, status: 'pending', from: before };
  SOLVERS.prepare(spot).then((record) => {
    const state = S.solveState?.spot === spot ? S.solveState : null;
    if (record && record !== previous && refreshSolvedSpot(spot)) {
      if (state) S.solveState = { spot, status: 'revised', from: state.from, to: S.result?.confidence?.bars ?? null };
      render({ animate: false });
    } else if (state) {
      S.solveState = null;
      render({ animate: false });
    }
  });
}

function solveNotice(spot) {
  const state = S.solveState?.spot === spot ? S.solveState : null;
  if (!state) return '';
  if (state.status === 'pending') {
    return '<p class="solve-notice is-pending" role="status"><b>Provisional</b> These figures are a quick estimate while the exact solve runs. They will be replaced in a few seconds, and this note will say when.</p>';
  }
  const bars = state.from != null && state.to != null && state.from !== state.to ? ` Confidence went from ${state.from} to ${state.to} of 3 bars.` : '';
  return `<p class="solve-notice is-revised" role="status"><b>Updated</b> The exact solve finished and replaced the provisional figures, EVs and explanation.${bars}</p>`;
}

function solveStudy(details) {
  if (!details.open) return;
  const id = details.dataset.studySpot;
  const pattern = id.startsWith('kg-') && getGraphNode(id.slice(3));
  const spot = pattern ? buildSpotFromGraphNode(pattern.id, S.stackDepth) : createSpot(id);
  if (!SOLVERS.canPrepare(spot)) return;
  const body = details.querySelector('.strategy-study-body');
  if (body.querySelector('.study-solving')) return;
  body.insertAdjacentHTML('afterbegin', '<p class="study-solving" role="status">Solving this spot…</p>');
  SOLVERS.prepare(spot).then((result) => {
    if (!details.isConnected) return;
    if (result) body.innerHTML = strategyStudyContent(spot, SOLVERS.provider);
    else body.querySelector('.study-solving')?.remove();
  });
}
/** True (and re-runs `retry` when done) if the active decision is still being solved; waits at most 8 s. */
function waitForSolve(retry, spot = S.practice && !S.practice.feedback ? S.spot : S.realSpot) {
  if (!spot || isMixedPractice(spot) || !SOLVERS.canPrepare(spot)) return false;
  const pending = { ticker: S.ticker };
  S.awaitingSolve = pending;
  S.ticker = 'Solving…';
  render({ animate: false });
  SOLVERS.prepare(spot, { timeoutMs: 8000 }).then(() => {
    if (S.awaitingSolve !== pending) return;
    S.awaitingSolve = null;
    S.ticker = pending.ticker;
    if (!refreshSolvedSpot(spot)) return;
    retry();
  });
  return true;
}

// ---------- strategy ----------
function compute(spot, reason = '', { asWhatIf = false, group, comparisonModel } = {}) {
  const previous = S.result;
  const result = calculateStrategy(spot, comparisonModel ? comparisonModel.provider : solverForSpot(spot), { group, exploit: S.exploitMode });
  S.spot = spot;
  S.awaitingSolve = null;
  S.result = result;
  S.previous = previous?.actions.length && result.actions.length ? previous : null;
  S.deltaReason = S.previous ? reason : '';
  S.raiseOpen = false;
  S.raiseSize = null;
  if (!asWhatIf) { S.realSpot = spot; S.realResult = result; }
  if (!comparisonModel) solveLive(spot);
  S.coachStatus = 'idle';
  if (asWhatIf && !S.practice) requestCoaching();
}

function visibleReview() {
  if (S.mode === 'daily') return S.daily.liveFeedback?.feedback ?? null;
  if (S.practice) return S.practice.feedback;
  return (S.reviewReplay || S.hand?.complete) ? S.feedback : null;
}

function revealedStrategy() {
  if (S.mode === 'daily') return S.daily.liveFeedback?.feedback ?? null;
  if (S.whatIf && !S.practice && S.result) {
    return { spot: S.spot, result: S.result, previous: S.previous, deltaReason: S.deltaReason };
  }
  return visibleReview();
}

const sizeToSliderPos = (size, bounds) => Math.round(stopPercent(bounds.stops, size, bounds.track) / 100 * SIZING_TRACK_MAX);

function isDailyUnanswered() {
  if (S.mode !== 'daily' || S.daily.view !== 'play' || !S.daily.set) return false;
  const run = S.daily.runs[S.daily.date];
  return !run?.entries?.[S.daily.index];
}

function activeRaiseBounds() {
  if (S.mode === 'daily') {
    if (!isDailyUnanswered()) return null;
    if (!S.result?.actions.some(({ id }) => ['raise', 'bet-small', 'bet-large'].includes(id))) return null;
    return sliderBounds(S.spot);
  }
  const practice = S.practice && !S.practice.feedback;
  if (S.playing || (!practice && (S.reviewReplay || S.whatIf || !S.hand || S.hand.complete || !heroToAct(S.hand)))) return null;
  const spot = practice ? S.spot : S.realSpot;
  const result = practice ? S.result : S.realResult;
  if (!result?.actions.some(({ id }) => ['raise', 'bet-small', 'bet-large'].includes(id))) return null;
  return sliderBounds(spot);
}

/** Bet/raise bounds plus the slider's snap stops, for the form, the Hint and the verdict ruler. */
function sliderBounds(spot) {
  const bounds = spot && betSizeBounds(spot);
  if (!bounds || bounds.minSize >= bounds.maxSize) return null;
  const stops = sizingStops(bounds, spot);
  const marks = potSizingMarks(bounds, spot);
  const track = sizingTrack(stops, marks);
  const rulerMarks = potRulerMarks(bounds, spot, stops, track);
  return { ...bounds, committed: spot.heroCommitted ?? 0, pot: spot.pot, toCall: spot.toCall ?? 0,
    showPotShare: spot.pot > 0, stops, marks, rulerMarks, track };
}

/** The action buttons: with a bet slider available, the fixed bet sizes become one "Bet" button that opens it. */
function buttonActions(actions, bounds) {
  if (!bounds || bounds.isRaise) return actions;
  const bets = actions.filter((a) => a.id === 'bet-small' || a.id === 'bet-large');
  if (!bets.length) return actions;
  const merged = { id: 'bet-small', play: 'raise', label: 'Bet', frequency: Math.round(bets.reduce((t, a) => t + (a.frequency ?? 0), 0) * 10) / 10 };
  const out = [];
  for (const a of actions) {
    if (a.id === 'bet-small' || a.id === 'bet-large') { if (!out.includes(merged)) out.push(merged); } else out.push(a);
  }
  return out;
}

function toggleRaise(open) {
  const bounds = activeRaiseBounds();
  if (open && !bounds) return;
  if (open) S.openSeat = null;
  S.raiseOpen = open;
  S.raiseSize = null;
  render({ animate: false });
  // preventScroll: the sizer is a popup over the table, so focusing it must not jump the page.
  document.querySelector(open ? '[data-raise-slider]' : '[data-play="raise"]')?.focus({ preventScroll: true });
}

const sizingAction = (bounds) => (bounds.isRaise ? 'Raise to' : 'Bet');
const sizingPotShare = (size, bounds) => (size !== null && bounds.showPotShare && bounds.pot > 0
  ? `${Math.round(((size - bounds.toCall) / (bounds.pot + bounds.toCall)) * 100)}% pot` : '');

function updateRaiseSize(field) {
  const bounds = activeRaiseBounds();
  const form = field.closest('[data-raise-form]');
  if (!S.raiseOpen || !bounds || !form) return;
  const slider = form.querySelector('[data-raise-slider]');
  const amount = form.querySelector('[data-raise-amount]');
  const fromSlider = field === slider;
  const size = fromSlider
    ? trackSize(bounds.stops, bounds.track, slider.valueAsNumber, bounds)
    : amount.value && amount.validity.valid ? round2(amount.valueAsNumber - bounds.committed) : null;
  S.raiseSize = size;
  if (fromSlider && amount) amount.value = size === null ? '' : String(round2(size + bounds.committed));
  if (!fromSlider && slider && size !== null) slider.value = String(sizeToSliderPos(size, bounds));
  const total = size === null ? null : round2(size + bounds.committed);
  const pct = form.querySelector('[data-raise-pct]');
  if (pct) {
    const share = sizingPotShare(size, bounds);
    pct.textContent = share || '—';
    pct.classList.toggle('is-empty', !share);
  }
  if (slider) {
    slider.classList.toggle('is-unset', size === null);
    slider.setAttribute('aria-valuetext', size === null ? 'No size selected' : `${total} big blinds`);
    const progress = size === null ? 0 : slider.valueAsNumber / Math.max(1, Number(slider.max)) * 100;
    slider.parentElement.style.setProperty('--sizing-progress', `${progress}%`);
  }
  const submit = form.querySelector('[type="submit"]');
  if (submit) {
    submit.disabled = size === null;
    submit.textContent = total === null ? 'Choose size' : `${sizingAction(bounds)} ${total} BB`;
  }
}

function bindSizingSwipe() {
  let swipe = null;
  let suppressClick = false;

  document.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary) return;
    swipe = null;
    suppressClick = false;
    if (event.pointerType !== 'touch' || event.target?.closest?.('input')) return;
    const slider = document.querySelector('[data-raise-slider]');
    if (slider) swipe = { id: event.pointerId, x: event.clientX, y: event.clientY, position: slider.valueAsNumber, slider, active: false };
  }, true);

  document.addEventListener('pointermove', (event) => {
    if (!swipe || event.pointerId !== swipe.id || !swipe.slider.isConnected) return;
    const dx = event.clientX - swipe.x;
    const dy = event.clientY - swipe.y;
    if (!swipe.active) {
      if (Math.abs(dy) >= 10 && Math.abs(dy) >= Math.abs(dx)) { swipe = null; return; }
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
      swipe.active = true;
    }
    if (event.cancelable) event.preventDefault();
    const { slider } = swipe;
    const last = Number(slider.max);
    const next = Math.round(swipe.position + dx / Math.max(1, slider.clientWidth) * last);
    slider.value = String(Math.min(last, Math.max(0, next)));
    updateRaiseSize(slider);
  }, { capture: true, passive: false });

  const end = (event) => {
    if (swipe?.id !== event.pointerId) return;
    suppressClick = swipe.active;
    swipe = null;
  };
  document.addEventListener('pointerup', end, true);
  document.addEventListener('pointercancel', end, true);
  document.addEventListener('click', (event) => {
    if (!suppressClick || event.detail === 0) return;
    suppressClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
}

async function requestCoaching() {
  const revealed = revealedStrategy();
  if (!S.coach || !revealed?.result.actions.length) { S.coachStatus = 'idle'; return; }
  const ticket = ++S.coachRequest;
  const base = revealed.result;
  S.coachStatus = 'loading';
  try {
    const reply = await S.coach(revealed.spot, base);
    if (ticket !== S.coachRequest || revealedStrategy()?.result !== base) return;
    const notes = new Map(reply.actions.map((a) => [a.id, a]));
    const coached = { ...base, summary: reply.summary, pivot: reply.pivot, actions: base.actions.map((a) => (notes.has(a.id) ? { ...a, ...notes.get(a.id) } : a)) };
    if (S.result === base) S.result = coached;
    if (S.realResult === base) S.realResult = coached;
    if (revealed.action) {
      revealed.result = coached;
      revealed.best = leadingAction(coached.actions);
    }
    S.coachStatus = notes.has(leadingAction(base.actions)?.id) ? 'ready' : 'idle';
  } catch {
    if (ticket !== S.coachRequest || revealedStrategy()?.result !== base) return;
    S.coachStatus = 'error';
  }
  if (!S.playing && !S.raiseOpen) render({ animate: false });
}

// ---------- dealing ----------
function describe(entries) {
  const parts = [];
  for (const e of entries) {
    if (e.type === 'deal') parts.push(`${e.label} ${e.cards.slice(e.label === 'Flop' ? 0 : -1).map(cardText).join(' ')}`);
    else if (!e.isHero && (e.type === 'bet' || e.type === 'raise')) parts.push(`${e.position} ${e.label.toLowerCase()}`);
    else if (!e.isHero && e.type === 'call') parts.push(e.label === 'Limp' ? `${e.position} limps` : `${e.position} calls${e.amount > 0 ? ` ${round2(e.amount)} BB` : ''}`);
    else if (!e.isHero && e.type === 'check') parts.push(`${e.position} checks`);
    else if (!e.isHero && e.type === 'fold') parts.push(`${e.position} folds`);
  }
  return parts.join(' · ');
}

function profileFor(position) {
  return PROFILE_IDS.includes(S.profiles[position]) ? S.profiles[position] : 'gto';
}

/** True when, on a throwaway copy of the deal, the strategy's leading action at your first decision is not a fold. */
function playableDeal(options) {
  const probe = newHand(options);
  advanceFrames(probe);
  if (probe.complete || !heroToAct(probe)) return false;
  const result = calculateStrategy(toSpot(probe, 'hand'));
  return result.actions.reduce((a, b) => (b.frequency > a.frequency ? b : a)).id !== 'fold';
}

/** Plays a throwaway copy of the deal with the hero taking the leading action each time; true if it sees a flop. */
function reachesFlop(options) {
  const probe = newHand(options);
  let guard = 0;
  advanceFrames(probe);
  while (!probe.complete && probe.street === 'preflop' && guard++ < 10) {
    if (!heroToAct(probe)) return false;
    const result = calculateStrategy(toSpot(probe, 'hand'));
    const best = result.actions.reduce((a, b) => (b.frequency > a.frequency ? b : a));
    if (best.id === 'fold') return false;
    applyHeroAction(probe, best);
    advanceFrames(probe);
  }
  return probe.street !== 'preflop' || probe.board.length > 0;
}

function dealFor(room) {
  const profiles = Object.fromEntries(positionsFor(S.players).map((p) => [p, profileFor(p)]));
  const base = { players: S.players, stackDepth: S.stackDepth, profiles };
  // Postflop needs a hand that reaches the flop with you in it, which can take many deals
  // (short-handed or against tight players). Deal until one fits, with a time cap; if the table
  // is so tight that nothing reaches the flop, let the opponents call more often preflop.
  const started = performance.now();
  const looseProfiles = Object.fromEntries(Object.keys(profiles).map((p) => [p, 'station']));
  // Full hands: 'random' deals anything; 'playable' deals only hands you play at your first decision.
  const playable = room === 'hand' && S.dealMode !== 'random';
  const wantFlop = playable && Math.random() < 5 / 6;
  for (let attempt = 0; attempt < 4000; attempt += 1) {
    const late = performance.now() - started > 300;
    if (late && room === 'preflop') break;
    if (late && performance.now() - started > 700) break;
    const seed = Math.floor(Math.random() * 2 ** 32);
    // Full-hand room: with correct play most deals end preflop (you fold, or everyone folds to
    // your raise), which feels like the preflop drill. Five deals in six are ones where playing
    // the leading action reaches the flop; the sixth is any playable deal (it may still end preflop).
    if (wantFlop && !late && !reachesFlop({ ...base, seed })) continue;
    if (playable && !wantFlop && !late && !playableDeal({ ...base, seed })) continue;
    const hand = newHand({ ...base, seed, profiles: late ? looseProfiles : profiles, stopAfter: room === 'preflop' ? 'preflop' : null });
    if (late) for (const seat of hand.seats) if (!seat.isHero) seat.profile = profiles[seat.position] ?? 'gto';
    const frames = advanceFrames(hand);
    if (room !== 'postflop') {
      if (heroToAct(hand)) return { hand, frames };
      continue;
    }
    // Postflop room: hero plays preflop optimally (the leading action) until the flop.
    if (chenScore(heroSeat(hand).cards) < 5 && attempt < 200) continue;
    let ok = true;
    let guard = 0;
    while (!hand.complete && hand.street === 'preflop' && guard++ < 8) {
      if (!heroToAct(hand)) break;
      const spot = withLineRange(hand, toSpot(hand, 'postflop'));
      const result = calculateStrategy(spot, SOLVERS.provider, { exploit: S.exploitMode });
      const best = result.actions.reduce((a, b) => (b.frequency > a.frequency ? b : a));
      if (best.id === 'fold') { ok = false; break; }
      const heroFrames = applyHeroActionFrames(hand, best);
      for (const frame of heroFrames) for (const entry of frame.entries) {
        if (entry.isHero) entry.auto = true;
      }
      frames.push(...heroFrames);
      frames.push(...advanceFrames(hand));
    }
    if (ok && !hand.complete && hand.street !== 'preflop' && heroToAct(hand)) return { hand, frames };
  }
  return null;
}

function startHand() {
  S.awaitingSolve = null;
  S.raiseOpen = false;
  S.raiseSize = null;
  S.reviewReplay = null;
  stopPlayback();
  const room = S.room;
  const dealt = dealFor(room);
  if (!dealt) { S.ticker = 'Could not deal a playable hand. Try again.'; render(); return; }
  S.hand = dealt.hand;
  S.preAct = null;
  S.preActDismissed = false;
  S.feedback = null;
  S.analysisDismissed = false;
  S.practice = null;
  S.reviewOpen = false;
  S.whatIf = false;
  S.editorOpen = false;
  S.renderedBoard = [];
  S.openSeat = null;
  S.realSpot = null;
  S.realResult = null;
  S.spot = null;
  S.result = null;
  S.previous = null;
  // Show the table before any action, then play the opponents' actions back.
  const startSnap = dealt.frames.length ? { ...dealt.frames[0].snap } : snapshot(S.hand);
  S.view = initialView(startSnap);
  S.ticker = 'Dealing…';
  queuePreAct(S.hand, 60);
  playFrames(dealt.frames, () => toDecision(describe(dealt.frames.flatMap((f) => f.entries))), { dealing: true });
}

// The opening frame without any voluntary actions, so the playback starts from the blinds.
function initialView(snap) {
  const seats = snap.seats.map((s) => {
    const blind = s.position === 'SB' || s.position === 'BB' || (snap.players === 2 && s.position === 'BTN');
    const amount = s.position === 'BB' ? 1 : blind ? 0.5 : 0;
    return { ...s, folded: false, allIn: false, committed: amount, stack: S.stackDepth - amount, lastAction: null };
  });
  return { ...snap, street: 'preflop', board: [], potTotal: 1.5, seats, toAct: null, complete: false, winners: [], showdown: null };
}

// Heads-up, the opponent's range comes from the simulator's own replay of their line (the same
// range the range question, the hand read and the recap use), so the strategy, the "Opponent
// range" grid and the question's correct answer all agree. Every one of the 169 hand classes is
// set (0 when the line rules it out), so no preset weight leaks through.
function withLineRange(hand, spot) {
  try {
    let next = narrowSpotRanges(spot, hand);
    const line = opponentLine(hand);
    if (line && line.villain.position === next.opponentPosition && line.range.length) {
      next = {
        ...next,
        opponentRangeLabel: 'Modeled line',
        opponentRangeBasis: 'modeled',
        streetStartOpponentRangeWeights: next.opponentRangeWeights,
        opponentRangeConditioned: hand.decisions.some((entry) => entry.street === hand.street && entry.position === line.villain.position),
        opponentRangeWeights: line.weights,
      };
    }
    if (Object.keys(next.heroRangeWeights || {}).length) {
      next = { ...next, heroRangeLabel: 'Your line so far' };
    }
    return next;
  } catch (error) {
    console.error(error);
    return spot;
  }
}

function recordTrainingHand(hand) {
  if (!hand.complete || hand._profileRecorded) return;
  hand._profileRecorded = true;
  // Win rate counts full hands only (the preflop and postflop drills stop early or start late).
  const hero = hand.seats.find((s) => s.isHero);
  if (S.room === 'hand' && hero && !hand.stopAfter) {
    S.session.hands += 1;
    S.session.net = round2(S.session.net + (hero.stack - hand.stackDepth));
  }
  const record = handToProfileRecord(hand);
  if (!record) return;
  record.fullHand = S.room === 'hand' && !hand.stopAfter;
  S.trainingHands = [...S.trainingHands.slice(-499), record];
  writeStoredJson(localProfileKey(STORAGE_TRAINING_HANDS_KEY), S.trainingHands);
}

function toDecision(reason) {
  const hand = S.hand;
  S.view = snapshot(hand);
  if (hand.complete) {
    recordTrainingHand(hand);
    S.ticker = hand.result;
    // Each decision was already reviewed. Leave the result on the table and let players reopen analysis.
    S.analysisDismissed = true;
    S.previous = null;
    S.deltaReason = '';
    render();
    document.querySelector('.decision-bar [data-command="next-spot"]')?.focus({ preventScroll: true });
    return;
  }
  const spot = withLineRange(hand, toSpot(hand, S.room));
  compute(spot, reason || `${spot.street[0].toUpperCase()}${spot.street.slice(1)} decision`);
  const checkedToHero = hand.log.some((entry) => entry.street === hand.street && !entry.isHero && entry.type === 'check');
  const prompt = hand.street === 'preflop' && hand.raises === 0 && !hand.limpers
    ? 'Unopened pot'
    : spot.toCall > 0 ? `${round2(spot.toCall)} BB to call`
      : checkedToHero ? 'Checked to you' : hand.street === 'preflop' ? 'Big blind option' : 'First to act';
  S.ticker = reason ? `${reason} — ${prompt}` : prompt;
  S.lastDecisionShownAt = performance.now();
  queuePreAct(hand);
  render();
}

// ---------- pre-act questions ----------
// Build the next question during replay, after the current decision's review is closed.
// The after-action read (hand-read.js): the hero's hand against the heads-up opponent's range at
// this decision. Built in the background like the questions, handed to the verdict on acting.
function queueRead(hand, delay) {
  if (S.read && S.read.hand === hand && S.read.logIndex === hand.log.length) return;
  S.read = null;
  if (!headsUpOpponent(hand)) return;
  const pending = { hand, logIndex: hand.log.length, data: null };
  S.read = pending;
  setTimeout(() => {
    if (S.read !== pending) return;
    try {
      const line = opponentLine(hand);
      const read = line && rangeRead(line.hero.cards, hand.board ?? [], line.range);
      // How the opponent sees the hero's own line (hand-read.js rangeSummary), when there is one.
      const seen = read && perceivedRange(hand);
      const heroKind = (hand.board ?? []).length >= 3 ? handKind(line.hero.cards, hand.board) : '';
      pending.data = read && { ...read, heroKind, position: line.villain.position, perceived: seen ? rangeSummary(seen, hand.board ?? []) : null };
    } catch (error) { console.error(error); }
  }, delay + 40);
}

function takeRead() {
  const r = S.read;
  S.read = null;
  return r && r.hand === S.hand && r.logIndex === S.hand?.log.length ? r.data : null;
}

function queuePreAct(hand, delay = 30) {
  if (!hand || hand.complete || !heroToAct(hand)) return;
  queueRead(hand, delay);
  if (S.preAct && S.preAct.hand === hand && S.preAct.logIndex === hand.log.length) return;
  S.preAct = null;
  // A question that gates the decision opens itself (FB-06): the player never faces a hand with no
  // action panel and no visible question. "View table" and Escape only hide it for a look.
  S.preActDismissed = false;
  if (!Object.values(S.questions).some(Boolean) || !headsUpOpponent(hand)) return;
  const pending = { hand, logIndex: hand.log.length, status: 'loading', list: [] };
  S.preAct = pending;
  // Rebuilding the opponent's range can take a few tenths of a second: draw the table first.
  setTimeout(() => {
    if (S.preAct !== pending) return;
    try { pending.list = buildPreActQuestions(hand, S.questions); } catch (error) { console.error(error); pending.list = []; }
    pending.status = 'ready';
    const atDecision = preActAtTable() === pending;
    if (!pending.list.length) S.preAct = null;
    if (atDecision) render({ animate: false });
  }, delay);
}

const preActCurrent = () => (S.preAct && S.preAct.hand === S.hand && S.preAct.logIndex === S.hand?.log.length ? S.preAct : null);

function preActAtTable() {
  if (!ROOMS.includes(S.mode) || S.practice || S.whatIf || S.playing || S.reviewReplay || !S.hand || !heroToAct(S.hand)) return null;
  return preActCurrent();
}

function preActReady() {
  if (S.decisionBeat) return null;
  const pending = preActAtTable();
  return pending?.status === 'ready' ? pending : null;
}

/** Keep actions locked through the range feedback so the player can read it first. */
function preActBlocking() {
  const p = preActAtTable();
  return Boolean(p && (p.status === 'loading' || p.rangeFeedback || !allAnswered(p.list)));
}

/** Hands the answered questions to the verdict, and clears them for the next decision. */
function takePreAct() {
  const p = preActCurrent();
  S.preAct = null;
  return p?.status === 'ready' && p.list.length ? p.list : null;
}

// The panel is beside the table on wide screens and below it otherwise.
const visiblePreAct = (selector) => [...document.querySelectorAll(selector)].find((el) => el.getClientRects().length);

function nudgePreAct() {
  if (!preActReady()) return;
  if (S.preActDismissed) {
    S.preActDismissed = false;
    render({ animate: false });
  }
  const el = visiblePreAct('.pq-question:not(.is-answered)') ?? visiblePreAct('.pq-panel');
  if (!el) return;
  el.classList.remove('is-nudged');
  void el.offsetWidth;
  el.classList.add('is-nudged');
  el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function answerPreAct(value) {
  const p = preActReady();
  if (!p || S.preActDismissed || p.rangeFeedback) return;
  const question = p.list.find((q) => q.type === String(value).split(':')[0]);
  if (HISTORY_QUESTIONS.has(question?.type) && question.answerId != null) return;
  if (!answerQuestion(p.list, value)) return;
  // Every question is graded on the spot before the decision unlocks (the equity question once both
  // steps are in), so each one shows its result the same way.
  if (question?.answerId != null) {
    p.rangeFeedback = question;
    if (HISTORY_QUESTIONS.has(question.type)) {
      S.session.rangeQuestions.answered += 1;
      if (question.answerId === question.correctId) S.session.rangeQuestions.correct += 1;
    }
    render({ animate: false });
    visiblePreAct('[data-command="continue-preact"]')?.focus({ preventScroll: true });
    return;
  }
  finishPreActAnswer(p);
}

/** Skipping is explicit: the open questions are dropped for this decision and the actions unlock. */
function skipPreAct() {
  const p = preActReady();
  if (!p || p.rangeFeedback) return;
  p.list = p.list.filter((q) => q.answerId != null);
  if (!p.list.length) S.preAct = null;
  S.preActDismissed = false;
  finishPreActAnswer(p);
}

function continuePreAct() {
  const p = preActReady();
  if (!p?.rangeFeedback) return;
  p.rangeFeedback = null;
  finishPreActAnswer(p);
}

function finishPreActAnswer(p) {
  if (!allAnswered(p.list)) {
    render({ animate: false });
    if (S.settingsOpen) return;
    const next = visiblePreAct('.pq-question:not(.is-answered) [data-preact-answer]');
    next?.focus({ preventScroll: true });
    return;
  }
  pauseAtTable(() => {
    render({ animate: false });
    if (S.settingsOpen) return;
    const next = document.querySelector('.decision-buttons .act');
    if (!next) return;
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: 'nearest' });
  });
}

function peekButton(command = 'dismiss-preact') {
  return `<button type="button" class="peek-btn" data-command="${command}" title="Hide popup to view the table" aria-label="View table"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg><span>View table</span></button>`;
}

const PEEK_LAYERS = '.preact-modal-backdrop, .analysis-overlay';
function setPeek(on) {
  document.querySelectorAll(PEEK_LAYERS).forEach((el) => el.classList.toggle('is-peeking', on));
}
function bindPeek(container) {
  container.addEventListener('pointerdown', (event) => {
    const t = event.target instanceof Element ? event.target : null;
    if (!t) return;
    if (t.matches('.preact-modal-backdrop')) {
      if (preActReady()?.rangeFeedback) return;
      event.preventDefault();
      S.preActDismissed = true;
      render({ animate: false });
      return;
    }
    if (t.matches('.analysis-overlay')) {
      event.preventDefault();
      S.analysisDismissed = true;
      render({ animate: false });
    }
  });
}

// Questions about a range are answered from the hand so far, so the strip shows; the others keep it
// behind the History handle (hover, or tap on phones).
const HISTORY_QUESTIONS = new Set(['rangeQuestions', 'perceivedQuestions']);

function historyPeek(content, { label = 'History', title = '' } = {}) {
  if (!content) return '';
  const legend = title ? `<div class="history-pop-head"><strong>${safe(title)}</strong></div>` : `<div class="history-pop-head">
    <strong>Hand History</strong>
    <span class="history-pop-legend" aria-hidden="true">
      <span class="is-bet">↑ Bet / Raise</span>
      <span class="is-call">= Call</span>
      <span class="is-check">✓ Check</span>
      <span class="is-fold">✕ Fold</span>
    </span>
  </div>`;
  return `<div class="history-peek"><button type="button" class="history-handle" aria-label="Show the hand so far">${icon('history', 14)}<span>${label}</span></button><div class="history-pop" role="region" aria-label="Hand history by street">${legend}<div class="history-pop-body">${content}</div></div></div>`;
}

function preActPanel() {
  if (S.preActDismissed) return '';
  const p = preActReady();
  if (!p) return '';
  if (p.rangeFeedback) return `<div class="pq-panel">${renderRangeFeedback(p.rangeFeedback)}</div>`;
  if (allAnswered(p.list)) return '';
  const lineStrip = renderLineStrip(S.hand, p.list[0]?.position);
  const strip = HISTORY_QUESTIONS.has(p.list.find((q) => !q.answerId)?.type ?? p.list[0]?.type) ? lineStrip : historyPeek(lineStrip);
  return `<div class="pq-panel">
    <div class="pq-panel-top">${strip}${peekButton('dismiss-preact')}</div>
    ${renderPreActAsk(p.list)}
    <div class="pq-skip-row"><span>Answer to unlock your action, or</span><button type="button" class="btn btn-ghost pq-skip" data-command="skip-preact">Skip this question</button></div>
  </div>`;
}

// ---------- playback ----------
function stopPlayback() {
  if (S.timer) clearTimeout(S.timer);
  S.timer = null;
  S.playing = false;
  S.frames = [];
  S.onPlaybackDone = null;
  S.replaySkippable = false;
  S.decisionBeat = false;
  S.playbackPosition = null;
  S.frames = [];
}

const replaySpeed = () => S.replaySpeedOverride ?? S.speed;
const tableBeat = () => Math.max(500, replaySpeed());

function pauseAtTable(done) {
  S.decisionBeat = true;
  render({ animate: false });
  S.timer = setTimeout(() => {
    S.timer = null;
    S.decisionBeat = false;
    done();
  }, tableBeat());
}

function frameDelay(frame) {
  const base = replaySpeed();
  const [entry] = frame.entries;
  if (entry.type === 'deal') {
    // The flop staggers three cards by 110 ms. Leave a beat after the final card lands.
    const animation = entry.street === 'flop' ? 720 : 500;
    return animation + tableBeat();
  }
  if (entry.type === 'result') return Math.max(740, Math.round(base * 1.95));
  if (entry.type === 'call' || entry.type === 'bet' || entry.type === 'raise') {
    return entry.isHero ? Math.max(850, base) : Math.max(1100, Math.round(base * 4));
  }
  if (entry.isHero) return tableBeat();
  if (entry.type === 'check') return Math.max(520, Math.round(base * 1.65));
  return Math.max(500, Math.round(base * 1.25));
}

function playFrames(frames, done, { dealing = false } = {}) {
  stopPlayback();
  if ((!frames.length && !dealing) || replaySpeed() === 0) { done(); return; }
  S.frames = [...frames];
  S.onPlaybackDone = done;
  const leadIn = Math.round(Math.max(180, replaySpeed()) * 0.55);
  // The fresh table deals two cards per seat, staggered by 55 ms.
  const dealTime = dealing ? S.view.seats.length * 110 + 365 + tableBeat() : 0;
  const firstDelay = Math.max(leadIn, dealTime);
  const replayDuration = frames.reduce((ms, frame) => ms + frameDelay(frame), firstDelay);
  S.replaySkippable = frames.length > 0 && replayDuration >= 2000;
  S.playing = true;
  render({ animate: false });
  const step = () => {
    const frame = S.frames.shift();
    if (!frame || replaySpeed() === 0) { stopPlayback(); done(); return; }
    if (S.replaySkippable && !S.frames.length) {
      S.replaySkippable = false;
      document.querySelector('.decision-bar [data-command="skip"]')?.remove();
    }
    S.view = frame.snap;
    const [entry] = frame.entries;
    S.playbackPosition = !entry.isHero ? entry.position ?? null : null;
    const words = frame.entries.filter((e) => e.type !== 'result').map((e) => {
      if (e.type === 'deal') return `${e.label}: ${e.cards.slice(e.label === 'Flop' ? 0 : -1).map(cardText).join(' ')}`;
      const actor = e.isHero ? 'You' : e.position;
      const detail = e.type === 'call' && e.amount > 0 && e.label === 'Call' ? `Call ${round2(e.amount)} BB` : e.label;
      return `${actor}: ${detail}${e.auto ? ' (optimal)' : ''}`;
    });
    if (words.length) S.ticker = words.join(' · ');
    renderTableOnly();
    S.timer = setTimeout(step, frameDelay(frame));
  };
  S.timer = setTimeout(step, firstDelay);
}

function skipPlayback() {
  if (!S.playing || !S.replaySkippable) return;
  const done = S.onPlaybackDone;
  stopPlayback();
  done?.();
}

function mistakeKeyFor(spot) {
  return spot ? practiceSpotKey(spot) : '';
}

function isSpotSavedInMistakeBank(spot) {
  if (!spot) return false;
  const key = S.practice?.mode === 'mistakes' && S.practice.mistakeKey ? S.practice.mistakeKey : mistakeKeyFor(spot);
  return S.mistakeBank.some((m) => m.key === key);
}

function recordMistakeOutcome(spot, tone, loss = 0) {
  if (!spot) return null;
  const key = S.practice?.mode === 'mistakes' && S.practice.mistakeKey ? S.practice.mistakeKey : mistakeKeyFor(spot);
  if (!key) return null;
  const idx = S.mistakeBank.findIndex((m) => m.key === key);
  if (tone === 'miss') {
    // Small misses (under MISTAKE_MIN_LOSS) are not worth drilling, unless the spot is already saved.
    if (loss < MISTAKE_MIN_LOSS && idx < 0) return null;
    const anchorSpot = S.practice?.mode === 'mistakes' && S.practice.anchor ? S.practice.anchor : spot;
    const entry = {
      key,
      leak: leakOf(anchorSpot),
      spot: S.practice?.mode === 'mistakes' && S.practice.anchor ? S.practice.anchor : spot,
      title: spot.title || `${spot.heroPosition} vs ${spot.opponentPosition} (${spot.street})`,
      loss: Math.max(loss, idx >= 0 ? S.mistakeBank[idx].loss || 0 : 0),
      streak: 0,
      manual: idx >= 0 ? Boolean(S.mistakeBank[idx].manual) : false,
      ts: Date.now(),
    };
    if (idx >= 0) S.mistakeBank[idx] = entry;
    else S.mistakeBank = [entry, ...S.mistakeBank].slice(0, 50);
    writeStoredJson(localProfileKey(STORAGE_MISTAKES_KEY), S.mistakeBank);
    return { status: 'saved', streak: 0 };
  }
  if (idx >= 0 && tone === 'good') {
    const nextStreak = (S.mistakeBank[idx].streak || 0) + 1;
    if (nextStreak >= CLEAR_STREAK) {
      S.mistakeBank.splice(idx, 1);
      writeStoredJson(localProfileKey(STORAGE_MISTAKES_KEY), S.mistakeBank);
      return { status: 'mastered', streak: CLEAR_STREAK };
    }
    S.mistakeBank[idx] = { ...S.mistakeBank[idx], streak: nextStreak, ts: Date.now() };
    writeStoredJson(localProfileKey(STORAGE_MISTAKES_KEY), S.mistakeBank);
    return { status: 'progress', streak: nextStreak };
  }
  return idx >= 0 ? { status: 'active', streak: S.mistakeBank[idx].streak || 0 } : null;
}

function toggleSaveMistake(spot) {
  if (!spot) return;
  const key = S.practice?.mode === 'mistakes' && S.practice.mistakeKey ? S.practice.mistakeKey : mistakeKeyFor(spot);
  if (!key) return;
  const idx = S.mistakeBank.findIndex((m) => m.key === key);
  if (idx >= 0) {
    S.mistakeBank.splice(idx, 1);
  } else {
    S.mistakeBank = [{
      key,
      leak: leakOf(spot),
      spot,
      title: spot.title || `${spot.heroPosition} vs ${spot.opponentPosition} (${spot.street})`,
      loss: 0,
      streak: 0,
      manual: true,
      ts: Date.now(),
    }, ...S.mistakeBank].slice(0, 50);
  }
  writeStoredJson(localProfileKey(STORAGE_MISTAKES_KEY), S.mistakeBank);
}

// ---------- leaks (what the Mistake Bank became) ----------
// Misses that cost at least MISTAKE_MIN_LOSS are saved and grouped into leaks by situation. Practice
// deals a new hand that looks like one you missed (never the identical spot, so the answer can't be
// memorized); getting CLEAR_STREAK lookalikes right in a row clears that miss.
const MISTAKE_MIN_LOSS = 0.3;
const CLEAR_STREAK = 2;
const titleStreet = (street = 'preflop') => street[0].toUpperCase() + street.slice(1);

function leakOf(spot) {
  if (!spot) return 'Other spots';
  const street = spot.street ?? 'preflop';
  const pos = spot.heroPosition ?? '';
  if (street === 'preflop') {
    const type = String(spot.spotType || '').toLowerCase();
    if (type === 'rfi') return pos === 'SB' ? 'SB first in' : `${pos} opening`;
    if (type === 'four-bet') return `${pos} facing a 3-bet`;
    if (type === 'five-bet') return `${pos} facing a 4-bet`;
    if (type === 'squeeze') return `${pos} facing an open and a call`;
    return `${pos} facing ${spot.opponentPosition ? `a ${spot.opponentPosition}` : 'an'} open`;
  }
  return `${titleStreet(street)}: ${(spot.toCall ?? 0) > 0 ? 'facing a bet' : 'betting or checking'}`;
}

function leakGroups() {
  const by = new Map();
  for (const m of S.mistakeBank) {
    const name = m.leak ?? leakOf(m.spot);
    const g = by.get(name) ?? { name, misses: 0, loss: 0, latest: 0 };
    g.misses += 1;
    g.loss = round2(g.loss + (m.loss || 0));
    g.latest = Math.max(g.latest, m.ts || 0);
    by.set(name, g);
  }
  return [...by.values()].sort((a, b) => b.loss - a.loss || b.misses - a.misses);
}

function leaksDialog() {
  const groups = leakGroups();
  return `<dialog class="explorer-dialog leaks-dialog" id="leaks-dialog" aria-labelledby="leaks-title">
    <header class="explorer-dialog-header">
      <h2 id="leaks-title">Your leaks</h2>
      <button class="explorer-close" type="button" data-command="close-leaks" aria-label="Close leaks">×</button>
    </header>
    <div class="explorer-dialog-content">
      <p class="settings-copy">Your costliest misses, by situation. Practice deals lookalike hands. Get ${CLEAR_STREAK} right in a row to clear one.</p>
      ${groups.length ? `<ul class="leak-list">${groups.map((g) => `<li class="leak-row">
        <span class="leak-name"><strong>${safe(g.name)}</strong><small>${g.misses} ${g.misses === 1 ? 'miss' : 'misses'} · −${g.loss} BB</small></span>
        <button type="button" class="btn btn-primary" data-command="practice-leak" data-leak="${safe(g.name)}">Practice</button>
      </li>`).join('')}</ul>` : '<p class="settings-copy">No leaks saved. Misses that cost real EV show up here.</p>'}
    </div>
  </dialog>`;
}

function launchMistakeDrill(leak = S.practice?.mode === 'mistakes' ? S.practice.leak : null) {
  const pool = leak ? S.mistakeBank.filter((m) => (m.leak ?? leakOf(m.spot)) === leak) : S.mistakeBank;
  const list = pool.length ? pool : S.mistakeBank;
  if (!list.length) { S.leaksOpen = false; return startHand(); }
  const currentKey = S.practice?.mode === 'mistakes' ? S.practice.mistakeKey : null;
  const sorted = [...list].sort((a, b) => (a.streak || 0) - (b.streak || 0) || (b.loss || 0) - (a.loss || 0) || (b.ts || 0) - (a.ts || 0));
  const pick = (sorted.length > 1 ? sorted.find((m) => m.key !== currentKey) : null) ?? sorted[0];
  if (!pick?.spot) return;
  let drillSpot = pick.spot;
  try { drillSpot = repeatSpot(pick.spot, pick.spot); } catch { /* no lookalike: use the spot itself */ }
  S.leaksOpen = false;
  S.analysisDismissed = false;
  launchGraphPractice(drillSpot, null, {
    feedback: null,
    anchor: pick.spot,
    mistakeKey: pick.key,
    mistakeStreak: pick.streak || 0,
    leak: pool.length ? leak : null,
    mode: 'mistakes',
  });
}

// ---------- hero actions ----------
function grade(action, result = S.realResult, spot = S.realSpot, evBenchmark = null) {
  if (S.hand && !S.practice && !S.hand._hasGradedDecision && !action.offTree) {
    S.hand._hasGradedDecision = true;
    S.session.handsWithDecisions += 1;
  }
  if (action.offTree) {
    const best = result.actions.filter((candidate) => !candidate.offTree).reduce((a, b) => a.frequency >= b.frequency ? a : b);
    return { tone: 'ungraded', verdict: 'Outside this model', loss: 0, spot, result, action, best, previous: S.previous, deltaReason: S.deltaReason };
  }
  const { tone, loss, best } = actionTone(action, result.actions, evBenchmark);
  const verdict = VERDICT_WORD[tone];
  const mistakeProgress = recordMistakeOutcome(spot, tone, loss);
  S.session.decisions += 1;
  if (tone !== 'miss') S.session.matched += 1;
  const spotName = leakOf(spot);
  const bucket = S.session.bySpot[spotName] ?? (S.session.bySpot[spotName] = { n: 0, ok: 0, loss: 0 });
  bucket.n += 1;
  if (tone !== 'miss') bucket.ok += 1;
  bucket.loss = round2(bucket.loss + loss);
  const lostStreak = tone === 'miss' ? S.session.streak : 0;
  S.session.streak = tone === 'miss' ? 0 : S.session.streak + 1;
  S.session.history = [...(S.session.history ?? []).slice(-23), tone];
  const newBest = S.session.streak > S.bestStreak;
  if (newBest) { S.bestStreak = S.session.streak; writeStoredJson('rangelab.bestStreak', S.bestStreak); }
  S.session.evLoss = round2(S.session.evLoss + loss);
  const livePlayersInPot = spot?.playersInPot ?? (S.hand ? S.hand.seats.filter((s) => !s.folded).length : 2);
  const graphNodeId = spot?.graphNodeId || classifyDrillToGraphNode({
    street: spot?.street ?? S.hand?.street ?? 'preflop',
    spotType: spot?.spotType ?? '',
    position: spot?.heroPosition ?? '',
    opponentPosition: spot?.opponentPosition ?? '',
    toCall: spot?.toCall ?? 0,
    pot: spot?.pot ?? 0,
    texture: spot?.texture ?? '',
    playersInPot: livePlayersInPot,
  });
  S.drillHistory = [...S.drillHistory.slice(-499), {
    mode: S.room,
    spotId: spot?.spotType ?? 'random',
    graphNodeId,
    playersInPot: livePlayersInPot,
    tablePlayers: spot?.players,
    stackDepth: spot?.stackDepth,
    reference: result.solverOrigin === 'verified' && result.confidence.bars > 1 ? 'solver' : 'estimate',
    pot: spot?.pot ?? 0,
    texture: spot?.texture ?? '',
    street: spot?.street ?? S.hand?.street ?? 'preflop',
    spotType: spot?.spotType ?? '',
    position: spot?.heroPosition ?? '',
    opponentPosition: spot?.opponentPosition ?? '',
    toCall: spot?.toCall ?? 0,
    domain: classifyDrillDomain(spot || { street: S.hand?.street }),
    actionId: action.id,
    bestActionId: best.id,
    profileDrill: S.practice?.mode === 'mix' ? S.practice.profileDrill : undefined,
    practiceKey: S.practice?.mode === 'mix' && S.practice.profileDrill ? practiceSpotKey(spot) : undefined,
    actionFreq: action.frequency,
    grade: tone === 'good' ? 'strong' : tone === 'mixed' ? 'mixed' : 'off',
    evLoss: -loss,
    ts: Date.now(),
  }];
  writeStoredJson(localProfileKey(STORAGE_DRILLS_KEY), S.drillHistory);
  return { tone, verdict, streak: S.session.streak, lostStreak, newBest, loss, spot, result, action, best, previous: S.previous, deltaReason: S.deltaReason, mistakeProgress };
}

function reviewAfterAction(action) {
  const { tone, best, sizeTone, bestSize } = S.feedback;
  let alternative = null;
  if (S.room === 'hand') {
    if (tone === 'miss') alternative = best;
    else if (sizeTone === 'miss') alternative = { id: 'raise', size: bestSize };
  }
  if (action.id === 'fold') {
    // Show the submitted choice during review while keeping the live hand available to branch.
    const seats = S.view.seats.map((seat) => seat.isHero
      ? { ...seat, lastAction: { type: 'fold', label: 'Fold', amount: 0 } }
      : seat);
    S.view = { ...S.view, seats, toAct: null };
  }
  pauseAtTable(() => {
    S.reviewReplay = { action, alternative, nextHand: action.id === 'fold' && tone === 'good' };
    S.analysisDismissed = false;
    playVerdictSound(S.feedback);
    requestCoaching();
    render();
  });
}

function continueHand(choice) {
  const review = S.reviewReplay;
  if (!review || S.practice || S.whatIf || S.playing) return;
  if (review.alternative && choice !== 'own' && choice !== 'recommended') return;
  const action = choice === 'recommended' && review.alternative ? review.alternative : review.action;
  S.reviewReplay = null;
  S.editorOpen = false;
  S.analysisDismissed = true;
  if (review.nextHand) {
    applyHeroAction(S.hand, action);
    advance(S.hand);
    recordTrainingHand(S.hand);
    startHand();
    return;
  }
  const frames = [...applyHeroActionFrames(S.hand, action), ...advanceFrames(S.hand)];
  queuePreAct(S.hand, 350);
  playFrames(frames, () => toDecision(describe(frames.flatMap((frame) => frame.entries))));
  if (S.playing) document.getElementById('table-host')?.scrollIntoView({ block: 'nearest' });
}

// Adds the size grade to an action grade: its EV cost counts toward the session's EV lost.
// Raising was wrong ("Poor choice"): only the action is graded, there is no size grade.
function withSizeGrade(feedback, raw) {
  if (feedback.tone === 'miss' || feedback.tone === 'ungraded') return { ...feedback, sizeGraded: false, sizeLoss: 0 };
  const graded = sizeGrade(raw.sizingMeta, raw.sizingGuide);
  const sizeLoss = graded?.loss ?? 0;
  if (sizeLoss > 0) S.session.evLoss = round2(S.session.evLoss + sizeLoss);
  const mistakeProgress = graded?.tone === 'miss' && sizeLoss >= 0.35 ? recordMistakeOutcome(feedback.spot, 'miss', sizeLoss) : feedback.mistakeProgress;
  return { ...feedback, sizeGraded: true, sizeLoss, sizeWord: graded?.word, sizeTone: graded?.tone, bestSize: graded?.bestSize, mistakeProgress };
}

// ---------- ranked streaks and leaderboards ----------
// Counts a graded decision toward the preflop or postflop ranked streak, and sends a new best.
function rankStreak(feedback) {
  const step = applyStreak(S.streaks, feedback);
  if (!step) return feedback;
  S.streaks = step.streaks;
  S.streakKind = step.kind;
  writeStoredJson(STORAGE_RANKED_STREAKS, S.streaks);
  if (step.newBest) queueStreakSubmit(step.kind);
  return { ...feedback, ranked: { kind: step.kind, points: step.points, run: step.run, best: step.best, newBest: step.newBest, lost: step.lost } };
}

// A climbing streak sets a new best on every decision, so send it once the player pauses or misses.
const streakTimers = {};
function queueStreakSubmit(kind) {
  clearTimeout(streakTimers[kind]);
  streakTimers[kind] = setTimeout(() => {
    const best = S.streaks[kind]?.best ?? 0;
    boards.submitStreak(kind, best).then((sent) => { if (sent) S.boards.data[kind] = null; }).catch(() => {});
  }, 4000);
}

async function loadBoard(tab) {
  S.boards.data[tab] = { status: 'loading' };
  if (S.boards.open) render({ animate: false });
  try {
    if (tab !== 'daily') await boards.submitStreak(tab, S.streaks[tab]?.best ?? 0).catch(() => {});
    else {
      const run = S.daily.runs[utcDateString()];
      if (run?.completed && run.ranked && !run.submitted) await syncDailyLeaderboard(run);
    }
    const board = tab === 'daily' ? await boards.dailyBoard(utcDateString()) : await boards.streakBoard(tab);
    S.boards.data[tab] = { status: 'ready', ...board };
  } catch {
    S.boards.data[tab] = { status: 'unavailable' };
  }
  if (S.boards.open && S.boards.tab === tab) render({ animate: false });
}

function openBoards(tab) {
  S.boards.open = true;
  S.boards.tab = ['daily', 'preflop', 'postflop'].includes(tab) ? tab : S.boards.tab;
  render({ animate: false });
  void loadBoard(S.boards.tab);
}

function boardsDialog() {
  const canSignIn = Boolean(S.account.provider && S.account.provider !== 'guest' && (S.account.email || S.account.google));
  return boardsDialogHtml({ tab: S.boards.tab, boards: S.boards.data, streaks: S.streaks, canSignIn });
}

// ---------- daily puzzle competition ----------
function dailyRunFor(dateStr) {
  const today = utcDateString();
  const existing = S.daily.runs[dateStr];
  if (existing && Array.isArray(existing.entries) && existing.entries.length === DAILY_COUNT) return existing;
  const set = S.daily.set?.date === dateStr ? S.daily.set : dailySetForDate(dateStr);
  const fresh = {
    date: dateStr,
    number: set.number,
    ranked: dateStr === today,
    completed: false,
    elapsedMs: 0,
    entries: Array(DAILY_COUNT).fill(null),
    submitted: false,
  };
  S.daily.runs = { ...S.daily.runs, [dateStr]: fresh };
  return fresh;
}

function saveDailyRuns() {
  writeStoredJson(STORAGE_DAILY_RUNS_KEY, S.daily.runs);
}

function prewarmDailySolves(set) {
  loadGtopenPreflop(100).catch(() => {});
  loadFlopPack().catch(() => {});
  loadBundledReference().catch(() => {});
  for (const puzzle of set.puzzles) {
    if (SOLVERS.canPrepare(puzzle.spot)) {
      SOLVERS.prepare(puzzle.spot).then(() => {
        if (S.mode === 'daily' && S.daily.view === 'play' && S.daily.set?.date === set.date) {
          const active = S.daily.set.puzzles[S.daily.index];
          if (active?.spot === puzzle.spot && isDailyUnanswered() && refreshSolvedSpot(puzzle.spot)) {
            render({ animate: false });
          } else if (active?.spot === puzzle.spot) {
            render({ animate: false });
          }
        }
      }).catch(() => {});
    }
  }
}

function openDaily(requestedDate = S.daily.date) {
  const today = utcDateString();
  const clamped = isValidDateString(requestedDate)
    ? (requestedDate > today ? today : requestedDate < DAILY_EPOCH ? DAILY_EPOCH : requestedDate)
    : today;
  const set = dailySetForDate(clamped);
  S.mode = 'daily';
  S.daily.date = set.date;
  S.daily.set = set;
  S.daily.shareCopied = false;
  S.daily.liveFeedback = null;
  S.hand = null;
  S.practice = null;
  S.reviewReplay = null;
  S.whatIf = false;
  S.editorOpen = false;
  S.raiseOpen = false;
  S.raiseSize = null;
  S.openSeat = null;
  S.analysisDismissed = true;
  prewarmDailySolves(set);

  const run = dailyRunFor(set.date);
  const nextUnanswered = run.entries.findIndex((e) => !e);
  if (run.completed || nextUnanswered === -1) {
    run.completed = true;
    S.daily.view = 'summary';
    S.daily.index = 0;
    syncUrl();
    render({ animate: false });
    void loadDailyBoard(set.date, run);
    return;
  }

  S.daily.view = 'play';
  S.daily.startedAt = S.daily.startedAt && S.daily.date === clamped ? S.daily.startedAt : Date.now();
  loadDailyPuzzle(nextUnanswered, { openReview: false });
  syncUrl();
}

// The first time the app opens on a new puzzle day, it asks the player to play today's Daily unless
// they already finished it. Onboarding and the basics course come first; the prompt waits for them.
function maybePromptDaily() {
  const today = utcDateString();
  if (S.mode === 'daily' || S.daily.promptOpen || S.onboardingStage || S.basicsCourse || today < DAILY_EPOCH) return;
  if (readStoredJson(STORAGE_DAILY_PROMPT_KEY, null) === today) return;
  const run = S.daily.runs[today];
  if (run?.completed || (Array.isArray(run?.entries) && run.entries.length && run.entries.every(Boolean))) return;
  writeStoredJson(STORAGE_DAILY_PROMPT_KEY, today);
  S.daily.promptOpen = true;
  render({ animate: false });
}

function dailyPromptDialog() {
  const run = S.daily.runs[utcDateString()];
  const done = Array.isArray(run?.entries) ? run.entries.filter(Boolean).length : 0;
  const line = done ? `You have ${DAILY_COUNT - done} of ${DAILY_COUNT} hands left.` : `${DAILY_COUNT} hands, one try each. Everyone gets the same hands.`;
  return `<dialog class="explorer-dialog daily-prompt-dialog" id="daily-prompt" aria-labelledby="daily-prompt-title" style="width:min(440px, calc(100vw - 24px))">
    <header class="explorer-dialog-header">
      <h2 id="daily-prompt-title">${icon('trophy', 18)} Today’s Daily is ready</h2>
      <button class="explorer-close" type="button" data-command="close-daily-prompt" aria-label="Close">×</button>
    </header>
    <div class="explorer-dialog-content"><p class="settings-copy">${line}</p></div>
    <footer class="explorer-dialog-footer">
      <button class="button button-muted" type="button" data-command="close-daily-prompt">Not now</button>
      <button class="button button-primary" type="button" data-command="daily-prompt-play" autofocus>${done ? 'Finish' : 'Play'} today’s Daily</button>
    </footer>
  </dialog>`;
}

function loadDailyPuzzle(index, { openReview = false } = {}) {
  const set = S.daily.set ?? dailySetForDate(S.daily.date);
  S.daily.set = set;
  const safeIdx = Math.max(0, Math.min(DAILY_COUNT - 1, Number(index) || 0));
  const puzzle = set.puzzles[safeIdx];
  const spot = puzzle.spot;
  S.daily.index = safeIdx;
  S.daily.view = 'play';
  S.raiseOpen = false;
  S.raiseSize = null;
  S.editorOpen = false;
  S.openSeat = null;
  S.whatIf = false;
  S.practice = null;
  S.hand = null;
  S.reviewReplay = null;
  S.spot = spot;
  S.realSpot = spot;
  S.view = spotView(spot);
  S.ticker = puzzle.title;

  const baseResult = calculateStrategy(spot, SOLVERS.provider, { exploit: false });
  S.result = baseResult;
  S.realResult = baseResult;
  if (SOLVERS.canPrepare(spot)) solveLive(spot);

  const run = dailyRunFor(set.date);
  const existing = run.entries[safeIdx];
  if (existing) {
    let feedbackResult = baseResult;
    let action = baseResult.actions.find((a) => a.id === existing.actionId) ?? baseResult.actions[0];
    if (existing.sizeGraded && existing.chosenSize != null) {
      const raw = evaluateCustomSizing(spot, existing.chosenSize, SOLVERS.provider);
      if (raw?.sizingMeta) {
        feedbackResult = { ...raw, ...raw.actionLevel, sizedActions: raw.actions };
        feedbackResult.sizingGuide = sizingGuide(spot, SOLVERS.provider);
        action = feedbackResult.actions.at(-1) ?? action;
      }
    }
    const { tone, loss, best } = actionTone(action, feedbackResult.actions);
    const feedback = {
      tone: existing.tone ?? tone,
      verdict: VERDICT_WORD[existing.tone ?? tone] ?? VERDICT_WORD.mixed,
      loss: existing.score?.actionLoss ?? loss,
      spot,
      result: feedbackResult,
      action,
      best,
      sizeGraded: Boolean(existing.sizeGraded),
      sizeLoss: existing.score?.sizeLoss ?? 0,
      sizeWord: existing.score?.sizeWord ?? null,
      sizeTone: existing.score?.sizeTone ?? null,
      bestSize: existing.bestSize ?? null,
    };
    S.daily.liveFeedback = { index: safeIdx, feedback, entry: existing };
    S.result = feedbackResult;
    S.analysisDismissed = !openReview;
  } else {
    S.daily.liveFeedback = null;
    S.analysisDismissed = true;
  }
  render({ animate: false });
}

function commitDailyDecision({
  spot, evaluated, action, best, tone, loss,
  sizeGraded = false, sizeTone = null, sizeWord = null, sizeLoss = 0, chosenSize = null, bestSize = null,
}) {
  const set = S.daily.set;
  const idx = S.daily.index;
  const run = dailyRunFor(set.date);
  if (run.entries[idx]) return; // One-shot lock-in

  const guide = evaluated.sizingGuide ?? sizingGuide(spot, SOLVERS.provider);
  const resolvedBestSize = bestSize ?? (['raise', 'bet-small', 'bet-large'].includes(best?.id) ? (guide?.bestSize ?? best?.size ?? null) : null);
  const score = scoreDailyDecision({
    spot,
    tone,
    actionLoss: loss,
    sizeGraded,
    sizeTone,
    sizeWord,
    sizeLoss,
    chosenSize,
    bestSize: resolvedBestSize,
  });

  const entry = {
    puzzleId: set.puzzles[idx].id,
    actionId: action.id,
    actionLabel: action.label,
    bestActionId: best?.id ?? null,
    bestActionLabel: best?.label ?? null,
    tone,
    sizeGraded: Boolean(sizeGraded),
    chosenSize: chosenSize ?? null,
    bestSize: resolvedBestSize,
    score,
    ts: Date.now(),
  };

  run.entries[idx] = entry;
  const allDone = run.entries.every(Boolean);
  if (allDone && !run.completed) {
    run.completed = true;
    run.elapsedMs = S.daily.startedAt ? Math.max(1000, Date.now() - S.daily.startedAt) : 0;
  }
  saveDailyRuns();

  const feedback = {
    tone,
    verdict: VERDICT_WORD[tone],
    loss,
    spot,
    result: evaluated,
    action,
    best,
    sizeGraded: Boolean(sizeGraded),
    sizeLoss: score.sizeLoss,
    sizeWord: score.sizeWord,
    sizeTone: score.sizeTone,
    bestSize: resolvedBestSize,
  };
  S.daily.liveFeedback = { index: idx, feedback, entry };
  S.result = evaluated;
  S.analysisDismissed = false;
  S.reviewOpen = false;
  playVerdictSound(feedback);
  render({ animate: false });

  if (allDone) void syncDailyLeaderboard(run);
}

function submitDailyRaise(skipWait = false) {
  if (!isDailyUnanswered()) return;
  const bounds = activeRaiseBounds();
  const size = S.raiseSize;
  if (!S.raiseOpen || !bounds || size === null || size < bounds.minSize || size > bounds.maxSize) return;
  const spot = S.spot;
  if (!skipWait && waitForSolve(() => {
    if (S.raiseSize === size) submitDailyRaise(true);
    else render({ animate: false });
  }, spot)) return;

  const raw = evaluateCustomSizing(spot, size, SOLVERS.provider);
  if (!raw.sizingMeta) return;
  const evaluated = { ...raw, ...raw.actionLevel, sizedActions: raw.actions };
  evaluated.sizingGuide = sizingGuide(spot, SOLVERS.provider);
  const action = raw.actions.at(-1);
  const gradedAction = action.offTree ? action : evaluated.actions.at(-1);
  const { tone, loss, best } = actionTone(gradedAction, evaluated.actions);
  const gradedSize = tone === 'miss' ? null : sizeGrade(evaluated.sizingMeta, evaluated.sizingGuide);
  S.raiseOpen = false;
  S.raiseSize = null;

  commitDailyDecision({
    spot,
    evaluated,
    action: gradedAction,
    best,
    tone,
    loss,
    sizeGraded: Boolean(gradedSize),
    sizeTone: gradedSize?.tone ?? null,
    sizeWord: gradedSize?.word ?? null,
    sizeLoss: gradedSize?.loss ?? 0,
    chosenSize: size,
    bestSize: gradedSize?.bestSize ?? evaluated.sizingGuide?.bestSize ?? null,
  });
}

function playDaily(id, skipWait = false) {
  if (!isDailyUnanswered()) return;
  if (id === 'raise') return toggleRaise(!S.raiseOpen);
  S.raiseOpen = false;
  S.raiseSize = null;
  const spot = S.spot;
  if (!skipWait && waitForSolve(() => playDaily(id, true), spot)) return;
  const evaluated = calculateStrategy(spot, SOLVERS.provider, { exploit: false });
  const action = evaluated.actions.find((a) => a.id === id);
  if (!action) return;
  const { tone, loss, best } = actionTone(action, evaluated.actions);
  commitDailyDecision({ spot, evaluated, action, best, tone, loss, sizeGraded: false });
}

function advanceDailyPuzzle() {
  const set = S.daily.set;
  if (!set) return;
  const run = dailyRunFor(set.date);
  const nextIdx = run.entries.findIndex((e, i) => !e && i > S.daily.index);
  const anyUnanswered = nextIdx !== -1 ? nextIdx : run.entries.findIndex((e) => !e);
  if (anyUnanswered !== -1) {
    loadDailyPuzzle(anyUnanswered, { openReview: false });
  } else {
    S.daily.view = 'summary';
    S.daily.liveFeedback = null;
    S.analysisDismissed = true;
    render({ animate: false });
    void loadDailyBoard(set.date, run);
  }
}

// The Daily results page adds the day's number and total score to the challenge (never the hands).
function challengeDailyScore() {
  if (S.mode !== 'daily' || S.daily.view !== 'summary' || !S.daily.set) return null;
  const run = dailyRunFor(S.daily.set.date);
  if (!run?.completed) return null;
  const summary = summarizeDailyRun(run.entries);
  return { number: S.daily.set.number, points: summary.totalPoints, maxPoints: summary.maxPoints };
}

async function copyDailyShare() {
  const set = S.daily.set;
  if (!set) return;
  const run = dailyRunFor(set.date);
  const summary = summarizeDailyRun(run.entries);
  const lb = S.daily.leaderboard;
  const ranked = lb?.status === 'ready' && lb.date === set.date && lb.myRank;
  const text = formatDailyShareText({
    number: set.number,
    summary,
    rank: ranked ? lb.myRank : null,
    players: ranked ? lb.totalPlayers : null,
  });
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.append(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    S.daily.shareCopied = true;
    clearTimeout(S.daily.shareTimer);
    S.daily.shareTimer = setTimeout(() => {
      S.daily.shareCopied = false;
      if (S.mode === 'daily' && S.daily.view === 'summary') render({ animate: false });
    }, 2600);
    render({ animate: false });
  } catch { /* clipboard denied */ }
}

async function syncDailyLeaderboard(run) {
  if (!run?.completed || !run.ranked || run.submitted) return;
  const summary = summarizeDailyRun(run.entries);
  try {
    const sent = await boards.submitDaily({
      date: run.date,
      totalPoints: summary.totalPoints,
      totalEvLoss: summary.totalEvLoss,
      sizingBest: summary.sizingBest,
      sizingCount: summary.sizingCount,
      elapsedMs: run.elapsedMs || 0,
      emojis: summary.emojis,
    });
    if (!sent) return;
    run.submitted = true;
    saveDailyRuns();
  } catch { /* migration may not be deployed yet — stay gracefully local */ }
}

async function loadDailyBoard(dateStr, run = null) {
  S.daily.leaderboard = { date: dateStr, status: 'loading' };
  if (S.mode === 'daily' && S.daily.view === 'summary') render({ animate: false });
  try {
    if (run?.completed && run.ranked && !run.submitted) await syncDailyLeaderboard(run);
    const board = await boards.dailyBoard(dateStr);
    if (S.daily.date !== dateStr) return;
    S.daily.leaderboard = {
      date: dateStr,
      status: 'ready',
      ...board,
      totalPlayers: board.total,
      myRank: board.mine?.rank ?? null,
    };
  } catch {
    S.daily.leaderboard = { date: dateStr, status: 'unavailable' };
  }
  if (S.mode === 'daily' && S.daily.view === 'summary') render({ animate: false });
}

async function saveDailyHandle(handle) {
  if (!S.account.user || typeof accountClient.saveDailyHandle !== 'function') return;
  S.daily.handleSaving = true;
  S.daily.handleNotice = '';
  render({ animate: false });
  try {
    const saved = await accountClient.saveDailyHandle(handle);
    S.daily.handleDraft = saved;
    S.daily.handleNotice = 'Saved ✓';
    await loadDailyBoard(S.daily.date);
  } catch (error) {
    S.daily.handleNotice = error?.message || 'Could not save handle.';
  } finally {
    S.daily.handleSaving = false;
    if (S.mode === 'daily') render({ animate: false });
  }
}

function submitRaise(skipWait = false) {
  if (S.decisionBeat || S.awaitingSolve) return;
  if (S.mode === 'daily') return submitDailyRaise(skipWait);
  const bounds = activeRaiseBounds();
  const size = S.raiseSize;
  if (!S.raiseOpen || !bounds || size === null || size < bounds.minSize || size > bounds.maxSize) return;
  if (preActBlocking()) return nudgePreAct();
  const practice = S.practice && !S.practice.feedback;
  const spot = practice ? S.spot : S.realSpot;
  if (!skipWait && waitForSolve(() => {
    if (S.raiseSize === size) submitRaise(true);
    else render({ animate: false });
  }, spot)) return;
  const raw = evaluateCustomSizing(spot, size, solverForSpot(spot));
  if (!raw.sizingMeta) return;
  // Two grades: the action is judged with the raise at its best size (was raising right?), and the
  // size gets its own grade in the ruler (Best / Fine / Too big / Too small). A wild size no longer
  // turns a correct raise into a "Poor choice"; its cost shows on the size grade instead.
  const evaluated = { ...raw, ...raw.actionLevel, sizedActions: raw.actions };
  evaluated.sizingGuide = sizingGuide(spot, solverForSpot(spot));
  const action = raw.actions.at(-1); // the chips actually put in
  const graded = action.offTree ? action : evaluated.actions.at(-1); // best evaluated "Raise" / "Bet"
  S.raiseOpen = false;
  S.raiseSize = null;

  if (practice) {
    S.result = evaluated;
    S.practice.feedback = rankStreak(withSizeGrade(grade(graded, evaluated, spot), evaluated));
    S.analysisDismissed = false;
    S.reviewOpen = false;
    requestCoaching();
    return render({ animate: false });
  }

  S.feedback = { ...rankStreak(withSizeGrade(grade(graded, evaluated, spot), evaluated)), street: S.hand.street, questions: takePreAct(), read: takeRead() };
  S.analysisDismissed = false;
  S.reviewOpen = false;
  S.whatIf = false;
  S.spot = spot;
  S.result = evaluated;
  S.realResult = evaluated;
  // A sized raise must commit the entered amount even if it covers the main opponent.
  reviewAfterAction({ ...action, id: 'raise' });
}

function play(id, skipWait = false) {
  if (S.decisionBeat || S.awaitingSolve) return;
  if (S.mode === 'daily') return playDaily(id, skipWait);
  if (preActBlocking()) return nudgePreAct();
  if (id === 'raise') return toggleRaise(!S.raiseOpen);
  S.raiseOpen = false;
  S.raiseSize = null;
  if (S.practice && !S.practice.feedback) {
    if (!skipWait && waitForSolve(() => play(id, true), S.spot)) return;
    const action = S.result.actions.find((entry) => entry.id === id);
    if (!action) return;
    S.practice.feedback = rankStreak(grade(action, S.result, S.spot));
    S.analysisDismissed = false;
    playVerdictSound(S.practice.feedback);
    S.reviewOpen = false;
    requestCoaching();
    return render({ animate: false });
  }
  if (S.playing || S.reviewReplay || S.whatIf || !S.hand || S.hand.complete || !heroToAct(S.hand)) return;
  // A double-click (or a held key) should not also answer the next decision that appears under it.
  if (performance.now() - (S.lastDecisionShownAt ?? 0) < 350) return;
  if (!skipWait && waitForSolve(() => play(id, true))) return;
  const action = S.realResult.actions.find((a) => a.id === id);
  if (!action) return;
  S.feedback = { ...rankStreak(grade(action)), street: S.hand.street, questions: takePreAct(), read: takeRead() };
  S.analysisDismissed = false;
  S.reviewOpen = false;
  S.whatIf = false;
  S.spot = S.realSpot;
  S.result = S.realResult;
  reviewAfterAction(action);
}

// ---------- what-if edits ----------
function whatIf(patch, reason) {
  const revealed = revealedStrategy();
  if (S.playing || !revealed) return;
  const next = updateSpot(revealed.spot, patch);
  if (Object.hasOwn(patch, 'heroRangeWeights')) {
    next.heroRangeLabel = undefined;
    next.heroRangeBasis = undefined;
    next.heroRangeRetainedHand = undefined;
  }
  if (Object.hasOwn(patch, 'opponentRangeWeights')) {
    next.opponentRangeLabel = undefined;
    next.opponentRangeBasis = undefined;
    next.opponentRangeConditioned = undefined;
    next.streetStartOpponentRangeWeights = undefined;
  }
  S.result = revealed.result;
  S.practice = null;
  S.whatIf = true;
  const group = S.result?.grouped ? (next.street === 'preflop' || next.toCall > 0 ? 'raise' : 'bet') : undefined;
  compute(next, reason, { asWhatIf: true, group });
  render();
}

function backToHand() {
  S.raiseOpen = false;
  S.raiseSize = null;
  S.whatIf = false;
  S.practice = null;
  S.editorOpen = false;
  S.previous = S.result;
  S.spot = S.realSpot;
  S.result = S.realResult;
  S.deltaReason = 'Back to the real hand';
  render();
}

function compareDecision() {
  const feedback = visibleReview();
  if (S.playing || !feedback) return;
  const { result } = feedback;
  const pivot = result.pivotChange;
  if (!pivot) return;
  const comparisonModel = S.practice?.mode === 'mix' ? S.practice.mix : null;
  S.editorOpen = false;
  S.whatIf = true;
  S.reviewOpen = false;
  S.result = result;
  S.practice = null;
  compute(pivot.state, pivot.description, { asWhatIf: true, group: result.grouped, comparisonModel });
  render();
  document.querySelector('.table-shell')?.scrollIntoView({ block: 'nearest' });
}

async function practiceAnother(mode) {
  const feedback = visibleReview();
  if (S.playing || !feedback || feedback.preparingPractice) return;
  const anchor = S.practice?.anchor ?? feedback.spot;
  const pivot = S.practice?.anchor ? S.practice.pivot : feedback.result.pivotChange;
  const profileDrill = S.practice?.profileDrill;
  let mix = S.practice?.mix;
  if (mode === 'mix' && !mix) {
    const room = S.mode;
    feedback.preparingPractice = true;
    render({ animate: false });
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    feedback.preparingPractice = false;
    if (S.mode !== room || visibleReview() !== feedback) return;
    mix = createPracticeMix(anchor, pivot, SOLVERS.provider);
    if (!mix) {
      feedback.practiceNotice = 'No close lookalike found for this spot.';
      return render({ animate: false });
    }
  }
  const round = mode === 'mix'
    ? nextMixedSpot(mix, feedback.spot, Math.random, seenProfileSpots(profileDrill))
    : { ...similarSpot(anchor, feedback.spot), kind: 'same' };
  S.practice = { feedback: null, anchor, pivot, mode, mix, round, profileDrill };
  S.editorOpen = false;
  S.reviewOpen = false;
  S.whatIf = true;
  S.result = null;
  S.ticker = '';
  compute(round.spot, '', { asWhatIf: true });
  render();
  document.querySelector('.table-shell')?.scrollIntoView({ block: 'nearest' });
  document.querySelector('.decision-buttons [data-play]')?.focus({ preventScroll: true });
}

// ---------- rendering ----------
// The session at a glance (hands, result, accuracy), opening to win rate, EV lost and accuracy by
// situation. bb/100 needs many hands to mean much, so it shows the sample size next to it.
function sessionStats() {
  const { decisions, matched, evLoss, handsWithDecisions, hands, net, bySpot, rangeQuestions } = S.session;
  if (!decisions && !hands && !rangeQuestions.answered) return '';
  const acc = decisions ? Math.round((matched / decisions) * 100) : null;
  const signedBB = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(round2(n))} BB`;
  const winRate = hands >= PROFILE_MIN_SAMPLES.winRate ? round2(net / hands * 100) : null;
  const spots = Object.entries(bySpot).map(([name, b]) => ({ name, ...b, acc: Math.round((b.ok / b.n) * 100) }))
    .sort((a, b) => a.acc - b.acc || b.loss - a.loss).slice(0, 6);
  const row = (label, value, note = '') => `<div class="ss-row"><span>${label}</span><b>${value}</b>${note ? `<small>${note}</small>` : ''}</div>`;
  return `<details class="session-stats session-panel" ${S.sessionOpen ? 'open' : ''}>
    <summary>Session stats${acc != null ? ` · ${acc}% accuracy` : ''}</summary>
    <div class="ss-body">
      <div class="ss-head">This session</div>
      ${row('Hands with graded decisions', handsWithDecisions)}
      ${row('Completed full hands', hands)}
      ${row('Full-hand result', hands ? signedBB(net) : '—')}
      ${winRate == null ? '' : row('Full-hand win rate', `${winRate > 0 ? '+' : winRate < 0 ? '−' : ''}${Math.abs(winRate)} BB/100`)}
      ${row('Decisions in strategy', decisions ? `${matched}/${decisions} (${acc}%)` : '—')}
      ${row('Range questions correct', rangeQuestions.answered ? `${rangeQuestions.correct}/${rangeQuestions.answered}` : '—')}
      ${row('Decision EV lost', `${evLoss > 0 ? '−' : ''}${evLoss} BB`)}
      ${spots.length ? `<div class="ss-head">Accuracy by situation</div>${spots.map((s) => `<div class="ss-spot"><span>${safe(s.name)}</span><i style="--a:${s.acc}%"></i><b>${s.acc}%</b><small>${s.ok}/${s.n}</small></div>`).join('')}` : ''}
    </div>
  </details>`;
}

// The review ruler and the live thumb use the same scale, including for exact typed amounts.
const sizePct = (size, range) => range?.stops ? stopPercent(range.stops, size, range.track)
  : 100 * Math.pow(Math.max(0, Math.min(1, (size - range.minSize) / Math.max(0.01, range.maxSize - range.minSize))), 1 / 2.1);

function zoneMarks(guide, range) {
  const left = (x) => sizePct(x, range);
  const span = (z, cls) => `<span class="sz-zone ${cls}" style="--p:${left(z.min)};--w:${Math.max(1.5, left(z.max) - left(z.min))}"></span>`;
  return `${span(guide.fine, 'sz-fine')}${span(guide.best, 'sz-best')}
    ${guide.solved.map((p) => `<span class="sz-solved" style="--p:${left(p.size)}" title="Solved size ${round2(guide.committed + p.size)} BB · ${p.frequency}%"></span>`).join('')}
    <span class="sz-star" style="--p:${left(guide.bestSize)}">★</span>`;
}

function raiseSizingForm(bounds) {
  const { committed, minSize, maxSize } = bounds;
  const minimum = round2(committed + minSize);
  const maximum = round2(committed + maxSize);
  const activeSize = S.raiseSize;
  const total = activeSize === null ? null : round2(committed + activeSize);
  const verb = bounds.isRaise ? 'Raise' : 'Bet';
  const last = SIZING_TRACK_MAX;
  const position = activeSize === null ? 0 : sizeToSliderPos(activeSize, bounds);
  const marks = bounds.rulerMarks ?? [];
  const potMark = marks.find(({ pct }) => pct === 100);
  const potShare = sizingPotShare(activeSize, bounds);
  return `<form class="sizing-control" id="raise-sizing" data-raise-form aria-label="${verb} sizing">
    <div class="sizing-top-bar">
      <p class="sizing-entry-copy" id="raise-entry-help"><span class="sizing-drag-copy">Drag or enter an amount.</span><span class="sizing-swipe-copy">Swipe anywhere or enter an amount.</span></p>
      <label class="sizing-amount"><span class="sizing-verb">${sizingAction(bounds)}</span><input type="number" data-raise-amount inputmode="decimal" min="${minimum}" max="${maximum}" step="0.01" required value="${total ?? ''}" placeholder="—" aria-label="${sizingAction(bounds)} amount in big blinds" aria-describedby="raise-entry-help raise-size-limits"><span class="sizing-unit">BB</span></label>
      ${bounds.showPotShare ? `<output class="sizing-pct ${potShare ? '' : 'is-empty'}" data-raise-pct>${potShare || '—'}</output>` : ''}
    </div>
    <div class="sizing-scale">
      <div class="sizing-ruler${marks.length ? ' has-pot-marks' : ''}" style="--sizing-progress:${position / Math.max(1, last) * 100}%">
        <div class="sizing-rail" aria-hidden="true">
          <div class="sizing-rail-track"></div>
          ${marks.map((mark) => {
            const isPot = mark.pct === 100;
            const edge = mark.position < 8 ? 'at-start' : mark.position > 92 ? 'at-end' : '';
            return `<span class="sizing-pot-mark ${isPot ? 'is-pot' : ''} ${edge}" style="--mark:${mark.position}%" data-pot-multiple="${mark.multiple}">${mark.showLabel ? `<span class="sizing-mark-label">${mark.pct}%</span>` : ''}</span>`;
          }).join('')}
        </div>
        <input type="range" class="sizing-slider ${activeSize === null ? 'is-unset' : ''}" data-raise-slider min="0" max="${last}" step="1" value="${position}" aria-label="Choose a ${verb.toLowerCase()} size" aria-describedby="raise-entry-help raise-size-limits${potMark ? ' raise-pot-reference' : ''}" aria-valuetext="${total === null ? 'No size selected' : `${total} big blinds`}">
      </div>
      ${potMark ? `<span class="sr-only" id="raise-pot-reference">100% pot ${verb.toLowerCase()} ${bounds.isRaise ? 'to ' : ''}${round2(committed + potMark.size)} big blinds.</span>` : ''}
      <div class="sizing-limits" id="raise-size-limits">
        <span>Min ${minimum} BB</span>
        <span>Max ${maximum} BB</span>
      </div>
    </div>
    <div class="sizing-actions">
      <button type="button" class="btn btn-ghost" data-command="cancel-raise">Cancel</button>
      <button type="submit" class="btn act act-raise" ${total === null ? 'disabled' : ''}>${total === null ? 'Choose size' : `${sizingAction(bounds)} ${total} BB`}</button>
    </div>
  </form>`;
}

// The bet/raise sizer opens over the bottom of the table, just above the action buttons, so the
// page never has to scroll down to it (and the table never moves).
function raisePopup() {
  if (S.playing || S.awaitingSolve || !S.raiseOpen) return '';
  if (S.mode === 'daily') {
    const bounds = activeRaiseBounds();
    return bounds ? `<div class="raise-popup">${raiseSizingForm(bounds)}</div>` : '';
  }
  const practice = S.practice && !S.practice.feedback;
  if (!practice && (S.whatIf || !S.hand || S.hand.complete || S.reviewReplay)) return '';
  const bounds = activeRaiseBounds();
  return bounds ? `<div class="raise-popup">${raiseSizingForm(bounds)}</div>` : '';
}

function continuationLabel(choice, spot) {
  if (choice.id === 'all-in') return 'all-in';
  if (['fold', 'check', 'call'].includes(choice.id)) return choice.label?.toLowerCase() || choice.id;
  const amount = round2((spot.heroCommitted ?? 0) + choice.size);
  return spot.street === 'preflop' || spot.toCall > 0 ? `raise to ${amount} BB` : `bet ${amount} BB`;
}

function continuationButtons() {
  const { action, alternative, nextHand } = S.reviewReplay;
  if (nextHand) return `<button type="button" class="btn btn-primary" data-command="continue-hand">${icon('shuffle', 15)} Next hand</button>`;
  if (!alternative) return '<button type="button" class="btn btn-primary" data-command="continue-hand">Continue hand →</button>';
  const spot = S.feedback.spot;
  return `<div class="line-choices" role="group" aria-label="Continue hand">
    <button type="button" class="btn btn-ghost" data-command="continue-hand" data-line="own">Keep ${safe(continuationLabel(action, spot))}</button>
    <button type="button" class="btn btn-primary" data-command="continue-hand" data-line="recommended">Play ${safe(continuationLabel(alternative, spot))}</button>
  </div>`;
}

function decisionBar() {
  const hand = S.hand;
  if (S.playing) {
    return `<div class="decision-bar replay-bar">${S.replaySkippable ? '<button type="button" class="btn btn-ghost" data-command="skip">Skip replay</button>' : ''}</div>`;
  }
  if (S.awaitingSolve) return '<div class="decision-bar replay-bar"><span role="status">Checking solver…</span></div>';
  const revealed = revealedStrategy();
  const reopenAnalysisBtn = revealed && S.analysisDismissed
    ? `<button type="button" class="btn btn-ghost reopen-bar-btn" data-command="open-analysis" title="Show hand analysis${revealed.verdict ? ` (${safe(revealed.verdict)})` : ''}">Analysis</button>`
    : '';
  if (S.mode === 'daily') {
    const run = S.daily.set ? dailyRunFor(S.daily.date) : null;
    if (!isDailyUnanswered()) {
      const nextIdx = run ? run.entries.findIndex((e, i) => !e && i > S.daily.index) : -1;
      const anyUnanswered = nextIdx !== -1 ? nextIdx : (run ? run.entries.findIndex((e) => !e) : -1);
      const nextLabel = anyUnanswered !== -1 ? 'Next puzzle →' : 'See results →';
      return `<div class="decision-bar">
        ${reopenAnalysisBtn}
        <button type="button" class="btn btn-primary" data-command="daily-next-puzzle">${nextLabel}</button>
      </div>`;
    }
    const bounds = activeRaiseBounds();
    const actions = buttonActions(S.result?.actions ?? [], bounds);
    const raiseOpen = S.raiseOpen && bounds;
    return `<div class="decision-bar">
      <div class="decision-buttons" role="group" aria-label="Your available actions">${actions.map((a, i) => {
        const isRaise = (a.play ?? a.id) === 'raise';
        return `<button type="button" class="act act-${safe(a.id)} tone-${actionTones[a.id] || 'violet'}" data-play="${safe(a.play ?? a.id)}" title="${safe(a.label)} (key ${i + 1})" ${isRaise ? `aria-expanded="${Boolean(raiseOpen)}" ${raiseOpen ? 'aria-controls="raise-sizing"' : ''}` : ''}><kbd aria-hidden="true">${i + 1}</kbd>${actionLabel(a)}${!isRaise && a.size > 0 ? `<small>${round2(a.size)} BB</small>` : ''}</button>`;
      }).join('')}</div>
    </div>`;
  }
  const practice = S.practice && !S.practice.feedback;
  if (!practice && (S.whatIf || !hand)) {
    if (S.practice?.mode === 'mistakes' && S.mistakeBank.length) {
      return `<div class="decision-bar">
        ${reopenAnalysisBtn}
        <button type="button" class="btn btn-primary" data-command="next-mistake">Next lookalike →</button>
        <button type="button" class="btn btn-ghost" data-command="next-spot">Deal random hand</button>
      </div>`;
    }
    if (!hand && S.activePatternId) {
      return `<div class="decision-bar">
        ${reopenAnalysisBtn}
        <button type="button" class="btn btn-primary" data-command="next-pattern">Next pattern →</button>
        <button type="button" class="btn btn-ghost" data-command="back-to-learn">Decision graph</button>
        <button type="button" class="btn btn-ghost" data-command="next-spot">Deal random hand</button>
      </div>`;
    }
    return `<div class="decision-bar">${reopenAnalysisBtn}<button type="button" class="btn btn-primary" data-command="${hand ? 'back-to-hand' : 'next-spot'}">${hand ? hand.complete ? 'Back to hand review' : 'Resume hand' : 'Deal a hand'}</button></div>`;
  }
  if (!practice && hand.complete) {
    return `<div class="decision-bar">${reopenAnalysisBtn}<button type="button" class="btn btn-primary" data-command="next-spot">${icon('shuffle', 15)} Next hand</button></div>`;
  }
  if (!practice && S.reviewReplay) {
    return `<div class="decision-bar">${reopenAnalysisBtn}${continuationButtons()}</div>`;
  }
  const question = S.preActDismissed && preActReady()?.list.find((entry) => entry.answerId == null);
  if (question) {
    const qLabel = question.type === 'equityQuestions'
      ? 'Pot odds & equity question'
      : question.type === 'bluffQuestions'
        ? 'Concept question'
        : 'Range question';
    return `<div class="decision-bar"><button type="button" class="btn btn-primary" data-command="open-preact">
      ${qLabel} →
    </button></div>`;
  }
  if (preActAtTable()?.status === 'loading') return '<div class="decision-bar replay-bar"><span role="status">Preparing a question…</span></div>';
  const bounds = activeRaiseBounds();
  const actions = buttonActions((practice ? S.result : S.realResult)?.actions ?? [], bounds);
  const raiseOpen = S.raiseOpen && bounds;
  // Locked buttons stay clickable so a click can point to the unanswered question.
  const locked = preActBlocking();
  const settling = S.decisionBeat;
  return `<div class="decision-bar ${locked || settling ? 'is-locked' : ''}" ${settling ? 'aria-busy="true"' : ''}>
    <div class="decision-buttons" role="group" aria-label="Your available actions${locked && !settling ? ' (answer the question first)' : ''}">${actions.map((a, i) => {
      const isRaise = (a.play ?? a.id) === 'raise';
      return `<button type="button" class="act act-${safe(a.id)} tone-${actionTones[a.id] || 'violet'}" data-play="${safe(a.play ?? a.id)}" ${settling ? 'disabled' : locked ? 'aria-disabled="true"' : ''} title="${safe(a.label)} (key ${i + 1})" ${isRaise ? `aria-expanded="${Boolean(raiseOpen)}" ${raiseOpen ? 'aria-controls="raise-sizing"' : ''}` : ''}><kbd aria-hidden="true">${i + 1}</kbd>${actionLabel(a)}${!isRaise && a.size > 0 ? `<small>${round2(a.size)} BB</small>` : ''}</button>`;
    }).join('')}</div>
    ${practice ? `<button type="button" class="btn btn-ghost practice-exit-btn" data-command="${hand ? 'back-to-hand' : 'next-spot'}" aria-label="${hand ? 'Back to hand' : 'Deal random hand'}" title="${hand ? 'Back to hand' : 'Deal random hand'}">${icon(hand ? 'history' : 'shuffle', 18)}<span>${hand ? 'Back to hand' : 'Deal random hand'}</span></button>` : ''}
  </div>`;
}

function raiseSizingReview(spot, meta, guide, actionLoss = 0) {
  if (!meta) return '';
  const committed = spot.heroCommitted ?? 0;
  const bestSize = guide?.bestSize ?? meta.optimalSize;
  const mine = round2(committed + meta.size);
  const top = round2(committed + bestSize);
  const { tone, word, loss: sizeLoss } = sizeGrade(meta, guide);
  const solvedEv = ['solver-exact', 'solver-size-reference'].includes(meta.method) && !/illustrative/i.test(guide?.source ?? '');
  const evGap = sizeLoss >= 0.05 ? `${solvedEv ? '' : '≈'}−${round2(sizeLoss)} BB` : '';
  const benchmark = guide?.source ?? (meta.method === 'constrained-equilibrium' ? 'Training estimate' : 'Imported solver sizes');
  const range = sliderBounds(spot) ?? { minSize: meta.minSize, maxSize: meta.maxSize };
  const ruler = guide ? `<div class="sz-track sz-ruler" aria-hidden="true">${zoneMarks(guide, range)}
      <span class="sz-you sz-you-${tone}" style="--p:${sizePct(meta.size, range)}"></span>
    </div>` : '';
  return `<div class="sz-review sz-review-${tone}" aria-label="Raise size: yours ${mine} BB, best ${top} BB" title="${safe([benchmark, meta.methodNote].filter(Boolean).join(' · '))}">
    <div class="sz-review-head"><strong>${word}</strong><span class="sz-legend"><span class="sz-key-you sz-you-${tone}">You ${mine} BB</span><span class="sz-key-best">★ Best ${top} BB</span></span>${evGap ? `<span class="v-ev">${evGap}</span>` : ''}</div>
    ${ruler}
  </div>`;
}

function feedbackBox() {
  if (S.whatIf && !S.practice) return '';
  const f = visibleReview();
  if (!f) return '';
  if (f.tone === 'ungraded') return `<div class="panel"><strong>${safe(f.verdict)}</strong><p>This spot uses a check-only starting tree. Leads have no supported EV estimate here.</p></div>`;
  const mixed = S.practice?.mode === 'mix';
  const mistakeMode = S.practice?.mode === 'mistakes';
  const round = mixed ? S.practice.round : null;
  const disablePractice = S.playing || f.preparingPractice;
  const sizeBlock = f.sizeGraded === false ? '' : raiseSizingReview(f.spot, f.result.sizingMeta, f.result.sizingGuide, f.loss ?? 0);
  if (S.mode === 'daily') {
    return verdictCard(f, { history: [], review: sizeBlock });
  }
  const savedInBank = isSpotSavedInMistakeBank(f.spot);
  const mp = f.mistakeProgress;
  const mistakeBanner = mp?.status === 'mastered'
    ? `<div class="review-context"><span class="practice-reveal tone-good">${CLEAR_STREAK} right in a row: cleared from your leaks</span></div>`
    : mp?.status === 'progress'
      ? `<div class="review-context"><span class="practice-reveal">${mp.streak}/${CLEAR_STREAK} right in a row</span></div>`
      : mistakeMode
        ? `<div class="review-context"><span class="practice-reveal">Leak practice${S.practice?.leak ? `: ${safe(S.practice.leak)}` : ''} · ${S.mistakeBank.length} saved</span></div>`
        : '';
  // The pre-act answers are reviewed after the action's explanation (see analysisModal).
  const review = `${sizeBlock}<div class="decision-review-bar">
      ${round ? `<div class="review-context"><span class="practice-reveal">${round.kind === 'same' ? `Similar spot${round.change ? ` · ${safe(round.change)}` : ''}` : `Lookalike · ${safe(round.change)}`}</span></div>` : mistakeBanner}
      <div class="review-actions" role="group" aria-label="Practice again">
        <button type="button" class="btn ${mixed || mistakeMode ? 'btn-ghost' : 'btn-primary'}" data-command="practice-related" title="The same situation with a nearby hand" ${disablePractice ? 'disabled' : ''}>Similar spot</button>
        <button type="button" class="btn ${mixed ? 'btn-primary' : 'btn-ghost'}" data-command="practice-mix" title="Half the same spot, half close lookalikes" ${disablePractice ? 'disabled' : ''}>${f.preparingPractice ? 'Finding…' : '50/50 mix'}</button>
        ${f.result.pivotChange ? `<button type="button" class="btn btn-ghost" data-command="compare-decision" ${S.playing ? 'disabled' : ''}>Compare change</button>` : ''}
        <button type="button" class="btn btn-ghost ${savedInBank ? 'is-saved-mistake' : ''}" data-command="toggle-save-mistake" title="${savedInBank ? 'Remove this spot from your leaks' : 'Save this spot to your leaks for lookalike practice'}">${savedInBank ? 'Saved ✓' : 'Save spot'}</button>
        ${mistakeMode && S.mistakeBank.length ? `<button type="button" class="btn btn-primary" data-command="next-mistake">Next lookalike →</button>` : ''}
      </div>
      ${f.practiceNotice ? `<p class="practice-notice" role="status">${safe(f.practiceNotice)}</p>` : ''}
    </div>`;
  return verdictCard(f, { history: S.session.history, review });
}

// ---------- after-hand range recap ----------
const GRID_RANKS = 'AKQJT98765432';

function recapSlot() {
  const hand = S.hand;
  if (!hand?.complete || S.whatIf || S.practice || S.playing) return '';
  if (hand._recap !== undefined) return hand._recap ? `<div id="hand-recap">${recapHtml(hand._recap)}</div>` : '';
  // Working the range out takes a moment, so it fills in after the showdown animation has started.
  if (!hand._recapQueued) {
    hand._recapQueued = true;
    setTimeout(() => {
      const recap = handRecap(hand);
      const slot = document.getElementById('hand-recap');
      if (!slot || S.hand !== hand) return;
      if (recap) slot.innerHTML = recapHtml(recap);
      else slot.remove();
    }, 650);
  }
  return '<div id="hand-recap"><section class="hand-recap is-loading" aria-busy="true"><p class="recap-loading">Working out the opponent’s range…</p></section></div>';
}

function recapGrid(weights, actualKey) {
  const cells = [];
  for (let i = 0; i < 13; i += 1) {
    for (let j = 0; j < 13; j += 1) {
      const a = GRID_RANKS[i];
      const b = GRID_RANKS[j];
      const key = i === j ? a + b : i < j ? `${a}${b}s` : `${b}${a}o`;
      const w = weights.get(key) ?? 0;
      cells.push(`<span class="rg-cell ${w > 0 ? 'is-in' : ''} ${key === actualKey ? 'is-actual' : ''}" style="--w:${w.toFixed(2)}" title="${key}: ${Math.round(w * 100)}%">${key}</span>`);
    }
  }
  return `<div class="recap-grid-scroll"><div class="recap-grid" role="img" aria-label="13 by 13 grid of the opponent's range">${cells.join('')}</div></div>`;
}

function recapHtml(r) {
  const canonical = (cards) => {
    const [x, y] = cards;
    if (x[0] === y[0]) return x[0] + y[0];
    const [hi, lo] = GRID_RANKS.indexOf(x[0]) < GRID_RANKS.indexOf(y[0]) ? [x, y] : [y, x];
    return `${hi[0]}${lo[0]}${x[1] === y[1] ? 's' : 'o'}`;
  };
  const profile = r.profile && r.profile !== 'gto' ? ` <small>(${safe(PROFILES[r.profile]?.label ?? r.profile)})</small>` : '';
  const line = r.line.map((st) => `<li><b>${safe(st.name)}</b> ${st.moves.map(safe).join(' · ')}</li>`).join('');
  const makeup = r.makeup.length ? `<div class="recap-makeup">${r.makeup.map((m) => `<div class="rm-row"><span>${safe(m.label)}</span><i style="--s:${(m.share * 100).toFixed(1)}%"></i><b>${Math.round(m.share * 100)}%</b></div>`).join('')}</div>` : '';
  const actual = r.actual ? `<p class="recap-actual">Showdown: ${r.actual.cards.map((c) => cardHtml(c, { size: 'xs' })).join('')}${r.actual.hand ? ` <span>${safe(r.actual.hand)}</span>` : ''}</p>` : '';
  const d = r.decision;
  const decision = d ? `<div class="recap-decision">
      <div class="rd-head">${safe(titleCase(d.street))}: ${safe(d.action)}${d.toCall > 0 ? ` (${round2(d.toCall)} BB)` : ''}</div>
      <div class="rd-stats"><span><small>Equity</small><strong>${d.equity}%</strong></span>${d.needed != null ? `<span><small>Pot odds</small><strong>${d.needed}%</strong></span>` : ''}</div>
      ${d.note ? `<p>${safe(d.note)}</p>` : ''}
    </div>` : '';
  return `<section class="hand-recap" aria-label="Opponent range recap">
    <header class="recap-head"><h3>${safe(r.position)} range${profile}</h3><span class="recap-combos">≈${r.combos} combos</span></header>
    <ol class="recap-line">${line}</ol>
    ${decision}
    <div class="recap-body">
      ${recapGrid(r.weights, r.actual ? canonical(r.actual.cards) : null)}
      <div class="recap-side">${actual}${makeup}</div>
    </div>
  </section>`;
}

function tableCaption() {
  const v = S.whatIf ? S.spot : S.view;
  if (!v) return '';
  if (v.complete && S.hand?.complete) return '';
  return v.street === 'preflop' ? 'Blinds 0.5 / 1' : `${v.street[0].toUpperCase()}${v.street.slice(1)}`;
}

function tableMarkup() {
  const preview = (S.whatIf || S.mode === 'daily') && S.spot;
  const view = preview ? spotView(S.spot) : S.view;
  // Live frames are drawn against the last frame shown, so only what changed animates (deal, chips, pot, muck).
  const prev = preview ? view : S.tablePrev;
  const markup = renderTable(view, { openSeat: preview ? null : S.openSeat, caption: tableCaption(), showSeatTags: !preview && S.showSeatTags, preview, prev, hud: preview ? '' : hudHtml(), startStack: S.mode === 'daily' ? (S.spot?.stackDepth ?? 100) : S.stackDepth, playbackPosition: S.playbackPosition });
  S.renderedBoard = view.board;
  if (!preview) {
    if (prev !== view) tableSounds(prev, view);
    const hero = view.seats.find((s) => s.isHero);
    if (hero && view.complete && prev && prev.id === view.id && !prev.complete && view.winners.includes(hero.position)) requestAnimationFrame(showWinSparks);
    S.tablePrev = view;
  }
  return markup;
}

function tableSounds(prev, view) {
  if (!view) return;
  if (!prev || prev.id !== view.id) { sfx('deal'); return; }
  const newCards = view.board.filter((c) => !prev.board.includes(c)).length;
  for (let i = 0; i < newCards; i += 1) sfx('card', i);
  const bet = view.seats.some((s) => s.committed > (prev.seats.find((p) => p.position === s.position)?.committed ?? 0) + 1e-9);
  if (bet) sfx('chip');
  else if (view.seats.some((s) => s.lastAction?.type === 'check' && prev.seats.find((p) => p.position === s.position)?.lastAction?.type !== 'check')) sfx('check');
  const hero = view.seats.find((x) => x.isHero)?.position;
  if (view.complete && !prev.complete && view.winners.includes(hero)) setTimeout(() => sfx('win'), 420);
}

// The ranked streak for the street just played, with its best. Tapping it opens the leaderboards.
function rankedPill() {
  const kind = S.mode === 'preflop' ? 'preflop' : S.mode === 'postflop' ? 'postflop' : S.streakKind;
  const { run, best } = S.streaks[kind] ?? { run: 0, best: 0 };
  const up = run > (S.hudRanked?.[kind] ?? 0);
  S.hudRanked = { ...(S.hudRanked ?? {}), [kind]: run };
  const heat = run >= 30 ? 'is-hot is-blazing is-legend' : run >= 15 ? 'is-hot is-blazing' : run >= 6 ? 'is-hot' : '';
  const label = `${kind === 'preflop' ? 'Preflop' : 'Postflop'} streak ${run}, best ${best}`;
  return `<button type="button" class="hud-streak hud-ranked ${heat} ${up && run > 0 ? 'is-up' : ''}" data-command="open-boards" data-board-tab="${kind}" aria-label="${label}" title="${label}">
    <span class="hud-kind" aria-hidden="true">${kind === 'preflop' ? 'PF' : 'POST'}</span>${flameSvg(13)}<strong>${run}</strong><span class="hud-best">${icon('trophy', 11)}${best}</span></button>`;
}

// Streak, best streak and session accuracy in the table's corner.
function hudHtml() {
  const { decisions, matched, streak } = S.session;
  S.hudStreak = streak;
  const accuracy = decisions >= 3 ? Math.round((matched / decisions) * 100) : null;
  return `${rankedPill()}${accuracy == null ? '' : `<span class="hud-ring" style="--p:${accuracy}" title="${matched} of ${decisions} decisions in strategy this session">${accuracy}%</span>`}`;
}

function playVerdictSound(feedback) {
  if (!feedback || feedback.tone === 'ungraded') return;
  if (feedback.tone === 'miss') sfx(feedback.lostStreak > 1 ? 'broken' : 'miss');
  else if (feedback.newBest && feedback.streak >= 3) sfx('best');
  else sfx(feedback.tone === 'good' ? 'good' : 'mixed', feedback.streak);
}

function showWinSparks() {
  if (document.querySelector('.analysis-overlay, .preact-modal-backdrop') || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const plate = document.querySelector('.poker-table .seat.is-hero .seat-plate');
  if (!plate) return;
  const table = plate.closest('.poker-table');
  const tableRect = table.getBoundingClientRect();
  const rect = plate.getBoundingClientRect();
  const wrap = document.createElement('div');
  wrap.className = 'table-win-sparks';
  wrap.setAttribute('aria-hidden', 'true');
  wrap.style.left = `${rect.left - tableRect.left + rect.width / 2}px`;
  wrap.style.top = `${rect.top - tableRect.top}px`;
  wrap.innerHTML = winSparks();
  table.append(wrap);
  setTimeout(() => wrap.remove(), 2200);
}

// Players at the table, 2 (heads-up) to 9 (full ring), right on the table header. Uses the same
// [data-setting="players"] change handler as the Settings dialog (saves and deals a new hand).
const SEAT_CHOICES = [2, 3, 4, 5, 6, 7, 8, 9];
const seatLabel = (n) => (n === 2 ? 'Heads-up' : n === 6 ? '6-max' : n === 9 ? '9-handed' : `${n}-handed`);
function seatPicker() {
  return `<label class="seat-picker" title="Players at the table (2 to 9). Changing it deals a new hand.">${icon('user', 15)}<span class="sr-only">Players</span><select data-setting="players" aria-label="Players at the table">${SEAT_CHOICES.map((n) => `<option value="${n}" ${n === S.players ? 'selected' : ''}>${seatLabel(n)}</option>`).join('')}</select></label>`;
}

// Full Hand: which deals you get, Playable (hands you play at your first decision) or Random.
function dealToggle() {
  if (S.mode !== 'hand') return '';
  const opt = (value, label, title) => `<button type="button" class="deal-toggle-opt" data-command="deal-mode" data-deal-mode="${value}" aria-pressed="${S.dealMode === value}" title="${title}">${label}</button>`;
  return `<div class="deal-toggle" role="group" aria-label="Deals">${opt('playable', 'Playable', 'Deal only hands worth playing from your seat')}${opt('random', 'Random', 'Deal any hand, folds included')}</div>`;
}

function soundToggle() {
  return `<button type="button" class="button button-muted icon-only sound-toggle" data-command="toggle-sound" aria-pressed="${soundOn()}" title="${soundOn() ? 'Table sounds on (click to mute)' : 'Table sounds off (click to unmute)'}" aria-label="Table sounds"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4Z"/>${soundOn() ? '<path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>' : '<path d="m17 9 5 6m0-6-5 6"/>'}</svg></button>`;
}

function popupRestoreFloatingPill() {
  if (S.playing) return '';
  const revealed = revealedStrategy();
  if (revealed && S.analysisDismissed) {
    const tone = revealed.tone ? ` tone-${safe(revealed.tone)}` : '';
    const verdict = revealed.verdict ? `<span class="restore-verdict${tone}">${safe(revealed.verdict)}</span>` : '';
    return `<div class="popup-restore-float">
      <button type="button" class="popup-restore-pill is-analysis" data-command="open-analysis">
        ${verdict}
        <strong>Show hand analysis</strong>
      </button>
    </div>`;
  }
  return '';
}

// With the hand's actions behind the History handle, the ticker keeps only the price or situation
// (the part after the dash: 'Checked to you', '3 BB to call').
const tickerText = (text) => (S.hand && !S.whatIf && text.includes(' — ') ? text.split(' — ').at(-1) : text);

// The hand so far as tiles (pre-act-questions.js renderActionTrail), up to the frame on screen. It sits
// behind the History handle (historyPeek); the price or situation stays in the ticker.
function actionTrailHtml() {
  if (!S.hand) return '';
  const log = S.hand.log;
  const shown = S.playing ? log.length - S.frames.reduce((n, f) => n + f.entries.length, 0) : (S.reviewReplay?.logLength ?? log.length);
  // The price or situation shows in the ticker; the trail itself sits behind the History handle.
  return renderActionTrail(log.slice(0, Math.max(0, shown)), '');
}

function tablePanelHtml() {
  if (!S.view) return '<section class="panel table-shell"><p class="log-empty">Dealing…</p></section>';
  const spot = S.whatIf ? S.spot : S.realSpot;
  const live = spot && (!S.hand?.complete || S.whatIf) && !S.playing;
  const hints = { SPR: 'Stack-to-pot ratio: effective stack divided by the pot', 'Pot odds': 'Equity needed to break even on a call' };
  const stat = (label, value) => `<span title="${hints[label] ?? ''}"><small>${label}</small> ${value}</span>`;
  const postflop = (spot?.board?.length ?? 0) > 0;
  const startPot = Math.max(0.5, (spot?.pot ?? 1) - (spot?.toCall ?? 0));
  const displaySpr = spot ? round2((spot.effectiveStack ?? 0) / startPot) : 0;
  const metrics = live && postflop
    ? `<div class="metrics">${stat('SPR', displaySpr)}${spot.toCall > 0 && S.result?.potOdds != null ? stat('Pot odds', `${round2(S.result.potOdds)}%`) : ''}</div>` : '';
  const players = spot?.players ?? S.view.players;
  const questions = preActPanel();
  const status = S.practice?.mode === 'mistakes'
    ? 'Leak practice — your turn'
    : S.practice?.mode === 'mix'
      ? 'Your turn'
      : S.whatIf ? S.deltaReason || S.spot.title || S.ticker : tickerText(S.ticker);
  const dailyPuzzle = S.mode === 'daily' && S.daily.set ? S.daily.set.puzzles[S.daily.index] : null;
  const trail = dailyPuzzle ? `${renderActionTrail(dailyActionLog(dailyPuzzle.spot), '')}<p class="daily-brief">${safe(dailyPuzzle.brief)}</p>` : S.whatIf || S.practice ? '' : actionTrailHtml();
  return `<section class="panel table-shell ${questions ? 'has-preact-modal' : ''}" aria-label="${players}-handed table">
    <div id="table-host">${tableMarkup()}${questions ? `<div class="preact-modal-backdrop">${questions}</div>` : ''}${raisePopup()}</div>
    <div class="table-status">${historyPeek(trail, dailyPuzzle ? { title: `Puzzle ${S.daily.index + 1} of ${DAILY_COUNT}` } : undefined)}<div class="ticker" role="status" aria-live="polite">${safe(status)}</div>${metrics}</div>
    ${decisionBar()}
    ${S.mode === 'daily' ? '' : sessionStats()}
  </section>`;
}

function logPanel() {
  const log = S.hand?.log ?? [];
  const logLength = S.playing ? log.length - S.frames.reduce((n, frame) => n + frame.entries.length, 0) : log.length;
  return `<details class="panel log-panel" ${S.logOpen ? 'open' : ''}><summary>Hand log</summary>
    <div class="log-body">${S.hand ? renderHandLog(log.slice(0, Math.max(0, logLength))) : ''}</div></details>`;
}

// The existing decision explanation is the takeaway. Show supporting detail up front in harder spots.
function explanationHtml(result) {
  const f = S.whatIf && !S.practice ? null : visibleReview();
  const spot = f?.spot ?? S.spot;
  const need = explanationNeed({ actions: result?.actions, factors: result?.factors, heroCards: spot?.heroCards, board: spot?.board ?? [], read: f?.read ?? null });
  const tagged = need.show || result?.exploit?.flipped;
  const showSupport = tagged || f?.tone === 'miss';
  const reasoning = showSupport && result.solverOrigin === 'verified' && result.solverMeta?.algorithm === 'postflop-solver DCFR'
    && !result.solverMeta.precomputed && !result.exploitActive ? REASON?.get(spot, result) ?? null : null;
  const takeaway = decisionInsight({ spot, result, read: f?.read ?? null, chosen: f?.tone === 'ungraded' ? null : f?.action ?? null, questions: f?.questions ?? null, tone: f?.tone ?? null, reasoning });
  const backup = f?.tone !== 'ungraded' && f?.best?.pro;
  const insight = takeaway ? { heading: takeaway.heading, html: insightHtml(takeaway, { showSupport }) }
    : backup ? { heading: 'Why this strategy', html: insightHtml({ key: safe(backup), paragraphs: [] }) } : null;
  if (!insight && f?.tone && f.tone !== 'miss' && !need.show) return '';
  return coachingPanel(result, S.coachStatus, { read: f?.read ?? null, reason: tagged ? need.reason : '', reasonFactor: tagged ? need.factor : '', insight, compact: !insight && !tagged });
}

function analysisModal(revealed) {
  if (!revealed || S.playing) return '';
  if (S.analysisDismissed) return '';
  const { result, previous, deltaReason, spot } = revealed;
  const isDaily = S.mode === 'daily';
  const dailyBanner = isDaily && S.daily.liveFeedback && S.daily.set
    ? renderDailyReviewBanner({
      puzzle: S.daily.set.puzzles[S.daily.liveFeedback.index],
      index: S.daily.liveFeedback.index,
      entry: S.daily.liveFeedback.entry,
    })
    : '';
  const isComplete = S.hand?.complete && !S.practice && !S.whatIf;
  const canContinue = S.reviewReplay && !S.practice && !S.whatIf;
  const canResume = S.whatIf && S.hand;
  const includeSizing = (!S.whatIf || S.practice || isDaily) && visibleReview()?.sizeGraded === true;
  let primaryAction;
  if (isDaily) {
    const run = S.daily.set ? dailyRunFor(S.daily.date) : null;
    const nextIdx = run ? run.entries.findIndex((e, i) => !e && i > S.daily.index) : -1;
    const anyUnanswered = nextIdx !== -1 ? nextIdx : (run ? run.entries.findIndex((e) => !e) : -1);
    const label = anyUnanswered !== -1 ? 'Next puzzle →' : 'See results →';
    primaryAction = `<button type="button" class="btn btn-primary" data-command="daily-next-puzzle">${label}</button>`;
  } else {
    primaryAction = canContinue
      ? continuationButtons()
      : isComplete
        ? `<button type="button" class="btn btn-primary" data-command="next-spot">${icon('shuffle', 15)} Next hand</button>`
        : canResume
          ? `<button type="button" class="btn btn-primary" data-command="back-to-hand">${S.hand.complete ? 'Back to hand' : 'Resume hand'}</button>`
          : '<button type="button" class="btn btn-primary" data-command="dismiss-analysis">Back to table</button>';
  }
  return `<div class="analysis-overlay" role="dialog" aria-modal="true" aria-label="Decision analysis">
    <div class="analysis-modal">
      <header class="analysis-modal-head">
        <div class="analysis-modal-title">
          <strong>${isDaily ? `Puzzle ${(S.daily.liveFeedback?.index ?? S.daily.index) + 1} of ${DAILY_COUNT}` : 'Hand Analysis'}</strong>
          ${dailyBanner}
          ${solverConfidenceBadge(result, { includeSizing })}
        </div>
        ${isDaily ? '' : scenarioButton({ editorOpen: S.editorOpen })}
        ${solveNotice(spot)}
      </header>
      ${(() => {
        // The verdict carries the frequencies and EV. Preview and unsupported decisions use the standalone chart.
        const explain = explanationHtml(result);
        const feedback = visibleReview();
        const verdictHasMix = feedback && feedback.tone !== 'ungraded' && (!S.whatIf || S.practice || isDaily);
        const answers = `${S.whatIf && !S.practice ? '' : renderPreActReview(feedback?.questions)}${recapSlot()}`;
        const columns = 1 + (explain ? 1 : 0) + (answers.trim() ? 1 : 0);
        return `<div class="analysis-modal-grid layout-${columns}">
        <div class="analysis-stack">
          ${feedbackBox()}
          ${verdictHasMix ? '' : distributionPanel(result, previous, deltaReason, { showEditor: false })}
          ${S.editorOpen && !S.playing && !isDaily ? renderScenarioEditor(spot, { hasLiveHand: Boolean(S.hand && !S.hand.complete) }) : ''}
          <details class="panel ranges-collapsible" ${S.rangesOpen ? 'open' : ''}><summary>Ranges</summary><div class="ranges-collapsible-body">${renderRanges(spot)}</div></details>
        </div>
        ${explain ? `<div class="analysis-explain">${explain}</div>` : ''}
        ${answers.trim() ? `<div class="analysis-modal-mid">${answers}</div>` : ''}
      </div>`;
      })()}
      <footer class="analysis-modal-actions">
        ${isDaily || canContinue || isComplete || canResume ? '<button type="button" class="btn btn-ghost" data-command="dismiss-analysis">View table</button>' : ''}
        ${primaryAction}
      </footer>
    </div>
  </div>`;
}

// ---------- Coach tab (coach-profile.js, coach-lessons.js, coach-ui.js) ----------
// A Socratic conversation built from the player's own records. The lesson engine computes every
// number with the same solver router the trainer grades with.
function coachProfile() {
  return buildCoachProfile({
    imported: S.profileHands, simulated: S.trainingHands, drills: S.drillHistory, mistakes: S.mistakeBank, log: S.tutor.log,
  });
}
// The Coach solves the same hands several times while it picks a hand and its contrasts; a small
// cache keeps a reply quick. Keyed by the whole spot, so any change to it is a new solve.
const coachSolves = new Map();
function coachSolve(spot) {
  const key = `${SOLVERS.provider}|${JSON.stringify(spot)}`;
  if (coachSolves.has(key)) return coachSolves.get(key);
  let result = null;
  try { result = calculateStrategy(spot, SOLVERS.provider); } catch (error) { console.error(error); }
  coachSolves.set(key, result);
  if (coachSolves.size > 400) coachSolves.delete(coachSolves.keys().next().value);
  return result;
}
function coachContext(profile, extra = {}) {
  return {
    profile,
    solve: coachSolve,
    stackDepth: S.stackDepth,
    // The big-picture questions from the last few lessons, so the next one is new.
    recentIdeas: (S.tutor.log ?? []).slice(-6).flatMap((entry) => entry.ideas ?? []),
    ...extra,
  };
}
function openLesson(nodeId = null, { exclude = [], said = '' } = {}) {
  const profile = coachProfile();
  const pick = nodeId ? { nodeId, reason: '' } : pickNextLesson(profile, { exclude });
  const node = profile.nodes.find((n) => n.id === pick.nodeId);
  // "Did it stick?" only means something after a break; straight after the lesson it is just another hand.
  const recent = node?.lastTaught && Date.now() - node.lastTaught < 6 * 60 * 60 * 1000;
  const why = pick.reason || (node?.lastTaught ? (recent ? 'Same topic again, with a new hand' : 'We studied this before; let\'s see if it stuck') : '');
  const lesson = startLesson(pick.nodeId, coachContext(profile, { reason: why }));
  // A typed topic request stays in the conversation above the lesson it opened.
  S.tutor.lesson = said ? { ...lesson, messages: [{ from: 'you', text: said }, ...lesson.messages] } : lesson;
  S.tutor.topicsOpen = false;
  S.tutor.history = [];
}
// A solver pack that arrives while a lesson is still at its opening question (no numbers shown
// yet) reopens it, so the lesson teaches from the solve and not from the chart estimate.
function refreshCoachLesson() {
  const lesson = S.tutor.lesson;
  if (S.mode !== 'coach' || S.tutor.thinking || !lesson || lesson.step !== 'open' || lesson.messages.some((m, i) => i > 0 && m.from === 'you')) return;
  const reason = lesson.messages.find((m) => m.facts && 'reason' in m.facts)?.facts.reason ?? '';
  S.tutor.lesson = startLesson(lesson.nodeId, coachContext(coachProfile(), { reason }));
  render({ animate: false });
}
function coachWorkspace() {
  if (!S.tutor.lesson) openLesson();
  if (!S.tutor.voice) checkCoachVoice();
  const lesson = S.tutor.lesson;
  // While the Coach works, the player's words are already on screen with a typing indicator.
  const shownLesson = S.tutor.thinking && lesson
    ? { ...lesson, messages: [...lesson.messages, { from: 'you', text: S.tutor.thinking }] } : lesson;
  return renderCoach({
    profile: coachProfile(), lesson: shownLesson, topicsOpen: S.tutor.topicsOpen, streak: coachStreak(S.tutor.log),
    gameOpen: S.tutor.gameOpen || S.tutor.topicsOpen, minimized: S.tutor.minimized,
    canUndo: S.tutor.history.length > 0 && lesson?.step !== 'done',
    thinking: Boolean(S.tutor.thinking), mood: S.tutor.mood ?? '', voice: S.tutor.voice,
    page: coachPage(), transcript: Boolean(S.tutor.transcript),
  });
}
// Which page of the Coach's latest reply is on screen. A new reply (more messages) starts at its first page.
function coachPage() {
  const n = S.tutor.lesson?.messages.length ?? 0;
  return S.tutor.page?.at === n ? S.tutor.page.i : 0;
}
function turnCoachPage(step) {
  const n = S.tutor.lesson?.messages.length ?? 0;
  const pages = coachPages(S.tutor.lesson?.messages ?? []).pages.length;
  S.tutor.page = { at: n, i: Math.max(0, Math.min(pages - 1, coachPage() + step)) };
  render({ animate: false });
  // Keep keyboard focus on the pager, or on the replies once the last page is up.
  (document.querySelector('.coach-next') ?? document.querySelector('.coach-reply'))?.focus({ preventScroll: true });
}

// ---------- the Coach's voice (coach-voice.js) ----------
const coachVoiceModel = chromeVoice();
// Whether Chrome's on-device model is here, and which voice the player wants. The AI voice is on
// by default when the model is already on the device; a download waits for the player to pick it.
async function checkCoachVoice() {
  S.tutor.voice = { id: 'scripted', status: 'checking' };
  const status = await coachVoiceModel.availability();
  const wanted = readStoredJson(STORAGE_COACH_VOICE, null);
  const id = status === 'available' && wanted !== 'scripted' ? 'chrome' : 'scripted';
  S.tutor.voice = { id, status, progress: null };
  if (S.mode === 'coach' && status !== 'unavailable') render({ animate: false });
}
async function setCoachVoice(id) {
  writeStoredJson(STORAGE_COACH_VOICE, id);
  const voice = S.tutor.voice ?? { status: 'unavailable' };
  if (id === 'scripted' || voice.status === 'unavailable') { S.tutor.voice = { ...voice, id: 'scripted' }; return render({ animate: false }); }
  if (voice.status === 'available') { S.tutor.voice = { ...voice, id: 'chrome' }; return render({ animate: false }); }
  // Downloadable: the player asked for it, so the download starts now, with progress in the drawer.
  S.tutor.voice = { ...voice, id: 'scripted', status: 'downloading', progress: 0 };
  render({ animate: false });
  try {
    await coachVoiceModel.prepare({
      onDownload(loaded) {
        const progress = Math.round(loaded * 100);
        if (S.tutor.voice?.progress === progress) return;
        S.tutor.voice = { ...S.tutor.voice, progress };
        if (S.mode === 'coach') render({ animate: false });
      },
    });
    S.tutor.voice = { id: 'chrome', status: 'available', progress: null };
  } catch (error) {
    console.error(error);
    S.tutor.voice = { id: 'scripted', status: await coachVoiceModel.availability(), progress: null };
  }
  if (S.mode === 'coach') render({ animate: false });
}
async function askCoachVoice(text, lesson) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try { return await coachVoiceModel.reply(text, { lesson, signal: controller.signal }); } catch (error) { if (error?.name !== 'AbortError') console.error(error); return null; } finally { clearTimeout(timer); }
}

/**
 * The player's reply. The words and a typing indicator are painted first, then the lesson engine
 * runs (a solve can take a moment), and typed text it cannot read goes to the AI voice when on.
 */
function coachReply(input) {
  const lesson = S.tutor.lesson;
  // One reply at a time, but a reply that never came back (over 15 seconds) doesn't lock the Coach.
  if (!lesson || (S.tutor.thinking && performance.now() - (S.tutor.thinkingSince ?? 0) < 15000)) return;
  if (input.choice && !lesson.choices.some((c) => c.id === input.choice)) return;
  S.tutor.thinkingSince = performance.now();
  S.tutor.thinking = typeof input.text === 'string' ? input.text.trim() : (lesson.choices.find((c) => c.id === input.choice)?.text ?? ' ');
  S.tutor.mood = '';
  renderCoach_(lesson.messages.length);
  // A plain timeout (not an animation frame, which a hidden or throttled frame may never run) lets
  // the indicator paint first. Whatever happens, the Coach never stays stuck "thinking".
  setTimeout(async () => {
    let next = null;
    try {
      next = advanceLesson(lesson, input, coachContext(coachProfile()));
      if (next.unmatched && S.tutor.voice?.id === 'chrome') {
        const heard = await askCoachVoice(input.text, lesson);
        if (S.tutor.lesson !== lesson) { S.tutor.thinking = false; return; }
        if (heard?.choice) next = advanceLesson(lesson, { text: input.text, choice: heard.choice }, coachContext(coachProfile()));
        else if (heard?.text) next = { ...lesson, messages: [...lesson.messages, { from: 'you', text: input.text.trim() }, { from: 'coach', text: heard.text, ai: true }] };
      }
    } catch (error) {
      console.error(error);
      next = { ...lesson, messages: [...lesson.messages, { from: 'coach', text: 'Something went wrong on my side. Try that again, or pick a different lesson.' }] };
    }
    S.tutor.thinking = false;
    finishCoachReply(lesson, next);
  }, 30);
}
function finishCoachReply(lesson, nextLesson) {
  let next = nextLesson;
  const shown = lesson.messages.length;
  if (next.request?.undo) {
    if (S.tutor.history.length) return undoCoach();
    next = { ...lesson, request: null, messages: [...lesson.messages, { from: 'coach', text: 'There is nothing to take back yet.' }] };
  }
  const before = lesson.reads ?? { right: 0, total: 0 };
  const after = next.reads ?? before;
  S.tutor.mood = after.total > before.total ? (after.right > before.right ? 'happy' : 'hmm') : '';
  if (next.step === 'done' && lesson.step !== 'done') {
    S.tutor.log = [...S.tutor.log.slice(-199), lessonLogEntry(next)];
    writeStoredJson(localProfileKey(STORAGE_COACH_KEY), S.tutor.log);
  } else if (next.step === 'done' && lesson.step === 'idea' && S.tutor.log.at(-1)?.nodeId === next.nodeId) {
    // An extra big-picture question after the lesson joins that lesson's log entry.
    S.tutor.log = [...S.tutor.log.slice(0, -1), { ...S.tutor.log.at(-1), ideas: next.ideasAsked }];
    writeStoredJson(localProfileKey(STORAGE_COACH_KEY), S.tutor.log);
  }
  const request = next.request;
  S.tutor.history = [...S.tutor.history.slice(-19), lesson];
  S.tutor.lesson = { ...next, request: null };
  if (request?.next) openLesson(null, { exclude: [lesson.nodeId] });
  else if (request?.topic) openLesson(request.topic, { said: request.said });
  else if (request?.topics) S.tutor.topicsOpen = true;
  else if (request?.practice) {
    return launchGraphPractice(lesson.spot ?? buildSpotFromGraphNode(request.practice, S.stackDepth), request.practice);
  }
  renderCoach_(request ? 0 : shown);
}
// Brings the newest part of the conversation into view inside the Coach's window: from the
// player's own reply when the rest fits, so the question and the replies under it stay in view.
function renderCoach_(from = 0) {
  render({ animate: false });
  scrollCoach(from);
}
function scrollCoach(from = 0, smooth = true) {
  if (S.tutor.topicsOpen) return document.querySelector('.coach-topics')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  const thread = document.querySelector('.coach-thread');
  if (!thread) return;
  // A new lesson starts at the top unless its first question would be off screen.
  const first = thread.querySelector(`[data-msg="${from}"]`) ?? thread.lastElementChild;
  const last = thread.lastElementChild;
  if (!first || !last) return;
  const top = first.offsetTop - thread.offsetTop - 8;
  const end = thread.scrollHeight - thread.clientHeight;
  // When everything new fits, start at the player's reply. When it doesn't, the newest message
  // (usually the next question) wins: its top, or the very end when it is short enough to fit.
  const lastTop = last.offsetTop - thread.offsetTop - 8;
  const fits = top >= end;
  const target = fits ? end : last.offsetHeight + 16 <= thread.clientHeight ? end : lastTop;
  thread.scrollTo({ top: Math.max(0, target), behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
}
function undoCoach() {
  const previous = S.tutor.history.at(-1);
  if (!previous) return;
  S.tutor.history = S.tutor.history.slice(0, -1);
  S.tutor.lesson = previous;
  renderCoach_(Math.max(0, previous.messages.length - 1));
}

// ---------- 50/50 tab (fifty-fifty.js, fifty-ui.js) ----------
// Two spots one detail apart; half the time their solved plays differ, half the time they match. Pairs are dealt from the GTOpen preflop
// packs (40, 100 and 200 BB), so the tab plays at the nearest of those to the chosen stack depth.
const fiftyDepth = () => [40, 100, 200].reduce((a, b) => (Math.abs(b - S.stackDepth) < Math.abs(a - S.stackDepth) ? b : a));
function dealFifty() {
  const F = S.fifty;
  if (F.loading) return;
  F.loading = true;
  F.deal = null;
  F.picks = null;
  if (S.mode === 'fifty') render({ animate: false });
  const depth = fiftyDepth();
  loadGtopenPreflop(depth).catch(() => {}).then(() => new Promise((done) => setTimeout(done, 0))).then(() => {
    let deal = null;
    try { deal = dealFiftyFifty({ solve: coachSolve, stackDepth: depth, avoid: F.seen }); } catch (error) { console.error(error); }
    F.loading = false;
    F.deal = deal;
    if (deal) F.seen = [...F.seen.slice(-60), deal.key];
    if (S.mode === 'fifty') render({ animate: false });
  });
}
// Each table is answered on its own (half the time both have the same right play). A table's pick
// can change until the other table has one; then both reveal.
function pickFifty(table, play) {
  const F = S.fifty;
  if (!F.deal || F.picks?.every(Boolean)) return;
  F.picks = [...(F.picks ?? [null, null])];
  F.picks[table] = play;
  if (!F.picks.every(Boolean)) return render({ animate: false });
  const { correct } = gradeFiftyFifty(F.deal, F.picks);
  const streak = correct ? F.score.streak + 1 : 0;
  F.score = { right: F.score.right + (correct ? 1 : 0), played: F.score.played + 1, streak, best: Math.max(F.score.best, streak) };
  writeStoredJson(STORAGE_FIFTY_KEY, F.score);
  render({ animate: false });
  document.querySelector('.ff-next')?.focus({ preventScroll: true });
}
function fiftyWorkspace() {
  const F = S.fifty;
  if (!F.deal && !F.loading) setTimeout(dealFifty, 0);
  return renderFifty({ deal: F.deal, picks: F.picks, score: F.score, stackDepth: fiftyDepth(), loading: F.loading || !F.deal });
}

function workspace() {
  if (S.mode === 'daily') {
    const today = utcDateString();
    const set = S.daily.set ?? dailySetForDate(S.daily.date);
    S.daily.set = set;
    const run = dailyRunFor(set.date);
    const header = renderDailyHeader({
      dailySet: set,
      today,
      run,
      activeIndex: S.daily.index,
      view: S.daily.view,
      soundToggleHtml: soundToggle(),
    });
    if (S.daily.view === 'summary') {
      const summary = summarizeDailyRun(run.entries);
      return `${header}${renderDailyScorecard({
        dailySet: set,
        today,
        run,
        summary,
        shareCopied: S.daily.shareCopied,
        leaderboard: S.daily.leaderboard?.date === set.date ? S.daily.leaderboard : null,
        account: S.account,
        handleDraft: S.daily.handleDraft,
        handleSaving: S.daily.handleSaving,
        handleNotice: S.daily.handleNotice,
      })}`;
    }
    const revealed = revealedStrategy();
    return `${header}
      <div class="training-grid is-solo">
        <div class="training-primary">${tablePanelHtml()}</div>
      </div>
      ${analysisModal(revealed)}`;
  }
  if (S.mode === 'coach') return coachWorkspace();
  if (S.mode === 'fifty') return fiftyWorkspace();
  if (S.mode === 'graph') {
    const personal = buildPersonalGraph(S.drillHistory, [...S.profileHands, ...S.trainingHands]);
    // The map now opens from the Coach, which replaced the Graph tab; this leads back to it.
    const back = `<button type="button" class="coach-link coach-back" data-mode="coach">← Back to Coach</button>`;
    const tabs = `${back}<div class="kg-view-switch" role="tablist" aria-label="Decision graph views">
      <button type="button" role="tab" class="kg-view-tab${S.graphView === 'learn' ? ' is-active' : ''}" data-graph-view="learn" aria-selected="${S.graphView === 'learn'}">Study</button>
      <button type="button" role="tab" class="kg-view-tab${S.graphView === 'my' ? ' is-active' : ''}" data-graph-view="my" aria-selected="${S.graphView === 'my'}">My play</button>
      <button type="button" role="tab" class="kg-view-tab${S.graphView === 'map' ? ' is-active' : ''}" data-graph-view="map" aria-selected="${S.graphView === 'map'}">Map</button>
    </div>`;
    let body = '';
    if (S.graphView === 'learn') {
      body = renderPatternLesson({ personal, nodeId: S.learnNodeId, stackDepth: S.stackDepth, solver: SOLVERS.provider });
    } else if (S.graphView === 'my') {
      body = renderKnowledgeGraph(S.spot ?? createSpot(getSpots()[0].id), getSpots(), {
        filters: S.graphFilters,
        selectedId: S.graphSelected,
        personal,
        showAll: S.graphShowAll,
        stackDepth: S.stackDepth,
        solver: SOLVERS.provider,
      });
    } else {
      body = renderGraph(null, null, { players: S.players, solver: SOLVERS.provider });
    }
    return `${tabs}${body}`;
  }
  if (S.mode === 'profile') {
    if (S.account.status === 'loading') return '<div class="profile-page"><div class="room-header"><h1>Player Profile</h1></div><p class="account-note" role="status">Loading your profile…</p></div>';
    if (S.basicsCourse) return renderBasicsCourse(S.basicsCourse);
    if (S.onboardingStage) return renderOnboarding({
      ...setupView(),
      stage: S.onboardingStage,
      hands: S.profileHands,
      activeGuide: S.activeSiteGuide,
      heroName: S.heroFilter,
      importing: S.importing,
      notice: S.uploadNotice,
      pasteText: S.pasteText,
    });
    const sampleLoaded = !S.profileHands.length && S.sampleHands.length > 0;
    const completedHands = S.trainingHands.filter((hand) => hand.fullHand);
    const reviewHands = sampleLoaded ? S.sampleHands : S.profileHands.length ? S.profileHands : S.trainingHands;
    const statsHands = S.profileHands.length || sampleLoaded ? reviewHands : completedHands;
    const summary = profileSummaryEvidence();
    const summaryKey = JSON.stringify(summary);
    return renderProfile(analyzeProfile(statsHands, S.drillHistory), {
      ...setupView(),
      activeSiteGuide: S.activeSiteGuide,
      uploadedFiles: S.profileFiles,
      uploadedCount: S.profileHands.length,
      completedHands: completedHands.length,
      reviewHands,
      profileReviewPage: S.profileReviewPage,
      pasteText: S.pasteText,
      savedLeakCount: leakGroups().length,
      olderImports: S.profileHands.some(hand =>
        (hand.importVersion ?? 0) < HAND_HISTORY_IMPORT_VERSION
        && ['ACR / WPN', 'Ignition / Bovada', '888poker', 'PartyPoker', 'PokerNow'].includes(hand.site)),
      heroFilter: S.heroFilter,
      uploadNotice: S.uploadNotice,
      importing: S.importing,
      sampleLoaded,
      recommendation: nextProfileDrill(S.profileHands, S.drillHistory),
      practiceLoading: S.profilePracticeLoading,
      practiceNotice: S.profilePracticeNotice,
      siteGuideOpen: S.siteGuideOpen,
      profileTab: S.profileTab,
      showAllLeaks: S.showAllLeaks,
      importOpen: S.importOpen,
      summary,
      summaryAi: {
        provider: profileAiSource(),
        saved: S.profileAiSaved?.key === summaryKey ? S.profileAiSaved : null,
        task: S.profileAiTask?.key === summaryKey ? S.profileAiTask : null,
        notice: S.profileAiNotice?.key === summaryKey ? S.profileAiNotice.text : '',
        confirmDownload: S.profileAiConfirm === summaryKey,
      },
    });
  }
  const revealed = revealedStrategy();
  const mistakesBtn = S.mistakeBank.length
    ? `<button type="button" class="button button-muted mistake-bank-btn" data-command="drill-mistakes">Leaks (${leakGroups().length})</button>`
    : '';
  return `${roomHeader(S.mode, `${dealToggle()}${seatPicker()}${mistakesBtn}${soundToggle()}`)}
    <div class="training-grid is-solo">
      <div class="training-primary">${tablePanelHtml()}</div>
    </div>
    ${analysisModal(revealed)}`;
}

function accountDialog() {
  const signedIn = Boolean(S.account.user);
  return `<dialog class="explorer-dialog account-dialog" id="account-dialog" aria-labelledby="account-dialog-title">
    <header class="explorer-dialog-header">
      <h2 id="account-dialog-title">${signedIn ? 'Your account' : 'RangeLab account'}</h2>
      <button class="explorer-close" type="button" data-command="close-account" aria-label="Close account">×</button>
    </header>
    <div class="explorer-dialog-content account-dialog-content">
      ${renderAccountPanel({ account: S.account, idPrefix: 'dialog-' })}
    </div>
  </dialog>`;
}

function settingsDialog() {
  const build = document.querySelector('meta[name="rangelab-build"]')?.content;
  const seatPositions = positionsFor(S.players);
  const allSame = new Set(seatPositions.map(profileFor)).size === 1 ? profileFor(seatPositions[0]) : 'mixed';
  const depths = [...new Set([40, 100, 200, S.stackDepth])].sort((x, y) => x - y);
  return `<dialog class="explorer-dialog" id="settings-dialog" aria-labelledby="settings-title">
    <header class="explorer-dialog-header">
      <h2 id="settings-title">Settings</h2>
      <button class="explorer-close" type="button" data-command="close-settings" aria-label="Close settings">×</button>
    </header>
    <div class="explorer-dialog-content">
      <fieldset class="explorer-fields"><legend>Table</legend>
        <div class="explorer-field-grid settings-table-grid">
          <label class="explorer-field"><span>Seats</span><select data-setting="players">${SEAT_CHOICES.map((n) => `<option value="${n}" ${n === S.players ? 'selected' : ''}>${seatLabel(n)}</option>`).join('')}</select></label>
          <label class="explorer-field"><span>Stack</span><select data-setting="stackDepth">${depths.map((v) => `<option value="${v}" ${v === S.stackDepth ? 'selected' : ''}>${v} BB</option>`).join('')}</select></label>
          <label class="explorer-field"><span>Opponents</span><select data-setting="profiles">
            ${PROFILE_IDS.map((id) => `<option value="${id}" ${allSame === id ? 'selected' : ''}>${id === 'gto' ? 'Balanced (GTO)' : `All ${safe(PROFILES[id].label)}`}</option>`).join('')}
            <option value="random" ${allSame === 'mixed' ? 'selected' : ''}>${allSame === 'mixed' ? 'Mixed table' : 'Random mix'}</option>
          </select></label>
          <label class="explorer-field"><span>Speed</span><select data-setting="speed">
            ${[[800, 'Slow'], [480, 'Normal'], [240, 'Fast'], [0, 'Instant']].map(([v, l]) => `<option value="${v}" ${replaySpeed() === v ? 'selected' : ''}>${l}</option>`).join('')}
          </select></label>
          <label class="explorer-field settings-deal-mode"><span>Full-hand deals</span><select data-setting="dealMode">
            <option value="playable" ${S.dealMode !== 'random' ? 'selected' : ''}>Playable hands only</option>
            <option value="random" ${S.dealMode === 'random' ? 'selected' : ''}>Fully random (folds included)</option>
          </select></label>
        </div>
        <label class="settings-checkbox"><input type="checkbox" data-setting="fourColorDeck" ${S.fourColorDeck ? 'checked' : ''}><span>4-color deck (blue ♦, green ♣)</span></label>
        <label class="settings-checkbox"><input type="checkbox" data-setting="exploitMode" ${S.exploitMode ? 'checked' : ''}><span>Grade against opponent’s style (Exploitative mode)</span></label>
      </fieldset>
      <fieldset class="explorer-fields"><legend>Mid-hand prompts</legend>
        <p class="settings-copy">At most one prompt per decision, only in heads-up pots, and only when the spot fits it. In a typical session expect one every few decisions, mostly on the flop and later.</p>
        ${QUESTION_TYPES.map((t) => `<label class="settings-checkbox"><input type="checkbox" data-question-setting="${safe(t.id)}" ${S.questions[t.id] ? 'checked' : ''}><span>${safe(t.label)}${t.when ? `<small class="settings-hint">${safe(t.when)}</small>` : ''}</span></label>`).join('')}
      </fieldset>
      <details class="settings-advanced">
        <summary>Advanced &amp; solver</summary>
        <div class="settings-advanced-body">
          <fieldset class="explorer-fields"><legend>Solver dataset</legend>
            <p class="settings-copy">${S.solver ? `${safe(S.solverName)} loaded` : buildFeatures.liveSolver ? 'Live heads-up solves, saved references, and training estimates' : 'Saved solver references and training estimates'}</p>
            <div class="settings-row">
              <label class="btn btn-ghost">${icon('plus', 14)} Import JSON<input type="file" accept=".json,application/json" data-solver-file hidden></label>
              <button type="button" class="btn btn-ghost" data-command="load-example">Load example</button>
              ${S.solver ? '<button type="button" class="btn btn-ghost" data-command="clear-solver">Reset</button>' : ''}
            </div>
          </fieldset>
          <p class="settings-copy">GNU AGPL v3${buildFeatures.liveSolver ? ' · Built on <a href="https://github.com/b-inary/postflop-solver" target="_blank" rel="noopener">postflop-solver</a>' : ''} · <a href="${SOURCE_CODE_URL}" download>Source</a></p>
        </div>
      </details>
      ${S.settingsNote ? `<p class="explorer-editor-message" role="status">${safe(S.settingsNote)}</p>` : ''}
    </div>
    <footer class="explorer-dialog-footer">${build ? `<small class="settings-build" title="${safe(build)}">Build ${safe(build === 'development' ? build : build.slice(0, 7))}</small>` : ''}<button class="explorer-done" type="button" data-command="close-settings">Done</button></footer>
  </dialog>`;
}

let lastRenderedHtml = '';
/**
 * Sizes the Coach's scene to the space between its top and the bottom of the screen, or the top of
 * the phone tab bar, measured rather than assumed, so the replies never sit under the tab bar.
 */
function fitCoachScene() {
  const scene = document.querySelector('.coach-scene');
  if (!scene) return;
  const nav = document.querySelector('.sidebar nav')?.getBoundingClientRect();
  const navTop = nav && nav.height && nav.top > innerHeight / 2 && nav.height < innerHeight / 3 ? nav.top : innerHeight;
  const top = scene.getBoundingClientRect().top + window.scrollY;
  const gap = matchMedia('(max-width: 760px)').matches ? 0 : 20;
  scene.style.height = `${Math.max(400, Math.floor(navTop - top - gap))}px`;
}

function render({ animate = true } = {}) {
  const el = root();
  if (!el) return;
  const y = window.scrollY;
  const active = document.activeElement;
  const field = active?.closest('#scenario-editor') ? active.dataset.field : null;
  const rangeHand = active?.dataset.rangeHand;
  const rangeSide = active?.dataset.rangeSide;
  const closedGroups = [...el.querySelectorAll('#scenario-editor details:not([open])')].map((group) => group.dataset.editorGroup);
  const openGroups = [...el.querySelectorAll('#scenario-editor details[open]')].map((group) => group.dataset.editorGroup);
  const editorScroll = el.querySelector('#scenario-editor .explorer-dialog-content')?.scrollTop;
  const analysisScroll = el.querySelector('.analysis-modal-grid')?.scrollTop;
  const coachScroll = el.querySelector('.coach-thread')?.scrollTop;
  const html = `<div class="app-shell${S.fourColorDeck ? ' four-color-deck' : ''}">
    ${sidebar(S.mode, S.players, S.account)}
    <div class="app-main">
      <main id="workspace" class="workspace" tabindex="-1">${workspace()}</main>
    </div>
  </div>
  ${settingsDialog()}${S.leaksOpen ? leaksDialog() : ''}${S.account.dialogOpen ? accountDialog() : ''}${S.daily.promptOpen ? dailyPromptDialog() : ''}${S.boards.open ? boardsDialog() : ''}`;
  // The Coach re-renders when solver packs or the AI check arrive. When nothing on screen changed,
  // leave the page alone, so a reply being tapped or typed at that moment is not swapped out.
  const quiet = !S.settingsOpen && !S.account.dialogOpen && !S.leaksOpen && !S.daily.promptOpen && !S.boards.open;
  if (S.mode === 'coach' && quiet && html === lastRenderedHtml && el.firstElementChild) return;
  lastRenderedHtml = html;
  const coachField = el.querySelector('[data-coach-form] input');
  const coachDraft = coachField ? { value: coachField.value, focused: coachField === active, start: coachField.selectionStart, end: coachField.selectionEnd } : null;
  el.innerHTML = html;
  window.scrollTo(0, y);
  if (S.mode === 'coach') {
    fitCoachScene();
    // A re-render never loses what the player was typing.
    const field = el.querySelector('[data-coach-form] input');
    if (field && coachDraft?.value) field.value = coachDraft.value;
    if (field && coachDraft?.focused) { field.focus({ preventScroll: true }); try { field.setSelectionRange(coachDraft.start, coachDraft.end); } catch { /* ignore */ } }
  }
  if (S.settingsOpen) el.querySelector('#settings-dialog')?.showModal();
  if (S.account.dialogOpen) {
    const dialog = el.querySelector('#account-dialog');
    dialog?.showModal();
    dialog?.addEventListener('close', () => { S.account.dialogOpen = false; });
  }
  if (S.leaksOpen) el.querySelector('#leaks-dialog')?.showModal();
  if (S.boards.open) {
    const dialog = el.querySelector('#boards-dialog');
    dialog?.showModal();
    dialog?.addEventListener('close', () => { S.boards.open = false; });
    dialog?.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  }
  if (S.daily.promptOpen && !S.settingsOpen && !S.account.dialogOpen && !S.leaksOpen) {
    const prompt = el.querySelector('#daily-prompt');
    prompt?.showModal();
    prompt?.addEventListener('close', () => { S.daily.promptOpen = false; });
  }
  el.querySelector('#leaks-dialog')?.addEventListener('close', () => { S.leaksOpen = false; });
  for (const group of closedGroups) el.querySelector(`[data-editor-group="${CSS.escape(group)}"]`)?.removeAttribute('open');
  for (const group of openGroups) el.querySelector(`[data-editor-group="${CSS.escape(group)}"]`)?.setAttribute('open', '');
  if (editorScroll) el.querySelector('#scenario-editor .explorer-dialog-content')?.scrollTo(0, editorScroll);
  if (analysisScroll) el.querySelector('.analysis-modal-grid')?.scrollTo(0, analysisScroll);
  if (coachScroll) el.querySelector('.coach-thread')?.scrollTo(0, coachScroll);
  else if (coachScroll === undefined && S.mode === 'coach') scrollCoach(0, false);
  if (field) el.querySelector(`#scenario-editor [data-field="${CSS.escape(field)}"]`)?.focus({ preventScroll: true });
  if (rangeHand && rangeSide) el.querySelector(`[data-range-hand="${CSS.escape(rangeHand)}"][data-range-side="${CSS.escape(rangeSide)}"]`)?.focus({ preventScroll: true });
  el.querySelector('#settings-dialog')?.addEventListener('close', () => { S.settingsOpen = false; });
  el.querySelector('[data-study-spot]')?.addEventListener('toggle', (event) => {
    if (event.currentTarget.open) solveStudy(event.currentTarget);
  }, { once: true });
  animateBars(animate);
  if (S.mode === 'graph' && S.graphView === 'my') requestAnimationFrame(() => drawGraphEdges(el));
}

function renderTableOnly() {
  const host = document.getElementById('table-host');
  if (!host) return render({ animate: false });
  host.innerHTML = tableMarkup();
  const ticker = document.querySelector('.ticker');
  if (ticker) ticker.textContent = tickerText(S.ticker);
  const trail = document.querySelector('.table-status .action-trail');
  if (trail) trail.outerHTML = actionTrailHtml() || '<div class="action-trail"></div>';
  const log = document.querySelector('.log-body');
  if (log && S.hand) {
    const length = S.hand.log.length - S.frames.reduce((n, f) => n + f.entries.length, 0);
    log.innerHTML = renderHandLog(S.hand.log.slice(0, Math.max(0, length)));
  }
}

function animateBars(animate) {
  const segments = document.querySelectorAll('#app-root .meter-segment[data-width]');
  const settle = () => segments.forEach((s) => { s.style.width = `${s.dataset.width}%`; });
  if (animate) requestAnimationFrame(() => requestAnimationFrame(settle)); else settle();
  document.querySelectorAll('#app-root [data-distribution-action]').forEach((row) => {
    const { frequency: now, priorFrequency: was } = row.dataset;
    row.style.setProperty('--freq', `${animate ? was : now}%`);
    if (animate) requestAnimationFrame(() => requestAnimationFrame(() => row.style.setProperty('--freq', `${now}%`)));
  });
}

// ---------- settings ----------
function useSolver(dataset) {
  try {
    S.solver = createDatasetProvider(dataset);
    S.solverName = dataset.name ?? 'Imported solver';
    S.settingsNote = `Loaded ${S.solverName}. Matched records can fill gaps in the built-in references.`;
    if (S.realSpot) compute(S.realSpot, `Solver dataset loaded: ${S.solverName}`);
  } catch (error) {
    S.settingsNote = error.message;
  }
  render();
}

function setRoom(mode, { initial = false } = {}) {
  S.awaitingSolve = null;
  stopPlayback();
  if (!initial && S.mode !== mode) S.replaySpeedOverride = null;
  S.mode = mode;
  S.reviewReplay = null;
  S.editorOpen = false;
  S.practice = null;
  S.rangesOpen = false;
  if (mode === 'daily') {
    openDaily(S.daily.date);
    return;
  }
  if (ROOMS.includes(mode)) {
    S.room = mode;
    syncUrl();
    startHand();
    return;
  }
  syncUrl();
  render({ animate: false });
}

function syncUrl() {
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('room', S.mode);
    if (S.mode === 'daily' && S.daily.date && S.daily.date !== utcDateString()) {
      url.searchParams.set('date', S.daily.date);
    } else {
      url.searchParams.delete('date');
    }
    if (S.replaySpeedOverride === null) url.searchParams.delete('speed');
    window.history.replaceState(null, '', url);
  } catch { /* ignore */ }
}

function setAllProfiles(value) {
  const seats = positionsFor(MAX_PLAYERS);
  S.profiles = Object.fromEntries(seats.map((p) => [p, value === 'random' ? PROFILE_IDS[Math.floor(Math.random() * PROFILE_IDS.length)] : value]));
  saveSettings();
  if (S.hand) for (const seat of S.hand.seats) if (!seat.isHero) seat.profile = profileFor(seat.position);
  if (S.view) for (const seat of S.view.seats) if (!seat.isHero) seat.profile = profileFor(seat.position);
}

// A table picture for a fixed study spot (from the Decision Graph): active seats live, others folded.
function spotView(spot) {
  const seatsOrder = positionsFor(spot.players);
  const heroIdx = seatsOrder.indexOf(spot.heroPosition);
  const oppIdx = seatsOrder.indexOf(spot.opponentPosition);
  const activeSet = new Set(spot.activePositions?.length ? spot.activePositions : [spot.heroPosition, spot.opponentPosition]);
  const firstIn = spot.street === 'preflop' && spot.spotType === 'rfi';
  const heroCommitted = spot.heroCommitted ?? preflopCommitted(spot);
  const facingWager = !firstIn && spot.toCall > 0;
  const opponentCommitted = facingWager ? heroCommitted + spot.toCall : 0;
  const streetStack = spot.effectiveStack + heroCommitted;
  // Postflop with nothing to call, an opponent who acts first has just checked to the hero.
  const postflopOrder = ['SB', 'BB', ...seatsOrder.filter((p) => p !== 'SB' && p !== 'BB')];
  const checkedToHero = spot.street !== 'preflop' && !facingWager
    && postflopOrder.indexOf(spot.opponentPosition) >= 0 && postflopOrder.indexOf(spot.opponentPosition) < postflopOrder.indexOf(spot.heroPosition);
  return {
    players: spot.players, street: spot.street, board: [...spot.board], pot: spot.pot, potTotal: spot.pot,
    toAct: spot.heroPosition, complete: false, winners: [], showdown: null,
    seats: seatsOrder.map((position, idx) => {
      const isHero = position === spot.heroPosition;
      const yetToActPreflop = spot.street === 'preflop' && idx > heroIdx && (firstIn || (oppIdx >= 0 && oppIdx < heroIdx));
      const live = isHero || activeSet.has(position) || yetToActPreflop;
      const blindAmount = position === 'BB' ? 1 : (position === 'SB' || (spot.players === 2 && position === 'BTN')) ? 0.5 : 0;
      const blindCommitted = spot.street === 'preflop' ? blindAmount : 0;
      const committed = isHero ? heroCommitted : position === spot.opponentPosition && facingWager ? opponentCommitted : live ? blindCommitted : 0;
      return {
        position, isHero, profile: isHero ? null : profileFor(position),
        stack: live ? Math.max(0, round2(streetStack - committed)) : round2(spot.stackDepth - blindAmount),
        committed, folded: !live, allIn: live && streetStack <= committed,
        lastAction: !live ? { type: 'fold', label: 'Fold', amount: 0 } : position === spot.opponentPosition && facingWager ? { type: 'bet', label: `${spot.street === 'preflop' ? 'Raise' : 'Bet'} ${round2(opponentCommitted)}`, amount: opponentCommitted } : position === spot.opponentPosition && checkedToHero ? { type: 'check', label: 'Check', amount: 0 } : null,
        cards: isHero ? [...spot.heroCards] : ['As', 'Ks'],
      };
    }),
  };
}

// ---------- events ----------
function launchGraphPractice(spot, patternId = null, practice = { feedback: null }) {
  stopPlayback();
  S.activePatternId = patternId;
  if (patternId) {
    S.learnNodeId = patternId;
    S.graphSelected = patternId;
  }
  S.mode = spot.mode;
  S.room = spot.mode;
  S.hand = null;
  S.feedback = null;
  S.reviewReplay = null;
  S.practice = practice;
  S.ticker = practice.mode === 'mix' ? '' : spot.title;
  S.result = null;
  compute(spot);
  S.view = spotView(spot);
  S.whatIf = true;
  syncUrl();
  render();
}

function seenProfileSpots(id) {
  if (!id) return new Set();
  return new Set(S.drillHistory.filter((attempt) => attempt.profileDrill === id).map((attempt) => attempt.practiceKey));
}

async function launchProfilePractice(id) {
  if (S.profilePracticeLoading || nextProfileDrill(S.profileHands, S.drillHistory)?.id !== id) return;
  S.profilePracticeLoading = true;
  S.profilePracticeNotice = '';
  render({ animate: false });
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  try {
    if (S.mode !== 'profile') return;
    const provider = id === 'river-bet' ? await loadBundledReference() : SOLVERS.provider;
    if (S.mode !== 'profile' || nextProfileDrill(S.profileHands, S.drillHistory)?.id !== id) return;
    const anchor = profileDrillSpot(id);
    const mix = createPracticeMix(anchor, null, provider);
    if (!mix || (id === 'river-bet' && !mix.provider)) throw new Error('Mixed deck unavailable');
    const round = nextMixedSpot(mix, anchor, Math.random, seenProfileSpots(id));
    launchGraphPractice(round.spot, null, { feedback: null, anchor, pivot: null, mode: 'mix', mix, round, profileDrill: id });
    document.querySelector('.decision-buttons [data-play]')?.focus({ preventScroll: true });
  } catch {
    S.profilePracticeNotice = 'Could not load this drill. Try again.';
  } finally {
    S.profilePracticeLoading = false;
    if (S.mode === 'profile') render({ animate: false });
  }
}

function onClick(event) {
  const t = event.target instanceof Element ? event.target : null;
  if (!t) return;
  const el = (sel) => t.closest(sel);

  if (el('[data-mode]')) {
    const mode = el('[data-mode]').dataset.mode;
    if (S.boards.open) { S.boards.open = false; document.getElementById('boards-dialog')?.close(); }
    if (mode === S.mode) return;
    if (S.mode === 'hand' && S.hand && !S.hand.complete && !S.practice
      && !window.confirm('Leaving Full Hand will end this hand. Leave the room?')) return;
    if (ROOMS.includes(mode) && !S.profileHands.length && !S.account.user && S.account.status !== 'loading') writeStoredJson(STORAGE_PRACTICE_FIRST, true);
    if (ROOMS.includes(mode) && S.onboardingStage && !S.basicsCourse) {
      setPreferences({ onboardingCompleted: true });
      S.onboardingStage = null;
    }
    return setRoom(mode);
  }
  if (el('[data-onboarding-level]')) {
    setPreferences({ skillLevel: el('[data-onboarding-level]').dataset.onboardingLevel });
    S.onboardingStage = 'source';
    return renderSetup();
  }
  if (el('[data-daily-jump]')) {
    const idx = Number(el('[data-daily-jump]').dataset.dailyJump);
    return loadDailyPuzzle(idx, { openReview: Boolean(S.daily.runs[S.daily.date]?.entries?.[idx]) });
  }
  if (el('[data-daily-review]')) {
    const idx = Number(el('[data-daily-review]').dataset.dailyReview);
    return loadDailyPuzzle(idx, { openReview: true });
  }
  if (el('[data-daily-date]')) {
    return openDaily(el('[data-daily-date]').dataset.dailyDate);
  }
  if (el('[data-profile-drill]')) return launchProfilePractice(el('[data-profile-drill]').dataset.profileDrill);
  if (el('[data-preact-answer]')) return answerPreAct(el('[data-preact-answer]').dataset.preactAnswer);
  if (el('[data-raise-slider]') && S.raiseSize === null) return updateRaiseSize(el('[data-raise-slider]'));
  if (el('[data-play]')) return play(el('[data-play]').dataset.play);
  if (el('[data-set-profile]')) {
    const b = el('[data-set-profile]');
    S.profiles = { ...S.profiles, [b.dataset.setProfile]: b.dataset.profile };
    saveSettings();
    if (S.hand) for (const seat of S.hand.seats) if (seat.position === b.dataset.setProfile && !seat.isHero) seat.profile = b.dataset.profile;
    if (S.view) for (const seat of S.view.seats) if (seat.position === b.dataset.setProfile && !seat.isHero) seat.profile = b.dataset.profile;
    S.openSeat = null;
    return render({ animate: false });
  }
  if (el('[data-seat-menu]')) {
    const pos = el('[data-seat-menu]').dataset.seatMenu;
    S.openSeat = S.openSeat === pos ? null : pos;
    if (S.openSeat) { S.raiseOpen = false; S.raiseSize = null; }
    return S.playing ? renderTableOnly() : render({ animate: false });
  }
  if (S.openSeat && !el('.profile-pop')) { S.openSeat = null; render({ animate: false }); }
  if (el('.log-panel > summary')) { S.logOpen = !el('.log-panel').open; return; }
  if (el('.ranges-collapsible > summary')) { S.rangesOpen = !el('.ranges-collapsible').open; return; }
  if (el('.guide-disclosure > summary')) { S.siteGuideOpen = !el('.guide-disclosure').open; return; }
  if (el('.decision-review > summary')) { S.reviewOpen = !el('.decision-review').open; return; }
  if (el('[data-profile-tab]')) { S.profileTab = el('[data-profile-tab]').dataset.profileTab; return render({ animate: false }); }
  if (el('[data-profile-review-page]')) {
    S.profileReviewPage = Number(el('[data-profile-review-page]').dataset.profileReviewPage);
    render({ animate: false });
    document.querySelector('#notable-heading')?.focus();
    return;
  }
  if (el('[data-close-editor]')) {
    S.editorOpen = false;
    render({ animate: false });
    document.querySelector('.scenario-trigger')?.focus({ preventScroll: true });
    return;
  }
  if (el('[data-range-hand]')) {
    const spot = revealedStrategy()?.spot;
    if (!spot) return;
    const b = el('[data-range-hand]');
    const side = b.dataset.rangeSide;
    const key = `${side}RangeWeights`;
    const band = Number(b.dataset.weight ?? 0);
    const steps = [0, 0.25, 0.5, 0.75, 1];
    const next = steps[(Math.min(band, 4) + 1) % steps.length];
    return whatIf({ [key]: { ...(spot[key] ?? {}), [b.dataset.rangeHand]: next } }, `${side === 'hero' ? 'Hero' : 'Opponent'} range: ${b.dataset.rangeHand} set to ${next * 100}%`);
  }
  if (el('[data-range-reset]')) return whatIf({ [`${el('[data-range-reset]').dataset.rangeReset}RangeWeights`]: {} }, 'Range reset');
  if (el('[data-profile-site]')) { S.activeSiteGuide = el('[data-profile-site]').dataset.profileSite; return renderSetup(`[data-profile-site="${S.activeSiteGuide}"]`); }
  if (el('[data-replay-hand]')) {
    const { replayHand, replaySite } = el('[data-replay-hand]').dataset;
    return replayHandInTrainer(replayHand, replaySite);
  }
  if (el('[data-coach-choice]')) {
    // A pointer tap was already answered on lift; keyboard presses (detail 0) still answer here.
    if (event.detail !== 0 && performance.now() - (S.tutor.chipTapAt ?? -1e9) < 1200) return;
    const button = el('[data-coach-choice]');
    return coachReply({ choice: button.dataset.coachChoice });
  }
  if (el('[data-coach-topic]')) {
    if (S.mode !== 'coach') S.mode = 'coach';
    openLesson(el('[data-coach-topic]').dataset.coachTopic);
    S.tutor.gameOpen = false;
    S.tutor.minimized = false;
    syncUrl();
    return renderCoach_();
  }
  if (el('[data-coach-voice]')) return setCoachVoice(el('[data-coach-voice]').dataset.coachVoice);
  if (el('[data-coach-command]')) {
    const command = el('[data-coach-command]').dataset.coachCommand;
    if (command === 'next') { openLesson(null, { exclude: [S.tutor.lesson?.nodeId].filter(Boolean) }); return renderCoach_(); }
    if (command === 'undo') return S.tutor.thinking ? undefined : undoCoach();
    if (command === 'page-next') return turnCoachPage(1);
    if (command === 'page-prev') return turnCoachPage(-1);
    if (command === 'transcript') { S.tutor.transcript = !S.tutor.transcript; return renderCoach_(Math.max(0, (S.tutor.lesson?.messages.length ?? 1) - 1)); }
    if (command === 'game') {
      const open = !(S.tutor.gameOpen || S.tutor.topicsOpen);
      S.tutor.gameOpen = open;
      S.tutor.topicsOpen = false;
      render({ animate: false });
      return document.querySelector(open ? '.coach-game [data-coach-command="game"]' : '.coach-pop-head [data-coach-command="game"]')?.focus({ preventScroll: true });
    }
    if (command === 'minimize') {
      S.tutor.minimized = true;
      render({ animate: false });
      return document.querySelector('.coach-fab')?.focus({ preventScroll: true });
    }
    if (command === 'open') {
      S.tutor.minimized = false;
      renderCoach_(Math.max(0, (S.tutor.lesson?.messages.length ?? 1) - 1));
      return document.querySelector('[data-coach-form] input')?.focus({ preventScroll: true });
    }
    if (command === 'full-map') { S.mode = 'graph'; S.graphView = 'map'; syncUrl(); return render({ animate: false }); }
  }
  if (el('[data-graph-view]')) {
    S.graphView = el('[data-graph-view]').dataset.graphView;
    return render({ animate: false });
  }
  if (el('[data-learn-chapter]')) {
    const ch = el('[data-learn-chapter]').dataset.learnChapter;
    const personal = buildPersonalGraph(S.drillHistory, [...S.profileHands, ...S.trainingHands]);
    const chNodes = GRAPH_NODES.filter((n) => n.chapter === ch);
    const nextNode = chNodes.find((n) => personal.nodeStats[n.id]?.status === 'leak')
      ?? chNodes.find((n) => personal.nodeStats[n.id]?.status === 'unseen')
      ?? chNodes[0];
    if (nextNode) S.learnNodeId = nextNode.id;
    return render({ animate: false });
  }
  if (el('[data-graph-toggle-all]')) {
    S.graphShowAll = !S.graphShowAll;
    return render({ animate: false });
  }
  if (S.mode === 'graph' && S.graphView === 'map' && graphClick(event.target)) return render({ animate: false });
  if (el('[data-graph-filter]')) {
    const b = el('[data-graph-filter]');
    S.graphFilters = { ...S.graphFilters, [b.dataset.graphFilter]: b.dataset.graphValue };
    const filtered = filterGraph(S.graphFilters);
    if (!filtered.visibleIds.has(S.graphSelected)) S.graphSelected = filtered.nodes[0]?.id ?? '';
    return render({ animate: false });
  }
  if (el('[data-graph-reset]')) {
    S.graphFilters = { players: 'all', potType: 'all', position: 'all' };
    if (!S.graphSelected) S.graphSelected = 'pf-rfi';
    return render({ animate: false });
  }
  if (el('[data-graph-select]')) {
    const btn = el('[data-graph-select]');
    const nextId = btn.dataset.graphSelect;
    S.graphSelected = nextId;
    if ((btn.classList.contains('kg-jump') || btn.classList.contains('kg-delta-chip')) && !filterGraph(S.graphFilters).visibleIds.has(nextId)) {
      S.graphFilters = { players: 'all', potType: 'all', position: 'all' };
    }
    render({ animate: false });
    document.querySelector('.kg-inspector')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return;
  }
  if (el('[data-graph-launch]')) {
    const nodeId = el('[data-graph-launch]').dataset.graphLaunch;
    return launchGraphPractice(buildSpotFromGraphNode(nodeId, S.stackDepth), nodeId);
  }
  if (el('[data-map-practice]')) {
    const spotId = el('[data-map-practice]').dataset.mapPractice;
    return launchGraphPractice(updateSpot(createSpot(spotId), { players: S.players }));
  }
  if (el('[data-spot]') && (S.mode === 'graph' || S.mode === 'profile')) {
    const spot = getSpots().find((s) => s.id === el('[data-spot]').dataset.spot);
    if (!spot) return;
    return launchGraphPractice(updateSpot(createSpot(spot.id), { players: S.players }));
  }

  if (el('[data-fifty-pick]')) {
    const button = el('[data-fifty-pick]');
    return pickFifty(Number(button.dataset.fiftyPick), button.dataset.fiftyPlay);
  }
  if (el('[data-command="fifty-next"]')) return dealFifty();

  const cmd = el('[data-command]')?.dataset.command;
  switch (cmd) {
    case 'onboarding-back': S.onboardingStage = 'level'; return renderSetup();
    case 'onboarding-finish': return finishOnboarding();
    case 'onboarding-practice': return finishOnboarding(true);
    case 'basics-start': S.basicsCourse = createBasicsCourse(); return renderSetup('#basics-course-title');
    case 'basics-exit': {
      const completed = S.basicsCourse?.phase === 'complete';
      S.basicsCourse = null;
      if (completed && S.onboardingStage) return finishOnboarding(!S.profileHands.length);
      return renderSetup(S.onboardingStage ? '#setup-heading' : '[data-command="basics-start"]');
    }
    case 'basics-back':
    case 'basics-next':
    case 'basics-answer':
    case 'basics-retry': {
      if (!S.basicsCourse) return;
      S.basicsCourse = updateBasicsCourse(S.basicsCourse, cmd, el('[data-command]').dataset.answer);
      if (S.basicsCourse.phase === 'complete' && !S.preferences.basicsCompleted) setPreferences({ basicsCompleted: true });
      return renderSetup(cmd === 'basics-answer' ? '[data-command="basics-next"]' : '#basics-course-title');
    }
    case 'account-open': S.boards.open = false; return openAccount(el('[data-command]').dataset.authMode);
    case 'open-boards': return openBoards(el('[data-command]').dataset.boardTab);
    case 'board-tab': {
      const tab = el('[data-command]').dataset.boardTab;
      S.boards.tab = tab;
      render({ animate: false });
      if (S.boards.data[tab]?.status !== 'ready') void loadBoard(tab);
      return;
    }
    case 'close-boards': S.boards.open = false; document.getElementById('boards-dialog')?.close(); break;
    case 'close-account': S.account.dialogOpen = false; document.getElementById('account-dialog')?.close(); break;
    case 'account-mode': {
      const mode = el('[data-command]').dataset.authMode === 'signin' ? 'signin' : 'signup';
      const login = root()?.querySelector('[data-account-form] input[name="login"]')?.value;
      if (login !== undefined) S.account.login = login;
      S.account.authMode = mode;
      S.account.authNotice = null;
      render({ animate: false });
      (S.account.dialogOpen ? document.querySelector('#account-dialog') : root())?.querySelector('input[name="login"]')?.focus();
      return;
    }
    case 'account-password-toggle':
      S.account.passwordOpen = !S.account.passwordOpen;
      S.account.authNotice = null;
      render({ animate: false });
      if (S.account.passwordOpen) (S.account.dialogOpen ? document.querySelector('#account-dialog') : root())?.querySelector('input[name="password"]')?.focus();
      return;
    case 'account-google': return standaloneAuth('google');
    case 'account-signout': return standaloneAuth('signout');
    case 'retry-account-save': return syncPreferences().then(refreshProfile);
    case 'next-spot': S.activePatternId = null; startHand(); break;
    case 'next-pattern':
      S.learnNodeId = getNextPatternId(S.activePatternId || S.learnNodeId || 'pf-rfi');
      S.activePatternId = null;
      S.mode = 'graph';
      S.graphView = 'learn';
      syncUrl();
      render({ animate: false });
      break;
    case 'back-to-learn':
      S.mode = 'graph';
      S.graphView = 'learn';
      syncUrl();
      render({ animate: false });
      break;
    case 'skip': skipPlayback(); break;
    case 'continue-hand': continueHand(el('[data-command]').dataset.line); break;
    case 'scenario':
      if (revealedStrategy() && !S.playing) {
        S.editorOpen = !S.editorOpen;
        render({ animate: false });
        if (S.editorOpen) document.getElementById('scenario-editor')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        document.querySelector(S.editorOpen ? '#scenario-editor-title' : '.scenario-trigger')?.focus({ preventScroll: true });
      }
      break;
    case 'practice-related': S.analysisDismissed = false; practiceAnother('same'); break;
    case 'practice-mix': S.analysisDismissed = false; practiceAnother('mix'); break;
    case 'compare-decision': S.analysisDismissed = false; compareDecision(); break;
    case 'back-to-hand': S.analysisDismissed = false; backToHand(); break;
    case 'toggle-save-mistake': {
      const f = visibleReview() ?? revealedStrategy();
      if (f?.spot) { toggleSaveMistake(f.spot); render({ animate: false }); }
      break;
    }
    case 'drill-mistakes': S.leaksOpen = true; render({ animate: false }); break;
    case 'close-leaks': S.leaksOpen = false; document.getElementById('leaks-dialog')?.close(); break;
    case 'close-daily-prompt': S.daily.promptOpen = false; document.getElementById('daily-prompt')?.close(); break;
    case 'daily-prompt-play': {
      S.daily.promptOpen = false;
      document.getElementById('daily-prompt')?.close();
      if (S.mode === 'hand' && S.hand && !S.hand.complete && !S.practice
        && !window.confirm('Leaving Full Hand will end this hand. Leave the room?')) break;
      S.daily.date = utcDateString();
      return setRoom('daily');
    }
    case 'practice-leak': launchMistakeDrill(el('[data-command]').dataset.leak); break;
    case 'next-mistake': launchMistakeDrill(); break;
    case 'toggle-exploit-mode': {
      S.exploitMode = !S.exploitMode;
      saveSettings();
      if (S.realSpot) S.realResult = calculateStrategy(S.realSpot, solverForSpot(S.realSpot), { exploit: S.exploitMode });
      if (S.spot) S.result = calculateStrategy(S.spot, solverForSpot(S.spot), { group: S.result?.grouped, exploit: S.exploitMode });
      const f = visibleReview();
      if (f?.spot) {
        const updated = calculateStrategy(f.spot, solverForSpot(f.spot), { group: f.result?.grouped, exploit: S.exploitMode });
        const matchedAction = updated.actions.find((a) => a.id === f.action?.id) ?? f.action;
        const { tone, loss, best } = actionTone(matchedAction, updated.actions);
        f.result = updated;
        f.action = matchedAction;
        f.best = best;
        f.tone = tone;
        f.verdict = VERDICT_WORD[tone];
        f.loss = loss;
      }
      render({ animate: false });
      break;
    }
    case 'cancel-raise': toggleRaise(false); break;
    case 'daily-next-puzzle': advanceDailyPuzzle(); break;
    case 'daily-show-summary':
      S.daily.view = 'summary';
      S.daily.liveFeedback = null;
      S.analysisDismissed = true;
      render({ animate: false });
      void loadDailyBoard(S.daily.date, dailyRunFor(S.daily.date));
      break;
    case 'daily-copy-share': void copyDailyShare(); break;
    case 'share-challenge': void shareChallenge({ daily: challengeDailyScore() }); break;
    case 'dismiss-analysis': S.analysisDismissed = true; render({ animate: false }); break;
    case 'open-analysis': S.analysisDismissed = false; render({ animate: false }); break;
    case 'dismiss-preact': S.preActDismissed = true; render({ animate: false }); break;
    case 'open-preact': S.preActDismissed = false; render({ animate: false }); break;
    case 'continue-preact': continuePreAct(); break;
    case 'skip-preact': skipPreAct(); break;
    case 'settings': S.settingsOpen = true; S.settingsNote = ''; render({ animate: false }); break;
    case 'close-settings': S.settingsOpen = false; document.getElementById('settings-dialog')?.close(); break;
    case 'load-sample-hands':
      fetch('./data/sample-hands/sample-6max-session.txt').then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.text(); })
        .then((text) => {
          if (S.profileHands.length) return;
          S.sampleHands = parseHandHistory(text).hands;
          try { sessionStorage.setItem('rangelab.sampleLoaded', '1'); } catch { /* ignore */ }
          S.uploadNotice = null;
          render({ animate: false });
        })
        .catch((e) => { S.uploadNotice = { type: 'error', text: `Could not load sample session: ${e.message}` }; render({ animate: false }); });
      break;
    case 'clear-profile-hands': return clearImportedHands();
    case 'deal-mode': {
      const mode = el('[data-command]').dataset.dealMode === 'random' ? 'random' : 'playable';
      if (mode === S.dealMode) break;
      S.dealMode = mode;
      saveSettings();
      startHand();
      break;
    }
    case 'toggle-sound':
      setSound(!soundOn());
      if (soundOn()) sfx('chip');
      render({ animate: false });
      break;
    case 'toggle-all-leaks':
      S.showAllLeaks = !S.showAllLeaks;
      render({ animate: false });
      break;
    case 'clear-drill-stats':
      S.drillHistory = []; S.trainingHands = [];
      clearProfileAi();
      writeStoredJson(localProfileKey(STORAGE_DRILLS_KEY), []); writeStoredJson(localProfileKey(STORAGE_TRAINING_HANDS_KEY), []);
      render({ animate: false });
      break;
    case 'generate-profile-ai': requestProfileAi(); break;
    case 'confirm-profile-ai-download': requestProfileAi({ downloadApproved: true }); break;
    case 'cancel-profile-ai':
      S.profileAiTask?.controller.abort();
      S.profileAiTask = null;
      S.profileAiConfirm = null;
      render({ animate: false });
      break;
    case 'load-example':
      fetch('./data/solver-examples/example-dataset.json').then((r) => r.json()).then(useSolver).catch((e) => { S.settingsNote = e.message; render(); });
      break;
    case 'clear-solver':
      S.solver = null; S.solverName = ''; S.settingsNote = 'Using built-in references.';
      if (S.realSpot) compute(S.realSpot, 'Using built-in references');
      render();
      break;
    default: break;
  }
}

function onChange(event) {
  const t = event.target;
  if (!(t instanceof HTMLElement)) return;
  if (t.matches('[data-profile-skill]') && SKILL_LEVELS.some(({ id }) => id === t.value)) {
    setPreferences({ skillLevel: t.value });
    return renderSetup('[data-profile-skill]');
  }
  if (t.matches('[data-onboarding-source]') && t instanceof HTMLInputElement) {
    const id = t.dataset.onboardingSource;
    setPreferences({ sources: toggleOnboardingSource(S.preferences, id, t.checked) });
    if (t.checked) S.activeSiteGuide = id;
    return renderSetup(`[data-onboarding-source="${id}"]`);
  }
  if (t.matches('[data-learn-spot]')) {
    S.learnNodeId = t.value;
    render({ animate: false });
    document.querySelector('[data-learn-spot]')?.focus({ preventScroll: true });
    return;
  }
  if (t.matches('[data-setting]')) {
    const key = t.dataset.setting;
    if (key === 'players') { S.players = Number(t.value); saveSettings(); if (ROOMS.includes(S.mode)) startHand(); else render({ animate: false }); }
    if (key === 'stackDepth') { S.stackDepth = Number(t.value); saveSettings(); if (ROOMS.includes(S.mode)) startHand(); else render({ animate: false }); }
    if (key === 'profiles') { setAllProfiles(t.value); render({ animate: false }); }
    if (key === 'speed') {
      S.speed = Number(t.value);
      S.replaySpeedOverride = null;
      syncUrl();
      saveSettings();
    }
    if (key === 'showSeatTags' && t instanceof HTMLInputElement) { S.showSeatTags = t.checked; saveSettings(); render({ animate: false }); }
    if (key === 'dealMode') { S.dealMode = t.value === 'random' ? 'random' : 'playable'; saveSettings(); if (S.mode === 'hand') startHand(); else render({ animate: false }); }
    if (key === 'fourColorDeck' && t instanceof HTMLInputElement) { S.fourColorDeck = t.checked; saveSettings(); render({ animate: false }); }
    if (key === 'exploitMode' && t instanceof HTMLInputElement) {
      S.exploitMode = t.checked;
      saveSettings();
      if (S.realSpot) S.realResult = calculateStrategy(S.realSpot, solverForSpot(S.realSpot), { exploit: S.exploitMode });
      if (S.spot) S.result = calculateStrategy(S.spot, solverForSpot(S.spot), { group: S.result?.grouped, exploit: S.exploitMode });
      render({ animate: false });
    }
    return;
  }
  if (t.matches('[data-question-setting]') && t instanceof HTMLInputElement) {
    S.questions = { ...S.questions, [t.dataset.questionSetting]: t.checked };
    saveSettings();
    // Switching a question type off takes effect at once; switching it on applies from the next decision.
    const p = preActCurrent();
    if (p) {
      p.list = p.list.filter((q) => S.questions[q.type]);
      if (!p.list.length && p.status === 'ready') S.preAct = null;
      if (!Object.values(S.questions).some(Boolean)) S.preAct = null;
    }
    render({ animate: false });
    return;
  }
  if (t.matches('[data-seat-profile-select]')) {
    const pos = t.dataset.seatProfileSelect;
    S.profiles = { ...S.profiles, [pos]: t.value };
    saveSettings();
    if (S.hand) for (const seat of S.hand.seats) if (seat.position === pos && !seat.isHero) seat.profile = t.value;
    if (S.view) for (const seat of S.view.seats) if (seat.position === pos && !seat.isHero) seat.profile = t.value;
    render({ animate: false });
    return;
  }
  if (t.id === 'hand-history-input' && t instanceof HTMLInputElement) {
    handleFileListUpload(t.files);
    t.value = '';
    return;
  }
  if (t.matches('[data-solver-file]')) {
    t.files?.[0]?.text().then((text) => useSolver(JSON.parse(text))).catch((e) => { S.settingsNote = `Could not read that file: ${e.message}`; render(); });
    return;
  }
  const field = t.dataset.field;
  if (!field) return;
  const inEditor = Boolean(t.closest('#scenario-editor'));
  if (inEditor && t instanceof HTMLInputElement) {
    clearTimeout(S.scenarioInputTimer);
    if (!t.value || !t.validity.valid) return;
  }
  if (!inEditor && field === 'stackDepth') { S.stackDepth = Number(t.value); saveSettings(); startHand(); return; }
  if (!inEditor && field === 'players') { S.players = Number(t.value); saveSettings(); startHand(); return; }
  const spot = revealedStrategy()?.spot;
  if (!inEditor || !S.editorOpen || !spot) return;
  const [base, index] = field.split('.');
  let patch;
  if (index !== undefined) {
    const list = [...spot[base]];
    list[Number(index)] = base === 'betSizes' ? Number(t.value) : t.value;
    patch = { [base]: list };
  } else if (['heroPosition', 'opponentPosition', 'texture', 'heroRange', 'opponentRange'].includes(field)) {
    if (t.value === 'custom') return;
    patch = { [field]: t.value };
  } else {
    const value = Number(t.value);
    if (!Number.isFinite(value)) return;
    patch = { [field]: value };
  }
  const label = field.startsWith('heroCards') ? `Hero card set to ${cardText(t.value)}` : field.startsWith('board') ? `Board card set to ${cardText(t.value)}` : `${field.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())} set to ${t.value}`;
  whatIf(patch, label);
}

// ---------- Player Profile room ----------
function profileSummaryEvidence() {
  return buildProfileSummary({ imported: S.profileHands, simulated: S.trainingHands, drills: S.drillHistory });
}

function profileAiSource() {
  // On-device only: the summary is built from imported hands, which never leave this browser.
  return typeof globalThis.LanguageModel?.create === 'function' ? 'on-device' : null;
}

function clearProfileAi() {
  S.profileAiTask?.controller.abort();
  S.profileAiTask = null;
  S.profileAiSaved = null;
  S.profileAiNotice = null;
  S.profileAiConfirm = null;
  writeStoredJson(localProfileKey(STORAGE_PROFILE_AI), null);
}

// Chrome's model is several gigabytes, so the player confirms before a download starts.
async function requestProfileAi({ downloadApproved = false } = {}) {
  if (S.mode !== 'profile') return;
  const evidence = profileSummaryEvidence();
  const provider = profileAiSource();
  if (!evidence || !provider) return;
  const key = JSON.stringify(evidence);
  if (S.profileAiTask?.key === key) return;
  S.profileAiConfirm = null;
  if (!downloadApproved && await onDeviceAiAvailability() === 'downloadable') {
    S.profileAiConfirm = key;
    S.profileAiNotice = null;
    if (S.mode === 'profile') render({ animate: false });
    return;
  }
  S.profileAiTask?.controller.abort();
  const controller = new AbortController();
  const task = { key, controller, download: null };
  S.profileAiTask = task;
  S.profileAiNotice = null;
  const refresh = () => { if (S.mode === 'profile') render({ animate: false }); };
  refresh();
  try {
    const text = await generateProfileSummary(evidence, {
      signal: controller.signal,
      allowDownload: downloadApproved,
      onDownload(loaded) {
        const percent = Math.round(loaded * 100);
        if (S.profileAiTask !== task || task.download === percent) return;
        task.download = percent;
        refresh();
      },
    });
    if (S.profileAiTask !== task || key !== JSON.stringify(profileSummaryEvidence())) return;
    S.profileAiSaved = { key, text, provider };
    writeStoredJson(localProfileKey(STORAGE_PROFILE_AI), S.profileAiSaved);
  } catch (error) {
    if (S.profileAiTask === task) {
      S.profileAiNotice = { key, text: 'On-device AI could not generate a summary.' };
    }
  } finally {
    if (S.profileAiTask === task) {
      S.profileAiTask = null;
      refresh();
    }
  }
}

function ingestHandHistoryFiles(entries) {
  const positions = new Map(S.profileHands.map((hand, index) => [handKey(hand), index]));
  const files = new Map(S.profileFiles.map(file => [importFileKey(file), file]));
  const issues = [];
  let added = 0;
  let updated = 0;
  let recognizedFiles = 0;
  let needsHero = false;
  for (const { name, text, readError, pasted } of entries) {
    if (readError) {
      issues.push({ name, text: 'Could not read this file.' });
      continue;
    }
    const parsed = parseHandHistory(text, { pokerNowHeroName: S.heroFilter || undefined });
    const recognized = new Set();
    const fileCounts = new Map();
    for (const { legacyId, ...hand } of parsed.hands) {
      if (isSampleHand(hand)) continue;
      const key = handKey(hand);
      if (recognized.has(key)) continue;
      recognized.add(key);
      fileCounts.set(hand.site, (fileCounts.get(hand.site) ?? 0) + 1);
      let index = positions.get(key);
      if (index === undefined && legacyId) {
        const legacyKey = hand.site + ':' + legacyId;
        const legacyIndex = positions.get(legacyKey);
        const older = S.profileHands[legacyIndex];
        if (older?.heroName === hand.heroName && older.heroCards?.join(' ') === hand.heroCards.join(' ')
          && older.board?.join(' ') === hand.board.join(' ')) {
          index = legacyIndex;
          positions.delete(legacyKey);
          positions.set(key, index);
        }
      }
      const record = { ...hand, source: 'import', importVersion: HAND_HISTORY_IMPORT_VERSION };
      if (index === undefined) {
        positions.set(key, S.profileHands.length);
        S.profileHands.push(record);
        added += 1;
      } else if (S.profileHands[index].importVersion !== HAND_HISTORY_IMPORT_VERSION
        || S.profileHands[index].heroName !== hand.heroName) {
        S.profileHands[index] = record;
        updated += 1;
      }
    }
    for (const [site, count] of pasted ? [] : fileCounts) {
      const file = { name, count, site };
      const key = importFileKey(file);
      files.set(key, file);
    }
    if (recognized.size) recognizedFiles += 1;
    if (parsed.needsHero) {
      needsHero = true;
      issues.push({ name, text: 'Enter your PokerNow display name, then import again.' });
    } else if (!recognized.size) {
      issues.push({ name, text: 'No playable hands found.' });
    } else if (parsed.skipped) {
      issues.push({ name, text: parsed.skipped + (parsed.skipped === 1 ? ' hand skipped.' : ' hands skipped.') });
    }
  }
  if (!recognizedFiles) {
    S.uploadNotice = { type: 'error', text: 'No hands imported.', issues };
    return false;
  }

  S.profileFiles = [...files.values()];
  const saved = writeStoredJson(STORAGE_HANDS_KEY, S.profileHands) && writeStoredJson(STORAGE_FILES_KEY, S.profileFiles);
  S.sampleHands = [];
  S.profilePracticeNotice = '';
  S.importOpen = needsHero || issues.length > 0;
  S.profileTab = 'overview';
  S.profileReviewPage = 0;
  if (!saved) {
    S.uploadNotice = { type: 'warning', text: 'Browser storage is full or unavailable. Some import changes may be limited to this visit.', issues };
  } else if (issues.length) {
    S.uploadNotice = { type: 'warning', text: 'Some files or hands were skipped.', issues };
  } else if (!added) {
    S.uploadNotice = { type: 'ok', text: updated ? 'Imported hands updated.' : 'These hands are already imported.' };
  }
  return true;
}

async function handleFileListUpload(fileList) {
  const files = [...(fileList || [])];
  if (!files.length) return;
  return uploadHandHistory(async () => {
    const reads = await Promise.allSettled(files.map(async file => decodeHandHistory(await file.arrayBuffer())));
    return reads.map((result, index) => ({
      name: files[index].name,
      text: result.value,
      readError: result.status === 'rejected',
    }));
  });
}

async function uploadHandHistory(readEntries) {
  if (S.importing) return;
  S.importing = true;
  S.uploadNotice = null;
  S.importOpen = true;
  render({ animate: false });
  let imported = false;
  try {
    const entries = await readEntries();
    imported = ingestHandHistoryFiles(entries);
    if (entries.some((entry) => entry.pasted) && imported && S.uploadNotice?.type !== 'warning') S.pasteText = '';
  } catch {
    S.uploadNotice = { type: 'error', text: 'Could not complete this upload.' };
  } finally {
    S.importing = false;
    render({ animate: false });
    if (imported && S.mode === 'profile') document.querySelector('#setup-import-count, #profile-drill-heading')?.focus({ preventScroll: true });
  }
}

// Opens an imported hand's key decision as a study spot in the matching room.
function replayHandInTrainer(handId, site) {
  const hand = [...S.profileHands, ...S.trainingHands, ...S.sampleHands].find((h) => h.site === site && String(h.id) === handId);
  if (!hand) return;
  const hasBoard = hand.board.length >= 3;
  const street = hand.board.length >= 5 ? 'river' : hand.board.length === 4 ? 'turn' : hasBoard ? 'flop' : 'preflop';
  const baseId = !hasBoard ? (hand.heroPosition === 'BB' ? 'preflop-bb-defense' : 'preflop-co-open')
    : street === 'river' ? 'river-bluff-catch' : street === 'turn' ? 'turn-overcard-barrel' : 'flop-dry-cbet';
  const base = createSpot(baseId);
  const stackDepth = Math.max(40, Math.min(200, Math.round(hand.effectiveStackBB || 100)));
  const players = Math.max(2, Math.min(10, hand.players || 6));
  const spot = updateSpot(base, {
    players, street, heroPosition: hand.heroPosition, opponentPosition: hand.opponentPosition,
    heroCards: hand.heroCards.length === 2 ? hand.heroCards : base.heroCards,
    board: hasBoard ? hand.board.slice(0, street === 'flop' ? 3 : street === 'turn' ? 4 : 5) : [],
    stackDepth, effectiveStack: Math.max(1, Math.min(stackDepth, Math.round((hand.effectiveStackBB || 100) * 10) / 10)),
    pot: Math.max(1.5, Math.min(500, hand.potBB || base.pot)), toCall: 0,
  });
  stopPlayback();
  S.mode = hasBoard ? 'postflop' : 'preflop';
  S.room = S.mode;
  S.hand = null;
  S.practice = null;
  S.feedback = null;
  S.reviewReplay = null;
  S.result = null;
  compute(spot);
  S.whatIf = true;
  requestCoaching();
  S.view = spotView(spot);
  S.ticker = `${hand.site} #${hand.id} · ${hand.heroPosition} vs ${hand.opponentPosition}`;
  syncUrl();
  render();
}

function onKey(event) {
  // 50/50 tab: once both tables show their answer, Enter, Space or the right arrow deals the next pair.
  if (S.mode === 'fifty' && S.fifty.picks?.every(Boolean) && ['Enter', ' ', 'ArrowRight'].includes(event.key) && !event.metaKey && !event.ctrlKey && !event.altKey
    && !event.target.closest?.('input, textarea, select, button:not(.ff-next)')) {
    event.preventDefault();
    return dealFifty();
  }
  // Coach tab: Enter, Space or the right arrow turns to the Coach's next message; left goes back.
  if (S.mode === 'coach' && (document.querySelector('.coach-pager') || (event.key === 'ArrowLeft' && document.querySelector('.coach-page-back'))) && !event.metaKey && !event.ctrlKey && !event.altKey
    && !event.target.closest?.('input, textarea, select') && ['Enter', ' ', 'ArrowRight', 'ArrowLeft'].includes(event.key)
    && !(event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.target.closest?.('button:not(.coach-next)'))) {
    event.preventDefault();
    return turnCoachPage(event.key === 'ArrowLeft' ? -1 : 1);
  }
  // Coach tab: number keys pick a reply when the text box is not in use.
  if (S.mode === 'coach' && !S.tutor.thinking && /^[1-9]$/.test(event.key) && !event.metaKey && !event.ctrlKey && !event.altKey
    && !event.target?.matches?.('input, textarea, select, [contenteditable]')) {
    const reply = document.querySelectorAll('.coach-reply')[Number(event.key) - 1];
    if (reply) { event.preventDefault(); reply.click(); return; }
  }
  if (event.target?.matches?.('[data-raise-slider]')) {
    const track = activeRaiseBounds()?.track;
    if (track && ['Home', 'End', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowUp', 'PageDown', 'PageUp'].includes(event.key)) {
      event.preventDefault();
      const current = nearestStop(track, event.target.valueAsNumber);
      const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -5, PageUp: 5 }[event.key];
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? track.length - 1 : current + step;
      event.target.value = String(track[Math.max(0, Math.min(track.length - 1, next))]);
      updateRaiseSize(event.target);
      return;
    }
  }
  if (event.key === 'Escape' && S.openSeat) { S.openSeat = null; render({ animate: false }); }
  if (event.key === 'Escape' && S.editorOpen && !S.settingsOpen) {
    S.editorOpen = false;
    render({ animate: false });
    document.querySelector('.scenario-trigger')?.focus({ preventScroll: true });
    return;
  }
  const question = preActReady();
  if (event.key === 'Escape' && question && !question.rangeFeedback && preActBlocking() && !S.preActDismissed && !S.settingsOpen) {
    S.preActDismissed = true;
    render({ animate: false });
    return;
  }
  if (event.key === 'Escape' && revealedStrategy() && !S.analysisDismissed && !S.settingsOpen) {
    S.analysisDismissed = true;
    render({ animate: false });
    return;
  }
  if (event.key === 'Escape' && S.raiseOpen && !S.settingsOpen) return toggleRaise(false);
  if (S.mode === 'daily' && !S.settingsOpen && !event.altKey && !event.ctrlKey && !event.metaKey && !event.target?.closest?.('input, textarea, select, [contenteditable]')) {
    if (event.key === 'Enter' && !event.repeat && S.daily.view === 'play' && !isDailyUnanswered()) {
      event.preventDefault();
      return advanceDailyPuzzle();
    }
    if (/^[1-9]$/.test(event.key) && isDailyUnanswered()) {
      const action = buttonActions(S.result?.actions ?? [], activeRaiseBounds())[Number(event.key) - 1];
      if (action) return play(action.play ?? action.id);
    }
    return;
  }
  if (!ROOMS.includes(S.mode) || S.settingsOpen || S.editorOpen || event.altKey || event.ctrlKey || event.metaKey || event.target?.closest?.('input, textarea, select, [contenteditable]')) return;
  if (event.repeat && (event.key === 'Enter' || event.key === ' ')) return;
  if (event.key.toLowerCase() === 'n' && !S.reviewReplay && (S.analysisDismissed || !revealedStrategy()) && !preActBlocking()) startHand();
  // A–D answer the first open pre-act question (A–C on a three-option one).
  if (/^[a-c]$/i.test(event.key) && !S.preActDismissed) {
    const q = preActReady()?.list.find((x) => x.answerId == null);
    if (q && !event.repeat) {
      event.preventDefault();
      const keyId = event.key.toUpperCase();
      const code = q.type === 'equityQuestions' && q.priceOptions && q.priceAnswerId == null ? `P${keyId}` : keyId;
      answerPreAct(`${q.type}:${code}`);
    }
    return;
  }
  if (/^[1-9]$/.test(event.key) && (S.hand || S.practice) && !S.playing && !S.editorOpen) {
    const action = buttonActions((S.practice && !S.practice.feedback ? S.result : S.realResult)?.actions ?? [], activeRaiseBounds())[Number(event.key) - 1];
    if (action) play(action.play ?? action.id);
  }
  if (event.key === ' ' && S.replaySkippable && !event.target?.closest?.('button, summary')) { event.preventDefault(); skipPlayback(); }
}

function init() {
  const container = document.getElementById('app');
  if (!container) return;
  container.innerHTML = '<div id="app-root"></div>';
  container.addEventListener('click', onClick);
  installGlossary(document);
  // The session panel stays open across re-renders (toggle does not bubble, so listen while capturing).
  document.addEventListener('toggle', (event) => { if (event.target?.matches?.('.session-panel')) S.sessionOpen = event.target.open; }, true);
  bindPeek(container);
  bindSizingSwipe();
  container.addEventListener('change', onChange);
  // The Coach's replies answer on the finger lifting, by the reply's id rather than its element: a
  // re-render between touch and lift (a solver pack arriving) would otherwise swallow the click.
  // A drag (scrolling the row of replies) cancels; the click that follows a handled tap is ignored.
  let chipDown = null;
  container.addEventListener('pointerdown', (event) => {
    const chip = event.target instanceof Element ? event.target.closest('[data-coach-choice]') : null;
    chipDown = chip && event.isPrimary && event.button === 0
      ? { id: chip.dataset.coachChoice, x: event.clientX, y: event.clientY, t: performance.now(), pointer: event.pointerId } : null;
  }, true);
  const dropChip = () => { chipDown = null; };
  container.addEventListener('pointercancel', dropChip, true);
  container.addEventListener('pointerup', (event) => {
    const down = chipDown;
    chipDown = null;
    if (!down || event.pointerId !== down.pointer) return;
    if (Math.hypot(event.clientX - down.x, event.clientY - down.y) > 12 || performance.now() - down.t > 900) return;
    const under = document.elementFromPoint(event.clientX, event.clientY)?.closest?.('[data-coach-choice]');
    if (under && under.dataset.coachChoice !== down.id) return;
    S.tutor.chipTapAt = performance.now();
    coachReply({ choice: down.id });
  }, true);
  // Pressing a submit button (or Enter in a field, which presses it) raises the submit event here
  // instead of asking the browser to submit. In a sandboxed frame, such as the published artifact,
  // the browser blocks form submission outright, so no submit event would ever fire and Send,
  // the raise size and the sign-in forms would do nothing.
  container.addEventListener('click', (event) => {
    const button = event.target instanceof Element ? event.target.closest('button, input[type="submit"]') : null;
    const form = button?.type === 'submit' ? button.form : null;
    if (!form || !container.contains(form)) return;
    event.preventDefault();
    if (!form.noValidate && !form.checkValidity()) { form.reportValidity(); return; }
    form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true, submitter: button }));
  }, true);
  container.addEventListener('submit', (event) => {
    if (event.target.matches('[data-coach-form]')) {
      event.preventDefault();
      const text = String(new FormData(event.target).get('coach-text') || '').trim();
      if (text) {
        coachReply({ text });
        document.querySelector('[data-coach-form] input')?.focus({ preventScroll: true });
      }
      return;
    }
    if (event.target.matches('[data-hand-history-paste]')) {
      event.preventDefault();
      S.pasteText = String(new FormData(event.target).get('history') || '').trim();
      if (S.pasteText) void uploadHandHistory(() => [{ name: 'Pasted hand history', text: S.pasteText, pasted: true }]);
      return;
    }
    if (event.target.matches('[data-account-form]')) {
      event.preventDefault();
      const form = new FormData(event.target);
      const login = String(form.get('login') || '').trim();
      const password = String(form.get('password') || '');
      if (login) S.account.login = login;
      void standaloneAuth(event.target.dataset.accountForm, { login, password });
      return;
    }
    if (event.target.matches('[data-daily-handle-form]')) {
      event.preventDefault();
      const handle = String(new FormData(event.target).get('handle') || '').trim();
      if (handle) void saveDailyHandle(handle);
      return;
    }
    if (!event.target.matches('[data-raise-form]')) return;
    event.preventDefault();
    submitRaise();
  });
  container.addEventListener('input', (event) => {
    const field = event.target;
    if (field instanceof HTMLTextAreaElement && field.name === 'history' && field.closest('[data-hand-history-paste]')) {
      S.pasteText = field.value;
      return;
    }
    if (!(field instanceof HTMLInputElement)) return;
    if (field.matches('[data-raise-slider], [data-raise-amount]')) {
      updateRaiseSize(field);
      return;
    }
    if (field.matches('[data-profile-hero-filter]')) S.heroFilter = field.value;
    if (field.matches('#scenario-editor input[type="number"][data-field]')) {
      clearTimeout(S.scenarioInputTimer);
      S.scenarioInputTimer = setTimeout(() => { if (field.isConnected) onChange(event); }, 240);
    }
  });
  container.addEventListener('dragover', (event) => {
    const zone = event.target instanceof Element ? event.target.closest('[data-dropzone]') : null;
    if (!zone) return;
    event.preventDefault();
    zone.classList.add('is-dragover');
  });
  container.addEventListener('dragleave', (event) => {
    (event.target instanceof Element ? event.target.closest('[data-dropzone]') : null)?.classList.remove('is-dragover');
  });
  container.addEventListener('toggle', (event) => {
    if (event.target instanceof HTMLDetailsElement && event.target.classList.contains('import-drawer')) {
      S.importOpen = event.target.open;
    }
    if (event.target instanceof HTMLDetailsElement && event.target.open && event.target.dataset.setupGuide) {
      S.activeSiteGuide = event.target.dataset.setupGuide;
    }
  }, true);
  container.addEventListener('drop', (event) => {
    const zone = event.target instanceof Element ? event.target.closest('[data-dropzone]') : null;
    if (!zone) return;
    event.preventDefault();
    zone.classList.remove('is-dragover');
    if (event.dataTransfer?.files?.length) handleFileListUpload(event.dataTransfer.files);
  });
  document.addEventListener('keydown', onKey);
  let graphResizeTimer = null;
  window.addEventListener('resize', () => { if (S.mode === 'coach') fitCoachScene(); });
  window.addEventListener('resize', () => {
    if (S.mode !== 'graph' || S.graphView !== 'my') return;
    clearTimeout(graphResizeTimer);
    graphResizeTimer = setTimeout(() => drawGraphEdges(root()), 80);
  });
  const room = new URLSearchParams(window.location.search).get('room');
  const dailyDateParam = new URLSearchParams(window.location.search).get('date');
  const view = new URLSearchParams(window.location.search).get('view');
  if (view === 'learn' || view === 'my' || view === 'map') S.graphView = view;
  else if (view === 'guide') S.graphView = 'my';
  const speed = new URLSearchParams(window.location.search).get('speed');
  if (speed !== null && speed !== '' && Number.isFinite(Number(speed))) S.replaySpeedOverride = Math.max(0, Math.min(3000, Number(speed)));
  let wantsSample = false;
  try { wantsSample = !S.profileHands.length && !S.sampleHands.length && sessionStorage.getItem('rangelab.sampleLoaded') === '1'; } catch { /* ignore */ }
  if (wantsSample) {
    fetch('./data/sample-hands/sample-6max-session.txt').then((r) => (r.ok ? r.text() : '')).then((text) => {
      if (text && !S.profileHands.length) { S.sampleHands = parseHandHistory(text).hands; if (S.mode === 'profile') render({ animate: false }); }
    }).catch(() => {});
  }
  if (room === 'daily') {
    S.room = 'preflop';
    openDaily(dailyDateParam || utcDateString());
  } else if (room === 'graph' || room === 'coach' || room === 'fifty' || room === 'profile' || !room) {
    S.mode = room || 'profile';
    S.room = 'preflop';
    compute(createSpot(getSpots()[0].id));
    render({ animate: false });
  } else {
    setRoom(roomData[room] && ROOMS.includes(room) ? room : 'preflop', { initial: true });
  }
  // Ask once the account (and so onboarding) has settled, and again when the app comes back on a new day.
  void initializeAccount(room).finally(maybePromptDaily);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') maybePromptDaily(); });
  loadGtopenPreflop();
  for (const load of [loadBundledReference]) {
    void load().then((provider) => {
      const spot = S.spot;
      if (spot && !isMixedPractice(spot) && provider(spot) && refreshSolvedSpot(spot)) render({ animate: false });
    }).catch(() => {});
  }
}

// Exposed for tests and the browser console.
export const __app = { state: S, startHand, play, registerSpot, legalActions };

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
else init();
