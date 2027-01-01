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
    return compressedFile(request, env);
  },
};

// ------------------------------------------------------------------
// Matches
// ------------------------------------------------------------------

async function api(request: Request, env: Env): Promise<Response> {
  if (!(await isAllowed(request, env))) {
    return errorResponse(new RoomError("TOO_MANY_REQUESTS", "Too many tries. Please wait a minute."));
  }
  return (await removeTestGame(request, env.RELEASE_KEY_HASH, directory(env), env.DATABASE)) ?? handleApi(request, directory(env));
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

/** The game's own page, saying who sent the invite while it loads and in link previews. */
async function invitePage(request: Request, env: Env, pathname: string): Promise<Response> {
  const page = await env.ASSETS.fetch(new URL("/play", request.url));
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
    .on('link[rel="canonical"]', { element: (e) => void e.remove() })
    .on("#message", { element: (e) => void (about && e.setInnerContent(`${title}. ${details}`)) })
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
      title: info.isOpen ? `${info.hostName} invited you to play backgammon` : `Watch ${info.hostName} play ${info.guestName} at backgammon`,
      details: `A match to ${info.matchLength}. No account or download needed.`,
    };
  }
  const last = (await sharedGames(matches, code).catch(() => [])).at(-1);
  if (!last) return null;
  const { whiteName, blackName, matchLength } = last.record;
  return { title: `${whiteName} against ${blackName} at backgammon`, details: `Replay and review their match to ${matchLength}, move by move.` };
}

const TYPES: Record<string, string> = {
  data: "application/octet-stream",
  js: "text/javascript",
  wasm: "application/wasm",
};

/** Unity's compressed files. Served as plain files, they would be compressed a second time and the game couldn't start. */
async function compressedFile(request: Request, env: Env): Promise<Response> {
  const response = await env.ASSETS.fetch(request);
  const type = TYPES[/\.(\w+)\.br$/.exec(new URL(request.url).pathname)?.[1] ?? ""];
  if (!type || !response.ok) return response;

  const headers = new Headers(response.headers);
  headers.set("Content-Type", type);
  headers.set("Content-Encoding", "br");
  headers.set("Cache-Control", "public, max-age=0, must-revalidate, no-transform");
  return new Response(response.body, { status: response.status, headers, encodeBody: "manual" });
}
