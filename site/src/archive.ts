import { type ListedGame, MAX_SHARED_GAMES, type PlayedGame, type PlayerResults, type SharedGame } from "../../server/src/history.js";
import { DELETED_NAME } from "../../server/src/players.js";
import type { PlayerColor } from "../../server/src/protocol.js";
import type { GameRecord } from "../../server/src/record.js";
import { MAX_COUNTED_GAMES, type RollCounts, type RollGroup, tallyOf } from "../../server/src/rolls.js";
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

interface GameRow {
  id: string;
  color: PlayerColor;
  record: string;
}

/** A player's games, newest first, beginning after the game with the ID given. Their moves are left out. */
export async function listGames(database: D1Database, playerId: string, after: string | null, count: number): Promise<ListedGame[]> {
  const where = after === null ? "" : "AND (p.finished_at, p.game_id) < (SELECT finished_at, game_id FROM game_players WHERE game_id = ? AND player_id = ?)";
  const { results } = await database
    .prepare(
      `SELECT g.id, p.color, json_remove(g.record, '$.events') AS record FROM game_players p JOIN games g ON g.id = p.game_id
       WHERE p.player_id = ? ${where} ORDER BY p.finished_at DESC, p.game_id DESC LIMIT ?`,
    )
    .bind(playerId, ...(after === null ? [] : [after, playerId]), count)
    .all<GameRow>();
  return results.map((row) => ({ ...row, record: JSON.parse(row.record) }));
}

/** Returns null when there is no such game, or this player wasn't in it. */
export async function readGame(database: D1Database, playerId: string, gameId: string): Promise<PlayedGame | null> {
  const row = await database
    .prepare("SELECT g.id, p.color, g.record FROM game_players p JOIN games g ON g.id = p.game_id WHERE p.game_id = ? AND p.player_id = ?")
    .bind(gameId, playerId)
    .first<GameRow>();
  return row && { ...row, record: JSON.parse(row.record) };
}

/** Only against people. A match is decided by the game that takes the winner to its length. */
export async function readResults(database: D1Database, playerId: string): Promise<PlayerResults> {
  const results = await database
    .prepare(
      `SELECT count(*) AS games, coalesce(sum(won), 0) AS gamesWon, coalesce(sum(decided), 0) AS matches, coalesce(sum(won AND decided), 0) AS matchesWon
       FROM (
         SELECT (winner = 0) = (color = 'white') AS won, iif(winner = 0, white, black) + points >= length AS decided
         FROM (
           SELECT p.color, g.record ->> '$.winner' AS winner, g.record ->> '$.points' AS points, g.record ->> '$.matchLength' AS length,
             g.record ->> '$.whiteScore' AS white, g.record ->> '$.blackScore' AS black
           FROM game_players p JOIN games g ON g.id = p.game_id WHERE p.player_id = ? AND g.record ->> '$.opponentDetail' IS NULL
         )
       )`,
    )
    .bind(playerId)
    .first<PlayerResults>();
  return results ?? { games: 0, gamesWon: 0, matches: 0, matchesWon: 0 };
}

/** How the dice fell in a player's latest games. The database counts equal rolls, so that no moves have to be sent. */
export async function readRolls(database: D1Database, playerId: string): Promise<RollCounts> {
  const latest = "SELECT game_id, color FROM game_players WHERE player_id = ?1 ORDER BY finished_at DESC, game_id DESC LIMIT ?2";
  const [games, rolls] = await Promise.all([
    database.prepare(`SELECT count(*) AS count FROM (${latest})`).bind(playerId, MAX_COUNTED_GAMES).first<{ count: number }>(),
    database
      .prepare(
        `SELECT (e.value ->> '$.player') <> (p.color = 'black') AS player, e.value ->> '$.a' AS a, e.value ->> '$.b' AS b, e.key = 0 AS isOpening, count(*) AS count
         FROM (${latest}) p JOIN games g ON g.id = p.game_id, json_each(g.record, '$.events') e
         WHERE e.value ->> '$.type' = 0 GROUP BY 1, 2, 3, 4`,
      )
      .bind(playerId, MAX_COUNTED_GAMES)
      .all<Omit<RollGroup, "isOpening"> & { isOpening: number }>(),
  ]);
  // Here too, the player is always 0.
  const groups = rolls.results.map((group) => ({ ...group, isOpening: group.isOpening === 1 }));
  return { games: games?.count ?? 0, you: tallyOf(groups, 0), opponents: tallyOf(groups, 1) };
}

/** Takes a player out of their games, which stay for the opponents. All of it happens, or nothing. */
export async function forgetPlayer(database: D1Database, playerId: string): Promise<void> {
  await database.batch([
    ...(["white", "black"] as const).map((color) =>
      database
        .prepare(
          `UPDATE games SET record = json_set(record, '$.${color}Name', ?1)
           WHERE id IN (SELECT game_id FROM game_players WHERE player_id = ?2 AND color = '${color}')`,
        )
        .bind(DELETED_NAME, playerId),
    ),
    database.prepare("DELETE FROM game_players WHERE player_id = ?").bind(playerId),
  ]);
}

/** All finished games of a match, in order, without their moves. */
export async function gamesInMatch(database: D1Database, matchId: string): Promise<SharedGame[]> {
  const { results } = await database
    .prepare(
      `SELECT CAST(substr(id, length(match_id) + 2) AS INTEGER) AS number, json_remove(record, '$.events') AS record
       FROM games WHERE match_id = ? ORDER BY number DESC LIMIT ?`,
    )
    .bind(matchId, MAX_SHARED_GAMES)
    .all<{ number: number; record: string }>();
  return results.map(({ number, record }) => ({ number, record: JSON.parse(record) })).reverse();
}

export async function gameInMatch(database: D1Database, matchId: string, number: number): Promise<GameRecord | null> {
  const row = await database.prepare("SELECT record FROM games WHERE id = ?").bind(`${matchId}:${number}`).first<{ record: string }>();
  return row && JSON.parse(row.record);
}

/** Takes a game out again, for the tests of a release. Does nothing when this player wasn't in it. */
export async function removeGame(database: D1Database, playerId: string, gameId: string): Promise<void> {
  await database.batch([
    database
      .prepare("DELETE FROM games WHERE id = ?1 AND EXISTS (SELECT 1 FROM game_players WHERE game_id = ?1 AND player_id = ?2)")
      .bind(gameId, playerId),
    database
      .prepare("DELETE FROM game_players WHERE game_id = ?1 AND EXISTS (SELECT 1 FROM game_players WHERE game_id = ?1 AND player_id = ?2)")
      .bind(gameId, playerId),
  ]);
}
