import { errorResponse, handleApi, type Directory, parseCode } from "../../server/src/api.js";
import type { MatchInfo } from "../../server/src/protocol.js";
import { RoomError } from "../../server/src/room.js";
import type { LobbyObject } from "./lobby-object.js";
import type { MatchObject, Result } from "./match-object.js";
import type { PlayerObject } from "./player-object.js";

export { LobbyObject } from "./lobby-object.js";
export { MatchObject } from "./match-object.js";
export { MatchmakerObject } from "./matchmaker-object.js";
export { PlayerObject } from "./player-object.js";

interface Env {
  ASSETS: { fetch(request: Request | URL): Promise<Response> };
  MATCHES: DurableObjectNamespace<MatchObject>;
  LOBBY: DurableObjectNamespace<LobbyObject>;
  PLAYERS: DurableObjectNamespace<PlayerObject>;
  CREATE_LIMIT: RateLimit;
  LOOKUP_LIMIT: RateLimit;
  ROUTINE_LIMIT: RateLimit;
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
  return handleApi(request, directory(env));
}

/**
 * Creating is limited to stop floods, and looking up codes to stop anyone from guessing open invites. What every open
 * game does by itself a few times a minute has plenty of room, because many players can share one address.
 */
async function isAllowed(request: Request, env: Env): Promise<boolean> {
  if (request.method === "OPTIONS") return true;
  const key = request.headers.get("CF-Connecting-IP") ?? "unknown";
  return (await limitFor(request, env).limit({ key })).success;
}

function limitFor(request: Request, env: Env): RateLimit {
  switch (`${request.method} ${new URL(request.url).pathname}`) {
    case "POST /api/matches":
    case "POST /api/players":
      return env.CREATE_LIMIT;
    case "GET /api/matches":
    case "GET /api/presence":
    case "POST /api/presence":
      return env.ROUTINE_LIMIT;
    default:
      return env.LOOKUP_LIMIT;
  }
}

function directory(env: Env): Directory {
  return {
    createMatch: (code, hostName, length) => env.MATCHES.getByName(code).create(code, hostName, length),
    matchInfo: async (code) => unwrap(await env.MATCHES.getByName(code).info()),
    joinMatch: async (code, name) => unwrap(await env.MATCHES.getByName(code).join(name)),
    matchSummary: ({ roomCode, seatToken }) => env.MATCHES.getByName(roomCode).summary(seatToken),
    playersOnline: () => env.LOBBY.getByName("everyone").count(),
    checkIn: (session) => env.LOBBY.getByName("everyone").checkIn(session),
    createPlayer: (id, secretHash) => env.PLAYERS.getByName(id).create(secretHash),
    seatsOf: (id, secretHash) => env.PLAYERS.getByName(id).seats(secretHash),
    addSeat: async (id, seat) => {
      await env.PLAYERS.getByName(id).addSeat(seat);
      await env.MATCHES.getByName(seat.roomCode).assign(seat.seatToken, id);
    },
    dropSeats: (id, seatTokens) => env.PLAYERS.getByName(id).dropSeats(seatTokens),
  };
}

function unwrap<T>(result: Result<T>): T {
  if ("error" in result) throw new RoomError(result.error.code, result.error.message);
  return result.value;
}

async function socket(request: Request, env: Env, pathname: string): Promise<Response> {
  const code = parseCode(/^\/ws\/match\/([^/]+)$/.exec(pathname)?.[1] ?? "");
  if (!code) return new Response("Not found", { status: 404 });
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("Expected a WebSocket", { status: 426 });
  if (!(await isAllowed(request, env))) return new Response("Too many tries", { status: 429 });
  return env.MATCHES.getByName(code).fetch(request);
}

// ------------------------------------------------------------------
// Pages and files
// ------------------------------------------------------------------

/** The game's own page, saying who sent the invite while it loads and in link previews. */
async function invitePage(request: Request, env: Env, pathname: string): Promise<Response> {
  const page = await env.ASSETS.fetch(new URL("/play", request.url));
  const code = parseCode(pathname.slice("/j/".length));
  let info: MatchInfo | null = null;
  if (code && (await isAllowed(request, env))) {
    info = await directory(env).matchInfo(code).catch(() => null);
  }

  const title = !info
    ? "Play backgammon on DoubleCube"
    : info.isOpen
      ? `${info.hostName} invited you to play backgammon`
      : `Watch ${info.hostName} play ${info.guestName} at backgammon`;
  const details = info ? `A match to ${info.matchLength}. No account or download needed.` : "Free, open-source backgammon in your browser.";
  const response = new HTMLRewriter()
    // The page asks for its files by relative path.
    .on("head", { element: (e) => void e.prepend('<base href="/">', { html: true }) })
    .on('meta[property="og:title"]', { element: (e) => void e.setAttribute("content", title) })
    .on('meta[property="og:description"]', { element: (e) => void e.setAttribute("content", details) })
    .on('meta[property="og:url"]', { element: (e) => void e.setAttribute("content", request.url) })
    .on('link[rel="canonical"]', { element: (e) => void e.remove() })
    .on("#message", { element: (e) => void (info && e.setInnerContent(`${title}. ${details}`)) })
    .transform(new Response(page.body, page));
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Robots-Tag", "noindex");
  return response;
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
