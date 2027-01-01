import { beforeEach, describe, expect, it } from "vitest";
import { ClientMessage, MatchLength, parseClientMessage, parseMatchLength, parsePlayerName, PROTOCOL_VERSION, ServerMessage } from "../src/protocol.js";
import { EventType } from "../src/record.js";
import { reportOn } from "../src/report.js";
import { CLOSED_MEMORY_MS, IDLE_LIMIT_MS, INVITE_LIMIT_MS, type KeptGame, MatchRoom, Place, SavedRoom } from "../src/room.js";
import { Connection, MAX_WATCHERS, receive, release } from "../src/table.js";

class Client implements Connection {
  public place: Connection["place"] = null;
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
    release(this.host.room, this.host.clients, this);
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
  public readonly games: KeptGame[] = [];
  public room: MatchRoom;

  constructor(length: MatchLength = 3) {
    this.room = MatchRoom.create("ABC234", "Ann", length, this.now, this.options);
  }

  private get options() {
    return {
      send: (to: Place, message: ServerMessage) => {
        for (const client of this.clients) if (client.place === to) client.send(message);
      },
      keepGame: (game: KeptGame) => void this.games.push(game),
    };
  }

  public join(name: string): string {
    return this.room.join(name, this.now).seatToken;
  }

  public reload(): void {
    this.restore(JSON.parse(JSON.stringify(this.room.save())));
  }

  public restore(saved: SavedRoom): void {
    this.room = MatchRoom.restore(saved, this.options);
  }

  public connect(seatToken: string): Client {
    return this.open({ type: "hello", protocol: PROTOCOL_VERSION, seatToken });
  }

  public watch(): Client {
    return this.open({ type: "watch", protocol: PROTOCOL_VERSION });
  }

  private open(greeting: ClientMessage): Client {
    const client = new Client(this);
    this.clients.add(client);
    client.say(greeting);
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
  it("waits for a friend, and starts when they join", () => {
    const host = new TestHost(5);
    const ann = host.connect(host.room.hostGrant().seatToken);
    expect(ann.last("waiting")).toEqual({ type: "waiting", roomCode: "ABC234", matchLength: 5 });
    expect(host.room.info()).toEqual({ roomCode: "ABC234", hostName: "Ann", matchLength: 5, isOpen: true, guestName: "" });

    const bob = host.connect(host.join("Bob"));
    expect(ann.last("match_started")).toMatchObject({ playerColor: "white", opponentName: "Bob", match: { length: 5 } });
    expect(bob.last("match_started")).toMatchObject({ playerColor: "black", opponentName: "Ann", opponentIsHere: true });
    expect(ann.last("opponent_presence").isHere).toBe(true);
    expect(() => host.join("Cy")).toThrow(/already has two players/);
  });

  it("starts without its creator, who sees the start when they return", () => {
    const host = new TestHost();
    const { seatToken } = host.room.hostGrant();
    host.connect(seatToken).drop();
    host.wait(INVITE_LIMIT_MS / 2);

    const bob = host.connect(host.join("Bob"));
    expect(bob.last("match_started")).toMatchObject({ opponentName: "Ann", opponentIsHere: false });
    const ann = host.connect(seatToken);
    expect(ann.types()).toEqual(["match_started"]);
    ann.drop();
    expect(host.connect(seatToken).types()).toEqual(["match_resumed"]);
  });

  it("can be cancelled by its creator", () => {
    const host = new TestHost();
    const { seatToken } = host.room.hostGrant();
    host.connect(seatToken).say({ type: "leave_match" });
    expect(() => host.room.info()).toThrow(/no longer open/);
    expect(() => host.join("Bob")).toThrow(/no longer open/);
    expect(host.room.summary(seatToken)).toBeNull();
  });

  it("closes after a day, and is forgotten later", () => {
    const host = new TestHost();
    const { seatToken } = host.room.hostGrant();
    expect(host.room.summary(seatToken)).toMatchObject({ status: "waiting", opponentName: "", isYourTurn: false });
    expect(host.wait(INVITE_LIMIT_MS)).toBe(true);
    expect(() => host.room.info()).toThrow(/no longer open/);
    expect(host.room.summary(seatToken)).toBeNull();
    expect(host.wait(CLOSED_MEMORY_MS)).toBe(false);
  });
});

describe("a match", () => {
  let host: TestHost;
  let tokens: Map<Client, string>;
  let ann: Client;
  let bob: Client;

  beforeEach(() => {
    host = new TestHost();
    const [a, b] = [host.room.hostGrant().seatToken, host.join("Bob")];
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

  it("waits for players who are away, and takes them back to the same position", () => {
    bob.drop();
    expect(ann.last("opponent_presence").isHere).toBe(false);
    ann.drop();
    expect(host.wait(IDLE_LIMIT_MS - 1000)).toBe(true);

    const returning = comeBack(bob);
    const { state, match } = ann.last("match_started");
    expect(returning.last("match_resumed")).toMatchObject({ playerColor: "black", opponentIsHere: false, state, match });
    returning.say({ type: "resign" });
    // Every action starts the wait over.
    expect(host.wait(IDLE_LIMIT_MS - 1000)).toBe(true);
    expect(comeBack(ann).last("game_over").winner).toBe("white");
  });

  it("ends when it stands still for too long", () => {
    host.wait(IDLE_LIMIT_MS);
    expect(ann.last("match_closed").opponentLeft).toBe(false);
    expect(comeBack(bob).last("error").code).toBe("REJOIN_FAILED");
    expect(host.room.summary(tokens.get(ann)!)).toMatchObject({ status: "closed", opponentLeft: false });
  });

  it("is lost by a player who leaves on purpose", () => {
    const watcher = host.watch();
    bob.say({ type: "leave_match" });
    for (const client of [ann, watcher]) expect(client.last("match_closed")).toEqual({ type: "match_closed", opponentLeft: true, winner: "white" });
    expect(bob.types()).not.toContain("match_closed");
    expect(host.room.isClosed).toBe(true);
    expect(host.room.summary(tokens.get(bob)!)).toBeNull();
    expect(host.room.summary(tokens.get(ann)!)).toMatchObject({ status: "closed", opponentLeft: true, youWon: true, opponentName: "Bob" });
    expect(comeBack(ann).last("error").message).toBe("Bob left the match, so you win it.");
    expect(comeBack(bob).last("error").message).toBe("That match has ended.");

    expect(host.games).toHaveLength(1);
    expect(host.games[0].record).toMatchObject({ winner: 0, winType: 1, points: 3, endedBy: "left" });
    expect(host.games[0].record.events.at(-1)).toMatchObject({ type: EventType.resign, player: 1 });
  });

  it("is also lost by leaving between two games, with a record that says so", () => {
    bob.say({ type: "resign" });
    ann.say({ type: "leave_match" });
    expect(bob.last("match_closed").winner).toBe("black");
    expect(host.games[1].record).toMatchObject({ gameNumber: 2, whiteScore: 1, blackScore: 0, winner: 1, points: 3, endedBy: "left" });
    expect(host.games[1].record.events.map((event) => event.type)).toEqual([EventType.roll, EventType.resign]);
    expect(host.games[0].record).not.toHaveProperty("endedBy");
  });

  it("can't be lost once it's over, by losing the connection, or by standing still", () => {
    for (let game = 0; game < 3; game++) {
      bob.say({ type: "resign" });
      if (game < 2) for (const player of [ann, bob]) player.say({ type: "next_game" });
    }
    ann.say({ type: "leave_match" });
    expect(bob.last("match_closed")).toEqual({ type: "match_closed", opponentLeft: true });
    expect(host.room.summary(tokens.get(bob)!)).toBeNull();
    expect(host.games).toHaveLength(3);

    const other = new TestHost();
    const [a, b] = [other.room.hostGrant().seatToken, other.join("Bob")];
    other.connect(a).drop();
    other.connect(b).drop();
    other.wait(IDLE_LIMIT_MS);
    expect(other.room.summary(a)).toMatchObject({ status: "closed", opponentLeft: false, youWon: false });
    expect(other.games).toEqual([]);
  });

  it("costs nothing to leave while the other player has never been there", () => {
    const early = new TestHost();
    const { seatToken } = early.room.hostGrant();
    const guest = early.connect(early.join("Bob"));
    expect(guest.last("match_started").bothArrived).toBe(false);
    guest.say({ type: "leave_match" });
    expect(early.games).toEqual([]);
    expect(early.room.summary(seatToken)).toMatchObject({ status: "closed", opponentLeft: true, youWon: false });
    expect(early.connect(seatToken).last("error").message).toBe("That match has ended.");
  });

  it("counts from when both have been there, also for matches from before that was noted", () => {
    const old = host.room.save();
    expect(old.bothArrived).toBe(true);
    delete old.bothArrived;
    host.restore(structuredClone(old));
    expect(host.room.save().bothArrived).toBe(true);
    host.restore({ ...structuredClone(old), seats: [{ ...old.seats[0], sawStart: false }, old.seats[1]] });
    expect(host.room.save().bothArrived).toBe(false);
    // A later game that one of them hasn't seen yet
    host.restore({ ...structuredClone(old), recorded: 1, seats: [{ ...old.seats[0], sawStart: false }, old.seats[1]] });
    expect(host.room.save().bothArrived).toBe(true);
  });

  it("tells each player's list whose turn it is, and the score from their side", () => {
    const summaries = () => [ann, bob].map((player) => host.room.summary(tokens.get(player)!)!);
    const mover = ann.last("match_started").state.turn === "white" ? 0 : 1;
    expect(summaries()[mover]).toMatchObject({ status: "playing", isYourTurn: true, opponentIsHere: true });
    expect(summaries()[1 - mover].isYourTurn).toBe(false);

    bob.say({ type: "resign" });
    expect(summaries()).toMatchObject([
      { yourScore: 1, opponentScore: 0, isYourTurn: true },
      { yourScore: 0, opponentScore: 1, isYourTurn: true },
    ]);
    ann.say({ type: "next_game" });
    expect(summaries().map((s) => s.isYourTurn)).toEqual([false, true]);
    bob.say({ type: "next_game" });

    for (let game = 0; game < 2; game++) {
      bob.say({ type: "resign" });
      for (const player of [ann, bob]) player.say({ type: "next_game" });
    }
    expect(summaries()).toMatchObject([
      { status: "finished", isYourTurn: false, yourScore: 3 },
      { status: "finished", isYourTurn: false, opponentScore: 3 },
    ]);
    expect(host.room.summary("guess")).toBeNull();
  });

  it("keeps every finished game with its moves, leaving out the ones taken back", () => {
    const { state } = ann.last("match_started");
    const mover = state.turn === "white" ? ann : bob;
    const play = () => mover.say({ type: "make_move", from: state.legalMoves[0].from, to: state.legalMoves[0].to });
    play();
    mover.say({ type: "undo_turn" });
    play();
    host.now += 60_000;
    bob.say({ type: "resign" });
    expect(host.games[0].record).toMatchObject({
      whiteName: "Ann",
      blackName: "Bob",
      matchLength: 3,
      whiteScore: 0,
      gameNumber: 1,
      winner: 0,
      points: 1,
      finishedAt: Math.floor(host.now / 1000),
    });
    expect(host.games[0].record.events.map((event) => event.type)).toEqual([EventType.roll, EventType.move, EventType.resign]);

    for (const player of [ann, bob]) player.say({ type: "next_game" });
    bob.say({ type: "resign" });
    expect(host.games[1].record).toMatchObject({ whiteScore: 1, gameNumber: 2 });
  });

  it("knows whose games they are, also after a rematch has swapped the colors", () => {
    host.room.assign(tokens.get(ann)!, "ann-id");
    host.room.assign(tokens.get(bob)!, "bob-id");
    for (let game = 0; game < 4; game++) {
      bob.say({ type: "resign" });
      for (const player of [ann, bob]) player.say({ type: game === 2 ? "rematch" : "next_game" });
    }
    const colorsOfAnn = host.games.map(({ players }) => players.find(({ playerId }) => playerId === "ann-id")?.color);
    expect(colorsOfAnn).toEqual(["white", "white", "white", "black"]);
    expect(new Set(host.games.map(({ id }) => id)).size).toBe(4);
    expect(new Set(host.games.map(({ matchId }) => matchId)).size).toBe(1);
  });

  it("finishes a game that began before games were kept, and keeps the ones after it", () => {
    const old = host.room.save();
    delete old.game!.events;
    delete old.recorded;
    host.restore(old);
    bob.say({ type: "resign" });
    expect(ann.last("game_over").match.whiteScore).toBe(1);
    expect(host.games).toEqual([]);
    for (const player of [ann, bob]) player.say({ type: "next_game" });
    bob.say({ type: "resign" });
    expect(host.games).toHaveLength(1);
  });

  it("waits for the answer to a double from the player who has to give it", () => {
    // Two turns in, somebody is about to roll and may double.
    for (;;) {
      const state = (ann.messages.filter((m) => "state" in m).pop() as { state: { turn: string; turnPhase: string; legalMoves: { from: number; to: number }[] } }).state;
      const mover = state.turn === "white" ? ann : bob;
      if (state.turnPhase === "roll") {
        mover.say({ type: "offer_double" });
        const answers = host.room.summary(tokens.get(mover === ann ? bob : ann)!)!;
        expect(answers.isYourTurn).toBe(true);
        expect(host.room.summary(tokens.get(mover)!)!.isYourTurn).toBe(false);
        return;
      }
      if (state.legalMoves.length > 0) mover.say({ type: "make_move", from: state.legalMoves[0].from, to: state.legalMoves[0].to });
      else mover.say({ type: "end_turn" });
    }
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
    expect(ann.last("opponent_presence").isHere).toBe(true);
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
    expect(ann.last("match_started").opponentIsHere).toBe(false);
    expect(comeBack(bob).last("match_started")).toMatchObject({ playerColor: "white", opponentName: "Ann" });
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

describe("watching", () => {
  const start = (length: MatchLength = 3) => {
    const host = new TestHost(length);
    const ann = host.connect(host.room.hostGrant().seatToken);
    const bob = host.connect(host.join("Bob"));
    return { host, ann, bob };
  };

  it("shows the match to anyone with the code, and tells everyone how many there are", () => {
    const { host, ann, bob } = start();
    expect(host.room.info()).toMatchObject({ isOpen: false, hostName: "Ann", guestName: "Bob" });
    const cy = host.watch();
    expect(cy.last("watching")).toMatchObject({ whiteName: "Ann", blackName: "Bob", isNewGame: false, match: { length: 3 } });
    for (const client of [ann, bob, cy]) expect(client.last("watchers").count).toBe(1);
    const di = host.watch();
    expect(ann.last("watchers").count).toBe(2);

    // Someone who comes back is told too, and only if there's something to tell.
    bob.drop();
    expect(host.connect(host.room.save().seats[1]!.token).last("watchers").count).toBe(2);
    cy.drop();
    di.drop();
    expect(ann.last("watchers").count).toBe(0);
  });

  it("passes on what happens, but nothing that shows whose seat is whose", () => {
    const { host, ann, bob } = start();
    const cy = host.watch();
    const mover = ann.last("match_started").state.turn === "white" ? ann : bob;
    const { state } = mover.last("match_started");
    mover.say(state.legalMoves.length > 0 ? { type: "make_move", ...state.legalMoves[0] } : { type: "end_turn" });
    expect(cy.last("state_update")).toEqual(mover.last("state_update"));

    const tokens = host.room.save().seats.map((seat) => seat!.token);
    for (const token of tokens) expect(JSON.stringify(cy.messages)).not.toContain(token);
  });

  it("follows on to the next game and a rematch, with the colors swapped", () => {
    const { host, ann, bob } = start(1);
    const cy = host.watch();
    bob.say({ type: "resign" });
    expect(cy.last("game_over")).toMatchObject({ winner: "white" });
    expect(host.watch().types()).toEqual(["watching", "game_over", "watchers"]);
    ann.say({ type: "rematch" });
    bob.say({ type: "rematch" });
    expect(cy.last("watching")).toMatchObject({ whiteName: "Bob", blackName: "Ann", isNewGame: true });
    ann.say({ type: "leave_match" });
    expect(cy.last("match_closed").opponentLeft).toBe(true);
    expect(host.watch()).toMatchObject({ isClosed: true, place: null });
  });

  it("never lets a watcher do anything", () => {
    const { host, ann, bob } = start();
    const cy = host.watch();
    const before = JSON.stringify(host.room.save());
    for (const message of [
      { type: "roll_dice" }, { type: "resign" }, { type: "leave_match" }, { type: "end_turn" },
      { type: "hello", protocol: PROTOCOL_VERSION, seatToken: "x" },
    ] as ClientMessage[]) cy.say(message);
    expect(JSON.stringify(host.room.save())).toBe(before);
    expect(cy.types().filter((type) => type === "error")).toHaveLength(4);
    expect([ann.isClosed, bob.isClosed]).toEqual([false, false]);
  });

  it("needs a match that is on, a current version, and room", () => {
    const early = new TestHost();
    expect(early.watch().last("error").message).toMatch(/hasn't started/);

    const { host } = start();
    const old = new Client(host);
    old.say({ type: "watch", protocol: PROTOCOL_VERSION - 1 });
    expect(old.last("error").code).toBe("UPDATE_REQUIRED");
    for (let i = 0; i < MAX_WATCHERS; i++) host.watch();
    expect(host.watch()).toMatchObject({ isClosed: true, place: null });
  });
});

describe("the owner's dashboard", () => {
  it("sees how a match is going, but never what opens a seat", () => {
    const host = new TestHost();
    const annToken = host.room.hostGrant().seatToken;
    expect(reportOn(host.room.save())).toMatchObject({ code: "ABC234", status: "waiting", turn: null, players: [{ name: "Ann", isHere: false }] });

    const bobToken = host.join("Bob");
    host.room.assign(bobToken, "bob-id");
    host.connect(bobToken);
    const report = reportOn(host.room.save());
    expect(report).toMatchObject({ status: "playing", matchLength: 3, phase: expect.any(String), cube: 1, leftBy: "" });
    expect(report.players).toEqual([
      { name: "Ann", color: "white", score: 0, isHere: false, playerId: "" },
      { name: "Bob", color: "black", score: 0, isHere: true, playerId: "bob-id" },
    ]);
    for (const token of [annToken, bobToken]) expect(JSON.stringify(report)).not.toContain(token);
  });

  it("can close a match, which tells everyone there", () => {
    const host = new TestHost();
    const ann = host.connect(host.room.hostGrant().seatToken);
    const bobToken = host.join("Bob");
    const watcher = host.watch();
    host.room.end(host.now);
    host.room.end(host.now + 5_000);
    host.reload();
    for (const client of [ann, watcher]) expect(client.messages.filter((m) => m.type === "match_closed")).toEqual([{ type: "match_closed", opponentLeft: false }]);
    expect(reportOn(host.room.save())).toMatchObject({ status: "closed", leftBy: "", updatedAt: host.now / 1000 });
    expect(host.room.seatOf(bobToken)).toBeNull();
    expect(host.room.summary(bobToken)).toMatchObject({ status: "closed", opponentLeft: false });
  });

  it("can replace a name, in the match and in its next records", () => {
    const host = new TestHost(1);
    const ann = host.connect(host.room.hostGrant().seatToken);
    expect(host.room.replaceName("Ann", "Anna")).toBe(true);
    expect(ann.types()).toEqual(["waiting"]);

    const bob = host.connect(host.join("Rude"));
    const watcher = host.watch();
    expect(host.room.replaceName("rude", "Player")).toBe(false);
    expect(host.room.replaceName("Rude", "Player")).toBe(true);
    host.reload();
    expect(ann.last("match_resumed").opponentName).toBe("Player");
    expect(bob.last("match_resumed").opponentName).toBe("Anna");
    expect(watcher.last("watching")).toMatchObject({ whiteName: "Anna", blackName: "Player", isNewGame: false });

    bob.say({ type: "resign" });
    ann.say({ type: "resign" });
    expect(host.games[0].record).toMatchObject({ whiteName: "Anna", blackName: "Player" });
  });
});
