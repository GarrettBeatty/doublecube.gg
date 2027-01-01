import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import type { Move } from "../../server/src/protocol";
import { afterMoves } from "../src/engine/analyst";
import { toCells } from "../src/engine/cells";
import { verdictOf } from "../src/engine/review";
import { copyFrom } from "../src/import";
import { describeForOthers, PuzzleAnswers, PUZZLES_KEY } from "../src/puzzle/answers";
import { judgePuzzle } from "../src/puzzle/judge";
import { numberOn, puzzleNumber, readPlay, readPuzzles, setUpPuzzle, writePlay } from "../src/puzzle/puzzle";
import { newAnalyst } from "./engine-cases";

const puzzles = readPuzzles(readFileSync(new URL("../../unity-client/Assets/Resources/Puzzles/daily.txt", import.meta.url), "utf8"));
const analyst = newAnalyst();
const judge = (number: number, played?: Move[]) => judgePuzzle(analyst, setUpPuzzle(puzzles[number - 1]), played);

test("a puzzle belongs to a date on the player's own calendar", () => {
  expect(numberOn(new Date(2026, 11, 31, 0, 0, 0))).toBe(1);
  expect(numberOn(new Date(2026, 11, 31, 23, 59, 59))).toBe(1);
  expect(numberOn(new Date(2027, 0, 1))).toBe(2);
  // Also across the days that are an hour shorter or longer.
  expect(numberOn(new Date(2027, 6, 1, 0, 30))).toBe(183);
  expect(numberOn(new Date(2027, 11, 31, 12))).toBe(366);
  expect(numberOn(new Date(1970, 0, 1))).toBe(1);
});

test("there are puzzles until the end of 2028, and then they start over", () => {
  expect(puzzles.length).toBe(numberOn(new Date(2028, 11, 29)));
  expect(puzzleNumber(puzzles, puzzles.length + 1)).toBe(puzzles[0]);
  expect(new Set(puzzles).size).toBe(puzzles.length);
});

test("every puzzle is a complete position with a choice", () => {
  for (const puzzle of puzzles) {
    const { points, whiteBar, blackBar, whiteOff, blackOff, turnPhase } = setUpPuzzle(puzzle);
    expect(points.reduce((sum, n) => sum + Math.max(0, n), whiteBar + whiteOff)).toBe(15);
    expect(points.reduce((sum, n) => sum + Math.max(0, -n), blackBar + blackOff)).toBe(15);
    expect([turnPhase, whiteOff < 15 && blackOff < 15, setUpPuzzle(puzzle).getLegalMoves().length > 0]).toEqual(["move", true, true]);
  }
});

test("reads positions from the player's side, and refuses damaged ones", () => {
  const { points, blackBar, whiteBar, remainingDice } = setUpPuzzle("aBbCbEC--aA------bbbb--aA- 31");
  expect([blackBar, whiteBar, points[23], points[0], points[22]]).toEqual([1, 0, 2, 1, -2]);
  expect(remainingDice).toEqual([3, 1]);
  const empty = "-".repeat(26);
  for (const text of ["", `${empty} 31x`, `${empty} 71`, `A${empty.slice(1)} 31`, `${empty.slice(1)}a 31`, `-OO${empty.slice(3)} 31`, `-?${empty.slice(2)} 31`]) expect(() => setUpPuzzle(text)).toThrow();
});

test.each([1, 2, 90, 181, 272, 365, 730])("puzzle %i has one best play", (number) => {
  const { best } = judge(number);
  expect(verdictOf(judge(number, best))).toBe("best");
  // The best of the others at first sight.
  const position = setUpPuzzle(puzzles[number - 1]);
  const result = (moves: Move[]) => toCells(afterMoves(position, moves), "white").join();
  const second = analyst.rankPlays(position, null, 0).find(({ moves }) => result(moves) !== result(best))!.moves;
  const { loss, best: shown } = judge(number, second);
  expect(loss).toBeGreaterThanOrEqual(0.04);
  expect(shown).toEqual(best);
  // Stored answers can be read again.
  expect(readPlay(puzzles[number - 1], writePlay(puzzles[number - 1], best))).toEqual(best);
});

test("stored plays have to be whole turns", () => {
  const play = writePlay(puzzles[1], judge(2).best);
  for (const text of ["", "nonsense", play.split(",")[0]]) expect(readPlay(puzzles[1], text)).toBeNull();
});

const answered = (...numbers: number[]) => PuzzleAnswers.fromText(numbers.map((number) => `${number}:500:0.1,0.2`).join(";"));

test("a streak counts days in a row, waits for today, and survives travel and wrong clocks", () => {
  expect(answered().streakOn(5)).toBe(0);
  expect(answered(1, 3, 4, 5).streakOn(5)).toBe(3);
  expect(answered(3, 4, 5).streakOn(6)).toBe(3);
  expect(answered(3, 4, 5).streakOn(7)).toBe(0);
  expect(answered(3, 4, 5).streakOn(4)).toBe(3);
  const answers = answered(8, 9, 10, 900, 1);
  expect([answers.streakOn(900), answers.streakOn(1), answers.streakOn(11)]).toEqual([1, 1, 3]);
});

test("the first answer counts, and damage is skipped", () => {
  const answers = PuzzleAnswers.fromText("5:500:0.1,0.2;4:0:1.1;x:1:2;7;8:-3:;:::");
  answers.add({ number: 5, loss: 0, play: "1.1" });
  expect(answers.answerTo(5)).toEqual({ number: 5, loss: 0.05, play: "0.1,0.2" });
  expect([answers.answerTo(7), answers.answerTo(8)]).toEqual([undefined, undefined]);
  expect(answers.toText()).toBe("4:0:1.1;5:500:0.1,0.2");
});

test("answers from the Unity game come along, next to those already given here", () => {
  const storage = new Map([[PUZZLES_KEY, "2:0:5.1"]]);
  const access = { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => void storage.set(key, value) };
  copyFrom(new Map([["obg_puzzles", "1:300:0.1,0.2;2:900:0.3"]]), access, 2);
  expect(storage.get(PUZZLES_KEY)).toBe("1:300:0.1,0.2;2:900:0.3");
});

test("sharing says how close it was, without the play", () => {
  const [green, white] = ["\u{1F7E9}", "\u2B1C"];
  expect(describeForOthers(12, 0, 5)).toBe(`DoubleCube daily puzzle #12\n${green.repeat(5)} Found the best play!\n5 days in a row\n`);
  expect(describeForOthers(12, 0.05, 1)).toBe(`DoubleCube daily puzzle #12\n${green.repeat(2)}${white.repeat(3)} 47/100\n`);
  expect(describeForOthers(12, 2, 1)).toContain(`${white.repeat(5)} 0/100`);
  expect(describeForOthers(1, 0.0101, 1)).toContain(green.repeat(4) + white);
});
