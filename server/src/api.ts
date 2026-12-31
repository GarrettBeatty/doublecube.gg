import { MatchInfo, MatchLength, parseMatchLength, parsePlayerName, SeatGrant } from "./protocol.js";
import { RoomError } from "./room.js";

// Without 0/O, 1/I/L, which are easy to mix up when read aloud.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 6;
const MAX_BODY_BYTES = 1024;

const STATUS: Record<string, number> = {
  INVALID_REQUEST: 400,
  MATCH_NOT_FOUND: 404,
  MATCH_FULL: 409,
  MATCH_CLOSED: 410,
  TOO_MANY_REQUESTS: 429,
};

/** What the HTTP API needs from whoever keeps the matches. Problems are thrown as {@link RoomError}. */
export interface MatchDirectory {
  /** Returns null when the code is taken. */
  create(code: string, hostName: string, length: MatchLength): Promise<SeatGrant | null>;
  info(code: string): Promise<MatchInfo>;
  join(code: string, name: string): Promise<SeatGrant>;
}

export function matchNotFound(): RoomError {
  return new RoomError("MATCH_NOT_FOUND", "There is no match with that code.");
}

/** Accepts a code the way people type it. Returns null when it can't be one. */
export function parseCode(text: string): string | null {
  const code = text.replace(/[\s-]/g, "").toUpperCase();
  return code.length === CODE_LENGTH && [...code].every((c) => CODE_ALPHABET.includes(c)) ? code : null;
}

/**
 * The API for finding a match, the same on every host:
 *
 *     POST /api/matches              { playerName, matchLength }  ->  SeatGrant
 *     GET  /api/matches/{code}                                    ->  MatchInfo
 *     POST /api/matches/{code}/join  { playerName }               ->  SeatGrant
 */
export async function handleApi(request: Request, matches: MatchDirectory): Promise<Response> {
  if (request.method === "OPTIONS") return withCors(new Response(null, { status: 204 }));
  try {
    return withCors(Response.json(await route(request, matches)));
  } catch (error) {
    if (error instanceof RoomError) return errorResponse(error);
    console.error(error);
    return withCors(Response.json({ code: "INTERNAL_ERROR", message: "Something went wrong. Please try again." }, { status: 500 }));
  }
}

export function errorResponse(error: RoomError): Response {
  return withCors(Response.json({ code: error.code, message: error.message }, { status: STATUS[error.code] ?? 400 }));
}

async function route(request: Request, matches: MatchDirectory): Promise<SeatGrant | MatchInfo> {
  const [, api, collection, codeText, action, ...rest] = new URL(request.url).pathname.split("/");
  if (api !== "api" || collection !== "matches" || rest.length > 0) throw new RoomError("MATCH_NOT_FOUND", "Not found.");

  if (codeText === undefined && request.method === "POST") {
    const body = await readBody(request);
    const length = parseMatchLength(body.matchLength);
    if (length === null) throw new RoomError("INVALID_REQUEST", "That match length isn't supported.");
    return createMatch(matches, parsePlayerName(body.playerName), length);
  }

  const code = parseCode(codeText ?? "");
  if (!code) throw matchNotFound();
  if (action === undefined && request.method === "GET") return matches.info(code);
  if (action === "join" && request.method === "POST") return matches.join(code, parsePlayerName((await readBody(request)).playerName));
  throw new RoomError("INVALID_REQUEST", "That isn't something this server can do.");
}

async function createMatch(matches: MatchDirectory, hostName: string, length: MatchLength): Promise<SeatGrant> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const grant = await matches.create(randomCode(), hostName, length);
    if (grant) return grant;
  }
  throw new Error("Couldn't find a free code.");
}

function randomCode(): string {
  const limit = 256 - (256 % CODE_ALPHABET.length); // Above this, some letters would come up more often.
  let code = "";
  while (code.length < CODE_LENGTH) {
    const [byte] = crypto.getRandomValues(new Uint8Array(1));
    if (byte < limit) code += CODE_ALPHABET[byte % CODE_ALPHABET.length];
  }
  return code;
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
  const invalid = new RoomError("INVALID_REQUEST", "The request couldn't be read.");
  if (Number(request.headers.get("Content-Length") ?? 0) > MAX_BODY_BYTES) throw invalid;
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw invalid;
  try {
    const body: unknown = JSON.parse(text);
    if (typeof body === "object" && body !== null) return body as Record<string, unknown>;
  } catch {
    // Answered below
  }
  throw invalid;
}

/** The game may be hosted somewhere else than its server. Nothing here relies on cookies, so that's safe. */
function withCors(response: Response): Response {
  response.headers.set("Access-Control-Allow-Origin", "*");
  response.headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  response.headers.set("Access-Control-Allow-Headers", "Content-Type");
  response.headers.set("Cache-Control", "no-store");
  return response;
}
