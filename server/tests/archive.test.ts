import { describe, expect, it } from "vitest";
import { archiveGame, forgetPlayer, gameInMatch, gamesInMatch, listGames, readGame, readResults, readRolls } from "../../site/src/archive.js";
import { removeTestGame } from "../../site/src/release-tests.js";
import type { Directory } from "../src/api.js";
import { GameShelf } from "../src/history.js";
import { hashSecret } from "../src/players.js";
import { createRecord, gameEvent } from "../src/record.js";
import type { KeptGame } from "../src/room.js";
import { openDatabase } from "./database.js";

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

describe("the games of a match", () => {
  it("are there for its link, in order, and no others", async () => {
    const { database } = openDatabase();
    const shelf = new GameShelf();
    for (const number of [10, 2, 1]) {
      const game = { ...finishedGame(`ABCD2345:${number}`, number), matchId: "ABCD2345" };
      await archiveGame(database, game);
    }
    for (const number of [1, 2, 10]) shelf.add({ ...finishedGame(`ABCD2345:${number}`, number), matchId: "ABCD2345" });
    await archiveGame(database, finishedGame("m:1", 5));
    shelf.add(finishedGame("m:1", 5));

    const games = await gamesInMatch(database, "ABCD2345");
    expect(games.map(({ number }) => number)).toEqual([1, 2, 10]);
    expect(games[0].record).toMatchObject({ whiteName: "Ann", points: 2 });
    expect(games[0].record).not.toHaveProperty("events");
    expect(shelf.ofMatch("ABCD2345")).toEqual(games);
    expect(JSON.stringify(games)).not.toContain("ann-id");

    expect((await gameInMatch(database, "ABCD2345", 2))!.events).toHaveLength(1);
    expect(shelf.inMatch("ABCD2345", 2)).toEqual(await gameInMatch(database, "ABCD2345", 2));
    expect([await gameInMatch(database, "ABCD2345", 3), shelf.inMatch("ABCD2345", 3)]).toEqual([null, null]);
  });
});

describe("removing the game of a release's test", () => {
  const [ann, eve, secret] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  const directory = {
    seatsOf: async (_: string, hash: string) => (hash === (await hashSecret(secret)) ? [] : null),
  } as Partial<Directory> as Directory;

  async function remove({ key = "the key", keyHash = "", player = ann, playerSecret = secret, method = "DELETE" }) {
    const { sqlite, database } = openDatabase();
    for (const id of ["m:1", "m:2"]) await archiveGame(database, finishedGame(id, 5, ann));
    const headers = { Authorization: `Bearer ${player}.${playerSecret}`, ...(key && { "X-Release-Key": key }) };
    const response = await removeTestGame(new Request("https://x/api/games/m:1", { method, headers }), keyHash, directory, database);
    const ids = (sql: string) => sqlite.prepare(sql).all().map((row) => row.id);
    const games = ids("SELECT id FROM games ORDER BY id");
    expect(ids("SELECT DISTINCT game_id AS id FROM game_players ORDER BY id")).toEqual(games);
    return { status: response?.status ?? null, games };
  }

  it("takes out that game and no other", async () => {
    expect(await remove({ keyHash: await hashSecret("the key") })).toEqual({ status: 200, games: ["m:2"] });
  });

  it("does nothing without the key, for other players, or on a site without a key", async () => {
    const keyHash = await hashSecret("the key");
    const untouched = { status: null, games: ["m:1", "m:2"] };
    expect(await remove({ keyHash, key: "" })).toEqual(untouched);
    expect(await remove({ keyHash, key: "wrong" })).toEqual(untouched);
    expect(await remove({ keyHash, key: keyHash })).toEqual(untouched);
    expect(await remove({ keyHash: "" })).toEqual(untouched);
    expect(await remove({ keyHash: "", key: "" })).toEqual(untouched);
    expect(await remove({ keyHash, method: "GET" })).toEqual(untouched);
    expect(await remove({ keyHash, playerSecret: crypto.randomUUID() })).toEqual(untouched);
    expect(await remove({ keyHash, player: eve })).toEqual({ ...untouched, status: 200 });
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
      results: (player: string) => readResults(database, player),
      rolls: (player: string) => readRolls(database, player),
      forget: (player: string) => forgetPlayer(database, player),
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

  it("add up to a player's results, counting a match when it is decided", async () => {
    const games = open();
    expect(await games.results("ann-id")).toEqual({ games: 0, gamesWon: 0, matches: 0, matchesWon: 0 });
    const add = (id: string, changes: object, white?: string, black?: string) => {
      const game = finishedGame(id, 1, white, black);
      return games.add({ ...game, record: { ...game.record, ...changes } });
    };
    await add("a", {}); // White wins 2 points of 3.
    await add("b", { whiteScore: 2, winner: 1, points: 2 });
    await add("c", { whiteScore: 2, blackScore: 2, winner: 1, points: 1 });
    await add("d", { blackScore: 2, points: 4 }, "bob-id", "ann-id"); // The other way round
    await add("e", { whiteScore: 1 }, "ann-id", "eve-id");
    await add("f", { opponentDetail: "level 3", points: 3 }, "ann-id", "nobody"); // Against the computer, which doesn't count
    expect(await games.results("ann-id")).toEqual({ games: 5, gamesWon: 2, matches: 3, matchesWon: 1 });
    expect(await games.results("bob-id")).toEqual({ games: 4, gamesWon: 3, matches: 2, matchesWon: 2 });
    expect(await games.results("eve-id")).toEqual({ games: 1, gamesWon: 0, matches: 1, matchesWon: 0 });
  });

  it("add up to how a player's dice fell, whichever color they had", async () => {
    const games = open();
    const none = { faces: [0, 0, 0, 0, 0, 0], rolls: 0, doubles: 0 };
    expect(await games.rolls("ann-id")).toEqual({ games: 0, you: none, opponents: none });
    const add = (id: string, events: ReturnType<typeof gameEvent>[], white: string, black: string) => {
      const game = finishedGame(id, 1, white, black);
      return games.add({ ...game, record: { ...game.record, events } });
    };
    // In the opening roll each player has one die, the higher one whoever begins.
    await add("a", [gameEvent("roll", "black", 6, 2), gameEvent("move", "black", 5, 5, 1), gameEvent("roll", "white", 4, 4)], "ann-id", "bob-id");
    await add("b", [gameEvent("roll", "black", 3, 1), gameEvent("roll", "white", 5, 1), gameEvent("roll", "black", 5, 1), gameEvent("roll", "black", 5, 1)], "bob-id", "ann-id");
    await add("c", [gameEvent("roll", "white", 6, 5)], "eve-id", "cy-id");
    const ann = { faces: [2, 1, 1, 2, 2, 0], rolls: 3, doubles: 1 };
    const bob = { faces: [2, 0, 0, 0, 1, 1], rolls: 1, doubles: 0 };
    expect(await games.rolls("ann-id")).toEqual({ games: 2, you: ann, opponents: bob });
    expect(await games.rolls("bob-id")).toEqual({ games: 2, you: bob, opponents: ann });
  });

  it("stay for the opponent when a player is deleted, without that player's name", async () => {
    const games = open();
    await games.add(finishedGame("a", 1));
    await games.add(finishedGame("b", 2, "bob-id", "ann-id")); // Ann is called Bob here.
    await games.add(finishedGame("c", 3, "ann-id", "cy-id"));
    await games.add(finishedGame("d", 4, "eve-id", "cy-id")); // Another Ann
    await games.forget("ann-id");
    await games.forget("ann-id");

    expect(await games.list("ann-id", null, 9)).toEqual([]);
    expect(await games.get("ann-id", "a")).toBeNull();
    const names = async (player: string) => (await games.list(player, null, 9)).map(({ id, record }) => [id, record.whiteName, record.blackName]);
    expect(await names("bob-id")).toEqual([["b", "Ann", "Deleted player"], ["a", "Deleted player", "Bob"]]);
    expect(await names("cy-id")).toEqual([["d", "Ann", "Bob"], ["c", "Deleted player", "Bob"]]);

    const before = finishedGame("a", 1).record;
    expect((await games.get("bob-id", "a"))!.record).toEqual({ ...before, whiteName: "Deleted player" });
  });
});

it("drops the oldest games from a server's memory", () => {
  const shelf = new GameShelf(2);
  for (const id of ["a", "b", "c"]) shelf.add(finishedGame(id, 1));
  expect(shelf.list("ann-id", null, 9).map((game) => game.id)).toEqual(["c", "b"]);
});
