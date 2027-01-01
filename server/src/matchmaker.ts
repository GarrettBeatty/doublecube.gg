import { createMatch, Directory, identifyPlayer, requireRoom } from "./api.js";
import { MatchLength, parseQueueMessage, PROTOCOL_VERSION, QueueServerMessage, SeatGrant } from "./protocol.js";
import { RoomError } from "./room.js";

const MAX_MESSAGE_LENGTH = 1024;
/** Nobody can check how long someone says they have waited, so it only counts up to here. */
export const MAX_WAITED_MS = 10 * 60_000;

/** Someone looking for an opponent. Plain data, so a host can keep it with the connection while it sleeps. */
export interface Searcher {
  playerId: string;
  name: string;
  /** The lengths this player is happy with. */
  matchLengths: MatchLength[];
  /** When the search began. */
  since: number;
  /** Coarse region hint from the host, never an exact location. */
  region?: string;
}

/** One searching player's connection, whatever kind of socket the host uses. */
export interface QueueConnection {
  /** Whether a search was asked for. There is one per connection. */
  hasAsked: boolean;
  /** Null until the player has shown who they are, and again once the search is over. */
  searcher: Searcher | null;
  /** False once the connection is closed or has gone silent. */
  readonly isOpen: boolean;
  /** Coarse region hint from the host, if known. */
  readonly region?: string;
  send(message: QueueServerMessage): void;
  close(): void;
}

/** The shortest length that both accept, or null when these two can't play each other. Ratings will be compared here. */
export function lengthFor(a: Searcher, b: Searcher): MatchLength | null {
  if (a.playerId === b.playerId) return null;
  const shared = a.matchLengths.filter((length) => b.matchLengths.includes(length));
  return shared.length > 0 ? (Math.min(...shared) as MatchLength) : null;
}

/** Finds the next two to play each other. Whoever has waited longest goes first, and gets who has waited next longest. */
export function findPair<T extends { searcher: Searcher }>(waiting: T[]): { first: T; second: T; length: MatchLength } | null {
  const line = [...waiting].sort((a, b) => a.searcher.since - b.searcher.since);
  for (const [i, first] of line.entries()) {
    for (const second of line.slice(i + 1)) {
      const length = lengthFor(first.searcher, second.searcher);
      if (length !== null) return { first, second, length };
    }
  }
  return null;
}

type Waiting = QueueConnection & { searcher: Searcher };

/**
 * Pairs people who are looking for an opponent. Who is searching is only known by the connections, so a closed one
 * leaves the search, and a host that restarts has nothing to restore.
 */
export class Matchmaker {
  /** Players whose match is being made right now. */
  private readonly beingPaired = new Set<string>();

  constructor(
    private readonly directory: Directory,
    private readonly connections: () => Iterable<QueueConnection>,
  ) {}

  /** Handles one message from a connection. */
  public async receive(from: QueueConnection, raw: string, now: number): Promise<void> {
    try {
      const message = raw.length <= MAX_MESSAGE_LENGTH ? parseQueueMessage(raw) : null;
      if (!message) throw new RoomError("INVALID_MESSAGE", "Malformed or unsupported message payload.");
      if (message.type === "ping") return from.send({ type: "pong" });
      if (from.hasAsked) return;
      from.hasAsked = true;
      if (message.protocol !== PROTOCOL_VERSION) throw new RoomError("UPDATE_REQUIRED", "Please update DoubleCube to play online.");

      const player = await identifyPlayer(this.directory, message.playerId, message.secret);
      await requireRoom(this.directory, player);
      // They may have given up in the meantime.
      if (!from.isOpen) return;
      const since = Math.min(now - Math.min(message.waitedMs ?? 0, MAX_WAITED_MS), ...this.endOtherSearches(player.id));
      from.searcher = {
        playerId: player.id,
        name: message.playerName,
        matchLengths: message.matchLengths,
        since,
        ...(from.region ? { region: from.region } : {}),
      };
      from.send({ type: "searching" });
    } catch (error) {
      return refuse(from, error);
    }
    await this.pairUp();
  }

  /** Pairs everyone who can be. Hosts call it after a restart too, which may have interrupted this. */
  public async pairUp(): Promise<void> {
    const matches: Promise<void>[] = [];
    for (let pair = findPair(this.waiting()); pair; pair = findPair(this.waiting())) {
      this.beingPaired.add(pair.first.searcher.playerId).add(pair.second.searcher.playerId);
      matches.push(this.startMatch(pair.first, pair.second, pair.length));
    }
    await Promise.all(matches);
  }

  private waiting(): Waiting[] {
    return [...this.connections()].filter(
      (c): c is Waiting => c.isOpen && c.searcher !== null && !this.beingPaired.has(c.searcher.playerId),
    );
  }

  private async startMatch(first: Waiting, second: Waiting, length: MatchLength): Promise<void> {
    const [a, b] = [first.searcher, second.searcher];
    try {
      // Strangers always play with a clock. Both expect to finish in one sitting.
      const seatA = await createMatch(this.directory, a.name, length, true, true, null, [a.region, b.region]);
      const seatB = await this.directory.joinMatch(seatA.roomCode, b.name);
      // If one has gone in the meantime, the other keeps their place in line. Nobody hears of that match, and it runs out.
      if (isSearching(first) && isSearching(second)) {
        // From here on the match is in both players' lists, so even someone who loses the connection now can find it.
        await Promise.all([this.directory.addSeat(a.playerId, seatA), this.directory.addSeat(b.playerId, seatB)]);
        tell(first, seatA, b.name, length);
        tell(second, seatB, a.name, length);
      }
    } catch (error) {
      refuse(first, error);
      refuse(second, error);
    } finally {
      this.beingPaired.delete(a.playerId);
      this.beingPaired.delete(b.playerId);
    }
    await this.pairUp();
  }

  /** Someone who searches in a second window, or again after losing the connection, keeps the place they had. */
  private endOtherSearches(playerId: string): number[] {
    const others = [...this.connections()].filter((c) => c.searcher?.playerId === playerId);
    const times = others.map((c) => c.searcher!.since);
    for (const other of others) refuse(other, new RoomError("SEARCH_TAKEN_OVER", "You started looking for an opponent somewhere else."));
    return times;
  }
}

function isSearching(connection: QueueConnection): boolean {
  return connection.isOpen && connection.searcher !== null;
}

function tell(connection: QueueConnection, seat: SeatGrant, opponentName: string, matchLength: MatchLength): void {
  connection.searcher = null;
  connection.send({ type: "opponent_found", roomCode: seat.roomCode, seatToken: seat.seatToken, opponentName, matchLength });
  connection.close();
}

function refuse(connection: QueueConnection, error: unknown): void {
  const known = error instanceof RoomError;
  if (!known) console.error(error);
  connection.searcher = null;
  connection.send({
    type: "error",
    code: known ? error.code : "INTERNAL_ERROR",
    message: known ? error.message : "Something went wrong. Please try again.",
  });
  connection.close();
}
