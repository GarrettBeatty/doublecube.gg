import { expect, test } from "vitest";
import type { ServerMessage } from "../../server/src/protocol";
import { BackgammonGame } from "../../server/src/rules";
import { pauseBefore } from "../src/online/pace";

const at = (turn: "white" | "black", { moves = 0, pendingDouble = false } = {}) => ({
  game: Object.assign(new BackgammonGame(), { turn, pendingDouble }),
  moves: Array.from({ length: moves }, () => ({ from: 0, to: 1, hits: false })),
  resignOffer: null,
});
const update = (lastEvent: string) => ({ type: "state_update", lastEvent }) as ServerMessage;
const over = (winner: "white" | "black") => ({ type: "game_over", winner }) as ServerMessage;

test("the computer's turn is shown step by step, and the player's own is never held up", () => {
  expect(pauseBefore(update("black_rolled"), "black", at("black"))).toBeGreaterThan(0);
  expect(pauseBefore(update("black_moved"), "black", at("black"))).toBeGreaterThan(pauseBefore(update("black_moved"), "black", at("black", { moves: 1 })));
  for (const event of ["white_rolled", "white_moved", "white_ended_turn"]) expect(pauseBefore(update(event), "black", at("white"))).toBe(0);
});

test("the end of a game waits only for what the computer did", () => {
  expect(pauseBefore(over("white"), "black", at("white", { moves: 2 }))).toBe(0);
  expect(pauseBefore(over("black"), "black", at("black", { moves: 1 }))).toBeGreaterThan(0);
  // The player drops the computer's double, and the other way round.
  expect(pauseBefore(over("black"), "black", at("black", { pendingDouble: true }))).toBe(0);
  expect(pauseBefore(over("white"), "black", at("white", { pendingDouble: true }))).toBeGreaterThan(0);
});
