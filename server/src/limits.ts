/** How many messages one connection can send at once. Playing a whole game as fast as a script can takes fewer. */
export const MESSAGE_BURST = 500;
/** How many more it can send every second after that. People send one or two. */
export const MESSAGES_PER_SECOND = 10;

/**
 * Notices connections that send far more than any game would. The counts are only in memory: a host that forgets
 * them while nobody says anything has lost nothing.
 */
export class MessageLimit {
  private readonly connections = new WeakMap<object, { left: number; at: number }>();

  /** Counts one message. Returns false when it was one too many, and the host should close the connection. */
  public allows(connection: object, now: number): boolean {
    const { left, at } = this.connections.get(connection) ?? { left: MESSAGE_BURST, at: now };
    const refilled = Math.min(MESSAGE_BURST, left + (Math.max(0, now - at) / 1000) * MESSAGES_PER_SECOND);
    this.connections.set(connection, { left: Math.max(0, refilled - 1), at: now });
    return refilled >= 1;
  }
}

/**
 * Whom a limit for one visitor counts for. With IPv6, one household or server has a whole block of addresses and can
 * use a new one for every request, so the block counts: the first half of the address.
 */
export function visitorOf(address: string): string {
  if (!address.includes(":")) return address;
  const [start, end] = address.toLowerCase().split("::");
  const groups = start === "" ? [] : start.split(":");
  if (end !== undefined) {
    const rest = end === "" ? [] : end.split(":");
    while (groups.length + rest.length < 8) groups.push("0");
    groups.push(...rest);
  }
  return groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, "")).join(":");
}
