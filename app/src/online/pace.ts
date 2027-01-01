import type { PlayerColor, ServerMessage } from "../../../server/src/protocol";
import type { ServerGame } from "./server-game";

/** How long the computer seems to take before each thing it does, in milliseconds. */
const PAUSES: Record<string, number> = { rolled: 550, rolled_no_moves: 550, moved: 450, ended_turn: 300, offered_double: 550, accepted_double: 750, refused_resignation: 750 };
/** The first move waits for the dice to come to rest. */
const FIRST_MOVE = 750;

/** The server sends the computer's whole turn at once. This is how long to wait before showing the next part of it. */
export function pauseBefore(message: ServerMessage, computer: PlayerColor, { game, moves, resignOffer }: Pick<ServerGame, "game" | "moves" | "resignOffer">): number {
  if (message.type === "game_over") {
    if (game.turn === computer) return moves.length > 0 && message.winner === computer ? PAUSES.moved : 0;
    // The computer gave its answer, unless the player just made the last move.
    return game.pendingDouble || resignOffer ? PAUSES.accepted_double : 0;
  }
  if (message.type !== "state_update") return 0;
  const [, color, action] = /^(white|black)_(\w+)$/.exec(message.lastEvent ?? "") ?? [];
  if (color !== computer) return 0;
  return action === "moved" && moves.length === 0 ? FIRST_MOVE : (PAUSES[action] ?? 0);
}
