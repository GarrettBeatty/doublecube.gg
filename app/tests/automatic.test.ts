import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { BackgammonGame } from "../../server/src/rules";
import { Automatic, canDouble, forcedMove, type Step } from "../src/automatic";

/** White to play. Negative counts are Black's. */
function position(points: Record<number, number>, dice: number[], rest: object = {}): BackgammonGame {
  const game = new BackgammonGame(undefined, true);
  game.loadState({ points: Array.from({ length: 24 }, (_, i) => points[i] ?? 0), turn: "white", dice: dice.slice(0, 2), remainingDice: dice, turnPhase: "move", ...rest });
  return game;
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** Plays one turn by itself. @param off The settings that are switched off. */
function setUp(game: BackgammonGame, off: string[] = []) {
  const steps: Step[] = [];
  const state = { isInterrupted: false, moves: 0 };
  const automatic = new Automatic({
    game: () => (game.turn === "white" ? game : null),
    moveCount: () => state.moves,
    isInterrupted: () => state.isInterrupted,
    act(step) {
      steps.push(step);
      if (step === "roll") return;
      if (step === "done") game.endTurn("white");
      else { game.makeMove("white", step.from, step.to); state.moves++; }
      automatic.plan();
    },
  }, { getItem: (key) => (off.some((part) => key.endsWith(part)) ? "off" : null) });
  return { automatic, steps, state };
}

test("a move is forced when it is the only one, or when every way ends the same", () => {
  expect(forcedMove(position({ 0: 1, 8: -2 }, [3, 5]))).not.toBeNull();
  // Two checkers and two dice: there is a choice.
  expect(forcedMove(position({ 0: 1, 5: 1, 23: -2 }, [3, 1]))).toBeNull();
  // The last two checkers go off, whichever is first.
  expect(forcedMove(position({ 22: 1, 23: 1, 0: -2 }, [6, 5], { whiteOff: 13 }))).not.toBeNull();
  // One checker that passes an enemy blot on only one of the two ways.
  expect(forcedMove(position({ 0: 1, 3: -1, 23: -2 }, [3, 1]))).toBeNull();
  expect(forcedMove(position({ 0: 1, 1: -2, 3: -2, 23: -2 }, [3, 1]))).toBeNull();
});

test("only rolls by itself when doubling isn't possible", () => {
  const roll = (rest: object) => position({ 0: 2, 23: -2 }, [], { turnPhase: "roll", ...rest });
  expect(canDouble(roll({}))).toBe(true);
  expect(canDouble(roll({ cubeOwner: "white", doublingCube: 2 }))).toBe(true);
  for (const rest of [{ cubeOwner: "black", doublingCube: 2 }, { cubeEnabled: false }, { cubeOwner: "white", doublingCube: 64 }]) expect(canDouble(roll(rest))).toBe(false);

  const own = setUp(roll({}));
  own.automatic.plan();
  vi.runAllTimers();
  expect(own.steps).toEqual([]);
  const theirs = setUp(roll({ cubeOwner: "black", doublingCube: 2 }));
  theirs.automatic.plan();
  vi.runAllTimers();
  expect(theirs.steps).toEqual(["roll"]);
  const off = setUp(roll({ cubeEnabled: false }), ["auto-roll"]);
  off.automatic.plan();
  vi.runAllTimers();
  expect(off.steps).toEqual([]);
});

test("plays a forced turn to its end", () => {
  const { automatic, steps } = setUp(position({ 0: 1, 3: -2, 23: -2 }, [3, 1]));
  automatic.plan();
  vi.runAllTimers();
  expect(steps).toEqual([{ from: 0, to: 1 }, { from: 1, to: 4 }, "done"]);
});

test("only calls a move forced when it is", () => {
  expect(setUp(position({ 0: 1, 3: -2, 23: -2 }, [3, 1])).automatic.plan()).toBe(true);
  expect(setUp(position({ 0: 1, 5: 1, 23: -2 }, [3, 1])).automatic.plan()).toBe(false);
  expect(setUp(position({ 0: 2, 23: -2 }, [], { turnPhase: "roll", cubeEnabled: false })).automatic.plan()).toBe(false);
});

test("leaves the turn open after a move of the player's own, and after an undo", () => {
  const game = position({ 0: 1, 3: -2, 23: -2 }, [3, 1]);
  const { automatic, steps, state } = setUp(game);
  game.makeMove("white", 0, 1);
  state.moves++;
  automatic.plan();
  vi.runAllTimers();
  expect(steps).toEqual([{ from: 1, to: 4 }]);

  automatic.stop();
  game.undoTurn("white");
  state.moves = 0;
  expect(automatic.plan()).toBe(false);
  automatic.begin();
  expect(automatic.plan()).toBe(true);
});

test("waits while something is in the way", () => {
  const { automatic, steps, state } = setUp(position({ 0: 1, 3: -2, 23: -2 }, [3, 1]));
  state.isInterrupted = true;
  automatic.plan();
  vi.advanceTimersByTime(20_000);
  expect(steps).toEqual([]);
  state.isInterrupted = false;
  vi.advanceTimersByTime(1000);
  expect(steps.length).toBeGreaterThan(0);
});

test("a choice is found quickly, also with a double", () => {
  const game = new BackgammonGame(undefined, true);
  game.loadState({ turn: "white", dice: [1, 1], remainingDice: [1, 1, 1, 1], turnPhase: "move" });
  const start = performance.now();
  expect(forcedMove(game)).toBeNull();
  expect(performance.now() - start).toBeLessThan(100);
});
