-- Who signs in as which player. Only the provider's own ID for the person is kept, never an address or a name.
CREATE TABLE identities (
  provider TEXT NOT NULL,         -- "google"
  subject TEXT NOT NULL,
  player_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,    -- Seconds since 1970
  PRIMARY KEY (provider, subject)
) STRICT, WITHOUT ROWID;

CREATE INDEX identities_of_player ON identities (player_id);

-- Sign-ins on their way, for a few minutes each. See server/src/sign-in.ts.
CREATE TABLE sign_ins (
  state_hash TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  ticket_hash TEXT NOT NULL,
  verifier TEXT NOT NULL,
  expires_at INTEGER NOT NULL,    -- Milliseconds since 1970
  code_hash TEXT,                 -- These two once the provider has said who it is
  subject TEXT
) STRICT, WITHOUT ROWID;
