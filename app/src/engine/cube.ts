import type { SavedMatch } from "../../../server/src/match";
import { opponentOf } from "../../../server/src/rules";
import type { PlayerColor } from "../../../server/src/protocol";
import { pipsLeft, SIDE, toCells, type Position } from "./cells";
import { noChances, type Chances, type ResultValues } from "./chances";

const MAX_LENGTH = 15;
/** The one assumption behind the match table: how many wins are gammons. */
const GAMMON_SHARE = 0.24;
/** How close a normal position is to doubling at exactly the right moment. */
const USUAL_LIVELINESS = 0.68;

type Holder = "nobody" | "me" | "them";

/**
 * What a position is worth with the doubling cube in play, as a chance of winning the match. It blends two simple
 * extremes: a cube that's never turned again, and one that both players always turn at exactly the right moment. Real
 * games fall in between.
 */
class CubeMath {
  // By stake
  private readonly myCashPoints = new Map<number, number>();
  private readonly theirCashPoints = new Map<number, number>();

  /** @param chanceAtScore My chance of winning the match, from the points each player needs. */
  constructor(
    private readonly chanceAtScore: (mine: number, theirs: number) => number,
    private readonly mine: number,
    private readonly theirs: number,
    private readonly chances: Chances,
  ) {}

  /** The match chance after winning this many points, or losing them when negative. */
  after(points: number): number {
    return points >= 0 ? this.chanceAtScore(this.mine - points, this.theirs) : this.chanceAtScore(this.mine, this.theirs + points);
  }

  value(stake: number, holder: Holder, liveliness: number): number {
    const { win } = this.chances;
    const dead = win * this.whenWon(stake) + (1 - win) * this.whenLost(stake);
    return liveliness * this.liveValue(win, stake, holder) + (1 - liveliness) * dead;
  }

  /** The match chance that a difference of 1 in a play's score is worth. */
  unit(stake: number): number {
    return (this.after(stake) - this.after(-stake)) / 2;
  }

  /** What the bigger results are worth at this stake and score. */
  values(stake: number): ResultValues {
    const unit = this.unit(stake);
    return {
      winGammon: (this.after(2 * stake) - this.after(stake)) / unit,
      winBackgammon: (this.after(3 * stake) - this.after(2 * stake)) / unit,
      loseGammon: (this.after(-stake) - this.after(-2 * stake)) / unit,
      loseBackgammon: (this.after(-2 * stake) - this.after(-3 * stake)) / unit,
    };
  }

  private whenWon(stake: number): number {
    return this.average(stake, this.chances.win, this.chances.winGammon, this.chances.winBackgammon);
  }

  private whenLost(stake: number): number {
    return this.average(-stake, 1 - this.chances.win, this.chances.loseGammon, this.chances.loseBackgammon);
  }

  private average(points: number, all: number, gammons: number, backgammons: number): number {
    if (all <= 0) return this.after(points);
    const [gammonShare, backgammonShare] = [gammons / all, backgammons / all];
    return (1 - gammonShare) * this.after(points) + (gammonShare - backgammonShare) * this.after(2 * points) + backgammonShare * this.after(3 * points);
  }

  /**
   * With perfectly timed doubles, the value runs in straight lines between certain loss, the point where they can cash
   * the game with a double, the point where I can, and certain win.
   */
  private liveValue(win: number, stake: number, holder: Holder): number {
    let [low, lowValue] = [0, this.whenLost(stake)];
    let [high, highValue] = [1, this.whenWon(stake)];
    if (holder !== "me" && this.theirs > stake) {
      const point = this.cashPoint(this.theirCashPoints, -stake, "me");
      if (win >= point) [low, lowValue] = [point, this.after(-stake)];
      else [high, highValue] = [point, this.after(-stake)];
    }
    if (holder !== "them" && this.mine > stake) {
      const point = this.cashPoint(this.myCashPoints, stake, "them");
      if (win <= point) {
        if (point < high) [high, highValue] = [point, this.after(stake)];
      } else if (point > low) [low, lowValue] = [point, this.after(stake)];
    }
    return high <= low ? highValue : lowValue + ((highValue - lowValue) * (win - low)) / (high - low);
  }

  /** The win chance at which it makes no difference whether a double is dropped. */
  private cashPoint(known: Map<number, number>, points: number, holder: Holder): number {
    const stake = Math.abs(points);
    let point = known.get(stake);
    if (point !== undefined) return point;
    let [low, high] = [0, 1];
    for (let i = 0; i < 14; i++) {
      const middle = (low + high) / 2;
      if (this.liveValue(middle, 2 * stake, holder) < this.after(points)) low = middle;
      else high = middle;
    }
    point = (low + high) / 2;
    known.set(stake, point);
    return point;
  }
}

/** The chance of winning a match from any score, between equal players, by the points each still needs. */
const { table, afterCrawford } = (() => {
  // With the opponent one point away, the trailer doubles at once, so each game is worth 2 points or 4.
  const afterCrawford = [1, 0.5];
  const trailing = (need: number) => (need <= 0 ? 1 : afterCrawford[need]);
  for (let need = 2; need <= MAX_LENGTH; need++) {
    afterCrawford.push(0.5 * ((1 - GAMMON_SHARE) * trailing(need - 2) + GAMMON_SHARE * trailing(need - 4)));
  }

  const table = Array.from({ length: MAX_LENGTH + 1 }, () => new Array<number>(MAX_LENGTH + 1).fill(0));
  table[1][1] = 0.5;
  for (let need = 2; need <= MAX_LENGTH; need++) {
    // The Crawford game itself is played without the cube.
    table[need][1] = 0.5 * ((1 - GAMMON_SHARE) * trailing(need - 1) + GAMMON_SHARE * trailing(need - 2));
    table[1][need] = 1 - table[need][1];
  }
  const start = { ...noChances(), win: 0.5, winGammon: 0.5 * GAMMON_SHARE, loseGammon: 0.5 * GAMMON_SHARE };
  for (let mine = 2; mine <= MAX_LENGTH; mine++) {
    for (let theirs = 2; theirs <= mine; theirs++) {
      const cube = new CubeMath((a, b) => (a <= 0 ? 1 : b <= 0 ? 0 : table[a][b]), mine, theirs, start);
      table[mine][theirs] = mine === theirs ? 0.5 : cube.value(1, "nobody", USUAL_LIVELINESS);
      table[theirs][mine] = 1 - table[mine][theirs];
    }
  }
  return { table, afterCrawford };
})();

/** @param crawfordPlayed True once the one game without the cube has been played. */
export function chanceToWinMatch(mine: number, theirs: number, crawfordPlayed: boolean): number {
  if (mine <= 0) return 1;
  if (theirs <= 0) return 0;
  if (crawfordPlayed && theirs === 1) return afterCrawford[mine];
  if (crawfordPlayed && mine === 1) return 1 - afterCrawford[theirs];
  return table[mine][theirs];
}

function mathFor(match: SavedMatch, me: PlayerColor, chances: Chances): CubeMath {
  const needs = (player: PlayerColor) => match.length - (player === "white" ? match.whiteScore : match.blackScore);
  const crawfordPlayed = match.crawfordPlayed || match.isCrawfordGame;
  return new CubeMath((mine, theirs) => chanceToWinMatch(mine, theirs, crawfordPlayed), needs(me), needs(opponentOf(me)), chances);
}

/** What each kind of result is worth to a player at the current score and stake. Without a match, every point counts the same. */
export function valuesFor(position: Position, match: SavedMatch | null, player: PlayerColor): ResultValues {
  if (!match) return { winGammon: 1, winBackgammon: 1, loseGammon: 1, loseBackgammon: 1 };
  return mathFor(match, player, noChances()).values(position.doublingCube);
}

/** The match chance that a difference of 1 in a play's score is worth to a player. */
export function scoreUnitFor(position: Position, match: SavedMatch, player: PlayerColor): number {
  return mathFor(match, player, noChances()).unit(position.doublingCube);
}

/** The ways a doubling decision can go, each as the doubling player's chance of winning the match. */
export interface CubeAdvice {
  noDouble: number;
  doubleTake: number;
  doubleDrop: number;
  /** The match chance that a difference of 1 in a play's score is worth, to compare the two kinds of decisions. */
  scoreUnit: number;
  shouldTake: boolean;
  shouldDouble: boolean;
  /** So far ahead that playing on for a gammon is worth more than the drop. */
  isTooGood: boolean;
}

/** @param position Before the roll. The player on turn is the one who may double. */
export function adviseCube(position: Position, match: SavedMatch, chances: Chances): CubeAdvice {
  const me = position.turn;
  const stake = position.doublingCube;
  const math = mathFor(match, me, chances);
  // Near the end of a race there's little time left to turn the cube at the right moment.
  const cells = toCells(position, me);
  const fewestPips = Math.min(pipsLeft(cells, 0), pipsLeft(cells, SIDE));
  const liveliness = USUAL_LIVELINESS * Math.max(0, Math.min(1, (fewestPips - 8) / 40));

  const noDouble = math.value(stake, position.cubeOwner === "none" ? "nobody" : position.cubeOwner === me ? "me" : "them", liveliness);
  const doubleTake = math.value(2 * stake, "them", liveliness);
  const doubleDrop = math.after(stake);
  // Certain results come out a hair apart when they are calculated in different ways.
  const shouldTake = doubleTake <= doubleDrop + 1e-7;
  return {
    noDouble, doubleTake, doubleDrop, shouldTake,
    scoreUnit: math.unit(stake),
    // Asks for a small gain, so nobody turns a cube that no longer matters.
    shouldDouble: Math.min(doubleTake, doubleDrop) > noDouble + 0.0005,
    isTooGood: !shouldTake && noDouble >= doubleDrop,
  };
}
