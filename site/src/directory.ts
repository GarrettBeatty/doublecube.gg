import type { Directory } from "../../server/src/api.js";
import { RoomError } from "../../server/src/room.js";
import { accounts } from "./accounts.js";
import { forgetPlayer, gameInMatch, gamesInMatch, listGames, readGame, readResults, readRolls } from "./archive.js";
import type { LobbyObject } from "./lobby-object.js";
import { chooseLocationHint } from "./location.js";
import type { MatchObject, Result } from "./match-object.js";
import type { PlayerObject } from "./player-object.js";

export interface DirectoryEnv {
  MATCHES: DurableObjectNamespace<MatchObject>;
  LOBBY: DurableObjectNamespace<LobbyObject>;
  PLAYERS: DurableObjectNamespace<PlayerObject>;
  DATABASE: D1Database;
  /** "on" where strangers can be paired. */
  FIND_OPPONENT?: string;
  /** "on" where players can sign in. It also takes the two below. */
  SIGN_IN?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Optional GNU Backgammon container Worker URL and shared secret. */
  GNUBG_URL?: string;
  GNUBG_KEY?: string;
}

/** Where things are kept on Cloudflare: matches and players each in an object of their own, finished games in a database. */
export function directory(env: DirectoryEnv): Directory {
  // While this is null, nothing touches the tables for signing in, which may not be there yet.
  const signIns =
    env.SIGN_IN === "on" && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? accounts(env.DATABASE, { id: env.GOOGLE_CLIENT_ID, secret: env.GOOGLE_CLIENT_SECRET }, (id, secretHash) =>
          env.PLAYERS.getByName(id).addDevice(secretHash),
        )
      : null;
  return {
    createMatch: (code, hostName, length, hasClock, isForStrangers, computerLevel, regions, color) => {
      const locationHint = chooseLocationHint(regions);
      return env.MATCHES.getByName(code, locationHint ? { locationHint } : undefined).create(code, hostName, length, hasClock, isForStrangers, computerLevel, color);
    },
    matchInfo: async (code) => unwrap(await env.MATCHES.getByName(code).info()),
    joinMatch: async (code, name, diceSeed) => unwrap(await env.MATCHES.getByName(code).join(name, diceSeed)),
    matchSummary: ({ roomCode, seatToken }) => env.MATCHES.getByName(roomCode).summary(seatToken),
    findsOpponents: env.FIND_OPPONENT === "on",
    hasGnubg: Boolean(env.GNUBG_URL && env.GNUBG_KEY),
    playersOnline: () => env.LOBBY.getByName("everyone").count(),
    checkIn: (session) => env.LOBBY.getByName("everyone").checkIn(session),
    createPlayer: (id, secretHash) => env.PLAYERS.getByName(id).create(secretHash),
    seatsOf: (id, secretHash) => env.PLAYERS.getByName(id).seats(secretHash),
    addSeat: async (id, seat) => {
      await env.PLAYERS.getByName(id).addSeat(seat);
      await env.MATCHES.getByName(seat.roomCode).assign(seat.seatToken, id);
    },
    dropSeats: (id, seatTokens) => env.PLAYERS.getByName(id).dropSeats(seatTokens),
    // For some seconds after a release, a player's object can still run the version before, which doesn't count them.
    newMatchesOf: (id) => env.PLAYERS.getByName(id).newMatches().catch(() => 0),
    forgetSeat: (id, { roomCode, seatToken }) => env.MATCHES.getByName(roomCode).forgetPlayer(seatToken, id),
    deletePlayer: async (id) => {
      await forgetPlayer(env.DATABASE, id);
      await signIns?.unlink(id);
      await env.PLAYERS.getByName(id).delete();
    },
    accounts: signIns,
    resultsOf: (id) => readResults(env.DATABASE, id),
    rollsOf: (id) => readRolls(env.DATABASE, id),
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
