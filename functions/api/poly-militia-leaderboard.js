const DIFFICULTY_VALUES = new Set([0, 1, 2]);
const KILL_LIMITS = new Set([10, 20, 30]);
const MAX_BOTS_FOR_RANKING = 7;

function json(data, status = 200, request = null) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Vary': 'Origin',
  };
  const origin = request?.headers.get('Origin') || '';
  const requestOrigin = request ? new URL(request.url).origin : '';
  if (origin && (origin === requestOrigin || origin === 'https://ase-play.fun' || origin === 'https://www.ase-play.fun')) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type';
  }
  return new Response(JSON.stringify(data), { status, headers });
}

function originAllowed(request) {
  const origin = request.headers.get('Origin') || '';
  return !origin || origin === new URL(request.url).origin ||
    origin === 'https://ase-play.fun' || origin === 'https://www.ase-play.fun';
}

async function ensureLeaderboardTable(db) {
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS poly_militia_scores (
      wallet TEXT NOT NULL,
      difficulty INTEGER NOT NULL CHECK (difficulty IN (0, 1, 2)),
      kills INTEGER NOT NULL CHECK (kills >= 0),
      deaths INTEGER NOT NULL CHECK (deaths >= 0),
      matches_played INTEGER NOT NULL DEFAULT 1,
      best_kill_limit INTEGER NOT NULL DEFAULT 30,
      best_map INTEGER NOT NULL DEFAULT 0,
      best_at TEXT NOT NULL,
      last_played_at TEXT NOT NULL,
      PRIMARY KEY (wallet, difficulty)
    )
  `).run();
}

function shortWallet(wallet) {
  return wallet.length > 15 ? `${wallet.slice(0, 8)}…${wallet.slice(-5)}` : wallet;
}

export async function onRequestOptions({ request }) {
  if (!originAllowed(request)) return json({ error: 'Origin not allowed.' }, 403, request);
  const origin = request.headers.get('Origin') || new URL(request.url).origin;
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '600',
      'Vary': 'Origin',
    },
  });
}

export async function onRequestGet({ request, env }) {
  if (!originAllowed(request)) return json({ error: 'Origin not allowed.' }, 403, request);
  if (!env.DB) return json({ error: 'The leaderboard DB binding is not configured for this Pages environment.' }, 503, request);

  const url = new URL(request.url);
  const rawDifficulty = url.searchParams.get('difficulty');
  const difficulty = rawDifficulty === null ? NaN : Number(rawDifficulty);
  if (!Number.isInteger(difficulty) || !DIFFICULTY_VALUES.has(difficulty)) {
    return json({ error: 'Choose Easy, Medium or Hard.' }, 400, request);
  }

  try {
    await ensureLeaderboardTable(env.DB);
    const result = await env.DB.prepare(`
      SELECT wallet, kills, deaths, matches_played, best_at
      FROM poly_militia_scores
      WHERE difficulty = ?
      ORDER BY kills DESC, deaths ASC, best_at ASC
      LIMIT 10
    `).bind(difficulty).all();

    return json({
      difficulty,
      scores: (result.results || []).map((row, index) => ({
        rank: index + 1,
        wallet: String(row.wallet || ''),
        player: shortWallet(String(row.wallet || '')),
        kills: Number(row.kills || 0),
        deaths: Number(row.deaths || 0),
        matches: Number(row.matches_played || 0),
      })),
    }, 200, request);
  } catch {
    return json({ error: 'Could not read the Poly Militia global leaderboard.' }, 500, request);
  }
}

export async function onRequestPost({ request, env }) {
  if (!originAllowed(request)) return json({ error: 'Origin not allowed.' }, 403, request);
  if (!env.DB) return json({ error: 'The leaderboard DB binding is not configured for this Pages environment.' }, 503, request);
  if (!(request.headers.get('Content-Type') || '').toLowerCase().includes('application/json')) {
    return json({ error: 'Submit the score as JSON.' }, 415, request);
  }

  let body;
  try { body = await request.json(); }
  catch { return json({ error: 'The score payload is not valid JSON.' }, 400, request); }

  const wallet = String(body?.wallet || '').trim().toLowerCase();
  const difficulty = Number(body?.difficulty);
  const bots = Number(body?.bots);
  const kills = Number(body?.kills);
  const deaths = Number(body?.deaths);
  const duration = Number(body?.duration);
  const killLimit = Number(body?.killLimit);
  const map = Number(body?.map);

  if (!/^ase1[0-9a-z]{20,100}$/i.test(wallet)) {
    return json({ error: 'Connect a valid Asentum wallet before submitting a ranked score.' }, 400, request);
  }
  if (!Number.isInteger(difficulty) || !DIFFICULTY_VALUES.has(difficulty)) {
    return json({ error: 'Choose Easy, Medium or Hard.' }, 400, request);
  }
  if (bots !== MAX_BOTS_FOR_RANKING) {
    return json({ error: 'Only matches played against all 7 bots qualify for global ranking.' }, 400, request);
  }
  if (!Number.isInteger(kills) || kills < 1 || kills > 150 ||
      !Number.isInteger(deaths) || deaths < 0 || deaths > 300) {
    return json({ error: 'The human kill/death result is outside the accepted range.' }, 400, request);
  }
  if (!Number.isInteger(duration) || duration < 12 || duration > 360) {
    return json({ error: 'Only completed matches can be submitted.' }, 400, request);
  }
  if (!Number.isInteger(killLimit) || !KILL_LIMITS.has(killLimit)) {
    return json({ error: 'The match kill limit is invalid.' }, 400, request);
  }
  if (!Number.isInteger(map) || map < 0 || map > 20) {
    return json({ error: 'The selected map is invalid.' }, 400, request);
  }

  try {
    await ensureLeaderboardTable(env.DB);
    const existing = await env.DB.prepare(
      'SELECT kills, deaths FROM poly_militia_scores WHERE wallet = ? AND difficulty = ?'
    ).bind(wallet, difficulty).first();

    const improved = !existing ||
      kills > Number(existing.kills) ||
      (kills === Number(existing.kills) && deaths < Number(existing.deaths));
    const now = new Date().toISOString();

    await env.DB.prepare(`
      INSERT INTO poly_militia_scores
        (wallet, difficulty, kills, deaths, matches_played, best_kill_limit, best_map, best_at, last_played_at)
      VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)
      ON CONFLICT(wallet, difficulty) DO UPDATE SET
        kills = CASE
          WHEN excluded.kills > poly_militia_scores.kills
            OR (excluded.kills = poly_militia_scores.kills AND excluded.deaths < poly_militia_scores.deaths)
          THEN excluded.kills ELSE poly_militia_scores.kills END,
        deaths = CASE
          WHEN excluded.kills > poly_militia_scores.kills
            OR (excluded.kills = poly_militia_scores.kills AND excluded.deaths < poly_militia_scores.deaths)
          THEN excluded.deaths ELSE poly_militia_scores.deaths END,
        matches_played = poly_militia_scores.matches_played + 1,
        best_kill_limit = CASE
          WHEN excluded.kills > poly_militia_scores.kills
            OR (excluded.kills = poly_militia_scores.kills AND excluded.deaths < poly_militia_scores.deaths)
          THEN excluded.best_kill_limit ELSE poly_militia_scores.best_kill_limit END,
        best_map = CASE
          WHEN excluded.kills > poly_militia_scores.kills
            OR (excluded.kills = poly_militia_scores.kills AND excluded.deaths < poly_militia_scores.deaths)
          THEN excluded.best_map ELSE poly_militia_scores.best_map END,
        best_at = CASE
          WHEN excluded.kills > poly_militia_scores.kills
            OR (excluded.kills = poly_militia_scores.kills AND excluded.deaths < poly_militia_scores.deaths)
          THEN excluded.best_at ELSE poly_militia_scores.best_at END,
        last_played_at = excluded.last_played_at
    `).bind(wallet, difficulty, kills, deaths, killLimit, map, now, now).run();

    return json({
      saved: true,
      improved,
      message: improved ? 'New personal best saved.' : 'Ranked match recorded.',
    }, 200, request);
  } catch {
    return json({ error: 'Could not save this Poly Militia score.' }, 500, request);
  }
}
