import type { Accounts, GoogleClient, Identity, PendingSignIn } from "../../server/src/sign-in.js";

/** Who signs in as whom, in the database. */
export function accounts(
  database: D1Database,
  google: GoogleClient,
  addSecret: Accounts["addSecret"],
): Accounts {
  const playerOf = async ({ provider, subject }: Identity): Promise<string | null> => {
    const query = database.prepare("SELECT player_id AS playerId FROM identities WHERE provider = ? AND subject = ?");
    return (await query.bind(provider, subject).first<{ playerId: string }>())?.playerId ?? null;
  };
  return {
    google,
    addSecret,
    playerOf,

    async addSignIn({ stateHash, provider, ticketHash, verifier, expiresAt }, now) {
      await database.batch([
        database.prepare("DELETE FROM sign_ins WHERE expires_at <= ?").bind(now),
        database
          .prepare("INSERT INTO sign_ins (state_hash, provider, ticket_hash, verifier, expires_at) VALUES (?, ?, ?, ?, ?)")
          .bind(stateHash, provider, ticketHash, verifier, expiresAt),
      ]);
    },

    signIn: (stateHash, now) =>
      database
        .prepare(
          `SELECT state_hash AS stateHash, provider, ticket_hash AS ticketHash, verifier, expires_at AS expiresAt
           FROM sign_ins WHERE state_hash = ? AND expires_at > ? AND subject IS NULL`,
        )
        .bind(stateHash, now)
        .first<PendingSignIn>(),

    async confirmSignIn(stateHash, subject, codeHash) {
      await database
        .prepare("UPDATE sign_ins SET subject = ?, code_hash = ? WHERE state_hash = ? AND subject IS NULL")
        .bind(subject, codeHash, stateHash)
        .run();
    },

    takeSignIn: (ticketHash, codeHash, now) =>
      database
        .prepare("DELETE FROM sign_ins WHERE ticket_hash = ? AND code_hash = ? AND expires_at > ? RETURNING provider, subject")
        .bind(ticketHash, codeHash, now)
        .first<Identity>(),

    async link(identity, playerId, now) {
      await database
        .prepare("INSERT OR IGNORE INTO identities (provider, subject, player_id, created_at) VALUES (?, ?, ?, ?)")
        .bind(identity.provider, identity.subject, playerId, Math.floor(now / 1000))
        .run();
      return (await playerOf(identity)) ?? playerId;
    },

    async providersOf(playerId) {
      const query = database.prepare("SELECT DISTINCT provider FROM identities WHERE player_id = ? ORDER BY provider");
      return (await query.bind(playerId).all<{ provider: string }>()).results.map(({ provider }) => provider);
    },

    async unlink(playerId) {
      await database.prepare("DELETE FROM identities WHERE player_id = ?").bind(playerId).run();
    },

    async moveGames(from, to) {
      await database.prepare("UPDATE game_players SET player_id = ? WHERE player_id = ?").bind(to, from).run();
    },
  };
}
