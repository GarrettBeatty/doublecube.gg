import { expect, test } from "vitest";
import { compareLuck, compareWithFairDice, zoneOf } from "../src/fair-dice";

test("knows where 95 of 100 fair results are", () => {
  // Counted in 200,000 games of 43 rolls with another program.
  expect(zoneOf(86, 1 / 6)).toEqual([8, 21]);
  expect(zoneOf(42, 1 / 6)).toEqual([3, 12]);
  expect(zoneOf(0, 1 / 6)).toEqual([0, 0]);
  const [from, to] = zoneOf(4000, 1 / 6);
  expect([from > 610 && from < 630, to > 704 && to < 722]).toEqual([true, true]);
});

test("finds the place of a game among fair ones", () => {
  const { asUneven, outside, games, place } = compareWithFairDice([14, 13, 14, 9, 22, 14], 43);
  expect(asUneven).toBeCloseTo(0.288, 1);
  expect(outside).toBeGreaterThan(0.1);
  expect(outside).toBeLessThan(0.4);
  expect([games.length, place]).toEqual([100, 100 - Math.round(100 * asUneven)]);
  expect(compareWithFairDice([14, 13, 14, 9, 22, 14], 43).games).toEqual(games);
});

test("puts the most even game first and a loaded one last", () => {
  expect(compareWithFairDice([10, 10, 10, 10, 10, 10], 30)).toMatchObject({ asUneven: 1, place: 0 });
  expect(compareWithFairDice([0, 0, 0, 0, 0, 60], 30)).toMatchObject({ asUneven: 0, place: 99 });
  for (const rolls of [1, 2, 2000]) expect(compareWithFairDice([rolls, rolls, 0, 0, 0, 0], rolls).games.every(Number.isFinite)).toBe(true);
});

test("compares what both players rolled", () => {
  const game = "63 11 66 53 62 43 41 54 51 43 66 32 54 55 65 52 52 51 52 52 11 31 61 65 52 31 62 43 61 64 53 53 32 51 51 52 44 53 51 32 22 53 66";
  const rolls = game.split(" ").map((roll, i) => ({ player: i % 2, listed: [Number(roll[0]), Number(roll[1])] as [number, number] }));
  const { points, asFarApart } = compareLuck(rolls);
  expect(points).toEqual([207, 158]);
  // 0.082 in 200,000 games with another program
  expect(Math.abs(asFarApart - 0.082)).toBeLessThan(0.015);
  expect(compareLuck(rolls.slice(0, 1))).toEqual({ points: [0, 0], asFarApart: 1 });
});
