import { type DiceProof, hashOf, rollsOf } from "../../../server/src/dice";
import { EventType, type GameEvent } from "../../../server/src/record";

/** What it takes to check the dice of one game: the numbers they follow from, and the rolls, the higher die first. */
export interface DiceNumbers extends DiceProof {
  rolls: [number, number][];
}

export interface CheckedRoll {
  /** 0 for White and 1 for Black. In the opening roll, whose die was higher. */
  player: number;
  listed: [number, number];
  /** What the numbers lead to. */
  expected: [number, number];
  isRight: boolean;
}

/** Far more than any game has, so that a made-up link can't keep a browser busy. */
const MOST_ROLLS = 2000;

export function numbersOf(events: readonly GameEvent[], { hash, secret, whiteSeed, blackSeed }: DiceProof): DiceNumbers {
  return { hash, secret, whiteSeed, blackSeed, rolls: events.filter(({ type }) => type === EventType.roll).map(({ a, b }) => [a, b]) };
}

/** For the end of a link to the website's page. What follows a "#" stays in the browser. */
export function toFragment({ hash, secret, whiteSeed, blackSeed, rolls }: DiceNumbers): string {
  return [hash, secret, whiteSeed, blackSeed, rolls.map((roll) => roll.join("")).join("")].join(".");
}

export function toText(numbers: DiceNumbers): string {
  return `DoubleCube, dice of one game
Hash, known before the game: ${numbers.hash}
Secret: ${numbers.secret}
White's number: ${numbers.whiteSeed}
Black's number: ${numbers.blackSeed}
Rolls: ${numbers.rolls.map((roll) => roll.join("-")).join(" ")}
Check them: https://doublecube.gg/check-dice#${toFragment(numbers)}`;
}

/** Reads a copied text, a link, or only its end. Null when something is missing. */
export function readNumbers(text: string): DiceNumbers | null {
  const short = /(?:^|#)([0-9a-f]{64})\.([0-9a-f]{64})\.([0-9a-f]{32}|)\.([0-9a-f]{32}|)\.((?:[1-6]{2})+)\s*$/i.exec(text.trim());
  const find = (label: string, digits: number) => new RegExp(`${label}[^:\\n]*:[ \\t]*([0-9a-f]{${digits}})\\b`, "i").exec(text)?.[1] ?? "";
  const [hash, secret, whiteSeed, blackSeed] = (short?.slice(1, 5) ?? [find("Hash", 64), find("Secret", 64), find("White.s number", 32), find("Black.s number", 32)]).map((part) => part.toLowerCase());
  const pairs = short ? short[5].match(/../g)! : /Rolls:((?:\s*[1-6]-[1-6]\b)+)/i.exec(text)?.[1].trim().split(/\s+/) ?? [];
  const rolls = pairs.map((pair) => [Number(pair[0]), Number(pair.at(-1))].sort((a, b) => b - a) as [number, number]);
  return hash && secret && rolls.length > 0 && rolls.length <= MOST_ROLLS ? { hash, secret, whiteSeed, blackSeed, rolls } : null;
}

/** Works out every roll again. Players take turns rolling, so the opening roll says whose each of them is. */
export function checkNumbers(numbers: DiceNumbers): { isHashRight: boolean; rolls: CheckedRoll[] } {
  const source = rollsOf(numbers);
  let opener = 0;
  const rolls = numbers.rolls.map((listed, i) => {
    const { a, b, opensFor } = source.next().value;
    if (opensFor !== null) opener = opensFor;
    return { player: (opener + i) % 2, listed, expected: [a, b] as [number, number], isRight: listed[0] === a && listed[1] === b };
  });
  return { isHashRight: hashOf(numbers.secret) === numbers.hash, rolls };
}
