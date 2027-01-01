import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Match } from "../src/match.js";
import type { MatchLength, PlayerColor } from "../src/protocol.js";
import { BackgammonGame } from "../src/rules.js";
import { boardText, countWays, fromText, legalMoves, parseMove, type RulesCases } from "./rules-cases.js";

// Written down once and only changed on purpose, so that a change to the rules can't go unnoticed. The engine trainer's
// own copy of the rules (engine-trainer/Core) came from the same cases.
const cases: RulesCases = JSON.parse(readFileSync(new URL("./cases/rules-cases.json", import.meta.url), "utf8"));

describe("the rules, as written down", () => {
  it("finds the same legal moves", () => {
    for (const { position, turn, dice, moves, waysToPlay } of cases.positions) {
      const game = fromText(position, turn, dice);
      const where = `${turn} ${dice} at ${position}`;
      expect(legalMoves(game), where).toBe(moves);
      if (waysToPlay > 0) expect(countWays(game), where).toBe(waysToPlay);
    }
  });

  it("plays the same games", () => {
    for (const { steps, end, winner, winType } of cases.games) {
      const rolls: number[] = [];
      const game = new BackgammonGame(() => rolls.shift()!, true);
      game.turn = steps[0].split(" ")[0] as PlayerColor;
      steps.forEach((step, index) => {
        const [, turn, dice, moves, move] = /^(\w+) ([\d,]+): (?:(.+) > (.+))?$/.exec(step)!;
        const where = `step ${index}: ${step}`;
        if (game.turnPhase === "move" && game.getLegalMoves().length === 0) game.endTurn(game.turn);
        expect(game.turn, where).toBe(turn);
        if (game.turnPhase === "roll") {
          rolls.push(...dice.split(",").map(Number));
          expect(game.rollDice(game.turn).autoEnded, where).toBe(!move);
        }
        if (!move) return;
        expect(legalMoves(game), where).toBe(moves);
        game.makeMove(game.turn, ...parseMove(move));
      });
      expect(boardText(game)).toBe(end);
      expect(game.getGameOverResult()).toMatchObject({ winner, winType });
    }
  });

  it("gives the same points for a win", () => {
    for (const { position, turn, dice, move, cube, winType, points } of cases.wins) {
      const { gameOver } = fromText(position, turn, dice, cube).makeMove(turn as PlayerColor, ...parseMove(move));
      expect(gameOver, position).toEqual({ winner: turn, winType, pointsAwarded: points });
    }
  });

  it("keeps the same match score", () => {
    for (const { length, steps } of cases.matches) {
      const match = new Match(length as MatchLength);
      for (const step of steps) {
        const [, winner, points, expected] = /^(\w+) (\d+): (.+)$/.exec(step)!;
        match.recordResult({ winner: winner as PlayerColor, pointsAwarded: Number(points) });
        if (!match.isOver) match.startNextGame();
        expect([match.whiteScore, match.blackScore, match.isOver, match.isCrawfordGame, match.isCubeInPlay].join(","), step).toBe(expected);
      }
    }
  });
});
