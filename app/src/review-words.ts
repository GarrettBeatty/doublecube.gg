import type { PlayerColor } from "../../server/src/protocol";
import type { GameRecord } from "../../server/src/record";
import { afterMoves } from "../../server/src/engine/analyst";
import type { Position } from "../../server/src/engine/cells";
import { describePlay } from "./engine/notation";
import { costOf, luckOf, verdictOf, type Decision, type Review, type TurningPoint, type Verdict } from "./engine/review";
import { scoreOfSkill, skillOf, type SkillHistory } from "./engine/skill";
import type { PlayedMove } from "./paths";

export type NameOf = (color: PlayerColor) => string;
const VERDICTS: Record<Verdict, string> = { best: "Best move", fine: "Good move", mistake: "Mistake", blunder: "Blunder" };
// Less luck than this, in hundredths of a match, isn't worth mentioning.
const NOTICEABLE_LUCK = 5;

const hundredths = (chance: number) => Math.round(chance * 100);
/** Goes by the rounded number, because that's the one on screen. */
const isEven = (luck: number) => Math.abs(hundredths(luck)) < NOTICEABLE_LUCK;
const counted = (count: number, thing: string) => `${count} ${thing}${count === 1 ? "" : "s"}`;

/** What a player did, and what would have been better, such as "15/10" and "15/13, 4/1*". */
export function choicesOf({ kind, player, saidYes, shouldSayYes, played, best }: Decision): { did: string; better: string } {
  if (kind === "play") return { did: describePlay(played, player), better: describePlay(best, player) };
  const say = (yes: boolean) => (kind === "double" ? (yes ? "Double" : "Roll on") : yes ? "Accept" : "Drop");
  return { did: say(saidYes), better: say(shouldSayYes) };
}

/**
 * A difference between the two plays that can be seen on the board, or nothing. It is there to see, not the engine's
 * reason: that is only a number.
 */
export function differenceOf({ kind, player, played, best }: Decision, position: Position): string {
  if (kind !== "play") return "";
  const hits = (moves: PlayedMove[]) => moves.filter((move) => move.hits).length;
  if (hits(best) !== hits(played)) return hits(best) > hits(played) ? `The better move hits ${hits(played) ? "one more" : "a"} checker.` : "The better move doesn't hit as much.";
  const [mine, better] = [played, best].map((moves) => shapeOf(position, moves, player));
  if (better.off > mine.off) return `The better move takes ${counted(better.off - mine.off, "more checker")} off.`;
  const made = better.made.filter((point) => !mine.made.includes(point));
  if (made.length > mine.made.filter((point) => !better.made.includes(point)).length) return `The better move holds the ${Math.min(...made)} point.`;
  if (better.isMet && better.alone < mine.alone) return `The better move leaves ${counted(better.alone, "checker")} alone instead of ${mine.alone}.`;
  return "";
}

/** The points a player holds after some moves, by their own numbers, and how many checkers stand alone. */
function shapeOf(position: Position, moves: PlayedMove[], player: PlayerColor) {
  const after = afterMoves(position, moves);
  const isWhite = player === "white";
  const shape = { off: isWhite ? after.whiteOff : after.blackOff, made: [] as number[], alone: 0, isMet: after.whiteBar + after.blackBar > 0 };
  after.points.forEach((count, i) => {
    const own = isWhite ? count : -count;
    if (own >= 2) shape.made.push(isWhite ? 24 - i : i + 1);
    if (own === 1) shape.alone++;
  });
  // White moves up the numbers and Black down, so they still meet while a white checker is below a black one.
  shape.isMet ||= after.points.findIndex((count) => count > 0) < after.points.reduce((last, count, i) => (count < 0 ? i : last), -1);
  return shape;
}

/** Such as "Your move took 5% off your chance to win the match." */
export function describeCost({ kind, player, loss, unit }: Decision, matchLength: number, nameOf: NameOf): string {
  const whose = nameOf(player) === "You" ? "your" : `${nameOf(player)}'s`;
  const cost = hundredths(loss * unit);
  return `${whose[0].toUpperCase()}${whose.slice(1)} ${kind === "play" ? "move" : "choice"} took ${cost < 1 ? "less than 1" : cost}% off ${whose} chance to win the ${matchLength === 1 ? "game" : "match"}.`;
}

export function titleOf(decision: Decision): string {
  return VERDICTS[verdictOf(decision)];
}

export interface Summary { score: string; whose: string; dice: string; details: string; counts: Record<"good" | "mistake" | "blunder", number> }

/** @param viewer The one person who played, or null when two shared this device. */
export function summarize(review: Review, record: GameRecord, viewer: PlayerColor | null, nameOf: NameOf): Summary {
  const scoreText = (player: PlayerColor) => {
    const skill = skillOf(review, player);
    return skill.decisions === 0 ? "\u2013" : String(scoreOfSkill(skill));
  };
  const count = (...verdicts: Verdict[]) => review.decisions.filter((decision) => verdicts.includes(verdictOf(decision))).length;
  const counts = { good: count("best", "fine"), mistake: count("mistake"), blunder: count("blunder") };
  const what = record.matchLength === 1 ? "game" : "match";
  if (viewer) {
    const [luck, cost] = [luckOf(review, viewer), costOf(review, viewer)];
    const hasWon = (record.winner === 0) === (viewer === "white");
    return {
      score: scoreText(viewer), whose: "Your score", dice: describeDice(luck, cost, hasWon), counts,
      details: `They ${luck < 0 ? "cost" : "gave"} you ${Math.abs(hundredths(luck))}% of a ${what}, and your mistakes cost you ${hundredths(cost)}%.`,
    };
  }
  const luck = luckOf(review, "white");
  return {
    score: `${scoreText("white")} : ${scoreText("black")}`, whose: `${nameOf("white")} : ${nameOf("black")}`, counts,
    dice: isEven(luck) ? "The dice were about even." : `The dice favored ${nameOf(luck > 0 ? "white" : "black")}.`,
    details: isEven(luck) ? "" : `That was worth ${Math.abs(hundredths(luck))}% of a ${what}.`,
  };
}

function describeDice(luck: number, cost: number, hasWon: boolean): string {
  if (isEven(luck)) return "The dice were about even.";
  if (luck > 0) return hasWon ? "The dice were on your side." : "You had the better dice this time.";
  if (hasWon) return "You won against the dice!";
  return -luck > cost ? "The dice cost you this one." : "Bad dice, but your mistakes cost more.";
}

export function describeTrend(history: SkillHistory): string {
  if (history.count === 0) return "";
  const { games, recent, earlier } = history.trend();
  return earlier !== null ? `Last ${games} games: ${recent}. The ${games} before: ${earlier}.`
    : games === 1 ? "" // One game says nothing about a trend.
    : `Average over ${games} games: ${recent}.`;
}

/** Who is more likely to win the game. @param win White's chance. */
export function whoLeads(win: number, nameOf: NameOf): string {
  const percent = Math.round(100 * Math.max(win, 1 - win));
  return percent === 50 ? "Even" : `${nameOf(win > 0.5 ? "white" : "black")} ${percent}%`;
}

/** Such as "With this turn, your chance to win went from 62% to 31%." @param turn With White's chances. */
export function describeTurn({ before, after }: TurningPoint, side: PlayerColor, nameOf: NameOf): string {
  const [from, to] = [before, after].map((win) => `${Math.round(100 * (side === "white" ? win : 1 - win))}%`);
  return `With this turn, ${nameOf(side) === "You" ? "your" : `${nameOf(side)}'s`} chance to win went from ${from} to ${to}.`;
}
