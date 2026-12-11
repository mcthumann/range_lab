/**
 * @module leaderboards
 * Daily scores and all-time ranked streaks, one for preflop and one for postflop.
 *
 * A ranked streak lasts while every graded decision is Correct. Each Correct decision scores
 * 1 point, plus 2 when its size lands in the best (green) zone or 1 in the fine (yellow) zone.
 * Anything below Correct ends the streak. Decisions outside the model don't count either way.
 *
 * Scores go to whichever shared store this copy of RangeLab has: the signed-in Supabase account,
 * or the Claude artifact's shared data. Hand histories never leave the device.
 */

export const STREAK_KINDS = ['preflop', 'postflop'];

export function streakKind(spot) {
  return (spot?.street ?? 'preflop') === 'preflop' ? 'preflop' : 'postflop';
}

/** Points a graded decision adds to its ranked streak; 0 ends the streak, null leaves it alone. */
export function streakPoints(feedback) {
  if (!feedback || feedback.tone === 'ungraded') return null;
  if (feedback.tone !== 'good') return 0;
  if (!feedback.sizeGraded) return 1;
  return 1 + (feedback.sizeTone === 'good' ? 2 : feedback.sizeTone === 'mixed' ? 1 : 0);
}

export function emptyStreaks() {
  return Object.fromEntries(STREAK_KINDS.map((kind) => [kind, { run: 0, best: 0 }]));
}

export function normalizeStreaks(value) {
  const base = emptyStreaks();
  for (const kind of STREAK_KINDS) {
    const run = Math.max(0, Math.floor(Number(value?.[kind]?.run) || 0));
    const best = Math.max(0, Math.floor(Number(value?.[kind]?.best) || 0));
    base[kind] = { run, best: Math.max(best, run) };
  }
  return base;
}

/** Applies one graded decision. Returns the new streaks and what changed, or null if nothing did. */
export function applyStreak(streaks, feedback) {
  const points = streakPoints(feedback);
  if (points === null) return null;
  const kind = streakKind(feedback.spot);
  const prev = streaks[kind] ?? { run: 0, best: 0 };
  const run = points > 0 ? prev.run + points : 0;
  const best = Math.max(prev.best, run);
  return {
    streaks: { ...streaks, [kind]: { run, best } },
    kind,
    points,
    run,
    best,
    lost: points === 0 ? prev.run : 0,
    newBest: run > prev.best,
  };
}

/** Rank rows the same way everywhere: higher score first, then the earlier result. */
export function rankRows(rows, meId) {
  const sorted = [...rows].sort((a, b) => b.score - a.score || (a.tie ?? 0) - (b.tie ?? 0) || (a.at ?? 0) - (b.at ?? 0));
  const ranked = sorted.map((row, idx) => ({ ...row, rank: idx + 1, me: row.id === meId }));
  const mine = ranked.find((row) => row.me);
  return { rows: ranked.slice(0, 25), mine: mine ?? null, total: ranked.length };
}

const DAILY_KEEP = 7;
const READ_TIMEOUT = 10000;

function withTimeout(promise, ms = READ_TIMEOUT) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), ms); }),
  ]).finally(() => clearTimeout(timer));
}

/**
 * The Claude artifact's shared data: one document per player at `players/<id>`, readable by
 * everyone on the artifact and written only by its player.
 */
export function createArtifactBoards(host = globalThis) {
  let ready;
  let cache = null;

  function connect() {
    if (ready) return ready;
    const use = host.claude?.use;
    if (typeof use !== 'function') return Promise.resolve(null);
    ready = (async () => {
      try {
        const [db, user] = await withTimeout(Promise.all([use('db'), use('user')]), 60000);
        if (!db || !user) return null;
        const id = await user.id();
        if (!id) return null;
        return { db, user, id };
      } catch {
        return null;
      }
    })();
    ready.then((value) => { if (!value) ready = null; });
    return ready;
  }

  async function readAll(store) {
    if (cache && Date.now() - cache.at < 15000) return cache.docs;
    const snap = await withTimeout(store.db.collection('players').limit(1000).get());
    const docs = snap.docs.filter((doc) => doc.exists).map((doc) => ({ id: doc.id, ...doc.data() }));
    cache = { at: Date.now(), docs };
    return docs;
  }

  async function names(store, ids) {
    try {
      const profiles = await store.user.profiles(ids);
      return (id) => String(profiles?.[id]?.name || '').trim() || 'Player';
    } catch {
      return () => 'Player';
    }
  }

  // Read-modify-write on the player's own document only, so no one else's write is ever lost.
  async function writeMine(store, change) {
    const ref = store.db.doc(`players/${store.id}`);
    const snap = await withTimeout(ref.get());
    if (snap.metadata?.fromCache) return false;
    const current = snap.exists ? structuredClone(snap.data()) : {};
    const next = change(current);
    if (!next) return false;
    await ref.set({ ...next, updatedAt: Date.now() });
    cache = null;
    return true;
  }

  return {
    kind: 'artifact',
    async available() { return Boolean(await connect()); },
    async me() { return (await connect())?.id ?? null; },
    async submitStreak(kind, score) {
      const store = await connect();
      if (!store || !STREAK_KINDS.includes(kind) || !(score > 0)) return false;
      return writeMine(store, (doc) => {
        if ((Number(doc[kind]) || 0) >= score) return null;
        return { ...doc, [kind]: score, [`${kind}At`]: Date.now() };
      });
    },
    async submitDaily(run) {
      const store = await connect();
      if (!store) return false;
      return writeMine(store, (doc) => {
        const daily = { ...(doc.daily ?? {}) };
        if (daily[run.date]) return null; // one ranked attempt per day
        daily[run.date] = { points: run.totalPoints, evLoss: run.totalEvLoss, elapsedMs: run.elapsedMs, at: Date.now() };
        const keep = Object.keys(daily).sort().slice(-DAILY_KEEP);
        return { ...doc, daily: Object.fromEntries(keep.map((date) => [date, daily[date]])) };
      });
    },
    async streakBoard(kind) {
      const store = await connect();
      if (!store) throw new Error('unavailable');
      const docs = await readAll(store);
      const rows = docs.filter((doc) => Number(doc[kind]) > 0)
        .map((doc) => ({ id: doc.id, score: Number(doc[kind]), at: Number(doc[`${kind}At`]) || 0 }));
      return withNames(store, rankRows(rows, store.id));
    },
    async dailyBoard(date) {
      const store = await connect();
      if (!store) throw new Error('unavailable');
      const docs = await readAll(store);
      const rows = docs.filter((doc) => doc.daily?.[date])
        .map((doc) => {
          const day = doc.daily[date];
          return { id: doc.id, score: Number(day.points) || 0, tie: Number(day.evLoss) || 0, at: Number(day.at) || 0 };
        });
      return withNames(store, rankRows(rows, store.id));
    },
  };

  async function withNames(store, board) {
    const shown = [...board.rows, ...(board.mine ? [board.mine] : [])];
    const nameOf = await names(store, [...new Set(shown.map((row) => row.id))]);
    const named = (row) => ({ ...row, name: nameOf(row.id) });
    return { rows: board.rows.map(named), mine: board.mine ? named(board.mine) : null, total: board.total };
  }
}

/** Signed-in Supabase accounts (GitHub Pages and the iOS app). */
export function createAccountBoards(accountClient, currentUser) {
  const isSignedIn = () => Boolean(currentUser()?.id);
  const has = (name) => typeof accountClient?.[name] === 'function';
  const toBoard = (data, score) => {
    const rows = (Array.isArray(data?.rows) ? data.rows : []).map((row, idx) => ({
      id: row.account_id, name: row.handle || 'Player', score: Number(row[score]) || 0, rank: row.rank ?? idx + 1,
    }));
    const meId = currentUser()?.id ?? null;
    const flagged = rows.map((row) => ({ ...row, me: Boolean(meId) && row.id === meId }));
    const mine = flagged.find((row) => row.me) ?? (data?.myRank ? { id: meId, name: data.handle || 'You', score: Number(data.myScore) || 0, rank: data.myRank, me: true } : null);
    return { rows: flagged, mine, total: Number(data?.totalPlayers) || rows.length };
  };
  return {
    kind: 'account',
    async available() { return isSignedIn() && has('loadDailyLeaderboard'); },
    async submitStreak(kind, score) {
      if (!isSignedIn() || !has('submitStreak') || !(score > 0)) return false;
      await accountClient.submitStreak(kind, score);
      return true;
    },
    async submitDaily(run) {
      if (!isSignedIn() || !has('submitDailyRun')) return false;
      await accountClient.submitDailyRun(run);
      return true;
    },
    async streakBoard(kind) {
      if (!isSignedIn() || !has('loadStreakLeaderboard')) throw new Error('unavailable');
      return toBoard(await accountClient.loadStreakLeaderboard(kind), 'score');
    },
    async dailyBoard(date) {
      if (!isSignedIn()) throw new Error('unavailable');
      return toBoard(await accountClient.loadDailyLeaderboard(date), 'total_points');
    },
  };
}

/** Prefers the signed-in account, and otherwise the artifact's shared data. */
export function createBoards({ accountClient, currentUser, host = globalThis }) {
  const account = createAccountBoards(accountClient, currentUser);
  const artifact = createArtifactBoards(host);
  async function pick() {
    if (await account.available()) return account;
    if (await artifact.available()) return artifact;
    return null;
  }
  return {
    pick,
    async submitStreak(kind, score) { return (await pick())?.submitStreak(kind, score) ?? false; },
    async submitDaily(run) { return (await pick())?.submitDaily(run) ?? false; },
    async streakBoard(kind) {
      const store = await pick();
      if (!store) throw new Error('unavailable');
      return store.streakBoard(kind);
    },
    async dailyBoard(date) {
      const store = await pick();
      if (!store) throw new Error('unavailable');
      return store.dailyBoard(date);
    },
  };
}
