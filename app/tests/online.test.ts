import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { createAppServer } from "../../server/src/index";
import type { GameAction, MatchLength, MatchSummary, PlayerColor, PlayerCredentials, SerializedBoardState, ServerMessage } from "../../server/src/protocol";
import { MatchRoom } from "../../server/src/room";
import { BackgammonGame } from "../../server/src/rules";
import { formatTime, MatchClock } from "../src/online/clock";
import { findSeed, seedFor } from "../src/online/dice-notes";
import { newsBetween } from "../src/online/news-between";
import { readLink } from "../src/online/links";
import { type FoundOpponent, OpponentFinder } from "../src/online/finder";
import { searchNotes } from "../src/online/search-notes";
import { ServerGame } from "../src/online/server-game";

/** Numbers that look random but are the same every time. */
function randomizer(seed: number): (below: number) => number {
  return (below) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * below);
  };
}

const essence = ({ points, whiteBar, blackBar, whiteOff, blackOff, turn, turnPhase }: SerializedBoardState) => ({ points, whiteBar, blackBar, whiteOff, blackOff, turn, turnPhase });

/** Two players at a real match, whose messages wait in line until they are delivered. */
class Table {
  readonly inbox: ServerMessage[][] = [[], []];
  private readonly outbox: [0 | 1, GameAction][] = [];
  readonly games: ServerGame[];
  readonly room: MatchRoom;
  constructor(random: (below: number) => number) {
    this.room = MatchRoom.create("ABCD2345", "Ann", 1, 0, { send: (to, message) => { if (to !== "watchers") this.inbox[to].push(structuredClone(message)); }, rollDie: () => random(6) + 1 });
    this.room.join("Bob", 0);
    this.games = (["white", "black"] as PlayerColor[]).map((color, seat) => new ServerGame(color, (action) => { this.outbox.push([seat as 0 | 1, action]); return true; }));
    this.room.connect(0, 0);
    this.room.connect(1, 0);
  }

  /** The server takes one action, or a player one message. Returns false when nothing was on its way. */
  deliver(random: (below: number) => number): boolean {
    const ways = [...(this.outbox.length ? [2] : []), ...[0, 1].filter((seat) => this.inbox[seat].length)];
    if (ways.length === 0) return false;
    const way = ways[random(ways.length)];
    if (way === 2) {
      const [seat, action] = this.outbox.shift()!;
      this.room.act(seat, action, 0);
      return true;
    }
    const message = this.inbox[way].shift()!;
    const game = this.games[way];
    if (message.type === "match_started") game.load(message.state, true);
    else if (message.type === "state_update") game.update(message.state, message.lastEvent, message.move);
    else if (message.type === "game_over") game.finish(message.state);
    return true;
  }

  settle(random: (below: number) => number): void {
    while (this.deliver(random));
  }
}

test.each([1, 2, 3, 4, 5, 6])("moves show at once, and both players end up where the server is (%i)", (seed) => {
  const random = randomizer(seed);
  const table = new Table(random);
  table.settle(random);
  for (let turn = 0; turn < 1000; turn++) {
    const mine = table.games.find((game) => game.isMyTurn)!;
    if (mine.game.turnPhase === "game_over") break;
    if (mine.game.turnPhase === "roll") {
      table.room.act(mine.me === "white" ? 0 : 1, { type: "roll_dice" }, 0);
      table.settle(random);
      continue;
    }
    let undos = 2;
    while (mine.game.turnPhase === "move" && mine.game.getLegalMoves().length > 0) {
      const moves = mine.game.getLegalMoves();
      const before = mine.moves.length;
      mine.play([moves[random(moves.length)]]);
      expect(mine.moves.length).toBe(before + 1);
      // Some answers come in between, and some only later.
      for (let i = random(3); i > 0; i--) table.deliver(random);
      if (undos > 0 && mine.canUndo && random(3) === 0) {
        undos--;
        const count = mine.moves.length;
        mine.undo();
        expect(mine.moves.length).toBe(count - 1);
      }
    }
    if (mine.game.turnPhase === "move") {
      mine.endTurn();
      expect(mine.isMyTurn).toBe(false);
    }
    table.settle(random);
    const [ann, bob] = table.games.map((game) => essence(game.game.serialize()));
    expect(ann).toEqual(bob);
    expect(ann).toEqual(essence(table.room.describeToWatcher(0)[0].type === "watching" ? (table.room.describeToWatcher(0)[0] as { state: SerializedBoardState }).state : ann as SerializedBoardState));
  }
  expect(table.games.map((game) => game.game.turnPhase)).toEqual(["game_over", "game_over"]);
});

const rolled = (dice: [number, number]): SerializedBoardState => {
  const game = new BackgammonGame(undefined, true);
  game.loadState({ turn: "white", dice, remainingDice: dice, turnPhase: "move" });
  return game.serialize();
};

test("what the server says counts when it refuses a move", () => {
  const game = new ServerGame("white", () => true);
  game.load(rolled([3, 1]), true);
  const before = essence(game.game.serialize());
  game.play([game.game.getLegalMoves()[0]]);
  expect(essence(game.game.serialize())).not.toEqual(before);
  game.correct();
  expect(essence(game.game.serialize())).toEqual(before);
});

test("without a connection nothing moves, and after coming back mid-turn the whole turn can be taken back", () => {
  const sent: GameAction[] = [];
  let isConnected = false;
  const game = new ServerGame("white", (action) => { if (isConnected) sent.push(action); return isConnected; });
  game.load(rolled([3, 1]), true);
  const start = game.game.serialize();
  game.play([game.game.getLegalMoves()[0]]);
  expect([game.moves, essence(game.game.serialize())]).toEqual([[], essence(start)]);
  isConnected = true;
  game.play([game.game.getLegalMoves()[0]]);
  game.load(game.game.serialize());
  expect([game.moves.length, game.canUndo]).toEqual([0, true]);
  game.undo();
  expect(sent.at(-1)).toEqual({ type: "undo_turn" });
  game.update(start, "white_undid_turn");
  expect([essence(game.game.serialize()), game.canUndo]).toEqual([essence(start), false]);
});

test("the opponent's moves are remembered with what they hit", () => {
  const game = new ServerGame("black", () => true);
  const state = { ...rolled([3, 1]), points: Array.from({ length: 24 }, (_, i) => (i === 0 ? 15 : i === 3 ? -1 : i === 20 ? -14 : 0)) };
  game.load(state, true);
  const after = { ...state, blackBar: 1, points: state.points.map((n, i) => (i === 0 ? 14 : i === 3 ? 1 : n)), remainingDice: [1] };
  game.update(after, "white_moved", { from: 0, to: 3 });
  expect(game.moves).toEqual([{ from: 0, to: 3, hits: true }]);
  game.update({ ...after, turn: "black", turnPhase: "roll" }, "white_ended_turn");
  expect([game.moves, game.lastTurn]).toEqual([[], { player: "white", moves: [{ from: 0, to: 3, hits: true }] }]);
});

test("the clock uses up the free time of a turn first", () => {
  const clock = new MatchClock({ running: "white", freeMs: 12_000, whiteBankMs: 30_000, blackBankMs: 60_000 }, 1000);
  expect([clock.freeOf("white", 6000), clock.bankOf("white", 6000)]).toEqual([7000, 30_000]);
  expect([clock.freeOf("white", 23_000), clock.bankOf("white", 23_000), clock.bankOf("black", 23_000)]).toEqual([0, 20_000, 60_000]);
  expect([clock.isShort("white", 22_000), clock.isShort("white", 23_000), clock.isShort("black", 90_000)]).toEqual([false, true, false]);
  expect([clock.bankOf("white", 99_000), clock.nextGameIn(0), clock.startsWithin(0)]).toEqual([0, null, null]);
  expect([formatTime(61_001), formatTime(1), formatTime(0)]).toEqual(["1:02", "0:01", "0:00"]);
});

test("a device keeps its number for the same dice, and forgets the oldest", () => {
  const values = new Map<string, string>();
  const store = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value) };
  const first = seedFor("a", store);
  expect(first).toMatch(/^[0-9a-f]{32}$/);
  expect([seedFor("a", store), findSeed("a", store), findSeed("b", store)]).toEqual([first, first, null]);
  for (let i = 0; i < 60; i++) seedFor(`hash${i}`, store);
  expect([findSeed("a", store), findSeed("hash0", store) !== null]).toEqual([null, true]);
});

test("links lead to a match or to one of its games", () => {
  expect(readLink("/j/abcd2345")).toEqual({ code: "ABCD2345", number: 0 });
  expect(readLink("/j/ABCD2345/12")).toEqual({ code: "ABCD2345", number: 12 });
  expect(readLink("/j/ABC234/")).toEqual({ code: "ABC234", number: 0 });
  for (const path of ["/board", "/", "/j/", "/j/short", "/j/ABCD2345/x", "/j/%E0%A4%A"]) expect(readLink(path)).toBeNull();
});

test("only news from other matches is told", () => {
  const match = (roomCode: string, status: MatchSummary["status"], isYourTurn = false) => ({ roomCode, status, isYourTurn }) as MatchSummary;
  const before = [match("A", "waiting"), match("B", "playing"), match("C", "playing"), match("D", "playing", true)];
  const after = [match("A", "playing", true), match("B", "playing", true), match("C", "playing", true), match("D", "playing", true), match("E", "playing", true)];
  const { joined, yourTurn } = newsBetween(before, after, "C");
  expect([joined, yourTurn].map((list) => list.map(({ roomCode }) => roomCode))).toEqual([["A"], ["B"]]);
});

describe("finding an opponent", () => {
  const { server } = createAppServer();
  let address = "";
  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    address = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => { server.closeAllConnections?.(); server.close(); });

  const newPlayer = async () => (await fetch(`http://${address}/api/players`, { method: "POST", body: "{}", headers: { "Content-Type": "application/json" } })).json() as Promise<PlayerCredentials>;
  const look = (player: PlayerCredentials, name: string, lengths: MatchLength[], path = "queue") => {
    let finder: OpponentFinder;
    const result = new Promise<FoundOpponent | string>((resolve) => {
      finder = new OpponentFinder(`ws://${address}/ws/${path}`, { player, name, lengths, since: Date.now() }, { found: resolve, fail: resolve });
    });
    return { result, drop: () => (finder as unknown as { socket: WebSocket }).socket.close() };
  };

  test("two strangers get the same match, also after one lost the connection", async () => {
    const ann = look(await newPlayer(), "Ann", [3, 5]);
    await new Promise((resolve) => setTimeout(resolve, 300));
    ann.drop();
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const bob = look(await newPlayer(), "Bob", [5, 7]);
    const [a, b] = (await Promise.all([ann.result, bob.result])) as FoundOpponent[];
    expect([a.opponentName, b.opponentName, a.matchLength, a.roomCode]).toEqual(["Bob", "Ann", 5, b.roomCode]);
    expect(a.seatToken).not.toBe(b.seatToken);
  });

  test("a search that the server refuses ends with its reason", async () => {
    expect(await look({ playerId: "nobody", secret: "x" }, "Eve", [3]).result).toMatch(/know/);
  });
});

test("a search goes on from page to page, and after an opponent who wasn't there", () => {
  const values = new Map<string, string>();
  vi.stubGlobal("sessionStorage", { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value), removeItem: (key: string) => void values.delete(key) });
  searchNotes.save({ lengths: [3, 5], since: 1000, seenAt: 50_000 });
  expect(searchNotes.load(100_000)?.since).toBe(1000);
  expect(searchNotes.load(200_000)).toBeNull();
  searchNotes.found("ABCD2345", 61_000);
  expect(searchNotes.load(61_000)).toBeNull();
  expect(searchNotes.goOn("ABCD2345", "Nobody came", 90_000)).toBe(true);
  expect(searchNotes.load(90_000)).toEqual({ lengths: [3, 5], since: 30_000, seenAt: 90_000, news: "Nobody came" });
  expect(searchNotes.goOn("ABCD2345", "Nobody came")).toBe(false);
  vi.unstubAllGlobals();
});
