import { expect, test } from "vitest";
import { BackgammonGame } from "../../server/src/rules";
import { pathsFrom, quickMove, resignChoices, swapDice, undoLast } from "../src/paths";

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

test("a quick tap uses the first die, and swapping the dice changes which one that is", () => {
  const game = position({ 0: 2, 23: -2 }, [3, 1]);
  expect(quickMove(game, 0)).toEqual({ from: 0, to: 3 });
  expect(swapDice(game)).toBe(true);
  expect(quickMove(game, 0)).toEqual({ from: 0, to: 1 });
  expect(swapDice(position({ 0: 2, 23: -2 }, [2, 2, 2, 2]))).toBe(false);
});

test("a quick tap takes the other die when the first one is blocked", () => {
  expect(quickMove(position({ 0: 2, 3: -2, 23: -2 }, [3, 1]), 0)).toEqual({ from: 0, to: 1 });
});

test("undo takes back one move at a time", () => {
  const game = position({ 0: 2, 23: -2 }, [3, 1]);
  const moves = [{ from: 0, to: 3 }, { from: 3, to: 4 }];
  for (const { from, to } of moves) game.makeMove("white", from, to);
  undoLast(game, moves);
  expect([game.points[3], game.remainingDice]).toEqual([1, [1]]);
  undoLast(game, moves.slice(0, 1));
  expect([game.points[0], game.remainingDice]).toEqual([2, [3, 1]]);
});

test("undo keeps the dice in the order the player gave them", () => {
  const game = position({ 0: 2, 23: -2 }, [3, 1]);
  swapDice(game);
  game.makeMove("white", 0, 1);
  undoLast(game, [{ from: 0, to: 1 }]);
  expect(game.remainingDice).toEqual([1, 3]);
});

test("resigning offers only what the winner could still need", () => {
  const game = new BackgammonGame();
  expect(resignChoices(game, "white", 7)).toEqual(["normal", "gammon", "backgammon"]);
  expect(resignChoices(game, "white", 2)).toEqual(["normal", "gammon"]);
  expect(resignChoices(game, "white", 1)).toEqual(["normal"]);
  game.whiteOff = 1;
  expect(resignChoices(game, "white", 7)).toEqual(["normal"]);
});
