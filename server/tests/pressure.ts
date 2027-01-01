// Plays many matches with watchers at once, and says how long the server took:
// SERVER_URL=https://doublecube-staging.beatty.workers.dev npm run pressure -- --matches 40 --watchers 5
//
// It keeps to the server's limits for one visitor, so big runs take minutes to build up. Never run it during a release,
// which plays on staging too. docs/PRESSURE.md has the results so far.
import { monitorEventLoopDelay } from "node:perf_hooks";
import { parseArgs } from "node:util";
import { WebSocket } from "ws";
import { MAX_MATCHES } from "../src/players.js";
import { type ClientMessage, type PlayerColor, type PlayerCredentials, PROTOCOL_VERSION, type SeatGrant, type SerializedBoardState, type ServerMessage } from "../src/protocol.js";
import { MAX_WATCHERS } from "../src/table.js";

const { values } = parseArgs({
  options: {
    matches: { type: "string", default: "10" },
    /** For each match */
    watchers: { type: "string", default: "2" },
    /** How long a player thinks before each action, in milliseconds, give or take half of it */
    think: { type: "string", default: "1500" },
    /** How long everything goes on once the last match has begun */
    seconds: { type: "string", default: "120" },
    /** Pretends that every request comes from another visitor. Only a local server believes it. */
    "many-visitors": { type: "boolean", default: false },
  },
});
const [matchCount, watcherCount, thinkMs, seconds] = [values.matches, values.watchers, values.think, values.seconds].map(Number);
const manyVisitors = values["many-visitors"];
const baseUrl = (process.env.SERVER_URL ?? "").replace(/\/$/, "");
const host = baseUrl && new URL(baseUrl).hostname;
if (host !== "localhost" && !/^[\w-]+-staging\./.test(host)) {
  throw new Error("Set SERVER_URL to staging or to a server on this computer. This never runs against the live site.");
}
if (![matchCount, watcherCount, thinkMs, seconds].every((value) => value >= 0) || watcherCount > MAX_WATCHERS) {
  throw new Error(`These need to be numbers, and a match takes ${MAX_WATCHERS} watchers at most.`);
}

const LATE_MS = 10_000;
const PING_MS = 8_000;
const CHECK_IN_MS = 30_000;
const REPORT_MS = 15_000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// ------------------------------------------------------------------
// What is measured
// ------------------------------------------------------------------

const counts: Record<string, number> = {};
const note = (what: string) => void (counts[what] = (counts[what] ?? 0) + 1);

class Times {
  private all: number[] = [];
  private recent: number[] = [];

  add(ms: number): void {
    this.all.push(ms);
    this.recent.push(ms);
  }

  takeRecent(): string {
    const text = describe(this.recent);
    this.recent = [];
    return text;
  }

  toString(): string {
    return `${describe(this.all)}  (${this.all.length})`;
  }
}

function describe(times: number[]): string {
  const sorted = [...times].sort((a, b) => a - b);
  const at = (share: number) => (sorted.length ? Math.round(sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))]) : "-");
  return `half ${at(0.5)}, 95% ${at(0.95)}, 99% ${at(0.99)}, worst ${at(1)} ms`;
}

const times = {
  /** Answered by Cloudflare without the match, so this is the way there and back. */
  ping: new Times(),
  mover: new Times(),
  opponent: new Times(),
  watcher: new Times(),
  request: new Times(),
  checkIn: new Times(),
};

// ------------------------------------------------------------------
// Requests, as fast as one visitor may send them
// ------------------------------------------------------------------

/** Spreads requests out evenly, a little below the server's limit for a minute. */
class Pace {
  private next = 0;
  constructor(private readonly perMinute: number) {}

  async turn(): Promise<void> {
    if (manyVisitors) return;
    const at = Math.max(Date.now(), this.next);
    this.next = at + 60_000 / this.perMinute;
    await sleep(Math.max(0, at - Date.now()));
  }
}

const creating = new Pace(9);
const lookingUp = new Pace(70);

let visitor = 0;
function visitorHeader(): Record<string, string> {
  visitor++;
  return manyVisitors ? { "CF-Connecting-IP": `10.${(visitor >> 16) & 255}.${(visitor >> 8) & 255}.${visitor & 255}` } : {};
}

async function call<T>(pace: Pace | null, method: string, path: string, body?: object, who?: PlayerCredentials, time = times.request): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    await pace?.turn();
    const start = performance.now();
    const response = await fetch(`${baseUrl}/api${path}`, {
      method,
      body: body && JSON.stringify(body),
      headers: { ...visitorHeader(), ...(who && { Authorization: `Bearer ${who.playerId}.${who.secret}` }) },
      signal: AbortSignal.timeout(30_000),
    });
    const answer = await response.text();
    time.add(performance.now() - start);
    if (response.ok) return JSON.parse(answer) as T;
    note(`${method} answered ${response.status}`);
    if (attempt === 4) throw new Error(`${method} answered ${response.status}: ${answer.slice(0, 200)}`);
    await sleep(response.status === 429 ? 20_000 : 2_000);
  }
}

// ------------------------------------------------------------------
// Matches
// ------------------------------------------------------------------

let isOver = false;
let openSockets = 0;

/** A player or watcher. Comes back by itself after losing the connection, as the game does. */
class Visitor {
  private ws!: WebSocket;
  private pinged = 0;
  private isDone = false;
  public color: PlayerColor | null = null;
  public isHere = false;

  constructor(
    private readonly table: Table,
    private readonly role: "player" | "watcher",
    private readonly grant: { roomCode: string; seatToken?: string },
  ) {}

  async open(): Promise<void> {
    await lookingUp.turn();
    if (this.isDone) return;
    this.ws = new WebSocket(`${baseUrl.replace(/^http/, "ws")}/ws/match/${this.grant.roomCode}`, { headers: visitorHeader() });
    const { ws } = this;
    const { seatToken } = this.grant;
    let pings: NodeJS.Timeout;
    ws.on("open", () => {
      openSockets++;
      this.send(seatToken ? { type: "hello", protocol: PROTOCOL_VERSION, seatToken } : { type: "watch", protocol: PROTOCOL_VERSION });
      pings = setInterval(() => {
        if (this.pinged) note("pings without an answer");
        this.pinged = performance.now();
        this.send({ type: "ping" });
      }, PING_MS);
      ws.on("close", () => void openSockets--);
    });
    ws.on("message", (data) => this.receive(JSON.parse(data.toString()) as ServerMessage));
    ws.on("error", (error) => note(`${this.role} connection failed: ${error.message}`));
    ws.on("close", (code) => {
      clearInterval(pings);
      this.isHere = false;
      this.pinged = 0;
      this.table.gone(this);
      if (this.isDone || isOver) return;
      note(`${this.role} lost the connection (${code})`);
      setTimeout(() => void this.open(), 1000);
    });
  }

  send(message: ClientMessage): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message));
  }

  close(): void {
    this.isDone = true;
    this.ws?.close();
  }

  private receive(message: ServerMessage): void {
    switch (message.type) {
      case "pong":
        if (this.pinged) times.ping.add(performance.now() - this.pinged);
        this.pinged = 0;
        return;
      case "error":
        note(`${this.role} got ${message.code}`);
        return;
      case "match_started":
      case "match_resumed":
        this.color = message.playerColor;
        this.isHere = true;
        this.table.state = message.state;
        return;
      case "watching":
        this.isHere = true;
        return;
      case "state_update":
      case "game_over":
        if (this.role === "player") this.table.state = message.state;
        if (message.type === "game_over" && this.color === "white") note("games finished");
        this.table.heard(this, this.role);
    }
  }
}

/** One match, its two players and everyone watching. */
class Table {
  public state: SerializedBoardState | null = null;
  private waitingFor = new Set<Visitor>();
  private sentAt = 0;
  private mover: Visitor | null = null;
  private allHeard: () => void = () => {};
  private readonly players: Visitor[];
  private readonly watchers: Visitor[];

  constructor(seats: SeatGrant[]) {
    this.players = seats.map((seat) => new Visitor(this, "player", seat));
    this.watchers = Array.from({ length: watcherCount }, () => new Visitor(this, "watcher", { roomCode: seats[0].roomCode }));
  }

  async open(): Promise<void> {
    for (const player of this.players) await player.open();
    void this.play().catch((error) => note(`a match stopped: ${error}`));
    for (const watcher of this.watchers) await watcher.open();
  }

  heard(who: Visitor, role: "player" | "watcher"): void {
    if (!this.waitingFor.delete(who)) return;
    times[role === "watcher" ? "watcher" : who === this.mover ? "mover" : "opponent"].add(performance.now() - this.sentAt);
    if (this.waitingFor.size === 0) this.allHeard();
  }

  gone(who: Visitor): void {
    if (this.waitingFor.delete(who) && this.waitingFor.size === 0) this.allHeard();
  }

  close(): void {
    this.players[0].send({ type: "leave_match" });
    for (const visitor of [...this.players, ...this.watchers]) visitor.close();
  }

  private async play(): Promise<void> {
    while (!isOver) {
      await sleep(thinkMs * (0.5 + Math.random()));
      const { state } = this;
      if (!state || this.players.some((player) => !player.isHere)) {
        await sleep(200);
        continue;
      }
      if (state.turnPhase === "game_over") {
        this.state = null;
        for (const player of this.players) player.send({ type: "rematch" });
        // The new game comes as match_started. If it doesn't, coming back brings the state.
        for (let waited = 0; (!this.state || (this.state as SerializedBoardState).turnPhase === "game_over") && waited < LATE_MS; waited += 100) await sleep(100);
        if (!this.state) note("rematches that didn't begin");
        this.state ??= state;
        continue;
      }
      const mover = this.players.find((player) => player.color === state.turn);
      if (!mover) throw new Error("nobody has the turn");
      await this.act(mover, nextAction(state));
    }
  }

  private async act(mover: Visitor, action: ClientMessage): Promise<void> {
    this.mover = mover;
    this.waitingFor = new Set([...this.players, ...this.watchers].filter((visitor) => visitor.isHere));
    const everyone = new Promise<void>((resolve) => (this.allHeard = resolve));
    this.sentAt = performance.now();
    mover.send(action);
    note("actions");
    let timer: NodeJS.Timeout;
    await Promise.race([everyone, new Promise<void>((resolve) => (timer = setTimeout(resolve, LATE_MS)))]);
    clearTimeout(timer!);
    if (this.waitingFor.size > 0 && !isOver) note(`actions that someone hadn't heard of after ${LATE_MS / 1000} seconds`);
    this.waitingFor.clear();
  }
}

function nextAction(state: SerializedBoardState): ClientMessage {
  if (state.turnPhase === "roll") return { type: "roll_dice" };
  if (state.legalMoves.length === 0) return { type: "end_turn" };
  return { type: "make_move", ...state.legalMoves[state.legalMoves.length - 1] };
}

// ------------------------------------------------------------------
// The run
// ------------------------------------------------------------------

const players: PlayerCredentials[] = [];
const tables: Table[] = [];
const ownDelay = monitorEventLoopDelay();
ownDelay.enable();

/** Every open game also asks how many people are online. */
async function checkIn(session: string): Promise<void> {
  while (!isOver) {
    await call(null, "POST", "/presence", { session }, undefined, times.checkIn).catch(() => note("check-ins without an answer"));
    await sleep(CHECK_IN_MS);
  }
}

async function startMatch(host: PlayerCredentials, guest: PlayerCredentials): Promise<void> {
  const seat = await call<SeatGrant>(creating, "POST", "/matches", { playerName: "Pressure A", matchLength: 1 }, host);
  const other = await call<SeatGrant>(lookingUp, "POST", `/matches/${seat.roomCode}/join`, { playerName: "Pressure B" }, guest);
  const table = new Table([seat, other]);
  tables.push(table);
  for (let i = 0; i < 2; i++) void checkIn(crypto.randomUUID());
  await table.open();
}

let actionsBefore = 0;
const began = Date.now();
const reports = setInterval(() => {
  const actions = counts.actions ?? 0;
  const perSecond = ((actions - actionsBefore) / (REPORT_MS / 1000)).toFixed(1);
  actionsBefore = actions;
  console.log(
    `${Math.round((Date.now() - began) / 1000)} s: ${tables.length} matches, ${openSockets} connections, ${perSecond} actions a second. ` +
      `Mover: ${times.mover.takeRecent()}. Watchers: ${times.watcher.takeRecent()}`,
  );
}, REPORT_MS);

try {
  for (let started = 0; started < matchCount; started += MAX_MATCHES) {
    const pair = [await call<PlayerCredentials>(creating, "POST", "/players"), await call<PlayerCredentials>(creating, "POST", "/players")];
    players.push(...pair);
    for (let i = started; i < Math.min(matchCount, started + MAX_MATCHES); i++) {
      await startMatch(pair[0], pair[1]).catch((error: Error) => note(`a match didn't start: ${error.message}`));
    }
  }
  console.log(`Everyone is there. ${seconds} more seconds.`);
  await sleep(seconds * 1000);
} finally {
  isOver = true;
  clearInterval(reports);
  console.log("\nFrom sending an action until someone has the answer:");
  for (const [what, time] of Object.entries(times)) console.log(`  ${what.padEnd(9)} ${time}`);
  console.log(`This script's own delays: half ${(ownDelay.percentile(50) / 1e6).toFixed(0)}, 99% ${(ownDelay.percentile(99) / 1e6).toFixed(0)} ms`);
  console.log(counts);
  for (const table of tables) table.close();
  // Takes the names out of the finished games as well.
  for (const player of players) await call(lookingUp, "DELETE", "/players", undefined, player).catch((error: Error) => console.error(`A player is still there. ${error.message}`));
  await sleep(1000);
  process.exit();
}
