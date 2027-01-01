import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import type { GameRecord } from "../../server/src/record";
import { costliest, costOf, highlight, luckOf, reviewGame, verdictOf, type Decision } from "../src/engine/review";
import { scoreOfSkill, SkillHistory, skillOf } from "../src/engine/skill";
import { describeVerdict, summarize } from "../src/review-words";
import { timelineOf } from "../src/timeline";
import { newAnalyst } from "./engine-cases";

interface Case {
  record: GameRecord;
  decisions: Pick<Decision, "kind" | "player" | "saidYes" | "shouldSayYes" | "loss" | "unit">[];
  luck: number[];
  scores: [number, number];
}
/** What the review in C# says about the same games, written by `engine-trainer/run.sh reviews`. */
const cases: Case[] = JSON.parse(readFileSync(new URL("review-cases.json", import.meta.url), "utf8"));
const analyst = newAnalyst();
const name = (color: string) => (color === "white" ? "You" : "Computer");

test.each(cases.map((_, n) => n))("says the same about game %i as the review in C#", (n) => {
  const { record, decisions, luck, scores } = cases[n];
  const progress: number[] = [];
  const review = reviewGame(record, ["white", "black"], analyst, (done) => progress.push(done));
  expect(progress.at(-1)).toBe(1);

  expect(review.decisions.map(({ kind, player }) => `${kind} ${player}`)).toEqual(decisions.map(({ kind, player }) => `${kind} ${player}`));
  review.decisions.forEach((decision, i) => {
    const { loss, unit, saidYes, shouldSayYes } = decisions[i];
    expect(decision).toMatchObject({ saidYes, shouldSayYes });
    expect(Math.abs(decision.loss - loss)).toBeLessThan(0.001);
    expect(Math.abs(decision.unit - unit)).toBeLessThan(0.001);
  });
  expect(review.rolls.length).toBe(luck.length);
  review.rolls.forEach((roll, i) => expect(Math.abs(roll.luck - luck[i])).toBeLessThan(0.001));
  expect(Math.abs(scoreOfSkill(skillOf(review, "white")) - scores[0])).toBeLessThanOrEqual(1);
  expect(Math.abs(scoreOfSkill(skillOf(review, "black")) - scores[1])).toBeLessThanOrEqual(1);

  // Each decision points to where it can be seen.
  const stops = timelineOf(record);
  for (const { kind, stop, dice } of review.decisions) if (kind === "play") expect(stops[stop].dice).toEqual(dice);
}, 60_000);

test("sums a game up for the one who played it", () => {
  const { record } = cases[0];
  const review = reviewGame(record, ["white"], analyst);
  expect(review.decisions.every(({ player }) => player === "white")).toBe(true);
  const worst = costliest(review, 3);
  expect(worst.length).toBe(3);
  expect(worst[0].loss).toBeGreaterThanOrEqual(worst[1].loss);
  expect(verdictOf(highlight(review)!)).toBe("best");
  expect(luckOf(review, "white")).toBeCloseTo(-luckOf(review, "black"));
  expect(costOf(review, "white")).toBeGreaterThan(0);
  expect(describeVerdict(worst[0], name)).toMatch(/^(Mistake|Blunder) · You /);
  const summary = summarize(review, record, "white", name);
  expect(summary.whose).toBe("Your score");
  expect(summary.decisions).toMatch(/^\d+ of \d+ decisions were good, with \d+ mistakes? and \d+ blunders?\.$/);
}, 60_000);

test("leaves out a turn that was given up halfway", () => {
  const { record } = cases[1];
  const roll = record.events.findIndex(({ type }, i) => i > 30 && type === 0);
  const events = [...record.events.slice(0, roll + 2), { type: 7 as const, player: record.events[roll].player, a: 1, b: 0, die: 0 }];
  const stop = timelineOf({ ...record, events }).length - 3;
  expect(reviewGame({ ...record, events }, ["white", "black"], analyst).decisions.some((decision) => decision.kind === "play" && decision.stop === stop)).toBe(false);
}, 60_000);

test("compares games in the order they were played, and survives storage", () => {
  const history = new SkillHistory();
  history.add(1, { decisions: 4, loss: 0 });
  expect(history.count).toBe(0);
  // Reviewed newest first: later games were better.
  for (let game = 4; game >= 1; game--) history.add(game, { decisions: 10, loss: 1 / game });
  const { games, recent, earlier } = history.trend();
  expect(games).toBe(2);
  expect(recent).toBeGreaterThan(earlier!);
  expect(SkillHistory.fromText(history.toText()).latestScores(9)).toEqual(history.latestScores(9));
  expect(SkillHistory.fromText("nonsense;1:2;5:20:100;-3:9:x").count).toBe(1);
  expect(SkillHistory.fromText(null).count).toBe(0);
  for (let game = 10; game < 200; game++) history.add(game, { decisions: 10, loss: 0 });
  expect(history.count).toBe(100);
});
