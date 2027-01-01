import { describe, expect, it, vi } from "vitest";
import { Directory, handleApi } from "../src/api.js";
import { GAMES_PER_PAGE, ListedGame } from "../src/history.js";
import { MAX_MATCHES, MAX_NEW_MATCHES, NEW_MATCHES_MS, PlayerRecord } from "../src/players.js";
import { PRESENCE_MS, PresenceCounter } from "../src/presence.js";
import { MatchSummary, SeatGrant } from "../src/protocol.js";

/** Keeps players, and pretends that every match is in progress until it's marked as over. */
class FakeDirectory implements Partial<Directory> {
  public readonly players = new Map<string, PlayerRecord>();
  public readonly over = new Set<string>();
  public readonly games = Array.from({ length: GAMES_PER_PAGE + 1 }, (_, i) => ({ id: `game${i}` }) as ListedGame);
  private made = 0;

  createMatch = async (): Promise<SeatGrant> => ({ roomCode: `CODE${this.made}`, seatToken: `token${this.made++}` });
  matchSummary = async (seat: SeatGrant) =>
    this.over.has(seat.seatToken) ? null : ({ ...seat, status: "playing", updatedAt: Number(seat.seatToken.slice(5)) } as MatchSummary);
  createPlayer = async (id: string, hash: string) => void this.players.set(id, PlayerRecord.create(hash, 0));
  seatsOf = async (id: string, hash: string) => this.players.get(id)?.seats(hash) ?? null;
  addSeat = async (id: string, seat: SeatGrant) => this.players.get(id)!.addSeat(seat, this.now);
  newMatchesOf = async (id: string) => this.players.get(id)!.newMatches(this.now);
  now = 0;
  deleted: string[] = [];
  failing = "";
  forgetSeat = async (id: string, seat: SeatGrant) => {
    if (seat.seatToken === this.failing) throw new Error("No answer from this match");
    this.deleted.push(`${id} ${seat.seatToken}`);
  };
  deletePlayer = async (id: string) => void this.players.delete(id);
  dropSeats = async (id: string, tokens: string[]) => this.players.get(id)!.dropSeats(tokens);
  gamesOf = async (_: string, after: string | null, count: number) => {
    const start = this.games.findIndex((game) => game.id === after) + 1;
    return this.games.slice(start, start + count);
  };

  async call(method: string, path: string, auth = "", body?: object) {
    const request = new Request(`http://server/api/${path}`, { method, headers: { Authorization: auth }, body: body && JSON.stringify(body) });
    const response = await handleApi(request, this as unknown as Directory);
    return { status: response.status, body: await response.json() };
  }
}

describe("players", () => {
  it("lists the newest matches first, forgets the ones that are over, and limits how many there can be", async () => {
    const directory = new FakeDirectory();
    const { body: me } = await directory.call("POST", "players");
    const auth = `Bearer ${me.playerId}.${me.secret}`;
    expect(JSON.stringify([...directory.players.values()].map((player) => player.save()))).not.toContain(me.secret);

    expect(await directory.call("POST", "matches", auth, { matchLength: 4 })).toMatchObject({ status: 400 });
    expect(await directory.call("POST", "matches", auth, { matchLength: 1, color: "red" })).toMatchObject({ status: 400 });
    const create = () => directory.call("POST", "matches", auth, { matchLength: 1 });
    for (let i = 0; i < MAX_MATCHES; i++) expect((await create()).status).toBe(200);
    expect(await create()).toMatchObject({ status: 409, body: { code: "TOO_MANY_MATCHES" } });

    directory.over.add("token3");
    expect((await create()).status).toBe(200);
    const { matches } = (await directory.call("GET", "matches", auth)).body;
    expect(matches).toHaveLength(MAX_MATCHES);
    expect(matches[0].seatToken).toBe(`token${MAX_MATCHES}`);
    expect(directory.players.get(me.playerId)!.save().seats).toHaveLength(MAX_MATCHES);
  });

  it("limits how many matches someone can start in an hour, also when they leave them again", async () => {
    const directory = new FakeDirectory();
    const { body: me } = await directory.call("POST", "players");
    const create = () => directory.call("POST", "matches", `Bearer ${me.playerId}.${me.secret}`, { matchLength: 1 });
    for (let i = 0; i < MAX_NEW_MATCHES; i++) {
      directory.now = i;
      expect((await create()).status).toBe(200);
      directory.over.add(`token${i}`);
    }
    expect(await create()).toMatchObject({ status: 429, body: { code: "TOO_MANY_REQUESTS" } });
    expect(new PlayerRecord(directory.players.get(me.playerId)!.save()).newMatches(directory.now)).toBe(MAX_NEW_MATCHES);

    // The first one is an hour ago.
    directory.now = NEW_MATCHES_MS;
    expect((await create()).status).toBe(200);
    expect((await create()).status).toBe(429);
  });

  it("still reads players stored before new matches were counted", () => {
    const old = new PlayerRecord({ secretHash: "hash", createdAt: 1, seats: [{ roomCode: "CODE", seatToken: "token" }] });
    expect(old.newMatches(5)).toBe(0);
    old.addSeat({ roomCode: "CODE2", seatToken: "token2" }, 5);
    expect(old.newMatches(5)).toBe(1);
  });

  it("gives finished games in pages, and says whether there are more", async () => {
    const directory = new FakeDirectory();
    const { body: me } = await directory.call("POST", "players");
    const page = async (query: string) => (await directory.call("GET", `games${query}`, `Bearer ${me.playerId}.${me.secret}`)).body;
    expect(await page("")).toEqual({ games: directory.games.slice(0, GAMES_PER_PAGE), hasMore: true });
    expect(await page(`?after=game${GAMES_PER_PAGE - 1}`)).toEqual({ games: directory.games.slice(GAMES_PER_PAGE), hasMore: false });
    directory.games.pop();
    expect(await page("")).toMatchObject({ hasMore: false });
  });

  it("deletes a player only after all their matches have let go of them, so that it can be tried again", async () => {
    const directory = new FakeDirectory();
    const { body: me } = await directory.call("POST", "players");
    const auth = `Bearer ${me.playerId}.${me.secret}`;
    for (let i = 0; i < 2; i++) await directory.call("POST", "matches", auth, { matchLength: 1 });

    expect(await directory.call("DELETE", "players", `Bearer ${me.playerId}.${crypto.randomUUID()}`)).toMatchObject({ status: 401 });
    expect(directory.deleted).toEqual([]);
    directory.failing = "token1";
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await directory.call("DELETE", "players", auth)).status).toBe(500);
    log.mockRestore();
    expect(directory.players.size).toBe(1);

    directory.failing = "";
    directory.deleted = [];
    expect(await directory.call("DELETE", "players", auth)).toEqual({ status: 200, body: {} });
    expect(directory.deleted).toEqual([`${me.playerId} token0`, `${me.playerId} token1`]);
    expect(await directory.call("DELETE", "players", auth)).toMatchObject({ status: 401, body: { code: "UNKNOWN_PLAYER" } });
  });

  it("counts each open game once, until it stops checking in", () => {
    const presence = new PresenceCounter();
    expect(presence.checkIn("a", 0)).toBe(1);
    expect(presence.checkIn("b", 1000)).toBe(2);
    expect(presence.checkIn("a", PRESENCE_MS / 2)).toBe(2);
    const restored = new PresenceCounter(presence.save());
    expect(restored.checkIn("c", PRESENCE_MS / 2)).toBe(3);
    expect(presence.checkIn("a", PRESENCE_MS + 1000)).toBe(1);
  });
});
