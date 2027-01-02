import { expect, test } from "vitest";
import { compareWithFairDice, zoneOf } from "../src/fair-dice";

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
