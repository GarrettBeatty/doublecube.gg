import { type MatchLength, type PlayerCredentials, PROTOCOL_VERSION, type QueueClientMessage, type QueueServerMessage } from "../../../server/src/protocol";

const PING_MS = 8_000;
const SILENCE_MS = 20_000;
const ATTEMPT_MS = 8_000;
const [FIRST_RETRY_MS, LAST_RETRY_MS] = [500, 5_000];
/** Somewhere that doesn't pair strangers, trying would otherwise go on forever. */
const FIRST_ATTEMPTS = 4;

export type FoundOpponent = Extract<QueueServerMessage, { type: "opponent_found" }>;

export interface Search {
  player: PlayerCredentials;
  name: string;
  lengths: MatchLength[];
  /** When it began, by this device's clock. */
  since: number;
}

interface Events {
  found(opponent: FoundOpponent): void;
  /** The search is over without an opponent. */
  fail(reason: string): void;
}

/**
 * Looks for a stranger to play. The search lasts as long as its connection, so nobody is paired with someone who has
 * gone. A dropped connection is made again, and keeps the place in line.
 */
export class OpponentFinder {
  private socket: WebSocket | null = null;
  private isOver = false;
  private wasAccepted = false;
  private attempts = 0;
  private openedAt = 0;
  private heardAt = 0;
  private pingedAt = 0;
  private retryMs = FIRST_RETRY_MS;
  private retryAt = 0;
  private readonly timer: ReturnType<typeof setInterval>;

  constructor(private readonly address: string, private readonly search: Search, private readonly events: Events) {
    this.open();
    this.timer = setInterval(() => this.keepAlive(), 250);
  }

  stop(): void {
    this.isOver = true;
    clearInterval(this.timer);
    this.drop();
  }

  private open(): void {
    this.attempts++;
    this.openedAt = this.heardAt = this.pingedAt = Date.now();
    const socket = new WebSocket(this.address);
    this.socket = socket;
    socket.onopen = () => {
      const { player, name, lengths, since } = this.search;
      this.heardAt = Date.now();
      this.send({ type: "search", protocol: PROTOCOL_VERSION, playerId: player.playerId, secret: player.secret, playerName: name, matchLengths: lengths, waitedMs: Math.max(0, Math.round(Date.now() - since)) });
    };
    socket.onmessage = ({ data }) => { if (socket === this.socket) this.receive(String(data)); };
    socket.onclose = () => { if (socket === this.socket) this.lose(); };
  }

  private send(message: QueueClientMessage): void {
    this.socket!.send(JSON.stringify(message));
  }

  private receive(text: string): void {
    this.heardAt = Date.now();
    let message: QueueServerMessage;
    try {
      message = JSON.parse(text) as QueueServerMessage;
    } catch {
      return;
    }
    if (message.type === "searching") {
      this.wasAccepted = true;
      this.retryMs = FIRST_RETRY_MS;
    } else if (message.type === "opponent_found") {
      this.stop();
      this.events.found(message);
    } else if (message.type === "error") {
      this.fail(message.message);
    }
  }

  private keepAlive(): void {
    const now = Date.now();
    if (!this.socket) {
      if (now >= this.retryAt) this.open();
    } else if (this.socket.readyState === WebSocket.OPEN) {
      if (now - this.heardAt > SILENCE_MS) this.lose();
      else if (now - this.pingedAt > PING_MS) { this.pingedAt = now; this.send({ type: "ping" }); }
    } else if (now - this.openedAt > ATTEMPT_MS) this.lose();
  }

  private lose(): void {
    this.drop();
    if (this.isOver) return;
    if (!this.wasAccepted && this.attempts >= FIRST_ATTEMPTS) return this.fail("Can't look for an opponent right now. Please try again later.");
    this.retryAt = Date.now() + this.retryMs;
    this.retryMs = Math.min(LAST_RETRY_MS, this.retryMs * 2);
  }

  private fail(reason: string): void {
    this.stop();
    this.events.fail(reason);
  }

  private drop(): void {
    const socket = this.socket;
    this.socket = null;
    socket?.close();
  }
}
