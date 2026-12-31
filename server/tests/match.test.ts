import { describe, expect, it } from "vitest";
import { Match } from "../src/match.js";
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
