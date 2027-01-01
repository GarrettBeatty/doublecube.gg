import { afterEach, beforeEach, expect, test, vi } from "vitest";

const sent: any[] = [];
let isOnline = true;
let storage: Map<string, string>;

/** The module as on a freshly opened page. */
async function open(origin = "https://doublecube.gg") {
  vi.resetModules();
  vi.stubGlobal("location", { origin, href: `${origin}/j/SECRET`, pathname: "/j/SECRET" });
  return import("../src/statistics");
}
const eventsNamed = (name: string) => sent.filter(({ en }) => en === name).map(({ ep }) => JSON.parse(ep));
const settle = () => new Promise((resolve) => setTimeout(resolve));

beforeEach(() => {
  sent.length = 0;
  isOnline = true;
  storage = new Map();
  vi.stubEnv("PROD", true);
  vi.stubGlobal("screen", { width: 400 });
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => void storage.set(key, value), removeItem: (key: string) => void storage.delete(key),
  });
  vi.stubGlobal("fetch", async (_: string, { body }: { body: string }) => {
    if (!isOnline) throw new TypeError("offline");
    sent.push(JSON.parse(body));
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

test("sends nothing for players who said no, and nothing from other copies of the site", async () => {
  storage.set("doublecube.statistics", "no");
  for (const origin of ["https://doublecube.gg", "https://staging.example"]) {
    const { statistics } = await open(origin);
    statistics.start();
    statistics.matchStarted(3);
    storage.delete("doublecube.statistics");
  }
  expect(sent).toEqual([]);
});

test("counts first matches and days without an ID or the page's address", async () => {
  const { statistics } = await open();
  statistics.start();
  for (let i = 0; i < 2; i++) {
    statistics.matchStarted(3);
    statistics.matchEnded(3, "white", "gammon", 20);
  }
  expect(sent[0]).toMatchObject({ t: "pageview", p: "/board" });
  expect(eventsNamed("day_played")).toEqual([{ platform: "web", days_since_first: "0" }]);
  expect(eventsNamed("match_start").map((event) => event.first_match)).toEqual([true, false]);
  expect(eventsNamed("match_end")[0]).toEqual({ platform: "web", mode: "vs_ai", difficulty: "Odette", winner: "White", win_type: "Gammon", moves: 20, first_match: true });
  expect(JSON.stringify(sent)).not.toContain("SECRET");
  expect([...storage.values()].join()).not.toContain(sent[0].sid);
  (await open()).statistics.start();
  expect(eventsNamed("day_played").length).toBe(1);
});

test("players with older games don't count as new", async () => {
  storage.set("doublecube.board.games", JSON.stringify({ games: [{ finishedAt: Date.now() / 1000 - 8 * 86_400 }] }));
  const { statistics } = await open();
  statistics.start();
  statistics.matchStarted(null);
  expect([eventsNamed("day_played")[0].days_since_first, eventsNamed("match_start")[0].first_match]).toEqual(["7-13", false]);
});

test("keeps what couldn't be sent, and forgets it when switched off", async () => {
  isOnline = false;
  const { statistics } = await open();
  statistics.start();
  await settle();
  expect(JSON.parse(storage.get("doublecube.statistics.waiting")!).length).toBe(2);
  isOnline = true;
  (await open()).statistics.start();
  await settle();
  expect(sent.length).toBe(3);
  statistics.isShared = false;
  statistics.matchStarted(1);
  expect(sent.length).toBe(3);
  expect([...storage]).toEqual([["doublecube.statistics", "no"]]);
});

test("tells days apart only in steps", async () => {
  const { daysBetween } = await open();
  expect(["2027-01-01", "2027-01-02", "2027-01-07", "2027-01-08", "2027-03-01", "2026-12-01"].map((day) => daysBetween("2027-01-01", day))).toEqual(["0", "1", "2-6", "7-13", "30+", "0"]);
});
