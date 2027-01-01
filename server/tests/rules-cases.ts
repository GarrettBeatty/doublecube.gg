import type { PlayerColor } from "../src/protocol.js";
import type { GameRecord } from "../src/record.js";
import { BackgammonGame } from "../src/rules.js";

/**
 * shared/rules-cases.json: situations that the server's rules and the game's (RulesAgreementTests.cs) must both judge
 * the same way. Everything is written as text, so that both can read it with a few lines:
 *
 * - position: the 24 points, White's and Black's checkers on the bar, then those borne off
 * - moves: "from-to" in order of from and to, separated by spaces
 */
export interface RulesCases {
  positions: PositionCase[];
  games: GameCase[];
  wins: WinCase[];
  matches: MatchCase[];
  /** Finished online games as the server keeps them. The game has to be able to replay every one. */
  records: RecordCase[];
}

export interface RecordCase {
  record: GameRecord;
  end: string;
}

/** One roll: which moves are legal first, and in how many orders the whole turn can be played. */
export interface PositionCase {
  position: string;
  turn: string;
  dice: string;
  moves: string;
  /** 0 when it wasn't counted, for doubles, which have too many. */
  waysToPlay: number;
}

/** A whole game from the opening. Each step is "turn dice: legal moves > the move played", or just "turn dice: " for no legal move. */
export interface GameCase {
  steps: string[];
  end: string;
  winner: string;
  winType: string;
}

/** The last checker comes off: what is that worth? */
export interface WinCase {
  position: string;
  turn: string;
  dice: string;
  move: string;
  cube: number;
  winType: string;
  points: number;
}

/** Each step is "winner points: white score, black score, is over, and for the next game: is Crawford, is the cube in play". */
export interface MatchCase {
  length: number;
  steps: string[];
}

type Board = Pick<BackgammonGame, "points" | "whiteBar" | "blackBar" | "whiteOff" | "blackOff">;

export function boardText(game: Board): string {
  return [...game.points, game.whiteBar, game.blackBar, game.whiteOff, game.blackOff].join(",");
}

export function fromText(position: string, turn: string, dice: string, cube = 1): BackgammonGame {
  const n = position.split(",").map(Number);
  const rolled = dice.split(",").map(Number);
  const game = new BackgammonGame(undefined, true);
  game.loadState({
    points: n.slice(0, 24),
    whiteBar: n[24],
    blackBar: n[25],
    whiteOff: n[26],
    blackOff: n[27],
    turn: turn as PlayerColor,
    dice: rolled,
    remainingDice: rolled[0] === rolled[1] ? [...rolled, ...rolled] : rolled,
    doublingCube: cube,
    turnPhase: "move",
  });
  return game;
}

export function legalMoves(game: BackgammonGame): string {
  return game
    .getLegalMoves()
    .sort((a, b) => a.from - b.from || a.to - b.to)
    .map(({ from, to }) => `${from}-${to}`)
    .join(" ");
}

/** "-1-4" is from the bar, and "3--1" bears off. */
export function parseMove(move: string): [number, number] {
  const [, from, to] = /^(-?\d+)-(-?\d+)$/.exec(move)!;
  return [Number(from), Number(to)];
}

export function countWays(game: BackgammonGame): number {
  const moves = game.getLegalMoves();
  if (moves.length === 0) return 1;
  return moves.reduce((total, { from, to }) => {
    const next = BackgammonGame.restore(game.save());
    next.makeMove(next.turn, from, to);
    return total + countWays(next);
  }, 0);
}
