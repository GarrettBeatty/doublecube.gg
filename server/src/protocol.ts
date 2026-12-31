export type PlayerColor = "white" | "black";
export type CubeOwner = "none" | "white" | "black";
export type TurnPhase = "roll" | "move" | "double_response" | "game_over";
export type WinType = "normal" | "gammon" | "backgammon";

/**
 * Board coordinate convention shared between server and Unity client:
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
  pendingDouble: boolean;
  turnPhase: TurnPhase;
  legalMoves: Move[];
}

// ============================================================================
// Client -> Server Messages
// ============================================================================

export type ClientMessage =
  | { type: "quick_match"; playerName: string }
  | { type: "create_room"; playerName: string }
  | { type: "join_room"; roomCode: string; playerName: string }
  | { type: "roll_dice" }
  | { type: "make_move"; from: number; to: number }
  | { type: "undo_turn" }
  | { type: "end_turn" }
  | { type: "offer_double" }
  | { type: "respond_double"; accept: boolean }
  | { type: "resign" }
  | { type: "rematch" }
  | { type: "ping" };

// ============================================================================
// Server -> Client Messages
// ============================================================================

export type ServerMessage =
  | { type: "room_created"; roomCode: string; playerColor: PlayerColor }
  | {
      type: "match_started";
      roomCode: string;
      playerColor: PlayerColor;
      opponentName: string;
      state: SerializedBoardState;
    }
  | { type: "state_update"; state: SerializedBoardState; lastEvent?: string }
  | { type: "double_offered"; by: PlayerColor; newValue: number }
  | {
      type: "game_over";
      winner: PlayerColor;
      winType: WinType;
      pointsAwarded: number;
      state: SerializedBoardState;
    }
  | { type: "opponent_disconnected" }
  | { type: "error"; code: string; message: string }
  | { type: "pong" };

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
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
    case "quick_match":
      if (!isNonEmptyString(msg.playerName)) return null;
      return { type: "quick_match", playerName: msg.playerName.trim().slice(0, 32) };

    case "create_room":
      if (!isNonEmptyString(msg.playerName)) return null;
      return { type: "create_room", playerName: msg.playerName.trim().slice(0, 32) };

    case "join_room":
      if (!isNonEmptyString(msg.roomCode) || !isNonEmptyString(msg.playerName)) {
        return null;
      }
      return {
        type: "join_room",
        roomCode: msg.roomCode.trim().toUpperCase(),
        playerName: msg.playerName.trim().slice(0, 32),
      };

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
      return { type: "resign" };

    case "rematch":
      return { type: "rematch" };

    case "ping":
      return { type: "ping" };

    default:
      return null;
  }
}
