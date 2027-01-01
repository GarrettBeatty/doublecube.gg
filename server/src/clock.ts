import type { ClockState, MatchLength, PlayerColor } from "./protocol.js";

/** What every turn gets before it costs anything. */
export const FREE_MS = 12_000;
/** What each player gets for the whole match, for every point it is played to. */
export const BANK_PER_POINT_MS = 2 * 60_000;

/** Plain data, stored with the match. */
export interface SavedClock {
  /** What is left in each player's bank, in milliseconds. While a player's time runs, it isn't taken off yet. */
  bank: Record<PlayerColor, number>;
  /** Whose time runs, and since when. Null before the match has really begun, and between games. */
  running: { player: PlayerColor; since: number } | null;
}

/**
 * The time both players have left. Every turn begins with some free time, and after that it uses up the player's bank.
 * It is only told what time it is, and never looks at a clock itself.
 */
export class TurnClock {
  private constructor(private readonly data: SavedClock) {}

  public static forMatch(length: MatchLength): TurnClock {
    const bank = length * BANK_PER_POINT_MS;
    return new TurnClock({ bank: { white: bank, black: bank }, running: null });
  }

  public static restore(saved: SavedClock): TurnClock {
    return new TurnClock(structuredClone(saved));
  }

  public save(): SavedClock {
    return structuredClone(this.data);
  }

  /** Whose time has to run now, or null for nobody's. Nothing changes while it stays the same player's. */
  public runFor(player: PlayerColor | null, now: number): void {
    const { running, bank } = this.data;
    if (running?.player === player) return;
    if (running) bank[running.player] = this.bankLeft(running, now);
    this.data.running = player && { player, since: now };
  }

  /** When the running player's time is up. */
  public get deadline(): number {
    const { running, bank } = this.data;
    return running ? running.since + FREE_MS + bank[running.player] : Infinity;
  }

  /** Who has run out of time, or null. */
  public loserAt(now: number): PlayerColor | null {
    return this.data.running && now >= this.deadline ? this.data.running.player : null;
  }

  public describe(now: number): ClockState {
    const { running, bank } = this.data;
    const left = running ? { ...bank, [running.player]: this.bankLeft(running, now) } : bank;
    return {
      running: running?.player ?? "none",
      freeMs: running ? Math.max(0, running.since + FREE_MS - now) : 0,
      whiteBankMs: left.white,
      blackBankMs: left.black,
    };
  }

  private bankLeft({ player, since }: { player: PlayerColor; since: number }, now: number): number {
    const used = Math.max(0, now - since - FREE_MS);
    return Math.max(0, this.data.bank[player] - used);
  }
}
