import { Capacitor } from "@capacitor/core";
import type { PlayedGame, SharedGames } from "../../../server/src/history";
import type { ApiError, ColorChoice, MatchInfo, MatchLength, MatchList, PlayerCredentials, PresenceInfo, SeatGrant } from "../../../server/src/protocol";
import type { GameRecord } from "../../../server/src/record";
import { seedFor } from "./dice-notes";

// Shared with the website (site/landing/player.js).
const PLAYER_KEY = "doublecube.player";
const NAME_KEY = "doublecube.name";
const TIMEOUT_MS = 15_000;

/** The site that runs the matches: the one this page came from, or doublecube.gg in the phone apps. */
export const SERVER = Capacitor.isNativePlatform() ? "https://doublecube.gg" : location.origin;

/** What went wrong, in words for the player. */
export class ServerProblem extends Error {
  constructor(message: string, readonly code: string | null = null) {
    super(message);
  }
}

/** Who plays online on this device, or null before the first time. */
export function currentPlayer(): PlayerCredentials | null {
  try {
    const player = JSON.parse(localStorage.getItem(PLAYER_KEY) || "null") as PlayerCredentials | null;
    return player?.playerId && player.secret ? player : null;
  } catch {
    return null;
  }
}

export const playerName = {
  get value(): string {
    return localStorage.getItem(NAME_KEY) ?? "";
  },
  set value(name: string) {
    localStorage.setItem(NAME_KEY, name);
  },
};

async function send<T>(method: string, path: string, body?: object, player?: PlayerCredentials | null): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${SERVER}/api/${path}`, {
      method,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      ...(body && { body: JSON.stringify(body) }),
      headers: {
        ...(body && { "Content-Type": "application/json" }),
        ...(player && { Authorization: `Bearer ${player.playerId}.${player.secret}` }),
      },
    });
  } catch {
    throw new ServerProblem("Can't reach the server. Check your connection and try again.");
  }
  const answer = (await response.json().catch(() => null)) as (T & Partial<ApiError>) | null;
  if (!response.ok) throw new ServerProblem(answer?.message || "Online play isn't available right now. Please try again later.", answer?.code);
  if (!answer) throw new ServerProblem("The server gave an unexpected answer. Please try again.");
  return answer;
}

/** Sends a request that needs a player, who is made up the first time. */
async function sendAsPlayer<T>(method: string, path: string, body?: object, isRetry = false): Promise<T> {
  let player = currentPlayer();
  if (!player) {
    player = await send<PlayerCredentials>("POST", "players", {});
    localStorage.setItem(PLAYER_KEY, JSON.stringify({ playerId: player.playerId, secret: player.secret }));
  }
  try {
    return await send<T>(method, path, body, player);
  } catch (error) {
    if (!(error instanceof ServerProblem) || error.code !== "UNKNOWN_PLAYER" || isRetry) throw error;
    const now = currentPlayer();
    // Deleted on the website meanwhile, so this mustn't make a new one.
    if (!now) throw new ServerProblem("Your profile was deleted.");
    // The server has never heard of this player, such as a local one that was restarted.
    if (now.playerId === player.playerId) localStorage.setItem(PLAYER_KEY, "");
    return sendAsPlayer<T>(method, path, body, true);
  }
}

export const server = {
  createMatch: (name: string, matchLength: MatchLength, hasClock: boolean, color: ColorChoice) =>
    sendAsPlayer<SeatGrant>("POST", "matches", { playerName: name, matchLength, hasClock, color }),
  /** Against the computer. Players who never chose a name are called "Player". */
  createComputerMatch: (matchLength: MatchLength, computerLevel: number, color: ColorChoice) =>
    sendAsPlayer<SeatGrant>("POST", "matches", { playerName: playerName.value, matchLength, computerLevel, color }),
  /** @param diceHash The hash of the first game's dice, for which this device adds a number. */
  joinMatch: (code: string, name: string, diceHash?: string) =>
    sendAsPlayer<SeatGrant>("POST", `matches/${code}/join`, { playerName: name, ...(diceHash && { diceHash, diceSeed: seedFor(diceHash) }) }),
  /** The player's own matches. Nobody is made up just to find out that there are none. */
  matches: async (): Promise<MatchList["matches"]> => (currentPlayer() ? (await sendAsPlayer<MatchList>("GET", "matches")).matches : []),
  /** Before something that can't make one by itself. */
  makeSurePlayerExists: async (): Promise<void> => void (await sendAsPlayer<MatchList>("GET", "matches")),
  matchInfo: (code: string) => send<MatchInfo>("GET", `matches/${code}`),
  gamesIn: async (code: string) => (await send<SharedGames>("GET", `matches/${code}/games`)).games,
  /** One of a match's finished games, and which side this player had in it. */
  async game(code: string, number: number): Promise<Pick<PlayedGame, "record"> & Partial<PlayedGame>> {
    const own = currentPlayer() && (await sendAsPlayer<PlayedGame>("GET", `games/${code}:${number}`).catch(() => null));
    return own || send<{ record: GameRecord }>("GET", `matches/${code}/games/${number}`);
  },
  /** By its ID in the player's own list, for the oldest games, which have no link. */
  ownGame: (id: string) => sendAsPlayer<PlayedGame>("GET", `games/${encodeURIComponent(id)}`),
  checkIn: (session: string) => send<PresenceInfo>("POST", "presence", { session }),
};

export const linkTo = (code: string) => `${SERVER}/j/${code}`;
