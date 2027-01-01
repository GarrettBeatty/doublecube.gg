import type { Move } from "../../../server/src/protocol";
import { BackgammonGame } from "../../../server/src/rules";

/** The date of puzzle number 1. Changing it would give people another puzzle than their friends with an older version. */
const FIRST_DATE = Date.UTC(2026, 11, 31);
const DAY = 24 * 60 * 60 * 1000;
const CHECKERS = 15;

/** One puzzle to a line. Empty lines and ones that start with # are skipped. */
export function readPuzzles(text: string): string[] {
  return text.split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("#"));
}

/**
 * The number of a day's puzzle. A day is a date on the player's own calendar, so the puzzle changes at midnight where
 * they are. A clock set before the first one gets the first one.
 */
export function numberOn(time: Date): number {
  return Math.max(1, (Date.UTC(time.getFullYear(), time.getMonth(), time.getDate()) - FIRST_DATE) / DAY + 1);
}

/** After the last puzzle they start over. */
export function puzzleNumber(puzzles: string[], number: number): string {
  return puzzles[(number - 1) % puzzles.length];
}

/**
 * Sets up a puzzle, such as "-BB-BCb--b---a--A-abbbbB-A 52": the other player's bar, then the points as the player to
 * move numbers them, from 1 to 24, then that player's own bar. Capitals are the player's checkers and small letters the
 * other's, with A for one, B for two and so on. Checkers that aren't there have been borne off. The player is always
 * White, and there is no doubling in a puzzle.
 */
export function setUpPuzzle(text: string): BackgammonGame {
  const match = /^([a-o-][A-Oa-o-]{24}[A-O-]) ([1-6])([1-6])$/.exec(text);
  if (!match) throw new Error(`"${text}" is not a puzzle.`);
  const places = [...match[1]].map((letter) => (letter === "-" ? 0 : letter < "a" ? letter.charCodeAt(0) - 64 : 96 - letter.charCodeAt(0)));
  const count = (sign: 1 | -1) => places.reduce((sum, n) => sum + Math.max(0, sign * n), 0);
  const [whiteOff, blackOff] = [CHECKERS - count(1), CHECKERS - count(-1)];
  if (whiteOff < 0 || blackOff < 0) throw new Error(`"${text}" has too many checkers.`);
  const dice = [Number(match[2]), Number(match[3])];
  const game = new BackgammonGame(undefined, true, false);
  game.loadState({
    points: Array.from({ length: 24 }, (_, point) => places[24 - point]), whiteBar: places[25], blackBar: 0 - places[0], whiteOff, blackOff,
    turn: "white", dice, remainingDice: dice[0] === dice[1] ? [...dice, ...dice] : dice, turnPhase: "move",
  });
  return game;
}

/** Writes a play as the starting point and die of each move, such as "11.5,16.2", the way the Unity game does. */
export function writePlay(text: string, moves: Move[]): string {
  const game = setUpPuzzle(text);
  return moves.map(({ from, to }) => {
    const before = [...game.remainingDice];
    game.makeMove("white", from, to);
    for (const die of game.remainingDice) before.splice(before.indexOf(die), 1);
    return `${from}.${before[0]}`;
  }).join();
}

/** Null when the text isn't a whole legal turn here. */
export function readPlay(text: string, play: string): Move[] | null {
  const game = setUpPuzzle(text);
  const moves: Move[] = [];
  for (const part of play.split(",")) {
    const match = /^(-?\d+)\.([1-6])$/.exec(part);
    if (!match) return null;
    const from = Number(match[1]);
    const to = Math.min(24, from + Number(match[2]));
    if (!game.getLegalMoves().some((move) => move.from === from && move.to === to)) return null;
    game.makeMove("white", from, to);
    moves.push({ from, to });
  }
  return game.getLegalMoves().length === 0 ? moves : null;
}
