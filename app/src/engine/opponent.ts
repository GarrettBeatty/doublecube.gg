import type { SavedMatch } from "../../../server/src/match";
import { opponentOf } from "../../../server/src/rules";
import type { Move, PlayerColor, WinType } from "../../../server/src/protocol";
import type { Analyst, Effort } from "./analyst";
import { BAR, furthest, pipsLeft, SIDE, toCells, type Position } from "./cells";
import { scoreOf, shifted, turned, won, type Chances } from "./chances";
import { adviseCube, valuesFor } from "./cube";

/**
 * The computer at one level of difficulty. All levels hear the same opinion from the engine. The weaker ones misjudge it
 * a little, each in their own way, so close decisions go wrong often and obvious ones rarely: much like people.
 */
interface Level {
  effort: Effort;
  /** The typical size of their misjudgements, in points. */
  blur: number;
  /** The worst play they would ever consider, compared with the best one, in points. */
  worstMistake: number;
  // How much each habit adds to a play's score, in points
  running?: number;
  hitting?: number;
  blocking?: number;
  safety?: number;
  /** How much they overrate their winning chances when deciding to double or to take. */
  hope: number;
  /** How much their feeling for winning chances wobbles in cube decisions. */
  cubeBlur: number;
}

/** From level 1 to 5. */
const LEVELS: Level[] = [
  // Moves and hopes.
  { effort: 0, blur: 0.38, worstMistake: 1.3, running: 0.5, hope: 0, cubeBlur: 0.15 },
  // Always in a hurry. Leaves checkers exposed.
  { effort: 0, blur: 0.14, worstMistake: 0.8, running: 0.9, safety: -0.05, hope: 0.03, cubeBlur: 0.08 },
  // Patient and careful, especially with the cube.
  { effort: 0, blur: 0.07, worstMistake: 0.4, safety: 0.05, hope: -0.05, cubeBlur: 0.03 },
  // Hits, blocks and doubles at every chance.
  { effort: 1, blur: 0.012, worstMistake: 0.2, hitting: 0.04, blocking: 0.02, hope: 0.03, cubeBlur: 0.01 },
  // The full engine: no habits and no mistakes of its own.
  { effort: 2, blur: 0, worstMistake: 0.5, hope: 0, cubeBlur: 0 },
];

/** How much more than an offer to resign the game has to be worth, where a plain win is worth 1. The engine is never quite certain. */
const WORTH_PLAYING_ON_FOR = 0.05;
const FACTORS: Record<WinType, number> = { normal: 1, gammon: 2, backgammon: 3 };

export class Opponent {
  private readonly level: Level;

  /** @param level From 1 to 5. */
  constructor(level: number, private readonly analyst: Analyst, private readonly random: () => number = Math.random) {
    this.level = LEVELS[level - 1];
  }

  /** The chosen moves, in order. Empty when the roll can't be played. */
  chooseMoves(position: Position, match: SavedMatch): Move[] {
    const plays = this.analyst.rankPlays(position, match, this.level.effort);
    const worst = plays[0].score - this.level.worstMistake;
    let [chosen, best] = [plays[0], -Infinity];
    for (const play of plays) {
      if (play.score < worst) continue;
      const score = play.score + this.misjudge(play.cells);
      if (score > best) [chosen, best] = [play, score];
    }
    return chosen.moves;
  }

  /** For the player on turn. */
  offersDouble(position: Position, match: SavedMatch): boolean {
    return adviseCube(position, match, this.feel(this.analyst.judge(position, match, this.level.effort))).shouldDouble;
  }

  /** For the other player. */
  takesDouble(position: Position, match: SavedMatch): boolean {
    // Hope makes a player overrate their own side, so the taker's view has to be turned around.
    const asTaker = this.feel(turned(this.analyst.judge(position, match, this.level.effort)));
    return adviseCube(position, match, turned(asTaker)).shouldTake;
  }

  /** Plays on only when that is worth more than what's on offer. */
  acceptsResign(position: Position, match: SavedMatch, type: WinType, me: PlayerColor): boolean {
    const chances = this.analyst.judge(position, match, this.level.effort);
    const mine = position.turn === me ? chances : turned(chances);
    // The engine can be wrong about results as rare as these, but this much is certain.
    if (!canLoseBackgammon(position, opponentOf(me))) mine.winBackgammon = 0;
    const values = valuesFor(position, match, me);
    return scoreOf(won(FACTORS[type]), values) >= scoreOf(mine, values) - WORTH_PLAYING_ON_FOR;
  }

  /** How much more, or less, they like a play than they should. */
  private misjudge(cells: Int8Array): number {
    const { blur, running = 0, hitting = 0, blocking = 0, safety = 0 } = this.level;
    return (blur && blur * this.wobble())
      - (running * pipsLeft(cells, 0)) / 100
      + hitting * cells[SIDE + BAR]
      + (blocking && blocking * Math.max(0, longestBlock(cells) - 2))
      - (safety && safety * exposedCheckers(cells));
  }

  private feel(chances: Chances): Chances {
    const { hope, cubeBlur } = this.level;
    return shifted(chances, hope + (cubeBlur && cubeBlur * this.wobble()));
  }

  /** A bell-shaped random number, mostly between -1 and 1. */
  private wobble(): number {
    let sum = 0;
    for (let i = 0; i < 6; i++) sum += this.random() - 0.5;
    return sum * 1.414;
  }
}

function longestBlock(cells: Int8Array): number {
  let [longest, current] = [0, 0];
  for (let i = 1; i <= 24; i++) {
    current = cells[i] >= 2 ? current + 1 : 0;
    longest = Math.max(longest, current);
  }
  return longest;
}

/** Lone checkers that a single die could hit. */
function exposedCheckers(cells: Int8Array): number {
  let exposed = 0;
  for (let i = 1; i <= 24; i++) {
    if (cells[i] !== 1) continue;
    for (let from = Math.max(0, i - 6); from < i; from++) {
      if (cells[SIDE + 25 - from] === 0) continue;
      exposed++;
      break;
    }
  }
  return exposed;
}

/** Whether a player has a checker on the bar or in the opponent's home, or could still be hit. */
function canLoseBackgammon(position: Position, loser: PlayerColor): boolean {
  if (position.whiteBar > 0 || position.blackBar > 0) return true;
  const cells = toCells(position, loser);
  const [back, theirBack] = [furthest(cells, 0), furthest(cells, SIDE)];
  return back + theirBack > 25 || back > 18;
}
