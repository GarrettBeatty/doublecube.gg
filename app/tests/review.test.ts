import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import type { GameRecord } from "../../server/src/record";
import { chancesOf, costOf, highlight, luckOf, mistakesOf, reviewGame, turningPointsOf, verdictOf, type Decision } from "../src/engine/review";
import { scoreOfSkill, SkillHistory, skillOf } from "../src/engine/skill";
import { choicesOf, describeCost, describeTurn, differenceOf, summarize, titleOf, whoLeads } from "../src/review-words";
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
  const mistakes = mistakesOf(review);
  expect(mistakes.length).toBeGreaterThan(2);
  expect(mistakes.every(({ loss }) => loss >= 0.04)).toBe(true);
  expect(verdictOf(highlight(review)!)).toBe("best");
  expect(luckOf(review, "white")).toBeCloseTo(-luckOf(review, "black"));
  expect(costOf(review, "white")).toBeGreaterThan(0);
  expect(titleOf(mistakes[0])).toMatch(/^(Mistake|Blunder)$/);
  expect(describeCost(mistakes[0], 5, name)).toMatch(/^Your (move|choice) took (\d+|less than 1)% off your chance to win the match\.$/);
  const summary = summarize(review, record, "white", name);
  expect(summary.whose).toBe("Your score");
  const { good, mistake, blunder } = summary.counts;
  expect(good + mistake + blunder).toBe(review.decisions.length);
  expect(mistake + blunder).toBe(mistakes.length);
}, 60_000);

test("follows the chance to win through the game", () => {
  const { record } = cases[0];
  const review = reviewGame(record, ["white"], analyst);
  const last = timelineOf(record).length - 1;
  const [white, black] = [chancesOf(review, "white", last, false), chancesOf(review, "black", last, true)];
  expect(white[0]).toEqual({ stop: 0, win: 0.5 });
  expect(white.at(-1)).toEqual({ stop: last, win: 0 });
  expect(white.length).toBe(review.rolls.length + 2);
  white.forEach(({ stop, win }, i) => {
    expect(win + black[i].win).toBeCloseTo(1);
    expect(stop).toBeGreaterThanOrEqual(white[Math.max(0, i - 1)].stop);
  });
}, 60_000);

test("finds the turns that changed the game", () => {
  const points = [0.5, 0.52, 0.3, 0.35, 0.6, 0.9, 0.1, 0.25, 0.9, 1].map((win, i) => ({ stop: 3 * i, win }));
  // The four biggest changes, each at the roll it came with, and not the end of the game.
  expect(turningPointsOf(points)).toEqual([
    { stop: 9, before: 0.35, after: 0.6 }, { stop: 12, before: 0.6, after: 0.9 }, { stop: 15, before: 0.9, after: 0.1 }, { stop: 21, before: 0.25, after: 0.9 },
  ]);
  expect(turningPointsOf([{ stop: 0, win: 0.5 }, { stop: 4, win: 0.58 }, { stop: 9, win: 0 }])).toEqual([]);
  expect(describeTurn({ stop: 15, before: 0.9, after: 0.1 }, "white", name)).toBe("With this turn, your chance to win went from 90% to 10%.");
  expect(describeTurn({ stop: 15, before: 0.9, after: 0.1 }, "black", name)).toBe("With this turn, Computer's chance to win went from 10% to 90%.");
  expect([0.63, 0.28, 0.502].map((win) => whoLeads(win, name))).toEqual(["You 63%", "Computer 72%", "Even"]);
});

test("says what sets the better move apart, as far as it can be seen", () => {
  const points = Array(24).fill(0);
  Object.assign(points, { 9: 1, 12: 1, 20: 3, 18: 2, 23: -1, 10: -3 });
  const position = { points, whiteBar: 0, blackBar: 0, whiteOff: 0, blackOff: 0, turn: "white" as const, remainingDice: [], doublingCube: 1, cubeOwner: "none" as const };
  const move = (from: number, to: number, hits = false) => ({ from, to, hits });
  const play = (played: object[], best: object[]) => ({ kind: "play", player: "white", played, best } as Decision);
  const hit = play([move(9, 14)], [move(9, 11), move(20, 23, true)]);
  expect(differenceOf(hit, position)).toBe("The better move hits a checker.");
  expect(choicesOf(hit)).toEqual({ did: "15/10", better: "15/13, 4/1*" });
  expect(differenceOf(play([move(9, 14)], [move(9, 12)]), position)).toBe("The better move holds the 12 point.");
  expect(differenceOf(play([move(20, 21), move(18, 19)], [move(20, 22)]), position)).toBe("The better move holds the 6 point.");
  expect(differenceOf(play([move(9, 14)], [move(9, 13)]), position)).toBe("");
  expect(choicesOf({ kind: "answer", saidYes: false, shouldSayYes: true } as Decision)).toEqual({ did: "Drop", better: "Accept" });
});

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
