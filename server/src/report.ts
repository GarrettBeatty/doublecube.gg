import type { PlayerColor, TurnPhase } from "./protocol.js";
import type { SavedRoom } from "./room.js";

/** What the owner's dashboard shows about a match. Everything in it is picked by hand, so no seat token can slip in. */
export interface MatchReport {
  code: string;
  /** Goes with the match's finished games in the database. Empty in an older match that hasn't finished one. */
  matchId: string;
  status: "waiting" | "playing" | "finished" | "closed";
  matchLength: number;
  gameNumber: number;
  turn: PlayerColor | null;
  phase: TurnPhase | null;
  cube: number;
  players: { name: string; color: PlayerColor; score: number; isHere: boolean; playerId: string }[];
  /** Who ended it by leaving. Empty when nobody did. */
  leftBy: string;
  // In seconds since 1970
  updatedAt: number;
  expiresAt: number;
}

export function reportOn({ code, id, seats, match, game, isClosed, leftBy, updatedAt, expiresAt }: SavedRoom): MatchReport {
  const isOver = match.whiteScore >= match.length || match.blackScore >= match.length;
  return {
    code,
    matchId: id ?? "",
    status: isClosed ? "closed" : !game ? "waiting" : isOver ? "finished" : "playing",
    matchLength: match.length,
    gameNumber: match.gameNumber,
    turn: game?.state.turn ?? null,
    phase: game?.state.turnPhase ?? null,
    cube: game?.state.doublingCube ?? 1,
    players: seats
      .filter((seat) => seat !== null)
      .map((seat) => ({
        name: seat.name,
        color: seat.color,
        score: seat.color === "white" ? match.whiteScore : match.blackScore,
        isHere: seat.connected,
        playerId: seat.playerId ?? "",
      })),
    leftBy: (leftBy !== null && seats[leftBy]?.name) || "",
    updatedAt: Math.floor(updatedAt / 1000),
    expiresAt: Math.floor(expiresAt / 1000),
  };
}
