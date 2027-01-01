import type { PlayerColor } from "../../../server/src/protocol";

/** What the engine needs to know about a game. */
export interface Position {
  points: number[];
  whiteBar: number;
  blackBar: number;
  whiteOff: number;
  blackOff: number;
  turn: PlayerColor;
  remainingDice: number[];
  doublingCube: number;
  cubeOwner: PlayerColor | "none";
}

/**
 * The engine's compact board: one row of 52 checker counts, 26 for each player. Each player's half counts from their own
 * side: 0 is borne off, 1 to 24 is the distance left to bear off, and 25 is the bar. So both players look the same, and
 * point p for one is point 25 - p for the other.
 */
export const OFF = 0;
export const BAR = 25;
export const SIDE = 26;
export const LENGTH = 2 * SIDE;

/** Writes the board with this player's checkers in the first half. */
export function toCells(position: Position, first: PlayerColor): Int8Array {
  const cells = new Int8Array(LENGTH);
  for (const color of ["white", "black"] as const) {
    const start = color === first ? 0 : SIDE;
    const sign = color === "white" ? 1 : -1;
    cells[start + OFF] = color === "white" ? position.whiteOff : position.blackOff;
    cells[start + BAR] = color === "white" ? position.whiteBar : position.blackBar;
    for (let distance = 1; distance <= 24; distance++) {
      cells[start + distance] = Math.max(0, sign * position.points[toPoint(distance, color)]);
    }
  }
  return cells;
}

/** Converts a distance to the board's numbering, including the bar and borne-off places. */
export function toPoint(distance: number, color: PlayerColor): number {
  return color === "white" ? 24 - distance : distance - 1;
}

/** The distance of the checker furthest from home, or 0 when all are off. */
export function furthest(cells: Int8Array, start: number): number {
  let i = BAR;
  while (i > 0 && cells[start + i] === 0) i--;
  return i;
}

/** True while the players can still block or hit each other. */
export function hasContact(cells: Int8Array, start: number): boolean {
  return furthest(cells, start) + furthest(cells, start + SIDE) > 25;
}

/** What a player who has just borne off everything wins: 1, 2 for a gammon, 3 for a backgammon. */
export function winSize(cells: Int8Array, loserStart: number): number {
  if (cells[loserStart + OFF] > 0) return 1;
  return furthest(cells, loserStart) >= 19 ? 3 : 2;
}

export function pipsLeft(cells: Int8Array, start: number): number {
  let pips = 0;
  for (let i = 1; i <= BAR; i++) pips += i * cells[start + i];
  return pips;
}
