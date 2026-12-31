import { beforeEach, describe, expect, it } from "vitest";
import { ClientMessage, MatchLength, parseClientMessage, parseMatchLength, parsePlayerName, PROTOCOL_VERSION, ServerMessage } from "../src/protocol.js";
import { IDLE_LIMIT_MS, MatchRoom, SEAT_HOLD_MS } from "../src/room.js";
import { Connection, receive } from "../src/table.js";

class Client implements Connection {
  public seat: Connection["seat"] = null;
  public isClosed = false;
  public readonly messages: ServerMessage[] = [];

  constructor(private readonly host: TestHost) {}

  public send(message: ServerMessage): void {
    this.messages.push(structuredClone(message));
  }

  public close(): void {
    this.isClosed = true;
  }

  public say(message: ClientMessage): void {
    receive(this.host.room, this.host.clients, this, JSON.stringify(message), this.host.now);
    this.host.reload();
  }

  public drop(): void {
    this.host.clients.delete(this);
    if (this.seat !== null) this.host.room.disconnect(this.seat, this.host.now);
    this.host.reload();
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

/** Saves and restores the room after every step, so everything here also has to survive a restart. */
class TestHost {
  public now = 1_000_000;
  public readonly clients = new Set<Client>();
  public room: MatchRoom;

  constructor(length: MatchLength = 3) {
    this.room = MatchRoom.create("ABC234", "Ann", length, this.now, this.options);
  }

  private get options() {
    return {
      send: (seat: number, message: ServerMessage) => {
        for (const client of this.clients) if (client.seat === seat) client.send(message);
      },
    };
  }

  public reload(): void {
    this.room = MatchRoom.restore(JSON.parse(JSON.stringify(this.room.save())), this.options);
  }

  public connect(seatToken: string): Client {
    const client = new Client(this);
    this.clients.add(client);
    client.say({ type: "hello", protocol: PROTOCOL_VERSION, seatToken });
    return client;
  }

  /** Lets time pass the way a host does: by waking the room at its deadlines. Returns false once it's forgotten. */
  public wait(ms: number): boolean {
    const until = this.now + ms;
    while (this.room.nextDeadline <= until) {
      this.now = this.room.nextDeadline;
      if (!this.room.tick(this.now)) return false;
    }
    this.now = until;
    return true;
  }
}

describe("an invite", () => {
  it("waits for a friend, then starts once both are here", () => {
    const host = new TestHost(5);
    const ann = host.connect(host.room.hostGrant().seatToken);
    expect(ann.last("waiting")).toMatchObject({ roomCode: "ABC234", matchLength: 5, opponentName: "" });
    expect(host.room.info()).toEqual({ roomCode: "ABC234", hostName: "Ann", matchLength: 5, isOpen: true });

    const bob = host.connect(host.room.join("Bob").seatToken);
    expect(ann.last("match_started")).toMatchObject({ playerColor: "white", opponentName: "Bob", match: { length: 5 } });
    expect(bob.last("match_started")).toMatchObject({ playerColor: "black", opponentName: "Ann" });
    expect(() => host.room.join("Cy")).toThrow(/already has two players/);
  });

  it("stays open while its creator is away, and only starts when they return", () => {
    const host = new TestHost();
    const { seatToken } = host.room.hostGrant();
    host.connect(seatToken).drop();
    host.wait(IDLE_LIMIT_MS / 2);

    const bob = host.connect(host.room.join("Bob").seatToken);
    expect(bob.last("waiting").opponentName).toBe("Ann");
    const ann = host.connect(seatToken);
    expect(ann.types()).toEqual(["match_started"]);
    expect(bob.types()).toEqual(["waiting", "match_started"]);
  });

  it("frees the seat of a friend who leaves before the start", () => {
    const host = new TestHost();
    const { seatToken } = host.room.hostGrant();
    host.connect(seatToken).drop();
    const { seatToken: bobsToken } = host.room.join("Bob");
    host.connect(bobsToken).say({ type: "leave_match" });
    expect(host.room.info().isOpen).toBe(true);
    expect(host.connect(bobsToken).last("error").code).toBe("REJOIN_FAILED");
  });

  it("can be cancelled by its creator", () => {
    const host = new TestHost();
    const { seatToken } = host.room.hostGrant();
    host.connect(seatToken).say({ type: "leave_match" });
    expect(() => host.room.info()).toThrow(/no longer open/);
    expect(() => host.room.join("Bob")).toThrow(/no longer open/);
  });

  it("closes after a day, and is forgotten a day later", () => {
    const host = new TestHost();
    expect(host.wait(IDLE_LIMIT_MS)).toBe(true);
    expect(() => host.room.info()).toThrow(/no longer open/);
    expect(host.wait(IDLE_LIMIT_MS)).toBe(false);
  });
});

describe("a match", () => {
  let host: TestHost;
  let tokens: Map<Client, string>;
  let ann: Client;
  let bob: Client;

  beforeEach(() => {
    host = new TestHost();
    const [a, b] = [host.room.hostGrant().seatToken, host.room.join("Bob").seatToken];
    [ann, bob] = [host.connect(a), host.connect(b)];
    tokens = new Map([
      [ann, a],
      [bob, b],
    ]);
  });

  const comeBack = (player: Client) => host.connect(tokens.get(player)!);

  it("keeps score and colors between games, then swaps colors for a rematch", () => {
    bob.say({ type: "resign" });
    expect(ann.last("game_over").match).toMatchObject({ whiteScore: 1, blackScore: 0 });
    ann.say({ type: "rematch" });
    expect(ann.last("error").code).toBe("MATCH_IN_PROGRESS");

    ann.say({ type: "next_game" });
    ann.say({ type: "next_game" }); // Asking twice doesn't count as both players.
    expect(ann.last("match_started").match.gameNumber).toBe(1);
    bob.say({ type: "next_game" });
    expect(ann.last("match_started")).toMatchObject({
      playerColor: "white",
      match: { gameNumber: 2, whiteScore: 1 },
      state: { cubeEnabled: true },
    });

    bob.say({ type: "resign" });
    for (const player of [ann, bob]) player.say({ type: "next_game" });
    expect(ann.last("match_started")).toMatchObject({
      match: { gameNumber: 3, whiteScore: 2, isCrawfordGame: true },
      state: { cubeEnabled: false },
    });

    bob.say({ type: "resign" });
    ann.say({ type: "next_game" });
    expect(ann.last("error").code).toBe("MATCH_OVER");
    for (const player of [ann, bob]) player.say({ type: "rematch" });
    expect(ann.last("match_started")).toMatchObject({
      playerColor: "black",
      match: { length: 3, gameNumber: 1, whiteScore: 0, blackScore: 0 },
    });
  });

  it("tells both players which checker moved, and can undo it after a restart", () => {
    const { state } = ann.last("match_started");
    const mover = state.turn === "white" ? ann : bob;
    if (state.turnPhase === "roll") mover.say({ type: "roll_dice" });
    const before = state.turnPhase === "roll" ? ann.last("state_update").state : state;
    const { from, to } = before.legalMoves[0];
    mover.say({ type: "make_move", from, to });
    for (const client of [ann, bob]) {
      expect(client.last("state_update")).toMatchObject({ lastEvent: `${state.turn}_moved`, move: { from, to } });
    }

    mover.say({ type: "undo_turn" });
    expect(ann.last("state_update").move).toBeUndefined();
    expect(ann.last("state_update").state).toEqual(before);
  });

  it("refuses moves out of turn, and messages from people without a seat", () => {
    const waiting = ann.last("match_started").state.turn === "white" ? bob : ann;
    waiting.say({ type: "roll_dice" });
    expect(waiting.last("error").code).toBe("NOT_YOUR_TURN");

    const stranger = new Client(host);
    host.clients.add(stranger);
    stranger.say({ type: "resign" });
    expect(stranger.last("error").code).toBe("NOT_SEATED");
    expect(ann.types()).not.toContain("game_over");
  });

  it("brings a dropped player back to the same position, color and score", () => {
    bob.drop();
    expect(ann.last("opponent_connection_lost").secondsLeft).toBe(SEAT_HOLD_MS / 1000);
    host.wait(SEAT_HOLD_MS - 1000);

    const returning = comeBack(bob);
    const { state, match } = ann.last("match_started");
    expect(returning.last("match_resumed")).toMatchObject({ playerColor: "black", opponentName: "Ann", state, match });
    expect(ann.types()).toContain("opponent_reconnected");

    // The old deadline no longer applies, and the seat really works.
    host.wait(SEAT_HOLD_MS * 2);
    returning.say({ type: "resign" });
    expect(ann.last("game_over").winner).toBe("white");
  });

  it("ends when the player does not return in time", () => {
    bob.drop();
    host.wait(SEAT_HOLD_MS);
    expect(ann.types()).toContain("opponent_disconnected");
    expect(comeBack(bob).last("error").code).toBe("REJOIN_FAILED");
  });

  it("ends at once when a player leaves on purpose", () => {
    bob.say({ type: "leave_match" });
    expect(ann.types()).toContain("opponent_disconnected");
    expect(ann.types()).not.toContain("opponent_connection_lost");
    expect(bob.types()).not.toContain("opponent_disconnected");
    expect(host.room.isClosed).toBe(true);
  });

  it("only gives a seat to the holder of its token", () => {
    bob.drop();
    const stranger = host.connect("guess");
    expect(stranger.last("error").code).toBe("REJOIN_FAILED");
    expect(stranger.isClosed).toBe(true);
    for (const client of [ann, bob]) {
      for (const token of tokens.values()) expect(JSON.stringify(client.messages)).not.toContain(token);
    }
  });

  it("lets a returning player replace a connection that still looks alive", () => {
    const returning = comeBack(bob);
    expect(bob.last("error").code).toBe("SEAT_TAKEN_OVER");
    expect(bob.isClosed).toBe(true);

    bob.drop(); // The old connection closing late must not affect the new one.
    expect(ann.types()).not.toContain("opponent_connection_lost");
    returning.say({ type: "resign" });
    expect(ann.types()).toContain("game_over");
  });

  it("shows a result that was decided while the player was away", () => {
    bob.drop();
    ann.say({ type: "resign" });
    expect(comeBack(bob).last("game_over")).toMatchObject({ winner: "black", match: { blackScore: 1 } });
  });

  it("starts a rematch around a player who voted and then dropped", () => {
    for (let game = 0; game < 3; game++) {
      const again = game === 2 ? "rematch" : "next_game";
      bob.say({ type: "resign" });
      bob.say({ type: again });
      if (game === 2) bob.drop();
      ann.say({ type: again });
    }
    // Colors swapped for the rematch; the token still opens the same person's seat.
    expect(ann.types().slice(-2)).toEqual(["match_started", "opponent_connection_lost"]);
    expect(comeBack(bob).last("match_resumed")).toMatchObject({ playerColor: "white", opponentName: "Ann" });
  });
});

describe("reading what clients send", () => {
  it("accepts supported match lengths only", () => {
    expect(parseMatchLength(7)).toBe(7);
    for (const bad of [4, "5", undefined, null]) expect(parseMatchLength(bad)).toBeNull();
  });

  it("cleans up names", () => {
    expect(parsePlayerName("  Ann\n\u202e Lee ")).toBe("Ann Lee");
    expect(parsePlayerName("   ")).toBe("Player");
    expect(parsePlayerName("x".repeat(100))).toHaveLength(24);
  });

  it("asks an outdated game to update", () => {
    const host = new TestHost();
    const old = new Client(host);
    old.say({ type: "hello", protocol: PROTOCOL_VERSION - 1, seatToken: host.room.hostGrant().seatToken });
    expect(old.last("error").code).toBe("UPDATE_REQUIRED");
  });

  it("ignores messages it doesn't know", () => {
    expect(parseClientMessage('{"type":"quick_match"}')).toBeNull();
    expect(parseClientMessage('{"type":"hello","protocol":3}')).toBeNull();
  });
});
