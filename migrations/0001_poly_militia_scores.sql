-- One best human-player record per Asentum wallet and difficulty.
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
);
