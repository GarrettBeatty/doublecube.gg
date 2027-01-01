import { SeatGrant } from "./protocol.js";
import { RoomError } from "./room.js";

/** How many matches someone can have at once, invites included. */
export const MAX_MATCHES = 20;

/** How many unfinished matches against the computer stay in someone's list, besides the ones above. */
export const MAX_COMPUTER_MATCHES = 5;

/** How many matches someone can begin or join within {@link NEW_MATCHES_MS}, also when they leave them again. */
export const MAX_NEW_MATCHES = 40;
export const NEW_MATCHES_MS = 60 * 60_000;

/** How many devices can be signed in as one player, besides the one where the player was made. */
export const MAX_SIGNED_IN_DEVICES = 10;

/** What stands in matches and stored games in place of the name of someone who deleted their profile. */
export const DELETED_NAME = "Deleted player";

/** Plain data, so a host can store it. */
export interface SavedPlayer {
  secretHash: string;
  /** The secrets of the other devices that signed in as this player, oldest first. */
  deviceHashes?: string[];
  createdAt: number;
  /** The seats this player holds, oldest first. What happens in those matches is only known by the matches. */
  seats: SeatGrant[];
  /** When this player took the latest seats, oldest first. Players from before this was counted have none. */
  seatTimes?: number[];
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
    const isKnown = secretHash === this.data.secretHash || this.data.deviceHashes?.includes(secretHash);
    return isKnown ? structuredClone(this.data.seats) : null;
  }

  /** Lets one more device play as this player. Beyond the limit, the one that signed in first has to do it again. */
  public addDevice(secretHash: string): void {
    this.data.deviceHashes = [...(this.data.deviceHashes ?? []), secretHash].slice(-MAX_SIGNED_IN_DEVICES);
  }

  public addSeat(seat: SeatGrant, now: number): void {
    if (this.data.seats.some(({ seatToken }) => seatToken === seat.seatToken)) return;
    this.data.seats.push({ roomCode: seat.roomCode, seatToken: seat.seatToken });
    this.data.seatTimes = [...this.recentSeatTimes(now), now].slice(-MAX_NEW_MATCHES);
  }

  /** How many matches this player has begun or joined lately. */
  public newMatches(now: number): number {
    return this.recentSeatTimes(now).length;
  }

  private recentSeatTimes(now: number): number[] {
    return (this.data.seatTimes ?? []).filter((time) => now - time < NEW_MATCHES_MS);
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
