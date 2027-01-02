import { readFileSync } from "node:fs";
import { serialize } from "node:v8";
import { beforeEach, describe, expect, it } from "vitest";
import { BANK_PER_POINT_MS, FREE_MS } from "../src/clock.js";
import { CHAT_MAX_LENGTH, ClientMessage, ClockState, MatchLength, parseClientMessage, parseMatchLength, parsePlayerName, PROTOCOL_VERSION, ServerMessage } from "../src/protocol.js";
import { EventType } from "../src/record.js";
import { reportOn } from "../src/report.js";
import { CLOSED_MEMORY_MS, DICE_WAIT_MS, IDLE_LIMIT_MS, INVITE_LIMIT_MS, type KeptGame, MatchRoom, NEXT_GAME_MS, Place, SavedRoom, START_MS } from "../src/room.js";
import { BackgammonGame } from "../src/rules.js";
import { Connection, MAX_WATCHERS, receive, release } from "../src/table.js";

class Client implements Connection {
  public place: Connection["place"] = null;
  public chat: Connection["chat"];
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

  /** Loses a single game. The opponent accepts, if that needs an answer. */
  public resign(): void {
    this.say({ type: "resign", winType: "normal" });
    const offer = this.host.room.save().game?.state.resignOffer;
    if (offer) [...this.host.clients].find(({ place }) => place === (this.place === 0 ? 1 : 0))!.say({ type: "respond_resign", accept: true });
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

  constructor(length: MatchLength = 3, hasClock = false, isForStrangers = false) {
    this.room = MatchRoom.create("ABC234", "Ann", length, this.now, this.options, hasClock, isForStrangers);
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
    expect(ann.last("waiting")).toEqual({ type: "waiting", roomCode: "ABC234", matchLength: 5, nextDiceHash: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(host.room.info()).toEqual({ roomCode: "ABC234", hostName: "Ann", matchLength: 5, isOpen: true, guestName: "", hasClock: false, isOver: false, nextDiceHash: expect.any(String) });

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
    expect(host.room.summary(seatToken)).not.toHaveProperty("board");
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

  it("gives a friend the color that the host didn't pick", () => {
    const room = MatchRoom.create("ABCD2345", "Ann", 1, 0, { send: () => {} }, false, false, null, "black");
    room.join("Bob", 0);
    expect(room.save().seats.map((seat) => seat!.color)).toEqual(["black", "white"]);
  });

  it("keeps score and colors between games, then swaps colors for a rematch", () => {
    bob.resign();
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

    bob.resign();
    for (const player of [ann, bob]) player.say({ type: "next_game" });
    expect(ann.last("match_started")).toMatchObject({
      match: { gameNumber: 3, whiteScore: 2, isCrawfordGame: true },
      state: { cubeEnabled: false },
    });

    bob.resign();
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
    stranger.resign();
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
    returning.say({ type: "resign", winType: "backgammon" });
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
    expect(bob.last("match_closed")).toEqual({ type: "match_closed", opponentLeft: false, winner: "white" });
    expect(bob.isClosed).toBe(true);
    expect(host.room.isClosed).toBe(true);
    expect(host.room.summary(tokens.get(bob)!)).toBeNull();
    expect(host.room.summary(tokens.get(ann)!)).toMatchObject({ status: "closed", opponentLeft: true, endedBy: "left", youWon: true, opponentName: "Bob" });
    expect(comeBack(ann).last("error").message).toBe("Bob left the match, so you win it.");
    expect(comeBack(bob).last("error").message).toBe("That match has ended.");

    expect(host.games).toHaveLength(1);
    expect(host.games[0].record).toMatchObject({ winner: 0, winType: 1, points: 3, endedBy: "left" });
    expect(host.games[0].record.events.at(-1)).toMatchObject({ type: EventType.resign, player: 1 });
  });

  it("names the last game with moves in it, for both players to look at", () => {
    const messages: [unknown, ServerMessage][] = [];
    const room = MatchRoom.create("ABCD2345", "Ann", 3, 0, { send: (to, message) => messages.push([to, structuredClone(message)]) });
    room.join("Bob", 0);
    for (const seat of [0, 1] as const) room.connect(seat, 0);
    const turnOf = () => messages.flatMap(([, message]) => ("state" in message ? [message.state] : [])).at(-1)!;
    const { turn, turnPhase, legalMoves } = turnOf();
    const seat = messages.find(([, message]) => message.type === "match_started" && message.playerColor === turn)![0] as 0 | 1;
    expect(turnPhase).toBe("move");
    room.act(seat, { type: "make_move", from: legalMoves[0].from, to: legalMoves[0].to }, 0);
    const { points } = turnOf();
    expect(room.summary(room.hostGrant().seatToken)?.board).toMatchObject({ points, whiteBar: 0, blackBar: 0 });
    room.leave(1, 0);
    const closed = messages.filter(([, message]) => message.type === "match_closed");
    expect(closed).toMatchObject([[0, { opponentLeft: true, number: 1 }], [1, { opponentLeft: false, number: 1 }], ["watchers", { number: 1 }]]);
  });

  it("is also lost by leaving between two games, with a record that says so", () => {
    bob.resign();
    ann.say({ type: "leave_match" });
    expect(bob.last("match_closed").winner).toBe("black");
    expect(host.games[1].record).toMatchObject({ gameNumber: 2, whiteScore: 1, blackScore: 0, winner: 1, points: 3, endedBy: "left" });
    expect(host.games[1].record.events.map((event) => event.type)).toEqual([EventType.roll, EventType.resign]);
    expect(host.games[0].record).not.toHaveProperty("endedBy");
  });

  it("can't be lost once it's over, by losing the connection, or by standing still", () => {
    for (let game = 0; game < 3; game++) {
      bob.resign();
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

    bob.resign();
    expect(summaries()).toMatchObject([
      { yourScore: 1, opponentScore: 0, isYourTurn: true },
      { yourScore: 0, opponentScore: 1, isYourTurn: true },
    ]);
    ann.say({ type: "next_game" });
    expect(summaries().map((s) => s.isYourTurn)).toEqual([false, true]);
    bob.say({ type: "next_game" });

    for (let game = 0; game < 2; game++) {
      bob.resign();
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
    bob.resign();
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
    bob.resign();
    expect(host.games[1].record).toMatchObject({ whiteScore: 1, gameNumber: 2 });
  });

  it("knows whose games they are, also after a rematch has swapped the colors", () => {
    host.room.assign(tokens.get(ann)!, "ann-id");
    host.room.assign(tokens.get(bob)!, "bob-id");
    for (let game = 0; game < 4; game++) {
      bob.resign();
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
    bob.resign();
    expect(ann.last("game_over").match.whiteScore).toBe(1);
    expect(host.games).toEqual([]);
    for (const player of [ann, bob]) player.say({ type: "next_game" });
    bob.resign();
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
    returning.resign();
    expect(ann.types()).toContain("game_over");
  });

  it("shows a result that was decided while the player was away", () => {
    bob.drop();
    ann.say({ type: "resign", winType: "backgammon" });
    expect(comeBack(bob).last("game_over")).toMatchObject({ winner: "black", winType: "backgammon", match: { blackScore: 3 } });
  });

  it("goes on when an offer to resign is refused or taken back, and then asks for more", () => {
    const offer = (winType: "normal" | "gammon") => ann.say({ type: "resign", winType });
    const turn = ann.last("match_started").state.turn;
    offer("normal");
    expect(bob.last("state_update")).toMatchObject({ lastEvent: "white_offered_resignation", state: { resignOffer: { by: "white", winType: "normal" } } });
    expect([ann, bob].map((player) => host.room.summary(tokens.get(player)!)!.isYourTurn)).toEqual([false, true]);

    // Nothing else can happen before the answer, not even for the one whose turn it is.
    (turn === "white" ? ann : bob).say({ type: "undo_turn" });
    expect((turn === "white" ? ann : bob).last("error").code).toBe("RESIGN_PENDING");
    ann.say({ type: "respond_resign", accept: true });
    expect(ann.last("error").code).toBe("NOT_RESPONDER");

    // Somebody who comes back is asked again.
    bob.drop();
    bob = comeBack(bob);
    expect(bob.last("match_resumed").state.resignOffer).toEqual({ by: "white", winType: "normal" });
    bob.say({ type: "respond_resign", accept: false });
    expect(ann.last("state_update").lastEvent).toBe("black_refused_resignation");
    expect(ann.last("state_update").state.resignOffer).toBeUndefined();
    offer("normal");
    expect(ann.last("error").code).toBe("RESIGN_REFUSED");

    offer("gammon");
    bob.say({ type: "respond_resign", accept: true });
    expect(ann.last("game_over")).toMatchObject({ winner: "black", winType: "gammon", pointsAwarded: 2, match: { blackScore: 2 } });
    expect(host.games[0].record).toMatchObject({ winner: 1, points: 2 });
    expect(host.games[0].record.events.at(-1)).toMatchObject({ type: EventType.resign, player: 0, a: 2 });
  });

  it("lets a player take an offer to resign back", () => {
    ann.say({ type: "resign", winType: "normal" });
    ann.say({ type: "respond_resign", accept: false });
    expect(bob.last("state_update").lastEvent).toBe("white_withdrew_resignation");
    bob.say({ type: "respond_resign", accept: true });
    expect(bob.last("error").code).toBe("NO_RESIGN_OFFER");
    expect(bob.types()).not.toContain("game_over");
  });

  it("starts a rematch around a player who voted and then dropped", () => {
    for (let game = 0; game < 3; game++) {
      const again = game === 2 ? "rematch" : "next_game";
      bob.resign();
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

describe("the turn clock", () => {
  const BANK = 3 * BANK_PER_POINT_MS;
  let host: TestHost;
  let ann: Client;
  let bob: Client;
  let annToken: string;
  let bobToken: string;

  beforeEach(() => {
    host = new TestHost(3, true);
    annToken = host.room.hostGrant().seatToken;
    bobToken = host.join("Bob");
    [ann, bob] = [host.connect(annToken), host.connect(bobToken)];
  });

  const state = () => host.room.save().game!.state;
  const mover = () => (state().turn === "white" ? ann : bob);
  const waiting = () => (mover() === ann ? bob : ann);
  const clockFor = (client: Client) => (client.messages.filter((m) => "clock" in m).pop() as { clock: ClockState }).clock;
  /** Plays until the other player has to roll. */
  const finishTurn = () => {
    const { turn } = state();
    const client = mover();
    while (state().turn === turn) {
      const game = BackgammonGame.restore(host.room.save().game!);
      const [move] = game.getLegalMoves();
      client.say(game.turnPhase === "roll" ? { type: "roll_dice" } : move ? { type: "make_move", ...move } : { type: "end_turn" });
    }
  };

  it("gives every turn some free time, and then uses up that player's bank", () => {
    const { turn } = state();
    const other = turn === "white" ? "black" : "white";
    const full = { whiteBankMs: BANK, blackBankMs: BANK };
    for (const client of [ann, bob]) expect(clockFor(client)).toEqual({ running: turn, freeMs: FREE_MS, ...full });

    host.now += FREE_MS - 1000;
    finishTurn();
    expect(clockFor(ann)).toEqual({ running: other, freeMs: FREE_MS, ...full });

    // Moves within a turn don't start it over.
    host.now += FREE_MS + 5000;
    mover().say({ type: "roll_dice" });
    if (state().turn === other) expect(clockFor(ann)).toEqual({ running: other, freeMs: 0, ...full, [`${other}BankMs`]: BANK - 5000 });
    host.now += 2000;
    if (state().turn === other) finishTurn();
    expect(clockFor(bob)).toMatchObject({ running: turn, [`${turn}BankMs`]: BANK });
    expect(clockFor(bob)[`${other}BankMs`]).toBeLessThanOrEqual(BANK - 5000);
  });

  it("gives the whole match to the other player when time runs out, even with nobody there", () => {
    const watcher = host.watch();
    const loser = state().turn;
    const winner = loser === "white" ? "black" : "white";
    bob.drop();
    host.wait(FREE_MS + BANK - 1);
    expect(ann.types()).not.toContain("game_over");
    host.wait(1);
    for (const client of [ann, watcher]) {
      expect(client.last("game_over")).toMatchObject({ winner, winType: "normal", pointsAwarded: 3, endedBy: "time", match: { [`${winner}Score`]: 3 } });
      expect(clockFor(client).running).toBe("none");
    }
    expect(host.games.map((game) => game.record)).toMatchObject([{ endedBy: "time", points: 3, winner: winner === "white" ? 0 : 1 }]);
    expect(host.connect(bobToken).last("game_over").endedBy).toBe("time");
    expect(host.room.summary(bobToken)).toMatchObject({ status: "finished", endedBy: "time", youWon: winner === "black" });

    // It is over like any other match, so they can play again with fresh clocks.
    const back = host.connect(bobToken);
    for (const client of [ann, back]) client.say({ type: "rematch" });
    expect(clockFor(ann)).toMatchObject({ freeMs: FREE_MS, whiteBankMs: BANK, blackBankMs: BANK });
    expect(host.room.summary(bobToken)).not.toHaveProperty("endedBy");
    host.wait(FREE_MS + BANK);
    expect(host.games).toHaveLength(2);
    ann.say({ type: "leave_match" });
    expect(host.room.summary(bobToken)).toBeNull();
  });

  it("doesn't count a move that arrives after the deadline, before the host woke up", () => {
    host.now += FREE_MS + BANK;
    const late = mover();
    late.say({ type: "end_turn" });
    expect(late.last("game_over").endedBy).toBe("time");
    expect(late.types()).not.toContain("error");

    const other = new TestHost(1, true);
    const host2Token = other.room.hostGrant().seatToken;
    const [a, b] = [other.connect(host2Token), other.connect(other.join("Bob"))];
    const slow = other.room.save().game!.state.turn === "white" ? a : b;
    other.now += FREE_MS + BANK_PER_POINT_MS;
    slow.say({ type: "leave_match" }); // Too late to be lost by leaving as well
    expect((slow === a ? b : a).last("game_over").endedBy).toBe("time");
    expect(other.games).toHaveLength(1);
  });

  it("keeps running while a player is away, and shows the right time on return", () => {
    const { turn } = state();
    const away = mover();
    away.drop();
    host.wait(FREE_MS + 20_000);
    host.reload();
    const back = host.connect(away === ann ? annToken : bobToken);
    const expected = { running: turn, freeMs: 0, [`${turn}BankMs`]: BANK - 20_000 };
    expect(back.last("match_resumed").clock).toMatchObject(expected);
    expect(host.watch().last("watching").clock).toMatchObject(expected);
    expect(host.room.nextDeadline).toBe(host.now + BANK - 20_000);
  });

  it("runs for the player who has to answer a double", () => {
    finishTurn();
    const { turn } = state();
    host.now += 1000;
    mover().say({ type: "offer_double" });
    expect(clockFor(ann)).toMatchObject({ running: turn === "white" ? "black" : "white", freeMs: FREE_MS });
    waiting().say({ type: "respond_double", accept: true });
    expect(clockFor(ann)).toMatchObject({ running: turn, freeMs: FREE_MS, whiteBankMs: BANK, blackBankMs: BANK });
  });

  it("waits until both players have been there", () => {
    const early = new TestHost(1, true);
    const { seatToken } = early.room.hostGrant();
    const guest = early.connect(early.join("Bob"));
    const watcher = early.watch();
    expect(guest.last("match_started").clock).toEqual({ running: "none", freeMs: 0, whiteBankMs: BANK_PER_POINT_MS, blackBankMs: BANK_PER_POINT_MS });
    early.wait(IDLE_LIMIT_MS / 2);
    const late = early.connect(seatToken);
    const { turn } = early.room.save().game!.state;
    expect(late.last("match_started").clock).toMatchObject({ running: turn, freeMs: FREE_MS });
    for (const client of [guest, watcher]) expect(client.last("clock").clock).toMatchObject({ running: turn, freeMs: FREE_MS });
  });

  it("stands still between games, and begins the next one by itself", () => {
    bob.resign();
    expect(clockFor(ann)).toMatchObject({ running: "none", nextGameMs: NEXT_GAME_MS });
    host.now += 10_000;
    bob.say({ type: "next_game" });
    expect(clockFor(ann)).toMatchObject({ nextGameMs: NEXT_GAME_MS - 10_000 });
    bob.drop();
    host.wait(NEXT_GAME_MS - 10_000);
    expect(ann.last("match_started")).toMatchObject({ match: { gameNumber: 2 }, clock: { running: state().turn, freeMs: FREE_MS } });
    expect(ann.last("match_started").clock).not.toHaveProperty("nextGameMs");
  });

  it("costs nobody the match when the owner closes it", () => {
    host.room.end(host.now);
    host.reload();
    expect(host.wait(CLOSED_MEMORY_MS - 1)).toBe(true);
    expect(host.games).toEqual([]);
    expect(ann.last("match_closed")).toEqual({ type: "match_closed", opponentLeft: false });
  });

  it("isn't there in matches between friends without one, or in older matches", () => {
    const friends = new TestHost();
    const a = friends.connect(friends.room.hostGrant().seatToken);
    friends.connect(friends.join("Bob"));
    expect(friends.room.save()).not.toHaveProperty("clock");
    expect(a.last("match_started")).not.toHaveProperty("clock");
    friends.wait(IDLE_LIMIT_MS - 1);
    expect(friends.room.isClosed).toBe(false);

    // As it was stored before there were clocks
    const { bothArrived: _, nextGameAt: __, ...old } = friends.room.save();
    friends.restore(old);
    a.resign();
    friends.wait(NEXT_GAME_MS);
    expect(a.last("game_over")).not.toHaveProperty("clock");
    expect(friends.room.save().game!.state.turnPhase).toBe("game_over");
    expect(friends.room.info().hasClock).toBe(false);
  });

  it("can't be stopped by someone watching", () => {
    const watcher = host.watch();
    const before = JSON.stringify(host.room.save());
    for (const type of ["roll_dice", "end_turn", "leave_match"] as const) watcher.say({ type });
    expect(JSON.stringify(host.room.save())).toBe(before);
  });
});

describe("a match between strangers", () => {
  let host: TestHost;
  let tokens: [string, string];

  beforeEach(() => {
    host = new TestHost(3, true, true);
    tokens = [host.room.hostGrant().seatToken, host.join("Bob")];
  });

  const addSeed = (client: Client, digit: string) =>
    client.say({ type: "dice_seed", hash: client.last("waiting").nextDiceHash!, seed: digit.repeat(32) });

  /** Both come, and the first game begins. Returns who has the first turn, and then the other. */
  function begin(): [Client, Client] {
    const [ann, bob] = tokens.map((token) => host.connect(token));
    addSeed(ann, "a");
    addSeed(bob, "b");
    return ann.last("match_started").state.turn === "white" ? [ann, bob] : [bob, ann];
  }

  function moveOnce(client: Client): void {
    const { from, to } = BackgammonGame.restore(host.room.save().game!).serialize().legalMoves[0];
    client.say({ type: "make_move", from, to });
  }

  function playTurn(client: Client): void {
    while (BackgammonGame.restore(host.room.save().game!).serialize().legalMoves.length > 0) moveOnce(client);
    client.say({ type: "end_turn" });
  }

  it("begins once both are here and have added to the dice", () => {
    const ann = host.connect(tokens[0]);
    expect(ann.last("waiting")).toMatchObject({ opponentName: "Bob", startMs: START_MS });
    addSeed(ann, "a");
    const bob = host.connect(tokens[1]);
    expect(ann.types()).toEqual(["waiting"]);
    addSeed(bob, "b");
    expect(host.room.save().dice).toMatchObject({ whiteSeed: "a".repeat(32), blackSeed: "b".repeat(32) });
    for (const client of [ann, bob]) {
      expect(client.last("match_started")).toMatchObject({ opponentIsHere: true, bothArrived: false, clock: { running: "none", startMs: START_MS } });
    }
  });

  it("doesn't wait long for what a device adds to the dice", () => {
    const [ann] = tokens.map((token) => host.connect(token));
    addSeed(ann, "a");
    host.wait(DICE_WAIT_MS - 1);
    expect(ann.types()).not.toContain("match_started");
    host.wait(1);
    expect(ann.types()).toContain("match_started");
    expect(host.room.save().dice).toMatchObject({ whiteSeed: "a".repeat(32), blackSeed: "" });
  });

  it("is called off when one of them doesn't come, which costs nobody anything", () => {
    const ann = host.connect(tokens[0]);
    expect(host.room.summary(tokens[1])).toMatchObject({ status: "playing", isYourTurn: true, opponentName: "Ann" });
    host.wait(START_MS - 1);
    expect(host.room.isClosed).toBe(false);
    host.wait(1);
    expect(ann.last("match_closed")).toEqual({ type: "match_closed", opponentLeft: false, calledOff: "opponent" });
    expect(tokens.map((token) => host.room.summary(token))).toEqual([null, null]);
    expect(host.games).toEqual([]);

    const bob = host.connect(tokens[1]);
    expect(bob.last("error")).toMatchObject({ code: "REJOIN_FAILED", message: expect.stringMatching(/You weren't there in time/) });
  });

  it("isn't begun for someone who has gone again", () => {
    const ann = host.connect(tokens[0]);
    host.connect(tokens[1]).drop();
    host.wait(DICE_WAIT_MS);
    expect(ann.types()).not.toContain("match_started");
    host.wait(START_MS);
    expect(ann.last("match_closed").calledOff).toBe("opponent");
  });

  it("is called off when someone doesn't play their first turn", () => {
    const [first, second] = begin();
    host.wait(START_MS);
    expect(first.last("match_closed").calledOff).toBe("you");
    expect(second.last("match_closed").calledOff).toBe("opponent");
    expect(host.games).toEqual([]);
  });

  it("gives the second player as long as the first, and then counts", () => {
    const [first, second] = begin();
    host.wait(START_MS - 1);
    moveOnce(first);
    host.wait(START_MS - 1);
    playTurn(first);
    expect(second.last("state_update").clock).toMatchObject({ running: "none", startMs: START_MS });
    host.wait(START_MS - 1);
    // What isn't allowed doesn't count as playing.
    second.say({ type: "end_turn" });
    expect(host.room.save().bothArrived).toBe(false);
    second.say({ type: "roll_dice" });
    const { clock } = first.last("state_update");
    expect(clock!.running).not.toBe("none");
    expect(clock).not.toHaveProperty("startMs");

    host.wait(START_MS);
    expect(host.room.isClosed).toBe(false);
    first.say({ type: "leave_match" });
    expect(second.last("match_closed")).toMatchObject({ opponentLeft: true, winner: expect.any(String) });
    expect(second.last("match_closed")).not.toHaveProperty("calledOff");
    expect(host.games).toHaveLength(1);
  });

  it("costs nothing to leave before it counts", () => {
    const [first, second] = begin();
    first.say({ type: "leave_match" });
    expect(second.last("match_closed")).toEqual({ type: "match_closed", opponentLeft: true, calledOff: "opponent" });
    expect(tokens.map((token) => host.room.summary(token))).toEqual([null, null]);
    expect(host.games).toEqual([]);
  });

  it("counts when the first game ends before the second player's turn", () => {
    const [first] = begin();
    first.say({ type: "resign", winType: "backgammon" });
    expect(host.games).toHaveLength(1);
    expect(host.room.save()).toMatchObject({ bothArrived: true });
    expect(host.room.save()).not.toHaveProperty("start");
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
    bob.resign();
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
      { type: "roll_dice" }, { type: "resign", winType: "normal" }, { type: "leave_match" }, { type: "end_turn" },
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

describe("chat", () => {
  const start = () => {
    const host = new TestHost();
    const ann = host.connect(host.room.hostGrant().seatToken);
    return { host, ann, bob: host.connect(host.join("Bob")) };
  };

  it("reaches both players but nobody who watches, and isn't stored", () => {
    const { host, ann, bob } = start();
    const eve = host.watch();
    bob.say({ type: "chat", text: "nice roll 🎲" });
    for (const client of [ann, bob]) expect(client.last("chat")).toEqual({ type: "chat", by: "black", text: "nice roll 🎲" });
    ann.say({ type: "chat", text: "thanks" });
    expect(eve.types()).not.toContain("chat");
    expect(JSON.stringify(host.room.save())).not.toContain("nice roll");
  });

  it("comes back after reloading, as long as one player is connected, and is gone after that", () => {
    const { host, ann, bob } = start();
    const [annSeat, bobSeat] = host.room.save().seats.map((seat) => seat!.token);
    expect(host.connect(bobSeat).types()).not.toContain("chat_history");
    ann.say({ type: "chat", text: "hello" });
    const bobAgain = host.connect(bobSeat);
    bobAgain.say({ type: "chat", text: "hi" });
    bobAgain.drop();
    ann.say({ type: "chat", text: "still there?" });
    const lines = [{ by: "white", text: "hello" }, { by: "black", text: "hi" }, { by: "white", text: "still there?" }];
    // Ann's page is closed after Bob's is open again, so each gets it from the other one.
    const bobBack = host.connect(bobSeat);
    expect(bobBack.last("chat_history").lines).toEqual(lines);
    ann.drop();
    const annBack = host.connect(annSeat);
    expect(annBack.last("chat_history").lines).toEqual(lines);
    const eve = host.watch();
    expect(eve.types()).not.toContain("chat_history");
    expect(eve.chat).toBeUndefined();
    expect(JSON.stringify(host.room.save())).not.toContain("still there?");

    for (const client of [annBack, bobBack]) client.drop();
    expect(host.connect(annSeat).types()).not.toContain("chat_history");
    expect(bob.chat).toBeUndefined();
  });

  it("only remembers the latest part, which has to fit beside a connection", () => {
    const { host, ann } = start();
    const say = (text: string) => { host.wait(3000); ann.say({ type: "chat", text }); };
    for (let i = 0; i < 60; i++) say(`line ${i}`);
    expect(ann.chat).toHaveLength(50);
    expect(ann.chat!.at(-1)!.text).toBe("line 59");
    for (let i = 0; i < 40; i++) say("好".repeat(CHAT_MAX_LENGTH));
    expect(ann.chat).toHaveLength(30);
    expect(serialize(ann.chat).length).toBeLessThan(15_000);
  });

  it("can't be used by someone watching, or to say nothing", () => {
    const { host, ann, bob } = start();
    const eve = host.watch();
    eve.say({ type: "chat", text: "nice roll 🎲" });
    expect(eve.last("error").code).toBe("NOT_SEATED");
    bob.say({ type: "chat", text: " \n\u200d" });
    expect(bob.last("error").code).toBe("INVALID_MESSAGE");
    expect(ann.types()).not.toContain("chat");
  });

  it("is limited, for each player alone, and doesn't keep a match open", () => {
    const { host, ann, bob } = start();
    const { expiresAt } = host.room.save();
    host.wait(1000);
    for (let i = 0; i < 6; i++) bob.say({ type: "chat", text: "oops" });
    expect(ann.types().filter((type) => type === "chat")).toHaveLength(5);
    expect(bob.last("error").code).toBe("CHAT_TOO_FAST");
    ann.say({ type: "chat", text: "thanks" });
    expect(bob.last("chat").text).toBe("thanks");
    host.wait(10_000);
    bob.say({ type: "chat", text: "good luck" });
    expect(ann.last("chat").text).toBe("good luck");
    expect(host.room.save().expiresAt).toBe(expiresAt);
  });

  it("passes on one line of any script, without what could disturb the text around it", () => {
    const { ann, bob } = start();
    const said = (text: string) => {
      bob.say({ type: "chat", text });
      return ann.last("chat").text;
    };
    expect(said("  two\r\nlines\u2028here\t")).toBe("two lines here");
    expect(said("שלום \u202Eevil\u2069 你好")).toBe("שלום evil 你好");
    expect(said("👩‍👧 نمی‌دانم")).toBe("👩‍👧 نمی‌دانم");
    expect([...said("🎲".repeat(CHAT_MAX_LENGTH + 5))]).toHaveLength(CHAT_MAX_LENGTH);
  });
});

describe("a code", () => {
  it("names the match for good when it is a permanent one", () => {
    const idOf = (code: string) => MatchRoom.create(code, "Ann", 1, 0, { send: () => {} }).save().id;
    expect(idOf("ABCD2345")).toBe("ABCD2345");
    expect(idOf("ABC234")).toHaveLength(36);
  });
});

describe("a player who deletes their profile", () => {
  it("gives up the match, and leaves no name or ID in it", () => {
    const host = new TestHost();
    const annToken = host.room.hostGrant().seatToken;
    const ann = host.connect(annToken);
    const bobToken = host.join("Bob");
    host.connect(bobToken);
    host.room.assign(annToken, "ann-id");
    host.room.assign(bobToken, "bob-id");
    host.room.forgetPlayer(bobToken, host.now);
    host.reload();

    expect(ann.last("match_closed")).toEqual({ type: "match_closed", opponentLeft: true, winner: "white" });
    expect(host.room.summary(annToken)).toMatchObject({ status: "closed", youWon: true, opponentName: "Deleted player" });
    expect(host.games).toHaveLength(1);
    expect(host.games[0]).toMatchObject({ record: { whiteName: "Ann", blackName: "Deleted player", endedBy: "left" }, players: [{ playerId: "ann-id" }] });
    for (const secret of ["Bob", "bob-id"]) expect(JSON.stringify([host.room.save(), host.games])).not.toContain(secret);
  });

  it("changes nothing else about a match that had ended, and takes back an invite", () => {
    const host = new TestHost(1);
    const ann = host.connect(host.room.hostGrant().seatToken);
    const bobToken = host.join("Bob");
    host.connect(bobToken);
    ann.say({ type: "leave_match" });
    host.room.forgetPlayer(bobToken, host.now);
    host.room.forgetPlayer("unknown", host.now);
    expect(host.games).toHaveLength(1);
    expect(host.room.save()).toMatchObject({ leftBy: 0, seats: [{ name: "Ann" }, { name: "Deleted player" }] });

    const invite = new TestHost();
    invite.room.forgetPlayer(invite.room.hostGrant().seatToken, invite.now);
    expect(invite.room.isClosed).toBe(true);
    expect(invite.games).toEqual([]);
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
    expect(host.room.replaceName("Ann", "Anna", host.now)).toBe(true);
    expect(ann.types()).toEqual(["waiting"]);

    const bob = host.connect(host.join("Rude"));
    const watcher = host.watch();
    expect(host.room.replaceName("rude", "Player", host.now)).toBe(false);
    expect(host.room.replaceName("Rude", "Player", host.now)).toBe(true);
    host.reload();
    expect(ann.last("match_resumed").opponentName).toBe("Player");
    expect(bob.last("match_resumed").opponentName).toBe("Anna");
    expect(watcher.last("watching")).toMatchObject({ whiteName: "Anna", blackName: "Player", isNewGame: false });

    bob.resign();
    ann.resign();
    expect(host.games[0].record).toMatchObject({ whiteName: "Anna", blackName: "Player" });
  });
});
