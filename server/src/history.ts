import type { PlayerColor } from "./protocol.js";
import type { GameRecord } from "./record.js";
import type { KeptGame } from "./room.js";

/** How many games a page of someone's history has. */
export const GAMES_PER_PAGE = 20;

/** A finished game as one of its players sees it. It says nothing about the opponent but the name in the record. */
export interface PlayedGame {
  id: string;
  /** The color this player had. */
  color: PlayerColor;
  record: GameRecord;
}

/** The same without the moves, for lists. */
export interface ListedGame extends Omit<PlayedGame, "record"> {
  record: Omit<GameRecord, "events">;
}

export interface GameList {
  /** Newest first. */
  games: ListedGame[];
  /** Whether there are older ones. Ask for those with the ID of the last game here. */
  hasMore: boolean;
}

/** Finished games in memory, for a server without a database. The oldest are dropped beyond a limit. */
export class GameShelf {
  /** Oldest first. */
  private readonly games: KeptGame[] = [];

  constructor(private readonly limit = 1000) {}

  public add(game: KeptGame): void {
    this.games.push(game);
    if (this.games.length > this.limit) this.games.shift();
  }

  /** Newest first, beginning after the game with the ID given. */
  public list(playerId: string, after: string | null, count: number): ListedGame[] {
    const own = this.games.flatMap((game) => seenBy(playerId, game) ?? []).reverse();
    const start = after === null ? 0 : own.findIndex((game) => game.id === after) + 1;
    if (after !== null && start === 0) return [];
    return own.slice(start, start + count).map(({ record: { events: _, ...record }, ...game }) => ({ ...game, record }));
  }

  /** Returns null when there is no such game, or this player wasn't in it. */
  public get(playerId: string, gameId: string): PlayedGame | null {
    const game = this.games.find(({ id }) => id === gameId);
    return game ? seenBy(playerId, game) : null;
  }
}

function seenBy(playerId: string, { id, players, record }: KeptGame): PlayedGame | null {
  const player = players.find((player) => player.playerId === playerId);
  return player ? { id, color: player.color, record } : null;
}
