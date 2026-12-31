import { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { createAppServer } from "../src/index.js";
import { ClientMessage, ServerMessage } from "../src/protocol.js";
import { RoomManager } from "../src/rooms.js";

const HOLD_MS = 90_000;

class FakeClient {
  public readonly messages: ServerMessage[] = [];
  public readonly close = vi.fn();
  public readonly socket = {
    readyState: WebSocket.OPEN,
    send: (raw: string) => this.messages.push(JSON.parse(raw)),
    close: this.close,
  } as unknown as WebSocket;

  constructor(private readonly rooms: RoomManager) {}

  public send(message: ClientMessage): void {
    this.rooms.handleMessage(this.socket, message);
  }

  public drop(): void {
    this.rooms.handleDisconnect(this.socket);
  }

  public types(): string[] {
    return this.messages.map((m) => m.type);
  }

  public last<T extends ServerMessage["type"]>(type: T): Extract<ServerMessage, { type: T }> {
    const found = this.messages.filter((m) => m.type === type).pop();
    if (!found) throw new Error(`No ${type} message received`);
    return found as Extract<ServerMessage, { type: T }>;
  }
}

describe("reconnecting", () => {
  let rooms: RoomManager;
  let white: FakeClient;
  let black: FakeClient;

  beforeEach(() => {
    vi.useFakeTimers();
    rooms = new RoomManager(HOLD_MS);
    white = new FakeClient(rooms);
    black = new FakeClient(rooms);
    white.send({ type: "create_room", playerName: "Ann", matchLength: 3 });
    black.send({ type: "join_room", playerName: "Bob", roomCode: white.last("room_created").roomCode });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function rejoinAs(player: FakeClient): FakeClient {
    const { roomCode, seatToken } = player.last("match_started");
    const returning = new FakeClient(rooms);
    returning.send({ type: "rejoin_match", roomCode, seatToken });
    return returning;
  }

  it("brings a dropped player back to the same position, color and score", () => {
    black.drop();
    expect(white.last("opponent_connection_lost").secondsLeft).toBe(90);

    vi.advanceTimersByTime(HOLD_MS - 1000);
    const returning = rejoinAs(black);
    const started = white.last("match_started");
    expect(returning.last("match_resumed")).toMatchObject({
      playerColor: "black",
      opponentName: "Ann",
      state: started.state,
      match: started.match,
    });
    expect(white.types()).toContain("opponent_reconnected");

    // The old deadline no longer applies, and the seat really works.
    vi.advanceTimersByTime(HOLD_MS * 2);
    expect(rooms.getRoomCount()).toBe(1);
    returning.send({ type: "resign" });
    expect(white.last("game_over").winner).toBe("white");
  });

  it("ends the match when the player does not return in time", () => {
    black.drop();
    vi.advanceTimersByTime(HOLD_MS);
    expect(white.types()).toContain("opponent_disconnected");
    expect(rooms.getRoomCount()).toBe(0);
    expect(rejoinAs(black).last("error").code).toBe("REJOIN_FAILED");
  });

  it("ends the match at once when a player leaves on purpose", () => {
    black.send({ type: "leave_match" });
    expect(white.types()).toContain("opponent_disconnected");
    expect(white.types()).not.toContain("opponent_connection_lost");
    expect(black.types()).not.toContain("opponent_disconnected");
    expect(rooms.getRoomCount()).toBe(0);
  });

  it("only gives a seat to the holder of its token", () => {
    black.drop();
    const { roomCode } = black.last("match_started");
    const stranger = new FakeClient(rooms);
    stranger.send({ type: "rejoin_match", roomCode, seatToken: "guess" });
    expect(stranger.last("error").code).toBe("REJOIN_FAILED");
    expect(white.last("match_started").seatToken).not.toBe(black.last("match_started").seatToken);
    // Tokens are never shown to the opponent.
    expect(JSON.stringify(white.messages)).not.toContain(black.last("match_started").seatToken);
  });

  it("lets a returning player replace a connection the server still thinks is alive", () => {
    const returning = rejoinAs(black);
    expect(black.last("error").code).toBe("SEAT_TAKEN_OVER");
    expect(black.close).toHaveBeenCalled();

    black.drop(); // The old connection closing late must not affect the new one.
    expect(white.types()).not.toContain("opponent_connection_lost");
    returning.send({ type: "resign" });
    expect(white.types()).toContain("game_over");
  });

  it("shows a result that was decided while the player was away", () => {
    black.drop();
    white.send({ type: "resign" });
    expect(rejoinAs(black).last("game_over")).toMatchObject({ winner: "black", match: { blackScore: 1 } });
  });

  it("starts the next game, or a rematch, around a player who voted and then dropped", () => {
    for (let game = 0; game < 3; game++) {
      black.send({ type: "resign" });
      const again = game === 2 ? "rematch" : "next_game";
      black.send({ type: again });
      if (game === 2) black.drop();
      white.send({ type: again });
    }
    // Colors swapped for the rematch; the token still opens the same person's seat.
    expect(white.messages.slice(-2).map((m) => m.type)).toEqual(["match_started", "opponent_connection_lost"]);
    expect(rejoinAs(black).last("match_resumed")).toMatchObject({ playerColor: "white", opponentName: "Ann" });
  });

  it("closes the room once both players are gone", () => {
    white.drop();
    black.drop();
    vi.advanceTimersByTime(HOLD_MS);
    expect(rooms.getRoomCount()).toBe(0);
  });
});

describe("a private room whose creator drops before anyone joins", () => {
  it("keeps the code working and lets the creator back in", () => {
    const rooms = new RoomManager();
    const [creator, friend, returning] = [1, 2, 3].map(() => new FakeClient(rooms));
    creator.send({ type: "create_room", playerName: "Ann", matchLength: 1 });
    const { roomCode, seatToken } = creator.last("room_created");

    creator.drop();
    const early = new FakeClient(rooms);
    early.send({ type: "rejoin_match", roomCode, seatToken });
    expect(early.last("room_created").roomCode).toBe(roomCode);
    early.drop();

    friend.send({ type: "join_room", playerName: "Bob", roomCode });
    expect(friend.types()).toEqual(["match_started", "opponent_connection_lost"]);
    returning.send({ type: "rejoin_match", roomCode, seatToken });
    expect(returning.last("match_resumed").opponentName).toBe("Bob");
    expect(friend.types()).toContain("opponent_reconnected");
  });
});

describe("heartbeat", () => {
  it("notices a connection that went silent, and leaves healthy ones alone", async () => {
    const { server, wss } = createAppServer(40);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const url = `ws://localhost:${(server.address() as AddressInfo).port}/ws`;
    const healthy = new WebSocket(url);
    const silent = new WebSocket(url, { autoPong: false });

    const closed = new Promise<void>((resolve) => silent.on("close", () => resolve()));
    await Promise.all([healthy, silent].map((ws) => new Promise((resolve) => ws.on("open", resolve))));
    await closed;
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(healthy.readyState).toBe(WebSocket.OPEN);

    healthy.terminate();
    wss.close();
    server.close();
  });
});
