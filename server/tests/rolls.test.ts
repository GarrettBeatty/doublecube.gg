import { expect, it } from "vitest";
import { chanceOf, type Tally } from "../src/rolls.js";

const tally = (faces: number[], rolls: number, doubles: number): Tally => ({ faces, rolls, doubles });

it("says how likely fair dice are to be that uneven", () => {
  // The chances are from a table of the chi-squared distribution: 11.07 with five degrees of freedom is 5%, 15.09 is 1%.
  const off = (difference: number) => Math.sqrt((difference * 1000) / 2);
  for (const [difference, chance] of [[11.0705, 0.05], [15.0863, 0.01], [4.3515, 0.5]]) {
    const d = off(difference);
    expect(chanceOf(tally([1000 + d, 1000 - d, 1000, 1000, 1000, 1000], 3000, 500))).toBeCloseTo(Math.min(1, 2 * chance), 3);
  }
  // Doubles: 1.96 standard deviations are 5%, after half a double for counting in whole numbers.
  const spread = Math.sqrt((3600 * 5) / 36);
  for (const sign of [1, -1]) expect(chanceOf(tally([1200, 1200, 1200, 1200, 1200, 1200], 3600, 600 + sign * (1.96 * spread + 0.5)))).toBeCloseTo(0.1, 3);
  expect(chanceOf(tally([1200, 1200, 1200, 1200, 1200, 1200], 3600, 600))).toBe(1);
  expect(chanceOf(tally([10, 10, 10, 10, 10, 9], 29, 5))).toBeNull();
});

it("rarely calls fair dice unusual", () => {
  let unusual = 0;
  let state = 1;
  const die = () => Math.floor(((state = (state * 48271) % 2147483647) / 2147483647) * 6);
  for (let player = 0; player < 2000; player++) {
    const counts = tally([0, 0, 0, 0, 0, 0], 300, 0);
    for (let i = 0; i < 300; i++) {
      const [a, b] = [die(), die()];
      counts.faces[a]++;
      counts.faces[b]++;
      if (a === b) counts.doubles++;
    }
    if (chanceOf(counts)! < 0.05) unusual++;
  }
  expect(unusual / 2000).toBeGreaterThan(0.025);
  expect(unusual / 2000).toBeLessThan(0.06);
});
