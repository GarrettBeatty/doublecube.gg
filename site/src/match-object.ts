import { DurableObject } from "cloudflare:workers";
import { matchNotFound } from "../../server/src/api.js";
import type { MatchInfo, MatchLength, MatchSummary, SeatGrant } from "../../server/src/protocol.js";
import { MatchRoom, RoomError, type Place, type RoomOptions, type SavedRoom } from "../../server/src/room.js";
import { type Connection, receive, release } from "../../server/src/table.js";

const ROOM_KEY = "room";
/** Followed by the number of a finished game. They are deleted together with the match. */
const GAME_KEY = "game:";

// The client pings every 8 seconds. Phones often lose signal without closing the connection.
const CHECK_INTERVAL_MS = 20_000;
const SILENCE_LIMIT_MS = 25_000;

/** Errors lose their class on the way to the Worker, so they travel as plain values. */
export type Result<T> = { value: T } | { error: { code: string; message: string } };

/** Kept with each socket, because this object forgets everything else while it sleeps. */
interface Attachment {
  /** Called this since before there were watchers, and sockets stay open across releases. */
  seat: Place | null;
  openedAt: number;
}

/**
 * One match on Cloudflare. Its name is the match code. The match is stored after every change and sockets stay
 * open while this object sleeps, so it can stop at any moment, a new release included, without losing a move.
 */
export class MatchObject extends DurableObject {
  private room: MatchRoom | null = null;
  /** What is in storage now, to skip writes that change nothing. */
  private stored = "";
  private readonly options: RoomOptions = {
    send: (to, message) => {
      for (const connection of this.connections()) if (connection.place === to) connection.send(message);
    },
    // Together with the match itself, which is stored right after this, or not at all.
    keepGame: (number, game) => this.ctx.storage.kv.put(`${GAME_KEY}${number}`, game),
  };

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never);
    // Answered by Cloudflare itself, without waking this object. Has to match the client's ping exactly.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"type":"ping"}', '{"type":"pong"}'));

    const saved = ctx.storage.kv.get<SavedRoom>(ROOM_KEY);
    if (!saved) return;
    this.room = MatchRoom.restore(saved, this.options);

    // Connections can disappear without a word when the object is restarted.
    const present = new Set(this.connections().map((connection) => connection.place));
    for (const seat of [0, 1] as const) if (!present.has(seat)) this.room.disconnect(seat);
  }

  // ------------------------------------------------------------------
  // Called by the Worker
  // ------------------------------------------------------------------

  /** Returns null when this code is already in use. */
  async create(code: string, hostName: string, length: MatchLength): Promise<SeatGrant | null> {
    if (this.room) return null;
    this.room = MatchRoom.create(code, hostName, length, Date.now(), this.options);
    await this.settle();
    return this.room.hostGrant();
  }

  info(): Result<MatchInfo> {
    return this.attempt((room) => room.info());
  }

  async join(name: string): Promise<Result<SeatGrant>> {
    const result = this.attempt((room) => room.join(name, Date.now()));
    await this.settle();
    return result;
  }

  summary(seatToken: string): MatchSummary | null {
    return this.room?.summary(seatToken) ?? null;
  }

  private attempt<T>(action: (room: MatchRoom) => T): Result<T> {
    try {
      if (!this.room) throw matchNotFound();
      return { value: action(this.room) };
    } catch (error) {
      if (error instanceof RoomError) return { error: { code: error.code, message: error.message } };
      throw error;
    }
  }

  /** Opens the socket that the match is played over. */
  async fetch(): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ seat: null, openedAt: Date.now() } satisfies Attachment);
    await this.settle();
    return new Response(null, { status: 101, webSocket: client });
  }

  // ------------------------------------------------------------------
  // Sockets and time
  // ------------------------------------------------------------------

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const raw = typeof message === "string" ? message : "";
    receive(this.room, this.connections(), new SocketConnection(ws), raw, Date.now());
    await this.settle();
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    await this.drop(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.drop(ws);
  }

  async alarm(): Promise<void> {
    const now = Date.now();
    for (const ws of this.ctx.getWebSockets()) {
      const { seat, openedAt } = ws.deserializeAttachment() as Attachment;
      const lastHeard = Math.max(openedAt, this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0);
      // Someone who neither took a seat nor watches has no reason to stay, however alive they are.
      const silence = now - (seat === null ? openedAt : lastHeard);
      if (silence < SILENCE_LIMIT_MS) continue;
      release(this.room, this.connections(), new SocketConnection(ws));
      ws.close(1001, "No longer responding");
    }

    if (this.room && !this.room.tick(now)) {
      this.room = null;
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      return;
    }
    await this.settle();
  }

  private connections(): SocketConnection[] {
    return this.ctx.getWebSockets().map((ws) => new SocketConnection(ws));
  }

  private async drop(ws: WebSocket): Promise<void> {
    release(this.room, this.connections(), new SocketConnection(ws));
    await this.settle();
  }

  /** Stores the match and makes sure to wake up in time for whatever is next. */
  private async settle(): Promise<void> {
    const saved = this.room?.save();
    const text = JSON.stringify(saved);
    if (saved && text !== this.stored) {
      this.ctx.storage.kv.put(ROOM_KEY, saved);
      this.stored = text;
    }

    let next = this.room?.nextDeadline ?? Infinity;
    const needsCheck = this.connections().some((connection) => connection.place === null || this.room?.hasStarted);
    if (needsCheck) next = Math.min(next, Date.now() + CHECK_INTERVAL_MS);
    // Waking up too early is harmless, and saves moving the alarm after every message.
    const current = await this.ctx.storage.getAlarm();
    if (next < Infinity && (current === null || next < current)) await this.ctx.storage.setAlarm(next);
  }
}

class SocketConnection implements Connection {
  constructor(private readonly ws: WebSocket) {}

  get place(): Place | null {
    return (this.ws.deserializeAttachment() as Attachment | null)?.seat ?? null;
  }

  set place(place: Place | null) {
    this.ws.serializeAttachment({ ...(this.ws.deserializeAttachment() as Attachment), seat: place });
  }

  send(message: object): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message));
  }

  close(): void {
    this.ws.close(1000, "Done");
  }
}
