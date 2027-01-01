import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { matchOf, reviewGame, verdictOf } from "../src/engine/review";
import { describeTry, exercisesOf, hintFor, setUp } from "../src/exercises";
import { judgePlay } from "../src/puzzle/judge";
import { timelineOf } from "../src/timeline";
import { newAnalyst } from "./engine-cases";

const { record } = JSON.parse(readFileSync(new URL("review-cases.json", import.meta.url), "utf8"))[0];

test("every exercise can be solved with the review's better move, and not with the one from the game", () => {
  const analyst = newAnalyst();
  const stops = timelineOf(record);
  const exercises = exercisesOf(reviewGame(record, ["white", "black"], analyst));
  expect(exercises.length).toBeGreaterThan(2);
  expect(new Set(exercises.map(({ player }) => player)).size).toBe(2);
  for (const exercise of exercises) {
    const judge = (moves: { from: number; to: number }[]) => {
      const game = setUp(exercise, stops[exercise.stop].position);
      const start = game.serialize();
      // By the rules of the game, as the player would on the board.
      for (const { from, to } of moves) game.makeMove(exercise.player, from, to);
      expect(game.getLegalMoves()).toEqual([]);
      return judgePlay(analyst, start, matchOf(record), moves).loss;
    };
    expect(verdictOf({ loss: judge(exercise.best) })).toBe("best");
    expect(hintFor(exercise, stops[exercise.stop].position)).toMatch(/^(The better move|One step of the better move is) .+\.$/);
    const loss = judge(exercise.played);
    expect(loss).toBeCloseTo(exercise.loss, 5);
    expect(describeTry(loss, exercise.loss)).toBe("That's what was played in the game.");
  }
}, 60_000);

test("says whether a try was better than the play in the game", () => {
  expect(describeTry(0.05, 0.12)).toMatch(/^Better/);
  expect(describeTry(0.2, 0.12)).toBe("That isn't it.");
});
