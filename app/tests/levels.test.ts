import { expect, test } from "vitest";
import { Opponent } from "../../server/src/engine/opponent";
import { after, cases, newAnalyst } from "./engine-cases";

const TYPES = ["normal", "gammon", "backgammon"] as const;

test.each([1, 2, 3, 4, 5])("level %i decides like the one in C#", (level) => {
  const analyst = newAnalyst();
  const opponent = new Opponent(level, analyst, () => 0.5);
  const judge = analyst.judge.bind(analyst);
  let known: ReturnType<typeof judge> | undefined;
  // Each of the five questions about a position looks at the same chances.
  analyst.judge = (...question) => ({ ...(known ??= judge(...question)) });
  let different = 0;
  for (const { state, match, levels } of cases) {
    known = undefined;
    const expected = levels[level - 1];
    const answers = [
      after(state, opponent.chooseMoves(state, match).map(({ from, to }) => [from, to])),
      opponent.offersDouble(state, match), opponent.takesDouble(state, match),
      ...TYPES.map((type) => opponent.acceptsResign(state, match, type, "black")),
    ];
    const wanted = [after(state, expected.moves), expected.offers, expected.takes, ...expected.accepts];
    different += answers.filter((answer, i) => answer !== wanted[i]).length;
  }
  // Rounding can tip a decision that is exactly even.
  expect(different).toBeLessThanOrEqual(2);
}, 120_000);
