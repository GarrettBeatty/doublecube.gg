import { hashSecret } from "./players.js";
import type { PlayerCredentials, SeatGrant, SignInStart } from "./protocol.js";
import { RoomError } from "./room.js";

/**
 * Signing in, so that someone is the same player on every device. It goes through the browser:
 *
 * 1. The game, or the website's sign-in page, asks for a sign-in, keeps the ticket it gets, and opens the address that comes with it.
 * 2. The provider sends the browser back here, and the server asks the provider who it was.
 * 3. The browser goes on to the game with a code, and the game hands in ticket and code together.
 *
 * It takes both, because either one alone could belong to somebody else: whoever sends their own sign-in address to
 * another person never gets the code, and whoever sends their own code finds a game without the ticket.
 */
export const SIGN_IN_MS = 10 * 60_000;

const PROVIDER_TIMEOUT_MS = 10_000;

/** Ends the state of a sign-in that the website asked for, so that the browser comes back there and not to the game. */
const FOR_WEBSITE = ".website";

/** What Google calls an "OAuth client", made by the owner. */
export interface GoogleClient {
  id: string;
  secret: string;
}

/** Someone as a provider knows them. */
export interface Identity {
  provider: string;
  /** The provider's ID for the person, which never changes. */
  subject: string;
}

export interface PendingSignIn {
  stateHash: string;
  provider: string;
  ticketHash: string;
  /** Proves to the provider that the answer goes to whoever asked (PKCE). */
  verifier: string;
  expiresAt: number;
}

/** What signing in needs from whoever keeps the players. */
export interface Accounts {
  readonly google: GoogleClient;
  addSignIn(signIn: PendingSignIn, now: number): Promise<void>;
  /** Returns null when there is none, it is too old, or someone has already signed in with it. */
  signIn(stateHash: string, now: number): Promise<PendingSignIn | null>;
  confirmSignIn(stateHash: string, subject: string, codeHash: string): Promise<void>;
  /** Takes a confirmed one away, so that it works once. */
  takeSignIn(ticketHash: string, codeHash: string, now: number): Promise<Identity | null>;

  playerOf(identity: Identity): Promise<string | null>;
  /** Returns whose it is afterwards: someone else may have been quicker. */
  link(identity: Identity, playerId: string, now: number): Promise<string>;
  /** The providers this player signs in with. */
  providersOf(playerId: string): Promise<string[]>;
  /** Lets one more device play as this player. */
  addSecret(playerId: string, secretHash: string): Promise<void>;
  /** Forgets how a player signed in. */
  unlink(playerId: string): Promise<void>;
  /** Gives one player's finished games to another. */
  moveGames(from: string, to: string): Promise<void>;
}

/** The part of the {@link Directory} that joining two players needs. */
interface Players {
  createPlayer(id: string, secretHash: string): Promise<void>;
  addSeat(id: string, seat: SeatGrant): Promise<void>;
  deletePlayer(id: string): Promise<void>;
}

export function signInFailed(): RoomError {
  return new RoomError("SIGN_IN_FAILED", "Signing in didn't work. Please try again.");
}

export async function startSignIn(accounts: Accounts, origin: string, isForWebsite: boolean, now: number): Promise<SignInStart> {
  const [state, ticket, verifier] = [randomText() + (isForWebsite ? FOR_WEBSITE : ""), randomText(), randomText()];
  await accounts.addSignIn(
    { stateHash: await hashSecret(state), provider: "google", ticketHash: await hashSecret(ticket), verifier, expiresAt: now + SIGN_IN_MS },
    now,
  );
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: accounts.google.id,
    redirect_uri: returnAddress(origin),
    response_type: "code",
    // Neither the e-mail address nor the name.
    scope: "openid",
    state,
    code_challenge: base64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)))),
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return { url: url.href, ticket };
}

/** The browser comes back from Google. Whatever happened, it goes on to the page that asked, which tells the player. */
export async function returnFromGoogle(accounts: Accounts, request: Request, now: number): Promise<Response> {
  const { origin, searchParams } = new URL(request.url);
  const state = searchParams.get("state") ?? "";
  const page = state.endsWith(FOR_WEBSITE) ? "/sign-in" : "/board";
  let outcome = "failed";
  try {
    const stateHash = await hashSecret(state);
    const signIn = await accounts.signIn(stateHash, now);
    const googleCode = searchParams.get("code");
    if (signIn && googleCode) {
      const subject = await askGoogle(accounts.google, googleCode, signIn.verifier, returnAddress(origin), now);
      const code = randomText();
      await accounts.confirmSignIn(stateHash, subject, await hashSecret(code));
      outcome = code;
    }
  } catch (error) {
    console.error(error);
  }
  // Behind the #, because that part never reaches a server or its logs.
  return new Response(null, { status: 302, headers: { Location: `${origin}${page}#sign-in=${outcome}`, "Referrer-Policy": "no-referrer" } });
}

/**
 * Who the device plays as from now on. Someone who signs in for the first time stays the player they are. Otherwise
 * the device joins the player they signed in as before, and brings its own matches along.
 */
export async function finishSignIn(
  accounts: Accounts,
  players: Players,
  device: (PlayerCredentials & { seats: SeatGrant[] }) | null,
  ticket: unknown,
  code: unknown,
  now: number,
): Promise<PlayerCredentials> {
  if (typeof ticket !== "string" || typeof code !== "string") throw signInFailed();
  const identity = await accounts.takeSignIn(await hashSecret(ticket), await hashSecret(code), now);
  if (!identity) throw signInFailed();

  const providers = device ? await accounts.providersOf(device.playerId) : [];
  let playerId = await accounts.playerOf(identity);
  if (playerId === null) {
    // A player who already has another Google account isn't this person.
    const isFree = device !== null && !providers.includes(identity.provider);
    const own = isFree ? device : await createPlayer(players);
    playerId = await accounts.link(identity, own.playerId, now);
    if (playerId === own.playerId) return { playerId, secret: own.secret };
  }
  if (device?.playerId === playerId) return { playerId, secret: device.secret };

  // First of all, so that a problem later on leaves the matches where they were.
  const secret = crypto.randomUUID();
  await accounts.addSecret(playerId, await hashSecret(secret));
  // Whoever signs in with something else can come back to those matches, so they stay where they are.
  if (device && providers.length === 0) {
    for (const seat of device.seats) await players.addSeat(playerId, seat);
    await accounts.moveGames(device.playerId, playerId);
    await players.deletePlayer(device.playerId);
  }
  return { playerId, secret };
}

export async function createPlayer(players: Pick<Players, "createPlayer">): Promise<PlayerCredentials> {
  const credentials = { playerId: crypto.randomUUID(), secret: crypto.randomUUID() };
  await players.createPlayer(credentials.playerId, await hashSecret(credentials.secret));
  return credentials;
}

// ------------------------------------------------------------------
// Google
// ------------------------------------------------------------------

/** Has to be listed in the OAuth client, letter by letter. */
function returnAddress(origin: string): string {
  return `${origin}/api/sign-in/google/callback`;
}

/** Trades the code from the browser for Google's ID of the person. */
async function askGoogle(client: GoogleClient, code: string, verifier: string, redirectUri: string, now: number): Promise<string> {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: client.id,
      client_secret: client.secret,
      redirect_uri: redirectUri,
      code,
      code_verifier: verifier,
    }),
    signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Google refused a sign-in with status ${response.status}.`);
  const { id_token: token } = (await response.json()) as { id_token?: unknown };
  return readSubject(token, client.id, now);
}

/** The token comes straight from Google over HTTPS, so its signature needs no check (OpenID Connect Core, 3.1.3.7). */
function readSubject(token: unknown, clientId: string, now: number): string {
  const claims = JSON.parse(fromBase64Url(String(token).split(".")[1] ?? "")) as Record<string, unknown>;
  const isFromGoogle = claims.iss === "https://accounts.google.com" || claims.iss === "accounts.google.com";
  const isCurrent = typeof claims.exp === "number" && claims.exp * 1000 > now;
  if (!isFromGoogle || claims.aud !== clientId || !isCurrent || typeof claims.sub !== "string" || claims.sub === "") {
    throw new Error("Google's answer to a sign-in isn't meant for this site.");
  }
  return claims.sub;
}

// ------------------------------------------------------------------
// Details
// ------------------------------------------------------------------

function randomText(): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(32)));
}

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function fromBase64Url(text: string): string {
  return atob(text.replaceAll("-", "+").replaceAll("_", "/"));
}
