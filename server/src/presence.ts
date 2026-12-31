/** How long someone counts as online after their game last checked in. The game does so every 30 seconds. */
export const PRESENCE_MS = 75_000;

/** Counts the open games. */
export class PresenceCounter {
  /** When each game last checked in, the longest silent ones first. */
  private readonly lastSeen: Map<string, number>;

  constructor(saved: [string, number][] = []) {
    this.lastSeen = new Map(saved);
  }

  public save(): [string, number][] {
    return [...this.lastSeen];
  }

  /** Notes that a game is open, and returns how many are. */
  public checkIn(session: string, now: number): number {
    // Moves it to the end
    this.lastSeen.delete(session);
    this.lastSeen.set(session, now);
    return this.count(now);
  }

  public count(now: number): number {
    for (const [other, time] of this.lastSeen) {
      if (now - time < PRESENCE_MS) break;
      this.lastSeen.delete(other);
    }
    return this.lastSeen.size;
  }
}
