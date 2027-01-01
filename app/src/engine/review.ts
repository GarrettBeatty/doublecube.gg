import type { SavedMatch } from "../../../server/src/match";
import type { Move, PlayerColor } from "../../../server/src/protocol";
import { EventType, type GameRecord } from "../../../server/src/record";
import { opponentOf } from "../../../server/src/rules";
import type { PlayedMove } from "../paths";
import { timelineOf } from "../timeline";
import { afterMoves, type Analyst, type Effort } from "../../../server/src/engine/analyst";
import { toCells, type Position } from "../../../server/src/engine/cells";
import { scoreOf } from "../../../server/src/engine/chances";
import { adviseCube, scoreUnitFor, valuesFor } from "../../../server/src/engine/cube";

export type Verdict = "best" | "fine" | "mistake" | "blunder";

/** One choice a player made in a finished game, next to what the engine would have done. */
export interface Decision {
  /** How to play a roll, whether to double before it, or whether to accept a double. */
  kind: "play" | "double" | "answer";
  player: PlayerColor;
  /** Where in the game's timeline to look at it. */
  stop: number;
  dice: number[];
  /** Only for plays. */
  played: PlayedMove[];
  best: PlayedMove[];
  /** Only for doubles and answers: what the player did, and what was right. */
  saidYes: boolean;
  shouldSayYes: boolean;
  /** What it cost, where 1 is the value of a plain win compared with an even game. */
  loss: number;
  /** The chance of winning the match that a loss of 1 stands for, at this score and stake. */
  unit: number;
  /** Only for plays: how far the best one stood out from the next at first sight. */
  lead: number;
}

export interface Review {
  /** In the order they were made. Forced plays, and doubles that nobody would consider, are left out. */
  decisions: Decision[];
  /**
   * Every roll but the first. `luck` says how kind it was to the player who rolled it, as the chance of winning the match
   * that it gained or cost. `win` is that player's chance of winning the game just before it.
   */
  rolls: { player: PlayerColor; stop: number; luck: number; win: number }[];
}

// A quick look is enough to approve a decision. Anything it finds fault with gets a full one.
const WORTH_A_SECOND_LOOK = 0.01;

export function verdictOf({ loss }: { loss: number }): Verdict {
  return loss < 0.01 ? "best" : loss < 0.04 ? "fine" : loss < 0.1 ? "mistake" : "blunder";
}

/** The match as it stood when a recorded game began. */
export function matchOf({ matchLength, whiteScore, blackScore, gameNumber, isCrawfordGame }: Pick<GameRecord, "matchLength" | "whiteScore" | "blackScore" | "gameNumber" | "isCrawfordGame">): SavedMatch {
  // Someone one point from winning means that this is the Crawford game, or that it has been played.
  const isOneAway = matchLength > 1 && Math.max(whiteScore, blackScore) === matchLength - 1;
  return { length: matchLength as SavedMatch["length"], whiteScore, blackScore, gameNumber, isCrawfordGame, crawfordPlayed: isOneAway && !isCrawfordGame };
}

/**
 * Judges every real choice that the given players had, and how lucky both sides' rolls were.
 * @param onProgress Hears how much is done, from 0 to 1.
 */
export function reviewGame(record: GameRecord, players: PlayerColor[], analyst: Analyst, onProgress: (done: number) => void = () => {}): Review {
  const match = matchOf(record);
  const stops = timelineOf(record);
  const review: Review = { decisions: [], rolls: [] };
  const last = stops.length - 1;

  /** The position before the roll or double that a stop shows. */
  const before = (stop: number, player: PlayerColor): Position => ({ ...stops[stop - 1].position, turn: player, remainingDice: [] });

  for (let stop = 1; stop <= last; stop++) {
    onProgress(stop / last);
    const event = stops[stop].event!;
    const player = event.player === 0 ? "white" : "black";
    if (event.type === EventType.double) judgeCube(stop, player, true);
    if (event.type !== EventType.roll) continue;
    // The roll that opened the game also decided who began, so it isn't counted.
    if (stop > 1) {
      // After a double was accepted, the decision has already been judged.
      if (stops[stop - 1].event!.type !== EventType.take) judgeCube(stop, player, false);
      judgeLuck(stop, player);
    }
    if (players.includes(player)) judgePlay(stop, player);
  }
  return review;

  function judgePlay(stop: number, player: PlayerColor): void {
    const { position, dice } = stops[stop];
    let next = stop + 1;
    while (next <= last && stops[next].event!.type === EventType.move) next++;
    const played = stops.slice(stop + 1, next).map(({ event }): Move => ({ from: event!.a, to: event!.b }));
    // Someone who resigned halfway through a turn never finished the decision.
    if (played.length === 0 || (next <= last && stops[next].event!.type === EventType.resign && !endsTurn(next))) return;

    const glance = analyst.rankPlays(position, match, 0);
    if (glance.length < 2) return; // There was nothing to choose.
    const result = toCells(afterMoves(position, played), player).join();
    let [loss, best]: [number, Move[]] = [0, played];
    for (const effort of [1, 2] as Effort[]) {
      const ranking = analyst.rankPlays(position, match, effort, played);
      const own = ranking.find(({ cells }) => cells.join() === result);
      if (!own) return;
      loss = Math.max(0, ranking[0].score - own.score);
      best = loss > 0 ? ranking[0].moves : played;
      if (loss < WORTH_A_SECOND_LOOK) break;
    }
    review.decisions.push({
      kind: "play", player, stop, dice, loss, saidYes: false, shouldSayYes: false,
      played: withHits(position, played), best: withHits(position, best),
      unit: scoreUnitFor(position, match, player), lead: glance[0].score - glance[1].score,
    });
  }

  /** Whether the turn was over before the resignation at a stop. Ending a turn isn't a stop, so the events tell. */
  function endsTurn(stop: number): boolean {
    return record.events[record.events.indexOf(stops[stop].event!) - 1].type === EventType.endTurn;
  }

  function judgeCube(stop: number, player: PlayerColor, isDouble: boolean): void {
    const position = before(stop, player);
    if (!record.cubeEnabled || position.doublingCube >= 64 || (position.cubeOwner !== "none" && position.cubeOwner !== player)) return;
    const other = opponentOf(player);
    const answer = isDouble ? stops[stop + 1]?.event?.type : undefined;
    const isAnswered = (answer === EventType.take || answer === EventType.drop) && players.includes(other);
    if (!players.includes(player) && !isAnswered) return;

    const shared = { dice: [], played: [], best: [], lead: 0 };
    let decisions: Decision[] = [];
    for (const effort of [1, 2] as Effort[]) {
      const advice = adviseCube(position, match, analyst.judge(position, match, effort));
      const { doubleTake, doubleDrop, noDouble, scoreUnit: unit, shouldDouble, shouldTake } = advice;
      const lossOf = (saidYes: boolean, shouldSayYes: boolean, gain: number) => (saidYes === shouldSayYes ? 0 : Math.abs(gain) / unit);
      decisions = [];
      if (players.includes(player)) {
        // The position before a roll is only on screen at the end of the turn before it.
        decisions.push({ ...shared, kind: "double", player, stop: isDouble ? stop : stop - 1, unit, saidYes: isDouble, shouldSayYes: shouldDouble, loss: lossOf(isDouble, shouldDouble, Math.min(doubleTake, doubleDrop) - noDouble) });
      }
      if (isAnswered) {
        const saidYes = answer === EventType.take;
        decisions.push({ ...shared, kind: "answer", player: other, stop, unit, saidYes, shouldSayYes: shouldTake, loss: lossOf(saidYes, shouldTake, doubleDrop - doubleTake) });
      }
      if (decisions.every(({ loss }) => loss < WORTH_A_SECOND_LOOK)) break;
    }
    // Rolling on when doubling was out of the question isn't much of a decision.
    review.decisions.push(...decisions.filter(({ kind, saidYes, shouldSayYes }) => kind === "answer" || saidYes || shouldSayYes));
  }

  /**
   * Compares the best play of a roll with the average over all 21 rolls. Both are judged at first sight, one roll
   * ahead, so that luck evens out exactly.
   */
  function judgeLuck(stop: number, player: PlayerColor): void {
    const position = before(stop, player);
    const chances = analyst.judge(position, match, 1);
    const expected = scoreOf(chances, valuesFor(position, match, player));
    const gain = analyst.rankPlays(stops[stop].position, match, 0)[0].score - expected;
    review.rolls.push({ player, stop, luck: gain * scoreUnitFor(position, match, player), win: chances.win });
  }
}

function withHits(position: Position, moves: Move[]): PlayedMove[] {
  let now = position;
  return moves.map((move) => {
    const hits = now.points[move.to] === (position.turn === "white" ? -1 : 1);
    now = afterMoves(now, [move]);
    return { ...move, hits };
  });
}

/** The decisions that weren't good, in the order they were made. */
export function mistakesOf({ decisions }: Review): Decision[] {
  return decisions.filter(({ loss }) => loss >= 0.04);
}

/** One player's chance of winning, from the first roll to the end, each with the stop in the timeline it belongs to. */
export function chancesOf({ rolls }: Review, player: PlayerColor, last: number, hasWon: boolean): { stop: number; win: number }[] {
  return [{ stop: 0, win: 0.5 }, ...rolls.map((roll) => ({ stop: roll.stop, win: roll.player === player ? roll.win : 1 - roll.win })), { stop: last, win: hasWon ? 1 : 0 }];
}

/** From how big a change in the chance to win a roll counts as a turning point, and how many of them are worth showing. */
const SWING = 0.1;
const MOST_TURNS = 4;

export interface TurningPoint { stop: number; before: number; after: number }

/**
 * The turns that changed the game the most, in order. Each point is from just before a roll, so the change up to the
 * next one came with that roll and how it was played. The end of the game is none: everyone knows about it.
 */
export function turningPointsOf(points: { stop: number; win: number }[]): TurningPoint[] {
  return points.slice(0, -2).map(({ stop, win }, i) => ({ stop, before: win, after: points[i + 1].win }))
    .filter(({ before, after }) => Math.abs(after - before) >= SWING)
    .sort((a, b) => Math.abs(b.after - b.before) - Math.abs(a.after - a.before))
    .slice(0, MOST_TURNS)
    .sort((a, b) => a.stop - b.stop);
}

/** The best play that stood out the most from the alternatives, if there is one. */
export function highlight({ decisions }: Review): Decision | undefined {
  return decisions.filter((decision) => decision.kind === "play" && verdictOf(decision) === "best").sort((a, b) => b.lead - a.lead)[0];
}

/** How much better a player's dice were than the opponent's, as a chance of winning the match. It adds up, so it can pass 1. */
export function luckOf({ rolls }: Review, player: PlayerColor): number {
  return rolls.reduce((sum, roll) => sum + (roll.player === player ? roll.luck : -roll.luck), 0);
}

/** What a player's decisions cost altogether, on the same scale as luck. */
export function costOf({ decisions }: Review, player: PlayerColor): number {
  return decisions.reduce((sum, { player: own, loss, unit }) => sum + (own === player ? loss * unit : 0), 0);
}
