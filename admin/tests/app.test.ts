import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { SignJWT } from "jose";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ServerMessage } from "../../server/src/protocol.ts";
import { reportOn } from "../../server/src/report.ts";
import { type KeptGame, MatchRoom } from "../../server/src/room.ts";
import { archiveGame } from "../../site/src/archive.ts";
import { type Dashboard, handle, type Place } from "../src/app.ts";
import { createSigner, settings } from "./access.ts";

const SITE = "https://admin.example.com";
const ANN = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";

/** The little of Cloudflare's database that is used here, on top of the same SQLite. */
function openDatabase() {
  const sqlite = new DatabaseSync(":memory:");
  const folder = new URL("../../site/migrations/", import.meta.url);
  for (const file of readdirSync(folder).sort()) sqlite.exec(readFileSync(new URL(file, folder), "utf8"));
  const prepare = (sql: string, values: (string | number)[] = []) => ({
    bind: (...bound: (string | number)[]) => prepare(sql, bound),
    all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
    run: async () => void sqlite.prepare(sql).run(...values),
    first: async (column: string) => sqlite.prepare(sql).get(...values)?.[column] ?? null,
  });
  const batch = (statements: { all: () => Promise<unknown> }[]) => Promise.all(statements.map((statement) => statement.all()));
  return { sqlite, database: { prepare, batch } as unknown as D1Database };
}

/** One match, which answers like MatchObject does. */
function openMatch(database: D1Database) {
  const sent: ServerMessage[] = [];
  const games: KeptGame[] = [];
  const room = MatchRoom.create("ABC234", "Ann", 3, 1_000_000, {
    send: (_, message) => void sent.push(message),
    keepGame: (game) => void games.push(game),
  });
  const annToken = room.hostGrant().seatToken;
  const bobToken = room.join("Rude", 1_000_000).seatToken;
  room.assign(annToken, ANN);
  room.assign(bobToken, BOB);
  const stub = {
    report: async () => reportOn(room.save()),
    end: async () => room.end(Date.now()),
    replaceName: async (from: string, to: string) => room.replaceName(from, to, 1_000_000),
  };
  const matches = { getByName: (code: string) => (code === "ABC234" ? stub : { report: async () => null }) };
  /** Finishes a game and stores it. */
  const play = async () => {
    room.act(0, { type: "resign", winType: "normal" }, 2_000_000);
    room.act(1, { type: "respond_resign", accept: true }, 2_000_000);
    await archiveGame(database, games.at(-1)!);
    room.act(0, { type: "next_game" }, 2_000_000);
    room.act(1, { type: "next_game" }, 2_000_000);
  };
  return { room, sent, tokens: [annToken, bobToken], matches, play };
}

let signer: Awaited<ReturnType<typeof createSigner>>;
let dashboard: Dashboard;
let sqlite: DatabaseSync;
let match: ReturnType<typeof openMatch>;
beforeAll(async () => void (signer = await createSigner()));
beforeEach(() => {
  const opened = openDatabase();
  sqlite = opened.sqlite;
  match = openMatch(opened.database);
  const lobby = { getByName: () => ({ count: async () => 7 }) };
  const place = { database: opened.database, matches: match.matches, lobby, address: "https://example.com" } as unknown as Place;
  dashboard = { settings, keys: signer.keys, places: { staging: place } };
});

async function send(path: string, token: string | null, init: RequestInit = {}): Promise<Response> {
  const headers = { ...(token === null ? {} : { "Cf-Access-Jwt-Assertion": token }), ...(init.headers as object) };
  return handle(new Request(`${SITE}${path}`, { ...init, headers }), dashboard);
}

const fromHere = { Origin: SITE, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" };

async function ask(question: string, body: object = {}, headers: Record<string, string> = fromHere) {
  const response = await send(`/api/${question}`, await signer.sign(), { method: "POST", headers, body: JSON.stringify({ place: "staging", ...body }) });
  const text = await response.text();
  return { status: response.status, text, body: text.startsWith("{") ? JSON.parse(text) : null };
}

const log = () => sqlite.prepare("SELECT action, target, outcome, details FROM admin_log ORDER BY id").all();

describe("getting in", () => {
  const paths = ["/", "/app.js", "/style.css", "/api/overview", "/api/close-match", "/nothing"];

  async function expectNothing(token: string | null) {
    for (const path of paths) {
      for (const method of ["GET", "POST"]) {
        const body = method === "POST" ? JSON.stringify({ place: "staging", code: "ABC234" }) : undefined;
        const response = await send(path, token, { method, headers: fromHere, body });
        expect([path, response.status, await response.text()]).toEqual([path, 403, "Forbidden"]);
      }
    }
    expect(match.room.isClosed).toBe(false);
    expect(log()).toEqual([]);
  }

  it("works for the owner", async () => {
    const response = await send("/", await signer.sign());
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
    expect(await response.text()).toContain("DoubleCube dashboard");
  });

  it("gives nothing without a token, or with something that isn't one", async () => {
    await expectNothing(null);
    for (const token of ["", "abc", "a.b.c"]) await expectNothing(token);
  });

  it("doesn't look for the token in a cookie", async () => {
    const response = await send("/", null, { headers: { Cookie: `CF_Authorization=${await signer.sign()}` } });
    expect(response.status).toBe(403);
  });

  it("gives nothing for a token that is expired, not valid yet, or never expires", async () => {
    await expectNothing(await signer.sign({ exp: signer.now - 1 }));
    await expectNothing(await signer.sign({ nbf: signer.now + 300 }));
    await expectNothing(await signer.sign({ exp: undefined }));
  });

  it("gives nothing for a token made for another site, team or person", async () => {
    await expectNothing(await signer.sign({ aud: ["another-site"] }));
    await expectNothing(await signer.sign({ aud: undefined }));
    await expectNothing(await signer.sign({ iss: "https://other.invalid" }));
    await expectNothing(await signer.sign({ email: "someone@example.com" }));
    await expectNothing(await signer.sign({ email: undefined }));
  });

  it("gives nothing for a token that someone else signed, or that was changed", async () => {
    await expectNothing(await (await createSigner()).sign());
    const [header, , signature] = (await signer.sign()).split(".");
    const [, otherClaims] = (await signer.sign({ exp: signer.now + 9_999 })).split(".");
    await expectNothing(`${header}.${otherClaims}.${signature}`);

    const unsigned = Buffer.from(JSON.stringify({ alg: "none" })).toString("base64url");
    await expectNothing(`${unsigned}.${otherClaims}.`);
    // A classic trick: signing with the public key, as if it were a shared secret
    const secret = Buffer.from(await crypto.subtle.exportKey("spki", signer.publicKey as never));
    const forged = new SignJWT({ iss: settings.teamDomain, aud: "this-site", email: settings.ownerEmail });
    await expectNothing(await forged.setIssuedAt().setExpirationTime("1h").setProtectedHeader({ alg: "HS256", kid: "key" }).sign(secret));
  });

  it("gives nothing to anyone while a setting is missing", async () => {
    for (const missing of ["teamDomain", "audience", "ownerEmail"]) {
      for (const value of [undefined, ""]) {
        dashboard.settings = { ...settings, [missing]: value };
        await expectNothing(await signer.sign());
      }
    }
  });

  it("refuses requests that another site's page sent", async () => {
    const others: Record<string, string>[] = [
      { ...fromHere, Origin: "https://evil.example" },
      { ...fromHere, Origin: "https://doublecube.gg", "Sec-Fetch-Site": "same-site" },
      { ...fromHere, "Sec-Fetch-Site": "cross-site" },
      { ...fromHere, "Content-Type": "text/plain" },
      { "Content-Type": "application/json" },
    ];
    for (const headers of others) expect((await ask("close-match", { code: "ABC234" }, headers)).status).toBe(403);
    expect(match.room.isClosed).toBe(false);
    expect((await send("/api/close-match", await signer.sign())).status).toBe(403);
  });
});

describe("looking", () => {
  it("shows who is online, and the latest games", async () => {
    await match.play();
    const { status, body } = await ask("overview");
    expect(status).toBe(200);
    expect(body.playersOnline).toBe(7);
    expect(body.days).toHaveLength(30);
    expect(body.games).toEqual([
      expect.objectContaining({ whiteName: "Ann", blackName: "Rude", whiteId: ANN, blackId: BOB, matchLength: 3, winner: 1, winType: 1, points: 1, finishedAt: 2000 }),
    ]);
  });

  it("counts the games of each day", async () => {
    const today = Math.floor(Date.now() / 86_400_000);
    const add = sqlite.prepare("INSERT INTO games VALUES (?, 'm', ?, '{}')");
    [today, today, today - 29, today - 30].forEach((day, i) => add.run(`m:${i}`, day * 86_400 + 5));
    const { days } = (await ask("overview")).body;
    expect([days[0], days[1].games, days.at(-1)]).toEqual([{ day: today - 29, games: 1 }, 0, { day: today, games: 2 }]);
  });

  it("finds players by ID and by part of a name", async () => {
    await match.play();
    expect((await ask("search", { text: ` ${BOB} ` })).body).toMatchObject({ playerId: BOB, total: 1, games: [{ blackName: "Rude" }] });
    expect((await ask("search", { text: "RUD" })).body.games).toHaveLength(1);
    for (const text of ["%", "_", "'", "nobody"]) expect((await ask("search", { text })).body.games).toEqual([]);
    expect((await ask("search", { text: " " })).status).toBe(400);
  });

  it("shows a match without any secret", async () => {
    const { text, body } = await ask("match", { code: "abc-234" });
    expect(body).toMatchObject({ code: "ABC234", status: "playing", players: [{ name: "Ann", playerId: ANN }, { name: "Rude", playerId: BOB }] });
    for (const token of match.tokens) expect(text).not.toContain(token);
    expect((await ask("match", { code: "ZZZZZZ" })).status).toBe(404);
    expect((await ask("match", { code: "nonsense" })).status).toBe(400);
  });

  it("only knows the sites it was given", async () => {
    for (const place of ["live", "constructor", "__proto__", undefined, 5]) expect((await ask("overview", { place })).status).toBe(400);
  });
});

describe("changing", () => {
  it("closes a match once, and writes it down", async () => {
    expect((await ask("close-match", { code: "ABC234" })).status).toBe(200);
    expect(match.room.isClosed).toBe(true);
    expect((await ask("close-match", { code: "ABC234" })).status).toBe(409);
    expect(log()).toEqual([expect.objectContaining({ action: "close match", target: "match ABC234", outcome: "done" })]);
    const { text, body } = await ask("log");
    expect(body.entries[0].details).toContain("Rude (black, 0)");
    for (const token of match.tokens) expect(text).not.toContain(token);
  });

  it("replaces a name in a match and its stored games, and keeps the rest of the record", async () => {
    await match.play();
    const before = JSON.parse(sqlite.prepare("SELECT record FROM games").get()!.record as string);
    const { body } = await ask("replace-name", { code: "ABC234", from: "Rude", to: "  Nice\u202e  name " });
    expect(body).toMatchObject({ isInMatch: true, isMore: false });
    expect(match.room.save().seats[1]?.name).toBe("Nice name");
    expect(match.sent.some((message) => message.type === "watching" && message.blackName === "Nice name")).toBe(true);
    const after = JSON.parse(sqlite.prepare("SELECT record FROM games").get()!.record as string);
    expect(after).toEqual({ ...before, blackName: "Nice name" });
    // Everything that is needed to put it back
    expect(JSON.parse(log()[0].details as string)).toMatchObject({ from: "Rude", to: "Nice name", games: [`${body.games[0]}`] });
    expect(body.games[0]).toMatch(/:1\/black$/);
  });

  it("replaces a player's name in their own games only", async () => {
    await match.play();
    const record = sqlite.prepare("SELECT record FROM games").get()!.record as string;
    sqlite.prepare("INSERT INTO games VALUES ('other:1', 'other', 1, ?)").run(record);
    const { body } = await ask("replace-name", { playerId: BOB, from: "Rude", to: "" });
    expect(body.games).toHaveLength(1);
    const names = sqlite.prepare("SELECT match_id = 'other' AS other, record ->> '$.blackName' AS name FROM games ORDER BY other").all();
    expect(names).toMatchObject([{ other: 0, name: "Player" }, { other: 1, name: "Rude" }]);
    // The opponent's name can't be changed through this player.
    expect((await ask("replace-name", { playerId: BOB, from: "Ann", to: "X" })).body.games).toEqual([]);
  });

  it("does nothing when it can't be written down", async () => {
    sqlite.exec("DROP TABLE admin_log");
    expect((await ask("close-match", { code: "ABC234" })).status).toBe(500);
    expect(match.room.isClosed).toBe(false);
  });

  it("refuses a change that makes no sense", async () => {
    for (const body of [{ code: "ABC234" }, { from: "Rude", to: "X" }, { from: "Rude", to: "Rude", code: "ABC234" }, { from: "Rude", to: "X", playerId: "' OR 1" }]) {
      expect((await ask("replace-name", body)).status).toBe(400);
    }
    expect(log()).toEqual([]);
  });
});
