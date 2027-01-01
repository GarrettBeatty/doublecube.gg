import type { SavedMatch } from "../../../server/src/match";
import type { Move } from "../../../server/src/protocol";
import { LENGTH, OFF, SIDE, toCells, toPoint, type Position } from "./cells";
import { add, noChances, scoreOf, turned, turnedValues, type Chances, type ResultValues } from "./chances";
import { valuesFor } from "./cube";
import type { Brain } from "./network";
import { Plays } from "./plays";

/** How many rolls to look ahead. */
export type Effort = 0 | 1 | 2;

/** One way to play a roll, and what it leads to. */
export interface RankedPlay {
  moves: Move[];
  chances: Chances;
  /**
   * How good it is at the current match score, where 1 is a certain plain win and -1 a certain plain loss. Differences
   * between plays are what matters.
   */
  score: number;
  /** The position afterwards, with the mover's checkers first. */
  cells: Int8Array;
}

// Looking ahead rarely rescues a play that seems much worse than the best at first sight.
const CUTS = [{ most: 8, margin: 0.16 }, { most: 4, margin: 0.06 }];

const ROLLS = [1, 2, 3, 4, 5, 6].flatMap((high) => Array.from({ length: high }, (_, i) => ({
  dice: i + 1 === high ? [high, high, high, high] : [high, i + 1],
  weight: (i + 1 === high ? 1 : 2) / 36,
})));

/** Judges positions: by itself, or by looking ahead over every possible roll. */
export class Analyst {
  private readonly plays = new Plays();
  private readonly replies = new Plays();
  private readonly deepReplies = new Plays();

  constructor(private readonly brain: Brain) {}

  /**
   * Ranks the ways to play the dice that are left, best first. Plays that are clearly worse are left out, except when
   * not looking ahead. A roll that can't be played gives one play without moves.
   * @param alsoJudge Moves that finish the turn, whose play must be in the ranking however bad it is.
   */
  rankPlays(position: Position, match: SavedMatch | null, effort: Effort, alsoJudge?: Move[]): RankedPlay[] {
    const values = valuesFor(position, match, position.turn);
    this.plays.find(toCells(position, position.turn), 0, position.remainingDice);
    const wanted = alsoJudge && toCells(afterMoves(position, alsoJudge), position.turn).join();
    let ranking = Array.from({ length: this.plays.count }, (_, result): RankedPlay => {
      const cells = this.plays.results.slice(result * LENGTH, (result + 1) * LENGTH);
      const chances = turned(this.brain.judge(cells, 0, true));
      return { moves: this.movesOf(result, position), chances, score: scoreOf(chances, values), cells };
    });
    const kept = ranking.find((play) => play.cells.join() === wanted);
    const sort = () => ranking.sort((a, b) => b.score - a.score);
    sort();

    for (let depth = 1; depth <= effort && ranking.length > 1; depth++) {
      const { most, margin } = CUTS[depth - 1];
      // Scores from different depths can't be compared, so only the plays examined stay in the running.
      const best = ranking[0].score;
      ranking = ranking.filter((play, i) => (i < most && play.score >= best - margin) || play === kept);
      for (const play of ranking) {
        play.chances = turned(this.lookAhead(play.cells, 0, true, turnedValues(values), depth));
        play.score = scoreOf(play.chances, values);
      }
      sort();
    }
    return ranking;
  }

  /** How the player about to roll stands. */
  judge(position: Position, match: SavedMatch, effort: Effort): Chances {
    return this.lookAhead(toCells(position, position.turn), 0, false, valuesFor(position, match, position.turn), effort);
  }

  /**
   * Averages over the best play of each of the 21 rolls. Two rolls ahead, those plays are still chosen at first sight.
   * @param values What the results are worth to the player about to roll, which decides their best plays.
   */
  private lookAhead(cells: Int8Array, start: number, isSecond: boolean, values: ResultValues, depth: number): Chances {
    const [roller, other] = isSecond ? [start + SIDE, start] : [start, start + SIDE];
    if (depth === 0 || cells[other + OFF] === 15) return this.brain.judge(cells, start, isSecond);

    const position = new Int8Array(LENGTH);
    position.set(cells.subarray(roller, roller + SIDE));
    position.set(cells.subarray(other, other + SIDE), SIDE);
    const replies = depth === 2 ? this.replies : this.deepReplies;
    const average = noChances();
    for (const { dice, weight } of ROLLS) {
      replies.find(position, 0, dice);
      let best = noChances();
      let [bestScore, bestReply] = [-Infinity, 0];
      for (let i = 0; i < replies.count; i++) {
        const chances = turned(this.brain.judge(replies.results, i * LENGTH, true));
        const score = scoreOf(chances, values);
        if (score > bestScore) [best, bestScore, bestReply] = [chances, score, i];
      }
      if (depth === 2) best = turned(this.lookAhead(replies.results, bestReply * LENGTH, true, turnedValues(values), 1));
      add(average, best, weight);
    }
    return average;
  }

  private movesOf(result: number, { turn }: Position): Move[] {
    return this.plays.stepsOf(result).map(({ from, die }) => ({ from: toPoint(from, turn), to: toPoint(Math.max(OFF, from - die), turn) }));
  }
}

/** Where everything stands after moves that are known to be legal. */
export function afterMoves(position: Position, moves: Move[]): Position {
  const after = { ...position, points: [...position.points] };
  const isWhite = position.turn === "white";
  const own = isWhite ? 1 : -1;
  for (const { from, to } of moves) {
    if (from < 0) after.whiteBar--;
    else if (from > 23) after.blackBar--;
    else after.points[from] -= own;

    if (to > 23) after.whiteOff++;
    else if (to < 0) after.blackOff++;
    else if (after.points[to] === -own) {
      after.points[to] = own;
      if (isWhite) after.blackBar++;
      else after.whiteBar++;
    } else after.points[to] += own;
  }
  return after;
}
