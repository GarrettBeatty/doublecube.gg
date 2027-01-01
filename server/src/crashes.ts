import { RoomError } from "./room.js";

/** What a game's page sends when something goes wrong in it, as JSON, from browsers and phone apps. See site/crashes.js. */
export const MAX_CRASH_BYTES = 4096;
const MAX_MESSAGE = 300;
const MAX_STACK = 1500;

/**
 * One line for the log about a crash in a browser. Anyone can send anything here, so nothing is passed on as it came:
 * what could tell who someone is, or let anyone into a match, is taken out, and line breaks can't fake another entry.
 */
export function describeCrash({ message, stack, version, isLoading }: Record<string, unknown>, userAgent: string): string {
  if (typeof message !== "string" || message.trim() === "") throw new RoomError("INVALID_REQUEST", "The request couldn't be read.");
  const game = typeof version === "string" && /^[\w.+-]{1,40}$/.test(version) ? version : "of unknown version";
  const where = typeof stack === "string" ? clean(stack, MAX_STACK) : "";
  const moment = isLoading === true ? "while loading" : "while playing";
  return `Browser crash ${moment}, game ${game}, ${browserOf(userAgent)}: ${clean(message, MAX_MESSAGE)}${where && ` | ${where}`}`;
}

function clean(text: string, length: number): string {
  return text
    .replace(/[a-z][a-z-]*:\/\/[^\s()]+/gi, placeInFile)
    .replace(/[^\s@"'()]+@[^\s@"'()]+\.[a-z]{2,}/gi, "…")
    // What is in quotes may be something a player typed, such as a name. It may also have been cut off.
    .replace(/"[^"\n]*("|$)/gm, '"…"')
    .replace(/“[^”\n]*(”|$)/gm, "“…”")
    .replace(/`[^`\n]*(`|$)/gm, "`…`")
    .replace(/(?<!\w)'[^'\n]*('|$)/gm, "'…'")
    .replace(/\/(j|match|matches|games)\/[^\s/:]+/gi, "/$1/…")
    .replace(/[?&#][\w-]+=[^\s()]*/g, "…")
    // Player IDs, secrets and seat tokens, then invite codes
    .replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9a-f]{32,}/gi, "…")
    .replace(/\b[A-HJKMNP-Z2-9]{6}(?:[A-HJKMNP-Z2-9]{2})?\b/g, "…")
    .replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, "…")
    .replace(/\s*\n\s*/g, " | ")
    .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, " ")
    .trim()
    .slice(0, length);
}

/** Keeps only the script's name and the place in it, because the page's own address can hold an invite code. */
function placeInFile(address: string): string {
  const [, file, place] = /(?:\/([\w.-]+\.(?:js|wasm)(?:\.br)?))?(?:\?[^:]*)?((?::(?:\d+|wasm-function\[\d+\]|0x[0-9a-f]+))*)$/i.exec(address) ?? [];
  return `${file ?? "(page)"}${place ?? ""}`;
}

// Most browsers also claim to be Chrome or Safari, so those come last.
const BROWSERS: [name: string, pattern: RegExp][] = [
  ["Edge", /\bEdg(?:A|iOS)?\/(\d+)/],
  ["Opera", /\bOPR\/(\d+)/],
  ["Samsung Internet", /\bSamsungBrowser\/(\d+)/],
  ["Firefox", /\b(?:Firefox|FxiOS)\/(\d+)/],
  ["Chrome", /\b(?:Chrome|CriOS)\/(\d+)/],
  ["Safari", /\bVersion\/(\d+).*\bSafari\//],
];
const SYSTEMS = { iPhone: /iPhone/, iPad: /iPad/, Android: /Android/, Windows: /Windows/, Mac: /Macintosh/, ChromeOS: /\bCrOS\b/, Linux: /Linux/ };

/** Such as "Safari 27 on iPhone". The whole text a browser sends would say more than is needed. */
function browserOf(userAgent: string): string {
  const system = Object.entries(SYSTEMS).find(([, pattern]) => pattern.test(userAgent))?.[0] ?? "an unknown system";
  for (const [name, pattern] of BROWSERS) {
    const version = pattern.exec(userAgent)?.[1];
    if (version) return `${name} ${version.slice(0, 4)} on ${system}`;
  }
  return `unknown browser on ${system}`;
}
