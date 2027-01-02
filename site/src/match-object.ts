import type { DiceSeed } from "../../server/src/dice.js";
import { DurableObject } from "cloudflare:workers";
import brain from "../../server/data/brain.bin";
import { matchNotFound } from "../../server/src/api.js";
import { computers } from "../../server/src/computer.js";
import type { ColorChoice, MatchInfo, MatchLength, MatchSummary, SeatGrant } from "../../server/src/protocol.js";
import { type MatchReport, reportOn } from "../../server/src/report.js";
import { withoutPlayer } from "../../server/src/history.js";
import { type ChatLine, type KeptGame, isPermanent, MatchRoom, RoomError, type Place, type RoomOptions, type SavedRoom } from "../../server/src/room.js";
import { archiveGame } from "./archive.js";
import { MessageLimit } from "../../server/src/limits.js";
import { type Connection, receive, release } from "../../server/src/table.js";

/** Shared by all matches in this process. */
const computer = computers(() => brain);

const ROOM_KEY = "room";
/** All that is left of a match with a permanent code, so that its link never leads to another one. */
const USED_KEY = "used";
/** Followed by the ID of a finished game that isn't in the database yet. */
const UNSENT_KEY = "unsent:";
const RETRY_MS = 5 * 60_000;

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
  /** Cloudflare drops it together with the socket, so nothing that players say is stored. */
  chat?: ChatLine[];
}

/**
 * One match on Cloudflare. Its name is the match code. The match is stored after every change and sockets stay
 * open while this object sleeps, so it can stop at any moment, a new release included, without losing a move.
 */
export class MatchObject extends DurableObject {
  private room: MatchRoom | null = null;
  /** What is in storage now, to skip writes that change nothing. */
  private stored = "";
  private readonly unsent = new Map<string, KeptGame>();
  /** The attempt to store finished games that is going on. */
  private sending: Promise<void> | null = null;
  private retryAt = 0;
  private readonly messages = new MessageLimit();
  private readonly options: RoomOptions = {
    send: (to, message) => {
      for (const connection of this.connections()) if (connection.place === to) connection.send(message);
    },
    // Stored together with the match, right after this, or not at all. So no game is lost when the database has trouble.
    keepGame: (game) => this.keep(game),
    computer,
  };

  constructor(
    ctx: DurableObjectState,
    private readonly bindings: { DATABASE: D1Database },
  ) {
    super(ctx, bindings as never);
    // Answered by Cloudflare itself, without waking this object. Has to match the client's ping exactly.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"type":"ping"}', '{"type":"pong"}'));

    for (const [, game] of ctx.storage.kv.list<KeptGame>({ prefix: UNSENT_KEY })) this.unsent.set(game.id, game);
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
  async create(code: string, hostName: string, length: MatchLength, hasClock: boolean, isForStrangers = false, computerLevel: number | null = null, color: ColorChoice = "random"): Promise<SeatGrant | null> {
    if (this.room || this.ctx.storage.kv.get(USED_KEY)) return null;
    this.room = MatchRoom.create(code, hostName, length, Date.now(), this.options, hasClock, isForStrangers, computerLevel, color);
    await this.settle();
    return this.room.hostGrant();
  }

  info(): Result<MatchInfo> {
    return this.attempt((room) => room.info());
  }

  async join(name: string, diceSeed?: DiceSeed | null): Promise<Result<SeatGrant>> {
    const result = this.attempt((room) => room.join(name, Date.now(), diceSeed));
    await this.settle();
    return result;
  }

  async assign(seatToken: string, playerId: string): Promise<void> {
    this.room?.assign(seatToken, playerId);
    await this.settle();
  }

  /** The player deleted their profile. Their games in the database are somebody else's job. */
  async forgetPlayer(seatToken: string, playerId: string): Promise<void> {
    // A game on its way to the database would still arrive with the name in it, after the others were changed.
    while (this.sending) await this.sending;
    for (const game of this.unsent.values()) this.keep(withoutPlayer(playerId, game));
    this.room?.forgetPlayer(seatToken, Date.now());
    await this.settle();
  }

  summary(seatToken: string): MatchSummary | null {
    return this.room?.summary(seatToken) ?? null;
  }

  // For the owner's dashboard in admin/, which reaches this object through a binding. No public address leads here.

  /** Returns null when there is no such match. */
  report(): MatchReport | null {
    return this.room && reportOn(this.room.save());
  }

  async end(): Promise<void> {
    this.room?.end(Date.now());
    await this.settle();
  }

  /** Also changes finished games that aren't in the database yet. Returns whether anyone here had that name. */
  async replaceName(from: string, to: string): Promise<boolean> {
    for (const game of this.unsent.values()) {
      if (game.record.whiteName === from) game.record.whiteName = to;
      if (game.record.blackName === from) game.record.blackName = to;
      this.ctx.storage.kv.put(`${UNSENT_KEY}${game.id}`, game);
    }
    const isFound = this.room?.replaceName(from, to, Date.now()) ?? false;
    await this.settle();
    return isFound;
  }

  private keep(game: KeptGame): void {
    this.unsent.set(game.id, game);
    this.ctx.storage.kv.put(`${UNSENT_KEY}${game.id}`, game);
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
    if (!this.messages.allows(ws, Date.now())) {
      await this.drop(ws);
      ws.close(1008, "Too many messages");
      return;
    }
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

    if (this.room && !this.room.tick(now) && this.unsent.size === 0) {
      const code = this.room.hostGrant().roomCode;
      this.room = null;
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      if (isPermanent(code)) this.ctx.storage.kv.put(USED_KEY, true);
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

  /** Puts finished games in the database, and tries again later if that fails. */
  private sendGames(): Promise<void> {
    if (!this.sending && Date.now() >= this.retryAt) this.sending = this.trySending().finally(() => (this.sending = null));
    return this.sending ?? Promise.resolve();
  }

  private async trySending(): Promise<void> {
    try {
      for (const game of [...this.unsent.values()]) {
        await archiveGame(this.bindings.DATABASE, game);
        this.unsent.delete(game.id);
        this.ctx.storage.kv.delete(`${UNSENT_KEY}${game.id}`);
      }
    } catch (error) {
      console.error("Couldn't store a finished game:", error);
      this.retryAt = Date.now() + RETRY_MS;
    }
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
    if (this.unsent.size > 0) {
      this.ctx.waitUntil(this.sendGames());
      // A closed match that could be forgotten waits for its games.
      const retry = Date.now() + RETRY_MS;
      next = this.room?.isClosed && next <= Date.now() ? retry : Math.min(next, retry);
    }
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

  get chat(): ChatLine[] | undefined {
    return (this.ws.deserializeAttachment() as Attachment | null)?.chat;
  }

  set chat(chat: ChatLine[] | undefined) {
    this.ws.serializeAttachment({ ...(this.ws.deserializeAttachment() as Attachment), chat });
  }

  send(message: object): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message));
  }

  close(): void {
    this.ws.close(1000, "Done");
  }
}
