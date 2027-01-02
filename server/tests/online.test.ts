import { AddressInfo } from "node:net";
import { MESSAGE_BURST } from "../src/limits.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { NEW_CODE_LENGTH } from "../src/api.js";
import { isProven } from "../src/dice.js";
import type { GameList, PlayedGame, PlayerResults, SharedGames } from "../src/history.js";
import type { RollCounts } from "../src/rolls.js";
import { createAppServer } from "../src/index.js";
import {
  ClientMessage,
  MatchInfo,
  MatchList,
  MatchSummary,
  PlayerCredentials,
  PresenceInfo,
  PROTOCOL_VERSION,
  QueueServerMessage,
  SeatGrant,
  ServerMessage,
} from "../src/protocol.js";
import { PERMANENT_CODE_LENGTH } from "../src/room.js";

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

async function call<T>(method: string, path: string, body?: object, who?: PlayerCredentials, releaseKey?: string): Promise<{ status: number; body: T }> {
  const response = await fetch(`${baseUrl}/api${path}`, {
    method,
    body: body && JSON.stringify(body),
    headers: {
      ...(who && { Authorization: `Bearer ${who.playerId}.${who.secret}` }),
      ...(releaseKey && { "X-Release-Key": releaseKey }),
    },
  });
  return { status: response.status, body: (await response.json()) as T };
}

/** The same two people play every test, because servers limit how fast someone can sign up. */
let annId: PlayerCredentials;
let bobId: PlayerCredentials;

beforeAll(async () => {
  annId = (await call<PlayerCredentials>("POST", "/players")).body;
  bobId = (await call<PlayerCredentials>("POST", "/players")).body;
});

// For a moment after a release, some requests and matches still get the version before. Without waiting, a good release
// fails, and on the live site it would even be taken back.
beforeAll(async () => {
  const key = process.env.RELEASE_KEY;
  if (!key) return;
  const inARow = 5;
  for (let attempt = 1, good = 0; good < inARow; attempt++) {
    if (attempt > 30) throw new Error("The new version still doesn't answer everywhere.");
    if (attempt > 1) await new Promise((resolve) => setTimeout(resolve, 2000));
    good = (await knowsKey(key).catch(() => false)) && (await matchSpeaksProtocol().catch(() => false)) ? good + 1 : 0;
  }
}, 180_000);

/** Only the version that was just published knows the release's key. There is no such game, so nothing is removed. */
async function knowsKey(key: string): Promise<boolean> {
  return (await call("DELETE", "/games/none", undefined, annId, key)).status === 200;
}

/** Matches can change versions later than the rest. Each try asks another one, which doesn't exist. */
async function matchSpeaksProtocol(): Promise<boolean> {
  const letters = Array.from({ length: 3 }, () => "ABCDEFGHJKMNPQRSTUVWXYZ"[Math.floor(Math.random() * 23)]).join("");
  const ws = new WebSocket(`${baseUrl.replace(/^http/, "ws")}/ws/match/ZZZ${letters}`);
  try {
    return await new Promise<boolean>((resolve, reject) => {
      setTimeout(() => reject(new Error("No answer")), 10_000).unref();
      ws.on("error", reject);
      ws.on("close", () => resolve(false));
      ws.on("open", () => ws.send(JSON.stringify({ type: "watch", protocol: PROTOCOL_VERSION })));
      ws.on("message", (data) => resolve(JSON.parse(data.toString()).code === "REJOIN_FAILED"));
    });
  } finally {
    ws.terminate();
  }
}

// A release takes its games out of the database again, also after a failed test, so that they aren't counted.
// A new version can take a moment to answer everywhere, and until then it doesn't know the key.
afterAll(async () => {
  const key = process.env.RELEASE_KEY;
  if (!key) return;
  for (let attempt = 1; ; attempt++) {
    const { games } = (await call<GameList>("GET", "/games", undefined, annId)).body;
    if (games.length === 0) return;
    if (attempt > 20) throw new Error(`${games.length} games of this test are still in the database.`);
    if (attempt > 1) await new Promise((resolve) => setTimeout(resolve, 2000));
    for (const { id } of games) await call("DELETE", `/games/${id}`, undefined, annId, key);
  }
}, 90_000);

async function matchesOf(who: PlayerCredentials): Promise<MatchSummary[]> {
  return (await call<MatchList>("GET", "/matches", undefined, who)).body.matches;
}

class Player {
  private readonly ws: WebSocket;
  private readonly received: ServerMessage[] = [];
  private wake: () => void = () => {};
  public readonly closed: Promise<void>;

  /** Without a token, this only watches. */
  constructor(grant: { roomCode: string; seatToken?: string }) {
    const { seatToken } = grant;
    this.ws = new WebSocket(`${baseUrl.replace(/^http/, "ws")}/ws/match/${grant.roomCode}`);
    this.ws.on("open", () =>
      this.send(seatToken ? { type: "hello", protocol: PROTOCOL_VERSION, seatToken } : { type: "watch", protocol: PROTOCOL_VERSION }),
    );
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

const BOB_SEED = "b2".repeat(16);

async function startMatch(matchLength: number): Promise<[SeatGrant, SeatGrant]> {
  const { body: host } = await call<SeatGrant>("POST", "/matches", { playerName: "Ann", color: "white", matchLength }, annId);
  const { nextDiceHash } = (await call<MatchInfo>("GET", `/matches/${host.roomCode}`)).body;
  const body = { playerName: "Bob", diceHash: nextDiceHash, diceSeed: BOB_SEED };
  const { body: guest } = await call<SeatGrant>("POST", `/matches/${host.roomCode}/join`, body, bobId);
  return [host, guest];
}

/** Looks for an opponent, and collects what the server says until it closes the connection. */
class Search {
  private readonly ws = new WebSocket(`${baseUrl.replace(/^http/, "ws")}/ws/queue`);
  public readonly started: Promise<void>;
  public readonly result: Promise<QueueServerMessage>;

  constructor(who: PlayerCredentials, playerName: string, matchLengths: number[]) {
    this.ws.on("open", () => this.ws.send(JSON.stringify({ type: "search", protocol: PROTOCOL_VERSION, ...who, playerName, matchLengths })));
    let last: QueueServerMessage;
    this.started = new Promise((resolve) =>
      this.ws.on("message", (data) => {
        last = JSON.parse(data.toString());
        resolve();
      }),
    );
    this.result = new Promise((resolve) => this.ws.on("close", () => resolve(last)));
  }

  public async cancel(): Promise<void> {
    this.ws.close();
    await this.result;
  }
}

async function pairStrangers(): Promise<[SeatGrant, SeatGrant]> {
  // Someone who gave up isn't paired.
  const gone = new Search(annId, "Ann", [1, 3]);
  await gone.started;
  await gone.cancel();

  const ann = new Search(annId, "Ann", [3, 1]);
  await ann.started;
  // Only one search each, and never against yourself
  const annAgain = new Search(annId, "Ann", [7, 1]);
  expect(await ann.result).toMatchObject({ type: "error", code: "SEARCH_TAKEN_OVER" });
  await annAgain.started;
  const bob = new Search(bobId, "Bob", [1, 3, 5, 7]);
  const [forAnn, forBob] = await Promise.all([annAgain.result, bob.result]);
  expect(forAnn).toMatchObject({ type: "opponent_found", opponentName: "Bob", matchLength: 1 });
  expect(forBob).toMatchObject({ type: "opponent_found", opponentName: "Ann", matchLength: 1 });
  if (forAnn.type !== "opponent_found" || forBob.type !== "opponent_found") throw new Error("Nobody was found.");

  expect(forAnn.roomCode).toBe(forBob.roomCode);
  expect((await call("GET", `/matches/${forAnn.roomCode}`)).body).toMatchObject({ hasClock: true });
  expect((await matchesOf(annId)).map((match) => match.seatToken)).toContain(forAnn.seatToken);
  expect((await matchesOf(bobId)).map((match) => match.seatToken)).toContain(forBob.seatToken);
  return [forAnn, forBob];
}

/** The strangers' game takes the longest by far on a real site, so it goes on while the other tests run. The last one waits for it. */
let strangersGame: Promise<void> | null = null;

describe("finding an opponent", () => {
  it("pairs two strangers", async () => {
    strangersGame = playGame(...(await pairStrangers()));
    strangersGame.catch(() => {}); // The last test reports it.
  });

  it("doesn't let anyone search as someone else", async () => {
    const eve = new Search({ playerId: annId.playerId, secret: bobId.secret }, "Eve", [1]);
    expect(await eve.result).toMatchObject({ type: "error", code: "UNKNOWN_PLAYER" });
  });
});

describe("playing online", () => {
  it("goes from an invite to a match, and tells others what became of it", async () => {
    const { body: host } = await call<SeatGrant>("POST", "/matches", { playerName: "Ann", color: "white", matchLength: 3 }, annId);
    const path = `/matches/${host.roomCode}`;
    const ann = new Player(host);
    await ann.next("waiting");
    ann.send({ type: "ping" });
    await ann.next("pong");

    const info = await call("GET", `/matches/${host.roomCode.toLowerCase()}`);
    expect(info.body).toEqual({ roomCode: host.roomCode, hostName: "Ann", matchLength: 3, isOpen: true, guestName: "", hasClock: false, isOver: false, nextDiceHash: expect.any(String) });
    expect((await call("POST", `${path}/join`, { playerName: "Ann" }, annId)).body).toEqual(host);
    const { body: guest } = await call<SeatGrant>("POST", `${path}/join`, { playerName: "Bob" }, bobId);
    expect((await ann.next("match_started")).opponentName).toBe("Bob");
    expect((await call("POST", `${path}/join`, { playerName: "Bob" }, bobId)).body).toEqual(guest);
    const bob = new Player(guest);
    await bob.next("match_started");
    expect((await ann.next("opponent_presence")).isHere).toBe(true);

    // What was said is there again after reloading the page.
    bob.send({ type: "chat", text: "hello" });
    await ann.next("chat");
    bob.drop();
    expect((await ann.next("opponent_presence")).isHere).toBe(false);
    ann.send({ type: "chat", text: "still there?" });
    await ann.next("chat");
    const back = new Player(guest);
    await back.next("match_resumed");
    expect((await back.next("chat_history")).lines).toEqual([{ by: "black", text: "hello" }, { by: "white", text: "still there?" }]);

    back.send({ type: "leave_match" });
    expect(await ann.next("match_closed")).toMatchObject({ opponentLeft: true, winner: "white" });
    await back.closed;
    expect(await call("GET", path)).toMatchObject({ status: 410, body: { code: "MATCH_CLOSED" } });
    expect(await call("GET", "/matches/ZZZZZZ")).toMatchObject({ status: 404 });
    ann.drop();
  });

  it("keeps the time in a match with a clock, also for someone who comes back", async () => {
    const { body: host } = await call<SeatGrant>("POST", "/matches", { playerName: "Ann", color: "white", matchLength: 1, hasClock: true }, annId);
    expect((await call("GET", `/matches/${host.roomCode}`)).body).toMatchObject({ hasClock: true });
    const { body: guest } = await call<SeatGrant>("POST", `/matches/${host.roomCode}/join`, { playerName: "Bob" }, bobId);
    const ann = new Player(host);
    expect((await ann.next("match_started")).clock).toMatchObject({ running: "none", whiteBankMs: 120_000 });
    const bob = new Player(guest);
    const { state, clock } = await bob.next("match_started");
    expect(clock).toMatchObject({ running: state.turn, whiteBankMs: 120_000, blackBankMs: 120_000 });
    expect((await ann.next("clock")).clock.running).toBe(state.turn);

    bob.drop();
    await new Promise((resolve) => setTimeout(resolve, 300));
    const back = new Player(guest);
    const later = (await back.next("match_resumed")).clock!;
    expect(later.freeMs).toBeGreaterThan(0);
    expect(later.freeMs).toBeLessThanOrEqual(clock!.freeMs - 300);
    back.send({ type: "leave_match" });
    // Nobody has moved yet, so there is no game to look at.
    for (const player of [ann, back]) {
      const closed = await player.next("match_closed");
      expect(closed.winner).toBe("white");
      expect(closed).not.toHaveProperty("number");
    }
    ann.drop();
  });

  it("keeps several matches going for the same people", async () => {
    const [[ann1, bob1], [ann2]] = [await startMatch(1), await startMatch(5)];
    const codes = [ann1.roomCode, ann2.roomCode];
    const both = (await matchesOf(annId)).filter((match) => codes.includes(match.roomCode));
    expect(both).toHaveLength(2);
    expect(both.find((match) => match.roomCode === ann2.roomCode)).toMatchObject({
      seatToken: ann2.seatToken,
      matchLength: 5,
      status: "playing",
      opponentName: "Bob",
      opponentIsHere: false,
    });

    // Going from one to the other and back again
    const first = new Player(ann1);
    const { state } = await first.next("match_started");
    first.drop();
    const second = new Player(ann2);
    await second.next("match_started");
    second.drop();
    const back = new Player(ann1);
    expect((await back.next("match_resumed")).state).toEqual(state);

    // A second window takes over from the first
    const newer = new Player(ann1);
    await newer.next("match_resumed");
    await back.closed;

    newer.send({ type: "leave_match" });
    await newer.closed;
    expect((await matchesOf(annId)).map((match) => match.roomCode)).not.toContain(ann1.roomCode);
    expect((await matchesOf(bobId)).find((match) => match.seatToken === bob1.seatToken)).toMatchObject({
      status: "closed",
      opponentLeft: true,
    });
    const clear = async (code: string) => (await call<MatchList>("POST", `/matches/${code}/clear`, {}, bobId)).body.matches;
    expect((await clear(bob1.roomCode)).map((match) => match.roomCode)).not.toContain(bob1.roomCode);
    // Only closed ones can be cleared away.
    expect((await clear(ann2.roomCode)).map((match) => match.roomCode)).toContain(ann2.roomCode);
  });

  it("only shows and gives matches to the player they belong to", async () => {
    const impostor = { playerId: annId.playerId, secret: bobId.secret };
    for (const who of [undefined, impostor, { playerId: "nobody", secret: "x" }, { ...annId, playerId: crypto.randomUUID() }]) {
      expect(await call("GET", "/matches", undefined, who)).toMatchObject({ status: 401, body: { code: "UNKNOWN_PLAYER" } });
    }
    expect(await call("POST", "/matches/ABCD2345/join", { playerName: "Eve" })).toMatchObject({ status: 401 });
  });

  it("counts open games", async () => {
    const [mine, other] = [crypto.randomUUID(), crypto.randomUUID()];
    const checkIn = async (session: string) => (await call<PresenceInfo>("POST", "/presence", { session })).body.playersOnline;
    const before = await checkIn(mine);
    expect(await checkIn(other)).toBeGreaterThanOrEqual(before + 1);
    const { body } = await call<PresenceInfo>("GET", "/presence");
    // A server also names the optional parts it has switched on, which differ between staging, the live site and others.
    expect(body).toMatchObject({ playersOnline: expect.any(Number), findsOpponents: expect.any(Boolean) });
    expect(body.playersOnline).toBeGreaterThanOrEqual(before + 1);
    expect(await call("POST", "/presence", { session: "x" })).toMatchObject({ status: 400 });
  });

  it("plays a whole game, which then is in the history of its players only", async () => {
    const seats = await startMatch(1);
    const { roomCode } = seats[0];
    const isShared = NEW_CODE_LENGTH === PERMANENT_CODE_LENGTH;
    expect(roomCode).toHaveLength(NEW_CODE_LENGTH);
    expect(await call("GET", `/matches/${roomCode}/games`)).toMatchObject({ status: 404, body: { code: "MATCH_NOT_FOUND" } });
    await playGame(...seats);

    const { game, list } = await gameOf(annId, roomCode);
    expect(list).toMatchObject({ hasMore: false });
    expect(game).toMatchObject({ record: { matchLength: 1, points: expect.any(Number) } });
    expect([game.record.whiteName, game.record.blackName].sort()).toEqual(["Ann", "Bob"]);
    expect(game.record).not.toHaveProperty("events");

    const forAnn = await call<PlayedGame>("GET", `/games/${game.id}`, undefined, annId);
    const forBob = await call<PlayedGame>("GET", `/games/${game.id}`, undefined, bobId);
    expect(forAnn.body.record.events.length).toBeGreaterThan(10);
    expect(forBob.body).toEqual({ ...forAnn.body, color: forAnn.body.color === "white" ? "black" : "white" });
    for (const { playerId } of [annId, bobId]) expect(JSON.stringify([list, forAnn.body, forBob.body])).not.toContain(playerId);

    expect(await call("GET", "/profile")).toMatchObject({ status: 401 });
    // The strangers' game may end between two of these questions. Then the answers only agree the next time.
    await vi.waitFor(async () => {
      const { body: results } = await call<PlayerResults>("GET", "/profile", undefined, annId);
      expect(results.matches).toBeGreaterThanOrEqual(1);
      expect(results.games).toBeGreaterThanOrEqual(results.matches);

      const { body: rolls } = await call<RollCounts>("GET", "/rolls", undefined, annId);
      expect(rolls.games).toBe(results.games);
      expect(rolls.you.rolls).toBeGreaterThan(0);
      expect((await call<RollCounts>("GET", "/rolls", undefined, bobId)).body).toMatchObject({ opponents: rolls.you });
    }, { timeout: 10_000, interval: 200 });

    // Whoever has the link sees the match's games, but not how to play in it.
    if (isShared) {
      expect(game.id).toBe(`${roomCode}:1`);
      expect((await call("GET", `/matches/${roomCode}`)).body).toMatchObject({ isOver: true });
      const shared = await call<SharedGames>("GET", `/matches/${roomCode}/games`);
      expect(shared.body).toEqual({ games: [{ number: 1, record: game.record }] });
      const sharedGame = await call("GET", `/matches/${roomCode}/games/1`);
      expect(sharedGame.body).toEqual({ record: forAnn.body.record });
      for (const secret of [...seats.map(({ seatToken }) => seatToken), annId.playerId, bobId.playerId]) {
        expect(JSON.stringify([shared.body, sharedGame.body])).not.toContain(secret);
      }
      for (const number of ["2", "0", "x"]) expect(await call("GET", `/matches/${roomCode}/games/${number}`)).toMatchObject({ status: 404, body: { code: "GAME_NOT_FOUND" } });
    }

    expect(forAnn.body.record.dice).toMatchObject({ whiteSeed: "", blackSeed: BOB_SEED });
    expect(isProven(forAnn.body.record.events, forAnn.body.record.dice!)).toBe(true);

    // Only a release can remove a game, and only with its key.
    for (const key of [undefined, "wrong"]) {
      expect(await call("DELETE", `/games/${game.id}`, undefined, annId, key)).toMatchObject({ status: 404, body: { code: "NOT_FOUND" } });
    }
    expect((await call<PlayedGame>("GET", `/games/${game.id}`, undefined, annId)).body).toEqual(forAnn.body);

    // Players who weren't in a game are tested in archive.test.ts, because servers limit how fast someone can sign up.
    expect(await call("GET", "/games/unknown", undefined, annId)).toMatchObject({ status: 404, body: { code: "GAME_NOT_FOUND" } });
    for (const path of ["/games", `/games/${game.id}`]) {
      for (const who of [undefined, { playerId: annId.playerId, secret: bobId.secret }]) {
        expect(await call("GET", path, undefined, who)).toMatchObject({ status: 401, body: { code: "UNKNOWN_PLAYER" } });
      }
    }
  });
});

describe("against the computer", () => {
  it("plays its side at full strength, and lets others watch", async () => {
    const { body: grant } = await call<SeatGrant>("POST", "/matches", { playerName: "Ann", color: "white", matchLength: 1, computerLevel: 5 }, annId);
    expect((await call("GET", `/matches/${grant.roomCode}`)).body).toMatchObject({ hostName: "Ann", guestName: "Computer", isOpen: false, computerLevel: 5 });
    const ann = new Player(grant);
    const { nextDiceHash } = await ann.next("waiting");
    ann.send({ type: "dice_seed", hash: nextDiceHash!, seed: "a1".repeat(16) });
    let { state } = await ann.next("match_started");
    const eve = new Player({ roomCode: grant.roomCode });
    expect(await eve.next("watching")).toMatchObject({ whiteName: "Ann", blackName: "Computer", computerLevel: 5 });

    // Four turns, so that the computer has to think about a few. Who begins is up to the dice.
    for (let turns = 0; turns < 4; ) {
      if (state.turn === "white" && state.turnPhase === "roll") ann.send({ type: "roll_dice" });
      else if (state.turn === "white" && state.legalMoves.length > 0) ann.send({ type: "make_move", ...state.legalMoves[0] });
      else if (state.turn === "white") { ann.send({ type: "end_turn" }); turns++; }
      ({ state } = await ann.next("state_update"));
      while (state.turn === "black") ({ state } = await ann.next("state_update"));
    }
    expect((await matchesOf(annId)).find((match) => match.roomCode === grant.roomCode)).toMatchObject({ computerLevel: 5, status: "playing", opponentName: "Computer" });
    await eve.next("state_update");
    ann.send({ type: "leave_match" });
    await ann.closed;
    expect(await eve.next("match_closed")).not.toHaveProperty("winner");
    // Elsewhere, every try counts towards the limit for new matches, which these tests nearly reach.
    if (own) expect((await call("POST", "/matches", { playerName: "Ann", color: "white", matchLength: 1, computerLevel: 6 }, annId)).status).toBe(400);
  });
});

describe("deleting a profile", () => {
  it("gives up the player's matches, and leaves their games to the opponent without the name", async () => {
    const { body: carolId } = await call<PlayerCredentials>("POST", "/players");
    const { body: annSeat } = await call<SeatGrant>("POST", "/matches", { playerName: "Ann", color: "white", matchLength: 3 }, annId);
    const { body: carolSeat } = await call<SeatGrant>("POST", `/matches/${annSeat.roomCode}/join`, { playerName: "Carol" }, carolId);
    const [ann, carol] = [new Player(annSeat), new Player(carolSeat)];
    await carol.next("match_started");
    await ann.next("match_started");
    carol.drop();

    expect(await call("DELETE", "/players", undefined, { ...carolId, secret: annId.secret })).toMatchObject({ status: 401 });
    expect(await call("DELETE", "/players", undefined, carolId)).toEqual({ status: 200, body: {} });
    expect(await ann.next("match_closed")).toMatchObject({ opponentLeft: true, winner: "white" });
    ann.drop();
    for (const [method, path] of [["GET", "/matches"], ["GET", "/games"], ["GET", "/profile"], ["GET", "/rolls"], ["DELETE", "/players"]]) {
      expect(await call(method, path, undefined, carolId)).toMatchObject({ status: 401, body: { code: "UNKNOWN_PLAYER" } });
    }

    expect((await matchesOf(annId)).find((match) => match.roomCode === annSeat.roomCode)).toMatchObject({ youWon: true, opponentName: "Deleted player" });
    const shared = async () => (await call<SharedGames>("GET", `/matches/${annSeat.roomCode}/games`)).body.games;
    while (!(await shared())) await new Promise((resolve) => setTimeout(resolve, 200)); // Some servers need a moment to store it.
    expect(await shared()).toMatchObject([{ number: 1, record: { whiteName: "Ann", blackName: "Deleted player", endedBy: "left" } }]);
  });
});

/** The player's history and the first game of a match in it. Some servers need a moment to store a game. */
async function gameOf(who: PlayerCredentials, roomCode: string) {
  for (;;) {
    const { body: list } = await call<GameList>("GET", "/games", undefined, who);
    const game = list.games.find(({ id }) => id === `${roomCode}:1`);
    if (game) return { list, game };
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** Two players and someone watching, from the opening roll to the end. */
async function playGame(annSeat: SeatGrant, bobSeat: SeatGrant): Promise<void> {
  const [ann, bob] = [new Player(annSeat), new Player(bobSeat)];
  // Strangers get their colors by chance.
  const started = await ann.next("match_started");
  const isAnnWhite = started.playerColor === "white";
  const players = isAnnWhite ? { white: ann, black: bob } : { white: bob, black: ann };
  let { state } = started;
  await bob.next("match_started"); // Either of them may have the first turn.
  const cy = new Player({ roomCode: annSeat.roomCode });
  expect(await cy.next("watching")).toMatchObject({ whiteName: isAnnWhite ? "Ann" : "Bob", blackName: isAnnWhite ? "Bob" : "Ann", state });
  expect((await ann.next("watchers")).count).toBe(1);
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
    expect((await cy.next("state_update")).state).toEqual(state);
  }
  await bob.next("game_over");
  await cy.next("game_over");
  cy.drop();
  expect((await ann.next("watchers")).count).toBe(0);
  ann.drop();
  bob.drop();
}

describe("floods", () => {
  it.each(["/ws/match/ABC234", "/ws/queue"])("ends a connection to %s that sends far too much", async (path) => {
    const ws = new WebSocket(`${baseUrl.replace(/^http/, "ws")}${path}`);
    const code = new Promise<number>((resolve) => ws.on("close", resolve));
    await new Promise((resolve) => ws.on("open", resolve));
    // The space keeps Cloudflare from answering by itself, which costs nothing and isn't counted.
    for (let i = 0; i < 2 * MESSAGE_BURST; i++) ws.send('{"type": "ping"}');
    expect(await code).toBe(1008);
  });
});

describe("crash reports", () => {
  it("are accepted without signing in, and only in a small size", async () => {
    const crash = { message: "Test of the crash reports", stack: "", version: "test", isLoading: false };
    expect(await call("POST", "/crashes", crash)).toEqual({ status: 200, body: {} });
    expect(await call("POST", "/crashes", { ...crash, stack: "x".repeat(5000) })).toMatchObject({ status: 400 });
    expect(await call("POST", "/crashes", {})).toMatchObject({ status: 400 });
  });
});

describe("the two strangers", () => {
  it("play to the end", async () => {
    const game = strangersGame ?? playGame(...(await pairStrangers()));
    strangersGame = null; // Another try needs another game.
    await game;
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
