import type { Move } from "../../server/src/protocol";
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
