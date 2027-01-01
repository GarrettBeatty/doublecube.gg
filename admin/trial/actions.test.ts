// Run by run.mjs, which puts a short-lived copy of the dashboard next to the staging site, or next to a local one.
import { importJWK, SignJWT } from "jose";
import { expect, it } from "vitest";
import { PROTOCOL_VERSION, type SeatGrant, type ServerMessage } from "../../server/src/protocol.ts";

const { TRIAL_DASHBOARD = "", TRIAL_SITE = "", TRIAL_PRIVATE_KEY = "" } = process.env;

async function signIn(changes: Record<string, unknown> = {}): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ iss: "https://trial.invalid", aud: "trial", email: "owner@trial.invalid", iat: now - 5, exp: now + 600, ...changes })
    .setProtectedHeader({ alg: "RS256", kid: "trial" })
    .sign(await importJWK(JSON.parse(TRIAL_PRIVATE_KEY), "RS256"));
}

async function ask(question: string, body: object, token?: string) {
  const headers: Record<string, string> = { Origin: new URL(TRIAL_DASHBOARD).origin, "Content-Type": "application/json" };
  headers["Cf-Access-Jwt-Assertion"] = token ?? (await signIn());
  const response = await fetch(`${TRIAL_DASHBOARD}/api/${question}`, { method: "POST", headers, body: JSON.stringify({ place: "staging", ...body }) });
  const text = await response.text();
  return { status: response.status, text, body: text.startsWith("{") ? JSON.parse(text) : null };
}

async function callSite<T>(path: string, body: object, who = ""): Promise<T> {
  const response = await fetch(`${TRIAL_SITE}/api${path}`, { method: "POST", headers: { Authorization: `Bearer ${who}` }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(`${path} answered ${response.status}: ${await response.text()}`);
  return (await response.json()) as T;
}

class Player {
  readonly received: ServerMessage[] = [];
  private readonly socket: WebSocket;

  constructor({ roomCode, seatToken }: SeatGrant) {
    this.socket = new WebSocket(`${TRIAL_SITE.replace(/^http/, "ws")}/ws/match/${roomCode}`);
    this.socket.onopen = () => this.say({ type: "hello", protocol: PROTOCOL_VERSION, seatToken });
    this.socket.onmessage = ({ data }) => void this.received.push(JSON.parse(data as string));
  }

  say(message: object): void {
    this.socket.send(JSON.stringify(message));
  }

  async expect(message: object): Promise<void> {
    await expect.poll(() => this.received, { timeout: 15_000 }).toContainEqual(expect.objectContaining(message));
  }

  leave(): void {
    this.socket.close();
  }
}

it("looks after a real match", { timeout: 120_000 }, async () => {
  // A new address takes a moment to work everywhere.
  await expect.poll(async () => (await ask("overview", {})).status, { timeout: 60_000, interval: 2_000 }).toBe(200);

  const newPlayer = async () => {
    const { playerId, secret } = await callSite<{ playerId: string; secret: string }>("/players", {});
    return { playerId, login: `${playerId}.${secret}` };
  };
  const [ann, bob] = [await newPlayer(), await newPlayer()];
  const annSeat = await callSite<SeatGrant>("/matches", { playerName: "Trial Ann", matchLength: 3 }, ann.login);
  const code = annSeat.roomCode;
  const bobSeat = await callSite<SeatGrant>(`/matches/${code}/join`, { playerName: "Trial Rude" }, bob.login);
  const players = [new Player(annSeat), new Player(bobSeat)];
  try {
    for (const player of players) await player.expect({ type: "match_started" });

    // Nobody else gets in, and nothing happens.
    for (const token of ["", "a.b.c", await signIn({ exp: 1000 }), await signIn({ aud: "another" }), await signIn({ email: "x@trial.invalid" })]) {
      const { status, text } = await ask("close-match", { code }, token);
      expect([status, text]).toEqual([403, "Forbidden"]);
    }
    expect((await fetch(TRIAL_DASHBOARD)).status).toBe(403);

    const seen = await ask("match", { code });
    expect(seen.body).toMatchObject({ code, status: "playing", players: [{ name: "Trial Ann", isHere: true, playerId: ann.playerId }, { name: "Trial Rude", playerId: bob.playerId }] });
    for (const secret of [annSeat.seatToken, bobSeat.seatToken, ...[ann, bob].map(({ login }) => login.split(".")[1])]) expect(seen.text).not.toContain(secret);

    // A finished game gets into the database, where its name can be replaced together with the match's.
    players[0].say({ type: "resign", winType: "backgammon" });
    await players[1].expect({ type: "game_over" });
    await expect.poll(async () => (await ask("search", { text: bob.playerId })).body.total, { timeout: 20_000, interval: 1_000 }).toBe(1);
    expect((await ask("replace-name", { code, from: "Trial Rude", to: "Trial Bob" })).body).toMatchObject({ isInMatch: true, games: [expect.any(String)] });
    await players[0].expect({ type: "match_resumed", opponentName: "Trial Bob" });
    expect((await ask("search", { text: bob.playerId })).text).toContain("Trial Bob");
    expect((await ask("replace-name", { playerId: bob.playerId, from: "Trial Bob", to: "Trial Bobby" })).body.games).toHaveLength(1);
    expect((await ask("search", { text: "trial bobby" })).text).toContain(bob.playerId);

    expect((await ask("close-match", { code })).status).toBe(200);
    for (const player of players) await player.expect({ type: "match_closed", opponentLeft: false });
    expect((await ask("match", { code })).body.status).toBe("closed");

    const { entries } = (await ask("log", {})).body;
    expect(entries.slice(0, 3).map(({ action, outcome }: Record<string, string>) => [action, outcome])).toEqual([
      ["close match", "done"],
      ["replace name", "done"],
      ["replace name", "done"],
    ]);
    if (TRIAL_SITE.startsWith("https")) expect((await ask("health", {})).body).toMatchObject({ isUp: true });
  } finally {
    for (const player of players) player.leave();
  }
});
