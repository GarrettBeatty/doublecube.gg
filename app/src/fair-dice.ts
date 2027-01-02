// How the dice of one game compare with fair dice, for the pictures on the website's page that checks them.

export interface FairDice {
  /** How often fair dice show one of the six numbers, or doubles, in 95 of 100 games of this length: from, to. */
  faceZone: [number, number];
  doublesZone: [number, number];
  /** The part of fair games in which at least one number, or the doubles, is outside its zone. */
  outside: number;
  /** The part of fair games whose six numbers are at least as uneven as this game's. */
  asUneven: number;
  /** How uneven 100 games are, rising. One of them is this game and the others are fair. */
  games: number[];
  /** Which of them is this game. */
  place: number;
}

/** From where to where 95 of 100 results are, when something with this chance is tried so many times. */
export function zoneOf(tries: number, chance: number): [number, number] {
  let logarithm = tries * Math.log(1 - chance);
  let sum = Math.exp(logarithm);
  let count = 0;
  const reach = (part: number) => {
    while (sum < part && count < tries) {
      logarithm += Math.log(((tries - count) / (count + 1)) * (chance / (1 - chance)));
      sum += Math.exp(logarithm);
      count++;
    }
    return count;
  };
  return [reach(0.025), reach(0.975)];
}

/** 0 when every number came up equally often. */
function unevenness(faces: readonly number[]): number {
  const even = faces.reduce((sum, count) => sum + count, 0) / 6;
  return faces.reduce((sum, count) => sum + (count - even) ** 2, 0) / even;
}

/** Always the same numbers, so that a game gets the same picture each time (Mulberry32). */
function randomNumbers(): () => number {
  let state = 1;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Fewer for very long games, so that the page stays quick. */
const gamesToPlay = (rolls: number) => Math.max(500, Math.min(10_000, Math.round(1_000_000 / rolls)));

export interface Luck {
  /** What White and Black rolled, where doubles count twice. Without the opening roll, which both throw. */
  points: [number, number];
  /** The part of fair games in which one side is at least this far ahead. */
  asFarApart: number;
}

/** Compares what the two players rolled. They take turns, beginning with the one who won the opening roll. */
export function compareLuck(rolls: readonly { player: number; listed: readonly [number, number] }[]): Luck {
  const worth = (a: number, b: number) => (a === b ? 4 * a : a + b);
  const points: [number, number] = [0, 0];
  for (const { player, listed: [a, b] } of rolls.slice(1)) points[player] += worth(a, b);
  const own = Math.abs(points[0] - points[1]);
  const random = randomNumbers();
  const die = () => 1 + Math.floor(random() * 6);
  const count = gamesToPlay(rolls.length);
  let asFar = 0;
  for (let game = 0; game < count; game++) {
    let gap = 0;
    for (let i = 1; i < rolls.length; i++) gap += (i % 2 === 0 ? 1 : -1) * worth(die(), die());
    if (Math.abs(gap) >= own) asFar++;
  }
  return { points, asFarApart: asFar / count };
}

/**
 * Plays thousands of games with fair dice, each as long as this one, and looks where this one is among them.
 * @param faces How many ones, twos and so on both players threw.
 * @param rolls All rolls, with the opening roll, which is never a double.
 */
export function compareWithFairDice(faces: readonly number[], rolls: number): FairDice {
  const faceZone = zoneOf(2 * rolls, 1 / 6);
  const doublesZone = zoneOf(rolls - 1, 1 / 6);
  const isOutside = (count: number, [from, to]: [number, number]) => count < from || count > to;
  const random = randomNumbers();
  const die = () => Math.floor(random() * 6);
  const count = gamesToPlay(rolls);
  let outside = 0;
  const fair = Array.from({ length: count }, () => {
    const fallen = [0, 0, 0, 0, 0, 0];
    let doubles = 0;
    for (let i = 0; i < rolls; i++) {
      const a = die();
      let b = die();
      while (i === 0 && a === b) b = die();
      fallen[a]++;
      fallen[b]++;
      if (a === b) doubles++;
    }
    if (isOutside(doubles, doublesZone) || fallen.some((times) => isOutside(times, faceZone))) outside++;
    return unevenness(fallen);
  }).sort((a, b) => a - b);

  const own = unevenness(faces);
  // A tiny allowance, because equal games can differ in the last digit.
  const asUneven = fair.filter((other) => other >= own - 1e-9).length / count;
  const games = Array.from({ length: 100 }, (_, i) => fair[Math.floor(((i + 0.5) * count) / 100)]);
  const place = Math.max(0, Math.min(99, 100 - Math.round(100 * asUneven)));
  games[place] = own;
  return { faceZone, doublesZone, outside: outside / count, asUneven, games, place };
}
