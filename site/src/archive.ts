import type { KeptGame } from "../../server/src/room.js";

/** Stores a finished game for good. Storing it again changes nothing, so this can be repeated until it works. */
export async function archiveGame(database: D1Database, { id, matchId, record, players }: KeptGame): Promise<void> {
  await database.batch([
    database
      .prepare("INSERT OR IGNORE INTO games (id, match_id, finished_at, record) VALUES (?, ?, ?, ?)")
      .bind(id, matchId, record.finishedAt, JSON.stringify(record)),
    ...players.map(({ color, playerId }) =>
      database
        .prepare("INSERT OR IGNORE INTO game_players (game_id, color, player_id, finished_at) VALUES (?, ?, ?, ?)")
        .bind(id, color, playerId, record.finishedAt),
    ),
  ]);
}
