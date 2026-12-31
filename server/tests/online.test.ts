import { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { createAppServer } from "../src/index.js";
import { ClientMessage, PROTOCOL_VERSION, SeatGrant, ServerMessage } from "../src/protocol.js";

// Runs against a server of its own, or against any other one, such as the Cloudflare version:
// SERVER_URL=http://localhost:5173 npm test
let baseUrl = process.env.SERVER_URL ?? "";
let own: ReturnType<typeof createAppServer> | null = null;

beforeAll(async () => {
  if (baseUrl) return;
  own = createAppServer();
  await new Promise<void>((resolve) => own!.server.listen(0, resolve));
  baseUrl = `http://localhost:${(own.server.address() as AddressInfo).port}`;
});

afterAll(() => {
  own?.wss.clients.forEach((ws) => ws.terminate());
  own?.wss.close();
  own?.server.close();
});

async function call<T>(method: string, path: string, body?: object): Promise<{ status: number; body: T }> {
  const response = await fetch(`${baseUrl}/api/matches${path}`, { method, body: body && JSON.stringify(body) });
  return { status: response.status, body: (await response.json()) as T };
}

class Player {
  private readonly ws: WebSocket;
  private readonly received: ServerMessage[] = [];
  private wake: () => void = () => {};
  public readonly closed: Promise<void>;

  constructor(private readonly grant: SeatGrant) {
    this.ws = new WebSocket(`${baseUrl.replace(/^http/, "ws")}/ws/match/${grant.roomCode}`);
    this.ws.on("open", () => this.send({ type: "hello", protocol: PROTOCOL_VERSION, seatToken: grant.seatToken }));
    this.ws.on("message", (data) => {
      this.received.push(JSON.parse(data.toString()));
      this.wake();
    });
    this.closed = new Promise((resolve) => this.ws.on("close", () => resolve()));
  }

  public send(message: ClientMessage): void {
    this.ws.send(JSON.stringify(message));
  }

  public drop(): Player {
    this.ws.terminate();
    return this;
  }

  public comeBack(): Player {
    return new Player(this.grant);
  }

  /** The next message of a type, skipping others. */
  public async next<T extends ServerMessage["type"]>(...types: T[]): Promise<Extract<ServerMessage, { type: T }>> {
    for (;;) {
      while (this.received.length > 0) {
        const message = this.received.shift()!;
        if (types.includes(message.type as T)) return message as Extract<ServerMessage, { type: T }>;
        if (message.type === "error") throw new Error(`${message.code}: ${message.message}`);
      }
      await new Promise<void>((resolve) => (this.wake = resolve));
    }
  }
}

async function startMatch(matchLength: number): Promise<[Player, Player]> {
  const { body: host } = await call<SeatGrant>("POST", "", { playerName: "Ann", matchLength });
  const { body: guest } = await call<SeatGrant>("POST", `/${host.roomCode}/join`, { playerName: "Bob" });
  return [new Player(host), new Player(guest)];
}

describe("playing online", () => {
  it("goes from an invite to a match, and tells others what became of it", async () => {
    const { body: host } = await call<SeatGrant>("POST", "", { playerName: "Ann", matchLength: 3 });
    const path = `/${host.roomCode}`;
    const ann = new Player(host);
    expect(await ann.next("waiting")).toMatchObject({ opponentName: "" });
    ann.send({ type: "ping" });
    await ann.next("pong");

    const info = await call("GET", `/${host.roomCode.toLowerCase()}`);
    expect(info.body).toEqual({ roomCode: host.roomCode, hostName: "Ann", matchLength: 3, isOpen: true });
    const { body: guest } = await call<SeatGrant>("POST", `${path}/join`, { playerName: "Bob" });
    const bob = new Player(guest);
    expect((await ann.next("match_started")).opponentName).toBe("Bob");
    await bob.next("match_started");
    expect(await call("POST", `${path}/join`, { playerName: "Cy" })).toMatchObject({ status: 409, body: { code: "MATCH_FULL" } });

    bob.send({ type: "leave_match" });
    await ann.next("opponent_disconnected");
    await bob.closed;
    expect(await call("GET", path)).toMatchObject({ status: 410, body: { code: "MATCH_CLOSED" } });
    expect(await call("GET", "/ZZZZZZ")).toMatchObject({ status: 404 });
    expect(await call("POST", "", { playerName: "Ann", matchLength: 4 })).toMatchObject({ status: 400 });
    ann.drop();
  });

  it("holds the seat of a player who drops, and carries on where they were", async () => {
    const [ann, bob] = await startMatch(1);
    const { state } = await ann.next("match_started");
    await bob.next("match_started");
    bob.drop();
    expect((await ann.next("opponent_connection_lost")).secondsLeft).toBeGreaterThan(170);
    const back = bob.comeBack();
    expect((await back.next("match_resumed")).state).toEqual(state);
    await ann.next("opponent_reconnected");

    const newer = back.comeBack();
    await newer.next("match_resumed");
    await back.closed;
    newer.send({ type: "leave_match" });
    await ann.next("opponent_disconnected");
    ann.drop();
  });

  it("plays a whole game", async () => {
    const [ann, bob] = await startMatch(1);
    const players = { white: ann, black: bob };
    let { state } = await ann.next("match_started");
    for (;;) {
      const mover = players[state.turn];
      if (state.turnPhase === "roll") mover.send({ type: "roll_dice" });
      else if (state.legalMoves.length === 0) mover.send({ type: "end_turn" });
      else mover.send({ type: "make_move", ...state.legalMoves[state.legalMoves.length - 1] });
      const update = await ann.next("state_update", "game_over");
      if (update.type === "game_over") {
        expect(update.match.whiteScore + update.match.blackScore).toBe(1);
        break;
      }
      state = update.state;
    }
    await bob.next("game_over");
    ann.drop();
    bob.drop();
  });
});

describe.skipIf(process.env.SERVER_URL)("heartbeat", () => {
  it("notices a connection that went silent, and leaves healthy ones alone", async () => {
    const { server, wss } = createAppServer(40);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const url = `ws://localhost:${(server.address() as AddressInfo).port}/ws/match/ABC234`;
    const healthy = new WebSocket(url);
    const silent = new WebSocket(url, { autoPong: false });
    const closed = new Promise<void>((resolve) => silent.on("close", () => resolve()));
    await Promise.all([healthy, silent].map((ws) => new Promise((resolve) => ws.on("open", resolve))));
    await closed;
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(healthy.readyState).toBe(WebSocket.OPEN);

    healthy.terminate();
    wss.close();
    server.close();
  });
});
