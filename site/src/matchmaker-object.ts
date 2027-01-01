import { DurableObject } from "cloudflare:workers";
import { MessageLimit } from "../../server/src/limits.js";
import { Matchmaker, type QueueConnection, type Searcher } from "../../server/src/matchmaker.js";
import { directory, type DirectoryEnv } from "./directory.js";
import { hintFromCf, type LocationHint, type RequestRegion } from "./location.js";

// The client pings every 8 seconds. Phones often lose signal without closing the connection.
const CHECK_INTERVAL_MS = 20_000;
const SILENCE_LIMIT_MS = 25_000;

/** Kept with each socket, because this object forgets everything else while it sleeps. */
interface Attachment {
  hasAsked: boolean;
  searcher: Searcher | null;
  openedAt: number;
  /** Coarse region hint from request.cf, never an exact location. */
  region?: LocationHint;
}

/** Everyone looking for an opponent on Cloudflare. There is one of these. It stores nothing but its alarm. */
export class MatchmakerObject extends DurableObject {
  private readonly matchmaker: Matchmaker;
  private readonly messages = new MessageLimit();

  constructor(ctx: DurableObjectState, env: DirectoryEnv) {
    super(ctx, env as never);
    // Answered by Cloudflare itself, without waking this object. Has to match the client's ping exactly.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"type":"ping"}', '{"type":"pong"}'));
    this.matchmaker = new Matchmaker(directory(env), () => ctx.getWebSockets().map((ws) => new QueueSocket(ws, ctx)));
  }

  /** Opens the socket that the search lasts for. */
  async fetch(request: Request): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    const region = hintFromCf(request.cf as RequestRegion | undefined);
    server.serializeAttachment({ hasAsked: false, searcher: null, openedAt: Date.now(), ...(region ? { region } : {}) } satisfies Attachment);
    await this.keepChecking();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (!this.messages.allows(ws, Date.now())) {
      new QueueSocket(ws, this.ctx).searcher = null;
      ws.close(1008, "Too many messages");
      return;
    }
    await this.matchmaker.receive(new QueueSocket(ws, this.ctx), typeof message === "string" ? message : "", Date.now());
  }

  webSocketClose(ws: WebSocket): void {
    new QueueSocket(ws, this.ctx).searcher = null;
  }

  webSocketError(ws: WebSocket): void {
    new QueueSocket(ws, this.ctx).searcher = null;
  }

  async alarm(): Promise<void> {
    for (const ws of this.ctx.getWebSockets()) {
      const connection = new QueueSocket(ws, this.ctx);
      if (!connection.isOpen) connection.giveUp();
    }
    await this.keepChecking();
    await this.matchmaker.pairUp();
  }

  /** Wakes up again while there are sockets, to close those that went silent. */
  private async keepChecking(): Promise<void> {
    if (this.ctx.getWebSockets().length === 0 || (await this.ctx.storage.getAlarm()) !== null) return;
    await this.ctx.storage.setAlarm(Date.now() + CHECK_INTERVAL_MS);
  }
}

class QueueSocket implements QueueConnection {
  constructor(
    private readonly ws: WebSocket,
    private readonly ctx: DurableObjectState,
  ) {}

  get hasAsked(): boolean {
    return this.attachment.hasAsked;
  }

  set hasAsked(hasAsked: boolean) {
    this.ws.serializeAttachment({ ...this.attachment, hasAsked });
  }

  get searcher(): Searcher | null {
    return this.attachment.searcher;
  }

  set searcher(searcher: Searcher | null) {
    this.ws.serializeAttachment({ ...this.attachment, searcher });
  }

  get region(): string | undefined {
    return this.attachment.region;
  }

  get isOpen(): boolean {
    if (this.ws.readyState !== WebSocket.OPEN) return false;
    const { hasAsked, openedAt } = this.attachment;
    // Someone who never asks for a search has no reason to stay, however alive they are.
    const lastHeard = hasAsked ? (this.ctx.getWebSocketAutoResponseTimestamp(this.ws)?.getTime() ?? 0) : 0;
    return Date.now() - Math.max(openedAt, lastHeard) < SILENCE_LIMIT_MS;
  }

  send(message: object): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message));
  }

  close(): void {
    this.ws.close(1000, "Done");
  }

  giveUp(): void {
    this.searcher = null;
    this.ws.close(1001, "No longer responding");
  }

  private get attachment(): Attachment {
    return this.ws.deserializeAttachment() as Attachment;
  }
}
