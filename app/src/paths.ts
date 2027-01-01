import { indexOf, placeOf, type Place, type Target } from "./board";
import { afterMoves } from "../../server/src/engine/analyst";
import type { Move, PlayerColor, WinType } from "../../server/src/protocol";
import { BackgammonGame } from "../../server/src/rules";

/** Where one checker can go, with the steps that take it there: one for each die it uses. */
export type Paths = Map<number, Move[]>;

/** A checker may use several dice in one go, unless the way there makes a difference, such as hitting on one of two ways. */
export function pathsFrom(game: BackgammonGame, from: number): Paths {
  const paths: Paths = new Map();
  const results = new Map<number, string>();
  const unclear = new Set<number>();

  const explore = (current: BackgammonGame, at: number, steps: Move[]) => {
    for (const move of current.getLegalMoves()) {
      if (move.from !== at) continue;
      const next = BackgammonGame.restore(current.save());
      const { gameOver } = next.makeMove(next.turn, move.from, move.to);
      const way = [...steps, move];
      const { points, whiteBar, blackBar } = next;
      const result = JSON.stringify([points, whiteBar, blackBar]);
      const known = paths.get(move.to);
      if (!known || way.length < known.length) {
        paths.set(move.to, way);
        results.set(move.to, result);
      } else if (known.length === way.length && results.get(move.to) !== result) {
        unclear.add(move.to);
      }
      if (!gameOver && !isOff(move.to)) explore(next, move.to, way);
    }
  };
  explore(game, from, []);

  for (const to of unclear) if (paths.get(to)!.length > 1) paths.delete(to);
  return paths;
}

export function isOff(to: number): boolean {
  return to < 0 || to > 23;
}

/** The same for the board to show. */
export function targetsFrom(game: BackgammonGame, from: Place): Target[] {
  if (game.turnPhase !== "move" || from === "off") return [];
  const blot = game.turn === "white" ? -1 : 1;
  return [...pathsFrom(game, indexOf(from, game.turn))].map(([to, steps]) => ({
    place: placeOf(to, "to"), dice: steps.length, hits: !isOff(to) && game.points[to] === blot,
  }));
}

/** The move that a quick tap makes: with the first die if it can, or else with the other one. */
export function quickMove(game: BackgammonGame, from: number): Move | null {
  const moves = game.getLegalMoves().filter((move) => move.from === from);
  return moves.find((move) => dieOf(game, move) === game.dice[0]) ?? moves[0] ?? null;
}

/** Bearing off can take a higher die than the distance. */
function dieOf(game: BackgammonGame, { from, to }: Move): number {
  const distance = Math.abs(to - from);
  if (game.remainingDice.includes(distance)) return distance;
  return Math.min(...game.remainingDice.filter((die) => die > distance));
}

/** Takes back only the last of this turn's moves. */
export function undoLast(game: BackgammonGame, moves: Move[]): void {
  const { dice } = game;
  game.undoTurn(game.turn);
  // Keeps the order that the player gave the dice.
  if (dice[0] !== game.remainingDice[0]) game.remainingDice.reverse();
  for (const { from, to } of moves.slice(0, -1)) game.makeMove(game.turn, from, to);
}

/** The dice change places, which decides what a quick tap does. */
export function swapDice(game: BackgammonGame): boolean {
  if (game.turnPhase !== "move" || game.remainingDice.length !== 2 || game.dice[0] === game.dice[1]) return false;
  game.dice.reverse();
  game.remainingDice.reverse();
  return true;
}

const FACTORS: [WinType, number][] = [["normal", 1], ["gammon", 2], ["backgammon", 3]];

/** What a player can offer when giving up, from the smallest up. Every offer but the last needs an answer. */
export function resignChoices(game: BackgammonGame, player: PlayerColor, pointsToWin: number): WinType[] {
  const isSafe = (player === "white" ? game.whiteOff : game.blackOff) > 0;
  const last = FACTORS.findIndex(([type, factor]) => isSafe || type === "backgammon" || factor * game.doublingCube >= pointsToWin);
  return FACTORS.slice(0, last + 1).map(([type]) => type);
}

export type PlayedMove = Move & { hits: boolean };

/** Which of these moves, played one after another, would hit something. */
export function withHits(game: BackgammonGame, moves: Move[]): PlayedMove[] {
  return moves.map(({ from, to }, i) => {
    const { points } = afterMoves(game, moves.slice(0, i));
    return { from, to, hits: !isOff(to) && points[to] === (game.turn === "white" ? -1 : 1) };
  });
}
