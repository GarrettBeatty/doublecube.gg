/** A finished game in a list. */
export interface GameRow {
  id: string;
  matchId: string;
  finishedAt: number;
  whiteName: string;
  blackName: string;
  /** Empty for games from before players were noted down. */
  whiteId: string;
  blackId: string;
  matchLength: number;
  /** 0 is white, 1 is black. */
  winner: number;
  /** 1 is a single game, 2 a gammon, 3 a backgammon. */
  winType: number;
  points: number;
  events: number;
}

const COLUMNS = `
  g.id, g.match_id AS matchId, g.finished_at AS finishedAt,
  g.record ->> '$.whiteName' AS whiteName, g.record ->> '$.blackName' AS blackName,
  coalesce((SELECT player_id FROM game_players WHERE game_id = g.id AND color = 'white'), '') AS whiteId,
  coalesce((SELECT player_id FROM game_players WHERE game_id = g.id AND color = 'black'), '') AS blackId,
  g.record ->> '$.matchLength' AS matchLength, g.record ->> '$.winner' AS winner, g.record ->> '$.winType' AS winType,
  g.record ->> '$.points' AS points, json_array_length(g.record, '$.events') AS events`;

const LIST_LIMIT = 50;
/** For each time the button is pressed, so that the note about it stays small. */
export const RENAME_LIMIT = 500;

export async function latestGames(database: D1Database, limit: number): Promise<GameRow[]> {
  const games = database.prepare(`SELECT ${COLUMNS} FROM games g ORDER BY g.finished_at DESC LIMIT ?`);
  return (await games.bind(limit).all<GameRow>()).results;
}

/** Days are counted from 1970, in UTC. Days without games are left out. */
export async function gamesPerDay(database: D1Database, sinceDay: number): Promise<{ day: number; games: number }[]> {
  const days = database.prepare(
    "SELECT finished_at / 86400 AS day, count(*) AS games FROM games WHERE finished_at >= ? GROUP BY day ORDER BY day",
  );
  return (await days.bind(sinceDay * 86400).all<{ day: number; games: number }>()).results;
}

export async function gamesOfPlayer(database: D1Database, playerId: string): Promise<{ total: number; games: GameRow[] }> {
  const total = await database
    .prepare("SELECT count(*) AS total FROM game_players WHERE player_id = ?")
    .bind(playerId)
    .first<number>("total");
  const games = database.prepare(
    `SELECT ${COLUMNS} FROM game_players p JOIN games g ON g.id = p.game_id
     WHERE p.player_id = ? ORDER BY p.finished_at DESC LIMIT ${LIST_LIMIT}`,
  );
  return { total: total ?? 0, games: (await games.bind(playerId).all<GameRow>()).results };
}

/** Reads through all games. That is fine for some hundred thousand; after that, names need a table of their own. */
export async function gamesWithName(database: D1Database, text: string): Promise<GameRow[]> {
  const games = database.prepare(
    `SELECT ${COLUMNS} FROM games g
     WHERE instr(lower(g.record ->> '$.whiteName'), lower(?1)) OR instr(lower(g.record ->> '$.blackName'), lower(?1))
     ORDER BY g.finished_at DESC LIMIT ${LIST_LIMIT}`,
  );
  return (await games.bind(text).all<GameRow>()).results;
}

export type Whose = { matchId: string } | { playerId: string };

/** Changes a name in one match's stored games, or in one player's. Returns the changed seats, as "<game>/<color>". */
export async function replaceStoredName(database: D1Database, whose: Whose, from: string, to: string): Promise<string[]> {
  const isMatch = "matchId" in whose;
  const find = (color: "white" | "black") =>
    database
      .prepare(
        isMatch
          ? `SELECT id FROM games WHERE match_id = ?1 AND record ->> '$.${color}Name' = ?2 LIMIT ${RENAME_LIMIT}`
          : `SELECT g.id FROM game_players p JOIN games g ON g.id = p.game_id
             WHERE p.player_id = ?1 AND p.color = '${color}' AND g.record ->> '$.${color}Name' = ?2 LIMIT ${RENAME_LIMIT}`,
      )
      .bind(isMatch ? whose.matchId : whose.playerId, from);
  const change = (color: "white" | "black", ids: string[]) =>
    database
      .prepare(
        `UPDATE games SET record = json_set(record, '$.${color}Name', ?1)
         WHERE id IN (SELECT value FROM json_each(?2)) AND record ->> '$.${color}Name' = ?3`,
      )
      .bind(to, JSON.stringify(ids), from);

  const [white, black] = (await database.batch<{ id: string }>([find("white"), find("black")])).map(({ results }) => results.map(({ id }) => id));
  await database.batch([change("white", white), change("black", black)]);
  return [...white.map((id) => `${id}/white`), ...black.map((id) => `${id}/black`)];
}
