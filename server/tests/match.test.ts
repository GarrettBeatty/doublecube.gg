import { describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { Match } from "../src/match.js";
import { ClientMessage, parseClientMessage, ServerMessage } from "../src/protocol.js";
import { RoomManager } from "../src/rooms.js";
import { BackgammonGame } from "../src/rules.js";

describe("Match", () => {
  it("plays exactly one Crawford game, then brings the cube back", () => {
    const match = new Match(5);
    expect(match.isCubeInPlay).toBe(true);

    match.recordResult({ winner: "white", pointsAwarded: 4 });
    match.startNextGame();
    expect(match.isCrawfordGame).toBe(true);
    expect(match.isCubeInPlay).toBe(false);

    match.recordResult({ winner: "black", pointsAwarded: 1 });
    match.startNextGame();
    expect(match.isCrawfordGame).toBe(false);
    expect(match.isCubeInPlay).toBe(true);

    // Black reaching match point later does not trigger a second Crawford game.
    match.recordResult({ winner: "black", pointsAwarded: 3 });
    match.startNextGame();
    expect(match.isCrawfordGame).toBe(false);
  });

  it("caps the score at the match length and refuses to continue", () => {
    const match = new Match(3);
    match.recordResult({ winner: "black", pointsAwarded: 8 });
    expect(match.blackScore).toBe(3);
    expect(match.isOver).toBe(true);
    expect(() => match.startNextGame()).toThrow();
  });

  it("never uses the cube in a 1-point match", () => {
    expect(new Match(1).isCubeInPlay).toBe(false);
  });
});

describe("cube availability", () => {
  it("rejects doubles when the cube is not in play", () => {
    const game = new BackgammonGame(undefined, true, false);
    expect(() => game.offerDouble("white")).toThrow(/not in play/);
  });
});

describe("matchLength parsing", () => {
  const parse = (extra: object) =>
    parseClientMessage(JSON.stringify({ type: "quick_match", playerName: "A", ...extra }));

  it("defaults to 1, accepts supported lengths and rejects others", () => {
    expect(parse({})).toMatchObject({ matchLength: 1 });
    expect(parse({ matchLength: 7 })).toMatchObject({ matchLength: 7 });
    expect(parse({ matchLength: 4 })).toBeNull();
    expect(parse({ matchLength: "5" })).toBeNull();
  });
});

class FakeClient {
  public readonly messages: ServerMessage[] = [];
  public readonly socket = {
    readyState: WebSocket.OPEN,
    send: (raw: string) => this.messages.push(JSON.parse(raw)),
  } as unknown as WebSocket;

  constructor(private readonly rooms: RoomManager) {}

  public send(message: ClientMessage): void {
    this.rooms.handleMessage(this.socket, message);
  }

  public last<T extends ServerMessage["type"]>(type: T): Extract<ServerMessage, { type: T }> {
    const found = this.messages.filter((m) => m.type === type).pop();
    if (!found) throw new Error(`No ${type} message received`);
    return found as Extract<ServerMessage, { type: T }>;
  }
}

describe("RoomManager match flow", () => {
  it("only pairs quick-match players who want the same length", () => {
    const rooms = new RoomManager();
    const [a, b, c] = [1, 2, 3].map(() => new FakeClient(rooms));
    a.send({ type: "quick_match", playerName: "A", matchLength: 3 });
    b.send({ type: "quick_match", playerName: "B", matchLength: 5 });
    expect(rooms.getWaitingPlayerCount()).toBe(2);

    c.send({ type: "quick_match", playerName: "C", matchLength: 5 });
    expect(b.last("match_started")).toMatchObject({ opponentName: "C", match: { length: 5 } });
    expect(a.messages).toHaveLength(0);
  });

  it("keeps score and colors between games, then swaps colors for a rematch", () => {
    const rooms = new RoomManager();
    const a = new FakeClient(rooms);
    const b = new FakeClient(rooms);
    a.send({ type: "create_room", playerName: "A", matchLength: 3 });
    b.send({ type: "join_room", playerName: "B", roomCode: a.last("room_created").roomCode });

    // Game 1 and 2: Black resigns each time, taking White to 2 of 3.
    b.send({ type: "resign" });
    expect(a.last("game_over").match).toMatchObject({ whiteScore: 1, blackScore: 0 });

    a.send({ type: "rematch" });
    expect(a.last("error").code).toBe("MATCH_IN_PROGRESS");

    a.send({ type: "next_game" });
    expect(a.last("match_started").match.gameNumber).toBe(1);
    b.send({ type: "next_game" });
    expect(a.last("match_started")).toMatchObject({
      playerColor: "white",
      match: { gameNumber: 2, whiteScore: 1 },
      state: { cubeEnabled: true },
    });

    b.send({ type: "resign" });
    a.send({ type: "next_game" });
    b.send({ type: "next_game" });
    expect(a.last("match_started")).toMatchObject({
      match: { gameNumber: 3, whiteScore: 2, isCrawfordGame: true },
      state: { cubeEnabled: false },
    });

    b.send({ type: "resign" });
    a.send({ type: "next_game" });
    expect(a.last("error").code).toBe("MATCH_OVER");

    a.send({ type: "rematch" });
    b.send({ type: "rematch" });
    expect(a.last("match_started")).toMatchObject({
      playerColor: "black",
      match: { length: 3, gameNumber: 1, whiteScore: 0, blackScore: 0 },
    });
  });

  it("tells both players which checker moved", () => {
    const rooms = new RoomManager();
    const a = new FakeClient(rooms);
    const b = new FakeClient(rooms);
    a.send({ type: "create_room", playerName: "A", matchLength: 1 });
    b.send({ type: "join_room", playerName: "B", roomCode: a.last("room_created").roomCode });

    const { state } = a.last("match_started");
    const mover = state.turn === a.last("match_started").playerColor ? a : b;
    if (state.turnPhase === "roll") mover.send({ type: "roll_dice" });
    const latest = state.turnPhase === "roll" ? a.last("state_update").state : state;
    const { from, to } = latest.legalMoves[0];
    mover.send({ type: "make_move", from, to });

    for (const client of [a, b]) {
      expect(client.last("state_update")).toMatchObject({
        lastEvent: `${state.turn}_moved`,
        move: { from, to },
      });
    }

    mover.send({ type: "undo_turn" });
    expect(a.last("state_update").move).toBeUndefined();
  });
});
