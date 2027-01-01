import { describe, expect, test } from "vitest";
import type { SavedMatch } from "../../server/src/match";
import type { Effort } from "../../server/src/engine/analyst";
import type { Position } from "../../server/src/engine/cells";
import type { Chances } from "../../server/src/engine/chances";
import { adviseCube, chanceToWinMatch, valuesFor } from "../../server/src/engine/cube";
import { describePlay } from "../src/engine/notation";
import { after, cases, newAnalyst } from "./engine-cases";

const analyst = newAnalyst();

/**
 * Where gammons are worth nothing at the score, several plays can be equally good, and rounding decides which one is
 * looked at further. So only the chances that count are compared.
 */
function expectSame(chances: Chances, expected: number[], state: Position, match: SavedMatch): void {
  const values = Object.values(valuesFor(state, match, state.turn));
  Object.values(chances).forEach((chance, n) => {
    if (n === 0 || Math.abs(values[n - 1]) > 0.01) expect(Math.abs(chance - expected[n])).toBeLessThan(0.0005);
  });
}

describe.each([0, 1, 2] as Effort[])("looking %i rolls ahead, it agrees with the engine in C#", (effort) => {
  test("about plays", () => {
    let leftOut = 0;
    for (const { state, match, plays } of cases) {
      const ranking = analyst.rankPlays(state, match, effort);
      for (const [i, expected] of plays[effort].entries()) {
        expect(Math.abs(ranking[i].score - expected.score)).toBeLessThan(0.0005);
        const play = ranking.find((play) => play.cells.join() === after(state, expected.moves));
        if (!play) {
          leftOut++;
          continue;
        }
        expect(Math.abs(play.score - expected.score)).toBeLessThan(0.0005);
        expectSame(play.chances, expected.chances, state, match);
      }
    }
    // With many equally good plays, such as in a lost game, rounding decides which ones are looked at further.
    expect(leftOut).toBeLessThanOrEqual(5);
  }, 120_000);

  test("about positions and doubling", () => {
    for (const { state, match, positions } of cases) {
      const chances = analyst.judge(state, match, effort);
      expectSame(chances, positions[effort].chances, state, match);
      const { noDouble, doubleTake, doubleDrop } = adviseCube(state, match, chances);
      [noDouble, doubleTake, doubleDrop].forEach((value, n) => expect(Math.abs(value - positions[effort].advice[n])).toBeLessThan(0.001));
    }
  }, 120_000);
});

test("knows the chances of winning a match", () => {
  for (let mine = 1; mine <= 7; mine++) {
    for (let theirs = 1; theirs <= 7; theirs++) {
      expect(chanceToWinMatch(mine, theirs, false) + chanceToWinMatch(theirs, mine, false)).toBeCloseTo(1);
      if (mine > 1) expect(chanceToWinMatch(mine, theirs, false)).toBeLessThan(chanceToWinMatch(mine - 1, theirs, false));
    }
  }
  expect(chanceToWinMatch(2, 1, true)).toBeCloseTo(0.5);
});

test("writes plays down like the books", () => {
  const play = [[-1, 3, true], [11, 13, false], [13, 15, false]].map(([from, to, hits]) => ({ from: Number(from), to: Number(to), hits: Boolean(hits) }));
  expect(describePlay(play, "white")).toBe("bar/21*, 13/9");
  expect(describePlay([{ from: 5, to: -1, hits: false }, { from: 5, to: -1, hits: false }], "black")).toBe("6/off(2)");
});
