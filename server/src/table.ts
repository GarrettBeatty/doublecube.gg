import { parseClientMessage, PROTOCOL_VERSION, ServerMessage } from "./protocol.js";
import { MatchRoom, Place, RoomError } from "./room.js";

const MAX_MESSAGE_LENGTH = 1024;

/** Every move goes out to everyone watching, so there has to be some limit. */
export const MAX_WATCHERS = 50;

/** One player's or watcher's connection, whatever kind of socket the host uses. */
export interface Connection {
  /** Null until the player has shown the token of a seat, or someone has asked to watch. */
  place: Place | null;
  send(message: ServerMessage): void;
  close(): void;
}

/** Handles one message from a connection. The host saves the room afterwards. */
export function receive(room: MatchRoom | null, all: Iterable<Connection>, from: Connection, raw: string, now: number): void {
  const message = raw.length <= MAX_MESSAGE_LENGTH ? parseClientMessage(raw) : null;
  try {
    // Hosts wake the room at its deadlines, but a message can come in just before that.
    const wasTooLate = room?.keepTime(now) ?? false;
    if (!message) throw new RoomError("INVALID_MESSAGE", "Malformed or unsupported message payload.");
    if (message.type === "ping") {
      from.send({ type: "pong" });
    } else if (message.type === "hello") {
      takeSeat(room, all, from, message, now);
    } else if (message.type === "watch") {
      startWatching(room, all, from, message.protocol, now);
    } else if (from.place === null || from.place === "watchers" || !room || room.isClosed) {
      throw new RoomError("NOT_SEATED", "You are not playing in this match.");
    } else if (message.type === "leave_match") {
      const seat = from.place;
      from.place = null;
      room.leave(seat, now);
      from.close();
    } else if (message.type === "chat") {
      room.chat(from.place, message.text, now);
    } else if (message.type === "dice_seed") {
      room.addDiceSeed(from.place, message, now);
    } else if (!wasTooLate) {
      room.act(from.place, message, now);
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

/** Frees the place of a connection that is gone. The host saves the room afterwards. */
export function release(room: MatchRoom | null, all: Iterable<Connection>, connection: Connection): void {
  const { place } = connection;
  if (place === null) return;
  connection.place = null;
  if (place === "watchers") announceWatchers(all);
  else room?.disconnect(place);
}

function takeSeat(
  room: MatchRoom | null,
  all: Iterable<Connection>,
  from: Connection,
  hello: { protocol: number; seatToken: string },
  now: number,
): void {
  if (from.place !== null) return;
  if (hello.protocol !== PROTOCOL_VERSION) return refuseOldVersion(from);
  const seat = room?.seatOf(hello.seatToken) ?? null;
  if (!room || seat === null) return refuse(from, "REJOIN_FAILED", room?.describeEnd(hello.seatToken) ?? "That match has ended.");

  // The old connection may still look alive, or belong to another window.
  for (const connection of all) {
    if (connection.place !== seat) continue;
    connection.place = null;
    refuse(connection, "SEAT_TAKEN_OVER", "This match was opened somewhere else.");
  }
  from.place = seat;
  room.connect(seat, now);
  const count = countWatchers(all);
  if (count > 0) from.send({ type: "watchers", count });
}

function startWatching(room: MatchRoom | null, all: Iterable<Connection>, from: Connection, protocol: number, now: number): void {
  if (from.place !== null) return;
  if (protocol !== PROTOCOL_VERSION) return refuseOldVersion(from);
  if (!room || room.isClosed) return refuse(from, "REJOIN_FAILED", "That match has ended.");
  if (!room.hasStarted) return refuse(from, "REJOIN_FAILED", "That match hasn't started yet.");
  if (countWatchers(all) >= MAX_WATCHERS) return refuse(from, "REJOIN_FAILED", "Too many people are watching that match already.");
  from.place = "watchers";
  for (const message of room.describeToWatcher(now)) from.send(message);
  announceWatchers(all);
}

function countWatchers(all: Iterable<Connection>): number {
  return [...all].filter((connection) => connection.place === "watchers").length;
}

function announceWatchers(all: Iterable<Connection>): void {
  const count = countWatchers(all);
  for (const connection of all) if (connection.place !== null) connection.send({ type: "watchers", count });
}

function refuse(connection: Connection, code: string, message: string): void {
  connection.send({ type: "error", code, message });
  connection.close();
}

function refuseOldVersion(connection: Connection): void {
  refuse(connection, "UPDATE_REQUIRED", "Please update DoubleCube to play online.");
}
