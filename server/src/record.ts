import type { DiceProof } from "./dice.js";
import type { SavedMatch } from "./match.js";
import type { MatchLoss, PlayerColor } from "./protocol.js";
import type { GameOverResult } from "./rules.js";

/**
 * The same format as the records of games on a device, numbers included, so that the game can replay
 * and review online games like local ones. Records get stored, so these numbers must never change their meaning.
 */
export const EventType = { roll: 0, move: 1, endTurn: 3, double: 4, take: 5, drop: 6, resign: 7 } as const;
const COLORS: Record<PlayerColor, number> = { white: 0, black: 1 };
const WIN_TYPES = { normal: 1, gammon: 2, backgammon: 3 } as const;

export interface GameEvent {
  type: (typeof EventType)[keyof typeof EventType];
  player: number;
  /** A roll's higher die, or where a move starts. */
  a: number;
  /** A roll's lower die, or where a move ends. */
  b: number;
  /** The die that a move used. */
  die: number;
}

export interface GameRecord {
  version: 1;
  /** In seconds since 1970. */
  finishedAt: number;
  whiteName: string;
  blackName: string;
  /** The computer's level, such as "level 3". Missing between people. */
  opponentDetail?: string;
  // The match as it stood when the game began
  matchLength: number;
  whiteScore: number;
  blackScore: number;
  gameNumber: number;
  isCrawfordGame: boolean;
  cubeEnabled: boolean;
  winner: number;
  winType: number;
  points: number;
  /** Set when the loser gave up the whole match, which also leaves a resignation as the last event. */
  endedBy?: MatchLoss;
  /** Shows that the rolls were fixed before the game. Missing in older games. */
  dice?: DiceProof;
  events: GameEvent[];
}

export function gameEvent(type: keyof typeof EventType, player: PlayerColor, a = 0, b = 0, die = 0): GameEvent {
  return { type: EventType[type], player: COLORS[player], a, b, die };
}

export function createRecord(
  events: readonly GameEvent[],
  result: GameOverResult,
  match: SavedMatch,
  names: Pick<GameRecord, "whiteName" | "blackName" | "opponentDetail">,
  cubeEnabled: boolean,
  now: number,
  dice?: DiceProof,
): GameRecord {
  const { length: matchLength, whiteScore, blackScore, gameNumber, isCrawfordGame } = match;
  return {
    version: 1,
    finishedAt: Math.floor(now / 1000),
    ...names,
    matchLength,
    whiteScore,
    blackScore,
    gameNumber,
    isCrawfordGame,
    cubeEnabled,
    winner: COLORS[result.winner],
    winType: WIN_TYPES[result.winType],
    points: result.pointsAwarded,
    ...(result.endedBy ? { endedBy: result.endedBy } : {}),
    ...(dice ? { dice } : {}),
    events: events.map((event) => ({ ...event })),
  };
}
