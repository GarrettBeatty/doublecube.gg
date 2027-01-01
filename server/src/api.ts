import { describeCrash, MAX_CRASH_BYTES } from "./crashes.js";
import { type DiceSeed, parseDiceSeed } from "./dice.js";
import { GameList, GAMES_PER_PAGE, ListedGame, PlayedGame, PlayerResults, SharedGame, SharedGames } from "./history.js";
import { hashSecret, MAX_COMPUTER_MATCHES, MAX_MATCHES, MAX_NEW_MATCHES, unknownPlayer } from "./players.js";
import {
  MatchInfo,
  MatchLength,
  MatchList,
  MatchSummary,
  parseLevel,
  parseMatchLength,
  parsePlayerName,
  PlayerCredentials,
  PresenceInfo,
  SeatGrant,
  SignInStart,
  parseColorChoice,
  type ColorChoice,
} from "./protocol.js";
import { GameRecord } from "./record.js";
import type { RollCounts } from "./rolls.js";
import { isPermanent, PERMANENT_CODE_LENGTH, RoomError } from "./room.js";
import { type Accounts, createPlayer, finishSignIn, returnFromGoogle, startSignIn } from "./sign-in.js";

// Without 0/O, 1/I/L, which are easy to mix up when read aloud.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTHS = [6, PERMANENT_CODE_LENGTH];
// Becomes PERMANENT_CODE_LENGTH once the live version knows such codes, so that going back to it loses no match.
export const NEW_CODE_LENGTH: number = PERMANENT_CODE_LENGTH;
const MAX_BODY_BYTES = 1024;

const STATUS: Record<string, number> = {
  INVALID_REQUEST: 400,
  UNKNOWN_PLAYER: 401,
  NOT_FOUND: 404,
  MATCH_NOT_FOUND: 404,
  GAME_NOT_FOUND: 404,
  MATCH_FULL: 409,
  TOO_MANY_MATCHES: 409,
  MATCH_CLOSED: 410,
  TOO_MANY_REQUESTS: 429,
};

/** What the HTTP API needs from whoever keeps the matches and players. Problems are thrown as {@link RoomError}. */
export interface Directory {
  /** Returns null when the code is taken. */
  createMatch(code: string, hostName: string, length: MatchLength, hasClock: boolean, isForStrangers: boolean, computerLevel: number | null, regions?: readonly (string | undefined)[], color?: ColorChoice): Promise<SeatGrant | null>;
  matchInfo(code: string): Promise<MatchInfo>;
  joinMatch(code: string, name: string, diceSeed?: DiceSeed | null): Promise<SeatGrant>;
  /** Returns null when the match has nothing more to tell this player. */
  matchSummary(seat: SeatGrant): Promise<MatchSummary | null>;

  /** Whether strangers are paired here. */
  readonly findsOpponents: boolean;
  /** Whether optional GNU Backgammon analysis is configured. */
  readonly hasGnubg?: boolean;
  /** How many games are open. */
  playersOnline(): Promise<number>;
  /** Notes that a game is open, and returns how many are. */
  checkIn(session: string): Promise<number>;

  createPlayer(id: string, secretHash: string): Promise<void>;
  /** Returns null when there is no such player, or the secret is wrong. */
  seatsOf(id: string, secretHash: string): Promise<SeatGrant[] | null>;
  /** Gives a seat to a player. The match notes it too, for the history of their games. */
  addSeat(id: string, seat: SeatGrant): Promise<void>;
  dropSeats(id: string, seatTokens: string[]): Promise<void>;
  /** How many matches the player has begun or joined lately. */
  newMatchesOf(id: string): Promise<number>;

  /** Gives up a player's match, if it's still on, and takes their name out of it. */
  forgetSeat(id: string, seat: SeatGrant): Promise<void>;
  /** Takes the player out of their finished games, which stay for the opponents, and then deletes the player. */
  deletePlayer(id: string): Promise<void>;

  /** For signing in, or null where nobody can. */
  readonly accounts: Accounts | null;

  /** A player's finished games, newest first, beginning after the game with the ID given. */
  gamesOf(id: string, after: string | null, count: number): Promise<ListedGame[]>;
  resultsOf(id: string): Promise<PlayerResults>;
  rollsOf(id: string): Promise<RollCounts>;
  /** Returns null when there is no such game, or this player wasn't in it. */
  gameOf(id: string, gameId: string): Promise<PlayedGame | null>;

  /** The finished games of the match with a permanent code, in order. */
  gamesIn(code: string): Promise<SharedGame[]>;
  /** One of them with its moves, or null when there is no such game. */
  gameIn(code: string, number: number): Promise<GameRecord | null>;
}

export function matchNotFound(): RoomError {
  return new RoomError("MATCH_NOT_FOUND", "There is no match with that code.");
}

/** Accepts a code the way people type it. Returns null when it can't be one. */
export function parseCode(text: string): string | null {
  const code = text.replace(/[\s-]/g, "").toUpperCase();
  return CODE_LENGTHS.includes(code.length) && [...code].every((c) => CODE_ALPHABET.includes(c)) ? code : null;
}

/**
 * The API for finding matches, the same on every host. Those marked * need a player (see PlayerCredentials):
 *
 *     GET  /api/presence                                             ->  PresenceInfo
 *     POST /api/presence                { session }                  ->  PresenceInfo
 *     POST /api/players                                              ->  PlayerCredentials
 *     DELETE /api/players            *                               ->  {}, and the player is gone for good
 *     POST /api/sign-in                 {}                           ->  SignInStart. With isForWebsite: true, the browser
 *                                                                        comes back to the sign-in page, not to the game
 *     GET  /api/sign-in/google/callback                              ->  the way back to whoever asked, for the browser
 *     POST /api/sign-in/finish          { ticket, code }             ->  PlayerCredentials, who this device is from now on.
 *                                                                        A device that has a player sends it along
 *     GET  /api/profile              *                               ->  PlayerResults
 *     GET  /api/rolls                *                               ->  RollCounts, how the dice fell in the player's games
 *     GET  /api/matches              *                               ->  MatchList, the player's own
 *     POST /api/matches              *  { playerName, matchLength }  ->  SeatGrant, and with hasClock: true the match has a clock
 *                                                                        With computerLevel: 1 to 5, the computer has the other seat
 *     GET  /api/matches/{code}                                       ->  MatchInfo
 *     POST /api/matches/{code}/join  *  { playerName, diceHash, diceSeed }  ->  SeatGrant
 *     POST /api/matches/{code}/clear *                               ->  MatchList, without that match if it was closed
 *     GET  /api/matches/{code}/games                                 ->  SharedGames, for anyone with a permanent code
 *     GET  /api/matches/{code}/games/{number}                        ->  { record }, with its moves
 *     POST /api/crashes                 { message, stack, version, isLoading }  ->  {}, and the server logs it
 *     GET  /api/games                *                               ->  GameList, the player's latest finished games
 *     GET  /api/games?after={id}     *                               ->  GameList, the ones before that game
 *     GET  /api/games/{id}           *                               ->  PlayedGame, with its moves
 */
export async function handleApi(request: Request, directory: Directory): Promise<Response> {
  if (request.method === "OPTIONS") return withCors(new Response(null, { status: 204 }));
  try {
    const answer = await route(request, directory);
    return withCors(answer instanceof Response ? answer : Response.json(answer));
  } catch (error) {
    if (error instanceof RoomError) return errorResponse(error);
    console.error(error);
    return withCors(Response.json({ code: "INTERNAL_ERROR", message: "Something went wrong. Please try again." }, { status: 500 }));
  }
}

export function errorResponse(error: RoomError): Response {
  return withCors(Response.json({ code: error.code, message: error.message }, { status: STATUS[error.code] ?? 400 }));
}

type Answer = Response | SignInStart | PresenceInfo | PlayerResults | RollCounts | PlayerCredentials | MatchList | SeatGrant | MatchInfo | GameList | PlayedGame | SharedGames | { record: GameRecord } | Record<string, never>;

async function route(request: Request, directory: Directory): Promise<Answer> {
  const { pathname, searchParams } = new URL(request.url);
  const [, api, collection, codeText, action, number, ...rest] = pathname.split("/");
  const endpoint = `${request.method} ${collection}${codeText === undefined ? "" : "/code"}${action === undefined ? "" : `/${action}`}${number === undefined ? "" : "/number"}`;
  if (api !== "api" || rest.length > 0) throw new RoomError("NOT_FOUND", "Not found.");

  switch (endpoint) {
    case "GET presence":
      return presence(directory, await directory.playersOnline());

    case "POST presence": {
      const { session } = await readBody(request);
      if (typeof session !== "string" || !ID_PATTERN.test(session)) throw new RoomError("INVALID_REQUEST", "The request couldn't be read.");
      return presence(directory, await directory.checkIn(session));
    }

    case "POST crashes":
      console.error(describeCrash(await readBody(request, MAX_CRASH_BYTES), request.headers.get("User-Agent") ?? ""));
      return {};

    case "POST players":
      return createPlayer(directory);

    case "DELETE players": {
      const player = await identify(request, directory);
      // The player goes last, so that this can be tried again when something fails on the way.
      await Promise.all(player.seats.map((seat) => directory.forgetSeat(player.id, seat)));
      await directory.deletePlayer(player.id);
      return {};
    }

    case "POST sign-in": {
      const accounts = requireAccounts(directory);
      const { isForWebsite } = await readBody(request);
      return startSignIn(accounts, new URL(request.url).origin, isForWebsite === true, Date.now());
    }

    case "GET sign-in/code/callback":
      if (codeText !== "google") throw new RoomError("NOT_FOUND", "Not found.");
      return returnFromGoogle(requireAccounts(directory), request, Date.now());

    case "POST sign-in/code": {
      const accounts = requireAccounts(directory);
      if (codeText !== "finish") throw new RoomError("NOT_FOUND", "Not found.");
      const device = request.headers.has("Authorization") ? await identify(request, directory) : null;
      const { ticket, code } = await readBody(request);
      return finishSignIn(accounts, directory, device && { playerId: device.id, ...device }, ticket, code, Date.now());
    }

    case "GET profile": {
      const { id } = await identify(request, directory);
      const results = await directory.resultsOf(id);
      return directory.accounts ? { ...results, signedInWith: await directory.accounts.providersOf(id) } : results;
    }

    case "GET rolls":
      return directory.rollsOf((await identify(request, directory)).id);

    case "GET matches":
      return { matches: await openMatches(directory, await identify(request, directory)) };

    case "POST matches": {
      const player = await identify(request, directory);
      const body = await readBody(request);
      const length = parseMatchLength(body.matchLength);
      if (length === null) throw new RoomError("INVALID_REQUEST", "That match length isn't supported.");
      const level = body.computerLevel === undefined ? null : parseLevel(body.computerLevel);
      if (level === null && body.computerLevel !== undefined) throw new RoomError("INVALID_REQUEST", "The computer doesn't have that level.");
      const color = parseColorChoice(body.color);
      if (color === null) throw new RoomError("INVALID_REQUEST", "There is no such color.");
      await (level ? makeRoomForComputer(directory, player) : requireRoom(directory, player));
      const grant = await createMatch(directory, parsePlayerName(body.playerName), length, !level && body.hasClock === true, false, level, undefined, color);
      await directory.addSeat(player.id, grant);
      return grant;
    }

    case "GET matches/code":
      return directory.matchInfo(requireCode(codeText));

    case "GET matches/code/games": {
      const games = await sharedGames(directory, requireCode(codeText));
      if (games.length === 0) throw matchNotFound();
      return { games };
    }

    case "GET matches/code/games/number": {
      const code = requireCode(codeText);
      const record = isPermanent(code) && /^[1-9]\d{0,5}$/.test(number) ? await directory.gameIn(code, Number(number)) : null;
      if (!record) throw new RoomError("GAME_NOT_FOUND", "This match has no such game.");
      return { record };
    }

    case "POST matches/code/join": {
      const code = requireCode(codeText);
      const player = await identify(request, directory);
      const body = await readBody(request);
      const name = parsePlayerName(body.playerName);
      // Following the link to a match you're already in just brings you back to it.
      const existing = player.seats.find((seat) => seat.roomCode === code);
      if (existing && (await directory.matchSummary(existing))) return existing;
      await requireRoom(directory, player);
      const grant = await directory.joinMatch(code, name, parseDiceSeed(body.diceHash, body.diceSeed));
      await directory.addSeat(player.id, grant);
      return grant;
    }

    case "POST matches/code/clear": {
      const code = requireCode(codeText);
      const player = await identify(request, directory);
      const matches = await openMatches(directory, player);
      const cleared = matches.filter((match) => match.roomCode === code && match.status === "closed");
      if (cleared.length > 0) await directory.dropSeats(player.id, cleared.map((match) => match.seatToken));
      return { matches: matches.filter((match) => !cleared.includes(match)) };
    }

    case "GET games": {
      const player = await identify(request, directory);
      const games = await directory.gamesOf(player.id, searchParams.get("after"), GAMES_PER_PAGE + 1);
      return { games: games.slice(0, GAMES_PER_PAGE), hasMore: games.length > GAMES_PER_PAGE };
    }

    case "GET games/code": {
      const player = await identify(request, directory);
      // Whether a game exists is nobody else's business, so both cases get the same answer.
      const game = await directory.gameOf(player.id, codeText);
      if (!game) throw new RoomError("GAME_NOT_FOUND", "This game isn't in your history.");
      return game;
    }

    default:
      throw new RoomError("NOT_FOUND", "Not found.");
  }
}

function presence({ findsOpponents, accounts, hasGnubg }: Directory, playersOnline: number): PresenceInfo {
  return { playersOnline, findsOpponents, ...(accounts && { signInWith: ["google"] }), ...(hasGnubg && { hasGnubg: true }) };
}

/** Where nobody can sign in, it's as if there was no such thing. */
function requireAccounts({ accounts }: Directory): Accounts {
  if (!accounts) throw new RoomError("NOT_FOUND", "Not found.");
  return accounts;
}

/** Older codes can be used again, so they say nothing about which finished games are meant. */
export async function sharedGames(directory: Directory, code: string): Promise<SharedGame[]> {
  return isPermanent(code) ? directory.gamesIn(code) : [];
}

function requireCode(text: string): string {
  const code = parseCode(text);
  if (!code) throw matchNotFound();
  return code;
}

// ------------------------------------------------------------------
// Players
// ------------------------------------------------------------------

export interface Player {
  id: string;
  /** The one this device uses. */
  secret: string;
  seats: SeatGrant[];
}

const ID_PATTERN = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Throws when the request doesn't come from a player. */
export async function identify(request: Request, directory: Directory): Promise<Player> {
  const [id, secret, ...rest] = (request.headers.get("Authorization") ?? "").replace(/^Bearer /, "").split(".");
  if (rest.length > 0) throw unknownPlayer();
  return identifyPlayer(directory, id, secret ?? "");
}

/** Throws when there is no such player, or the secret is wrong. */
export async function identifyPlayer(directory: Directory, id: string, secret: string): Promise<Player> {
  if (!ID_PATTERN.test(id) || !ID_PATTERN.test(secret)) throw unknownPlayer();
  const seats = await directory.seatsOf(id, await hashSecret(secret));
  if (!seats) throw unknownPlayer();
  return { id, secret, seats };
}

/** Asks each of the player's matches how it's going, and forgets the ones that are over. */
async function openMatches(directory: Directory, player: Player): Promise<MatchSummary[]> {
  const summaries = await Promise.all(player.seats.map((seat) => directory.matchSummary(seat)));
  const over = player.seats.filter((_, i) => summaries[i] === null).map((seat) => seat.seatToken);
  if (over.length > 0) await directory.dropSeats(player.id, over);
  return summaries.filter((summary) => summary !== null).sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Throws when the player has as many matches with people as anyone may have, or keeps making new ones. */
export async function requireRoom(directory: Directory, player: Player): Promise<void> {
  await limitNewMatches(directory, player);
  if (player.seats.length < MAX_MATCHES) return;
  const open = (await openMatches(directory, player)).filter((match) => match.status !== "closed" && !match.computerLevel);
  if (open.length >= MAX_MATCHES) {
    throw new RoomError("TOO_MANY_MATCHES", `You already have ${MAX_MATCHES} matches going. Finish or leave one first.`);
  }
}

/** Forgets the matches against the computer that were left longest ago, so that a new one never has to wait. */
async function makeRoomForComputer(directory: Directory, player: Player): Promise<void> {
  await limitNewMatches(directory, player);
  if (player.seats.length < MAX_COMPUTER_MATCHES) return;
  const tooMany = (await openMatches(directory, player)).filter((match) => match.computerLevel).slice(MAX_COMPUTER_MATCHES - 1);
  if (tooMany.length > 0) await directory.dropSeats(player.id, tooMany.map((match) => match.seatToken));
}

async function limitNewMatches(directory: Directory, player: Player): Promise<void> {
  if ((await directory.newMatchesOf(player.id)) >= MAX_NEW_MATCHES) {
    throw new RoomError("TOO_MANY_REQUESTS", "You've started a lot of matches in the last hour. Please take a short break.");
  }
}

// ------------------------------------------------------------------
// Details
// ------------------------------------------------------------------

/** Makes a match with a code of its own, and returns the first seat. */
export async function createMatch(
  directory: Directory,
  hostName: string,
  length: MatchLength,
  hasClock: boolean,
  isForStrangers = false,
  computerLevel: number | null = null,
  regions?: readonly (string | undefined)[],
  color: ColorChoice = "random",
): Promise<SeatGrant> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const grant = await directory.createMatch(randomCode(), hostName, length, hasClock, isForStrangers, computerLevel, regions, color);
    if (grant) return grant;
  }
  throw new Error("Couldn't find a free code.");
}

function randomCode(): string {
  const limit = 256 - (256 % CODE_ALPHABET.length); // Above this, some letters would come up more often.
  let code = "";
  while (code.length < NEW_CODE_LENGTH) {
    const [byte] = crypto.getRandomValues(new Uint8Array(1));
    if (byte < limit) code += CODE_ALPHABET[byte % CODE_ALPHABET.length];
  }
  return code;
}

async function readBody(request: Request, maxBytes = MAX_BODY_BYTES): Promise<Record<string, unknown>> {
  const invalid = new RoomError("INVALID_REQUEST", "The request couldn't be read.");
  if (Number(request.headers.get("Content-Length") ?? 0) > maxBytes) throw invalid;
  const text = await request.text();
  if (text.length > maxBytes) throw invalid;
  try {
    const body: unknown = JSON.parse(text);
    if (typeof body === "object" && body !== null) return body as Record<string, unknown>;
  } catch {
    // Answered below
  }
  throw invalid;
}

/** The game may be hosted somewhere else than its server. Nothing here relies on cookies, so that's safe. */
function withCors(response: Response): Response {
  response.headers.set("Access-Control-Allow-Origin", "*");
  response.headers.set("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  response.headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
  response.headers.set("Cache-Control", "no-store");
  return response;
}
