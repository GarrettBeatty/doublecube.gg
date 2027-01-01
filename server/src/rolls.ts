import type { GameEvent } from "./record.js";

// How the dice of finished games have fallen. The website's page "Your dice" gets the functions here as they are
// (site/landing.mjs), for the games on a device, so each of them has to work on its own.

/** The dice of one side. */
export interface Tally {
  /** How many ones, twos and so on. */
  faces: number[];
  /** Rolls of two dice, so without opening rolls, where each player throws one. */
  rolls: number;
  doubles: number;
}

/** A player's finished online games, the latest {@link MAX_COUNTED_GAMES} of them. */
export interface RollCounts {
  games: number;
  you: Tally;
  opponents: Tally;
}

/** Reading every move of all games would take longer and longer. This many already say a lot. */
export const MAX_COUNTED_GAMES = 500;

/** Equal rolls, counted together. */
export interface RollGroup {
  /** As in a game's record. In an opening roll, the player with the higher die. */
  player: number;
  a: number;
  b: number;
  isOpening: boolean;
  count: number;
}

/** A game begins with its opening roll. */
export function rollsIn(events: readonly GameEvent[]): RollGroup[] {
  return events.flatMap(({ type, player, a, b }, i) => (type === 0 ? [{ player, a, b, isOpening: i === 0, count: 1 }] : []));
}

/** The dice of one player, 0 for White and 1 for Black. */
export function tallyOf(groups: readonly RollGroup[], side: number): Tally {
  const tally: Tally = { faces: [0, 0, 0, 0, 0, 0], rolls: 0, doubles: 0 };
  for (const { player, a, b, isOpening, count } of groups) {
    if (isOpening) {
      tally.faces[(player === side ? Math.max(a, b) : Math.min(a, b)) - 1] += count;
    } else if (player === side) {
      tally.faces[a - 1] += count;
      tally.faces[b - 1] += count;
      tally.rolls += count;
      if (a === b) tally.doubles += count;
    }
  }
  return tally;
}

/**
 * How likely fair dice are to be at least this uneven, from 0 to 1. Null with too few dice to say. It looks at the six
 * numbers and at the doubles (chi-squared tests with five degrees of freedom and with one), and takes the less likely
 * of the two, doubled because there were two chances for something unusual.
 */
export function chanceOf({ faces, rolls, doubles }: Tally): number | null {
  const dice = faces.reduce((sum, count) => sum + count, 0);
  if (dice < 60) return null;
  // The part of a normal distribution beyond x on both sides (Abramowitz and Stegun, 7.1.26).
  const beyond = (x: number) => {
    const t = 1 / (1 + (0.3275911 * x) / Math.SQRT2);
    return t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp((-x * x) / 2);
  };
  const difference = faces.reduce((sum, count) => sum + (count - dice / 6) ** 2 / (dice / 6), 0);
  const forFaces = beyond(Math.sqrt(difference)) + Math.sqrt((2 * difference) / Math.PI) * Math.exp(-difference / 2) * (1 + difference / 3);
  const distance = Math.max(0, Math.abs(doubles - rolls / 6) - 0.5);
  const forDoubles = rolls > 0 ? beyond(distance / Math.sqrt((rolls * 5) / 36)) : 1;
  return Math.min(1, 2 * Math.min(forFaces, forDoubles));
}
