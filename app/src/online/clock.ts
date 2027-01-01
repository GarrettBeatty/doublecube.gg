import type { ClockState, PlayerColor } from "../../../server/src/protocol";

/** The server gives this much for every turn, and this much for the match per point it is played to (server/src/clock.ts). */
export const FREE_SECONDS = 12;
export const MINUTES_PER_POINT = 2;
/** From here on, the player is warned. */
const SHORT_MS = 20_000;

/**
 * The time both players have left, as the server last told it. "Now" is this device's own running time, so the two
 * clocks never have to agree. The server alone decides when somebody's time is up.
 */
export class MatchClock {
  constructor(private readonly state: ClockState, private readonly toldAt: number) {}

  get running(): PlayerColor | null {
    return this.state.running === "none" ? null : this.state.running;
  }

  /** What is left of this turn's free time. */
  freeOf(color: PlayerColor, now: number): number {
    return color === this.running ? Math.max(0, this.state.freeMs - (now - this.toldAt)) : 0;
  }

  bankOf(color: PlayerColor, now: number): number {
    const bank = color === "white" ? this.state.whiteBankMs : this.state.blackBankMs;
    return color === this.running ? Math.max(0, bank - Math.max(0, now - this.toldAt - this.state.freeMs)) : bank;
  }

  /** Whether this player has to hurry. */
  isShort(color: PlayerColor, now: number): boolean {
    return color === this.running && this.freeOf(color, now) + this.bankOf(color, now) <= SHORT_MS;
  }

  /** How long until the next game begins by itself, or null when it doesn't. */
  nextGameIn(now: number): number | null {
    return this.left(this.state.nextGameMs, now);
  }

  /** How long whoever has to play has left before a match between strangers is called off, or null in every other one. */
  startsWithin(now: number): number | null {
    return this.left(this.state.startMs, now);
  }

  private left(ms: number | undefined, now: number): number | null {
    return ms === undefined ? null : Math.max(0, ms - (now - this.toldAt));
  }
}

/** Rounds up, so that 0:00 really means that no time is left. */
export function formatTime(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
