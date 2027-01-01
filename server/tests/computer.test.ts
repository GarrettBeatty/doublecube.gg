import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { computers } from "../src/computer.js";
import type { ColorChoice, ServerMessage } from "../src/protocol.js";
import { COMPUTER_IDLE_LIMIT_MS, type KeptGame, MatchRoom, type RoomOptions } from "../src/room.js";
import { isProven } from "../src/dice.js";
import { BackgammonGame } from "../src/rules.js";

const computer = computers(() => new Uint8Array(readFileSync(new URL("../data/brain.bin", import.meta.url))).buffer);

/** Ann against the computer. The room is saved and restored after every step, as a release would. */
class Table {
  public readonly sent: ServerMessage[] = [];
  public readonly watched: ServerMessage[] = [];
  public readonly games: KeptGame[] = [];
  public room: MatchRoom;
  private readonly options: RoomOptions;

  constructor(level: number, length: 1 | 3 = 1, options: Partial<RoomOptions> = {}, color?: ColorChoice) {
    this.options = {
      send: (to, message) => {
        if (to === 0) this.sent.push(structuredClone(message));
        if (to === "watchers") this.watched.push(structuredClone(message));
      },
      keepGame: (game) => void this.games.push(game),
      computer,
      ...options,
    };
    this.room = MatchRoom.create("ABCD2345", "Ann", length, 0, this.options, false, false, level, color);
    this.room.assign(this.room.hostGrant().seatToken, "ann");
  }

  /** Ann opens the match, and her device adds its number to the dice. */
  public begin(): void {
    this.room.connect(0, 0);
    const waiting = this.sent.find((message) => message.type === "waiting");
    if (waiting?.nextDiceHash) this.room.addDiceSeed(0, { hash: waiting.nextDiceHash, seed: "a1".repeat(16) }, 0);
    this.reload();
  }

  public act(action: Parameters<MatchRoom["act"]>[1]): void {
    this.room.act(0, action, 1000);
    this.reload();
  }

  private reload(): void {
    this.room = MatchRoom.restore(JSON.parse(JSON.stringify(this.room.save())), this.options);
  }

  public get game(): BackgammonGame {
    return BackgammonGame.restore(this.room.save().game!);
  }

  /** Ann plays the first thing that is allowed. */
  public playOn(): void {
    const { game } = this;
    if (game.turnPhase === "double_response") return this.act({ type: "respond_double", accept: true });
    if (game.turnPhase === "roll") return this.act({ type: "roll_dice" });
    const [move] = game.getLegalMoves();
    this.act(move ? { type: "make_move", ...move } : { type: "end_turn" });
  }

  public events(): string[] {
    return this.sent.flatMap((message) => (message.type === "state_update" ? [message.lastEvent ?? ""] : []));
  }
}

describe("a match against the computer", () => {
  it("begins once the player's device has added its number, and is then theirs to play", () => {
    const table = new Table(3);
    expect(table.room.hasStarted).toBe(false);
    table.begin();
    expect(table.sent[0]).toMatchObject({ type: "waiting", computerLevel: 3 });
    expect(table.sent.find((message) => message.type === "match_started")).toMatchObject({ playerColor: "white", opponentName: "Computer", opponentIsHere: true, computerLevel: 3, bothArrived: false });
    // Whoever won the opening roll, the computer has done its part.
    expect(table.game.turn).toBe("white");
    expect(table.room.info()).toMatchObject({ isOpen: false, hostName: "Ann", guestName: "Computer", computerLevel: 3 });
    expect(table.room.describeToWatcher(0)[0]).toMatchObject({ type: "watching", blackName: "Computer", computerLevel: 3 });
    expect(table.room.summary(table.room.hostGrant().seatToken)).toMatchObject({ status: "playing", computerLevel: 3, isYourTurn: true });
  });

  it.each([1, 2, 3, 4])("is played to the end, and kept with dice that can be checked (level %i)", (level) => {
    const table = new Table(level, 3);
    table.begin();
    let games = 0;
    for (let step = 0; step < 5000 && games < 2; step++) {
      if (table.game.turnPhase === "game_over") {
        games++;
        if (games < 2) table.act({ type: table.sent.some((m) => m.type === "game_over" && Math.max(m.match.whiteScore, m.match.blackScore) >= 3) ? "rematch" : "next_game" });
        continue;
      }
      // The computer never leaves something undone.
      expect(table.game.turn).toBe(table.game.turnPhase === "double_response" ? "black" : "white");
      table.playOn();
    }
    expect(table.games).toHaveLength(2);
    for (const { record, players, id } of table.games) {
      expect(record).toMatchObject({ whiteName: "Ann", blackName: "Computer", opponentDetail: `level ${level}` });
      expect(players).toEqual([{ color: "white", playerId: "ann" }]);
      expect(id).toMatch(/^ABCD2345:[12]$/);
      expect(isProven(record.events, record.dice!)).toBe(true);
    }
    expect(table.games[0].record.dice?.whiteSeed).toBe("a1".repeat(16));
    expect(table.watched.filter((message) => message.type === "game_over")).toHaveLength(2);
  });

  it("plays White when the player picked Black, also in a rematch", () => {
    const table = new Table(1, 1, {}, "black");
    table.begin();
    for (let games = 0; games < 2; ) {
      if (table.game.turnPhase !== "game_over") {
        expect(table.game.turn).toBe("black");
        table.playOn();
      } else if (++games < 2) table.act({ type: "rematch" });
    }
    for (const { record, players } of table.games) {
      expect(record).toMatchObject({ whiteName: "Computer", blackName: "Ann" });
      expect(players).toEqual([{ color: "black", playerId: "ann" }]);
    }
  });

  it("gives out both colors by chance, and swaps them for a rematch", () => {
    const colors = new Set(Array.from({ length: 60 }, () => new Table(1, 1, {}, "random").room.save().seats[0].color));
    expect(colors.size).toBe(2);

    const table = new Table(1, 1, {}, "random");
    table.begin();
    const first = table.room.save().seats[0].color;
    while (table.game.turnPhase !== "game_over") table.playOn();
    table.act({ type: "rematch" });
    expect(table.room.save().seats.map((seat) => seat!.color)).toEqual([first === "white" ? "black" : "white", first]);
  });

  it("answers a double and an offer to resign at once", () => {
    const fake = { chooseMoves: computer(1).chooseMoves.bind(computer(1)), offersDouble: () => false, takesDouble: () => true, acceptsResign: () => false };
    const table = new Table(5, 3, { computer: () => fake });
    table.begin();
    while (table.game.turnPhase !== "roll") table.playOn();
    table.act({ type: "offer_double" });
    expect(table.events().slice(-2)).toEqual(["white_offered_double", "black_accepted_double"]);
    table.act({ type: "resign", winType: "normal" });
    expect(table.events().at(-1)).toBe("black_refused_resignation");
    fake.acceptsResign = () => true;
    table.act({ type: "resign", winType: "gammon" });
    expect(table.games[0].record).toMatchObject({ winner: 1, winType: 2 });
  });

  it("doubles, and waits for the answer", () => {
    const fake = { ...computer(1), chooseMoves: computer(1).chooseMoves.bind(computer(1)), offersDouble: () => true, takesDouble: () => true, acceptsResign: () => true };
    const table = new Table(5, 3, { computer: () => fake });
    table.begin();
    while (table.game.turnPhase !== "double_response") table.playOn();
    expect(table.events().at(-1)).toBe("black_offered_double");
    table.act({ type: "respond_double", accept: true });
    // It goes on with its turn, and can't double again.
    expect(table.game).toMatchObject({ doublingCube: 2, cubeOwner: "white" });
    expect(table.events()).toContain("black_rolled");
  });

  it("can be left without a loss, and stays for a month", () => {
    const table = new Table(2);
    table.begin();
    table.room.disconnect(0);
    table.room.disconnect(1);
    expect(table.room.nextDeadline).toBe(COMPUTER_IDLE_LIMIT_MS);
    table.room.connect(0, 0);
    expect(table.sent.findLast((message) => message.type === "match_resumed")).toMatchObject({ opponentIsHere: true, bothArrived: false });
    table.room.leave(0, 5);
    expect(table.room.isClosed).toBe(true);
    expect(table.games).toEqual([]);
    expect(table.watched.at(-1)).toEqual({ type: "match_closed", opponentLeft: true });
  });
});

