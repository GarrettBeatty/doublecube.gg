import { errorResponse, handleApi, parseCode, sharedGames } from "../../server/src/api.js";
import type { MatchInfo } from "../../server/src/protocol.js";
import { visitorOf } from "../../server/src/limits.js";
import { RoomError } from "../../server/src/room.js";
import { directory, type DirectoryEnv } from "./directory.js";
import type { MatchmakerObject } from "./matchmaker-object.js";
import { removeTestGame } from "./release-tests.js";

export { LobbyObject } from "./lobby-object.js";
export { MatchObject } from "./match-object.js";
export { MatchmakerObject } from "./matchmaker-object.js";
export { PlayerObject } from "./player-object.js";

interface Env extends DirectoryEnv {
  ASSETS: { fetch(request: Request | URL): Promise<Response> };
  MATCHMAKER: DurableObjectNamespace<MatchmakerObject>;
  /** The hash of the key that the release's tests use, or empty. */
  RELEASE_KEY_HASH: string;
  CREATE_LIMIT: RateLimit;
  LOOKUP_LIMIT: RateLimit;
  ROUTINE_LIMIT: RateLimit;
  HISTORY_LIMIT: RateLimit;
  CRASH_LIMIT: RateLimit;
  ALL_CRASHES_LIMIT: RateLimit;
}

// Cloudflare serves the site's files by itself. Only these paths come through here (see cloudflare.config.ts).
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith("/api/")) return api(request, env);
    if (pathname.startsWith("/ws/")) return socket(request, env, pathname);
    if (pathname.startsWith("/j/")) return invitePage(request, env, pathname);
    if (pathname.startsWith("/a/")) return analysisPage(request, env);
    return env.ASSETS.fetch(request);
  },
};

// ------------------------------------------------------------------
// Matches
// ------------------------------------------------------------------

async function api(request: Request, env: Env): Promise<Response> {
  if (!(await isAllowed(request, env))) {
    return errorResponse(new RoomError("TOO_MANY_REQUESTS", "Too many tries. Please wait a minute."));
  }
  if (request.method === "POST" && new URL(request.url).pathname === "/api/analyze/gnubg") {
    return analyzeWithGnubg(request, env);
  }
  return (await removeTestGame(request, env.RELEASE_KEY_HASH, directory(env), env.DATABASE)) ?? handleApi(request, directory(env));
}

const XGID_PATTERN = /^(?:XGID=)?[-A-Oa-o]{26}:[0-6]:(?:-1|0|1):(?:-1|1):(?:00|[1-6]{2}|D|B|R):\d{1,2}:\d{1,2}:[01]:\d{1,2}:\d{1,2}$/;

/** Forwards a validated XGID to the separate GNU Backgammon container Worker, when configured. */
async function analyzeWithGnubg(request: Request, env: Env): Promise<Response> {
  if (!env.GNUBG_URL || !env.GNUBG_KEY) return errorResponse(new RoomError("NOT_FOUND", "Not found."));
  let body: { xgid?: unknown; plies?: unknown };
  try {
    const text = await request.text();
    if (text.length > 256) throw new Error("Too large");
    body = JSON.parse(text) as { xgid?: unknown; plies?: unknown };
  } catch {
    return errorResponse(new RoomError("INVALID_REQUEST", "The request couldn't be read."));
  }
  const xgid = typeof body.xgid === "string" ? body.xgid.trim() : "";
  if (!XGID_PATTERN.test(xgid)) return errorResponse(new RoomError("INVALID_REQUEST", "That XGID isn't valid."));
  const plies = body.plies === 0 || body.plies === 1 || body.plies === 2 ? body.plies : 2;

  try {
    const upstream = await fetch(`${env.GNUBG_URL.replace(/\/$/, "")}/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Gnubg-Key": env.GNUBG_KEY },
      body: JSON.stringify({ xgid, plies }),
      signal: AbortSignal.timeout(15_000),
    });
    const payload = await upstream.text();
    return new Response(payload, {
      status: upstream.ok ? 200 : 502,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" },
    });
  } catch {
    return errorResponse(new RoomError("INTERNAL_ERROR", "GNU Backgammon didn't answer in time. Please try again."));
  }
}

/**
 * Creating is limited to stop floods, and looking up codes to stop anyone from guessing open invites. What every open
 * game does by itself a few times a minute has plenty of room, because many players can share one address. Looking
 * through finished games has a limit of its own, so that it never keeps anyone from joining a match.
 */
async function isAllowed(request: Request, env: Env): Promise<boolean> {
  if (request.method === "OPTIONS") return true;
  const key = visitorOf(request.headers.get("CF-Connecting-IP") ?? "unknown");
  if (!(await limitFor(request, env).limit({ key })).success) return false;
  // Every report is a line in the log, which has a daily allowance, so there is also a limit for everyone together.
  return !isCrash(request) || (await env.ALL_CRASHES_LIMIT.limit({ key: "everyone" })).success;
}

function isCrash(request: Request): boolean {
  return new URL(request.url).pathname === "/api/crashes";
}

function limitFor(request: Request, env: Env): RateLimit {
  const { pathname } = new URL(request.url);
  if (/^\/api\/(matches\/[^/]+\/)?games(\/|$)/.test(pathname)) return env.HISTORY_LIMIT;
  if (isCrash(request)) return env.CRASH_LIMIT;
  switch (`${request.method} ${pathname}`) {
    case "POST /api/matches":
    case "POST /api/players":
    case "POST /api/sign-in":
      return env.CREATE_LIMIT;
    case "GET /api/profile":
    case "GET /api/rolls":
      return env.HISTORY_LIMIT;
    case "GET /api/matches":
    case "GET /api/presence":
    case "POST /api/presence":
      return env.ROUTINE_LIMIT;
    default:
      return env.LOOKUP_LIMIT;
  }
}

async function socket(request: Request, env: Env, pathname: string): Promise<Response> {
  const code = parseCode(/^\/ws\/match\/([^/]+)$/.exec(pathname)?.[1] ?? "");
  const isQueue = pathname === "/ws/queue" && env.FIND_OPPONENT === "on";
  if (!code && !isQueue) return new Response("Not found", { status: 404 });
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("Expected a WebSocket", { status: 426 });
  if (!(await isAllowed(request, env))) return new Response("Too many tries", { status: 429 });
  return code ? env.MATCHES.getByName(code).fetch(request) : env.MATCHMAKER.getByName("everyone").fetch(request);
}

// ------------------------------------------------------------------
// Pages and files
// ------------------------------------------------------------------

/** Serves the board page for short `/a/<id>` analysis links. */
async function analysisPage(request: Request, env: Env): Promise<Response> {
  const page = await env.ASSETS.fetch(new URL("/board", request.url));
  const title = "Analyze a backgammon position";
  const details = "Explore moves, cube decisions, and branches on DoubleCube.";
  const response = new HTMLRewriter()
    .on("head", { element: (e) => void e.prepend('<base href="/">', { html: true }) })
    .on('meta[property="og:title"]', { element: (e) => void e.setAttribute("content", title) })
    .on('meta[property="og:description"]', { element: (e) => void e.setAttribute("content", details) })
    .on('meta[property="og:url"]', { element: (e) => void e.setAttribute("content", request.url) })
    .on("title", { element: (e) => void e.setInnerContent(`${title} - DoubleCube`) })
    .transform(new Response(page.body, page));
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Robots-Tag", "noindex");
  return response;
}

/** The game's own page, saying who sent the invite in link previews. */
async function invitePage(request: Request, env: Env, pathname: string): Promise<Response> {
  const page = await env.ASSETS.fetch(new URL("/board", request.url));
  const code = parseCode(pathname.split("/")[2]);
  const about = code && (await isAllowed(request, env)) ? await describeMatch(env, code) : null;

  const title = about?.title ?? "Play backgammon on DoubleCube";
  const details = about?.details ?? "Free, open-source backgammon in your browser.";
  const response = new HTMLRewriter()
    // The page asks for its files by relative path.
    .on("head", { element: (e) => void e.prepend('<base href="/">', { html: true }) })
    .on('meta[property="og:title"]', { element: (e) => void e.setAttribute("content", title) })
    .on('meta[property="og:description"]', { element: (e) => void e.setAttribute("content", details) })
    .on('meta[property="og:url"]', { element: (e) => void e.setAttribute("content", request.url) })
    .on("title", { element: (e) => void (about && e.setInnerContent(`${title} - DoubleCube`)) })
    .transform(new Response(page.body, page));
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Robots-Tag", "noindex");
  return response;
}

/** What the link to a match leads to right now, or null when there is nothing. */
async function describeMatch(env: Env, code: string): Promise<{ title: string; details: string } | null> {
  const matches = directory(env);
  const info: MatchInfo | null = await matches.matchInfo(code).catch(() => null);
  if (info && !info.isOver) {
    return {
      title: info.isOpen ? `${info.hostName} invited you to play backgammon` : `Watch ${info.hostName} play ${info.computerLevel ? "the computer" : info.guestName} at backgammon`,
      details: `A match to ${info.matchLength}. No account or download needed.`,
    };
  }
  const last = (await sharedGames(matches, code).catch(() => [])).at(-1);
  if (!last) return null;
  const { whiteName, blackName, matchLength } = last.record;
  return { title: `${whiteName} against ${blackName} at backgammon`, details: `Replay and review their match to ${matchLength}, move by move.` };
}
