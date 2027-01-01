import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { archiveGame } from "../../site/src/archive.js";
import { createRecord } from "../src/record.js";
import type { KeptGame } from "../src/room.js";

/** The little of Cloudflare's database that is used here, on top of the same SQLite. */
function openDatabase() {
  const sqlite = new DatabaseSync(":memory:");
  const folder = new URL("../../site/migrations/", import.meta.url);
  for (const file of readdirSync(folder).sort()) sqlite.exec(readFileSync(new URL(file, folder), "utf8"));
  const prepare = (sql: string) => ({ bind: (...values: (string | number)[]) => () => sqlite.prepare(sql).run(...values) });
  const batch = async (statements: (() => void)[]) => statements.forEach((run) => run());
  return { sqlite, database: { prepare, batch } as never };
}

describe("storing finished games", () => {
  it("stores a game once, however often it is tried", async () => {
    const { sqlite, database } = openDatabase();
    const match = { length: 3, whiteScore: 0, blackScore: 0, gameNumber: 1, isCrawfordGame: false, crawfordPlayed: false } as const;
    const names = { whiteName: "Ann", blackName: "Bob" };
    const game: KeptGame = {
      id: "m:1",
      matchId: "m",
      record: createRecord([], { winner: "white", winType: "gammon", pointsAwarded: 2 }, match, names, true, 5_000),
      players: [
        { color: "white", playerId: "ann" },
        { color: "black", playerId: "bob" },
      ],
    };
    await archiveGame(database, game);
    await archiveGame(database, game);
    await archiveGame(database, { ...game, id: "m:2", players: [] });

    const games = sqlite.prepare("SELECT * FROM games ORDER BY id").all();
    expect(games.map(({ id, match_id, finished_at }) => [id, match_id, finished_at])).toEqual([["m:1", "m", 5], ["m:2", "m", 5]]);
    expect(JSON.parse(games[0].record as string)).toEqual(game.record);
    expect(sqlite.prepare("SELECT game_id FROM game_players WHERE player_id = 'bob'").all()).toMatchObject([{ game_id: "m:1" }]);
  });
});
