import type { SavedMatch } from "../../../server/src/match";
import type { Move } from "../../../server/src/protocol";
import { afterMoves, type Analyst } from "../../../server/src/engine/analyst";
import { toCells, type Position } from "../../../server/src/engine/cells";
import { verdictOf } from "../engine/review";

export interface Judgement { loss: number; best: Move[] }

/**
 * Compares an answer with the best play, just as game review does.
 * @param position With the dice still to play.
 * @param played A whole turn, or nothing to find only the best play.
 */
export function judgePlay(analyst: Analyst, position: Position, match: SavedMatch | null, played?: Move[]): Judgement {
  const ranking = analyst.rankPlays(position, match, 2, played);
  if (!played) return { loss: 0, best: ranking[0].moves };
  const result = toCells(afterMoves(position, played), position.turn).join();
  const loss = Math.max(0, ranking[0].score - ranking.find(({ cells }) => cells.join() === result)!.score);
  // The same position may have been reached in another order.
  return { loss, best: verdictOf({ loss }) === "best" ? played : ranking[0].moves };
}

/** Without a match, a gammon is worth two games and a backgammon three, which is how the puzzles were chosen. */
export function judgePuzzle(analyst: Analyst, position: Position, played?: Move[]): Judgement {
  return judgePlay(analyst, position, null, played);
}
