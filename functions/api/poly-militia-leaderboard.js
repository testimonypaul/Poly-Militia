const DIFFICULTY_VALUES = new Set([0, 1, 2]);
const KILL_LIMITS = new Set([10, 20, 30]);
const MAX_BOTS_FOR_RANKING = 7;
const TABLE = 'poly_militia_public_scores';

function json(data, status = 200, request = null) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Vary': 'Origin' };
  const origin = request?.headers.get('Origin') || '';
  const requestOrigin = request ? new URL(request.url).origin : '';
  if (origin && origin === requestOrigin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type';
  }
  return new Response(JSON.stringify(data), { status, headers });
}
function originAllowed(request) {
  const origin = request.headers.get('Origin') || '';
  return !origin || origin === new URL(request.url).origin;
}
function cleanName(value) {
  return String(value || '').trim().replace(/\s+/g, ' ').slice(0, 18);
}
function validName(name) {
  return name.length >= 2 && name.length <= 18 && /^[a-zA-Z0-9 _-]+$/.test(name);
}
async function ensureLeaderboardTable(db) {
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS ${TABLE} (
      player_key TEXT NOT NULL,
      player_name TEXT NOT NULL,
      difficulty INTEGER NOT NULL CHECK (difficulty IN (0, 1, 2)),
      kills INTEGER NOT NULL CHECK (kills >= 0),
      deaths INTEGER NOT NULL CHECK (deaths >= 0),
      matches_played INTEGER NOT NULL DEFAULT 1,
      best_kill_limit INTEGER NOT NULL DEFAULT 30,
      best_map INTEGER NOT NULL DEFAULT 0,
      best_at TEXT NOT NULL,
      last_played_at TEXT NOT NULL,
      PRIMARY KEY (player_key, difficulty)
    )
  `).run();
}
export async function onRequestOptions({ request }) {
  if (!originAllowed(request)) return json({ error: 'Origin not allowed.' }, 403, request);
  return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': new URL(request.url).origin, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '600', 'Vary': 'Origin' } });
}
export async function onRequestGet({ request, env }) {
  if (!originAllowed(request)) return json({ error: 'Origin not allowed.' }, 403, request);
  if (!env.DB) return json({ error: 'The standalone leaderboard database binding DB is not configured.' }, 503, request);
  const raw = new URL(request.url).searchParams.get('difficulty');
  const difficulty = raw === null ? NaN : Number(raw);
  if (!Number.isInteger(difficulty) || !DIFFICULTY_VALUES.has(difficulty)) return json({ error: 'Choose Easy, Medium or Hard.' }, 400, request);
  try {
    await ensureLeaderboardTable(env.DB);
    const result = await env.DB.prepare(`SELECT player_name, kills, deaths, matches_played FROM ${TABLE} WHERE difficulty = ? ORDER BY kills DESC, deaths ASC, best_at ASC LIMIT 10`).bind(difficulty).all();
    return json({ difficulty, scores: (result.results || []).map((row, index) => ({ rank: index + 1, player: String(row.player_name || 'PLAYER'), kills: Number(row.kills || 0), deaths: Number(row.deaths || 0), matches: Number(row.matches_played || 0) })) }, 200, request);
  } catch { return json({ error: 'Could not read the Poly Militia global leaderboard.' }, 500, request); }
}
export async function onRequestPost({ request, env }) {
  if (!originAllowed(request)) return json({ error: 'Origin not allowed.' }, 403, request);
  if (!env.DB) return json({ error: 'The standalone leaderboard database binding DB is not configured.' }, 503, request);
  if (!(request.headers.get('Content-Type') || '').toLowerCase().includes('application/json')) return json({ error: 'Submit the score as JSON.' }, 415, request);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'The score payload is not valid JSON.' }, 400, request); }
  const playerName = cleanName(body?.playerName);
  const playerKey = playerName.toLowerCase();
  const difficulty = Number(body?.difficulty), bots = Number(body?.bots), kills = Number(body?.kills), deaths = Number(body?.deaths);
  const duration = Number(body?.duration), killLimit = Number(body?.killLimit), map = Number(body?.map);
  if (!validName(playerName)) return json({ error: 'Use a name of 2–18 letters, numbers, spaces, hyphens or underscores.' }, 400, request);
  if (!Number.isInteger(difficulty) || !DIFFICULTY_VALUES.has(difficulty)) return json({ error: 'Choose Easy, Medium or Hard.' }, 400, request);
  if (bots !== MAX_BOTS_FOR_RANKING) return json({ error: 'Only matches played against all 7 bots qualify for global ranking.' }, 400, request);
  if (!Number.isInteger(kills) || kills < 1 || kills > 150 || !Number.isInteger(deaths) || deaths < 0 || deaths > 300) return json({ error: 'The human kill/death result is outside the accepted range.' }, 400, request);
  if (!Number.isInteger(duration) || duration < 12 || duration > 360) return json({ error: 'Only completed matches can be submitted.' }, 400, request);
  if (!Number.isInteger(killLimit) || !KILL_LIMITS.has(killLimit)) return json({ error: 'The match kill limit is invalid.' }, 400, request);
  if (!Number.isInteger(map) || map < 0 || map > 20) return json({ error: 'The selected map is invalid.' }, 400, request);
  try {
    await ensureLeaderboardTable(env.DB);
    const existing = await env.DB.prepare(`SELECT kills, deaths FROM ${TABLE} WHERE player_key = ? AND difficulty = ?`).bind(playerKey, difficulty).first();
    const improved = !existing || kills > Number(existing.kills) || (kills === Number(existing.kills) && deaths < Number(existing.deaths));
    const now = new Date().toISOString();
    await env.DB.prepare(`
      INSERT INTO ${TABLE} (player_key, player_name, difficulty, kills, deaths, matches_played, best_kill_limit, best_map, best_at, last_played_at)
      VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
      ON CONFLICT(player_key, difficulty) DO UPDATE SET
        player_name = excluded.player_name,
        kills = CASE WHEN excluded.kills > ${TABLE}.kills OR (excluded.kills = ${TABLE}.kills AND excluded.deaths < ${TABLE}.deaths) THEN excluded.kills ELSE ${TABLE}.kills END,
        deaths = CASE WHEN excluded.kills > ${TABLE}.kills OR (excluded.kills = ${TABLE}.kills AND excluded.deaths < ${TABLE}.deaths) THEN excluded.deaths ELSE ${TABLE}.deaths END,
        matches_played = ${TABLE}.matches_played + 1,
        best_kill_limit = CASE WHEN excluded.kills > ${TABLE}.kills OR (excluded.kills = ${TABLE}.kills AND excluded.deaths < ${TABLE}.deaths) THEN excluded.best_kill_limit ELSE ${TABLE}.best_kill_limit END,
        best_map = CASE WHEN excluded.kills > ${TABLE}.kills OR (excluded.kills = ${TABLE}.kills AND excluded.deaths < ${TABLE}.deaths) THEN excluded.best_map ELSE ${TABLE}.best_map END,
        best_at = CASE WHEN excluded.kills > ${TABLE}.kills OR (excluded.kills = ${TABLE}.kills AND excluded.deaths < ${TABLE}.deaths) THEN excluded.best_at ELSE ${TABLE}.best_at END,
        last_played_at = excluded.last_played_at
    `).bind(playerKey, playerName, difficulty, kills, deaths, killLimit, map, now, now).run();
    return json({ saved: true, improved, message: improved ? 'New personal best saved.' : 'Ranked match recorded.' }, 200, request);
  } catch { return json({ error: 'Could not save this Poly Militia score.' }, 500, request); }
}
