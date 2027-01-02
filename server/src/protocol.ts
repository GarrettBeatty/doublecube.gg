import { type DiceSeed, parseDiceSeed } from "./dice.js";
export type PlayerColor = "white" | "black";
/** What someone asks for when they start a match. */
export type ColorChoice = PlayerColor | "random";
export type CubeOwner = "none" | "white" | "black";
export type TurnPhase = "roll" | "move" | "double_response" | "game_over";
export type WinType = "normal" | "gammon" | "backgammon";

const WIN_TYPES: readonly WinType[] = ["normal", "gammon", "backgammon"];

/** Ways to lose a whole match without playing it out: leaving it on purpose, or running out of time. */
export type MatchLoss = "left" | "time";

/**
 * Board coordinate convention shared between the server and the game:
 * - Points are indexed 0..23.
 * - White moves 0 -> 23:
 *     - White bar = -1 (re-enters onto points 0..5)
 *     - White home board = points 18..23
 *     - White bear off = 24
 * - Black moves 23 -> 0:
 *     - Black bar = 24 (re-enters onto points 18..23)
 *     - Black home board = points 0..5
 *     - Black bear off = -1
 */
export const WHITE_BAR = -1;
export const WHITE_OFF = 24;
export const BLACK_BAR = 24;
export const BLACK_OFF = -1;

export interface Move {
  from: number;
  to: number;
}

export interface SerializedBoardState {
  /** Length 24: positive values = White checker count, negative values = Black checker count. */
  points: number[];
  whiteBar: number;
  blackBar: number;
  whiteOff: number;
  blackOff: number;
  turn: PlayerColor;
  dice: number[];
  remainingDice: number[];
  doublingCube: number;
  cubeOwner: CubeOwner;
  /** False when doubling is not allowed this game (Crawford game or 1-point match). */
  cubeEnabled: boolean;
  pendingDouble: boolean;
  turnPhase: TurnPhase;
  legalMoves: Move[];
  /** Set while a player offers to lose this game. The other one has to answer before play goes on. */
  resignOffer?: ResignOffer;
}

/** How the player would lose: a normal loss costs the cube's value once, a gammon twice and a backgammon three times. */
export interface ResignOffer {
  by: PlayerColor;
  winType: WinType;
}

export const MATCH_LENGTHS = [1, 3, 5, 7] as const;
export type MatchLength = (typeof MATCH_LENGTHS)[number];

/** The computer's levels are 1 to this. */
export const LEVEL_COUNT = 5;

export interface SerializedMatchState {
  length: MatchLength;
  whiteScore: number;
  blackScore: number;
  gameNumber: number;
  isCrawfordGame: boolean;
}

/**
 * The time both players have left, in milliseconds from when the message was sent, because the clocks of two devices
 * never agree. Messages of a match without a clock leave it out.
 */
export interface ClockState {
  /** Whose time is running. Nobody's before both players have been there, and between games. */
  running: PlayerColor | "none";
  /** What is left of this turn's free time. After that, the bank runs. */
  freeMs: number;
  whiteBankMs: number;
  blackBankMs: number;
  /** How long until the next game begins by itself. Only there between two games. */
  nextGameMs?: number;
  /**
   * How long whoever has to play has left to do so, before a match between strangers is called off without a loss.
   * Gone once both have played. From then on the time runs, and whoever leaves loses.
   */
  startMs?: number;
}

/** The longest thing a player can say at once. */
export const CHAT_MAX_LENGTH = 200;

/**
 * Joining a match happens over HTTP (see api.ts), which hands out a seat token. Playing happens over a
 * WebSocket at /ws/match/{code}, where the first message has to be a hello with that token.
 */
export const PROTOCOL_VERSION = 5;

// ============================================================================
// HTTP
// ============================================================================

/** The answer to creating or joining a match. The token proves whose seat it is, so it is never shown to anyone else. */
export interface SeatGrant {
  roomCode: string;
  seatToken: string;
}

/**
 * Who someone is, kept on their device. The server makes it up when they first play online, so nobody has to sign up.
 * It is sent with every request as "Authorization: Bearer {playerId}.{secret}".
 */
export interface PlayerCredentials {
  playerId: string;
  secret: string;
}

/** The answer to a game checking in with a random ID that it makes up each time it starts. */
export interface PresenceInfo {
  playersOnline: number;
  /** Whether this server pairs strangers (see /ws/queue). */
  findsOpponents?: boolean;
  /** What players can sign in with here, such as "google". Missing where they can't. */
  signInWith?: string[];
  /** Whether the server offers optional GNU Backgammon deep analysis (/api/analyze/gnubg). */
  hasGnubg?: boolean;
}

/** The answer to asking for a sign-in (see sign-in.ts). */
export interface SignInStart {
  /** The provider's page, to open in the browser. */
  url: string;
  /** Kept by the game, and handed in with the code that comes back through the browser. */
  ticket: string;
}

/** One of a player's own matches. */
export interface MatchSummary extends SeatGrant {
  matchLength: MatchLength;
  /** Waiting for a friend to join, being played, finished with a rematch still possible, or closed for good. */
  status: "waiting" | "playing" | "finished" | "closed";
  /** Empty while nobody has joined. */
  opponentName: string;
  opponentIsHere: boolean;
  /** Closed because the opponent left, instead of by standing still for too long. */
  opponentLeft: boolean;
  /** Set when the match was lost without being played out. */
  endedBy?: MatchLoss;
  /** Whether the match is over and this player won it. */
  youWon?: boolean;
  hasClock?: boolean;
  /** Set when the opponent is the computer. */
  computerLevel?: number;
  isYourTurn: boolean;
  /** The game on the board, for a small picture of it. Missing between games, and from servers before 2027-01-02. */
  board?: { points: number[]; whiteBar: number; blackBar: number; yourColor: PlayerColor };
  yourScore: number;
  opponentScore: number;
  /** In seconds since 1970. */
  updatedAt: number;
}

export interface MatchList {
  matches: MatchSummary[];
}

/** What anyone with the code may know about a match. */
export interface MatchInfo {
  roomCode: string;
  hostName: string;
  matchLength: MatchLength;
  /** Whether the second seat is free. Once it's taken, the same code lets others watch. */
  isOpen: boolean;
  /** Empty while the second seat is free. */
  guestName: string;
  hasClock: boolean;
  /** Whether it has been played to the end. Its players may still start a rematch. */
  isOver?: boolean;
  /** Set when the second player is the computer. */
  computerLevel?: number;
  /** While a seat is free: the hash of the first game's dice, for which whoever joins can add a number. */
  nextDiceHash?: string;
}

export interface ApiError {
  code: string;
  message: string;
}

// ============================================================================
// Client -> Server Messages
// ============================================================================

export type ClientMessage =
  /** Takes the seat the token belongs to, for the first time or after losing the connection. */
  | { type: "hello"; protocol: number; seatToken: string }
  /** Follows the match without a seat. Sent instead of a hello. */
  | { type: "watch"; protocol: number }
  /**
   * Gives the match up, which ends it. The other player wins it, if both have been in it and it isn't over yet.
   * Just closing the connection keeps the seat.
   */
  | { type: "leave_match" }
  /** Says one of the ready-made phrases. */
  | { type: "chat"; text: string }
  /** Adds this player's random number to the dice of the next game. Only the first one counts. */
  | ({ type: "dice_seed" } & DiceSeed)
  | GameAction
  | { type: "ping" };

export type GameAction =
  | { type: "roll_dice" }
  | { type: "make_move"; from: number; to: number }
  | { type: "undo_turn" }
  | { type: "end_turn" }
  | { type: "offer_double" }
  | { type: "respond_double"; accept: boolean }
  /** Offers to lose the game. It ends at once if the opponent couldn't win more by playing on. */
  | { type: "resign"; winType: WinType }
  /** From the opponent: whether that is enough. From the player who offered: false takes the offer back. */
  | { type: "respond_resign"; accept: boolean }
  | { type: "next_game" }
  | { type: "rematch" };

// ============================================================================
// Server -> Client Messages
// ============================================================================

export type ServerMessage =
  /**
   * Seated, but nobody has joined yet. Between strangers: joined, but not here yet. Then it has the opponent's name, and
   * how long they have left to come. Against the computer: the game begins once this player has added a number to the dice.
   */
  | { type: "waiting"; roomCode: string; matchLength: MatchLength; nextDiceHash?: string; opponentName?: string; startMs?: number; computerLevel?: number }
  | {
      type: "match_started" | "match_resumed";
      roomCode: string;
      playerColor: PlayerColor;
      opponentName: string;
      opponentIsHere: boolean;
      /** Set when the opponent is the computer. Its whole turn arrives at once, for the game to show at its own pace. */
      computerLevel?: number;
      /** Whether both players have been in this match. From then on, whoever leaves it loses it. */
      bothArrived?: boolean;
      state: SerializedBoardState;
      match: SerializedMatchState;
      /** The hash of the next game's dice, which the players can add a number to until it begins. See dice.ts. */
      nextDiceHash?: string;
      clock?: ClockState;
    }
  | {
      type: "state_update";
      state: SerializedBoardState;
      clock?: ClockState;
      lastEvent?: string;
      /** The checker move that caused this update, when there was one. */
      move?: Move;
    }
  | { type: "double_offered"; by: PlayerColor; newValue: number }
  | {
      type: "game_over";
      winner: PlayerColor;
      winType: WinType;
      pointsAwarded: number;
      state: SerializedBoardState;
      match: SerializedMatchState;
      /** Set when the loser lost the whole match without playing it out. */
      endedBy?: MatchLoss;
      /** The game's place in the link to it, /j/{code}/{number}. Missing when the match has no permanent code. */
      number?: number;
      clock?: ClockState;
    }
  /** What someone watching gets instead of match_started and match_resumed: when they come, and for every new game. */
  | {
      type: "watching";
      roomCode: string;
      whiteName: string;
      blackName: string;
      /** Set when Black or White is the computer, whose name is then "Computer". */
      computerLevel?: number;
      isNewGame: boolean;
      state: SerializedBoardState;
      match: SerializedMatchState;
      clock?: ClockState;
    }
  /** The clock has started, because both players have been there now. Other messages bring the time along. */
  | { type: "clock"; clock: ClockState }
  /** A player said something. Sent to both players, the one who said it included, but not to those who watch. Not stored. */
  | { type: "chat"; by: PlayerColor; text: string }
  /** What was said lately, oldest first, for a player who comes back while it is still known. Replaces what they have. */
  | { type: "chat_history"; lines: { by: PlayerColor; text: string }[] }
  /** How many people are watching, sent to everyone in the match. */
  | { type: "watchers"; count: number }
  /** The opponent opened the match, or closed it or lost the connection. Their seat stays theirs either way. */
  | { type: "opponent_presence"; isHere: boolean }
  /**
   * The match is gone: the opponent (or for someone watching, a player) left it, or it stood still for too long.
   * The winner is only there when leaving decided the match. A match between strangers can be called off before it has
   * really begun, which is no loss for either. Then it says who wasn't there. The player who left gets it too, as the
   * answer. The number is that of the last game with moves to look at, as in game_over.
   */
  | { type: "match_closed"; opponentLeft: boolean; winner?: PlayerColor; calledOff?: "you" | "opponent"; number?: number }
  | { type: "error"; code: string; message: string }
  | { type: "pong" };

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

/** Returns null for unsupported lengths. */
export function parseMatchLength(value: unknown): MatchLength | null {
  return MATCH_LENGTHS.find((length) => length === value) ?? null;
}

/** Returns null for anything but one of the computer's levels. */
/** Random when nothing was asked for, as by older games. Null when there is no such color. */
export function parseColorChoice(value: unknown): ColorChoice | null {
  return value === undefined ? "random" : value === "white" || value === "black" || value === "random" ? value : null;
}

export function parseLevel(value: unknown): number | null {
  return isInteger(value) && value >= 1 && value <= LEVEL_COUNT ? value : null;
}

/** Cleans up a name for showing to others. */
export function parsePlayerName(value: unknown): string {
  if (typeof value !== "string") return "Player";
  return [...value.replace(/[\p{C}\s]+/gu, " ").trim()].slice(0, 24).join("").trim() || "Player";
}

/**
 * One line of what a player typed, or "" if nothing is left of it. Takes out what could turn around or break up the text
 * beside it, but keeps the invisible characters that join letters and emoji.
 */
export function parseChatText(value: unknown): string {
  if (typeof value !== "string") return "";
  const line = value.replace(/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\u202A-\u202E\u2066-\u2069\s]+/gu, " ").trim();
  return /[^\p{C}\p{Z}]/u.test(line) ? [...line].slice(0, CHAT_MAX_LENGTH).join("").trim() : "";
}

/**
 * Safely parses and validates an incoming JSON string from a client.
 * Returns null if the payload is malformed or does not match the protocol.
 */
export function parseClientMessage(raw: string): ClientMessage | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return null;
  }

  const msg = parsed as Record<string, unknown>;
  if (typeof msg.type !== "string") {
    return null;
  }

  switch (msg.type) {
    case "hello":
      if (!isInteger(msg.protocol) || !isNonEmptyString(msg.seatToken)) return null;
      return { type: "hello", protocol: msg.protocol, seatToken: msg.seatToken };

    case "watch":
      if (!isInteger(msg.protocol)) return null;
      return { type: "watch", protocol: msg.protocol };

    case "leave_match":
      return { type: "leave_match" };

    case "chat": {
      const text = parseChatText(msg.text);
      return text ? { type: "chat", text } : null;
    }

    case "dice_seed": {
      const seed = parseDiceSeed(msg.hash, msg.seed);
      return seed && { type: "dice_seed", ...seed };
    }

    case "roll_dice":
      return { type: "roll_dice" };

    case "make_move":
      if (!isInteger(msg.from) || !isInteger(msg.to)) return null;
      return { type: "make_move", from: msg.from, to: msg.to };

    case "undo_turn":
      return { type: "undo_turn" };

    case "end_turn":
      return { type: "end_turn" };

    case "offer_double":
      return { type: "offer_double" };

    case "respond_double":
      if (typeof msg.accept !== "boolean") return null;
      return { type: "respond_double", accept: msg.accept };

    case "resign":
      if (msg.winType !== undefined && !WIN_TYPES.includes(msg.winType as WinType)) return null;
      return { type: "resign", winType: (msg.winType as WinType | undefined) ?? "normal" };

    case "respond_resign":
      if (typeof msg.accept !== "boolean") return null;
      return { type: "respond_resign", accept: msg.accept };

    case "next_game":
      return { type: "next_game" };

    case "rematch":
      return { type: "rematch" };

    case "ping":
      return { type: "ping" };

    default:
      return null;
  }
}

// ============================================================================
// Finding an opponent, over a WebSocket at /ws/queue. Closing it ends the search.
// ============================================================================

export type QueueClientMessage =
  /**
   * The first message. The player's ID and secret are in here because addresses end up in logs. Someone whose opponent
   * wasn't there, or who lost the connection, says how long they have waited already, and gets that place in line.
   */
  | { type: "search"; protocol: number; playerId: string; secret: string; playerName: string; matchLengths: MatchLength[]; waitedMs?: number }
  | { type: "ping" };

export type QueueServerMessage =
  /** The search has begun. */
  | { type: "searching" }
  /** The match is ready to be played at /ws/match/{code}. The server closes this connection. */
  | ({ type: "opponent_found"; opponentName: string; matchLength: MatchLength } & SeatGrant)
  /** The search is over without an opponent. The server closes this connection. */
  | { type: "error"; code: string; message: string }
  | { type: "pong" };

/** Returns null if the payload is malformed or does not match the protocol. */
export function parseQueueMessage(raw: string): QueueClientMessage | null {
  let message: Record<string, unknown> | null;
  try {
    message = JSON.parse(raw);
  } catch {
    return null;
  }
  if (message?.type === "ping") return { type: "ping" };
  if (message?.type !== "search" || !isInteger(message.protocol)) return null;
  if (!isNonEmptyString(message.playerId) || !isNonEmptyString(message.secret) || !Array.isArray(message.matchLengths)) return null;
  const matchLengths = message.matchLengths.map(parseMatchLength).filter((length) => length !== null);
  if (matchLengths.length === 0 || matchLengths.length !== message.matchLengths.length) return null;
  return {
    type: "search",
    protocol: message.protocol,
    playerId: message.playerId,
    secret: message.secret,
    playerName: parsePlayerName(message.playerName),
    matchLengths: [...new Set(matchLengths)],
    ...(isInteger(message.waitedMs) && message.waitedMs > 0 ? { waitedMs: message.waitedMs } : {}),
  };
}
