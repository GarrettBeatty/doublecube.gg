import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type DiceProof, diceOf, hashOf, isProven } from "../src/dice.js";
import { type ClientMessage, type ServerMessage } from "../src/protocol.js";
import type { GameRecord } from "../src/record.js";
import { MatchRoom, type SavedRoom, type SeatIndex } from "../src/room.js";
import { sha256 } from "../src/sha256.js";
import { receive } from "../src/table.js";

const [ANN_SEED, BOB_SEED] = ["a1".repeat(16), "b2".repeat(16)];

/** A match in which both players add a number and resign one game after another. The room is saved after every step. */
class Table {
  public readonly messages: ServerMessage[][] = [[], []];
  public readonly records: GameRecord[] = [];
  public room = MatchRoom.create("ABCD2345", "Ann", 3, 0, this.options);

  private get options() {
    return {
      send: (to: SeatIndex | "watchers", message: ServerMessage) => void (to !== "watchers" && this.messages[to].push(message)),
      keepGame: ({ record }: { record: GameRecord }) => void this.records.push(record),
    };
  }

  public reload(change: (saved: SavedRoom) => void = () => {}): void {
    const saved = JSON.parse(JSON.stringify(this.room.save())) as SavedRoom;
    change(saved);
    this.room = MatchRoom.restore(saved, this.options);
  }

  public say(place: SeatIndex, message: ClientMessage): void {
    receive(this.room, [], { place, send: (answer) => void this.messages[place].push(answer), close: () => {} }, JSON.stringify(message), 0);
    this.reload();
  }

  public start(bobSeed: string | null = BOB_SEED): void {
    this.room.connect(0, 0);
    this.say(0, { type: "dice_seed", hash: this.nextHash(0), seed: ANN_SEED });
    const hash = this.room.info().nextDiceHash!;
    this.room.join("Bob", 0, bobSeed && { hash, seed: bobSeed });
    this.room.connect(1, 0);
    this.reload();
  }

  public nextHash(index: SeatIndex): string {
    return this.messages[index].flatMap((message) => ("nextDiceHash" in message ? [message.nextDiceHash!] : [])).at(-1)!;
  }

  /** Plays some turns with whatever is allowed, and gives up. */
  public playGame(turns: number): void {
    for (let rolled = 0; rolled < turns; ) {
      const { turn, turnPhase, legalMoves } = this.lastState();
      const index = turn === "white" ? 0 : 1;
      if (turnPhase === "roll") {
        this.say(index, { type: "roll_dice" });
        rolled++;
      } else if (legalMoves.length > 0) this.say(index, { type: "make_move", ...legalMoves[0] });
      else this.say(index, { type: "end_turn" });
    }
    this.say(0, { type: "resign", winType: "normal" });
    this.say(1, { type: "respond_resign", accept: true });
  }

  private lastState() {
    return this.messages[0].flatMap((message) => ("state" in message ? [message.state] : [])).at(-1)!;
  }
}

describe("SHA-256", () => {
  it("is the same as everyone else's", () => {
    for (const length of [0, 1, 3, 54, 55, 56, 63, 64, 65, 119, 120, 200]) {
      const text = "abé1".repeat(60).slice(0, length);
      expect(Buffer.from(sha256(text)).toString("hex")).toBe(createHash("sha256").update(text).digest("hex"));
    }
  });
});

describe("checkable dice", () => {
  it("follow from numbers that were fixed before the game", () => {
    const table = new Table();
    table.start();
    const hash = table.nextHash(0);
    table.playGame(12);
    const [first] = table.records;
    expect(first.dice).toMatchObject({ whiteSeed: ANN_SEED, blackSeed: BOB_SEED });
    expect(hashOf(first.dice!.secret)).toBe(first.dice!.hash);
    expect(table.messages[0][0]).toMatchObject({ type: "waiting", nextDiceHash: first.dice!.hash });
    expect(isProven(first.events, first.dice!)).toBe(true);

    table.say(0, { type: "dice_seed", hash, seed: ANN_SEED });
    table.say(0, { type: "dice_seed", hash, seed: "c3".repeat(16) });
    table.say(1, { type: "dice_seed", hash: first.dice!.hash, seed: BOB_SEED });
    table.say(0, { type: "next_game" });
    table.say(1, { type: "next_game" });
    table.playGame(5);
    expect(table.records[1].dice).toMatchObject({ hash, whiteSeed: ANN_SEED, blackSeed: "" });
    expect(isProven(table.records[1].events, table.records[1].dice!)).toBe(true);
  });

  it("show any change to a roll, the secret or a player's number", () => {
    const table = new Table();
    table.start();
    table.playGame(8);
    const { events, dice } = table.records[0] as GameRecord & { dice: DiceProof };
    const rolls = events.filter(({ type }) => type === 0);
    for (const roll of rolls) {
      const changed = events.map((event) => (event === roll ? { ...event, a: event.a === 6 ? 5 : event.a + 1 } : event));
      expect(isProven(changed, dice)).toBe(false);
    }
    expect(isProven(events, { ...dice, secret: "0".repeat(64) })).toBe(false);
    expect(isProven(events, { ...dice, whiteSeed: BOB_SEED })).toBe(false);
  });

  it("keep the secret until the game is over", () => {
    const table = new Table();
    table.start();
    table.say(0, { type: "resign", winType: "normal" });
    const { dice, nextDice } = table.room.save();
    const sent = JSON.stringify([table.messages, table.room.info(), table.room.describeToWatcher(0)]);
    expect(sent).not.toContain(dice!.secret);
    expect(sent).not.toContain(nextDice!.secret);
  });

  it("don't claim anything about a game that an older version began or went on with", () => {
    const old = new Table();
    old.start();
    old.reload((saved) => {
      delete saved.dice;
      delete saved.nextDice;
    });
    old.playGame(6);
    expect(old.records[0]).not.toHaveProperty("dice");

    const back = new Table();
    back.start();
    back.playGame(0);
    back.say(0, { type: "next_game" });
    back.say(1, { type: "next_game" });
    back.reload((saved) => void (saved.dice!.used += 1));
    back.playGame(12);
    expect(back.records[0]).toHaveProperty("dice");
    expect(back.records[1]).not.toHaveProperty("dice");
  });

  it("are the same in the game", () => {
    const cases = JSON.parse(readFileSync(new URL("../../shared/dice-cases.json", import.meta.url), "utf8")) as { proof: DiceProof; dice: string }[];
    for (const { proof, dice } of cases) {
      expect(hashOf(proof.secret)).toBe(proof.hash);
      const all = diceOf(proof);
      expect([...dice].map(() => all.next().value).join("")).toBe(dice);
    }
  });

  it("come up equally often", () => {
    const counts = [0, 0, 0, 0, 0, 0];
    const dice = diceOf({ secret: "test", whiteSeed: "", blackSeed: "" });
    for (let i = 0; i < 60_000; i++) counts[dice.next().value - 1]++;
    for (const count of counts) expect(Math.abs(count - 10_000)).toBeLessThan(400);
  });
});
