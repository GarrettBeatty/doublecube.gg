import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { archiveGame, listGames, readGame } from "../../site/src/archive.js";
import { GameShelf } from "../src/history.js";
import { createRecord, gameEvent } from "../src/record.js";
import type { KeptGame } from "../src/room.js";

/** The little of Cloudflare's database that is used here, on top of the same SQLite. */
function openDatabase() {
  const sqlite = new DatabaseSync(":memory:");
  const folder = new URL("../../site/migrations/", import.meta.url);
  for (const file of readdirSync(folder).sort()) sqlite.exec(readFileSync(new URL(file, folder), "utf8"));
  const prepare = (sql: string) => ({
    bind: (...values: (string | number)[]) => ({
      run: () => sqlite.prepare(sql).run(...values),
      all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
      first: async () => sqlite.prepare(sql).get(...values) ?? null,
    }),
  });
  const batch = async (statements: { run: () => void }[]) => statements.forEach((statement) => statement.run());
  return { sqlite, database: { prepare, batch } as never };
}

function finishedGame(id: string, finishedAt: number, white = "ann-id", black = "bob-id"): KeptGame {
  const match = { length: 3, whiteScore: 0, blackScore: 0, gameNumber: 1, isCrawfordGame: false, crawfordPlayed: false } as const;
  const names = { whiteName: "Ann", blackName: "Bob" };
  const events = [gameEvent("roll", "white", 3, 1)];
  return {
    id,
    matchId: "m",
    record: createRecord(events, { winner: "white", winType: "gammon", pointsAwarded: 2 }, match, names, true, finishedAt * 1000),
    players: [
      { color: "white", playerId: white },
      { color: "black", playerId: black },
    ],
  };
}

describe("storing finished games", () => {
  it("stores a game once, however often it is tried", async () => {
    const { sqlite, database } = openDatabase();
    const game = finishedGame("m:1", 5);
    await archiveGame(database, game);
    await archiveGame(database, game);
    await archiveGame(database, { ...game, id: "m:2", players: [] });

    const games = sqlite.prepare("SELECT * FROM games ORDER BY id").all();
    expect(games.map(({ id, match_id, finished_at }) => [id, match_id, finished_at])).toEqual([["m:1", "m", 5], ["m:2", "m", 5]]);
    expect(JSON.parse(games[0].record as string)).toEqual(game.record);
    expect(sqlite.prepare("SELECT game_id FROM game_players WHERE player_id = 'bob-id'").all()).toMatchObject([{ game_id: "m:1" }]);
  });
});

/** Both places that keep finished games have to answer alike. */
const keepers = {
  "the database": () => {
    const { database } = openDatabase();
    return {
      add: (game: KeptGame) => archiveGame(database, game),
      list: (player: string, after: string | null, count: number) => listGames(database, player, after, count),
      get: (player: string, id: string) => readGame(database, player, id),
    };
  },
  "a server's memory": () => new GameShelf(),
};

describe.each(Object.entries(keepers))("finished games in %s", (_, open) => {
  it("are listed newest first and in parts, without skipping any that ended at the same time", async () => {
    const games = open();
    for (const [id, time] of [["a", 1], ["b", 2], ["c", 2], ["d", 2], ["e", 3]] as const) await games.add(finishedGame(id, time));
    const ids = async (after: string | null) => (await games.list("bob-id", after, 2)).map((game) => game.id);
    expect(await ids(null)).toEqual(["e", "d"]);
    expect(await ids("d")).toEqual(["c", "b"]);
    expect(await ids("b")).toEqual(["a"]);
    expect(await ids("a")).toEqual([]);
    expect(await ids("unknown")).toEqual([]);
  });

  it("are only given to those who played, and never say who the other one was", async () => {
    const games = open();
    const game = finishedGame("a", 1);
    await games.add(game);
    await games.add(finishedGame("b", 2, "eve-id"));

    const { events: _, ...listed } = game.record;
    expect(await games.list("ann-id", null, 9)).toEqual([{ id: "a", color: "white", record: listed }]);
    expect(await games.list("ann-id", "b", 9)).toEqual([]); // Someone else's game tells nothing, its time included.
    expect(await games.list("cy-id", null, 9)).toEqual([]);

    expect(await games.get("bob-id", "a")).toEqual({ id: "a", color: "black", record: game.record });
    expect(await games.get("eve-id", "a")).toBeNull();
    expect(await games.get("ann-id", "nothing")).toBeNull();
  });
});

it("drops the oldest games from a server's memory", () => {
  const shelf = new GameShelf(2);
  for (const id of ["a", "b", "c"]) shelf.add(finishedGame(id, 1));
  expect(shelf.list("ann-id", null, 9).map((game) => game.id)).toEqual(["c", "b"]);
});
