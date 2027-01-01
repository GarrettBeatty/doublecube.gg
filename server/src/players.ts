import { SeatGrant } from "./protocol.js";
import { RoomError } from "./room.js";

/** How many matches someone can have at once, invites included. */
export const MAX_MATCHES = 20;

/** What stands in matches and stored games in place of the name of someone who deleted their profile. */
export const DELETED_NAME = "Deleted player";

/** Plain data, so a host can store it. */
export interface SavedPlayer {
  secretHash: string;
  createdAt: number;
  /** The seats this player holds, oldest first. What happens in those matches is only known by the matches. */
  seats: SeatGrant[];
}

/** One person's list of seats, the same on every host. */
export class PlayerRecord {
  constructor(private readonly data: SavedPlayer) {}

  public static create(secretHash: string, now: number): PlayerRecord {
    return new PlayerRecord({ secretHash, createdAt: now, seats: [] });
  }

  public save(): SavedPlayer {
    return structuredClone(this.data);
  }

  /** Null when the secret is wrong. */
  public seats(secretHash: string): SeatGrant[] | null {
    return secretHash === this.data.secretHash ? structuredClone(this.data.seats) : null;
  }

  public addSeat(seat: SeatGrant): void {
    this.data.seats.push({ roomCode: seat.roomCode, seatToken: seat.seatToken });
  }

  /** Forgets matches that are over. */
  public dropSeats(seatTokens: string[]): void {
    this.data.seats = this.data.seats.filter((seat) => !seatTokens.includes(seat.seatToken));
  }
}

export function unknownPlayer(): RoomError {
  return new RoomError("UNKNOWN_PLAYER", "The server doesn't know this player. Please try again.");
}

/** Only this is stored, so nobody can play as someone else with what is on the server. */
export async function hashSecret(secret: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
