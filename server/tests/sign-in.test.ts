import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { accounts } from "../../site/src/accounts.js";
import { forgetPlayer } from "../../site/src/archive.js";
import { type Directory, handleApi } from "../src/api.js";
import { MAX_SIGNED_IN_DEVICES, PlayerRecord } from "../src/players.js";
import type { PlayerCredentials, SeatGrant, SignInStart } from "../src/protocol.js";
import { SIGN_IN_MS } from "../src/sign-in.js";
import { openDatabase } from "./database.js";

const SITE = "https://doublecube.test";
const CLIENT = { id: "client-id", secret: "client-secret" };

/** Players in memory, and sign-ins in the real tables. */
function openSite() {
  const { sqlite, database } = openDatabase();
  const players = new Map<string, PlayerRecord>();
  const directory: Partial<Directory> = {
    createPlayer: async (id, hash) => void players.set(id, PlayerRecord.create(hash, 0)),
    seatsOf: async (id, hash) => players.get(id)?.seats(hash) ?? null,
    addSeat: async (id, seat) => players.get(id)!.addSeat(seat, 0),
    playersOnline: async () => 1,
    forgetSeat: async () => {},
    deletePlayer: async (id) => {
      await forgetPlayer(database, id);
      await directory.accounts!.unlink(id);
      players.delete(id);
    },
    resultsOf: async () => ({ games: 0, gamesWon: 0, matches: 0, matchesWon: 0 }),
    accounts: accounts(database, CLIENT, async (id, hash) => players.get(id)!.addDevice(hash)),
  };
  const send = (method: string, path: string, who?: PlayerCredentials, body?: object) => {
    const headers: Record<string, string> = who ? { Authorization: `Bearer ${who.playerId}.${who.secret}` } : {};
    return handleApi(new Request(`${SITE}/api/${path}`, { method, headers, body: body && JSON.stringify(body) }), directory as Directory);
  };
  const call = async (method: string, path: string, who?: PlayerCredentials, body?: object) => {
    const response = await send(method, path, who, body);
    return { status: response.status, body: await response.json() };
  };
  const newPlayer = async (...seats: string[]): Promise<PlayerCredentials> => {
    const { body } = await call("POST", "players");
    for (const seat of seats) players.get(body.playerId)!.addSeat({ roomCode: `code-${seat}`, seatToken: seat }, 0);
    return body;
  };
  const start = async (options = {}): Promise<SignInStart & { state: string }> => {
    const { body } = await call("POST", "sign-in", undefined, options);
    return { ...body, state: new URL(body.url).searchParams.get("state") };
  };
  /** What the game finds behind the # when the browser is back. */
  const comeBack = async (query: string, expectedPage = "/board"): Promise<string> => {
    const response = await send("GET", `sign-in/google/callback?${query}`);
    expect(response.status).toBe(302);
    const [page, outcome] = response.headers.get("Location")!.split("#sign-in=");
    expect(page).toBe(SITE + expectedPage);
    return outcome;
  };
  const signIn = async (who?: PlayerCredentials) => {
    const { ticket, state } = await start();
    return call("POST", "sign-in/finish", who, { ticket, code: await comeBack(`code=google-code&state=${state}`) });
  };
  const seatsOf = async (who: PlayerCredentials): Promise<string[]> => players.get(who.playerId)!.save().seats.map((seat: SeatGrant) => seat.seatToken);
  return { sqlite, directory, players, send, call, newPlayer, start, comeBack, signIn, seatsOf };
}

// What Google answers
let claims: Record<string, unknown>;
let asked: URLSearchParams[];

beforeEach(() => {
  claims = { iss: "https://accounts.google.com", aud: CLIENT.id, exp: Date.now() / 1000 + 3600, sub: "ann" };
  asked = [];
  vi.stubGlobal("fetch", async (_: string, { body }: { body: URLSearchParams }) => {
    asked.push(body);
    const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
    return Response.json({ id_token: `header.${payload}.signature` });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("signing in", () => {
  it("doesn't exist where it is switched off", async () => {
    const { directory, call } = openSite();
    expect((await call("GET", "presence")).body).toMatchObject({ signInWith: ["google"] });
    Object.assign(directory, { accounts: null });
    expect((await call("GET", "presence")).body).not.toHaveProperty("signInWith");
    for (const [method, path] of [["POST", "sign-in"], ["GET", "sign-in/google/callback"], ["POST", "sign-in/finish"]]) {
      expect(await call(method, path, undefined, method === "POST" ? {} : undefined)).toMatchObject({ status: 404 });
    }
  });

  it("asks Google for nothing but who it is, and proves that it asked", async () => {
    const { start, comeBack } = openSite();
    const { url, state } = await start();
    const { origin, searchParams } = new URL(url);
    expect(origin).toBe("https://accounts.google.com");
    expect(searchParams.get("scope")).toBe("openid");

    await comeBack(`code=google-code&state=${state}`);
    const sent = Object.fromEntries(asked[0]);
    expect(sent).toMatchObject({ code: "google-code", client_secret: CLIENT.secret, redirect_uri: searchParams.get("redirect_uri") });
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sent.code_verifier));
    expect(searchParams.get("code_challenge")).toBe(Buffer.from(hash).toString("base64url"));
  });

  it("keeps the player the first time, and brings a second device to the same one", async () => {
    const { players, newPlayer, signIn, seatsOf, call, sqlite } = openSite();
    const phone = await newPlayer("a");
    expect((await call("GET", "profile", phone)).body).toMatchObject({ signedInWith: [] });
    expect((await signIn(phone)).body).toEqual(phone);
    expect((await call("GET", "profile", phone)).body).toMatchObject({ signedInWith: ["google"] });
    expect((await signIn(phone)).body).toEqual(phone);

    // One that has never been used, and one with a match and a finished game of its own
    const tablet = (await signIn()).body;
    const laptop = await newPlayer("b");
    sqlite.prepare("INSERT INTO game_players VALUES ('m:1', 'white', ?, 5)").run(laptop.playerId);
    const joined = (await signIn(laptop)).body;

    expect([tablet.playerId, joined.playerId]).toEqual([phone.playerId, phone.playerId]);
    expect(new Set([phone.secret, tablet.secret, joined.secret]).size).toBe(3);
    for (const who of [phone, tablet, joined]) expect((await call("GET", "profile", who)).status).toBe(200);
    expect(await seatsOf(phone)).toEqual(["a", "b"]);
    expect(sqlite.prepare("SELECT player_id FROM game_players").all()).toMatchObject([{ player_id: phone.playerId }]);
    expect(players.has(laptop.playerId)).toBe(false);
  });

  it("brings the browser back to the website when the website asked", async () => {
    const { start, comeBack, newPlayer, call } = openSite();
    const ann = await newPlayer();
    const { ticket, state } = await start({ isForWebsite: true });
    const code = await comeBack(`code=google-code&state=${state}`, "/sign-in");
    expect((await call("POST", "sign-in/finish", ann, { ticket, code })).body).toEqual(ann);

    // Also when the player changed their mind at Google
    const second = await start({ isForWebsite: true });
    expect(await comeBack(`error=access_denied&state=${second.state}`, "/sign-in")).toBe("failed");
  });

  it("makes a player for someone who signs in before they ever played", async () => {
    const { signIn, call } = openSite();
    const { body } = await signIn();
    expect((await call("GET", "profile", body)).body).toMatchObject({ signedInWith: ["google"] });
  });

  it("changes to another player for another account, without mixing the two", async () => {
    const { newPlayer, signIn, seatsOf } = openSite();
    const ann = await newPlayer("a");
    await signIn(ann);
    claims.sub = "bob";
    const bob = (await signIn(ann)).body;
    expect(bob.playerId).not.toBe(ann.playerId);
    expect(await seatsOf(bob)).toEqual([]);

    claims.sub = "ann";
    expect((await signIn(bob)).body.playerId).toBe(ann.playerId);
    expect(await seatsOf(ann)).toEqual(["a"]);
  });

  it("takes the ticket and the code of the same sign-in, once and in time", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { start, comeBack, call } = openSite();
    const finish = (ticket: unknown, code: unknown) => call("POST", "sign-in/finish", undefined, { ticket, code });
    const refused = { status: 400, body: { code: "SIGN_IN_FAILED" } };
    const [mine, other] = [await start(), await start()];
    const code = await comeBack(`code=google-code&state=${mine.state}`);

    for (const [ticket, tried] of [[other.ticket, code], [mine.ticket, "failed"], [mine.ticket, mine.state], [mine.ticket, undefined]]) {
      expect(await finish(ticket, tried)).toMatchObject(refused);
    }
    expect((await finish(mine.ticket, code)).status).toBe(200);
    expect(await finish(mine.ticket, code)).toMatchObject(refused);

    const late = await comeBack(`code=google-code&state=${other.state}`);
    vi.setSystemTime(Date.now() + SIGN_IN_MS);
    expect(await finish(other.ticket, late)).toMatchObject(refused);
  });

  it("fails when the player says no, or the answer isn't for this site", async () => {
    const { start, comeBack, sqlite } = openSite();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { state } = await start();
    expect(await comeBack(`error=access_denied&state=${state}`)).toBe("failed");
    expect(await comeBack("code=google-code&state=made-up")).toBe("failed");
    expect(asked).toHaveLength(0);

    const good = claims;
    for (const wrong of [{ aud: "someone-else" }, { iss: "https://example.com" }, { exp: 1 }, { sub: undefined }]) {
      claims = { ...good, ...wrong };
      expect(await comeBack(`code=google-code&state=${state}`)).toBe("failed");
    }
    expect(JSON.stringify(log.mock.calls.map(String))).not.toContain("google-code");
    expect(sqlite.prepare("SELECT subject FROM sign_ins").all()).toMatchObject([{ subject: null }]);
  });

  it("is forgotten along with the player", async () => {
    const { newPlayer, signIn, call, sqlite } = openSite();
    const ann = await newPlayer();
    await signIn(ann);
    expect((await call("DELETE", "players", ann)).status).toBe(200);
    expect(sqlite.prepare("SELECT * FROM identities").all()).toEqual([]);
    expect((await signIn()).body.playerId).not.toBe(ann.playerId);
  });
});

describe("a player's devices", () => {
  it("can read players from before there was signing in, and keep the latest devices", () => {
    const player = new PlayerRecord({ secretHash: "first", createdAt: 0, seats: [] });
    for (let i = 0; i <= MAX_SIGNED_IN_DEVICES; i++) player.addDevice(`device${i}`);
    const restored = new PlayerRecord(JSON.parse(JSON.stringify(player.save())));
    expect(["first", "device0", "device1", `device${MAX_SIGNED_IN_DEVICES}`, "other"].map((hash) => restored.seats(hash) !== null)).toEqual([
      true, false, true, true, false,
    ]);
  });
});
