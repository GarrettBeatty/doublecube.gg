import { expect, test } from "vitest";
import { hashOf, rollsOf } from "../../server/src/dice";
import { checkNumbers, type DiceNumbers, readNumbers, toFragment, toText } from "../src/online/dice-numbers";

const secret = "5e".repeat(32);
const proof = { hash: hashOf(secret), secret, whiteSeed: "a1".repeat(16), blackSeed: "b2".repeat(16) };
const source = rollsOf(proof);
const numbers: DiceNumbers = { ...proof, rolls: Array.from({ length: 30 }, () => { const { a, b } = source.next().value; return [a, b]; }) };

test("reads the numbers of a game back from a text and from a link", () => {
  const text = toText(numbers);
  for (const form of [text, text.split("\n").slice(0, 6).join("\n"), toFragment(numbers), `https://doublecube.gg/check-dice#${toFragment(numbers)}`]) expect(readNumbers(form)).toEqual(numbers);
  const late = { ...numbers, blackSeed: "" };
  for (const form of [toText(late), toText(late).split("\n").slice(0, 6).join("\r\n"), toFragment(late)]) expect(readNumbers(form)).toEqual(late);
  for (const form of ["", "hello", text.split("\n").slice(0, 6).join("\n").replace("Secret", "Nothing"), `${proof.hash}.${secret}...`]) expect(readNumbers(form)).toBeNull();
});

test("works out every roll, and finds what was changed", () => {
  const { isHashRight, rolls } = checkNumbers(numbers);
  expect([isHashRight, rolls.every(({ isRight }) => isRight)]).toEqual([true, true]);
  expect(rolls[1].player).toBe(1 - rolls[0].player);

  const [a, b] = numbers.rolls[4];
  const changed = checkNumbers({ ...numbers, rolls: numbers.rolls.map((roll, i) => (i !== 4 ? roll : a === 6 && b === 6 ? [5, 5] : [6, 6])) });
  expect(changed.rolls.flatMap(({ isRight }, i) => (isRight ? [] : [i]))).toEqual([4]);
  expect(changed.rolls[4].expected).toEqual([a, b]);
  expect(checkNumbers({ ...numbers, hash: "0".repeat(64) }).isHashRight).toBe(false);
});
