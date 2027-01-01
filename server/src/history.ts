import { DELETED_NAME } from "./players.js";
import type { PlayerColor } from "./protocol.js";
import type { GameRecord } from "./record.js";
import { MAX_COUNTED_GAMES, type RollCounts, rollsIn, tallyOf } from "./rolls.js";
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

/** A finished game as anyone with the link to its match sees it. */
export interface SharedGame {
  /** Its place among all games of the match, rematches included, from 1 on. */
  number: number;
  record: ListedGame["record"];
}

export interface SharedGames {
  /** In the order they were played. */
  games: SharedGame[];
}

/** How a player has done in their finished games against people. */
export interface PlayerResults {
  games: number;
  gamesWon: number;
  /** Matches that were decided. */
  matches: number;
  matchesWon: number;
  /** What the player signs in with, such as "google". Missing where nobody can sign in. */
  signedInWith?: string[];
}

/** The most games of a match that its link lists, the latest ones. */
export const MAX_SHARED_GAMES = 200;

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

  public results(playerId: string): PlayerResults {
    const results: PlayerResults = { games: 0, gamesWon: 0, matches: 0, matchesWon: 0 };
    for (const { color, record } of this.games.flatMap((game) => seenBy(playerId, game) ?? [])) {
      if (record.opponentDetail) continue;
      const isWon = (record.winner === 0) === (color === "white");
      const score = (record.winner === 0 ? record.whiteScore : record.blackScore) + record.points;
      const isDecided = score >= record.matchLength;
      results.games++;
      if (isWon) results.gamesWon++;
      if (isDecided) results.matches++;
      if (isDecided && isWon) results.matchesWon++;
    }
    return results;
  }

  public rolls(playerId: string): RollCounts {
    const games = this.games.flatMap((game) => seenBy(playerId, game) ?? []).slice(-MAX_COUNTED_GAMES);
    // As if the player always had White
    const groups = games.flatMap(({ color, record }) => rollsIn(record.events).map((roll) => ({ ...roll, player: color === "white" ? roll.player : 1 - roll.player })));
    return { games: games.length, you: tallyOf(groups, 0), opponents: tallyOf(groups, 1) };
  }

  /** Takes a player out of their games, which stay for the opponents. */
  public forget(playerId: string): void {
    this.games.forEach((game, i) => (this.games[i] = withoutPlayer(playerId, game)));
  }

  /** All finished games of a match, in order. */
  public ofMatch(matchId: string): SharedGame[] {
    return this.games
      .filter((game) => game.matchId === matchId)
      .slice(-MAX_SHARED_GAMES)
      .map(({ id, record: { events: _, ...record } }) => ({ number: numberOf(id), record }));
  }

  public inMatch(matchId: string, number: number): GameRecord | null {
    return this.games.find(({ id }) => id === `${matchId}:${number}`)?.record ?? null;
  }

  /** Returns null when there is no such game, or this player wasn't in it. */
  public get(playerId: string, gameId: string): PlayedGame | null {
    const game = this.games.find(({ id }) => id === gameId);
    return game ? seenBy(playerId, game) : null;
  }
}

/** The same game without a hint of who that player was. */
export function withoutPlayer(playerId: string, game: KeptGame): KeptGame {
  const own = game.players.filter((player) => player.playerId === playerId);
  if (own.length === 0) return game;
  const names = Object.fromEntries(own.map(({ color }) => [`${color}Name`, DELETED_NAME]));
  return { ...game, record: { ...game.record, ...names }, players: game.players.filter((player) => !own.includes(player)) };
}

function numberOf(gameId: string): number {
  return Number(gameId.slice(gameId.indexOf(":") + 1));
}

function seenBy(playerId: string, { id, players, record }: KeptGame): PlayedGame | null {
  const player = players.find((player) => player.playerId === playerId);
  return player ? { id, color: player.color, record } : null;
}
