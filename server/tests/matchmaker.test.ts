import { beforeEach, describe, expect, it, vi } from "vitest";
import { Directory } from "../src/api.js";
import { findPair, Matchmaker, MAX_WAITED_MS, QueueConnection, Searcher } from "../src/matchmaker.js";
import { hashSecret, MAX_MATCHES, PlayerRecord } from "../src/players.js";
import { MatchLength, MatchSummary, parseQueueMessage, PROTOCOL_VERSION, QueueServerMessage, SeatGrant } from "../src/protocol.js";

const SECRET = crypto.randomUUID();

/** Keeps players and makes matches, and can be told to wait or fail while making one. */
class FakeDirectory implements Partial<Directory> {
  public readonly players = new Map<string, PlayerRecord>();
  public readonly made: { host: string; guest: string; length: MatchLength; hasClock: boolean; isForStrangers: boolean; regions?: readonly (string | undefined)[] }[] = [];
  public beforeJoining: () => void = () => {};

  createMatch = async (code: string, host: string, length: MatchLength, hasClock: boolean, isForStrangers: boolean, _computerLevel: number | null, regions?: readonly (string | undefined)[]): Promise<SeatGrant> => {
    this.made.push({ host, guest: "", length, hasClock, isForStrangers, ...(regions ? { regions } : {}) });
    return { roomCode: code, seatToken: `${host}'s token` };
  };
  joinMatch = async (code: string, guest: string): Promise<SeatGrant> => {
    this.beforeJoining();
    this.made.find((match) => match.guest === "")!.guest = guest;
    return { roomCode: code, seatToken: `${guest}'s token` };
  };
  matchSummary = async (seat: SeatGrant) => ({ ...seat, status: "playing", updatedAt: 0 }) as MatchSummary;
  seatsOf = async (id: string, hash: string) => this.players.get(id)?.seats(hash) ?? null;
  addSeat = async (id: string, seat: SeatGrant) => this.players.get(id)!.addSeat(seat, 0);
  newMatchesOf = async (id: string) => this.players.get(id)?.newMatches(0) ?? 0;
  dropSeats = async () => {};
}

class FakeConnection implements QueueConnection {
  public hasAsked = false;
  public searcher: Searcher | null = null;
  public isOpen = true;
  public region?: string;
  public readonly received: QueueServerMessage[] = [];

  send(message: QueueServerMessage): void {
    if (this.isOpen) this.received.push(message);
  }

  close(): void {
    this.isOpen = false;
  }

  public get last(): QueueServerMessage | undefined {
    return this.received.at(-1);
  }
}

describe("finding an opponent", () => {
  let directory: FakeDirectory;
  let connections: FakeConnection[];
  let matchmaker: Matchmaker;

  beforeEach(() => {
    directory = new FakeDirectory();
    connections = [];
    matchmaker = new Matchmaker(directory as unknown as Directory, () => connections);
  });

  async function signUp(): Promise<string> {
    const id = crypto.randomUUID();
    directory.players.set(id, PlayerRecord.create(await hashSecret(SECRET), 0));
    return id;
  }

  async function search(name: string, matchLengths: number[], now: number, id?: string, change = {}, region?: string): Promise<FakeConnection> {
    const playerId = id ?? (await signUp());
    const connection = new FakeConnection();
    connection.region = region;
    connections.push(connection);
    const message = { type: "search", protocol: PROTOCOL_VERSION, playerId, secret: SECRET, playerName: name, matchLengths, ...change };
    await matchmaker.receive(connection, JSON.stringify(message), now);
    return connection;
  }

  it("gives two people a seat each in a match of the shortest length both accept", async () => {
    const [annId, bobId] = [await signUp(), await signUp()];
    const ann = await search("Ann", [7, 5, 3], 1, annId, {}, "enam");
    expect(ann.received).toEqual([{ type: "searching" }]);
    const bob = await search("Bob", [1, 5, 7], 2, bobId, {}, "weur");

    expect(directory.made).toEqual([{ host: "Ann", guest: "Bob", length: 5, hasClock: true, isForStrangers: true, regions: ["enam", "weur"] }]);
    expect(ann.last).toMatchObject({ type: "opponent_found", seatToken: "Ann's token", opponentName: "Bob", matchLength: 5 });
    expect(bob.last).toMatchObject({ type: "opponent_found", seatToken: "Bob's token", opponentName: "Ann", matchLength: 5 });
    expect([ann.isOpen, bob.isOpen]).toEqual([false, false]);
    for (const [id, token] of [[annId, "Ann's token"], [bobId, "Bob's token"]]) {
      expect(directory.players.get(id)!.save().seats).toMatchObject([{ seatToken: token }]);
    }
    await search("Cy", [1, 3, 5, 7], 3);
    expect(directory.made).toHaveLength(1);
  });

  it("lets whoever has waited longest go first", () => {
    const waiting = (playerId: string, since: number, ...matchLengths: MatchLength[]) => ({
      searcher: { playerId, name: playerId, matchLengths, since },
    });
    const [ann, bob, cy, di] = [waiting("ann", 1, 7), waiting("bob", 2, 1, 3), waiting("cy", 3, 3), waiting("di", 4, 1, 3)];
    // Nobody suits Ann, and Cy came before Di.
    expect(findPair([di, cy, bob, ann])).toEqual({ first: bob, second: cy, length: 3 });
    expect(findPair([di, ann])).toBeNull();
    expect(findPair([bob, waiting("bob", 5, 1)])).toBeNull();
  });

  it("pairs nobody with themselves, and keeps their place when they search again", async () => {
    const annId = await signUp();
    const old = await search("Ann", [1], 1, annId);
    await search("Bob", [3], 2);
    const ann = await search("Ann", [1, 5], 3, annId);
    expect(old.last).toMatchObject({ type: "error", code: "SEARCH_TAKEN_OVER" });
    expect(directory.made).toHaveLength(0);
    expect(ann.searcher?.since).toBe(1);
  });

  it("gives those who have waited before their place back, up to a limit", async () => {
    const now = 2 * MAX_WAITED_MS;
    const since = async (waitedMs: unknown) => (await search("Ann", [7], now, undefined, { waitedMs })).searcher?.since;
    expect(await since(5000)).toBe(now - 5000);
    // Everyone here only accepts 7 points, so each has to be out of the way before the next one comes.
    connections.length = 0;
    expect(await since(now)).toBe(now - MAX_WAITED_MS);
    for (const strange of [-5, 1.5, "9"]) {
      connections.length = 0;
      expect(await since(strange)).toBe(now);
    }
  });

  it("forgets those who closed the connection, even while their match was being made", async () => {
    const ann = await search("Ann", [3], 1);
    ann.close();
    const bobId = await signUp();
    const bob = await search("Bob", [3], 2, bobId);
    expect(bob.last).toEqual({ type: "searching" });

    directory.beforeJoining = () => connections[2].close();
    await search("Cy", [3], 3);
    expect(bob.last).toEqual({ type: "searching" });
    expect(directory.players.get(bobId)!.save().seats).toEqual([]);

    directory.beforeJoining = () => {};
    await search("Di", [3], 4);
    expect(bob.last).toMatchObject({ type: "opponent_found", opponentName: "Di" });
  });

  it("makes one match each when several people arrive at once", async () => {
    const people = await Promise.all(["Ann", "Bob", "Cy", "Di", "Ed"].map((name, i) => search(name, [3], i)));
    expect(directory.made).toHaveLength(2);
    expect(people.filter((person) => person.last?.type === "opponent_found")).toHaveLength(4);
  });

  it("tells both when their match couldn't be made", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    directory.beforeJoining = () => {
      throw new Error("Broken");
    };
    const both = [await search("Ann", [3], 1), await search("Bob", [3], 2)];
    for (const person of both) expect(person.last).toMatchObject({ type: "error", code: "INTERNAL_ERROR" });
    expect(directory.made).toHaveLength(1);
    log.mockRestore();
  });

  it("turns away those who can't search", async () => {
    const codeFor = async (change: object, id?: string) => {
      const connection = await search("Eve", [3], 1, id, change);
      expect(connection.isOpen).toBe(false);
      return (connection.last as { code: string }).code;
    };
    expect(await codeFor({ secret: crypto.randomUUID() })).toBe("UNKNOWN_PLAYER");
    expect(await codeFor({ playerId: crypto.randomUUID() })).toBe("UNKNOWN_PLAYER");
    expect(await codeFor({ protocol: PROTOCOL_VERSION - 1 })).toBe("UPDATE_REQUIRED");
    expect(await codeFor({ matchLengths: [] })).toBe("INVALID_MESSAGE");

    const busyId = await signUp();
    for (let i = 0; i < MAX_MATCHES; i++) directory.players.get(busyId)!.addSeat({ roomCode: `CODE${i}`, seatToken: `${i}` }, 0);
    expect(await codeFor({}, busyId)).toBe("TOO_MANY_MATCHES");
  });

  it("reads only well-formed messages", () => {
    const search = { type: "search", protocol: 4, playerId: "a", secret: "b", matchLengths: [5, 3, 5] };
    expect(parseQueueMessage(JSON.stringify(search))).toEqual({ ...search, playerName: "Player", matchLengths: [5, 3] });
    expect(parseQueueMessage('{"type":"ping"}')).toEqual({ type: "ping" });
    for (const wrong of ["", "null", "[]", '{"type":"roll_dice"}', JSON.stringify({ ...search, matchLengths: [3, 4] }), JSON.stringify({ ...search, secret: 1 })]) {
      expect(parseQueueMessage(wrong)).toBeNull();
    }
  });
});
