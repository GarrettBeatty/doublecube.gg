import { type ClientMessage, PROTOCOL_VERSION, type ServerMessage } from "../../../server/src/protocol";

const PING_MS = 8_000;
const SILENCE_MS = 20_000;
const ATTEMPT_MS = 8_000;
/** How soon a connection has to answer after the page was in the background, where it often dies. */
const RETURN_MS = 4_000;
const [FIRST_RETRY_MS, LAST_RETRY_MS] = [500, 5_000];

/** The seat is gone, or belongs to another window now. Trying again wouldn't help. */
const FINAL_ERRORS = ["REJOIN_FAILED", "SEAT_TAKEN_OVER", "UPDATE_REQUIRED"];

interface Events {
  /** Not the ones that end the connection. */
  receive(message: ServerMessage): void;
  /** The connection came or went. */
  change(isConnected: boolean): void;
  /** There is no way back. */
  fail(reason: string): void;
}

/** The way to one match, which finds back by itself after losing the connection. Without a token it only watches. */
export class MatchConnection {
  /** The seat has been taken, so commands can be sent. */
  isConnected = false;
  private socket: WebSocket | null = null;
  private isOver = false;
  private heardAt = 0;
  private pingedAt = 0;
  private retryMs = FIRST_RETRY_MS;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private readonly timer: ReturnType<typeof setInterval>;

  constructor(private readonly address: string, private readonly seatToken: string | null, private readonly events: Events) {
    this.open();
    this.timer = setInterval(() => this.keepAlive(), 1000);
  }

  /** Returns whether it could be sent. */
  send(message: ClientMessage): boolean {
    if (!this.isConnected) return false;
    this.socket!.send(JSON.stringify(message));
    return true;
  }

  /** After the page was out of sight. */
  check(): void {
    if (this.isOver) return;
    if (!this.socket) return this.open();
    this.heardAt = Math.min(this.heardAt, Date.now() - SILENCE_MS + RETURN_MS);
    this.ping();
  }

  close(): void {
    this.isOver = true;
    clearInterval(this.timer);
    this.drop();
  }

  private open(): void {
    this.drop();
    const socket = new WebSocket(this.address);
    this.socket = socket;
    this.heardAt = Date.now() - SILENCE_MS + ATTEMPT_MS;
    socket.onopen = () => socket.send(JSON.stringify(this.seatToken ? { type: "hello", protocol: PROTOCOL_VERSION, seatToken: this.seatToken } : { type: "watch", protocol: PROTOCOL_VERSION }));
    socket.onmessage = ({ data }) => { if (socket === this.socket) this.receive(JSON.parse(data as string) as ServerMessage); };
    socket.onclose = () => { if (socket === this.socket) this.lose(); };
  }

  private receive(message: ServerMessage): void {
    this.heardAt = Date.now();
    if (message.type === "pong") return;
    if (message.type === "error" && FINAL_ERRORS.includes(message.code)) {
      this.close();
      return this.events.fail(message.message);
    }
    if (!this.isConnected && (message.type === "waiting" || message.type === "match_started" || message.type === "match_resumed" || message.type === "watching")) {
      this.isConnected = true;
      this.retryMs = FIRST_RETRY_MS;
      this.events.change(true);
    }
    if (message.type === "match_closed") this.close();
    this.events.receive(message);
  }

  private keepAlive(): void {
    if (!this.socket) return;
    const now = Date.now();
    if (now - this.heardAt >= SILENCE_MS) this.lose();
    else if (now - this.pingedAt >= PING_MS) this.ping();
  }

  private ping(): void {
    if (this.socket?.readyState !== WebSocket.OPEN) return;
    this.pingedAt = Date.now();
    this.socket.send(JSON.stringify({ type: "ping" }));
  }

  private lose(): void {
    const wasConnected = this.isConnected;
    this.drop();
    if (this.isOver) return;
    this.retry = setTimeout(() => this.open(), this.retryMs);
    this.retryMs = Math.min(this.retryMs * 2, LAST_RETRY_MS);
    if (wasConnected) this.events.change(false);
  }

  private drop(): void {
    clearTimeout(this.retry);
    const { socket } = this;
    this.socket = null;
    this.isConnected = false;
    socket?.close();
  }
}
