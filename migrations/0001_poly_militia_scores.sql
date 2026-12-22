-- Standalone public leaderboard: one best result per entered player name and difficulty.
-- Uses its own table name so it cannot collide with ASE-PLAY's wallet leaderboard.
CREATE TABLE IF NOT EXISTS poly_militia_public_scores (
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
);
