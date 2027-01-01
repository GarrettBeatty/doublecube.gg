import type { Directory } from "../../server/src/api.js";
import { RoomError } from "../../server/src/room.js";
import { forgetPlayer, gameInMatch, gamesInMatch, listGames, readGame, readResults } from "./archive.js";
import type { LobbyObject } from "./lobby-object.js";
import type { MatchObject, Result } from "./match-object.js";
import type { PlayerObject } from "./player-object.js";

export interface DirectoryEnv {
  MATCHES: DurableObjectNamespace<MatchObject>;
  LOBBY: DurableObjectNamespace<LobbyObject>;
  PLAYERS: DurableObjectNamespace<PlayerObject>;
  DATABASE: D1Database;
  /** "on" where strangers can be paired. */
  FIND_OPPONENT?: string;
}

/** Where things are kept on Cloudflare: matches and players each in an object of their own, finished games in a database. */
export function directory(env: DirectoryEnv): Directory {
  return {
    createMatch: (code, hostName, length, hasClock, isForStrangers) => env.MATCHES.getByName(code).create(code, hostName, length, hasClock, isForStrangers),
    matchInfo: async (code) => unwrap(await env.MATCHES.getByName(code).info()),
    joinMatch: async (code, name, diceSeed) => unwrap(await env.MATCHES.getByName(code).join(name, diceSeed)),
    matchSummary: ({ roomCode, seatToken }) => env.MATCHES.getByName(roomCode).summary(seatToken),
    findsOpponents: env.FIND_OPPONENT === "on",
    playersOnline: () => env.LOBBY.getByName("everyone").count(),
    checkIn: (session) => env.LOBBY.getByName("everyone").checkIn(session),
    createPlayer: (id, secretHash) => env.PLAYERS.getByName(id).create(secretHash),
    seatsOf: (id, secretHash) => env.PLAYERS.getByName(id).seats(secretHash),
    addSeat: async (id, seat) => {
      await env.PLAYERS.getByName(id).addSeat(seat);
      await env.MATCHES.getByName(seat.roomCode).assign(seat.seatToken, id);
    },
    dropSeats: (id, seatTokens) => env.PLAYERS.getByName(id).dropSeats(seatTokens),
    forgetSeat: (id, { roomCode, seatToken }) => env.MATCHES.getByName(roomCode).forgetPlayer(seatToken, id),
    deletePlayer: async (id) => {
      await forgetPlayer(env.DATABASE, id);
      await env.PLAYERS.getByName(id).delete();
    },
    resultsOf: (id) => readResults(env.DATABASE, id),
    gamesOf: (id, after, count) => listGames(env.DATABASE, id, after, count),
    gameOf: (id, gameId) => readGame(env.DATABASE, id, gameId),
    gamesIn: (code) => gamesInMatch(env.DATABASE, code),
    gameIn: (code, number) => gameInMatch(env.DATABASE, code, number),
  };
}

function unwrap<T>(result: Result<T>): T {
  if ("error" in result) throw new RoomError(result.error.code, result.error.message);
  return result.value;
}
