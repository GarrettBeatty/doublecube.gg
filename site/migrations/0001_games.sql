-- Every finished online game, for its players' history.
CREATE TABLE games (
  id TEXT PRIMARY KEY,            -- "<match>:<number of the game in it>"
  match_id TEXT NOT NULL,         -- Unique, unlike the code in the invite link, which can be used again later
  finished_at INTEGER NOT NULL,   -- Seconds since 1970
  record TEXT NOT NULL            -- JSON, see GameRecord in server/src/record.ts
) STRICT;

-- Who played. Someone is missing here when their match began before players were noted down.
CREATE TABLE game_players (
  game_id TEXT NOT NULL,
  color TEXT NOT NULL CHECK (color IN ('white', 'black')),
  player_id TEXT NOT NULL,
  finished_at INTEGER NOT NULL,
  PRIMARY KEY (game_id, color)
) STRICT, WITHOUT ROWID;

CREATE INDEX games_of_player ON game_players (player_id, finished_at DESC);
