import { parseClientMessage, PROTOCOL_VERSION, ServerMessage } from "./protocol.js";
import { MatchRoom, RoomError, SeatIndex } from "./room.js";

const MAX_MESSAGE_LENGTH = 1024;

/** One player's connection, whatever kind of socket the host uses. */
export interface Connection {
  /** Null until the player has shown the token of a seat. */
  seat: SeatIndex | null;
  send(message: ServerMessage): void;
  close(): void;
}

/** Handles one message from a connection. The host saves the room afterwards. */
export function receive(room: MatchRoom | null, all: Iterable<Connection>, from: Connection, raw: string, now: number): void {
  const message = raw.length <= MAX_MESSAGE_LENGTH ? parseClientMessage(raw) : null;
  try {
    if (!message) throw new RoomError("INVALID_MESSAGE", "Malformed or unsupported message payload.");
    if (message.type === "ping") {
      from.send({ type: "pong" });
    } else if (message.type === "hello") {
      takeSeat(room, all, from, message, now);
    } else if (from.seat === null || !room || room.isClosed) {
      throw new RoomError("NOT_SEATED", "You are not in this match.");
    } else if (message.type === "leave_match") {
      const seat = from.seat;
      from.seat = null;
      room.leave(seat);
      from.close();
    } else {
      room.act(from.seat, message, now);
    }
  } catch (error) {
    const known = error instanceof RoomError;
    if (!known) console.error(error);
    from.send({
      type: "error",
      code: known ? error.code : "INTERNAL_ERROR",
      message: known ? error.message : "An unexpected error occurred.",
    });
  }
}

function takeSeat(
  room: MatchRoom | null,
  all: Iterable<Connection>,
  from: Connection,
  hello: { protocol: number; seatToken: string },
  now: number,
): void {
  if (from.seat !== null) return;
  const refuse = (code: string, message: string) => {
    from.send({ type: "error", code, message });
    from.close();
  };

  if (hello.protocol !== PROTOCOL_VERSION) return refuse("UPDATE_REQUIRED", "Please update DoubleCube to play online.");
  const seat = room?.seatOf(hello.seatToken) ?? null;
  if (!room || seat === null) return refuse("REJOIN_FAILED", "That match has ended.");

  // The old connection may still look alive, or belong to another window.
  for (const connection of all) {
    if (connection.seat !== seat) continue;
    connection.seat = null;
    connection.send({ type: "error", code: "SEAT_TAKEN_OVER", message: "This match was opened somewhere else." });
    connection.close();
  }
  from.seat = seat;
  room.connect(seat, now);
}
