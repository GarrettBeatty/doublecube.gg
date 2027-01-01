import type { JWTVerifyGetKey } from "jose";
import { parseCode } from "../../server/src/api.ts";
import { parsePlayerName } from "../../server/src/protocol.ts";
import type { LobbyObject } from "../../site/src/lobby-object.ts";
import type { MatchObject } from "../../site/src/match-object.ts";
import { type AccessSettings, isFromThisSite, isOwner } from "./access.ts";
import { gamesOfPlayer, gamesPerDay, gamesWithName, latestGames, RENAME_LIMIT, replaceStoredName, type Whose } from "./games.ts";
import { logged, readLog } from "./log.ts";
import script from "./page/app.js?raw";
import page from "./page/index.html?raw";
import style from "./page/style.css?raw";

/** One copy of the game's server, which is live or staging. */
export interface Place {
  database: D1Database;
  matches: DurableObjectNamespace<MatchObject>;
  lobby: DurableObjectNamespace<LobbyObject>;
  address: string;
}

export interface Dashboard {
  settings: Partial<AccessSettings>;
  /** The public keys that Access signs with. */
  keys: JWTVerifyGetKey;
  places: Partial<Record<string, Place>>;
}

const DAYS = 30;
const MAX_BODY_LENGTH = 2048;
const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const FILES: Record<string, [type: string, body: string]> = {
  "/": ["text/html", page],
  "/app.js": ["text/javascript", script],
  "/style.css": ["text/css", style],
};

/** A mistake in what was asked, with words to show. */
class Problem extends Error {
  constructor(
    message: string,
    public readonly status = 400,
  ) {
    super(message);
  }
}

export async function handle(request: Request, { settings, keys, places }: Dashboard): Promise<Response> {
  // Before anything else, so that nobody else learns even which pages there are.
  if (!(await isOwner(request, settings, keys))) return protect(new Response("Forbidden", { status: 403 }));

  const { pathname } = new URL(request.url);
  const file = FILES[pathname];
  if (file && request.method === "GET") return protect(new Response(file[1], { headers: { "Content-Type": `${file[0]}; charset=utf-8` } }));
  if (!pathname.startsWith("/api/")) return protect(new Response("Not found", { status: 404 }));

  // Everything is a POST, even looking something up, which keeps names and codes out of addresses and so out of logs.
  if (request.method !== "POST" || !isFromThisSite(request)) return protect(new Response("Forbidden", { status: 403 }));
  try {
    const body = await readBody(request);
    const place = typeof body.place === "string" && Object.hasOwn(places, body.place) ? places[body.place] : undefined;
    if (!place) throw new Problem("There is no such site.");
    return protect(Response.json(await answer(pathname.slice("/api/".length), body, place, Date.now())));
  } catch (error) {
    if (error instanceof Problem) return protect(Response.json({ error: error.message }, { status: error.status }));
    console.error("The dashboard failed:", error);
    return protect(Response.json({ error: "Something went wrong. The Worker's logs may say what." }, { status: 500 }));
  }
}

function protect(response: Response): Response {
  const { headers } = response;
  headers.set(
    "Content-Security-Policy",
    "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  );
  headers.set("Cache-Control", "no-store");
  headers.set("Cross-Origin-Resource-Policy", "same-origin");
  headers.set("Cross-Origin-Opener-Policy", "same-origin");
  headers.set("Referrer-Policy", "same-origin");
  headers.set("Strict-Transport-Security", "max-age=31536000");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("X-Robots-Tag", "noindex");
  return response;
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  try {
    const body: unknown = text.length <= MAX_BODY_LENGTH ? JSON.parse(text) : null;
    if (typeof body === "object" && body !== null) return body as Record<string, unknown>;
  } catch {
    // Answered below
  }
  throw new Problem("The request couldn't be read.");
}

// ------------------------------------------------------------------
// What can be asked
// ------------------------------------------------------------------

async function answer(question: string, body: Record<string, unknown>, place: Place, now: number): Promise<object> {
  const { database } = place;
  switch (question) {
    case "overview": {
      const today = Math.floor(now / 86_400_000);
      const since = today - DAYS + 1;
      const [playersOnline, counts, games] = await Promise.all([
        place.lobby.getByName("everyone").count(),
        gamesPerDay(database, since),
        latestGames(database, 20),
      ]);
      const perDay = new Map(counts.map(({ day, games }) => [day, games]));
      const days = Array.from({ length: DAYS }, (_, i) => ({ day: since + i, games: perDay.get(since + i) ?? 0 }));
      return { playersOnline, days, games };
    }

    case "health":
      return checkSite(place.address);

    case "search": {
      const text = textOf(body.text);
      if (!text) throw new Problem("Enter a player's ID or a name.");
      const id = text.toLowerCase();
      if (ID.test(id)) return { playerId: id, ...(await gamesOfPlayer(database, id)) };
      return { playerId: "", games: await gamesWithName(database, text) };
    }

    case "match": {
      const { match, report } = await findMatch(place, body.code);
      // Only picked values come back from the match, see server/src/report.ts.
      return match && report;
    }

    case "log":
      return { entries: await readLog(database) };

    case "close-match": {
      const { match, report } = await findMatch(place, body.code);
      if (report.status === "closed") throw new Problem("This match is closed already.", 409);
      const players = report.players.map(({ name, color, score }) => `${name} (${color}, ${score})`);
      return logged(database, now, "close match", `match ${report.code}`, { matchId: report.matchId, status: report.status, players }, async () => {
        await match.end();
        return {};
      });
    }

    case "replace-name":
      return replaceName(body, place, now);

    default:
      throw new Problem("Not found.", 404);
  }
}

async function findMatch({ matches }: Place, text: unknown) {
  const code = parseCode(textOf(text));
  if (!code) throw new Problem("A match code has eight letters and digits, and older ones have six.");
  const match = matches.getByName(code);
  const report = await match.report();
  if (!report) throw new Problem("There is no match with that code. Matches are forgotten three days after they close.", 404);
  return { match, report };
}

/** In a match that is going on and its finished games, in the stored games of a match, or in those of a player. */
async function replaceName(body: Record<string, unknown>, place: Place, now: number): Promise<object> {
  const from = typeof body.from === "string" ? body.from : "";
  if (!from) throw new Problem("Which name should be replaced?");
  const to = parsePlayerName(body.to);
  if (from === to) throw new Problem("That is the same name.");
  const note = { from, to };

  if (body.code !== undefined) {
    const { match, report } = await findMatch(place, body.code);
    return logged(place.database, now, "replace name", `match ${report.code}`, { ...note, matchId: report.matchId }, async () => ({
      isInMatch: await match.replaceName(from, to),
      ...(report.matchId ? await changeStored({ matchId: report.matchId }) : { games: [], isMore: false }),
    }));
  }
  const matchId = textOf(body.matchId);
  const playerId = textOf(body.playerId);
  if (ID.test(matchId)) return logged(place.database, now, "replace name", `match ${matchId}`, note, () => changeStored({ matchId }));
  if (ID.test(playerId)) return logged(place.database, now, "replace name", `player ${playerId}`, note, () => changeStored({ playerId }));
  throw new Problem("Where should the name be replaced?");

  async function changeStored(whose: Whose) {
    const games = await replaceStoredName(place.database, whose, from, to);
    return { games, isMore: games.length >= RENAME_LIMIT };
  }
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value.trim().slice(0, 100) : "";
}

/** Asks the site what any visitor would. */
async function checkSite(address: string): Promise<{ address: string; isUp: boolean; problem: string; milliseconds: number }> {
  const start = Date.now();
  const get = async (path: string) => {
    const response = await fetch(new URL(path, address), { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`${path} answered ${response.status}`);
    return response;
  };
  let problem = "";
  try {
    const [landing, presence] = await Promise.all([get("/"), get("/api/presence")]);
    if (!(await landing.text()).includes("/play")) problem = "The landing page doesn't link to the game";
    const { playersOnline } = await presence.json<{ playersOnline?: unknown }>();
    if (!Number.isInteger(playersOnline)) problem = "The match server gave a strange answer";
  } catch (error) {
    problem = error instanceof Error ? error.message : "No answer";
  }
  return { address, isUp: !problem, problem, milliseconds: Date.now() - start };
}
