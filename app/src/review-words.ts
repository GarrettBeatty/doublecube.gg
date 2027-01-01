import type { PlayerColor } from "../../server/src/protocol";
import type { GameRecord } from "../../server/src/record";
import { describePlay } from "./engine/notation";
import { costOf, luckOf, verdictOf, type Decision, type Review, type Verdict } from "./engine/review";
import { scoreOfSkill, skillOf, type SkillHistory } from "./engine/skill";

export type NameOf = (color: PlayerColor) => string;
const VERDICTS: Record<Verdict, string> = { best: "Best", fine: "Fine", mistake: "Mistake", blunder: "Blunder" };
// Less luck than this, in hundredths of a match, isn't worth mentioning.
const NOTICEABLE_LUCK = 5;
const LUCK_SCALE = "100 turns a sure loss into a win";

const hundredths = (chance: number) => Math.round(chance * 100);
/** Goes by the rounded number, because that's the one on screen. */
const isEven = (luck: number) => Math.abs(hundredths(luck)) < NOTICEABLE_LUCK;
const counted = (count: number, thing: string) => `${count} ${thing}${count === 1 ? "" : "s"}`;

function signed(chance: number): string {
  const number = hundredths(chance);
  return number > 0 ? `+${number}` : number < 0 ? `\u2212${-number}` : "0";
}

export function describeDecision(decision: Decision, nameOf: NameOf): string {
  const { kind, player, saidYes, shouldSayYes, played, best } = decision;
  const name = nameOf(player);
  const isRight = verdictOf(decision) === "best";
  if (kind === "play") return `${name} played ${describePlay(played, player)}.${isRight ? "" : ` Best: ${describePlay(best, player)}.`}`;
  const [did, better] = kind === "double"
    ? [saidYes ? "doubled" : "didn't double", shouldSayYes ? "double" : "wait"]
    : [saidYes ? "accepted" : "dropped", shouldSayYes ? "accept" : "drop"];
  return isRight ? `${name} ${did}, rightly.` : `${name} ${did}. Better: ${better}.`;
}

/** Such as "Mistake · You played 8/5. Best: 13/10." */
export function describeVerdict(decision: Decision, nameOf: NameOf): string {
  return `${VERDICTS[verdictOf(decision)]} \u00b7 ${describeDecision(decision, nameOf)}`;
}

export function titleOf(decision: Decision, isHighlight: boolean): string {
  return `${isHighlight ? "Well played" : VERDICTS[verdictOf(decision)]} \u00b7 ${decision.kind === "play" ? `Roll ${decision.dice.join("-")}` : "Doubling"}`;
}

export interface Summary { score: string; whose: string; dice: string; details: string; decisions: string }

/** @param viewer The one person who played, or null when two shared this device. */
export function summarize(review: Review, record: GameRecord, viewer: PlayerColor | null, nameOf: NameOf): Summary {
  const scoreText = (player: PlayerColor) => {
    const skill = skillOf(review, player);
    return skill.decisions === 0 ? "\u2013" : String(scoreOfSkill(skill));
  };
  const count = (...verdicts: Verdict[]) => review.decisions.filter((decision) => verdicts.includes(verdictOf(decision))).length;
  const decisions = review.decisions.length === 0 ? "There were no real decisions in this game."
    : `${count("best", "fine")} of ${review.decisions.length} decisions were good, with ${counted(count("mistake"), "mistake")} and ${counted(count("blunder"), "blunder")}.`;
  if (viewer) {
    const [luck, cost] = [luckOf(review, viewer), costOf(review, viewer)];
    const hasWon = (record.winner === 0) === (viewer === "white");
    return {
      score: scoreText(viewer), whose: "Your score", dice: describeDice(luck, cost, hasWon), decisions,
      details: `Luck ${signed(luck)}, your mistakes ${signed(-cost)}. ${LUCK_SCALE}.`,
    };
  }
  const luck = luckOf(review, "white");
  return {
    score: `${scoreText("white")} : ${scoreText("black")}`, whose: `${nameOf("white")} : ${nameOf("black")}`, decisions,
    dice: isEven(luck) ? "The dice were about even." : `The dice favored ${nameOf(luck > 0 ? "white" : "black")}.`,
    details: `Luck ${signed(Math.abs(luck))}. ${LUCK_SCALE}.`,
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
    : games === 1 ? "Review more games to see how you're doing over time."
    : `Average over ${games} games: ${recent}.`;
}
