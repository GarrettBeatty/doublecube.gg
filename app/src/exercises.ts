import { BackgammonGame } from "../../server/src/rules";
import type { Position } from "../../server/src/engine/cells";
import { describePlay } from "./engine/notation";
import { mistakesOf, type Decision, type Review } from "./engine/review";
import type { PlayedMove } from "./paths";
import { differenceOf } from "./review-words";

/** Only plays: with two answers to a double, the one that was wrong gives the other away. */
export function exercisesOf(review: Review): Decision[] {
  return mistakesOf(review).filter(({ kind }) => kind === "play");
}

/** The position before a play, with the whole roll still to play. */
export function setUp({ player, dice }: Decision, position: Position): BackgammonGame {
  const game = new BackgammonGame(undefined, true, false);
  game.loadState({ ...structuredClone(position), turn: player, dice: [...dice], remainingDice: dice[0] === dice[1] ? [...dice, ...dice] : [...dice], turnPhase: "move" });
  return game;
}

/** A nudge that leaves something to find: what the better move achieves, or else one of its steps. */
export function hintFor(exercise: Decision, position: Position): string {
  const { player, played, best } = exercise;
  const difference = differenceOf(exercise, position);
  if (difference) return difference;
  const isNew = (move: PlayedMove) => !played.some(({ from, to }) => from === move.from && to === move.to);
  return `One step of the better move is ${describePlay([best.find(isNew) ?? best.at(-1)!], player)}.`;
}

/** What to say about a try that wasn't good enough, next to the play from the game. */
export function describeTry(loss: number, before: number): string {
  // The same position has the same value, whatever order the checkers moved in.
  if (Math.abs(loss - before) < 1e-6) return "That's what was played in the game.";
  return loss < before ? "Better than in the game, but there is a better move still." : "That isn't it.";
}
