import { readFileSync } from "node:fs";
import http from "node:http";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { WebSocket, WebSocketServer } from "ws";
import { Directory, handleApi, matchNotFound, parseCode } from "./api.js";
import { computers } from "./computer.js";
import { GameShelf } from "./history.js";
import { MessageLimit } from "./limits.js";
import { Matchmaker, QueueConnection } from "./matchmaker.js";
import { PlayerRecord, unknownPlayer } from "./players.js";
import { PresenceCounter } from "./presence.js";
import { MatchRoom, Place } from "./room.js";
import { Connection, receive, release } from "./table.js";

/** The same place from src/ and from dist/. */
const computer = computers(() => new Uint8Array(readFileSync(new URL("../data/brain.bin", import.meta.url))).buffer);

/** A connection that stays silent for a whole interval is treated as lost. */
const HEARTBEAT_INTERVAL_MS = 10_000;
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

/** A match with its connections. Matches, players and finished games live in memory, so they are gone when this server stops. */
class Table {
  public readonly connections = new Set<Connection>();
  public readonly room: MatchRoom;
  private timer: NodeJS.Timeout | undefined;

  constructor(
    createRoom: (send: (to: Place, message: object) => void) => MatchRoom,
    private readonly forget: () => void,
  ) {
    this.room = createRoom((to, message) => {
      for (const c of this.connections) if (c.place === to) c.send(message as never);
    });
    this.schedule();
  }

  /** Wakes up again at the room's next deadline. Call after anything happened. */
  public schedule(): void {
    clearTimeout(this.timer);
    const delay = Math.min(MAX_TIMEOUT_MS, Math.max(0, this.room.nextDeadline - Date.now()));
    this.timer = setTimeout(() => {
      if (this.room.tick(Date.now())) this.schedule();
      else this.forget();
    }, delay);
    this.timer.unref();
  }
}

export interface AppServer {
  server: http.Server;
  wss: WebSocketServer;
}

export function createAppServer(heartbeatIntervalMs = HEARTBEAT_INTERVAL_MS): AppServer {
  const tables = new Map<string, Table>();
  const tableOf = (code: string): Table => {
    const table = tables.get(code);
    if (!table) throw matchNotFound();
    return table;
  };
  const players = new Map<string, PlayerRecord>();
  const playerOf = (id: string): PlayerRecord => {
    const player = players.get(id);
    if (!player) throw unknownPlayer();
    return player;
  };
  /** A link must not lead to another match later. */
  const usedCodes = new Set<string>();
  const games = new GameShelf();
  const presence = new PresenceCounter();
  const directory: Directory = {
    async createMatch(code, hostName, length, hasClock, isForStrangers, computerLevel, _regions, color) {
      if (usedCodes.has(code)) return null;
      usedCodes.add(code);
      const table = new Table(
        (send) => MatchRoom.create(code, hostName, length, Date.now(), { send, keepGame: (game) => games.add(game), computer }, hasClock, isForStrangers, computerLevel, color),
        () => tables.delete(code),
      );
      tables.set(code, table);
      return table.room.hostGrant();
    },
    matchInfo: async (code) => tableOf(code).room.info(),
    async joinMatch(code, name, diceSeed) {
      const table = tableOf(code);
      const grant = table.room.join(name, Date.now(), diceSeed);
      table.schedule();
      return grant;
    },
    matchSummary: async ({ roomCode, seatToken }) => tables.get(roomCode)?.room.summary(seatToken) ?? null,
    findsOpponents: true,
    playersOnline: async () => presence.count(Date.now()),
    checkIn: async (session) => presence.checkIn(session, Date.now()),
    createPlayer: async (id, secretHash) => void players.set(id, PlayerRecord.create(secretHash, Date.now())),
    seatsOf: async (id, secretHash) => players.get(id)?.seats(secretHash) ?? null,
    addSeat: async (id, seat) => {
      playerOf(id).addSeat(seat, Date.now());
      tableOf(seat.roomCode).room.assign(seat.seatToken, id);
    },
    dropSeats: async (id, seatTokens) => playerOf(id).dropSeats(seatTokens),
    newMatchesOf: async (id) => playerOf(id).newMatches(Date.now()),
    forgetSeat: async (_, { roomCode, seatToken }) => {
      const table = tables.get(roomCode);
      table?.room.forgetPlayer(seatToken, Date.now());
      table?.schedule();
    },
    deletePlayer: async (id) => {
      games.forget(id);
      players.delete(id);
    },
    // Signing in needs a provider and a database, which this server has neither of.
    accounts: null,
    resultsOf: async (id) => games.results(id),
    rollsOf: async (id) => games.rolls(id),
    gamesOf: async (id, after, count) => games.list(id, after, count),
    gameOf: async (id, gameId) => games.get(id, gameId),
    gamesIn: async (code) => games.ofMatch(code),
    gameIn: async (code, number) => games.inMatch(code, number),
  };

  const queue = new Set<QueueConnection>();
  const matchmaker = new Matchmaker(directory, () => queue);

  const server = http.createServer(async (req, res) => {
    const response =
      req.url === "/health" ? Response.json({ status: "ok", matches: tables.size }) : await handleApi(toRequest(req), directory);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(await response.text());
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  const watch = startHeartbeat(wss, heartbeatIntervalMs);
  server.on("upgrade", (request, socket, head) => {
    const code = parseCode(/^\/ws\/match\/([^/?]+)$/.exec(request.url ?? "")?.[1] ?? "");
    const isQueue = request.url === "/ws/queue";
    if (!code && !isQueue) {
      socket.end("HTTP/1.1 404 Not Found\r\n\r\n");
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      watch(ws);
      if (code) seatAt(tables.get(code), ws);
      else joinQueue(matchmaker, queue, ws);
    });
  });
  return { server, wss };
}

const messages = new MessageLimit();

/** Closes a connection that sends far too much. */
function isFlooding(ws: WebSocket): boolean {
  if (messages.allows(ws, Date.now())) return false;
  ws.close(1008, "Too many messages");
  return true;
}

function seatAt(table: Table | undefined, ws: WebSocket): void {
  const connection: Connection = {
    place: null,
    send: (message) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
    },
    close: () => ws.close(),
  };
  table?.connections.add(connection);

  ws.on("message", (data) => {
    if (isFlooding(ws)) return;
    receive(table?.room ?? null, table?.connections ?? [], connection, data.toString(), Date.now());
    table?.schedule();
  });
  // An error is always followed by a close.
  ws.on("error", () => {});
  ws.on("close", () => {
    if (!table) return;
    table.connections.delete(connection);
    release(table.room, table.connections, connection);
    table.schedule();
  });
}

function joinQueue(matchmaker: Matchmaker, queue: Set<QueueConnection>, ws: WebSocket): void {
  const connection: QueueConnection = {
    hasAsked: false,
    searcher: null,
    get isOpen() {
      return ws.readyState === WebSocket.OPEN;
    },
    send: (message) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
    },
    close: () => ws.close(),
  };
  queue.add(connection);
  ws.on("message", (data) => {
    if (!isFlooding(ws)) void matchmaker.receive(connection, data.toString(), Date.now());
  });
  // An error is always followed by a close.
  ws.on("error", () => {});
  ws.on("close", () => queue.delete(connection));
}

function toRequest(req: http.IncomingMessage): Request {
  const hasBody = req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS";
  return new Request(new URL(req.url ?? "/", "http://localhost"), {
    method: req.method,
    headers: req.headers as Record<string, string>,
    ...(hasBody ? { body: Readable.toWeb(req) as ReadableStream, duplex: "half" } : {}),
  } as RequestInit);
}

/** Phones often lose signal without closing the connection, so check that each one still answers. */
function startHeartbeat(wss: WebSocketServer, intervalMs: number): (ws: WebSocket) => void {
  const clients = new Set<WebSocket>();
  const answered = new WeakSet<WebSocket>();
  const timer = setInterval(() => {
    for (const ws of clients) {
      if (!answered.delete(ws)) {
        ws.terminate();
        continue;
      }
      ws.ping();
    }
  }, intervalMs);
  timer.unref();
  wss.on("close", () => clearInterval(timer));

  return (ws) => {
    clients.add(ws);
    answered.add(ws);
    ws.on("pong", () => answered.add(ws));
    ws.on("message", () => answered.add(ws));
    ws.on("close", () => clients.delete(ws));
  };
}

const isEntrypoint = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];

if (isEntrypoint) {
  const port = Number(process.env.PORT) || 8080;
  const { server, wss } = createAppServer();
  server.listen(port, () => console.log(`DoubleCube server listening on http://localhost:${port}`));

  const shutdown = () => {
    server.close(() => process.exit(0));
    // Open connections would otherwise keep the server from ever finishing.
    for (const ws of wss.clients) ws.terminate();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
