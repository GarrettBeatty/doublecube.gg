import { expect, test } from "vitest";
import { BackgammonGame } from "../../server/src/rules";
import { pathsFrom } from "../src/paths";

/** White to move, with the given checkers. Negative counts are Black's. */
function position(points: Record<number, number>, dice: number[], rest: object = {}): BackgammonGame {
  const game = new BackgammonGame(undefined, true);
  const all = Array.from({ length: 24 }, (_, i) => points[i] ?? 0);
  game.loadState({ points: all, turn: "white", dice: dice.slice(0, 2), remainingDice: dice, turnPhase: "move", ...rest });
  return game;
}

test("a checker can use both dice in one go", () => {
  const paths = pathsFrom(position({ 0: 2, 23: -2 }, [3, 1]), 0);
  expect([...paths.keys()].sort((a, b) => a - b)).toEqual([1, 3, 4]);
  expect(paths.get(4)).toHaveLength(2);
});

test("doubles go up to four steps", () => {
  const paths = pathsFrom(position({ 0: 2, 23: -2 }, [2, 2, 2, 2]), 0);
  expect([...paths.keys()]).toEqual([2, 4, 6, 8]);
  expect(paths.get(8)).toHaveLength(4);
});

test("the player has to choose when only one of two ways hits", () => {
  const paths = pathsFrom(position({ 0: 2, 1: -1, 23: -2 }, [3, 1]), 0);
  expect([...paths.keys()].sort((a, b) => a - b)).toEqual([1, 3]);
});

test("a blocked point can be passed the other way", () => {
  const paths = pathsFrom(position({ 0: 2, 1: -2, 23: -2 }, [3, 1]), 0);
  expect(paths.get(4)).toEqual([{ from: 0, to: 3 }, { from: 3, to: 4 }]);
});

test("a checker on the bar can enter and go on", () => {
  const game = position({ 10: 1, 23: -2 }, [3, 1], { whiteBar: 1 });
  expect([...pathsFrom(game, -1).keys()].sort((a, b) => a - b)).toEqual([0, 2, 3]);
  expect(pathsFrom(game, 10).size).toBe(0);
});

test("the last checker can be borne off", () => {
  expect([...pathsFrom(position({ 23: 1, 0: -2 }, [6, 2], { whiteOff: 14 }), 23).keys()]).toEqual([24]);
});
