-- What the owner did from the dashboard in admin/.
CREATE TABLE admin_log (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,            -- Seconds since 1970
  action TEXT NOT NULL,
  target TEXT NOT NULL,           -- "match <code>", "match <ID>" or "player <ID>"
  outcome TEXT NOT NULL CHECK (outcome IN ('started', 'done', 'failed')),
  details TEXT NOT NULL           -- JSON
) STRICT;

-- For the latest games, and how many there were each day
CREATE INDEX games_by_time ON games (finished_at);
-- For renaming someone in all games of a match
CREATE INDEX games_of_match ON games (match_id);
